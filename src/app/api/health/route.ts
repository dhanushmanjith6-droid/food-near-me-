import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { isSupabaseAdminConfigured } from "@/lib/supabase";
import { isRazorpayLiveConfigured } from "@/lib/payments";
import { listDeliveryProviders } from "@/lib/delivery/engine";
import {
  getDatabaseDriverMode,
  isDemoSeedingAllowed,
  isOtpPreviewAllowed,
  isProductionRuntimeEnv,
} from "@/lib/env";

export async function GET() {
  const dbMode = getDatabaseDriverMode();
  let counts: Record<string, unknown> = {};
  if (!isSupabaseAdminConfigured()) {
    const db = getDb();
    counts = (db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM users) as users,
           (SELECT COUNT(*) FROM chef_profiles WHERE verification_status = 'verified') as verifiedChefs,
           (SELECT COUNT(*) FROM food_items WHERE is_approved = 1) as dishes,
           (SELECT COUNT(*) FROM delivery_providers WHERE is_enabled = 1) as enabledProviders,
           (SELECT COUNT(*) FROM checkout_sessions WHERE status = 'awaiting_payment') as pendingCheckouts`
      )
      .get() as Record<string, unknown>) || {};
  }

  const smsConfigured = Boolean(
    (process.env.MSG91_AUTH_KEY && process.env.MSG91_TEMPLATE_ID) ||
      (process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER) ||
      process.env.RESEND_API_KEY
  );

  return NextResponse.json({
    status: "ok",
    app: "FoodNearMe",
    tagline: "Homemade Food, Just Around You.",
    runtime: {
      environment: isProductionRuntimeEnv() ? "production" : "development",
      databaseMode: dbMode,
      paymentMode: isRazorpayLiveConfigured() ? "razorpay_live" : "razorpay_test_mode",
      aiMode: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY ? "gemini_live" : "local_ai_engine",
      smsMode: smsConfigured ? "live_sms" : isProductionRuntimeEnv() ? "unconfigured_blocked" : "dev_sandbox",
      demoAccountsEnabled: isDemoSeedingAllowed(),
      otpPreviewAllowed: isOtpPreviewAllowed(),
    },
    enabledDeliveryProviders: listDeliveryProviders(false).map((p) => p.code),
    counts,
    timestamp: new Date().toISOString(),
  });
}
