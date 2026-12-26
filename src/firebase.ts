import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  OAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  browserLocalPersistence,
  setPersistence,
  signOut as firebaseSignOut,
  sendPasswordResetEmail,
  onAuthStateChanged,
  type AuthProvider,
  type User,
} from 'firebase/auth';
import { 
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentSingleTabManager,
  memoryLocalCache,
  CACHE_SIZE_UNLIMITED,
  setLogLevel,
  collection as originalCollection,
  addDoc as originalAddDoc,
  updateDoc as originalUpdateDoc,
  deleteDoc as originalDeleteDoc,
  setDoc as originalSetDoc,
  getDocs as originalGetDocs,
  getDoc as originalGetDoc,
  onSnapshot as originalOnSnapshot,
  doc as originalDoc,
  getDocFromServer as originalGetDocFromServer,
  getDocsFromServer as originalGetDocsFromServer,
  enableNetwork as originalEnableNetwork
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { Client, OffDay, ServiceLog, BillingRecord, UserProfile } from './types';
import {
  classifyFirestoreError,
  recordCollectionSyncSuccess,
  recordFirestoreSyncError,
  SyncDiagnosticDetail,
} from './utils/firestoreSyncState';
import {
  ensureConnectivityListeners,
  markCloudReachable,
} from './utils/networkConnectivity';
import {
  enqueuePendingCloudMutation,
  generateQueuedDocId,
  isEphemeralTelemetryPath,
} from './utils/pendingCloudQueue';

// Suppress transient connection retry warnings in console
try {
  setLogLevel('error');
} catch (_) {}

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
try {
  auth.useDeviceLanguage();
} catch (_) {}

export const googleProvider = new GoogleAuthProvider();
googleProvider.addScope('email');
googleProvider.addScope('profile');
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const appleProvider = new OAuthProvider('apple.com');
appleProvider.addScope('email');
appleProvider.addScope('name');

export async function ensureAuthPersistence(): Promise<void> {
  try {
    await setPersistence(auth, browserLocalPersistence);
  } catch (_) {
    // Embedded iframes or strict private windows may restrict IndexedDB/localStorage;
    // Firebase Auth falls back to session/memory persistence automatically.
  }
}

export const ACTIVE_FIREBASE_PROJECT_ID = firebaseConfig.projectId || '';
export const FIREBASE_AUTH_DOMAIN = firebaseConfig.authDomain || '';

// Warm auth persistence on startup so signInWithPopup never loses browser user-gesture activation
if (typeof window !== 'undefined') {
  void ensureAuthPersistence();
}

export {
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  firebaseSignOut,
  sendPasswordResetEmail,
  onAuthStateChanged,
  OAuthProvider,
  type AuthProvider,
  type User,
};
export const ACTIVE_FIRESTORE_DATABASE_ID =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-d29c93eb-a8c2-4315-a34b-bc94b700b1b5';
const FIRESTORE_DATABASE_ID = ACTIVE_FIRESTORE_DATABASE_ID;

const FIRESTORE_MEMORY_FALLBACK_KEY = 'wingi_firestore_memory_fallback';
const useMemoryFallback =
  typeof window !== 'undefined' &&
  typeof window.sessionStorage !== 'undefined' &&
  window.sessionStorage.getItem(FIRESTORE_MEMORY_FALLBACK_KEY) === 'true';

// Auto-detect long-polling handles cellular/CGNAT proxies smoothly without forcing broken
// write-stream framing modes that can trigger PersistentWriteStream assertion da08.
// ignoreUndefinedProperties prevents synchronous SDK rejections on optional undefined fields.
const transportConfig = {
  experimentalAutoDetectLongPolling: true,
  ignoreUndefinedProperties: true,
};

let firestoreInstance: any;
try {
  if (useMemoryFallback) {
    firestoreInstance = initializeFirestore(
      app,
      {
        ...transportConfig,
        localCache: memoryLocalCache(),
      },
      FIRESTORE_DATABASE_ID
    );
  } else {
    firestoreInstance = initializeFirestore(
      app,
      {
        ...transportConfig,
        localCache: persistentLocalCache({
          tabManager: persistentSingleTabManager({ forceOwnership: true }),
          cacheSizeBytes: CACHE_SIZE_UNLIMITED,
        }),
      },
      FIRESTORE_DATABASE_ID
    );
  }
} catch (_) {
  try {
    firestoreInstance = initializeFirestore(
      app,
      {
        ...transportConfig,
        localCache: memoryLocalCache(),
      },
      FIRESTORE_DATABASE_ID
    );
  } catch (__) {
    firestoreInstance = getFirestore(app, FIRESTORE_DATABASE_ID);
  }
}

export const db = firestoreInstance;

// Start cellular-safe connectivity monitoring immediately
ensureConnectivityListeners();

let assertionRecoveryTriggered = false;
function isFirestoreInternalAssertionError(err: any): boolean {
  const msg = String(err?.message || err?.reason?.message || err?.reason || err || '').toLowerCase();
  return (
    msg.includes('internal assertion failed') ||
    (msg.includes('unexpected state') && (msg.includes('da08') || msg.includes('b815') || msg.includes('ca9') || msg.includes('firestore')))
  );
}

async function purgeCorruptedFirebaseIndexedDb(): Promise<void> {
  if (typeof window === 'undefined' || !window.indexedDB) return;
  try {
    if (typeof window.indexedDB.databases === 'function') {
      const dbs = await window.indexedDB.databases();
      for (const info of dbs) {
        const dbName = info?.name || '';
        // Only remove Firebase's own IndexedDB caches — NEVER touch wingi_portal_fast_db
        if (dbName && (dbName.startsWith('firestore') || dbName.includes('firebaseLocalStorage'))) {
          try {
            window.indexedDB.deleteDatabase(dbName);
          } catch (_) {}
        }
      }
    }
  } catch (_) {}
}

if (typeof window !== 'undefined' && !(window as any).__wingiFirestoreAssertionGuardInstalled) {
  (window as any).__wingiFirestoreAssertionGuardInstalled = true;
  const handleAssertionEvent = (event: any) => {
    const errObj = event?.error || event?.reason || event;
    if (!isFirestoreInternalAssertionError(errObj) || assertionRecoveryTriggered) return;
    assertionRecoveryTriggered = true;
    try {
      window.sessionStorage?.setItem(FIRESTORE_MEMORY_FALLBACK_KEY, 'true');
    } catch (_) {}
    console.warn('[FirestoreGuard] Detected internal SDK assertion; switching to clean memory cache fallback & purging stale SDK cache.');
    recordFirestoreSyncError(
      new Error('Cloud SDK state reset — automatically cleared stale cache; tap Sync or refresh if needed.'),
      OperationType.WRITE,
      'firestore/internal'
    );
    void purgeCorruptedFirebaseIndexedDb();
  };
  window.addEventListener('error', handleAssertionEvent);
  window.addEventListener('unhandledrejection', handleAssertionEvent);
}

export function isValidSignatureDataUrl(sig?: string | null): boolean {
  if (!sig || typeof sig !== 'string') return false;
  const trimmed = sig.trim();
  if (!trimmed) return false;
  // Filter out the 1x1 transparent PNG stub injected by localStorage media stripping
  if (trimmed.startsWith('data:image/') && trimmed.length < 180) return false;
  return trimmed.startsWith('data:image/') || trimmed.startsWith('http://') || trimmed.startsWith('https://');
}

let reconnectInFlight: Promise<void> | null = null;
let lastReconnectAt = 0;
const RECONNECT_COOLDOWN_MS = 12000;

export function isTargetIdCollisionError(err: any): boolean {
  const msg = String(err?.message || err || '').toLowerCase();
  return msg.includes('target id already exists');
}

export async function reconnectFirestoreNetwork(force = false): Promise<void> {
  const hadOfflineFallback =
    typeof window !== 'undefined' &&
    Boolean(window.localStorage) &&
    window.localStorage.getItem('wingi_offline_fallback') === 'true';

  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem('wingi_offline_fallback');
    } catch (_) {}
  }

  // Never spam enableNetwork(db) when Firestore is already active online — repeated
  // enableNetwork calls while listeners are mounted can cause Watch target ID collisions.
  if (!force && !hadOfflineFallback) {
    return;
  }

  const now = Date.now();
  if (!force && now - lastReconnectAt < RECONNECT_COOLDOWN_MS) {
    return;
  }

  if (reconnectInFlight) {
    return reconnectInFlight;
  }

  lastReconnectAt = now;
  reconnectInFlight = (async () => {
    try {
      await originalEnableNetwork(db);
    } catch (_) {
      // Ignore transient network re-enable errors
    } finally {
      reconnectInFlight = null;
    }
  })();

  return reconnectInFlight;
}

// Clear wingi_quota_exceeded on page load to attempt real Firestore connection.
// If Firestore quota is actually exceeded, it will trigger the error again and re-set it.
// This allows recovering from browser LocalStorage quota errors that falsely triggered it.
if (typeof window !== 'undefined' && window.localStorage) {
  try {
    localStorage.removeItem('wingi_quota_exceeded');
    localStorage.removeItem('wingi_quota_exceeded_at');
    localStorage.removeItem('wingi_offline_fallback');
  } catch (e) {
    console.error('Failed to clear offline flags:', e);
  }
}

export function clearCloudFallbackFlags(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const hadQuota = localStorage.getItem('wingi_quota_exceeded') === 'true';
    localStorage.removeItem('wingi_quota_exceeded');
    localStorage.removeItem('wingi_quota_exceeded_at');
    localStorage.removeItem('wingi_offline_fallback');
    if (hadQuota) {
      dispatchSafeEvent('wingi_quota_cleared_event');
    }
  } catch (_) {}
}

function markQuotaFallbackActive(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    localStorage.setItem('wingi_quota_exceeded', 'true');
    localStorage.setItem('wingi_quota_exceeded_at', String(Date.now()));
  } catch (_) {}
  dispatchSafeEvent('wingi_quota_exceeded_event');
}

function markOfflineFallbackActive(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    localStorage.setItem('wingi_offline_fallback', 'true');
  } catch (_) {}
  dispatchSafeEvent('wingi_offline_event');
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | null;
    email: string | null;
    emailVerified: boolean | null;
    isAnonymous: boolean | null;
    tenantId: string | null;
    providerInfo: Array<{
      providerId: string | null;
      email: string | null;
    }>;
  }
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  let cachedUserId: string | null = null;
  let cachedEmail: string | null = null;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = localStorage.getItem('wingi_current_user');
      if (raw) {
        const parsed = JSON.parse(raw);
        cachedUserId = parsed?.id || null;
        cachedEmail = parsed?.email || null;
      }
    } catch (_) {}
  }

  const fbUser = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: fbUser?.uid || cachedUserId,
      email: fbUser?.email || cachedEmail,
      emailVerified: fbUser?.emailVerified ?? null,
      isAnonymous: fbUser?.isAnonymous ?? null,
      tenantId: fbUser?.tenantId ?? null,
      providerInfo:
        fbUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    }
  };
  const stringifiedError = JSON.stringify(errInfo);

  // Recoverable transitions (offline/unavailable, quota limit, or Watch target ID reset)
  // should not throw uncaught payload errors or break active UI listeners.
  if (isTargetIdCollisionError(error)) {
    console.warn(`Firestore target ID reset on "${path || 'unknown'}" handled gracefully.`);
    recordFirestoreSyncError(error, operationType, path || 'unknown');
    return;
  }

  console.error('Firestore Error Payload:', stringifiedError);

  recordFirestoreSyncError(error, operationType, path || 'unknown');

  // If it's an offline/unavailable network error or quota error, log and return gracefully
  if (isFirestoreOfflineOrUnavailableError(error) || isGenuineFirestoreQuotaError(error)) {
    console.warn('Firestore offline/quota transition handled gracefully without throwing.');
    return;
  }

  throw new Error(stringifiedError);
}

export async function testFirestoreConnection(): Promise<{
  ok: boolean;
  diagnostic?: SyncDiagnosticDetail;
}> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      if (attempt === 1) {
        await reconnectFirestoreNetwork(true);
      }
      await originalGetDocFromServer(originalDoc(db, 'test', 'connection'));
      recordCollectionSyncSuccess('test/connection', 1, false);
      markCloudReachable();
      return { ok: true };
    } catch (error: any) {
      const classified = classifyFirestoreError(error);
      if (attempt === 0 && classified.category === 'network') {
        // On cellular connections, retry once after resetting network transport
        await new Promise((r) => setTimeout(r, 1200));
        continue;
      }
      const diagnostic = recordFirestoreSyncError(error, OperationType.GET, 'test/connection');
      if (error instanceof Error && error.message.includes('the client is offline')) {
        console.warn('Firestore server probe delayed on current network:', error.message);
      }
      return { ok: false, diagnostic };
    }
  }
  return { ok: false };
}

export function isGenuineFirestoreQuotaError(err: any): boolean {
  return classifyFirestoreError(err).category === 'quota';
}

export function isFirestoreOfflineOrUnavailableError(err: any): boolean {
  return classifyFirestoreError(err).category === 'network';
}

const QUOTA_FALLBACK_TTL_MS = 60_000;

export function isFallbackActive(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  if (localStorage.getItem('wingi_quota_exceeded') !== 'true') return false;
  const setAtRaw = localStorage.getItem('wingi_quota_exceeded_at');
  const setAt = setAtRaw ? Number(setAtRaw) : 0;
  // Auto-expire temporary quota/rate-limit fallback after 60s so a brief burst
  // never permanently traps a device in local-only mode for the rest of the session.
  if (setAt > 0 && Date.now() - setAt > QUOTA_FALLBACK_TTL_MS) {
    try {
      localStorage.removeItem('wingi_quota_exceeded');
      localStorage.removeItem('wingi_quota_exceeded_at');
    } catch (_) {}
    dispatchSafeEvent('wingi_quota_cleared_event');
    return false;
  }
  return true;
}

export function dispatchSafeEvent(eventName: string): void {
  try {
    if (typeof window !== 'undefined') {
      if (typeof Event === 'function') {
        window.dispatchEvent(new Event(eventName));
      } else {
        const evt = document.createEvent('Event');
        evt.initEvent(eventName, true, true);
        window.dispatchEvent(evt);
      }
    }
  } catch (e) {
    try {
      if (typeof window !== 'undefined') {
        const evt = document.createEvent('Event');
        evt.initEvent(eventName, true, true);
        window.dispatchEvent(evt);
      }
    } catch (_) {}
  }
}

// --- CLEAN EMPTY FALLBACKS (NO FAKE DEMO DATA OR HARDCODED CREDENTIALS) ---
const getInitialClientsFallback = (): Client[] => [];
const getInitialOffDaysFallback = (): OffDay[] => [];
const getInitialServiceLogsFallback = (): ServiceLog[] => [];
const getInitialBillingRecordsFallback = (): BillingRecord[] => [];
const getInitialProfilesFallback = (): UserProfile[] => [];

// --- LOCAL STORAGE DATA ENGINE (Lightweight metadata emergency fallback; full media lives in IndexedDB) ---
function stripHeavyMediaForLocalStorage(item: any): any {
  if (!item || typeof item !== 'object') return item;
  if (Array.isArray(item)) return item.map(stripHeavyMediaForLocalStorage);
  const cleaned: any = {};
  for (const k of Object.keys(item)) {
    const val = item[k];
    if (k === 'beforePicture' || k === 'afterPicture' || k === 'contractFile' || k === 'invoiceFile') {
      cleaned[k] = typeof val === 'string' && val.startsWith('data:') ? '' : val;
    } else if (k === 'beforeMedia' || k === 'afterMedia' || k === 'damagePhotos') {
      cleaned[k] = [];
    } else if (k === 'clientSignature' || k === 'issuerSignature' || k === 'contractOMSignature' || k === 'contractClientSignature') {
      cleaned[k] = val ? 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=' : '';
    } else if (typeof val === 'string' && (val.startsWith('data:') || val.length > 2500)) {
      cleaned[k] = val.startsWith('data:') ? '' : val.substring(0, 1000);
    } else if (typeof val === 'object' && val !== null) {
      cleaned[k] = stripHeavyMediaForLocalStorage(val);
    } else {
      cleaned[k] = val;
    }
  }
  return cleaned;
}

function saveFallbackData(collectionName: string, data: any[]) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const key = `wingi_fallback_${collectionName}`;

  if (collectionName === 'service_logs') {
    const sorted = [...data].sort((a, b) => {
      const dateA = a.updatedAt || a.signedAt || a.originalDate || '';
      const dateB = b.updatedAt || b.signedAt || b.originalDate || '';
      return dateB.localeCompare(dateA);
    });
    const stripped = sorted.slice(0, 150).map(stripHeavyMediaForLocalStorage);
    for (const limit of [stripped.length, 60, 20]) {
      try {
        localStorage.setItem(key, JSON.stringify(stripped.slice(0, limit)));
        return;
      } catch (_) {}
    }
    return;
  }

  const sanitized = data.map(stripHeavyMediaForLocalStorage);
  for (const limit of [sanitized.length, 50, 15]) {
    try {
      localStorage.setItem(key, JSON.stringify(sanitized.slice(0, limit)));
      return;
    } catch (_) {}
  }
}

const getLocalCollection = (collectionName: string): any[] => {
  const key = `wingi_fallback_${collectionName}`;
  const data = localStorage.getItem(key);
  if (data) {
    try {
      return JSON.parse(data);
    } catch (e) {
      return [];
    }
  }
  
  if (collectionName === 'clients') {
    const initial = getInitialClientsFallback();
    saveFallbackData(collectionName, initial);
    return initial;
  }
  if (collectionName === 'off_days') {
    const initial = getInitialOffDaysFallback();
    saveFallbackData(collectionName, initial);
    return initial;
  }
  if (collectionName === 'service_logs') {
    const initial = getInitialServiceLogsFallback();
    saveFallbackData(collectionName, initial);
    return initial;
  }
  if (collectionName === 'billing_records') {
    const initial = getInitialBillingRecordsFallback();
    saveFallbackData(collectionName, initial);
    return initial;
  }
  if (collectionName === 'user_profiles') {
    const initial = getInitialProfilesFallback();
    saveFallbackData(collectionName, initial);
    return initial;
  }
  return [];
};

const saveLocalCollection = (collectionName: string, data: any[]) => {
  saveFallbackData(collectionName, data);
  const storedData = getLocalCollection(collectionName);
  triggerListeners(collectionName, storedData);
};

// --- MOCK REALTIME SNAPSHOT LISNTER ENGINE ---
type ListenerCallback = (snapshot: any) => void;
const listeners = new Map<string, Set<ListenerCallback>>();

export function registerLocalListener(pathOrCollection: string, callback: ListenerCallback) {
  const parts = pathOrCollection.split('/').filter(Boolean);
  const isDoc = parts.length > 0 && parts.length % 2 === 0;

  if (!listeners.has(pathOrCollection)) {
    listeners.set(pathOrCollection, new Set());
  }
  listeners.get(pathOrCollection)!.add(callback);
  
  if (isDoc) {
    const colName = parts.slice(0, -1).join('/');
    const docId = parts[parts.length - 1];
    const items = getLocalCollection(colName);
    const found = items.find((item: any) => item.id === docId);
    callback({
      id: docId,
      exists: () => !!found,
      data: () => (found ? { ...found } : undefined)
    });
  } else {
    // Call immediately with current collection data
    const currentData = getLocalCollection(pathOrCollection);
    callback({
      docs: currentData.map(item => ({
        id: item.id || 'id',
        data: () => item,
        exists: () => true
      })),
      forEach: (cb: any) => {
        currentData.forEach(item => {
          cb({
            id: item.id || 'id',
            data: () => item,
            exists: () => true
          });
        });
      },
      empty: currentData.length === 0,
      size: currentData.length
    });
  }

  return () => {
    listeners.get(pathOrCollection)?.delete(callback);
  };
}

function triggerListeners(collectionName: string, data: any[]) {
  const collListeners = listeners.get(collectionName);
  if (collListeners) {
    const snapshot = {
      docs: data.map(item => ({
        id: item.id || 'id',
        data: () => item,
        exists: () => true
      })),
      forEach: (cb: any) => {
        data.forEach(item => {
          cb({
            id: item.id || 'id',
            data: () => item,
            exists: () => true
          });
        });
      },
      empty: data.length === 0,
      size: data.length
    };
    collListeners.forEach(callback => {
      try {
        callback(snapshot);
      } catch (e) {
        console.error('Error in mock snapshot listener:', e);
      }
    });
  }

  // Also trigger any active document-level listeners for this collection
  for (const [key, callbackSet] of listeners.entries()) {
    if (key.startsWith(`${collectionName}/`)) {
      const docId = key.substring(collectionName.length + 1);
      const found = data.find((it: any) => it.id === docId);
      const docSnapshot = {
        id: docId,
        exists: () => !!found,
        data: () => (found ? { ...found } : undefined)
      };
      callbackSet.forEach(callback => {
        try {
          callback(docSnapshot);
        } catch (e) {
          console.error('Error in mock document snapshot listener:', e);
        }
      });
    }
  }
}

export function cacheServiceLogsFallback(logs: ServiceLog[]): void {
  saveFallbackData('service_logs', logs);
}

// --- TRANSPARENT WRAPPER API ---
export { collection, doc, query, where, orderBy, limit, startAfter, documentId, writeBatch } from 'firebase/firestore';

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (
    value &&
    typeof value === 'object' &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
  ) {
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

function applyLocalQueryFilters(items: any[], queryRef: any): any[] {
  const filters = queryRef?._query?.filters || [];
  if (!Array.isArray(filters) || filters.length === 0) return items;

  const extractPrimitiveValue = (valObj: any): any => {
    if (!valObj || typeof valObj !== 'object') return valObj;
    if ('stringValue' in valObj) return valObj.stringValue;
    if ('booleanValue' in valObj) return valObj.booleanValue;
    if ('integerValue' in valObj) return Number(valObj.integerValue);
    if ('doubleValue' in valObj) return Number(valObj.doubleValue);
    if ('nullValue' in valObj) return null;
    if ('arrayValue' in valObj && Array.isArray(valObj.arrayValue?.values)) {
      return valObj.arrayValue.values.map(extractPrimitiveValue);
    }
    return valObj;
  };

  return items.filter((item) =>
    filters.every((f: any) => {
      const fieldName = f?.field?.segments?.[0];
      if (!fieldName) return true;

      const filterVal = extractPrimitiveValue(f.value);
      const itemVal = item?.[fieldName];
      const op = f.op;

      if (op === '==') return itemVal === filterVal;
      if (op === '!=') return itemVal !== filterVal;
      if (op === '>') return itemVal > filterVal;
      if (op === '>=') return itemVal >= filterVal;
      if (op === '<') return itemVal < filterVal;
      if (op === '<=') return itemVal <= filterVal;
      if (op === 'array-contains') return Array.isArray(itemVal) && itemVal.includes(filterVal);
      if (op === 'in') return Array.isArray(filterVal) && filterVal.includes(itemVal);
      if (op === 'not-in') return Array.isArray(filterVal) && !filterVal.includes(itemVal);

      return true;
    })
  );
}

export async function getDoc(docRef: any) {
  if (isFallbackActive()) {
    const path = docRef.path || docRef._path?.segments?.join('/') || String(docRef);
    const parts = path.split('/');
    if (parts.length >= 2) {
      const collectionName = parts[parts.length - 2];
      const docId = parts[parts.length - 1];
      const items = getLocalCollection(collectionName);
      const found = items.find((item: any) => item.id === docId);
      return {
        exists: () => !!found,
        data: () => found || null,
        id: docId
      };
    }
    return {
      exists: () => false,
      data: () => null,
      id: docRef.id
    };
  }

  try {
    return await originalGetDoc(docRef);
  } catch (err: any) {
    const path = docRef.path || docRef._path?.segments?.join('/') || String(docRef);
    const diag = recordFirestoreSyncError(err, OperationType.GET, path);
    if (diag.category === 'quota') {
      markQuotaFallbackActive();
    } else if (diag.category === 'network') {
      markOfflineFallbackActive();
    }
    return {
      exists: () => false,
      data: () => null,
      id: docRef.id
    };
  }
}

export async function getDocFromServer(docRef: any) {
  if (isFallbackActive()) {
    return {
      exists: () => false,
      data: () => null,
      id: docRef.id
    };
  }

  try {
    return await originalGetDocFromServer(docRef);
  } catch (err: any) {
    const path = docRef.path || docRef._path?.segments?.join('/') || String(docRef);
    const diag = recordFirestoreSyncError(err, OperationType.GET, path);
    if (diag.category === 'quota') {
      markQuotaFallbackActive();
    } else if (diag.category === 'network') {
      markOfflineFallbackActive();
    }
    return {
      exists: () => false,
      data: () => null,
      id: docRef.id
    };
  }
}

export async function addDoc(collectionRef: any, data: any) {
  const path = collectionRef.path || collectionRef._path?.segments?.join('/') || String(collectionRef);
  const safeData = stripUndefinedDeep(data);
  const queueAndStoreLocally = (lastError?: string) => {
    const newId = generateQueuedDocId(path);
    const items = getLocalCollection(path);
    const newItem = { id: newId, ...safeData };
    items.push(newItem);
    saveLocalCollection(path, items);
    enqueuePendingCloudMutation({
      op: 'set',
      path,
      docId: newId,
      data: safeData,
      lastError,
    });
    return { id: newId, path: `${path}/${newId}` };
  };

  if (isFallbackActive()) {
    return queueAndStoreLocally('quota-fallback-active');
  }

  try {
    const res = await originalAddDoc(collectionRef, safeData);
    markCloudReachable();
    return res;
  } catch (err: any) {
    const diag = recordFirestoreSyncError(err, OperationType.CREATE, path);
    if (diag.category === 'quota') {
      markQuotaFallbackActive();
      return queueAndStoreLocally(diag.message);
    }
    if (diag.category === 'network') {
      markOfflineFallbackActive();
      return queueAndStoreLocally(diag.message);
    }
    if (isEphemeralTelemetryPath(path)) {
      const items = getLocalCollection(path);
      const newId = generateQueuedDocId(path);
      items.push({ id: newId, ...safeData });
      saveLocalCollection(path, items);
      return { id: newId, path: `${path}/${newId}` };
    }
    // Never pretend a rejected business write succeeded locally!
    throw err;
  }
}

export async function updateDoc(docRef: any, data: any) {
  const docId = docRef.id || docRef._key?.path?.segments?.slice(-1)[0] || '';
  const path = docRef.parent?.path || docRef._key?.path?.segments?.slice(0, -1).join('/') || '';
  const safeData = stripUndefinedDeep(data);

  const queueAndStoreLocally = (lastError?: string) => {
    const items = getLocalCollection(path);
    const exists = items.some((item: any) => item.id === docId);
    const updatedItems = exists
      ? items.map((item: any) => (item.id === docId ? { ...item, ...safeData } : item))
      : [...items, { id: docId, ...safeData }];
    saveLocalCollection(path, updatedItems);
    enqueuePendingCloudMutation({
      op: 'update',
      path,
      docId,
      data: safeData,
      lastError,
    });
  };

  if (isFallbackActive()) {
    queueAndStoreLocally('quota-fallback-active');
    return;
  }

  try {
    const res = await originalUpdateDoc(docRef, safeData);
    markCloudReachable();
    return res;
  } catch (err: any) {
    const diag = recordFirestoreSyncError(err, OperationType.UPDATE, `${path}/${docId}`);
    if (diag.category === 'quota') {
      markQuotaFallbackActive();
      queueAndStoreLocally(diag.message);
      return;
    }
    if (diag.category === 'network') {
      markOfflineFallbackActive();
      queueAndStoreLocally(diag.message);
      return;
    }
    if (isEphemeralTelemetryPath(path)) {
      const items = getLocalCollection(path);
      const updatedItems = items.map((item: any) =>
        item.id === docId ? { ...item, ...safeData } : item
      );
      saveLocalCollection(path, updatedItems);
      return;
    }
    throw err;
  }
}

export async function deleteDoc(docRef: any) {
  const docId = docRef.id || docRef._key?.path?.segments?.slice(-1)[0] || '';
  const path = docRef.parent?.path || docRef._key?.path?.segments?.slice(0, -1).join('/') || '';

  const queueAndDeleteLocally = (lastError?: string) => {
    const items = getLocalCollection(path);
    const updatedItems = items.filter((item: any) => item.id !== docId);
    saveLocalCollection(path, updatedItems);
    enqueuePendingCloudMutation({
      op: 'delete',
      path,
      docId,
      lastError,
    });
  };

  if (isFallbackActive()) {
    queueAndDeleteLocally('quota-fallback-active');
    return;
  }

  try {
    const res = await originalDeleteDoc(docRef);
    markCloudReachable();
    return res;
  } catch (err: any) {
    const diag = recordFirestoreSyncError(err, OperationType.DELETE, `${path}/${docId}`);
    if (diag.category === 'quota') {
      markQuotaFallbackActive();
      queueAndDeleteLocally(diag.message);
      return;
    }
    if (diag.category === 'network') {
      markOfflineFallbackActive();
      queueAndDeleteLocally(diag.message);
      return;
    }
    if (isEphemeralTelemetryPath(path)) {
      const items = getLocalCollection(path);
      saveLocalCollection(path, items.filter((item: any) => item.id !== docId));
      return;
    }
    throw err;
  }
}

export async function setDoc(docRef: any, data: any, options?: any) {
  const docId = docRef.id || docRef._key?.path?.segments?.slice(-1)[0] || '';
  const path = docRef.parent?.path || docRef._key?.path?.segments?.slice(0, -1).join('/') || '';
  const safeData = stripUndefinedDeep(data);

  const queueAndStoreLocally = (lastError?: string) => {
    const items = getLocalCollection(path);
    const exists = items.some((item: any) => item.id === docId);
    const updatedItems = exists
      ? items.map((item: any) => {
          if (item.id === docId) {
            return options?.merge ? { ...item, ...safeData } : { id: docId, ...safeData };
          }
          return item;
        })
      : [...items, { id: docId, ...safeData }];
    saveLocalCollection(path, updatedItems);
    enqueuePendingCloudMutation({
      op: 'set',
      path,
      docId,
      data: safeData,
      ...(options?.merge ? { merge: true } : {}),
      lastError,
    });
  };

  if (isFallbackActive()) {
    queueAndStoreLocally('quota-fallback-active');
    return;
  }

  try {
    const res = await originalSetDoc(docRef, safeData, options);
    markCloudReachable();
    return res;
  } catch (err: any) {
    const diag = recordFirestoreSyncError(err, OperationType.WRITE, `${path}/${docId}`);
    if (diag.category === 'quota') {
      markQuotaFallbackActive();
      queueAndStoreLocally(diag.message);
      return;
    }
    if (diag.category === 'network') {
      markOfflineFallbackActive();
      queueAndStoreLocally(diag.message);
      return;
    }
    if (isEphemeralTelemetryPath(path)) {
      const items = getLocalCollection(path);
      const exists = items.some((item: any) => item.id === docId);
      const updatedItems = exists
        ? items.map((item: any) =>
            item.id === docId
              ? options?.merge
                ? { ...item, ...safeData }
                : { id: docId, ...safeData }
              : item
          )
        : [...items, { id: docId, ...safeData }];
      saveLocalCollection(path, updatedItems);
      return;
    }
    throw err;
  }
}

export async function strictSetDocToCloud(docRef: any, data: any, options?: any): Promise<void> {
  const docId = docRef.id || docRef._key?.path?.segments?.slice(-1)[0] || '';
  const path = docRef.parent?.path || docRef._key?.path?.segments?.slice(0, -1).join('/') || '';
  const safeData = stripUndefinedDeep(data);
  try {
    await originalSetDoc(docRef, safeData, options);
    markCloudReachable();
  } catch (err: any) {
    recordFirestoreSyncError(err, OperationType.WRITE, `${path}/${docId}`);
    throw err;
  }
}

export async function strictAddDocToCloud(collectionRef: any, data: any) {
  const path = collectionRef.path || collectionRef._path?.segments?.[0] || String(collectionRef);
  const safeData = stripUndefinedDeep(data);
  try {
    const res = await originalAddDoc(collectionRef, safeData);
    markCloudReachable();
    return res;
  } catch (err: any) {
    recordFirestoreSyncError(err, OperationType.CREATE, path);
    throw err;
  }
}

export async function strictUpdateDocToCloud(docRef: any, data: any): Promise<void> {
  const docId = docRef.id || docRef._key?.path?.segments?.slice(-1)[0] || '';
  const path = docRef.parent?.path || docRef._key?.path?.segments?.slice(0, -1).join('/') || '';
  const safeData = stripUndefinedDeep(data);
  try {
    await originalUpdateDoc(docRef, safeData);
    markCloudReachable();
  } catch (err: any) {
    recordFirestoreSyncError(err, OperationType.UPDATE, `${path}/${docId}`);
    throw err;
  }
}

export async function strictDeleteDocToCloud(docRef: any): Promise<void> {
  const docId = docRef.id || docRef._key?.path?.segments?.slice(-1)[0] || '';
  const path = docRef.parent?.path || docRef._key?.path?.segments?.slice(0, -1).join('/') || '';
  try {
    await originalDeleteDoc(docRef);
    markCloudReachable();
  } catch (err: any) {
    recordFirestoreSyncError(err, OperationType.DELETE, `${path}/${docId}`);
    throw err;
  }
}

const inFlightCollectionReads = new Map<string, Promise<any>>();

export async function getDocs(queryRef: any) {
  const path = queryRef.path || queryRef.parent?.path || queryRef._query?.path?.segments?.[0] || String(queryRef);

  if (isFallbackActive()) {
    const collectionName = path;
    const currentData = applyLocalQueryFilters(getLocalCollection(collectionName), queryRef);

    return {
      docs: currentData.map(item => ({
        id: item.id || 'id',
        data: () => item,
        exists: () => true
      })),
      forEach: (cb: any) => {
        currentData.forEach(item => {
          cb({
            id: item.id || 'id',
            data: () => item,
            exists: () => true
          });
        });
      },
      empty: currentData.length === 0
    };
  }

  const isPlainUnfilteredCollection =
    Boolean(path) &&
    queryRef?.type === 'collection' &&
    !queryRef?._query?.filters?.length &&
    !queryRef?._query?.limit &&
    !queryRef?._query?.startAt &&
    !queryRef?._query?.endAt;

  if (isPlainUnfilteredCollection) {
    const existing = inFlightCollectionReads.get(path);
    if (existing) {
      return existing;
    }
  }

  const execute = async () => {
    try {
      const snap = await originalGetDocs(queryRef);
      const fromCache = Boolean(snap.metadata?.fromCache);
      recordCollectionSyncSuccess(path, snap.size ?? snap.docs?.length ?? 0, fromCache);
      if (!fromCache) {
        markCloudReachable();
      }
      return snap;
    } catch (err: any) {
      const diag = recordFirestoreSyncError(err, OperationType.LIST, path);
      if (diag.category === 'quota') {
        markQuotaFallbackActive();
      } else if (diag.category === 'network') {
        markOfflineFallbackActive();
      }
      const collectionName = path;
      const currentData = applyLocalQueryFilters(getLocalCollection(collectionName), queryRef);
      return {
        docs: currentData.map(item => ({
          id: item.id || 'id',
          data: () => item,
          exists: () => true
        })),
        forEach: (cb: any) => {
          currentData.forEach(item => {
            cb({
              id: item.id || 'id',
              data: () => item,
              exists: () => true
            });
          });
        },
        empty: currentData.length === 0
      };
    }
  };

  if (isPlainUnfilteredCollection) {
    const promise = execute().finally(() => {
      inFlightCollectionReads.delete(path);
    });
    inFlightCollectionReads.set(path, promise);
    return promise;
  }

  return execute();
}

export async function getDocsFromServer(queryRef: any) {
  const path = queryRef.path || queryRef.parent?.path || queryRef._query?.path?.segments?.[0] || String(queryRef);
  try {
    const snap = await originalGetDocsFromServer(queryRef);
    recordCollectionSyncSuccess(path, snap.size ?? snap.docs?.length ?? 0, false);
    markCloudReachable();
    return snap;
  } catch (err: any) {
    const classified = classifyFirestoreError(err);
    if (classified.category === 'network') {
      // Fall back to cache-enabled getDocs if server is momentarily unreachable on cellular handoff
      return getDocs(queryRef);
    }
    recordFirestoreSyncError(err, OperationType.LIST, path);
    throw err;
  }
}

export function onSnapshot(ref: any, callback: any, errorCallback?: any) {
  const path = ref.path || ref.parent?.path || ref._query?.path?.segments?.join('/') || (ref._key?.path?.segments ? ref._key.path.segments.join('/') : String(ref));

  if (isFallbackActive()) {
    return registerLocalListener(path, callback);
  }

  let isUnsubscribed = false;
  let localUnsubscribe: (() => void) | null = null;
  let activeOriginalUnsubscribe: (() => void) | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let targetIdRetryCount = 0;
  const MAX_TARGET_ID_RETRIES = 3;

  const attachListener = () => {
    if (isUnsubscribed) return;

    if (activeOriginalUnsubscribe) {
      try {
        activeOriginalUnsubscribe();
      } catch (_) {}
      activeOriginalUnsubscribe = null;
    }

    activeOriginalUnsubscribe = originalOnSnapshot(
      ref,
      (snapshot: any) => {
        if (isUnsubscribed) return;
        targetIdRetryCount = 0;

        if (localUnsubscribe) {
          localUnsubscribe();
          localUnsubscribe = null;
        }

        const fromCache = Boolean(snapshot?.metadata?.fromCache);
        if (!fromCache) {
          markCloudReachable();
        }

        // Check if snapshot is a QuerySnapshot or DocumentSnapshot
        if (snapshot && typeof snapshot.forEach === 'function') {
          const dataList: any[] = [];
          snapshot.forEach((docItem: any) => {
            dataList.push({ id: docItem.id, ...docItem.data() });
          });
          recordCollectionSyncSuccess(path, dataList.length, fromCache);
          const hasFiltersOrLimit = Boolean(
            (Array.isArray(ref?._query?.filters) && ref._query.filters.length > 0) ||
            ref?._query?.limit != null
          );
          if (!hasFiltersOrLimit) {
            if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
              (window as any).requestIdleCallback(() => saveFallbackData(path, dataList), { timeout: 2000 });
            } else {
              setTimeout(() => saveFallbackData(path, dataList), 50);
            }
          }
        } else if (snapshot && (typeof snapshot.exists === 'function' || typeof snapshot.data === 'function')) {
          // Document Snapshot
          const docData = typeof snapshot.data === 'function' ? snapshot.data() : null;
          recordCollectionSyncSuccess(path, docData ? 1 : 0, fromCache);
          const parts = path.split('/').filter(Boolean);
          if (parts.length >= 2) {
            const colName = parts.slice(0, -1).join('/');
            const docId = parts[parts.length - 1];
            const colData = getLocalCollection(colName);
            if (docData) {
              const idx = colData.findIndex((it: any) => it.id === docId);
              if (idx >= 0) colData[idx] = { id: docId, ...docData };
              else colData.push({ id: docId, ...docData });
              saveFallbackData(colName, colData);
            }
          }
        }

        callback(snapshot);
      },
      (error) => {
        if (isUnsubscribed) return;

        // Auto-recover from transient Watch target ID collisions without crashing the listener
        if (isTargetIdCollisionError(error) && targetIdRetryCount < MAX_TARGET_ID_RETRIES) {
          targetIdRetryCount += 1;
          const delayMs = 350 * targetIdRetryCount + Math.floor(Math.random() * 200);
          console.warn(
            `Firestore Watch target collision on "${path}" (attempt ${targetIdRetryCount}/${MAX_TARGET_ID_RETRIES}); re-subscribing cleanly.`
          );
          if (activeOriginalUnsubscribe) {
            try {
              activeOriginalUnsubscribe();
            } catch (_) {}
            activeOriginalUnsubscribe = null;
          }
          if (!localUnsubscribe) {
            localUnsubscribe = registerLocalListener(path, callback);
          }
          if (retryTimer) clearTimeout(retryTimer);
          retryTimer = setTimeout(() => {
            retryTimer = null;
            attachListener();
          }, delayMs);
          return;
        }

        const diag = recordFirestoreSyncError(error, OperationType.LIST, path);
        const isQuotaErr = diag.category === 'quota';
        const isOfflineErr = diag.category === 'network';
        const isTargetCollision = isTargetIdCollisionError(error);

        if (isQuotaErr) {
          markQuotaFallbackActive();
        } else if (isOfflineErr) {
          markOfflineFallbackActive();
        }

        // Trigger local listener so UI stays populated seamlessly without erroring out
        if (!localUnsubscribe) {
          localUnsubscribe = registerLocalListener(path, callback);
        }

        // Only notify errorCallback if not a standard offline/unavailable connection transition or recovered target collision
        if (errorCallback && !isOfflineErr && !isTargetCollision) {
          try {
            errorCallback(error);
          } catch (_) {}
        }
      }
    );
  };

  attachListener();

  return () => {
    isUnsubscribed = true;
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    if (localUnsubscribe) {
      localUnsubscribe();
      localUnsubscribe = null;
    }
    if (activeOriginalUnsubscribe) {
      try {
        activeOriginalUnsubscribe();
      } catch (_) {}
      activeOriginalUnsubscribe = null;
    }
  };
}
