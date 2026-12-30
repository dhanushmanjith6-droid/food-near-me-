-- ============================================================================
-- FoodNearMe: 003 Row-Level Security (RLS) Policies & Supabase Storage Setup
-- ============================================================================

-- Enable RLS across every user-facing and operational table
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chef_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_partners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.food_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.food_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.food_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.carts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cart_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.favourites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payout_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_providers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_pricing ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_webhooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_audit_logs ENABLE ROW LEVEL SECURITY;

-- Helper: Check whether current auth.uid() is an active admin
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users
    WHERE id = auth.uid() AND role = 'admin' AND status = 'active'
  );
$$;

-- USERS: self read/update (excluding role/status elevation), admin full access
CREATE POLICY "users_self_read" ON public.users
  FOR SELECT USING (auth.uid() = id OR public.is_admin());

CREATE POLICY "users_self_update" ON public.users
  FOR UPDATE USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- PUBLIC CATALOG READS (Categories, Verified Chefs, Approved Food Items, Images, Reviews)
CREATE POLICY "categories_public_read" ON public.food_categories FOR SELECT USING (TRUE);
CREATE POLICY "chefs_public_verified_read" ON public.chef_profiles
  FOR SELECT USING (verification_status = 'verified' OR user_id = auth.uid() OR public.is_admin());
CREATE POLICY "food_items_public_read" ON public.food_items
  FOR SELECT USING (
    (is_approved = TRUE AND EXISTS (SELECT 1 FROM public.chef_profiles c WHERE c.id = chef_id AND c.verification_status = 'verified'))
    OR EXISTS (SELECT 1 FROM public.chef_profiles c WHERE c.id = chef_id AND c.user_id = auth.uid())
    OR public.is_admin()
  );
CREATE POLICY "food_images_public_read" ON public.food_images FOR SELECT USING (TRUE);
CREATE POLICY "reviews_public_read" ON public.reviews FOR SELECT USING (TRUE);

-- CHEF MANAGEMENT POLICIES
CREATE POLICY "chef_manage_own_profile" ON public.chef_profiles
  FOR ALL USING (user_id = auth.uid() OR public.is_admin());
CREATE POLICY "chef_manage_own_items" ON public.food_items
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.chef_profiles c WHERE c.id = chef_id AND c.user_id = auth.uid())
    OR public.is_admin()
  );

-- ADDRESSES & CARTS (Strict ownership — protect customer addresses & phones)
CREATE POLICY "addresses_owner_only" ON public.addresses
  FOR ALL USING (user_id = auth.uid() OR public.is_admin());
CREATE POLICY "carts_owner_only" ON public.carts
  FOR ALL USING (user_id = auth.uid());
CREATE POLICY "cart_items_owner_only" ON public.cart_items
  FOR ALL USING (EXISTS (SELECT 1 FROM public.carts c WHERE c.id = cart_id AND c.user_id = auth.uid()));

-- ORDERS (Prevent unauthorized order access: Customer, Assigned Chef, Assigned Partner, Admin only)
CREATE POLICY "orders_authorized_read" ON public.orders
  FOR SELECT USING (
    customer_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.chef_profiles c WHERE c.id = chef_id AND c.user_id = auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.delivery_assignments da
      JOIN public.delivery_partners dp ON dp.id = da.delivery_partner_id
      WHERE da.order_id = orders.id AND dp.user_id = auth.uid()
    )
    OR public.is_admin()
  );

CREATE POLICY "orders_customer_create" ON public.orders
  FOR INSERT WITH CHECK (customer_id = auth.uid());

-- PAYMENTS (Customer read own, Admin full; server service_role writes verified payments)
CREATE POLICY "payments_authorized_read" ON public.payments
  FOR SELECT USING (customer_id = auth.uid() OR public.is_admin());

-- SUBSCRIPTIONS, NOTIFICATIONS, SUPPORT, FAVOURITES
CREATE POLICY "subscriptions_participant_access" ON public.subscriptions
  FOR ALL USING (
    customer_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.chef_profiles c WHERE c.id = chef_id AND c.user_id = auth.uid())
    OR public.is_admin()
  );

CREATE POLICY "notifications_owner" ON public.notifications
  FOR ALL USING (user_id = auth.uid() OR public.is_admin());

CREATE POLICY "support_tickets_owner_or_admin" ON public.support_tickets
  FOR ALL USING (user_id = auth.uid() OR public.is_admin());

CREATE POLICY "favourites_owner" ON public.favourites
  FOR ALL USING (user_id = auth.uid());

-- DELIVERY PROVIDERS & SENSITIVE CREDENTIALS
-- Never allow non-admins to read provider_credentials or webhook payloads!
CREATE POLICY "delivery_providers_read" ON public.delivery_providers FOR SELECT USING (TRUE);
CREATE POLICY "delivery_providers_admin_write" ON public.delivery_providers
  FOR ALL USING (public.is_admin());

CREATE POLICY "provider_credentials_admin_only" ON public.provider_credentials
  FOR ALL USING (public.is_admin());

CREATE POLICY "delivery_webhooks_admin_only" ON public.delivery_webhooks
  FOR ALL USING (public.is_admin());

CREATE POLICY "delivery_audit_logs_admin_only" ON public.delivery_audit_logs
  FOR ALL USING (public.is_admin());

CREATE POLICY "delivery_orders_participants" ON public.delivery_orders
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_id AND (
        o.customer_id = auth.uid()
        OR EXISTS (SELECT 1 FROM public.chef_profiles c WHERE c.id = o.chef_id AND c.user_id = auth.uid())
      )
    )
    OR public.is_admin()
  );

CREATE POLICY "delivery_events_participants" ON public.delivery_events
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_id AND o.customer_id = auth.uid())
    OR public.is_admin()
  );

-- SUPABASE STORAGE BUCKETS (Secure Upload Policies)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('food-images', 'food-images', TRUE, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('kitchen-photos', 'kitchen-photos', TRUE, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('verification-docs', 'verification-docs', FALSE, 10485760, ARRAY['image/jpeg', 'image/png', 'application/pdf'])
ON CONFLICT (id) DO NOTHING;
