import type { OrgRole } from '../roles';
import type { BusinessProfile, Client, ReusableItem, Invoice, BackupData } from '../types';
import type { CloudLimits, Plan, TrialInfo } from '../entitlements';
import type { PdfQuotaState } from '../pdfClient';

export type { PdfQuotaState };

export type WorkspaceMode = 'guest' | 'cloud';

export type RepoErrorCode =
  | 'UNAUTHORIZED'
  | 'PLAN_LIMIT_REACHED'
  | 'CONFLICT'
  | 'VALIDATION_ERROR'
  | 'PAYLOAD_TOO_LARGE'
  | 'NETWORK_ERROR'
  | 'SERVER_ERROR';

export interface RepoErrorMeta {
  resource?: 'invoices' | 'clients' | 'items';
  current?: number;
  limit?: number;
  details?: string[];
}

export class RepoError extends Error {
  constructor(
    public readonly code: RepoErrorCode,
    public readonly userMessage: string,
    public readonly meta?: RepoErrorMeta
  ) {
    super(userMessage);
    this.name = 'RepoError';
  }
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  type: string;
  plan: 'free' | 'pro' | 'business';
  effectivePlan: 'free' | 'pro' | 'business';
  role: string;
  seatsPurchased: number;
}

export interface WorkspacePlanInfo {
  mode: WorkspaceMode;
  effectivePlan: Plan;
  subscriptionStatus: 'guest' | 'active' | 'trialing' | 'past_due' | 'canceled';
  isTrial: boolean;
  trialExpired: boolean;
  trialEndsAt: string | null;
  trialDaysLeft: number;
  hasUsedTrial: boolean;
  orgId: string | null;
  orgName: string | null;
  role: 'guest' | OrgRole;
  isAdmin: boolean;
  seatsPurchased: number;
  hasActiveSubscription: boolean;
  hasBillingCustomer: boolean;
  cancelAtPeriodEnd: boolean;
  currentPeriodEnd: string | null;
  workspaces: WorkspaceSummary[];
  cloudLimits: CloudLimits | null;
  user: {
    id: string;
    email: string;
    name: string;
    image?: string | null;
  } | null;
}

export interface WorkspaceApiResponse {
  user: {
    id: string;
    email: string;
    name: string;
    image: string | null;
    trialClaimed: boolean;
  };
  organization: {
    id: string;
    name: string;
    type: string;
    plan: 'free' | 'pro' | 'business';
    subscriptionStatus: 'active' | 'trialing' | 'past_due' | 'canceled';
    seatsPurchased: number;
    billingProvider?: string | null;
    billingInterval?: 'month' | 'year' | null;
    currentPeriodEnd?: string | null;
    cancelAtPeriodEnd?: boolean;
    gracePeriodEndsAt?: string | null;
    hasBillingCustomer?: boolean;
    hasActiveSubscription?: boolean;
    saveOfferCode?: string | null;
  };
  trialEligible?: boolean;
  trialIneligibleReason?: 'already_used' | 'ip_used' | null;
  saveOffer?: {
    eligible: boolean;
    claimed: boolean;
    spotsRemaining: number;
    totalCap: number;
    code: string;
    discountPercent: number;
    cycles: number;
    label: string;
  };
  workspaces?: WorkspaceSummary[];
  role: string;
  isAdmin?: boolean;
  effectivePlan: 'free' | 'pro' | 'business';
  trial: TrialInfo;
  counts: {
    invoices: number;
    clients: number;
    items: number;
  };
  cloudLimits: CloudLimits | null;
  pdfQuota: {
    limit: number;
    used: number;
    remaining: number;
    period: 'month';
    resetsAt: string;
  } | null;
}

export interface ImportProgress {
  phase: 'logo' | 'profile_and_catalog' | 'invoices' | 'done';
  batchIndex: number;
  totalBatches: number;
  processedInvoices: number;
  totalInvoices: number;
}

export interface ImportSummary {
  imported: {
    profile: boolean;
    clients: number;
    items: number;
    invoices: number;
  };
  skippedDuplicates: {
    clients: number;
    items: number;
    invoices: number;
  };
  skippedStarterPresets: number;
  skippedDueToLimit: {
    clients: number;
    items: number;
    invoices: number;
  };
  renamedInvoices: Array<{ original: string; renamedTo: string }>;
  warnings: string[];
  trial: {
    activated: boolean;
    active: boolean;
    endsAt: string | null;
    daysRemaining: number;
  };
  effectivePlan: Plan;
}

export interface ImportBackupOptions {
  source?: 'browser_migration' | 'json_backup';
  claimTrial?: boolean;
  onProgress?: (progress: ImportProgress) => void;
}

export type ImportBackupInput = Omit<BackupData, 'businessProfile'> & {
  businessProfile?: BusinessProfile;
};

export interface InvoiceRepository {
  readonly mode: WorkspaceMode;

  getProfile(): Promise<BusinessProfile>;
  saveProfile(profile: BusinessProfile): Promise<BusinessProfile>;
  resetProfile(): Promise<BusinessProfile>;

  uploadLogo(file: File): Promise<{ logoBase64?: string; logoUrl?: string }>;
  removeLogo(): Promise<void>;

  listClients(): Promise<Client[]>;
  saveClient(client: Client): Promise<Client>;
  deleteClient(id: string): Promise<void>;

  listItems(): Promise<ReusableItem[]>;
  saveItem(item: ReusableItem): Promise<ReusableItem>;
  deleteItem(id: string): Promise<void>;
  restoreStarterPresets(): Promise<ReusableItem[]>;

  listInvoices(): Promise<Invoice[]>;
  saveInvoice(invoice: Invoice): Promise<Invoice>;
  deleteInvoice(id: string): Promise<void>;

  getNextInvoiceNumber(existing?: Invoice[]): Promise<string>;

  importBackup(
    data: ImportBackupInput,
    mode: 'merge' | 'replace',
    options?: ImportBackupOptions
  ): Promise<ImportSummary>;
}

export const GUEST_PLAN_INFO: WorkspacePlanInfo = {
  mode: 'guest',
  effectivePlan: 'guest',
  subscriptionStatus: 'guest',
  isTrial: false,
  trialExpired: false,
  trialEndsAt: null,
  trialDaysLeft: 0,
  hasUsedTrial: false,
  orgId: null,
  orgName: null,
  role: 'guest',
  isAdmin: false,
  seatsPurchased: 1,
  hasActiveSubscription: false,
  hasBillingCustomer: false,
  cancelAtPeriodEnd: false,
  currentPeriodEnd: null,
  workspaces: [],
  cloudLimits: null,
  user: null,
};
