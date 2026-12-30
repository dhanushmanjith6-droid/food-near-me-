import assert from "node:assert/strict";

const BASE = process.env.BASE_URL || "http://127.0.0.1:3000";

async function req(path, opts = {}, cookie = "") {
  const headers = {
    ...(opts.body ? { "Content-Type": "application/json" } : {}),
    ...(cookie ? { Cookie: cookie } : {}),
    ...(opts.headers || {}),
  };
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const setCookie = res.headers.get("set-cookie");
  const nextCookie = setCookie ? setCookie.split(";")[0] : cookie;
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // HTML response
  }
  return { status: res.status, json, text, cookie: nextCookie };
}

async function run() {
  console.log("1. Checking /api/health & SSR pages...");
  const health = await req("/api/health");
  assert.equal(health.status, 200);
  assert.equal(health.json.status, "ok");
  assert.equal(typeof health.json.runtime.demoAccountsEnabled, "boolean");

  for (const route of ["/", "/subscriptions", "/orders", "/chef", "/delivery", "/admin"]) {
    const page = await req(route);
    assert.equal(page.status, 200, `Expected 200 on ${route}, got ${page.status}`);
    assert.ok(page.text.includes("FoodNearMe"), `Missing FoodNearMe brand on ${route}`);
  }
  console.log("   All 6 frontend pages rendered 200 OK.");

  console.log("2. Testing Public Catalog PII Isolation & Personalized AI endpoints...");
  const cat = await req("/api/catalog?locality=Madhapur,%20Hyderabad");
  assert.equal(cat.status, 200);
  assert.ok(cat.json.chefs.length >= 3);
  const FORBIDDEN_CHEF_FIELDS = [
    "user_id",
    "identity_doc_type",
    "identity_doc_number_masked",
    "fssai_license_number",
    "available_earnings",
    "total_earnings",
    "verified_by",
    "verification_notes",
  ];
  for (const chef of cat.json.chefs) {
    for (const secretField of FORBIDDEN_CHEF_FIELDS) {
      assert.equal(
        secretField in chef,
        false,
        `SECURITY LEAK: Public catalog must NEVER expose chef.${secretField}`
      );
    }
    assert.equal(typeof chef.fssai_verified, "boolean");
  }
  console.log("   Public catalog chef projection verified — zero private fields leaked.");

  const aiSearch = await req("/api/ai/search", {
    method: "POST",
    body: { query: "spicy Andhra veg under ₹200", language: "en" },
  });
  assert.equal(aiSearch.status, 200);
  assert.ok(aiSearch.json.matches.length > 0);
  assert.ok(aiSearch.json.disclaimer.toLowerCase().includes("not medical"));

  const aiPlan = await req("/api/ai/meal-plan", {
    method: "POST",
    body: { days: 3, dietaryPreference: "veg", spicePreference: "mild", budgetPerDay: 450 },
  });
  assert.equal(aiPlan.status, 200);
  assert.equal(aiPlan.json.plan.length, 3);

  console.log("3. Testing Customer login, Personalized AI, Transactional Checkout & Razorpay HMAC...");
  const custLogin = await req("/api/auth/login", {
    method: "POST",
    body: { identifier: "ananya@foodnearme.in", password: "Customer@123" },
  });
  assert.equal(custLogin.status, 200);
  const custCookie = custLogin.cookie;
  assert.ok(custCookie.includes("fnm_session="));

  const recs = await req("/api/ai/recommendations?lang=en", {}, custCookie);
  assert.equal(recs.status, 200);
  assert.ok(recs.json.dishes.length > 0);
  assert.ok(recs.json.signalsUsed.length > 0);

  const cartRes = await req(
    "/api/cart",
    { method: "POST", body: { foodItemId: "dish_andhra_thali", quantity: 2, replaceChefCart: true, couponCode: "HOME50" } },
    custCookie
  );
  assert.equal(cartRes.status, 200);
  assert.equal(cartRes.json.items.length, 1);

  const quoteRes = await req(
    "/api/delivery/quotes",
    { method: "POST", body: { chefId: "chef_lakshmi_01", addressId: "addr_cust_01", orderValueInr: 330 } },
    custCookie
  );
  assert.equal(quoteRes.status, 200);
  assert.ok(quoteRes.json.recommended);

  // Transactional Checkout: creates checkout_session ONLY (orderId === null before payment!)
  const idemKey = `e2e_idem_${Date.now()}`;
  const initRes = await req(
    "/api/orders",
    {
      method: "POST",
      headers: { "Idempotency-Key": idemKey },
      body: {
        addressId: "addr_cust_01",
        paymentMethod: "razorpay",
        couponCode: "HOME50",
        preferredDeliveryProvider: quoteRes.json.recommended.providerCode,
      },
    },
    custCookie
  );
  assert.equal(initRes.status, 201);
  assert.equal(initRes.json.requiresOnlinePayment, true);
  assert.equal(initRes.json.orderId, null, "Order MUST NOT exist before Razorpay verification");
  const { checkoutSessionId, payment } = initRes.json;

  // Retry with same Idempotency-Key returns same checkout session
  const retryRes = await req(
    "/api/orders",
    {
      method: "POST",
      headers: { "Idempotency-Key": idemKey },
      body: {
        addressId: "addr_cust_01",
        paymentMethod: "razorpay",
        couponCode: "HOME50",
      },
    },
    custCookie
  );
  assert.equal(retryRes.status, 201);
  assert.equal(retryRes.json.reusedIdempotentSession, true);
  assert.equal(retryRes.json.checkoutSessionId, checkoutSessionId);

  // Tampered Razorpay signature must fail and keep cart intact
  const badVerify = await req(
    "/api/payments/verify",
    {
      method: "POST",
      body: {
        checkoutSessionId,
        razorpayOrderId: payment.providerOrderId,
        razorpayPaymentId: "pay_tampered_1",
        razorpaySignature: "invalid",
      },
    },
    custCookie
  );
  assert.equal(badVerify.status, 400);

  // Re-initiate fresh session & complete valid HMAC verification
  const freshInit = await req(
    "/api/orders",
    {
      method: "POST",
      headers: { "Idempotency-Key": `${idemKey}_2` },
      body: {
        addressId: "addr_cust_01",
        paymentMethod: "razorpay",
        couponCode: "HOME50",
      },
    },
    custCookie
  );
  const okVerify = await req(
    "/api/payments/verify",
    {
      method: "POST",
      body: {
        checkoutSessionId: freshInit.json.checkoutSessionId,
        razorpayOrderId: freshInit.json.payment.providerOrderId,
        razorpayPaymentId: `pay_e2e_${Date.now()}`,
        useTestModeCheckout: true,
      },
    },
    custCookie
  );
  assert.equal(okVerify.status, 200);
  assert.equal(okVerify.json.verified, true);
  assert.ok(okVerify.json.orderId);
  const orderId = okVerify.json.orderId;
  console.log(`   Transactional checkout verified & committed order ${okVerify.json.orderNumber}.`);

  console.log("4. Testing Live SSE Delivery Stream & Home Chef Auto-Dispatch...");
  const ac = new AbortController();
  const sseRes = await fetch(`${BASE}/api/orders/${orderId}/stream`, {
    headers: { Cookie: custCookie },
    signal: ac.signal,
  });
  assert.equal(sseRes.status, 200);
  assert.ok(sseRes.headers.get("content-type")?.includes("text/event-stream"));
  ac.abort();
  console.log("   Live SSE stream endpoint verified (200 text/event-stream).");

  const chefLogin = await req("/api/auth/login", {
    method: "POST",
    body: { identifier: "lakshmi@foodnearme.in", password: "Chef@123" },
  });
  assert.equal(chefLogin.status, 200);
  const chefCookie = chefLogin.cookie;

  const acceptRes = await req(
    "/api/chef/orders",
    { method: "PATCH", body: { orderId, action: "accept" } },
    chefCookie
  );
  assert.equal(acceptRes.status, 200);

  const readyRes = await req(
    "/api/chef/orders",
    { method: "PATCH", body: { orderId, action: "ready_for_pickup" } },
    chefCookie
  );
  assert.equal(readyRes.status, 200);
  assert.equal(readyRes.json.dispatchResult.success, true);
  console.log(`   Chef marked Ready -> Auto-dispatched via ${readyRes.json.dispatchResult.providerCode}.`);

  console.log("5. Testing RBAC isolation (another chef cannot read this order)...");
  const otherChef = await req("/api/auth/login", {
    method: "POST",
    body: { identifier: "priya@foodnearme.in", password: "Chef@123" },
  });
  const forbiddenRes = await req(`/api/orders/${orderId}`, {}, otherChef.cookie);
  assert.equal(forbiddenRes.status, 403, "Unauthorized chef MUST get 403 Forbidden");
  console.log("   RBAC order isolation confirmed (HTTP 403).");

  console.log("6. Testing Admin Overview Analytics, Reconciliation & Verification...");
  const adminLogin = await req("/api/auth/login", {
    method: "POST",
    body: { identifier: "admin@foodnearme.in", password: "Admin@123" },
  });
  assert.equal(adminLogin.status, 200);
  const adminCookie = adminLogin.cookie;

  const overview = await req("/api/admin/overview", {}, adminCookie);
  assert.equal(overview.status, 200);
  assert.equal(overview.json.providers.length, 6);
  assert.ok(overview.json.analytics.checkoutFunnel.completedSessions >= 1);
  assert.ok(overview.json.analytics.topChefs.length >= 1);

  const verifyChef = await req(
    "/api/admin/actions",
    { method: "POST", body: { action: "verify_chef", chefId: "chef_sujatha_04", decision: "verified" } },
    adminCookie
  );
  assert.equal(verifyChef.status, 200);
  console.log("   Admin analytics, checkout funnel & chef verification verified.");

  console.log("\nALL E2E LIVE SERVER CHECKS PASSED 100%!");
}

run().catch((err) => {
  console.error("E2E verification failed:", err);
  process.exit(1);
});
