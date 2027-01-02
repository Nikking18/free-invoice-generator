# Deploy & Incident Runbook (`egretbill.com`)

Practical guide for the **founder** (no coding needed) and **on-call operator** covering rollbacks, database recovery, Autopilot kill switches, billing webhook recovery, and live health checks.

For database backups, Neon PITR, and least-privilege checks, see [backup-restore.md](backup-restore.md). For legal/security breach notification timelines, see [INCIDENT_RESPONSE_GUIDE.md](../compliance/INCIDENT_RESPONSE_GUIDE.md).

> **Zero-secret rule:** Never paste API keys, webhook secrets, database URLs, or customer data into git commits, tickets, chat, or screenshots.

---

## 1. Quick Health Verification

1. **Automated readiness probe:** Open `https://www.egretbill.com/api/health` (or run `curl -i https://www.egretbill.com/api/health`).
   - Healthy response: HTTP `200`, `Cache-Control: no-store`, body `{"ok":true,"db":"ok"}`.
   - Degraded DB response: HTTP `503`, body `{"ok":false,"db":"error"}` (times out after 7 seconds — sized to survive Vercel/Neon cold starts while staying under `uptime.yml`'s 15s curl timeout).
   - Rate-limited: HTTP `429` (`60` requests / `60s` per IP).
2. **Admin console readiness:** Sign in as super-admin at `https://www.egretbill.com/admin` → open **System Health** and check:
   - **Production Env Readiness:** should read **Ready** (missing key names only are listed if anything is unset — values are never exposed).
   - **Dodo Payments:** should read **Live Mode** (never **Test Mode** or **Misconfigured**).
   - **Autopilot AI & Queue:** confirms Cloudflare Workers AI, Upstash QStash signing keys, and whether any emergency kill switch is active.
3. **Full live watchdog (operator):** Run `node scripts/live-qa-audit.mjs` from the repo root (expects `15/15` checks green).

---

## 2. Vercel Instant Rollback (Bad Deploy)

Use this first if a production deploy causes errors, blank pages, or broken checkout.

1. Open the Vercel project dashboard: **Deployments** tab for `egretbill`.
2. Find the most recent **Production** deployment before the incident that shows status **Ready**.
3. Click the `…` menu on that deployment → select **Instant Rollback** → confirm.
4. Re-check `https://www.egretbill.com/api/health` returns `200 {"ok":true,"db":"ok"}` and spot-check `/`, `/pricing`, and `/builder`.
5. Note the rolled-back deployment ID and open a revert PR on GitHub before shipping forward again.

---

## 3. Database Migration & `.down.sql` Rollback

Every production migration **must** be tested with its `.down.sql` rollback on an isolated Neon branch before touching production. See [backup-restore.md](backup-restore.md) for full branching and restore checklists.

- **Validate schema & journal locally first:**
  ```powershell
  npx drizzle-kit check
  ```
- **Apply forward migrations (owner role only via `DATABASE_URL_UNPOOLED`):**
  1. Confirm you have a recent Neon recovery point or verified logical snapshot (see [backup-restore.md](backup-restore.md), Section 3).
  2. Pull `DATABASE_URL_UNPOOLED` into a temp file outside the repo inside a `try { ... } finally { ... }` cleanup block and run `npx drizzle-kit migrate`.
  3. Confirm the app's runtime role (`app_runtime`) has `SELECT`/`INSERT`/`UPDATE`/`DELETE` on any new table, while `audit_logs` keeps `UPDATE=false`, `DELETE=false`, `TRUNCATE=false`.
- **Rollback using `drizzle/rollback/*.down.sql`:**
  1. Roll back Vercel code **first** if the app is actively reading/writing the removed columns or tables.
  2. Run the matching `drizzle/rollback/<migration>.down.sql` script against `DATABASE_URL_UNPOOLED` in reverse dependency order (for example, `0015` before `0011` — check the comment at the top of the `.down.sql` file).
  3. Verify `https://www.egretbill.com/api/health` returns `200` and smoke-check affected dashboards.
  4. If data was accidentally deleted or corrupted, restore into a **new Neon branch** via PITR (`backup-restore.md`, Section 3A) rather than overwriting `main` blindly.

---

## 4. Autopilot Emergency Kill Switches

Autopilot ships with three environment-variable kill switches. Changing any variable in **Vercel → Project Settings → Environment Variables (Production)** requires triggering a **Redeploy** (no code edit needed) to take effect immediately:

| Variable | Value to stop | What it stops |
| :--- | :--- | :--- |
| `AUTOPILOT_GLOBAL_KILL` | `true` | Stops **all** Autopilot LLM calls, inbound email drafting, and QStash auto-send worker jobs immediately. |
| `AUTOPILOT_DISABLE_LLM` | `true` | Disables Cloudflare Workers AI extraction (Smart Paste & email drafting) while keeping core invoicing untouched. |
| `AUTOPILOT_DISABLE_INBOUND` | `true` | Stops processing forwarded inbound emails into drafts (`POST /api/webhooks/resend`). |

After enabling a switch:
1. Trigger a **Production Redeploy** in Vercel.
2. Confirm `/admin` → **System Health** → **Autopilot AI & Queue** displays the active kill switch name(s).
3. To re-enable normal service, set the variable back to `false` (or remove it) and redeploy.

---

## 5. Dodo Payments Billing & Webhook Recovery

EgretBill treats Dodo Payments as the source of truth for paid subscriptions (`Pro` `$15/mo` / `$144/yr`, `Business` `$35/mo` / `$336/yr` incl. 3 seats, `+$7/mo` / `+$60/yr` extra seat; `0%` platform fee).

1. **Check environment guard:** If `/admin` → **System Health** → **Dodo Payments** shows **Misconfigured**, check Vercel Production env vars: `DODO_PAYMENTS_ENVIRONMENT` must be `live_mode` (or unset, which defaults to `live_mode` in production) — never `test_mode`. Redeploy after fixing.
2. **Check failed webhook deliveries:**
   - In EgretBill: open `/admin` → **Activity / Webhooks** and look for failed Dodo webhook entries (`webhook_events`).
   - In Dodo Payments Dashboard (`https://app.dodopayments.com`): check **Webhooks** for `POST https://www.egretbill.com/api/webhooks/dodo` (confirm `DODO_PAYMENTS_WEBHOOK_KEY` matches Vercel Production).
3. **Replay / resync a customer:**
   - Use **Resend** in the Dodo Dashboard for any failed event (webhook handling is idempotent by event ID).
   - Confirm the customer's workspace plan, seat count, and renewal date match under `/admin` → **Workspaces**.
   - Never manually override an active Dodo subscription without verifying Dodo Dashboard status first.

---

## 6. Incident Owner & Process

- **Primary incident owner:** Founder (`support@egretbill.com`).
- **Verified live billing E2E:** Founder confirmed a live Dodo Payments checkout test working on `2027-01-02`.
- **Accepted solo-founder operational posture:**
  - GitHub `main` branch protection requires CI (`Typecheck, Lint, Test & Build`, `strict: true`) with force-pushes and deletions disabled; `enforce_admins: false` and `required_pull_request_reviews: null` are accepted for solo-founder operation.
  - Multi-tenant isolation is enforced in the app query layer (`withOrgScope` + `organization_id` predicates on every scoped table) using the least-privilege `app_runtime` DB role; DB-level RLS policies are planned as post-scale defense-in-depth.
- **Triage sequence:**
  1. **Contain** — verify `/api/health`; use Vercel Instant Rollback (Section 2) or an Autopilot kill switch (Section 4) if user-facing traffic or emails are affected.
  2. **Assess scope** — check `/admin` (System Health + Activity/Webhooks) and Vercel runtime logs (never paste secrets or PII).
  3. **Communicate** — if a customer workflow or billing state is impacted, email affected customers from `support@egretbill.com` with clear status and ETA.
  4. **Fix forward cleanly** — ship a tested PR (`npm run typecheck`, `npm run lint`, `npx vitest run --maxWorkers=2`, `npm run build` green in GitHub Actions CI).
  5. **Post-incident note** — add a brief entry describing root cause, rollback/fix used, and preventive test added.
