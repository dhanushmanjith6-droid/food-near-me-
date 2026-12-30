import crypto from "node:crypto";
import { getRequiredEncryptionSecret, getRequiredSessionSecret } from "./env";

function getEncryptionKey(): Buffer {
  return crypto.createHash("sha256").update(getRequiredEncryptionSecret()).digest();
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, "hex");
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function hashOtpCode(contact: string, otpCode: string): string {
  const secret = getRequiredSessionSecret();
  return crypto
    .createHmac("sha256", secret)
    .update(`${contact.trim().toLowerCase()}:${otpCode.trim()}`)
    .digest("hex");
}

export function verifyOtpCodeHash(contact: string, otpCode: string, storedHash: string): boolean {
  const expected = hashOtpCode(contact, otpCode);
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(storedHash, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface SignedTokenPayload {
  userId: string;
  role: string;
  exp: number;
}

export function signSessionToken(userId: string, role: string, ttlSeconds = 60 * 60 * 24 * 7): string {
  const secret = getRequiredSessionSecret();
  const payload: SignedTokenPayload = {
    userId,
    role,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): SignedTokenPayload | null {
  if (!token || !token.includes(".")) return null;
  const [encoded, sig] = token.split(".");
  if (!encoded || !sig) return null;
  const secret = getRequiredSessionSecret();
  const expectedSig = crypto.createHmac("sha256", secret).update(encoded).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as SignedTokenPayload;
    if (!parsed.userId || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface EncryptedBlob {
  ciphertext: string;
  ivHex: string;
  authTagHex: string;
}

export function encryptSecret(plaintext: string): EncryptedBlob {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    ciphertext: encrypted.toString("base64"),
    ivHex: iv.toString("hex"),
    authTagHex: authTag.toString("hex"),
  };
}

export function decryptSecret(blob: EncryptedBlob): string {
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getEncryptionKey(),
    Buffer.from(blob.ivHex, "hex")
  );
  decipher.setAuthTag(Buffer.from(blob.authTagHex, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(blob.ciphertext, "base64")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function createHmacSha256(payload: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(payload).digest("hex");
}

export function verifyHmacSha256(payload: string, signature: string | null | undefined, secret: string): boolean {
  if (!signature || !secret) return false;
  const cleaned = signature.replace(/^sha256=/i, "").trim();
  const expected = createHmacSha256(payload, secret);
  const a = Buffer.from(cleaned, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function maskPhone(phone: string | null | undefined): string {
  if (!phone) return "+91 ******0000";
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 4) return "****";
  return `+91 ******${digits.slice(-4)}`;
}

export function maskSecretHint(secret: string): string {
  if (!secret || secret.length <= 6) return "******";
  return `${secret.slice(0, 3)}••••••${secret.slice(-3)}`;
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function checkRateLimit(
  key: string,
  limit = 60,
  windowMs = 60_000
): { allowed: boolean; remaining: number; resetAt: number } {
  const now = Date.now();
  const existing = rateBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    const next = { count: 1, resetAt: now + windowMs };
    rateBuckets.set(key, next);
    return { allowed: true, remaining: limit - 1, resetAt: next.resetAt };
  }
  if (existing.count >= limit) {
    return { allowed: false, remaining: 0, resetAt: existing.resetAt };
  }
  existing.count += 1;
  return { allowed: true, remaining: limit - existing.count, resetAt: existing.resetAt };
}

export function sanitizeText(input: string, maxLen = 1000): string {
  return input.replace(/[<>]/g, "").trim().slice(0, maxLen);
}
