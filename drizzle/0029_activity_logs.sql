CREATE TABLE "activity_logs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text,
	"actor_name" text,
	"actor_email" text,
	"action" text NOT NULL,
	"category" text NOT NULL,
	"summary" text NOT NULL,
	"target_type" text,
	"target_id" text,
	"target_label" text,
	"meta" jsonb,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "activity_logs" ADD CONSTRAINT "activity_logs_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activity_logs_user_created_idx" ON "activity_logs" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "activity_logs_target_idx" ON "activity_logs" USING btree ("target_type","target_id","created_at");--> statement-breakpoint
CREATE INDEX "activity_logs_created_idx" ON "activity_logs" USING btree ("created_at");--> statement-breakpoint
-- Existing accounts start their timeline at the date they joined.
INSERT INTO "activity_logs" ("id", "user_id", "actor_name", "actor_email", "action", "category", "summary", "meta", "created_at")
SELECT gen_random_uuid(), "id", "name", "email", 'account.created', 'account', 'Account created', '{"backfilled":true}'::jsonb, "created_at"
FROM "user";
