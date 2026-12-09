CREATE TABLE "campaign_contact_groups" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "campaign_contacts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"group_id" uuid NOT NULL,
	"name" text,
	"phone" text,
	"email" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "campaign_contacts_has_address" CHECK ("campaign_contacts"."phone" is not null or "campaign_contacts"."email" is not null)
);
--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "contact_group_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "campaign_contact_groups" ADD CONSTRAINT "campaign_contact_groups_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_contacts" ADD CONSTRAINT "campaign_contacts_group_id_campaign_contact_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."campaign_contact_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_contacts_group_phone_uniq" ON "campaign_contacts" USING btree ("group_id","phone");--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_contacts_group_email_uniq" ON "campaign_contacts" USING btree ("group_id","email");