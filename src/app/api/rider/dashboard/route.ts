import { NextResponse } from "next/server";
import { AuthError, requireRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { buildGoogleMapsNavigationUrl } from "@/lib/delivery/geo";
import type { AddressSnapshot } from "@/lib/types";

export async function GET() {
  try {
    const user = await requireRole(["delivery_partner", "admin"]);
    const db = getDb();

    const partner = db
      .prepare("SELECT * FROM delivery_partners WHERE user_id = ?")
      .get(user.id) as Record<string, unknown> | undefined;

    if (!partner) {
      return NextResponse.json({ error: "Delivery partner profile not found." }, { status: 404 });
    }

    const partnerId = String(partner.id);

    // Available unassigned FoodNearMe requests OR orders ready for pickup without rider
    const availableAssignments = db
      .prepare(
        `SELECT da.*, o.order_number, o.total_amount, o.delivery_address_snapshot,
                cp.kitchen_name, cp.locality as chef_locality
         FROM delivery_assignments da
         JOIN orders o ON o.id = da.order_id
         JOIN chef_profiles cp ON cp.id = o.chef_id
         WHERE da.status = 'open' AND da.delivery_partner_id IS NULL
         ORDER BY da.created_at DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const myAssignments = db
      .prepare(
        `SELECT da.*, o.order_number, o.status as order_status, o.total_amount, o.payment_method,
                o.delivery_address_snapshot, cp.kitchen_name, cp.locality as chef_locality,
                dord.external_delivery_id, dord.eta_mins
         FROM delivery_assignments da
         JOIN orders o ON o.id = da.order_id
         JOIN chef_profiles cp ON cp.id = o.chef_id
         JOIN delivery_orders dord ON dord.id = da.delivery_order_id
         WHERE da.delivery_partner_id = ?
         ORDER BY da.created_at DESC LIMIT 30`
      )
      .all(partnerId) as Array<Record<string, unknown>>;

    const formatAssignment = (row: Record<string, unknown>) => {
      const addr = JSON.parse(String(row.delivery_address_snapshot || "{}")) as AddressSnapshot;
      const pickupNavUrl = buildGoogleMapsNavigationUrl(null, {
        latitude: Number(row.pickup_lat),
        longitude: Number(row.pickup_lng),
      });
      const dropoffNavUrl = buildGoogleMapsNavigationUrl(
        { latitude: Number(row.pickup_lat), longitude: Number(row.pickup_lng) },
        { latitude: Number(row.dropoff_lat), longitude: Number(row.dropoff_lng) }
      );
      return {
        ...row,
        delivery_address_snapshot: {
          ...addr,
          recipientPhone: addr.recipientPhoneMasked || "+91 ******0000",
        },
        pickupNavUrl,
        dropoffNavUrl,
      };
    };

    const payouts = db
      .prepare("SELECT * FROM payout_requests WHERE user_id = ? ORDER BY created_at DESC")
      .all(user.id);

    return NextResponse.json({
      profile: { ...partner, is_online: Boolean(partner.is_online) },
      availableAssignments: availableAssignments.map(formatAssignment),
      activeAssignments: myAssignments
        .filter((a) => !["delivered", "cancelled"].includes(String(a.status)))
        .map(formatAssignment),
      deliveryHistory: myAssignments
        .filter((a) => ["delivered", "cancelled"].includes(String(a.status)))
        .map(formatAssignment),
      payouts,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
