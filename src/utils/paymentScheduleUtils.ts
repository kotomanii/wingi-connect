import { Client } from '../types';

export interface PaymentPeriodPreset {
  id: string; // e.g. '1-5'
  startDay: number;
  endDay: number;
  labelEn: string;
  labelAr: string;
  shortLabelEn: string;
  shortLabelAr: string;
  badgeColor: string;
}

export const DEFAULT_PAYMENT_PERIODS: PaymentPeriodPreset[] = [
  {
    id: '1-5',
    startDay: 1,
    endDay: 5,
    labelEn: '1st - 5th of Month (Early Inflow)',
    labelAr: '١ - ٥ من الشهر (تحصيل مبكر)',
    shortLabelEn: '1 - 5',
    shortLabelAr: '١ - ٥',
    badgeColor: 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800'
  },
  {
    id: '5-10',
    startDay: 5,
    endDay: 10,
    labelEn: '5th - 10th of Month (Standard Wave 1)',
    labelAr: '٥ - ١٠ من الشهر (الدفعة الأولى)',
    shortLabelEn: '5 - 10',
    shortLabelAr: '٥ - ١٠',
    badgeColor: 'text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 border-sky-200 dark:border-sky-800'
  },
  {
    id: '10-15',
    startDay: 10,
    endDay: 15,
    labelEn: '10th - 15th of Month (Mid-Month Inflow)',
    labelAr: '١٠ - ١٥ من الشهر (منتصف الشهر)',
    shortLabelEn: '10 - 15',
    shortLabelAr: '١٠ - ١٥',
    badgeColor: 'text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800'
  },
  {
    id: '15-20',
    startDay: 15,
    endDay: 20,
    labelEn: '15th - 20th of Month (Wave 2 Inflow)',
    labelAr: '١٥ - ٢٠ من الشهر (الدفعة الثانية)',
    shortLabelEn: '15 - 20',
    shortLabelAr: '١٥ - ٢٠',
    badgeColor: 'text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/60 border-purple-200 dark:border-purple-800'
  },
  {
    id: '20-25',
    startDay: 20,
    endDay: 25,
    labelEn: '20th - 25th of Month (Late Wave Inflow)',
    labelAr: '٢٠ - ٢٥ من الشهر (الدفعة المتأخرة)',
    shortLabelEn: '20 - 25',
    shortLabelAr: '٢٠ - ٢٥',
    badgeColor: 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800'
  },
  {
    id: '25-31',
    startDay: 25,
    endDay: 31,
    labelEn: '25th - 31st of Month (Month-End Close)',
    labelAr: '٢٥ - ٣١ من الشهر (نهاية الشهر)',
    shortLabelEn: '25 - 31',
    shortLabelAr: '٢٥ - ٣١',
    badgeColor: 'text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800'
  }
];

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

  const price = Number(client.pricePerClean) || 0;
  const freq = parseInt(String(client.frequency || '1'), 10) || 1;
  return price * freq;
}
