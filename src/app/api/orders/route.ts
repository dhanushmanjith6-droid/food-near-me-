import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, generateId } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { calculateOrderPricing, getPlatformSettings } from "@/lib/pricing";
import { createPaymentOrder } from "@/lib/payments";
import { fetchRankedDeliveryQuotes } from "@/lib/delivery/engine";
import { maskPhone, sanitizeText } from "@/lib/security";
import type { DeliveryProviderCode } from "@/lib/types";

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

  return NextResponse.json({ orders });
}

const createOrderSchema = z.object({
  addressId: z.string().min(3),
  paymentMethod: z.enum(["razorpay", "cod"]),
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
      return NextResponse.json({ error: "Invalid checkout data.", details: parsed.error.flatten() }, { status: 400 });
    }

    const settings = getPlatformSettings();
    if (parsed.data.paymentMethod === "cod" && !settings.codEnabled) {
      return NextResponse.json({ error: "Cash on Delivery is currently disabled." }, { status: 400 });
    }

    const db = getDb();
    const cart = db.prepare("SELECT * FROM carts WHERE user_id = ?").get(user.id) as
      | { id: string; coupon_code: string | null }
      | undefined;

    if (!cart) {
      return NextResponse.json({ error: "Your cart is empty." }, { status: 400 });
    }

    const cartItems = db
      .prepare(
        `SELECT ci.quantity, fi.id as food_item_id, fi.name, fi.price, fi.chef_id, fi.is_available,
                cp.kitchen_name, cp.latitude as chef_lat, cp.longitude as chef_lng, cp.locality as chef_locality,
                cp.user_id as chef_user_id
         FROM cart_items ci
         JOIN food_items fi ON fi.id = ci.food_item_id
         JOIN chef_profiles cp ON cp.id = fi.chef_id
         WHERE ci.cart_id = ?`
      )
      .all(cart.id) as Array<{
        quantity: number;
        food_item_id: string;
        name: string;
        price: number;
        chef_id: string;
        is_available: number;
        kitchen_name: string;
        chef_lat: number;
        chef_lng: number;
        chef_locality: string;
        chef_user_id: string;
      }>;

    if (cartItems.length === 0) {
      return NextResponse.json({ error: "Add at least one dish before checkout." }, { status: 400 });
    }

    const address = db
      .prepare("SELECT * FROM addresses WHERE id = ? AND user_id = ?")
      .get(parsed.data.addressId, user.id) as
      | {
          id: string;
          label: string;
          recipient_name: string;
          recipient_phone: string;
          line1: string;
          landmark: string | null;
          locality: string;
          city: string;
          pincode: string;
          latitude: number;
          longitude: number;
        }
      | undefined;

    if (!address) {
      return NextResponse.json({ error: "Selected delivery address not found." }, { status: 404 });
    }

    const chef = cartItems[0];
    const foodSubtotal = cartItems.reduce((sum, i) => sum + i.price * i.quantity, 0);

    // Compute live multi-provider delivery quote for accurate transparent checkout pricing
    const quoteRes = await fetchRankedDeliveryQuotes({
      pickup: { latitude: chef.chef_lat, longitude: chef.chef_lng, locality: chef.chef_locality },
      dropoff: { latitude: address.latitude, longitude: address.longitude, locality: address.locality },
      orderValueInr: foodSubtotal,
    });

    let selectedQuote = quoteRes.recommended;
    if (parsed.data.preferredDeliveryProvider) {
      const chosen = quoteRes.quotes.find(
        (q) => q.providerCode === (parsed.data.preferredDeliveryProvider as DeliveryProviderCode) && q.serviceable
      );
      if (chosen) selectedQuote = chosen;
    }

    const deliveryFee = selectedQuote?.quotedFee ?? 32;
    const pricing = calculateOrderPricing({
      foodSubtotal,
      deliveryFee,
      couponCode: parsed.data.couponCode ?? cart.coupon_code,
    });

    const orderId = generateId("ord");
    const orderNumber = `FNM-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const addressSnapshot = {
      id: address.id,
      label: address.label,
      recipientName: address.recipient_name,
      recipientPhone: address.recipient_phone,
      recipientPhoneMasked: maskPhone(address.recipient_phone),
      line1: address.line1,
      landmark: address.landmark || "",
      locality: address.locality,
      city: address.city,
      pincode: address.pincode,
      latitude: address.latitude,
      longitude: address.longitude,
    };

    db.prepare(`
      INSERT INTO orders (
        id, order_number, customer_id, chef_id, address_id, delivery_address_snapshot,
        status, scheduled_for, special_notes,
        food_subtotal, packaging_fee, delivery_fee, platform_fee, tax_amount,
        discount_amount, coupon_code, commission_percent, commission_amount, chef_net_earnings,
        total_amount, payment_method, payment_status
      ) VALUES (?, ?, ?, ?, ?, ?, 'placed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      orderId,
      orderNumber,
      user.id,
      chef.chef_id,
      address.id,
      JSON.stringify(addressSnapshot),
      parsed.data.scheduledFor ?? null,
      parsed.data.specialNotes ? sanitizeText(parsed.data.specialNotes, 300) : null,
      pricing.foodSubtotal,
      pricing.packagingFee,
      pricing.deliveryFee,
      pricing.platformFee,
      pricing.taxAmount,
      pricing.discountAmount,
      pricing.appliedCouponCode,
      pricing.commissionPercent,
      pricing.commissionAmount,
      pricing.chefNetEarnings,
      pricing.totalAmount,
      parsed.data.paymentMethod,
      parsed.data.paymentMethod === "cod" ? "pending" : "pending"
    );

    const insertOI = db.prepare(`
      INSERT INTO order_items (id, order_id, food_item_id, item_name, unit_price, quantity, line_total)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const item of cartItems) {
      insertOI.run(
        generateId("oi"),
        orderId,
        item.food_item_id,
        item.name,
        item.price,
        item.quantity,
        item.price * item.quantity
      );
      db.prepare("UPDATE food_items SET order_count = order_count + ? WHERE id = ?").run(
        item.quantity,
        item.food_item_id
      );
    }

    if (pricing.appliedCouponCode) {
      db.prepare("UPDATE coupons SET usage_count = usage_count + 1 WHERE code = ?").run(
        pricing.appliedCouponCode
      );
    }

    // Create single idempotent payment record (protects against double charging on retries)
    const payment = await createPaymentOrder({
      orderId,
      customerId: user.id,
      amountInr: pricing.totalAmount,
      method: parsed.data.paymentMethod,
    });

    // Clear cart
    db.prepare("DELETE FROM cart_items WHERE cart_id = ?").run(cart.id);
    db.prepare("UPDATE carts SET chef_id = NULL, coupon_code = NULL WHERE id = ?").run(cart.id);

    // Notify home chef
    db.prepare(`
      INSERT INTO notifications (id, user_id, title, message, category, action_url)
      VALUES (?, ?, ?, ?, 'order', '/chef')
    `).run(
      generateId("ntf"),
      chef.chef_user_id,
      `New Order ${orderNumber}`,
      `You received a new order worth ₹${pricing.foodSubtotal} (${parsed.data.paymentMethod.toUpperCase()}).`
    );

    return NextResponse.json(
      {
        orderId,
        orderNumber,
        pricing,
        payment,
        recommendedProvider: selectedQuote?.providerCode ?? "foodnearme_own",
      },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message || "Order placement failed." }, { status: 500 });
  }
}
