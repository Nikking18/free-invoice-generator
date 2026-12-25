export interface CompetitorSummary {
  id: string;
  name: string;
  slug?: string;
  startingPrice: string;
  noSignupMode: string;
  watermarkPolicy: string;
  teamPricing: string;
  deliveryChannels: string;
  bestFor: string;
  keyLimit: string;
}

export interface ComparisonRow {
  criterion: string;
  freeInvoice: string;
  competitor: string;
}

export interface ComparisonFaq {
  question: string;
  answer: string;
}

export interface ComparisonSource {
  label: string;
  url: string;
  accessedDate: string;
  note?: string;
}

export interface ComparisonGuide {
  slug: string;
  competitorName: string;
  title: string;
  metaTitle: string;
  metaDescription: string;
  directAnswer: string;
  lastUpdated: string;
  lastUpdatedIso: string;
  priceCheckedDate: string;
  competitorPricingSummary: string;
  nonAffiliationNote?: string;
  sources?: ComparisonSource[];
  rows: ComparisonRow[];
  chooseFreeInvoiceWhen: string[];
  chooseCompetitorWhen: string[];
  honestLimitsOfFreeInvoice: string[];
  faqs: ComparisonFaq[];
}

export const PRICES_VERIFIED_DATE = 'December 2026';
export const COMPARISONS_LAST_MODIFIED_ISO = '2026-12-23';

export const MARKET_ALTERNATIVES_TABLE: CompetitorSummary[] = [
  {
    id: 'free-invoice',
    name: 'Free Invoice (freeinvoice.live)',
    startingPrice: '$0 Guest & Free Account · $10/mo Pro ($8/mo yearly) · $19.99/mo Business (3 seats)',
    noSignupMode: 'Yes — Private Guest Mode (browser storage, 2 PDFs/day)',
    watermarkPolicy: 'Small footer watermark in Guest Mode; 0 watermarks on Free Account (10 PDFs/mo) & paid plans',
    teamPricing: '$19.99/mo ($192/yr) incl. 3 paid seats (+$4.99/extra paid seat/mo; $4/seat yearly) + up to 5 free Accountant & Approver seats across 6 roles',
    deliveryChannels: 'Server PDF, Hosted Client Link (Viewed tracking), Direct Email, WhatsApp, e-signed estimates, payable client statements & auto-receipts (Pro/Business)',
    bestFor: 'Freelancers, consultants, and small agencies wanting instant no-signup PDFs plus lean cloud billing & WhatsApp/email sending',
    keyLimit: 'Focused on invoicing and payment links — does not include double-entry bank feeds or payroll',
  },
  {
    id: 'wave',
    name: 'Wave',
    slug: 'wave-alternative',
    startingPrice: '$0 Starter · $19/mo Pro ($190/yr)',
    noSignupMode: 'No — account creation required',
    watermarkPolicy: 'No watermark on Starter invoices',
    teamPricing: 'Collaborator roles require paid Pro tier ($19/mo) or accounting setup',
    deliveryChannels: 'Email & online payment portal (card fees 2.9% + $0.60); no native WhatsApp invoice dispatch',
    bestFor: 'US/Canada solo owners needing free double-entry bookkeeping alongside invoicing',
    keyLimit: 'Auto bank imports, receipt capture, and automated reminders moved behind the $19/mo Pro plan',
  },
  {
    id: 'invoice-simple',
    name: 'Invoice Simple',
    slug: 'invoice-simple-alternative',
    startingPrice: '$6.99/mo Essentials (3/mo) · $14.99/mo Plus (10/mo) · $21.99/mo Premium (unlimited)',
    noSignupMode: 'Limited — account required to save & send regularly',
    watermarkPolicy: 'Clean PDFs on paid subscriptions; free trial/limited exports',
    teamPricing: 'Single-owner focused; no $4.99/seat multi-role agency workspace',
    deliveryChannels: 'Email, SMS/link sharing, mobile app; no web-first private browser guest mode',
    bestFor: 'Mobile-first field contractors who prioritize estimates and on-site mobile signatures',
    keyLimit: 'Strict monthly invoice caps (3/mo on Essentials, 10/mo on Plus) until paying ~$21.99/mo',
  },
  {
    id: 'zoho-invoice',
    name: 'Zoho Invoice',
    slug: 'zoho-invoice-alternative',
    startingPrice: '$0 Free (capped at ~500 invoices/yr; upsells to Zoho Books / Zoho Billing)',
    noSignupMode: 'No — Zoho account & org onboarding required',
    watermarkPolicy: 'Carries "Powered by Zoho Invoice" branding on free tier',
    teamPricing: 'Up to 2–3 users on free tier; expanding requires Zoho Books subscription',
    deliveryChannels: 'Email & customer portal; integrates deeply with Zoho ecosystem',
    bestFor: 'Teams already using Zoho CRM / Zoho Books who want free structured invoicing inside Zoho',
    keyLimit: 'Requires full Zoho account setup, carries Zoho branding, and inactive accounts risk 180-day purge',
  },
  {
    id: 'freshbooks',
    name: 'FreshBooks',
    slug: 'freshbooks-alternative',
    startingPrice: '$23/mo Lite (5 clients) · $43/mo Plus (50 clients) · $70/mo Premium (standard list)',
    noSignupMode: 'No — credit card / trial onboarding required',
    watermarkPolicy: 'No watermarks on paid plans',
    teamPricing: '+$11/mo per additional team member across Lite, Plus, and Premium',
    deliveryChannels: 'Email, client portal, built-in card/ACH checkout, time tracking',
    bestFor: 'Service firms needing built-in time tracking, project budgets, and double-entry accounting reports',
    keyLimit: 'Lite ($23/mo) caps billable clients at 5; adding 3 teammates costs $33/mo extra on top of base plan',
  },
  {
    id: 'paypal-invoicing',
    name: 'PayPal Invoicing',
    slug: 'paypal-invoicing-alternative',
    startingPrice: '$0/mo software · ~2.99%–3.49% + fixed merchant fee (+ ~3%–4% FX spread on international)',
    noSignupMode: 'No — verified PayPal Business account required',
    watermarkPolicy: 'PayPal-branded layout and checkout framing',
    teamPricing: 'PayPal Business user permissions; no dedicated $4.99/seat agency billing workspace',
    deliveryChannels: 'Email & PayPal payment link (PayPal/Venmo/card checkout); no native WhatsApp dispatch',
    bestFor: 'Sellers whose clients specifically want 1-click PayPal wallet, Venmo, or Pay Later checkout',
    keyLimit: 'Percentage merchant fees (~$150–$175+ on a $5,000 invoice) and rigid template design',
  },
  {
    id: 'quickbooks-online',
    name: 'QuickBooks Online',
    slug: 'quickbooks-invoicing-alternative',
    startingPrice: '~$35–$38/mo Simple Start (1 user) · ~$65–$75/mo Essentials (3 users) · ~$99–$115/mo Plus',
    noSignupMode: 'No — paid plan or short intro promo onboarding required',
    watermarkPolicy: 'No watermarks on paid plans',
    teamPricing: '3 users requires Essentials (~$65–$75/mo); 5 users requires Plus (~$99–$115/mo)',
    deliveryChannels: 'Email & QuickBooks Payments portal; no native WhatsApp invoice dispatch',
    bestFor: 'Businesses needing full double-entry bookkeeping, bank feeds, inventory, and payroll',
    keyLimit: 'Expensive ($420–$900+/year) and complex chart-of-accounts UI if you only need invoicing',
  },
  {
    id: 'square-invoices',
    name: 'Square Invoices',
    slug: 'square-invoices-alternative',
    startingPrice: '$0/mo Free (~2.9%–3.5% + fixed card fee) · ~$20/mo Square Invoices Plus',
    noSignupMode: 'No — Square merchant account & business verification required',
    watermarkPolicy: 'Square-framed invoice & checkout layout on Free; custom fields/branding on Plus (~$20/mo)',
    teamPricing: 'Square Team permissions / Plus tier (~$20/mo) + per-location add-ons',
    deliveryChannels: 'Email, SMS link & Square POS checkout; no native WhatsApp dispatch',
    bestFor: 'Retailers, salons, and local service pros already using Square POS hardware and in-person card readers',
    keyLimit: '~2.9%–3.5% + fixed card processing fees on paid invoices and ~$20/mo Plus tier for advanced layouts & workflows',
  },
  {
    id: 'xero',
    name: 'Xero',
    slug: 'xero-invoicing-alternative',
    startingPrice: '~$20–$25/mo Early/Starter (capped at 20 invoices/mo) · ~$47/mo Growing · ~$80/mo Established',
    noSignupMode: 'No — paid plan or short trial onboarding required',
    watermarkPolicy: 'No watermarks on paid plans',
    teamPricing: 'Unlimited users bundled inside accounting tiers starting at ~$20–$25/mo (20-invoice cap) or ~$47/mo',
    deliveryChannels: 'Email & Xero online invoice portal; no native WhatsApp invoice dispatch',
    bestFor: 'Businesses and bookkeepers needing full bank-feed double-entry accounting, bills, and payroll',
    keyLimit: 'Early/Starter tier (~$20–$25/mo) hard-caps invoices at 20/month; unlimited invoicing jumps to ~$47/mo Growing',
  },
  {
    id: 'bill',
    name: 'BILL',
    slug: 'bill-com-alternative',
    startingPrice: '$49/user/mo Essentials · $65/user/mo Team · $89/user/mo Corporate · Custom Enterprise (no free AP/AR tier)',
    noSignupMode: 'No — paid subscription or trial onboarding required',
    watermarkPolicy: 'Paid AP/AR platform (no watermarked free invoicing tier)',
    teamPricing: 'Per-user AP/AR billing ($49–$89/user/mo; discounts for approver-only users on Corporate)',
    deliveryChannels: 'AP/AR workflows, ACH/check/wire/virtual card payouts & receiver portal (payor & receiver fees apply)',
    bestFor: 'Finance teams needing AP/AR automation, W-9 collection, multi-step bill approvals, POs/2-way match, and 2-way ERP/QBO/Xero sync',
    keyLimit: 'Per-user cost starts at $49/user/mo with no free AP/AR tier, plus ACH ($0.59), check ($1.99), card (2.9%), and wire ($19.99 USD) fees',
  },
  {
    id: 'invoice2go',
    name: 'Invoice2go (from BILL)',
    slug: 'invoice2go-alternative',
    startingPrice: '$79.99/yr ($7.99/mo) Starter · $119.99/yr ($11.99/mo) Professional · $449.99/yr ($44.99/mo) Premium',
    noSignupMode: 'No — 30-day free trial requires a credit card up front',
    watermarkPolicy: 'Paid subscription plans (expired accounts drop to read-only list view)',
    teamPricing: 'Subscription tiers focused on solo/small service businesses; no free Accountant & Approver workspace roles',
    deliveryChannels: 'Email/link invoicing with card (2.9%–3.5%) and free ACH payments; QBO/Xero on Professional+',
    bestFor: 'Small businesses wanting built-in card/ACH checkout, recurring invoices (Premium), and QBO/Xero integration on mobile/web',
    keyLimit: 'No permanent free plan, strict invoice caps on Starter (30/yr or 2/mo) and Professional (100/yr or 5/mo), and expired accounts block viewing/editing individual documents until renewed',
  },
  {
    id: 'invoice-generator-com',
    name: 'Invoice-Generator.com',
    startingPrice: '$0 basic browser PDF utility',
    noSignupMode: 'Yes — instant browser form',
    watermarkPolicy: 'No watermark on basic one-off PDFs',
    teamPricing: 'No multi-user team roles or accountant Viewer access in basic free mode',
    deliveryChannels: 'Local PDF download only in free mode (no direct email/WhatsApp or Viewed tracking)',
    bestFor: 'Sending a single basic one-off invoice once a year without needing client library or cloud sync',
    keyLimit: 'Lacks reusable client/item cloud workspaces, Hosted Client Links, WhatsApp delivery, and team RBAC',
  },
];

export const COMPARISON_GUIDES: ComparisonGuide[] = [
  {
    slug: 'wave-alternative',
    competitorName: 'Wave',
    title: 'Free Invoice vs Wave Invoicing (2026): Honest Price, Privacy & Feature Comparison',
    metaTitle: 'Free Invoice vs Wave (2026) — Lean 0%-Fee Alternative',
    metaDescription:
      'Compare Free Invoice (freeinvoice.live) and Wave in 2026: $0 no-signup Guest Mode, $10/mo Pro vs $19/mo Wave Pro, WhatsApp delivery, and 3-seat Business teams.',
    directAnswer:
      'Free Invoice (www.freeinvoice.live) is the faster alternative to Wave when you want instant no-signup PDF invoicing, direct WhatsApp and email delivery, and $10/mo unlimited cloud billing without full accounting software. Choose Wave instead if you are a US or Canadian business that needs free double-entry bookkeeping and integrated payroll.',
    lastUpdated: 'December 18, 2026',
    lastUpdatedIso: '2026-12-18',
    priceCheckedDate: PRICES_VERIFIED_DATE,
    competitorPricingSummary:
      'Wave offers a $0 Starter plan (unlimited invoicing + manual bookkeeping) and a $19/mo ($190/yr) Pro plan for automated bank feeds, receipt capture, and reminders. Prices current as of December 2026.',
    rows: [
      {
        criterion: 'No-Signup Instant Mode',
        freeInvoice: 'Yes — Private Guest Mode (2 PDFs/day, drafts stay in browser)',
        competitor: 'No — mandatory account signup and business onboarding',
      },
      {
        criterion: 'Free Cloud Plan',
        freeInvoice: '$0 — 10 watermark-free PDFs/mo, 25 cloud invoices, 5 clients, 10 items',
        competitor: '$0 Starter — unlimited invoices & basic manual bookkeeping',
      },
      {
        criterion: 'Solo Paid Plan Price',
        freeInvoice: '$10/mo ($96/yr = $8/mo) — Unlimited PDFs, custom logos, 5 templates, e-signed estimates, deposits, recurring schedules, automated reminders, payable client statements, auto-receipts, credit notes, attachments, Email & WhatsApp',
        competitor: '$19/mo ($190/yr) — Auto bank feeds, receipt scanning, reminders',
      },
      {
        criterion: 'Team Seats & Roles',
        freeInvoice: '$19.99/mo ($192/yr) incl. 3 paid seats (+$4.99/extra paid seat/mo) + up to 5 free Accountant & Approver seats across 6 roles (Owner, Admin, Member, Viewer, Accountant, Approver)',
        competitor: 'Collaborators available inside Pro / accounting workspace (no lightweight $4.99/seat tier)',
      },
      {
        criterion: 'Direct WhatsApp + Hosted Client Link',
        freeInvoice: 'Yes — pre-filled WhatsApp message + hosted link with live Viewed status (Pro/Business)',
        competitor: 'No native WhatsApp invoice dispatch (email & web link only)',
      },
      {
        criterion: 'Global Multi-Currency Billing',
        freeInvoice: '18 ISO currencies in clean English PDFs; worldwide availability',
        competitor: 'Primarily built for US & Canadian businesses (new signups restricted in several regions)',
      },
      {
        criterion: 'Double-Entry Bookkeeping & Payroll',
        freeInvoice: 'No — pure invoicing & JSON/PDF export for your accountant',
        competitor: 'Yes — built-in accounting ledger and paid US payroll add-on',
      },
    ],
    chooseFreeInvoiceWhen: [
      'You want to build and download a PDF invoice in under 60 seconds without creating an account.',
      'You operate across the US, Canada, UK, Australia, New Zealand, or Ireland and bill international clients in multiple currencies.',
      'Your clients respond faster on WhatsApp than email and you want instant Viewed-status tracking.',
      'You want a clean $10/mo Pro plan or $19.99/mo 3-seat Business workspace (plus up to 5 free Accountant & Approver seats across 6 roles) instead of paying $19/mo for bookkeeping modules you do not use.',
    ],
    chooseCompetitorWhen: [
      'You are based in the US or Canada and want free double-entry bookkeeping, profit-and-loss statements, and bank reconciliation in the same login.',
      'You want built-in credit card / ACH checkout hosted directly by Wave (2.9% + $0.60 per card transaction) rather than pasting your PayPal, Wise, Square, or bank checkout link into the Payment Link field.',
      'You need integrated US W-2 / 1099 payroll.',
    ],
    honestLimitsOfFreeInvoice: [
      'Free Invoice does not connect to bank feeds or generate balance sheets / P&L tax filings.',
      'In Guest Mode without an account, PDFs are capped at 2 per day with a small freeinvoice.live footer watermark (creating a $0 Free Account removes the watermark for 10 PDFs/month).',
      'Custom logo exports on PDFs require Pro ($10/mo) or Business ($19.99/mo); Free users can preview logos live before upgrading.',
    ],
    faqs: [
      {
        question: 'Is Free Invoice really free to use compared to Wave?',
        answer:
          'Yes. Private Guest Mode is $0 with zero signup (2 watermarked PDFs/day) and Free Cloud Accounts are $0 with no credit card (10 watermark-free PDFs/month, 25 saved invoices, 5 clients, 10 reusable items). If you need unlimited monthly invoices plus automated bookkeeping, Wave Starter is also $0 for US/Canada users.',
      },
      {
        question: 'Does Free Invoice charge transaction fees on my invoices?',
        answer:
          'No. Free Invoice charges 0% fees on client payments. Paste your PayPal, Wise, Square, or bank checkout URL into the Payment Link field directly on the invoice and keep 100% of what your payment provider or bank settles.',
      },
      {
        question: 'Can I move my data out of Free Invoice if I ever switch?',
        answer:
          'Yes. Every plan (Guest, Free, Pro, and Business) includes one-click JSON backup export and PDF downloads, and we never lock or delete your invoices if you cancel a paid subscription.',
      },
    ],
  },
  {
    slug: 'invoice-simple-alternative',
    competitorName: 'Invoice Simple',
    title: 'Free Invoice vs Invoice Simple (2026): Pricing, Invoice Limits & Watermarks Compared',
    metaTitle: 'Free Invoice vs Invoice Simple (2026) — Save 54% Yearly',
    metaDescription:
      'Compare Free Invoice and Invoice Simple in 2026: $10/mo unlimited Pro vs $21.99/mo Invoice Simple Premium, $0 10-PDF Free Account vs 3-invoice Essentials cap.',
    directAnswer:
      'Free Invoice (www.freeinvoice.live) gives freelancers 10 watermark-free PDFs per month for $0 and unlimited invoices for $10/mo ($8/mo billed yearly) — less than half the ~$21.99/mo Invoice Simple charges for unlimited invoicing. Choose Invoice Simple instead if you rely heavily on native iOS/Android mobile estimate signatures in the field.',
    lastUpdated: 'December 17, 2026',
    lastUpdatedIso: '2026-12-17',
    priceCheckedDate: PRICES_VERIFIED_DATE,
    competitorPricingSummary:
      'Invoice Simple prices by monthly invoice cap: Essentials ~$6.99/mo (3 invoices/mo), Plus ~$14.99/mo (10 invoices/mo), and Premium ~$21.99/mo for unlimited invoices. Prices current as of December 2026.',
    rows: [
      {
        criterion: 'Free Tier Without Credit Card',
        freeInvoice: '$0 Guest Mode (2 PDFs/day) + $0 Free Account (10 watermark-free PDFs/mo)',
        competitor: 'Limited free trial; ongoing sending requires Essentials ($6.99/mo) or higher',
      },
      {
        criterion: 'Cost for 10 Invoices / Month',
        freeInvoice: '$0 / month on Free Cloud Account (watermark-free)',
        competitor: '~$14.99 / month (Plus plan)',
      },
      {
        criterion: 'Cost for Unlimited Invoices',
        freeInvoice: '$10 / month ($96/yr = $8/mo on Pro — includes e-signed estimates, deposits, recurring schedules, automated reminders, payable client statements, auto-receipts, credit notes & attachments)',
        competitor: '~$21.99 / month (Premium plan)',
      },
      {
        criterion: 'Multi-User Agency Plan',
        freeInvoice: '$19.99/mo ($192/yr) incl. 3 paid seats + up to 5 free Accountant & Approver seats across 6 roles (Owner, Admin, Member, Viewer, Accountant, Approver)',
        competitor: 'Primarily single-user contractor workflow',
      },
      {
        criterion: 'Direct Email & WhatsApp Sending',
        freeInvoice: 'Yes — Email invoices with the PDF attached from your verified Reply-To address + WhatsApp share + Hosted Client Link with Viewed tracking',
        competitor: 'Email & share link via mobile/web app',
      },
      {
        criterion: 'Mobile App, Online Estimates & Client E-Signatures',
        freeInvoice: 'Responsive mobile web app with online estimates, typed/drawn client e-signatures, deposits & 1-click convert (Pro/Business); no native App Store offline binary',
        competitor: 'Yes — dedicated iOS & Android apps with offline field editing and client signature capture on estimates',
      },
    ],
    chooseFreeInvoiceWhen: [
      'You send up to 10 invoices per month and want a permanent $0 watermark-free account instead of paying ~$14.99/mo.',
      'You send more than 10 invoices per month and want unlimited PDFs, logos, 5 templates, e-signed estimates, deposits, recurring schedules, automated reminders, payable statements, Email, and WhatsApp for $10/mo ($8/mo yearly) instead of ~$21.99/mo.',
      'You prefer working fast on desktop or mobile web without installing an app or hitting strict 3-invoice/month caps.',
      'You have a small team (2–10+ people) and need shared workspaces with 6 roles (Owner, Admin, Member, Viewer, Accountant, Approver) plus up to 5 free Accountant & Approver seats.',
    ],
    chooseCompetitorWhen: [
      'You are a field contractor (plumber, landscaper, handyman) who wants a native iOS/Android app for offline job-site editing and on-device signature capture without a cell signal.',
      'You want built-in mobile receipt photo scanning for expenses inside the same app.',
    ],
    honestLimitsOfFreeInvoice: [
      'Free Invoice is a responsive web app rather than a native iOS/Android App Store binary.',
      'Free Invoice focuses on invoicing and does not include receipt photo OCR (typed and drawn client e-signatures work online via hosted estimate links on Pro and Business).',
      'Custom logo exports on PDFs require Pro ($10/mo) or Business ($19.99/mo).',
    ],
    faqs: [
      {
        question: 'How much cheaper is Free Invoice than Invoice Simple for unlimited invoicing?',
        answer:
          'Free Invoice Pro is $10/month ($96/year, or $8/month) for unlimited PDFs, custom logos, and direct email/WhatsApp sending — saving roughly $140–$165/year compared to Invoice Simple Premium (~$21.99/month standard list price).',
      },
      {
        question: 'Can I send 10 invoices per month without paying?',
        answer:
          'Yes. Creating a free account on Free Invoice (no credit card required) includes 10 watermark-free PDF downloads per month and cloud sync for up to 25 invoices, 5 clients, and 10 reusable items.',
      },
    ],
  },
  {
    slug: 'zoho-invoice-alternative',
    competitorName: 'Zoho Invoice',
    title: 'Free Invoice vs Zoho Invoice (2026): Privacy, Limits & Setup Speed Compared',
    metaTitle: 'Free Invoice vs Zoho Invoice (2026) — No-Signup Option',
    metaDescription:
      'Compare Free Invoice vs Zoho Invoice (2026): instant no-signup Guest Mode, zero branding on Free Cloud, WhatsApp sending, and JSON exports.',
    directAnswer:
      'Free Invoice (www.freeinvoice.live) is the cleaner alternative to Zoho Invoice when you want instant no-signup invoicing, zero third-party branding on your free account PDFs, and direct WhatsApp delivery without entering the Zoho ecosystem. Choose Zoho Invoice instead if you already use Zoho CRM/Books and want a free structured client portal for up to ~500 invoices per year.',
    lastUpdated: 'December 17, 2026',
    lastUpdatedIso: '2026-12-17',
    priceCheckedDate: PRICES_VERIFIED_DATE,
    competitorPricingSummary:
      'Zoho Invoice is $0 free (subject to annual caps around ~500 invoices/year, ~2–3 users, and "Powered by Zoho Invoice" footer branding, with Zoho Books/Billing as paid upgrade paths). Prices current as of December 2026.',
    rows: [
      {
        criterion: 'Start Without Creating an Account',
        freeInvoice: 'Yes — instant Private Guest Mode in your browser (0 signup friction)',
        competitor: 'No — requires Zoho account registration, org setup & phone/email onboarding',
      },
      {
        criterion: 'Third-Party Branding on Free Account PDFs',
        freeInvoice: 'None — Free Cloud Account PDFs (10/mo) have zero watermarks or branding',
        competitor: 'Includes "Powered by Zoho Invoice" branding on free tier',
      },
      {
        criterion: 'Unlimited Volume Upgrade',
        freeInvoice: '$10/mo Pro ($8/mo yearly) — unlimited invoices, clients, custom logos, e-signed estimates, deposits, recurring schedules, automated reminders, payable client statements, auto-receipts, credit notes, attachments, Email & WhatsApp',
        competitor: 'Free up to annual fair-use limits (~500/yr); scaling moves to Zoho Books / Zoho Billing',
      },
      {
        criterion: 'Team Seats & Accountant Access',
        freeInvoice: '$19.99/mo ($192/yr) Business includes 3 paid seats (+$4.99/extra paid seat/mo) plus up to 5 free Accountant & Approver seats across 6 roles (Owner, Admin, Member, Viewer, Accountant, Approver)',
        competitor: 'Free includes up to 2–3 users; larger teams migrate to paid Zoho suites',
      },
      {
        criterion: 'Inactive Account Data Safety',
        freeInvoice: 'Drafts exportable as 1-click JSON anytime; canceled accounts keep read-only archive access',
        competitor: 'Inactive free organizations risk deletion after 180+ days of inactivity',
      },
      {
        criterion: 'Estimates, Automation & CRM Ecosystem',
        freeInvoice: 'Online estimates with client e-signatures, deposits, 1-click convert, recurring schedules, automated reminders, payable client statements, Hosted Client Links & delivery tracking (no CRM or timesheets)',
        competitor: 'Yes — includes quotes, timesheets, expense logging, and native Zoho CRM sync',
      },
    ],
    chooseFreeInvoiceWhen: [
      'You want to create a clean invoice in 60 seconds without signing up for a full enterprise Zoho account.',
      'You want completely unbranded, watermark-free PDFs on a $0 Free Account (up to 10/month) without "Powered by" footers.',
      'You prefer a calm, clutter-free interface with e-signed estimates, payable client statements, direct WhatsApp + Email delivery, and live Viewed tracking.',
      'You want 1-click JSON portability and privacy-first browser mode for confidential client work.',
    ],
    chooseCompetitorWhen: [
      'You already run Zoho CRM, Zoho Books, or Zoho Projects and want tight native integration.',
      'You send 20–40 invoices/month on a $0 budget and do not mind Zoho branding or Zoho onboarding.',
      'You need built-in timesheet timers and expense logging linked directly to Zoho CRM.',
    ],
    honestLimitsOfFreeInvoice: [
      'Free Cloud Accounts cap watermark-free PDFs at 10/month (Zoho Invoice allows higher free annual volume in exchange for mandatory Zoho signup and branding).',
      'Free Invoice does not include timesheet timers, expense logging, or a CRM suite (online estimates with client e-signatures, deposits, and 1-click invoice conversion are included on Pro and Business).',
    ],
    faqs: [
      {
        question: 'Does Free Invoice add a "Powered by" badge on Free Account PDFs?',
        answer:
          'No. Only anonymous Guest Mode (zero signup) adds a small footer watermark. Creating a free account ($0, no credit card) removes the watermark completely for up to 10 PDFs per month, and Pro ($10/mo) removes all volume caps and unlocks custom logos.',
      },
      {
        question: 'Does Free Invoice lock my invoices if I stop paying?',
        answer:
          'Never. If you cancel Pro or Business, your account returns to Free, all existing invoices remain viewable and downloadable, and you can export everything as JSON anytime.',
      },
    ],
  },
  {
    slug: 'freshbooks-alternative',
    competitorName: 'FreshBooks',
    title: 'Free Invoice vs FreshBooks (2026): Lean Invoicing vs Full Accounting Suites',
    metaTitle: 'Free Invoice vs FreshBooks (2026) — Save $150–$500/Yr',
    metaDescription:
      'Compare Free Invoice vs FreshBooks (2026): unlimited clients at $10/mo vs $23/mo Lite (5-client cap), and $19.99/mo 3-seat Business teams.',
    directAnswer:
      'Free Invoice (www.freeinvoice.live) replaces FreshBooks for freelancers and agencies who only need fast, branded invoicing and team billing — offering unlimited clients at $10/mo (vs FreshBooks Lite at ~$23/mo capped at 5 clients) and 3 team seats for $19.99/mo (vs ~$45–$65+/mo on FreshBooks). Choose FreshBooks instead if you need full double-entry accounting, bank feeds, and time-tracked project profitability.',
    lastUpdated: 'December 18, 2026',
    lastUpdatedIso: '2026-12-18',
    priceCheckedDate: PRICES_VERIFIED_DATE,
    competitorPricingSummary:
      'FreshBooks standard list pricing starts at ~$23/mo for Lite (capped at 5 billable clients, 1 user), ~$43/mo for Plus (50 clients), and ~$70/mo for Premium (unlimited clients), plus ~$11/mo per additional team member. Prices current as of December 2026.',
    rows: [
      {
        criterion: 'Free Forever Option',
        freeInvoice: 'Yes — $0 Guest Mode (no signup) & $0 Free Account (10 clean PDFs/mo)',
        competitor: 'No free tier (short trial or introductory promo only)',
      },
      {
        criterion: 'Cost for Unlimited Billable Clients',
        freeInvoice: '$10/mo Pro ($96/yr = $8/mo — includes e-signed estimates, deposits, recurring schedules, automated reminders, payable statements, auto-receipts, credit notes & attachments)',
        competitor: '~$70/mo Premium (Lite caps at 5 clients; Plus caps at 50 clients)',
      },
      {
        criterion: '3-Person Agency Team Cost / Month',
        freeInvoice: '$19.99/mo ($192/yr = $16/mo) — 3 paid seats included + up to 5 free Accountant & Approver seats across 6 roles',
        competitor: '~$45/mo (Lite + 2 users @ $11) to ~$65+/mo (Plus + 2 users)',
      },
      {
        criterion: 'Extra Team Seat Cost',
        freeInvoice: '$4.99/seat/mo ($4/seat/mo billed yearly); Accountant & Approver seats are $0 (up to 5 free)',
        competitor: '~$11/seat/mo',
      },
      {
        criterion: 'WhatsApp Invoice Delivery & Live Viewed Link',
        freeInvoice: 'Yes — Hosted Client Link + Direct Email & WhatsApp (Pro/Business)',
        competitor: 'Email & client portal (no native WhatsApp dispatch)',
      },
      {
        criterion: 'Double-Entry Accounting, Time Tracking & Bank Feeds',
        freeInvoice: 'No — focused invoicing + up to 5 free Accountant & Approver seats + 1-click CSV export',
        competitor: 'Yes — full bookkeeping reports, receipt OCR, time tracking & retainers',
      },
    ],
    chooseFreeInvoiceWhen: [
      'You have more than 5 clients and do not want to pay $43–$70/month just to lift FreshBooks client caps.',
      'You run a 3–10 person agency and want predictable $19.99/mo + $4.99/seat billing instead of $11/user add-ons.',
      'You already have an external accountant or spreadsheet workflow and just want clean PDFs, branded links, and WhatsApp/Email delivery.',
      'You want a free-forever option for slow months without losing access to your invoice archive.',
    ],
    chooseCompetitorWhen: [
      'You bill hourly across multiple client projects and need integrated timers, billable expense tracking, and project profitability dashboards.',
      'You want double-entry general ledger reports, automated bank reconciliation, and tax-ready accounting inside one tool.',
    ],
    honestLimitsOfFreeInvoice: [
      'Free Invoice is an invoicing platform, not a full accounting suite — it does not sync bank transactions, track hourly timesheets, or run P&L statements.',
      'Payments are accepted via your own payment link (PayPal, Wise, UPI, IBAN/bank transfer, or your hosted payment link) rather than a built-in merchant processor.',
    ],
    faqs: [
      {
        question: 'Why does FreshBooks cost more than Free Invoice?',
        answer:
          'FreshBooks bundles full double-entry accounting, time tracking, expense OCR, and project management into its $23–$70/month tiers. Free Invoice focuses strictly on fast invoicing, hosted client links, Email/WhatsApp delivery, and lean team seats — keeping solo Pro at $10/month and 3-seat Business at $19.99/month.',
      },
      {
        question: 'Can my bookkeeper or accountant view our invoices without editing them?',
        answer:
          'Yes. The Business plan ($19.99/month, 3 paid seats included) includes 6 roles (Owner, Admin, Member, Viewer, Accountant, and Approver) plus up to 5 free Accountant & Approver seats so your outside bookkeeper costs $0.',
      },
    ],
  },
  {
    slug: 'paypal-invoicing-alternative',
    competitorName: 'PayPal Invoicing',
    title: 'Free Invoice vs PayPal Invoicing (2026): 0% Platform Fees, Cleaner PDFs & WhatsApp Sending',
    metaTitle: 'Free Invoice vs PayPal Invoicing (2026) — 0% Fees',
    metaDescription:
      'Compare Free Invoice vs PayPal Invoicing (2026): 0% platform fees with your own bank, Wise, UPI, or PayPal link vs ~3% PayPal merchant fees.',
    directAnswer:
      'Free Invoice (www.freeinvoice.live) is the lower-fee, cleaner-PDF alternative to PayPal Invoicing when you want 0% platform transaction fees (accepting ACH, SEPA/IBAN, Wise, UPI, PayPal, or your hosted payment link), 5 modern templates, instant no-signup Guest Mode, and WhatsApp sending with live Viewed tracking. Choose PayPal Invoicing instead if your clients insist on 1-click PayPal wallet, Venmo, or Pay Later checkout directly inside the invoice and you are comfortable paying ~2.99%–3.49% + a fixed merchant fee per paid invoice.',
    lastUpdated: 'December 18, 2026',
    lastUpdatedIso: '2026-12-18',
    priceCheckedDate: PRICES_VERIFIED_DATE,
    competitorPricingSummary:
      'PayPal Invoicing has a $0 monthly software fee, but charges standard merchant processing fees when clients pay online — typically ~2.99%–3.49% + a fixed fee (such as $0.49 in the US) plus additional international cross-border and currency conversion spreads (~3%–4% FX markup). Prices current as of December 2026.',
    rows: [
      {
        criterion: 'Platform / Transaction Fee',
        freeInvoice:
          '0% platform fee on every plan — paste your PayPal, Wise, Square, or bank checkout link into the Payment Link field',
        competitor:
          '$0/mo software, but ~2.99%–3.49% + fixed fee ($0.49 US) per paid invoice + international FX spreads',
      },
      {
        criterion: 'Estimated Fee on a $5,000 Client Invoice',
        freeInvoice:
          '$0 platform cut (ACH/SEPA/IBAN wire settles at ~$0; Free Invoice is $0 Free or $10/mo Pro flat)',
        competitor:
          '~$150–$175+ in US merchant fees (and ~$250–$350+ when cross-border currency conversion applies)',
      },
      {
        criterion: 'No-Signup Instant Mode',
        freeInvoice: 'Yes — Private Guest Mode (2 PDFs/day, browser storage, zero signup)',
        competitor: 'No — requires a verified PayPal Business account',
      },
      {
        criterion: 'PDF Design & Custom Branding',
        freeInvoice:
          '5 crisp layouts (Classic, Minimal, Compact, Modern, Bold), custom logo & brand colors (Pro/Business), 0 watermarks on Free Cloud (10 PDFs/mo)',
        competitor:
          'Single standardized PayPal-framed template with limited typographic and layout customization',
      },
      {
        criterion: 'Direct WhatsApp + Live Viewed Tracking',
        freeInvoice:
          'Yes — pre-filled WhatsApp message + Hosted Client Link with automatic Viewed timestamp + e-signed estimates, payable client statements & auto-receipts (Pro/Business)',
        competitor: 'Email & shareable PayPal link (no native WhatsApp invoice dispatch)',
      },
      {
        criterion: '1-Click CSV Ledger & JSON Export',
        freeInvoice:
          'Yes — 1-click 15-column CSV spreadsheet (Excel, QuickBooks, and Xero ready) + full JSON Backup on all tiers',
        competitor: 'Activity/invoice CSV reports inside PayPal Business dashboard; tied to PayPal ledger',
      },
      {
        criterion: 'Built-In Card/Wallet Checkout & Auto-Paid Sync',
        freeInvoice:
          'No built-in card processing — paste your checkout link in the Payment Link field or add bank wire details and mark invoices Paid once funds settle',
        competitor:
          'Yes — built-in PayPal wallet, Venmo (US), credit/debit cards, Pay Later, and automatic Paid status',
      },
    ],
    chooseFreeInvoiceWhen: [
      'You send $1,000–$25,000+ B2B invoices where paying 2.99%–3.49% + FX markup costs hundreds per invoice, and you want clients to pay via ACH, SEPA/IBAN, Wise, or your Payment Link with 0% platform fees.',
      'You want clean, agency-grade PDF design (5 templates + custom logo and brand colors) instead of a generic PayPal receipt layout.',
      'Your clients communicate over WhatsApp and you want a Hosted Client Link that tracks live Viewed status, plus e-signed estimates, payable statements, and auto-receipts.',
      'You want to start in under 60 seconds with zero signup, export 1-click CSV spreadsheets for your accountant, or invite up to 5 free Accountant & Approver seats ($19.99/mo Business incl. 3 paid seats).',
    ],
    chooseCompetitorWhen: [
      'Your clients strongly prefer paying with 1-click PayPal balance, Venmo (US), or PayPal Pay Later directly inside the invoice and you accept ~2.99%–3.49% + fixed merchant fees.',
      'You want automatic Paid status reconciliation, partial online card payments, and PayPal Seller Protection under one PayPal Business login.',
      'You already keep and spend your working cash balance directly inside PayPal Business.',
    ],
    honestLimitsOfFreeInvoice: [
      'Free Invoice does not process credit cards or hold customer funds — you paste your own PayPal, Wise, UPI, IBAN/bank transfer, or hosted payment link and mark invoices Paid manually once settled.',
      'If a client pays through your external PayPal or hosted card link, that underlying processor still charges its own standard processing fee — Free Invoice simply adds 0% on top.',
      'Free Invoice does not offer built-in partial card installment checkout widgets or automated PayPal dispute workflows.',
    ],
    faqs: [
      {
        question: 'How much can I save by switching from PayPal Invoicing to Free Invoice?',
        answer:
          'On a single $3,000 US invoice paid through PayPal Invoicing (~3.49% + $0.49), merchant fees take roughly $105.19. Issuing the same invoice on Free Invoice ($0 Free Cloud or $10/month Pro / $96/year) with ACH, SEPA/IBAN, or Wise wire details saves more than an entire year of Free Invoice Pro on one invoice alone.',
      },
      {
        question: 'Can I still accept PayPal payments if I build invoices in Free Invoice?',
        answer:
          'Yes. Paste your PayPal.me link or hosted checkout URL into the Payment Link field alongside your IBAN/ACH bank transfer details in Payment Instructions. Clients get cleaner branded PDFs and both payment choices, while Free Invoice charges 0% extra.',
      },
      {
        question: 'Does Free Invoice hold funds or put rolling reserves on client payments?',
        answer:
          'No. Free Invoice never touches or custodies your client payments, so it can never freeze payouts or hold reserves. Your clients pay your bank, Wise, UPI, or payment provider directly.',
      },
    ],
  },
  {
    slug: 'quickbooks-invoicing-alternative',
    competitorName: 'QuickBooks Online',
    title: 'Free Invoice vs QuickBooks Online (2026): $10/mo Lean Invoicing vs $35+/mo Accounting Suites',
    metaTitle: 'Free Invoice vs QuickBooks (2026) — $10/Mo Alternative',
    metaDescription:
      'Compare Free Invoice vs QuickBooks Online (2026): $0 Free, $10/mo Pro, or $19.99/mo Business vs ~$35–$38/mo Simple Start, plus CSV export.',
    directAnswer:
      'Free Invoice (www.freeinvoice.live) is the faster, lower-cost alternative to QuickBooks Online when you only need professional PDF invoicing, WhatsApp/email delivery, and 1-click CSV ledger exports — priced at $0 Free, $10/month Pro ($96/year), or $19.99/month Business for 3 seats compared to QuickBooks Simple Start (~$35–$38/month standard list for 1 user) and Essentials (~$65–$75/month for 3 users). Choose QuickBooks Online instead if you need automated bank feeds, double-entry Profit & Loss and Balance Sheet accounting, inventory management, or integrated payroll.',
    lastUpdated: 'December 18, 2026',
    lastUpdatedIso: '2026-12-18',
    priceCheckedDate: PRICES_VERIFIED_DATE,
    competitorPricingSummary:
      'QuickBooks Online US standard list pricing starts at ~$35–$38/month for Simple Start (1 user), ~$65–$75/month for Essentials (3 users), and ~$99–$115/month for Plus (5 users), after any introductory 3-month promotional discount expires. Prices current as of December 2026.',
    rows: [
      {
        criterion: 'Free Forever Option & No-Signup Mode',
        freeInvoice:
          'Yes — $0 Private Guest Mode (no signup, 2 PDFs/day) + $0 Free Cloud Account (10 watermark-free PDFs/mo)',
        competitor:
          'No free tier (30-day trial or short-term promo discount before full standard list billing)',
      },
      {
        criterion: 'Solo Unlimited Plan (Standard List)',
        freeInvoice:
          '$10/mo ($96/yr = $8/mo) Pro — unlimited PDFs, invoices, clients, custom logos, e-signed estimates, deposits, recurring schedules, automated reminders, payable client statements, auto-receipts, credit notes, attachments, Email & WhatsApp',
        competitor: '~$35–$38/mo Simple Start (1 user; ~$420–$456/year at standard list)',
      },
      {
        criterion: '3-User Team Cost (Standard List)',
        freeInvoice: '$19.99/mo ($192/yr = $16/mo) Business — 3 paid seats included (+$4.99/extra paid seat/mo) + up to 5 free Accountant & Approver seats across 6 roles',
        competitor: '~$65–$75/mo Essentials (3 users; ~$780–$900/year at standard list)',
      },
      {
        criterion: 'Accountant Handoff & CSV Export',
        freeInvoice:
          '1-click 15-column CSV spreadsheet (Excel, QuickBooks, and Xero ready) + JSON Backup + up to 5 free Business Accountant & Approver seats',
        competitor:
          'Dedicated QuickBooks Accountant seat with full chart of accounts and general ledger access',
      },
      {
        criterion: 'Setup Time & Learning Curve',
        freeInvoice: 'Under 60 seconds — open the invoice builder at /builder with zero signup and zero chart-of-accounts setup',
        competitor: 'Requires company onboarding, chart of accounts, tax preferences, and accounting menus',
      },
      {
        criterion: 'Multi-Currency & Direct WhatsApp Delivery',
        freeInvoice:
          '18 ISO currencies (English) on all plans + direct WhatsApp & Hosted Viewed Link on Pro ($10/mo)',
        competitor:
          'Multi-currency requires Essentials (~$65–$75/mo) or higher; no native WhatsApp dispatch',
      },
      {
        criterion: 'Double-Entry Bookkeeping, Bank Feeds & Payroll',
        freeInvoice: 'No — pure invoicing workspace with CSV/JSON exports for your bookkeeper or CPA',
        competitor:
          'Yes — full double-entry bookkeeping, bank feed rules, receipt OCR, sales tax filing & paid payroll',
      },
    ],
    chooseFreeInvoiceWhen: [
      'You primarily need to create, brand, and send client invoices and hand a clean CSV ledger to your accountant — saving $320–$700+/year compared to QuickBooks Online.',
      'You run a 2–5 person studio or agency and want $19.99/month Business (3 seats included) instead of paying ~$65–$75/month for QuickBooks Essentials just to add teammates.',
      'You bill international clients in 18 ISO currencies (USD, CAD, GBP, AUD, EUR, and more) without upgrading to a $65+/month multi-currency accounting tier.',
      'You want instant zero-signup invoicing, WhatsApp delivery with Viewed tracking, and 0% platform transaction fees via PayPal, Wise, UPI, IBAN, or your hosted payment link.',
    ],
    chooseCompetitorWhen: [
      'Your CPA or bookkeeping firm explicitly requires live QuickBooks Online access to reconcile daily bank feeds, categorize vendor expenses, and close monthly P&L and Balance Sheet statements.',
      'You track physical product inventory, billable job costing, multi-state US sales tax filings, or integrated W-2/1099 payroll inside one system.',
      'You want QuickBooks Payments built-in ACH/card checkout with automated bank-ledger matching.',
    ],
    honestLimitsOfFreeInvoice: [
      'Free Invoice is a dedicated invoicing tool, NOT a double-entry accounting ledger — it does not sync bank feeds, scan vendor receipts, or generate Balance Sheets and tax filings.',
      'Exporting records into QuickBooks Online or Excel uses Free Invoice’s 1-click CSV Ledger Export rather than a live two-way QuickBooks API integration.',
      'Payments are accepted via your own external payment link or bank wire instructions rather than a built-in merchant processor.',
    ],
    faqs: [
      {
        question: 'Can I export my Free Invoice records into QuickBooks or Excel for my accountant?',
        answer:
          'Yes. Every Free Invoice plan — including Guest Mode, Free Cloud, Pro, and Business Accountant & Viewer seats — includes a 1-click 15-column CSV spreadsheet export ready for Excel, QuickBooks, and Xero (Invoice Number, Status, Issue Date, Due Date, Client Name, Client Email, Currency, Subtotal, Discount, Tax, Shipping, Grand Total, Amount Paid, Balance Due, and Payment Terms).',
      },
      {
        question: 'How much do freelancers and small agencies save switching from QuickBooks Online to Free Invoice?',
        answer:
          'A solo freelancer paying $96/year for Free Invoice Pro (or $0 on Free Cloud for up to 10 clean PDFs/month) saves roughly $324–$456/year versus QuickBooks Simple Start (~$35–$38/month standard list). A 3-person agency paying $192/year for Free Invoice Business saves roughly $588–$708/year versus QuickBooks Essentials (~$65–$75/month).',
      },
      {
        question: 'What happens to my invoice history if I cancel Free Invoice Pro or Business?',
        answer:
          'Your workspace simply returns to the $0 Free plan — Free Invoice never deletes or paywalls historical invoices, and 1-click CSV, JSON, and PDF exports remain permanently accessible. Paid subscriptions are billed via Dodo Payments (Merchant of Record) with a 7-day free trial for eligible first-time upgrades (cancel before Day 7 to pay $0).',
      },
    ],
  },
  {
    slug: 'square-invoices-alternative',
    competitorName: 'Square Invoices',
    title: 'Free Invoice vs Square Invoices (2026): 0% Platform Fees, Zero Signup & CSV Export Compared',
    metaTitle: 'Free Invoice vs Square Invoices (2026) — 0% Fees',
    metaDescription:
      'Compare Free Invoice vs Square Invoices (2026): 0% platform fees with your own payment link vs ~2.9%–3.5% Square fees, zero signup, CSV export.',
    directAnswer:
      'Free Invoice (www.freeinvoice.live) is the 0%-platform-fee alternative to Square Invoices when you want instant zero-signup PDF invoicing, 1-click 15-column CSV ledger exports, and your own ACH, SEPA/IBAN, Wise, UPI, PayPal, or hosted payment link instead of paying Square ~2.9%–3.5% + fixed card processing fees or ~$20/month for Square Invoices Plus. Choose Square Invoices instead if you run a physical counter, salon, or field business that relies on Square POS hardware, in-person tap-to-pay card readers, and unified retail inventory checkout.',
    lastUpdated: 'December 18, 2026',
    lastUpdatedIso: '2026-12-18',
    priceCheckedDate: PRICES_VERIFIED_DATE,
    competitorPricingSummary:
      'Square Invoices offers a $0/month Free software tier and Square Invoices Plus at ~$20/month for custom fields, milestone schedules, and auto-converting estimates, while charging merchant card processing fees (~2.9%–3.3% + $0.30 online, ~3.5% + $0.15 card-on-file/keyed). Prices current as of December 2026.',
    rows: [
      {
        criterion: 'Platform / Transaction Fees',
        freeInvoice:
          '0% platform fee on every plan — paste your PayPal, Wise, Square, or bank checkout link into the Payment Link field',
        competitor:
          '~2.9%–3.3% + $0.30 per online card payment (~3.5% + $0.15 card-on-file/keyed); 1% ACH (min $1)',
      },
      {
        criterion: 'Estimated Fee on a $4,000 Client Invoice',
        freeInvoice:
          '$0 platform cut (ACH/SEPA/IBAN/Wise bank transfer settles at ~$0; flat $0 Free or $10/mo Pro subscription)',
        competitor:
          '~$116–$140+ in card processing fees on a single $4,000 invoice (before any $20/mo Plus subscription)',
      },
      {
        criterion: 'Monthly Software Pricing',
        freeInvoice:
          '$0 Guest (no signup) · $0 Free Cloud (10 clean PDFs/mo) · $10/mo Pro ($96/yr, incl. e-signed estimates, deposits, recurring, reminders & payable statements) · $19.99/mo Business (3 paid seats + 5 free Accountant & Approver seats)',
        competitor:
          '$0/mo Square Invoices Free (basic) · ~$20/mo Square Invoices Plus (custom branding, milestones & auto-reminders)',
      },
      {
        criterion: 'No-Signup Instant Mode & Guided Tour',
        freeInvoice:
          'Yes — Private Guest Mode (zero signup, 2 PDFs/day, browser storage) + 30-second interactive tour (/builder?tour=1)',
        competitor: 'No — requires Square merchant account signup, banking link, and identity verification',
      },
      {
        criterion: '1-Click CSV Ledger Export & Accountant Access',
        freeInvoice:
          '1-click 15-column CSV spreadsheet (Excel, QuickBooks, and Xero ready) + JSON Backup on all tiers + up to 5 free Business Accountant & Approver seats',
        competitor:
          'Square Dashboard transaction CSV reports tied to Square merchant settlements; full team roles require paid upgrades',
      },
      {
        criterion: 'Direct WhatsApp + Hosted Viewed Link',
        freeInvoice:
          'Yes — pre-filled WhatsApp message + Hosted Client Link with live Viewed tracking + Direct Email (Pro/Business)',
        competitor: 'Email and SMS Square payment link; no native WhatsApp invoice dispatch',
      },
      {
        criterion: 'Physical POS Hardware & In-Person Card Readers',
        freeInvoice: 'No — dedicated online PDF invoicing & Payment Links only',
        competitor:
          'Yes — seamless integration with Square Reader, Terminal, Stand, Tap to Pay on mobile, and in-store inventory',
      },
    ],
    chooseFreeInvoiceWhen: [
      'You send $1,000–$20,000+ B2B freelance, consulting, or agency invoices via ACH, SEPA/IBAN, Wise, or your Payment Link and want 0% platform fees instead of losing ~2.9%–3.5% per payment.',
      'You want to generate a crisp PDF in under 60 seconds with zero merchant-account onboarding, or run the 30-second interactive guided tour (/builder?tour=1).',
      'You need e-signed estimates, deposits, recurring invoices, automated reminders, payable statements, 1-click 15-column CSV exports, 18 ISO currencies, and direct WhatsApp sharing with live Viewed status.',
      'You want unlimited custom-branded invoices for $10/month ($96/year) or a 3-seat Business workspace (+ up to 5 free Accountant & Approver seats) for $19.99/month instead of paying ~$20/month for Square Invoices Plus.',
    ],
    chooseCompetitorWhen: [
      'You operate a retail shop, salon, food business, or local trade that relies on physical Square POS hardware, in-person card readers, or Tap to Pay at the counter.',
      'You want Square to natively store client cards on file, run automated recurring card charges, or collect multi-stage milestone deposits directly inside a Square merchant checkout.',
      'You already manage appointments, physical inventory, Square Banking, or Square Payroll inside the Square ecosystem.',
    ],
    honestLimitsOfFreeInvoice: [
      'Free Invoice does not sell POS hardware, process in-person tap/chip card readers, or store customer credit cards on file for automated recurring charges.',
      'Because Free Invoice uses your own Payment Link or bank wire instructions (0% platform fee), you mark invoices Paid manually once settled — and any external card gateway you link still charges its own standard fee.',
      'Free Invoice focuses on fast invoicing, single upfront deposits, and CSV/JSON exports rather than physical inventory tracking or multi-milestone progress billing.',
    ],
    faqs: [
      {
        question: 'Does Free Invoice take a 2.9%–3.5% cut like Square Invoices?',
        answer:
          'No. Free Invoice charges 0% fees on client payments across every plan — Guest ($0), Free Cloud ($0), Pro ($10/month or $96/year), and Business ($19.99/month for 3 paid seats + up to 5 free Accountant & Approver seats). Paste your PayPal, Wise, Square, or bank checkout link into the Payment Link field so clients pay you directly without extra platform markups.',
      },
      {
        question: 'Can I start using Free Invoice without passing merchant identity verification?',
        answer:
          'Yes. Private Guest Mode opens directly at www.freeinvoice.live/builder with zero signup, zero banking link, and zero merchant verification (2 PDFs/day stored locally in your browser). Creating a $0 Free Cloud Account takes seconds and unlocks 10 watermark-free PDFs/month plus 1-click CSV export.',
      },
      {
        question: 'How does Free Invoice compare to Square Invoices Plus ($20/month) for small teams?',
        answer:
          'Square Invoices Plus costs ~$20/month on top of ~2.9%–3.5% card processing fees. Free Invoice solo Pro is $10/month ($96/year) for unlimited invoices, all 5 templates, custom logos, e-signed estimates, recurring schedules, automated reminders, Email, and WhatsApp — and Free Invoice Business is $19.99/month ($192/year) including 3 paid team seats plus up to 5 free Accountant & Approver seats across 6 roles.',
      },
    ],
  },
  {
    slug: 'xero-invoicing-alternative',
    competitorName: 'Xero',
    title: 'Free Invoice vs Xero (2026): Unlimited $10/mo Invoicing vs 20-Invoice Caps & $47/mo Accounting',
    metaTitle: 'Free Invoice vs Xero (2026) — Unlimited vs 20-Cap',
    metaDescription:
      'Compare Free Invoice vs Xero (2026): $0 Free (10 PDFs/mo), $10/mo unlimited Pro vs Xero Early (~$20–$25/mo, 20-invoice cap), plus CSV export.',
    directAnswer:
      'Free Invoice (www.freeinvoice.live) is the faster, lower-cost alternative to Xero when you only need clean invoicing, WhatsApp/email delivery, and 1-click Xero-ready CSV exports — offering $0 Free Cloud (10 watermark-free PDFs/month), $10/month unlimited Pro ($96/year), and $19.99/month 3-seat Business compared to Xero Early/Starter (~$20–$25/month hard-capped at 20 invoices/month) and Xero Growing (~$47/month for unlimited invoices). Choose Xero instead if you need automated bank-feed double-entry bookkeeping, vendor bill management, Balance Sheet & P&L reporting, or integrated payroll.',
    lastUpdated: 'December 18, 2026',
    lastUpdatedIso: '2026-12-18',
    priceCheckedDate: PRICES_VERIFIED_DATE,
    competitorPricingSummary:
      'Xero standard US/global pricing tiers start at ~$20–$25/month for Early/Starter (hard-capped at 20 invoices/quotes and 5 bills per month), ~$47/month for Growing (unlimited invoices and bulk bank reconciliation), and ~$80/month for Established (adding multi-currency and expenses). Prices current as of December 2026.',
    rows: [
      {
        criterion: 'Free Forever Tier & No-Signup Mode',
        freeInvoice:
          'Yes — $0 Private Guest Mode (zero signup, 2 PDFs/day) + $0 Free Cloud Account (10 watermark-free PDFs/mo)',
        competitor: 'No permanent free tier (30-day trial or short promotional discount before full monthly billing)',
      },
      {
        criterion: 'Entry Paid Tier & Monthly Invoice Cap',
        freeInvoice:
          '$10/mo Pro ($96/yr = $8/mo) — UNLIMITED invoices, PDFs, clients, custom logos, e-signed estimates, deposits, recurring schedules, automated reminders, payable client statements, auto-receipts, Email & WhatsApp',
        competitor:
          '~$20–$25/mo Xero Early/Starter — hard-capped at 20 invoices/month and 5 bills/month',
      },
      {
        criterion: 'Unlimited Monthly Invoicing Cost',
        freeInvoice:
          '$10/mo Pro ($96/yr) solo · $19.99/mo ($192/yr) Business including 3 paid seats (+$4.99/extra paid seat/mo) + up to 5 free Accountant & Approver seats across 6 roles',
        competitor:
          '~$47/mo Xero Growing (~$564/yr) for unlimited invoices · ~$80/mo Established (~$960/yr) for multi-currency',
      },
      {
        criterion: 'Multi-Currency Billing (18 Currencies)',
        freeInvoice:
          '18 ISO currencies in clean English PDFs included on ALL plans including $0 Free',
        competitor:
          'Multi-currency invoicing requires Xero Established (~$80/month standard list)',
      },
      {
        criterion: 'Xero-Ready CSV Export & Accountant Seat',
        freeInvoice:
          '1-click 15-column CSV spreadsheet (Excel, QuickBooks, and Xero ready) + JSON Backup on all tiers + up to 5 free Business Accountant & Approver seats',
        competitor:
          'Unlimited advisor/bookkeeper seats inside Xero general ledger with live bank reconciliation',
      },
      {
        criterion: 'Direct WhatsApp + Live Viewed Link',
        freeInvoice:
          'Yes — pre-filled WhatsApp message + Hosted Client Link with automatic Viewed timestamp (Pro/Business)',
        competitor: 'Email and Xero online invoice view (no native WhatsApp invoice dispatch)',
      },
      {
        criterion: 'Bank-Feed Double-Entry Bookkeeping & Payroll',
        freeInvoice:
          'No — focused invoicing workspace with Xero-ready CSV & JSON exports for your accountant',
        competitor:
          'Yes — full double-entry general ledger, live bank feeds, Hubdoc receipt capture, P&L/Balance Sheet & payroll',
      },
    ],
    chooseFreeInvoiceWhen: [
      'You send more than 20 invoices/month and refuse to jump to Xero Growing (~$47/month, or ~$564/year) just to unlock unlimited client invoicing.',
      'You bill international clients in multiple currencies (USD, EUR, GBP, AUD, CAD, NZD, etc.) and want multi-currency included on $0 Free and $10/month Pro instead of paying ~$80/month for Xero Established.',
      'Your bookkeeper already runs Xero on their side and just needs clean monthly PDFs plus a 1-click 15-column CSV spreadsheet (or a free Business Accountant seat at $19.99/month for 3 paid team seats).',
      'You want zero-signup speed, 5 visual templates, 0% platform fees via the Payment Link field, and 1-click WhatsApp invoice sharing with live Viewed tracking.',
    ],
    chooseCompetitorWhen: [
      'You need automated daily bank-feed reconciliation, double-entry general ledger accounts, and real-time Profit & Loss and Balance Sheet reporting.',
      'Your accountant or bookkeeping firm manages vendor bills, Hubdoc receipt OCR, regional VAT/GST e-filing, or payroll directly inside a shared Xero organization.',
      'You have a large internal finance team that specifically wants unlimited accounting user seats bundled inside a single ERP-lite ledger.',
    ],
    honestLimitsOfFreeInvoice: [
      'Free Invoice is a dedicated invoicing tool, NOT a double-entry accounting ledger — it does not connect to bank feeds, reconcile bank statements, track vendor bills, or run payroll.',
      'Handing invoices to an accountant who uses Xero relies on Free Invoice’s 1-click CSV spreadsheet export rather than a live two-way Xero API sync.',
      'Free Invoice Business includes 3 paid team seats (+ up to 5 free Accountant & Approver seats) for $19.99/month (+$4.99/extra paid seat/month), whereas Xero includes unlimited user seats inside its higher-priced accounting tiers.',
    ],
    faqs: [
      {
        question: 'Why does Xero Early cap invoices at 20 per month?',
        answer:
          'Xero’s entry Early/Starter plan (~$20–$25/month) restricts businesses to 20 invoices and quotes per month to encourage growing businesses to upgrade to Xero Growing (~$47/month). Free Invoice Pro is $10/month ($96/year) for unlimited invoices and clients, with a $0 Free Cloud Account covering up to 10 watermark-free PDFs/month.',
      },
      {
        question: 'Can my accountant import Free Invoice records into Xero?',
        answer:
          'Yes. Every Free Invoice plan (including $0 Guest Mode, $0 Free Cloud, $10/month Pro, and Business Accountant & Viewer seats) includes a 1-click 15-column CSV spreadsheet export with ISO dates, currency codes, clean symbol formatting, and spreadsheet formula protection ready to import into Xero or Excel.',
      },
      {
        question: 'How much can a solo freelancer or 3-person studio save vs Xero?',
        answer:
          'A solo freelancer on Free Invoice Pro ($96/year) saves ~$468/year compared to Xero Growing (~$47/month, ~$564/year) — or ~$864/year compared to Xero Established (~$80/month) if you invoice in multiple currencies. A 3-person studio on Free Invoice Business ($192/year) saves ~$372–$768/year while giving their bookkeeper a free Accountant seat.',
      },
    ],
  },
  {
    slug: 'bill-com-alternative',
    competitorName: 'BILL',
    title: 'Free Invoice vs BILL (2026): Lean Client Invoicing vs Per-User AP/AR Automation',
    metaTitle: 'Free Invoice vs BILL (2026) — Lean AR Alternative',
    metaDescription:
      'Compare Free Invoice vs BILL (December 2026): $0 Guest/Free, $10/mo Pro, or $19.99/mo 3-seat Business vs $49–$89/user/mo BILL AP/AR tiers.',
    directAnswer:
      'Free Invoice (www.freeinvoice.live) is the lighter, lower-cost alternative to BILL when you only need client invoicing, PDF delivery, e-signed estimates, payable client statements, and 0% platform fees using the Payment Link field or bank instructions — starting at $0 Guest Mode, $0 Free Account, $10/mo Pro ($96/yr), or $19.99/mo Business (3 paid seats plus up to 5 free Accountant & Approver seats across 6 roles). Choose BILL instead when your finance team needs full accounts payable (AP) and accounts receivable (AR) automation, W-9 collection, multi-line AI bill coding, purchase orders with 2-way match, corporate cards, or 2-way QuickBooks/Xero/ERP sync.',
    lastUpdated: 'December 23, 2026',
    lastUpdatedIso: '2026-12-23',
    priceCheckedDate: PRICES_VERIFIED_DATE,
    competitorPricingSummary:
      'BILL AP/AR plans start at Essentials $49/user/month, Team $65/user/month, Corporate $89/user/month, and Enterprise custom pricing. BILL lists no free AP/AR tier; its FAQ notes a free trial is available in most cases (length not specified on the pricing page). BILL Spend & Expense is a separate $0/user/month software product with corporate cards ($1,000–$5M credit lines subject to approval). Prices current as of December 2026.',
    nonAffiliationNote:
      'Independent comparison. Free Invoice is not affiliated with, endorsed by, or sponsored by BILL Operations, LLC or Invoice2go, LLC. Trademarks belong to their respective owners.',
    sources: [
      {
        label: 'BILL Business Pricing (bill.com/product/pricing#business)',
        url: 'https://www.bill.com/product/pricing#business',
        accessedDate: 'December 2026',
      },
    ],
    rows: [
      {
        criterion: 'Free Tier & No-Signup Mode',
        freeInvoice:
          'Yes — $0 Guest Mode (no signup, 2 watermarked PDFs/day, browser storage) + $0 Free Account (10 clean PDFs/mo, no credit card)',
        competitor:
          'No free AP/AR tier; paid per-user subscription (pricing page FAQ states a free trial is available in most cases, length not specified)',
      },
      {
        criterion: 'Solo / Entry Paid Tier',
        freeInvoice:
          '$10/mo Pro ($96/yr = $8/mo) — unlimited PDFs, invoices & clients, custom logos, 5 templates, e-signed estimates, deposits, recurring schedules, automated reminders, payable client statements, auto-receipts, credit notes, attachments, Email & WhatsApp',
        competitor:
          '$49/user/month Essentials — AP/AR basics, 6 standard roles, W-9 Agent, Procurement add-on, QBO/Xero via manual CSV import/export (no AI Invoice Coding Agent)',
      },
      {
        criterion: 'Mid-Tier Automation & Sync',
        freeInvoice:
          'No automated AP bill coding or live 2-way QBO/Xero sync; includes 1-click 15-column CSV spreadsheet export & JSON backup on all tiers',
        competitor:
          '$65/user/month Team — adds AI multi-line bill coding, custom user roles, automatic 2-way QBO/Pro/Premier & Xero sync, and cash flow forecasting for QBO',
      },
      {
        criterion: 'Team Seats & Approval Controls',
        freeInvoice:
          '$19.99/mo Business ($192/yr) incl. 3 paid seats (+$4.99/extra paid seat/mo) plus up to 5 free Accountant & Approver seats across 6 roles (Owner, Admin, Member, Viewer, Accountant, Approver), invoice approval workflows & audit logs',
        competitor:
          '$89/user/month Corporate — custom approval policies, discounts for approver-only users, Procurement included (POs/2-way match), SSO, multi-entity/multi-location',
      },
      {
        criterion: 'Enterprise ERP & Controls',
        freeInvoice:
          'Not offered — focused invoicing workspace with read-only audit/CSV handoff rather than ERP integrations',
        competitor:
          'Enterprise (custom pricing) — NetSuite, Sage Intacct, QuickBooks Enterprise, MS Dynamics, Acumatica & Rillet 2-way sync, dual control, premium phone support',
      },
      {
        criterion: 'Transaction / Payment Fees',
        freeInvoice:
          '0% platform fee on every plan — paste your PayPal, Wise, Square, or bank checkout URL into the Payment Link field alongside bank instructions (your bank or external provider sets any settlement fee)',
        competitor:
          'Payor (Bank/BILL Balance): ACH/ePayment $0.59, mailed check $1.99, Virtual Card Free, International USD Wire $19.99 USD, Credit/Debit card funding 2.9% (+ Instant Payment 1.0%, $9.99 min / $150 max). Receiver: ACH $0.59, Card 2.9%, Int\'l USD Wire $19.99 USD',
      },
      {
        criterion: 'Separate Spend & Expense / Cards',
        freeInvoice: 'No corporate cards or expense management',
        competitor:
          'Separate product: BILL Spend & Expense ($0/user/month software) + corporate cards ($1,000–$5M credit lines subject to approval)',
      },
      {
        criterion: 'Direct Email, WhatsApp & Client Link',
        freeInvoice:
          'Direct Email + pre-filled WhatsApp + Hosted Client Link with live Viewed tracking (Pro/Business)',
        competitor: 'Built around AP/AR payment workflows and vendor/customer billing portals',
      },
    ],
    chooseFreeInvoiceWhen: [
      'You only send outbound client invoices (AR) and do not need accounts payable (AP) bill pay, mailed checks, vendor W-9 collection, or POs.',
      'You want to generate PDFs immediately for $0 in Guest Mode (2 watermarked PDFs/day) or keep a $0 Free Account (10 clean PDFs/mo) before committing to a paid plan.',
      'You want flat, predictable team pricing ($19.99/mo Business incl. 3 paid seats plus up to 5 free Accountant & Approver seats across 6 roles) instead of $49–$89/user/month subscriptions.',
      'You prefer 0% platform fees by adding your own ACH/SEPA/IBAN wire details or pasting your checkout URL into the Payment Link field directly on invoices.',
    ],
    chooseCompetitorWhen: [
      'Your business processes meaningful vendor payables (AP) alongside receivables and needs ACH ($0.59), mailed check ($1.99), Virtual Card, or International USD Wire ($19.99 USD) execution inside one approval workflow.',
      'You need W-9 Agent automation, AI multi-line bill coding (Team, $65/user/month), purchase orders with 2-way match (Corporate, $89/user/month), SSO, or multi-entity/multi-location controls.',
      'Your accounting team requires automatic 2-way sync with QuickBooks Online/Pro/Premier, Xero (Team+), or enterprise ERPs like NetSuite, Sage Intacct, QuickBooks Enterprise, MS Dynamics, Acumatica, or Rillet (Enterprise).',
      'You want BILL Spend & Expense corporate cards ($1,000–$5M credit lines subject to approval) alongside your AP/AR controls.',
    ],
    honestLimitsOfFreeInvoice: [
      'Free Invoice has no accounts payable (AP), vendor bill inbox, bill pay, mailed checks, W-9 collection, purchase orders, or 2-way matching.',
      'Free Invoice has no receipt/bill OCR or AI multi-line bill coding.',
      'Free Invoice has no built-in card processing, ACH payout execution, or corporate cards — you paste your external URL in the Payment Link field or add bank instructions and mark invoices Paid once settled.',
      'Free Invoice is not a double-entry accounting ledger and has no bank feeds, live 2-way QuickBooks/Xero/ERP sync (CSV ledger export only), or payroll.',
      'Free Invoice is a responsive web app and does not offer a native iOS/Android mobile app.',
    ],
    faqs: [
      {
        question: 'Does BILL have a free plan for AP/AR invoicing in 2026?',
        answer:
          'BILL lists no free AP/AR tier: Essentials starts at $49/user/month, Team at $65/user/month, Corporate at $89/user/month, and Enterprise uses custom pricing. BILL notes a free trial is available in most cases (length not specified on its pricing page). Separately, BILL Spend & Expense offers $0/user/month software with corporate cards ($1,000–$5M credit lines subject to approval). Prices current as of December 2026.',
      },
      {
        question: 'How do Free Invoice fees compare to BILL transaction fees?',
        answer:
          'Free Invoice charges 0% platform fees on every plan because you paste your own checkout URL into the Payment Link field or include bank instructions directly on the invoice (any underlying bank or processor fee still applies). On BILL, payor fees from a bank or BILL Balance are $0.59 ACH/ePayment, $1.99 mailed check, Free Virtual Card, $19.99 USD International USD Wire, and 2.9% for credit/debit card funding (+ 1.0% Instant Payment, $9.99 min / $150 max); receiver fees are $0.59 ACH, 2.9% card, and $19.99 USD International USD Wire. Prices current as of December 2026.',
      },
      {
        question: 'What is the cheapest Free Invoice plan for a small team with an Accountant and Approver?',
        answer:
          'Free Invoice Business is $19.99/month ($192/year) and includes 3 paid seats (+$4.99/extra paid seat/mo, $4/seat/mo yearly) plus up to 5 free Accountant & Approver seats across 6 roles (Owner, Admin, Member, Viewer, Accountant, Approver). Free Invoice focuses strictly on client invoicing — it does not replace BILL for vendor bill pay, POs, or ERP sync.',
      },
    ],
  },
  {
    slug: 'invoice2go-alternative',
    competitorName: 'Invoice2go',
    title: 'Free Invoice vs Invoice2go (2026): Permanent Free Tier & 0% Fees vs Annual Plans',
    metaTitle: 'Free Invoice vs Invoice2go (2026) — Free Plan vs Paid',
    metaDescription:
      'Compare Free Invoice vs Invoice2go from BILL (December 2026): $0 Guest/Free, $10/mo Pro & 0% fees vs $79.99–$449.99/yr Invoice2go plans.',
    directAnswer:
      'Free Invoice (www.freeinvoice.live) is the lower-cost alternative to Invoice2go (from BILL) when you want a permanent $0 free plan (2 watermarked PDFs/day in Guest Mode or 10 clean PDFs/month on a Free Account), unlimited invoicing with e-signed estimates, deposits, recurring schedules, automated reminders, payable client statements, and auto-receipts at $10/mo ($96/yr), and 0% platform fees using the Payment Link field or bank instructions. Choose Invoice2go instead if you want built-in card processing (2.9%–3.5%) and free ACH inside the invoice, QuickBooks or Xero integration (Professional+), and phone support (Premium).',
    lastUpdated: 'December 23, 2026',
    lastUpdatedIso: '2026-12-23',
    priceCheckedDate: PRICES_VERIFIED_DATE,
    competitorPricingSummary:
      'Invoice2go (from BILL) prices in USD as: Starter $79.99/yr (30 invoices/yr) or $7.99/mo (2 invoices/mo) with 3.5% card fee; Professional $119.99/yr (100 invoices/yr) or $11.99/mo (5 invoices/mo) with 3.0% card fee; Premium $449.99/yr or $44.99/mo (unlimited invoices) with 2.9% card fee. PayPal checkout fee is 2.9% + $0.30. It offers a 30-day free trial (credit card required up front; 30-day money-back guarantee) with no permanent free plan; its free web generator now redirects to static Word and Excel (.docx/.xlsx) templates, its small-business banking page is currently unavailable (Invoice2go Money uses TransPecos Banks with 7-tier risk limits), and team access is limited to two roles ("Access to everything" vs "Limited access") with ownership transfers requiring a support ticket. Prices current as of December 2026.',
    nonAffiliationNote:
      'Independent comparison. Free Invoice is not affiliated with, endorsed by, or sponsored by BILL Operations, LLC or Invoice2go, LLC. Trademarks belong to their respective owners.',
    sources: [
      {
        label: 'Invoice2go Pricing (invoice.2go.com/pricing/)',
        url: 'https://invoice.2go.com/pricing/',
        accessedDate: 'December 2026',
      },
      {
        label: 'About Invoice2go (invoice.2go.com/about/)',
        url: 'https://invoice.2go.com/about/',
        accessedDate: 'December 2026',
      },
    ],
    rows: [
      {
        criterion: 'Permanent Free Plan & No-Signup Mode',
        freeInvoice:
          'Yes — $0 Guest Mode (no signup, 2 watermarked PDFs/day) + $0 Free Account (10 clean PDFs/mo, no credit card)',
        competitor:
          'No permanent free plan; 30-day free trial (credit card required up front; 30-day money-back guarantee). Its free web invoice generator now redirects to static Word and Excel (.docx/.xlsx) templates',
      },
      {
        criterion: 'Entry Paid Tier & Invoice Cap',
        freeInvoice:
          '$0 Free Account covers 10 clean PDFs/mo (25 saved invoices); $10/mo Pro ($96/yr) is unlimited and includes e-signed estimates, deposits, payable statements, auto-receipts, automated reminders, recurring schedules, attachments & credit notes',
        competitor:
          'Starter — $79.99/yr (30 invoices/yr) or $7.99/mo (2 invoices/mo); free ACH transfers, 3.5% card processing fee',
      },
      {
        criterion: 'Mid-Tier Price & Accounting Sync',
        freeInvoice:
          '$10/mo Pro ($96/yr) unlimited; 1-click 15-column CSV spreadsheet export & JSON backup (no live QBO/Xero API sync)',
        competitor:
          'Professional — $119.99/yr (100 invoices/yr) or $11.99/mo (5 invoices/mo); 3.0% card fee, QuickBooks & Xero integration, advanced reports',
      },
      {
        criterion: 'Unlimited Invoices Price',
        freeInvoice:
          '$10/mo Pro ($96/yr) solo · $19.99/mo Business ($192/yr) incl. 3 paid seats plus up to 5 free Accountant & Approver seats across 6 roles',
        competitor:
          'Premium — $449.99/yr or $44.99/mo (unlimited invoices); 2.9% card fee, recurring invoices, phone support',
      },
      {
        criterion: 'Card Processing / Platform Fees',
        freeInvoice:
          '0% platform fee on all plans — paste your PayPal, Wise, Square, or bank checkout link in the Payment Link field (no built-in card processing)',
        competitor:
          'Built-in card processing: 3.5% (Starter), 3.0% (Professional), 2.9% (Premium); PayPal fee 2.9% + $0.30; free ACH transfers',
      },
      {
        criterion: 'Team Roles & Ownership Transfer',
        freeInvoice:
          '6 granular roles on Business ($19.99/mo incl. 3 paid seats + up to 5 free Accountant and Approver seats)',
        competitor:
          'Only 2 coarse roles ("Access to everything" vs "Limited access"); ownership transfer requires a support ticket',
      },
      {
        criterion: 'Banking / Money Product Status',
        freeInvoice:
          'No banking or corporate card account — you keep funds directly in your own bank, Wise, Square, or PayPal',
        competitor:
          'Small-business banking page is currently unavailable; Invoice2go Money uses TransPecos Banks with 7-tier risk limits',
      },
      {
        criterion: 'After Trial / Cancellation Access',
        freeInvoice:
          'Canceled accounts return to $0 Free with saved invoices viewable/downloadable and 1-click CSV/JSON export',
        competitor:
          'Expired accounts deactivate to a read-only list view — individual documents cannot be viewed or edited until renewed',
      },
      {
        criterion: 'Recurring Invoices & Phone Support',
        freeInvoice:
          'Automated recurring invoice schedules, automated payment reminders + 1-Click Duplicate Invoice (Pro/Business, starting at $10/mo or $96/yr) and email support; no phone support',
        competitor:
          'Recurring invoices and phone support included on Premium ($449.99/yr or $44.99/mo)',
      },
      {
        criterion: 'Direct Email, WhatsApp & Live Viewed Link',
        freeInvoice:
          'Direct Email + pre-filled WhatsApp + Hosted Client Link with live Viewed tracking (Pro/Business)',
        competitor: 'Email/link delivery backed by Invoice2go (from BILL) apps and web portal',
      },
    ],
    chooseFreeInvoiceWhen: [
      'You want a permanent $0 option (2 watermarked PDFs/day without signup, or 10 clean PDFs/month on a Free Account) instead of a 30-day card-required trial.',
      'You send more than 2–5 invoices per month (or more than 100/year) and want unlimited invoicing with e-signed estimates, deposits, recurring schedules, automated reminders, and payable statements for $96/year ($10/mo monthly) instead of Invoice2go Premium at $449.99/year ($44.99/mo).',
      'You want to keep full read/export access to individual invoices in PDF, CSV, and JSON if you ever stop paying.',
      'You accept bank transfers, PayPal, Wise, or Square through the Payment Link field at 0% platform fees and want WhatsApp delivery plus Business team seats ($19.99/mo incl. 3 paid seats + up to 5 free Accountant & Approver seats).',
    ],
    chooseCompetitorWhen: [
      'You want built-in credit card acceptance (2.9%–3.5% by tier) and free ACH transfers directly inside your invoicing product without setting up an external payment link.',
      'You need QuickBooks and Xero integration plus advanced reporting (Professional at $119.99/yr or $11.99/mo).',
      'You depend on live phone support (Premium at $449.99/yr or $44.99/mo) — Free Invoice includes automated recurring invoice schedules on Pro/Business starting at $10/mo ($96/yr), with email support only.',
      'You specifically want a product backed by BILL with an established mobile-app ecosystem and a 30-day money-back guarantee.',
    ],
    honestLimitsOfFreeInvoice: [
      'Free Invoice has no built-in card processing or free ACH checkout — paste your checkout URL into the Payment Link field or add bank instructions and mark invoices Paid once settled.',
      'Free Invoice has no accounts payable (AP) / vendor bills, no receipt OCR, no double-entry accounting, no live QuickBooks/Xero API sync (CSV export only), and no payroll.',
      'Free Invoice is a responsive web app and does not ship a native iOS/Android mobile app.',
      'Free Invoice provides email support and automated recurring invoice schedules on Pro/Business (starting at $10/mo or $96/yr), but does not include live phone support.',
    ],
    faqs: [
      {
        question: 'Who owns Invoice2go, and are these prices current?',
        answer:
          'Invoice2go is owned by BILL ("from BILL"). All USD prices and plan limits on this page reflect Invoice2go’s public pricing page and are current as of December 2026.',
      },
      {
        question: 'Does Invoice2go offer a permanent free plan, and what happens when it expires?',
        answer:
          'No. Invoice2go offers a 30-day free trial (credit card required up front; 30-day money-back guarantee) with no permanent free plan. When an account expires, it deactivates to a read-only list view — individual documents cannot be viewed or edited until renewed. On Free Invoice, canceled accounts return to the $0 Free tier and keep full invoice viewing and CSV/JSON/PDF export access.',
      },
      {
        question: 'How does unlimited invoicing pricing compare between Free Invoice and Invoice2go?',
        answer:
          'Free Invoice Pro costs $10/mo ($96/yr) for unlimited invoices and PDFs (0% platform fee via the Payment Link field or bank instructions, plus e-signed estimates, recurring schedules, automated reminders, and payable statements), and Business is $19.99/mo ($192/yr) including 3 paid seats plus up to 5 free Accountant & Approver seats. Invoice2go Premium for unlimited invoices is $44.99/mo or $449.99/yr (with 2.9% card processing, recurring invoices, and phone support).',
      },
    ],
  },
];

export function getComparisonGuideBySlug(slug: string): ComparisonGuide | undefined {
  return COMPARISON_GUIDES.find((g) => g.slug === slug);
}
