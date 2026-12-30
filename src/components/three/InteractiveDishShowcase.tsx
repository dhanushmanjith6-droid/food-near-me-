"use client";

import React, { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Plus, RotateCw, Sparkles, Star, Clock, Pause, Play } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { useSound } from "@/components/studio/SoundProvider";
import type { ShowcaseModelId } from "./InteractiveDishCanvas";

const InteractiveDishCanvas = dynamic(() => import("./InteractiveDishCanvas"), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full flex items-center justify-center text-xs text-amber-300/70">
      Initializing 3D culinary studio...
    </div>
  ),
});

interface CatalogRefDish {
  id: string;
  name: string;
  name_te: string | null;
  price: number;
  prep_time_mins: number;
  rating_avg: number;
  kitchen_name: string;
  ingredients: string[];
  image_url: string;
}

const SHOWCASE_ITEMS: Array<{
  modelId: ShowcaseModelId;
  dishId: string;
  badge: string;
  title: string;
  titleTe: string;
  subtitle: string;
  accentHex: string;
  fallbackImg: string;
}> = [
  {
    modelId: "biryani",
    dishId: "dish_hyd_chicken_biryani",
    badge: "01 · Royal Dum Craft",
    title: "Hyderabadi Kacchi Dum Biryani",
    titleTe: "హైదరాబాదీ కచ్చి దమ్ బిర్యానీ",
    subtitle: "Slow-sealed copper handi layered with Kashmiri saffron, aged basmati, birista, mint & rich salan.",
    accentHex: "#f59e0b",
    fallbackImg: "/images/dish-hyderabadi-biryani.jpg",
  },
  {
    modelId: "thali",
    dishId: "dish_andhra_thali",
    badge: "02 · Godavari Heritage",
    title: "Andhra Banana-Leaf Veg Thali",
    titleTe: "సాంప్రదాయ ఆంధ్ర భోజనం",
    subtitle: "Steaming rice with cow ghee, mudda pappu, tangy gongura pachadi, gutti vankaya, rasam & curd.",
    accentHex: "#22c55e",
    fallbackImg: "/images/dish-andhra-thali.jpg",
  },
  {
    modelId: "dosa",
    dishId: "dish_masala_dosa",
    badge: "03 · Morning Tiffin Craft",
    title: "Ghee Masala Dosa & Idli-Vada",
    titleTe: "నెయ్యి మసాలా దోస & ఇడ్లీ-వడ",
    subtitle: "Stone-ground fermented batter crisp-roasted in desi ghee alongside fluffy idlis, crunchy vada & sambar.",
    accentHex: "#fb923c",
    fallbackImg: "/images/dish-masala-dosa-tiffin.jpg",
  },
  {
    modelId: "sweets",
    dishId: "dish_pootharekulu_box",
    badge: "04 · Artisanal Telugu Sweets",
    title: "Atreyapuram Pootharekulu & Chai",
    titleTe: "ఆత్రేయపురం పూతరేకులు & చాయ్",
    subtitle: "Paper-thin rice-starch rolls folded with organic jaggery, roasted dry fruits, sunnundalu & clay-cup chai.",
    accentHex: "#ea580c",
    fallbackImg: "/images/dish-homemade-sweets.jpg",
  },
];

export function InteractiveDishShowcase({ dishes }: { dishes: CatalogRefDish[] }) {
  const { lang, addToCart } = useApp();
  const { playSound } = useSound();
  const sectionRef = useRef<HTMLElement>(null);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hasWebGL, setHasWebGL] = useState(true);
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setPaused(true);
    }
    try {
      const c = document.createElement("canvas");
      setHasWebGL(Boolean(c.getContext("webgl2") || c.getContext("webgl")));
    } catch {
      setHasWebGL(false);
    }

    // Mount & animate the lower 360° 3D studio ONLY when scrolled near the viewport
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setIsVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        setIsVisible(entries[0]?.isIntersecting ?? false);
      },
      { rootMargin: "220px 0px", threshold: 0.01 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const current = SHOWCASE_ITEMS[selectedIdx];
  const liveDish = dishes.find((d) => d.id === current.dishId) || dishes[selectedIdx] || null;

  return (
    <section ref={sectionRef} className="relative py-20 sm:py-24 bg-[#110e0c] text-[#faf6f0] overflow-hidden border-y border-white/8">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div
          className="absolute top-1/2 left-1/4 -translate-y-1/2 h-[420px] w-[420px] rounded-full blur-[130px] opacity-25 transition-colors duration-700"
          style={{ backgroundColor: current.accentHex }}
        />
      </div>

      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 space-y-10">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-[0.18em] text-amber-400">
              <Sparkles className="h-3.5 w-3.5" /> Interactive 3D Culinary Studio
            </span>
            <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight mt-2">
              Inspect every craft in 360°
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-zinc-400 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/5 border border-white/10">
              <RotateCw className="h-3.5 w-3.5 text-amber-400" /> Drag canvas to orbit
            </span>
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              className="px-3 py-1.5 rounded-full bg-white/6 border border-white/12 text-xs text-zinc-300 flex items-center gap-1 cursor-pointer"
            >
              {paused ? <Play className="h-3.5 w-3.5 text-amber-400" /> : <Pause className="h-3.5 w-3.5 text-amber-400" />}
              <span>{paused ? "Play" : "Pause"}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          {/* Interactive 3D Stage */}
          <div
            data-cursor="DRAG 3D"
            className="lg:col-span-7 h-[360px] sm:h-[460px] rounded-[2rem] bg-gradient-to-b from-white/[0.04] to-black/40 border border-white/10 relative overflow-hidden"
          >
            {hasWebGL && isVisible ? (
              <div className="absolute inset-0 w-full h-full">
                <InteractiveDishCanvas modelId={current.modelId} accentHex={current.accentHex} paused={paused} active={isVisible} />
              </div>
            ) : (
              <img
                src={current.fallbackImg}
                alt={current.title}
                className="w-full h-full object-cover"
              />
            )}
            <div className="absolute top-4 left-4 px-3 py-1 rounded-full bg-black/55 border border-white/12 backdrop-blur-md text-[11px] font-bold text-amber-300">
              {current.badge}
            </div>
          </div>

          {/* Selector & Real Live Catalog Info */}
          <div className="lg:col-span-5 space-y-6">
            <div className="grid grid-cols-2 gap-2.5">
              {SHOWCASE_ITEMS.map((item, idx) => (
                <button
                  key={item.modelId}
                  type="button"
                  onClick={() => {
                    setSelectedIdx(idx);
                    playSound("click");
                  }}
                  className={`p-3 rounded-2xl text-left border transition-all cursor-pointer ${
                    selectedIdx === idx
                      ? "bg-orange-600/20 border-orange-500 text-white shadow-lg shadow-orange-600/15"
                      : "bg-white/[0.03] border-white/10 text-zinc-400 hover:border-white/25 hover:text-zinc-200"
                  }`}
                >
                  <div className="text-[10px] font-mono uppercase text-amber-400">{item.badge.split("·")[0]}</div>
                  <div className="font-bold text-xs mt-0.5 line-clamp-1">
                    {lang === "te" ? item.titleTe : item.title}
                  </div>
                </button>
              ))}
            </div>

            <div className="p-6 rounded-3xl bg-white/[0.04] border border-white/10 space-y-4">
              <div>
                <h3 className="text-2xl font-extrabold text-white">
                  {lang === "te" ? current.titleTe : current.title}
                </h3>
                {liveDish && (
                  <p className="text-xs text-amber-300 mt-1 font-semibold">
                    Freshly prepared by {liveDish.kitchen_name}
                  </p>
                )}
              </div>

              <p className="text-sm text-zinc-300 leading-relaxed">{current.subtitle}</p>

              {liveDish && (
                <>
                  <div className="flex flex-wrap gap-1.5">
                    {liveDish.ingredients.slice(0, 5).map((ing) => (
                      <span
                        key={ing}
                        className="px-2.5 py-1 rounded-lg bg-white/6 border border-white/10 text-[11px] text-zinc-200"
                      >
                        {ing}
                      </span>
                    ))}
                  </div>

                  <div className="pt-4 border-t border-white/10 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-2xl font-extrabold text-amber-400">₹{liveDish.price}</div>
                      <div className="text-xs text-zinc-400 flex items-center gap-3 mt-0.5">
                        <span className="flex items-center gap-1 text-green-400 font-bold">
                          <Star className="h-3.5 w-3.5 fill-green-400" /> {liveDish.rating_avg.toFixed(1)}
                        </span>
                        <span className="flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" /> {liveDish.prep_time_mins} mins
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      data-cursor="ADD"
                      onClick={async () => {
                        playSound("add");
                        await addToCart(liveDish.id, 1);
                      }}
                      className="px-5 py-3 rounded-full bg-gradient-to-r from-orange-600 to-amber-500 hover:from-orange-500 hover:to-amber-400 text-white font-extrabold text-xs flex items-center gap-1.5 shadow-xl shadow-orange-600/30 cursor-pointer transition-transform active:scale-95"
                    >
                      <Plus className="h-4 w-4" /> Add to Cart
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
