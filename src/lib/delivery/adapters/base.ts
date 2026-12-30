import { verifyHmacSha256 } from "../../security";
import type { DeliveryProviderCode } from "../../types";
import type {
  DecryptedProviderCredentials,
  ProviderConfigRow,
} from "../types";

export const SANDBOX_DEFAULT_WEBHOOK_SECRET = "fnm_sandbox_delivery_webhook_secret_2026";

export function isProductionRuntime(forceProductionCheck?: boolean): boolean {
  return Boolean(forceProductionCheck || process.env.APP_ENV_MODE === "production");
}

export function getEffectiveWebhookSecret(
  providerCode: DeliveryProviderCode,
  credentials: DecryptedProviderCredentials | null
): string {
  if (credentials?.webhookSecret) return credentials.webhookSecret;
  const envMap: Record<DeliveryProviderCode, string | undefined> = {
    zomato: process.env.ZOMATO_WEBHOOK_SECRET,
    swiggy: process.env.SWIGGY_WEBHOOK_SECRET,
    shadowfax: process.env.SHADOWFAX_WEBHOOK_SECRET,
    shiprocket_quick: process.env.SHIPROCKET_WEBHOOK_SECRET,
    ondc: process.env.ONDC_WEBHOOK_SECRET,
    foodnearme_own: process.env.SESSION_SECRET || SANDBOX_DEFAULT_WEBHOOK_SECRET,
  };
  return envMap[providerCode] || SANDBOX_DEFAULT_WEBHOOK_SECRET;
}

export function verifyStandardWebhookHmac(
  providerCode: DeliveryProviderCode,
  rawBody: string,
  signatureHeader: string | null,
  credentials: DecryptedProviderCredentials | null
): boolean {
  const secret = getEffectiveWebhookSecret(providerCode, credentials);
  return verifyHmacSha256(rawBody, signatureHeader, secret);
}

export function computeDynamicDeliveryFee(
  distanceKm: number,
  config: ProviderConfigRow
): number {
  const surge = config.surge_multiplier ?? 1.0;
  const raw = (config.base_fee + distanceKm * config.per_km_fee) * surge;
  return Math.round(raw * 100) / 100;
}

export function estimateDeliveryMinutes(
  distanceKm: number,
  avgPickupMins: number
): { pickupMins: number; deliveryMins: number } {
  // Average Hyderabad hyperlocal two-wheeler speed ~18 km/h => ~3.3 mins/km
  const transitMins = Math.max(8, Math.round(distanceKm * 3.5));
  return {
    pickupMins: avgPickupMins,
    deliveryMins: avgPickupMins + transitMins,
  };
}

/**
 * Deterministic test-only failure injector so automated test suites can test
 * provider unavailability, rejection, and fallback cascades cleanly without
 * modifying production behavior.
 */
export interface ProviderSimulationRule {
  unavailable?: boolean;
  rejectOrder?: boolean;
  rejectReason?: string;
}

const simulationRules = new Map<DeliveryProviderCode, ProviderSimulationRule>();

export function setProviderSimulationRule(
  code: DeliveryProviderCode,
  rule: ProviderSimulationRule | null
): void {
  if (!rule) simulationRules.delete(code);
  else simulationRules.set(code, rule);
}

export function clearAllProviderSimulationRules(): void {
  simulationRules.clear();
}

export function getProviderSimulationRule(
  code: DeliveryProviderCode
): ProviderSimulationRule | undefined {
  return simulationRules.get(code);
}
