-- Provider callbacks (Fawry / InstaPay gateway) settle a ticket payment on their own.
-- settlement_source records which route settled an order ('manager', 'desk',
-- 'webhook-fawry', 'webhook-gateway'), so the register and the desk can tell a
-- manager-confirmed payment from a webhook-confirmed one. settled_at is when it
-- happened, whoever did it.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS settlement_source text NOT NULL DEFAULT '';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS settled_at timestamptz;

-- One row per callback, verified or rejected, so a refused signature leaves a trace
-- and a provider retry can be inspected afterwards.
CREATE TABLE IF NOT EXISTS payment_webhook_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  provider text NOT NULL DEFAULT '',
  event_status text NOT NULL DEFAULT '',
  provider_ref text NOT NULL DEFAULT '',
  merchant_ref text NOT NULL DEFAULT '',
  booking_id bigint REFERENCES bookings(id) ON DELETE SET NULL,
  signature_ok boolean NOT NULL DEFAULT false,
  outcome text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS payment_webhook_events_created_idx
  ON payment_webhook_events (created_at DESC);
CREATE INDEX IF NOT EXISTS payment_webhook_events_merchant_ref_idx
  ON payment_webhook_events (merchant_ref);
