"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Search,
  Sparkles,
  MapPin,
  Star,
  Clock,
  Heart,
  ShieldCheck,
  Flame,
  Utensils,
  CalendarHeart,
  X,
  Plus,
  Truck,
  CheckCircle2,
  SlidersHorizontal,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { t } from "@/lib/i18n";
import { HYDERABAD_LOCALITIES } from "@/lib/delivery/geo";

interface Category {
  id: string;
  slug: string;
  name: string;
  name_te: string;
}

interface ChefCard {
  id: string;
  kitchen_name: string;
  kitchen_name_te: string | null;
  chef_name: string;
  bio: string;
  bio_te: string | null;
  specialties: string[];
  locality: string;
  fssai_verified: boolean;
  kitchen_photo_urls: string[];
  avg_prep_time_mins: number;
  rating_avg: number;
  rating_count: number;
  distanceKm: number;
}

interface DishCard {
  id: string;
  chef_id: string;
  name: string;
  name_te: string | null;
  description: string;
  description_te: string | null;
  cuisine: string;
  ingredients: string[];
  dietary_type: "veg" | "non_veg" | "eggetarian" | "jain";
  spice_level: "mild" | "medium" | "spicy";
  price: number;
  serving_size: string;
  prep_time_mins: number;
  daily_stock: number;
  is_available: boolean;
  is_todays_special: boolean;
  rating_avg: number;
  rating_count: number;
  kitchen_name: string;
  kitchen_name_te: string | null;
  chef_locality: string;
  fssai_verified: boolean;
  image_url: string;
  distanceKm: number;
}

interface PersonalizedPick {
  id: string;
  name: string;
  name_te: string | null;
  price: number;
  cuisine: string;
  kitchen_name: string;
  image_url: string;
  rating_avg: number;
  matchReason: string;
}

interface SubPlan {
  id: string;
  planName: string;
  planNameTe: string;
  planType: "daily" | "weekly" | "monthly" | "custom";
  mealSlot: "breakfast" | "lunch" | "dinner" | "combo";
  dietaryType: "veg" | "non_veg" | "eggetarian" | "jain";
  mealsPerCycle: number;
  price: number;
  chefId: string;
  chefName: string;
  description: string;
  policy: string;
}

interface ReviewCard {
  id: string;
  rating: number;
  comment: string;
  chef_reply: string | null;
  customer_name: string;
  kitchen_name: string;
  dish_name: string | null;
}

export default function HomePage() {
  const {
    lang,
    locality,
    setLocality,
    addToCart,
    applyCouponToCart,
    favourites,
    toggleFavourite,
    user,
    setAuthModalOpen,
    showToast,
  } = useApp();

  const [categories, setCategories] = useState<Category[]>([]);
  const [chefs, setChefs] = useState<ChefCard[]>([]);
  const [dishes, setDishes] = useState<DishCard[]>([]);
  const [todaysSpecials, setTodaysSpecials] = useState<DishCard[]>([]);
  const [plans, setPlans] = useState<SubPlan[]>([]);
  const [reviews, setReviews] = useState<ReviewCard[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [selectedChefId, setSelectedChefId] = useState("");
  const [dietary, setDietary] = useState("all");
  const [spice, setSpice] = useState("all");
  const [maxPrice, setMaxPrice] = useState<string>("");

  // AI personalized rail & quick search banner
  const [personalized, setPersonalized] = useState<{
    headline: string;
    signalsUsed: string[];
    dishes: PersonalizedPick[];
    disclaimer: string;
  } | null>(null);
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [aiDisclaimer, setAiDisclaimer] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  // Dish detail native <dialog>
  const [activeDish, setActiveDish] = useState<DishCard | null>(null);
  const dishDialogRef = useRef<HTMLDialogElement>(null);

  const loadCatalog = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ locality });
      if (searchQuery.trim()) params.set("q", searchQuery.trim());
      if (selectedCategory) params.set("category", selectedCategory);
      if (selectedChefId) params.set("chefId", selectedChefId);
      if (dietary !== "all") params.set("dietary", dietary);
      if (spice !== "all") params.set("spice", spice);
      if (maxPrice) params.set("maxPrice", maxPrice);

      const res = await fetch(`/api/catalog?${params.toString()}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setCategories(data.categories || []);
        setChefs(data.chefs || []);
        setDishes(data.dishes || []);
        setTodaysSpecials(data.todaysSpecials || []);
        setPlans(data.subscriptionPlans || []);
        setReviews(data.reviews || []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCatalog();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locality, selectedCategory, selectedChefId, dietary, spice, maxPrice]);

  useEffect(() => {
    fetch(`/api/ai/recommendations?lang=${lang}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.dishes?.length) setPersonalized(d);
      })
      .catch(() => {});
  }, [user?.id, lang, favourites.length]);

  useEffect(() => {
    const dialog = dishDialogRef.current;
    if (!dialog) return;
    if (activeDish && !dialog.open) dialog.showModal();
    else if (!activeDish && dialog.open) dialog.close();
  }, [activeDish]);

  const handleAiSmartSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    await loadCatalog();
    if (searchQuery.trim().length < 3) {
      setAiSummary(null);
      return;
    }
    setAiLoading(true);
    try {
      const res = await fetch("/api/ai/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: searchQuery,
          dietaryPreference: dietary,
          spicePreference: spice !== "all" ? spice : undefined,
          maxPrice: maxPrice ? Number(maxPrice) : undefined,
          language: lang,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setAiSummary(data.summary);
        setAiDisclaimer(data.disclaimer);
      }
    } finally {
      setAiLoading(false);
    }
  };

  const handleQuickSubscribe = async (plan: SubPlan) => {
    if (!user) {
      showToast("Sign in to activate your homemade meal subscription.", "info");
      setAuthModalOpen(true);
      return;
    }
    const res = await fetch("/api/subscriptions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chefId: plan.chefId,
        planName: plan.planName,
        planType: plan.planType,
        mealSlot: plan.mealSlot,
        dietaryType: plan.dietaryType,
        mealsPerCycle: plan.mealsPerCycle,
        price: plan.price,
      }),
    });
    if (res.ok) {
      showToast(`Subscribed to ${plan.planName}! Manage pauses anytime in Subscriptions.`, "success");
    } else {
      const d = await res.json();
      showToast(d.error || "Could not start subscription.", "error");
    }
  };

  const isFav = (type: "chef" | "dish", id: string) =>
    favourites.some((f) => f.target_type === type && f.target_id === id);

  const dietaryDot = (type: DishCard["dietary_type"]) => {
    if (type === "non_veg") return "border-red-600 text-red-600 bg-red-600";
    if (type === "eggetarian") return "border-amber-600 text-amber-600 bg-amber-600";
    return "border-green-600 text-green-600 bg-green-600";
  };

  return (
    <div className="space-y-12 pb-12">
      {/* 1 & 2. PREMIUM HERO WITH LOCATION SELECTOR & AI SMART SEARCH BAR */}
      <section className="relative overflow-hidden border-b border-[var(--border-subtle)] bg-gradient-to-b from-orange-600/10 via-[var(--bg-page)] to-[var(--bg-page)]">
        <div className="max-w-7xl mx-auto px-4 py-8 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-5 fnm-animate-in">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-green-600/12 border border-green-600/25 text-green-700 dark:text-green-400 text-xs font-bold">
              <ShieldCheck className="h-4 w-4" />
              <span>{t(lang, "heroBadge")}</span>
            </div>

            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight leading-[1.12]">
              {t(lang, "heroTitle")}
            </h1>

            <p className="font-editorial italic text-orange-600 text-lg">
              &ldquo;{t(lang, "tagline")}&rdquo;
            </p>

            <p className="text-sm sm:text-base fnm-text-secondary max-w-2xl leading-relaxed">
              {t(lang, "heroSubtitle")}
            </p>

            {/* Mobile + Hero Location Selector & Smart Search Bar */}
            <form
              onSubmit={handleAiSmartSearch}
              className="p-2 rounded-2xl fnm-surface shadow-lg shadow-orange-950/5 flex flex-col sm:flex-row gap-2"
            >
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[var(--bg-surface-soft)] sm:w-52 shrink-0">
                <MapPin className="h-4 w-4 text-orange-600 shrink-0" />
                <select
                  aria-label="Choose your delivery locality"
                  value={locality}
                  onChange={(e) => setLocality(e.target.value)}
                  className="bg-transparent text-xs font-bold w-full focus:outline-none cursor-pointer"
                >
                  {HYDERABAD_LOCALITIES.map((l) => (
                    <option key={l.name} value={l.name} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2 flex-1 px-2">
                <Search className="h-4 w-4 fnm-text-muted shrink-0" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t(lang, "searchPlaceholder")}
                  className="w-full bg-transparent text-sm py-2 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={aiLoading}
                className="px-5 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-colors"
              >
                <Sparkles className="h-4 w-4" />
                <span>{aiLoading ? "Searching..." : t(lang, "smartSearchBtn")}</span>
              </button>
            </form>

            {aiSummary && (
              <div className="p-3.5 rounded-2xl bg-orange-600/10 border border-orange-600/25 text-xs space-y-1">
                <div className="font-bold text-orange-700 dark:text-orange-400 flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5" /> AI Recommendation
                </div>
                <p>{aiSummary}</p>
                {aiDisclaimer && <p className="text-[10px] fnm-text-muted">{aiDisclaimer}</p>}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-4 pt-1 text-xs fnm-text-secondary">
              <span className="flex items-center gap-1.5 font-semibold">
                <CheckCircle2 className="h-4 w-4 text-green-600" /> Admin-Verified Home Chefs
              </span>
              <span className="flex items-center gap-1.5 font-semibold">
                <Truck className="h-4 w-4 text-orange-600" /> Multi-Provider Smart Delivery
              </span>
              <span className="flex items-center gap-1.5 font-semibold">
                <CalendarHeart className="h-4 w-4 text-orange-600" /> Pauseable Tiffin Plans
              </span>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="relative rounded-3xl overflow-hidden shadow-2xl border border-[var(--border-subtle)] aspect-[16/11]">
              <img
                src="/images/hero-homestyle-spread.jpg"
                alt="Abundant authentic Indian homemade meal spread on warm wood table"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent p-5 text-white">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-amber-300 font-bold">
                      Freshly Cooked Today
                    </p>
                    <p className="font-bold text-sm">Andhra Thalis · Hyderabadi Biryani · Homestyle Tiffins</p>
                  </div>
                  <span className="px-3 py-1 rounded-full bg-green-600 text-white text-xs font-extrabold shrink-0">
                    From ₹110
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="max-w-7xl mx-auto px-4 space-y-12">
        {/* 3. PROMOTIONAL BANNER */}
        <section className="rounded-3xl bg-gradient-to-r from-orange-600 via-orange-500 to-amber-500 text-white p-6 sm:p-8 shadow-xl shadow-orange-600/20 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <span className="inline-block px-2.5 py-0.5 rounded-full bg-white/20 text-[11px] font-extrabold uppercase tracking-wider">
              Launch Offer · Hyderabad
            </span>
            <h2 className="text-xl sm:text-2xl font-extrabold">{t(lang, "promoTitle")}</h2>
            <p className="text-xs sm:text-sm text-orange-50 max-w-xl">{t(lang, "promoSubtitle")}</p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => applyCouponToCart("HOME50")}
              className="px-5 py-3 rounded-2xl bg-white text-orange-700 font-extrabold text-xs sm:text-sm hover:bg-orange-50 transition-colors shadow-md cursor-pointer"
            >
              {t(lang, "promoCta")}
            </button>
            <Link
              href="/subscriptions"
              className="px-5 py-3 rounded-2xl bg-zinc-900/25 hover:bg-zinc-900/35 border border-white/30 text-white font-bold text-xs sm:text-sm transition-colors"
            >
              {t(lang, "mealPlans")}
            </Link>
          </div>
        </section>

        {/* 4. FOOD CATEGORIES + DIETARY / PRICE / SPICE FILTERS */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl sm:text-2xl font-extrabold flex items-center gap-2">
              <Utensils className="h-5 w-5 text-orange-600" />
              {t(lang, "categoriesHeading")}
            </h2>
            {(selectedCategory || selectedChefId || dietary !== "all" || spice !== "all" || maxPrice || searchQuery) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory("");
                  setSelectedChefId("");
                  setDietary("all");
                  setSpice("all");
                  setMaxPrice("");
                  setSearchQuery("");
                  setAiSummary(null);
                }}
                className="text-xs font-bold text-orange-600 hover:underline cursor-pointer"
              >
                Reset All Filters
              </button>
            )}
          </div>

          <div className="flex gap-2.5 overflow-x-auto pb-2">
            <button
              type="button"
              onClick={() => setSelectedCategory("")}
              className={`px-4 py-2.5 rounded-2xl text-xs font-bold whitespace-nowrap border transition-all cursor-pointer ${
                selectedCategory === ""
                  ? "bg-orange-600 text-white border-orange-600 shadow-md shadow-orange-600/20"
                  : "fnm-surface hover:border-orange-500"
              }`}
            >
              {lang === "te" ? "అన్ని వంటకాలు" : "All Homemade"}
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.slug === selectedCategory ? "" : cat.slug)}
                className={`px-4 py-2.5 rounded-2xl text-xs font-bold whitespace-nowrap border transition-all cursor-pointer ${
                  selectedCategory === cat.slug
                    ? "bg-orange-600 text-white border-orange-600 shadow-md shadow-orange-600/20"
                    : "fnm-surface hover:border-orange-500"
                }`}
              >
                {lang === "te" ? cat.name_te : cat.name}
              </button>
            ))}
          </div>

          {/* Dietary, Spice & Price Filter Bar */}
          <div className="p-3.5 rounded-2xl fnm-surface flex flex-wrap items-center gap-3 text-xs">
            <span className="font-bold flex items-center gap-1 fnm-text-muted">
              <SlidersHorizontal className="h-3.5 w-3.5" /> Filters:
            </span>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["all", t(lang, "dietaryAll")],
                  ["veg", t(lang, "dietaryVeg")],
                  ["non_veg", t(lang, "dietaryNonVeg")],
                  ["eggetarian", t(lang, "dietaryEgg")],
                  ["jain", t(lang, "dietaryJain")],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setDietary(val)}
                  className={`px-3 py-1.5 rounded-xl font-bold cursor-pointer ${
                    dietary === val
                      ? "bg-green-600 text-white"
                      : "bg-[var(--bg-surface-soft)] fnm-text-secondary hover:text-green-600"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <select
              aria-label="Filter by spice level"
              value={spice}
              onChange={(e) => setSpice(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-[var(--bg-surface-soft)] border border-[var(--border-subtle)] font-semibold cursor-pointer"
            >
              <option value="all">Any Spice</option>
              <option value="mild">Mild / Comfort</option>
              <option value="medium">Medium Spice</option>
              <option value="spicy">Spicy Andhra/Hyd</option>
            </select>

            <select
              aria-label="Filter by max price"
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-[var(--bg-surface-soft)] border border-[var(--border-subtle)] font-semibold cursor-pointer"
            >
              <option value="">Any Price</option>
              <option value="150">Under ₹150</option>
              <option value="200">Under ₹200</option>
              <option value="250">Under ₹250</option>
            </select>
          </div>
        </section>

        {/* 5. NEARBY VERIFIED HOME CHEFS */}
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-xl sm:text-2xl font-extrabold">{t(lang, "nearbyChefsHeading")}</h2>
              <p className="text-xs fnm-text-muted">
                Sorted by distance from <strong>{locality}</strong> · Click a kitchen to view their menu
              </p>
            </div>
            <Link href="/chef" className="text-xs font-bold text-orange-600 hover:underline">
              Cook with FoodNearMe →
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {chefs.map((chef) => {
              const selected = selectedChefId === chef.id;
              return (
                <article
                  key={chef.id}
                  className={`rounded-3xl fnm-surface overflow-hidden transition-all hover:shadow-xl ${
                    selected ? "ring-2 ring-orange-600" : ""
                  }`}
                >
                  <div className="relative h-40">
                    <img
                      src={chef.kitchen_photo_urls[0] || "/images/dish-andhra-thali.jpg"}
                      alt={chef.kitchen_name}
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-green-700/90 text-white text-[11px] font-bold flex items-center gap-1 backdrop-blur-sm">
                      <ShieldCheck className="h-3.5 w-3.5" /> {t(lang, "verifiedKitchen")}
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleFavourite("chef", chef.id)}
                      aria-label={`Favourite ${chef.kitchen_name}`}
                      className="absolute top-3 right-3 h-8 w-8 rounded-full bg-black/45 text-white flex items-center justify-center hover:scale-110 transition-transform cursor-pointer"
                    >
                      <Heart
                        className={`h-4 w-4 ${isFav("chef", chef.id) ? "fill-red-500 text-red-500" : ""}`}
                      />
                    </button>
                  </div>
                  <div className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-extrabold text-base leading-snug">
                          {lang === "te" && chef.kitchen_name_te ? chef.kitchen_name_te : chef.kitchen_name}
                        </h3>
                        <p className="text-xs fnm-text-muted">
                          Chef {chef.chef_name} · {chef.locality} ({chef.distanceKm} km)
                        </p>
                      </div>
                      <span className="px-2 py-1 rounded-xl bg-green-600 text-white text-xs font-extrabold flex items-center gap-0.5 shrink-0">
                        <Star className="h-3 w-3 fill-white" /> {chef.rating_avg.toFixed(1)}
                      </span>
                    </div>

                    <p className="text-xs fnm-text-secondary line-clamp-2">
                      {lang === "te" && chef.bio_te ? chef.bio_te : chef.bio}
                    </p>

                    <div className="flex flex-wrap gap-1.5">
                      {chef.specialties.slice(0, 3).map((sp) => (
                        <span
                          key={sp}
                          className="px-2 py-0.5 rounded-lg bg-[var(--bg-surface-soft)] text-[11px] font-semibold"
                        >
                          {sp}
                        </span>
                      ))}
                    </div>

                    <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs">
                      <span className="fnm-text-muted flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5 text-orange-600" /> {chef.avg_prep_time_mins} {t(lang, "prepMins")}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedChefId(selected ? "" : chef.id)}
                        className="font-bold text-orange-600 hover:underline cursor-pointer"
                      >
                        {selected ? "Showing Kitchen Menu ✓" : "Filter Kitchen Menu →"}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* PHASE 5: PERSONALIZED AI RECOMMENDATIONS RAIL */}
        {personalized && personalized.dishes.length > 0 && (
          <section className="rounded-3xl p-6 bg-gradient-to-br from-orange-600/8 via-[var(--bg-surface)] to-green-600/8 border border-orange-600/20 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-orange-600">
                  <Sparkles className="h-3.5 w-3.5" /> Personalized For You
                </span>
                <h2 className="text-lg sm:text-xl font-extrabold mt-0.5">{personalized.headline}</h2>
              </div>
              {personalized.signalsUsed.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {personalized.signalsUsed.map((s) => (
                    <span key={s} className="px-2.5 py-0.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[10px] font-bold fnm-text-secondary">
                      {s}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {personalized.dishes.map((pick) => (
                <div key={pick.id} className="p-3.5 rounded-2xl fnm-surface flex flex-col justify-between gap-3 hover:border-orange-500 transition-colors">
                  <div className="flex items-center gap-3">
                    <img src={pick.image_url} alt={pick.name} className="h-16 w-16 rounded-2xl object-cover shrink-0" />
                    <div className="min-w-0">
                      <span className="inline-block px-2 py-0.5 rounded-md bg-green-600/12 text-green-700 dark:text-green-400 text-[10px] font-extrabold mb-1">
                        {pick.matchReason}
                      </span>
                      <h3 className="font-bold text-xs line-clamp-2">
                        {lang === "te" && pick.name_te ? pick.name_te : pick.name}
                      </h3>
                      <p className="text-[11px] fnm-text-muted truncate">{pick.kitchen_name}</p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)]">
                    <span className="font-extrabold text-sm text-orange-600">₹{pick.price}</span>
                    <button
                      type="button"
                      onClick={() => addToCart(pick.id, 1)}
                      className="px-3 py-1.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-[11px] font-bold cursor-pointer"
                    >
                      + Add
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <p className="text-[10px] fnm-text-muted">{personalized.disclaimer}</p>
          </section>
        )}

        {/* 6. POPULAR HOMEMADE DISHES */}
        <section id="explore-dishes" className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-xl sm:text-2xl font-extrabold">{t(lang, "popularDishesHeading")}</h2>
              <p className="text-xs fnm-text-muted">
                {loading ? "Loading fresh homemade dishes..." : `Showing ${dishes.length} homemade dishes available near you`}
              </p>
            </div>
          </div>

          {dishes.length === 0 && !loading ? (
            <div className="p-10 rounded-3xl fnm-surface text-center space-y-2">
              <p className="font-bold">No dishes matched your current filters.</p>
              <p className="text-xs fnm-text-muted">Try clearing price, dietary, or search filters.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {dishes.map((dish) => (
                <article
                  key={dish.id}
                  className="rounded-3xl fnm-surface overflow-hidden flex flex-col hover:shadow-xl transition-all group"
                >
                  <div className="relative aspect-[16/11] overflow-hidden cursor-pointer" onClick={() => setActiveDish(dish)}>
                    <img
                      src={dish.image_url}
                      alt={dish.name}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute top-3 left-3 flex items-center gap-1.5">
                      {dish.is_todays_special && (
                        <span className="px-2.5 py-1 rounded-full bg-orange-600 text-white text-[10px] font-extrabold uppercase flex items-center gap-1 shadow">
                          <Flame className="h-3 w-3" /> Today&apos;s Special
                        </span>
                      )}
                      <span className="px-2 py-1 rounded-full bg-black/60 text-white text-[10px] font-bold backdrop-blur-sm">
                        {dish.cuisine}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleFavourite("dish", dish.id);
                      }}
                      aria-label={`Favourite ${dish.name}`}
                      className="absolute top-3 right-3 h-8 w-8 rounded-full bg-black/45 text-white flex items-center justify-center cursor-pointer"
                    >
                      <Heart
                        className={`h-4 w-4 ${isFav("dish", dish.id) ? "fill-red-500 text-red-500" : ""}`}
                      />
                    </button>
                  </div>

                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-[11px] font-bold">
                          <span className={`inline-flex h-3.5 w-3.5 rounded-sm border-2 items-center justify-center ${dietaryDot(dish.dietary_type).split(" ")[0]}`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${dietaryDot(dish.dietary_type).split(" ")[2]}`} />
                          </span>
                          <span className="uppercase fnm-text-muted">{dish.dietary_type.replace("_", " ")}</span>
                          <span className="fnm-text-muted">· {dish.spice_level}</span>
                        </div>
                        <span className="text-xs font-extrabold text-green-600 flex items-center gap-0.5">
                          <Star className="h-3.5 w-3.5 fill-green-600" /> {dish.rating_avg.toFixed(1)}
                        </span>
                      </div>

                      <h3
                        onClick={() => setActiveDish(dish)}
                        className="font-extrabold text-base leading-snug cursor-pointer hover:text-orange-600 transition-colors"
                      >
                        {lang === "te" && dish.name_te ? dish.name_te : dish.name}
                      </h3>
                      <p className="text-xs fnm-text-muted">
                        by <strong>{lang === "te" && dish.kitchen_name_te ? dish.kitchen_name_te : dish.kitchen_name}</strong> · {dish.distanceKm} km
                      </p>
                      <p className="text-xs fnm-text-secondary line-clamp-2">
                        {lang === "te" && dish.description_te ? dish.description_te : dish.description}
                      </p>
                      <div className="flex flex-wrap gap-1 pt-1">
                        {dish.ingredients.slice(0, 3).map((ing) => (
                          <span key={ing} className="text-[10px] px-2 py-0.5 rounded-md bg-[var(--bg-surface-soft)] fnm-text-secondary">
                            {ing}
                          </span>
                        ))}
                        {dish.ingredients.length > 3 && (
                          <button
                            type="button"
                            onClick={() => setActiveDish(dish)}
                            className="text-[10px] px-2 py-0.5 rounded-md text-orange-600 font-bold cursor-pointer"
                          >
                            +{dish.ingredients.length - 3} more
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                      <div>
                        <div className="text-lg font-extrabold">₹{dish.price}</div>
                        <div className="text-[11px] fnm-text-muted">
                          {dish.prep_time_mins} mins · {dish.daily_stock} left today
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!dish.is_available || dish.daily_stock <= 0}
                        onClick={() => addToCart(dish.id, 1)}
                        className="px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-extrabold flex items-center gap-1 shadow-sm transition-colors disabled:opacity-40 cursor-pointer"
                      >
                        <Plus className="h-4 w-4" />
                        <span>{t(lang, "addToCart")}</span>
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* 7. TODAY'S SPECIALS STRIP */}
        {todaysSpecials.length > 0 && (
          <section className="rounded-3xl fnm-surface-soft p-6 sm:p-8 space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-extrabold uppercase tracking-wider text-orange-600">
                  Limited Daily Batch
                </span>
                <h2 className="text-xl sm:text-2xl font-extrabold flex items-center gap-2">
                  <Flame className="h-6 w-6 text-orange-600" /> {t(lang, "todaysSpecialsHeading")}
                </h2>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              {todaysSpecials.slice(0, 4).map((sp) => (
                <div key={sp.id} className="p-3.5 rounded-2xl fnm-surface flex flex-col justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <img src={sp.image_url} alt={sp.name} className="h-16 w-16 rounded-2xl object-cover shrink-0" />
                    <div className="min-w-0">
                      <h3 className="font-bold text-xs line-clamp-2">
                        {lang === "te" && sp.name_te ? sp.name_te : sp.name}
                      </h3>
                      <p className="text-[11px] fnm-text-muted truncate">{sp.kitchen_name}</p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-sm text-orange-600">₹{sp.price}</span>
                    <button
                      type="button"
                      onClick={() => addToCart(sp.id, 1)}
                      className="px-3 py-1.5 rounded-xl bg-green-600 hover:bg-green-700 text-white text-[11px] font-bold cursor-pointer"
                    >
                      + Order Special
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 8. AFFORDABLE MEAL PLANS & SUBSCRIPTIONS */}
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-xl sm:text-2xl font-extrabold flex items-center gap-2">
                <CalendarHeart className="h-6 w-6 text-green-600" />
                {t(lang, "subscriptionsHeading")}
              </h2>
              <p className="text-xs fnm-text-muted">
                Daily, Weekly, Monthly &amp; Custom Breakfast, Lunch &amp; Dinner plans — pause or resume anytime.
              </p>
            </div>
            <Link href="/subscriptions" className="text-xs font-bold text-orange-600 hover:underline shrink-0">
              Custom Plan Builder →
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {plans.map((plan) => (
              <div key={plan.id} className="p-5 rounded-3xl fnm-surface flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2.5 py-0.5 rounded-full bg-orange-600/12 text-orange-600 text-[10px] font-extrabold uppercase">
                      {plan.planType} · {plan.mealSlot}
                    </span>
                    <span className="text-[11px] font-bold text-green-600">{plan.mealsPerCycle} meals</span>
                  </div>
                  <h3 className="font-extrabold text-sm leading-snug">
                    {lang === "te" ? plan.planNameTe : plan.planName}
                  </h3>
                  <p className="text-xs fnm-text-muted">by {plan.chefName}</p>
                  <p className="text-xs fnm-text-secondary">{plan.description}</p>
                  <p className="text-[11px] fnm-text-muted italic">{plan.policy}</p>
                </div>
                <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between">
                  <div>
                    <span className="text-lg font-extrabold">₹{plan.price}</span>
                    <span className="text-[10px] fnm-text-muted block">
                      ₹{Math.round(plan.price / plan.mealsPerCycle)} / meal
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleQuickSubscribe(plan)}
                    className="px-3.5 py-2 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-bold hover:opacity-90 cursor-pointer"
                  >
                    {t(lang, "subscribeNow")}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 9. CUSTOMER REVIEWS */}
        <section className="space-y-4">
          <h2 className="text-xl sm:text-2xl font-extrabold">{t(lang, "reviewsHeading")}</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {reviews.map((rev) => (
              <div key={rev.id} className="p-5 rounded-3xl fnm-surface space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-bold text-sm">{rev.customer_name}</div>
                    <div className="text-[11px] fnm-text-muted">{rev.kitchen_name}</div>
                  </div>
                  <span className="px-2 py-0.5 rounded-lg bg-green-600/15 text-green-700 dark:text-green-400 text-xs font-extrabold">
                    ★ {rev.rating}/5
                  </span>
                </div>
                <p className="text-xs fnm-text-secondary leading-relaxed">&ldquo;{rev.comment}&rdquo;</p>
                {rev.chef_reply && (
                  <div className="p-2.5 rounded-xl bg-[var(--bg-surface-soft)] text-[11px]">
                    <strong className="text-orange-600">Chef Reply:</strong> {rev.chef_reply}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* NATIVE <dialog> DISH DETAILS MODAL */}
      <dialog
        ref={dishDialogRef}
        aria-labelledby="dish-detail-title"
        onCancel={(e) => {
          e.preventDefault();
          setActiveDish(null);
        }}
        onClick={(e) => {
          if (e.target === dishDialogRef.current) setActiveDish(null);
        }}
        className="fnm-dialog"
      >
        {activeDish && (
          <div className="overflow-y-auto max-h-[88dvh]">
            <div className="relative h-60">
              <img src={activeDish.image_url} alt={activeDish.name} className="w-full h-full object-cover" />
              <button
                type="button"
                onClick={() => setActiveDish(null)}
                aria-label="Close dish details"
                className="absolute top-3 right-3 h-9 w-9 rounded-full bg-black/65 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h1 id="dish-detail-title" className="text-xl font-extrabold">
                    {lang === "te" && activeDish.name_te ? activeDish.name_te : activeDish.name}
                  </h1>
                  <p className="text-xs fnm-text-muted mt-0.5">
                    {activeDish.kitchen_name} · {activeDish.chef_locality} ·{" "}
                    {activeDish.fssai_verified ? "FSSAI Verified Home Kitchen" : "Local Home Kitchen"}
                  </p>
                </div>
                <span className="text-2xl font-extrabold text-orange-600">₹{activeDish.price}</span>
              </div>

              <p className="text-sm fnm-text-secondary leading-relaxed">
                {lang === "te" && activeDish.description_te ? activeDish.description_te : activeDish.description}
              </p>

              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                <div className="p-2.5 rounded-xl fnm-surface-soft">
                  <div className="fnm-text-muted">Serving</div>
                  <div className="font-bold mt-0.5">{activeDish.serving_size}</div>
                </div>
                <div className="p-2.5 rounded-xl fnm-surface-soft">
                  <div className="fnm-text-muted">Prep Time</div>
                  <div className="font-bold mt-0.5">{activeDish.prep_time_mins} mins</div>
                </div>
                <div className="p-2.5 rounded-xl fnm-surface-soft">
                  <div className="fnm-text-muted">Spice Level</div>
                  <div className="font-bold mt-0.5 capitalize">{activeDish.spice_level}</div>
                </div>
              </div>

              <div>
                <h2 className="text-xs font-extrabold uppercase tracking-wider fnm-text-muted mb-2">
                  Fresh Home Ingredients
                </h2>
                <div className="flex flex-wrap gap-1.5">
                  {activeDish.ingredients.map((ing) => (
                    <span key={ing} className="px-2.5 py-1 rounded-xl bg-[var(--bg-surface-soft)] text-xs font-semibold">
                      {ing}
                    </span>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={async () => {
                  await addToCart(activeDish.id, 1);
                  setActiveDish(null);
                }}
                className="w-full py-3 rounded-2xl bg-orange-600 hover:bg-orange-700 text-white font-extrabold text-sm cursor-pointer"
              >
                Add to Cart · ₹{activeDish.price}
              </button>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
