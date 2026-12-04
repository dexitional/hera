ALTER TABLE "categories" ADD COLUMN "is_default" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "event_type" text DEFAULT 'dinner' NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "voting_cycle" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "categories_one_default_per_event" ON "categories" USING btree ("event_id") WHERE "categories"."is_default";--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_event_type_values" CHECK ("events"."event_type" in ('dinner', 'pageant', 'reality_show'));--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_voting_cycle_values" CHECK ("events"."voting_cycle" in ('none', 'weekly', 'monthly'));