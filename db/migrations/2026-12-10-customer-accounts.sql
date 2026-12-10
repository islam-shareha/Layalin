-- Manager control over customer accounts (2026-12-10)
-- Adds an is_active flag so an account can be suspended without losing its data.
-- Idempotent; `npm run db:init` applies the same statement.

BEGIN;

ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
CREATE INDEX IF NOT EXISTS users_role_active_idx ON users (role, is_active);

COMMIT;
