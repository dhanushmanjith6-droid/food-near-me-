import fs from "node:fs";
import path from "node:path";

const REQUIRED_CORE_TABLES = [
  "users",
  "customer_profiles",
  "chef_profiles",
  "delivery_partners",
  "food_categories",
  "food_items",
  "food_images",
  "addresses",
  "carts",
  "cart_items",
  "orders",
  "order_items",
  "payments",
  "subscriptions",
  "reviews",
  "coupons",
  "notifications",
  "support_tickets",
  "delivery_assignments",
];

const REQUIRED_DELIVERY_TABLES = [
  "delivery_providers",
  "delivery_quotes",
  "delivery_orders",
  "delivery_events",
  "delivery_webhooks",
  "delivery_pricing",
  "provider_credentials",
  "delivery_assignments",
  "checkout_sessions",
  "otp_codes",
  "payment_reconciliation_logs",
];

const migDir = path.join(process.cwd(), "supabase", "migrations");
const allSql = fs
  .readdirSync(migDir)
  .sort()
  .map((f) => fs.readFileSync(path.join(migDir, f), "utf8"))
  .join("\n");

const allRequired = [...new Set([...REQUIRED_CORE_TABLES, ...REQUIRED_DELIVERY_TABLES])];
const missingTables = [];
const missingRls = [];

for (const table of allRequired) {
  const createPattern = new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table}\\b`, "i");
  const rlsPattern = new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY`, "i");
  if (!createPattern.test(allSql)) missingTables.push(table);
  if (!rlsPattern.test(allSql)) missingRls.push(table);
}

if (missingTables.length || missingRls.length) {
  console.error("Schema verification failed:", { missingTables, missingRls });
  process.exit(1);
}

console.log(`OK: All ${allRequired.length} required PostgreSQL tables & RLS policies verified in supabase/migrations/.`);
