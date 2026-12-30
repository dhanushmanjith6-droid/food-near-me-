# FoodNearMe — Production Deployment & Credentials Runbook

## 1. Environment Variables (`.env.local` / Vercel / Cloud Run)
Copy `.env.example` and configure:
- `APP_ENV_MODE=production` (activates strict partner credential enforcement so Zomato & Swiggy refuse unapproved bookings instead of returning sandbox quotes)
- `SESSION_SECRET`: 64-char random hex (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`)
- `CREDENTIALS_ENCRYPTION_KEY`: 64-char random hex used for AES-256-GCM encryption of `provider_credentials`

## 2. Supabase Database, Auth, Storage & RLS
1. Create a Supabase project in Mumbai (`ap-south-1`) for low latency across Hyderabad & India.
2. Execute SQL migrations sequentially via Supabase SQL Editor or CLI:
   - `supabase/migrations/001_core_marketplace_schema.sql`
   - `supabase/migrations/002_multi_provider_delivery_schema.sql`
   - `supabase/migrations/003_rls_policies_and_storage.sql`
   - `supabase/migrations/004_seed_indian_marketplace.sql`
   - `supabase/migrations/005_transactional_checkout_and_production_hardening.sql` (strict `public_verified_chefs` view, hashed `otp_codes`, `checkout_sessions`, `payment_reconciliation_logs`, and atomic PL/pgSQL `complete_checkout_session` RPC)
3. Verify RLS is enabled across all 30+ tables and that `provider_credentials`, `delivery_webhooks`, `delivery_audit_logs`, `otp_codes`, and `payment_reconciliation_logs` are restricted to `is_admin()` / `service_role`.
4. Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`. Note: Production (`APP_ENV_MODE=production` / `NODE_ENV=production`) strictly requires Supabase PostgreSQL, strong `>= 32`-character random `SESSION_SECRET` & `CREDENTIALS_ENCRYPTION_KEY`, and real SMS/Email OTP credentials (`MSG91`, `Twilio`, or `Resend`) — demo account seeding and OTP previews are automatically disabled in production.

## 3. Razorpay Production Payments & Webhooks
1. Generate Live API keys in Razorpay Dashboard → Settings → API Keys.
2. Set `NEXT_PUBLIC_RAZORPAY_KEY_ID` and server-only `RAZORPAY_KEY_SECRET` (never prefix with `NEXT_PUBLIC_`).
3. Create a Webhook in Razorpay pointing to `https://<your-domain>/api/payments/webhook` subscribed to `payment.captured`, `payment.failed`, and `refund.processed`. Set `RAZORPAY_WEBHOOK_SECRET`.

## 4. Multi-Platform Delivery Provider Onboarding
| Provider | Webhook Endpoint | Production Requirement |
|---|---|---|
| **FoodNearMe Own Fleet** | `/api/delivery/webhooks/foodnearme_own` | Built-in; approve riders via `/admin` → Verifications |
| **Shadowfax Hyperlocal** | `/api/delivery/webhooks/shadowfax` | Add Shadowfax Flash API token + HMAC webhook secret in `/admin` → Delivery Hub |
| **Shiprocket Quick** | `/api/delivery/webhooks/shiprocket_quick` | Add Shiprocket Quick bearer token + HMAC webhook secret in `/admin` → Delivery Hub |
| **ONDC Logistics** | `/api/delivery/webhooks/ondc` | Register Beckn BAP Subscriber ID, Ed25519 signing key & gateway URL |
| **Zomato (Official Partner)** | `/api/delivery/webhooks/zomato` | Requires approved official Zomato enterprise partner API agreement |
| **Swiggy (Enterprise Partner)** | `/api/delivery/webhooks/swiggy` | Requires approved official Swiggy enterprise logistics partner onboarding |

### Webhook Signature Header
External webhooks sign the raw JSON request body using HMAC-SHA256 with the provider's configured `webhookSecret` and pass the hex digest in `x-foodnearme-signature` (or `x-webhook-signature`). Duplicate deliveries carrying the same `idempotencyKey` are ignored idempotently with HTTP 200.

## 5. Google Gemini AI & Maps
- Set `GEMINI_API_KEY` to enable live `@google/genai` (`gemini-helium`) recommendations, meal planner summaries, and support chat.
- Set `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` for embedded maps alongside the built-in Google Maps two-wheeler navigation deep-links.

## 6. Build & Pre-Flight Checks
```bash
npm run typecheck
npm test
npm run build
```
