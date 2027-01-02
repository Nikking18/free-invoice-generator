'use client';

import React, { useCallback, useRef, useState } from 'react';
import Link from 'next/link';
import { useDialogA11y } from '../hooks/useDialogA11y';
import { Client } from '../lib/types';
import { FREE_CLOUD_LIMITS } from '../lib/entitlements';
import { isReadOnlyRole } from '../lib/roles';
import { GUEST_PLAN_INFO, RepoError, type WorkspaceMode, type WorkspacePlanInfo } from '../lib/repo/types';
import { useTranslation } from '../lib/i18n/LanguageContext';
import { CloudCapAlert, CloudUsagePill } from './CloudCapBanner';
import {
  Users,
  Search,
  Plus,
  Edit2,
  Trash2,
  FilePlus,
  Mail,
  Phone,
  MapPin,
  Building,
  FileText,
  AlertCircle,
  X,
  FileSpreadsheet,
  Copy,
  Check,
  ExternalLink,
  Download,
  RefreshCw,
  Link2,
  Link2Off,
  Loader2,
  Lock,
} from 'lucide-react';

interface ClientManagementProps {
  clients: Client[];
  mode?: WorkspaceMode;
  planInfo?: WorkspacePlanInfo;
  onSaveClient: (client: Client) => Promise<Client | void>;
  onDeleteClient: (clientId: string) => Promise<void>;
  onCreateInvoiceForClient: (client: Client) => void;
}

const INPUT_CLS =
  'w-full rounded-lg border border-slate-200 bg-white text-slate-900 px-3 py-2 text-xs focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10';
const LABEL_CLS = 'block text-[11px] font-semibold text-slate-600 mb-1.5';

export function ClientManagement({
  clients,
  mode,
  planInfo = GUEST_PLAN_INFO,
  onSaveClient,
  onDeleteClient,
  onCreateInvoiceForClient,
}: ClientManagementProps) {
  const { t } = useTranslation();
  const isCloudMode = (mode ?? planInfo.mode) === 'cloud';
  const canUseStatements =
    planInfo.effectivePlan === 'pro' || planInfo.effectivePlan === 'business';
  const [searchQuery, setSearchQuery] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<Partial<Client> | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [statementClient, setStatementClient] = useState<Client | null>(null);
  const [statementTokens, setStatementTokens] = useState<Record<string, string | null>>({});
  const [statementLoading, setStatementLoading] = useState(false);
  const [statementError, setStatementError] = useState<string | null>(null);
  const [statementCopied, setStatementCopied] = useState(false);
  const [hubCopiedClientId, setHubCopiedClientId] = useState<string | null>(null);
  const [hubCopyLoadingId, setHubCopyLoadingId] = useState<string | null>(null);
  const isReadOnlyViewer = isReadOnlyRole(planInfo.role);
  const [modalError, setModalError] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [capAlert, setCapAlert] = useState<{ current?: number; limit?: number } | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const editDialogRef = useRef<HTMLDivElement>(null);
  const statementDialogRef = useRef<HTMLDivElement>(null);
  const deleteDialogRef = useRef<HTMLDivElement>(null);

  const closeEditModal = useCallback(() => setIsModalOpen(false), []);
  const closeStatementModal = useCallback(() => setStatementClient(null), []);
  const closeDeleteModal = useCallback(() => setDeleteConfirmId(null), []);

  useDialogA11y(Boolean(isModalOpen && editingClient), closeEditModal, editDialogRef);
  useDialogA11y(Boolean(statementClient), closeStatementModal, statementDialogRef);
  useDialogA11y(Boolean(deleteConfirmId), closeDeleteModal, deleteDialogRef);

  const filteredClients = clients.filter(
    (c) =>
      c.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (c.company || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (c.email || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (c.taxId || '').toLowerCase().includes(searchQuery.toLowerCase())
  );

  const handleOpenAdd = () => {
    setEditingClient({
      id: `client-${Date.now()}`,
      name: '',
      company: '',
      email: '',
      phone: '',
      taxId: '',
      address: '',
      notes: '',
    });
    setModalError(null);
    setCapAlert(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (client: Client) => {
    setEditingClient(client);
    setModalError(null);
    setCapAlert(null);
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingClient?.name?.trim()) {
      setModalError('Client Name is required.');
      return;
    }

    if (editingClient.email?.trim()) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(editingClient.email.trim())) {
        setModalError('Please enter a valid email address (e.g. name@example.com).');
        return;
      }
    }

    const clientToSave: Client = {
      id: editingClient.id || `client-${Date.now()}`,
      name: editingClient.name.trim(),
      company: editingClient.company?.trim(),
      email: editingClient.email?.trim() || '',
      phone: editingClient.phone?.trim(),
      taxId: editingClient.taxId?.trim(),
      address: editingClient.address?.trim() || '',
      notes: editingClient.notes?.trim(),
      createdAt: editingClient.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setIsSaving(true);
    setModalError(null);
    setCapAlert(null);
    try {
      await onSaveClient(clientToSave);
      setIsModalOpen(false);
      setEditingClient(null);
    } catch (err) {
      if (err instanceof RepoError && err.code === 'PLAN_LIMIT_REACHED') {
        setCapAlert({ current: err.meta?.current, limit: err.meta?.limit });
      } else if (err instanceof RepoError) {
        setModalError(err.userMessage);
      } else {
        setModalError('Could not save client. Please try again.');
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    setListError(null);
    try {
      await onDeleteClient(id);
    } catch (err) {
      setListError(
        err instanceof RepoError
          ? err.userMessage
          : 'Could not delete client. Please try again.'
      );
    } finally {
      setDeleteConfirmId(null);
    }
  };

  const getActiveStatementToken = (client: Client | null): string | null => {
    if (!client) return null;
    if (Object.prototype.hasOwnProperty.call(statementTokens, client.id)) {
      return statementTokens[client.id] ?? null;
    }
    return client.statementToken ?? null;
  };

  const requestStatementShare = async (clientId: string, rotate: boolean) => {
    setStatementLoading(true);
    setStatementError(null);
    try {
      const res = await fetch(`/api/v1/clients/${encodeURIComponent(clientId)}/statement`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ rotate }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        statementToken?: string | null;
        message?: string;
      };
      if (!res.ok || !data.statementToken) {
        throw new Error(data.message || 'Could not generate statement link.');
      }
      setStatementTokens((prev) => ({ ...prev, [clientId]: data.statementToken ?? null }));
    } catch (err) {
      setStatementError(
        err instanceof Error ? err.message : 'Could not generate statement link.'
      );
    } finally {
      setStatementLoading(false);
    }
  };

  const handleOpenStatement = async (client: Client) => {
    setStatementClient(client);
    setStatementError(null);
    setStatementCopied(false);
    if (!canUseStatements) {
      return;
    }
    const existingToken = getActiveStatementToken(client);
    if (existingToken) return;

    if (isReadOnlyViewer) {
      setStatementLoading(true);
      try {
        const res = await fetch(`/api/v1/clients/${encodeURIComponent(client.id)}/statement`, {
          cache: 'no-store',
          credentials: 'same-origin',
        });
        const data = (await res.json().catch(() => ({}))) as {
          statementToken?: string | null;
          message?: string;
        };
        if (!res.ok) {
          throw new Error(data.message || 'Could not load statement.');
        }
        setStatementTokens((prev) => ({
          ...prev,
          [client.id]: data.statementToken ?? null,
        }));
      } catch (err) {
        setStatementError(
          err instanceof Error ? err.message : 'Could not load statement.'
        );
      } finally {
        setStatementLoading(false);
      }
      return;
    }

    await requestStatementShare(client.id, false);
  };

  const handleRevokeStatement = async (clientId: string) => {
    if (isReadOnlyViewer) return;
    setStatementLoading(true);
    setStatementError(null);
    setStatementCopied(false);
    try {
      const res = await fetch(`/api/v1/clients/${encodeURIComponent(clientId)}/statement`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        throw new Error(data.message || 'Could not revoke statement link.');
      }
      setStatementTokens((prev) => ({ ...prev, [clientId]: null }));
    } catch (err) {
      setStatementError(
        err instanceof Error ? err.message : 'Could not revoke statement link.'
      );
    } finally {
      setStatementLoading(false);
    }
  };

  const handleCopyStatementLink = async (path: string) => {
    const fullUrl =
      typeof window !== 'undefined' ? `${window.location.origin}${path}` : path;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setStatementCopied(true);
      setTimeout(() => setStatementCopied(false), 2000);
    } catch {
      setStatementError('Could not copy link automatically. Please copy it from the box.');
    }
  };

  const handleCopyClientHubQuick = async (client: Client) => {
    if (!canUseStatements) {
      setStatementClient(client);
      return;
    }
    let token = getActiveStatementToken(client);
    if (!token) {
      setHubCopyLoadingId(client.id);
      try {
        const res = await fetch(`/api/v1/clients/${encodeURIComponent(client.id)}/statement`, {
          method: isReadOnlyViewer ? 'GET' : 'POST',
          credentials: 'same-origin',
          headers: isReadOnlyViewer ? undefined : { 'Content-Type': 'application/json' },
          body: isReadOnlyViewer ? undefined : JSON.stringify({ rotate: false }),
        });
        const data = (await res.json().catch(() => ({}))) as { statementToken?: string | null };
        if (res.ok && data.statementToken) {
          token = data.statementToken;
          setStatementTokens((prev) => ({ ...prev, [client.id]: token }));
        }
      } catch {
        // Fallback to opening statement modal
      } finally {
        setHubCopyLoadingId(null);
      }
    }
    if (!token) {
      void handleOpenStatement(client);
      return;
    }
    const fullUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/s/${encodeURIComponent(token)}`
        : `/s/${encodeURIComponent(token)}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setHubCopiedClientId(client.id);
      setTimeout(() => setHubCopiedClientId((prev) => (prev === client.id ? null : prev)), 2000);
    } catch {
      void handleOpenStatement(client);
    }
  };

  return (
    <div className="space-y-5 font-sans">
      {/* Top Header & Search Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col lg:flex-row lg:items-center lg:flex-wrap justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 bg-slate-100 text-slate-900 rounded-xl border border-slate-200 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                {t('tabClients')}
              </h1>
              <span className="px-2 py-0.5 text-[11px] font-mono tabular-nums font-semibold rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                {clients.length}
              </span>
              {planInfo.effectivePlan === 'free' && (
                <CloudUsagePill
                  resource="clients"
                  current={clients.length}
                  limit={planInfo.cloudLimits?.maxClients ?? FREE_CLOUD_LIMITS.maxClients}
                />
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Manage repeat client profiles for instant invoice autofill.
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 min-w-0">
          <div className="relative min-w-0">
            <label htmlFor="clients-search" className="sr-only">
              {t('phClientSearch')}
            </label>
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              id="clients-search"
              name="clientSearch"
              type="text"
              autoComplete="off"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('phClientSearch')}
              aria-label={t('phClientSearch')}
              className="pl-9 pr-4 py-2 text-xs rounded-lg border border-slate-200 bg-slate-50 text-slate-900 placeholder:text-[#5A6C61] w-full sm:w-56 focus:outline-none focus:border-slate-900 focus-visible:ring-2 focus-visible:ring-[#112A1F]/30 focus:bg-white transition-colors"
            />
          </div>

          {!isReadOnlyViewer && (
            <button
              type="button"
              onClick={handleOpenAdd}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-xs transition-colors cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>{t('btnAddClient')}</span>
            </button>
          )}
        </div>
      </div>

      {listError && (
        <div
          role="alert"
          className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-950 flex items-center justify-between"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{listError}</span>
          </div>
          <button
            type="button"
            onClick={() => setListError(null)}
            aria-label="Dismiss"
            className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-slate-500 hover:text-slate-800 rounded-lg cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Clients Grid */}
      {filteredClients.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="w-12 h-12 rounded-xl bg-slate-100 border border-slate-200 text-slate-400 flex items-center justify-center mx-auto">
            <Users className="w-6 h-6" />
          </div>
          <p className="text-sm font-bold text-slate-900">{t('msgNoClients')}</p>
          <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
            {searchQuery
              ? 'No saved clients match your search query.'
              : 'Add client contacts here to quickly autofill billing addresses and tax IDs on new invoices.'}
          </p>
          {!isReadOnlyViewer && (
            <button
              type="button"
              onClick={handleOpenAdd}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{t('btnAddClient')}</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredClients.map((client) => (
            <div
              key={client.id}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between hover:border-slate-300 transition-colors"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-sm font-bold text-slate-900 truncate">{client.name}</h2>
                    {client.company && (
                      <p className="text-xs text-slate-600 font-medium flex items-center gap-1.5 mt-0.5 truncate">
                        <Building className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{client.company}</span>
                      </p>
                    )}
                  </div>

                  {!isReadOnlyViewer && (
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(client)}
                        className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                        title={t('btnEdit')}
                        aria-label={`Edit ${client.name}`}
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmId(client.id)}
                        className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                        title={t('btnDelete')}
                        aria-label={`Delete ${client.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5 text-xs text-slate-600 pt-3 border-t border-slate-100">
                  {client.email && (
                    <p className="flex items-center gap-2 min-w-0">
                      <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{client.email}</span>
                    </p>
                  )}
                  {client.phone && (
                    <p className="flex items-center gap-2">
                      <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{client.phone}</span>
                    </p>
                  )}
                  {client.taxId && (
                    <p className="flex items-center gap-2 min-w-0">
                      <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate font-mono text-[11px]">Tax ID: {client.taxId}</span>
                    </p>
                  )}
                  {client.address && (
                    <p className="flex items-start gap-2">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                      <span className="line-clamp-2 whitespace-pre-line text-slate-500">
                        {client.address}
                      </span>
                    </p>
                  )}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                  Saved {new Date(client.createdAt).toLocaleDateString()}
                </span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {isCloudMode && (
                    <>
                      <button
                        type="button"
                        disabled={hubCopyLoadingId === client.id}
                        onClick={() => void handleCopyClientHubQuick(client)}
                        title={
                          canUseStatements
                            ? 'Copy no-login Client Hub link'
                            : 'Client Hub link requires Pro or Business'
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#112A1F] bg-[#EFF5F0] hover:bg-[#DCE9DF] border border-[#D4DFD7] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {hubCopiedClientId === client.id ? (
                          <Check className="w-3.5 h-3.5 text-[#1A6E35]" aria-hidden="true" />
                        ) : canUseStatements ? (
                          <Link2 className="w-3.5 h-3.5 text-[#1A6E35]" aria-hidden="true" />
                        ) : (
                          <Lock className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
                        )}
                        <span>
                          {hubCopiedClientId === client.id ? 'Copied Hub Link' : 'Copy Client Hub Link'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleOpenStatement(client)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer"
                      >
                        {canUseStatements ? (
                          <FileSpreadsheet className="w-3.5 h-3.5 text-slate-600" />
                        ) : (
                          <Lock className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
                        )}
                        <span>Statement</span>
                        {!canUseStatements && (
                          <span className="px-1.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-[10px] font-semibold text-amber-800">
                            Pro
                          </span>
                        )}
                      </button>
                    </>
                  )}
                  {!isReadOnlyViewer && (
                    <button
                      type="button"
                      onClick={() => onCreateInvoiceForClient(client)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors cursor-pointer"
                    >
                      <FilePlus className="w-3.5 h-3.5" />
                      <span>Create Invoice</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add / Edit Client Modal */}
      {isModalOpen && editingClient && (
        <div
          ref={editDialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby="client-modal-title"
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4 z-50 focus:outline-none"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsModalOpen(false);
          }}
        >
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 id="client-modal-title" className="text-sm font-bold text-slate-900">
                {editingClient.createdAt ? 'Edit Client Profile' : 'Add New Client'}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                aria-label="Close dialog"
                className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {capAlert && (
              <CloudCapAlert
                resource="clients"
                current={capAlert.current}
                limit={capAlert.limit}
                onDismiss={() => setCapAlert(null)}
              />
            )}

            {modalError && (
              <div
                role="alert"
                className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
              <div>
                <label htmlFor="client-modal-name" className={LABEL_CLS}>
                  Client Name <span className="text-rose-700">*</span>
                </label>
                <input
                  id="client-modal-name"
                  name="clientName"
                  type="text"
                  required
                  autoComplete="name"
                  value={editingClient.name || ''}
                  onChange={(e) => setEditingClient({ ...editingClient, name: e.target.value })}
                  placeholder="e.g. Sarah Jenkins"
                  className={INPUT_CLS}
                />
              </div>

              <div>
                <label htmlFor="client-modal-company" className={LABEL_CLS}>
                  Company Name
                </label>
                <input
                  id="client-modal-company"
                  name="clientCompany"
                  type="text"
                  autoComplete="organization"
                  value={editingClient.company || ''}
                  onChange={(e) => setEditingClient({ ...editingClient, company: e.target.value })}
                  placeholder="e.g. Jenkins Media Group"
                  className={INPUT_CLS}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="client-modal-email" className={LABEL_CLS}>
                    Email
                  </label>
                  <input
                    id="client-modal-email"
                    name="clientEmail"
                    type="email"
                    autoComplete="email"
                    value={editingClient.email || ''}
                    onChange={(e) => setEditingClient({ ...editingClient, email: e.target.value })}
                    placeholder="sarah@jenkins.com"
                    className={INPUT_CLS}
                  />
                </div>
                <div>
                  <label htmlFor="client-modal-phone" className={LABEL_CLS}>
                    Phone
                  </label>
                  <input
                    id="client-modal-phone"
                    name="clientPhone"
                    type="tel"
                    autoComplete="tel"
                    value={editingClient.phone || ''}
                    onChange={(e) => setEditingClient({ ...editingClient, phone: e.target.value })}
                    placeholder="(555) 000-0000"
                    className={INPUT_CLS}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="client-modal-tax-id" className={LABEL_CLS}>
                  {t('lblClientTaxId')}
                </label>
                <input
                  id="client-modal-tax-id"
                  name="clientTaxId"
                  type="text"
                  autoComplete="off"
                  value={editingClient.taxId || ''}
                  onChange={(e) => setEditingClient({ ...editingClient, taxId: e.target.value })}
                  placeholder="e.g. GSTIN12345678 or XX-XXXXXXX"
                  className={`${INPUT_CLS} font-mono`}
                />
              </div>

              <div>
                <label htmlFor="client-modal-address" className={LABEL_CLS}>
                  Billing Address
                </label>
                <textarea
                  id="client-modal-address"
                  name="clientAddress"
                  autoComplete="street-address"
                  rows={2}
                  value={editingClient.address || ''}
                  onChange={(e) => setEditingClient({ ...editingClient, address: e.target.value })}
                  placeholder="Street Address, City, State ZIP"
                  className={INPUT_CLS}
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  {t('btnCancel')}
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  {isSaving ? t('btnSaving') : 'Save Client'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Share Payable Statement Modal */}
      {statementClient && (() => {
        const activeToken = getActiveStatementToken(statementClient);
        const relativePath = activeToken ? `/s/${encodeURIComponent(activeToken)}` : null;
        const pdfPath = activeToken ? `/s/${encodeURIComponent(activeToken)}/pdf` : null;
        const displayUrl = relativePath
          ? typeof window !== 'undefined'
            ? `${window.location.origin}${relativePath}`
            : relativePath
          : '';

        return (
          <div
            ref={statementDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="client-statement-modal-title"
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4 z-50 focus:outline-none"
            onClick={(e) => {
              if (e.target === e.currentTarget) setStatementClient(null);
            }}
          >
            <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-4 shadow-xl">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="min-w-0">
                  <h3 id="client-statement-modal-title" className="text-sm font-bold text-slate-900 truncate">
                    Share Payable Statement
                  </h3>
                  <p className="text-[11px] text-slate-500 truncate mt-0.5">
                    {statementClient.name}
                    {statementClient.company ? ` · ${statementClient.company}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setStatementClient(null)}
                  aria-label="Close statement dialog"
                  className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-xs text-slate-600 leading-relaxed">
                Share a live summary of all open and partial invoices for this client, with a PDF download and 0% platform fee payment option.
              </p>

              {statementError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{statementError}</span>
                </div>
              )}

              {!canUseStatements ? (
                <div className="space-y-3.5 text-xs">
                  <div className="rounded-xl bg-amber-50/70 border border-amber-200 p-4 space-y-2 text-amber-950">
                    <p className="font-semibold flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-hidden="true" />
                      <span>Pro or Business Plan Required</span>
                    </p>
                    <p className="text-amber-900 leading-relaxed">
                      Upgrade to Pro or Business to generate live payable Client Statements,
                      multi-invoice PDF summaries, and shareable client portal links.
                    </p>
                    <Link
                      href="/pricing?plan=pro"
                      className="inline-flex items-center justify-center px-3.5 py-2 rounded-lg bg-[#047857] hover:bg-[#065F46] text-white text-xs font-semibold transition-colors"
                    >
                      Upgrade to Pro
                    </Link>
                  </div>
                  {activeToken && !isReadOnlyViewer && (
                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500">
                        Previously shared link is still active.
                      </span>
                      <button
                        type="button"
                        disabled={statementLoading}
                        onClick={() => void handleRevokeStatement(statementClient.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg disabled:opacity-50 cursor-pointer"
                      >
                        <Link2Off className="w-3.5 h-3.5" />
                        <span>Revoke Link</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : statementLoading && !activeToken ? (
                <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Preparing statement link...</span>
                </div>
              ) : relativePath && pdfPath ? (
                <div className="space-y-3.5 text-xs">
                  <div>
                    <label htmlFor="client-statement-url" className={LABEL_CLS}>
                      Public Statement Link
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="client-statement-url"
                        type="text"
                        readOnly
                        value={displayUrl}
                        onFocus={(e) => e.target.select()}
                        className={`${INPUT_CLS} font-mono text-[11px] bg-slate-50`}
                      />
                      <button
                        type="button"
                        onClick={() => void handleCopyStatementLink(relativePath)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg shrink-0 cursor-pointer"
                      >
                        {statementCopied ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-700" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <a
                      href={relativePath}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Open Statement</span>
                    </a>
                    <a
                      href={pdfPath}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download Statement PDF</span>
                    </a>
                  </div>

                  {!isReadOnlyViewer && (
                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={statementLoading}
                        onClick={() => void requestStatementShare(statementClient.id, true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg disabled:opacity-50 cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${statementLoading ? 'animate-spin' : ''}`} />
                        <span>Rotate Link</span>
                      </button>
                      <button
                        type="button"
                        disabled={statementLoading}
                        onClick={() => void handleRevokeStatement(statementClient.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg disabled:opacity-50 cursor-pointer"
                      >
                        <Link2Off className="w-3.5 h-3.5" />
                        <span>Revoke Link</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3 text-xs">
                  <p className="text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3">
                    No active share link for this client&apos;s statement.
                  </p>
                  {!isReadOnlyViewer && (
                    <button
                      type="button"
                      disabled={statementLoading}
                      onClick={() => void requestStatementShare(statementClient.id, false)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 cursor-pointer"
                    >
                      {statementLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Generate Statement Link</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* Delete Confirmation Modal */}
      {deleteConfirmId && (
        <div
          ref={deleteDialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-client-title"
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4 z-50 focus:outline-none"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDeleteConfirmId(null);
          }}
        >
          <div className="bg-white rounded-xl border border-slate-200 p-6 max-w-sm w-full space-y-4 shadow-xl">
            <h3 id="delete-client-title" className="text-sm font-bold text-slate-900">
              Delete Client Profile?
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Are you sure you want to remove this client? Saved invoices associated with this client will remain intact.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmId(null)}
                className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                {t('btnCancel')}
              </button>
              <button
                type="button"
                onClick={() => handleDelete(deleteConfirmId)}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
              >
                {t('btnConfirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
