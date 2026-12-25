-- Reversible rollback for 0008_wave1_tax_reminders_recurring.sql
-- Safe on existing invoice, organization, and recurring_schedules data: only drops new nullable columns.

ALTER TABLE "recurring_schedules" DROP COLUMN IF EXISTS "max_runs";
ALTER TABLE "recurring_schedules" DROP COLUMN IF EXISTS "end_date";
ALTER TABLE "organization" DROP COLUMN IF EXISTS "reminder_config_json";
ALTER TABLE "invoices" DROP COLUMN IF EXISTS "reminder_snoozed_until";
ALTER TABLE "invoices" DROP COLUMN IF EXISTS "tax_rate_ppm";
