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
 * ShiprocketAdapter — Shiprocket Quick Hyperlocal API
 */
export class ShiprocketAdapter implements IDeliveryProviderAdapter {
  readonly code = "shiprocket_quick" as const;
  readonly displayName = "Shiprocket Quick";

  private getToken(credentials: DecryptedProviderCredentials | null): string | null {
    return credentials?.apiKey || process.env.SHIPROCKET_QUICK_TOKEN || null;
  }

  async checkServiceability(
    pickup: GeoPoint,
    dropoff: GeoPoint,
    config: ProviderConfigRow,
    credentials: DecryptedProviderCredentials | null,
    forceProductionCheck?: boolean
  ): Promise<ServiceabilityResult> {
    const distanceKm = calculateDistanceKm(pickup, dropoff);
    const token = this.getToken(credentials);
    const sim = getProviderSimulationRule(this.code);

    if (sim?.unavailable) {
      return {
        providerCode: this.code,
        serviceable: false,
        distanceKm,
        reason: "Shiprocket Quick hyperlocal couriers unavailable right now.",
        isSandbox: !token,
      };
    }

    if (isProductionRuntime(forceProductionCheck) && !token) {
      return {
        providerCode: this.code,
        serviceable: false,
        distanceKm,
        reason: "CREDENTIALS_REQUIRED: Shiprocket Quick bearer token not configured.",
        isSandbox: false,
      };
    }

    if (distanceKm > config.max_radius_km) {
      return {
        providerCode: this.code,
        serviceable: false,
        distanceKm,
        reason: `Distance (${distanceKm} km) exceeds Shiprocket Quick radius (${config.max_radius_km} km).`,
        isSandbox: !token,
      };
    }

    return {
      providerCode: this.code,
      serviceable: true,
      distanceKm,
      isSandbox: !token,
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
      providerCost: Math.round(fee * 0.89 * 100) / 100,
      quoteToken: `srq_qt_${crypto.randomBytes(6).toString("hex")}`,
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      isSandbox: svc.isSandbox,
    };
  }

  async createDeliveryOrder(
    request: CreateDeliveryOrderRequest,
    config: ProviderConfigRow,
    credentials: DecryptedProviderCredentials | null
  ): Promise<CreateDeliveryOrderResult> {
    const token = this.getToken(credentials);
    const sim = getProviderSimulationRule(this.code);

    if (isProductionRuntime(request.forceProductionCheck) && !token) {
      return {
        accepted: false,
        providerCode: this.code,
        status: "rejected",
        isSandbox: false,
        rejectionReason: "Shiprocket Quick credentials missing in production.",
      };
    }

    if (sim?.unavailable || sim?.rejectOrder) {
      return {
        accepted: false,
        providerCode: this.code,
        status: "rejected",
        isSandbox: !token,
        rejectionReason: sim.rejectReason || "Shiprocket Quick rejected assignment due to surge.",
      };
    }

    const distanceKm = calculateDistanceKm(request.pickup, request.dropoff);
    const eta = estimateDeliveryMinutes(distanceKm, config.avg_pickup_mins);
    const extId = `SRQ-SBX-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

    return {
      accepted: true,
      providerCode: this.code,
      externalDeliveryId: extId,
      status: "accepted",
      riderName: "Praveen M. (Shiprocket Quick Sandbox)",
      riderPhoneMasked: "+91 ******3842",
      riderVehicle: "EV Two-Wheeler · TS08-SR-9914",
      riderLat: request.pickup.latitude - 0.0015,
      riderLng: request.pickup.longitude + 0.0018,
      etaMins: eta.deliveryMins,
      trackingUrl: `/orders/${request.orderId}?provider=shiprocket_quick&ref=${extId}`,
      providerCost: Math.round(request.quotedFee * 0.89 * 100) / 100,
      isSandbox: !token,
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
      message: `Shiprocket Quick dispatch ${externalDeliveryId} cancelled (${reason}).`,
    };
  }

  async getDeliveryStatus(externalDeliveryId: string): Promise<DeliveryStatusResult> {
    return {
      providerCode: this.code,
      externalDeliveryId,
      status: "accepted",
      updatedAt: new Date().toISOString(),
      message: "Shiprocket Quick courier booking confirmed.",
    };
  }

  async getTrackingDetails(externalDeliveryId: string): Promise<TrackingDetailsResult> {
    return {
      providerCode: this.code,
      externalDeliveryId,
      status: "accepted",
      supportsLiveMap: true,
      riderName: "Praveen M. (Shiprocket Quick)",
      riderPhoneMasked: "+91 ******3842",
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
