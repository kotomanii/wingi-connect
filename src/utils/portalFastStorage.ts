/**
 * High-Performance Client Portal Fast Storage & Offline Cache
 * Uses browser IndexedDB with an in-memory Hot Cache layer.
 * Enables sub-10ms data retrieval for service logs, certificates, and client profiles
 * even on low-end or older mobile phones and poor cellular networks.
 */

import { ServiceLog, Client, BillingRecord } from '../types';

const DB_NAME = 'wingi_portal_fast_db';
const DB_VERSION = 3;
const STORE_LOGS = 'service_logs';
const STORE_CLIENTS = 'clients';
const STORE_BILLS = 'billing_records';
const STORE_META = 'metadata';
const STORE_OFFLINE_QUEUE = 'offline_queue';

// In-Memory Hot Cache (0ms synchronous access for instant first-frame render)
const hotLogsCache = new Map<string, ServiceLog[]>();
const hotLogsByIdCache = new Map<string, ServiceLog>();
const hotClientCache = new Map<string, Client>();
const hotBillsCache = new Map<string, BillingRecord[]>();

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (typeof window === 'undefined' || !window.indexedDB) {
    return Promise.reject(new Error('IndexedDB not supported'));
  }

  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      try {
        const req = window.indexedDB.open(DB_NAME, DB_VERSION);

        req.onupgradeneeded = (event) => {
          const db = (event.target as IDBOpenDBRequest).result;
          if (!db.objectStoreNames.contains(STORE_LOGS)) {
            const logStore = db.createObjectStore(STORE_LOGS, { keyPath: 'id' });
            logStore.createIndex('clientId', 'clientId', { unique: false });
            logStore.createIndex('originalDate', 'originalDate', { unique: false });
          }
          if (!db.objectStoreNames.contains(STORE_CLIENTS)) {
            db.createObjectStore(STORE_CLIENTS, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(STORE_BILLS)) {
            const billStore = db.createObjectStore(STORE_BILLS, { keyPath: 'id' });
            billStore.createIndex('clientId', 'clientId', { unique: false });
          }
          if (!db.objectStoreNames.contains(STORE_META)) {
            db.createObjectStore(STORE_META, { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains(STORE_OFFLINE_QUEUE)) {
            db.createObjectStore(STORE_OFFLINE_QUEUE, { keyPath: 'key' });
          }
        };

        req.onsuccess = () => resolve(req.result);
        req.onerror = () => {
          dbPromise = null;
          reject(req.error);
        };
      } catch (err) {
        dbPromise = null;
        reject(err);
      }
    });
  }

  return dbPromise;
}

/**
 * Synchronous hot-cache retrieval (0 milliseconds)
 */
export function getSyncMemoryLogs(clientId: string): ServiceLog[] | null {
  if (!clientId) return null;
  const cleanId = clientId.trim().toLowerCase();
  for (const [key, val] of hotLogsCache.entries()) {
    if (key.toLowerCase() === cleanId) return val;
  }
  return null;
}

/**
 * Fast asynchronous IndexedDB fetch for client logs (typically 2-15 milliseconds)
 */
export async function getFastClientLogs(clientId: string): Promise<ServiceLog[]> {
  if (!clientId) return [];
  const cleanId = clientId.trim();

  // 1. Check in-memory hot cache first (0ms)
  const mem = getSyncMemoryLogs(cleanId);
  if (mem && mem.length > 0) return mem;

  // 2. Query IndexedDB (<15ms)
  try {
    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_LOGS, 'readonly');
      const store = tx.objectStore(STORE_LOGS);
      const index = store.index('clientId');

      // Check variations of client ID for maximum compatibility
      const rawNum = cleanId.replace(/^CL[-_\s]*/i, '').replace(/[-_\s]/g, '');
      const candidateIds = Array.from(new Set([
        cleanId,
        cleanId.toUpperCase(),
        cleanId.toLowerCase(),
        `CL_${rawNum}`,
        `CL-${rawNum}`,
        `CL${rawNum}`,
        rawNum
      ].filter(Boolean)));

      const foundMap = new Map<string, ServiceLog>();
      let completedQueries = 0;

      candidateIds.forEach(candId => {
        const req = index.getAll(candId);
        req.onsuccess = () => {
          const res = req.result as ServiceLog[];
          if (Array.isArray(res)) {
            res.forEach(item => { if (item.id) foundMap.set(item.id, item); });
          }
          completedQueries++;
          if (completedQueries === candidateIds.length) {
            const results = Array.from(foundMap.values());
            if (results.length > 0) {
              hotLogsCache.set(cleanId, results);
            }
            resolve(results);
          }
        };
        req.onerror = () => {
          completedQueries++;
          if (completedQueries === candidateIds.length) {
            resolve(Array.from(foundMap.values()));
          }
        };
      });
    });
  } catch (err) {
    console.warn('[FastStorage] getFastClientLogs fallback:', err);
    return [];
  }
}

/**
 * Saves client service logs to both In-Memory Hot Cache and IndexedDB asynchronously
 */
export async function saveFastClientLogs(clientId: string, logs: ServiceLog[]): Promise<void> {
  if (!clientId || !Array.isArray(logs) || logs.length === 0) return;
  const cleanId = clientId.trim();

  // 1. Update in-memory hot cache immediately (0ms)
  hotLogsCache.set(cleanId, logs);

  // 2. Persist to IndexedDB in background
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_LOGS, 'readwrite');
    const store = tx.objectStore(STORE_LOGS);

    logs.forEach(log => {
      if (log.id) {
        // Guarantee clientId is associated with this record
        const record = { ...log, clientId: log.clientId || cleanId };
        hotLogsByIdCache.set(log.id, record);
        store.put(record);
      }
    });

    return new Promise((resolve) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve(); // Non-blocking
    });
  } catch (err) {
    console.warn('[FastStorage] saveFastClientLogs non-fatal error:', err);
  }
}

/**
 * Fast IndexedDB cache for client profile
 */
export async function getFastClient(clientId: string): Promise<Client | null> {
  if (!clientId) return null;
  const cleanId = clientId.trim();

  if (hotClientCache.has(cleanId)) {
    return hotClientCache.get(cleanId) || null;
  }

  try {
    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_CLIENTS, 'readonly');
      const store = tx.objectStore(STORE_CLIENTS);
      const req = store.get(cleanId);
      req.onsuccess = () => {
        const client = req.result as Client | undefined;
        if (client) hotClientCache.set(cleanId, client);
        resolve(client || null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function saveFastClient(client: Client): Promise<void> {
  if (!client || !client.id) return;
  hotClientCache.set(client.id, client);

  try {
    const db = await openDB();
    const tx = db.transaction(STORE_CLIENTS, 'readwrite');
    tx.objectStore(STORE_CLIENTS).put(client);
  } catch (e) {
    // Non-fatal
  }
}

/**
 * Fast IndexedDB cache for billing records
 */
export async function getFastBillingRecords(clientId: string): Promise<BillingRecord[]> {
  if (!clientId) return [];
  const cleanId = clientId.trim();

  if (hotBillsCache.has(cleanId)) {
    return hotBillsCache.get(cleanId) || [];
  }

  try {
    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_BILLS, 'readonly');
      const store = tx.objectStore(STORE_BILLS);
      const index = store.index('clientId');
      const req = index.getAll(cleanId);
      req.onsuccess = () => {
        const bills = req.result as BillingRecord[];
        if (Array.isArray(bills) && bills.length > 0) {
          hotBillsCache.set(cleanId, bills);
          resolve(bills);
        } else {
          resolve([]);
        }
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function saveFastBillingRecords(clientId: string, records: BillingRecord[]): Promise<void> {
  if (!clientId || !Array.isArray(records)) return;
  hotBillsCache.set(clientId, records);

  try {
    const db = await openDB();
    const tx = db.transaction(STORE_BILLS, 'readwrite');
    const store = tx.objectStore(STORE_BILLS);
    records.forEach(r => {
      if (r.id) store.put(r);
    });
  } catch {
    // Non-fatal
  }
}

/**
 * Employee Portal Instant IndexedDB Hydration (caches full HD photos & records off main thread)
 */
async function getAllFromStore<T>(storeName: string): Promise<T[]> {
  try {
    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

async function replaceAllInStore<T extends { id?: string }>(storeName: string, items: T[]): Promise<void> {
  if (!Array.isArray(items)) return;
  try {
    const db = await openDB();
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    store.clear();
    for (const item of items) {
      if (item && item.id) {
        store.put(item);
      }
    }
    return new Promise((resolve) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Non-fatal
  }
}

export async function getAllFastClients(): Promise<Client[]> {
  return getAllFromStore<Client>(STORE_CLIENTS);
}

export async function saveAllFastClients(clients: Client[]): Promise<void> {
  if (!Array.isArray(clients) || clients.length === 0) return;
  clients.forEach((c) => {
    if (c?.id) hotClientCache.set(c.id, c);
  });
  return replaceAllInStore(STORE_CLIENTS, clients);
}

export async function getAllFastServiceLogs(): Promise<ServiceLog[]> {
  return getAllFromStore<ServiceLog>(STORE_LOGS);
}

export async function saveAllFastServiceLogs(logs: ServiceLog[]): Promise<void> {
  if (!Array.isArray(logs) || logs.length === 0) return;
  logs.forEach((log) => {
    if (log?.id) hotLogsByIdCache.set(log.id, log);
  });
  return replaceAllInStore(STORE_LOGS, logs);
}

export async function getAllFastBillingRecords(): Promise<BillingRecord[]> {
  return getAllFromStore<BillingRecord>(STORE_BILLS);
}

export async function saveAllFastBillingRecords(records: BillingRecord[]): Promise<void> {
  if (!Array.isArray(records) || records.length === 0) return;
  return replaceAllInStore(STORE_BILLS, records);
}

export function isRealDataImageUrl(val?: string | null): boolean {
  if (!val || typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('data:image/')) {
    return trimmed.length >= 180; // Exclude 1x1 transparent stub pixel
  }
  return trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('/');
}

function countLogMedia(log?: Partial<ServiceLog> | null): number {
  if (!log) return 0;
  let count = 0;
  if (Array.isArray(log.beforeMedia)) count += log.beforeMedia.filter(isRealDataImageUrl).length;
  if (Array.isArray(log.afterMedia)) count += log.afterMedia.filter(isRealDataImageUrl).length;
  if (Array.isArray(log.damagePhotos)) count += log.damagePhotos.filter(isRealDataImageUrl).length;
  if (isRealDataImageUrl(log.beforePicture)) count += 1;
  if (isRealDataImageUrl(log.afterPicture)) count += 1;
  return count;
}

/**
 * Merges incoming logs (e.g., from localStorage fallback or partial sync) with cached
 * IndexedDB/in-memory full-resolution photos and signatures so media is never accidentally lost.
 */
export function mergeLogWithPreservedMedia(incoming: ServiceLog, cached?: ServiceLog): ServiceLog {
  if (!cached) return incoming;
  const merged: ServiceLog = { ...incoming };

  if ((!merged.beforeMedia || merged.beforeMedia.filter(isRealDataImageUrl).length === 0) && cached.beforeMedia && cached.beforeMedia.length > 0) {
    merged.beforeMedia = cached.beforeMedia;
    if (!merged.beforeMediaMeta?.length && cached.beforeMediaMeta?.length) {
      merged.beforeMediaMeta = cached.beforeMediaMeta;
    }
  }
  if ((!merged.afterMedia || merged.afterMedia.filter(isRealDataImageUrl).length === 0) && cached.afterMedia && cached.afterMedia.length > 0) {
    merged.afterMedia = cached.afterMedia;
    if (!merged.afterMediaMeta?.length && cached.afterMediaMeta?.length) {
      merged.afterMediaMeta = cached.afterMediaMeta;
    }
  }
  if ((!merged.damagePhotos || merged.damagePhotos.filter(isRealDataImageUrl).length === 0) && cached.damagePhotos && cached.damagePhotos.length > 0) {
    merged.damagePhotos = cached.damagePhotos;
    if (!merged.damageMediaMeta?.length && cached.damageMediaMeta?.length) {
      merged.damageMediaMeta = cached.damageMediaMeta;
    }
  }
  if (!isRealDataImageUrl(merged.beforePicture) && isRealDataImageUrl(cached.beforePicture)) {
    merged.beforePicture = cached.beforePicture;
  }
  if (!isRealDataImageUrl(merged.afterPicture) && isRealDataImageUrl(cached.afterPicture)) {
    merged.afterPicture = cached.afterPicture;
  }
  if (!isRealDataImageUrl(merged.clientSignature) && isRealDataImageUrl(cached.clientSignature)) {
    merged.clientSignature = cached.clientSignature;
  }
  return merged;
}

export async function mergePreserveMediaLogs(incomingLogs: ServiceLog[]): Promise<ServiceLog[]> {
  if (!Array.isArray(incomingLogs) || incomingLogs.length === 0) return incomingLogs;

  // Populate hot cache from IndexedDB once if empty
  if (hotLogsByIdCache.size === 0) {
    const stored = await getAllFastServiceLogs().catch(() => []);
    for (const s of stored) {
      if (s?.id) hotLogsByIdCache.set(s.id, s);
    }
  }

  return incomingLogs.map((log) => {
    if (!log?.id) return log;
    const cached = hotLogsByIdCache.get(log.id);
    if (!cached) {
      if (countLogMedia(log) > 0 || isRealDataImageUrl(log.clientSignature)) {
        hotLogsByIdCache.set(log.id, log);
      }
      return log;
    }
    const hydrated = mergeLogWithPreservedMedia(log, cached);
    if (countLogMedia(hydrated) >= countLogMedia(cached)) {
      hotLogsByIdCache.set(log.id, hydrated);
    }
    return hydrated;
  });
}

export async function getFastOfflineQueue<T = any>(key: string): Promise<T[]> {
  if (!key) return [];
  try {
    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_OFFLINE_QUEUE, 'readonly');
      const store = tx.objectStore(STORE_OFFLINE_QUEUE);
      const req = store.get(key);
      req.onsuccess = () => {
        const res = req.result as { key: string; items?: T[] } | undefined;
        resolve(Array.isArray(res?.items) ? res.items : []);
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function saveFastOfflineQueue<T = any>(key: string, items: T[]): Promise<void> {
  if (!key || !Array.isArray(items)) return;
  try {
    const db = await openDB();
    const tx = db.transaction(STORE_OFFLINE_QUEUE, 'readwrite');
    const store = tx.objectStore(STORE_OFFLINE_QUEUE);
    store.put({ key, items, updatedAt: Date.now() });
    return new Promise((resolve) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Non-fatal
  }
}


