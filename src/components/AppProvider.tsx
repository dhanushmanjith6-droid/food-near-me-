"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { Language, PriceBreakdown, SessionUser } from "@/lib/types";

export interface CartItemView {
  id: string;
  food_item_id: string;
  quantity: number;
  special_instructions: string | null;
  name: string;
  name_te: string | null;
  price: number;
  dietary_type: string;
  chef_id: string;
  kitchen_name: string;
  chef_locality: string;
  chef_lat: number;
  chef_lng: number;
  image_url: string;
}

export interface CartState {
  cartId: string | null;
  chefId: string | null;
  chefName: string | null;
  chefLocality?: string | null;
  chefLat?: number | null;
  chefLng?: number | null;
  couponCode?: string | null;
  items: CartItemView[];
  pricing: PriceBreakdown;
}

interface ToastMessage {
  id: number;
  text: string;
  type: "success" | "error" | "info";
}

interface AppContextValue {
  user: SessionUser | null;
  loadingUser: boolean;
  lang: Language;
  setLang: (l: Language) => void;
  locality: string;
  setLocality: (loc: string) => void;
  cart: CartState;
  favourites: Array<{ target_type: string; target_id: string }>;
  authModalOpen: boolean;
  setAuthModalOpen: (v: boolean) => void;
  cartModalOpen: boolean;
  setCartModalOpen: (v: boolean) => void;
  refreshUser: () => Promise<void>;
  refreshCart: () => Promise<void>;
  refreshFavourites: () => Promise<void>;
  addToCart: (foodItemId: string, quantity?: number, specialInstructions?: string) => Promise<void>;
  updateCartQuantity: (foodItemId: string, quantity: number) => Promise<void>;
  applyCouponToCart: (code: string | null) => Promise<void>;
  toggleFavourite: (targetType: "chef" | "dish", targetId: string) => Promise<void>;
  signOut: () => Promise<void>;
  showToast: (text: string, type?: "success" | "error" | "info") => void;
}

const EMPTY_CART: CartState = {
  cartId: null,
  chefId: null,
  chefName: null,
  items: [],
  pricing: {
    foodSubtotal: 0,
    packagingFee: 0,
    deliveryFee: 0,
    platformFee: 0,
    taxAmount: 0,
    discountAmount: 0,
    commissionPercent: 12,
    commissionAmount: 0,
    chefNetEarnings: 0,
    totalAmount: 0,
    appliedCouponCode: null,
  },
};

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loadingUser, setLoadingUser] = useState(true);
  const [lang, setLangState] = useState<Language>("en");
  const [locality, setLocalityState] = useState<string>("Madhapur, Hyderabad");
  const [cart, setCart] = useState<CartState>(EMPTY_CART);
  const [favourites, setFavourites] = useState<Array<{ target_type: string; target_id: string }>>([]);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [cartModalOpen, setCartModalOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const showToast = useCallback((text: string, type: "success" | "error" | "info" = "info") => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, text, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const refreshCart = useCallback(async () => {
    try {
      const res = await fetch("/api/cart", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as CartState;
        setCart(data);
      }
    } catch {
      // ignore transient errors
    }
  }, []);

  const refreshFavourites = useCallback(async () => {
    try {
      const res = await fetch("/api/favourites", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { favourites: Array<{ target_type: string; target_id: string }> };
        setFavourites(data.favourites || []);
      }
    } catch {
      // ignore
    }
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { user: SessionUser | null };
        setUser(data.user);
        if (data.user?.preferredLanguage) {
          setLangState(data.user.preferredLanguage);
        }
      }
    } finally {
      setLoadingUser(false);
    }
  }, []);

  useEffect(() => {
    try {
      const savedLang = localStorage.getItem("fnm_lang");
      if (savedLang === "en" || savedLang === "te") setLangState(savedLang);
      const savedLoc = localStorage.getItem("fnm_locality");
      if (savedLoc) setLocalityState(savedLoc);
    } catch {
      // ignore storage access issues
    }
    refreshUser();
    refreshCart();
    refreshFavourites();
  }, [refreshUser, refreshCart, refreshFavourites]);

  const setLang = useCallback(
    (next: Language) => {
      setLangState(next);
      try {
        localStorage.setItem("fnm_lang", next);
      } catch {
        // ignore
      }
      if (user) {
        fetch("/api/auth/me", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ preferredLanguage: next }),
        }).catch(() => {});
      }
    },
    [user]
  );

  const setLocality = useCallback((loc: string) => {
    setLocalityState(loc);
    try {
      localStorage.setItem("fnm_locality", loc);
    } catch {
      // ignore
    }
  }, []);

  const addToCart = useCallback(
    async (foodItemId: string, quantity = 1, specialInstructions?: string) => {
      if (!user) {
        showToast("Please sign in to add homemade meals to your cart.", "info");
        setAuthModalOpen(true);
        return;
      }

      const existing = cart.items.find((i) => i.food_item_id === foodItemId);
      const nextQty = existing ? existing.quantity + quantity : quantity;

      let res = await fetch("/api/cart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ foodItemId, quantity: nextQty, specialInstructions }),
      });

      if (res.status === 409) {
        const confirmed = window.confirm(
          "Your cart contains dishes from a different home kitchen. Replace your cart with this kitchen?"
        );
        if (!confirmed) return;
        res = await fetch("/api/cart", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            foodItemId,
            quantity,
            specialInstructions,
            replaceChefCart: true,
          }),
        });
      }

      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Could not update cart.", "error");
        return;
      }
      setCart(data);
      showToast("Added to your FoodNearMe cart!", "success");
    },
    [user, cart.items, showToast]
  );

  const updateCartQuantity = useCallback(
    async (foodItemId: string, quantity: number) => {
      const res = await fetch("/api/cart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ foodItemId, quantity }),
      });
      if (res.ok) {
        setCart(await res.json());
      }
    },
    []
  );

  const applyCouponToCart = useCallback(
    async (code: string | null) => {
      if (!user) {
        setAuthModalOpen(true);
        return;
      }
      const res = await fetch("/api/cart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ couponCode: code }),
      });
      if (res.ok) {
        const updated = (await res.json()) as CartState;
        setCart(updated);
        if (code && updated.pricing.appliedCouponCode) {
          showToast(`Coupon ${updated.pricing.appliedCouponCode} applied! Saved ₹${updated.pricing.discountAmount}`, "success");
        } else if (code) {
          showToast("Coupon does not meet minimum order amount or is invalid.", "error");
        }
      }
    },
    [user, showToast]
  );

  const toggleFavourite = useCallback(
    async (targetType: "chef" | "dish", targetId: string) => {
      if (!user) {
        showToast("Sign in to save favourite home chefs and dishes.", "info");
        setAuthModalOpen(true);
        return;
      }
      const res = await fetch("/api/favourites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetType, targetId }),
      });
      if (res.ok) {
        const d = (await res.json()) as { saved: boolean };
        await refreshFavourites();
        showToast(d.saved ? "Saved to favourites!" : "Removed from favourites.", "info");
      }
    },
    [user, refreshFavourites, showToast]
  );

  const signOut = useCallback(async () => {
    await fetch("/api/auth/me", { method: "DELETE" });
    setUser(null);
    setCart(EMPTY_CART);
    setFavourites([]);
    showToast("Signed out cleanly.", "info");
  }, [showToast]);

  return (
    <AppContext.Provider
      value={{
        user,
        loadingUser,
        lang,
        setLang,
        locality,
        setLocality,
        cart,
        favourites,
        authModalOpen,
        setAuthModalOpen,
        cartModalOpen,
        setCartModalOpen,
        refreshUser,
        refreshCart,
        refreshFavourites,
        addToCart,
        updateCartQuantity,
        applyCouponToCart,
        toggleFavourite,
        signOut,
        showToast,
      }}
    >
      {children}
      {/* Accessible Live Toast Stack */}
      <div
        aria-live="polite"
        className="fixed top-20 right-4 z-50 flex flex-col gap-2 max-w-sm pointer-events-none"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`pointer-events-auto rounded-xl px-4 py-3 text-sm font-medium shadow-xl border backdrop-blur-md fnm-animate-in ${
              toast.type === "success"
                ? "bg-green-700 text-white border-green-500"
                : toast.type === "error"
                ? "bg-red-700 text-white border-red-500"
                : "bg-zinc-900 text-white border-zinc-700"
            }`}
          >
            {toast.text}
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}
