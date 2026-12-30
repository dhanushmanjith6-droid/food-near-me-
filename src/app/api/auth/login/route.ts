import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { verifyPassword, checkRateLimit } from "@/lib/security";
import { setSessionCookie } from "@/lib/auth";
import { supaGetUserForLogin, useSupabaseBackend } from "@/lib/supabase-store";
import type { UserRole } from "@/lib/types";

const loginSchema = z.object({
  identifier: z.string().min(3),
  password: z.string().min(4),
});

export async function POST(request: Request) {
  try {
    const ip = request.headers.get("x-forwarded-for") || "local";
    const rl = checkRateLimit(`login:${ip}`, 30, 60_000);
    if (!rl.allowed) {
      return NextResponse.json({ error: "Too many login attempts. Please wait a minute." }, { status: 429 });
    }

    const body = await request.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Enter a valid email/phone and password." }, { status: 400 });
    }

    const identifier = parsed.data.identifier.trim();
    let user:
      | {
          id: string;
          email: string | null;
          phone: string | null;
          password_hash: string;
          full_name: string;
          role: UserRole;
          status: string;
          preferred_language: "en" | "te";
          phone_verified: number | boolean;
          email_verified: number | boolean;
          chef_id: string | null;
          delivery_partner_id: string | null;
        }
      | null
      | undefined;

    if (useSupabaseBackend()) {
      user = await supaGetUserForLogin(identifier);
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
        .get(identifier, identifier) as typeof user;
    }

    if (!user || !verifyPassword(parsed.data.password, user.password_hash)) {
      return NextResponse.json({ error: "Invalid email/phone or password." }, { status: 401 });
    }

    if (user.status === "suspended") {
      return NextResponse.json(
        { error: "This account has been suspended by an administrator. Contact FoodNearMe Support." },
        { status: 403 }
      );
    }

    await setSessionCookie(user.id, user.role);

    return NextResponse.json({
      user: {
        id: user.id,
        email: user.email,
        phone: user.phone,
        fullName: user.full_name,
        role: user.role,
        status: user.status,
        preferredLanguage: user.preferred_language,
        phoneVerified: Boolean(user.phone_verified),
        emailVerified: Boolean(user.email_verified),
        chefId: user.chef_id,
        deliveryPartnerId: user.delivery_partner_id,
      },
    });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message || "Sign in failed." }, { status: 500 });
  }
}
