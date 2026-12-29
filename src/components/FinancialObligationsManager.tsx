import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Bell,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Edit3,
  Lightbulb,
  Lock,
  Mail,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  BillingRecord,
  Client,
  ConsumableExpense,
  FinancialObligation,
  ObligationCategory,
  ObligationPriority,
  ObligationRecurrence,
  ObligationStatus,
  UserProfile,
} from '../types';
import {
  db,
  collection,
  doc,
  addDoc,
  updateDoc,
  setDoc,
  deleteDoc,
  onSnapshot,
  query,
  limit,
} from '../firebase';
import { useLanguage } from '../utils/LanguageContext';
import { getExpectedMonthlyCashRevenue } from '../utils/paymentScheduleUtils';
import {
  calculateObligationDateWindowReadiness,
  ObligationWindowReadiness,
} from '../utils/financialReadinessUtils';
import { buildApiUrl } from '../utils/pushNotifications';

interface FinancialObligationsManagerProps {
  clients: Client[];
  billingRecords: BillingRecord[];
  currentUser: UserProfile;
  userProfiles: UserProfile[];
}

type InnerView = 'profit' | 'obligations' | 'salaries';

const CATEGORY_META: Record<
  ObligationCategory,
  { en: string; ar: string; tone: string }
> = {
  rent: { en: 'Rent / Office', ar: 'إيجار / مكتب', tone: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800' },
  visas_pro: { en: 'Visas & PRO', ar: 'تأشيرات ومعاملات', tone: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800' },
  trade_license: { en: 'Trade License', ar: 'الرخصة التجارية', tone: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800' },
  vehicle_insurance: { en: 'Vehicle Insurance', ar: 'تأمين المركبات', tone: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800' },
  vehicle_registration: { en: 'Vehicle Registration', ar: 'ترخيص المركبات', tone: 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/50 dark:text-cyan-300 dark:border-cyan-800' },
  loan_installment: { en: 'Loan / Installment', ar: 'قرض / قسط', tone: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800' },
  equipment: { en: 'Equipment / Assets', ar: 'معدات وأصول', tone: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800' },
  utilities_telecom: { en: 'Utilities & Telecom', ar: 'كهرباء واتصالات', tone: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800' },
  taxes_vat: { en: 'VAT / Tax Filing', ar: 'ضريبة القيمة المضافة', tone: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800' },
  maintenance: { en: 'Maintenance', ar: 'صيانة', tone: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700' },
  salaries_bonus: { en: 'Bonuses / Gratuity', ar: 'مكافآت ومستحقات', tone: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200 dark:bg-fuchsia-950/50 dark:text-fuchsia-300 dark:border-fuchsia-800' },
  other: { en: 'Other', ar: 'أخرى', tone: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700' },
};

const RECURRENCE_LABELS: Record<ObligationRecurrence, { en: string; ar: string; months: number }> = {
  once: { en: 'One-time', ar: 'مرة واحدة', months: 0 },
  monthly: { en: 'Monthly', ar: 'شهري', months: 1 },
  quarterly: { en: 'Every 3 Months', ar: 'ربع سنوي', months: 3 },
  semi_annual: { en: 'Every 6 Months', ar: 'نصف سنوي', months: 6 },
  annual: { en: 'Yearly', ar: 'سنوي', months: 12 },
};

const PRIORITY_BADGE: Record<ObligationPriority, { en: string; ar: string; cls: string }> = {
  critical: { en: 'Critical', ar: 'حرج', cls: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800' },
  high: { en: 'High', ar: 'عالي', cls: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800' },
  medium: { en: 'Medium', ar: 'متوسط', cls: 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800' },
  low: { en: 'Low', ar: 'منخفض', cls: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700' },
};

function getMonthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function addMonthsToDateStr(dateStr: string, months: number): string {
  const parts = dateStr.split('-');
  const y = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10) - 1;
  const day = parseInt(parts[2], 10) || 1;
  const next = new Date(y, m + months, Math.min(day, 28));
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
}

function monthsBetween(fromDate: Date, dueDateStr: string): number {
  const parts = dueDateStr.split('-');
  const dueY = parseInt(parts[0], 10);
  const dueM = parseInt(parts[1], 10) - 1;
  if (isNaN(dueY) || isNaN(dueM)) return 1;
  const diff = (dueY - fromDate.getFullYear()) * 12 + (dueM - fromDate.getMonth()) + 1;
  return Math.max(1, diff);
}

function formatAed(amount: number): string {
  return `AED ${Math.round(amount).toLocaleString()}`;
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || 'emp_profile';
}

export default function FinancialObligationsManager({
  clients,
  billingRecords,
  currentUser,
  userProfiles,
}: FinancialObligationsManagerProps) {
  const { language } = useLanguage();
  const isAr = language === 'ar';

  const roleNorm = (currentUser?.role || '').toLowerCase();
  const isAuthorized = roleNorm === 'owner' || roleNorm === 'manager';

  const [innerView, setInnerView] = useState<InnerView>('profit');
  const [selectedDate, setSelectedDate] = useState<Date>(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  const [obligations, setObligations] = useState<FinancialObligation[]>([]);
  const [consumables, setConsumables] = useState<ConsumableExpense[]>([]);
  const [loadingObligations, setLoadingObligations] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | ObligationStatus>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [clientListMode, setClientListMode] = useState<'due' | 'skipped'>('due');

  // Toast feedback
  const [toast, setToast] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const notify = (text: string, type: 'success' | 'error' = 'success') => {
    setToast({ text, type });
    setTimeout(() => setToast(null), 3500);
  };

  // Obligation Form Modal state
  const [showObligationModal, setShowObligationModal] = useState(false);
  const [editingObligation, setEditingObligation] = useState<FinancialObligation | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formCategory, setFormCategory] = useState<ObligationCategory>('rent');
  const [formAmount, setFormAmount] = useState('');
  const [formSavedAmount, setFormSavedAmount] = useState('0');
  const [formDueDate, setFormDueDate] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() + 1);
    return d.toISOString().split('T')[0];
  });
  const [formRecurrence, setFormRecurrence] = useState<ObligationRecurrence>('once');
  const [formPriority, setFormPriority] = useState<ObligationPriority>('high');
  const [formStatus, setFormStatus] = useState<ObligationStatus>('planned');
  const [formNotes, setFormNotes] = useState('');
  const [formReminderEnabled, setFormReminderEnabled] = useState(true);
  const [formReminderEmail, setFormReminderEmail] = useState('');
  const [isSavingObligation, setIsSavingObligation] = useState(false);

  // Per-obligation action plan expansion & email reminder state
  const [expandedActionIds, setExpandedActionIds] = useState<Record<string, boolean>>({});
  const [sendingReminderId, setSendingReminderId] = useState<string | null>(null);
  const [testingSmtp, setTestingSmtp] = useState(false);
  const [reminderStatus, setReminderStatus] = useState<{
    smtpConfigured: boolean;
    defaultRecipient: string;
    timezone: string;
    slots: string[];
    fromName?: string | null;
    fromAddress?: string | null;
    smtpPort?: number | null;
    tlsMode?: string | null;
    aliasConfigured?: boolean;
  } | null>(null);

  // Quick reserve adjust state
  const [reserveEditingId, setReserveEditingId] = useState<string | null>(null);
  const [reserveDraft, setReserveDraft] = useState<string>('');

  // Employee Salary inline edit drafts
  const [salaryDrafts, setSalaryDrafts] = useState<
    Record<string, { monthlySalary: string; salaryPayDay: string; salaryActive: boolean; salaryNotes: string }>
  >({});
  const [savingSalaryId, setSavingSalaryId] = useState<string | null>(null);

  // Sync Firestore collections
  useEffect(() => {
    if (!isAuthorized) return;
    const unsubObl = onSnapshot(
      query(collection(db, 'financial_obligations'), limit(300)),
      (snap: any) => {
        const list: FinancialObligation[] = snap.docs.map((d: any) => ({
          id: d.id,
          ...(d.data() as Omit<FinancialObligation, 'id'>),
        }));
        list.sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
        setObligations(list);
        setLoadingObligations(false);
      },
      (err: any) => {
        console.error('financial_obligations listener error:', err);
        setLoadingObligations(false);
      }
    );

    const unsubCons = onSnapshot(
      query(collection(db, 'consumables'), limit(300)),
      (snap: any) => {
        const list: ConsumableExpense[] = snap.docs.map((d: any) => ({
          id: d.id,
          ...(d.data() as Omit<ConsumableExpense, 'id'>),
        }));
        setConsumables(list);
      },
      (err: any) => {
        console.error('consumables listener error:', err);
      }
    );

    return () => {
      unsubObl();
      unsubCons();
    };
  }, [isAuthorized]);

  // Fetch 7-day email reminder scheduler status
  useEffect(() => {
    if (!isAuthorized) return;
    let active = true;
    fetch(buildApiUrl('/api/obligations/reminder-status'))
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setReminderStatus({
          smtpConfigured: Boolean(data.smtpConfigured),
          defaultRecipient: String(data.defaultRecipient || 'itzjustahmed@gmail.com'),
          timezone: String(data.timezone || 'Asia/Dubai'),
          slots: Array.isArray(data.slots) && data.slots.length > 0
            ? data.slots.map((s: any) => (typeof s === 'string' ? s : String(s?.label || s?.time || '')))
            : ['8:00 AM', '5:00 PM', '12:00 AM'],
          fromName: data.fromName ? String(data.fromName) : null,
          fromAddress: data.fromAddress ? String(data.fromAddress) : null,
          smtpPort: typeof data.smtpPort === 'number' ? data.smtpPort : null,
          tlsMode: data.tlsMode ? String(data.tlsMode) : null,
          aliasConfigured: Boolean(data.aliasConfigured),
        });
      })
      .catch(() => {
        // Non-fatal UI status indicator
      });
    return () => {
      active = false;
    };
  }, [isAuthorized]);

  // Hydrate salary drafts whenever profiles update
  useEffect(() => {
    setSalaryDrafts((prev) => {
      const next: typeof prev = { ...prev };
      userProfiles.forEach((p) => {
        if (!next[p.id]) {
          next[p.id] = {
            monthlySalary: p.monthlySalary ? String(p.monthlySalary) : '',
            salaryPayDay: p.salaryPayDay ? String(p.salaryPayDay) : '1',
            salaryActive: p.salaryActive !== false,
            salaryNotes: p.salaryNotes || '',
          };
        }
      });
      return next;
    });
  }, [userProfiles]);

  const monthKey = getMonthKey(selectedDate);
  const monthLabel = selectedDate.toLocaleDateString(isAr ? 'ar-AE' : 'en-US', {
    month: 'long',
    year: 'numeric',
  });

  const shiftMonth = (delta: number) => {
    setSelectedDate((prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1));
  };

  // --- Core Calculations ---
  const cashRevenueSummary = useMemo(
    () => getExpectedMonthlyCashRevenue(clients, selectedDate),
    [clients, selectedDate]
  );

  const collectedThisMonth = useMemo(() => {
    return billingRecords.reduce((sum, r) => {
      const paidDateStr = r.paidDate || '';
      const dueStr = r.dueDate || '';
      const matchPeriod =
        paidDateStr.startsWith(monthKey) ||
        (!paidDateStr && dueStr.startsWith(monthKey)) ||
        (r.billingPeriod &&
          r.billingPeriod.toLowerCase().includes(
            selectedDate.toLocaleDateString('en-US', { month: 'long' }).toLowerCase()
          ) &&
          r.billingPeriod.includes(String(selectedDate.getFullYear())));
      if (!matchPeriod) return sum;
      if (r.status === 'paid') return sum + (Number(r.amountPaid) || Number(r.amountDue) || 0);
      return sum + (Number(r.amountPaid) || 0);
    }, 0);
  }, [billingRecords, monthKey, selectedDate]);

  const operatingExpensesThisMonth = useMemo(() => {
    return Math.round(
      consumables
        .filter((e) => {
          const dt = e.purchaseDate || e.createdAt || '';
          return dt.startsWith(monthKey);
        })
        .reduce((sum, e) => sum + (Number(e.totalPrice) || Number(e.totalAmount) || 0), 0)
    );
  }, [consumables, monthKey]);

  const avgMonthlyOperatingExpenses = useMemo(() => {
    const byMonth = new Map<string, number>();
    consumables.forEach((e) => {
      const dt = (e.purchaseDate || e.createdAt || '').slice(0, 7);
      if (!dt || dt.length < 7) return;
      byMonth.set(dt, (byMonth.get(dt) || 0) + (Number(e.totalPrice) || Number(e.totalAmount) || 0));
    });
    if (byMonth.size === 0) return operatingExpensesThisMonth;
    const recentValues = Array.from(byMonth.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .slice(0, 3)
      .map(([, val]) => val);
    return Math.round(recentValues.reduce((a, b) => a + b, 0) / recentValues.length);
  }, [consumables, operatingExpensesThisMonth]);

  const payrollSummary = useMemo(() => {
    const activeEmployees = userProfiles
      .filter((p) => p.salaryActive !== false && Number(p.monthlySalary) > 0)
      .sort((a, b) => (Number(a.salaryPayDay) || 1) - (Number(b.salaryPayDay) || 1));

    const totalMonthlyPayroll = Math.round(
      activeEmployees.reduce((sum, p) => sum + (Number(p.monthlySalary) || 0), 0)
    );

    const todayDay = new Date().getDate();
    const upcoming =
      activeEmployees.find((p) => (Number(p.salaryPayDay) || 1) >= todayDay) ||
      activeEmployees[0] ||
      null;

    return {
      activeEmployees,
      totalMonthlyPayroll,
      countOnPayroll: activeEmployees.length,
      avgSalary:
        activeEmployees.length > 0
          ? Math.round(totalMonthlyPayroll / activeEmployees.length)
          : 0,
      nextPayDay: upcoming ? Number(upcoming.salaryPayDay) || 1 : null,
      nextPayName: upcoming ? upcoming.name : null,
    };
  }, [userProfiles]);

  const netProfitBeforeObligations = Math.round(
    cashRevenueSummary.totalExpectedCash - operatingExpensesThisMonth - payrollSummary.totalMonthlyPayroll
  );
  const cashProfitCollectedBasis = Math.round(
    collectedThisMonth - operatingExpensesThisMonth - payrollSummary.totalMonthlyPayroll
  );

  // Smart Chronological Profit-Cut Planner
  const obligationsPlan = useMemo(() => {
    const active = obligations
      .filter((o) => o.status !== 'paid')
      .slice()
      .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));

    const availableProfitForCuts = Math.max(0, netProfitBeforeObligations);
    let cumulativeMonthlyCut = 0;
    let totalUpcomingAmount = 0;
    let totalSavedSoFar = 0;
    let totalRemainingNeeded = 0;
    let shortfallCount = 0;

    const plannedItems = active.map((o) => {
      const amount = Number(o.amount) || 0;
      const saved = Math.min(amount, Math.max(0, Number(o.savedAmount) || 0));
      const remaining = Math.max(0, amount - saved);
      const monthsLeft = monthsBetween(selectedDate, o.dueDate);
      const monthlyCut = o.status === 'funded' || remaining === 0 ? 0 : Math.ceil(remaining / monthsLeft);

      totalUpcomingAmount += amount;
      totalSavedSoFar += saved;
      totalRemainingNeeded += remaining;
      cumulativeMonthlyCut += monthlyCut;

      const isReady = o.status === 'funded' || remaining <= 0;
      const isCoveredByProfit = !isReady && cumulativeMonthlyCut <= availableProfitForCuts;
      const deficitPerMonth = !isReady && !isCoveredByProfit ? cumulativeMonthlyCut - availableProfitForCuts : 0;
      if (deficitPerMonth > 0) shortfallCount++;

      const readiness: 'ready' | 'on_track' | 'shortfall' = isReady
        ? 'ready'
        : isCoveredByProfit
          ? 'on_track'
          : 'shortfall';

      const pctFunded = amount > 0 ? Math.min(100, Math.round((saved / amount) * 100)) : 100;

      return {
        obligation: o,
        amount,
        saved,
        remaining,
        monthsLeft,
        monthlyCut,
        cumulativeMonthlyCut,
        readiness,
        deficitPerMonth,
        pctFunded,
      };
    });

    const freeProfitAfterCuts = netProfitBeforeObligations - cumulativeMonthlyCut;
    const overallStatus: 'ready' | 'tight' | 'shortfall' =
      totalRemainingNeeded === 0
        ? 'ready'
        : freeProfitAfterCuts < 0
          ? 'shortfall'
          : freeProfitAfterCuts < Math.max(1000, cumulativeMonthlyCut * 0.2)
            ? 'tight'
            : 'ready';

    return {
      plannedItems,
      planById: new Map(plannedItems.map((item) => [item.obligation.id || '', item])),
      totalUpcomingAmount,
      totalSavedSoFar,
      totalRemainingNeeded,
      totalMonthlyCut: cumulativeMonthlyCut,
      freeProfitAfterCuts,
      shortfallCount,
      overallStatus,
    };
  }, [obligations, selectedDate, netProfitBeforeObligations]);

  // 6-Month Readiness & Cashflow Forecast
  const sixMonthForecast = useMemo(() => {
    const rows: Array<{
      key: string;
      label: string;
      expectedRevenue: number;
      dueClientsCount: number;
      operatingExp: number;
      payroll: number;
      obligationsDue: number;
      obligationsDueTitles: string[];
      monthlyCut: number;
      netAfterAll: number;
      cumulativeCash: number;
    }> = [];

    let cumulativeCash = obligationsPlan.totalSavedSoFar;
    for (let i = 0; i < 6; i++) {
      const mDate = new Date(selectedDate.getFullYear(), selectedDate.getMonth() + i, 1);
      const mKey = getMonthKey(mDate);
      const revSummary = getExpectedMonthlyCashRevenue(clients, mDate);
      const operatingExp = i === 0 ? operatingExpensesThisMonth : avgMonthlyOperatingExpenses;
      const payroll = payrollSummary.totalMonthlyPayroll;

      const dueObs = obligations.filter((o) => {
        if (o.status === 'paid') return false;
        if (o.dueDate && o.dueDate.startsWith(mKey)) return true;
        return false;
      });
      const obligationsDue = dueObs.reduce(
        (s, o) => s + Math.max(0, (Number(o.amount) || 0) - (Number(o.savedAmount) || 0)),
        0
      );
      const monthlyCut = obligationsPlan.plannedItems
        .filter((item) => item.monthsLeft > i && item.monthlyCut > 0)
        .reduce((s, item) => s + item.monthlyCut, 0);

      const netBeforeObl = revSummary.totalExpectedCash - operatingExp - payroll;
      const netAfterAll = netBeforeObl - obligationsDue;
      cumulativeCash = Math.round(cumulativeCash + netAfterAll);

      rows.push({
        key: mKey,
        label: mDate.toLocaleDateString(isAr ? 'ar-AE' : 'en-US', { month: 'short', year: 'numeric' }),
        expectedRevenue: Math.round(revSummary.totalExpectedCash),
        dueClientsCount: revSummary.dueClients.length,
        operatingExp: Math.round(operatingExp),
        payroll: Math.round(payroll),
        obligationsDue: Math.round(obligationsDue),
        obligationsDueTitles: dueObs.map((d) => d.title),
        monthlyCut: Math.round(monthlyCut),
        netAfterAll: Math.round(netAfterAll),
        cumulativeCash,
      });
    }
    return rows;
  }, [
    selectedDate,
    clients,
    operatingExpensesThisMonth,
    avgMonthlyOperatingExpenses,
    payrollSummary.totalMonthlyPayroll,
    obligations,
    obligationsPlan,
    isAr,
  ]);

  const windowReadinessMap = useMemo(() => {
    const map = new Map<string, ObligationWindowReadiness>();
    const now = new Date();
    obligations.forEach((o) => {
      if (!o.id) return;
      map.set(
        o.id,
        calculateObligationDateWindowReadiness(
          o,
          obligations,
          clients,
          billingRecords,
          consumables,
          userProfiles,
          now
        )
      );
    });
    return map;
  }, [obligations, clients, billingRecords, consumables, userProfiles]);

  const filteredObligations = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return obligations.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (q) {
        const hay = `${o.title} ${o.category} ${o.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [obligations, statusFilter, searchTerm]);

  // --- Handlers ---
  const openCreateModal = () => {
    setEditingObligation(null);
    setFormTitle('');
    setFormCategory('rent');
    setFormAmount('');
    setFormSavedAmount('0');
    const d = new Date(selectedDate);
    d.setMonth(d.getMonth() + 1);
    setFormDueDate(d.toISOString().split('T')[0]);
    setFormRecurrence('once');
    setFormPriority('high');
    setFormStatus('planned');
    setFormNotes('');
    setFormReminderEnabled(true);
    setFormReminderEmail('');
    setShowObligationModal(true);
  };

  const openEditModal = (o: FinancialObligation) => {
    setEditingObligation(o);
    setFormTitle(o.title);
    setFormCategory(o.category);
    setFormAmount(String(o.amount));
    setFormSavedAmount(String(o.savedAmount || 0));
    setFormDueDate(o.dueDate);
    setFormRecurrence(o.recurrence);
    setFormPriority(o.priority);
    setFormStatus(o.status);
    setFormNotes(o.notes || '');
    setFormReminderEnabled(o.reminderEnabled !== false);
    setFormReminderEmail(o.reminderEmail || '');
    setShowObligationModal(true);
  };

  const handleSaveObligation = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountNum = Number(formAmount);
    const savedNum = Math.max(0, Number(formSavedAmount) || 0);
    if (!formTitle.trim() || isNaN(amountNum) || amountNum <= 0 || !formDueDate) {
      notify(isAr ? 'يرجى تعبئة الاسم والمبلغ وتاريخ الاستحقاق.' : 'Please enter title, amount, and due date.', 'error');
      return;
    }

    setIsSavingObligation(true);
    try {
      const nowIso = new Date().toISOString();
      const computedStatus: ObligationStatus =
        formStatus === 'paid' ? 'paid' : savedNum >= amountNum ? 'funded' : formStatus;
      const trimmedEmail = formReminderEmail.trim();

      const payload: Omit<FinancialObligation, 'id'> = {
        title: formTitle.trim(),
        category: formCategory,
        amount: Math.round(amountNum * 100) / 100,
        savedAmount: Math.round(savedNum * 100) / 100,
        dueDate: formDueDate,
        recurrence: formRecurrence,
        priority: formPriority,
        status: computedStatus,
        notes: formNotes.trim(),
        reminderEnabled: formReminderEnabled,
        ...(trimmedEmail ? { reminderEmail: trimmedEmail } : {}),
        createdBy: editingObligation?.createdBy || currentUser.name,
        createdById: editingObligation?.createdById || currentUser.id,
        createdAt: editingObligation?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      if (editingObligation?.id) {
        await updateDoc(doc(db, 'financial_obligations', editingObligation.id), payload);
        notify(isAr ? 'تم تحديث الالتزام المالي.' : 'Obligation updated.');
      } else {
        await addDoc(collection(db, 'financial_obligations'), payload);
        notify(isAr ? 'تمت إضافة الالتزام المالي.' : 'Obligation added.');
      }
      setShowObligationModal(false);
    } catch (err) {
      console.error('Error saving obligation:', err);
      notify(isAr ? 'فشل حفظ الالتزام المالي.' : 'Failed to save obligation.', 'error');
    } finally {
      setIsSavingObligation(false);
    }
  };

  const handleSendObligationReminder = async (
    o: FinancialObligation,
    readiness?: ObligationWindowReadiness
  ) => {
    const id = o.id || o.title;
    setSendingReminderId(id);
    try {
      const recipient = (o.reminderEmail || reminderStatus?.defaultRecipient || 'itzjustahmed@gmail.com').trim();
      const summaryLines: string[] = [];
      if (readiness) {
        summaryLines.push(
          readiness.canCover
            ? `Status: COVERABLE (+AED ${Math.round(readiness.surplusOrShortfall).toLocaleString()} buffer)`
            : `Status: NOT COVERABLE (Shortfall: AED ${Math.round(readiness.shortfall).toLocaleString()})`
        );
        summaryLines.push(`Invoices before due date: AED ${readiness.totalInvoicesBeforeDue.toLocaleString()}`);
        summaryLines.push(`Salaries before due date: AED ${readiness.totalSalariesBeforeDue.toLocaleString()} (${readiness.salariesBeforeDue.length} payouts)`);
        summaryLines.push(`Est. expenses before due date: AED ${readiness.estimatedExpensesBeforeDue.toLocaleString()}`);
        if (readiness.earlierObligationsRemaining > 0) {
          summaryLines.push(`Earlier unpaid obligations: AED ${readiness.earlierObligationsRemaining.toLocaleString()}`);
        }
        if (!readiness.canCover && readiness.actions.length > 0) {
          summaryLines.push(`Top action: ${readiness.actions[0].titleEn}`);
        }
      }

      const res = await fetch(buildApiUrl('/api/obligations/send-reminder'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: recipient,
          title: o.title,
          category: o.category,
          amount: o.amount,
          savedAmount: o.savedAmount || 0,
          dueDate: o.dueDate,
          notes: o.notes || '',
          readinessSummary: summaryLines.join(' | '),
          isTest: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Email service unavailable');
      }
      notify(
        isAr
          ? `تم إرسال تذكير البريد الإلكتروني إلى ${recipient}.`
          : `Reminder email sent to ${recipient}.`
      );
    } catch (err: any) {
      notify(
        err?.message ||
          (isAr
            ? 'تعذر إرسال البريد الإلكتروني — تحقق من إعدادات SMTP.'
            : 'Could not send email — check SMTP server configuration.'),
        'error'
      );
    } finally {
      setSendingReminderId(null);
    }
  };

  const handleSendSmtpTest = async () => {
    setTestingSmtp(true);
    try {
      const res = await fetch(buildApiUrl('/api/smtp/test'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'SMTP test failed');
      }
      const identity = `${data.fromName || 'Wingi Solutions'} <${data.fromAddress || 'info@wingico.com'}>`;
      notify(
        isAr
          ? `تم التحقق وإرسال بريد تجريبي إلى ${data.to} من ${identity}`
          : `SMTP verified — test email sent to ${data.to} from ${identity}.`
      );
    } catch (err: any) {
      notify(
        err?.message ||
          (isAr
            ? 'فشل اختبار SMTP — تحقق من إعدادات الخادم.'
            : 'SMTP test failed — check server environment variables.'),
        'error'
      );
    } finally {
      setTestingSmtp(false);
    }
  };

  const handleDeleteObligation = async (o: FinancialObligation) => {
    if (!o.id) return;
    try {
      await deleteDoc(doc(db, 'financial_obligations', o.id));
      notify(isAr ? 'تم حذف الالتزام.' : 'Obligation deleted.');
    } catch (err) {
      console.error('Error deleting obligation:', err);
      notify(isAr ? 'فشل الحذف.' : 'Delete failed.', 'error');
    }
  };

  const handleUpdateReserve = async (o: FinancialObligation) => {
    if (!o.id) return;
    const savedNum = Math.max(0, Number(reserveDraft) || 0);
    const nextStatus: ObligationStatus =
      o.status === 'paid' ? 'paid' : savedNum >= o.amount ? 'funded' : 'planned';
    try {
      await updateDoc(doc(db, 'financial_obligations', o.id), {
        savedAmount: Math.round(savedNum * 100) / 100,
        status: nextStatus,
        updatedAt: new Date().toISOString(),
      });
      setReserveEditingId(null);
      notify(isAr ? 'تم تحديث المبلغ المحجوز.' : 'Reserved amount updated.');
    } catch (err) {
      console.error('Error updating reserve:', err);
      notify(isAr ? 'فشل التحديث.' : 'Update failed.', 'error');
    }
  };

  const handleMarkPaid = async (o: FinancialObligation) => {
    if (!o.id) return;
    try {
      const nowIso = new Date().toISOString();
      await updateDoc(doc(db, 'financial_obligations', o.id), {
        status: 'paid',
        savedAmount: o.amount,
        updatedAt: nowIso,
      });

      // Automatically schedule next cycle for recurring obligations
      const recMonths = RECURRENCE_LABELS[o.recurrence]?.months || 0;
      if (recMonths > 0) {
        const nextDue = addMonthsToDateStr(o.dueDate, recMonths);
        await addDoc(collection(db, 'financial_obligations'), {
          title: o.title,
          category: o.category,
          amount: o.amount,
          savedAmount: 0,
          dueDate: nextDue,
          recurrence: o.recurrence,
          priority: o.priority,
          status: 'planned',
          notes: o.notes || '',
          createdBy: currentUser.name,
          createdById: currentUser.id,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        notify(
          isAr
            ? `تم السداد وجدولة الدورة التالية (${nextDue}).`
            : `Marked paid & scheduled next cycle (${nextDue}).`
        );
      } else {
        notify(isAr ? 'تم تعليم الالتزام كمدفوع.' : 'Obligation marked as paid.');
      }
    } catch (err) {
      console.error('Error marking paid:', err);
      notify(isAr ? 'فشل تحديث الحالة.' : 'Failed to mark as paid.', 'error');
    }
  };

  const handleSaveSalary = async (profile: UserProfile) => {
    const draft = salaryDrafts[profile.id];
    if (!draft) return;
    const salaryNum = Math.max(0, Number(draft.monthlySalary) || 0);
    const payDayNum = Math.min(31, Math.max(1, parseInt(draft.salaryPayDay, 10) || 1));

    setSavingSalaryId(profile.id);
    try {
      const docId = sanitizeId(profile.id || profile.email);
      await setDoc(
        doc(db, 'user_profiles', docId),
        {
          name: profile.name || 'Employee',
          role: profile.role || 'technician',
          email: profile.email || `${docId}@wingi.local`,
          monthlySalary: Math.round(salaryNum * 100) / 100,
          salaryPayDay: payDayNum,
          salaryActive: Boolean(draft.salaryActive),
          salaryNotes: draft.salaryNotes.trim().slice(0, 500),
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      notify(
        isAr
          ? `تم حفظ راتب ${profile.name} (${salaryNum.toLocaleString()} د.إ).`
          : `Saved salary for ${profile.name} (${formatAed(salaryNum)}).`
      );
    } catch (err) {
      console.error('Error saving employee salary:', err);
      notify(isAr ? 'فشل حفظ الراتب.' : 'Failed to save salary.', 'error');
    } finally {
      setSavingSalaryId(null);
    }
  };

  // Defense-in-depth access check
  if (!isAuthorized) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center">
          <Lock className="w-6 h-6" />
        </div>
        <h3 className="text-lg font-bold text-slate-900 dark:text-white">
          {isAr ? 'مخصص للمالك والمدير فقط' : 'Owner & Manager Access Only'}
        </h3>
        <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
          {isAr
            ? 'هذا القسم يحتوي على بيانات الرواتب والالتزامات المالية المستقبلية وصافي الأرباح.'
            : 'This workspace contains employee payroll, future financial obligations, and company profit calculations.'}
        </p>
      </div>
    );
  }

  // Waterfall percentages for Profit Summary bar
  const totalBase = Math.max(
    1,
    cashRevenueSummary.totalExpectedCash,
    operatingExpensesThisMonth + payrollSummary.totalMonthlyPayroll + obligationsPlan.totalMonthlyCut
  );
  const expPct = Math.round((operatingExpensesThisMonth / totalBase) * 100);
  const salPct = Math.round((payrollSummary.totalMonthlyPayroll / totalBase) * 100);
  const cutPct = Math.round((obligationsPlan.totalMonthlyCut / totalBase) * 100);
  const freePct = Math.max(0, 100 - expPct - salPct - cutPct);

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Toast */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-[90] px-4 py-3 rounded-xl shadow-xl border text-xs font-bold flex items-center gap-2 ${
            toast.type === 'error'
              ? 'bg-rose-600 text-white border-rose-700'
              : 'bg-slate-900 text-white border-slate-700'
          }`}
        >
          {toast.type === 'error' ? <AlertTriangle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Header + Month Switcher + View Switch */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-[#0d949b] dark:text-[#4ad6dc] flex items-center justify-center border border-teal-200 dark:border-teal-800">
              <Wallet className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-tight">
                {isAr ? 'الالتزامات المستقبلية والأرباح والرواتب' : 'Profit Summary, Obligations & Payroll'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isAr
                  ? 'خطة استقطاع من الأرباح الشهرية لتغطية الالتزامات والرواتب'
                  : 'Readiness planner deducting expenses & salaries from due client revenue'}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Month Switcher */}
          <div className="inline-flex items-center bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-1">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="p-1.5 rounded-lg hover:bg-white dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition cursor-pointer"
              aria-label="Previous month"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-3 text-xs font-bold text-slate-800 dark:text-slate-100 min-w-[115px] text-center">
              {monthLabel}
            </span>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className="p-1.5 rounded-lg hover:bg-white dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition cursor-pointer"
              aria-label="Next month"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Sub-view Switch */}
          <div className="inline-flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
            {[
              { id: 'profit' as InnerView, label: isAr ? 'ملخص الربح' : 'Profit Summary', icon: TrendingUp },
              {
                id: 'obligations' as InnerView,
                label: isAr ? `الالتزامات (${obligationsPlan.plannedItems.length})` : `Obligations (${obligationsPlan.plannedItems.length})`,
                icon: ShieldCheck,
              },
              {
                id: 'salaries' as InnerView,
                label: isAr ? `الرواتب (${payrollSummary.countOnPayroll})` : `Salaries (${payrollSummary.countOnPayroll})`,
                icon: Users,
              },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = innerView === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setInnerView(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-slate-900 text-[#0d949b] dark:text-[#4ad6dc] shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* ================================================================ */}
      {/* VIEW 1: PROFIT SUMMARY                                           */}
      {/* ================================================================ */}
      {innerView === 'profit' && (
        <div className="space-y-5">
          {/* 6 KPI Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {/* Revenue (Due This Month) */}
            <div className="bg-slate-950 text-white rounded-2xl p-4 border border-slate-800 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span>{isAr ? 'الإيراد المتوقع (المستحقون هذا الشهر)' : 'Revenue (Due This Month)'}</span>
                <TrendingUp className="w-4 h-4 text-teal-400" />
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums">
                {formatAed(cashRevenueSummary.totalExpectedCash)}
              </div>
              <p className="text-[11px] text-slate-400 tabular-nums">
                {isAr
                  ? `${cashRevenueSummary.dueClients.length} عميل مستحق · ${cashRevenueSummary.skippedClients.length} غير مستحق/مقدم`
                  : `${cashRevenueSummary.dueClients.length} due · ${cashRevenueSummary.skippedClients.length} skipped (non-monthly/prepaid)`}
              </p>
            </div>

            {/* Collected This Month */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{isAr ? 'المحصل فعلياً هذا الشهر' : 'Actually Collected'}</span>
                <Banknote className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatAed(collectedThisMonth)}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {cashRevenueSummary.totalExpectedCash > 0
                  ? `${Math.min(999, Math.round((collectedThisMonth / cashRevenueSummary.totalExpectedCash) * 100))}% ${isAr ? 'من المستحق' : 'of due revenue'}`
                  : isAr ? 'لا توجد دفعات مستحقة' : 'No due invoices this month'}
              </p>
            </div>

            {/* Operating Expenses */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{isAr ? 'المصروفات التشغيلية (المشتريات)' : 'Operating Expenses'}</span>
                <TrendingDown className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400">
                - {formatAed(operatingExpensesThisMonth)}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {isAr
                  ? `المتوسط الشهري: ${formatAed(avgMonthlyOperatingExpenses)}`
                  : `3-mo avg: ${formatAed(avgMonthlyOperatingExpenses)}`}
              </p>
            </div>

            {/* Employee Salaries */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{isAr ? 'رواتب الموظفين الشهرية' : 'Employee Salaries (Payroll)'}</span>
                <Users className="w-4 h-4 text-purple-600 dark:text-purple-400" />
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-purple-700 dark:text-purple-400">
                - {formatAed(payrollSummary.totalMonthlyPayroll)}
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span>{payrollSummary.countOnPayroll} {isAr ? 'موظف نشط' : 'active staff'}</span>
                <button
                  type="button"
                  onClick={() => setInnerView('salaries')}
                  className="font-semibold text-[#0d949b] dark:text-[#4ad6dc] hover:underline cursor-pointer"
                >
                  {isAr ? 'تعديل الرواتب' : 'Edit payroll'}
                </button>
              </div>
            </div>

            {/* Net Profit Before Obligations */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{isAr ? 'صافي الربح (قبل الالتزامات)' : 'Net Profit (Before Reserves)'}</span>
                <Wallet className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              </div>
              <div
                className={`text-2xl font-bold font-mono tabular-nums ${
                  netProfitBeforeObligations >= 0
                    ? 'text-slate-900 dark:text-white'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatAed(netProfitBeforeObligations)}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {isAr
                  ? `على أساس المحصل: ${formatAed(cashProfitCollectedBasis)}`
                  : `Collected cash net: ${formatAed(cashProfitCollectedBasis)}`}
              </p>
            </div>

            {/* Free Profit After Obligation Cut */}
            <div
              className={`rounded-2xl p-4 border space-y-1.5 ${
                obligationsPlan.freeProfitAfterCuts >= 0
                  ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800'
                  : 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800'
              }`}
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300">
                <span>{isAr ? 'الربح الحر بعد استقطاع الالتزامات' : 'Free Profit (After Plan Cut)'}</span>
                {obligationsPlan.freeProfitAfterCuts >= 0 ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                )}
              </div>
              <div
                className={`text-2xl font-bold font-mono tabular-nums ${
                  obligationsPlan.freeProfitAfterCuts >= 0
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : 'text-rose-700 dark:text-rose-300'
                }`}
              >
                {formatAed(obligationsPlan.freeProfitAfterCuts)}
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-600 dark:text-slate-400 tabular-nums">
                  {isAr ? 'الاستقطاع الشهري:' : 'Monthly cut:'} {formatAed(obligationsPlan.totalMonthlyCut)}
                </span>
                <button
                  type="button"
                  onClick={() => setInnerView('obligations')}
                  className="font-semibold text-[#0d949b] dark:text-[#4ad6dc] hover:underline cursor-pointer"
                >
                  {isAr ? 'عرض الخطة' : 'Open plan'}
                </button>
              </div>
            </div>
          </div>

          {/* Allocation Breakdown Bar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {isAr ? `توزيع إيرادات شهر ${monthLabel}` : `Revenue Allocation — ${monthLabel}`}
              </h3>
              <span
                className={`text-xs font-bold ${
                  obligationsPlan.overallStatus === 'ready'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : obligationsPlan.overallStatus === 'tight'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {obligationsPlan.overallStatus === 'ready'
                  ? isAr ? 'جاهز للالتزامات القادمة ✓' : 'Ready for upcoming obligations ✓'
                  : obligationsPlan.overallStatus === 'tight'
                    ? isAr ? 'هامش ضيق — راقب التحصيل' : 'Tight margin — monitor collections'
                    : isAr
                      ? `عجز شهري قدره ${formatAed(Math.abs(obligationsPlan.freeProfitAfterCuts))}`
                      : `Monthly shortfall: ${formatAed(Math.abs(obligationsPlan.freeProfitAfterCuts))}`}
              </span>
            </div>

            <div className="h-4 w-full rounded-full overflow-hidden flex bg-slate-100 dark:bg-slate-800">
              {expPct > 0 && <div className="bg-amber-500 h-full transition-all" style={{ width: `${expPct}%` }} title={`Expenses ${expPct}%`} />}
              {salPct > 0 && <div className="bg-purple-500 h-full transition-all" style={{ width: `${salPct}%` }} title={`Salaries ${salPct}%`} />}
              {cutPct > 0 && <div className="bg-sky-500 h-full transition-all" style={{ width: `${cutPct}%` }} title={`Obligations Cut ${cutPct}%`} />}
              {freePct > 0 && <div className="bg-emerald-500 h-full transition-all" style={{ width: `${freePct}%` }} title={`Free Profit ${freePct}%`} />}
            </div>

            <div className="flex flex-wrap gap-4 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                {isAr ? 'مصروفات' : 'Expenses'}: {expPct}%
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-purple-500" />
                {isAr ? 'رواتب' : 'Salaries'}: {salPct}%
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-sky-500" />
                {isAr ? 'استقطاع الالتزامات' : 'Obligation Cut'}: {cutPct}%
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                {isAr ? 'ربح حر' : 'Free Profit'}: {freePct}%
              </span>
            </div>
          </div>

          {/* Client Payment Schedule Breakdown for Selected Month */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {isAr ? `تفصيل العملاء لشهر ${monthLabel}` : `Client Payment Breakdown — ${monthLabel}`}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isAr
                    ? 'الإيراد الشهري يُحسب فقط من العملاء المستحق دفعهم هذا الشهر'
                    : 'Monthly revenue counts only clients whose payment cycle is due this month'}
                </p>
              </div>
              <div className="inline-flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setClientListMode('due')}
                  className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                    clientListMode === 'due'
                      ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {isAr ? `مستحقون (${cashRevenueSummary.dueClients.length})` : `Due (${cashRevenueSummary.dueClients.length})`}
                </button>
                <button
                  type="button"
                  onClick={() => setClientListMode('skipped')}
                  className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                    clientListMode === 'skipped'
                      ? 'bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {isAr ? `مستثنون (${cashRevenueSummary.skippedClients.length})` : `Skipped (${cashRevenueSummary.skippedClients.length})`}
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400 uppercase text-[10px] tracking-wider">
                  <tr>
                    <th className="px-4 py-3">{isAr ? 'العميل' : 'Client'}</th>
                    <th className="px-4 py-3">{isAr ? 'خطة الدفع' : 'Payment Plan'}</th>
                    <th className="px-4 py-3">{isAr ? 'تاريخ البدء' : 'Start Date'}</th>
                    <th className="px-4 py-3">
                      {clientListMode === 'due'
                        ? isAr ? 'الفترة المغطاة' : 'Billing Cycle'
                        : isAr ? 'موعد الاستحقاق القادم' : 'Next Due'}
                    </th>
                    <th className="px-4 py-3 text-right">
                      {clientListMode === 'due'
                        ? isAr ? 'المبلغ المستحق' : 'Invoice Amount'
                        : isAr ? 'قيمة الدفعة القادمة' : 'Next Invoice'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(clientListMode === 'due' ? cashRevenueSummary.dueClients : cashRevenueSummary.skippedClients).length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                        {isAr ? 'لا توجد سجلات في هذه القائمة.' : 'No clients in this category for the selected month.'}
                      </td>
                    </tr>
                  ) : (
                    (clientListMode === 'due' ? cashRevenueSummary.dueClients : cashRevenueSummary.skippedClients).map(
                      ({ client, schedule }) => (
                        <tr key={client.id || client.name} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                            {isAr && client.nameAr ? client.nameAr : client.name}
                          </td>
                          <td className="px-4 py-3">
                            <span className="px-2 py-0.5 rounded-md border text-[10px] font-semibold bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                              {isAr ? schedule.cycleLabelAr : schedule.cycleLabelEn}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-500 dark:text-slate-400">
                            {client.startDate || '—'}
                          </td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                            {clientListMode === 'due'
                              ? schedule.periodRangeLabel
                              : schedule.isCoveredPrepaid
                                ? `${isAr ? 'مدفوع حتى' : 'Paid thru'} ${client.paidThroughDate}`
                                : schedule.nextDueLabel}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                            {formatAed(schedule.cycleAmount)}
                          </td>
                        </tr>
                      )
                    )
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================ */}
      {/* VIEW 2: FUTURE FINANCIAL OBLIGATIONS & READINESS PLANNER          */}
      {/* ================================================================ */}
      {innerView === 'obligations' && (
        <div className="space-y-5">
          {/* Readiness Summary Banner */}
          <div className="bg-slate-950 text-white rounded-2xl p-5 border border-slate-800 grid grid-cols-2 lg:grid-cols-5 gap-4">
            <div>
              <span className="block text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                {isAr ? 'إجمالي الالتزامات القادمة' : 'Total Upcoming'}
              </span>
              <span className="text-xl font-bold font-mono tabular-nums mt-0.5 block">
                {formatAed(obligationsPlan.totalUpcomingAmount)}
              </span>
            </div>
            <div>
              <span className="block text-[10px] uppercase tracking-wider text-emerald-400 font-semibold">
                {isAr ? 'المحجوز حالياً' : 'Saved / Reserved'}
              </span>
              <span className="text-xl font-bold font-mono tabular-nums text-emerald-300 mt-0.5 block">
                {formatAed(obligationsPlan.totalSavedSoFar)}
              </span>
            </div>
            <div>
              <span className="block text-[10px] uppercase tracking-wider text-amber-400 font-semibold">
                {isAr ? 'المتبقي المطلوب' : 'Remaining Needed'}
              </span>
              <span className="text-xl font-bold font-mono tabular-nums text-amber-300 mt-0.5 block">
                {formatAed(obligationsPlan.totalRemainingNeeded)}
              </span>
            </div>
            <div>
              <span className="block text-[10px] uppercase tracking-wider text-sky-400 font-semibold">
                {isAr ? 'الاستقطاع الشهري المطلوب' : 'Monthly Profit Cut'}
              </span>
              <span className="text-xl font-bold font-mono tabular-nums text-sky-300 mt-0.5 block">
                {formatAed(obligationsPlan.totalMonthlyCut)}
              </span>
            </div>
            <div className="col-span-2 lg:col-span-1 flex flex-col justify-center">
              <span
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border ${
                  obligationsPlan.overallStatus === 'ready'
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : obligationsPlan.overallStatus === 'tight'
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                      : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                }`}
              >
                {obligationsPlan.overallStatus === 'ready' ? (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{isAr ? 'جاهز للسداد' : 'READY'}</span>
                  </>
                ) : obligationsPlan.overallStatus === 'tight' ? (
                  <>
                    <Clock className="w-4 h-4" />
                    <span>{isAr ? 'هامش ضيق' : 'TIGHT'}</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-4 h-4" />
                    <span>{isAr ? 'يوجد عجز' : 'SHORTFALL'}</span>
                  </>
                )}
              </span>
            </div>
          </div>

          {/* 7-Day Email Reminder Schedule Banner */}
          <div
            className={`rounded-2xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs ${
              reminderStatus?.smtpConfigured
                ? 'bg-teal-50/70 dark:bg-teal-950/30 border-teal-200 dark:border-teal-800/70 text-teal-900 dark:text-teal-200'
                : 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200'
            }`}
          >
            <div className="flex items-start sm:items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-white/80 dark:bg-slate-900/60 border border-current/15 flex items-center justify-center shrink-0">
                <Bell className="w-4 h-4" />
              </div>
              <div className="space-y-0.5">
                <p className="font-bold">
                  {isAr
                    ? 'تذكير تلقائي قبل 7 أيام من الاستحقاق — يومياً 3 مرات (8:00 ص · 5:00 م · 12:00 ص)'
                    : '7-Day Automatic Email Reminders — Daily at 8:00 AM · 5:00 PM · 12:00 AM (UAE time)'}
                </p>
                <p className="text-[11px] opacity-85">
                  {reminderStatus?.smtpConfigured
                    ? isAr
                      ? `خدمة البريد مفعّلة · المرسل: ${reminderStatus.fromName || 'Wingi Solutions'} <${reminderStatus.fromAddress || 'info@wingico.com'}> · ${reminderStatus.tlsMode || 'STARTTLS'} · المستلم: ${reminderStatus.defaultRecipient}`
                      : `Email delivery active · From: ${reminderStatus.fromName || 'Wingi Solutions'} <${reminderStatus.fromAddress || 'info@wingico.com'}> · ${reminderStatus.tlsMode || 'STARTTLS'} · To: ${reminderStatus.defaultRecipient}`
                    : isAr
                      ? `تم جدولة التذكيرات إلى ${reminderStatus?.defaultRecipient || 'itzjustahmed@gmail.com'} (اضبط SMTP_HOST و SMTP_PORT و SMTP_USER و SMTP_PASS و SMTP_FROM في إعدادات الخادم).`
                      : `Scheduled for ${reminderStatus?.defaultRecipient || 'itzjustahmed@gmail.com'} — configure SMTP_HOST, SMTP_PORT (587), SMTP_USER, SMTP_PASS & SMTP_FROM on the server to enable unattended delivery.`}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
              <button
                type="button"
                onClick={handleSendSmtpTest}
                disabled={testingSmtp || !reminderStatus?.smtpConfigured}
                title={
                  !reminderStatus?.smtpConfigured
                    ? isAr ? 'اضبط متغيرات SMTP أولاً' : 'Configure SMTP env vars on the server first'
                    : isAr ? 'إرسال بريد اختباري للتحقق من المرسل والاتصال' : 'Verify connection and send a test email'
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/85 dark:bg-slate-900/70 border border-current/20 text-[10px] font-bold uppercase tracking-wide hover:bg-white dark:hover:bg-slate-900 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                <Send className={`w-3 h-3 ${testingSmtp ? 'animate-pulse' : ''}`} />
                {testingSmtp
                  ? isAr ? 'جاري الاختبار...' : 'Testing...'
                  : isAr ? 'اختبار SMTP' : 'Test SMTP'}
              </button>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/75 dark:bg-slate-900/60 border border-current/15 text-[10px] font-bold uppercase tracking-wide">
                <Mail className="w-3 h-3" />
                {reminderStatus?.smtpConfigured
                  ? isAr ? 'نشط' : 'Live'
                  : isAr ? 'بانتظار SMTP' : 'Pending SMTP'}
              </span>
            </div>
          </div>

          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
              <div className="relative flex-1 max-w-xs">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder={isAr ? 'ابحث عن التزام...' : 'Search obligations...'}
                  className="w-full pl-9 pr-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0d949b]/40"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                <option value="all">{isAr ? 'الكل' : 'All Statuses'}</option>
                <option value="planned">{isAr ? 'مخطط' : 'Planned'}</option>
                <option value="funded">{isAr ? 'ممّول' : 'Funded'}</option>
                <option value="paid">{isAr ? 'مدفوع' : 'Paid'}</option>
              </select>
            </div>

            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#0d949b] hover:bg-[#0b7e84] text-white rounded-xl text-xs font-bold shadow-sm transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{isAr ? 'إضافة التزام مستقبلي' : 'Add Obligation'}</span>
            </button>
          </div>

          {/* Obligations List */}
          {loadingObligations ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center text-xs text-slate-400">
              {isAr ? 'جاري تحميل الالتزامات...' : 'Loading obligations...'}
            </div>
          ) : filteredObligations.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-10 text-center space-y-2">
              <Calendar className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                {isAr ? 'لا توجد التزامات مسجلة بعد' : 'No financial obligations recorded yet'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isAr
                  ? 'أضف الإيجار أو التأشيرات أو الرخصة التجارية أو الأقساط ليحسب النظام خطة الاستقطاع الشهري.'
                  : 'Add rent, visas, trade license, insurance, or loans to generate your monthly profit-cut plan.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {filteredObligations.map((o) => {
                const plan = obligationsPlan.planById.get(o.id || '');
                const readiness = windowReadinessMap.get(o.id || '');
                const cat = CATEGORY_META[o.category] || CATEGORY_META.other;
                const pri = PRIORITY_BADGE[o.priority] || PRIORITY_BADGE.medium;
                const rec = RECURRENCE_LABELS[o.recurrence] || RECURRENCE_LABELS.once;
                const saved = Math.max(0, Number(o.savedAmount) || 0);
                const pct = o.amount > 0 ? Math.min(100, Math.round((saved / o.amount) * 100)) : 100;
                const cannotCover = o.status !== 'paid' && Boolean(readiness && !readiness.canCover);
                const actionsExpanded =
                  expandedActionIds[o.id || ''] !== undefined
                    ? expandedActionIds[o.id || '']
                    : cannotCover;

                return (
                  <div
                    key={o.id}
                    className={`bg-white dark:bg-slate-900 border rounded-2xl p-4 space-y-3 transition ${
                      o.status === 'paid'
                        ? 'border-slate-200 dark:border-slate-800 opacity-70'
                        : cannotCover || plan?.readiness === 'shortfall'
                          ? 'border-rose-300 dark:border-rose-800'
                          : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-bold text-slate-900 dark:text-white">{o.title}</h4>
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${cat.tone}`}>
                            {isAr ? cat.ar : cat.en}
                          </span>
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${pri.cls}`}>
                            {isAr ? pri.ar : pri.en}
                          </span>
                          {o.recurrence !== 'once' && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                              <RefreshCw className="w-2.5 h-2.5" />
                              {isAr ? rec.ar : rec.en}
                            </span>
                          )}
                          {readiness?.isInReminderWindow && o.reminderEnabled !== false && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                              <Bell className="w-2.5 h-2.5" />
                              {isAr ? 'تنبيه 7 أيام (3× يومياً)' : '7-Day Email Alert'}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          <span>
                            {isAr ? 'الاستحقاق:' : 'Due:'}{' '}
                            <strong className="text-slate-800 dark:text-slate-200 font-mono">{o.dueDate}</strong>
                          </span>
                          {readiness && o.status !== 'paid' && (
                            <span
                              className={
                                readiness.isOverdue
                                  ? 'text-rose-600 dark:text-rose-400 font-bold'
                                  : readiness.daysUntilDue <= 7
                                    ? 'text-amber-600 dark:text-amber-400 font-bold'
                                    : ''
                              }
                            >
                              {readiness.isOverdue
                                ? isAr
                                  ? `متأخر بـ ${Math.abs(readiness.daysUntilDue)} يوم`
                                  : `${Math.abs(readiness.daysUntilDue)}d overdue`
                                : readiness.daysUntilDue === 0
                                  ? isAr
                                    ? 'مستحق اليوم'
                                    : 'Due today'
                                  : isAr
                                    ? `${readiness.daysUntilDue} يوم متبقٍ`
                                    : `${readiness.daysUntilDue}d left`}
                            </span>
                          )}
                          {plan && (
                            <span>
                              {plan.monthsLeft} {isAr ? 'شهر متبقي' : plan.monthsLeft === 1 ? 'month left' : 'months left'}
                            </span>
                          )}
                          {o.notes && <span className="truncate max-w-sm">• {o.notes}</span>}
                        </div>
                      </div>

                      <div className="text-right">
                        <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                          {formatAed(o.amount)}
                        </div>
                        {o.status === 'paid' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {isAr ? 'تم السداد' : 'Paid'}
                          </span>
                        ) : readiness ? (
                          readiness.canCover ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {isAr ? 'قابل للتغطية' : 'COVERABLE'} (+{formatAed(readiness.surplusOrShortfall)})
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              {isAr ? 'غير قابل للتغطية' : 'NOT COVERABLE'} (-{formatAed(readiness.shortfall)})
                            </span>
                          )
                        ) : null}
                      </div>
                    </div>

                    {/* Progress bar */}
                    <div className="space-y-1">
                      <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            o.status === 'paid' || pct >= 100
                              ? 'bg-emerald-500'
                              : cannotCover
                                ? 'bg-rose-500'
                                : 'bg-[#0d949b]'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        <span>
                          {isAr ? 'المحجوز:' : 'Reserved:'} <strong className="text-slate-800 dark:text-slate-200">{formatAed(saved)}</strong> ({pct}%)
                        </span>
                        {o.status !== 'paid' && (
                          <span>
                            {isAr ? 'المتبقي:' : 'Remaining:'} <strong className="text-slate-800 dark:text-slate-200">{formatAed(Math.max(0, o.amount - saved))}</strong>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Exact Date-Window Coverage Breakdown */}
                    {o.status !== 'paid' && readiness && (
                      <div
                        className={`rounded-xl border p-3 space-y-2.5 text-[11px] ${
                          readiness.canCover
                            ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200/80 dark:border-emerald-800/60'
                            : 'bg-rose-50/50 dark:bg-rose-950/20 border-rose-200/80 dark:border-rose-800/60'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-slate-800 dark:text-slate-100">
                            {isAr
                              ? `حساب السيولة حتى تاريخ الاستحقاق (${o.dueDate})`
                              : `Date-Window Cashflow Before ${o.dueDate}`}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md font-bold font-mono tabular-nums ${
                              readiness.canCover
                                ? 'bg-emerald-600 text-white'
                                : 'bg-rose-600 text-white'
                            }`}
                          >
                            {readiness.canCover
                              ? `${isAr ? 'فائض' : 'Buffer'}: +${formatAed(readiness.surplusOrShortfall)}`
                              : `${isAr ? 'العجز' : 'Shortfall'}: -${formatAed(readiness.shortfall)}`}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 tabular-nums">
                          <div className="bg-white/80 dark:bg-slate-900/70 rounded-lg p-2 border border-slate-200/70 dark:border-slate-700/60">
                            <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                              {isAr ? 'فواتير قبل الاستحقاق' : 'Invoices Before Due'}
                            </span>
                            <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                              +{formatAed(readiness.totalInvoicesBeforeDue)}
                            </strong>
                            <span className="block text-[9px] text-slate-400 mt-0.5">
                              {isAr
                                ? `متأخر ${Math.round(readiness.overdueTotal)} · صادر ${Math.round(readiness.upcomingExistingTotal)} · متوقع ${Math.round(readiness.projectedTotal)}`
                                : `Ovd ${Math.round(readiness.overdueTotal).toLocaleString()} · Iss ${Math.round(readiness.upcomingExistingTotal).toLocaleString()} · Prj ${Math.round(readiness.projectedTotal).toLocaleString()}`}
                            </span>
                          </div>

                          <div className="bg-white/80 dark:bg-slate-900/70 rounded-lg p-2 border border-slate-200/70 dark:border-slate-700/60">
                            <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                              {isAr ? 'رواتب قبل الاستحقاق' : 'Salaries Before Due'}
                            </span>
                            <strong className="font-mono text-rose-700 dark:text-rose-400">
                              -{formatAed(readiness.totalSalariesBeforeDue)}
                            </strong>
                            <span className="block text-[9px] text-slate-400 mt-0.5">
                              {readiness.salariesBeforeDue.length}{' '}
                              {isAr ? 'دفعة راتب مجدولة' : 'scheduled payout(s)'}
                            </span>
                          </div>

                          <div className="bg-white/80 dark:bg-slate-900/70 rounded-lg p-2 border border-slate-200/70 dark:border-slate-700/60">
                            <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                              {isAr ? 'مصاريف تقديرية' : 'Est. Expenses'}
                            </span>
                            <strong className="font-mono text-amber-700 dark:text-amber-400">
                              -{formatAed(readiness.estimatedExpensesBeforeDue)}
                            </strong>
                            <span className="block text-[9px] text-slate-400 mt-0.5">
                              {isAr ? 'نسبة من متوسط 3 أشهر' : 'Prorated 3-mo avg'}
                            </span>
                          </div>

                          <div className="bg-white/80 dark:bg-slate-900/70 rounded-lg p-2 border border-slate-200/70 dark:border-slate-700/60">
                            <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                              {isAr ? 'التزامات أسبق' : 'Earlier Obligations'}
                            </span>
                            <strong className="font-mono text-slate-700 dark:text-slate-200">
                              -{formatAed(readiness.earlierObligationsRemaining)}
                            </strong>
                            <span className="block text-[9px] text-slate-400 mt-0.5">
                              {readiness.earlierObligations.length}{' '}
                              {isAr ? 'التزام غير مدفوع' : 'unpaid earlier'}
                            </span>
                          </div>

                          <div className="bg-white/80 dark:bg-slate-900/70 rounded-lg p-2 border border-slate-200/70 dark:border-slate-700/60 col-span-2 sm:col-span-1">
                            <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                              {isAr ? 'المتاح قبل الالتزام' : 'Available Cash'}
                            </span>
                            <strong
                              className={`font-mono ${
                                readiness.availableBeforeObligation >= o.amount
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-rose-700 dark:text-rose-400'
                              }`}
                            >
                              {formatAed(readiness.availableBeforeObligation)}
                            </strong>
                            <span className="block text-[9px] text-slate-400 mt-0.5">
                              {isAr ? `يشمل المحجوز ${formatAed(saved)}` : `Incl. ${formatAed(saved)} saved`}
                            </span>
                          </div>
                        </div>

                        {/* Action Plan ("What To Do") */}
                        {readiness.actions.length > 0 && (
                          <div className="pt-1.5 border-t border-current/10">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedActionIds((prev) => ({
                                  ...prev,
                                  [o.id || '']: !actionsExpanded,
                                }))
                              }
                              className="w-full flex items-center justify-between gap-2 text-left font-bold text-rose-800 dark:text-rose-200 cursor-pointer"
                            >
                              <span className="inline-flex items-center gap-1.5">
                                <Lightbulb className="w-3.5 h-3.5" />
                                {isAr
                                  ? `ماذا تفعل لتغطية الالتزام (${readiness.actions.length} خطوات)`
                                  : `What To Do To Cover This (${readiness.actions.length} steps)`}
                              </span>
                              {actionsExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>

                            {actionsExpanded && (
                              <ul className="mt-2 space-y-1.5">
                                {readiness.actions.map((act) => (
                                  <li
                                    key={act.id}
                                    className="bg-white/90 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-700/70 rounded-lg px-2.5 py-2 flex items-start justify-between gap-2"
                                  >
                                    <div className="space-y-0.5">
                                      <p className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                                        <span
                                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                            act.priority === 'critical'
                                              ? 'bg-rose-500'
                                              : act.priority === 'high'
                                                ? 'bg-amber-500'
                                                : 'bg-sky-500'
                                          }`}
                                        />
                                        {isAr ? act.titleAr : act.titleEn}
                                      </p>
                                      <p className="text-[10px] text-slate-600 dark:text-slate-300 leading-relaxed">
                                        {isAr ? act.detailAr : act.detailEn}
                                      </p>
                                    </div>
                                    {act.amountImpact ? (
                                      <span className="shrink-0 font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                                        {formatAed(act.amountImpact)}
                                      </span>
                                    ) : null}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Actions */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex flex-wrap items-center gap-2">
                        {o.status !== 'paid' && reserveEditingId === o.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <input
                              type="number"
                              min="0"
                              value={reserveDraft}
                              onChange={(e) => setReserveDraft(e.target.value)}
                              className="w-28 px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-xs font-mono"
                              placeholder="AED"
                            />
                            <button
                              type="button"
                              onClick={() => handleUpdateReserve(o)}
                              className="px-2.5 py-1.5 bg-[#0d949b] text-white rounded-lg text-xs font-semibold cursor-pointer"
                            >
                              {isAr ? 'حفظ' : 'Save'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setReserveEditingId(null)}
                              className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          o.status !== 'paid' && (
                            <button
                              type="button"
                              onClick={() => {
                                setReserveEditingId(o.id || null);
                                setReserveDraft(String(saved));
                              }}
                              className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold transition cursor-pointer"
                            >
                              {isAr ? 'تحديث المحجوز' : 'Update Reserve'}
                            </button>
                          )
                        )}
                        {o.status !== 'paid' && (
                          <button
                            type="button"
                            onClick={() => handleMarkPaid(o)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-lg text-xs font-semibold transition cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{isAr ? 'تم السداد' : 'Mark Paid'}</span>
                          </button>
                        )}
                        {o.status !== 'paid' && (
                          <button
                            type="button"
                            disabled={sendingReminderId === (o.id || o.title)}
                            onClick={() => handleSendObligationReminder(o, readiness)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 bg-sky-50 dark:bg-sky-950/50 hover:bg-sky-100 dark:hover:bg-sky-900/50 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 rounded-lg text-xs font-semibold transition cursor-pointer disabled:opacity-60"
                          >
                            <Send className="w-3 h-3" />
                            <span>
                              {sendingReminderId === (o.id || o.title)
                                ? isAr ? 'جاري الإرسال...' : 'Sending...'
                                : isAr ? 'إرسال تذكير الآن' : 'Send Email Now'}
                            </span>
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(o)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-[#0d949b] hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                          title={isAr ? 'تعديل' : 'Edit'}
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteObligation(o)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
                          title={isAr ? 'حذف' : 'Delete'}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* 6-Month Cashflow & Readiness Forecast Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {isAr ? 'توقعات الجاهزية والتدفق النقدي لـ 6 أشهر' : '6-Month Readiness & Cashflow Forecast'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isAr
                  ? 'يحتسب إيراد كل شهر حسب خطط الدفع المستحقة في ذلك الشهر، مخصوماً منه المصروفات والرواتب والالتزامات.'
                  : 'Projects revenue from clients actually due each month minus expenses, payroll, and due obligations.'}
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400 uppercase text-[10px] tracking-wider">
                  <tr>
                    <th className="px-4 py-3">{isAr ? 'الشهر' : 'Month'}</th>
                    <th className="px-4 py-3 text-right">{isAr ? 'إيراد مستحق' : 'Due Revenue'}</th>
                    <th className="px-4 py-3 text-right">{isAr ? 'مصروفات' : 'Expenses'}</th>
                    <th className="px-4 py-3 text-right">{isAr ? 'رواتب' : 'Payroll'}</th>
                    <th className="px-4 py-3 text-right">{isAr ? 'التزامات مستحقة' : 'Obligations Due'}</th>
                    <th className="px-4 py-3 text-right">{isAr ? 'الصافي' : 'Net'}</th>
                    <th className="px-4 py-3 text-right">{isAr ? 'الرصيد التراكمي' : 'Cumulative'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums font-mono">
                  {sixMonthForecast.map((row) => (
                    <tr key={row.key} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3 font-sans font-semibold text-slate-900 dark:text-white">
                        {row.label}
                        <span className="block text-[10px] font-normal text-slate-400">
                          {row.dueClientsCount} {isAr ? 'عميل مستحق' : 'due clients'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right text-slate-900 dark:text-white font-semibold">
                        {row.expectedRevenue.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right text-amber-700 dark:text-amber-400">
                        -{row.operatingExp.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right text-purple-700 dark:text-purple-400">
                        -{row.payroll.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right text-rose-700 dark:text-rose-400">
                        {row.obligationsDue > 0 ? (
                          <span title={row.obligationsDueTitles.join(', ')}>
                            -{row.obligationsDue.toLocaleString()}
                          </span>
                        ) : (
                          '0'
                        )}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-bold ${
                          row.netAfterAll >= 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {row.netAfterAll.toLocaleString()}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-bold ${
                          row.cumulativeCash >= 0
                            ? 'text-slate-900 dark:text-white'
                            : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {row.cumulativeCash.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================ */}
      {/* VIEW 3: EMPLOYEE SALARIES & PAY DAYS                             */}
      {/* ================================================================ */}
      {innerView === 'salaries' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-slate-950 text-white rounded-2xl p-4 border border-slate-800">
              <span className="block text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                {isAr ? 'إجمالي الرواتب الشهرية' : 'Total Monthly Payroll'}
              </span>
              <span className="text-xl font-bold font-mono tabular-nums mt-1 block">
                {formatAed(payrollSummary.totalMonthlyPayroll)}
              </span>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800">
              <span className="block text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">
                {isAr ? 'الموظفون النشطون' : 'Staff on Payroll'}
              </span>
              <span className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1 block">
                {payrollSummary.countOnPayroll} / {userProfiles.length}
              </span>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800">
              <span className="block text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">
                {isAr ? 'متوسط الراتب' : 'Average Salary'}
              </span>
              <span className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1 block">
                {formatAed(payrollSummary.avgSalary)}
              </span>
            </div>
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800">
              <span className="block text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-semibold">
                {isAr ? 'يوم الصرف القادم' : 'Next Pay Day'}
              </span>
              <span className="text-lg font-bold text-[#0d949b] dark:text-[#4ad6dc] mt-1 block truncate">
                {payrollSummary.nextPayDay
                  ? `${isAr ? 'يوم' : 'Day'} ${payrollSummary.nextPayDay}`
                  : '—'}
              </span>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {isAr ? 'رواتب الموظفين وأيام الصرف' : 'Employee Salaries & Pay Days'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isAr
                  ? 'يتم احتساب جميع الرواتب النشطة تلقائياً كمصروف شهري في ملخص الأرباح وخطة الالتزامات.'
                  : 'Active salaries are automatically deducted as monthly expenses in Profit Summary and Obligation Readiness.'}
              </p>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {userProfiles
                .slice()
                .sort((a, b) => (Number(a.salaryPayDay) || 99) - (Number(b.salaryPayDay) || 99))
                .map((emp) => {
                  const draft = salaryDrafts[emp.id] || {
                    monthlySalary: emp.monthlySalary ? String(emp.monthlySalary) : '',
                    salaryPayDay: emp.salaryPayDay ? String(emp.salaryPayDay) : '1',
                    salaryActive: emp.salaryActive !== false,
                    salaryNotes: emp.salaryNotes || '',
                  };

                  return (
                    <div
                      key={emp.id}
                      className="p-4 flex flex-col lg:flex-row lg:items-center gap-3 justify-between hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                    >
                      <div className="min-w-[180px]">
                        <div className="font-bold text-sm text-slate-900 dark:text-white">{emp.name}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 capitalize">
                          {emp.role} · {emp.email}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 flex-1 max-w-2xl">
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                            {isAr ? 'الراتب (د.إ)' : 'Salary (AED)'}
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="50"
                            value={draft.monthlySalary}
                            onChange={(e) =>
                              setSalaryDrafts((prev) => ({
                                ...prev,
                                [emp.id]: { ...draft, monthlySalary: e.target.value },
                              }))
                            }
                            placeholder="0"
                            className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold text-slate-900 dark:text-white"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                            {isAr ? 'يوم الصرف (1-31)' : 'Pay Day (1–31)'}
                          </label>
                          <input
                            type="number"
                            min="1"
                            max="31"
                            value={draft.salaryPayDay}
                            onChange={(e) =>
                              setSalaryDrafts((prev) => ({
                                ...prev,
                                [emp.id]: { ...draft, salaryPayDay: e.target.value },
                              }))
                            }
                            className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-900 dark:text-white"
                          />
                        </div>

                        <div className="col-span-2 sm:col-span-1">
                          <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                            {isAr ? 'ملاحظات' : 'Notes'}
                          </label>
                          <input
                            type="text"
                            value={draft.salaryNotes}
                            onChange={(e) =>
                              setSalaryDrafts((prev) => ({
                                ...prev,
                                [emp.id]: { ...draft, salaryNotes: e.target.value },
                              }))
                            }
                            placeholder={isAr ? 'اختياري' : 'Optional'}
                            className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-slate-100"
                          />
                        </div>

                        <div className="col-span-2 sm:col-span-1 flex items-end gap-2">
                          <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer pb-2">
                            <input
                              type="checkbox"
                              checked={draft.salaryActive}
                              onChange={(e) =>
                                setSalaryDrafts((prev) => ({
                                  ...prev,
                                  [emp.id]: { ...draft, salaryActive: e.target.checked },
                                }))
                              }
                              className="rounded accent-[#0d949b]"
                            />
                            <span>{isAr ? 'نشط' : 'Active'}</span>
                          </label>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={savingSalaryId === emp.id}
                        onClick={() => handleSaveSalary(emp)}
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#0d949b] hover:bg-[#0b7e84] disabled:opacity-60 text-white rounded-xl text-xs font-bold transition cursor-pointer shrink-0"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>
                          {savingSalaryId === emp.id
                            ? isAr ? 'جاري الحفظ...' : 'Saving...'
                            : isAr ? 'حفظ' : 'Save'}
                        </span>
                      </button>
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {/* ADD / EDIT OBLIGATION MODAL */}
      {showObligationModal && (
        <div className="fixed inset-0 z-[85] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden my-auto">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">
                {editingObligation
                  ? isAr ? 'تعديل الالتزام المالي' : 'Edit Financial Obligation'
                  : isAr ? 'إضافة التزام مالي مستقبلي' : 'Add Future Financial Obligation'}
              </h3>
              <button
                type="button"
                onClick={() => setShowObligationModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveObligation} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {isAr ? 'اسم الالتزام *' : 'Obligation Title *'}
                </label>
                <input
                  type="text"
                  required
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder={isAr ? 'مثال: تجديد الرخصة التجارية، إيجار السكن...' : 'e.g. Trade License Renewal, Office Rent...'}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {isAr ? 'الفئة' : 'Category'}
                  </label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value as ObligationCategory)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
                  >
                    {(Object.keys(CATEGORY_META) as ObligationCategory[]).map((k) => (
                      <option key={k} value={k}>
                        {isAr ? CATEGORY_META[k].ar : CATEGORY_META[k].en}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {isAr ? 'تاريخ الاستحقاق *' : 'Due Date *'}
                  </label>
                  <input
                    type="date"
                    required
                    value={formDueDate}
                    onChange={(e) => setFormDueDate(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {isAr ? 'المبلغ الإجمالي (د.إ) *' : 'Total Amount (AED) *'}
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    step="0.01"
                    value={formAmount}
                    onChange={(e) => setFormAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white font-mono font-bold"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {isAr ? 'المبلغ المحجوز حالياً (د.إ)' : 'Already Saved / Reserved (AED)'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={formSavedAmount}
                    onChange={(e) => setFormSavedAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {isAr ? 'التكرار' : 'Recurrence'}
                  </label>
                  <select
                    value={formRecurrence}
                    onChange={(e) => setFormRecurrence(e.target.value as ObligationRecurrence)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
                  >
                    {(Object.keys(RECURRENCE_LABELS) as ObligationRecurrence[]).map((k) => (
                      <option key={k} value={k}>
                        {isAr ? RECURRENCE_LABELS[k].ar : RECURRENCE_LABELS[k].en}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {isAr ? 'الأولوية' : 'Priority'}
                  </label>
                  <select
                    value={formPriority}
                    onChange={(e) => setFormPriority(e.target.value as ObligationPriority)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
                  >
                    {(Object.keys(PRIORITY_BADGE) as ObligationPriority[]).map((k) => (
                      <option key={k} value={k}>
                        {isAr ? PRIORITY_BADGE[k].ar : PRIORITY_BADGE[k].en}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {isAr ? 'الحالة' : 'Status'}
                  </label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as ObligationStatus)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
                  >
                    <option value="planned">{isAr ? 'مخطط' : 'Planned'}</option>
                    <option value="funded">{isAr ? 'ممّول' : 'Funded'}</option>
                    <option value="paid">{isAr ? 'مدفوع' : 'Paid'}</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {isAr ? 'ملاحظات' : 'Notes'}
                </label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
                  placeholder={isAr ? 'أي تفاصيل إضافية...' : 'Vendor, installment details, cheque number...'}
                />
              </div>

              {/* 7-Day Email Reminder Settings */}
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3 space-y-2.5">
                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={formReminderEnabled}
                    onChange={(e) => setFormReminderEnabled(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-[#0d949b] focus:ring-[#0d949b]"
                  />
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 leading-snug">
                    {isAr
                      ? 'تفعيل التذكير بالبريد قبل 7 أيام (8:00 ص · 5:00 م · 12:00 ص بتوقيت الإمارات)'
                      : 'Enable 7-day email reminders (8:00 AM, 5:00 PM, 12:00 AM UAE time)'}
                  </span>
                </label>

                {formReminderEnabled && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                      {isAr ? 'البريد الإلكتروني للتنبيه (اختياري)' : 'Reminder Email (optional)'}
                    </label>
                    <input
                      type="email"
                      value={formReminderEmail}
                      onChange={(e) => setFormReminderEmail(e.target.value)}
                      placeholder={reminderStatus?.defaultRecipient || 'itzjustahmed@gmail.com'}
                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowObligationModal(false)}
                  className="px-4 py-2 rounded-xl font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSavingObligation}
                  className="inline-flex items-center gap-1.5 px-5 py-2 bg-[#0d949b] hover:bg-[#0b7e84] disabled:opacity-60 text-white rounded-xl font-bold cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>
                    {isSavingObligation
                      ? isAr ? 'جاري الحفظ...' : 'Saving...'
                      : isAr ? 'حفظ الالتزام' : 'Save Obligation'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
