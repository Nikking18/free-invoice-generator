# FreeInvoice A/B Testing Backlog (Traffic-Gated, Zero Runtime Bloat)

**Date:** `2026-12-23` · **Status:** Ready to run once organic/ad traffic reaches the minimum sample size per variant (no client-side A/B scripts or flicker added today).

*(Assumes 95% two-sided confidence, 80% power, fixed-horizon stopping rule — do not peek or stop early.)*

| ID | Surface & Single Variable | Hypothesis | Primary Metric | Guardrail Metric | Min. Sample / Variant |
|---|---|---|---|---|---|
| **EXP-01** | `/tools/*` post-PDF CTA copy *(Control: "Save this invoice free in the cloud" vs. Variant: "Send automatic reminders so you get paid faster — 0% fee")* | Because solo freelancers leave Invoice2go over missed follow-ups and high fees, framing the signup around automated reminders lifts tool → signup conversion by **20%+** relative. | Tool visitor → completed signup rate | PDF download completion rate (must not drop) | `~14,000` (from `3%` baseline) or `~8,200` (from `5%` baseline) |
| **EXP-02** | `/pricing` Pro anchor *(Control: `$10/mo` solo card vs. Variant: `$10/mo` + single factual line `"Compare vs Invoice2go Premium ($44.99/mo)"` linking `/compare/invoice2go-alternative`)* | Because price anxiety drives bounce on unfamiliar invoicing tools, a sourced value anchor lifts pricing → trial start by **20%+** relative. | Pricing view → checkout start rate | Day-7 trial cancel / refund rate | `~14,000` (from `3%` baseline) |
| **EXP-03** | `/dashboard` 3-step checklist order *(Control: Client → Invoice → Record Payment vs. Variant: Invoice → Share Link → Record Payment)* | Letting new users send their first invoice before creating a separate client record shortens time-to-first-value and boosts 7-day activation. | `%` new cloud users creating + sending 1st invoice in 48 hrs | Client record creation rate in week 1 | `~3,800` (from `10%` baseline) |

## Pre-Launch Rules
1. Never add client-side flicker or test two changes at once.
2. Pre-commit to the sample size above and run for full 2–4 week business cycles.
3. Keep comparisons strictly factual, dated, and non-affiliated (zero competitor logos or Trustpilot review-count headlines).
4. Document any ad-platform change or pricing promo during the test window as a confound.
