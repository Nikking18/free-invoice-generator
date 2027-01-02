-- Reversible rollback for 0012_wave3_time_entries.sql
-- Drops only the Wave 3 time_entries table (its FKs and indexes go with it).

DROP INDEX IF EXISTS "time_entries_running_idx";
DROP INDEX IF EXISTS "time_entries_org_client_idx";
DROP INDEX IF EXISTS "time_entries_org_date_idx";
DROP TABLE IF EXISTS "time_entries";
