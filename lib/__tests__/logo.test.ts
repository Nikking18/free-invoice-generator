import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../server/http';
import {
  decodeLogoDataUrl,
  makeLogoStorageKey,
  MAX_LOGO_BYTES,
  sanitizeLogoBuffer,
} from '../server/logo';
import {
  LocalDevObjectStorage,
  R2ObjectStorage,
  VercelBlobObjectStorage,
  type VercelBlobTransport,
} from '../server/storage';

describe('logo sanitization (real sharp)', () => {
  it('resizes oversized JPEG with EXIF into <= 600x240 PNG with EXIF stripped', async () => {
    const rawJpeg = await sharp({
      create: {
        width: 1200,
        height: 800,
        channels: 3,
        background: { r: 24, g: 82, b: 148 },
      },
    })
      .withExif({
        IFD0: {
          Copyright: 'Secret Camera Metadata',
          Software: 'TestCam 1.0',
        },
      })
      .jpeg({ quality: 85 })
      .toBuffer();

    const preMeta = await sharp(rawJpeg).metadata();
    expect(preMeta.format).toBe('jpeg');
    expect(preMeta.exif).toBeDefined();

    const sanitized = await sanitizeLogoBuffer(rawJpeg);
    const postMeta = await sharp(sanitized).metadata();
    expect(postMeta.format).toBe('png');
    expect(postMeta.width).toBeLessThanOrEqual(600);
    expect(postMeta.height).toBeLessThanOrEqual(240);
    expect(postMeta.exif).toBeUndefined();
  });

  it('converts valid WebP into embeddable PNG', async () => {
    const webp = await sharp({
      create: {
        width: 300,
        height: 120,
        channels: 4,
        background: { r: 10, g: 160, b: 90, alpha: 0.8 },
      },
    })
      .webp()
      .toBuffer();

    const sanitized = await sanitizeLogoBuffer(webp);
    const meta = await sharp(sanitized).metadata();
    expect(meta.format).toBe('png');
    expect(meta.width).toBe(300);
    expect(meta.height).toBe(120);
  });

  it('rejects malicious SVG even if disguised as logo', async () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      'utf8'
    );
    await expect(sanitizeLogoBuffer(svg)).rejects.toMatchObject({
      status: 400,
      code: 'validation_error',
    });
  });

  it('rejects arbitrary text/binary payloads and empty buffers', async () => {
    await expect(sanitizeLogoBuffer(Buffer.alloc(0))).rejects.toMatchObject({
      status: 400,
      code: 'validation_error',
    });
    await expect(
      sanitizeLogoBuffer(Buffer.from('not an image at all', 'utf8'))
    ).rejects.toMatchObject({
      status: 400,
      code: 'validation_error',
    });
  });

  it('rejects buffers exceeding 2 MB with 413 payload_too_large', async () => {
    const oversized = Buffer.alloc(MAX_LOGO_BYTES + 1, 0xaa);
    await expect(sanitizeLogoBuffer(oversized)).rejects.toBeInstanceOf(ApiError);
    await expect(sanitizeLogoBuffer(oversized)).rejects.toMatchObject({
      status: 413,
      code: 'payload_too_large',
    });
  });

  it('decodes valid data URLs and rejects SVG data URLs', () => {
    const ok = decodeLogoDataUrl('data:image/png;base64,iVBORw0KGgo=');
    expect(ok.byteLength).toBeGreaterThan(0);

    expect(() =>
      decodeLogoDataUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')
    ).toThrow(ApiError);
  });
});

describe('object storage adapters', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('LocalDevObjectStorage round-trips put/get/delete and blocks traversal keys', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'fig-storage-test-'));
    tempDirs.push(dir);
    const storage = new LocalDevObjectStorage(dir);

    const key = makeLogoStorageKey('org_abc123');
    const payload = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

    await storage.put(key, payload);
    const loaded = await storage.get(key);
    expect(loaded).not.toBeNull();
    expect(loaded!.body.equals(payload)).toBe(true);
    expect(loaded!.contentType).toBe('image/png');

    await storage.delete(key);
    expect(await storage.get(key)).toBeNull();

    await expect(storage.put('../etc/passwd.png', payload)).rejects.toThrow(
      /Invalid object storage key/
    );
    await expect(storage.get('/abs/path.png')).rejects.toThrow(
      /Invalid object storage key/
    );
  });

  it('R2ObjectStorage handles put, get, 404, and delete via transport', async () => {
    const store = new Map<string, { body: Buffer; contentType: string }>();
    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input);
      const method = (init?.method || 'GET').toUpperCase();
      if (method === 'PUT') {
        const bodyBuf = Buffer.from(init?.body as Uint8Array);
        const headers = init?.headers as Record<string, string>;
        store.set(url, {
          body: bodyBuf,
          contentType: headers['Content-Type'] || 'image/png',
        });
        return new Response(null, { status: 200 });
      }
      if (method === 'GET') {
        const found = store.get(url);
        if (!found) return new Response(null, { status: 404 });
        return new Response(new Uint8Array(found.body), {
          status: 200,
          headers: { 'content-type': found.contentType },
        });
      }
      if (method === 'DELETE') {
        store.delete(url);
        return new Response(null, { status: 204 });
      }
      return new Response(null, { status: 405 });
    });

    const r2 = new R2ObjectStorage(
      {
        accountId: 'acc123',
        accessKeyId: 'key',
        secretAccessKey: 'secret',
        bucket: 'fig-logos',
      },
      mockFetch
    );

    const key = 'logos/org_1/sample.png';
    const png = Buffer.from([1, 2, 3, 4]);
    await r2.put(key, png, 'image/png');

    const got = await r2.get(key);
    expect(got?.body.equals(png)).toBe(true);
    expect(got?.contentType).toBe('image/png');

    await r2.delete(key);
    expect(await r2.get(key)).toBeNull();
  });

  it('VercelBlobObjectStorage handles put, get, missing, and delete via transport', async () => {
    const blobs = new Map<string, { body: Buffer; contentType: string }>();
    const transport: VercelBlobTransport = {
      put: vi.fn(async (key, body, opts) => {
        blobs.set(key, {
          body: Buffer.from(body as Buffer),
          contentType: opts?.contentType || 'image/png',
        });
        return {
          url: `https://blob.example/${key}`,
          downloadUrl: `https://blob.example/${key}`,
          pathname: key,
          contentType: opts?.contentType || 'image/png',
          contentDisposition: 'inline',
          etag: '"1"',
        };
      }) as unknown as VercelBlobTransport['put'],
      get: vi.fn(async (key) => {
        const found = blobs.get(key);
        if (!found) return null;
        return {
          statusCode: 200 as const,
          stream: new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new Uint8Array(found.body));
              controller.close();
            },
          }),
          headers: new Headers({ 'content-type': found.contentType }),
          blob: {
            url: `https://blob.example/${key}`,
            downloadUrl: `https://blob.example/${key}`,
            pathname: key,
            contentType: found.contentType,
            contentDisposition: 'inline',
            cacheControl: 'private',
            uploadedAt: new Date(),
            etag: '"1"',
            size: found.body.byteLength,
          },
        };
      }) as unknown as VercelBlobTransport['get'],
      del: vi.fn(async (key) => {
        blobs.delete(String(key));
      }) as unknown as VercelBlobTransport['del'],
    };

    const adapter = new VercelBlobObjectStorage('tok_test', transport);
    const key = 'logos/org_2/logo.png';
    const bytes = Buffer.from([9, 8, 7]);
    await adapter.put(key, bytes, 'image/png');

    const loaded = await adapter.get(key);
    expect(loaded?.body.equals(bytes)).toBe(true);
    expect(loaded?.contentType).toBe('image/png');

    await adapter.delete(key);
    expect(await adapter.get(key)).toBeNull();
  });
});
