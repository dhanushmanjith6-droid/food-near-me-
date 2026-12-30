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
 * ShadowfaxAdapter — Shadowfax Flash Hyperlocal Delivery API
 */
export class ShadowfaxAdapter implements IDeliveryProviderAdapter {
  readonly code = "shadowfax" as const;
  readonly displayName = "Shadowfax Hyperlocal";

  private getToken(credentials: DecryptedProviderCredentials | null): string | null {
    return credentials?.apiKey || process.env.SHADOWFAX_API_TOKEN || null;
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
        reason: "Shadowfax riders currently unavailable in this hyperlocal zone.",
        isSandbox: !token,
      };
    }

    if (isProductionRuntime(forceProductionCheck) && !token) {
      return {
        providerCode: this.code,
        serviceable: false,
        distanceKm,
        reason: "CREDENTIALS_REQUIRED: Shadowfax API token is not configured for production.",
        isSandbox: false,
      };
    }

    if (distanceKm > config.max_radius_km) {
      return {
        providerCode: this.code,
        serviceable: false,
        distanceKm,
        reason: `Distance (${distanceKm} km) exceeds Shadowfax max radius (${config.max_radius_km} km).`,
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
      providerCost: Math.round(fee * 0.9 * 100) / 100,
      quoteToken: `sfx_qt_${crypto.randomBytes(6).toString("hex")}`,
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
        rejectionReason: "Shadowfax API token missing in production mode.",
      };
    }

    if (sim?.unavailable || sim?.rejectOrder) {
      return {
        accepted: false,
        providerCode: this.code,
        status: "rejected",
        isSandbox: !token,
        rejectionReason: sim.rejectReason || "Shadowfax Flash API rejected order: no nearby riders.",
      };
    }

    // Live HTTP integration structure when credentials + custom baseUrl are present
    if (token && credentials?.baseUrl) {
      try {
        const res = await fetch(`${credentials.baseUrl.replace(/\/$/, "")}/v2/orders/`, {
          method: "POST",
          headers: {
            Authorization: `Token ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            client_order_id: request.orderNumber,
            pickup_details: {
              name: request.pickup.kitchenName,
              latitude: request.pickup.latitude,
              longitude: request.pickup.longitude,
              address: request.pickup.addressLine || request.pickup.locality,
            },
            drop_details: {
              name: request.dropoff.recipientName,
              latitude: request.dropoff.latitude,
              longitude: request.dropoff.longitude,
              address: request.dropoff.addressLine,
            },
            order_amount: request.orderValueInr,
          }),
        });
        if (!res.ok) {
          return {
            accepted: false,
            providerCode: this.code,
            status: "rejected",
            isSandbox: false,
            rejectionReason: `Shadowfax API HTTP ${res.status}`,
          };
        }
        const data = (await res.json()) as { sfx_order_id?: string; tracking_url?: string };
        return {
          accepted: true,
          providerCode: this.code,
          externalDeliveryId: data.sfx_order_id || `SFX-LIVE-${Date.now()}`,
          status: "accepted",
          trackingUrl: data.tracking_url,
          providerCost: Math.round(request.quotedFee * 0.9 * 100) / 100,
          isSandbox: false,
        };
      } catch (err) {
        return {
          accepted: false,
          providerCode: this.code,
          status: "failed",
          isSandbox: false,
          rejectionReason: `Shadowfax network error: ${(err as Error).message}`,
        };
      }
    }

    const distanceKm = calculateDistanceKm(request.pickup, request.dropoff);
    const eta = estimateDeliveryMinutes(distanceKm, config.avg_pickup_mins);
    const extId = `SFX-SBX-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

    return {
      accepted: true,
      providerCode: this.code,
      externalDeliveryId: extId,
      status: "accepted",
      riderName: "Karthik V. (Shadowfax Sandbox)",
      riderPhoneMasked: "+91 ******5291",
      riderVehicle: "Honda Activa · TS07-FX-3012",
      riderLat: request.pickup.latitude + 0.002,
      riderLng: request.pickup.longitude - 0.002,
      etaMins: eta.deliveryMins,
      trackingUrl: `/orders/${request.orderId}?provider=shadowfax&ref=${extId}`,
      providerCost: Math.round(request.quotedFee * 0.9 * 100) / 100,
      isSandbox: true,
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
      message: `Shadowfax delivery ${externalDeliveryId} cancelled (${reason}).`,
    };
  }

  async getDeliveryStatus(externalDeliveryId: string): Promise<DeliveryStatusResult> {
    return {
      providerCode: this.code,
      externalDeliveryId,
      status: "rider_assigned",
      updatedAt: new Date().toISOString(),
      message: "Shadowfax Flash rider heading to pickup kitchen.",
    };
  }

  async getTrackingDetails(externalDeliveryId: string): Promise<TrackingDetailsResult> {
    return {
      providerCode: this.code,
      externalDeliveryId,
      status: "rider_assigned",
      supportsLiveMap: true,
      riderName: "Karthik V. (Shadowfax)",
      riderPhoneMasked: "+91 ******5291",
      etaMins: 22,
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
