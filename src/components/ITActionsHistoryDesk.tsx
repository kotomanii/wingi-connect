import React, { useState, useEffect } from 'react';
import { 
  History, 
  ShieldCheck, 
  Search, 
  Filter, 
  Download, 
  Trash2, 
  Edit3, 
  FileText, 
  Calendar, 
  User, 
  Clock, 
  ChevronDown, 
  ChevronUp, 
  AlertTriangle,
  RefreshCw,
  Eye,
  CheckCircle2,
  Lock
} from 'lucide-react';
import { subscribePasscodeActions, PasscodeActionAudit } from '../utils/passcodeAuditLogger';
import { useLanguage } from '../utils/LanguageContext';

export default function ITActionsHistoryDesk() {
  const { language, theme } = useLanguage();
  const isAr = language === 'ar';
  const [records, setRecords] = useState<PasscodeActionAudit[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'INVOICE_EDIT' | 'INVOICE_DELETE' | 'INVOICE_DOWNLOAD'>('all');
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    const unsub = subscribePasscodeActions((items) => {
      setRecords(items);
      setLoading(false);
    });
    return () => unsub();
  }, []);

  const filtered = records.filter((rec) => {
    const matchesSearch = 
      (rec.invoiceNumber || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (rec.vendorName || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (rec.userName || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (rec.userEmail || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (rec.changeSummary || '').toLowerCase().includes(searchTerm.toLowerCase());

    const matchesType = typeFilter === 'all' || rec.actionType === typeFilter;
    return matchesSearch && matchesType;
  });

  const totalEdits = records.filter((r) => r.actionType === 'INVOICE_EDIT').length;
  const totalDeletions = records.filter((r) => r.actionType === 'INVOICE_DELETE').length;

  const exportCsv = () => {
    if (records.length === 0) return;
    const headers = ['Timestamp', 'Action Type', 'Invoice #', 'Vendor', 'Total AED', 'User Name', 'Role', 'Email', 'Summary'];
    const rows = records.map((r) => [
      r.timestamp,
      r.actionType,
      r.invoiceNumber || '',
      r.vendorName || '',
      r.totalAmount || 0,
      r.userName || '',
      r.userRole || '',
      r.userEmail || '',
      `"${(r.changeSummary || '').replace(/"/g, '""')}"`
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `passcode_actions_audit_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-6 text-left animate-fade-in" dir={isAr ? 'rtl' : 'ltr'}>
      {/* Header Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 rounded-2xl shadow-xs space-y-1">
          <div className="flex items-center justify-between text-slate-500 text-xs font-bold uppercase tracking-wider">
            <span>{isAr ? 'إجمالي إجراءات رمز المرور' : 'Total Passcode Actions'}</span>
            <Lock className="w-4 h-4 text-purple-600" />
          </div>
          <p className="text-2xl font-black text-slate-900 dark:text-white font-mono">
            {records.length}
          </p>
          <span className="text-[10px] text-slate-400">
            {isAr ? 'سجلات مؤمنة ومحفوظة للأبد' : 'Permanently logged in Firestore'}
          </span>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 rounded-2xl shadow-xs space-y-1">
          <div className="flex items-center justify-between text-slate-500 text-xs font-bold uppercase tracking-wider">
            <span>{isAr ? 'تعديلات الفواتير المؤكدة' : 'Authorized Invoice Edits'}</span>
            <Edit3 className="w-4 h-4 text-amber-500" />
          </div>
          <p className="text-2xl font-black text-amber-600 font-mono">
            {totalEdits}
          </p>
          <span className="text-[10px] text-slate-400">
            {isAr ? 'تم التحقق من رمز الموظف وتوثيق الفروقات' : 'Verified with staff PIN & diff recorded'}
          </span>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 rounded-2xl shadow-xs space-y-1">
          <div className="flex items-center justify-between text-slate-500 text-xs font-bold uppercase tracking-wider">
            <span>{isAr ? 'عمليات الحذف المصرح بها' : 'Authorized Deletions'}</span>
            <Trash2 className="w-4 h-4 text-rose-500" />
          </div>
          <p className="text-2xl font-black text-rose-600 font-mono">
            {totalDeletions}
          </p>
          <span className="text-[10px] text-slate-400">
            {isAr ? 'محفوظة لقطات السجلات المحذوفة للتدقيق' : 'Full deleted snapshots archived'}
          </span>
        </div>
      </div>

      {/* Control Bar: Search, Type Filter, Export CSV */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col md:flex-row items-center justify-between gap-3">
        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 rtl:left-auto rtl:right-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={isAr ? 'بحث برقم الفاتورة، المورد، أو اسم الموظف...' : 'Search invoice #, vendor, staff name...'}
            className="w-full pl-10 rtl:pl-3 rtl:pr-10 pr-3 py-2 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-medium focus:outline-none focus:border-purple-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto justify-end">
          {/* Type Filter Buttons */}
          <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 text-[10px] font-bold uppercase tracking-wider">
            <button
              type="button"
              onClick={() => setTypeFilter('all')}
              className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                typeFilter === 'all'
                  ? 'bg-purple-600 text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {isAr ? 'الكل' : 'All'}
            </button>
            <button
              type="button"
              onClick={() => setTypeFilter('INVOICE_EDIT')}
              className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                typeFilter === 'INVOICE_EDIT'
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {isAr ? 'تعديل' : 'Edits'}
            </button>
            <button
              type="button"
              onClick={() => setTypeFilter('INVOICE_DELETE')}
              className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                typeFilter === 'INVOICE_DELETE'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {isAr ? 'حذف' : 'Deletions'}
            </button>
          </div>

          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition cursor-pointer shadow-xs"
            title="Export CSV Audit Trail"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isAr ? 'تصدير CSV' : 'Export CSV'}</span>
          </button>
        </div>
      </div>

      {/* Main Audit Records Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-950/40 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-purple-600" />
            <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-200">
              {isAr ? 'سجل إجراءات رمز المرور وتدقيق الفواتير' : 'Passcode Actions History & Security Audit'}
            </h4>
          </div>
          <span className="text-[10px] font-mono text-slate-400">
            {filtered.length} {isAr ? 'إجراء مسجل' : 'events logged'}
          </span>
        </div>

        {loading ? (
          <div className="p-12 text-center text-slate-400 text-xs flex items-center justify-center gap-2">
            <RefreshCw className="w-4 h-4 animate-spin text-purple-600" />
            <span>{isAr ? 'جاري تحميل سجل الإجراءات...' : 'Loading audit history...'}</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center space-y-2 text-slate-400">
            <Lock className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-700" />
            <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
              {isAr ? 'لا توجد إجراءات مسجلة تطابق البحث' : 'No passcode-authenticated actions found'}
            </p>
            <p className="text-[11px] text-slate-400">
              {isAr ? 'أي تعديل أو حذف لأي فاتورة برمز المرور سيظهر هنا تلقائياً للأبد' : 'Any invoice edit or deletion authorized with a PIN will be recorded here forever'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((item, idx) => {
              const isExpanded = expandedRowId === (item.id || `${idx}`);
              const dateObj = new Date(item.timestamp);
              const formattedDate = dateObj.toLocaleDateString(isAr ? 'ar-AE' : 'en-US', {
                year: 'numeric',
                month: 'short',
                day: 'numeric'
              });
              const formattedTime = dateObj.toLocaleTimeString(isAr ? 'ar-AE' : 'en-US', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit'
              });

              return (
                <div key={item.id || idx} className="p-4 sm:p-5 hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    {/* Left: Action badge & Target invoice */}
                    <div className="flex items-start gap-3">
                      <div className={`p-2.5 rounded-xl shrink-0 mt-0.5 ${
                        item.actionType === 'INVOICE_DELETE'
                          ? 'bg-rose-500/10 text-rose-500 border border-rose-500/30'
                          : item.actionType === 'INVOICE_EDIT'
                          ? 'bg-amber-500/10 text-amber-500 border border-amber-500/30'
                          : 'bg-indigo-500/10 text-indigo-500 border border-indigo-500/30'
                      }`}>
                        {item.actionType === 'INVOICE_DELETE' ? (
                          <Trash2 className="w-4 h-4" />
                        ) : item.actionType === 'INVOICE_EDIT' ? (
                          <Edit3 className="w-4 h-4" />
                        ) : (
                          <FileText className="w-4 h-4" />
                        )}
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`text-[9px] font-mono font-black uppercase px-2 py-0.5 rounded-full ${
                            item.actionType === 'INVOICE_DELETE'
                              ? 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
                              : item.actionType === 'INVOICE_EDIT'
                              ? 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300'
                              : 'bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300'
                          }`}>
                            {item.actionType.replace('_', ' ')}
                          </span>

                          <span className="text-xs font-black text-slate-900 dark:text-white">
                            {isAr ? item.actionTitleAr : item.actionTitleEn}
                          </span>

                          <span className="inline-flex items-center gap-1 text-[9px] font-bold text-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 rounded-full">
                            <CheckCircle2 className="w-2.5 h-2.5" />
                            <span>{item.verifiedPasscodeMasked || 'PIN Verified'}</span>
                          </span>
                        </div>

                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          {item.changeSummary}
                        </p>

                        <div className="flex flex-wrap items-center gap-3 text-[10px] text-slate-400 font-mono pt-0.5">
                          {item.invoiceNumber && (
                            <span>Invoice #{item.invoiceNumber}</span>
                          )}
                          {item.vendorName && (
                            <span>Vendor: {item.vendorName}</span>
                          )}
                          {item.totalAmount !== undefined && (
                            <span className="font-bold text-slate-700 dark:text-slate-300">
                              {item.totalAmount.toFixed(2)} AED
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right: Operator info & Timestamp & Expand Toggle */}
                    <div className="flex items-center justify-between lg:justify-end gap-4 border-t lg:border-t-0 pt-2 lg:pt-0 border-slate-100 dark:border-slate-800">
                      {/* Submitter/Editor User Card */}
                      <div className="flex items-center gap-2">
                        <div className="w-7 h-7 rounded-lg bg-indigo-600 text-white font-black text-[10px] flex items-center justify-center">
                          {item.userName.split(' ').map(n => n[0]).join('')}
                        </div>
                        <div className="text-left">
                          <span className="block text-[11px] font-extrabold text-slate-800 dark:text-slate-200 leading-tight">
                            {item.userName}
                          </span>
                          <span className="block text-[9px] font-mono text-slate-400 uppercase leading-none mt-0.5">
                            {item.userRole} · {item.userEmail}
                          </span>
                        </div>
                      </div>

                      {/* Timestamp */}
                      <div className="text-right font-mono text-[10px] text-slate-400 shrink-0">
                        <div className="font-bold text-slate-600 dark:text-slate-300">{formattedDate}</div>
                        <div>{formattedTime}</div>
                      </div>

                      {/* Toggle Diff Details */}
                      {(item.beforeSnapshot || item.afterSnapshot) && (
                        <button
                          type="button"
                          onClick={() => setExpandedRowId(isExpanded ? null : (item.id || `${idx}`))}
                          className="p-1.5 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-800 text-slate-500 transition cursor-pointer"
                          title="View Data Snapshot & Diff"
                        >
                          {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Expanded Data Diff / Snapshot */}
                  {isExpanded && (item.beforeSnapshot || item.afterSnapshot) && (
                    <div className="mt-4 p-4 rounded-xl bg-slate-950 text-slate-200 border border-slate-800 space-y-3 font-mono text-xs">
                      <div className="flex items-center justify-between text-[10px] text-purple-400 uppercase font-black tracking-wider border-b border-slate-800 pb-2">
                        <span>DATA AUDIT SNAPSHOT (IMMUTABLE RECORD)</span>
                        <span>Doc ID: {item.entityId}</span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {item.beforeSnapshot && (
                          <div className="space-y-1">
                            <span className="text-[10px] text-rose-400 font-bold block">
                              [BEFORE ACTION DATA]:
                            </span>
                            <pre className="p-2.5 rounded-lg bg-slate-900 border border-slate-800/80 text-[10px] text-slate-300 overflow-x-auto max-h-48 whitespace-pre-wrap">
                              {JSON.stringify(item.beforeSnapshot, null, 2)}
                            </pre>
                          </div>
                        )}

                        {item.afterSnapshot && (
                          <div className="space-y-1">
                            <span className="text-[10px] text-emerald-400 font-bold block">
                              [AFTER ACTION DATA]:
                            </span>
                            <pre className="p-2.5 rounded-lg bg-slate-900 border border-slate-800/80 text-[10px] text-slate-300 overflow-x-auto max-h-48 whitespace-pre-wrap">
                              {JSON.stringify(item.afterSnapshot, null, 2)}
                            </pre>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
