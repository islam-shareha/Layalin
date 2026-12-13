-- ---------------------------------------------------------------------------
-- Account gender (used to hide the parties that are not for that audience) and
-- a profile photo each account can upload for itself. Events get the same
-- audience field the party offers already carry.
-- ---------------------------------------------------------------------------
ALTER TABLE users ADD COLUMN IF NOT EXISTS gender text NOT NULL DEFAULT 'unspecified';
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url text NOT NULL DEFAULT '';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'users_gender_check'
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT users_gender_check CHECK (gender IN ('male', 'female', 'unspecified'));
  END IF;
END $$;

ALTER TABLE events ADD COLUMN IF NOT EXISTS audience text NOT NULL DEFAULT 'mixed';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'events_audience_check'
  ) THEN
    ALTER TABLE events
      ADD CONSTRAINT events_audience_check CHECK (audience IN ('mixed', 'girls', 'boys', 'families'));
  END IF;
END $$;
