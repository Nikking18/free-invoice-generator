import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/font/google', () => ({
  Bricolage_Grotesque: () => ({ variable: '--font-display' }),
  Figtree: () => ({ variable: '--font-sans' }),
  Instrument_Serif: () => ({ variable: '--font-serif' }),
  Martian_Mono: () => ({ variable: '--font-mono' }),
}));

import { getClerkCspOrigins, getClerkCspOriginsFromKey } from '../clerkCsp';
import manifest from '../../app/manifest';
import { metadata as layoutMetadata } from '../../app/layout';
import nextConfig from '../../next.config';

const REPO_ROOT = path.resolve(__dirname, '../..');

function readRepoFile(relPath: string): string {
  return readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

describe('EgretBill rebrand & zero-downtime Clerk CSP helper', () => {
  it('derives Clerk CSP origins from valid pk_live_ and pk_test_ keys and rejects invalid input', () => {
    const liveKey = `pk_live_${Buffer.from('clerk.example-live.test$', 'utf8').toString('base64')}`;
    expect(getClerkCspOriginsFromKey(liveKey)).toEqual([
      'https://clerk.example-live.test',
      'https://accounts.example-live.test',
    ]);

    const testKey = `pk_test_${Buffer.from('warm-egret-12.clerk.accounts.dev$', 'utf8').toString('base64')}`;
    expect(getClerkCspOriginsFromKey(testKey)).toEqual([
      'https://warm-egret-12.clerk.accounts.dev',
    ]);

    expect(getClerkCspOriginsFromKey(undefined)).toEqual([]);
    expect(getClerkCspOriginsFromKey('')).toEqual([]);
    expect(getClerkCspOriginsFromKey('not_a_clerk_key')).toEqual([]);
    expect(getClerkCspOriginsFromKey(`pk_live_${Buffer.from('bad host/path$', 'utf8').toString('base64')}`)).toEqual([]);

    const merged = getClerkCspOrigins(liveKey);
    expect(merged).toContain('https://clerk.egretbill.com');
    expect(merged).toContain('https://accounts.egretbill.com');
    expect(merged).toContain('https://clerk.example-live.test');
    expect(merged).toContain('https://accounts.example-live.test');
    expect(new Set(merged).size).toBe(merged.length);
  });

  it('excludes dev .clerk.accounts.dev origins when includeDevOrigins is false while preserving production origins', () => {
    const liveKey = `pk_live_${Buffer.from('clerk.example-live.test$', 'utf8').toString('base64')}`;
    const testKey = `pk_test_${Buffer.from('warm-egret-12.clerk.accounts.dev$', 'utf8').toString('base64')}`;

    const defaultTestOrigins = getClerkCspOrigins(testKey);
    expect(defaultTestOrigins).toContain('https://*.clerk.accounts.dev');
    expect(defaultTestOrigins).toContain('https://warm-egret-12.clerk.accounts.dev');

    const prodFromLive = getClerkCspOrigins(liveKey, { includeDevOrigins: false });
    expect(prodFromLive).not.toContain('https://*.clerk.accounts.dev');
    expect(prodFromLive.some((origin) => origin.includes('.clerk.accounts.dev'))).toBe(false);
    expect(prodFromLive).toContain('https://clerk.egretbill.com');
    expect(prodFromLive).toContain('https://accounts.egretbill.com');
    expect(prodFromLive).toContain('https://clerk.example-live.test');
    expect(prodFromLive).toContain('https://accounts.example-live.test');
    expect(new Set(prodFromLive).size).toBe(prodFromLive.length);

    const prodFromTest = getClerkCspOrigins(testKey, { includeDevOrigins: false });
    expect(prodFromTest).not.toContain('https://*.clerk.accounts.dev');
    expect(prodFromTest).not.toContain('https://warm-egret-12.clerk.accounts.dev');
    expect(prodFromTest.some((origin) => origin.includes('.clerk.accounts.dev'))).toBe(false);
    expect(prodFromTest).toContain('https://clerk.egretbill.com');
    expect(prodFromTest).toContain('https://accounts.egretbill.com');

    const genericDevKey = `pk_test_${Buffer.from('clerk.accounts.dev$', 'utf8').toString('base64')}`;
    const prodFromGenericDev = getClerkCspOrigins(genericDevKey, { includeDevOrigins: false });
    expect(prodFromGenericDev).not.toContain('https://accounts.accounts.dev');
    expect(prodFromGenericDev.some((origin) => origin.includes('accounts.dev'))).toBe(false);
    expect(prodFromGenericDev).toEqual([
      'https://clerk.egretbill.com',
      'https://accounts.egretbill.com',
    ]);

    const prodEmpty = getClerkCspOrigins(undefined, { includeDevOrigins: false });
    expect(prodEmpty).toEqual([
      'https://clerk.egretbill.com',
      'https://accounts.egretbill.com',
    ]);
  });

  it('keeps zero legacy brand strings in core config, metadata, manifest, and OG files', async () => {
    for (const rel of [
      'next.config.ts',
      'app/layout.tsx',
      'app/opengraph-image.tsx',
      'app/twitter-image.tsx',
      'app/manifest.ts',
    ]) {
      const src = readRepoFile(rel);
      expect(src, rel).not.toMatch(/freeinvoice|free-invoice-generator/i);
    }

    expect(layoutMetadata.verification?.google).toBe('rjwcAI5BxBAP2_FSZhm98CBFA_NH-p1mbQM2azpEjxs');
    expect(String(layoutMetadata.title)).toBe('EgretBill — Invoice & Billing Software, 0% Platform Fee');
    expect(manifest().name).toBe('EgretBill — 0% Platform Fee Invoice & Billing');
    expect(manifest().short_name).toBe('EgretBill');

    const redirects = (await nextConfig.redirects?.()) ?? [];
    expect(redirects).toEqual([
      {
        source: '/tools/freelance-invoice-generator',
        destination: '/tools/invoice-generator-freelancer',
        permanent: true,
      },
      { source: '/signup', destination: '/sign-up', permanent: true },
    ]);
  });

  it('keeps zero capitalized Free Invoice, FreeInvoice, freeinvoice.live, or non-slug free-invoice-generator leaks across app, components, lib, scripts, and README.md', () => {
    const textExt = /\.(ts|tsx|js|jsx|mjs|cjs|md|json|css|html|txt)$/i;
    const allowedLegacySlugs = [
      'free-invoice-generator-without-watermark',
      'free-invoice-generator-with-logo-branding-guide',
      'top-10-free-invoice-generators-freelancers-2026',
    ];
    const skipFiles = new Set([
      'lib/__tests__/rebrandEgretBill.test.ts',
      'lib/__tests__/complianceAndClickwrap.test.ts',
    ]);

    function walk(relDir: string): string[] {
      const absDir = path.join(REPO_ROOT, relDir);
      const out: string[] = [];
      for (const entry of readdirSync(absDir)) {
        if (entry === 'node_modules' || entry === '.next') continue;
        const rel = `${relDir}/${entry}`;
        const abs = path.join(REPO_ROOT, rel);
        if (statSync(abs).isDirectory()) {
          out.push(...walk(rel));
        } else if (textExt.test(entry)) {
          out.push(rel);
        }
      }
      return out;
    }

    const targets = [
      ...walk('app'),
      ...walk('components'),
      ...walk('lib'),
      ...walk('scripts'),
      'README.md',
    ].filter((rel) => !skipFiles.has(rel));

    const leaks: string[] = [];
    for (const rel of targets) {
      let src = readRepoFile(rel);
      for (const slug of allowedLegacySlugs) {
        src = src.replaceAll(slug, '');
      }
      if (/Free(?:\s|%20|&nbsp;)+Invoice/.test(src)) leaks.push(`${rel}: capitalized Free Invoice`);
      if (/freeinvoice/i.test(src)) leaks.push(`${rel}: freeinvoice`);
      if (/free-invoice-generator/i.test(src)) leaks.push(`${rel}: free-invoice-generator`);
    }

    expect(leaks).toEqual([]);
  });
});
