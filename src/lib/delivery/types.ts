import type { CanonicalDeliveryStatus, DeliveryProviderCode, GeoPoint } from "../types";

export interface ProviderConfigRow {
  id: string;
  code: DeliveryProviderCode;
  display_name: string;
  integration_type: "official_partner_placeholder" | "hyperlocal_api" | "ondc_beckn" | "own_fleet";
  approval_status: "partner_approval_required" | "sandbox" | "live";
  is_enabled: number;
  priority: number;
  reliability_score: number;
  avg_pickup_mins: number;
  base_fee: number;
  per_km_fee: number;
  max_radius_km: number;
  supports_live_tracking: number;
  webhook_endpoint_path: string;
  docs_setup_notes: string;
  surge_multiplier?: number;
  delivery_commission_percent?: number;
}

export interface DecryptedProviderCredentials {
  apiKey?: string;
  apiSecret?: string;
  merchantId?: string;
  subscriberId?: string;
  webhookSecret?: string;
  baseUrl?: string;
  environment: "sandbox" | "production";
}

export interface ServiceabilityResult {
  providerCode: DeliveryProviderCode;
  serviceable: boolean;
  distanceKm: number;
  reason?: string;
  isSandbox: boolean;
  requiresPartnerApproval?: boolean;
}

export interface DeliveryQuoteRequest {
  orderId?: string;
  pickup: GeoPoint;
  dropoff: GeoPoint;
  orderValueInr: number;
  itemWeightGrams?: number;
  forceProductionCheck?: boolean;
}

export interface DeliveryQuoteResult {
  providerCode: DeliveryProviderCode;
  providerName: string;
  serviceable: boolean;
  distanceKm: number;
  estimatedPickupMins: number;
  estimatedDeliveryMins: number;
  quotedFee: number;
  providerCost: number;
  quoteToken?: string;
  expiresAt: string;
  isSandbox: boolean;
  unavailableReason?: string;
  setupInstructions?: string;
}

export interface CreateDeliveryOrderRequest {
  orderId: string;
  orderNumber: string;
  pickup: GeoPoint & { contactName: string; contactPhone: string; kitchenName: string };
  dropoff: GeoPoint & { recipientName: string; recipientPhoneMasked: string; addressLine: string };
  orderValueInr: number;
  quotedFee: number;
  quoteToken?: string;
  forceProductionCheck?: boolean;
}

export interface CreateDeliveryOrderResult {
  accepted: boolean;
  providerCode: DeliveryProviderCode;
  externalDeliveryId?: string;
  status: CanonicalDeliveryStatus;
  riderName?: string;
  riderPhoneMasked?: string;
  riderVehicle?: string;
  riderLat?: number;
  riderLng?: number;
  etaMins?: number;
  trackingUrl?: string;
  providerCost?: number;
  isSandbox: boolean;
  rejectionReason?: string;
  deliveryPartnerId?: string;
}

export interface CancelDeliveryResult {
  cancelled: boolean;
  providerCode: DeliveryProviderCode;
  externalDeliveryId: string;
  cancellationFeeInr: number;
  message: string;
}

export interface DeliveryStatusResult {
  providerCode: DeliveryProviderCode;
  externalDeliveryId: string;
  status: CanonicalDeliveryStatus;
  updatedAt: string;
  message: string;
}

export interface TrackingDetailsResult {
  providerCode: DeliveryProviderCode;
  externalDeliveryId: string;
  status: CanonicalDeliveryStatus;
  supportsLiveMap: boolean;
  riderName?: string;
  riderPhoneMasked?: string;
  riderVehicle?: string;
  riderLat?: number;
  riderLng?: number;
  etaMins?: number;
  trackingUrl?: string;
  lastUpdatedAt: string;
}

export interface IDeliveryProviderAdapter {
  readonly code: DeliveryProviderCode;
  readonly displayName: string;

  checkServiceability(
    pickup: GeoPoint,
    dropoff: GeoPoint,
    config: ProviderConfigRow,
    credentials: DecryptedProviderCredentials | null,
    forceProductionCheck?: boolean
  ): Promise<ServiceabilityResult>;

  getDeliveryQuote(
    request: DeliveryQuoteRequest,
    config: ProviderConfigRow,
    credentials: DecryptedProviderCredentials | null
  ): Promise<DeliveryQuoteResult>;

  createDeliveryOrder(
    request: CreateDeliveryOrderRequest,
    config: ProviderConfigRow,
    credentials: DecryptedProviderCredentials | null
  ): Promise<CreateDeliveryOrderResult>;

  cancelDeliveryOrder(
    externalDeliveryId: string,
    reason: string,
    config: ProviderConfigRow,
    credentials: DecryptedProviderCredentials | null
  ): Promise<CancelDeliveryResult>;

  getDeliveryStatus(
    externalDeliveryId: string,
    config: ProviderConfigRow,
    credentials: DecryptedProviderCredentials | null
  ): Promise<DeliveryStatusResult>;

  getTrackingDetails(
    externalDeliveryId: string,
    config: ProviderConfigRow,
    credentials: DecryptedProviderCredentials | null
  ): Promise<TrackingDetailsResult>;

  verifyWebhookSignature(
    rawBody: string,
    signatureHeader: string | null,
    credentials: DecryptedProviderCredentials | null
  ): boolean;
}
