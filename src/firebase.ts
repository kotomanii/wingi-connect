import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as firebaseSignOut,
  onAuthStateChanged,
} from 'firebase/auth';
import { 
  getFirestore,
  initializeFirestore,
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
  getDocFromServer as originalGetDocFromServer
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { Client, OffDay, ServiceLog, BillingRecord, UserProfile } from './types';
import {
  classifyFirestoreError,
  recordCollectionSyncSuccess,
  recordFirestoreSyncError,
  SyncDiagnosticDetail,
} from './utils/firestoreSyncState';

// Suppress transient connection retry warnings in console
try {
  setLogLevel('error');
} catch (_) {}

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
export { signInWithPopup, firebaseSignOut, onAuthStateChanged };

let firestoreInstance: any;
try {
  // Use experimentalForceLongPolling for robust connectivity inside iframes, proxies, and web clients
  firestoreInstance = initializeFirestore(app, {
    experimentalForceLongPolling: true,
  }, firebaseConfig.firestoreDatabaseId);
} catch (_) {
  firestoreInstance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
}

export const db = firestoreInstance;

// Clear wingi_quota_exceeded on page load to attempt real Firestore connection.
// If Firestore quota is actually exceeded, it will trigger the error again and re-set it.
// This allows recovering from browser LocalStorage quota errors that falsely triggered it.
if (typeof window !== 'undefined' && window.localStorage) {
  try {
    localStorage.removeItem('wingi_quota_exceeded');
    localStorage.removeItem('wingi_offline_fallback');
  } catch (e) {
    console.error('Failed to clear offline flags:', e);
  }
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
  try {
    await originalGetDocFromServer(originalDoc(db, 'test', 'connection'));
    recordCollectionSyncSuccess('test/connection', 1, false);
    return { ok: true };
  } catch (error: any) {
    const diagnostic = recordFirestoreSyncError(error, OperationType.GET, 'test/connection');
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
    return { ok: false, diagnostic };
  }
}

export function isGenuineFirestoreQuotaError(err: any): boolean {
  return classifyFirestoreError(err).category === 'quota';
}

export function isFirestoreOfflineOrUnavailableError(err: any): boolean {
  return classifyFirestoreError(err).category === 'network';
}

export function isFallbackActive(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  return localStorage.getItem('wingi_quota_exceeded') === 'true';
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

// --- LOCAL STORAGE DATA ENGINE ---
function saveFallbackData(collectionName: string, data: any[]) {
  const key = `wingi_fallback_${collectionName}`;
  
  if (collectionName === 'service_logs') {
    let keepMediaCount = data.length;
    let maxLogsCount = data.length;
    let success = false;
    
    while (!success && keepMediaCount >= 0) {
      // Sort and prune: newest logs first
      const sorted = [...data].sort((a, b) => {
        const dateA = a.updatedAt || a.signedAt || a.originalDate || '';
        const dateB = b.updatedAt || b.signedAt || b.originalDate || '';
        return dateB.localeCompare(dateA);
      });
      
      const processed = sorted.slice(0, maxLogsCount).map((log, index) => {
        if (index < keepMediaCount) {
          return log;
        }
        const prunedLog = { ...log };
        if (prunedLog.beforePicture) prunedLog.beforePicture = '';
        if (prunedLog.afterPicture) prunedLog.afterPicture = '';
        if (prunedLog.beforeMedia) prunedLog.beforeMedia = [];
        if (prunedLog.afterMedia) prunedLog.afterMedia = [];
        if (prunedLog.beforeMediaMeta) prunedLog.beforeMediaMeta = [];
        if (prunedLog.afterMediaMeta) prunedLog.afterMediaMeta = [];
        if (prunedLog.clientSignature) {
          prunedLog.clientSignature = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
        }
        return prunedLog;
      });
      
      try {
        localStorage.setItem(key, JSON.stringify(processed));
        success = true;
      } catch (err) {
        console.warn(`Failed to save service logs with keepMediaCount=${keepMediaCount}. Retrying with fewer images...`);
        if (keepMediaCount > 15) {
          keepMediaCount = 15;
        } else if (keepMediaCount > 10) {
          keepMediaCount = 10;
        } else if (keepMediaCount > 5) {
          keepMediaCount = 5;
        } else if (keepMediaCount > 2) {
          keepMediaCount = 2;
        } else if (keepMediaCount > 0) {
          keepMediaCount = 0;
        } else {
          // If even 0 kept media exceeds quota, start reducing total logs count
          if (maxLogsCount > 100) {
            maxLogsCount = 100;
          } else if (maxLogsCount > 50) {
            maxLogsCount = 50;
          } else if (maxLogsCount > 20) {
            maxLogsCount = 20;
          } else {
            // Cannot compress any further, break to avoid infinite loop
            break;
          }
        }
      }
    }
  } else {
    // For other collections (e.g. whatsapp_logs, billing_records, user_profiles)
    let currentData = data;
    let sliceSize = data.length;
    let success = false;
    let attemptedSanitize = false;

    const sanitizeItem = (item: any): any => {
      if (!item || typeof item !== 'object') return item;
      const cleaned: any = Array.isArray(item) ? [] : {};
      for (const k of Object.keys(item)) {
        const val = item[k];
        if (typeof val === 'string' && (val.startsWith('data:') || val.length > 1000)) {
          cleaned[k] = val.startsWith('data:') ? '' : val.substring(0, 500);
        } else if (typeof val === 'object' && val !== null) {
          cleaned[k] = sanitizeItem(val);
        } else {
          cleaned[k] = val;
        }
      }
      return cleaned;
    };

    while (!success && sliceSize >= 0) {
      try {
        const payload = currentData.slice(0, sliceSize);
        localStorage.setItem(key, JSON.stringify(payload));
        success = true;
      } catch (err: any) {
        if (!attemptedSanitize) {
          currentData = currentData.map(sanitizeItem);
          attemptedSanitize = true;
        } else {
          if (sliceSize > 50) sliceSize = 50;
          else if (sliceSize > 25) sliceSize = 25;
          else if (sliceSize > 10) sliceSize = 10;
          else if (sliceSize > 5) sliceSize = 5;
          else if (sliceSize > 1) sliceSize = 1;
          else if (sliceSize === 1) sliceSize = 0;
          else break;
        }
      }
    }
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

// --- TRANSPARENT WRAPPER API ---
export { collection, doc, query, where, orderBy, limit } from 'firebase/firestore';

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
      localStorage.setItem('wingi_quota_exceeded', 'true');
      dispatchSafeEvent('wingi_quota_exceeded_event');
    } else if (diag.category === 'network') {
      localStorage.setItem('wingi_offline_fallback', 'true');
      dispatchSafeEvent('wingi_offline_event');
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
      localStorage.setItem('wingi_quota_exceeded', 'true');
      dispatchSafeEvent('wingi_quota_exceeded_event');
    } else if (diag.category === 'network') {
      localStorage.setItem('wingi_offline_fallback', 'true');
      dispatchSafeEvent('wingi_offline_event');
    }
    return {
      exists: () => false,
      data: () => null,
      id: docRef.id
    };
  }
}

export async function addDoc(collectionRef: any, data: any) {
  const path = collectionRef.path || collectionRef._path?.segments?.[0] || String(collectionRef);
  if (isFallbackActive()) {
    const collectionName = path;
    const items = getLocalCollection(collectionName);
    const newId = `${collectionName.replace(/s$/, '') || 'doc'}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const newItem = { id: newId, ...data };
    items.push(newItem);
    saveLocalCollection(collectionName, items);
    return { id: newId, path: `${collectionName}/${newId}` };
  }

  try {
    return await originalAddDoc(collectionRef, data);
  } catch (err: any) {
    const diag = recordFirestoreSyncError(err, OperationType.CREATE, path);
    if (diag.category === 'quota') {
      localStorage.setItem('wingi_quota_exceeded', 'true');
      dispatchSafeEvent('wingi_quota_exceeded_event');
    } else if (diag.category === 'network') {
      localStorage.setItem('wingi_offline_fallback', 'true');
      dispatchSafeEvent('wingi_offline_event');
    }
    const collectionName = path;
    const items = getLocalCollection(collectionName);
    const newId = `${collectionName.replace(/s$/, '') || 'doc'}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const newItem = { id: newId, ...data };
    items.push(newItem);
    saveLocalCollection(collectionName, items);
    return { id: newId, path: `${collectionName}/${newId}` };
  }
}

export async function updateDoc(docRef: any, data: any) {
  const docId = docRef.id || docRef._key?.path?.segments?.slice(-1)[0] || '';
  const path = docRef.parent?.path || docRef._key?.path?.segments?.slice(0, -1).join('/') || '';
  
  if (isFallbackActive()) {
    const collectionName = path;
    const items = getLocalCollection(collectionName);
    const updatedItems = items.map(item => {
      if (item.id === docId) {
        return { ...item, ...data };
      }
      return item;
    });
    saveLocalCollection(collectionName, updatedItems);
    return;
  }

  try {
    return await originalUpdateDoc(docRef, data);
  } catch (err: any) {
    const diag = recordFirestoreSyncError(err, OperationType.UPDATE, `${path}/${docId}`);
    if (diag.category === 'quota') {
      localStorage.setItem('wingi_quota_exceeded', 'true');
      dispatchSafeEvent('wingi_quota_exceeded_event');
    } else if (diag.category === 'network') {
      localStorage.setItem('wingi_offline_fallback', 'true');
      dispatchSafeEvent('wingi_offline_event');
    }
    const collectionName = path;
    const items = getLocalCollection(collectionName);
    const updatedItems = items.map(item => {
      if (item.id === docId) {
        return { ...item, ...data };
      }
      return item;
    });
    saveLocalCollection(collectionName, updatedItems);
    return;
  }
}

export async function deleteDoc(docRef: any) {
  const docId = docRef.id || docRef._key?.path?.segments?.slice(-1)[0] || '';
  const path = docRef.parent?.path || docRef._key?.path?.segments?.slice(0, -1).join('/') || '';

  if (isFallbackActive()) {
    const collectionName = path;
    const items = getLocalCollection(collectionName);
    const updatedItems = items.filter(item => item.id !== docId);
    saveLocalCollection(collectionName, updatedItems);
    return;
  }

  try {
    return await originalDeleteDoc(docRef);
  } catch (err: any) {
    const diag = recordFirestoreSyncError(err, OperationType.DELETE, `${path}/${docId}`);
    if (diag.category === 'quota') {
      localStorage.setItem('wingi_quota_exceeded', 'true');
      dispatchSafeEvent('wingi_quota_exceeded_event');
    } else if (diag.category === 'network') {
      localStorage.setItem('wingi_offline_fallback', 'true');
      dispatchSafeEvent('wingi_offline_event');
    }
    const collectionName = path;
    const items = getLocalCollection(collectionName);
    const updatedItems = items.filter(item => item.id !== docId);
    saveLocalCollection(collectionName, updatedItems);
    return;
  }
}

export async function setDoc(docRef: any, data: any, options?: any) {
  const docId = docRef.id || docRef._key?.path?.segments?.slice(-1)[0] || '';
  const path = docRef.parent?.path || docRef._key?.path?.segments?.slice(0, -1).join('/') || '';

  if (isFallbackActive()) {
    const collectionName = path;
    const items = getLocalCollection(collectionName);
    let updatedItems;
    const exists = items.some(item => item.id === docId);
    if (exists) {
      updatedItems = items.map(item => {
        if (item.id === docId) {
          if (options?.merge) {
            return { ...item, ...data };
          }
          return { id: docId, ...data };
        }
        return item;
      });
    } else {
      updatedItems = [...items, { id: docId, ...data }];
    }
    saveLocalCollection(collectionName, updatedItems);
    return;
  }

  try {
    return await originalSetDoc(docRef, data, options);
  } catch (err: any) {
    const diag = recordFirestoreSyncError(err, OperationType.WRITE, `${path}/${docId}`);
    if (diag.category === 'quota') {
      localStorage.setItem('wingi_quota_exceeded', 'true');
      dispatchSafeEvent('wingi_quota_exceeded_event');
    } else if (diag.category === 'network') {
      localStorage.setItem('wingi_offline_fallback', 'true');
      dispatchSafeEvent('wingi_offline_event');
    }
    const collectionName = path;
    const items = getLocalCollection(collectionName);
    let updatedItems;
    const exists = items.some(item => item.id === docId);
    if (exists) {
      updatedItems = items.map(item => {
        if (item.id === docId) {
          if (options?.merge) {
            return { ...item, ...data };
          }
          return { id: docId, ...data };
        }
        return item;
      });
    } else {
      updatedItems = [...items, { id: docId, ...data }];
    }
    saveLocalCollection(collectionName, updatedItems);
    return;
  }
}

export async function getDocs(queryRef: any) {
  const path = queryRef.path || queryRef.parent?.path || queryRef._query?.path?.segments?.[0] || String(queryRef);

  if (isFallbackActive()) {
    const collectionName = path;
    let currentData = getLocalCollection(collectionName);

    // Parse and apply where filters if queryRef contains them
    const filters = queryRef._query?.filters || [];
    if (filters.length > 0) {
      const extractPrimitiveValue = (valObj: any) => {
        if (!valObj || typeof valObj !== 'object') return valObj;
        if ('stringValue' in valObj) return valObj.stringValue;
        if ('booleanValue' in valObj) return valObj.booleanValue;
        if ('integerValue' in valObj) return Number(valObj.integerValue);
        if ('doubleValue' in valObj) return Number(valObj.doubleValue);
        if ('nullValue' in valObj) return null;
        return valObj;
      };

      currentData = currentData.filter(item => {
        return filters.every((f: any) => {
          const fieldName = f.field?.segments?.[0];
          if (!fieldName) return true;
          
          const filterVal = extractPrimitiveValue(f.value);
          const itemVal = item[fieldName];
          const op = f.op;
          
          if (op === '==') return itemVal === filterVal;
          if (op === '!=') return itemVal !== filterVal;
          if (op === '>') return itemVal > filterVal;
          if (op === '>=') return itemVal >= filterVal;
          if (op === '<') return itemVal < filterVal;
          if (op === '<=') return itemVal <= filterVal;
          if (op === 'array-contains') return Array.isArray(itemVal) && itemVal.includes(filterVal);
          
          return true;
        });
      });
    }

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

  try {
    const snap = await originalGetDocs(queryRef);
    recordCollectionSyncSuccess(path, snap.size ?? snap.docs?.length ?? 0, Boolean(snap.metadata?.fromCache));
    return snap;
  } catch (err: any) {
    const diag = recordFirestoreSyncError(err, OperationType.LIST, path);
    if (diag.category === 'quota') {
      localStorage.setItem('wingi_quota_exceeded', 'true');
      dispatchSafeEvent('wingi_quota_exceeded_event');
    } else if (diag.category === 'network') {
      localStorage.setItem('wingi_offline_fallback', 'true');
      dispatchSafeEvent('wingi_offline_event');
    }
    const collectionName = path;
    let currentData = getLocalCollection(collectionName);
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
}

export function onSnapshot(ref: any, callback: any, errorCallback?: any) {
  const path = ref.path || ref.parent?.path || ref._query?.path?.segments?.join('/') || (ref._key?.path?.segments ? ref._key.path.segments.join('/') : String(ref));

  if (isFallbackActive()) {
    return registerLocalListener(path, callback);
  }

  let localUnsubscribe: (() => void) | null = null;

  const originalUnsubscribe = originalOnSnapshot(
    ref,
    (snapshot: any) => {
      if (localUnsubscribe) {
        localUnsubscribe();
        localUnsubscribe = null;
      }

      const fromCache = Boolean(snapshot?.metadata?.fromCache);

      // Check if snapshot is a QuerySnapshot or DocumentSnapshot
      if (snapshot && typeof snapshot.forEach === 'function') {
        const dataList: any[] = [];
        snapshot.forEach((docItem: any) => {
          dataList.push({ id: docItem.id, ...docItem.data() });
        });
        recordCollectionSyncSuccess(path, dataList.length, fromCache);
        if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
          (window as any).requestIdleCallback(() => saveFallbackData(path, dataList), { timeout: 2000 });
        } else {
          setTimeout(() => saveFallbackData(path, dataList), 50);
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
      const diag = recordFirestoreSyncError(error, OperationType.LIST, path);
      const isQuotaErr = diag.category === 'quota';
      const isOfflineErr = diag.category === 'network';

      if (isQuotaErr) {
        localStorage.setItem('wingi_quota_exceeded', 'true');
        dispatchSafeEvent('wingi_quota_exceeded_event');
      } else if (isOfflineErr) {
        localStorage.setItem('wingi_offline_fallback', 'true');
        dispatchSafeEvent('wingi_offline_event');
      }

      // Trigger local listener so UI stays populated seamlessly without erroring out
      if (!localUnsubscribe) {
        localUnsubscribe = registerLocalListener(path, callback);
      }

      // Only notify errorCallback if not a standard offline/unavailable connection transition
      if (errorCallback && !isOfflineErr) {
        try {
          errorCallback(error);
        } catch (_) {}
      }
    }
  );

  return () => {
    if (localUnsubscribe) localUnsubscribe();
    if (originalUnsubscribe) originalUnsubscribe();
  };
}
