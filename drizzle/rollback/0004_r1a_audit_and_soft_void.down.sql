-- Reversible rollback for 0004_r1a_audit_and_soft_void.sql
-- Safe on existing invoice data: only drops columns/table added by 0004.
-- Note: In production, take a backup before dropping audit_logs.

DROP INDEX IF EXISTS "audit_logs_entity_idx";
DROP INDEX IF EXISTS "audit_logs_org_created_idx";
DROP TABLE IF EXISTS "audit_logs";
ALTER TABLE "invoices" DROP COLUMN IF EXISTS "void_reason";
ALTER TABLE "invoices" DROP COLUMN IF EXISTS "voided_at";

-- Production hardening reference (run manually with DB superuser after 0004):
-- REVOKE UPDATE, DELETE ON TABLE "audit_logs" FROM <app_db_role>;
