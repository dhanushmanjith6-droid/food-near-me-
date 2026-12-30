"use client";

import React from "react";
import { Sparkles } from "lucide-react";

interface StudioPageBannerProps {
  eyebrow: string;
  title: string;
  subtitle: string;
  rightSlot?: React.ReactNode;
}

/**
 * Consistent dark-charcoal + warm-saffron editorial header band applied across
 * Subscriptions, Orders, Chef Studio, Delivery Partner, and Admin Control portals.
 */
export function StudioPageBanner({ eyebrow, title, subtitle, rightSlot }: StudioPageBannerProps) {
  return (
    <div className="relative overflow-hidden rounded-[2rem] bg-[#120f0d] text-[#faf6f0] p-6 sm:p-8 border border-white/10 shadow-xl">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute -top-20 -right-12 h-60 w-60 rounded-full bg-orange-600/22 blur-[90px]" />
        <div className="absolute -bottom-20 -left-10 h-52 w-52 rounded-full bg-amber-500/15 blur-[90px]" />
      </div>
      <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div className="space-y-1.5">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.18em] text-amber-400">
            <Sparkles className="h-3.5 w-3.5" /> {eyebrow}
          </span>
          <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white">{title}</h1>
          <p className="text-xs sm:text-sm text-zinc-300 max-w-2xl">{subtitle}</p>
        </div>
        {rightSlot && <div className="shrink-0">{rightSlot}</div>}
      </div>
    </div>
  );
}
