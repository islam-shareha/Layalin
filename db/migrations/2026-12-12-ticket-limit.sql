-- The manager's maximum number of tickets a party may sell.
-- 0 means "not set": the party keeps whatever ceiling it already had (its capacity
-- for an events row, none for a party offer). A positive value caps the party on
-- its own, and never above the capacity.
-- Tickets that hold a place are counted in code as bookings with
-- booking_type = 'ticket' and status in ('pending_manager', 'approved', 'completed'):
-- a cancelled or rejected order releases its place.
ALTER TABLE events ADD COLUMN IF NOT EXISTS ticket_limit integer NOT NULL DEFAULT 0;
ALTER TABLE party_offers ADD COLUMN IF NOT EXISTS ticket_limit integer NOT NULL DEFAULT 0;

ALTER TABLE events DROP CONSTRAINT IF EXISTS events_ticket_limit_check;
ALTER TABLE events ADD CONSTRAINT events_ticket_limit_check CHECK (ticket_limit >= 0);

ALTER TABLE party_offers DROP CONSTRAINT IF EXISTS party_offers_ticket_limit_check;
ALTER TABLE party_offers ADD CONSTRAINT party_offers_ticket_limit_check CHECK (ticket_limit >= 0);
