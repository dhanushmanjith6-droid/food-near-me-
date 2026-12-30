import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { hashPassword } from "./security";
import { assertDatabaseConfiguredForProduction, isDemoSeedingAllowed } from "./env";

const globalForDb = globalThis as unknown as {
  __foodnearmeDb?: DatabaseSync;
  __foodnearmeDbPath?: string;
};

export function generateId(prefix = ""): string {
  const uuid = crypto.randomUUID();
  return prefix ? `${prefix}_${uuid}` : uuid;
}

export function getDb(customPath?: string): DatabaseSync {
  if (!customPath && process.env.FOODNEARME_DB_PATH !== ":memory:") {
    assertDatabaseConfiguredForProduction();
  }
  const targetPath =
    customPath ||
    process.env.FOODNEARME_DB_PATH ||
    path.join(process.cwd(), "data", "foodnearme.db");

  if (globalForDb.__foodnearmeDb && globalForDb.__foodnearmeDbPath === targetPath) {
    return globalForDb.__foodnearmeDb;
  }

  if (targetPath !== ":memory:") {
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  }

  const db = new DatabaseSync(targetPath);
  db.exec("PRAGMA foreign_keys = ON;");
  if (targetPath !== ":memory:") {
    db.exec("PRAGMA journal_mode = WAL;");
  }

  initializeSchema(db);
  seedDatabaseIfEmpty(db);

  globalForDb.__foodnearmeDb = db;
  globalForDb.__foodnearmeDbPath = targetPath;
  return db;
}

export function resetDbConnection(): void {
  if (globalForDb.__foodnearmeDb) {
    try {
      globalForDb.__foodnearmeDb.close();
    } catch {
      // ignore close errors
    }
    globalForDb.__foodnearmeDb = undefined;
    globalForDb.__foodnearmeDbPath = undefined;
  }
}

function initializeSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE,
      phone TEXT UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('customer', 'chef', 'delivery_partner', 'admin')),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'pending')),
      preferred_language TEXT NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'te')),
      phone_verified INTEGER NOT NULL DEFAULT 0,
      email_verified INTEGER NOT NULL DEFAULT 0,
      avatar_url TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS otp_codes (
      id TEXT PRIMARY KEY,
      contact TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      purpose TEXT NOT NULL DEFAULT 'login',
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 5,
      verified INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS checkout_sessions (
      id TEXT PRIMARY KEY,
      idempotency_key TEXT UNIQUE NOT NULL,
      customer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      chef_id TEXT NOT NULL REFERENCES chef_profiles(id),
      address_id TEXT REFERENCES addresses(id),
      address_snapshot TEXT NOT NULL,
      items_snapshot TEXT NOT NULL,
      pricing_snapshot TEXT NOT NULL,
      payment_method TEXT NOT NULL CHECK (payment_method IN ('razorpay', 'cod')),
      preferred_delivery_provider TEXT,
      scheduled_for TEXT,
      special_notes TEXT,
      provider_order_id TEXT UNIQUE,
      status TEXT NOT NULL DEFAULT 'awaiting_payment' CHECK (
        status IN ('awaiting_payment', 'completed', 'expired', 'failed', 'cancelled')
      ),
      converted_order_id TEXT UNIQUE REFERENCES orders(id),
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payment_reconciliation_logs (
      id TEXT PRIMARY KEY,
      checkout_session_id TEXT REFERENCES checkout_sessions(id) ON DELETE SET NULL,
      order_id TEXT REFERENCES orders(id) ON DELETE SET NULL,
      provider_order_id TEXT NOT NULL,
      provider_payment_id TEXT,
      action TEXT NOT NULL,
      outcome TEXT NOT NULL CHECK (outcome IN ('reconciled_created', 'already_converted', 'still_pending', 'failed')),
      details TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS customer_profiles (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      dietary_preference TEXT NOT NULL DEFAULT 'all',
      spice_preference TEXT NOT NULL DEFAULT 'medium',
      favourite_cuisines TEXT NOT NULL DEFAULT '["Andhra","Hyderabadi","South Indian"]',
      allergens TEXT NOT NULL DEFAULT '[]',
      loyalty_points INTEGER NOT NULL DEFAULT 0,
      default_locality TEXT NOT NULL DEFAULT 'Madhapur, Hyderabad',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS chef_profiles (
      id TEXT PRIMARY KEY,
      user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kitchen_name TEXT NOT NULL,
      kitchen_name_te TEXT,
      bio TEXT NOT NULL,
      bio_te TEXT,
      specialties TEXT NOT NULL DEFAULT '[]',
      locality TEXT NOT NULL,
      city TEXT NOT NULL DEFAULT 'Hyderabad',
      pincode TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      fssai_license_number TEXT,
      identity_doc_type TEXT,
      identity_doc_number_masked TEXT,
      kitchen_photo_urls TEXT NOT NULL DEFAULT '[]',
      verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'verified', 'rejected')),
      verification_notes TEXT,
      verified_by TEXT REFERENCES users(id),
      verified_at TEXT,
      is_accepting_orders INTEGER NOT NULL DEFAULT 1,
      avg_prep_time_mins INTEGER NOT NULL DEFAULT 30,
      daily_order_limit INTEGER NOT NULL DEFAULT 40,
      rating_avg REAL NOT NULL DEFAULT 0,
      rating_count INTEGER NOT NULL DEFAULT 0,
      subscription_pause_policy TEXT NOT NULL DEFAULT 'Pause up to 5 days per month with 12 hours prior notice.',
      available_earnings REAL NOT NULL DEFAULT 0,
      total_earnings REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS delivery_partners (
      id TEXT PRIMARY KEY,
      user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      vehicle_type TEXT NOT NULL CHECK (vehicle_type IN ('bike', 'scooter', 'bicycle', 'ev_scooter')),
      vehicle_number TEXT NOT NULL,
      driving_license_masked TEXT NOT NULL,
      identity_doc_masked TEXT NOT NULL,
      service_locality TEXT NOT NULL DEFAULT 'Madhapur, Hyderabad',
      verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'verified', 'rejected')),
      verified_by TEXT REFERENCES users(id),
      verified_at TEXT,
      is_online INTEGER NOT NULL DEFAULT 0,
      current_lat REAL,
      current_lng REAL,
      rating_avg REAL NOT NULL DEFAULT 4.8,
      completed_deliveries INTEGER NOT NULL DEFAULT 0,
      available_earnings REAL NOT NULL DEFAULT 0,
      total_earnings REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS food_categories (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      name_te TEXT NOT NULL,
      icon TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS food_items (
      id TEXT PRIMARY KEY,
      chef_id TEXT NOT NULL REFERENCES chef_profiles(id) ON DELETE CASCADE,
      category_id TEXT NOT NULL REFERENCES food_categories(id),
      name TEXT NOT NULL,
      name_te TEXT,
      description TEXT NOT NULL,
      description_te TEXT,
      cuisine TEXT NOT NULL,
      ingredients TEXT NOT NULL DEFAULT '[]',
      dietary_type TEXT NOT NULL CHECK (dietary_type IN ('veg', 'non_veg', 'eggetarian', 'jain')),
      spice_level TEXT NOT NULL DEFAULT 'medium' CHECK (spice_level IN ('mild', 'medium', 'spicy')),
      price REAL NOT NULL CHECK (price > 0),
      serving_size TEXT NOT NULL DEFAULT '1 person (450g)',
      prep_time_mins INTEGER NOT NULL DEFAULT 25,
      daily_stock INTEGER NOT NULL DEFAULT 20,
      is_available INTEGER NOT NULL DEFAULT 1,
      is_todays_special INTEGER NOT NULL DEFAULT 0,
      is_approved INTEGER NOT NULL DEFAULT 1,
      rating_avg REAL NOT NULL DEFAULT 0,
      rating_count INTEGER NOT NULL DEFAULT 0,
      order_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS food_images (
      id TEXT PRIMARY KEY,
      food_item_id TEXT NOT NULL REFERENCES food_items(id) ON DELETE CASCADE,
      image_url TEXT NOT NULL,
      alt_text TEXT NOT NULL,
      is_primary INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS addresses (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      label TEXT NOT NULL CHECK (label IN ('Home', 'Work', 'Other')),
      recipient_name TEXT NOT NULL,
      recipient_phone TEXT NOT NULL,
      line1 TEXT NOT NULL,
      landmark TEXT,
      locality TEXT NOT NULL,
      city TEXT NOT NULL DEFAULT 'Hyderabad',
      pincode TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS carts (
      id TEXT PRIMARY KEY,
      user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      chef_id TEXT REFERENCES chef_profiles(id),
      coupon_code TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS cart_items (
      id TEXT PRIMARY KEY,
      cart_id TEXT NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
      food_item_id TEXT NOT NULL REFERENCES food_items(id) ON DELETE CASCADE,
      quantity INTEGER NOT NULL CHECK (quantity > 0 AND quantity <= 25),
      special_instructions TEXT,
      UNIQUE (cart_id, food_item_id)
    );

    CREATE TABLE IF NOT EXISTS platform_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      description TEXT NOT NULL,
      updated_by TEXT REFERENCES users(id),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS coupons (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      discount_type TEXT NOT NULL CHECK (discount_type IN ('percent', 'flat')),
      discount_value REAL NOT NULL CHECK (discount_value > 0),
      min_order_amount REAL NOT NULL DEFAULT 0,
      max_discount_amount REAL NOT NULL DEFAULT 200,
      usage_limit INTEGER NOT NULL DEFAULT 1000,
      usage_count INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      valid_until TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      order_number TEXT UNIQUE NOT NULL,
      customer_id TEXT NOT NULL REFERENCES users(id),
      chef_id TEXT NOT NULL REFERENCES chef_profiles(id),
      address_id TEXT REFERENCES addresses(id),
      delivery_address_snapshot TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'placed' CHECK (status IN (
        'placed', 'chef_accepted', 'preparing', 'ready_for_pickup',
        'rider_assigned', 'reached_pickup', 'picked_up', 'out_for_delivery',
        'delivered', 'cancelled', 'rejected'
      )),
      scheduled_for TEXT,
      special_notes TEXT,
      food_subtotal REAL NOT NULL,
      packaging_fee REAL NOT NULL DEFAULT 0,
      delivery_fee REAL NOT NULL DEFAULT 0,
      platform_fee REAL NOT NULL DEFAULT 0,
      tax_amount REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      coupon_code TEXT,
      commission_percent REAL NOT NULL,
      commission_amount REAL NOT NULL,
      chef_net_earnings REAL NOT NULL,
      total_amount REAL NOT NULL,
      payment_method TEXT NOT NULL CHECK (payment_method IN ('razorpay', 'cod')),
      payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending', 'paid', 'failed', 'refund_requested', 'refunded')),
      cancellation_reason TEXT,
      refund_status TEXT NOT NULL DEFAULT 'none' CHECK (refund_status IN ('none', 'requested', 'approved', 'processed', 'rejected')),
      refund_amount REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      food_item_id TEXT NOT NULL REFERENCES food_items(id),
      item_name TEXT NOT NULL,
      unit_price REAL NOT NULL,
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      line_total REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      order_id TEXT UNIQUE NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      customer_id TEXT NOT NULL REFERENCES users(id),
      provider TEXT NOT NULL CHECK (provider IN ('razorpay', 'cod')),
      provider_order_id TEXT UNIQUE,
      provider_payment_id TEXT UNIQUE,
      signature_verified INTEGER NOT NULL DEFAULT 0,
      amount REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'INR',
      status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'authorized', 'captured', 'cod_pending', 'cod_collected', 'failed', 'refund_requested', 'refunded')),
      idempotency_key TEXT UNIQUE NOT NULL,
      mode TEXT NOT NULL DEFAULT 'test_mode' CHECK (mode IN ('test_mode', 'live')),
      raw_meta TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS subscriptions (
      id TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      chef_id TEXT NOT NULL REFERENCES chef_profiles(id) ON DELETE CASCADE,
      plan_name TEXT NOT NULL,
      plan_type TEXT NOT NULL CHECK (plan_type IN ('daily', 'weekly', 'monthly', 'custom')),
      meal_slot TEXT NOT NULL CHECK (meal_slot IN ('breakfast', 'lunch', 'dinner', 'combo')),
      dietary_type TEXT NOT NULL CHECK (dietary_type IN ('veg', 'non_veg', 'eggetarian', 'jain')),
      meals_per_cycle INTEGER NOT NULL,
      price REAL NOT NULL,
      delivery_address_id TEXT REFERENCES addresses(id),
      custom_preferences TEXT,
      seller_policy TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'cancelled')),
      paused_until TEXT,
      start_date TEXT NOT NULL DEFAULT (date('now')),
      next_delivery_date TEXT NOT NULL DEFAULT (date('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS reviews (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      customer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      chef_id TEXT NOT NULL REFERENCES chef_profiles(id) ON DELETE CASCADE,
      food_item_id TEXT REFERENCES food_items(id),
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      comment TEXT NOT NULL,
      chef_reply TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (order_id, customer_id)
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'order',
      is_read INTEGER NOT NULL DEFAULT 0,
      action_url TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY,
      ticket_number TEXT UNIQUE NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      order_id TEXT REFERENCES orders(id),
      category TEXT NOT NULL CHECK (category IN ('order_issue', 'refund', 'delivery', 'quality', 'account', 'other')),
      subject TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
      admin_notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS favourites (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_type TEXT NOT NULL CHECK (target_type IN ('chef', 'dish')),
      target_id TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (user_id, target_type, target_id)
    );

    CREATE TABLE IF NOT EXISTS payout_requests (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('chef', 'delivery_partner')),
      amount REAL NOT NULL CHECK (amount > 0),
      upi_or_bank_masked TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'paid', 'rejected')),
      processed_by TEXT REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- MULTI-PLATFORM DELIVERY INTEGRATION TABLES
    CREATE TABLE IF NOT EXISTS delivery_providers (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL CHECK (code IN ('zomato', 'swiggy', 'shadowfax', 'shiprocket_quick', 'ondc', 'foodnearme_own')),
      display_name TEXT NOT NULL,
      integration_type TEXT NOT NULL CHECK (integration_type IN ('official_partner_placeholder', 'hyperlocal_api', 'ondc_beckn', 'own_fleet')),
      approval_status TEXT NOT NULL DEFAULT 'sandbox' CHECK (approval_status IN ('partner_approval_required', 'sandbox', 'live')),
      is_enabled INTEGER NOT NULL DEFAULT 1,
      priority INTEGER NOT NULL DEFAULT 50 CHECK (priority BETWEEN 1 AND 100),
      reliability_score REAL NOT NULL DEFAULT 92.0,
      avg_pickup_mins INTEGER NOT NULL DEFAULT 10,
      base_fee REAL NOT NULL DEFAULT 25.0,
      per_km_fee REAL NOT NULL DEFAULT 8.0,
      max_radius_km REAL NOT NULL DEFAULT 12.0,
      supports_live_tracking INTEGER NOT NULL DEFAULT 1,
      webhook_endpoint_path TEXT NOT NULL,
      docs_setup_notes TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS provider_credentials (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL REFERENCES delivery_providers(id) ON DELETE CASCADE,
      environment TEXT NOT NULL DEFAULT 'sandbox' CHECK (environment IN ('sandbox', 'production')),
      encrypted_payload TEXT NOT NULL,
      iv_hex TEXT NOT NULL,
      auth_tag_hex TEXT NOT NULL,
      webhook_secret_encrypted TEXT,
      webhook_iv_hex TEXT,
      webhook_auth_tag_hex TEXT,
      masked_hint TEXT NOT NULL,
      updated_by TEXT REFERENCES users(id),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (provider_id, environment)
    );

    CREATE TABLE IF NOT EXISTS delivery_pricing (
      id TEXT PRIMARY KEY,
      provider_id TEXT UNIQUE NOT NULL REFERENCES delivery_providers(id) ON DELETE CASCADE,
      zone_name TEXT NOT NULL DEFAULT 'Hyderabad Metro',
      base_fee REAL NOT NULL DEFAULT 25.0,
      per_km_fee REAL NOT NULL DEFAULT 8.0,
      surge_multiplier REAL NOT NULL DEFAULT 1.0,
      free_delivery_threshold REAL NOT NULL DEFAULT 499.0,
      delivery_commission_percent REAL NOT NULL DEFAULT 5.0,
      is_active INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS delivery_quotes (
      id TEXT PRIMARY KEY,
      order_id TEXT REFERENCES orders(id) ON DELETE CASCADE,
      provider_id TEXT NOT NULL REFERENCES delivery_providers(id),
      provider_code TEXT NOT NULL,
      distance_km REAL NOT NULL,
      estimated_pickup_mins INTEGER NOT NULL,
      estimated_delivery_mins INTEGER NOT NULL,
      quoted_fee REAL NOT NULL,
      calculated_score REAL NOT NULL DEFAULT 0,
      is_serviceable INTEGER NOT NULL DEFAULT 1,
      unavailable_reason TEXT,
      is_sandbox_quote INTEGER NOT NULL DEFAULT 1,
      quote_token TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS delivery_orders (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      provider_id TEXT NOT NULL REFERENCES delivery_providers(id),
      provider_code TEXT NOT NULL,
      external_delivery_id TEXT,
      status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN (
        'quoting', 'requested', 'accepted', 'rider_assigned',
        'reached_pickup', 'picked_up', 'in_transit', 'delivered',
        'cancelled', 'failed', 'rejected'
      )),
      dispatch_mode TEXT NOT NULL DEFAULT 'auto' CHECK (dispatch_mode IN ('auto', 'manual', 'fallback')),
      attempt_number INTEGER NOT NULL DEFAULT 1,
      quoted_fee REAL NOT NULL DEFAULT 0,
      provider_cost REAL NOT NULL DEFAULT 0,
      customer_delivery_fee_locked REAL NOT NULL DEFAULT 0,
      rider_name TEXT,
      rider_phone_masked TEXT,
      rider_vehicle TEXT,
      rider_lat REAL,
      rider_lng REAL,
      eta_mins INTEGER,
      tracking_url TEXT,
      failure_reason TEXT,
      is_active_attempt INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS delivery_assignments (
      id TEXT PRIMARY KEY,
      delivery_order_id TEXT NOT NULL REFERENCES delivery_orders(id) ON DELETE CASCADE,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      delivery_partner_id TEXT REFERENCES delivery_partners(id),
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'reached_pickup', 'picked_up', 'in_transit', 'delivered', 'cancelled')),
      partner_payout REAL NOT NULL DEFAULT 0,
      pickup_lat REAL NOT NULL,
      pickup_lng REAL NOT NULL,
      dropoff_lat REAL NOT NULL,
      dropoff_lng REAL NOT NULL,
      assigned_at TEXT,
      picked_up_at TEXT,
      delivered_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS delivery_events (
      id TEXT PRIMARY KEY,
      delivery_order_id TEXT NOT NULL REFERENCES delivery_orders(id) ON DELETE CASCADE,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      provider_code TEXT NOT NULL,
      event_type TEXT NOT NULL,
      status TEXT NOT NULL,
      actor TEXT NOT NULL CHECK (actor IN ('provider_webhook', 'system', 'chef', 'rider', 'admin')),
      message TEXT NOT NULL,
      latitude REAL,
      longitude REAL,
      payload TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS delivery_webhooks (
      id TEXT PRIMARY KEY,
      provider_code TEXT NOT NULL,
      idempotency_key TEXT UNIQUE NOT NULL,
      external_delivery_id TEXT,
      event_type TEXT NOT NULL,
      signature_header TEXT,
      signature_valid INTEGER NOT NULL DEFAULT 0,
      processing_status TEXT NOT NULL CHECK (processing_status IN ('processed', 'duplicate_ignored', 'rejected_signature', 'failed', 'retry_scheduled')),
      retry_count INTEGER NOT NULL DEFAULT 0,
      payload_hash TEXT NOT NULL,
      raw_payload TEXT NOT NULL,
      error_message TEXT,
      received_at TEXT NOT NULL DEFAULT (datetime('now')),
      processed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS delivery_audit_logs (
      id TEXT PRIMARY KEY,
      actor_user_id TEXT REFERENCES users(id),
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_food_items_chef ON food_items(chef_id);
    CREATE INDEX IF NOT EXISTS idx_food_items_cat ON food_items(category_id);
    CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id);
    CREATE INDEX IF NOT EXISTS idx_orders_chef ON orders(chef_id);
    CREATE INDEX IF NOT EXISTS idx_delivery_orders_order ON delivery_orders(order_id);
    CREATE INDEX IF NOT EXISTS idx_delivery_events_order ON delivery_events(order_id);
    CREATE INDEX IF NOT EXISTS idx_delivery_webhooks_idem ON delivery_webhooks(idempotency_key);
  `);
}

function seedDatabaseIfEmpty(db: DatabaseSync): void {
  // Always ensure reference metadata exists (settings, categories, delivery providers)
  const insertSetting = db.prepare(
    "INSERT OR IGNORE INTO platform_settings (key, value, description) VALUES (?, ?, ?)"
  );
  insertSetting.run("commission_percent", "12", "Platform commission percentage charged on food subtotal");
  insertSetting.run("platform_fee_inr", "6", "Fixed platform convenience fee per order (INR)");
  insertSetting.run("packaging_fee_inr", "15", "Eco-friendly home kitchen packaging fee (INR)");
  insertSetting.run("gst_percent", "5", "Applicable GST percentage on order subtotal");
  insertSetting.run("cod_enabled", "true", "Enable Cash on Delivery for eligible orders");
  insertSetting.run("max_delivery_radius_km", "15", "Maximum hyperlocal delivery radius in km");

  const refCats = [
    ["cat_andhra", "andhra-meals", "Andhra Meals & Thalis", "ఆంధ్ర భోజనం & థాలీ", "utensils", 1],
    ["cat_biryani", "biryani-pulao", "Homemade Biryani & Pulao", "ఇంటి బిర్యానీ & పులావ్", "flame", 2],
    ["cat_tiffin", "tiffin-breakfast", "Tiffins & Breakfast", "టిఫిన్లు & అల్పాహారం", "sunrise", 3],
    ["cat_north", "north-indian", "North Indian Home Tiffins", "నార్త్ ఇండియన్ టిఫిన్", "bowl", 4],
    ["cat_healthy", "healthy-diet", "Millet & Healthy Bowls", "సిరిధాన్యాలు & ఆరోగ్య భోజనం", "salad", 5],
    ["cat_sweets", "sweets-snacks", "Telugu Sweets & Pickles", "పిండివంటలు & పచ్చళ్ళు", "cookie", 6],
  ];
  const insertRefCat = db.prepare(
    "INSERT OR IGNORE INTO food_categories (id, slug, name, name_te, icon, sort_order) VALUES (?, ?, ?, ?, ?, ?)"
  );
  for (const c of refCats) insertRefCat.run(...c);

  const refProviders = [
    ["prov_own", "foodnearme_own", "FoodNearMe Delivery Partners", "own_fleet", "live", 1, 10, 96.5, 8, 22, 6, 12, 1, "/api/delivery/webhooks/foodnearme_own", "Native FoodNearMe verified rider fleet. Automatically assigns online local partners and acts as zero-commission fallback."],
    ["prov_shadowfax", "shadowfax", "Shadowfax Hyperlocal", "hyperlocal_api", "sandbox", 1, 20, 94.2, 11, 28, 7.5, 15, 1, "/api/delivery/webhooks/shadowfax", "Official Shadowfax Flash Hyperlocal API. Configure API Token & HMAC Webhook Secret in Admin Control Panel for live mode."],
    ["prov_shiprocket", "shiprocket_quick", "Shiprocket Quick", "hyperlocal_api", "sandbox", 1, 25, 92.8, 12, 26, 7, 14, 1, "/api/delivery/webhooks/shiprocket_quick", "Shiprocket Quick hyperlocal delivery API. Configure Bearer Token & Webhook Secret for production dispatches."],
    ["prov_ondc", "ondc", "ONDC Logistics Network", "ondc_beckn", "sandbox", 1, 30, 90.5, 14, 24, 6.5, 15, 1, "/api/delivery/webhooks/ondc", "Open Network for Digital Commerce (Beckn Logistics v1.2). Configure Subscriber ID, Unique Key ID & Ed25519 signing key."],
    ["prov_zomato", "zomato", "Zomato (Official Partner)", "official_partner_placeholder", "partner_approval_required", 0, 40, 95.0, 10, 32, 8.5, 10, 1, "/api/delivery/webhooks/zomato", "Official approved partner integration only. Returns PARTNER_APPROVAL_REQUIRED in production until approved Zomato credentials are installed."],
    ["prov_swiggy", "swiggy", "Swiggy (Enterprise Partner)", "official_partner_placeholder", "partner_approval_required", 0, 45, 95.2, 10, 34, 8.5, 10, 1, "/api/delivery/webhooks/swiggy", "Official enterprise partner integration only. Returns PARTNER_APPROVAL_REQUIRED in production until approved Swiggy credentials are installed."],
  ];
  const insertRefProv = db.prepare(`
    INSERT OR IGNORE INTO delivery_providers (
      id, code, display_name, integration_type, approval_status, is_enabled, priority,
      reliability_score, avg_pickup_mins, base_fee, per_km_fee, max_radius_km,
      supports_live_tracking, webhook_endpoint_path, docs_setup_notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertRefPricing = db.prepare(`
    INSERT OR IGNORE INTO delivery_pricing (id, provider_id, zone_name, base_fee, per_km_fee, surge_multiplier, free_delivery_threshold, delivery_commission_percent)
    VALUES (?, ?, 'Hyderabad Metro', ?, ?, 1.0, 499, 5.0)
  `);
  for (const p of refProviders) {
    insertRefProv.run(...p);
    insertRefPricing.run(`prc_${p[1]}`, p[0], p[9], p[10]);
  }

  // SECURITY: Restrict demo account & sample marketplace seeding strictly to development!
  if (!isDemoSeedingAllowed()) return;

  const row = db.prepare("SELECT COUNT(*) as count FROM users").get() as { count: number };
  if (row.count > 0) return;

  // Users
  const adminId = "usr_admin_01";
  const custId = "usr_cust_01";
  const chefUser1 = "usr_chef_01";
  const chefUser2 = "usr_chef_02";
  const chefUser3 = "usr_chef_03";
  const chefUser4 = "usr_chef_04";
  const riderUser1 = "usr_rider_01";
  const riderUser2 = "usr_rider_02";

  const insertUser = db.prepare(`
    INSERT INTO users (id, email, phone, password_hash, full_name, role, status, preferred_language, phone_verified, email_verified)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const adminHash = hashPassword("Admin@123");
  const custHash = hashPassword("Customer@123");
  const chefHash = hashPassword("Chef@123");
  const riderHash = hashPassword("Rider@123");

  insertUser.run(adminId, "admin@foodnearme.in", "+919848000001", adminHash, "Vikram Rao (Admin)", "admin", "active", "en", 1, 1);
  insertUser.run(custId, "ananya@foodnearme.in", "+919848000002", custHash, "Ananya Reddy", "customer", "active", "en", 1, 1);
  insertUser.run(chefUser1, "lakshmi@foodnearme.in", "+919848000003", chefHash, "Lakshmi Narayana", "chef", "active", "te", 1, 1);
  insertUser.run(chefUser2, "fatima@foodnearme.in", "+919848000004", chefHash, "Fatima Begum", "chef", "active", "en", 1, 1);
  insertUser.run(chefUser3, "priya@foodnearme.in", "+919848000005", chefHash, "Priya Sharma", "chef", "active", "en", 1, 1);
  insertUser.run(chefUser4, "sujatha@foodnearme.in", "+919848000006", chefHash, "Sujatha Devi", "chef", "active", "te", 1, 1);
  insertUser.run(riderUser1, "ravi.rider@foodnearme.in", "+919848000007", riderHash, "Ravi Kumar", "delivery_partner", "active", "te", 1, 1);
  insertUser.run(riderUser2, "suresh.rider@foodnearme.in", "+919848000008", riderHash, "Suresh Reddy", "delivery_partner", "active", "en", 1, 1);

  db.prepare(`
    INSERT INTO customer_profiles (user_id, dietary_preference, spice_preference, favourite_cuisines, default_locality, loyalty_points)
    VALUES (?, 'all', 'medium', '["Andhra","Hyderabadi","South Indian"]', 'Madhapur, Hyderabad', 140)
  `).run(custId);

  // Customer addresses
  const addr1 = "addr_cust_01";
  const addr2 = "addr_cust_02";
  const insertAddr = db.prepare(`
    INSERT INTO addresses (id, user_id, label, recipient_name, recipient_phone, line1, landmark, locality, city, pincode, latitude, longitude, is_default)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Hyderabad', ?, ?, ?, ?)
  `);
  insertAddr.run(addr1, custId, "Home", "Ananya Reddy", "+919848000002", "Flat 402, Sri Sai Residency, Ayyappa Society", "Near YSR Statue", "Madhapur, Hyderabad", "500081", 17.4486, 78.3908, 1);
  insertAddr.run(addr2, custId, "Work", "Ananya Reddy", "+919848000002", "Tower B, Mindspace Tech Park, HITEC City", "Opposite Westin", "HITEC City, Hyderabad", "500081", 17.4435, 78.3772, 0);

  // Home Chefs (3 verified + 1 pending for authentic Admin verification flow)
  const chef1 = "chef_lakshmi_01";
  const chef2 = "chef_fatima_02";
  const chef3 = "chef_priya_03";
  const chef4 = "chef_sujatha_04";
  const insertChef = db.prepare(`
    INSERT INTO chef_profiles (
      id, user_id, kitchen_name, kitchen_name_te, bio, bio_te, specialties,
      locality, city, pincode, latitude, longitude,
      fssai_license_number, identity_doc_type, identity_doc_number_masked,
      kitchen_photo_urls, verification_status, verified_by, verified_at,
      is_accepting_orders, avg_prep_time_mins, daily_order_limit,
      rating_avg, rating_count, available_earnings, total_earnings
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Hyderabad', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)
  `);

  insertChef.run(
    chef1, chefUser1,
    "Lakshmi's Andhra Inti Vanta", "లక్ష్మి ఆంధ్ర ఇంటి వంట",
    "Authentic Godavari & Guntur homestyle meals cooked fresh every morning in cold-pressed groundnut oil with farm-fresh curry leaves and homemade podis.",
    "గోదావరి మరియు గుంటూరు సాంప్రదాయ ఇంటి భోజనం — ప్రతిరోజూ తాజాగా వండబడుతుంది.",
    JSON.stringify(["Andhra Thali", "Gongura", "Pesarattu", "Sweets"]),
    "Madhapur, Hyderabad", "500081", 17.4512, 78.3871,
    "23624032001941", "aadhaar_masked", "XXXX-XXXX-4821",
    JSON.stringify(["/images/dish-andhra-thali.jpg", "/images/dish-masala-dosa-tiffin.jpg"]),
    "verified", adminId, "2026-11-15T09:00:00Z",
    25, 45, 4.9, 128, 6420, 48900
  );

  insertChef.run(
    chef2, chefUser2,
    "Begum's Hyderabadi Dastarkhwan", "బేగం హైదరాబాదీ దస్తర్ఖ్వాన్",
    "Third-generation Hyderabadi home kitchen known for slow-cooked saffron kacchi dum biryani, mirchi ka salan, and weekend royal family feasts.",
    "సాంప్రదాయ హైదరాబాదీ దమ్ బిర్యానీ మరియు మిర్చి కా సాలన్ — ఇంటి వంట రుచి.",
    JSON.stringify(["Hyderabadi Dum Biryani", "Haleem", "Baghara Rice"]),
    "Jubilee Hills, Hyderabad", "500033", 17.4326, 78.4071,
    "23624032008812", "pan", "ABCDE****F",
    JSON.stringify(["/images/dish-hyderabadi-biryani.jpg"]),
    "verified", adminId, "2026-11-18T11:30:00Z",
    35, 35, 4.85, 96, 8150, 62300
  );

  insertChef.run(
    chef3, chefUser3,
    "Priya's Homely North Tiffins", "ప్రియ నార్త్ ఇండియన్ హోమ్ టిఫిన్",
    "Light, low-oil everyday North Indian lunch and dinner tiffins with whole-wheat phulkas, slow-simmered dals, and wholesome millet bowls for IT professionals.",
    "తక్కువ నూనెతో ఆరోగ్యకరమైన నార్త్ ఇండియన్ ఇంటి భోజనం మరియు ఫుల్కా టిఫిన్లు.",
    JSON.stringify(["North Indian Tiffin", "Phulka Meals", "Millet Bowls"]),
    "Kondapur, Hyderabad", "500084", 17.4622, 78.3568,
    "23624032005531", "aadhaar_masked", "XXXX-XXXX-9104",
    JSON.stringify(["/images/dish-north-indian-tiffin.jpg"]),
    "verified", adminId, "2026-11-22T14:15:00Z",
    20, 60, 4.8, 84, 5280, 39400
  );

  insertChef.run(
    chef4, chefUser4,
    "Sujatha's Guntur Spice Kitchen", "సుజాత గుంటూరు స్పైస్ కిచెన్",
    "Family-run Guntur kitchen specializing in traditional homemade pickles, kara podis, and weekend non-veg curries. Application awaiting admin FSSAI check.",
    "గుంటూరు సాంప్రదాయ పచ్చళ్ళు మరియు కారప్పొడులు.",
    JSON.stringify(["Guntur Curries", "Avakaya Pickles"]),
    "Gachibowli, Hyderabad", "500032", 17.4401, 78.3489,
    "23626032009972", "aadhaar_masked", "XXXX-XXXX-7740",
    JSON.stringify(["/images/dish-homemade-sweets.jpg"]),
    "pending", null, null,
    30, 25, 0, 0, 0, 0
  );

  // Delivery Partners (1 verified & online + 1 pending)
  const dp1 = "dp_ravi_01";
  const dp2 = "dp_suresh_02";
  db.prepare(`
    INSERT INTO delivery_partners (
      id, user_id, vehicle_type, vehicle_number, driving_license_masked, identity_doc_masked,
      service_locality, verification_status, verified_by, verified_at, is_online,
      current_lat, current_lng, rating_avg, completed_deliveries, available_earnings, total_earnings
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    dp1, riderUser1, "ev_scooter", "TS07-EV-4829", "TS07-2021****88", "XXXX-XXXX-3312",
    "Madhapur, Hyderabad", "verified", adminId, "2026-11-20T10:00:00Z", 1,
    17.4495, 78.3890, 4.92, 164, 1840, 24600
  );

  db.prepare(`
    INSERT INTO delivery_partners (
      id, user_id, vehicle_type, vehicle_number, driving_license_masked, identity_doc_masked,
      service_locality, verification_status, is_online, rating_avg, completed_deliveries
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 0, 0, 0)
  `).run(
    dp2, riderUser2, "bike", "TS08-HK-1920", "TS08-2022****41", "XXXX-XXXX-6620",
    "Kondapur, Hyderabad"
  );

  // Food Categories (already seeded above via INSERT OR IGNORE)
  const cats: never[] = [];
  for (const c of cats) void c;

  // Food Items + Images
  const items = [
    {
      id: "dish_andhra_thali",
      chefId: chef1,
      catId: "cat_andhra",
      name: "Traditional Andhra Banana-Leaf Veg Thali",
      nameTe: "సాంప్రదాయ ఆంధ్ర శాకాహార భోజనం (థాలీ)",
      desc: "Steaming Sona Masoori rice with homemade ghee, mudda pappu, gongura pachadi, gutti vankaya curry, pepper rasam, thick curd, appadam, and mango avakaya.",
      descTe: "నెయ్యితో వేడి అన్నం, ముద్ద పప్పు, గోంగూర పచ్చడి, గుత్తి వంకాయ కూర, రసం, పెరుగు మరియు ఆవకాయ.",
      cuisine: "Andhra",
      ingredients: ["Sona Masoori Rice", "Toor Dal", "Gongura Leaves", "Baby Brinjal", "Cow Ghee", "Homemade Curd", "Avakaya"],
      dietary: "veg",
      spice: "medium",
      price: 165,
      serving: "Full meal (650g)",
      prep: 20,
      stock: 28,
      special: 1,
      rating: 4.9,
      reviews: 64,
      orders: 215,
      img: "/images/dish-andhra-thali.jpg",
    },
    {
      id: "dish_gongura_chicken",
      chefId: chef1,
      catId: "cat_andhra",
      name: "Guntur Gongura Chicken with Baghara Rice",
      nameTe: "గుంటూరు గోంగూర కోడి కూర & బగారా అన్నం",
      desc: "Tender country-style chicken slow-braised in tangy fresh red sorrel (gongura) leaves and roasted Guntur chillies, paired with fragrant homestyle baghara rice.",
      descTe: "తాజా ఎర్ర గోంగూర మరియు గుంటూరు మిర్చితో వండిన కోడి కూర, సువాసనభరితమైన బగారా అన్నంతో.",
      cuisine: "Andhra",
      ingredients: ["Fresh Chicken", "Red Gongura Leaves", "Guntur Chillies", "Shallots", "Coriander Seeds", "Basmati Rice"],
      dietary: "non_veg",
      spice: "spicy",
      price: 245,
      serving: "1-2 persons (550g)",
      prep: 30,
      stock: 18,
      special: 1,
      rating: 4.9,
      reviews: 49,
      orders: 162,
      img: "/images/dish-andhra-thali.jpg",
    },
    {
      id: "dish_masala_dosa",
      chefId: chef1,
      catId: "cat_tiffin",
      name: "Ghee Masala Dosa, Soft Idli & Vada Tiffin Box",
      nameTe: "నెయ్యి మసాలా దోస, మృదువైన ఇడ్లీ & వడ టిఫిన్",
      desc: "Stone-ground fermented batter roasted in desi ghee, served with 2 fluffy idlis, 1 crispy medu vada, drumstick sambar, coconut chutney, and ginger-tomato pachadi.",
      descTe: "దేశీ నెయ్యితో కాల్చిన క్రిస్పీ మసాలా దోస, 2 ఇడ్లీలు, 1 వడ, సాంబార్, కొబ్బరి మరియు అల్లం చట్నీ.",
      cuisine: "South Indian",
      ingredients: ["Fermented Rice & Urad Batter", "Spiced Potato Masala", "Desi Ghee", "Fresh Coconut", "Toor Dal Sambar"],
      dietary: "veg",
      spice: "mild",
      price: 120,
      serving: "Hearty Breakfast (480g)",
      prep: 15,
      stock: 40,
      special: 0,
      rating: 4.85,
      reviews: 72,
      orders: 310,
      img: "/images/dish-masala-dosa-tiffin.jpg",
    },
    {
      id: "dish_pesarattu_upma",
      chefId: chef1,
      catId: "cat_tiffin",
      name: "MLA Pesarattu & Ginger Upma",
      nameTe: "MLA పెసరట్టు & అల్లం ఉప్మా",
      desc: "Protein-rich whole green moong crepe stuffed with warm rava upma, caramelized onions, green chillies, and homemade spicy allam pachadi.",
      descTe: "పెసరపప్పుతో చేసిన క్రిస్పీ పెసరట్టు, వేడి రవ్వ ఉప్మా మరియు అల్లం పచ్చడితో.",
      cuisine: "Andhra",
      ingredients: ["Whole Green Moong", "Ginger", "Bombay Rava", "Green Chillies", "Cashews", "Tamarind Allam Chutney"],
      dietary: "veg",
      spice: "medium",
      price: 110,
      serving: "2 Pesarattus + Upma",
      prep: 15,
      stock: 30,
      special: 0,
      rating: 4.8,
      reviews: 38,
      orders: 145,
      img: "/images/dish-masala-dosa-tiffin.jpg",
    },
    {
      id: "dish_pootharekulu_box",
      chefId: chef1,
      catId: "cat_sweets",
      name: "Atreyapuram Dry-Fruit Pootharekulu & Bobbatlu Box",
      nameTe: "ఆత్రేయపురం డ్రై-ఫ్రూట్ పూతరేకులు & బొబ్బట్లు",
      desc: "Handcrafted paper-thin rice starch rolls filled with organic palm jaggery, roasted pistachios, almonds, and pure ghee, paired with warm chana dal bobbatlu.",
      descTe: "తాటి బెల్లం, బాదం, పిస్తా మరియు స్వచ్ఛమైన నెయ్యితో చేసిన పూతరేకులు మరియు వేడి బొబ్బట్లు.",
      cuisine: "Telugu Traditional",
      ingredients: ["Rice Starch Sheets", "Organic Jaggery", "Pure Cow Ghee", "Almonds & Pistachios", "Chana Dal", "Cardamom"],
      dietary: "veg",
      spice: "mild",
      price: 195,
      serving: "Box of 6 pcs",
      prep: 15,
      stock: 22,
      special: 1,
      rating: 4.95,
      reviews: 54,
      orders: 178,
      img: "/images/dish-homemade-sweets.jpg",
    },
    {
      id: "dish_hyd_chicken_biryani",
      chefId: chef2,
      catId: "cat_biryani",
      name: "Homemade Hyderabadi Kacchi Chicken Dum Biryani",
      nameTe: "ఇంటి హైదరాబాదీ కచ్చి చికెన్ దమ్ బిర్యానీ",
      desc: "Slow-sealed handi dum biryani layered with Kashmiri saffron, long-grain aged basmati rice, mint, fried birista, boiled egg, peanut-sesame mirchi ka salan, and raita.",
      descTe: "కుంకుమపువ్వు, బాస్మతి అన్నం మరియు పుదీనాతో దమ్ చేసిన అసలైన ఇంటి చికెన్ బిర్యానీ — మిర్చి సాలన్ & రైతాతో.",
      cuisine: "Hyderabadi",
      ingredients: ["Aged Basmati Rice", "Marinated Chicken", "Kashmiri Saffron", "Fresh Mint", "Caramelized Onions", "Boiled Egg", "Curd"],
      dietary: "non_veg",
      spice: "spicy",
      price: 260,
      serving: "Generous 1-2 persons (650g)",
      prep: 35,
      stock: 25,
      special: 1,
      rating: 4.92,
      reviews: 88,
      orders: 340,
      img: "/images/dish-hyderabadi-biryani.jpg",
    },
    {
      id: "dish_hyd_veg_pulao",
      chefId: chef2,
      catId: "cat_biryani",
      name: "Shahi Subz Zafrani Dum Pulao with Salan",
      nameTe: "షాహీ వెజ్ జఫ్రానీ దమ్ పులావ్",
      desc: "Aromatic homemade vegetable & paneer dum pulao infused with whole garam masala, rose water, cashews, served with mirchi ka salan and burani raita.",
      descTe: "పన్నీర్, కూరగాయలు మరియు జీడిపప్పుతో సువాసనభరితమైన దమ్ పులావ్.",
      cuisine: "Hyderabadi",
      ingredients: ["Basmati Rice", "Fresh Paneer", "Seasonal Vegetables", "Cashews", "Saffron Milk", "Whole Spices"],
      dietary: "veg",
      spice: "medium",
      price: 210,
      serving: "Full bowl (550g)",
      prep: 25,
      stock: 20,
      special: 0,
      rating: 4.8,
      reviews: 41,
      orders: 129,
      img: "/images/dish-hyderabadi-biryani.jpg",
    },
    {
      id: "dish_egg_roast_biryani",
      chefId: chef2,
      catId: "cat_biryani",
      name: "Nizam's Masala Egg Dum Biryani",
      nameTe: "నిజాం మసాలా ఎగ్ దమ్ బిర్యానీ",
      desc: "Two masala-roasted farm eggs nestled inside saffron-scented Hyderabadi dum rice with fresh coriander, mint, and tangy salan.",
      descTe: "మసాలా వేయించిన గుడ్లతో హైదరాబాదీ దమ్ బిర్యానీ.",
      cuisine: "Hyderabadi",
      ingredients: ["Farm Eggs", "Basmati Rice", "Fried Onions", "Saffron", "Mint & Coriander", "Yogurt"],
      dietary: "eggetarian",
      spice: "medium",
      price: 185,
      serving: "1 person (550g)",
      prep: 25,
      stock: 24,
      special: 0,
      rating: 4.78,
      reviews: 33,
      orders: 112,
      img: "/images/dish-hyderabadi-biryani.jpg",
    },
    {
      id: "dish_north_paneer_tiffin",
      chefId: chef3,
      catId: "cat_north",
      name: "Homestyle Paneer Butter Masala & 4 Ghee Phulka Tiffin",
      nameTe: "పన్నీర్ బటర్ మసాలా & 4 నెయ్యి ఫుల్కా టిఫిన్",
      desc: "Fresh homemade malai paneer in velvety tomato-cashew gravy, yellow dal tadka, 4 soft whole-wheat phulkas brushed with ghee, jeera rice, and fresh kachumber salad.",
      descTe: "తాజా పన్నీర్ మసాలా, దాల్ తడ్కా, 4 మెత్తని గోధుమ ఫుల్కాలు, జీరా రైస్ మరియు సలాడ్.",
      cuisine: "North Indian",
      ingredients: ["Homemade Paneer", "Vine Tomatoes", "Whole Wheat Atta", "Toor & Moong Dal", "Cumin Rice", "Cucumber Salad"],
      dietary: "veg",
      spice: "mild",
      price: 175,
      serving: "Complete Tiffin (600g)",
      prep: 20,
      stock: 35,
      special: 1,
      rating: 4.86,
      reviews: 59,
      orders: 230,
      img: "/images/dish-north-indian-tiffin.jpg",
    },
    {
      id: "dish_jain_satvik_thali",
      chefId: chef3,
      catId: "cat_north",
      name: "Pure Jain Satvik Home Tiffin (No Onion, No Garlic)",
      nameTe: "స్వచ్ఛమైన జైన్ సాత్విక్ ఇంటి భోజనం",
      desc: "Prepared in a dedicated utensils batch without onion, garlic, or root vegetables: paneer bhurji, jeera moong dal, 4 soft phulkas, steamed rice, and sweet boondi raita.",
      descTe: "ఉల్లిపాయ మరియు వెల్లుల్లి లేకుండా ప్రత్యేకంగా తయారు చేసిన సాత్విక్ జైన్ భోజనం.",
      cuisine: "North Indian",
      ingredients: ["Homemade Paneer", "Yellow Moong Dal", "Whole Wheat Phulkas", "Cumin & Asafoetida", "Fresh Curd"],
      dietary: "jain",
      spice: "mild",
      price: 160,
      serving: "Complete Tiffin (550g)",
      prep: 20,
      stock: 20,
      special: 0,
      rating: 4.9,
      reviews: 27,
      orders: 94,
      img: "/images/dish-north-indian-tiffin.jpg",
    },
    {
      id: "dish_millet_khichdi_bowl",
      chefId: chef3,
      catId: "cat_healthy",
      name: "Foxtail Millet Dal Khichdi & Roasted Veggie Bowl",
      nameTe: "కొర్రల దాల్ కిచిడీ & కూరగాయల బౌల్",
      desc: "Light, slow-cooked korra (foxtail millet) and moong dal khichdi tempered with cumin and pure cow ghee, served with roasted broccoli, carrots, and probiotic buttermilk.",
      descTe: "కొర్రలు మరియు పెసరపప్పుతో తయారు చేసిన తేలికపాటి కిచిడీ, కాల్చిన కూరగాయలు మరియు మజ్జిగతో.",
      cuisine: "Healthy Indian",
      ingredients: ["Foxtail Millet (Korralu)", "Split Moong Dal", "Broccoli & Carrots", "Cumin & Ginger", "Buttermilk"],
      dietary: "veg",
      spice: "mild",
      price: 145,
      serving: "Wholesome Bowl (480g)",
      prep: 18,
      stock: 26,
      special: 0,
      rating: 4.82,
      reviews: 31,
      orders: 118,
      img: "/images/dish-north-indian-tiffin.jpg",
    },
    {
      id: "dish_sunnundalu_snacks",
      chefId: chef1,
      catId: "cat_sweets",
      name: "Homemade Bellam Sunnundalu & Masala Chai Combo",
      nameTe: "బెల్లం సున్నుండలు & మసాలా చాయ్ కాంబో",
      desc: "Slow-roasted black gram (urad dal) laddoos bound with organic jaggery and aromatic homemade ghee — 6 laddoos paired with a flask of fresh ginger-cardamom chai.",
      descTe: "మినుములు, ఆర్గానిక్ బెల్లం మరియు స్వచ్ఛమైన నెయ్యితో చేసిన సున్నుండలు & మసాలా చాయ్.",
      cuisine: "Telugu Traditional",
      ingredients: ["Roasted Urad Dal", "Organic Jaggery", "Pure Cow Ghee", "Green Cardamom", "Assam Tea & Ginger"],
      dietary: "veg",
      spice: "mild",
      price: 155,
      serving: "6 Laddoos + 2 Cups Chai",
      prep: 15,
      stock: 25,
      special: 0,
      rating: 4.91,
      reviews: 44,
      orders: 156,
      img: "/images/dish-homemade-sweets.jpg",
    },
  ];

  const insertItem = db.prepare(`
    INSERT INTO food_items (
      id, chef_id, category_id, name, name_te, description, description_te,
      cuisine, ingredients, dietary_type, spice_level, price, serving_size,
      prep_time_mins, daily_stock, is_available, is_todays_special, is_approved,
      rating_avg, rating_count, order_count
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 1, ?, ?, ?)
  `);
  const insertImg = db.prepare(
    "INSERT INTO food_images (id, food_item_id, image_url, alt_text, is_primary, sort_order) VALUES (?, ?, ?, ?, 1, 0)"
  );

  for (const item of items) {
    insertItem.run(
      item.id, item.chefId, item.catId, item.name, item.nameTe, item.desc, item.descTe,
      item.cuisine, JSON.stringify(item.ingredients), item.dietary, item.spice, item.price,
      item.serving, item.prep, item.stock, item.special, item.rating, item.reviews, item.orders
    );
    insertImg.run(`img_${item.id}`, item.id, item.img, item.name);
  }

  // Coupons
  const insertCoupon = db.prepare(`
    INSERT INTO coupons (id, code, title, discount_type, discount_value, min_order_amount, max_discount_amount, valid_until)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertCoupon.run("cpn_home50", "HOME50", "Flat ₹50 off on first homemade order", "flat", 50, 199, 50, "2027-12-31T23:59:59Z");
  insertCoupon.run("cpn_telugu20", "TELUGU20", "20% off on Andhra & Telugu Home Meals", "percent", 20, 249, 120, "2027-12-31T23:59:59Z");
  insertCoupon.run("cpn_tiffin15", "TIFFIN15", "15% off on Daily Tiffins & Bowls", "percent", 15, 140, 100, "2027-12-31T23:59:59Z");

  // Multi-Platform Delivery Providers (already seeded above via INSERT OR IGNORE)

  // Sample completed order + verified review + active order with live delivery tracking
  const order1Id = "ord_sample_delivered_01";
  const order2Id = "ord_sample_live_02";
  const addrSnap = JSON.stringify({
    label: "Home",
    recipientName: "Ananya Reddy",
    recipientPhone: "+919848000002",
    recipientPhoneMasked: "+91 ******0002",
    line1: "Flat 402, Sri Sai Residency, Ayyappa Society",
    landmark: "Near YSR Statue",
    locality: "Madhapur, Hyderabad",
    city: "Hyderabad",
    pincode: "500081",
    latitude: 17.4486,
    longitude: 78.3908,
  });

  db.prepare(`
    INSERT INTO orders (
      id, order_number, customer_id, chef_id, address_id, delivery_address_snapshot,
      status, food_subtotal, packaging_fee, delivery_fee, platform_fee, tax_amount,
      discount_amount, coupon_code, commission_percent, commission_amount, chef_net_earnings,
      total_amount, payment_method, payment_status
    ) VALUES (?, 'FNM-2026-1001', ?, ?, ?, ?, 'delivered', 330, 15, 28, 6, 16.5, 50, 'HOME50', 12, 39.6, 290.4, 345.5, 'razorpay', 'paid')
  `).run(order1Id, custId, chef1, addr1, addrSnap);

  db.prepare(`
    INSERT INTO order_items (id, order_id, food_item_id, item_name, unit_price, quantity, line_total)
    VALUES ('oi_01', ?, 'dish_andhra_thali', 'Traditional Andhra Banana-Leaf Veg Thali', 165, 2, 330)
  `).run(order1Id);

  db.prepare(`
    INSERT INTO payments (id, order_id, customer_id, provider, provider_order_id, provider_payment_id, signature_verified, amount, status, idempotency_key, mode)
    VALUES ('pay_01', ?, ?, 'razorpay', 'order_test_fnm1001', 'pay_test_fnm1001', 1, 345.5, 'captured', 'idem_ord_sample_01', 'test_mode')
  `).run(order1Id, custId);

  db.prepare(`
    INSERT INTO reviews (id, order_id, customer_id, chef_id, food_item_id, rating, comment, chef_reply)
    VALUES ('rev_01', ?, ?, ?, 'dish_andhra_thali', 5, 'Tasted just like my grandmother''s lunch in Rajahmundry! The gongura pachadi and mudda pappu arrived piping hot in spill-proof steel-grade containers.', 'Thank you so much Ananya garu! Cooked with love.')
  `).run(order1Id, custId, chef1);

  // Sample active order currently in_transit via FoodNearMe Own Fleet
  db.prepare(`
    INSERT INTO orders (
      id, order_number, customer_id, chef_id, address_id, delivery_address_snapshot,
      status, food_subtotal, packaging_fee, delivery_fee, platform_fee, tax_amount,
      discount_amount, commission_percent, commission_amount, chef_net_earnings,
      total_amount, payment_method, payment_status
    ) VALUES (?, 'FNM-2026-1002', ?, ?, ?, ?, 'out_for_delivery', 260, 15, 34, 6, 13, 0, 12, 31.2, 228.8, 328, 'razorpay', 'paid')
  `).run(order2Id, custId, chef2, addr1, addrSnap);

  db.prepare(`
    INSERT INTO order_items (id, order_id, food_item_id, item_name, unit_price, quantity, line_total)
    VALUES ('oi_02', ?, 'dish_hyd_chicken_biryani', 'Homemade Hyderabadi Kacchi Chicken Dum Biryani', 260, 1, 260)
  `).run(order2Id);

  db.prepare(`
    INSERT INTO payments (id, order_id, customer_id, provider, provider_order_id, provider_payment_id, signature_verified, amount, status, idempotency_key, mode)
    VALUES ('pay_02', ?, ?, 'razorpay', 'order_test_fnm1002', 'pay_test_fnm1002', 1, 328, 'captured', 'idem_ord_sample_02', 'test_mode')
  `).run(order2Id, custId);

  const dOrder2 = "dord_sample_02";
  db.prepare(`
    INSERT INTO delivery_orders (
      id, order_id, provider_id, provider_code, external_delivery_id, status,
      dispatch_mode, attempt_number, quoted_fee, provider_cost, customer_delivery_fee_locked,
      rider_name, rider_phone_masked, rider_vehicle, rider_lat, rider_lng, eta_mins, is_active_attempt
    ) VALUES (?, ?, 'prov_own', 'foodnearme_own', 'FNM-OWN-1002', 'in_transit', 'auto', 1, 34, 28, 34, 'Ravi Kumar', '+91 ******0007', 'EV Scooter (TS07-EV-4829)', 17.4418, 78.3975, 11, 1)
  `).run(dOrder2, order2Id);

  db.prepare(`
    INSERT INTO delivery_assignments (
      id, delivery_order_id, order_id, delivery_partner_id, status, partner_payout,
      pickup_lat, pickup_lng, dropoff_lat, dropoff_lng, assigned_at, picked_up_at
    ) VALUES ('dass_02', ?, ?, ?, 'in_transit', 28, 17.4326, 78.4071, 17.4486, 78.3908, datetime('now', '-25 minutes'), datetime('now', '-10 minutes'))
  `).run(dOrder2, order2Id, dp1);

  const evInsert = db.prepare(`
    INSERT INTO delivery_events (id, delivery_order_id, order_id, provider_code, event_type, status, actor, message, latitude, longitude)
    VALUES (?, ?, ?, 'foodnearme_own', ?, ?, ?, ?, ?, ?)
  `);
  evInsert.run("dev_01", dOrder2, order2Id, "order_accepted", "accepted", "chef", "Begum's Hyderabadi Dastarkhwan accepted your order.", 17.4326, 78.4071);
  evInsert.run("dev_02", dOrder2, order2Id, "rider_assigned", "rider_assigned", "system", "FoodNearMe Delivery Partner Ravi Kumar assigned via Smart Allocation.", 17.4350, 78.4040);
  evInsert.run("dev_03", dOrder2, order2Id, "picked_up", "picked_up", "rider", "Hot handi picked up from Begum's kitchen.", 17.4326, 78.4071);
  evInsert.run("dev_04", dOrder2, order2Id, "in_transit", "in_transit", "rider", "Rider is on Jubilee Hills Road No. 36 heading toward Madhapur (ETA 11 mins).", 17.4418, 78.3975);

  // Sample Active Subscription
  db.prepare(`
    INSERT INTO subscriptions (
      id, customer_id, chef_id, plan_name, plan_type, meal_slot, dietary_type,
      meals_per_cycle, price, delivery_address_id, custom_preferences, seller_policy, status
    ) VALUES (
      'sub_sample_01', ?, ?, 'Monthly Andhra Homestyle Lunch Tiffin (26 Meals)',
      'monthly', 'lunch', 'veg', 26, 3699, ?, 'Less oil, extra gongura pachadi twice a week',
      'Pause up to 5 days per month with 12 hours prior notice. Cancel anytime with pro-rata wallet refund for remaining meals.',
      'active'
    )
  `).run(custId, chef1, addr1);

  // Sample Support Ticket
  db.prepare(`
    INSERT INTO support_tickets (id, ticket_number, user_id, order_id, category, subject, description, status)
    VALUES ('tkt_01', 'SUP-2026-401', ?, ?, 'delivery', 'Request eco-packaging note for subscription', 'Can we switch my weekday lunch subscription to reusable stainless steel dabba delivery next month?', 'open')
  `).run(custId, order1Id);
}
