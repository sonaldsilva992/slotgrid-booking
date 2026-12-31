-- ============================================================================
-- Standalone Standard SQL Seed Data (Multi-Tenant Demo Dataset)
-- Note: For dynamic dates relative to today and runtime bcrypt password hashing,
--       prefer running `npm run seed` inside backend/ (backend/src/db/seed.ts).
--
-- Default password for all seeded users: Password123!
-- Replace <BCRYPT_HASH_FOR_Password123!> or run backend/src/db/seed.ts.
-- ============================================================================

INSERT INTO organizations (id, name, slug, timezone, currency, slot_step_minutes, is_active)
VALUES
  ('11111111-1111-4111-8111-111111111101', 'Apex Wellness Studio', 'apex-wellness', 'UTC', 'USD', 30, 1),
  ('22222222-2222-4222-8222-222222222101', 'Northstar Advisory', 'northstar-advisory', 'UTC', 'USD', 30, 1)
ON DUPLICATE KEY UPDATE name = VALUES(name);

INSERT INTO services (id, organization_id, name, description, duration_minutes, buffer_minutes, price_cents, color_hex, is_active)
VALUES
  ('11111111-1111-4111-8111-111111111301', '11111111-1111-4111-8111-111111111101', 'Physiotherapy Assessment', 'Comprehensive 60-minute musculoskeletal evaluation and recovery roadmap.', 60, 0, 12000, '#4F46E5', 1),
  ('11111111-1111-4111-8111-111111111302', '11111111-1111-4111-8111-111111111101', 'Deep Tissue Recovery', 'Targeted therapeutic bodywork to relieve tension and accelerate muscle recovery.', 45, 0, 9500, '#0D9488', 1),
  ('11111111-1111-4111-8111-111111111303', '11111111-1111-4111-8111-111111111101', 'Wellness Consultation', 'Focused 30-minute intake session covering mobility goals and care planning.', 30, 0, 6000, '#7C3AED', 1),
  ('22222222-2222-4222-8222-222222222301', '22222222-2222-4222-8222-222222222101', 'Strategy Review Session', 'Executive 60-minute roadmap alignment and quarterly KPI review.', 60, 0, 25000, '#2563EB', 1),
  ('22222222-2222-4222-8222-222222222302', '22222222-2222-4222-8222-222222222101', 'Tax Optimization Brief', 'Focused 30-minute entity structure and tax compliance briefing.', 30, 0, 15000, '#059669', 1)
ON DUPLICATE KEY UPDATE name = VALUES(name);
