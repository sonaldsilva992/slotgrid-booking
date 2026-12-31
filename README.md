# SlotGrid — Multi-Tenant Appointment & Slot Booking System

A full-stack multi-tenant appointment booking app built with **React + TypeScript + Tailwind CSS**, **Node.js + Express + TypeScript**, and **standard SQL (MySQL 8.0+)** — no ORMs, no vendor-specific extensions.

## Features
- **Multi-tenant isolation:** Separate organizations share one database safely using `organization_id` scoping and composite foreign keys.
- **Auth & RBAC:** JWT access/refresh tokens in `HttpOnly` cookies, `bcrypt` password hashing, and `ADMIN`, `STAFF`, and `CUSTOMER` roles.
- **Race-condition-free booking:** ACID transactions with `SELECT ... FOR UPDATE` row locking and a unique composite constraint.
- **Temporary slot holds:** 5-minute expiring holds in `slot_holds` with background and on-demand cleanup.
- **SQL Reports & Pagination:** Daily utilization, cancellation rate, and revenue using CTEs (`WITH RECURSIVE`), `JOIN`s, `CASE WHEN`, `GROUP BY`, and `LIMIT/OFFSET` pagination.

## Quick Start (Docker)

```bash
docker-compose up --build
```

- **Frontend:** http://localhost:3000
- **API Health:** http://localhost:4000/api/health
- **MySQL:** `127.0.0.1:3307` (`slotgrid_app` / `slotgrid_dev_password_change_me`)

### Demo Accounts (Password: `Password123!`)
| Org | Email | Role |
|---|---|---|
| `apex-wellness` | `admin@apexwellness.com` | `ADMIN` |
| `apex-wellness` | `maya@apexwellness.com` | `STAFF` |
| `apex-wellness` | `arjun@example.com` | `CUSTOMER` |
| `northstar-advisory` | `admin@northstar.io` | `ADMIN` |
| `northstar-advisory` | `nina@example.com` | `CUSTOMER` |

## Locking Strategy, Constraints & Indexes

- **Transaction Locking:** Booking, hold creation, and rescheduling lock the staff member's row first (`SELECT id FROM users WHERE ... FOR UPDATE`), then check overlapping active bookings (`FOR UPDATE`) and unexpired holds (`FOR UPDATE`). This prevents both race conditions and deadlocks.
- **Unique Constraint (Double-Booking Guard):**
  ```sql
  UNIQUE (organization_id, staff_id, slot_start_utc, active_slot_key)
  ```
  Active bookings store `active_slot_key = 1`; cancelled bookings set `active_slot_key = NULL`. Standard SQL allows multiple `NULL`s, so cancelled slots can be re-booked while keeping history.
- **Key Indexes:**
  - `bookings`: `(organization_id, staff_id, slot_start_utc, slot_end_utc, status)` for overlap checks; `(organization_id, slot_start_utc, status)` for reports/pagination
  - `slot_holds`: `(organization_id, staff_id, slot_start_utc, slot_end_utc, expires_at)` for hold checks; `(expires_at)` for fast cleanup deletes
  - `staff_availability`: `(organization_id, staff_id, day_of_week, is_active)` for slot lookup
  - `users` / `services`: `UNIQUE (id, organization_id)` composite keys to block cross-tenant references

## Running Tests

```bash
cd backend
npm install
npm run test:unit          # Validation, time helpers, JWT/RBAC

# Integration tests (requires running MySQL from Docker)
$env:DB_PORT=3307          # PowerShell (macOS/Linux: DB_PORT=3307 npm run test:integration)
npm run test:integration   # Concurrency (10 parallel -> 1 winner), RBAC, holds, reports
```

## Project Structure
- `database/migrations/` — Explicit SQL schema (`001_initial_schema.sql`, `002_refresh_tokens.sql`)
- `database/seeds/` — Standalone SQL seed data
- `backend/` — Express API, raw SQL services, migration/seed scripts, Vitest tests
- `frontend/` — React + Vite + Tailwind CSS UI


#Sample Output
<img width="1024" height="640" alt="1-admin-reports" src="https://github.com/user-attachments/assets/2a39b9cb-3737-4cd2-a146-1a3e4ec63afe" />

<img width="1024" height="640" alt="2-bookings" src="https://github.com/user-attachments/assets/935cde65-e34d-4c99-b545-93c29e016faf" />
<img width="1024" height="640" alt="3-booking-hold" src="https://github.com/user-attachments/assets/387e7e0f-473c-4f9e-98a8-f05c9e0b7df4" />

