import { readFileSync } from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  buildMonthlyVelocityBuckets,
  computeFeeSavings,
  computeLargestRemainderPercentages,
} from '../arPipeline';
import { BrandMark } from '../../components/BrandMark';
import { HeroLiveInvoiceSheet } from '../../components/HeroLiveInvoiceSheet';
import robots from '../../app/robots';

const REPO_ROOT = path.resolve(__dirname, '../..');

function readRepoFile(relPath: string): string {
  return readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

describe('VOLT LEDGER Design System, Pipeline Math & Accessibility Contracts', () => {
  it('computes largest-remainder aging percentages that strictly sum to 100.0%', () => {
    expect(computeLargestRemainderPercentages([0, 0, 0])).toEqual([0, 0, 0]);
    expect(computeLargestRemainderPercentages([1, 1, 1])).toEqual([33.4, 33.3, 33.3]);
    expect(computeLargestRemainderPercentages([17000, 9000, 4000])).toEqual([56.7, 30.0, 13.3]);

    const thirds = computeLargestRemainderPercentages([1, 1, 1]);
    expect(Math.round(thirds.reduce((a, b) => a + b, 0) * 10) / 10).toBe(100);
  });

  it('computes exact reconciled fee savings at 3.5% without floating-point drift', () => {
    expect(computeFeeSavings(42700, 0.035)).toBe(1494.5);
    expect(computeFeeSavings(60000, 0.035)).toBe(2100);
    expect(computeFeeSavings(0, 0.035)).toBe(0);
    expect(computeFeeSavings(-500, 0.035)).toBe(0);
  });

  it('builds trailing 6-month UTC velocity buckets in chronological order', () => {
    const buckets = buildMonthlyVelocityBuckets(new Date('2026-12-26T10:00:00.000Z'), 6);
    expect(buckets).toHaveLength(6);
    expect(buckets[0]).toEqual({ monthKey: '2026-07', label: 'Jul' });
    expect(buckets[5]).toEqual({ monthKey: '2026-12', label: 'Dec' });
  });

  it('renders unique SVG mask and clipPath IDs when multiple BrandMarks mount together', () => {
    const html = renderToStaticMarkup(
      React.createElement(
        'div',
        null,
        React.createElement(BrandMark, { variant: 'dark', size: 28 }),
        React.createElement(BrandMark, { variant: 'light', size: 20 })
      )
    );
    const maskIds = Array.from(html.matchAll(/<mask id="([^"]+)"/g)).map((m) => m[1]);
    expect(maskIds).toHaveLength(2);
    expect(new Set(maskIds).size).toBe(2);
  });

  it('renders the W3 live editable homepage invoice sheet with Pro template badges, sp_* prefill keys, and zero Stripe/competitor copy', () => {
    const html = renderToStaticMarkup(React.createElement(HeroLiveInvoiceSheet));
    expect(html).toContain('Open in Full Builder');
    expect(html).toContain('Classic');
    expect(html).toContain('Modern');
    expect(html).toContain('Bold');
    expect(html).toContain('Pro');
    expect(html).toContain('sp_currency=USD');
    expect(html).toContain('sp_client=');
    expect(html).toContain('sp_desc=');
    expect(html).not.toMatch(/stripe|invoice2go|bill\.com|trustpilot/i);
  });

  it('wires /builder?edit= deep link handling in HomeWorkspaceClient and omits old 2-bar box logos', () => {
    const wsSrc = readRepoFile('components/HomeWorkspaceClient.tsx');
    expect(wsSrc).toContain("params.get('edit')");
    expect(wsSrc).toContain('ws.showInBuilder(target, { resetEditor: true })');

    for (const rel of [
      'components/Header.tsx',
      'components/BlogHeader.tsx',
      'components/SiteFooter.tsx',
      'app/login/[[...login]]/page.tsx',
      'app/sign-up/[[...sign-up]]/page.tsx',
    ]) {
      expect(readRepoFile(rel), rel).not.toContain('bg-emerald-400 rounded-full');
    }
  });

  it('disallows /dashboard in robots.ts private paths', () => {
    const cfg = robots();
    const rules = Array.isArray(cfg.rules) ? cfg.rules : [cfg.rules];
    for (const rule of rules) {
      expect(rule.disallow).toEqual(expect.arrayContaining(['/dashboard', '/admin', '/api/']));
    }
  });

  it('ensures all previously missing private, portal, and auth routes expose id="main-content"', () => {
    const routes = [
      'app/dashboard/page.tsx',
      'app/settings/billing/page.tsx',
      'app/settings/team/page.tsx',
      'components/admin/AdminConsoleClient.tsx',
      'app/i/[token]/page.tsx',
      'app/s/[token]/page.tsx',
      'app/login/[[...login]]/page.tsx',
      'app/sign-up/[[...sign-up]]/page.tsx',
      'app/invite/[id]/page.tsx',
    ];
    for (const rel of routes) {
      expect(readRepoFile(rel), rel).toContain('id="main-content"');
    }
  });

  it('adds noindex layouts for /settings/* and /invite/*', () => {
    expect(readRepoFile('app/settings/layout.tsx')).toContain('index: false');
    expect(readRepoFile('app/invite/layout.tsx')).toContain('index: false');
  });
});
