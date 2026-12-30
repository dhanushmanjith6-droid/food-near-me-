import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, generateId } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { sanitizeText } from "@/lib/security";

export async function GET() {
  const db = getDb();
  const reviews = db
    .prepare(
      `SELECT r.*, u.full_name as customer_name, cp.kitchen_name, fi.name as dish_name
       FROM reviews r
       JOIN users u ON u.id = r.customer_id
       JOIN chef_profiles cp ON cp.id = r.chef_id
       LEFT JOIN food_items fi ON fi.id = r.food_item_id
       ORDER BY r.created_at DESC LIMIT 30`
    )
    .all();
  return NextResponse.json({ reviews });
}

const createReviewSchema = z.object({
  orderId: z.string().min(3),
  rating: z.number().int().min(1).max(5),
  comment: z.string().min(5).max(500),
});

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in to submit a review." }, { status: 401 });

  const body = await request.json();
  const parsed = createReviewSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Provide a rating (1-5) and comment." }, { status: 400 });
  }

  const db = getDb();
  const order = db
    .prepare("SELECT id, customer_id, chef_id FROM orders WHERE id = ?")
    .get(parsed.data.orderId) as { id: string; customer_id: string; chef_id: string } | undefined;

  if (!order || order.customer_id !== user.id) {
    return NextResponse.json({ error: "You can only review your own orders." }, { status: 403 });
  }

  const firstItem = db
    .prepare("SELECT food_item_id FROM order_items WHERE order_id = ? LIMIT 1")
    .get(order.id) as { food_item_id: string } | undefined;

  const id = generateId("rev");
  try {
    db.prepare(`
      INSERT INTO reviews (id, order_id, customer_id, chef_id, food_item_id, rating, comment)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      order.id,
      user.id,
      order.chef_id,
      firstItem?.food_item_id ?? null,
      parsed.data.rating,
      sanitizeText(parsed.data.comment, 500)
    );
  } catch {
    return NextResponse.json({ error: "You have already reviewed this order." }, { status: 409 });
  }

  // Recalculate verified chef rating average
  const stats = db
    .prepare("SELECT AVG(rating) as avg_r, COUNT(*) as cnt FROM reviews WHERE chef_id = ?")
    .get(order.chef_id) as { avg_r: number; cnt: number };
  db.prepare(
    "UPDATE chef_profiles SET rating_avg = ROUND(?, 2), rating_count = ? WHERE id = ?"
  ).run(stats.avg_r, stats.cnt, order.chef_id);

  return NextResponse.json({ id, rating: parsed.data.rating }, { status: 201 });
}

export async function PATCH(request: Request) {
  const user = await getCurrentUser();
  if (!user || (user.role !== "chef" && user.role !== "admin")) {
    return NextResponse.json({ error: "Chef role required." }, { status: 403 });
  }
  const body = (await request.json()) as { reviewId?: string; reply?: string };
  if (!body.reviewId || !body.reply) {
    return NextResponse.json({ error: "reviewId and reply required." }, { status: 400 });
  }
  const db = getDb();
  db.prepare("UPDATE reviews SET chef_reply = ? WHERE id = ?").run(
    sanitizeText(body.reply, 400),
    body.reviewId
  );
  return NextResponse.json({ updated: true });
}
