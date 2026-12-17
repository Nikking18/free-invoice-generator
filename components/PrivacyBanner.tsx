'use client';

import React from 'react';
import Link from 'next/link';
import { ShieldCheck, HardDrive, Cloud, Download, X } from 'lucide-react';
import { useTranslation } from '../lib/i18n/LanguageContext';
import type { WorkspaceMode } from '../lib/repo/types';

interface PrivacyModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode?: WorkspaceMode;
}

export function PrivacyModal({ isOpen, onClose, mode = 'guest' }: PrivacyModalProps) {
  const { t } = useTranslation();

  if (!isOpen) return null;

  const isCloud = mode === 'cloud';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/70 backdrop-blur-xs p-4 overflow-y-auto font-sans animate-in fade-in duration-200"
    >
      <div className="bg-white border border-gray-200 rounded-sm max-w-lg w-full p-6 shadow-2xl relative space-y-4">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-gray-400 hover:text-gray-900 p-1 rounded-sm hover:bg-gray-100 transition-colors cursor-pointer"
          aria-label="Close"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center space-x-3 border-b border-gray-100 pb-3">
          <div className="p-2.5 bg-emerald-50 text-emerald-800 rounded-sm border border-emerald-200 shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h3
              id="privacy-modal-title"
              className="text-base font-bold uppercase tracking-tight text-gray-900"
            >
              {t('privacyModalTitle')}
            </h3>
            <p className="text-xs text-gray-500">{t('privacyModalSubtitle')}</p>
          </div>
        </div>

        {/* Mode-Aware Highlighted Banner Notice */}
        <div className="bg-gray-900 text-white rounded-sm p-3.5 space-y-1.5 shadow-xs">
          <div className="flex items-center space-x-2">
            <div className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
            <span className="font-bold text-white uppercase tracking-wider text-[11px]">
              {isCloud ? t('privacyModalBannerHeaderCloud') : t('privacyModalBannerHeader')}
            </span>
          </div>
          <p className="text-xs text-gray-300 leading-relaxed">
            {isCloud ? t('privacyModalBannerSubCloud') : t('privacyModalBannerSub')}
          </p>
        </div>

        <div className="space-y-3 text-xs text-gray-600 leading-relaxed">
          <div className="p-3 bg-gray-50 rounded-sm border border-gray-200 space-y-1">
            <div className="flex items-center space-x-2 font-bold text-gray-900 text-xs">
              <HardDrive className="w-4 h-4 text-gray-700 shrink-0" />
              <span>{t('privacyModalStorageTitle')}</span>
            </div>
            <p className="text-gray-600 text-[11px]">{t('privacyModalStorageDesc')}</p>
          </div>

          <div className="p-3 bg-emerald-50 rounded-sm border border-emerald-200 space-y-1">
            <div className="flex items-center space-x-2 font-bold text-emerald-900 text-xs">
              <Cloud className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>{t('privacyModalCloudTitle')}</span>
            </div>
            <p className="text-emerald-800 text-[11px]">{t('privacyModalCloudDesc')}</p>
          </div>

          <div className="p-3 bg-amber-50 rounded-sm border border-amber-200 space-y-1">
            <div className="flex items-center space-x-2 font-bold text-amber-900 text-xs">
              <Download className="w-4 h-4 text-amber-700 shrink-0" />
              <span>{t('privacyModalScopeTitle')}</span>
            </div>
            <p className="text-amber-800 text-[11px]">{t('privacyModalScopeDesc')}</p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-gray-100">
          <Link
            href="/privacy"
            onClick={onClose}
            className="text-xs font-semibold text-gray-700 hover:text-black underline underline-offset-2"
          >
            Read the full privacy policy
          </Link>
          <button
            onClick={onClose}
            className="w-full sm:w-auto px-6 py-2.5 text-xs font-bold uppercase tracking-wider text-white bg-gray-900 hover:bg-gray-800 rounded-sm shadow-xs transition-colors cursor-pointer"
          >
            {t('privacyModalBtnUnderstand')}
          </button>
        </div>
      </div>
    </div>
  );
}
