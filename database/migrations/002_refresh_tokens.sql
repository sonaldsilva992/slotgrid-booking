-- ============================================================================
-- Migration 002: Refresh Token Rotation & Revocation Store
-- Dialect: Standard SQL (no vendor-specific extensions)
-- Only SHA-256 token hashes are stored; raw JWT refresh tokens are never persisted.
-- ============================================================================

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id                  CHAR(36)      NOT NULL,
  user_id             CHAR(36)      NOT NULL,
  organization_id     CHAR(36)      NOT NULL,
  token_hash          CHAR(64)      NOT NULL,
  expires_at          DATETIME(3)   NOT NULL,
  revoked_at          DATETIME(3)   NULL,
  replaced_by_id      CHAR(36)      NULL,
  created_at          DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT pk_refresh_tokens PRIMARY KEY (id),
  CONSTRAINT uq_refresh_tokens_hash UNIQUE (token_hash),
  CONSTRAINT fk_rt_user_org FOREIGN KEY (user_id, organization_id)
    REFERENCES users (id, organization_id) ON DELETE CASCADE,
  CONSTRAINT fk_rt_replaced_by FOREIGN KEY (replaced_by_id)
    REFERENCES refresh_tokens (id) ON DELETE SET NULL
);

CREATE INDEX idx_rt_user_active
  ON refresh_tokens (user_id, revoked_at, expires_at);

CREATE INDEX idx_rt_expires
  ON refresh_tokens (expires_at);
