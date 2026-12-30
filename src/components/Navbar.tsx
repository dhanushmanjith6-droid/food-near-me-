"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  MapPin,
  ShoppingBag,
  Sun,
  Moon,
  User,
  ChefHat,
  Bike,
  ShieldCheck,
  CalendarHeart,
  Package,
  LogOut,
  Globe,
} from "lucide-react";
import { useApp } from "./AppProvider";
import { t } from "@/lib/i18n";
import { HYDERABAD_LOCALITIES } from "@/lib/delivery/geo";

export function Navbar() {
  const pathname = usePathname();
  const {
    user,
    lang,
    setLang,
    locality,
    setLocality,
    cart,
    setAuthModalOpen,
    setCartModalOpen,
    signOut,
  } = useApp();

  const [renderedDark, setRenderedDark] = useState(false);

  // Synchronize light/dark scheme using <meta name="color-scheme"> per Modern Web Guidance
  useEffect(() => {
    const computeRendered = () => {
      try {
        const stored = localStorage.getItem("color-scheme");
        if (stored === "dark") return setRenderedDark(true);
        if (stored === "light") return setRenderedDark(false);
      } catch {
        // ignore
      }
      setRenderedDark(window.matchMedia("(prefers-color-scheme: dark)").matches);
    };
    computeRendered();

    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", computeRendered);
    window.addEventListener("storage", computeRendered);
    return () => {
      mq.removeEventListener("change", computeRendered);
      window.removeEventListener("storage", computeRendered);
    };
  }, []);

  const toggleColorScheme = () => {
    const systemIsDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const targetScheme = renderedDark ? "light" : "dark";
    const meta = document.querySelector('meta[name="color-scheme"]');

    try {
      if ((targetScheme === "dark") === systemIsDark) {
        // Target matches system: undo override rather than pinning invisibly
        localStorage.removeItem("color-scheme");
        if (meta) meta.setAttribute("content", "light dark");
      } else {
        localStorage.setItem("color-scheme", targetScheme);
        if (meta) meta.setAttribute("content", targetScheme);
      }
    } catch {
      if (meta) meta.setAttribute("content", targetScheme);
    }
    setRenderedDark(targetScheme === "dark");
  };

  const cartCount = cart.items.reduce((sum, i) => sum + i.quantity, 0);

  const navItems = [
    { href: "/", label: t(lang, "navHome"), icon: null },
    { href: "/subscriptions", label: t(lang, "mealPlans"), icon: CalendarHeart },
    { href: "/orders", label: t(lang, "trackOrder"), icon: Package },
    { href: "/chef", label: t(lang, "becomeChef"), icon: ChefHat },
    { href: "/delivery", label: t(lang, "deliveryPartner"), icon: Bike },
    { href: "/admin", label: t(lang, "adminPanel"), icon: ShieldCheck },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/92 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 h-[4.5rem] flex items-center justify-between gap-3">
        {/* Brand + Location Selector */}
        <div className="flex items-center gap-3 min-w-0">
          <Link href="/" className="flex items-center gap-2.5 shrink-0 group">
            <span className="h-10 w-10 rounded-2xl bg-gradient-to-br from-orange-500 to-orange-700 text-white font-extrabold text-lg flex items-center justify-center shadow-md shadow-orange-600/20 group-hover:scale-105 transition-transform">
              F
            </span>
            <div className="leading-tight">
              <div className="font-extrabold text-base tracking-tight flex items-center gap-1">
                <span>FoodNearMe</span>
                <span className="inline-block h-2 w-2 rounded-full bg-green-600" />
              </div>
              <p className="text-[11px] fnm-text-muted hidden sm:block">
                {t(lang, "tagline")}
              </p>
            </div>
          </Link>

          <div className="hidden lg:flex items-center gap-1.5 pl-3 ml-1 border-l border-[var(--border-subtle)]">
            <MapPin className="h-4 w-4 text-orange-600 shrink-0" />
            <label htmlFor="header-locality" className="sr-only">
              {t(lang, "selectLocation")}
            </label>
            <select
              id="header-locality"
              value={locality}
              onChange={(e) => setLocality(e.target.value)}
              className="bg-transparent text-xs font-semibold cursor-pointer focus:outline-none max-w-[165px] truncate"
            >
              {HYDERABAD_LOCALITIES.map((l) => (
                <option key={l.name} value={l.name} className="bg-[var(--bg-surface)] text-[var(--text-primary)]">
                  {l.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Desktop Nav */}
        <nav aria-label="Primary Navigation" className="hidden xl:flex items-center gap-1">
          {navItems.map((item) => {
            const active = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  active
                    ? "bg-orange-600/12 text-orange-600"
                    : "fnm-text-secondary hover:bg-[var(--bg-surface-soft)]"
                }`}
              >
                {Icon && <Icon className="h-3.5 w-3.5" />}
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        {/* Controls: Language, Dark Mode, Cart, Auth */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setLang(lang === "en" ? "te" : "en")}
            title="Switch English / Telugu"
            className="px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-soft)] text-xs font-bold flex items-center gap-1 hover:border-orange-500 transition-colors cursor-pointer"
          >
            <Globe className="h-3.5 w-3.5 text-orange-600" />
            <span>{lang === "en" ? "తెలుగు" : "English"}</span>
          </button>

          <button
            type="button"
            onClick={toggleColorScheme}
            aria-label={renderedDark ? "Switch to light theme" : "Switch to dark theme"}
            className="p-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-soft)] hover:border-orange-500 transition-colors cursor-pointer"
          >
            {renderedDark ? (
              <Sun className="h-4 w-4 text-orange-400" />
            ) : (
              <Moon className="h-4 w-4 text-zinc-700" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setCartModalOpen(true)}
            className="relative px-3 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
          >
            <ShoppingBag className="h-4 w-4" />
            <span className="hidden sm:inline">{t(lang, "navCart")}</span>
            {cartCount > 0 && (
              <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-white text-orange-700 text-[11px] font-extrabold leading-none">
                {cartCount}
              </span>
            )}
          </button>

          {user ? (
            <div className="flex items-center gap-1.5">
              <Link
                href={
                  user.role === "admin"
                    ? "/admin"
                    : user.role === "chef"
                    ? "/chef"
                    : user.role === "delivery_partner"
                    ? "/delivery"
                    : "/orders"
                }
                className="px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-soft)] text-xs font-semibold flex items-center gap-1.5 hover:border-orange-500"
              >
                <User className="h-3.5 w-3.5 text-green-600" />
                <span className="hidden sm:inline max-w-[100px] truncate">{user.fullName.split(" ")[0]}</span>
                <span className="px-1.5 py-0.5 rounded-md bg-green-600/15 text-green-700 dark:text-green-400 text-[10px] uppercase font-bold">
                  {user.role === "delivery_partner" ? "rider" : user.role}
                </span>
              </Link>
              <button
                type="button"
                onClick={signOut}
                title={t(lang, "signOut")}
                aria-label={t(lang, "signOut")}
                className="p-2 rounded-xl border border-[var(--border-subtle)] hover:text-red-600 hover:border-red-400 transition-colors cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="px-3.5 py-2 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-bold hover:opacity-90 transition-opacity cursor-pointer"
            >
              {t(lang, "signIn")}
            </button>
          )}
        </div>
      </div>

      {/* Tablet / Medium Secondary Portal Strip */}
      <div className="xl:hidden hidden md:flex items-center justify-center gap-2 py-1.5 px-4 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-soft)]/70 overflow-x-auto">
        {navItems.map((item) => {
          const active = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap ${
                active ? "bg-orange-600 text-white" : "fnm-text-secondary hover:text-orange-600"
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </div>
    </header>
  );
}
