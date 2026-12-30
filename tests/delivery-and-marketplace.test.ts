import test, { beforeEach, describe } from "node:test";
import assert from "node:assert/strict";
import { getDb, resetDbConnection, generateId } from "../src/lib/db";
import {
  allocateAndDispatchDelivery,
  cancelActiveDelivery,
  clearAllProviderSimulationRules,
  fetchRankedDeliveryQuotes,
  getProviderCredentials,
  listDeliveryProviders,
  processDeliveryWebhook,
  SANDBOX_DEFAULT_WEBHOOK_SECRET,
  saveEncryptedProviderCredentials,
  setProviderSimulationRule,
} from "../src/lib/delivery";
import { createHmacSha256 } from "../src/lib/security";
import { calculateOrderPricing, updatePlatformSetting } from "../src/lib/pricing";
import {
  createPaymentOrder,
  generateTestModePaymentSignature,
  verifyRazorpayPaymentOnServer,
} from "../src/lib/payments";
import { answerSupportChat, generateAiMealPlan, runSmartFoodSearch } from "../src/lib/ai";

function createTestOrder(orderNumSuffix: string): string {
  const db = getDb();
  const orderId = generateId("ord_test");
  const addrSnap = JSON.stringify({
    label: "Home",
    recipientName: "Ananya Reddy",
    recipientPhone: "+919848000002",
    recipientPhoneMasked: "+91 ******0002",
    line1: "Flat 402, Sri Sai Residency",
    locality: "Madhapur, Hyderabad",
    city: "Hyderabad",
    pincode: "500081",
    latitude: 17.4486,
    longitude: 78.3908,
  });

  db.prepare(`
    INSERT INTO orders (
      id, order_number, customer_id, chef_id, address_id, delivery_address_snapshot,
      status, food_subtotal, packaging_fee, delivery_fee, platform_fee, tax_amount,
      discount_amount, commission_percent, commission_amount, chef_net_earnings,
      total_amount, payment_method, payment_status
    ) VALUES (?, ?, 'usr_cust_01', 'chef_lakshmi_01', 'addr_cust_01', ?, 'ready_for_pickup',
      330, 15, 32, 6, 17.25, 0, 12, 39.6, 290.4, 400.25, 'razorpay', 'paid')
  `).run(orderId, `FNM-TEST-${orderNumSuffix}`, addrSnap);

  return orderId;
}

describe("FoodNearMe Multi-Platform Delivery & Marketplace Suite", () => {
  beforeEach(() => {
    process.env.FOODNEARME_DB_PATH = ":memory:";
    delete process.env.APP_ENV_MODE;
    delete process.env.ZOMATO_PARTNER_API_KEY;
    delete process.env.SWIGGY_ENTERPRISE_API_KEY;
    clearAllProviderSimulationRules();
    resetDbConnection();
    getDb(":memory:");
  });

  test("1. Successful delivery booking via Smart Delivery Allocation Engine", async () => {
    const orderId = createTestOrder("001");
    const res = await allocateAndDispatchDelivery({
      orderId,
      dispatchMode: "auto",
      allowFallback: true,
    });

    assert.equal(res.success, true);
    assert.ok(res.deliveryOrderId);
    assert.ok(res.externalDeliveryId);
    assert.equal(res.customerChargedAgain, false);

    const db = getDb();
    const dOrder = db.prepare("SELECT * FROM delivery_orders WHERE id = ?").get(res.deliveryOrderId!) as Record<string, unknown>;
    assert.equal(dOrder.is_active_attempt, 1);
    assert.ok(["accepted", "rider_assigned"].includes(String(dOrder.status)));
  });

  test("2. Provider unavailable is skipped cleanly during quoting and dispatch", async () => {
    setProviderSimulationRule("shadowfax", { unavailable: true });

    const { quotes } = await fetchRankedDeliveryQuotes({
      pickup: { latitude: 17.4512, longitude: 78.3871 },
      dropoff: { latitude: 17.4486, longitude: 78.3908 },
      orderValueInr: 300,
    });

    const sfx = quotes.find((q) => q.providerCode === "shadowfax");
    assert.ok(sfx);
    assert.equal(sfx.serviceable, false);
    assert.ok(sfx.unavailableReason?.toLowerCase().includes("unavailable"));
  });

  test("3. Provider rejection never confirms booking when fallback is disabled", async () => {
    const orderId = createTestOrder("003");
    setProviderSimulationRule("shadowfax", {
      rejectOrder: true,
      rejectReason: "No Flash riders in Madhapur zone",
    });

    const res = await allocateAndDispatchDelivery({
      orderId,
      preferredProviderCode: "shadowfax",
      dispatchMode: "manual",
      allowFallback: false,
    });

    assert.equal(res.success, false);
    assert.equal(res.status, "failed");
    assert.equal(res.attempts[0].accepted, false);

    const db = getDb();
    const activeCount = db
      .prepare("SELECT COUNT(*) as c FROM delivery_orders WHERE order_id = ? AND is_active_attempt = 1")
      .get(orderId) as { c: number };
    assert.equal(activeCount.c, 0, "Must NEVER confirm booking if provider rejects");
  });

  test("4. Automatic provider fallback cascades cleanly when primary provider rejects", async () => {
    const orderId = createTestOrder("004");
    setProviderSimulationRule("shadowfax", { rejectOrder: true, rejectReason: "Capacity full" });

    const res = await allocateAndDispatchDelivery({
      orderId,
      preferredProviderCode: "shadowfax",
      dispatchMode: "auto",
      allowFallback: true,
    });

    assert.equal(res.success, true);
    assert.equal(res.fallbackUsed, true);
    assert.notEqual(res.providerCode, "shadowfax");
    assert.equal(res.attempts.length >= 2, true);
    assert.equal(res.attempts[0].providerCode, "shadowfax");
    assert.equal(res.attempts[0].accepted, false);
    assert.equal(res.attempts[res.attempts.length - 1].accepted, true);
  });

  test("5. Own delivery partner fallback triggers when all external providers fail/unavailable", async () => {
    const orderId = createTestOrder("005");
    setProviderSimulationRule("shadowfax", { unavailable: true });
    setProviderSimulationRule("shiprocket_quick", { rejectOrder: true });
    setProviderSimulationRule("ondc", { rejectOrder: true });

    const res = await allocateAndDispatchDelivery({
      orderId,
      preferredProviderCode: "shiprocket_quick",
      dispatchMode: "auto",
      allowFallback: true,
    });

    assert.equal(res.success, true);
    assert.equal(res.providerCode, "foodnearme_own");
    assert.equal(res.fallbackUsed, true);

    const db = getDb();
    const assignment = db
      .prepare("SELECT * FROM delivery_assignments WHERE order_id = ?")
      .get(orderId) as Record<string, unknown> | undefined;
    assert.ok(assignment, "Own fleet fallback must create a real delivery_assignments row");
    assert.equal(assignment.delivery_partner_id, "dp_ravi_01");
  });

  test("6. Delivery cancellation cancels active booking and assignment cleanly", async () => {
    const orderId = createTestOrder("006");
    const booked = await allocateAndDispatchDelivery({
      orderId,
      preferredProviderCode: "foodnearme_own",
    });
    assert.equal(booked.success, true);

    const cancelled = await cancelActiveDelivery({
      orderId,
      reason: "Customer cancelled prior to pickup",
    });
    assert.equal(cancelled.cancelled, true);

    const db = getDb();
    const dOrder = db.prepare("SELECT status, is_active_attempt FROM delivery_orders WHERE id = ?").get(booked.deliveryOrderId!) as {
      status: string;
      is_active_attempt: number;
    };
    assert.equal(dOrder.status, "cancelled");
    assert.equal(dOrder.is_active_attempt, 0);
  });

  test("7. Live tracking updates via signed webhooks + invalid signature rejection + duplicate idempotency", async () => {
    const orderId = createTestOrder("007");
    const booked = await allocateAndDispatchDelivery({
      orderId,
      preferredProviderCode: "shadowfax",
    });
    assert.equal(booked.success, true);

    const rawBody = JSON.stringify({
      idempotencyKey: "wh_idem_track_001",
      externalDeliveryId: booked.externalDeliveryId,
      eventType: "in_transit",
      riderName: "Karthik Flash",
      riderPhone: "+919848112233",
      latitude: 17.4501,
      longitude: 78.3895,
      etaMins: 7,
      message: "Rider crossing Madhapur main road.",
    });

    // Reject tampered signature
    const badSigRes = await processDeliveryWebhook({
      providerCode: "shadowfax",
      rawBody,
      signatureHeader: "invalid_hmac_hex",
    });
    assert.equal(badSigRes.ok, false);
    assert.equal(badSigRes.httpStatus, 401);
    assert.equal(badSigRes.status, "rejected_signature");

    // Process valid signed webhook
    const validSig = createHmacSha256(rawBody, SANDBOX_DEFAULT_WEBHOOK_SECRET);
    const okRes = await processDeliveryWebhook({
      providerCode: "shadowfax",
      rawBody,
      signatureHeader: validSig,
    });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.status, "processed");

    const db = getDb();
    const orderRow = db.prepare("SELECT status FROM orders WHERE id = ?").get(orderId) as { status: string };
    assert.equal(orderRow.status, "out_for_delivery");

    // Duplicate webhook idempotency check
    const dupRes = await processDeliveryWebhook({
      providerCode: "shadowfax",
      rawBody,
      signatureHeader: validSig,
    });
    assert.equal(dupRes.ok, true);
    assert.equal(dupRes.duplicate, true);
    assert.equal(dupRes.status, "duplicate_ignored");

    // Verify delivery_completed webhook credits chef earnings
    const completeBody = JSON.stringify({
      idempotencyKey: "wh_idem_complete_002",
      externalDeliveryId: booked.externalDeliveryId,
      eventType: "delivery_completed",
      etaMins: 0,
      message: "Delivered at doorstep.",
    });
    const completeRes = await processDeliveryWebhook({
      providerCode: "shadowfax",
      rawBody: completeBody,
      signatureHeader: createHmacSha256(completeBody, SANDBOX_DEFAULT_WEBHOOK_SECRET),
    });
    assert.equal(completeRes.ok, true);
    const deliveredOrder = db.prepare("SELECT status FROM orders WHERE id = ?").get(orderId) as { status: string };
    assert.equal(deliveredOrder.status, "delivered");
  });

  test("8. Failed delivery webhook automatically falls back to FoodNearMe Own Fleet without double-charging customer", async () => {
    const orderId = createTestOrder("008");
    // Create original single payment
    const pay1 = await createPaymentOrder({
      orderId,
      customerId: "usr_cust_01",
      amountInr: 400.25,
      method: "razorpay",
    });
    // Second call for same order must be idempotent (never double-charge!)
    const pay2 = await createPaymentOrder({
      orderId,
      customerId: "usr_cust_01",
      amountInr: 400.25,
      method: "razorpay",
    });
    assert.equal(pay2.alreadyExists, true);
    assert.equal(pay2.paymentId, pay1.paymentId);

    const booked = await allocateAndDispatchDelivery({
      orderId,
      preferredProviderCode: "shiprocket_quick",
    });
    assert.equal(booked.success, true);

    const failBody = JSON.stringify({
      idempotencyKey: "wh_idem_fail_008",
      externalDeliveryId: booked.externalDeliveryId,
      eventType: "delivery_failed",
      failureReason: "Rider bike breakdown",
    });
    const failRes = await processDeliveryWebhook({
      providerCode: "shiprocket_quick",
      rawBody: failBody,
      signatureHeader: createHmacSha256(failBody, SANDBOX_DEFAULT_WEBHOOK_SECRET),
      autoFallbackOnFailure: true,
    });

    assert.equal(failRes.ok, true);
    assert.equal(failRes.fallbackTriggered, true);
    assert.equal(failRes.fallbackProvider, "foodnearme_own");

    const db = getDb();
    const paymentCount = db.prepare("SELECT COUNT(*) as c FROM payments WHERE order_id = ?").get(orderId) as { c: number };
    assert.equal(paymentCount.c, 1, "Customer MUST NOT be charged twice on delivery failure/retry");
  });

  test("9. Official partner honesty guard: Zomato & Swiggy refuse fake bookings in production without approved credentials", async () => {
    const orderId = createTestOrder("009");
    const db = getDb();
    db.prepare("UPDATE delivery_providers SET is_enabled = 1 WHERE code IN ('zomato','swiggy')").run();

    const zmtRes = await allocateAndDispatchDelivery({
      orderId,
      preferredProviderCode: "zomato",
      allowFallback: false,
      forceProductionCheck: true,
    });
    assert.equal(zmtRes.success, false);
    assert.ok(zmtRes.message.includes("PARTNER_APPROVAL_REQUIRED"));

    const swgRes = await allocateAndDispatchDelivery({
      orderId,
      preferredProviderCode: "swiggy",
      allowFallback: false,
      forceProductionCheck: true,
    });
    assert.equal(swgRes.success, false);
    assert.ok(swgRes.message.includes("PARTNER_APPROVAL_REQUIRED"));
  });

  test("10. AES-256-GCM encrypted provider credentials, dynamic commission settings, Razorpay HMAC & AI disclaimer", async () => {
    const saved = saveEncryptedProviderCredentials({
      providerCode: "shadowfax",
      environment: "production",
      apiKey: "sfx_live_secret_token_998877",
      webhookSecret: "whsec_super_secret_123",
      adminUserId: "usr_admin_01",
    });
    assert.ok(saved.maskedHint.includes("••"));

    const db = getDb();
    const rawRow = db.prepare("SELECT encrypted_payload FROM provider_credentials").get() as { encrypted_payload: string };
    assert.equal(rawRow.encrypted_payload.includes("sfx_live_secret"), false, "Plaintext key must never be stored");

    const prov = listDeliveryProviders(true).find((p) => p.code === "shadowfax")!;
    const decrypted = getProviderCredentials(prov.id, "production");
    assert.equal(decrypted?.apiKey, "sfx_live_secret_token_998877");
    assert.equal(decrypted?.webhookSecret, "whsec_super_secret_123");

    // Dynamic commission (never hardcoded)
    updatePlatformSetting("commission_percent", "15", "usr_admin_01");
    const pricing = calculateOrderPricing({ foodSubtotal: 200, deliveryFee: 30, couponCode: "HOME50" });
    assert.equal(pricing.commissionPercent, 15);
    assert.equal(pricing.commissionAmount, 30);
    assert.equal(pricing.chefNetEarnings, 170);
    assert.equal(pricing.discountAmount, 50);

    // Server-side Razorpay signature verification
    const orderId = createTestOrder("010");
    const payOrder = await createPaymentOrder({
      orderId,
      customerId: "usr_cust_01",
      amountInr: 400.25,
      method: "razorpay",
    });
    const invalidVerify = verifyRazorpayPaymentOnServer({
      orderId,
      razorpayOrderId: payOrder.providerOrderId,
      razorpayPaymentId: "pay_test_123",
      razorpaySignature: "tampered_sig",
    });
    assert.equal(invalidVerify.verified, false);

    const validSig = generateTestModePaymentSignature(payOrder.providerOrderId, "pay_test_123");
    const validVerify = verifyRazorpayPaymentOnServer({
      orderId,
      razorpayOrderId: payOrder.providerOrderId,
      razorpayPaymentId: "pay_test_123",
      razorpaySignature: validSig,
    });
    assert.equal(validVerify.verified, true);

    // AI features include non-medical disclaimer
    const aiSearch = await runSmartFoodSearch({ query: "spicy Andhra veg under ₹200" });
    assert.ok(aiSearch.matches.length > 0);
    assert.ok(aiSearch.disclaimer.toLowerCase().includes("not medical"));

    const aiPlan = await generateAiMealPlan({ days: 3, dietaryPreference: "veg", spicePreference: "mild", budgetPerDay: 450 });
    assert.equal(aiPlan.plan.length, 3);
    assert.ok(aiPlan.disclaimer.toLowerCase().includes("not medical"));

    const aiChat = await answerSupportChat({ message: "Is this meal safe for diabetes?" });
    assert.ok(aiChat.reply.toLowerCase().includes("cannot provide medical"));
  });
});
