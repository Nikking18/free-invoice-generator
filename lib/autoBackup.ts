import { AutoBackupConfig, AutoBackupInterval, BackupData, AutoBackupSnapshot } from './types';

const AUTO_BACKUP_KEY = 'fig_auto_backup_config';
const LEGACY_SNAPSHOTS_KEY = 'fig_auto_backup_snapshots';
const DB_NAME = 'fig_autobackup_db';
const DB_VERSION = 2;
const HANDLE_STORE = 'handles';
const SNAPSHOT_STORE = 'snapshots';
const HANDLE_KEY = 'backup_dir_handle';
const MAX_SNAPSHOTS = 10;

/** Fired on window whenever a backup runs, so any open Backup tab can refresh its status. */
export const AUTO_BACKUP_EVENT = 'fig-auto-backup-updated';

export const BACKUP_SCHEMA_VERSION = '1.1.0';

export const DEFAULT_AUTO_BACKUP_CONFIG: AutoBackupConfig = {
  enabled: false,
  interval: '1d',
  folderName: '',
  lastBackupTime: null,
  nextBackupTime: null,
};

export function getIntervalMs(interval: AutoBackupInterval): number {
  switch (interval) {
    case '30m':
      return 30 * 60 * 1000;
    case '1h':
      return 60 * 60 * 1000;
    case '12h':
      return 12 * 60 * 60 * 1000;
    case '1d':
      return 24 * 60 * 60 * 1000;
    case '7d':
      return 7 * 24 * 60 * 60 * 1000;
    case 'off':
    default:
      return 0;
  }
}

export function calculateNextBackupTime(interval: AutoBackupInterval, fromTimestamp: number = Date.now()): string | null {
  const ms = getIntervalMs(interval);
  if (ms <= 0) return null;
  return new Date(fromTimestamp + ms).toISOString();
}

export function getStoredAutoBackupConfig(): AutoBackupConfig {
  if (typeof window === 'undefined') return DEFAULT_AUTO_BACKUP_CONFIG;
  try {
    const raw = localStorage.getItem(AUTO_BACKUP_KEY);
    if (!raw) return DEFAULT_AUTO_BACKUP_CONFIG;
    return { ...DEFAULT_AUTO_BACKUP_CONFIG, ...JSON.parse(raw) };
  } catch (err) {
    console.error('Failed to parse auto backup config:', err);
    return DEFAULT_AUTO_BACKUP_CONFIG;
  }
}

export function saveStoredAutoBackupConfig(config: AutoBackupConfig): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(AUTO_BACKUP_KEY, JSON.stringify(config));
  } catch (err) {
    console.error('Failed to save auto backup config:', err);
  }
}

export function notifyAutoBackupUpdated(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(AUTO_BACKUP_EVENT));
}

/* ================= INDEXEDDB (folder handle + snapshot history) ================= */

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      return reject(new Error('IndexedDB not supported'));
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(HANDLE_STORE)) {
        db.createObjectStore(HANDLE_STORE);
      }
      if (!db.objectStoreNames.contains(SNAPSHOT_STORE)) {
        db.createObjectStore(SNAPSHOT_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function idbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** One-time move of old snapshots out of localStorage (which overflows at ~5 MB with logos). */
async function migrateLegacySnapshots(db: IDBDatabase): Promise<void> {
  let legacy: AutoBackupSnapshot[] = [];
  try {
    const raw = localStorage.getItem(LEGACY_SNAPSHOTS_KEY);
    if (!raw) return;
    legacy = JSON.parse(raw);
  } catch {
    /* ignore corrupt legacy data */
  }
  if (Array.isArray(legacy) && legacy.length > 0) {
    const tx = db.transaction(SNAPSHOT_STORE, 'readwrite');
    const store = tx.objectStore(SNAPSHOT_STORE);
    for (const snap of legacy) store.put(snap);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
  try {
    localStorage.removeItem(LEGACY_SNAPSHOTS_KEY);
  } catch {
    /* ignore */
  }
}

export async function getAutoBackupSnapshots(): Promise<AutoBackupSnapshot[]> {
  if (typeof window === 'undefined') return [];
  try {
    const db = await openIdb();
    await migrateLegacySnapshots(db);
    const all = await idbRequest(db.transaction(SNAPSHOT_STORE, 'readonly').objectStore(SNAPSHOT_STORE).getAll());
    return (all as AutoBackupSnapshot[]).sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  } catch (err) {
    console.warn('Could not read backup snapshots:', err);
    return [];
  }
}

export async function saveAutoBackupSnapshot(data: BackupData): Promise<AutoBackupSnapshot> {
  const timestamp = new Date().toISOString();
  const timestampStr = timestamp.replace(/[:.]/g, '-').slice(0, 19);
  const snapshot: AutoBackupSnapshot = {
    id: `snap-${Date.now()}`,
    timestamp,
    fileName: `invoice-generator-backup-${timestampStr}.json`,
    invoiceCount: data.invoices?.length || 0,
    clientCount: data.clients?.length || 0,
    itemCount: data.items?.length || 0,
    data,
  };

  if (typeof window !== 'undefined') {
    try {
      const db = await openIdb();
      await idbRequest(db.transaction(SNAPSHOT_STORE, 'readwrite').objectStore(SNAPSHOT_STORE).put(snapshot));
      // Keep only the newest MAX_SNAPSHOTS
      const all = await getAutoBackupSnapshots();
      const stale = all.slice(MAX_SNAPSHOTS);
      if (stale.length > 0) {
        const tx = db.transaction(SNAPSHOT_STORE, 'readwrite');
        for (const s of stale) tx.objectStore(SNAPSHOT_STORE).delete(s.id);
      }
    } catch (err) {
      console.warn('Failed saving backup snapshot:', err);
    }
  }

  return snapshot;
}

export async function deleteAutoBackupSnapshot(id: string): Promise<AutoBackupSnapshot[]> {
  if (typeof window === 'undefined') return [];
  try {
    const db = await openIdb();
    await idbRequest(db.transaction(SNAPSHOT_STORE, 'readwrite').objectStore(SNAPSHOT_STORE).delete(id));
  } catch (err) {
    console.error('Failed to delete backup snapshot:', err);
  }
  return getAutoBackupSnapshots();
}

export async function saveDirectoryHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  try {
    const db = await openIdb();
    await idbRequest(db.transaction(HANDLE_STORE, 'readwrite').objectStore(HANDLE_STORE).put(handle, HANDLE_KEY));
  } catch (err) {
    console.warn('Could not save folder handle to IndexedDB:', err);
  }
}

export async function getDirectoryHandle(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const db = await openIdb();
    const result = await idbRequest(db.transaction(HANDLE_STORE, 'readonly').objectStore(HANDLE_STORE).get(HANDLE_KEY));
    return (result as FileSystemDirectoryHandle) || null;
  } catch (err) {
    console.warn('Could not retrieve folder handle from IndexedDB:', err);
    return null;
  }
}

export async function checkFolderPermission(
  folderHandle: FileSystemDirectoryHandle,
  requestIfPrompt: boolean = false
): Promise<PermissionState> {
  if (!folderHandle || !('queryPermission' in folderHandle)) return 'denied';
  try {
    const handleWithPerm = folderHandle as unknown as {
      queryPermission: (opts: { mode: string }) => Promise<PermissionState>;
      requestPermission: (opts: { mode: string }) => Promise<PermissionState>;
    };
    let perm = await handleWithPerm.queryPermission({ mode: 'readwrite' });
    if (perm === 'prompt' && requestIfPrompt) {
      perm = await handleWithPerm.requestPermission({ mode: 'readwrite' });
    }
    return perm;
  } catch (err) {
    console.warn('Error checking folder permission:', err);
    return 'denied';
  }
}

export async function executeBackupSave(
  backupData: BackupData,
  folderHandle?: FileSystemDirectoryHandle | null,
  isUserInitiated: boolean = false
): Promise<{ success: boolean; mode: 'file-system' | 'download' | 'snapshot'; fileName: string; snapshot?: AutoBackupSnapshot }> {
  // Always create a local snapshot first (prompt-free)
  const snapshot = await saveAutoBackupSnapshot(backupData);
  const fileName = snapshot.fileName;
  const jsonContent = JSON.stringify(backupData, null, 2);

  // 1. Silent File System Access API write if a folder is connected and permission is granted
  if (folderHandle) {
    try {
      const perm = await checkFolderPermission(folderHandle, isUserInitiated);

      if (perm === 'granted') {
        const fileHandle = await folderHandle.getFileHandle(fileName, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(jsonContent);
        await writable.close();
        return { success: true, mode: 'file-system', fileName, snapshot };
      }
    } catch (err) {
      console.warn('File System Access write error:', err);
    }
  }

  // 2. User clicked "Run Auto Backup Now" without a folder: trigger a browser download
  if (isUserInitiated && !folderHandle) {
    const blob = new Blob([jsonContent], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return { success: true, mode: 'download', fileName, snapshot };
  }

  // 3. Background runs: snapshot only, zero prompts
  return { success: true, mode: 'snapshot', fileName, snapshot };
}

/** Record that a backup just ran and schedule the next one. */
export function markBackupCompleted(config: AutoBackupConfig, at: number = Date.now()): AutoBackupConfig {
  const updated: AutoBackupConfig = {
    ...config,
    lastBackupTime: new Date(at).toISOString(),
    nextBackupTime: calculateNextBackupTime(config.interval, at),
  };
  saveStoredAutoBackupConfig(updated);
  notifyAutoBackupUpdated();
  return updated;
}

export function isBackupDue(config: AutoBackupConfig, now: number = Date.now()): boolean {
  if (!config.enabled || config.interval === 'off') return false;
  const next = config.nextBackupTime ? new Date(config.nextBackupTime).getTime() : 0;
  return !next || now >= next;
}
