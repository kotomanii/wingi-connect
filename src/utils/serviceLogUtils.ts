import { ServiceLog } from '../types';

/**
 * Normalizes a raw date string (YYYY-MM-DD, YYYY/MM/DD, DD-MM-YYYY, DD/MM/YYYY, or ISO datetime)
 * into canonical YYYY-MM-DD without timezone shifts. Returns '' if missing or invalid.
 */
export function normalizeServiceDateISO(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const pad = (n: number) => String(n).padStart(2, '0');
  const buildValid = (year: number, month: number, day: number): string => {
    if (
      !Number.isInteger(year) ||
      !Number.isInteger(month) ||
      !Number.isInteger(day) ||
      year < 1900 ||
      year > 2100 ||
      month < 1 ||
      month > 12 ||
      day < 1 ||
      day > 31
    ) {
      return '';
    }
    const candidate = new Date(year, month - 1, day);
    if (
      Number.isNaN(candidate.getTime()) ||
      candidate.getFullYear() !== year ||
      candidate.getMonth() !== month - 1 ||
      candidate.getDate() !== day
    ) {
      return '';
    }
    return `${year}-${pad(month)}-${pad(day)}`;
  };

  // YYYY-MM-DD or YYYY/MM/DD (optionally followed by T... or space...)
  const ymd = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
  if (ymd) {
    return buildValid(parseInt(ymd[1], 10), parseInt(ymd[2], 10), parseInt(ymd[3], 10));
  }

  // DD-MM-YYYY or DD/MM/YYYY (optionally followed by space...)
  const dmy = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:[T\s].*)?$/);
  if (dmy) {
    return buildValid(parseInt(dmy[3], 10), parseInt(dmy[2], 10), parseInt(dmy[1], 10));
  }

  // Fallback for textual dates like "Jan 15, 2026"
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return buildValid(parsed.getFullYear(), parsed.getMonth() + 1, parsed.getDate());
  }

  return '';
}

/**
 * Parses a service date string into a local Date at midnight, or null if invalid/empty.
 */
export function parseServiceDateLocal(raw?: string | null): Date | null {
  const iso = normalizeServiceDateISO(raw);
  if (!iso) return null;
  const [y, m, d] = iso.split('-').map((n) => parseInt(n, 10));
  return new Date(y, m - 1, d);
}

/**
 * Returns the effective execution/service date for a service log in canonical YYYY-MM-DD
 * when parseable. When a visit was shifted/rescheduled prior to completion, `rescheduledDate`
 * holds the actual date the visit occurred.
 */
export function getEffectiveServiceLogDate(log: Partial<ServiceLog> | null | undefined): string {
  if (!log) return '';
  const resRaw = (log.rescheduledDate || '').trim();
  if (resRaw) {
    return normalizeServiceDateISO(resRaw) || resRaw;
  }
  const origRaw = (log.originalDate || '').trim();
  if (origRaw) {
    return normalizeServiceDateISO(origRaw) || origRaw;
  }
  return '';
}

function parseTimeStringToMinutes(timeStr?: string | null): number {
  if (!timeStr || typeof timeStr !== 'string') return -1;
  const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
  if (!match) return -1;
  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  const meridiem = match[3]?.toUpperCase();
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return -1;
  if (meridiem === 'PM' && hours < 12) hours += 12;
  if (meridiem === 'AM' && hours === 12) hours = 0;
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return -1;
  return hours * 60 + minutes;
}

/**
 * Orders service logs strictly by their actual service date (newest first),
 * then by visit time on the same day, and only breaks ties using updatedAt/signedAt/id.
 * Logs missing a valid service date are always placed at the bottom.
 */
export function compareServiceLogsByDateDesc(
  a: Partial<ServiceLog> | null | undefined,
  b: Partial<ServiceLog> | null | undefined
): number {
  const dateA = normalizeServiceDateISO(getEffectiveServiceLogDate(a));
  const dateB = normalizeServiceDateISO(getEffectiveServiceLogDate(b));

  if (dateA !== dateB) {
    if (!dateA) return 1;
    if (!dateB) return -1;
    return dateB.localeCompare(dateA);
  }

  const minA = parseTimeStringToMinutes(a?.timeIn || a?.timeOut);
  const minB = parseTimeStringToMinutes(b?.timeIn || b?.timeOut);
  if (minB !== minA) return minB - minA;

  const tsA = new Date(a?.updatedAt || a?.signedAt || 0).getTime() || 0;
  const tsB = new Date(b?.updatedAt || b?.signedAt || 0).getTime() || 0;
  if (tsB !== tsA) return tsB - tsA;

  return (b?.id || '').localeCompare(a?.id || '');
}

/**
 * Computes canonical archive folder metadata strictly from the service date
 * (never from logged/signed/updated timestamps or today's date).
 */
export function getServiceLogArchiveMonthInfo(
  log: Partial<ServiceLog> | null | undefined,
  locale = 'en-US'
): { monthKey: string; label: string; sortKey: number } {
  const iso = normalizeServiceDateISO(getEffectiveServiceLogDate(log));
  if (!iso) {
    return {
      monthKey: 'undated',
      label: 'Undated Service Logs',
      sortKey: 0,
    };
  }
  const [yStr, mStr] = iso.split('-');
  const year = parseInt(yStr, 10);
  const month = parseInt(mStr, 10);
  const label = new Date(year, month - 1, 1).toLocaleString(locale, {
    month: 'long',
    year: 'numeric',
  });
  return {
    monthKey: `${yStr}-${mStr}`,
    label,
    sortKey: year * 100 + month,
  };
}

const EXACT_SCHEDULE_PLACEHOLDERS = new Set([
  '[Custom Scheduled Visit]',
  '[Monthly Scheduled Visit]',
]);

/**
 * Strips auto-generated schedule boilerplate so technicians start with clean notes
 * when opening a scheduled slot to log a real visit.
 */
export function stripSchedulePlaceholderComment(comment?: string): string {
  if (!comment) return '';
  const trimmed = comment.trim();
  if (EXACT_SCHEDULE_PLACEHOLDERS.has(trimmed)) {
    return '';
  }
  return comment;
}

/**
 * Determines whether a `service_logs` record represents an actually saved & logged
 * service visit (eligible for Visit History & Logs, Compliance Archive, Certificates, and Exports),
 * as opposed to a schedule-only / rescheduled appointment or schedule-slot deletion marker.
 */
export function isSavedAndLoggedVisit(log: ServiceLog | null | undefined): boolean {
  if (!log) return false;
  if (log.isSynthesized) return false;

  const status = (log.status || '').toString().trim().toLowerCase();

  // Any visit that is merely scheduled, pending, or rescheduled has not been executed & logged yet
  if (status === 'rescheduled' || status === 'scheduled' || status === 'pending') {
    return false;
  }

  const comments = (log.comments || '').trim();

  // Recurring slot deletions from Monthly Schedule Editor write a 'cancelled' suppression record
  // so the recurring generator omits that date. That is a schedule edit, not a logged visit.
  if (status === 'cancelled') {
    if (
      comments.includes('Log deleted from monthly schedule editor') ||
      comments.includes('تم حذف السجل من محرر الجدول الشهري') ||
      comments.startsWith('[Schedule Slot Removed]')
    ) {
      return false;
    }
  }

  // Completed / done visits are always logged visits
  if (
    status === 'done' ||
    status === 'completed' ||
    status === 'signed' ||
    status === 'verified' ||
    status === 'finished' ||
    Boolean((log as any).isCompleted)
  ) {
    return true;
  }

  // Explicitly logged cancellations (not schedule-only markers)
  if (status === 'cancelled') {
    if (
      comments.startsWith('[Custom Scheduled') ||
      comments.startsWith('[Monthly Scheduled') ||
      comments.startsWith('[Monthly Auto-Schedule]') ||
      comments.startsWith('[Service Request ')
    ) {
      return false;
    }
    return true;
  }

  return false;
}

/**
 * Determines whether a Firestore `service_logs` record is already marked as done/completed.
 * Bulk Photo Audit must never overwrite a log that is already marked done.
 */
export function isMarkedDoneServiceLog(log: ServiceLog | null | undefined): boolean {
  if (!log || log.isSynthesized) return false;
  if (typeof log.id === 'string' && log.id.startsWith('synth_log_')) return false;

  const status = (log.status || '').toString().trim().toLowerCase();
  return (
    status === 'done' ||
    status === 'completed' ||
    status === 'signed' ||
    status === 'verified' ||
    status === 'finished' ||
    Boolean((log as any).isCompleted)
  );
}

/**
 * Determines whether a Firestore `service_logs` record is an empty/uncompleted
 * scheduled entry eligible to be overwritten when logging completed service on the same date.
 */
export function isUncompletedScheduledServiceLog(log: ServiceLog | null | undefined): boolean {
  if (!log || log.isSynthesized) return false;
  if (typeof log.id === 'string' && log.id.startsWith('synth_log_')) return false;
  if (isMarkedDoneServiceLog(log)) return false;

  const status = (log.status || '').toString().trim().toLowerCase();
  if (status !== 'rescheduled' && status !== 'scheduled' && status !== 'pending') {
    return false;
  }

  const hasAnyMediaOrSig =
    (Array.isArray(log.beforeMedia) && log.beforeMedia.length > 0) ||
    (Array.isArray(log.afterMedia) && log.afterMedia.length > 0) ||
    (Array.isArray(log.damagePhotos) && log.damagePhotos.length > 0) ||
    Boolean(log.beforePicture) ||
    Boolean(log.afterPicture) ||
    Boolean(log.clientSignature);

  return !hasAnyMediaOrSig;
}


