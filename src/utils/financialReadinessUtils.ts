import {
  BillingRecord,
  Client,
  ConsumableExpense,
  FinancialObligation,
  ObligationPriority,
  UserProfile,
} from '../types';
import {
  getClientInvoiceScheduleForMonth,
  getClientMonthlyBaseAmount,
  getClientPaymentPeriodNumbers,
} from './paymentScheduleUtils';

export interface ProjectedInvoiceItem {
  clientId: string;
  clientName: string;
  dueDate: string; // YYYY-MM-DD
  amount: number;
  source: 'overdue' | 'upcoming_invoice' | 'projected_cycle';
  labelEn: string;
  labelAr: string;
}

export interface ScheduledSalaryItem {
  employeeId: string;
  employeeName: string;
  role: string;
  payDate: string; // YYYY-MM-DD
  amount: number;
}

export interface ReadinessActionItem {
  id: string;
  priority: 'critical' | 'high' | 'medium';
  titleEn: string;
  titleAr: string;
  detailEn: string;
  detailAr: string;
  amountImpact?: number;
}

export interface ObligationWindowReadiness {
  obligationId: string;
  dueDate: string;
  daysUntilDue: number;
  isOverdue: boolean;
  isInReminderWindow: boolean; // 0..7 days before due date and unpaid
  isAlreadyFunded: boolean;
  amount: number;
  savedAmount: number;
  remainingNeeded: number;
  // Inflows before due date
  overdueInvoices: ProjectedInvoiceItem[];
  overdueTotal: number;
  upcomingExistingInvoices: ProjectedInvoiceItem[];
  upcomingExistingTotal: number;
  projectedFutureInvoices: ProjectedInvoiceItem[];
  projectedTotal: number;
  totalInvoicesBeforeDue: number;
  // Outflows before due date
  salariesBeforeDue: ScheduledSalaryItem[];
  totalSalariesBeforeDue: number;
  avgMonthlyOperatingExpenses: number;
  estimatedExpensesBeforeDue: number;
  earlierObligations: Array<{ id: string; title: string; dueDate: string; remaining: number; priority: ObligationPriority }>;
  earlierObligationsRemaining: number;
  // Bottom line
  availableBeforeObligation: number;
  surplusOrShortfall: number; // >= 0 means coverable
  canCover: boolean;
  shortfall: number;
  weeklyTarget: number;
  dailyTarget: number;
  actions: ReadinessActionItem[];
}

const PRIORITY_RANK: Record<ObligationPriority, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function parseIsoDateLocal(dateStr?: string): Date | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const match = dateStr.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (!match) return null;
  const y = parseInt(match[1], 10);
  const m = parseInt(match[2], 10) - 1;
  const day = parseInt(match[3], 10);
  const d = new Date(y, m, day);
  return isNaN(d.getTime()) ? null : d;
}

function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getDaysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

export function getAverageMonthlyExpenses(consumables: ConsumableExpense[]): number {
  const byMonth = new Map<string, number>();
  for (const e of consumables) {
    const dt = (e.purchaseDate || e.createdAt || '').slice(0, 7);
    if (!dt || dt.length < 7) continue;
    byMonth.set(dt, (byMonth.get(dt) || 0) + (Number(e.totalPrice) || Number(e.totalAmount) || 0));
  }
  if (byMonth.size === 0) return 0;
  const recent = Array.from(byMonth.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 3)
    .map(([, val]) => val);
  return Math.round(recent.reduce((a, b) => a + b, 0) / recent.length);
}

export function getAverageClientMonthlyValue(clients: Client[]): number {
  const active = clients.filter((c) => c.status === 'active');
  if (active.length === 0) return 0;
  const total = active.reduce((s, c) => s + getClientMonthlyBaseAmount(c), 0);
  return Math.max(0, Math.round(total / active.length));
}

function formatAedShort(n: number): string {
  return `${Math.round(n).toLocaleString()} AED`;
}

/**
 * Calculates whether a specific financial obligation can be covered based on
 * exact upcoming & overdue invoices, scheduled salary pay days, estimated
 * operating expenses, and higher-priority earlier obligations occurring before
 * the obligation's due date.
 */
export function calculateObligationDateWindowReadiness(
  obligation: FinancialObligation,
  allObligations: FinancialObligation[],
  clients: Client[],
  billingRecords: BillingRecord[],
  consumables: ConsumableExpense[],
  userProfiles: UserProfile[],
  referenceDate: Date = new Date()
): ObligationWindowReadiness {
  const today = startOfDay(referenceDate);
  const due = parseIsoDateLocal(obligation.dueDate) || today;
  const msPerDay = 1000 * 60 * 60 * 24;
  const daysUntilDue = Math.round((due.getTime() - today.getTime()) / msPerDay);
  const isOverdue = daysUntilDue < 0;
  const amount = Math.max(0, Number(obligation.amount) || 0);
  const savedAmount = Math.min(amount, Math.max(0, Number(obligation.savedAmount) || 0));
  const remainingNeeded = Math.max(0, amount - savedAmount);
  const isAlreadyFunded = obligation.status === 'funded' || obligation.status === 'paid' || remainingNeeded <= 0;
  const isInReminderWindow = obligation.status !== 'paid' && daysUntilDue >= 0 && daysUntilDue <= 7;

  const avgMonthlyOperatingExpenses = getAverageMonthlyExpenses(consumables);
  const avgClientValue = getAverageClientMonthlyValue(clients) || 500;

  // 1. Existing unpaid/partially-paid invoices due on or before obligation due date
  const overdueInvoices: ProjectedInvoiceItem[] = [];
  const upcomingExistingInvoices: ProjectedInvoiceItem[] = [];
  const invoicedClientMonthKeys = new Set<string>();

  for (const r of billingRecords) {
    const invDate = parseIsoDateLocal(r.dueDate) || parseIsoDateLocal(r.invoiceDate) || parseIsoDateLocal(r.createdAt);
    if (invDate && r.clientId) {
      invoicedClientMonthKeys.add(
        `${r.clientId}::${invDate.getFullYear()}-${String(invDate.getMonth() + 1).padStart(2, '0')}`
      );
    }

    const status = (r.status || '').toLowerCase();
    if (status === 'paid') continue;
    const balance = Math.round(((Number(r.amountDue) || 0) - (Number(r.amountPaid) || 0)) * 100) / 100;
    if (balance <= 0.01) continue;
    if (!invDate) continue;

    if (invDate.getTime() < today.getTime()) {
      overdueInvoices.push({
        clientId: r.clientId || '',
        clientName: r.clientName || 'Client',
        dueDate: toIsoDate(invDate),
        amount: balance,
        source: 'overdue',
        labelEn: `Overdue invoice (${toIsoDate(invDate)})`,
        labelAr: `فاتورة متأخرة (${toIsoDate(invDate)})`,
      });
    } else if (invDate.getTime() <= due.getTime()) {
      upcomingExistingInvoices.push({
        clientId: r.clientId || '',
        clientName: r.clientName || 'Client',
        dueDate: toIsoDate(invDate),
        amount: balance,
        source: 'upcoming_invoice',
        labelEn: `Issued invoice due ${toIsoDate(invDate)}`,
        labelAr: `فاتورة صادرة تستحق ${toIsoDate(invDate)}`,
      });
    }
  }

  // 2. Projected future cycle invoices from active clients (avoid double-counting already invoiced months)
  const projectedFutureInvoices: ProjectedInvoiceItem[] = [];
  const activeClients = clients.filter((c) => c.status === 'active');

  if (due.getTime() >= today.getTime()) {
    const startMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    const endMonth = new Date(due.getFullYear(), due.getMonth(), 1);
    const cursor = new Date(startMonth);

    let guard = 0;
    while (cursor.getTime() <= endMonth.getTime() && guard < 36) {
      guard++;
      const y = cursor.getFullYear();
      const m = cursor.getMonth();
      const monthKey = `${y}-${String(m + 1).padStart(2, '0')}`;
      const maxDayInMonth = getDaysInMonth(y, m);

      for (const client of activeClients) {
        const cid = client.id || '';
        if (cid && invoicedClientMonthKeys.has(`${cid}::${monthKey}`)) {
          continue; // Already billed for this month
        }
        const sched = getClientInvoiceScheduleForMonth(client, cursor);
        if (!sched.isDue || sched.cycleAmount <= 0) continue;

        const { end: dueDayRaw } = getClientPaymentPeriodNumbers(client);
        const safeDay = Math.min(maxDayInMonth, Math.max(1, dueDayRaw >= 99 ? 10 : dueDayRaw));
        const projDate = new Date(y, m, safeDay);

        if (projDate.getTime() >= today.getTime() && projDate.getTime() <= due.getTime()) {
          projectedFutureInvoices.push({
            clientId: cid,
            clientName: client.name,
            dueDate: toIsoDate(projDate),
            amount: sched.cycleAmount,
            source: 'projected_cycle',
            labelEn: `${sched.cycleLabelEn} cycle (${toIsoDate(projDate)})`,
            labelAr: `دورة ${sched.cycleLabelAr} (${toIsoDate(projDate)})`,
          });
        }
      }

      cursor.setMonth(cursor.getMonth() + 1);
    }
  }

  overdueInvoices.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  upcomingExistingInvoices.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  projectedFutureInvoices.sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const overdueTotal = Math.round(overdueInvoices.reduce((s, x) => s + x.amount, 0));
  const upcomingExistingTotal = Math.round(upcomingExistingInvoices.reduce((s, x) => s + x.amount, 0));
  const projectedTotal = Math.round(projectedFutureInvoices.reduce((s, x) => s + x.amount, 0));
  const totalInvoicesBeforeDue = overdueTotal + upcomingExistingTotal + projectedTotal;

  // 3. Scheduled employee salaries on exact pay dates falling in [today, dueDate]
  const salariesBeforeDue: ScheduledSalaryItem[] = [];
  const activePayroll = userProfiles.filter(
    (p) => p.salaryActive !== false && Number(p.monthlySalary) > 0
  );

  if (due.getTime() >= today.getTime() && activePayroll.length > 0) {
    const cursor = new Date(today.getFullYear(), today.getMonth(), 1);
    const endMonth = new Date(due.getFullYear(), due.getMonth(), 1);
    let guard = 0;

    while (cursor.getTime() <= endMonth.getTime() && guard < 36) {
      guard++;
      const y = cursor.getFullYear();
      const m = cursor.getMonth();
      const maxDayInMonth = getDaysInMonth(y, m);

      for (const emp of activePayroll) {
        const payDay = Math.min(maxDayInMonth, Math.max(1, Number(emp.salaryPayDay) || 1));
        const payDate = new Date(y, m, payDay);
        if (payDate.getTime() >= today.getTime() && payDate.getTime() <= due.getTime()) {
          salariesBeforeDue.push({
            employeeId: emp.id,
            employeeName: emp.name,
            role: emp.role,
            payDate: toIsoDate(payDate),
            amount: Math.round(Number(emp.monthlySalary) || 0),
          });
        }
      }
      cursor.setMonth(cursor.getMonth() + 1);
    }
  }
  salariesBeforeDue.sort((a, b) => a.payDate.localeCompare(b.payDate));
  const totalSalariesBeforeDue = Math.round(salariesBeforeDue.reduce((s, x) => s + x.amount, 0));

  // 4. Prorated operating expenses between today and dueDate
  const futureDays = Math.max(0, daysUntilDue);
  const estimatedExpensesBeforeDue =
    futureDays > 0 ? Math.round(avgMonthlyOperatingExpenses * (futureDays / 30.4375)) : 0;

  // 5. Earlier unpaid obligations (same or earlier due date with higher priority)
  const earlierObligations = allObligations
    .filter((o) => {
      if (o.status === 'paid' || o.id === obligation.id) return false;
      const oDue = o.dueDate || '';
      const myDue = obligation.dueDate || '';
      if (oDue < myDue) return true;
      if (oDue === myDue) {
        const oRank = PRIORITY_RANK[o.priority] ?? 2;
        const myRank = PRIORITY_RANK[obligation.priority] ?? 2;
        if (oRank < myRank) return true;
        if (oRank === myRank && (o.id || '') < (obligation.id || '')) return true;
      }
      return false;
    })
    .map((o) => ({
      id: o.id || '',
      title: o.title,
      dueDate: o.dueDate,
      remaining: Math.max(0, (Number(o.amount) || 0) - Math.max(0, Number(o.savedAmount) || 0)),
      priority: o.priority,
    }))
    .filter((o) => o.remaining > 0)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const earlierObligationsRemaining = Math.round(
    earlierObligations.reduce((s, x) => s + x.remaining, 0)
  );

  // 6. Net Coverage Verdict
  const availableBeforeObligation = Math.round(
    savedAmount +
      totalInvoicesBeforeDue -
      totalSalariesBeforeDue -
      estimatedExpensesBeforeDue -
      earlierObligationsRemaining
  );
  const surplusOrShortfall = isAlreadyFunded
    ? Math.max(0, availableBeforeObligation - amount)
    : availableBeforeObligation - amount;
  const canCover = isAlreadyFunded || surplusOrShortfall >= 0;
  const shortfall = canCover ? 0 : Math.abs(surplusOrShortfall);

  const safeDays = Math.max(1, daysUntilDue);
  const weeklyTarget = Math.ceil(shortfall / Math.max(1, safeDays / 7));
  const dailyTarget = Math.ceil(shortfall / safeDays);

  // 7. Action Plan when NOT possible (or reminder note when tight)
  const actions: ReadinessActionItem[] = [];

  if (!canCover) {
    // Action 1: Collect overdue invoices immediately
    if (overdueTotal > 0) {
      const topNames = overdueInvoices
        .slice(0, 3)
        .map((i) => `${i.clientName} (${Math.round(i.amount).toLocaleString()})`)
        .join(', ');
      actions.push({
        id: 'chase_overdue',
        priority: 'critical',
        titleEn: `Chase ${overdueInvoices.length} overdue invoice(s) right away`,
        titleAr: `تحصيل ${overdueInvoices.length} فاتورة متأخرة فوراً`,
        detailEn: `Collecting ${formatAedShort(overdueTotal)} from overdue bills (${topNames}${overdueInvoices.length > 3 ? '...' : ''}) immediately closes part of the gap.`,
        detailAr: `تحصيل ${formatAedShort(overdueTotal)} من الفواتير المتأخرة (${topNames}${overdueInvoices.length > 3 ? '...' : ''}) يقلّص العجز مباشرة.`,
        amountImpact: overdueTotal,
      });
    }

    // Action 2: Weekly / daily cash target
    actions.push({
      id: 'daily_target',
      priority: 'critical',
      titleEn: `Bridge ${formatAedShort(shortfall)} before ${obligation.dueDate}`,
      titleAr: `تغطية عجز ${formatAedShort(shortfall)} قبل ${obligation.dueDate}`,
      detailEn:
        daysUntilDue <= 0
          ? `This obligation is due now. Secure ${formatAedShort(shortfall)} via emergency collection, advance payment discount, or short-term payment split.`
          : `You need an extra ${formatAedShort(weeklyTarget)}/week (${formatAedShort(dailyTarget)}/day) in collections or savings over the next ${daysUntilDue} day(s).`,
      detailAr:
        daysUntilDue <= 0
          ? `هذا الالتزام مستحق الآن. وفّر ${formatAedShort(shortfall)} عبر تحصيل عاجل أو دفعة مقدمة أو تقسيط مؤقت.`
          : `تحتاج إضافياً إلى ${formatAedShort(weeklyTarget)}/أسبوع (${formatAedShort(dailyTarget)}/يوم) خلال ${daysUntilDue} يوم متبقٍ.`,
      amountImpact: shortfall,
    });

    // Action 3: Early-payment incentive for upcoming / quarterly clients
    if (projectedTotal > 0 || upcomingExistingTotal > 0) {
      actions.push({
        id: 'early_payment',
        priority: 'high',
        titleEn: 'Request early payment or 6-month renewal upfront',
        titleAr: 'اطلب سداد مبكر أو تجديد نصف سنوي مقدماً',
        detailEn: `Offer a small 3–5% early-settlement discount to reliable clients so upcoming revenue arrives before ${obligation.dueDate}.`,
        detailAr: `قدّم خصماً بسيطاً (3-5%) للعملاء الملتزمين لتقديم موعد الدفع قبل ${obligation.dueDate}.`,
      });
    }

    // Action 4: New clients / extra cleanings
    const newClientsNeeded = Math.max(1, Math.ceil(shortfall / avgClientValue));
    actions.push({
      id: 'new_revenue',
      priority: 'high',
      titleEn: `Add ${newClientsNeeded} new contract(s) or sell one-off jobs`,
      titleAr: `أضف ${newClientsNeeded} عقد جديد أو خدمات إضافية`,
      detailEn: `At your avg. monthly contract value (${formatAedShort(avgClientValue)}), ${newClientsNeeded} new monthly client(s) or equivalent one-off grease trap jobs cover the ${formatAedShort(shortfall)} gap.`,
      detailAr: `بناءً على متوسط العقد الشهري (${formatAedShort(avgClientValue)})، إضافة ${newClientsNeeded} عملاء أو خدمات فورية تغطي عجز ${formatAedShort(shortfall)}.`,
      amountImpact: shortfall,
    });

    // Action 5: Cut operating expenses
    if (estimatedExpensesBeforeDue > 0) {
      const cutAmt = Math.min(Math.round(estimatedExpensesBeforeDue * 0.35), shortfall);
      const cutPct = Math.round((cutAmt / estimatedExpensesBeforeDue) * 100);
      actions.push({
        id: 'trim_expenses',
        priority: 'medium',
        titleEn: `Trim non-essential purchases by ~${cutPct}% (${formatAedShort(cutAmt)})`,
        titleAr: `خفض المشتريات غير الضرورية بنسبة ~${cutPct}% (${formatAedShort(cutAmt)})`,
        detailEn: `Pause non-urgent consumables/equipment spend before ${obligation.dueDate} to free up cash while keeping field visits running.`,
        detailAr: `أجّل المشتريات غير العاجلة قبل ${obligation.dueDate} لتوفير السيولة مع استمرار الزيارات.`,
        amountImpact: cutAmt,
      });
    }

    // Action 6: Defer lower-priority obligation or split payment
    const deferrable = earlierObligations.filter((e) => e.priority === 'low' || e.priority === 'medium');
    actions.push({
      id: 'negotiate_split',
      priority: 'medium',
      titleEn:
        deferrable.length > 0
          ? `Defer "${deferrable[0].title}" or request installment split`
          : 'Negotiate split payment / extension with vendor',
      titleAr:
        deferrable.length > 0
          ? `أجّل "${deferrable[0].title}" أو اطلب تقسيط الدفعة`
          : 'تفاوض لتقسيط المبلغ أو تمديد المهلة',
      detailEn:
        deferrable.length > 0
          ? `Rescheduling "${deferrable[0].title}" (${formatAedShort(deferrable[0].remaining)}) frees cash for higher-priority "${obligation.title}".`
          : `Requesting 2–3 installments reduces the immediate hit to ${formatAedShort(Math.ceil(remainingNeeded / 2))}–${formatAedShort(Math.ceil(remainingNeeded / 3))}.`,
      detailAr:
        deferrable.length > 0
          ? `تأجيل "${deferrable[0].title}" (${formatAedShort(deferrable[0].remaining)}) يوفر سيولة للالتزام الأعلى أولوية "${obligation.title}".`
          : `تقسيط المبلغ على دفعتين أو 3 يخفف الضغط الفوري إلى ${formatAedShort(Math.ceil(remainingNeeded / 2))}–${formatAedShort(Math.ceil(remainingNeeded / 3))}.`,
    });
  }

  return {
    obligationId: obligation.id || '',
    dueDate: obligation.dueDate,
    daysUntilDue,
    isOverdue,
    isInReminderWindow,
    isAlreadyFunded,
    amount,
    savedAmount,
    remainingNeeded,
    overdueInvoices,
    overdueTotal,
    upcomingExistingInvoices,
    upcomingExistingTotal,
    projectedFutureInvoices,
    projectedTotal,
    totalInvoicesBeforeDue,
    salariesBeforeDue,
    totalSalariesBeforeDue,
    avgMonthlyOperatingExpenses,
    estimatedExpensesBeforeDue,
    earlierObligations,
    earlierObligationsRemaining,
    availableBeforeObligation,
    surplusOrShortfall,
    canCover,
    shortfall,
    weeklyTarget,
    dailyTarget,
    actions,
  };
}

export interface ProfitAdvisorResult {
  dueRevenue: number;
  operatingExpenses: number;
  payroll: number;
  obligationCut: number;
  coreExpenses: number; // operatingExpenses + payroll
  totalExpensesWithCuts: number; // core + obligationCut
  netProfit: number; // dueRevenue - coreExpenses
  freeProfit: number; // dueRevenue - totalExpensesWithCuts
  targetProfit: number;
  isLosingMoney: boolean;
  isBelowTarget: boolean;
  breakEvenGap: number;
  targetGap: number;
  avgClientMonthlyValue: number;
  clientsToBreakEven: number;
  clientsToTarget: number;
  priceIncreasePctForTarget: number;
  overdueTotal: number;
  overdueCount: number;
  topOverdueNames: string[];
  advice: ReadinessActionItem[];
}

export function calculateProfitAdvisor(params: {
  dueRevenue: number;
  operatingExpenses: number;
  payroll: number;
  obligationCut: number;
  targetProfit: number;
  clients: Client[];
  billingRecords: BillingRecord[];
}): ProfitAdvisorResult {
  const { dueRevenue, operatingExpenses, payroll, obligationCut, targetProfit, clients, billingRecords } = params;
  const coreExpenses = Math.round(operatingExpenses + payroll);
  const totalExpensesWithCuts = Math.round(coreExpenses + obligationCut);
  const netProfit = Math.round(dueRevenue - coreExpenses);
  const freeProfit = Math.round(dueRevenue - totalExpensesWithCuts);

  const isLosingMoney = netProfit < 0;
  const breakEvenGap = Math.max(0, coreExpenses - dueRevenue);
  const safeTarget = Math.max(0, Number(targetProfit) || 0);
  const targetGap = Math.max(0, safeTarget - freeProfit);
  const isBelowTarget = targetGap > 0;

  const avgClientMonthlyValue = getAverageClientMonthlyValue(clients) || 500;
  const clientsToBreakEven = breakEvenGap > 0 ? Math.ceil(breakEvenGap / avgClientMonthlyValue) : 0;
  const clientsToTarget = targetGap > 0 ? Math.ceil(targetGap / avgClientMonthlyValue) : 0;
  const priceIncreasePctForTarget =
    dueRevenue > 0 && targetGap > 0 ? Math.ceil((targetGap / dueRevenue) * 100) : 0;

  const today = startOfDay(new Date());
  const overdueRecords = billingRecords.filter((r) => {
    if ((r.status || '').toLowerCase() === 'paid') return false;
    const bal = (Number(r.amountDue) || 0) - (Number(r.amountPaid) || 0);
    if (bal <= 0.01) return false;
    const d = parseIsoDateLocal(r.dueDate);
    return (d && d.getTime() < today.getTime()) || (r.status || '').toLowerCase() === 'late';
  });
  const overdueTotal = Math.round(
    overdueRecords.reduce((s, r) => s + ((Number(r.amountDue) || 0) - (Number(r.amountPaid) || 0)), 0)
  );
  const topOverdueNames = overdueRecords.slice(0, 3).map((r) => r.clientName || 'Client');

  const advice: ReadinessActionItem[] = [];

  if (isLosingMoney) {
    advice.push({
      id: 'cover_loss',
      priority: 'critical',
      titleEn: `Revenue is ${formatAedShort(breakEvenGap)} below core expenses`,
      titleAr: `الإيراد أقل من المصروفات والرواتب بـ ${formatAedShort(breakEvenGap)}`,
      detailEn: `You need ${formatAedShort(breakEvenGap)} more this month just to break even (before saving for future obligations).`,
      detailAr: `تحتاج ${formatAedShort(breakEvenGap)} إضافية هذا الشهر فقط للوصول لنقطة التعادل قبل استقطاع الالتزامات.`,
      amountImpact: breakEvenGap,
    });
  }

  if (overdueTotal > 0 && (isLosingMoney || isBelowTarget)) {
    advice.push({
      id: 'collect_overdue',
      priority: 'critical',
      titleEn: `Collect ${formatAedShort(overdueTotal)} in overdue invoices (${overdueRecords.length})`,
      titleAr: `تحصيل ${formatAedShort(overdueTotal)} من فواتير متأخرة (${overdueRecords.length})`,
      detailEn: `Immediate collection priority: ${topOverdueNames.join(', ')}${overdueRecords.length > 3 ? '...' : ''}. This injects cash without adding any new costs.`,
      detailAr: `أولوية التحصيل الفوري: ${topOverdueNames.join(', ')}${overdueRecords.length > 3 ? '...' : ''}. هذه أسرع طريقة لزيادة السيولة دون مصاريف إضافية.`,
      amountImpact: overdueTotal,
    });
  }

  if (targetGap > 0) {
    advice.push({
      id: 'add_clients',
      priority: 'high',
      titleEn: `Add ${clientsToTarget} active monthly client(s) to hit target profit`,
      titleAr: `أضف ${clientsToTarget} عميل شهري للوصول للربح المستهدف`,
      detailEn: `Based on your average monthly contract (${formatAedShort(avgClientMonthlyValue)}/client), adding ${clientsToTarget} client(s) generates ~${formatAedShort(clientsToTarget * avgClientMonthlyValue)}/mo.`,
      detailAr: `بناءً على متوسط العقد الشهري (${formatAedShort(avgClientMonthlyValue)}/عميل)، إضافة ${clientsToTarget} عملاء تولّد ~${formatAedShort(clientsToTarget * avgClientMonthlyValue)} شهرياً.`,
      amountImpact: clientsToTarget * avgClientMonthlyValue,
    });

    if (priceIncreasePctForTarget > 0 && priceIncreasePctForTarget <= 35) {
      advice.push({
        id: 'price_adjust',
        priority: 'medium',
        titleEn: `Or adjust contract rates by +${priceIncreasePctForTarget}% on renewals`,
        titleAr: `أو رفع أسعار العقود بنسبة +${priceIncreasePctForTarget}% عند التجديد`,
        detailEn: `A modest +${priceIncreasePctForTarget}% renewal adjustment closes the ${formatAedShort(targetGap)} gap with your existing customer base.`,
        detailAr: `زيادة +${priceIncreasePctForTarget}% عند تجديد العقود تغطي الفجوة البالغة ${formatAedShort(targetGap)} من نفس عدد العملاء.`,
        amountImpact: targetGap,
      });
    }

    if (operatingExpenses > 0) {
      const saveTarget = Math.min(Math.round(operatingExpenses * 0.25), targetGap);
      if (saveTarget > 0) {
        const pct = Math.round((saveTarget / operatingExpenses) * 100);
        advice.push({
          id: 'cut_opex',
          priority: 'medium',
          titleEn: `Reduce operating expenses by ${pct}% (${formatAedShort(saveTarget)}/mo)`,
          titleAr: `تقليل المصروفات التشغيلية بنسبة ${pct}% (${formatAedShort(saveTarget)}/شهر)`,
          detailEn: `Audit consumables, fuel routes, and bulk vendor pricing to reclaim ${formatAedShort(saveTarget)} every month.`,
          detailAr: `مراجعة المشتريات ومسارات الوقود وأسعار الموردين توفّر ${formatAedShort(saveTarget)} شهرياً.`,
          amountImpact: saveTarget,
        });
      }
    }

    if (isLosingMoney && obligationCut > 0) {
      advice.push({
        id: 'rebalance_obligations',
        priority: 'medium',
        titleEn: `Temporarily lower monthly obligation cut (${formatAedShort(obligationCut)})`,
        titleAr: `إعادة جدولة استقطاع الالتزامات مؤقتاً (${formatAedShort(obligationCut)})`,
        detailEn: `Focus on breaking even first, then restore reserves or split upcoming vendor payments into installments.`,
        detailAr: `ركّز على نقطة التعادل أولاً ثم أعد بناء الاحتياطي أو قسّم الدفعات القادمة.`,
      });
    }
  } else {
    advice.push({
      id: 'target_hit',
      priority: 'medium',
      titleEn: `Target profit achieved (+${formatAedShort(freeProfit - safeTarget)} cushion)`,
      titleAr: `تم تحقيق الربح المستهدف (فائض +${formatAedShort(freeProfit - safeTarget)})`,
      detailEn: `Revenue covers expenses, payroll, obligation reserves, and your ${formatAedShort(safeTarget)} profit goal. Consider moving surplus into upcoming obligation reserves.`,
      detailAr: `الإيرادات تغطي المصروفات والرواتب والالتزامات وهدف الربح (${formatAedShort(safeTarget)}). يُنصح بتحويل الفائض لاحتياطي الالتزامات.`,
    });
  }

  return {
    dueRevenue,
    operatingExpenses,
    payroll,
    obligationCut,
    coreExpenses,
    totalExpensesWithCuts,
    netProfit,
    freeProfit,
    targetProfit: safeTarget,
    isLosingMoney,
    isBelowTarget,
    breakEvenGap,
    targetGap,
    avgClientMonthlyValue,
    clientsToBreakEven,
    clientsToTarget,
    priceIncreasePctForTarget,
    overdueTotal,
    overdueCount: overdueRecords.length,
    topOverdueNames,
    advice,
  };
}
