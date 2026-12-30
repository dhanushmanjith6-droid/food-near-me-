"use client";

import React, { useRef, useState } from "react";

interface TiltCardProps {
  children: React.ReactNode;
  className?: string;
  cursorLabel?: string;
  glowColor?: string;
}

/**
 * Interactive depth card with smooth pointer-driven 3D tilt and dynamic lighting sheen.
 * Respects reduced motion and touch pointers automatically.
 */
export function TiltCard({
  children,
  className = "",
  cursorLabel,
  glowColor = "rgba(249, 115, 22, 0.22)",
}: TiltCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<React.CSSProperties>({});
  const [glow, setGlow] = useState<{ x: number; y: number; active: boolean }>({
    x: 50,
    y: 50,
    active: false,
  });

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const rotateY = (px - 0.5) * 9;
    const rotateX = (0.5 - py) * 9;

    setStyle({
      transform: `perspective(900px) rotateX(${rotateX.toFixed(2)}deg) rotateY(${rotateY.toFixed(2)}deg) translateY(-4px)`,
    });
    setGlow({ x: px * 100, y: py * 100, active: true });
  };

  const handlePointerLeave = () => {
    setStyle({
      transform: "perspective(900px) rotateX(0deg) rotateY(0deg) translateY(0px)",
    });
    setGlow((prev) => ({ ...prev, active: false }));
  };

  return (
    <div
      ref={cardRef}
      data-cursor={cursorLabel}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      style={style}
      className={`relative transition-transform duration-300 ease-out will-change-transform ${className}`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-300 z-10"
        style={{
          opacity: glow.active ? 1 : 0,
          background: `radial-gradient(360px circle at ${glow.x}% ${glow.y}%, ${glowColor}, transparent 68%)`,
        }}
      />
      {children}
    </div>
  );
}
