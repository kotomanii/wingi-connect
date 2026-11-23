import { ServiceLog } from '../types';

/**
 * Returns the effective execution/service date for a service log.
 * When a visit was shifted/rescheduled prior to completion, `rescheduledDate` holds
 * the actual date the visit occurred.
 */
export function getEffectiveServiceLogDate(log: Partial<ServiceLog> | null | undefined): string {
  if (!log) return '';
  if (log.rescheduledDate && log.rescheduledDate.trim()) {
    return log.rescheduledDate.trim();
  }
  return (log.originalDate || '').trim();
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

