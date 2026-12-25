import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  char,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// ============================================================================
// JSONB Snapshot Types (frozen at invoice save/send time)
// ============================================================================
export interface ClientSnapshot {
  name: string;
  company?: string;
  email?: string;
  phone?: string;
  taxId?: string;
  address: string;
}

export interface ReminderConfig {
  /** Sorted unique integer day offsets relative to due date (e.g. [-3, 1, 7, 14]). */
  offsets: number[];
  /** Optional custom email subject override. */
  subjectTemplate?: string;
  /** Optional custom email body intro override. */
  bodyTemplate?: string;
}

export interface IssuerSnapshot {
  name: string;
  ownerName: string;
  email: string;
  phone: string;
  website: string;
  address: string;
  taxId?: string;
  // shortcut: stored in existing issuerSnapshot jsonb for zero-migration prod safety; promote to columns in next planned DB migration.
  documentType?: 'invoice' | 'quote' | 'estimate' | 'receipt';
  serviceDate?: string;
  reverseCharge?: boolean;
  smallBusinessExempt?: boolean;
  secondaryTaxLabel?: string;
  secondaryTaxRate?: number;
}

// ============================================================================
// 1. BETTER AUTH CORE + ORGANIZATION TABLES
// ============================================================================
export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  /** Linked Clerk user ID (user_...) when Clerk authentication is enabled. */
  clerkUserId: text('clerk_user_id').unique(),
  /** Persisted active organization for multi-workspace switching (Clerk & Better Auth). */
  activeOrganizationId: text('active_organization_id'),
  /** Enforces strictly ONE 7-day Pro/Business trial per user account. input: false in Better Auth. */
  trialClaimedAt: timestamp('trial_claimed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const session = pgTable(
  'session',
  {
    id: text('id').primaryKey(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    token: text('token').notNull().unique(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    activeOrganizationId: text('active_organization_id'),
  },
  (t) => [index('session_user_id_idx').on(t.userId)]
);

export const account = pgTable(
  'account',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
    scope: text('scope'),
    password: text('password'), // Always NULL (passwordless app)
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('account_user_id_idx').on(t.userId)]
);

export const verification = pgTable(
  'verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
  },
  (t) => [index('verification_identifier_idx').on(t.identifier)]
);

export const organization = pgTable('organization', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  logo: text('logo'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  metadata: text('metadata'),
  // --- Custom SaaS columns (all input: false in Better Auth org plugin) ---
  type: text('type', { enum: ['personal', 'team'] }).notNull().default('personal'),
  plan: text('plan', { enum: ['free', 'pro', 'business'] }).notNull().default('free'),
  subscriptionStatus: text('subscription_status', {
    enum: ['active', 'trialing', 'past_due', 'canceled'],
  })
    .notNull()
    .default('active'),
  trialEndsAt: timestamp('trial_ends_at', { withTimezone: true }),
  gracePeriodEndsAt: timestamp('grace_period_ends_at', { withTimezone: true }),
  seatsPurchased: integer('seats_purchased').notNull().default(1),
  billingProvider: text('billing_provider'), // 'dodo' | 'paddle' | null
  billingInterval: text('billing_interval', { enum: ['month', 'year'] }),
  currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }),
  cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
  billingCustomerId: text('billing_customer_id').unique(),
  billingSubscriptionId: text('billing_subscription_id').unique(),
  billingSeatItemId: text('billing_seat_item_id'),
  saveOfferClaimedAt: timestamp('save_offer_claimed_at', { withTimezone: true }),
  saveOfferCode: text('save_offer_code'),
  emailSendingPaused: boolean('email_sending_paused').notNull().default(false),
  emailPauseReason: text('email_pause_reason'),
  ftuChecklistDismissedAt: timestamp('ftu_checklist_dismissed_at', { withTimezone: true }),
  reviewLinkUrl: text('review_link_url'),
  // R2b Stripe Connect direct client payments (0% FreeInvoice platform fee)
  stripeConnectAccountId: text('stripe_connect_account_id').unique(),
  stripeConnectChargesEnabled: boolean('stripe_connect_charges_enabled').notNull().default(false),
  stripeConnectPayoutsEnabled: boolean('stripe_connect_payouts_enabled').notNull().default(false),
  stripeConnectDetailsSubmitted: boolean('stripe_connect_details_submitted').notNull().default(false),
  stripeConnectConnectedAt: timestamp('stripe_connect_connected_at', { withTimezone: true }),
  // Wave 1B customizable AR payment reminders (nullable -> falls back to [-3, 1, 7, 14])
  reminderConfigJson: jsonb('reminder_config_json').$type<ReminderConfig | null>(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const member = pgTable(
  'member',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: text('role').notNull().default('member'), // 'owner' | 'admin' | 'member' | 'viewer'
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('member_org_user_uidx').on(t.organizationId, t.userId),
    index('member_user_id_idx').on(t.userId),
  ]
);

export const invitation = pgTable(
  'invitation',
  {
    id: text('id').primaryKey(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    role: text('role'),
    status: text('status').notNull().default('pending'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    inviterId: text('inviter_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
  },
  (t) => [index('invitation_org_email_idx').on(t.organizationId, t.email)]
);

// ============================================================================
// 2. CORE INVOICING DOMAIN TABLES (ALL SCOPED BY organization_id)
// ============================================================================
export const businessProfiles = pgTable(
  'business_profiles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    name: text('name').notNull().default(''),
    ownerName: text('owner_name').notNull().default(''),
    email: text('email').notNull().default(''),
    emailVerified: boolean('email_verified').notNull().default(false), // Stage 4 Reply-To
    emailVerifyTokenHash: text('email_verify_token_hash'),
    emailVerifyPending: text('email_verify_pending'),
    emailVerifyExpiresAt: timestamp('email_verify_expires_at', { withTimezone: true }),
    phone: text('phone').notNull().default(''),
    website: text('website').notNull().default(''),
    address: text('address').notNull().default(''),
    taxId: text('tax_id').notNull().default(''),
    logoStorageKey: text('logo_storage_key'), // e.g. logos/{orgId}/{uuid}.png (never base64!)
    logoContentType: text('logo_content_type'),
    logoUpdatedAt: timestamp('logo_updated_at', { withTimezone: true }),
    defaultCurrency: char('default_currency', { length: 3 }).notNull().default('USD'),
    defaultCurrencySymbol: text('default_currency_symbol').notNull().default('$'),
    defaultTaxRateBps: integer('default_tax_rate_bps').notNull().default(0),
    defaultPaymentTerms: text('default_payment_terms').notNull().default('Net 15 Days'),
    defaultNotes: text('default_notes').notNull().default(''),
    defaultTerms: text('default_terms').notNull().default(''),
    defaultTemplateStyle: text('default_template_style', {
      enum: ['classic', 'minimal', 'compact', 'modern', 'bold'],
    })
      .notNull()
      .default('classic'),
    defaultInvoiceLanguage: char('default_invoice_language', { length: 2 })
      .notNull()
      .default('en'),
    defaultPaymentLink: text('default_payment_link').notNull().default(''),
    brandAccentColor: text('brand_accent_color').notNull().default('#111827'),
    invoiceNumberPrefix: text('invoice_number_prefix').notNull().default('INV-'),
    isDefault: boolean('is_default').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('business_profiles_org_default_uidx')
      .on(t.organizationId)
      .where(sql`${t.isDefault} = true`),
  ]
);

export const clients = pgTable(
  'clients',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    externalLocalId: text('external_local_id'),
    name: text('name').notNull(),
    company: text('company').notNull().default(''),
    email: text('email').notNull().default(''),
    phone: text('phone').notNull().default(''),
    phoneE164: text('phone_e164'), // Stage 4 WhatsApp ready
    taxId: text('tax_id').notNull().default(''),
    address: text('address').notNull().default(''),
    notes: text('notes').notNull().default(''),
    statementToken: text('statement_token').unique(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('clients_org_ext_local_uidx').on(t.organizationId, t.externalLocalId),
    index('clients_org_name_idx').on(t.organizationId, t.name),
  ]
);

export const reusableItems = pgTable(
  'reusable_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    externalLocalId: text('external_local_id'),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    unitType: text('unit_type').notNull().default('hour'),
    /** Currency used when encoding defaultUnitPriceMu (protects 0-decimal JPY items). */
    currencyCode: char('currency_code', { length: 3 }).notNull().default('USD'),
    defaultUnitPriceMu: bigint('default_unit_price_mu', { mode: 'number' }).notNull().default(0),
    taxable: boolean('taxable').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('reusable_items_org_ext_local_uidx').on(t.organizationId, t.externalLocalId),
    index('reusable_items_org_name_idx').on(t.organizationId, t.name),
  ]
);

export const invoices = pgTable(
  'invoices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    createdByUserId: text('created_by_user_id').references(() => user.id, { onDelete: 'set null' }),
    businessProfileId: uuid('business_profile_id').references(() => businessProfiles.id, {
      onDelete: 'set null',
    }),
    clientId: uuid('client_id').references(() => clients.id, { onDelete: 'set null' }),
    externalLocalId: text('external_local_id'),

    invoiceNumber: text('invoice_number').notNull(),
    /** 160-bit cryptographically random URL-safe token for Stage 4 /i/{publicToken}. */
    publicToken: text('public_token').notNull().unique(),
    status: text('status', {
      enum: ['Draft', 'Sent', 'Viewed', 'Paid', 'Overdue', 'Cancelled'],
    })
      .notNull()
      .default('Draft'),
    issueDate: date('issue_date', { mode: 'string' }).notNull(),
    dueDate: date('due_date', { mode: 'string' }), // Nullable: empty string maps to NULL
    paymentTerms: text('payment_terms').notNull().default('Net 15 Days'),
    currencyCode: char('currency_code', { length: 3 }).notNull().default('USD'),
    currencySymbol: text('currency_symbol').notNull().default('$'),
    templateStyle: text('template_style', {
      enum: ['classic', 'minimal', 'compact', 'modern', 'bold'],
    })
      .notNull()
      .default('classic'),
    invoiceLanguage: char('invoice_language', { length: 2 }).notNull().default('en'),

    clientSnapshot: jsonb('client_snapshot').$type<ClientSnapshot>().notNull(),
    issuerSnapshot: jsonb('issuer_snapshot').$type<IssuerSnapshot>(),
    projectTitle: text('project_title').notNull().default(''),
    poNumber: text('po_number').notNull().default(''),

    // Monetary fields in integer minor units (mu) / basis points (bps)
    discountType: text('discount_type', { enum: ['flat', 'percent'] }).notNull().default('flat'),
    /** Minor units when discountType='flat'; basis points (0..10000) when discountType='percent'. */
    discountValue: bigint('discount_value', { mode: 'number' }).notNull().default(0),
    taxRateBps: integer('tax_rate_bps').notNull().default(0),
    /** Exact primary tax rate in parts-per-million (percent * 10000, e.g. 88750 = 8.875%); falls back to taxRateBps * 100 when null. */
    taxRatePpm: integer('tax_rate_ppm'),
    shippingFeeMu: bigint('shipping_fee_mu', { mode: 'number' }).notNull().default(0),
    subtotalMu: bigint('subtotal_mu', { mode: 'number' }).notNull().default(0),
    discountTotalMu: bigint('discount_total_mu', { mode: 'number' }).notNull().default(0),
    taxableSubtotalMu: bigint('taxable_subtotal_mu', { mode: 'number' }).notNull().default(0),
    taxTotalMu: bigint('tax_total_mu', { mode: 'number' }).notNull().default(0),
    grandTotalMu: bigint('grand_total_mu', { mode: 'number' }).notNull().default(0),
    amountPaidMu: bigint('amount_paid_mu', { mode: 'number' }).notNull().default(0),
    balanceDueMu: bigint('balance_due_mu', { mode: 'number' }).notNull().default(0),

    notes: text('notes').notNull().default(''),
    paymentInstructions: text('payment_instructions').notNull().default(''),
    terms: text('terms').notNull().default(''),

    // Stage 4 delivery, payment link & view tracking
    paymentLink: text('payment_link').notNull().default(''),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    cachedPdfStorageKey: text('cached_pdf_storage_key'),
    pdfContentHash: text('pdf_content_hash'),
    lastViewedAt: timestamp('last_viewed_at', { withTimezone: true }),
    voidedAt: timestamp('voided_at', { withTimezone: true }),
    voidReason: text('void_reason'),

    // R2a estimates, reminders & tax mode (additive, nullable/defaulted)
    depositRequiredMu: bigint('deposit_required_mu', { mode: 'number' }),
    estimateApprovedAt: timestamp('estimate_approved_at', { withTimezone: true }),
    estimateApprovedBy: text('estimate_approved_by'),
    estimateSignatureType: text('estimate_signature_type', { enum: ['typed', 'drawn'] }),
    estimateSignatureData: text('estimate_signature_data'),
    estimateSignerTitle: text('estimate_signer_title'),
    estimateSignerEmail: text('estimate_signer_email'),
    estimateSignedIpHash: text('estimate_signed_ip_hash'),
    convertedFromId: uuid('converted_from_id'),
    reminderEnabled: boolean('reminder_enabled').notNull().default(true),
    /** Optional ISO YYYY-MM-DD date until which automated reminders are paused (e.g. pending ACH clearing). */
    reminderSnoozedUntil: date('reminder_snoozed_until', { mode: 'string' }),
    taxMode: text('tax_mode', { enum: ['exclusive', 'inclusive'] })
      .notNull()
      .default('exclusive'),
    withholdingRateBps: integer('withholding_rate_bps').notNull().default(0),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('invoices_org_number_uidx').on(t.organizationId, t.invoiceNumber),
    uniqueIndex('invoices_org_ext_local_uidx').on(t.organizationId, t.externalLocalId),
    index('invoices_org_updated_idx').on(t.organizationId, t.updatedAt),
    index('invoices_org_status_idx').on(t.organizationId, t.status),
  ]
);

export const invoiceLineItems = pgTable(
  'invoice_line_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'cascade' }),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    description: text('description').notNull().default(''),
    quantityMilli: bigint('quantity_milli', { mode: 'number' }).notNull().default(1000),
    unitType: text('unit_type').notNull().default('hour'),
    unitPriceMu: bigint('unit_price_mu', { mode: 'number' }).notNull().default(0),
    discountMu: bigint('discount_mu', { mode: 'number' }).notNull().default(0),
    taxable: boolean('taxable').notNull().default(false),
  },
  (t) => [
    index('line_items_invoice_pos_idx').on(t.invoiceId, t.position),
    index('line_items_org_idx').on(t.organizationId),
  ]
);

// ============================================================================
// 3. MONTHLY USAGE QUOTAS (FREE 10 PDFs/MONTH + STAGE 4 EMAIL METRICS)
// ============================================================================
export const usageMonthly = pgTable(
  'usage_monthly',
  {
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    month: char('month', { length: 7 }).notNull(), // UTC 'YYYY-MM'
    pdfExportsCount: integer('pdf_exports_count').notNull().default(0),
    emailsSentCount: integer('emails_sent_count').notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.organizationId, t.month] })]
);

// ============================================================================
// 4. BILLING WEBHOOK IDEMPOTENCY LOG (STAGE 3)
// ============================================================================
export const billingEvents = pgTable(
  'billing_events',
  {
    id: text('id').primaryKey(), // Provider event ID (e.g. Dodo webhook-id)
    provider: text('provider').notNull(), // 'dodo' | 'paddle'
    type: text('type').notNull(),
    organizationId: text('organization_id').references(() => organization.id, {
      onDelete: 'set null',
    }),
    processedAt: timestamp('processed_at', { withTimezone: true }).notNull().defaultNow(),
    payloadSummary: jsonb('payload_summary'),
  },
  (t) => [index('billing_events_org_idx').on(t.organizationId)]
);

// ============================================================================
// 4B. 7-DAY FREE TRIAL ANTI-ABUSE & RETENTION SAVE-OFFER LEDGER
// ============================================================================
export const trialClaims = pgTable('trial_claims', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: text('user_id').notNull().unique(),
  ipHash: text('ip_hash').notNull().unique(),
  organizationId: text('organization_id').references(() => organization.id, {
    onDelete: 'set null',
  }),
  claimedAt: timestamp('claimed_at', { withTimezone: true }).notNull().defaultNow(),
});

export const billingSaveOffers = pgTable('billing_save_offers', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: text('organization_id')
    .notNull()
    .unique()
    .references(() => organization.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull(),
  subscriptionId: text('subscription_id').notNull(),
  code: text('code').notNull(),
  discountPercent: integer('discount_percent').notNull(),
  cycles: integer('cycles').notNull(),
  claimedAt: timestamp('claimed_at', { withTimezone: true }).notNull().defaultNow(),
});

// ============================================================================
// 5. INVOICE DELIVERY TIMELINE (STAGE 4 EMAIL / WHATSAPP / LINK TRACKING)
// ============================================================================
export const invoiceDeliveries = pgTable(
  'invoice_deliveries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'cascade' }),
    channel: text('channel', { enum: ['email', 'whatsapp', 'link'] }).notNull(),
    recipient: text('recipient').notNull().default(''),
    providerMessageId: text('provider_message_id'),
    status: text('status', {
      enum: ['sent', 'delivered', 'opened', 'bounced', 'complained', 'failed'],
    })
      .notNull()
      .default('sent'),
    note: text('note').notNull().default(''),
    errorMessage: text('error_message'),
    createdByUserId: text('created_by_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('deliveries_invoice_created_idx').on(t.invoiceId, t.createdAt),
    index('deliveries_org_created_idx').on(t.organizationId, t.createdAt),
    index('deliveries_provider_msg_idx').on(t.providerMessageId),
  ]
);

// ============================================================================
// 6. IMMUTABLE AUDIT LOG (R1a SECURITY & COMPLIANCE HARDENING)
// ============================================================================
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // Deliberately no FK so append-only rows never mutate (ON DELETE SET NULL) or break account deletion.
    organizationId: text('organization_id'),
    actorUserId: text('actor_user_id'),
    actorType: text('actor_type', {
      enum: ['user', 'system', 'webhook', 'admin'],
    })
      .notNull()
      .default('user'),
    actorRole: text('actor_role').notNull().default(''),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    diffJson: jsonb('diff_json'),
    ipHash: text('ip_hash'),
    requestId: text('request_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('audit_logs_org_created_idx').on(t.organizationId, t.createdAt),
    index('audit_logs_entity_idx').on(t.entityType, t.entityId),
  ]
);

// ============================================================================
// 7. TAX RATE LIBRARY (R1b)
// ============================================================================
export const taxRates = pgTable(
  'tax_rates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    regionCode: text('region_code').notNull().default(''),
    /** Integer basis points (0..10000), aligned with lib/server/money.ts & invoices.tax_rate_bps. */
    rateBps: integer('rate_bps').notNull(),
    /** Optional parts-per-million precision (percent * 10000, e.g. QST 9.975% = 99750). */
    ratePpm: integer('rate_ppm'),
    taxType: text('tax_type', {
      enum: ['standard', 'secondary', 'reverse_charge', 'small_business_exempt', 'zero_rated'],
    })
      .notNull()
      .default('standard'),
    calculationMode: text('calculation_mode', {
      enum: ['exclusive', 'inclusive', 'withholding'],
    })
      .notNull()
      .default('exclusive'),
    statutoryNote: text('statutory_note').notNull().default(''),
    isDefault: boolean('is_default').notNull().default(false),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('tax_rates_org_active_idx').on(t.organizationId, t.archivedAt),
    uniqueIndex('tax_rates_org_default_uidx')
      .on(t.organizationId)
      .where(sql`${t.isDefault} = true AND ${t.archivedAt} IS NULL`),
  ]
);

// ============================================================================
// 8. DURABLE WEBHOOK EVENTS LOG (R1b DEDUPE & STALE GUARD)
// ============================================================================
export const webhookEvents = pgTable(
  'webhook_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    provider: text('provider').notNull(),
    providerEventId: text('provider_event_id').notNull(),
    eventType: text('event_type').notNull(),
    // Deliberately no FK so webhook audit survives organization deletion.
    organizationId: text('organization_id'),
    eventTimestamp: timestamp('event_timestamp', { withTimezone: true }),
    signatureValid: boolean('signature_valid').notNull().default(true),
    status: text('status', {
      enum: ['received', 'processed', 'ignored_dup', 'ignored_stale', 'failed'],
    })
      .notNull()
      .default('received'),
    attempts: integer('attempts').notNull().default(1),
    lastError: text('last_error'),
    payloadSummary: jsonb('payload_summary'),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp('processed_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('webhook_events_provider_event_uidx').on(t.provider, t.providerEventId),
    index('webhook_events_org_received_idx').on(t.organizationId, t.receivedAt),
    index('webhook_events_status_idx').on(t.status),
  ]
);

// ============================================================================
// 9. PAYMENTS LEDGER (R2a)
// ============================================================================
export const payments = pgTable(
  'payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    direction: text('direction', { enum: ['inbound', 'outbound'] })
      .notNull()
      .default('inbound'),
    invoiceId: uuid('invoice_id').references(() => invoices.id, { onDelete: 'set null' }),
    provider: text('provider', {
      enum: ['manual', 'stripe_connect', 'byo_link', 'legacy_migration'],
    })
      .notNull()
      .default('manual'),
    providerPaymentId: text('provider_payment_id'),
    idempotencyKey: text('idempotency_key').notNull(),
    amountMu: bigint('amount_mu', { mode: 'number' }).notNull(),
    refundedMu: bigint('refunded_mu', { mode: 'number' }).notNull().default(0),
    currencyCode: char('currency_code', { length: 3 }).notNull().default('USD'),
    method: text('method', {
      enum: [
        'bank_transfer',
        'card',
        'ach',
        'sepa',
        'upi',
        'paypal',
        'cash',
        'check',
        'other',
      ],
    })
      .notNull()
      .default('bank_transfer'),
    reference: text('reference').notNull().default(''),
    status: text('status', {
      enum: ['pending', 'succeeded', 'failed', 'refunded', 'disputed'],
    })
      .notNull()
      .default('succeeded'),
    evidenceType: text('evidence_type', {
      enum: ['webhook_verified', 'manual_recorded'],
    })
      .notNull()
      .default('manual_recorded'),
    receiptSentAt: timestamp('receipt_sent_at', { withTimezone: true }),
    recordedByUserId: text('recorded_by_user_id'),
    notes: text('notes').notNull().default(''),
    paidAt: timestamp('paid_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('payments_org_idempotency_uidx').on(t.organizationId, t.idempotencyKey),
    uniqueIndex('payments_provider_payment_uidx')
      .on(t.provider, t.providerPaymentId, t.invoiceId)
      .where(sql`${t.providerPaymentId} IS NOT NULL`),
    index('payments_org_invoice_paid_idx').on(t.organizationId, t.invoiceId, t.paidAt),
  ]
);

// ============================================================================
// 10. CREDIT NOTES (R2a)
// ============================================================================
export const creditNotes = pgTable(
  'credit_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    invoiceId: uuid('invoice_id').references(() => invoices.id, { onDelete: 'set null' }),
    clientId: uuid('client_id').references(() => clients.id, { onDelete: 'set null' }),
    creditNoteNumber: text('credit_note_number').notNull(),
    reason: text('reason').notNull(),
    currencyCode: char('currency_code', { length: 3 }).notNull().default('USD'),
    amountMu: bigint('amount_mu', { mode: 'number' }).notNull(),
    status: text('status', { enum: ['issued', 'applied', 'voided'] })
      .notNull()
      .default('applied'),
    appliedAt: timestamp('applied_at', { withTimezone: true }),
    issuedByUserId: text('issued_by_user_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('credit_notes_org_number_uidx').on(t.organizationId, t.creditNoteNumber),
    index('credit_notes_org_invoice_idx').on(t.organizationId, t.invoiceId),
  ]
);

// ============================================================================
// 11. RECURRING SCHEDULES (R2a)
// ============================================================================
export const recurringSchedules = pgTable(
  'recurring_schedules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    sourceInvoiceId: uuid('source_invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'cascade' }),
    frequency: text('frequency', {
      enum: ['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly'],
    }).notNull(),
    nextRunDate: date('next_run_date', { mode: 'string' }).notNull(),
    endDate: date('end_date', { mode: 'string' }),
    maxRuns: integer('max_runs'),
    autoSend: boolean('auto_send').notNull().default(false),
    active: boolean('active').notNull().default(true),
    lastRunAt: timestamp('last_run_at', { withTimezone: true }),
    runCount: integer('run_count').notNull().default(0),
    createdByUserId: text('created_by_user_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('recurring_schedules_active_next_run_idx').on(t.active, t.nextRunDate)]
);

// ============================================================================
// 12. NOTIFICATIONS OUTBOX (R2a)
// ============================================================================
export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    invoiceId: uuid('invoice_id').references(() => invoices.id, { onDelete: 'set null' }),
    channel: text('channel', { enum: ['email', 'in_app'] })
      .notNull()
      .default('email'),
    eventType: text('event_type').notNull(),
    recipient: text('recipient').notNull().default(''),
    status: text('status', { enum: ['queued', 'sent', 'suppressed', 'failed'] })
      .notNull()
      .default('queued'),
    dedupeKey: text('dedupe_key').notNull().unique(),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    scheduledFor: timestamp('scheduled_for', { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('notifications_status_scheduled_idx').on(t.status, t.scheduledFor)]
);

// ============================================================================
// 13. INVOICE FILE ATTACHMENTS (R2b)
// ============================================================================
export const invoiceAttachments = pgTable(
  'invoice_attachments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'cascade' }),
    storageKey: text('storage_key').notNull(),
    fileName: text('file_name').notNull(),
    contentType: text('content_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    sha256: text('sha256').notNull(),
    uploadedByUserId: text('uploaded_by_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('invoice_attachments_org_invoice_idx').on(
      t.organizationId,
      t.invoiceId,
      t.createdAt
    ),
  ]
);
