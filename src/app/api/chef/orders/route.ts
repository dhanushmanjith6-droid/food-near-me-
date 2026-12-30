import { NextResponse } from "next/server";
import { AuthError, requireRole } from "@/lib/auth";
import { getDb, generateId } from "@/lib/db";
import { allocateAndDispatchDelivery } from "@/lib/delivery/engine";
import type { DeliveryProviderCode } from "@/lib/types";

export async function PATCH(request: Request) {
  try {
    const user = await requireRole(["chef", "admin"]);
    const body = (await request.json()) as {
      orderId?: string;
      action?: "accept" | "reject" | "preparing" | "ready_for_pickup";
      rejectionReason?: string;
      preferredProviderCode?: DeliveryProviderCode;
    };

    if (!body.orderId || !body.action) {
      return NextResponse.json({ error: "orderId and action required." }, { status: 400 });
    }

    const db = getDb();
    const order = db
      .prepare("SELECT * FROM orders WHERE id = ?")
      .get(body.orderId) as
      | { id: string; chef_id: string; customer_id: string; order_number: string; payment_status: string; total_amount: number }
      | undefined;

    if (!order) return NextResponse.json({ error: "Order not found." }, { status: 404 });
    if (user.role === "chef" && order.chef_id !== user.chefId) {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }

    let dispatchResult = null;

    if (body.action === "accept") {
      db.prepare("UPDATE orders SET status = 'chef_accepted', updated_at = datetime('now') WHERE id = ?").run(order.id);
      db.prepare(`
        INSERT INTO notifications (id, user_id, title, message, category, action_url)
        VALUES (?, ?, ?, ?, 'order', ?)
      `).run(
        generateId("ntf"),
        order.customer_id,
        `Order ${order.order_number} Accepted`,
        "Your home chef has accepted your order and is getting fresh ingredients ready.",
        `/orders/${order.id}`
      );
    } else if (body.action === "reject") {
      const needsRefund = order.payment_status === "paid";
      db.prepare(`
        UPDATE orders
        SET status = 'rejected',
            cancellation_reason = ?,
            refund_status = CASE WHEN ? = 1 THEN 'requested' ELSE 'none' END,
            refund_amount = CASE WHEN ? = 1 THEN total_amount ELSE 0 END,
            payment_status = CASE WHEN ? = 1 THEN 'refund_requested' ELSE payment_status END,
            updated_at = datetime('now')
        WHERE id = ?
      `).run(
        body.rejectionReason || "Kitchen temporarily at capacity",
        needsRefund ? 1 : 0,
        needsRefund ? 1 : 0,
        needsRefund ? 1 : 0,
        order.id
      );
    } else if (body.action === "preparing") {
      db.prepare("UPDATE orders SET status = 'preparing', updated_at = datetime('now') WHERE id = ?").run(order.id);
    } else if (body.action === "ready_for_pickup") {
      db.prepare("UPDATE orders SET status = 'ready_for_pickup', updated_at = datetime('now') WHERE id = ?").run(order.id);
      // Automatically run Smart Multi-Provider Delivery Allocation!
      dispatchResult = await allocateAndDispatchDelivery({
        orderId: order.id,
        preferredProviderCode: body.preferredProviderCode,
        dispatchMode: body.preferredProviderCode ? "manual" : "auto",
        allowFallback: true,
      });
    }

    return NextResponse.json({
      updated: true,
      action: body.action,
      dispatchResult,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
