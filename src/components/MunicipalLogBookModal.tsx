import React, { useState, useRef } from 'react';
import { Client } from '../types';
import WingiLogo from './WingiLogo';
import { 
  Printer, 
  X, 
  FileText, 
  Building, 
  MapPin, 
  Phone, 
  ShieldCheck, 
  Calendar, 
  Download, 
  ExternalLink,
  CheckCircle2,
  Info,
  Search
} from 'lucide-react';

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
  language = 'ar'
}) => {
  const [selectedClientId, setSelectedClientId] = useState<string>(initialClientId || (clients[0]?.id || ''));
  const [clientSearch, setClientSearch] = useState('');
  const [docLanguage, setDocLanguage] = useState<'ar' | 'en' | 'bilingual'>('bilingual');
  const [rowCount, setRowCount] = useState<number>(12);
  const [includeInstructions, setIncludeInstructions] = useState<boolean>(true);
  const printAreaRef = useRef<HTMLDivElement>(null);

  const selectedClient = clients.find(c => c.id === selectedClientId) || clients[0];

  const filteredClients = clients.filter(c => 
    c.name.toLowerCase().includes(clientSearch.toLowerCase()) ||
    (c.nameAr && c.nameAr.toLowerCase().includes(clientSearch.toLowerCase())) ||
    (c.location && c.location.toLowerCase().includes(clientSearch.toLowerCase()))
  );

  const handlePrint = () => {
    window.print();
  };

  const handleOpenInNewTab = () => {
    if (!printAreaRef.current) return;
    const content = printAreaRef.current.innerHTML;
    const win = window.open('', '_blank');
    if (!win) {
      alert('Please allow popups to open the printable document in a new tab.');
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
              margin: 10mm;
            }
            @media print {
              .no-print { display: none !important; }
            }
            body {
              font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
              color: #0f172a;
              background-color: #ffffff;
              padding: 0;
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
        <body class="p-6 bg-slate-100 min-h-screen">
          <div class="max-w-6xl mx-auto mb-6 flex flex-wrap items-center justify-between gap-3 no-print bg-slate-900 text-white p-4 rounded-2xl shadow-xl">
            <div class="flex items-center gap-2">
              <button onclick="if(window.history.length > 1){window.history.back();}else{window.close();}" class="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer flex items-center gap-1.5 transition active:scale-95 border border-slate-700">
                <span>←</span>
                <span>${docLanguage === 'en' ? 'Back' : 'رجوع'}</span>
              </button>
              <button onclick="window.close()" class="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer flex items-center gap-1.5 transition active:scale-95">
                <span>✕</span>
                <span>${docLanguage === 'en' ? 'Close Document' : 'إغلاق المستند'}</span>
              </button>
            </div>
            <div class="text-xs font-black uppercase tracking-wider text-slate-300 hidden md:block">
              🛡️ ${docLanguage === 'en' ? 'Al Ain Municipality Approved Grease Trap Client Log Book' : 'سجل صيانة ومتابعة مصائد الدهون المعتمد (بلدية مدينة العين)'}
            </div>
            <button onclick="window.print()" class="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer flex items-center gap-1.5 transition active:scale-95">
              <span>🖨️</span>
              <span>${docLanguage === 'en' ? 'Print Log Book' : 'طباعة السجل (Print)'}</span>
            </button>
          </div>

          <div class="max-w-6xl mx-auto bg-white p-6 rounded-2xl shadow-xl border border-slate-200 print:shadow-none print:border-none print:p-0">
            ${content}
          </div>

          {/* Floating Sticky Close Button */}
          <div class="no-print fixed bottom-6 right-6 z-50">
            <button onclick="window.close()" class="px-5 py-3 bg-slate-900/90 hover:bg-slate-950 text-white font-black text-xs rounded-2xl shadow-2xl border border-slate-700 flex items-center gap-2 backdrop-blur-md cursor-pointer transition active:scale-95">
              <span>✕</span>
              <span>${docLanguage === 'en' ? 'Close Document' : 'إغلاق المستند'}</span>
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
    win.document.close();
  };

  const isAr = docLanguage === 'ar' || docLanguage === 'bilingual';

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/85 backdrop-blur-md p-2 sm:p-4 overflow-y-auto animate-fade-in print:p-0 print:bg-white print:backdrop-blur-none">
      {/* Custom Print Style Element */}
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

      <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-6xl w-full max-h-[96vh] flex flex-col shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden print:border-none print:shadow-none print:max-w-none print:max-h-none print:rounded-none">
        
        {/* Modal Top Control Bar (Hidden on Print) */}
        <div className="no-print bg-slate-900 text-white px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-emerald-500/20 text-emerald-400 rounded-2xl border border-emerald-500/30">
              <FileText className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-black uppercase tracking-wide">
                  {language === 'ar' ? 'سجل صيانة ومتابعة مصائد الدهون المعتمد (بلدية مدينة العين)' : 'Al Ain Municipality Approved Grease Trap Client Log Book'}
                </h2>
                <span className="text-[9px] bg-emerald-500/20 text-emerald-300 font-mono font-bold px-2 py-0.5 rounded-full border border-emerald-400/30">
                  PRINTABLE LOG BOOK
                </span>
              </div>
              <p className="text-xs text-slate-400">
                {language === 'ar' 
                  ? 'نموذج رسمي مخصص للطباعة وتسليمه للمنشأة لتدوين زيارات الفنيين ومطابقة اشتراطات الرقابة والتفتيش'
                  : 'Official printable log book for client sites to record technician maintenance visits & municipal compliance.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleOpenInNewTab}
              className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-black text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer shadow-sm"
              title="Open full print document in new tab"
            >
              <ExternalLink className="w-4 h-4" />
              <span>{language === 'ar' ? 'فتح في نافذة مستقلة' : 'Open in New Tab'}</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs rounded-xl flex items-center gap-1.5 transition cursor-pointer shadow-md"
            >
              <Printer className="w-4 h-4" />
              <span>{language === 'ar' ? 'طباعة السجل (Print)' : 'Print Log Book'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 bg-rose-900/60 hover:bg-rose-800 border border-rose-700/60 text-rose-200 hover:text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5"
              title="Close Log Book Document"
            >
              <X className="w-4 h-4" />
              <span>{language === 'ar' ? 'إغلاق المستند' : 'Close Document'}</span>
            </button>
          </div>
        </div>

        {/* Options & Client Selector Toolbar (Hidden on Print) */}
        <div className="no-print bg-slate-50 dark:bg-slate-850 border-b border-slate-200 dark:border-slate-700 px-6 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shrink-0 text-xs">
          {/* Client Selection */}
          <div className="flex flex-1 items-center gap-3">
            <span className="font-bold text-slate-700 dark:text-slate-300 shrink-0">
              {language === 'ar' ? 'اختر المنشأة / العميل:' : 'Select Client / Establishment:'}
            </span>
            <div className="relative flex-1 max-w-md">
              <select
                value={selectedClientId}
                onChange={(e) => setSelectedClientId(e.target.value)}
                className="w-full appearance-none bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-xl px-3.5 py-2 pr-8 font-bold shadow-2xs focus:outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
              >
                {clients.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.nameAr ? `(${c.nameAr})` : ''} - {c.location || 'Al Ain'}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Configuration Controls */}
          <div className="flex flex-wrap items-center gap-3">
            {/* Language switch */}
            <div className="flex items-center gap-1.5 bg-slate-200 dark:bg-slate-750 p-1 rounded-xl font-bold">
              <button
                type="button"
                onClick={() => setDocLanguage('bilingual')}
                className={`px-2.5 py-1 rounded-lg text-[11px] transition ${
                  docLanguage === 'bilingual' ? 'bg-white dark:bg-slate-800 text-emerald-600 shadow-2xs font-black' : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {language === 'ar' ? 'عربي / English' : 'Bilingual'}
              </button>
              <button
                type="button"
                onClick={() => setDocLanguage('ar')}
                className={`px-2.5 py-1 rounded-lg text-[11px] transition ${
                  docLanguage === 'ar' ? 'bg-white dark:bg-slate-800 text-emerald-600 shadow-2xs font-black' : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                عربي فقط
              </button>
              <button
                type="button"
                onClick={() => setDocLanguage('en')}
                className={`px-2.5 py-1 rounded-lg text-[11px] transition ${
                  docLanguage === 'en' ? 'bg-white dark:bg-slate-800 text-emerald-600 shadow-2xs font-black' : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                English Only
              </button>
            </div>

            {/* Row count selector */}
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500 font-bold">{language === 'ar' ? 'عدد الأسطر:' : 'Rows:'}</span>
              <select
                value={rowCount}
                onChange={(e) => setRowCount(Number(e.target.value))}
                className="bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg px-2 py-1 font-mono font-bold"
              >
                <option value={8}>8 {language === 'ar' ? 'أسطر' : 'Rows'}</option>
                <option value={12}>12 {language === 'ar' ? 'سطراً' : 'Rows'}</option>
                <option value={16}>16 {language === 'ar' ? 'سطراً' : 'Rows'}</option>
                <option value={20}>20 {language === 'ar' ? 'سطراً' : 'Rows'}</option>
              </select>
            </div>

            {/* Toggle instructions */}
            <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeInstructions}
                onChange={(e) => setIncludeInstructions(e.target.checked)}
                className="rounded text-emerald-600 focus:ring-emerald-500"
              />
              <span>{language === 'ar' ? 'إظهار اشتراطات بلدية العين' : 'Municipality Guidelines'}</span>
            </label>
          </div>
        </div>

        {/* Printable View Area */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-8 bg-slate-100 dark:bg-slate-950">
          <div
            id="municipal-logbook-print-area"
            ref={printAreaRef}
            className="bg-white text-slate-900 p-6 sm:p-8 rounded-2xl shadow-md border border-slate-300 space-y-5 max-w-5xl mx-auto"
            dir={docLanguage === 'en' ? 'ltr' : 'rtl'}
          >
            {/* Header with Dual Branding & Municipality Reference */}
            <div className="border-b-2 border-slate-900 pb-4">
              <div className="flex justify-between items-start gap-4">
                {/* Left / Service Provider side */}
                <div className="flex items-center gap-3">
                  <WingiLogo size="sm" showTagline={false} />
                  <div className="space-y-0.5">
                    <h1 className="text-xs sm:text-sm font-black text-slate-950 uppercase tracking-tight">
                      {docLanguage !== 'en' && 'شركة وينجي لتنظيف مصائد الدهون وإزالة النفايات ذ.م.م - ش.ش.و'}
                      {docLanguage === 'bilingual' && <br />}
                      {docLanguage !== 'ar' && 'WINGI For Grease Traps Cleaning & Wastes Removal L.L.C -S.P.C'}
                    </h1>
                    <p className="text-[9px] font-bold text-emerald-700 uppercase tracking-wider">
                      {docLanguage === 'ar' && 'مقاول معتمد لإدارة النفايات السائلة ومصائد الدهون - بلدية مدينة العين'}
                      {docLanguage === 'en' && 'Approved Liquid Waste & Grease Trap Contractor - Al Ain City Municipality'}
                      {docLanguage === 'bilingual' && 'مقاول معتمد لدى بلدية مدينة العين • Approved Contractor - Al Ain Municipality'}
                    </p>
                    <p className="text-[8.5px] font-mono text-slate-600 font-bold">
                      TRN: 100483928100003 • Commercial Reg / License No: CN-4938210
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-[8.5px] font-mono font-bold text-slate-500 mt-0.5">
                      <span className="text-indigo-600">✉ info@wingico.com</span>
                      <span>•</span>
                      <span className="text-emerald-700">🌐 wingico.com</span>
                      <span>•</span>
                      <span>📞 +971 54 305 6752</span>
                    </div>
                  </div>
                </div>

                {/* Right / Municipality Document Title Badge */}
                <div className="text-center sm:text-end shrink-0 border-2 border-emerald-600 bg-emerald-50 px-3.5 py-2 rounded-xl">
                  <h2 className="text-xs font-black text-emerald-950 uppercase">
                    {docLanguage !== 'en' && 'سجل صيانة ومتابعة مصائد الدهون'}
                    {docLanguage === 'bilingual' && <br />}
                    {docLanguage !== 'ar' && 'Grease Trap Maintenance & Inspection Log Book'}
                  </h2>
                  <p className="text-[8.5px] font-extrabold text-emerald-800 mt-0.5">
                    {docLanguage !== 'en' && 'وفقاً لاشتراطات ومعايير بلدية مدينة العين وقسم الصحة العامة والبيئة'}
                    {docLanguage === 'en' && 'Compliant with Al Ain Municipality Public Health & Environmental Directives'}
                  </p>
                  <p className="text-[8px] font-mono font-bold text-slate-500 mt-0.5">
                    LOG REF: AAM-WNG-{(selectedClient?.id || 'CLIENT').substring(0, 6).toUpperCase()}
                  </p>
                </div>
              </div>
            </div>

            {/* Establishment / Client Details Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-300 text-xs">
              <div className="space-y-0.5">
                <span className="text-[9px] font-black uppercase text-slate-500 block">
                  {docLanguage !== 'en' ? 'اسم المنشأة / العميل:' : 'Establishment Name:'}
                </span>
                <p className="font-extrabold text-slate-950 text-sm">
                  {selectedClient?.name}
                  {selectedClient?.nameAr && <span className="block text-xs font-bold text-emerald-800">{selectedClient.nameAr}</span>}
                </p>
              </div>

              <div className="space-y-0.5">
                <span className="text-[9px] font-black uppercase text-slate-500 block">
                  {docLanguage !== 'en' ? 'الموقع والمنطقة (العين):' : 'Location & Sector (Al Ain):'}
                </span>
                <p className="font-bold text-slate-800">
                  {selectedClient?.location || 'Al Ain City, UAE'}
                </p>
                <p className="text-[9px] text-slate-500 font-mono">
                  {selectedClient?.branchName ? `Branch: ${selectedClient.branchName}` : ''}
                </p>
              </div>

              <div className="space-y-0.5">
                <span className="text-[9px] font-black uppercase text-slate-500 block">
                  {docLanguage !== 'en' ? 'مواصفات مصيدة الدهون:' : 'Grease Trap Specs:'}
                </span>
                <p className="font-bold text-slate-800">
                  {selectedClient?.trapCapacity ? `${selectedClient.trapCapacity} Gallons` : 'Standard 100-250 Gallons'}
                </p>
                <p className="text-[9px] text-slate-500">
                  {docLanguage !== 'en' ? 'نوع الخدمة:' : 'Service Type:'} {selectedClient?.serviceType || 'GTC'}
                </p>
              </div>

              <div className="space-y-0.5">
                <span className="text-[9px] font-black uppercase text-slate-500 block">
                  {docLanguage !== 'en' ? 'دورية وتكرار الصيانة:' : 'Service Frequency:'}
                </span>
                <p className="font-bold text-emerald-800">
                  {selectedClient?.frequency || 'Monthly Routine / شهري'}
                </p>
                <p className="text-[9px] text-slate-500 font-mono">
                  Tel: {selectedClient?.phone || '+971 50 123 4567'}
                </p>
              </div>
            </div>

            {/* Official Inspection & Maintenance Log Table */}
            <div>
              <div className="flex justify-between items-center mb-1.5">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-900 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>{docLanguage !== 'en' ? 'جدول تسجيل زيارات الشفط والصيانة الميدانية' : 'Field Suction & Maintenance Visit Records'}</span>
                </h3>
                <span className="text-[8.5px] text-slate-500 font-bold">
                  {docLanguage !== 'en' ? 'يتم التعبئة والتوقيع يدوياً من قبل الفني ومسؤول المحل عند كل زيارة' : 'Manually filled and signed by technician and store manager on each visit'}
                </span>
              </div>

              <table className="w-full text-[9.5px] border border-slate-400">
                <thead>
                  <tr className="bg-slate-100 text-slate-800 font-black text-center uppercase tracking-tight">
                    <th className="p-1.5 border border-slate-400 w-8">#</th>
                    <th className="p-1.5 border border-slate-400 w-24">
                      {docLanguage !== 'en' && 'تاريخ ووقت الزيارة'}
                      {docLanguage === 'bilingual' && <br />}
                      {docLanguage !== 'ar' && 'Date & Time'}
                    </th>
                    <th className="p-1.5 border border-slate-400 w-24">
                      {docLanguage !== 'en' && 'سمك طبقة الدهون (سم)'}
                      {docLanguage === 'bilingual' && <br />}
                      {docLanguage !== 'ar' && 'Grease Layer (cm)'}
                    </th>
                    <th className="p-1.5 border border-slate-400 w-24">
                      {docLanguage !== 'en' && 'حجم السحب (جالون)'}
                      {docLanguage === 'bilingual' && <br />}
                      {docLanguage !== 'ar' && 'Suction Vol (Gal)'}
                    </th>
                    <th className="p-1.5 border border-slate-400 w-36">
                      {docLanguage !== 'en' && 'حالة التنظيف والكشط'}
                      {docLanguage === 'bilingual' && <br />}
                      {docLanguage !== 'ar' && 'Cleaning / Flushing'}
                    </th>
                    <th className="p-1.5 border border-slate-400 w-32">
                      {docLanguage !== 'en' && 'اسم الفني ورقم الصهريج'}
                      {docLanguage === 'bilingual' && <br />}
                      {docLanguage !== 'ar' && 'Tech Name & Tanker'}
                    </th>
                    <th className="p-1.5 border border-slate-400 w-32">
                      {docLanguage !== 'en' && 'توقيع وختم مسؤول المحل'}
                      {docLanguage === 'bilingual' && <br />}
                      {docLanguage !== 'ar' && 'Manager Signature'}
                    </th>
                    <th className="p-1.5 border border-slate-400 w-32">
                      {docLanguage !== 'en' && 'ملاحظات مفتش البلدية'}
                      {docLanguage === 'bilingual' && <br />}
                      {docLanguage !== 'ar' && 'Municipality Inspector'}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: rowCount }).map((_, index) => (
                    <tr key={index} className="h-9 hover:bg-slate-50 transition">
                      <td className="border border-slate-300 text-center font-mono font-bold text-slate-500">
                        {index + 1}
                      </td>
                      <td className="border border-slate-300 text-center font-mono"></td>
                      <td className="border border-slate-300 text-center font-mono"></td>
                      <td className="border border-slate-300 text-center font-mono"></td>
                      <td className="border border-slate-300 text-center">
                        <div className="flex justify-around items-center text-[7.5px] text-slate-400 px-1">
                          <span>[ ] تنظيف كامل</span>
                          <span>[ ] تسليك</span>
                          <span>[ ] غسيل</span>
                        </div>
                      </td>
                      <td className="border border-slate-300 text-center"></td>
                      <td className="border border-slate-300 text-center"></td>
                      <td className="border border-slate-300 text-center"></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Municipality Directives & Emergency Contacts */}
            {includeInstructions && (
              <div className="bg-amber-50/80 border border-amber-300 p-3 rounded-xl space-y-1 text-[8.5px] text-amber-950">
                <div className="flex items-center gap-1.5 font-black uppercase text-amber-900">
                  <Info className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  <span>
                    {docLanguage !== 'en' 
                      ? 'تعليمات واشتراطات بلدية مدينة العين الخاصة بمصائد الدهون في المنشآت التجارية والغذائية:'
                      : 'Al Ain Municipality Mandatory Directives for Commercial Food & Grease Trap Establishments:'}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-0.5 leading-normal">
                  <p>• {docLanguage !== 'en' ? 'يجب الاحتفاظ بهذا السجل داخل المنشأة وعرضه لمفتشي البلدية والصحة العامة عند كل تفتيش دوري.' : 'Keep this log book on-site at all times for municipal health and environmental audits.'}</p>
                  <p>• {docLanguage !== 'en' ? 'يُحظر تماماً تصريف زيوت القلي المستعملة أو الشحوم في شبكة الصرف الصحي العامة.' : 'Prohibited to discharge cooking oils or fats directly into the public sewer network.'}</p>
                  <p>• {docLanguage !== 'en' ? 'يتم التخلص من الشحوم المسحوبة حصرياً في محطات المعالجة المعتمدة لبلدية العين.' : 'Disposal must strictly occur at certified Al Ain municipal wastewater plants.'}</p>
                  <p>• {docLanguage !== 'en' ? 'طوارئ وعمليات وينجي: info@wingico.com • wingico.com • 971543056752+ • طوارئ بلدية العين: 800555' : 'Wingi Operations: info@wingico.com • wingico.com • +971 54 305 6752 • Al Ain Municipality: 800555'}</p>
                </div>
              </div>
            )}

            {/* Signatures & Stamp Footer */}
            <div className="border-t-2 border-slate-900 pt-3 flex justify-between items-center text-xs">
              <div className="space-y-1">
                <p className="text-[9px] font-black uppercase text-slate-500">
                  {docLanguage !== 'en' ? 'ختم واعتماد شركة وينجي (المقاول المعتمد):' : 'Wingi Authorized Stamp & Certification:'}
                </p>
                <div className="w-36 h-12 border border-dashed border-slate-300 rounded-lg flex items-center justify-center text-[8px] text-slate-400 italic">
                  Official Seal / الختم الرسمي
                </div>
              </div>

              <div className="text-center">
                <p className="text-[9px] font-black uppercase text-slate-500">
                  {docLanguage !== 'en' ? 'الرمز التعريفي والتحقق الذكي:' : 'Verification QR:'}
                </p>
                <div className="w-12 h-12 mx-auto bg-slate-900 p-1 rounded-md text-white flex flex-col items-center justify-center font-mono text-[7px]">
                  <span>QR CODE</span>
                  <span>VERIFIED</span>
                </div>
              </div>

              <div className="space-y-1 text-end">
                <p className="text-[9px] font-black uppercase text-slate-500">
                  {docLanguage !== 'en' ? 'ختم المنشأة ومسؤول المطعم / المنشأة:' : 'Establishment Store Manager Stamp:'}
                </p>
                <div className="w-36 h-12 border border-dashed border-slate-300 rounded-lg flex items-center justify-center text-[8px] text-slate-400 italic">
                  Client Stamp / ختم المنشأة
                </div>
              </div>
            </div>

            {/* Official Contact Strip */}
            <div className="pt-2 text-center border-t border-slate-200 text-[8.5px] font-mono text-slate-500 font-bold flex flex-wrap justify-center items-center gap-3">
              <span className="text-indigo-600">✉ info@wingico.com</span>
              <span>•</span>
              <span className="text-emerald-700">🌐 wingico.com</span>
              <span>•</span>
              <span>📞 +971 54 305 6752</span>
            </div>

          </div>
        </div>

        {/* Modal Bottom Close Bar (no-print) */}
        <div className="p-4 bg-slate-900 border-t border-slate-800 flex items-center justify-between no-print shrink-0">
          <span className="text-xs text-slate-400">
            {language === 'ar' ? 'انتهيت من مراجعة السجل البلدي؟' : 'Finished reviewing Municipal Log Book?'}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer flex items-center gap-2 shadow-lg active:scale-95"
          >
            <X className="w-4 h-4" />
            <span>{language === 'ar' ? '✕ إغلاق المستند والرجوع' : '✕ Close Document & Return'}</span>
          </button>
        </div>

      </div>
    </div>
  );
};

export default MunicipalLogBookModal;
