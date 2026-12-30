"use client";

import React, { useEffect, useState } from "react";
import {
  Bike,
  Navigation,
  ShieldCheck,
  ShieldAlert,
  Wallet,
  CheckCircle2,
  MapPin,
  Package,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";

interface AssignmentRow {
  id: string;
  order_id: string;
  order_number: string;
  status: string;
  partner_payout: number;
  kitchen_name: string;
  chef_locality: string;
  payment_method?: string;
  total_amount: number;
  pickupNavUrl: string;
  dropoffNavUrl: string;
  delivery_address_snapshot: {
    recipientName: string;
    recipientPhone: string;
    line1: string;
    locality: string;
    pincode: string;
  };
}

interface RiderData {
  profile: {
    id: string;
    vehicle_type: string;
    vehicle_number: string;
    driving_license_masked: string;
    identity_doc_masked: string;
    service_locality: string;
    verification_status: "pending" | "verified" | "rejected";
    is_online: boolean;
    rating_avg: number;
    completed_deliveries: number;
    available_earnings: number;
    total_earnings: number;
  };
  availableAssignments: AssignmentRow[];
  activeAssignments: AssignmentRow[];
  deliveryHistory: AssignmentRow[];
}

export default function DeliveryPartnerPage() {
  const { user, setAuthModalOpen, showToast } = useApp();
  const [data, setData] = useState<RiderData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState("250");
  const [upi, setUpi] = useState("ravirider@upi");

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/rider/dashboard", { cache: "no-store" });
      if (res.ok) setData(await res.json());
      else setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user?.role === "delivery_partner") loadData();
    else setLoading(false);
  }, [user]);

  const sendAction = async (payload: Record<string, unknown>, successMsg: string) => {
    setBusy(true);
    try {
      const res = await fetch("/api/rider/actions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = await res.json();
      if (!res.ok) {
        showToast(d.error || "Action failed.", "error");
        return;
      }
      showToast(successMsg, "success");
      await loadData();
    } finally {
      setBusy(false);
    }
  };

  if (!user || user.role !== "delivery_partner") {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center space-y-4">
        <Bike className="h-12 w-12 text-green-600 mx-auto" />
        <h1 className="text-2xl font-extrabold">FoodNearMe Delivery Partner Portal</h1>
        <p className="text-sm fnm-text-secondary">
          Sign in as a Delivery Partner (demo verified rider: <code>ravi.rider@foodnearme.in</code> / <code>Rider@123</code>) or register to deliver fresh local homemade food.
        </p>
        <button
          type="button"
          onClick={() => setAuthModalOpen(true)}
          className="px-6 py-3 rounded-2xl bg-green-600 text-white font-bold text-sm cursor-pointer"
        >
          Sign In / Join as Delivery Partner
        </button>
      </div>
    );
  }

  if (loading || !data) {
    return <div className="max-w-7xl mx-auto px-4 py-12 text-sm fnm-text-muted">Loading rider portal...</div>;
  }

  const { profile } = data;

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 space-y-8">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl sm:text-3xl font-extrabold">Delivery Partner Dashboard</h1>
            {profile.verification_status === "verified" ? (
              <span className="px-3 py-1 rounded-full bg-green-600/15 text-green-700 dark:text-green-400 text-xs font-extrabold flex items-center gap-1">
                <ShieldCheck className="h-4 w-4" /> KYC Verified
              </span>
            ) : (
              <span className="px-3 py-1 rounded-full bg-amber-500/15 text-amber-700 text-xs font-extrabold flex items-center gap-1">
                <ShieldAlert className="h-4 w-4" /> Verification: {profile.verification_status}
              </span>
            )}
          </div>
          <p className="text-xs fnm-text-muted mt-1">
            {profile.vehicle_type.replace("_", " ").toUpperCase()} ({profile.vehicle_number}) · Zone: {profile.service_locality} · DL: {profile.driving_license_masked}
          </p>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={() =>
            sendAction(
              { action: "toggle_online", isOnline: !profile.is_online },
              !profile.is_online ? "You are now ONLINE for FoodNearMe assignments!" : "You are now OFFLINE."
            )
          }
          className={`px-5 py-2.5 rounded-xl font-extrabold text-xs cursor-pointer ${
            profile.is_online ? "bg-green-600 text-white" : "bg-zinc-700 text-white"
          }`}
        >
          {profile.is_online ? "● ONLINE — Accepting Deliveries" : "○ OFFLINE — Tap to Go Online"}
        </button>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-2xl fnm-surface">
          <div className="text-xs fnm-text-muted">Available Earnings</div>
          <div className="text-2xl font-extrabold text-green-600 mt-1">₹{profile.available_earnings.toFixed(0)}</div>
        </div>
        <div className="p-4 rounded-2xl fnm-surface">
          <div className="text-xs fnm-text-muted">Lifetime Earnings</div>
          <div className="text-2xl font-extrabold mt-1">₹{profile.total_earnings.toFixed(0)}</div>
        </div>
        <div className="p-4 rounded-2xl fnm-surface">
          <div className="text-xs fnm-text-muted">Completed Deliveries</div>
          <div className="text-2xl font-extrabold text-orange-600 mt-1">{profile.completed_deliveries}</div>
        </div>
        <div className="p-4 rounded-2xl fnm-surface">
          <div className="text-xs fnm-text-muted">Rider Rating</div>
          <div className="text-2xl font-extrabold mt-1">★ {profile.rating_avg.toFixed(2)}</div>
        </div>
      </div>

      {/* Active Assignments */}
      <section className="space-y-4">
        <h2 className="text-lg font-extrabold flex items-center gap-2">
          <Package className="h-5 w-5 text-orange-600" /> Active Delivery Assignments ({data.activeAssignments.length})
        </h2>
        {data.activeAssignments.length === 0 ? (
          <div className="p-6 rounded-2xl fnm-surface text-xs fnm-text-muted">
            No active assignments right now. Stay online to receive nearby home-chef pickups!
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {data.activeAssignments.map((ass) => (
              <div key={ass.id} className="p-5 rounded-3xl fnm-surface space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-extrabold text-base">{ass.order_number}</div>
                    <span className="inline-block mt-1 px-2.5 py-0.5 rounded-full bg-orange-600/15 text-orange-600 text-[11px] font-extrabold uppercase">
                      {ass.status.replace(/_/g, " ")}
                    </span>
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-extrabold text-green-600">Payout ₹{ass.partner_payout}</div>
                    <div className="text-[11px] fnm-text-muted uppercase">{ass.payment_method}</div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-2xl bg-[var(--bg-surface-soft)] space-y-1">
                    <div className="font-bold text-orange-600 flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5" /> Pickup Kitchen
                    </div>
                    <div className="font-bold">{ass.kitchen_name}</div>
                    <div className="fnm-text-muted">{ass.chef_locality}</div>
                    <a href={ass.pickupNavUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-orange-600 font-bold pt-1">
                      <Navigation className="h-3 w-3" /> Navigate to Kitchen
                    </a>
                  </div>
                  <div className="p-3 rounded-2xl bg-[var(--bg-surface-soft)] space-y-1">
                    <div className="font-bold text-green-600 flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5" /> Customer Dropoff
                    </div>
                    <div className="font-bold">{ass.delivery_address_snapshot.recipientName}</div>
                    <div className="fnm-text-muted">
                      {ass.delivery_address_snapshot.line1}, {ass.delivery_address_snapshot.locality}
                    </div>
                    <div className="fnm-text-muted">{ass.delivery_address_snapshot.recipientPhone}</div>
                    <a href={ass.dropoffNavUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-green-600 font-bold pt-1">
                      <Navigation className="h-3 w-3" /> Navigate to Customer
                    </a>
                  </div>
                </div>

                {/* Live Status Stepper Buttons */}
                <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--border-subtle)]">
                  {(
                    [
                      ["reached_pickup", "Reached Kitchen"],
                      ["picked_up", "Food Picked Up"],
                      ["in_transit", "Out for Delivery"],
                      ["delivered", "Mark Delivered ✓"],
                    ] as const
                  ).map(([st, label]) => (
                    <button
                      key={st}
                      type="button"
                      disabled={busy || ass.status === st}
                      onClick={() =>
                        sendAction(
                          { action: "update_status", assignmentId: ass.id, status: st },
                          `Delivery status updated to ${label}`
                        )
                      }
                      className={`px-3 py-2 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-40 ${
                        st === "delivered"
                          ? "bg-green-600 text-white"
                          : "bg-orange-600/12 text-orange-700 dark:text-orange-400 hover:bg-orange-600 hover:text-white"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Open Requests */}
      {data.availableAssignments.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-extrabold">Available Delivery Requests</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {data.availableAssignments.map((ass) => (
              <div key={ass.id} className="p-4 rounded-2xl fnm-surface flex items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-bold">{ass.order_number} · {ass.kitchen_name}</div>
                  <div className="fnm-text-muted">To: {ass.delivery_address_snapshot.locality}</div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    sendAction({ action: "accept_assignment", assignmentId: ass.id }, "Delivery assignment accepted!")
                  }
                  className="px-4 py-2 rounded-xl bg-green-600 text-white font-bold cursor-pointer"
                >
                  Accept (₹{ass.partner_payout})
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* History & Earnings Withdrawal */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 p-6 rounded-3xl fnm-surface space-y-3">
          <h2 className="text-base font-extrabold">Delivery History ({data.deliveryHistory.length})</h2>
          {data.deliveryHistory.length === 0 ? (
            <p className="text-xs fnm-text-muted">Completed deliveries will appear here.</p>
          ) : (
            data.deliveryHistory.map((h) => (
              <div key={h.id} className="p-3 rounded-xl bg-[var(--bg-surface-soft)] flex justify-between text-xs">
                <div>
                  <div className="font-bold">{h.order_number} · {h.kitchen_name}</div>
                  <div className="fnm-text-muted">{h.delivery_address_snapshot.locality}</div>
                </div>
                <div className="text-right">
                  <div className="font-extrabold text-green-600">+₹{h.partner_payout}</div>
                  <span className="uppercase text-[10px] fnm-text-muted">{h.status}</span>
                </div>
              </div>
            ))
          )}
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const res = await fetch("/api/chef/payouts", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ amount: Number(withdrawAmount), upiOrBank: upi }),
            });
            const d = await res.json();
            if (res.ok) {
              showToast(`Rider withdrawal of ₹${d.amount} requested!`, "success");
              await loadData();
            } else {
              showToast(d.error || "Withdrawal failed.", "error");
            }
          }}
          className="lg:col-span-5 p-6 rounded-3xl fnm-surface space-y-3"
        >
          <h2 className="text-base font-extrabold flex items-center gap-2">
            <Wallet className="h-5 w-5 text-green-600" /> Withdraw Rider Earnings
          </h2>
          <input type="number" min={100} value={withdrawAmount} onChange={(e) => setWithdrawAmount(e.target.value)} className="fnm-input text-xs" placeholder="Amount (₹)" />
          <input required value={upi} onChange={(e) => setUpi(e.target.value)} className="fnm-input text-xs" placeholder="UPI ID" />
          <button type="submit" className="w-full py-2.5 rounded-xl bg-green-600 text-white text-xs font-extrabold flex items-center justify-center gap-1 cursor-pointer">
            <CheckCircle2 className="h-4 w-4" /> Request Payout
          </button>
        </form>
      </div>
    </div>
  );
}
