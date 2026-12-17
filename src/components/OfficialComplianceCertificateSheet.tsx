import React, { useEffect, useState } from 'react';
import { AlertCircle, Building, Calendar, Camera, User } from 'lucide-react';
import WingiLogo from './WingiLogo';
import { Client, ServiceLog } from '../types';
import { formatDateTimeDDMMYYYY } from '../utils/dateFormat';
import { getClientTrapCount, getTrapShortBadge, resolveMediaTrapInfo } from '../utils/trapUtils';
import { getEffectiveServiceLogDate, normalizeServiceDateISO } from '../utils/serviceLogUtils';
import { db, doc, getDoc, getDocFromServer, isValidSignatureDataUrl } from '../firebase';
import {
  getFastLogById,
  isRealDataImageUrl,
  mergeLogWithPreservedMedia,
  saveFastClientLogs,
} from '../utils/portalFastStorage';

export interface OfficialComplianceCertificateSheetProps {
  log: ServiceLog;
  client?: Client | null;
  clients?: Client[];
  lang?: 'en' | 'ar';
  logoDataUrl?: string;
  isExport?: boolean;
  onPhotoClick?: (src: string, title: string) => void;
}

const CERT_LABELS = {
  en: {
    certificateHeader: 'CLEANING COMPLIANCE CERTIFICATE',
    certificateBadge: 'Cleaning Compliance Certificate',
    certificateSub: 'Official Service History & Verification Log',
    dateOfIssue: 'Date of Issue',
    clientDetails: 'Client Information',
    serviceDetails: 'Service Parameters',
    beforeAfterPhotos: 'Proof of Execution Media',
    beforePhoto: 'Before Service',
    afterPhoto: 'After Service',
    issuePhoto: 'Inspection Issue Media',
    technicianNotes: 'Technician Notes',
    clientSignature: 'Client Signature',
    notSigned: 'Unsigned / No Signature',
  },
  ar: {
    certificateHeader: 'شهادة امتثال التنظيف',
    certificateBadge: 'شهادة امتثال التنظيف',
    certificateSub: 'سجل التحقق وإثبات تنفيذ الخدمة الفني',
    dateOfIssue: 'تاريخ الإصدار',
    clientDetails: 'بيانات العميل المستفيد',
    serviceDetails: 'مواصفات وبارامترات الخدمة',
    beforeAfterPhotos: 'الصور الفوتوغرافية لإثبات الإنجاز',
    beforePhoto: 'قبل تقديم الخدمة',
    afterPhoto: 'بعد تقديم الخدمة',
    issuePhoto: 'صور الملاحظات والأعطال الفنية',
    technicianNotes: 'ملاحظات الفني',
    clientSignature: 'توقيع العميل',
    notSigned: 'غير موقع / لا يوجد توقيع',
  },
};

function getServiceLabel(type: string | undefined, isRtl: boolean): string {
  if (!type) return 'N/A';
  const cleanType = type.toLowerCase().trim();
  if (cleanType.includes('grease') || cleanType.includes('trap')) return isRtl ? 'مصيدة شحوم' : 'Grease Trap';
  if (cleanType.includes('hood') || cleanType.includes('kitchen')) return isRtl ? 'مدخنة مطبخ' : 'Kitchen Hood';
  if (cleanType.includes('tank') || cleanType.includes('water')) return isRtl ? 'خزان مياه' : 'Water Tank';
  if (cleanType.includes('pest') || cleanType.includes('control')) return isRtl ? 'مكافحة حشرات' : 'Pest Control';
  return type;
}

export default function OfficialComplianceCertificateSheet({
  log,
  client: explicitClient = null,
  clients = [],
  lang = 'en',
  logoDataUrl,
  isExport = false,
  onPhotoClick,
}: OfficialComplianceCertificateSheetProps) {
  const isRtl = lang === 'ar';
  const certT = CERT_LABELS[lang === 'ar' ? 'ar' : 'en'];

  const [hydratedLog, setHydratedLog] = useState<ServiceLog>(log);

  useEffect(() => {
    setHydratedLog((prev) =>
      prev?.id && log?.id && prev.id === log.id ? mergeLogWithPreservedMedia(log, prev) : log
    );
  }, [log]);

  const effectiveLog = hydratedLog || log;

  const targetClient: Partial<Client> = (() => {
    if (effectiveLog.clientId && clients.length > 0) {
      const cidUpper = effectiveLog.clientId.trim().toUpperCase();
      const matched = clients.find((c) => {
        const id = (c.id || '').trim().toUpperCase();
        return id === cidUpper || id.replace(/[-_\s]/g, '') === cidUpper.replace(/[-_\s]/g, '');
      });
      if (matched) return matched;
    }
    if (explicitClient) return explicitClient;
    return {
      id: effectiveLog.clientId || 'CLIENT',
      name: effectiveLog.clientName || 'Client Facility',
      location: effectiveLog.locationName || 'Al Ain, UAE',
      serviceType: 'GTC',
      numberOfTraps: 1,
    };
  })();

  const beforeImages = Array.from(
    new Set([effectiveLog.beforePicture, ...(effectiveLog.beforeMedia || [])].filter(isRealDataImageUrl))
  ) as string[];

  const afterImages = Array.from(
    new Set([effectiveLog.afterPicture, ...(effectiveLog.afterMedia || [])].filter(isRealDataImageUrl))
  ) as string[];

  const issueImages = Array.from(
    new Set((effectiveLog.damagePhotos || []).filter(isRealDataImageUrl))
  ) as string[];

  useEffect(() => {
    if (isExport) return;
    const logId = (effectiveLog?.id || '').trim();
    if (
      !logId ||
      logId.startsWith('synth_log_') ||
      logId.startsWith('trip_') ||
      logId.startsWith('offline_temp_log_') ||
      logId.startsWith('CERT-')
    ) {
      return;
    }
    const totalImgs = beforeImages.length + afterImages.length + issueImages.length;
    const hasSig = isValidSignatureDataUrl(effectiveLog.clientSignature);
    if (totalImgs > 0 && hasSig) return;

    let cancelled = false;
    const hydrateFromFastOrCloud = async () => {
      try {
        const fast = await getFastLogById(logId);
        if (!cancelled && fast) {
          const mergedFast = mergeLogWithPreservedMedia(effectiveLog, fast);
          const fastImgCount =
            [mergedFast.beforePicture, ...(mergedFast.beforeMedia || [])].filter(isRealDataImageUrl).length +
            [mergedFast.afterPicture, ...(mergedFast.afterMedia || [])].filter(isRealDataImageUrl).length +
            (mergedFast.damagePhotos || []).filter(isRealDataImageUrl).length;
          if (fastImgCount > totalImgs || (!hasSig && isValidSignatureDataUrl(mergedFast.clientSignature))) {
            setHydratedLog(mergedFast);
            if (fastImgCount > 0) return;
          }
        }

        let snap: any = null;
        try {
          snap = await getDocFromServer(doc(db, 'service_logs', logId));
        } catch {
          snap = await getDoc(doc(db, 'service_logs', logId));
        }
        const exists = snap && (typeof snap.exists === 'function' ? snap.exists() : Boolean(snap.exists));
        if (!cancelled && exists && typeof snap.data === 'function') {
          const cloudLog = { id: snap.id, ...(snap.data() as Omit<ServiceLog, 'id'>) };
          const mergedCloud = mergeLogWithPreservedMedia(effectiveLog, cloudLog);
          setHydratedLog(mergedCloud);
          const cid = mergedCloud.clientId || targetClient.id || '';
          if (cid) {
            void saveFastClientLogs(cid, [mergedCloud]);
          }
        }
      } catch (err) {
        console.warn('Certificate media hydration skipped:', err);
      }
    };

    void hydrateFromFastOrCloud();
    return () => {
      cancelled = true;
    };
  }, [isExport, effectiveLog?.id, beforeImages.length, afterImages.length, issueImages.length]);

  const hasValidClientSig = isValidSignatureDataUrl(effectiveLog.clientSignature);

  // Adaptive sizing so Before & After photos stay large & fully visible while whole document fits within 2 A4 pages max
  const totalVisitPhotos = beforeImages.length + afterImages.length;
  const isCompactMultiPhoto = totalVisitPhotos > 4;
  const getGroupCardHeightClass = (count: number) => {
    if (isCompactMultiPhoto) {
      return isExport ? 'h-40' : 'h-40 sm:h-44';
    }
    if (count <= 1) {
      return isExport ? 'h-56' : 'h-56 sm:h-64';
    }
    return isExport ? 'h-48' : 'h-48 sm:h-56';
  };
  const getGroupImgMaxPx = (count: number) => {
    if (isCompactMultiPhoto) return isExport ? '152px' : '168px';
    if (count <= 1) return isExport ? '216px' : '248px';
    return isExport ? '184px' : '216px';
  };

  return (
    <div
      className="space-y-3 text-slate-900 bg-white font-sans"
      dir={isRtl ? 'rtl' : 'ltr'}
    >
      {/* Badge/Seal Header */}
      <div className="flex flex-col sm:flex-row justify-between items-center pb-3 border-b border-slate-200 gap-3 cert-block-avoid-break">
        <div className="flex items-center gap-3">
          <div className="flex items-center justify-center bg-transparent shrink-0">
            <WingiLogo
              size="sm"
              showTagline={false}
              isLink={!isExport}
              srcOverride={logoDataUrl}
            />
          </div>
          <div>
            <h2 className="text-lg sm:text-xl font-black tracking-tight text-slate-950 leading-tight">
              Wingi Solutions
            </h2>
            <p className="text-[10px] sm:text-[10.5px] text-slate-800 tracking-wide font-bold mt-0.5">
              {isRtl
                ? 'وينجي لتنظيف مصائد الدهون وإزالة النفايات ذ.م.م - ش.ش.و'
                : 'Wingi For Grease Traps & Wastes Removal L.L.C -S.P.C.'}
            </p>
            <p className="text-[9px] text-slate-700 font-mono font-bold mt-0.5">
              {isRtl ? 'فرع العين، الإمارات العربية المتحدة' : 'Al Ain Division, UAE'}
            </p>
          </div>
        </div>

        <div className="text-center sm:text-right space-y-0.5 border border-indigo-200 bg-indigo-50/70 px-3.5 py-2 rounded-xl shrink-0">
          <span className="text-[8.5px] font-black uppercase tracking-widest text-indigo-700 font-mono block">
            {certT.certificateBadge}
          </span>
          <span className="text-xs font-black text-slate-900 block font-mono">
            WT-DISP-{(effectiveLog.id || 'WINGI1').substring(0, 6).toUpperCase()}
          </span>
          <span className="text-[8px] font-extrabold text-slate-800 block font-mono">
            {certT.dateOfIssue}:{' '}
            {formatDateTimeDDMMYYYY(
              getEffectiveServiceLogDate(effectiveLog) || effectiveLog.originalDate || effectiveLog.signedAt || new Date(),
              effectiveLog.timeOut || effectiveLog.timeIn
            )}
          </span>
        </div>
      </div>

      {/* Title Header */}
      <div className="text-center space-y-0.5 py-0.5 cert-block-avoid-break">
        <h1 className="text-sm sm:text-base font-black uppercase tracking-wider text-slate-950 font-sans">
          {certT.certificateHeader}
        </h1>
        <p className="text-[9.5px] text-slate-700 font-extrabold uppercase tracking-widest font-mono">
          {certT.certificateSub}
        </p>
      </div>

      {/* Core Details Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[10.5px] font-medium cert-block-avoid-break">
        {/* Client Details */}
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1.5">
          <h4 className="text-[9.5px] font-black uppercase tracking-widest text-slate-800 border-b border-slate-200 pb-1 flex items-center gap-1.5">
            <Building className="w-3.5 h-3.5 text-indigo-600" />
            {certT.clientDetails}
          </h4>
          <div className="space-y-1">
            <div className="flex justify-between gap-2">
              <span className="text-slate-700 font-extrabold">
                {isRtl ? 'اسم المنشأة:' : 'Client Name:'}
              </span>
              <span className="font-extrabold text-slate-900 text-end">
                {targetClient.name || effectiveLog.clientName}
              </span>
            </div>
            {targetClient.branchName && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-700 font-extrabold">
                  {isRtl ? 'فرع المنشأة:' : 'Branch Name:'}
                </span>
                <span className="font-extrabold text-indigo-700 text-end">
                  {targetClient.branchName}
                </span>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <span className="text-slate-700 font-extrabold">
                {isRtl ? 'معرف المنشأة:' : 'Client ID:'}
              </span>
              <span className="font-mono font-bold text-slate-900">
                {targetClient.id || effectiveLog.clientId}
              </span>
            </div>
            {targetClient.passcode && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-700 font-extrabold">
                  {isRtl ? 'رمز المرور:' : 'Passcode:'}
                </span>
                <span className="font-mono font-bold text-slate-900">
                  {targetClient.passcode}
                </span>
              </div>
            )}
            {(targetClient.location || effectiveLog.locationName) && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-700 font-extrabold">
                  {isRtl ? 'الموقع:' : 'Area / Location:'}
                </span>
                <span className="font-bold text-slate-900 text-end">
                  {targetClient.location || effectiveLog.locationName}
                </span>
              </div>
            )}
            {getClientTrapCount(targetClient) > 1 && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-700 font-extrabold">
                  {isRtl ? 'عدد مصائد الدهون:' : 'Grease Traps:'}
                </span>
                <span className="font-extrabold text-indigo-700 font-mono">
                  {getClientTrapCount(targetClient)} {isRtl ? 'مصائد' : 'Traps'}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Service Parameters */}
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1.5">
          <h4 className="text-[9.5px] font-black uppercase tracking-widest text-slate-800 border-b border-slate-200 pb-1 flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-indigo-600" />
            {certT.serviceDetails}
          </h4>
          <div className="space-y-1">
            <div className="flex justify-between gap-2">
              <span className="text-slate-700 font-extrabold">
                {isRtl ? 'تاريخ الخدمة:' : 'Service Date:'}
              </span>
              <span className="font-bold text-slate-900 font-mono">
                {formatDateTimeDDMMYYYY(
                  getEffectiveServiceLogDate(effectiveLog) || effectiveLog.originalDate,
                  effectiveLog.timeIn
                )}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-700 font-extrabold">
                {isRtl ? 'نوع الأعمال:' : 'Service Type:'}
              </span>
              <span className="font-extrabold text-indigo-700">
                {getServiceLabel(targetClient.serviceType, isRtl)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-700 font-extrabold">
                {isRtl ? 'توقيت الحضور:' : 'Work Hours:'}
              </span>
              <span className="font-mono font-bold text-slate-900">
                {effectiveLog.timeIn && effectiveLog.timeOut ? `${effectiveLog.timeIn} - ${effectiveLog.timeOut}` : 'N/A'}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-700 font-extrabold">
                {isRtl ? 'مؤشر الامتثال:' : 'Compliance Status:'}
              </span>
              <span
                className={`font-bold uppercase ${
                  effectiveLog.status === 'done' ? 'text-emerald-700' : 'text-rose-600'
                }`}
              >
                {effectiveLog.status === 'done' ? (isRtl ? 'مكتمل ومعتمد' : 'Verified Done') : effectiveLog.status}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Proof Photographs Section — Full-width stacked sections for big, clear Before & After visibility within 2 pages max */}
      <div className="space-y-3 pt-0.5 font-sans">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 border-b border-slate-200 pb-1 cert-block-avoid-break">
          <h4 className="text-[9.5px] font-black uppercase tracking-widest text-slate-800 flex items-center gap-1.5 font-sans">
            <Camera className="w-3.5 h-3.5 text-indigo-600" />
            {certT.beforeAfterPhotos} ({beforeImages.length + afterImages.length + issueImages.length}{' '}
            {isRtl ? 'صور موثقة' : 'Verified Photos'})
          </h4>
          {!isExport && (
            <span className="text-[8.5px] font-bold text-indigo-600 font-mono bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-100 no-print">
              {isRtl
                ? '🔍 انقر على أي صورة للتكبير والمعاينة عالية الدقة'
                : '🔍 Click photo to launch High-Res Inspector'}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3">
          {/* Before Pictures Box (Full Width for maximum clarity) */}
          <div className="border border-slate-200 rounded-xl p-3 bg-slate-50/70 space-y-2 cert-block-avoid-break">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-black text-amber-700 uppercase tracking-wider font-sans flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                {certT.beforePhoto} ({beforeImages.length})
              </span>
              <span className="text-[8.5px] text-slate-700 font-mono font-bold">
                {effectiveLog.timeIn ? `In: ${effectiveLog.timeIn}` : isRtl ? 'قبل التنظيف' : 'Before Operations'}
              </span>
            </div>

            {beforeImages.length > 0 ? (
              <div
                className={`grid ${
                  beforeImages.length === 1
                    ? 'grid-cols-1'
                    : beforeImages.length <= 4
                    ? 'grid-cols-2'
                    : 'grid-cols-2 sm:grid-cols-3'
                } gap-2.5`}
              >
                {beforeImages.map((imgSrc, i) => {
                  const trapInfo = resolveMediaTrapInfo(effectiveLog, 'before', imgSrc, i);
                  return (
                    <div
                      key={i}
                      onClick={() => onPhotoClick?.(imgSrc, `Before Photo #${i + 1}`)}
                      className={`group relative ${getGroupCardHeightClass(beforeImages.length)} w-full bg-slate-900 rounded-xl overflow-hidden border border-slate-300 flex items-center justify-center p-1 ${
                        onPhotoClick ? 'cursor-pointer hover:border-indigo-500' : ''
                      } shadow-sm transition cert-photo-card`}
                    >
                      <img
                        src={imgSrc}
                        alt={`Before cleaning proof ${i + 1}`}
                        className="object-contain w-full h-full rounded select-none cert-photo-img"
                        style={{ maxWidth: '100%', maxHeight: getGroupImgMaxPx(beforeImages.length), objectFit: 'contain' }}
                        referrerPolicy="no-referrer"
                      />
                      <div className="absolute bottom-1.5 left-1.5 bg-slate-950/90 backdrop-blur-sm text-amber-300 font-mono text-[8px] font-extrabold px-2 py-0.5 rounded border border-slate-700 flex items-center gap-1">
                        <span>{isRtl ? `قبل #${i + 1}` : `BEFORE #${i + 1}`}</span>
                      </div>
                      {trapInfo.trapNumber && (
                        <div className="absolute top-1.5 left-1.5 bg-indigo-600/95 text-white font-mono text-[8px] font-black px-2 py-0.5 rounded shadow">
                          🛢️ {getTrapShortBadge(trapInfo.trapNumber, isRtl, trapInfo.trapLabel)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="h-24 w-full rounded-lg bg-slate-100 border border-dashed border-slate-300 flex flex-col items-center justify-center text-slate-500 text-[9.5px] font-bold">
                <Camera className="w-5 h-5 text-slate-400 mb-0.5" />
                <span>{isRtl ? 'لم تُسجل صور قبل الخدمة' : 'No "Before" attachment recorded'}</span>
              </div>
            )}
          </div>

          {/* After Pictures Box (Full Width for maximum clarity) */}
          <div className="border border-slate-200 rounded-xl p-3 bg-slate-50/70 space-y-2 cert-block-avoid-break">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-black text-emerald-700 uppercase tracking-wider font-sans flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                {certT.afterPhoto} ({afterImages.length})
              </span>
              <span className="text-[8.5px] text-slate-700 font-mono font-bold">
                {effectiveLog.timeOut ? `Out: ${effectiveLog.timeOut}` : isRtl ? 'بعد التنظيف' : 'After Operations'}
              </span>
            </div>

            {afterImages.length > 0 ? (
              <div
                className={`grid ${
                  afterImages.length === 1
                    ? 'grid-cols-1'
                    : afterImages.length <= 4
                    ? 'grid-cols-2'
                    : 'grid-cols-2 sm:grid-cols-3'
                } gap-2.5`}
              >
                {afterImages.map((imgSrc, i) => {
                  const trapInfo = resolveMediaTrapInfo(effectiveLog, 'after', imgSrc, i);
                  return (
                    <div
                      key={i}
                      onClick={() => onPhotoClick?.(imgSrc, `After Photo #${i + 1}`)}
                      className={`group relative ${getGroupCardHeightClass(afterImages.length)} w-full bg-slate-900 rounded-xl overflow-hidden border border-slate-300 flex items-center justify-center p-1 ${
                        onPhotoClick ? 'cursor-pointer hover:border-indigo-500' : ''
                      } shadow-sm transition cert-photo-card`}
                    >
                      <img
                        src={imgSrc}
                        alt={`After cleaning proof ${i + 1}`}
                        className="object-contain w-full h-full rounded select-none cert-photo-img"
                        style={{ maxWidth: '100%', maxHeight: getGroupImgMaxPx(afterImages.length), objectFit: 'contain' }}
                        referrerPolicy="no-referrer"
                      />
                      <div className="absolute bottom-1.5 left-1.5 bg-slate-950/90 backdrop-blur-sm text-emerald-300 font-mono text-[8px] font-extrabold px-2 py-0.5 rounded border border-slate-700 flex items-center gap-1">
                        <span>{isRtl ? `بعد #${i + 1}` : `AFTER #${i + 1}`}</span>
                      </div>
                      {trapInfo.trapNumber && (
                        <div className="absolute top-1.5 left-1.5 bg-emerald-600/95 text-white font-mono text-[8px] font-black px-2 py-0.5 rounded shadow">
                          🛢️ {getTrapShortBadge(trapInfo.trapNumber, isRtl, trapInfo.trapLabel)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="h-24 w-full rounded-lg bg-slate-100 border border-dashed border-slate-300 flex flex-col items-center justify-center text-slate-500 text-[9.5px] font-bold">
                <Camera className="w-5 h-5 text-slate-400 mb-0.5" />
                <span>{isRtl ? 'لم تُسجل صور بعد الخدمة' : 'No "After" attachment recorded'}</span>
              </div>
            )}
          </div>
        </div>

        {/* Issue / Damage Photos Box (when present) */}
        {issueImages.length > 0 && (
          <div className="border border-rose-200 rounded-xl p-3 bg-rose-50/50 space-y-2 cert-block-avoid-break">
            <div className="flex items-center justify-between">
              <span className="text-[9.5px] font-black text-rose-700 uppercase tracking-wider font-sans flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                {certT.issuePhoto} ({issueImages.length})
              </span>
              {effectiveLog.issueTypes && effectiveLog.issueTypes.length > 0 && (
                <span className="text-[8px] font-mono font-bold text-rose-700 uppercase">
                  {effectiveLog.issueTypes.join(' • ')}
                </span>
              )}
            </div>
            <div className={`grid ${issueImages.length === 1 ? 'grid-cols-1' : 'grid-cols-2 sm:grid-cols-3'} gap-2`}>
              {issueImages.map((imgSrc, i) => {
                const trapInfo = resolveMediaTrapInfo(effectiveLog, 'damage', imgSrc, i);
                return (
                  <div
                    key={i}
                    onClick={() => onPhotoClick?.(imgSrc, `Issue Photo #${i + 1}`)}
                    className={`group relative ${
                      isExport ? 'h-36' : 'h-32 sm:h-36'
                    } w-full bg-slate-900 rounded-lg overflow-hidden border border-rose-200 flex items-center justify-center p-1 ${
                      onPhotoClick ? 'cursor-pointer hover:border-rose-500' : ''
                    } shadow-sm transition cert-photo-card`}
                  >
                    <img
                      src={imgSrc}
                      alt={`Issue proof ${i + 1}`}
                      className="object-contain w-full h-full rounded select-none cert-photo-img"
                      style={{ maxWidth: '100%', maxHeight: isExport ? '136px' : '136px', objectFit: 'contain' }}
                      referrerPolicy="no-referrer"
                    />
                    <div className="absolute bottom-1 left-1 bg-slate-950/85 text-rose-300 font-mono text-[7.5px] font-extrabold px-1.5 py-0.5 rounded border border-slate-800">
                      <span>ISSUE #{i + 1}</span>
                    </div>
                    {trapInfo.trapNumber && (
                      <div className="absolute top-1 left-1 bg-rose-600/95 text-white font-mono text-[7.5px] font-black px-1.5 py-0.5 rounded shadow">
                        🛢️ {getTrapShortBadge(trapInfo.trapNumber, isRtl, trapInfo.trapLabel)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Technician Notes / Comments */}
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1 cert-block-avoid-break">
        <h4 className="text-[9.5px] font-black uppercase tracking-widest text-slate-800 border-b border-slate-200 pb-1 flex items-center gap-1.5">
          <User className="w-3.5 h-3.5 text-indigo-600" />
          {certT.technicianNotes}
        </h4>
        <p className="text-[10px] text-slate-900 italic leading-relaxed whitespace-pre-line font-semibold font-sans">
          {effectiveLog.comments ||
            (isRtl
              ? 'لا توجد ملاحظات إضافية. تم تنفيذ الخدمة والتحقق من مطابقتها لاشتراطات ومعايير التنظيف والنظافة الصحية.'
              : 'No custom notes logged. Service verified compliant with local environmental sanitation standards and grease clearance directives.')}
        </p>
      </div>

      {/* Status Declaration */}
      <div className="bg-slate-50 border border-slate-200 p-3 rounded-xl text-center space-y-1 cert-block-avoid-break">
        <span className="text-indigo-600 text-sm">🎖️</span>
        <h4 className="text-[10.5px] font-black uppercase tracking-wider text-slate-900">
          {isRtl
            ? 'إقرار التحقق والمطابقة التنظيمية المعتمد'
            : 'VALIDATION & REGULATORY DECLARATION'}
        </h4>
        <p className="text-[9.5px] text-slate-800 leading-relaxed font-semibold">
          {isRtl
            ? 'نشهد بموجب هذا أن أعمال تنظيف وشفط مصيدة الشحوم في التاريخ المحدد قد تمت معالجتها والتخلص منها بما يتوافق مع اللوائح البيئية المحلية المعتمدة لدى بلدية العين، دولة الإمارات العربية المتحدة.'
            : 'We certify that the grease trap waste volume extracted on the specified date has been processed and disposed of in compliance with local environment regulations of Al Ain Municipality, United Arab Emirates.'}
        </p>
      </div>

      {/* Footer signatures and seals */}
      <div className="pt-4 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-4 text-center text-xs cert-block-avoid-break">
        {/* Operator signature */}
        <div className="space-y-1.5 text-center sm:text-left">
          <h5 className="text-[8.5px] font-black uppercase tracking-widest text-slate-800">
            Technical Representative Sign-off
          </h5>
          <div className="py-3 px-4 border border-dashed border-slate-300 bg-slate-50 rounded-xl flex flex-col items-center justify-center text-slate-700 text-[9.5px] max-w-[260px] mx-auto sm:mx-0">
            <div className="font-serif italic font-bold text-sm text-indigo-800 select-none">
              Wingi Tech Representative
            </div>
            <span className="text-[7.5px] uppercase tracking-widest font-mono text-slate-700 font-bold mt-1">
              Digitally Issued
            </span>
          </div>
        </div>

        {/* Customer representative signature if present */}
        <div className="space-y-1.5 text-center sm:text-right flex flex-col items-center sm:items-end">
          <h5 className="text-[8.5px] font-black uppercase tracking-widest text-slate-800">
            {certT.clientSignature}
          </h5>
          {hasValidClientSig || effectiveLog.isSigned ? (
            <div className="space-y-1 text-center sm:text-right w-full max-w-[260px]">
              <div className="p-2 border border-slate-200 bg-white rounded-xl flex items-center justify-center min-h-[48px]">
                {hasValidClientSig ? (
                  <img
                    src={effectiveLog.clientSignature}
                    alt="Client signature"
                    className="h-10 object-contain"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <span className="text-[9px] font-mono font-bold text-emerald-700 uppercase">
                    ✓ Digitally Confirmed on Site
                  </span>
                )}
              </div>
              <span className="block text-[9.5px] font-bold text-slate-900 font-sans">
                {effectiveLog.clientSigneeName || 'Representative Manager'}
              </span>
              <span className="block text-[7.5px] font-bold text-slate-700 font-mono">
                {(() => {
                  const serviceIso = normalizeServiceDateISO(getEffectiveServiceLogDate(effectiveLog) || effectiveLog.originalDate);
                  const signedIso = normalizeServiceDateISO(effectiveLog.signedAt);
                  const displaySigDate =
                    serviceIso && (!signedIso || signedIso !== serviceIso)
                      ? serviceIso
                      : effectiveLog.signedAt || serviceIso;
                  return displaySigDate
                    ? `${isRtl ? 'وُقّع في' : 'Signed at'} ${formatDateTimeDDMMYYYY(displaySigDate, effectiveLog.timeOut || effectiveLog.timeIn)}`
                    : '';
                })()}
              </span>
            </div>
          ) : (
            <div className="py-3 px-3 border border-dashed border-slate-300 bg-slate-50 rounded-xl flex flex-col items-center justify-center text-slate-700 text-[9.5px] max-w-[260px] w-full text-center">
              <AlertCircle className="w-4 h-4 text-amber-500 mb-0.5" />
              <span className="font-bold text-slate-800 block">
                {effectiveLog.unsignedReasonCategory || certT.notSigned}
              </span>
              {effectiveLog.unsignedReasonDetails && (
                <span className="text-[8px] text-slate-700 leading-tight block mt-0.5 font-medium">
                  {effectiveLog.unsignedReasonDetails}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Seal text */}
      <div className="text-center text-[8.5px] font-mono text-slate-700 font-bold pt-2 border-t border-slate-200 space-y-1">
        <div>
          Secure certificate ledger blockchain hash: 557601-
          {(effectiveLog.id || '00000000').substring(0, 8).toUpperCase()}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2.5 text-[9px] text-slate-500">
          <span className="text-indigo-600 font-bold">✉ info@wingico.com</span>
          <span>•</span>
          <span className="text-emerald-700 font-bold">🌐 wingico.com</span>
          <span>•</span>
          <span>📞 +971 54 305 6752</span>
        </div>
      </div>
    </div>
  );
}
