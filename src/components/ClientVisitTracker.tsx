import React, { useMemo, useState } from 'react';
import {
  CalendarCheck2,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Download,
  History,
  MapPin,
  Plus,
  Search,
  Sparkles,
  AlertTriangle,
  Users,
  Table2,
  ListChecks,
  PenTool,
  RotateCcw,
  Camera,
} from 'lucide-react';
import { Client, OffDay, ServiceLog } from '../types';
import {
  ClientMonthVisitRecord,
  ClientVisitTrackerRow,
  computeClientVisitTrackerData,
  getCurrentMonthKey,
  getVisitImageCount,
  shiftMonthKey,
} from '../utils/clientVisitTrackerUtils';
import { formatFrequencyLabel } from '../utils/scheduleEngine';
import { formatDateDDMMYYYY } from '../utils/dateFormat';
import { getEffectiveServiceLogDate } from '../utils/serviceLogUtils';
import { showAppToast } from '../utils/appToast';

interface ClientVisitTrackerProps {
  clients: Client[];
  serviceLogs: ServiceLog[];
  offDays: OffDay[];
  language: 'en' | 'ar';
  canLogVisit?: boolean;
  canExportReports?: boolean;
  onLogVisitForClient?: (clientId: string, preferredMonthKey?: string) => void;
}

type TrackerFilter = 'all' | 'remaining' | 'completed' | 'over' | 'inactive';
type TrackerSort = 'remaining_desc' | 'pct_asc' | 'logged_desc' | 'name_asc';
type TrackerViewMode = 'clients' | 'monthly_records';

export default function ClientVisitTracker({
  clients,
  serviceLogs,
  offDays,
  language,
  canLogVisit = true,
  canExportReports = false,
  onLogVisitForClient,
}: ClientVisitTrackerProps) {
  const isAr = language === 'ar';
  const currentMonthKey = useMemo(() => getCurrentMonthKey(), []);

  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(currentMonthKey);
  const [viewMode, setViewMode] = useState<TrackerViewMode>('clients');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [filter, setFilter] = useState<TrackerFilter>('all');
  const [sortBy, setSortBy] = useState<TrackerSort>('remaining_desc');
  const [expandedClientId, setExpandedClientId] = useState<string | null>(null);
  const [historyDepth, setHistoryDepth] = useState<6 | 12>(12);

  const trackerData = useMemo(
    () =>
      computeClientVisitTrackerData({
        clients,
        serviceLogs,
        offDays,
        selectedMonthKey,
        historyMonthsCount: historyDepth,
      }),
    [clients, serviceLogs, offDays, selectedMonthKey, historyDepth]
  );

  const { selectedMonth, historyMonths, rows, monthSummaries, selectedSummary } = trackerData;

  const prevHistoryMonths = useMemo(() => historyMonths.slice(1, 6), [historyMonths]);
  const matrixMonths = useMemo(() => historyMonths.slice(0, 6), [historyMonths]);

  const filterCounts = useMemo(() => {
    let remaining = 0;
    let completed = 0;
    let over = 0;
    let inactive = 0;
    for (const r of rows) {
      if (r.selected.status === 'over') over++;
      else if (r.selected.status === 'complete') completed++;
      else if (r.selected.status === 'partial' || r.selected.status === 'pending') remaining++;
      else inactive++;
    }
    return { all: rows.length, remaining, completed, over, inactive };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const matched = rows.filter((row) => {
      if (filter === 'remaining' && !(row.selected.remaining > 0)) return false;
      if (filter === 'completed' && row.selected.status !== 'complete') return false;
      if (filter === 'over' && row.selected.status !== 'over') return false;
      if (filter === 'inactive' && row.selected.status !== 'inactive') return false;

      if (!q) return true;
      const c = row.client;
      return (
        (c.name || '').toLowerCase().includes(q) ||
        (c.nameAr || '').toLowerCase().includes(q) ||
        (c.clientUniqueCode || '').toLowerCase().includes(q) ||
        (c.location || '').toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (c.branchName || '').toLowerCase().includes(q)
      );
    });

    const sorted = [...matched].sort((a, b) => {
      if (sortBy === 'remaining_desc') {
        if (b.selected.remaining !== a.selected.remaining) {
          return b.selected.remaining - a.selected.remaining;
        }
        if (b.selected.expected !== a.selected.expected) {
          return b.selected.expected - a.selected.expected;
        }
        return (a.client.name || '').localeCompare(b.client.name || '');
      }
      if (sortBy === 'pct_asc') {
        const aInactive = a.selected.status === 'inactive' ? 1 : 0;
        const bInactive = b.selected.status === 'inactive' ? 1 : 0;
        if (aInactive !== bInactive) return aInactive - bInactive;
        if (a.selected.completionPct !== b.selected.completionPct) {
          return a.selected.completionPct - b.selected.completionPct;
        }
        return b.selected.remaining - a.selected.remaining;
      }
      if (sortBy === 'logged_desc') {
        if (b.selected.logged !== a.selected.logged) {
          return b.selected.logged - a.selected.logged;
        }
        return (a.client.name || '').localeCompare(b.client.name || '');
      }
      return (a.client.name || '').localeCompare(b.client.name || '');
    });

    return sorted;
  }, [rows, searchTerm, filter, sortBy]);

  const handleExportCsv = () => {
    try {
      const headers = [
        'Client Code',
        'Client Name',
        'Status',
        'Frequency',
        `Logged (${selectedMonth.labelEn})`,
        `Expected (${selectedMonth.labelEn})`,
        `Left (${selectedMonth.labelEn})`,
        `Extra (${selectedMonth.labelEn})`,
        'Done Without Photos (Not Counted)',
        'Completion %',
        ...prevHistoryMonths.map((m) => `${m.shortEn} (Logged/Expected)`),
      ];

      const escapeCsv = (val: string | number) => {
        const str = String(val ?? '');
        if (str.includes(',') || str.includes('"') || str.includes('\n')) {
          return `"${str.replace(/"/g, '""')}"`;
        }
        return str;
      };

      const csvLines = [
        headers.map(escapeCsv).join(','),
        ...filteredRows.map((row) => {
          const histVals = prevHistoryMonths.map((m) => {
            const rec = row.history.find((h) => h.monthKey === m.key);
            return rec ? `${rec.logged}/${rec.expected}` : '0/0';
          });
          return [
            row.client.clientUniqueCode || '',
            row.client.name || '',
            row.client.status || '',
            formatFrequencyLabel(row.client.frequency, 'en'),
            row.selected.logged,
            row.selected.expected,
            row.selected.remaining,
            row.selected.extra,
            row.selected.missingPhotosCount,
            `${row.selected.completionPct}%`,
            ...histVals,
          ]
            .map(escapeCsv)
            .join(',');
        }),
      ];

      const blob = new Blob(['\uFEFF' + csvLines.join('\n')], {
        type: 'text/csv;charset=utf-8;',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `client-visits-tracker-${selectedMonthKey}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      showAppToast(
        isAr ? 'تم تصدير تقرير الزيارات بنجاح.' : `Exported visit tracker for ${selectedMonth.labelEn}.`,
        'success'
      );
    } catch (err) {
      console.error('Export CSV failed:', err);
      showAppToast(isAr ? 'تعذر تصدير الملف.' : 'Could not export CSV report.', 'error');
    }
  };

  const getStatusBadgeClasses = (status: ClientMonthVisitRecord['status']) => {
    switch (status) {
      case 'complete':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800';
      case 'over':
        return 'bg-cyan-50 text-cyan-800 border-cyan-200 dark:bg-cyan-950/40 dark:text-cyan-300 dark:border-cyan-800';
      case 'partial':
        return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800';
      case 'pending':
        return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800';
      default:
        return 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700';
    }
  };

  const getStatusLabel = (rec: ClientMonthVisitRecord) => {
    if (rec.status === 'over') {
      return isAr ? `+${rec.extra} إضافي` : `+${rec.extra} Extra`;
    }
    if (rec.status === 'complete') {
      return isAr ? 'مكتمل' : 'Complete';
    }
    if (rec.status === 'partial') {
      return isAr ? `${rec.remaining} متبقٍ` : `${rec.remaining} Left`;
    }
    if (rec.status === 'pending') {
      return isAr ? `${rec.remaining} لم يُنفَّذ` : `${rec.remaining} Left`;
    }
    return isAr ? 'لا توجد زيارات' : 'No Target';
  };

  const getProgressBarColor = (status: ClientMonthVisitRecord['status']) => {
    if (status === 'complete') return 'bg-emerald-500';
    if (status === 'over') return 'bg-[#0d949b]';
    if (status === 'partial') return 'bg-amber-500';
    if (status === 'pending') return 'bg-rose-500';
    return 'bg-slate-300 dark:bg-slate-700';
  };

  const getMiniChipTone = (rec: ClientMonthVisitRecord) => {
    if (rec.expected === 0 && rec.logged === 0) {
      return 'bg-slate-100 dark:bg-slate-800/70 text-slate-400 border-slate-200 dark:border-slate-700';
    }
    if (rec.status === 'over') {
      return 'bg-cyan-50 dark:bg-cyan-950/40 text-cyan-800 dark:text-cyan-300 border-cyan-200 dark:border-cyan-800';
    }
    if (rec.status === 'complete') {
      return 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
    }
    if (rec.status === 'partial') {
      return 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800';
    }
    return 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800';
  };

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Header & Month Controls */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
              <CalendarCheck2 className="w-5 h-5 text-[#0d949b] dark:text-[#4ad6dc] shrink-0" />
              <span>{isAr ? 'متابعة زيارات العملاء' : 'Client Visit Tracker'}</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isAr
                ? 'تُحتسب الزيارة كمسجّلة فقط إذا كانت مكتملة (Done) ومرفق بها صور إثبات. الزيارات المؤجلة أو الملغاة أو بدون صور لا تُحتسب.'
                : 'Only visits marked Done with uploaded images count as logged. Rescheduled, cancelled, or photo-less visits are excluded.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Month Stepper */}
            <div className="inline-flex items-center bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-1">
              <button
                type="button"
                onClick={() => setSelectedMonthKey(shiftMonthKey(selectedMonthKey, -1))}
                className="w-8 h-8 rounded-lg hover:bg-white dark:hover:bg-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer transition"
                title={isAr ? 'الشهر السابق' : 'Previous month'}
              >
                {isAr ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
              </button>
              <input
                type="month"
                value={selectedMonthKey}
                onChange={(e) => {
                  if (e.target.value && /^\d{4}-\d{2}$/.test(e.target.value)) {
                    setSelectedMonthKey(e.target.value);
                  }
                }}
                aria-label={isAr ? 'اختيار الشهر' : 'Select month'}
                className="bg-transparent px-2 text-xs font-bold font-mono text-slate-800 dark:text-slate-100 focus:outline-none cursor-pointer"
              />
              <button
                type="button"
                onClick={() => setSelectedMonthKey(shiftMonthKey(selectedMonthKey, 1))}
                className="w-8 h-8 rounded-lg hover:bg-white dark:hover:bg-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer transition"
                title={isAr ? 'الشهر التالي' : 'Next month'}
              >
                {isAr ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
              </button>
            </div>

            {selectedMonthKey !== currentMonthKey && (
              <button
                type="button"
                onClick={() => setSelectedMonthKey(currentMonthKey)}
                className="min-h-[40px] px-3 py-1.5 bg-[#0d949b]/10 hover:bg-[#0d949b]/20 text-[#0d949b] dark:text-[#4ad6dc] rounded-xl text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{isAr ? 'هذا الشهر' : 'This Month'}</span>
              </button>
            )}

            {/* View Mode Switch */}
            <div className="inline-flex items-center bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-1">
              <button
                type="button"
                onClick={() => setViewMode('clients')}
                className={`min-h-[32px] px-3 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap ${
                  viewMode === 'clients'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <ListChecks className="w-3.5 h-3.5" />
                <span>{isAr ? 'حسب العميل' : 'By Client'}</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('monthly_records')}
                className={`min-h-[32px] px-3 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap ${
                  viewMode === 'monthly_records'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" />
                <span>{isAr ? 'سجل الأشهر' : 'Monthly Records'}</span>
              </button>
            </div>

            {canExportReports && (
              <button
                type="button"
                onClick={handleExportCsv}
                className="min-h-[40px] px-3 py-1.5 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 transition"
              >
                <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>{isAr ? 'تصدير CSV' : 'Export CSV'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-medium">
              <span>{isAr ? 'الزيارات المسجلة' : 'Visits Logged'}</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                {selectedSummary.totalLogged}
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                / {selectedSummary.totalExpected} {isAr ? 'متوقع' : 'due'}
              </span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{ width: `${selectedSummary.completionPct}%` }}
              />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-medium">
              <span>{isAr ? 'الزيارات المتبقية' : 'Visits Left'}</span>
              <Clock className="w-4 h-4 text-amber-500" />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span
                className={`text-2xl font-bold font-mono tabular-nums ${
                  selectedSummary.totalRemaining > 0
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {selectedSummary.totalRemaining}
              </span>
              {selectedSummary.totalExtra > 0 && (
                <span className="text-[11px] font-semibold font-mono tabular-nums text-[#0d949b] dark:text-[#4ad6dc]">
                  (+{selectedSummary.totalExtra} {isAr ? 'إضافي' : 'extra'})
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {selectedMonth.isCurrent
                ? isAr
                  ? 'خلال الشهر الحالي'
                  : 'Remaining this month'
                : isAr
                ? `في ${selectedMonth.labelAr}`
                : `Unlogged in ${selectedMonth.shortEn}`}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-medium">
              <span>{isAr ? 'عملاء مكتملون' : 'Clients Done'}</span>
              <Sparkles className="w-4 h-4 text-[#0d949b] dark:text-[#4ad6dc]" />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {selectedSummary.completedClients + selectedSummary.overServicedClients}
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                / {selectedSummary.trackedClientsCount}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {selectedSummary.completionPct}% {isAr ? 'نسبة الإنجاز الكلية' : 'overall completion'}
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-medium">
              <span>{isAr ? 'عملاء يحتاجون زيارات' : 'Need Visits'}</span>
              <Users className="w-4 h-4 text-rose-500" />
            </div>
            <div className="flex items-baseline gap-1.5">
              <span
                className={`text-2xl font-bold font-mono tabular-nums ${
                  selectedSummary.pendingClients > 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {selectedSummary.pendingClients}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {isAr ? 'عميل' : 'clients'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {selectedSummary.activeClientsCount} {isAr ? 'عقد نشط' : 'active contracts'}
            </p>
          </div>
        </div>

        {/* Quick Previous Months Jump Strip */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <span className="text-[11px] font-semibold text-slate-400 shrink-0 inline-flex items-center gap-1">
            <History className="w-3.5 h-3.5" />
            <span>{isAr ? 'الأشهر:' : 'Months:'}</span>
          </span>
          {monthSummaries.slice(0, 6).map((sum) => {
            const isSelected = sum.month.key === selectedMonthKey;
            return (
              <button
                key={sum.month.key}
                type="button"
                onClick={() => setSelectedMonthKey(sum.month.key)}
                className={`shrink-0 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                  isSelected
                    ? 'bg-slate-900 dark:bg-[#0d949b] text-white border-slate-900 dark:border-[#0d949b]'
                    : 'bg-white dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <span>{isAr ? sum.month.shortAr : sum.month.shortEn}</span>
                <span
                  className={`font-mono tabular-nums ${
                    isSelected
                      ? 'text-slate-200'
                      : sum.totalRemaining === 0 && sum.totalExpected > 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-400'
                  }`}
                >
                  {sum.totalLogged}/{sum.totalExpected}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* VIEW 1: CLIENT-BY-CLIENT BREAKDOWN */}
      {viewMode === 'clients' && (
        <div className="space-y-3">
          {/* Search, Filters & Sort */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 sm:p-4 space-y-3">
            <div className="flex flex-col md:flex-row md:items-center gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder={
                    isAr
                      ? 'بحث باسم العميل، الكود، المنطقة، أو الهاتف...'
                      : 'Search by client name, code, area, or phone...'
                  }
                  className="w-full min-h-[42px] ps-9 pe-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0d949b]/40"
                />
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  {isAr ? 'الترتيب:' : 'Sort:'}
                </label>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as TrackerSort)}
                  className="min-h-[42px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0d949b]/40 cursor-pointer"
                >
                  <option value="remaining_desc">{isAr ? 'الأكثر تبقياً' : 'Most Left'}</option>
                  <option value="pct_asc">{isAr ? 'الأقل إنجازاً' : 'Lowest %'}</option>
                  <option value="logged_desc">{isAr ? 'الأكثر تسجيلاً' : 'Most Logged'}</option>
                  <option value="name_asc">{isAr ? 'الاسم (أ–ي)' : 'Name (A–Z)'}</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: isAr ? 'الكل' : 'All', count: filterCounts.all },
                  { id: 'remaining', label: isAr ? 'متبقي زيارات' : 'Visits Left', count: filterCounts.remaining },
                  { id: 'completed', label: isAr ? 'مكتمل' : 'Completed', count: filterCounts.completed },
                  { id: 'over', label: isAr ? 'إضافي' : 'Extra Visits', count: filterCounts.over },
                  { id: 'inactive', label: isAr ? 'بدون هدف' : 'No Target', count: filterCounts.inactive },
                ] as { id: TrackerFilter; label: string; count: number }[]
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setFilter(chip.id)}
                  className={`min-h-[36px] px-3 py-1 rounded-xl text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                    filter === chip.id
                      ? 'bg-slate-900 dark:bg-[#0d949b] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  <span>{chip.label}</span>
                  <span
                    className={`font-mono tabular-nums text-[11px] ${
                      filter === chip.id ? 'text-slate-200' : 'text-slate-400'
                    }`}
                  >
                    {chip.count}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Empty State */}
          {filteredRows.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center space-y-2">
              <CalendarCheck2 className="w-10 h-10 text-slate-300 dark:text-slate-700 mx-auto" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                {isAr ? 'لا يوجد عملاء مطابقون للبحث.' : 'No clients match this filter.'}
              </p>
              <p className="text-xs text-slate-400">
                {isAr ? 'جرّب تغيير الفلتر أو اختيار شهر آخر.' : 'Try adjusting your search, filter, or selected month.'}
              </p>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
              {/* Desktop Table Header */}
              <div className="hidden lg:grid lg:grid-cols-12 gap-3 px-4 py-3 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                <div className="col-span-4">{isAr ? 'العميل والتكرار' : 'Client & Plan'}</div>
                <div className="col-span-1 text-center">{isAr ? 'مسجّل' : 'Logged'}</div>
                <div className="col-span-1 text-center">{isAr ? 'المطلوب' : 'Due'}</div>
                <div className="col-span-1 text-center">{isAr ? 'متبقٍ' : 'Left'}</div>
                <div className="col-span-2">{isAr ? 'التقدم' : 'Progress'}</div>
                <div className="col-span-3">{isAr ? 'الأشهر السابقة' : 'Previous Months'}</div>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredRows.map((row: ClientVisitTrackerRow) => {
                  const cid = row.client.id || row.client.name;
                  const isExpanded = expandedClientId === cid;
                  const rec = row.selected;

                  return (
                    <div key={cid} className="transition-colors">
                      {/* Row Trigger */}
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => setExpandedClientId(isExpanded ? null : cid)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setExpandedClientId(isExpanded ? null : cid);
                          }
                        }}
                        className={`p-3.5 sm:p-4 cursor-pointer transition-colors ${
                          isExpanded
                            ? 'bg-slate-50/90 dark:bg-slate-800/40'
                            : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/25'
                        }`}
                      >
                        {/* Desktop Grid */}
                        <div className="hidden lg:grid lg:grid-cols-12 gap-3 items-center">
                          <div className="col-span-4 min-w-0 space-y-0.5">
                            <div className="flex items-center gap-2 min-w-0">
                              {row.client.clientUniqueCode && (
                                <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                                  #{row.client.clientUniqueCode}
                                </span>
                              )}
                              <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                {isAr && row.client.nameAr ? row.client.nameAr : row.client.name}
                              </span>
                              {row.client.status !== 'active' && (
                                <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 shrink-0">
                                  {row.client.status}
                                </span>
                              )}
                              {rec.missingPhotosCount > 0 && (
                                <span
                                  title={
                                    isAr
                                      ? `${rec.missingPhotosCount} زيارة مكتملة بدون صور (غير محتسبة)`
                                      : `${rec.missingPhotosCount} done visit(s) missing photos (not counted)`
                                  }
                                  className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800 shrink-0"
                                >
                                  <Camera className="w-2.5 h-2.5" />
                                  <span>{rec.missingPhotosCount}</span>
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              <span className="font-medium text-slate-600 dark:text-slate-300 shrink-0">
                                {formatFrequencyLabel(row.client.frequency, language)}
                              </span>
                              {row.client.location && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="truncate inline-flex items-center gap-1">
                                    <MapPin className="w-3 h-3 shrink-0 text-slate-400" />
                                    <span className="truncate">{row.client.location}</span>
                                  </span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="col-span-1 text-center font-mono tabular-nums text-base font-bold text-emerald-600 dark:text-emerald-400">
                            {rec.logged}
                          </div>

                          <div className="col-span-1 text-center font-mono tabular-nums text-sm font-semibold text-slate-700 dark:text-slate-300">
                            {rec.expected}
                          </div>

                          <div className="col-span-1 text-center">
                            <span
                              className={`font-mono tabular-nums text-base font-bold ${
                                rec.remaining > 0
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : rec.extra > 0
                                  ? 'text-[#0d949b] dark:text-[#4ad6dc]'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              {rec.remaining}
                            </span>
                            {rec.extra > 0 && (
                              <div className="text-[10px] font-mono font-bold text-[#0d949b] dark:text-[#4ad6dc]">
                                +{rec.extra}
                              </div>
                            )}
                          </div>

                          <div className="col-span-2 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold whitespace-nowrap ${getStatusBadgeClasses(
                                  rec.status
                                )}`}
                              >
                                {getStatusLabel(rec)}
                              </span>
                              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                {rec.completionPct}%
                              </span>
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all ${getProgressBarColor(rec.status)}`}
                                style={{ width: `${rec.completionPct}%` }}
                              />
                            </div>
                          </div>

                          <div className="col-span-3 flex items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1 min-w-0">
                              {prevHistoryMonths.slice(0, 4).map((m) => {
                                const hRec = row.history.find((h) => h.monthKey === m.key);
                                if (!hRec) return null;
                                return (
                                  <button
                                    key={m.key}
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedMonthKey(m.key);
                                    }}
                                    title={`${isAr ? m.labelAr : m.labelEn}: ${hRec.logged}/${hRec.expected} (${hRec.remaining} left)`}
                                    className={`px-1.5 py-0.5 rounded border text-[10px] font-mono font-bold cursor-pointer hover:opacity-80 transition whitespace-nowrap ${getMiniChipTone(
                                      hRec
                                    )}`}
                                  >
                                    {(isAr ? m.shortAr : m.shortEn).split(' ')[0]} {hRec.logged}/{hRec.expected}
                                  </button>
                                );
                              })}
                            </div>
                            <span className="text-slate-400 shrink-0">
                              {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                            </span>
                          </div>
                        </div>

                        {/* Mobile Card Layout */}
                        <div className="lg:hidden space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {row.client.clientUniqueCode && (
                                  <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                    #{row.client.clientUniqueCode}
                                  </span>
                                )}
                                <span className="text-sm font-bold text-slate-900 dark:text-white">
                                  {isAr && row.client.nameAr ? row.client.nameAr : row.client.name}
                                </span>
                                {rec.missingPhotosCount > 0 && (
                                  <span
                                    title={
                                      isAr
                                        ? `${rec.missingPhotosCount} زيارة مكتملة بدون صور (غير محتسبة)`
                                        : `${rec.missingPhotosCount} done visit(s) missing photos (not counted)`
                                    }
                                    className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800 shrink-0"
                                  >
                                    <Camera className="w-2.5 h-2.5" />
                                    <span>{rec.missingPhotosCount}</span>
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {formatFrequencyLabel(row.client.frequency, language)}
                                {row.client.location ? ` · ${row.client.location}` : ''}
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold whitespace-nowrap ${getStatusBadgeClasses(
                                  rec.status
                                )}`}
                              >
                                {getStatusLabel(rec)}
                              </span>
                              {isExpanded ? (
                                <ChevronUp className="w-4 h-4 text-slate-400" />
                              ) : (
                                <ChevronDown className="w-4 h-4 text-slate-400" />
                              )}
                            </div>
                          </div>

                          <div className="grid grid-cols-3 gap-2 text-center bg-slate-50 dark:bg-slate-800/50 rounded-xl p-2">
                            <div>
                              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                {isAr ? 'مسجّل' : 'Logged'}
                              </div>
                              <div className="text-sm font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                                {rec.logged}
                              </div>
                            </div>
                            <div>
                              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                {isAr ? 'المطلوب' : 'Due'}
                              </div>
                              <div className="text-sm font-bold font-mono tabular-nums text-slate-700 dark:text-slate-200">
                                {rec.expected}
                              </div>
                            </div>
                            <div>
                              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                {isAr ? 'متبقٍ' : 'Left'}
                              </div>
                              <div
                                className={`text-sm font-bold font-mono tabular-nums ${
                                  rec.remaining > 0
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-emerald-600 dark:text-emerald-400'
                                }`}
                              >
                                {rec.remaining}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1">
                            {prevHistoryMonths.slice(0, 4).map((m) => {
                              const hRec = row.history.find((h) => h.monthKey === m.key);
                              if (!hRec) return null;
                              return (
                                <button
                                  key={m.key}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedMonthKey(m.key);
                                  }}
                                  className={`px-1.5 py-0.5 rounded border text-[10px] font-mono font-bold whitespace-nowrap ${getMiniChipTone(
                                    hRec
                                  )}`}
                                >
                                  {(isAr ? m.shortAr : m.shortEn).split(' ')[0]} {hRec.logged}/{hRec.expected}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      {/* Expanded Details: Exact Visit Logs + Previous Months Full History */}
                      {isExpanded && (
                        <div className="px-4 pb-4 pt-2 bg-slate-50/70 dark:bg-slate-950/40 border-t border-slate-100 dark:border-slate-800 space-y-4">
                          {/* Selected Month Logged Dates */}
                          <div className="space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                                <span>
                                  {isAr
                                    ? `الزيارات المسجلة في ${selectedMonth.labelAr} (${rec.doneLogs.length})`
                                    : `Logged Visits in ${selectedMonth.labelEn} (${rec.doneLogs.length})`}
                                </span>
                              </h4>
                              {canLogVisit && onLogVisitForClient && (
                                <button
                                  type="button"
                                  onClick={() => onLogVisitForClient(row.client.id || '', selectedMonthKey)}
                                  className="min-h-[34px] px-3 py-1 bg-[#0d949b] hover:bg-[#0b7f85] text-white rounded-lg text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1 transition"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>{isAr ? 'تسجيل زيارة لهذا العميل' : 'Log Visit'}</span>
                                </button>
                              )}
                            </div>

                            {rec.doneLogs.length === 0 ? (
                              <p className="text-xs text-slate-500 dark:text-slate-400 italic bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2.5">
                                {isAr
                                  ? 'لم تُسجَّل أي زيارات مكتملة ومرفقة بصور لهذا العميل في هذا الشهر.'
                                  : 'No completed visits with uploaded images for this client in this month.'}
                              </p>
                            ) : (
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                {rec.doneLogs.map((log, i) => {
                                  const dateIso = getEffectiveServiceLogDate(log);
                                  return (
                                    <div
                                      key={log.id || `${dateIso}-${i}`}
                                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-2.5 text-xs space-y-1"
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="font-mono font-bold text-slate-900 dark:text-white">
                                          {formatDateDDMMYYYY(dateIso)}
                                        </span>
                                        <div className="flex items-center gap-1">
                                          <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-cyan-700 dark:text-cyan-300 bg-cyan-50 dark:bg-cyan-950/40 px-1.5 py-0.5 rounded font-mono">
                                            <Camera className="w-2.5 h-2.5" />
                                            <span>{getVisitImageCount(log)}</span>
                                          </span>
                                          {log.isSigned || log.clientSignature ? (
                                            <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.5 rounded">
                                              <PenTool className="w-2.5 h-2.5" />
                                              <span>{isAr ? 'موقّع' : 'Signed'}</span>
                                            </span>
                                          ) : (
                                            <span className="text-[10px] font-semibold text-slate-500 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">
                                              {isAr ? 'غير موقّع' : 'Unsigned'}
                                            </span>
                                          )}
                                          {log.hasIssue && (
                                            <AlertTriangle className="w-3.5 h-3.5 text-rose-500" />
                                          )}
                                        </div>
                                      </div>
                                      {(log.timeIn || log.timeOut) && (
                                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                          {log.timeIn || '--:--'} → {log.timeOut || '--:--'}
                                        </div>
                                      )}
                                      {log.comments && (
                                        <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2">
                                          {log.comments}
                                        </p>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {rec.missingPhotosCount > 0 && (
                              <div className="text-[11px] bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 rounded-xl px-3 py-2 text-amber-800 dark:text-amber-200 flex items-start gap-2">
                                <Camera className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                                <span>
                                  {isAr
                                    ? `${rec.missingPhotosCount} زيارة مكتملة بدون صور مرفوعة (غير محتسبة): ${rec.missingPhotosLogs
                                        .map((l) => formatDateDDMMYYYY(getEffectiveServiceLogDate(l)))
                                        .join('، ')}`
                                    : `${rec.missingPhotosCount} visit(s) marked Done without uploaded images (not counted): ${rec.missingPhotosLogs
                                        .map((l) => formatDateDDMMYYYY(getEffectiveServiceLogDate(l)))
                                        .join(', ')}`}
                                </span>
                              </div>
                            )}

                            {(rec.upcomingRescheduledCount > 0 || rec.cancelledCount > 0) && (
                              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                {isAr ? (
                                  <>
                                    غير محتسبة كزيارات منجزة:{' '}
                                    {rec.upcomingRescheduledCount > 0 ? `${rec.upcomingRescheduledCount} معاد جدولتها` : ''}
                                    {rec.upcomingRescheduledCount > 0 && rec.cancelledCount > 0 ? ' · ' : ''}
                                    {rec.cancelledCount > 0 ? `${rec.cancelledCount} ملغاة` : ''}
                                  </>
                                ) : (
                                  <>
                                    Excluded from logged count:{' '}
                                    {rec.upcomingRescheduledCount > 0 ? `${rec.upcomingRescheduledCount} rescheduled` : ''}
                                    {rec.upcomingRescheduledCount > 0 && rec.cancelledCount > 0 ? ' · ' : ''}
                                    {rec.cancelledCount > 0 ? `${rec.cancelledCount} cancelled` : ''}
                                  </>
                                )}
                              </p>
                            )}
                          </div>

                          {/* Full Previous Months History Table */}
                          <div className="space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                                <History className="w-4 h-4 text-[#0d949b] dark:text-[#4ad6dc]" />
                                <span>
                                  {isAr
                                    ? `سجل الأشهر السابقة (آخر ${historyDepth} شهراً)`
                                    : `Previous Months Record (Last ${historyDepth} Months)`}
                                </span>
                              </h4>
                              <div className="inline-flex items-center gap-1 text-[11px]">
                                <button
                                  type="button"
                                  onClick={() => setHistoryDepth(6)}
                                  className={`px-2 py-0.5 rounded font-semibold cursor-pointer ${
                                    historyDepth === 6
                                      ? 'bg-slate-900 dark:bg-[#0d949b] text-white'
                                      : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  6M
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setHistoryDepth(12)}
                                  className={`px-2 py-0.5 rounded font-semibold cursor-pointer ${
                                    historyDepth === 12
                                      ? 'bg-slate-900 dark:bg-[#0d949b] text-white'
                                      : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  12M
                                </button>
                              </div>
                            </div>

                            <div className="overflow-x-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
                              <table className="w-full text-xs text-start">
                                <thead className="bg-slate-50 dark:bg-slate-800/70 text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                                  <tr>
                                    <th className="px-3 py-2 text-start">{isAr ? 'الشهر' : 'Month'}</th>
                                    <th className="px-3 py-2 text-center">{isAr ? 'مسجّل' : 'Logged'}</th>
                                    <th className="px-3 py-2 text-center">{isAr ? 'المطلوب' : 'Due'}</th>
                                    <th className="px-3 py-2 text-center">{isAr ? 'متبقٍ' : 'Left'}</th>
                                    <th className="px-3 py-2 text-start">{isAr ? 'الحالة' : 'Status'}</th>
                                    <th className="px-3 py-2 text-start hidden sm:table-cell">{isAr ? 'تواريخ الزيارات' : 'Visit Dates'}</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                  {historyMonths.map((m, idx) => {
                                    const hRec = row.history[idx];
                                    if (!hRec) return null;
                                    const isCurrentSel = m.key === selectedMonthKey;
                                    return (
                                      <tr
                                        key={m.key}
                                        onClick={() => setSelectedMonthKey(m.key)}
                                        className={`cursor-pointer transition-colors ${
                                          isCurrentSel
                                            ? 'bg-[#0d949b]/5 dark:bg-[#0d949b]/15'
                                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                                        }`}
                                      >
                                        <td className="px-3 py-2 font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                                          {isAr ? m.labelAr : m.labelEn}
                                          {m.isCurrent && (
                                            <span className="ms-1.5 text-[10px] font-bold text-[#0d949b] dark:text-[#4ad6dc]">
                                              ({isAr ? 'الحالي' : 'Now'})
                                            </span>
                                          )}
                                        </td>
                                        <td className="px-3 py-2 text-center font-mono tabular-nums font-bold text-emerald-600 dark:text-emerald-400">
                                          {hRec.logged}
                                        </td>
                                        <td className="px-3 py-2 text-center font-mono tabular-nums text-slate-600 dark:text-slate-300">
                                          {hRec.expected}
                                        </td>
                                        <td
                                          className={`px-3 py-2 text-center font-mono tabular-nums font-bold ${
                                            hRec.remaining > 0
                                              ? 'text-amber-600 dark:text-amber-400'
                                              : 'text-emerald-600 dark:text-emerald-400'
                                          }`}
                                        >
                                          {hRec.remaining}
                                        </td>
                                        <td className="px-3 py-2 whitespace-nowrap">
                                          <span
                                            className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold ${getStatusBadgeClasses(
                                              hRec.status
                                            )}`}
                                          >
                                            {getStatusLabel(hRec)}
                                          </span>
                                        </td>
                                        <td className="px-3 py-2 text-[11px] font-mono text-slate-500 dark:text-slate-400 hidden sm:table-cell">
                                          {hRec.doneLogs.length > 0
                                            ? hRec.doneLogs
                                                .map((l) => formatDateDDMMYYYY(getEffectiveServiceLogDate(l)))
                                                .join(', ')
                                            : '—'}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                                <tfoot className="bg-slate-50 dark:bg-slate-800/60 font-bold text-slate-800 dark:text-slate-200 border-t border-slate-200 dark:border-slate-700">
                                  <tr>
                                    <td className="px-3 py-2">
                                      {isAr ? `الإجمالي (${historyDepth} شهر)` : `Total (${historyDepth} Months)`}
                                    </td>
                                    <td className="px-3 py-2 text-center font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                                      {row.totalLoggedAllTracked}
                                    </td>
                                    <td className="px-3 py-2 text-center font-mono tabular-nums">
                                      {row.totalExpectedAllTracked}
                                    </td>
                                    <td className="px-3 py-2 text-center font-mono tabular-nums text-amber-600 dark:text-amber-400">
                                      {row.selected.remaining + row.totalRemainingPrevMonths}
                                    </td>
                                    <td className="px-3 py-2" colSpan={2} />
                                  </tr>
                                </tfoot>
                              </table>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <p className="text-[11px] text-slate-400 px-1">
            {isAr
              ? 'يتحدث عدد الزيارات المطلوبة تلقائياً وفقاً لتكرار الزيارات المسجل في ملف كل عميل.'
              : 'Due visit counts stay synced directly with the frequency set on each client’s file.'}
          </p>
        </div>
      )}

      {/* VIEW 2: PREVIOUS MONTHS RECORDS & CLIENT MATRIX */}
      {viewMode === 'monthly_records' && (
        <div className="space-y-4">
          {/* Month-by-Month Aggregate Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <History className="w-4 h-4 text-[#0d949b] dark:text-[#4ad6dc]" />
                  <span>{isAr ? 'ملخص الأشهر السابقة' : 'Previous Months Summary'}</span>
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isAr
                    ? 'اضغط على أي شهر لعرض تفاصيل كل عميل خلال ذلك الشهر.'
                    : 'Click any month row to inspect every client for that month.'}
                </p>
              </div>
              <div className="inline-flex items-center gap-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => setHistoryDepth(6)}
                  className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                    historyDepth === 6
                      ? 'bg-slate-900 dark:bg-[#0d949b] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {isAr ? '6 أشهر' : '6 Months'}
                </button>
                <button
                  type="button"
                  onClick={() => setHistoryDepth(12)}
                  className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                    historyDepth === 12
                      ? 'bg-slate-900 dark:bg-[#0d949b] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {isAr ? '12 شهراً' : '12 Months'}
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5 text-start">{isAr ? 'الشهر' : 'Month'}</th>
                    <th className="px-3 py-2.5 text-center">{isAr ? 'العملاء' : 'Clients'}</th>
                    <th className="px-3 py-2.5 text-center">{isAr ? 'مسجّل' : 'Logged'}</th>
                    <th className="px-3 py-2.5 text-center">{isAr ? 'المطلوب' : 'Due'}</th>
                    <th className="px-3 py-2.5 text-center">{isAr ? 'متبقٍ' : 'Left'}</th>
                    <th className="px-3 py-2.5 text-center hidden sm:table-cell">{isAr ? 'مكتمل' : 'Done'}</th>
                    <th className="px-3 py-2.5 text-center hidden sm:table-cell">{isAr ? 'ناقص' : 'Short'}</th>
                    <th className="px-4 py-2.5 text-start">{isAr ? 'الإنجاز' : 'Completion'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {monthSummaries.map((sum) => {
                    const isSelected = sum.month.key === selectedMonthKey;
                    return (
                      <tr
                        key={sum.month.key}
                        onClick={() => {
                          setSelectedMonthKey(sum.month.key);
                          setViewMode('clients');
                        }}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-[#0d949b]/5 dark:bg-[#0d949b]/15'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="px-4 py-2.5 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                          {isAr ? sum.month.labelAr : sum.month.labelEn}
                          {sum.month.isCurrent && (
                            <span className="ms-1.5 text-[10px] font-bold text-[#0d949b] dark:text-[#4ad6dc]">
                              ({isAr ? 'الحالي' : 'Now'})
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {sum.trackedClientsCount}
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono tabular-nums font-bold text-emerald-600 dark:text-emerald-400">
                          {sum.totalLogged}
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {sum.totalExpected}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-center font-mono tabular-nums font-bold ${
                            sum.totalRemaining > 0
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {sum.totalRemaining}
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono tabular-nums text-emerald-600 dark:text-emerald-400 hidden sm:table-cell">
                          {sum.completedClients + sum.overServicedClients}
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono tabular-nums text-rose-600 dark:text-rose-400 hidden sm:table-cell">
                          {sum.pendingClients}
                        </td>
                        <td className="px-4 py-2.5 min-w-[140px]">
                          <div className="flex items-center gap-2">
                            <div className="flex-1 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  sum.completionPct >= 100
                                    ? 'bg-emerald-500'
                                    : sum.completionPct >= 60
                                    ? 'bg-amber-500'
                                    : 'bg-rose-500'
                                }`}
                                style={{ width: `${sum.completionPct}%` }}
                              />
                            </div>
                            <span className="font-mono tabular-nums text-[11px] font-bold text-slate-700 dark:text-slate-300 w-9 text-end">
                              {sum.completionPct}%
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Client x Last 6 Months Matrix */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Table2 className="w-4 h-4 text-[#0d949b] dark:text-[#4ad6dc]" />
                  <span>{isAr ? 'مقارنة العملاء عبر آخر 6 أشهر' : 'Client History Matrix (Last 6 Months)'}</span>
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isAr
                    ? 'كل خلية تعرض: المسجّل / المطلوب (مكتمل بالأخضر، جزئي بالأصفر، لم يُنفَّذ بالأحمر).'
                    : 'Each cell shows Logged / Due (green complete, amber partial, rose pending, teal extra).'}
                </p>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder={isAr ? 'تصفية العملاء...' : 'Filter clients...'}
                  className="w-full min-h-[38px] ps-8 pe-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0d949b]/40"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5 text-start sticky start-0 bg-slate-50 dark:bg-slate-800/95 z-10 min-w-[200px]">
                      {isAr ? 'العميل' : 'Client'}
                    </th>
                    {matrixMonths.map((m) => (
                      <th key={m.key} className="px-2.5 py-2.5 text-center whitespace-nowrap">
                        {isAr ? m.shortAr : m.shortEn}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredRows.map((row) => (
                    <tr key={row.client.id || row.client.name} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="px-4 py-2 sticky start-0 bg-white dark:bg-slate-900 z-10 border-e border-slate-100 dark:border-slate-800">
                        <div className="font-bold text-slate-900 dark:text-white truncate max-w-[220px]">
                          {isAr && row.client.nameAr ? row.client.nameAr : row.client.name}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          {formatFrequencyLabel(row.client.frequency, language)}
                        </div>
                      </td>
                      {matrixMonths.map((m, idx) => {
                        const rec = row.history[idx];
                        if (!rec) return <td key={m.key} className="px-2 py-2 text-center">—</td>;
                        return (
                          <td key={m.key} className="px-2 py-2 text-center whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedMonthKey(m.key);
                                setExpandedClientId(row.client.id || row.client.name);
                                setViewMode('clients');
                              }}
                              title={`${row.client.name} — ${m.labelEn}: ${rec.logged} logged, ${rec.remaining} left`}
                              className={`min-w-[54px] px-2 py-1 rounded-lg border font-mono tabular-nums text-[11px] font-bold cursor-pointer hover:opacity-80 transition ${getMiniChipTone(
                                rec
                              )}`}
                            >
                              {rec.logged}/{rec.expected}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
