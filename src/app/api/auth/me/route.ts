import { NextResponse } from "next/server";
import { getCurrentUser, clearSessionCookie } from "@/lib/auth";
import { getDb } from "@/lib/db";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ user: null });
  }

  const db = getDb();
  const customerProfile = db
    .prepare("SELECT * FROM customer_profiles WHERE user_id = ?")
    .get(user.id);
  const notifications = db
    .prepare("SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 15")
    .all(user.id);

  return NextResponse.json({ user, customerProfile, notifications });
}

export async function PATCH(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await request.json()) as {
    preferredLanguage?: "en" | "te";
    dietaryPreference?: string;
    spicePreference?: string;
    defaultLocality?: string;
  };
  const db = getDb();

  if (body.preferredLanguage === "en" || body.preferredLanguage === "te") {
    db.prepare("UPDATE users SET preferred_language = ?, updated_at = datetime('now') WHERE id = ?").run(
      body.preferredLanguage,
      user.id
    );
  }
  if (body.dietaryPreference || body.spicePreference || body.defaultLocality) {
    db.prepare(`
      INSERT INTO customer_profiles (user_id, dietary_preference, spice_preference, default_locality)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        dietary_preference = COALESCE(excluded.dietary_preference, customer_profiles.dietary_preference),
        spice_preference = COALESCE(excluded.spice_preference, customer_profiles.spice_preference),
        default_locality = COALESCE(excluded.default_locality, customer_profiles.default_locality),
        updated_at = datetime('now')
    `).run(
      user.id,
      body.dietaryPreference ?? "all",
      body.spicePreference ?? "medium",
      body.defaultLocality ?? "Madhapur, Hyderabad"
    );
  }

  const updated = await getCurrentUser();
  return NextResponse.json({ user: updated });
}

export async function DELETE() {
  await clearSessionCookie();
  return NextResponse.json({ signedOut: true });
}
