CREATE TABLE "invoice_attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"invoice_id" uuid NOT NULL,
	"storage_key" text NOT NULL,
	"file_name" text NOT NULL,
	"content_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"sha256" text NOT NULL,
	"uploaded_by_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP INDEX "payments_provider_payment_uidx";--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "statement_token" text;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "estimate_signature_type" text;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "estimate_signature_data" text;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "estimate_signer_title" text;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "estimate_signer_email" text;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "estimate_signed_ip_hash" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "stripe_connect_account_id" text;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "stripe_connect_charges_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "stripe_connect_payouts_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "stripe_connect_details_submitted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN "stripe_connect_connected_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "invoice_attachments" ADD CONSTRAINT "invoice_attachments_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_attachments" ADD CONSTRAINT "invoice_attachments_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_attachments" ADD CONSTRAINT "invoice_attachments_uploaded_by_user_id_user_id_fk" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "invoice_attachments_org_invoice_idx" ON "invoice_attachments" USING btree ("organization_id","invoice_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "payments_provider_payment_uidx" ON "payments" USING btree ("provider","provider_payment_id","invoice_id") WHERE "payments"."provider_payment_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_statement_token_unique" UNIQUE("statement_token");--> statement-breakpoint
ALTER TABLE "organization" ADD CONSTRAINT "organization_stripe_connect_account_id_unique" UNIQUE("stripe_connect_account_id");--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "invoice_attachments" TO app_runtime;
  END IF;
END $$;