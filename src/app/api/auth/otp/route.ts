import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { issueOtpCode, verifyOtpCode, setSessionCookie } from "@/lib/auth";
import { checkRateLimit } from "@/lib/security";
import { supaGetUserForLogin, useSupabaseBackend } from "@/lib/supabase-store";
import { getSupabaseAdminClient } from "@/lib/supabase";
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
      const issued = await issueOtpCode(parsed.data.contact);
      if (!issued.delivered) {
        return NextResponse.json(
          {
            sent: false,
            error: issued.error || "SMS/Email OTP provider unavailable.",
          },
          { status: 503 }
        );
      }

      return NextResponse.json({
        sent: true,
        mode: issued.mode,
        provider: issued.provider,
        // Strictly omitted in production!
        ...(issued.devOtpPreview ? { devOtpPreview: issued.devOtpPreview } : {}),
        expiresInSeconds: issued.expiresInSeconds,
        message:
          issued.mode === "dev_sandbox"
            ? "Development sandbox OTP generated. Production automatically disables previews and sends via MSG91/Twilio/Resend."
            : `Verification OTP sent securely via ${issued.provider}.`,
      });
    }

    const ok = await verifyOtpCode(parsed.data.contact, parsed.data.code);
    if (!ok) {
      return NextResponse.json(
        { error: "Invalid, expired, or locked 6-digit OTP. Request a fresh code." },
        { status: 400 }
      );
    }

    const contact = parsed.data.contact.trim();
    let user:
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
      | null
      | undefined;

    if (useSupabaseBackend()) {
      user = await supaGetUserForLogin(contact);
    } else {
      const db = getDb();
      user = db
        .prepare(
          `SELECT u.*, cp.id as chef_id, dp.id as delivery_partner_id
           FROM users u
           LEFT JOIN chef_profiles cp ON cp.user_id = u.id
           LEFT JOIN delivery_partners dp ON dp.user_id = u.id
           WHERE LOWER(u.email) = LOWER(?) OR u.phone = ?`
        )
        .get(contact, contact) as typeof user;
    }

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

    if (useSupabaseBackend()) {
      await getSupabaseAdminClient()!
        .from("users")
        .update({ phone_verified: true })
        .eq("id", user.id);
    } else {
      getDb().prepare("UPDATE users SET phone_verified = 1 WHERE id = ?").run(user.id);
    }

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
