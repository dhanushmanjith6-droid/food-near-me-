import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, generateId } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { sanitizeText } from "@/lib/security";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ subscriptions: [] });

  const db = getDb();
  let sql = `
    SELECT s.*, cp.kitchen_name, cp.locality as chef_locality, u.full_name as customer_name
    FROM subscriptions s
    JOIN chef_profiles cp ON cp.id = s.chef_id
    JOIN users u ON u.id = s.customer_id
  `;
  let rows;
  if (user.role === "admin") {
    rows = db.prepare(`${sql} ORDER BY s.created_at DESC`).all();
  } else if (user.role === "chef" && user.chefId) {
    rows = db.prepare(`${sql} WHERE s.chef_id = ? ORDER BY s.created_at DESC`).all(user.chefId);
  } else {
    rows = db.prepare(`${sql} WHERE s.customer_id = ? ORDER BY s.created_at DESC`).all(user.id);
  }

  return NextResponse.json({ subscriptions: rows });
}

const createSubSchema = z.object({
  chefId: z.string().min(3),
  planName: z.string().min(3).max(140),
  planType: z.enum(["daily", "weekly", "monthly", "custom"]),
  mealSlot: z.enum(["breakfast", "lunch", "dinner", "combo"]),
  dietaryType: z.enum(["veg", "non_veg", "eggetarian", "jain"]),
  mealsPerCycle: z.number().int().min(1).max(90),
  price: z.number().positive(),
  deliveryAddressId: z.string().optional(),
  customPreferences: z.string().max(300).optional(),
});

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in to subscribe to a meal plan." }, { status: 401 });

  const body = await request.json();
  const parsed = createSubSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid subscription details." }, { status: 400 });
  }

  const db = getDb();
  const chef = db
    .prepare("SELECT id, subscription_pause_policy, verification_status FROM chef_profiles WHERE id = ?")
    .get(parsed.data.chefId) as
    | { id: string; subscription_pause_policy: string; verification_status: string }
    | undefined;

  if (!chef || chef.verification_status !== "verified") {
    return NextResponse.json({ error: "Selected home chef is not verified." }, { status: 400 });
  }

  const id = generateId("sub");
  const d = parsed.data;
  db.prepare(`
    INSERT INTO subscriptions (
      id, customer_id, chef_id, plan_name, plan_type, meal_slot, dietary_type,
      meals_per_cycle, price, delivery_address_id, custom_preferences, seller_policy, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')
  `).run(
    id,
    user.id,
    d.chefId,
    sanitizeText(d.planName, 140),
    d.planType,
    d.mealSlot,
    d.dietaryType,
    d.mealsPerCycle,
    d.price,
    d.deliveryAddressId ?? null,
    d.customPreferences ? sanitizeText(d.customPreferences, 300) : null,
    chef.subscription_pause_policy
  );

  const subscription = db.prepare("SELECT * FROM subscriptions WHERE id = ?").get(id);
  return NextResponse.json({ subscription }, { status: 201 });
}

export async function PATCH(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await request.json()) as {
    subscriptionId?: string;
    action?: "pause" | "resume" | "cancel";
    pausedUntil?: string;
  };
  if (!body.subscriptionId || !body.action) {
    return NextResponse.json({ error: "subscriptionId and action required." }, { status: 400 });
  }

  const db = getDb();
  const sub = db
    .prepare(
      `SELECT s.*, cp.user_id as chef_user_id FROM subscriptions s
       JOIN chef_profiles cp ON cp.id = s.chef_id WHERE s.id = ?`
    )
    .get(body.subscriptionId) as { id: string; customer_id: string; chef_user_id: string } | undefined;

  if (!sub) return NextResponse.json({ error: "Subscription not found." }, { status: 404 });
  if (sub.customer_id !== user.id && sub.chef_user_id !== user.id && user.role !== "admin") {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const nextStatus =
    body.action === "pause" ? "paused" : body.action === "resume" ? "active" : "cancelled";
  db.prepare(`
    UPDATE subscriptions
    SET status = ?, paused_until = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(nextStatus, body.action === "pause" ? body.pausedUntil ?? null : null, sub.id);

  const updated = db.prepare("SELECT * FROM subscriptions WHERE id = ?").get(sub.id);
  return NextResponse.json({ subscription: updated });
}
