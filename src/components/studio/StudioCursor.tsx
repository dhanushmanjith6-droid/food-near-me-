"use client";

import React, { useEffect, useRef, useState } from "react";

/**
 * Subtle Lusion-inspired desktop cursor aura.
 * Automatically disabled on touch devices (pointer: coarse) and reduced-motion.
 */
export function StudioCursor() {
  const dotRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  const [enabled, setEnabled] = useState(false);
  const [cursorLabel, setCursorLabel] = useState<string>("");
  const [active, setActive] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const finePointer = window.matchMedia("(pointer: fine)").matches;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!finePointer || reducedMotion) return;

    setEnabled(true);

    let mouseX = window.innerWidth / 2;
    let mouseY = window.innerHeight / 2;
    let ringX = mouseX;
    let ringY = mouseY;
    let visible = false;
    let rafId = 0;

    const onMove = (e: PointerEvent) => {
      mouseX = e.clientX;
      mouseY = e.clientY;
      if (!visible) {
        visible = true;
        if (dotRef.current) dotRef.current.style.opacity = "1";
        if (ringRef.current) ringRef.current.style.opacity = "1";
      }
      if (dotRef.current) {
        dotRef.current.style.transform = `translate3d(${mouseX}px, ${mouseY}px, 0) translate(-50%, -50%)`;
      }

      const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(
        "[data-cursor], a, button, [role='button']"
      );
      if (target) {
        setActive(true);
        setCursorLabel(target.dataset.cursor || "");
      } else {
        setActive(false);
        setCursorLabel("");
      }
    };

    const onLeave = () => {
      visible = false;
      if (dotRef.current) dotRef.current.style.opacity = "0";
      if (ringRef.current) ringRef.current.style.opacity = "0";
    };

    const tick = () => {
      ringX += (mouseX - ringX) * 0.16;
      ringY += (mouseY - ringY) * 0.16;
      if (ringRef.current) {
        ringRef.current.style.transform = `translate3d(${ringX}px, ${ringY}px, 0) translate(-50%, -50%)`;
      }
      rafId = requestAnimationFrame(tick);
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  if (!enabled) return null;

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[70] hidden lg:block">
      <div
        ref={dotRef}
        style={{ opacity: 0 }}
        className="fixed top-0 left-0 h-2 w-2 rounded-full bg-orange-500 transition-opacity duration-200 will-change-transform"
      />
      <div
        ref={ringRef}
        style={{ opacity: 0 }}
        className={`fixed top-0 left-0 rounded-full border flex items-center justify-center transition-[width,height,background-color,border-color,opacity] duration-200 will-change-transform ${
          cursorLabel
            ? "h-16 w-16 bg-orange-600/90 border-amber-300 text-white shadow-lg shadow-orange-600/30"
            : active
            ? "h-11 w-11 bg-orange-500/12 border-orange-500/70"
            : "h-8 w-8 border-orange-500/45"
        }`}
      >
        {cursorLabel && (
          <span className="text-[9px] font-extrabold tracking-[0.14em] uppercase">
            {cursorLabel}
          </span>
        )}
      </div>
    </div>
  );
}
