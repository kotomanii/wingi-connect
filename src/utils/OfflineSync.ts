import { useState, useEffect, useCallback } from 'react';
import { db, collection, addDoc, updateDoc, doc, query, where, getDocs } from '../firebase';
import { ConsumableExpense, ServiceLog } from '../types';

export interface QueuedServiceLog {
  id?: string; // local temporary id
  docIdToSave: string | null; // existing firestore doc ID to update
  logPayload: {
    clientId: string;
    clientName: string;
    originalDate: string;
    status: string;
    comments: string;
    updatedAt: string;
    timeIn?: string;
    timeOut?: string;
    beforeMedia?: string[];
    afterMedia?: string[];
    beforeMediaMeta?: any[];
    afterMediaMeta?: any[];
    beforePicture?: string;
    afterPicture?: string;
    isSigned?: boolean;
    clientSigneeName?: string;
    clientSignature?: string;
    signedAt?: string;
    unsignedReasonCategory?: string;
    unsignedReasonDetails?: string;
    rescheduledDate?: string;
    hasIssue?: boolean;
    issueTypes?: string[];
    issueSeverity?: 'low' | 'medium' | 'high' | 'critical';
    issueDetails?: string;
    notifyManagement?: boolean;
    notifyClient?: boolean;
    damagePhotos?: string[];
    damageMediaMeta?: any[];
  };
}

export interface QueuedOfflineVisit {
  localId: string;
  queuedAt: string;
  logData: Omit<ServiceLog, 'id'>;
  clientName: string;
}

const STORAGE_KEY_OFFLINE_VISITS = 'wingi_offline_service_logs_v1';
const STORAGE_KEY_PENDING_LOGS = 'pending_offline_service_logs';
const STORAGE_KEY_PENDING_CONSUMABLES = 'pending_offline_consumables';

export const getQueuedConsumables = (): ConsumableExpense[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PENDING_CONSUMABLES);
    if (!raw) return [];
    const list = JSON.parse(raw) as ConsumableExpense[];
    return list.map(item => {
      const gross = typeof item.totalPrice === 'number' ? item.totalPrice : (typeof item.totalAmount === 'number' ? item.totalAmount : 0);
      const vat = typeof item.vatAmount === 'number' ? item.vatAmount : parseFloat((gross * (5 / 105)).toFixed(2));
      const net = typeof item.vatAmount === 'number' && typeof item.totalPrice === 'number' ? item.totalAmount : parseFloat((gross - vat).toFixed(2));
      const netPrice = typeof item.vatAmount === 'number' && typeof item.totalPrice === 'number' ? item.price : (item.quantity ? parseFloat((net / item.quantity).toFixed(2)) : net);
      return {
        ...item,
        price: netPrice,
        totalAmount: net,
        vatAmount: vat,
        totalPrice: gross
      };
    });
  } catch (e) {
    console.error('Error reading pending consumables:', e);
    return [];
  }
};

export const saveQueuedConsumables = (items: ConsumableExpense[]) => {
  try {
    localStorage.setItem(STORAGE_KEY_PENDING_CONSUMABLES, JSON.stringify(items));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('wingi_queue_updated'));
    }
  } catch (e) {
    console.error('Error saving pending consumables queue:', e);
  }
};

export const getQueuedServiceLogs = (): QueuedServiceLog[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PENDING_LOGS);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    console.error('Error reading pending service logs:', e);
    return [];
  }
};

export const saveQueuedServiceLogs = (items: QueuedServiceLog[]) => {
  try {
    localStorage.setItem(STORAGE_KEY_PENDING_LOGS, JSON.stringify(items));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('wingi_queue_updated'));
    }
  } catch (e) {
    console.error('Error saving pending service logs queue:', e);
  }
};

/**
 * Retrieve current offline queued visits from persistent storage
 */
export function getOfflineQueuedVisits(): QueuedOfflineVisit[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_OFFLINE_VISITS);
    if (!raw) return [];
    return JSON.parse(raw);
  } catch (err) {
    console.warn('Failed to parse offline queued visits:', err);
    return [];
  }
}

/**
 * Save updated queue to persistent storage and notify listeners
 */
export function saveOfflineQueue(queue: QueuedOfflineVisit[]) {
  try {
    localStorage.setItem(STORAGE_KEY_OFFLINE_VISITS, JSON.stringify(queue));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('wingi_offline_queue_changed', { detail: { count: queue.length } }));
      window.dispatchEvent(new CustomEvent('wingi_queue_updated'));
    }
  } catch (err) {
    console.error('Failed to save offline queue:', err);
  }
}

/**
 * Enqueue a completed service visit while offline (or upon network failure)
 */
export function enqueueOfflineVisit(logData: Omit<ServiceLog, 'id'>): QueuedOfflineVisit {
  const current = getOfflineQueuedVisits();
  const item: QueuedOfflineVisit = {
    localId: `offline_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    queuedAt: new Date().toISOString(),
    logData,
    clientName: logData.clientName || 'Client'
  };
  const updated = [item, ...current];
  saveOfflineQueue(updated);
  return item;
}

/**
 * Remove an item from the offline queue after successful sync
 */
export function removeQueuedVisit(localId: string) {
  const current = getOfflineQueuedVisits();
  const updated = current.filter((item) => item.localId !== localId);
  saveOfflineQueue(updated);
}

/**
 * Synchronize all queued offline visits to Firestore in sequence
 */
export async function syncOfflineQueueToFirestore(): Promise<{ syncedCount: number; errors: any[] }> {
  const queue = getOfflineQueuedVisits();
  if (queue.length === 0) return { syncedCount: 0, errors: [] };

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { syncedCount: 0, errors: ['Device currently offline'] };
  }

  let syncedCount = 0;
  const errors: any[] = [];
  const logsColl = collection(db, 'service_logs');

  for (const item of [...queue]) {
    try {
      await addDoc(logsColl, {
        ...item.logData,
        syncedFromOffline: true,
        offlineQueuedAt: item.queuedAt,
        updatedAt: new Date().toISOString()
      });
      removeQueuedVisit(item.localId);
      syncedCount++;
    } catch (err) {
      console.error(`Failed to sync offline item ${item.localId}:`, err);
      errors.push(err);
      break;
    }
  }

  if (syncedCount > 0 && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('wingi_offline_synced', { detail: { syncedCount } }));
    window.dispatchEvent(new Event('wingi_force_refresh'));
  }

  return { syncedCount, errors };
}

// Main function to sync queued service logs and consumables to Firestore
export const syncQueuedData = async (
  onProgress?: (type: 'consumables' | 'service_logs', count: number) => void
): Promise<{ consumablesSynced: number; logsSynced: number; errors: string[] }> => {
  const result = {
    consumablesSynced: 0,
    logsSynced: 0,
    errors: [] as string[]
  };

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return result;
  }

  // 1. Sync Consumables
  const queuedConsumables = getQueuedConsumables();
  if (queuedConsumables.length > 0) {
    const remainingConsumables: ConsumableExpense[] = [];
    const consumablesCol = collection(db, 'consumables');

    for (const exp of queuedConsumables) {
      try {
        const { id, ...payload } = exp;
        const cleanPayload: any = {};
        for (const [key, val] of Object.entries(payload)) {
          if (val !== undefined) {
            cleanPayload[key] = val;
          }
        }
        await addDoc(consumablesCol, cleanPayload);
        result.consumablesSynced++;
        if (onProgress) onProgress('consumables', result.consumablesSynced);
      } catch (err) {
        console.error('Failed to sync consumable item:', exp.productName, err);
        result.errors.push(`Consumable sync error (${exp.productName}): ${err instanceof Error ? err.message : String(err)}`);
        remainingConsumables.push(exp);
      }
    }
    saveQueuedConsumables(remainingConsumables);
  }

  // 2. Sync Service Logs
  const queuedLogs = getQueuedServiceLogs();
  if (queuedLogs.length > 0) {
    const remainingLogs: QueuedServiceLog[] = [];
    const logsCol = collection(db, 'service_logs');

    for (const item of queuedLogs) {
      try {
        let finalDocId = item.docIdToSave;

        if (!finalDocId) {
          const q = query(
            logsCol,
            where('clientId', '==', item.logPayload.clientId),
            where('originalDate', '==', item.logPayload.originalDate)
          );
          const snapshot = await getDocs(q);
          if (!snapshot.empty) {
            finalDocId = snapshot.docs[0].id;
          }
        }

        if (finalDocId && !finalDocId.startsWith('synth_log_')) {
          if (item.logPayload.status === 'done') {
            try {
              const clientRef = doc(db, 'clients', item.logPayload.clientId);
              await updateDoc(clientRef, {
                mostRecentVisit: item.logPayload.originalDate
              });
            } catch (ce) {
              console.warn('Could not auto-update client last visit in sync:', ce);
            }
          }
          await updateDoc(doc(db, 'service_logs', finalDocId), item.logPayload as any);
        } else {
          await addDoc(logsCol, item.logPayload);
        }

        result.logsSynced++;
        if (onProgress) onProgress('service_logs', result.logsSynced);
      } catch (err) {
        console.error('Failed to sync service log item:', item.logPayload.clientName, err);
        result.errors.push(`Service Log sync error (${item.logPayload.clientName}): ${err instanceof Error ? err.message : String(err)}`);
        remainingLogs.push(item);
      }
    }
    saveQueuedServiceLogs(remainingLogs);
  }

  // Also sync any visit queue items
  await syncOfflineQueueToFirestore();

  if ((result.consumablesSynced > 0 || result.logsSynced > 0) && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('wingi_queue_updated', { detail: result }));
    window.dispatchEvent(new CustomEvent('wingi_force_refresh'));
  }

  return result;
};

export function getTotalPendingOfflineCount(): number {
  return (
    getQueuedServiceLogs().length +
    getQueuedConsumables().length +
    getOfflineQueuedVisits().length
  );
}

/**
 * React hook providing reactive online status, offline queue counts, and background sync triggers
 */
export function useOfflineSync() {
  const [isOnline, setIsOnline] = useState<boolean>(() => {
    return typeof navigator !== 'undefined' ? navigator.onLine : true;
  });
  const [pendingCount, setPendingCount] = useState<number>(() => getTotalPendingOfflineCount());
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [lastSyncNotice, setLastSyncNotice] = useState<string | null>(null);

  const performSync = useCallback(async () => {
    if (isSyncing) return;
    const count = getTotalPendingOfflineCount();
    if (count === 0) return;

    setIsSyncing(true);
    try {
      const resData = await syncQueuedData();
      const resVisits = await syncOfflineQueueToFirestore();
      const totalSynced = resData.logsSynced + resData.consumablesSynced + resVisits.syncedCount;
      if (totalSynced > 0) {
        setLastSyncNotice(`Successfully synchronized ${totalSynced} offline record${totalSynced > 1 ? 's' : ''} to Cloud!`);
        setTimeout(() => setLastSyncNotice(null), 5000);
      }
    } catch (e) {
      console.warn('Sync failed:', e);
    } finally {
      setIsSyncing(false);
      setPendingCount(getTotalPendingOfflineCount());
    }
  }, [isSyncing]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      performSync();
    };

    const handleOffline = () => {
      setIsOnline(false);
    };

    const handleQueueChange = () => {
      setPendingCount(getTotalPendingOfflineCount());
    };

    const handleSyncedEvent = (e: any) => {
      setPendingCount(getTotalPendingOfflineCount());
      const count = e?.detail?.syncedCount;
      if (count) {
        setLastSyncNotice(`Successfully uploaded ${count} visit${count > 1 ? 's' : ''} to Firestore!`);
        setTimeout(() => setLastSyncNotice(null), 5000);
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('wingi_offline_queue_changed', handleQueueChange);
    window.addEventListener('wingi_queue_updated', handleQueueChange);
    window.addEventListener('wingi_offline_synced', handleSyncedEvent);

    if (typeof navigator !== 'undefined' && navigator.onLine && getTotalPendingOfflineCount() > 0) {
      performSync();
    }

    const interval = setInterval(() => {
      if (typeof navigator !== 'undefined' && navigator.onLine && getTotalPendingOfflineCount() > 0) {
        performSync();
      }
    }, 30000);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('wingi_offline_queue_changed', handleQueueChange);
      window.removeEventListener('wingi_queue_updated', handleQueueChange);
      window.removeEventListener('wingi_offline_synced', handleSyncedEvent);
      clearInterval(interval);
    };
  }, [performSync]);

  const queueVisit = useCallback((logData: Omit<ServiceLog, 'id'>) => {
    const item = enqueueOfflineVisit(logData);
    setPendingCount(getTotalPendingOfflineCount());
    if (typeof navigator !== 'undefined' && navigator.onLine) {
      performSync();
    }
    return item;
  }, [performSync]);

  return {
    isOnline,
    pendingCount,
    isSyncing,
    lastSyncNotice,
    queueVisit,
    syncNow: performSync
  };
}

// Automatic background synchronization as soon as connection is restored
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    console.log('[OfflineSync] Internet connection restored. Auto-synchronizing queued field technician visits...');
    syncQueuedData();
  });

  setInterval(() => {
    if (typeof navigator !== 'undefined' && navigator.onLine) {
      if (getTotalPendingOfflineCount() > 0) {
        syncQueuedData();
      }
    }
  }, 30000);
}
