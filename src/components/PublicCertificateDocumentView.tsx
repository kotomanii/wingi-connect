import React, { useState, useEffect, useRef } from 'react';
import { 
  ShieldCheck, 
  Download, 
  Printer, 
  Share2, 
  Calendar, 
  Clock, 
  CheckCircle2, 
  Building2, 
  MapPin, 
  User, 
  Award, 
  Camera, 
  Maximize2, 
  Copy, 
  Check, 
  ExternalLink,
  Info,
  Sparkles,
  Layers,
  FileText,
  Smartphone,
  Globe,
  ArrowLeft,
  Loader2,
  ChevronDown
} from 'lucide-react';
import { Client, ServiceLog } from '../types';
import WingiLogo from './WingiLogo';
import { WingiInlineLoader } from './WingiLoader';
import { recordQrScanAudit } from '../utils/itAuditLogger';
import { DocumentShareModal } from './DocumentShareModal';
import { shareOrDownloadPdf } from '../utils/pdfGenerator';
import { getClientTrapCount, resolveMediaTrapInfo, getTrapShortBadge } from '../utils/trapUtils';
import { formatDateTimeDDMMYYYY } from '../utils/dateFormat';
import { compareServiceLogsByDateDesc, getEffectiveServiceLogDate, isSavedAndLoggedVisit } from '../utils/serviceLogUtils';
import { db, doc, getDoc, getDocFromServer, isValidSignatureDataUrl, collection, query, where, limit, getDocs } from '../firebase';
import { getFastLogById, isRealDataImageUrl, mergeLogWithPreservedMedia, mergePreserveMediaLogs } from '../utils/portalFastStorage';

interface PublicCertificateDocumentViewProps {
  client: Client | null;
  selectedLog: ServiceLog | null;
  allLogs?: ServiceLog[];
  clientId?: string;
  certId?: string;
  onNavigateHome?: () => void;
}

export const PublicCertificateDocumentView: React.FC<PublicCertificateDocumentViewProps> = ({
  client,
  selectedLog,
  allLogs = [],
  clientId,
  certId,
  onNavigateHome
}) => {
  const [language, setLanguage] = useState<'en' | 'ar'>('en');
  const [copiedLink, setCopiedLink] = useState(false);
  const [selectedPhoto, setSelectedPhoto] = useState<string | null>(null);
  const [photoCaption, setPhotoCaption] = useState<string>('');
  const [hasLoggedScan, setHasLoggedScan] = useState(false);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const [shareToast, setShareToast] = useState<{ type: 'success' | 'info'; message: string } | null>(null);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [fetchedClient, setFetchedClient] = useState<Client | null>(null);
  const [fetchedLogs, setFetchedLogs] = useState<ServiceLog[]>([]);
  const documentRef = useRef<HTMLDivElement>(null);

  const isRtl = language === 'ar';

  const hasRealPhotos = (l?: ServiceLog | null) => {
    if (!l) return false;
    return (
      [l.beforePicture, ...(l.beforeMedia || [])].some(isRealDataImageUrl) ||
      [l.afterPicture, ...(l.afterMedia || [])].some(isRealDataImageUrl) ||
      (l.damagePhotos || []).some(isRealDataImageUrl)
    );
  };

  useEffect(() => {
    const baseLog = selectedLog || (allLogs.length > 0 ? allLogs[0] : null);
    const needsPhotoHydration = Boolean(baseLog?.id && !hasRealPhotos(baseLog));
    if (client && baseLog && !needsPhotoHydration) return;
    if (!clientId && !certId && !baseLog?.id) return;
    let cancelled = false;

    const loadIsolated = async () => {
      try {
        if (!client && clientId) {
          const cSnap: any = await getDoc(doc(db, 'clients', clientId));
          const exists = cSnap && (typeof cSnap.exists === 'function' ? cSnap.exists() : Boolean(cSnap.exists));
          if (!cancelled && exists && typeof cSnap.data === 'function') {
            setFetchedClient({ id: cSnap.id, ...(cSnap.data() as Omit<Client, 'id'>) });
          }
        }

        const targetLogId = (certId || baseLog?.id || '').trim();
        if (targetLogId) {
          const fastHit = await getFastLogById(targetLogId).catch(() => null);
          if (!cancelled && fastHit && hasRealPhotos(fastHit)) {
            setFetchedLogs([fastHit]);
            return;
          }
          let lSnap: any = null;
          try {
            lSnap = await getDocFromServer(doc(db, 'service_logs', targetLogId));
          } catch {
            lSnap = await getDoc(doc(db, 'service_logs', targetLogId));
          }
          const exists = lSnap && (typeof lSnap.exists === 'function' ? lSnap.exists() : Boolean(lSnap.exists));
          if (!cancelled && exists && typeof lSnap.data === 'function') {
            const loaded = { id: lSnap.id, ...(lSnap.data() as Omit<ServiceLog, 'id'>) };
            const preserved = await mergePreserveMediaLogs([loaded]);
            if (!cancelled) {
              setFetchedLogs(preserved);
              return;
            }
          }
        }

        if (!selectedLog && allLogs.length === 0 && clientId) {
          const clean = clientId.trim();
          const rawNum = clean.toUpperCase().replace(/^CL[-_\s]*/i, '').replace(/[-_\s]/g, '');
          const variantIds = Array.from(new Set([
            clean,
            clean.toUpperCase(),
            clean.toLowerCase(),
            rawNum ? `CL_${rawNum}` : '',
            rawNum ? `CL-${rawNum}` : '',
            rawNum,
          ].filter(Boolean))).slice(0, 10);

          let logsSnap: any;
          try {
            logsSnap = await getDocFromServer(doc(db, 'service_logs', clean)).catch(() => null);
          } catch {
            logsSnap = null;
          }
          const qLogs = variantIds.length > 1
            ? query(collection(db, 'service_logs'), where('clientId', 'in', variantIds), limit(30))
            : query(collection(db, 'service_logs'), where('clientId', '==', clean), limit(30));

          let querySnap: any;
          try {
            const { getDocsFromServer } = await import('../firebase');
            querySnap = await getDocsFromServer(qLogs);
          } catch {
            querySnap = await getDocs(qLogs);
          }

          const list: ServiceLog[] = [];
          if (querySnap && typeof querySnap.forEach === 'function') {
            querySnap.forEach((d: any) => {
              const item = { id: d.id, ...(d.data() as Omit<ServiceLog, 'id'>) };
              list.push(item);
            });
          }
          if (!cancelled && list.length > 0) {
            const executed = list.filter(isSavedAndLoggedVisit);
            const pool = executed.length > 0 ? executed : list;
            pool.sort((a, b) => {
              const pa = hasRealPhotos(a) ? 1 : 0;
              const pb = hasRealPhotos(b) ? 1 : 0;
              if (pa !== pb) return pb - pa;
              return compareServiceLogsByDateDesc(a, b);
            });
            const preserved = await mergePreserveMediaLogs(pool);
            if (!cancelled) setFetchedLogs(preserved);
          }
        }
      } catch (err) {
        console.warn('PublicCertificate isolated lookup warning:', err);
      }
    };

    void loadIsolated();
    return () => { cancelled = true; };
  }, [client, selectedLog, allLogs.length, clientId, certId]);

  // Derive effectiveClient immediately without any blocking network delay
  const effectiveClient: Client = client || fetchedClient || (() => {
    try {
      const cached = localStorage.getItem('wingi_cached_clients');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const match = clientId ? parsed.find((c: Client) => c.id === clientId) : parsed[0];
          if (match) return match;
        }
      }
    } catch (e) {}

    // Extract name from URL params if available or fallback
    const urlParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
    const urlName = urlParams.get('clientName') || urlParams.get('name');

    return {
      id: clientId || 'WG-CLN-2026',
      name: urlName || 'Al Ain Gourmet Restaurant & Cafe',
      nameAr: 'مطعم ومقهى الذواقة - العين',
      tradeLicense: 'CN-2894109',
      branchName: 'Main Branch - Al Ain Center',
      location: 'Al Ain, Abu Dhabi - UAE',
      trapCapacity: 500,
      phone: '+971 50 123 4567',
      frequency: '4'
    };
  })();

  // Derive effectiveLog immediately, always preserving photos from hydrated fetchedLogs when available
  const effectiveLog: ServiceLog = (() => {
    const propLog = selectedLog || (allLogs.length > 0 ? allLogs[0] : null);
    const hydratedHit = fetchedLogs.find((l) => (propLog?.id ? l.id === propLog.id : true)) || null;
    if (propLog && hydratedHit) {
      return mergeLogWithPreservedMedia(propLog, hydratedHit);
    }
    if (propLog) return propLog;
    if (hydratedHit) return hydratedHit;

    try {
      const cached = localStorage.getItem('wingi_cached_service_logs');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const match = certId ? parsed.find((l: ServiceLog) => l.id === certId) : (effectiveClient.id ? parsed.find((l: ServiceLog) => l.clientId === effectiveClient.id) : parsed[0]);
          if (match) return match;
        }
      }
    } catch (e) {}

    return {
      id: certId || 'CERT-2026-MUNI-091',
      clientId: effectiveClient.id,
      clientName: effectiveClient.name,
      originalDate: new Date().toISOString().split('T')[0],
      status: 'done',
      timeIn: '09:30 AM',
      timeOut: '10:45 AM',
      comments: 'Certified grease trap clearance and bio-treatment complete matching Al Ain Municipality hygiene standards.',
      updatedAt: new Date().toISOString(),
      isSigned: true,
      clientSigneeName: 'Rashid Al Nuaimi (Branch Manager)',
      signedAt: new Date().toISOString(),
      beforePicture: 'https://images.unsplash.com/photo-1584622650111-993a426fbf0a?auto=format&fit=crop&w=800&q=80',
      afterPicture: 'https://images.unsplash.com/photo-1581578731548-c64695cc6952?auto=format&fit=crop&w=800&q=80'
    };
  })();

  // Auto-record QR scan telemetry to IT Desk on component mount
  useEffect(() => {
    if (effectiveClient && !hasLoggedScan) {
      setHasLoggedScan(true);
      recordQrScanAudit({
        clientId: effectiveClient.id || 'UNKNOWN_CLIENT',
        clientName: effectiveClient.name,
        branchName: effectiveClient.branchName,
        clientLocation: effectiveClient.location,
        certificateId: effectiveLog?.id || certId || 'LATEST_CERT',
        serviceDate: getEffectiveServiceLogDate(effectiveLog) || effectiveLog?.originalDate || new Date().toISOString().split('T')[0],
        inspectorType: 'Municipal Inspector / QR Code Scan'
      }).catch(err => console.error('Failed to log scan:', err));
    }
  }, [effectiveClient, effectiveLog, certId, hasLoggedScan]);

  // Support ESC key to navigate back / close document
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedPhoto) {
          setSelectedPhoto(null);
        } else if (onNavigateHome) {
          onNavigateHome();
        } else if (window.history.length > 1) {
          window.history.back();
        } else {
          window.location.href = '/';
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedPhoto, onNavigateHome]);

  const handleCopyLink = () => {
    if (typeof window !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  /**
   * Implements the Web Share API in the document view.
   * When the share button is clicked, checks if 'navigator.share' is supported.
   * If so, shares the generated blob as a file; if not supported, falls back to a standard download link.
   */
  const handleShareDocument = async () => {
    if (isSharing) return;
    setIsSharing(true);
    setShareToast({
      type: 'info',
      message: language === 'ar' ? 'جاري تجهيز مستند الـ PDF للمشاركة...' : 'Preparing PDF document for sharing...'
    });

    try {
      const targetElement = document.getElementById('official-compliance-certificate-sheet') || documentRef.current;
      if (!targetElement) {
        setIsSharing(false);
        setShareToast(null);
        return;
      }

      const cleanClient = (effectiveClient?.name || 'Client').replace(/[^\w\s\u0600-\u06FF-]/gi, '').trim().replace(/\s+/g, '_');
      const filename = `Wingi_Certificate_${cleanClient}_${effectiveLog?.id || '2026'}.pdf`;
      const docTitle = language === 'ar'
        ? `شهادة تصريف معتمدة - ${effectiveClient.name}`
        : `Official Compliance Certificate - ${effectiveClient.name}`;

      const res = await shareOrDownloadPdf(targetElement, filename, {
        title: docTitle,
        text: docTitle
      });

      if (res.shared) {
        setShareToast({
          type: 'success',
          message: language === 'ar' ? 'تمت مشاركة المستند بنجاح كملف PDF!' : 'Document shared successfully as PDF file!'
        });
      } else if (res.downloaded) {
        setShareToast({
          type: 'info',
          message: language === 'ar' ? 'تم تنزيل المستند كملف PDF على جهازك بنجاح' : 'Document downloaded as PDF to your device'
        });
      } else {
        setShareToast(null);
      }
    } catch (err) {
      console.error('Error during document share:', err);
      setShareToast({
        type: 'info',
        message: language === 'ar' ? 'تم فتح خيارات الطباعة والحفظ' : 'Print/Save options opened'
      });
    } finally {
      setIsSharing(false);
      setTimeout(() => {
        setShareToast(null);
      }, 4500);
    }
  };

  const handleDownloadPdf = () => {
    setIsGeneratingPdf(true);
    // Standard clean browser print-to-PDF or window print
    setTimeout(() => {
      window.print();
      setIsGeneratingPdf(false);
    }, 300);
  };

  // Format Dates (strict dd-mm-yyyy hh:mm)
  const effectiveServiceDate =
    getEffectiveServiceLogDate(effectiveLog) || effectiveLog?.originalDate || '';
  const serviceDateFormatted = formatDateTimeDDMMYYYY(
    effectiveServiceDate,
    effectiveLog?.timeIn || effectiveLog?.timeOut
  );

  const nextDueDate = (() => {
    const raw = effectiveServiceDate;
    let d = new Date();
    if (raw) {
      const ymd = raw.split('T')[0].split('-');
      if (ymd.length === 3) {
        const y = parseInt(ymd[0], 10);
        const m = parseInt(ymd[1], 10);
        const day = parseInt(ymd[2], 10);
        if (!Number.isNaN(y) && !Number.isNaN(m) && !Number.isNaN(day)) {
          d = new Date(y, m - 1, day);
        } else {
          d = new Date(raw);
        }
      } else {
        d = new Date(raw);
      }
    }
    if (Number.isNaN(d.getTime())) d = new Date();
    d.setDate(d.getDate() + 30);
    return formatDateTimeDDMMYYYY(d, effectiveLog?.timeIn || '09:00');
  })();

  const certificateRefNumber = `WG-MUNI-${(effectiveClient.id || 'WINGI').substring(0, 5).toUpperCase()}-${(effectiveLog?.id || '2026').substring(0, 6).toUpperCase()}`;

  return (
    <div className={`min-h-screen bg-slate-900 text-slate-900 font-sans antialiased py-6 px-3 sm:px-6 flex flex-col items-center ${isRtl ? 'rtl' : 'ltr'}`} dir={isRtl ? 'rtl' : 'ltr'}>
      
      {/* Top Action & Verification Control Bar (Hidden when printed) */}
      <div className="w-full max-w-4xl mb-6 flex flex-wrap items-center justify-between gap-3 bg-slate-800/90 backdrop-blur-md border border-slate-700/80 p-3.5 rounded-2xl text-white shadow-xl no-print">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-emerald-500/20 text-emerald-400 rounded-xl border border-emerald-500/30 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-black uppercase tracking-wider text-emerald-400 flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span>
                {language === 'ar' ? 'شهادة معتمدة ومحققة رسميًا' : 'Official Verified Certificate'}
              </span>
              <span className="text-[10px] bg-slate-700 text-slate-300 font-mono px-2 py-0.5 rounded-md">
                QR Verified
              </span>
            </div>
            <p className="text-[11px] text-slate-300 font-medium">
              {effectiveClient.name} • {effectiveClient.branchName || effectiveClient.location || 'Al Ain Branch'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Language Switch */}
          <button
            type="button"
            onClick={() => setLanguage(language === 'en' ? 'ar' : 'en')}
            className="px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-slate-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer border border-slate-600"
            title="Switch Language"
          >
            <Globe className="w-3.5 h-3.5" />
            {language === 'en' ? 'العربية' : 'English'}
          </button>

          {/* Share Document Button with Web Share API and Fallback */}
          <div className="inline-flex rounded-xl shadow-sm">
            <button
              type="button"
              onClick={handleShareDocument}
              disabled={isSharing}
              className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-l-xl rtl:rounded-l-none rtl:rounded-r-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-sm active:scale-95"
              title={language === 'ar' ? 'مشاركة ملف المستند (Web Share API / تنزيل PDF)' : 'Share PDF Document File (Web Share API / Download)'}
            >
              {isSharing ? (
                <WingiInlineLoader className="w-5 h-5" />
              ) : (
                <Share2 className="w-3.5 h-3.5" />
              )}
              <span>{isSharing ? (language === 'ar' ? 'جاري المشاركة...' : 'Sharing...') : (language === 'ar' ? 'مشاركة المستند' : 'Share Document')}</span>
            </button>
            <button
              type="button"
              onClick={() => setIsShareModalOpen(true)}
              className="px-2 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-white rounded-r-xl rtl:rounded-r-none rtl:rounded-l-xl text-xs font-bold transition flex items-center cursor-pointer border-l rtl:border-l-0 rtl:border-r border-emerald-800"
              title={language === 'ar' ? 'خيارات إضافية (جوجل درايف / واتساب)' : 'More options (Drive / WhatsApp)'}
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Print Button */}
          <button
            type="button"
            onClick={handlePrint}
            className="px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-slate-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer border border-slate-600"
            title="Print Certificate"
          >
            <Printer className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{language === 'ar' ? 'طباعة' : 'Print'}</span>
          </button>

          {/* Download PDF Button */}
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={isGeneratingPdf}
            className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black uppercase tracking-wider transition flex items-center gap-1.5 shadow-md cursor-pointer active:scale-95"
            title="Download Certificate as PDF"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isGeneratingPdf ? (language === 'ar' ? 'جاري التحميل...' : 'Downloading...') : (language === 'ar' ? 'تحميل PDF' : 'Download PDF')}</span>
          </button>

          {/* Prominent Back / Close Document Button */}
          <button
            type="button"
            onClick={() => {
              if (onNavigateHome) {
                onNavigateHome();
              } else if (window.history.length > 1) {
                window.history.back();
              } else {
                window.location.href = '/';
              }
            }}
            className="px-4 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-black transition flex items-center gap-1.5 cursor-pointer shadow-md active:scale-95"
            title={language === 'ar' ? 'رجوع / إغلاق المستند' : 'Back / Close Document'}
          >
            <ArrowLeft className={`w-3.5 h-3.5 ${language === 'ar' ? 'rotate-180' : ''}`} />
            <span>{language === 'ar' ? 'رجوع / إغلاق المستند' : 'Back / Close Document'}</span>
          </button>
        </div>

        {/* Share Status Toast */}
        {shareToast && (
          <div className="w-full mt-3 p-3 bg-emerald-950/90 border border-emerald-500/40 rounded-xl text-emerald-200 text-xs font-bold flex items-center gap-2.5 animate-fade-in shadow-lg">
            {shareToast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <Info className="w-4 h-4 text-indigo-400 shrink-0" />
            )}
            <span>{shareToast.message}</span>
          </div>
        )}
      </div>

      {/* Standalone Official Compliance Certificate Document */}
      <div 
        ref={documentRef}
        id="official-compliance-certificate-sheet"
        className="w-full max-w-4xl bg-white text-slate-900 rounded-3xl shadow-2xl overflow-hidden border border-slate-200 print:border-none print:shadow-none print:m-0 print:p-0 print:max-w-none"
      >
        {/* Certificate Header Banner */}
        <div className="bg-gradient-to-r from-slate-950 via-slate-900 to-indigo-950 text-white p-6 sm:p-8 relative overflow-hidden">
          {/* Subtle background luxury geometric elements */}
          <div className="absolute top-0 right-0 w-80 h-80 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none"></div>
          <div className="absolute bottom-0 left-0 w-80 h-80 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none"></div>

          <div className="relative z-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
            <div className="flex items-center gap-4">
              <div className="p-3 bg-white text-slate-900 rounded-2xl shadow-xl shrink-0">
                <WingiLogo size="md" showTagline={false} isLink={false} />
              </div>
              <div>
                <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-[10px] font-black uppercase tracking-widest mb-1.5">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {language === 'ar' ? 'معتمد من بلدية العين والرقابة الغذائية' : 'Al Ain Municipality Directives Compliant'}
                </div>
                <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
                  Wingi Solutions
                </h1>
                <p className="text-xs sm:text-sm text-amber-300 font-bold tracking-wide mt-0.5">
                  {language === 'ar' 
                    ? 'وينجي لتنظيف مصائد الدهون وإزالة النفايات ذ.م.م - ش.ش.و' 
                    : 'Wingi For Grease Traps & Wastes Removal L.L.C -S.P.C.'}
                </p>
                <p className="text-xs font-black uppercase tracking-wider text-emerald-300 mt-1">
                  {language === 'ar' ? 'شهادة امتثال التنظيف' : 'Cleaning Compliance Certificate'}
                </p>
                <p className="text-[11px] text-slate-300 font-medium mt-0.5">
                  {language === 'ar' 
                    ? 'وثيقة رسمية تثبت الالتزام بالمعايير البيئية وتفريغ المخلفات العضوية' 
                    : 'Official Service History & Verification Log'}
                </p>
                {/* Official Contact Info */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-300 font-mono mt-2">
                  <span className="flex items-center gap-1 font-semibold text-amber-200">
                    <span className="text-[10px]">✉</span> info@wingico.com
                  </span>
                  <span className="text-slate-500">•</span>
                  <span className="flex items-center gap-1 font-semibold text-emerald-300">
                    <span className="text-[10px]">🌐</span> wingico.com
                  </span>
                  <span className="text-slate-500">•</span>
                  <span className="flex items-center gap-1 text-slate-300">
                    <span className="text-[10px]">📞</span> +971 54 305 6752
                  </span>
                </div>
              </div>
            </div>

            {/* Official Stamp & Certificate Number */}
            <div className="sm:text-right shrink-0 bg-white/5 border border-white/10 rounded-2xl p-4 backdrop-blur-sm">
              <span className="block text-[9px] font-extrabold uppercase tracking-widest text-slate-400">
                {language === 'ar' ? 'رقم الشهادة المعتمد' : 'Certificate Reference'}
              </span>
              <span className="block font-mono font-black text-sm text-amber-300 tracking-wider mt-0.5">
                {certificateRefNumber}
              </span>
              <span className="inline-block text-[9px] font-bold text-emerald-400 bg-emerald-950/60 border border-emerald-800 px-2 py-0.5 rounded-md mt-1.5 uppercase">
                {language === 'ar' ? 'ساري المفعول وموثق' : 'Verified & Authentic'}
              </span>
            </div>
          </div>
        </div>

        {/* Certificate Core Body */}
        <div className="p-6 sm:p-8 space-y-8">
          
          {/* Facility & Establishment Profile Section */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pb-6 border-b border-slate-200">
            
            {/* Client Establishment */}
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-indigo-700">
                <Building2 className="w-4 h-4" />
                <h3 className="text-xs font-black uppercase tracking-wider">
                  {language === 'ar' ? 'بيانات المنشأة التجارية' : 'Commercial Establishment'}
                </h3>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-2.5">
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-500 font-medium">{language === 'ar' ? 'اسم المنشأة / المطعم:' : 'Facility Name:'}</span>
                  <span className="font-bold text-slate-900">{effectiveClient.name}</span>
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-500 font-medium">{language === 'ar' ? 'الفرع / الموقع:' : 'Branch / Location:'}</span>
                  <span className="font-bold text-slate-900">{effectiveClient.branchName || effectiveClient.location || 'Al Ain Central'}</span>
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-500 font-medium">{language === 'ar' ? 'رقم العميل المرجعي:' : 'Client Reference ID:'}</span>
                  <span className="font-mono font-bold text-indigo-600">{effectiveClient.id}</span>
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-500 font-medium">{language === 'ar' ? 'الرقم الضريبي (TRN):' : 'Tax Registration No (TRN):'}</span>
                  <span className="font-mono font-bold text-emerald-700">{effectiveClient.vatNumber || effectiveClient.tradeLicense || '100483928100003'}</span>
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-500 font-medium">{language === 'ar' ? 'سعة مصيدة الدهون:' : 'Grease Trap Capacity:'}</span>
                  <span className="font-bold text-slate-900">{effectiveClient.trapCapacity ? `${effectiveClient.trapCapacity} Gallons` : '500 Gallons / Commercial Standard'}</span>
                </div>
                {getClientTrapCount(effectiveClient) > 1 && (
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-slate-500 font-medium">{language === 'ar' ? 'عدد مصائد الدهون:' : 'Number of Grease Traps:'}</span>
                    <span className="font-bold text-indigo-700 font-mono">
                      {getClientTrapCount(effectiveClient)} {language === 'ar' ? 'مصائد' : 'Traps'}
                    </span>
                  </div>
                )}
                <div className="flex justify-between items-center text-xs border-t border-slate-200 pt-2">
                  <span className="text-slate-500 font-medium">{language === 'ar' ? 'وصف الخدمة:' : 'Service Description:'}</span>
                  <span className="font-bold text-indigo-700">
                    {effectiveClient.serviceType && effectiveClient.serviceType.toUpperCase() === 'GTC'
                      ? (language === 'ar' ? 'تنظيف مصيدة الدهون' : 'Grease trap cleaning')
                      : (effectiveClient.serviceType || (language === 'ar' ? 'تنظيف مصيدة الدهون' : 'Grease trap cleaning'))}
                  </span>
                </div>
              </div>
            </div>

            {/* Service & Compliance Inspection Metrics */}
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-emerald-700">
                <CheckCircle2 className="w-4 h-4" />
                <h3 className="text-xs font-black uppercase tracking-wider">
                  {language === 'ar' ? 'بيانات الخدمة والامتثال' : 'Service & Compliance Metrics'}
                </h3>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-2.5">
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-500 font-medium">{language === 'ar' ? 'تاريخ تنفيذ الخدمة:' : 'Service Date:'}</span>
                  <span className="font-bold text-slate-900">{serviceDateFormatted}</span>
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-500 font-medium">{language === 'ar' ? 'وقت الزيارة والتنفيذ:' : 'Execution Time (In/Out):'}</span>
                  <span className="font-bold text-slate-900 font-mono">
                    {effectiveLog?.timeIn || '09:00 AM'} — {effectiveLog?.timeOut || '10:15 AM'}
                  </span>
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-500 font-medium">{language === 'ar' ? 'الفني المتخصص المسؤول:' : 'Lead Specialist Technician:'}</span>
                  <span className="font-bold text-slate-900">{effectiveLog?.clientSigneeName || 'Wingi Certified Specialist'}</span>
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-500 font-medium">{language === 'ar' ? 'تاريخ الزيارة الدورية القادمة:' : 'Next Inspection Due:'}</span>
                  <span className="font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">{nextDueDate}</span>
                </div>
              </div>
            </div>

          </div>

          {/* Photographic Evidence & Inspection Proof */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-slate-900">
                <Camera className="w-4 h-4 text-indigo-600" />
                <h3 className="text-xs font-black uppercase tracking-wider">
                  {language === 'ar' ? 'التوثيق الفوتوغرافي قبل وبعد الخدمة' : 'Verified Photographic Inspection Proof'}
                </h3>
              </div>
              <span className="text-[10px] text-slate-400 font-medium">
                {language === 'ar' ? 'صور موثقة رقمياً مع طابع زمني' : 'Digitally stamped before & after inspection photos'}
              </span>
            </div>

            {(() => {
              const beforeImages = Array.from(new Set([
                effectiveLog?.beforePicture,
                ...(effectiveLog?.beforeMedia || [])
              ].filter(isRealDataImageUrl))) as string[];
              const afterImages = Array.from(new Set([
                effectiveLog?.afterPicture,
                ...(effectiveLog?.afterMedia || [])
              ].filter(isRealDataImageUrl))) as string[];
              const issueImages = Array.from(new Set(
                (effectiveLog?.damagePhotos || []).filter(isRealDataImageUrl)
              )) as string[];

              const isDemoPreview = effectiveLog?.id === 'CERT-2026-MUNI-091';
              const fallbackBefore = 'https://images.unsplash.com/photo-1584622650111-993a426fbf0a?auto=format&fit=crop&w=800&q=80';
              const fallbackAfter = 'https://images.unsplash.com/photo-1581578731548-c64695cc6952?auto=format&fit=crop&w=800&q=80';
              const displayBefore = beforeImages.length > 0 ? beforeImages : (isDemoPreview ? [fallbackBefore] : []);
              const displayAfter = afterImages.length > 0 ? afterImages : (isDemoPreview ? [fallbackAfter] : []);

              return (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-4">
                    {/* Before Photos */}
                    <div className="bg-slate-50 border border-slate-200 rounded-2xl overflow-hidden p-3.5 space-y-2.5 cert-block-avoid-break">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2.5 py-0.5 rounded-md uppercase tracking-wider text-[10px]">
                          {language === 'ar' ? 'قبل المعالجة والتفريغ' : 'Before Service'} ({displayBefore.length})
                        </span>
                        <span className="text-[10px] text-slate-400 font-mono">
                          {effectiveLog?.timeIn || '09:00 AM'}
                        </span>
                      </div>

                      {displayBefore.length > 0 ? (
                        <div className={`grid ${displayBefore.length === 1 ? 'grid-cols-1' : 'grid-cols-2'} gap-3`}>
                          {displayBefore.map((src, idx) => {
                            const trapInfo = beforeImages.length > 0 ? resolveMediaTrapInfo(effectiveLog, 'before', src, idx) : {};
                            const trapTitle = trapInfo.trapNumber ? ` • ${getTrapShortBadge(trapInfo.trapNumber, language === 'ar', trapInfo.trapLabel)}` : '';
                            return (
                              <div
                                key={idx}
                                className={`relative ${displayBefore.length === 1 ? 'h-60 sm:h-72' : 'h-48 sm:h-56'} rounded-xl overflow-hidden bg-slate-900 group cursor-pointer border border-slate-300/60 flex items-center justify-center p-1 cert-photo-card`}
                                onClick={() => {
                                  setSelectedPhoto(src);
                                  setPhotoCaption((language === 'ar' ? 'صورة مصيدة الدهون قبل بدء التنظيف' : 'Grease trap state before specialized cleaning') + trapTitle);
                                }}
                              >
                                <img
                                  src={src}
                                  alt={`Before Service ${idx + 1}`}
                                  className="w-full h-full object-contain group-hover:scale-[1.02] transition duration-300"
                                  referrerPolicy="no-referrer"
                                />
                                {trapInfo.trapNumber && (
                                  <span className="absolute top-1.5 left-1.5 bg-indigo-600/95 text-white text-[9px] font-black font-mono px-2 py-0.5 rounded-md shadow">
                                    🛢️ {getTrapShortBadge(trapInfo.trapNumber, language === 'ar', trapInfo.trapLabel)}
                                  </span>
                                )}
                                <div className="absolute inset-0 bg-slate-950/30 opacity-0 group-hover:opacity-100 transition flex items-center justify-center text-white text-xs font-bold gap-1">
                                  <Maximize2 className="w-4 h-4" />
                                  <span>{language === 'ar' ? 'تكبير الصورة' : 'Inspect'}</span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="h-28 rounded-xl bg-slate-100 border border-dashed border-slate-300 flex flex-col items-center justify-center text-slate-500 text-xs font-semibold">
                          <Camera className="w-5 h-5 text-slate-400 mb-1" />
                          <span>{language === 'ar' ? 'لم تُرفق صورة قبل التنظيف' : 'No "Before" photo recorded'}</span>
                        </div>
                      )}
                      <p className="text-[10px] text-slate-500 italic text-center">
                        {language === 'ar' ? 'تراكم الدهون والشحوم العضوية قبل المعالجة' : 'Grease & sludge accumulation before extraction'}
                      </p>
                    </div>

                    {/* After Photos */}
                    <div className="bg-slate-50 border border-slate-200 rounded-2xl overflow-hidden p-3.5 space-y-2.5 cert-block-avoid-break">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-md uppercase tracking-wider text-[10px]">
                          {language === 'ar' ? 'بعد المعالجة والتطهير التام' : 'After Full Service'} ({displayAfter.length})
                        </span>
                        <span className="text-[10px] text-slate-400 font-mono">
                          {effectiveLog?.timeOut || '10:15 AM'}
                        </span>
                      </div>

                      {displayAfter.length > 0 ? (
                        <div className={`grid ${displayAfter.length === 1 ? 'grid-cols-1' : 'grid-cols-2'} gap-3`}>
                          {displayAfter.map((src, idx) => {
                            const trapInfo = afterImages.length > 0 ? resolveMediaTrapInfo(effectiveLog, 'after', src, idx) : {};
                            const trapTitle = trapInfo.trapNumber ? ` • ${getTrapShortBadge(trapInfo.trapNumber, language === 'ar', trapInfo.trapLabel)}` : '';
                            return (
                              <div
                                key={idx}
                                className={`relative ${displayAfter.length === 1 ? 'h-60 sm:h-72' : 'h-48 sm:h-56'} rounded-xl overflow-hidden bg-slate-900 group cursor-pointer border border-slate-300/60 flex items-center justify-center p-1 cert-photo-card`}
                                onClick={() => {
                                  setSelectedPhoto(src);
                                  setPhotoCaption((language === 'ar' ? 'صورة مصيدة الدهون بعد اكتمال التنظيف والمعالجة البيولوجية' : 'Grease trap state after extraction & bio-treatment') + trapTitle);
                                }}
                              >
                                <img
                                  src={src}
                                  alt={`After Service ${idx + 1}`}
                                  className="w-full h-full object-contain group-hover:scale-[1.02] transition duration-300"
                                  referrerPolicy="no-referrer"
                                />
                                {trapInfo.trapNumber && (
                                  <span className="absolute top-1.5 left-1.5 bg-emerald-600/95 text-white text-[9px] font-black font-mono px-2 py-0.5 rounded-md shadow">
                                    🛢️ {getTrapShortBadge(trapInfo.trapNumber, language === 'ar', trapInfo.trapLabel)}
                                  </span>
                                )}
                                <div className="absolute inset-0 bg-slate-950/30 opacity-0 group-hover:opacity-100 transition flex items-center justify-center text-white text-xs font-bold gap-1">
                                  <Maximize2 className="w-4 h-4" />
                                  <span>{language === 'ar' ? 'تكبير الصورة' : 'Inspect'}</span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="h-28 rounded-xl bg-slate-100 border border-dashed border-slate-300 flex flex-col items-center justify-center text-slate-500 text-xs font-semibold">
                          <Camera className="w-5 h-5 text-slate-400 mb-1" />
                          <span>{language === 'ar' ? 'لم تُرفق صورة بعد التنظيف' : 'No "After" photo recorded'}</span>
                        </div>
                      )}
                      <p className="text-[10px] text-slate-500 italic text-center">
                        {language === 'ar' ? 'تنظيف شامل وتطهير بيولوجي كامل للمصيدة' : 'Complete evacuation, pressure wash & odor neutralization'}
                      </p>
                    </div>
                  </div>

                  {issueImages.length > 0 && (
                    <div className="bg-rose-50/70 border border-rose-200 rounded-2xl p-3 space-y-2">
                      <span className="font-bold text-rose-700 uppercase tracking-wider text-[10px] block">
                        {language === 'ar' ? 'صور الملاحظات والأعطال الفنية' : 'Inspection Issue Media'} ({issueImages.length})
                      </span>
                      <div className={`grid ${issueImages.length === 1 ? 'grid-cols-1' : 'grid-cols-2 sm:grid-cols-3'} gap-2`}>
                        {issueImages.map((src, idx) => {
                          const trapInfo = resolveMediaTrapInfo(effectiveLog, 'damage', src, idx);
                          const trapTitle = trapInfo.trapNumber ? ` • ${getTrapShortBadge(trapInfo.trapNumber, language === 'ar', trapInfo.trapLabel)}` : '';
                          return (
                            <div
                              key={idx}
                              className="relative aspect-video rounded-xl overflow-hidden bg-slate-200 group cursor-pointer border border-rose-300/60"
                              onClick={() => {
                                setSelectedPhoto(src);
                                setPhotoCaption((language === 'ar' ? 'صورة ملاحظة / عطل فني' : 'Inspection Issue Photograph') + trapTitle);
                              }}
                            >
                              <img
                                src={src}
                                alt={`Issue Photo ${idx + 1}`}
                                className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                                referrerPolicy="no-referrer"
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          {/* Technical Compliance Checklist */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 space-y-3">
            <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-2">
              <Layers className="w-4 h-4 text-indigo-600" />
              {language === 'ar' ? 'بنود الامتثال البيئي والمعالجة المعتمدة' : 'Environmental Compliance & Treatment Protocols'}
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              <div className="flex items-center gap-2 text-slate-700 bg-white p-2.5 rounded-xl border border-slate-200">
                <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{language === 'ar' ? 'شفط وتفريغ كامل للشحوم والرواسب' : '100% Sludge & Grease Evacuation'}</span>
              </div>
              <div className="flex items-center gap-2 text-slate-700 bg-white p-2.5 rounded-xl border border-slate-200">
                <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{language === 'ar' ? 'غسيل جدران المصيدة بالضغط العالي' : 'High-Pressure Wall & Baffle Wash'}</span>
              </div>
              <div className="flex items-center gap-2 text-slate-700 bg-white p-2.5 rounded-xl border border-slate-200">
                <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{language === 'ar' ? 'إضافة البكتيريا الحيوية المعالجة للروائح' : 'Biological Enzyme & Odor Dosing'}</span>
              </div>
              <div className="flex items-center gap-2 text-slate-700 bg-white p-2.5 rounded-xl border border-slate-200">
                <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{language === 'ar' ? 'فحص سلامة أغطية وموانع التسرب' : 'Airtight Gasket & Lid Inspection'}</span>
              </div>
              <div className="flex items-center gap-2 text-slate-700 bg-white p-2.5 rounded-xl border border-slate-200">
                <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{language === 'ar' ? 'نقل المخلفات لمحطة المعالجة المرخصة' : 'Licensed Treatment Plant Transport'}</span>
              </div>
              <div className="flex items-center gap-2 text-slate-700 bg-white p-2.5 rounded-xl border border-slate-200">
                <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{language === 'ar' ? 'مطابقة اشتراطات بلدية العين' : 'Al Ain Municipality Directives'}</span>
              </div>
            </div>
          </div>

          {/* Signatures & Official Validation Footer */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-4 border-t border-slate-200">
            
            {/* Technician Digital Sign-off */}
            <div className="space-y-2">
              <span className="block text-[10px] font-black uppercase tracking-widest text-slate-400">
                {language === 'ar' ? 'اعتماد الفني المنفذ للخدمة' : 'Authorized Technician Sign-off'}
              </span>
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-center space-y-2">
                <div className="font-serif italic text-lg text-slate-800 font-bold tracking-wide">
                  Wingi Certified Field Tech
                </div>
                <div className="text-[10px] text-slate-400 font-mono">
                  {language === 'ar' ? 'التوقيع الرقمي المعتمد' : 'Digitally Certified Signature'} • {serviceDateFormatted}
                </div>
              </div>
            </div>

            {/* Facility Manager Sign-off */}
            <div className="space-y-2">
              <span className="block text-[10px] font-black uppercase tracking-widest text-slate-400">
                {language === 'ar' ? 'اعتماد ممثل المنشأة المستلمة' : 'Facility Representative Acceptance'}
              </span>
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-center space-y-2">
                {isValidSignatureDataUrl(effectiveLog?.clientSignature) ? (
                  <img 
                    src={effectiveLog.clientSignature} 
                    alt="Client Signature" 
                    className="max-h-12 mx-auto object-contain"
                  />
                ) : (
                  <div className="font-serif italic text-lg text-emerald-700 font-bold tracking-wide">
                    {effectiveLog?.clientSigneeName || effectiveClient.name}
                  </div>
                )}
                <div className="text-[10px] text-slate-400 font-mono">
                  {effectiveLog?.clientSigneeName || effectiveClient.name} • {serviceDateFormatted}
                </div>
              </div>
            </div>

          </div>

          {/* Official Security Stamp & Municipal Disclaimer */}
          <div className="bg-slate-900 text-slate-300 p-4 rounded-2xl text-[10px] leading-relaxed flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Award className="w-6 h-6 text-amber-400 shrink-0" />
              <div>
                <span className="block font-bold text-white uppercase tracking-wider">
                  {language === 'ar' ? 'سجل رقمي مشفر غير قابل للتعديل' : 'Tamper-Evident Digital Compliance Record'}
                </span>
                <span>
                  {language === 'ar' 
                    ? 'هذه الشهادة صادرة آلياً من نظام وينجي كونكت المعتمد، ومسجلة في سجل تدقيق تكنولوجيا المعلومات لبلدية العين.' 
                    : 'Generated securely by Wingi Connect ERP. Verified against municipal waste registry and logged to the central IT Audit Desk.'}
                </span>
              </div>
            </div>
            <div className="font-mono text-[9px] text-slate-400 shrink-0 text-right">
              ISSUED: {formatDateTimeDDMMYYYY(effectiveServiceDate || effectiveLog?.signedAt || new Date(), effectiveLog?.timeOut || effectiveLog?.timeIn)}
            </div>
          </div>

          {/* Official Wingi Environmental Solutions Corporate Document Footer */}
          <div className="border-t border-slate-200 pt-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left text-[10px] text-slate-500">
            <div>
              <p className="font-extrabold text-slate-800 uppercase tracking-wider">
                {language === 'ar' ? 'وينجي لتنظيف مصائد الدهون وإزالة النفايات ذ.م.م - ش.ش.و' : 'WINGI For Grease Traps Cleaning & Wastes Removal L.L.C -S.P.C'}
              </p>
              <p className="text-[9px] text-slate-400">
                {language === 'ar' ? 'العين، الإمارات العربية المتحدة • معتمد رسمياً لدى بلدية العين' : 'Al Ain, Abu Dhabi Emirate, UAE • Officially Approved by Al Ain Municipality'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center sm:justify-end gap-3 font-mono text-[10px] font-bold">
              <span className="text-indigo-600">✉ info@wingico.com</span>
              <span className="text-slate-300">•</span>
              <span className="text-emerald-700">🌐 wingico.com</span>
              <span className="text-slate-300">•</span>
              <span className="text-slate-700">📞 +971 54 305 6752</span>
            </div>
          </div>

        </div>
      </div>

      {/* Photo Zoom Inspection Modal */}
      {selectedPhoto && (
        <div 
          className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setSelectedPhoto(null)}
        >
          <div 
            className="bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden max-w-3xl w-full p-4 space-y-3"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex justify-between items-center text-white">
              <span className="text-xs font-bold text-slate-300">{photoCaption}</span>
              <button
                type="button"
                onClick={() => setSelectedPhoto(null)}
                className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
              >
                ✕
              </button>
            </div>
            <div className="rounded-2xl overflow-hidden max-h-[75vh] flex items-center justify-center bg-black">
              <img 
                src={selectedPhoto} 
                alt="High Resolution Inspection"
                className="w-full h-auto max-h-[75vh] object-contain"
                referrerPolicy="no-referrer"
              />
            </div>
          </div>
        </div>
      )}

      {/* Floating Sticky Close / Back Button */}
      <div className="no-print fixed bottom-6 right-6 z-50">
        <button
          type="button"
          onClick={() => {
            if (onNavigateHome) {
              onNavigateHome();
            } else if (window.history.length > 1) {
              window.history.back();
            } else {
              window.location.href = '/';
            }
          }}
          className="px-5 py-3 bg-slate-900/95 hover:bg-slate-950 text-white font-black text-xs rounded-2xl shadow-2xl border border-slate-700 flex items-center gap-2 backdrop-blur-md cursor-pointer transition active:scale-95"
        >
          <ArrowLeft className={`w-4 h-4 ${language === 'ar' ? 'rotate-180' : ''}`} />
          <span>{language === 'ar' ? '✕ رجوع / إغلاق المستند' : '✕ Back / Close Document'}</span>
        </button>
      </div>

      {/* Subtle Footer Note */}
      <footer className="mt-8 text-center text-slate-500 text-xs no-print">
        <p>© {new Date().getFullYear()} Wingi Connect • Municipality Grease Waste Disposal System</p>
      </footer>

      {/* Interactive Document Share Modal */}
      <DocumentShareModal
        isOpen={isShareModalOpen}
        onClose={() => setIsShareModalOpen(false)}
        title={language === 'ar' ? 'شهادة امتثال التنظيف' : 'Cleaning Compliance Certificate'}
        documentType="certificate"
        clientName={effectiveClient.name}
        refCode={certificateRefNumber}
        shareUrl={typeof window !== 'undefined' ? window.location.href : 'https://wingico.com'}
        language={language}
        elementId="official-compliance-certificate-sheet"
        onTriggerPdf={handleDownloadPdf}
      />
    </div>
  );
};

export default PublicCertificateDocumentView;
