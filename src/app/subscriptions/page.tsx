"use client";

import React, { useEffect, useState } from "react";
import { CalendarHeart, Pause, Play, XCircle, Sparkles, CheckCircle2 } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { StudioPageBanner } from "@/components/studio/StudioPageBanner";

interface SubRow {
  id: string;
  plan_name: string;
  plan_type: string;
  meal_slot: string;
  dietary_type: string;
  meals_per_cycle: number;
  price: number;
  custom_preferences: string | null;
  seller_policy: string;
  status: "active" | "paused" | "cancelled";
  paused_until: string | null;
  kitchen_name: string;
  chef_locality: string;
}

interface ChefOption {
  id: string;
  kitchen_name: string;
  locality: string;
}

export default function SubscriptionsPage() {
  const { user, setAuthModalOpen, showToast } = useApp();
  const [subscriptions, setSubscriptions] = useState<SubRow[]>([]);
  const [chefs, setChefs] = useState<ChefOption[]>([]);
  const [plans, setPlans] = useState<
    Array<{
      id: string;
      planName: string;
      planType: string;
      mealSlot: string;
      dietaryType: string;
      mealsPerCycle: number;
      price: number;
      chefId: string;
      chefName: string;
      description: string;
      policy: string;
    }>
  >([]);

  // Custom plan form
  const [chefId, setChefId] = useState("chef_lakshmi_01");
  const [planType, setPlanType] = useState<"daily" | "weekly" | "monthly" | "custom">("monthly");
  const [mealSlot, setMealSlot] = useState<"breakfast" | "lunch" | "dinner" | "combo">("lunch");
  const [dietaryType, setDietaryType] = useState<"veg" | "non_veg" | "eggetarian" | "jain">("veg");
  const [mealsPerCycle, setMealsPerCycle] = useState(22);
  const [customNotes, setCustomNotes] = useState("Less oil, warm phulkas or Andhra thali rotation");
  const [busy, setBusy] = useState(false);

  const loadData = async () => {
    const [catRes, subRes] = await Promise.all([
      fetch("/api/catalog", { cache: "no-store" }),
      fetch("/api/subscriptions", { cache: "no-store" }),
    ]);
    if (catRes.ok) {
      const c = await catRes.json();
      setChefs(c.chefs || []);
      setPlans(c.subscriptionPlans || []);
      if (c.chefs?.[0]?.id) setChefId(c.chefs[0].id);
    }
    if (subRes.ok) {
      const s = await subRes.json();
      setSubscriptions(s.subscriptions || []);
    }
  };

  useEffect(() => {
    loadData();
  }, [user]);

  const computedCustomPrice = Math.round(
    mealsPerCycle * (mealSlot === "breakfast" ? 105 : mealSlot === "combo" ? 265 : 145) *
      (planType === "monthly" ? 0.9 : planType === "weekly" ? 0.95 : 1)
  );

  const createSubscription = async (payload: {
    chefId: string;
    planName: string;
    planType: string;
    mealSlot: string;
    dietaryType: string;
    mealsPerCycle: number;
    price: number;
    customPreferences?: string;
  }) => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = await res.json();
      if (!res.ok) {
        showToast(d.error || "Could not create subscription.", "error");
        return;
      }
      showToast("Homemade meal subscription activated!", "success");
      await loadData();
    } finally {
      setBusy(false);
    }
  };

  const updateSubStatus = async (subscriptionId: string, action: "pause" | "resume" | "cancel") => {
    const res = await fetch("/api/subscriptions", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subscriptionId,
        action,
        pausedUntil: action === "pause" ? new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10) : undefined,
      }),
    });
    if (res.ok) {
      showToast(`Subscription ${action}d according to seller policy.`, "info");
      await loadData();
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 space-y-10">
      <StudioPageBanner
        eyebrow="Zero-Stress Everyday Home Food"
        title="Meal Subscriptions & Tiffin Plans"
        subtitle="Choose Daily, Weekly, Monthly, or Custom Breakfast, Lunch & Dinner plans from verified neighbourhood home chefs. Pause, resume, or cancel transparently anytime."
        rightSlot={
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/10 border border-white/15 text-xs font-bold text-amber-300">
            <CalendarHeart className="h-4 w-4 text-orange-400" />
            <span>{subscriptions.filter((s) => s.status === "active").length} Active Plans</span>
          </div>
        }
      />

      {/* Active Customer Subscriptions */}
      <section className="space-y-4">
        <h2 className="text-lg font-extrabold">Your Active &amp; Past Subscriptions</h2>
        {!user ? (
          <div className="p-6 rounded-2xl fnm-surface flex items-center justify-between gap-4">
            <p className="text-sm fnm-text-secondary">Sign in to view and pause/resume your meal subscriptions.</p>
            <button type="button" onClick={() => setAuthModalOpen(true)} className="px-4 py-2 rounded-xl bg-orange-600 text-white text-xs font-bold cursor-pointer">
              Sign In
            </button>
          </div>
        ) : subscriptions.length === 0 ? (
          <div className="p-6 rounded-2xl fnm-surface text-sm fnm-text-muted">
            No active meal subscriptions yet — pick a preset plan or build your own custom plan below!
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {subscriptions.map((sub) => (
              <div key={sub.id} className="p-5 rounded-3xl fnm-surface space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span
                      className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                        sub.status === "active"
                          ? "bg-green-600/15 text-green-700 dark:text-green-400"
                          : sub.status === "paused"
                          ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
                          : "bg-red-600/15 text-red-600"
                      }`}
                    >
                      {sub.status} {sub.paused_until ? `(until ${sub.paused_until})` : ""}
                    </span>
                    <h3 className="font-extrabold text-base mt-1">{sub.plan_name}</h3>
                    <p className="text-xs fnm-text-muted">
                      {sub.kitchen_name} · {sub.plan_type} · {sub.meal_slot} · {sub.meals_per_cycle} meals
                    </p>
                  </div>
                  <div className="text-lg font-extrabold text-orange-600">₹{sub.price}</div>
                </div>
                {sub.custom_preferences && (
                  <p className="text-xs fnm-text-secondary bg-[var(--bg-surface-soft)] p-2.5 rounded-xl">
                    <strong>Notes:</strong> {sub.custom_preferences}
                  </p>
                )}
                <p className="text-[11px] fnm-text-muted">Seller Policy: {sub.seller_policy}</p>
                {sub.status !== "cancelled" && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {sub.status === "active" ? (
                      <button
                        type="button"
                        onClick={() => updateSubStatus(sub.id, "pause")}
                        className="px-3 py-1.5 rounded-xl border border-amber-500 text-amber-700 dark:text-amber-400 text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Pause className="h-3.5 w-3.5" /> Pause 3 Days
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => updateSubStatus(sub.id, "resume")}
                        className="px-3 py-1.5 rounded-xl bg-green-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Play className="h-3.5 w-3.5" /> Resume Plan
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => updateSubStatus(sub.id, "cancel")}
                      className="px-3 py-1.5 rounded-xl border border-red-500/40 text-red-600 text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <XCircle className="h-3.5 w-3.5" /> Cancel Plan
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Preset Plans */}
      <section className="space-y-4">
        <h2 className="text-lg font-extrabold">Popular Daily, Weekly &amp; Monthly Plans</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {plans.map((p) => (
            <div key={p.id} className="p-5 rounded-3xl fnm-surface flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <span className="px-2.5 py-0.5 rounded-full bg-orange-600/12 text-orange-600 text-[10px] font-extrabold uppercase">
                  {p.planType} · {p.mealSlot}
                </span>
                <h3 className="font-extrabold text-sm">{p.planName}</h3>
                <p className="text-xs fnm-text-muted">{p.chefName}</p>
                <p className="text-xs fnm-text-secondary">{p.description}</p>
                <p className="text-[11px] fnm-text-muted italic">{p.policy}</p>
              </div>
              <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between">
                <div className="font-extrabold text-lg">₹{p.price}</div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => createSubscription(p)}
                  className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold cursor-pointer"
                >
                  Subscribe
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Custom Meal Plan Builder */}
      <section className="p-6 sm:p-8 rounded-3xl fnm-surface-soft border border-[var(--border-subtle)] space-y-5">
        <div>
          <h2 className="text-xl font-extrabold flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-orange-600" /> Build Your Custom Homemade Meal Plan
          </h2>
          <p className="text-xs fnm-text-muted">
            Tailor meal frequency, breakfast/lunch/dinner slot, home chef kitchen, and spice/oil preferences.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            createSubscription({
              chefId,
              planName: `Custom ${planType.toUpperCase()} ${mealSlot.toUpperCase()} Plan (${mealsPerCycle} Meals)`,
              planType,
              mealSlot,
              dietaryType,
              mealsPerCycle,
              price: computedCustomPrice,
              customPreferences: customNotes,
            });
          }}
          className="grid grid-cols-1 md:grid-cols-3 gap-4"
        >
          <div>
            <label className="block text-xs font-bold mb-1">Home Chef Kitchen</label>
            <select value={chefId} onChange={(e) => setChefId(e.target.value)} className="fnm-input text-xs">
              {chefs.map((c) => (
                <option key={c.id} value={c.id}>{c.kitchen_name} ({c.locality})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">Plan Cadence</label>
            <select value={planType} onChange={(e) => setPlanType(e.target.value as typeof planType)} className="fnm-input text-xs">
              <option value="daily">Daily Plan</option>
              <option value="weekly">Weekly Plan</option>
              <option value="monthly">Monthly Plan (10% off)</option>
              <option value="custom">Custom Cycle</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">Meal Slot</label>
            <select value={mealSlot} onChange={(e) => setMealSlot(e.target.value as typeof mealSlot)} className="fnm-input text-xs">
              <option value="breakfast">Breakfast Tiffin</option>
              <option value="lunch">Lunch Thali / Tiffin</option>
              <option value="dinner">Light Dinner</option>
              <option value="combo">Lunch + Dinner Combo</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">Dietary Style</label>
            <select value={dietaryType} onChange={(e) => setDietaryType(e.target.value as typeof dietaryType)} className="fnm-input text-xs">
              <option value="veg">Pure Veg</option>
              <option value="non_veg">Non-Veg Included</option>
              <option value="eggetarian">Eggetarian</option>
              <option value="jain">Jain (No Onion/Garlic)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">Meals per Cycle ({mealsPerCycle})</label>
            <input
              type="range"
              min={1}
              max={30}
              value={mealsPerCycle}
              onChange={(e) => setMealsPerCycle(Number(e.target.value))}
              className="w-full accent-orange-600 mt-2"
            />
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">Custom Chef Instructions</label>
            <input
              value={customNotes}
              onChange={(e) => setCustomNotes(e.target.value)}
              className="fnm-input text-xs"
              placeholder="e.g. No peanuts, extra curd"
            />
          </div>

          <div className="md:col-span-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pt-3 border-t border-[var(--border-subtle)]">
            <div>
              <div className="text-xs fnm-text-muted">Estimated Cycle Price</div>
              <div className="text-2xl font-extrabold text-green-600">₹{computedCustomPrice}</div>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="px-6 py-3 rounded-2xl bg-green-600 hover:bg-green-700 text-white font-extrabold text-sm flex items-center gap-2 cursor-pointer"
            >
              <CheckCircle2 className="h-4 w-4" /> Activate Custom Meal Plan
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
