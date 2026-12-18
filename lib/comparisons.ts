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
  rows: ComparisonRow[];
  chooseFreeInvoiceWhen: string[];
  chooseCompetitorWhen: string[];
  honestLimitsOfFreeInvoice: string[];
  faqs: ComparisonFaq[];
}

export const PRICES_VERIFIED_DATE = 'December 2026';
export const COMPARISONS_LAST_MODIFIED_ISO = '2026-12-18';

export const MARKET_ALTERNATIVES_TABLE: CompetitorSummary[] = [
  {
    id: 'free-invoice',
    name: 'Free Invoice (freeinvoice.live)',
    startingPrice: '$0 Guest & Free Account · $10/mo Pro ($8/mo yearly) · $19.99/mo Business (3 seats)',
    noSignupMode: 'Yes — Private Guest Mode (browser storage, 2 PDFs/day)',
    watermarkPolicy: 'Small footer watermark in Guest Mode; 0 watermarks on Free Account (10 PDFs/mo) & paid plans',
    teamPricing: '$19.99/mo incl. 3 seats (+$4.99/extra seat/mo; $4/seat yearly) with Owner/Admin/Member/Viewer roles',
    deliveryChannels: 'Server PDF, Hosted Client Link (Viewed tracking), Direct Email & WhatsApp (Pro/Business)',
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
    metaTitle: 'Free Invoice vs Wave (2026) — Best Wave Alternative Without Accounting Bloat',
    metaDescription:
      'Compare Free Invoice (freeinvoice.live) and Wave in 2026: $0 no-signup Guest Mode, $10/mo Pro vs $19/mo Wave Pro, WhatsApp delivery, and 3-seat Business teams.',
    directAnswer:
      'Free Invoice (www.freeinvoice.live) is the faster alternative to Wave when you want instant no-signup PDF invoicing, direct WhatsApp and email delivery, and $10/mo unlimited cloud billing without full accounting software. Choose Wave instead if you are a US or Canadian business that needs free double-entry bookkeeping and integrated payroll.',
    lastUpdated: 'December 18, 2026',
    lastUpdatedIso: '2026-12-18',
    priceCheckedDate: PRICES_VERIFIED_DATE,
    competitorPricingSummary:
      'Wave offers a $0 Starter plan (unlimited invoicing + manual bookkeeping) and a $19/mo ($190/yr) Pro plan for automated bank feeds, receipt capture, and reminders (verified December 2026).',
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
        freeInvoice: '$10/mo ($96/yr = $8/mo) — Unlimited PDFs, custom logos, 5 templates, Email & WhatsApp',
        competitor: '$19/mo ($190/yr) — Auto bank feeds, receipt scanning, reminders',
      },
      {
        criterion: 'Team Seats & Roles',
        freeInvoice: '$19.99/mo ($192/yr) incl. 3 seats (+$4.99/seat/mo); Owner, Admin, Member, Viewer',
        competitor: 'Collaborators available inside Pro / accounting workspace (no lightweight $4.99/seat tier)',
      },
      {
        criterion: 'Direct WhatsApp + Hosted Client Link',
        freeInvoice: 'Yes — pre-filled WhatsApp message + hosted link with live Viewed status (Pro/Business)',
        competitor: 'No native WhatsApp invoice dispatch (email & web link only)',
      },
      {
        criterion: 'Global Multi-Currency & Languages',
        freeInvoice: 'All major currencies + 4 invoice languages (EN, ES, FR, DE); worldwide availability',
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
      'You operate outside the US/Canada or bill international clients in multiple currencies and languages.',
      'Your clients respond faster on WhatsApp than email and you want instant Viewed-status tracking.',
      'You want a clean $10/mo Pro plan or $19.99/mo 3-seat Business workspace (with read-only Accountant Viewer access) instead of paying $19/mo for bookkeeping modules you do not use.',
    ],
    chooseCompetitorWhen: [
      'You are based in the US or Canada and want free double-entry bookkeeping, profit-and-loss statements, and bank reconciliation in the same login.',
      'You want built-in credit card / ACH checkout hosted directly by Wave (2.9% + $0.60 per card transaction) rather than pasting your own Stripe, PayPal, or wire payment link.',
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
          'No. Free Invoice charges 0% transaction fees. You add your own Stripe payment link, PayPal.me link, Wise/IBAN bank transfer details, or UPI details directly onto the invoice and keep 100% of what your payment processor settles.',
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
    metaTitle: 'Free Invoice vs Invoice Simple (2026) — Save 54% on Unlimited Invoices',
    metaDescription:
      'Compare Free Invoice and Invoice Simple in 2026: $10/mo unlimited Pro vs $21.99/mo Invoice Simple Premium, $0 10-PDF Free Account vs 3-invoice Essentials cap.',
    directAnswer:
      'Free Invoice (www.freeinvoice.live) gives freelancers 10 watermark-free PDFs per month for $0 and unlimited invoices for $10/mo ($8/mo billed yearly) — less than half the ~$21.99/mo Invoice Simple charges for unlimited invoicing. Choose Invoice Simple instead if you rely heavily on native iOS/Android mobile estimate signatures in the field.',
    lastUpdated: 'December 18, 2026',
    lastUpdatedIso: '2026-12-18',
    priceCheckedDate: PRICES_VERIFIED_DATE,
    competitorPricingSummary:
      'Invoice Simple prices by monthly invoice cap: Essentials ~$6.99/mo (3 invoices/mo), Plus ~$14.99/mo (10 invoices/mo), and Premium ~$21.99/mo for unlimited invoices (verified December 2026).',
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
        freeInvoice: '$10 / month ($96/yr = $8/mo on Pro)',
        competitor: '~$21.99 / month (Premium plan)',
      },
      {
        criterion: 'Multi-User Agency Plan',
        freeInvoice: '$19.99/mo ($192/yr) incl. 3 team seats + role permissions (Viewer for accountants)',
        competitor: 'Primarily single-user contractor workflow',
      },
      {
        criterion: 'Direct Email & WhatsApp Sending',
        freeInvoice: 'Yes — Direct Resend email with PDF attachment + WhatsApp share + Viewed tracking',
        competitor: 'Email & share link via mobile/web app',
      },
      {
        criterion: 'Native iOS/Android Offline Field App & Signatures',
        freeInvoice: 'Responsive mobile web app (no App Store download required; no mobile estimate e-signature)',
        competitor: 'Yes — dedicated iOS & Android apps with client signature capture on estimates',
      },
    ],
    chooseFreeInvoiceWhen: [
      'You send up to 10 invoices per month and want a permanent $0 watermark-free account instead of paying ~$14.99/mo.',
      'You send more than 10 invoices per month and want unlimited PDFs, logos, 5 templates, Email, and WhatsApp for $10/mo ($8/mo yearly) instead of ~$21.99/mo.',
      'You prefer working fast on desktop or mobile web without installing an app or hitting strict 3-invoice/month caps.',
      'You have a small team (2–10+ people) and need shared workspaces with Owner, Admin, Member, and read-only Viewer roles.',
    ],
    chooseCompetitorWhen: [
      'You are a field contractor (plumber, landscaper, handyman) who wants a native iOS/Android app to collect customer signatures on-site and convert estimates to invoices offline.',
      'You want built-in mobile receipt photo scanning for expenses inside the same app.',
    ],
    honestLimitsOfFreeInvoice: [
      'Free Invoice is a responsive web app rather than a native iOS/Android App Store binary.',
      'Free Invoice focuses on invoicing and does not include receipt photo OCR or on-device stylus signature capture.',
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
    metaTitle: 'Free Invoice vs Zoho Invoice (2026) — No-Signup, Zero-Branding Alternative',
    metaDescription:
      'Compare Free Invoice and Zoho Invoice in 2026: instant no-signup Guest Mode, zero Zoho branding on Free Cloud accounts, WhatsApp sending, and clean JSON ownership.',
    directAnswer:
      'Free Invoice (www.freeinvoice.live) is the cleaner alternative to Zoho Invoice when you want instant no-signup invoicing, zero third-party branding on your free account PDFs, and direct WhatsApp delivery without entering the Zoho ecosystem. Choose Zoho Invoice instead if you already use Zoho CRM/Books and want a free structured client portal for up to ~500 invoices per year.',
    lastUpdated: 'December 18, 2026',
    lastUpdatedIso: '2026-12-18',
    priceCheckedDate: PRICES_VERIFIED_DATE,
    competitorPricingSummary:
      'Zoho Invoice is $0 free (subject to annual caps around ~500 invoices/year, ~2–3 users, and "Powered by Zoho Invoice" footer branding, with Zoho Books/Billing as paid upgrade paths; verified December 2026).',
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
        freeInvoice: '$10/mo Pro ($8/mo yearly) — unlimited invoices, clients, custom logos, Email & WhatsApp',
        competitor: 'Free up to annual fair-use limits (~500/yr); scaling moves to Zoho Books / Zoho Billing',
      },
      {
        criterion: 'Team Seats & Accountant Access',
        freeInvoice: '$19.99/mo Business includes 3 seats (+$4.99/extra seat) with Owner/Admin/Member/Viewer roles',
        competitor: 'Free includes up to 2–3 users; larger teams migrate to paid Zoho suites',
      },
      {
        criterion: 'Inactive Account Data Safety',
        freeInvoice: 'Drafts exportable as 1-click JSON anytime; canceled accounts keep read-only archive access',
        competitor: 'Inactive free organizations risk deletion after 180+ days of inactivity',
      },
      {
        criterion: 'Time Tracking, Quotes & CRM Ecosystem',
        freeInvoice: 'Focused invoice builder, client/item library, Hosted Client Links & delivery tracking',
        competitor: 'Yes — includes quotes, timesheets, expense logging, and native Zoho CRM sync',
      },
    ],
    chooseFreeInvoiceWhen: [
      'You want to create a clean invoice in 60 seconds without signing up for a full enterprise Zoho account.',
      'You want completely unbranded, watermark-free PDFs on a $0 Free Account (up to 10/month) without "Powered by" footers.',
      'You prefer a calm, clutter-free interface with direct WhatsApp + Email delivery and live Viewed tracking.',
      'You want 1-click JSON portability and privacy-first browser mode for confidential client work.',
    ],
    chooseCompetitorWhen: [
      'You already run Zoho CRM, Zoho Books, or Zoho Projects and want tight native integration.',
      'You send 20–40 invoices/month on a $0 budget and do not mind Zoho branding or Zoho onboarding.',
      'You need built-in timesheet timers and multi-stage quote-to-invoice approvals.',
    ],
    honestLimitsOfFreeInvoice: [
      'Free Cloud Accounts cap watermark-free PDFs at 10/month (Zoho Invoice allows higher free annual volume in exchange for mandatory Zoho signup and branding).',
      'Free Invoice does not include timesheet tracking, multi-stage quotes, or a CRM suite.',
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
    metaTitle: 'Free Invoice vs FreshBooks (2026) — Save $150–$500/yr on Client Billing',
    metaDescription:
      'Compare Free Invoice and FreshBooks in 2026: unlimited clients for $10/mo vs FreshBooks Lite ($23/mo, 5-client cap) and $19.99/mo 3-seat Business vs +$11/mo per FreshBooks user.',
    directAnswer:
      'Free Invoice (www.freeinvoice.live) replaces FreshBooks for freelancers and agencies who only need fast, branded invoicing and team billing — offering unlimited clients at $10/mo (vs FreshBooks Lite at ~$23/mo capped at 5 clients) and 3 team seats for $19.99/mo (vs ~$45–$65+/mo on FreshBooks). Choose FreshBooks instead if you need full double-entry accounting, bank feeds, and time-tracked project profitability.',
    lastUpdated: 'December 18, 2026',
    lastUpdatedIso: '2026-12-18',
    priceCheckedDate: PRICES_VERIFIED_DATE,
    competitorPricingSummary:
      'FreshBooks standard list pricing starts at ~$23/mo for Lite (capped at 5 billable clients, 1 user), ~$43/mo for Plus (50 clients), and ~$70/mo for Premium (unlimited clients), plus ~$11/mo per additional team member (verified December 2026).',
    rows: [
      {
        criterion: 'Free Forever Option',
        freeInvoice: 'Yes — $0 Guest Mode (no signup) & $0 Free Account (10 clean PDFs/mo)',
        competitor: 'No free tier (short trial or introductory promo only)',
      },
      {
        criterion: 'Cost for Unlimited Billable Clients',
        freeInvoice: '$10/mo Pro ($96/yr = $8/mo)',
        competitor: '~$70/mo Premium (Lite caps at 5 clients; Plus caps at 50 clients)',
      },
      {
        criterion: '3-Person Agency Team Cost / Month',
        freeInvoice: '$19.99/mo ($192/yr = $16/mo) — 3 seats included',
        competitor: '~$45/mo (Lite + 2 users @ $11) to ~$65+/mo (Plus + 2 users)',
      },
      {
        criterion: 'Extra Team Seat Cost',
        freeInvoice: '$4.99/seat/mo ($4/seat/mo billed yearly)',
        competitor: '~$11/seat/mo',
      },
      {
        criterion: 'WhatsApp Invoice Delivery & Live Viewed Link',
        freeInvoice: 'Yes — Hosted Client Link + Direct Email & WhatsApp (Pro/Business)',
        competitor: 'Email & client portal (no native WhatsApp dispatch)',
      },
      {
        criterion: 'Double-Entry Accounting, Time Tracking & Bank Feeds',
        freeInvoice: 'No — focused invoicing + read-only Accountant Viewer seat',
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
      'Payments are accepted via your own payment link (Stripe Payment Link, PayPal, bank/IBAN wire) rather than a built-in merchant processor.',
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
          'Yes. The Business plan ($19.99/month, 3 seats included) includes a dedicated read-only Viewer role built specifically for accountants and finance reviewers.',
      },
    ],
  },
];

export function getComparisonGuideBySlug(slug: string): ComparisonGuide | undefined {
  return COMPARISON_GUIDES.find((g) => g.slug === slug);
}
