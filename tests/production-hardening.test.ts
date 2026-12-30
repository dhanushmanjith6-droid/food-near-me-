import test, { afterEach, beforeEach, describe } from "node:test";
import assert from "node:assert/strict";
import { getDb, resetDbConnection, generateId } from "../src/lib/db";
import {
  assertDatabaseConfiguredForProduction,
  getRequiredEncryptionSecret,
  getRequiredSessionSecret,
  isDemoSeedingAllowed,
  isOtpPreviewAllowed,
} from "../src/lib/env";
import { encryptSecret, signSessionToken } from "../src/lib/security";
import { issueOtpCode, verifyOtpCode } from "../src/lib/auth";
import {
  initiateCheckout,
  reconcileCheckoutSession,
  verifyAndFinalizeCheckoutSession,
} from "../src/lib/checkout";
import { generateTestModePaymentSignature } from "../src/lib/payments";
import { getPersonalizedRecommendations } from "../src/lib/ai";

describe("FoodNearMe Production Hardening & Phases 1-5 Verification", () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    process.env.FOODNEARME_DB_PATH = ":memory:";
    delete process.env.APP_ENV_MODE;
    delete process.env.SESSION_SECRET;
    delete process.env.CREDENTIALS_ENCRYPTION_KEY;
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.MSG91_AUTH_KEY;
    delete process.env.TWILIO_ACCOUNT_SID;
    delete process.env.RESEND_API_KEY;
    resetDbConnection();
    getDb(":memory:");
  });

  afterEach(() => {
    for (const k of Object.keys(process.env)) {
      if (!(k in savedEnv)) delete process.env[k];
    }
    Object.assign(process.env, savedEnv);
    resetDbConnection();
  });

  test("1. Production enforces strong SESSION_SECRET, CREDENTIALS_ENCRYPTION_KEY & PostgreSQL DB", () => {
    process.env.APP_ENV_MODE = "production";

    assert.throws(() => getRequiredSessionSecret(), /SECURITY_CONFIG_ERROR/);
    assert.throws(() => signSessionToken("usr_1", "customer"), /SECURITY_CONFIG_ERROR/);
    assert.throws(() => getRequiredEncryptionSecret(), /SECURITY_CONFIG_ERROR/);
    assert.throws(() => encryptSecret("secret"), /SECURITY_CONFIG_ERROR/);
    assert.throws(() => assertDatabaseConfiguredForProduction(), /DATABASE_CONFIG_ERROR/);

    // Placeholder secrets must also be rejected
    process.env.SESSION_SECRET = "replace-with-64-char-random-hex-in-production";
    assert.throws(() => getRequiredSessionSecret(), /SECURITY_CONFIG_ERROR/);

    // Strong random secrets succeed
    process.env.SESSION_SECRET = "a9f8c7d6e5b4a3928170f6e5d4c3b2a1908f7e6d5c4b3a291807f6e5d4c3b2a1";
    process.env.CREDENTIALS_ENCRYPTION_KEY = "1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef";
    const token = signSessionToken("usr_1", "admin");
    assert.ok(token.includes("."));
    const enc = encryptSecret("live_api_token");
    assert.ok(enc.ciphertext.length > 0);
  });

  test("2. OTP previews are strictly disabled in production & OTP lockout blocks brute-force", async () => {
    // Development OTP hashes code and enforces 5-attempt lockout
    const devOtp = await issueOtpCode("+919848000002");
    assert.equal(devOtp.delivered, true);
    assert.equal(devOtp.devOtpPreview?.length, 6);

    const db = getDb();
    const storedRow = db.prepare("SELECT code_hash FROM otp_codes WHERE id = ?").get(devOtp.otpId) as {
      code_hash: string;
    };
    assert.notEqual(storedRow.code_hash, devOtp.devOtpPreview, "OTP must be hashed, never plaintext");

    // 5 failed attempts lock out the code even if the 6th attempt is correct
    for (let i = 0; i < 5; i++) {
      assert.equal(await verifyOtpCode("+919848000002", "000000"), false);
    }
    assert.equal(await verifyOtpCode("+919848000002", devOtp.devOtpPreview!), false);

    // Production without SMS/Email credentials refuses to leak preview
    process.env.APP_ENV_MODE = "production";
    process.env.SESSION_SECRET = "a9f8c7d6e5b4a3928170f6e5d4c3b2a1908f7e6d5c4b3a291807f6e5d4c3b2a1";
    assert.equal(isOtpPreviewAllowed(), false);

    const prodOtp = await issueOtpCode("+919848000002");
    assert.equal(prodOtp.delivered, false);
    assert.equal(prodOtp.devOtpPreview, undefined);
    assert.ok(prodOtp.error?.includes("SMS_PROVIDER_NOT_CONFIGURED"));
  });

  test("3. Demo accounts are NEVER seeded in production", () => {
    process.env.APP_ENV_MODE = "production";
    assert.equal(isDemoSeedingAllowed(), false);

    resetDbConnection();
    const db = getDb(":memory:");
    const userCount = db.prepare("SELECT COUNT(*) as c FROM users").get() as { c: number };
    const settingsCount = db.prepare("SELECT COUNT(*) as c FROM platform_settings").get() as { c: number };
    const provCount = db.prepare("SELECT COUNT(*) as c FROM delivery_providers").get() as { c: number };

    assert.equal(userCount.c, 0, "Zero demo users may exist in production seed");
    assert.ok(settingsCount.c >= 6, "Reference platform settings still seeded");
    assert.equal(provCount.c, 6, "Reference delivery providers still seeded");
  });

  test("4. Transactional checkout never creates orders before payment completes + idempotency & reconciliation", async () => {
    const db = getDb();
    // Seed customer cart with 2x Andhra Thali
    const cartId = generateId("cart");
    db.prepare("INSERT INTO carts (id, user_id, chef_id) VALUES (?, 'usr_cust_01', 'chef_lakshmi_01')").run(cartId);
    db.prepare("INSERT INTO cart_items (id, cart_id, food_item_id, quantity) VALUES (?, ?, 'dish_andhra_thali', 2)").run(
      generateId("ci"),
      cartId
    );

    const ordersBefore = (db.prepare("SELECT COUNT(*) as c FROM orders").get() as { c: number }).c;
    const stockBefore = (
      db.prepare("SELECT daily_stock FROM food_items WHERE id = 'dish_andhra_thali'").get() as {
        daily_stock: number;
      }
    ).daily_stock;

    // Step A: Initiate Razorpay checkout — MUST NOT create order or clear cart or decrement stock!
    const idemKey = "idem_checkout_retry_001";
    const init1 = await initiateCheckout({
      customerId: "usr_cust_01",
      addressId: "addr_cust_01",
      paymentMethod: "razorpay",
      idempotencyKey: idemKey,
      couponCode: "HOME50",
    });
    assert.equal(init1.requiresOnlinePayment, true);
    assert.equal(init1.orderId, null);

    const ordersAfterInit = (db.prepare("SELECT COUNT(*) as c FROM orders").get() as { c: number }).c;
    const cartCountAfterInit = (db.prepare("SELECT COUNT(*) as c FROM cart_items WHERE cart_id = ?").get(cartId) as { c: number }).c;
    const stockAfterInit = (
      db.prepare("SELECT daily_stock FROM food_items WHERE id = 'dish_andhra_thali'").get() as { daily_stock: number }
    ).daily_stock;

    assert.equal(ordersAfterInit, ordersBefore, "No order row before payment completes");
    assert.equal(cartCountAfterInit, 1, "Cart must remain preserved until payment completes");
    assert.equal(stockAfterInit, stockBefore, "Stock must not decrement before payment completes");

    // Step B: Retry protection — duplicate submission with same Idempotency-Key returns same session
    const initRetry = await initiateCheckout({
      customerId: "usr_cust_01",
      addressId: "addr_cust_01",
      paymentMethod: "razorpay",
      idempotencyKey: idemKey,
    });
    assert.equal(initRetry.reusedIdempotentSession, true);
    assert.equal(initRetry.checkoutSessionId, init1.checkoutSessionId);
    assert.equal(initRetry.payment.providerOrderId, init1.payment.providerOrderId);

    // Step C: Tampered payment signature fails and keeps order uncreated + cart safe
    const badVerify = await verifyAndFinalizeCheckoutSession({
      checkoutSessionId: init1.checkoutSessionId,
      customerId: "usr_cust_01",
      razorpayOrderId: init1.payment.providerOrderId,
      razorpayPaymentId: "pay_bad_01",
      razorpaySignature: "invalid_sig",
    });
    assert.equal(badVerify.verified, false);
    assert.equal((db.prepare("SELECT COUNT(*) as c FROM orders").get() as { c: number }).c, ordersBefore);

    // Reset session to awaiting_payment to simulate valid retry
    db.prepare("UPDATE checkout_sessions SET status = 'awaiting_payment' WHERE id = ?").run(init1.checkoutSessionId);

    // Step D: Valid HMAC payment verification atomically creates order, decrements stock & clears cart
    const payId = "pay_verified_atomic_01";
    const validSig = generateTestModePaymentSignature(init1.payment.providerOrderId, payId);
    const okVerify = await verifyAndFinalizeCheckoutSession({
      checkoutSessionId: init1.checkoutSessionId,
      customerId: "usr_cust_01",
      razorpayOrderId: init1.payment.providerOrderId,
      razorpayPaymentId: payId,
      razorpaySignature: validSig,
    });
    assert.equal(okVerify.verified, true);
    assert.ok(okVerify.orderId);
    assert.equal(okVerify.alreadyConverted, false);

    assert.equal((db.prepare("SELECT COUNT(*) as c FROM orders").get() as { c: number }).c, ordersBefore + 1);
    assert.equal(
      (db.prepare("SELECT daily_stock FROM food_items WHERE id = 'dish_andhra_thali'").get() as { daily_stock: number }).daily_stock,
      stockBefore - 2
    );
    assert.equal((db.prepare("SELECT COUNT(*) as c FROM cart_items WHERE cart_id = ?").get(cartId) as { c: number }).c, 0);

    // Step E: Concurrent webhook reconciliation is idempotent — returns exact same orderId, zero duplicates!
    const reconDup = await reconcileCheckoutSession({
      providerOrderId: init1.payment.providerOrderId,
      confirmedPaymentId: payId,
      actor: "webhook",
    });
    assert.equal(reconDup.outcome, "already_converted");
    assert.equal(reconDup.orderId, okVerify.orderId);
    assert.equal((db.prepare("SELECT COUNT(*) as c FROM orders").get() as { c: number }).c, ordersBefore + 1);
  });

  test("5. Payment reconciliation recovers dropped-browser checkout session via webhook capture", async () => {
    const db = getDb();
    const cartId = generateId("cart");
    db.prepare("INSERT INTO carts (id, user_id, chef_id) VALUES (?, 'usr_cust_01', 'chef_lakshmi_01')").run(cartId);
    db.prepare("INSERT INTO cart_items (id, cart_id, food_item_id, quantity) VALUES (?, ?, 'dish_masala_dosa', 1)").run(
      generateId("ci"),
      cartId
    );

    const init = await initiateCheckout({
      customerId: "usr_cust_01",
      addressId: "addr_cust_01",
      paymentMethod: "razorpay",
      idempotencyKey: "idem_dropped_browser_002",
    });
    assert.equal(init.orderId, null);

    // Browser closed before /verify, then Razorpay webhook arrives and reconciles session!
    const recon = await reconcileCheckoutSession({
      providerOrderId: init.payment.providerOrderId,
      confirmedPaymentId: "pay_webhook_recovered_02",
      actor: "webhook",
    });
    assert.equal(recon.outcome, "reconciled_created");
    assert.ok(recon.orderId);
    assert.ok(recon.orderNumber);
  });

  test("6. Personalized AI recommendations use customer order/favourite history and include safety disclaimer", async () => {
    const recs = await getPersonalizedRecommendations({ userId: "usr_cust_01", language: "en" });
    assert.ok(recs.dishes.length > 0);
    assert.ok(recs.signalsUsed.length >= 2);
    assert.ok(recs.dishes[0].matchReason.length > 0);
    assert.ok(recs.disclaimer.toLowerCase().includes("not medical"));
  });
});
