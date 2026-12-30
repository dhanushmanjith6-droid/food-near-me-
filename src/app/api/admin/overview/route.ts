import { NextResponse } from "next/server";
import { AuthError, requireRole } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getPlatformSettings } from "@/lib/pricing";
import { listDeliveryProviders } from "@/lib/delivery/engine";

export async function GET() {
  try {
    await requireRole(["admin"]);
    const db = getDb();

    const userCounts = db
      .prepare("SELECT role, COUNT(*) as count FROM users GROUP BY role")
      .all() as Array<{ role: string; count: number }>;
    const roleMap = new Map(userCounts.map((r) => [r.role, r.count]));

    const revenueStats = db
      .prepare(
        `SELECT
           COUNT(*) as total_orders,
           COALESCE(SUM(CASE WHEN status != 'cancelled' AND status != 'rejected' THEN total_amount ELSE 0 END), 0) as gmv,
           COALESCE(SUM(CASE WHEN status != 'cancelled' AND status != 'rejected' THEN commission_amount ELSE 0 END), 0) as commission_revenue,
           COALESCE(SUM(CASE WHEN status != 'cancelled' AND status != 'rejected' THEN platform_fee ELSE 0 END), 0) as platform_fee_revenue,
           COALESCE(SUM(CASE WHEN status != 'cancelled' AND status != 'rejected' THEN delivery_fee ELSE 0 END), 0) as delivery_collected,
           SUM(CASE WHEN refund_status = 'requested' THEN 1 ELSE 0 END) as pending_refunds
         FROM orders`
      )
      .get() as Record<string, number>;

    const deliveryStats = db
      .prepare(
        `SELECT
           COUNT(*) as total_attempts,
           SUM(CASE WHEN is_active_attempt = 1 AND status NOT IN ('delivered','cancelled','failed','rejected') THEN 1 ELSE 0 END) as active_deliveries,
           SUM(CASE WHEN status IN ('failed','rejected') THEN 1 ELSE 0 END) as failed_deliveries,
           SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) as cancelled_deliveries,
           COALESCE(SUM(provider_cost), 0) as total_provider_cost
         FROM delivery_orders`
      )
      .get() as Record<string, number>;

    const users = db
      .prepare("SELECT id, email, phone, full_name, role, status, preferred_language, created_at FROM users ORDER BY created_at DESC LIMIT 60")
      .all();

    const chefs = db
      .prepare(
        `SELECT cp.*, u.full_name as owner_name, u.email, u.phone, u.status as account_status
         FROM chef_profiles cp JOIN users u ON u.id = cp.user_id
         ORDER BY CASE cp.verification_status WHEN 'pending' THEN 0 ELSE 1 END, cp.created_at DESC`
      )
      .all();

    const deliveryPartners = db
      .prepare(
        `SELECT dp.*, u.full_name, u.email, u.phone, u.status as account_status
         FROM delivery_partners dp JOIN users u ON u.id = dp.user_id
         ORDER BY CASE dp.verification_status WHEN 'pending' THEN 0 ELSE 1 END, dp.created_at DESC`
      )
      .all();

    const foodItems = db
      .prepare(
        `SELECT fi.id, fi.name, fi.cuisine, fi.dietary_type, fi.price, fi.is_available, fi.is_approved,
                cp.kitchen_name
         FROM food_items fi JOIN chef_profiles cp ON cp.id = fi.chef_id
         ORDER BY fi.created_at DESC`
      )
      .all();

    const orders = db
      .prepare(
        `SELECT o.*, u.full_name as customer_name, cp.kitchen_name,
                dord.id as delivery_order_id, dord.provider_code, dord.status as delivery_status,
                dord.external_delivery_id, dord.eta_mins, dord.provider_cost, dord.failure_reason,
                dord.attempt_number
         FROM orders o
         JOIN users u ON u.id = o.customer_id
         JOIN chef_profiles cp ON cp.id = o.chef_id
         LEFT JOIN delivery_orders dord ON dord.order_id = o.id AND dord.is_active_attempt = 1
         ORDER BY o.created_at DESC LIMIT 40`
      )
      .all();

    const payments = db
      .prepare(
        `SELECT p.*, o.order_number, u.full_name as customer_name
         FROM payments p
         JOIN orders o ON o.id = p.order_id
         JOIN users u ON u.id = p.customer_id
         ORDER BY p.created_at DESC LIMIT 40`
      )
      .all();

    const tickets = db
      .prepare(
        `SELECT st.*, u.full_name as user_name, o.order_number
         FROM support_tickets st
         JOIN users u ON u.id = st.user_id
         LEFT JOIN orders o ON o.id = st.order_id
         ORDER BY CASE st.status WHEN 'open' THEN 0 ELSE 1 END, st.created_at DESC`
      )
      .all();

    const coupons = db.prepare("SELECT * FROM coupons ORDER BY created_at DESC").all();

    const providers = listDeliveryProviders(true);
    const credentialHints = db
      .prepare("SELECT provider_id, environment, masked_hint, updated_at FROM provider_credentials")
      .all() as Array<{ provider_id: string; environment: string; masked_hint: string; updated_at: string }>;
    const credMap = new Map(credentialHints.map((c) => [c.provider_id, c]));

    const providerPerformance = db
      .prepare(
        `SELECT provider_code,
                COUNT(*) as total_dispatches,
                SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) as delivered_count,
                SUM(CASE WHEN status IN ('failed','rejected') THEN 1 ELSE 0 END) as failed_count,
                SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) as cancelled_count,
                COALESCE(ROUND(AVG(eta_mins), 1), 0) as avg_eta,
                COALESCE(ROUND(SUM(provider_cost), 2), 0) as total_cost
         FROM delivery_orders GROUP BY provider_code`
      )
      .all() as Array<Record<string, unknown>>;
    const perfMap = new Map(providerPerformance.map((p) => [String(p.provider_code), p]));

    const enrichedProviders = providers.map((p) => ({
      ...p,
      is_enabled: Boolean(p.is_enabled),
      credentialHint: credMap.get(p.id) ?? null,
      performance: perfMap.get(p.code) ?? {
        total_dispatches: 0,
        delivered_count: 0,
        failed_count: 0,
        cancelled_count: 0,
        avg_eta: 0,
        total_cost: 0,
      },
    }));

    const deliveryOrders = db
      .prepare(
        `SELECT dord.*, o.order_number, o.total_amount, cp.kitchen_name, dp.display_name as provider_name
         FROM delivery_orders dord
         JOIN orders o ON o.id = dord.order_id
         JOIN chef_profiles cp ON cp.id = o.chef_id
         JOIN delivery_providers dp ON dp.id = dord.provider_id
         ORDER BY dord.created_at DESC LIMIT 40`
      )
      .all();

    const webhooks = db
      .prepare("SELECT id, provider_code, idempotency_key, external_delivery_id, event_type, signature_valid, processing_status, received_at FROM delivery_webhooks ORDER BY received_at DESC LIMIT 25")
      .all();

    const auditLogs = db
      .prepare("SELECT * FROM delivery_audit_logs ORDER BY created_at DESC LIMIT 25")
      .all();

    return NextResponse.json({
      kpis: {
        totalCustomers: roleMap.get("customer") ?? 0,
        totalChefs: roleMap.get("chef") ?? 0,
        totalDeliveryPartners: roleMap.get("delivery_partner") ?? 0,
        pendingChefVerifications: (chefs as Array<{ verification_status: string }>).filter(
          (c) => c.verification_status === "pending"
        ).length,
        pendingRiderVerifications: (deliveryPartners as Array<{ verification_status: string }>).filter(
          (r) => r.verification_status === "pending"
        ).length,
        ...revenueStats,
        ...deliveryStats,
      },
      settings: getPlatformSettings(),
      users,
      chefs,
      deliveryPartners,
      foodItems,
      orders,
      payments,
      tickets,
      coupons,
      providers: enrichedProviders,
      deliveryOrders,
      webhooks,
      auditLogs,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
