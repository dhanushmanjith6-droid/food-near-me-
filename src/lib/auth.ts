import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getDb, generateId } from "./db";
import {
  hashOtpCode,
  signSessionToken,
  verifyOtpCodeHash,
  verifySessionToken,
} from "./security";
import { dispatchOtpMessage } from "./sms";
import { isProductionRuntimeEnv } from "./env";
import { supaGetUserById, useSupabaseBackend } from "./supabase-store";
import { getSupabaseAdminClient } from "./supabase";
import type { SessionUser, UserRole } from "./types";

export const SESSION_COOKIE_NAME = "fnm_session";

export async function getCurrentUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return getUserFromToken(token);
}

export async function getUserFromToken(
  token: string | undefined | null
): Promise<SessionUser | null> {
  const payload = verifySessionToken(token);
  if (!payload) return null;

  if (useSupabaseBackend()) {
    return supaGetUserById(payload.userId);
  }

  const db = getDb();
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.phone, u.full_name, u.role, u.status, u.preferred_language,
              u.phone_verified, u.email_verified,
              cp.id as chef_id, dp.id as delivery_partner_id
       FROM users u
       LEFT JOIN chef_profiles cp ON cp.user_id = u.id
       LEFT JOIN delivery_partners dp ON dp.user_id = u.id
       WHERE u.id = ?`
    )
    .get(payload.userId) as
    | {
        id: string;
        email: string | null;
        phone: string | null;
        full_name: string;
        role: UserRole;
        status: "active" | "suspended" | "pending";
        preferred_language: "en" | "te";
        phone_verified: number;
        email_verified: number;
        chef_id: string | null;
        delivery_partner_id: string | null;
      }
    | undefined;

  if (!row || row.status === "suspended") return null;

  return {
    id: row.id,
    email: row.email,
    phone: row.phone,
    fullName: row.full_name,
    role: row.role,
    status: row.status,
    preferredLanguage: row.preferred_language,
    phoneVerified: Boolean(row.phone_verified),
    emailVerified: Boolean(row.email_verified),
    chefId: row.chef_id,
    deliveryPartnerId: row.delivery_partner_id,
  };
}

export async function setSessionCookie(userId: string, role: UserRole): Promise<void> {
  const token = signSessionToken(userId, role);
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProductionRuntimeEnv(),
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}

export async function requireRole(allowedRoles: UserRole[]): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) {
    throw new AuthError("Authentication required. Please sign in.", 401);
  }
  if (user.status === "suspended") {
    throw new AuthError("Your account has been suspended. Contact support.", 403);
  }
  if (!allowedRoles.includes(user.role)) {
    throw new AuthError(`Access restricted to: ${allowedRoles.join(", ")}`, 403);
  }
  return user;
}

export class AuthError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 401) {
    super(message);
    this.statusCode = statusCode;
  }
}

/**
 * Hardened OTP Issuance:
 * - Stores ONLY HMAC-SHA256 hashed OTP in database (never plaintext)
 * - Dispatches real SMS/Email via MSG91, Twilio, or Resend
 * - NEVER returns OTP previews in production
 */
export async function issueOtpCode(
  contact: string,
  purpose = "login"
): Promise<{
  otpId: string;
  delivered: boolean;
  provider: string;
  mode: "dev_sandbox" | "live";
  devOtpPreview?: string;
  expiresInSeconds: number;
  error?: string;
}> {
  const normalizedContact = contact.trim().toLowerCase();
  const code = String(crypto.randomInt(100000, 999999));
  const codeHash = hashOtpCode(normalizedContact, code);
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

  // Dispatch first so we fail cleanly if production lacks an SMS/Email gateway
  const dispatch = await dispatchOtpMessage(contact.trim(), code);
  if (!dispatch.delivered) {
    return {
      otpId: "",
      delivered: false,
      provider: dispatch.provider,
      mode: "live",
      expiresInSeconds: 0,
      error: dispatch.error,
    };
  }

  let otpId = generateId("otp");
  if (useSupabaseBackend()) {
    const client = getSupabaseAdminClient()!;
    const { data, error } = await client
      .from("otp_codes")
      .insert({
        contact: normalizedContact,
        code_hash: codeHash,
        purpose,
        attempts: 0,
        max_attempts: 5,
        verified: false,
        expires_at: expiresAt,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    otpId = data.id;
  } else {
    const db = getDb();
    db.prepare(
      `INSERT INTO otp_codes (id, contact, code_hash, purpose, attempts, max_attempts, verified, expires_at)
       VALUES (?, ?, ?, ?, 0, 5, 0, ?)`
    ).run(otpId, normalizedContact, codeHash, purpose, expiresAt);
  }

  return {
    otpId,
    delivered: true,
    provider: dispatch.provider,
    mode: dispatch.provider === "dev_sandbox" ? "dev_sandbox" : "live",
    // Strictly undefined in production!
    devOtpPreview: isProductionRuntimeEnv() ? undefined : dispatch.devOtpPreview,
    expiresInSeconds: 300,
  };
}

/**
 * Hardened OTP Verification with constant-time hash comparison and 5-attempt lockout.
 */
export async function verifyOtpCode(contact: string, code: string): Promise<boolean> {
  const normalizedContact = contact.trim().toLowerCase();
  const nowIso = new Date().toISOString();

  if (useSupabaseBackend()) {
    const client = getSupabaseAdminClient()!;
    const { data: row } = await client
      .from("otp_codes")
      .select("id, code_hash, attempts, max_attempts")
      .eq("contact", normalizedContact)
      .eq("verified", false)
      .gt("expires_at", nowIso)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!row || row.attempts >= row.max_attempts) return false;
    const valid = verifyOtpCodeHash(normalizedContact, code, row.code_hash);
    if (!valid) {
      await client
        .from("otp_codes")
        .update({ attempts: row.attempts + 1 })
        .eq("id", row.id);
      return false;
    }
    await client.from("otp_codes").update({ verified: true }).eq("id", row.id);
    return true;
  }

  const db = getDb();
  const row = db
    .prepare(
      `SELECT id, code_hash, attempts, max_attempts FROM otp_codes
       WHERE contact = ? AND verified = 0 AND expires_at > ?
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(normalizedContact, nowIso) as
    | { id: string; code_hash: string; attempts: number; max_attempts: number }
    | undefined;

  if (!row || row.attempts >= row.max_attempts) return false;

  const valid = verifyOtpCodeHash(normalizedContact, code, row.code_hash);
  if (!valid) {
    db.prepare("UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?").run(row.id);
    return false;
  }

  db.prepare("UPDATE otp_codes SET verified = 1 WHERE id = ?").run(row.id);
  return true;
}
