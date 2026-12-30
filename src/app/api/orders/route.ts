import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { CheckoutError, initiateCheckout } from "@/lib/checkout";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const db = getDb();
  let whereClause = "WHERE o.customer_id = ?";
  let param: string | null = user.id;

  if (user.role === "admin") {
    whereClause = "";
    param = null;
  } else if (user.role === "chef" && user.chefId) {
    whereClause = "WHERE o.chef_id = ?";
    param = user.chefId;
  } else if (user.role === "delivery_partner" && user.deliveryPartnerId) {
    whereClause =
      "WHERE o.id IN (SELECT order_id FROM delivery_assignments WHERE delivery_partner_id = ?)";
    param = user.deliveryPartnerId;
  }

  const sql = `
    SELECT o.*, cp.kitchen_name, cp.locality as chef_locality,
           u.full_name as customer_name,
           dord.id as delivery_order_id, dord.provider_code as delivery_provider_code,
           dord.status as delivery_status, dord.rider_name, dord.rider_phone_masked,
           dord.eta_mins, dord.external_delivery_id,
           dp.display_name as delivery_provider_name
    FROM orders o
    JOIN chef_profiles cp ON cp.id = o.chef_id
    JOIN users u ON u.id = o.customer_id
    LEFT JOIN delivery_orders dord ON dord.order_id = o.id AND dord.is_active_attempt = 1
    LEFT JOIN delivery_providers dp ON dp.code = dord.provider_code
    ${whereClause}
    ORDER BY o.created_at DESC
    LIMIT 60
  `;

  const rows = (param ? db.prepare(sql).all(param) : db.prepare(sql).all()) as Array<
    Record<string, unknown>
  >;

  const itemStmt = db.prepare("SELECT * FROM order_items WHERE order_id = ?");
  const orders = rows.map((row) => ({
    ...row,
    delivery_address_snapshot: JSON.parse(String(row.delivery_address_snapshot || "{}")),
    items: itemStmt.all(String(row.id)),
  }));

  // Also include customer's pending checkout sessions awaiting Razorpay reconciliation
  const pendingSessions =
    user.role === "customer"
      ? db
          .prepare(
            `SELECT id, provider_order_id, status, pricing_snapshot, created_at, expires_at
             FROM checkout_sessions
             WHERE customer_id = ? AND status = 'awaiting_payment' AND converted_order_id IS NULL
             ORDER BY created_at DESC LIMIT 5`
          )
          .all(user.id)
      : [];

  return NextResponse.json({ orders, pendingSessions });
}

const createOrderSchema = z.object({
  addressId: z.string().min(3),
  paymentMethod: z.enum(["razorpay", "cod"]),
  idempotencyKey: z.string().max(120).optional(),
  couponCode: z.string().max(32).nullable().optional(),
  scheduledFor: z.string().nullable().optional(),
  specialNotes: z.string().max(300).optional(),
  preferredDeliveryProvider: z
    .enum(["zomato", "swiggy", "shadowfax", "shiprocket_quick", "ondc", "foodnearme_own"])
    .optional(),
});

export async function POST(request: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Please sign in to place an order." }, { status: 401 });
    }

    const body = await request.json();
    const parsed = createOrderSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid checkout data.", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const headerIdemKey = request.headers.get("idempotency-key") || request.headers.get("x-idempotency-key");
    const result = await initiateCheckout({
      customerId: user.id,
      addressId: parsed.data.addressId,
      paymentMethod: parsed.data.paymentMethod,
      idempotencyKey: headerIdemKey || parsed.data.idempotencyKey || null,
      couponCode: parsed.data.couponCode,
      scheduledFor: parsed.data.scheduledFor,
      specialNotes: parsed.data.specialNotes,
      preferredDeliveryProvider: parsed.data.preferredDeliveryProvider,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    if (err instanceof CheckoutError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json(
      { error: (err as Error).message || "Checkout initiation failed." },
      { status: 500 }
    );
  }
}
