import React, { useMemo, useState } from 'react';
import { Client, DailyTask } from '../types';
import {
  Eye,
  EyeOff,
  ShieldAlert,
  TrendingUp,
  Users,
  CalendarCheck2,
  Layers,
  CheckSquare,
  ArrowUpRight,
} from 'lucide-react';
import { canViewFinancials } from '../utils/roleUtils';

interface DashboardStatsProps {
  clients: Client[];
  userRole?: string;
  dailyTasks?: DailyTask[];
  language?: 'en' | 'ar';
  onOpenMonthlySummary?: () => void;
  onOpenDailyTasks?: () => void;
}

export default function DashboardStats({
  clients,
  userRole,
  dailyTasks = [],
  language = 'en',
  onOpenMonthlySummary,
  onOpenDailyTasks,
}: DashboardStatsProps) {
  const isAr = language === 'ar';
  const showMoney = canViewFinancials(userRole);
  const [showRevenueValue, setShowRevenueValue] = useState(false);

  const metrics = useMemo(() => {
    const activeClients = clients.filter((c) => c.status === 'active');
    const totalClientsCount = clients.length;
    const activeCount = activeClients.length;
    const activeRate = totalClientsCount > 0 ? Math.round((activeCount / totalClientsCount) * 100) : 0;

    const getWeeklyWeight = (freq: string) => {
      const num = parseInt(freq, 10);
      if (!isNaN(num)) return num / 4.33;
      switch (freq) {
        case 'weekly':
          return 1.0;
        case 'bi-weekly':
          return 0.5;
        case 'monthly':
          return 0.23;
        default:
          return 0.0;
      }
    };

    const getMonthlyCleans = (freq: string) => {
      const num = parseInt(freq, 10);
      if (!isNaN(num)) return num;
      switch (freq) {
        case 'weekly':
          return 4.33;
        case 'bi-weekly':
          return 2.16;
        case 'monthly':
          return 1.0;
        default:
          return 0.0;
      }
    };

    const cleaningsPerWeek = activeClients.reduce((sum, c) => sum + getWeeklyWeight(c.frequency), 0);
    const estimatedMonthlyVisits = Math.round(cleaningsPerWeek * 4.33);

    const estimatedMonthlyRevenue = Math.round(
      activeClients.reduce((sum, c) => {
        if (c.lastPaymentAmount && c.lastPaymentCoveredMonths && Number(c.lastPaymentCoveredMonths) > 0) {
          return sum + Math.round(Number(c.lastPaymentAmount) / Number(c.lastPaymentCoveredMonths));
        }
        return sum + getMonthlyCleans(c.frequency) * (c.pricePerClean || 0);
      }, 0)
    );

    const gtcCount = activeClients.filter((c) => c.serviceType && c.serviceType.includes('GTC')).length;
    const gtcPercent = activeCount > 0 ? Math.round((gtcCount / activeCount) * 100) : 0;
    const maintenanceCount = activeClients.filter(
      (c) => c.serviceType && c.serviceType.includes('MAINTENANCE')
    ).length;

    const workloadPct = Math.min(100, Math.round((cleaningsPerWeek / Math.max(20, activeCount * 0.6)) * 100));

    const todayStr = new Date().toISOString().slice(0, 10);
    const todayTasks = dailyTasks.filter((t) => t.dueDate === todayStr || t.recurringDaily);
    const todayDone = todayTasks.filter((t) => t.status === 'completed').length;
    const todayPct = todayTasks.length > 0 ? Math.round((todayDone / todayTasks.length) * 100) : 0;

    return {
      totalClientsCount,
      activeCount,
      activeRate,
      cleaningsPerWeek,
      estimatedMonthlyVisits,
      estimatedMonthlyRevenue,
      gtcPercent,
      maintenanceCount,
      workloadPct,
      todayTotal: todayTasks.length,
      todayDone,
      todayPct,
    };
  }, [clients, dailyTasks]);

  return (
    <div id="stats-dashboard-row" className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* 1. Active Accounts */}
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200/80 dark:border-white/[0.08] rounded-2xl p-5 flex flex-col justify-between gap-5 transition-colors hover:border-slate-300 dark:hover:border-white/[0.14]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {isAr ? 'العملاء النشطون' : 'Active Accounts'}
            </span>
            <Users className="w-4 h-4 text-slate-400 dark:text-slate-500" />
          </div>

          <div className="space-y-1">
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-semibold tracking-tight text-slate-900 dark:text-white tabular-nums">
                {metrics.activeCount}
              </span>
              <span className="text-xs text-slate-400 dark:text-slate-500 tabular-nums">
                / {metrics.totalClientsCount}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {metrics.totalClientsCount > 0
                ? isAr
                  ? `${metrics.activeRate}% من إجمالي العقود`
                  : `${metrics.activeRate}% active subscription rate`
                : isAr
                  ? 'لا توجد حسابات مسجلة'
                  : 'No accounts registered'}
            </p>
          </div>

          <div className="h-1 w-full rounded-full bg-slate-100 dark:bg-white/[0.06] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#0e9aa1] transition-all duration-500"
              style={{ width: `${metrics.activeRate}%` }}
            />
          </div>
        </div>

        {/* 2. Projected Monthly Revenue (Signature Obsidian Executive Card) */}
        <div className="relative overflow-hidden bg-slate-950 border border-slate-800 dark:border-white/[0.1] rounded-2xl p-5 text-white flex flex-col justify-between gap-5">
          <div className="pointer-events-none absolute -top-12 -right-12 w-36 h-36 rounded-full bg-[#0e9aa1]/15 blur-2xl" />

          <div className="relative flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-300">
              {isAr ? 'الإيراد الشهري المتوقع' : 'Est. Monthly Revenue'}
            </span>
            {showMoney && (
              <button
                type="button"
                onClick={() => setShowRevenueValue((v) => !v)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] text-[11px] font-medium text-slate-200 transition cursor-pointer shrink-0"
              >
                {showRevenueValue ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                <span>{showRevenueValue ? (isAr ? 'إخفاء' : 'Hide') : (isAr ? 'إظهار' : 'Show')}</span>
              </button>
            )}
          </div>

          <div className="relative space-y-1">
            {showMoney ? (
              showRevenueValue ? (
                <div className="flex items-baseline gap-1.5">
                  <span className="text-3xl font-semibold tracking-tight text-white tabular-nums">
                    {metrics.estimatedMonthlyRevenue.toLocaleString()}
                  </span>
                  <span className="text-xs font-medium text-teal-400">AED</span>
                </div>
              ) : (
                <div className="text-2xl font-mono tracking-[0.22em] text-slate-500 select-none">
                  ••••••••
                </div>
              )
            ) : (
              <div className="flex items-center gap-2 text-sm font-medium text-amber-300">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{isAr ? 'مخصص للمالك' : 'Restricted'}</span>
              </div>
            )}
            <p className="text-xs text-slate-400">
              {showMoney
                ? showRevenueValue
                  ? isAr
                    ? 'إجمالي العقود النشطة والدفعات المقدمة'
                    : 'Recurring revenue from active contracts'
                  : isAr
                    ? 'اضغط إظهار لعرض الرقم الشهري'
                    : 'Protected figure · click Show to reveal'
                : isAr
                  ? 'صلاحية الإدارة المالية فقط'
                  : 'Authorized owner view only'}
            </p>
          </div>

          <div className="relative flex items-center gap-1.5 text-[11px] font-medium text-emerald-400">
            <TrendingUp className="w-3.5 h-3.5" />
            <span>{isAr ? 'حساب تلقائي مباشر' : 'Live MRR calculation'}</span>
          </div>
        </div>

        {/* 3. Weekly Workload Capacity */}
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200/80 dark:border-white/[0.08] rounded-2xl p-5 flex flex-col justify-between gap-5 transition-colors hover:border-slate-300 dark:hover:border-white/[0.14]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {isAr ? 'العبء الأسبوعي' : 'Weekly Workload'}
            </span>
            <CalendarCheck2 className="w-4 h-4 text-slate-400 dark:text-slate-500" />
          </div>

          <div className="space-y-1">
            <div className="flex items-baseline gap-1.5">
              <span className="text-3xl font-semibold tracking-tight text-slate-900 dark:text-white tabular-nums">
                {metrics.cleaningsPerWeek.toFixed(1)}
              </span>
              <span className="text-xs text-slate-400 dark:text-slate-500">
                {isAr ? 'زيارة / أسبوع' : 'visits / wk'}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {metrics.activeCount === 0
                ? isAr
                  ? 'لا توجد زيارات مجدولة'
                  : 'No active scheduled visits'
                : isAr
                  ? `قرابة ${metrics.estimatedMonthlyVisits} زيارة شهرياً`
                  : `Approx. ${metrics.estimatedMonthlyVisits} visits per month`}
            </p>
          </div>

          <div className="h-1 w-full rounded-full bg-slate-100 dark:bg-white/[0.06] overflow-hidden">
            <div
              className="h-full rounded-full bg-sky-600 dark:bg-sky-400 transition-all duration-500"
              style={{ width: `${metrics.workloadPct}%` }}
            />
          </div>
        </div>

        {/* 4. Service Mix */}
        <div className="bg-white dark:bg-[#0F172A] border border-slate-200/80 dark:border-white/[0.08] rounded-2xl p-5 flex flex-col justify-between gap-5 transition-colors hover:border-slate-300 dark:hover:border-white/[0.14]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {isAr ? 'تغطية العقود' : 'GTC Coverage'}
            </span>
            <Layers className="w-4 h-4 text-slate-400 dark:text-slate-500" />
          </div>

          <div className="space-y-1">
            <div className="flex items-baseline gap-1.5">
              <span className="text-3xl font-semibold tracking-tight text-slate-900 dark:text-white tabular-nums">
                {metrics.gtcPercent}%
              </span>
              <span className="text-xs text-slate-400 dark:text-slate-500">
                {isAr ? 'من العقود' : 'of active'}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {metrics.maintenanceCount === 0
                ? isAr
                  ? 'لا توجد عقود صيانة نشطة'
                  : 'No maintenance contracts'
                : isAr
                  ? `${metrics.maintenanceCount} عقد صيانة ضمن الدورة`
                  : `${metrics.maintenanceCount} maintenance contracts in cycle`}
            </p>
          </div>

          <div className="h-1 w-full rounded-full bg-slate-100 dark:bg-white/[0.06] overflow-hidden">
            <div
              className="h-full rounded-full bg-emerald-600 dark:bg-emerald-400 transition-all duration-500"
              style={{ width: `${metrics.gtcPercent}%` }}
            />
          </div>
        </div>
      </div>

      {/* Subtle optional quick-link bar */}
      {(onOpenMonthlySummary || onOpenDailyTasks) && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-1 pt-1">
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 tabular-nums">
            <CheckSquare className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>
              {isAr ? 'مهام اليوم:' : "Today's Tasks:"}{' '}
              <strong className="font-semibold text-slate-900 dark:text-white">
                {metrics.todayDone}/{metrics.todayTotal}
              </strong>{' '}
              ({metrics.todayPct}%)
            </span>
          </div>

          <div className="flex items-center gap-4">
            {onOpenDailyTasks && (
              <button
                type="button"
                onClick={onOpenDailyTasks}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-[#0e9aa1] dark:hover:text-teal-300 transition cursor-pointer"
              >
                <span>{isAr ? 'فتح المهام اليومية' : 'Open Daily Tasks'}</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
            {onOpenMonthlySummary && (
              <button
                type="button"
                onClick={onOpenMonthlySummary}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#0e9aa1] dark:text-teal-300 hover:underline transition cursor-pointer"
              >
                <span>{isAr ? 'لوحة المالك' : 'Owner Dashboard'}</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
