-- Every time in UTC (see src/lib/time.ts).
--
-- 41 columns were "timestamp without time zone". The app (drizzle) writes and
-- reads those as UTC, but values filled in by a now() DEFAULT were written in
-- the database's own TimeZone setting. On a database not set to UTC those
-- were off by its offset (e.g. vote transaction times). This migration:
--   1. converts every such column to "timestamp with time zone":
--        - columns filled by now() defaults: read in the database's timezone
--          as it was before this migration (no change if it was already
--          UTC / GMT / Africa/Accra);
--        - columns the app writes: read as UTC (what they hold);
--   2. sets the database's default timezone to UTC (the app also sets UTC on
--      every connection, src/db/index.ts).
--
-- Run it with scripts/apply-migrations.sh (not drizzle-kit push), from a shell
-- without PGTZ set, so "the database's timezone" below is the real one.
-- Each converted table is rewritten under a lock: run it at a quiet time.

DO $$
DECLARE
  old_tz text := current_setting('TimeZone');
  col text;
  -- Filled by DEFAULT now(); never (or almost never) written by the app.
  -- nominee_access.invited_at is also reset by the app on a re-invite; those
  -- few rows are read in the old timezone too.
  db_default text[] := array[
    'blog_posts.created_at', 'candidates.created_at', 'categories.created_at', 'contestants.created_at',
    'election_votes.created_at', 'elections.created_at', 'event_transactions.created_at',
    'event_withdrawals.created_at', 'events.created_at', 'positions.created_at',
    'voters.invited_at', 'nominee_access.invited_at'
  ];
  -- Written by the app (and Better Auth) as UTC.
  app_written text[] := array[
    'account.access_token_expires_at', 'account.refresh_token_expires_at', 'account.created_at', 'account.updated_at',
    'session.expires_at', 'session.created_at', 'session.updated_at',
    'user.ban_expires', 'user.created_at', 'user.updated_at',
    'verification.expires_at', 'verification.created_at', 'verification.updated_at',
    'blog_posts.published_at', 'blog_posts.updated_at',
    'elections.start_at', 'elections.end_at', 'events.start_at', 'events.end_at',
    'event_transactions.refunded_at', 'event_withdrawals.paid_at', 'event_withdrawals.voided_at',
    'nominee_access.activated_at', 'nominee_access.last_login_at', 'nominee_access.chat_muted_at',
    'nominee_chat_messages.created_at', 'nominee_chat_messages.updated_at', 'nominee_chat_messages.deleted_at',
    'platform_settings.updated_at'
  ];
BEGIN
  RAISE NOTICE 'Database timezone before this migration: % (used for columns filled by now())', old_tz;
  FOREACH col IN ARRAY db_default || app_written LOOP
    -- Only columns still without a time zone (safe to run twice).
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = split_part(col, '.', 1) AND column_name = split_part(col, '.', 2)
        AND data_type = 'timestamp without time zone'
    ) THEN
      EXECUTE format(
        'ALTER TABLE %I ALTER COLUMN %I SET DATA TYPE timestamp with time zone USING %I AT TIME ZONE %L',
        split_part(col, '.', 1), split_part(col, '.', 2), split_part(col, '.', 2),
        CASE WHEN col = ANY (db_default) THEN old_tz ELSE 'UTC' END
      );
    END IF;
  END LOOP;

  -- Anything left over (a column added outside this list) is read as UTC.
  FOR col IN
    SELECT table_name || '.' || column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND data_type = 'timestamp without time zone'
  LOOP
    RAISE NOTICE 'Also converting % (read as UTC)', col;
    EXECUTE format('ALTER TABLE %I ALTER COLUMN %I SET DATA TYPE timestamp with time zone USING %I AT TIME ZONE %L',
      split_part(col, '.', 1), split_part(col, '.', 2), split_part(col, '.', 2), 'UTC');
  END LOOP;

  -- New sessions (psql, backups, scripts) default to UTC as well. Needs the
  -- database owner; the app sets UTC per connection either way.
  BEGIN
    EXECUTE format('ALTER DATABASE %I SET timezone TO %L', current_database(), 'UTC');
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'Could not set the database default timezone (not the owner); the app still uses UTC on every connection.';
  END;
END $$;
