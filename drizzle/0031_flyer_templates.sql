ALTER TABLE "event_flyers" DROP CONSTRAINT "event_flyers_kind_values";--> statement-breakpoint
ALTER TABLE "event_flyer_kits" ADD COLUMN "template_flyer_id" uuid;--> statement-breakpoint
ALTER TABLE "event_flyer_kits" ADD COLUMN "template_locked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "event_flyer_kits" ADD COLUMN "template_locked_by" text;--> statement-breakpoint
ALTER TABLE "event_flyers" ADD COLUMN "template_id" uuid;--> statement-breakpoint
ALTER TABLE "event_flyer_kits" ADD CONSTRAINT "event_flyer_kits_template_flyer_id_event_flyers_id_fk" FOREIGN KEY ("template_flyer_id") REFERENCES "public"."event_flyers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_flyer_kits" ADD CONSTRAINT "event_flyer_kits_template_locked_by_user_id_fk" FOREIGN KEY ("template_locked_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_flyers" ADD CONSTRAINT "event_flyers_template_id_event_flyers_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."event_flyers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_flyers" ADD CONSTRAINT "event_flyers_kind_values" CHECK ("event_flyers"."kind" in ('template', 'nominee', 'countdown'));