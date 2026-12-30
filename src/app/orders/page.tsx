"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Package, RotateCcw, XCircle, Star, LifeBuoy, Truck, ArrowRight } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { StudioPageBanner } from "@/components/studio/StudioPageBanner";

interface OrderSummary {
  id: string;
  order_number: string;
  status: string;
  payment_method: string;
  payment_status: string;
  refund_status: string;
  total_amount: number;
  kitchen_name: string;
  chef_locality: string;
  delivery_provider_name: string | null;
  delivery_status: string | null;
  rider_name: string | null;
  eta_mins: number | null;
  created_at: string;
  items: Array<{ id: string; item_name: string; quantity: number; line_total: number }>;
}

interface TicketRow {
  id: string;
  ticket_number: string;
  category: string;
  subject: string;
  description: string;
  status: string;
  admin_notes: string | null;
  created_at: string;
}

export default function OrdersPage() {
  const { user, setAuthModalOpen, refreshCart, setCartModalOpen, showToast } = useApp();
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [loading, setLoading] = useState(true);

  // Review state
  const [reviewOrderId, setReviewOrderId] = useState<string | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");

  // Support ticket state
  const [ticketOrderId, setTicketOrderId] = useState("");
  const [ticketCategory, setTicketCategory] = useState<"order_issue" | "refund" | "delivery" | "quality" | "other">("order_issue");
  const [ticketSubject, setTicketSubject] = useState("");
  const [ticketDesc, setTicketDesc] = useState("");

  const loadOrders = async () => {
    setLoading(true);
    try {
      const [oRes, tRes] = await Promise.all([
        fetch("/api/orders", { cache: "no-store" }),
        fetch("/api/support", { cache: "no-store" }),
      ]);
      if (oRes.ok) {
        const d = await oRes.json();
        setOrders(d.orders || []);
      }
      if (tRes.ok) {
        const td = await tRes.json();
        setTickets(td.tickets || []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user) loadOrders();
    else setLoading(false);
  }, [user]);

  const handleReorder = async (orderId: string) => {
    const res = await fetch(`/api/orders/${orderId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reorder" }),
    });
    if (res.ok) {
      await refreshCart();
      setCartModalOpen(true);
      showToast("Previous meal added back to your cart!", "success");
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    const reason = window.prompt("Reason for cancelling this order?", "Changed plans");
    if (!reason) return;
    const res = await fetch(`/api/orders/${orderId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "cancel", reason }),
    });
    const d = await res.json();
    if (res.ok) {
      showToast(
        d.refundRequested
          ? "Order cancelled & refund request submitted to Admin."
          : "Order cancelled cleanly.",
        "info"
      );
      await loadOrders();
    } else {
      showToast(d.error || "Could not cancel order.", "error");
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewOrderId) return;
    const res = await fetch("/api/reviews", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderId: reviewOrderId, rating: reviewRating, comment: reviewComment }),
    });
    const d = await res.json();
    if (res.ok) {
      showToast("Thank you! Your verified review is now live.", "success");
      setReviewOrderId(null);
      setReviewComment("");
    } else {
      showToast(d.error || "Review could not be submitted.", "error");
    }
  };

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/support", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        orderId: ticketOrderId || undefined,
        category: ticketCategory,
        subject: ticketSubject,
        description: ticketDesc,
      }),
    });
    const d = await res.json();
    if (res.ok) {
      showToast(`Support Ticket ${d.ticketNumber} created!`, "success");
      setTicketSubject("");
      setTicketDesc("");
      await loadOrders();
    } else {
      showToast(d.error || "Could not submit ticket.", "error");
    }
  };

  if (!user) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-10 space-y-6">
        <StudioPageBanner
          eyebrow="Unified Customer Tracking"
          title="Track Orders & Order History"
          subtitle="Sign in as a Customer to view live multi-provider delivery tracking, reorder past meals in one tap, request refunds, or contact FoodNearMe support."
          rightSlot={
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              data-cursor="SIGN IN"
              className="px-6 py-3 rounded-full bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-zinc-950 font-extrabold text-sm cursor-pointer shadow-lg shadow-orange-600/25 transition-transform active:scale-95"
            >
              Sign In to View Orders
            </button>
          }
        />
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 space-y-10">
      <StudioPageBanner
        eyebrow="Customer Order Vault"
        title="My Orders & Live Tracking"
        subtitle="Track live multi-provider deliveries, reorder favourites in one tap, review home chefs, or submit cancellation & support requests."
        rightSlot={
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/10 border border-white/15 text-xs font-bold text-amber-300">
            <Package className="h-4 w-4 text-orange-400" />
            <span>{orders.length} Total Orders</span>
          </div>
        }
      />

      {/* Orders List */}
      <section className="space-y-4">
        {loading ? (
          <p className="text-sm fnm-text-muted">Loading your orders...</p>
        ) : orders.length === 0 ? (
          <div className="p-8 rounded-3xl fnm-surface text-center space-y-3">
            <p className="font-bold">You haven&apos;t placed any orders yet.</p>
            <Link href="/" className="inline-block px-5 py-2.5 rounded-xl bg-orange-600 text-white text-xs font-bold">
              Browse Homemade Food
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {orders.map((ord) => (
              <article key={ord.id} className="p-5 rounded-3xl fnm-surface space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-extrabold text-base">{ord.order_number}</span>
                      <span className="px-2.5 py-0.5 rounded-full bg-orange-600/12 text-orange-600 text-[11px] font-extrabold uppercase">
                        {ord.status.replace(/_/g, " ")}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-green-600/12 text-green-700 dark:text-green-400 text-[11px] font-bold uppercase">
                        {ord.payment_method} · {ord.payment_status}
                      </span>
                      {ord.refund_status !== "none" && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 text-[11px] font-bold">
                          Refund: {ord.refund_status}
                        </span>
                      )}
                    </div>
                    <p className="text-xs fnm-text-muted mt-1">
                      <strong>{ord.kitchen_name}</strong> ({ord.chef_locality}) · {new Date(ord.created_at).toLocaleString()}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="text-xl font-extrabold">₹{ord.total_amount.toFixed(2)}</div>
                    {ord.delivery_provider_name && (
                      <div className="text-[11px] text-green-600 font-bold flex items-center justify-end gap-1">
                        <Truck className="h-3.5 w-3.5" /> {ord.delivery_provider_name}
                        {ord.eta_mins ? ` · ETA ${ord.eta_mins}m` : ""}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 text-xs">
                  {ord.items.map((item) => (
                    <span key={item.id} className="px-3 py-1 rounded-xl bg-[var(--bg-surface-soft)] font-semibold">
                      {item.quantity}× {item.item_name} (₹{item.line_total})
                    </span>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border-subtle)]">
                  <Link
                    href={`/orders/${ord.id}`}
                    className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold flex items-center gap-1"
                  >
                    Live Tracking &amp; Invoice <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                  <button
                    type="button"
                    onClick={() => handleReorder(ord.id)}
                    className="px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-bold flex items-center gap-1 hover:border-orange-500 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Reorder
                  </button>
                  {["placed", "chef_accepted", "preparing", "ready_for_pickup"].includes(ord.status) && (
                    <button
                      type="button"
                      onClick={() => handleCancelOrder(ord.id)}
                      className="px-3.5 py-2 rounded-xl border border-red-500/40 text-red-600 text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <XCircle className="h-3.5 w-3.5" /> Cancel &amp; Refund
                    </button>
                  )}
                  {ord.status === "delivered" && (
                    <button
                      type="button"
                      onClick={() => setReviewOrderId(reviewOrderId === ord.id ? null : ord.id)}
                      className="px-3.5 py-2 rounded-xl bg-green-600/12 text-green-700 dark:text-green-400 text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Star className="h-3.5 w-3.5" /> Rate &amp; Review
                    </button>
                  )}
                </div>

                {reviewOrderId === ord.id && (
                  <form onSubmit={handleSubmitReview} className="p-4 rounded-2xl bg-[var(--bg-surface-soft)] space-y-3">
                    <div className="flex items-center gap-2 text-xs font-bold">
                      <span>Your Rating:</span>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setReviewRating(n)}
                          className={`px-2 py-1 rounded-lg cursor-pointer ${
                            reviewRating >= n ? "bg-amber-500 text-white" : "bg-[var(--bg-surface)]"
                          }`}
                        >
                          ★ {n}
                        </button>
                      ))}
                    </div>
                    <textarea
                      required
                      minLength={6}
                      value={reviewComment}
                      onChange={(e) => setReviewComment(e.target.value)}
                      placeholder="Share how the homemade taste, freshness, and packaging were..."
                      className="fnm-input text-xs"
                      rows={2}
                    />
                    <button type="submit" className="px-4 py-2 rounded-xl bg-green-600 text-white text-xs font-bold cursor-pointer">
                      Submit Verified Review
                    </button>
                  </form>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Customer Support & Refund Tickets */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-4">
        <div className="lg:col-span-5 p-6 rounded-3xl fnm-surface space-y-4">
          <h2 className="text-lg font-extrabold flex items-center gap-2">
            <LifeBuoy className="h-5 w-5 text-orange-600" /> Customer Support &amp; Refund Help
          </h2>
          <form onSubmit={handleSubmitTicket} className="space-y-3">
            <select value={ticketOrderId} onChange={(e) => setTicketOrderId(e.target.value)} className="fnm-input text-xs">
              <option value="">General Inquiry (or select order)</option>
              {orders.map((o) => (
                <option key={o.id} value={o.id}>{o.order_number} — {o.kitchen_name}</option>
              ))}
            </select>
            <select value={ticketCategory} onChange={(e) => setTicketCategory(e.target.value as typeof ticketCategory)} className="fnm-input text-xs">
              <option value="order_issue">Order Issue</option>
              <option value="refund">Refund Request</option>
              <option value="delivery">Delivery Issue</option>
              <option value="quality">Food Quality Feedback</option>
              <option value="other">Other</option>
            </select>
            <input required value={ticketSubject} onChange={(e) => setTicketSubject(e.target.value)} placeholder="Subject" className="fnm-input text-xs" />
            <textarea required value={ticketDesc} onChange={(e) => setTicketDesc(e.target.value)} placeholder="Describe how our team can help..." className="fnm-input text-xs" rows={3} />
            <button type="submit" className="w-full py-2.5 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-bold cursor-pointer">
              Submit Support Ticket
            </button>
          </form>
        </div>

        <div className="lg:col-span-7 p-6 rounded-3xl fnm-surface space-y-3">
          <h2 className="text-lg font-extrabold">Your Support Tickets ({tickets.length})</h2>
          {tickets.length === 0 ? (
            <p className="text-xs fnm-text-muted">No support tickets filed.</p>
          ) : (
            <div className="space-y-2.5">
              {tickets.map((tk) => (
                <div key={tk.id} className="p-3.5 rounded-2xl bg-[var(--bg-surface-soft)] text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold">{tk.ticket_number} · {tk.subject}</span>
                    <span className="px-2 py-0.5 rounded-full bg-orange-600/15 text-orange-600 uppercase font-bold text-[10px]">
                      {tk.status}
                    </span>
                  </div>
                  <p className="fnm-text-secondary">{tk.description}</p>
                  {tk.admin_notes && (
                    <p className="text-green-700 dark:text-green-400 font-semibold">Admin Resolution: {tk.admin_notes}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
