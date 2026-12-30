"use client";

import React, { Component, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowDown, ArrowRight, ChefHat, Pause, Play, ShieldCheck, Sparkles, Truck } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { useSound } from "@/components/studio/SoundProvider";

const HeroPlatterCanvas = dynamic(() => import("./HeroPlatterCanvas"), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full flex items-center justify-center">
      <div className="h-56 w-56 rounded-full bg-gradient-to-tr from-orange-600/20 via-amber-500/15 to-transparent blur-2xl animate-pulse" />
    </div>
  ),
});

class WebGLErrorBoundary extends Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { fallback: React.ReactNode; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

export function Hero3DSection() {
  const { lang } = useApp();
  const { playSound } = useSound();
  const sectionRef = useRef<HTMLElement>(null);
  const scrollProgressRef = useRef(0);
  const [paused, setPaused] = useState(false);
  const [isVisible, setIsVisible] = useState(true);
  const [canRenderWebGL, setCanRenderWebGL] = useState(true);

  useEffect(() => {
    // Respect prefers-reduced-motion & check WebGL availability cleanly
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setPaused(true);
    }
    try {
      const c = document.createElement("canvas");
      const ok = Boolean(c.getContext("webgl2") || c.getContext("webgl"));
      setCanRenderWebGL(ok);
    } catch {
      setCanRenderWebGL(false);
    }

    // Pause WebGL render loop automatically when Hero scrolls out of viewport
    const el = sectionRef.current;
    let observer: IntersectionObserver | null = null;
    if (el && typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(
        (entries) => {
          setIsVisible(entries[0]?.isIntersecting ?? true);
        },
        { threshold: 0.02 }
      );
      observer.observe(el);
    }

    const onScroll = () => {
      const node = sectionRef.current;
      if (!node) return;
      const rect = node.getBoundingClientRect();
      const progress = Math.min(1, Math.max(0, -rect.top / Math.max(rect.height, 1)));
      scrollProgressRef.current = progress;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      observer?.disconnect();
    };
  }, []);

  const mobileFallbackVisual = (
    <div className="relative w-full max-w-md mx-auto aspect-square rounded-full p-3 bg-gradient-to-tr from-orange-600/35 via-amber-400/20 to-transparent shadow-2xl shadow-orange-950/60">
      <img
        src="/images/hero-homestyle-spread.jpg"
        alt="Authentic Indian homemade brass thali and biryani spread"
        className="w-full h-full object-cover rounded-full border-2 border-amber-400/40"
      />
    </div>
  );

  return (
    <section
      ref={sectionRef}
      className="relative min-h-[calc(100dvh-4.5rem)] w-full overflow-hidden bg-[#0e0b09] text-[#faf6f0] flex flex-col justify-between"
    >
      {/* Ambient Cinematic Charcoal, Saffron & Golden Studio Lighting Glows */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-24 left-1/2 -translate-x-1/2 h-[540px] w-[780px] rounded-full bg-orange-600/20 blur-[140px]" />
        <div className="absolute bottom-[-120px] right-[-80px] h-[460px] w-[520px] rounded-full bg-amber-500/15 blur-[130px]" />
        <div className="absolute top-1/3 left-[-120px] h-[360px] w-[360px] rounded-full bg-green-600/10 blur-[120px]" />
        <div
          className="absolute inset-0 opacity-[0.04]"
          style={{
            backgroundImage:
              "radial-gradient(circle at 1px 1px, rgba(255,220,175,0.8) 1px, transparent 0)",
            backgroundSize: "32px 32px",
          }}
        />
      </div>

      {/* Main Split Interactive 3D Stage & Oversized Studio Typography */}
      <div className="relative z-10 max-w-7xl w-full mx-auto px-4 sm:px-6 pt-8 pb-6 lg:py-10 flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        {/* Left Editorial Typography */}
        <div className="lg:col-span-6 space-y-6 text-left">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/5 border border-amber-400/25 text-amber-300 text-[11px] font-bold tracking-[0.14em] uppercase backdrop-blur-md">
            <Sparkles className="h-3.5 w-3.5 text-orange-400" />
            <span>
              {lang === "te"
                ? "హైదరాబాద్ ధృవీకరించబడిన ఇంటి వంటశాలలు"
                : "FoodNearMe · Verified Indian Home Kitchens"}
            </span>
          </div>

          <h1 className="text-4xl sm:text-6xl xl:text-[4.4rem] font-extrabold tracking-[-0.03em] leading-[1.03] text-white">
            {lang === "te" ? (
              <>
                ఇంటి వంట.
                <span className="block font-editorial italic font-semibold text-transparent bg-clip-text bg-gradient-to-r from-amber-300 via-orange-400 to-orange-500 mt-2">
                  అద్భుతమైన రుచి.
                </span>
              </>
            ) : (
              <>
                Homemade food.
                <span className="block font-editorial italic font-semibold text-transparent bg-clip-text bg-gradient-to-r from-amber-300 via-orange-400 to-orange-500 mt-1">
                  Extraordinary taste.
                </span>
              </>
            )}
          </h1>

          <p className="text-sm sm:text-base text-zinc-300 max-w-xl leading-relaxed">
            {lang === "te"
              ? "అమ్మ చేతి వంటలాంటి ఆంధ్ర భోజనం, హైదరాబాదీ దమ్ బిర్యానీ మరియు రోజువారీ టిఫిన్లు — మీ పక్కనే ఉన్న ధృవీకరించబడిన హోమ్ చెఫ్‌ల నుండి నేరుగా."
              : "Experience slow-cooked Andhra thalis, saffron Hyderabadi dum biryani, and fresh neighbourhood tiffins — crafted in verified home kitchens and delivered hot through our unified multi-platform network."}
          </p>

          {/* Studio CTAs */}
          <div className="flex flex-wrap items-center gap-3.5 pt-2">
            <a
              href="#marketplace-discovery"
              data-cursor="EXPLORE"
              onClick={() => playSound("click")}
              className="group px-7 py-4 rounded-full bg-gradient-to-r from-orange-600 via-orange-500 to-amber-500 text-white font-extrabold text-sm tracking-wide shadow-2xl shadow-orange-600/35 hover:scale-[1.03] active:scale-[0.98] transition-all flex items-center gap-2.5"
            >
              <span>{lang === "te" ? "వంటకాలు చూడండి" : "Explore Food"}</span>
              <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
            </a>

            <Link
              href="/chef"
              data-cursor="CHEF"
              onClick={() => playSound("click")}
              className="px-7 py-4 rounded-full bg-white/6 hover:bg-white/12 border border-white/18 text-white font-bold text-sm tracking-wide backdrop-blur-md transition-all flex items-center gap-2"
            >
              <ChefHat className="h-4 w-4 text-amber-400" />
              <span>{lang === "te" ? "హోమ్ చెఫ్ అవ్వండి" : "Become a Chef"}</span>
            </Link>
          </div>

          {/* Trust & Live Network Indicators */}
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-3 text-xs text-zinc-400">
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-green-400" /> FSSAI &amp; Admin Verified
            </span>
            <span className="flex items-center gap-1.5">
              <Truck className="h-4 w-4 text-amber-400" /> 6-Provider Smart Dispatch
            </span>
            <span className="text-amber-300/90 font-semibold">Move pointer to tilt platter</span>
          </div>
        </div>

        {/* Right Interactive 3D Indian Platter Stage */}
        <div
          data-cursor="TILT 3D"
          className="lg:col-span-6 relative h-[380px] sm:h-[480px] lg:h-[580px] w-full"
        >
          {canRenderWebGL ? (
            <div className="absolute inset-0 w-full h-full">
              <WebGLErrorBoundary fallback={mobileFallbackVisual}>
                <HeroPlatterCanvas scrollProgressRef={scrollProgressRef} paused={paused} active={isVisible} />
              </WebGLErrorBoundary>
            </div>
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              {mobileFallbackVisual}
            </div>
          )}

          {/* Subtle Floating HUD Spec Tag */}
          <div className="hidden sm:flex absolute bottom-4 right-2 z-20 px-3.5 py-2 rounded-2xl bg-black/55 border border-white/12 backdrop-blur-md text-[11px] items-center gap-2.5 text-zinc-200">
            <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse" />
            <span>Interactive 3D Brass Thali · Live Lighting</span>
          </div>
        </div>
      </div>

      {/* Bottom Bar: Scroll Indicator & WCAG 2.2.2 Motion Pause Control */}
      <div className="relative z-10 max-w-7xl w-full mx-auto px-4 sm:px-6 pb-6 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => {
            setPaused((p) => !p);
            playSound("click");
          }}
          className="px-3.5 py-2 rounded-full bg-white/6 hover:bg-white/12 border border-white/15 text-[11px] font-semibold text-zinc-300 flex items-center gap-1.5 cursor-pointer"
        >
          {paused ? <Play className="h-3.5 w-3.5 text-amber-400" /> : <Pause className="h-3.5 w-3.5 text-amber-400" />}
          <span>{paused ? "Resume 3D Motion" : "Pause 3D Motion"}</span>
        </button>

        <a
          href="#featured-cuisines"
          className="group flex flex-col items-center gap-1.5 text-[10px] font-bold tracking-[0.22em] uppercase text-zinc-400 hover:text-amber-300 transition-colors"
        >
          <span>Scroll to Explore</span>
          <span className="h-8 w-5 rounded-full border border-zinc-600 flex items-start justify-center p-1">
            <ArrowDown className="h-3 w-3 text-amber-400 fnm-scroll-bounce" />
          </span>
        </a>

        <div className="hidden sm:block text-[11px] font-mono text-zinc-500">
          17.4486° N · 78.3908° E
        </div>
      </div>
    </section>
  );
}
