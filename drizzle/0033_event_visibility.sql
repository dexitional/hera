ALTER TABLE "events" ADD COLUMN "is_public" boolean DEFAULT true NOT NULL;--> statement-breakpoint
-- Keep today's visibility: until now a switched-off event was hidden, so only
-- events that are currently on start out public.
UPDATE "events" SET "is_public" = "is_active";
