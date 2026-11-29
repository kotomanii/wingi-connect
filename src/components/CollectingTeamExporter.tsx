import React, { useState, useMemo, useRef } from 'react';
import { db, doc, updateDoc } from '../firebase';
import { Client, BillingRecord, BillingStatus } from '../types';
import {
  Printer,
  Download,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Search,
  Filter,
  Users,
  FileText,
  Calendar,
  DollarSign,
  ChevronRight,
  Sparkles,
  Check,
  X,
  Truck,
  ArrowRight,
  Receipt,
  Share2,
  ShieldCheck,
  Building,
  Phone,
  MapPin,
  RefreshCw,
  SlidersHorizontal,
  Layers,
  ArrowLeft,
  Loader2,
  ChevronDown
} from 'lucide-react';
import WingiLogo from './WingiLogo';
import { formatInvoiceRef } from '../utils/invoiceUtils';
import { downloadElementAsPdf, shareOrDownloadPdf } from '../utils/pdfGenerator';
import { useLanguage } from '../utils/LanguageContext';
import { DocumentShareModal } from './DocumentShareModal';
import {
  DEFAULT_PAYMENT_PERIODS,
  matchesBillingPeriodBracket,
  getBillingPeriodForDay
} from '../utils/paymentScheduleUtils';
import { logInvoiceDispatched, logInvoicePayment } from '../utils/invoiceHistoryLogger';
import { formatDateTimeDDMMYYYY } from '../utils/dateFormat';

interface CollectingTeamExporterProps {
  clients: Client[];
  billingRecords: BillingRecord[];
  onClose?: () => void;
  isEmbeddedTab?: boolean;
  initialSelectedIds?: string[];
  onRefreshRecords?: () => void;
}

export default function CollectingTeamExporter({
  clients,
  billingRecords,
  onClose,
  isEmbeddedTab = false,
  initialSelectedIds = [],
  onRefreshRecords
}: CollectingTeamExporterProps) {
  const { language, isRtl } = useLanguage();
  const isAr = language === 'ar';

  // Sub-tabs: 'invoices_export' | 'manifest_sheet' | 'settlement_desk'
  const [activeTab, setActiveTab] = useState<'invoices_export' | 'manifest_sheet' | 'settlement_desk'>('invoices_export');

  // Filters
  const [statusFilter, setStatusFilter] = useState<'all_outstanding' | 'unpaid' | 'late'>('all_outstanding');
  const [periodFilter, setPeriodFilter] = useState<string>('all');
  const [collectorFilter, setCollectorFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>(initialSelectedIds);

  // Field Collector metadata settings for printable export
  const [collectorName, setCollectorName] = useState(() => localStorage.getItem('wingi_default_collector_name') || 'Field Representative');
  const [handoverDate, setHandoverDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [receiptVoucherPrefix, setReceiptVoucherPrefix] = useState('WNG-COL-');
  const [documentLang, setDocumentLang] = useState<'ar' | 'en'>(isAr ? 'ar' : 'en');
  const [receiptLayoutDensity, setReceiptLayoutDensity] = useState<'single_page' | 'compact_two_per_page'>('single_page');
  const [signatureMode, setSignatureMode] = useState<'with_signature' | 'blank_physical'>('with_signature');

  // Action / settlement modal states
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [showDispatchModal, setShowDispatchModal] = useState(false);
  const [dispatchCollectorInput, setDispatchCollectorInput] = useState(collectorName);
  const [isDispatching, setIsDispatching] = useState(false);
  
  // Filter by billing period interval in top bar
  const [periodBracketFilter, setPeriodBracketFilter] = useState<string>('all');
  
  // Filter by client type: all | contracted | unregistered
  const [clientTypeFilter, setClientTypeFilter] = useState<'all' | 'contracted' | 'unregistered'>('all');

  // Dispatch batch period selection states: 'all' | 'bracket' | 'checkboxes' | 'range'
  const [dispatchPeriodMode, setDispatchPeriodMode] = useState<'all' | 'bracket' | 'checkboxes' | 'range'>('all');
  const [dispatchPresetBracket, setDispatchPresetBracket] = useState<string>('1-4');
  const [dispatchSelectedBrackets, setDispatchSelectedBrackets] = useState<string[]>(['1-4', '5-10', '11-15', '16-20', '21-25', '26-31']);
  const [dispatchPeriodRangeStart, setDispatchPeriodRangeStart] = useState<number>(1);
  const [dispatchPeriodRangeEnd, setDispatchPeriodRangeEnd] = useState<number>(4);
  
  const [previewVoucherRecord, setPreviewVoucherRecord] = useState<BillingRecord | null>(null);
  const [shareModalConfig, setShareModalConfig] = useState<{
    isOpen: boolean;
    title: string;
    documentType: 'certificate' | 'invoice' | 'statement' | 'logbook' | 'contract' | 'manifest';
    clientName?: string;
    refCode?: string;
    shareUrl?: string;
  }>({
    isOpen: false,
    title: '',
    documentType: 'invoice'
  });
  const [isSharingSingleVoucher, setIsSharingSingleVoucher] = useState(false);

  // Settlement Desk State
  const [settlementSelectedIds, setSettlementSelectedIds] = useState<string[]>([]);
  const [settlementMethod, setSettlementMethod] = useState<'cash' | 'cheque' | 'card' | 'bank_transfer'>('cash');
  const [settlementDate, setSettlementDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [settlementNotes, setSettlementNotes] = useState('');
  const [isSettling, setIsSettling] = useState(false);
  const [alertNotice, setAlertNotice] = useState<{ text: string; type: 'success' | 'info' | 'error' } | null>(null);

  const printAreaRef = useRef<HTMLDivElement>(null);
  const manifestAreaRef = useRef<HTMLDivElement>(null);
  const singleVoucherAreaRef = useRef<HTMLDivElement>(null);

  const showAlert = (text: string, type: 'success' | 'info' | 'error' = 'success') => {
    setAlertNotice({ text, type });
    setTimeout(() => setAlertNotice(null), 4000);
  };

  const todayStr = useMemo(() => new Date().toISOString().split('T')[0], []);

  // Distinct Billing Periods
  const availablePeriods = useMemo(() => {
    const set = new Set<string>();
    billingRecords.forEach(r => {
      if (r.billingPeriod && r.billingPeriod.trim()) {
        set.add(r.billingPeriod.trim());
      }
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [billingRecords]);

  // Outstanding Records (Unpaid or Late in the system, sorted by due date)
  const outstandingRecords = useMemo(() => {
    return billingRecords
      .filter(r => {
        // Must not be fully paid on system
        const isPaid = r.status === 'paid' || ((r.amountPaid || 0) >= (r.amountDue || 0) && r.amountDue > 0);
        return !isPaid;
      })
      .sort((a, b) => {
        const dateStrA = (a.dueDate || '').trim();
        const dateStrB = (b.dueDate || '').trim();
        if (!dateStrA && dateStrB) return 1;
        if (dateStrA && !dateStrB) return -1;
        if (!dateStrA && !dateStrB) return (a.clientName || '').localeCompare(b.clientName || '');
        const timeA = new Date(dateStrA).getTime();
        const timeB = new Date(dateStrB).getTime();
        if (!isNaN(timeA) && !isNaN(timeB) && timeA !== timeB) {
          return timeA - timeB;
        }
        return dateStrA.localeCompare(dateStrB);
      });
  }, [billingRecords]);

  // Filtered Records based on UI controls
  const filteredRecords = useMemo(() => {
    return outstandingRecords.filter(r => {
      const matchedClient = clients.find(c => c.id === r.clientId);
      const term = searchTerm.toLowerCase().trim();

      // Search match (including unregistered client location, phone, and serviceName)
      const matchesSearch = !term ||
        r.clientName.toLowerCase().includes(term) ||
        (matchedClient?.nameAr && matchedClient.nameAr.toLowerCase().includes(term)) ||
        (matchedClient?.phone && matchedClient.phone.includes(term)) ||
        (r.clientPhone && r.clientPhone.includes(term)) ||
        (matchedClient?.location && matchedClient.location.toLowerCase().includes(term)) ||
        (r.clientLocation && r.clientLocation.toLowerCase().includes(term)) ||
        (r.serviceName && r.serviceName.toLowerCase().includes(term)) ||
        (r.billingPeriod && r.billingPeriod.toLowerCase().includes(term));

      // Client type match (all | contracted | unregistered)
      let matchesClientType = true;
      if (clientTypeFilter === 'contracted') matchesClientType = !r.isUnregisteredClient;
      if (clientTypeFilter === 'unregistered') matchesClientType = Boolean(r.isUnregisteredClient);

      // Status match
      const isLate = r.status === 'late' || (r.status === 'unpaid' && r.dueDate < todayStr);
      let matchesStatus = true;
      if (statusFilter === 'unpaid') matchesStatus = !isLate;
      if (statusFilter === 'late') matchesStatus = isLate;

      // Period match
      const matchesPeriod = periodFilter === 'all' || r.billingPeriod === periodFilter;

      // Billing interval bracket match (1st-4th, 5th-10th, 11th-15th, 16th-20th, 21st-25th, 26th-31st)
      const matchesBracket = periodBracketFilter === 'all' || matchesBillingPeriodBracket(periodBracketFilter, {
        dueDate: r.dueDate,
        paymentDuePeriod: matchedClient?.paymentDuePeriod,
        paymentDueDayStart: matchedClient?.paymentDueDayStart,
        paymentDueDayEnd: matchedClient?.paymentDueDayEnd,
        billingPeriod: r.billingPeriod
      });

      // Collector dispatch match
      let matchesCollector = true;
      if (collectorFilter === 'dispatched') matchesCollector = Boolean(r.dispatchedToCollector);
      else if (collectorFilter === 'not_dispatched') matchesCollector = !r.dispatchedToCollector;
      else if (collectorFilter !== 'all') matchesCollector = r.dispatchedToCollector === collectorFilter;

      return matchesSearch && matchesClientType && matchesStatus && matchesPeriod && matchesBracket && matchesCollector;
    });
  }, [outstandingRecords, clients, searchTerm, statusFilter, clientTypeFilter, periodFilter, periodBracketFilter, collectorFilter, todayStr]);

  // Selected Records for Printing / Handover
  const selectedRecordsList = useMemo(() => {
    if (selectedIds.length === 0) return filteredRecords;
    return filteredRecords.filter(r => r.id && selectedIds.includes(r.id));
  }, [filteredRecords, selectedIds]);

  // Distinct billing periods present in selectedRecordsList
  const distinctPeriodsInSelected = useMemo(() => {
    const set = new Set<string>();
    selectedRecordsList.forEach(r => {
      if (r.billingPeriod && r.billingPeriod.trim()) {
        set.add(r.billingPeriod.trim());
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [selectedRecordsList]);

  // Filtered records matching chosen dispatch period criteria
  const recordsToDispatch = useMemo(() => {
    if (dispatchPeriodMode === 'all') {
      return selectedRecordsList;
    }
    if (dispatchPeriodMode === 'bracket') {
      return selectedRecordsList.filter(r => {
        const matchedClient = clients.find(c => c.id === r.clientId);
        return matchesBillingPeriodBracket(dispatchPresetBracket, {
          dueDate: r.dueDate,
          paymentDuePeriod: matchedClient?.paymentDuePeriod,
          paymentDueDayStart: matchedClient?.paymentDueDayStart,
          paymentDueDayEnd: matchedClient?.paymentDueDayEnd,
          billingPeriod: r.billingPeriod
        });
      });
    }
    if (dispatchPeriodMode === 'checkboxes') {
      if (dispatchSelectedBrackets.length === 0) return selectedRecordsList;
      return selectedRecordsList.filter(r => {
        const matchedClient = clients.find(c => c.id === r.clientId);
        return dispatchSelectedBrackets.some(bracketId => {
          return matchesBillingPeriodBracket(bracketId, {
            dueDate: r.dueDate,
            paymentDuePeriod: matchedClient?.paymentDuePeriod,
            paymentDueDayStart: matchedClient?.paymentDueDayStart,
            paymentDueDayEnd: matchedClient?.paymentDueDayEnd,
            billingPeriod: r.billingPeriod
          });
        });
      });
    }
    if (dispatchPeriodMode === 'range') {
      const start = Math.min(dispatchPeriodRangeStart, dispatchPeriodRangeEnd);
      const end = Math.max(dispatchPeriodRangeStart, dispatchPeriodRangeEnd);
      return selectedRecordsList.filter(r => {
        if (r.dueDate && r.dueDate.includes('-')) {
          const day = parseInt(r.dueDate.split('-')[2], 10);
          if (!isNaN(day) && day >= start && day <= end) return true;
        }
        const matchedClient = clients.find(c => c.id === r.clientId);
        if (typeof matchedClient?.paymentDueDayStart === 'number') {
          if (matchedClient.paymentDueDayStart >= start && matchedClient.paymentDueDayStart <= end) return true;
        }
        return false;
      });
    }
    return selectedRecordsList;
  }, [selectedRecordsList, dispatchPeriodMode, dispatchPresetBracket, dispatchSelectedBrackets, dispatchPeriodRangeStart, dispatchPeriodRangeEnd, clients]);

  const dispatchAmountSum = useMemo(() => {
    return recordsToDispatch.reduce((acc, r) => acc + (r.amountDue - (r.amountPaid || 0)), 0);
  }, [recordsToDispatch]);

  // Metrics
  const totalOutstandingSum = useMemo(() => {
    return filteredRecords.reduce((acc, r) => acc + (r.amountDue - (r.amountPaid || 0)), 0);
  }, [filteredRecords]);

  const selectedOutstandingSum = useMemo(() => {
    return selectedRecordsList.reduce((acc, r) => acc + (r.amountDue - (r.amountPaid || 0)), 0);
  }, [selectedRecordsList]);

  // Select all or deselect all
  const handleToggleSelectAll = () => {
    if (selectedIds.length === filteredRecords.length && filteredRecords.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredRecords.map(r => r.id!).filter(Boolean));
    }
  };

  const handleToggleItem = (id: string) => {
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  // Tag Selected Bills as Dispatched to Collector (keeps status as UNPAID on system)
  const handleConfirmDispatch = async () => {
    if (!dispatchCollectorInput.trim() || recordsToDispatch.length === 0) return;
    setIsDispatching(true);
    try {
      localStorage.setItem('wingi_default_collector_name', dispatchCollectorInput.trim());
      setCollectorName(dispatchCollectorInput.trim());

      const nowIso = new Date().toISOString();
      for (const rec of recordsToDispatch) {
        if (rec.id) {
          const docRef = doc(db, 'billing_records', rec.id);
          await updateDoc(docRef, {
            dispatchedToCollector: dispatchCollectorInput.trim(),
            dispatchedAt: nowIso,
            notes: `${rec.notes || ''}\n[Collection Dispatched] Handed to ${dispatchCollectorInput.trim()} on ${handoverDate}`.trim()
          });

          // Log dispatch event to persistent audit trail
          const updatedRec: BillingRecord = {
            ...rec,
            dispatchedToCollector: dispatchCollectorInput.trim(),
            dispatchedAt: nowIso
          };
          logInvoiceDispatched(
            updatedRec,
            dispatchCollectorInput.trim(),
            'Operations Dispatcher'
          ).catch(err => console.warn('History dispatch logging warning:', err));
        }
      }

      setShowDispatchModal(false);
      showAlert(
        isAr
          ? `تم تعيين ${recordsToDispatch.length} فاتورة للمندوب "${dispatchCollectorInput.trim()}". تظل الفواتير غير مدفوعة في النظام حتى تسويتها.`
          : `Assigned ${recordsToDispatch.length} bills to collector "${dispatchCollectorInput.trim()}". System records remain UNPAID until settlement.`,
        'success'
      );
      if (onRefreshRecords) onRefreshRecords();
    } catch (err) {
      console.error('Error dispatching collection batch:', err);
      showAlert(isAr ? 'فشل تحديث بيانات التعيين للمندوب' : 'Failed to update collector assignment', 'error');
    } finally {
      setIsDispatching(false);
    }
  };

  // Settle & Mark as Paid on System (When collector brings back the money)
  const handleSettlePaymentsInSystem = async (recordsToSettle: BillingRecord[]) => {
    if (recordsToSettle.length === 0) return;
    setIsSettling(true);
    try {
      const nowIso = new Date().toISOString();
      const currentPeriodName = new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

      for (const rec of recordsToSettle) {
        if (rec.id) {
          const docRef = doc(db, 'billing_records', rec.id);
          const isPastMonth = rec.billingPeriod && rec.billingPeriod.trim() !== currentPeriodName;
          const receiptRef = `${receiptVoucherPrefix}${rec.id.substring(0, 6).toUpperCase()}`;

          await updateDoc(docRef, {
            status: 'paid' as BillingStatus,
            amountPaid: Number(rec.amountDue),
            paidDate: settlementDate,
            collectionMethod: settlementMethod,
            collectionReceiptRef: receiptRef,
            collectorNotes: settlementNotes.trim() || `Collected via ${settlementMethod.toUpperCase()} by ${rec.dispatchedToCollector || collectorName}`,
            collectionSettledAt: nowIso,
            isArchived: isPastMonth ? true : (rec.isArchived || false),
            archivedAt: isPastMonth ? nowIso : (rec.archivedAt || null),
            notes: `${rec.notes || ''}\n[Collection Settled] Marked PAID on ${settlementDate} via ${settlementMethod}. Receipt Ref: ${receiptRef}`.trim()
          });

          // Log payment settlement to persistent audit trail
          const settledRec: BillingRecord = {
            ...rec,
            status: 'paid',
            amountPaid: Number(rec.amountDue),
            paidDate: settlementDate,
            collectionMethod: settlementMethod,
            collectionReceiptRef: receiptRef,
            collectionSettledAt: nowIso
          };
          logInvoicePayment(
            settledRec,
            Number(rec.amountDue),
            settlementMethod,
            `Collector: ${rec.dispatchedToCollector || collectorName}`,
            `Field collection settled. Voucher Ref: ${receiptRef}`
          ).catch(err => console.warn('History payment logging warning:', err));
        }
      }

      setSettlementSelectedIds([]);
      setSettlementNotes('');
      showAlert(
        isAr
          ? `تم بنجاح تسوية وتحويل ${recordsToSettle.length} فاتورة إلى "مدفوعة بالكامل" في النظام والمطابقة المحاسبية!`
          : `Successfully settled and marked ${recordsToSettle.length} invoice(s) as FULLY PAID in the system ledger!`,
        'success'
      );
      if (onRefreshRecords) onRefreshRecords();
    } catch (err) {
      console.error('Error settling collection:', err);
      showAlert(isAr ? 'فشل تسجيل تسوية التحصيل في النظام' : 'Failed to settle collections in system', 'error');
    } finally {
      setIsSettling(false);
    }
  };

  // View Document in Standalone High-Resolution Window (iOS / Android / Desktop compatible)
  const handleOpenDocumentView = (targetId: string, title: string) => {
    const elem = document.getElementById(targetId);
    if (!elem) return;

    const docWin = window.open('', '_blank');
    if (docWin) {
      docWin.document.open();
      docWin.document.write(`
        <!DOCTYPE html>
        <html lang="${documentLang}" dir="${documentLang === 'ar' ? 'rtl' : 'ltr'}">
          <head>
            <meta charset="utf-8">
            <title>${title}</title>
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <script src="https://cdn.tailwindcss.com"></script>
            <style>
              @page {
                size: A4 portrait;
                margin: 10mm;
              }
              @media print {
                .no-print { display: none !important; }
                body { 
                  background: white !important; 
                  -webkit-print-color-adjust: exact !important; 
                  print-color-adjust: exact !important; 
                  margin: 0 !important; 
                  padding: 0 !important; 
                }
                .page-break-after { page-break-after: always; break-after: page; }
                .page-break-inside-avoid { page-break-inside: avoid; break-inside: avoid; }
              }
              body { 
                background-color: #f1f5f9; 
                color: #0f172a; 
                padding: 20px; 
                font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; 
              }
              table { 
                border-collapse: collapse; 
                width: 100%; 
              }
            </style>
          </head>
          <body class="bg-slate-100 min-h-screen p-4 md:p-8">
            <div class="max-w-4xl mx-auto bg-white p-6 md:p-10 rounded-2xl shadow-xl border border-slate-200 mb-6 print:max-w-none print:p-0 print:border-none print:shadow-none">
              <div class="flex flex-wrap items-center justify-between gap-3 mb-6 pb-4 border-b border-slate-200 no-print">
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

                <div class="hidden sm:flex items-center gap-2">
                  <span class="text-xl">📄</span>
                  <div>
                    <h1 class="text-sm font-extrabold text-slate-900">${title}</h1>
                    <p class="text-[11px] text-slate-500">Official Wingi Certified Field Handover Document</p>
                  </div>
                </div>

                <div class="flex items-center gap-2">
                  <!-- Share Dropdown Button -->
                  <div class="relative inline-block text-left no-print">
                    <button type="button" onclick="document.getElementById('share-dropdown').classList.toggle('hidden')" class="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer flex items-center gap-1.5 transition active:scale-95">
                      <span>📤</span>
                      <span>${documentLang === 'ar' ? 'مشاركة' : 'Share'}</span>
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

                  <button onclick="window.print()" class="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer flex items-center gap-1.5 transition active:scale-95">
                    <span>🖨️</span>
                    <span>${documentLang === 'ar' ? 'طباعة / حفظ PDF' : 'Print / Save as PDF'}</span>
                  </button>
                </div>
              </div>
              ${elem.innerHTML}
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
      docWin.focus();
    } else {
      // Fallback
      window.print();
    }
  };

  // Print Action with self-contained pristine styles
  const handleTriggerPrint = (targetId: string, title: string) => {
    const elem = document.getElementById(targetId);
    if (!elem) return;

    const printWindow = window.open('', '_blank', 'width=1050,height=900');
    if (!printWindow) {
      window.print();
      return;
    }

    const htmlContent = `
      <!DOCTYPE html>
      <html lang="${documentLang}" dir="${documentLang === 'ar' ? 'rtl' : 'ltr'}">
        <head>
          <meta charset="utf-8">
          <title>${title}</title>
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <script src="https://cdn.tailwindcss.com"></script>
          <style>
            @page {
              size: A4 portrait;
              margin: 10mm;
            }
            @media print {
              .no-print { display: none !important; }
              body { 
                background: white !important; 
                -webkit-print-color-adjust: exact !important; 
                print-color-adjust: exact !important; 
                margin: 0 !important; 
                padding: 0 !important; 
              }
              .page-break-after { page-break-after: always; break-after: page; }
              .page-break-inside-avoid { page-break-inside: avoid; break-inside: avoid; }
            }
            body { 
              font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; 
              background-color: #f8fafc; 
              color: #0f172a; 
              padding: 20px; 
              margin: 0; 
            }
            .print-toolbar { 
              display: flex; 
              justify-content: space-between; 
              align-items: center; 
              background: #0f172a; 
              color: white; 
              padding: 12px 20px; 
              border-radius: 12px; 
              margin-bottom: 20px; 
            }
            .print-btn { 
              background: #059669; 
              color: white; 
              border: none; 
              padding: 8px 18px; 
              border-radius: 8px; 
              font-weight: 700; 
              font-size: 13px; 
              cursor: pointer; 
            }
            .print-btn:hover {
              background: #047857;
            }
            table {
              border-collapse: collapse;
              width: 100%;
            }
          </style>
        </head>
        <body>
          <div class="print-toolbar no-print">
            <div style="display: flex; align-items: center; gap: 8px;">
              <button onclick="if(window.history.length > 1){window.history.back();}else{window.close();}" style="background:#334155; color:white; border:none; padding:7px 14px; border-radius:8px; font-weight:700; font-size:12px; cursor:pointer;">
                ← ${documentLang === 'ar' ? 'رجوع' : 'Back'}
              </button>
              <button onclick="window.close()" style="background:#e11d48; color:white; border:none; padding:7px 14px; border-radius:8px; font-weight:700; font-size:12px; cursor:pointer;">
                ✕ ${documentLang === 'ar' ? 'إغلاق المستند' : 'Close Document'}
              </button>
            </div>
            <div style="display: flex; align-items: center; gap: 8px;">
              <span style="font-size: 16px;">🖨️</span>
              <span style="font-weight: 800; font-size: 14px;">${title}</span>
            </div>
            <div style="display: flex; align-items: center; gap: 8px;">
              <button onclick="if(navigator.share){navigator.share({title:document.title, url:window.location.href});}else{window.open('https://api.whatsapp.com/send?text=' + encodeURIComponent(document.title + ' - ' + window.location.href), '_blank');}" style="background:#059669; color:white; border:none; padding:8px 14px; border-radius:8px; font-weight:700; font-size:12px; cursor:pointer;">
                📤 ${documentLang === 'ar' ? 'مشاركة' : 'Share'}
              </button>
              <button class="print-btn" onclick="window.print()">${documentLang === 'ar' ? 'طباعة / حفظ PDF' : 'Print / Save PDF'}</button>
            </div>
          </div>
          <div class="printable-wrapper bg-white p-6 sm:p-8 rounded-2xl border border-slate-200 shadow-sm print:p-0 print:border-none print:shadow-none">
            ${elem.innerHTML}
          </div>
          <!-- Floating Sticky Close Button -->
          <div class="no-print" style="position:fixed; bottom:24px; right:24px; z-index:9999;">
            <button onclick="window.close()" style="background:rgba(15,23,42,0.92); color:white; border:1px solid #475569; padding:12px 20px; border-radius:16px; font-weight:900; font-size:12px; cursor:pointer; box-shadow:0 10px 25px -5px rgba(0,0,0,0.5);">
              ✕ ${documentLang === 'ar' ? 'إغلاق المستند' : 'Close Document'}
            </button>
          </div>
          <script>
            window.addEventListener('keydown', function(e) {
              if (e.key === 'Escape') {
                window.close();
              }
            });
            window.onload = function() {
              setTimeout(function() {
                window.print();
              }, 400);
            };
          </script>
        </body>
      </html>
    `;

    printWindow.document.open();
    printWindow.document.write(htmlContent);
    printWindow.document.close();
    printWindow.focus();
  };

  const handleDownloadHtml = (targetId: string, filename: string) => {
    const elem = document.getElementById(targetId);
    if (!elem) return;
    const htmlContent = `<!DOCTYPE html><html lang="${documentLang}" dir="${documentLang === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>${filename}</title><style>body { font-family: sans-serif; padding: 30px; background: white; }</style></head><body>${elem.innerHTML}</body></html>`;
    const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${filename}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  /**
   * Implements the Web Share API in the document view.
   * When clicked: checks if 'navigator.share' is supported.
   * If so, shares the generated blob as a file; if not supported, falls back to a standard download link.
   */
  const handleShareSingleVoucher = async (record: BillingRecord) => {
    if (isSharingSingleVoucher) return;
    setIsSharingSingleVoucher(true);
    showAlert(isAr ? 'جارِ تجهيز إيصال التحصيل للمشاركة...' : 'Preparing collection receipt PDF for sharing...', 'info');

    try {
      const el = document.getElementById('single-voucher-view-target');
      const receiptRef = formatInvoiceRef(record);
      const filename = `Wingi_Receipt_${receiptRef}_${(record.clientName || 'Client').replace(/[^\w\s\u0600-\u06FF-]/gi, '').trim().replace(/\s+/g, '_')}.pdf`;
      const docTitle = isAr
        ? `إيصال استلام وتحصيل نقدي وشيكات معتمد #${receiptRef} - ${record.clientName}`
        : `Official Field Collection Receipt #${receiptRef} - ${record.clientName}`;

      if (!el) {
        setShareModalConfig({
          isOpen: true,
          title: docTitle,
          documentType: 'invoice',
          clientName: record.clientName,
          refCode: receiptRef,
          shareUrl: typeof window !== 'undefined' ? window.location.href : 'https://wingico.com'
        });
        return;
      }

      const res = await shareOrDownloadPdf(el, filename, {
        title: docTitle,
        text: docTitle
      });

      if (res.shared) {
        showAlert(isAr ? 'تمت مشاركة إيصال التحصيل كملف PDF بنجاح!' : 'Collection receipt shared successfully as PDF file!', 'success');
      } else if (res.downloaded) {
        showAlert(isAr ? 'تم تنزيل إيصال التحصيل كملف PDF على جهازك' : 'Collection receipt downloaded as PDF file', 'info');
      }
    } catch (err) {
      console.error('Share voucher error:', err);
    } finally {
      setIsSharingSingleVoucher(false);
    }
  };

  return (
    <div className={isEmbeddedTab ? "w-full animate-fade-in print:p-0 print:bg-white" : "fixed inset-0 z-[65] flex items-center justify-center bg-slate-950/80 backdrop-blur-md p-2 sm:p-4 overflow-y-auto animate-fade-in print:p-0 print:bg-white"}>
      {/* Print Style Injector */}
      <style>{`
        @media print {
          .no-print {
            display: none !important;
          }
          body {
            background: white !important;
            color: #0f172a !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .page-break-after {
            page-break-after: always;
            break-after: page;
          }
          .page-break-inside-avoid {
            page-break-inside: avoid;
            break-inside: avoid;
          }
        }
      `}</style>

      <div className={isEmbeddedTab ? "flex flex-col w-full bg-white rounded-3xl shadow-sm border border-slate-200 overflow-hidden print:shadow-none print:border-none min-h-[800px]" : "flex flex-col h-[94vh] w-full max-w-6xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden print:shadow-none print:border-none print:h-auto"}>
        
        {/* Top Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between no-print shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-emerald-500/20 text-emerald-400 rounded-xl border border-emerald-500/30">
              <Truck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-black uppercase tracking-wider">
                  {isAr ? 'مركز تصدير وطباعة فواتير التحصيل الميداني' : 'Collector Field Invoices & Handover Suite'}
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[9px] bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30">
                  {isAr ? 'إيصالات مدفوعة للمندوب' : 'Pre-Marked Paid Receipts'}
                </span>
              </div>
              <p className="text-[11px] text-slate-300 mt-0.5">
                {isAr
                  ? 'طباعة وتصدير فواتير المستحقات والمتأخرات كإيصالات مسددة رسمياً للتسليم اليدوي للعميل عند استلام الكاش/الشيك، مع بقائها معلقة في النظام حتى تأكيد التحصيل.'
                  : 'Export & print official PAID receipts for field collection handover while retaining UNPAID/LATE status on the system until settlement.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="p-2 text-slate-400 hover:text-white hover:bg-white/10 rounded-xl transition cursor-pointer"
                title={isAr ? 'إغلاق' : 'Close'}
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>

        {/* System Invariant Alert Banner */}
        <div className="bg-amber-500/10 border-b border-amber-500/20 px-6 py-2.5 flex items-center justify-between gap-3 text-amber-900 text-xs no-print shrink-0">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0" />
            <span className="font-bold">
              {isAr
                ? '🔒 حماية قيود النظام: الفواتير المطبوعة والمصدرة ستظهر كـ "تم السداد / PAID" على الورق لتسليمها للعميل، ولكنها ستبقى "غير مدفوعة / متأخرة" على النظام حتى تقوم بتسويتها في تبويب التسوية.'
                : '🔒 Accounting Safety: Exported printed vouchers will display PAID status for field client handover, but remain UNPAID/LATE on the database until confirmed in the Settlement Desk.'}
            </span>
          </div>
          <div className="text-[11px] font-mono font-bold text-amber-700 bg-amber-100/70 px-2.5 py-0.5 rounded-lg shrink-0">
            {outstandingRecords.length} {isAr ? 'فاتورة مستحقة' : 'Outstanding Bills'}
          </div>
        </div>

        {/* Action Tabs & Sub-Navigation */}
        <div className="bg-slate-100/90 border-b border-slate-200 px-6 py-2.5 flex flex-col md:flex-row md:items-center justify-between gap-3 no-print shrink-0">
          <div className="flex bg-slate-200/80 p-1 rounded-xl w-fit">
            <button
              type="button"
              onClick={() => setActiveTab('invoices_export')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-black uppercase tracking-wider transition flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'invoices_export'
                  ? 'bg-white text-indigo-600 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{isAr ? '1. فواتير وإيصالات المندوب (PAID)' : '1. Field Receipts (PAID)'}</span>
              <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-indigo-50 text-indigo-700 font-mono">
                {selectedRecordsList.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('manifest_sheet')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-black uppercase tracking-wider transition flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'manifest_sheet'
                  ? 'bg-white text-indigo-600 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Receipt className="w-3.5 h-3.5" />
              <span>{isAr ? '2. كشف خط سير التحصيل الميداني' : '2. Collector Run Sheet'}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('settlement_desk')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-black uppercase tracking-wider transition flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'settlement_desk'
                  ? 'bg-white text-emerald-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              <span>{isAr ? '3. تسوية واعتماد التحصيل في النظام' : '3. Settle in System'}</span>
            </button>
          </div>

          <div className="flex items-center gap-3">
            {/* Language Toggle for printable documents */}
            <div className="flex items-center gap-1.5 bg-white p-1 rounded-xl border border-slate-200">
              <span className="text-[10px] font-bold text-slate-400 uppercase px-1.5">Print Lang:</span>
              <button
                type="button"
                onClick={() => setDocumentLang('en')}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider cursor-pointer ${
                  documentLang === 'en' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setDocumentLang('ar')}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider cursor-pointer ${
                  documentLang === 'ar' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                عربي
              </button>
            </div>
          </div>
        </div>

        {/* Global Alert Notification */}
        {alertNotice && (
          <div className={`px-6 py-2 text-xs font-bold flex items-center justify-between no-print animate-fade-in ${
            alertNotice.type === 'success' ? 'bg-emerald-50 text-emerald-800 border-b border-emerald-200' :
            alertNotice.type === 'error' ? 'bg-rose-50 text-rose-800 border-b border-rose-200' :
            'bg-indigo-50 text-indigo-800 border-b border-indigo-200'
          }`}>
            <span>{alertNotice.text}</span>
            <button onClick={() => setAlertNotice(null)} className="text-slate-400 hover:text-slate-700">✕</button>
          </div>
        )}

        {/* Main Body Content Area */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-50 space-y-6">

          {/* TAB 1: FIELD INVOICES & PRINTABLE PAID VOUCHERS */}
          {activeTab === 'invoices_export' && (
            <div className="space-y-6 animate-fade-in">
              {/* Filter & Collector Configuration Bar */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
                  {/* Search and Filters */}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1">
                    <div className="relative flex-1 max-w-sm">
                      <span className={`absolute inset-y-0 ${isRtl ? 'right-0 pr-3' : 'left-0 pl-3'} flex items-center text-slate-400`}>
                        <Search className="w-4 h-4" />
                      </span>
                      <input
                        type="text"
                        placeholder={isAr ? 'البحث بالعميل، الهاتف، الفرع...' : 'Search by client, phone, branch...'}
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className={`w-full ${isRtl ? 'pr-9 pl-4' : 'pl-9 pr-4'} py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15`}
                      />
                    </div>

                    {/* Status Filter */}
                    <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200 text-[10px] font-bold uppercase tracking-wider">
                      <button
                        type="button"
                        onClick={() => setStatusFilter('all_outstanding')}
                        className={`px-3 py-1.5 rounded-lg cursor-pointer ${
                          statusFilter === 'all_outstanding' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                        }`}
                      >
                        {isAr ? 'المستحقات والمتأخرات' : 'All Outstanding'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setStatusFilter('unpaid')}
                        className={`px-3 py-1.5 rounded-lg cursor-pointer ${
                          statusFilter === 'unpaid' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-500'
                        }`}
                      >
                        {isAr ? 'غير مدفوعة' : 'Unpaid'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setStatusFilter('late')}
                        className={`px-3 py-1.5 rounded-lg cursor-pointer ${
                          statusFilter === 'late' ? 'bg-rose-600 text-white shadow-xs' : 'text-slate-500'
                        }`}
                      >
                        {isAr ? 'متأخرة' : 'Overdue'}
                      </button>
                    </div>

                    {/* Client Type Toggle: All / Contracted / Ad-hoc Unregistered */}
                    <div className="flex bg-slate-100 p-0.5 rounded-xl text-xs font-bold border border-slate-200">
                      <button
                        type="button"
                        onClick={() => setClientTypeFilter('all')}
                        className={`px-2.5 py-1.5 rounded-lg cursor-pointer transition ${
                          clientTypeFilter === 'all' ? 'bg-white text-slate-800 shadow-xs' : 'text-slate-500 hover:text-slate-700'
                        }`}
                        title={isAr ? 'عرض جميع الفواتير' : 'Show all bills'}
                      >
                        {isAr ? 'الكل' : 'All'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setClientTypeFilter('contracted')}
                        className={`px-2.5 py-1.5 rounded-lg cursor-pointer transition ${
                          clientTypeFilter === 'contracted' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-500 hover:text-slate-700'
                        }`}
                        title={isAr ? 'فواتير عملاء العقود المسجلين' : 'Contracted Clients'}
                      >
                        {isAr ? 'عقود' : 'Contracts'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setClientTypeFilter('unregistered')}
                        className={`px-2.5 py-1.5 rounded-lg cursor-pointer transition ${
                          clientTypeFilter === 'unregistered' ? 'bg-violet-600 text-white shadow-xs' : 'text-slate-500 hover:text-violet-700'
                        }`}
                        title={isAr ? 'فواتير عملاء غير مسجلين / حسب الطلب' : 'Ad-hoc / Unregistered Clients'}
                      >
                        {isAr ? 'غير مسجلين ✨' : 'Ad-hoc ✨'}
                      </button>
                    </div>

                    {/* Period dropdown */}
                    {availablePeriods.length > 0 && (
                      <select
                        value={periodFilter}
                        onChange={(e) => setPeriodFilter(e.target.value)}
                        className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700 font-semibold focus:outline-none"
                      >
                        <option value="all">{isAr ? 'جميع الشهور' : 'All Billing Months'}</option>
                        {availablePeriods.map(p => (
                          <option key={p} value={p}>{p}</option>
                        ))}
                      </select>
                    )}

                    {/* Billing Interval (Day Bracket) dropdown: 1-4, 5-10, 11-15, 16-20, 21-25, 26-31 */}
                    <select
                      value={periodBracketFilter}
                      onChange={(e) => setPeriodBracketFilter(e.target.value)}
                      className="px-3 py-2 bg-indigo-50/70 border border-indigo-200 text-indigo-900 font-bold rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
                      title={isAr ? 'تصفية حسب فترة الفاتورة (أيام الشهر)' : 'Filter by billing period interval'}
                    >
                      <option value="all">{isAr ? '📅 جميع الفترات (١ - ٣١)' : '📅 All Intervals (1 - 31)'}</option>
                      {DEFAULT_PAYMENT_PERIODS.map(bracket => (
                        <option key={bracket.id} value={bracket.id}>
                          {isAr ? bracket.nameAr : bracket.nameEn}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Collector Info Controls */}
                  <div className="flex flex-wrap items-center gap-2.5 pt-2 lg:pt-0 border-t lg:border-t-0 border-slate-100">
                    <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl">
                      <Users className="w-3.5 h-3.5 text-indigo-600" />
                      <span className="text-[10px] font-bold text-slate-400 uppercase">Collector:</span>
                      <input
                        type="text"
                        value={collectorName}
                        onChange={(e) => setCollectorName(e.target.value)}
                        placeholder="e.g. Captain Tariq"
                        className="bg-transparent text-xs font-bold text-slate-800 focus:outline-none w-28 sm:w-36"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowDispatchModal(true)}
                      className="px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-black text-[10px] uppercase tracking-wider rounded-xl transition flex items-center gap-1.5 border border-indigo-200 cursor-pointer"
                      title={isAr ? 'تعيين الفواتير المحددة للمندوب في النظام' : 'Tag selected bills as dispatched to collector'}
                    >
                      <Truck className="w-3.5 h-3.5" />
                      <span>{isAr ? 'تعيين للمندوب' : 'Dispatch Batch'}</span>
                    </button>

                    {/* Signature Mode Toggle */}
                    <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200 text-[10px] font-bold uppercase tracking-wider">
                      <button
                        type="button"
                        onClick={() => setSignatureMode('with_signature')}
                        className={`px-3 py-1.5 rounded-lg cursor-pointer transition ${
                          signatureMode === 'with_signature' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                        }`}
                        title={isAr ? 'تضمين توقيع واسم المندوب الإلكتروني في الإيصال' : 'Print with representative digital signature name'}
                      >
                        {isAr ? '✍️ توقيع إلكتروني' : '✍️ With Signature'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSignatureMode('blank_physical')}
                        className={`px-3 py-1.5 rounded-lg cursor-pointer transition ${
                          signatureMode === 'blank_physical' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                        }`}
                        title={isAr ? 'ترك مكان التوقيع فارغاً للتوقيع اليدوي الفعلي' : 'Leave signature area empty for physical hand signature'}
                      >
                        {isAr ? '📝 توقيع يدوي فارغ' : '📝 Blank Physical'}
                      </button>
                    </div>

                    {/* View Document Standalone Button */}
                    <button
                      type="button"
                      onClick={() => handleOpenDocumentView('collector-print-receipts-area', documentLang === 'ar' ? 'إيصالات التحصيل الميداني الرسمية (PAID)' : 'Wingi Official Collection Receipts (PAID)')}
                      className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs uppercase tracking-wider rounded-xl transition flex items-center gap-1.5 shadow-sm cursor-pointer"
                      title={isAr ? 'عرض المستند الرسمي للإيصالات في نافذة منفصلة' : 'View full certified receipts document in browser'}
                    >
                      <FileText className="w-4 h-4" />
                      <span>{isAr ? 'عرض المستند' : 'View Document'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleTriggerPrint('collector-print-receipts-area', 'Wingi Official Collection Receipts')}
                      className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs uppercase tracking-wider rounded-xl transition flex items-center gap-1.5 shadow-sm cursor-pointer"
                    >
                      <Printer className="w-4 h-4" />
                      <span>{isAr ? `طباعة كـ PAID (${selectedRecordsList.length})` : `Print as PAID (${selectedRecordsList.length})`}</span>
                    </button>
                  </div>
                </div>

                {/* Selection Status & Metric Header */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs">
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={selectedIds.length === filteredRecords.length && filteredRecords.length > 0}
                        onChange={handleToggleSelectAll}
                        className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span className="font-bold text-slate-700">
                        {isAr ? 'تحديد كل الفواتير المعروضة' : 'Select All Filtered Invoices'}
                      </span>
                    </label>
                    <span className="text-slate-400">•</span>
                    <span className="text-slate-600 font-medium">
                      {isAr ? 'تم تحديد' : 'Selected'}: <strong className="font-bold text-indigo-600">{selectedRecordsList.length}</strong> {isAr ? 'من' : 'of'} {filteredRecords.length}
                    </span>
                  </div>

                  <div className="flex items-center gap-4 text-xs font-mono">
                    <div>
                      <span className="text-slate-400 mr-1 text-[10px] uppercase font-sans font-bold">{isAr ? 'إجمالي المستحق المختار:' : 'Selected Sum:'}</span>
                      <span className="font-bold text-emerald-700">د.إ {selectedOutstandingSum.toLocaleString()}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Invoices List / Selection Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredRecords.length === 0 ? (
                  <div className="col-span-full bg-white p-12 rounded-2xl border border-slate-200 text-center space-y-2">
                    <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
                    <h3 className="text-sm font-bold text-slate-800">
                      {isAr ? 'لا توجد فواتير مستحقة أو متأخرة مطابقة' : 'No outstanding unpaid bills match criteria'}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {isAr ? 'جميع الفواتير تم تحصيلها أو لا توجد فواتير في هذه الفترة.' : 'All client subscriptions are fully settled or no records matched the filters.'}
                    </p>
                  </div>
                ) : (
                  filteredRecords.map((record) => {
                    const matchedClient = clients.find(c => c.id === record.clientId);
                    const isSelected = selectedIds.includes(record.id || '');
                    const isLate = record.status === 'late' || (record.status === 'unpaid' && record.dueDate < todayStr);

                    return (
                      <div
                        key={record.id}
                        onClick={() => record.id && handleToggleItem(record.id)}
                        className={`bg-white p-4 rounded-2xl border transition-all cursor-pointer relative space-y-3 ${
                          isSelected
                            ? 'border-indigo-500 ring-2 ring-indigo-500/20 shadow-md'
                            : 'border-slate-200 hover:border-slate-300 shadow-xs'
                        }`}
                      >
                        {/* Top card row */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => {}} // Handled by card click
                              className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                            />
                            <div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <h4 className="text-xs font-black text-slate-900 uppercase tracking-wide">
                                  {isAr && matchedClient?.nameAr ? matchedClient.nameAr : record.clientName}
                                </h4>
                                {record.isUnregisteredClient && (
                                  <span className="px-1.5 py-0.5 rounded text-[8px] font-black uppercase tracking-wider bg-violet-100 text-violet-800 border border-violet-200">
                                    {isAr ? 'عميل جديد (غير مسجل)' : 'New / Unregistered'}
                                  </span>
                                )}
                              </div>
                              <p className="text-[10px] text-slate-400 font-mono">
                                REF: #WNG-INV-{record.id ? record.id.substring(0, 8).toUpperCase() : 'TEMP'}
                              </p>
                            </div>
                          </div>

                          <div className="text-right">
                            <span className={`px-2 py-0.5 rounded-md text-[8.5px] font-black uppercase tracking-wider border whitespace-nowrap ${
                              isLate ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-amber-50 text-amber-700 border-amber-200'
                            }`}>
                              {isLate ? (isAr ? 'متأخرة' : 'Overdue') : (isAr ? 'مستحقة' : 'Unpaid')}
                            </span>
                          </div>
                        </div>

                        {/* Location / Phone / Service Details */}
                        <div className="text-[11px] text-slate-600 space-y-1 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                          {record.serviceName && (
                            <p className="flex items-center gap-1.5 text-violet-900 font-bold text-[10.5px]">
                              <span>🔧</span>
                              <span className="truncate">{record.serviceName}</span>
                            </p>
                          )}
                          {(record.clientLocation || matchedClient?.location) && (
                            <p className="flex items-center gap-1 text-slate-600 truncate">
                              <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                              <span>{record.clientLocation || matchedClient?.location}</span>
                            </p>
                          )}
                          {(record.clientPhone || matchedClient?.phone) && (
                            <p className="flex items-center gap-1 text-slate-600 font-mono text-[10px]">
                              <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                              <span>{record.clientPhone || matchedClient?.phone}</span>
                            </p>
                          )}
                          <p className="flex items-center justify-between text-[10px] pt-1 text-slate-500 border-t border-slate-200">
                            <span>Period: <strong>{record.billingPeriod}</strong></span>
                            <span>Due: <strong>{record.dueDate}</strong></span>
                          </p>
                        </div>

                        {/* Amount and Handover Status */}
                        <div className="flex items-center justify-between pt-1 text-xs">
                          <div>
                            <span className="text-[9px] font-bold text-slate-400 uppercase block">Amount to Collect:</span>
                            <span className="text-sm font-black font-mono text-slate-900">
                              د.إ {record.amountDue.toLocaleString()}
                            </span>
                          </div>

                          {/* Print Ribbon Preview */}
                          <div className="text-right">
                            <span className="text-[9px] font-bold text-emerald-600 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full inline-flex items-center gap-1 font-mono">
                              <Check className="w-3 h-3 stroke-[3px]" />
                              Prints as PAID
                            </span>
                          </div>
                        </div>

                        {record.dispatchedToCollector && (
                          <div className="text-[9.5px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-1 rounded-lg flex items-center justify-between">
                            <span>🚚 Dispatched to: {record.dispatchedToCollector}</span>
                            <span className="text-[8.5px] text-indigo-500 font-normal">System: Unpaid</span>
                          </div>
                        )}

                        {/* View Single Document Action Button */}
                        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPreviewVoucherRecord(record);
                            }}
                            className="w-full py-1.5 bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 rounded-lg text-[10.5px] font-bold transition flex items-center justify-center gap-1.5 border border-slate-200 cursor-pointer"
                            title={isAr ? 'عرض ومعاينة إيصال التحصيل الرسمي لهذا العميل' : 'View official field collection receipt for this client'}
                          >
                            <FileText className="w-3.5 h-3.5 text-indigo-600" />
                            <span>{isAr ? 'عرض المستند / الإيصال' : 'View Document / Receipt'}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Printable Hidden Container for Batch Receipts */}
              <div id="collector-print-receipts-area" ref={printAreaRef} className="hidden print:block space-y-8">
                {selectedRecordsList.map((record, index) => {
                  const matchedClient = clients.find(c => c.id === record.clientId);
                  const shouldShowTrn = record.showCompanyTrn !== false && record.isTaxIncluded !== false;
                  const isVatClient = shouldShowTrn && (record.paysVat !== undefined
                    ? record.paysVat
                    : Boolean(matchedClient?.vatNumber && matchedClient.vatNumber.trim() && matchedClient?.paysVat !== false));
                  
                  const totalAmount = record.amountDue;
                  const netAmount = isVatClient ? Math.round((totalAmount / 1.05) * 100) / 100 : totalAmount;
                  const vatAmount = isVatClient ? Math.round((totalAmount - netAmount) * 100) / 100 : 0;
                  const receiptRef = formatInvoiceRef(record);
                  const companyTrn = localStorage.getItem('wingi_setting_company_trn') || '100483928100003';

                  return (
                    <div
                      key={record.id || index}
                      className="bg-white p-8 border border-slate-300 rounded-xl space-y-6 page-break-inside-avoid page-break-after"
                      dir={documentLang === 'ar' ? 'rtl' : 'ltr'}
                      style={{ minHeight: '920px' }}
                    >
                      {/* Document Header */}
                      <div className="border-b-2 border-slate-900 pb-5 flex justify-between items-start">
                        <div className="flex items-center gap-4">
                          <WingiLogo size="sm" showTagline={false} />
                          <div className="space-y-0.5">
                            <h1 className="text-sm font-black text-slate-900 uppercase tracking-tight">
                              {documentLang === 'ar'
                                ? 'وينجي لتنظيف مصائد الدهون وإزالة النفايات ذ.م.م - ش.ش.و'
                                : 'WINGI For Grease Traps Cleaning & Wastes Removal L.L.C -S.P.C'}
                            </h1>
                            <p className="text-[9px] font-bold uppercase tracking-widest text-indigo-600">
                              {documentLang === 'ar'
                                ? (shouldShowTrn ? 'إيصال استلام وتحصيل نقدي وشيكات ميداني معتمد وفاتورة ضريبية' : 'إيصال استلام وتحصيل نقدي وشيكات ميداني معتمد')
                                : (shouldShowTrn ? 'Official Field Collection Paid Receipt & Tax Invoice' : 'Official Field Collection Paid Receipt')}
                            </p>
                            {shouldShowTrn && (
                              <p className="text-[8.5px] font-mono text-slate-500">
                                {documentLang === 'ar' ? `الرقم الضريبي للهيئة: ${companyTrn}` : `Company TRN: ${companyTrn}`}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="text-right">
                          <div className="inline-flex items-center gap-1.5 px-3.5 py-1 bg-emerald-100 text-emerald-900 border-2 border-emerald-500 rounded-full font-black text-xs uppercase tracking-widest">
                            <Check className="w-4 h-4 stroke-[3px] text-emerald-700" />
                            <span>{documentLang === 'ar' ? 'تم السداد والتحصيل' : 'PAID IN FULL'}</span>
                          </div>
                          <p className="text-[10px] font-mono font-bold text-slate-600 mt-1.5">
                            {documentLang === 'ar' ? 'رقم الإيصال:' : 'Receipt No:'} #{receiptRef}
                          </p>
                          <p className="text-[9px] font-mono text-slate-400">
                            {documentLang === 'ar' ? 'مرجع الفاتورة:' : 'Invoice Ref:'} #{formatInvoiceRef(record)}
                          </p>
                        </div>
                      </div>

                      {/* Official Ribbon Confirmation */}
                      <div className="bg-emerald-50 border border-emerald-200 p-4 rounded-xl flex items-center justify-between gap-4">
                        <div className="space-y-0.5">
                          <h3 className="text-xs font-black text-emerald-950 uppercase tracking-wide">
                            {documentLang === 'ar'
                              ? 'إقرار استلام وتسوية سداد رسمي (نسخة العميل المعتمدة)'
                              : 'Official Settlement Voucher & Proof of Payment (Client Handover Copy)'}
                          </h3>
                          <p className="text-[10px] text-emerald-800 leading-normal">
                            {documentLang === 'ar'
                              ? `تعتبر هذه الوثيقة إيصالاً رسمياً معتمداً بسداد قيمة خدمات الصيانة وتفريغ مصائد الدهون الدورية بالكامل لمندوب التحصيل المفوض (${collectorName}).`
                              : `This document certifies full receipt of scheduled grease trap maintenance and drainage servicing fees collected by authorized representative (${collectorName}).`}
                          </p>
                        </div>
                        <div className="text-center font-mono shrink-0 bg-white px-3 py-1.5 rounded-lg border border-emerald-300">
                          <span className="text-[8px] font-bold text-slate-400 uppercase block">Collected Sum</span>
                          <span className="text-sm font-black text-emerald-700">د.إ {totalAmount.toLocaleString()}</span>
                        </div>
                      </div>

                      {/* Information Grid */}
                      <div className="grid grid-cols-2 gap-6 border-b border-slate-200 pb-5">
                        {/* Client details */}
                        <div className="space-y-1 text-xs">
                          <span className="text-[8.5px] font-bold uppercase tracking-widest text-indigo-600 block border-b border-indigo-100 pb-0.5">
                            {documentLang === 'ar' ? 'الجهة المسددة (العميل):' : 'Billed & Settled Client:'}
                          </span>
                          <p className="font-black text-slate-900 uppercase text-sm">{record.clientName}</p>
                          {record.isUnregisteredClient && (
                            <span className="inline-block px-1.5 py-0.5 rounded text-[8px] font-black uppercase tracking-wider bg-violet-100 text-violet-800 border border-violet-200">
                              {documentLang === 'ar' ? 'عميل جديد (غير مسجل)' : 'New / Unregistered Client'}
                            </span>
                          )}
                          {matchedClient?.nameAr && (
                            <p className="text-xs font-bold text-emerald-800">{matchedClient.nameAr}</p>
                          )}
                          {(record.clientLocation || matchedClient?.location) && (
                            <p className="text-[10px] text-slate-500">📍 {record.clientLocation || matchedClient?.location}</p>
                          )}
                          {(record.clientPhone || matchedClient?.phone) && (
                            <p className="text-[10px] text-slate-500 font-mono">📞 {record.clientPhone || matchedClient?.phone}</p>
                          )}
                          {(record.clientTrn || matchedClient?.vatNumber) && (
                            <p className="text-[9px] font-mono text-indigo-700">Customer TRN: {record.clientTrn || matchedClient?.vatNumber}</p>
                          )}
                        </div>

                        {/* Handover & Voucher Meta */}
                        <div className="space-y-1 text-xs">
                          <span className="text-[8.5px] font-bold uppercase tracking-widest text-indigo-600 block border-b border-indigo-100 pb-0.5">
                            {documentLang === 'ar' ? 'بيانات التحصيل والتسليم:' : 'Collection & Dispatch Info:'}
                          </span>
                          <div className="grid grid-cols-2 gap-2 text-[10px] pt-1">
                            <div>
                              <span className="text-slate-400 block text-[8px] uppercase">Billing Period</span>
                              <span className="font-bold text-slate-800">{record.billingPeriod}</span>
                            </div>
                            <div>
                              <span className="text-slate-400 block text-[8px] uppercase">Collection Date</span>
                              <span className="font-bold text-slate-800 font-mono">{formatDateTimeDDMMYYYY(handoverDate)}</span>
                            </div>
                            <div>
                              <span className="text-slate-400 block text-[8px] uppercase">Collector Name</span>
                              <span className="font-bold text-indigo-700">{collectorName}</span>
                            </div>
                            <div>
                              <span className="text-slate-400 block text-[8px] uppercase">Payment Status</span>
                              <span className="font-black text-emerald-600 uppercase">SETTLED / PAID</span>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Line item breakdown */}
                      <table className="w-full text-xs border border-slate-200 rounded-lg overflow-hidden">
                        <thead className="bg-slate-100 text-[9px] font-bold uppercase text-slate-500">
                          <tr>
                            <th className="p-2.5 text-start">{documentLang === 'ar' ? 'بيان الخدمة' : 'Service Description'}</th>
                            <th className="p-2.5 text-right">{documentLang === 'ar' ? 'المبلغ الأصلي' : 'Original Amount'}</th>
                            <th className="p-2.5 text-right text-indigo-700">{documentLang === 'ar' ? 'الضريبة (5% VAT)' : 'Tax (5% VAT)'}</th>
                            <th className="p-2.5 text-right font-black text-slate-800">{documentLang === 'ar' ? 'الإجمالي (شامل الضريبة)' : 'Total (Tax Incl.)'}</th>
                            <th className="p-2.5 text-right text-emerald-700">{documentLang === 'ar' ? 'المبلغ المستلم' : 'Paid Amount'}</th>
                            <th className="p-2.5 text-right text-slate-400">{documentLang === 'ar' ? 'الرصيد المتبقي' : 'Balance'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          <tr>
                            <td className="p-3 text-start">
                              <span className="font-bold block uppercase">
                                {record.serviceName || (
                                  !matchedClient?.serviceType || matchedClient?.serviceType.toUpperCase() === 'GTC'
                                    ? (documentLang === 'ar' ? 'تنظيف مصائد الدهون (Grease trap cleaning)' : 'Grease trap cleaning')
                                    : matchedClient.serviceType
                                )}
                              </span>
                              {record.serviceDescription && (
                                <p className="text-[10px] text-slate-600 font-normal mt-0.5">{record.serviceDescription}</p>
                              )}
                              <span className="text-[9px] text-slate-400 font-mono block mt-0.5">
                                {record.serviceDate ? `${documentLang === 'ar' ? 'تاريخ الخدمة: ' : 'Service Date: '}${formatDateTimeDDMMYYYY(record.serviceDate)} • ` : ''}
                                Period Cycle: {record.billingPeriod} • Client ID: {record.clientId.slice(0, 10)}
                              </span>
                            </td>
                            <td className="p-3 text-right font-mono font-bold text-slate-700">
                              د.إ {netAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="p-3 text-right font-mono font-bold text-indigo-600">
                              د.إ {vatAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="p-3 text-right font-mono font-black text-slate-900">
                              د.إ {totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="p-3 text-right font-mono font-black text-emerald-600">
                              د.إ {totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="p-3 text-right font-mono font-bold text-emerald-600">د.إ 0.00</td>
                          </tr>
                        </tbody>
                      </table>

                      {/* Signatures & Seal Section */}
                      <div className="grid grid-cols-2 gap-6 pt-4">
                        {/* Wingi Collector Signature */}
                        <div className="border border-slate-200 p-4 rounded-xl bg-slate-50 space-y-3">
                          <span className="text-[8.5px] font-bold uppercase tracking-widest text-slate-500 block border-b border-slate-200 pb-1">
                            {documentLang === 'ar' ? 'توقيع ومصادقة مندوب التحصيل المعتمد:' : 'Authorized Collector Stamp & Signature:'}
                          </span>
                          <div className="flex justify-between items-end pt-4">
                            <div>
                              {signatureMode === 'with_signature' ? (
                                <>
                                  <div className="font-serif italic text-xs font-bold text-indigo-900 mb-1">
                                    {collectorName}
                                  </div>
                                  <p className="text-[10px] font-bold text-slate-800 uppercase">{collectorName}</p>
                                  <p className="text-[8px] text-slate-400">Wingi Collections & Field Operations</p>
                                </>
                              ) : (
                                <div className="space-y-1 pt-2">
                                  <div className="w-36 border-b-2 border-slate-400 mb-1.5 h-6"></div>
                                  <p className="text-[8.5px] font-bold text-slate-600">
                                    {isAr ? 'مكان التوقيع اليدوي الفعلي للمندوب' : 'Physical Sign & Stamp Area'}
                                  </p>
                                  <p className="text-[8px] text-slate-400">{collectorName}</p>
                                </div>
                              )}
                            </div>
                            <div className="text-right font-mono text-[9px] text-slate-400">
                              Date: {handoverDate}
                            </div>
                          </div>
                        </div>

                        {/* Client Receiver Signature */}
                        <div className="border border-slate-200 p-4 rounded-xl bg-slate-50 space-y-3">
                          <span className="text-[8.5px] font-bold uppercase tracking-widest text-slate-500 block border-b border-slate-200 pb-1">
                            {documentLang === 'ar' ? 'توقيع واستلام المفوض من إدارة العميل / الفرع:' : 'Client Receiver / Store Manager Signature:'}
                          </span>
                          <div className="flex justify-between items-end pt-4">
                            <div>
                              <div className="w-36 border-b-2 border-slate-400 mb-1.5 h-6"></div>
                              <p className="text-[8.5px] font-bold text-slate-600">
                                {isAr ? 'اسم وتوقيع المستلم والختم' : 'Receiver Name & Stamp'}
                              </p>
                              <p className="text-[8px] text-slate-400">{record.clientName}</p>
                            </div>
                            <div className="text-right font-mono text-[9px] text-slate-400">
                              Date: ____/____/2026
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Footer notice */}
                      <div className="pt-2 text-center text-[8.5px] text-slate-500 border-t border-slate-200 flex flex-wrap justify-center items-center gap-3 font-mono font-bold">
                        <span>{documentLang === 'ar' ? 'وينجي للحلول البيئية • إيصال استلام رسمي صادر عن النظام المحاسبي المعتمد' : 'Wingi Environmental Services • Official Field Receipt Voucher'}</span>
                        <span>•</span>
                        <span className="text-indigo-600">✉ info@wingico.com</span>
                        <span>•</span>
                        <span className="text-emerald-700">🌐 wingico.com</span>
                        <span>•</span>
                        <span>📞 +971 54 305 6752</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 2: COLLECTOR MANIFEST & FIELD RUN-SHEET */}
          {activeTab === 'manifest_sheet' && (
            <div className="space-y-6 animate-fade-in">
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm font-black text-slate-900 uppercase tracking-wider">
                    {isAr ? 'كشف تسليم واستلام مبالغ التحصيل الميداني' : 'Collector Cash Manifest & Route Sheet'}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {isAr
                      ? 'قائمة منظمة يحملها المندوب مع الفواتير لتسجيل التوقيعات، المبالغ المستلمة، ونوع السداد (كاش / شيك).'
                      : 'Printable route run-sheet for the field team to record client sign-offs, payment methods, and cash/cheque amounts.'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => downloadElementAsPdf('collector-manifest-sheet-area', `Wingi-Collector-Field-Manifest-${handoverDate}`)}
                    className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs uppercase tracking-wider rounded-xl transition flex items-center gap-1.5 shadow-sm cursor-pointer"
                    title={isAr ? 'تحميل كشف خط السير كملف PDF فوري' : 'Download manifest sheet directly as PDF'}
                  >
                    <Download className="w-4 h-4 text-amber-400" />
                    <span>{isAr ? 'حفظ PDF' : 'Save PDF'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenDocumentView('collector-manifest-sheet-area', documentLang === 'ar' ? 'كشف تسليم واستلام مبالغ التحصيل الميداني' : 'Wingi Collector Field Manifest Run-Sheet')}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs uppercase tracking-wider rounded-xl transition flex items-center gap-1.5 shadow-sm cursor-pointer"
                    title={isAr ? 'عرض مستند كشف خط السير في نافذة مستقلة' : 'View manifest run-sheet document in standalone window'}
                  >
                    <FileText className="w-4 h-4 text-white" />
                    <span>{isAr ? 'عرض المستند' : 'View Document'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleTriggerPrint('collector-manifest-sheet-area', 'Wingi Collector Field Manifest')}
                    className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs uppercase tracking-wider rounded-xl transition flex items-center gap-1.5 shadow-sm cursor-pointer"
                  >
                    <Printer className="w-4 h-4 text-emerald-400" />
                    <span>{isAr ? 'طباعة كشف خط السير' : 'Print Manifest Sheet'}</span>
                  </button>
                </div>
              </div>

              {/* Manifest Sheet Document */}
              <div id="collector-manifest-sheet-area" ref={manifestAreaRef} className="bg-white p-6 sm:p-8 rounded-2xl border border-slate-200 shadow-sm space-y-6">
                {/* Manifest Header */}
                <div className="border-b-2 border-slate-900 pb-4 flex justify-between items-start">
                  <div className="flex items-center gap-3">
                    <WingiLogo size="sm" showTagline={false} />
                    <div>
                      <h2 className="text-base font-black text-slate-900 uppercase">
                        {documentLang === 'ar' ? 'كشف تحصيل ومطابقة المستحقات الميدانية' : 'Field Collection Manifest & Settlement Log'}
                      </h2>
                      <p className="text-xs font-bold text-indigo-600">
                        {documentLang === 'ar' ? 'وينجي لإدارة النفايات وتنظيف مصائد الدهون' : 'Wingi Environmental Services'}
                      </p>
                    </div>
                  </div>

                  <div className="text-right text-xs">
                    <p className="font-bold text-slate-800">
                      Collector: <span className="text-indigo-600">{collectorName}</span>
                    </p>
                    <p className="text-slate-500 font-mono">Date: {handoverDate}</p>
                    <p className="text-slate-500 font-mono">
                      Accounts: <strong>{selectedRecordsList.length}</strong> | Total: <strong className="text-emerald-600">د.إ {selectedOutstandingSum.toLocaleString()}</strong>
                    </p>
                  </div>
                </div>

                {/* Manifest Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border border-slate-200">
                    <thead className="bg-slate-100 text-[9px] font-bold uppercase text-slate-600">
                      <tr>
                        <th className="p-2.5 border-b border-slate-200 w-8 text-center">#</th>
                        <th className="p-2.5 border-b border-slate-200">{documentLang === 'ar' ? 'العميل والفرع' : 'Client & Branch'}</th>
                        <th className="p-2.5 border-b border-slate-200">{documentLang === 'ar' ? 'الموقع والهاتف' : 'Location & Phone'}</th>
                        <th className="p-2.5 border-b border-slate-200 text-right">{documentLang === 'ar' ? 'المبلغ المطلوب' : 'Amount Due'}</th>
                        <th className="p-2.5 border-b border-slate-200 text-center">{documentLang === 'ar' ? 'طريقة السداد' : 'Method'}</th>
                        <th className="p-2.5 border-b border-slate-200 text-center">{documentLang === 'ar' ? 'رقم الإيصال / الشيك' : 'Receipt / Chq #'}</th>
                        <th className="p-2.5 border-b border-slate-200 text-center">{documentLang === 'ar' ? 'توقيع المستلم' : 'Client Sign'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {selectedRecordsList.map((rec, idx) => {
                        const client = clients.find(c => c.id === rec.clientId);
                        return (
                          <tr key={rec.id || idx} className="hover:bg-slate-50">
                            <td className="p-2.5 font-mono text-center font-bold text-slate-400">{idx + 1}</td>
                            <td className="p-2.5">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-slate-800 uppercase block">{rec.clientName}</span>
                                {rec.isUnregisteredClient && (
                                  <span className="px-1 py-0.5 rounded text-[7.5px] font-black uppercase tracking-wider bg-violet-100 text-violet-800 border border-violet-200">
                                    Ad-hoc
                                  </span>
                                )}
                              </div>
                              {rec.serviceName && (
                                <span className="text-[9px] text-violet-700 font-semibold block">🔧 {rec.serviceName}</span>
                              )}
                              <span className="text-[9px] text-slate-400 font-mono">Period: {rec.billingPeriod}</span>
                            </td>
                            <td className="p-2.5 text-[10px] text-slate-600">
                              <span className="block truncate max-w-xs">{rec.clientLocation || client?.location || '—'}</span>
                              <span className="font-mono text-slate-400">{rec.clientPhone || client?.phone || '—'}</span>
                            </td>
                            <td className="p-2.5 text-right font-mono font-bold text-slate-900">
                              د.إ {rec.amountDue.toLocaleString()}
                            </td>
                            <td className="p-2.5 text-center text-[10px]">
                              <span className="border border-slate-300 px-1.5 py-0.5 rounded text-[8px] mr-1">Cash</span>
                              <span className="border border-slate-300 px-1.5 py-0.5 rounded text-[8px]">Cheque</span>
                            </td>
                            <td className="p-2.5 text-center font-mono text-[10px] text-slate-400">
                              ________________
                            </td>
                            <td className="p-2.5 text-center font-mono text-[10px] text-slate-400">
                              ________________
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Footer Sign-off */}
                <div className="grid grid-cols-2 gap-8 pt-6 border-t border-slate-200 text-xs">
                  <div className="space-y-4">
                    <p className="font-bold text-slate-700 uppercase text-[10px]">Collector Signature & Cash Handover:</p>
                    <div className="border-b border-slate-300 w-48 h-8"></div>
                    <p className="text-[9px] text-slate-400">{collectorName} • Date: {handoverDate}</p>
                  </div>
                  <div className="space-y-4 text-right">
                    <p className="font-bold text-slate-700 uppercase text-[10px]">Accountant / Treasury Settlement Clearance:</p>
                    <div className="border-b border-slate-300 w-48 h-8 ml-auto"></div>
                    <p className="text-[9px] text-slate-400">Wingi Treasury • Stamp & Signature</p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: SETTLEMENT DESK (MARK AS PAID IN SYSTEM AFTER PHYSICAL COLLECTION) */}
          {activeTab === 'settlement_desk' && (
            <div className="space-y-6 animate-fade-in">
              <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 bg-emerald-50 text-emerald-600 rounded-xl border border-emerald-200">
                      <CheckCircle2 className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-slate-900 uppercase tracking-wide">
                        {isAr ? 'مكتب تسوية وتأكيد تحصيلات المندوب في النظام' : 'Collector Cash & Cheque Settlement Desk'}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {isAr
                          ? 'عند عودة مندوب التحصيل بالمبالغ أو الشيكات، حدد الفواتير هنا واعتمد سدادها رسمياً في النظام ودفتر الأستاذ بضغطة واحدة.'
                          : 'When the collection team returns with funds, select the settled accounts to officially mark them as PAID in the system database.'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={settlementSelectedIds.length === 0 || isSettling}
                      onClick={() => {
                        const targetRecs = outstandingRecords.filter(r => r.id && settlementSelectedIds.includes(r.id));
                        handleSettlePaymentsInSystem(targetRecs);
                      }}
                      className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-black text-xs uppercase tracking-wider rounded-xl transition flex items-center gap-2 shadow-md cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>
                        {isSettling 
                          ? (isAr ? 'جاري التسوية...' : 'Settling...') 
                          : (isAr ? `اعتماد سداد في النظام (${settlementSelectedIds.length})` : `Settle & Mark Paid in System (${settlementSelectedIds.length})`)}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Settlement Controls Bar */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs">
                  <div>
                    <label className="block text-[9px] font-bold text-slate-400 uppercase mb-1">
                      {isAr ? 'طريقة الاستلام' : 'Payment Method Received'}
                    </label>
                    <select
                      value={settlementMethod}
                      onChange={(e: any) => setSettlementMethod(e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 font-bold text-slate-800 focus:outline-none"
                    >
                      <option value="cash">💵 Cash (نقدي)</option>
                      <option value="cheque">📄 Cheque (شيك بنكي)</option>
                      <option value="bank_transfer">🏛️ Bank Transfer (تحويل)</option>
                      <option value="card">💳 POS / Card (بطاقة)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[9px] font-bold text-slate-400 uppercase mb-1">
                      {isAr ? 'تاريخ التسوية والتحصيل' : 'Settlement Date'}
                    </label>
                    <input
                      type="date"
                      value={settlementDate}
                      onChange={(e) => setSettlementDate(e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 font-mono text-slate-800 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[9px] font-bold text-slate-400 uppercase mb-1">
                      {isAr ? 'ملاحظات ورقم الشيك / الإيصال' : 'Notes / Cheque / Receipt Reference'}
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Cheque #49201 deposited"
                      value={settlementNotes}
                      onChange={(e) => setSettlementNotes(e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-800 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Table of Bills to Settle */}
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-slate-100 text-[9px] font-bold uppercase text-slate-500">
                      <tr>
                        <th className="p-3 w-10 text-center">
                          <input
                            type="checkbox"
                            checked={settlementSelectedIds.length === outstandingRecords.length && outstandingRecords.length > 0}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSettlementSelectedIds(outstandingRecords.map(r => r.id!).filter(Boolean));
                              } else {
                                setSettlementSelectedIds([]);
                              }
                            }}
                            className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                          />
                        </th>
                        <th className="p-3">Client & Period</th>
                        <th className="p-3 text-right">Amount Due</th>
                        <th className="p-3 text-center">Dispatched Status</th>
                        <th className="p-3 text-center">Current System Status</th>
                        <th className="p-3 text-center">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {outstandingRecords.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="text-center py-12 text-slate-400">
                            <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto mb-2" />
                            <p className="text-[10px] font-bold uppercase">All invoices are settled and paid in system!</p>
                          </td>
                        </tr>
                      ) : (
                        outstandingRecords.map((record) => {
                          const isSelected = settlementSelectedIds.includes(record.id || '');
                          return (
                            <tr key={record.id} className={`hover:bg-slate-50 ${isSelected ? 'bg-emerald-50/40' : ''}`}>
                              <td className="p-3 text-center">
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={(e) => {
                                    if (e.target.checked && record.id) {
                                      setSettlementSelectedIds(prev => [...prev, record.id!]);
                                    } else {
                                      setSettlementSelectedIds(prev => prev.filter(id => id !== record.id));
                                    }
                                  }}
                                  className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                                />
                              </td>
                              <td className="p-3">
                                <span className="font-bold text-slate-800 uppercase block">{record.clientName}</span>
                                <span className="text-[10px] text-slate-400">Period: {record.billingPeriod} • Due: {record.dueDate}</span>
                              </td>
                              <td className="p-3 text-right font-mono font-bold text-slate-900">
                                د.إ {record.amountDue.toLocaleString()}
                              </td>
                              <td className="p-3 text-center text-[10px]">
                                {record.dispatchedToCollector ? (
                                  <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 font-bold">
                                    🚚 {record.dispatchedToCollector}
                                  </span>
                                ) : (
                                  <span className="text-slate-400 text-[9px]">— Not Dispatched —</span>
                                )}
                              </td>
                              <td className="p-3 text-center">
                                <span className="px-2 py-0.5 rounded-full text-[8.5px] font-bold uppercase bg-amber-50 text-amber-700 border border-amber-200">
                                  {record.status}
                                </span>
                              </td>
                              <td className="p-3 text-center">
                                <button
                                  type="button"
                                  onClick={() => handleSettlePaymentsInSystem([record])}
                                  className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[10px] uppercase tracking-wider rounded-lg transition cursor-pointer"
                                >
                                  Settle Paid
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

        </div>

        {/* Modal Footer Controls */}
        <div className="px-6 py-4 bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print shrink-0">
          <div className="text-xs text-slate-300">
            {isAr ? 'المحدد حالياً للطباعة/التصدير:' : 'Active selection:'}{' '}
            <strong className="text-emerald-400">{selectedRecordsList.length}</strong> {isAr ? 'فاتورة بمبلغ إجمالي' : 'bills totaling'}{' '}
            <strong className="text-emerald-400 font-mono">د.إ {selectedOutstandingSum.toLocaleString()}</strong>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-bold uppercase tracking-wider text-slate-400 hover:text-white transition cursor-pointer"
            >
              {isAr ? 'إغلاق' : 'Close'}
            </button>

            {/* View Document Button */}
            <button
              type="button"
              onClick={() => handleOpenDocumentView('collector-print-receipts-area', documentLang === 'ar' ? 'إيصالات التحصيل الميداني الرسمية (PAID)' : 'Wingi Official Collection Receipts (PAID)')}
              className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs uppercase tracking-wider rounded-xl transition flex items-center gap-1.5 shadow-md cursor-pointer"
            >
              <FileText className="w-4 h-4" />
              <span>{isAr ? 'عرض المستند' : 'View Document'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleTriggerPrint('collector-print-receipts-area', 'Wingi Official Collection Receipts')}
              className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs uppercase tracking-wider rounded-xl transition flex items-center gap-2 shadow-lg cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>{isAr ? 'طباعة الإيصالات (Marked PAID)' : 'Print Collection Receipts (PAID)'}</span>
            </button>
          </div>
        </div>

      </div>

      {/* SINGLE VOUCHER VIEW DOCUMENT / PREVIEW MODAL */}
      {previewVoucherRecord && (() => {
        const record = previewVoucherRecord;
        const matchedClient = clients.find(c => c.id === record.clientId);
        const shouldShowTrn = record.showCompanyTrn !== false && record.isTaxIncluded !== false;
        const isVatClient = shouldShowTrn && (record.paysVat !== undefined
          ? record.paysVat
          : Boolean(matchedClient?.vatNumber && matchedClient.vatNumber.trim() && matchedClient?.paysVat !== false));
        
        const totalAmount = record.amountDue;
        const netAmount = isVatClient ? Math.round((totalAmount / 1.05) * 100) / 100 : totalAmount;
        const vatAmount = isVatClient ? Math.round((totalAmount - netAmount) * 100) / 100 : 0;
        const receiptRef = formatInvoiceRef(record);
        const companyTrn = localStorage.getItem('wingi_setting_company_trn') || '100483928100003';

        return (
          <div className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/85 p-2 sm:p-4 overflow-y-auto animate-fade-in">
            <div className="bg-white rounded-3xl max-w-3xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
              
              {/* Modal Top Bar */}
              <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2.5">
                  <FileText className="w-5 h-5 text-indigo-400" />
                  <div>
                    <h3 className="text-sm font-black uppercase tracking-wider">
                      {isAr ? 'معاينة المستند الرسمي للتحصيل' : 'Official Collection Document View'}
                    </h3>
                    <p className="text-[10px] text-slate-400 font-mono">
                      REF: #{receiptRef} • {record.clientName}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleOpenDocumentView('single-voucher-view-target', `Wingi-Collection-Receipt-${receiptRef}`)}
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer"
                    title="Open full document in new tab"
                  >
                    <span>📄</span>
                    <span>{isAr ? 'فتح في نافذة مستقلة' : 'View in New Tab'}</span>
                  </button>

                  {/* Share Document Button with Web Share API and Fallback */}
                  <div className="inline-flex rounded-xl shadow-sm">
                    <button
                      type="button"
                      onClick={() => handleShareSingleVoucher(record)}
                      disabled={isSharingSingleVoucher}
                      className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-xs rounded-l-xl rtl:rounded-l-none rtl:rounded-r-xl flex items-center gap-1.5 transition cursor-pointer shadow-sm active:scale-95"
                      title={isAr ? 'مشاركة الإيصال (Web Share API / تنزيل PDF)' : 'Share Receipt (Web Share API / Download)'}
                    >
                      {isSharingSingleVoucher ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                      ) : (
                        <Share2 className="w-3.5 h-3.5" />
                      )}
                      <span>{isSharingSingleVoucher ? (isAr ? 'جارِ المشاركة...' : 'Sharing...') : (isAr ? 'مشاركة المستند' : 'Share Document')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShareModalConfig({
                          isOpen: true,
                          title: isAr ? 'إيصال استلام وتحصيل نقدي وشيكات ميداني معتمد' : 'Official Field Collection Paid Receipt & Tax Invoice',
                          documentType: 'invoice',
                          clientName: record.clientName,
                          refCode: receiptRef,
                          shareUrl: typeof window !== 'undefined' ? window.location.href : 'https://wingico.com'
                        });
                      }}
                      className="px-2 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-white rounded-r-xl rtl:rounded-r-none rtl:rounded-l-xl text-xs font-bold transition flex items-center cursor-pointer border-l rtl:border-l-0 rtl:border-r border-emerald-800"
                      title={isAr ? 'خيارات إضافية (جوجل درايف / واتساب)' : 'More options'}
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleTriggerPrint('single-voucher-view-target', `Wingi-Collection-Receipt-${receiptRef}`)}
                    className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>{isAr ? 'طباعة' : 'Print'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPreviewVoucherRecord(null)}
                    className="p-1.5 text-slate-400 hover:text-white rounded-lg transition"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Document Printable View */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-8 bg-slate-100">
                <div
                  id="single-voucher-view-target"
                  ref={singleVoucherAreaRef}
                  className="bg-white p-6 sm:p-8 rounded-2xl shadow-md border border-slate-200 space-y-6 max-w-2xl mx-auto"
                  dir={documentLang === 'ar' ? 'rtl' : 'ltr'}
                >
                  {/* Document Header */}
                  <div className="border-b-2 border-slate-900 pb-5 flex justify-between items-start">
                    <div className="flex items-center gap-4">
                      <WingiLogo size="sm" showTagline={false} />
                      <div className="space-y-0.5">
                        <h1 className="text-xs font-black text-slate-900 uppercase tracking-tight">
                          {documentLang === 'ar'
                            ? 'وينجي لتنظيف مصائد الدهون وإزالة النفايات ذ.م.م - ش.ش.و'
                            : 'WINGI For Grease Traps Cleaning & Wastes Removal L.L.C -S.P.C'}
                        </h1>
                        <p className="text-[8.5px] font-bold uppercase tracking-widest text-indigo-600">
                          {documentLang === 'ar'
                            ? (shouldShowTrn ? 'إيصال استلام وتحصيل نقدي وشيكات ميداني معتمد وفاتورة ضريبية' : 'إيصال استلام وتحصيل نقدي وشيكات ميداني معتمد')
                            : (shouldShowTrn ? 'Official Field Collection Paid Receipt & Tax Invoice' : 'Official Field Collection Paid Receipt')}
                        </p>
                        {shouldShowTrn && (
                          <p className="text-[8px] font-mono text-slate-500">
                            {documentLang === 'ar' ? `الرقم الضريبي للهيئة: ${companyTrn}` : `Company TRN: ${companyTrn}`}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-100 text-emerald-900 border-2 border-emerald-500 rounded-full font-black text-[11px] uppercase tracking-widest">
                        <Check className="w-3.5 h-3.5 stroke-[3px] text-emerald-700" />
                        <span>{documentLang === 'ar' ? 'تم السداد والتحصيل' : 'PAID IN FULL'}</span>
                      </div>
                      <p className="text-[9.5px] font-mono font-bold text-slate-600 mt-1">
                        #{receiptRef}
                      </p>
                    </div>
                  </div>

                  {/* Ribbon */}
                  <div className="bg-emerald-50 border border-emerald-200 p-3.5 rounded-xl flex items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <h3 className="text-xs font-black text-emerald-950 uppercase">
                        {documentLang === 'ar'
                          ? 'إقرار استلام وتسوية سداد رسمي (نسخة العميل المعتمدة)'
                          : 'Official Settlement Voucher & Proof of Payment (Client Handover Copy)'}
                      </h3>
                      <p className="text-[10px] text-emerald-800">
                        {documentLang === 'ar'
                          ? `تعتبر هذه الوثيقة إيصالاً رسمياً معتمداً بسداد قيمة خدمات الصيانة وتفريغ مصائد الدهون الدورية بالكامل لمندوب التحصيل المفوض (${collectorName}).`
                          : `This document certifies full receipt of scheduled grease trap maintenance and drainage servicing fees collected by authorized representative (${collectorName}).`}
                      </p>
                    </div>
                    <div className="text-center font-mono shrink-0 bg-white px-3 py-1.5 rounded-lg border border-emerald-300">
                      <span className="text-[8px] font-bold text-slate-400 uppercase block">Collected Sum</span>
                      <span className="text-sm font-black text-emerald-700">د.إ {totalAmount.toLocaleString()}</span>
                    </div>
                  </div>

                  {/* Information Grid */}
                  <div className="grid grid-cols-2 gap-4 border-b border-slate-200 pb-4">
                    <div className="space-y-1 text-xs">
                      <span className="text-[9px] font-black uppercase text-slate-400 block tracking-wider">
                        {documentLang === 'ar' ? 'بيانات العميل والمنشأة' : 'Customer & Establishment Details'}
                      </span>
                      <p className="font-extrabold text-slate-900 text-sm">
                        {documentLang === 'ar' && matchedClient?.nameAr ? matchedClient.nameAr : record.clientName}
                      </p>
                      {record.isUnregisteredClient && (
                        <span className="inline-block px-1.5 py-0.5 rounded text-[8px] font-black uppercase tracking-wider bg-violet-100 text-violet-800 border border-violet-200">
                          {documentLang === 'ar' ? 'عميل جديد (غير مسجل)' : 'New / Unregistered Client'}
                        </span>
                      )}
                      {(record.clientLocation || matchedClient?.location) && (
                        <p className="text-slate-600 text-[10.5px] flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                          <span>{record.clientLocation || matchedClient?.location}</span>
                        </p>
                      )}
                      {(record.clientPhone || matchedClient?.phone) && (
                        <p className="text-slate-600 font-mono text-[10.5px] flex items-center gap-1">
                          <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                          <span>{record.clientPhone || matchedClient?.phone}</span>
                        </p>
                      )}
                      {shouldShowTrn && (record.clientTrn || (isVatClient && matchedClient?.vatNumber)) && (
                        <p className="text-indigo-700 font-mono font-bold text-[10px]">
                          TRN: {record.clientTrn || matchedClient?.vatNumber}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1 text-xs text-right" dir={documentLang === 'ar' ? 'rtl' : 'ltr'}>
                      <span className="text-[9px] font-black uppercase text-slate-400 block tracking-wider">
                        {documentLang === 'ar' ? 'بيانات التحصيل والفترة' : 'Collection Meta & Billing Period'}
                      </span>
                      <p className="text-slate-700">
                        <span className="text-slate-400 text-[10px]">{documentLang === 'ar' ? 'فترة الخدمة:' : 'Period:'}</span>{' '}
                        <strong className="font-bold text-slate-900">{record.billingPeriod || 'Monthly Scheduled'}</strong>
                      </p>
                      <p className="text-slate-700">
                        <span className="text-slate-400 text-[10px]">{documentLang === 'ar' ? 'تاريخ الاستلام:' : 'Handover Date:'}</span>{' '}
                        <strong className="font-mono text-slate-900">{formatDateTimeDDMMYYYY(handoverDate)}</strong>
                      </p>
                      <p className="text-slate-700">
                        <span className="text-slate-400 text-[10px]">{documentLang === 'ar' ? 'المندوب المستلم:' : 'Collector:'}</span>{' '}
                        <strong className="text-indigo-700">{collectorName}</strong>
                      </p>
                      <p className="text-slate-700">
                        <span className="text-slate-400 text-[10px]">{documentLang === 'ar' ? 'طريقة السداد:' : 'Payment Mode:'}</span>{' '}
                        <strong className="text-emerald-700 font-bold uppercase">CASH / CHEQUE / VERIFIED</strong>
                      </p>
                    </div>
                  </div>

                  {/* Financial Breakdown Table */}
                  <div className="space-y-2">
                    <table className="w-full text-xs text-left" dir={documentLang === 'ar' ? 'rtl' : 'ltr'}>
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500 text-[9px] uppercase tracking-wider font-bold">
                          <th className="pb-2 text-start">{documentLang === 'ar' ? 'بيان الخدمة' : 'Service Description'}</th>
                          <th className="pb-2 text-center">{documentLang === 'ar' ? 'الفترة' : 'Period'}</th>
                          <th className="pb-2 text-end">{documentLang === 'ar' ? 'المبلغ الصافي' : 'Net Amount'}</th>
                          <th className="pb-2 text-end">{documentLang === 'ar' ? 'الضريبة (5%)' : 'VAT (5%)'}</th>
                          <th className="pb-2 text-end">{documentLang === 'ar' ? 'الإجمالي المسدد' : 'Total Collected'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        <tr>
                          <td className="py-2.5 text-start font-bold text-slate-800">
                            {record.serviceName || (
                              !matchedClient?.serviceType || matchedClient?.serviceType.toUpperCase() === 'GTC'
                                ? (documentLang === 'ar' ? 'تنظيف مصائد الدهون (Grease trap cleaning)' : 'Grease trap cleaning')
                                : matchedClient.serviceType
                            )}
                            {record.serviceDescription && (
                              <p className="text-[10px] text-slate-500 font-normal mt-0.5">{record.serviceDescription}</p>
                            )}
                            {record.serviceDate && (
                              <p className="text-[9px] text-slate-400 font-mono mt-0.5">
                                {documentLang === 'ar' ? 'تاريخ الخدمة: ' : 'Service Date: '}{formatDateTimeDDMMYYYY(record.serviceDate)}
                              </p>
                            )}
                          </td>
                          <td className="py-2.5 text-center font-mono text-slate-600">{record.billingPeriod}</td>
                          <td className="py-2.5 text-end font-mono text-slate-700">د.إ {netAmount.toLocaleString()}</td>
                          <td className="py-2.5 text-end font-mono text-slate-700">د.إ {vatAmount.toLocaleString()}</td>
                          <td className="py-2.5 text-end font-mono font-black text-emerald-700">د.إ {totalAmount.toLocaleString()}</td>
                        </tr>
                      </tbody>
                    </table>

                    {/* Total Box */}
                    <div className="flex justify-end pt-2">
                      <div className="w-64 bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-1.5 text-xs font-mono">
                        <div className="flex justify-between text-slate-600">
                          <span>{documentLang === 'ar' ? 'الصافي غير شامل الضريبة:' : 'Subtotal (Net):'}</span>
                          <span>د.إ {netAmount.toLocaleString()}</span>
                        </div>
                        <div className="flex justify-between text-slate-600">
                          <span>{documentLang === 'ar' ? 'ضريبة القيمة المضافة (5%):' : 'VAT 5%:'}</span>
                          <span>د.إ {vatAmount.toLocaleString()}</span>
                        </div>
                        <div className="flex justify-between text-sm font-black text-slate-900 pt-1.5 border-t border-slate-200">
                          <span>{documentLang === 'ar' ? 'المبلغ المستلم بالكامل:' : 'Grand Total Paid:'}</span>
                          <span className="text-emerald-700">د.إ {totalAmount.toLocaleString()}</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Signatures Row */}
                  <div className="grid grid-cols-2 gap-6 pt-4 border-t border-slate-200">
                    <div className="text-center p-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 space-y-2">
                      <p className="text-[9px] font-black uppercase text-slate-500">
                        {documentLang === 'ar' ? 'توقيع وخاتم مندوب التحصيل المعتمد' : 'Authorized Collector Sign & Stamp'}
                      </p>
                      {signatureMode === 'with_signature' ? (
                        <>
                          <div className="h-9 flex items-center justify-center font-serif italic text-sm text-indigo-900 font-bold">
                            {collectorName}
                          </div>
                          <p className="text-[8px] text-slate-400">{collectorName}</p>
                        </>
                      ) : (
                        <div className="py-2 space-y-1">
                          <div className="w-40 mx-auto border-b-2 border-slate-400 h-6"></div>
                          <p className="text-[8px] font-bold text-slate-500">
                            {isAr ? 'مكان التوقيع اليدوي الفعلي' : 'Physical Hand Signature Area'}
                          </p>
                        </div>
                      )}
                    </div>

                    <div className="text-center p-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 space-y-2">
                      <p className="text-[9px] font-black uppercase text-slate-500">
                        {documentLang === 'ar' ? 'توقيع واستلام العميل / المفوض' : 'Client / Store Manager Signature'}
                      </p>
                      <div className="h-9 flex items-center justify-center text-slate-300 text-xs">
                        __________________________
                      </div>
                      <p className="text-[8px] text-slate-400">Date: {handoverDate}</p>
                    </div>
                  </div>

                  {/* Official Contact Footer Strip */}
                  <div className="pt-3 text-center border-t border-slate-200 text-[9px] font-mono text-slate-500 font-bold flex flex-wrap justify-center items-center gap-3">
                    <span className="text-indigo-600">✉ info@wingico.com</span>
                    <span>•</span>
                    <span className="text-emerald-700">🌐 wingico.com</span>
                    <span>•</span>
                    <span>📞 +971 54 305 6752</span>
                  </div>

                </div>
              </div>

              {/* Modal Bottom Bar */}
              <div className="p-4 bg-slate-900 border-t border-slate-800 flex items-center justify-between no-print shrink-0">
                <span className="text-xs text-slate-400">
                  {isAr ? 'انتهيت من مراجعة إيصال التحصيل؟' : 'Finished reviewing collection receipt?'}
                </span>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setShareModalConfig({
                        isOpen: true,
                        title: isAr ? 'إيصال استلام وتحصيل نقدي وشيكات ميداني معتمد' : 'Official Field Collection Paid Receipt & Tax Invoice',
                        documentType: 'invoice',
                        clientName: record.clientName,
                        refCode: receiptRef,
                        shareUrl: typeof window !== 'undefined' ? window.location.href : 'https://wingico.com'
                      });
                    }}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer flex items-center gap-2 shadow-lg active:scale-95"
                  >
                    <Share2 className="w-4 h-4" />
                    <span>{isAr ? 'مشاركة الإيصال' : 'Share Document'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewVoucherRecord(null)}
                    className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer flex items-center gap-2 shadow-lg active:scale-95"
                  >
                    <X className="w-4 h-4" />
                    <span>{isAr ? '✕ إغلاق المستند والرجوع' : '✕ Close Document & Return'}</span>
                  </button>
                </div>
              </div>

            </div>
          </div>
        );
      })()}

      {/* DISPATCH TO COLLECTOR MODAL WITH BILLING PERIOD SELECTOR */}
      {showDispatchModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/80 p-4 animate-fade-in overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl border border-slate-200 my-8">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl">
                  <Truck className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-sm font-black text-slate-900 uppercase">
                    {isAr ? 'تعيين وتوزيع الفواتير لمندوب التحصيل' : 'Dispatch Bills to Collector'}
                  </h4>
                  <p className="text-[10px] text-slate-400 font-medium">
                    {isAr ? 'تحديد فترة الفواتير ومندوب المتابعة الميداني' : 'Select target billing periods and assign field representative'}
                  </p>
                </div>
              </div>
              <button 
                onClick={() => setShowDispatchModal(false)} 
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg transition"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3.5 text-xs">
              {/* Collector & Handover Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">
                    {isAr ? 'اسم المندوب / السائق' : 'Collector / Driver Name'}
                  </label>
                  <input
                    type="text"
                    value={dispatchCollectorInput}
                    onChange={(e) => setDispatchCollectorInput(e.target.value)}
                    placeholder="e.g. Captain Tariq / Driver 1"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 font-bold text-slate-800 focus:outline-none focus:bg-white text-xs"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">
                    {isAr ? 'تاريخ التسليم الميداني' : 'Dispatch / Handover Date'}
                  </label>
                  <input
                    type="date"
                    value={handoverDate}
                    onChange={(e) => setHandoverDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 font-mono text-slate-800 focus:outline-none focus:bg-white text-xs"
                  />
                </div>
              </div>

              {/* Billing Period Selection Filter */}
              <div className="border border-indigo-200 bg-indigo-50/50 rounded-2xl p-4 space-y-3.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                    <label className="text-[10px] font-black text-indigo-950 uppercase tracking-wider">
                      {isAr ? 'فترة فوترة الدفعة (أيام الشهر)' : 'Batch Billing Period Interval'}
                    </label>
                  </div>
                  <span className="text-[9px] font-mono font-bold text-indigo-700 bg-indigo-100 px-2.5 py-0.5 rounded-full border border-indigo-200">
                    {recordsToDispatch.length} {isAr ? 'فاتورة جاهزة للإحالة' : 'Bills Matched'}
                  </span>
                </div>

                {/* Mode Selector Tabs (Interval Bracket / All / Multi-Select / Day Range) */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 bg-white rounded-xl border border-indigo-200/70 shadow-xs">
                  <button
                    type="button"
                    onClick={() => setDispatchPeriodMode('bracket')}
                    className={`py-1.5 px-2 rounded-lg text-[10px] font-black uppercase tracking-wider transition cursor-pointer text-center ${
                      dispatchPeriodMode === 'bracket'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    {isAr ? 'فترة محددة' : 'Single Interval'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setDispatchPeriodMode('all')}
                    className={`py-1.5 px-2 rounded-lg text-[10px] font-black uppercase tracking-wider transition cursor-pointer text-center ${
                      dispatchPeriodMode === 'all'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    {isAr ? 'جميع الفترات' : 'All (1 - 31)'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setDispatchPeriodMode('checkboxes')}
                    className={`py-1.5 px-2 rounded-lg text-[10px] font-black uppercase tracking-wider transition cursor-pointer text-center ${
                      dispatchPeriodMode === 'checkboxes'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    {isAr ? 'تحديد متعدد' : 'Multi-Select'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setDispatchPeriodMode('range')}
                    className={`py-1.5 px-2 rounded-lg text-[10px] font-black uppercase tracking-wider transition cursor-pointer text-center ${
                      dispatchPeriodMode === 'range'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    {isAr ? 'نطاق أيام' : 'Day Range'}
                  </button>
                </div>

                {/* Sub-UI: Single Interval Bracket Buttons (1-4, 5-10, 11-15, 16-20, 21-25, 26-31) */}
                {dispatchPeriodMode === 'bracket' && (
                  <div className="space-y-2 pt-1 animate-scale-in">
                    <p className="text-[10px] text-slate-500 font-bold">
                      {isAr ? 'اختر فترة الفوترة المراد إحالتها للمندوب:' : 'Choose the billing period interval to dispatch:'}
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {DEFAULT_PAYMENT_PERIODS.map(bracket => {
                        const isSelected = dispatchPresetBracket === bracket.id;
                        const matchCount = selectedRecordsList.filter(r => {
                          const matchedClient = clients.find(c => c.id === r.clientId);
                          return matchesBillingPeriodBracket(bracket.id, {
                            dueDate: r.dueDate,
                            paymentDuePeriod: matchedClient?.paymentDuePeriod,
                            paymentDueDayStart: matchedClient?.paymentDueDayStart,
                            paymentDueDayEnd: matchedClient?.paymentDueDayEnd,
                            billingPeriod: r.billingPeriod
                          });
                        }).length;

                        return (
                          <button
                            key={bracket.id}
                            type="button"
                            onClick={() => setDispatchPresetBracket(bracket.id)}
                            className={`p-2 rounded-xl border text-left transition cursor-pointer flex flex-col justify-between ${
                              isSelected
                                ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm ring-2 ring-indigo-300'
                                : 'bg-white border-slate-200 text-slate-800 hover:border-indigo-300 hover:bg-indigo-50/30'
                            }`}
                          >
                            <span className="font-extrabold text-xs block truncate">
                              {isAr ? bracket.nameAr : bracket.nameEn}
                            </span>
                            <div className="flex items-center justify-between mt-1 text-[9px] font-mono">
                              <span className={isSelected ? 'text-indigo-100' : 'text-slate-400'}>
                                {isAr ? `أيام ${bracket.dayStart} - ${bracket.dayEnd}` : `Days ${bracket.dayStart}-${bracket.dayEnd}`}
                              </span>
                              <span className={`px-1.5 py-0.5 rounded-full font-bold ${
                                isSelected ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                              }`}>
                                {matchCount}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Sub-UI: All Periods */}
                {dispatchPeriodMode === 'all' && (
                  <div className="p-3 bg-white rounded-xl border border-indigo-200 text-xs text-slate-700 flex items-center justify-between">
                    <div>
                      <span className="font-bold block text-indigo-900">
                        {isAr ? 'شامل جميع فترات وأيام الشهر (١ - ٣١)' : 'Includes all monthly billing intervals (1st - 31st)'}
                      </span>
                      <span className="text-[10px] text-slate-500">
                        {isAr ? 'سيتم إحالة كافة الفواتير المختارة حالياً في القائمة للمندوب' : 'All currently selected bills will be included in this collector batch'}
                      </span>
                    </div>
                    <span className="font-mono font-black text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-lg border border-indigo-200">
                      {selectedRecordsList.length} {isAr ? 'فاتورة' : 'bills'}
                    </span>
                  </div>
                )}

                {/* Sub-UI: Multi-Interval Checkboxes */}
                {dispatchPeriodMode === 'checkboxes' && (
                  <div className="space-y-2 pt-1 animate-scale-in">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-slate-500 font-bold">
                        {isAr ? 'حدد الفترات المراد شمولها بالدفعة:' : 'Select billing intervals to include in batch:'}
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setDispatchSelectedBrackets(DEFAULT_PAYMENT_PERIODS.map(p => p.id))}
                          className="text-indigo-600 hover:underline font-bold"
                        >
                          {isAr ? 'تحديد الكل' : 'Select All'}
                        </button>
                        <span className="text-slate-300">|</span>
                        <button
                          type="button"
                          onClick={() => setDispatchSelectedBrackets([])}
                          className="text-slate-500 hover:underline font-bold"
                        >
                          {isAr ? 'إلغاء الكل' : 'Clear'}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 bg-white p-2.5 rounded-xl border border-indigo-200/60 max-h-44 overflow-y-auto">
                      {DEFAULT_PAYMENT_PERIODS.map((bracket) => {
                        const isChecked = dispatchSelectedBrackets.includes(bracket.id);
                        const countInBracket = selectedRecordsList.filter(r => {
                          const matchedClient = clients.find(c => c.id === r.clientId);
                          return matchesBillingPeriodBracket(bracket.id, {
                            dueDate: r.dueDate,
                            paymentDuePeriod: matchedClient?.paymentDuePeriod,
                            paymentDueDayStart: matchedClient?.paymentDueDayStart,
                            paymentDueDayEnd: matchedClient?.paymentDueDayEnd,
                            billingPeriod: r.billingPeriod
                          });
                        }).length;

                        return (
                          <label
                            key={bracket.id}
                            className={`flex items-center justify-between p-2 rounded-lg text-xs cursor-pointer transition border ${
                              isChecked ? 'bg-indigo-50/70 border-indigo-200 text-indigo-900 font-bold' : 'border-slate-100 hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setDispatchSelectedBrackets(prev => [...prev, bracket.id]);
                                  } else {
                                    setDispatchSelectedBrackets(prev => prev.filter(id => id !== bracket.id));
                                  }
                                }}
                                className="w-3.5 h-3.5 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
                              />
                              <span className="text-xs">{isAr ? bracket.nameAr : bracket.nameEn}</span>
                            </div>
                            <span className="text-[10px] font-mono text-slate-500 bg-white px-2 py-0.5 rounded border border-slate-200">
                              {countInBracket} {isAr ? 'فاتورة' : 'bills'}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Sub-UI: Range Selector */}
                {dispatchPeriodMode === 'range' && (
                  <div className="space-y-2 pt-1 animate-scale-in">
                    <div className="flex items-center gap-2">
                      <div className="flex-1">
                        <span className="text-[9px] text-slate-500 uppercase font-bold block mb-1">
                          {isAr ? 'من يوم بالشهر:' : 'From Day of Month:'}
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={31}
                          value={dispatchPeriodRangeStart}
                          onChange={(e) => setDispatchPeriodRangeStart(Math.max(1, Math.min(31, parseInt(e.target.value) || 1)))}
                          className="w-full bg-white border border-indigo-200 rounded-xl px-3 py-1.5 font-mono font-bold text-slate-800 text-xs focus:outline-none focus:ring-1 focus:ring-indigo-600"
                        />
                      </div>
                      <span className="text-slate-400 font-bold pt-4">→</span>
                      <div className="flex-1">
                        <span className="text-[9px] text-slate-500 uppercase font-bold block mb-1">
                          {isAr ? 'إلى يوم بالشهر:' : 'To Day of Month:'}
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={31}
                          value={dispatchPeriodRangeEnd}
                          onChange={(e) => setDispatchPeriodRangeEnd(Math.max(1, Math.min(31, parseInt(e.target.value) || 1)))}
                          className="w-full bg-white border border-indigo-200 rounded-xl px-3 py-1.5 font-mono font-bold text-slate-800 text-xs focus:outline-none focus:ring-1 focus:ring-indigo-600"
                        />
                      </div>
                    </div>

                    {/* Quick presets matching the 6 intervals */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="text-[9px] text-slate-400 font-bold uppercase mr-1">
                        {isAr ? 'اختصارات:' : 'Quick Presets:'}
                      </span>
                      {[
                        { label: '1 - 4', start: 1, end: 4 },
                        { label: '5 - 10', start: 5, end: 10 },
                        { label: '11 - 15', start: 11, end: 15 },
                        { label: '16 - 20', start: 16, end: 20 },
                        { label: '21 - 25', start: 21, end: 25 },
                        { label: '26 - 31', start: 26, end: 31 },
                      ].map(preset => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            setDispatchPeriodRangeStart(preset.start);
                            setDispatchPeriodRangeEnd(preset.end);
                          }}
                          className={`px-2 py-0.5 rounded-md text-[9px] font-mono font-bold transition cursor-pointer border ${
                            dispatchPeriodRangeStart === preset.start && dispatchPeriodRangeEnd === preset.end
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-indigo-50 hover:border-indigo-300'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Match Preview Banner */}
                <div className={`p-2.5 rounded-xl border flex items-center justify-between text-xs transition ${
                  recordsToDispatch.length > 0
                    ? 'bg-white border-emerald-300 text-emerald-900'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}>
                  <div className="flex items-center gap-2">
                    {recordsToDispatch.length > 0 ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                    )}
                    <div>
                      <span className="font-bold block">
                        {recordsToDispatch.length > 0
                          ? (isAr 
                              ? `مطابقة ${recordsToDispatch.length} من أصل ${selectedRecordsList.length} فاتورة للإحالة`
                              : `${recordsToDispatch.length} of ${selectedRecordsList.length} bill(s) matched for dispatch`)
                          : (isAr ? 'لا توجد فواتير تطابق الفترات المحددة' : 'No bills match selected period criteria')}
                      </span>
                      <span className="text-[10px] font-mono text-slate-500">
                        {isAr ? 'إجمالي قيمة الدفعة الميدانية:' : 'Total Batch Face Value:'}{' '}
                        <strong className="text-slate-800">{dispatchAmountSum.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED</strong>
                      </span>
                    </div>
                  </div>
                  <span className="text-[10px] font-mono font-black px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                    {recordsToDispatch.length} / {selectedRecordsList.length}
                  </span>
                </div>
              </div>
            </div>

            <p className="text-[10px] text-slate-500 leading-relaxed">
              {isAr
                ? '🔒 ملاحظة: ستبقى الفواتير مسجلة كـ "غير مدفوعة" على النظام لحين تأكيد التحصيل الفعلي في تبويب التسوية.'
                : '🔒 Note: Records will remain UNPAID in database until physical settlement is recorded in the Settlement Desk.'}
            </p>

            <div className="flex gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowDispatchModal(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-xs font-bold uppercase text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={isDispatching || !dispatchCollectorInput.trim() || recordsToDispatch.length === 0}
                onClick={handleConfirmDispatch}
                className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold uppercase cursor-pointer flex items-center justify-center gap-2 shadow-sm"
              >
                {isDispatching ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{isAr ? 'جارِ التعيين...' : 'Saving...'}</span>
                  </>
                ) : (
                  <>
                    <Truck className="w-3.5 h-3.5" />
                    <span>
                      {isAr 
                        ? `تأكيد إحالة ${recordsToDispatch.length} فاتورة` 
                        : `Confirm Dispatch (${recordsToDispatch.length})`}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Document Share Modal */}
      <DocumentShareModal
        isOpen={shareModalConfig.isOpen}
        onClose={() => setShareModalConfig(prev => ({ ...prev, isOpen: false }))}
        title={shareModalConfig.title}
        documentType={shareModalConfig.documentType}
        clientName={shareModalConfig.clientName}
        refCode={shareModalConfig.refCode}
        shareUrl={shareModalConfig.shareUrl}
        language={documentLang}
        elementId="single-voucher-view-target"
      />
    </div>
  );
}
