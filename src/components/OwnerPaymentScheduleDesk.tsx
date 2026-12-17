import React, { useState, useMemo } from 'react';
import { db, doc, updateDoc } from '../firebase';
import { Client, UserProfile } from '../types';
import {
  DEFAULT_PAYMENT_PERIODS,
  getClientPaymentPeriodNumbers,
  compareClientsByPaymentPeriod,
  formatPaymentPeriodDisplay,
  calculateClientMonthlyRevenue,
  PaymentPeriodPreset,
} from '../utils/paymentScheduleUtils';
import { useLanguage } from '../utils/LanguageContext';
import SaveActionButton, { AnimatedCheckmark } from './SaveActionButton';
import { showAppToast, markSaveActionFailure } from '../utils/appToast';
import {
  Calendar,
  DollarSign,
  Clock,
  ShieldAlert,
  Search,
  CheckCircle2,
  Sliders,
  Filter,
  ArrowUpDown,
  Download,
  Printer,
  Sparkles,
  Info,
  Crown,
  FileSpreadsheet,
  Check,
  AlertCircle,
  Building2,
  Phone,
  MapPin,
  HelpCircle,
  Edit2,
  X,
  Send,
} from 'lucide-react';

interface OwnerPaymentScheduleDeskProps {
  clients: Client[];
  currentUser: UserProfile;
  onSendWhatsApp?: (client: Client, template: any) => void;
}

export default function OwnerPaymentScheduleDesk({
  clients,
  currentUser,
  onSendWhatsApp,
}: OwnerPaymentScheduleDeskProps) {
  const { language, isRtl } = useLanguage();
  const isAr = language === 'ar';

  // Strict Owner Security Verification
  const isOwnerAuthorized = useMemo(() => {
    if (!currentUser) return false;
    const roleLower = (currentUser.role || '').toLowerCase().trim();
    const emailLower = (currentUser.email || '').toLowerCase().trim();
    return (
      roleLower === 'owner' ||
      roleLower === 'admin' ||
      emailLower.includes('itzjustahmed@gmail.com') ||
      emailLower.includes('itsjustahmed@gmail.com')
    );
  }, [currentUser]);

  // State
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedPeriodFilter, setSelectedPeriodFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'period' | 'name' | 'code' | 'revenue'>('period');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [isUpdatingId, setIsUpdatingId] = useState<string | null>(null);
  const [updatingPresetId, setUpdatingPresetId] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<{ text: string; type: 'success' | 'info' | 'error' } | null>(null);

  // Custom Period Modal State
  const [customModalClient, setCustomModalClient] = useState<Client | null>(null);
  const [customStartDay, setCustomStartDay] = useState<number>(1);
  const [customEndDay, setCustomEndDay] = useState<number>(10);
  const [customNotes, setCustomNotes] = useState<string>('');
  const [isSavingCustom, setIsSavingCustom] = useState(false);

  // Batch selection
  const [selectedClientIds, setSelectedClientIds] = useState<string[]>([]);
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [batchTargetPeriod, setBatchTargetPeriod] = useState<string>('1-5');
  const [isSavingBatch, setIsSavingBatch] = useState(false);

  // Show feedback alert briefly
  const triggerNotification = (text: string, type: 'success' | 'info' | 'error' = 'success') => {
    setFeedbackMessage({ text, type });
    showAppToast(text, type);
    setTimeout(() => {
      setFeedbackMessage(null);
    }, 4000);
  };

  // Quick 1-click update period handler
  const handleQuickAssignPeriod = async (client: Client, preset: PaymentPeriodPreset) => {
    if (!client.id) {
      markSaveActionFailure();
      return false;
    }
    setIsUpdatingId(client.id);
    setUpdatingPresetId(preset.id);
    try {
      const clientDocRef = doc(db, 'clients', client.id);
      await updateDoc(clientDocRef, {
        paymentDuePeriod: preset.id,
        paymentDueDayStart: preset.startDay,
        paymentDueDayEnd: preset.endDay,
      });

      // Update local storage cache
      try {
        const cached = localStorage.getItem('wingi_cached_clients');
        if (cached) {
          const list: Client[] = JSON.parse(cached);
          const idx = list.findIndex(c => c.id === client.id);
          if (idx !== -1) {
            list[idx].paymentDuePeriod = preset.id;
            list[idx].paymentDueDayStart = preset.startDay;
            list[idx].paymentDueDayEnd = preset.endDay;
            localStorage.setItem('wingi_cached_clients', JSON.stringify(list));
          }
        }
      } catch (e) {}

      triggerNotification(
        isAr
          ? `تم تعيين فترة سداد العميل (${client.clientUniqueCode || client.name}) إلى [${preset.shortLabelAr}] بنجاح.`
          : `Assigned payment period [${preset.shortLabelEn}] to client ${client.clientUniqueCode ? '#' + client.clientUniqueCode : client.name}.`
      );
      return true;
    } catch (err: any) {
      console.error('Error assigning payment period:', err);
      markSaveActionFailure();
      triggerNotification(
        isAr ? 'فشل حفظ فترة السداد، يرجى إعادة المحاولة' : 'Failed to save payment period. Please try again.',
        'error'
      );
      return false;
    } finally {
      setIsUpdatingId(null);
      setUpdatingPresetId(null);
    }
  };

  // Save custom period modal
  const handleSaveCustomPeriod = async () => {
    if (!customModalClient?.id) return;
    if (customStartDay < 1 || customStartDay > 31 || customEndDay < 1 || customEndDay > 31) {
      triggerNotification(
        isAr ? 'يجب أن تكون الأيام بين 1 و 31' : 'Days must be between 1 and 31',
        'error'
      );
      return;
    }
    if (customStartDay > customEndDay) {
      triggerNotification(
        isAr ? 'يجب أن يكون يوم البداية قبل أو مساوياً ليوم النهاية' : 'Start day must be before or equal to end day',
        'error'
      );
      return;
    }

    setIsSavingCustom(true);
    try {
      const periodId = `${customStartDay}-${customEndDay}`;
      const clientDocRef = doc(db, 'clients', customModalClient.id);
      await updateDoc(clientDocRef, {
        paymentDuePeriod: periodId,
        paymentDueDayStart: customStartDay,
        paymentDueDayEnd: customEndDay,
        paymentNotes: customNotes.trim(),
      });

      // Update cache
      try {
        const cached = localStorage.getItem('wingi_cached_clients');
        if (cached) {
          const list: Client[] = JSON.parse(cached);
          const idx = list.findIndex(c => c.id === customModalClient.id);
          if (idx !== -1) {
            list[idx].paymentDuePeriod = periodId;
            list[idx].paymentDueDayStart = customStartDay;
            list[idx].paymentDueDayEnd = customEndDay;
            list[idx].paymentNotes = customNotes.trim();
            localStorage.setItem('wingi_cached_clients', JSON.stringify(list));
          }
        }
      } catch (e) {}

      triggerNotification(
        isAr
          ? `تم حفظ فترة السداد المخصصة (${customStartDay} - ${customEndDay}) للعميل بنجاح.`
          : `Custom payment period (${customStartDay} - ${customEndDay}) saved successfully.`
      );
      setIsSavingCustom(false);
      await new Promise((r) => setTimeout(r, 700));
      setCustomModalClient(null);
    } catch (err: any) {
      console.error('Error saving custom period:', err);
      triggerNotification(
        isAr ? 'حدث خطأ أثناء الحفظ' : 'Failed to save custom payment period.',
        'error'
      );
    } finally {
      setIsSavingCustom(false);
    }
  };

  // Batch assign period handler
  const handleBatchAssign = async () => {
    if (selectedClientIds.length === 0) return;
    const preset = DEFAULT_PAYMENT_PERIODS.find(p => p.id === batchTargetPeriod);
    if (!preset) return;

    setIsSavingBatch(true);
    try {
      for (const id of selectedClientIds) {
        const docRef = doc(db, 'clients', id);
        await updateDoc(docRef, {
          paymentDuePeriod: preset.id,
          paymentDueDayStart: preset.startDay,
          paymentDueDayEnd: preset.endDay,
        });
      }
      triggerNotification(
        isAr
          ? `تم تعيين فترة [${preset.shortLabelAr}] لعدد ${selectedClientIds.length} عميل دفعة واحدة!`
          : `Successfully updated ${selectedClientIds.length} client(s) to [${preset.shortLabelEn}].`
      );
      setIsSavingBatch(false);
      await new Promise((r) => setTimeout(r, 700));
      setSelectedClientIds([]);
      setShowBatchModal(false);
    } catch (err) {
      console.error('Batch assign failed:', err);
      triggerNotification(
        isAr ? 'فشلت عملية التحديث المجمعة' : 'Batch update failed.',
        'error'
      );
    } finally {
      setIsSavingBatch(false);
    }
  };

  // Open custom modal
  const openCustomModal = (client: Client) => {
    const { start, end } = getClientPaymentPeriodNumbers(client);
    setCustomModalClient(client);
    setCustomStartDay(start < 99 ? start : 1);
    setCustomEndDay(end < 99 ? end : 10);
    setCustomNotes(client.paymentNotes || '');
  };

  // Metrics and breakdown by period
  const periodMetrics = useMemo(() => {
    const totalClients = clients.length;
    const periodMap: Record<
      string,
      { count: number; totalRevenue: number; clients: Client[] }
    > = {
      '1-5': { count: 0, totalRevenue: 0, clients: [] },
      '5-10': { count: 0, totalRevenue: 0, clients: [] },
      '10-15': { count: 0, totalRevenue: 0, clients: [] },
      '15-20': { count: 0, totalRevenue: 0, clients: [] },
      '20-25': { count: 0, totalRevenue: 0, clients: [] },
      '25-31': { count: 0, totalRevenue: 0, clients: [] },
      custom: { count: 0, totalRevenue: 0, clients: [] },
      unassigned: { count: 0, totalRevenue: 0, clients: [] },
    };

    let totalProjectedMonthlyRevenue = 0;

    clients.forEach(c => {
      const rev = calculateClientMonthlyRevenue(c);
      totalProjectedMonthlyRevenue += rev;
      const { start, end } = getClientPaymentPeriodNumbers(c);

      if (start >= 99) {
        periodMap.unassigned.count += 1;
        periodMap.unassigned.totalRevenue += rev;
        periodMap.unassigned.clients.push(c);
        return;
      }

      const presetId = `${start}-${end}`;
      if (periodMap[presetId]) {
        periodMap[presetId].count += 1;
        periodMap[presetId].totalRevenue += rev;
        periodMap[presetId].clients.push(c);
      } else {
        periodMap.custom.count += 1;
        periodMap.custom.totalRevenue += rev;
        periodMap.custom.clients.push(c);
      }
    });

    return {
      totalClients,
      totalProjectedMonthlyRevenue,
      periodMap,
    };
  }, [clients]);

  // Filtered and Sorted Clients
  const filteredAndSortedClients = useMemo(() => {
    let result = [...clients];

    // Search filter
    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase().trim();
      result = result.filter(c => {
        const nameMatch = (c.name || '').toLowerCase().includes(q);
        const nameArMatch = (c.nameAr || '').toLowerCase().includes(q);
        const codeMatch = (c.clientUniqueCode || '').toLowerCase().includes(q);
        const phoneMatch = (c.phone || '').includes(q);
        const locMatch = (c.location || '').toLowerCase().includes(q);
        return nameMatch || nameArMatch || codeMatch || phoneMatch || locMatch;
      });
    }

    // Period filter
    if (selectedPeriodFilter !== 'all') {
      result = result.filter(c => {
        const { start, end } = getClientPaymentPeriodNumbers(c);
        if (selectedPeriodFilter === 'unassigned') {
          return start >= 99;
        }
        if (selectedPeriodFilter === 'custom') {
          if (start >= 99) return false;
          const presetId = `${start}-${end}`;
          return !DEFAULT_PAYMENT_PERIODS.some(p => p.id === presetId);
        }
        return `${start}-${end}` === selectedPeriodFilter;
      });
    }

    // Sorting
    result.sort((a, b) => {
      if (sortBy === 'period') {
        // Sort clients who pay 1st of the month first!
        const cmp = compareClientsByPaymentPeriod(a, b);
        return sortOrder === 'asc' ? cmp : -cmp;
      }
      if (sortBy === 'revenue') {
        const revA = calculateClientMonthlyRevenue(a);
        const revB = calculateClientMonthlyRevenue(b);
        return sortOrder === 'asc' ? revA - revB : revB - revA;
      }
      if (sortBy === 'code') {
        const codeA = a.clientUniqueCode || '';
        const codeB = b.clientUniqueCode || '';
        const numA = parseInt(codeA.replace(/\D/g, ''), 10) || 0;
        const numB = parseInt(codeB.replace(/\D/g, ''), 10) || 0;
        const cmp = numA !== numB ? numA - numB : codeA.localeCompare(codeB);
        return sortOrder === 'asc' ? cmp : -cmp;
      }
      // Name
      const nameA = a.name || '';
      const nameB = b.name || '';
      const cmp = nameA.localeCompare(nameB);
      return sortOrder === 'asc' ? cmp : -cmp;
    });

    return result;
  }, [clients, searchTerm, selectedPeriodFilter, sortBy, sortOrder]);

  // Export CSV of Payment Schedule
  const handleExportCSV = () => {
    const headers = [
      'Client Code',
      'Client Name (English)',
      'Client Name (Arabic)',
      'Payment Due Period',
      'Start Day',
      'End Day (Cutoff)',
      'Monthly Revenue (AED)',
      'Phone',
      'Location',
      'Payment Timing',
      'Payment Notes',
    ];

    const rows = filteredAndSortedClients.map(c => {
      const { start, end } = getClientPaymentPeriodNumbers(c);
      const rev = calculateClientMonthlyRevenue(c);
      return [
        c.clientUniqueCode || '',
        `"${(c.name || '').replace(/"/g, '""')}"`,
        `"${(c.nameAr || '').replace(/"/g, '""')}"`,
        start < 99 ? `${start}-${end}` : 'Unassigned',
        start < 99 ? start : '',
        end < 99 ? end : '',
        rev,
        c.phone || '',
        `"${(c.location || '').replace(/"/g, '""')}"`,
        c.paymentTiming || 'prepaid',
        `"${(c.paymentNotes || '').replace(/"/g, '""')}"`,
      ].join(',');
    });

    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers.join(','), ...rows].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Wingi_Client_Payment_Due_Periods_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Print schedule report
  const handlePrint = () => {
    window.print();
  };

  // If not owner, show executive security gate
  if (!isOwnerAuthorized) {
    return (
      <div className="min-h-[600px] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/60 rounded-3xl p-8 text-center shadow-xl space-y-4">
          <div className="w-16 h-16 mx-auto bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-2xl flex items-center justify-center text-rose-600">
            <ShieldAlert className="w-8 h-8" />
          </div>
          <h2 className="text-xl font-black text-slate-900 dark:text-white">
            {isAr ? 'منطقة مخصصة للمالك فقط' : 'Executive Owner Authorization Required'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            {isAr
              ? 'هذه الشاشة مخصصة حصرياً للمالك (أحمد حسين) لتحديد فترات استحقاق الفواتير الشهرية لكل عميل وترتيب دفاتر الحسابات وتوزيع السيولة النقدية.'
              : 'This console is strictly restricted to the business Owner (Ahmed Hussein) to govern monthly client payment windows and financial intake ordering.'}
          </p>
          <div className="pt-2 text-[11px] font-mono text-slate-400">
            Current User: <span className="font-bold text-slate-700 dark:text-slate-300">{currentUser.name} ({currentUser.role})</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div id="owner-payment-schedule-desk" className="space-y-6">
      {/* Toast Notification */}
      {feedbackMessage && (
        <div className={`fixed bottom-6 right-6 z-50 px-5 py-3 rounded-2xl shadow-xl flex items-center gap-3 border text-xs font-bold transition-all animate-fade-in ${
          feedbackMessage.type === 'success'
            ? 'bg-emerald-600 text-white border-emerald-500'
            : feedbackMessage.type === 'error'
            ? 'bg-rose-600 text-white border-rose-500'
            : 'bg-indigo-600 text-white border-indigo-500'
        }`}>
          {feedbackMessage.type === 'success' && (
            <AnimatedCheckmark size={18} strokeWidth={2.7} strokeColor="#ffffff" circleColor="#ffffff" />
          )}
          {feedbackMessage.type === 'error' && <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{feedbackMessage.text}</span>
        </div>
      )}

      {/* Clean Single-Elevation Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400 text-xs font-semibold">
            <Crown className="w-4 h-4 shrink-0" />
            <span>{isAr ? 'لوحة المالك' : 'Owner Control'}</span>
          </div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
            {isAr ? 'مواعيد سداد العملاء الشهرية' : 'Client Monthly Payment Windows'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-2xl">
            {isAr
              ? 'اختر أيام السداد لكل عميل لترتيب الفواتير وتقسيم الدخل تلقائياً حسب أولوية التحصيل.'
              : 'Pick which days of the month each client pays so billing and income split automatically prioritize early payers.'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCSV}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition flex items-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>{isAr ? 'تصدير CSV' : 'Export CSV'}</span>
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-500 text-white text-xs font-semibold transition flex items-center gap-2 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>{isAr ? 'طباعة' : 'Print'}</span>
          </button>
        </div>
      </div>

      {/* Unified Period Filter Strip (Single Clear Control) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-9 gap-2 tabular-nums">
        <button
          type="button"
          onClick={() => setSelectedPeriodFilter('all')}
          className={`p-3 rounded-xl border text-left transition cursor-pointer ${
            selectedPeriodFilter === 'all'
              ? 'bg-slate-900 dark:bg-indigo-600 text-white border-slate-900 dark:border-indigo-600'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-slate-900 dark:text-white'
          }`}
        >
          <div className="text-xs font-bold">{isAr ? 'جميع العملاء' : 'All Clients'}</div>
          <div className={`text-[11px] mt-0.5 ${selectedPeriodFilter === 'all' ? 'text-slate-300 dark:text-indigo-100' : 'text-slate-500 dark:text-slate-400'}`}>
            {clients.length} {isAr ? 'عميل' : 'clients'}
          </div>
        </button>

        {DEFAULT_PAYMENT_PERIODS.map(preset => {
          const stats = periodMetrics.periodMap[preset.id] || { count: 0, totalRevenue: 0 };
          const isSelected = selectedPeriodFilter === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => setSelectedPeriodFilter(isSelected ? 'all' : preset.id)}
              className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                isSelected
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className={`text-xs font-mono font-bold ${isSelected ? 'text-white' : 'text-slate-900 dark:text-white'}`}>
                  {preset.shortLabelEn}
                </span>
                <span className={`text-[11px] font-medium ${isSelected ? 'text-indigo-100' : 'text-slate-400'}`}>
                  {stats.count}
                </span>
              </div>
              <div className={`text-xs font-semibold truncate mt-0.5 ${isSelected ? 'text-white' : 'text-slate-700 dark:text-slate-300'}`}>
                {stats.totalRevenue.toLocaleString()} AED
              </div>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setSelectedPeriodFilter(selectedPeriodFilter === 'custom' ? 'all' : 'custom')}
          className={`p-3 rounded-xl border text-left transition cursor-pointer ${
            selectedPeriodFilter === 'custom'
              ? 'bg-violet-600 text-white border-violet-600'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-violet-300 dark:hover:border-violet-700 text-slate-900 dark:text-white'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-bold">{isAr ? 'مخصص' : 'Custom'}</span>
            <span className={`text-[11px] ${selectedPeriodFilter === 'custom' ? 'text-violet-100' : 'text-slate-400'}`}>
              {periodMetrics.periodMap.custom?.count || 0}
            </span>
          </div>
          <div className={`text-[11px] mt-0.5 truncate ${selectedPeriodFilter === 'custom' ? 'text-violet-100' : 'text-slate-500 dark:text-slate-400'}`}>
            {(periodMetrics.periodMap.custom?.totalRevenue || 0).toLocaleString()} AED
          </div>
        </button>

        <button
          type="button"
          onClick={() => setSelectedPeriodFilter(selectedPeriodFilter === 'unassigned' ? 'all' : 'unassigned')}
          className={`p-3 rounded-xl border text-left transition cursor-pointer ${
            selectedPeriodFilter === 'unassigned'
              ? 'bg-amber-600 text-white border-amber-600'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-amber-300 dark:hover:border-amber-700 text-slate-900 dark:text-white'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-bold">{isAr ? 'غير محدد' : 'Unset'}</span>
            <span className={`text-[11px] ${selectedPeriodFilter === 'unassigned' ? 'text-amber-100' : 'text-slate-400'}`}>
              {periodMetrics.periodMap.unassigned?.count || 0}
            </span>
          </div>
          <div className={`text-[11px] mt-0.5 truncate ${selectedPeriodFilter === 'unassigned' ? 'text-amber-100' : 'text-slate-500 dark:text-slate-400'}`}>
            {(periodMetrics.periodMap.unassigned?.totalRevenue || 0).toLocaleString()} AED
          </div>
        </button>
      </div>

      {/* Search, Sort & Bulk Action Bar */}
      <div className="bg-white dark:bg-slate-900 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            placeholder={isAr ? 'ابحث باسم العميل، الكود (#101)، أو الهاتف...' : 'Search client name, code (#101), or phone...'}
            className="w-full min-h-[40px] pl-10 pr-8 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-500 dark:text-slate-400 font-medium">
            {isAr ? 'ترتيب:' : 'Sort:'}
          </span>
          <button
            type="button"
            onClick={() => {
              if (sortBy === 'period') setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
              else { setSortBy('period'); setSortOrder('asc'); }
            }}
            className={`min-h-[36px] px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer transition ${
              sortBy === 'period'
                ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <span>{isAr ? 'موعد السداد' : 'Due Window'}</span>
            {sortBy === 'period' && <ArrowUpDown className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => {
              if (sortBy === 'code') setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
              else { setSortBy('code'); setSortOrder('asc'); }
            }}
            className={`min-h-[36px] px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer transition ${
              sortBy === 'code'
                ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <span>{isAr ? 'الكود' : 'Code'}</span>
            {sortBy === 'code' && <ArrowUpDown className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => {
              if (sortBy === 'revenue') setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
              else { setSortBy('revenue'); setSortOrder('desc'); }
            }}
            className={`min-h-[36px] px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer transition ${
              sortBy === 'revenue'
                ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <span>{isAr ? 'القيمة الشهرية' : 'Monthly Value'}</span>
            {sortBy === 'revenue' && <ArrowUpDown className="w-3.5 h-3.5" />}
          </button>

          {selectedClientIds.length > 0 && (
            <button
              type="button"
              onClick={() => setShowBatchModal(true)}
              className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold flex items-center gap-1.5 transition cursor-pointer"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>{isAr ? `تحديث (${selectedClientIds.length})` : `Update (${selectedClientIds.length})`}</span>
            </button>
          )}

          <span className="text-slate-400 text-xs tabular-nums pl-1">
            {filteredAndSortedClients.length}/{clients.length}
          </span>
        </div>
      </div>

      {/* Main Client Due Periods List */}
      <div className="space-y-2.5 tabular-nums">
        {filteredAndSortedClients.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-2">
            <Calendar className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
            <div className="text-sm font-bold text-slate-800 dark:text-slate-200">
              {isAr ? 'لا توجد نتائج مطابقة' : 'No clients match this filter'}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isAr ? 'جرب تغيير البحث أو اختيار فترة أخرى.' : 'Try adjusting your search or switching periods.'}
            </p>
          </div>
        ) : (
          filteredAndSortedClients.map(client => {
            const periodDisplay = formatPaymentPeriodDisplay(client, language as any);
            const { start, end } = getClientPaymentPeriodNumbers(client);
            const monthlyRevenue = calculateClientMonthlyRevenue(client);
            const isSelected = selectedClientIds.includes(client.id || '');
            const isUpdatingThis = isUpdatingId === client.id;

            return (
              <div
                key={client.id}
                className={`bg-white dark:bg-slate-900 border rounded-2xl p-4 transition ${
                  isSelected
                    ? 'border-indigo-500 ring-1 ring-indigo-500/30'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3.5">
                  {/* Left: Client Identity & Key Info */}
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={e => {
                        const id = client.id || '';
                        if (e.target.checked) {
                          setSelectedClientIds(prev => [...prev, id]);
                        } else {
                          setSelectedClientIds(prev => prev.filter(i => i !== id));
                        }
                      }}
                      className="mt-1 w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300 dark:border-slate-700 cursor-pointer"
                    />

                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-mono font-bold text-indigo-600 dark:text-indigo-400">
                          #{client.clientUniqueCode || '—'}
                        </span>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {isAr && client.nameAr ? client.nameAr : client.name}
                        </h3>
                        <span className={`text-xs font-medium ${client.status === 'active' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`}>
                          · {client.status}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          AED {monthlyRevenue.toLocaleString()}/mo
                        </span>
                        <span>·</span>
                        <span className="truncate max-w-[200px]">{client.location || 'Al Ain, UAE'}</span>
                        {client.phone && (
                          <>
                            <span>·</span>
                            <span className="font-mono">{client.phone}</span>
                          </>
                        )}
                        <span>·</span>
                        <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                          {periodDisplay.label}
                        </span>
                      </div>

                      {client.paymentNotes && (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {client.paymentNotes}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Right: 1-Tap Period Selector Buttons */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {DEFAULT_PAYMENT_PERIODS.map(preset => {
                      const isActive = start === preset.startDay && end === preset.endDay;
                      const isUpdatingPreset = isUpdatingThis && updatingPresetId === preset.id;
                      return (
                        <SaveActionButton
                          key={preset.id}
                          compact
                          disabled={isUpdatingThis}
                          isLoading={isUpdatingPreset}
                          onClick={() => handleQuickAssignPeriod(client, preset)}
                          className={`min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-mono font-semibold transition cursor-pointer ${
                            isActive
                              ? 'bg-indigo-600 text-white shadow-xs'
                              : 'bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                          } ${isUpdatingThis && !isUpdatingPreset ? 'opacity-50 cursor-not-allowed' : ''}`}
                          title={preset.labelEn}
                        >
                          {preset.shortLabelEn}
                        </SaveActionButton>
                      );
                    })}

                    <button
                      type="button"
                      onClick={() => openCustomModal(client)}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center gap-1.5 transition cursor-pointer"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                      <span>{isAr ? 'مخصص' : 'Custom'}</span>
                    </button>

                    {onSendWhatsApp && (
                      <button
                        type="button"
                        onClick={() => onSendWhatsApp(client, 'payment_reminder')}
                        className="min-h-[38px] px-2.5 py-1.5 rounded-lg text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition cursor-pointer flex items-center gap-1 text-xs font-semibold"
                        title={isAr ? 'إرسال تذكير بموعد السداد عبر واتساب' : 'Send WhatsApp Payment Reminder'}
                      >
                        <Send className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Custom Period & Executive Notes Modal */}
      {customModalClient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-lg w-full p-6 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-5 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-indigo-600" />
                  <span>{isAr ? 'تحديد فترة سداد مخصصة للعميل' : 'Specify Custom Payment Period'}</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {customModalClient.name} (#{customModalClient.clientUniqueCode || '—'})
                </p>
              </div>
              <button
                onClick={() => setCustomModalClient(null)}
                className="p-2 text-slate-400 hover:text-slate-600 rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="bg-indigo-50 dark:bg-indigo-950/40 p-3 rounded-2xl border border-indigo-100 dark:border-indigo-900/50 text-xs text-indigo-800 dark:text-indigo-200 flex items-start gap-2.5">
                <Info className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                <p>
                  {isAr
                    ? 'حدد اليوم من الشهر الذي يبدأ فيه سداد الفاتورة واليوم الأخير كحد أقصى (مثال: من 1 إلى 10 كحد أقصى).'
                    : 'Specify the monthly start day and the maximum cutoff day (e.g. 1st of the month to 10th maximum).'}
                </p>
              </div>

              {/* Day range inputs */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                    {isAr ? 'يوم بداية السداد (من)' : 'Payment Start Day (From)'}
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={customStartDay}
                      onChange={e => setCustomStartDay(Math.max(1, Math.min(31, parseInt(e.target.value, 10) || 1)))}
                      className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-900 dark:text-white"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 font-bold">
                      {isAr ? 'من الشهر' : 'of month'}
                    </span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                    {isAr ? 'يوم الاستحقاق الأقصى (إلى)' : 'Maximum Cutoff Day (To)'}
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={customEndDay}
                      onChange={e => setCustomEndDay(Math.max(1, Math.min(31, parseInt(e.target.value, 10) || 1)))}
                      className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-900 dark:text-white"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 font-bold">
                      {isAr ? 'من الشهر' : 'of month'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Quick Preset Buttons Inside Modal */}
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1.5">
                  {isAr ? 'أو اختر فترة جاهزة من الافتراضية:' : 'Or Select a Standard Preset:'}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {DEFAULT_PAYMENT_PERIODS.map(preset => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setCustomStartDay(preset.startDay);
                        setCustomEndDay(preset.endDay);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold border transition cursor-pointer ${
                        customStartDay === preset.startDay && customEndDay === preset.endDay
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {preset.shortLabelEn}
                    </button>
                  ))}
                </div>
              </div>

              {/* Executive Notes */}
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                  {isAr ? 'ملاحظات المالك الخاصة بآلية التحصيل:' : 'Owner Executive Collection Notes:'}
                </label>
                <textarea
                  rows={3}
                  value={customNotes}
                  onChange={e => setCustomNotes(e.target.value)}
                  placeholder={isAr ? 'مثال: يُصدر شيكاً في اليوم الثالث، أو يتم إيداع المبلغ عبر الحساب المصرفي...' : 'e.g. Issues cheque on the 3rd, driver collects on morning route, bank transfer confirmation required...'}
                  className="w-full p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setCustomModalClient(null)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-800"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <SaveActionButton
                type="button"
                isLoading={isSavingCustom}
                hasError={feedbackMessage?.type === 'error'}
                isAr={isAr}
                savingText={isAr ? 'جاري الحفظ...' : 'Saving...'}
                savedText={isAr ? 'تم الحفظ' : 'Saved'}
                disabled={isSavingCustom}
                onClick={handleSaveCustomPeriod}
                className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition flex items-center gap-2 shadow-sm cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>{isAr ? 'حفظ فترة السداد' : 'Save Payment Period'}</span>
              </SaveActionButton>
            </div>
          </div>
        </div>
      )}

      {/* Batch Update Modal */}
      {showBatchModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-md w-full p-6 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
              <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                <Sliders className="w-4 h-4 text-indigo-600" />
                <span>{isAr ? 'تعديل مجمع لفترة السداد' : 'Batch Assign Payment Period'}</span>
              </h3>
              <button
                onClick={() => setShowBatchModal(false)}
                className="p-2 text-slate-400 hover:text-slate-600 rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-500">
              {isAr
                ? `سيتم تعيين فترة السداد التالية لعدد ${selectedClientIds.length} عميل محدد:`
                : `Apply the following payment period to ${selectedClientIds.length} selected client(s):`}
            </p>

            <div className="grid grid-cols-2 gap-2">
              {DEFAULT_PAYMENT_PERIODS.map(preset => (
                <button
                  key={preset.id}
                  onClick={() => setBatchTargetPeriod(preset.id)}
                  className={`p-3 rounded-xl border text-center transition cursor-pointer ${
                    batchTargetPeriod === preset.id
                      ? 'bg-indigo-600 text-white border-indigo-600 font-black shadow-sm'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 font-bold'
                  }`}
                >
                  <div className="text-sm font-mono">{preset.shortLabelEn}</div>
                  <div className="text-[10px] opacity-80">{isAr ? preset.shortLabelAr : `Days ${preset.shortLabelEn}`}</div>
                </button>
              ))}
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                onClick={() => setShowBatchModal(false)}
                className="px-4 py-2 text-xs font-bold text-slate-600"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <SaveActionButton
                type="button"
                isLoading={isSavingBatch}
                hasError={feedbackMessage?.type === 'error'}
                isAr={isAr}
                savingText={isAr ? 'جاري التحديث...' : 'Applying...'}
                savedText={isAr ? 'تم التحديث' : 'Updated'}
                disabled={isSavingBatch}
                onClick={handleBatchAssign}
                className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition shadow-sm cursor-pointer flex items-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>{isAr ? 'تطبيق على المحددين' : 'Apply to Selected'}</span>
              </SaveActionButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
