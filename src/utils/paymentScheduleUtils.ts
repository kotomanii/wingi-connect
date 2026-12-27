import { Client } from '../types';

export interface PaymentPeriodPreset {
  id: string; // e.g. '1-4'
  startDay: number;
  endDay: number;
  dayStart: number;
  dayEnd: number;
  labelEn: string;
  labelAr: string;
  nameEn: string;
  nameAr: string;
  shortLabelEn: string;
  shortLabelAr: string;
  badgeColor: string;
}

export const DEFAULT_PAYMENT_PERIODS: PaymentPeriodPreset[] = [
  {
    id: '1-4',
    startDay: 1,
    endDay: 4,
    dayStart: 1,
    dayEnd: 4,
    labelEn: '1st - 4th of Month (Early Inflow)',
    labelAr: '١ - ٤ من الشهر (تحصيل مبكر)',
    nameEn: '1st - 4th of Month',
    nameAr: '١ - ٤ من الشهر',
    shortLabelEn: '1 - 4',
    shortLabelAr: '١ - ٤',
    badgeColor: 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800'
  },
  {
    id: '5-10',
    startDay: 5,
    endDay: 10,
    dayStart: 5,
    dayEnd: 10,
    labelEn: '5th - 10th of Month (Wave 1 Inflow)',
    labelAr: '٥ - ١٠ من الشهر (الدفعة الأولى)',
    nameEn: '5th - 10th of Month',
    nameAr: '٥ - ١٠ من الشهر',
    shortLabelEn: '5 - 10',
    shortLabelAr: '٥ - ١٠',
    badgeColor: 'text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 border-sky-200 dark:border-sky-800'
  },
  {
    id: '11-15',
    startDay: 11,
    endDay: 15,
    dayStart: 11,
    dayEnd: 15,
    labelEn: '11th - 15th of Month (Mid-Month Inflow)',
    labelAr: '١١ - ١٥ من الشهر (منتصف الشهر)',
    nameEn: '11th - 15th of Month',
    nameAr: '١١ - ١٥ من الشهر',
    shortLabelEn: '11 - 15',
    shortLabelAr: '١١ - ١٥',
    badgeColor: 'text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800'
  },
  {
    id: '16-20',
    startDay: 16,
    endDay: 20,
    dayStart: 16,
    dayEnd: 20,
    labelEn: '16th - 20th of Month (Wave 2 Inflow)',
    labelAr: '١٦ - ٢٠ من الشهر (الدفعة الثانية)',
    nameEn: '16th - 20th of Month',
    nameAr: '١٦ - ٢٠ من الشهر',
    shortLabelEn: '16 - 20',
    shortLabelAr: '١٦ - ٢٠',
    badgeColor: 'text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/60 border-purple-200 dark:border-purple-800'
  },
  {
    id: '21-25',
    startDay: 21,
    endDay: 25,
    dayStart: 21,
    dayEnd: 25,
    labelEn: '21st - 25th of Month (Late Wave Inflow)',
    labelAr: '٢١ - ٢٥ من الشهر (الدفعة المتأخرة)',
    nameEn: '21st - 25th of Month',
    nameAr: '٢١ - ٢٥ من الشهر',
    shortLabelEn: '21 - 25',
    shortLabelAr: '٢١ - ٢٥',
    badgeColor: 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800'
  },
  {
    id: '26-31',
    startDay: 26,
    endDay: 31,
    dayStart: 26,
    dayEnd: 31,
    labelEn: '26th - 31st of Month (Month-End Close)',
    labelAr: '٢٦ - ٣١ من الشهر (نهاية الشهر)',
    nameEn: '26th - 31st of Month',
    nameAr: '٢٦ - ٣١ من الشهر',
    shortLabelEn: '26 - 31',
    shortLabelAr: '٢٦ - ٣١',
    badgeColor: 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800'
  }
];

/**
 * Legacy preset aliases for backward compatibility with previously stored client profiles
 */
const LEGACY_PRESET_MAP: Record<string, { start: number; end: number }> = {
  '1-5': { start: 1, end: 4 },
  '10-15': { start: 11, end: 15 },
  '15-20': { start: 16, end: 20 },
  '20-25': { start: 21, end: 25 },
  '25-31': { start: 26, end: 31 }
};

/**
 * Extracts start and end days from client payment fields or period ID.
 * Returns start 99 if unassigned so unassigned clients sort after assigned ones.
 */
export function getClientPaymentPeriodNumbers(client?: Partial<Client> | null): { start: number; end: number } {
  if (!client) return { start: 99, end: 99 };

  if (typeof client.paymentDueDayStart === 'number' && typeof client.paymentDueDayEnd === 'number') {
    return { start: client.paymentDueDayStart, end: client.paymentDueDayEnd };
  }

  if (client.paymentDuePeriod && typeof client.paymentDuePeriod === 'string') {
    const trimmed = client.paymentDuePeriod.trim();
    // Check preset match
    const preset = DEFAULT_PAYMENT_PERIODS.find(p => p.id === trimmed);
    if (preset) return { start: preset.startDay, end: preset.endDay };

    // Check legacy aliases
    if (LEGACY_PRESET_MAP[trimmed]) {
      return LEGACY_PRESET_MAP[trimmed];
    }

    // Try parsing 'X-Y'
    const parts = trimmed.split('-');
    if (parts.length === 2) {
      const s = parseInt(parts[0], 10);
      const e = parseInt(parts[1], 10);
      if (!isNaN(s) && !isNaN(e)) {
        return { start: s, end: e };
      }
    }
  }

  return { start: 99, end: 99 };
}

/**
 * Determines which standard billing period preset a specific date string or day number belongs to.
 * Supported intervals: 1-4, 5-10, 11-15, 16-20, 21-25, 26-31
 */
export function getBillingPeriodForDay(dayOrDate: number | string): PaymentPeriodPreset {
  let day = 1;
  if (typeof dayOrDate === 'number') {
    day = dayOrDate;
  } else if (typeof dayOrDate === 'string') {
    const dateParts = dayOrDate.split('-');
    if (dateParts.length === 3) {
      day = parseInt(dateParts[2], 10) || 1;
    } else {
      const numMatch = dayOrDate.match(/\d+/);
      day = numMatch ? parseInt(numMatch[0], 10) : 1;
    }
  }

  if (day <= 4) return DEFAULT_PAYMENT_PERIODS[0]; // 1-4
  if (day <= 10) return DEFAULT_PAYMENT_PERIODS[1]; // 5-10
  if (day <= 15) return DEFAULT_PAYMENT_PERIODS[2]; // 11-15
  if (day <= 20) return DEFAULT_PAYMENT_PERIODS[3]; // 16-20
  if (day <= 25) return DEFAULT_PAYMENT_PERIODS[4]; // 21-25
  return DEFAULT_PAYMENT_PERIODS[5]; // 26-31
}

/**
 * Checks whether an invoice or client belongs to a given billing period preset id ('all', '1-4', '5-10', '11-15', '16-20', '21-25', '26-31')
 */
export function matchesBillingPeriodBracket(
  periodId: string,
  item: {
    dueDate?: string;
    paymentDuePeriod?: string;
    paymentDueDayStart?: number;
    paymentDueDayEnd?: number;
    billingPeriod?: string;
  }
): boolean {
  if (!periodId || periodId === 'all') return true;

  // Direct match on paymentDuePeriod ID or legacy alias
  if (item.paymentDuePeriod) {
    const trimmed = item.paymentDuePeriod.trim();
    if (trimmed === periodId) return true;
    if (periodId === '1-4' && trimmed === '1-5') return true;
    if (periodId === '11-15' && trimmed === '10-15') return true;
    if (periodId === '16-20' && trimmed === '15-20') return true;
    if (periodId === '21-25' && trimmed === '20-25') return true;
    if (periodId === '26-31' && trimmed === '25-31') return true;
  }

  // Match by dueDate (day number in month)
  if (item.dueDate && item.dueDate.includes('-')) {
    const day = parseInt(item.dueDate.split('-')[2], 10);
    if (!isNaN(day)) {
      const bracket = getBillingPeriodForDay(day);
      if (bracket.id === periodId) return true;
    }
  }

  // Match by numeric start/end bounds
  if (typeof item.paymentDueDayStart === 'number' && typeof item.paymentDueDayEnd === 'number') {
    const preset = DEFAULT_PAYMENT_PERIODS.find(p => p.id === periodId);
    if (preset) {
      if (item.paymentDueDayStart >= preset.startDay && item.paymentDueDayStart <= preset.endDay) return true;
      if (item.paymentDueDayEnd >= preset.startDay && item.paymentDueDayEnd <= preset.endDay) return true;
    }
  }

  // Match inside billingPeriod string (e.g. "May 2026 (1-4)")
  if (item.billingPeriod && item.billingPeriod.includes(periodId)) {
    return true;
  }

  return false;
}

/**
 * Comparator to sort clients by payment due period (1st of month first, then 5th, etc.)
 */
export function compareClientsByPaymentPeriod(a?: Client | null, b?: Client | null): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;

  const aRange = getClientPaymentPeriodNumbers(a);
  const bRange = getClientPaymentPeriodNumbers(b);

  if (aRange.start !== bRange.start) {
    return aRange.start - bRange.start;
  }

  if (aRange.end !== bRange.end) {
    return aRange.end - bRange.end;
  }

  // Fallback sort by client code or name
  const codeA = a.clientUniqueCode || '';
  const codeB = b.clientUniqueCode || '';
  if (codeA && codeB) {
    const numA = parseInt(codeA.replace(/\D/g, ''), 10);
    const numB = parseInt(codeB.replace(/\D/g, ''), 10);
    if (!isNaN(numA) && !isNaN(numB) && numA !== numB) {
      return numA - numB;
    }
  }

  return (a.name || '').localeCompare(b.name || '');
}

/**
 * Returns user-friendly period display string in requested language.
 */
export function formatPaymentPeriodDisplay(
  client?: Partial<Client> | null,
  lang: 'en' | 'ar' = 'en'
): { label: string; short: string; badgeColor: string; isAssigned: boolean } {
  if (!client) {
    return {
      label: lang === 'ar' ? 'غير محدد' : 'Unassigned',
      short: lang === 'ar' ? 'غير محدد' : 'Not Set',
      badgeColor: 'text-slate-500 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700',
      isAssigned: false
    };
  }

  const { start, end } = getClientPaymentPeriodNumbers(client);
  if (start >= 99) {
    return {
      label: lang === 'ar' ? 'فترة السداد غير محددة' : 'Payment Period Not Assigned',
      short: lang === 'ar' ? 'غير محدد' : 'Not Set',
      badgeColor: 'text-slate-500 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700',
      isAssigned: false
    };
  }

  const presetId = `${start}-${end}`;
  const preset = DEFAULT_PAYMENT_PERIODS.find(p => p.id === presetId || (p.startDay === start && p.endDay === end));

  if (preset) {
    return {
      label: lang === 'ar' ? preset.labelAr : preset.labelEn,
      short: lang === 'ar' ? `${start} - ${end} من الشهر` : `${start} - ${end} of month`,
      badgeColor: preset.badgeColor,
      isAssigned: true
    };
  }

  // Custom period
  return {
    label: lang === 'ar' ? `${start} إلى ${end} من الشهر (فترة مخصصة)` : `${start} - ${end} of Month (Custom Period)`,
    short: lang === 'ar' ? `${start} - ${end}` : `${start} - ${end}`,
    badgeColor: 'text-violet-700 dark:text-violet-300 bg-violet-50 dark:bg-violet-950/60 border-violet-200 dark:border-violet-800',
    isAssigned: true
  };
}

/**
 * Calculate the end date (paidThroughDate) when paying for N months upfront
 */
export function calculateUpfrontPaidThroughDate(startDateStr: string, months: number): string {
  if (!startDateStr || !months || months <= 0) return '';
  const date = new Date(startDateStr);
  if (isNaN(date.getTime())) return '';
  date.setMonth(date.getMonth() + months);
  return date.toISOString().split('T')[0];
}

/**
 * Check if a client has an active upfront multi-month payment covering a specific date/month.
 */
export function isClientPaidUpfrontForCurrentPeriod(client: Client, targetDate?: Date): {
  isPrepaid: boolean;
  monthsPaid: number;
  paidThroughDate?: string;
  monthlyRevenue: number;
  remainingDays: number;
  labelEn: string;
  labelAr: string;
} {
  const check = targetDate ? new Date(targetDate) : new Date();
  check.setHours(0, 0, 0, 0);

  const paidThrough = client.paidThroughDate;
  const coveredMonths = Number(client.lastPaymentCoveredMonths) || 0;
  const lastAmount = Number(client.lastPaymentAmount) || 0;

  if (paidThrough && coveredMonths > 0) {
    const end = new Date(paidThrough);
    end.setHours(23, 59, 59, 999);

    if (end >= check) {
      const diffMs = end.getTime() - check.getTime();
      const remainingDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
      const monthlyRevenue = Math.round(lastAmount / coveredMonths);

      return {
        isPrepaid: true,
        monthsPaid: coveredMonths,
        paidThroughDate: paidThrough,
        monthlyRevenue,
        remainingDays,
        labelEn: `Paid upfront (${coveredMonths} mo) through ${paidThrough}`,
        labelAr: `مدفوع مقدماً (${coveredMonths} أشهر) حتى ${paidThrough}`,
      };
    }
  }

  // Not prepaid upfront or period expired
  return {
    isPrepaid: false,
    monthsPaid: 0,
    paidThroughDate: undefined,
    monthlyRevenue: calculateClientMonthlyRevenue(client),
    remainingDays: 0,
    labelEn: 'Standard monthly billing',
    labelAr: 'فواتير شهرية اعتيادية',
  };
}

/**
 * Calculate expected monthly revenue for a client.
 * If client paid upfront for multiple months (e.g. 3 months upfront),
 * calculate it on the monthly revenue smoothly: lastPaymentAmount / lastPaymentCoveredMonths!
 */
export function calculateClientMonthlyRevenue(client: Client): number {
  if (
    client.lastPaymentAmount &&
    client.lastPaymentCoveredMonths &&
    Number(client.lastPaymentCoveredMonths) > 0
  ) {
    // Pro-rate the upfront payment evenly across the covered months
    return Math.round(Number(client.lastPaymentAmount) / Number(client.lastPaymentCoveredMonths));
  }

  return getClientMonthlyBaseAmount(client);
}

/**
 * Returns the billing cycle length in months for a client's paymentType.
 * Returns 0 for 'after each service' (billed per visit / monthly summary of visits).
 */
export function getPaymentCycleMonths(paymentType?: string): number {
  const norm = (paymentType || '').trim().toLowerCase();
  if (norm === 'every two months' || norm === 'bi-monthly' || norm === 'bimonthly') return 2;
  if (norm === 'every three months' || norm === 'quarterly') return 3;
  if (norm === 'every six months' || norm === 'semi-annual' || norm === 'semiannual' || norm === 'half-yearly') return 6;
  if (norm === 'every year' || norm === 'annual' || norm === 'yearly') return 12;
  if (norm === 'after each service' || norm === 'per service' || norm === 'per visit') return 0;
  return 1; // default monthly
}

/**
 * Returns a localized display label for a client's payment plan cycle.
 */
export function getPaymentCycleLabel(paymentType?: string, lang: 'en' | 'ar' = 'en'): string {
  const cycle = getPaymentCycleMonths(paymentType);
  if (cycle === 0) return lang === 'ar' ? 'بعد كل خدمة' : 'After each service';
  if (cycle === 2) return lang === 'ar' ? 'كل شهرين' : 'Every 2 months';
  if (cycle === 3) return lang === 'ar' ? 'ربع سنوي (كل 3 أشهر)' : 'Quarterly (3 mo)';
  if (cycle === 6) return lang === 'ar' ? 'نصف سنوي (كل 6 أشهر)' : 'Every 6 months';
  if (cycle === 12) return lang === 'ar' ? 'سنوي (كل 12 شهر)' : 'Yearly (12 mo)';
  return lang === 'ar' ? 'شهري' : 'Monthly';
}

/**
 * Parses a client's base monthly contract value (1 month equivalent).
 */
export function getClientMonthlyBaseAmount(client: Client): number {
  if (Number(client.monthlyAmountInclTax) > 0) {
    return Math.round(Number(client.monthlyAmountInclTax) * 100) / 100;
  }
  const price = Number(client.pricePerClean) || 0;
  const freqRaw = String(client.frequency || '1').trim().toLowerCase();
  const parsedNum = parseInt(freqRaw, 10);
  if (!isNaN(parsedNum) && parsedNum > 0) {
    return Math.round(price * parsedNum * 100) / 100;
  }
  if (freqRaw === 'weekly') return Math.round(price * 4.33 * 100) / 100;
  if (freqRaw === 'bi-weekly' || freqRaw === 'biweekly') return Math.round(price * 2.16 * 100) / 100;
  return Math.round(price * 100) / 100;
}

/**
 * Safely parses a YYYY-MM-DD (or ISO) string into { year, month (0-based) }.
 */
function parseYearMonthSafe(dateStr?: string): { year: number; month: number } | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const trimmed = dateStr.trim();
  const isoMatch = trimmed.match(/^(\d{4})-(\d{1,2})/);
  if (isoMatch) {
    const y = parseInt(isoMatch[1], 10);
    const m = parseInt(isoMatch[2], 10) - 1;
    if (y >= 2000 && y <= 2100 && m >= 0 && m <= 11) {
      return { year: y, month: m };
    }
  }
  const parsed = new Date(trimmed);
  if (!isNaN(parsed.getTime())) {
    return { year: parsed.getFullYear(), month: parsed.getMonth() };
  }
  return null;
}

export interface ClientInvoiceScheduleResult {
  isDue: boolean;
  cycleMonths: number;
  cycleLabelEn: string;
  cycleLabelAr: string;
  monthlyBaseAmount: number;
  cycleAmount: number; // Full amount to invoice when due (monthlyBase * cycleMonths)
  isCoveredPrepaid: boolean;
  isNotCycleMonth: boolean;
  reasonEn: string;
  reasonAr: string;
  nextDueDate: Date;
  nextDueLabel: string;
  periodRangeLabel: string;
}

/**
 * Determines whether a client is due for an invoice in the given target month/year
 * based on their paymentType (monthly, every 2/3/6/12 months, after each service),
 * start/registration date anchor, and active upfront paidThroughDate coverage.
 */
export function getClientInvoiceScheduleForMonth(
  client: Client,
  targetDate: Date = new Date()
): ClientInvoiceScheduleResult {
  const safeTarget = isNaN(targetDate.getTime()) ? new Date() : targetDate;
  const targetYear = safeTarget.getFullYear();
  const targetMonth = safeTarget.getMonth();
  const targetMonthStart = new Date(targetYear, targetMonth, 1);

  const cycleMonths = getPaymentCycleMonths(client.paymentType);
  const cycleLabelEn = getPaymentCycleLabel(client.paymentType, 'en');
  const cycleLabelAr = getPaymentCycleLabel(client.paymentType, 'ar');
  const monthlyBaseAmount = getClientMonthlyBaseAmount(client);
  const effectiveMultiplier = cycleMonths > 1 ? cycleMonths : 1;
  const cycleAmount = Math.round(monthlyBaseAmount * effectiveMultiplier * 100) / 100;

  const formatMonthYear = (d: Date, locale: 'en-US' | 'ar-AE' = 'en-US') =>
    d.toLocaleDateString(locale, { month: 'short', year: 'numeric' });

  const endCycleDate = new Date(targetYear, targetMonth + effectiveMultiplier - 1, 1);
  const periodRangeLabel =
    effectiveMultiplier > 1
      ? `${formatMonthYear(targetMonthStart)} – ${formatMonthYear(endCycleDate)} (${effectiveMultiplier} mo)`
      : formatMonthYear(targetMonthStart);

  // 1. Check active upfront multi-month payment coverage (paidThroughDate)
  const isPrepaidFlag =
    client.paymentTiming === 'prepaid' ||
    (client.paymentTiming !== 'postpaid' && Boolean(client.isPrepaidUpfront));
  const coveredMonths = Number(client.lastPaymentCoveredMonths) || 0;
  if (isPrepaidFlag && client.paidThroughDate && coveredMonths > 0) {
    const end = new Date(client.paidThroughDate);
    if (!isNaN(end.getTime())) {
      end.setHours(23, 59, 59, 999);
      if (end >= targetMonthStart) {
        const nextDue = new Date(end.getFullYear(), end.getMonth() + 1, 1);
        return {
          isDue: false,
          cycleMonths,
          cycleLabelEn,
          cycleLabelAr,
          monthlyBaseAmount,
          cycleAmount,
          isCoveredPrepaid: true,
          isNotCycleMonth: false,
          reasonEn: `Prepaid upfront (${coveredMonths} mo) covered through ${client.paidThroughDate}.`,
          reasonAr: `مدفوع مقدماً (${coveredMonths} أشهر) مغطى حتى ${client.paidThroughDate}.`,
          nextDueDate: nextDue,
          nextDueLabel: formatMonthYear(nextDue),
          periodRangeLabel,
        };
      }
    }
  }

  // 2. Non-monthly cyclic payment plans (2, 3, 6, 12 months)
  if (cycleMonths > 1) {
    const anchor =
      parseYearMonthSafe(client.startDate) ||
      parseYearMonthSafe(client.lastPaymentDate) ||
      parseYearMonthSafe((client as { createdAt?: string }).createdAt) ||
      { year: targetYear, month: targetMonth };

    const monthDiff = (targetYear - anchor.year) * 12 + (targetMonth - anchor.month);
    if (monthDiff < 0) {
      const nextDue = new Date(anchor.year, anchor.month, 1);
      const nextLabel = formatMonthYear(nextDue);
      return {
        isDue: false,
        cycleMonths,
        cycleLabelEn,
        cycleLabelAr,
        monthlyBaseAmount,
        cycleAmount,
        isCoveredPrepaid: false,
        isNotCycleMonth: true,
        reasonEn: `Contract starts ${nextLabel} (${cycleLabelEn}).`,
        reasonAr: `يبدأ العقد في ${formatMonthYear(nextDue, 'ar-AE')} (${cycleLabelAr}).`,
        nextDueDate: nextDue,
        nextDueLabel: nextLabel,
        periodRangeLabel,
      };
    }

    const remainder = monthDiff % cycleMonths;
    if (remainder !== 0) {
      const monthsUntilNext = cycleMonths - remainder;
      const nextDue = new Date(targetYear, targetMonth + monthsUntilNext, 1);
      const nextLabel = formatMonthYear(nextDue);
      return {
        isDue: false,
        cycleMonths,
        cycleLabelEn,
        cycleLabelAr,
        monthlyBaseAmount,
        cycleAmount,
        isCoveredPrepaid: false,
        isNotCycleMonth: true,
        reasonEn: `${cycleLabelEn} plan — not due this month (Next: ${nextLabel}).`,
        reasonAr: `خطة ${cycleLabelAr} — غير مستحق هذا الشهر (القادم: ${formatMonthYear(nextDue, 'ar-AE')}).`,
        nextDueDate: nextDue,
        nextDueLabel: nextLabel,
        periodRangeLabel,
      };
    }

    return {
      isDue: true,
      cycleMonths,
      cycleLabelEn,
      cycleLabelAr,
      monthlyBaseAmount,
      cycleAmount,
      isCoveredPrepaid: false,
      isNotCycleMonth: false,
      reasonEn: `${cycleLabelEn} cycle due (${periodRangeLabel}).`,
      reasonAr: `دفعة ${cycleLabelAr} مستحقة (${periodRangeLabel}).`,
      nextDueDate: targetMonthStart,
      nextDueLabel: formatMonthYear(targetMonthStart),
      periodRangeLabel,
    };
  }

  // 3. Monthly or 'after each service'
  return {
    isDue: true,
    cycleMonths,
    cycleLabelEn,
    cycleLabelAr,
    monthlyBaseAmount,
    cycleAmount: monthlyBaseAmount,
    isCoveredPrepaid: false,
    isNotCycleMonth: false,
    reasonEn: cycleMonths === 0 ? 'Billed after each service.' : 'Monthly billing due.',
    reasonAr: cycleMonths === 0 ? 'تفوتر بعد كل خدمة.' : 'فاتورة شهرية مستحقة.',
    nextDueDate: targetMonthStart,
    nextDueLabel: formatMonthYear(targetMonthStart),
    periodRangeLabel,
  };
}

export interface ExpectedMonthlyCashRevenueSummary {
  totalExpectedCash: number;
  totalContractedMrr: number;
  dueClients: Array<{ client: Client; schedule: ClientInvoiceScheduleResult }>;
  skippedClients: Array<{ client: Client; schedule: ClientInvoiceScheduleResult }>;
}

/**
 * Calculates expected cash revenue for a specific month strictly from clients
 * who are actually scheduled to pay in that month (honoring quarterly, 6-month,
 * annual, and prepaid upfront plans).
 */
export function getExpectedMonthlyCashRevenue(
  clients: Client[],
  targetDate: Date = new Date()
): ExpectedMonthlyCashRevenueSummary {
  const activeClients = clients.filter((c) => c.status === 'active');
  let totalExpectedCash = 0;
  let totalContractedMrr = 0;
  const dueClients: Array<{ client: Client; schedule: ClientInvoiceScheduleResult }> = [];
  const skippedClients: Array<{ client: Client; schedule: ClientInvoiceScheduleResult }> = [];

  for (const client of activeClients) {
    const schedule = getClientInvoiceScheduleForMonth(client, targetDate);
    totalContractedMrr += schedule.monthlyBaseAmount;
    if (schedule.isDue) {
      totalExpectedCash += schedule.cycleAmount;
      dueClients.push({ client, schedule });
    } else {
      skippedClients.push({ client, schedule });
    }
  }

  return {
    totalExpectedCash: Math.round(totalExpectedCash * 100) / 100,
    totalContractedMrr: Math.round(totalContractedMrr * 100) / 100,
    dueClients,
    skippedClients,
  };
}

