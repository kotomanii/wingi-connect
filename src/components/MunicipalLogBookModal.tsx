import React, { useState, useRef } from 'react';
import { Client } from '../types';
import WingiLogo from './WingiLogo';
import { WingiInlineLoader } from './WingiLoader';
import ClientLookupInput from './ClientLookupInput';
import {
  Printer,
  X,
  FileText,
  ShieldCheck,
  Info,
  Share2,
  Loader2,
  ExternalLink,
  CheckCircle2,
  ChevronDown,
} from 'lucide-react';
import { DocumentShareModal } from './DocumentShareModal';
import { shareOrDownloadPdf } from '../utils/pdfGenerator';
import { showAppToast } from '../utils/appToast';
import { formatDateTimeDDMMYYYY } from '../utils/dateFormat';

interface MunicipalLogBookModalProps {
  clients: Client[];
  initialClientId?: string;
  onClose: () => void;
  language?: 'en' | 'ar';
}

export const MunicipalLogBookModal: React.FC<MunicipalLogBookModalProps> = ({
  clients,
  initialClientId,
  onClose,
  language = 'ar',
}) => {
  const [selectedClientId, setSelectedClientId] = useState<string>(initialClientId || (clients[0]?.id || ''));
  const [docLanguage, setDocLanguage] = useState<'ar' | 'en' | 'bilingual'>('bilingual');
  const [rowCount, setRowCount] = useState<number>(12);
  const [includeInstructions, setIncludeInstructions] = useState<boolean>(true);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const [shareToast, setShareToast] = useState<string | null>(null);
  const printAreaRef = useRef<HTMLDivElement>(null);

  const selectedClient = clients.find((c) => c.id === selectedClientId) || clients[0];

  const handlePrint = () => {
    window.print();
  };

  const handleShareLogBook = async () => {
    if (isSharing) return;
    setIsSharing(true);
    setShareToast(language === 'ar' ? 'جاري تجهيز ملف PDF للمشاركة...' : 'Preparing PDF log book...');

    try {
      const el = document.getElementById('municipal-logbook-print-area') || printAreaRef.current;
      if (!el) {
        setIsShareModalOpen(true);
        return;
      }
      const clientClean = (selectedClient?.name || 'Client')
        .replace(/[^\w\s\u0600-\u06FF-]/gi, '')
        .trim()
        .replace(/\s+/g, '_');
      const filename = `Wingi_Municipal_LogBook_${clientClean}_${Date.now()}.pdf`;
      const title =
        docLanguage === 'en'
          ? 'Al Ain Municipality Approved Grease Trap Client Log Book'
          : 'سجل صيانة ومتابعة مصائد الدهون المعتمد (بلدية مدينة العين)';

      const res = await shareOrDownloadPdf(el, filename, {
        title,
        text: title,
      });

      if (res.shared) {
        setShareToast(language === 'ar' ? 'تمت مشاركة السجل بنجاح' : 'Log Book shared as PDF');
      } else if (res.downloaded) {
        setShareToast(language === 'ar' ? 'تم تنزيل ملف PDF على جهازك' : 'Log Book downloaded as PDF');
      }
    } catch (err) {
      console.error('Share logbook error:', err);
    } finally {
      setIsSharing(false);
      setTimeout(() => setShareToast(null), 4000);
    }
  };

  const handleOpenInNewTab = () => {
    if (!printAreaRef.current) return;
    const content = printAreaRef.current.innerHTML;
    const win = window.open('', '_blank');
    if (!win) {
      showAppToast('Please allow popups to open the printable document in a new tab.', 'warning');
      return;
    }

    win.document.write(`
      <!DOCTYPE html>
      <html dir="${docLanguage === 'en' ? 'ltr' : 'rtl'}" lang="${docLanguage === 'en' ? 'en' : 'ar'}">
        <head>
          <meta charset="utf-8" />
          <title>Al-Ain-Municipality-Grease-Trap-Log-Book-${selectedClient?.name || 'Wingi'}</title>
          <script src="https://cdn.tailwindcss.com"></script>
          <style>
            @page {
              size: A4 landscape;
              margin: 8mm;
            }
            @media print {
              .no-print { display: none !important; }
            }
            body {
              font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
              color: #0f172a;
              background-color: #f8fafc;
              margin: 0;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }
            table {
              border-collapse: collapse;
              width: 100%;
            }
            th, td {
              border: 1px solid #94a3b8;
            }
          </style>
        </head>
        <body class="p-6 min-h-screen">
          <div class="max-w-6xl mx-auto mb-5 flex flex-wrap items-center justify-between gap-3 no-print bg-white border border-slate-200 p-4 rounded-2xl shadow-sm">
            <div class="flex items-center gap-2">
              <button onclick="window.close()" class="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs rounded-xl cursor-pointer transition">
                ${docLanguage === 'en' ? 'Close' : 'إغلاق'}
              </button>
              <span class="text-sm font-bold text-slate-900 hidden sm:inline">
                ${docLanguage === 'en' ? 'Al Ain Municipality Grease Trap Log Book' : 'سجل بلدية مدينة العين لمصائد الدهون'}
              </span>
            </div>
            <div class="flex items-center gap-2">
              <button onclick="window.print()" class="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl cursor-pointer transition">
                ${docLanguage === 'en' ? 'Print / Save PDF' : 'طباعة / حفظ PDF'}
              </button>
            </div>
          </div>

          <div class="max-w-6xl mx-auto bg-white p-6 rounded-2xl border border-slate-200 shadow-sm print:shadow-none print:border-none print:p-0">
            ${content}
          </div>

          <script>
            window.addEventListener('keydown', function(e) {
              if (e.key === 'Escape') window.close();
            });
          </script>
        </body>
      </html>
    `);
    win.document.close();
  };

  const isDarkModeActive =
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark');

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-2 sm:p-4 overflow-y-auto animate-fade-in print:p-0 print:bg-white">
      <style>{`
        @media print {
          body * {
            visibility: hidden;
          }
          #municipal-logbook-print-area, #municipal-logbook-print-area * {
            visibility: visible;
          }
          #municipal-logbook-print-area {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            margin: 0;
            padding: 0;
            background: white !important;
            border: none !important;
            box-shadow: none !important;
          }
          .no-print {
            display: none !important;
          }
          @page {
            size: A4 landscape;
            margin: 8mm;
          }
        }
      `}</style>

      <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-6xl w-full max-h-[95vh] flex flex-col shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden print:border-none print:shadow-none print:max-w-none print:max-h-none print:rounded-none">
        {/* Clean Single Top Bar (Hidden on Print) */}
        <div className="no-print bg-white dark:bg-slate-900 px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 rounded-xl shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
                {language === 'ar'
                  ? 'سجل بلدية العين المعتمد للمنشآت'
                  : 'Municipal Site Maintenance Log Book'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {language === 'ar'
                  ? 'اختر المنشأة ثم اطبع السجل أو احفظه كملف PDF لتسليمه للموقع'
                  : 'Pick a site, adjust options, and print or share the compliance sheet'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handlePrint}
              className="min-h-[42px] px-4 py-2 bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-500 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <Printer className="w-4 h-4" />
              <span>{language === 'ar' ? 'طباعة' : 'Print'}</span>
            </button>

            <div className="inline-flex rounded-xl overflow-hidden border border-emerald-600 dark:border-emerald-700">
              <button
                type="button"
                onClick={handleShareLogBook}
                disabled={isSharing}
                className="min-h-[42px] px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              >
                {isSharing ? (
                  <WingiInlineLoader className="w-5 h-5" />
                ) : (
                  <Share2 className="w-4 h-4" />
                )}
                <span>{isSharing ? (language === 'ar' ? 'جاري التحضير...' : 'Preparing...') : (language === 'ar' ? 'مشاركة / PDF' : 'Share PDF')}</span>
              </button>
              <button
                type="button"
                onClick={() => setIsShareModalOpen(true)}
                className="min-h-[42px] px-2.5 py-2 bg-emerald-700 hover:bg-emerald-600 text-white text-xs transition flex items-center cursor-pointer border-l rtl:border-l-0 rtl:border-r border-emerald-500/40"
                title={language === 'ar' ? 'خيارات مشاركة إضافية' : 'More share options'}
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={handleOpenInNewTab}
              className="min-h-[42px] px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 font-semibold text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-4 h-4" />
              <span>{language === 'ar' ? 'نافذة جديدة' : 'New Tab'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] min-w-[42px] p-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-xl transition cursor-pointer flex items-center justify-center"
              aria-label="Close Log Book"
              title={language === 'ar' ? 'إغلاق' : 'Close'}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Share Toast Banner */}
        {shareToast && (
          <div className="no-print mx-5 mt-3 p-3 bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 rounded-xl text-emerald-800 dark:text-emerald-200 text-xs font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{shareToast}</span>
          </div>
        )}

        {/* Clean 1-Row Setup Bar: Searchable Client Picker + Simple Options */}
        <div className="no-print bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 px-5 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shrink-0">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 flex-1 max-w-lg">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 shrink-0">
              {language === 'ar' ? 'المنشأة:' : 'Client Site:'}
            </span>
            <div className="flex-1">
              <ClientLookupInput
                clients={clients}
                value={selectedClientId}
                onChange={setSelectedClientId}
                language={language}
                variant={isDarkModeActive ? 'dark' : 'light'}
                inputClassName="w-full min-h-[42px] pl-9 pr-14 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Sheet Language Switch */}
            <div className="inline-flex items-center gap-1 bg-slate-200/70 dark:bg-slate-800 p-1 rounded-xl">
              {([
                { id: 'bilingual', label: language === 'ar' ? 'ثنائي اللغة' : 'Bilingual' },
                { id: 'ar', label: 'العربية' },
                { id: 'en', label: 'English' },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDocLanguage(opt.id)}
                  className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                    docLanguage === opt.id
                      ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Row Count Quick Buttons */}
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {language === 'ar' ? 'الأسطر:' : 'Rows:'}
              </span>
              <div className="inline-flex items-center gap-1 bg-slate-200/70 dark:bg-slate-800 p-1 rounded-xl">
                {[8, 12, 16, 20].map((num) => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => setRowCount(num)}
                    className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-mono font-semibold transition cursor-pointer tabular-nums ${
                      rowCount === num
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {num}
                  </button>
                ))}
              </div>
            </div>

            {/* Municipality Guidelines Toggle */}
            <label className="min-h-[40px] px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeInstructions}
                onChange={(e) => setIncludeInstructions(e.target.checked)}
                className="w-4 h-4 accent-emerald-600 rounded"
              />
              <span>{language === 'ar' ? 'إرشادات البلدية' : 'Municipality Rules'}</span>
            </label>
          </div>
        </div>

        {/* Printable Document Preview Area */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-100 dark:bg-slate-950">
          <div
            id="municipal-logbook-print-area"
            ref={printAreaRef}
            className="bg-white text-slate-900 p-5 sm:p-8 rounded-2xl border border-slate-300 shadow-xs space-y-5 max-w-5xl mx-auto"
            dir={docLanguage === 'en' ? 'ltr' : 'rtl'}
          >
            {/* Header with Dual Branding & Municipality Reference */}
            <div className="border-b-2 border-slate-900 pb-4">
              <div className="flex flex-col sm:flex-row justify-between items-start gap-4">
                <div className="flex items-center gap-3.5">
                  <WingiLogo size="sm" showTagline={false} />
                  <div className="space-y-1">
                    <h1 className="text-xs sm:text-sm font-bold text-slate-950">
                      {docLanguage !== 'en' && 'شركة وينجي لتنظيف مصائد الدهون وإزالة النفايات ذ.م.م - ش.ش.و'}
                      {docLanguage === 'bilingual' && <br />}
                      {docLanguage !== 'ar' && 'WINGI For Grease Traps Cleaning & Wastes Removal L.L.C - S.P.C'}
                    </h1>
                    <p className="text-[11px] font-semibold text-emerald-700">
                      {docLanguage === 'ar' && 'مقاول معتمد لإدارة النفايات السائلة ومصائد الدهون - بلدية مدينة العين'}
                      {docLanguage === 'en' && 'Approved Liquid Waste & Grease Trap Contractor - Al Ain City Municipality'}
                      {docLanguage === 'bilingual' && 'مقاول معتمد لدى بلدية مدينة العين · Approved Contractor - Al Ain Municipality'}
                    </p>
                    <p className="text-[10px] font-mono text-slate-600">
                      TRN: 100483928100003 · License: CN-4938210 · info@wingico.com · +971 54 305 6752
                    </p>
                  </div>
                </div>

                {/* Municipality Document Box */}
                <div className="text-start sm:text-end shrink-0 border-2 border-emerald-700 bg-emerald-50/70 px-4 py-2.5 rounded-xl">
                  <h2 className="text-xs sm:text-sm font-bold text-emerald-950">
                    {docLanguage !== 'en' && 'سجل صيانة ومتابعة مصائد الدهون'}
                    {docLanguage === 'bilingual' && <br />}
                    {docLanguage !== 'ar' && 'Grease Trap Maintenance & Inspection Log Book'}
                  </h2>
                  <p className="text-[10px] font-semibold text-emerald-800 mt-0.5">
                    {docLanguage !== 'en' && 'وفقاً لاشتراطات بلدية مدينة العين وقسم الصحة العامة والبيئة'}
                    {docLanguage === 'en' && 'Compliant with Al Ain Municipality Public Health & Environmental Directives'}
                  </p>
                  <p className="text-[10px] font-mono text-slate-600 mt-1 tabular-nums">
                    REF: AAM-WNG-{(selectedClient?.id || 'CLIENT').substring(0, 6).toUpperCase()} · {formatDateTimeDDMMYYYY(new Date())}
                  </p>
                </div>
              </div>
            </div>

            {/* Establishment / Client Details Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 p-4 rounded-xl border border-slate-300 text-xs">
              <div className="space-y-0.5">
                <span className="text-[10px] font-bold text-slate-500 block">
                  {docLanguage !== 'en' ? 'اسم المنشأة / العميل' : 'Establishment Name'}
                </span>
                <p className="font-bold text-slate-950 text-sm">
                  {selectedClient?.name || '—'}
                  {selectedClient?.nameAr && (
                    <span className="block text-xs font-semibold text-emerald-800">{selectedClient.nameAr}</span>
                  )}
                </p>
              </div>

              <div className="space-y-0.5">
                <span className="text-[10px] font-bold text-slate-500 block">
                  {docLanguage !== 'en' ? 'الموقع والفرع' : 'Location & Branch'}
                </span>
                <p className="font-semibold text-slate-800">
                  {selectedClient?.location || 'Al Ain City, UAE'}
                </p>
                {selectedClient?.branchName && (
                  <p className="text-[11px] text-slate-600">{selectedClient.branchName}</p>
                )}
              </div>

              <div className="space-y-0.5">
                <span className="text-[10px] font-bold text-slate-500 block">
                  {docLanguage !== 'en' ? 'سعة ونوع المصيدة' : 'Grease Trap Specs'}
                </span>
                <p className="font-semibold text-slate-800">
                  {selectedClient?.trapCapacity ? `${selectedClient.trapCapacity} Gallons` : 'Standard 100–250 Gal'}
                </p>
                <p className="text-[11px] text-slate-600">
                  {selectedClient?.serviceType || 'GTC'}
                </p>
              </div>

              <div className="space-y-0.5">
                <span className="text-[10px] font-bold text-slate-500 block">
                  {docLanguage !== 'en' ? 'دورية الصيانة والهاتف' : 'Frequency & Phone'}
                </span>
                <p className="font-semibold text-emerald-800">
                  {selectedClient?.frequency || 'Monthly Routine'}
                </p>
                <p className="text-[11px] text-slate-600 font-mono">
                  {selectedClient?.phone || '+971 54 305 6752'}
                </p>
              </div>
            </div>

            {/* Official Inspection & Maintenance Log Table */}
            <div>
              <div className="flex flex-wrap justify-between items-center gap-2 mb-2">
                <h3 className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>
                    {docLanguage !== 'en'
                      ? 'جدول تسجيل زيارات الشفط والصيانة الميدانية'
                      : 'Technician Service & Maintenance Records'}
                  </span>
                </h3>
                <span className="text-[11px] text-slate-500">
                  {docLanguage !== 'en'
                    ? 'يتم التعبئة والتوقيع يدوياً من قبل الفني ومسؤول المنشأة عند كل زيارة'
                    : 'Completed and signed on-site by the technician and site manager after each visit'}
                </span>
              </div>

              <table className="w-full text-[10px] border border-slate-400">
                <thead>
                  <tr className="bg-slate-100 text-slate-900 font-bold text-center">
                    <th className="p-2 border border-slate-400 w-8">#</th>
                    <th className="p-2 border border-slate-400 w-28">
                      {docLanguage !== 'en' && 'تاريخ ووقت الزيارة'}
                      {docLanguage === 'bilingual' && <br />}
                      {docLanguage !== 'ar' && 'Date & Time'}
                      <br />
                      <span className="text-[8.5px] font-mono font-normal text-slate-500">DD-MM-YYYY HH:MM</span>
                    </th>
                    <th className="p-2 border border-slate-400 w-24">
                      {docLanguage !== 'en' && 'سمك الدهون (سم)'}
                      {docLanguage === 'bilingual' && <br />}
                      {docLanguage !== 'ar' && 'Grease (cm)'}
                    </th>
                    <th className="p-2 border border-slate-400 w-24">
                      {docLanguage !== 'en' && 'حجم السحب (جالون)'}
                      {docLanguage === 'bilingual' && <br />}
                      {docLanguage !== 'ar' && 'Volume (Gal)'}
                    </th>
                    <th className="p-2 border border-slate-400 w-36">
                      {docLanguage !== 'en' && 'العمل المنفذ'}
                      {docLanguage === 'bilingual' && <br />}
                      {docLanguage !== 'ar' && 'Work Performed'}
                    </th>
                    <th className="p-2 border border-slate-400 w-32">
                      {docLanguage !== 'en' && 'اسم الفني والصهريج'}
                      {docLanguage === 'bilingual' && <br />}
                      {docLanguage !== 'ar' && 'Technician & Tanker'}
                    </th>
                    <th className="p-2 border border-slate-400 w-32">
                      {docLanguage !== 'en' && 'توقيع مسؤول المنشأة'}
                      {docLanguage === 'bilingual' && <br />}
                      {docLanguage !== 'ar' && 'Manager Signature'}
                    </th>
                    <th className="p-2 border border-slate-400 w-32">
                      {docLanguage !== 'en' && 'ملاحظات مفتش البلدية'}
                      {docLanguage === 'bilingual' && <br />}
                      {docLanguage !== 'ar' && 'Inspector Notes'}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: rowCount }).map((_, index) => (
                    <tr key={index} className="h-10">
                      <td className="border border-slate-300 text-center font-mono font-semibold text-slate-600 tabular-nums">
                        {index + 1}
                      </td>
                      <td className="border border-slate-300"></td>
                      <td className="border border-slate-300"></td>
                      <td className="border border-slate-300"></td>
                      <td className="border border-slate-300 text-center">
                        <div className="flex justify-around items-center text-[8.5px] text-slate-500 px-1">
                          <span>[ ] {docLanguage === 'en' ? 'Clean' : 'تنظيف'}</span>
                          <span>[ ] {docLanguage === 'en' ? 'Flush' : 'تسليك'}</span>
                          <span>[ ] {docLanguage === 'en' ? 'Wash' : 'غسيل'}</span>
                        </div>
                      </td>
                      <td className="border border-slate-300"></td>
                      <td className="border border-slate-300"></td>
                      <td className="border border-slate-300"></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Municipality Directives */}
            {includeInstructions && (
              <div className="bg-amber-50/70 border border-amber-300 p-3.5 rounded-xl space-y-1.5 text-[10px] text-amber-950">
                <div className="flex items-center gap-1.5 font-bold text-amber-900">
                  <Info className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>
                    {docLanguage !== 'en'
                      ? 'اشتراطات بلدية مدينة العين لمصائد الدهون في المنشآت الغذائية والتجارية:'
                      : 'Al Ain Municipality Directives for Commercial Kitchen & Grease Trap Sites:'}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 leading-relaxed">
                  <p>· {docLanguage !== 'en' ? 'يجب حفظ هذا السجل داخل المنشأة وتقديمه لمفتشي البلدية عند الطلب.' : 'Keep this log book on-site for municipal health and environmental inspections.'}</p>
                  <p>· {docLanguage !== 'en' ? 'يُمنع تصريف زيوت القلي أو الشحوم في شبكة الصرف الصحي العامة.' : 'Never discharge used cooking oil or grease into public sewer lines.'}</p>
                  <p>· {docLanguage !== 'en' ? 'يتم تفريغ الشحوم المسحوبة في محطات المعالجة المعتمدة لبلدية العين فقط.' : 'Extracted waste is disposed of strictly at approved Al Ain municipal treatment plants.'}</p>
                  <p>· {docLanguage !== 'en' ? 'عمليات وينجي: +971 54 305 6752 · طوارئ بلدية العين: 800555' : 'Wingi Operations: +971 54 305 6752 · Al Ain Municipality: 800555'}</p>
                </div>
              </div>
            )}

            {/* Signatures & Stamps Footer */}
            <div className="border-t-2 border-slate-900 pt-4 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold text-slate-600">
                  {docLanguage !== 'en' ? 'ختم واعتماد شركة وينجي (المقاول المعتمد)' : 'Wingi Authorized Stamp'}
                </p>
                <div className="w-48 h-14 border border-dashed border-slate-400 rounded-xl flex items-center justify-center text-[10px] text-slate-400">
                  {docLanguage !== 'en' ? 'الختم الرسمي' : 'Official Seal'}
                </div>
              </div>

              <div className="space-y-1.5 sm:text-end sm:flex sm:flex-col sm:items-end">
                <p className="text-[11px] font-bold text-slate-600">
                  {docLanguage !== 'en' ? 'ختم وتوقيع المنشأة / مسؤول الموقع' : 'Establishment Stamp & Manager Signature'}
                </p>
                <div className="w-48 h-14 border border-dashed border-slate-400 rounded-xl flex items-center justify-center text-[10px] text-slate-400">
                  {docLanguage !== 'en' ? 'ختم المنشأة' : 'Client Stamp'}
                </div>
              </div>
            </div>

            <div className="pt-2 text-center border-t border-slate-200 text-[10px] font-mono text-slate-500">
              info@wingico.com · wingico.com · +971 54 305 6752
            </div>
          </div>
        </div>
      </div>

      {/* Interactive Document Share Modal */}
      <DocumentShareModal
        isOpen={isShareModalOpen}
        onClose={() => setIsShareModalOpen(false)}
        title={
          docLanguage === 'en'
            ? 'Al Ain Municipality Approved Grease Trap Client Log Book'
            : 'سجل صيانة ومتابعة مصائد الدهون المعتمد (بلدية مدينة العين)'
        }
        documentType="logbook"
        clientName={selectedClient?.name || 'Client'}
        refCode={`MUNI-LOG-${selectedClient?.id || 'WG'}`}
        shareUrl={typeof window !== 'undefined' ? window.location.href : 'https://wingico.com'}
        language={language}
        elementId="municipal-logbook-print-area"
        onTriggerPdf={handlePrint}
      />
    </div>
  );
};

export default MunicipalLogBookModal;
