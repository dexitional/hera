ALTER TABLE "campaigns" ADD COLUMN "election_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "event_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;