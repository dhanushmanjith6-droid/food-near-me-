-- ============================================================================
-- FoodNearMe: 002 Multi-Platform Delivery Integration Schema (PostgreSQL)
-- Supports: Zomato, Swiggy, Shadowfax, Shiprocket Quick, ONDC, FoodNearMe Own
-- ============================================================================

-- 1. DELIVERY PROVIDERS
CREATE TABLE IF NOT EXISTS public.delivery_providers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL CHECK (code IN ('zomato', 'swiggy', 'shadowfax', 'shiprocket_quick', 'ondc', 'foodnearme_own')),
  display_name TEXT NOT NULL,
  integration_type TEXT NOT NULL CHECK (integration_type IN ('official_partner_placeholder', 'hyperlocal_api', 'ondc_beckn', 'own_fleet')),
  approval_status TEXT NOT NULL DEFAULT 'sandbox' CHECK (approval_status IN ('partner_approval_required', 'sandbox', 'live')),
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  priority INTEGER NOT NULL DEFAULT 50 CHECK (priority BETWEEN 1 AND 100),
  reliability_score NUMERIC(5,2) NOT NULL DEFAULT 92.00 CHECK (reliability_score BETWEEN 0 AND 100),
  avg_pickup_mins INTEGER NOT NULL DEFAULT 10,
  base_fee NUMERIC(10,2) NOT NULL DEFAULT 25.00 CHECK (base_fee >= 0),
  per_km_fee NUMERIC(10,2) NOT NULL DEFAULT 8.00 CHECK (per_km_fee >= 0),
  max_radius_km NUMERIC(6,2) NOT NULL DEFAULT 12.00 CHECK (max_radius_km > 0),
  supports_live_tracking BOOLEAN NOT NULL DEFAULT TRUE,
  webhook_endpoint_path TEXT NOT NULL,
  docs_setup_notes TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. PROVIDER CREDENTIALS (AES-256-GCM Encrypted Backend Vault — Never Exposed to Client)
CREATE TABLE IF NOT EXISTS public.provider_credentials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id UUID NOT NULL REFERENCES public.delivery_providers(id) ON DELETE CASCADE,
  environment TEXT NOT NULL DEFAULT 'sandbox' CHECK (environment IN ('sandbox', 'production')),
  encrypted_payload TEXT NOT NULL,
  iv_hex TEXT NOT NULL,
  auth_tag_hex TEXT NOT NULL,
  webhook_secret_encrypted TEXT,
  webhook_iv_hex TEXT,
  webhook_auth_tag_hex TEXT,
  masked_hint TEXT NOT NULL,
  updated_by UUID REFERENCES public.users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider_id, environment)
);

-- 3. DELIVERY PRICING RULES
CREATE TABLE IF NOT EXISTS public.delivery_pricing (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id UUID NOT NULL REFERENCES public.delivery_providers(id) ON DELETE CASCADE,
  zone_name TEXT NOT NULL DEFAULT 'Hyderabad Metro',
  base_fee NUMERIC(10,2) NOT NULL DEFAULT 25.00 CHECK (base_fee >= 0),
  per_km_fee NUMERIC(10,2) NOT NULL DEFAULT 8.00 CHECK (per_km_fee >= 0),
  surge_multiplier NUMERIC(4,2) NOT NULL DEFAULT 1.00 CHECK (surge_multiplier BETWEEN 1.00 AND 3.00),
  free_delivery_threshold NUMERIC(10,2) NOT NULL DEFAULT 499.00,
  delivery_commission_percent NUMERIC(5,2) NOT NULL DEFAULT 5.00 CHECK (delivery_commission_percent BETWEEN 0 AND 30),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. DELIVERY QUOTES
CREATE TABLE IF NOT EXISTS public.delivery_quotes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID REFERENCES public.orders(id) ON DELETE CASCADE,
  provider_id UUID NOT NULL REFERENCES public.delivery_providers(id),
  provider_code TEXT NOT NULL,
  distance_km NUMERIC(6,2) NOT NULL CHECK (distance_km >= 0),
  estimated_pickup_mins INTEGER NOT NULL,
  estimated_delivery_mins INTEGER NOT NULL,
  quoted_fee NUMERIC(10,2) NOT NULL CHECK (quoted_fee >= 0),
  calculated_score NUMERIC(6,2) NOT NULL DEFAULT 0,
  is_serviceable BOOLEAN NOT NULL DEFAULT TRUE,
  unavailable_reason TEXT,
  is_sandbox_quote BOOLEAN NOT NULL DEFAULT TRUE,
  quote_token TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_delivery_quotes_order ON public.delivery_quotes(order_id);

-- 5. DELIVERY ORDERS
CREATE TABLE IF NOT EXISTS public.delivery_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  provider_id UUID NOT NULL REFERENCES public.delivery_providers(id),
  provider_code TEXT NOT NULL,
  external_delivery_id TEXT,
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN (
    'quoting', 'requested', 'accepted', 'rider_assigned',
    'reached_pickup', 'picked_up', 'in_transit', 'delivered',
    'cancelled', 'failed', 'rejected'
  )),
  dispatch_mode TEXT NOT NULL DEFAULT 'auto' CHECK (dispatch_mode IN ('auto', 'manual', 'fallback')),
  attempt_number INTEGER NOT NULL DEFAULT 1 CHECK (attempt_number >= 1),
  quoted_fee NUMERIC(10,2) NOT NULL DEFAULT 0,
  provider_cost NUMERIC(10,2) NOT NULL DEFAULT 0,
  customer_delivery_fee_locked NUMERIC(10,2) NOT NULL DEFAULT 0,
  rider_name TEXT,
  rider_phone_masked TEXT,
  rider_vehicle TEXT,
  rider_lat DOUBLE PRECISION,
  rider_lng DOUBLE PRECISION,
  eta_mins INTEGER,
  tracking_url TEXT,
  failure_reason TEXT,
  is_active_attempt BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_delivery_orders_order ON public.delivery_orders(order_id, is_active_attempt);
CREATE INDEX IF NOT EXISTS idx_delivery_orders_status ON public.delivery_orders(status);
CREATE INDEX IF NOT EXISTS idx_delivery_orders_external ON public.delivery_orders(external_delivery_id);

-- 6. DELIVERY ASSIGNMENTS (FoodNearMe Own Delivery Partners)
CREATE TABLE IF NOT EXISTS public.delivery_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_order_id UUID NOT NULL REFERENCES public.delivery_orders(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  delivery_partner_id UUID REFERENCES public.delivery_partners(id),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'reached_pickup', 'picked_up', 'in_transit', 'delivered', 'cancelled')),
  partner_payout NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (partner_payout >= 0),
  pickup_lat DOUBLE PRECISION NOT NULL,
  pickup_lng DOUBLE PRECISION NOT NULL,
  dropoff_lat DOUBLE PRECISION NOT NULL,
  dropoff_lng DOUBLE PRECISION NOT NULL,
  assigned_at TIMESTAMPTZ,
  picked_up_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_delivery_assignments_partner ON public.delivery_assignments(delivery_partner_id, status);

-- 7. DELIVERY EVENTS (Canonical Tracking Timeline)
CREATE TABLE IF NOT EXISTS public.delivery_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_order_id UUID NOT NULL REFERENCES public.delivery_orders(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  provider_code TEXT NOT NULL,
  event_type TEXT NOT NULL,
  status TEXT NOT NULL,
  actor TEXT NOT NULL CHECK (actor IN ('provider_webhook', 'system', 'chef', 'rider', 'admin')),
  message TEXT NOT NULL,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_delivery_events_order ON public.delivery_events(order_id, created_at ASC);

-- 8. DELIVERY WEBHOOKS (Signature Verification, Idempotency & Retry Log)
CREATE TABLE IF NOT EXISTS public.delivery_webhooks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_code TEXT NOT NULL,
  idempotency_key TEXT UNIQUE NOT NULL,
  external_delivery_id TEXT,
  event_type TEXT NOT NULL,
  signature_header TEXT,
  signature_valid BOOLEAN NOT NULL DEFAULT FALSE,
  processing_status TEXT NOT NULL CHECK (processing_status IN ('processed', 'duplicate_ignored', 'rejected_signature', 'failed', 'retry_scheduled')),
  retry_count INTEGER NOT NULL DEFAULT 0,
  payload_hash TEXT NOT NULL,
  raw_payload JSONB NOT NULL,
  error_message TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_delivery_webhooks_provider ON public.delivery_webhooks(provider_code, received_at DESC);

-- 9. DELIVERY AUDIT LOGS
CREATE TABLE IF NOT EXISTS public.delivery_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES public.users(id),
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
