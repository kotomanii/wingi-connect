import { initializeApp } from 'firebase/app';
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

// Suppress transient connection retry warnings in console
try {
  setLogLevel('error');
} catch (_) {}

const app = initializeApp(firebaseConfig);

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
  }
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: null,
      email: null,
      emailVerified: null
    }
  };
  const stringifiedError = JSON.stringify(errInfo);
  console.error('Firestore Error Payload:', stringifiedError);
  
  // If it's an offline/unavailable network error or quota error, log and return gracefully
  if (isFirestoreOfflineOrUnavailableError(error) || isGenuineFirestoreQuotaError(error)) {
    console.warn('Firestore offline/quota transition handled gracefully without throwing.');
    return;
  }
  
  throw new Error(stringifiedError);
}

export function isGenuineFirestoreQuotaError(err: any): boolean {
  if (!err) return false;
  const errCode = err?.code || '';
  const errStr = String(err?.message || err).toLowerCase();

  if (errCode === 'resource-exhausted') {
    return true;
  }

  const isLocalStorageError = 
    errStr.includes('setitem') || 
    errStr.includes('storage') || 
    errStr.includes('localstorage') || 
    errStr.includes('quotaexceeded');

  if (isLocalStorageError) {
    return false;
  }

  return errStr.includes('quota') || errStr.includes('limit exceeded') || errStr.includes('resource_exhausted');
}

export function isFirestoreOfflineOrUnavailableError(err: any): boolean {
  if (!err) return false;
  const errCode = err?.code || '';
  const errStr = String(err?.message || err).toLowerCase();

  if (errCode === 'unavailable' || errCode === 'failed-precondition' || errCode === 'unauthenticated') {
    return true;
  }

  return errStr.includes('could not reach cloud firestore backend') ||
         errStr.includes('offline') ||
         errStr.includes('unavailable') ||
         errStr.includes('network') ||
         errStr.includes('connection failed') ||
         errStr.includes('connection') ||
         errStr.includes('failed to get document from server');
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

// --- FALLBACK SEED DATA CREATION ---
const getInitialClientsFallback = (): Client[] => [
  {
    id: 'client_1',
    name: 'Main Street Bakers',
    nameAr: 'مخبز شارع الرئيسي',
    phone: '0712345678',
    location: '123 Main St, London',
    frequency: '2',
    serviceType: 'GTC & MAINTENANCE',
    duration: '12',
    startDate: '2026-01-01',
    endDate: '2027-01-01',
    pricePerClean: 150,
    status: 'active',
    mostRecentVisit: '2026-06-30',
    notes: 'Bakehouse floor and drainage clearance. Requires early morning visits.',
    createdAt: new Date().toISOString(),
    passcode: '1234'
  },
  {
    id: 'client_2',
    name: 'Al-Madina Hypermarket',
    nameAr: 'أسواق المدينة هايبرماركت',
    phone: '0723456789',
    location: 'Airport Road, Riyadh',
    frequency: '4',
    serviceType: 'GTC & DRAINAIGE MAINTENANCE',
    duration: '6',
    startDate: '2026-03-15',
    endDate: '2026-09-15',
    pricePerClean: 450,
    status: 'active',
    mostRecentVisit: '2026-07-02',
    notes: 'Drainage grease trap filtration units. Needs double technician team.',
    createdAt: new Date().toISOString(),
    passcode: '5678'
  },
  {
    id: 'client_3',
    name: 'Coastal Seafood Diner',
    nameAr: 'مطعم المأكولات البحرية الساحلي',
    phone: '0734567890',
    location: 'Marina Wharf, Dubai',
    frequency: '1',
    serviceType: 'DRAINAIGE MAINTENANCE',
    duration: '24',
    startDate: '2025-05-01',
    endDate: '2027-05-01',
    pricePerClean: 220,
    status: 'active',
    mostRecentVisit: '2026-07-01',
    notes: 'Kitchen wet waste pipeline clearance. Clean after 11 PM closing.',
    createdAt: new Date().toISOString(),
    passcode: '9012'
  }
];

const getInitialOffDaysFallback = (): OffDay[] => [
  {
    id: 'off_1',
    date: '2026-07-10',
    reason: 'Eid Al-Adha General Holiday / Business Closure',
    createdAt: new Date().toISOString()
  },
  {
    id: 'off_2',
    date: '2026-12-25',
    reason: 'Christmas Day Annual National Holiday',
    createdAt: new Date().toISOString()
  }
];

const getInitialServiceLogsFallback = (): ServiceLog[] => [
  {
    id: 'log_hist_1',
    clientId: 'client_1',
    clientName: 'Main Street Bakers',
    originalDate: '2026-04-15',
    status: 'done',
    timeIn: '06:00',
    timeOut: '07:30',
    comments: 'Routine Q2 grease trap maintenance and pipe sterilization.',
    updatedAt: new Date().toISOString(),
    clientSigneeName: 'Mark Fletcher',
    clientSignature: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    signedAt: '2026-04-15T07:30:00.000Z',
    isSigned: true
  },
  {
    id: 'log_hist_2',
    clientId: 'client_1',
    clientName: 'Main Street Bakers',
    originalDate: '2026-05-15',
    status: 'done',
    timeIn: '06:15',
    timeOut: '07:45',
    comments: 'Monthly grease interceptor cleaning and effluent test passed.',
    updatedAt: new Date().toISOString(),
    clientSigneeName: 'Mark Fletcher',
    clientSignature: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    signedAt: '2026-05-15T07:45:00.000Z',
    isSigned: true
  },
  {
    id: 'log_1',
    clientId: 'client_1',
    clientName: 'Main Street Bakers',
    originalDate: '2026-06-30',
    status: 'done',
    timeIn: '06:00',
    timeOut: '07:45',
    comments: 'Grease trap vacuumed and chemical sterilization complete. No residue detected.',
    updatedAt: new Date().toISOString(),
    clientSigneeName: 'Mark Fletcher',
    clientSignature: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    signedAt: '2026-06-30T07:45:00.000Z',
    isSigned: true
  },
  {
    id: 'log_hist_3',
    clientId: 'client_1',
    clientName: 'Main Street Bakers',
    originalDate: '2026-07-28',
    status: 'done',
    timeIn: '06:30',
    timeOut: '08:00',
    comments: 'Summer sanitary flush and pipeline inspection. Fully compliant.',
    updatedAt: new Date().toISOString(),
    clientSigneeName: 'Mark Fletcher',
    clientSignature: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    signedAt: '2026-07-28T08:00:00.000Z',
    isSigned: true
  },
  {
    id: 'log_hist_4',
    clientId: 'client_2',
    clientName: 'Al-Madina Hypermarket',
    originalDate: '2026-05-10',
    status: 'done',
    timeIn: '22:00',
    timeOut: '23:30',
    comments: 'Hypermarket main drainage stack hydro-jetting.',
    updatedAt: new Date().toISOString(),
    clientSigneeName: 'Saeed Al-Zahrani',
    clientSignature: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    signedAt: '2026-05-10T23:30:00.000Z',
    isSigned: true
  },
  {
    id: 'log_2',
    clientId: 'client_2',
    clientName: 'Al-Madina Hypermarket',
    originalDate: '2026-07-02',
    status: 'done',
    timeIn: '22:15',
    timeOut: '23:55',
    comments: 'Quad drainage pipes flushed under high pressure. Verified clear flow.',
    updatedAt: new Date().toISOString(),
    clientSigneeName: 'Saeed Al-Zahrani',
    clientSignature: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    signedAt: '2026-07-02T23:55:00.000Z',
    isSigned: true
  },
  {
    id: 'log_hist_5',
    clientId: 'client_3',
    clientName: 'Coastal Seafood Diner',
    originalDate: '2026-06-15',
    status: 'done',
    timeIn: '23:00',
    timeOut: '00:30',
    comments: 'Marina wharf grease interceptor maintenance and waste extraction.',
    updatedAt: new Date().toISOString(),
    clientSigneeName: 'Captain Rashid',
    clientSignature: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    signedAt: '2026-06-16T00:30:00.000Z',
    isSigned: true
  },
  {
    id: 'log_hist_aug_1',
    clientId: 'client_1',
    clientName: 'Main Street Bakers',
    originalDate: '2026-08-05',
    status: 'done',
    timeIn: '06:00',
    timeOut: '07:30',
    comments: 'August 2026 scheduled maintenance and grease trap grease removal.',
    updatedAt: new Date().toISOString(),
    clientSigneeName: 'Mark Fletcher',
    clientSignature: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    signedAt: '2026-08-05T07:30:00.000Z',
    isSigned: true
  },
  {
    id: 'log_hist_aug_2',
    clientId: 'client_2',
    clientName: 'Al-Madina Hypermarket',
    originalDate: '2026-08-10',
    status: 'done',
    timeIn: '22:00',
    timeOut: '23:45',
    comments: 'August 2026 hydro-jetting and line disinfection test.',
    updatedAt: new Date().toISOString(),
    clientSigneeName: 'Saeed Al-Zahrani',
    clientSignature: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    signedAt: '2026-08-10T23:45:00.000Z',
    isSigned: true
  }
];

const getInitialBillingRecordsFallback = (): BillingRecord[] => [
  {
    id: 'bill_1',
    clientId: 'client_1',
    clientName: 'Main Street Bakers',
    amountDue: 300,
    amountPaid: 300,
    dueDate: '2026-07-05',
    paidDate: '2026-07-03',
    status: 'paid',
    paymentType: 'postpaid',
    billingPeriod: 'June 2026',
    notes: 'Bank transfer receipt received. Fully settled.',
    createdAt: new Date().toISOString()
  },
  {
    id: 'bill_2',
    clientId: 'client_2',
    clientName: 'Al-Madina Hypermarket',
    amountDue: 900,
    amountPaid: 0,
    dueDate: '2026-07-15',
    status: 'unpaid',
    paymentType: 'postpaid',
    billingPeriod: 'June 2026',
    notes: 'Invoice dispatched to accounting office.',
    createdAt: new Date().toISOString()
  }
];

const getInitialProfilesFallback = (): UserProfile[] => [
  {
    id: 'p1',
    name: 'Ahmed Hussein',
    role: 'owner',
    email: 'itzjustahmed@gmail.com',
    avatarColor: 'bg-indigo-600',
    passcode: '8888'
  },
  {
    id: 'p1_alt',
    name: 'Ahmed Hussein',
    role: 'owner',
    email: 'itsjustahmed@gmail.com',
    avatarColor: 'bg-indigo-600',
    passcode: '8888'
  },
  {
    id: 'p2',
    name: 'Yasir Al-Mutairi',
    role: 'manager',
    email: 'yasir.m@wingiconnect.com',
    avatarColor: 'bg-teal-600',
    passcode: '2222'
  },
  {
    id: 'p3',
    name: 'Nadim El-Khoury',
    role: 'accountant',
    email: 'nadim.e@wingiconnect.com',
    avatarColor: 'bg-amber-600',
    passcode: '3333'
  },
  {
    id: 'p4',
    name: 'Tariq Al-Harbi',
    role: 'technician',
    email: 'tariq.h@wingiconnect.com',
    avatarColor: 'bg-rose-600',
    passcode: '4444'
  }
];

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
    if (isGenuineFirestoreQuotaError(err)) {
      localStorage.setItem('wingi_quota_exceeded', 'true');
      dispatchSafeEvent('wingi_quota_exceeded_event');
    } else if (isFirestoreOfflineOrUnavailableError(err)) {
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
    if (isGenuineFirestoreQuotaError(err)) {
      localStorage.setItem('wingi_quota_exceeded', 'true');
      dispatchSafeEvent('wingi_quota_exceeded_event');
    } else if (isFirestoreOfflineOrUnavailableError(err)) {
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
    if (isGenuineFirestoreQuotaError(err)) {
      localStorage.setItem('wingi_quota_exceeded', 'true');
      dispatchSafeEvent('wingi_quota_exceeded_event');
    } else if (isFirestoreOfflineOrUnavailableError(err)) {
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
    if (isGenuineFirestoreQuotaError(err)) {
      localStorage.setItem('wingi_quota_exceeded', 'true');
      dispatchSafeEvent('wingi_quota_exceeded_event');
    } else if (isFirestoreOfflineOrUnavailableError(err)) {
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
    if (isGenuineFirestoreQuotaError(err)) {
      localStorage.setItem('wingi_quota_exceeded', 'true');
      dispatchSafeEvent('wingi_quota_exceeded_event');
    } else if (isFirestoreOfflineOrUnavailableError(err)) {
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
    if (isGenuineFirestoreQuotaError(err)) {
      localStorage.setItem('wingi_quota_exceeded', 'true');
      dispatchSafeEvent('wingi_quota_exceeded_event');
    } else if (isFirestoreOfflineOrUnavailableError(err)) {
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
    return await originalGetDocs(queryRef);
  } catch (err: any) {
    if (isGenuineFirestoreQuotaError(err)) {
      localStorage.setItem('wingi_quota_exceeded', 'true');
      dispatchSafeEvent('wingi_quota_exceeded_event');
    } else if (isFirestoreOfflineOrUnavailableError(err)) {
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
      
      // Check if snapshot is a QuerySnapshot or DocumentSnapshot
      if (snapshot && typeof snapshot.forEach === 'function') {
        const dataList: any[] = [];
        snapshot.forEach((docItem: any) => {
          dataList.push({ id: docItem.id, ...docItem.data() });
        });
        if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
          (window as any).requestIdleCallback(() => saveFallbackData(path, dataList), { timeout: 2000 });
        } else {
          setTimeout(() => saveFallbackData(path, dataList), 50);
        }
      } else if (snapshot && (typeof snapshot.exists === 'function' || typeof snapshot.data === 'function')) {
        // Document Snapshot
        const docData = typeof snapshot.data === 'function' ? snapshot.data() : null;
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
      const isQuotaErr = isGenuineFirestoreQuotaError(error);
      const isOfflineErr = isFirestoreOfflineOrUnavailableError(error);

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
