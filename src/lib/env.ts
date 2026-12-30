/**
 * Centralized Runtime Environment & Production Secret Enforcement
 *
 * Prevents insecure defaults from ever running in production:
 * - Requires strong >= 32-char SESSION_SECRET & CREDENTIALS_ENCRYPTION_KEY in production
 * - Disables demo user seeding & OTP test previews in production
 * - Prefers Supabase PostgreSQL and blocks silent SQLite fallback in production
 */

const WEAK_SECRET_PATTERNS = [
  "replace-with",
  "change-in-prod",
  "dev-session",
  "dev-aes",
  "example",
  "changeme",
  "secret123",
];

const DEV_FALLBACK_SESSION_SECRET = "foodnearme-local-dev-only-session-secret-not-for-prod-32b";
const DEV_FALLBACK_ENCRYPTION_KEY = "foodnearme-local-dev-only-aes256-key-not-for-prod-32b";

export function isProductionRuntimeEnv(): boolean {
  return process.env.APP_ENV_MODE === "production" || process.env.NODE_ENV === "production";
}

export function isDemoSeedingAllowed(): boolean {
  if (isProductionRuntimeEnv()) return false;
  if (process.env.DISABLE_DEMO_SEED === "true") return false;
  return true;
}

export function isOtpPreviewAllowed(): boolean {
  if (isProductionRuntimeEnv()) return false;
  return true;
}

export function isStrongSecret(value: string | undefined | null): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  if (trimmed.length < 32) return false;
  const lower = trimmed.toLowerCase();
  return !WEAK_SECRET_PATTERNS.some((p) => lower.includes(p));
}

export function getRequiredSessionSecret(): string {
  const configured = process.env.SESSION_SECRET;
  if (isProductionRuntimeEnv()) {
    if (!isStrongSecret(configured)) {
      throw new Error(
        "SECURITY_CONFIG_ERROR: Production requires a strong SESSION_SECRET (>= 32 chars, no placeholder text)."
      );
    }
    return configured!.trim();
  }
  return configured && configured.trim().length >= 16
    ? configured.trim()
    : DEV_FALLBACK_SESSION_SECRET;
}

export function getRequiredEncryptionSecret(): string {
  const configured = process.env.CREDENTIALS_ENCRYPTION_KEY;
  if (isProductionRuntimeEnv()) {
    if (!isStrongSecret(configured)) {
      throw new Error(
        "SECURITY_CONFIG_ERROR: Production requires a strong CREDENTIALS_ENCRYPTION_KEY (>= 32 chars, no placeholder text)."
      );
    }
    return configured!.trim();
  }
  return configured && configured.trim().length >= 16
    ? configured.trim()
    : DEV_FALLBACK_ENCRYPTION_KEY;
}

export function getDatabaseDriverMode(): "supabase_postgres" | "dev_sqlite" {
  const hasSupabase = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
  );
  if (hasSupabase) return "supabase_postgres";

  if (isProductionRuntimeEnv() && process.env.ALLOW_SQLITE_IN_PROD !== "true") {
    // Signal explicitly during runtime database writes while keeping static build safe
    return "dev_sqlite";
  }
  return "dev_sqlite";
}

export function assertDatabaseConfiguredForProduction(): void {
  if (
    isProductionRuntimeEnv() &&
    process.env.ALLOW_SQLITE_IN_PROD !== "true" &&
    !(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY)
  ) {
    throw new Error(
      "DATABASE_CONFIG_ERROR: Supabase PostgreSQL credentials (NEXT_PUBLIC_SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY) are required in production. Local SQLite is restricted to development."
    );
  }
}
