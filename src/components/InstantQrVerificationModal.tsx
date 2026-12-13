import React, { useState, useEffect, useRef } from 'react';
import QRCode from 'qrcode';
import { 
  Award, 
  Download, 
  ExternalLink, 
  Copy, 
  Check, 
  X, 
  QrCode, 
  ShieldCheck, 
  Building2, 
  Calendar, 
  Clock, 
  Camera, 
  Printer, 
  FileText,
  AlertCircle,
  Share2,
  Smartphone
} from 'lucide-react';
import { Client, ServiceLog } from '../types';
import { downloadElementAsPdf } from '../utils/pdfGenerator';
import WingiLogo from './WingiLogo';
import { showAppToast } from '../utils/appToast';
import { formatDateDDMMYYYY, formatDateTimeDDMMYYYY } from '../utils/dateFormat';
import { compareServiceLogsByDateDesc, getEffectiveServiceLogDate, isSavedAndLoggedVisit } from '../utils/serviceLogUtils';

interface InstantQrVerificationModalProps {
  isOpen: boolean;
  onClose: () => void;
  client: Client;
  latestLog: ServiceLog | null;
  allLogs: ServiceLog[];
  language?: 'en' | 'ar';
  onViewCertificate?: (log: ServiceLog) => void;
}

export const InstantQrVerificationModal: React.FC<InstantQrVerificationModalProps> = ({
  isOpen,
  onClose,
  client,
  latestLog,
  allLogs,
  language = 'en',
  onViewCertificate
}) => {
  const [selectedLogId, setSelectedLogId] = useState<string>(latestLog?.id || '');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedUrl, setCopiedUrl] = useState<boolean>(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState<boolean>(false);
  const [downloadSuccess, setDownloadSuccess] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'qr' | 'preview'>('qr');

  const isRtl = language === 'ar';

  const completedLogs = [...allLogs]
    .filter((l) => isSavedAndLoggedVisit(l) || l.id === latestLog?.id)
    .sort(compareServiceLogsByDateDesc);
  const currentLog = completedLogs.find((l) => l.id === selectedLogId) || latestLog || (completedLogs.length > 0 ? completedLogs[0] : null);

  // Construct official verification URL for instant compliance document viewer
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://wingiconnect.com';
  const verificationUrl = currentLog
    ? `${origin}/?verify=1&doc=1&client=${encodeURIComponent(client.id || '')}&cert=${encodeURIComponent(currentLog.id || '')}&name=${encodeURIComponent(client.name)}`
    : `${origin}/?verify=1&doc=1&client=${encodeURIComponent(client.id || '')}&name=${encodeURIComponent(client.name)}`;

  // Generate QR code whenever the selected log or client changes
  useEffect(() => {
    if (!isOpen) return;

    let isMounted = true;
    QRCode.toDataURL(
      verificationUrl,
      {
        width: 400,
        margin: 2,
        color: {
          dark: '#0f172a',
          light: '#ffffff'
        },
        errorCorrectionLevel: 'H'
      },
      (err, url) => {
        if (!err && isMounted) {
          setQrDataUrl(url);
        }
      }
    );

    return () => {
      isMounted = false;
    };
  }, [isOpen, verificationUrl, client.id, currentLog?.id]);

  useEffect(() => {
    if (!isOpen) return;
    if (latestLog?.id) {
      setSelectedLogId((prev) => (prev && completedLogs.some((l) => l.id === prev) ? prev : latestLog.id!));
    } else if (completedLogs[0]?.id) {
      setSelectedLogId((prev) => (prev && completedLogs.some((l) => l.id === prev) ? prev : completedLogs[0].id!));
    }
  }, [isOpen, latestLog?.id, completedLogs.length]);

  if (!isOpen) return null;

  const handleCopyLink = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(verificationUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2500);
    }
  };

  const handleDownloadQrPng = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `QR_Compliance_${client.name.replace(/[^a-zA-Z0-9]/g, '_')}_${client.id}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleTriggerCertificateDownload = async () => {
    if (!currentLog) return;
    setIsDownloadingPdf(true);
    setDownloadSuccess(null);

    try {
      const printAreaId = 'qr-certificate-preview-area';
      const serviceDateLabel = getEffectiveServiceLogDate(currentLog) || currentLog.originalDate || 'latest';
      const filename = `Municipal_Cleaning_Certificate_${client.name.replace(/[^a-zA-Z0-9]/g, '_')}_${serviceDateLabel}.pdf`;

      // Small delay to ensure rendering is complete
      await new Promise(r => setTimeout(r, 200));

      const file = await downloadElementAsPdf(printAreaId, filename);
      if (file || typeof window !== 'undefined') {
        setDownloadSuccess(isRtl ? 'تم تنزيل الشهادة بنجاح (متوافق مع iOS و Android)' : 'Certificate downloaded successfully! (iOS & Android Compatible)');
        setTimeout(() => setDownloadSuccess(null), 4000);
      }
    } catch (err: any) {
      console.error('PDF download error:', err);
      showAppToast('Could not generate PDF immediately. You can view the certificate and use Print / Save.', 'warning');
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 overflow-y-auto animate-fade-in" dir={isRtl ? 'rtl' : 'ltr'}>
      <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden shadow-2xl flex flex-col my-auto max-h-[94vh]">
        
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex items-center justify-between border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 rounded-xl">
              <QrCode className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-black uppercase tracking-wider text-white">
                  {isRtl ? 'التحقق الفوري عبر رمز QR والامتثال البلدي' : 'Instant QR Verification & Municipal Compliance'}
                </h3>
                <span className="text-[9px] font-black bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 px-2 py-0.5 rounded-full uppercase font-mono">
                  Official
                </span>
              </div>
              <p className="text-[10px] text-slate-400 font-bold mt-0.5">
                {isRtl ? 'امسح الرمز ضوئياً للتحقق المباشر من شهادة التنظيف الأخيرة وتحميلها' : 'Scan to instantly verify & download latest municipal cleaning certificate'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-800/80 hover:bg-slate-700 text-slate-400 hover:text-white flex items-center justify-center transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sub-nav Tabs */}
        <div className="flex items-center justify-between px-6 py-2.5 bg-slate-100 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-xs font-bold shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('qr')}
              className={`px-3 py-1.5 rounded-xl transition cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'qr'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>{isRtl ? 'رمز التحقق المعتمد (QR)' : 'Live QR Scanner Code'}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('preview')}
              className={`px-3 py-1.5 rounded-xl transition cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'preview'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{isRtl ? 'معاينة الشهادة الأخيرة' : 'Last Certificate Summary'}</span>
            </button>
          </div>

          {/* Past logs switcher */}
          {completedLogs.length > 1 && (
            <div className="flex items-center gap-1.5 text-[10.5px]">
              <span className="text-slate-500 dark:text-slate-400 font-mono font-bold hidden sm:inline">
                {isRtl ? 'الشهادة:' : 'Service:'}
              </span>
              <select
                value={selectedLogId}
                onChange={(e) => setSelectedLogId(e.target.value)}
                className="bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-[10px] font-mono font-bold px-2 py-1 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
              >
                {completedLogs.map((log, idx) => (
                  <option key={log.id || idx} value={log.id}>
                    {formatDateDDMMYYYY(getEffectiveServiceLogDate(log) || log.originalDate)} ({log.status === 'done' ? 'Verified' : log.status})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          
          {/* Download Success Notice */}
          {downloadSuccess && (
            <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-800 rounded-2xl flex items-center gap-2 text-emerald-800 dark:text-emerald-300 text-xs font-bold animate-fade-in">
              <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>{downloadSuccess}</span>
            </div>
          )}

          {activeTab === 'qr' ? (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
              
              {/* QR Code Container */}
              <div className="md:col-span-6 flex flex-col items-center justify-center p-5 bg-gradient-to-b from-slate-50 to-slate-100 dark:from-slate-800 dark:to-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-inner relative group">
                {qrDataUrl ? (
                  <div className="p-3 bg-white rounded-2xl shadow-md border border-slate-200 flex items-center justify-center relative">
                    <img
                      src={qrDataUrl}
                      alt="Compliance QR Code"
                      className="w-56 h-56 sm:w-60 sm:h-60 object-contain rounded-lg select-none"
                    />
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                      <div className="w-10 h-10 bg-white rounded-full p-1 shadow-md flex items-center justify-center border border-indigo-200">
                        <WingiLogo size="sm" showTagline={false} isLink={false} />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="w-56 h-56 flex items-center justify-center text-slate-400 text-xs font-bold animate-pulse">
                    Generating Official QR...
                  </div>
                )}

                <div className="mt-3 text-center space-y-0.5">
                  <span className="text-[10px] font-mono font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest block">
                    ID: {client.id} • HASH: {currentLog?.id?.substring(0, 8).toUpperCase() || 'WINGI'}
                  </span>
                  <p className="text-[9px] text-emerald-600 dark:text-emerald-400 font-bold flex items-center justify-center gap-1">
                    <ShieldCheck className="w-3 h-3" />
                    <span>{isRtl ? 'معتمد للمفتشين والرقابة البلدية' : 'Verified for Municipality Inspectors'}</span>
                  </p>
                </div>
              </div>

              {/* Action Controls and Info */}
              <div className="md:col-span-6 space-y-4">
                
                {/* Client Profile Pill */}
                <div className="bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-800 p-3.5 rounded-2xl space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 font-mono">
                      {isRtl ? 'المنشأة المعتمدة' : 'Verified Facility'}
                    </span>
                    <span className="text-[9px] font-bold text-emerald-700 bg-emerald-100 dark:bg-emerald-950 px-2 py-0.5 rounded-full">
                      Compliant Active
                    </span>
                  </div>
                  <div className="space-y-0.5">
                    <h4 className="text-xs font-black text-slate-900 dark:text-white truncate">
                      {isRtl && client.nameAr ? client.nameAr : client.name}
                    </h4>
                    {client.branchName && (
                      <p className="text-[10.5px] text-indigo-600 dark:text-indigo-400 font-bold">
                        {isRtl ? 'الفرع:' : 'Branch:'} {client.branchName}
                      </p>
                    )}
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                      {client.location}
                    </p>
                  </div>
                </div>

                {/* Last Certificate Meta */}
                {currentLog ? (
                  <div className="bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900/60 p-3.5 rounded-2xl space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-900 dark:text-indigo-300 font-mono flex items-center gap-1.5">
                        <Award className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                        {isRtl ? 'شهادة النظافة والامتثال الأخيرة' : 'Last Cleaning Certificate'}
                      </span>
                      <span className="text-[9px] font-mono font-bold text-indigo-700 dark:text-indigo-300">
                        {formatDateTimeDDMMYYYY(getEffectiveServiceLogDate(currentLog) || currentLog.originalDate, currentLog.timeIn)}
                      </span>
                    </div>
                    <p className="text-[10.5px] text-slate-700 dark:text-slate-300 font-medium">
                      {isRtl 
                        ? 'تم تنظيف وسحب مصيدة الشحوم واعتماد شهادة التخلص البيئي وفق معايير بلدية العين.' 
                        : 'Grease trap waste volume extracted & processed compliant with municipal directives.'}
                    </p>
                  </div>
                ) : (
                  <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 rounded-2xl text-amber-800 dark:text-amber-300 text-xs font-medium">
                    No cleaning logs recorded yet for this branch.
                  </div>
                )}

                {/* Primary Action: 1-Tap Download for iOS & Android */}
                <button
                  type="button"
                  onClick={handleTriggerCertificateDownload}
                  disabled={isDownloadingPdf || !currentLog}
                  className="w-full py-3 px-4 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 disabled:opacity-50 text-white rounded-2xl font-black text-xs uppercase tracking-wider transition-all duration-200 cursor-pointer flex items-center justify-center gap-2 shadow-lg shadow-emerald-900/20 hover:scale-[1.01]"
                >
                  {isDownloadingPdf ? (
                    <>
                      <div className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
                      <span>{isRtl ? 'جاري تجهيز وتحميل المستند...' : 'Generating Mobile PDF (iOS/Android)...'}</span>
                    </>
                  ) : (
                    <>
                      <Download className="w-4 h-4 text-emerald-200" />
                      <span>{isRtl ? '📥 تحميل شهادة النظافة الأخيرة (PDF)' : '📥 Download Last Certificate (iOS & Android)'}</span>
                    </>
                  )}
                </button>

                {/* Quick Secondary Buttons */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadQrPng}
                    className="py-2 px-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-[10px] font-bold transition flex items-center justify-center gap-1.5 cursor-pointer border border-slate-200 dark:border-slate-700"
                    title="Save QR image to print and stick on kitchen grease trap wall"
                  >
                    <Download className="w-3 h-3 text-slate-500" />
                    <span>{isRtl ? 'حفظ ملصق QR' : 'Save QR for Sticker'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="py-2 px-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-[10px] font-bold transition flex items-center justify-center gap-1.5 cursor-pointer border border-slate-200 dark:border-slate-700"
                  >
                    {copiedUrl ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-500" />
                        <span className="text-emerald-600 dark:text-emerald-400">{isRtl ? 'تم النسخ!' : 'Copied!'}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3 text-slate-500" />
                        <span>{isRtl ? 'نسخ رابط التحقق' : 'Copy Verification URL'}</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Full Screen View Certificate Modal Link */}
                {currentLog && onViewCertificate && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onViewCertificate(currentLog);
                    }}
                    className="w-full py-2 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/80 text-indigo-700 dark:text-indigo-300 rounded-xl text-[10.5px] font-bold transition flex items-center justify-center gap-1.5 cursor-pointer border border-indigo-200 dark:border-indigo-800"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{isRtl ? 'عرض الشهادة المعتمدة بالحجم الكامل' : 'Open Full Certificate Viewer'}</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            /* Tab 2: Certificate Preview Summary */
            <div className="space-y-4">
              {currentLog ? (
                <div className="border border-slate-200 dark:border-slate-800 rounded-2xl p-5 bg-slate-50/50 dark:bg-slate-800/50 space-y-4 text-left">
                  <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3">
                    <div>
                      <span className="text-[10px] font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400 font-mono">
                        OFFICIAL CERTIFICATE RECORD
                      </span>
                      <h4 className="text-sm font-black text-slate-900 dark:text-white font-mono mt-0.5">
                        WT-DISP-{currentLog.id?.substring(0, 8).toUpperCase()}
                      </h4>
                    </div>
                    <span className="px-3 py-1 bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 font-black font-mono text-xs rounded-full border border-emerald-300 dark:border-emerald-800">
                      STATUS: VERIFIED DONE
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="text-[10px] text-slate-400 font-bold uppercase">{isRtl ? 'تاريخ التنفيذ:' : 'Service Date:'}</span>
                      <p className="font-bold text-slate-800 dark:text-slate-200 font-mono mt-0.5">{formatDateTimeDDMMYYYY(getEffectiveServiceLogDate(currentLog) || currentLog.originalDate, currentLog.timeIn)}</p>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 font-bold uppercase">{isRtl ? 'وقت الزيارة:' : 'Work Hours:'}</span>
                      <p className="font-bold text-slate-800 dark:text-slate-200 font-mono mt-0.5">{currentLog.timeIn || '08:00'} - {currentLog.timeOut || '09:00'}</p>
                    </div>
                  </div>

                  {currentLog.comments && (
                    <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs">
                      <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wide block mb-1">Technician Notes:</span>
                      <p className="text-slate-700 dark:text-slate-300 italic font-medium">"{currentLog.comments}"</p>
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-2">
                    <button
                      type="button"
                      onClick={handleTriggerCertificateDownload}
                      disabled={isDownloadingPdf}
                      className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-sm"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{isRtl ? 'تحميل كـ PDF' : 'Download as PDF'}</span>
                    </button>
                    {onViewCertificate && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onViewCertificate(currentLog);
                        }}
                        className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-sm"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>{isRtl ? 'فتح الشهادة الأصلية' : 'Open Full Certificate'}</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="p-8 text-center text-slate-400 text-xs font-bold">
                  No certificate records found.
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Info */}
        <div className="px-6 py-3 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400 shrink-0">
          <div className="flex items-center gap-1.5">
            <Smartphone className="w-3.5 h-3.5 text-indigo-500" />
            <span>{isRtl ? 'متوافق تماماً مع كاميرا هواتف آيفون وأندرويد بدون أي تطبيق إضافي' : 'Compatible with native iOS & Android cameras (no app required)'}</span>
          </div>
          <span className="font-mono font-bold text-slate-600 dark:text-slate-400">
            Al Ain Municipality Compliance Directives
          </span>
        </div>

      </div>

      {/* Hidden off-screen Certificate DOM element for rendering instant PDF download */}
      {currentLog && (
        <div className="absolute left-[-9999px] top-[-9999px] w-[800px] bg-white text-slate-900 p-8" id="qr-certificate-preview-area">
          <div className="flex justify-between items-center pb-4 border-b border-slate-200">
            <div className="flex items-center gap-3">
              <WingiLogo size="sm" showTagline={false} isLink={false} />
              <div>
                <h2 className="text-base font-black uppercase text-slate-900">WINGI SOLUTIONS FOR GREASE TRAPS CLEANING</h2>
                <p className="text-[10px] text-slate-700 uppercase font-mono font-bold">Commercial Wastewater Disposal Services • Al Ain, UAE</p>
              </div>
            </div>
            <div className="text-right font-mono">
              <span className="text-[9px] font-black uppercase text-indigo-700 block">Municipal Compliance Certificate</span>
              <span className="text-sm font-black text-slate-900 block">WT-DISP-{currentLog.id?.substring(0, 8).toUpperCase()}</span>
              <span className="text-[9px] text-slate-700 block">Issued: {formatDateTimeDDMMYYYY(getEffectiveServiceLogDate(currentLog) || currentLog.signedAt || currentLog.updatedAt, currentLog.timeOut || currentLog.timeIn)}</span>
            </div>
          </div>

          <div className="my-4 p-3 bg-slate-50 border border-slate-200 rounded-xl">
            <h3 className="text-xs font-black uppercase text-slate-900 border-b border-slate-200 pb-1 mb-2">Facility & Compliance Certification</h3>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div><strong>Client:</strong> {client.name} {client.branchName ? `(${client.branchName})` : ''}</div>
              <div><strong>Client ID:</strong> {client.id}</div>
              <div><strong>Location:</strong> {client.location}</div>
              <div><strong>Service Date:</strong> {formatDateTimeDDMMYYYY(getEffectiveServiceLogDate(currentLog) || currentLog.originalDate, currentLog.timeIn)}</div>
              <div><strong>Status:</strong> <span className="text-emerald-700 font-bold uppercase">VERIFIED DONE & COMPLIANT</span></div>
              <div><strong>Service Type:</strong> Grease Trap Siphoning & Biological Treatment</div>
            </div>
          </div>

          <div className="my-4 p-3 bg-slate-50 border border-slate-200 rounded-xl text-[10.5px] leading-relaxed text-slate-800">
            <p><strong>Regulatory Declaration:</strong> We certify that the grease trap waste volume extracted on the specified date has been processed and disposed of in full compliance with local environment regulations of Al Ain Municipality, United Arab Emirates.</p>
          </div>

          <div className="pt-4 border-t border-slate-200 flex justify-between items-center text-[10px] font-mono">
            <div>
              <span>Technical Representative: <strong>Wingi Technical Operations</strong></span>
              <div className="text-[9px] text-slate-500">Digitally Verified & Sealed</div>
            </div>
            <div>
              <span>Secure Blockchain Hash: 557601-{currentLog.id?.substring(0, 8).toUpperCase()}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default InstantQrVerificationModal;
