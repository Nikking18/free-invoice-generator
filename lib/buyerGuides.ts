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

export const BUYER_GUIDES_LAST_MODIFIED_ISO = '2026-12-18';
export const BUYER_GUIDES_LAST_UPDATED_LABEL = 'December 18, 2026';

export const BUYER_GUIDES: BuyerGuide[] = [
  {
    slug: 'free-invoice-generator-without-watermark',
    category: 'Watermark-Free PDFs',
    shortLabel: 'Free PDF invoice without watermark',
    question: 'How do I create a free PDF invoice without a watermark in 2026?',
    metaTitle: 'How to Create a Free PDF Invoice Without a Watermark (2026) | Free Invoice',
    metaDescription:
      'Create up to 10 watermark-free PDF invoices per month for $0 on a Free Invoice Cloud Account (no credit card), or compare Guest Mode, Zoho Invoice, Wave, and Invoice Simple.',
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
        title: 'Draft your invoice immediately at freeinvoice.live',
        detail:
          'Open www.freeinvoice.live and enter your business details, client address, invoice number, due date, and itemized line items. You can draft first in the browser before signing in so no work is lost.',
      },
      {
        title: 'Create a $0 Free Cloud Account (no credit card)',
        detail:
          'Click Sign Up to create a Free Cloud Account with your email. Existing browser drafts migrate into your workspace automatically, and returning local-draft users receive a 30-day free Pro Trial with no card required.',
      },
      {
        title: 'Choose one of the 3 clean free templates',
        detail:
          'Select Classic, Minimal, or Compact and verify your currency (15 built-in currencies), tax rate, discount, and payment instructions in the live preview.',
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
          'Your existing 25 saved invoices stay readable and exportable as JSON. You can wait for the next monthly reset or upgrade to Pro ($10/month, covered by a 14-day money-back guarantee) for unlimited PDF downloads.',
      },
    ],
    relatedLinks: [
      { label: 'Compare all 4 Free Invoice plans', href: '/pricing' },
      { label: 'Free Invoice vs Invoice Simple (2026)', href: '/compare/invoice-simple-alternative' },
      { label: 'Free Invoice vs Zoho Invoice (2026)', href: '/compare/zoho-invoice-alternative' },
      { label: 'Free Invoice Generator with Logo & Branding Guide', href: '/blog/free-invoice-generator-with-logo-branding-guide' },
    ],
    lastUpdated: BUYER_GUIDES_LAST_UPDATED_LABEL,
    lastUpdatedIso: BUYER_GUIDES_LAST_MODIFIED_ISO,
  },
  {
    slug: 'invoice-generator-no-signup',
    category: 'No-Signup Privacy',
    shortLabel: 'PDF invoice without creating an account',
    question: 'How do I make a PDF invoice online without creating an account?',
    metaTitle: 'How to Make a PDF Invoice Online Without Creating an Account (2026) | Free Invoice',
    metaDescription:
      'Build and download a PDF invoice in under 60 seconds with zero registration using Free Invoice Private Guest Mode ($0, 2 PDFs/day, drafts stay in browser storage).',
    keywords: [
      'invoice generator no signup',
      'make pdf invoice without account',
      'free invoice maker no login required',
      'private browser invoice generator',
    ],
    directAnswer:
      'Open Free Invoice (www.freeinvoice.live) and start typing immediately in Private Guest Mode: it requires zero registration, zero email verification, and zero credit card to build and download up to 2 PDF invoices per day per network. All guest drafts, client details, and reusable items stay saved locally in your browser storage, and you can export a 1-click JSON backup anytime without creating a cloud account.',
    keyFacts: [
      'Zero signup wall: the live invoice editor loads directly on https://www.freeinvoice.live.',
      'Guest Mode limit: 2 PDF downloads per day per network, with a small freeinvoice.live footer watermark.',
      'Local-first privacy: guest drafts are stored in browser localStorage; the server renders the PDF stream and discards it without writing guest invoice records to a database.',
      'Optional upgrade path: sign up for a $0 Free Cloud Account anytime to migrate drafts, remove watermarks (10 PDFs/month), and sync across devices.',
    ],
    stepsHeading: 'Step-by-step: build and download a PDF invoice with zero signup',
    totalTimeIso: 'PT1M',
    steps: [
      {
        title: 'Open the invoice builder directly',
        detail:
          'Go to www.freeinvoice.live. There is no onboarding wizard, trial paywall, or email gate before the editor loads.',
      },
      {
        title: 'Enter sender, client, and line-item details',
        detail:
          'Fill in your business name, client billing details, sequential invoice number, payment terms (Due on Receipt, Net 7, Net 15, Net 30, Net 60, or custom date), currency, and itemized rates. Totals, discounts, and taxes calculate automatically.',
      },
      {
        title: 'Select a template and invoice language',
        detail:
          'Pick Classic, Minimal, or Compact and choose English, Spanish, French, or German labels so the invoice matches your client.',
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
          'No. When you create a $0 Free Cloud Account from the same browser, Free Invoice detects your saved local drafts and migrates them cleanly into your cloud workspace — and gives returning local-draft users a 30-day free Pro Trial with no credit card required.',
      },
      {
        question: 'Can I still back up my Guest Mode invoices offline?',
        answer:
          'Yes. Every tier, including anonymous Guest Mode, supports 1-click JSON export and restore so you always hold an offline copy of your records.',
      },
    ],
    relatedLinks: [
      { label: 'Open Private Guest Mode Invoice Builder', href: '/' },
      { label: 'Best Free Invoice Generator Alternatives (2026)', href: '/alternatives' },
      { label: 'How to Create a Free Invoice Online Without Registration', href: '/blog/how-to-create-free-invoice-online-without-registration' },
      { label: 'Client-Side Privacy & Serverless Invoicing Benefits', href: '/blog/client-side-privacy-serverless-invoicing-benefits' },
    ],
    lastUpdated: BUYER_GUIDES_LAST_UPDATED_LABEL,
    lastUpdatedIso: BUYER_GUIDES_LAST_MODIFIED_ISO,
  },
  {
    slug: 'send-invoice-on-whatsapp',
    category: 'WhatsApp & Client Tracking',
    shortLabel: 'Send invoice on WhatsApp with Viewed tracking',
    question: 'How do I send a professional invoice on WhatsApp and know when the client opens it?',
    metaTitle: 'How to Send a Professional Invoice on WhatsApp With Viewed Tracking (2026) | Free Invoice',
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
      'Automatic Viewed tracking: opening the Hosted Client Link flips status from Sent to Viewed and records lastViewedAt in your dashboard.',
      'Works on desktop WhatsApp Web and mobile WhatsApp (with optional native PDF file sharing on supported mobile browsers) plus 0% payment fees when you include your own Pay Online link.',
    ],
    stepsHeading: 'Step-by-step: send a tracked invoice on WhatsApp',
    totalTimeIso: 'PT2M',
    steps: [
      {
        title: 'Save your invoice in a Pro or Business cloud workspace',
        detail:
          'Create your invoice at www.freeinvoice.live with the client phone number (including country code), line items, and an optional clickable Payment Link (Stripe Payment Link, PayPal.me, Wise, or UPI).',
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
    metaTitle: 'How to Bill Freelance Clients Without Paying $30+/Month for Accounting Software (2026)',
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
      { label: 'Free Invoice vs FreshBooks (2026)', href: '/compare/freshbooks-alternative' },
      { label: 'Free Invoice vs Wave (2026)', href: '/compare/wave-alternative' },
      { label: 'Compare all 6 invoicing alternatives', href: '/alternatives' },
      { label: 'Best Invoice Software for Small Businesses', href: '/blog/best-invoice-software-small-business-comparison' },
    ],
    lastUpdated: BUYER_GUIDES_LAST_UPDATED_LABEL,
    lastUpdatedIso: BUYER_GUIDES_LAST_MODIFIED_ISO,
  },
  {
    slug: 'give-accountant-read-only-invoice-access',
    category: 'Teams & Accountant RBAC',
    shortLabel: 'Read-only accountant access to team invoices',
    question: 'How do I give my accountant or bookkeeper read-only access to team invoices?',
    metaTitle: 'How to Give Your Accountant Read-Only Access to Team Invoices (2026) | Free Invoice',
    metaDescription:
      'Invite your bookkeeper or CPA with a dedicated read-only Viewer role on Free Invoice Business ($19.99/mo for 3 seats, +$4.99/extra seat) — no shared passwords.',
    keywords: [
      'give accountant read only invoice access',
      'read only viewer role invoice software',
      'team invoicing software for small agencies',
      'bookkeeper access without edit permissions',
    ],
    directAnswer:
      'On the Free Invoice Business plan ($19.99/month or $192/year, including 3 seats right away, plus $4.99/extra seat/month or $48/year), invite your accountant or bookkeeper by email with the built-in read-only Viewer role at www.freeinvoice.live. Viewers can inspect all workspace invoices, download PDFs, and export JSON backups for bookkeeping, while server-enforced permissions block them from creating, editing, deleting, or sending invoices or touching billing settings.',
    keyFacts: [
      'Business Plan: $19.99/month ($192/year = $16/month) with 3 team seats included from day one.',
      'Additional seats: $4.99/seat/month ($48/seat/year = $4/seat/month), prorated automatically via Stripe.',
      '4 role levels enforced on both API and UI: Owner, Admin, Member, and read-only Viewer (Accountant).',
      'Email invitations expire in 7 days and require each user to sign in with their own account — zero shared logins.',
    ],
    stepsHeading: 'Step-by-step: grant read-only Viewer access to your accountant',
    totalTimeIso: 'PT2M',
    steps: [
      {
        title: 'Switch your workspace to the Business plan',
        detail:
          'Upgrade to Business ($19.99/month or $192/year) in Billing settings. Your base subscription immediately includes 3 seats (for example: Founder as Owner, Project Manager as Member, and Accountant as Viewer) with a 14-day money-back guarantee on first-time subscriptions.',
      },
      {
        title: 'Open Team & Seats settings',
        detail:
          'Navigate to Team & Seats (/settings/team) inside your shared organization workspace and click Invite Member.',
      },
      {
        title: 'Enter your accountant email and select the Viewer role',
        detail:
          'Choose Viewer (Read-only) from the role selector and send the invitation. Your accountant receives an email invite link valid for 7 days.',
      },
      {
        title: 'Let your accountant download PDFs and JSON backups safely',
        detail:
          'Once accepted, your accountant switches into your organization workspace in read-only mode. They can review every invoice, client, and payment status and download PDFs or JSON exports without any risk of altering live invoices or team billing.',
      },
    ],
    table: {
      heading: 'Free Invoice Business roles & 3-seat team pricing compared (December 2026)',
      columns: ['Role / Comparison', 'View & Export PDFs/JSON', 'Create, Edit & Send Invoices', 'Manage Team & Billing'],
      rows: [
        [
          'Owner (Free Invoice Business)',
          'Yes',
          'Yes',
          'Yes — full workspace, roles & Stripe billing',
        ],
        [
          'Admin (Free Invoice Business)',
          'Yes',
          'Yes',
          'Yes — manages team invites and workspace settings',
        ],
        [
          'Member (Free Invoice Business)',
          'Yes',
          'Yes — daily billing operations',
          'No — cannot change plan or team roles',
        ],
        [
          'Viewer / Accountant (Free Invoice Business)',
          'Yes — read-only inspection & PDF/JSON export',
          'No — blocked server-side and hidden in UI',
          'No — blocked server-side and hidden in UI',
        ],
        [
          '3-Seat Cost: Free Invoice Business vs FreshBooks',
          '$19.99/mo ($192/yr) incl. 3 seats',
          '+$4.99/extra seat/mo ($4/mo yearly)',
          'FreshBooks costs ~$45–$65+/mo for 3 seats (+$11/extra user)',
        ],
      ],
    },
    honestLimits: [
      'Multi-user seats and the read-only Viewer role are available only on the Business plan ($19.99/month for 3 seats), not on Free or solo Pro ($10/month).',
      'Every Viewer seat counts toward your 3 included seats (or $4.99/seat/month above 3 seats).',
      'Viewers can export PDFs and JSON backups, but Free Invoice does not provide a direct two-way QuickBooks or Xero general-ledger sync.',
    ],
    whenAnotherToolFits: [
      'If you are a solo freelancer who only sends records once a year, stay on Free ($0) or Pro ($10/month) and email your accountant a 1-click JSON export plus PDF folder instead of paying for team seats.',
      'Choose QuickBooks Online, Xero, or Wave if your accountant needs a dedicated CPA portal to post journal entries, reconcile bank transactions, and file tax forms directly inside the ledger.',
    ],
    faqs: [
      {
        question: 'Can a Viewer accidentally edit, delete, or email an invoice to a client?',
        answer:
          'No. Free Invoice enforces role permissions on the server API as well as the interface. Viewers cannot create, edit, delete, or send invoices, modify clients or items, or access billing controls.',
      },
      {
        question: 'How much does a 5-person agency plus 1 accountant cost on Free Invoice Business?',
        answer:
          'Business ($19.99/month) includes the first 3 seats, and 3 additional seats cost $4.99/seat/month ($14.97/month) — totaling $34.96/month for 6 users (or $28/month billed yearly at $192 + $144 = $336/year).',
      },
      {
        question: 'Can I revoke my accountant access after tax season?',
        answer:
          'Yes. Owners and Admins can remove a seat anytime from Team & Seats settings, and Stripe automatically prorates extra seat charges on your billing cycle.',
      },
    ],
    relatedLinks: [
      { label: 'Calculate team seat pricing on /pricing', href: '/pricing' },
      { label: 'Free Invoice vs FreshBooks for Agencies', href: '/compare/freshbooks-alternative' },
      { label: 'Best Practices for Storing Tax Invoices (5-Year Rule)', href: '/blog/best-practices-storing-tax-invoices-5-year-rule' },
      { label: 'Data Ownership: SaaS vs Local Storage Records', href: '/blog/data-ownership-saas-vs-local-storage-financial-records' },
    ],
    lastUpdated: BUYER_GUIDES_LAST_UPDATED_LABEL,
    lastUpdatedIso: BUYER_GUIDES_LAST_MODIFIED_ISO,
  },
  {
    slug: 'multi-currency-invoice-zero-payment-fees',
    category: 'Global Billing & 0% Fees',
    shortLabel: 'Multi-currency invoice with 0% extra fees',
    question: 'How do I send a multi-currency invoice with my own Stripe or bank link and 0% extra fees?',
    metaTitle: 'How to Send a Multi-Currency Invoice With Your Own Payment Link & 0% Extra Fees (2026)',
    metaDescription:
      'Issue invoices in 15 currencies and 4 languages on Free Invoice with your own Stripe Payment Link, PayPal, Wise, or IBAN details and 0% platform transaction fees.',
    keywords: [
      'multi currency invoice generator free',
      'invoice with stripe payment link zero fees',
      'international freelance invoice IBAN SWIFT',
      '0 percent transaction fee invoice software',
    ],
    directAnswer:
      'Use Free Invoice (www.freeinvoice.live) to issue invoices in 15 built-in currencies (including USD, EUR, GBP, CAD, AUD, INR, JPY, CHF, SGD, and AED) and 4 invoice languages (EN, ES, FR, DE) while charging 0% platform transaction fees. Paste your own Stripe Payment Link, PayPal.me URL, Wise link, or IBAN/SWIFT wire instructions into the invoice Payment Link and Payment Instructions fields — your client pays your processor directly and Free Invoice takes zero cut.',
    keyFacts: [
      '0% platform transaction fees across Guest ($0), Free ($0), Pro ($10/month), and Business ($19.99/month).',
      '15 built-in currencies: USD, EUR, GBP, CAD, AUD, JPY, INR, CNY, CHF, SGD, BRL, MXN, ZAR, NZD, and AED.',
      '4 invoice PDF languages: English (EN), Spanish (ES), French (FR), and German (DE), plus custom VAT/GST/Sales Tax rates and Tax ID fields.',
      'Dedicated Payment Link field renders a clickable Pay Online link on both exported PDFs and Pro/Business Hosted Client Links, alongside free-text IBAN/SWIFT/ACH instructions.',
    ],
    stepsHeading: 'Step-by-step: send a multi-currency invoice with 0% platform fees',
    totalTimeIso: 'PT2M',
    steps: [
      {
        title: 'Choose the settlement currency and invoice language',
        detail:
          'In Free Invoice (www.freeinvoice.live), select your client billing currency from the 15 supported ISO currencies (e.g., EUR €, GBP £, USD $, INR ₹, CAD CA$, AUD A$) and set the PDF language to English, Spanish, French, or German.',
      },
      {
        title: 'Add Tax ID / VAT details and itemized amounts',
        detail:
          'Enter your business Tax ID / VAT number and the client Tax ID if required for B2B cross-border or VAT Reverse Charge compliance, then itemize deliverables with the appropriate tax rate (or 0% for exempt exports).',
      },
      {
        title: 'Paste your own Payment Link and bank transfer details',
        detail:
          'Paste your Stripe Payment Link, PayPal.me URL, Wise payment URL, or UPI link into the Payment Link field (save a default in Business Profile for reuse), and add local bank details (IBAN, SWIFT/BIC, ACH routing, or Sort Code) in Payment Instructions.',
      },
      {
        title: 'Deliver via PDF, Email, or WhatsApp and keep 100% of settlement',
        detail:
          'Download the PDF on Guest ($0) or Free ($0, 10 watermark-free PDFs/month), or send directly via Email or WhatsApp with a Hosted Client Link on Pro ($10/month). Clients click Pay Online or initiate a bank transfer directly to your account with zero extra markup from Free Invoice.',
      },
    ],
    table: {
      heading: 'Invoicing platform fees & multi-currency support compared (December 2026)',
      columns: ['Platform', 'Platform Invoice Fee', 'Bring Your Own Stripe / Wise / IBAN?', 'Currencies & Global Reach'],
      rows: [
        [
          'Free Invoice (freeinvoice.live)',
          '0% platform fee (all tiers)',
          'Yes — clickable Payment Link + free-text bank/IBAN/SWIFT details',
          '15 currencies, 4 invoice languages (EN/ES/FR/DE), available worldwide',
        ],
        [
          'Wave Payments',
          '2.9% + $0.60 cards; 1% ACH (via Wave)',
          'Manual text notes only (no dedicated external Pay Now button)',
          'Built primarily for US and Canadian businesses',
        ],
        [
          'Stripe Invoicing (native)',
          '0.4%–0.5% per paid invoice ON TOP of Stripe card fees',
          'Locked to Stripe payment rails',
          '135+ currencies; adds $4–$5 per $1,000 invoice above standard processing',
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
      'Because Free Invoice uses your own external payment link or bank wire instructions instead of acting as a merchant of record, you mark invoices as Paid manually once funds settle in Stripe, PayPal, Wise, or your bank.',
      'Your underlying payment processor (such as Stripe, PayPal, or Wise) still charges its own standard card or FX transfer fee — Free Invoice simply adds 0% on top.',
      'Free Invoice currently ships with 15 built-in currency options and 4 invoice UI/PDF languages (EN, ES, FR, DE); niche local currencies outside those 15 are not yet listed.',
    ],
    whenAnotherToolFits: [
      'Choose Stripe Invoicing or Paddle if you want automatic card reconciliation, automatic webhook marking as Paid, or automated global VAT/sales tax remittance as Merchant of Record.',
      'Choose Wise Business invoicing if you specifically want live FX conversion quotes embedded directly inside your Wise multi-currency bank account.',
    ],
    faqs: [
      {
        question: 'Does Free Invoice really charge 0% on a $10,000 international invoice?',
        answer:
          'Yes. Free Invoice charges a flat subscription ($0 Free, $10/month Pro, or $19.99/month Business) and never takes a percentage cut of your invoice totals. If a client pays via SEPA, ACH, SWIFT, or Wise wire using your bank instructions, you avoid percentage card fees completely.',
      },
      {
        question: 'Can I save my default Stripe Payment Link or IBAN so I do not retype it?',
        answer:
          'Yes. Set a Default Payment Link and Default Payment Instructions inside your Business Profile once, and every new invoice inherits them automatically while still letting you override them per client or currency.',
      },
      {
        question: 'Does Free Invoice handle VAT Reverse Charge notes for EU or UK B2B clients?',
        answer:
          'Yes. You can add both your Tax/VAT ID and your client Tax/VAT ID, set the tax rate to 0% for exempt B2B exports, and include your Reverse Charge note in the Notes or Terms box — plus switch invoice labels to English, Spanish, French, or German.',
      },
    ],
    relatedLinks: [
      { label: 'International Invoicing Guide: VAT & Currency Conversion', href: '/blog/international-invoicing-guide-vat-currency-conversion' },
      { label: 'Compare all 4 Free Invoice plans', href: '/pricing' },
      { label: 'Free Invoice vs Wave Invoicing (2026)', href: '/compare/wave-alternative' },
      { label: 'Open Multi-Currency Invoice Builder', href: '/' },
    ],
    lastUpdated: BUYER_GUIDES_LAST_UPDATED_LABEL,
    lastUpdatedIso: BUYER_GUIDES_LAST_MODIFIED_ISO,
  },
];

export function getBuyerGuideBySlug(slug: string): BuyerGuide | undefined {
  return BUYER_GUIDES.find((guide) => guide.slug === slug);
}
