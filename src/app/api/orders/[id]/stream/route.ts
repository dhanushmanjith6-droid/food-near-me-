import { getCurrentUser } from "@/lib/auth";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * PHASE 4 — Live Order & Delivery Tracking Server-Sent Events (SSE) Stream
 * Pushes real-time status, rider GPS coordinates, ETA, and new delivery events
 * to authorized order participants (Customer, Chef, Assigned Rider, Admin).
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return new Response("Unauthorized", { status: 401 });
  }

  const { id } = await context.params;
  const db = getDb();
  const order = db
    .prepare(
      `SELECT o.id, o.customer_id, cp.user_id as chef_user_id
       FROM orders o
       JOIN chef_profiles cp ON cp.id = o.chef_id
       WHERE o.id = ? OR o.order_number = ?`
    )
    .get(id, id) as { id: string; customer_id: string; chef_user_id: string } | undefined;

  if (!order) {
    return new Response("Order not found", { status: 404 });
  }

  const assigned = db
    .prepare(
      `SELECT dp.user_id FROM delivery_assignments da
       JOIN delivery_partners dp ON dp.id = da.delivery_partner_id
       WHERE da.order_id = ?`
    )
    .all(order.id) as Array<{ user_id: string }>;

  const authorized =
    user.role === "admin" ||
    order.customer_id === user.id ||
    order.chef_user_id === user.id ||
    assigned.some((a) => a.user_id === user.id);

  if (!authorized) {
    return new Response("Forbidden", { status: 403 });
  }

  const encoder = new TextEncoder();
  const orderId = order.id;

  const stream = new ReadableStream({
    start(controller) {
      let lastDigest = "";
      let closed = false;

      const pushSnapshot = () => {
        if (closed) return;
        try {
          const freshDb = getDb();
          const ordRow = freshDb
            .prepare("SELECT status, payment_status, updated_at FROM orders WHERE id = ?")
            .get(orderId) as Record<string, unknown> | undefined;
          const activeDelivery = freshDb
            .prepare(
              `SELECT dord.id, dord.provider_code, dp.display_name as provider_name,
                      dord.external_delivery_id, dord.status, dord.rider_name,
                      dord.rider_phone_masked, dord.rider_vehicle, dord.rider_lat,
                      dord.rider_lng, dord.eta_mins, dord.updated_at
               FROM delivery_orders dord
               JOIN delivery_providers dp ON dp.id = dord.provider_id
               WHERE dord.order_id = ? AND dord.is_active_attempt = 1
               ORDER BY dord.attempt_number DESC LIMIT 1`
            )
            .get(orderId);
          const events = freshDb
            .prepare("SELECT * FROM delivery_events WHERE order_id = ? ORDER BY created_at ASC")
            .all(orderId);

          const payload = JSON.stringify({
            orderStatus: ordRow?.status,
            paymentStatus: ordRow?.payment_status,
            activeDelivery: activeDelivery ?? null,
            deliveryEvents: events,
            timestamp: new Date().toISOString(),
          });

          const digest = `${ordRow?.status}:${ordRow?.updated_at}:${events.length}:${JSON.stringify(activeDelivery ?? {})}`;
          if (digest !== lastDigest) {
            lastDigest = digest;
            controller.enqueue(encoder.encode(`event: tracking\ndata: ${payload}\n\n`));
          } else {
            controller.enqueue(encoder.encode(`: keepalive\n\n`));
          }
        } catch {
          // ignore transient read errors
        }
      };

      pushSnapshot();
      const interval = setInterval(pushSnapshot, 3000);

      request.signal.addEventListener("abort", () => {
        closed = true;
        clearInterval(interval);
        try {
          controller.close();
        } catch {
          // already closed
        }
      });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
