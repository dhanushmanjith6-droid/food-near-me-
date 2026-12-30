"use client";

import React from "react";
import { usePathname } from "next/navigation";

/**
 * Smooth compositor-only page transition wrapper across App Router navigations.
 */
export function PageTransitionWrapper({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <div key={pathname} className="fnm-page-enter">
      {children}
    </div>
  );
}
