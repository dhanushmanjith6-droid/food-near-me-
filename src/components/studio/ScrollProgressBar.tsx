"use client";

import React, { useEffect, useRef } from "react";

/**
 * Scroll Progress Hairline following Modern Web Guidance:
 * Uses native CSS `animation-timeline: scroll()` where supported,
 * and falls back cleanly to a passive scroll listener on older browsers.
 */
export function ScrollProgressBar() {
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (CSS.supports("animation-timeline", "scroll()")) return;

    const onScroll = () => {
      const scrollable = document.documentElement.scrollHeight - window.innerHeight;
      const ratio = scrollable > 0 ? Math.min(1, Math.max(0, window.scrollY / scrollable)) : 0;
      if (barRef.current) {
        barRef.current.style.transform = `scaleX(${ratio})`;
      }
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <div
      ref={barRef}
      aria-hidden="true"
      className="fnm-scroll-progress fixed top-0 left-0 right-0 h-[3px] z-50 origin-left bg-gradient-to-r from-amber-400 via-orange-500 to-green-500 pointer-events-none"
    />
  );
}
