import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as LLMS_TXT_GET } from '../../app/llms.txt/route';
import { GET as TEAM_GET } from '../../app/api/v1/team/route';
import { POST as INVITE_POST } from '../../app/api/v1/team/invitations/route';
import { POST as INVITE_ACCEPT_POST } from '../../app/api/v1/team/invitations/[id]/accept/route';
import { PATCH as MEMBER_PATCH } from '../../app/api/v1/team/members/[id]/route';
import { calculateInvoiceTotals } from '../calculations';
import { getComparisonGuideBySlug } from '../comparisons';
import * as rolesMod from '../roles';
import * as schema from '../server/db/schema';
import { resetRateLimitStoreForTests } from '../server/rateLimit';
import * as sessionMod from '../server/session';
import type { OrgContext } from '../server/session';
import * as taxYearMod from '../taxYear';
import type { LineItem } from '../types';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';

const REPO_ROOT = path.resolve(__dirname, '../..');

function makeReq(url: string, method: string, body?: unknown): Request {
  return new Request(url, {
    method,
    headers: {
      origin: 'http://localhost:3000',
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

function makeItem(overrides: Partial<LineItem> = {}): LineItem {
  return {
    id: 'item_1',
    description: 'Consulting',
    quantity: 1,
    unitType: 'flat',
    unitPrice: 100,
    discount: 0,
    taxable: true,
    ...overrides,
  };
}

describe('R2a Track 1: free-seat cap, Invoice2go copy, llms.txt, inclusive/withholding tax & taxYear', () => {
  let dbHandle: TestDbHandle | null = null;

  beforeEach(() => {
    resetRateLimitStoreForTests();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    resetRateLimitStoreForTests();
    if (dbHandle) {
      await dbHandle.close();
      dbHandle = null;
    }
  });

  it('exports MAX_FREE_OBSERVER_SEATS = 5 and enforces it on invite, accept, and paid->free role change', async () => {
    expect((rolesMod as { MAX_FREE_OBSERVER_SEATS?: number }).MAX_FREE_OBSERVER_SEATS).toBe(5);

    dbHandle = await createTestDb();
    const ownerCtx = await seedWorkspace(dbHandle.db, { email: 'cap@r2a.test', plan: 'business' });
    const orgId = ownerCtx.organization.id;

    await dbHandle.db
      .update(schema.organization)
      .set({
        seatsPurchased: 3,
        type: 'team',
        billingProvider: 'dodo',
        billingCustomerId: 'cus_cap_1',
        billingSubscriptionId: 'sub_cap_1',
        subscriptionStatus: 'active',
        billingInterval: 'month',
      })
      .where(eq(schema.organization.id, orgId));

    const [bizOrg] = await dbHandle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, orgId));
    const bizCtx: OrgContext = { ...ownerCtx, organization: bizOrg };

    // Seed 1 paid member so we can test paid -> free role change later.
    const paidMemberUserId = `usr_paid_${randomBytes(4).toString('hex')}`;
    const paidMemberId = `mem_paid_${randomBytes(4).toString('hex')}`;
    await dbHandle.db.insert(schema.user).values({
      id: paidMemberUserId,
      email: 'paid@r2a.test',
      name: 'Paid Member',
      emailVerified: true,
    });
    await dbHandle.db.insert(schema.member).values({
      id: paidMemberId,
      organizationId: orgId,
      userId: paidMemberUserId,
      role: 'member',
    });

    // Invite 5 free-seat users (mix of accountant and approver) -> all 5 succeed.
    const inviteIds: Array<{ id: string; email: string; role: 'accountant' | 'approver' }> = [];
    for (let i = 1; i <= 5; i++) {
      const role: 'accountant' | 'approver' = i % 2 === 1 ? 'accountant' : 'approver';
      const email = `free${i}@r2a.test`;
      vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(bizCtx);
      const res = await INVITE_POST(
        makeReq('http://localhost:3000/api/v1/team/invitations', 'POST', { email, role })
      );
      expect(res.status).toBe(201);
      const body = (await res.json()) as { invitation: { id: string } };
      inviteIds.push({ id: body.invitation.id, email, role });
    }

    // 6th free-seat invite while 0 active + 5 pending unexpired -> 402 seat_limit_reached.
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(bizCtx);
    const sixthRes = await INVITE_POST(
      makeReq('http://localhost:3000/api/v1/team/invitations', 'POST', {
        email: 'free6@r2a.test',
        role: 'accountant',
      })
    );
    expect(sixthRes.status).toBe(402);
    const sixthBody = (await sixthRes.json()) as { error: string; message: string };
    expect(sixthBody.error).toBe('seat_limit_reached');
    expect(sixthBody.message).toContain('5');

    // GET /api/v1/team exposes freeSeats.limit = 5
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(bizCtx);
    const teamPending = await (await TEAM_GET(new Request('http://localhost:3000/api/v1/team'))).json();
    expect(teamPending.seats.freeSeats).toEqual({ active: 0, pending: 5, limit: 5 });

    // An expired pending free invite does NOT block a replacement once one invite is revoked.
    // Revoke invite #5 indirectly by marking it expired, then confirm a 6th invite can be created for testing accept cap.
    const extraExpiredId = `inv_exp_${randomBytes(6).toString('hex')}`;
    await dbHandle.db.insert(schema.invitation).values({
      id: extraExpiredId,
      organizationId: orgId,
      email: 'expired-free@r2a.test',
      role: 'approver',
      status: 'pending',
      expiresAt: new Date(Date.now() - 60_000),
      inviterId: bizCtx.user.id,
    });

    // Accept all 5 valid invites -> 5 active free seats!
    let firstFreeMemberId = '';
    for (const inv of inviteIds) {
      const uid = `usr_${randomBytes(4).toString('hex')}`;
      await dbHandle.db.insert(schema.user).values({
        id: uid,
        email: inv.email,
        name: inv.email,
        emailVerified: true,
      });
      vi.spyOn(sessionMod, 'getAuthenticatedIdentity').mockResolvedValueOnce({
        user: {
          id: uid,
          email: inv.email,
          emailVerified: true,
          name: inv.email,
          image: null,
          trialClaimedAt: null,
          activeOrganizationId: null,
        },
        sessionId: null,
        provider: 'clerk',
      });
      const acceptRes = await INVITE_ACCEPT_POST(
        makeReq(`http://localhost:3000/api/v1/team/invitations/${inv.id}/accept`, 'POST'),
        { params: Promise.resolve({ id: inv.id }) }
      );
      expect(acceptRes.status).toBe(200);
      if (!firstFreeMemberId) {
        const [m] = await dbHandle.db
          .select({ id: schema.member.id })
          .from(schema.member)
          .where(eq(schema.member.userId, uid));
        firstFreeMemberId = m.id;
      }
    }

    // Seed an unexpired 6th pending free invite (e.g., created concurrently before accept) -> accept MUST fail 402 seat_limit_reached.
    const lateInvId = `inv_late_${randomBytes(6).toString('hex')}`;
    const lateUid = `usr_late_${randomBytes(4).toString('hex')}`;
    await dbHandle.db.insert(schema.user).values({
      id: lateUid,
      email: 'late-free@r2a.test',
      name: 'Late Free',
      emailVerified: true,
    });
    await dbHandle.db.insert(schema.invitation).values({
      id: lateInvId,
      organizationId: orgId,
      email: 'late-free@r2a.test',
      role: 'accountant',
      status: 'pending',
      expiresAt: new Date(Date.now() + 86_400_000),
      inviterId: bizCtx.user.id,
    });
    vi.spyOn(sessionMod, 'getAuthenticatedIdentity').mockResolvedValueOnce({
      user: {
        id: lateUid,
        email: 'late-free@r2a.test',
        emailVerified: true,
        name: 'Late Free',
        image: null,
        trialClaimedAt: null,
        activeOrganizationId: null,
      },
      sessionId: null,
      provider: 'clerk',
    });
    const lateAcceptRes = await INVITE_ACCEPT_POST(
      makeReq(`http://localhost:3000/api/v1/team/invitations/${lateInvId}/accept`, 'POST'),
      { params: Promise.resolve({ id: lateInvId }) }
    );
    expect(lateAcceptRes.status).toBe(402);
    expect(((await lateAcceptRes.json()) as { error: string }).error).toBe('seat_limit_reached');

    // PATCH changing paid member -> accountant when 5 active free seats -> 402 seat_limit_reached.
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(bizCtx);
    const toFreeRes = await MEMBER_PATCH(
      makeReq(`http://localhost:3000/api/v1/team/members/${paidMemberId}`, 'PATCH', {
        role: 'accountant',
      }),
      { params: Promise.resolve({ id: paidMemberId }) }
    );
    expect(toFreeRes.status).toBe(402);
    expect(((await toFreeRes.json()) as { error: string }).error).toBe('seat_limit_reached');

    // Switching an existing free-seat member between accountant <-> approver stays allowed at 5/5.
    vi.spyOn(sessionMod, 'requireOrgContext').mockResolvedValueOnce(bizCtx);
    const swapFreeRes = await MEMBER_PATCH(
      makeReq(`http://localhost:3000/api/v1/team/members/${firstFreeMemberId}`, 'PATCH', {
        role: 'approver',
      }),
      { params: Promise.resolve({ id: firstFreeMemberId }) }
    );
    expect(swapFreeRes.status).toBe(200);

    // Team settings UI displays X / 5 free seats used cleanly
    const teamPageSource = readFileSync(path.join(REPO_ROOT, 'app/settings/team/page.tsx'), 'utf8');
    expect(teamPageSource).toContain('free seats used');
    expect(teamPageSource).toContain('MAX_FREE_OBSERVER_SEATS');
  });

  it('enriches invoice2go-alternative with verified 2026-12-23 live findings and zero logos/Trustpilot', () => {
    const inv = getComparisonGuideBySlug('invoice2go-alternative')!;
    const text = JSON.stringify(inv);

    expect(text).toContain('/invoice-generator/');
    expect(text).toContain('308');
    expect(text).toContain('.docx/.xlsx');
    expect(text).toContain('/small-business-banking/');
    expect(text).toContain('404');
    expect(text).toContain('TransPecos Banks');
    expect(text).toContain('7-tier');
    expect(text).toContain('Access to everything');
    expect(text).toContain('Limited access');
    expect(text).toMatch(/ownership transfer requires a support ticket/i);
    expect(text).toContain('2.9% + $0.30');

    expect(inv.nonAffiliationNote).toMatch(/not affiliated with, endorsed by, or sponsored by/i);
    expect(text).not.toMatch(/trustpilot/i);
    expect(text).not.toMatch(/<img|invoice2go[-_]?logo|\.svg|\.png/i);
  });

  it('updates app/llms.txt to state up to 5 free Accountant & Approver seats without "observer seats"', async () => {
    const res = LLMS_TXT_GET();
    const text = await res.text();
    expect(text).toContain('up to 5 free Accountant & Approver seats');
    expect(text).not.toContain('observer seats');
  });

  it('supports taxInclusive and withholdingTaxRate cleanly with exact minor-unit math', () => {
    // 19% inclusive on $119 -> $19 tax, $100 net, $119 grandTotal (no double-adding)
    const inc = calculateInvoiceTotals(
      [makeItem({ unitPrice: 119, taxable: true })],
      'flat',
      0,
      19,
      0,
      0,
      'Draft',
      'USD',
      { taxInclusive: true }
    );
    expect(inc.taxTotal).toBe(19);
    expect(inc.taxableSubtotal).toBe(100);
    expect(inc.grandTotal).toBe(119);
    expect(inc.balanceDue).toBe(119);

    // Inclusive dual tax (10% + 9% = 19% on $119) preserves exact sum in minor units
    const incDual = calculateInvoiceTotals(
      [makeItem({ unitPrice: 119, taxable: true })],
      'flat',
      0,
      10,
      0,
      0,
      'Draft',
      'USD',
      { taxInclusive: true, secondaryTaxRate: 9 }
    );
    expect(incDual.taxTotal).toBe(10);
    expect(incDual.secondaryTaxTotal).toBe(9);
    expect(incDual.taxableSubtotal).toBe(100);
    expect(incDual.grandTotal).toBe(119);

    // Inclusive tax rounding on non-exact gross ($100 @ 19%) keeps net + tax === gross
    const incRound = calculateInvoiceTotals(
      [makeItem({ unitPrice: 100, taxable: true })],
      'flat',
      0,
      19,
      0,
      0,
      'Draft',
      'EUR',
      { taxInclusive: true }
    );
    expect(incRound.taxableSubtotal).toBe(84.03);
    expect(incRound.taxTotal).toBe(15.97);
    expect(incRound.taxableSubtotal + incRound.taxTotal).toBe(100);
    expect(incRound.grandTotal).toBe(100);

    // Withholding tax 10% on $1000 -> $100 withholding, $900 netPayable / balanceDue
    const wht = calculateInvoiceTotals(
      [makeItem({ unitPrice: 1000, taxable: false })],
      'flat',
      0,
      0,
      0,
      0,
      'Sent',
      'USD',
      { withholdingTaxRate: 10 }
    );
    expect(wht.grandTotal).toBe(1000);
    expect(wht.withholdingTaxTotal).toBe(100);
    expect(wht.netPayable).toBe(900);
    expect(wht.balanceDue).toBe(900);

    // Partial payment against netPayable
    const whtPartial = calculateInvoiceTotals(
      [makeItem({ unitPrice: 1000, taxable: false })],
      'flat',
      0,
      0,
      0,
      250,
      'Sent',
      'USD',
      { withholdingTaxRate: 10 }
    );
    expect(whtPartial.balanceDue).toBe(650);

    // Combined inclusive + withholding + JPY zero-decimal currency
    const jpy = calculateInvoiceTotals(
      [makeItem({ unitPrice: 1100, taxable: true })],
      'flat',
      0,
      10,
      0,
      0,
      'Draft',
      'JPY',
      { taxInclusive: true, withholdingTaxRate: 10 }
    );
    expect(jpy.taxableSubtotal).toBe(1000);
    expect(jpy.taxTotal).toBe(100);
    expect(jpy.grandTotal).toBe(1100);
    expect(jpy.withholdingTaxTotal).toBe(110);
    expect(jpy.netPayable).toBe(990);
    expect(jpy.balanceDue).toBe(990);

    // Omitting options remains 100% backward-compatible
    const base = calculateInvoiceTotals(
      [makeItem({ unitPrice: 100, taxable: true })],
      'flat',
      0,
      10,
      0,
      0
    );
    expect(base.taxTotal).toBe(10);
    expect(base.grandTotal).toBe(110);
    expect(base.balanceDue).toBe(110);
    expect(base.withholdingTaxTotal ?? 0).toBe(0);
    expect(base.netPayable ?? base.grandTotal).toBe(110);
  });

  it('computes calendar, UK, AU, and NZ tax-year boundaries accurately', () => {
    expect(taxYearMod.TAX_YEAR_REGIMES.map((r) => r.id)).toEqual(['calendar', 'uk', 'au', 'nz']);

    expect(taxYearMod.getTaxYearBounds(2026, 'calendar')).toMatchObject({
      startDate: '2026-01-01',
      endDate: '2026-12-31',
    });
    expect(taxYearMod.getTaxYearBounds(2026, 'uk')).toMatchObject({
      startDate: '2026-04-06',
      endDate: '2027-04-05',
    });
    expect(taxYearMod.getTaxYearBounds(2026, 'au')).toMatchObject({
      startDate: '2026-07-01',
      endDate: '2027-06-30',
    });

    expect(taxYearMod.listTaxYears(2026, 4)).toEqual([2026, 2025, 2024, 2023]);

    // UK boundary: 2026-04-05 vs 2026-04-06
    expect(taxYearMod.isDateInTaxYear('2026-04-05', 2025, 'uk')).toBe(true);
    expect(taxYearMod.isDateInTaxYear('2026-04-05', 2026, 'uk')).toBe(false);
    expect(taxYearMod.isDateInTaxYear('2026-04-06', 2026, 'uk')).toBe(true);
    expect(taxYearMod.isDateInTaxYear('2026-04-06', 2025, 'uk')).toBe(false);

    // AU boundary: 2026-06-30 vs 2026-07-01
    expect(taxYearMod.isDateInTaxYear('2026-06-30', 2025, 'au')).toBe(true);
    expect(taxYearMod.isDateInTaxYear('2026-06-30', 2026, 'au')).toBe(false);
    expect(taxYearMod.isDateInTaxYear('2026-07-01', 2026, 'au')).toBe(true);
    expect(taxYearMod.isDateInTaxYear('2026-07-01', 2025, 'au')).toBe(false);

    // Full ISO timestamps and invalid dates
    expect(taxYearMod.isDateInTaxYear('2026-04-06T00:00:00.000Z', 2026, 'uk')).toBe(true);
    expect(taxYearMod.isDateInTaxYear('2026-02-30', 2026, 'calendar')).toBe(false);
    expect(taxYearMod.isDateInTaxYear('not-a-date', 2026, 'calendar')).toBe(false);
  });
});
