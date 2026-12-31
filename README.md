# SlotGrid — Multi-Tenant Appointment & Slot Booking System

A production-grade, full-stack **Multi-Tenant Appointment & Slot Booking System** built with **React + TypeScript + Tailwind CSS (Vite)**, **Node.js + Express + TypeScript**, and **standard SQL (MySQL 8.0+)** with explicit SQL migrations, zero vendor-specific extensions, and zero ORMs.

---

## Architecture Overview

```
multitenant-booking/
├── docker-compose.yml              # MySQL 8.0 + Backend API + Nginx-served React Frontend
├── .env.example                    # Environment variable template
├── database/
│   ├── migrations/
│   │   ├── 001_initial_schema.sql  # organizations, users, services, staff_availability,
│   │   │                           # slot_holds, bookings, audit_logs
│   │   └── 002_refresh_tokens.sql  # Hashed refresh-token rotation & revocation store
│   └── seeds/
│       └── 001_seed_data.sql       # Standalone pure SQL seed script
├── backend/                        # Node.js + Express + TypeScript + mysql2/promise
│   ├── src/
│   │   ├── config/                 # Env validation (Zod) & MySQL pool/transaction wrapper
│   │   ├── db/                     # Migration runner (migrate.ts) & idempotent seed (seed.ts)
│   │   ├── middleware/             # JWT cookie auth, RBAC guard, Zod validation, error handler
│   │   ├── services/               # Business logic & raw parameterized standard SQL
│   │   ├── routes/                 # REST endpoints
│   │   ├── jobs/                   # Background expired slot hold cleanup worker
│   │   └── app.ts / server.ts
│   └── tests/
│       ├── integration/            # Concurrency, RBAC/tenancy, holds/cleanup, reports
│       └── unit/                   # Validation, time helpers, JWT/RBAC unit tests
└── frontend/                       # React 18 + TypeScript + Tailwind CSS + Recharts
    └── src/
        ├── context/                # AuthContext (HttpOnly cookies + silent refresh) & Toasts
        ├── components/             # Layout, ProtectedRoute, Skeletons, EmptyState, Pagination, Modal
        └── pages/                  # BookAppointment (live hold timer), Bookings, Availability,
                                    # Services, Staff, Reports (CTE charts), AuditLogs
```

---

## Quick Start (Docker Compose)

1. Copy `.env.example` to `.env` (optional — sensible dev defaults are embedded in `docker-compose.yml`):
   ```bash
   cp .env.example .env
   ```
2. Build and start MySQL 8.0, the Express API (auto-runs SQL migrations + idempotent seed), and the React frontend:
   ```bash
   docker-compose up --build -d
   ```
3. Open the app:
   - **Frontend UI:** http://localhost:3000
   - **Backend API Health:** http://localhost:4000/api/health
   - **MySQL 8.0:** `127.0.0.1:3306` (`slotgrid_app` / `slotgrid_dev_password_change_me`)

### Demo Accounts (Password for all: `Password123!`)

| Organization Slug | Name | Email | Role |
|---|---|---|---|
| `apex-wellness` | Apex Wellness Studio | `admin@apexwellness.com` | `ADMIN` |
| `apex-wellness` | Apex Wellness Studio | `maya@apexwellness.com` | `STAFF` |
| `apex-wellness` | Apex Wellness Studio | `liam@apexwellness.com` | `STAFF` |
| `apex-wellness` | Apex Wellness Studio | `arjun@example.com` | `CUSTOMER` |
| `apex-wellness` | Apex Wellness Studio | `sophia@example.com` | `CUSTOMER` |
| `northstar-advisory` | Northstar Advisory | `admin@northstar.io` | `ADMIN` |
| `northstar-advisory` | Northstar Advisory | `david@northstar.io` | `STAFF` |
| `northstar-advisory` | Northstar Advisory | `nina@example.com` | `CUSTOMER` |

The Sign-In screen includes **quick-fill buttons** for these accounts across both tenants.

---

## Local Development (Without Docker for App Processes)

```bash
# 1. Start only MySQL via Docker
docker-compose up -d db

# 2. Backend
cd backend
npm install
npm run migrate
npm run seed
npm run dev      # http://localhost:4000

# 3. Frontend (separate terminal)
cd frontend
npm install
npm run dev      # http://localhost:5173 (proxies /api -> localhost:4000)
```

---

## Database Design & Concurrency Strategy

### 1. Multi-Tenant Isolation at the Schema Level
In addition to scoping **every** SQL query by `organization_id = ?` taken strictly from the authenticated user's JWT/DB record, the schema enforces **composite foreign keys**:

- `users`: `UNIQUE (id, organization_id)`
- `services`: `UNIQUE (id, organization_id)`
- `bookings` / `slot_holds` / `staff_availability`: reference `(staff_id, organization_id)`, `(service_id, organization_id)`, and `(customer_id, organization_id)`.

This makes cross-tenant references **physically impossible** at the database engine level, even in the event of an application-layer bug.

### 2. Race-Condition-Free Booking (`SELECT ... FOR UPDATE` + Deterministic Lock Order)
Every booking creation (`POST /api/bookings`), hold creation (`POST /api/holds`), and reschedule (`POST /api/bookings/:id/reschedule`) executes inside an ACID transaction configured with `READ COMMITTED` isolation (`withTransaction()` in `backend/src/config/database.ts`).

Lock acquisition follows a **strict, deterministic ordering** to eliminate deadlocks:
1. **Staff row lock**:
   ```sql
   SELECT id FROM users
   WHERE id = ? AND organization_id = ? AND role = 'STAFF' AND is_active = 1
   FOR UPDATE;
   ```
   All concurrent requests targeting the same specialist serialize cleanly on this row lock.
2. **Availability validation**: Verifies `[start_minute, start_minute + duration_minutes]` fits strictly within an active `staff_availability` row for that UTC weekday.
3. **Overlap check with row locking** (catches variable-duration collisions, e.g., a 60-min booking at 10:00 blocking a 30-min booking at 10:30):
   ```sql
   SELECT id, slot_start_utc FROM bookings
   WHERE organization_id = ? AND staff_id = ?
     AND status IN ('PENDING', 'CONFIRMED', 'COMPLETED', 'NO_SHOW')
     AND slot_start_utc < ? AND slot_end_utc > ?
   LIMIT 1
   FOR UPDATE;
   ```
4. **Expired hold purge & active hold check**: Removes expired holds for that staff member and rejects if another customer holds an overlapping unexpired `slot_holds` row (`FOR UPDATE`).
5. **Atomic insert + hold consumption**: Inserts the booking with `active_slot_key = 1` and deletes the customer's matching `slot_holds` row inside the **same transaction**.
6. **Transient deadlock retry**: `withTransaction()` automatically retries MySQL deadlocks (`errno 1213`) and lock-wait timeouts (`errno 1205`) with small backoff.

### 3. Standard SQL Composite UNIQUE Constraint (`active_slot_key`)
Instead of vendor-specific partial unique indexes (`CREATE UNIQUE INDEX ... WHERE status <> 'CANCELLED'`), SlotGrid uses the portable ANSI SQL pattern:

```sql
active_slot_key SMALLINT NULL DEFAULT 1,
CONSTRAINT uq_bookings_active_staff_slot
  UNIQUE (organization_id, staff_id, slot_start_utc, active_slot_key),
CONSTRAINT chk_bookings_active_key CHECK (
  (status = 'CANCELLED' AND active_slot_key IS NULL)
  OR (status IN ('PENDING', 'CONFIRMED', 'COMPLETED', 'NO_SHOW') AND active_slot_key = 1)
)
```

- **Active bookings** (`PENDING`, `CONFIRMED`, `COMPLETED`, `NO_SHOW`) store `active_slot_key = 1`. Two concurrent inserts for the same `(org, staff, slot_start_utc)` collide on `(org, staff, slot_start_utc, 1)`, raising `ER_DUP_ENTRY` (`1062`), which the API translates cleanly into **`409 Conflict`**.
- **Cancelled bookings** set `status = 'CANCELLED', active_slot_key = NULL`. Because standard SQL `UNIQUE` indexes permit multiple `NULL` values, historical cancelled rows remain preserved for reporting & audit trails while immediately freeing the exact time slot to be re-booked.

### 4. Temporary Slot Holds & Scheduled Cleanup
- `slot_holds` stores expiring reservations with `expires_at` (default TTL: 300s / 5 minutes via `SLOT_HOLD_TTL_SECONDS`).
- A background worker (`backend/src/jobs/holdCleanup.ts`) runs periodically (`HOLD_CLEANUP_INTERVAL_SECONDS`, default 60s):
  ```sql
  DELETE FROM slot_holds WHERE expires_at <= ?;
  ```
- Admins can also trigger on-demand cleanup via `POST /api/holds/cleanup` (exposed directly as **"Purge Expired Holds"** on the Reports dashboard).

---

## Indexes & Query Performance

| Table | Index | Columns | Purpose |
|---|---|---|---|
| `users` | `uq_users_org_email` | `(organization_id, email)` | Tenant-scoped login & uniqueness |
| `users` | `idx_users_org_role_active` | `(organization_id, role, is_active)` | Fast active staff directory queries |
| `services` | `idx_services_org_active` | `(organization_id, is_active)` | Active catalog lookup |
| `staff_availability` | `idx_avail_lookup` | `(organization_id, staff_id, day_of_week, is_active)` | Slot generation & booking validation |
| `slot_holds` | `idx_slot_holds_lookup` | `(organization_id, staff_id, slot_start_utc, slot_end_utc, expires_at)` | Overlap checks inside transactions |
| `slot_holds` | `idx_slot_holds_expires` | `(expires_at)` | Fast scheduled hold cleanup deletes |
| `slot_holds` | `idx_slot_holds_customer` | `(organization_id, customer_id, expires_at)` | Active hold banner lookup |
| `bookings` | `uq_bookings_active_staff_slot` | `(organization_id, staff_id, slot_start_utc, active_slot_key)` | Atomic double-booking prevention |
| `bookings` | `idx_bookings_org_start` | `(organization_id, slot_start_utc, status)` | Paginated org list & date-range reports |
| `bookings` | `idx_bookings_org_staff_window` | `(organization_id, staff_id, slot_start_utc, slot_end_utc, status)` | Overlap detection & staff schedule |
| `bookings` | `idx_bookings_org_customer_start` | `(organization_id, customer_id, slot_start_utc)` | Customer "My Bookings" pagination |
| `bookings` | `idx_bookings_org_service_status` | `(organization_id, service_id, status, slot_start_utc)` | Service revenue & cancellation CTEs |
| `audit_logs` | `idx_audit_org_created` | `(organization_id, created_at)` | Paginated audit trail |
| `refresh_tokens` | `uq_refresh_tokens_hash` | `(token_hash)` | Fast SHA-256 refresh rotation & reuse detection |

---

## Reporting Queries (Standard SQL CTEs)

All admin analytics endpoints (`backend/src/services/report.service.ts`) use parameterized standard SQL:
- **`GET /api/reports/daily-utilization`**: Uses `WITH RECURSIVE date_spine AS (...)`, `daily_availability` CTE joined to `staff_availability`, and `daily_bookings` CTE using `CASE WHEN` conditional aggregations and `GROUP BY` to compute daily utilization %, booked vs. available minutes, cancellations, and revenue.
- **`GET /api/reports/service-performance`**: Uses `service_agg` CTE with `LEFT JOIN bookings`, `CASE WHEN`, and `GROUP BY s.id` for bookings, cancellation rate %, completion rate %, projected revenue, and realized revenue.
- **`GET /api/reports/staff-summary`**: Uses `staff_stats` CTE with `LEFT JOIN` and `GROUP BY` for specialist workload and revenue.
- **`GET /api/reports/overview`**: Combines `scoped_bookings` and `active_hold_counts` CTEs for dashboard KPI cards.

> **Portability note:** Reporting SQL uses standard `WITH RECURSIVE`, `JOIN`, `CASE WHEN`, `CAST`, and `GROUP BY`. Only `DAYOFWEEK(d) - 1` and `DATE_ADD(d, INTERVAL 1 DAY)` use standard MySQL date syntax (in PostgreSQL use `EXTRACT(DOW FROM d)` and `d + INTERVAL '1 day'`).

---

## Authentication & RBAC

- **Passwords:** `bcrypt` hashed (`BCRYPT_ROUNDS`, default 12).
- **Tokens:** Short-lived JWT access token (`15m`) + rotating refresh token (`7d`) stored in **`HttpOnly; SameSite=Lax`** cookies (`sg_access_token`, `sg_refresh_token`).
- **Refresh Reuse Detection:** Only SHA-256 hashes of refresh tokens are persisted in `refresh_tokens`. Presenting a previously rotated/revoked refresh token revokes all active tokens for that user.
- **Role Matrix:**
  - `ADMIN`: Services CRUD, Staff management, Availability management, Reports, Audit logs, Hold cleanup, All org bookings.
  - `STAFF`: Own availability CRUD, View assigned bookings, Mark `CONFIRMED` / `COMPLETED` / `NO_SHOW`, Reschedule/cancel assigned bookings.
  - `CUSTOMER`: Browse services & staff, Check slots, Place/release holds, Book/reschedule/cancel own bookings.

---

## Running Tests

```bash
cd backend

# Unit tests (no DB required)
npm run test:unit

# Integration tests (requires running MySQL 8.0)
# Automatically runs migrations + seed, then verifies:
#  - 10 concurrent booking requests -> EXACTLY 1 winner (201) & 9 conflicts (409)
#  - Variable-duration overlap blocking via FOR UPDATE
#  - Cancellation releasing active_slot_key = NULL for re-booking
#  - RBAC blocking unauthorized CUSTOMER & STAFF actions
#  - Strict multi-tenant isolation between Apex Wellness & Northstar Advisory
#  - Temporary slot holds & cleanup query
#  - CTE reporting endpoints & LIMIT/OFFSET pagination
npm run test:integration

# Run everything
npm test
```

If MySQL is not reachable, integration suites skip gracefully with `describe.skipIf(!DB_READY)` while unit tests still execute.
