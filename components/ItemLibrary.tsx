'use client';

import React, { useState, useEffect } from 'react';
import { ReusableItem, UNIT_TYPES } from '../lib/types';
import { FREE_CLOUD_LIMITS } from '../lib/entitlements';
import { isReadOnlyRole } from '../lib/roles';
import { GUEST_PLAN_INFO, RepoError, type WorkspacePlanInfo } from '../lib/repo/types';
import { formatCurrency } from '../lib/calculations';
import { useTranslation } from '../lib/i18n/LanguageContext';
import { CloudCapAlert, CloudUsagePill } from './CloudCapBanner';
import {
  Package,
  Search,
  Plus,
  Edit2,
  Trash2,
  AlertCircle,
  Sparkles,
  X,
} from 'lucide-react';

interface ItemLibraryProps {
  items: ReusableItem[];
  currencySymbol: string;
  currencyCode: string;
  planInfo?: WorkspacePlanInfo;
  onSaveItem: (item: ReusableItem) => Promise<ReusableItem | void>;
  onDeleteItem: (itemId: string) => Promise<void>;
  onRestorePresets?: () => Promise<unknown>;
  onAddItemToInvoice?: (item: ReusableItem) => void;
}

const INPUT_CLS =
  'w-full rounded-lg border border-slate-200 bg-white text-slate-900 px-3 py-2 text-xs focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10';
const LABEL_CLS = 'block text-[11px] font-semibold text-slate-600 mb-1.5';

export function ItemLibrary({
  items,
  currencySymbol,
  currencyCode,
  planInfo = GUEST_PLAN_INFO,
  onSaveItem,
  onDeleteItem,
  onRestorePresets,
  onAddItemToInvoice,
}: ItemLibraryProps) {
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<Partial<ReusableItem> | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [capAlert, setCapAlert] = useState<{ current?: number; limit?: number } | null>(null);
  const isReadOnlyViewer = isReadOnlyRole(planInfo.role);
  const [listError, setListError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isRestoringPresets, setIsRestoringPresets] = useState(false);

  useEffect(() => {
    if (!isModalOpen && !deleteConfirmId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsModalOpen(false);
        setDeleteConfirmId(null);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isModalOpen, deleteConfirmId]);

  const filteredItems = items.filter(
    (i) =>
      i.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (i.description || '').toLowerCase().includes(searchQuery.toLowerCase())
  );

  const handleOpenAdd = () => {
    setEditingItem({
      id: `item-${Date.now()}`,
      name: '',
      description: '',
      unitType: 'hour',
      defaultUnitPrice: 0,
      taxable: true,
    });
    setModalError(null);
    setCapAlert(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (item: ReusableItem) => {
    setEditingItem(item);
    setModalError(null);
    setCapAlert(null);
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem?.name?.trim()) {
      setModalError('Item name is required.');
      return;
    }

    const itemToSave: ReusableItem = {
      id: editingItem.id || `item-${Date.now()}`,
      name: editingItem.name.trim(),
      description: editingItem.description?.trim() || '',
      unitType: editingItem.unitType || 'hour',
      defaultUnitPrice: Math.max(0, editingItem.defaultUnitPrice || 0),
      taxable: editingItem.taxable ?? true,
      createdAt: editingItem.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setIsSaving(true);
    setModalError(null);
    setCapAlert(null);
    try {
      await onSaveItem(itemToSave);
      setIsModalOpen(false);
      setEditingItem(null);
    } catch (err) {
      if (err instanceof RepoError && err.code === 'PLAN_LIMIT_REACHED') {
        setCapAlert({ current: err.meta?.current, limit: err.meta?.limit });
      } else if (err instanceof RepoError) {
        setModalError(err.userMessage);
      } else {
        setModalError('Could not save item. Please try again.');
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleLoadStarterPresets = async () => {
    if (!onRestorePresets) return;
    setIsRestoringPresets(true);
    setListError(null);
    try {
      await onRestorePresets();
    } catch (err) {
      if (err instanceof RepoError) {
        setListError(err.userMessage);
      } else {
        setListError('Could not load starter presets. Please try again.');
      }
    } finally {
      setIsRestoringPresets(false);
    }
  };

  const handleDelete = async (id: string) => {
    setListError(null);
    try {
      await onDeleteItem(id);
    } catch (err) {
      setListError(
        err instanceof RepoError
          ? err.userMessage
          : 'Could not delete item. Please try again.'
      );
    } finally {
      setDeleteConfirmId(null);
    }
  };

  return (
    <div className="space-y-5 font-sans">
      {/* Top Header & Search Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 bg-slate-100 text-slate-900 rounded-xl border border-slate-200 flex items-center justify-center shrink-0">
            <Package className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                {t('tabItemLibrary')}
              </h2>
              <span className="px-2 py-0.5 text-[11px] font-mono tabular-nums font-semibold rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                {items.length}
              </span>
              {planInfo.effectivePlan === 'free' && (
                <CloudUsagePill
                  resource="items"
                  current={items.length}
                  limit={planInfo.cloudLimits?.maxItems ?? FREE_CLOUD_LIMITS.maxItems}
                />
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Save reusable services and products for 1-click insertion into invoices.
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative">
            <label htmlFor="items-search" className="sr-only">
              {t('phItemSearch')}
            </label>
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              id="items-search"
              name="itemSearch"
              type="text"
              autoComplete="off"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('phItemSearch')}
              aria-label={t('phItemSearch')}
              className="pl-9 pr-4 py-2 text-xs rounded-lg border border-slate-200 bg-slate-50 text-slate-900 w-full sm:w-64 focus:outline-none focus:border-slate-900 focus:bg-white transition-colors"
            />
          </div>

          {!isReadOnlyViewer && (
            <button
              type="button"
              onClick={handleOpenAdd}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-xs transition-colors cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Add Saved Item</span>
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

      {/* Items List */}
      {filteredItems.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="w-12 h-12 rounded-xl bg-slate-100 border border-slate-200 text-slate-400 flex items-center justify-center mx-auto">
            <Package className="w-6 h-6" />
          </div>
          <p className="text-sm font-bold text-slate-900">{t('msgNoItems')}</p>
          <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
            Save standard rates and services here to pick them from dropdowns when building invoices.
          </p>
          {!isReadOnlyViewer && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleOpenAdd}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Saved Item</span>
              </button>
              {items.length === 0 && onRestorePresets && (
                <button
                  type="button"
                  disabled={isRestoringPresets}
                  onClick={() => void handleLoadStarterPresets()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-emerald-700" />
                  <span>{isRestoringPresets ? 'Loading...' : 'Load Starter Presets'}</span>
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Desktop Ledger Table (md+) */}
          <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px] tracking-wider font-semibold">
                    <th className="py-3 px-4">Item &amp; Description</th>
                    <th className="py-3 px-4">Unit Type</th>
                    <th className="py-3 px-4 text-right">Default Price</th>
                    <th className="py-3 px-4 text-center">Tax Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredItems.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50/90 transition-colors">
                      <td className="py-3.5 px-4 max-w-md">
                        <p className="font-semibold text-slate-900">{item.name}</p>
                        {item.description && (
                          <p className="text-slate-500 text-[11px] mt-0.5 line-clamp-1">
                            {item.description}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 font-mono capitalize">
                        {item.unitType}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatCurrency(item.defaultUnitPrice, currencyCode, currencySymbol)}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 text-[11px] font-semibold rounded-full border ${
                            item.taxable
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                        >
                          {item.taxable ? 'Taxable' : 'Non-Taxable'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        {isReadOnlyViewer ? (
                          <span className="text-[11px] text-slate-400">Read-only</span>
                        ) : (
                          <div className="flex items-center justify-end gap-1">
                            {onAddItemToInvoice && (
                              <button
                                type="button"
                                onClick={() => onAddItemToInvoice(item)}
                                className="px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-lg transition-colors border border-emerald-200 mr-1.5 cursor-pointer"
                                title="Add to active invoice draft"
                              >
                                + Add to Invoice
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(item)}
                              className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                              title={t('btnEdit')}
                              aria-label={`Edit ${item.name}`}
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteConfirmId(item.id)}
                              className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                              title={t('btnDelete')}
                              aria-label={`Delete ${item.name}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Item Cards (< md, zero horizontal overflow) */}
          <div className="md:hidden space-y-3">
            {filteredItems.map((item) => (
              <div
                key={item.id}
                className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-slate-900 truncate">{item.name}</h3>
                    {item.description && (
                      <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">{item.description}</p>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-mono font-bold text-slate-900 tabular-nums">
                      {formatCurrency(item.defaultUnitPrice, currencyCode, currencySymbol)}
                    </p>
                    <p className="text-[11px] text-slate-500 capitalize">per {item.unitType}</p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <span
                    className={`px-2 py-0.5 text-[10px] font-semibold rounded-full border ${
                      item.taxable
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                    }`}
                  >
                    {item.taxable ? 'Taxable' : 'Non-Taxable'}
                  </span>

                  {!isReadOnlyViewer && (
                    <div className="flex items-center gap-1.5">
                      {onAddItemToInvoice && (
                        <button
                          type="button"
                          onClick={() => onAddItemToInvoice(item)}
                          className="px-2.5 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg cursor-pointer"
                        >
                          + Add
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(item)}
                        className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
                        aria-label={`Edit ${item.name}`}
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmId(item.id)}
                        className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                        aria-label={`Delete ${item.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Add / Edit Modal */}
      {isModalOpen && editingItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="item-modal-title"
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4 z-50"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsModalOpen(false);
          }}
        >
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 id="item-modal-title" className="text-sm font-bold text-slate-900">
                {editingItem.createdAt ? 'Edit Reusable Item' : 'Add Reusable Item'}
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
                resource="items"
                current={capAlert.current}
                limit={capAlert.limit}
                onDismiss={() => setCapAlert(null)}
              />
            )}

            {modalError && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
              <div>
                <label htmlFor="item-modal-name" className={LABEL_CLS}>
                  Item / Service Name <span className="text-rose-500">*</span>
                </label>
                <input
                  id="item-modal-name"
                  name="itemName"
                  type="text"
                  required
                  autoComplete="off"
                  value={editingItem.name || ''}
                  onChange={(e) => setEditingItem({ ...editingItem, name: e.target.value })}
                  placeholder="e.g. Web Design Consultation"
                  className={INPUT_CLS}
                />
              </div>

              <div>
                <label htmlFor="item-modal-description" className={LABEL_CLS}>
                  Description
                </label>
                <textarea
                  id="item-modal-description"
                  name="itemDescription"
                  rows={2}
                  value={editingItem.description || ''}
                  onChange={(e) => setEditingItem({ ...editingItem, description: e.target.value })}
                  placeholder="Detailed work breakdown or specifications"
                  className={INPUT_CLS}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="item-modal-unit-type" className={LABEL_CLS}>
                    Unit Type
                  </label>
                  <select
                    id="item-modal-unit-type"
                    name="itemUnitType"
                    value={editingItem.unitType || 'hour'}
                    onChange={(e) => setEditingItem({ ...editingItem, unitType: e.target.value })}
                    className={INPUT_CLS}
                  >
                    {UNIT_TYPES.map((u) => (
                      <option key={u.value} value={u.value}>
                        {u.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="item-modal-price" className={LABEL_CLS}>
                    Default Price ({currencySymbol})
                  </label>
                  <input
                    id="item-modal-price"
                    name="itemDefaultUnitPrice"
                    type="number"
                    step="any"
                    min="0"
                    value={editingItem.defaultUnitPrice === 0 ? '' : editingItem.defaultUnitPrice || ''}
                    onChange={(e) =>
                      setEditingItem({
                        ...editingItem,
                        defaultUnitPrice: e.target.value === '' ? 0 : parseFloat(e.target.value) || 0,
                      })
                    }
                    onFocus={(e) => e.target.select()}
                    placeholder="0.00"
                    className={`${INPUT_CLS} font-mono tabular-nums text-right`}
                  />
                </div>
              </div>

              <div className="pt-1">
                <label htmlFor="item-modal-taxable" className="flex items-center gap-2 cursor-pointer">
                  <input
                    id="item-modal-taxable"
                    name="itemTaxable"
                    type="checkbox"
                    checked={editingItem.taxable ?? true}
                    onChange={(e) => setEditingItem({ ...editingItem, taxable: e.target.checked })}
                    className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                  />
                  <span className="font-medium text-slate-800">Taxable item by default</span>
                </label>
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
                  {isSaving ? t('btnSaving') : 'Save Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteConfirmId && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-item-title"
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4 z-50"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDeleteConfirmId(null);
          }}
        >
          <div className="bg-white rounded-xl border border-slate-200 p-6 max-w-sm w-full space-y-4 shadow-xl">
            <h3 id="delete-item-title" className="text-sm font-bold text-slate-900">
              Delete Item Preset?
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Are you sure you want to remove this item from your library?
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
