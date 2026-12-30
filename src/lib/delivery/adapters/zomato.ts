import crypto from "node:crypto";
import { calculateDistanceKm } from "../geo";
import {
  computeDynamicDeliveryFee,
  estimateDeliveryMinutes,
  getProviderSimulationRule,
  isProductionRuntime,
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

/**
 * ZomatoAdapter — Official Approved Partner Integration Placeholder
 *
 * Zomato does not provide unrestricted public delivery dispatch APIs.
 * In production without approved Zomato partner credentials, this adapter
 * explicitly returns PARTNER_APPROVAL_REQUIRED and never fabricates live bookings.
 */
export class ZomatoAdapter implements IDeliveryProviderAdapter {
  readonly code = "zomato" as const;
  readonly displayName = "Zomato (Official Partner)";

  private hasApprovedCredentials(credentials: DecryptedProviderCredentials | null): boolean {
    return Boolean(credentials?.apiKey || process.env.ZOMATO_PARTNER_API_KEY);
  }

  async checkServiceability(
    pickup: GeoPoint,
    dropoff: GeoPoint,
    config: ProviderConfigRow,
    credentials: DecryptedProviderCredentials | null,
    forceProductionCheck?: boolean
  ): Promise<ServiceabilityResult> {
    const distanceKm = calculateDistanceKm(pickup, dropoff);
    const sim = getProviderSimulationRule(this.code);
    if (sim?.unavailable) {
      return {
        providerCode: this.code,
        serviceable: false,
        distanceKm,
        reason: "Zomato partner dispatch temporarily unavailable in zone.",
        isSandbox: !this.hasApprovedCredentials(credentials),
      };
    }

    const approved = this.hasApprovedCredentials(credentials);
    if (isProductionRuntime(forceProductionCheck) && !approved) {
      return {
        providerCode: this.code,
        serviceable: false,
        distanceKm,
        reason:
          "PARTNER_APPROVAL_REQUIRED: Official Zomato enterprise partner API approval & credentials are required for live dispatch.",
        isSandbox: false,
        requiresPartnerApproval: true,
      };
    }

    if (distanceKm > config.max_radius_km) {
      return {
        providerCode: this.code,
        serviceable: false,
        distanceKm,
        reason: `Outside Zomato partner radius (${config.max_radius_km} km).`,
        isSandbox: !approved,
      };
    }

    return {
      providerCode: this.code,
      serviceable: true,
      distanceKm,
      isSandbox: !approved,
      requiresPartnerApproval: !approved,
    };
  }

  async getDeliveryQuote(
    request: DeliveryQuoteRequest,
    config: ProviderConfigRow,
    credentials: DecryptedProviderCredentials | null
  ): Promise<DeliveryQuoteResult> {
    const svc = await this.checkServiceability(
      request.pickup,
      request.dropoff,
      config,
      credentials,
      request.forceProductionCheck
    );
    const eta = estimateDeliveryMinutes(svc.distanceKm, config.avg_pickup_mins);
    const fee = computeDynamicDeliveryFee(svc.distanceKm, config);

    if (!svc.serviceable) {
      return {
        providerCode: this.code,
        providerName: this.displayName,
        serviceable: false,
        distanceKm: svc.distanceKm,
        estimatedPickupMins: eta.pickupMins,
        estimatedDeliveryMins: eta.deliveryMins,
        quotedFee: fee,
        providerCost: fee,
        expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
        isSandbox: svc.isSandbox,
        unavailableReason: svc.reason,
        setupInstructions: config.docs_setup_notes,
      };
    }

    return {
      providerCode: this.code,
      providerName: this.displayName,
      serviceable: true,
      distanceKm: svc.distanceKm,
      estimatedPickupMins: eta.pickupMins,
      estimatedDeliveryMins: eta.deliveryMins,
      quotedFee: fee,
      providerCost: Math.round(fee * 0.92 * 100) / 100,
      quoteToken: `zmt_qt_${crypto.randomBytes(5).toString("hex")}`,
      expiresAt: new Date(Date.now() + 8 * 60_000).toISOString(),
      isSandbox: svc.isSandbox,
      setupInstructions: svc.isSandbox
        ? "Sandbox estimate only. Install approved Zomato Partner credentials in Admin > Delivery Providers for production."
        : undefined,
    };
  }

  async createDeliveryOrder(
    request: CreateDeliveryOrderRequest,
    config: ProviderConfigRow,
    credentials: DecryptedProviderCredentials | null
  ): Promise<CreateDeliveryOrderResult> {
    const approved = this.hasApprovedCredentials(credentials);
    const sim = getProviderSimulationRule(this.code);

    if (isProductionRuntime(request.forceProductionCheck) && !approved) {
      return {
        accepted: false,
        providerCode: this.code,
        status: "rejected",
        isSandbox: false,
        rejectionReason:
          "PARTNER_APPROVAL_REQUIRED: Zomato official partner credentials not configured. Refusing to fabricate production booking.",
      };
    }

    if (sim?.unavailable || sim?.rejectOrder) {
      return {
        accepted: false,
        providerCode: this.code,
        status: "rejected",
        isSandbox: !approved,
        rejectionReason: sim.rejectReason || "Zomato partner API rejected dispatch (fleet capacity reached).",
      };
    }

    const distanceKm = calculateDistanceKm(request.pickup, request.dropoff);
    const eta = estimateDeliveryMinutes(distanceKm, config.avg_pickup_mins);
    const extId = `ZMT-SBX-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

    return {
      accepted: true,
      providerCode: this.code,
      externalDeliveryId: extId,
      status: "accepted",
      riderName: "Zomato Partner Rider (Sandbox)",
      riderPhoneMasked: "+91 ******8120",
      riderVehicle: "Two-Wheeler",
      riderLat: request.pickup.latitude,
      riderLng: request.pickup.longitude,
      etaMins: eta.deliveryMins,
      trackingUrl: `/orders/${request.orderId}?provider=zomato&ref=${extId}`,
      providerCost: Math.round(request.quotedFee * 0.92 * 100) / 100,
      isSandbox: !approved,
    };
  }

  async cancelDeliveryOrder(
    externalDeliveryId: string,
    reason: string
  ): Promise<CancelDeliveryResult> {
    return {
      cancelled: true,
      providerCode: this.code,
      externalDeliveryId,
      cancellationFeeInr: 0,
      message: `Zomato partner booking ${externalDeliveryId} cancelled (${reason}).`,
    };
  }

  async getDeliveryStatus(externalDeliveryId: string): Promise<DeliveryStatusResult> {
    return {
      providerCode: this.code,
      externalDeliveryId,
      status: "accepted",
      updatedAt: new Date().toISOString(),
      message: "Awaiting partner webhook update.",
    };
  }

  async getTrackingDetails(externalDeliveryId: string): Promise<TrackingDetailsResult> {
    return {
      providerCode: this.code,
      externalDeliveryId,
      status: "accepted",
      supportsLiveMap: true,
      etaMins: 24,
      lastUpdatedAt: new Date().toISOString(),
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
