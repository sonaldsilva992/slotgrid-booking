-- ============================================================================
-- Migration 001: Initial Multi-Tenant Appointment & Slot Booking Schema
-- Dialect: Standard SQL (ANSI SQL:1999+ / MySQL 8.0+ compatible; no vendor extensions)
-- All timestamps are stored in UTC (DATETIME(3)).
-- ============================================================================

CREATE TABLE IF NOT EXISTS organizations (
  id                  CHAR(36)      NOT NULL,
  name                VARCHAR(160)  NOT NULL,
  slug                VARCHAR(80)   NOT NULL,
  timezone            VARCHAR(64)   NOT NULL DEFAULT 'UTC',
  currency            CHAR(3)       NOT NULL DEFAULT 'USD',
  slot_step_minutes   INT           NOT NULL DEFAULT 30,
  is_active           TINYINT       NOT NULL DEFAULT 1,
  created_at          DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at          DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT pk_organizations PRIMARY KEY (id),
  CONSTRAINT uq_organizations_slug UNIQUE (slug),
  CONSTRAINT chk_organizations_step CHECK (slot_step_minutes IN (15, 30, 45, 60)),
  CONSTRAINT chk_organizations_active CHECK (is_active IN (0, 1))
);

CREATE TABLE IF NOT EXISTS users (
  id                  CHAR(36)      NOT NULL,
  organization_id     CHAR(36)      NOT NULL,
  email               VARCHAR(255)  NOT NULL,
  password_hash       VARCHAR(255)  NOT NULL,
  full_name           VARCHAR(160)  NOT NULL,
  role                VARCHAR(20)   NOT NULL,
  job_title           VARCHAR(120)  NULL,
  phone               VARCHAR(40)   NULL,
  is_active           TINYINT       NOT NULL DEFAULT 1,
  created_at          DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at          DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT pk_users PRIMARY KEY (id),
  CONSTRAINT fk_users_org FOREIGN KEY (organization_id)
    REFERENCES organizations (id) ON DELETE CASCADE,
  CONSTRAINT uq_users_org_email UNIQUE (organization_id, email),
  CONSTRAINT uq_users_id_org UNIQUE (id, organization_id),
  CONSTRAINT chk_users_role CHECK (role IN ('ADMIN', 'STAFF', 'CUSTOMER')),
  CONSTRAINT chk_users_active CHECK (is_active IN (0, 1))
);

CREATE INDEX idx_users_org_role_active
  ON users (organization_id, role, is_active);

CREATE TABLE IF NOT EXISTS services (
  id                  CHAR(36)      NOT NULL,
  organization_id     CHAR(36)      NOT NULL,
  name                VARCHAR(160)  NOT NULL,
  description         VARCHAR(500)  NULL,
  duration_minutes    INT           NOT NULL,
  buffer_minutes      INT           NOT NULL DEFAULT 0,
  price_cents         INT           NOT NULL,
  color_hex           CHAR(7)       NOT NULL DEFAULT '#4F46E5',
  is_active           TINYINT       NOT NULL DEFAULT 1,
  created_at          DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at          DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT pk_services PRIMARY KEY (id),
  CONSTRAINT fk_services_org FOREIGN KEY (organization_id)
    REFERENCES organizations (id) ON DELETE CASCADE,
  CONSTRAINT uq_services_org_name UNIQUE (organization_id, name),
  CONSTRAINT uq_services_id_org UNIQUE (id, organization_id),
  CONSTRAINT chk_services_duration CHECK (duration_minutes >= 15 AND duration_minutes <= 480),
  CONSTRAINT chk_services_buffer CHECK (buffer_minutes >= 0 AND buffer_minutes <= 120),
  CONSTRAINT chk_services_price CHECK (price_cents >= 0),
  CONSTRAINT chk_services_active CHECK (is_active IN (0, 1))
);

CREATE INDEX idx_services_org_active
  ON services (organization_id, is_active);

CREATE TABLE IF NOT EXISTS staff_availability (
  id                  CHAR(36)      NOT NULL,
  organization_id     CHAR(36)      NOT NULL,
  staff_id            CHAR(36)      NOT NULL,
  day_of_week         SMALLINT      NOT NULL,
  start_minute        SMALLINT      NOT NULL,
  end_minute          SMALLINT      NOT NULL,
  is_active           TINYINT       NOT NULL DEFAULT 1,
  created_at          DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at          DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT pk_staff_availability PRIMARY KEY (id),
  CONSTRAINT fk_avail_org FOREIGN KEY (organization_id)
    REFERENCES organizations (id) ON DELETE CASCADE,
  CONSTRAINT fk_avail_staff_org FOREIGN KEY (staff_id, organization_id)
    REFERENCES users (id, organization_id) ON DELETE CASCADE,
  CONSTRAINT uq_avail_staff_window UNIQUE (organization_id, staff_id, day_of_week, start_minute, end_minute),
  CONSTRAINT chk_avail_dow CHECK (day_of_week BETWEEN 0 AND 6),
  CONSTRAINT chk_avail_minutes CHECK (start_minute >= 0 AND start_minute < 1440 AND end_minute > start_minute AND end_minute <= 1440),
  CONSTRAINT chk_avail_active CHECK (is_active IN (0, 1))
);

CREATE INDEX idx_avail_lookup
  ON staff_availability (organization_id, staff_id, day_of_week, is_active);

CREATE TABLE IF NOT EXISTS slot_holds (
  id                  CHAR(36)      NOT NULL,
  organization_id     CHAR(36)      NOT NULL,
  staff_id            CHAR(36)      NOT NULL,
  service_id          CHAR(36)      NOT NULL,
  customer_id         CHAR(36)      NOT NULL,
  slot_start_utc      DATETIME(3)   NOT NULL,
  slot_end_utc        DATETIME(3)   NOT NULL,
  expires_at          DATETIME(3)   NOT NULL,
  created_at          DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT pk_slot_holds PRIMARY KEY (id),
  CONSTRAINT fk_holds_org FOREIGN KEY (organization_id)
    REFERENCES organizations (id) ON DELETE CASCADE,
  CONSTRAINT fk_holds_staff_org FOREIGN KEY (staff_id, organization_id)
    REFERENCES users (id, organization_id) ON DELETE CASCADE,
  CONSTRAINT fk_holds_service_org FOREIGN KEY (service_id, organization_id)
    REFERENCES services (id, organization_id) ON DELETE CASCADE,
  CONSTRAINT fk_holds_customer_org FOREIGN KEY (customer_id, organization_id)
    REFERENCES users (id, organization_id) ON DELETE CASCADE,
  CONSTRAINT chk_holds_window CHECK (slot_end_utc > slot_start_utc),
  CONSTRAINT chk_holds_expiry CHECK (expires_at > created_at)
);

CREATE INDEX idx_slot_holds_lookup
  ON slot_holds (organization_id, staff_id, slot_start_utc, slot_end_utc, expires_at);

CREATE INDEX idx_slot_holds_expires
  ON slot_holds (expires_at);

CREATE INDEX idx_slot_holds_customer
  ON slot_holds (organization_id, customer_id, expires_at);

CREATE TABLE IF NOT EXISTS bookings (
  id                  CHAR(36)      NOT NULL,
  organization_id     CHAR(36)      NOT NULL,
  service_id          CHAR(36)      NOT NULL,
  staff_id            CHAR(36)      NOT NULL,
  customer_id         CHAR(36)      NOT NULL,
  slot_start_utc      DATETIME(3)   NOT NULL,
  slot_end_utc        DATETIME(3)   NOT NULL,
  status              VARCHAR(20)   NOT NULL DEFAULT 'CONFIRMED',
  -- Standard SQL partial-unique emulation:
  -- Set to 1 for active statuses (PENDING/CONFIRMED/COMPLETED/NO_SHOW) and NULL when CANCELLED.
  -- Because standard SQL UNIQUE indexes permit multiple NULL rows, cancelled slots can be re-booked
  -- while concurrent active inserts on the same (org, staff, start) are blocked atomically.
  active_slot_key     SMALLINT      NULL DEFAULT 1,
  price_cents         INT           NOT NULL,
  duration_minutes    INT           NOT NULL,
  notes               VARCHAR(1000) NULL,
  cancellation_reason VARCHAR(500)  NULL,
  cancelled_at        DATETIME(3)   NULL,
  cancelled_by_id     CHAR(36)      NULL,
  completed_at        DATETIME(3)   NULL,
  created_at          DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at          DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT pk_bookings PRIMARY KEY (id),
  CONSTRAINT fk_bookings_org FOREIGN KEY (organization_id)
    REFERENCES organizations (id) ON DELETE RESTRICT,
  CONSTRAINT fk_bookings_service_org FOREIGN KEY (service_id, organization_id)
    REFERENCES services (id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT fk_bookings_staff_org FOREIGN KEY (staff_id, organization_id)
    REFERENCES users (id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT fk_bookings_customer_org FOREIGN KEY (customer_id, organization_id)
    REFERENCES users (id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT fk_bookings_cancelled_by FOREIGN KEY (cancelled_by_id)
    REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT uq_bookings_active_staff_slot
    UNIQUE (organization_id, staff_id, slot_start_utc, active_slot_key),
  CONSTRAINT chk_bookings_window CHECK (slot_end_utc > slot_start_utc),
  CONSTRAINT chk_bookings_price CHECK (price_cents >= 0),
  CONSTRAINT chk_bookings_duration CHECK (duration_minutes >= 15 AND duration_minutes <= 480),
  CONSTRAINT chk_bookings_status CHECK (status IN ('PENDING', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW')),
  CONSTRAINT chk_bookings_active_key CHECK (
    (status = 'CANCELLED' AND active_slot_key IS NULL)
    OR (status IN ('PENDING', 'CONFIRMED', 'COMPLETED', 'NO_SHOW') AND active_slot_key = 1)
  )
);

CREATE INDEX idx_bookings_org_start
  ON bookings (organization_id, slot_start_utc, status);

CREATE INDEX idx_bookings_org_staff_window
  ON bookings (organization_id, staff_id, slot_start_utc, slot_end_utc, status);

CREATE INDEX idx_bookings_org_customer_start
  ON bookings (organization_id, customer_id, slot_start_utc);

CREATE INDEX idx_bookings_org_service_status
  ON bookings (organization_id, service_id, status, slot_start_utc);

CREATE TABLE IF NOT EXISTS audit_logs (
  id                  CHAR(36)      NOT NULL,
  organization_id     CHAR(36)      NOT NULL,
  actor_user_id       CHAR(36)      NULL,
  actor_role          VARCHAR(20)   NULL,
  action              VARCHAR(80)   NOT NULL,
  entity_type         VARCHAR(60)   NOT NULL,
  entity_id           CHAR(36)      NULL,
  metadata_json       TEXT          NULL,
  ip_address          VARCHAR(64)   NULL,
  created_at          DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT pk_audit_logs PRIMARY KEY (id),
  CONSTRAINT fk_audit_org FOREIGN KEY (organization_id)
    REFERENCES organizations (id) ON DELETE CASCADE,
  CONSTRAINT fk_audit_actor FOREIGN KEY (actor_user_id)
    REFERENCES users (id) ON DELETE SET NULL
);

CREATE INDEX idx_audit_org_created
  ON audit_logs (organization_id, created_at);

CREATE INDEX idx_audit_entity
  ON audit_logs (organization_id, entity_type, entity_id);
