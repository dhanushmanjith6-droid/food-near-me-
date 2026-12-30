import crypto from "node:crypto";
import { getDb, generateId } from "./db";
import { createHmacSha256, verifyHmacSha256 } from "./security";

const TEST_MODE_SECRET = "rzp_test_secret_foodnearme_sandbox_key";

export function isRazorpayLiveConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
}

export function getRazorpayPublicConfig(): {
  mode: "live" | "test_mode";
  keyId: string;
} {
  if (isRazorpayLiveConfigured()) {
    return {
      mode: "live",
      keyId: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID!,
    };
  }
  return {
    mode: "test_mode",
    keyId: "rzp_test_foodnearme_demo",
  };
}

function getActiveRazorpaySecret(): string {
  return process.env.RAZORPAY_KEY_SECRET || TEST_MODE_SECRET;
}

/**
 * Create a single payment intent per order using an idempotency key so customers
 * are NEVER charged twice even if a delivery request fails and retries.
 */
export async function createPaymentOrder(params: {
  orderId: string;
  customerId: string;
  amountInr: number;
  method: "razorpay" | "cod";
}): Promise<{
  paymentId: string;
  providerOrderId: string;
  amountPaise: number;
  currency: "INR";
  mode: "test_mode" | "live";
  keyId: string;
  alreadyExists: boolean;
}> {
  const db = getDb();
  const idempotencyKey = `pay_order_${params.orderId}`;

  // Guard: never create duplicate payment records for the same order!
  const existing = db
    .prepare("SELECT * FROM payments WHERE order_id = ? OR idempotency_key = ?")
    .get(params.orderId, idempotencyKey) as
    | {
        id: string;
        provider_order_id: string;
        amount: number;
        mode: "test_mode" | "live";
      }
    | undefined;

  const pubCfg = getRazorpayPublicConfig();

  if (existing) {
    return {
      paymentId: existing.id,
      providerOrderId: existing.provider_order_id || `cod_${params.orderId}`,
      amountPaise: Math.round(existing.amount * 100),
      currency: "INR",
      mode: existing.mode,
      keyId: pubCfg.keyId,
      alreadyExists: true,
    };
  }

  const paymentId = generateId("pay");
  const amountPaise = Math.round(params.amountInr * 100);

  if (params.method === "cod") {
    const codOrderId = `cod_${params.orderId.slice(-10)}_${Date.now()}`;
    db.prepare(`
      INSERT INTO payments (id, order_id, customer_id, provider, provider_order_id, signature_verified, amount, currency, status, idempotency_key, mode)
      VALUES (?, ?, ?, 'cod', ?, 1, ?, 'INR', 'cod_pending', ?, ?)
    `).run(paymentId, params.orderId, params.customerId, codOrderId, params.amountInr, idempotencyKey, pubCfg.mode);

    return {
      paymentId,
      providerOrderId: codOrderId,
      amountPaise,
      currency: "INR",
      mode: pubCfg.mode,
      keyId: pubCfg.keyId,
      alreadyExists: false,
    };
  }

  let razorpayOrderId = `order_test_${crypto.randomBytes(6).toString("hex")}`;
  let mode: "live" | "test_mode" = "test_mode";

  if (isRazorpayLiveConfigured()) {
    // Call real Razorpay Orders API on server side — secret key never leaves backend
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
        amount: amountPaise,
        currency: "INR",
        receipt: params.orderId.slice(0, 40),
        notes: { foodnearme_order_id: params.orderId },
      }),
    });

    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`Razorpay order creation failed (${resp.status}): ${errText}`);
    }
    const data = (await resp.json()) as { id: string };
    razorpayOrderId = data.id;
    mode = "live";
  }

  db.prepare(`
    INSERT INTO payments (id, order_id, customer_id, provider, provider_order_id, signature_verified, amount, currency, status, idempotency_key, mode)
    VALUES (?, ?, ?, 'razorpay', ?, 0, ?, 'INR', 'created', ?, ?)
  `).run(paymentId, params.orderId, params.customerId, razorpayOrderId, params.amountInr, idempotencyKey, mode);

  return {
    paymentId,
    providerOrderId: razorpayOrderId,
    amountPaise,
    currency: "INR",
    mode,
    keyId: pubCfg.keyId,
    alreadyExists: false,
  };
}

/**
 * Generates an authentic Razorpay HMAC-SHA256 test signature ONLY when running in explicit test_mode.
 * Used by the built-in Razorpay Test Checkout modal so server-side signature verification
 * runs the exact same cryptographic verification path as production.
 */
export function generateTestModePaymentSignature(
  providerOrderId: string,
  providerPaymentId: string
): string {
  if (isRazorpayLiveConfigured()) {
    throw new Error("Test signature generator is disabled when live Razorpay keys are configured.");
  }
  return createHmacSha256(`${providerOrderId}|${providerPaymentId}`, getActiveRazorpaySecret());
}

/**
 * Server-side payment verification (never trusts client payment status blindly).
 */
export function verifyRazorpayPaymentOnServer(params: {
  orderId: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}): { verified: boolean; reason?: string } {
  const db = getDb();
  const payment = db
    .prepare("SELECT * FROM payments WHERE order_id = ? AND provider_order_id = ?")
    .get(params.orderId, params.razorpayOrderId) as
    | { id: string; status: string }
    | undefined;

  if (!payment) {
    return { verified: false, reason: "Payment order mismatch or not found." };
  }

  const payload = `${params.razorpayOrderId}|${params.razorpayPaymentId}`;
  const isValid = verifyHmacSha256(payload, params.razorpaySignature, getActiveRazorpaySecret());

  if (!isValid) {
    db.prepare(
      "UPDATE payments SET status = 'failed', signature_verified = 0, updated_at = datetime('now') WHERE id = ?"
    ).run(payment.id);
    db.prepare(
      "UPDATE orders SET payment_status = 'failed', updated_at = datetime('now') WHERE id = ?"
    ).run(params.orderId);
    return { verified: false, reason: "Invalid Razorpay HMAC-SHA256 signature." };
  }

  db.prepare(`
    UPDATE payments
    SET provider_payment_id = ?, signature_verified = 1, status = 'captured', updated_at = datetime('now')
    WHERE id = ?
  `).run(params.razorpayPaymentId, payment.id);

  db.prepare(`
    UPDATE orders
    SET payment_status = 'paid', updated_at = datetime('now')
    WHERE id = ?
  `).run(params.orderId);

  return { verified: true };
}

export function verifyRazorpayWebhookSignature(rawBody: string, signatureHeader: string | null): boolean {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET || TEST_MODE_SECRET;
  return verifyHmacSha256(rawBody, signatureHeader, secret);
}
