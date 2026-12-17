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
SESSION_SECRET=medigrid-dev-session-secret-change-me

# Supabase (Optional — leave blank for Shared Persistent Demo Store)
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

## Supabase Configuration & Migrations

1. Create a Supabase project and open the **SQL Editor**.
2. Run the full schema and seed script in [supabase/schema.sql](file:///c:/Users/ADMIN/OneDrive/Desktop/delulu/supabase/schema.sql).
   - Creates/updates: `phcs`, `medicines`, `batches`, `consumption_history`, `transfer_logs`, `profiles`, `phc_users`, `user_approvals`, `medicine_requirements`, `surplus_offers`, `medicine_matches`, `exchange_connections`, `notifications`, `audit_logs`.
   - Enables Supabase Realtime on `notifications` and `exchange_connections` and configures Row Level Security (RLS) policies.
3. Populate `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` in `backend/.env`, and `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` in `frontend/.env`.
4. Never expose `SUPABASE_SERVICE_ROLE_KEY` or `GEMINI_API_KEY` in frontend code.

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

## Running Locally

```bash
npm install
npm run install:all
npm run dev
```

- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:5000/api/health`
