import React, { useMemo, useState } from 'react';
import {
  Bell,
  Check,
  Plus,
  Trash2,
  Clock,
  Repeat,
  User as UserIcon,
  ArrowUpRight,
  AlertTriangle,
  SlidersHorizontal,
  BarChart3,
} from 'lucide-react';
import {
  DailyTask,
  DailyTaskCategory,
  DailyTaskPriority,
  UserProfile,
} from '../types';
import { WorkspaceId } from '../utils/workspaceConfig';
import SkeuoDialGauge from './SkeuoDialGauge';

interface DailyTasksManagerProps {
  tasks: DailyTask[];
  currentUser: UserProfile;
  userProfiles: UserProfile[];
  language: 'en' | 'ar';
  canOpenSummary?: boolean;
  onAddTask: (task: Omit<DailyTask, 'id'>) => Promise<void>;
  onToggleTask: (task: DailyTask) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
  onRemindTask: (task: DailyTask) => Promise<void>;
  onNavigateWorkspace: (workspaceId: WorkspaceId) => void;
}

type FilterMode = 'today' | 'pending' | 'overdue' | 'completed' | 'all';

const CATEGORY_META: Record<
  DailyTaskCategory,
  { en: string; ar: string; workspace: WorkspaceId }
> = {
  operations: { en: 'Schedule & Ops', ar: 'الجدول والميدان', workspace: 'route_schedule_ops' },
  clients: { en: 'Clients & Sales', ar: 'العملاء والمبيعات', workspace: 'contracts' },
  finance: { en: 'Money & Stock', ar: 'المالية والمخزون', workspace: 'accounting' },
  records: { en: 'Records & Audit', ar: 'السجلات والتدقيق', workspace: 'archive' },
  admin: { en: 'Admin & Access', ar: 'الإدارة والصلاحيات', workspace: 'it_desk' },
  general: { en: 'General', ar: 'عام', workspace: 'daily_tasks' },
};

const PRIORITY_META: Record<
  DailyTaskPriority,
  { en: string; ar: string; dot: string; text: string; rank: number }
> = {
  urgent: { en: 'Urgent', ar: 'عاجل', dot: 'bg-rose-500', text: 'text-rose-600 dark:text-rose-400', rank: 0 },
  high: { en: 'High', ar: 'مرتفع', dot: 'bg-amber-500', text: 'text-amber-600 dark:text-amber-400', rank: 1 },
  medium: { en: 'Medium', ar: 'متوسط', dot: 'bg-teal-500', text: 'text-teal-700 dark:text-teal-400', rank: 2 },
  low: { en: 'Low', ar: 'منخفض', dot: 'bg-slate-400', text: 'text-slate-500 dark:text-slate-400', rank: 3 },
};

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function DailyTasksManager({
  tasks,
  currentUser,
  userProfiles,
  language,
  canOpenSummary = false,
  onAddTask,
  onToggleTask,
  onDeleteTask,
  onRemindTask,
  onNavigateWorkspace,
}: DailyTasksManagerProps) {
  const isAr = language === 'ar';
  const todayStr = getTodayIsoDate();

  const [filter, setFilter] = useState<FilterMode>('today');
  const [categoryFilter, setCategoryFilter] = useState<'all' | DailyTaskCategory>('all');
  const [showAdvancedAdd, setShowAdvancedAdd] = useState(false);

  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [category, setCategory] = useState<DailyTaskCategory>('operations');
  const [priority, setPriority] = useState<DailyTaskPriority>('medium');
  const [dueDate, setDueDate] = useState(todayStr);
  const [dueTime, setDueTime] = useState('');
  const [assignedToId, setAssignedToId] = useState(currentUser.id || '');
  const [recurringDaily, setRecurringDaily] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);

  const stats = useMemo(() => {
    const todayItems = tasks.filter((t) => t.dueDate === todayStr || t.recurringDaily);
    const todayDone = todayItems.filter((t) => t.status === 'completed').length;
    const pendingCount = tasks.filter((t) => t.status === 'pending').length;
    const overdueCount = tasks.filter(
      (t) => t.status === 'pending' && !t.recurringDaily && t.dueDate < todayStr
    ).length;
    const completedCount = tasks.filter((t) => t.status === 'completed').length;
    const todayPct = todayItems.length > 0 ? Math.round((todayDone / todayItems.length) * 100) : 0;
    return {
      todayTotal: todayItems.length,
      todayDone,
      todayPct,
      pendingCount,
      overdueCount,
      completedCount,
    };
  }, [tasks, todayStr]);

  const filteredTasks = useMemo(() => {
    return tasks
      .filter((t) => {
        if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
        if (filter === 'today') return t.dueDate === todayStr || t.recurringDaily;
        if (filter === 'pending') return t.status === 'pending';
        if (filter === 'overdue') {
          return t.status === 'pending' && !t.recurringDaily && t.dueDate < todayStr;
        }
        if (filter === 'completed') return t.status === 'completed';
        return true;
      })
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
        const pDiff = PRIORITY_META[a.priority].rank - PRIORITY_META[b.priority].rank;
        if (pDiff !== 0) return pDiff;
        const dDiff = a.dueDate.localeCompare(b.dueDate);
        if (dDiff !== 0) return dDiff;
        return (a.dueTime || '99:99').localeCompare(b.dueTime || '99:99');
      });
  }, [tasks, filter, categoryFilter, todayStr]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed || isSaving) return;

    setIsSaving(true);
    try {
      const assignee = userProfiles.find((p) => p.id === assignedToId);
      const nowIso = new Date().toISOString();
      await onAddTask({
        title: trimmed.slice(0, 220),
        notes: notes.trim() ? notes.trim().slice(0, 2000) : undefined,
        category,
        priority,
        status: 'pending',
        dueDate: dueDate || todayStr,
        dueTime: dueTime.trim() || undefined,
        recurringDaily,
        assignedToId: assignee?.id || currentUser.id,
        assignedToName: assignee?.name || currentUser.name,
        createdById: currentUser.id,
        createdByName: currentUser.name,
        notifyOffApp: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      setTitle('');
      setNotes('');
      setDueTime('');
      setRecurringDaily(false);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="max-w-6xl mx-auto space-y-6 animate-fade-in pb-6">
      {/* Executive Header */}
      <div className="bg-white dark:bg-[#0F172A] border border-slate-200/80 dark:border-white/[0.08] rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-center gap-4 min-w-0">
            <SkeuoDialGauge
              value={stats.todayPct}
              size={64}
              tone={stats.todayPct >= 80 ? 'emerald' : stats.overdueCount > 0 ? 'amber' : 'teal'}
            />
            <div className="min-w-0 space-y-1">
              <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
                {isAr ? 'المهام اليومية' : 'Daily Tasks'}
              </h1>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                <span>
                  <strong className="font-semibold text-slate-900 dark:text-white">
                    {stats.todayDone}/{stats.todayTotal}
                  </strong>{' '}
                  {isAr ? 'مكتمل اليوم' : 'done today'}
                </span>
                <span className="text-slate-300 dark:text-slate-600">·</span>
                <span>
                  <strong className="font-semibold text-slate-900 dark:text-white">
                    {stats.pendingCount}
                  </strong>{' '}
                  {isAr ? 'قيد التنفيذ' : 'pending'}
                </span>
                {stats.overdueCount > 0 && (
                  <>
                    <span className="text-slate-300 dark:text-slate-600">·</span>
                    <span className="text-rose-600 dark:text-rose-400 font-medium">
                      {stats.overdueCount} {isAr ? 'متأخر' : 'overdue'}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {canOpenSummary && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onNavigateWorkspace('monthly_summary')}
                className="min-h-[36px] px-3.5 rounded-xl bg-[#0e9aa1] hover:bg-[#0b8187] text-white text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              >
                <BarChart3 className="w-3.5 h-3.5" />
                <span>{isAr ? 'لوحة المالك' : 'Owner Dashboard'}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Clean Inline Task Composer */}
      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-[#0F172A] border border-slate-200/80 dark:border-white/[0.08] rounded-2xl p-4 sm:p-5 space-y-3"
      >
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={220}
            placeholder={
              isAr
                ? 'أضف مهمة يومية جديدة...'
                : 'Add a task... (e.g. Confirm tomorrow’s grease trap route)'
            }
            className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.08] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#0e9aa1] focus:ring-2 focus:ring-[#0e9aa1]/15 transition"
          />

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowAdvancedAdd((v) => !v)}
              className={`min-h-[42px] px-3.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                showAdvancedAdd
                  ? 'bg-slate-100 dark:bg-white/[0.1] border-slate-300 dark:border-white/[0.18] text-slate-900 dark:text-white'
                  : 'bg-white dark:bg-white/[0.04] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
              aria-expanded={showAdvancedAdd}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{isAr ? 'خيارات' : 'Details'}</span>
            </button>

            <button
              type="submit"
              disabled={!title.trim() || isSaving}
              className="min-h-[42px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap disabled:opacity-40"
            >
              <Plus className="w-4 h-4" />
              <span>{isSaving ? (isAr ? 'حفظ...' : 'Saving...') : isAr ? 'إضافة' : 'Add'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as DailyTaskCategory)}
            aria-label={isAr ? 'القسم' : 'Category'}
            className="min-h-[38px] px-3 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.08] text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:border-[#0e9aa1] cursor-pointer"
          >
            {(Object.keys(CATEGORY_META) as DailyTaskCategory[]).map((key) => (
              <option key={key} value={key} className="bg-white dark:bg-slate-900">
                {isAr ? CATEGORY_META[key].ar : CATEGORY_META[key].en}
              </option>
            ))}
          </select>

          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as DailyTaskPriority)}
            aria-label={isAr ? 'الأولوية' : 'Priority'}
            className="min-h-[38px] px-3 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.08] text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:border-[#0e9aa1] cursor-pointer"
          >
            {(Object.keys(PRIORITY_META) as DailyTaskPriority[]).map((key) => (
              <option key={key} value={key} className="bg-white dark:bg-slate-900">
                {isAr ? `الأولوية: ${PRIORITY_META[key].ar}` : `Priority: ${PRIORITY_META[key].en}`}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            aria-label={isAr ? 'التاريخ' : 'Due Date'}
            className="min-h-[38px] px-3 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.08] text-xs font-mono text-slate-700 dark:text-slate-200 focus:outline-none focus:border-[#0e9aa1]"
          />

          <input
            type="time"
            value={dueTime}
            onChange={(e) => setDueTime(e.target.value)}
            aria-label={isAr ? 'وقت التذكير' : 'Reminder Time'}
            className="min-h-[38px] px-3 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.08] text-xs font-mono text-slate-700 dark:text-slate-200 focus:outline-none focus:border-[#0e9aa1]"
          />
        </div>

        {showAdvancedAdd && (
          <div className="pt-3 border-t border-slate-100 dark:border-white/[0.06] space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select
                value={assignedToId}
                onChange={(e) => setAssignedToId(e.target.value)}
                aria-label={isAr ? 'تعيين إلى' : 'Assign to'}
                className="min-h-[38px] px-3 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.08] text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:border-[#0e9aa1] cursor-pointer"
              >
                {userProfiles.map((profile) => (
                  <option key={profile.id} value={profile.id} className="bg-white dark:bg-slate-900">
                    {profile.name} ({profile.role})
                  </option>
                ))}
              </select>

              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={2000}
                placeholder={isAr ? 'ملاحظة قصيرة اختيارية...' : 'Optional notes...'}
                className="min-h-[38px] px-3 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.08] text-xs text-slate-700 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus:border-[#0e9aa1]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-5 text-xs text-slate-600 dark:text-slate-300 px-0.5">
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={recurringDaily}
                  onChange={(e) => setRecurringDaily(e.target.checked)}
                  className="w-4 h-4 rounded accent-[#0e9aa1]"
                />
                <Repeat className="w-3.5 h-3.5 text-slate-400" />
                <span>{isAr ? 'تتكرر يومياً' : 'Repeat daily'}</span>
              </label>
            </div>
          </div>
        )}
      </form>

      {/* Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200/80 dark:border-white/[0.08] pb-px">
          {(
            [
              { id: 'today', en: 'Today', ar: 'اليوم', count: stats.todayTotal },
              { id: 'pending', en: 'Pending', ar: 'قيد التنفيذ', count: stats.pendingCount },
              { id: 'overdue', en: 'Overdue', ar: 'متأخر', count: stats.overdueCount },
              { id: 'completed', en: 'Done', ar: 'مكتمل', count: stats.completedCount },
              { id: 'all', en: 'All', ar: 'الكل', count: tasks.length },
            ] as Array<{ id: FilterMode; en: string; ar: string; count: number }>
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`relative px-3.5 py-2.5 text-xs font-medium whitespace-nowrap transition cursor-pointer flex items-center gap-1.5 ${
                  active
                    ? 'text-slate-900 dark:text-white'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <span>{isAr ? tab.ar : tab.en}</span>
                <span
                  className={`text-[10px] font-mono tabular-nums ${
                    active ? 'text-[#0e9aa1] dark:text-teal-400 font-semibold' : 'opacity-65'
                  }`}
                >
                  {tab.count}
                </span>
                {active && (
                  <span className="absolute bottom-0 left-2 right-2 h-0.5 rounded-full bg-[#0e9aa1]" />
                )}
              </button>
            );
          })}
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as 'all' | DailyTaskCategory)}
          aria-label={isAr ? 'تصفية حسب القسم' : 'Filter by category'}
          className="min-h-[36px] px-3 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200/80 dark:border-white/[0.08] text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer sm:w-auto w-full"
        >
          <option value="all" className="bg-white dark:bg-slate-900">
            {isAr ? 'كل الأقسام' : 'All categories'}
          </option>
          {(Object.keys(CATEGORY_META) as DailyTaskCategory[]).map((key) => (
            <option key={key} value={key} className="bg-white dark:bg-slate-900">
              {isAr ? CATEGORY_META[key].ar : CATEGORY_META[key].en}
            </option>
          ))}
        </select>
      </div>

      {/* Clean Single-Surface Task Ledger */}
      <div className="bg-white dark:bg-[#0F172A] border border-slate-200/80 dark:border-white/[0.08] rounded-2xl overflow-hidden">
        {filteredTasks.length === 0 ? (
          <div className="py-14 px-6 text-center space-y-1.5">
            <p className="text-sm font-semibold text-slate-900 dark:text-white">
              {isAr ? 'لا توجد مهام في هذا العرض' : 'All clear here'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
              {isAr
                ? 'أضف مهمة أعلاه ليتم حفظها سحابياً وإرسال التنبيهات تلقائياً.'
                : 'Add a task above to sync it live across devices and track it in the Owner Dashboard.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-white/[0.06]">
            {filteredTasks.map((task) => {
              const done = task.status === 'completed';
              const isOverdue = !done && !task.recurringDaily && task.dueDate < todayStr;
              const cat = CATEGORY_META[task.category] || CATEGORY_META.general;
              const prio = PRIORITY_META[task.priority] || PRIORITY_META.medium;
              const isBusy = busyTaskId === task.id;

              return (
                <div
                  key={task.id}
                  className={`group px-4 sm:px-5 py-3.5 flex items-start sm:items-center gap-3.5 transition-colors hover:bg-slate-50/70 dark:hover:bg-white/[0.025] ${
                    done ? 'opacity-65' : ''
                  }`}
                >
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={async () => {
                      setBusyTaskId(task.id || null);
                      try {
                        await onToggleTask(task);
                      } finally {
                        setBusyTaskId(null);
                      }
                    }}
                    aria-label={done ? 'Mark pending' : 'Mark complete'}
                    className={`mt-0.5 sm:mt-0 w-5 h-5 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-all ${
                      done
                        ? 'bg-emerald-600 border border-emerald-600 text-white'
                        : 'border border-slate-300 dark:border-slate-600 hover:border-[#0e9aa1] bg-transparent'
                    }`}
                  >
                    {done && <Check className="w-3 h-3 stroke-[3]" />}
                  </button>

                  <div className="flex-1 min-w-0 space-y-1">
                    <p
                      className={`text-sm font-medium leading-snug break-words ${
                        done
                          ? 'line-through text-slate-400 dark:text-slate-500'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {task.title}
                    </p>

                    {task.notes && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                        {task.notes}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className={`inline-flex items-center gap-1.5 font-medium ${prio.text}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${prio.dot}`} />
                        {isAr ? prio.ar : prio.en}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span>{isAr ? cat.ar : cat.en}</span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span
                        className={`inline-flex items-center gap-1 font-mono tabular-nums ${
                          isOverdue ? 'text-rose-600 dark:text-rose-400 font-medium' : ''
                        }`}
                      >
                        {isOverdue ? (
                          <AlertTriangle className="w-3 h-3" />
                        ) : (
                          <Clock className="w-3 h-3" />
                        )}
                        {task.dueDate}
                        {task.dueTime ? ` ${task.dueTime}` : ''}
                      </span>
                      {task.recurringDaily && (
                        <>
                          <span className="text-slate-300 dark:text-slate-700">·</span>
                          <span className="inline-flex items-center gap-1 text-[#0e9aa1] dark:text-teal-400">
                            <Repeat className="w-3 h-3" />
                            {isAr ? 'يومي' : 'Daily'}
                          </span>
                        </>
                      )}
                      {task.assignedToName && (
                        <>
                          <span className="text-slate-300 dark:text-slate-700">·</span>
                          <span className="inline-flex items-center gap-1">
                            <UserIcon className="w-3 h-3" />
                            {task.assignedToName}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0 sm:opacity-80 sm:group-hover:opacity-100 transition-opacity">
                    {cat.workspace !== 'daily_tasks' && (
                      <button
                        type="button"
                        onClick={() => onNavigateWorkspace(cat.workspace)}
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.08] transition cursor-pointer"
                        title={isAr ? `فتح ${cat.ar}` : `Open ${cat.en}`}
                      >
                        <ArrowUpRight className="w-4 h-4" />
                      </button>
                    )}

                    {!done && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          setBusyTaskId(task.id || null);
                          try {
                            await onRemindTask(task);
                          } finally {
                            setBusyTaskId(null);
                          }
                        }}
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30 transition cursor-pointer"
                        title={isAr ? 'إرسال تذكير خارج التطبيق' : 'Send off-app reminder'}
                      >
                        <Bell className="w-4 h-4" />
                      </button>
                    )}

                    {task.id && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          setBusyTaskId(task.id || null);
                          try {
                            await onDeleteTask(task.id!);
                          } finally {
                            setBusyTaskId(null);
                          }
                        }}
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition cursor-pointer"
                        title={isAr ? 'حذف المهمة' : 'Delete task'}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
