import { GoogleGenAI } from "@google/genai";
import { getDb } from "./db";
import type { Language } from "./types";

export const AI_SAFETY_DISCLAIMER =
  "AI suggestions are for taste discovery and meal-planning inspiration only and are NOT medical, clinical, allergy, or nutritional safety guarantees. Always verify ingredients and allergens directly with the home chef.";

export const AI_SAFETY_DISCLAIMER_TE =
  "AI సూచనలు కేవలం రుచి మరియు భోజన ప్రణాళిక కోసం మాత్రమే; ఇవి వైద్య, అలర్జీ లేదా పోషకాహార భద్రతా హామీలు కావు. దయచేసి పదార్థాలను హోమ్ చెఫ్‌తో నేరుగా నిర్ధారించుకోండి.";

interface CatalogDish {
  id: string;
  name: string;
  name_te: string | null;
  description: string;
  cuisine: string;
  dietary_type: string;
  spice_level: string;
  price: number;
  prep_time_mins: number;
  rating_avg: number;
  kitchen_name: string;
  locality: string;
  image_url: string;
  ingredients: string;
}

function getAvailableCatalog(): CatalogDish[] {
  const db = getDb();
  return db
    .prepare(
      `SELECT fi.id, fi.name, fi.name_te, fi.description, fi.cuisine, fi.dietary_type,
              fi.spice_level, fi.price, fi.prep_time_mins, fi.rating_avg, fi.ingredients,
              cp.kitchen_name, cp.locality,
              COALESCE((SELECT image_url FROM food_images WHERE food_item_id = fi.id ORDER BY is_primary DESC LIMIT 1), '/images/dish-andhra-thali.jpg') as image_url
       FROM food_items fi
       JOIN chef_profiles cp ON cp.id = fi.chef_id
       WHERE fi.is_available = 1 AND fi.is_approved = 1 AND cp.verification_status = 'verified'
       ORDER BY fi.rating_avg DESC, fi.order_count DESC`
    )
    .all() as unknown as CatalogDish[];
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({ apiKey });
}

/**
 * Natural Language Smart Search & Personalized Recommendations
 * Uses @google/genai (gemini-helium) via Interactions API when GEMINI_API_KEY is configured,
 * and falls back cleanly to a deterministic semantic scorer in local test mode.
 */
export async function runSmartFoodSearch(params: {
  query: string;
  dietaryPreference?: string;
  spicePreference?: string;
  maxPrice?: number;
  language?: Language;
}): Promise<{
  mode: "gemini_live" | "local_ai_engine";
  summary: string;
  extractedFilters: {
    dietary?: string;
    spice?: string;
    maxPrice?: number;
    cuisine?: string;
  };
  matches: CatalogDish[];
  disclaimer: string;
}> {
  const catalog = getAvailableCatalog();
  const q = params.query.toLowerCase();
  const lang = params.language || "en";

  // Extract structured intent deterministically first (fast & always reliable)
  const priceMatch = q.match(/(?:under|below|less than|<=|₹|rs\.?\s*)(\d{2,4})/);
  const extractedMaxPrice = params.maxPrice ?? (priceMatch ? Number(priceMatch[1]) : undefined);

  let extractedDietary = params.dietaryPreference && params.dietaryPreference !== "all" ? params.dietaryPreference : undefined;
  if (!extractedDietary) {
    if (/\bjain\b|no onion|no garlic|satvik/.test(q)) extractedDietary = "jain";
    else if (/\bnon[- ]?veg\b|chicken|mutton|meat/.test(q)) extractedDietary = "non_veg";
    else if (/\begg\b|eggetarian/.test(q)) extractedDietary = "eggetarian";
    else if (/\bveg\b|vegetarian|శాకాహార/.test(q)) extractedDietary = "veg";
  }

  let extractedSpice = params.spicePreference;
  if (!extractedSpice) {
    if (/\bspicy\b|hot|guntur|kara|కారం/.test(q)) extractedSpice = "spicy";
    else if (/\bmild\b|light|less spicy|kid|comfort/.test(q)) extractedSpice = "mild";
  }

  let extractedCuisine: string | undefined;
  if (/andhra|telugu|gongura|pappu|pesarattu|ఆంధ్ర/.test(q)) extractedCuisine = "Andhra";
  else if (/hyderabad|biryani|nizam|dum|బిర్యానీ/.test(q)) extractedCuisine = "Hyderabadi";
  else if (/north|paneer|roti|phulka|dal|jain/.test(q)) extractedCuisine = "North Indian";
  else if (/dosa|idli|tiffin|breakfast|టిఫిన్/.test(q)) extractedCuisine = "South Indian";
  else if (/millet|healthy|diet|light|korra|సిరిధాన్య/.test(q)) extractedCuisine = "Healthy Indian";
  else if (/sweet|laddu|pootharekulu|chai|snack|పిండివంట/.test(q)) extractedCuisine = "Telugu Traditional";

  const scored = catalog
    .filter((d) => {
      if (extractedMaxPrice && d.price > extractedMaxPrice) return false;
      if (extractedDietary && d.dietary_type !== extractedDietary) return false;
      return true;
    })
    .map((d) => {
      let score = d.rating_avg * 10;
      const haystack = `${d.name} ${d.name_te || ""} ${d.description} ${d.cuisine} ${d.ingredients} ${d.kitchen_name} ${d.locality}`.toLowerCase();
      for (const token of q.split(/\s+/).filter((w) => w.length > 2)) {
        if (haystack.includes(token)) score += 18;
      }
      if (extractedCuisine && d.cuisine.toLowerCase().includes(extractedCuisine.toLowerCase())) {
        score += 25;
      }
      if (extractedSpice && d.spice_level === extractedSpice) {
        score += 15;
      }
      return { dish: d, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((x) => x.dish);

  const ai = getGeminiClient();
  if (ai && scored.length > 0) {
    try {
      const compactMenu = scored
        .map((d) => `- ${d.name} (₹${d.price}, ${d.cuisine}, ${d.dietary_type}, ${d.spice_level} spice, by ${d.kitchen_name})`)
        .join("\n");
      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        system_instruction:
          "You are FoodNearMe's friendly Indian homemade food concierge. Reply in 2 concise sentences recommending the top matching homemade dishes from the provided list. Never make medical, disease-curing, or nutritional safety guarantees. Respond in " +
          (lang === "te" ? "Telugu" : "English") +
          ".",
        input: `Customer search: "${params.query}"\nTop matching homemade dishes:\n${compactMenu}`,
      });
      const text = interaction.output_text;
      if (text) {
        return {
          mode: "gemini_live",
          summary: text,
          extractedFilters: {
            dietary: extractedDietary,
            spice: extractedSpice,
            maxPrice: extractedMaxPrice,
            cuisine: extractedCuisine,
          },
          matches: scored,
          disclaimer: lang === "te" ? AI_SAFETY_DISCLAIMER_TE : AI_SAFETY_DISCLAIMER,
        };
      }
    } catch {
      // Fallback cleanly to deterministic engine
    }
  }

  const topNames = scored.slice(0, 3).map((d) => `${d.name} (₹${d.price})`).join(", ");
  const summary =
    scored.length > 0
      ? lang === "te"
        ? `మీ కోరికకు సరిపోయే ${scored.length} తాజా ఇంటి వంటకాలు కనుగొనబడ్డాయి: ${topNames}.`
        : `Found ${scored.length} freshly cooked homemade dishes matching your taste: ${topNames}.`
      : lang === "te"
      ? "మీ ఫిల్టర్లకు సరిపోయే వంటకాలు లేవు — ధర లేదా ఆహార ప్రాధాన్యతను మార్చి చూడండి."
      : "No exact matches under those constraints — try raising the price limit or clearing a dietary filter.";

  return {
    mode: "local_ai_engine",
    summary,
    extractedFilters: {
      dietary: extractedDietary,
      spice: extractedSpice,
      maxPrice: extractedMaxPrice,
      cuisine: extractedCuisine,
    },
    matches: scored,
    disclaimer: lang === "te" ? AI_SAFETY_DISCLAIMER_TE : AI_SAFETY_DISCLAIMER,
  };
}

/**
 * AI Meal Planner (Weekly/Daily homemade plan builder)
 */
export async function generateAiMealPlan(params: {
  days: number;
  dietaryPreference: string;
  spicePreference: string;
  budgetPerDay: number;
  language?: Language;
}): Promise<{
  mode: "gemini_live" | "local_ai_engine";
  title: string;
  estimatedTotal: number;
  plan: Array<{
    day: string;
    breakfast: { name: string; price: number; chef: string; dishId: string };
    lunch: { name: string; price: number; chef: string; dishId: string };
    dinner: { name: string; price: number; chef: string; dishId: string };
    dayTotal: number;
  }>;
  note: string;
  disclaimer: string;
}> {
  const catalog = getAvailableCatalog();
  const lang = params.language || "en";
  const filtered = catalog.filter((d) => {
    if (params.dietaryPreference === "veg") return d.dietary_type === "veg" || d.dietary_type === "jain";
    if (params.dietaryPreference === "jain") return d.dietary_type === "jain";
    if (params.dietaryPreference === "eggetarian") return d.dietary_type !== "non_veg";
    return true;
  });
  const pool = filtered.length >= 3 ? filtered : catalog;

  const breakfastPool = pool.filter((d) => d.cuisine === "South Indian" || d.price <= 130);
  const lunchPool = pool.filter((d) => d.price >= 145 && d.price <= Math.max(260, params.budgetPerDay));
  const dinnerPool = pool.filter((d) => d.spice_level !== "spicy" || params.spicePreference === "spicy");

  const bList = breakfastPool.length ? breakfastPool : pool;
  const lList = lunchPool.length ? lunchPool : pool;
  const dList = dinnerPool.length ? dinnerPool : pool;

  const dayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const numDays = Math.min(Math.max(params.days || 5, 1), 7);
  const plan = [];
  let estimatedTotal = 0;

  for (let i = 0; i < numDays; i++) {
    const b = bList[i % bList.length];
    const l = lList[(i + 1) % lList.length];
    const d = dList[(i + 2) % dList.length];
    const dayTotal = b.price + l.price + d.price;
    estimatedTotal += dayTotal;
    plan.push({
      day: dayNames[i],
      breakfast: { name: b.name, price: b.price, chef: b.kitchen_name, dishId: b.id },
      lunch: { name: l.name, price: l.price, chef: l.kitchen_name, dishId: l.id },
      dinner: { name: d.name, price: d.price, chef: d.kitchen_name, dishId: d.id },
      dayTotal,
    });
  }

  let mode: "gemini_live" | "local_ai_engine" = "local_ai_engine";
  let note =
    lang === "te"
      ? `${numDays} రోజుల ఇంటి భోజన ప్రణాళిక — మీ ${params.dietaryPreference} మరియు ${params.spicePreference} రుచి ప్రాధాన్యతల ప్రకారం రూపొందించబడింది.`
      : `Curated ${numDays}-day homemade meal rotation balanced across verified local kitchens around your ₹${params.budgetPerDay}/day target.`;

  const ai = getGeminiClient();
  if (ai) {
    try {
      const resp = await ai.interactions.create({
        model: "gemini-helium",
        system_instruction:
          "Summarize this homemade Indian meal plan in 2 warm sentences focusing on flavor variety and local home chefs. Never make medical or nutritional safety guarantees.",
        input: JSON.stringify({ days: numDays, dietary: params.dietaryPreference, sample: plan.slice(0, 2) }),
      });
      if (resp.output_text) {
        note = resp.output_text;
        mode = "gemini_live";
      }
    } catch {
      // keep fallback note
    }
  }

  return {
    mode,
    title: `${numDays}-Day Homemade Meal Plan (${params.dietaryPreference.toUpperCase()})`,
    estimatedTotal,
    plan,
    note,
    disclaimer: lang === "te" ? AI_SAFETY_DISCLAIMER_TE : AI_SAFETY_DISCLAIMER,
  };
}

/**
 * AI Customer Support Chatbot
 */
export async function answerSupportChat(params: {
  message: string;
  language?: Language;
  recentOrderNumber?: string;
}): Promise<{
  mode: "gemini_live" | "local_ai_engine";
  reply: string;
  suggestedActions: string[];
  disclaimer: string;
}> {
  const lang = params.language || "en";
  const m = params.message.toLowerCase();

  const ai = getGeminiClient();
  if (ai) {
    try {
      const resp = await ai.interactions.create({
        model: "gemini-helium",
        system_instruction:
          "You are FoodNearMe's helpful customer support assistant for an Indian homemade food marketplace (English & Telugu). Help with order tracking, multi-provider delivery (FoodNearMe Own Fleet, Shadowfax, Shiprocket Quick, ONDC, Zomato/Swiggy partner), subscriptions (pause/resume/cancel), cancellations, refunds, and becoming a verified home chef. Never invent fake tracking updates or medical/nutritional safety guarantees. Keep replies concise and actionable.",
        input: `Language: ${lang}\nRecent order: ${params.recentOrderNumber || "none"}\nUser message: ${params.message}`,
      });
      if (resp.output_text) {
        return {
          mode: "gemini_live",
          reply: resp.output_text,
          suggestedActions: ["Track my order", "Manage subscriptions", "Raise a support ticket"],
          disclaimer: lang === "te" ? AI_SAFETY_DISCLAIMER_TE : AI_SAFETY_DISCLAIMER,
        };
      }
    } catch {
      // fallback cleanly
    }
  }

  let reply =
    "I can help with dish discovery, live multi-provider delivery tracking, meal subscription pauses/cancellations, refunds, or home chef onboarding. What would you like to check?";
  let suggestedActions = ["Track live order", "Browse meal subscriptions", "Open support ticket"];

  if (/track|where|rider|delivery|late|status/.test(m)) {
    reply =
      "You can monitor every live step (Chef Accepted → Preparing → Rider Assigned → Picked Up → Out for Delivery) in the Track Orders tab. FoodNearMe coordinates FoodNearMe Delivery Partners, Shadowfax, Shiprocket Quick, and ONDC automatically — and if a provider delays, our engine falls back without charging you twice.";
    suggestedActions = ["Open Track Orders", "Raise delivery ticket"];
  } else if (/cancel|refund|money|double/.test(m)) {
    reply =
      "Orders can be cancelled directly from your Orders page before pickup, which automatically files a refund request for paid Razorpay orders. Also, our payment engine locks a single idempotent payment per order — delivery retries never charge you twice.";
    suggestedActions = ["View My Orders", "Request refund ticket"];
  } else if (/subscri|tiffin|monthly|pause|plan/.test(m)) {
    reply =
      "You can subscribe to Daily, Weekly, Monthly, or Custom Breakfast/Lunch/Dinner plans in the Meal Plans section, and pause, resume, or cancel anytime according to the home chef's transparent policy.";
    suggestedActions = ["Explore Meal Plans", "Manage My Subscriptions"];
  } else if (/chef|sell|fssai|kitchen|register/.test(m)) {
    reply =
      "To join as a Home Chef, register with the Home Chef role and submit your kitchen details, FSSAI license number, and masked ID proof. Our Admin team verifies every kitchen before listings go live.";
    suggestedActions = ["Go to Home Chef Dashboard"];
  } else if (/allerg|diabet|medic|safe|pregnant|nutri|calorie/.test(m)) {
    reply =
      "Please note that FoodNearMe AI cannot provide medical, clinical, or nutritional safety guarantees. You can filter dishes by Pure Veg, Jain (no onion/garlic), Eggetarian, or spice level, and inspect each dish's full ingredient list or message the home chef directly.";
    suggestedActions = ["Filter Pure Veg / Jain Dishes"];
  }

  return {
    mode: "local_ai_engine",
    reply,
    suggestedActions,
    disclaimer: lang === "te" ? AI_SAFETY_DISCLAIMER_TE : AI_SAFETY_DISCLAIMER,
  };
}

/**
 * PHASE 5 — Personalized Recommendations grounded in real customer profile,
 * favourites, and past order history (plus optional Gemini rationale).
 */
export async function getPersonalizedRecommendations(params: {
  userId?: string | null;
  language?: Language;
}): Promise<{
  mode: "gemini_live" | "personalized_affinity";
  headline: string;
  signalsUsed: string[];
  dishes: Array<CatalogDish & { matchReason: string; affinityScore: number }>;
  disclaimer: string;
}> {
  const catalog = getAvailableCatalog();
  const lang = params.language || "en";
  const db = getDb();
  const signalsUsed: string[] = [];

  let dietaryPref = "all";
  let spicePref = "medium";
  let favCuisines: string[] = [];
  const favDishIds = new Set<string>();
  const favChefIds = new Set<string>();
  const orderedDishCounts = new Map<string, number>();
  const orderedCuisines = new Map<string, number>();

  if (params.userId) {
    const profile = db
      .prepare("SELECT dietary_preference, spice_preference, favourite_cuisines FROM customer_profiles WHERE user_id = ?")
      .get(params.userId) as
      | { dietary_preference: string; spice_preference: string; favourite_cuisines: string }
      | undefined;

    if (profile) {
      dietaryPref = profile.dietary_preference || "all";
      spicePref = profile.spice_preference || "medium";
      try {
        favCuisines = JSON.parse(profile.favourite_cuisines || "[]");
      } catch {
        favCuisines = [];
      }
      signalsUsed.push(`Dietary: ${dietaryPref}`, `Spice: ${spicePref}`);
    }

    const favs = db
      .prepare("SELECT target_type, target_id FROM favourites WHERE user_id = ?")
      .all(params.userId) as Array<{ target_type: string; target_id: string }>;
    for (const f of favs) {
      if (f.target_type === "dish") favDishIds.add(f.target_id);
      if (f.target_type === "chef") favChefIds.add(f.target_id);
    }
    if (favs.length > 0) signalsUsed.push(`${favs.length} saved favourite(s)`);

    const pastItems = db
      .prepare(
        `SELECT oi.food_item_id, fi.cuisine, SUM(oi.quantity) as qty
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         JOIN food_items fi ON fi.id = oi.food_item_id
         WHERE o.customer_id = ? AND o.status != 'cancelled'
         GROUP BY oi.food_item_id, fi.cuisine`
      )
      .all(params.userId) as Array<{ food_item_id: string; cuisine: string; qty: number }>;

    for (const p of pastItems) {
      orderedDishCounts.set(p.food_item_id, Number(p.qty));
      orderedCuisines.set(p.cuisine, (orderedCuisines.get(p.cuisine) || 0) + Number(p.qty));
    }
    if (pastItems.length > 0) signalsUsed.push(`${pastItems.length} past ordered dish pattern(s)`);
  }

  const ranked = catalog
    .filter((d) => {
      if (dietaryPref === "veg") return d.dietary_type === "veg" || d.dietary_type === "jain";
      if (dietaryPref === "jain") return d.dietary_type === "jain";
      if (dietaryPref === "eggetarian") return d.dietary_type !== "non_veg";
      return true;
    })
    .map((d) => {
      let score = d.rating_avg * 12;
      const reasons: string[] = [];

      if (favDishIds.has(d.id)) {
        score += 35;
        reasons.push("In your favourites");
      }
      if ((orderedDishCounts.get(d.id) || 0) > 0) {
        score += 24;
        reasons.push("Previously loved");
      }
      if ((orderedCuisines.get(d.cuisine) || 0) > 0) {
        score += 18;
        reasons.push(`Matches your ${d.cuisine} taste`);
      }
      if (favCuisines.some((c) => d.cuisine.toLowerCase().includes(c.toLowerCase()))) {
        score += 14;
        if (!reasons.length) reasons.push(`Top ${d.cuisine} home pick`);
      }
      if (d.spice_level === spicePref) {
        score += 10;
      }
      if (reasons.length === 0) {
        reasons.push(`Rated ${d.rating_avg.toFixed(1)}★ near you`);
      }

      return {
        ...d,
        affinityScore: Math.round(score),
        matchReason: reasons[0],
      };
    })
    .sort((a, b) => b.affinityScore - a.affinityScore)
    .slice(0, 4);

  let mode: "gemini_live" | "personalized_affinity" = "personalized_affinity";
  let headline =
    params.userId && signalsUsed.length > 0
      ? lang === "te"
        ? "మీ గత ఆర్డర్లు మరియు రుచి ప్రాధాన్యతల ఆధారంగా ప్రత్యేకంగా ఎంపిక చేసినవి"
        : "Picked for your palate from your past orders, favourites & spice preference"
      : lang === "te"
      ? "మీ ప్రాంతంలో అత్యధిక రేటింగ్ పొందిన ఇంటి వంటకాలు"
      : "Top-rated homemade dishes loved by neighbours around you";

  const ai = getGeminiClient();
  if (ai && ranked.length > 0 && params.userId) {
    try {
      const resp = await ai.interactions.create({
        model: "gemini-helium",
        system_instruction:
          "Write a single short, appetizing 12-word headline summarizing why these homemade Indian dishes match the user's preferences. Never make medical or nutritional claims.",
        input: JSON.stringify({
          language: lang,
          signalsUsed,
          topDishes: ranked.map((r) => `${r.name} (${r.cuisine})`),
        }),
      });
      if (resp.output_text) {
        headline = resp.output_text.trim();
        mode = "gemini_live";
      }
    } catch {
      // keep affinity headline
    }
  }

  return {
    mode,
    headline,
    signalsUsed,
    dishes: ranked,
    disclaimer: lang === "te" ? AI_SAFETY_DISCLAIMER_TE : AI_SAFETY_DISCLAIMER,
  };
}

