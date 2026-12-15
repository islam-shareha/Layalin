-- Keyset / cursor-based pagination indexes on id and (created_at, id) for high traffic

CREATE INDEX IF NOT EXISTS bookings_id_desc_idx ON bookings (id DESC);
CREATE INDEX IF NOT EXISTS bookings_created_id_desc_idx ON bookings (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS bookings_ticket_register_idx ON bookings (created_at DESC, id DESC) WHERE booking_type = 'ticket';

CREATE INDEX IF NOT EXISTS promo_codes_id_desc_idx ON promo_codes (id DESC);
CREATE INDEX IF NOT EXISTS customer_reviews_id_desc_idx ON customer_reviews (id DESC);
CREATE INDEX IF NOT EXISTS customer_reviews_approved_id_desc_idx ON customer_reviews (is_approved, id DESC);

CREATE INDEX IF NOT EXISTS audit_logs_id_desc_idx ON audit_logs (id DESC);
CREATE INDEX IF NOT EXISTS audit_logs_action_id_desc_idx ON audit_logs (action, id DESC);

CREATE INDEX IF NOT EXISTS customers_id_desc_idx ON customers (id DESC);
CREATE INDEX IF NOT EXISTS events_id_desc_idx ON events (id DESC);
CREATE INDEX IF NOT EXISTS users_id_desc_idx ON users (id DESC);
