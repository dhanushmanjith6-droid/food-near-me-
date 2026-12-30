import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getPlatformSettings } from "@/lib/pricing";
import { calculateDistanceKm, getLocalityCoordinates, HYDERABAD_LOCALITIES } from "@/lib/delivery/geo";
import { supaFetchPublicCatalog, useSupabaseBackend } from "@/lib/supabase-store";

/**
 * STRICT PUBLIC CATALOG ENDPOINT
 *
 * Security hardening: Selects ONLY explicitly whitelisted public chef columns
 * (never exposes user_id, KYC identity_doc_*, raw fssai_license_number,
 * available_earnings, total_earnings, verified_by, or verification_notes).
 */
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

  let categories: Array<Record<string, unknown>> = [];
  let publicChefs: Array<Record<string, unknown>> = [];
  let rawDishes: Array<Record<string, unknown>> = [];
  let reviews: Array<Record<string, unknown>> = [];
  let coupons: Array<Record<string, unknown>> = [];

  if (useSupabaseBackend()) {
    const supa = await supaFetchPublicCatalog();
    if (supa) {
      categories = supa.categories as Array<Record<string, unknown>>;
      publicChefs = supa.chefs.map((c) => ({
        ...c,
        distanceKm: calculateDistanceKm(userLoc, {
          latitude: Number(c.latitude),
          longitude: Number(c.longitude),
        }),
      }));
      const chefMap = new Map(publicChefs.map((c) => [String(c.id), c]));
      rawDishes = (supa.items as Array<Record<string, unknown>>).map((item) => {
        const chef = chefMap.get(String(item.chef_id));
        const cat = item.food_categories as { slug?: string; name?: string; name_te?: string } | null;
        const imgs = (item.food_images as Array<{ image_url: string; is_primary: boolean }>) || [];
        const primaryImg = imgs.find((i) => i.is_primary) || imgs[0];
        return {
          id: item.id,
          chef_id: item.chef_id,
          category_id: item.category_id,
          category_slug: cat?.slug || "",
          category_name: cat?.name || "",
          category_name_te: cat?.name_te || "",
          name: item.name,
          name_te: item.name_te,
          description: item.description,
          description_te: item.description_te,
          cuisine: item.cuisine,
          ingredients: Array.isArray(item.ingredients) ? item.ingredients : [],
          dietary_type: item.dietary_type,
          spice_level: item.spice_level,
          price: Number(item.price),
          serving_size: item.serving_size,
          prep_time_mins: item.prep_time_mins,
          daily_stock: item.daily_stock,
          is_available: Boolean(item.is_available),
          is_todays_special: Boolean(item.is_todays_special),
          rating_avg: Number(item.rating_avg || 0),
          rating_count: Number(item.rating_count || 0),
          order_count: Number(item.order_count || 0),
          kitchen_name: chef?.kitchen_name || "",
          kitchen_name_te: chef?.kitchen_name_te || null,
          chef_locality: chef?.locality || "",
          chef_rating: chef?.rating_avg || 0,
          fssai_verified: Boolean(chef?.fssai_verified),
          image_url: primaryImg?.image_url || "/images/dish-andhra-thali.jpg",
          distanceKm: Number(chef?.distanceKm ?? 2.5),
        };
      });
      reviews = (supa.reviews as Array<Record<string, unknown>>).map((r) => ({
        id: r.id,
        rating: r.rating,
        comment: r.comment,
        chef_reply: r.chef_reply,
        created_at: r.created_at,
        customer_name: (r.users as { full_name?: string } | null)?.full_name || "Customer",
        kitchen_name: (r.chef_profiles as { kitchen_name?: string } | null)?.kitchen_name || "",
        dish_name: (r.food_items as { name?: string } | null)?.name || null,
      }));
      coupons = supa.coupons as Array<Record<string, unknown>>;
    }
  } else {
    const db = getDb();
    categories = db
      .prepare("SELECT id, slug, name, name_te, icon, sort_order FROM food_categories ORDER BY sort_order ASC")
      .all() as Array<Record<string, unknown>>;

    // STRICT PUBLIC PROJECTION ONLY — no user_id, KYC docs, earnings, or admin metadata!
    const rawChefs = db
      .prepare(
        `SELECT cp.id, cp.kitchen_name, cp.kitchen_name_te, cp.bio, cp.bio_te,
                cp.specialties, cp.locality, cp.city, cp.latitude, cp.longitude,
                cp.kitchen_photo_urls, cp.is_accepting_orders, cp.avg_prep_time_mins,
                cp.rating_avg, cp.rating_count, cp.subscription_pause_policy,
                CASE WHEN cp.fssai_license_number IS NOT NULL AND length(trim(cp.fssai_license_number)) > 0 THEN 1 ELSE 0 END AS fssai_verified,
                u.full_name as chef_name
         FROM chef_profiles cp
         JOIN users u ON u.id = cp.user_id
         WHERE cp.verification_status = 'verified' AND u.status = 'active'
         ORDER BY cp.rating_avg DESC`
      )
      .all() as Array<Record<string, unknown>>;

    publicChefs = rawChefs
      .map((c) => {
        const distanceKm = calculateDistanceKm(userLoc, {
          latitude: Number(c.latitude),
          longitude: Number(c.longitude),
        });
        return {
          id: c.id,
          kitchen_name: c.kitchen_name,
          kitchen_name_te: c.kitchen_name_te,
          chef_name: c.chef_name,
          bio: c.bio,
          bio_te: c.bio_te,
          specialties: JSON.parse(String(c.specialties || "[]")),
          locality: c.locality,
          city: c.city,
          kitchen_photo_urls: JSON.parse(String(c.kitchen_photo_urls || "[]")),
          is_accepting_orders: Boolean(c.is_accepting_orders),
          avg_prep_time_mins: c.avg_prep_time_mins,
          rating_avg: c.rating_avg,
          rating_count: c.rating_count,
          subscription_pause_policy: c.subscription_pause_policy,
          fssai_verified: Boolean(c.fssai_verified),
          distanceKm,
        };
      })
      .sort((a, b) => Number(a.distanceKm) - Number(b.distanceKm));

    const chefDistanceMap = new Map(publicChefs.map((c) => [String(c.id), Number(c.distanceKm)]));

    const dbDishes = db
      .prepare(
        `SELECT fi.id, fi.chef_id, fi.category_id, fi.name, fi.name_te,
                fi.description, fi.description_te, fi.cuisine, fi.ingredients,
                fi.dietary_type, fi.spice_level, fi.price, fi.serving_size,
                fi.prep_time_mins, fi.daily_stock, fi.is_available, fi.is_todays_special,
                fi.rating_avg, fi.rating_count, fi.order_count,
                fc.slug as category_slug, fc.name as category_name, fc.name_te as category_name_te,
                cp.kitchen_name, cp.kitchen_name_te, cp.locality as chef_locality, cp.rating_avg as chef_rating,
                CASE WHEN cp.fssai_license_number IS NOT NULL THEN 1 ELSE 0 END as fssai_verified,
                COALESCE((SELECT image_url FROM food_images WHERE food_item_id = fi.id ORDER BY is_primary DESC LIMIT 1), '/images/dish-andhra-thali.jpg') as image_url
         FROM food_items fi
         JOIN food_categories fc ON fc.id = fi.category_id
         JOIN chef_profiles cp ON cp.id = fi.chef_id
         JOIN users u ON u.id = cp.user_id
         WHERE fi.is_approved = 1 AND cp.verification_status = 'verified' AND u.status = 'active'
         ORDER BY fi.order_count DESC, fi.rating_avg DESC`
      )
      .all() as Array<Record<string, unknown>>;

    rawDishes = dbDishes.map((d) => ({
      ...d,
      ingredients: JSON.parse(String(d.ingredients || "[]")),
      is_available: Boolean(d.is_available),
      is_todays_special: Boolean(d.is_todays_special),
      fssai_verified: Boolean(d.fssai_verified),
      distanceKm: chefDistanceMap.get(String(d.chef_id)) ?? 2.5,
    }));

    reviews = db
      .prepare(
        `SELECT r.id, r.rating, r.comment, r.chef_reply, r.created_at,
                u.full_name as customer_name, cp.kitchen_name, fi.name as dish_name
         FROM reviews r
         JOIN users u ON u.id = r.customer_id
         JOIN chef_profiles cp ON cp.id = r.chef_id
         LEFT JOIN food_items fi ON fi.id = r.food_item_id
         ORDER BY r.created_at DESC LIMIT 8`
      )
      .all() as Array<Record<string, unknown>>;

    coupons = db
      .prepare(
        `SELECT code, title, discount_type, discount_value, min_order_amount, max_discount_amount
         FROM coupons WHERE is_active = 1 AND valid_until > datetime('now')`
      )
      .all() as Array<Record<string, unknown>>;
  }

  const dishes = rawDishes.filter((d) => {
    if (chefId && d.chef_id !== chefId) return false;
    if (category && d.category_slug !== category && d.category_id !== category) return false;
    if (cuisine && String(d.cuisine).toLowerCase() !== cuisine.toLowerCase()) return false;
    if (dietary && dietary !== "all" && d.dietary_type !== dietary) return false;
    if (spice && spice !== "all" && d.spice_level !== spice) return false;
    if (maxPrice !== null && Number(d.price) > maxPrice) return false;
    if (query) {
      const hay = `${d.name} ${d.name_te || ""} ${d.description} ${d.cuisine} ${d.kitchen_name} ${JSON.stringify(d.ingredients)}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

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
      chefId: publicChefs[0]?.id || "chef_lakshmi_01",
      chefName: String(publicChefs[0]?.kitchen_name || "Lakshmi's Andhra Inti Vanta"),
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
      chefId: publicChefs[0]?.id || "chef_lakshmi_01",
      chefName: String(publicChefs[0]?.kitchen_name || "Lakshmi's Andhra Inti Vanta"),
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
      chefId: publicChefs[2]?.id || publicChefs[0]?.id || "chef_priya_03",
      chefName: String(publicChefs[2]?.kitchen_name || "Priya's Homely North Tiffins"),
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
      chefId: publicChefs[2]?.id || publicChefs[0]?.id || "chef_priya_03",
      chefName: String(publicChefs[2]?.kitchen_name || "Priya's Homely North Tiffins"),
      description: "Gentle evening meals: foxtail millet khichdi, phulkas, moong dal & buttermilk.",
      policy: "Pause up to 6 days/month with 12 hours notice.",
    },
  ];

  return NextResponse.json({
    locality,
    localities: HYDERABAD_LOCALITIES,
    categories,
    chefs: publicChefs,
    dishes,
    todaysSpecials: dishes.filter((d) => Boolean(d.is_todays_special)),
    reviews,
    coupons,
    subscriptionPlans,
    settings: getPlatformSettings(),
  });
}
