import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError, requireRole } from "@/lib/auth";
import { getDb, generateId } from "@/lib/db";
import { sanitizeText } from "@/lib/security";

const addDishSchema = z.object({
  categoryId: z.string().min(2),
  name: z.string().min(3).max(120),
  nameTe: z.string().max(120).optional(),
  description: z.string().min(8).max(500),
  cuisine: z.string().min(2).max(60),
  ingredients: z.array(z.string()).min(1),
  dietaryType: z.enum(["veg", "non_veg", "eggetarian", "jain"]),
  spiceLevel: z.enum(["mild", "medium", "spicy"]),
  price: z.number().positive().max(5000),
  servingSize: z.string().max(60).default("1 person (450g)"),
  prepTimeMins: z.number().int().min(5).max(180).default(25),
  dailyStock: z.number().int().min(0).max(500).default(20),
  isTodaysSpecial: z.boolean().default(false),
  imageUrl: z.string().default("/images/dish-andhra-thali.jpg"),
});

export async function POST(request: Request) {
  try {
    const user = await requireRole(["chef"]);
    if (!user.chefId) return NextResponse.json({ error: "Chef profile missing." }, { status: 404 });

    const body = await request.json();
    const parsed = addDishSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid dish details.", details: parsed.error.flatten() }, { status: 400 });
    }

    const d = parsed.data;
    const db = getDb();
    const id = generateId("dish");

    db.prepare(`
      INSERT INTO food_items (
        id, chef_id, category_id, name, name_te, description, cuisine, ingredients,
        dietary_type, spice_level, price, serving_size, prep_time_mins, daily_stock,
        is_available, is_todays_special, is_approved
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 1)
    `).run(
      id,
      user.chefId,
      d.categoryId,
      sanitizeText(d.name, 120),
      d.nameTe ? sanitizeText(d.nameTe, 120) : null,
      sanitizeText(d.description, 500),
      sanitizeText(d.cuisine, 60),
      JSON.stringify(d.ingredients.map((i) => sanitizeText(i, 60))),
      d.dietaryType,
      d.spiceLevel,
      d.price,
      sanitizeText(d.servingSize, 60),
      d.prepTimeMins,
      d.dailyStock,
      d.isTodaysSpecial ? 1 : 0
    );

    db.prepare(`
      INSERT INTO food_images (id, food_item_id, image_url, alt_text, is_primary, sort_order)
      VALUES (?, ?, ?, ?, 1, 0)
    `).run(generateId("img"), id, d.imageUrl, sanitizeText(d.name, 120));

    return NextResponse.json({ id, created: true }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireRole(["chef"]);
    const body = (await request.json()) as {
      dishId?: string;
      price?: number;
      prepTimeMins?: number;
      dailyStock?: number;
      isAvailable?: boolean;
      isTodaysSpecial?: boolean;
    };
    if (!body.dishId) return NextResponse.json({ error: "dishId required." }, { status: 400 });

    const db = getDb();
    db.prepare(`
      UPDATE food_items
      SET price = COALESCE(?, price),
          prep_time_mins = COALESCE(?, prep_time_mins),
          daily_stock = COALESCE(?, daily_stock),
          is_available = COALESCE(?, is_available),
          is_todays_special = COALESCE(?, is_todays_special),
          updated_at = datetime('now')
      WHERE id = ? AND chef_id = ?
    `).run(
      body.price ?? null,
      body.prepTimeMins ?? null,
      body.dailyStock ?? null,
      typeof body.isAvailable === "boolean" ? (body.isAvailable ? 1 : 0) : null,
      typeof body.isTodaysSpecial === "boolean" ? (body.isTodaysSpecial ? 1 : 0) : null,
      body.dishId,
      user.chefId ?? null
    );
    return NextResponse.json({ updated: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireRole(["chef"]);
    const { searchParams } = new URL(request.url);
    const dishId = searchParams.get("dishId");
    if (!dishId) return NextResponse.json({ error: "dishId required." }, { status: 400 });

    const db = getDb();
    db.prepare("DELETE FROM food_items WHERE id = ? AND chef_id = ?").run(dishId, user.chefId ?? null);
    return NextResponse.json({ deleted: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
