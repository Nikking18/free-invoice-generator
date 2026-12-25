export interface BuyerGuideStep {
  title: string;
  detail: string;
}

export interface BuyerGuideTable {
  heading: string;
  columns: [string, string, string, string];
  rows: [string, string, string, string][];
}

export interface BuyerGuideFaq {
  question: string;
  answer: string;
}

export interface BuyerGuideRelatedLink {
  label: string;
  href: string;
}

export interface BuyerGuide {
  slug: string;
  category: string;
  shortLabel: string;
  question: string;
  metaTitle: string;
  metaDescription: string;
  keywords: string[];
  directAnswer: string;
  keyFacts: string[];
  stepsHeading: string;
  totalTimeIso: string;
  steps: BuyerGuideStep[];
  table: BuyerGuideTable;
  honestLimits: string[];
  whenAnotherToolFits: string[];
  faqs: BuyerGuideFaq[];
  relatedLinks: BuyerGuideRelatedLink[];
  lastUpdated: string;
  lastUpdatedIso: string;
}

export const BUYER_GUIDES_LAST_MODIFIED_ISO = '2026-12-22';
export const BUYER_GUIDES_LAST_UPDATED_LABEL = 'December 22, 2026';

export const BUYER_GUIDES: BuyerGuide[] = [
  {
    slug: 'free-invoice-generator-without-watermark',
    category: 'Watermark-Free PDFs',
    shortLabel: 'Free PDF invoice without watermark',
    question: 'How do I create a free PDF invoice without a watermark in 2026?',
    metaTitle: 'Free PDF Invoice Generator Without Watermark (2026)',
    metaDescription:
      'Get 10 watermark-free PDF invoices/month for $0 on Free Invoice (no card needed). Compare Guest Mode, Zoho Invoice, Wave, and Invoice Simple.',
    keywords: [
      'free invoice generator without watermark',
      'create free pdf invoice no watermark 2026',
      'watermark free invoice maker online',
      'free invoice pdf without branding',
    ],
    directAnswer:
      'On Free Invoice (www.freeinvoice.live), create a $0 Free Cloud Account (no credit card required) to download up to 10 completely watermark-free PDF invoices per month across 3 templates (Classic, Minimal, Compact) with cloud sync for 25 invoices, 5 clients, and 10 reusable items. If you skip signup and use Private Guest Mode, PDFs are capped at 2 per day with a small freeinvoice.live footer watermark; upgrading to Pro ($10/month or $96/year) removes monthly limits and adds your own company logo to exported PDFs.',
    keyFacts: [
      'Free Cloud Account: $0/month, no credit card, 10 watermark-free PDF downloads per month.',
      'Private Guest Mode: $0, zero signup, 2 PDFs/day with a small freeinvoice.live footer watermark.',
      'Pro Plan: $10/month ($96/year = $8/month) for unlimited watermark-free PDFs, custom logo exports, and all 5 templates.',
      'Zero transaction fees on every plan and 1-click JSON backup export anytime.',
    ],
    stepsHeading: 'Step-by-step: download a watermark-free PDF invoice for $0',
    totalTimeIso: 'PT2M',
    steps: [
      {
        title: 'Draft your invoice immediately at freeinvoice.live/builder',
        detail:
          'Open www.freeinvoice.live/builder and enter your business details, client address, invoice number, due date, and itemized line items. You can draft first in the browser before signing in so no work is lost.',
      },
      {
        title: 'Create a $0 Free Cloud Account (no credit card)',
        detail:
          'Click Sign Up to create a Free Cloud Account with your email. Existing browser drafts migrate into your workspace automatically, and eligible first-time subscribers can start a 7-day free Pro trial via Dodo Payments checkout (cancel anytime before Day 7).',
      },
      {
        title: 'Choose one of the 3 clean free templates',
        detail:
          'Select Classic, Minimal, or Compact and verify your currency (18 built-in currencies), tax rate, discount, and payment instructions in the live preview.',
      },
      {
        title: 'Download your clean, watermark-free PDF',
        detail:
          'Click Download PDF to generate a crisp, non-editable vector PDF with zero freeinvoice.live footer branding. Your Free Account resets to 10 watermark-free PDFs each month.',
      },
    ],
    table: {
      heading: 'Watermark rules and monthly limits compared (December 2026)',
      columns: ['Option', 'Price', 'Watermark Policy', 'Monthly Limit & Tradeoff'],
      rows: [
        [
          'Free Invoice — Private Guest Mode',
          '$0 (no signup)',
          'Small footer watermark',
          '2 PDFs/day per network; drafts stay private in browser storage',
        ],
        [
          'Free Invoice — Free Cloud Account',
          '$0 (no credit card)',
          'Zero watermark or branding',
          '10 clean PDFs/month, 25 saved invoices, 5 clients, 10 items; live logo preview only',
        ],
        [
          'Free Invoice — Pro Plan',
          '$10/mo ($96/yr)',
          'Zero watermark + your custom logo',
          'Unlimited PDFs/clients/items, all 5 templates, Email & WhatsApp send',
        ],
        [
          'Wave Starter',
          '$0 (US/Canada)',
          'Zero watermark',
          'Unlimited invoices, but requires full accounting signup; regional restrictions apply',
        ],
        [
          'Zoho Invoice',
          '$0 Free',
          '"Powered by Zoho Invoice" footer',
          'Up to ~500 invoices/year; requires Zoho org setup; inactive orgs risk 180-day purge',
        ],
        [
          'Invoice Simple',
          '$6.99–$21.99/mo',
          'Clean PDFs on paid tiers',
          'No permanent free tier (Essentials $6.99/mo caps at 3/mo; Plus $14.99/mo caps at 10/mo)',
        ],
      ],
    },
    honestLimits: [
      'Anonymous Guest Mode without an account includes a small freeinvoice.live footer watermark; removing it requires a $0 Free Cloud Account.',
      'Free Cloud Accounts are capped at 10 watermark-free PDF downloads per month, 25 stored invoices, 5 saved clients, and 10 reusable items.',
      'You can preview your business logo live on the Free tier, but embedding a custom logo onto exported PDFs requires Pro ($10/month) or Business ($19.99/month).',
    ],
    whenAnotherToolFits: [
      'Choose Wave Starter ($0) if you operate in the US or Canada, send more than 10 invoices per month on a $0 budget, and also want free double-entry bookkeeping.',
      'Choose Invoice-Generator.com ($0) if you only send a single plain one-off invoice per year and do not want an account or reusable client library.',
      'Choose Zoho Invoice ($0) if you send 20–40 invoices/month for free and do not mind a "Powered by Zoho Invoice" footer inside the Zoho ecosystem.',
    ],
    faqs: [
      {
        question: 'Does Free Invoice require a credit card to remove the watermark?',
        answer:
          'No. Creating a $0 Free Cloud Account requires only an email sign-up and removes the footer watermark completely for up to 10 PDF downloads per month.',
      },
      {
        question: 'Can I put my own company logo on a free PDF invoice?',
        answer:
          'On the $0 Free Account, you can upload and preview your logo inside the live invoice preview to test layout fit. Exporting custom logos and brand accent colors on the downloaded PDF requires Pro ($10/month or $96/year) or Business ($19.99/month).',
      },
      {
        question: 'What happens if I hit the 10-PDF monthly limit on the Free Account?',
        answer:
          'Your existing 25 saved invoices stay readable and exportable as JSON. You can wait for the next monthly reset or upgrade to Pro ($10/month, with a 7-day free trial for eligible new subscribers) for unlimited PDF downloads.',
      },
    ],
    relatedLinks: [
      { label: 'Compare all 4 Free Invoice plans', href: '/pricing' },
      { label: 'Free Invoice vs Invoice Simple (2026)', href: '/compare/invoice-simple-alternative' },
      { label: 'Free Invoice vs Zoho Invoice (2026)', href: '/compare/zoho-invoice-alternative' },
      { label: 'Free Invoice Generator with Logo & Branding Guide', href: '/blog/free-invoice-generator-with-logo-branding-guide' },
    ],
    lastUpdated: 'December 17, 2026',
    lastUpdatedIso: '2026-12-17',
  },
  {
    slug: 'invoice-generator-no-signup',
    category: 'No-Signup Privacy',
    shortLabel: 'PDF invoice without creating an account',
    question: 'How do I make a PDF invoice online without creating an account?',
    metaTitle: 'PDF Invoice Generator — No Signup Required (2026)',
    metaDescription:
      'Build and download a PDF invoice in 60 seconds with zero signup in Free Invoice Guest Mode ($0, 2 PDFs/day, drafts stay in your browser).',
    keywords: [
      'invoice generator no signup',
      'make pdf invoice without account',
      'free invoice maker no login required',
      'private browser invoice generator',
    ],
    directAnswer:
      'Open Free Invoice (www.freeinvoice.live/builder) and start typing immediately in Private Guest Mode: it requires zero registration, zero email verification, and zero credit card to build and download up to 2 PDF invoices per day per network. All guest drafts, client details, and reusable items stay saved locally in your browser, and you can export a 1-click JSON backup anytime without creating a cloud account.',
    keyFacts: [
      'Zero signup wall: open the live invoice editor directly at https://www.freeinvoice.live/builder.',
      'Guest Mode limit: 2 PDF downloads per day per network, with a small freeinvoice.live footer watermark.',
      'Local-first privacy: guest drafts are saved locally in your browser; the server renders the PDF stream and discards it without writing guest invoice records to a database.',
      'Optional upgrade path: sign up for a $0 Free Cloud Account anytime to migrate drafts, remove watermarks (10 PDFs/month), and sync across devices.',
    ],
    stepsHeading: 'Step-by-step: build and download a PDF invoice with zero signup',
    totalTimeIso: 'PT1M',
    steps: [
      {
        title: 'Open the invoice builder directly',
        detail:
          'Go to www.freeinvoice.live/builder. There is no onboarding wizard, trial paywall, or email gate before the editor loads.',
      },
      {
        title: 'Enter sender, client, and line-item details',
        detail:
          'Fill in your business name, client billing details, sequential invoice number, payment terms (Due on Receipt, Net 7, Net 15, Net 30, Net 60, or custom date), currency, and itemized rates. Totals, discounts, and taxes calculate automatically.',
      },
      {
        title: 'Select a clean English invoice template',
        detail:
          'Pick Classic, Minimal, or Compact in clean English formatting so the invoice matches your brand.',
      },
      {
        title: 'Download your PDF and save a local JSON backup',
        detail:
          'Click Download PDF to save the rendered file to your device (up to 2 PDFs/day in Guest Mode). Optionally click Export JSON to keep an offline portable copy of your client list and invoice history.',
      },
    ],
    table: {
      heading: 'No-signup invoice generators compared (December 2026)',
      columns: ['Tool', 'Requires Account?', 'Where Drafts Live', 'Free Limits & Upgrade Path'],
      rows: [
        [
          'Free Invoice (Guest Mode)',
          'No — instant browser editor',
          'Local browser storage + JSON export',
          '2 PDFs/day (small watermark); $0 Free Account removes watermark (10/mo); $10/mo Pro unlimited',
        ],
        [
          'Invoice-Generator.com',
          'No — instant browser form',
          'Local browser only (basic history)',
          'Basic local PDF only; no built-in WhatsApp delivery, Viewed tracking, or multi-seat RBAC',
        ],
        [
          'Wave',
          'Yes — mandatory account & onboarding',
          'Cloud servers only',
          '$0 Starter (US/Canada) or $19/mo Pro',
        ],
        [
          'Zoho Invoice',
          'Yes — Zoho account & org setup',
          'Zoho cloud servers',
          '$0 up to ~500 invoices/year with Zoho footer branding',
        ],
        [
          'FreshBooks',
          'Yes — trial/card signup required',
          'FreshBooks cloud servers',
          'No free tier; plans start at ~$23/mo Lite (5 clients)',
        ],
      ],
    },
    honestLimits: [
      'Private Guest Mode is rate-limited to 2 PDF downloads per day per network and includes a small freeinvoice.live footer watermark.',
      'Because guest drafts stay solely in your browser storage, clearing browser site data or switching devices will not carry drafts over unless you export a JSON backup or create a free cloud account.',
      'Direct Email delivery, WhatsApp Hosted Client Links with Viewed tracking, and multi-user workspaces require a cloud workspace on Pro ($10/month) or Business ($19.99/month).',
    ],
    whenAnotherToolFits: [
      'Choose Invoice-Generator.com if you need a single one-off PDF without any footer watermark and have zero plans to track clients, send links, or sync across devices.',
      'Choose a local spreadsheet or Word/Google Docs template if company policy prohibits sending form payloads to any external PDF rendering endpoint at all.',
    ],
    faqs: [
      {
        question: 'Does Free Invoice store my invoice data on a server in Guest Mode?',
        answer:
          'No. In Private Guest Mode, drafts, client records, and business settings stay inside your browser storage. When you click Download PDF, the PDF renderer generates your file stream and discards the request payload immediately without storing guest invoices in a database.',
      },
      {
        question: 'Will I lose my Guest Mode invoices if I later create an account?',
        answer:
          'No. When you create a $0 Free Cloud Account from the same browser, Free Invoice detects your saved local drafts and migrates them cleanly into your cloud workspace. Eligible first-time subscribers who want unlimited Pro features can start a 7-day free Pro trial via Dodo Payments checkout (cancel anytime before Day 7).',
      },
      {
        question: 'Can I still back up my Guest Mode invoices offline?',
        answer:
          'Yes. Every tier, including anonymous Guest Mode, supports 1-click JSON export and restore so you always hold an offline copy of your records.',
      },
    ],
    relatedLinks: [
      { label: 'Open Private Guest Mode Invoice Builder', href: '/builder' },
      { label: 'Best Free Invoice Generator Alternatives (2026)', href: '/alternatives' },
      { label: 'How to Create a Free Invoice Online Without Registration', href: '/blog/how-to-create-free-invoice-online-without-registration' },
      { label: 'Client-Side Privacy & Serverless Invoicing Benefits', href: '/blog/client-side-privacy-serverless-invoicing-benefits' },
    ],
    lastUpdated: 'December 17, 2026',
    lastUpdatedIso: '2026-12-17',
  },
  {
    slug: 'send-invoice-on-whatsapp',
    category: 'WhatsApp & Client Tracking',
    shortLabel: 'Send invoice on WhatsApp with Viewed tracking',
    question: 'How do I send a professional invoice on WhatsApp and know when the client opens it?',
    metaTitle: 'Send Invoices on WhatsApp With Viewed Tracking (2026)',
    metaDescription:
      'Send a pre-filled WhatsApp invoice message with a Hosted Client Link and automatic live Viewed tracking on Free Invoice Pro ($10/mo) or Business ($19.99/mo).',
    keywords: [
      'send invoice on whatsapp',
      'whatsapp invoice generator with read receipt',
      'hosted invoice link viewed tracking',
      'how to send pdf invoice via whatsapp',
    ],
    directAnswer:
      'With Free Invoice Pro ($10/month or $96/year) or Business ($19.99/month for 3 seats) at www.freeinvoice.live, click Send via WhatsApp on any saved cloud invoice to open a pre-filled WhatsApp message containing the invoice number, balance due, due date, optional payment link, and a secure Hosted Client Link. The moment your client taps that link to view or download their PDF, Free Invoice automatically updates the invoice status to Viewed and logs the exact timestamp.',
    keyFacts: [
      'WhatsApp delivery + Hosted Client Links are included on Pro ($10/month or $96/year) and Business ($19.99/month for 3 seats).',
      'Each Hosted Client Link uses a unique unguessable token so clients can view and download the PDF without creating an account.',
      'Automatic Viewed tracking: opening the Hosted Client Link flips status from Sent to Viewed and shows the exact time your client opened the invoice in your dashboard.',
      'Works on desktop WhatsApp Web and mobile WhatsApp (with optional native PDF file sharing on supported mobile browsers) plus 0% payment fees when you include your own Pay Online link.',
    ],
    stepsHeading: 'Step-by-step: send a tracked invoice on WhatsApp',
    totalTimeIso: 'PT2M',
    steps: [
      {
        title: 'Save your invoice in a Pro or Business cloud workspace',
        detail:
          'Create your invoice at www.freeinvoice.live with the client phone number (including country code), line items, and an optional clickable Payment Link (PayPal, Wise, UPI, IBAN/bank transfer, or your hosted payment link).',
      },
      {
        title: 'Generate the Hosted Client Link and WhatsApp message',
        detail:
          'Click Send via WhatsApp. Free Invoice generates a private Hosted Client Link and builds a clean, formatted WhatsApp message showing the invoice number, business name, balance due, due date, link to view/download the PDF, and your Pay Online URL.',
      },
      {
        title: 'Review and dispatch in WhatsApp',
        detail:
          'WhatsApp (mobile app or WhatsApp Web) opens with the client chat and message pre-filled. Review or add a personal note, then tap Send — your client receives the message directly from your own WhatsApp number.',
      },
      {
        title: 'Track live Viewed status in your workspace',
        detail:
          'When your client opens the Hosted Client Link to view the invoice or download the PDF, Free Invoice marks the invoice as Viewed and shows the latest viewed timestamp in your invoice list, even if the client has WhatsApp blue ticks disabled.',
      },
    ],
    table: {
      heading: 'WhatsApp invoice sending methods compared (December 2026)',
      columns: ['Method / Tool', 'Cost', 'Live Viewed Tracking', 'Client Experience & Tradeoffs'],
      rows: [
        [
          'Free Invoice Pro / Business (WhatsApp + Hosted Link)',
          '$10/mo Pro ($96/yr) or $19.99/mo Business',
          'Yes — automatic Hosted Link Viewed timestamp',
          'Pre-filled message from your own number + 1-tap PDF download + clickable Pay Online button',
        ],
        [
          'Manual PDF attachment in WhatsApp',
          '$0 (Guest or Free Account)',
          'No (relying on WhatsApp blue ticks only)',
          'Works on Free Invoice $0 tiers, but cannot verify if client opened the PDF or pay link',
        ],
        [
          'Wave / FreshBooks / Zoho Invoice',
          '$0–$70/mo',
          'Email/portal tracking only',
          'No native pre-filled WhatsApp invoice dispatch workflow; requires manual copy-paste of portal links',
        ],
        [
          'WhatsApp Business API bots',
          '$30–$100+/mo + per-message fees',
          'Delivery receipts only (not PDF open)',
          'Requires Meta business verification and template approval; overkill for freelancers and small teams',
        ],
      ],
    },
    honestLimits: [
      'Direct WhatsApp dispatch and Hosted Client Links with Viewed tracking require Pro ($10/month) or Business ($19.99/month); on $0 Guest or Free Accounts, you download the PDF and attach it manually in WhatsApp.',
      'Free Invoice opens WhatsApp with a pre-filled message from your own phone or desktop WhatsApp Web — it does not send automated unattended WhatsApp Business API broadcasts in the background.',
      'Viewed status triggers when the client opens the Hosted Client Link; if you manually send only a raw PDF file attachment instead of the link, Free Invoice cannot track opens.',
    ],
    whenAnotherToolFits: [
      'Choose a Meta WhatsApp Business API automation platform if you send thousands of automated recurring utility bills per month and need unattended server-to-WhatsApp template broadcasts.',
      'Choose standard Direct Email with PDF attachment (also included in Free Invoice Pro and Business) when billing corporate Accounts Payable departments that strictly require email PDFs and PO numbers.',
    ],
    faqs: [
      {
        question: 'Does my client need a Free Invoice account to open the WhatsApp invoice link?',
        answer:
          'No. The Hosted Client Link opens directly in any mobile or desktop browser with zero login required, showing the full itemized invoice, a Download PDF button, and your clickable Pay Online button if configured.',
      },
      {
        question: 'Can I still know a client opened my invoice if they turned off WhatsApp read receipts?',
        answer:
          'Yes. Viewed tracking works on the Hosted Client Link itself, not on WhatsApp blue ticks. As soon as the client taps the link to read or download the invoice, your Free Invoice dashboard records the Viewed status and timestamp.',
      },
      {
        question: 'Can I send the same invoice by both Email and WhatsApp?',
        answer:
          'Yes. Pro ($10/month) and Business ($19.99/month) include both Direct Email (with the PDF attached and your verified Reply-To address) and Direct WhatsApp sharing on the exact same invoice.',
      },
    ],
    relatedLinks: [
      { label: 'See Pro ($10/mo) and Business ($19.99/mo) features', href: '/pricing' },
      { label: 'Free Invoice vs Wave Invoicing (2026)', href: '/compare/wave-alternative' },
      { label: 'Polite Invoice Payment Reminder Email Templates', href: '/blog/polite-invoice-payment-reminder-email-templates' },
    ],
    lastUpdated: BUYER_GUIDES_LAST_UPDATED_LABEL,
    lastUpdatedIso: BUYER_GUIDES_LAST_MODIFIED_ISO,
  },
  {
    slug: 'invoice-without-accounting-software',
    category: 'Lean Freelance Billing',
    shortLabel: 'Bill clients without $30+/mo accounting software',
    question: 'How do I bill freelance clients without paying $30+/month for full accounting software?',
    metaTitle: 'Invoice Clients Without Accounting Software (2026)',
    metaDescription:
      'Skip $30–$70/month accounting suites. Use Free Invoice ($0 for 10 clean PDFs/mo, $10/mo Pro unlimited) paired with JSON/PDF exports for your tax preparer.',
    keywords: [
      'invoice clients without accounting software',
      'cheap freelance invoice software 2026',
      'alternative to quickbooks just for invoicing',
      'simple invoicing without bookkeeping bloat',
    ],
    directAnswer:
      'Separate client invoicing from year-end tax bookkeeping: use a dedicated invoicing tool like Free Invoice (www.freeinvoice.live) at $0/month for up to 10 watermark-free PDFs (or $10/month / $96/year on Pro for unlimited invoices, clients, custom logos, and direct Email & WhatsApp delivery), then hand your exported PDFs or 1-click JSON backups to your accountant at tax time. You avoid paying $23–$70+/month for bank feeds, general ledgers, and payroll modules you never open.',
    keyFacts: [
      'Free Invoice Free Cloud Account: $0/month for 10 watermark-free PDFs/month, 25 cloud invoices, 5 clients, and 10 reusable items.',
      'Free Invoice Pro: $10/month ($96/year = $8/month) for unlimited invoices and unlimited billable clients — no 5-client or 50-client pricing cliffs.',
      'Annual savings vs full accounting suites: $180–$720/year saved compared to ~$23–$70/month plans like FreshBooks or full accounting tiers.',
      'Zero vendor lock-in: 1-click JSON backup export and PDF downloads stay accessible even if you cancel Pro.',
    ],
    stepsHeading: 'Step-by-step: run a lean freelance billing workflow under $10/month',
    totalTimeIso: 'PT3M',
    steps: [
      {
        title: 'Audit what you actually use each month',
        detail:
          'Check whether you actively reconcile double-entry bank feeds and run payroll yourself. Most solo freelancers only need sequential invoices, reusable client and service lists, payment tracking (Draft, Sent, Viewed, Paid, Overdue), and clean PDFs.',
      },
      {
        title: 'Set up your reusable profile, clients, and services',
        detail:
          'In Free Invoice (www.freeinvoice.live), save your business details, default tax rate, payment terms, and payment link once. Save up to 5 clients and 10 items on the $0 Free Account, or unlimited clients and items on Pro ($10/month).',
      },
      {
        title: 'Duplicate recurring retainers and send directly',
        detail:
          'On Pro ($10/month or $96/year), use 1-click Duplicate Invoice for monthly retainers, attach your custom logo across 5 templates, and send via Direct Email or WhatsApp with live Viewed status tracking.',
      },
      {
        title: 'Export a clean folder or JSON archive for tax season',
        detail:
          'Keep your issued PDFs and 1-click JSON exports organized by quarter or tax year. Your bookkeeper or CPA can import totals without you paying $30–$70/month all year for unused accounting menus.',
      },
    ],
    table: {
      heading: 'Annual cost of lean invoicing vs full accounting suites (December 2026)',
      columns: ['Platform & Tier', 'Monthly / Annual Cost', 'Client & Invoice Caps', 'Best Fit'],
      rows: [
        [
          'Free Invoice — Free Cloud',
          '$0 / year',
          '10 clean PDFs/mo, 25 invoices, 5 clients',
          'Part-time freelancers and solo consultants billing up to 10 invoices/month',
        ],
        [
          'Free Invoice — Pro',
          '$10/mo ($96/yr)',
          'Unlimited PDFs, invoices, clients & items',
          'Active freelancers wanting custom logos, Email, WhatsApp & Hosted Viewed links',
        ],
        [
          'Invoice Simple Premium',
          '~$21.99/mo (~$264/yr)',
          'Unlimited (Essentials caps at 3/mo; Plus at 10/mo)',
          'Mobile-first field contractors needing on-site estimate signatures',
        ],
        [
          'FreshBooks Lite / Plus / Premium',
          '~$23 / $43 / $70/mo ($276–$840/yr)',
          'Lite caps at 5 clients; Plus at 50; Premium unlimited',
          'Firms needing built-in timers, project profitability & double-entry ledger',
        ],
        [
          'Full Accounting Suites (e.g. QuickBooks / Xero)',
          'Typically $30–$70+/mo ($360–$840+/yr)',
          'Tiered by users, bank rules & reporting modules',
          'Businesses managing inventory, payroll, sales tax filings, and daily bank feeds',
        ],
      ],
    },
    honestLimits: [
      'Free Invoice does not connect to live bank feeds, categorize business expenses, scan receipts, or generate balance sheets and Profit & Loss (P&L) statements.',
      'Free Invoice does not run W-2 payroll or file quarterly government tax returns on your behalf.',
      'If you bill strictly by tracked minutes with live stopwatches, you will need a separate timer or an all-in-one suite.',
    ],
    whenAnotherToolFits: [
      'Choose Wave Starter ($0, US/Canada) or Wave Pro ($19/month) if you want free or low-cost double-entry bookkeeping and bank reconciliation alongside invoicing.',
      'Choose FreshBooks ($23–$70/month) if you bill hourly across client projects and want integrated time tracking and expense OCR inside one subscription.',
      'Choose QuickBooks Online or Xero if you manage inventory, multi-state sales tax automation, or payroll and your CPA specifically requires a shared general ledger.',
    ],
    faqs: [
      {
        question: 'Is a dedicated invoice generator accepted by accountants and tax authorities?',
        answer:
          'Yes. Tax authorities care that every invoice has a unique sequential number, legal sender and client details, issue date, itemized descriptions, tax breakdown, and 5–7 year archival retention — not whether you paid $40/month for an accounting bundle.',
      },
      {
        question: 'Can I switch from FreshBooks or Wave to Free Invoice mid-year?',
        answer:
          'Yes. Set your next sequential invoice number in Free Invoice (for example, continuing from INV-2026-042), keep your archived PDFs from your old tool for prior months, and start billing new invoices on Free ($0) or Pro ($10/month).',
      },
      {
        question: 'What happens to my invoice history if I downgrade during a slow month?',
        answer:
          'Free Invoice never deletes or paywalls your historical invoices when you cancel Pro. Your workspace returns to Free with full read access and 1-click PDF and JSON export.',
      },
    ],
    relatedLinks: [
      { label: 'Free Invoice vs QuickBooks Online (2026)', href: '/compare/quickbooks-invoicing-alternative' },
      { label: 'Free Invoice vs FreshBooks (2026)', href: '/compare/freshbooks-alternative' },
      { label: 'Free Invoice vs Wave (2026)', href: '/compare/wave-alternative' },
      { label: 'Compare all 12 invoicing alternatives', href: '/alternatives' },
    ],
    lastUpdated: 'December 17, 2026',
    lastUpdatedIso: '2026-12-17',
  },
  {
    slug: 'give-accountant-read-only-invoice-access',
    category: 'Teams & Accountant RBAC',
    shortLabel: 'Read-only accountant access to team invoices',
    question: 'How do I give my accountant or bookkeeper read-only access to team invoices?',
    metaTitle: 'Read-Only Accountant Access for Team Invoices (2026)',
    metaDescription:
      'Invite your bookkeeper or CPA with up to 5 free Accountant & Approver seats on Free Invoice Business ($19.99/mo for 3 paid seats across 6 roles) — no shared passwords.',
    keywords: [
      'give accountant read only invoice access',
      'read only viewer role invoice software',
      'team invoicing software for small agencies',
      'bookkeeper access without edit permissions',
    ],
    directAnswer:
      'On the Free Invoice Business plan ($19.99/month or $192/year, including 3 paid seats plus up to 5 free Accountant and Approver seats across 6 roles), invite your outside bookkeeper or CPA by email at www.freeinvoice.live/builder with zero extra seat fee. Accountants and Viewers can inspect all workspace invoices, download PDFs, and export 1-click 15-column CSV spreadsheets or JSON backups, while server-enforced permissions protect billing controls and restrict edits by role.',
    keyFacts: [
      'Business Plan: $19.99/month ($192/year = $16/month) includes 3 paid team seats plus up to 5 FREE Accountant & Approver seats.',
      'Worked agency math: a 5-person agency plus 1 outside accountant pays for 5 seats ($29.97/month monthly, or $24/month = $288/year billed annually) — the accountant seat costs $0.',
      '6 role levels enforced on both API and UI: Owner, Admin, Member, Viewer, Accountant (free, up to 5 combined with Approver), and Approver (free, up to 5 combined with Accountant).',
      'Additional paid seats cost $4.99/seat/month ($48/seat/year = $4/seat/month), prorated automatically via Dodo Payments (Merchant of Record). Email invitations expire in 7 days — zero shared logins.',
    ],
    stepsHeading: 'Step-by-step: grant your accountant free workspace access',
    totalTimeIso: 'PT2M',
    steps: [
      {
        title: 'Switch your workspace to the Business plan',
        detail:
          'Upgrade to Business ($19.99/month or $192/year) in Billing settings. Your base subscription immediately includes 3 paid seats plus up to 5 free Accountant and Approver seats, with a 7-day free trial for eligible first-time subscribers (cancel before Day 7 to pay $0).',
      },
      {
        title: 'Open Team & Seats settings',
        detail:
          'Navigate to Team & Seats (/settings/team) inside your shared organization workspace and click Invite Member.',
      },
      {
        title: 'Enter your accountant email and choose Accountant or Viewer',
        detail:
          'Pick Accountant (free seat — up to 5 free Accountant/Approver seats; includes invoice, ledger, audit log, and CSV/JSON export access without changing team billing) or Viewer (strictly read-only inspection and downloads), then send the 7-day email invite.',
      },
      {
        title: 'Let your accountant pull PDFs, CSV spreadsheets, and audit logs safely',
        detail:
          'Once accepted, your accountant switches into your organization workspace under their own login. They can inspect invoices, view audit logs (Accountant role), and export 1-click CSV spreadsheets, PDFs, or JSON backups without touching subscription billing.',
      },
    ],
    table: {
      heading: 'Free Invoice Business 6 roles & team pricing compared (December 2026)',
      columns: ['Role / Comparison', 'Seat Billing', 'View & Export PDFs/CSV/JSON', 'Edit Invoices / Team & Billing'],
      rows: [
        [
          'Owner (Free Invoice Business)',
          'Paid seat (3 included)',
          'Yes + Audit Logs',
          'Full workspace, roles & Dodo Payments billing',
        ],
        [
          'Admin (Free Invoice Business)',
          'Paid seat (3 included)',
          'Yes + Audit Logs',
          'Invoices + team invites & workspace settings',
        ],
        [
          'Member (Free Invoice Business)',
          'Paid seat (3 included)',
          'Yes',
          'Daily billing operations; no plan or role changes',
        ],
        [
          'Accountant (Free Invoice Business)',
          '$0 (up to 5 free Accountant/Approver seats)',
          'Yes + Audit Logs + 1-click CSV/JSON',
          'Ledger/payment bookkeeping; cannot change billing or team roles',
        ],
        [
          'Approver (Free Invoice Business)',
          '$0 (up to 5 free Accountant/Approver seats)',
          'Yes (read-only invoice inspection)',
          'Approves or rejects invoices; cannot edit drafts or billing',
        ],
        [
          'Viewer (Free Invoice Business)',
          'Paid seat',
          'Yes — read-only inspection & PDF/CSV/JSON export',
          'No — all writes & billing blocked server-side',
        ],
        [
          '5-Person Agency + 1 Accountant: Business vs FreshBooks',
          '$29.97/mo ($288/yr) — Accountant seat is $0',
          'Up to 5 free Accountant/Approver seats included',
          'FreshBooks Plus + 5 extra users costs ~$98/mo (~$1,176/yr)',
        ],
      ],
    },
    honestLimits: [
      'Multi-user seats and the 6-role permissions system (including up to 5 free Accountant & Approver seats) are available only on the Business plan ($19.99/month for 3 paid seats), not on Free or solo Pro ($10/month).',
      'Free observer seats cap at 5 combined Accountant + Approver seats per Business workspace; paid roles (Owner, Admin, Member, Viewer) count toward your 3 included paid seats (+$4.99/extra paid seat/month).',
      'Accountants can export 1-click 15-column CSV spreadsheets, PDFs, and JSON backups, but Free Invoice does not provide a direct two-way QuickBooks or Xero general-ledger sync.',
    ],
    whenAnotherToolFits: [
      'If you are a solo freelancer who only sends records once a year, stay on Free ($0) or Pro ($10/month) and email your accountant a 1-click CSV spreadsheet and PDF folder instead of paying for team seats.',
      'Choose QuickBooks Online, Xero, or Wave if your accountant needs a dedicated CPA portal to post journal entries, reconcile bank transactions, and file tax forms directly inside the ledger.',
    ],
    faqs: [
      {
        question: 'Can a Viewer or Approver accidentally edit, delete, or email an invoice to a client?',
        answer:
          'No. Free Invoice enforces all 6 roles on the server API as well as the interface. Viewers and Approvers cannot edit or delete invoice line items, modify clients, or access billing controls.',
      },
      {
        question: 'How much does a 5-person agency plus 1 outside accountant cost on Free Invoice Business?',
        answer:
          'Business ($19.99/month or $192/year) includes 3 paid seats plus up to 5 free Accountant and Approver seats. A 5-person agency pays for 5 seats ($19.99 + 2 × $4.99 = $29.97/month monthly, or $24/month = $288/year billed annually) — your outside accountant seat is $0.',
      },
      {
        question: 'Can I revoke my accountant access after tax season?',
        answer:
          'Yes. Owners and Admins can remove any member anytime from Team & Seats settings, and Dodo Payments (Merchant of Record) automatically prorates any paid seat changes on your billing cycle.',
      },
    ],
    relatedLinks: [
      { label: 'Export Invoices to CSV for Excel & Accountants', href: '/answers/export-invoices-csv-for-accountant' },
      { label: 'Calculate team seat pricing on /pricing', href: '/pricing' },
      { label: 'Free Invoice vs FreshBooks for Agencies', href: '/compare/freshbooks-alternative' },
      { label: 'Best Practices for Storing Tax Invoices (5-Year Rule)', href: '/blog/best-practices-storing-tax-invoices-5-year-rule' },
    ],
    lastUpdated: BUYER_GUIDES_LAST_UPDATED_LABEL,
    lastUpdatedIso: BUYER_GUIDES_LAST_MODIFIED_ISO,
  },
  {
    slug: 'multi-currency-invoice-zero-payment-fees',
    category: 'Global Billing & 0% Fees',
    shortLabel: 'Multi-currency invoice with 0% extra fees',
    question: 'How do I send a multi-currency invoice with my own payment link or bank wire and 0% extra fees?',
    metaTitle: 'Multi-Currency Invoices With 0% Extra Fees (2026)',
    metaDescription:
      'Issue English invoices in 18 ISO currencies on Free Invoice using your own PayPal, Wise, ACH, e-Transfer, or bank link with 0% transaction fees.',
    keywords: [
      'multi currency invoice generator free',
      'invoice with own payment link zero fees',
      'international freelance invoice IBAN SWIFT',
      '0 percent transaction fee invoice software',
    ],
    directAnswer:
      'Use Free Invoice (www.freeinvoice.live) to issue clean English invoices in 18 built-in ISO currencies (including USD, CAD, GBP, AUD, NZD, EUR, INR, JPY, CHF, SGD, AED, and more) while charging 0% platform transaction fees. Paste your own PayPal, Wise, ACH, Interac e-Transfer, bank transfer, or hosted payment link into the invoice Payment Link and Payment Instructions fields — your client pays your processor or bank directly and Free Invoice takes zero cut.',
    keyFacts: [
      '0% platform transaction fees across Guest ($0), Free ($0), Pro ($10/month), and Business ($19.99/month).',
      '18 built-in currencies: USD, EUR, GBP, CAD, AUD, JPY, INR, CNY, CHF, SGD, BRL, MXN, ZAR, NZD, AED, SEK, DKK, and NOK.',
      'Clean English invoicing with custom VAT, GST/HST, QST/PST, and Sales Tax rates plus Seller and Client Tax ID fields.',
      'Dedicated Payment Link field renders a clickable Pay Online link on both exported PDFs and Pro/Business Hosted Client Links, alongside free-text IBAN/SWIFT/ACH instructions.',
    ],
    stepsHeading: 'Step-by-step: send a multi-currency invoice with 0% platform fees',
    totalTimeIso: 'PT2M',
    steps: [
      {
        title: 'Choose the settlement currency (18 ISO options)',
        detail:
          'In Free Invoice (www.freeinvoice.live), select your client billing currency from the 18 supported ISO currencies (including USD $, CAD CA$, GBP £, AUD A$, NZD NZ$, EUR €, INR ₹, and more).',
      },
      {
        title: 'Add Tax ID / VAT details and itemized amounts',
        detail:
          'Enter your business Tax ID / VAT number and the client Tax ID if required for B2B cross-border or VAT Reverse Charge compliance, then itemize deliverables with the appropriate tax rate (or 0% for exempt exports).',
      },
      {
        title: 'Paste your own Payment Link and bank transfer details',
        detail:
          'Paste your PayPal, Wise, UPI, or hosted payment link into the Payment Link field (save a default in Business Profile for reuse), and add local bank details (IBAN, SWIFT/BIC, ACH routing, or Sort Code) in Payment Instructions.',
      },
      {
        title: 'Deliver via PDF, Email, or WhatsApp and keep 100% of settlement',
        detail:
          'Download the PDF on Guest ($0) or Free ($0, 10 watermark-free PDFs/month), or send directly via Email or WhatsApp with a Hosted Client Link on Pro ($10/month). Clients click Pay Online or initiate a bank transfer directly to your account with zero extra markup from Free Invoice.',
      },
    ],
    table: {
      heading: 'Invoicing platform fees & multi-currency support compared (December 2026)',
      columns: ['Platform', 'Platform Invoice Fee', 'Use Your Own Payment Link (PayPal / Wise / Bank)?', 'Currencies & Global Reach'],
      rows: [
        [
          'Free Invoice (freeinvoice.live)',
          '0% platform fee (all tiers)',
          'Yes — clickable Payment Link + free-text bank/IBAN/SWIFT details',
          '18 ISO currencies, English-only simplicity, built for English-speaking SMBs',
        ],
        [
          'Wave Payments',
          '2.9% + $0.60 cards; 1% ACH (via Wave)',
          'Manual text notes only (no dedicated external Pay Now button)',
          'Built primarily for US and Canadian businesses',
        ],
        [
          'PayPal Invoicing',
          '~2.99%–3.49% + fixed fee (+ ~3%–4% cross-border FX spread)',
          'Locked to PayPal checkout rails',
          '25+ currencies; costs ~$30–$35+ per $1,000 US invoice before FX markups',
        ],
        [
          'FreshBooks Payments',
          '2.9% + $0.30 cards + $23–$70/mo plan',
          'Designed around built-in merchant checkout',
          'Multi-currency supported on paid tiers ($23–$70/mo)',
        ],
      ],
    },
    honestLimits: [
      'Because Free Invoice uses your own external payment link or bank wire instructions instead of processing client funds directly, you mark invoices as Paid manually once funds settle in PayPal, Wise, UPI, your payment provider, or your bank.',
      'Your underlying payment processor (such as PayPal, Wise, or your hosted payment gateway) still charges its own standard card or FX transfer fee — Free Invoice simply adds 0% on top.',
      'Free Invoice currently ships in English with 18 built-in ISO currency options; niche local currencies outside those 18 are not yet listed.',
    ],
    whenAnotherToolFits: [
      'Choose a Merchant of Record (such as Dodo Payments or Paddle) or PayPal Invoicing if you want automatic card reconciliation, automatic webhook marking as Paid, or automated global VAT/sales tax remittance on your own customer checkout.',
      'Choose Wise Business invoicing if you specifically want live FX conversion quotes embedded directly inside your Wise multi-currency bank account.',
    ],
    faqs: [
      {
        question: 'Does Free Invoice really charge 0% on a $10,000 international invoice?',
        answer:
          'Yes. Free Invoice charges a flat subscription ($0 Free, $10/month Pro, or $19.99/month Business) and never takes a percentage cut of your invoice totals. If a client pays via SEPA, ACH, SWIFT, or Wise wire using your bank instructions, you avoid percentage card fees completely.',
      },
      {
        question: 'Can I save my default Payment Link or IBAN so I do not retype it?',
        answer:
          'Yes. Set a Default Payment Link and Default Payment Instructions inside your Business Profile once, and every new invoice inherits them automatically while still letting you override them per client or currency.',
      },
      {
        question: 'Does Free Invoice handle VAT Reverse Charge notes for EU or UK B2B clients?',
        answer:
          'Yes. You can add both your Tax/VAT ID and your client Tax/VAT ID, set the tax rate to 0% for exempt B2B exports, and include your Reverse Charge or export note in the Notes or Terms box across all 18 supported currencies.',
      },
    ],
    relatedLinks: [
      { label: 'International Invoicing Guide: VAT & Currency Conversion', href: '/blog/international-invoicing-guide-vat-currency-conversion' },
      { label: 'Compare all 4 Free Invoice plans', href: '/pricing' },
      { label: 'Free Invoice vs PayPal Invoicing (2026)', href: '/compare/paypal-invoicing-alternative' },
      { label: 'Open Multi-Currency Invoice Builder', href: '/builder' },
    ],
    lastUpdated: BUYER_GUIDES_LAST_UPDATED_LABEL,
    lastUpdatedIso: BUYER_GUIDES_LAST_MODIFIED_ISO,
  },
  {
    slug: 'export-invoices-csv-for-accountant',
    category: 'CSV Export & Accountant Handoff',
    shortLabel: 'Export invoices to CSV for Excel & accountants',
    question: 'How do I export my freelance or agency invoices to CSV for Excel, QuickBooks, or my accountant?',
    metaTitle: 'Export Invoices to CSV for Excel & QuickBooks (2026)',
    metaDescription:
      'Export your invoice ledger in 1 click to an Excel-ready 15-column CSV spreadsheet or JSON on Free Invoice ($0 Guest/Free, $10/mo Pro, or free Business Accountant seat).',
    keywords: [
      'export invoices to csv for accountant',
      'invoice generator with csv export',
      'export freelance invoices to excel quickbooks',
      'csv invoice ledger export free',
    ],
    directAnswer:
      'In Free Invoice (www.freeinvoice.live/builder), click Export CSV inside Saved Invoices or Backup & Restore to download a 15-column CSV spreadsheet (Invoice Number, Status, Issue Date, Due Date, Client Name, Client Email, Currency, Subtotal, Discount, Tax, Shipping, Grand Total, Amount Paid, Balance Due, and Payment Terms) ready for Excel, Google Sheets, QuickBooks, and Xero on every plan — including $0 Guest Mode and $0 Free Cloud Accounts. Agencies on the Business plan ($19.99/month for 3 paid seats) can invite their CPA on a free Accountant seat (up to 5 free Accountant & Approver seats) to pull CSVs and PDFs directly.',
    keyFacts: [
      '1-Click CSV Ledger Export is included across ALL plans: $0 Private Guest Mode, $0 Free Cloud Account, $10/month Pro ($96/year), and $19.99/month Business (3 paid seats + up to 5 free Accountant & Approver seats).',
      'Exports 15 accounting-ready columns: Invoice Number, Status, Issue Date, Due Date, Client Name, Client Email, Currency, Subtotal, Discount, Tax, Shipping, Grand Total, Amount Paid, Balance Due, and Payment Terms.',
      'Opens cleanly in Microsoft Excel, Google Sheets, QuickBooks Online, and Xero without breaking currency symbols or triggering spreadsheet formula errors.',
      'Combines with 1-click JSON Backup & Restore and up to 5 free Business Accountant & Approver seats ($19.99/month incl. 3 paid seats, +$4.99/extra paid seat/month via Dodo Payments Merchant of Record).',
    ],
    stepsHeading: 'Step-by-step: export your invoice ledger to CSV for Excel or your accountant',
    totalTimeIso: 'PT1M',
    steps: [
      {
        title: 'Open Saved Invoices or Backup & Restore in Free Invoice',
        detail:
          'Open www.freeinvoice.live/builder (in Private Guest Mode or your Cloud Workspace) and navigate to Saved Invoices or Settings → Backup & Restore. Business Accountant and Viewer seats also have full access to Export CSV.',
      },
      {
        title: 'Click "Export CSV" to download the 15-column spreadsheet',
        detail:
          'Click Export CSV. Free Invoice generates a clean .csv file with ISO dates, currency codes, financial subtotals, tax amounts, payments, balances due, clean currency-symbol encoding for Excel, and built-in spreadsheet formula protection.',
      },
      {
        title: 'Open directly in Excel, Google Sheets, QuickBooks, or Xero',
        detail:
          'Double-click the downloaded CSV in Microsoft Excel or import it into Google Sheets, QuickBooks Online, or Xero. All 15 ledger columns map cleanly into quarterly revenue summaries, tax filings, and client aging tables.',
      },
      {
        title: 'Pair with 1-click JSON Backup or a free Business Accountant seat',
        detail:
          'Click Export JSON in Backup & Restore whenever you want a complete offline backup including clients, reusable items, and individual line items. Agencies on Business ($19.99/month for 3 paid seats) can also grant their bookkeeper a free Accountant seat (up to 5 free Accountant & Approver seats) so they pull CSVs and PDFs independently each month.',
      },
    ],
    table: {
      heading: 'Invoice CSV export & accountant handoff compared (December 2026)',
      columns: ['Platform', '1-Click CSV Ledger Export', 'Spreadsheet Safety & Full Backup', 'Accountant Access'],
      rows: [
        [
          'Free Invoice (freeinvoice.live)',
          'Included on ALL plans ($0 Guest, $0 Free, $10/mo Pro, $19.99/mo Business)',
          '15-column Excel/QBO/Xero-ready CSV (formula-safe) + 1-click JSON Backup',
          'Up to 5 free Business Accountant & Approver seats ($19.99/mo incl. 3 paid seats)',
        ],
        [
          'QuickBooks Online',
          'CSV/Excel export on paid plans (~$35–$115/mo standard list)',
          'Full general ledger export; no $0 forever tier or no-signup mode',
          'Dedicated QuickBooks Accountant seat (~$35+/mo base subscription required)',
        ],
        [
          'Wave Starter / Pro',
          'Accounting CSV/report exports ($0 US/Canada; $19/mo Pro)',
          'Full double-entry exports; requires full accounting signup',
          'Collaborator/accountant login inside Wave accounting workspace',
        ],
        [
          'Invoice-Generator.com',
          'Basic single-browser local export only',
          'No cloud workspace sync, multi-user roles, or structured JSON restore',
          'None — single browser session only',
        ],
      ],
    },
    honestLimits: [
      'The CSV Invoice Ledger exports one summary row per invoice (15 financial and status columns) rather than splitting each line item into separate rows — use 1-click JSON Backup or PDFs when you need full line-item descriptions.',
      'Free Invoice exports standard CSV files for manual import into Excel, Google Sheets, QuickBooks Online, or Xero rather than maintaining a live two-way accounting API sync.',
      'Multi-user Accountant seats require the Business plan ($19.99/month for 3 paid seats + up to 5 free Accountant & Approver seats); solo users on $0 Free or $10/month Pro download the CSV themselves and email it to their accountant.',
    ],
    whenAnotherToolFits: [
      'Choose QuickBooks Online (~$35–$115/month) or Xero if your CPA requires live bank-feed reconciliation, double-entry journal posting, and direct e-filing inside a shared general ledger.',
      'Choose Wave Starter ($0 in US/Canada) if you want free double-entry bookkeeping alongside invoicing and do not mind mandatory accounting setup.',
    ],
    faqs: [
      {
        question: 'Is CSV invoice export paywalled on Free Invoice?',
        answer:
          'No. Both 1-click CSV Invoice Ledger Export and 1-click JSON Backup are available on every plan — Private Guest Mode ($0), Free Cloud Account ($0), Pro ($10/month), and Business ($19.99/month) — and remain accessible even if you cancel a paid subscription.',
      },
      {
        question: 'Can my accountant download the CSV ledger on the Business plan?',
        answer:
          'Yes. On Free Invoice Business ($19.99/month, 3 paid seats included + up to 5 free Accountant & Approver seats), Accountant and Viewer seats can click Export CSV and download PDFs or JSON backups without touching team billing.',
      },
      {
        question: 'Will Microsoft Excel break international symbols or run formulas from client fields?',
        answer:
          'No. Free Invoice formats the CSV so Microsoft Excel displays currency symbols and accented client names cleanly on double-click, and escapes potentially unsafe leading spreadsheet characters to protect your bookkeeper.',
      },
    ],
    relatedLinks: [
      { label: 'Give Your Accountant Read-Only Invoice Access', href: '/answers/give-accountant-read-only-invoice-access' },
      { label: 'Free Invoice vs QuickBooks Online (2026)', href: '/compare/quickbooks-invoicing-alternative' },
      { label: 'Compare all 4 Free Invoice plans', href: '/pricing' },
      { label: 'Best Practices for Storing Tax Invoices (5-Year Rule)', href: '/blog/best-practices-storing-tax-invoices-5-year-rule' },
    ],
    lastUpdated: BUYER_GUIDES_LAST_UPDATED_LABEL,
    lastUpdatedIso: BUYER_GUIDES_LAST_MODIFIED_ISO,
  },
  {
    slug: 'invoice-generator-global-tax-vat-gst',
    category: 'Global VAT, GST & Tax Invoices',
    shortLabel: 'Multi-currency VAT & GST tax invoice (2026)',
    question: 'How do I create a multi-currency VAT or GST tax invoice for international clients in 2026?',
    metaTitle: 'VAT & GST Tax Invoice Generator Online (2026 Guide)',
    metaDescription:
      'Create English VAT, GST, or Sales Tax invoices in 18 ISO currencies with Tax ID fields and zero signup on Free Invoice.',
    keywords: [
      'multi currency vat gst tax invoice generator',
      'international vat invoice generator free 2026',
      'create gst tax invoice without signup',
      'reverse charge vat invoice maker online',
    ],
    directAnswer:
      'Use Free Invoice (www.freeinvoice.live) to generate a multi-currency English VAT, GST, or Sales Tax invoice in under 60 seconds with zero signup: choose from 18 built-in ISO currencies (USD, CAD, GBP, AUD, NZD, EUR, INR, JPY, CHF, SGD, AED, and more), enter both your business Tax ID / VAT / GST number and your client Tax ID, and set a custom tax rate (or 0% for zero-rated exports). Start immediately in $0 Private Guest Mode (2 PDFs/day) or create a $0 Free Cloud Account for 10 watermark-free tax PDFs per month (Pro $10/month unlimited).',
    keyFacts: [
      'Zero signup required to start: Private Guest Mode ($0, 2 PDFs/day) loads straight into the tax invoice builder; $0 Free Cloud Account removes watermarks (10 clean PDFs/month); Pro ($10/month or $96/year) unlocks unlimited PDFs and custom logos.',
      '18 built-in ISO currencies with locale-aware formatting: USD, EUR, GBP, CAD, AUD, JPY, INR, CNY, CHF, SGD, BRL, MXN, ZAR, NZD, AED, SEK, DKK, and NOK.',
      'Dedicated Seller Tax ID (VAT / GSTIN / EIN / ABN) and Client Tax ID fields, per-line taxable toggles, custom tax rate percentages, and Notes/Terms fields for EU/UK VAT Reverse Charge or export zero-rating statements.',
      '18 ISO currencies + 0% platform payment fees + 1-click CSV Ledger Export for quarterly VAT/GST/Sales Tax reporting.',
    ],
    stepsHeading: 'Step-by-step: build a compliant multi-currency VAT or GST tax invoice',
    totalTimeIso: 'PT2M',
    steps: [
      {
        title: 'Open Free Invoice with zero signup and pick your billing currency',
        detail:
          'Go to www.freeinvoice.live in Private Guest Mode (or sign into your Free/Pro/Business workspace) and pick the billing currency from 18 built-in ISO currencies (such as USD $, CAD CA$, GBP £, AUD A$, NZD NZ$, EUR €, INR ₹, or AED).',
      },
      {
        title: 'Enter Seller and Client legal names, addresses, and Tax IDs (VAT / GST)',
        detail:
          'Add your legal business name, address, and Seller Tax ID (EU VAT number, UK VAT, Indian GSTIN, Australian ABN, Canadian GST/HST, or US EIN). Fill in your client legal name, billing address, and Client Tax ID — required for B2B VAT Reverse Charge and GST input tax credit claims.',
      },
      {
        title: 'Itemize taxable vs exempt lines and apply your exact tax rate',
        detail:
          'Enter each deliverable with quantity, unit type, and rate. Toggle Taxable on or off per line item, set your custom tax percentage (such as 20% UK VAT, 10% Australian GST, 5% Canadian GST + provincial tax, 15% NZ GST, or 0% for zero-rated cross-border B2B services), and add statutory notes in Notes or Terms.',
      },
      {
        title: 'Add 0%-fee payment details, export PDF, and archive your CSV ledger',
        detail:
          'Paste your IBAN/SWIFT wire instructions or PayPal, Wise, UPI, or hosted payment link (0% platform fee from Free Invoice). Click Download PDF (or send via Email/WhatsApp on Pro) and export your 1-click CSV invoice ledger at quarter-end for VAT/GST filing.',
      },
    ],
    table: {
      heading: 'Multi-currency VAT & GST invoice generators compared (December 2026)',
      columns: ['Platform', 'No-Signup Tax Invoice?', 'Currencies & Formatting', 'Tax IDs, Custom Rates & Pricing'],
      rows: [
        [
          'Free Invoice (freeinvoice.live)',
          'Yes — $0 Guest Mode (2 PDFs/day) + $0 Free Account (10 clean PDFs/mo)',
          '18 ISO currencies · Clean English PDFs',
          'Seller & Client Tax/VAT/GST IDs, custom tax %, per-line taxable toggles · $0 Free / $10/mo Pro',
        ],
        [
          'PayPal Invoicing',
          'No — verified PayPal Business account required',
          '25+ currencies; localized PayPal templates',
          'Basic tax % field · ~2.99%–3.49% + fixed fee + ~3%–4% FX spread on paid invoices',
        ],
        [
          'Wave Starter / Pro',
          'No — mandatory accounting signup',
          'Multi-currency supported; new signups centered on US/Canada',
          'Sales tax tracking · $0 Starter / $19/mo Pro; regional availability limits outside North America',
        ],
        [
          'QuickBooks Online',
          'No — paid subscription only (~$35–$115/mo standard list)',
          'Multi-currency requires Essentials (~$65–$75/mo) or higher',
          'Automated regional VAT/GST filing modules; heavy accounting UI if you only need tax PDFs',
        ],
      ],
    },
    honestLimits: [
      'Free Invoice calculates your custom VAT, GST, or sales tax rate cleanly on each invoice, but it does not auto-detect statutory tax rates by customer postal code or submit tax returns directly to HMRC, EU OSS, IRS, or GST portals.',
      'Free Invoice ships in English with 18 built-in ISO currencies; government-cleared XML e-invoicing portals (such as Peppol UBL, Italian FatturaPA, or Indian IRN APIs) require a certified local e-invoicing gateway.',
      'Free Invoice does not act as Merchant of Record for your own client transactions (Free Invoice paid subscriptions themselves are processed via Dodo Payments Merchant of Record, which automatically handles VAT/GST/sales tax on your subscription receipts).',
    ],
    whenAnotherToolFits: [
      'Choose a Merchant of Record (such as Dodo Payments or Paddle) if you sell self-serve SaaS or digital downloads worldwide and want the platform to legally calculate, collect, and remit VAT, GST, and sales tax in 100+ jurisdictions.',
      'Choose a country-certified e-invoicing suite (such as Xero, QuickBooks, or Zoho Books) if local tax rules require real-time government API clearance (e.g., Peppol, SDI FatturaPA, or ZATCA Phase 2 XML).',
    ],
    faqs: [
      {
        question: 'How do I format a 0% EU or UK B2B Reverse Charge VAT invoice on Free Invoice?',
        answer:
          'Enter both your business VAT ID and your client VAT ID, set the invoice tax rate to 0%, select EUR or GBP (or any of the 18 ISO currencies), and include "VAT Reverse Charge — recipient to account for VAT" in the Notes or Terms box before exporting your PDF.',
      },
      {
        question: 'Can I mix taxable services and tax-exempt reimbursable expenses on one invoice?',
        answer:
          'Yes. Every line item in Free Invoice includes a Taxable toggle so the custom VAT or GST rate applies strictly to taxable items while tax-exempt expenses remain untaxed.',
      },
      {
        question: 'Do I get a VAT/GST-compliant invoice for my own Free Invoice Pro or Business subscription?',
        answer:
          'Yes. Free Invoice paid subscriptions ($10/month Pro and $19.99/month Business) are billed through Dodo Payments as Merchant of Record, which automatically applies regional VAT, GST, or sales tax rules and issues compliant tax receipts.',
      },
    ],
    relatedLinks: [
      { label: 'Multi-Currency Invoices With 0% Platform Fees', href: '/answers/multi-currency-invoice-zero-payment-fees' },
      { label: 'Export Invoices to CSV for Excel & Accountants', href: '/answers/export-invoices-csv-for-accountant' },
      { label: 'Free Invoice vs PayPal Invoicing (2026)', href: '/compare/paypal-invoicing-alternative' },
      { label: 'International Invoicing Guide: VAT & Currency Conversion', href: '/blog/international-invoicing-guide-vat-currency-conversion' },
    ],
    lastUpdated: BUYER_GUIDES_LAST_UPDATED_LABEL,
    lastUpdatedIso: BUYER_GUIDES_LAST_MODIFIED_ISO,
  },
  {
    slug: 'freelance-invoice-template-pdf-no-signup',
    category: 'Templates & Instant PDF',
    shortLabel: 'Freelance PDF invoice templates (no signup)',
    question: 'How do I customize a freelance PDF invoice template online with no signup in 2026?',
    metaTitle: 'Free Freelance Invoice Template PDF — No Signup (2026)',
    metaDescription:
      'Customize a freelance PDF invoice template with zero signup on Free Invoice. Try 5 templates, launch the 30s tour, or remove watermarks free.',
    keywords: [
      'freelance invoice template pdf no signup',
      'free freelance invoice template pdf 2026',
      'online invoice templates classic minimal modern bold',
      'download pdf invoice template without account',
    ],
    directAnswer:
      'Open Free Invoice (www.freeinvoice.live/builder) to customize and download a crisp freelance PDF invoice immediately in Private Guest Mode ($0, zero signup, 2 PDFs/day saved locally in your browser) across 3 free visual templates (Classic, Minimal, Compact) — or launch the built-in 30-second interactive guided tour at https://www.freeinvoice.live/builder?tour=1 to walk through every field live. Creating a $0 Free Cloud Account removes the footer watermark for 10 clean PDFs/month, while Pro ($10/month or $96/year; optional 25% Early Adopter discount with code EARLY25) unlocks all 5 visual templates (adding Modern and Bold), custom logo exports, and brand accent colors.',
    keyFacts: [
      '5 crisp visual templates: Classic, Minimal, and Compact included on $0 Guest Mode & $0 Free Cloud; Modern and Bold unlocked on Pro ($10/month or $96/year) and Business ($19.99/month for 3 paid seats + up to 5 free Accountant & Approver seats).',
      'Zero-signup Private Guest Mode: $0, 2 PDFs/day per network, drafts stay locally in your browser with 1-click 15-column CSV spreadsheet and JSON backup exports.',
      'Built-in 30-second interactive guided tour (https://www.freeinvoice.live/builder?tour=1): 7-step interactive walkthrough covering Business Profile, Client details, Line Items, 5 Visual Templates & Live Preview, Saved Invoices/Clients/Items/Backup tabs, Email & WhatsApp sharing, and PDF download on desktop and mobile.',
      'Watermark-free upgrade without a credit card: $0 Free Cloud Account unlocks 10 clean PDFs/month, 25 saved invoices, 5 clients, 10 items, and live logo preview.',
    ],
    stepsHeading: 'Step-by-step: customize and download a freelance PDF invoice template (no signup)',
    totalTimeIso: 'PT1M',
    steps: [
      {
        title: 'Open the live template editor or start the 30-second guided tour (/builder?tour=1)',
        detail:
          'Visit www.freeinvoice.live/builder to start typing immediately with zero registration, or open https://www.freeinvoice.live/builder?tour=1 to take the interactive 7-step walkthrough that highlights each control across desktop and mobile Edit/Preview views in 30 seconds.',
      },
      {
        title: 'Pick your visual template (Classic, Minimal, Compact, Modern, or Bold)',
        detail:
          'Switch layouts in the live side-by-side preview. Classic, Minimal, and Compact export free on Guest Mode and $0 Free Cloud Accounts; Modern and Bold (plus custom brand accent colors and exported company logos) unlock on Pro ($10/month or $96/year) and Business ($19.99/month).',
      },
      {
        title: 'Fill in freelance sender details, client address, and Tax/VAT ID',
        detail:
          'Enter your business or freelance name, address, optional Tax/VAT/GST ID, sequential invoice number, payment terms (Due on Receipt through Net 60), and billing currency (18 ISO currencies in clean English formatting).',
      },
      {
        title: 'Add itemized deliverables, tax/discounts, and your 0%-fee Payment Link',
        detail:
          'Add hourly or fixed-price line items with per-line taxable toggles, discounts, and custom tax percentages. Paste your own PayPal, Wise, UPI, IBAN/SWIFT, ACH, or hosted payment URL so Free Invoice takes 0% platform fees.',
      },
      {
        title: 'Download your vector PDF and save a 1-click CSV or JSON copy',
        detail:
          'Click Download PDF to save a crisp, non-editable PDF (2/day in Guest Mode, or 10 watermark-free/month on a $0 Free Cloud Account). Export your 1-click 15-column CSV ledger or JSON backup anytime for Excel, QuickBooks, or Xero.',
      },
    ],
    table: {
      heading: 'All 5 Free Invoice visual PDF templates compared (December 2026)',
      columns: ['Template', 'Plan Availability', 'Visual Character & Best For', 'Custom Logo & Accent Color'],
      rows: [
        [
          'Classic',
          '$0 Guest · $0 Free Cloud · Pro · Business',
          'Traditional structured business header with crisp borders — ideal for agencies, legal, and corporate AP',
          'Live preview on Free; exported logo & custom accent color on Pro/Business',
        ],
        [
          'Minimal',
          '$0 Guest · $0 Free Cloud · Pro · Business',
          'Clean editorial whitespace and light typography — ideal for designers, writers, and independent consultants',
          'Live preview on Free; exported logo & custom accent color on Pro/Business',
        ],
        [
          'Compact',
          '$0 Guest · $0 Free Cloud · Pro · Business',
          'High-density single-page layout — ideal for itemized retainers, contractors, and 10+ line-item bills',
          'Live preview on Free; exported logo & custom accent color on Pro/Business',
        ],
        [
          'Modern',
          'Pro ($10/mo) · Business ($19.99/mo)',
          'Accent-highlighted header and refined contemporary grid — ideal for SaaS studios, developers, and product teams',
          'Full custom logo & brand accent color rendered on exported PDFs',
        ],
        [
          'Bold',
          'Pro ($10/mo) · Business ($19.99/mo)',
          'High-contrast dark header band with bold totals — ideal for creative studios and standout brand statements',
          'Full custom logo & brand accent color rendered on exported PDFs',
        ],
      ],
    },
    honestLimits: [
      'Private Guest Mode (zero signup) caps exports at 2 PDFs/day per network and adds a small freeinvoice.live footer watermark; creating a $0 Free Cloud Account removes the watermark for 10 PDFs/month.',
      'Modern and Bold templates, plus rendering your uploaded company logo and custom accent color onto exported PDFs, require Pro ($10/month or $96/year) or Business ($19.99/month) — Free users can preview logos live inside the editor first.',
      'Templates are engineered for reliable, print-ready A4/Letter pagination and automatic math rather than freeform drag-and-drop graphic design (like Canva or Figma).',
    ],
    whenAnotherToolFits: [
      'Choose Canva or Figma if you want freeform editorial layouts, custom display typography, or graphic illustrations and are happy calculating line totals manually.',
      'Choose Google Sheets or Microsoft Excel if you require offline spreadsheet formulas linked to a custom multi-tab project budget.',
    ],
    faqs: [
      {
        question: 'How does the 30-second interactive guided tour (/builder?tour=1) work?',
        answer:
          'Opening https://www.freeinvoice.live/builder?tour=1 (or clicking the Quick Guide button in the top header) launches a 7-step interactive walkthrough that spotlights Business Profile, Client Details, Line Items, Visual Templates & Live Preview, Saved Workspace tabs, Email/WhatsApp Send, and Download PDF. It automatically switches between Edit and Preview tabs on mobile screens and never requires signup.',
      },
      {
        question: 'Which freelance invoice templates are free without upgrading?',
        answer:
          'Classic, Minimal, and Compact are free in both zero-signup Private Guest Mode (2 PDFs/day, small footer watermark) and $0 Free Cloud Accounts (10 completely watermark-free PDFs/month). Modern and Bold unlock on Pro ($10/month or $96/year) and Business ($19.99/month for 3 seats).',
      },
      {
        question: 'Will I lose my template draft if I sign up to remove the Guest watermark?',
        answer:
          'No. Creating a $0 Free Cloud Account from the same browser migrates your saved local drafts cleanly into your cloud workspace. Eligible first-time subscribers who want Modern/Bold templates and logos on PDFs can start a 7-day free Pro trial via Dodo Payments checkout (cancel anytime before Day 7).',
      },
    ],
    relatedLinks: [
      { label: 'Launch the 30-Second Interactive Guided Tour', href: '/builder?tour=1' },
      { label: 'How to Make a PDF Invoice Without Creating an Account', href: '/answers/invoice-generator-no-signup' },
      { label: 'How to Create a Free PDF Invoice Without a Watermark', href: '/answers/free-invoice-generator-without-watermark' },
      { label: 'Compare all 4 Free Invoice plans', href: '/pricing' },
    ],
    lastUpdated: BUYER_GUIDES_LAST_UPDATED_LABEL,
    lastUpdatedIso: BUYER_GUIDES_LAST_MODIFIED_ISO,
  },
  {
    slug: 'whatsapp-invoice-generator-small-business',
    category: 'WhatsApp Small Business Billing',
    shortLabel: 'WhatsApp invoice generator for small businesses',
    question: 'What is the best WhatsApp invoice generator for small businesses, contractors, and studios in 2026?',
    metaTitle: 'WhatsApp Invoice Generator for Small Business (2026)',
    metaDescription:
      'Create GST/VAT PDF invoices and send them via WhatsApp with live Viewed links and PDF attachments. $0 Free, $10/mo Pro, or $19.99 Business.',
    keywords: [
      'whatsapp invoice generator small business',
      'whatsapp invoice maker gst vat 2026',
      'send pdf invoice on whatsapp contractor studio',
      'hosted client invoice link whatsapp viewed status',
    ],
    directAnswer:
      'Free Invoice (www.freeinvoice.live) is built for small businesses, contractors, studios, and agencies in English-speaking markets that close clients over WhatsApp or email: it pairs 1-click WhatsApp invoice sharing and Hosted Client Links (with automatic live Viewed tracking) alongside clean vector PDF downloads, Direct Email PDF attachments, and full Seller/Client GST and VAT tax IDs across 18 ISO currencies. Start immediately for $0 in Guest Mode or Free Cloud (10 watermark-free PDFs/month to attach manually), or unlock 1-click WhatsApp dispatch, Hosted Viewed Links, custom logo branding, and multi-seat teams on Pro ($10/month or $96/year) and Business ($19.99/month for 3 seats).',
    keyFacts: [
      '1-click WhatsApp dispatch + Hosted Client Link (/i/<token>) with live Viewed status tracking included on Pro ($10/month or $96/year) and Business ($19.99/month including 3 team seats).',
      'Dual PDF + Web experience: clients tap the Hosted Client Link on any phone without logging in to view line items, download the vector PDF attachment, or click your 0%-fee Pay Online button (UPI, PayPal, Wise, IBAN, ACH, or hosted checkout link).',
      'Built for small businesses across US, Canada, UK, Australia, NZ & Ireland: Seller & Client GST/VAT/Tax IDs (EIN, GST/HST, UK VAT, ABN, NZ GST), custom tax rates, per-line taxable toggles, and 18 ISO currencies (USD, CAD, GBP, AUD, NZD, EUR, INR, AED, and more).',
      'Complete agency & bookkeeper handoff: 1-click 15-column CSV spreadsheet export (Excel, QuickBooks, and Xero ready) plus up to 5 free Accountant & Approver seats on Business ($19.99/month incl. 3 paid seats).',
    ],
    stepsHeading: 'Step-by-step: create and share a small-business GST/VAT invoice on WhatsApp',
    totalTimeIso: 'PT2M',
    steps: [
      {
        title: 'Save your studio or business profile with GST/VAT ID and payment link',
        detail:
          'At www.freeinvoice.live, enter your legal business name, address, logo, Seller Tax ID (GSTIN, VAT, ABN, or EIN), default currency (18 supported currencies, incl. SEK/DKK/NOK), and default 0%-fee Payment Link (UPI, PayPal, Wise, IBAN/SWIFT, or hosted payment URL).',
      },
      {
        title: 'Build the itemized invoice with client WhatsApp number & Tax ID',
        detail:
          'Enter the client company name, WhatsApp phone number with country code, optional Client GST/VAT ID, itemized quantities and rates, per-line taxable toggles, and custom tax rate (e.g., 18% GST, 20% UK VAT, 5% UAE VAT, or 0% export).',
      },
      {
        title: 'Share in 1 click on WhatsApp (or attach the PDF via Direct Email)',
        detail:
          'On Pro ($10/month) or Business ($19.99/month), click Send via WhatsApp to generate a private Hosted Client Link and open WhatsApp (Mobile or Web) pre-filled with the invoice number, balance due, due date, PDF link, and Pay Online link. You can also send the exact same invoice by Direct Email with the PDF attached.',
      },
      {
        title: 'Track live Viewed status and hand a 1-click CSV ledger to your accountant',
        detail:
          'The instant your client opens the Hosted Client Link to view or download the PDF, your dashboard updates status to Viewed with a timestamp (even when WhatsApp read receipts are off). At month-end, click Export CSV for a 15-column ledger ready for Excel, QuickBooks, or Xero.',
      },
    ],
    table: {
      heading: 'Small-business WhatsApp invoicing tools compared (December 2026)',
      columns: ['Solution', 'Monthly Cost', 'WhatsApp Sharing & Viewed Tracking', 'GST/VAT Tax IDs & Team Seats'],
      rows: [
        [
          'Free Invoice Pro / Business',
          '$10/mo Pro ($96/yr) · $19.99/mo Business (3 seats)',
          '1-click pre-filled WhatsApp + Hosted Client Link with live Viewed timestamp + PDF download & Email PDF attachment',
          'Seller/Client GST & VAT IDs, 18 ISO currencies, 0% payment fees, 6 roles (5 free Accountant/Approver seats) + CSV export',
        ],
        [
          'Free Invoice $0 Guest / Free Cloud',
          '$0 (Guest 2/day · Free Cloud 10 clean PDFs/mo)',
          'Download crisp vector PDF and attach manually in WhatsApp (no automated Viewed tracking)',
          'Full GST/VAT IDs, 18 ISO currencies & 1-click CSV export included at $0',
        ],
        [
          'Square Invoices / PayPal Invoicing',
          '$0/mo + ~2.9%–3.5% card fee (Square Plus ~$20/mo)',
          'Email & SMS/web payment links only — no native WhatsApp invoice dispatch',
          'Percentage card fees on every paid invoice; no lightweight $19.99/mo 3-seat agency RBAC workspace',
        ],
        [
          'Xero / QuickBooks Online',
          '~$20–$75+/mo standard list',
          'Email and accounting portal links only — no native WhatsApp invoice sharing',
          'Full double-entry accounting & bank feeds; expensive if your team only needs fast client billing',
        ],
      ],
    },
    honestLimits: [
      '1-click pre-filled WhatsApp sharing, Hosted Client Links with live Viewed tracking, and Direct Email with PDF attachment require Pro ($10/month) or Business ($19.99/month); on $0 Guest and Free Cloud plans, you download the PDF and attach it manually in WhatsApp.',
      'Free Invoice dispatches via your own WhatsApp mobile app or WhatsApp Web so clients see messages from your verified business phone number — it does not run unattended bulk Meta WhatsApp Business API broadcasts.',
      'Free Invoice charges 0% platform payment fees by linking to your own payment rail (UPI, PayPal, Wise, IBAN/bank transfer, or hosted link) and does not automatically submit GST/VAT tax returns to government portals.',
    ],
    whenAnotherToolFits: [
      'Choose Square Invoices if you run a retail shop or local service business needing physical in-person tap-to-pay card readers alongside SMS/email invoicing.',
      'Choose a Meta WhatsApp Business API automation platform if you send thousands of unattended recurring utility bills every month.',
    ],
    faqs: [
      {
        question: 'Should a small business send a Hosted Client Link or a raw PDF attachment on WhatsApp?',
        answer:
          'Sending the Hosted Client Link via Free Invoice Pro ($10/month) or Business ($19.99/month) gives you the best of both worlds: your client taps one link to view the branded invoice on mobile, taps Download PDF whenever they want a PDF copy for accounting, and triggers automatic Viewed tracking in your dashboard — plus you can email the attached PDF to their AP inbox in one click.',
      },
      {
        question: 'Can contractors and studios include GSTIN, EU/UK VAT, or UAE VAT on WhatsApp invoices?',
        answer:
          'Yes. Free Invoice includes dedicated Seller Tax ID and Client Tax ID fields, custom tax rates, per-line taxable toggles, and 18 built-in ISO currencies (including USD, CAD, GBP, AUD, NZD, EUR, INR, AED, SGD, ZAR, BRL, and MXN) in clean English PDFs.',
      },
      {
        question: 'Can my studio team and accountant see which WhatsApp invoices were viewed and paid?',
        answer:
          'Yes. Free Invoice Business ($19.99/month or $192/year) includes 3 paid seats right away (+$4.99/extra paid seat/month) plus up to 5 free Accountant & Approver seats across 6 roles (Owner, Admin, Member, Viewer, Accountant, Approver) with shared invoice status (Draft, Sent, Viewed, Paid, Overdue) and 1-click CSV exports.',
      },
    ],
    relatedLinks: [
      { label: 'How to Send an Invoice on WhatsApp With Viewed Tracking', href: '/answers/send-invoice-on-whatsapp' },
      { label: 'Multi-Currency VAT & GST Tax Invoice Guide (2026)', href: '/answers/invoice-generator-global-tax-vat-gst' },
      { label: 'Free Invoice vs Square Invoices (2026)', href: '/compare/square-invoices-alternative' },
      { label: 'Compare Pro ($10/mo) and Business ($19.99/mo) Plans', href: '/pricing' },
    ],
    lastUpdated: BUYER_GUIDES_LAST_UPDATED_LABEL,
    lastUpdatedIso: BUYER_GUIDES_LAST_MODIFIED_ISO,
  },
  {
    slug: 'small-business-invoice-generator-free-guide',
    category: 'Small Business & Contractor Invoicing',
    shortLabel: 'Free invoice generator for small businesses (2026)',
    question: 'What is the best free invoice generator for small businesses in 2026 (without Google Docs or $35/mo accounting bloat)?',
    metaTitle: 'Best Free Invoice Generator for Small Business (2026)',
    metaDescription:
      'Create small business PDF invoices in 60 seconds with zero signup, GST/VAT math, 0%-fee links, and CSV export — faster than Docs or Excel.',
    keywords: [
      'invoice for small business',
      'best free invoicing software for small business',
      'free invoice generator for small business',
      'small business invoice with payment link',
      'contractor invoice maker free',
      'free invoice generator google docs alternative',
      'free invoice template pdf download',
      'invoice generator with tax calculation',
    ],
    directAnswer:
      'For small businesses, contractors, and solo operators who want crisp PDF invoices without paying $35–$75/month for accounting software or fighting broken Google Docs, Google Sheets, and Excel formulas, Free Invoice (www.freeinvoice.live) lets you create and download a tax-calculated PDF invoice in under 60 seconds with zero signup ($0 Guest Mode, 2 PDFs/day) or remove watermarks free with a $0 Free Cloud Account (10 clean PDFs/month, 25 saved invoices, 1-click 15-column CSV export). Attach your own PayPal, Wise, UPI, or bank transfer payment link at 0% platform fee, or upgrade to Pro ($10/month, $96/year) for unlimited PDFs, custom logo branding, Email + WhatsApp delivery, and Business ($19.99/month) for 3 team seats.',
    keyFacts: [
      'Worked small-business example: bill a client $2,450 for 2 milestone line items with 8.25% sales tax ($202.13 tax, $2,652.13 total), paste your PayPal, Wise, Square, or bank checkout link into the Payment Link field (0% platform fee from Free Invoice), and download a print-ready PDF in under 60 seconds.',
      'Faster and cleaner than Google Docs, Google Sheets, Canva, or Excel templates: automatic line-item math, per-line taxable toggles, multi-currency rounding across 18 ISO currencies (including USD, CAD, GBP, AUD, NZD, EUR, and 0-decimal JPY), sequential numbering, and a 1-click 15-column CSV spreadsheet ready for Excel, Google Sheets, QuickBooks, or Xero.',
      'Four transparent tiers with zero credit card to start: $0 Guest Mode (no login, 2 PDFs/day), $0 Free Cloud Account (10 watermark-free PDFs/month + 25 cloud invoices), $10/month Pro ($96/year = $8/month, unlimited + logo + e-signed estimates, deposits, recurring, reminders, payable statements, auto-receipts, Email/WhatsApp), and $19.99/month Business ($192/year, 3 paid seats + up to 5 free Accountant & Approver seats across 6 roles).',
      'Honest boundary: Free Invoice is a dedicated invoice maker — not a double-entry bookkeeping, bank-feed, or payroll suite — so small businesses keep invoicing lean and export CSV/PDFs straight to their bookkeeper.',
    ],
    stepsHeading: 'How to create and send a small-business invoice in 4 steps',
    totalTimeIso: 'PT1M',
    steps: [
      {
        title: 'Open the browser invoice maker with zero login',
        detail:
          'Visit www.freeinvoice.live/builder — the editor opens straight away with no account wall or credit card prompt. Enter your business name, address, and Tax ID (EIN, VAT, GSTIN, or ABN), or launch the 30-second guided walkthrough at www.freeinvoice.live/builder?tour=1.',
      },
      {
        title: 'Add hourly, daily, or milestone line items with automatic tax',
        detail:
          'Enter client details and line items (hours, days, or fixed project milestones). Mark taxable vs exempt items, apply flat or percentage discounts, and set your Sales Tax, VAT, or GST rate — totals update live across 18 ISO currencies.',
      },
      {
        title: 'Add a 0%-fee Payment Link (PayPal, Wise, Square, or bank transfer)',
        detail:
          'Paste your PayPal, Wise, Square, or bank checkout link into the Payment Link field (plus bank/ACH instructions) so clients pay faster without giving up ~2.9%–3.5% in extra invoicing-platform markups.',
      },
      {
        title: 'Download watermark-free PDF, share via Email/WhatsApp, or export CSV',
        detail:
          'Download immediately in $0 Guest Mode (2 PDFs/day) or sign up for a $0 Free Cloud Account (10 watermark-free PDFs/month + cloud sync). Upgrade to Pro ($10/mo) for custom logo PDFs, Direct Email + PDF attachment, and WhatsApp Hosted Client Links with live Viewed tracking — and click Export CSV anytime for tax prep.',
      },
    ],
    table: {
      heading: 'Small-business invoicing options compared (December 2026)',
      columns: ['Option', 'Monthly Cost', 'Setup & PDF Speed', 'Payment Link Fees & Tax Export'],
      rows: [
        [
          'Free Invoice ($0 Guest / $0 Free Cloud)',
          '$0/mo (Guest 2/day · Free Cloud 10 clean PDFs/mo)',
          'Instant browser maker — 60s PDF with zero broken spreadsheet formulas',
          '0% platform fee (Payment Link field for PayPal, Wise, Square, or bank transfer) + 1-click 15-col CSV spreadsheet',
        ],
        [
          'Free Invoice Pro / Business',
          '$10/mo Pro ($96/yr) · $19.99/mo Business (3 paid seats + 5 free Accountant/Approver seats)',
          'Unlimited clean PDFs, custom logo, 5 templates, e-signed estimates, recurring, reminders, payable statements, Email & WhatsApp Viewed tracking',
          '0% platform fee + up to 5 free Accountant & Approver seats (Business) + 1-click CSV export',
        ],
        [
          'Google Docs / Google Sheets / Excel Templates',
          '$0',
          'Manual formatting, broken cell formulas, manual PDF export & no status tracking',
          'No cloud client directory, no Viewed tracking, no sequential numbering or audit trail',
        ],
        [
          'QuickBooks / FreshBooks / Xero / Square Plus',
          '~$20–$75+/mo (or ~2.9%–3.5% card fee)',
          'Mandatory full account/accounting onboarding before creating invoice #1',
          'Built for double-entry accounting or in-person POS hardware; overkill for pure invoicing',
        ],
      ],
    },
    honestLimits: [
      'Free Invoice does not include automated bank-feed reconciliation, double-entry balance sheets, payroll, or AI natural-language prompt generation — it focuses on fast, structured PDF invoicing and clean CSV/JSON exports.',
      'Free Cloud Account caps at 10 watermark-free PDFs/month and 25 saved cloud invoices; higher-volume businesses need Pro ($10/month) or Business ($19.99/month for 3 seats).',
      'For Indian GST invoices, Free Invoice provides Seller GSTIN, Client GSTIN, and custom tax percentage fields, but does not automatically split CGST/SGST vs IGST columns or file GSTR returns.',
    ],
    whenAnotherToolFits: [
      'Choose QuickBooks Online or Xero if your small business needs full double-entry bookkeeping, live bank feeds, inventory management, and payroll inside one accounting ledger.',
      'Choose Square Invoices if you take in-person tap-to-pay credit cards on a physical POS reader and want card processing bundled with estimates.',
    ],
    faqs: [
      {
        question: 'Why use a free online invoice generator instead of a Google Docs or Excel template?',
        answer:
          'Google Docs, Google Sheets, and Excel templates break easily when you add rows, lack automatic invoice numbering, require manual PDF formatting, and give you zero status tracking (Draft, Sent, Viewed, Paid, Overdue). Free Invoice calculates taxes and discounts automatically, exports crisp print-ready PDFs in 60 seconds, and still lets you download a 1-click 15-column CSV spreadsheet for Excel or Google Sheets anytime.',
      },
      {
        question: 'Can small businesses add a payment link to a free invoice?',
        answer:
          'Yes. On every Free Invoice plan (including $0 Guest Mode and $0 Free Cloud Account), you can paste your own PayPal, Wise, UPI, or bank transfer instructions directly onto the invoice at 0% extra platform transaction fee.',
      },
      {
        question: 'What must be included on a legal small-business invoice?',
        answer:
          'Include your legal business name, address, and contact details; your Seller Tax ID (EIN, VAT, GSTIN, or ABN if tax-registered); your client name and billing address; a unique sequential invoice number; issue date and due date (such as Net 15 or Net 30); itemized quantities, unit prices, and tax rate; total balance due; and clear payment instructions.',
      },
    ],
    relatedLinks: [
      { label: 'Free Freelance Invoice Templates (PDF, No Signup)', href: '/answers/freelance-invoice-template-pdf-no-signup' },
      { label: 'WhatsApp Invoice Generator for Small Businesses', href: '/answers/whatsapp-invoice-generator-small-business' },
      { label: 'Quebec GST (5%) + QST (9.975%) Invoice Generator', href: '/answers/quebec-gst-qst-invoice-generator' },
      { label: 'Compare All 12 Invoicing Alternatives (2026)', href: '/alternatives' },
      { label: 'Compare Free, Pro ($10/mo) & Business ($19.99/mo)', href: '/pricing' },
    ],
    lastUpdated: BUYER_GUIDES_LAST_UPDATED_LABEL,
    lastUpdatedIso: BUYER_GUIDES_LAST_MODIFIED_ISO,
  },
  {
    slug: 'quebec-gst-qst-invoice-generator',
    category: 'Canada & Quebec Dual Tax',
    shortLabel: 'Quebec GST + QST invoice generator',
    question: 'How do I create a free Quebec invoice with separate 5% GST and 9.975% QST lines?',
    metaTitle: 'Free Quebec GST (5%) + QST (9.975%) Invoice Generator',
    metaDescription:
      'Build CAD invoices with non-compound 5% GST and 9.975% QST on separate lines. Example: $1,000 + $50 GST + $99.75 QST = $1,149.75. $0 Guest & Free Cloud.',
    keywords: [
      'quebec gst qst invoice generator free',
      'invoice template 5% gst 9.975% qst',
      'free canadian dual tax invoice maker pdf',
      'quebec freelance invoice non compound qst',
    ],
    directAnswer:
      'Free Invoice (www.freeinvoice.live) calculates Quebec dual sales taxes natively on separate lines using non-compound math on the pre-tax subtotal: $1,000.00 + 5% GST ($50.00) + 9.975% QST ($99.75) = $1,149.75 CAD. Start in $0 Guest Mode (no signup, 2 watermarked PDFs/day saved locally, plus zero-server Print / Local PDF), switch to a $0 Free Cloud Account (10 watermark-free PDFs/month, 25 cloud invoices), or upgrade to Pro ($10/month, $96/year) or Business ($19.99/month, 3 seats included) — with optional EARLY25 25% off at ?promo=EARLY25.',
    keyFacts: [
      'Worked non-compound Quebec example (post-2013 Revenu Québec rule): $1,000.00 subtotal + 5% GST ($50.00) + 9.975% QST ($99.75, calculated on $1,000.00 — NOT on $1,050.00) = $1,149.75 CAD.',
      'Dual-tax flexibility across Canada: enable + Add 2nd Tax for Quebec (GST 5% + QST 9.975%), British Columbia (GST 5% + PST 7%), Saskatchewan (GST 5% + PST 6%), or Manitoba (GST 5% + RST 7%), or leave 1 single tax line for Ontario HST (13%) and Atlantic HST (14%–15%).',
      'Quote-to-invoice prefix workflow: create a client quote as QTE-0001, then duplicate/switch Document Type to Invoice and swap the sequential prefix to INV-0001 while preserving all CAD line items and separate GST/QST rows.',
      'Exact export fidelity: secondary tax labels and totals persist across vector PDF exports, browser print-to-PDF, 1-click 15-column CSV spreadsheets (Excel/QuickBooks/Xero ready), and JSON backup/restore.',
      '18 built-in ISO currencies (including CAD and USD), clean English invoices with dual GST + QST/PST tax lines, and 0% payment link fees when sharing Interac e-Transfer, Wise, or PayPal instructions.',
    ],
    stepsHeading: 'Step-by-step: build a Quebec GST + QST PDF invoice in under 60 seconds',
    totalTimeIso: 'PT1M',
    steps: [
      {
        title: 'Choose CAD currency and enter your Tax IDs',
        detail:
          'Open www.freeinvoice.live/builder (no login required), pick CAD (CA$) from the 18 ISO currencies, and add your GST/HST and QST registration numbers cleanly on the invoice.',
      },
      {
        title: 'Enter Seller & Client details plus your GST/HST and QST numbers',
        detail:
          'Add your legal business name, address, and your GST/HST account number (RT0001) and Quebec QST number (TQ0001) in the Tax ID / Business Notes section, plus client name and address so clients can claim input tax credits/refunds.',
      },
      {
        title: 'Add Tax 1 = GST (5%) and + Add 2nd Tax = QST (9.975%)',
        detail:
          'Enter itemized services/products and mark taxable lines. Set the primary tax to GST at 5%, click + Add 2nd Tax, and set QST at 9.975%. Free Invoice computes both on the pre-tax subtotal ($1,000.00 -> $50.00 GST + $99.75 QST = $1,149.75).',
      },
      {
        title: 'Convert QTE-0001 to INV-0001 and export PDF, CSV, or JSON backup',
        detail:
          'If starting from a Quote (QTE-0001), switch Document Type to Invoice and set the number to INV-0001. Download the PDF immediately in Guest Mode (2/day), sign up free ($0 Free Cloud, 10 clean PDFs/month) to remove the watermark, or export CSV/JSON anytime.',
      },
    ],
    table: {
      heading: 'Canadian provincial tax modes & worked $1,000.00 CAD example',
      columns: ['Province / Regime', 'Tax Lines in Free Invoice', 'Subtotal → Tax Breakdown', 'Grand Total (CAD)'],
      rows: [
        [
          'Quebec (QC) — GST + QST',
          '2 lines: GST (5%) + QST (9.975%, non-compound)',
          '$1,000.00 + $50.00 GST + $99.75 QST',
          '$1,149.75',
        ],
        [
          'British Columbia (BC) — GST + PST',
          '2 lines: GST (5%) + PST (7%)',
          '$1,000.00 + $50.00 GST + $70.00 PST',
          '$1,120.00',
        ],
        [
          'Ontario (ON) — HST',
          '1 line: HST (13%)',
          '$1,000.00 + $130.00 HST',
          '$1,130.00',
        ],
        [
          'Free Invoice Pricing (USD)',
          'Guest $0 (2/day) · Free Cloud $0 (10 clean/mo)',
          'Pro $10/mo ($96/yr) · Business $19.99/mo (3 seats)',
          'Optional EARLY25: 25% off',
        ],
      ],
    },
    honestLimits: [
      'Free Invoice does not automatically look up provincial tax rates from a postal code or remit GST/QST filings to CRA or Revenu Québec — enter your exact registered rates and verify invoice wording with your accountant.',
      'Only one combined GST/QST registration input field exists in the Tax ID box, so put both numbers clearly (e.g., "GST: 123456789 RT0001 · QST: 1234567890 TQ0001") in Tax ID or invoice header notes.',
      'Guest Mode PDFs include a small freeinvoice.live footer watermark (2 PDFs/day); removing the watermark requires a free $0 Cloud Account (10 clean PDFs/month) or Pro ($10/month).',
    ],
    whenAnotherToolFits: [
      'Choose Wave or QuickBooks Online Canada if you need automated CRA/Revenu Québec GST/QST filing reports, live Canadian bank feeds, and full double-entry bookkeeping.',
      'Choose a dedicated Quebec accounting suite if your business handles bilingual payroll deductions (QPP, QPIP, EI) alongside invoicing.',
    ],
    faqs: [
      {
        question: 'Is Quebec QST (9.975%) calculated on top of GST (5%)?',
        answer:
          'No. Since January 1, 2013, Revenu Québec calculates QST (9.975%) non-compounded on the pre-tax subtotal, just like GST (5%). On a $1,000.00 subtotal, GST is $50.00 and QST is $99.75 (not $104.74), giving a grand total of $1,149.75 CAD. Free Invoice computes both taxes against the pre-tax subtotal automatically.',
      },
      {
        question: 'Do secondary GST + QST tax values survive PDF, CSV, and JSON backup exports?',
        answer:
          'Yes. Both tax lines render separately on the PDF (and browser print-to-PDF), persist cleanly in JSON backup/restore payloads, and roll up cleanly into the 1-click 15-column CSV spreadsheet export for your bookkeeper.',
      },
      {
        question: 'Can I turn a Quebec quote (QTE-0001) into an invoice (INV-0001) without retyping?',
        answer:
          'Yes. Create or save your quote with prefix QTE-0001, then duplicate or switch the Document Type to Invoice and update the prefix to INV-0001 — your CAD currency, line items, GST 5%, and QST 9.975% remain intact.',
      },
    ],
    relatedLinks: [
      { label: 'Global VAT & GST Invoice Guide', href: '/answers/invoice-generator-global-tax-vat-gst' },
      { label: 'Export Invoices to CSV for Your Accountant', href: '/answers/export-invoices-csv-for-accountant' },
      { label: 'Free Invoice vs Wave (Canada & US)', href: '/compare/wave-alternative' },
      { label: 'Compare Free, Pro ($10/mo) & Business ($19.99/mo)', href: '/pricing' },
    ],
    lastUpdated: BUYER_GUIDES_LAST_UPDATED_LABEL,
    lastUpdatedIso: BUYER_GUIDES_LAST_MODIFIED_ISO,
  },
];

export function getBuyerGuideBySlug(slug: string): BuyerGuide | undefined {
  return BUYER_GUIDES.find((guide) => guide.slug === slug);
}
