import path from 'node:path';
import { attachDatabasePool } from '@vercel/functions';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

export type AppDb = NodePgDatabase<typeof schema>;
export type DbOrTx = Pick<AppDb, 'select' | 'insert' | 'update' | 'delete' | 'execute' | 'query'>;

declare global {
  // Preserve singleton handles across Next.js HMR reloads in dev
  var __figPgPool: Pool | undefined;
  var __figDb: AppDb | undefined;
  var __figPgliteInitPromise: Promise<AppDb> | undefined;
  var __figPgliteClient: unknown | undefined;
}

function isLocalPgliteFallbackEnabled(): boolean {
  return (
    !process.env.DATABASE_URL &&
    process.env.NODE_ENV !== 'production' &&
    !process.env.VITEST
  );
}

/**
 * True when a Postgres database is available (Neon/external DATABASE_URL,
 * an injected Vitest DB handle, or zero-config local dev PGlite fallback).
 */
export function isDatabaseConfigured(): boolean {
  return Boolean(
    globalThis.__figDb || process.env.DATABASE_URL || isLocalPgliteFallbackEnabled()
  );
}

export function getPool(): Pool {
  if (globalThis.__figPgPool) return globalThis.__figPgPool;

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is not configured.');
  }

  const pool = new Pool({
    connectionString,
    max: process.env.VERCEL ? 5 : 10,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
  });

  if (process.env.VERCEL === '1') {
    attachDatabasePool(pool);
  }

  globalThis.__figPgPool = pool;
  return pool;
}

/**
 * Async database initializer.
 * - Uses `pg.Pool` when `DATABASE_URL` is configured.
 * - Uses injected test DB when set via `setDbForTests()`.
 * - In local dev (`NODE_ENV !== 'production'`, not Vitest, no `DATABASE_URL`),
 *   lazily boots a persistent PGlite database at `.local-pgdata` and runs `./drizzle`
 *   migrations once automatically so localhost works with zero external setup.
 */
export async function ensureDbReady(): Promise<AppDb> {
  if (globalThis.__figDb) return globalThis.__figDb;

  if (process.env.DATABASE_URL) {
    return getDb();
  }

  if (isLocalPgliteFallbackEnabled()) {
    if (!globalThis.__figPgliteInitPromise) {
      globalThis.__figPgliteInitPromise = (async () => {
        const [{ PGlite }, { drizzle: drizzlePglite }, { migrate }] = await Promise.all([
          import('@electric-sql/pglite'),
          import('drizzle-orm/pglite'),
          import('drizzle-orm/pglite/migrator'),
        ]);

        const dataDir = path.join(process.cwd(), '.local-pgdata');
        const migrationsFolder = path.join(process.cwd(), 'drizzle');

        const client = new PGlite(dataDir);
        const instance = drizzlePglite(client, { schema });
        await migrate(instance, { migrationsFolder });

        const typedDb = instance as unknown as AppDb;
        globalThis.__figPgliteClient = client;
        globalThis.__figDb = typedDb;
        return typedDb;
      })().catch((err) => {
        globalThis.__figPgliteInitPromise = undefined;
        throw err;
      });
    }
    return globalThis.__figPgliteInitPromise;
  }

  throw new Error('DATABASE_URL is not configured.');
}

export function getDb(): AppDb {
  if (globalThis.__figDb) return globalThis.__figDb;
  const instance = drizzle(getPool(), { schema });
  globalThis.__figDb = instance;
  return instance;
}

/** Test-only hook to swap in an isolated test database handle. */
export function setDbForTests(instance: AppDb | null, pool?: Pool | null): void {
  globalThis.__figDb = instance ?? undefined;
  globalThis.__figPgliteInitPromise = undefined;
  if (pool !== undefined) {
    globalThis.__figPgPool = pool ?? undefined;
  }
}
