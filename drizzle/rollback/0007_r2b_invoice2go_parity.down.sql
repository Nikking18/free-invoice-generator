-- Reversible rollback for 0007_r2b_invoice2go_parity.sql
-- Safe on existing invoice, client, and organization data: only drops new tables/columns and restores the 2-column payments unique index.

DROP INDEX IF EXISTS "payments_provider_payment_uidx";
CREATE UNIQUE INDEX "payments_provider_payment_uidx" ON "payments" USING btree ("provider","provider_payment_id") WHERE "payments"."provider_payment_id" IS NOT NULL;

DROP INDEX IF EXISTS "invoice_attachments_org_invoice_idx";
DROP TABLE IF EXISTS "invoice_attachments";

ALTER TABLE "organization" DROP CONSTRAINT IF EXISTS "organization_stripe_connect_account_id_unique";
ALTER TABLE "organization" DROP COLUMN IF EXISTS "stripe_connect_connected_at";
ALTER TABLE "organization" DROP COLUMN IF EXISTS "stripe_connect_details_submitted";
ALTER TABLE "organization" DROP COLUMN IF EXISTS "stripe_connect_payouts_enabled";
ALTER TABLE "organization" DROP COLUMN IF EXISTS "stripe_connect_charges_enabled";
ALTER TABLE "organization" DROP COLUMN IF EXISTS "stripe_connect_account_id";

ALTER TABLE "invoices" DROP COLUMN IF EXISTS "estimate_signed_ip_hash";
ALTER TABLE "invoices" DROP COLUMN IF EXISTS "estimate_signer_email";
ALTER TABLE "invoices" DROP COLUMN IF EXISTS "estimate_signer_title";
ALTER TABLE "invoices" DROP COLUMN IF EXISTS "estimate_signature_data";
ALTER TABLE "invoices" DROP COLUMN IF EXISTS "estimate_signature_type";

ALTER TABLE "clients" DROP CONSTRAINT IF EXISTS "clients_statement_token_unique";
ALTER TABLE "clients" DROP COLUMN IF EXISTS "statement_token";
