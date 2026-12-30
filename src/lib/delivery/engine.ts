import { getDb, generateId } from "../db";
import { decryptSecret, encryptSecret, maskPhone, maskSecretHint, sha256Hex } from "../security";
import type {
  AddressSnapshot,
  CanonicalDeliveryStatus,
  DeliveryProviderCode,
  GeoPoint,
  OrderStatus,
} from "../types";
import { ZomatoAdapter } from "./adapters/zomato";
import { SwiggyAdapter } from "./adapters/swiggy";
import { ShadowfaxAdapter } from "./adapters/shadowfax";
import { ShiprocketAdapter } from "./adapters/shiprocket";
import { ONDCAdapter } from "./adapters/ondc";
import { OwnDeliveryAdapter } from "./adapters/own-delivery";
import type {
  DecryptedProviderCredentials,
  DeliveryQuoteResult,
  IDeliveryProviderAdapter,
  ProviderConfigRow,
} from "./types";

const ADAPTERS: Record<DeliveryProviderCode, IDeliveryProviderAdapter> = {
  zomato: new ZomatoAdapter(),
  swiggy: new SwiggyAdapter(),
  shadowfax: new ShadowfaxAdapter(),
  shiprocket_quick: new ShiprocketAdapter(),
  ondc: new ONDCAdapter(),
  foodnearme_own: new OwnDeliveryAdapter(),
};

export function getProviderAdapter(code: DeliveryProviderCode): IDeliveryProviderAdapter {
  const adapter = ADAPTERS[code];
  if (!adapter) throw new Error(`Unsupported delivery provider code: ${code}`);
  return adapter;
}

export function listDeliveryProviders(includeDisabled = true): ProviderConfigRow[] {
  const db = getDb();
  const where = includeDisabled ? "" : "WHERE dp.is_enabled = 1";
  return db
    .prepare(
      `SELECT dp.*,
              COALESCE(pr.base_fee, dp.base_fee) as base_fee,
              COALESCE(pr.per_km_fee, dp.per_km_fee) as per_km_fee,
              COALESCE(pr.surge_multiplier, 1.0) as surge_multiplier,
              COALESCE(pr.delivery_commission_percent, 5.0) as delivery_commission_percent
       FROM delivery_providers dp
       LEFT JOIN delivery_pricing pr ON pr.provider_id = dp.id
       ${where}
       ORDER BY dp.priority ASC`
    )
    .all() as unknown as ProviderConfigRow[];
}

export function getProviderCredentials(
  providerId: string,
  environment: "sandbox" | "production" = "sandbox"
): DecryptedProviderCredentials | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT * FROM provider_credentials
       WHERE provider_id = ?
       ORDER BY CASE WHEN environment = ? THEN 0 ELSE 1 END LIMIT 1`
    )
    .get(providerId, environment) as
    | {
        environment: "sandbox" | "production";
        encrypted_payload: string;
        iv_hex: string;
        auth_tag_hex: string;
        webhook_secret_encrypted: string | null;
        webhook_iv_hex: string | null;
        webhook_auth_tag_hex: string | null;
      }
    | undefined;

  if (!row) return null;
  try {
    const parsed = JSON.parse(
      decryptSecret({
        ciphertext: row.encrypted_payload,
        ivHex: row.iv_hex,
        authTagHex: row.auth_tag_hex,
      })
    ) as Omit<DecryptedProviderCredentials, "environment" | "webhookSecret">;

    let webhookSecret: string | undefined;
    if (row.webhook_secret_encrypted && row.webhook_iv_hex && row.webhook_auth_tag_hex) {
      webhookSecret = decryptSecret({
        ciphertext: row.webhook_secret_encrypted,
        ivHex: row.webhook_iv_hex,
        authTagHex: row.webhook_auth_tag_hex,
      });
    }

    return {
      ...parsed,
      webhookSecret,
      environment: row.environment,
    };
  } catch {
    return null;
  }
}

export function saveEncryptedProviderCredentials(params: {
  providerCode: DeliveryProviderCode;
  environment: "sandbox" | "production";
  apiKey: string;
  apiSecret?: string;
  merchantId?: string;
  subscriberId?: string;
  baseUrl?: string;
  webhookSecret?: string;
  adminUserId: string;
}): { maskedHint: string } {
  const db = getDb();
  const prov = db
    .prepare("SELECT id FROM delivery_providers WHERE code = ?")
    .get(params.providerCode) as { id: string } | undefined;
  if (!prov) throw new Error(`Unknown provider: ${params.providerCode}`);

  const payload = JSON.stringify({
    apiKey: params.apiKey,
    apiSecret: params.apiSecret,
    merchantId: params.merchantId,
    subscriberId: params.subscriberId,
    baseUrl: params.baseUrl,
  });
  const enc = encryptSecret(payload);
  const whEnc = params.webhookSecret ? encryptSecret(params.webhookSecret) : null;
  const hint = maskSecretHint(params.apiKey || params.subscriberId || "configured");

  db.prepare(`
    INSERT INTO provider_credentials (
      id, provider_id, environment, encrypted_payload, iv_hex, auth_tag_hex,
      webhook_secret_encrypted, webhook_iv_hex, webhook_auth_tag_hex, masked_hint, updated_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(provider_id, environment) DO UPDATE SET
      encrypted_payload = excluded.encrypted_payload,
      iv_hex = excluded.iv_hex,
      auth_tag_hex = excluded.auth_tag_hex,
      webhook_secret_encrypted = excluded.webhook_secret_encrypted,
      webhook_iv_hex = excluded.webhook_iv_hex,
      webhook_auth_tag_hex = excluded.webhook_auth_tag_hex,
      masked_hint = excluded.masked_hint,
      updated_by = excluded.updated_by,
      updated_at = datetime('now')
  `).run(
    generateId("cred"),
    prov.id,
    params.environment,
    enc.ciphertext,
    enc.ivHex,
    enc.authTagHex,
    whEnc?.ciphertext ?? null,
    whEnc?.ivHex ?? null,
    whEnc?.authTagHex ?? null,
    hint,
    params.adminUserId
  );

  // If production credentials are stored for a partner, reflect live status
  if (params.environment === "production" && params.apiKey) {
    db.prepare(
      "UPDATE delivery_providers SET approval_status = 'live', updated_at = datetime('now') WHERE id = ?"
    ).run(prov.id);
  }

  logDeliveryAudit(params.adminUserId, "credentials_rotated", "delivery_provider", params.providerCode, {
    environment: params.environment,
    maskedHint: hint,
  });

  return { maskedHint: hint };
}

export interface ScoredDeliveryQuote extends DeliveryQuoteResult {
  providerId: string;
  priority: number;
  reliabilityScore: number;
  calculatedScore: number;
  recommended: boolean;
}

/**
 * Smart Delivery Selection Engine:
 * Fetches quotes across all enabled providers, compares charges, pickup ETA,
 * delivery ETA, distance, availability, reliability, and admin priority.
 */
export async function fetchRankedDeliveryQuotes(params: {
  orderId?: string;
  pickup: GeoPoint;
  dropoff: GeoPoint;
  orderValueInr: number;
  forceProductionCheck?: boolean;
  persistQuotes?: boolean;
}): Promise<{
  recommended: ScoredDeliveryQuote | null;
  quotes: ScoredDeliveryQuote[];
}> {
  const providers = listDeliveryProviders(false);
  const rawResults: Array<{ quote: DeliveryQuoteResult; provider: ProviderConfigRow }> = [];

  for (const prov of providers) {
    const adapter = getProviderAdapter(prov.code);
    const creds = getProviderCredentials(prov.id);
    const quote = await adapter.getDeliveryQuote(
      {
        orderId: params.orderId,
        pickup: params.pickup,
        dropoff: params.dropoff,
        orderValueInr: params.orderValueInr,
        forceProductionCheck: params.forceProductionCheck,
      },
      prov,
      creds
    );
    rawResults.push({ quote, provider: prov });
  }

  const serviceableQuotes = rawResults.filter((r) => r.quote.serviceable);
  const minFee = Math.min(...serviceableQuotes.map((r) => r.quote.quotedFee), 1);
  const maxFee = Math.max(...serviceableQuotes.map((r) => r.quote.quotedFee), minFee + 1);
  const minEta = Math.min(...serviceableQuotes.map((r) => r.quote.estimatedDeliveryMins), 1);
  const maxEta = Math.max(...serviceableQuotes.map((r) => r.quote.estimatedDeliveryMins), minEta + 1);

  const scored: ScoredDeliveryQuote[] = rawResults.map(({ quote, provider }) => {
    let score = 0;
    if (quote.serviceable) {
      const costScore =
        maxFee === minFee ? 100 : 100 - ((quote.quotedFee - minFee) / (maxFee - minFee)) * 100;
      const etaScore =
        maxEta === minEta
          ? 100
          : 100 - ((quote.estimatedDeliveryMins - minEta) / (maxEta - minEta)) * 100;
      const reliabilityScore = Math.min(100, Math.max(0, provider.reliability_score));
      // Lower priority number (e.g. 10) = higher preference (100 - priority)
      const priorityScore = Math.max(0, 100 - provider.priority);

      score = Math.round(
        (0.35 * costScore + 0.30 * etaScore + 0.20 * reliabilityScore + 0.15 * priorityScore) * 100
      ) / 100;
    }

    return {
      ...quote,
      providerId: provider.id,
      priority: provider.priority,
      reliabilityScore: provider.reliability_score,
      calculatedScore: score,
      recommended: false,
    };
  });

  // Sort serviceable first by score DESC, then priority ASC
  scored.sort((a, b) => {
    if (a.serviceable !== b.serviceable) return a.serviceable ? -1 : 1;
    if (b.calculatedScore !== a.calculatedScore) return b.calculatedScore - a.calculatedScore;
    return a.priority - b.priority;
  });

  const best = scored.find((q) => q.serviceable) ?? null;
  if (best) best.recommended = true;

  if (params.persistQuotes && params.orderId) {
    const db = getDb();
    const stmt = db.prepare(`
      INSERT INTO delivery_quotes (
        id, order_id, provider_id, provider_code, distance_km,
        estimated_pickup_mins, estimated_delivery_mins, quoted_fee,
        calculated_score, is_serviceable, unavailable_reason,
        is_sandbox_quote, quote_token, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const q of scored) {
      stmt.run(
        generateId("dq"),
        params.orderId,
        q.providerId,
        q.providerCode,
        q.distanceKm,
        q.estimatedPickupMins,
        q.estimatedDeliveryMins,
        q.quotedFee,
        q.calculatedScore,
        q.serviceable ? 1 : 0,
        q.unavailableReason ?? null,
        q.isSandbox ? 1 : 0,
        q.quoteToken ?? null,
        q.expiresAt
      );
    }
  }

  return { recommended: best, quotes: scored };
}

export interface DispatchDeliveryResult {
  success: boolean;
  deliveryOrderId?: string;
  providerCode?: DeliveryProviderCode;
  externalDeliveryId?: string;
  status: CanonicalDeliveryStatus;
  fallbackUsed: boolean;
  attempts: Array<{
    providerCode: DeliveryProviderCode;
    accepted: boolean;
    reason?: string;
  }>;
  customerChargedAgain: false;
  message: string;
}

/**
 * Dispatches delivery for an order with automatic provider fallback & zero double-charging.
 * Never confirms a delivery booking unless the provider explicitly returns accepted=true.
 */
export async function allocateAndDispatchDelivery(params: {
  orderId: string;
  preferredProviderCode?: DeliveryProviderCode;
  dispatchMode?: "auto" | "manual" | "fallback";
  allowFallback?: boolean;
  actorUserId?: string;
  forceProductionCheck?: boolean;
}): Promise<DispatchDeliveryResult> {
  const db = getDb();
  const order = db
    .prepare(
      `SELECT o.*, cp.kitchen_name, cp.latitude as chef_lat, cp.longitude as chef_lng,
              cp.locality as chef_locality, u.full_name as chef_name, u.phone as chef_phone
       FROM orders o
       JOIN chef_profiles cp ON cp.id = o.chef_id
       JOIN users u ON u.id = cp.user_id
       WHERE o.id = ?`
    )
    .get(params.orderId) as
    | {
        id: string;
        order_number: string;
        delivery_address_snapshot: string;
        food_subtotal: number;
        delivery_fee: number;
        kitchen_name: string;
        chef_lat: number;
        chef_lng: number;
        chef_locality: string;
        chef_name: string;
        chef_phone: string;
      }
    | undefined;

  if (!order) {
    throw new Error(`Order ${params.orderId} not found.`);
  }

  const address = JSON.parse(order.delivery_address_snapshot) as AddressSnapshot;
  const pickup: GeoPoint = {
    latitude: order.chef_lat,
    longitude: order.chef_lng,
    locality: order.chef_locality,
  };
  const dropoff: GeoPoint = {
    latitude: address.latitude,
    longitude: address.longitude,
    locality: address.locality,
    pincode: address.pincode,
  };

  const { quotes } = await fetchRankedDeliveryQuotes({
    orderId: order.id,
    pickup,
    dropoff,
    orderValueInr: order.food_subtotal,
    forceProductionCheck: params.forceProductionCheck,
    persistQuotes: true,
  });

  // Order candidate list: preferred provider first (if requested), then ranked serviceable providers,
  // ensuring FoodNearMe Own Fleet is included as final fallback if enabled.
  let candidates = quotes.filter((q) => q.serviceable);
  if (params.preferredProviderCode) {
    const preferred = quotes.find((q) => q.providerCode === params.preferredProviderCode);
    const others = candidates.filter((q) => q.providerCode !== params.preferredProviderCode);
    if (params.allowFallback === false) {
      candidates = preferred ? [preferred] : [];
    } else {
      candidates = preferred ? [preferred, ...others] : others;
    }
  }

  // Track attempt number without EVER touching the customer's payment record!
  const prevAttempts = db
    .prepare("SELECT COALESCE(MAX(attempt_number), 0) as max_att FROM delivery_orders WHERE order_id = ?")
    .get(order.id) as { max_att: number };
  let attemptNum = prevAttempts.max_att;

  // Deactivate prior active attempt before creating new one
  db.prepare("UPDATE delivery_orders SET is_active_attempt = 0 WHERE order_id = ?").run(order.id);

  const attempts: DispatchDeliveryResult["attempts"] = [];
  const allProviders = listDeliveryProviders(true);
  const provMap = new Map(allProviders.map((p) => [p.code, p]));

  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    const provConfig = provMap.get(candidate.providerCode);
    if (!provConfig) continue;

    attemptNum += 1;
    const isFallback = i > 0 || params.dispatchMode === "fallback";
    const dispatchMode = isFallback ? "fallback" : params.dispatchMode || "auto";

    if (!candidate.serviceable) {
      attempts.push({
        providerCode: candidate.providerCode,
        accepted: false,
        reason: candidate.unavailableReason || "Not serviceable",
      });
      continue;
    }

    const adapter = getProviderAdapter(candidate.providerCode);
    const creds = getProviderCredentials(provConfig.id);

    const createRes = await adapter.createDeliveryOrder(
      {
        orderId: order.id,
        orderNumber: order.order_number,
        pickup: {
          ...pickup,
          contactName: order.chef_name,
          contactPhone: order.chef_phone,
          kitchenName: order.kitchen_name,
        },
        dropoff: {
          ...dropoff,
          recipientName: address.recipientName,
          recipientPhoneMasked: maskPhone(address.recipientPhone),
          addressLine: `${address.line1}, ${address.locality}`,
        },
        orderValueInr: order.food_subtotal,
        quotedFee: candidate.quotedFee,
        quoteToken: candidate.quoteToken,
        forceProductionCheck: params.forceProductionCheck,
      },
      provConfig,
      creds
    );

    const deliveryOrderId = generateId("dord");

    if (!createRes.accepted) {
      // Log rejected/failed attempt — never confirm!
      db.prepare(`
        INSERT INTO delivery_orders (
          id, order_id, provider_id, provider_code, status, dispatch_mode,
          attempt_number, quoted_fee, provider_cost, customer_delivery_fee_locked,
          failure_reason, is_active_attempt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 0)
      `).run(
        deliveryOrderId,
        order.id,
        provConfig.id,
        candidate.providerCode,
        createRes.status === "failed" ? "failed" : "rejected",
        dispatchMode,
        attemptNum,
        candidate.quotedFee,
        order.delivery_fee,
        createRes.rejectionReason || "Provider did not accept booking"
      );

      recordDeliveryEvent({
        deliveryOrderId,
        orderId: order.id,
        providerCode: candidate.providerCode,
        eventType: "provider_rejected",
        status: createRes.status,
        actor: "system",
        message: `${provConfig.display_name} declined booking: ${createRes.rejectionReason || "Unavailable"}. ${
          i < candidates.length - 1 ? "Automatically falling back to next provider." : "No remaining providers."
        }`,
      });

      attempts.push({
        providerCode: candidate.providerCode,
        accepted: false,
        reason: createRes.rejectionReason,
      });
      continue;
    }

    // Provider explicitly ACCEPTED booking!
    db.prepare(`
      INSERT INTO delivery_orders (
        id, order_id, provider_id, provider_code, external_delivery_id, status,
        dispatch_mode, attempt_number, quoted_fee, provider_cost, customer_delivery_fee_locked,
        rider_name, rider_phone_masked, rider_vehicle, rider_lat, rider_lng, eta_mins,
        tracking_url, is_active_attempt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `).run(
      deliveryOrderId,
      order.id,
      provConfig.id,
      candidate.providerCode,
      createRes.externalDeliveryId ?? null,
      createRes.status,
      dispatchMode,
      attemptNum,
      candidate.quotedFee,
      createRes.providerCost ?? candidate.providerCost,
      order.delivery_fee,
      createRes.riderName ?? null,
      createRes.riderPhoneMasked ?? null,
      createRes.riderVehicle ?? null,
      createRes.riderLat ?? null,
      createRes.riderLng ?? null,
      createRes.etaMins ?? candidate.estimatedDeliveryMins,
      createRes.trackingUrl ?? `/orders/${order.id}`
    );

    // If FoodNearMe Own Fleet, also create a real delivery_assignments row
    if (candidate.providerCode === "foodnearme_own") {
      db.prepare(`
        INSERT INTO delivery_assignments (
          id, delivery_order_id, order_id, delivery_partner_id, status,
          partner_payout, pickup_lat, pickup_lng, dropoff_lat, dropoff_lng, assigned_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      `).run(
        generateId("dass"),
        deliveryOrderId,
        order.id,
        createRes.deliveryPartnerId ?? null,
        createRes.deliveryPartnerId ? "accepted" : "open",
        createRes.providerCost ?? Math.round(candidate.quotedFee * 0.82 * 100) / 100,
        pickup.latitude,
        pickup.longitude,
        dropoff.latitude,
        dropoff.longitude
      );
    }

    // Update parent order status safely
    const nextOrderStatus: OrderStatus =
      createRes.status === "rider_assigned" ? "rider_assigned" : "ready_for_pickup";
    db.prepare(
      "UPDATE orders SET status = CASE WHEN status IN ('delivered','cancelled') THEN status ELSE ? END, updated_at = datetime('now') WHERE id = ?"
    ).run(nextOrderStatus, order.id);

    recordDeliveryEvent({
      deliveryOrderId,
      orderId: order.id,
      providerCode: candidate.providerCode,
      eventType: isFallback ? "fallback_accepted" : "delivery_accepted",
      status: createRes.status,
      actor: params.actorUserId ? "admin" : "system",
      message: `${provConfig.display_name} accepted delivery (${createRes.externalDeliveryId})${
        isFallback ? " via automatic fallback" : ""
      }. Customer delivery charge remains locked at ₹${order.delivery_fee}.`,
      latitude: createRes.riderLat,
      longitude: createRes.riderLng,
    });

    logDeliveryAudit(
      params.actorUserId ?? null,
      isFallback ? "fallback_triggered" : "delivery_dispatched",
      "delivery_order",
      deliveryOrderId,
      {
        orderId: order.id,
        providerCode: candidate.providerCode,
        externalDeliveryId: createRes.externalDeliveryId,
        attemptsCount: attemptNum,
      }
    );

    attempts.push({ providerCode: candidate.providerCode, accepted: true });

    return {
      success: true,
      deliveryOrderId,
      providerCode: candidate.providerCode,
      externalDeliveryId: createRes.externalDeliveryId,
      status: createRes.status,
      fallbackUsed: isFallback,
      attempts,
      customerChargedAgain: false,
      message: `Dispatched via ${provConfig.display_name}${isFallback ? " (automatic fallback)" : ""}.`,
    };
  }

  return {
    success: false,
    status: "failed",
    fallbackUsed: attempts.length > 1,
    attempts,
    customerChargedAgain: false,
    message:
      attempts.length > 0
        ? `All eligible delivery providers declined or were unavailable (${attempts
            .map((a) => `${a.providerCode}: ${a.reason || "rejected"}`)
            .join("; ")}).`
        : "No serviceable delivery providers available for this route.",
  };
}

export async function cancelActiveDelivery(params: {
  orderId: string;
  reason: string;
  actorUserId?: string;
}): Promise<{ cancelled: boolean; message: string }> {
  const db = getDb();
  const active = db
    .prepare(
      `SELECT d.*, p.id as prov_id
       FROM delivery_orders d
       JOIN delivery_providers p ON p.id = d.provider_id
       WHERE d.order_id = ? AND d.is_active_attempt = 1
       ORDER BY d.created_at DESC LIMIT 1`
    )
    .get(params.orderId) as
    | {
        id: string;
        provider_id: string;
        provider_code: DeliveryProviderCode;
        external_delivery_id: string | null;
        status: CanonicalDeliveryStatus;
      }
    | undefined;

  if (!active) {
    return { cancelled: true, message: "No active delivery order to cancel." };
  }

  const provConfig = listDeliveryProviders(true).find((p) => p.code === active.provider_code)!;
  const adapter = getProviderAdapter(active.provider_code);
  const creds = getProviderCredentials(active.provider_id);

  if (active.external_delivery_id) {
    await adapter.cancelDeliveryOrder(active.external_delivery_id, params.reason, provConfig, creds);
  }

  db.prepare(`
    UPDATE delivery_orders
    SET status = 'cancelled', failure_reason = ?, is_active_attempt = 0, updated_at = datetime('now')
    WHERE id = ?
  `).run(params.reason, active.id);

  db.prepare(`
    UPDATE delivery_assignments
    SET status = 'cancelled', updated_at = datetime('now')
    WHERE delivery_order_id = ?
  `).run(active.id);

  recordDeliveryEvent({
    deliveryOrderId: active.id,
    orderId: params.orderId,
    providerCode: active.provider_code,
    eventType: "delivery_cancelled",
    status: "cancelled",
    actor: params.actorUserId ? "admin" : "system",
    message: `Delivery cancelled: ${params.reason}`,
  });

  return { cancelled: true, message: `Cancelled ${active.provider_code} delivery.` };
}

export interface IncomingWebhookPayload {
  idempotencyKey: string;
  externalDeliveryId: string;
  eventType:
    | "delivery_accepted"
    | "rider_assigned"
    | "reached_pickup"
    | "pickup_confirmed"
    | "in_transit"
    | "delivery_completed"
    | "delivery_cancelled"
    | "delivery_failed";
  riderName?: string;
  riderPhone?: string;
  riderVehicle?: string;
  latitude?: number;
  longitude?: number;
  etaMins?: number;
  message?: string;
  failureReason?: string;
}

const WEBHOOK_STATUS_MAP: Record<
  IncomingWebhookPayload["eventType"],
  { deliveryStatus: CanonicalDeliveryStatus; orderStatus?: OrderStatus }
> = {
  delivery_accepted: { deliveryStatus: "accepted", orderStatus: "ready_for_pickup" },
  rider_assigned: { deliveryStatus: "rider_assigned", orderStatus: "rider_assigned" },
  reached_pickup: { deliveryStatus: "reached_pickup", orderStatus: "reached_pickup" },
  pickup_confirmed: { deliveryStatus: "picked_up", orderStatus: "picked_up" },
  in_transit: { deliveryStatus: "in_transit", orderStatus: "out_for_delivery" },
  delivery_completed: { deliveryStatus: "delivered", orderStatus: "delivered" },
  delivery_cancelled: { deliveryStatus: "cancelled" },
  delivery_failed: { deliveryStatus: "failed" },
};

/**
 * Processes provider webhook events with:
 * 1. HMAC-SHA256 signature verification
 * 2. Strict idempotency key deduplication
 * 3. Canonical status & live tracking updates
 * 4. Optional automatic fallback on delivery_failed without double-charging
 */
export async function processDeliveryWebhook(params: {
  providerCode: DeliveryProviderCode;
  rawBody: string;
  signatureHeader: string | null;
  autoFallbackOnFailure?: boolean;
}): Promise<{
  ok: boolean;
  httpStatus: number;
  duplicate?: boolean;
  status: string;
  fallbackTriggered?: boolean;
  fallbackProvider?: DeliveryProviderCode;
  message: string;
}> {
  const db = getDb();
  const provider = listDeliveryProviders(true).find((p) => p.code === params.providerCode);
  if (!provider) {
    return { ok: false, httpStatus: 404, status: "unknown_provider", message: "Unknown delivery provider." };
  }

  let parsed: IncomingWebhookPayload;
  try {
    parsed = JSON.parse(params.rawBody) as IncomingWebhookPayload;
  } catch {
    return { ok: false, httpStatus: 400, status: "invalid_json", message: "Malformed JSON webhook body." };
  }

  if (!parsed.idempotencyKey || !parsed.externalDeliveryId || !parsed.eventType) {
    return {
      ok: false,
      httpStatus: 400,
      status: "missing_fields",
      message: "idempotencyKey, externalDeliveryId, and eventType are required.",
    };
  }

  const adapter = getProviderAdapter(params.providerCode);
  const creds = getProviderCredentials(provider.id);
  const signatureValid = adapter.verifyWebhookSignature(
    params.rawBody,
    params.signatureHeader,
    creds
  );

  const payloadHash = sha256Hex(params.rawBody);

  if (!signatureValid) {
    db.prepare(`
      INSERT OR IGNORE INTO delivery_webhooks (
        id, provider_code, idempotency_key, external_delivery_id, event_type,
        signature_header, signature_valid, processing_status, payload_hash, raw_payload, error_message
      ) VALUES (?, ?, ?, ?, ?, ?, 0, 'rejected_signature', ?, ?, 'Invalid HMAC signature')
    `).run(
      generateId("wh"),
      params.providerCode,
      `bad_sig_${parsed.idempotencyKey}_${Date.now()}`,
      parsed.externalDeliveryId,
      parsed.eventType,
      params.signatureHeader ?? "",
      payloadHash,
      params.rawBody
    );
    return {
      ok: false,
      httpStatus: 401,
      status: "rejected_signature",
      message: "Webhook signature verification failed.",
    };
  }

  // Idempotency Check
  const existingWh = db
    .prepare("SELECT id, processing_status FROM delivery_webhooks WHERE idempotency_key = ?")
    .get(parsed.idempotencyKey) as { id: string; processing_status: string } | undefined;

  if (existingWh) {
    return {
      ok: true,
      httpStatus: 200,
      duplicate: true,
      status: "duplicate_ignored",
      message: `Duplicate webhook ${parsed.idempotencyKey} ignored idempotently.`,
    };
  }

  const dOrder = db
    .prepare("SELECT * FROM delivery_orders WHERE external_delivery_id = ? AND provider_code = ?")
    .get(parsed.externalDeliveryId, params.providerCode) as
    | { id: string; order_id: string; status: CanonicalDeliveryStatus }
    | undefined;

  if (!dOrder) {
    db.prepare(`
      INSERT INTO delivery_webhooks (
        id, provider_code, idempotency_key, external_delivery_id, event_type,
        signature_header, signature_valid, processing_status, payload_hash, raw_payload, error_message
      ) VALUES (?, ?, ?, ?, ?, ?, 1, 'failed', ?, ?, 'Delivery order not found')
    `).run(
      generateId("wh"),
      params.providerCode,
      parsed.idempotencyKey,
      parsed.externalDeliveryId,
      parsed.eventType,
      params.signatureHeader ?? "",
      payloadHash,
      params.rawBody
    );
    return {
      ok: false,
      httpStatus: 404,
      status: "not_found",
      message: `No delivery order matched external ID ${parsed.externalDeliveryId}.`,
    };
  }

  const mapped = WEBHOOK_STATUS_MAP[parsed.eventType];
  if (!mapped) {
    return { ok: false, httpStatus: 400, status: "unsupported_event", message: "Unsupported webhook eventType." };
  }

  // Persist webhook record first
  db.prepare(`
    INSERT INTO delivery_webhooks (
      id, provider_code, idempotency_key, external_delivery_id, event_type,
      signature_header, signature_valid, processing_status, payload_hash, raw_payload, processed_at
    ) VALUES (?, ?, ?, ?, ?, ?, 1, 'processed', ?, ?, datetime('now'))
  `).run(
    generateId("wh"),
    params.providerCode,
    parsed.idempotencyKey,
    parsed.externalDeliveryId,
    parsed.eventType,
    params.signatureHeader ?? "",
    payloadHash,
    params.rawBody
  );

  // Update delivery order tracking info
  db.prepare(`
    UPDATE delivery_orders
    SET status = ?,
        rider_name = COALESCE(?, rider_name),
        rider_phone_masked = COALESCE(?, rider_phone_masked),
        rider_vehicle = COALESCE(?, rider_vehicle),
        rider_lat = COALESCE(?, rider_lat),
        rider_lng = COALESCE(?, rider_lng),
        eta_mins = COALESCE(?, eta_mins),
        failure_reason = COALESCE(?, failure_reason),
        is_active_attempt = CASE WHEN ? IN ('failed','cancelled') THEN 0 ELSE is_active_attempt END,
        updated_at = datetime('now')
    WHERE id = ?
  `).run(
    mapped.deliveryStatus,
    parsed.riderName ?? null,
    parsed.riderPhone ? maskPhone(parsed.riderPhone) : null,
    parsed.riderVehicle ?? null,
    parsed.latitude ?? null,
    parsed.longitude ?? null,
    parsed.etaMins ?? null,
    parsed.failureReason ?? null,
    mapped.deliveryStatus,
    dOrder.id
  );

  if (mapped.orderStatus) {
    db.prepare(
      "UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ? AND status NOT IN ('cancelled','delivered')"
    ).run(mapped.orderStatus, dOrder.order_id);
  }

  // Credit chef earnings on delivery_completed
  if (parsed.eventType === "delivery_completed") {
    const ord = db
      .prepare("SELECT chef_id, chef_net_earnings, payment_method FROM orders WHERE id = ?")
      .get(dOrder.order_id) as
      | { chef_id: string; chef_net_earnings: number; payment_method: string }
      | undefined;
    if (ord) {
      db.prepare(`
        UPDATE chef_profiles
        SET available_earnings = available_earnings + ?, total_earnings = total_earnings + ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(ord.chef_net_earnings, ord.chef_net_earnings, ord.chef_id);
      if (ord.payment_method === "cod") {
        db.prepare("UPDATE orders SET payment_status = 'paid' WHERE id = ?").run(dOrder.order_id);
        db.prepare("UPDATE payments SET status = 'cod_collected' WHERE order_id = ?").run(dOrder.order_id);
      }
    }
  }

  recordDeliveryEvent({
    deliveryOrderId: dOrder.id,
    orderId: dOrder.order_id,
    providerCode: params.providerCode,
    eventType: parsed.eventType,
    status: mapped.deliveryStatus,
    actor: "provider_webhook",
    message:
      parsed.message ||
      `${provider.display_name} update: ${parsed.eventType.replace(/_/g, " ")}`,
    latitude: parsed.latitude,
    longitude: parsed.longitude,
    payload: parsed as unknown as Record<string, unknown>,
  });

  // On delivery_failed, optionally trigger automatic fallback (e.g., to FoodNearMe Own Fleet)
  let fallbackTriggered = false;
  let fallbackProvider: DeliveryProviderCode | undefined;
  if (parsed.eventType === "delivery_failed" && params.autoFallbackOnFailure !== false) {
    const fallbackRes = await allocateAndDispatchDelivery({
      orderId: dOrder.order_id,
      preferredProviderCode: params.providerCode === "foodnearme_own" ? undefined : "foodnearme_own",
      dispatchMode: "fallback",
      allowFallback: true,
    });
    if (fallbackRes.success) {
      fallbackTriggered = true;
      fallbackProvider = fallbackRes.providerCode;
    }
  }

  return {
    ok: true,
    httpStatus: 200,
    status: "processed",
    fallbackTriggered,
    fallbackProvider,
    message: `Processed ${parsed.eventType} for ${parsed.externalDeliveryId}.`,
  };
}

export function recordDeliveryEvent(params: {
  deliveryOrderId: string;
  orderId: string;
  providerCode: DeliveryProviderCode;
  eventType: string;
  status: string;
  actor: "provider_webhook" | "system" | "chef" | "rider" | "admin";
  message: string;
  latitude?: number;
  longitude?: number;
  payload?: Record<string, unknown>;
}): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO delivery_events (
      id, delivery_order_id, order_id, provider_code, event_type,
      status, actor, message, latitude, longitude, payload
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    generateId("dev"),
    params.deliveryOrderId,
    params.orderId,
    params.providerCode,
    params.eventType,
    params.status,
    params.actor,
    params.message,
    params.latitude ?? null,
    params.longitude ?? null,
    JSON.stringify(params.payload ?? {})
  );
}

export function logDeliveryAudit(
  actorUserId: string | null,
  action: string,
  targetType: string,
  targetId: string,
  details: Record<string, unknown>
): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO delivery_audit_logs (id, actor_user_id, action, target_type, target_id, details)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(generateId("aud"), actorUserId, action, targetType, targetId, JSON.stringify(details));
}
