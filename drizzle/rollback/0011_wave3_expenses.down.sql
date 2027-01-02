-- Reversible rollback for 0011_wave3_expenses.sql
-- Drops only the Wave 3 expenses table (its FKs and indexes go with it). Run 0015's rollback first.

DROP INDEX IF EXISTS "expenses_org_category_idx";
DROP INDEX IF EXISTS "expenses_org_client_idx";
DROP INDEX IF EXISTS "expenses_org_date_idx";
DROP TABLE IF EXISTS "expenses";
