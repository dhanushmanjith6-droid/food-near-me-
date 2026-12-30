import { NextResponse } from "next/server";
import { getDb, generateId } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { cancelActiveDelivery } from "@/lib/delivery/engine";
import { buildGoogleMapsNavigationUrl } from "@/lib/delivery/geo";
import type { AddressSnapshot } from "@/lib/types";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });

  const { id } = await context.params;
  const db = getDb();

  const order = db
    .prepare(
      `SELECT o.*, cp.kitchen_name, cp.kitchen_name_te, cp.locality as chef_locality,
              cp.latitude as chef_lat, cp.longitude as chef_lng, cp.user_id as chef_user_id,
              u.full_name as customer_name
       FROM orders o
       JOIN chef_profiles cp ON cp.id = o.chef_id
       JOIN users u ON u.id = o.customer_id
       WHERE o.id = ? OR o.order_number = ?`
    )
    .get(id, id) as Record<string, unknown> | undefined;

  if (!order) {
    return NextResponse.json({ error: "Order not found." }, { status: 404 });
  }

  // Strict RBAC authorization — prevent unauthorized order access
  const assignedPartner = db
    .prepare(
      `SELECT dp.user_id FROM delivery_assignments da
       JOIN delivery_partners dp ON dp.id = da.delivery_partner_id
       WHERE da.order_id = ?`
    )
    .all(String(order.id)) as Array<{ user_id: string }>;

  const isAuthorized =
    user.role === "admin" ||
    order.customer_id === user.id ||
    order.chef_user_id === user.id ||
    assignedPartner.some((p) => p.user_id === user.id);

  if (!isAuthorized) {
    return NextResponse.json({ error: "Forbidden: You do not have access to this order." }, { status: 403 });
  }

  const items = db.prepare("SELECT * FROM order_items WHERE order_id = ?").all(String(order.id));
  const payment = db.prepare("SELECT id, provider, provider_order_id, provider_payment_id, signature_verified, amount, status, mode, created_at FROM payments WHERE order_id = ?").get(String(order.id));
  const deliveryOrders = db
    .prepare(
      `SELECT dord.*, dp.display_name as provider_name, dp.supports_live_tracking
       FROM delivery_orders dord
       JOIN delivery_providers dp ON dp.id = dord.provider_id
       WHERE dord.order_id = ?
       ORDER BY dord.attempt_number DESC`
    )
    .all(String(order.id));
  const deliveryEvents = db
    .prepare("SELECT * FROM delivery_events WHERE order_id = ? ORDER BY created_at ASC")
    .all(String(order.id));
  const quotes = db
    .prepare("SELECT * FROM delivery_quotes WHERE order_id = ? ORDER BY calculated_score DESC")
    .all(String(order.id));

  const addressSnapshot = JSON.parse(String(order.delivery_address_snapshot)) as AddressSnapshot;
  // Mask customer phone for non-owner roles
  if (user.id !== order.customer_id && user.role !== "admin") {
    addressSnapshot.recipientPhone = addressSnapshot.recipientPhoneMasked || "+91 ******0000";
  }

  const navigationUrl = buildGoogleMapsNavigationUrl(
    { latitude: Number(order.chef_lat), longitude: Number(order.chef_lng) },
    { latitude: addressSnapshot.latitude, longitude: addressSnapshot.longitude }
  );

  return NextResponse.json({
    order: {
      ...order,
      delivery_address_snapshot: addressSnapshot,
    },
    items,
    payment,
    activeDelivery: deliveryOrders.find((d) => Boolean((d as Record<string, unknown>).is_active_attempt)) ?? deliveryOrders[0] ?? null,
    deliveryAttempts: deliveryOrders,
    deliveryEvents,
    quotes,
    navigationUrl,
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const body = (await request.json()) as {
    action: "cancel" | "request_refund" | "reorder";
    reason?: string;
  };
  const db = getDb();

  const order = db.prepare("SELECT * FROM orders WHERE id = ?").get(id) as
    | {
        id: string;
        customer_id: string;
        chef_id: string;
        status: string;
        payment_status: string;
        total_amount: number;
      }
    | undefined;

  if (!order) return NextResponse.json({ error: "Order not found." }, { status: 404 });
  if (order.customer_id !== user.id && user.role !== "admin") {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  if (body.action === "reorder") {
    const items = db
      .prepare("SELECT food_item_id, quantity FROM order_items WHERE order_id = ?")
      .all(order.id) as Array<{ food_item_id: string; quantity: number }>;

    let cart = db.prepare("SELECT id FROM carts WHERE user_id = ?").get(user.id) as
      | { id: string }
      | undefined;
    if (!cart) {
      const cartId = generateId("cart");
      db.prepare("INSERT INTO carts (id, user_id, chef_id) VALUES (?, ?, ?)").run(
        cartId,
        user.id,
        order.chef_id
      );
      cart = { id: cartId };
    } else {
      db.prepare("DELETE FROM cart_items WHERE cart_id = ?").run(cart.id);
      db.prepare("UPDATE carts SET chef_id = ? WHERE id = ?").run(order.chef_id, cart.id);
    }

    for (const item of items) {
      db.prepare(
        "INSERT INTO cart_items (id, cart_id, food_item_id, quantity) VALUES (?, ?, ?, ?)"
      ).run(generateId("ci"), cart.id, item.food_item_id, item.quantity);
    }
    return NextResponse.json({ reordered: true, itemCount: items.length });
  }

  if (body.action === "cancel") {
    if (["picked_up", "out_for_delivery", "delivered"].includes(order.status)) {
      return NextResponse.json(
        { error: "Order cannot be cancelled after pickup. Please submit a refund/support request." },
        { status: 400 }
      );
    }

    const reason = body.reason || "Cancelled by customer";
    await cancelActiveDelivery({ orderId: order.id, reason, actorUserId: user.id });

    const refundNeeded = order.payment_status === "paid";
    db.prepare(`
      UPDATE orders
      SET status = 'cancelled',
          cancellation_reason = ?,
          refund_status = CASE WHEN ? = 1 THEN 'requested' ELSE 'none' END,
          refund_amount = CASE WHEN ? = 1 THEN total_amount ELSE 0 END,
          payment_status = CASE WHEN ? = 1 THEN 'refund_requested' ELSE payment_status END,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(reason, refundNeeded ? 1 : 0, refundNeeded ? 1 : 0, refundNeeded ? 1 : 0, order.id);

    if (refundNeeded) {
      db.prepare("UPDATE payments SET status = 'refund_requested' WHERE order_id = ?").run(order.id);
    }

    return NextResponse.json({
      cancelled: true,
      refundRequested: refundNeeded,
    });
  }

  if (body.action === "request_refund") {
    db.prepare(`
      UPDATE orders
      SET refund_status = 'requested',
          refund_amount = total_amount,
          cancellation_reason = COALESCE(?, cancellation_reason),
          updated_at = datetime('now')
      WHERE id = ?
    `).run(body.reason || "Customer requested refund", order.id);
    return NextResponse.json({ refundRequested: true });
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}
