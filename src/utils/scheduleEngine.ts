import {
  db,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  writeBatch,
  setDoc,
  updateDoc,
  addDoc,
  deleteDoc,
  strictAddDocToCloud,
  strictUpdateDocToCloud,
  strictSetDocToCloud,
  isFallbackActive,
} from '../firebase';
import { Client, OffDay, ServiceLog } from '../types';
import { normalizeServiceDateISO } from './serviceLogUtils';
import { classifyFirestoreError } from './firestoreSyncState';
import { getQueuedServiceLogs, saveQueuedServiceLogs, QueuedServiceLog } from './OfflineSync';

export interface ScheduledVisitItem {
  id: string;
  originalDateStr: string;
  currentDateStr: string;
  date: Date;
  client: Client;
  isOffDay: boolean;
  offDayReason?: string;
  isOffDayShifted?: boolean;
  status: 'pending' | 'done' | 'cancelled' | 'rescheduled';
  log?: ServiceLog;
  isRecurringSlot: boolean;
}

export interface ComputeScheduleOptions {
  clients: Client[];
  serviceLogs: ServiceLog[];
  offDays: OffDay[];
  rangeStart: Date;
  rangeEnd: Date;
  includeCancelled?: boolean;
  includeInactiveManualLogs?: boolean;
  includeUnmatchedLogsOutsideRange?: boolean;
}

export function parseLocalDate(dateStr?: string | null): Date {
  if (!dateStr) return new Date();
  const clean = String(dateStr).split('T')[0].trim();
  const parts = clean.split('-');
  if (parts.length === 3) {
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    const d = parseInt(parts[2], 10);
    if (!isNaN(y) && !isNaN(m) && !isNaN(d)) {
      return new Date(y, m - 1, d);
    }
  }
  const parsed = new Date(dateStr);
  return isNaN(parsed.getTime()) ? new Date() : parsed;
}

export function formatLocalDateStr(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function getFrequencyIntervalDays(frequency?: string): number {
  const freqNum = parseInt(String(frequency || ''), 10);
  if (!isNaN(freqNum) && freqNum > 0) {
    return Math.max(1, Math.round(30 / freqNum));
  }
  return 7;
}

export function formatFrequencyLabel(frequency?: string, lang: 'en' | 'ar' = 'en'): string {
  const isAr = lang === 'ar';
  const raw = String(frequency || '').trim();
  const num = parseInt(raw, 10);
  if (!raw) return isAr ? 'شهرياً (١×/شهر)' : '1 Time / Month';

  if (num === 1) return isAr ? '١ مرة / شهر' : '1 Time / Month';
  if (num === 2) return isAr ? '٢ مرة / شهر (نصف شهري)' : '2 Times / Month';
  if (num === 3) return isAr ? '٣ مرات / شهر' : '3 Times / Month';
  if (num === 4) return isAr ? '٤ مرات / شهر (أسبوعياً)' : '4 Times / Month';
  if (num >= 5 && num <= 10) return isAr ? `${num} مرات / شهر` : `${num} Times / Month`;
  if (num === 14) return isAr ? 'كل ١٤ يوماً' : 'Every 14 Days';
  if (num === 30) return isAr ? 'كل ٣٠ يوماً (شهرياً)' : 'Every 30 Days';
  if (num === 60) return isAr ? 'كل ٦٠ يوماً' : 'Every 60 Days';
  if (num === 90) return isAr ? 'كل ٩٠ يوماً (ربع سنوي)' : 'Every 90 Days';
  if (!isNaN(num) && num > 0) return isAr ? `كل ${num} يوماً` : `Every ${num} Days`;
  return raw;
}

export function isSuppressedDeletedSlot(log?: ServiceLog | null): boolean {
  if (!log) return false;
  return log.status === 'cancelled';
}

export function shiftOutOfOffDays(
  candidateDate: Date,
  offDays: OffDay[]
): { adjustedDate: Date; adjustedDateStr: string; offDayReason?: string; didShift: boolean } {
  const offDayMap = new Map<string, OffDay>();
  offDays.forEach((od) => {
    if (od.date) offDayMap.set(od.date, od);
  });

  const startStr = formatLocalDateStr(candidateDate);
  const initialOffDay = offDayMap.get(startStr);
  if (!initialOffDay) {
    return {
      adjustedDate: new Date(candidateDate),
      adjustedDateStr: startStr,
      didShift: false,
    };
  }

  const shifted = new Date(candidateDate);
  for (let i = 0; i < 31; i++) {
    shifted.setDate(shifted.getDate() + 1);
    const shiftedStr = formatLocalDateStr(shifted);
    if (!offDayMap.has(shiftedStr)) {
      return {
        adjustedDate: shifted,
        adjustedDateStr: shiftedStr,
        offDayReason: initialOffDay.reason,
        didShift: true,
      };
    }
  }

  return {
    adjustedDate: new Date(candidateDate),
    adjustedDateStr: startStr,
    offDayReason: initialOffDay.reason,
    didShift: false,
  };
}

/**
 * Picks the highest-priority log among logs sharing a slot/date:
 * 1) Completed ('done') logs always win.
 * 2) Otherwise newest timestamp wins (so re-adding a deleted slot works immediately).
 * 3) On exact timestamp ties, 'cancelled' wins over uncompleted stubs.
 */
function pickWinningSlotLog(logs: ServiceLog[]): ServiceLog | undefined {
  if (logs.length === 0) return undefined;
  return [...logs].sort((a, b) => {
    const aDone = (a.status || '').toString().trim().toLowerCase() === 'done' ? 1 : 0;
    const bDone = (b.status || '').toString().trim().toLowerCase() === 'done' ? 1 : 0;
    if (aDone !== bDone) return bDone - aDone;

    const tA = (a.updatedAt || a.signedAt || '').toString();
    const tB = (b.updatedAt || b.signedAt || '').toString();
    const tCmp = tB.localeCompare(tA);
    if (tCmp !== 0) return tCmp;

    const aCanc = (a.status || '').toString().trim().toLowerCase() === 'cancelled' ? 1 : 0;
    const bCanc = (b.status || '').toString().trim().toLowerCase() === 'cancelled' ? 1 : 0;
    return bCanc - aCanc;
  })[0];
}

function getVisitPriorityScore(item: ScheduledVisitItem): number {
  if (item.status === 'done') return 4;
  if (item.status === 'rescheduled') return 3;
  if (item.status === 'pending') return 2;
  return 1;
}

/**
 * Unified schedule generator shared across Monthly Schedule Grid, Schedule Editor,
 * Printable Calendar Document, and Daily GPS Trip View so all views render identical 1:1 visits.
 */
export function computeScheduledVisits(options: ComputeScheduleOptions): ScheduledVisitItem[] {
  const {
    clients,
    serviceLogs,
    offDays,
    rangeStart,
    rangeEnd,
    includeCancelled = false,
    includeInactiveManualLogs = false,
    includeUnmatchedLogsOutsideRange = false,
  } = options;

  const startBoundary = new Date(rangeStart);
  startBoundary.setHours(0, 0, 0, 0);
  const endBoundary = new Date(rangeEnd);
  endBoundary.setHours(23, 59, 59, 999);

  const offDayMap = new Map<string, OffDay>();
  offDays.forEach((od) => {
    if (od.date) offDayMap.set(od.date, od);
  });

  const logsByClient = new Map<string, ServiceLog[]>();
  serviceLogs.forEach((log) => {
    const cid = log.clientId || '';
    if (!cid) return;
    const list = logsByClient.get(cid);
    if (list) list.push(log);
    else logsByClient.set(cid, [log]);
  });

  const results: ScheduledVisitItem[] = [];
  const resultIndexByClientDate = new Map<string, number>();

  const pushDeduplicatedVisit = (item: ScheduledVisitItem) => {
    const dedupeKey = `${item.client.id || item.client.name}__${item.currentDateStr}`;
    const existingIdx = resultIndexByClientDate.get(dedupeKey);
    if (existingIdx === undefined) {
      resultIndexByClientDate.set(dedupeKey, results.length);
      results.push(item);
      return;
    }

    const existing = results[existingIdx];
    const newScore = getVisitPriorityScore(item);
    const oldScore = getVisitPriorityScore(existing);
    if (newScore > oldScore) {
      results[existingIdx] = item;
      return;
    }
    if (newScore === oldScore) {
      const newTs = (item.log?.updatedAt || item.log?.signedAt || '').toString();
      const oldTs = (existing.log?.updatedAt || existing.log?.signedAt || '').toString();
      if (newTs > oldTs || (!existing.isRecurringSlot && item.isRecurringSlot && !newTs && !oldTs)) {
        results[existingIdx] = item;
      }
    }
  };

  clients.forEach((client) => {
    if (!client.id) return;
    const clientLogs = logsByClient.get(client.id) || [];
    const isActive = client.status === 'active';

    if (!isActive && !includeInactiveManualLogs) {
      return;
    }

    const consumedLogKeys = new Set<string>();
    const generatedIds = new Set<string>();

    if (isActive) {
      const effectiveStart = client.startDate || client.mostRecentVisit;
      if (effectiveStart) {
        const cursorStart = client.mostRecentVisit
          ? parseLocalDate(client.mostRecentVisit)
          : parseLocalDate(effectiveStart);
        cursorStart.setHours(0, 0, 0, 0);

        const contractEnd = client.endDate ? parseLocalDate(client.endDate) : new Date(endBoundary);
        contractEnd.setHours(23, 59, 59, 999);

        const loopLimit = contractEnd < endBoundary ? contractEnd : endBoundary;
        const intervalDays = getFrequencyIntervalDays(client.frequency);

        const currentCleanDate = new Date(cursorStart);
        let iterations = 0;
        const maxIterations = 5000;

        while (currentCleanDate <= loopLimit && iterations < maxIterations) {
          const dateStr = formatLocalDateStr(currentCleanDate);
          const matchingSlotLogs = clientLogs.filter(
            (l) => normalizeServiceDateISO(l.originalDate) === dateStr || l.originalDate === dateStr
          );
          const existingLog = pickWinningSlotLog(matchingSlotLogs);

          if (matchingSlotLogs.length > 0) {
            matchingSlotLogs.forEach((slotLog) => {
              const logKey = slotLog.id || `${slotLog.clientId}__${slotLog.originalDate}`;
              consumedLogKeys.add(logKey);
            });
          }

          if (existingLog?.status === 'cancelled' && !includeCancelled) {
            currentCleanDate.setDate(currentCleanDate.getDate() + intervalDays);
            iterations++;
            continue;
          }

          const companyOffDay = offDayMap.get(dateStr);
          let finalDate = new Date(currentCleanDate);
          let finalDateStr = dateStr;
          let finalStatus: 'pending' | 'done' | 'cancelled' | 'rescheduled' = existingLog
            ? (existingLog.status as any)
            : 'pending';
          let isOffDayShifted = false;
          let offDayReason = companyOffDay?.reason;

          if (existingLog?.rescheduledDate && (existingLog.status === 'rescheduled' || existingLog.status === 'done')) {
            finalDateStr = normalizeServiceDateISO(existingLog.rescheduledDate) || existingLog.rescheduledDate;
            finalDate = parseLocalDate(finalDateStr);
          }

          const actualOffDay = offDayMap.get(finalDateStr);
          if (actualOffDay && (!existingLog || (existingLog.status as string) === 'pending')) {
            const shifted = shiftOutOfOffDays(finalDate, offDays);
            if (shifted.didShift) {
              finalDate = shifted.adjustedDate;
              finalDateStr = shifted.adjustedDateStr;
              offDayReason = shifted.offDayReason || actualOffDay.reason;
              isOffDayShifted = true;
              if (finalStatus === 'pending') {
                finalStatus = 'rescheduled';
              }
            }
          }

          const inDisplayRange =
            (finalDate >= startBoundary && finalDate <= endBoundary) ||
            (currentCleanDate >= startBoundary && currentCleanDate <= endBoundary);

          if (inDisplayRange || existingLog) {
            const isTargetOffDay = offDayMap.has(finalDateStr);
            const slotId = `${client.id}-${dateStr}`;
            generatedIds.add(slotId);

            pushDeduplicatedVisit({
              id: slotId,
              originalDateStr: dateStr,
              currentDateStr: finalDateStr,
              date: finalDate,
              client,
              isOffDay: isTargetOffDay,
              offDayReason: offDayReason || offDayMap.get(finalDateStr)?.reason,
              isOffDayShifted,
              status: finalStatus,
              log: existingLog,
              isRecurringSlot: true,
            });
          }

          currentCleanDate.setDate(currentCleanDate.getDate() + intervalDays);
          iterations++;
        }
      }
    }

    // Add manual/extra/unmatched service_logs (including rescheduled visits or custom dispatches)
    clientLogs.forEach((log) => {
      if (!log.originalDate) return;
      const logKey = log.id || `${log.clientId}__${log.originalDate}`;
      if (consumedLogKeys.has(logKey)) return;
      if (log.status === 'cancelled' && !includeCancelled) return;

      const effectiveDateStr =
        log.rescheduledDate && (log.status === 'rescheduled' || log.status === 'done')
          ? normalizeServiceDateISO(log.rescheduledDate) || log.rescheduledDate
          : normalizeServiceDateISO(log.originalDate) || log.originalDate;

      const effectiveDate = parseLocalDate(effectiveDateStr);
      const inRange = effectiveDate >= startBoundary && effectiveDate <= endBoundary;

      if (!inRange && !includeUnmatchedLogsOutsideRange) return;

      const actualOffDay = offDayMap.get(effectiveDateStr);
      const baseId = `${client.id}-${log.originalDate}`;
      const uniqueId = generatedIds.has(baseId) && log.id ? `${baseId}-${log.id}` : baseId;
      generatedIds.add(uniqueId);

      pushDeduplicatedVisit({
        id: uniqueId,
        originalDateStr: normalizeServiceDateISO(log.originalDate) || log.originalDate,
        currentDateStr: effectiveDateStr,
        date: effectiveDate,
        client,
        isOffDay: Boolean(actualOffDay),
        offDayReason: actualOffDay?.reason,
        isOffDayShifted: false,
        status: log.status,
        log,
        isRecurringSlot: false,
      });
    });
  });

  // Also include ad-hoc / service-request logs whose clientId is not in the active clients directory (e.g. unlisted or inquiry clients)
  const knownClientIds = new Set<string>(clients.map((c) => c.id || '').filter(Boolean));
  serviceLogs.forEach((log) => {
    const cid = log.clientId || '';
    if (!cid || knownClientIds.has(cid)) return;
    if (!log.originalDate) return;
    if (log.status === 'cancelled' && !includeCancelled) return;

    const effectiveDateStr =
      log.rescheduledDate && (log.status === 'rescheduled' || log.status === 'done')
        ? normalizeServiceDateISO(log.rescheduledDate) || log.rescheduledDate
        : normalizeServiceDateISO(log.originalDate) || log.originalDate;

    const effectiveDate = parseLocalDate(effectiveDateStr);
    const inRange = effectiveDate >= startBoundary && effectiveDate <= endBoundary;
    if (!inRange && !includeUnmatchedLogsOutsideRange) return;

    const actualOffDay = offDayMap.get(effectiveDateStr);
    const syntheticClient: Client = {
      id: cid,
      name: log.clientName || 'Custom Service Client',
      phone: '',
      location: log.locationName || 'Al Ain, UAE',
      frequency: '1',
      serviceType: 'GTC',
      duration: '1',
      startDate: effectiveDateStr,
      endDate: effectiveDateStr,
      pricePerClean: 0,
      status: 'pending',
    };

    pushDeduplicatedVisit({
      id: `${cid}-${log.originalDate}-${log.id || 'unlisted'}`,
      originalDateStr: normalizeServiceDateISO(log.originalDate) || log.originalDate,
      currentDateStr: effectiveDateStr,
      date: effectiveDate,
      client: syntheticClient,
      isOffDay: Boolean(actualOffDay),
      offDayReason: actualOffDay?.reason,
      isOffDayShifted: false,
      status: log.status,
      log,
      isRecurringSlot: false,
    });
  });

  return results;
}

export interface BatchMutationOp {
  type: 'set' | 'update' | 'delete';
  ref: any;
  data?: any;
  merge?: boolean;
}

export function sanitizeFirestoreWritePayload<T>(payload: T): T {
  if (Array.isArray(payload)) {
    return payload
      .filter((v) => v !== undefined)
      .map((v) => sanitizeFirestoreWritePayload(v)) as unknown as T;
  }
  if (
    payload &&
    typeof payload === 'object' &&
    (Object.getPrototypeOf(payload) === Object.prototype || Object.getPrototypeOf(payload) === null)
  ) {
    const cleaned: Record<string, any> = {};
    for (const [k, v] of Object.entries(payload as Record<string, any>)) {
      if (v !== undefined) {
        cleaned[k] = sanitizeFirestoreWritePayload(v);
      }
    }
    return cleaned as T;
  }
  return payload;
}

/**
 * Commits a list of Firestore mutations in atomic writeBatch chunks (<= 400 ops each),
 * with transparent offline-fallback execution if Firestore network fallback is active.
 */
export async function batchCommitOperations(
  operations: BatchMutationOp[],
  chunkSize = 400
): Promise<void> {
  if (operations.length === 0) return;

  const isOfflineFallback =
    typeof window !== 'undefined' &&
    window.localStorage?.getItem('wingi_offline_fallback') === 'true';

  if (isOfflineFallback) {
    for (const op of operations) {
      const safeData = op.data ? sanitizeFirestoreWritePayload(op.data) : {};
      if (op.type === 'delete') {
        await deleteDoc(op.ref);
      } else if (op.type === 'update') {
        await updateDoc(op.ref, safeData);
      } else {
        await setDoc(op.ref, safeData, op.merge ? { merge: true } : undefined);
      }
    }
    return;
  }

  for (let i = 0; i < operations.length; i += chunkSize) {
    const chunk = operations.slice(i, i + chunkSize);
    try {
      const batch = writeBatch(db);
      for (const op of chunk) {
        const safeData = op.data ? sanitizeFirestoreWritePayload(op.data) : {};
        if (op.type === 'delete') {
          batch.delete(op.ref);
        } else if (op.type === 'update') {
          batch.update(op.ref, safeData);
        } else if (op.merge) {
          batch.set(op.ref, safeData, { merge: true });
        } else {
          batch.set(op.ref, safeData);
        }
      }
      await batch.commit();
    } catch (err) {
      const classified = classifyFirestoreError(err);
      if (classified.category !== 'network' && classified.category !== 'quota') {
        console.error('Batch commit rejected by Firestore:', err);
        throw err;
      }
      console.warn('Batch commit network/quota fallback to individual operations:', err);
      for (const op of chunk) {
        const safeData = op.data ? sanitizeFirestoreWritePayload(op.data) : {};
        if (op.type === 'delete') {
          await deleteDoc(op.ref);
        } else if (op.type === 'update') {
          await updateDoc(op.ref, safeData);
        } else {
          await setDoc(op.ref, safeData, op.merge ? { merge: true } : undefined);
        }
      }
    }
  }
}

const TRIP_LAYOUT_STORAGE_PREFIX = 'wingi_trip_layout_v1_';

function notifyScheduleQueueChanged(): void {
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new Event('wingi_queue_updated'));
    } catch {
      // ignore
    }
  }
}

function isRealFirestoreLogId(docId?: string | null): docId is string {
  return Boolean(docId && !docId.startsWith('offline_temp_log_') && !docId.startsWith('synth_log_'));
}

/**
 * Synchronizes `daily_trip_routes/{dateStr}` (cloud + local layout cache) whenever visits
 * are added, deleted, or shifted across Schedule Editor, Monthly Schedule, or GPS Route.
 */
export async function syncDailyTripRouteMembership(params: {
  clientId: string;
  addDates?: string[];
  removeDates?: string[];
  updatedBy?: string;
}): Promise<void> {
  const { clientId, addDates = [], removeDates = [], updatedBy } = params;
  if (!clientId) return;

  const uniqueRemove = Array.from(
    new Set(removeDates.map((d) => normalizeServiceDateISO(d) || d).filter(Boolean))
  );
  const uniqueAdd = Array.from(
    new Set(addDates.map((d) => normalizeServiceDateISO(d) || d).filter(Boolean))
  );

  const allDates = Array.from(new Set([...uniqueRemove, ...uniqueAdd]));
  const removeSet = new Set(uniqueRemove);
  const addSet = new Set(uniqueAdd);

  for (const dateStr of allDates) {
    const shouldRemove = removeSet.has(dateStr) && !addSet.has(dateStr);
    const shouldAdd = addSet.has(dateStr);

    // 1. Update local layout cache cleanly
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        const key = `${TRIP_LAYOUT_STORAGE_PREFIX}${dateStr}`;
        const raw = window.localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          const nextOrder: string[] = Array.isArray(parsed.orderIds) ? [...parsed.orderIds] : [];
          let nextAdded: string[] = Array.isArray(parsed.addedIds) ? [...parsed.addedIds] : [];
          let nextRemoved: string[] = Array.isArray(parsed.removedIds) ? [...parsed.removedIds] : [];

          if (shouldRemove) {
            nextAdded = nextAdded.filter((id) => id !== clientId);
            nextRemoved = nextRemoved.filter((id) => id !== clientId);
            const filteredOrder = nextOrder.filter((id) => id !== clientId);
            window.localStorage.setItem(
              key,
              JSON.stringify({ orderIds: filteredOrder, addedIds: nextAdded, removedIds: nextRemoved })
            );
          } else if (shouldAdd) {
            nextRemoved = nextRemoved.filter((id) => id !== clientId);
            nextAdded = nextAdded.filter((id) => id !== clientId);
            window.localStorage.setItem(
              key,
              JSON.stringify({ orderIds: nextOrder, addedIds: nextAdded, removedIds: nextRemoved })
            );
          }
        }
      } catch {
        // ignore storage errors
      }
    }

    // 2. Clean up cloud daily_trip_routes doc if it exists
    try {
      const routeRef = doc(db, 'daily_trip_routes', dateStr);
      const snap = await getDoc(routeRef);
      if (snap && snap.exists && snap.exists()) {
        const existing = snap.data() || {};
        const orderIds: string[] = Array.isArray(existing.orderIds) ? [...existing.orderIds] : [];
        let addedIds: string[] = Array.isArray(existing.addedIds) ? [...existing.addedIds] : [];
        let removedIds: string[] = Array.isArray(existing.removedIds) ? [...existing.removedIds] : [];

        if (shouldRemove) {
          addedIds = addedIds.filter((id) => id !== clientId);
          removedIds = removedIds.filter((id) => id !== clientId);
          const filteredOrder = orderIds.filter((id) => id !== clientId);
          const nextDoc = sanitizeFirestoreWritePayload({
            ...existing,
            date: dateStr,
            orderIds: filteredOrder,
            addedIds,
            removedIds,
            updatedAt: new Date().toISOString(),
            ...(updatedBy ? { updatedBy } : {}),
          });
          await strictSetDocToCloud(routeRef, nextDoc);
        } else if (shouldAdd) {
          const hadStaleFlags = removedIds.includes(clientId) || addedIds.includes(clientId);
          if (hadStaleFlags) {
            removedIds = removedIds.filter((id) => id !== clientId);
            addedIds = addedIds.filter((id) => id !== clientId);
            const nextDoc = sanitizeFirestoreWritePayload({
              ...existing,
              date: dateStr,
              orderIds,
              addedIds,
              removedIds,
              updatedAt: new Date().toISOString(),
              ...(updatedBy ? { updatedBy } : {}),
            });
            await strictSetDocToCloud(routeRef, nextDoc);
          }
        }
      }
    } catch (err) {
      // Non-fatal fallback; local cache already updated
      console.warn(`Route membership cleanup notice for ${dateStr}:`, err);
    }
  }
}

async function persistOfflineQueuedScheduleLog(
  docIdToSave: string | null,
  logPayload: Omit<ServiceLog, 'id'>
): Promise<string> {
  const queue = getQueuedServiceLogs();
  const normalizedOrig = normalizeServiceDateISO(logPayload.originalDate) || logPayload.originalDate;
  const existingIdx = queue.findIndex(
    (q) =>
      (docIdToSave && (q.id === docIdToSave || q.docIdToSave === docIdToSave)) ||
      (q.logPayload.clientId === logPayload.clientId &&
        (normalizeServiceDateISO(q.logPayload.originalDate) || q.logPayload.originalDate) === normalizedOrig)
  );
  const localId = existingIdx >= 0 && queue[existingIdx].id
    ? queue[existingIdx].id!
    : `offline_temp_log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  const entry: QueuedServiceLog = {
    id: localId,
    docIdToSave: isRealFirestoreLogId(docIdToSave) ? docIdToSave : null,
    logPayload: {
      clientId: logPayload.clientId,
      clientName: logPayload.clientName,
      originalDate: normalizedOrig,
      status: logPayload.status,
      comments: logPayload.comments || '',
      updatedAt: logPayload.updatedAt || new Date().toISOString(),
      timeIn: logPayload.timeIn,
      timeOut: logPayload.timeOut,
      rescheduledDate: logPayload.rescheduledDate,
    },
  };

  if (existingIdx >= 0) {
    queue[existingIdx] = entry;
  } else {
    queue.push(entry);
  }
  saveQueuedServiceLogs(queue);
  notifyScheduleQueueChanged();
  return localId;
}

/**
 * Finds an existing log whose effective scheduled/completed date (or cancelled recurring stub)
 * belongs to `(clientId, targetDateStr)`. Never hijacks a visit that was moved to a different date.
 */
export async function findMatchingLogsForClientDate(
  clientId: string,
  targetDateStr: string,
  knownLogs: ServiceLog[] = []
): Promise<ServiceLog[]> {
  const normTarget = normalizeServiceDateISO(targetDateStr) || targetDateStr;
  const matches = new Map<string, ServiceLog>();

  const collect = (log: ServiceLog) => {
    if (!log || log.clientId !== clientId) return;
    const normOrig = normalizeServiceDateISO(log.originalDate) || log.originalDate;
    const normResched = log.rescheduledDate ? (normalizeServiceDateISO(log.rescheduledDate) || log.rescheduledDate) : '';
    const statusLower = (log.status || '').toString().trim().toLowerCase();
    const effectiveDate =
      (statusLower === 'rescheduled' || statusLower === 'done') && normResched
        ? normResched
        : normOrig;

    const isHit =
      effectiveDate === normTarget ||
      (statusLower === 'cancelled' && normOrig === normTarget);
    if (!isHit) return;
    const key = log.id || `${log.clientId}__${normOrig}__${normResched}`;
    if (!matches.has(key)) matches.set(key, log);
  };

  knownLogs.forEach(collect);

  // Query cloud by clientId so we catch docs even if local cache missed one
  try {
    const q = query(collection(db, 'service_logs'), where('clientId', '==', clientId));
    const snap = await getDocs(q);
    snap.docs.forEach((d: any) => {
      collect({ id: d.id, ...(d.data() as any) } as ServiceLog);
    });
  } catch {
    // Offline fallback uses knownLogs
  }

  return Array.from(matches.values());
}

/**
 * Adds or updates a single scheduled visit on `(client, targetDateStr)` without creating duplicate
 * simultaneous entries. Reuses existing uncompleted or cancelled slot records when present.
 */
export async function upsertScheduledVisitInCloud(params: {
  client: Client;
  targetDateStr: string;
  timeIn?: string;
  timeOut?: string;
  comments?: string;
  knownLogs?: ServiceLog[];
  updatedBy?: string;
  skipAlreadyDone?: boolean;
}): Promise<{
  outcome: 'created' | 'updated' | 'already_done' | 'queued';
  docId: string;
  dateStr: string;
  savedLog: ServiceLog;
}> {
  const {
    client,
    targetDateStr,
    timeIn = '09:00',
    timeOut = '11:00',
    comments = '[Custom Scheduled Visit]',
    knownLogs = [],
    updatedBy,
    skipAlreadyDone = true,
  } = params;

  const safeClientId = (client.id || '').trim();
  const normDate = normalizeServiceDateISO(targetDateStr) || targetDateStr;
  const matching = await findMatchingLogsForClientDate(safeClientId, normDate, knownLogs);

  const doneLog = matching.find((l) => (l.status || '').toLowerCase() === 'done');
  if (doneLog && skipAlreadyDone) {
    if (safeClientId) {
      await syncDailyTripRouteMembership({ clientId: safeClientId, addDates: [normDate], updatedBy });
    }
    return { outcome: 'already_done', docId: doneLog.id || '', dateStr: normDate, savedLog: doneLog };
  }

  // Prefer updating an existing real doc for this date (rescheduled or previously cancelled slot)
  const sortedCandidates = [...matching].sort((a, b) => {
    const aReal = isRealFirestoreLogId(a.id) ? 1 : 0;
    const bReal = isRealFirestoreLogId(b.id) ? 1 : 0;
    if (aReal !== bReal) return bReal - aReal;
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });
  const candidate = sortedCandidates[0];
  const candidateOrig = candidate
    ? normalizeServiceDateISO(candidate.originalDate) || candidate.originalDate
    : normDate;

  const safeLocation = (candidate?.locationName || client.location || '').trim().slice(0, 600);
  const logPayload: Omit<ServiceLog, 'id'> = sanitizeFirestoreWritePayload({
    clientId: (client.id || '').trim().slice(0, 150) || 'UNKNOWN',
    clientName: (client.name || '').trim().slice(0, 300) || 'Client',
    ...(safeLocation ? { locationName: safeLocation } : {}),
    originalDate: (candidateOrig || normDate).trim().slice(0, 40),
    status: 'rescheduled',
    rescheduledDate: normDate.trim().slice(0, 40),
    timeIn: (timeIn || candidate?.timeIn || '09:00').slice(0, 40),
    timeOut: (timeOut || candidate?.timeOut || '11:00').slice(0, 40),
    comments: (comments || candidate?.comments || '[Custom Scheduled Visit]').slice(0, 10000),
    ...(candidate?.serviceRequestId ? { serviceRequestId: String(candidate.serviceRequestId).slice(0, 150) } : {}),
    ...(candidate?.assignedVehicleId ? { assignedVehicleId: String(candidate.assignedVehicleId).slice(0, 150) } : {}),
    ...(candidate?.assignedVehiclePlate ? { assignedVehiclePlate: String(candidate.assignedVehiclePlate).slice(0, 80) } : {}),
    ...(candidate?.assignedDriverName ? { assignedDriverName: String(candidate.assignedDriverName).slice(0, 200) } : {}),
    updatedAt: new Date().toISOString().slice(0, 64),
  });

  const serviceLogsRef = collection(db, 'service_logs');
  let savedId = '';
  let outcome: 'created' | 'updated' | 'queued' = 'created';

  if (isFallbackActive()) {
    if (candidate && isRealFirestoreLogId(candidate.id)) {
      await setDoc(doc(db, 'service_logs', candidate.id), logPayload as any);
      savedId = candidate.id;
      outcome = 'updated';
    } else {
      const added = await addDoc(serviceLogsRef, logPayload);
      savedId = added.id;
      outcome = 'created';
    }
    await persistOfflineQueuedScheduleLog(candidate?.id || null, logPayload);
  } else {
    try {
      if (candidate && isRealFirestoreLogId(candidate.id)) {
        await strictSetDocToCloud(doc(db, 'service_logs', candidate.id), logPayload);
        savedId = candidate.id;
        outcome = 'updated';
      } else {
        const added = await strictAddDocToCloud(serviceLogsRef, logPayload);
        savedId = added.id;
        outcome = 'created';
      }
    } catch (err: any) {
      const classified = classifyFirestoreError(err);
      if (classified.category === 'network' || classified.category === 'quota') {
        savedId = await persistOfflineQueuedScheduleLog(candidate?.id || null, logPayload);
        outcome = 'queued';
      } else {
        throw err;
      }
    }
  }

  if (safeClientId) {
    await syncDailyTripRouteMembership({ clientId: safeClientId, addDates: [normDate], updatedBy });
  }
  return {
    outcome,
    docId: savedId,
    dateStr: normDate,
    savedLog: { id: savedId || `temp_${Date.now()}`, ...logPayload },
  };
}

/**
 * Shifts/reschedules a visit to `newDateStr` cleanly across Monthly Schedule, Schedule Editor, and GPS Route.
 */
export async function shiftScheduledVisitInCloud(params: {
  client: Client;
  originalDateStr: string;
  oldCurrentDateStr: string;
  newDateStr: string;
  existingLog?: ServiceLog;
  timeIn?: string;
  timeOut?: string;
  comments?: string;
  knownLogs?: ServiceLog[];
  updatedBy?: string;
}): Promise<{ outcome: 'updated' | 'created' | 'queued'; docId: string; newDateStr: string }> {
  const {
    client,
    originalDateStr,
    oldCurrentDateStr,
    newDateStr,
    existingLog,
    timeIn = '09:00',
    timeOut = '11:00',
    comments = '',
    knownLogs = [],
    updatedBy,
  } = params;

  const normOrig = normalizeServiceDateISO(originalDateStr) || originalDateStr;
  const normOldCurrent = normalizeServiceDateISO(oldCurrentDateStr) || oldCurrentDateStr;
  const normNewDate = normalizeServiceDateISO(newDateStr) || newDateStr;

  const safeClientId = (client.id || '').trim();
  let docIdToSave: string | null = isRealFirestoreLogId(existingLog?.id) ? existingLog!.id! : null;
  if (!docIdToSave && safeClientId) {
    const q = query(
      collection(db, 'service_logs'),
      where('clientId', '==', safeClientId),
      where('originalDate', '==', normOrig)
    );
    try {
      const snap = await getDocs(q);
      if (!snap.empty) {
        docIdToSave = snap.docs[0].id;
      }
    } catch {
      // ignore if offline
    }
  }

  // Also clear any cancelled/duplicate uncompleted log sitting on the destination date so the shifted visit never gets hidden or duplicated
  const destMatches = await findMatchingLogsForClientDate(safeClientId, normNewDate, knownLogs);
  const conflictingDestCancelled = destMatches.filter(
    (m) =>
      isRealFirestoreLogId(m.id) &&
      m.id !== docIdToSave &&
      (m.status || '').toLowerCase() === 'cancelled'
  );
  for (const conflict of conflictingDestCancelled) {
    try {
      await deleteDoc(doc(db, 'service_logs', conflict.id!));
    } catch {
      // non-fatal
    }
  }

  const safeShiftLocation = (existingLog?.locationName || client.location || '').trim().slice(0, 600);
  const logPayload: Omit<ServiceLog, 'id'> = sanitizeFirestoreWritePayload({
    clientId: (client.id || '').trim().slice(0, 150) || 'UNKNOWN',
    clientName: (client.name || '').trim().slice(0, 300) || 'Client',
    ...(safeShiftLocation ? { locationName: safeShiftLocation } : {}),
    originalDate: normOrig.trim().slice(0, 40),
    status: 'rescheduled',
    rescheduledDate: normNewDate.trim().slice(0, 40),
    timeIn: (timeIn || '09:00').slice(0, 40),
    timeOut: (timeOut || '11:00').slice(0, 40),
    comments: comments.trim().slice(0, 10000),
    ...(existingLog?.serviceRequestId ? { serviceRequestId: String(existingLog.serviceRequestId).slice(0, 150) } : {}),
    ...(existingLog?.assignedVehicleId ? { assignedVehicleId: String(existingLog.assignedVehicleId).slice(0, 150) } : {}),
    ...(existingLog?.assignedVehiclePlate ? { assignedVehiclePlate: String(existingLog.assignedVehiclePlate).slice(0, 80) } : {}),
    ...(existingLog?.assignedDriverName ? { assignedDriverName: String(existingLog.assignedDriverName).slice(0, 200) } : {}),
    updatedAt: new Date().toISOString().slice(0, 64),
  });

  let savedId = docIdToSave || '';
  let outcome: 'updated' | 'created' | 'queued' = 'updated';
  const serviceLogsRef = collection(db, 'service_logs');

  try {
    if (docIdToSave) {
      await strictSetDocToCloud(doc(db, 'service_logs', docIdToSave), logPayload);
      outcome = 'updated';
    } else {
      const added = await strictAddDocToCloud(serviceLogsRef, logPayload);
      savedId = added.id;
      outcome = 'created';
    }
  } catch (err: any) {
    const classified = classifyFirestoreError(err);
    if (classified.category === 'network' || classified.category === 'quota') {
      savedId = await persistOfflineQueuedScheduleLog(docIdToSave, logPayload);
      outcome = 'queued';
    } else {
      throw err;
    }
  }

  if (safeClientId) {
    await syncDailyTripRouteMembership({
      clientId: safeClientId,
      removeDates: normOldCurrent !== normNewDate ? [normOldCurrent] : [],
      addDates: [normNewDate],
      updatedBy,
    });
  }

  return { outcome, docId: savedId, newDateStr: normNewDate };
}

/**
 * Deletes/cancels a scheduled visit uniformly in `service_logs` and cleans `daily_trip_routes`
 * so Monthly Schedule, Schedule Editor, and GPS Route stay 100% synchronized.
 */
export async function deleteScheduledVisitInCloud(params: {
  client: Client;
  originalDateStr: string;
  currentDateStr: string;
  isRecurringSlot: boolean;
  existingLog?: ServiceLog;
  reason?: string;
  updatedBy?: string;
}): Promise<void> {
  const {
    client,
    originalDateStr,
    currentDateStr,
    isRecurringSlot,
    existingLog,
    reason,
    updatedBy,
  } = params;

  const normOrig = normalizeServiceDateISO(originalDateStr) || originalDateStr;
  const normCurrent = normalizeServiceDateISO(currentDateStr) || currentDateStr;
  const serviceLogsRef = collection(db, 'service_logs');
  const nowIso = new Date().toISOString();

  let docIdToModify: string | null = existingLog?.id || null;
  const offlineIdsToRemove: string[] = [];

  if (docIdToModify && docIdToModify.startsWith('offline_temp_log_')) {
    offlineIdsToRemove.push(docIdToModify);
    docIdToModify = null;
  } else if (docIdToModify && docIdToModify.startsWith('synth_log_')) {
    docIdToModify = null;
  }

  if (!docIdToModify && client.id && normOrig) {
    try {
      const q = query(
        serviceLogsRef,
        where('clientId', '==', client.id),
        where('originalDate', '==', normOrig)
      );
      const snap = await getDocs(q);
      if (!snap.empty) {
        docIdToModify = snap.docs[0].id;
      }
    } catch {
      // ignore if offline
    }
  }

  const ops: BatchMutationOp[] = [];
  if (existingLog?.serviceRequestId) {
    ops.push({
      type: 'update',
      ref: doc(db, 'service_requests', existingLog.serviceRequestId),
      data: { status: 'cancelled', updatedAt: nowIso },
    });
  }

  if (!isRecurringSlot && docIdToModify) {
    ops.push({ type: 'delete', ref: doc(db, 'service_logs', docIdToModify) });
  } else {
    const cancelPayload = sanitizeFirestoreWritePayload({
      clientId: (client.id || '').trim().slice(0, 150) || 'UNKNOWN',
      clientName: (client.name || '').trim().slice(0, 300) || 'Client',
      originalDate: normOrig.trim().slice(0, 40),
      status: 'cancelled' as const,
      comments: (reason
        ? `[Schedule Slot Removed] ${reason}`
        : '[Schedule Slot Removed] Deleted from schedule'
      ).slice(0, 10000),
      ...(existingLog?.serviceRequestId ? { serviceRequestId: String(existingLog.serviceRequestId).slice(0, 150) } : {}),
      updatedAt: nowIso.slice(0, 64),
    });
    if (docIdToModify) {
      ops.push({ type: 'set', ref: doc(db, 'service_logs', docIdToModify), data: cancelPayload });
    } else {
      ops.push({ type: 'set', ref: doc(serviceLogsRef), data: cancelPayload });
    }
  }

  await batchCommitOperations(ops);

  // Clean matching offline queue items
  const currentQueue = getQueuedServiceLogs();
  const nextQueue = currentQueue.filter(
    (q) =>
      !offlineIdsToRemove.includes(q.id || '') &&
      !(
        q.logPayload.clientId === client.id &&
        (normalizeServiceDateISO(q.logPayload.originalDate) || q.logPayload.originalDate) === normOrig
      )
  );
  if (nextQueue.length !== currentQueue.length) {
    saveQueuedServiceLogs(nextQueue);
    notifyScheduleQueueChanged();
  }

  if (client.id) {
    await syncDailyTripRouteMembership({
      clientId: client.id,
      removeDates: [normCurrent, normOrig],
      updatedBy,
    });
  }
}
