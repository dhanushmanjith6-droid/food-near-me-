# FoodNearMe — *"Homemade Food, Just Around You."*

Full-stack Indian homemade food marketplace and unified multi-platform hyperlocal delivery orchestration platform built with **Next.js (App Router), TypeScript, Tailwind CSS, Supabase PostgreSQL + RLS + Storage, Razorpay, and Gemini AI (`@google/genai`)**.

## Key Capabilities
- **Four Role-Based Portals**: Customer Marketplace (`/`), Meal Subscriptions (`/subscriptions`), Live Order Tracking (`/orders/[id]`), Home Chef Seller Dashboard (`/chef`), Delivery Partner Portal (`/delivery`), and Admin & Multi-Platform Delivery Control Panel (`/admin`).
- **Indian Market + Bilingual UI**: English & తెలుగు (Telugu) live toggle, Warm Orange / Fresh Green / Cream White / Dark Charcoal design system with automatic and manual Light/Dark mode.
- **Zero-Config Local Persistence + Production Supabase Ready**: Runs immediately against a real relational SQLite mirror (`data/foodnearme.db` via Node's built-in `node:sqlite`) when Supabase credentials are absent, and ships complete PostgreSQL + RLS + Storage migrations in `supabase/migrations/`.
- **Multi-Platform Delivery Integration**: Modular adapters (`ZomatoAdapter`, `SwiggyAdapter`, `ShadowfaxAdapter`, `ShiprocketAdapter`, `ONDCAdapter`, `OwnDeliveryAdapter`), Smart Delivery Selection Engine, automatic fallback chains, AES-256-GCM encrypted credential storage, HMAC-verified idempotent webhooks, and single-charge payment protection.

## Demo Accounts (Pre-Seeded Real DB Auth)
| Role | Email | Password | Notes |
|---|---|---|---|
| **Customer** | `ananya@foodnearme.in` | `Customer@123` | Saved Madhapur & HITEC City addresses, sample live order & active subscription |
| **Verified Home Chef** | `lakshmi@foodnearme.in` | `Chef@123` | *Lakshmi's Andhra Inti Vanta* (FSSAI verified) |
| **Pending Home Chef** | `sujatha@foodnearme.in` | `Chef@123` | Pending Admin KYC/FSSAI approval |
| **Verified Delivery Partner** | `ravi.rider@foodnearme.in` | `Rider@123` | Online EV Scooter partner |
| **Administrator** | `admin@foodnearme.in` | `Admin@123` | Full governance & Multi-Platform Delivery Control Panel |

## Running Locally
```bash
npm install
npm run dev
```

## Running Automated Tests
```bash
npm test
```

## Production Deployment & Credentials Setup

1. **Copy Environment Variables**: Copy `.env.example` to `.env.local` and set strong random 64-hex secrets for `SESSION_SECRET` and `CREDENTIALS_ENCRYPTION_KEY`.
2. **Supabase PostgreSQL, Auth & Storage**:
   - Create a Supabase project and run the SQL migrations in `supabase/migrations/` in order (`001` → `004`).
   - Populate `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`.
3. **Razorpay Live Payments**:
   - Add `NEXT_PUBLIC_RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` (backend-only), and `RAZORPAY_WEBHOOK_SECRET`.
   - Register webhook endpoint: `https://<your-domain>/api/payments/webhook`.
4. **Google Gemini AI**:
   - Add `GEMINI_API_KEY` to activate live `@google/genai` (`gemini-helium`) recommendations, meal plans, and support chat.
5. **SMS/OTP & Email**:
   - Configure `MSG91_AUTH_KEY` / `MSG91_TEMPLATE_ID` and `RESEND_API_KEY` and set `SMS_PROVIDER=msg91`.
6. **Multi-Platform Delivery Providers**:
   - Open `/admin` → **Multi-Platform Delivery Hub** → **Configure Keys** (stored encrypted via AES-256-GCM in `provider_credentials`).
   - Register provider webhooks pointing to `/api/delivery/webhooks/{provider}` with matching HMAC secrets.
   - **Important**: Zomato and Swiggy adapters require official approved enterprise partner API agreements; in production (`APP_ENV_MODE=production`) without approved credentials they return `PARTNER_APPROVAL_REQUIRED` and never fabricate live bookings.
