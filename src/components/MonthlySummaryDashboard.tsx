import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Route,
  ClipboardList,
  CreditCard,
  History,
  CheckSquare,
  ArrowUpRight,
  Lock,
  ShieldCheck,
  Calendar,
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  CheckCircle2,
  Lightbulb,
  Target,
  Save,
} from 'lucide-react';
import {
  BillingRecord,
  Client,
  ConsumableExpense,
  DailyTask,
  FinancialObligation,
  Lead,
  OffDay,
  ServiceLog,
  UserProfile,
} from '../types';
import { WorkspaceId } from '../utils/workspaceConfig';
import {
  db,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  onSnapshot,
  limit,
  query,
} from '../firebase';
import { cachedFetch } from '../utils/fastReadCache';
import { getExpectedMonthlyCashRevenue } from '../utils/paymentScheduleUtils';
import { calculateProfitAdvisor } from '../utils/financialReadinessUtils';
import DashboardStats from './DashboardStats';
import SkeuoDialGauge from './SkeuoDialGauge';

interface MonthlySummaryDashboardProps {
  clients: Client[];
  serviceLogs: ServiceLog[];
  billingRecords: BillingRecord[];
  offDays: OffDay[];
  dailyTasks: DailyTask[];
  currentUser: UserProfile;
  userProfiles?: UserProfile[];
  language: 'en' | 'ar';
  onNavigateWorkspace: (workspaceId: WorkspaceId) => void;
}

function getMonthKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export default function MonthlySummaryDashboard({
  clients,
  serviceLogs,
  billingRecords,
  offDays,
  dailyTasks,
  currentUser,
  userProfiles = [],
  language,
  onNavigateWorkspace,
}: MonthlySummaryDashboardProps) {
  const isAr = language === 'ar';
  const role = (currentUser?.role || '').toLowerCase();
  const email = (currentUser?.email || '').toLowerCase();
  const isStrictOwner =
    role === 'owner' ||
    email.includes('itzjustahmed@gmail.com') ||
    email.includes('itsjustahmed@gmail.com');

  const [selectedDate, setSelectedDate] = useState<Date>(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  const [leads, setLeads] = useState<Lead[]>([]);
  const [expenses, setExpenses] = useState<ConsumableExpense[]>([]);
  const [obligations, setObligations] = useState<FinancialObligation[]>([]);
  const [targetMonthlyProfit, setTargetMonthlyProfit] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('wingi_target_monthly_profit');
      const n = saved ? Number(saved) : 15000;
      return isFinite(n) && n >= 0 ? n : 15000;
    } catch {
      return 15000;
    }
  });
  const [targetDraft, setTargetDraft] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('wingi_target_monthly_profit');
      const n = saved ? Number(saved) : 15000;
      return String(isFinite(n) && n >= 0 ? n : 15000);
    } catch {
      return '15000';
    }
  });
  const [savingTarget, setSavingTarget] = useState(false);
  const [targetSavedMsg, setTargetSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isStrictOwner) return;
    let active = true;
    const loadOptionalData = async () => {
      const [leadsRes, expRes, targetRes] = await Promise.allSettled([
        cachedFetch(
          'summary:leads:200',
          async () => {
            const snap = await getDocs(query(collection(db, 'leads'), limit(200)));
            return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Lead) }));
          },
          120_000
        ),
        cachedFetch(
          'summary:consumables:200',
          async () => {
            const snap = await getDocs(query(collection(db, 'consumables'), limit(200)));
            return snap.docs.map((d) => ({ id: d.id, ...(d.data() as ConsumableExpense) }));
          },
          120_000
        ),
        getDoc(doc(db, 'app_settings', 'finance_targets')),
      ]);
      if (!active) return;
      if (leadsRes.status === 'fulfilled') setLeads(leadsRes.value);
      if (expRes.status === 'fulfilled') setExpenses(expRes.value);
      if (targetRes.status === 'fulfilled' && targetRes.value.exists()) {
        const val = Number((targetRes.value.data() as any)?.targetMonthlyProfit);
        if (isFinite(val) && val >= 0) {
          setTargetMonthlyProfit(val);
          setTargetDraft(String(val));
          try {
            localStorage.setItem('wingi_target_monthly_profit', String(val));
          } catch {
            // ignore storage errors
          }
        }
      }
    };
    void loadOptionalData();

    const unsubObl = onSnapshot(
      query(collection(db, 'financial_obligations'), limit(200)),
      (snap: any) => {
        if (!active) return;
        const list: FinancialObligation[] = snap.docs.map((d: any) => ({
          id: d.id,
          ...(d.data() as Omit<FinancialObligation, 'id'>),
        }));
        setObligations(list);
      },
      (err: any) => {
        console.error('MonthlySummary financial_obligations listener error:', err);
      }
    );

    return () => {
      active = false;
      unsubObl();
    };
  }, [isStrictOwner]);

  const handleSaveTargetProfit = async (overrideValue?: number) => {
    const raw = overrideValue !== undefined ? overrideValue : Number(targetDraft);
    const clean = isFinite(raw) && raw >= 0 ? Math.round(raw) : 0;
    setTargetMonthlyProfit(clean);
    setTargetDraft(String(clean));
    try {
      localStorage.setItem('wingi_target_monthly_profit', String(clean));
    } catch {
      // ignore
    }
    setSavingTarget(true);
    try {
      await setDoc(
        doc(db, 'app_settings', 'finance_targets'),
        {
          targetMonthlyProfit: clean,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      setTargetSavedMsg(isAr ? 'تم حفظ الهدف' : 'Target saved');
    } catch (err) {
      console.error('Failed to save target monthly profit:', err);
      setTargetSavedMsg(isAr ? 'حُفظ محلياً' : 'Saved locally');
    } finally {
      setSavingTarget(false);
      window.setTimeout(() => setTargetSavedMsg(null), 2500);
    }
  };

  const monthKey = getMonthKey(selectedDate);
  const monthLabel = selectedDate.toLocaleDateString(isAr ? 'ar-AE' : 'en-US', {
    month: 'long',
    year: 'numeric',
  });
  const isCurrentMonth = monthKey === getMonthKey(new Date());
  const todayStr = new Date().toISOString().slice(0, 10);

  const shiftMonth = (delta: number) => {
    setSelectedDate((prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1));
  };

  const summary = useMemo(() => {
    const inMonth = (dateStr?: string) => Boolean(dateStr && dateStr.startsWith(monthKey));
    const prevDate = new Date(selectedDate.getFullYear(), selectedDate.getMonth() - 1, 1);
    const prevMonthKey = getMonthKey(prevDate);
    const inPrevMonth = (dateStr?: string) => Boolean(dateStr && dateStr.startsWith(prevMonthKey));

    // 1. Schedule & Field Ops
    const monthLogs = serviceLogs.filter((l) => inMonth(l.originalDate));
    const visitsDone = monthLogs.filter((l) => l.status === 'done').length;
    const visitsCancelled = monthLogs.filter((l) => l.status === 'cancelled').length;
    const visitsRescheduled = monthLogs.filter((l) => l.status === 'rescheduled').length;
    const uniqueVisitedClients = new Set(
      monthLogs.filter((l) => l.status === 'done').map((l) => l.clientId)
    ).size;
    const opsCompletionRate =
      monthLogs.length > 0 ? Math.round((visitsDone / monthLogs.length) * 100) : 0;
    const monthOffDays = offDays.filter((d) => inMonth(d.date)).length;

    // 2. Clients & Sales
    const activeClients = clients.filter((c) => c.status === 'active').length;
    const startedThisMonth = clients.filter((c) => inMonth(c.startDate)).length;
    const expiringThisMonth = clients.filter((c) => inMonth(c.endDate)).length;
    const monthLeadsCount = leads.filter((l) => inMonth(l.createdAt)).length;
    const wonLeads = leads.filter((l) => l.status === 'won').length;
    const activeRetentionRate =
      clients.length > 0 ? Math.round((activeClients / clients.length) * 100) : 0;

    // 3. Records & Audit
    const doneLogs = monthLogs.filter((l) => l.status === 'done');
    const signedVisits = doneLogs.filter((l) => l.isSigned || Boolean(l.clientSignature)).length;
    const photoProofVisits = doneLogs.filter(
      (l) =>
        Boolean(l.beforePicture) ||
        Boolean(l.afterPicture) ||
        (l.beforeMedia && l.beforeMedia.length > 0) ||
        (l.afterMedia && l.afterMedia.length > 0)
    ).length;
    const auditCoverage =
      doneLogs.length > 0 ? Math.round((photoProofVisits / doneLogs.length) * 100) : 0;
    const issueCount = monthLogs.filter((l) => l.hasIssue).length;

    // 4. Money & Stock
    const monthInvoices = billingRecords.filter(
      (b) => inMonth(b.dueDate) || inMonth(b.invoiceDate) || inMonth(b.paidDate) || inMonth(b.createdAt)
    );
    const totalBilled = Math.round(monthInvoices.reduce((s, b) => s + (Number(b.amountDue) || 0), 0));
    const totalCollected = Math.round(
      monthInvoices.reduce((s, b) => {
        if (b.status === 'paid') return s + (Number(b.amountPaid) || Number(b.amountDue) || 0);
        return s + (Number(b.amountPaid) || 0);
      }, 0)
    );
    const totalPending = Math.max(0, totalBilled - totalCollected);
    const collectionRate =
      totalBilled > 0 ? Math.min(100, Math.round((totalCollected / totalBilled) * 100)) : 0;
    const monthExpenses = Math.round(
      expenses
        .filter((e) => inMonth(e.purchaseDate) || inMonth(e.createdAt))
        .reduce((s, e) => s + (Number(e.totalPrice) || Number(e.totalAmount) || 0), 0)
    );
    const unpaidInvoicesCount = monthInvoices.filter((b) => b.status !== 'paid').length;

    // 5. Daily Tasks
    const monthTasks = dailyTasks.filter((t) => inMonth(t.dueDate) || t.recurringDaily);
    const tasksDone = monthTasks.filter((t) => t.status === 'completed').length;
    const tasksPending = monthTasks.filter((t) => t.status === 'pending').length;
    const tasksOverdue = monthTasks.filter(
      (t) => t.status === 'pending' && !t.recurringDaily && t.dueDate < todayStr
    ).length;
    const tasksUrgent = monthTasks.filter(
      (t) => t.status === 'pending' && (t.priority === 'urgent' || t.priority === 'high')
    ).length;
    const tasksCompletionRate =
      monthTasks.length > 0 ? Math.round((tasksDone / monthTasks.length) * 100) : 0;

    // Overall Owner Score
    const scoreParts: number[] = [];
    if (monthLogs.length > 0) scoreParts.push(opsCompletionRate);
    if (clients.length > 0) scoreParts.push(activeRetentionRate);
    if (doneLogs.length > 0) scoreParts.push(auditCoverage);
    if (totalBilled > 0) scoreParts.push(collectionRate);
    if (monthTasks.length > 0) scoreParts.push(tasksCompletionRate);
    const overallScore =
      scoreParts.length > 0
        ? Math.round(scoreParts.reduce((a, b) => a + b, 0) / scoreParts.length)
        : 0;

    // Weekly activity bars
    const weeks = [0, 1, 2, 3, 4].map((wIdx) => {
      const startDay = wIdx * 7 + 1;
      const endDay = wIdx === 4 ? 31 : startDay + 6;
      const inWeek = (dateStr?: string) => {
        if (!dateStr || !dateStr.startsWith(monthKey)) return false;
        const day = parseInt(dateStr.slice(8, 10), 10);
        return day >= startDay && day <= endDay;
      };
      const vCount = doneLogs.filter((l) => inWeek(l.originalDate)).length;
      const tCount = monthTasks.filter((t) => t.status === 'completed' && inWeek(t.dueDate)).length;
      return {
        label: isAr ? `أ${wIdx + 1}` : `Wk ${wIdx + 1}`,
        visits: vCount,
        tasks: tCount,
        total: vCount + tCount,
      };
    });
    const maxWeekTotal = Math.max(1, ...weeks.map((w) => w.total));

    const prevVisitsDone = serviceLogs.filter(
      (l) => inPrevMonth(l.originalDate) && l.status === 'done'
    ).length;
    const prevCollected = Math.round(
      billingRecords
        .filter(
          (b) =>
            inPrevMonth(b.dueDate) ||
            inPrevMonth(b.invoiceDate) ||
            inPrevMonth(b.paidDate) ||
            inPrevMonth(b.createdAt)
        )
        .reduce((s, b) => {
          if (b.status === 'paid') return s + (Number(b.amountPaid) || Number(b.amountDue) || 0);
          return s + (Number(b.amountPaid) || 0);
        }, 0)
    );
    const visitsDeltaPct =
      prevVisitsDone > 0 ? Math.round(((visitsDone - prevVisitsDone) / prevVisitsDone) * 100) : null;
    const collectedDeltaPct =
      prevCollected > 0 ? Math.round(((totalCollected - prevCollected) / prevCollected) * 100) : null;

    return {
      visitsDone,
      visitsCancelled,
      visitsRescheduled,
      uniqueVisitedClients,
      opsCompletionRate,
      monthOffDays,
      activeClients,
      startedThisMonth,
      expiringThisMonth,
      monthLeadsCount,
      wonLeads,
      activeRetentionRate,
      signedVisits,
      photoProofVisits,
      auditCoverage,
      issueCount,
      monthInvoicesCount: monthInvoices.length,
      totalBilled,
      totalCollected,
      totalPending,
      collectionRate,
      monthExpenses,
      unpaidInvoicesCount,
      monthTasksCount: monthTasks.length,
      tasksDone,
      tasksPending,
      tasksOverdue,
      tasksUrgent,
      tasksCompletionRate,
      overallScore,
      weeks,
      maxWeekTotal,
      visitsDeltaPct,
      collectedDeltaPct,
    };
  }, [clients, serviceLogs, billingRecords, offDays, dailyTasks, leads, expenses, monthKey, selectedDate, todayStr, isAr]);

  const profitAnalysis = useMemo(() => {
    const dueSummary = getExpectedMonthlyCashRevenue(clients, selectedDate);
    const dueRevenue = Math.round(dueSummary.totalExpectedCash || 0);
    const payroll = Math.round(
      userProfiles
        .filter((p) => p.salaryActive !== false && Number(p.monthlySalary) > 0)
        .reduce((s, p) => s + (Number(p.monthlySalary) || 0), 0)
    );
    const obligationCut = Math.round(
      obligations
        .filter((o) => o.status !== 'paid' && o.status !== 'funded')
        .reduce((s, o) => {
          const remaining = Math.max(0, (Number(o.amount) || 0) - Math.max(0, Number(o.savedAmount) || 0));
          if (remaining <= 0) return s;
          const parts = (o.dueDate || '').split('-');
          const dueY = parseInt(parts[0], 10);
          const dueM = parseInt(parts[1], 10) - 1;
          const monthsLeft =
            !isNaN(dueY) && !isNaN(dueM)
              ? Math.max(1, (dueY - selectedDate.getFullYear()) * 12 + (dueM - selectedDate.getMonth()) + 1)
              : 1;
          return s + remaining / monthsLeft;
        }, 0)
    );
    const cashBasisNet = Math.round(summary.totalCollected - summary.monthExpenses - payroll);
    const advisor = calculateProfitAdvisor({
      dueRevenue,
      operatingExpenses: summary.monthExpenses,
      payroll,
      obligationCut,
      targetProfit: targetMonthlyProfit,
      clients,
      billingRecords,
    });
    return {
      dueClientsCount: dueSummary.dueClients.length,
      skippedClientsCount: dueSummary.skippedClients.length,
      cashBasisNet,
      advisor,
    };
  }, [clients, billingRecords, obligations, userProfiles, selectedDate, summary.monthExpenses, summary.totalCollected, targetMonthlyProfit]);

  // Strict Owner-only protection inside component as well
  if (!isStrictOwner) {
    return (
      <div className="max-w-md mx-auto my-12 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-white/[0.08] rounded-2xl p-8 text-center space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300 flex items-center justify-center mx-auto">
          <Lock className="w-5 h-5" />
        </div>
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">
          {isAr ? 'لوحة المالك فقط' : 'Owner Access Only'}
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {isAr
            ? 'الملخص الإداري الشهري متاح لحساب المالك فقط.'
            : 'The administrator dashboard and monthly summary are restricted strictly to the owner account.'}
        </p>
      </div>
    );
  }

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="space-y-6 animate-fade-in pb-6">
      {/* Executive Owner Header */}
      <div className="bg-white dark:bg-[#0F172A] border border-slate-200/80 dark:border-white/[0.08] rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-center gap-4 min-w-0">
            <SkeuoDialGauge
              value={summary.overallScore}
              size={82}
              tone={summary.overallScore >= 75 ? 'emerald' : summary.overallScore >= 45 ? 'teal' : 'amber'}
              label={isAr ? 'الأداء' : 'Index'}
            />
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 text-[11px] font-medium text-[#0e9aa1] dark:text-teal-400">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{isAr ? 'لوحة الإدارة · للمالك فقط' : 'Administrator Dashboard · Owner Only'}</span>
              </div>
              <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
                {isAr ? 'الملخص الشهري التنفيذي' : 'Executive Monthly Summary'}
              </h1>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                <span>
                  <strong className="font-semibold text-slate-900 dark:text-white">{summary.visitsDone}</strong>{' '}
                  {isAr ? 'زيارة' : 'visits'}
                </span>
                <span className="text-slate-300 dark:text-slate-700">·</span>
                <span>
                  <strong className="font-semibold text-slate-900 dark:text-white">
                    {summary.tasksDone}/{summary.monthTasksCount}
                  </strong>{' '}
                  {isAr ? 'مهام' : 'tasks'}
                </span>
                <span className="text-slate-300 dark:text-slate-700">·</span>
                <span>
                  <strong className="font-semibold text-slate-900 dark:text-white">
                    {summary.collectionRate}%
                  </strong>{' '}
                  {isAr ? 'تحصيل' : 'collected'}
                </span>
              </div>
            </div>
          </div>

          {/* Month Selector */}
          <div className="flex items-center gap-1.5 shrink-0 self-start lg:self-center">
            <button
              type="button"
              onClick={() => shiftMonth(isAr ? 1 : -1)}
              className="w-9 h-9 rounded-xl bg-white dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/[0.08] flex items-center justify-center transition cursor-pointer"
              aria-label={isAr ? 'الشهر السابق' : 'Previous month'}
            >
              {isAr ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            </button>

            <div className="min-h-[36px] px-3.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.08] flex items-center gap-2">
              <Calendar className="w-3.5 h-3.5 text-[#0e9aa1] dark:text-teal-400 shrink-0" />
              <span className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                {monthLabel}
              </span>
            </div>

            <button
              type="button"
              onClick={() => shiftMonth(isAr ? -1 : 1)}
              className="w-9 h-9 rounded-xl bg-white dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/[0.08] flex items-center justify-center transition cursor-pointer"
              aria-label={isAr ? 'الشهر التالي' : 'Next month'}
            >
              {isAr ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            </button>

            {!isCurrentMonth && (
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  setSelectedDate(new Date(now.getFullYear(), now.getMonth(), 1));
                }}
                className="min-h-[36px] px-3 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-medium cursor-pointer whitespace-nowrap transition hover:opacity-90"
              >
                {isAr ? 'هذا الشهر' : 'Today'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Executive KPI Row — Exclusively on Owner Summary Tab */}
      <DashboardStats
        clients={clients}
        userRole={currentUser?.role}
        dailyTasks={dailyTasks}
        language={language}
      />

      {/* Owner Profit Slot & Target Profit Helper */}
      <div className="bg-white dark:bg-[#0F172A] border border-slate-200/80 dark:border-white/[0.08] rounded-2xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                profitAnalysis.advisor.isLosingMoney
                  ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-800'
                  : profitAnalysis.advisor.isBelowTarget
                    ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800'
                    : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800'
              }`}
            >
              {profitAnalysis.advisor.isLosingMoney ? (
                <TrendingDown className="w-5 h-5" />
              ) : (
                <TrendingUp className="w-5 h-5" />
              )}
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                <span>{isAr ? 'ملخص الربح ومساعد الربح المستهدف' : 'Monthly Profit Summary & Target Helper'}</span>
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide border ${
                    profitAnalysis.advisor.isLosingMoney
                      ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-700'
                      : profitAnalysis.advisor.isBelowTarget
                        ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700'
                        : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
                  }`}
                >
                  {profitAnalysis.advisor.isLosingMoney
                    ? isAr ? 'خسارة تشغيلية' : 'Loss Alert'
                    : profitAnalysis.advisor.isBelowTarget
                      ? isAr ? 'أقل من الهدف' : 'Below Target'
                      : isAr ? 'الهدف محقق' : 'Target Reached'}
                </span>
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isAr
                  ? `يحسب الربح الصافي من العملاء المستحقين هذا الشهر (${profitAnalysis.dueClientsCount} عميل مستحق · ${profitAnalysis.skippedClientsCount} مؤجل/مقدم)`
                  : `Calculated from due client revenue (${profitAnalysis.dueClientsCount} due · ${profitAnalysis.skippedClientsCount} skipped non-monthly/prepaid)`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigateWorkspace('accounting')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-white/[0.06] hover:bg-slate-200 dark:hover:bg-white/[0.1] text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer transition self-start lg:self-center"
          >
            <span>{isAr ? 'فتح المالية والالتزامات' : 'Open Finance & Obligations'}</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Live Profit Calculation Slots */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 tabular-nums">
          <div className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/[0.06] p-3">
            <span className="block text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400">
              {isAr ? 'الإيراد المستحق' : 'Due Revenue'}
            </span>
            <strong className="block text-sm sm:text-base font-bold font-mono text-slate-900 dark:text-white mt-0.5">
              AED {profitAnalysis.advisor.dueRevenue.toLocaleString()}
            </strong>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/[0.06] p-3">
            <span className="block text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400">
              {isAr ? 'المصروفات' : 'Expenses'}
            </span>
            <strong className="block text-sm sm:text-base font-bold font-mono text-amber-600 dark:text-amber-400 mt-0.5">
              -AED {profitAnalysis.advisor.operatingExpenses.toLocaleString()}
            </strong>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/[0.06] p-3">
            <span className="block text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400">
              {isAr ? 'الرواتب' : 'Salaries'}
            </span>
            <strong className="block text-sm sm:text-base font-bold font-mono text-rose-600 dark:text-rose-400 mt-0.5">
              -AED {profitAnalysis.advisor.payroll.toLocaleString()}
            </strong>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/70 dark:border-white/[0.06] p-3">
            <span className="block text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400">
              {isAr ? 'استقطاع الالتزامات' : 'Obligation Cut'}
            </span>
            <strong className="block text-sm sm:text-base font-bold font-mono text-indigo-600 dark:text-indigo-400 mt-0.5">
              -AED {profitAnalysis.advisor.obligationCut.toLocaleString()}
            </strong>
          </div>

          <div className="rounded-xl bg-slate-950 text-white border border-slate-800 p-3">
            <span className="block text-[10px] font-semibold uppercase text-slate-400">
              {isAr ? 'صافي الربح' : 'Net Profit'}
            </span>
            <strong
              className={`block text-sm sm:text-base font-bold font-mono mt-0.5 ${
                profitAnalysis.advisor.netProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {profitAnalysis.advisor.netProfit >= 0 ? '+' : ''}AED {profitAnalysis.advisor.netProfit.toLocaleString()}
            </strong>
          </div>

          <div
            className={`rounded-xl border p-3 ${
              profitAnalysis.advisor.freeProfit >= 0
                ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/70'
                : 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/70'
            }`}
          >
            <span className="block text-[10px] font-semibold uppercase text-slate-600 dark:text-slate-300">
              {isAr ? 'الربح الحر' : 'Free Profit'}
            </span>
            <strong
              className={`block text-sm sm:text-base font-bold font-mono mt-0.5 ${
                profitAnalysis.advisor.freeProfit >= 0
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : 'text-rose-700 dark:text-rose-300'
              }`}
            >
              {profitAnalysis.advisor.freeProfit >= 0 ? '+' : ''}AED {profitAnalysis.advisor.freeProfit.toLocaleString()}
            </strong>
            <span className="block text-[9px] text-slate-500 dark:text-slate-400 mt-0.5">
              {isAr ? `نقدي محصّل: ${profitAnalysis.cashBasisNet.toLocaleString()}` : `Cash net: ${profitAnalysis.cashBasisNet.toLocaleString()}`}
            </span>
          </div>
        </div>

        {/* Interactive Target Profit Input + Advice */}
        <div className="rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/[0.07] p-4 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
              <Target className="w-4 h-4 text-[#0e9aa1] dark:text-teal-400" />
              <span>
                {isAr ? 'ما هو هدف الربح الشهري الذي تريد تحقيقه؟' : 'What is your target monthly profit?'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {[10000, 20000, 35000, 50000].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => void handleSaveTargetProfit(preset)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold font-mono border cursor-pointer transition ${
                    targetMonthlyProfit === preset
                      ? 'bg-[#0e9aa1] text-white border-[#0e9aa1]'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-[#0e9aa1]'
                  }`}
                >
                  {preset / 1000}k
                </button>
              ))}
              <div className="inline-flex items-center gap-1.5">
                <input
                  type="number"
                  min="0"
                  step="500"
                  value={targetDraft}
                  onChange={(e) => setTargetDraft(e.target.value)}
                  className="w-28 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono font-bold text-slate-900 dark:text-white"
                  placeholder="AED"
                />
                <button
                  type="button"
                  disabled={savingTarget}
                  onClick={() => void handleSaveTargetProfit()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isAr ? 'حفظ' : 'Save'}</span>
                </button>
              </div>
              {targetSavedMsg && (
                <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                  {targetSavedMsg}
                </span>
              )}
            </div>
          </div>

          {/* Actionable Status Banner */}
          <div
            className={`rounded-xl px-3 py-2.5 text-xs font-semibold flex items-center gap-2 border ${
              profitAnalysis.advisor.isLosingMoney
                ? 'bg-rose-50 dark:bg-rose-950/35 text-rose-800 dark:text-rose-200 border-rose-200 dark:border-rose-800'
                : profitAnalysis.advisor.isBelowTarget
                  ? 'bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 border-amber-200 dark:border-amber-800'
                  : 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800'
            }`}
          >
            {profitAnalysis.advisor.isLosingMoney || profitAnalysis.advisor.isBelowTarget ? (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            <span>
              {profitAnalysis.advisor.isLosingMoney
                ? isAr
                  ? `تنبيه: الإيراد أقل من المصروفات والرواتب بـ AED ${profitAnalysis.advisor.breakEvenGap.toLocaleString()}. تحتاج إضافياً AED ${profitAnalysis.advisor.targetGap.toLocaleString()} لتحقيق هدف الربح.`
                  : `Alert: Revenue is AED ${profitAnalysis.advisor.breakEvenGap.toLocaleString()} below expenses & payroll. You need AED ${profitAnalysis.advisor.targetGap.toLocaleString()} more to reach your target profit.`
                : profitAnalysis.advisor.isBelowTarget
                  ? isAr
                    ? `أنت رابح لكن أقل من هدف الربح (AED ${profitAnalysis.advisor.targetProfit.toLocaleString()}) بمقدار AED ${profitAnalysis.advisor.targetGap.toLocaleString()}.`
                    : `Profitable, but AED ${profitAnalysis.advisor.targetGap.toLocaleString()} short of your AED ${profitAnalysis.advisor.targetProfit.toLocaleString()} target profit.`
                  : isAr
                    ? `ممتاز! تم تغطية المصروفات والرواتب والالتزامات وتحقيق هدف الربح بفائض AED ${(profitAnalysis.advisor.freeProfit - profitAnalysis.advisor.targetProfit).toLocaleString()}.`
                    : `Great! Expenses, payroll, obligations, and your AED ${profitAnalysis.advisor.targetProfit.toLocaleString()} target profit are fully covered (+AED ${(profitAnalysis.advisor.freeProfit - profitAnalysis.advisor.targetProfit).toLocaleString()} cushion).`}
            </span>
          </div>

          {/* Quantified "What To Do" Recommendations */}
          <div className="space-y-1.5">
            <p className="text-[11px] font-bold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1.5">
              <Lightbulb className="w-3.5 h-3.5 text-amber-500" />
              <span>
                {isAr ? 'ماذا تفعل لتغطية المصاريف والوصول للربح المستهدف:' : 'What to do to cover expenses & reach your target profit:'}
              </span>
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {profitAnalysis.advisor.advice.map((item) => (
                <div
                  key={item.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/70 rounded-xl px-3 py-2.5 flex items-start justify-between gap-2"
                >
                  <div className="space-y-0.5">
                    <p className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          item.priority === 'critical'
                            ? 'bg-rose-500'
                            : item.priority === 'high'
                              ? 'bg-amber-500'
                              : 'bg-emerald-500'
                        }`}
                      />
                      {isAr ? item.titleAr : item.titleEn}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      {isAr ? item.detailAr : item.detailEn}
                    </p>
                  </div>
                  {item.amountImpact ? (
                    <span className="shrink-0 font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                      AED {Math.round(item.amountImpact).toLocaleString()}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Month-over-Month Trends & Urgent Follow-Up Strip */}
      {(summary.visitsDeltaPct !== null ||
        summary.collectedDeltaPct !== null ||
        summary.tasksOverdue > 0 ||
        summary.unpaidInvoicesCount > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 bg-white dark:bg-[#0F172A] border border-slate-200/80 dark:border-white/[0.08] rounded-2xl px-4 py-3">
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            {summary.visitsDeltaPct !== null && (
              <span
                className={`px-2.5 py-1 rounded-lg font-bold border ${
                  summary.visitsDeltaPct >= 0
                    ? 'bg-emerald-50 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-800/60'
                    : 'bg-rose-50 dark:bg-rose-950/35 text-rose-700 dark:text-rose-300 border-rose-200/80 dark:border-rose-800/60'
                }`}
              >
                {summary.visitsDeltaPct >= 0 ? '▲' : '▼'} {Math.abs(summary.visitsDeltaPct)}%{' '}
                {isAr ? 'زيارات عن الشهر الماضي' : 'visits vs last month'}
              </span>
            )}
            {summary.collectedDeltaPct !== null && (
              <span
                className={`px-2.5 py-1 rounded-lg font-bold border ${
                  summary.collectedDeltaPct >= 0
                    ? 'bg-teal-50 dark:bg-teal-950/35 text-teal-700 dark:text-teal-300 border-teal-200/80 dark:border-teal-800/60'
                    : 'bg-amber-50 dark:bg-amber-950/35 text-amber-700 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/60'
                }`}
              >
                {summary.collectedDeltaPct >= 0 ? '▲' : '▼'} {Math.abs(summary.collectedDeltaPct)}%{' '}
                {isAr ? 'تحصيل عن الشهر الماضي' : 'collected vs last month'}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {summary.tasksOverdue > 0 && (
              <button
                type="button"
                onClick={() => onNavigateWorkspace('daily_tasks')}
                className="px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-600 dark:text-rose-300 text-[11px] font-bold flex items-center gap-1 cursor-pointer transition"
              >
                <span>
                  {summary.tasksOverdue}{' '}
                  {isAr ? 'مهام متأخرة' : 'overdue tasks'}
                </span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
            {summary.unpaidInvoicesCount > 0 && (
              <button
                type="button"
                onClick={() => onNavigateWorkspace('accounting')}
                className="px-3 py-1.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/25 text-amber-700 dark:text-amber-300 text-[11px] font-bold flex items-center gap-1 cursor-pointer transition"
              >
                <span>
                  {summary.unpaidInvoicesCount}{' '}
                  {isAr ? 'فواتير غير مدفوعة' : 'unpaid invoices'}
                </span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Department-by-Department Executive Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {/* 1. Schedule & Field Ops */}
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200/80 dark:border-white/[0.08] rounded-2xl p-5 flex flex-col justify-between gap-5 transition-colors hover:border-slate-300 dark:hover:border-white/[0.14]">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <Route className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                  {isAr ? 'الجدول والميدان' : 'Schedule & Field Ops'}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isAr ? 'تنفيذ الزيارات' : 'Visit execution'}
                </p>
              </div>
            </div>
            <SkeuoDialGauge value={summary.opsCompletionRate} size={52} tone="amber" />
          </div>

          <div className="grid grid-cols-3 gap-3 py-3 border-y border-slate-100 dark:border-white/[0.06]">
            <div>
              <p className="text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {summary.visitsDone}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{isAr ? 'مكتمل' : 'Done'}</p>
            </div>
            <div>
              <p className="text-xl font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                {summary.visitsRescheduled}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{isAr ? 'مؤجل' : 'Moved'}</p>
            </div>
            <div>
              <p className="text-xl font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                {summary.visitsCancelled}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{isAr ? 'ملغى' : 'Cancelled'}</p>
            </div>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {isAr
                ? `${summary.uniqueVisitedClients} عميل · ${summary.monthOffDays} إجازة`
                : `${summary.uniqueVisitedClients} clients · ${summary.monthOffDays} off day(s)`}
            </span>
            <button
              type="button"
              onClick={() => onNavigateWorkspace('route_schedule_ops')}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-[#0e9aa1] dark:hover:text-teal-300 transition cursor-pointer"
            >
              <span>{isAr ? 'فتح' : 'Open'}</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 2. Clients & Sales */}
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200/80 dark:border-white/[0.08] rounded-2xl p-5 flex flex-col justify-between gap-5 transition-colors hover:border-slate-300 dark:hover:border-white/[0.14]">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/40 text-[#0e9aa1] dark:text-teal-400 flex items-center justify-center shrink-0">
                <ClipboardList className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                  {isAr ? 'العملاء والمبيعات' : 'Clients & Sales'}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isAr ? 'العقود والفرص' : 'Contracts & pipeline'}
                </p>
              </div>
            </div>
            <SkeuoDialGauge value={summary.activeRetentionRate} size={52} tone="teal" />
          </div>

          <div className="grid grid-cols-3 gap-3 py-3 border-y border-slate-100 dark:border-white/[0.06]">
            <div>
              <p className="text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {summary.activeClients}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{isAr ? 'نشط' : 'Active'}</p>
            </div>
            <div>
              <p className="text-xl font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                {summary.startedThisMonth}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{isAr ? 'جديد' : 'Started'}</p>
            </div>
            <div>
              <p className="text-xl font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                {summary.expiringThisMonth}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{isAr ? 'ينتهي' : 'Expiring'}</p>
            </div>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {isAr
                ? `${summary.monthLeadsCount} فرصة · ${summary.wonLeads} مغلقة`
                : `${summary.monthLeadsCount} new leads · ${summary.wonLeads} won total`}
            </span>
            <button
              type="button"
              onClick={() => onNavigateWorkspace('contracts')}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-[#0e9aa1] dark:hover:text-teal-300 transition cursor-pointer"
            >
              <span>{isAr ? 'فتح' : 'Open'}</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 3. Money & Stock */}
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200/80 dark:border-white/[0.08] rounded-2xl p-5 flex flex-col justify-between gap-5 transition-colors hover:border-slate-300 dark:hover:border-white/[0.14]">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <CreditCard className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                  {isAr ? 'المالية والمخزون' : 'Money & Stock'}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isAr ? 'الفواتير والمصاريف (AED)' : 'Billing & spend (AED)'}
                </p>
              </div>
            </div>
            <SkeuoDialGauge value={summary.collectionRate} size={52} tone="emerald" />
          </div>

          <div className="grid grid-cols-3 gap-3 py-3 border-y border-slate-100 dark:border-white/[0.06]">
            <div className="min-w-0">
              <p className="text-lg font-semibold tabular-nums text-emerald-600 dark:text-emerald-400 truncate">
                {summary.totalCollected.toLocaleString()}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{isAr ? 'محصّل' : 'Paid'}</p>
            </div>
            <div className="min-w-0">
              <p className="text-lg font-semibold tabular-nums text-amber-600 dark:text-amber-400 truncate">
                {summary.totalPending.toLocaleString()}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{isAr ? 'متبقٍ' : 'Due'}</p>
            </div>
            <div className="min-w-0">
              <p className="text-lg font-semibold tabular-nums text-slate-900 dark:text-white truncate">
                {summary.monthExpenses.toLocaleString()}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{isAr ? 'مصاريف' : 'Spend'}</p>
            </div>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {isAr
                ? `${summary.monthInvoicesCount} فاتورة · ${summary.unpaidInvoicesCount} معلقة`
                : `${summary.monthInvoicesCount} invoices · ${summary.unpaidInvoicesCount} unpaid`}
            </span>
            <button
              type="button"
              onClick={() => onNavigateWorkspace('accounting')}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-[#0e9aa1] dark:hover:text-teal-300 transition cursor-pointer"
            >
              <span>{isAr ? 'فتح' : 'Open'}</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 4. Records & Audit */}
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200/80 dark:border-white/[0.08] rounded-2xl p-5 flex flex-col justify-between gap-5 transition-colors hover:border-slate-300 dark:hover:border-white/[0.14]">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/40 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                <History className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                  {isAr ? 'السجلات والتدقيق' : 'Records & Audit'}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isAr ? 'التوثيق بالصور والتوقيع' : 'Proof & signatures'}
                </p>
              </div>
            </div>
            <SkeuoDialGauge value={summary.auditCoverage} size={52} tone="sky" />
          </div>

          <div className="grid grid-cols-3 gap-3 py-3 border-y border-slate-100 dark:border-white/[0.06]">
            <div>
              <p className="text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {summary.photoProofVisits}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{isAr ? 'بالصور' : 'Photos'}</p>
            </div>
            <div>
              <p className="text-xl font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                {summary.signedVisits}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{isAr ? 'موقّع' : 'Signed'}</p>
            </div>
            <div>
              <p className="text-xl font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                {summary.issueCount}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{isAr ? 'ملاحظات' : 'Issues'}</p>
            </div>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {isAr
                ? `${summary.auditCoverage}% نسبة التوثيق`
                : `${summary.auditCoverage}% photo proof coverage`}
            </span>
            <button
              type="button"
              onClick={() => onNavigateWorkspace('archive')}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-[#0e9aa1] dark:hover:text-teal-300 transition cursor-pointer"
            >
              <span>{isAr ? 'فتح' : 'Open'}</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 5. Daily Tasks Summary (Live Connected) */}
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200/80 dark:border-white/[0.08] rounded-2xl p-5 flex flex-col justify-between gap-5 transition-colors hover:border-slate-300 dark:hover:border-white/[0.14]">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <CheckSquare className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                  {isAr ? 'المهام اليومية' : 'Daily Tasks'}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isAr ? 'مزامنة مباشرة' : 'Connected live'}
                </p>
              </div>
            </div>
            <SkeuoDialGauge
              value={summary.tasksCompletionRate}
              size={52}
              tone={summary.tasksOverdue > 0 ? 'rose' : 'emerald'}
            />
          </div>

          <div className="grid grid-cols-3 gap-3 py-3 border-y border-slate-100 dark:border-white/[0.06]">
            <div>
              <p className="text-xl font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                {summary.tasksDone}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{isAr ? 'مكتمل' : 'Done'}</p>
            </div>
            <div>
              <p className="text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
                {summary.tasksPending}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{isAr ? 'متبقٍ' : 'Pending'}</p>
            </div>
            <div>
              <p className="text-xl font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                {summary.tasksOverdue}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{isAr ? 'متأخر' : 'Overdue'}</p>
            </div>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {isAr
                ? `${summary.tasksUrgent} أولوية عالية / عاجلة`
                : `${summary.tasksUrgent} high/urgent open`}
            </span>
            <button
              type="button"
              onClick={() => onNavigateWorkspace('daily_tasks')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0e9aa1] dark:text-teal-300 hover:underline transition cursor-pointer"
            >
              <span>{isAr ? 'إدارة' : 'Manage'}</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 6. Weekly Activity Overview (Clean Obsidian Chart Card) */}
        <div className="bg-slate-950 border border-slate-800 dark:border-white/[0.1] rounded-2xl p-5 text-white flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-white">
                {isAr ? 'النشاط الأسبوعي' : 'Weekly Output'}
              </h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {isAr ? 'الزيارات والمهام المكتملة' : 'Completed visits & tasks'}
              </p>
            </div>
            <div className="flex items-center gap-3 text-[10px] font-medium text-slate-400">
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs bg-[#0e9aa1] inline-block" />
                {isAr ? 'زيارات' : 'Visits'}
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs bg-emerald-400 inline-block" />
                {isAr ? 'مهام' : 'Tasks'}
              </span>
            </div>
          </div>

          <div className="pt-2 h-[142px] flex items-end justify-between gap-3">
            {summary.weeks.map((wk) => {
              const visitH = Math.round((wk.visits / summary.maxWeekTotal) * 96);
              const taskH = Math.round((wk.tasks / summary.maxWeekTotal) * 96);
              return (
                <div key={wk.label} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                  <span className="text-[11px] font-mono text-slate-300 tabular-nums">
                    {wk.total}
                  </span>
                  <div className="w-full max-w-[36px] flex items-end justify-center gap-1 h-[96px]">
                    <div
                      className="flex-1 rounded-t bg-[#0e9aa1] transition-all duration-500"
                      style={{ height: `${wk.visits > 0 ? Math.max(6, visitH) : 2}px`, opacity: wk.visits > 0 ? 1 : 0.2 }}
                      title={`${wk.visits} visits`}
                    />
                    <div
                      className="flex-1 rounded-t bg-emerald-400 transition-all duration-500"
                      style={{ height: `${wk.tasks > 0 ? Math.max(6, taskH) : 2}px`, opacity: wk.tasks > 0 ? 1 : 0.2 }}
                      title={`${wk.tasks} tasks`}
                    />
                  </div>
                  <span className="text-[10px] font-medium text-slate-500 whitespace-nowrap">
                    {wk.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
