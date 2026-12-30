"use client";

import React, { useEffect, useState } from "react";
import { ShieldCheck, Database, CreditCard, Sparkles, Truck } from "lucide-react";

interface HealthInfo {
  runtime: {
    databaseMode: string;
    paymentMode: string;
    aiMode: string;
    smsMode: string;
  };
  enabledDeliveryProviders: string[];
}

export function SystemStatusBar() {
  const [health, setHealth] = useState<HealthInfo | null>(null);

  useEffect(() => {
    fetch("/api/health", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setHealth(d))
      .catch(() => {});
  }, []);

  if (!health) return null;

  const isLocalDb = health.runtime.databaseMode !== "supabase_postgres";
  const isPayTest = health.runtime.paymentMode !== "razorpay_live";
  const isAiLocal = health.runtime.aiMode !== "gemini_live";

  return (
    <div className="max-w-7xl mx-auto px-4 mt-12">
      <div className="p-4 rounded-2xl fnm-surface-soft border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 font-bold">
          <ShieldCheck className="h-4 w-4 text-green-600 shrink-0" />
          <span>Runtime Telemetry</span>
          <span className="font-normal fnm-text-muted">
            (Configure production keys in <code>.env.local</code> — see <code>DEPLOYMENT.md</code>)
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center gap-1 font-semibold">
            <Database className="h-3.5 w-3.5 text-orange-600" />
            {isLocalDb ? "SQLite Mirror (Test Mode)" : "Supabase PostgreSQL Live"}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center gap-1 font-semibold">
            <CreditCard className="h-3.5 w-3.5 text-green-600" />
            {isPayTest ? "Razorpay Test Mode (HMAC)" : "Razorpay Live"}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center gap-1 font-semibold">
            <Sparkles className="h-3.5 w-3.5 text-amber-600" />
            {isAiLocal ? "AI Local Engine" : "Gemini Live AI"}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center gap-1 font-semibold">
            <Truck className="h-3.5 w-3.5 text-orange-600" />
            {health.enabledDeliveryProviders.length} Delivery Providers Active
          </span>
        </div>
      </div>
    </div>
  );
}
