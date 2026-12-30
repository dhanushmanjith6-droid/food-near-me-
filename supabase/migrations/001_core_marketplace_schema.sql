-- ============================================================================
-- FoodNearMe: 001 Core Marketplace Schema (PostgreSQL / Supabase)
-- Tagline: "Homemade Food, Just Around You."
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Helper trigger function for updated_at timestamps
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- 1. USERS
CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE,
  phone TEXT UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('customer', 'chef', 'delivery_partner', 'admin')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'pending')),
  preferred_language TEXT NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'te')),
  phone_verified BOOLEAN NOT NULL DEFAULT FALSE,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT users_contact_check CHECK (email IS NOT NULL OR phone IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_users_role ON public.users(role);
CREATE INDEX IF NOT EXISTS idx_users_status ON public.users(status);

-- 2. CUSTOMER PROFILES
CREATE TABLE IF NOT EXISTS public.customer_profiles (
  user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  dietary_preference TEXT NOT NULL DEFAULT 'all' CHECK (dietary_preference IN ('all', 'veg', 'non_veg', 'eggetarian', 'jain')),
  spice_preference TEXT NOT NULL DEFAULT 'medium' CHECK (spice_preference IN ('mild', 'medium', 'spicy')),
  favourite_cuisines TEXT[] NOT NULL DEFAULT ARRAY['Andhra', 'Hyderabadi', 'South Indian'],
  allergens TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  loyalty_points INTEGER NOT NULL DEFAULT 0 CHECK (loyalty_points >= 0),
  default_locality TEXT NOT NULL DEFAULT 'Madhapur, Hyderabad',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. CHEF PROFILES
CREATE TABLE IF NOT EXISTS public.chef_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  kitchen_name TEXT NOT NULL,
  kitchen_name_te TEXT,
  bio TEXT NOT NULL,
  bio_te TEXT,
  specialties TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  locality TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT 'Hyderabad',
  pincode TEXT NOT NULL,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  fssai_license_number TEXT,
  identity_doc_type TEXT CHECK (identity_doc_type IN ('aadhaar_masked', 'pan', 'voter_id', 'passport')),
  identity_doc_number_masked TEXT,
  kitchen_photo_urls TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'verified', 'rejected')),
  verification_notes TEXT,
  verified_by UUID REFERENCES public.users(id),
  verified_at TIMESTAMPTZ,
  is_accepting_orders BOOLEAN NOT NULL DEFAULT TRUE,
  avg_prep_time_mins INTEGER NOT NULL DEFAULT 30 CHECK (avg_prep_time_mins BETWEEN 10 AND 180),
  daily_order_limit INTEGER NOT NULL DEFAULT 40 CHECK (daily_order_limit > 0),
  rating_avg NUMERIC(3,2) NOT NULL DEFAULT 0.00 CHECK (rating_avg BETWEEN 0 AND 5),
  rating_count INTEGER NOT NULL DEFAULT 0 CHECK (rating_count >= 0),
  subscription_pause_policy TEXT NOT NULL DEFAULT 'Pause up to 5 days per month with 12 hours prior notice.',
  available_earnings NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (available_earnings >= 0),
  total_earnings NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (total_earnings >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chef_profiles_verification ON public.chef_profiles(verification_status);
CREATE INDEX IF NOT EXISTS idx_chef_profiles_locality ON public.chef_profiles(locality, city);

-- 4. DELIVERY PARTNERS
CREATE TABLE IF NOT EXISTS public.delivery_partners (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  vehicle_type TEXT NOT NULL CHECK (vehicle_type IN ('bike', 'scooter', 'bicycle', 'ev_scooter')),
  vehicle_number TEXT NOT NULL,
  driving_license_masked TEXT NOT NULL,
  identity_doc_masked TEXT NOT NULL,
  service_locality TEXT NOT NULL DEFAULT 'Madhapur, Hyderabad',
  verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'verified', 'rejected')),
  verified_by UUID REFERENCES public.users(id),
  verified_at TIMESTAMPTZ,
  is_online BOOLEAN NOT NULL DEFAULT FALSE,
  current_lat DOUBLE PRECISION,
  current_lng DOUBLE PRECISION,
  rating_avg NUMERIC(3,2) NOT NULL DEFAULT 4.80 CHECK (rating_avg BETWEEN 0 AND 5),
  completed_deliveries INTEGER NOT NULL DEFAULT 0 CHECK (completed_deliveries >= 0),
  available_earnings NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (available_earnings >= 0),
  total_earnings NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (total_earnings >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_delivery_partners_status ON public.delivery_partners(verification_status, is_online);

-- 5. FOOD CATEGORIES
CREATE TABLE IF NOT EXISTS public.food_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  name_te TEXT NOT NULL,
  icon TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

-- 6. FOOD ITEMS
CREATE TABLE IF NOT EXISTS public.food_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chef_id UUID NOT NULL REFERENCES public.chef_profiles(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES public.food_categories(id),
  name TEXT NOT NULL,
  name_te TEXT,
  description TEXT NOT NULL,
  description_te TEXT,
  cuisine TEXT NOT NULL,
  ingredients TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  dietary_type TEXT NOT NULL CHECK (dietary_type IN ('veg', 'non_veg', 'eggetarian', 'jain')),
  spice_level TEXT NOT NULL DEFAULT 'medium' CHECK (spice_level IN ('mild', 'medium', 'spicy')),
  price NUMERIC(10,2) NOT NULL CHECK (price > 0),
  serving_size TEXT NOT NULL DEFAULT '1 person (450g)',
  prep_time_mins INTEGER NOT NULL DEFAULT 25 CHECK (prep_time_mins BETWEEN 5 AND 180),
  daily_stock INTEGER NOT NULL DEFAULT 20 CHECK (daily_stock >= 0),
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  is_todays_special BOOLEAN NOT NULL DEFAULT FALSE,
  is_approved BOOLEAN NOT NULL DEFAULT TRUE,
  rating_avg NUMERIC(3,2) NOT NULL DEFAULT 0.00 CHECK (rating_avg BETWEEN 0 AND 5),
  rating_count INTEGER NOT NULL DEFAULT 0 CHECK (rating_count >= 0),
  order_count INTEGER NOT NULL DEFAULT 0 CHECK (order_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_food_items_chef ON public.food_items(chef_id);
CREATE INDEX IF NOT EXISTS idx_food_items_category ON public.food_items(category_id);
CREATE INDEX IF NOT EXISTS idx_food_items_available ON public.food_items(is_available, is_approved);
CREATE INDEX IF NOT EXISTS idx_food_items_price ON public.food_items(price);

-- 7. FOOD IMAGES
CREATE TABLE IF NOT EXISTS public.food_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  food_item_id UUID NOT NULL REFERENCES public.food_items(id) ON DELETE CASCADE,
  image_url TEXT NOT NULL,
  alt_text TEXT NOT NULL,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_food_images_item ON public.food_images(food_item_id);

-- 8. ADDRESSES
CREATE TABLE IF NOT EXISTS public.addresses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  label TEXT NOT NULL CHECK (label IN ('Home', 'Work', 'Other')),
  recipient_name TEXT NOT NULL,
  recipient_phone TEXT NOT NULL,
  line1 TEXT NOT NULL,
  landmark TEXT,
  locality TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT 'Hyderabad',
  pincode TEXT NOT NULL,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_addresses_user ON public.addresses(user_id);

-- 9. CARTS & 10. CART ITEMS
CREATE TABLE IF NOT EXISTS public.carts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  chef_id UUID REFERENCES public.chef_profiles(id),
  coupon_code TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.cart_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cart_id UUID NOT NULL REFERENCES public.carts(id) ON DELETE CASCADE,
  food_item_id UUID NOT NULL REFERENCES public.food_items(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL CHECK (quantity > 0 AND quantity <= 25),
  special_instructions TEXT,
  UNIQUE (cart_id, food_item_id)
);

-- 11. PLATFORM SETTINGS (Zero hardcoded commissions or fees)
CREATE TABLE IF NOT EXISTS public.platform_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  description TEXT NOT NULL,
  updated_by UUID REFERENCES public.users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. COUPONS
CREATE TABLE IF NOT EXISTS public.coupons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  discount_type TEXT NOT NULL CHECK (discount_type IN ('percent', 'flat')),
  discount_value NUMERIC(10,2) NOT NULL CHECK (discount_value > 0),
  min_order_amount NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (min_order_amount >= 0),
  max_discount_amount NUMERIC(10,2) NOT NULL DEFAULT 200 CHECK (max_discount_amount >= 0),
  usage_limit INTEGER NOT NULL DEFAULT 1000,
  usage_count INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  valid_until TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. ORDERS
CREATE TABLE IF NOT EXISTS public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number TEXT UNIQUE NOT NULL,
  customer_id UUID NOT NULL REFERENCES public.users(id),
  chef_id UUID NOT NULL REFERENCES public.chef_profiles(id),
  address_id UUID REFERENCES public.addresses(id),
  delivery_address_snapshot JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'placed' CHECK (status IN (
    'placed', 'chef_accepted', 'preparing', 'ready_for_pickup',
    'rider_assigned', 'reached_pickup', 'picked_up', 'out_for_delivery',
    'delivered', 'cancelled', 'rejected'
  )),
  scheduled_for TIMESTAMPTZ,
  special_notes TEXT,
  food_subtotal NUMERIC(10,2) NOT NULL CHECK (food_subtotal >= 0),
  packaging_fee NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (packaging_fee >= 0),
  delivery_fee NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0),
  platform_fee NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (platform_fee >= 0),
  tax_amount NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  discount_amount NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  coupon_code TEXT,
  commission_percent NUMERIC(5,2) NOT NULL CHECK (commission_percent BETWEEN 0 AND 50),
  commission_amount NUMERIC(10,2) NOT NULL CHECK (commission_amount >= 0),
  chef_net_earnings NUMERIC(10,2) NOT NULL CHECK (chef_net_earnings >= 0),
  total_amount NUMERIC(10,2) NOT NULL CHECK (total_amount >= 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('razorpay', 'cod')),
  payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending', 'paid', 'failed', 'refund_requested', 'refunded')),
  cancellation_reason TEXT,
  refund_status TEXT CHECK (refund_status IN ('none', 'requested', 'approved', 'processed', 'rejected')) DEFAULT 'none',
  refund_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_customer ON public.orders(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_chef ON public.orders(chef_id, status);
CREATE INDEX IF NOT EXISTS idx_orders_status ON public.orders(status);

-- 14. ORDER ITEMS
CREATE TABLE IF NOT EXISTS public.order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  food_item_id UUID NOT NULL REFERENCES public.food_items(id),
  item_name TEXT NOT NULL,
  unit_price NUMERIC(10,2) NOT NULL CHECK (unit_price > 0),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  line_total NUMERIC(10,2) NOT NULL CHECK (line_total > 0)
);

CREATE INDEX IF NOT EXISTS idx_order_items_order ON public.order_items(order_id);

-- 15. PAYMENTS (Single-charge protection via unique order + idempotency key)
CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID UNIQUE NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES public.users(id),
  provider TEXT NOT NULL CHECK (provider IN ('razorpay', 'cod')),
  provider_order_id TEXT UNIQUE,
  provider_payment_id TEXT UNIQUE,
  signature_verified BOOLEAN NOT NULL DEFAULT FALSE,
  amount NUMERIC(10,2) NOT NULL CHECK (amount >= 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'authorized', 'captured', 'cod_pending', 'cod_collected', 'failed', 'refund_requested', 'refunded')),
  idempotency_key TEXT UNIQUE NOT NULL,
  mode TEXT NOT NULL DEFAULT 'test_mode' CHECK (mode IN ('test_mode', 'live')),
  raw_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 16. SUBSCRIPTIONS
CREATE TABLE IF NOT EXISTS public.subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  chef_id UUID NOT NULL REFERENCES public.chef_profiles(id) ON DELETE CASCADE,
  plan_name TEXT NOT NULL,
  plan_type TEXT NOT NULL CHECK (plan_type IN ('daily', 'weekly', 'monthly', 'custom')),
  meal_slot TEXT NOT NULL CHECK (meal_slot IN ('breakfast', 'lunch', 'dinner', 'combo')),
  dietary_type TEXT NOT NULL CHECK (dietary_type IN ('veg', 'non_veg', 'eggetarian', 'jain')),
  meals_per_cycle INTEGER NOT NULL CHECK (meals_per_cycle > 0),
  price NUMERIC(10,2) NOT NULL CHECK (price > 0),
  delivery_address_id UUID REFERENCES public.addresses(id),
  custom_preferences TEXT,
  seller_policy TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'cancelled')),
  paused_until DATE,
  start_date DATE NOT NULL DEFAULT CURRENT_DATE,
  next_delivery_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_customer ON public.subscriptions(customer_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_chef ON public.subscriptions(chef_id);

-- 17. REVIEWS
CREATE TABLE IF NOT EXISTS public.reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  chef_id UUID NOT NULL REFERENCES public.chef_profiles(id) ON DELETE CASCADE,
  food_item_id UUID REFERENCES public.food_items(id),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT NOT NULL,
  chef_reply TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (order_id, customer_id)
);

-- 18. NOTIFICATIONS
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'order',
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  action_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user ON public.notifications(user_id, is_read, created_at DESC);

-- 19. SUPPORT TICKETS
CREATE TABLE IF NOT EXISTS public.support_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_number TEXT UNIQUE NOT NULL,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  order_id UUID REFERENCES public.orders(id),
  category TEXT NOT NULL CHECK (category IN ('order_issue', 'refund', 'delivery', 'quality', 'account', 'other')),
  subject TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
  admin_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 20. FAVOURITES & PAYOUT REQUESTS
CREATE TABLE IF NOT EXISTS public.favourites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('chef', 'dish')),
  target_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, target_type, target_id)
);

CREATE TABLE IF NOT EXISTS public.payout_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('chef', 'delivery_partner')),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  upi_or_bank_masked TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'paid', 'rejected')),
  processed_by UUID REFERENCES public.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
