import { Client, OffDay, ServiceLog } from '../types';
import { parseLocalDate } from './scheduleEngine';
import { getEffectiveServiceLogDate, isMarkedDoneServiceLog, normalizeServiceDateISO } from './serviceLogUtils';

/**
 * Counts valid uploaded image/media entries attached to a service log.
 */
export function getVisitImageCount(log: ServiceLog | null | undefined): number {
  if (!log) return 0;
  const unique = new Set<string>();

  const addIfValid = (val?: string | null) => {
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (trimmed.length > 0) unique.add(trimmed);
    }
  };

  if (Array.isArray(log.beforeMedia)) log.beforeMedia.forEach(addIfValid);
  if (Array.isArray(log.afterMedia)) log.afterMedia.forEach(addIfValid);
  if (Array.isArray(log.damagePhotos)) log.damagePhotos.forEach(addIfValid);
  addIfValid(log.beforePicture);
  addIfValid(log.afterPicture);

  return unique.size;
}

/**
 * True only when a service log is marked completed ('done') AND has at least one uploaded proof image.
 * Rescheduled, cancelled, pending, and photo-less logs are never counted as finished/logged visits.
 */
export function hasUploadedVisitImages(log: ServiceLog | null | undefined): boolean {
  return getVisitImageCount(log) > 0;
}

export function isVerifiedLoggedVisit(log: ServiceLog | null | undefined): boolean {
  return isMarkedDoneServiceLog(log) && hasUploadedVisitImages(log);
}

export interface MonthOption {
  key: string; // YYYY-MM
  year: number;
  monthIndex: number; // 0-11
  labelEn: string;
  labelAr: string;
  shortEn: string;
  shortAr: string;
  isCurrent: boolean;
}

export type ClientMonthVisitStatus =
  | 'complete'
  | 'over'
  | 'partial'
  | 'pending'
  | 'inactive';

export interface ClientMonthVisitRecord {
  clientId: string;
  monthKey: string;
  expected: number;
  logged: number;
  remaining: number;
  extra: number;
  completionPct: number;
  status: ClientMonthVisitStatus;
  upcomingRescheduledCount: number;
  cancelledCount: number;
  missingPhotosCount: number;
  missingPhotosLogs: ServiceLog[];
  doneLogs: ServiceLog[];
  expectedSource: 'schedule' | 'contract_frequency' | 'none';
}

export interface ClientVisitTrackerRow {
  client: Client;
  selected: ClientMonthVisitRecord;
  history: ClientMonthVisitRecord[]; // Ordered newest -> oldest (includes previous months)
  totalLoggedAllTracked: number;
  totalExpectedAllTracked: number;
  totalRemainingPrevMonths: number;
}

export interface MonthAggregateSummary {
  month: MonthOption;
  activeClientsCount: number;
  trackedClientsCount: number;
  totalExpected: number;
  totalLogged: number;
  totalRemaining: number;
  totalExtra: number;
  completionPct: number;
  completedClients: number;
  pendingClients: number;
  overServicedClients: number;
}

const MONTH_NAMES_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const MONTH_SHORT_EN = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const MONTH_NAMES_AR = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];

export function formatMonthKey(year: number, monthIndex: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
}

export function getCurrentMonthKey(): string {
  const now = new Date();
  return formatMonthKey(now.getFullYear(), now.getMonth());
}

export function parseMonthKey(monthKey: string): { year: number; monthIndex: number } {
  const match = String(monthKey || '').match(/^(\d{4})-(\d{2})$/);
  if (match) {
    const year = parseInt(match[1], 10);
    const monthIndex = parseInt(match[2], 10) - 1;
    if (monthIndex >= 0 && monthIndex <= 11) {
      return { year, monthIndex };
    }
  }
  const now = new Date();
  return { year: now.getFullYear(), monthIndex: now.getMonth() };
}

export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const { year, monthIndex } = parseMonthKey(monthKey);
  const d = new Date(year, monthIndex + deltaMonths, 1);
  return formatMonthKey(d.getFullYear(), d.getMonth());
}

export function buildMonthOption(monthKey: string, currentKey = getCurrentMonthKey()): MonthOption {
  const { year, monthIndex } = parseMonthKey(monthKey);
  return {
    key: monthKey,
    year,
    monthIndex,
    labelEn: `${MONTH_NAMES_EN[monthIndex]} ${year}`,
    labelAr: `${MONTH_NAMES_AR[monthIndex]} ${year}`,
    shortEn: `${MONTH_SHORT_EN[monthIndex]} ${String(year).slice(-2)}`,
    shortAr: `${MONTH_NAMES_AR[monthIndex]} ${String(year).slice(-2)}`,
    isCurrent: monthKey === currentKey,
  };
}

export function buildRecentMonthOptions(
  anchorMonthKey: string,
  count: number,
  currentKey = getCurrentMonthKey()
): MonthOption[] {
  const list: MonthOption[] = [];
  for (let i = 0; i < count; i++) {
    list.push(buildMonthOption(shiftMonthKey(anchorMonthKey, -i), currentKey));
  }
  return list;
}

/**
 * Returns the contracted expected visit count for a client in a specific calendar month,
 * respecting contract start/end dates and frequency configuration.
 */
export function getContractedMonthlyTarget(
  client: Client,
  year: number,
  monthIndex: number
): number {
  const monthStart = new Date(year, monthIndex, 1);
  monthStart.setHours(0, 0, 0, 0);
  const monthEnd = new Date(year, monthIndex + 1, 0);
  monthEnd.setHours(23, 59, 59, 999);

  if (client.startDate) {
    const startIso = normalizeServiceDateISO(client.startDate);
    if (startIso) {
      const startDate = parseLocalDate(startIso);
      startDate.setHours(0, 0, 0, 0);
      if (startDate > monthEnd) return 0;
    }
  }

  if (client.endDate) {
    const endIso = normalizeServiceDateISO(client.endDate);
    if (endIso) {
      const endDate = parseLocalDate(endIso);
      endDate.setHours(23, 59, 59, 999);
      if (endDate < monthStart) return 0;
    }
  }

  const freqNum = parseInt(String(client.frequency || '1').trim(), 10);
  if (Number.isNaN(freqNum) || freqNum <= 0) return 1;
  if (freqNum >= 1 && freqNum <= 10) return freqNum;
  if (freqNum === 14) return 2;
  if (freqNum === 30) return 1;

  if (freqNum === 60 || freqNum === 90) {
    const anchorIso = normalizeServiceDateISO(client.startDate || client.mostRecentVisit);
    if (!anchorIso) return 1;
    const anchor = parseLocalDate(anchorIso);
    const monthsDiff = (year - anchor.getFullYear()) * 12 + (monthIndex - anchor.getMonth());
    const cycleMonths = Math.round(freqNum / 30);
    if (cycleMonths <= 1) return 1;
    return ((monthsDiff % cycleMonths) + cycleMonths) % cycleMonths === 0 ? 1 : 0;
  }

  return Math.max(1, Math.round(30 / freqNum));
}

/**
 * Computes deduplicated VERIFIED completed ('done' + images uploaded) service logs per clientId per monthKey.
 * - Uses effective execution date (rescheduledDate || originalDate) and keeps at most one log per client per day.
 * - Rescheduled, cancelled, pending, and 'done' logs missing uploaded images are NEVER counted as logged visits.
 * - 'done' logs missing images, rescheduled logs, and cancelled logs are indexed separately for transparency.
 */
function indexDoneLogsByClientMonth(serviceLogs: ServiceLog[]): {
  doneByClientMonth: Map<string, Map<string, ServiceLog[]>>;
  missingPhotosByClientMonth: Map<string, Map<string, ServiceLog[]>>;
  rescheduledByClientMonth: Map<string, Map<string, number>>;
  cancelledByClientMonth: Map<string, Map<string, number>>;
} {
  const doneByClientDay = new Map<string, ServiceLog>();
  const missingPhotosByClientDay = new Map<string, ServiceLog>();
  const rescheduledByClientDay = new Set<string>();
  const rescheduledByClientMonth = new Map<string, Map<string, number>>();
  const cancelledByClientDay = new Set<string>();
  const cancelledByClientMonth = new Map<string, Map<string, number>>();

  const scoreLogRichness = (log: ServiceLog): number => {
    let score = getVisitImageCount(log) * 10;
    if (log.isSigned || log.clientSignature) score += 4;
    if (log.timeIn || log.timeOut) score += 1;
    return score;
  };

  for (const log of serviceLogs) {
    const cid = (log.clientId || '').trim();
    if (!cid) continue;
    const effectiveIso = normalizeServiceDateISO(getEffectiveServiceLogDate(log));
    if (!effectiveIso || effectiveIso.length < 7) continue;
    const monthKey = effectiveIso.slice(0, 7);
    const status = (log.status || '').toLowerCase().trim();
    const dayKey = `${cid}__${effectiveIso}`;

    if (isMarkedDoneServiceLog(log)) {
      if (hasUploadedVisitImages(log)) {
        const existing = doneByClientDay.get(dayKey);
        if (!existing) {
          doneByClientDay.set(dayKey, log);
        } else {
          const newScore = scoreLogRichness(log);
          const oldScore = scoreLogRichness(existing);
          if (
            newScore > oldScore ||
            (newScore === oldScore && (log.updatedAt || '').localeCompare(existing.updatedAt || '') > 0)
          ) {
            doneByClientDay.set(dayKey, log);
          }
        }
        // Clear any photo-less duplicate on the same day since a verified log exists
        missingPhotosByClientDay.delete(dayKey);
      } else if (!doneByClientDay.has(dayKey)) {
        const existing = missingPhotosByClientDay.get(dayKey);
        if (
          !existing ||
          (log.updatedAt || '').localeCompare(existing.updatedAt || '') > 0
        ) {
          missingPhotosByClientDay.set(dayKey, log);
        }
      }
    } else if (status === 'rescheduled') {
      if (!rescheduledByClientDay.has(dayKey)) {
        rescheduledByClientDay.add(dayKey);
        let monthMap = rescheduledByClientMonth.get(cid);
        if (!monthMap) {
          monthMap = new Map<string, number>();
          rescheduledByClientMonth.set(cid, monthMap);
        }
        monthMap.set(monthKey, (monthMap.get(monthKey) || 0) + 1);
      }
    } else if (status === 'cancelled') {
      if (!cancelledByClientDay.has(dayKey)) {
        cancelledByClientDay.add(dayKey);
        let monthMap = cancelledByClientMonth.get(cid);
        if (!monthMap) {
          monthMap = new Map<string, number>();
          cancelledByClientMonth.set(cid, monthMap);
        }
        monthMap.set(monthKey, (monthMap.get(monthKey) || 0) + 1);
      }
    }
  }

  const groupByClientMonth = (source: Map<string, ServiceLog>): Map<string, Map<string, ServiceLog[]>> => {
    const grouped = new Map<string, Map<string, ServiceLog[]>>();
    source.forEach((log) => {
      const cid = (log.clientId || '').trim();
      const effectiveIso = normalizeServiceDateISO(getEffectiveServiceLogDate(log));
      if (!cid || !effectiveIso) return;
      const monthKey = effectiveIso.slice(0, 7);

      let monthMap = grouped.get(cid);
      if (!monthMap) {
        monthMap = new Map<string, ServiceLog[]>();
        grouped.set(cid, monthMap);
      }
      const list = monthMap.get(monthKey);
      if (list) list.push(log);
      else monthMap.set(monthKey, [log]);
    });

    grouped.forEach((monthMap) => {
      monthMap.forEach((logs) => {
        logs.sort((a, b) => {
          const dateA = normalizeServiceDateISO(getEffectiveServiceLogDate(a));
          const dateB = normalizeServiceDateISO(getEffectiveServiceLogDate(b));
          return dateB.localeCompare(dateA);
        });
      });
    });

    return grouped;
  };

  return {
    doneByClientMonth: groupByClientMonth(doneByClientDay),
    missingPhotosByClientMonth: groupByClientMonth(missingPhotosByClientDay),
    rescheduledByClientMonth,
    cancelledByClientMonth,
  };
}

/**
 * Computes full per-client visit tracker rows for a selected month plus historical records
 * for the previous `historyMonthsCount` months (ordered newest -> oldest).
 */
export function computeClientVisitTrackerData(params: {
  clients: Client[];
  serviceLogs: ServiceLog[];
  offDays: OffDay[];
  selectedMonthKey: string;
  historyMonthsCount?: number;
}): {
  selectedMonth: MonthOption;
  historyMonths: MonthOption[];
  rows: ClientVisitTrackerRow[];
  monthSummaries: MonthAggregateSummary[];
  selectedSummary: MonthAggregateSummary;
} {
  const {
    clients,
    serviceLogs,
    selectedMonthKey,
    historyMonthsCount = 12,
  } = params;

  const currentKey = getCurrentMonthKey();
  const selectedMonth = buildMonthOption(selectedMonthKey, currentKey);
  const historyMonths = buildRecentMonthOptions(selectedMonthKey, historyMonthsCount, currentKey);

  // Deduplicate actual logs once for speed
  const {
    doneByClientMonth,
    missingPhotosByClientMonth,
    rescheduledByClientMonth,
    cancelledByClientMonth,
  } = indexDoneLogsByClientMonth(serviceLogs);

  const buildRecord = (client: Client, month: MonthOption): ClientMonthVisitRecord => {
    const cid = client.id || '';
    const doneLogs = doneByClientMonth.get(cid)?.get(month.key) || [];
    const missingPhotosLogs = missingPhotosByClientMonth.get(cid)?.get(month.key) || [];
    const logged = doneLogs.length;
    const upcomingRescheduledCount = rescheduledByClientMonth.get(cid)?.get(month.key) || 0;
    const cancelledCount = cancelledByClientMonth.get(cid)?.get(month.key) || 0;
    const isActive = client.status === 'active';

    // Always derive expected visits strictly from the client file's frequency
    // so any frequency change on the client profile updates Client Visits immediately.
    const expected = isActive
      ? getContractedMonthlyTarget(client, month.year, month.monthIndex)
      : 0;
    const expectedSource: 'schedule' | 'contract_frequency' | 'none' =
      expected > 0 ? 'contract_frequency' : 'none';

    const remaining = Math.max(0, expected - logged);
    const extra = Math.max(0, logged - expected);
    const completionPct =
      expected > 0
        ? Math.min(100, Math.round((logged / expected) * 100))
        : logged > 0
        ? 100
        : 0;

    let status: ClientMonthVisitStatus = 'inactive';
    if (expected === 0 && logged === 0) {
      status = 'inactive';
    } else if (logged > expected) {
      status = 'over';
    } else if (remaining === 0 && expected > 0) {
      status = 'complete';
    } else if (logged > 0 && remaining > 0) {
      status = 'partial';
    } else {
      status = 'pending';
    }

    return {
      clientId: cid,
      monthKey: month.key,
      expected,
      logged,
      remaining,
      extra,
      completionPct,
      status,
      upcomingRescheduledCount,
      cancelledCount,
      missingPhotosCount: missingPhotosLogs.length,
      missingPhotosLogs,
      doneLogs,
      expectedSource,
    };
  };

  const rows: ClientVisitTrackerRow[] = clients
    .filter((c) => Boolean(c.id))
    .map((client) => {
      const history = historyMonths.map((m) => buildRecord(client, m));
      const selected = history[0] || buildRecord(client, selectedMonth);
      const totalLoggedAllTracked = history.reduce((sum, r) => sum + r.logged, 0);
      const totalExpectedAllTracked = history.reduce((sum, r) => sum + r.expected, 0);
      const totalRemainingPrevMonths = history
        .slice(1)
        .reduce((sum, r) => sum + r.remaining, 0);

      return {
        client,
        selected,
        history,
        totalLoggedAllTracked,
        totalExpectedAllTracked,
        totalRemainingPrevMonths,
      };
    });

  const monthSummaries: MonthAggregateSummary[] = historyMonths.map((month, idx) => {
    let activeClientsCount = 0;
    let trackedClientsCount = 0;
    let totalExpected = 0;
    let totalLogged = 0;
    let totalRemaining = 0;
    let totalExtra = 0;
    let completedClients = 0;
    let pendingClients = 0;
    let overServicedClients = 0;

    for (const row of rows) {
      const rec = row.history[idx];
      if (!rec) continue;
      if (row.client.status === 'active') activeClientsCount++;
      if (rec.expected > 0 || rec.logged > 0) {
        trackedClientsCount++;
        totalExpected += rec.expected;
        totalLogged += rec.logged;
        totalRemaining += rec.remaining;
        totalExtra += rec.extra;
        if (rec.status === 'over') overServicedClients++;
        else if (rec.status === 'complete') completedClients++;
        else if (rec.remaining > 0) pendingClients++;
      }
    }

    const completionPct =
      totalExpected > 0
        ? Math.min(100, Math.round((totalLogged / totalExpected) * 100))
        : totalLogged > 0
        ? 100
        : 0;

    return {
      month,
      activeClientsCount,
      trackedClientsCount,
      totalExpected,
      totalLogged,
      totalRemaining,
      totalExtra,
      completionPct,
      completedClients,
      pendingClients,
      overServicedClients,
    };
  });

  const selectedSummary = monthSummaries[0] || {
    month: selectedMonth,
    activeClientsCount: 0,
    trackedClientsCount: 0,
    totalExpected: 0,
    totalLogged: 0,
    totalRemaining: 0,
    totalExtra: 0,
    completionPct: 0,
    completedClients: 0,
    pendingClients: 0,
    overServicedClients: 0,
  };

  return {
    selectedMonth,
    historyMonths,
    rows,
    monthSummaries,
    selectedSummary,
  };
}
