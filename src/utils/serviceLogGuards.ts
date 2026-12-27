import { db, collection, getDocs, query, where } from '../firebase';
import { ServiceLog } from '../types';
import { getQueuedServiceLogs } from './OfflineSync';
import { isAppOnlineNow } from './networkConnectivity';
import {
  getEffectiveServiceLogDate,
  isSavedAndLoggedVisit,
  normalizeServiceDateISO,
} from './serviceLogUtils';

/** Strict upper budget for saving a service log to Firestore so UI never hangs past 10s. */
export const MAX_LOG_SAVE_TIMEOUT_MS = 10_000;
export const DUPLICATE_CHECK_TIMEOUT_MS = 2_500;
export const FIRESTORE_WRITE_TIMEOUT_MS = 6_500;

export function normalizeClientIdKey(raw?: string | null): string {
  const upper = (raw || '').trim().toUpperCase();
  if (!upper) return '';
  return upper.replace(/^CL[-_\s]*/i, '').replace(/[-_\s]/g, '');
}

export function isSameClientRecordId(idA?: string | null, idB?: string | null): boolean {
  const a = (idA || '').trim().toUpperCase();
  const b = (idB || '').trim().toUpperCase();
  if (!a || !b) return false;
  if (a === b) return true;
  const rawA = normalizeClientIdKey(a);
  const rawB = normalizeClientIdKey(b);
  return Boolean(rawA && rawB && rawA === rawB);
}

/**
 * Runs a promise with a strict timeout, always clearing the timer when settled.
 */
export async function withSaveTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage = 'Saving timed out (exceeded 10 seconds).'
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race<T>([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          const err: any = new Error(timeoutMessage);
          err.code = 'deadline-exceeded';
          reject(err);
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface DailyDuplicateCheckResult {
  isDuplicate: boolean;
  existingLog?: ServiceLog;
  source?: 'local' | 'offline_queue' | 'cloud';
  messageEn: string;
  messageAr: string;
}

function logMatchesDate(log: Partial<ServiceLog>, canonicalDate: string): boolean {
  if (!canonicalDate) return false;
  const eff = normalizeServiceDateISO(getEffectiveServiceLogDate(log)) || getEffectiveServiceLogDate(log);
  return eff === canonicalDate;
}

function buildDuplicateMessages(clientName: string, dateStr: string): {
  messageEn: string;
  messageAr: string;
} {
  return {
    messageEn: `Only 1 service log per day is allowed per client. ${clientName || 'This client'} already has a saved log on ${dateStr}.`,
    messageAr: `يُسمح بسجل زيارة واحد فقط يومياً لكل عميل. يوجد بالفعل سجل محفوظ للعميل (${clientName || 'هذا العميل'}) بتاريخ ${dateStr}.`,
  };
}

/**
 * Checks offline queue, optional in-memory logs, and live Firestore (bounded by a fast timeout)
 * to ensure at most ONE saved service log per client per calendar day.
 * Editing an existing log (`excludeLogId`) or completing an uncompleted scheduled slot is allowed.
 */
export async function checkClientDailyLogDuplicate(params: {
  clientId: string;
  clientName?: string;
  targetDate: string;
  excludeLogId?: string | null;
  inMemoryLogs?: ServiceLog[];
  preFetchedCloudDocs?: ServiceLog[];
  timeoutMs?: number;
}): Promise<DailyDuplicateCheckResult> {
  const {
    clientId,
    clientName = '',
    excludeLogId,
    inMemoryLogs,
    preFetchedCloudDocs,
    timeoutMs = DUPLICATE_CHECK_TIMEOUT_MS,
  } = params;
  const canonicalDate = normalizeServiceDateISO(params.targetDate) || params.targetDate.trim();
  const baseMsgs = buildDuplicateMessages(clientName, canonicalDate);

  if (!clientId || !canonicalDate) {
    return { isDuplicate: false, ...baseMsgs };
  }

  const isExcluded = (id?: string | null) =>
    Boolean(excludeLogId && id && id === excludeLogId);

  // 1. Offline queue check (0ms)
  const queued = getQueuedServiceLogs();
  for (const item of queued) {
    if (isExcluded(item.id) || isExcluded(item.docIdToSave)) continue;
    const payloadAsLog: ServiceLog = {
      id: item.id,
      ...(item.logPayload as any),
    };
    if (
      isSameClientRecordId(payloadAsLog.clientId, clientId) &&
      logMatchesDate(payloadAsLog, canonicalDate) &&
      isSavedAndLoggedVisit(payloadAsLog)
    ) {
      return {
        isDuplicate: true,
        existingLog: payloadAsLog,
        source: 'offline_queue',
        ...buildDuplicateMessages(payloadAsLog.clientName || clientName, canonicalDate),
      };
    }
  }

  // 2. Optional in-memory logs check (0ms)
  if (Array.isArray(inMemoryLogs)) {
    for (const log of inMemoryLogs) {
      if (!log || isExcluded(log.id)) continue;
      if (
        isSameClientRecordId(log.clientId, clientId) &&
        logMatchesDate(log, canonicalDate) &&
        isSavedAndLoggedVisit(log)
      ) {
        return {
          isDuplicate: true,
          existingLog: log,
          source: 'local',
          ...buildDuplicateMessages(log.clientName || clientName, canonicalDate),
        };
      }
    }
  }

  // 3. Re-use already fetched cloud docs if caller fetched them in this save flow (0 extra reads!)
  if (Array.isArray(preFetchedCloudDocs)) {
    for (const docItem of preFetchedCloudDocs) {
      if (!docItem || isExcluded(docItem.id)) continue;
      if (
        isSameClientRecordId(docItem.clientId, clientId) &&
        logMatchesDate(docItem, canonicalDate) &&
        isSavedAndLoggedVisit(docItem)
      ) {
        return {
          isDuplicate: true,
          existingLog: docItem,
          source: 'cloud',
          ...buildDuplicateMessages(docItem.clientName || clientName, canonicalDate),
        };
      }
    }
    return { isDuplicate: false, ...baseMsgs };
  }

  // 4. Fast live Firestore check (bounded so saving stays well under 10s)
  if (isAppOnlineNow()) {
    try {
      const q = query(collection(db, 'service_logs'), where('clientId', '==', clientId));
      const snap = await withSaveTimeout(
        getDocs(q),
        timeoutMs,
        'Duplicate check timed out.'
      );
      for (const d of snap.docs) {
        if (isExcluded(d.id)) continue;
        const candidate = { id: d.id, ...(d.data() as any) } as ServiceLog;
        if (
          isSameClientRecordId(candidate.clientId, clientId) &&
          logMatchesDate(candidate, canonicalDate) &&
          isSavedAndLoggedVisit(candidate)
        ) {
          return {
            isDuplicate: true,
            existingLog: candidate,
            source: 'cloud',
            ...buildDuplicateMessages(candidate.clientName || clientName, canonicalDate),
          };
        }
      }
    } catch {
      // If quick cloud check times out or fails transiently, rely on local/offline guard so save completes within 10s
    }
  }

  return { isDuplicate: false, ...baseMsgs };
}
