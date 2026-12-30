"use client";

import React, { useEffect, useState } from "react";
import {
  ShieldCheck,
  Truck,
  KeyRound,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Settings,
  Users,
  Ticket,
  LifeBuoy,
  Send,
  AlertTriangle,
  BarChart3,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import type { DeliveryProviderCode } from "@/lib/types";
import { StudioPageBanner } from "@/components/studio/StudioPageBanner";

interface AdminOverview {
  kpis: {
    totalCustomers: number;
    totalChefs: number;
    totalDeliveryPartners: number;
    pendingChefVerifications: number;
    pendingRiderVerifications: number;
    total_orders: number;
    gmv: number;
    commission_revenue: number;
    platform_fee_revenue: number;
    delivery_collected: number;
    pending_refunds: number;
    active_deliveries: number;
    failed_deliveries: number;
    cancelled_deliveries: number;
    total_provider_cost: number;
  };
  settings: {
    commissionPercent: number;
    platformFeeInr: number;
    packagingFeeInr: number;
    gstPercent: number;
    codEnabled: boolean;
    maxDeliveryRadiusKm: number;
  };
  users: Array<{ id: string; full_name: string; email: string; role: string; status: string }>;
  chefs: Array<{
    id: string;
    kitchen_name: string;
    owner_name: string;
    locality: string;
    fssai_license_number: string | null;
    identity_doc_number_masked: string | null;
    verification_status: string;
  }>;
  deliveryPartners: Array<{
    id: string;
    full_name: string;
    vehicle_type: string;
    vehicle_number: string;
    driving_license_masked: string;
    verification_status: string;
    is_online: number;
  }>;
  foodItems: Array<{
    id: string;
    name: string;
    kitchen_name: string;
    price: number;
    is_approved: number;
  }>;
  orders: Array<{
    id: string;
    order_number: string;
    customer_name: string;
    kitchen_name: string;
    status: string;
    total_amount: number;
    commission_amount: number;
    payment_method: string;
    payment_status: string;
    refund_status: string;
    provider_code: string | null;
    delivery_status: string | null;
    external_delivery_id: string | null;
    eta_mins: number | null;
  }>;
  payments: Array<{
    id: string;
    order_number: string;
    customer_name: string;
    provider: string;
    amount: number;
    status: string;
    signature_verified: number;
    mode: string;
  }>;
  tickets: Array<{
    id: string;
    ticket_number: string;
    user_name: string;
    category: string;
    subject: string;
    description: string;
    status: string;
    admin_notes: string | null;
  }>;
  coupons: Array<{
    id: string;
    code: string;
    title: string;
    discount_type: string;
    discount_value: number;
    min_order_amount: number;
    is_active: number;
  }>;
  providers: Array<{
    id: string;
    code: DeliveryProviderCode;
    display_name: string;
    integration_type: string;
    approval_status: string;
    is_enabled: boolean;
    priority: number;
    reliability_score: number;
    base_fee: number;
    per_km_fee: number;
    surge_multiplier: number;
    delivery_commission_percent: number;
    docs_setup_notes: string;
    credentialHint: { environment: string; masked_hint: string } | null;
    performance: {
      total_dispatches: number;
      delivered_count: number;
      failed_count: number;
      cancelled_count: number;
      avg_eta: number;
      total_cost: number;
    };
  }>;
  deliveryOrders: Array<{
    id: string;
    order_id: string;
    order_number: string;
    kitchen_name: string;
    provider_code: DeliveryProviderCode;
    provider_name: string;
    external_delivery_id: string | null;
    status: string;
    dispatch_mode: string;
    attempt_number: number;
    quoted_fee: number;
    provider_cost: number;
    eta_mins: number | null;
    failure_reason: string | null;
  }>;
  webhooks: Array<{
    id: string;
    provider_code: string;
    idempotency_key: string;
    external_delivery_id: string | null;
    event_type: string;
    signature_valid: number;
    processing_status: string;
    received_at: string;
  }>;
  analytics?: {
    checkoutFunnel: {
      totalSessions: number;
      completedSessions: number;
      awaitingPaymentSessions: number;
      failedSessions: number;
      conversionRatePercent: number;
    };
    topChefs: Array<{
      id: string;
      kitchen_name: string;
      locality: string;
      rating_avg: number;
      order_count: number;
      gmv: number;
      commission_generated: number;
    }>;
    topDishes: Array<{
      id: string;
      name: string;
      cuisine: string;
      price: number;
      order_count: number;
      daily_stock: number;
      kitchen_name: string;
    }>;
    pendingCheckoutSessions: Array<{
      id: string;
      provider_order_id: string;
      payment_method: string;
      status: string;
      customer_name: string;
      kitchen_name: string;
      pricing_snapshot: { totalAmount?: number };
      created_at: string;
    }>;
    reconciliationLogs: Array<{
      id: string;
      provider_order_id: string;
      action: string;
      outcome: string;
      created_at: string;
    }>;
  };
}

export default function AdminDashboardPage() {
  const { user, setAuthModalOpen, showToast } = useApp();
  const [data, setData] = useState<AdminOverview | null>(null);
  const [tab, setTab] = useState<"delivery" | "analytics" | "verify" | "orders" | "commission" | "users" | "tickets">("delivery");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Encrypted credential editor state
  const [credProvider, setCredProvider] = useState<DeliveryProviderCode | null>(null);
  const [credEnv, setCredEnv] = useState<"sandbox" | "production">("sandbox");
  const [credApiKey, setCredApiKey] = useState("");
  const [credWebhookSecret, setCredWebhookSecret] = useState("");

  // Settings form
  const [commissionPct, setCommissionPct] = useState("12");
  const [platformFee, setPlatformFee] = useState("6");
  const [packagingFee, setPackagingFee] = useState("15");
  const [gstPct, setGstPct] = useState("5");
  const [codEnabled, setCodEnabled] = useState(true);

  // Coupon form
  const [cpnCode, setCpnCode] = useState("");
  const [cpnTitle, setCpnTitle] = useState("");
  const [cpnType, setCpnType] = useState<"flat" | "percent">("flat");
  const [cpnVal, setCpnVal] = useState("60");

  // Manual dispatch select per order
  const [manualProviderMap, setManualProviderMap] = useState<Record<string, DeliveryProviderCode>>({});

  const loadOverview = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/overview", { cache: "no-store" });
      if (res.ok) {
        const d = (await res.json()) as AdminOverview;
        setData(d);
        setCommissionPct(String(d.settings.commissionPercent));
        setPlatformFee(String(d.settings.platformFeeInr));
        setPackagingFee(String(d.settings.packagingFeeInr));
        setGstPct(String(d.settings.gstPercent));
        setCodEnabled(d.settings.codEnabled);
      } else {
        setData(null);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user?.role === "admin") loadOverview();
    else setLoading(false);
  }, [user]);

  const runAdminAction = async (payload: Record<string, unknown>, okMessage: string) => {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = await res.json();
      if (!res.ok) {
        showToast(d.error || "Admin action failed.", "error");
        return;
      }
      showToast(okMessage, "success");
      await loadOverview();
    } finally {
      setBusy(false);
    }
  };

  if (!user || user.role !== "admin") {
    return (
      <div className="max-w-5xl mx-auto px-4 py-10 space-y-6">
        <StudioPageBanner
          eyebrow="Platform Governance & Multi-Provider Logistics"
          title="Admin & Delivery Control Panel"
          subtitle="Sign in with the Administrator role to manage FSSAI chef & rider verifications, dynamic platform commissions, payment reconciliation, refunds, and all 6 delivery providers."
          rightSlot={
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              data-cursor="ADMIN"
              className="px-6 py-3 rounded-full bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-zinc-950 font-extrabold text-sm cursor-pointer shadow-lg shadow-orange-600/25 transition-transform active:scale-95"
            >
              Sign In as Administrator
            </button>
          }
        />
      </div>
    );
  }

  if (loading || !data) {
    return <div className="max-w-7xl mx-auto px-4 py-12 text-sm fnm-text-muted">Loading admin telemetry...</div>;
  }

  const { kpis } = data;

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 space-y-8">
      <StudioPageBanner
        eyebrow="Platform Governance · 6 Delivery Providers"
        title="FoodNearMe Admin & Delivery Control Center"
        subtitle="Unified governance for customers, FSSAI home chefs, delivery partners, dynamic commissions, payment reconciliation, refunds, and multi-provider logistics."
        rightSlot={
          <button
            type="button"
            onClick={loadOverview}
            className="px-4 py-2.5 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh Telemetry
          </button>
        }
      />

      {/* Executive KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
        <div className="p-4 rounded-2xl fnm-surface">
          <div className="text-[11px] fnm-text-muted">Customers / Chefs</div>
          <div className="text-xl font-extrabold mt-1">{kpis.totalCustomers} / {kpis.totalChefs}</div>
        </div>
        <div className="p-4 rounded-2xl fnm-surface">
          <div className="text-[11px] fnm-text-muted">Pending KYC</div>
          <div className="text-xl font-extrabold text-amber-600 mt-1">
            {kpis.pendingChefVerifications + kpis.pendingRiderVerifications}
          </div>
        </div>
        <div className="p-4 rounded-2xl fnm-surface">
          <div className="text-[11px] fnm-text-muted">Gross GMV</div>
          <div className="text-xl font-extrabold mt-1">₹{Number(kpis.gmv || 0).toFixed(0)}</div>
        </div>
        <div className="p-4 rounded-2xl fnm-surface">
          <div className="text-[11px] fnm-text-muted">Platform Revenue</div>
          <div className="text-xl font-extrabold text-green-600 mt-1">
            ₹{(Number(kpis.commission_revenue || 0) + Number(kpis.platform_fee_revenue || 0)).toFixed(0)}
          </div>
        </div>
        <div className="p-4 rounded-2xl fnm-surface">
          <div className="text-[11px] fnm-text-muted">Active Deliveries</div>
          <div className="text-xl font-extrabold text-orange-600 mt-1">{kpis.active_deliveries || 0}</div>
        </div>
        <div className="p-4 rounded-2xl fnm-surface">
          <div className="text-[11px] fnm-text-muted">Failed / Cancelled</div>
          <div className="text-xl font-extrabold text-red-600 mt-1">
            {(kpis.failed_deliveries || 0)} / {(kpis.cancelled_deliveries || 0)}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {(
          [
            ["delivery", "Multi-Platform Delivery Hub", Truck],
            ["analytics", "Analytics & Reconciliation", BarChart3],
            ["verify", `Verifications (${kpis.pendingChefVerifications + kpis.pendingRiderVerifications})`, ShieldCheck],
            ["orders", `Orders & Refunds (${data.orders.length})`, RefreshCw],
            ["commission", "Commission & Coupons", Settings],
            ["users", "Users & Listings", Users],
            ["tickets", `Support (${data.tickets.length})`, LifeBuoy],
          ] as const
        ).map(([k, label, Icon]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
              tab === k ? "bg-orange-600 text-white" : "fnm-surface fnm-text-secondary"
            }`}
          >
            <Icon className="h-3.5 w-3.5" /> {label}
          </button>
        ))}
      </div>

      {/* TAB 1: MULTI-PLATFORM DELIVERY HUB */}
      {tab === "delivery" && (
        <div className="space-y-8">
          {/* Provider Configuration Grid */}
          <section className="space-y-4">
            <h2 className="text-lg font-extrabold">Delivery Providers — Priority, Pricing &amp; Encrypted Credentials</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {data.providers.map((p) => (
                <div key={p.id} className="p-5 rounded-3xl fnm-surface space-y-3 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-extrabold text-sm">{p.display_name}</h3>
                      <span
                        className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                          p.approval_status === "live"
                            ? "bg-green-600/15 text-green-700 dark:text-green-400"
                            : p.approval_status === "sandbox"
                            ? "bg-amber-500/15 text-amber-700"
                            : "bg-zinc-600/20 fnm-text-muted"
                        }`}
                      >
                        {p.approval_status.replace(/_/g, " ")}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAdminAction(
                          { action: "update_provider", providerId: p.id, isEnabled: !p.is_enabled },
                          `${p.display_name} ${!p.is_enabled ? "enabled" : "disabled"}.`
                        )
                      }
                      className={`px-3 py-1 rounded-xl text-[11px] font-extrabold cursor-pointer ${
                        p.is_enabled ? "bg-green-600 text-white" : "bg-zinc-600 text-white"
                      }`}
                    >
                      {p.is_enabled ? "Enabled" : "Disabled"}
                    </button>
                  </div>

                  <p className="text-[11px] fnm-text-muted">{p.docs_setup_notes}</p>

                  {/* Editable Priority & Pricing */}
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-[10px] fnm-text-muted block">Priority (1=top)</label>
                      <input
                        type="number"
                        defaultValue={p.priority}
                        onBlur={(e) =>
                          runAdminAction(
                            { action: "update_provider", providerId: p.id, priority: Number(e.target.value) },
                            `Updated ${p.display_name} priority.`
                          )
                        }
                        className="fnm-input text-xs py-1"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] fnm-text-muted block">Base ₹</label>
                      <input
                        type="number"
                        defaultValue={p.base_fee}
                        onBlur={(e) =>
                          runAdminAction(
                            { action: "update_provider", providerId: p.id, baseFee: Number(e.target.value) },
                            `Updated ${p.display_name} base fee.`
                          )
                        }
                        className="fnm-input text-xs py-1"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] fnm-text-muted block">Per km ₹</label>
                      <input
                        type="number"
                        defaultValue={p.per_km_fee}
                        onBlur={(e) =>
                          runAdminAction(
                            { action: "update_provider", providerId: p.id, perKmFee: Number(e.target.value) },
                            `Updated ${p.display_name} per-km rate.`
                          )
                        }
                        className="fnm-input text-xs py-1"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 text-center p-2 rounded-xl bg-[var(--bg-surface-soft)] text-[11px]">
                    <div><span className="fnm-text-muted block">Dispatches</span><strong>{p.performance.total_dispatches}</strong></div>
                    <div><span className="fnm-text-muted block">Failed</span><strong className="text-red-600">{p.performance.failed_count}</strong></div>
                    <div><span className="fnm-text-muted block">Reliability</span><strong className="text-green-600">{p.reliability_score}%</strong></div>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[11px] fnm-text-muted">
                      {p.credentialHint ? `Vault: ${p.credentialHint.masked_hint}` : "No encrypted API key stored"}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setCredProvider(p.code);
                        setCredApiKey("");
                        setCredWebhookSecret("");
                      }}
                      className="text-orange-600 font-bold flex items-center gap-1 hover:underline cursor-pointer"
                    >
                      <KeyRound className="h-3.5 w-3.5" /> Configure Keys
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {credProvider && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await runAdminAction(
                    {
                      action: "save_provider_credentials",
                      providerCode: credProvider,
                      environment: credEnv,
                      apiKey: credApiKey,
                      webhookSecret: credWebhookSecret || undefined,
                    },
                    `Encrypted credentials saved in AES-256-GCM vault for ${credProvider}.`
                  );
                  setCredProvider(null);
                }}
                className="p-5 rounded-3xl fnm-surface-soft border-2 border-orange-500/40 space-y-3 max-w-2xl"
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-extrabold text-sm flex items-center gap-1.5">
                    <KeyRound className="h-4 w-4 text-orange-600" /> Encrypt &amp; Store Credentials for {credProvider}
                  </h3>
                  <button type="button" onClick={() => setCredProvider(null)} className="text-xs font-bold fnm-text-muted cursor-pointer">
                    Cancel
                  </button>
                </div>
                <p className="text-[11px] fnm-text-muted">
                  Encrypted server-side with AES-256-GCM. Keys are never returned to the browser.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select value={credEnv} onChange={(e) => setCredEnv(e.target.value as typeof credEnv)} className="fnm-input text-xs">
                    <option value="sandbox">Sandbox</option>
                    <option value="production">Production (Live)</option>
                  </select>
                  <input required type="password" value={credApiKey} onChange={(e) => setCredApiKey(e.target.value)} placeholder="API Token / Partner Key" className="fnm-input text-xs" />
                  <input type="password" value={credWebhookSecret} onChange={(e) => setCredWebhookSecret(e.target.value)} placeholder="HMAC Webhook Secret" className="fnm-input text-xs" />
                </div>
                <button type="submit" disabled={busy} className="px-5 py-2 rounded-xl bg-orange-600 text-white text-xs font-bold cursor-pointer">
                  Encrypt &amp; Save to Vault
                </button>
              </form>
            )}
          </section>

          {/* Active, Failed & Cancelled Deliveries Table (Modern Web Guidance Responsive Table) */}
          <section className="space-y-3">
            <h2 id="deliveries-table-caption" className="text-lg font-extrabold">
              Unified Delivery Operations — Manual Assign, Retry &amp; Switch to Own Fleet
            </h2>
            <div tabIndex={0} role="region" aria-labelledby="deliveries-table-caption" className="fnm-table-wrapper">
              <table className="fnm-table">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Provider &amp; Ref</th>
                    <th>Status</th>
                    <th>Charges / Cost</th>
                    <th>ETA</th>
                    <th>Controls (Zero Double-Charge)</th>
                  </tr>
                </thead>
                <tbody>
                  {data.deliveryOrders.map((d) => (
                    <tr key={d.id}>
                      <td data-label="Order">
                        <div className="font-bold">{d.order_number}</div>
                        <div className="text-[11px] fnm-text-muted">{d.kitchen_name}</div>
                      </td>
                      <td data-label="Provider">
                        <div className="font-semibold">{d.provider_name}</div>
                        <div className="text-[11px] fnm-text-muted">#{d.attempt_number} · {d.external_delivery_id || "—"}</div>
                      </td>
                      <td data-label="Status">
                        <span className="px-2 py-0.5 rounded-full bg-orange-600/15 text-orange-600 text-[11px] font-bold uppercase">
                          {d.status}
                        </span>
                        {d.failure_reason && (
                          <div className="text-[10px] text-red-600 mt-0.5 max-w-[180px] truncate">{d.failure_reason}</div>
                        )}
                      </td>
                      <td data-label="Charges">₹{d.quoted_fee} / Cost ₹{d.provider_cost}</td>
                      <td data-label="ETA">{d.eta_mins != null ? `${d.eta_mins}m` : "—"}</td>
                      <td data-label="Controls">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <select
                            aria-label={`Select provider for ${d.order_number}`}
                            value={manualProviderMap[d.order_id] || "shadowfax"}
                            onChange={(e) =>
                              setManualProviderMap((prev) => ({
                                ...prev,
                                [d.order_id]: e.target.value as DeliveryProviderCode,
                              }))
                            }
                            className="px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px]"
                          >
                            {data.providers.map((pr) => (
                              <option key={pr.code} value={pr.code}>{pr.code}</option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAdminAction(
                                {
                                  action: "manual_dispatch_delivery",
                                  orderId: d.order_id,
                                  providerCode: manualProviderMap[d.order_id] || "shadowfax",
                                },
                                `Re-dispatched ${d.order_number} (customer not charged twice).`
                              )
                            }
                            className="px-2.5 py-1 rounded-lg bg-orange-600 text-white text-[11px] font-bold cursor-pointer"
                          >
                            Assign
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              runAdminAction(
                                { action: "switch_to_own_fleet", orderId: d.order_id },
                                `Switched ${d.order_number} to FoodNearMe Own Fleet.`
                              )
                            }
                            className="px-2.5 py-1 rounded-lg bg-green-600 text-white text-[11px] font-bold cursor-pointer"
                          >
                            Own Fleet
                          </button>
                          {d.external_delivery_id && d.status !== "delivered" && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                runAdminAction(
                                  {
                                    action: "simulate_webhook",
                                    providerCode: d.provider_code,
                                    externalDeliveryId: d.external_delivery_id,
                                    eventType: "in_transit",
                                  },
                                  `Signed webhook processed for ${d.external_delivery_id}!`
                                )
                              }
                              className="px-2 py-1 rounded-lg border border-[var(--border-subtle)] text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                              title="Simulate signed in_transit webhook"
                            >
                              <Send className="h-3 w-3" /> Test Webhook
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Recent Webhook Ingestion Log */}
          <section className="space-y-3">
            <h2 className="text-base font-extrabold">Webhook Security &amp; Idempotency Log ({data.webhooks.length})</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              {data.webhooks.length === 0 ? (
                <p className="fnm-text-muted">No webhooks received yet — click &ldquo;Test Webhook&rdquo; above to exercise HMAC verification &amp; idempotency.</p>
              ) : (
                data.webhooks.map((w) => (
                  <div key={w.id} className="p-3.5 rounded-2xl fnm-surface space-y-1">
                    <div className="flex justify-between font-bold">
                      <span>{w.provider_code} · {w.event_type}</span>
                      <span className={w.signature_valid ? "text-green-600" : "text-red-600"}>
                        {w.processing_status}
                      </span>
                    </div>
                    <div className="text-[11px] fnm-text-muted truncate">Key: {w.idempotency_key}</div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 1.5: PHASE 5 ANALYTICS & PHASE 2 PAYMENT RECONCILIATION */}
      {tab === "analytics" && data.analytics && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 rounded-2xl fnm-surface">
              <div className="text-xs fnm-text-muted">Checkout Conversion</div>
              <div className="text-2xl font-extrabold text-green-600 mt-1">
                {data.analytics.checkoutFunnel.conversionRatePercent}%
              </div>
              <div className="text-[11px] fnm-text-muted">
                {data.analytics.checkoutFunnel.completedSessions} / {data.analytics.checkoutFunnel.totalSessions} sessions converted
              </div>
            </div>
            <div className="p-4 rounded-2xl fnm-surface">
              <div className="text-xs fnm-text-muted">Awaiting Payment</div>
              <div className="text-2xl font-extrabold text-amber-600 mt-1">
                {data.analytics.checkoutFunnel.awaitingPaymentSessions}
              </div>
              <div className="text-[11px] fnm-text-muted">No unpaid orders created</div>
            </div>
            <div className="p-4 rounded-2xl fnm-surface">
              <div className="text-xs fnm-text-muted">Failed / Abandoned</div>
              <div className="text-2xl font-extrabold text-red-600 mt-1">
                {data.analytics.checkoutFunnel.failedSessions}
              </div>
              <div className="text-[11px] fnm-text-muted">Carts safely preserved</div>
            </div>
            <div className="p-4 rounded-2xl fnm-surface">
              <div className="text-xs fnm-text-muted">Reconciliation Runs</div>
              <div className="text-2xl font-extrabold text-orange-600 mt-1">
                {data.analytics.reconciliationLogs.length}
              </div>
              <div className="text-[11px] fnm-text-muted">Webhook + Admin audits</div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Top Home Chefs GMV & Commission Chart */}
            <div className="p-6 rounded-3xl fnm-surface space-y-4">
              <h2 className="text-base font-extrabold">Revenue &amp; Commission by Home Kitchen</h2>
              <div className="space-y-3">
                {data.analytics.topChefs.map((chef) => {
                  const maxGmv = Math.max(...data.analytics!.topChefs.map((c) => Number(c.gmv || 0)), 1);
                  const pct = Math.max(8, Math.round((Number(chef.gmv || 0) / maxGmv) * 100));
                  return (
                    <div key={chef.id} className="space-y-1 text-xs">
                      <div className="flex justify-between font-bold">
                        <span>{chef.kitchen_name} ({chef.order_count} orders)</span>
                        <span>₹{Number(chef.gmv).toFixed(0)} · Comm ₹{Number(chef.commission_generated).toFixed(0)}</span>
                      </div>
                      <div className="h-2.5 rounded-full bg-[var(--bg-surface-soft)] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-orange-600 to-amber-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Top Homemade Dishes Leaderboard */}
            <div className="p-6 rounded-3xl fnm-surface space-y-4">
              <h2 className="text-base font-extrabold">Top Ordered Homemade Dishes</h2>
              <div className="space-y-2.5 text-xs">
                {data.analytics.topDishes.map((d, idx) => (
                  <div key={d.id} className="p-3 rounded-xl bg-[var(--bg-surface-soft)] flex items-center justify-between">
                    <div>
                      <div className="font-bold">#{idx + 1} · {d.name}</div>
                      <div className="text-[11px] fnm-text-muted">{d.kitchen_name} · ₹{d.price} · Stock left: {d.daily_stock}</div>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-green-600/15 text-green-700 dark:text-green-400 font-extrabold">
                      {d.order_count} orders
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Pending Pre-Payment Sessions & Reconciliation Console */}
          <div className="p-6 rounded-3xl fnm-surface space-y-3">
            <h2 className="text-base font-extrabold">Pending Pre-Payment Sessions &amp; Payment Reconciliation</h2>
            {data.analytics.pendingCheckoutSessions.length === 0 ? (
              <p className="text-xs fnm-text-muted">All checkout sessions are reconciled — zero orphaned payments.</p>
            ) : (
              <div className="space-y-2 text-xs">
                {data.analytics.pendingCheckoutSessions.map((sess) => (
                  <div key={sess.id} className="p-3.5 rounded-2xl bg-[var(--bg-surface-soft)] flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="font-bold">
                        {sess.provider_order_id} · {sess.customer_name} → {sess.kitchen_name}
                      </div>
                      <div className="fnm-text-muted">
                        Status: <strong className="uppercase">{sess.status}</strong> · Amount: ₹{sess.pricing_snapshot?.totalAmount ?? 0}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        const res = await fetch("/api/payments/reconcile", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ checkoutSessionId: sess.id }),
                        });
                        const d = await res.json();
                        showToast(d.message || "Reconciliation complete.", "info");
                        await loadOverview();
                      }}
                      className="px-3.5 py-1.5 rounded-xl bg-orange-600 text-white font-bold cursor-pointer"
                    >
                      Reconcile Gateway
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: VERIFICATIONS (CHEFS & DELIVERY PARTNERS) */}
      {tab === "verify" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-3">
            <h2 className="text-lg font-extrabold">Home Chef Applications &amp; FSSAI Verification</h2>
            {data.chefs.map((c) => (
              <div key={c.id} className="p-4 rounded-2xl fnm-surface flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-extrabold text-sm">{c.kitchen_name}</div>
                  <div className="fnm-text-muted">Owner: {c.owner_name} · {c.locality}</div>
                  <div className="fnm-text-muted">FSSAI: {c.fssai_license_number || "Missing"} · ID: {c.identity_doc_number_masked}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className={`px-2 py-0.5 rounded-full font-bold uppercase text-[10px] ${
                    c.verification_status === "verified" ? "bg-green-600/15 text-green-700" : "bg-amber-500/15 text-amber-700"
                  }`}>
                    {c.verification_status}
                  </span>
                  {c.verification_status !== "verified" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAdminAction(
                          { action: "verify_chef", chefId: c.id, decision: "verified" },
                          `${c.kitchen_name} verified and now live on marketplace!`
                        )
                      }
                      className="px-3 py-1.5 rounded-xl bg-green-600 text-white font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                    </button>
                  )}
                  {c.verification_status !== "rejected" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAdminAction(
                          { action: "verify_chef", chefId: c.id, decision: "rejected" },
                          `${c.kitchen_name} marked rejected.`
                        )
                      }
                      className="px-3 py-1.5 rounded-xl border border-red-500/40 text-red-600 font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <XCircle className="h-3.5 w-3.5" /> Reject
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-3">
            <h2 className="text-lg font-extrabold">Delivery Partner KYC Verification</h2>
            {data.deliveryPartners.map((dp) => (
              <div key={dp.id} className="p-4 rounded-2xl fnm-surface flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-extrabold text-sm">{dp.full_name}</div>
                  <div className="fnm-text-muted">{dp.vehicle_type.toUpperCase()} ({dp.vehicle_number}) · DL: {dp.driving_license_masked}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className={`px-2 py-0.5 rounded-full font-bold uppercase text-[10px] ${
                    dp.verification_status === "verified" ? "bg-green-600/15 text-green-700" : "bg-amber-500/15 text-amber-700"
                  }`}>
                    {dp.verification_status}
                  </span>
                  {dp.verification_status !== "verified" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAdminAction(
                          { action: "verify_rider", partnerId: dp.id, decision: "verified" },
                          `${dp.full_name} approved as FoodNearMe Delivery Partner!`
                        )
                      }
                      className="px-3 py-1.5 rounded-xl bg-green-600 text-white font-bold cursor-pointer"
                    >
                      Verify Rider
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: ORDERS, TRANSACTIONS & REFUNDS */}
      {tab === "orders" && (
        <div className="space-y-6">
          <div tabIndex={0} role="region" aria-label="All orders and refunds" className="fnm-table-wrapper">
            <table className="fnm-table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Customer / Chef</th>
                  <th>Status</th>
                  <th>Total / Comm.</th>
                  <th>Payment / Refund</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {data.orders.map((o) => (
                  <tr key={o.id}>
                    <td data-label="Order" className="font-bold">{o.order_number}</td>
                    <td data-label="Parties">{o.customer_name} ← {o.kitchen_name}</td>
                    <td data-label="Status"><span className="uppercase font-bold text-orange-600 text-[11px]">{o.status}</span></td>
                    <td data-label="Amounts">₹{o.total_amount.toFixed(2)} (Comm ₹{o.commission_amount.toFixed(2)})</td>
                    <td data-label="Payment">{o.payment_method} · {o.payment_status} {o.refund_status !== "none" ? `(Refund: ${o.refund_status})` : ""}</td>
                    <td data-label="Action">
                      {o.refund_status === "requested" && (
                        <button
                          type="button"
                          onClick={() =>
                            runAdminAction(
                              { action: "process_refund", orderId: o.id, decision: "processed" },
                              `Refund processed for ${o.order_number}.`
                            )
                          }
                          className="px-3 py-1 rounded-lg bg-green-600 text-white text-[11px] font-bold cursor-pointer"
                        >
                          Approve Refund
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: DYNAMIC COMMISSION & COUPONS */}
      {tab === "commission" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runAdminAction(
                {
                  action: "update_platform_settings",
                  settings: {
                    commission_percent: Number(commissionPct),
                    platform_fee_inr: Number(platformFee),
                    packaging_fee_inr: Number(packagingFee),
                    gst_percent: Number(gstPct),
                    cod_enabled: codEnabled,
                  },
                },
                "Dynamic platform commission & fee settings updated live!"
              );
            }}
            className="p-6 rounded-3xl fnm-surface space-y-4"
          >
            <h2 className="text-lg font-extrabold flex items-center gap-2">
              <Settings className="h-5 w-5 text-orange-600" /> Configurable Platform Commission &amp; Fees
            </h2>
            <p className="text-xs fnm-text-muted">
              Zero hardcoded business values — every checkout calculates transparent pricing from these live database settings.
            </p>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-bold block mb-1">Platform Commission (%)</label>
                <input type="number" step="0.5" min={0} max={40} value={commissionPct} onChange={(e) => setCommissionPct(e.target.value)} className="fnm-input" />
              </div>
              <div>
                <label className="font-bold block mb-1">Platform Fee (₹)</label>
                <input type="number" min={0} value={platformFee} onChange={(e) => setPlatformFee(e.target.value)} className="fnm-input" />
              </div>
              <div>
                <label className="font-bold block mb-1">Kitchen Packaging Fee (₹)</label>
                <input type="number" min={0} value={packagingFee} onChange={(e) => setPackagingFee(e.target.value)} className="fnm-input" />
              </div>
              <div>
                <label className="font-bold block mb-1">GST Tax (%)</label>
                <input type="number" step="0.5" min={0} max={28} value={gstPct} onChange={(e) => setGstPct(e.target.value)} className="fnm-input" />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-bold">
              <input type="checkbox" checked={codEnabled} onChange={(e) => setCodEnabled(e.target.checked)} className="accent-green-600" />
              Allow Cash on Delivery (COD)
            </label>
            <button type="submit" disabled={busy} className="px-6 py-2.5 rounded-xl bg-orange-600 text-white text-xs font-extrabold cursor-pointer">
              Save Commission Settings
            </button>
          </form>

          <div className="p-6 rounded-3xl fnm-surface space-y-4">
            <h2 className="text-lg font-extrabold flex items-center gap-2">
              <Ticket className="h-5 w-5 text-green-600" /> Promotions &amp; Coupons
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAdminAction(
                  { action: "create_coupon", code: cpnCode, title: cpnTitle, discountType: cpnType, discountValue: Number(cpnVal) },
                  `Coupon ${cpnCode.toUpperCase()} created!`
                );
                setCpnCode("");
                setCpnTitle("");
              }}
              className="grid grid-cols-2 gap-2"
            >
              <input required value={cpnCode} onChange={(e) => setCpnCode(e.target.value.toUpperCase())} placeholder="CODE (e.g. UGADI25)" className="fnm-input text-xs uppercase" />
              <input required value={cpnTitle} onChange={(e) => setCpnTitle(e.target.value)} placeholder="Title" className="fnm-input text-xs" />
              <select value={cpnType} onChange={(e) => setCpnType(e.target.value as typeof cpnType)} className="fnm-input text-xs">
                <option value="flat">Flat ₹ Off</option>
                <option value="percent">% Off</option>
              </select>
              <input type="number" required value={cpnVal} onChange={(e) => setCpnVal(e.target.value)} placeholder="Value" className="fnm-input text-xs" />
              <button type="submit" className="col-span-2 py-2 rounded-xl bg-green-600 text-white text-xs font-bold cursor-pointer">
                Create Promo Coupon
              </button>
            </form>

            <div className="space-y-2 text-xs">
              {data.coupons.map((c) => (
                <div key={c.id} className="p-3 rounded-xl bg-[var(--bg-surface-soft)] flex items-center justify-between">
                  <div>
                    <span className="font-extrabold text-orange-600">{c.code}</span> · {c.title}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      runAdminAction({ action: "toggle_coupon", couponId: c.id, isActive: !c.is_active }, `Updated ${c.code}.`)
                    }
                    className={`px-2.5 py-1 rounded-lg font-bold text-[11px] cursor-pointer ${
                      c.is_active ? "bg-green-600/15 text-green-700" : "bg-zinc-600/20"
                    }`}
                  >
                    {c.is_active ? "Active" : "Paused"}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: USERS & FOOD LISTINGS */}
      {tab === "users" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-3">
            <h2 className="text-lg font-extrabold flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-600" /> User Governance &amp; Account Suspension
            </h2>
            {data.users.map((u) => (
              <div key={u.id} className="p-3.5 rounded-2xl fnm-surface flex items-center justify-between text-xs">
                <div>
                  <div className="font-bold">{u.full_name} <span className="uppercase text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-surface-soft)]">{u.role}</span></div>
                  <div className="fnm-text-muted">{u.email}</div>
                </div>
                {u.role !== "admin" && (
                  <button
                    type="button"
                    onClick={() =>
                      runAdminAction(
                        { action: "toggle_user_status", userId: u.id, status: u.status === "suspended" ? "active" : "suspended" },
                        `Account status updated for ${u.full_name}.`
                      )
                    }
                    className={`px-3 py-1 rounded-xl font-bold cursor-pointer ${
                      u.status === "suspended" ? "bg-green-600 text-white" : "border border-red-500/40 text-red-600"
                    }`}
                  >
                    {u.status === "suspended" ? "Restore" : "Suspend"}
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="space-y-3">
            <h2 className="text-lg font-extrabold">Food Listing Moderation</h2>
            {data.foodItems.map((fi) => (
              <div key={fi.id} className="p-3.5 rounded-2xl fnm-surface flex items-center justify-between text-xs">
                <div>
                  <div className="font-bold">{fi.name} (₹{fi.price})</div>
                  <div className="fnm-text-muted">{fi.kitchen_name}</div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    runAdminAction(
                      { action: "toggle_dish_approval", dishId: fi.id, isApproved: !fi.is_approved },
                      `Listing visibility updated for ${fi.name}.`
                    )
                  }
                  className={`px-3 py-1 rounded-xl font-bold cursor-pointer ${
                    fi.is_approved ? "bg-green-600/15 text-green-700" : "bg-red-600/15 text-red-600"
                  }`}
                >
                  {fi.is_approved ? "Approved" : "Hidden"}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 6: SUPPORT TICKETS */}
      {tab === "tickets" && (
        <div className="space-y-3">
          {data.tickets.map((tk) => (
            <div key={tk.id} className="p-5 rounded-3xl fnm-surface flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
              <div className="space-y-1">
                <div className="font-extrabold text-sm">{tk.ticket_number} · {tk.subject}</div>
                <div className="fnm-text-muted">Filed by {tk.user_name} ({tk.category})</div>
                <p className="fnm-text-secondary">{tk.description}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="px-2.5 py-1 rounded-full bg-orange-600/15 text-orange-600 uppercase font-bold">{tk.status}</span>
                {tk.status !== "resolved" && (
                  <button
                    type="button"
                    onClick={() =>
                      runAdminAction(
                        { action: "resolve_ticket", ticketId: tk.id, status: "resolved", adminNotes: "Resolved and communicated to customer." },
                        `Ticket ${tk.ticket_number} resolved.`
                      )
                    }
                    className="px-3.5 py-2 rounded-xl bg-green-600 text-white font-bold cursor-pointer"
                  >
                    Mark Resolved
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
