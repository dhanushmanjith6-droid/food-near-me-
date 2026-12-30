-- ============================================================================
-- FoodNearMe: 005 Transactional Checkout, Public Chef View & Production Hardening
-- ============================================================================

-- 1. STRICT PUBLIC CHEF VIEW (Never exposes KYC/ID docs, earnings, or user_id)
CREATE OR REPLACE VIEW public.public_verified_chefs AS
SELECT
  cp.id,
  cp.kitchen_name,
  cp.kitchen_name_te,
  cp.bio,
  cp.bio_te,
  cp.specialties,
  cp.locality,
  cp.city,
  cp.latitude,
  cp.longitude,
  cp.kitchen_photo_urls,
  cp.is_accepting_orders,
  cp.avg_prep_time_mins,
  cp.rating_avg,
  cp.rating_count,
  cp.subscription_pause_policy,
  (cp.fssai_license_number IS NOT NULL AND length(trim(cp.fssai_license_number)) > 0) AS fssai_verified,
  u.full_name AS chef_display_name
FROM public.chef_profiles cp
JOIN public.users u ON u.id = cp.user_id
WHERE cp.verification_status = 'verified' AND u.status = 'active';

-- 2. HARDENED OTP STORAGE (Hashed OTP codes + attempt throttling; backend-only RLS)
CREATE TABLE IF NOT EXISTS public.otp_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contact TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'login',
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 5,
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_otp_codes_contact ON public.otp_codes(contact, created_at DESC);
ALTER TABLE public.otp_codes ENABLE ROW LEVEL SECURITY;

-- 3. PRE-PAYMENT CHECKOUT SESSIONS (Orders are NEVER created before payment confirms)
CREATE TABLE IF NOT EXISTS public.checkout_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key TEXT UNIQUE NOT NULL,
  customer_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  chef_id UUID NOT NULL REFERENCES public.chef_profiles(id),
  address_id UUID REFERENCES public.addresses(id),
  address_snapshot JSONB NOT NULL,
  items_snapshot JSONB NOT NULL,
  pricing_snapshot JSONB NOT NULL,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('razorpay', 'cod')),
  preferred_delivery_provider TEXT,
  scheduled_for TIMESTAMPTZ,
  special_notes TEXT,
  provider_order_id TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'awaiting_payment' CHECK (
    status IN ('awaiting_payment', 'completed', 'expired', 'failed', 'cancelled')
  ),
  converted_order_id UUID UNIQUE REFERENCES public.orders(id),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_checkout_sessions_customer ON public.checkout_sessions(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_checkout_sessions_provider_order ON public.checkout_sessions(provider_order_id);
ALTER TABLE public.checkout_sessions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "checkout_sessions_owner_or_admin" ON public.checkout_sessions
  FOR SELECT USING (customer_id = auth.uid() OR public.is_admin());

-- 4. PAYMENT RECONCILIATION AUDIT LOGS
CREATE TABLE IF NOT EXISTS public.payment_reconciliation_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  checkout_session_id UUID REFERENCES public.checkout_sessions(id) ON DELETE SET NULL,
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  provider_order_id TEXT NOT NULL,
  provider_payment_id TEXT,
  action TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('reconciled_created', 'already_converted', 'still_pending', 'failed')),
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.payment_reconciliation_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "payment_reconciliation_admin_only" ON public.payment_reconciliation_logs
  FOR ALL USING (public.is_admin());

-- 5. ATOMIC TRANSACTIONAL CHECKOUT CONVERSION RPC (PostgreSQL)
-- Locks checkout_session with FOR UPDATE so concurrent verify + webhook calls
-- are 100% idempotent and never create duplicate orders or double-decrement stock.
CREATE OR REPLACE FUNCTION public.complete_checkout_session(
  p_session_id UUID,
  p_order_number TEXT,
  p_provider_payment_id TEXT,
  p_payment_mode TEXT DEFAULT 'live'
)
RETURNS TABLE(order_id UUID, order_number TEXT, already_converted BOOLEAN)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_session public.checkout_sessions%ROWTYPE;
  v_order_id UUID;
  v_item JSONB;
  v_qty INTEGER;
  v_food_id UUID;
  v_stock INTEGER;
  v_chef_user_id UUID;
  v_pricing JSONB;
BEGIN
  SELECT * INTO v_session
  FROM public.checkout_sessions
  WHERE id = p_session_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Checkout session not found';
  END IF;

  IF v_session.converted_order_id IS NOT NULL THEN
    SELECT o.id, o.order_number INTO v_order_id, order_number
    FROM public.orders o WHERE o.id = v_session.converted_order_id;
    RETURN QUERY SELECT v_order_id, order_number, TRUE;
    RETURN;
  END IF;

  IF v_session.status IN ('cancelled', 'expired') THEN
    RAISE EXCEPTION 'Checkout session is no longer active (%)', v_session.status;
  END IF;

  -- Validate & decrement daily stock atomically for every cart item
  FOR v_item IN SELECT * FROM jsonb_array_elements(v_session.items_snapshot)
  LOOP
    v_food_id := (v_item->>'food_item_id')::UUID;
    v_qty := (v_item->>'quantity')::INTEGER;
    SELECT daily_stock INTO v_stock FROM public.food_items WHERE id = v_food_id FOR UPDATE;
    IF v_stock IS NULL OR v_stock < v_qty THEN
      RAISE EXCEPTION 'Insufficient daily stock for dish %', (v_item->>'name');
    END IF;
    UPDATE public.food_items
    SET daily_stock = daily_stock - v_qty,
        order_count = order_count + v_qty,
        updated_at = NOW()
    WHERE id = v_food_id;
  END LOOP;

  v_pricing := v_session.pricing_snapshot;

  INSERT INTO public.orders (
    order_number, customer_id, chef_id, address_id, delivery_address_snapshot,
    status, scheduled_for, special_notes,
    food_subtotal, packaging_fee, delivery_fee, platform_fee, tax_amount,
    discount_amount, coupon_code, commission_percent, commission_amount,
    chef_net_earnings, total_amount, payment_method, payment_status
  ) VALUES (
    p_order_number,
    v_session.customer_id,
    v_session.chef_id,
    v_session.address_id,
    v_session.address_snapshot,
    'placed',
    v_session.scheduled_for,
    v_session.special_notes,
    (v_pricing->>'foodSubtotal')::NUMERIC,
    (v_pricing->>'packagingFee')::NUMERIC,
    (v_pricing->>'deliveryFee')::NUMERIC,
    (v_pricing->>'platformFee')::NUMERIC,
    (v_pricing->>'taxAmount')::NUMERIC,
    (v_pricing->>'discountAmount')::NUMERIC,
    NULLIF(v_pricing->>'appliedCouponCode', ''),
    (v_pricing->>'commissionPercent')::NUMERIC,
    (v_pricing->>'commissionAmount')::NUMERIC,
    (v_pricing->>'chefNetEarnings')::NUMERIC,
    (v_pricing->>'totalAmount')::NUMERIC,
    v_session.payment_method,
    CASE WHEN v_session.payment_method = 'cod' THEN 'pending' ELSE 'paid' END
  ) RETURNING id INTO v_order_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(v_session.items_snapshot)
  LOOP
    INSERT INTO public.order_items (order_id, food_item_id, item_name, unit_price, quantity, line_total)
    VALUES (
      v_order_id,
      (v_item->>'food_item_id')::UUID,
      v_item->>'name',
      (v_item->>'price')::NUMERIC,
      (v_item->>'quantity')::INTEGER,
      ((v_item->>'price')::NUMERIC * (v_item->>'quantity')::INTEGER)
    );
  END LOOP;

  INSERT INTO public.payments (
    order_id, customer_id, provider, provider_order_id, provider_payment_id,
    signature_verified, amount, currency, status, idempotency_key, mode
  ) VALUES (
    v_order_id,
    v_session.customer_id,
    v_session.payment_method,
    v_session.provider_order_id,
    p_provider_payment_id,
    TRUE,
    (v_pricing->>'totalAmount')::NUMERIC,
    'INR',
    CASE WHEN v_session.payment_method = 'cod' THEN 'cod_pending' ELSE 'captured' END,
    'pay_session_' || v_session.id::TEXT,
    p_payment_mode
  );

  IF NULLIF(v_pricing->>'appliedCouponCode', '') IS NOT NULL THEN
    UPDATE public.coupons
    SET usage_count = usage_count + 1
    WHERE code = v_pricing->>'appliedCouponCode';
  END IF;

  UPDATE public.checkout_sessions
  SET status = 'completed', converted_order_id = v_order_id, updated_at = NOW()
  WHERE id = v_session.id;

  DELETE FROM public.cart_items
  WHERE cart_id IN (SELECT id FROM public.carts WHERE user_id = v_session.customer_id);
  UPDATE public.carts SET chef_id = NULL, coupon_code = NULL, updated_at = NOW()
  WHERE user_id = v_session.customer_id;

  SELECT user_id INTO v_chef_user_id FROM public.chef_profiles WHERE id = v_session.chef_id;
  IF v_chef_user_id IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, title, message, category, action_url)
    VALUES (
      v_chef_user_id,
      'New Confirmed Order ' || p_order_number,
      'Paid/confirmed order received worth INR ' || (v_pricing->>'foodSubtotal'),
      'order',
      '/chef'
    );
  END IF;

  RETURN QUERY SELECT v_order_id, p_order_number, FALSE;
END;
$$;
