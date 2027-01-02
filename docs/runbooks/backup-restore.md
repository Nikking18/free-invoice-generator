# Backup & Restore Runbook (`egretbill.com`)

This runbook explains, in plain English and concrete commands, how EgretBill's production PostgreSQL database is backed up, restored, and verified. It is written for both the **founder** (no coding needed) and an **on-call engineer**.

> [!IMPORTANT]
> **Mandatory Standing Rule:** Test every future migration and its `.down.sql` rollback on an isolated Neon branch **before** merging or running against production.

> [!NOTE]
> **Deferred Scope (Not R1b):** An automated `audit_logs` retention and cold-archival policy is explicitly tracked as a **later task** (not part of R1b). Until then, `audit_logs` rows remain append-only indefinitely.

---

## 1. Plain-English Overview (For the Founder)

- **Where live customer data lives:** A managed PostgreSQL database named `egretbill-db` (database `neondb`), hosted on Neon via the **Vercel Marketplace** integration.
- **Safety lock on audit history:** The live website connects with a restricted user (`app_runtime`) that **cannot edit or delete** entries in `audit_logs`, and cannot create or drop tables. Only migrations use the owner account (`neondb_owner`).
- **How we practice recovery:** We take a read-only copy of production into a separate, disposable Neon staging branch (`egretbill-r1a-staging`), verify that every single table, checksum, and invoice dollar total matches 1-for-1, test that the app reads the restored data cleanly, and then delete the disposable branch so customer data never sits around in staging.
- **Zero-secret rule:** Never paste database URLs, passwords, tokens, or raw customer data into chat, git commits, runbooks, or logs.

---

## 2. Production & Staging Database Facts

| Property | Value |
| :--- | :--- |
| Production resource | Vercel Marketplace Neon `egretbill-db` (`neondb`) |
| PostgreSQL version | `18.7 (70668ff2)` (`aws-us-east-1`) |
| Direct host (migrations / read-only backup) | `<PROD_DB_DIRECT_HOST>` |
| Pooled host (live app traffic) | `<PROD_DB_POOLED_HOST>` |
| Owner role (`DATABASE_URL_UNPOOLED`) | `neondb_owner` (`integration-store-secret`, all envs) |
| Runtime role (Prod `DATABASE_URL`) | `app_runtime` (`LOGIN`, `rolsuper=false`, `rolbypassrls=false`; Vercel `sensitive` var scoped to `production` only) |
| Preview/Dev `DATABASE_URL` | Integration var narrowed to `["preview","development"]` |
| `audit_logs` immutability | `REVOKE UPDATE, DELETE ON TABLE "audit_logs" FROM app_runtime` (`SELECT=true`, `INSERT=true`, `UPDATE=false`, `DELETE=false`, `TRUNCATE=false`, `public CREATE=false`) |
| Isolated staging project | `egretbill-r1a-staging` (`<STAGING_PROJECT_ID>`, personal org `<STAGING_ORG_ID>`, PG 18, `aws-us-east-1`, `0.25 CU`) |
| Staging default branch | `main` (`<STAGING_MAIN_BRANCH_ID>`) — **keep untouched** for migration/rollback drills |
| Staging history retention (Free plan) | `6 hours` (verify production retention window directly in Vercel Storage → `egretbill-db` before relying on PITR) |

> **SSL Note:** Always pass `sslmode=verify-full` (current `pg-connection-string` treats `require` as `verify-full` and warns that future `pg` v9 / `pg-connection-string` v3 will weaken `require` to libpq semantics).

> **Vercel Sensitive Var Note:** `vercel env pull --environment=production` masks the `sensitive` Production `DATABASE_URL`. Always inspect metadata via `vercel api /v9/projects/egretbill/env --scope <VERCEL_TEAM_SCOPE>` (stripping `value`) rather than expecting the URL back on pull.

---

## 3. Backup Options

### Option A — Point-in-Time Recovery (PITR) on Neon

Neon records continuous Write-Ahead Log (WAL) history so you can branch or restore a database to any timestamp inside the project's retention window:

- **Staging / Neon CLI (personal org projects):**
  ```powershell
  # Create an inspection/recovery branch at an exact UTC timestamp
  neon branches create --project-id <STAGING_PROJECT_ID> --name recover-YYYYMMDD --parent "main@2026-12-23T09:00:00Z" --no-secrets

  # Or fetch a read-only point-in-time connection string in memory (never print it!)
  $env:RECOVERY_URL = (neon connection-string "main@2026-12-23T09:00:00Z" --project-id <STAGING_PROJECT_ID> --database-name neondb --ssl verify-full).Trim()
  ```
- **Production (`egretbill-db` on Vercel Marketplace):**
  1. Check the exact retention window on the Vercel Storage tab for `egretbill-db`.
  2. Open the Neon Console via Vercel Storage (if blocked by Keycloak `VERIFY_EMAIL`, see **Section 6**).
  3. Create a **new branch** at the target UTC timestamp (never overwrite `main` blindly). Verify row counts, invoice totals, and app queries (Section 4) before cutting traffic over.

### Option B — Logical Snapshot / Export (Zero Secrets on Disk)

Use this whenever practicing restores across Neon projects, taking pre-migration safety snapshots, or exporting beyond Neon's PITR retention window:

1. Pull `DATABASE_URL_UNPOOLED` into a **temp file outside the repository** (`$env:TEMP\fi_drill_prod.env`) and wrap the entire command in a PowerShell `try { ... } finally { ... }` block that removes the file and clears env vars even on error:
   ```powershell
   $tmpEnv = Join-Path $env:TEMP 'fi_drill_prod.env'
   try {
     vercel env pull $tmpEnv --environment=production --scope=<VERCEL_TEAM_SCOPE> --cwd <REPO_DIR> --yes *> $null
     # Run your read-only Node/pg export script reading DATABASE_URL_UNPOOLED from $tmpEnv
   } finally {
     Remove-Item Env:DATABASE_URL, Env:PROD_ENV_FILE -ErrorAction SilentlyContinue
     if (Test-Path $tmpEnv) { Remove-Item -LiteralPath $tmpEnv -Force }
   }
   ```
2. **Always** open the production connection inside `BEGIN READ ONLY` and abort if `current_database() !== 'neondb'` or the hostname is unexpected.
3. Preserve exact PostgreSQL text wire format (custom `pg` raw type parser + explicit `$n::<data_type>` casts) so `timestamptz` microseconds, `bigint` minor units (`*_mu`), `jsonb`, and sequences restore losslessly.
4. Add foreign keys **after** data load so self-referential/circular tables load cleanly while still validating every FK constraint.
5. Recreate secondary/partial indexes and call `setval(...)` on every sequence (including `drizzle.__drizzle_migrations_id_seq`).
6. If storing exports off-site for multi-year statutory retention (for example, tax/invoice archive rules), encrypt the archive at rest (e.g., KMS/age/GPG) outside the git repo and enforce strict access controls.

*(If `pg_dump` / `pg_restore` is installed in a disaster-recovery environment, `pg_dump --format=custom --no-owner --no-acl` against `DATABASE_URL_UNPOOLED` inside the same `try`/`finally` pattern is an equivalent alternative.)*

---

## 4. Step-by-Step Restore Verification Drill Checklist

Run this drill periodically (and before major schema changes):

1. **Create a fresh disposable Neon branch** inside `egretbill-r1a-staging` (`--no-secrets` so no URL prints):
   ```powershell
   neon branches create --project-id <STAGING_PROJECT_ID> --name r1b-backup-drill-YYYYMMDD --parent main --no-secrets
   ```
2. **Guardrails check:** Confirm the target drill endpoint hostname matches the new staging branch and **never** matches `<PROD_DB_HOST>`.
3. **Read-only snapshot from prod (`BEGIN READ ONLY`):** Capture all non-system schemas (`drizzle`, `public`), extensions, enums, sequences, tables, columns, constraints, indexes, triggers, every table's rows, and each table's canonical sorted-row SHA-256 digest in memory.
4. **Restore into the drill branch only:** Recreate schemas, tables, PK/UNIQUE/CHECK constraints, load rows, add FKs, create indexes, and restore sequences.
5. **1:1 parity checks (prod vs drill):**
   - [ ] Every table in `public` and `drizzle` exists with **exact row count match** and **zero extra tables**.
   - [ ] Canonical row SHA-256 checksum matches 1:1 on **every** table.
   - [ ] `invoices` aggregate (`COUNT(*)`, `SUM(grand_total_mu)`, `SUM(balance_due_mu)`) matches 1:1.
   - [ ] `drizzle.__drizzle_migrations` entry count, hashes, and `created_at` timestamps match 1:1.
6. **App-layer smoke check (against drill branch only):**
   - [ ] Pass the drill branch URL in memory (`DATABASE_URL`) to `tsx` and invoke `withOrgScope`, `serializeProfile`, `serializeInvoice`, and a `SELECT` against `audit_logs` (with `sslmode=verify-full`).
   - [ ] Confirm serialized `grandTotal` and `balanceDue` re-encode cleanly to exact integer minor units (`grand_total_mu`, `balance_due_mu`).
7. **Least-privilege role check:**
   - [ ] Read-only on prod: confirm `app_runtime` exists, `rolsuper=false`, `rolbypassrls=false`, `public CREATE=false`, `audit_logs` `SELECT=true`, `INSERT=true`, `UPDATE=false`, `DELETE=false`, `TRUNCATE=false`, and `invoices` `SELECT/INSERT/UPDATE/DELETE=true`.
   - [ ] On the drill branch only: create a disposable login role with the same grants + `REVOKE UPDATE, DELETE ON TABLE "public"."audit_logs"`, assert `UPDATE` and `DELETE` both fail with SQLSTATE **`42501`**, then drop the disposable role.
8. **Cleanup:**
   - [ ] Delete the disposable Neon drill branch so restored production data does not linger in staging (`neon branches delete <branch-name> --project-id <STAGING_PROJECT_ID>`).
   - [ ] Confirm `egretbill-r1a-staging` default branch `main` (`<STAGING_MAIN_BRANCH_ID>`) remains untouched.
   - [ ] Confirm no temp `.env` or dump files remain in `$env:TEMP` or the repository (`Test-Path` returns `False`).

---

## 5. Verified Drill Log — `2026-12-23` (T-R1b-05)

- **Window (UTC):** `2026-12-23T09:34:03.037Z` – `2026-12-23T09:35:00.987Z`
- **Source (read-only `BEGIN READ ONLY`):** `egretbill-db` (`<PROD_DB_DIRECT_HOST>` / `neondb`, role `neondb_owner`, PostgreSQL `18.7 (70668ff2)`)
- **Target (disposable staging branch):** `egretbill-r1a-staging` (`<STAGING_PROJECT_ID>`) → disposable branch `r1b-backup-drill-20261223` (`<DRILL_BRANCH_ID>`, `<STAGING_DRILL_HOST>`, PG `18.7 (70668ff2)`) — **deleted after verification**
- **Objects restored:** `2` schemas (`drizzle`, `public`), `19` base tables (`18` `public` + `1` `drizzle`), `1` sequence, `0` extensions, `0` enums, `0` triggers, `0` extra drill tables
- **Zero PII / zero secrets printed or persisted:** Verified via SHA-256 digests and aggregate counts only.

### Table-by-Table Parity (`19/19` Match)

| Table | Prod Rows | Drill Rows | Count Match | SHA-256 Match | Digest Prefix |
| :--- | ---: | ---: | :---: | :---: | :--- |
| `drizzle.__drizzle_migrations` | 5 | 5 | Yes | Yes | `c67295c66877` |
| `public.account` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.audit_logs` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.billing_events` | 6 | 6 | Yes | Yes | `c6b51dd0688a` |
| `public.billing_save_offers` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.business_profiles` | 1 | 1 | Yes | Yes | `856b1e85d42f` |
| `public.clients` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.invitation` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.invoice_deliveries` | 3 | 3 | Yes | Yes | `0fb5fe187abf` |
| `public.invoice_line_items` | 1 | 1 | Yes | Yes | `4227a947d0ad` |
| `public.invoices` | 1 | 1 | Yes | Yes | `58fec7521da9` |
| `public.member` | 1 | 1 | Yes | Yes | `9a50a991bd72` |
| `public.organization` | 1 | 1 | Yes | Yes | `eab0ceb2dc52` |
| `public.reusable_items` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.session` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.trial_claims` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.usage_monthly` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.user` | 1 | 1 | Yes | Yes | `f36934e9a533` |
| `public.verification` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |

### Key Financial & Migration Checks

- **`invoices` totals (exact minor units):**
  - Prod: `{ cnt: 1, sum_grand: "10000", sum_bal: "10000" }`
  - Drill: `{ cnt: 1, sum_grand: "10000", sum_bal: "10000" }` — **Match: Yes**
- **`drizzle.__drizzle_migrations` (`0000..0004`, `5/5` Match):**
  - `id=1` (`7befe37a3902`, `created_at=1797501151211`) — `0000_ordinary_viper`
  - `id=2` (`bae54bc1ad4a`, `created_at=1797504731252`) — `0001_chubby_salo`
  - `id=3` (`c3be85f3b2ef`, `created_at=1797506600139`) — `0002_whole_william_stryker`
  - `id=4` (`3326303a650d`, `created_at=1797844000000`) — `0003_trial_and_save_offers`
  - `id=5` (`b04d56ac2979`, `created_at=1798013786249`) — `0004_r1a_audit_and_soft_void`

### Privilege & `42501` Enforcement Check

- **Production read-only audit (`app_runtime`):** `exists=true`, `canLogin=true`, `isSuperuser=false`, `bypassRls=false`, `db_connect=true`, `public_usage=true`, `public_create=false`; `public.audit_logs`: `SELECT=true`, `INSERT=true`, `UPDATE=false`, `DELETE=false`, `TRUNCATE=false`; `public.invoices`: `SELECT=true`, `INSERT=true`, `UPDATE=true`, `DELETE=true`.
- **Drill branch active test (disposable role dropped afterward):** `invoices` `SELECT` count `1`, `audit_logs` `SELECT` count `0`, `UPDATE audit_logs ... WHERE false` → SQLSTATE **`42501`**, `DELETE FROM audit_logs WHERE false` → SQLSTATE **`42501`**.

### App Query Helper Smoke Test (Against Restored Drill Branch)

Exercised `withOrgScope`, `serializeProfile`, `serializeInvoice`, `toMinorUnits`, and `audit_logs` read via `tsx` (`DATABASE_URL` passed strictly in memory):

```json
{"ok":true,"orgCount":1,"profilesLoaded":1,"clientsCount":0,"itemsCount":0,"serializedCount":1,"totalLineItems":1,"allTotalsMatchMinorUnits":true,"sumGrandMinorUnits":"10000","sumBalMinorUnits":"10000","currencies":["USD"],"auditLogsCount":0}
```

### Cleanup Confirmed

- Temp env file deleted inside `finally` (`TMP_ENV_EXISTS_AFTER_FINALLY=False`).
- Disposable Neon drill branch `r1b-backup-drill-20261223` deleted after verification; `egretbill-r1a-staging` default branch `main` left untouched for `0005` + `0005.down.sql` migration/rollback testing.

---

## 5b. Verified Drill Log — `2027-01-02` (`0000`–`0015`, 34/34 Tables)

- **Window (UTC):** `2027-01-02T16:13:34.812Z` – `2027-01-02T16:14:07.757Z`
- **Source (read-only `BEGIN READ ONLY`):** `neondb` (`PostgreSQL 18.7 (70668ff2)`, TLS `verify-full` + `rejectUnauthorized: true`)
- **Target (disposable in-memory restore):** `PGlite` (`PostgreSQL 19.0 (PGlite 0.6.3)`, `diskWrites: 0`, destroyed automatically on exit)
- **Objects restored:** `2` schemas (`drizzle`, `public`), `0` extensions, `0` enums, `1` sequence, `34` base tables (`33` `public` + `1` `drizzle`), `50` pre-data constraints (PK/UNIQUE/CHECK), `53` FKs, `62` secondary/partial indexes, `1` function (`audit_logs_prevent_mutation`), `1` trigger (`audit_logs_immutable_trg`), `0` extra drill tables
- **RLS status (`public`):** `enabledCount: 0`, `disabledCount: 33` (multi-tenant isolation enforced in the app query layer via `withOrgScope`)
- **Zero PII / zero secrets / zero hostnames printed or persisted:** Verified via SHA-256 digests and aggregate counts only; temp env deleted in `finally` (`tempEnvDeleted: true`).

### Table-by-Table Parity (`34/34` Match)

| Table | Prod Rows | Drill Rows | Count Match | SHA-256 Match | Digest Prefix |
| :--- | ---: | ---: | :---: | :---: | :--- |
| `drizzle.__drizzle_migrations` | 16 | 16 | Yes | Yes | `4a6615e18200` |
| `public.account` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.agent_actions` | 2 | 2 | Yes | Yes | `387cd012ff39` |
| `public.ar_inbox_threads` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.ar_thread_messages` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.audit_logs` | 39 | 39 | Yes | Yes | `f7cd5e650e98` |
| `public.autopilot_jobs` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.autopilot_policies` | 1 | 1 | Yes | Yes | `efde127e4aba` |
| `public.billing_events` | 6 | 6 | Yes | Yes | `c6b51dd0688a` |
| `public.billing_save_offers` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.business_profiles` | 2 | 2 | Yes | Yes | `800ff39b863d` |
| `public.clients` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.credit_notes` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.expenses` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.inbound_drafts` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.invitation` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.invoice_attachments` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.invoice_deliveries` | 3 | 3 | Yes | Yes | `0fb5fe187abf` |
| `public.invoice_line_items` | 1 | 1 | Yes | Yes | `e886f0e7c3da` |
| `public.invoices` | 1 | 1 | Yes | Yes | `fc3c92c3cf63` |
| `public.member` | 2 | 2 | Yes | Yes | `8474a3ce18ac` |
| `public.notifications` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.organization` | 2 | 2 | Yes | Yes | `281bf29b22fa` |
| `public.payments` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.recurring_schedules` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.reusable_items` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.session` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.tax_rates` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.time_entries` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.trial_claims` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.usage_monthly` | 1 | 1 | Yes | Yes | `ffe4d714e8a1` |
| `public.user` | 2 | 2 | Yes | Yes | `3b843258c072` |
| `public.verification` | 0 | 0 | Yes | Yes | `e3b0c44298fc` |
| `public.webhook_events` | 13 | 13 | Yes | Yes | `83f579d33940` |

### Key Financial, Migration, Billing & Trigger Checks

- **`invoices` totals (exact minor units):** Prod `{"cnt":"1","sum_grand":"10000","sum_bal":"10000"}` === Drill `{"cnt":"1","sum_grand":"10000","sum_bal":"10000"}` (`match: true`).
- **`drizzle.__drizzle_migrations` (`0000`–`0015`):** `16/16` exact match (`digestPrefix: 4a6615e18200`).
- **`audit_logs_immutable_trg` check (disposable PGlite):** `updateBlocked: true` (`"audit_logs is append-only and cannot be UPDATEd"`), `deleteBlocked: true` (`"audit_logs is append-only and cannot be DELETEd"`).
- **`billing_events` non-PII summary (`totalRows: 6`):** `dodo/payment.succeeded: 1`, `dodo/subscription.active: 1`, `dodo/subscription.cancelled: 1`, `dodo/subscription.renewed: 1`, `dodo/subscription.updated: 2`.

---

## 6. Known Quirk: Neon Marketplace Keycloak `VERIFY_EMAIL` SSO

**Symptom:** Opening the Vercel-managed Neon Console (`egretbill-db`) from the Vercel dashboard can land on a Keycloak `VERIFY_EMAIL` / *"Almost there"* email-verification screen where SSO login stalls waiting for a verification email (especially if the Vercel account used a relay/masked email address or freshly federated SSO identity).

**Safe Workaround:**
1. **Check the Vercel primary email:** Verify the Vercel account's primary email is a direct, active inbox (not a private relay/blocked alias), and check spam/quarantine for the Neon verification link.
2. **Do not disconnect the Marketplace resource:** Never remove or unlink the Neon Marketplace integration in Vercel just to bypass console login — doing so risks detaching production database credentials.
3. **Use CLI + direct SQL for routine operations:** Pull `DATABASE_URL_UNPOOLED` transiently via `vercel env pull` into a temp file deleted in `finally` to run read-only audits, logical backups, and approved migrations (`sslmode=verify-full`). Run all branch-based migration/rollback and restore drills on the isolated personal Neon staging project (`egretbill-r1a-staging`, accessed via `neon` CLI), which is unaffected by Marketplace SSO.
4. **Escalation for Marketplace Console UI:** If you specifically need the Neon Marketplace Console UI (for example, to trigger a production PITR branch from the web UI), contact Vercel / Neon support to clear or resend the `VERIFY_EMAIL` action on the federated SSO user.

---

## 7. Migration & Rollback Standing Rule

Before merging **any** new migration (starting with `0005_r1b_tax_rates_and_webhooks.sql`):

1. Test the forward migration (`drizzle/XXXX_*.sql`) on an isolated branch of `egretbill-r1a-staging`.
2. Run `drizzle/rollback/XXXX_*.down.sql` on that branch and confirm all pre-existing tables, row counts, and `invoices` totals remain untouched.
3. Re-apply the forward migration on the same branch to confirm repeatability.
4. Run `npx drizzle-kit check` locally so `drizzle/meta/_journal.json` and snapshots match `lib/server/db/schema.ts`.
5. Only after all 4 steps pass, merge and run against production `egretbill-db` using `DATABASE_URL_UNPOOLED` (`neondb_owner`).
6. **Verify `app_runtime` privileges after every migration adding new tables** (e.g., `tax_rates` and `webhook_events` in `0005`, which conditionally runs `GRANT SELECT, INSERT, UPDATE, DELETE` when `app_runtime` exists):
   ```sql
   SELECT table_name,
          has_table_privilege('app_runtime', format('%I.%I', table_schema, table_name), 'SELECT') AS sel,
          has_table_privilege('app_runtime', format('%I.%I', table_schema, table_name), 'INSERT') AS ins,
          has_table_privilege('app_runtime', format('%I.%I', table_schema, table_name), 'UPDATE') AS upd,
          has_table_privilege('app_runtime', format('%I.%I', table_schema, table_name), 'DELETE') AS del
   FROM information_schema.tables
   WHERE table_schema = 'public' AND table_name IN ('tax_rates', 'webhook_events', 'audit_logs')
   ORDER BY table_name;
   ```
   Confirm `tax_rates` and `webhook_events` have `sel=ins=upd=del=true`, while `audit_logs` keeps `upd=false` and `del=false`.
