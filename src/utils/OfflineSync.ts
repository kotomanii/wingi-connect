import { useState, useEffect, useCallback } from 'react';
import { db, collection, doc, getDoc, query, where, getDocs, strictAddDocToCloud, strictSetDocToCloud, strictUpdateDocToCloud, strictDeleteDocToCloud } from '../firebase';
import { ConsumableExpense, ServiceLog } from '../types';
import { isAppOnlineNow, subscribeConnectivity } from './networkConnectivity';
import { getFastOfflineQueue, saveFastOfflineQueue } from './portalFastStorage';
import { classifyFirestoreError } from './firestoreSyncState';
import {
  getPendingCloudMutations,
  getPendingCloudMutationsCount,
  hydratePendingCloudMutations,
  replacePendingCloudMutations,
  PendingCloudMutation,
} from './pendingCloudQueue';

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const cleaned: Record<string, any> = {};
    for (const [k, v] of Object.entries(value as Record<string, any>)) {
      if (v !== undefined) {
        cleaned[k] = stripUndefinedDeep(v);
      }
    }
    return cleaned as T;
  }
  return value;
}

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
  void saveFastOfflineQueue(STORAGE_KEY_PENDING_CONSUMABLES, items);
  try {
    localStorage.setItem(STORAGE_KEY_PENDING_CONSUMABLES, JSON.stringify(items));
  } catch (e) {
    console.warn('localStorage consumables queue full, relying on IndexedDB queue backup:', e);
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('wingi_queue_updated'));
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
  void saveFastOfflineQueue(STORAGE_KEY_PENDING_LOGS, items);
  try {
    localStorage.setItem(STORAGE_KEY_PENDING_LOGS, JSON.stringify(items));
  } catch (e) {
    // High-res base64 visit photos can exceed 5MB localStorage limit — IndexedDB backup keeps full resolution safely!
    console.warn('localStorage pending service logs exceeded quota; preserved full-res payload in IndexedDB:', e);
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('wingi_queue_updated'));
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
  void saveFastOfflineQueue(STORAGE_KEY_OFFLINE_VISITS, queue);
  try {
    localStorage.setItem(STORAGE_KEY_OFFLINE_VISITS, JSON.stringify(queue));
  } catch (err) {
    console.warn('localStorage offline visits exceeded quota; preserved full-res payload in IndexedDB:', err);
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('wingi_offline_queue_changed', { detail: { count: queue.length } }));
    window.dispatchEvent(new CustomEvent('wingi_queue_updated'));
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

let visitsSyncMutex: Promise<{ syncedCount: number; errors: any[] }> | null = null;
let cloudMutationsMutex: Promise<{ syncedCount: number; errors: string[] }> | null = null;
let unifiedSyncMutex: Promise<{ consumablesSynced: number; logsSynced: number; cloudMutationsSynced: number; errors: string[] }> | null = null;

async function hydrateQueueFromIndexedDb<T>(storageKey: string, memList: T[], setter: (items: T[]) => void): Promise<T[]> {
  if (memList.length > 0) return memList;
  const idbList = await getFastOfflineQueue<T>(storageKey).catch(() => []);
  if (idbList.length > 0) {
    setter(idbList);
    return idbList;
  }
  return memList;
}

/**
 * Synchronize all queued offline visits to Firestore in sequence (serialized via mutex)
 */
export async function syncOfflineQueueToFirestore(): Promise<{ syncedCount: number; errors: any[] }> {
  if (visitsSyncMutex) return visitsSyncMutex;

  visitsSyncMutex = (async () => {
    const queue = await hydrateQueueFromIndexedDb(
      STORAGE_KEY_OFFLINE_VISITS,
      getOfflineQueuedVisits(),
      saveOfflineQueue
    );
    if (queue.length === 0) return { syncedCount: 0, errors: [] };

    if (!isAppOnlineNow()) {
      return { syncedCount: 0, errors: ['Device currently offline'] };
    }

    let syncedCount = 0;
    const errors: any[] = [];
    const logsColl = collection(db, 'service_logs');

    for (const item of [...queue]) {
      try {
        const cleanVisitPayload = stripUndefinedDeep({
          ...item.logData,
          updatedAt: new Date().toISOString()
        });
        await strictAddDocToCloud(logsColl, cleanVisitPayload);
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
  })();

  try {
    return await visitsSyncMutex;
  } finally {
    visitsSyncMutex = null;
  }
}

/**
 * Replays queued business-collection mutations (clients, billing_records, off_days,
 * extra_services, leads, fleet_vehicles, daily_trip_routes, etc.) to Cloud Firestore in FIFO order.
 */
export async function flushPendingCloudMutations(): Promise<{ syncedCount: number; errors: string[] }> {
  if (cloudMutationsMutex) return cloudMutationsMutex;

  cloudMutationsMutex = (async () => {
    const queue = await hydratePendingCloudMutations();
    if (queue.length === 0) return { syncedCount: 0, errors: [] };

    if (!isAppOnlineNow()) {
      return { syncedCount: 0, errors: [] };
    }

    let syncedCount = 0;
    const errors: string[] = [];
    const remaining: PendingCloudMutation[] = [];

    for (let i = 0; i < queue.length; i++) {
      const item = queue[i];
      try {
        const docRef = doc(db, item.path, item.docId);
        if (item.op === 'delete') {
          await strictDeleteDocToCloud(docRef);
        } else if (item.op === 'update') {
          await strictUpdateDocToCloud(docRef, stripUndefinedDeep(item.data || {}));
        } else {
          await strictSetDocToCloud(
            docRef,
            stripUndefinedDeep(item.data || {}),
            item.merge ? { merge: true } : undefined
          );
        }
        syncedCount++;
      } catch (err: any) {
        const classified = classifyFirestoreError(err);
        const label = `${item.path}/${item.docId} (${item.op})`;
        errors.push(`${label}: ${classified.message}`);

        if (classified.category === 'network' || classified.category === 'quota') {
          // Preserve this mutation and all subsequent FIFO mutations until cloud is reachable again
          remaining.push({
            ...item,
            attempts: (item.attempts || 0) + 1,
            lastError: classified.message,
          });
          for (let j = i + 1; j < queue.length; j++) {
            remaining.push(queue[j]);
          }
          break;
        }
        // Non-retryable error (e.g. permission-denied / invalid-argument): surface error instead of looping forever
        console.error('Dropped permanently rejected cloud mutation:', label, err);
      }
    }

    replacePendingCloudMutations(remaining);
    if (syncedCount > 0 && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('wingi_cloud_mutations_synced', { detail: { syncedCount } }));
      window.dispatchEvent(new Event('wingi_force_refresh'));
    }
    return { syncedCount, errors };
  })();

  try {
    return await cloudMutationsMutex;
  } finally {
    cloudMutationsMutex = null;
  }
}

// Main function to sync queued service logs, consumables, and general cloud mutations to Firestore
export const syncQueuedData = async (
  onProgress?: (type: 'consumables' | 'service_logs', count: number) => void
): Promise<{ consumablesSynced: number; logsSynced: number; cloudMutationsSynced: number; errors: string[] }> => {
  if (unifiedSyncMutex) {
    return unifiedSyncMutex;
  }

  unifiedSyncMutex = (async () => {
    const result = {
      consumablesSynced: 0,
      logsSynced: 0,
      cloudMutationsSynced: 0,
      errors: [] as string[]
    };

    if (!isAppOnlineNow()) {
      return result;
    }

    // 0. Flush general queued mutations for all collections (clients, invoices, off_days, etc.)
    const mutationsRes = await flushPendingCloudMutations();
    result.cloudMutationsSynced = mutationsRes.syncedCount;
    if (mutationsRes.errors.length > 0) {
      result.errors.push(...mutationsRes.errors);
    }

    // 1. Sync Consumables
    const queuedConsumables = await hydrateQueueFromIndexedDb(
      STORAGE_KEY_PENDING_CONSUMABLES,
      getQueuedConsumables(),
      saveQueuedConsumables
    );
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
        await strictAddDocToCloud(consumablesCol, stripUndefinedDeep(cleanPayload));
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
    const queuedLogs = await hydrateQueueFromIndexedDb(
      STORAGE_KEY_PENDING_LOGS,
      getQueuedServiceLogs(),
      saveQueuedServiceLogs
    );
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

        const cleanLogPayload = stripUndefinedDeep(item.logPayload);

        if (finalDocId && !finalDocId.startsWith('synth_log_') && !finalDocId.startsWith('offline_temp_log_') && /^[a-zA-Z0-9_\-.:@]{1,200}$/.test(finalDocId)) {
          await strictSetDocToCloud(doc(db, 'service_logs', finalDocId), cleanLogPayload as any);
        } else {
          await strictAddDocToCloud(logsCol, cleanLogPayload);
        }

        if (item.logPayload.status === 'done' && item.logPayload.clientId) {
          try {
            const executedDateStr = item.logPayload.rescheduledDate || item.logPayload.originalDate;
            const clientRef = doc(db, 'clients', item.logPayload.clientId);
            const clientSnap: any = await getDoc(clientRef).catch(() => null);
            const currentMostRecent =
              clientSnap && typeof clientSnap.data === 'function'
                ? (clientSnap.data()?.mostRecentVisit as string) || ''
                : '';
            if (executedDateStr && (!currentMostRecent || executedDateStr > currentMostRecent)) {
              await strictUpdateDocToCloud(clientRef, {
                mostRecentVisit: executedDateStr
              });
            }
          } catch (ce) {
            console.warn('Could not auto-update client last visit in sync:', ce);
          }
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
  const visitQueueRes = await syncOfflineQueueToFirestore();
  result.logsSynced += visitQueueRes.syncedCount;
  if (visitQueueRes.errors.length > 0) {
    result.errors.push(
      ...visitQueueRes.errors.map((e: any) => (e instanceof Error ? e.message : String(e)))
    );
  }

    if ((result.consumablesSynced > 0 || result.logsSynced > 0 || result.cloudMutationsSynced > 0) && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('wingi_queue_updated', { detail: result }));
      window.dispatchEvent(new CustomEvent('wingi_force_refresh'));
    }

    return result;
  })();

  try {
    return await unifiedSyncMutex;
  } finally {
    unifiedSyncMutex = null;
  }
};

export function getTotalPendingOfflineCount(): number {
  return (
    getQueuedServiceLogs().length +
    getQueuedConsumables().length +
    getOfflineQueuedVisits().length +
    getPendingCloudMutationsCount()
  );
}

/**
 * React hook providing reactive online status, offline queue counts, and background sync triggers
 */
export function useOfflineSync() {
  const [isOnline, setIsOnline] = useState<boolean>(() => isAppOnlineNow());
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
      const totalSynced = resData.logsSynced + resData.consumablesSynced + resData.cloudMutationsSynced;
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
    const unsubConn = subscribeConnectivity((onlineNow) => {
      setIsOnline(onlineNow);
      if (onlineNow && getTotalPendingOfflineCount() > 0) {
        performSync();
      }
    });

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

    window.addEventListener('wingi_offline_queue_changed', handleQueueChange);
    window.addEventListener('wingi_queue_updated', handleQueueChange);
    window.addEventListener('wingi_offline_synced', handleSyncedEvent);

    if (isAppOnlineNow() && getTotalPendingOfflineCount() > 0) {
      performSync();
    }

    const interval = setInterval(() => {
      if (isAppOnlineNow() && getTotalPendingOfflineCount() > 0) {
        performSync();
      }
    }, 30000);

    return () => {
      unsubConn();
      window.removeEventListener('wingi_offline_queue_changed', handleQueueChange);
      window.removeEventListener('wingi_queue_updated', handleQueueChange);
      window.removeEventListener('wingi_offline_synced', handleSyncedEvent);
      clearInterval(interval);
    };
  }, [performSync]);

  const queueVisit = useCallback((logData: Omit<ServiceLog, 'id'>) => {
    const item = enqueueOfflineVisit(logData);
    setPendingCount(getTotalPendingOfflineCount());
    if (isAppOnlineNow()) {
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

// Single debounced background synchronization trigger when connectivity returns
if (typeof window !== 'undefined') {
  let syncDebounce: ReturnType<typeof setTimeout> | null = null;
  // Hydrate any IndexedDB-backed queues on boot so quota-protected items surface immediately
  void Promise.all([
    hydrateQueueFromIndexedDb(STORAGE_KEY_PENDING_LOGS, getQueuedServiceLogs(), saveQueuedServiceLogs),
    hydrateQueueFromIndexedDb(STORAGE_KEY_PENDING_CONSUMABLES, getQueuedConsumables(), saveQueuedConsumables),
    hydrateQueueFromIndexedDb(STORAGE_KEY_OFFLINE_VISITS, getOfflineQueuedVisits(), saveOfflineQueue),
    hydratePendingCloudMutations(),
  ]).then(() => {
    window.dispatchEvent(new CustomEvent('wingi_queue_updated'));
    if (isAppOnlineNow() && getTotalPendingOfflineCount() > 0) {
      void syncQueuedData();
    }
  });

  subscribeConnectivity((onlineNow) => {
    if (!onlineNow) return;
    if (syncDebounce) clearTimeout(syncDebounce);
    syncDebounce = setTimeout(() => {
      syncDebounce = null;
      if (isAppOnlineNow() && getTotalPendingOfflineCount() > 0) {
        void syncQueuedData();
      }
    }, 900);
  });
}
