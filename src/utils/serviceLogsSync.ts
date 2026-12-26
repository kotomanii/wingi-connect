import {
  collection,
  db,
  documentId,
  getDocs,
  getDocsFromServer,
  isFallbackActive,
  limit,
  onSnapshot,
  orderBy,
  query,
  startAfter,
  where,
} from '../firebase';
import { ServiceLog } from '../types';

const DEFAULT_PAGE_SIZE = 25;
const MIN_PAGE_SIZE = 5;
const MAX_PARTITION_BYTES = 20 * 1024 * 1024; // 20 MiB target per live partition (< 1/6th of 128 MiB limit)
const MAX_LIVE_PARTITIONS = 14;

export function isFirestoreMemoryLimitError(err: any): boolean {
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    msg.includes('128.00 mib') ||
    msg.includes('134,217,728') ||
    msg.includes('attempted to use') ||
    (msg.includes('in-memory') && msg.includes('limit')) ||
    msg.includes('scanning over large documents')
  );
}

function estimateObjectBytes(obj: any): number {
  try {
    return JSON.stringify(obj).length;
  } catch {
    return 4096;
  }
}

export interface PaginatedServiceLogsResult {
  logs: ServiceLog[];
  partitionSplitIds: string[];
  totalEstimatedBytes: number;
}

/**
 * Fetches the entire `service_logs` collection via cursor-based pagination ordered by `documentId()`.
 * Keeps every individual Firestore query strictly under the 128 MiB query memory limit,
 * with automatic adaptive page-size reduction if an individual batch contains unusually large documents.
 */
export async function fetchAllServiceLogsPaginated(options?: {
  fromServer?: boolean;
  initialPageSize?: number;
  maxPages?: number;
}): Promise<PaginatedServiceLogsResult> {
  const fromServer = options?.fromServer ?? false;
  const maxPages = options?.maxPages ?? 500;
  let currentPageSize = Math.max(MIN_PAGE_SIZE, options?.initialPageSize ?? DEFAULT_PAGE_SIZE);

  // Offline / local fallback mode can return directly in one read
  if (isFallbackActive()) {
    const snap = await getDocs(collection(db, 'service_logs'));
    const fallbackLogs: ServiceLog[] = [];
    snap.forEach((docSnap: any) => {
      fallbackLogs.push({ id: docSnap.id, ...(docSnap.data() as Omit<ServiceLog, 'id'>) });
    });
    return {
      logs: fallbackLogs,
      partitionSplitIds: [],
      totalEstimatedBytes: 0,
    };
  }

  const logsCollection = collection(db, 'service_logs');
  const seenMap = new Map<string, ServiceLog>();
  const docSizes: Array<{ id: string; bytes: number }> = [];
  let lastCursor: any = null;
  let prevLastId: string | null = null;
  let pageCount = 0;

  while (pageCount < maxPages) {
    const constraints: any[] = [orderBy(documentId())];
    if (lastCursor) {
      constraints.push(startAfter(lastCursor));
    }
    constraints.push(limit(currentPageSize));

    const pageQuery = query(logsCollection, ...constraints);
    let snap: any;

    try {
      snap = fromServer ? await getDocsFromServer(pageQuery) : await getDocs(pageQuery);
    } catch (err: any) {
      if (isFirestoreMemoryLimitError(err) && currentPageSize > MIN_PAGE_SIZE) {
        currentPageSize = Math.max(MIN_PAGE_SIZE, Math.floor(currentPageSize / 2));
        continue;
      }
      throw err;
    }

    const docs = Array.isArray(snap?.docs) ? snap.docs : [];
    if (docs.length === 0) break;

    let addedOnPage = 0;
    for (const d of docs) {
      const data = typeof d.data === 'function' ? d.data() : {};
      if (!d.id) continue;
      if (!seenMap.has(d.id)) {
        addedOnPage++;
        const logObj: ServiceLog = { id: d.id, ...(data as Omit<ServiceLog, 'id'>) };
        seenMap.set(d.id, logObj);
        docSizes.push({ id: d.id, bytes: estimateObjectBytes(data) });
      }
    }

    const lastDoc = docs[docs.length - 1];
    if (!lastDoc?.id || lastDoc.id === prevLastId || addedOnPage === 0) {
      break;
    }
    prevLastId = lastDoc.id;
    lastCursor = lastDoc;
    pageCount++;

    if (docs.length < currentPageSize) {
      break;
    }
  }

  // Compute byte-budgeted documentId split boundaries so live onSnapshot listeners
  // partition the keyspace with each bucket safely under MAX_PARTITION_BYTES (20 MiB).
  let totalEstimatedBytes = 0;
  docSizes.forEach((d) => {
    totalEstimatedBytes += d.bytes;
  });

  const partitionSplitIds: string[] = [];
  if (totalEstimatedBytes > MAX_PARTITION_BYTES || seenMap.size > 40) {
    const targetBucketBytes = Math.max(
      MAX_PARTITION_BYTES,
      Math.ceil(totalEstimatedBytes / MAX_LIVE_PARTITIONS)
    );
    let currentBucketBytes = 0;
    let currentBucketDocs = 0;

    for (let i = 0; i < docSizes.length; i++) {
      const item = docSizes[i];
      if (
        (currentBucketBytes + item.bytes > targetBucketBytes || currentBucketDocs >= 60) &&
        currentBucketDocs > 0 &&
        partitionSplitIds.length < MAX_LIVE_PARTITIONS - 1
      ) {
        partitionSplitIds.push(item.id);
        currentBucketBytes = item.bytes;
        currentBucketDocs = 1;
      } else {
        currentBucketBytes += item.bytes;
        currentBucketDocs++;
      }
    }
  }

  return {
    logs: Array.from(seenMap.values()),
    partitionSplitIds,
    totalEstimatedBytes,
  };
}

/**
 * Safely fetches service logs for one client or franchise branch set without falling back to
 * media-stripped localStorage if a large multi-branch query hits Firestore's 128 MiB memory limit.
 */
export async function fetchClientServiceLogsSafe(options: {
  clientIds: string[];
  clientNames: string[];
  matchFn?: (log: ServiceLog) => boolean;
  allowFullScanFallback?: boolean;
}): Promise<ServiceLog[]> {
  const { clientIds, clientNames, matchFn, allowFullScanFallback = false } = options;
  const logsCol = collection(db, 'service_logs');
  const resultMap = new Map<string, ServiceLog>();
  let needsFullScanFallback = allowFullScanFallback;

  const collectSnap = (snap: any) => {
    if (!snap || typeof snap.forEach !== 'function') return;
    snap.forEach((docSnap: any) => {
      const data = typeof docSnap.data === 'function' ? docSnap.data() : {};
      const logItem: ServiceLog = { id: docSnap.id, ...(data as Omit<ServiceLog, 'id'>) };
      if (!matchFn || matchFn(logItem)) {
        resultMap.set(docSnap.id, logItem);
      }
    });
  };

  if (isFallbackActive()) {
    const idChunks: string[][] = [];
    for (let i = 0; i < clientIds.length; i += 10) {
      idChunks.push(clientIds.slice(i, i + 10));
    }
    const snaps = await Promise.allSettled([
      ...idChunks.map((chunk) => getDocs(query(logsCol, where('clientId', 'in', chunk), limit(300)))),
      ...clientNames.map((name) => getDocs(query(logsCol, where('clientName', '==', name), limit(200)))),
    ]);
    snaps.forEach((res) => {
      if (res.status === 'fulfilled') collectSnap(res.value);
    });
    if (allowFullScanFallback) {
      try {
        const allSnap = await getDocs(logsCol);
        collectSnap(allSnap);
      } catch {}
    }
    return Array.from(resultMap.values());
  }

  const idChunks: string[][] = [];
  for (let i = 0; i < clientIds.length; i += 10) {
    idChunks.push(clientIds.slice(i, i + 10));
  }

  // Query clientId chunks using getDocsFromServer (auto-falls back to cache on offline network errors,
  // and triggers paginated full scan if any query fails or returns an incomplete legacy match).
  for (const chunk of idChunks) {
    try {
      const snap = await getDocsFromServer(query(logsCol, where('clientId', 'in', chunk), limit(300)));
      collectSnap(snap);
    } catch (err: any) {
      if (isFirestoreMemoryLimitError(err)) {
        if (chunk.length > 1) {
          for (const singleId of chunk) {
            try {
              const singleSnap = await getDocsFromServer(query(logsCol, where('clientId', '==', singleId), limit(200)));
              collectSnap(singleSnap);
            } catch {
              needsFullScanFallback = true;
            }
          }
        } else {
          needsFullScanFallback = true;
        }
      } else {
        needsFullScanFallback = true;
      }
    }
  }

  for (const targetName of clientNames) {
    try {
      const snap = await getDocsFromServer(query(logsCol, where('clientName', '==', targetName), limit(200)));
      collectSnap(snap);
    } catch {
      needsFullScanFallback = true;
    }
  }

  // Deep fallback: catches logs whose clientId has formatting differences (spaces/case/leading zeros/legacy ID)
  // or whose clientName includes a branch suffix/different casing that Firestore exact == queries skip.
  if (needsFullScanFallback) {
    try {
      const paginated = await fetchAllServiceLogsPaginated({ fromServer: true, initialPageSize: 25 });
      paginated.logs.forEach((logItem) => {
        if (logItem.id && (!matchFn || matchFn(logItem))) {
          resultMap.set(logItem.id, logItem);
        }
      });
    } catch (pagErr) {
      console.warn('[ClientLogsSafe] Paginated recovery scan warning:', pagErr);
    }
  }

  return Array.from(resultMap.values());
}

export interface SubscribeServiceLogsOptions {
  onLogsUpdated: (logs: ServiceLog[], info: { isFullReconciliation: boolean }) => void;
  onError?: (error: any) => void;
}

/**
 * Safely hydrates all `service_logs` via paginated queries and attaches non-overlapping
 * `documentId()` range `onSnapshot` listeners so no query ever approaches Firestore's 128 MiB limit.
 */
export function subscribeServiceLogsSafe(options: SubscribeServiceLogsOptions): () => void {
  const { onLogsUpdated, onError } = options;
  let isDisposed = false;
  const activeUnsubs: Array<() => void> = [];
  let periodicTimer: ReturnType<typeof setInterval> | null = null;
  let publishTimer: ReturnType<typeof setTimeout> | null = null;

  const initialLogsMap = new Map<string, ServiceLog>();
  const partitionMaps = new Map<number, Map<string, ServiceLog>>();
  const readyPartitions = new Set<number>();
  let totalPartitions = 0;
  let hasInitialPaginationFinished = false;

  const clearPartitionListeners = () => {
    while (activeUnsubs.length > 0) {
      const fn = activeUnsubs.pop();
      try {
        fn?.();
      } catch {}
    }
    partitionMaps.clear();
    readyPartitions.clear();
  };

  const emitMerged = (isFullReconciliation: boolean) => {
    if (isDisposed) return;

    const allReady = totalPartitions > 0 && readyPartitions.size >= totalPartitions;
    const merged = new Map<string, ServiceLog>();

    if (!allReady) {
      initialLogsMap.forEach((val, key) => merged.set(key, val));
    }
    partitionMaps.forEach((pMap) => {
      pMap.forEach((val, key) => merged.set(key, val));
    });

    onLogsUpdated(Array.from(merged.values()), { isFullReconciliation });
  };

  const schedulePublish = (isFullReconciliation = false) => {
    if (isDisposed) return;
    if (publishTimer) clearTimeout(publishTimer);
    publishTimer = setTimeout(() => {
      publishTimer = null;
      emitMerged(isFullReconciliation);
    }, 60);
  };

  const attachPartitionListeners = (splitIds: string[]) => {
    clearPartitionListeners();
    const logsCollection = collection(db, 'service_logs');

    // In fallback mode or empty/small dataset with no splits, attach a single listener
    if (isFallbackActive() || splitIds.length === 0) {
      totalPartitions = 1;
      const unsub = onSnapshot(
        logsCollection,
        (snapshot: any) => {
          if (isDisposed) return;
          const pMap = new Map<string, ServiceLog>();
          snapshot.forEach((docSnap: any) => {
            pMap.set(docSnap.id, { id: docSnap.id, ...(docSnap.data() as Omit<ServiceLog, 'id'>) });
          });
          partitionMaps.set(0, pMap);
          readyPartitions.add(0);
          schedulePublish(true);
        },
        (error: any) => {
          if (isDisposed) return;
          if (isFirestoreMemoryLimitError(error)) {
            // Re-run paginated sync to establish tighter splits
            void runPaginatedSetup(true);
            return;
          }
          onError?.(error);
        }
      );
      activeUnsubs.push(unsub);
      return;
    }

    const partitionCount = splitIds.length + 1;
    totalPartitions = partitionCount;

    for (let idx = 0; idx < partitionCount; idx++) {
      const rangeConstraints: any[] = [orderBy(documentId())];
      if (idx === 0) {
        rangeConstraints.push(where(documentId(), '<', splitIds[0]));
      } else if (idx === partitionCount - 1) {
        rangeConstraints.push(where(documentId(), '>=', splitIds[idx - 1]));
      } else {
        rangeConstraints.push(where(documentId(), '>=', splitIds[idx - 1]));
        rangeConstraints.push(where(documentId(), '<', splitIds[idx]));
      }

      const rangeQuery = query(logsCollection, ...rangeConstraints);
      const unsub = onSnapshot(
        rangeQuery,
        (snapshot: any) => {
          if (isDisposed) return;
          const pMap = new Map<string, ServiceLog>();
          snapshot.forEach((docSnap: any) => {
            pMap.set(docSnap.id, { id: docSnap.id, ...(docSnap.data() as Omit<ServiceLog, 'id'>) });
          });
          partitionMaps.set(idx, pMap);
          readyPartitions.add(idx);
          schedulePublish(readyPartitions.size >= totalPartitions);
        },
        (error: any) => {
          if (isDisposed) return;
          if (isFirestoreMemoryLimitError(error)) {
            console.warn(`Partition ${idx} exceeded memory budget; refreshing via paginated sync.`);
            if (!periodicTimer) {
              periodicTimer = setInterval(() => {
                void runPaginatedRefreshOnly();
              }, 90000);
            }
            return;
          }
          onError?.(error);
        }
      );
      activeUnsubs.push(unsub);
    }
  };

  const runPaginatedRefreshOnly = async () => {
    if (isDisposed) return;
    try {
      const res = await fetchAllServiceLogsPaginated();
      if (isDisposed) return;
      initialLogsMap.clear();
      res.logs.forEach((l) => {
        if (l.id) initialLogsMap.set(l.id, l);
      });
      emitMerged(true);
    } catch (err) {
      if (!isDisposed) onError?.(err);
    }
  };

  const runPaginatedSetup = async (forceResplit = false) => {
    if (isDisposed) return;
    try {
      const res = await fetchAllServiceLogsPaginated();
      if (isDisposed) return;

      initialLogsMap.clear();
      res.logs.forEach((l) => {
        if (l.id) initialLogsMap.set(l.id, l);
      });
      hasInitialPaginationFinished = true;
      emitMerged(true);

      if (forceResplit || activeUnsubs.length === 0) {
        attachPartitionListeners(res.partitionSplitIds);
      }
    } catch (err) {
      if (!isDisposed) {
        onError?.(err);
      }
    }
  };

  void runPaginatedSetup(false);

  const handleForceRefresh = () => {
    if (!hasInitialPaginationFinished) return;
    void runPaginatedRefreshOnly();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('wingi_force_refresh', handleForceRefresh);
  }

  return () => {
    isDisposed = true;
    if (publishTimer) {
      clearTimeout(publishTimer);
      publishTimer = null;
    }
    if (periodicTimer) {
      clearInterval(periodicTimer);
      periodicTimer = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('wingi_force_refresh', handleForceRefresh);
    }
    clearPartitionListeners();
  };
}
