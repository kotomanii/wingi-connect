/**
 * Formats a date or timestamp into strict `dd-mm-yyyy hh:mm` format (24-hour clock).
 *
 * Examples:
 * - formatDateTimeDDMMYYYY('2026-11-19T14:30:00Z') -> '19-11-2026 18:30' (local time)
 * - formatDateTimeDDMMYYYY('2026-11-19', '09:30 AM') -> '19-11-2026 09:30'
 * - formatDateTimeDDMMYYYY('2026-11-19') -> '19-11-2026 00:00'
 */
function parseTimeParts(timeStr?: string | null): { hours: number; minutes: number } | null {
  if (!timeStr || typeof timeStr !== 'string') return null;
  const trimmed = timeStr.trim();
  const match = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
  if (!match) return null;

  let hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  const meridiem = match[3]?.toUpperCase();

  if (Number.isNaN(hours) || Number.isNaN(minutes) || minutes < 0 || minutes > 59) {
    return null;
  }

  if (meridiem === 'PM' && hours < 12) {
    hours += 12;
  } else if (meridiem === 'AM' && hours === 12) {
    hours = 0;
  }

  if (hours < 0 || hours > 23) return null;
  return { hours, minutes };
}

export function formatDateTimeDDMMYYYY(
  dateInput?: string | number | Date | null,
  fallbackTime?: string | null
): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const parsedFallback = parseTimeParts(fallbackTime);

  if (dateInput === undefined || dateInput === null || dateInput === '') {
    const now = new Date();
    const hh = parsedFallback ? parsedFallback.hours : now.getHours();
    const mm = parsedFallback ? parsedFallback.minutes : now.getMinutes();
    return `${pad(now.getDate())}-${pad(now.getMonth() + 1)}-${now.getFullYear()} ${pad(hh)}:${pad(mm)}`;
  }

  if (typeof dateInput === 'string') {
    const trimmed = dateInput.trim();

    // Handle pure YYYY-MM-DD or YYYY-MM-DD HH:mm strings without UTC offset shift
    const ymdOnly = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s]+(\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:AM|PM))?))?$/i);
    if (ymdOnly && !trimmed.endsWith('Z') && !/[+-]\d{2}:?\d{2}$/.test(trimmed)) {
      const year = parseInt(ymdOnly[1], 10);
      const month = parseInt(ymdOnly[2], 10);
      const day = parseInt(ymdOnly[3], 10);
      const embeddedTime = ymdOnly[4] ? parseTimeParts(ymdOnly[4]) : null;
      const time = embeddedTime || parsedFallback || { hours: 0, minutes: 0 };
      return `${pad(day)}-${pad(month)}-${year} ${pad(time.hours)}:${pad(time.minutes)}`;
    }

    // Already in dd-mm-yyyy or dd/mm/yyyy format
    const dmyOnly = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:\s+(\d{1,2}:\d{2}(?:\s*(?:AM|PM))?))?$/i);
    if (dmyOnly) {
      const day = parseInt(dmyOnly[1], 10);
      const month = parseInt(dmyOnly[2], 10);
      const year = parseInt(dmyOnly[3], 10);
      const embeddedTime = dmyOnly[4] ? parseTimeParts(dmyOnly[4]) : null;
      const time = embeddedTime || parsedFallback || { hours: 0, minutes: 0 };
      return `${pad(day)}-${pad(month)}-${year} ${pad(time.hours)}:${pad(time.minutes)}`;
    }
  }

  const parsed = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(parsed.getTime())) {
    return String(dateInput);
  }

  const dd = pad(parsed.getDate());
  const mm = pad(parsed.getMonth() + 1);
  const yyyy = parsed.getFullYear();

  const hours = parsed.getHours();
  const minutes = parsed.getMinutes();
  const useFallback = hours === 0 && minutes === 0 && parsedFallback !== null;
  const hh = pad(useFallback && parsedFallback ? parsedFallback.hours : hours);
  const min = pad(useFallback && parsedFallback ? parsedFallback.minutes : minutes);

  return `${dd}-${mm}-${yyyy} ${hh}:${min}`;
}

/**
 * Formats a date or timestamp into strict `DD-MM-YYYY` format (without time).
 * Safely avoids UTC timezone shift bugs on YYYY-MM-DD strings.
 */
export function formatDateDDMMYYYY(
  dateInput?: string | number | Date | null,
  fallback = ''
): string {
  if (dateInput === undefined || dateInput === null) return fallback;
  const raw = typeof dateInput === 'string' ? dateInput.trim() : dateInput;
  if (raw === '') return fallback;

  const pad = (n: number) => String(n).padStart(2, '0');

  if (typeof raw === 'string') {
    const ymdOnly = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/);
    if (ymdOnly && !raw.endsWith('Z') && !/[+-]\d{2}:?\d{2}$/.test(raw)) {
      const year = parseInt(ymdOnly[1], 10);
      const month = parseInt(ymdOnly[2], 10);
      const day = parseInt(ymdOnly[3], 10);
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        return `${pad(day)}-${pad(month)}-${year}`;
      }
    }

    const dmyOnly = raw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:\s.*)?$/);
    if (dmyOnly) {
      const day = parseInt(dmyOnly[1], 10);
      const month = parseInt(dmyOnly[2], 10);
      const year = parseInt(dmyOnly[3], 10);
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        return `${pad(day)}-${pad(month)}-${year}`;
      }
    }
  }

  const parsed = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    return typeof dateInput === 'string' ? dateInput : fallback;
  }

  return `${pad(parsed.getDate())}-${pad(parsed.getMonth() + 1)}-${parsed.getFullYear()}`;
}

