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
    dualApproval: ws.dualApproval,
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

// ============================================================================
// Module-level Warm Cloud Workspace Cache (keyed by userId + orgId)
// ============================================================================

interface WarmCloudWorkspaceEntry {
  userId: string;
  orgId: string;
  planInfo: WorkspacePlanInfo;
  quotaState: PdfQuotaState;
  profile: BusinessProfile;
  clients: Client[];
  items: ReusableItem[];
  invoices: Invoice[];
  currentInvoice: Invoice | null;
  handoffFromGuest: boolean;
  updatedAt: number;
}

const WARM_PREFETCH_TTL_MS = 5_000;

const cloudWorkspaceCache = new Map<string, WarmCloudWorkspaceEntry>();
const lastActiveOrgIdByUser = new Map<string, string>();
const inFlightWarmByUser = new Map<string, Promise<WarmCloudWorkspaceEntry | null>>();
const cloudRepoByUser = new Map<string, CloudRepository>();
const cacheGenerationByUser = new Map<string, number>();

function makeCacheKey(userId: string, orgId: string): string {
  return `${userId}:${orgId}`;
}

function getCacheGeneration(userId: string): number {
  return cacheGenerationByUser.get(userId) ?? 0;
}

function bumpCacheGeneration(userId?: string): void {
  if (userId) {
    cacheGenerationByUser.set(userId, getCacheGeneration(userId) + 1);
    return;
  }
  for (const key of new Set([
    ...cacheGenerationByUser.keys(),
    ...lastActiveOrgIdByUser.keys(),
    ...inFlightWarmByUser.keys(),
    ...cloudRepoByUser.keys(),
  ])) {
    cacheGenerationByUser.set(key, getCacheGeneration(key) + 1);
  }
}

function getOrCreateCloudRepo(userId: string): CloudRepository {
  let instance = cloudRepoByUser.get(userId);
  if (!instance) {
    instance = new CloudRepository();
    cloudRepoByUser.set(userId, instance);
  }
  return instance;
}

function reconcileDraftWithCache(
  orgId: string,
  cachedInvoice: Invoice | null
): Invoice | null {
  const storedDraft = loadDraftInvoice({ mode: 'cloud', orgId });
  if (!storedDraft) return cachedInvoice;
  if (!cachedInvoice) return storedDraft;
  if (storedDraft.id === cachedInvoice.id) {
    const storedTs = Date.parse(storedDraft.updatedAt || '');
    const cachedTs = Date.parse(cachedInvoice.updatedAt || '');
    if (Number.isFinite(storedTs) && (!Number.isFinite(cachedTs) || storedTs > cachedTs)) {
      return storedDraft;
    }
    return cachedInvoice;
  }
  return storedDraft;
}

function getWarmCloudWorkspaceEntry(userId: string | null): WarmCloudWorkspaceEntry | null {
  if (!userId) return null;
  const orgId = lastActiveOrgIdByUser.get(userId);
  if (!orgId) return null;
  const entry = cloudWorkspaceCache.get(makeCacheKey(userId, orgId));
  if (!entry || entry.userId !== userId || entry.orgId !== orgId) return null;
  const reconciledInvoice = reconcileDraftWithCache(orgId, entry.currentInvoice);
  if (reconciledInvoice !== entry.currentInvoice) {
    const updated: WarmCloudWorkspaceEntry = {
      ...entry,
      currentInvoice: reconciledInvoice,
    };
    cloudWorkspaceCache.set(makeCacheKey(userId, orgId), updated);
    return updated;
  }
  return entry;
}

async function resolveInitialCloudInvoice(
  cloudRepo: CloudRepository,
  orgId: string,
  profile: BusinessProfile,
  invoices: Invoice[],
  existingInvoice: Invoice | null
): Promise<{ invoice: Invoice; handoffFromGuest: boolean }> {
  const cloudDraft = loadDraftInvoice({ mode: 'cloud', orgId });
  if (cloudDraft) {
    const chosen = reconcileDraftWithCache(orgId, existingInvoice) ?? cloudDraft;
    return { invoice: chosen, handoffFromGuest: false };
  }

  if (existingInvoice) {
    return { invoice: existingInvoice, handoffFromGuest: false };
  }

  const guestDraft = loadDraftInvoice({ mode: 'guest' });
  if (isMeaningfulDraft(guestDraft, DEFAULT_BUSINESS_PROFILE)) {
    const colliding = invoices.some(
      (i) => i.invoiceNumber.toLowerCase() === guestDraft!.invoiceNumber.toLowerCase()
    );
    const resolvedNumber = colliding
      ? await cloudRepo.getNextInvoiceNumber(invoices)
      : guestDraft!.invoiceNumber;
    const handoffDraft: Invoice = {
      ...guestDraft!,
      id: `inv-handoff-${Date.now()}`,
      clientId: undefined,
      invoiceNumber: resolvedNumber,
      updatedAt: new Date().toISOString(),
    };
    saveDraftInvoice(handoffDraft, { mode: 'cloud', orgId });
    return { invoice: handoffDraft, handoffFromGuest: true };
  }

  const nextNum = await cloudRepo.getNextInvoiceNumber(invoices);
  return {
    invoice: createBlankInvoice(profile, nextNum, {
      withSampleItem: invoices.length === 0,
    }),
    handoffFromGuest: false,
  };
}

function writeWarmCloudWorkspaceEntry(entry: WarmCloudWorkspaceEntry): void {
  cloudWorkspaceCache.set(makeCacheKey(entry.userId, entry.orgId), entry);
  lastActiveOrgIdByUser.set(entry.userId, entry.orgId);
}

function patchWarmCloudWorkspaceEntry(
  userId: string | null,
  orgId: string | null,
  updater: (entry: WarmCloudWorkspaceEntry) => WarmCloudWorkspaceEntry
): void {
  if (!userId || !orgId) return;
  const key = makeCacheKey(userId, orgId);
  const existing = cloudWorkspaceCache.get(key);
  if (!existing || existing.userId !== userId || existing.orgId !== orgId) return;
  const next = updater(existing);
  cloudWorkspaceCache.set(key, {
    ...next,
    updatedAt: Date.now(),
  });
}

export function clearCloudWorkspaceCache(userId?: string): void {
  bumpCacheGeneration(userId);
  if (typeof window !== 'undefined') {
    try {
      if (userId) {
        window.sessionStorage.removeItem(`egretbill_ws_meta_${userId}`);
      } else {
        const metaKeys: string[] = [];
        for (let i = 0; i < window.sessionStorage.length; i += 1) {
          const key = window.sessionStorage.key(i);
          if (key && key.startsWith('egretbill_ws_meta_')) {
            metaKeys.push(key);
          }
        }
        for (const key of metaKeys) {
          window.sessionStorage.removeItem(key);
        }
      }
    } catch {
      /* sessionStorage blocked */
    }
  }
  if (userId) {
    const prefix = `${userId}:`;
    for (const key of Array.from(cloudWorkspaceCache.keys())) {
      if (key.startsWith(prefix)) {
        cloudWorkspaceCache.delete(key);
      }
    }
    lastActiveOrgIdByUser.delete(userId);
    inFlightWarmByUser.delete(userId);
    cloudRepoByUser.delete(userId);
    return;
  }
  cloudWorkspaceCache.clear();
  lastActiveOrgIdByUser.clear();
  inFlightWarmByUser.clear();
  cloudRepoByUser.clear();
}

export async function warmCloudWorkspaceCache(userId: string): Promise<void> {
  if (typeof window === 'undefined' || !userId) return;

  const existingPromise = inFlightWarmByUser.get(userId);
  if (existingPromise) {
    await existingPromise;
    return;
  }

  const existingEntry = getWarmCloudWorkspaceEntry(userId);
  if (existingEntry && Date.now() - existingEntry.updatedAt < WARM_PREFETCH_TTL_MS) {
    return;
  }

  const startGen = getCacheGeneration(userId);
  let promise: Promise<WarmCloudWorkspaceEntry | null> | null = null;
  promise = (async (): Promise<WarmCloudWorkspaceEntry | null> => {
    try {
      const cloudRepo = getOrCreateCloudRepo(userId);
      const [ws, prof, cls, itms, invs] = await Promise.all([
        cloudRepo.getWorkspace(),
        cloudRepo.getProfile(),
        cloudRepo.listClients(),
        cloudRepo.listItems(),
        cloudRepo.listInvoices(),
      ]);

      if (getCacheGeneration(userId) !== startGen) {
        return null;
      }

      const orgId = ws.organization.id;
      const priorOrgEntry = cloudWorkspaceCache.get(makeCacheKey(userId, orgId));
      const { invoice, handoffFromGuest } = await resolveInitialCloudInvoice(
        cloudRepo,
        orgId,
        prof,
        invs,
        priorOrgEntry?.currentInvoice ?? null
      );

      if (getCacheGeneration(userId) !== startGen) {
        return null;
      }

      const entry: WarmCloudWorkspaceEntry = {
        userId,
        orgId,
        planInfo: workspaceToPlanInfo(ws),
        quotaState: workspaceToQuotaState(ws),
        profile: prof,
        clients: cls,
        items: itms,
        invoices: invs,
        currentInvoice: invoice,
        handoffFromGuest: priorOrgEntry?.handoffFromGuest || handoffFromGuest,
        updatedAt: Date.now(),
      };
      writeWarmCloudWorkspaceEntry(entry);
      return entry;
    } catch {
      return null;
    } finally {
      if (inFlightWarmByUser.get(userId) === promise) {
        inFlightWarmByUser.delete(userId);
      }
    }
  })();

  inFlightWarmByUser.set(userId, promise);
  await promise;
}

export function hasClientSessionHint(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const key = window.sessionStorage.key(i);
      if (key && key.startsWith('egretbill_ws_meta_')) {
        return true;
      }
    }
  } catch {
    /* sessionStorage blocked */
  }
  try {
    const cookieMatch = /(?:^|;\s*)__client_uat=([^;]+)/.exec(document.cookie || '');
    const rawUat = cookieMatch?.[1]?.trim();
    if (rawUat && rawUat !== '0') {
      return true;
    }
    // Clerk's short-lived session JWT (plain or suffixed `__session_<id>`) also means "signed in".
    if (/(?:^|;\s*)__session(?:_[^=;]+)?=[^;\s]+/.test(document.cookie || '')) {
      return true;
    }
  } catch {
    /* cookie read blocked */
  }
  return false;
}

export function useRepository() {
  const { data: session, isPending: isSessionPending } = useSession();
  const authSignOut = useSignOut();
  const sessionUserId = session?.user?.id ?? null;
  const mode: WorkspaceMode = sessionUserId ? 'cloud' : 'guest';

  const initialWarm = getWarmCloudWorkspaceEntry(sessionUserId);

  const localRepo = useMemo(() => new LocalRepository(), []);
  const repo: InvoiceRepository = useMemo(() => {
    if (!sessionUserId) {
      return localRepo;
    }
    return getOrCreateCloudRepo(sessionUserId);
  }, [localRepo, sessionUserId]);

  const [isWorkspaceLoading, setIsWorkspaceLoading] = useState<boolean>(
    () => (sessionUserId && initialWarm ? false : true)
  );
  const [isRevalidating, setIsRevalidating] = useState<boolean>(
    () => Boolean(sessionUserId && initialWarm)
  );
  const [workspaceError, setWorkspaceError] = useState<RepoError | null>(null);
  const [planInfo, setPlanInfo] = useState<WorkspacePlanInfo>(
    () => initialWarm?.planInfo ?? GUEST_PLAN_INFO
  );
  const [quotaState, setQuotaState] = useState<PdfQuotaState | undefined>(
    () => initialWarm?.quotaState
  );

  const [profile, setProfile] = useState<BusinessProfile>(
    () => initialWarm?.profile ?? DEFAULT_BUSINESS_PROFILE
  );
  const [clients, setClients] = useState<Client[]>(() => initialWarm?.clients ?? []);
  const [items, setItems] = useState<ReusableItem[]>(() => initialWarm?.items ?? []);
  const [invoices, setInvoices] = useState<Invoice[]>(() => initialWarm?.invoices ?? []);
  const [currentInvoice, setCurrentInvoice] = useState<Invoice | null>(
    () => initialWarm?.currentInvoice ?? null
  );
  const [builderSessionKey, setBuilderSessionKey] = useState<number>(0);

  const [handoffMessage, setHandoffMessage] = useState<string | null>(() =>
    initialWarm?.handoffFromGuest
      ? 'We kept your unsaved invoice draft ready — click Save Invoice to save it to your cloud workspace.'
      : null
  );
  const [localDataStatus, setLocalDataStatus] = useState<LocalDataDetectionResult | null>(null);
  const [showMigrationWizard, setShowMigrationWizard] = useState<boolean>(false);
  const [migrationVersion, setMigrationVersion] = useState<number>(0);

  const draftRef = useRef<Invoice | null>(initialWarm?.currentInvoice ?? null);
  const handoffFromGuestRef = useRef<boolean>(Boolean(initialWarm?.handoffFromGuest));
  const loadIdRef = useRef<number>(0);
  const orgIdRef = useRef<string | null>(initialWarm?.orgId ?? null);
  const prevSessionUserIdRef = useRef<string | null>(sessionUserId);
  const guestLoadedRef = useRef<boolean>(false);

  const draftScope: DraftScope = useMemo(
    () => (mode === 'cloud' && planInfo.orgId ? { mode: 'cloud', orgId: planInfo.orgId } : { mode: 'guest' }),
    [mode, planInfo.orgId]
  );
  const draftScopeRef = useRef<DraftScope>(draftScope);
  useEffect(() => {
    draftScopeRef.current = draftScope;
    orgIdRef.current = planInfo.orgId;
  }, [draftScope, planInfo.orgId]);

  const applyWarmEntryToState = useCallback(
    (
      entry: WarmCloudWorkspaceEntry,
      opts?: { preserveCurrentBuilder?: boolean }
    ) => {
      const cloudScope: DraftScope = { mode: 'cloud', orgId: entry.orgId };
      draftScopeRef.current = cloudScope;
      orgIdRef.current = entry.orgId;

      setPlanInfo(entry.planInfo);
      setQuotaState(entry.quotaState);
      setProfile(entry.profile);
      setClients(entry.clients);
      setItems(entry.items);
      setInvoices(entry.invoices);

      if (!opts?.preserveCurrentBuilder || !draftRef.current) {
        const reconciled = reconcileDraftWithCache(entry.orgId, entry.currentInvoice);
        const isSameInvoice = Boolean(
          draftRef.current &&
            reconciled &&
            draftRef.current.id === reconciled.id &&
            draftRef.current.updatedAt === reconciled.updatedAt
        );
        draftRef.current = reconciled;
        handoffFromGuestRef.current = entry.handoffFromGuest;
        if (!isSameInvoice) {
          setCurrentInvoice(reconciled);
          setBuilderSessionKey((k) => k + 1);
        }
        setHandoffMessage(
          entry.handoffFromGuest
            ? 'We kept your unsaved invoice draft ready — click Save Invoice to save it to your cloud workspace.'
            : null
        );
      } else {
        const reconciled = reconcileDraftWithCache(orgIdRef.current, draftRef.current);
        if (reconciled && reconciled !== draftRef.current) {
          draftRef.current = reconciled;
          setCurrentInvoice(reconciled);
          setBuilderSessionKey((k) => k + 1);
        }
      }
      setIsWorkspaceLoading(false);
    },
    []
  );

  const runCloudMigrationDetection = useCallback(
    async (
      loadId: number,
      ws: { organizationId: string; role: string },
      skipAutoMigrationOpen?: boolean
    ) => {
      const detected = await detectLocalBrowserData();
      if (loadIdRef.current !== loadId) return;
      setLocalDataStatus(detected);

      const canImportLocalData = ws.role === 'owner' || ws.role === 'admin';
      if (
        canImportLocalData &&
        !skipAutoMigrationOpen &&
        detected.hasRealData &&
        !isOrgMigrated(ws.organizationId) &&
        !isOrgDismissed(ws.organizationId)
      ) {
        setShowMigrationWizard(true);
      }
    },
    []
  );

  const fetchAndSyncCloudWorkspace = useCallback(
    async (
      loadId: number,
      userId: string,
      opts?: { preserveCurrentBuilder?: boolean; skipAutoMigrationOpen?: boolean; silent?: boolean }
    ) => {
      const cloudRepo = repo as CloudRepository;
      const startGen = getCacheGeneration(userId);
      const [ws, prof, cls, itms, invs] = await Promise.all([
        cloudRepo.getWorkspace(),
        cloudRepo.getProfile(),
        cloudRepo.listClients(),
        cloudRepo.listItems(),
        cloudRepo.listInvoices(),
      ]);

      if (loadIdRef.current !== loadId || getCacheGeneration(userId) !== startGen) return;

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

      let nextBuilderInvoice = draftRef.current;
      let nextHandoffFlag = handoffFromGuestRef.current;

      if (!opts?.preserveCurrentBuilder || !draftRef.current) {
        const priorEntry = cloudWorkspaceCache.get(makeCacheKey(userId, ws.organization.id));
        const resolved = await resolveInitialCloudInvoice(
          cloudRepo,
          ws.organization.id,
          prof,
          invs,
          priorEntry?.currentInvoice ?? null
        );
        if (loadIdRef.current !== loadId || getCacheGeneration(userId) !== startGen) return;

        nextBuilderInvoice = resolved.invoice;
        nextHandoffFlag = resolved.handoffFromGuest;
        draftRef.current = resolved.invoice;
        handoffFromGuestRef.current = resolved.handoffFromGuest;
        setCurrentInvoice(resolved.invoice);
        setBuilderSessionKey((k) => k + 1);
        if (resolved.handoffFromGuest) {
          setHandoffMessage(
            'We kept your unsaved invoice draft ready — click Save Invoice to save it to your cloud workspace.'
          );
        }
      } else {
        const reconciled = reconcileDraftWithCache(ws.organization.id, draftRef.current);
        if (reconciled && reconciled !== draftRef.current) {
          nextBuilderInvoice = reconciled;
          draftRef.current = reconciled;
          setCurrentInvoice(reconciled);
          setBuilderSessionKey((k) => k + 1);
        }
      }

      writeWarmCloudWorkspaceEntry({
        userId,
        orgId: ws.organization.id,
        planInfo: nextPlanInfo,
        quotaState: nextQuotaState,
        profile: prof,
        clients: cls,
        items: itms,
        invoices: invs,
        currentInvoice: nextBuilderInvoice,
        handoffFromGuest: nextHandoffFlag,
        updatedAt: Date.now(),
      });

      if (!opts?.silent) {
        setIsWorkspaceLoading(false);
      }

      await runCloudMigrationDetection(
        loadId,
        { organizationId: ws.organization.id, role: ws.role },
        opts?.skipAutoMigrationOpen
      );
    },
    [repo, runCloudMigrationDetection]
  );

  const loadWorkspace = useCallback(
    async (opts?: {
      preserveCurrentBuilder?: boolean;
      skipAutoMigrationOpen?: boolean;
      forceRefresh?: boolean;
    }) => {
      const loadId = ++loadIdRef.current;
      setWorkspaceError(null);

      if (!sessionUserId) {
        if (!draftRef.current || opts?.forceRefresh) {
          setIsWorkspaceLoading(true);
        }
        // Guest Mode
        try {
          const [prof, cls, itms, invs] = await Promise.all([
            localRepo.getProfile(),
            localRepo.listClients(),
            localRepo.listItems(),
            localRepo.listInvoices(),
          ]);

          if (loadIdRef.current !== loadId) return;

          setPlanInfo(GUEST_PLAN_INFO);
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

          guestLoadedRef.current = true;
          setIsWorkspaceLoading(false);

          // Fetch guest PDF quota non-blocking in background so Guest /builder renders immediately
          void fetchPdfQuota()
            .then((quota) => {
              if (loadIdRef.current === loadId && quota) {
                setQuotaState(quota);
              }
            })
            .catch(() => {});
        } catch (err) {
          if (loadIdRef.current !== loadId) return;
          console.error('Failed to load guest workspace:', err);
          setIsWorkspaceLoading(false);
        }
        return;
      }

      // Cloud Mode — NEVER fall back to local IndexedDB on error
      if (!opts?.forceRefresh) {
        const warmEntry = getWarmCloudWorkspaceEntry(sessionUserId);
        if (warmEntry) {
          applyWarmEntryToState(warmEntry, {
            preserveCurrentBuilder: opts?.preserveCurrentBuilder || Boolean(draftRef.current),
          });
          // Silent background revalidation: keep current builder intact while refreshing lists/planInfo
          setIsRevalidating(true);
          void fetchAndSyncCloudWorkspace(loadId, sessionUserId, {
            preserveCurrentBuilder: true,
            skipAutoMigrationOpen: opts?.skipAutoMigrationOpen,
            silent: true,
          })
            .catch(() => {})
            .finally(() => {
              if (loadIdRef.current === loadId) {
                setIsRevalidating(false);
              }
            });
          return;
        }

        const pendingWarm = inFlightWarmByUser.get(sessionUserId);
        if (pendingWarm) {
          const hasEditParam =
            typeof window !== 'undefined' &&
            new URLSearchParams(window.location.search).has('edit');
          if (!draftRef.current) {
            setIsWorkspaceLoading(true);
          }
          if (hasEditParam) {
            setIsRevalidating(true);
          }
          const resolvedWarm = await pendingWarm;
          if (loadIdRef.current !== loadId) return;
          if (resolvedWarm) {
            applyWarmEntryToState(resolvedWarm, {
              preserveCurrentBuilder: opts?.preserveCurrentBuilder || Boolean(draftRef.current),
            });
            if (hasEditParam) {
              void fetchAndSyncCloudWorkspace(loadId, sessionUserId, {
                preserveCurrentBuilder: true,
                skipAutoMigrationOpen: opts?.skipAutoMigrationOpen,
                silent: true,
              })
                .catch(() => {})
                .finally(() => {
                  if (loadIdRef.current === loadId) {
                    setIsRevalidating(false);
                  }
                });
            }
            await runCloudMigrationDetection(
              loadId,
              {
                organizationId: resolvedWarm.orgId,
                role: resolvedWarm.planInfo.role,
              },
              opts?.skipAutoMigrationOpen
            );
            return;
          }
          if (hasEditParam) {
            setIsRevalidating(false);
          }
        }
      }

      if (opts?.forceRefresh || !draftRef.current) {
        setIsWorkspaceLoading(true);
      }
      setIsRevalidating(false);

      try {
        await fetchAndSyncCloudWorkspace(loadId, sessionUserId, {
          preserveCurrentBuilder: opts?.preserveCurrentBuilder,
          skipAutoMigrationOpen: opts?.skipAutoMigrationOpen,
          silent: false,
        });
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
    [
      applyWarmEntryToState,
      fetchAndSyncCloudWorkspace,
      localRepo,
      runCloudMigrationDetection,
      sessionUserId,
    ]
  );

  useEffect(() => {
    const prevUserId = prevSessionUserIdRef.current;
    if (prevUserId !== sessionUserId) {
      if (prevUserId) {
        clearCloudWorkspaceCache(prevUserId);
      }
      draftRef.current = null;
      handoffFromGuestRef.current = false;
      orgIdRef.current = null;
      guestLoadedRef.current = false;
      prevSessionUserIdRef.current = sessionUserId;
    }

    if (isSessionPending && (sessionUserId || hasClientSessionHint())) return;
    if (!sessionUserId && guestLoadedRef.current && !isSessionPending) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        void loadWorkspace();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isSessionPending, loadWorkspace, sessionUserId]);

  const refreshCloudMeta = useCallback(async () => {
    if (mode !== 'cloud') {
      const q = await fetchPdfQuota();
      if (q) setQuotaState(q);
      return;
    }
    try {
      const ws = await (repo as CloudRepository).getWorkspace();
      const nextPlan = workspaceToPlanInfo(ws);
      const nextQuota = workspaceToQuotaState(ws);
      setPlanInfo(nextPlan);
      setQuotaState(nextQuota);
      patchWarmCloudWorkspaceEntry(sessionUserId, ws.organization.id, (entry) => ({
        ...entry,
        planInfo: nextPlan,
        quotaState: nextQuota,
      }));
    } catch {
      const q = await fetchPdfQuota();
      if (q) setQuotaState(q);
    }
  }, [mode, repo, sessionUserId]);

  const updateQuotaFromHeaders = useCallback((q?: QuotaInfo) => {
    if (!q) return;
    setQuotaState((prev) => {
      const next = prev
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
          };
      if (mode === 'cloud') {
        patchWarmCloudWorkspaceEntry(sessionUserId, orgIdRef.current, (entry) => ({
          ...entry,
          quotaState: next,
        }));
      }
      return next;
    });
  }, [
    mode,
    planInfo.effectivePlan,
    planInfo.isTrial,
    planInfo.trialDaysLeft,
    planInfo.trialEndsAt,
    sessionUserId,
  ]);

  const showInBuilder = useCallback(
    (inv: Invoice, opts?: { resetEditor?: boolean }) => {
      draftRef.current = inv;
      saveDraftInvoice(inv, draftScopeRef.current);
      setCurrentInvoice(inv);
      if (mode === 'cloud') {
        patchWarmCloudWorkspaceEntry(sessionUserId, orgIdRef.current, (entry) => ({
          ...entry,
          currentInvoice: inv,
        }));
      }
      if (opts?.resetEditor !== false) {
        setBuilderSessionKey((k) => k + 1);
      }
    },
    [mode, sessionUserId]
  );

  const handleBuilderChange = useCallback(
    (inv: Invoice) => {
      draftRef.current = inv;
      saveDraftInvoice(inv, draftScopeRef.current);
      if (mode === 'cloud') {
        patchWarmCloudWorkspaceEntry(sessionUserId, orgIdRef.current, (entry) => ({
          ...entry,
          currentInvoice: inv,
        }));
      }
    },
    [mode, sessionUserId]
  );

  const syncDraftToCurrentInvoice = useCallback(() => {
    if (draftRef.current) {
      setCurrentInvoice(draftRef.current);
    }
  }, []);

  const refreshClients = useCallback(async () => {
    const cls = await repo.listClients();
    setClients(cls);
    if (mode === 'cloud') {
      patchWarmCloudWorkspaceEntry(sessionUserId, orgIdRef.current, (entry) => ({
        ...entry,
        clients: cls,
      }));
    }
  }, [mode, repo, sessionUserId]);

  const refreshItems = useCallback(async () => {
    const itms = await repo.listItems();
    setItems(itms);
    if (mode === 'cloud') {
      patchWarmCloudWorkspaceEntry(sessionUserId, orgIdRef.current, (entry) => ({
        ...entry,
        items: itms,
      }));
    }
  }, [mode, repo, sessionUserId]);

  const refreshInvoices = useCallback(async () => {
    const invs = await repo.listInvoices();
    setInvoices(invs);
    if (mode === 'cloud') {
      patchWarmCloudWorkspaceEntry(sessionUserId, orgIdRef.current, (entry) => ({
        ...entry,
        invoices: invs,
      }));
    }
  }, [mode, repo, sessionUserId]);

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

      if (mode === 'cloud') {
        patchWarmCloudWorkspaceEntry(sessionUserId, orgIdRef.current, (entry) => ({
          ...entry,
          currentInvoice: saved,
          handoffFromGuest: false,
        }));
      }

      // Intentionally do NOT increment builderSessionKey so InvoiceBuilder preserves its toast & scroll
      return saved;
    },
    [mode, refreshInvoices, repo, sessionUserId]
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
        estimateSignatureType: null,
        estimateSignatureData: null,
        estimateSignerTitle: null,
        estimateSignerEmail: null,
        attachments: [],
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
      if (mode === 'cloud') {
        patchWarmCloudWorkspaceEntry(sessionUserId, orgIdRef.current, (entry) => ({
          ...entry,
          invoices: updatedList,
        }));
      }
      if (currentInvoice?.id === id || draftRef.current?.id === id) {
        const nextNum = await repo.getNextInvoiceNumber(updatedList);
        showInBuilder(createBlankInvoice(profile, nextNum), { resetEditor: true });
      }
    },
    [currentInvoice?.id, mode, profile, repo, sessionUserId, showInBuilder]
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
    if (mode === 'cloud') {
      patchWarmCloudWorkspaceEntry(sessionUserId, orgIdRef.current, (entry) => ({
        ...entry,
        items: itms,
      }));
    }
    return itms;
  }, [mode, repo, sessionUserId]);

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
      if (mode === 'cloud') {
        patchWarmCloudWorkspaceEntry(sessionUserId, orgIdRef.current, (entry) => ({
          ...entry,
          profile: saved,
        }));
      }
      return saved;
    },
    [mode, repo, sessionUserId]
  );

  const patchProfile = useCallback(
    (patch: Partial<BusinessProfile>) => {
      setProfile((prev) => {
        const next: BusinessProfile = { ...prev, ...patch };
        if (mode === 'cloud') {
          patchWarmCloudWorkspaceEntry(sessionUserId, orgIdRef.current, (entry) => ({
            ...entry,
            profile: next,
          }));
        }
        return next;
      });
    },
    [mode, sessionUserId]
  );

  const resetProfile = useCallback(async (): Promise<BusinessProfile> => {
    const reset = await repo.resetProfile();
    setProfile(reset);
    if (mode === 'cloud') {
      patchWarmCloudWorkspaceEntry(sessionUserId, orgIdRef.current, (entry) => ({
        ...entry,
        profile: reset,
      }));
    }
    return reset;
  }, [mode, repo, sessionUserId]);

  const uploadLogo = useCallback(
    async (file: File): Promise<{ logoBase64?: string; logoUrl?: string }> => {
      const res = await repo.uploadLogo(file);
      setProfile((prev) => {
        const next: BusinessProfile = {
          ...prev,
          logoBase64: res.logoBase64 !== undefined ? res.logoBase64 : '',
          logoUrl: res.logoUrl !== undefined ? res.logoUrl : prev.logoUrl,
        };
        if (mode === 'cloud') {
          patchWarmCloudWorkspaceEntry(sessionUserId, orgIdRef.current, (entry) => ({
            ...entry,
            profile: next,
          }));
        }
        return next;
      });
      return res;
    },
    [mode, repo, sessionUserId]
  );

  const removeLogo = useCallback(async (): Promise<void> => {
    await repo.removeLogo();
    setProfile((prev) => {
      const next: BusinessProfile = { ...prev, logoBase64: '', logoUrl: null };
      if (mode === 'cloud') {
        patchWarmCloudWorkspaceEntry(sessionUserId, orgIdRef.current, (entry) => ({
          ...entry,
          profile: next,
        }));
      }
      return next;
    });
  }, [mode, repo, sessionUserId]);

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
      if (mode === 'cloud') {
        patchWarmCloudWorkspaceEntry(sessionUserId, orgIdRef.current, (entry) => ({
          ...entry,
          profile: prof,
          clients: cls,
          items: itms,
          invoices: invs,
        }));
      }
      await refreshCloudMeta();
      return summary;
    },
    [mode, refreshCloudMeta, repo, sessionUserId]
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
    clearCloudWorkspaceCache(sessionUserId ?? undefined);
    setShowMigrationWizard(false);
    setHandoffMessage(null);
    handoffFromGuestRef.current = false;
    await authSignOut();
  }, [authSignOut, sessionUserId]);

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
      await loadWorkspace({
        preserveCurrentBuilder: false,
        skipAutoMigrationOpen: true,
        forceRefresh: true,
      });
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
      clearCloudWorkspaceCache(sessionUserId ?? undefined);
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
      draftRef.current = null;
      await loadWorkspace({
        preserveCurrentBuilder: false,
        skipAutoMigrationOpen: true,
        forceRefresh: true,
      });
    },
    [loadWorkspace, sessionUserId]
  );

  return {
    mode,
    isSessionPending,
    isWorkspaceLoading,
    isRevalidating,
    workspaceError,
    retryLoadWorkspace: () => loadWorkspace({ forceRefresh: true }),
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
    patchProfile,
    resetProfile,
    uploadLogo,
    removeLogo,

    importBackup,
    clearLocalData,
    signOut: handleSignOut,
  };
}
