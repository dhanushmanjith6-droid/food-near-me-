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
  Volume2,
  VolumeX,
  Menu,
  X,
  ArrowUpRight,
} from "lucide-react";
import { useApp } from "./AppProvider";
import { useSound } from "./studio/SoundProvider";
import { t } from "@/lib/i18n";
import { HYDERABAD_LOCALITIES } from "@/lib/delivery/geo";

const OVERLAY_LINKS = [
  {
    num: "01",
    href: "/",
    title: "Discover Homemade",
    titleTe: "ఇంటి వంటలు వెతకండి",
    sub: "Interactive 3D kitchen gallery & local flavours",
    preview: "/images/hero-homestyle-spread.jpg",
  },
  {
    num: "02",
    href: "/subscriptions",
    title: "Meal Subscriptions",
    titleTe: "భోజన సబ్‌స్క్రిప్షన్లు",
    sub: "Daily, weekly & monthly pauseable tiffin plans",
    preview: "/images/dish-andhra-thali.jpg",
  },
  {
    num: "03",
    href: "/orders",
    title: "Live Order Tracking",
    titleTe: "లైవ్ ఆర్డర్ ట్రాకింగ్",
    sub: "Real-time SSE route telemetry & 1-tap reorder",
    preview: "/images/dish-hyderabadi-biryani.jpg",
  },
  {
    num: "04",
    href: "/chef",
    title: "Home Chef Studio",
    titleTe: "హోమ్ చెఫ్ స్టూడియో",
    sub: "Manage your verified kitchen, menu & KDS queue",
    preview: "/images/dish-masala-dosa-tiffin.jpg",
  },
  {
    num: "05",
    href: "/delivery",
    title: "Delivery Partner Fleet",
    titleTe: "డెలివరీ పార్టనర్ పోర్టల్",
    sub: "Accept local pickups, Maps navigation & payouts",
    preview: "/images/dish-north-indian-tiffin.jpg",
  },
  {
    num: "06",
    href: "/admin",
    title: "Admin & Logistics Hub",
    titleTe: "అడ్మిన్ & డెలివరీ కంట్రోల్",
    sub: "6-provider routing, KYC verification & analytics",
    preview: "/images/dish-homemade-sweets.jpg",
  },
];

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
  const { muted, toggleMute, playSound } = useSound();

  const [renderedDark, setRenderedDark] = useState(false);
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [hoveredIdx, setHoveredIdx] = useState(0);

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

  useEffect(() => {
    if (!overlayOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOverlayOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [overlayOpen]);

  // Close overlay automatically on route change
  useEffect(() => {
    setOverlayOpen(false);
  }, [pathname]);

  const toggleColorScheme = () => {
    playSound("click");
    const systemIsDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const targetScheme = renderedDark ? "light" : "dark";
    const meta = document.querySelector('meta[name="color-scheme"]');

    try {
      if ((targetScheme === "dark") === systemIsDark) {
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
    { href: "/", label: lang === "te" ? "హోమ్" : "Home", icon: null, extraWideOnly: false },
    { href: "/subscriptions", label: lang === "te" ? "ప్లాన్లు" : "Meal Plans", icon: CalendarHeart, extraWideOnly: false },
    { href: "/orders", label: lang === "te" ? "ఆర్డర్లు" : "Orders", icon: Package, extraWideOnly: false },
    { href: "/chef", label: lang === "te" ? "చెఫ్" : "Chefs", icon: ChefHat, extraWideOnly: false },
    { href: "/delivery", label: lang === "te" ? "డెలివరీ" : "Fleet", icon: Bike, extraWideOnly: true },
    { href: "/admin", label: lang === "te" ? "అడ్మిన్" : "Admin", icon: ShieldCheck, extraWideOnly: true },
  ];

  const isHeroRoute = pathname === "/";

  return (
    <>
      <header
        className={`sticky top-0 z-40 border-b backdrop-blur-xl transition-colors ${
          isHeroRoute
            ? "bg-[#0e0b09]/92 border-white/10 text-[#faf6f0]"
            : "bg-[var(--bg-surface)]/92 border-[var(--border-subtle)] text-[var(--text-primary)]"
        }`}
      >
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-[4.5rem] flex items-center justify-between gap-4">
          {/* Brand + Compact Locality Pill */}
          <div className="flex items-center gap-3 shrink-0">
            <Link
              href="/"
              onClick={() => playSound("click")}
              className="flex items-center gap-2.5 shrink-0 group whitespace-nowrap"
            >
              <span className="h-9 w-9 sm:h-10 sm:w-10 rounded-2xl bg-gradient-to-br from-orange-500 via-orange-600 to-amber-600 text-white font-extrabold text-base sm:text-lg flex items-center justify-center shadow-lg shadow-orange-600/30 group-hover:scale-105 transition-transform shrink-0">
                F
              </span>
              <div className="leading-tight">
                <div className="font-extrabold text-base tracking-tight flex items-center gap-1.5 whitespace-nowrap">
                  <span>FoodNearMe</span>
                  <span className="inline-block h-2 w-2 rounded-full bg-green-500 shrink-0" />
                </div>
                <p className={`text-[10px] hidden 2xl:block whitespace-nowrap ${isHeroRoute ? "text-zinc-400" : "fnm-text-muted"}`}>
                  {t(lang, "tagline")}
                </p>
              </div>
            </Link>

            <div
              className={`hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border shrink-0 ${
                isHeroRoute
                  ? "border-white/15 bg-white/5 text-zinc-200"
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface-soft)]"
              }`}
            >
              <MapPin className="h-3.5 w-3.5 text-orange-500 shrink-0" />
              <label htmlFor="header-locality" className="sr-only">
                {t(lang, "selectLocation")}
              </label>
              <select
                id="header-locality"
                value={locality}
                onChange={(e) => setLocality(e.target.value)}
                className="bg-transparent text-xs font-semibold cursor-pointer focus:outline-none w-[124px] sm:w-[138px] truncate"
              >
                {HYDERABAD_LOCALITIES.map((l) => (
                  <option key={l.name} value={l.name} className="bg-zinc-900 text-white">
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Desktop Quick Nav — strictly single-line, zero wrapping or overlap */}
          <nav aria-label="Primary Navigation" className="hidden xl:flex items-center gap-1 shrink-0">
            {navItems.map((item) => {
              const active = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onMouseEnter={() => playSound("hover")}
                  onClick={() => playSound("click")}
                  aria-current={active ? "page" : undefined}
                  className={`${
                    item.extraWideOnly ? "hidden 2xl:inline-flex" : "inline-flex"
                  } px-3.5 py-2 rounded-full text-xs font-semibold items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? "bg-orange-600/20 text-orange-400"
                      : isHeroRoute
                      ? "text-zinc-300 hover:bg-white/10 hover:text-white"
                      : "fnm-text-secondary hover:bg-[var(--bg-surface-soft)]"
                  }`}
                >
                  {Icon && <Icon className="h-3.5 w-3.5 shrink-0" />}
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          {/* Controls: Language, Sound (muted by default), Theme, Cart, Auth, Full-Screen Overlay Menu */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                playSound("click");
                setLang(lang === "en" ? "te" : "en");
              }}
              title="Switch English / Telugu"
              className={`px-2.5 py-1.5 rounded-full border text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer ${
                isHeroRoute
                  ? "border-white/15 bg-white/6 hover:border-amber-400 text-zinc-100"
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface-soft)] hover:border-orange-500"
              }`}
            >
              <Globe className="h-3.5 w-3.5 text-orange-500" />
              <span>{lang === "en" ? "తెలుగు" : "EN"}</span>
            </button>

            <button
              type="button"
              onClick={toggleMute}
              title={muted ? "Enable subtle UI sound effects" : "Mute UI sound effects"}
              aria-label={muted ? "Unmute sound effects" : "Mute sound effects"}
              className={`p-2 rounded-full border transition-colors cursor-pointer ${
                isHeroRoute
                  ? "border-white/15 bg-white/6 hover:border-amber-400 text-zinc-200"
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface-soft)] hover:border-orange-500"
              }`}
            >
              {muted ? (
                <VolumeX className="h-4 w-4 opacity-70" />
              ) : (
                <Volume2 className="h-4 w-4 text-amber-400" />
              )}
            </button>

            <button
              type="button"
              onClick={toggleColorScheme}
              aria-label={renderedDark ? "Switch to light theme" : "Switch to dark theme"}
              className={`p-2 rounded-full border transition-colors cursor-pointer ${
                isHeroRoute
                  ? "border-white/15 bg-white/6 hover:border-amber-400 text-zinc-200"
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface-soft)] hover:border-orange-500"
              }`}
            >
              {renderedDark ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>

            <button
              type="button"
              data-cursor="CART"
              onClick={() => {
                playSound("click");
                setCartModalOpen(true);
              }}
              className="relative px-3.5 py-2 rounded-full bg-gradient-to-r from-orange-600 to-amber-500 hover:from-orange-500 hover:to-amber-400 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-md shadow-orange-600/25 transition-all cursor-pointer"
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
              <div className="hidden sm:flex items-center gap-1.5">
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
                  className={`px-3 py-1.5 rounded-full border text-xs font-semibold flex items-center gap-1.5 ${
                    isHeroRoute
                      ? "border-white/15 bg-white/6 text-white"
                      : "border-[var(--border-subtle)] bg-[var(--bg-surface-soft)]"
                  }`}
                >
                  <User className="h-3.5 w-3.5 text-green-500" />
                  <span className="max-w-[85px] truncate">{user.fullName.split(" ")[0]}</span>
                </Link>
                <button
                  type="button"
                  onClick={signOut}
                  aria-label={t(lang, "signOut")}
                  className="p-2 rounded-full border border-white/15 hover:text-red-500 cursor-pointer"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  playSound("click");
                  setAuthModalOpen(true);
                }}
                className={`hidden sm:inline-flex px-3.5 py-2 rounded-full text-xs font-bold cursor-pointer transition-opacity hover:opacity-90 ${
                  isHeroRoute
                    ? "bg-white text-zinc-900"
                    : "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900"
                }`}
              >
                {t(lang, "signIn")}
              </button>
            )}

            {/* Animated Full-Screen Overlay Menu Trigger */}
            <button
              type="button"
              data-cursor="MENU"
              aria-expanded={overlayOpen}
              aria-label={overlayOpen ? "Close studio menu" : "Open studio navigation menu"}
              onClick={() => {
                playSound("menu");
                setOverlayOpen((v) => !v);
              }}
              className={`px-3 py-2 rounded-full border text-xs font-extrabold tracking-wider uppercase flex items-center gap-1.5 cursor-pointer transition-all ${
                overlayOpen
                  ? "bg-orange-600 border-orange-500 text-white"
                  : isHeroRoute
                  ? "border-white/20 bg-white/8 hover:bg-white/15 text-white"
                  : "border-[var(--border-strong)] bg-[var(--bg-surface-soft)] hover:border-orange-500"
              }`}
            >
              {overlayOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
              <span className="hidden md:inline">{overlayOpen ? "Close" : "Menu"}</span>
            </button>
          </div>
        </div>
      </header>

      {/* LUSION-INSPIRED FULL-SCREEN ANIMATED NAVIGATION OVERLAY */}
      {overlayOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Full-screen site navigation"
          className="fnm-overlay-menu fixed inset-0 z-50 bg-[#0d0a08]/98 text-[#faf6f0] backdrop-blur-2xl flex flex-col justify-between overflow-y-auto"
        >
          <div className="max-w-7xl w-full mx-auto px-6 py-6 flex items-center justify-between border-b border-white/10">
            <div className="flex items-center gap-2.5">
              <span className="h-9 w-9 rounded-xl bg-orange-600 text-white font-extrabold flex items-center justify-center">
                F
              </span>
              <div>
                <div className="font-extrabold text-sm">FoodNearMe Studio Navigation</div>
                <div className="text-[11px] text-amber-300/80 font-editorial italic">
                  &ldquo;Homemade Food, Just Around You.&rdquo;
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOverlayOpen(false)}
              className="px-4 py-2 rounded-full bg-white/10 hover:bg-orange-600 text-white text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <X className="h-4 w-4" /> Close [Esc]
            </button>
          </div>

          <div className="max-w-7xl w-full mx-auto px-6 py-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center flex-1">
            {/* Numbered Oversized Editorial Links */}
            <nav className="lg:col-span-7 space-y-2" aria-label="Full-screen navigation">
              {OVERLAY_LINKS.map((item, idx) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onMouseEnter={() => {
                    setHoveredIdx(idx);
                    playSound("hover");
                  }}
                  onClick={() => {
                    playSound("click");
                    setOverlayOpen(false);
                  }}
                  className="group flex items-baseline justify-between gap-4 py-3.5 border-b border-white/10 hover:border-orange-500 transition-colors"
                >
                  <div className="flex items-baseline gap-4">
                    <span className="text-xs font-mono text-amber-400/80">{item.num}</span>
                    <div>
                      <div className="text-2xl sm:text-4xl font-extrabold tracking-tight group-hover:text-amber-300 group-hover:translate-x-2 transition-all">
                        {lang === "te" ? item.titleTe : item.title}
                      </div>
                      <p className="text-xs text-zinc-400 mt-0.5">{item.sub}</p>
                    </div>
                  </div>
                  <ArrowUpRight className="h-6 w-6 text-zinc-500 group-hover:text-orange-400 group-hover:translate-x-1 group-hover:-translate-y-1 transition-all shrink-0" />
                </Link>
              ))}
            </nav>

            {/* Live Hover Preview Stage + Quick Actions */}
            <div className="lg:col-span-5 hidden lg:flex flex-col gap-5">
              <div className="relative rounded-3xl overflow-hidden aspect-[4/3] border border-white/12 shadow-2xl">
                <img
                  src={OVERLAY_LINKS[hoveredIdx].preview}
                  alt={OVERLAY_LINKS[hoveredIdx].title}
                  className="w-full h-full object-cover transition-transform duration-500 scale-105"
                />
                <div className="absolute inset-x-0 bottom-0 p-5 bg-gradient-to-t from-black/85 via-black/40 to-transparent">
                  <div className="text-xs font-mono text-amber-300">{OVERLAY_LINKS[hoveredIdx].num}</div>
                  <div className="text-lg font-extrabold">{OVERLAY_LINKS[hoveredIdx].title}</div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-white/5 border border-white/10 text-xs">
                <div>
                  <div className="text-zinc-400">Active Locality</div>
                  <div className="font-bold text-amber-300">{locality}</div>
                </div>
                {user ? (
                  <button
                    type="button"
                    onClick={() => {
                      signOut();
                      setOverlayOpen(false);
                    }}
                    className="px-4 py-2 rounded-full bg-red-600/20 text-red-300 font-bold cursor-pointer"
                  >
                    Sign Out ({user.fullName.split(" ")[0]})
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setOverlayOpen(false);
                      setAuthModalOpen(true);
                    }}
                    className="px-4 py-2 rounded-full bg-orange-600 text-white font-bold cursor-pointer"
                  >
                    Sign In / Join Free
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="max-w-7xl w-full mx-auto px-6 py-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
            <span>English &amp; తెలుగు Supported · Verified Local Home Kitchens</span>
            <span>6-Provider Smart Hyperlocal Logistics</span>
          </div>
        </div>
      )}
    </>
  );
}
