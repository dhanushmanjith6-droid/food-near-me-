import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { issueOtpCode, verifyOtpCode, setSessionCookie } from "@/lib/auth";
import { checkRateLimit } from "@/lib/security";
import type { UserRole } from "@/lib/types";

const otpSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("send"),
    contact: z.string().min(5).max(120),
  }),
  z.object({
    action: z.literal("verify"),
    contact: z.string().min(5).max(120),
    code: z.string().length(6),
  }),
]);

export async function POST(request: Request) {
  try {
    const ip = request.headers.get("x-forwarded-for") || "local";
    const rl = checkRateLimit(`otp:${ip}`, 15, 60_000);
    if (!rl.allowed) {
      return NextResponse.json({ error: "OTP rate limit reached. Try again shortly." }, { status: 429 });
    }

    const body = await request.json();
    const parsed = otpSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid OTP request." }, { status: 400 });
    }

    if (parsed.data.action === "send") {
      const issued = issueOtpCode(parsed.data.contact);
      return NextResponse.json({
        sent: true,
        mode: issued.mode,
        testOtpPreview: issued.testOtpPreview,
        expiresInSeconds: issued.expiresInSeconds,
        message:
          issued.mode === "test_mode"
            ? `Test Mode OTP generated (${issued.testOtpPreview}). Configure MSG91_AUTH_KEY in .env.local for live SMS delivery.`
            : "Verification OTP sent to your phone/email.",
      });
    }

    const ok = verifyOtpCode(parsed.data.contact, parsed.data.code);
    if (!ok) {
      return NextResponse.json({ error: "Invalid or expired 6-digit OTP." }, { status: 400 });
    }

    const db = getDb();
    const contact = parsed.data.contact.trim();
    const user = db
      .prepare(
        `SELECT u.*, cp.id as chef_id, dp.id as delivery_partner_id
         FROM users u
         LEFT JOIN chef_profiles cp ON cp.user_id = u.id
         LEFT JOIN delivery_partners dp ON dp.user_id = u.id
         WHERE LOWER(u.email) = LOWER(?) OR u.phone = ?`
      )
      .get(contact, contact) as
      | {
          id: string;
          email: string | null;
          phone: string | null;
          full_name: string;
          role: UserRole;
          status: string;
          preferred_language: "en" | "te";
          chef_id: string | null;
          delivery_partner_id: string | null;
        }
      | undefined;

    if (!user) {
      return NextResponse.json({
        verified: true,
        signedIn: false,
        message: "OTP verified! Please complete account registration.",
      });
    }

    if (user.status === "suspended") {
      return NextResponse.json({ error: "Account is suspended." }, { status: 403 });
    }

    db.prepare("UPDATE users SET phone_verified = 1 WHERE id = ?").run(user.id);
    await setSessionCookie(user.id, user.role);

    return NextResponse.json({
      verified: true,
      signedIn: true,
      user: {
        id: user.id,
        email: user.email,
        phone: user.phone,
        fullName: user.full_name,
        role: user.role,
        status: user.status,
        preferredLanguage: user.preferred_language,
        phoneVerified: true,
        chefId: user.chef_id,
        deliveryPartnerId: user.delivery_partner_id,
      },
    });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
