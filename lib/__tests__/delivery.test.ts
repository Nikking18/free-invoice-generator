import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import { eq } from 'drizzle-orm';
import {
  buildWhatsAppInvoiceMessage,
  buildWhatsAppUrl,
  normalizeWhatsAppPhone,
} from '../whatsapp';
import {
  getDailyEmailLimit,
  loadPublicInvoiceByToken,
  sanitizePlainTextNote,
  verifyResendWebhookSignature,
} from '../server/delivery';
import { generatePublicToken } from '../server/serializers';
import * as schema from '../server/db/schema';
import { POST as resendWebhookPost } from '../../app/api/webhooks/resend/route';
import { createTestDb, seedWorkspace, type TestDbHandle } from './helpers/testDb';
import type { BusinessProfile, Invoice } from '../types';

describe('Stage 4 Delivery: WhatsApp, Resend webhooks, daily caps & hosted links', () => {
  let handle: TestDbHandle;

  beforeAll(async () => {
    handle = await createTestDb();
  });

  afterAll(async () => {
    await handle.close();
  });

  it('normalizes E.164 WhatsApp phone numbers and builds share URLs with hosted + Pay Now links', () => {
    expect(normalizeWhatsAppPhone('+1 (416) 555-0199')).toBe('14165550199');
    expect(normalizeWhatsAppPhone('123')).toBeNull();

    const invoice = {
      id: 'inv-1',
      invoiceNumber: 'INV-0042',
      date: '2026-12-17',
      dueDate: '2027-01-01',
      paymentTerms: 'Net 15 Days',
      status: 'Sent',
      clientName: 'Alex Rivera',
      clientAddress: '',
      currencyCode: 'USD',
      currencySymbol: '$',
      lineItems: [],
      invoiceDiscountType: 'flat',
      invoiceDiscountValue: 0,
      taxRate: 0,
      shippingFee: 0,
      amountPaid: 0,
      notes: '',
      paymentInstructions: '',
      paymentLink: 'https://pay.example.com/test_pay_123',
      terms: '',
      subtotal: 500,
      discountTotal: 0,
      taxableSubtotal: 500,
      taxTotal: 0,
      grandTotal: 500,
      balanceDue: 500,
      createdAt: '',
      updatedAt: '',
    } as Invoice;

    const profile = {
      name: 'Northstar Studio',
      ownerName: 'Nikhil',
      email: 'billing@northstar.example',
      phone: '',
      website: '',
      address: '',
      defaultCurrency: 'USD',
      defaultCurrencySymbol: '$',
      defaultTaxRate: 0,
      defaultPaymentTerms: 'Net 15 Days',
      defaultNotes: '',
      defaultTerms: '',
    } as BusinessProfile;

    const msg = buildWhatsAppInvoiceMessage({
      invoice,
      profile,
      hostedUrl: 'https://www.freeinvoice.live/i/abc123token',
      customNote: 'Thank you!',
    });

    expect(msg).toContain('INV-0042');
    expect(msg).toContain('Northstar Studio');
    expect(msg).toContain('$500.00');
    expect(msg).toContain('https://www.freeinvoice.live/i/abc123token');
    expect(msg).toContain('https://pay.example.com/test_pay_123');

    const withPhone = buildWhatsAppUrl('+1 (416) 555-0199', msg);
    expect(withPhone.startsWith('https://wa.me/14165550199?text=')).toBe(true);

    const noPhone = buildWhatsAppUrl('', msg);
    expect(noPhone.startsWith('https://wa.me/?text=')).toBe(true);
  });

  it('enforces tiered daily warm-up limits and strips HTML from personal notes', () => {
    const now = new Date('2026-12-17T12:00:00Z');
    expect(getDailyEmailLimit(new Date('2026-12-16T00:00:00Z'), now)).toBe(20); // day 1
    expect(getDailyEmailLimit(new Date('2026-12-11T00:00:00Z'), now)).toBe(20); // day 6
    expect(getDailyEmailLimit(new Date('2026-12-10T00:00:00Z'), now)).toBe(100); // day 7
    expect(getDailyEmailLimit(new Date('2026-11-18T13:00:00Z'), now)).toBe(100); // day 29
    expect(getDailyEmailLimit(new Date('2026-11-01T00:00:00Z'), now)).toBe(250); // day 46

    expect(sanitizePlainTextNote('<b>Hi</b> <script>alert(1)</script>there!')).toBe(
      'Hi alert(1)there!'
    );
  });

  it('verifies Resend Svix webhook HMAC-SHA256 signatures accurately', () => {
    const rawSecret = Buffer.from('super-secret-resend-webhook-key').toString('base64');
    const secret = `whsec_${rawSecret}`;
    const svixId = 'msg_test_123';
    const svixTimestamp = '1765968000';
    const rawBody = JSON.stringify({ type: 'email.delivered', data: { email_id: 'em_1' } });
    const sig = createHmac('sha256', Buffer.from(rawSecret, 'base64'))
      .update(`${svixId}.${svixTimestamp}.${rawBody}`)
      .digest('base64');

    expect(
      verifyResendWebhookSignature({
        rawBody,
        svixId,
        svixTimestamp,
        svixSignature: `v1,${sig}`,
        secret,
        nowSeconds: 1765968010,
      })
    ).toBe(true);

    // Tampered body -> false
    expect(
      verifyResendWebhookSignature({
        rawBody: rawBody + ' ',
        svixId,
        svixTimestamp,
        svixSignature: `v1,${sig}`,
        secret,
        nowSeconds: 1765968010,
      })
    ).toBe(false);

    // Expired timestamp (>5 min drift) -> false
    expect(
      verifyResendWebhookSignature({
        rawBody,
        svixId,
        svixTimestamp,
        svixSignature: `v1,${sig}`,
        secret,
        nowSeconds: 1765969000,
      })
    ).toBe(false);
  });

  it('loads hosted invoices by publicToken and updates delivery status + auto-pauses on spam complaint webhook', async () => {
    const ws = await seedWorkspace(handle.db, { email: 'pro@studio.com', plan: 'pro' });
    const token = generatePublicToken();

    const [inv] = await handle.db
      .insert(schema.invoices)
      .values({
        organizationId: ws.organization.id,
        createdByUserId: ws.user.id,
        invoiceNumber: 'INV-0099',
        publicToken: token,
        status: 'Sent',
        issueDate: '2026-12-17',
        dueDate: '2027-01-01',
        currencyCode: 'USD',
        currencySymbol: '$',
        clientSnapshot: { name: 'Client Co', address: '123 Main St' },
        paymentLink: 'https://pay.example.com/live_abc',
        grandTotalMu: 25000,
        balanceDueMu: 25000,
      })
      .returning();

    const loaded = await loadPublicInvoiceByToken(token);
    expect(loaded).not.toBeNull();
    expect(loaded?.invoice.invoiceNumber).toBe('INV-0099');
    expect(loaded?.invoice.paymentLink).toBe('https://pay.example.com/live_abc');
    expect(loaded?.effectivePlan).toBe('pro');
    expect(await loadPublicInvoiceByToken('nonexistent-token-123456')).toBeNull();

    // Record a sent email delivery
    await handle.db.insert(schema.invoiceDeliveries).values({
      organizationId: ws.organization.id,
      invoiceId: inv.id,
      channel: 'email',
      recipient: 'client@example.com',
      providerMessageId: 're_msg_999',
      status: 'sent',
    });

    // Deliver webhook -> status transitions to delivered
    const ts = String(Math.floor(Date.now() / 1000));
    const deliveredRes = await resendWebhookPost(
      new Request('https://www.freeinvoice.live/api/webhooks/resend', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'svix-id': 'msg_delivery_test_1',
          'svix-timestamp': ts,
          'svix-signature': 'v1,dev-unsigned',
        },
        body: JSON.stringify({
          type: 'email.delivered',
          data: { email_id: 're_msg_999' },
        }),
      })
    );
    expect(deliveredRes.status).toBe(200);

    let [delivery] = await handle.db
      .select()
      .from(schema.invoiceDeliveries)
      .where(eq(schema.invoiceDeliveries.providerMessageId, 're_msg_999'));
    expect(delivery.status).toBe('delivered');

    // Spam complaint webhook -> marks complained AND pauses org email sending!
    const complaintRes = await resendWebhookPost(
      new Request('https://www.freeinvoice.live/api/webhooks/resend', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'svix-id': 'msg_delivery_test_2',
          'svix-timestamp': ts,
          'svix-signature': 'v1,dev-unsigned',
        },
        body: JSON.stringify({
          type: 'email.complained',
          data: { email_id: 're_msg_999' },
        }),
      })
    );
    expect(complaintRes.status).toBe(200);

    [delivery] = await handle.db
      .select()
      .from(schema.invoiceDeliveries)
      .where(eq(schema.invoiceDeliveries.providerMessageId, 're_msg_999'));
    expect(delivery.status).toBe('complained');

    const [org] = await handle.db
      .select()
      .from(schema.organization)
      .where(eq(schema.organization.id, ws.organization.id));
    expect(org.emailSendingPaused).toBe(true);
  });
});
