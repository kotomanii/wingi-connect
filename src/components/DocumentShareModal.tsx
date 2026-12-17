import React, { useState } from 'react';
import { WingiInlineLoader } from './WingiLoader';
import { 
  X, 
  Share2, 
  Download, 
  Check, 
  ExternalLink, 
  Printer, 
  Cloud, 
  FileCheck, 
  CheckCircle2,
  AlertCircle,
  FolderDown,
  Smartphone,
  Send,
  Loader2
} from 'lucide-react';
import { generateElementPdfBlob, shareOrDownloadPdf, triggerBlobDownload } from '../utils/pdfGenerator';

export interface DocumentShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  documentType: 'certificate' | 'invoice' | 'statement' | 'logbook' | 'contract' | 'manifest';
  clientName?: string;
  refCode?: string;
  shareUrl?: string;
  language?: 'en' | 'ar';
  elementId?: string;
  onTriggerPdf?: () => Promise<File | null | void> | void;
}

export const DocumentShareModal: React.FC<DocumentShareModalProps> = ({
  isOpen,
  onClose,
  title,
  documentType,
  clientName = 'Client',
  refCode,
  shareUrl,
  language = 'en',
  elementId,
  onTriggerPdf
}) => {
  const [isGenerating, setIsGenerating] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'info' | 'error'; text: string } | null>(null);
  const [showDriveInstructions, setShowDriveInstructions] = useState(false);

  if (!isOpen) return null;

  const isAr = language === 'ar';
  const cleanTitle = title.replace(/[^\w\s\u0600-\u06FF-]/gi, '').trim().replace(/\s+/g, '_');
  const cleanClient = clientName.replace(/[^\w\s\u0600-\u06FF-]/gi, '').trim().replace(/\s+/g, '_');
  const pdfFilename = `Wingi_${cleanTitle}_${cleanClient}_${refCode || Date.now()}.pdf`;

  // Helper to find the active document DOM element to generate PDF from
  const getDocumentElement = (): HTMLElement | null => {
    if (elementId) {
      const el = document.getElementById(elementId);
      if (el) return el;
    }

    const knownIds = [
      'official-compliance-certificate-sheet',
      'printable-tax-invoice-sheet',
      'printable-client-statement-sheet',
      'municipal-logbook-print-area',
      'single-voucher-view-target',
      'printable-sla-contract-sheet',
      'printable-archive-sheet'
    ];

    for (const id of knownIds) {
      const el = document.getElementById(id);
      if (el) return el;
    }

    return null;
  };

  // Generate the actual PDF Blob and File objects
  const getPdfData = async (): Promise<{ blob: Blob; file: File; blobUrl: string } | null> => {
    // If a custom PDF generator was supplied
    if (onTriggerPdf) {
      try {
        const res = await onTriggerPdf();
        if (res instanceof File) {
          const blobUrl = URL.createObjectURL(res);
          return { blob: res, file: res, blobUrl };
        }
      } catch (e) {
        console.warn('Custom onTriggerPdf error:', e);
      }
    }

    const docElem = getDocumentElement();
    if (docElem) {
      return await generateElementPdfBlob(docElem, pdfFilename);
    }

    // Fallback: trigger standard browser print dialog
    window.print();
    return null;
  };

  // 1. Direct Save as PDF to Location / Computer / Device
  const handleSavePdfToDevice = async () => {
    setIsGenerating(true);
    setStatusMessage({
      type: 'info',
      text: isAr ? 'جاري إنشاء وحفظ ملف الـ PDF في جهازك...' : 'Generating and saving PDF file to your device...'
    });

    try {
      const data = await getPdfData();
      if (data) {
        triggerBlobDownload(data.blob, pdfFilename);
        setStatusMessage({
          type: 'success',
          text: isAr ? 'تم حفظ ملف الـ PDF بنجاح في جهازك!' : 'PDF file successfully saved to your device!'
        });
      } else {
        window.print();
      }
    } catch (err) {
      console.error('Error saving PDF:', err);
      setStatusMessage({
        type: 'error',
        text: isAr ? 'تعذر الحفظ التلقائي، تم فتح نافذة الطباعة لاختيار Save as PDF' : 'Print dialog opened. Select "Save as PDF".'
      });
      window.print();
    } finally {
      setIsGenerating(false);
    }
  };

  /**
   * 2. Share PDF File directly to apps (WhatsApp, Drive, Save to Files, Gmail)
   * Implements the Web Share API:
   * When clicked, checks if 'navigator.share' is supported.
   * If so, shares the generated blob as a file.
   * If not supported, falls back to a standard download link.
   */
  const handleSharePdfToApps = async () => {
    setIsGenerating(true);
    setStatusMessage({
      type: 'info',
      text: isAr ? 'جاري تحضير ملف الـ PDF للمشاركة في التطبيقات...' : 'Preparing PDF file for app sharing...'
    });

    try {
      const docElem = getDocumentElement();
      if (!docElem && onTriggerPdf) {
        const customData = await getPdfData();
        if (customData) {
          const isShareSupported = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
          const canShareFiles = isShareSupported && typeof navigator.canShare === 'function' && navigator.canShare({ files: [customData.file] });
          if (canShareFiles) {
            await navigator.share({
              files: [customData.file],
              title: pdfFilename,
              text: isAr ? `مستند معتمد من وينجي: ${title}` : `Wingi Official Document: ${title}`
            });
            setStatusMessage({
              type: 'success',
              text: isAr ? 'تمت مشاركة وحفظ ملف الـ PDF بنجاح!' : 'PDF document shared successfully!'
            });
            return;
          } else {
            triggerBlobDownload(customData.blob, pdfFilename);
            setStatusMessage({
              type: 'success',
              text: isAr ? 'تم تنزيل ملف الـ PDF عبر رابط التنزيل' : 'PDF document downloaded via fallback download link'
            });
            return;
          }
        }
      }

      if (docElem) {
        const res = await shareOrDownloadPdf(docElem, pdfFilename, {
          title: pdfFilename,
          text: isAr ? `مستند معتمد من وينجي: ${title}` : `Wingi Official Document: ${title}`
        });

        if (res.shared) {
          setStatusMessage({
            type: 'success',
            text: isAr ? 'تمت مشاركة وحفظ ملف الـ PDF بنجاح!' : 'PDF document shared successfully!'
          });
        } else if (res.downloaded) {
          setStatusMessage({
            type: 'success',
            text: isAr 
              ? 'تم تنزيل ملف الـ PDF في جهازك. يمكنك الآن إرساله أو رفعه في التطبيق المطلوب.' 
              : 'PDF saved to your downloads. You can now send or upload it to your desired app.'
          });
        }
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.error('App share error:', err);
        setStatusMessage({
          type: 'error',
          text: isAr ? 'تم فتح نافذة الطباعة لحفظ المستند بصيغة PDF' : 'Save as PDF via the print dialog.'
        });
      }
    } finally {
      setIsGenerating(false);
    }
  };

  // 3. Save PDF to Google Drive
  const handleSaveToGoogleDrive = async () => {
    setIsGenerating(true);
    setShowDriveInstructions(true);
    setStatusMessage({
      type: 'info',
      text: isAr ? 'جاري حفظ ملف الـ PDF وفتح Google Drive...' : 'Saving PDF document and opening Google Drive...'
    });

    try {
      const data = await getPdfData();

      // If mobile / OS allows direct sharing file to Google Drive app
      if (data && typeof navigator !== 'undefined' && navigator.share && navigator.canShare && navigator.canShare({ files: [data.file] })) {
        try {
          await navigator.share({
            files: [data.file],
            title: pdfFilename,
            text: isAr ? `حفظ مستند وينجي في جوجل درايف: ${title}` : `Save Wingi Document to Drive: ${title}`
          });
          setStatusMessage({
            type: 'success',
            text: isAr ? 'تم حفظ ملف الـ PDF في جوجل درايف!' : 'PDF saved to Google Drive!'
          });
          return;
        } catch (e: any) {
          if (e?.name === 'AbortError') return;
        }
      }

      // If navigator.share not supported, fall back to standard download link and open Drive
      if (data) {
        triggerBlobDownload(data.blob, pdfFilename);
      }

      // Open Google Drive upload tab
      setTimeout(() => {
        window.open('https://drive.google.com/drive/u/0/my-drive', '_blank', 'noopener,noreferrer');
      }, 1000);

      setStatusMessage({
        type: 'success',
        text: isAr 
          ? 'تم تنزيل ملف الـ PDF! يرجى سحب الملف إلى نافذة Google Drive التي فُتحت أمامك.' 
          : 'PDF downloaded! Simply drop the file into the Google Drive window.'
      });
    } catch (err) {
      console.error('Drive save error:', err);
    } finally {
      setIsGenerating(false);
    }
  };

  // 4. Share PDF Document to WhatsApp
  const handleSharePdfToWhatsApp = async () => {
    setIsGenerating(true);
    setStatusMessage({
      type: 'info',
      text: isAr ? 'جاري تحضير ملف الـ PDF لإرساله في واتساب...' : 'Preparing PDF file for WhatsApp...'
    });

    try {
      const data = await getPdfData();

      // If native file share is supported (Mobile / Tablet / modern OS)
      if (data && typeof navigator !== 'undefined' && navigator.share && navigator.canShare && navigator.canShare({ files: [data.file] })) {
        await navigator.share({
          files: [data.file],
          title: pdfFilename,
          text: isAr ? `مستند معتمد من وينجي: ${title} (${clientName})` : `Wingi Official Document: ${title} (${clientName})`
        });
        setStatusMessage({
          type: 'success',
          text: isAr ? 'تم إرسال ملف الـ PDF عبر واتساب!' : 'PDF sent via WhatsApp!'
        });
        return;
      }

      // If navigator.share not supported: download file via fallback link and open WhatsApp Web
      if (data) {
        triggerBlobDownload(data.blob, pdfFilename);
      }

      const messageText = isAr
        ? `🛡️ *وينجي - وثيقة رسمية معتمدة*\n• *نوع المستند:* ${title}\n• *الجهة / العميل:* ${clientName}\n${refCode ? `• *رقم المرجع:* ${refCode}\n` : ''}\nتم حفظ ملف الـ PDF على الجهاز لإرفاقه في المحادثة.`
        : `🛡️ *WINGI Official Verified Document*\n• *Document:* ${title}\n• *Client:* ${clientName}\n${refCode ? `• *Reference:* ${refCode}\n` : ''}\nPDF document saved on device to attach.`;

      const waUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(messageText)}`;
      window.open(waUrl, '_blank', 'noopener,noreferrer');

      setStatusMessage({
        type: 'success',
        text: isAr 
          ? 'تم تنزيل ملف الـ PDF وفُتح واتساب! يرجى إرفاق الملف في المحادثة.' 
          : 'PDF downloaded and WhatsApp opened. Please attach the downloaded PDF file in your chat.'
      });
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.error('WhatsApp share error:', err);
      }
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 no-print animate-fade-in font-sans">
      <div 
        className="w-full max-w-xl bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden shadow-2xl flex flex-col text-slate-100 animate-scale-in"
        dir={isAr ? 'rtl' : 'ltr'}
      >
        {/* Modal Header */}
        <div className="px-6 py-4 bg-slate-950 text-white flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 shrink-0">
              <FolderDown className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-extrabold text-white">
                  {isAr ? 'حفظ ومشاركة المستند كملف PDF' : 'Save & Share Document as PDF'}
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[9px] font-mono font-black bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  PDF FILE
                </span>
              </div>
              <p className="text-[11px] text-slate-400 font-medium truncate max-w-xs sm:max-w-md mt-0.5">
                {title} • {clientName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Status Notification Banner */}
        {statusMessage && (
          <div className={`px-6 py-3 text-xs font-bold flex items-center gap-2.5 transition animate-fade-in ${
            statusMessage.type === 'success' ? 'bg-emerald-500/20 text-emerald-300 border-b border-emerald-500/30' :
            statusMessage.type === 'error' ? 'bg-rose-500/20 text-rose-300 border-b border-rose-500/30' :
            'bg-indigo-500/20 text-indigo-300 border-b border-indigo-500/30'
          }`}>
            {statusMessage.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /> :
             statusMessage.type === 'error' ? <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" /> :
             <WingiInlineLoader className="w-5 h-5" />}
            <span>{statusMessage.text}</span>
          </div>
        )}

        {/* Modal Body */}
        <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto text-left rtl:text-right">
          
          {/* Hero Action: Save Directly as PDF */}
          <div className="bg-gradient-to-r from-emerald-950/60 via-slate-900 to-indigo-950/60 p-4 rounded-2xl border border-emerald-500/30 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-emerald-500 text-slate-950 rounded-xl font-bold shadow-md">
                  <Download className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-xs font-black text-white uppercase tracking-wider">
                    {isAr ? 'حفظ ملف المستند بصيغة PDF في جهازك' : 'Save PDF Document File to Device / Location'}
                  </h4>
                  <p className="text-[11px] text-slate-300">
                    {isAr 
                      ? 'تنزيل وحفظ المستند مباشرة كملف PDF رسمي عالي الدقة في المجلد أو الموقع الذي تحدده' 
                      : 'Download and save official certified high-res PDF file directly to your chosen folder or device.'}
                  </p>
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={isGenerating}
              onClick={handleSavePdfToDevice}
              className="w-full py-3 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-black text-xs uppercase tracking-wider rounded-xl transition cursor-pointer flex items-center justify-center gap-2 shadow-lg active:scale-98"
            >
              {isGenerating ? (
                <>
                  <WingiInlineLoader className="w-5 h-5" />
                  <span>{isAr ? 'جاري تجهيز وحفظ ملف الـ PDF...' : 'Generating & Saving PDF File...'}</span>
                </>
              ) : (
                <>
                  <FolderDown className="w-4 h-4" />
                  <span>{isAr ? 'حفظ كملف PDF في الموقع المحدد' : 'Save as PDF to Location'}</span>
                </>
              )}
            </button>
          </div>

          <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 px-1 pt-1">
            {isAr ? 'أو مشاركة وحفظ ملف الـ PDF مباشرة في التطبيقات:' : 'Or Share & Save PDF directly to apps:'}
          </div>

          {/* Destination Apps Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            
            {/* 1. Google Drive */}
            <button
              type="button"
              disabled={isGenerating}
              onClick={handleSaveToGoogleDrive}
              className="p-3.5 bg-amber-950/40 hover:bg-amber-900/60 border border-amber-500/30 hover:border-amber-500/60 rounded-2xl transition flex flex-col items-center text-center gap-2.5 cursor-pointer group shadow-sm active:scale-98 disabled:opacity-50"
            >
              <div className="w-11 h-11 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center group-hover:scale-105 transition">
                <Cloud className="w-6 h-6 text-amber-400" />
              </div>
              <div>
                <div className="font-extrabold text-xs text-amber-200">
                  {isAr ? 'Google Drive' : 'Google Drive'}
                </div>
                <div className="text-[10px] text-amber-400/80 mt-0.5">
                  {isAr ? 'حفظ في مجلد جوجل درايف' : 'Save PDF to Drive'}
                </div>
              </div>
            </button>

            {/* 2. WhatsApp (PDF File) */}
            <button
              type="button"
              disabled={isGenerating}
              onClick={handleSharePdfToWhatsApp}
              className="p-3.5 bg-emerald-950/40 hover:bg-emerald-900/60 border border-emerald-500/30 hover:border-emerald-500/60 rounded-2xl transition flex flex-col items-center text-center gap-2.5 cursor-pointer group shadow-sm active:scale-98 disabled:opacity-50"
            >
              <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center group-hover:scale-105 transition">
                <span className="text-2xl">💬</span>
              </div>
              <div>
                <div className="font-extrabold text-xs text-emerald-200">
                  {isAr ? 'واتساب (WhatsApp)' : 'WhatsApp'}
                </div>
                <div className="text-[10px] text-emerald-400/80 mt-0.5">
                  {isAr ? 'إرسال ملف الـ PDF كوثيقة' : 'Send PDF document'}
                </div>
              </div>
            </button>

            {/* 3. Other Apps / Save to Files (Mobile & System Sheet) */}
            <button
              type="button"
              disabled={isGenerating}
              onClick={handleSharePdfToApps}
              className="p-3.5 bg-indigo-950/40 hover:bg-indigo-900/60 border border-indigo-500/30 hover:border-indigo-500/60 rounded-2xl transition flex flex-col items-center text-center gap-2.5 cursor-pointer group shadow-sm active:scale-98 disabled:opacity-50"
            >
              <div className="w-11 h-11 rounded-2xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center group-hover:scale-105 transition">
                <Smartphone className="w-6 h-6 text-indigo-400" />
              </div>
              <div>
                <div className="font-extrabold text-xs text-indigo-200">
                  {isAr ? 'تطبيقات أخرى / حفظ بالملفات' : 'Other Apps / Files'}
                </div>
                <div className="text-[10px] text-indigo-400/80 mt-0.5">
                  {isAr ? 'قائمة الهاتف لحفظ الملف' : 'System PDF share sheet'}
                </div>
              </div>
            </button>

          </div>

          {/* Google Drive Helper Note */}
          {showDriveInstructions && (
            <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 text-xs space-y-2 text-amber-200 animate-fade-in">
              <div className="flex items-center gap-2 font-bold text-amber-300">
                <Cloud className="w-4 h-4" />
                <span>{isAr ? 'تم تجهيز ملف الـ PDF لجوجل درايف:' : 'Google Drive PDF Storage Instructions:'}</span>
              </div>
              <p className="text-[11px] text-slate-300">
                {isAr
                  ? 'تم تنزيل المستند كملف PDF على جهازك، وفُتحت نافذة Google Drive تلقائياً. ما عليك سوى سحب الملف وإفلاته في المجلد الذي تريده داخل جوجل درايف ليتم حفظه دائماً.'
                  : 'The PDF file has been downloaded. Simply drag and drop it into your opened Google Drive folder to save it permanently.'}
              </p>
            </div>
          )}

          {/* Quick Print Button */}
          <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
            <span className="text-[11px]">
              {isAr ? 'هل تريد الطباعة المباشرة على الورق؟' : 'Need direct physical printer printout?'}
            </span>
            <button
              type="button"
              onClick={() => window.print()}
              className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer text-xs"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{isAr ? 'طباعة مباشرة' : 'Print Document'}</span>
            </button>
          </div>

        </div>

        {/* Footer */}
        <div className="p-4 bg-slate-950 border-t border-slate-800 flex items-center justify-between text-xs">
          <span className="text-[11px] text-slate-500">
            {isAr ? 'يتم حفظ المستند كملف PDF معتمد وموثق رقمياً' : 'Document saved as certified digital PDF file'}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl font-bold transition cursor-pointer"
          >
            {isAr ? 'إغلاق' : 'Close'}
          </button>
        </div>

      </div>
    </div>
  );
};

export default DocumentShareModal;
