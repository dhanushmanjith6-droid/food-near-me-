"use client";

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  X,
  Plus,
  Minus,
  MapPin,
  Tag,
  Clock,
  CreditCard,
  Banknote,
  Truck,
  CheckCircle2,
  ShieldCheck,
  Sparkles,
  RefreshCw,
} from "lucide-react";
import { useApp } from "./AppProvider";
import { HYDERABAD_LOCALITIES } from "@/lib/delivery/geo";
import type { DeliveryProviderCode } from "@/lib/types";

interface SavedAddress {
  id: string;
  label: string;
  recipient_name: string;
  recipient_phone: string;
  line1: string;
  landmark: string | null;
  locality: string;
  pincode: string;
  is_default: number;
}

interface QuoteOption {
  providerCode: DeliveryProviderCode;
  providerName: string;
  serviceable: boolean;
  distanceKm: number;
  estimatedPickupMins: number;
  estimatedDeliveryMins: number;
  quotedFee: number;
  calculatedScore: number;
  recommended: boolean;
  isSandbox: boolean;
  unavailableReason?: string;
}

export function CartCheckoutModal() {
  const router = useRouter();
  const {
    user,
    cart,
    cartModalOpen,
    setCartModalOpen,
    setAuthModalOpen,
    updateCartQuantity,
    applyCouponToCart,
    refreshCart,
    showToast,
  } = useApp();

  const dialogRef = useRef<HTMLDialogElement>(null);
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string>("");
  const [showAddAddress, setShowAddAddress] = useState(false);

  const [addrLabel, setAddrLabel] = useState<"Home" | "Work" | "Other">("Home");
  const [addrName, setAddrName] = useState("");
  const [addrPhone, setAddrPhone] = useState("");
  const [addrLine1, setAddrLine1] = useState("");
  const [addrLocality, setAddrLocality] = useState("Madhapur, Hyderabad");
  const [addrPincode, setAddrPincode] = useState("500081");

  const [couponInput, setCouponInput] = useState("");
  const [scheduledFor, setScheduledFor] = useState("");
  const [specialNotes, setSpecialNotes] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"razorpay" | "cod">("razorpay");

  // Stable client idempotency key per checkout attempt to prevent double orders on retries
  const [idempotencyKey, setIdempotencyKey] = useState<string>("");

  const [quotes, setQuotes] = useState<QuoteOption[]>([]);
  const [selectedProvider, setSelectedProvider] = useState<DeliveryProviderCode | undefined>(undefined);
  const [loadingQuotes, setLoadingQuotes] = useState(false);

  // Pre-payment Razorpay checkout session (order is NOT created until verified!)
  const [pendingSession, setPendingSession] = useState<{
    checkoutSessionId: string;
    providerOrderId: string;
    amountInr: number;
    mode: "test_mode" | "live";
  } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (cartModalOpen && !dialog.open) {
      dialog.showModal();
      setIdempotencyKey(`chk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
      if (user) loadAddresses();
    } else if (!cartModalOpen && dialog.open) {
      dialog.close();
    }
  }, [cartModalOpen, user]);

  const loadAddresses = async () => {
    const res = await fetch("/api/addresses", { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as { addresses: SavedAddress[] };
      setAddresses(data.addresses || []);
      if (data.addresses?.length && !selectedAddressId) {
        setSelectedAddressId(data.addresses[0].id);
      }
    }
  };

  useEffect(() => {
    if (!cartModalOpen || !cart.chefId || !selectedAddressId || cart.items.length === 0) return;
    let active = true;
    setLoadingQuotes(true);
    fetch("/api/delivery/quotes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chefId: cart.chefId,
        addressId: selectedAddressId,
        orderValueInr: cart.pricing.foodSubtotal,
      }),
    })
      .then((r) => r.json())
      .then((data: { quotes?: QuoteOption[]; recommended?: QuoteOption | null }) => {
        if (!active) return;
        setQuotes(data.quotes || []);
        if (data.recommended) setSelectedProvider(data.recommended.providerCode);
      })
      .finally(() => {
        if (active) setLoadingQuotes(false);
      });
    return () => {
      active = false;
    };
  }, [cartModalOpen, cart.chefId, selectedAddressId, cart.pricing.foodSubtotal, cart.items.length]);

  const handleClose = () => {
    setPendingSession(null);
    setCartModalOpen(false);
  };

  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/addresses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: addrLabel,
          recipientName: addrName || user?.fullName || "Customer",
          recipientPhone: addrPhone || user?.phone || "+919848000002",
          line1: addrLine1,
          locality: addrLocality,
          pincode: addrPincode,
          isDefault: addresses.length === 0,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Could not save address.", "error");
        return;
      }
      await loadAddresses();
      setSelectedAddressId(data.address.id);
      setShowAddAddress(false);
      setAddrLine1("");
      showToast("Delivery address saved!", "success");
    } finally {
      setBusy(false);
    }
  };

  const activeQuote =
    quotes.find((q) => q.providerCode === selectedProvider && q.serviceable) ||
    quotes.find((q) => q.recommended);

  const liveDeliveryFee = activeQuote?.quotedFee ?? cart.pricing.deliveryFee;
  const liveTotal =
    Math.round(
      (cart.pricing.foodSubtotal +
        cart.pricing.packagingFee +
        liveDeliveryFee +
        cart.pricing.platformFee +
        cart.pricing.taxAmount -
        cart.pricing.discountAmount) *
        100
    ) / 100;

  const handleInitiateCheckout = async () => {
    if (!user) {
      handleClose();
      setAuthModalOpen(true);
      return;
    }
    if (!selectedAddressId) {
      showToast("Please select or add a delivery address.", "error");
      setShowAddAddress(true);
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey || `chk_${Date.now()}`,
        },
        body: JSON.stringify({
          addressId: selectedAddressId,
          paymentMethod,
          couponCode: cart.couponCode || undefined,
          scheduledFor: scheduledFor || null,
          specialNotes: specialNotes || undefined,
          preferredDeliveryProvider: selectedProvider,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "Checkout initiation failed.", "error");
        return;
      }

      if (!data.requiresOnlinePayment && data.orderId) {
        await refreshCart();
        showToast(`Order ${data.orderNumber} confirmed (Cash on Delivery)!`, "success");
        handleClose();
        router.push(`/orders/${data.orderId}`);
        return;
      }

      // Razorpay: Cart stays preserved & NO order exists until server verifies payment!
      setPendingSession({
        checkoutSessionId: data.checkoutSessionId,
        providerOrderId: data.payment.providerOrderId,
        amountInr: data.pricing.totalAmount,
        mode: data.payment.mode,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyRazorpayPayment = async (simulateFailure = false) => {
    if (!pendingSession) return;
    setBusy(true);
    try {
      const gatewayPayId = `pay_test_${Date.now().toString(36)}`;
      const res = await fetch("/api/payments/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          checkoutSessionId: pendingSession.checkoutSessionId,
          razorpayOrderId: pendingSession.providerOrderId,
          razorpayPaymentId: gatewayPayId,
          razorpaySignature: simulateFailure ? "tampered_invalid_signature" : undefined,
          useTestModeCheckout: !simulateFailure,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.verified) {
        showToast(data.error || "Signature rejected — order NOT created and cart preserved.", "error");
        return;
      }

      await refreshCart();
      showToast(`Payment verified & Order ${data.orderNumber} atomically confirmed!`, "success");
      const confirmedOrderId = data.orderId;
      handleClose();
      router.push(`/orders/${confirmedOrderId}`);
    } finally {
      setBusy(false);
    }
  };

  const handleReconcileSession = async () => {
    if (!pendingSession) return;
    setBusy(true);
    try {
      const res = await fetch("/api/payments/reconcile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ checkoutSessionId: pendingSession.checkoutSessionId }),
      });
      const data = await res.json();
      showToast(data.message || "Checked payment status.", data.orderId ? "success" : "info");
      if (data.orderId) {
        await refreshCart();
        handleClose();
        router.push(`/orders/${data.orderId}`);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="cart-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        handleClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) handleClose();
      }}
      className="fnm-dialog fnm-dialog-lg"
    >
      <div className="p-6 max-h-[88dvh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4 mb-4 pb-3 border-b border-[var(--border-subtle)]">
          <div>
            <h1 id="cart-dialog-title" className="text-xl font-extrabold">
              {pendingSession ? "Step 2: Razorpay Payment Verification" : "FoodNearMe Checkout"}
            </h1>
            <div className="flex items-center gap-2 mt-1 text-[11px] font-bold">
              <span className={!pendingSession ? "text-orange-600" : "text-green-600"}>
                1. Basket &amp; Delivery
              </span>
              <span className="fnm-text-muted">→</span>
              <span className={pendingSession ? "text-orange-600" : "fnm-text-muted"}>
                2. Verified Payment
              </span>
              <span className="fnm-text-muted">→</span>
              <span className="fnm-text-muted">3. Atomic Order Confirm</span>
            </div>
          </div>
          <button type="button" onClick={handleClose} aria-label="Close cart" className="p-1.5 rounded-lg hover:bg-[var(--bg-surface-soft)] cursor-pointer">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* PRE-PAYMENT VERIFICATION STEP */}
        {pendingSession ? (
          <div className="space-y-4">
            <div className="p-5 rounded-2xl bg-gradient-to-br from-zinc-900 to-zinc-800 text-white space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs uppercase tracking-wider text-orange-400 font-bold">
                  Razorpay {pendingSession.mode === "test_mode" ? "Sandbox Checkout" : "Live Gateway"} · Pre-Order Session
                </span>
                <ShieldCheck className="h-5 w-5 text-green-400" />
              </div>
              <div className="text-3xl font-extrabold">₹{pendingSession.amountInr.toFixed(2)}</div>
              <div className="text-xs text-zinc-300">
                Gateway Order: <code className="text-amber-300">{pendingSession.providerOrderId}</code>
              </div>
              <p className="text-[11px] text-zinc-400 pt-1">
                Transactional Protection: Your order is committed and your cart is cleared ONLY after server-side HMAC-SHA256 verification confirms payment. Retry-safe via Idempotency-Key.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleVerifyRazorpayPayment(false)}
                className="py-3 px-4 rounded-xl bg-green-600 hover:bg-green-700 text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <CheckCircle2 className="h-4 w-4" />
                {busy ? "Verifying & Committing Order..." : "Complete & Verify Payment"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleVerifyRazorpayPayment(true)}
                className="py-3 px-4 rounded-xl border border-red-500/50 text-red-600 dark:text-red-400 font-bold text-xs cursor-pointer hover:bg-red-600/10"
              >
                Test Failed Signature (Keeps Cart Safe)
              </button>
            </div>

            <div className="flex items-center justify-between pt-2 text-xs">
              <button
                type="button"
                onClick={() => setPendingSession(null)}
                className="fnm-text-muted hover:underline cursor-pointer"
              >
                ← Back to Cart (Order not created yet)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleReconcileSession}
                className="text-orange-600 font-bold flex items-center gap-1 hover:underline cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Already Paid? Reconcile Status
              </button>
            </div>
          </div>
        ) : cart.items.length === 0 ? (
          <div className="text-center py-12 space-y-3">
            <p className="text-base font-bold">Your tiffin basket is empty</p>
            <p className="text-xs fnm-text-muted">
              Browse nearby verified home chefs to add authentic Andhra thalis, Hyderabadi dum biryani, or homestyle North Indian tiffins.
            </p>
            <button
              type="button"
              onClick={handleClose}
              className="px-5 py-2.5 rounded-xl bg-orange-600 text-white text-xs font-bold cursor-pointer"
            >
              Explore Homemade Dishes
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 space-y-5">
              <div className="space-y-2.5">
                {cart.items.map((item) => (
                  <div key={item.id} className="p-3 rounded-xl fnm-surface flex items-center gap-3">
                    <img src={item.image_url} alt={item.name} className="h-14 w-14 rounded-xl object-cover shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-xs truncate">{item.name}</div>
                      <div className="text-xs font-semibold text-orange-600 mt-0.5">₹{item.price} each</div>
                    </div>
                    <div className="flex items-center gap-1.5 bg-[var(--bg-surface-soft)] rounded-xl p-1 border border-[var(--border-subtle)]">
                      <button
                        type="button"
                        onClick={() => updateCartQuantity(item.food_item_id, item.quantity - 1)}
                        aria-label="Decrease quantity"
                        className="p-1 rounded-lg hover:bg-[var(--bg-surface)] cursor-pointer"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-6 text-center text-xs font-extrabold">{item.quantity}</span>
                      <button
                        type="button"
                        onClick={() => updateCartQuantity(item.food_item_id, item.quantity + 1)}
                        aria-label="Increase quantity"
                        className="p-1 rounded-lg hover:bg-[var(--bg-surface)] cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="p-4 rounded-2xl fnm-surface-soft space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5">
                    <MapPin className="h-4 w-4 text-orange-600" /> Delivery Address
                  </h2>
                  <button
                    type="button"
                    onClick={() => setShowAddAddress((v) => !v)}
                    className="text-xs font-bold text-orange-600 hover:underline cursor-pointer"
                  >
                    {showAddAddress ? "Cancel" : "+ Add Address"}
                  </button>
                </div>

                {showAddAddress ? (
                  <form onSubmit={handleSaveAddress} className="space-y-2.5">
                    <div className="grid grid-cols-2 gap-2">
                      <select value={addrLabel} onChange={(e) => setAddrLabel(e.target.value as typeof addrLabel)} className="fnm-input text-xs">
                        <option value="Home">Home</option>
                        <option value="Work">Work</option>
                        <option value="Other">Other</option>
                      </select>
                      <select value={addrLocality} onChange={(e) => setAddrLocality(e.target.value)} className="fnm-input text-xs">
                        {HYDERABAD_LOCALITIES.map((l) => (
                          <option key={l.name} value={l.name}>{l.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input required value={addrName} onChange={(e) => setAddrName(e.target.value)} placeholder="Recipient Name" autoComplete="name" className="fnm-input text-xs" />
                      <input required value={addrPhone} onChange={(e) => setAddrPhone(e.target.value)} placeholder="Phone (+91...)" autoComplete="tel" className="fnm-input text-xs" />
                    </div>
                    <input required value={addrLine1} onChange={(e) => setAddrLine1(e.target.value)} placeholder="Flat / House No., Street, Landmark" autoComplete="street-address" className="fnm-input text-xs" />
                    <div className="flex gap-2">
                      <input required value={addrPincode} onChange={(e) => setAddrPincode(e.target.value)} placeholder="Pincode" autoComplete="postal-code" className="fnm-input text-xs w-32" />
                      <button type="submit" disabled={busy} className="flex-1 py-2 rounded-xl bg-green-600 text-white text-xs font-bold cursor-pointer">
                        Save Address
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="space-y-2">
                    {addresses.map((addr) => (
                      <label
                        key={addr.id}
                        className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer text-xs ${
                          selectedAddressId === addr.id
                            ? "border-orange-600 bg-[var(--bg-surface)]"
                            : "border-[var(--border-subtle)]"
                        }`}
                      >
                        <input
                          type="radio"
                          name="delivery-address"
                          checked={selectedAddressId === addr.id}
                          onChange={() => setSelectedAddressId(addr.id)}
                          className="mt-0.5 accent-orange-600"
                        />
                        <div>
                          <div className="font-bold">
                            {addr.label} · {addr.recipient_name}
                          </div>
                          <div className="fnm-text-muted">
                            {addr.line1}, {addr.locality} - {addr.pincode}
                          </div>
                        </div>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-4 rounded-2xl fnm-surface-soft space-y-2.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5">
                    <Truck className="h-4 w-4 text-green-600" /> Smart Delivery Allocation
                  </h2>
                  <span className="text-[11px] fnm-text-muted">
                    {loadingQuotes ? "Comparing providers..." : "Auto-fallback protected"}
                  </span>
                </div>
                <div className="space-y-2">
                  {quotes.map((q) => (
                    <label
                      key={q.providerCode}
                      className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border text-xs ${
                        !q.serviceable
                          ? "opacity-55 border-[var(--border-subtle)] cursor-not-allowed"
                          : selectedProvider === q.providerCode
                          ? "border-green-600 bg-[var(--bg-surface)] cursor-pointer"
                          : "border-[var(--border-subtle)] cursor-pointer"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="delivery-provider"
                          disabled={!q.serviceable}
                          checked={selectedProvider === q.providerCode}
                          onChange={() => setSelectedProvider(q.providerCode)}
                          className="accent-green-600"
                        />
                        <div>
                          <div className="font-bold flex items-center gap-1.5 flex-wrap">
                            <span>{q.providerName}</span>
                            {q.recommended && (
                              <span className="px-1.5 py-0.5 rounded bg-green-600/15 text-green-700 dark:text-green-400 text-[10px] font-extrabold flex items-center gap-0.5">
                                <Sparkles className="h-2.5 w-2.5" /> Best Pick
                              </span>
                            )}
                            {q.isSandbox && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-400 text-[10px]">
                                Sandbox
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] fnm-text-muted">
                            {q.serviceable
                              ? `${q.distanceKm} km · Est. ${q.estimatedDeliveryMins} mins · Score ${q.calculatedScore}`
                              : q.unavailableReason}
                          </div>
                        </div>
                      </div>
                      <span className="font-extrabold text-sm">₹{q.quotedFee}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold mb-1 flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5 text-orange-600" /> Schedule Order (Optional)
                  </label>
                  <input
                    type="datetime-local"
                    value={scheduledFor}
                    onChange={(e) => setScheduledFor(e.target.value)}
                    className="fnm-input text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1">Cooking / Delivery Note</label>
                  <input
                    value={specialNotes}
                    onChange={(e) => setSpecialNotes(e.target.value)}
                    placeholder="e.g. Less oil, ring bell once"
                    className="fnm-input text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 space-y-4">
              <div className="p-3.5 rounded-2xl fnm-surface space-y-2">
                <label className="block text-xs font-bold flex items-center gap-1">
                  <Tag className="h-3.5 w-3.5 text-orange-600" /> Apply Promo Coupon
                </label>
                <div className="flex gap-2">
                  <input
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                    placeholder="HOME50 / TELUGU20"
                    className="fnm-input text-xs uppercase"
                  />
                  <button
                    type="button"
                    onClick={() => applyCouponToCart(couponInput || null)}
                    className="px-3.5 py-2 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-bold cursor-pointer"
                  >
                    Apply
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {["HOME50", "TELUGU20", "TIFFIN15"].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => {
                        setCouponInput(c);
                        applyCouponToCart(c);
                      }}
                      className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-orange-600/12 text-orange-600 hover:bg-orange-600 hover:text-white transition-colors cursor-pointer"
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-4 rounded-2xl fnm-surface space-y-2 text-xs">
                <h2 className="font-extrabold text-sm mb-2">Transparent Price Breakdown</h2>
                <div className="flex justify-between">
                  <span className="fnm-text-secondary">Food Subtotal</span>
                  <span className="font-semibold">₹{cart.pricing.foodSubtotal.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="fnm-text-secondary">Home Kitchen Packaging</span>
                  <span className="font-semibold">₹{cart.pricing.packagingFee.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="fnm-text-secondary">
                    Delivery Fee ({activeQuote?.providerName.split(" ")[0] || "Smart"})
                  </span>
                  <span className="font-semibold">₹{liveDeliveryFee.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="fnm-text-secondary">Platform Fee</span>
                  <span className="font-semibold">₹{cart.pricing.platformFee.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="fnm-text-secondary">Applicable GST (5%)</span>
                  <span className="font-semibold">₹{cart.pricing.taxAmount.toFixed(2)}</span>
                </div>
                {cart.pricing.discountAmount > 0 && (
                  <div className="flex justify-between text-green-600 font-bold">
                    <span>Discount ({cart.pricing.appliedCouponCode})</span>
                    <span>-₹{cart.pricing.discountAmount.toFixed(2)}</span>
                  </div>
                )}
                <div className="pt-2.5 mt-2 border-t border-[var(--border-subtle)] flex justify-between text-base font-extrabold">
                  <span>Final Payable</span>
                  <span className="text-orange-600">₹{liveTotal.toFixed(2)}</span>
                </div>
                <p className="text-[11px] fnm-text-muted pt-1">
                  Chef receives ₹{cart.pricing.chefNetEarnings.toFixed(2)} ({100 - cart.pricing.commissionPercent}% of food subtotal). Transactional checkout prevents unpaid orders or double charges.
                </p>
              </div>

              <div className="space-y-2">
                <span className="block text-xs font-bold">Payment Method</span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod("razorpay")}
                    className={`p-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                      paymentMethod === "razorpay"
                        ? "border-orange-600 bg-orange-600/12 text-orange-600"
                        : "border-[var(--border-subtle)]"
                    }`}
                  >
                    <CreditCard className="h-4 w-4" /> Razorpay Online
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod("cod")}
                    className={`p-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                      paymentMethod === "cod"
                        ? "border-green-600 bg-green-600/12 text-green-600"
                        : "border-[var(--border-subtle)]"
                    }`}
                  >
                    <Banknote className="h-4 w-4" /> Cash on Delivery
                  </button>
                </div>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={handleInitiateCheckout}
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-orange-600 to-orange-500 hover:from-orange-700 hover:to-orange-600 text-white font-extrabold text-sm shadow-lg shadow-orange-600/25 cursor-pointer disabled:opacity-50"
              >
                {busy
                  ? "Preparing Secure Session..."
                  : paymentMethod === "razorpay"
                  ? `Continue to Razorpay · ₹${liveTotal.toFixed(2)}`
                  : `Place COD Order · ₹${liveTotal.toFixed(2)}`}
              </button>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
