/**
 * Live Production QA & Security Watchdog for https://www.freeinvoice.live
 * Runs daily in GitHub Actions (zero laptop needed, zero Guest PDF quota consumed).
 */
const BASE_URL = (process.env.QA_BASE_URL || 'https://www.freeinvoice.live').replace(/\/$/, '');

const failures = [];
const checks = [];

function record(name, ok, detail) {
  checks.push({ name, ok, detail });
  const tag = ok ? 'PASS' : 'FAIL';
  console.log(`[${tag}] ${name}: ${detail}`);
  if (!ok) failures.push({ name, detail });
}

async function fetchText(url, opts = {}) {
  const res = await fetch(url, {
    redirect: 'follow',
    headers: { 'user-agent': 'FreeInvoice-QA-Watchdog/1.0', ...(opts.headers || {}) },
    ...opts,
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, text };
}

async function run() {
  console.log(`=== Free Invoice Daily Cloud QA Watchdog (${BASE_URL}) ===`);

  // 1. Sitemap + ALL indexed URLs (HTTP 200, 0 Stripe, OG image present)
  const sm = await fetchText(`${BASE_URL}/sitemap.xml`);
  record('Sitemap HTTP 200', sm.status === 200, `status=${sm.status}`);
  const urls = [...sm.text.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1].trim());
  record('Sitemap URL count >= 40', urls.length >= 40, `found=${urls.length}`);

  let non200 = [];
  let stripePages = [];
  let missingOg = [];
  for (const url of urls) {
    const r = await fetchText(url);
    if (r.status !== 200) non200.push(`${url} (${r.status})`);
    if (/stripe/i.test(r.text)) stripePages.push(url);
    if (!/property="og:image"/i.test(r.text) && !/name="twitter:image"/i.test(r.text)) {
      missingOg.push(url);
    }
  }
  record('All sitemap URLs HTTP 200', non200.length === 0, non200.length ? non200.join(', ') : `${urls.length}/${urls.length} OK`);
  record('Zero Stripe hits across live site', stripePages.length === 0, stripePages.length ? stripePages.join(', ') : `0 hits across ${urls.length} URLs`);
  record('Social OG/Twitter cards present', missingOg.length === 0, missingOg.length ? missingOg.join(', ') : `${urls.length}/${urls.length} OK`);

  // 2. AI Search & Crawl Feeds
  for (const feed of ['/robots.txt', '/llms.txt', '/llms-full.txt']) {
    const r = await fetchText(`${BASE_URL}${feed}`);
    const hasStripe = /stripe/i.test(r.text);
    record(`Feed ${feed}`, r.status === 200 && r.text.length > 100 && !hasStripe, `status=${r.status}, len=${r.text.length}, stripe=${hasStripe}`);
  }

  // 3. Pricing + Dodo Payments + Promo Check
  const pricing = await fetchText(`${BASE_URL}/pricing`);
  record(
    'Pricing SSR + Dodo Payments copy',
    pricing.status === 200 && /Dodo Payments/i.test(pricing.text) && !/stripe/i.test(pricing.text),
    `status=${pricing.status}, hasDodo=${/Dodo Payments/i.test(pricing.text)}`
  );

  // 4. Security & Bot Shield Checks (NEVER burns Guest PDF quota!)
  const pdfBot = await fetchText(`${BASE_URL}/api/pdf`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: BASE_URL },
    body: JSON.stringify({
      invoice: {
        id: 'qa-bot-probe',
        invoiceNumber: 'QA-0001',
        date: '2026-12-18',
        dueDate: '2027-01-02',
        paymentTerms: 'Net 15',
        status: 'Draft',
        clientName: 'QA Bot Probe',
        clientAddress: '',
        currencyCode: 'USD',
        currencySymbol: '$',
        invoiceLanguage: 'en',
        templateStyle: 'classic',
        lineItems: [{ id: '1', description: 'Check', quantity: 1, unitType: 'hour', unitPrice: 100, discount: 0, taxable: false }],
        invoiceDiscountType: 'flat',
        invoiceDiscountValue: 0,
        taxRate: 0,
        shippingFee: 0,
        amountPaid: 0,
        notes: '',
        paymentInstructions: '',
        terms: '',
        subtotal: 100,
        discountTotal: 0,
        taxableSubtotal: 0,
        taxTotal: 0,
        grandTotal: 100,
        balanceDue: 100,
        createdAt: '2026-12-18T00:00:00.000Z',
        updatedAt: '2026-12-18T00:00:00.000Z',
      },
      profile: {
        name: 'QA Studio',
      },
    }),
  });
  record(
    'Turnstile blocks tokenless PDF bot',
    pdfBot.status === 403 && /bot_check/i.test(pdfBot.text),
    `status=${pdfBot.status}`
  );

  const dodoWh = await fetchText(`${BASE_URL}/api/billing/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'subscription.active' }),
  });
  record(
    'Dodo webhook rejects unsigned requests',
    dodoWh.status === 400 && /missing_signature/i.test(dodoWh.text),
    `status=${dodoWh.status}`
  );

  for (const locked of ['/admin', '/api/admin/overview', '/api/v1/workspace']) {
    const r = await fetchText(`${BASE_URL}${locked}`, { redirect: 'manual' });
    const ok = r.status === 401 || r.status === 307 || r.status === 302;
    const robots = r.headers.get('x-robots-tag') || '';
    record(
      `Auth gate ${locked}`,
      ok && /noindex/i.test(robots),
      `status=${r.status}, x-robots-tag=${robots || 'none'}`
    );
  }

  const devAuth = await fetchText(`${BASE_URL}/api/auth/dev-magic-link`);
  record('Dev magic link disabled in prod', devAuth.status === 404, `status=${devAuth.status}`);

  console.log(`\nSummary: ${checks.length - failures.length}/${checks.length} checks passed.`);
  if (failures.length > 0) {
    console.error('FAILURES DETECTED:', JSON.stringify(failures, null, 2));
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Watchdog crashed:', err);
  process.exit(1);
});
