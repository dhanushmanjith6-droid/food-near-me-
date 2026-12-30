import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, generateId } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { calculateOrderPricing } from "@/lib/pricing";

function loadUserCart(userId: string) {
  const db = getDb();
  const cart = db.prepare("SELECT * FROM carts WHERE user_id = ?").get(userId) as
    | { id: string; chef_id: string | null; coupon_code: string | null }
    | undefined;

  if (!cart) {
    return {
      cartId: null,
      chefId: null,
      chefName: null,
      items: [],
      pricing: calculateOrderPricing({ foodSubtotal: 0, deliveryFee: 0 }),
    };
  }

  const items = db
    .prepare(
      `SELECT ci.id, ci.food_item_id, ci.quantity, ci.special_instructions,
              fi.name, fi.name_te, fi.price, fi.dietary_type, fi.chef_id, fi.is_available, fi.daily_stock,
              cp.kitchen_name, cp.locality as chef_locality, cp.latitude as chef_lat, cp.longitude as chef_lng,
              COALESCE((SELECT image_url FROM food_images WHERE food_item_id = fi.id ORDER BY is_primary DESC LIMIT 1), '/images/dish-andhra-thali.jpg') as image_url
       FROM cart_items ci
       JOIN food_items fi ON fi.id = ci.food_item_id
       JOIN chef_profiles cp ON cp.id = fi.chef_id
       WHERE ci.cart_id = ?`
    )
    .all(cart.id) as Array<{
      id: string;
      food_item_id: string;
      quantity: number;
      special_instructions: string | null;
      name: string;
      name_te: string | null;
      price: number;
      dietary_type: string;
      chef_id: string;
      is_available: number;
      daily_stock: number;
      kitchen_name: string;
      chef_locality: string;
      chef_lat: number;
      chef_lng: number;
      image_url: string;
    }>;

  const foodSubtotal = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
  const defaultDeliveryFee = items.length > 0 ? 32 : 0;
  const pricing = calculateOrderPricing({
    foodSubtotal,
    deliveryFee: defaultDeliveryFee,
    couponCode: cart.coupon_code,
  });

  return {
    cartId: cart.id,
    chefId: items[0]?.chef_id ?? cart.chef_id,
    chefName: items[0]?.kitchen_name ?? null,
    chefLocality: items[0]?.chef_locality ?? null,
    chefLat: items[0]?.chef_lat ?? null,
    chefLng: items[0]?.chef_lng ?? null,
    couponCode: cart.coupon_code,
    items,
    pricing,
  };
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({
      cartId: null,
      items: [],
      pricing: calculateOrderPricing({ foodSubtotal: 0, deliveryFee: 0 }),
    });
  }
  return NextResponse.json(loadUserCart(user.id));
}

const cartMutationSchema = z.object({
  foodItemId: z.string().optional(),
  quantity: z.number().int().min(0).max(25).optional(),
  specialInstructions: z.string().max(240).optional(),
  replaceChefCart: z.boolean().optional(),
  couponCode: z.string().max(32).nullable().optional(),
});

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Please sign in to manage your cart." }, { status: 401 });
  }

  const body = await request.json();
  const parsed = cartMutationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid cart update." }, { status: 400 });
  }

  const db = getDb();
  let cart = db.prepare("SELECT * FROM carts WHERE user_id = ?").get(user.id) as
    | { id: string; chef_id: string | null }
    | undefined;

  if (!cart) {
    const id = generateId("cart");
    db.prepare("INSERT INTO carts (id, user_id) VALUES (?, ?)").run(id, user.id);
    cart = { id, chef_id: null };
  }

  if (parsed.data.couponCode !== undefined) {
    db.prepare("UPDATE carts SET coupon_code = ?, updated_at = datetime('now') WHERE id = ?").run(
      parsed.data.couponCode ? parsed.data.couponCode.trim().toUpperCase() : null,
      cart.id
    );
  }

  if (parsed.data.foodItemId) {
    const dish = db
      .prepare(
        `SELECT fi.id, fi.chef_id, fi.is_available, fi.daily_stock, cp.verification_status
         FROM food_items fi JOIN chef_profiles cp ON cp.id = fi.chef_id
         WHERE fi.id = ?`
      )
      .get(parsed.data.foodItemId) as
      | { id: string; chef_id: string; is_available: number; daily_stock: number; verification_status: string }
      | undefined;

    if (!dish || !dish.is_available || dish.verification_status !== "verified") {
      return NextResponse.json({ error: "This dish is currently unavailable." }, { status: 400 });
    }

    const existingItems = db
      .prepare("SELECT ci.id, fi.chef_id FROM cart_items ci JOIN food_items fi ON fi.id = ci.food_item_id WHERE ci.cart_id = ?")
      .all(cart.id) as Array<{ id: string; chef_id: string }>;

    if (existingItems.length > 0 && existingItems[0].chef_id !== dish.chef_id) {
      if (!parsed.data.replaceChefCart) {
        return NextResponse.json(
          {
            error: "Your cart has dishes from another home kitchen. Replace cart with this kitchen?",
            code: "DIFFERENT_CHEF",
          },
          { status: 409 }
        );
      }
      db.prepare("DELETE FROM cart_items WHERE cart_id = ?").run(cart.id);
    }

    const qty = parsed.data.quantity ?? 1;
    if (qty <= 0) {
      db.prepare("DELETE FROM cart_items WHERE cart_id = ? AND food_item_id = ?").run(
        cart.id,
        dish.id
      );
    } else {
      db.prepare(`
        INSERT INTO cart_items (id, cart_id, food_item_id, quantity, special_instructions)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(cart_id, food_item_id) DO UPDATE SET
          quantity = excluded.quantity,
          special_instructions = COALESCE(excluded.special_instructions, cart_items.special_instructions)
      `).run(generateId("ci"), cart.id, dish.id, qty, parsed.data.specialInstructions ?? null);
      db.prepare("UPDATE carts SET chef_id = ?, updated_at = datetime('now') WHERE id = ?").run(
        dish.chef_id,
        cart.id
      );
    }
  }

  return NextResponse.json(loadUserCart(user.id));
}

export async function DELETE() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const db = getDb();
  const cart = db.prepare("SELECT id FROM carts WHERE user_id = ?").get(user.id) as { id: string } | undefined;
  if (cart) {
    db.prepare("DELETE FROM cart_items WHERE cart_id = ?").run(cart.id);
    db.prepare("UPDATE carts SET chef_id = NULL, coupon_code = NULL WHERE id = ?").run(cart.id);
  }
  return NextResponse.json(loadUserCart(user.id));
}
