export interface ToolPresetLineItem {
  id: string;
  description: string;
  quantity: number;
  rate: number;
}

export interface ToolPresetFaq {
  question: string;
  answer: string;
}

export interface ToolPreset {
  slug: string;
  category: string;
  title: string;
  shortDescription: string;
  metaTitle: string;
  metaDescription: string;
  h1: string;
  directAnswer: string;
  documentLabel: string;
  numberLabel: string;
  numberPrefix: string;
  fromHeading: string;
  toHeading: string;
  dateLabel: string;
  secondaryDateLabel: string;
  defaultSecondaryDateOffsetDays: number;
  totalLabel: string;
  defaultCurrency: string;
  defaultTaxRate: number;
  defaultBusinessName: string;
  defaultBusinessAddress: string;
  defaultRecipientName: string;
  defaultRecipientAddress: string;
  defaultNotes: string;
  defaultTerms: string;
  sampleLines: ToolPresetLineItem[];
  tips: string[];
  faqs: ToolPresetFaq[];
  lastUpdatedIso: '2026-12-23';
}

export const TOOL_PRESETS_LAST_MODIFIED_ISO = '2026-12-23';

export const TOOL_PRESETS: ToolPreset[] = [
  {
    slug: 'invoice-generator-construction',
    category: 'Trades & Contracting',
    title: 'Construction & Contractor Invoice Generator',
    shortDescription:
      'Itemize labor, materials, permits, and progress draws with instant tax math and print-ready PDF output.',
    metaTitle: 'Free Construction & Contractor Invoice Generator | Free Invoice',
    metaDescription:
      'Create a construction or contractor invoice online with no signup. Itemize labor, materials, permits, and tax, then print or save as PDF immediately.',
    h1: 'Free Construction & Contractor Invoice Generator',
    directAnswer:
      'Build an itemized construction or contractor invoice right in your browser with zero signup required. Edit labor, materials, tax, notes, and job-site addresses below, then click Print / Save as PDF for a clean copy you can send to homeowners or general contractors immediately.',
    documentLabel: 'INVOICE',
    numberLabel: 'Invoice #',
    numberPrefix: 'CON-',
    fromHeading: 'Contractor / Business',
    toHeading: 'Bill To (Client / Owner)',
    dateLabel: 'Issue Date',
    secondaryDateLabel: 'Due Date',
    defaultSecondaryDateOffsetDays: 15,
    totalLabel: 'Total Due',
    defaultCurrency: 'USD',
    defaultTaxRate: 8,
    defaultBusinessName: 'Northside Builders LLC',
    defaultBusinessAddress: '412 Oak Ridge Rd, Suite 2B\nColumbus, OH 43215\nLicense #GC-88412',
    defaultRecipientName: 'Harborview Properties',
    defaultRecipientAddress: '1900 Riverfront Blvd\nColumbus, OH 43222\nJob Site: Unit 4 Kitchen Remodel',
    defaultNotes:
      'Thank you for your business. Reference the invoice number on checks or bank transfers. Materials remain property of contractor until paid in full.',
    defaultTerms:
      'Net 15 days. Approved change orders are billed separately upon completion. Workmanship carries a 12-month limited labor warranty.',
    sampleLines: [
      {
        id: 'con-1',
        description: 'Demolition, debris haul-off & site protection (labor)',
        quantity: 12,
        rate: 85,
      },
      {
        id: 'con-2',
        description: 'Framing lumber, drywall & fastener package (materials)',
        quantity: 1,
        rate: 1640,
      },
      {
        id: 'con-3',
        description: 'Cabinet installation & trim carpentry',
        quantity: 16,
        rate: 95,
      },
    ],
    tips: [
      'Separate labor hours from materials so clients and lenders can verify taxable versus exempt lines quickly.',
      'Include your contractor license number and physical job-site address on every progress draw or final invoice.',
      'Reference signed change-order numbers inside line-item descriptions to avoid payment delays during closeout.',
      'Note retainage percentages or deposit credits clearly in the notes block before submitting the final draw.',
    ],
    faqs: [
      {
        question: 'Is this construction invoice generator free without creating an account?',
        answer:
          'Yes. Everything in this builder runs locally inside your browser with zero login required, and you can print or save a clean PDF immediately using the browser print dialog.',
      },
      {
        question: 'Can I bill both hourly labor and flat-rate materials on the same invoice?',
        answer:
          'Yes. Add as many line items as you need — enter hours and hourly rate for labor lines, and quantity 1 with the total package price for materials, permits, or equipment rentals.',
      },
      {
        question: 'How do I save client profiles or send contractor invoices by Email and WhatsApp?',
        answer:
          'Use the Open Full Invoice Builder button below to move into Free Invoice, where you can store repeat clients, manage saved invoices, and send invoices by Email or WhatsApp on Pro.',
      },
    ],
    lastUpdatedIso: '2026-12-23',
  },
  {
    slug: 'invoice-generator-freelancer',
    category: 'Independent Work',
    title: 'Freelance Invoice Generator',
    shortDescription:
      'Bill hourly work, project milestones, or monthly retainers cleanly in minutes with zero signup.',
    metaTitle: 'Free Freelance Invoice Generator (No Signup PDF) | Free Invoice',
    metaDescription:
      'Generate a clean freelance invoice in seconds with no account required. Edit hours, project fees, currency, and tax, then print or save directly as PDF.',
    h1: 'Free Freelance Invoice Generator',
    directAnswer:
      'Draft a crisp freelance invoice in seconds with zero account creation or hidden fees. Customize your name, client address, hourly or fixed deliverables, currency, and payment notes below, then print or save a clean PDF straight from your browser.',
    documentLabel: 'INVOICE',
    numberLabel: 'Invoice #',
    numberPrefix: 'FRL-',
    fromHeading: 'From (Freelancer)',
    toHeading: 'Bill To (Client)',
    dateLabel: 'Invoice Date',
    secondaryDateLabel: 'Due Date',
    defaultSecondaryDateOffsetDays: 14,
    totalLabel: 'Balance Due',
    defaultCurrency: 'USD',
    defaultTaxRate: 0,
    defaultBusinessName: 'Maya Patel Design Studio',
    defaultBusinessAddress: '218 Mercer Ave, Apt 4C\nBrooklyn, NY 11215\nmaya@example.com',
    defaultRecipientName: 'Cedarline Software Inc.',
    defaultRecipientAddress: '750 Market St, Floor 6\nSan Francisco, CA 94102\nAttn: Accounts Payable',
    defaultNotes:
      'Payment preferred via ACH or bank transfer. Please include the invoice number in your payment memo so I can reconcile quickly.',
    defaultTerms:
      'Net 14 days from invoice date. Revisions beyond the agreed project scope are billed at the standard hourly rate listed above.',
    sampleLines: [
      {
        id: 'frl-1',
        description: 'Product UI redesign — homepage & pricing flow (fixed milestone)',
        quantity: 1,
        rate: 2200,
      },
      {
        id: 'frl-2',
        description: 'Design system component cleanup & handoff notes (hours)',
        quantity: 8,
        rate: 110,
      },
      {
        id: 'frl-3',
        description: 'Responsive QA review & developer walkthrough (hours)',
        quantity: 3,
        rate: 110,
      },
    ],
    tips: [
      'Always list the exact deliverable name and billing period (for example, "December 2026 Retainer") to speed up client approval.',
      'Use sequential invoice numbers such as FRL-1001, FRL-1002 so your year-end tax summary stays tidy and gap-free.',
      'State your preferred payment method and deadline right below the line items rather than burying them in long paragraphs.',
      'Switch the currency dropdown above before sending international invoices so totals format correctly for overseas clients.',
    ],
    faqs: [
      {
        question: 'Does this freelance invoice generator send my client data to a server?',
        answer:
          'No. This page runs strictly in local browser state with zero network calls or sign-up wall. Your business and client details stay on your device when you print or save to PDF.',
      },
      {
        question: 'What tax rate should freelancers enter?',
        answer:
          'Leave tax at 0% if your jurisdiction does not require sales tax, GST, or VAT on your services. If tax applies, enter your local percentage and totals update automatically.',
      },
      {
        question: 'Can I save recurring retainers and track when clients view my invoice?',
        answer:
          'Yes — click Open Full Invoice Builder to use Free Invoice with saved client lists, reusable line items, duplicate-invoice workflows, and hosted links on paid plans.',
      },
    ],
    lastUpdatedIso: '2026-12-23',
  },
  {
    slug: 'invoice-generator-consultant',
    category: 'Advisory & Services',
    title: 'Consulting Invoice Generator',
    shortDescription:
      'Create executive-ready consulting invoices for advisory retainers, workshops, and project sprints.',
    metaTitle: 'Free Consulting Invoice Generator (PDF Maker) | Free Invoice',
    metaDescription:
      'Build a polished consulting invoice online with zero signup. Bill retainers, workshops, or day rates with multi-currency formatting and 1-click PDF print.',
    h1: 'Free Consulting Invoice Generator',
    directAnswer:
      'Create a structured consulting invoice for advisory retainers, strategy workshops, or day-rate engagements without creating an account. Enter your firm details, client billing department, line items, and payment terms below, then print or save directly as PDF.',
    documentLabel: 'INVOICE',
    numberLabel: 'Invoice #',
    numberPrefix: 'CST-',
    fromHeading: 'Consultant / Advisory Firm',
    toHeading: 'Client / Organization',
    dateLabel: 'Invoice Date',
    secondaryDateLabel: 'Due Date',
    defaultSecondaryDateOffsetDays: 30,
    totalLabel: 'Total Due',
    defaultCurrency: 'USD',
    defaultTaxRate: 0,
    defaultBusinessName: 'Alder Advisory Group',
    defaultBusinessAddress: '101 Federal St, Suite 1400\nBoston, MA 02110\nTIN: 04-3918274',
    defaultRecipientName: 'Meridian Logistics Corp.',
    defaultRecipientAddress: '3200 Peachtree Rd NE\nAtlanta, GA 30305\nAttn: Finance & AP (PO #M-4402)',
    defaultNotes:
      'Please remit funds to the corporate account on file and reference both the invoice number and PO number on the remittance advice.',
    defaultTerms:
      'Net 30 days. Out-of-pocket travel expenses are billed at cost with receipts attached upon request.',
    sampleLines: [
      {
        id: 'cst-1',
        description: 'Monthly operations advisory retainer (December 2026)',
        quantity: 1,
        rate: 4500,
      },
      {
        id: 'cst-2',
        description: 'Executive planning workshop facilitation (day rate)',
        quantity: 2,
        rate: 1650,
      },
      {
        id: 'cst-3',
        description: 'Stakeholder interviews & KPI diagnostic readout (hours)',
        quantity: 6,
        rate: 225,
      },
    ],
    tips: [
      'Include the client purchase order (PO) number and finance contact name in the Bill To block to pass corporate AP intake on the first try.',
      'Bill retainers on the same calendar day each month and explicitly state the service period covered.',
      'Break out workshops, advisory days, and reimbursable travel separately so budget owners can code expenses accurately.',
      'Offer Net 15 or Net 30 terms in the Terms box and include an email or bank reference note for fast reconciliation.',
    ],
    faqs: [
      {
        question: 'Can I include a purchase order number on a consulting invoice?',
        answer:
          'Yes. Place the client PO number and AP contact right inside the Client / Organization address box or inside Notes so corporate accounting teams can match it immediately.',
      },
      {
        question: 'Which currencies are supported in this consulting invoice maker?',
        answer:
          'You can select from 18 ISO currencies including USD, EUR, GBP, CAD, AUD, INR, CHF, SGD, JPY, and Nordic currencies with live locale-aware formatting.',
      },
      {
        question: 'How do I archive consulting invoices for my accountant or team?',
        answer:
          'Open the full Free Invoice builder to store cloud invoices, export CSV ledgers and JSON backups, and invite team members or accountants on the Business plan.',
      },
    ],
    lastUpdatedIso: '2026-12-23',
  },
  {
    slug: 'invoice-generator-auto-repair',
    category: 'Automotive & Repair',
    title: 'Auto Repair Invoice Generator',
    shortDescription:
      'Break down parts, diagnostic fees, shop labor hours, and sales tax on a crisp customer receipt.',
    metaTitle: 'Free Auto Repair Invoice Generator (Parts & Labor) | Free Invoice',
    metaDescription:
      'Create a clean auto repair invoice with parts, labor hours, diagnostics, and tax math. Zero signup required — edit in browser and print or save as PDF.',
    h1: 'Free Auto Repair Invoice Generator',
    directAnswer:
      'Generate a clear auto repair invoice separating shop labor, replacement parts, diagnostic checks, and tax with no account required. Record vehicle details in the client or notes field below, then print a tidy copy for the customer glove box or save as PDF.',
    documentLabel: 'INVOICE',
    numberLabel: 'Repair Order #',
    numberPrefix: 'AUTO-',
    fromHeading: 'Repair Shop / Mechanic',
    toHeading: 'Customer / Vehicle Owner',
    dateLabel: 'Service Date',
    secondaryDateLabel: 'Due Date',
    defaultSecondaryDateOffsetDays: 0,
    totalLabel: 'Total Due',
    defaultCurrency: 'USD',
    defaultTaxRate: 7.5,
    defaultBusinessName: 'Westside Auto Service',
    defaultBusinessAddress: '845 Industrial Pkwy\nAustin, TX 78745\nPhone: (512) 555-0148',
    defaultRecipientName: 'Jordan Ramirez',
    defaultRecipientAddress: '214 Willow Creek Dr\nAustin, TX 78704\nVehicle: 2021 Honda Civic · 48,320 mi',
    defaultNotes:
      'Thank you for choosing Westside Auto Service. All replaced parts are available for inspection upon vehicle pickup unless declined.',
    defaultTerms:
      'Payment due upon vehicle pickup. Parts and labor are covered by a 12-month / 12,000-mile limited shop warranty from the service date.',
    sampleLines: [
      {
        id: 'auto-1',
        description: 'OBD-II diagnostic inspection & brake system check',
        quantity: 1,
        rate: 95,
      },
      {
        id: 'auto-2',
        description: 'Front ceramic brake pads & coated rotor set (parts)',
        quantity: 1,
        rate: 285,
      },
      {
        id: 'auto-3',
        description: 'Front brake replacement & road test (labor hours)',
        quantity: 2,
        rate: 120,
      },
    ],
    tips: [
      'Always log vehicle year, make, model, and odometer mileage in the customer address or notes field for warranty records.',
      'Separate parts from labor charges cleanly so customers understand the breakdown and local sales tax rules remain transparent.',
      'Add warranty duration (for example, 12 months / 12,000 miles) in the Terms box to prevent misunderstandings later.',
      'For diagnostic-only visits, list recommended future repairs inside Notes with zero dollar charge on the line-item table.',
    ],
    faqs: [
      {
        question: 'Can I list vehicle make, model, and mileage on the repair invoice?',
        answer:
          'Yes. Enter vehicle details, license plate, or VIN directly in the Customer / Vehicle Owner address box or inside Notes so they appear cleanly on the printed PDF.',
      },
      {
        question: 'Can independent mobile mechanics use this tool on a phone?',
        answer:
          'Yes. The editor adapts to mobile screens, lets you update parts and labor quickly with zero login, and prints or saves directly via your mobile browser PDF option.',
      },
      {
        question: 'How do I email or WhatsApp a repair invoice to a customer before pickup?',
        answer:
          'Click Open Full Invoice Builder below to switch into Free Invoice, where you can store customers, save repeat service items, and share invoices via Email or WhatsApp on Pro.',
      },
    ],
    lastUpdatedIso: '2026-12-23',
  },
  {
    slug: 'receipt-generator',
    category: 'Payment Proof',
    title: 'Free Payment Receipt Generator',
    shortDescription:
      'Issue clear, printable payment receipts confirming funds received, itemized items, tax, and paid totals.',
    metaTitle: 'Free Payment Receipt Generator (Printable PDF) | Free Invoice',
    metaDescription:
      'Create a printable payment receipt online with zero signup. Confirm amounts received, item details, tax, and payment method, then print or save as PDF.',
    h1: 'Free Payment Receipt Generator',
    directAnswer:
      'Issue an itemized payment receipt in seconds with zero account required. Fill in who received payment, who paid, each line item, tax, and how payment was settled inside Notes, then click Print / Save as PDF to give your customer immediate proof of payment.',
    documentLabel: 'PAYMENT RECEIPT',
    numberLabel: 'Receipt #',
    numberPrefix: 'RCP-',
    fromHeading: 'Received By (Seller)',
    toHeading: 'Received From (Payer)',
    dateLabel: 'Payment Date',
    secondaryDateLabel: 'Invoice / Ref Date',
    defaultSecondaryDateOffsetDays: 0,
    totalLabel: 'Amount Paid',
    defaultCurrency: 'USD',
    defaultTaxRate: 0,
    defaultBusinessName: 'Brightleaf Coaching LLC',
    defaultBusinessAddress: '620 Pine St, Suite 310\nSeattle, WA 98101\nreceipts@example.com',
    defaultRecipientName: 'Taylor Brooks',
    defaultRecipientAddress: '1440 Cedar Ave\nPortland, OR 97209\nRef: Invoice #INV-2026-118',
    defaultNotes:
      'Paid in full via bank transfer (Ref #TR-88340). Please retain this receipt for your business expense or tax deduction records.',
    defaultTerms:
      'This document confirms payment received on the date listed above. No balance remains due for the itemized items.',
    sampleLines: [
      {
        id: 'rcp-1',
        description: 'Leadership coaching session package (4 x 60 min)',
        quantity: 1,
        rate: 800,
      },
      {
        id: 'rcp-2',
        description: 'Printed assessment workbook & prep materials',
        quantity: 1,
        rate: 65,
      },
    ],
    tips: [
      'State the payment method and transaction reference number in Notes so both sides can match bank statements later.',
      'Reference the original invoice number in the payer block whenever you issue a receipt for a previously billed invoice.',
      'Double-check the payment date matches when funds actually cleared or were handed over, especially near year-end.',
      'Keep numbered receipts in sequence (RCP-1001, RCP-1002) for fast bookkeeping and expense audits.',
    ],
    faqs: [
      {
        question: 'What is the difference between an invoice and a payment receipt?',
        answer:
          'An invoice requests payment before money changes hands and shows a Balance Due. A payment receipt is issued after payment settles to prove the Amount Paid and confirm no balance remains.',
      },
      {
        question: 'Is this receipt generator really free with no login wall?',
        answer:
          'Yes. Edit every line item and print or save as PDF straight from this page with zero account creation, zero server upload, and zero surprise fees.',
      },
      {
        question: 'Can I save numbered receipts in the cloud for future audits?',
        answer:
          'Yes. Click Open Full Invoice Builder below to access Free Invoice, where you can store documents in a cloud workspace and export CSV ledgers and JSON backups anytime.',
      },
    ],
    lastUpdatedIso: '2026-12-23',
  },
  {
    slug: 'purchase-order-generator',
    category: 'Procurement & Orders',
    title: 'Free Purchase Order Generator',
    shortDescription:
      'Draft formal purchase orders for suppliers with item quantities, unit prices, delivery dates, and terms.',
    metaTitle: 'Free Purchase Order Generator (No Signup PDF) | Free Invoice',
    metaDescription:
      'Create a professional purchase order (PO) online for free with no signup. Add buyer, vendor, delivery date, quantities, and unit costs, then print as PDF.',
    h1: 'Free Purchase Order Generator',
    directAnswer:
      'Draft a clear purchase order (PO) for any supplier or vendor without signing up for procurement software. Enter buyer and vendor details, expected delivery date, SKU quantities, unit costs, and shipping instructions below, then print or save a clean PO as PDF.',
    documentLabel: 'PURCHASE ORDER',
    numberLabel: 'PO #',
    numberPrefix: 'PO-',
    fromHeading: 'Buyer / Ordered By',
    toHeading: 'Vendor / Supplier',
    dateLabel: 'Order Date',
    secondaryDateLabel: 'Delivery Date',
    defaultSecondaryDateOffsetDays: 14,
    totalLabel: 'Order Total',
    defaultCurrency: 'USD',
    defaultTaxRate: 6,
    defaultBusinessName: 'Harbor Goods Co.',
    defaultBusinessAddress: '310 Dockside Way, Warehouse B\nSavannah, GA 31401\nShip To: Receiving Bay 2',
    defaultRecipientName: 'Keystone Packaging Supply',
    defaultRecipientAddress: '1180 Commerce Blvd\nCharlotte, NC 28208\nAttn: Order Desk',
    defaultNotes:
      'Please quote the PO number on all packing slips, shipping labels, and supplier invoices. Notify buyer before substituting any item.',
    defaultTerms:
      'FOB destination. Quantities exceeding this purchase order require written approval prior to shipment. Net 30 from verified delivery.',
    sampleLines: [
      {
        id: 'po-1',
        description: '12x9x4 corrugated mailer boxes — kraft (cases of 50)',
        quantity: 20,
        rate: 38,
      },
      {
        id: 'po-2',
        description: 'Custom printed kraft packing tape — 2 in x 110 yd rolls',
        quantity: 36,
        rate: 6.5,
      },
      {
        id: 'po-3',
        description: 'Void-fill paper rolls — 30 lb recycled kraft',
        quantity: 6,
        rate: 44,
      },
    ],
    tips: [
      'Specify exact unit sizes (such as "cases of 50" or "rolls") in each description so suppliers ship the right pack quantity.',
      'Include the exact receiving address, loading bay, and target delivery date directly on the purchase order.',
      'Require vendors to print your PO number on both packing slips and final invoices to simplify three-way matching.',
      'Use unique sequential PO numbers (for example, PO-2026-101) so purchasing and accounting stay aligned on open commitments.',
    ],
    faqs: [
      {
        question: 'Is a purchase order the same as an invoice?',
        answer:
          'No. A buyer sends a purchase order (PO) to authorize an order and lock in quantities and pricing. The vendor later sends an invoice requesting payment referencing that PO number.',
      },
      {
        question: 'Can I customize tax and currency on my purchase order?',
        answer:
          'Yes. Change the currency across 18 built-in ISO codes and adjust the tax rate percentage (or set 0% for wholesale resale orders) with live formatted totals.',
      },
      {
        question: 'Do my supplier or order details leave my browser?',
        answer:
          'No. This free PO generator works strictly in local browser state with zero signup and zero network requests; printing or saving as PDF runs entirely on your device.',
      },
    ],
    lastUpdatedIso: '2026-12-23',
  },
];

export function getToolPresetBySlug(slug: string): ToolPreset | undefined {
  return TOOL_PRESETS.find((preset) => preset.slug === slug);
}
