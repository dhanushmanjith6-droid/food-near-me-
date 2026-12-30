import { NextResponse } from "next/server";
import { AuthError, requireRole } from "@/lib/auth";
import { getDb, generateId } from "@/lib/db";
import { updatePlatformSetting } from "@/lib/pricing";
import {
  allocateAndDispatchDelivery,
  cancelActiveDelivery,
  logDeliveryAudit,
  processDeliveryWebhook,
  saveEncryptedProviderCredentials,
} from "@/lib/delivery/engine";
import { SANDBOX_DEFAULT_WEBHOOK_SECRET } from "@/lib/delivery/adapters/base";
import { createHmacSha256, sanitizeText } from "@/lib/security";
import type { DeliveryProviderCode } from "@/lib/types";

export async function POST(request: Request) {
  try {
    const admin = await requireRole(["admin"]);
    const body = (await request.json()) as Record<string, unknown>;
    const action = String(body.action || "");
    const db = getDb();

    switch (action) {
      case "verify_chef": {
        const chefId = String(body.chefId);
        const status = body.decision === "rejected" ? "rejected" : "verified";
        db.prepare(`
          UPDATE chef_profiles
          SET verification_status = ?, verification_notes = ?, verified_by = ?, verified_at = datetime('now'), updated_at = datetime('now')
          WHERE id = ?
        `).run(status, sanitizeText(String(body.notes || ""), 300), admin.id, chefId);
        return NextResponse.json({ ok: true, chefId, status });
      }

      case "verify_rider": {
        const partnerId = String(body.partnerId);
        const status = body.decision === "rejected" ? "rejected" : "verified";
        db.prepare(`
          UPDATE delivery_partners
          SET verification_status = ?, verified_by = ?, verified_at = datetime('now'), updated_at = datetime('now')
          WHERE id = ?
        `).run(status, admin.id, partnerId);
        return NextResponse.json({ ok: true, partnerId, status });
      }

      case "toggle_user_status": {
        const userId = String(body.userId);
        if (userId === admin.id) {
          return NextResponse.json({ error: "Cannot suspend your own admin account." }, { status: 400 });
        }
        const status = body.status === "suspended" ? "suspended" : "active";
        db.prepare("UPDATE users SET status = ?, updated_at = datetime('now') WHERE id = ?").run(status, userId);
        return NextResponse.json({ ok: true, userId, status });
      }

      case "toggle_dish_approval": {
        const dishId = String(body.dishId);
        const approved = body.isApproved ? 1 : 0;
        db.prepare("UPDATE food_items SET is_approved = ?, updated_at = datetime('now') WHERE id = ?").run(
          approved,
          dishId
        );
        return NextResponse.json({ ok: true, dishId, isApproved: Boolean(approved) });
      }

      case "update_platform_settings": {
        const allowedKeys = [
          "commission_percent",
          "platform_fee_inr",
          "packaging_fee_inr",
          "gst_percent",
          "cod_enabled",
          "max_delivery_radius_km",
        ];
        const updates = (body.settings || {}) as Record<string, string | number | boolean>;
        for (const [k, v] of Object.entries(updates)) {
          if (allowedKeys.includes(k)) {
            updatePlatformSetting(k, String(v), admin.id);
          }
        }
        return NextResponse.json({ ok: true });
      }

      case "create_coupon": {
        const code = sanitizeText(String(body.code || ""), 24).toUpperCase();
        if (!code) return NextResponse.json({ error: "Coupon code required." }, { status: 400 });
        db.prepare(`
          INSERT INTO coupons (id, code, title, discount_type, discount_value, min_order_amount, max_discount_amount, valid_until)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          generateId("cpn"),
          code,
          sanitizeText(String(body.title || `Promo ${code}`), 120),
          body.discountType === "flat" ? "flat" : "percent",
          Number(body.discountValue || 10),
          Number(body.minOrderAmount || 150),
          Number(body.maxDiscountAmount || 100),
          String(body.validUntil || "2027-12-31T23:59:59Z")
        );
        return NextResponse.json({ ok: true, code });
      }

      case "toggle_coupon": {
        db.prepare("UPDATE coupons SET is_active = ? WHERE id = ?").run(
          body.isActive ? 1 : 0,
          String(body.couponId)
        );
        return NextResponse.json({ ok: true });
      }

      case "process_refund": {
        const orderId = String(body.orderId);
        const decision = body.decision === "rejected" ? "rejected" : "processed";
        db.prepare(`
          UPDATE orders
          SET refund_status = ?,
              payment_status = CASE WHEN ? = 'processed' THEN 'refunded' ELSE payment_status END,
              updated_at = datetime('now')
          WHERE id = ?
        `).run(decision, decision, orderId);
        if (decision === "processed") {
          db.prepare("UPDATE payments SET status = 'refunded', updated_at = datetime('now') WHERE order_id = ?").run(
            orderId
          );
        }
        return NextResponse.json({ ok: true, orderId, decision });
      }

      case "resolve_ticket": {
        db.prepare(`
          UPDATE support_tickets
          SET status = ?, admin_notes = ?, updated_at = datetime('now')
          WHERE id = ?
        `).run(
          String(body.status || "resolved"),
          sanitizeText(String(body.adminNotes || "Resolved by FoodNearMe Support"), 500),
          String(body.ticketId)
        );
        return NextResponse.json({ ok: true });
      }

      case "update_provider": {
        const providerId = String(body.providerId);
        const isEnabled = typeof body.isEnabled === "boolean" ? (body.isEnabled ? 1 : 0) : null;
        const priority = body.priority != null ? Number(body.priority) : null;
        const baseFee = body.baseFee != null ? Number(body.baseFee) : null;
        const perKmFee = body.perKmFee != null ? Number(body.perKmFee) : null;
        const surgeMultiplier = body.surgeMultiplier != null ? Number(body.surgeMultiplier) : null;
        const deliveryCommission =
          body.deliveryCommissionPercent != null ? Number(body.deliveryCommissionPercent) : null;

        db.prepare(`
          UPDATE delivery_providers
          SET is_enabled = COALESCE(?, is_enabled),
              priority = COALESCE(?, priority),
              base_fee = COALESCE(?, base_fee),
              per_km_fee = COALESCE(?, per_km_fee),
              updated_at = datetime('now')
          WHERE id = ?
        `).run(isEnabled, priority, baseFee, perKmFee, providerId);

        db.prepare(`
          UPDATE delivery_pricing
          SET base_fee = COALESCE(?, base_fee),
              per_km_fee = COALESCE(?, per_km_fee),
              surge_multiplier = COALESCE(?, surge_multiplier),
              delivery_commission_percent = COALESCE(?, delivery_commission_percent),
              updated_at = datetime('now')
          WHERE provider_id = ?
        `).run(baseFee, perKmFee, surgeMultiplier, deliveryCommission, providerId);

        logDeliveryAudit(admin.id, "provider_config_updated", "delivery_provider", providerId, {
          isEnabled,
          priority,
          baseFee,
          perKmFee,
          surgeMultiplier,
        });
        return NextResponse.json({ ok: true });
      }

      case "save_provider_credentials": {
        const res = saveEncryptedProviderCredentials({
          providerCode: body.providerCode as DeliveryProviderCode,
          environment: body.environment === "production" ? "production" : "sandbox",
          apiKey: String(body.apiKey || ""),
          apiSecret: body.apiSecret ? String(body.apiSecret) : undefined,
          merchantId: body.merchantId ? String(body.merchantId) : undefined,
          subscriberId: body.subscriberId ? String(body.subscriberId) : undefined,
          baseUrl: body.baseUrl ? String(body.baseUrl) : undefined,
          webhookSecret: body.webhookSecret ? String(body.webhookSecret) : undefined,
          adminUserId: admin.id,
        });
        return NextResponse.json({ ok: true, maskedHint: res.maskedHint });
      }

      case "manual_dispatch_delivery":
      case "retry_delivery":
      case "switch_to_own_fleet": {
        const orderId = String(body.orderId);
        const targetProvider =
          action === "switch_to_own_fleet"
            ? ("foodnearme_own" as DeliveryProviderCode)
            : (body.providerCode as DeliveryProviderCode | undefined);

        await cancelActiveDelivery({
          orderId,
          reason: `Admin triggered ${action}`,
          actorUserId: admin.id,
        });

        const dispatchRes = await allocateAndDispatchDelivery({
          orderId,
          preferredProviderCode: targetProvider,
          dispatchMode: action === "retry_delivery" ? "fallback" : "manual",
          allowFallback: action !== "switch_to_own_fleet",
          actorUserId: admin.id,
        });
        return NextResponse.json({ ok: dispatchRes.success, dispatchRes });
      }

      case "simulate_webhook": {
        // Dev/sandbox helper for admins to test signed webhook ingestion end-to-end
        const providerCode = body.providerCode as DeliveryProviderCode;
        const payloadObj = {
          idempotencyKey: `adm_sim_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          externalDeliveryId: String(body.externalDeliveryId),
          eventType: String(body.eventType || "in_transit"),
          latitude: Number(body.latitude || 17.445),
          longitude: Number(body.longitude || 78.392),
          etaMins: Number(body.etaMins ?? 9),
          message: String(body.message || `Simulated signed webhook (${body.eventType})`),
          failureReason: body.failureReason ? String(body.failureReason) : undefined,
        };
        const rawBody = JSON.stringify(payloadObj);
        const sig = createHmacSha256(rawBody, SANDBOX_DEFAULT_WEBHOOK_SECRET);
        const whRes = await processDeliveryWebhook({
          providerCode,
          rawBody,
          signatureHeader: sig,
          autoFallbackOnFailure: true,
        });
        return NextResponse.json(whRes, { status: whRes.httpStatus });
      }

      default:
        return NextResponse.json({ error: `Unknown admin action: ${action}` }, { status: 400 });
    }
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
