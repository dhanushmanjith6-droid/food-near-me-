"use client";

import React, { useEffect, useState } from "react";
import {
  ChefHat,
  CheckCircle2,
  XCircle,
  Plus,
  Upload,
  Wallet,
  Star,
  Clock,
  ShieldAlert,
  ShieldCheck,
  Truck,
  Trash2,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { HYDERABAD_LOCALITIES } from "@/lib/delivery/geo";
import { StudioPageBanner } from "@/components/studio/StudioPageBanner";

interface ChefDashboardData {
  profile: {
    id: string;
    kitchen_name: string;
    kitchen_name_te: string | null;
    bio: string;
    locality: string;
    pincode: string;
    fssai_license_number: string | null;
    identity_doc_type: string | null;
    identity_doc_number_masked: string | null;
    kitchen_photo_urls: string[];
    verification_status: "pending" | "verified" | "rejected";
    verification_notes: string | null;
    is_accepting_orders: number;
    avg_prep_time_mins: number;
    daily_order_limit: number;
    rating_avg: number;
    rating_count: number;
    subscription_pause_policy: string;
    available_earnings: number;
    total_earnings: number;
  };
  categories: Array<{ id: string; name: string }>;
  dishes: Array<{
    id: string;
    name: string;
    cuisine: string;
    dietary_type: string;
    spice_level: string;
    price: number;
    prep_time_mins: number;
    daily_stock: number;
    is_available: boolean;
    is_todays_special: boolean;
    image_url: string;
    category_name: string;
  }>;
  orders: Array<{
    id: string;
    order_number: string;
    customer_name: string;
    status: string;
    food_subtotal: number;
    chef_net_earnings: number;
    commission_percent: number;
    payment_method: string;
    payment_status: string;
    delivery_provider_name: string | null;
    delivery_status: string | null;
    rider_name: string | null;
    created_at: string;
    items: Array<{ id: string; item_name: string; quantity: number }>;
  }>;
  subscriptions: Array<{
    id: string;
    plan_name: string;
    plan_type: string;
    meal_slot: string;
    customer_name: string;
    price: number;
    status: string;
    custom_preferences: string | null;
  }>;
  reviews: Array<{
    id: string;
    customer_name: string;
    dish_name: string | null;
    rating: number;
    comment: string;
    chef_reply: string | null;
  }>;
  payouts: Array<{
    id: string;
    amount: number;
    upi_or_bank_masked: string;
    status: string;
    created_at: string;
  }>;
}

export default function ChefDashboardPage() {
  const { user, setAuthModalOpen, showToast } = useApp();
  const [data, setData] = useState<ChefDashboardData | null>(null);
  const [tab, setTab] = useState<"orders" | "menu" | "subscriptions" | "profile" | "reviews" | "earnings">("orders");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Add dish form
  const [dishName, setDishName] = useState("");
  const [dishNameTe, setDishNameTe] = useState("");
  const [dishCategoryId, setDishCategoryId] = useState("cat_andhra");
  const [dishDesc, setDishDesc] = useState("");
  const [dishCuisine, setDishCuisine] = useState("Andhra");
  const [dishIngredients, setDishIngredients] = useState("Rice, Toor Dal, Fresh Vegetables, Cow Ghee");
  const [dishDietary, setDishDietary] = useState<"veg" | "non_veg" | "eggetarian" | "jain">("veg");
  const [dishSpice, setDishSpice] = useState<"mild" | "medium" | "spicy">("medium");
  const [dishPrice, setDishPrice] = useState("160");
  const [dishPrep, setDishPrep] = useState("25");
  const [dishStock, setDishStock] = useState("20");
  const [dishSpecial, setDishSpecial] = useState(false);
  const [dishImageUrl, setDishImageUrl] = useState("/images/dish-andhra-thali.jpg");

  // Profile form
  const [profName, setProfName] = useState("");
  const [profBio, setProfBio] = useState("");
  const [profLocality, setProfLocality] = useState("Madhapur, Hyderabad");
  const [profFssai, setProfFssai] = useState("");
  const [profIdMasked, setProfIdMasked] = useState("");
  const [profPolicy, setProfPolicy] = useState("");
  const [profPrep, setProfPrep] = useState("25");

  // Payout form
  const [withdrawAmount, setWithdrawAmount] = useState("500");
  const [withdrawUpi, setWithdrawUpi] = useState("lakshmikitchen@upi");

  // Review reply
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  const loadDashboard = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/chef/dashboard", { cache: "no-store" });
      if (res.ok) {
        const d = (await res.json()) as ChefDashboardData;
        setData(d);
        setProfName(d.profile.kitchen_name);
        setProfBio(d.profile.bio);
        setProfLocality(d.profile.locality);
        setProfFssai(d.profile.fssai_license_number || "");
        setProfIdMasked(d.profile.identity_doc_number_masked || "");
        setProfPolicy(d.profile.subscription_pause_policy || "");
        setProfPrep(String(d.profile.avg_prep_time_mins));
        if (d.categories[0]) setDishCategoryId(d.categories[0].id);
      } else {
        setData(null);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user?.role === "chef") loadDashboard();
    else setLoading(false);
  }, [user]);

  const handleImageUpload = async (file: File, onUrl: (url: string) => void) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("bucket", "food-images");
    const res = await fetch("/api/upload", { method: "POST", body: fd });
    const d = await res.json();
    if (!res.ok) {
      showToast(d.error || "Upload failed.", "error");
      return;
    }
    onUrl(d.url);
    showToast(`Photo uploaded (${d.storage})!`, "success");
  };

  const handleOrderAction = async (
    orderId: string,
    action: "accept" | "reject" | "preparing" | "ready_for_pickup"
  ) => {
    setBusy(true);
    try {
      const res = await fetch("/api/chef/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, action }),
      });
      const d = await res.json();
      if (!res.ok) {
        showToast(d.error || "Order action failed.", "error");
        return;
      }
      if (action === "ready_for_pickup" && d.dispatchResult) {
        showToast(
          d.dispatchResult.success
            ? `Order ready! Smart Delivery booked: ${d.dispatchResult.message}`
            : `Order ready, awaiting delivery allocation: ${d.dispatchResult.message}`,
          d.dispatchResult.success ? "success" : "info"
        );
      } else {
        showToast(`Order marked as ${action.replace(/_/g, " ")}.`, "success");
      }
      await loadDashboard();
    } finally {
      setBusy(false);
    }
  };

  const handleAddDish = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/chef/menu", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          categoryId: dishCategoryId,
          name: dishName,
          nameTe: dishNameTe || undefined,
          description: dishDesc,
          cuisine: dishCuisine,
          ingredients: dishIngredients.split(",").map((s) => s.trim()).filter(Boolean),
          dietaryType: dishDietary,
          spiceLevel: dishSpice,
          price: Number(dishPrice),
          prepTimeMins: Number(dishPrep),
          dailyStock: Number(dishStock),
          isTodaysSpecial: dishSpecial,
          imageUrl: dishImageUrl,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        showToast(d.error || "Failed to add dish.", "error");
        return;
      }
      showToast("Homemade dish added to your live menu!", "success");
      setDishName("");
      setDishNameTe("");
      setDishDesc("");
      await loadDashboard();
    } finally {
      setBusy(false);
    }
  };

  const handleToggleDish = async (dishId: string, patch: Record<string, unknown>) => {
    await fetch("/api/chef/menu", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dishId, ...patch }),
    });
    await loadDashboard();
  };

  const handleDeleteDish = async (dishId: string) => {
    if (!window.confirm("Remove this dish from your menu?")) return;
    await fetch(`/api/chef/menu?dishId=${dishId}`, { method: "DELETE" });
    showToast("Dish removed.", "info");
    await loadDashboard();
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/chef/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kitchenName: profName,
          bio: profBio,
          locality: profLocality,
          fssaiLicenseNumber: profFssai,
          identityDocNumberMasked: profIdMasked,
          subscriptionPausePolicy: profPolicy,
          avgPrepTimeMins: Number(profPrep),
        }),
      });
      if (res.ok) {
        showToast("Kitchen profile & license details saved!", "success");
        await loadDashboard();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRequestPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/chef/payouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: Number(withdrawAmount), upiOrBank: withdrawUpi }),
      });
      const d = await res.json();
      if (!res.ok) {
        showToast(d.error || "Withdrawal failed.", "error");
        return;
      }
      showToast(`Payout request for ₹${d.amount} submitted!`, "success");
      await loadDashboard();
    } finally {
      setBusy(false);
    }
  };

  const handleReplyReview = async (reviewId: string) => {
    const reply = replyDrafts[reviewId];
    if (!reply?.trim()) return;
    const res = await fetch("/api/reviews", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reviewId, reply }),
    });
    if (res.ok) {
      showToast("Reply posted!", "success");
      await loadDashboard();
    }
  };

  if (!user || user.role !== "chef") {
    return (
      <div className="max-w-5xl mx-auto px-4 py-10 space-y-6">
        <StudioPageBanner
          eyebrow="Home Chef Partner Studio"
          title="Home Chef / Seller Dashboard"
          subtitle="Sign in with a Home Chef account or register your home kitchen with FSSAI & KYC verification to serve your neighbourhood."
          rightSlot={
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              data-cursor="JOIN CHEF"
              className="px-6 py-3 rounded-full bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-zinc-950 font-extrabold text-sm cursor-pointer shadow-lg shadow-orange-600/25 transition-transform active:scale-95"
            >
              Sign In / Register as Home Chef
            </button>
          }
        />
      </div>
    );
  }

  if (loading || !data) {
    return <div className="max-w-7xl mx-auto px-4 py-12 text-sm fnm-text-muted">Loading your kitchen dashboard...</div>;
  }

  const { profile } = data;

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 space-y-8">
      {/* Header & Verification Status */}
      <StudioPageBanner
        eyebrow={`Home Chef Studio · ${profile.verification_status === "verified" ? "FSSAI & KYC Verified" : `Verification: ${profile.verification_status.toUpperCase()}`}`}
        title={profile.kitchen_name}
        subtitle={`${profile.locality} · FSSAI: ${profile.fssai_license_number || "Not submitted"} · Unified multi-provider dispatch & live kitchen queue enabled`}
        rightSlot={
          <div className="flex flex-wrap items-center gap-2.5">
            {profile.verification_status === "verified" ? (
              <span className="px-3.5 py-2 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 text-xs font-extrabold inline-flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4" /> FSSAI Verified
              </span>
            ) : (
              <span className="px-3.5 py-2 rounded-full bg-amber-500/20 border border-amber-400/30 text-amber-300 text-xs font-extrabold inline-flex items-center gap-1.5">
                <ShieldAlert className="h-4 w-4" /> {profile.verification_status.toUpperCase()}
              </span>
            )}
            <button
              type="button"
              onClick={async () => {
                await fetch("/api/chef/profile", {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ isAcceptingOrders: !profile.is_accepting_orders }),
                });
                await loadDashboard();
              }}
              className={`px-4 py-2 rounded-full font-extrabold text-xs cursor-pointer transition-colors ${
                profile.is_accepting_orders
                  ? "bg-emerald-500 hover:bg-emerald-600 text-zinc-950"
                  : "bg-white/15 hover:bg-white/25 text-white border border-white/15"
              }`}
            >
              {profile.is_accepting_orders ? "● Kitchen Open & Accepting Orders" : "○ Kitchen Paused"}
            </button>
          </div>
        }
      />

      {/* PHASE 4: LIVE KITCHEN PREP QUEUE (KDS) & LOW-STOCK BAR */}
      <div className="p-4 rounded-2xl fnm-surface-soft border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-extrabold text-orange-600 uppercase tracking-wider">Live Kitchen Queue</span>
          <span className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] font-bold">
            New: {data.orders.filter((o) => o.status === "placed").length}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] font-bold">
            Cooking: {data.orders.filter((o) => ["chef_accepted", "preparing"].includes(o.status)).length}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] font-bold text-green-600">
            Dispatched / Ready: {data.orders.filter((o) => ["ready_for_pickup", "rider_assigned", "picked_up", "out_for_delivery"].includes(o.status)).length}
          </span>
          {data.dishes.filter((d) => d.daily_stock <= 5).length > 0 && (
            <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-400 font-bold">
              Low Stock Dishes: {data.dishes.filter((d) => d.daily_stock <= 5).length}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={loadDashboard}
          className="px-3 py-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-bold hover:border-orange-500 cursor-pointer"
        >
          ↻ Sync Kitchen Queue
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-2xl fnm-surface">
          <div className="text-xs fnm-text-muted">Eligible Balance</div>
          <div className="text-2xl font-extrabold text-green-600 mt-1">₹{profile.available_earnings.toFixed(0)}</div>
        </div>
        <div className="p-4 rounded-2xl fnm-surface">
          <div className="text-xs fnm-text-muted">Lifetime Kitchen Sales</div>
          <div className="text-2xl font-extrabold mt-1">₹{profile.total_earnings.toFixed(0)}</div>
        </div>
        <div className="p-4 rounded-2xl fnm-surface">
          <div className="text-xs fnm-text-muted">Active / Total Orders</div>
          <div className="text-2xl font-extrabold text-orange-600 mt-1">{data.orders.length}</div>
        </div>
        <div className="p-4 rounded-2xl fnm-surface">
          <div className="text-xs fnm-text-muted">Customer Rating</div>
          <div className="text-2xl font-extrabold mt-1 flex items-center gap-1">
            <Star className="h-5 w-5 text-amber-500 fill-amber-500" />
            {profile.rating_avg.toFixed(1)} <span className="text-xs fnm-text-muted font-normal">({profile.rating_count})</span>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {(
          [
            ["orders", `Incoming Orders (${data.orders.length})`],
            ["menu", `Menu Items (${data.dishes.length})`],
            ["subscriptions", `Subscriptions (${data.subscriptions.length})`],
            ["profile", "Kitchen Profile & FSSAI"],
            ["reviews", `Reviews (${data.reviews.length})`],
            ["earnings", "Earnings & Payouts"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer ${
              tab === k ? "bg-orange-600 text-white" : "fnm-surface fnm-text-secondary"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: ORDERS */}
      {tab === "orders" && (
        <div className="space-y-4">
          {data.orders.length === 0 ? (
            <div className="p-8 rounded-2xl fnm-surface text-sm fnm-text-muted">No orders yet.</div>
          ) : (
            data.orders.map((ord) => (
              <div key={ord.id} className="p-5 rounded-3xl fnm-surface space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-extrabold">{ord.order_number}</span>
                      <span className="px-2.5 py-0.5 rounded-full bg-orange-600/15 text-orange-600 text-[11px] font-extrabold uppercase">
                        {ord.status.replace(/_/g, " ")}
                      </span>
                      <span className="text-xs fnm-text-muted">Customer: {ord.customer_name}</span>
                    </div>
                    <div className="text-xs fnm-text-secondary mt-1">
                      {ord.items.map((i) => `${i.quantity}× ${i.item_name}`).join(" · ")}
                    </div>
                  </div>
                  <div className="text-right text-xs">
                    <div className="font-extrabold text-base text-green-600">Net: ₹{ord.chef_net_earnings.toFixed(2)}</div>
                    <div className="fnm-text-muted">
                      Subtotal ₹{ord.food_subtotal} ({ord.commission_percent}% platform comm.)
                    </div>
                    {ord.delivery_provider_name && (
                      <div className="font-bold text-orange-600 flex items-center justify-end gap-1 mt-0.5">
                        <Truck className="h-3.5 w-3.5" /> {ord.delivery_provider_name} ({ord.delivery_status})
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--border-subtle)]">
                  {ord.status === "placed" && (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleOrderAction(ord.id, "accept")}
                        className="px-4 py-2 rounded-xl bg-green-600 hover:bg-green-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Accept Order
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleOrderAction(ord.id, "reject")}
                        className="px-4 py-2 rounded-xl border border-red-500/40 text-red-600 text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Reject
                      </button>
                    </>
                  )}
                  {ord.status === "chef_accepted" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleOrderAction(ord.id, "preparing")}
                      className="px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Clock className="h-3.5 w-3.5" /> Start Cooking (Preparing)
                    </button>
                  )}
                  {(ord.status === "preparing" || ord.status === "chef_accepted") && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleOrderAction(ord.id, "ready_for_pickup")}
                      className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Truck className="h-3.5 w-3.5" /> Ready for Pickup &amp; Smart Dispatch Rider
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 2: MENU CRUD */}
      {tab === "menu" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleAddDish} className="lg:col-span-5 p-6 rounded-3xl fnm-surface space-y-3 h-fit">
            <h2 className="text-base font-extrabold flex items-center gap-1.5">
              <Plus className="h-5 w-5 text-orange-600" /> Add Homemade Dish
            </h2>
            <input required value={dishName} onChange={(e) => setDishName(e.target.value)} placeholder="Dish Name (English)" className="fnm-input text-xs" />
            <input value={dishNameTe} onChange={(e) => setDishNameTe(e.target.value)} placeholder="Dish Name in తెలుగు (Optional)" className="fnm-input text-xs" />
            <textarea required value={dishDesc} onChange={(e) => setDishDesc(e.target.value)} placeholder="Describe authentic recipe & freshness..." rows={2} className="fnm-input text-xs" />
            <div className="grid grid-cols-2 gap-2">
              <select value={dishCategoryId} onChange={(e) => setDishCategoryId(e.target.value)} className="fnm-input text-xs">
                {data.categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <input required value={dishCuisine} onChange={(e) => setDishCuisine(e.target.value)} placeholder="Cuisine (e.g. Andhra)" className="fnm-input text-xs" />
            </div>
            <input required value={dishIngredients} onChange={(e) => setDishIngredients(e.target.value)} placeholder="Ingredients (comma-separated)" className="fnm-input text-xs" />
            <div className="grid grid-cols-2 gap-2">
              <select value={dishDietary} onChange={(e) => setDishDietary(e.target.value as typeof dishDietary)} className="fnm-input text-xs">
                <option value="veg">Pure Veg</option>
                <option value="non_veg">Non-Veg</option>
                <option value="eggetarian">Eggetarian</option>
                <option value="jain">Jain</option>
              </select>
              <select value={dishSpice} onChange={(e) => setDishSpice(e.target.value as typeof dishSpice)} className="fnm-input text-xs">
                <option value="mild">Mild</option>
                <option value="medium">Medium</option>
                <option value="spicy">Spicy</option>
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-[11px] font-bold">Price (₹)</label>
                <input type="number" required min={30} value={dishPrice} onChange={(e) => setDishPrice(e.target.value)} className="fnm-input text-xs" />
              </div>
              <div>
                <label className="text-[11px] font-bold">Prep (mins)</label>
                <input type="number" required min={5} value={dishPrep} onChange={(e) => setDishPrep(e.target.value)} className="fnm-input text-xs" />
              </div>
              <div>
                <label className="text-[11px] font-bold">Daily Stock</label>
                <input type="number" required min={1} value={dishStock} onChange={(e) => setDishStock(e.target.value)} className="fnm-input text-xs" />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-[11px] font-bold flex items-center gap-1">
                <Upload className="h-3.5 w-3.5 text-orange-600" /> Upload Dish Photo (JPEG/PNG/WebP ≤ 5MB)
              </label>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleImageUpload(f, setDishImageUrl);
                }}
                className="text-xs block w-full"
              />
              <img src={dishImageUrl} alt="Dish preview" className="h-24 w-full object-cover rounded-xl" />
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold">
              <input type="checkbox" checked={dishSpecial} onChange={(e) => setDishSpecial(e.target.checked)} className="accent-orange-600" />
              Feature in Today&apos;s Specials
            </label>
            <button type="submit" disabled={busy} className="w-full py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-extrabold cursor-pointer">
              Publish Homemade Dish
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {data.dishes.map((dish) => (
              <div key={dish.id} className="p-4 rounded-2xl fnm-surface space-y-3">
                <div className="flex items-center gap-4">
                  <img src={dish.image_url} alt={dish.name} className="h-16 w-16 rounded-xl object-cover shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-sm truncate">{dish.name}</div>
                    <div className="text-xs fnm-text-muted">
                      {dish.category_name} · {dish.cuisine} · {dish.dietary_type.replace("_", " ")}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleDish(dish.id, { isAvailable: !dish.is_available })}
                      className={`px-3 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer ${
                        dish.is_available ? "bg-green-600/15 text-green-700 dark:text-green-400" : "bg-zinc-600/20 fnm-text-muted"
                      }`}
                    >
                      {dish.is_available ? "Available" : "Sold Out"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleDish(dish.id, { isTodaysSpecial: !dish.is_todays_special })}
                      className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer ${
                        dish.is_todays_special ? "bg-orange-600 text-white" : "fnm-surface-soft"
                      }`}
                    >
                      Special
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteDish(dish.id)}
                      aria-label="Delete dish"
                      className="p-1.5 rounded-lg text-red-600 hover:bg-red-600/10 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--border-subtle)] text-xs">
                  <div>
                    <label className="text-[10px] fnm-text-muted block">Price (₹)</label>
                    <input
                      type="number"
                      min={30}
                      defaultValue={dish.price}
                      onBlur={(e) => handleToggleDish(dish.id, { price: Number(e.target.value) })}
                      className="fnm-input text-xs py-1"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] fnm-text-muted block">Prep (mins)</label>
                    <input
                      type="number"
                      min={5}
                      defaultValue={dish.prep_time_mins}
                      onBlur={(e) => handleToggleDish(dish.id, { prepTimeMins: Number(e.target.value) })}
                      className="fnm-input text-xs py-1"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] fnm-text-muted block">Daily Stock</label>
                    <input
                      type="number"
                      min={0}
                      defaultValue={dish.daily_stock}
                      onBlur={(e) => handleToggleDish(dish.id, { dailyStock: Number(e.target.value) })}
                      className="fnm-input text-xs py-1"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: SUBSCRIPTIONS */}
      {tab === "subscriptions" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {data.subscriptions.map((sub) => (
            <div key={sub.id} className="p-5 rounded-3xl fnm-surface text-xs space-y-2">
              <div className="flex justify-between">
                <span className="font-extrabold text-sm">{sub.plan_name}</span>
                <span className="px-2 py-0.5 rounded-full bg-green-600/15 text-green-700 uppercase font-bold">
                  {sub.status}
                </span>
              </div>
              <p className="fnm-text-muted">Subscriber: <strong>{sub.customer_name}</strong> · Slot: {sub.meal_slot} · ₹{sub.price}</p>
              {sub.custom_preferences && <p className="fnm-text-secondary">Preferences: {sub.custom_preferences}</p>}
            </div>
          ))}
        </div>
      )}

      {/* TAB 4: PROFILE & FSSAI KYC */}
      {tab === "profile" && (
        <form onSubmit={handleSaveProfile} className="max-w-2xl p-6 rounded-3xl fnm-surface space-y-4">
          <h2 className="text-lg font-extrabold">Kitchen Profile, FSSAI License &amp; Verification</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold mb-1">Kitchen Display Name</label>
              <input value={profName} onChange={(e) => setProfName(e.target.value)} className="fnm-input text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Locality</label>
              <select value={profLocality} onChange={(e) => setProfLocality(e.target.value)} className="fnm-input text-xs">
                {HYDERABAD_LOCALITIES.map((l) => (
                  <option key={l.name} value={l.name}>{l.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">Kitchen Bio &amp; Cooking Story</label>
            <textarea value={profBio} onChange={(e) => setProfBio(e.target.value)} rows={3} className="fnm-input text-xs" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold mb-1">FSSAI License No.</label>
              <input value={profFssai} onChange={(e) => setProfFssai(e.target.value)} className="fnm-input text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Identity Proof (Masked)</label>
              <input value={profIdMasked} onChange={(e) => setProfIdMasked(e.target.value)} className="fnm-input text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">Avg Prep Time (mins)</label>
              <input type="number" value={profPrep} onChange={(e) => setProfPrep(e.target.value)} className="fnm-input text-xs" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold mb-1">Subscription Pause / Cancellation Policy</label>
            <input value={profPolicy} onChange={(e) => setProfPolicy(e.target.value)} className="fnm-input text-xs" />
          </div>
          <div className="space-y-2">
            <label className="text-xs font-bold flex items-center gap-1">
              <Upload className="h-3.5 w-3.5 text-orange-600" /> Upload Kitchen Photo (Hygiene &amp; Setup Gallery)
            </label>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  handleImageUpload(f, async (url) => {
                    const nextPhotos = [...(profile.kitchen_photo_urls || []), url];
                    await fetch("/api/chef/profile", {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ kitchenPhotoUrls: nextPhotos }),
                    });
                    await loadDashboard();
                  });
                }
              }}
              className="text-xs block w-full"
            />
            <div className="flex gap-2 flex-wrap">
              {(profile.kitchen_photo_urls || []).map((url, idx) => (
                <img key={idx} src={url} alt={`Kitchen photo ${idx + 1}`} className="h-16 w-24 object-cover rounded-xl border border-[var(--border-subtle)]" />
              ))}
            </div>
          </div>
          <button type="submit" disabled={busy} className="px-6 py-2.5 rounded-xl bg-orange-600 text-white text-xs font-extrabold cursor-pointer">
            Save Kitchen Details
          </button>
        </form>
      )}

      {/* TAB 5: CUSTOMER REVIEWS */}
      {tab === "reviews" && (
        <div className="space-y-4">
          {data.reviews.map((rev) => (
            <div key={rev.id} className="p-5 rounded-3xl fnm-surface space-y-2.5 text-xs">
              <div className="flex justify-between">
                <span className="font-bold text-sm">{rev.customer_name} · {rev.dish_name || "Order"}</span>
                <span className="font-extrabold text-green-600">★ {rev.rating}/5</span>
              </div>
              <p className="fnm-text-secondary">&ldquo;{rev.comment}&rdquo;</p>
              {rev.chef_reply ? (
                <div className="p-2.5 rounded-xl bg-[var(--bg-surface-soft)]">
                  <strong>Your Reply:</strong> {rev.chef_reply}
                </div>
              ) : (
                <div className="flex gap-2">
                  <input
                    value={replyDrafts[rev.id] || ""}
                    onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [rev.id]: e.target.value }))}
                    placeholder="Write a warm thank-you reply..."
                    className="fnm-input text-xs flex-1"
                  />
                  <button type="button" onClick={() => handleReplyReview(rev.id)} className="px-4 py-2 rounded-xl bg-orange-600 text-white font-bold cursor-pointer">
                    Reply
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* TAB 6: EARNINGS & PAYOUTS */}
      {tab === "earnings" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <form onSubmit={handleRequestPayout} className="p-6 rounded-3xl fnm-surface space-y-4">
            <h2 className="text-base font-extrabold flex items-center gap-2">
              <Wallet className="h-5 w-5 text-green-600" /> Withdraw Eligible Earnings
            </h2>
            <p className="text-xs fnm-text-muted">
              Available Balance: <strong className="text-green-600 text-base">₹{profile.available_earnings.toFixed(2)}</strong>
            </p>
            <div>
              <label className="block text-xs font-bold mb-1">Withdrawal Amount (₹, min ₹100)</label>
              <input type="number" min={100} max={profile.available_earnings} value={withdrawAmount} onChange={(e) => setWithdrawAmount(e.target.value)} className="fnm-input text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold mb-1">UPI ID or Bank Reference</label>
              <input required value={withdrawUpi} onChange={(e) => setWithdrawUpi(e.target.value)} className="fnm-input text-xs" />
            </div>
            <button type="submit" disabled={busy || profile.available_earnings < 100} className="w-full py-2.5 rounded-xl bg-green-600 text-white text-xs font-extrabold cursor-pointer disabled:opacity-40">
              Request Payout
            </button>
          </form>

          <div className="p-6 rounded-3xl fnm-surface space-y-3">
            <h2 className="text-base font-extrabold">Payout History</h2>
            {data.payouts.length === 0 ? (
              <p className="text-xs fnm-text-muted">No withdrawal requests yet.</p>
            ) : (
              data.payouts.map((p) => (
                <div key={p.id} className="p-3 rounded-xl bg-[var(--bg-surface-soft)] flex justify-between text-xs">
                  <div>
                    <div className="font-bold">₹{p.amount} → {p.upi_or_bank_masked}</div>
                    <div className="fnm-text-muted">{new Date(p.created_at).toLocaleString()}</div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-orange-600/15 text-orange-600 font-bold uppercase h-fit">
                    {p.status}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
