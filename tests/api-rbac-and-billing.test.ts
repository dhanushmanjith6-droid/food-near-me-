import test, { beforeEach, describe } from "node:test";
import assert from "node:assert/strict";
import { getDb, resetDbConnection } from "../src/lib/db";
import {
  checkRateLimit,
  decryptSecret,
  encryptSecret,
  hashPassword,
  maskPhone,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from "../src/lib/security";
import { issueOtpCode, verifyOtpCode } from "../src/lib/auth";
import { calculateOrderPricing, getPlatformSettings, updatePlatformSetting } from "../src/lib/pricing";
import { buildGoogleMapsNavigationUrl, calculateDistanceKm } from "../src/lib/delivery/geo";

describe("FoodNearMe Security, Auth, Geo & Dynamic Billing Suite", () => {
  beforeEach(() => {
    process.env.FOODNEARME_DB_PATH = ":memory:";
    resetDbConnection();
    getDb(":memory:");
  });

  test("scrypt password hashing & signed HttpOnly session token tamper rejection", () => {
    const hash = hashPassword("TeluguFood@2026");
    assert.ok(hash.startsWith("scrypt$"));
    assert.equal(verifyPassword("TeluguFood@2026", hash), true);
    assert.equal(verifyPassword("WrongPass", hash), false);

    const token = signSessionToken("usr_cust_01", "customer", 3600);
    const decoded = verifySessionToken(token);
    assert.equal(decoded?.userId, "usr_cust_01");
    assert.equal(decoded?.role, "customer");

    // Tampered token must be rejected
    assert.equal(verifySessionToken(`${token}tamper`), null);
  });

  test("AES-256-GCM encryption protects provider secrets and detects auth-tag tampering", () => {
    const secret = JSON.stringify({ apiKey: "live_key_abc123", webhookSecret: "wh_xyz" });
    const enc = encryptSecret(secret);
    assert.notEqual(enc.ciphertext, secret);
    assert.equal(decryptSecret(enc), secret);

    assert.throws(() => {
      decryptSecret({ ...enc, authTagHex: "0".repeat(32) });
    });
  });

  test("Phone masking, sliding-window rate limiter, and single-use OTP verification", async () => {
    assert.equal(maskPhone("+919848000002"), "+91 ******0002");

    const key = `test_rl_${Date.now()}`;
    assert.equal(checkRateLimit(key, 2, 10_000).allowed, true);
    assert.equal(checkRateLimit(key, 2, 10_000).allowed, true);
    assert.equal(checkRateLimit(key, 2, 10_000).allowed, false);

    const otp = await issueOtpCode("+919848000002");
    assert.equal(otp.mode, "dev_sandbox");
    assert.equal(otp.devOtpPreview?.length, 6);
    assert.equal(await verifyOtpCode("+919848000002", otp.devOtpPreview!), true);
    // Replay of already-used OTP must fail
    assert.equal(await verifyOtpCode("+919848000002", otp.devOtpPreview!), false);
  });

  test("Hyderabad Haversine road distance & Google Maps two-wheeler navigation link", () => {
    const dist = calculateDistanceKm(
      { latitude: 17.4512, longitude: 78.3871 }, // Madhapur
      { latitude: 17.4326, longitude: 78.4071 } // Jubilee Hills
    );
    assert.ok(dist > 2 && dist < 8, `Expected ~3.7 km road distance, got ${dist}`);

    const url = buildGoogleMapsNavigationUrl(
      { latitude: 17.4512, longitude: 78.3871 },
      { latitude: 17.4486, longitude: 78.3908 }
    );
    assert.ok(url.includes("google.com/maps/dir/"));
    assert.ok(url.includes("travelmode=two-wheeler"));
  });

  test("Configurable commission, transparent checkout pricing, and coupon enforcement", () => {
    const initial = getPlatformSettings();
    assert.equal(initial.commissionPercent, 12);

    // Below minimum order amount for HOME50 (min 199) => no discount
    const smallOrder = calculateOrderPricing({ foodSubtotal: 150, deliveryFee: 28, couponCode: "HOME50" });
    assert.equal(smallOrder.discountAmount, 0);
    assert.equal(smallOrder.appliedCouponCode, null);

    // Meets minimum for TELUGU20 (20% off, max 120, min 249)
    updatePlatformSetting("commission_percent", "10", "usr_admin_01");
    const bigOrder = calculateOrderPricing({ foodSubtotal: 400, deliveryFee: 30, couponCode: "TELUGU20" });
    assert.equal(bigOrder.appliedCouponCode, "TELUGU20");
    assert.equal(bigOrder.discountAmount, 80);
    assert.equal(bigOrder.commissionPercent, 10);
    assert.equal(bigOrder.commissionAmount, 40);
    assert.equal(bigOrder.chefNetEarnings, 360);
    assert.ok(bigOrder.totalAmount > 0);
  });
});
