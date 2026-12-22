import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  INDEXNOW_HOST,
  INDEXNOW_ORIGIN,
  buildIndexNowPayload,
  findIndexNowKey,
  parseSitemapUrls,
} from '../../scripts/submit-indexnow.mjs';

const PUBLIC_DIR = path.resolve(process.cwd(), 'public');
const KEY_FILE_RE = /^[0-9a-f]{32}\.txt$/;

function withTempDir(fn: (dir: string) => void) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'indexnow-test-'));
  try {
    fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe('IndexNow setup', () => {
  it('ships exactly one 32-char lowercase hex key file in public/ with exact content and no BOM', () => {
    const keyFiles = fs
      .readdirSync(PUBLIC_DIR, { withFileTypes: true })
      .filter((entry) => entry.isFile() && KEY_FILE_RE.test(entry.name))
      .map((entry) => entry.name);

    expect(keyFiles).toHaveLength(1);

    const filename = keyFiles[0];
    const expectedKey = filename.slice(0, -4);
    const raw = fs.readFileSync(path.join(PUBLIC_DIR, filename));

    expect(raw.subarray(0, 3)).not.toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
    expect(raw.length).toBe(32);
    expect(raw.toString('utf8')).toBe(expectedKey);
    expect(raw.toString('utf8').trim()).toBe(expectedKey);
    expect(findIndexNowKey(PUBLIC_DIR).key).toBe(expectedKey);
  });

  it('rejects missing, duplicate, BOM, or mismatched key files', () => {
    const keyA = '0123456789abcdef0123456789abcdef';
    const keyB = 'fedcba9876543210fedcba9876543210';

    withTempDir((dir) => {
      expect(() => findIndexNowKey(dir)).toThrow(/Expected exactly 1/);

      fs.writeFileSync(path.join(dir, `${keyA}.txt`), keyA, 'utf8');
      fs.writeFileSync(path.join(dir, `${keyB}.txt`), keyB, 'utf8');
      expect(() => findIndexNowKey(dir)).toThrow(/found 2/);

      fs.unlinkSync(path.join(dir, `${keyB}.txt`));
      fs.writeFileSync(
        path.join(dir, `${keyA}.txt`),
        Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(keyA, 'utf8')])
      );
      expect(() => findIndexNowKey(dir)).toThrow(/BOM/);

      fs.writeFileSync(path.join(dir, `${keyA}.txt`), `${keyA}\n`, 'utf8');
      expect(() => findIndexNowKey(dir)).toThrow(/mismatch/);
    });
  });

  it('parses, filters to canonical origin, unescapes, and deduplicates sitemap <loc> URLs', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        <url><loc>${INDEXNOW_ORIGIN}</loc></url>
        <url><loc>  ${INDEXNOW_ORIGIN}/  </loc></url>
        <url><loc>${INDEXNOW_ORIGIN}/pricing</loc></url>
        <url><loc>${INDEXNOW_ORIGIN}/pricing</loc></url>
        <url><loc>
          ${INDEXNOW_ORIGIN}/guides?a=1&amp;b=2
        </loc></url>
        <url><loc>https://freeinvoice.live/</loc></url>
        <url><loc>https://www.freeinvoice.live.evil.com/phish</loc></url>
        <url><loc>https://example.com/other</loc></url>
      </urlset>`;

    expect(parseSitemapUrls(xml)).toEqual([
      `${INDEXNOW_ORIGIN}/`,
      `${INDEXNOW_ORIGIN}/pricing`,
      `${INDEXNOW_ORIGIN}/guides?a=1&b=2`,
    ]);
  });

  it('builds a spec-compliant IndexNow payload', () => {
    const key = '0123456789abcdef0123456789abcdef';
    const urls = [`${INDEXNOW_ORIGIN}/`, `${INDEXNOW_ORIGIN}/pricing`];

    expect(buildIndexNowPayload(key, urls)).toEqual({
      host: INDEXNOW_HOST,
      key,
      keyLocation: `${INDEXNOW_ORIGIN}/${key}.txt`,
      urlList: urls,
    });
  });
});
