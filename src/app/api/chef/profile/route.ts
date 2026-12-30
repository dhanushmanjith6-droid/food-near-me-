import { NextResponse } from "next/server";
import { AuthError, requireRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { sanitizeText } from "@/lib/security";
import { getLocalityCoordinates } from "@/lib/delivery/geo";

export async function PATCH(request: Request) {
  try {
    const user = await requireRole(["chef"]);
    const body = (await request.json()) as {
      kitchenName?: string;
      kitchenNameTe?: string;
      bio?: string;
      locality?: string;
      pincode?: string;
      fssaiLicenseNumber?: string;
      identityDocType?: string;
      identityDocNumberMasked?: string;
      kitchenPhotoUrls?: string[];
      isAcceptingOrders?: boolean;
      avgPrepTimeMins?: number;
      dailyOrderLimit?: number;
      subscriptionPausePolicy?: string;
    };

    const db = getDb();
    const coords = body.locality ? getLocalityCoordinates(body.locality) : null;

    db.prepare(`
      UPDATE chef_profiles
      SET kitchen_name = COALESCE(?, kitchen_name),
          kitchen_name_te = COALESCE(?, kitchen_name_te),
          bio = COALESCE(?, bio),
          locality = COALESCE(?, locality),
          pincode = COALESCE(?, pincode),
          latitude = COALESCE(?, latitude),
          longitude = COALESCE(?, longitude),
          fssai_license_number = COALESCE(?, fssai_license_number),
          identity_doc_type = COALESCE(?, identity_doc_type),
          identity_doc_number_masked = COALESCE(?, identity_doc_number_masked),
          kitchen_photo_urls = COALESCE(?, kitchen_photo_urls),
          is_accepting_orders = COALESCE(?, is_accepting_orders),
          avg_prep_time_mins = COALESCE(?, avg_prep_time_mins),
          daily_order_limit = COALESCE(?, daily_order_limit),
          subscription_pause_policy = COALESCE(?, subscription_pause_policy),
          updated_at = datetime('now')
      WHERE user_id = ?
    `).run(
      body.kitchenName ? sanitizeText(body.kitchenName, 120) : null,
      body.kitchenNameTe ? sanitizeText(body.kitchenNameTe, 120) : null,
      body.bio ? sanitizeText(body.bio, 500) : null,
      body.locality ? sanitizeText(body.locality, 100) : null,
      body.pincode ? sanitizeText(body.pincode, 10) : null,
      coords?.latitude ?? null,
      coords?.longitude ?? null,
      body.fssaiLicenseNumber ? sanitizeText(body.fssaiLicenseNumber, 30) : null,
      body.identityDocType ?? null,
      body.identityDocNumberMasked ? sanitizeText(body.identityDocNumberMasked, 30) : null,
      body.kitchenPhotoUrls ? JSON.stringify(body.kitchenPhotoUrls) : null,
      typeof body.isAcceptingOrders === "boolean" ? (body.isAcceptingOrders ? 1 : 0) : null,
      body.avgPrepTimeMins ?? null,
      body.dailyOrderLimit ?? null,
      body.subscriptionPausePolicy ? sanitizeText(body.subscriptionPausePolicy, 300) : null,
      user.id
    );

    const updated = db.prepare("SELECT * FROM chef_profiles WHERE user_id = ?").get(user.id);
    return NextResponse.json({ profile: updated });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
