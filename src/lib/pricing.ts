import { getDb } from "./db";
import type { PriceBreakdown } from "./types";

export interface PlatformSettingsMap {
  commissionPercent: number;
  platformFeeInr: number;
  packagingFeeInr: number;
  gstPercent: number;
  codEnabled: boolean;
  maxDeliveryRadiusKm: number;
}

export function getPlatformSettings(): PlatformSettingsMap {
  const db = getDb();
  const rows = db.prepare("SELECT key, value FROM platform_settings").all() as Array<{
    key: string;
    value: string;
  }>;
  const map = new Map(rows.map((r) => [r.key, r.value]));

  return {
    commissionPercent: Number(map.get("commission_percent") ?? 12),
    platformFeeInr: Number(map.get("platform_fee_inr") ?? 6),
    packagingFeeInr: Number(map.get("packaging_fee_inr") ?? 15),
    gstPercent: Number(map.get("gst_percent") ?? 5),
    codEnabled: (map.get("cod_enabled") ?? "true") === "true",
    maxDeliveryRadiusKm: Number(map.get("max_delivery_radius_km") ?? 15),
  };
}

export function updatePlatformSetting(key: string, value: string, adminUserId: string): void {
  const db = getDb();
  db.prepare(`
    UPDATE platform_settings
    SET value = ?, updated_by = ?, updated_at = datetime('now')
    WHERE key = ?
  `).run(value, adminUserId, key);
}

export function calculateOrderPricing(params: {
  foodSubtotal: number;
  deliveryFee: number;
  couponCode?: string | null;
}): PriceBreakdown {
  const settings = getPlatformSettings();
  const foodSubtotal = round2(Math.max(0, params.foodSubtotal));
  const packagingFee = foodSubtotal > 0 ? round2(settings.packagingFeeInr) : 0;
  const deliveryFee = round2(Math.max(0, params.deliveryFee));
  const platformFee = foodSubtotal > 0 ? round2(settings.platformFeeInr) : 0;

  let discountAmount = 0;
  let appliedCouponCode: string | null = null;

  if (params.couponCode && foodSubtotal > 0) {
    const db = getDb();
    const coupon = db
      .prepare(
        `SELECT * FROM coupons WHERE UPPER(code) = UPPER(?) AND is_active = 1 AND valid_until > datetime('now') AND usage_count < usage_limit`
      )
      .get(params.couponCode.trim()) as
      | {
          code: string;
          discount_type: "percent" | "flat";
          discount_value: number;
          min_order_amount: number;
          max_discount_amount: number;
        }
      | undefined;

    if (coupon && foodSubtotal >= coupon.min_order_amount) {
      const rawDiscount =
        coupon.discount_type === "flat"
          ? coupon.discount_value
          : (foodSubtotal * coupon.discount_value) / 100;
      discountAmount = round2(Math.min(rawDiscount, coupon.max_discount_amount, foodSubtotal));
      appliedCouponCode = coupon.code;
    }
  }

  const taxableBase = Math.max(0, foodSubtotal - discountAmount + packagingFee);
  const taxAmount = round2((taxableBase * settings.gstPercent) / 100);
  const totalAmount = round2(
    Math.max(0, foodSubtotal + packagingFee + deliveryFee + platformFee + taxAmount - discountAmount)
  );

  const commissionPercent = settings.commissionPercent;
  const commissionAmount = round2((foodSubtotal * commissionPercent) / 100);
  const chefNetEarnings = round2(Math.max(0, foodSubtotal - commissionAmount));

  return {
    foodSubtotal,
    packagingFee,
    deliveryFee,
    platformFee,
    taxAmount,
    discountAmount,
    commissionPercent,
    commissionAmount,
    chefNetEarnings,
    totalAmount,
    appliedCouponCode,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
