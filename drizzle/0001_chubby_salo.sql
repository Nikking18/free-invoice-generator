CREATE TABLE "billing_events" (
	"id" text PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"type" text NOT NULL,
	"organization_id" text,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"payload_summary" jsonb
);
--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "billing_provider" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "billing_interval" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "current_period_end" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "cancel_at_period_end" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "billing_seat_item_id" text;--> statement-breakpoint
ALTER TABLE "billing_events" ADD CONSTRAINT "billing_events_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "billing_events_org_idx" ON "billing_events" USING btree ("organization_id");