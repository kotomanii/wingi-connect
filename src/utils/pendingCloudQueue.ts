import { getFastOfflineQueue, saveFastOfflineQueue } from './portalFastStorage';

export type PendingMutationOp = 'set' | 'update' | 'delete';

export interface PendingCloudMutation {
  id: string;
  op: PendingMutationOp;
  /** Collection path (e.g. "clients", "billing_records", "clients/CL100/contract_chunks") */
  path: string;
  /** Document ID within the collection */
  docId: string;
  data?: Record<string, any>;
  merge?: boolean;
  queuedAt: string;
  attempts: number;
  lastError?: string;
}

export const STORAGE_KEY_PENDING_CLOUD_MUTATIONS = 'wingi_pending_cloud_mutations_v1';

/**
 * Ephemeral telemetry / heartbeat / audit paths where a transient failure should
 * never interrupt user workflows or pollute the business-data sync queue.
 */
const EPHEMERAL_TELEMETRY_ROOTS = new Set([
  'online_presence',
  'client_presence',
  'client_telemetry',
  'qr_scan_logs',
  'it_activity_logs',
  'portal_login_attempts',
  'passcode_actions_history',
  'push_subscriptions',
]);

export function isEphemeralTelemetryPath(path: string): boolean {
  const root = String(path || '').split('/').filter(Boolean)[0] || '';
  return EPHEMERAL_TELEMETRY_ROOTS.has(root);
}

let memQueue: PendingCloudMutation[] | null = null;
let hydratedFromIdb = false;

function dispatchQueueUpdated(): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('wingi_queue_updated'));
  } catch {
    // ignore event errors
  }
}

function readFromLocalStorage(): PendingCloudMutation[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_PENDING_CLOUD_MUTATIONS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistQueue(items: PendingCloudMutation[]): void {
  memQueue = items;
  void saveFastOfflineQueue<PendingCloudMutation>(STORAGE_KEY_PENDING_CLOUD_MUTATIONS, items);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      if (items.length === 0) {
        window.localStorage.removeItem(STORAGE_KEY_PENDING_CLOUD_MUTATIONS);
      } else {
        window.localStorage.setItem(STORAGE_KEY_PENDING_CLOUD_MUTATIONS, JSON.stringify(items));
      }
    } catch {
      // Large documents (photos/contracts) stay safely persisted in IndexedDB above.
    }
  }
  dispatchQueueUpdated();
}

export function getPendingCloudMutations(): PendingCloudMutation[] {
  if (memQueue !== null) return memQueue;
  memQueue = readFromLocalStorage();
  return memQueue;
}

export async function hydratePendingCloudMutations(): Promise<PendingCloudMutation[]> {
  if (hydratedFromIdb && memQueue !== null) return memQueue;
  const lsItems = readFromLocalStorage();
  const idbItems = await getFastOfflineQueue<PendingCloudMutation>(
    STORAGE_KEY_PENDING_CLOUD_MUTATIONS
  ).catch(() => [] as PendingCloudMutation[]);
  hydratedFromIdb = true;

  // Prefer whichever store has more entries (IDB preserves large payloads when localStorage is full)
  if (idbItems.length >= lsItems.length) {
    memQueue = idbItems;
  } else {
    memQueue = lsItems;
    void saveFastOfflineQueue<PendingCloudMutation>(STORAGE_KEY_PENDING_CLOUD_MUTATIONS, lsItems);
  }
  dispatchQueueUpdated();
  return memQueue;
}

export function getPendingCloudMutationsCount(): number {
  return getPendingCloudMutations().length;
}

export function enqueuePendingCloudMutation(input: {
  op: PendingMutationOp;
  path: string;
  docId: string;
  data?: Record<string, any>;
  merge?: boolean;
  lastError?: string;
}): PendingCloudMutation | null {
  const cleanPath = String(input.path || '').replace(/^\/+|\/+$/g, '');
  const cleanDocId = String(input.docId || '').trim();
  if (!cleanPath || !cleanDocId || isEphemeralTelemetryPath(cleanPath)) {
    return null;
  }

  const current = [...getPendingCloudMutations()];
  const mutation: PendingCloudMutation = {
    id: `mut_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    op: input.op,
    path: cleanPath,
    docId: cleanDocId,
    ...(input.data !== undefined ? { data: input.data } : {}),
    ...(input.merge !== undefined ? { merge: input.merge } : {}),
    queuedAt: new Date().toISOString(),
    attempts: 0,
    ...(input.lastError ? { lastError: input.lastError } : {}),
  };

  current.push(mutation);
  persistQueue(current);
  return mutation;
}

export function replacePendingCloudMutations(nextItems: PendingCloudMutation[]): void {
  persistQueue(nextItems);
}

export function removePendingCloudMutation(mutationId: string): void {
  const current = getPendingCloudMutations();
  const next = current.filter((item) => item.id !== mutationId);
  if (next.length !== current.length) {
    persistQueue(next);
  }
}

export function generateQueuedDocId(collectionPath: string): string {
  const prefix = String(collectionPath || 'doc')
    .split('/')
    .pop()
    ?.replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 12) || 'doc';
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

// Kick off IndexedDB hydration immediately on boot
if (typeof window !== 'undefined') {
  void hydratePendingCloudMutations();
}
