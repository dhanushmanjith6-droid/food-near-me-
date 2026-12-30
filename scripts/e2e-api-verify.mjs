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

  for (const route of ["/", "/subscriptions", "/orders", "/chef", "/delivery", "/admin"]) {
    const page = await req(route);
    assert.equal(page.status, 200, `Expected 200 on ${route}, got ${page.status}`);
    assert.ok(page.text.includes("FoodNearMe"), `Missing FoodNearMe brand on ${route}`);
  }
  console.log("   All 6 frontend pages rendered 200 OK.");

  console.log("2. Testing Catalog, Bilingual Fields & AI endpoints...");
  const cat = await req("/api/catalog?locality=Madhapur,%20Hyderabad");
  assert.equal(cat.status, 200);
  assert.ok(cat.json.chefs.length >= 3);
  assert.ok(cat.json.dishes.length >= 10);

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
  console.log("   Catalog & AI endpoints verified.");

  console.log("3. Testing Customer login, Cart, Quotes, Order Placement & Server Razorpay HMAC...");
  const custLogin = await req("/api/auth/login", {
    method: "POST",
    body: { identifier: "ananya@foodnearme.in", password: "Customer@123" },
  });
  assert.equal(custLogin.status, 200);
  const custCookie = custLogin.cookie;
  assert.ok(custCookie.includes("fnm_session="));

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

  const orderRes = await req(
    "/api/orders",
    {
      method: "POST",
      body: {
        addressId: "addr_cust_01",
        paymentMethod: "razorpay",
        couponCode: "HOME50",
        preferredDeliveryProvider: quoteRes.json.recommended.providerCode,
      },
    },
    custCookie
  );
  assert.equal(orderRes.status, 201);
  const { orderId, payment } = orderRes.json;

  // Tampered Razorpay signature must fail
  const badVerify = await req(
    "/api/payments/verify",
    {
      method: "POST",
      body: {
        orderId,
        razorpayOrderId: payment.providerOrderId,
        razorpayPaymentId: "pay_tampered_1",
        razorpaySignature: "invalid",
      },
    },
    custCookie
  );
  assert.equal(badVerify.status, 400);

  // Valid Test-Mode HMAC verification succeeds
  const okVerify = await req(
    "/api/payments/verify",
    {
      method: "POST",
      body: {
        orderId,
        razorpayOrderId: payment.providerOrderId,
        razorpayPaymentId: `pay_e2e_${Date.now()}`,
        useTestModeCheckout: true,
      },
    },
    custCookie
  );
  assert.equal(okVerify.status, 200);
  assert.equal(okVerify.json.verified, true);
  console.log(`   Customer placed & cryptographically verified order ${orderRes.json.orderNumber}.`);

  console.log("4. Testing Home Chef order acceptance & automatic Smart Multi-Provider Dispatch...");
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

  console.log("6. Testing Admin Overview, Pending Verification & Dynamic Commission...");
  const adminLogin = await req("/api/auth/login", {
    method: "POST",
    body: { identifier: "admin@foodnearme.in", password: "Admin@123" },
  });
  assert.equal(adminLogin.status, 200);
  const adminCookie = adminLogin.cookie;

  const overview = await req("/api/admin/overview", {}, adminCookie);
  assert.equal(overview.status, 200);
  assert.equal(overview.json.providers.length, 6);
  assert.ok(overview.json.kpis.total_orders >= 3);

  const verifyChef = await req(
    "/api/admin/actions",
    { method: "POST", body: { action: "verify_chef", chefId: "chef_sujatha_04", decision: "verified" } },
    adminCookie
  );
  assert.equal(verifyChef.status, 200);
  console.log("   Admin dashboard, 6 delivery providers & chef verification flow verified.");

  console.log("\nALL E2E LIVE SERVER CHECKS PASSED 100%!");
}

run().catch((err) => {
  console.error("E2E verification failed:", err);
  process.exit(1);
});
