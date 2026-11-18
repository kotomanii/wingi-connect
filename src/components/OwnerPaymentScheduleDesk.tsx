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

  // Show feedback alert briefly
  const triggerNotification = (text: string, type: 'success' | 'info' | 'error' = 'success') => {
    setFeedbackMessage({ text, type });
    setTimeout(() => {
      setFeedbackMessage(null);
    }, 4000);
  };

  // Quick 1-click update period handler
  const handleQuickAssignPeriod = async (client: Client, preset: PaymentPeriodPreset) => {
    if (!client.id) return;
    setIsUpdatingId(client.id);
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
    } catch (err: any) {
      console.error('Error assigning payment period:', err);
      triggerNotification(
        isAr ? 'فشل حفظ فترة السداد، يرجى إعادة المحاولة' : 'Failed to save payment period. Please try again.',
        'error'
      );
    } finally {
      setIsUpdatingId(null);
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
      setSelectedClientIds([]);
      setShowBatchModal(false);
    } catch (err) {
      console.error('Batch assign failed:', err);
      triggerNotification(
        isAr ? 'فشلت عملية التحديث المجمعة' : 'Batch update failed.',
        'error'
      );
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
          {feedbackMessage.type === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
          {feedbackMessage.type === 'error' && <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{feedbackMessage.text}</span>
        </div>
      )}

      {/* Top Banner: Executive Owner Console Header */}
      <div className="relative overflow-hidden bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white rounded-3xl p-6 sm:p-8 border border-indigo-900/40 shadow-xl">
        <div className="absolute top-0 right-0 -mt-8 -mr-8 w-64 h-64 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 -mb-8 -ml-8 w-64 h-64 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 text-[11px] font-black uppercase tracking-wider">
              <Crown className="w-3.5 h-3.5" />
              <span>{isAr ? 'لوحة تحكم المالك الحصرية' : 'Executive Owner Only Console'}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white flex items-center gap-3">
              <span>{isAr ? 'فترات سداد العملاء ومواعيد الفواتير' : 'Client Monthly Payment Due Periods'}</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 max-w-3xl leading-relaxed">
              {isAr
                ? 'حدد لكل عميل موعد وفترة سداد فاتورته الشهرية (مثال: من ١ إلى ٥ أو من ٥ إلى ١٠ من الشهر كحد أقصى). يقوم النظام تلقائياً بفرز مكتب الحسابات وتقسيم الدخل بحيث تظهر المبالغ المستحقة في أول الشهر أولاً.'
                : 'Define each client\'s monthly payment window (e.g. 1st-5th, 5th-10th, 10th-15th...). The Accounting Desk and Income Split manager will automatically sort clients paying on the 1st of the month first.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              onClick={handleExportCSV}
              className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-white text-xs font-bold transition flex items-center gap-2 cursor-pointer shadow-sm"
              title="Export CSV"
            >
              <Download className="w-4 h-4 text-emerald-400" />
              <span>{isAr ? 'تصدير جدول (CSV)' : 'Export CSV'}</span>
            </button>
            <button
              onClick={handlePrint}
              className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-white text-xs font-bold transition flex items-center gap-2 cursor-pointer shadow-sm"
              title="Print Table"
            >
              <Printer className="w-4 h-4 text-sky-400" />
              <span>{isAr ? 'طباعة' : 'Print'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Preset Waves Overview & Cash Flow Projection Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
        {DEFAULT_PAYMENT_PERIODS.map(preset => {
          const stats = periodMetrics.periodMap[preset.id] || { count: 0, totalRevenue: 0 };
          const isSelected = selectedPeriodFilter === preset.id;
          return (
            <button
              key={preset.id}
              onClick={() => setSelectedPeriodFilter(isSelected ? 'all' : preset.id)}
              className={`p-4 rounded-2xl border text-left transition-all relative overflow-hidden cursor-pointer ${
                isSelected
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-md ring-2 ring-indigo-400/40'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700'
              }`}
            >
              <div className="flex items-center justify-between gap-1 mb-2">
                <span className={`text-[11px] font-black uppercase tracking-wider px-2 py-0.5 rounded-lg border font-mono ${
                  isSelected
                    ? 'bg-white/20 border-white/30 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                }`}>
                  {preset.shortLabelEn}
                </span>
                <span className={`text-[10px] font-bold ${isSelected ? 'text-indigo-200' : 'text-slate-400'}`}>
                  {stats.count} {isAr ? 'عميل' : 'clients'}
                </span>
              </div>
              <div className="space-y-0.5">
                <div className={`text-base font-black truncate ${isSelected ? 'text-white' : 'text-slate-900 dark:text-white'}`}>
                  AED {stats.totalRevenue.toLocaleString()}
                </div>
                <div className={`text-[10px] font-medium line-clamp-1 ${isSelected ? 'text-indigo-100' : 'text-slate-500 dark:text-slate-400'}`}>
                  {isAr ? preset.shortLabelAr : `Days ${preset.shortLabelEn}`}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Filter & Controls Bar */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          {/* Search Input */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder={isAr ? 'ابحث عن عميل بالاسم، الكود (#101)، رقم الهاتف، أو المنطقة...' : 'Search by client code (#101), name, phone, or location...'}
              className="w-full pl-10 pr-4 py-2.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
            />
            {searchTerm && (
              <button
                onClick={() => setSearchTerm('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Quick Period Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
            <button
              onClick={() => setSelectedPeriodFilter('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition shrink-0 cursor-pointer ${
                selectedPeriodFilter === 'all'
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
              }`}
            >
              {isAr ? 'الكل' : 'All'} ({clients.length})
            </button>
            {DEFAULT_PAYMENT_PERIODS.map(preset => {
              const count = periodMetrics.periodMap[preset.id]?.count || 0;
              return (
                <button
                  key={preset.id}
                  onClick={() => setSelectedPeriodFilter(preset.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition shrink-0 flex items-center gap-1.5 cursor-pointer ${
                    selectedPeriodFilter === preset.id
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
                  }`}
                >
                  <span>{preset.shortLabelEn}</span>
                  <span className={`text-[10px] px-1.5 py-0.2 rounded-md ${
                    selectedPeriodFilter === preset.id ? 'bg-white/20 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                  }`}>
                    {count}
                  </span>
                </button>
              );
            })}
            <button
              onClick={() => setSelectedPeriodFilter('custom')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition shrink-0 flex items-center gap-1.5 cursor-pointer ${
                selectedPeriodFilter === 'custom'
                  ? 'bg-violet-600 text-white shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
              }`}
            >
              <span>{isAr ? 'مخصص' : 'Custom'}</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded-md bg-slate-200 dark:bg-slate-700">
                {periodMetrics.periodMap.custom?.count || 0}
              </span>
            </button>
            <button
              onClick={() => setSelectedPeriodFilter('unassigned')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition shrink-0 flex items-center gap-1.5 cursor-pointer ${
                selectedPeriodFilter === 'unassigned'
                  ? 'bg-amber-600 text-white shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
              }`}
            >
              <span>{isAr ? 'غير محدد' : 'Unassigned'}</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded-md bg-slate-200 dark:bg-slate-700">
                {periodMetrics.periodMap.unassigned?.count || 0}
              </span>
            </button>
          </div>
        </div>

        {/* Sorting and Batch Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div className="flex items-center gap-3">
            <span className="text-slate-400 font-bold uppercase tracking-wider text-[10px]">
              {isAr ? 'الترتيب حسب:' : 'Sort By:'}
            </span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => {
                  if (sortBy === 'period') setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
                  else { setSortBy('period'); setSortOrder('asc'); }
                }}
                className={`px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 cursor-pointer ${
                  sortBy === 'period'
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <span>{isAr ? 'موعد السداد (أول الشهر أولاً)' : 'Due Period (1st of month first)'}</span>
                {sortBy === 'period' && <ArrowUpDown className="w-3 h-3" />}
              </button>
              <button
                onClick={() => {
                  if (sortBy === 'code') setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
                  else { setSortBy('code'); setSortOrder('asc'); }
                }}
                className={`px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 cursor-pointer ${
                  sortBy === 'code'
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <span>{isAr ? 'كود العميل' : 'Client Code'}</span>
                {sortBy === 'code' && <ArrowUpDown className="w-3 h-3" />}
              </button>
              <button
                onClick={() => {
                  if (sortBy === 'revenue') setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
                  else { setSortBy('revenue'); setSortOrder('desc'); }
                }}
                className={`px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 cursor-pointer ${
                  sortBy === 'revenue'
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <span>{isAr ? 'قيمة العقد الشهري' : 'Monthly Value'}</span>
                {sortBy === 'revenue' && <ArrowUpDown className="w-3 h-3" />}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {selectedClientIds.length > 0 && (
              <button
                onClick={() => setShowBatchModal(true)}
                className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center gap-1.5 transition cursor-pointer shadow-sm"
              >
                <Sliders className="w-3.5 h-3.5" />
                <span>{isAr ? `تعديل مجمع (${selectedClientIds.length})` : `Bulk Update (${selectedClientIds.length})`}</span>
              </button>
            )}
            <span className="text-slate-400 font-medium text-[11px]">
              {isAr
                ? `عرض ${filteredAndSortedClients.length} من إجمالي ${clients.length} عميل`
                : `Showing ${filteredAndSortedClients.length} of ${clients.length} clients`}
            </span>
          </div>
        </div>
      </div>

      {/* Main Client Due Periods Table & Cards */}
      <div className="space-y-3">
        {filteredAndSortedClients.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-12 text-center space-y-3">
            <Calendar className="w-12 h-12 text-slate-300 mx-auto" />
            <div className="text-base font-black text-slate-800 dark:text-slate-200">
              {isAr ? 'لا توجد نتائج مطابقة' : 'No clients found matching the selected filter'}
            </div>
            <p className="text-xs text-slate-400 max-w-sm mx-auto">
              {isAr ? 'جرب البحث باسم أو كود آخر أو تصفية فترات أخرى.' : 'Try changing your search terms or clearing the period filter.'}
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
                className={`bg-white dark:bg-slate-900 border rounded-2xl p-4 sm:p-5 transition-all shadow-xs hover:shadow-md ${
                  isSelected
                    ? 'border-indigo-500 bg-indigo-50/10'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  {/* Left Column: Client Identification */}
                  <div className="flex items-start gap-3 min-w-0 max-w-md">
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
                      className="mt-1 w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300 cursor-pointer"
                    />

                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-black font-mono px-2 py-0.5 rounded-md bg-slate-900 text-amber-300 dark:bg-slate-800">
                          #{client.clientUniqueCode || '—'}
                        </span>
                        <h3 className="text-sm font-black text-slate-900 dark:text-white truncate">
                          {client.name}
                        </h3>
                        {client.nameAr && (
                          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400" dir="rtl">
                            ({client.nameAr})
                          </span>
                        )}
                        <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full border ${
                          client.status === 'active'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}>
                          {client.status}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                        <span className="flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-slate-400" />
                          <span className="truncate max-w-[200px]">{client.location || 'Al Ain, UAE'}</span>
                        </span>
                        <span className="flex items-center gap-1">
                          <Phone className="w-3 h-3 text-slate-400" />
                          <span>{client.phone}</span>
                        </span>
                        <span className="flex items-center gap-1 font-bold text-slate-700 dark:text-slate-300">
                          <DollarSign className="w-3 h-3 text-emerald-500" />
                          <span>AED {monthlyRevenue.toLocaleString()}/mo</span>
                        </span>
                      </div>

                      {client.paymentNotes && (
                        <div className="text-[11px] text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 px-2.5 py-1 rounded-lg border border-indigo-100 dark:border-indigo-900/60 inline-flex items-center gap-1.5 mt-1">
                          <Info className="w-3 h-3 shrink-0" />
                          <span>{client.paymentNotes}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Middle Column: Current Assigned Period Badge */}
                  <div className="flex items-center gap-3">
                    <div className="text-left">
                      <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                        {isAr ? 'فترة السداد المعتمدة:' : 'Active Due Window:'}
                      </div>
                      <div className={`px-3 py-1.5 rounded-xl border font-bold text-xs flex items-center gap-2 ${periodDisplay.badgeColor}`}>
                        <Calendar className="w-3.5 h-3.5" />
                        <span>{periodDisplay.label}</span>
                      </div>
                    </div>
                  </div>

                  {/* Right Column: 1-Click Preset Buttons */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1 hidden sm:inline">
                      {isAr ? 'تحديد سريع:' : 'Quick Set:'}
                    </span>
                    {DEFAULT_PAYMENT_PERIODS.map(preset => {
                      const isActive = start === preset.startDay && end === preset.endDay;
                      return (
                        <button
                          key={preset.id}
                          disabled={isUpdatingThis}
                          onClick={() => handleQuickAssignPeriod(client, preset)}
                          className={`px-2.5 py-1.5 rounded-xl text-xs font-black transition cursor-pointer font-mono ${
                            isActive
                              ? 'bg-indigo-600 text-white shadow-sm ring-2 ring-indigo-400/40'
                              : 'bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                          } ${isUpdatingThis ? 'opacity-50 cursor-not-allowed' : ''}`}
                          title={`Assign to ${preset.labelEn}`}
                        >
                          {preset.shortLabelEn}
                        </button>
                      );
                    })}

                    <button
                      onClick={() => openCustomModal(client)}
                      className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 flex items-center gap-1 transition cursor-pointer"
                      title="Set custom days or owner notes"
                    >
                      <Edit2 className="w-3 h-3" />
                      <span>{isAr ? 'مخصص...' : 'Custom...'}</span>
                    </button>

                    {onSendWhatsApp && (
                      <button
                        onClick={() => onSendWhatsApp(client, 'payment_reminder')}
                        className="p-1.5 rounded-xl text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition cursor-pointer"
                        title={isAr ? 'إرسال تذكير بموعد السداد عبر واتساب' : 'Send WhatsApp Payment Reminder'}
                      >
                        <Send className="w-4 h-4" />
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
              <button
                type="button"
                disabled={isSavingCustom}
                onClick={handleSaveCustomPeriod}
                className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition flex items-center gap-2 shadow-sm cursor-pointer"
              >
                {isSavingCustom ? (
                  <span>{isAr ? 'جاري الحفظ...' : 'Saving...'}</span>
                ) : (
                  <>
                    <Check className="w-4 h-4" />
                    <span>{isAr ? 'حفظ فترة السداد' : 'Save Payment Period'}</span>
                  </>
                )}
              </button>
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
              <button
                onClick={handleBatchAssign}
                className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition shadow-sm cursor-pointer flex items-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>{isAr ? 'تطبيق على المحددين' : 'Apply to Selected'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
