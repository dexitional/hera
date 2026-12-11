-- Categories can be turned off: a category that's off and its nominees are
-- left off the public pages and can't be voted for. A payment that still
-- arrives for one of its nominees is held ('category_off') for the organiser.
ALTER TABLE "event_transactions" DROP CONSTRAINT IF EXISTS "event_transactions_held_reason_values";
ALTER TABLE "event_transactions" ADD CONSTRAINT "event_transactions_held_reason_values" CHECK ("event_transactions"."held_reason" is null or "event_transactions"."held_reason" in ('event_closed', 'amount_mismatch', 'category_off'));
ALTER TABLE "categories" ADD COLUMN IF NOT EXISTS "is_enabled" boolean DEFAULT true NOT NULL;
