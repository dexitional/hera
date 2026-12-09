-- Held payments (money in, votes not counted) and the rules that keep
-- transaction and election states consistent. The two constraints on
-- existing data are NOT VALID: new writes are checked, but rows saved before
-- this migration don't block it. Find any such rows with:
--   select id, status from elections where status not in ('staged', 'started', 'ended');
--   select id from event_transactions where pay_status and refunded_at is not null;
ALTER TABLE "event_transactions" ADD COLUMN "held_reason" text;--> statement-breakpoint
ALTER TABLE "elections" ADD CONSTRAINT "elections_status_values" CHECK ("elections"."status" in ('staged', 'started', 'ended')) NOT VALID;--> statement-breakpoint
ALTER TABLE "event_transactions" ADD CONSTRAINT "event_transactions_refunded_not_paid" CHECK (not ("event_transactions"."pay_status" and "event_transactions"."refunded_at" is not null)) NOT VALID;--> statement-breakpoint
ALTER TABLE "event_transactions" ADD CONSTRAINT "event_transactions_held_not_paid" CHECK (not ("event_transactions"."pay_status" and "event_transactions"."held_reason" is not null));--> statement-breakpoint
ALTER TABLE "event_transactions" ADD CONSTRAINT "event_transactions_held_reason_values" CHECK ("event_transactions"."held_reason" is null or "event_transactions"."held_reason" in ('event_closed', 'amount_mismatch'));