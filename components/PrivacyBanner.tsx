'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { ShieldCheck, HardDrive, Cloud, Download, Trash2, X } from 'lucide-react';
import { useTranslation } from '../lib/i18n/LanguageContext';
import type { WorkspaceMode } from '../lib/repo/types';

interface PrivacyStripProps {
  onOpenDetails: () => void;
  onDismiss: () => void;
}

/** Non-blocking, dismissible privacy & capability info strip for first-time Guest visitors. */
export function PrivacyStrip({ onOpenDetails, onDismiss }: PrivacyStripProps) {
  const { t } = useTranslation();

  return (
    <div
      role="status"
      className="no-print mb-2.5 sm:mb-3 rounded-xl border border-slate-200 bg-white px-3 py-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex items-center justify-between gap-2 text-xs"
    >
      <div className="flex items-center gap-1.5 min-w-0">
        <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
        <p className="text-[11px] sm:text-xs text-slate-700 leading-tight">
          {t('privacyStripText')}
        </p>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={onOpenDetails}
          className="px-2 py-0.5 text-[11px] font-semibold text-emerald-800 hover:text-emerald-950 hover:bg-emerald-50 rounded-md transition-colors cursor-pointer whitespace-nowrap"
        >
          {t('privacyStripDetails')}
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss privacy notice"
          className="text-slate-400 hover:text-slate-800 hover:bg-slate-100 min-w-[22px] min-h-[22px] inline-flex items-center justify-center rounded-md transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

interface PrivacyModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode?: WorkspaceMode;
}

export function PrivacyModal({ isOpen, onClose, mode = 'guest' }: PrivacyModalProps) {
  const { t } = useTranslation();

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isCloud = mode === 'cloud';

  const handleClearLocalData = async () => {
    if (typeof window === 'undefined') return;
    if (!window.confirm(t('confirmClearLocalData'))) return;
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (key && (key.startsWith('fig_') || key === 'fi_cookie_consent')) {
          toRemove.push(key);
        }
      }
      for (const key of toRemove) {
        window.localStorage.removeItem(key);
      }
    } catch {
      /* ignore storage errors */
    }
    try {
      if ('indexedDB' in window && window.indexedDB) {
        await Promise.all(
          ['FreeInvoiceGeneratorDB', 'fig_autobackup_db'].map(
            (dbName) =>
              new Promise<void>((resolve) => {
                const req = window.indexedDB.deleteDatabase(dbName);
                req.onsuccess = () => resolve();
                req.onerror = () => resolve();
                req.onblocked = () => resolve();
              })
          )
        );
      }
    } catch {
      /* ignore IndexedDB errors */
    }
    window.location.reload();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto font-sans"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 shadow-2xl relative space-y-5">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 text-slate-400 hover:text-slate-900 p-1.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
          aria-label="Close"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
          <div className="p-2.5 bg-emerald-50 text-emerald-800 rounded-xl border border-emerald-200 shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="pr-6">
            <h3
              id="privacy-modal-title"
              className="text-base font-bold tracking-tight text-slate-900"
            >
              {t('privacyModalTitle')}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">{t('privacyModalSubtitle')}</p>
          </div>
        </div>

        {/* Mode-Aware Highlighted Banner Notice */}
        <div className="bg-[#0F172A] text-white rounded-xl p-4 space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
            <span className="font-semibold text-white text-xs">
              {isCloud ? t('privacyModalBannerHeaderCloud') : t('privacyModalBannerHeader')}
            </span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            {isCloud ? t('privacyModalBannerSubCloud') : t('privacyModalBannerSub')}
          </p>
        </div>

        <div className="space-y-3 text-xs text-slate-600 leading-relaxed">
          <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
            <div className="flex items-center gap-2 font-semibold text-slate-900 text-xs">
              <HardDrive className="w-4 h-4 text-slate-700 shrink-0" />
              <span>{t('privacyModalStorageTitle')}</span>
            </div>
            <p className="text-slate-600 text-[11px] leading-relaxed">{t('privacyModalStorageDesc')}</p>
          </div>

          <div className="p-3.5 bg-emerald-50/70 rounded-xl border border-emerald-200 space-y-1">
            <div className="flex items-center gap-2 font-semibold text-emerald-950 text-xs">
              <Cloud className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>{t('privacyModalCloudTitle')}</span>
            </div>
            <p className="text-emerald-900 text-[11px] leading-relaxed">{t('privacyModalCloudDesc')}</p>
          </div>

          <div className="p-3.5 bg-amber-50/70 rounded-xl border border-amber-200 space-y-1">
            <div className="flex items-center gap-2 font-semibold text-amber-950 text-xs">
              <Download className="w-4 h-4 text-amber-700 shrink-0" />
              <span>{t('privacyModalScopeTitle')}</span>
            </div>
            <p className="text-amber-900 text-[11px] leading-relaxed">{t('privacyModalScopeDesc')}</p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/privacy"
              onClick={onClose}
              className="text-xs font-semibold text-slate-700 hover:text-slate-900 underline underline-offset-2"
            >
              Read the full privacy policy
            </Link>
            <button
              type="button"
              onClick={() => void handleClearLocalData()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:text-rose-900 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t('btnClearLocalData')}</span>
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto px-5 py-2.5 text-xs font-semibold text-white bg-[#0F172A] hover:bg-slate-800 rounded-lg shadow-xs transition-colors cursor-pointer"
          >
            {t('privacyModalBtnUnderstand')}
          </button>
        </div>
      </div>
    </div>
  );
}
