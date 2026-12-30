import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { isSupabaseAdminConfigured } from "@/lib/supabase";
import { isRazorpayLiveConfigured } from "@/lib/payments";
import { listDeliveryProviders } from "@/lib/delivery/engine";

export async function GET() {
  const db = getDb();
  const counts = db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM users) as users,
         (SELECT COUNT(*) FROM chef_profiles WHERE verification_status = 'verified') as verifiedChefs,
         (SELECT COUNT(*) FROM food_items WHERE is_approved = 1) as dishes,
         (SELECT COUNT(*) FROM delivery_providers WHERE is_enabled = 1) as enabledProviders`
    )
    .get();

  return NextResponse.json({
    status: "ok",
    app: "FoodNearMe",
    tagline: "Homemade Food, Just Around You.",
    runtime: {
      databaseMode: isSupabaseAdminConfigured() ? "supabase_postgres" : "local_sqlite_mirror",
      paymentMode: isRazorpayLiveConfigured() ? "razorpay_live" : "razorpay_test_mode",
      aiMode: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY ? "gemini_live" : "local_ai_engine",
      smsMode: process.env.MSG91_AUTH_KEY && process.env.SMS_PROVIDER !== "test_mode" ? "live" : "test_mode",
    },
    enabledDeliveryProviders: listDeliveryProviders(false).map((p) => p.code),
    counts,
    timestamp: new Date().toISOString(),
  });
}
