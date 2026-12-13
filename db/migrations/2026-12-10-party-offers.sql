-- Party offers: a ticketed party a manager or staff member publishes.
-- Venue, date and time, the audience it is open to, the ticket price and a photo.
-- Visible on the manager portal, the staff portal and the customer page.

CREATE TABLE IF NOT EXISTS party_offers (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  venue_name text NOT NULL,
  event_date date NOT NULL,
  event_time time NOT NULL,
  audience text NOT NULL CHECK (audience IN ('mixed', 'girls', 'boys', 'families')),
  ticket_price numeric(10, 2) NOT NULL CHECK (ticket_price >= 0),
  image_url text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  created_by bigint REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS party_offers_active_date_idx
  ON party_offers (event_date DESC, event_time DESC)
  WHERE is_active = true;
