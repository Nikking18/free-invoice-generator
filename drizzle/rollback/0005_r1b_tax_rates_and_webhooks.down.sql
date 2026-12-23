-- Reversible rollback for 0005_r1b_tax_rates_and_webhooks.sql
-- Safe on existing invoice data: only drops tables and indexes added by 0005.
-- Note: In production, take a backup before dropping webhook_events or tax_rates.

DROP INDEX IF EXISTS "webhook_events_status_idx";
DROP INDEX IF EXISTS "webhook_events_org_received_idx";
DROP INDEX IF EXISTS "webhook_events_provider_event_uidx";
DROP TABLE IF EXISTS "webhook_events";
DROP INDEX IF EXISTS "tax_rates_org_default_uidx";
DROP INDEX IF EXISTS "tax_rates_org_active_idx";
DROP TABLE IF EXISTS "tax_rates";
