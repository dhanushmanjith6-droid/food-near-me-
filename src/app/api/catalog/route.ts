import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getPlatformSettings } from "@/lib/pricing";
import { calculateDistanceKm, getLocalityCoordinates, HYDERABAD_LOCALITIES } from "@/lib/delivery/geo";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const query = (searchParams.get("q") || "").trim().toLowerCase();
  const category = searchParams.get("category") || "";
  const cuisine = searchParams.get("cuisine") || "";
  const dietary = searchParams.get("dietary") || "";
  const spice = searchParams.get("spice") || "";
  const maxPrice = searchParams.get("maxPrice") ? Number(searchParams.get("maxPrice")) : null;
  const locality = searchParams.get("locality") || "Madhapur, Hyderabad";
  const chefId = searchParams.get("chefId") || "";

  const userLoc = getLocalityCoordinates(locality);
  const db = getDb();

  const categories = db
    .prepare("SELECT * FROM food_categories ORDER BY sort_order ASC")
    .all();

  const rawChefs = db
    .prepare(
      `SELECT cp.*, u.full_name as chef_name
       FROM chef_profiles cp
       JOIN users u ON u.id = cp.user_id
       WHERE cp.verification_status = 'verified' AND u.status = 'active'
       ORDER BY cp.rating_avg DESC`
    )
    .all() as Array<Record<string, unknown>>;

  const chefs = rawChefs
    .map((c) => {
      const distanceKm = calculateDistanceKm(userLoc, {
        latitude: Number(c.latitude),
        longitude: Number(c.longitude),
      });
      return {
        ...c,
        specialties: JSON.parse(String(c.specialties || "[]")),
        kitchen_photo_urls: JSON.parse(String(c.kitchen_photo_urls || "[]")),
        distanceKm,
      };
    })
    .sort((a, b) => a.distanceKm - b.distanceKm);

  const chefDistanceMap = new Map(chefs.map((c) => [String((c as Record<string, unknown>).id), c.distanceKm]));

  const rawDishes = db
    .prepare(
      `SELECT fi.*, fc.slug as category_slug, fc.name as category_name, fc.name_te as category_name_te,
              cp.kitchen_name, cp.kitchen_name_te, cp.locality as chef_locality, cp.rating_avg as chef_rating,
              cp.latitude as chef_lat, cp.longitude as chef_lng, cp.fssai_license_number,
              COALESCE((SELECT image_url FROM food_images WHERE food_item_id = fi.id ORDER BY is_primary DESC LIMIT 1), '/images/dish-andhra-thali.jpg') as image_url
       FROM food_items fi
       JOIN food_categories fc ON fc.id = fi.category_id
       JOIN chef_profiles cp ON cp.id = fi.chef_id
       JOIN users u ON u.id = cp.user_id
       WHERE fi.is_approved = 1 AND cp.verification_status = 'verified' AND u.status = 'active'
       ORDER BY fi.order_count DESC, fi.rating_avg DESC`
    )
    .all() as Array<Record<string, unknown>>;

  const dishes = rawDishes
    .map((d) => ({
      ...d,
      ingredients: JSON.parse(String(d.ingredients || "[]")),
      is_available: Boolean(d.is_available),
      is_todays_special: Boolean(d.is_todays_special),
      distanceKm: chefDistanceMap.get(String(d.chef_id)) ?? 2.5,
    }))
    .filter((d) => {
      const rec = d as Record<string, unknown>;
      if (chefId && rec.chef_id !== chefId) return false;
      if (category && rec.category_slug !== category && rec.category_id !== category) return false;
      if (cuisine && String(rec.cuisine).toLowerCase() !== cuisine.toLowerCase()) return false;
      if (dietary && dietary !== "all" && rec.dietary_type !== dietary) return false;
      if (spice && spice !== "all" && rec.spice_level !== spice) return false;
      if (maxPrice !== null && Number(rec.price) > maxPrice) return false;
      if (query) {
        const hay = `${rec.name} ${rec.name_te || ""} ${rec.description} ${rec.cuisine} ${rec.kitchen_name} ${JSON.stringify(d.ingredients)}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

  const reviews = db
    .prepare(
      `SELECT r.*, u.full_name as customer_name, cp.kitchen_name, fi.name as dish_name
       FROM reviews r
       JOIN users u ON u.id = r.customer_id
       JOIN chef_profiles cp ON cp.id = r.chef_id
       LEFT JOIN food_items fi ON fi.id = r.food_item_id
       ORDER BY r.created_at DESC LIMIT 8`
    )
    .all();

  const coupons = db
    .prepare(
      `SELECT code, title, discount_type, discount_value, min_order_amount, max_discount_amount
       FROM coupons WHERE is_active = 1 AND valid_until > datetime('now')`
    )
    .all();

  const subscriptionPlans = [
    {
      id: "plan_daily_lunch",
      planName: "Daily Homestyle Tiffin Trial",
      planNameTe: "రోజువారీ ఇంటి టిఫిన్ ట్రయల్",
      planType: "daily",
      mealSlot: "lunch",
      dietaryType: "veg",
      mealsPerCycle: 1,
      price: 155,
      chefId: "chef_lakshmi_01",
      chefName: "Lakshmi's Andhra Inti Vanta",
      description: "Freshly cooked Andhra Veg Thali delivered warm for lunch.",
      policy: "Cancel up to 4 hours before scheduled meal slot.",
    },
    {
      id: "plan_weekly_breakfast",
      planName: "Weekly South Indian Breakfast Box (6 Days)",
      planNameTe: "వారపు దక్షిణ భారత అల్పాహార ప్లాన్",
      planType: "weekly",
      mealSlot: "breakfast",
      dietaryType: "veg",
      mealsPerCycle: 6,
      price: 649,
      chefId: "chef_lakshmi_01",
      chefName: "Lakshmi's Andhra Inti Vanta",
      description: "Rotating Ghee Masala Dosa, Soft Idli-Vada, and MLA Pesarattu every morning.",
      policy: "Pause up to 2 days/week with 12 hours prior notice.",
    },
    {
      id: "plan_monthly_lunch",
      planName: "Monthly Andhra & North Lunch Subscription (26 Meals)",
      planNameTe: "నెలవారీ హోమ్ లంచ్ సబ్‌స్క్రిప్షన్ (26 భోజనాలు)",
      planType: "monthly",
      mealSlot: "lunch",
      dietaryType: "veg",
      mealsPerCycle: 26,
      price: 3699,
      chefId: "chef_priya_03",
      chefName: "Priya's Homely North Tiffins",
      description: "Zero-repeat weekday homestyle dal, sabzi, 4 ghee phulkas, rice & salad.",
      policy: "Pause up to 5 days/month with 12 hours notice. Pro-rata cancellation anytime.",
    },
    {
      id: "plan_monthly_dinner",
      planName: "Monthly Light Dinner & Millet Bowl Plan (24 Meals)",
      planNameTe: "నెలవారీ తేలికపాటి రాత్రి భోజనం & సిరిధాన్యాలు",
      planType: "monthly",
      mealSlot: "dinner",
      dietaryType: "veg",
      mealsPerCycle: 24,
      price: 3299,
      chefId: "chef_priya_03",
      chefName: "Priya's Homely North Tiffins",
      description: "Gentle evening meals: foxtail millet khichdi, phulkas, moong dal & buttermilk.",
      policy: "Pause up to 6 days/month with 12 hours notice.",
    },
  ];

  return NextResponse.json({
    locality,
    localities: HYDERABAD_LOCALITIES,
    categories,
    chefs,
    dishes,
    todaysSpecials: dishes.filter((d) => d.is_todays_special),
    reviews,
    coupons,
    subscriptionPlans,
    settings: getPlatformSettings(),
  });
}
