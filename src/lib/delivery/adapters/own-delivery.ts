import crypto from "node:crypto";
import { getDb } from "../../db";
import { maskPhone } from "../../security";
import { calculateDistanceKm } from "../geo";
import {
  computeDynamicDeliveryFee,
  estimateDeliveryMinutes,
  getProviderSimulationRule,
  verifyStandardWebhookHmac,
} from "./base";
import type {
  CancelDeliveryResult,
  CreateDeliveryOrderRequest,
  CreateDeliveryOrderResult,
  DecryptedProviderCredentials,
  DeliveryQuoteRequest,
  DeliveryQuoteResult,
  DeliveryStatusResult,
  IDeliveryProviderAdapter,
  ProviderConfigRow,
  ServiceabilityResult,
  TrackingDetailsResult,
} from "../types";
import type { GeoPoint } from "../../types";

interface OnlinePartnerRow {
  id: string;
  user_id: string;
  full_name: string;
  phone: string;
  vehicle_type: string;
  vehicle_number: string;
  current_lat: number | null;
  current_lng: number | null;
  rating_avg: number;
}

/**
 * OwnDeliveryAdapter — FoodNearMe Verified In-House Delivery Partner Network
 * Backed by real verified `delivery_partners` rows in PostgreSQL / SQLite.
 */
export class OwnDeliveryAdapter implements IDeliveryProviderAdapter {
  readonly code = "foodnearme_own" as const;
  readonly displayName = "FoodNearMe Delivery Partners";

  private findAvailableVerifiedPartners(): OnlinePartnerRow[] {
    const db = getDb();
    return db
      .prepare(
        `SELECT dp.id, dp.user_id, u.full_name, u.phone, dp.vehicle_type, dp.vehicle_number,
                dp.current_lat, dp.current_lng, dp.rating_avg
         FROM delivery_partners dp
         JOIN users u ON u.id = dp.user_id
         WHERE dp.verification_status = 'verified' AND u.status = 'active' AND dp.is_online = 1
         ORDER BY dp.rating_avg DESC`
      )
      .all() as unknown as OnlinePartnerRow[];
  }

  async checkServiceability(
    pickup: GeoPoint,
    dropoff: GeoPoint,
    config: ProviderConfigRow
  ): Promise<ServiceabilityResult> {
    const distanceKm = calculateDistanceKm(pickup, dropoff);
    const sim = getProviderSimulationRule(this.code);
    if (sim?.unavailable) {
      return {
        providerCode: this.code,
        serviceable: false,
        distanceKm,
        reason: "All FoodNearMe local riders are currently busy.",
        isSandbox: false,
      };
    }

    if (distanceKm > config.max_radius_km) {
      return {
        providerCode: this.code,
        serviceable: false,
        distanceKm,
        reason: `Outside FoodNearMe own-fleet hyperlocal radius (${config.max_radius_km} km).`,
        isSandbox: false,
      };
    }

    const partners = this.findAvailableVerifiedPartners();
    if (partners.length === 0) {
      return {
        providerCode: this.code,
        serviceable: false,
        distanceKm,
        reason: "No verified FoodNearMe delivery partners are currently online.",
        isSandbox: false,
      };
    }

    return {
      providerCode: this.code,
      serviceable: true,
      distanceKm,
      isSandbox: false,
    };
  }

  async getDeliveryQuote(
    request: DeliveryQuoteRequest,
    config: ProviderConfigRow
  ): Promise<DeliveryQuoteResult> {
    const svc = await this.checkServiceability(request.pickup, request.dropoff, config);
    const eta = estimateDeliveryMinutes(svc.distanceKm, config.avg_pickup_mins);
    const fee = computeDynamicDeliveryFee(svc.distanceKm, config);

    return {
      providerCode: this.code,
      providerName: this.displayName,
      serviceable: svc.serviceable,
      distanceKm: svc.distanceKm,
      estimatedPickupMins: eta.pickupMins,
      estimatedDeliveryMins: eta.deliveryMins,
      quotedFee: fee,
      providerCost: Math.round(fee * 0.82 * 100) / 100,
      quoteToken: svc.serviceable ? `own_qt_${crypto.randomBytes(5).toString("hex")}` : undefined,
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      isSandbox: false,
      unavailableReason: svc.reason,
    };
  }

  async createDeliveryOrder(
    request: CreateDeliveryOrderRequest,
    config: ProviderConfigRow
  ): Promise<CreateDeliveryOrderResult> {
    const sim = getProviderSimulationRule(this.code);
    if (sim?.unavailable || sim?.rejectOrder) {
      return {
        accepted: false,
        providerCode: this.code,
        status: "rejected",
        isSandbox: false,
        rejectionReason: sim.rejectReason || "No FoodNearMe rider accepted within dispatch window.",
      };
    }

    const partners = this.findAvailableVerifiedPartners();
    if (partners.length === 0) {
      return {
        accepted: false,
        providerCode: this.code,
        status: "rejected",
        isSandbox: false,
        rejectionReason: "No verified FoodNearMe delivery partners are online right now.",
      };
    }

    // Pick closest verified online partner
    const chosen = partners
      .map((p) => ({
        partner: p,
        dist:
          p.current_lat != null && p.current_lng != null
            ? calculateDistanceKm({ latitude: p.current_lat, longitude: p.current_lng }, request.pickup)
            : 2.5,
      }))
      .sort((a, b) => a.dist - b.dist)[0].partner;

    const distanceKm = calculateDistanceKm(request.pickup, request.dropoff);
    const eta = estimateDeliveryMinutes(distanceKm, config.avg_pickup_mins);
    const extId = `FNM-OWN-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

    return {
      accepted: true,
      providerCode: this.code,
      externalDeliveryId: extId,
      status: "rider_assigned",
      riderName: chosen.full_name,
      riderPhoneMasked: maskPhone(chosen.phone),
      riderVehicle: `${chosen.vehicle_type.replace("_", " ").toUpperCase()} (${chosen.vehicle_number})`,
      riderLat: chosen.current_lat ?? request.pickup.latitude,
      riderLng: chosen.current_lng ?? request.pickup.longitude,
      etaMins: eta.deliveryMins,
      trackingUrl: `/orders/${request.orderId}`,
      providerCost: Math.round(request.quotedFee * 0.82 * 100) / 100,
      isSandbox: false,
      deliveryPartnerId: chosen.id,
    };
  }

  async cancelDeliveryOrder(
    externalDeliveryId: string,
    reason: string
  ): Promise<CancelDeliveryResult> {
    const db = getDb();
    db.prepare(`
      UPDATE delivery_assignments
      SET status = 'cancelled', updated_at = datetime('now')
      WHERE delivery_order_id IN (SELECT id FROM delivery_orders WHERE external_delivery_id = ?)
    `).run(externalDeliveryId);

    return {
      cancelled: true,
      providerCode: this.code,
      externalDeliveryId,
      cancellationFeeInr: 0,
      message: `FoodNearMe partner assignment ${externalDeliveryId} cancelled (${reason}).`,
    };
  }

  async getDeliveryStatus(externalDeliveryId: string): Promise<DeliveryStatusResult> {
    const db = getDb();
    const row = db
      .prepare("SELECT status, updated_at FROM delivery_orders WHERE external_delivery_id = ?")
      .get(externalDeliveryId) as { status: DeliveryStatusResult["status"]; updated_at: string } | undefined;

    return {
      providerCode: this.code,
      externalDeliveryId,
      status: row?.status || "requested",
      updatedAt: row?.updated_at || new Date().toISOString(),
      message: `Own fleet status: ${row?.status || "requested"}`,
    };
  }

  async getTrackingDetails(externalDeliveryId: string): Promise<TrackingDetailsResult> {
    const db = getDb();
    const row = db
      .prepare(
        `SELECT status, rider_name, rider_phone_masked, rider_vehicle, rider_lat, rider_lng, eta_mins, updated_at
         FROM delivery_orders WHERE external_delivery_id = ?`
      )
      .get(externalDeliveryId) as
      | {
          status: TrackingDetailsResult["status"];
          rider_name: string | null;
          rider_phone_masked: string | null;
          rider_vehicle: string | null;
          rider_lat: number | null;
          rider_lng: number | null;
          eta_mins: number | null;
          updated_at: string;
        }
      | undefined;

    return {
      providerCode: this.code,
      externalDeliveryId,
      status: row?.status || "requested",
      supportsLiveMap: true,
      riderName: row?.rider_name || undefined,
      riderPhoneMasked: row?.rider_phone_masked || undefined,
      riderVehicle: row?.rider_vehicle || undefined,
      riderLat: row?.rider_lat ?? undefined,
      riderLng: row?.rider_lng ?? undefined,
      etaMins: row?.eta_mins ?? undefined,
      lastUpdatedAt: row?.updated_at || new Date().toISOString(),
    };
  }

  verifyWebhookSignature(
    rawBody: string,
    signatureHeader: string | null,
    credentials: DecryptedProviderCredentials | null
  ): boolean {
    return verifyStandardWebhookHmac(this.code, rawBody, signatureHeader, credentials);
  }
}
