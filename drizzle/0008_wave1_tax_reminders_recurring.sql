ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "tax_rate_ppm" integer;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN IF NOT EXISTS "reminder_snoozed_until" date;--> statement-breakpoint
ALTER TABLE "organization" ADD COLUMN IF NOT EXISTS "reminder_config_json" jsonb;--> statement-breakpoint
ALTER TABLE "recurring_schedules" ADD COLUMN IF NOT EXISTS "end_date" date;--> statement-breakpoint
ALTER TABLE "recurring_schedules" ADD COLUMN IF NOT EXISTS "max_runs" integer;
