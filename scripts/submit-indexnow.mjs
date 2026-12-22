import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const INDEXNOW_HOST = 'www.freeinvoice.live';
export const INDEXNOW_ORIGIN = `https://${INDEXNOW_HOST}`;
export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
export const SITEMAP_URL = `${INDEXNOW_ORIGIN}/sitemap.xml`;
const KEY_FILE_RE = /^([0-9a-f]{32})\.txt$/;
const MAX_URL_LIST = 10_000;
const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

/**
 * Locate and strictly validate the single 32-char lowercase hex IndexNow key file in public/.
 * @param {string} [publicDir]
 * @returns {{ key: string; filename: string; filePath: string }}
 */
export function findIndexNowKey(publicDir = PUBLIC_DIR) {
  const matches = fs
    .readdirSync(publicDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && KEY_FILE_RE.test(entry.name))
    .map((entry) => entry.name);

  if (matches.length !== 1) {
    throw new Error(
      `Expected exactly 1 IndexNow key file (<32-hex>.txt) in ${publicDir}, found ${matches.length}${matches.length ? `: ${matches.join(', ')}` : ''}`
    );
  }

  const filename = matches[0];
  const key = filename.slice(0, -4);
  const filePath = path.join(publicDir, filename);
  const buf = fs.readFileSync(filePath);

  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    throw new Error(`IndexNow key file ${filename} contains a UTF-8 BOM`);
  }

  const content = buf.toString('utf8');
  if (content !== key) {
    throw new Error(
      `IndexNow key file ${filename} content mismatch (expected exact 32-char key, got ${buf.length} bytes)`
    );
  }

  return { key, filename, filePath };
}

/**
 * Extract, unescape, filter to origin, and deduplicate <loc> URLs from a sitemap XML string.
 * @param {string} xml
 * @param {string} [origin]
 * @returns {string[]}
 */
export function parseSitemapUrls(xml, origin = INDEXNOW_ORIGIN) {
  const baseOrigin = origin.replace(/\/+$/, '');
  const prefix = `${baseOrigin}/`;
  const seen = new Set();
  const urls = [];

  for (const match of xml.matchAll(/<loc>([\s\S]*?)<\/loc>/gi)) {
    let url = match[1]
      .trim()
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'");

    if (url === baseOrigin) url = prefix;
    if (!url.startsWith(prefix) || seen.has(url)) continue;
    seen.add(url);
    urls.push(url);
  }

  return urls;
}

/**
 * Build the IndexNow JSON submission payload.
 * @param {string} key
 * @param {string[]} urlList
 * @param {string} [host]
 */
export function buildIndexNowPayload(key, urlList, host = INDEXNOW_HOST) {
  return {
    host,
    key,
    keyLocation: `https://${host}/${key}.txt`,
    urlList,
  };
}

async function main() {
  const dryRun = process.argv.slice(2).includes('--dry-run');
  const { key, filename } = findIndexNowKey();

  const sitemapRes = await fetch(SITEMAP_URL, {
    headers: { 'user-agent': 'FreeInvoice-IndexNow/1.0' },
  });
  if (!sitemapRes.ok) {
    throw new Error(`Failed to fetch ${SITEMAP_URL}: HTTP ${sitemapRes.status}`);
  }

  const urlList = parseSitemapUrls(await sitemapRes.text());
  if (urlList.length === 0) {
    throw new Error(`No ${INDEXNOW_ORIGIN}/ URLs found in ${SITEMAP_URL}`);
  }
  if (urlList.length > MAX_URL_LIST) {
    throw new Error(`Sitemap has ${urlList.length} URLs, exceeding IndexNow max of ${MAX_URL_LIST}`);
  }

  const payload = buildIndexNowPayload(key, urlList);

  if (dryRun) {
    const sample = urlList.length <= 10 ? urlList : [...urlList.slice(0, 5), ...urlList.slice(-2)];
    console.log(
      JSON.stringify(
        {
          dryRun: true,
          endpoint: INDEXNOW_ENDPOINT,
          host: payload.host,
          keyFile: `public/${filename}`,
          keyLocation: payload.keyLocation,
          urlCount: urlList.length,
          sampleUrls: sample,
        },
        null,
        2
      )
    );
    return;
  }

  // Verify the live key file returns HTTP 200 directly (no redirect) with exact key body
  const keyRes = await fetch(payload.keyLocation, {
    redirect: 'manual',
    headers: { 'user-agent': 'FreeInvoice-IndexNow/1.0' },
  });
  const keyBody = await keyRes.text();
  if (keyRes.status !== 200 || keyBody !== key) {
    throw new Error(
      `Live key verification failed for ${payload.keyLocation}: HTTP ${keyRes.status}, bodyLength=${keyBody.length}, exactMatch=${keyBody === key}`
    );
  }

  const submitRes = await fetch(INDEXNOW_ENDPOINT, {
    method: 'POST',
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'user-agent': 'FreeInvoice-IndexNow/1.0',
    },
    body: JSON.stringify(payload),
  });
  const responseBody = await submitRes.text();
  console.log(`IndexNow response: HTTP ${submitRes.status}`);
  console.log(responseBody || '(empty body)');

  if (submitRes.status !== 200 && submitRes.status !== 202) {
    process.exitCode = 1;
  }
}

const isEntrypoint =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  main().catch((err) => {
    console.error(`IndexNow error: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  });
}
