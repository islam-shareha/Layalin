-- ---------------------------------------------------------------------------
-- Monthly sales target per staff member, set by the manager. The dashboards
-- compare each person's sales for the month against it.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS staff_targets (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  period_month date NOT NULL,
  target_amount numeric(10, 2) NOT NULL DEFAULT 0 CHECK (target_amount >= 0),
  updated_by bigint REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, period_month)
);

CREATE INDEX IF NOT EXISTS staff_targets_month_idx ON staff_targets (period_month);
