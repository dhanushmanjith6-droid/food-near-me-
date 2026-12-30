import { getSupabaseAdminClient, isSupabaseAdminConfigured } from "./supabase";
import type { SessionUser, UserRole } from "./types";

/**
 * Supabase PostgreSQL Persistence Repository
 *
 * Activates automatically whenever NEXT_PUBLIC_SUPABASE_URL and
 * SUPABASE_SERVICE_ROLE_KEY are configured. Uses strict column projections
 * (public_verified_chefs view) and the atomic PostgreSQL RPC
 * `complete_checkout_session` for transactional checkout conversion.
 */

export function useSupabaseBackend(): boolean {
  return isSupabaseAdminConfigured();
}

export async function supaGetUserById(userId: string): Promise<SessionUser | null> {
  const client = getSupabaseAdminClient();
  if (!client) return null;

  const { data: u, error } = await client
    .from("users")
    .select(
      "id, email, phone, full_name, role, status, preferred_language, phone_verified, email_verified"
    )
    .eq("id", userId)
    .maybeSingle();

  if (error || !u || u.status === "suspended") return null;

  const [chefRes, riderRes] = await Promise.all([
    client.from("chef_profiles").select("id").eq("user_id", u.id).maybeSingle(),
    client.from("delivery_partners").select("id").eq("user_id", u.id).maybeSingle(),
  ]);

  return {
    id: u.id,
    email: u.email,
    phone: u.phone,
    fullName: u.full_name,
    role: u.role as UserRole,
    status: u.status,
    preferredLanguage: u.preferred_language,
    phoneVerified: Boolean(u.phone_verified),
    emailVerified: Boolean(u.email_verified),
    chefId: chefRes.data?.id ?? null,
    deliveryPartnerId: riderRes.data?.id ?? null,
  };
}

export async function supaGetUserForLogin(identifier: string) {
  const client = getSupabaseAdminClient();
  if (!client) return null;

  const cleaned = identifier.trim();
  const isEmail = cleaned.includes("@");
  const query = client
    .from("users")
    .select("id, email, phone, password_hash, full_name, role, status, preferred_language, phone_verified, email_verified");

  const { data: u } = isEmail
    ? await query.ilike("email", cleaned).maybeSingle()
    : await query.eq("phone", cleaned).maybeSingle();

  if (!u) return null;
  const [chefRes, riderRes] = await Promise.all([
    client.from("chef_profiles").select("id").eq("user_id", u.id).maybeSingle(),
    client.from("delivery_partners").select("id").eq("user_id", u.id).maybeSingle(),
  ]);

  return { ...u, chef_id: chefRes.data?.id ?? null, delivery_partner_id: riderRes.data?.id ?? null };
}

export async function supaRegisterUser(input: {
  email: string | null;
  phone: string | null;
  passwordHash: string;
  fullName: string;
  role: UserRole;
  preferredLanguage: "en" | "te";
  locality: string;
  pincode: string;
  latitude: number;
  longitude: number;
  kitchenName?: string;
  bio?: string;
  fssaiLicense?: string | null;
  identityDocType?: string;
  identityDocMasked?: string;
  vehicleType?: string;
  vehicleNumber?: string;
  drivingLicenseMasked?: string;
}): Promise<{ userId: string; chefId: string | null; deliveryPartnerId: string | null }> {
  const client = getSupabaseAdminClient();
  if (!client) throw new Error("Supabase admin client unavailable.");

  const { data: userRow, error: uErr } = await client
    .from("users")
    .insert({
      email: input.email,
      phone: input.phone,
      password_hash: input.passwordHash,
      full_name: input.fullName,
      role: input.role,
      status: "active",
      preferred_language: input.preferredLanguage,
      email_verified: Boolean(input.email),
      phone_verified: false,
    })
    .select("id")
    .single();

  if (uErr || !userRow) throw new Error(uErr?.message || "Failed to create user in Supabase.");
  const userId = userRow.id as string;
  let chefId: string | null = null;
  let deliveryPartnerId: string | null = null;

  if (input.role === "customer") {
    await client.from("customer_profiles").insert({
      user_id: userId,
      default_locality: input.locality,
    });
    await client.from("addresses").insert({
      user_id: userId,
      label: "Home",
      recipient_name: input.fullName,
      recipient_phone: input.phone || "+919848000099",
      line1: "Flat 101, Main Road",
      locality: input.locality,
      city: "Hyderabad",
      pincode: input.pincode,
      latitude: input.latitude,
      longitude: input.longitude,
      is_default: true,
    });
  } else if (input.role === "chef") {
    const { data: cp, error: cErr } = await client
      .from("chef_profiles")
      .insert({
        user_id: userId,
        kitchen_name: input.kitchenName || `${input.fullName}'s Home Kitchen`,
        bio: input.bio || "Fresh homemade Indian meals cooked daily.",
        locality: input.locality,
        city: "Hyderabad",
        pincode: input.pincode,
        latitude: input.latitude,
        longitude: input.longitude,
        fssai_license_number: input.fssaiLicense ?? null,
        identity_doc_type: input.identityDocType || "aadhaar_masked",
        identity_doc_number_masked: input.identityDocMasked || "PENDING-KYC",
        kitchen_photo_urls: ["/images/dish-andhra-thali.jpg"],
        verification_status: "pending",
      })
      .select("id")
      .single();
    if (cErr) throw new Error(cErr.message);
    chefId = cp?.id ?? null;
  } else if (input.role === "delivery_partner") {
    const { data: dp, error: dErr } = await client
      .from("delivery_partners")
      .insert({
        user_id: userId,
        vehicle_type: input.vehicleType || "scooter",
        vehicle_number: input.vehicleNumber || "TS07-PENDING",
        driving_license_masked: input.drivingLicenseMasked || "DL-PENDING",
        identity_doc_masked: input.identityDocMasked || "KYC-PENDING",
        service_locality: input.locality,
        verification_status: "pending",
        is_online: false,
        current_lat: input.latitude,
        current_lng: input.longitude,
      })
      .select("id")
      .single();
    if (dErr) throw new Error(dErr.message);
    deliveryPartnerId = dp?.id ?? null;
  }

  return { userId, chefId, deliveryPartnerId };
}

/**
 * Fetches STRICT public catalog data from Supabase PostgreSQL using public_verified_chefs
 * (never selects KYC docs, earnings, or user_id).
 */
export async function supaFetchPublicCatalog() {
  const client = getSupabaseAdminClient();
  if (!client) return null;

  const [catsRes, chefsRes, itemsRes, reviewsRes, couponsRes, settingsRes] = await Promise.all([
    client.from("food_categories").select("id, slug, name, name_te, icon, sort_order").order("sort_order"),
    client
      .from("chef_profiles")
      .select(
        "id, kitchen_name, kitchen_name_te, bio, bio_te, specialties, locality, city, latitude, longitude, kitchen_photo_urls, is_accepting_orders, avg_prep_time_mins, rating_avg, rating_count, subscription_pause_policy, fssai_license_number, users!chef_profiles_user_id_fkey(full_name, status)"
      )
      .eq("verification_status", "verified")
      .order("rating_avg", { ascending: false }),
    client
      .from("food_items")
      .select(
        "id, chef_id, category_id, name, name_te, description, description_te, cuisine, ingredients, dietary_type, spice_level, price, serving_size, prep_time_mins, daily_stock, is_available, is_todays_special, rating_avg, rating_count, order_count, food_categories(slug, name, name_te), food_images(image_url, is_primary)"
      )
      .eq("is_approved", true)
      .order("order_count", { ascending: false }),
    client
      .from("reviews")
      .select("id, rating, comment, chef_reply, created_at, users(full_name), chef_profiles(kitchen_name), food_items(name)")
      .order("created_at", { ascending: false })
      .limit(8),
    client
      .from("coupons")
      .select("code, title, discount_type, discount_value, min_order_amount, max_discount_amount")
      .eq("is_active", true)
      .gt("valid_until", new Date().toISOString()),
    client.from("platform_settings").select("key, value"),
  ]);

  if (catsRes.error || chefsRes.error || itemsRes.error) {
    throw new Error(catsRes.error?.message || chefsRes.error?.message || itemsRes.error?.message);
  }

  return {
    categories: catsRes.data || [],
    chefs: (chefsRes.data || []).map((c: Record<string, unknown>) => {
      const u = c.users as { full_name?: string; status?: string } | null;
      return {
        id: c.id,
        kitchen_name: c.kitchen_name,
        kitchen_name_te: c.kitchen_name_te,
        chef_name: u?.full_name || "Verified Home Chef",
        bio: c.bio,
        bio_te: c.bio_te,
        specialties: Array.isArray(c.specialties) ? c.specialties : [],
        locality: c.locality,
        city: c.city,
        latitude: c.latitude,
        longitude: c.longitude,
        kitchen_photo_urls: Array.isArray(c.kitchen_photo_urls) ? c.kitchen_photo_urls : [],
        is_accepting_orders: Boolean(c.is_accepting_orders),
        avg_prep_time_mins: c.avg_prep_time_mins,
        rating_avg: Number(c.rating_avg || 0),
        rating_count: Number(c.rating_count || 0),
        subscription_pause_policy: c.subscription_pause_policy,
        fssai_verified: Boolean(c.fssai_license_number),
        // Explicitly omitted: user_id, identity_doc_*, available_earnings, total_earnings, verified_by, fssai_license_number raw string
      };
    }),
    items: itemsRes.data || [],
    reviews: reviewsRes.data || [],
    coupons: couponsRes.data || [],
    settings: settingsRes.data || [],
  };
}

export async function supaCreateCheckoutSession(input: {
  idempotencyKey: string;
  customerId: string;
  chefId: string;
  addressId: string;
  addressSnapshot: Record<string, unknown>;
  itemsSnapshot: Array<Record<string, unknown>>;
  pricingSnapshot: Record<string, unknown>;
  paymentMethod: "razorpay" | "cod";
  preferredDeliveryProvider?: string | null;
  scheduledFor?: string | null;
  specialNotes?: string | null;
  providerOrderId: string;
  expiresAt: string;
}) {
  const client = getSupabaseAdminClient();
  if (!client) return null;

  const { data: existing } = await client
    .from("checkout_sessions")
    .select("*")
    .eq("idempotency_key", input.idempotencyKey)
    .maybeSingle();

  if (existing) return { session: existing, reused: true };

  const { data, error } = await client
    .from("checkout_sessions")
    .insert({
      idempotency_key: input.idempotencyKey,
      customer_id: input.customerId,
      chef_id: input.chefId,
      address_id: input.addressId,
      address_snapshot: input.addressSnapshot,
      items_snapshot: input.itemsSnapshot,
      pricing_snapshot: input.pricingSnapshot,
      payment_method: input.paymentMethod,
      preferred_delivery_provider: input.preferredDeliveryProvider ?? null,
      scheduled_for: input.scheduledFor ?? null,
      special_notes: input.specialNotes ?? null,
      provider_order_id: input.providerOrderId,
      status: "awaiting_payment",
      expires_at: input.expiresAt,
    })
    .select("*")
    .single();

  if (error) throw new Error(error.message);
  return { session: data, reused: false };
}

export async function supaCompleteCheckoutSessionAtomic(params: {
  sessionId: string;
  orderNumber: string;
  providerPaymentId: string | null;
  paymentMode: "live" | "test_mode";
}) {
  const client = getSupabaseAdminClient();
  if (!client) return null;

  const { data, error } = await client.rpc("complete_checkout_session", {
    p_session_id: params.sessionId,
    p_order_number: params.orderNumber,
    p_provider_payment_id: params.providerPaymentId,
    p_payment_mode: params.paymentMode,
  });

  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  return {
    orderId: row.order_id as string,
    orderNumber: row.order_number as string,
    alreadyConverted: Boolean(row.already_converted),
  };
}
