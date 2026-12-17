'use client';

import { useEffect, useRef } from 'react';
import type { BackupData, BusinessProfile, Client, Invoice, ReusableItem } from '../lib/types';
import {
  BACKUP_SCHEMA_VERSION,
  executeBackupSave,
  getDirectoryHandle,
  getStoredAutoBackupConfig,
  isBackupDue,
  markBackupCompleted,
} from '../lib/autoBackup';

interface SchedulerData {
  businessProfile: BusinessProfile;
  clients: Client[];
  items: ReusableItem[];
  invoices: Invoice[];
}

const CHECK_EVERY_MS = 15_000;

/**
 * Runs scheduled JSON backups in the background on every tab.
 * Reads the config fresh on each tick so changes made in the Backup tab apply immediately.
 */
export function useAutoBackupScheduler(data: SchedulerData): void {
  const dataRef = useRef(data);
  const runningRef = useRef(false);

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  useEffect(() => {
    const tick = async () => {
      if (runningRef.current) return;
      const config = getStoredAutoBackupConfig();
      if (!isBackupDue(config)) return;

      runningRef.current = true;
      try {
        const { businessProfile, clients, items, invoices } = dataRef.current;
        const backup: BackupData = {
          version: BACKUP_SCHEMA_VERSION,
          exportedAt: new Date().toISOString(),
          businessProfile,
          clients,
          items,
          invoices,
        };
        const handle = await getDirectoryHandle();
        await executeBackupSave(backup, handle, false);
        markBackupCompleted(config);
      } catch (err) {
        console.warn('Scheduled backup failed:', err);
      } finally {
        runningRef.current = false;
      }
    };

    const id = setInterval(() => void tick(), CHECK_EVERY_MS);
    return () => clearInterval(id);
  }, []);
}
