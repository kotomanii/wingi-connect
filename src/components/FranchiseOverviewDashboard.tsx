import React, { useState, useMemo } from 'react';
import {
  Building2,
  MapPin,
  Clock,
  Sparkles,
  ArrowRight,
  Search,
  X,
  FileCheck,
  Calendar,
  CreditCard,
  MessageSquare,
  AlertTriangle,
  Link as LinkIcon,
  Copy,
  Check,
  ExternalLink,
  ShieldCheck,
  Eye,
  CheckCircle2,
  TrendingUp,
  Download,
  Filter
} from 'lucide-react';
import { Client, ServiceLog, BillingRecord, ServiceRequest, ClientReport } from '../types';
import { isSavedAndLoggedVisit, getEffectiveServiceLogDate } from '../utils/serviceLogUtils';

interface FranchiseOverviewDashboardProps {
  franchiseName: string;
  franchiseId: string;
  branches: Client[];
  allClients: Client[];
  serviceLogs: ServiceLog[];
  billingRecords: BillingRecord[];
  serviceRequests?: ServiceRequest[];
  clientReports?: ClientReport[];
  language: 'en' | 'ar';
  onSelectBranch: (branch: Client) => void;
  onOpenCertificate: (log: ServiceLog, branch: Client) => void;
  onExitFranchise?: () => void;
}

export const FranchiseOverviewDashboard: React.FC<FranchiseOverviewDashboardProps> = ({
  franchiseName,
  franchiseId,
  branches,
  allClients,
  serviceLogs,
  billingRecords,
  serviceRequests = [],
  clientReports = [],
  language,
  onSelectBranch,
  onOpenCertificate,
  onExitFranchise
}) => {
  const isAr = language === 'ar';
  const [activeSubTab, setActiveSubTab] = useState<'branches' | 'logs' | 'schedules' | 'billing' | 'requests'>('branches');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedBranchFilter, setSelectedBranchFilter] = useState<string>('all');
  const [copiedLink, setCopiedLink] = useState<string | null>(null);
  const [logSearchQuery, setLogSearchQuery] = useState('');

  // Franchise URL
  const franchiseUrl = typeof window !== 'undefined'
    ? `${window.location.origin}/?portal=1&franchise=${encodeURIComponent(franchiseId || franchiseName)}`
    : `https://wingiconnect.com/?portal=1&franchise=${encodeURIComponent(franchiseId || franchiseName)}`;

  const handleCopyLink = (url: string, key: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(url);
      setCopiedLink(key);
      setTimeout(() => setCopiedLink(null), 2500);
    }
  };

  // Branch IDs in this franchise
  const branchIds = useMemo(() => branches.map(b => b.id).filter(Boolean) as string[], [branches]);

  // Aggregate Logs for all branches in this franchise (only saved & logged visits)
  const franchiseLogs = useMemo(() => {
    return serviceLogs.filter(log => {
      if (!isSavedAndLoggedVisit(log)) return false;
      const logCid = (log.clientId || '').trim().toUpperCase();
      const logCidNum = logCid.replace(/^CL[-_\s]*/i, '').replace(/[-_\s]/g, '');

      // Check if matches any branch ID
      const matchesId = branchIds.some(bid => {
        const bCid = bid.trim().toUpperCase();
        const bCidNum = bCid.replace(/^CL[-_\s]*/i, '').replace(/[-_\s]/g, '');
        return logCid === bCid || (logCidNum && bCidNum && logCidNum === bCidNum);
      });
      if (matchesId) return true;

      // Check if log name matches any branch name
      const logName = (log.clientName || '').trim().toLowerCase();
      if (logName) {
        if (franchiseName && logName.includes(franchiseName.toLowerCase())) return true;
        const matchesBranchName = branches.some(b => {
          const bName = (b.branchName || '').trim().toLowerCase();
          return bName.length > 2 && logName.includes(bName);
        });
        if (matchesBranchName) return true;
      }

      return false;
    }).sort((a, b) => getEffectiveServiceLogDate(b).localeCompare(getEffectiveServiceLogDate(a)));
  }, [serviceLogs, branchIds, branches, franchiseName]);

  // Filtered branches for directory
  const filteredBranches = useMemo(() => {
    if (!searchTerm.trim()) return branches;
    const term = searchTerm.toLowerCase().trim();
    return branches.filter(b =>
      (b.branchName && b.branchName.toLowerCase().includes(term)) ||
      (b.name && b.name.toLowerCase().includes(term)) ||
      (b.nameAr && b.nameAr.includes(term)) ||
      (b.id && b.id.toLowerCase().includes(term)) ||
      (b.location && b.location.toLowerCase().includes(term))
    );
  }, [branches, searchTerm]);

  // Aggregate Billing for all branches
  const franchiseBills = useMemo(() => {
    return billingRecords.filter(bill => {
      const bCid = (bill.clientId || '').trim().toUpperCase();
      return branchIds.some(bid => bid.trim().toUpperCase() === bCid);
    }).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [billingRecords, branchIds]);

  const totalBilled = useMemo(() => {
    return franchiseBills.reduce((acc, b) => acc + (b.amountDue || 0), 0);
  }, [franchiseBills]);

  const totalPaid = useMemo(() => {
    return franchiseBills.reduce((acc, b) => acc + (b.amountPaid || 0), 0);
  }, [franchiseBills]);

  const totalOutstanding = totalBilled - totalPaid;

  // Filtered logs in stream
  const filteredLogs = useMemo(() => {
    return franchiseLogs.filter(log => {
      if (selectedBranchFilter !== 'all') {
        const logCid = (log.clientId || '').trim().toUpperCase();
        if (logCid !== selectedBranchFilter.trim().toUpperCase()) return false;
      }
      if (logSearchQuery.trim()) {
        const q = logSearchQuery.toLowerCase().trim();
        const clientMatch = (log.clientName || '').toLowerCase().includes(q);
        const techMatch = ((log as any).technicianName || log.clientSigneeName || '').toLowerCase().includes(q);
        const dateMatch = (log.originalDate || log.rescheduledDate || '').includes(q);
        const notesMatch = (log.comments || '').toLowerCase().includes(q);
        if (!clientMatch && !techMatch && !dateMatch && !notesMatch) return false;
      }
      return true;
    });
  }, [franchiseLogs, selectedBranchFilter, logSearchQuery]);

  // Helper to find branch object for a given log
  const getBranchForLog = (log: ServiceLog): Client | undefined => {
    const logCid = (log.clientId || '').trim().toUpperCase();
    return branches.find(b => b.id.trim().toUpperCase() === logCid) || branches[0];
  };

  const getServiceLabel = (type?: string) => {
    if (!type) return isAr ? 'صيانة مصيدة الدهون' : 'Grease Trap Maintenance';
    if (isAr) {
      if (type.includes('GTC')) return 'صيانة وتنظيف مصيدة الدهون';
      if (type.includes('PUMP')) return 'سحب وتفريغ الشحوم';
      return type;
    }
    return type;
  };

  const getFrequencyLabel = (freq?: string) => {
    if (freq === '1') return isAr ? 'شهرياً (مرة بالشهر)' : 'Monthly (1x)';
    if (freq === '2') return isAr ? 'نصف شهري (مرتان بالشهر)' : 'Twice Monthly (2x)';
    if (freq === '4') return isAr ? 'أسبوعياً (4 مرات بالشهر)' : 'Weekly (4x)';
    return freq || (isAr ? 'دوري' : 'Periodic');
  };

  return (
    <div id="franchise-overview-dashboard" className="w-full space-y-6 animate-fade-in pb-12">
      {/* 1. FRANCHISE OWNER HQ HERO BANNER */}
      <div className="bg-gradient-to-br from-indigo-950 via-slate-900 to-indigo-900 text-white rounded-3xl p-6 sm:p-8 shadow-2xl border border-indigo-700/40 relative overflow-hidden">
        <div className="absolute -top-24 -right-24 w-72 h-72 bg-indigo-500/15 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-72 h-72 bg-cyan-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-indigo-500/20 border border-indigo-400/30 text-indigo-200 text-xs font-bold uppercase tracking-widest backdrop-blur-md">
              <Building2 className="w-4 h-4 text-indigo-300" />
              <span>{isAr ? 'بوابة مالك الامتياز الموحدة (HQ)' : 'Franchise Owner HQ Portal'}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono font-bold bg-white/10 px-3 py-1 rounded-xl border border-white/15 text-indigo-200">
                {isAr ? 'كود الامتياز:' : 'Franchise ID:'} <span className="text-white font-extrabold">{franchiseId}</span>
              </span>
              {onExitFranchise && (
                <button
                  type="button"
                  onClick={onExitFranchise}
                  className="text-xs font-bold text-slate-300 hover:text-white bg-slate-800/80 hover:bg-slate-800 border border-slate-700 px-3 py-1 rounded-xl transition cursor-pointer"
                >
                  {isAr ? 'خروج' : 'Exit'}
                </button>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <h1 className="text-2xl sm:text-4xl font-extrabold text-white tracking-tight">
              {franchiseName}
            </h1>
            <p className="text-xs sm:text-sm text-indigo-200/90 max-w-2xl font-medium leading-relaxed">
              {isAr
                ? `لوحة التحكم المركزية لمالك الامتياز — متابعة جميع الفروع (${branches.length} فروع)، سجلات تنظيف مصائد الدهون، شهادات البلدية المعتمدة، والفواتير في صفحة موحدة.`
                : `Executive Multi-Branch Control Center — manage all ${branches.length} franchise branches, view aggregated grease trap cleaning logs, certified municipal compliance reports, and consolidated accounts.`}
            </p>
          </div>

          {/* Franchise Owner Share Link Bar */}
          <div className="bg-slate-900/80 border border-indigo-500/30 rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-inner">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-2 bg-indigo-600/80 text-white rounded-xl shrink-0">
                <LinkIcon className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-[10.5px] font-extrabold uppercase tracking-widest text-indigo-300 font-mono">
                    {isAr ? 'رابط مالك الامتياز الموحد (كافة الفروع):' : 'Franchise Owner HQ Unified Link (All Branches):'}
                  </span>
                  <span className="text-[9px] font-bold text-emerald-400 bg-emerald-950/80 px-2 py-0.5 rounded-full border border-emerald-500/30 shrink-0">
                    {isAr ? 'شامل لجميع الفروع' : 'All-Branches Access'}
                  </span>
                </div>
                <p className="text-xs font-mono font-medium text-slate-300 truncate mt-0.5">
                  {franchiseUrl}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleCopyLink(franchiseUrl, 'franchise_link')}
                className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
              >
                {copiedLink === 'franchise_link' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-300" />
                    <span>{isAr ? 'تم النسخ!' : 'Copied!'}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>{isAr ? 'نسخ رابط الامتياز' : 'Copy HQ Link'}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 2. EXECUTIVE MULTI-BRANCH METRIC TILES */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* Total Branches */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs flex items-center gap-3.5">
          <div className="p-3 bg-indigo-50 dark:bg-indigo-950/80 text-indigo-600 dark:text-indigo-400 rounded-2xl shrink-0">
            <Building2 className="w-6 h-6" />
          </div>
          <div>
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 font-mono">
              {isAr ? 'إجمالي الفروع' : 'Total Branches'}
            </p>
            <h3 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white mt-0.5">
              {branches.length} <span className="text-xs font-bold text-slate-500">{isAr ? 'فرع' : 'Branches'}</span>
            </h3>
          </div>
        </div>

        {/* Total Cleaning Visits */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs flex items-center gap-3.5">
          <div className="p-3 bg-emerald-50 dark:bg-emerald-950/80 text-emerald-600 dark:text-emerald-400 rounded-2xl shrink-0">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div>
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 font-mono">
              {isAr ? 'خدمات تم إنجازها' : 'Total Cleanings'}
            </p>
            <h3 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white mt-0.5">
              {franchiseLogs.length} <span className="text-xs font-bold text-emerald-600">{isAr ? 'زيارة' : 'Visits'}</span>
            </h3>
          </div>
        </div>

        {/* Municipal Compliance Health */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs flex items-center gap-3.5">
          <div className="p-3 bg-sky-50 dark:bg-sky-950/80 text-sky-600 dark:text-sky-400 rounded-2xl shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 font-mono">
              {isAr ? 'حالة المطابقة للبلدية' : 'Compliance Health'}
            </p>
            <h3 className="text-xl sm:text-2xl font-black text-sky-600 dark:text-sky-400 mt-0.5">
              100% <span className="text-xs font-bold text-slate-500">{isAr ? 'معتمد' : 'Certified'}</span>
            </h3>
          </div>
        </div>

        {/* Consolidated Balance */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-xs flex items-center gap-3.5">
          <div className="p-3 bg-amber-50 dark:bg-amber-950/80 text-amber-600 dark:text-amber-400 rounded-2xl shrink-0">
            <CreditCard className="w-6 h-6" />
          </div>
          <div>
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 font-mono">
              {isAr ? 'الفواتير المجمعة' : 'Consolidated Invoices'}
            </p>
            <h3 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white mt-0.5">
              {totalBilled.toLocaleString()} <span className="text-xs font-bold text-slate-500">AED</span>
            </h3>
          </div>
        </div>
      </div>

      {/* 3. MULTI-BRANCH TABS NAVIGATION */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-1.5 shadow-xs flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setActiveSubTab('branches')}
          className={`flex-1 min-w-[140px] py-2.5 px-4 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
            activeSubTab === 'branches'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Building2 className="w-4 h-4" />
          <span>{isAr ? 'فروع الامتياز' : 'Branches Directory'}</span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
            activeSubTab === 'branches' ? 'bg-indigo-700 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
          }`}>
            {branches.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('logs')}
          className={`flex-1 min-w-[140px] py-2.5 px-4 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
            activeSubTab === 'logs'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <FileCheck className="w-4 h-4" />
          <span>{isAr ? 'سجلات التنظيف والشهادات' : 'All-Branches Cleaning Logs'}</span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
            activeSubTab === 'logs' ? 'bg-indigo-700 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
          }`}>
            {franchiseLogs.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('billing')}
          className={`flex-1 min-w-[140px] py-2.5 px-4 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
            activeSubTab === 'billing'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <CreditCard className="w-4 h-4" />
          <span>{isAr ? 'الحسابات والفواتير المجمعة' : 'Consolidated Invoices'}</span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
            activeSubTab === 'billing' ? 'bg-indigo-700 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
          }`}>
            {franchiseBills.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('schedules')}
          className={`flex-1 min-w-[140px] py-2.5 px-4 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
            activeSubTab === 'schedules'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Calendar className="w-4 h-4" />
          <span>{isAr ? 'الجدول الزمني العام' : 'Network Schedule'}</span>
        </button>
      </div>

      {/* 4. TAB CONTENTS */}

      {/* TAB 1: BRANCHES DIRECTORY */}
      {activeSubTab === 'branches' && (
        <div className="space-y-4">
          {/* Search Bar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 rtl:left-auto rtl:right-3.5" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={isAr ? 'ابحث باسم الفرع، كود العميل، أو المنطقة...' : 'Search branch name, ID, or location...'}
                className="w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold pl-10 rtl:pl-3 rtl:pr-10 pr-9 py-2.5 rounded-xl focus:outline-none focus:border-indigo-600 dark:focus:border-indigo-500 transition"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-3 rtl:right-auto rtl:left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="text-xs font-bold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-3.5 py-2.5 rounded-xl text-center shrink-0 font-mono">
              {isAr ? `إجمالي الفروع المسجلة: ${filteredBranches.length}` : `Network Branches: ${filteredBranches.length}`}
            </div>
          </div>

          {/* Branch Cards Grid */}
          {filteredBranches.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center space-y-3">
              <Building2 className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
              <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
                {isAr ? 'لم يتم العثور على فروع تطابق بحثك' : 'No branches match your search'}
              </p>
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                {isAr ? 'إعادة ضبط البحث' : 'Reset Search'}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredBranches.map((branch) => {
                const branchUrl = typeof window !== 'undefined'
                  ? `${window.location.protocol}//${window.location.host}?client=${encodeURIComponent(branch.id)}`
                  : `https://wingiconnect.com/portal?client=${encodeURIComponent(branch.id)}`;

                // Count visits for this specific branch
                const branchVisitsCount = franchiseLogs.filter(l => (l.clientId || '').toUpperCase() === branch.id.toUpperCase()).length;

                return (
                  <div
                    key={branch.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-500 dark:hover:border-indigo-500 rounded-2xl p-5 shadow-xs hover:shadow-md transition-all group flex flex-col justify-between space-y-4"
                  >
                    <div className="space-y-3">
                      {/* Top Bar of Card */}
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-[10px] font-extrabold uppercase font-mono mb-1">
                            <span>{isAr ? 'فرع امتياز' : 'Franchise Branch'}</span>
                          </div>
                          <h3 className="text-base font-extrabold text-slate-900 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition">
                            {branch.branchName || branch.name}
                          </h3>
                          {branch.nameAr && (
                            <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                              {branch.nameAr}
                            </p>
                          )}
                        </div>
                        <span className="text-[10.5px] font-mono font-extrabold px-2.5 py-1 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg shrink-0">
                          {branch.id}
                        </span>
                      </div>

                      {/* Location & Meta info */}
                      <div className="space-y-2 text-xs text-slate-600 dark:text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800/80">
                        <div className="flex items-center gap-2">
                          <MapPin className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                          <span className="truncate font-medium">{branch.location || 'Al Ain Commercial District'}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Sparkles className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                          <span className="truncate font-medium">{getServiceLabel(branch.serviceType)}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Clock className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                          <span className="truncate font-medium">{getFrequencyLabel(branch.frequency)}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          <span className="font-semibold text-slate-700 dark:text-slate-300">
                            {isAr ? `الزيارات المسجلة: ${branchVisitsCount} زيارة` : `Completed Visits: ${branchVisitsCount}`}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      {/* Primary CTA: Open Branch Dashboard (Full Privileges) */}
                      <button
                        type="button"
                        onClick={() => onSelectBranch(branch)}
                        className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white font-bold text-xs rounded-xl shadow-xs hover:shadow-sm transition flex items-center justify-center gap-2 cursor-pointer group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5"
                      >
                        <Building2 className="w-4 h-4" />
                        <span>{isAr ? 'الدخول لملف هذا الفرع (كامل الصلاحيات)' : 'Open Branch Portal (Full Privileges)'}</span>
                        <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
                      </button>

                      {/* Secondary: Copy Branch Direct Link */}
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleCopyLink(branchUrl, `branch_${branch.id}`)}
                          className="flex-1 py-1.5 px-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-semibold text-[11px] rounded-lg transition flex items-center justify-center gap-1.5 cursor-pointer font-mono"
                          title={isAr ? 'نسخ رابط مدير الفرع المباشر' : 'Copy Branch Manager Direct Link'}
                        >
                          {copiedLink === `branch_${branch.id}` ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-600" />
                              <span>{isAr ? 'تم نسخ رابط الفرع' : 'Branch Link Copied'}</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3 text-slate-500" />
                              <span>{isAr ? 'نسخ رابط الفرع' : 'Copy Branch Link'}</span>
                            </>
                          )}
                        </button>

                        <a
                          href={branchUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-lg transition flex items-center justify-center shrink-0"
                          title={isAr ? 'فتح في تبويب جديد' : 'Open in New Tab'}
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: AGGREGATED CLEANING LOGS & COMPLIANCE CERTIFICATES */}
      {activeSubTab === 'logs' && (
        <div className="space-y-4">
          {/* Filter Bar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              {/* Branch Filter Dropdown */}
              <div className="flex items-center gap-2 min-w-[200px]">
                <Filter className="w-4 h-4 text-slate-400 shrink-0" />
                <select
                  value={selectedBranchFilter}
                  onChange={(e) => setSelectedBranchFilter(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold px-3 py-2 rounded-xl focus:outline-none focus:border-indigo-600"
                >
                  <option value="all">{isAr ? '🏢 كافة فروع الامتياز (الكل)' : '🏢 All Franchise Branches (Combined)'}</option>
                  {branches.map(b => (
                    <option key={b.id} value={b.id}>
                      {b.branchName || b.name} ({b.id})
                    </option>
                  ))}
                </select>
              </div>

              {/* Search Query */}
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 rtl:left-auto rtl:right-3" />
                <input
                  type="text"
                  value={logSearchQuery}
                  onChange={(e) => setLogSearchQuery(e.target.value)}
                  placeholder={isAr ? 'بحث بالتاريخ، الفني، الملاحظات...' : 'Search date, technician, notes...'}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold pl-9 rtl:pl-3 rtl:pr-9 pr-3 py-2 rounded-xl focus:outline-none focus:border-indigo-600"
                />
              </div>
            </div>

            <div className="text-xs font-bold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-3 py-2 rounded-xl text-center shrink-0 font-mono">
              {isAr ? `العمليات: ${filteredLogs.length}` : `Records: ${filteredLogs.length}`}
            </div>
          </div>

          {/* Logs List Table */}
          {filteredLogs.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center space-y-3">
              <FileCheck className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
              <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
                {isAr ? 'لا توجد سجلات تنظيف مسجلة مطابقة للبحث' : 'No service cleaning logs found for this filter'}
              </p>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left rtl:text-right border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-bold uppercase tracking-wider text-[10.5px]">
                      <th className="p-3.5">{isAr ? 'الفرع' : 'Branch'}</th>
                      <th className="p-3.5">{isAr ? 'تاريخ الخدمة' : 'Service Date'}</th>
                      <th className="p-3.5">{isAr ? 'الفني والوقت' : 'Technician & Time'}</th>
                      <th className="p-3.5">{isAr ? 'حالة الامتثال' : 'Compliance Status'}</th>
                      <th className="p-3.5">{isAr ? 'الصور' : 'Photos'}</th>
                      <th className="p-3.5 text-center">{isAr ? 'شهادة البلدية' : 'Municipal Certificate'}</th>
                      <th className="p-3.5 text-center">{isAr ? 'ملف الفرع' : 'Branch Portal'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredLogs.map((log) => {
                      const branch = getBranchForLog(log);
                      const hasPhotos = !!(log.beforePicture || log.afterPicture || (log.beforeMedia && log.beforeMedia.length > 0) || (log.afterMedia && log.afterMedia.length > 0));

                      return (
                        <tr key={log.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition">
                          {/* Branch Info */}
                          <td className="p-3.5 font-bold text-slate-900 dark:text-white">
                            <div className="flex items-center gap-2">
                              <Building2 className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                              <div>
                                <span>{branch?.branchName || log.clientName || branch?.name}</span>
                                {branch?.id && (
                                  <span className="block text-[10px] font-mono text-slate-400 font-normal">
                                    {branch.id}
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>

                          {/* Date */}
                          <td className="p-3.5 font-semibold text-slate-800 dark:text-slate-200 font-mono">
                            {log.originalDate || log.rescheduledDate}
                          </td>

                          {/* Tech & Time */}
                          <td className="p-3.5 text-slate-600 dark:text-slate-400">
                            <div>{(log as any).technicianName || log.clientSigneeName || 'Wingi Service Team'}</div>
                            {(log.timeIn || log.timeOut) && (
                              <div className="text-[10.5px] font-mono text-slate-400">
                                {log.timeIn || '--:--'} - {log.timeOut || '--:--'}
                              </div>
                            )}
                          </td>

                          {/* Status */}
                          <td className="p-3.5">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10.5px] font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                              <ShieldCheck className="w-3 h-3 text-emerald-600" />
                              <span>{isAr ? 'مطابق ومعتمد' : 'Clean & Certified'}</span>
                            </span>
                          </td>

                          {/* Photos */}
                          <td className="p-3.5">
                            {hasPhotos ? (
                              <span className="text-[10.5px] font-bold text-indigo-600 dark:text-indigo-400 flex items-center gap-1">
                                <Eye className="w-3.5 h-3.5" />
                                <span>{isAr ? 'مرفق صور' : 'Photos Available'}</span>
                              </span>
                            ) : (
                              <span className="text-slate-400 text-[10.5px]">{isAr ? 'بدون صور' : 'No photos'}</span>
                            )}
                          </td>

                          {/* Certificate Action */}
                          <td className="p-3.5 text-center">
                            <button
                              type="button"
                              onClick={() => branch && onOpenCertificate(log, branch)}
                              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 mx-auto cursor-pointer shadow-xs"
                            >
                              <FileCheck className="w-3.5 h-3.5" />
                              <span>{isAr ? 'معاينة الشهادة' : 'View Certificate'}</span>
                            </button>
                          </td>

                          {/* Branch Portal Link */}
                          <td className="p-3.5 text-center">
                            {branch && (
                              <button
                                type="button"
                                onClick={() => onSelectBranch(branch)}
                                className="px-2.5 py-1 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950 rounded-lg text-xs font-bold transition cursor-pointer"
                              >
                                {isAr ? 'فتح الفرع ➔' : 'Branch ➔'}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: CONSOLIDATED INVOICES & BILLING */}
      {activeSubTab === 'billing' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {isAr ? 'الحسابات والفواتير المجمعة للامتياز' : 'Consolidated Franchise Billing & Invoices'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isAr
                    ? 'كشف الحسابات والفواتير الصادرة لكافة فروع الامتياز'
                    : 'Aggregated accounts and invoices issued across all franchise branches'}
                </p>
              </div>
              <div className="flex items-center gap-2 font-mono">
                <div className="bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-3 py-1.5 rounded-xl text-right">
                  <span className="text-[10px] uppercase text-emerald-700 font-bold block">{isAr ? 'المسدد' : 'Paid'}</span>
                  <span className="text-sm font-extrabold text-emerald-700">{totalPaid.toLocaleString()} AED</span>
                </div>
                <div className="bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 px-3 py-1.5 rounded-xl text-right">
                  <span className="text-[10px] uppercase text-amber-700 font-bold block">{isAr ? 'المستحق' : 'Outstanding'}</span>
                  <span className="text-sm font-extrabold text-amber-700">{totalOutstanding.toLocaleString()} AED</span>
                </div>
              </div>
            </div>

            {franchiseBills.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <CreditCard className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-xs font-bold text-slate-600 dark:text-slate-400">
                  {isAr ? 'لا توجد فواتير مسجلة للامتياز حتى الآن' : 'No invoices generated yet for this franchise'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left rtl:text-right border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-bold uppercase text-[10.5px]">
                      <th className="p-3">{isAr ? 'رقم الفاتورة' : 'Invoice #'}</th>
                      <th className="p-3">{isAr ? 'الفرع' : 'Branch'}</th>
                      <th className="p-3">{isAr ? 'التاريخ' : 'Date'}</th>
                      <th className="p-3">{isAr ? 'المبلغ' : 'Amount'}</th>
                      <th className="p-3">{isAr ? 'الحالة' : 'Status'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium">
                    {franchiseBills.map((bill) => {
                      const branch = branches.find(b => b.id === bill.clientId);
                      const isPaid = bill.status === 'paid' || bill.amountPaid >= bill.amountDue;

                      return (
                        <tr key={bill.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition">
                          <td className="p-3 font-mono font-bold text-indigo-600 dark:text-indigo-400">
                            {bill.id}
                          </td>
                          <td className="p-3 font-bold text-slate-800 dark:text-slate-200">
                            {branch?.branchName || branch?.name || bill.clientName || bill.clientId}
                          </td>
                          <td className="p-3 font-mono text-slate-600 dark:text-slate-400">
                            {bill.createdAt ? bill.createdAt.split('T')[0] : '--'}
                          </td>
                          <td className="p-3 font-mono font-extrabold text-slate-900 dark:text-white">
                            {bill.amountDue} AED
                          </td>
                          <td className="p-3">
                            <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold font-mono ${
                              isPaid
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-200'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border border-amber-200'
                            }`}>
                              {isPaid ? (isAr ? 'مسددة' : 'PAID') : (isAr ? 'مستحقة' : 'PENDING')}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: MASTER NETWORK SCHEDULE */}
      {activeSubTab === 'schedules' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
              {isAr ? 'الجدول الزمني العام ومواعيد الصيانة للفروع' : 'Network Master Cleaning Schedule'}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {branches.map(b => (
                <div key={b.id} className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="font-extrabold text-slate-900 dark:text-white text-sm">
                      {b.branchName || b.name}
                    </h4>
                    <span className="text-[10.5px] font-mono font-bold bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 px-2 py-0.5 rounded">
                      {b.id}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    📍 {b.location || 'Al Ain'} • 🔄 {getFrequencyLabel(b.frequency)}
                  </p>
                  <div className="pt-2 flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      {isAr ? 'نوع الخدمة:' : 'Service:'} {getServiceLabel(b.serviceType)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectBranch(b)}
                      className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      {isAr ? 'تفاصيل الفرع ➔' : 'View Branch ➔'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
