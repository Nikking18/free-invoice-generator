import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET as LLMS_TXT_GET } from '../../app/llms.txt/route';
import { LanguageProvider, useTranslation } from '../i18n/LanguageContext';
import { APP_TRANSLATIONS, INVOICE_LABELS } from '../i18n/translations';

const ROOT = resolve(__dirname, '../..');

function readRepoFile(relPath: string): string {
  return readFileSync(resolve(ROOT, relPath), 'utf8');
}

function TranslationProbe() {
  const { appLanguage, t } = useTranslation();
  return React.createElement(
    'div',
    null,
    `${appLanguage}::${t('btnSaveInvoice')}`
  );
}

describe('R2a UI Cleanup — Milestone B English-Only UI, Pricing & Footer', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('locks APP_TRANSLATIONS to English only while keeping INVOICE_LABELS for en/es/fr/de', () => {
    expect(Object.keys(APP_TRANSLATIONS)).toEqual(['en']);
    expect(Object.keys(INVOICE_LABELS).sort()).toEqual(['de', 'en', 'es', 'fr']);
  });

  it('falls back to English when legacy localStorage fig_app_language is de, fr, or es', () => {
    for (const legacyLang of ['de', 'fr', 'es', 'invalid']) {
      vi.stubGlobal('window', {});
      vi.stubGlobal('localStorage', {
        getItem: (key: string) => (key === 'fig_app_language' ? legacyLang : null),
        setItem: vi.fn(),
      });

      const html = renderToStaticMarkup(
        React.createElement(LanguageProvider, null, React.createElement(TranslationProbe))
      );
      expect(html).toContain(`en::${APP_TRANSLATIONS.en.btnSaveInvoice}`);
    }
  });

  it('removes UI language <select> dropdowns from BlogHeader, Login, and Sign-Up pages', () => {
    const blogHeader = readRepoFile('components/BlogHeader.tsx');
    expect(blogHeader).not.toMatch(/<select\b/);
    expect(blogHeader).not.toContain('setAppLanguage');

    const loginPage = readRepoFile('app/login/[[...login]]/page.tsx');
    expect(loginPage).not.toMatch(/<select\b/);
    expect(loginPage).not.toContain('setAppLanguage');

    const signUpPage = readRepoFile('app/sign-up/[[...sign-up]]/page.tsx');
    expect(signUpPage).not.toMatch(/<select\b/);
    expect(signUpPage).not.toContain('setAppLanguage');
  });

  it('adds /tools Free Invoice Tools link to SiteFooter', () => {
    const footer = readRepoFile('components/SiteFooter.tsx');
    expect(footer).toContain('href="/tools"');
  });

  it('frames /llms.txt and /pricing for English-speaking SMBs with optional beta XRechnung and preserves invariants', async () => {
    const res = await LLMS_TXT_GET();
    expect(res.status).toBe(200);
    const llmsTxt = await res.text();

    expect(llmsTxt).toContain('English (EN)');
    expect(llmsTxt).not.toContain('Languages Supported: English (EN), Spanish (ES), French (FR), German (DE)');
    expect(llmsTxt).toContain('optional beta');
    expect(llmsTxt).toContain('12-tool');
    expect(llmsTxt).toContain('BILL');
    expect(llmsTxt).toContain('Invoice2go');
    expect(llmsTxt).toContain('up to 5 free Accountant & Approver seats');
    expect(llmsTxt).not.toMatch(/observer seats/i);

    const pricingPage = readRepoFile('app/pricing/page.tsx');
    const pricingClient = readRepoFile('components/PricingPageClient.tsx');
    expect(pricingPage).not.toMatch(/English,\s*Spanish,\s*French/i);
    expect(pricingClient).not.toMatch(/English,\s*Spanish,\s*French/i);
    expect(pricingClient).toMatch(/XRechnung/i);
  });
});
