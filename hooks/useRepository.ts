'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSession, useSignOut } from '../lib/auth-client';
import type { BusinessProfile, Client, Invoice, ReusableItem } from '../lib/types';
import { DEFAULT_BUSINESS_PROFILE } from '../lib/storage';
import { createBlankInvoice } from '../lib/invoiceDefaults';
import {
  clearDraftInvoice,
  DraftScope,
  flushDraftInvoice,
  isMeaningfulDraft,
  loadDraftInvoice,
  saveDraftInvoice,
} from '../lib/draft';
import {
  clearLocalBrowserData,
  detectLocalBrowserData,
  dismissOrgMigration,
  isOrgDismissed,
  isOrgMigrated,
  LocalDataDetectionResult,
  markOrgMigrated,
} from '../lib/localDataDetect';
import { fetchPdfQuota, PdfQuotaState, QuotaInfo } from '../lib/pdfClient';
import { isOrgRole } from '../lib/roles';
import { LocalRepository } from '../lib/repo/localRepository';
import { CloudRepository } from '../lib/repo/cloudRepository';
import {
  GUEST_PLAN_INFO,
  ImportBackupInput,
  ImportBackupOptions,
  ImportSummary,
  InvoiceRepository,
  RepoError,
  WorkspaceApiResponse,
  WorkspaceMode,
  WorkspacePlanInfo,
} from '../lib/repo/types';

function workspaceToPlanInfo(ws: WorkspaceApiResponse): WorkspacePlanInfo {
  const normalizedRole = isOrgRole(ws.role) ? ws.role : 'viewer';

  return {
    mode: 'cloud',
    effectivePlan: ws.effectivePlan,
    subscriptionStatus: ws.organization.subscriptionStatus,
    isTrial: ws.trial.active,
    trialExpired: ws.trial.expired,
    trialEndsAt: ws.trial.endsAt,
    trialDaysLeft: ws.trial.daysRemaining,
    hasUsedTrial: ws.user.trialClaimed,
    orgId: ws.organization.id,
    orgName: ws.organization.name,
    role: normalizedRole,
    isAdmin: Boolean(ws.isAdmin),
    seatsPurchased: ws.organization.seatsPurchased ?? 1,
    hasActiveSubscription: Boolean(ws.organization.hasActiveSubscription),
    hasBillingCustomer: Boolean(ws.organization.hasBillingCustomer),
    cancelAtPeriodEnd: Boolean(ws.organization.cancelAtPeriodEnd),
    currentPeriodEnd: ws.organization.currentPeriodEnd ?? null,
    workspaces: ws.workspaces ?? [],
    cloudLimits: ws.cloudLimits,
    user: {
      id: ws.user.id,
      email: ws.user.email,
      name: ws.user.name,
      image: ws.user.image,
    },
  };
}

function workspaceToQuotaState(ws: WorkspaceApiResponse): PdfQuotaState {
  return {
    authenticated: true,
    plan: ws.effectivePlan,
    trial: ws.trial,
    quota: ws.pdfQuota
      ? {
          limit: ws.pdfQuota.limit,
          used: ws.pdfQuota.used,
          remaining: ws.pdfQuota.remaining,
          period: ws.pdfQuota.period,
          resetsAt: ws.pdfQuota.resetsAt,
        }
      : null,
  };
}

function uniqueCopyInvoiceNumber(baseNumber: string, existing: Invoice[]): string {
  const existingSet = new Set(existing.map((i) => i.invoiceNumber.toLowerCase()));
  const root = baseNumber.replace(/-COPY(?:-\d+)?$/i, '');
  const first = `${root}-COPY`;
  if (!existingSet.has(first.toLowerCase())) return first;
  for (let n = 2; n < 1000; n += 1) {
    const candidate = `${root}-COPY-${n}`;
    if (!existingSet.has(candidate.toLowerCase())) return candidate;
  }
  return `${root}-COPY-${Date.now().toString().slice(-4)}`;
}

export function useRepository() {
  const { data: session, isPending: isSessionPending } = useSession();
  const authSignOut = useSignOut();
  const sessionUserId = session?.user?.id ?? null;
  const mode: WorkspaceMode = sessionUserId ? 'cloud' : 'guest';

  const localRepo = useMemo(() => new LocalRepository(), []);
  const repo: InvoiceRepository = useMemo(() => {
    if (!sessionUserId) {
      return localRepo;
    }
    return new CloudRepository();
  }, [localRepo, sessionUserId]);

  const [isWorkspaceLoading, setIsWorkspaceLoading] = useState<boolean>(true);
  const [workspaceError, setWorkspaceError] = useState<RepoError | null>(null);
  const [planInfo, setPlanInfo] = useState<WorkspacePlanInfo>(GUEST_PLAN_INFO);
  const [quotaState, setQuotaState] = useState<PdfQuotaState | undefined>(undefined);

  const [profile, setProfile] = useState<BusinessProfile>(DEFAULT_BUSINESS_PROFILE);
  const [clients, setClients] = useState<Client[]>([]);
  const [items, setItems] = useState<ReusableItem[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [currentInvoice, setCurrentInvoice] = useState<Invoice | null>(null);
  const [builderSessionKey, setBuilderSessionKey] = useState<number>(0);

  const [handoffMessage, setHandoffMessage] = useState<string | null>(null);
  const [localDataStatus, setLocalDataStatus] = useState<LocalDataDetectionResult | null>(null);
  const [showMigrationWizard, setShowMigrationWizard] = useState<boolean>(false);
  const [migrationVersion, setMigrationVersion] = useState<number>(0);

  const draftRef = useRef<Invoice | null>(null);
  const handoffFromGuestRef = useRef<boolean>(false);
  const loadIdRef = useRef<number>(0);
  const orgIdRef = useRef<string | null>(null);

  const draftScope: DraftScope = useMemo(
    () => (mode === 'cloud' && planInfo.orgId ? { mode: 'cloud', orgId: planInfo.orgId } : { mode: 'guest' }),
    [mode, planInfo.orgId]
  );
  const draftScopeRef = useRef<DraftScope>(draftScope);
  useEffect(() => {
    draftScopeRef.current = draftScope;
    orgIdRef.current = planInfo.orgId;
  }, [draftScope, planInfo.orgId]);

  const loadWorkspace = useCallback(
    async (opts?: { preserveCurrentBuilder?: boolean; skipAutoMigrationOpen?: boolean }) => {
      const loadId = ++loadIdRef.current;
      setIsWorkspaceLoading(true);
      setWorkspaceError(null);

      if (!sessionUserId) {
        // Guest Mode
        try {
          const [prof, cls, itms, invs, quota] = await Promise.all([
            localRepo.getProfile(),
            localRepo.listClients(),
            localRepo.listItems(),
            localRepo.listInvoices(),
            fetchPdfQuota(),
          ]);

          if (loadIdRef.current !== loadId) return;

          setPlanInfo(GUEST_PLAN_INFO);
          setQuotaState(quota);
          setProfile(prof);
          setClients(cls);
          setItems(itms);
          setInvoices(invs);
          setLocalDataStatus(null);
          setShowMigrationWizard(false);
          setHandoffMessage(null);
          handoffFromGuestRef.current = false;

          if (!opts?.preserveCurrentBuilder || !draftRef.current) {
            const nextNum = await localRepo.getNextInvoiceNumber(invs);
            if (loadIdRef.current !== loadId) return;
            const guestDraft = loadDraftInvoice({ mode: 'guest' });
            const initialInv =
              guestDraft ?? createBlankInvoice(prof, nextNum, { withSampleItem: true });
            draftRef.current = initialInv;
            setCurrentInvoice(initialInv);
            setBuilderSessionKey((k) => k + 1);
          }

          setIsWorkspaceLoading(false);
        } catch (err) {
          if (loadIdRef.current !== loadId) return;
          console.error('Failed to load guest workspace:', err);
          setIsWorkspaceLoading(false);
        }
        return;
      }

      // Cloud Mode — NEVER fall back to local IndexedDB on error
      try {
        const cloudRepo = repo as CloudRepository;
        const [ws, prof, cls, itms, invs] = await Promise.all([
          cloudRepo.getWorkspace(),
          cloudRepo.getProfile(),
          cloudRepo.listClients(),
          cloudRepo.listItems(),
          cloudRepo.listInvoices(),
        ]);

        if (loadIdRef.current !== loadId) return;

        const nextPlanInfo = workspaceToPlanInfo(ws);
        const nextQuotaState = workspaceToQuotaState(ws);
        const cloudScope: DraftScope = { mode: 'cloud', orgId: ws.organization.id };
        draftScopeRef.current = cloudScope;
        orgIdRef.current = ws.organization.id;

        setPlanInfo(nextPlanInfo);
        setQuotaState(nextQuotaState);
        setProfile(prof);
        setClients(cls);
        setItems(itms);
        setInvoices(invs);

        if (!opts?.preserveCurrentBuilder || !draftRef.current) {
          const cloudDraft = loadDraftInvoice(cloudScope);
          if (cloudDraft) {
            draftRef.current = cloudDraft;
            handoffFromGuestRef.current = false;
            setCurrentInvoice(cloudDraft);
            setBuilderSessionKey((k) => k + 1);
          } else {
            const guestDraft = loadDraftInvoice({ mode: 'guest' });
            if (isMeaningfulDraft(guestDraft, DEFAULT_BUSINESS_PROFILE)) {
              const colliding = invs.some(
                (i) => i.invoiceNumber.toLowerCase() === guestDraft!.invoiceNumber.toLowerCase()
              );
              const resolvedNumber = colliding
                ? await cloudRepo.getNextInvoiceNumber(invs)
                : guestDraft!.invoiceNumber;
              if (loadIdRef.current !== loadId) return;

              const handoffDraft: Invoice = {
                ...guestDraft!,
                id: `inv-handoff-${Date.now()}`,
                clientId: undefined,
                invoiceNumber: resolvedNumber,
                updatedAt: new Date().toISOString(),
              };
              draftRef.current = handoffDraft;
              handoffFromGuestRef.current = true;
              saveDraftInvoice(handoffDraft, cloudScope);
              setCurrentInvoice(handoffDraft);
              setBuilderSessionKey((k) => k + 1);
              setHandoffMessage(
                'We kept your unsaved invoice draft ready — click Save Invoice to save it to your cloud workspace.'
              );
            } else {
              const nextNum = await cloudRepo.getNextInvoiceNumber(invs);
              if (loadIdRef.current !== loadId) return;
              const fresh = createBlankInvoice(prof, nextNum, {
                withSampleItem: invs.length === 0,
              });
              draftRef.current = fresh;
              handoffFromGuestRef.current = false;
              setCurrentInvoice(fresh);
              setBuilderSessionKey((k) => k + 1);
            }
          }
        }

        setIsWorkspaceLoading(false);

        // Read-only local browser data detection for returning users
        const detected = await detectLocalBrowserData();
        if (loadIdRef.current !== loadId) return;
        setLocalDataStatus(detected);

        const canImportLocalData = ws.role === 'owner' || ws.role === 'admin';
        if (
          canImportLocalData &&
          !opts?.skipAutoMigrationOpen &&
          detected.hasRealData &&
          !isOrgMigrated(ws.organization.id) &&
          !isOrgDismissed(ws.organization.id)
        ) {
          setShowMigrationWizard(true);
        }
      } catch (err) {
        if (loadIdRef.current !== loadId) return;
        const repoErr =
          err instanceof RepoError
            ? err
            : new RepoError(
                'SERVER_ERROR',
                'Could not load your cloud workspace. Please check your connection and try again.'
              );
        setWorkspaceError(repoErr);
        setIsWorkspaceLoading(false);
      }
    },
    [localRepo, repo, sessionUserId]
  );

  useEffect(() => {
    if (isSessionPending) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        void loadWorkspace();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isSessionPending, loadWorkspace]);

  const refreshCloudMeta = useCallback(async () => {
    if (mode !== 'cloud') {
      const q = await fetchPdfQuota();
      if (q) setQuotaState(q);
      return;
    }
    try {
      const ws = await (repo as CloudRepository).getWorkspace();
      setPlanInfo(workspaceToPlanInfo(ws));
      setQuotaState(workspaceToQuotaState(ws));
    } catch {
      const q = await fetchPdfQuota();
      if (q) setQuotaState(q);
    }
  }, [mode, repo]);

  const updateQuotaFromHeaders = useCallback((q?: QuotaInfo) => {
    if (!q) return;
    setQuotaState((prev) =>
      prev
        ? { ...prev, quota: q }
        : {
            authenticated: mode === 'cloud',
            plan: planInfo.effectivePlan,
            trial: planInfo.isTrial
              ? {
                  active: true,
                  expired: false,
                  endsAt: planInfo.trialEndsAt,
                  daysRemaining: planInfo.trialDaysLeft,
                }
              : null,
            quota: q,
          }
    );
  }, [mode, planInfo.effectivePlan, planInfo.isTrial, planInfo.trialDaysLeft, planInfo.trialEndsAt]);

  const showInBuilder = useCallback(
    (inv: Invoice, opts?: { resetEditor?: boolean }) => {
      draftRef.current = inv;
      saveDraftInvoice(inv, draftScopeRef.current);
      setCurrentInvoice(inv);
      if (opts?.resetEditor !== false) {
        setBuilderSessionKey((k) => k + 1);
      }
    },
    []
  );

  const handleBuilderChange = useCallback((inv: Invoice) => {
    draftRef.current = inv;
    saveDraftInvoice(inv, draftScopeRef.current);
  }, []);

  const syncDraftToCurrentInvoice = useCallback(() => {
    if (draftRef.current) {
      setCurrentInvoice(draftRef.current);
    }
  }, []);

  const refreshClients = useCallback(async () => {
    const cls = await repo.listClients();
    setClients(cls);
  }, [repo]);

  const refreshItems = useCallback(async () => {
    const itms = await repo.listItems();
    setItems(itms);
  }, [repo]);

  const refreshInvoices = useCallback(async () => {
    const invs = await repo.listInvoices();
    setInvoices(invs);
  }, [repo]);

  const saveInvoice = useCallback(
    async (invoiceToSave: Invoice): Promise<Invoice> => {
      const saved = await repo.saveInvoice(invoiceToSave);
      await refreshInvoices();
      draftRef.current = saved;
      saveDraftInvoice(saved, draftScopeRef.current);

      if (handoffFromGuestRef.current) {
        handoffFromGuestRef.current = false;
        setHandoffMessage(null);
        clearDraftInvoice({ mode: 'guest' });
      }

      // Intentionally do NOT increment builderSessionKey so InvoiceBuilder preserves its toast & scroll
      return saved;
    },
    [refreshInvoices, repo]
  );

  const createNewInvoice = useCallback(async (): Promise<Invoice> => {
    const nextNum = await repo.getNextInvoiceNumber(invoices);
    const newInv = createBlankInvoice(profile, nextNum);
    showInBuilder(newInv, { resetEditor: true });
    return newInv;
  }, [invoices, profile, repo, showInBuilder]);

  const duplicateInvoice = useCallback(
    async (inv: Invoice): Promise<Invoice> => {
      const payable = inv.netPayable ?? inv.grandTotal;
      const dup: Invoice = {
        ...inv,
        id: `inv-${Date.now()}`,
        publicToken: undefined,
        sentAt: null,
        lastViewedAt: null,
        estimateApprovedAt: null,
        estimateApprovedBy: null,
        convertedFromId: null,
        invoiceNumber: uniqueCopyInvoiceNumber(inv.invoiceNumber, invoices),
        status: 'Draft',
        amountPaid: 0,
        balanceDue: payable,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      const saved = await repo.saveInvoice(dup);
      await refreshInvoices();
      showInBuilder(saved, { resetEditor: true });
      return saved;
    },
    [invoices, refreshInvoices, repo, showInBuilder]
  );

  const markInvoiceAsPaid = useCallback(
    async (id: string): Promise<void> => {
      const inv = invoices.find((i) => i.id === id);
      if (!inv) return;

      const payable = inv.netPayable ?? inv.grandTotal;
      const updated: Invoice = {
        ...inv,
        status: 'Paid',
        amountPaid: payable,
        balanceDue: 0,
        updatedAt: new Date().toISOString(),
      };

      const saved = await repo.saveInvoice(updated);
      await refreshInvoices();
      if (currentInvoice?.id === id || draftRef.current?.id === id) {
        showInBuilder(saved, { resetEditor: true });
      }
    },
    [currentInvoice?.id, invoices, refreshInvoices, repo, showInBuilder]
  );

  const deleteInvoice = useCallback(
    async (id: string): Promise<void> => {
      await repo.deleteInvoice(id);
      const updatedList = await repo.listInvoices();
      setInvoices(updatedList);
      if (currentInvoice?.id === id || draftRef.current?.id === id) {
        const nextNum = await repo.getNextInvoiceNumber(updatedList);
        showInBuilder(createBlankInvoice(profile, nextNum), { resetEditor: true });
      }
    },
    [currentInvoice?.id, profile, repo, showInBuilder]
  );

  const saveClient = useCallback(
    async (client: Client): Promise<Client> => {
      const saved = await repo.saveClient(client);
      await refreshClients();
      return saved;
    },
    [refreshClients, repo]
  );

  const deleteClient = useCallback(
    async (id: string): Promise<void> => {
      await repo.deleteClient(id);
      await refreshClients();
    },
    [refreshClients, repo]
  );

  const createInvoiceForClient = useCallback(
    async (client: Client): Promise<void> => {
      const nextNum = await repo.getNextInvoiceNumber(invoices);
      const base = createBlankInvoice(profile, nextNum);
      showInBuilder(
        {
          ...base,
          clientId: client.id,
          clientName: client.name,
          clientCompany: client.company || '',
          clientEmail: client.email || '',
          clientPhone: client.phone || '',
          clientTaxId: client.taxId || '',
          clientAddress: client.address || '',
        },
        { resetEditor: true }
      );
    },
    [invoices, profile, repo, showInBuilder]
  );

  const saveItem = useCallback(
    async (item: ReusableItem): Promise<ReusableItem> => {
      const saved = await repo.saveItem(item);
      await refreshItems();
      return saved;
    },
    [refreshItems, repo]
  );

  const deleteItem = useCallback(
    async (id: string): Promise<void> => {
      await repo.deleteItem(id);
      await refreshItems();
    },
    [refreshItems, repo]
  );

  const restorePresets = useCallback(async (): Promise<ReusableItem[]> => {
    const itms = await repo.restoreStarterPresets();
    setItems(itms);
    return itms;
  }, [repo]);

  const addItemToInvoice = useCallback(
    (item: ReusableItem) => {
      const base = draftRef.current ?? currentInvoice;
      if (!base) return;
      const newLineItem = {
        id: `item-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        description: item.name + (item.description ? ` - ${item.description}` : ''),
        quantity: 1,
        unitType: item.unitType,
        unitPrice: item.defaultUnitPrice,
        discount: 0,
        taxable: item.taxable,
      };
      showInBuilder(
        { ...base, lineItems: [...base.lineItems, newLineItem] },
        { resetEditor: true }
      );
    },
    [currentInvoice, showInBuilder]
  );

  const saveProfile = useCallback(
    async (newProf: BusinessProfile): Promise<BusinessProfile> => {
      const saved = await repo.saveProfile(newProf);
      setProfile(saved);
      return saved;
    },
    [repo]
  );

  const resetProfile = useCallback(async (): Promise<BusinessProfile> => {
    const reset = await repo.resetProfile();
    setProfile(reset);
    return reset;
  }, [repo]);

  const uploadLogo = useCallback(
    async (file: File): Promise<{ logoBase64?: string; logoUrl?: string }> => {
      const res = await repo.uploadLogo(file);
      setProfile((prev) => ({
        ...prev,
        logoBase64: res.logoBase64 !== undefined ? res.logoBase64 : '',
        logoUrl: res.logoUrl !== undefined ? res.logoUrl : prev.logoUrl,
      }));
      return res;
    },
    [repo]
  );

  const removeLogo = useCallback(async (): Promise<void> => {
    await repo.removeLogo();
    setProfile((prev) => ({ ...prev, logoBase64: '', logoUrl: null }));
  }, [repo]);

  const importBackup = useCallback(
    async (
      data: ImportBackupInput,
      importMode: 'merge' | 'replace',
      options?: ImportBackupOptions
    ): Promise<ImportSummary> => {
      const summary = await repo.importBackup(data, importMode, options);
      const [prof, cls, itms, invs] = await Promise.all([
        repo.getProfile(),
        repo.listClients(),
        repo.listItems(),
        repo.listInvoices(),
      ]);
      setProfile(prof);
      setClients(cls);
      setItems(itms);
      setInvoices(invs);
      await refreshCloudMeta();
      return summary;
    },
    [refreshCloudMeta, repo]
  );

  const clearLocalData = useCallback(async (): Promise<void> => {
    await clearLocalBrowserData();
    if (mode === 'guest') {
      setProfile(DEFAULT_BUSINESS_PROFILE);
      setClients([]);
      setItems([]);
      setInvoices([]);
      const nextNum = await localRepo.getNextInvoiceNumber([]);
      showInBuilder(createBlankInvoice(DEFAULT_BUSINESS_PROFILE, nextNum), {
        resetEditor: true,
      });
    } else {
      const detected = await detectLocalBrowserData();
      setLocalDataStatus(detected);
      setShowMigrationWizard(false);
    }
  }, [localRepo, mode, showInBuilder]);

  const handleSignOut = useCallback(async (): Promise<void> => {
    flushDraftInvoice();
    if (orgIdRef.current) {
      clearDraftInvoice({ mode: 'cloud', orgId: orgIdRef.current });
    }
    setShowMigrationWizard(false);
    setHandoffMessage(null);
    handoffFromGuestRef.current = false;
    await authSignOut();
  }, [authSignOut]);

  const openMigrationWizard = useCallback(async () => {
    const detected = await detectLocalBrowserData();
    setLocalDataStatus(detected);
    if (detected.hasRealData) {
      setShowMigrationWizard(true);
    }
  }, []);

  const dismissMigrationWizard = useCallback(() => {
    if (planInfo.orgId) {
      dismissOrgMigration(planInfo.orgId);
    }
    setShowMigrationWizard(false);
  }, [planInfo.orgId]);

  const completeMigration = useCallback(
    async (summary: ImportSummary) => {
      flushDraftInvoice();
      if (planInfo.orgId) {
        markOrgMigrated(planInfo.orgId, summary.imported);
      }
      setMigrationVersion((v) => v + 1);
      setShowMigrationWizard(false);
      await loadWorkspace({ preserveCurrentBuilder: false, skipAutoMigrationOpen: true });
    },
    [loadWorkspace, planInfo.orgId]
  );

  const hasPendingLocalMigration = useMemo(() => {
    void migrationVersion;
    if (mode !== 'cloud' || !planInfo.orgId) return false;
    return Boolean(localDataStatus?.hasRealData && !isOrgMigrated(planInfo.orgId));
  }, [localDataStatus, migrationVersion, mode, planInfo.orgId]);

  const switchWorkspace = useCallback(
    async (organizationId: string) => {
      flushDraftInvoice();
      const res = await fetch('/api/v1/workspace/switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ organizationId }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message || 'Could not switch workspace.');
      }
      await loadWorkspace({ preserveCurrentBuilder: false, skipAutoMigrationOpen: true });
    },
    [loadWorkspace]
  );

  return {
    mode,
    isSessionPending,
    isWorkspaceLoading,
    workspaceError,
    retryLoadWorkspace: () => loadWorkspace(),
    switchWorkspace,
    repo,
    planInfo,
    quotaState,
    updateQuotaFromHeaders,
    refreshQuota: refreshCloudMeta,

    profile,
    clients,
    items,
    invoices,
    currentInvoice,
    builderSessionKey,
    handoffMessage,
    dismissHandoffMessage: () => setHandoffMessage(null),

    localDataStatus,
    showMigrationWizard,
    hasPendingLocalMigration,
    openMigrationWizard,
    dismissMigrationWizard,
    completeMigration,

    showInBuilder,
    handleBuilderChange,
    syncDraftToCurrentInvoice,
    refreshClients,
    refreshItems,
    refreshInvoices,

    saveInvoice,
    createNewInvoice,
    duplicateInvoice,
    markInvoiceAsPaid,
    deleteInvoice,

    saveClient,
    deleteClient,
    createInvoiceForClient,

    saveItem,
    deleteItem,
    restorePresets,
    addItemToInvoice,

    saveProfile,
    resetProfile,
    uploadLogo,
    removeLogo,

    importBackup,
    clearLocalData,
    signOut: handleSignOut,
  };
}
