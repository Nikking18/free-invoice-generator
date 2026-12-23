-- Reversible rollback for 0006_r2a_ar_automation.sql
-- Safe on existing invoice data: only drops tables, indexes, and additive columns introduced by 0006.

DROP INDEX IF EXISTS "recurring_schedules_active_next_run_idx";
DROP INDEX IF EXISTS "payments_org_idempotency_uidx";
DROP INDEX IF EXISTS "payments_org_invoice_paid_idx";
DROP INDEX IF EXISTS "payments_provider_payment_uidx";
DROP INDEX IF EXISTS "notifications_status_scheduled_idx";
DROP INDEX IF EXISTS "credit_notes_org_invoice_idx";
DROP INDEX IF EXISTS "credit_notes_org_number_uidx";

DROP TABLE IF EXISTS "recurring_schedules";
DROP TABLE IF EXISTS "notifications";
DROP TABLE IF EXISTS "credit_notes";
DROP TABLE IF EXISTS "payments";

ALTER TABLE "tax_rates" DROP COLUMN IF EXISTS "calculation_mode";
ALTER TABLE "organization" DROP COLUMN IF EXISTS "review_link_url";
ALTER TABLE "organization" DROP COLUMN IF EXISTS "ftu_checklist_dismissed_at";
ALTER TABLE "invoices" DROP COLUMN IF EXISTS "withholding_rate_bps";
ALTER TABLE "invoices" DROP COLUMN IF EXISTS "tax_mode";
ALTER TABLE "invoices" DROP COLUMN IF EXISTS "reminder_enabled";
ALTER TABLE "invoices" DROP COLUMN IF EXISTS "converted_from_id";
ALTER TABLE "invoices" DROP COLUMN IF EXISTS "estimate_approved_by";
ALTER TABLE "invoices" DROP COLUMN IF EXISTS "estimate_approved_at";
ALTER TABLE "invoices" DROP COLUMN IF EXISTS "deposit_required_mu";
