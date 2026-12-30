"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  MapPin,
  Navigation,
  Phone,
  RefreshCw,
  ShieldCheck,
  Truck,
  ChefHat,
  UserCheck,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { StudioPageBanner } from "@/components/studio/StudioPageBanner";

const MILESTONES = [
  { key: "placed", label: "Order Placed" },
  { key: "chef_accepted", label: "Order Accepted" },
  { key: "preparing", label: "Food Preparation Started" },
  { key: "ready_for_pickup", label: "Ready for Pickup" },
  { key: "rider_assigned", label: "Delivery Partner Assigned" },
  { key: "reached_pickup", label: "Rider Reached Pickup" },
  { key: "picked_up", label: "Food Picked Up" },
  { key: "out_for_delivery", label: "Rider On The Way" },
  { key: "delivered", label: "Delivered Successfully" },
];

interface OrderTrackingResponse {
  order: {
    id: string;
    order_number: string;
    status: string;
    kitchen_name: string;
    chef_locality: string;
    chef_lat: number;
    chef_lng: number;
    food_subtotal: number;
    packaging_fee: number;
    delivery_fee: number;
    platform_fee: number;
    tax_amount: number;
    discount_amount: number;
    total_amount: number;
    payment_method: string;
    payment_status: string;
    created_at: string;
    delivery_address_snapshot: {
      label: string;
      recipientName: string;
      recipientPhone: string;
      line1: string;
      locality: string;
      pincode: string;
      latitude: number;
      longitude: number;
    };
  };
  items: Array<{ id: string; item_name: string; unit_price: number; quantity: number; line_total: number }>;
  payment: {
    provider: string;
    provider_order_id: string;
    provider_payment_id: string | null;
    signature_verified: number;
    status: string;
    mode: string;
  } | null;
  activeDelivery: {
    id: string;
    provider_code: string;
    provider_name: string;
    external_delivery_id: string | null;
    status: string;
    dispatch_mode: string;
    attempt_number: number;
    rider_name: string | null;
    rider_phone_masked: string | null;
    rider_vehicle: string | null;
    rider_lat: number | null;
    rider_lng: number | null;
    eta_mins: number | null;
    supports_live_tracking: number;
  } | null;
  deliveryAttempts: Array<{
    id: string;
    provider_name: string;
    status: string;
    dispatch_mode: string;
    attempt_number: number;
    failure_reason: string | null;
    created_at: string;
  }>;
  deliveryEvents: Array<{
    id: string;
    provider_code: string;
    event_type: string;
    status: string;
    actor: string;
    message: string;
    created_at: string;
  }>;
  navigationUrl: string;
}

export default function LiveOrderTrackingPage() {
  const params = useParams<{ id: string }>();
  const { user, setAuthModalOpen } = useApp();
  const [data, setData] = useState<OrderTrackingResponse | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [liveConnected, setLiveConnected] = useState(false);

  const loadTracking = async () => {
    try {
      const res = await fetch(`/api/orders/${params.id}`, { cache: "no-store" });
      if (!res.ok) {
        const d = await res.json();
        setError(d.error || "Unable to load order.");
        return;
      }
      setData(await res.json());
      setError("");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    loadTracking();

    // PHASE 4 — Real-Time Server-Sent Events (SSE) Live Order & Rider Stream
    const es = new EventSource(`/api/orders/${params.id}/stream`);
    es.onopen = () => setLiveConnected(true);
    es.onerror = () => setLiveConnected(false);
    es.addEventListener("tracking", (ev) => {
      try {
        const update = JSON.parse((ev as MessageEvent).data) as {
          orderStatus?: string;
          paymentStatus?: string;
          activeDelivery?: OrderTrackingResponse["activeDelivery"];
          deliveryEvents?: OrderTrackingResponse["deliveryEvents"];
        };
        setData((prev) =>
          prev
            ? {
                ...prev,
                order: {
                  ...prev.order,
                  status: update.orderStatus || prev.order.status,
                  payment_status: update.paymentStatus || prev.order.payment_status,
                },
                activeDelivery: update.activeDelivery ?? prev.activeDelivery,
                deliveryEvents: update.deliveryEvents ?? prev.deliveryEvents,
              }
            : prev
        );
      } catch {
        // ignore malformed stream chunks
      }
    });

    return () => {
      es.close();
      setLiveConnected(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, params.id]);

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="text-2xl font-extrabold">Sign in to Track Your Order</h1>
        <button type="button" onClick={() => setAuthModalOpen(true)} className="px-5 py-2.5 rounded-xl bg-orange-600 text-white text-sm font-bold cursor-pointer">
          Sign In
        </button>
      </div>
    );
  }

  if (loading) {
    return <div className="max-w-6xl mx-auto px-4 py-12 text-sm fnm-text-muted">Loading live delivery telemetry...</div>;
  }

  if (error || !data) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-3">
        <p className="text-red-600 font-bold">{error || "Order not found."}</p>
        <Link href="/orders" className="text-sm text-orange-600 font-bold hover:underline">← Back to Orders</Link>
      </div>
    );
  }

  const { order, activeDelivery, deliveryEvents, deliveryAttempts, items, payment, navigationUrl } = data;
  const activeIndex = MILESTONES.findIndex((m) => m.key === order.status);

  // Normalize map pin coordinates inside a visual SVG route canvas
  const pickup = { lat: order.chef_lat, lng: order.chef_lng };
  const drop = {
    lat: order.delivery_address_snapshot.latitude,
    lng: order.delivery_address_snapshot.longitude,
  };
  const rider =
    activeDelivery?.rider_lat != null && activeDelivery?.rider_lng != null
      ? { lat: activeDelivery.rider_lat, lng: activeDelivery.rider_lng }
      : pickup;

  const progressRatio =
    order.status === "delivered"
      ? 1
      : order.status === "out_for_delivery"
      ? 0.68
      : order.status === "picked_up"
      ? 0.42
      : order.status === "reached_pickup"
      ? 0.22
      : order.status === "rider_assigned"
      ? 0.12
      : 0.05;

  const riderSvgX = 70 + progressRatio * 340;
  const riderSvgY = 145 - Math.sin(progressRatio * Math.PI) * 55;

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 space-y-8">
      <div>
        <Link href="/orders" className="inline-flex items-center gap-1.5 text-xs font-extrabold text-orange-600 hover:underline mb-3">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to My Orders
        </Link>
        <StudioPageBanner
          eyebrow={`Live Telemetry · ${order.status.replace(/_/g, " ").toUpperCase()}`}
          title={`Order ${order.order_number}`}
          subtitle="Unified FoodNearMe Live Tracking — monitor home kitchen prep, smart multi-provider dispatch, and rider telemetry in real time."
          rightSlot={
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`px-3.5 py-2 rounded-full text-[11px] font-extrabold flex items-center gap-1.5 border ${
                  liveConnected
                    ? "bg-emerald-500/20 text-emerald-300 border-emerald-400/30"
                    : "bg-white/10 text-zinc-300 border-white/15"
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${liveConnected ? "bg-emerald-400 animate-pulse" : "bg-zinc-400"}`} />
                {liveConnected ? "Live SSE Connected" : "Reconnecting..."}
              </span>
              <button
                type="button"
                onClick={loadTracking}
                className="px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Refresh
              </button>
            </div>
          }
        />
      </div>

      {/* 9-Stage Delivery Milestone Progress */}
      <section className="p-6 rounded-3xl fnm-surface space-y-4">
        <h2 className="text-sm font-extrabold uppercase tracking-wider fnm-text-muted">
          Live Order &amp; Delivery Milestones
        </h2>
        <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-3">
          {MILESTONES.map((step, idx) => {
            const done = activeIndex >= idx && order.status !== "cancelled" && order.status !== "rejected";
            const current = activeIndex === idx;
            return (
              <div
                key={step.key}
                className={`p-3 rounded-2xl border text-center space-y-1.5 transition-all ${
                  current
                    ? "border-orange-600 bg-orange-600/12 ring-2 ring-orange-600/20"
                    : done
                    ? "border-green-600/40 bg-green-600/10"
                    : "border-[var(--border-subtle)] opacity-55"
                }`}
              >
                <div className="flex justify-center">
                  <CheckCircle2
                    className={`h-5 w-5 ${
                      current ? "text-orange-600" : done ? "text-green-600" : "fnm-text-muted"
                    }`}
                  />
                </div>
                <div className="text-[11px] font-bold leading-tight">{step.label}</div>
              </div>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* LEFT: Live Map + Rider & Provider Card + Timeline */}
        <div className="lg:col-span-8 space-y-6">
          {/* Interactive Route Tracking Map */}
          <div className="rounded-3xl fnm-surface overflow-hidden">
            <div className="p-4 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Truck className="h-5 w-5 text-orange-600" />
                <div>
                  <div className="font-extrabold text-sm">
                    {activeDelivery
                      ? `${activeDelivery.provider_name} (${activeDelivery.external_delivery_id || "Assigned"})`
                      : "Awaiting Chef Ready-for-Pickup to Dispatch Rider"}
                  </div>
                  <div className="text-[11px] fnm-text-muted">
                    {activeDelivery?.eta_mins != null
                      ? `Estimated Arrival: ${activeDelivery.eta_mins} mins`
                      : "Smart Delivery Engine selects best partner when food is ready"}
                  </div>
                </div>
              </div>
              <a
                href={navigationUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2 rounded-xl bg-green-600 hover:bg-green-700 text-white text-xs font-bold flex items-center gap-1.5"
              >
                <Navigation className="h-3.5 w-3.5" /> Open Route in Maps
              </a>
            </div>

            {/* Clean Stylized Live Coordinate Map Canvas */}
            <div className="relative bg-gradient-to-br from-orange-50 via-amber-50/40 to-green-50 dark:from-zinc-900 dark:via-zinc-900 dark:to-zinc-800 p-4">
              <svg viewBox="0 0 480 210" className="w-full h-56" role="img" aria-label="Live delivery route map between home chef kitchen and customer address">
                {/* Grid roads */}
                <g stroke="currentColor" className="text-zinc-300 dark:text-zinc-700" strokeWidth="1" opacity="0.5">
                  <line x1="0" y1="50" x2="480" y2="50" />
                  <line x1="0" y1="110" x2="480" y2="110" />
                  <line x1="0" y1="170" x2="480" y2="170" />
                  <line x1="120" y1="0" x2="120" y2="210" />
                  <line x1="240" y1="0" x2="240" y2="210" />
                  <line x1="360" y1="0" x2="360" y2="210" />
                </g>

                {/* Curved delivery route */}
                <path
                  d="M 70 145 Q 240 35 410 145"
                  fill="none"
                  stroke="#EA580C"
                  strokeWidth="4"
                  strokeDasharray="8 6"
                />

                {/* Kitchen Pickup Pin */}
                <circle cx="70" cy="145" r="14" fill="#EA580C" />
                <text x="70" y="149" textAnchor="middle" fill="#fff" fontSize="11" fontWeight="700">K</text>
                <text x="70" y="176" textAnchor="middle" className="fill-zinc-700 dark:fill-zinc-200" fontSize="10" fontWeight="700">
                  {order.kitchen_name.slice(0, 18)}
                </text>

                {/* Customer Dropoff Pin */}
                <circle cx="410" cy="145" r="14" fill="#16A34A" />
                <text x="410" y="149" textAnchor="middle" fill="#fff" fontSize="11" fontWeight="700">H</text>
                <text x="410" y="176" textAnchor="middle" className="fill-zinc-700 dark:fill-zinc-200" fontSize="10" fontWeight="700">
                  {order.delivery_address_snapshot.locality.split(",")[0]}
                </text>

                {/* Live Rider Marker */}
                {activeDelivery && (
                  <g>
                    <circle cx={riderSvgX} cy={riderSvgY} r="18" fill="#EA580C" opacity="0.22" />
                    <circle cx={riderSvgX} cy={riderSvgY} r="11" fill="#18181B" stroke="#FB923C" strokeWidth="3" />
                    <text x={riderSvgX} y={riderSvgY - 18} textAnchor="middle" className="fill-orange-600 dark:fill-orange-400" fontSize="10" fontWeight="800">
                      {activeDelivery.rider_name || "Rider Live"}
                    </text>
                  </g>
                )}
              </svg>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] pt-2">
                <div className="p-2.5 rounded-xl bg-[var(--bg-surface)]/90 border border-[var(--border-subtle)]">
                  <div className="font-bold flex items-center gap-1 text-orange-600">
                    <ChefHat className="h-3.5 w-3.5" /> Pickup Kitchen
                  </div>
                  <div className="truncate">{order.kitchen_name}</div>
                  <div className="fnm-text-muted">{pickup.lat.toFixed(4)}, {pickup.lng.toFixed(4)}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--bg-surface)]/90 border border-[var(--border-subtle)]">
                  <div className="font-bold flex items-center gap-1">
                    <UserCheck className="h-3.5 w-3.5 text-orange-600" /> Delivery Rider
                  </div>
                  <div>{activeDelivery?.rider_name || "Assigning..."}</div>
                  <div className="fnm-text-muted flex items-center gap-1">
                    <Phone className="h-3 w-3" /> {activeDelivery?.rider_phone_masked || "Protected until assigned"}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--bg-surface)]/90 border border-[var(--border-subtle)]">
                  <div className="font-bold flex items-center gap-1 text-green-600">
                    <MapPin className="h-3.5 w-3.5" /> Customer Dropoff
                  </div>
                  <div className="truncate">{order.delivery_address_snapshot.line1}</div>
                  <div className="fnm-text-muted">{rider.lat.toFixed(4)}, {rider.lng.toFixed(4)}</div>
                </div>
              </div>
            </div>
          </div>

          {/* Live Event Timeline */}
          <div className="p-6 rounded-3xl fnm-surface space-y-4">
            <h2 className="text-base font-extrabold flex items-center gap-2">
              <Clock className="h-5 w-5 text-orange-600" /> Live Delivery &amp; Webhook Event Log
            </h2>
            {deliveryEvents.length === 0 ? (
              <p className="text-xs fnm-text-muted">
                No delivery dispatch events yet — updates will appear automatically once the home chef marks the meal ready for pickup.
              </p>
            ) : (
              <ol className="space-y-3 border-l-2 border-orange-600/30 pl-4 ml-2">
                {deliveryEvents.map((ev) => (
                  <li key={ev.id} className="relative text-xs">
                    <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full bg-orange-600" />
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold capitalize">{ev.event_type.replace(/_/g, " ")}</span>
                      <span className="fnm-text-muted text-[11px]">{new Date(ev.created_at).toLocaleTimeString()}</span>
                    </div>
                    <p className="fnm-text-secondary mt-0.5">{ev.message}</p>
                    <span className="text-[10px] uppercase fnm-text-muted">
                      Source: {ev.actor} · Provider: {ev.provider_code}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>

        {/* RIGHT: Order Items, Transparent Invoice & Provider Fallback History */}
        <div className="lg:col-span-4 space-y-5">
          <div className="p-5 rounded-3xl fnm-surface space-y-3 text-xs">
            <h2 className="font-extrabold text-base">Order Summary &amp; Billing</h2>
            <div className="space-y-1.5 pb-3 border-b border-[var(--border-subtle)]">
              {items.map((item) => (
                <div key={item.id} className="flex justify-between">
                  <span>{item.quantity}× {item.item_name}</span>
                  <span className="font-semibold">₹{item.line_total}</span>
                </div>
              ))}
            </div>
            <div className="space-y-1.5">
              <div className="flex justify-between"><span className="fnm-text-muted">Food Subtotal</span><span>₹{order.food_subtotal}</span></div>
              <div className="flex justify-between"><span className="fnm-text-muted">Packaging Fee</span><span>₹{order.packaging_fee}</span></div>
              <div className="flex justify-between"><span className="fnm-text-muted">Delivery Fee (Locked)</span><span>₹{order.delivery_fee}</span></div>
              <div className="flex justify-between"><span className="fnm-text-muted">Platform Fee</span><span>₹{order.platform_fee}</span></div>
              <div className="flex justify-between"><span className="fnm-text-muted">GST Tax</span><span>₹{order.tax_amount}</span></div>
              {order.discount_amount > 0 && (
                <div className="flex justify-between text-green-600 font-bold">
                  <span>Discount</span><span>-₹{order.discount_amount}</span>
                </div>
              )}
              <div className="flex justify-between text-base font-extrabold pt-2 border-t border-[var(--border-subtle)]">
                <span>Total Paid</span><span className="text-orange-600">₹{order.total_amount.toFixed(2)}</span>
              </div>
            </div>
            {payment && (
              <div className="p-3 rounded-xl bg-green-600/10 border border-green-600/25 text-[11px] flex items-start gap-2">
                <ShieldCheck className="h-4 w-4 text-green-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">
                    {payment.provider.toUpperCase()} · {payment.status} ({payment.mode})
                  </div>
                  <div className="fnm-text-muted">
                    Server Signature Verified: {payment.signature_verified ? "Yes" : "Pending"} · Single-charge protected.
                  </div>
                </div>
              </div>
            )}
          </div>

          {deliveryAttempts.length > 0 && (
            <div className="p-5 rounded-3xl fnm-surface space-y-3 text-xs">
              <h2 className="font-extrabold text-sm">Delivery Dispatch History ({deliveryAttempts.length})</h2>
              <div className="space-y-2">
                {deliveryAttempts.map((att) => (
                  <div key={att.id} className="p-2.5 rounded-xl bg-[var(--bg-surface-soft)]">
                    <div className="flex justify-between font-bold">
                      <span>#{att.attempt_number} · {att.provider_name}</span>
                      <span className="uppercase text-orange-600">{att.status}</span>
                    </div>
                    <div className="text-[11px] fnm-text-muted">Mode: {att.dispatch_mode}</div>
                    {att.failure_reason && <div className="text-red-600 mt-0.5">{att.failure_reason}</div>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
