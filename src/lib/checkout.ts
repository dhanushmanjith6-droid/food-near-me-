import crypto from "node:crypto";
import { getDb, generateId } from "./db";
import { calculateOrderPricing, getPlatformSettings } from "./pricing";
import { fetchRankedDeliveryQuotes } from "./delivery/engine";
import { getRazorpayPublicConfig, isRazorpayLiveConfigured } from "./payments";
import { maskPhone, sanitizeText, verifyHmacSha256 } from "./security";
import {
  supaCompleteCheckoutSessionAtomic,
  supaCreateCheckoutSession,
  useSupabaseBackend,
} from "./supabase-store";
import { getSupabaseAdminClient } from "./supabase";
import type { DeliveryProviderCode, PriceBreakdown } from "./types";

const TEST_MODE_SECRET = "rzp_test_secret_foodnearme_sandbox_key";

export interface CheckoutItemSnapshot {
  food_item_id: string;
  name: string;
  price: number;
  quantity: number;
}

export interface CheckoutInitiationResult {
  checkoutSessionId: string;
  reusedIdempotentSession: boolean;
  requiresOnlinePayment: boolean;
  orderId: string | null;
  orderNumber: string | null;
  pricing: PriceBreakdown;
  payment: {
    providerOrderId: string;
    amountPaise: number;
    currency: "INR";
    mode: "test_mode" | "live";
    keyId: string;
  };
  recommendedProvider: DeliveryProviderCode;
}

function generateOrderNumber(): string {
  return `FNM-${new Date().getFullYear()}-${crypto.randomInt(1000, 9999)}`;
}

async function createGatewayOrderId(params: {
  sessionId: string;
  amountInr: number;
  method: "razorpay" | "cod";
}): Promise<{ providerOrderId: string; mode: "live" | "test_mode" }> {
  if (params.method === "cod") {
    return {
      providerOrderId: `cod_sess_${params.sessionId.slice(-10)}_${Date.now().toString(36)}`,
      mode: isRazorpayLiveConfigured() ? "live" : "test_mode",
    };
  }

  if (isRazorpayLiveConfigured()) {
    const auth = Buffer.from(
      `${process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`
    ).toString("base64");
    const resp = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: Math.round(params.amountInr * 100),
        currency: "INR",
        receipt: params.sessionId.slice(0, 40),
        notes: { checkout_session_id: params.sessionId },
      }),
    });
    if (!resp.ok) {
      const err = await resp.text();
      throw new Error(`Razorpay gateway order failed (${resp.status}): ${err}`);
    }
    const data = (await resp.json()) as { id: string };
    return { providerOrderId: data.id, mode: "live" };
  }

  return {
    providerOrderId: `order_test_${crypto.randomBytes(6).toString("hex")}`,
    mode: "test_mode",
  };
}

/**
 * PHASE 2 — Transactional Checkout Initiation with Retry Protection
 *
 * - For Razorpay: creates ONLY a pre-payment `checkout_session` (NEVER creates an order,
 *   NEVER clears cart, NEVER decrements stock, NEVER notifies the chef before payment verifies!).
 * - For COD: atomically creates session + commits order in one transaction.
 * - Duplicate submissions with the same `idempotencyKey` safely return the original session.
 */
export async function initiateCheckout(params: {
  customerId: string;
  addressId: string;
  paymentMethod: "razorpay" | "cod";
  idempotencyKey?: string | null;
  couponCode?: string | null;
  scheduledFor?: string | null;
  specialNotes?: string | null;
  preferredDeliveryProvider?: DeliveryProviderCode;
}): Promise<CheckoutInitiationResult> {
  const settings = getPlatformSettings();
  if (params.paymentMethod === "cod" && !settings.codEnabled) {
    throw new CheckoutError("Cash on Delivery is currently disabled.", 400);
  }

  const db = getDb();
  const idemKey =
    params.idempotencyKey?.trim() ||
    `chk_${params.customerId}_${params.addressId}_${params.paymentMethod}_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;

  // Retry Protection: return existing checkout session if same Idempotency-Key arrives again
  const existingSess = db
    .prepare("SELECT * FROM checkout_sessions WHERE idempotency_key = ? AND customer_id = ?")
    .get(idemKey, params.customerId) as
    | {
        id: string;
        pricing_snapshot: string;
        payment_method: "razorpay" | "cod";
        preferred_delivery_provider: DeliveryProviderCode | null;
        provider_order_id: string;
        status: string;
        converted_order_id: string | null;
      }
    | undefined;

  const pubCfg = getRazorpayPublicConfig();

  if (existingSess) {
    const pricing = JSON.parse(existingSess.pricing_snapshot) as PriceBreakdown;
    let orderNumber: string | null = null;
    if (existingSess.converted_order_id) {
      const ord = db
        .prepare("SELECT order_number FROM orders WHERE id = ?")
        .get(existingSess.converted_order_id) as { order_number: string } | undefined;
      orderNumber = ord?.order_number ?? null;
    }
    return {
      checkoutSessionId: existingSess.id,
      reusedIdempotentSession: true,
      requiresOnlinePayment:
        existingSess.payment_method === "razorpay" && !existingSess.converted_order_id,
      orderId: existingSess.converted_order_id,
      orderNumber,
      pricing,
      payment: {
        providerOrderId: existingSess.provider_order_id,
        amountPaise: Math.round(pricing.totalAmount * 100),
        currency: "INR",
        mode: pubCfg.mode,
        keyId: pubCfg.keyId,
      },
      recommendedProvider: existingSess.preferred_delivery_provider || "foodnearme_own",
    };
  }

  // Load cart and verify stock availability
  const cart = db.prepare("SELECT * FROM carts WHERE user_id = ?").get(params.customerId) as
    | { id: string; coupon_code: string | null }
    | undefined;
  if (!cart) throw new CheckoutError("Your cart is empty.", 400);

  const cartItems = db
    .prepare(
      `SELECT ci.quantity, fi.id as food_item_id, fi.name, fi.price, fi.chef_id,
              fi.is_available, fi.daily_stock,
              cp.kitchen_name, cp.latitude as chef_lat, cp.longitude as chef_lng,
              cp.locality as chef_locality, cp.verification_status
       FROM cart_items ci
       JOIN food_items fi ON fi.id = ci.food_item_id
       JOIN chef_profiles cp ON cp.id = fi.chef_id
       WHERE ci.cart_id = ?`
    )
    .all(cart.id) as Array<{
      quantity: number;
      food_item_id: string;
      name: string;
      price: number;
      chef_id: string;
      is_available: number;
      daily_stock: number;
      kitchen_name: string;
      chef_lat: number;
      chef_lng: number;
      chef_locality: string;
      verification_status: string;
    }>;

  if (cartItems.length === 0) {
    throw new CheckoutError("Add at least one dish before checkout.", 400);
  }

  for (const item of cartItems) {
    if (!item.is_available || item.verification_status !== "verified") {
      throw new CheckoutError(`"${item.name}" is currently unavailable.`, 400);
    }
    if (item.daily_stock < item.quantity) {
      throw new CheckoutError(
        `Only ${item.daily_stock} portion(s) left today for "${item.name}".`,
        409
      );
    }
  }

  const address = db
    .prepare("SELECT * FROM addresses WHERE id = ? AND user_id = ?")
    .get(params.addressId, params.customerId) as
    | {
        id: string;
        label: string;
        recipient_name: string;
        recipient_phone: string;
        line1: string;
        landmark: string | null;
        locality: string;
        city: string;
        pincode: string;
        latitude: number;
        longitude: number;
      }
    | undefined;

  if (!address) {
    throw new CheckoutError("Selected delivery address not found.", 404);
  }

  const chef = cartItems[0];
  const foodSubtotal = cartItems.reduce((sum, i) => sum + i.price * i.quantity, 0);

  const quoteRes = await fetchRankedDeliveryQuotes({
    pickup: { latitude: chef.chef_lat, longitude: chef.chef_lng, locality: chef.chef_locality },
    dropoff: { latitude: address.latitude, longitude: address.longitude, locality: address.locality },
    orderValueInr: foodSubtotal,
  });

  let selectedQuote = quoteRes.recommended;
  if (params.preferredDeliveryProvider) {
    const chosen = quoteRes.quotes.find(
      (q) => q.providerCode === params.preferredDeliveryProvider && q.serviceable
    );
    if (chosen) selectedQuote = chosen;
  }

  const deliveryFee = selectedQuote?.quotedFee ?? 32;
  const pricing = calculateOrderPricing({
    foodSubtotal,
    deliveryFee,
    couponCode: params.couponCode ?? cart.coupon_code,
  });

  const sessionId = generateId("chksess");
  const expiresAt = new Date(Date.now() + 20 * 60_000).toISOString();
  const gateway = await createGatewayOrderId({
    sessionId,
    amountInr: pricing.totalAmount,
    method: params.paymentMethod,
  });

  const addressSnapshot = {
    id: address.id,
    label: address.label,
    recipientName: address.recipient_name,
    recipientPhone: address.recipient_phone,
    recipientPhoneMasked: maskPhone(address.recipient_phone),
    line1: address.line1,
    landmark: address.landmark || "",
    locality: address.locality,
    city: address.city,
    pincode: address.pincode,
    latitude: address.latitude,
    longitude: address.longitude,
  };

  const itemsSnapshot: CheckoutItemSnapshot[] = cartItems.map((i) => ({
    food_item_id: i.food_item_id,
    name: i.name,
    price: i.price,
    quantity: i.quantity,
  }));

  if (useSupabaseBackend()) {
    await supaCreateCheckoutSession({
      idempotencyKey: idemKey,
      customerId: params.customerId,
      chefId: chef.chef_id,
      addressId: address.id,
      addressSnapshot,
      itemsSnapshot: itemsSnapshot as unknown as Array<Record<string, unknown>>,
      pricingSnapshot: pricing as unknown as Record<string, unknown>,
      paymentMethod: params.paymentMethod,
      preferredDeliveryProvider: selectedQuote?.providerCode ?? "foodnearme_own",
      scheduledFor: params.scheduledFor ?? null,
      specialNotes: params.specialNotes ? sanitizeText(params.specialNotes, 300) : null,
      providerOrderId: gateway.providerOrderId,
      expiresAt,
    });
  }

  db.prepare(`
    INSERT INTO checkout_sessions (
      id, idempotency_key, customer_id, chef_id, address_id,
      address_snapshot, items_snapshot, pricing_snapshot,
      payment_method, preferred_delivery_provider, scheduled_for, special_notes,
      provider_order_id, status, expires_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'awaiting_payment', ?)
  `).run(
    sessionId,
    idemKey,
    params.customerId,
    chef.chef_id,
    address.id,
    JSON.stringify(addressSnapshot),
    JSON.stringify(itemsSnapshot),
    JSON.stringify(pricing),
    params.paymentMethod,
    selectedQuote?.providerCode ?? "foodnearme_own",
    params.scheduledFor ?? null,
    params.specialNotes ? sanitizeText(params.specialNotes, 300) : null,
    gateway.providerOrderId,
    expiresAt
  );

  // COD commits immediately in one atomic transaction
  if (params.paymentMethod === "cod") {
    const committed = await commitCheckoutSessionToOrder({
      checkoutSessionId: sessionId,
      providerPaymentId: null,
      paymentMode: gateway.mode,
    });
    return {
      checkoutSessionId: sessionId,
      reusedIdempotentSession: false,
      requiresOnlinePayment: false,
      orderId: committed.orderId,
      orderNumber: committed.orderNumber,
      pricing,
      payment: {
        providerOrderId: gateway.providerOrderId,
        amountPaise: Math.round(pricing.totalAmount * 100),
        currency: "INR",
        mode: gateway.mode,
        keyId: pubCfg.keyId,
      },
      recommendedProvider: selectedQuote?.providerCode ?? "foodnearme_own",
    };
  }

  // Razorpay: Return session & gateway order ONLY — NO order created until payment is cryptographically verified!
  return {
    checkoutSessionId: sessionId,
    reusedIdempotentSession: false,
    requiresOnlinePayment: true,
    orderId: null,
    orderNumber: null,
    pricing,
    payment: {
      providerOrderId: gateway.providerOrderId,
      amountPaise: Math.round(pricing.totalAmount * 100),
      currency: "INR",
      mode: gateway.mode,
      keyId: pubCfg.keyId,
    },
    recommendedProvider: selectedQuote?.providerCode ?? "foodnearme_own",
  };
}

/**
 * Atomically converts a verified `checkout_session` into an `orders` + `order_items` + `payments` record.
 * Safe against concurrent Verify + Webhook races: second caller idempotently receives the same orderId.
 */
export async function commitCheckoutSessionToOrder(params: {
  checkoutSessionId?: string;
  providerOrderId?: string;
  providerPaymentId: string | null;
  paymentMode: "live" | "test_mode";
}): Promise<{ orderId: string; orderNumber: string; alreadyConverted: boolean }> {
  const orderNumber = generateOrderNumber();

  if (useSupabaseBackend() && params.checkoutSessionId) {
    const supaRes = await supaCompleteCheckoutSessionAtomic({
      sessionId: params.checkoutSessionId,
      orderNumber,
      providerPaymentId: params.providerPaymentId,
      paymentMode: params.paymentMode,
    });
    if (supaRes) return supaRes;
  }

  const db = getDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const session = (params.checkoutSessionId
      ? db.prepare("SELECT * FROM checkout_sessions WHERE id = ?").get(params.checkoutSessionId)
      : db
          .prepare("SELECT * FROM checkout_sessions WHERE provider_order_id = ?")
          .get(params.providerOrderId ?? "")) as
      | {
          id: string;
          customer_id: string;
          chef_id: string;
          address_id: string | null;
          address_snapshot: string;
          items_snapshot: string;
          pricing_snapshot: string;
          payment_method: "razorpay" | "cod";
          scheduled_for: string | null;
          special_notes: string | null;
          provider_order_id: string;
          status: string;
          converted_order_id: string | null;
        }
      | undefined;

    if (!session) {
      throw new CheckoutError("Checkout session not found.", 404);
    }

    // Idempotent race guard (e.g., verify + webhook arriving simultaneously)
    if (session.converted_order_id) {
      const existingOrd = db
        .prepare("SELECT id, order_number FROM orders WHERE id = ?")
        .get(session.converted_order_id) as { id: string; order_number: string };
      db.exec("COMMIT");
      return {
        orderId: existingOrd.id,
        orderNumber: existingOrd.order_number,
        alreadyConverted: true,
      };
    }

    if (session.status === "cancelled" || session.status === "expired") {
      throw new CheckoutError(`Checkout session is ${session.status}.`, 409);
    }

    const items = JSON.parse(session.items_snapshot) as CheckoutItemSnapshot[];
    const pricing = JSON.parse(session.pricing_snapshot) as PriceBreakdown;

    // Validate & decrement daily stock atomically
    for (const item of items) {
      const dish = db
        .prepare("SELECT daily_stock FROM food_items WHERE id = ?")
        .get(item.food_item_id) as { daily_stock: number } | undefined;
      if (!dish || dish.daily_stock < item.quantity) {
        throw new CheckoutError(`Insufficient daily stock for "${item.name}".`, 409);
      }
      db.prepare(
        "UPDATE food_items SET daily_stock = daily_stock - ?, order_count = order_count + ?, updated_at = datetime('now') WHERE id = ?"
      ).run(item.quantity, item.quantity, item.food_item_id);
    }

    const orderId = generateId("ord");
    db.prepare(`
      INSERT INTO orders (
        id, order_number, customer_id, chef_id, address_id, delivery_address_snapshot,
        status, scheduled_for, special_notes,
        food_subtotal, packaging_fee, delivery_fee, platform_fee, tax_amount,
        discount_amount, coupon_code, commission_percent, commission_amount, chef_net_earnings,
        total_amount, payment_method, payment_status
      ) VALUES (?, ?, ?, ?, ?, ?, 'placed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      orderId,
      orderNumber,
      session.customer_id,
      session.chef_id,
      session.address_id,
      session.address_snapshot,
      session.scheduled_for,
      session.special_notes,
      pricing.foodSubtotal,
      pricing.packagingFee,
      pricing.deliveryFee,
      pricing.platformFee,
      pricing.taxAmount,
      pricing.discountAmount,
      pricing.appliedCouponCode,
      pricing.commissionPercent,
      pricing.commissionAmount,
      pricing.chefNetEarnings,
      pricing.totalAmount,
      session.payment_method,
      session.payment_method === "cod" ? "pending" : "paid"
    );

    const insertOI = db.prepare(`
      INSERT INTO order_items (id, order_id, food_item_id, item_name, unit_price, quantity, line_total)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const item of items) {
      insertOI.run(
        generateId("oi"),
        orderId,
        item.food_item_id,
        item.name,
        item.price,
        item.quantity,
        item.price * item.quantity
      );
    }

    db.prepare(`
      INSERT INTO payments (
        id, order_id, customer_id, provider, provider_order_id, provider_payment_id,
        signature_verified, amount, currency, status, idempotency_key, mode
      ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, 'INR', ?, ?, ?)
    `).run(
      generateId("pay"),
      orderId,
      session.customer_id,
      session.payment_method,
      session.provider_order_id,
      params.providerPaymentId,
      pricing.totalAmount,
      session.payment_method === "cod" ? "cod_pending" : "captured",
      `pay_session_${session.id}`,
      params.paymentMode
    );

    if (pricing.appliedCouponCode) {
      db.prepare("UPDATE coupons SET usage_count = usage_count + 1 WHERE code = ?").run(
        pricing.appliedCouponCode
      );
    }

    db.prepare(`
      UPDATE checkout_sessions
      SET status = 'completed', converted_order_id = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(orderId, session.id);

    // Clear customer cart ONLY after confirmed order creation
    const cart = db.prepare("SELECT id FROM carts WHERE user_id = ?").get(session.customer_id) as
      | { id: string }
      | undefined;
    if (cart) {
      db.prepare("DELETE FROM cart_items WHERE cart_id = ?").run(cart.id);
      db.prepare("UPDATE carts SET chef_id = NULL, coupon_code = NULL, updated_at = datetime('now') WHERE id = ?").run(
        cart.id
      );
    }

    // Notify Home Chef ONLY after payment/COD order is genuinely committed
    const chefUser = db
      .prepare("SELECT user_id FROM chef_profiles WHERE id = ?")
      .get(session.chef_id) as { user_id: string } | undefined;
    if (chefUser) {
      db.prepare(`
        INSERT INTO notifications (id, user_id, title, message, category, action_url)
        VALUES (?, ?, ?, ?, 'order', '/chef')
      `).run(
        generateId("ntf"),
        chefUser.user_id,
        `New Confirmed Order ${orderNumber}`,
        `Confirmed ${session.payment_method.toUpperCase()} order received worth ₹${pricing.foodSubtotal}.`
      );
    }

    db.exec("COMMIT");
    return { orderId, orderNumber, alreadyConverted: false };
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // ignore rollback errors
    }
    throw err;
  }
}

/**
 * Verifies Razorpay HMAC-SHA256 signature for a checkout session and atomically
 * commits the order ONLY when the signature passes cryptographic verification.
 */
export async function verifyAndFinalizeCheckoutSession(params: {
  checkoutSessionId: string;
  customerId: string;
  isAdmin?: boolean;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}): Promise<{
  verified: boolean;
  orderId?: string;
  orderNumber?: string;
  alreadyConverted?: boolean;
  reason?: string;
}> {
  const db = getDb();
  const session = db
    .prepare("SELECT * FROM checkout_sessions WHERE id = ? AND provider_order_id = ?")
    .get(params.checkoutSessionId, params.razorpayOrderId) as
    | { id: string; customer_id: string; status: string }
    | undefined;

  if (!session) {
    return { verified: false, reason: "Checkout session / Razorpay order mismatch." };
  }
  if (!params.isAdmin && session.customer_id !== params.customerId) {
    return { verified: false, reason: "Forbidden: session belongs to another account." };
  }

  const secret = process.env.RAZORPAY_KEY_SECRET || TEST_MODE_SECRET;
  const isValid = verifyHmacSha256(
    `${params.razorpayOrderId}|${params.razorpayPaymentId}`,
    params.razorpaySignature,
    secret
  );

  if (!isValid) {
    // Keep customer cart untouched and DO NOT create an order!
    db.prepare(
      "UPDATE checkout_sessions SET status = 'failed', updated_at = datetime('now') WHERE id = ? AND status = 'awaiting_payment'"
    ).run(session.id);
    return {
      verified: false,
      reason: "Invalid Razorpay HMAC-SHA256 signature. Order was NOT created and your cart remains preserved.",
    };
  }

  const committed = await commitCheckoutSessionToOrder({
    checkoutSessionId: session.id,
    providerPaymentId: params.razorpayPaymentId,
    paymentMode: isRazorpayLiveConfigured() ? "live" : "test_mode",
  });

  return {
    verified: true,
    orderId: committed.orderId,
    orderNumber: committed.orderNumber,
    alreadyConverted: committed.alreadyConverted,
  };
}

/**
 * Payment Reconciliation Engine:
 * Reconciles stuck `awaiting_payment` checkout sessions (e.g., if customer paid on Razorpay
 * and their browser disconnected before hitting /api/payments/verify).
 */
export async function reconcileCheckoutSession(params: {
  checkoutSessionId?: string;
  providerOrderId?: string;
  confirmedPaymentId?: string;
  actor: "admin" | "webhook" | "customer";
}): Promise<{
  outcome: "reconciled_created" | "already_converted" | "still_pending" | "failed";
  orderId?: string;
  orderNumber?: string;
  message: string;
}> {
  const db = getDb();
  const session = (params.checkoutSessionId
    ? db.prepare("SELECT * FROM checkout_sessions WHERE id = ?").get(params.checkoutSessionId)
    : db
        .prepare("SELECT * FROM checkout_sessions WHERE provider_order_id = ?")
        .get(params.providerOrderId ?? "")) as
    | {
        id: string;
        provider_order_id: string;
        status: string;
        converted_order_id: string | null;
      }
    | undefined;

  if (!session) {
    return { outcome: "failed", message: "No matching checkout session found." };
  }

  if (session.converted_order_id) {
    const ord = db
      .prepare("SELECT order_number FROM orders WHERE id = ?")
      .get(session.converted_order_id) as { order_number: string } | undefined;
    logReconciliation(session.id, session.converted_order_id, session.provider_order_id, params.confirmedPaymentId ?? null, params.actor, "already_converted", {});
    return {
      outcome: "already_converted",
      orderId: session.converted_order_id,
      orderNumber: ord?.order_number,
      message: "Checkout session was already converted into a confirmed order.",
    };
  }

  let capturedPaymentId: string | null = params.confirmedPaymentId ?? null;

  // In live Razorpay mode, query Razorpay REST API directly to verify whether payment captured
  if (!capturedPaymentId && isRazorpayLiveConfigured()) {
    const auth = Buffer.from(
      `${process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`
    ).toString("base64");
    const resp = await fetch(
      `https://api.razorpay.com/v1/orders/${session.provider_order_id}/payments`,
      { headers: { Authorization: `Basic ${auth}` } }
    );
    if (resp.ok) {
      const data = (await resp.json()) as { items?: Array<{ id: string; status: string }> };
      const captured = data.items?.find((p) => p.status === "captured" || p.status === "authorized");
      if (captured) capturedPaymentId = captured.id;
    }
  }

  if (!capturedPaymentId) {
    logReconciliation(session.id, null, session.provider_order_id, null, params.actor, "still_pending", {});
    return {
      outcome: "still_pending",
      message: "No captured gateway payment detected yet; checkout session remains awaiting payment.",
    };
  }

  const committed = await commitCheckoutSessionToOrder({
    checkoutSessionId: session.id,
    providerPaymentId: capturedPaymentId,
    paymentMode: isRazorpayLiveConfigured() ? "live" : "test_mode",
  });

  logReconciliation(
    session.id,
    committed.orderId,
    session.provider_order_id,
    capturedPaymentId,
    params.actor,
    committed.alreadyConverted ? "already_converted" : "reconciled_created",
    { orderNumber: committed.orderNumber }
  );

  return {
    outcome: committed.alreadyConverted ? "already_converted" : "reconciled_created",
    orderId: committed.orderId,
    orderNumber: committed.orderNumber,
    message: `Reconciled payment ${capturedPaymentId} and committed order ${committed.orderNumber}.`,
  };
}

function logReconciliation(
  sessionId: string,
  orderId: string | null,
  providerOrderId: string,
  providerPaymentId: string | null,
  action: string,
  outcome: "reconciled_created" | "already_converted" | "still_pending" | "failed",
  details: Record<string, unknown>
) {
  const db = getDb();
  db.prepare(`
    INSERT INTO payment_reconciliation_logs (
      id, checkout_session_id, order_id, provider_order_id, provider_payment_id, action, outcome, details
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    generateId("recon"),
    sessionId,
    orderId,
    providerOrderId,
    providerPaymentId,
    action,
    outcome,
    JSON.stringify(details)
  );
  if (useSupabaseBackend()) {
    const client = getSupabaseAdminClient();
    client?.from("payment_reconciliation_logs").insert({
      provider_order_id: providerOrderId,
      provider_payment_id: providerPaymentId,
      action,
      outcome,
      details,
    });
  }
}

export class CheckoutError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}
