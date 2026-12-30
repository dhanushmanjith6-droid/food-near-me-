import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getDb, generateId } from "./db";
import { signSessionToken, verifySessionToken } from "./security";
import type { SessionUser, UserRole } from "./types";

export const SESSION_COOKIE_NAME = "fnm_session";

export async function getCurrentUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return getUserFromToken(token);
}

export function getUserFromToken(token: string | undefined | null): SessionUser | null {
  const payload = verifySessionToken(token);
  if (!payload) return null;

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
    secure: process.env.NODE_ENV === "production",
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

// OTP Generation & Verification (Test Mode unless MSG91/Twilio is configured)
export function issueOtpCode(contact: string, purpose = "login"): {
  otpId: string;
  mode: "test_mode" | "live";
  testOtpPreview?: string;
  expiresInSeconds: number;
} {
  const db = getDb();
  const code = String(crypto.randomInt(100000, 999999));
  const id = generateId("otp");
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

  db.prepare(
    "INSERT INTO otp_codes (id, contact, code, purpose, expires_at) VALUES (?, ?, ?, ?, ?)"
  ).run(id, contact.trim().toLowerCase(), code, purpose, expiresAt);

  const isLiveSms = Boolean(process.env.MSG91_AUTH_KEY && process.env.SMS_PROVIDER !== "test_mode");
  return {
    otpId: id,
    mode: isLiveSms ? "live" : "test_mode",
    testOtpPreview: isLiveSms ? undefined : code,
    expiresInSeconds: 300,
  };
}

export function verifyOtpCode(contact: string, code: string): boolean {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT id FROM otp_codes
       WHERE contact = ? AND code = ? AND verified = 0 AND expires_at > ?
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(contact.trim().toLowerCase(), code.trim(), new Date().toISOString()) as
    | { id: string }
    | undefined;

  if (!row) return false;
  db.prepare("UPDATE otp_codes SET verified = 1 WHERE id = ?").run(row.id);
  return true;
}
