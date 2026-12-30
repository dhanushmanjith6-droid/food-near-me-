"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, CalendarHeart, Package, ShoppingBag, ChefHat } from "lucide-react";
import { useApp } from "./AppProvider";
import { t } from "@/lib/i18n";

export function MobileBottomNav() {
  const pathname = usePathname();
  const { lang, cart, setCartModalOpen, user, setAuthModalOpen } = useApp();
  const cartCount = cart.items.reduce((s, i) => s + i.quantity, 0);

  return (
    <nav
      aria-label="Mobile Navigation"
      className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 backdrop-blur-md px-2 py-1.5 flex items-center justify-around"
    >
      <Link
        href="/"
        className={`flex flex-col items-center gap-0.5 px-3 py-1 rounded-xl text-[11px] font-semibold ${
          pathname === "/" ? "text-orange-600" : "fnm-text-muted"
        }`}
      >
        <Home className="h-5 w-5" />
        <span>{t(lang, "navHome")}</span>
      </Link>

      <Link
        href="/subscriptions"
        className={`flex flex-col items-center gap-0.5 px-3 py-1 rounded-xl text-[11px] font-semibold ${
          pathname.startsWith("/subscriptions") ? "text-orange-600" : "fnm-text-muted"
        }`}
      >
        <CalendarHeart className="h-5 w-5" />
        <span>{t(lang, "navPlans")}</span>
      </Link>

      <button
        type="button"
        onClick={() => setCartModalOpen(true)}
        className="relative flex flex-col items-center gap-0.5 px-3 py-1 rounded-xl text-[11px] font-semibold text-orange-600"
      >
        <ShoppingBag className="h-5 w-5" />
        <span>{t(lang, "navCart")}</span>
        {cartCount > 0 && (
          <span className="absolute top-0 right-1 h-4 min-w-4 px-1 rounded-full bg-orange-600 text-white text-[10px] font-bold flex items-center justify-center">
            {cartCount}
          </span>
        )}
      </button>

      <Link
        href="/orders"
        className={`flex flex-col items-center gap-0.5 px-3 py-1 rounded-xl text-[11px] font-semibold ${
          pathname.startsWith("/orders") ? "text-orange-600" : "fnm-text-muted"
        }`}
      >
        <Package className="h-5 w-5" />
        <span>{t(lang, "navOrders")}</span>
      </Link>

      {user ? (
        <Link
          href={
            user.role === "admin"
              ? "/admin"
              : user.role === "chef"
              ? "/chef"
              : user.role === "delivery_partner"
              ? "/delivery"
              : "/chef"
          }
          className={`flex flex-col items-center gap-0.5 px-3 py-1 rounded-xl text-[11px] font-semibold ${
            pathname.startsWith("/chef") || pathname.startsWith("/admin") || pathname.startsWith("/delivery")
              ? "text-orange-600"
              : "fnm-text-muted"
          }`}
        >
          <ChefHat className="h-5 w-5" />
          <span>Portal</span>
        </Link>
      ) : (
        <button
          type="button"
          onClick={() => setAuthModalOpen(true)}
          className="flex flex-col items-center gap-0.5 px-3 py-1 rounded-xl text-[11px] font-semibold fnm-text-muted"
        >
          <ChefHat className="h-5 w-5" />
          <span>{t(lang, "navProfile")}</span>
        </button>
      )}
    </nav>
  );
}
