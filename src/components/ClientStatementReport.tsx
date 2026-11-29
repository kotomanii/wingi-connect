import React, { useState, useMemo, useRef } from 'react';
import { Client, BillingRecord, BillingStatus } from '../types';
import { 
  Printer, 
  Download, 
  Copy, 
  Check, 
  Search, 
  Filter, 
  FileText, 
  DollarSign, 
  CheckCircle2, 
  Clock, 
  AlertTriangle, 
  Building, 
  ExternalLink, 
  ArrowUpDown, 
  Sparkles, 
  ChevronDown, 
  Phone, 
  MapPin, 
  Calendar,
  X,
  Share2,
  Receipt,
  Loader2
} from 'lucide-react';
import WingiLogo from './WingiLogo';
import { downloadElementAsPdf, shareOrDownloadPdf } from '../utils/pdfGenerator';
import { useLanguage } from '../utils/LanguageContext';
import { DocumentShareModal } from './DocumentShareModal';
import { formatDateTimeDDMMYYYY } from '../utils/dateFormat';

interface ClientStatementReportProps {
  clients: Client[];
  billingRecords: BillingRecord[];
  onClose?: () => void;
  initialFilter?: 'all' | 'paid' | 'unpaid' | 'late' | 'partial';
  initialPeriod?: string;
}

export default function ClientStatementReport({
  clients,
  billingRecords,
  onClose,
  initialFilter = 'all',
  initialPeriod = 'all'
}: ClientStatementReportProps) {
  const { language, isRtl } = useLanguage();
  const isAr = language === 'ar';

  // Filters and Control states
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'unpaid' | 'late' | 'partial'>(initialFilter);
  const [periodFilter, setPeriodFilter] = useState<string>(initialPeriod);
  const [franchiseFilter, setFranchiseFilter] = useState<'all' | 'franchise' | 'independent'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState<'outstanding_desc' | 'due_date' | 'name_asc' | 'invoiced_desc'>('outstanding_desc');
  const [documentLang, setDocumentLang] = useState<'ar' | 'en'>(isAr ? 'ar' : 'en');
  
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [alertNotice, setAlertNotice] = useState<string | null>(null);

  const reportRef = useRef<HTMLDivElement>(null);

  const showAlert = (msg: string) => {
    setAlertNotice(msg);
    setTimeout(() => setAlertNotice(null), 3500);
  };

  // Distinct billing periods in dataset
  const availablePeriods = useMemo(() => {
    const periodSet = new Set<string>();
    billingRecords.forEach(r => {
      if (r.billingPeriod && r.billingPeriod.trim()) {
        periodSet.add(r.billingPeriod.trim());
      }
    });
    return Array.from(periodSet).sort((a, b) => b.localeCompare(a));
  }, [billingRecords]);

  // Current Date String
  const todayStr = useMemo(() => new Date().toISOString().split('T')[0], []);

  // Filtered & Sorted Billing Records
  const filteredRecords = useMemo(() => {
    return billingRecords.filter(record => {
      const matchedClient = clients.find(c => c.id === record.clientId);
      const term = searchTerm.toLowerCase().trim();

      // Search match
      const matchesSearch = !term ||
        record.clientName.toLowerCase().includes(term) ||
        (matchedClient?.nameAr && matchedClient.nameAr.toLowerCase().includes(term)) ||
        (matchedClient?.phone && matchedClient.phone.includes(term)) ||
        (matchedClient?.location && matchedClient.location.toLowerCase().includes(term)) ||
        (record.billingPeriod && record.billingPeriod.toLowerCase().includes(term));

      // Status classification
      const isLate = record.status === 'late' || (record.status === 'unpaid' && record.dueDate < todayStr);
      const isPaid = record.status === 'paid' || ((record.amountPaid || 0) >= (record.amountDue || 0) && record.amountDue > 0);
      const isPartial = (record.amountPaid || 0) > 0 && (record.amountPaid || 0) < (record.amountDue || 0);
      const isUnpaid = !isPaid && !isLate && !isPartial;

      let matchesStatus = true;
      if (statusFilter === 'paid') {
        matchesStatus = isPaid;
      } else if (statusFilter === 'unpaid') {
        matchesStatus = isUnpaid;
      } else if (statusFilter === 'late') {
        matchesStatus = isLate;
      } else if (statusFilter === 'partial') {
        matchesStatus = isPartial;
      }

      // Period match
      const matchesPeriod = periodFilter === 'all' || record.billingPeriod === periodFilter;

      // Franchise match
      let matchesFranchise = true;
      if (franchiseFilter === 'franchise') {
        matchesFranchise = !!(matchedClient?.isFranchise || matchedClient?.franchiseId);
      } else if (franchiseFilter === 'independent') {
        matchesFranchise = !(matchedClient?.isFranchise || matchedClient?.franchiseId);
      }

      return matchesSearch && matchesStatus && matchesPeriod && matchesFranchise;
    }).sort((a, b) => {
      const balA = (a.amountDue || 0) - (a.amountPaid || 0);
      const balB = (b.amountDue || 0) - (b.amountPaid || 0);

      if (sortBy === 'outstanding_desc') {
        return balB - balA;
      }
      if (sortBy === 'invoiced_desc') {
        return (b.amountDue || 0) - (a.amountDue || 0);
      }
      if (sortBy === 'due_date') {
        return (a.dueDate || '').localeCompare(b.dueDate || '');
      }
      if (sortBy === 'name_asc') {
        return a.clientName.localeCompare(b.clientName);
      }
      return 0;
    });
  }, [billingRecords, clients, searchTerm, statusFilter, periodFilter, franchiseFilter, sortBy, todayStr]);

  // Aggregate Metrics for Active Selection
  const totalInvoiced = useMemo(() => filteredRecords.reduce((sum, r) => sum + (r.amountDue || 0), 0), [filteredRecords]);
  const totalPaid = useMemo(() => filteredRecords.reduce((sum, r) => sum + (r.amountPaid || 0), 0), [filteredRecords]);
  const totalOutstanding = totalInvoiced - totalPaid;
  const totalOverdue = useMemo(() => {
    return filteredRecords
      .filter(r => (r.status === 'late' || (r.status === 'unpaid' && r.dueDate < todayStr)))
      .reduce((sum, r) => sum + ((r.amountDue || 0) - (r.amountPaid || 0)), 0);
  }, [filteredRecords, todayStr]);

  const collectionRate = totalInvoiced > 0 ? Math.round((totalPaid / totalInvoiced) * 100) : 0;
  const uniqueClientsCount = useMemo(() => new Set(filteredRecords.map(r => r.clientId)).size, [filteredRecords]);

  // Report Reference Code
  const reportRefCode = useMemo(() => `WNG-STMT-${new Date().getFullYear()}${(new Date().getMonth()+1).toString().padStart(2, '0')}-${filteredRecords.length}`, [filteredRecords.length]);

  // Title Generator
  const reportTitleEn = useMemo(() => {
    let base = 'EXECUTIVE STATEMENT OF ACCOUNTS & BILLING REPORT';
    if (statusFilter === 'paid') base = 'OFFICIAL STATEMENT OF PAID CLIENT ACCOUNTS';
    if (statusFilter === 'unpaid') base = 'PENDING RECEIVABLES & UNPAID ACCOUNTS REPORT';
    if (statusFilter === 'late') base = 'OVERDUE ARREARS & LATE COLLECTIONS REPORT';
    if (statusFilter === 'partial') base = 'PARTIAL PAYMENTS & OUTSTANDING LEDGER REPORT';
    return base;
  }, [statusFilter]);

  const reportTitleAr = useMemo(() => {
    let base = 'كشف الحسابات والتقرير المالي المعتمد للعملاء';
    if (statusFilter === 'paid') base = 'كشف وسجل العملاء المسددين بالكامل';
    if (statusFilter === 'unpaid') base = 'كشف الذمم المدينة والحسابات المعلقة غير المسددة';
    if (statusFilter === 'late') base = 'كشف المتأخرات والديون المستحقة المتجاوزة للموعد';
    if (statusFilter === 'partial') base = 'كشف الدفعات الجزئية والأرصدة المتبقية';
    return base;
  }, [statusFilter]);

  // Copy WhatsApp / Executive Summary Text
  const handleCopySummary = () => {
    const text = `📊 *WINGI CONNECT - FINANCIAL STATEMENT REPORT*\n` +
      `📄 *Report:* ${documentLang === 'ar' ? reportTitleAr : reportTitleEn}\n` +
      `🗓️ *Period Scope:* ${periodFilter === 'all' ? 'All Billing Cycles' : periodFilter}\n` +
      `👥 *Records:* ${filteredRecords.length} entries (${uniqueClientsCount} Unique Clients)\n` +
      `💰 *Total Invoiced:* AED ${totalInvoiced.toLocaleString()}\n` +
      `✅ *Total Collected:* AED ${totalPaid.toLocaleString()}\n` +
      `⚠️ *Total Outstanding:* AED ${totalOutstanding.toLocaleString()}\n` +
      `🚨 *Overdue Arrears:* AED ${totalOverdue.toLocaleString()}\n` +
      `📈 *Collection Rate:* ${collectionRate}%\n` +
      `📅 *Date Generated:* ${formatDateTimeDDMMYYYY(new Date())}\n\n` +
      `*Client Breakdown Highlights (Top 10):*\n` +
      filteredRecords.slice(0, 10).map((r, i) => {
        const bal = (r.amountDue || 0) - (r.amountPaid || 0);
        return `${i + 1}. ${r.clientName} | Due: AED ${r.amountDue.toLocaleString()} | Bal: AED ${bal.toLocaleString()} [${r.status.toUpperCase()}]`;
      }).join('\n') +
      (filteredRecords.length > 10 ? `\n...and ${filteredRecords.length - 10} more client records.` : '');

    navigator.clipboard.writeText(text);
    setCopiedSummary(true);
    showAlert(isAr ? 'تم نسخ التقرير المالي التنفيذي بنجاح!' : 'Executive report copied to clipboard!');
    setTimeout(() => setCopiedSummary(false), 3000);
  };

  // Export PDF direct
  const handleExportPdf = async () => {
    setIsExportingPdf(true);
    showAlert(isAr ? 'جارِ تجهيز وتصدير التقرير بصيغة PDF...' : 'Generating high-resolution PDF document...');
    try {
      const element = document.getElementById('printable-client-statement-sheet');
      if (element) {
        await downloadElementAsPdf(
          'printable-client-statement-sheet',
          `Wingi_${statusFilter.toUpperCase()}_Clients_Statement_${new Date().toISOString().split('T')[0]}.pdf`
        );
        showAlert(isAr ? 'تم تصدير ملف PDF بنجاح!' : 'PDF downloaded successfully!');
      }
    } catch (err) {
      console.error('PDF export error:', err);
      showAlert(isAr ? 'حدث خطأ أثناء تصدير PDF. يمكنك استخدام زر الطباعة المباشرة.' : 'Export failed. You can use direct Print.');
    } finally {
      setIsExportingPdf(false);
    }
  };

  /**
   * Implements the Web Share API in the document view.
   * When clicked: checks if 'navigator.share' is supported.
   * If so, shares the generated blob as a file; if not supported, falls back to a standard download link.
   */
  const handleShareStatement = async () => {
    if (isSharing) return;
    setIsSharing(true);
    showAlert(isAr ? 'جارِ تجهيز كشف الحساب للمشاركة...' : 'Preparing statement PDF for sharing...');

    try {
      const element = document.getElementById('printable-client-statement-sheet');
      if (!element) {
        setIsShareModalOpen(true);
        return;
      }
      const filename = `Wingi_${statusFilter.toUpperCase()}_Clients_Statement_${new Date().toISOString().split('T')[0]}.pdf`;
      const title = documentLang === 'ar' ? reportTitleAr : reportTitleEn;

      const res = await shareOrDownloadPdf(element, filename, {
        title,
        text: title
      });

      if (res.shared) {
        showAlert(isAr ? 'تمت مشاركة كشف الحساب بنجاح كملف PDF!' : 'Financial statement shared successfully as PDF file!');
      } else if (res.downloaded) {
        showAlert(isAr ? 'تم تنزيل كشف الحساب كملف PDF على جهازك' : 'Financial statement downloaded as PDF to your device');
      }
    } catch (err) {
      console.error('Share statement error:', err);
    } finally {
      setIsSharing(false);
    }
  };

  // Open Standalone Printable Window (bypasses iframe restrictions)
  const handleOpenPrintWindow = () => {
    const printElem = document.getElementById('printable-client-statement-sheet');
    if (!printElem) return;

    const docWin = window.open('', '_blank');
    if (docWin) {
      docWin.document.write(`
        <!DOCTYPE html>
        <html dir="${documentLang === 'ar' ? 'rtl' : 'ltr'}" lang="${documentLang}">
          <head>
            <title>${documentLang === 'ar' ? reportTitleAr : reportTitleEn} - ${reportRefCode}</title>
            <meta charset="UTF-8" />
            <meta name="viewport" content="width=device-width, initial-scale=1.0" />
            <script src="https://cdn.tailwindcss.com"></script>
            <style>
              @page {
                size: A4 portrait;
                margin: 12mm 10mm;
              }
              @media print {
                body {
                  background: white !important;
                  padding: 0 !important;
                  -webkit-print-color-adjust: exact !important;
                  print-color-adjust: exact !important;
                }
                .no-print {
                  display: none !important;
                }
                .page-break {
                  page-break-after: always;
                }
              }
              body {
                background-color: #f8fafc;
                color: #0f172a;
                font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
                margin: 0;
                padding: 24px;
              }
            </style>
          </head>
          <body class="bg-slate-100 min-h-screen p-4 md:p-8">
            <div class="max-w-5xl mx-auto mb-6 flex flex-wrap items-center justify-between gap-3 no-print bg-slate-900 text-white p-4 rounded-2xl shadow-xl">
              <div class="flex items-center gap-2">
                <button onclick="if(window.history.length > 1){window.history.back();}else{window.close();}" class="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer flex items-center gap-1.5 transition active:scale-95 border border-slate-700">
                  <span>←</span>
                  <span>${documentLang === 'ar' ? 'رجوع' : 'Back'}</span>
                </button>
                <button onclick="window.close()" class="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer flex items-center gap-1.5 transition active:scale-95">
                  <span>✕</span>
                  <span>${documentLang === 'ar' ? 'إغلاق المستند' : 'Close Document'}</span>
                </button>
              </div>

              <div class="hidden md:flex items-center gap-3">
                <span class="text-xl">📊</span>
                <div>
                  <h1 class="text-sm font-black uppercase tracking-wider">${documentLang === 'ar' ? reportTitleAr : reportTitleEn}</h1>
                  <p class="text-xs text-slate-400">Wingi Connect Official Financial Document Viewer</p>
                </div>
              </div>

              <div class="flex items-center gap-3">
                <!-- Share Dropdown Button -->
                <div class="relative inline-block text-left no-print">
                  <button type="button" onclick="document.getElementById('share-dropdown').classList.toggle('hidden')" class="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer flex items-center gap-1.5 transition active:scale-95">
                    <span>📤</span>
                    <span>${documentLang === 'ar' ? 'مشاركة المستند' : 'Share Document'}</span>
                  </button>
                  <div id="share-dropdown" class="hidden absolute ${documentLang === 'ar' ? 'left-0' : 'right-0'} mt-2 w-72 bg-slate-900 border border-slate-700 text-white rounded-2xl shadow-2xl p-2.5 z-50 text-xs">
                    <div class="px-3 py-1.5 border-b border-slate-800 font-extrabold text-slate-300 flex items-center justify-between text-xs">
                      <span>${documentLang === 'ar' ? 'حفظ ومشاركة ملف المستند (PDF):' : 'Save & Share Document (PDF):'}</span>
                      <button onclick="document.getElementById('share-dropdown').classList.add('hidden')" class="text-slate-400 hover:text-white cursor-pointer">&times;</button>
                    </div>
                    <button onclick="window.print();" class="w-full flex items-center gap-2.5 px-3 py-2.5 hover:bg-emerald-600/20 text-slate-200 hover:text-emerald-400 rounded-xl transition cursor-pointer text-left rtl:text-right">
                      <span class="text-base">💾</span>
                      <div>
                        <div class="font-bold text-xs">${documentLang === 'ar' ? 'حفظ كملف PDF في جهازك' : 'Save as PDF File to Device'}</div>
                        <div class="text-[10px] text-slate-400">${documentLang === 'ar' ? 'حفظ ملف المستند في المجلد أو الموقع المحدد' : 'Download and save PDF to your chosen folder'}</div>
                      </div>
                    </button>
                    <button onclick="window.print(); setTimeout(() => window.open('https://drive.google.com/drive/u/0/my-drive', '_blank'), 1000);" class="w-full flex items-center gap-2.5 px-3 py-2.5 hover:bg-amber-600/20 text-slate-200 hover:text-amber-400 rounded-xl transition cursor-pointer text-left rtl:text-right">
                      <span class="text-base">📁</span>
                      <div>
                        <div class="font-bold text-xs">Google Drive</div>
                        <div class="text-[10px] text-slate-400">${documentLang === 'ar' ? 'حفظ كـ PDF ورفع في مجلد جوجل درايف' : 'Save as PDF & upload to Google Drive'}</div>
                      </div>
                    </button>
                    <button onclick="window.print(); setTimeout(() => window.open('https://api.whatsapp.com', '_blank'), 1000);" class="w-full flex items-center gap-2.5 px-3 py-2.5 hover:bg-emerald-600/20 text-slate-200 hover:text-emerald-400 rounded-xl transition cursor-pointer text-left rtl:text-right">
                      <span class="text-base">💬</span>
                      <div>
                        <div class="font-bold text-xs">WhatsApp</div>
                        <div class="text-[10px] text-slate-400">${documentLang === 'ar' ? 'حفظ كـ PDF وإرفاقه في محادثة واتساب' : 'Save as PDF to attach in WhatsApp'}</div>
                      </div>
                    </button>
                  </div>
                </div>

                <button onclick="window.print()" class="px-5 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs uppercase tracking-wider rounded-xl cursor-pointer shadow-md transition active:scale-95">
                  🖨️ ${documentLang === 'ar' ? 'طباعة / حفظ PDF' : 'Print / Save as PDF'}
                </button>
              </div>
            </div>

            <div class="max-w-5xl mx-auto bg-white p-8 rounded-2xl shadow-xl border border-slate-200 print:border-none print:shadow-none print:p-0">
              ${printElem.innerHTML}
            </div>

            <!-- Floating Sticky Close Button -->
            <div class="no-print fixed bottom-6 right-6 z-50">
              <button onclick="window.close()" class="px-5 py-3 bg-slate-900/90 hover:bg-slate-950 text-white font-black text-xs rounded-2xl shadow-2xl border border-slate-700 flex items-center gap-2 backdrop-blur-md cursor-pointer transition active:scale-95">
                <span>✕</span>
                <span>${documentLang === 'ar' ? 'إغلاق المستند' : 'Close Document'}</span>
              </button>
            </div>

            <script>
              window.addEventListener('keydown', function(e) {
                if (e.key === 'Escape') {
                  window.close();
                }
              });
            </script>
          </body>
        </html>
      `);
      docWin.document.close();
    }
  };

  return (
    <div className="space-y-6 animate-fade-in" id="client-statement-container">
      {/* Alert toast notification */}
      {alertNotice && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-950 text-white px-5 py-3 rounded-2xl border border-slate-800 shadow-2xl flex items-center gap-3 text-xs font-bold animate-fade-in">
          <Sparkles className="w-4 h-4 text-emerald-400" />
          <span>{alertNotice}</span>
        </div>
      )}

      {/* Top Filter & Action Bar */}
      <div className="bg-white border border-slate-200 rounded-3xl p-5 shadow-sm space-y-4 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          
          {/* Header Title and Count */}
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shadow-xs">
              <FileText className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-black text-slate-900 uppercase tracking-tight">
                  {isAr ? 'كشف حسابات وتقارير العملاء والتحصيل المالي' : 'Client Statements & Printable Collections Suite'}
                </h3>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-indigo-500/10 text-indigo-700 font-mono">
                  {filteredRecords.length} {isAr ? 'سجل' : 'Records'}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {isAr 
                  ? 'عرض وتصفية العملاء (المسددين، غير المسددين، المتأخرين) وطباعة كشف حساب رسمي معتمد وبصيغة PDF' 
                  : 'Filter by Paid, Unpaid, Overdue status, view full breakdown, and print official certified financial statements'}
              </p>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Language Toggle for Statement */}
            <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 text-[10px] font-black">
              <button
                type="button"
                onClick={() => setDocumentLang('ar')}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                  documentLang === 'ar' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                عربي
              </button>
              <button
                type="button"
                onClick={() => setDocumentLang('en')}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                  documentLang === 'en' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                English
              </button>
            </div>

            {/* Copy Summary */}
            <button
              type="button"
              onClick={handleCopySummary}
              className="px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs uppercase tracking-wider transition flex items-center gap-1.5 border border-slate-200 cursor-pointer"
              title={isAr ? 'نسخ ملخص تقرير الحسابات' : 'Copy executive statement summary'}
            >
              {copiedSummary ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4 text-slate-500" />}
              <span>{copiedSummary ? (isAr ? 'تم النسخ!' : 'Copied!') : (isAr ? 'نسخ الملخص' : 'Copy Summary')}</span>
            </button>

            {/* View Document Standalone */}
            <button
              type="button"
              onClick={handleOpenPrintWindow}
              className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs uppercase tracking-wider transition flex items-center gap-1.5 shadow-sm cursor-pointer"
              title={isAr ? 'عرض الكشف المالي الرسمي في نافذة مستقلة' : 'View official financial statement document in standalone window'}
            >
              <FileText className="w-4 h-4 text-indigo-200" />
              <span>{isAr ? 'عرض المستند' : 'View Document'}</span>
            </button>

            {/* Share Document Button with Web Share API and Fallback */}
            <div className="inline-flex rounded-xl shadow-sm">
              <button
                type="button"
                onClick={handleShareStatement}
                disabled={isSharing}
                className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold rounded-l-xl rtl:rounded-l-none rtl:rounded-r-xl text-xs uppercase tracking-wider transition flex items-center gap-1.5 shadow-sm cursor-pointer"
                title={isAr ? 'مشاركة كشف الحساب (Web Share API / تنزيل PDF)' : 'Share statement (Web Share API / Download)'}
              >
                {isSharing ? (
                  <Loader2 className="w-4 h-4 animate-spin text-white" />
                ) : (
                  <Share2 className="w-4 h-4 text-white" />
                )}
                <span>{isSharing ? (isAr ? 'جارِ المشاركة...' : 'Sharing...') : (isAr ? 'مشاركة المستند' : 'Share Document')}</span>
              </button>
              <button
                type="button"
                onClick={() => setIsShareModalOpen(true)}
                className="px-2.5 py-2.5 bg-emerald-700 hover:bg-emerald-600 text-white rounded-r-xl rtl:rounded-r-none rtl:rounded-l-xl text-xs font-bold transition flex items-center cursor-pointer border-l rtl:border-l-0 rtl:border-r border-emerald-800"
                title={isAr ? 'خيارات إضافية (جوجل درايف / واتساب)' : 'More options'}
              >
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Direct PDF Download */}
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={isExportingPdf}
              className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl text-xs uppercase tracking-wider transition flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4 text-emerald-400" />
              <span>{isExportingPdf ? (isAr ? 'جارِ التحميل...' : 'Exporting...') : (isAr ? 'تحميل PDF' : 'Download PDF')}</span>
            </button>

            {/* Standalone Print */}
            <button
              type="button"
              onClick={handleOpenPrintWindow}
              className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl text-xs uppercase tracking-wider transition flex items-center gap-1.5 shadow-sm cursor-pointer"
              title={isAr ? 'فتح الكشف في نافذة منفصلة للطباعة المباشرة' : 'Open in standalone window for direct high-resolution printing'}
            >
              <Printer className="w-4 h-4 text-emerald-400" />
              <span>{isAr ? 'طباعة الكشف' : 'Print Statement'}</span>
            </button>

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>

        {/* Filter Controls Row */}
        <div className="pt-2 border-t border-slate-200 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
          
          {/* 1. Payment Status Selector */}
          <div>
            <label className="block text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
              {isAr ? 'حالة السداد والتحصيل' : 'Payment Status Filter'}
            </label>
            <div className="relative">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 cursor-pointer appearance-none"
              >
                <option value="all">{isAr ? '📊 جميع الحسابات (الكل)' : '📊 All Accounts & Records'}</option>
                <option value="paid">{isAr ? '✅ المسددون بالكامل (Paid)' : '✅ Fully Paid Clients'}</option>
                <option value="unpaid">{isAr ? '⏳ غير المسددين المعلقين (Unpaid)' : '⏳ Unpaid / Pending'}</option>
                <option value="late">{isAr ? '🚨 المتأخرون عن السداد (Overdue / Late)' : '🚨 Overdue / Past Due'}</option>
                <option value="partial">{isAr ? '🌓 مسدد جزئياً (Partial Paid)' : '🌓 Partial Payments'}</option>
              </select>
              <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-3 pointer-events-none" />
            </div>
          </div>

          {/* 2. Billing Period Selector */}
          <div>
            <label className="block text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
              {isAr ? 'فترة الفوترة / الشهر' : 'Billing Cycle / Period'}
            </label>
            <div className="relative">
              <select
                value={periodFilter}
                onChange={(e) => setPeriodFilter(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 cursor-pointer appearance-none"
              >
                <option value="all">{isAr ? '📅 كافة الفترات والأشهر' : '📅 All Billing Periods'}</option>
                {availablePeriods.map(p => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
              <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-3 pointer-events-none" />
            </div>
          </div>

          {/* 3. Franchise / Branch Filter */}
          <div>
            <label className="block text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
              {isAr ? 'نوع المنشأة والفرع' : 'Branch / Entity Type'}
            </label>
            <div className="relative">
              <select
                value={franchiseFilter}
                onChange={(e) => setFranchiseFilter(e.target.value as any)}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 cursor-pointer appearance-none"
              >
                <option value="all">{isAr ? '🏢 جميع العملاء' : '🏢 All Client Types'}</option>
                <option value="franchise">{isAr ? '🌐 شبكات الفرانشايز والفروع' : '🌐 Franchise Networks Only'}</option>
                <option value="independent">{isAr ? '🏬 المنشآت الفردية المستقلة' : '🏬 Independent Outlets'}</option>
              </select>
              <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-3 pointer-events-none" />
            </div>
          </div>

          {/* 4. Sort Order */}
          <div>
            <label className="block text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
              {isAr ? 'ترتيب السجلات بحسب' : 'Sort Criteria'}
            </label>
            <div className="relative">
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 cursor-pointer appearance-none"
              >
                <option value="outstanding_desc">{isAr ? 'الأعلى متبقي مستحق (مديونية)' : 'Highest Outstanding Balance'}</option>
                <option value="invoiced_desc">{isAr ? 'الأعلى قيمة فاتورة' : 'Highest Total Invoiced'}</option>
                <option value="due_date">{isAr ? 'تاريخ الاستحقاق' : 'Due Date (Earliest)'}</option>
                <option value="name_asc">{isAr ? 'اسم العميل (أبجدياً)' : 'Client Name (A - Z)'}</option>
              </select>
              <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-3 pointer-events-none" />
            </div>
          </div>

          {/* 5. Live Search Filter */}
          <div>
            <label className="block text-[10px] font-black uppercase tracking-wider text-slate-400 mb-1">
              {isAr ? 'بحث سريع' : 'Live Search'}
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3 pointer-events-none" />
              <input
                type="text"
                placeholder={isAr ? 'اسم العميل، الهاتف، الموقع...' : 'Client name, phone, area...'}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-3 top-3 text-slate-400 hover:text-slate-600 text-xs font-bold"
                >
                  &times;
                </button>
              )}
            </div>
          </div>

        </div>

        {/* Quick Filter Status Badges */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mr-1">
            {isAr ? 'تصفية سريعة:' : 'Quick Filters:'}
          </span>
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className={`px-3 py-1 rounded-xl text-[10px] font-extrabold uppercase transition cursor-pointer ${
              statusFilter === 'all' ? 'bg-slate-900 text-white shadow-xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            {isAr ? 'جميع العملاء' : 'All Clients'} ({billingRecords.length})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('paid')}
            className={`px-3 py-1 rounded-xl text-[10px] font-extrabold uppercase transition flex items-center gap-1 cursor-pointer ${
              statusFilter === 'paid' ? 'bg-emerald-600 text-white shadow-xs' : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
            }`}
          >
            <CheckCircle2 className="w-3 h-3" />
            <span>{isAr ? 'المسددون' : 'Paid'}</span>
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('unpaid')}
            className={`px-3 py-1 rounded-xl text-[10px] font-extrabold uppercase transition flex items-center gap-1 cursor-pointer ${
              statusFilter === 'unpaid' ? 'bg-indigo-600 text-white shadow-xs' : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
            }`}
          >
            <Clock className="w-3 h-3" />
            <span>{isAr ? 'غير المسددين (معلق)' : 'Unpaid'}</span>
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('late')}
            className={`px-3 py-1 rounded-xl text-[10px] font-extrabold uppercase transition flex items-center gap-1 cursor-pointer ${
              statusFilter === 'late' ? 'bg-rose-600 text-white shadow-xs' : 'bg-rose-50 text-rose-700 hover:bg-rose-100'
            }`}
          >
            <AlertTriangle className="w-3 h-3" />
            <span>{isAr ? 'المتأخرون عن السداد' : 'Overdue / Late'}</span>
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('partial')}
            className={`px-3 py-1 rounded-xl text-[10px] font-extrabold uppercase transition flex items-center gap-1 cursor-pointer ${
              statusFilter === 'partial' ? 'bg-amber-500 text-slate-950 font-black shadow-xs' : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
            }`}
          >
            <span>{isAr ? 'سداد جزئي' : 'Partial Paid'}</span>
          </button>
        </div>
      </div>

      {/* KPI Cards for the Current Selection */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 no-print">
        
        {/* Total Invoiced */}
        <div className="bg-white border border-slate-200 p-4.5 rounded-2xl shadow-xs space-y-1">
          <div className="flex items-center justify-between text-slate-400">
            <span className="text-[10px] font-black uppercase tracking-wider">{isAr ? 'إجمالي المفوتر' : 'Total Invoiced'}</span>
            <Receipt className="w-4 h-4 text-indigo-500" />
          </div>
          <p className="text-xl font-black font-mono text-slate-900">AED {totalInvoiced.toLocaleString()}</p>
          <p className="text-[10px] text-slate-400">{filteredRecords.length} {isAr ? 'فاتورة' : 'Invoices'}</p>
        </div>

        {/* Total Collected */}
        <div className="bg-white border border-emerald-100 p-4.5 rounded-2xl shadow-xs space-y-1 bg-emerald-50/20">
          <div className="flex items-center justify-between text-emerald-600">
            <span className="text-[10px] font-black uppercase tracking-wider">{isAr ? 'إجمالي المحصل' : 'Total Collected'}</span>
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <p className="text-xl font-black font-mono text-emerald-700">AED {totalPaid.toLocaleString()}</p>
          <p className="text-[10px] text-emerald-600 font-semibold">{collectionRate}% {isAr ? 'نسبة التحصيل' : 'Recovery Rate'}</p>
        </div>

        {/* Total Outstanding */}
        <div className="bg-white border border-indigo-100 p-4.5 rounded-2xl shadow-xs space-y-1 bg-indigo-50/20">
          <div className="flex items-center justify-between text-indigo-600">
            <span className="text-[10px] font-black uppercase tracking-wider">{isAr ? 'إجمالي المتبقي المستحق' : 'Outstanding Balance'}</span>
            <Clock className="w-4 h-4" />
          </div>
          <p className="text-xl font-black font-mono text-indigo-700">AED {totalOutstanding.toLocaleString()}</p>
          <p className="text-[10px] text-indigo-500 font-semibold">{uniqueClientsCount} {isAr ? 'عميل' : 'Unique Clients'}</p>
        </div>

        {/* Total Overdue */}
        <div className="bg-white border border-rose-100 p-4.5 rounded-2xl shadow-xs space-y-1 bg-rose-50/20">
          <div className="flex items-center justify-between text-rose-600">
            <span className="text-[10px] font-black uppercase tracking-wider">{isAr ? 'المتأخرات المتجاوزة للموعد' : 'Overdue Arrears'}</span>
            <AlertTriangle className="w-4 h-4" />
          </div>
          <p className="text-xl font-black font-mono text-rose-700">AED {totalOverdue.toLocaleString()}</p>
          <p className="text-[10px] text-rose-500 font-semibold">{isAr ? 'تتطلب متابعة فورية' : 'Requires Follow-up'}</p>
        </div>

        {/* Collection Efficiency */}
        <div className="bg-slate-900 text-white p-4.5 rounded-2xl shadow-xs space-y-1.5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between text-slate-400">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-300">{isAr ? 'كفاءة التحصيل' : 'Collection Rate'}</span>
              <Sparkles className="w-4 h-4 text-emerald-400" />
            </div>
            <p className="text-xl font-black font-mono text-emerald-400">{collectionRate}%</p>
          </div>
          <div className="w-full bg-slate-800 h-1.5 rounded-full overflow-hidden">
            <div 
              className={`h-full transition-all duration-500 ${collectionRate > 75 ? 'bg-emerald-400' : collectionRate > 40 ? 'bg-amber-400' : 'bg-rose-400'}`}
              style={{ width: `${Math.min(100, Math.max(5, collectionRate))}%` }}
            />
          </div>
        </div>

      </div>

      {/* OFFICIAL PRINTABLE STATEMENT SHEET */}
      <div 
        id="printable-client-statement-sheet" 
        ref={reportRef} 
        dir={documentLang === 'ar' ? 'rtl' : 'ltr'}
        className="bg-white border border-slate-200 rounded-3xl p-8 sm:p-10 shadow-lg space-y-8 print:p-0 print:border-none print:shadow-none print:rounded-none"
      >
        
        {/* Document Corporate Letterhead Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6 pb-6 border-b-2 border-slate-900">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 bg-transparent p-1 flex items-center justify-center">
              <WingiLogo size="sm" showTagline={false} isLink={false} />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-black text-slate-950 uppercase tracking-tight leading-tight">
                {documentLang === 'ar' 
                  ? 'وينجي لتنظيف مصائد الدهون وإزالة النفايات ذ.م.م - ش.ش.و' 
                  : 'WINGI For Grease Traps Cleaning & Wastes Removal L.L.C -S.P.C'}
              </h1>
              <p className="text-xs font-black text-indigo-600 uppercase tracking-widest mt-0.5">
                {documentLang === 'ar' ? 'قسم المحاسبة والإدارة المالية المعتمدة' : 'ACCOUNTING & FINANCIAL CONTROLLER DESK'}
              </p>
              <p className="text-[10px] text-slate-500 font-medium">
                {documentLang === 'ar' 
                  ? 'العين، أبوظبي، دولة الإمارات العربية المتحدة • ترخيص تجاري وبيئي معتمد' 
                  : 'Al Ain, Abu Dhabi, UAE • Certified Wastewater & Environmental Operations'}
              </p>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[9.5px] font-mono text-slate-500 mt-1">
                <span className="font-semibold text-indigo-700">✉ info@wingico.com</span>
                <span className="text-slate-300">•</span>
                <span className="font-semibold text-emerald-700">🌐 wingico.com</span>
                <span className="text-slate-300">•</span>
                <span>📞 +971 54 305 6752</span>
              </div>
            </div>
          </div>

          <div className={`space-y-1 font-mono text-[10px] ${documentLang === 'ar' ? 'sm:text-left' : 'sm:text-right'}`}>
            <div className="inline-block px-3 py-1 bg-slate-900 text-white rounded-lg font-bold uppercase tracking-wider text-[11px] mb-1">
              {reportRefCode}
            </div>
            <p className="text-slate-600">
              <strong className="text-slate-900">{documentLang === 'ar' ? 'تاريخ التقرير:' : 'Issue Date:'}</strong> {formatDateTimeDDMMYYYY(new Date())}
            </p>
            <p className="text-slate-600">
              <strong className="text-slate-900">{documentLang === 'ar' ? 'نطاق الدورة:' : 'Billing Scope:'}</strong> {periodFilter === 'all' ? (documentLang === 'ar' ? 'كافة الدورات المالية' : 'All Cycles') : periodFilter}
            </p>
            <p className="text-slate-600">
              <strong className="text-slate-900">{documentLang === 'ar' ? 'الحالة المحددة:' : 'Status Scope:'}</strong> {
                statusFilter === 'paid' ? (documentLang === 'ar' ? 'المسددون بالكامل' : 'Paid Only') :
                statusFilter === 'unpaid' ? (documentLang === 'ar' ? 'الذمم المعلقة' : 'Unpaid Only') :
                statusFilter === 'late' ? (documentLang === 'ar' ? 'المتأخرات' : 'Overdue Only') :
                statusFilter === 'partial' ? (documentLang === 'ar' ? 'سداد جزئي' : 'Partial Paid') :
                (documentLang === 'ar' ? 'جميع الحسابات' : 'All Accounts')
              }
            </p>
          </div>
        </div>

        {/* Document Title Banner */}
        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <span className="text-[9px] font-black uppercase tracking-widest text-indigo-600 block">
              {documentLang === 'ar' ? 'وثيقة كشف حسابات رسمية' : 'OFFICIAL CERTIFIED STATEMENT REPORT'}
            </span>
            <h2 className="text-base sm:text-lg font-black text-slate-900 uppercase tracking-tight mt-0.5">
              {documentLang === 'ar' ? reportTitleAr : reportTitleEn}
            </h2>
          </div>

          <div className="flex items-center gap-3 bg-white px-4 py-2.5 rounded-xl border border-slate-200 shadow-xs">
            <div className="text-center font-mono">
              <span className="block text-[8px] font-bold uppercase text-slate-400">{documentLang === 'ar' ? 'إجمالي السجلات' : 'Total Items'}</span>
              <span className="text-sm font-black text-slate-900">{filteredRecords.length}</span>
            </div>
            <div className="w-px h-6 bg-slate-200" />
            <div className="text-center font-mono">
              <span className="block text-[8px] font-bold uppercase text-slate-400">{documentLang === 'ar' ? 'العملاء' : 'Clients'}</span>
              <span className="text-sm font-black text-slate-900">{uniqueClientsCount}</span>
            </div>
            <div className="w-px h-6 bg-slate-200" />
            <div className="text-center font-mono">
              <span className="block text-[8px] font-bold uppercase text-slate-400">{documentLang === 'ar' ? 'نسبة التحصيل' : 'Collected'}</span>
              <span className="text-sm font-black text-emerald-600">{collectionRate}%</span>
            </div>
          </div>
        </div>

        {/* Financial Overview Summary Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-900 text-white p-5 rounded-2xl text-center">
          <div>
            <span className="block text-[9px] font-bold uppercase text-slate-400 tracking-wider">
              {documentLang === 'ar' ? 'إجمالي المفوتر' : 'Total Invoiced'}
            </span>
            <span className="text-base sm:text-lg font-black font-mono text-white">
              AED {totalInvoiced.toLocaleString()}
            </span>
          </div>
          <div>
            <span className="block text-[9px] font-bold uppercase text-emerald-400 tracking-wider">
              {documentLang === 'ar' ? 'إجمالي المحصل' : 'Total Collected'}
            </span>
            <span className="text-base sm:text-lg font-black font-mono text-emerald-400">
              AED {totalPaid.toLocaleString()}
            </span>
          </div>
          <div>
            <span className="block text-[9px] font-bold uppercase text-indigo-300 tracking-wider">
              {documentLang === 'ar' ? 'الرصيد المتبقي' : 'Outstanding Balance'}
            </span>
            <span className="text-base sm:text-lg font-black font-mono text-indigo-300">
              AED {totalOutstanding.toLocaleString()}
            </span>
          </div>
          <div>
            <span className="block text-[9px] font-bold uppercase text-rose-400 tracking-wider">
              {documentLang === 'ar' ? 'المتأخرات المتجاوزة' : 'Overdue Arrears'}
            </span>
            <span className="text-base sm:text-lg font-black font-mono text-rose-400">
              AED {totalOverdue.toLocaleString()}
            </span>
          </div>
        </div>

        {/* Main Statement Table */}
        <div className="overflow-x-auto border border-slate-200 rounded-2xl shadow-xs">
          <table className={`w-full ${documentLang === 'ar' ? 'text-right' : 'text-left'} border-collapse text-xs`}>
            <thead>
              <tr className="bg-slate-100 border-b border-slate-300 text-[10px] font-black text-slate-700 uppercase tracking-wider">
                <th className="px-3.5 py-3 text-center">#</th>
                <th className="px-4 py-3">{documentLang === 'ar' ? 'اسم العميل / المنشأة' : 'Client & Business Profile'}</th>
                <th className="px-3.5 py-3">{documentLang === 'ar' ? 'الهاتف والموقع' : 'Contact & Location'}</th>
                <th className="px-3.5 py-3">{documentLang === 'ar' ? 'دورة الفوترة' : 'Billing Cycle'}</th>
                <th className="px-3.5 py-3">{documentLang === 'ar' ? 'تاريخ الاستحقاق' : 'Due Date'}</th>
                <th className={`px-3.5 py-3 ${documentLang === 'ar' ? 'text-left' : 'text-right'}`}>{documentLang === 'ar' ? 'المفوتر (AED)' : 'Invoiced (AED)'}</th>
                <th className={`px-3.5 py-3 ${documentLang === 'ar' ? 'text-left' : 'text-right'}`}>{documentLang === 'ar' ? 'المسدد (AED)' : 'Paid (AED)'}</th>
                <th className={`px-3.5 py-3 ${documentLang === 'ar' ? 'text-left' : 'text-right'}`}>{documentLang === 'ar' ? 'المتبقي (AED)' : 'Balance (AED)'}</th>
                <th className="px-3.5 py-3 text-center">{documentLang === 'ar' ? 'الحالة' : 'Status'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredRecords.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-14 text-center text-slate-400">
                    <FileText className="w-10 h-10 mx-auto text-slate-300 mb-2" />
                    <p className="font-bold uppercase text-xs tracking-wider">
                      {documentLang === 'ar' ? 'لا توجد سجلات مطابقة للشروط المحددة' : 'No records match the active filter criteria'}
                    </p>
                  </td>
                </tr>
              ) : (
                filteredRecords.map((record, index) => {
                  const client = clients.find(c => c.id === record.clientId);
                  const isLate = record.status === 'late' || (record.status === 'unpaid' && record.dueDate < todayStr);
                  const isPaid = record.status === 'paid' || ((record.amountPaid || 0) >= (record.amountDue || 0) && record.amountDue > 0);
                  const isPartial = (record.amountPaid || 0) > 0 && (record.amountPaid || 0) < (record.amountDue || 0);
                  
                  const balance = (record.amountDue || 0) - (record.amountPaid || 0);

                  return (
                    <tr key={record.id || index} className="hover:bg-slate-50 transition print:hover:bg-transparent">
                      <td className="px-3.5 py-3 text-center font-mono text-[10px] text-slate-400 font-bold">
                        {index + 1}
                      </td>
                      
                      <td className="px-4 py-3">
                        <div className="font-black text-slate-900 uppercase">
                          {documentLang === 'ar' && client?.nameAr ? client.nameAr : record.clientName}
                        </div>
                        {documentLang === 'ar' && client?.nameAr && record.clientName && (
                          <span className="text-[10px] text-slate-400 font-medium block">{record.clientName}</span>
                        )}
                        {client?.tradeLicense && (
                          <span className="text-[9px] text-slate-400 font-mono block">TRN: {client.tradeLicense}</span>
                        )}
                      </td>

                      <td className="px-3.5 py-3 space-y-0.5">
                        <div className="font-mono text-[10px] text-slate-700">{client?.phone || '—'}</div>
                        <div className="text-[9px] text-slate-400 truncate max-w-[140px]">{client?.location || 'Al Ain'}</div>
                      </td>

                      <td className="px-3.5 py-3 font-mono text-[10px] text-slate-700 font-semibold">
                        {record.billingPeriod || '—'}
                      </td>

                      <td className="px-3.5 py-3 font-mono text-[10px]">
                        <span className={isLate ? 'text-rose-600 font-bold' : 'text-slate-600'}>
                          {record.dueDate ? formatDateTimeDDMMYYYY(record.dueDate) : '—'}
                        </span>
                        {record.paidDate && (
                          <span className="block text-[8px] text-emerald-600 font-bold">
                            {documentLang === 'ar' ? 'سُدِّد في:' : 'Paid:'} {formatDateTimeDDMMYYYY(record.paidDate)}
                          </span>
                        )}
                      </td>

                      <td className={`px-3.5 py-3 ${documentLang === 'ar' ? 'text-left' : 'text-right'} font-mono font-bold text-slate-900`}>
                        {Number(record.amountDue || 0).toLocaleString()}
                      </td>

                      <td className={`px-3.5 py-3 ${documentLang === 'ar' ? 'text-left' : 'text-right'} font-mono font-bold text-emerald-600`}>
                        {Number(record.amountPaid || 0).toLocaleString()}
                      </td>

                      <td className={`px-3.5 py-3 ${documentLang === 'ar' ? 'text-left' : 'text-right'} font-mono tabular-nums font-bold ${balance > 0 ? 'text-rose-600' : 'text-slate-400'}`}>
                        {Number(balance).toLocaleString()}
                      </td>

                      <td className="px-3.5 py-3 text-center">
                        <span className={`inline-block px-2.5 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wider border whitespace-nowrap ${
                          isPaid 
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200' 
                            : isLate 
                            ? 'bg-rose-50 text-rose-800 border-rose-200' 
                            : isPartial 
                            ? 'bg-amber-50 text-amber-800 border-amber-200' 
                            : 'bg-indigo-50 text-indigo-800 border-indigo-200'
                        }`}>
                          {isPaid 
                            ? (documentLang === 'ar' ? 'مسدد' : 'PAID') 
                            : isLate 
                            ? (documentLang === 'ar' ? 'متأخر' : 'OVERDUE') 
                            : isPartial 
                            ? (documentLang === 'ar' ? 'جزئي' : 'PARTIAL') 
                            : (documentLang === 'ar' ? 'معلق' : 'UNPAID')}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            
            {/* Grand Total Footer Row */}
            {filteredRecords.length > 0 && (
              <tfoot>
                <tr className="bg-slate-900 text-white font-black text-xs border-t-2 border-slate-950">
                  <td colSpan={5} className="px-4 py-3.5 uppercase tracking-wider text-right sm:text-right">
                    {documentLang === 'ar' ? 'الإجمالي الكلي للسجلات المحددة:' : 'GRAND TOTAL FOR SELECTED SCOPE:'}
                  </td>
                  <td className={`px-3.5 py-3.5 ${documentLang === 'ar' ? 'text-left' : 'text-right'} font-mono text-emerald-400`}>
                    د.إ {totalInvoiced.toLocaleString()}
                  </td>
                  <td className={`px-3.5 py-3.5 ${documentLang === 'ar' ? 'text-left' : 'text-right'} font-mono text-emerald-400`}>
                    د.إ {totalPaid.toLocaleString()}
                  </td>
                  <td className={`px-3.5 py-3.5 ${documentLang === 'ar' ? 'text-left' : 'text-right'} font-mono text-amber-300`}>
                    د.إ {totalOutstanding.toLocaleString()}
                  </td>
                  <td className="px-3.5 py-3.5 text-center font-mono text-[10px] text-slate-300">
                    {collectionRate}%
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        {/* Official Certification & Stamp Section */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 pt-6 border-t-2 border-slate-200">
          
          <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50/60 flex flex-col justify-between h-36">
            <div>
              <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block border-b border-slate-200 pb-1">
                {documentLang === 'ar' ? 'إعداد المحاسب المسؤول' : 'PREPARED BY (ACCOUNTING)'}
              </span>
              <p className="text-xs font-bold text-slate-800 mt-2">
                {documentLang === 'ar' ? 'أحمد الشامي • مدقق الحسابات' : 'Head of Billing & Receivables'}
              </p>
              <p className="text-[9px] text-slate-400 font-mono">Wingi Financial Operations</p>
            </div>
            <div>
              <div className="border-b border-slate-300 w-full mb-1"></div>
              <span className="text-[8px] font-bold text-slate-400 uppercase">{documentLang === 'ar' ? 'التوقيع والاعتماد' : 'Signature & Date'}</span>
            </div>
          </div>

          <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50/60 flex flex-col justify-between h-36">
            <div>
              <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block border-b border-slate-200 pb-1">
                {documentLang === 'ar' ? 'المراجعة والتدقيق المالي' : 'INTERNAL AUDIT & CONTROLS'}
              </span>
              <p className="text-xs font-bold text-slate-800 mt-2">
                {documentLang === 'ar' ? 'الإدارة المالية المركزية' : 'Senior Financial Auditor'}
              </p>
              <p className="text-[9px] text-slate-400 font-mono">Verified Against Bank & Cash Ledger</p>
            </div>
            <div>
              <div className="border-b border-slate-300 w-full mb-1"></div>
              <span className="text-[8px] font-bold text-slate-400 uppercase">{documentLang === 'ar' ? 'التوقيع والاعتماد' : 'Signature & Date'}</span>
            </div>
          </div>

          <div className="border-2 border-dashed border-indigo-200 bg-indigo-50/30 rounded-2xl p-4 flex flex-col justify-between items-center text-center h-36">
            <div>
              <span className="text-[9px] font-black uppercase tracking-widest text-indigo-700">
                {documentLang === 'ar' ? 'الختم الرسمي لشركة وينجي' : 'OFFICIAL TREASURY SEAL'}
              </span>
              <p className="text-[9px] text-slate-500 mt-1">
                {documentLang === 'ar' ? 'معتمد رسمياً وصالح للمراجعة القانونية والبيئية' : 'Authorized for audit and regulatory compliance'}
              </p>
            </div>
            <div className="w-16 h-16 rounded-full border-2 border-indigo-400 flex items-center justify-center text-[8px] font-black text-indigo-800 uppercase tracking-widest rotate-[-12deg]">
              WINGI SEAL
            </div>
          </div>

        </div>

        {/* Footer Note */}
        <div className="text-center pt-2 border-t border-slate-200 space-y-1">
          <p className="text-[9px] font-bold uppercase tracking-widest text-slate-400">
            {documentLang === 'ar' 
              ? 'وينجي لتنظيف مصائد الدهون وإزالة النفايات ذ.م.م - ش.ش.و • معتمد من بلدية العين' 
              : 'WINGI For Grease Traps Cleaning & Wastes Removal L.L.C -S.P.C • Al Ain Municipality Approved'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 text-[9px] font-mono font-bold text-slate-500">
            <span className="text-indigo-600">✉ info@wingico.com</span>
            <span>•</span>
            <span className="text-emerald-700">🌐 wingico.com</span>
            <span>•</span>
            <span>📞 +971 54 305 6752</span>
          </div>
        </div>

      </div>

      {/* Interactive Document Share Modal */}
      <DocumentShareModal
        isOpen={isShareModalOpen}
        onClose={() => setIsShareModalOpen(false)}
        title={documentLang === 'ar' ? reportTitleAr : reportTitleEn}
        documentType="statement"
        clientName={statusFilter === 'all' ? (isAr ? 'كافة عملاء وينجي' : 'All Wingi Clients') : `${statusFilter.toUpperCase()} Clients`}
        refCode={reportRefCode}
        shareUrl={typeof window !== 'undefined' ? window.location.href : 'https://wingico.com'}
        language={documentLang}
        elementId="printable-client-statement-sheet"
        onTriggerPdf={handleExportPdf}
      />
    </div>
  );
}
