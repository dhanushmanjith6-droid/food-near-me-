-- ============================================================================
-- FoodNearMe: 004 Seed Data (Indian Market — Hyderabad / Telugu & English)
-- ============================================================================

-- Configurable Platform Settings (Zero hardcoded commissions)
INSERT INTO public.platform_settings (key, value, description) VALUES
  ('commission_percent', '12', 'Default platform commission charged on food subtotal (%)'),
  ('platform_fee_inr', '6', 'Fixed platform convenience fee per order (INR)'),
  ('packaging_fee_inr', '15', 'Standard eco-friendly home kitchen packaging fee (INR)'),
  ('gst_percent', '5', 'Applicable GST tax rate on food & services (%)'),
  ('cod_enabled', 'true', 'Allow Cash on Delivery for eligible orders'),
  ('max_delivery_radius_km', '15', 'Maximum hyperlocal home-chef delivery radius (km)')
ON CONFLICT (key) DO NOTHING;

-- Food Categories (English + Telugu)
INSERT INTO public.food_categories (slug, name, name_te, icon, sort_order) VALUES
  ('andhra-meals', 'Andhra Meals & Thalis', 'ఆంధ్ర భోజనం & థాలీ', 'utensils', 1),
  ('biryani-pulao', 'Homemade Biryani & Pulao', 'ఇంటి బిర్యానీ & పులావ్', 'flame', 2),
  ('tiffin-breakfast', 'Tiffins & Breakfast', 'టిఫిన్లు & అల్పాహారం', 'sunrise', 3),
  ('north-indian', 'North Indian Home Tiffins', 'నార్త్ ఇండియన్ టిఫిన్', 'bowl', 4),
  ('healthy-diet', 'Millet & Healthy Bowls', 'సిరిధాన్యాలు & ఆరోగ్య భోజనం', 'salad', 5),
  ('sweets-snacks', 'Telugu Sweets & Pickles', 'పిండివంటలు & పచ్చళ్ళు', 'cookie', 6)
ON CONFLICT (slug) DO NOTHING;

-- Multi-Platform Delivery Providers
INSERT INTO public.delivery_providers (
  code, display_name, integration_type, approval_status, is_enabled, priority,
  reliability_score, avg_pickup_mins, base_fee, per_km_fee, max_radius_km,
  supports_live_tracking, webhook_endpoint_path, docs_setup_notes
) VALUES
  ('foodnearme_own', 'FoodNearMe Delivery Partners', 'own_fleet', 'live', TRUE, 10, 96.5, 8, 22.00, 6.00, 12.0, TRUE, '/api/delivery/webhooks/foodnearme_own', 'Native FoodNearMe verified rider network. Always active as primary or fallback fleet.'),
  ('shadowfax', 'Shadowfax Hyperlocal', 'hyperlocal_api', 'sandbox', TRUE, 20, 94.2, 11, 28.00, 7.50, 15.0, TRUE, '/api/delivery/webhooks/shadowfax', 'Configure Shadowfax Flash API token and HMAC webhook secret in Admin Delivery Control Panel.'),
  ('shiprocket_quick', 'Shiprocket Quick', 'hyperlocal_api', 'sandbox', TRUE, 25, 92.8, 12, 26.00, 7.00, 14.0, TRUE, '/api/delivery/webhooks/shiprocket_quick', 'Configure Shiprocket Quick bearer token and webhook signing secret in Admin Delivery Control Panel.'),
  ('ondc', 'ONDC Logistics Network', 'ondc_beckn', 'sandbox', TRUE, 30, 90.5, 14, 24.00, 6.50, 15.0, TRUE, '/api/delivery/webhooks/ondc', 'Configure ONDC Beckn Subscriber ID, Ed25519 signing key, and Gateway URL for live ONDC logistics.'),
  ('zomato', 'Zomato (Official Partner)', 'official_partner_placeholder', 'partner_approval_required', FALSE, 40, 95.0, 10, 32.00, 8.50, 10.0, TRUE, '/api/delivery/webhooks/zomato', 'Requires official approved Zomato enterprise/partner API agreement. Sandbox mode only in development.'),
  ('swiggy', 'Swiggy (Enterprise Partner)', 'official_partner_placeholder', 'partner_approval_required', FALSE, 45, 95.2, 10, 34.00, 8.50, 10.0, TRUE, '/api/delivery/webhooks/swiggy', 'Requires official approved Swiggy enterprise logistics partner onboarding. Sandbox mode only in development.')
ON CONFLICT (code) DO NOTHING;

-- Sample Active Coupons
INSERT INTO public.coupons (code, title, discount_type, discount_value, min_order_amount, max_discount_amount, valid_until) VALUES
  ('HOME50', 'Flat ₹50 off on first homemade order', 'flat', 50, 199, 50, NOW() + INTERVAL '180 days'),
  ('TELUGU20', '20% off on Andhra & Telugu Home Meals', 'percent', 20, 249, 120, NOW() + INTERVAL '180 days'),
  ('TIFFIN15', '15% off on Daily Tiffins & Subscriptions', 'percent', 15, 150, 100, NOW() + INTERVAL '180 days')
ON CONFLICT (code) DO NOTHING;
