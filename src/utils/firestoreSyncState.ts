import { isAppOnlineNow } from './networkConnectivity';

export type SyncErrorCategory =
  | 'permission'
  | 'unauthenticated'
  | 'precondition'
  | 'quota'
  | 'network'
  | 'cache_only'
  | 'config'
  | 'unknown';

export interface SyncDiagnosticDetail {
  id: string;
  category: SyncErrorCategory;
  code: string;
  operation: string;
  path: string;
  message: string;
  isNetworkIssue: boolean;
  isArchiveRelated: boolean;
  timestamp: string;
}

export interface CollectionSyncRecord {
  path: string;
  status: 'pending' | 'synced' | 'cache_only' | 'error';
  fromCache: boolean;
  docCount: number;
  category?: SyncErrorCategory;
  code?: string;
  message?: string;
  updatedAt: string;
}

const ARCHIVE_AND_CORE_PATHS = new Set([
  'clients',
  'service_logs',
  'billing_records',
  'invoice_history',
  'off_days',
  'user_profiles',
  'test/connection',
]);

const collectionStates = new Map<string, CollectionSyncRecord>();
let lastDiagnosticError: SyncDiagnosticDetail | null = null;
const stateListeners = new Set<() => void>();

export function isArchiveOrCorePath(path: string): boolean {
  const root = (path || '').split('/')[0];
  return ARCHIVE_AND_CORE_PATHS.has(path) || ARCHIVE_AND_CORE_PATHS.has(root);
}

export function classifyFirestoreError(err: any): {
  category: SyncErrorCategory;
  code: string;
  message: string;
  isNetworkIssue: boolean;
} {
  const errName = String(err?.name || '').toLowerCase().trim();
  const code = String(err?.code || '').toLowerCase().trim();
  const rawMessage = String(err?.message || err || 'Unknown Firestore error');
  const msgLower = rawMessage.toLowerCase();

  // Check for browser LocalStorage / IndexedDB QuotaExceededError first so device cache limits
  // are never confused with Firestore cloud billing quota.
  const isBrowserStorageQuota =
    errName === 'quotaexceedederror' ||
    err?.code === 22 ||
    err?.code === 1014 ||
    msgLower.includes('localstorage') ||
    msgLower.includes('indexeddb') ||
    msgLower.includes('setitem') ||
    (msgLower.includes('quotaexceeded') && !code.includes('resource-exhausted')) ||
    (msgLower.includes('quota') &&
      !code &&
      !msgLower.includes('free daily') &&
      !msgLower.includes('firestore') &&
      !msgLower.includes('project'));

  if (isBrowserStorageQuota) {
    return {
      category: 'cache_only',
      code: 'browser-storage-quota',
      message: rawMessage,
      isNetworkIssue: false,
    };
  }

  if (
    msgLower.includes('api has not been used') ||
    msgLower.includes('firestore.googleapis.com')
  ) {
    return {
      category: 'config',
      code: code || 'api-disabled',
      message: rawMessage,
      isNetworkIssue: false,
    };
  }

  if (code === 'permission-denied' || msgLower.includes('missing or insufficient permissions') || msgLower.includes('permission denied')) {
    return {
      category: 'permission',
      code: code || 'permission-denied',
      message: rawMessage,
      isNetworkIssue: false,
    };
  }

  if (code === 'unauthenticated' || msgLower.includes('unauthenticated') || msgLower.includes('auth credential')) {
    return {
      category: 'unauthenticated',
      code: code || 'unauthenticated',
      message: rawMessage,
      isNetworkIssue: false,
    };
  }

  const isPerQueryMemoryLimit =
    msgLower.includes('128.00 mib') ||
    msgLower.includes('134,217,728') ||
    msgLower.includes('attempted to use') ||
    msgLower.includes('scanning over large documents') ||
    (msgLower.includes('in-memory') && msgLower.includes('limit'));

  if (isPerQueryMemoryLimit) {
    return {
      category: 'precondition',
      code: code || 'query-memory-limit',
      message: rawMessage,
      isNetworkIssue: false,
    };
  }

  if (
    code === 'resource-exhausted' ||
    msgLower.includes('resource_exhausted') ||
    msgLower.includes('free daily') ||
    ((msgLower.includes('quota exceeded') || msgLower.includes('limit exceeded')) && Boolean(code))
  ) {
    return {
      category: 'quota',
      code: code || 'resource-exhausted',
      message: rawMessage,
      isNetworkIssue: false,
    };
  }

  if (code === 'failed-precondition' || code === 'invalid-argument' || msgLower.includes('requires an index') || msgLower.includes('failed-precondition')) {
    return {
      category: 'precondition',
      code: code || 'failed-precondition',
      message: rawMessage,
      isNetworkIssue: false,
    };
  }

  if (
    (msgLower.includes('project') && (msgLower.includes('not found') || msgLower.includes('invalid'))) ||
    (msgLower.includes('database') && msgLower.includes('not found')) ||
    code === 'not-found'
  ) {
    return {
      category: 'config',
      code: code || 'not-found',
      message: rawMessage,
      isNetworkIssue: false,
    };
  }

  if (msgLower.includes('target id already exists')) {
    return {
      category: 'cache_only',
      code: code || 'target-id-exists',
      message: rawMessage,
      isNetworkIssue: false,
    };
  }

  const isOffline =
    !isAppOnlineNow() ||
    code === 'unavailable' ||
    msgLower.includes('could not reach cloud firestore backend') ||
    msgLower.includes('the client is offline') ||
    msgLower.includes('offline') ||
    msgLower.includes('network error') ||
    msgLower.includes('failed to get document from server');

  if (isOffline) {
    return {
      category: 'network',
      code: code || 'unavailable',
      message: rawMessage,
      isNetworkIssue: true,
    };
  }

  return {
    category: 'unknown',
    code: code || 'unknown',
    message: rawMessage,
    isNetworkIssue: false,
  };
}

export function recordCollectionSyncSuccess(path: string, docCount: number, fromCache: boolean) {
  const rootPath = (path || '').split('/')[0] || path;
  const record: CollectionSyncRecord = {
    path: rootPath,
    status: fromCache ? 'cache_only' : 'synced',
    fromCache,
    docCount,
    updatedAt: new Date().toISOString(),
  };
  collectionStates.set(rootPath, record);
  if (!fromCache && lastDiagnosticError && lastDiagnosticError.path.split('/')[0] === rootPath) {
    lastDiagnosticError = null;
  }
  notifySyncListeners();
}

export function recordFirestoreSyncError(
  err: any,
  operation: string,
  path: string
): SyncDiagnosticDetail {
  const classified = classifyFirestoreError(err);
  const rootPath = (path || '').split('/')[0] || path || 'firestore';
  const archiveRelated =
    rootPath === 'service_logs' ||
    rootPath === 'billing_records' ||
    rootPath === 'invoice_history' ||
    rootPath === 'clients';

  const detail: SyncDiagnosticDetail = {
    id: `sync_err_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    category: classified.category,
    code: classified.code,
    operation,
    path: path || rootPath,
    message: classified.message,
    isNetworkIssue: classified.isNetworkIssue,
    isArchiveRelated: archiveRelated,
    timestamp: new Date().toISOString(),
  };

  collectionStates.set(rootPath, {
    path: rootPath,
    status: 'error',
    fromCache: true,
    docCount: collectionStates.get(rootPath)?.docCount || 0,
    category: classified.category,
    code: classified.code,
    message: classified.message,
    updatedAt: detail.timestamp,
  });

  const isProbePath = (path || '').startsWith('test/');
  if (!isProbePath || classified.category === 'permission' || classified.category === 'config') {
    lastDiagnosticError = detail;
    notifySyncListeners();

    if (typeof window !== 'undefined') {
      try {
        window.dispatchEvent(new CustomEvent('wingi_firestore_sync_error', { detail }));
      } catch (_) {}
    }
  }

  return detail;
}

export function reportUnconfirmedServerCache(path: string, docCount: number) {
  const isOnline = isAppOnlineNow();
  const rootPath = (path || '').split('/')[0] || path;
  const archiveRelated =
    rootPath === 'service_logs' ||
    rootPath === 'billing_records' ||
    rootPath === 'invoice_history' ||
    rootPath === 'clients';

  const detail: SyncDiagnosticDetail = {
    id: `sync_cache_${Date.now()}`,
    category: isOnline ? 'cache_only' : 'network',
    code: isOnline ? 'from-cache-without-server-sync' : 'offline',
    operation: 'sync',
    path: rootPath,
    message: isOnline
      ? `Waiting for cloud confirmation for "${rootPath}". Saved device records remain available in the meantime.`
      : `Offline mode active. Showing saved records for "${rootPath}".`,
    isNetworkIssue: !isOnline,
    isArchiveRelated: archiveRelated,
    timestamp: new Date().toISOString(),
  };

  lastDiagnosticError = detail;
  notifySyncListeners();
}

export function clearLastDiagnosticError() {
  lastDiagnosticError = null;
  notifySyncListeners();
}

export function getFirestoreSyncSnapshot(): {
  collections: Record<string, CollectionSyncRecord>;
  lastError: SyncDiagnosticDetail | null;
} {
  const collections: Record<string, CollectionSyncRecord> = {};
  collectionStates.forEach((value, key) => {
    collections[key] = value;
  });
  return {
    collections,
    lastError: lastDiagnosticError,
  };
}

export function subscribeFirestoreSyncState(listener: () => void): () => void {
  stateListeners.add(listener);
  return () => {
    stateListeners.delete(listener);
  };
}

function notifySyncListeners() {
  stateListeners.forEach((listener) => {
    try {
      listener();
    } catch (_) {}
  });
}
