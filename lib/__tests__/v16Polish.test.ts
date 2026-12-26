import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { metadata as termsMetadata } from '../../app/terms/page';

const ROOT = resolve(__dirname, '../..');

function readRepoFile(relPath: string): string {
  return readFileSync(resolve(ROOT, relPath), 'utf8');
}

describe('v16 Polish & Regression Contracts', () => {
  it('R3-1: keeps /terms metadata description <= 160 chars (>= 100) with required keywords', () => {
    const description = termsMetadata.description;
    expect(typeof description).toBe('string');
    expect(description!.length).toBeGreaterThanOrEqual(100);
    expect(description!.length).toBeLessThanOrEqual(160);
    for (const term of ['Guest Mode', 'Pro', 'Business', 'freeinvoice.live']) {
      expect(description).toContain(term);
    }
  });

  it('R3-2..4: keeps 18-currency copy and Tax ID / VAT / GST/HST label without stale strings', () => {
    const layout = readRepoFile('app/layout.tsx');
    expect(layout).toContain('18 ISO currencies');
    expect(layout).not.toMatch(/\b15\s+(?:ISO\s+)?currencies\b/i);

    const seoOverview = readRepoFile('components/HomeSeoOverview.tsx');
    expect(seoOverview).toContain('18 currencies');
    expect(seoOverview).not.toMatch(/\b15\s+(?:ISO\s+)?currencies\b/i);

    const businessSettings = readRepoFile('components/BusinessSettings.tsx');
    expect(businessSettings).toContain('Tax ID / VAT / GST/HST');
    expect(businessSettings).not.toContain('Tax ID / GST Number');
  });

  it('R3-5..6: removes stale 30-day trial comments from admin.ts and schema.ts', () => {
    const adminSrc = readRepoFile('lib/server/admin.ts');
    expect(adminSrc).not.toMatch(/30-day/i);

    const schemaSrc = readRepoFile('lib/server/db/schema.ts');
    expect(schemaSrc).not.toMatch(/30-day/i);
  });

  it('R2-A: Header.tsx and globals.css use CSS mask-image scroll fade instead of static white overlay', () => {
    const header = readRepoFile('components/Header.tsx');
    expect(header).toContain('pr-8 sm:pr-0');
    expect(header).toContain('data-fade-left');
    expect(header).toContain('data-fade-right');
    expect(header).not.toContain('bg-gradient-to-l from-white');
    expect(header).not.toContain('bg-gradient-to-r from-white');

    const globalsCss = readRepoFile('app/globals.css');
    const mobileMaskBlock = globalsCss.match(/@media\s*\(max-width:\s*639px\)\s*\{[\s\S]*?\n\}/)?.[0] ?? '';
    expect(mobileMaskBlock).toContain('mask-image');
    expect(mobileMaskBlock).toMatch(/\[data-fade-left(?:="true")?\]/);
    expect(mobileMaskBlock).toMatch(/\[data-fade-right(?:="true")?\]/);
  });

  it('R2-B & R2-C: InvoiceBuilder.tsx aligns Section 4 grid and places desktop watermark hint below the action row', () => {
    const builder = readRepoFile('components/InvoiceBuilder.tsx');

    expect(builder).toContain('flex flex-row flex-nowrap overflow-x-auto scrollbar-none sm:flex-col sm:overflow-visible xl:flex-row xl:items-center justify-between gap-1.5 sm:gap-2.5 xl:gap-3');
    expect(builder).toContain('flex flex-nowrap sm:flex-wrap items-center gap-1.5 sm:gap-2.5 min-w-0 shrink-0 sm:shrink');
    expect(builder).not.toContain('flex-wrap xl:flex-nowrap items-center gap-2 min-w-0');
    expect(builder).toContain('flex flex-nowrap sm:flex-wrap items-center gap-1.5 sm:gap-2 shrink-0 xl:flex-nowrap xl:justify-end');
    expect(builder).not.toContain('flex-wrap items-center gap-1.5 sm:gap-2 xl:shrink-0');
    expect(builder).toContain('grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs items-end');
    expect(builder).toContain('data-tour="download-pdf-desktop"');
    expect(builder).not.toMatch(/flex-col[^>]*>[\s\S]{0,300}data-tour="download-pdf-desktop"/);
    expect(builder).toMatch(
      /<p[^>]*className="[^"]*hidden lg:block[^"]*"[^>]*>\s*Guest PDF includes small watermark · Free account removes it\s*<\/p>/
    );
  });
});
