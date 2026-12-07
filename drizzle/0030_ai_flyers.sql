CREATE TABLE "event_flyer_kits" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"logo_url" text,
	"theme" text,
	"colors" text,
	"sponsors" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"organizers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "event_flyers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"event_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"contestant_id" uuid,
	"inspiration_id" uuid,
	"format" text NOT NULL,
	"engine" text NOT NULL,
	"model" text,
	"countdown_target" timestamp with time zone,
	"countdown_label" text,
	"exact_strip" boolean DEFAULT true NOT NULL,
	"notes" text,
	"prompt" text,
	"status" text DEFAULT 'queued' NOT NULL,
	"error" text,
	"image_url" text,
	"proof" jsonb,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "event_flyers_kind_values" CHECK ("event_flyers"."kind" in ('nominee', 'countdown')),
	CONSTRAINT "event_flyers_format_values" CHECK ("event_flyers"."format" in ('post', 'story', 'square')),
	CONSTRAINT "event_flyers_engine_values" CHECK ("event_flyers"."engine" in ('openai', 'gemini', 'higgsfield')),
	CONSTRAINT "event_flyers_status_values" CHECK ("event_flyers"."status" in ('queued', 'designing', 'rendering', 'done', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "flyer_inspirations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" text,
	"title" text NOT NULL,
	"kind" text DEFAULT 'any' NOT NULL,
	"image_url" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "flyer_inspirations_kind_values" CHECK ("flyer_inspirations"."kind" in ('nominee', 'countdown', 'any'))
);
--> statement-breakpoint
ALTER TABLE "event_flyer_kits" ADD CONSTRAINT "event_flyer_kits_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_flyer_kits" ADD CONSTRAINT "event_flyer_kits_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_flyers" ADD CONSTRAINT "event_flyers_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_flyers" ADD CONSTRAINT "event_flyers_contestant_id_contestants_id_fk" FOREIGN KEY ("contestant_id") REFERENCES "public"."contestants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_flyers" ADD CONSTRAINT "event_flyers_inspiration_id_flyer_inspirations_id_fk" FOREIGN KEY ("inspiration_id") REFERENCES "public"."flyer_inspirations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_flyers" ADD CONSTRAINT "event_flyers_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flyer_inspirations" ADD CONSTRAINT "flyer_inspirations_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "flyer_inspirations" ADD CONSTRAINT "flyer_inspirations_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "event_flyers_event_idx" ON "event_flyers" USING btree ("event_id","created_at");--> statement-breakpoint
CREATE INDEX "flyer_inspirations_owner_idx" ON "flyer_inspirations" USING btree ("owner_id","created_at");