CREATE TABLE "sms_accounts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text,
	"contestant_id" uuid,
	"balance" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sms_accounts_one_owner" CHECK (("sms_accounts"."user_id" is null) <> ("sms_accounts"."contestant_id" is null)),
	CONSTRAINT "sms_accounts_balance_not_negative" CHECK ("sms_accounts"."balance" >= 0)
);
--> statement-breakpoint
CREATE TABLE "sms_broadcast_recipients" (
	"id" uuid PRIMARY KEY NOT NULL,
	"broadcast_id" uuid NOT NULL,
	"phone" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"error" text,
	"sent_at" timestamp with time zone,
	CONSTRAINT "sms_broadcast_recipients_status_values" CHECK ("sms_broadcast_recipients"."status" in ('pending', 'sending', 'sent', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "sms_broadcasts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"event_id" uuid NOT NULL,
	"account_id" uuid,
	"sender_type" text NOT NULL,
	"user_id" text,
	"contestant_id" uuid,
	"group_names" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"message" text NOT NULL,
	"segments" integer NOT NULL,
	"recipients" integer NOT NULL,
	"credits_charged" integer NOT NULL,
	"credits_refunded" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'sending' NOT NULL,
	"sent" integer DEFAULT 0 NOT NULL,
	"failed" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "sms_broadcasts_sender_values" CHECK ("sms_broadcasts"."sender_type" in ('organiser', 'nominee')),
	CONSTRAINT "sms_broadcasts_status_values" CHECK ("sms_broadcasts"."status" in ('sending', 'done', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "sms_bundles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"credits" integer NOT NULL,
	"price" double precision NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sms_bundles_credits_positive" CHECK ("sms_bundles"."credits" > 0),
	CONSTRAINT "sms_bundles_price_not_negative" CHECK ("sms_bundles"."price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "sms_contact_groups" (
	"id" uuid PRIMARY KEY NOT NULL,
	"event_id" uuid NOT NULL,
	"name" text NOT NULL,
	"source" text DEFAULT 'list' NOT NULL,
	"nominees_can_send" boolean DEFAULT false NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sms_contact_groups_source_values" CHECK ("sms_contact_groups"."source" in ('list', 'voters', 'nominees'))
);
--> statement-breakpoint
CREATE TABLE "sms_contacts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"group_id" uuid NOT NULL,
	"phone" text NOT NULL,
	"name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sms_credit_ledger" (
	"id" uuid PRIMARY KEY NOT NULL,
	"account_id" uuid NOT NULL,
	"change" integer NOT NULL,
	"balance_after" integer NOT NULL,
	"kind" text NOT NULL,
	"request_id" uuid,
	"bundle_id" uuid,
	"broadcast_id" uuid,
	"amount_paid" double precision,
	"note" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sms_credit_ledger_kind_values" CHECK ("sms_credit_ledger"."kind" in ('purchase', 'adjustment', 'send', 'refund'))
);
--> statement-breakpoint
CREATE TABLE "sms_credit_requests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"account_id" uuid NOT NULL,
	"event_id" uuid,
	"bundle_id" uuid,
	"bundle_name" text NOT NULL,
	"credits" integer NOT NULL,
	"price" double precision NOT NULL,
	"note" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"requested_by" text,
	"handled_by" text,
	"handled_at" timestamp with time zone,
	"admin_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sms_credit_requests_status_values" CHECK ("sms_credit_requests"."status" in ('pending', 'credited', 'declined', 'cancelled'))
);
--> statement-breakpoint
ALTER TABLE "sms_accounts" ADD CONSTRAINT "sms_accounts_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sms_accounts" ADD CONSTRAINT "sms_accounts_contestant_id_contestants_id_fk" FOREIGN KEY ("contestant_id") REFERENCES "public"."contestants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sms_broadcast_recipients" ADD CONSTRAINT "sms_broadcast_recipients_broadcast_id_sms_broadcasts_id_fk" FOREIGN KEY ("broadcast_id") REFERENCES "public"."sms_broadcasts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sms_broadcasts" ADD CONSTRAINT "sms_broadcasts_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sms_broadcasts" ADD CONSTRAINT "sms_broadcasts_account_id_sms_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."sms_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sms_broadcasts" ADD CONSTRAINT "sms_broadcasts_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sms_broadcasts" ADD CONSTRAINT "sms_broadcasts_contestant_id_contestants_id_fk" FOREIGN KEY ("contestant_id") REFERENCES "public"."contestants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sms_contact_groups" ADD CONSTRAINT "sms_contact_groups_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sms_contact_groups" ADD CONSTRAINT "sms_contact_groups_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sms_contacts" ADD CONSTRAINT "sms_contacts_group_id_sms_contact_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."sms_contact_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sms_credit_ledger" ADD CONSTRAINT "sms_credit_ledger_account_id_sms_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."sms_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sms_credit_ledger" ADD CONSTRAINT "sms_credit_ledger_request_id_sms_credit_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."sms_credit_requests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sms_credit_ledger" ADD CONSTRAINT "sms_credit_ledger_bundle_id_sms_bundles_id_fk" FOREIGN KEY ("bundle_id") REFERENCES "public"."sms_bundles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sms_credit_ledger" ADD CONSTRAINT "sms_credit_ledger_broadcast_id_sms_broadcasts_id_fk" FOREIGN KEY ("broadcast_id") REFERENCES "public"."sms_broadcasts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sms_credit_ledger" ADD CONSTRAINT "sms_credit_ledger_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sms_credit_requests" ADD CONSTRAINT "sms_credit_requests_account_id_sms_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."sms_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sms_credit_requests" ADD CONSTRAINT "sms_credit_requests_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sms_credit_requests" ADD CONSTRAINT "sms_credit_requests_bundle_id_sms_bundles_id_fk" FOREIGN KEY ("bundle_id") REFERENCES "public"."sms_bundles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sms_credit_requests" ADD CONSTRAINT "sms_credit_requests_requested_by_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sms_credit_requests" ADD CONSTRAINT "sms_credit_requests_handled_by_user_id_fk" FOREIGN KEY ("handled_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sms_accounts_user_uniq" ON "sms_accounts" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sms_accounts_contestant_uniq" ON "sms_accounts" USING btree ("contestant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sms_broadcast_recipients_uniq" ON "sms_broadcast_recipients" USING btree ("broadcast_id","phone");--> statement-breakpoint
CREATE INDEX "sms_broadcast_recipients_status_idx" ON "sms_broadcast_recipients" USING btree ("broadcast_id","status");--> statement-breakpoint
CREATE INDEX "sms_broadcasts_event_idx" ON "sms_broadcasts" USING btree ("event_id","created_at");--> statement-breakpoint
CREATE INDEX "sms_broadcasts_contestant_idx" ON "sms_broadcasts" USING btree ("contestant_id","created_at");--> statement-breakpoint
CREATE INDEX "sms_contact_groups_event_idx" ON "sms_contact_groups" USING btree ("event_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "sms_contact_groups_auto_uniq" ON "sms_contact_groups" USING btree ("event_id","source") WHERE "sms_contact_groups"."source" <> 'list';--> statement-breakpoint
CREATE UNIQUE INDEX "sms_contacts_group_phone_uniq" ON "sms_contacts" USING btree ("group_id","phone");--> statement-breakpoint
CREATE INDEX "sms_credit_ledger_account_idx" ON "sms_credit_ledger" USING btree ("account_id","created_at");--> statement-breakpoint
CREATE INDEX "sms_credit_ledger_created_idx" ON "sms_credit_ledger" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "sms_credit_requests_status_idx" ON "sms_credit_requests" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "sms_credit_requests_account_idx" ON "sms_credit_requests" USING btree ("account_id","created_at");