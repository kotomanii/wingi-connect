import { db, writeBatch, setDoc, updateDoc, deleteDoc } from '../firebase';
import { Client, OffDay, ServiceLog } from '../types';
import { normalizeServiceDateISO } from './serviceLogUtils';
import { classifyFirestoreError } from './firestoreSyncState';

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
 * Unified schedule generator shared across Monthly Schedule Grid, Printable Calendar Document,
 * and Daily GPS Trip View so all screens compute identical visit dates & off-day shifts.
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
          const rankSlotLog = (l: ServiceLog) => {
            const st = (l.status || '').toString().trim().toLowerCase();
            if (st === 'done') return 3;
            if (st === 'cancelled') return 2;
            return 1;
          };
          const existingLog =
            matchingSlotLogs.length > 0
              ? [...matchingSlotLogs].sort((a, b) => {
                  const rDiff = rankSlotLog(b) - rankSlotLog(a);
                  if (rDiff !== 0) return rDiff;
                  const tA = (a.updatedAt || a.signedAt || '').toString();
                  const tB = (b.updatedAt || b.signedAt || '').toString();
                  return tB.localeCompare(tA);
                })[0]
              : undefined;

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

            results.push({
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

      results.push({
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

    results.push({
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
      if (op.type === 'delete') {
        await deleteDoc(op.ref);
      } else if (op.type === 'update') {
        await updateDoc(op.ref, op.data || {});
      } else {
        await setDoc(op.ref, op.data || {}, op.merge ? { merge: true } : undefined);
      }
    }
    return;
  }

  for (let i = 0; i < operations.length; i += chunkSize) {
    const chunk = operations.slice(i, i + chunkSize);
    try {
      const batch = writeBatch(db);
      for (const op of chunk) {
        if (op.type === 'delete') {
          batch.delete(op.ref);
        } else if (op.type === 'update') {
          batch.update(op.ref, op.data || {});
        } else if (op.merge) {
          batch.set(op.ref, op.data || {}, { merge: true });
        } else {
          batch.set(op.ref, op.data || {});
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
        if (op.type === 'delete') {
          await deleteDoc(op.ref);
        } else if (op.type === 'update') {
          await updateDoc(op.ref, op.data || {});
        } else {
          await setDoc(op.ref, op.data || {}, op.merge ? { merge: true } : undefined);
        }
      }
    }
  }
}
