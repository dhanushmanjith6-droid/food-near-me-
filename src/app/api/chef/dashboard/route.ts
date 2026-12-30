import { NextResponse } from "next/server";
import { AuthError, requireRole } from "@/lib/auth";
import { getDb } from "@/lib/db";

export async function GET() {
  try {
    const user = await requireRole(["chef", "admin"]);
    const db = getDb();

    const chef = db
      .prepare("SELECT * FROM chef_profiles WHERE user_id = ?")
      .get(user.id) as Record<string, unknown> | undefined;

    if (!chef) {
      return NextResponse.json({ error: "No home chef profile found for this account." }, { status: 404 });
    }

    const chefId = String(chef.id);
    const categories = db.prepare("SELECT * FROM food_categories ORDER BY sort_order ASC").all();
    const dishes = db
      .prepare(
        `SELECT fi.*, fc.name as category_name,
                COALESCE((SELECT image_url FROM food_images WHERE food_item_id = fi.id ORDER BY is_primary DESC LIMIT 1), '/images/dish-andhra-thali.jpg') as image_url
         FROM food_items fi
         JOIN food_categories fc ON fc.id = fi.category_id
         WHERE fi.chef_id = ?
         ORDER BY fi.created_at DESC`
      )
      .all(chefId) as Array<Record<string, unknown>>;

    const orders = db
      .prepare(
        `SELECT o.*, u.full_name as customer_name,
                dord.provider_code as delivery_provider_code, dord.status as delivery_status,
                dord.rider_name, dord.eta_mins, dp.display_name as delivery_provider_name
         FROM orders o
         JOIN users u ON u.id = o.customer_id
         LEFT JOIN delivery_orders dord ON dord.order_id = o.id AND dord.is_active_attempt = 1
         LEFT JOIN delivery_providers dp ON dp.code = dord.provider_code
         WHERE o.chef_id = ?
         ORDER BY o.created_at DESC LIMIT 40`
      )
      .all(chefId) as Array<Record<string, unknown>>;

    const itemStmt = db.prepare("SELECT * FROM order_items WHERE order_id = ?");
    const enrichedOrders = orders.map((o) => ({
      ...o,
      delivery_address_snapshot: JSON.parse(String(o.delivery_address_snapshot || "{}")),
      items: itemStmt.all(String(o.id)),
    }));

    const subscriptions = db
      .prepare(
        `SELECT s.*, u.full_name as customer_name FROM subscriptions s
         JOIN users u ON u.id = s.customer_id WHERE s.chef_id = ? ORDER BY s.created_at DESC`
      )
      .all(chefId);

    const reviews = db
      .prepare(
        `SELECT r.*, u.full_name as customer_name, fi.name as dish_name
         FROM reviews r
         JOIN users u ON u.id = r.customer_id
         LEFT JOIN food_items fi ON fi.id = r.food_item_id
         WHERE r.chef_id = ? ORDER BY r.created_at DESC`
      )
      .all(chefId);

    const payouts = db
      .prepare("SELECT * FROM payout_requests WHERE user_id = ? ORDER BY created_at DESC")
      .all(user.id);

    return NextResponse.json({
      profile: {
        ...chef,
        specialties: JSON.parse(String(chef.specialties || "[]")),
        kitchen_photo_urls: JSON.parse(String(chef.kitchen_photo_urls || "[]")),
      },
      categories,
      dishes: dishes.map((d) => ({
        ...d,
        ingredients: JSON.parse(String(d.ingredients || "[]")),
        is_available: Boolean(d.is_available),
        is_todays_special: Boolean(d.is_todays_special),
      })),
      orders: enrichedOrders,
      subscriptions,
      reviews,
      payouts,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
