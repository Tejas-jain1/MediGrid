# MediGrid 2.0 — Smart Medicine Inventory, Auth, Exchange & Real-Time Notification Network

**ENIGMA 2.0 Hackathon Project | Problem Statement ID: EN2-41**

MediGrid 2.0 upgrades the Essential Medicine Inventory & Expiry-Prevention Grid with full authentication, District Admin user verification, role-based access control (RBAC), PHC medicine requirement & surplus offer forms, exact formulation matching, a transactional PHC-to-PHC exchange workflow, and cross-device real-time notifications.

> **Scope Notice:** MediGrid is an administrative supply-chain and inventory-management platform. It does not perform medical diagnosis or generate patient prescriptions. Baseline forecasts on synthetic demo data are operational projections and are not clinically validated epidemiological models.

---

## Core Features Implemented

1. **Authentication & Account Lifecycle (`/login`, `/register`, `/forgot-password`, `/reset-password`)**
   - Secure login with email, password, show/hide toggle, remember me, and password reset.
   - Public PHC registration creates accounts in `PENDING` verification status (cannot self-grant `DISTRICT_ADMIN`).
   - Uses **Supabase Auth** when configured, or `crypto.scryptSync` salted password hashing + HMAC-SHA256 signed sessions in shared persistent demo mode.
2. **Role-Based Access Control (Enforced in Backend APIs & Supabase RLS)**
   - **PHC Admin (`PHC_ADMIN`)**: Manage own PHC inventory/batches, medicines, thresholds, post requirements/surplus, accept/reject/dispatch/receive exchanges, view own audit/transfer history.
   - **Pharmacist / Inventory Manager (`PHARMACIST`)**: Manage assigned PHC batches, view expiry/forecast alerts, post requirements/surplus, process exchanges.
   - **District Admin (`DISTRICT_ADMIN`)**: Authorized-district oversight, approve/reject/suspend PHC user registrations, approve policy-gated exchanges, view district analytics & audit logs.
3. **User Profile & Management (`/profile`, `/users`)**
   - View role/PHC verification status, update permitted profile details, change password, logout securely.
   - District Admin User Approval Management page with `Approve`, `Reject`, `Suspend`, `Reactivate`, and audit logging.
4. **Post Medicine Requirement (`/post-requirement`) & Post Surplus Offer (`/post-surplus`)**
   - Auto-populated PHC Name, PHC ID, and District from the verified user session.
   - Searchable medicine catalog, batch-level selection, safety-stock retention validation, expired-batch blocking, and Draft/Submit workflows.
5. **Exact Smart Matching Engine**
   - Matches requirements and surplus offers ONLY on exact medicine identity (or verified equivalent group) + matching strength, dosage form, compatible unit, non-expired batch, and available quantity. Supports partial fulfillment.
6. **Transactional PHC-to-PHC Exchange Workflow (`/exchange`)**
   - Full lifecycle: `MATCHED` → `REQUEST_SENT` → `ACCEPTED` (atomically reserves batch stock) → `APPROVAL_PENDING` → `APPROVED` → `DISPATCHED` → `RECEIVED` → `COMPLETED` (plus `REJECTED` / `CANCELLED` releasing reserved stock).
7. **Real-Time Cross-Device Notifications (`/notifications` + Topbar Bell + Toasts)**
   - Backed by Supabase `notifications` table + Supabase Realtime when configured, AND backend Server-Sent Events (`/api/notifications/stream`) + persistent shared store (`backend/data/medigrid-store.json`) + polling fallback so multiple browsers/devices connected to the same backend receive instant updates.
8. **Preserved Analytics & AI Modules (`/`, `/phcs`, `/inventory`, `/batches`, `/expiry`, `/forecasting`, `/redistribution`, `/reports`)**
   - Dashboard analytics, Recharts visualizations, Leaflet + OpenStreetMap PHC network map, FEFO expiry alerts, 7-day moving average shortage forecasting with seasonal surge scenarios, and backend-only Gemini AI explanations (`GEMINI_API_KEY`).

---

## Environment Variables

Copy `.env.example` or `backend/.env.example` to `backend/.env` (and root `.env` if using Vite `VITE_*` variables):

```env
PORT=5000
NODE_ENV=development
FRONTEND_ORIGIN=http://localhost:5173
ALLOWED_ORIGINS=http://localhost:5173,http://localhost:5174
REQUIRE_SUPABASE=false
SESSION_SECRET=medigrid-dev-session-secret-change-me

# Supabase (Optional — leave blank for Explicit Demo Mode)
SUPABASE_URL=
SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

# Frontend Supabase Realtime (Optional — place in root .env or frontend/.env)
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=

# Google Gemini API (Strictly Backend Only)
GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash
```

---

## Backend Architecture & API Endpoints

- **Controllers (`backend/src/controllers/`)**: `dashboardController`, `phcController`, `medicineController`, `batchController`, `expiryController`, `forecastController`, `redistributionController`, `notificationController`, `aiController`.
- **Services (`backend/src/services/`)**: `expiryService` (Expired / Critical <=30d / Warning 31-60d / Safe >60d), `forecastService` (7-day moving average + baseline/dengue/malaria/monsoon + zero-consumption & insufficient-history handling), `redistributionService`, `matchingService`, `exchangeService`, `geminiService` (grounded on DB-verified facts only).
- **Security Middleware (`backend/src/middleware/`)**: `authenticateUser`, `requireApprovedUser`, `requireRole` (`super_admin`, `phc_admin`, `inventory_manager`/`phc_staff`), `validateBody` (Zod schemas), and `apiLimiter` / `authLimiter` / `aiLimiter` (`express-rate-limit`), plus 100KB JSON body cap and strict CORS allowlist.

### Core Production REST Endpoints

- **Auth & Users**: `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`, `GET /api/users/pending`, `POST /api/users/:id/approve|reject|suspend|reactivate`
- **Dashboard**: `GET /api/dashboard`, `GET /api/dashboard/stats`, `GET /api/dashboard/alerts`, `GET /api/dashboard/stock-summary`
- **PHC Management**: `GET /api/phcs`, `GET /api/phcs/:id`, `GET /api/phcs/:id/inventory`, `POST /api/phcs`, `PATCH /api/phcs/:id`, `DELETE /api/phcs/:id`
- **Medicines & Batches**: `GET /api/medicines`, `GET /api/medicines/:id`, `POST /api/medicines`, `PATCH /api/medicines/:id`, `DELETE /api/medicines/:id`, `GET /api/batches`, `GET /api/batches/expiry`, `GET /api/batches/:id`, `POST /api/batches`, `PATCH /api/batches/:id` (supports atomic `delta` stock adjustment)
- **Expiry, Consumption & Forecasts**: `GET /api/expiry`, `GET /api/expiry/summary`, `GET /api/expiry/:batchId`, `GET /api/consumption`, `POST /api/consumption`, `GET /api/forecasts`, `GET /api/forecasts/:phcId/:medicineId`
- **Redistribution & Exchange**: `GET /api/redistributions`, `POST /api/redistributions/recommend`, `POST /api/redistributions/:id/approve`, `POST /api/redistributions/:id/reject`, `POST /api/redistributions/:id/execute`, `GET /api/redistributions/history`, plus `POST /api/redistributions/execute` & `POST /api/redistributions/dismiss`
- **Notifications & AI**: `GET /api/notifications`, `GET /api/notifications/stream`, `PATCH /api/notifications/:id/read`, `PATCH /api/notifications/read-all`, `POST /api/ai/explain`

---

## Supabase Configuration & Migrations

1. Create a Supabase project and open the **SQL Editor**.
2. Run [supabase/migrations/001_production_schema.sql](./supabase/migrations/001_production_schema.sql) (also mirrored with initial PHC/medicine seeds in [supabase/schema.sql](./supabase/schema.sql)).
   - Creates relational tables with UUID primary keys, constraints, indexes, `set_updated_at()` triggers, atomic PostgreSQL RPC functions (`adjust_batch_stock_atomic`, `execute_redistribution_transfer_atomic`), Row Level Security (RLS), and Realtime publications (`notifications`, `inventory_alerts`, `redistribution_transfers`).
3. Populate `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `GEMINI_API_KEY` in Vercel / `backend/.env`, plus `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` in frontend env.
4. Seed synthetic PHCs, medicines, batches, and 14-day consumption logs into live Supabase:
   ```bash
   npm --prefix backend run seed:supabase
   ```
5. Never expose `SUPABASE_SERVICE_ROLE_KEY` or `GEMINI_API_KEY` in frontend code or `VITE_*` variables.

---

## Demo Login Accounts (DEMO AUTH Mode Only)

When Supabase is not configured, MediGrid runs in **DEMO AUTH** mode with a clearly labelled demo Super Admin and PHC accounts (password for all demo accounts: `MediGrid@2026`):

| Role | PHC / Scope | Email | Approval Status |
| :--- | :--- | :--- | :--- |
| **Super Admin** (`super_admin`) | Central Command (All PHCs) | `superadmin@medigrid.demo` | `approved` |
| **PHC Admin** (`phc_admin`) | PHC Jaipur Central (`PHC-JPR`) | `admin.jaipur@medigrid.demo` | `approved` |
| **PHC Admin** (`phc_admin`) | PHC Ajmer Nodal (`PHC-AJM`) | `admin.ajmer@medigrid.demo` | `approved` |
| **PHC Staff / Pharmacist** (`phc_staff`) | PHC Jaipur Central (`PHC-JPR`) | `pharma.jaipur@medigrid.demo` | `approved` |
| **Pending Pharmacist** (`phc_staff`) | PHC Jaipur Central (`PHC-JPR`) | `pending.jaipur@medigrid.demo` | `pending` (for live approval demo) |
| **PHC Admin** (`phc_admin`) | Shivajinagar Urban PHC (`PHC-001`) | `admin.pune@medigrid.demo` | `approved` |

---

## Creating the First Super Admin in Production (SUPABASE AUTH Mode)

When `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` are configured in `backend/.env`:

1. Run [supabase/schema.sql](file:///c:/Users/ADMIN/OneDrive/Desktop/delulu/supabase/schema.sql) in the Supabase SQL Editor.
2. Run the server-side bootstrap script with your chosen admin credentials:
   ```bash
   BOOTSTRAP_ADMIN_EMAIL="admin@yourdomain.org" BOOTSTRAP_ADMIN_PASSWORD="StrongPassword123!" npm --prefix backend run bootstrap:admin
   ```
   *(On Windows PowerShell: `$env:BOOTSTRAP_ADMIN_EMAIL="admin@yourdomain.org"; $env:BOOTSTRAP_ADMIN_PASSWORD="StrongPassword123!"; npm --prefix backend run bootstrap:admin`)*
3. Sign in at `/login` (or click **"Administrator? Sign in here"**) to open `/admin/dashboard`.

> For a true cross-device demo in local demo mode, start the backend on one host and point both browsers/devices to that shared backend URL (a separate localhost instance on a second laptop will have a separate local file).

---

## Running Locally & Running Tests

```bash
npm install
npm run install:all
npm --prefix backend test
npm run build
npm run dev
```

- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:5000/api/health`
