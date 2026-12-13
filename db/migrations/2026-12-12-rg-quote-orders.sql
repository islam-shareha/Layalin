-- Persist confirmed Royal Gate custom quotes for the staff/manager booking log.
CREATE TABLE IF NOT EXISTS rg_quote_orders (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_by_name TEXT NOT NULL DEFAULT '',
  request_snapshot JSONB NOT NULL,
  quote_snapshot JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS rg_quote_orders_created_idx
  ON rg_quote_orders (created_at DESC, id DESC);
