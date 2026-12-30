"use client";

import React, { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ArrowUpRight, Flame } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { useSound } from "./SoundProvider";

gsap.registerPlugin(ScrollTrigger);

const CUISINE_CHAPTERS = [
  {
    num: "01",
    slug: "andhra-meals",
    title: "Andhra & Godavari Thalis",
    titleTe: "ఆంధ్ర & గోదావరి భోజనం",
    tagline: "Tangy gongura, mudda pappu, cow ghee & stone-ground pachadis on banana leaf.",
    priceHint: "From ₹165",
    image: "/images/dish-andhra-thali.jpg",
    accent: "from-orange-600/80 via-amber-600/30 to-transparent",
  },
  {
    num: "02",
    slug: "biryani-pulao",
    title: "Hyderabadi Dum Biryani",
    titleTe: "హైదరాబాదీ దమ్ బిర్యానీ",
    tagline: "Slow-sealed kacchi handi layered with Kashmiri saffron, aged basmati & mirchi salan.",
    priceHint: "From ₹185",
    image: "/images/dish-hyderabadi-biryani.jpg",
    accent: "from-amber-600/80 via-orange-700/30 to-transparent",
  },
  {
    num: "03",
    slug: "tiffin-breakfast",
    title: "South Indian Tiffins",
    titleTe: "సాంప్రదాయ టిఫిన్లు",
    tagline: "Desi-ghee masala dosa, MLA pesarattu, cloud-soft idlis & spicy allam chutney.",
    priceHint: "From ₹110",
    image: "/images/dish-masala-dosa-tiffin.jpg",
    accent: "from-orange-500/80 via-yellow-600/30 to-transparent",
  },
  {
    num: "04",
    slug: "north-indian",
    title: "Homely North Tiffins",
    titleTe: "నార్త్ ఇండియన్ హోమ్ టిఫిన్",
    tagline: "Low-oil everyday ghar-ka-khana: soft ghee phulkas, slow-simmered dals & Jain thalis.",
    priceHint: "From ₹160",
    image: "/images/dish-north-indian-tiffin.jpg",
    accent: "from-green-700/80 via-emerald-600/30 to-transparent",
  },
  {
    num: "05",
    slug: "healthy-diet",
    title: "Millet & Satvik Bowls",
    titleTe: "సిరిధాన్యాలు & ఆరోగ్య భోజనం",
    tagline: "Foxtail millet (korralu) khichdi, sprouted salads & probiotic spiced buttermilk.",
    priceHint: "From ₹145",
    image: "/images/dish-north-indian-tiffin.jpg",
    accent: "from-emerald-600/80 via-green-700/30 to-transparent",
  },
  {
    num: "06",
    slug: "sweets-snacks",
    title: "Telugu Sweets & Chai",
    titleTe: "పిండివంటలు & మసాలా చాయ్",
    tagline: "Atreyapuram dry-fruit pootharekulu, bellam sunnundalu & clay-cup cardamom chai.",
    priceHint: "From ₹155",
    image: "/images/dish-homemade-sweets.jpg",
    accent: "from-amber-700/80 via-orange-600/30 to-transparent",
  },
];

export function HorizontalCuisineShowcase({
  onSelectCategory,
}: {
  onSelectCategory: (slug: string) => void;
}) {
  const { lang } = useApp();
  const { playSound } = useSound();
  const wrapRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const track = trackRef.current;
    if (!wrap || !track) return;

    const mm = gsap.matchMedia();
    mm.add("(min-width: 1024px) and (prefers-reduced-motion: no-preference)", () => {
      const getScrollAmount = () => Math.max(0, track.scrollWidth - window.innerWidth + 96);

      const tween = gsap.to(track, {
        x: () => -getScrollAmount(),
        ease: "none",
        scrollTrigger: {
          trigger: wrap,
          start: "top top",
          end: () => `+=${getScrollAmount()}`,
          pin: true,
          scrub: 0.9,
          invalidateOnRefresh: true,
        },
      });

      return () => {
        tween.kill();
      };
    });

    return () => mm.revert();
  }, []);

  return (
    <section
      id="featured-cuisines"
      ref={wrapRef}
      className="relative bg-[#13100e] text-[#faf6f0] py-16 lg:py-20 overflow-hidden border-t border-white/8"
    >
      {/* Subtle Ambient Saffron Accent */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute top-12 right-12 h-72 w-72 rounded-full bg-orange-600/12 blur-[110px]" />
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 mb-10 flex flex-col sm:flex-row sm:items-end justify-between gap-4 relative z-10">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-[0.2em] text-amber-400">
            <Flame className="h-3.5 w-3.5" /> Featured Regional Cuisines
          </span>
          <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight mt-2">
            {lang === "te" ? "ఆరు సాంప్రదాయ ఇంటి రుచులు" : "Six kitchens of Indian comfort."}
          </h2>
        </div>
        <p className="text-xs sm:text-sm text-zinc-400 max-w-sm">
          Scroll to glide through handcrafted local traditions — select any cuisine to filter verified chefs below.
        </p>
      </div>

      {/* Horizontal Track (GSAP scrubbed on desktop, swipe-snap on mobile) */}
      <div
        ref={trackRef}
        className="flex gap-6 px-4 sm:px-8 lg:px-12 overflow-x-auto lg:overflow-visible snap-x snap-mandatory lg:snap-none pb-4 lg:pb-0 will-change-transform"
      >
        {CUISINE_CHAPTERS.map((c) => (
          <button
            key={c.slug}
            type="button"
            data-cursor="FILTER"
            onClick={() => {
              playSound("click");
              onSelectCategory(c.slug);
              document.getElementById("marketplace-discovery")?.scrollIntoView({ behavior: "smooth" });
            }}
            className="group relative shrink-0 snap-center w-[82vw] sm:w-[380px] lg:w-[420px] h-[440px] sm:h-[470px] rounded-[2rem] overflow-hidden border border-white/12 bg-zinc-900 text-left cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber-400"
          >
            <img
              src={c.image}
              alt={c.title}
              className="absolute inset-0 w-full h-full object-cover group-hover:scale-110 transition-transform duration-700 ease-out"
            />
            <div className={`absolute inset-0 bg-gradient-to-t from-black/95 via-black/40 to-black/15`} />
            <div className={`absolute inset-0 bg-gradient-to-tr ${c.accent} opacity-50 group-hover:opacity-75 transition-opacity`} />

            <div className="relative z-10 h-full p-7 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-extrabold tracking-widest px-3 py-1 rounded-full bg-black/55 border border-white/15 text-amber-300 backdrop-blur-md">
                  {c.num}
                </span>
                <span className="h-10 w-10 rounded-full bg-white/12 border border-white/20 backdrop-blur-md flex items-center justify-center group-hover:bg-orange-600 group-hover:border-orange-500 transition-colors">
                  <ArrowUpRight className="h-5 w-5 text-white" />
                </span>
              </div>

              <div className="space-y-2.5">
                <span className="inline-block text-[11px] font-extrabold uppercase tracking-wider text-amber-300">
                  {c.priceHint}
                </span>
                <h3 className="text-2xl sm:text-3xl font-extrabold text-white leading-tight">
                  {lang === "te" ? c.titleTe : c.title}
                </h3>
                <p className="text-xs sm:text-sm text-zinc-200 leading-relaxed line-clamp-3">
                  {c.tagline}
                </p>
              </div>
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}
