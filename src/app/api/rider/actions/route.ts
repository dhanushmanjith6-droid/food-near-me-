import { NextResponse } from "next/server";
import { AuthError, requireRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { recordDeliveryEvent } from "@/lib/delivery/engine";
import { maskPhone } from "@/lib/security";

export async function PATCH(request: Request) {
  try {
    const user = await requireRole(["delivery_partner"]);
    if (!user.deliveryPartnerId) {
      return NextResponse.json({ error: "Delivery partner profile missing." }, { status: 404 });
    }

    const body = (await request.json()) as {
      action: "toggle_online" | "accept_assignment" | "update_status";
      isOnline?: boolean;
      assignmentId?: string;
      status?: "reached_pickup" | "picked_up" | "in_transit" | "delivered";
    };

    const db = getDb();
    const partner = db
      .prepare("SELECT * FROM delivery_partners WHERE id = ?")
      .get(user.deliveryPartnerId) as {
      id: string;
      verification_status: string;
      vehicle_type: string;
      vehicle_number: string;
      current_lat: number | null;
      current_lng: number | null;
    };

    if (body.action === "toggle_online") {
      if (partner.verification_status !== "verified" && body.isOnline) {
        return NextResponse.json(
          { error: "Your KYC identity verification must be approved by an Admin before going online." },
          { status: 403 }
        );
      }
      db.prepare("UPDATE delivery_partners SET is_online = ?, updated_at = datetime('now') WHERE id = ?").run(
        body.isOnline ? 1 : 0,
        partner.id
      );
      return NextResponse.json({ isOnline: Boolean(body.isOnline) });
    }

    if (body.action === "accept_assignment" && body.assignmentId) {
      if (partner.verification_status !== "verified") {
        return NextResponse.json({ error: "Account not verified yet." }, { status: 403 });
      }
      const ass = db
        .prepare("SELECT * FROM delivery_assignments WHERE id = ? AND status = 'open'")
        .get(body.assignmentId) as { id: string; delivery_order_id: string; order_id: string } | undefined;

      if (!ass) {
        return NextResponse.json({ error: "Delivery assignment is no longer open." }, { status: 409 });
      }

      db.prepare(`
        UPDATE delivery_assignments
        SET delivery_partner_id = ?, status = 'accepted', assigned_at = datetime('now'), updated_at = datetime('now')
        WHERE id = ?
      `).run(partner.id, ass.id);

      db.prepare(`
        UPDATE delivery_orders
        SET status = 'rider_assigned',
            rider_name = ?,
            rider_phone_masked = ?,
            rider_vehicle = ?,
            updated_at = datetime('now')
        WHERE id = ?
      `).run(
        user.fullName,
        maskPhone(user.phone),
        `${partner.vehicle_type.toUpperCase()} (${partner.vehicle_number})`,
        ass.delivery_order_id
      );

      db.prepare("UPDATE orders SET status = 'rider_assigned', updated_at = datetime('now') WHERE id = ?").run(
        ass.order_id
      );

      recordDeliveryEvent({
        deliveryOrderId: ass.delivery_order_id,
        orderId: ass.order_id,
        providerCode: "foodnearme_own",
        eventType: "rider_assigned",
        status: "rider_assigned",
        actor: "rider",
        message: `FoodNearMe Delivery Partner ${user.fullName} accepted your delivery.`,
      });

      return NextResponse.json({ accepted: true });
    }

    if (body.action === "update_status" && body.assignmentId && body.status) {
      const ass = db
        .prepare("SELECT * FROM delivery_assignments WHERE id = ? AND delivery_partner_id = ?")
        .get(body.assignmentId, partner.id) as
        | {
            id: string;
            delivery_order_id: string;
            order_id: string;
            partner_payout: number;
            pickup_lat: number;
            pickup_lng: number;
            dropoff_lat: number;
            dropoff_lng: number;
          }
        | undefined;

      if (!ass) return NextResponse.json({ error: "Assignment not found." }, { status: 404 });

      const orderStatusMap: Record<string, string> = {
        reached_pickup: "reached_pickup",
        picked_up: "picked_up",
        in_transit: "out_for_delivery",
        delivered: "delivered",
      };

      const lat =
        body.status === "delivered"
          ? ass.dropoff_lat
          : body.status === "in_transit"
          ? (ass.pickup_lat + ass.dropoff_lat) / 2
          : ass.pickup_lat;
      const lng =
        body.status === "delivered"
          ? ass.dropoff_lng
          : body.status === "in_transit"
          ? (ass.pickup_lng + ass.dropoff_lng) / 2
          : ass.pickup_lng;

      db.prepare(`
        UPDATE delivery_assignments
        SET status = ?,
            picked_up_at = CASE WHEN ? = 'picked_up' THEN datetime('now') ELSE picked_up_at END,
            delivered_at = CASE WHEN ? = 'delivered' THEN datetime('now') ELSE delivered_at END,
            updated_at = datetime('now')
        WHERE id = ?
      `).run(body.status, body.status, body.status, ass.id);

      db.prepare(`
        UPDATE delivery_orders
        SET status = ?, rider_lat = ?, rider_lng = ?,
            eta_mins = CASE WHEN ? = 'delivered' THEN 0 WHEN ? = 'in_transit' THEN 8 ELSE 15 END,
            updated_at = datetime('now')
        WHERE id = ?
      `).run(body.status, lat, lng, body.status, body.status, ass.delivery_order_id);

      db.prepare("UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?").run(
        orderStatusMap[body.status],
        ass.order_id
      );

      if (body.status === "delivered") {
        // Credit rider + chef earnings atomically!
        db.prepare(`
          UPDATE delivery_partners
          SET completed_deliveries = completed_deliveries + 1,
              available_earnings = available_earnings + ?,
              total_earnings = total_earnings + ?,
              updated_at = datetime('now')
          WHERE id = ?
        `).run(ass.partner_payout, ass.partner_payout, partner.id);

        const ord = db
          .prepare("SELECT chef_id, chef_net_earnings, payment_method FROM orders WHERE id = ?")
          .get(ass.order_id) as { chef_id: string; chef_net_earnings: number; payment_method: string };

        db.prepare(`
          UPDATE chef_profiles
          SET available_earnings = available_earnings + ?,
              total_earnings = total_earnings + ?,
              updated_at = datetime('now')
          WHERE id = ?
        `).run(ord.chef_net_earnings, ord.chef_net_earnings, ord.chef_id);

        if (ord.payment_method === "cod") {
          db.prepare("UPDATE orders SET payment_status = 'paid' WHERE id = ?").run(ass.order_id);
          db.prepare("UPDATE payments SET status = 'cod_collected' WHERE order_id = ?").run(ass.order_id);
        }
      }

      const labels: Record<string, string> = {
        reached_pickup: `${user.fullName} arrived at the home kitchen for pickup.`,
        picked_up: `${user.fullName} picked up your fresh homemade meal.`,
        in_transit: `${user.fullName} is on the way to your doorstep.`,
        delivered: `Delivered safely by ${user.fullName}. Enjoy your homemade meal!`,
      };

      recordDeliveryEvent({
        deliveryOrderId: ass.delivery_order_id,
        orderId: ass.order_id,
        providerCode: "foodnearme_own",
        eventType: body.status,
        status: body.status,
        actor: "rider",
        message: labels[body.status],
        latitude: lat,
        longitude: lng,
      });

      return NextResponse.json({ updated: true, status: body.status });
    }

    return NextResponse.json({ error: "Invalid action." }, { status: 400 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
