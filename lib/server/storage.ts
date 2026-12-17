import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { del as blobDel, get as blobGet, put as blobPut } from '@vercel/blob';
import { AwsClient } from 'aws4fetch';

export interface StoredObject {
  body: Buffer;
  contentType: string;
}

export interface ObjectStorage {
  readonly provider: 'r2' | 'vercel-blob' | 'local-dev';
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<StoredObject | null>;
  delete(key: string): Promise<void>;
}

/** Rejects path traversal or unexpected prefixes before hitting any backend. */
export function assertSafeKey(key: string): void {
  if (
    !/^[a-z0-9/_-]+\.[a-z0-9]+$/i.test(key) ||
    key.includes('..') ||
    key.startsWith('/') ||
    key.includes('//')
  ) {
    throw new Error(`Invalid object storage key: ${key}`);
  }
}

export class R2ObjectStorage implements ObjectStorage {
  readonly provider = 'r2' as const;
  private client: AwsClient;
  private endpointBase: string;
  private fetchImpl: typeof fetch;

  constructor(
    cfg: {
      accountId: string;
      accessKeyId: string;
      secretAccessKey: string;
      bucket: string;
    },
    fetchImpl?: typeof fetch
  ) {
    this.client = new AwsClient({
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
      service: 's3',
      region: 'auto',
    });
    this.endpointBase = `https://${cfg.accountId}.r2.cloudflarestorage.com/${cfg.bucket}`;
    this.fetchImpl = fetchImpl ?? ((input, init) => this.client.fetch(input, init));
  }

  private urlFor(key: string): string {
    assertSafeKey(key);
    return `${this.endpointBase}/${key}`;
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    const res = await this.fetchImpl(this.urlFor(key), {
      method: 'PUT',
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(body.byteLength),
      },
      body: new Uint8Array(body),
    });
    if (!res.ok) throw new Error(`R2 PUT failed (${res.status})`);
  }

  async get(key: string): Promise<StoredObject | null> {
    const res = await this.fetchImpl(this.urlFor(key), { method: 'GET' });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`R2 GET failed (${res.status})`);
    const body = Buffer.from(await res.arrayBuffer());
    return {
      body,
      contentType: res.headers.get('content-type') || 'application/octet-stream',
    };
  }

  async delete(key: string): Promise<void> {
    const res = await this.fetchImpl(this.urlFor(key), { method: 'DELETE' });
    if (!res.ok && res.status !== 404) {
      throw new Error(`R2 DELETE failed (${res.status})`);
    }
  }
}

export interface VercelBlobTransport {
  put: typeof blobPut;
  get: typeof blobGet;
  del: typeof blobDel;
}

export class VercelBlobObjectStorage implements ObjectStorage {
  readonly provider = 'vercel-blob' as const;
  private transport: VercelBlobTransport;

  constructor(
    private token: string,
    transport: VercelBlobTransport = { put: blobPut, get: blobGet, del: blobDel }
  ) {
    this.transport = transport;
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    assertSafeKey(key);
    await this.transport.put(key, body, {
      access: 'private',
      contentType,
      addRandomSuffix: false,
      allowOverwrite: true,
      token: this.token,
    });
  }

  async get(key: string): Promise<StoredObject | null> {
    assertSafeKey(key);
    try {
      const res = await this.transport.get(key, {
        access: 'private',
        token: this.token,
      });
      if (!res || res.statusCode !== 200 || !res.stream) return null;
      const body = Buffer.from(await new Response(res.stream).arrayBuffer());
      return {
        body,
        contentType: res.blob.contentType || 'application/octet-stream',
      };
    } catch (err) {
      if (err instanceof Error && err.name === 'BlobNotFoundError') return null;
      throw err;
    }
  }

  async delete(key: string): Promise<void> {
    assertSafeKey(key);
    await this.transport.del(key, { token: this.token });
  }
}

export class LocalDevObjectStorage implements ObjectStorage {
  readonly provider = 'local-dev' as const;
  constructor(private rootDir = path.join(process.cwd(), '.local-storage')) {}

  private filePath(key: string): string {
    assertSafeKey(key);
    const resolvedRoot = path.resolve(this.rootDir);
    const resolvedTarget = path.resolve(resolvedRoot, ...key.split('/'));
    if (
      resolvedTarget !== resolvedRoot &&
      !resolvedTarget.startsWith(`${resolvedRoot}${path.sep}`)
    ) {
      throw new Error(`Invalid object storage key: ${key}`);
    }
    return resolvedTarget;
  }

  async put(key: string, body: Buffer): Promise<void> {
    const target = this.filePath(key);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, body);
  }

  async get(key: string): Promise<StoredObject | null> {
    try {
      const body = await readFile(this.filePath(key));
      return {
        body,
        contentType: key.endsWith('.png') ? 'image/png' : 'application/octet-stream',
      };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  }

  async delete(key: string): Promise<void> {
    await rm(this.filePath(key), { force: true });
  }
}

let cachedStorage: ObjectStorage | null = null;

export function getObjectStorage(): ObjectStorage {
  if (cachedStorage) return cachedStorage;

  if (
    process.env.R2_ACCOUNT_ID &&
    process.env.R2_ACCESS_KEY_ID &&
    process.env.R2_SECRET_ACCESS_KEY &&
    process.env.R2_BUCKET_NAME
  ) {
    cachedStorage = new R2ObjectStorage({
      accountId: process.env.R2_ACCOUNT_ID,
      accessKeyId: process.env.R2_ACCESS_KEY_ID,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
      bucket: process.env.R2_BUCKET_NAME,
    });
    return cachedStorage;
  }

  if (process.env.BLOB_READ_WRITE_TOKEN) {
    cachedStorage = new VercelBlobObjectStorage(process.env.BLOB_READ_WRITE_TOKEN);
    return cachedStorage;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'Object storage not configured (set R2_* or BLOB_READ_WRITE_TOKEN).'
    );
  }

  cachedStorage = new LocalDevObjectStorage();
  return cachedStorage;
}

/** Test-only injection hook. */
export function setObjectStorageForTests(s: ObjectStorage | null): void {
  cachedStorage = s;
}
