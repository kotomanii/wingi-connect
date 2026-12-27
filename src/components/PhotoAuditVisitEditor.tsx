import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  Layers,
  PenTool,
  RefreshCw,
  Save,
  SkipForward,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { Client } from '../types';
import { useLanguage } from '../utils/LanguageContext';
import {
  AuditedPhoto,
  DraftServiceVisit,
  PhotoServiceRole,
  UNSIGNED_HISTORICAL_REASONS,
} from '../utils/photoAuditUtils';
import { getClientTrapCount, getTrapDisplayLabel } from '../utils/trapUtils';
import SearchableClientSelect from './SearchableClientSelect';
import SaveActionButton from './SaveActionButton';

const ISSUE_TYPE_OPTIONS = [
  { key: 'BLOCKAGE ON MAIN DRAINAGE', en: 'Blockage on Main Drainage', ar: 'انسداد في الصرف الرئيسي' },
  { key: 'BLOCKAGE ON GREASE TRAP', en: 'Blockage on Grease Trap', ar: 'انسداد في مصيدة الشحوم' },
  { key: 'DAMAGED GREASE TRAP', en: 'Damaged Grease Trap', ar: 'تلف في مصيدة الشحوم' },
  { key: 'BROKEN / MISSING COVER', en: 'Broken / Missing Cover', ar: 'غطاء مكسور أو مفقود' },
  { key: 'FOUL ODOR / BACKFLOW', en: 'Foul Odor / Backflow', ar: 'روائح كريهة / ارتداد مياه' },
  { key: 'INACCESSIBLE SITE / LOCKED', en: 'Inaccessible Site / Locked', ar: 'الموقع مغلق / تعذر الوصول' },
];

interface PhotoAuditVisitEditorProps {
  visit: DraftServiceVisit;
  photos: AuditedPhoto[];
  clients: Client[];
  isReadOnly: boolean;
  isSaving: boolean;
  hasNext?: boolean;
  onChangeVisit: (visitId: string, patch: Partial<DraftServiceVisit>) => void;
  onChangePhotoRole: (photoId: string, role: PhotoServiceRole) => void;
  onChangePhotoTrap: (photoId: string, trapNumber: number) => void;
  onChangePhotoDateTime?: (photoId: string, newDate: string, newTime?: string) => void;
  onReassignPhotoClient: (photoId: string, newClientId: string) => void;
  onReassignVisitClient?: (visitId: string, newClientId: string) => void;
  onDeletePhoto: (photoId: string) => void;
  onSaveVisit: (visit: DraftServiceVisit, advanceNext?: boolean) => void;
  onSkipVisit: (visit: DraftServiceVisit) => void;
  onCompareConflict?: (visit: DraftServiceVisit) => void;
  onDeleteVisit: (visit: DraftServiceVisit) => void;
  onInspectPhoto: (photo: AuditedPhoto) => void;
  onClose?: () => void;
}

export default function PhotoAuditVisitEditor({
  visit,
  photos,
  clients,
  isReadOnly,
  isSaving,
  hasNext = false,
  onChangeVisit,
  onChangePhotoRole,
  onChangePhotoTrap,
  onChangePhotoDateTime,
  onReassignPhotoClient,
  onReassignVisitClient,
  onDeletePhoto,
  onSaveVisit,
  onSkipVisit,
  onCompareConflict,
  onDeleteVisit,
  onInspectPhoto,
  onClose,
}: PhotoAuditVisitEditorProps) {
  const { language } = useLanguage();
  const isAr = language === 'ar';

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [isEditingSignature, setIsEditingSignature] = useState(!visit.clientSignature);

  const clientObj = clients.find((c) => c.id === visit.clientId) || null;
  const trapCount = getClientTrapCount(clientObj);
  const trapIndices = Array.from({ length: trapCount }, (_, i) => i + 1);

  useEffect(() => {
    setIsEditingSignature(!visit.clientSignature);
  }, [visit.id]);

  useEffect(() => {
    if (visit.status === 'done' && visit.isSigned && isEditingSignature && canvasRef.current) {
      const timer = setTimeout(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        canvas.width = canvas.offsetWidth || 380;
        canvas.height = canvas.offsetHeight || 110;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(16, canvas.height - 22);
        ctx.lineTo(canvas.width - 16, canvas.height - 22);
        ctx.stroke();
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [visit.id, visit.status, visit.isSigned, isEditingSignature]);

  const getCoords = (
    e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>,
    canvas: HTMLCanvasElement
  ) => {
    const rect = canvas.getBoundingClientRect();
    if ('touches' in e && e.touches.length > 0) {
      return { x: e.touches[0].clientX - rect.left, y: e.touches[0].clientY - rect.top };
    }
    const me = e as React.MouseEvent<HTMLCanvasElement>;
    return { x: me.clientX - rect.left, y: me.clientY - rect.top };
  };

  const handleStartDraw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (isReadOnly) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const { x, y } = getCoords(e, canvas);
    ctx.beginPath();
    ctx.moveTo(x, y);
    setIsDrawing(true);
  };

  const handleMoveDraw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!isDrawing || isReadOnly) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const { x, y } = getCoords(e, canvas);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handleStopDraw = () => {
    if (!isDrawing) return;
    setIsDrawing(false);
    if (canvasRef.current) {
      onChangeVisit(visit.id, { clientSignature: canvasRef.current.toDataURL('image/png') });
    }
  };

  const handleClearSig = () => {
    onChangeVisit(visit.id, { clientSignature: '' });
    setIsEditingSignature(true);
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  };

  const beforePhotos = photos.filter((p) => p.serviceRole === 'before');
  const afterPhotos = photos.filter((p) => p.serviceRole === 'after');
  const damagePhotos = photos.filter((p) => p.serviceRole === 'damage');

  const toggleIssueType = (key: string) => {
    if (isReadOnly) return;
    const next = visit.issueTypes.includes(key)
      ? visit.issueTypes.filter((item) => item !== key)
      : [...visit.issueTypes, key];
    onChangeVisit(visit.id, { issueTypes: next });
  };

  const renderPhotoStrip = (
    titleEn: string,
    titleAr: string,
    items: AuditedPhoto[],
    tone: 'amber' | 'emerald' | 'rose'
  ) => {
    const toneClass =
      tone === 'amber'
        ? 'text-amber-700 dark:text-amber-400'
        : tone === 'emerald'
          ? 'text-emerald-700 dark:text-emerald-400'
          : 'text-rose-700 dark:text-rose-400';

    return (
      <div className="space-y-2.5">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-1.5">
          <h5 className={`text-xs font-bold tracking-tight flex items-center gap-1.5 ${toneClass}`}>
            <Camera className="w-3.5 h-3.5" />
            <span>{isAr ? titleAr : titleEn}</span>
            <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
              ({items.length})
            </span>
          </h5>
        </div>

        {items.length === 0 ? (
          <div className="py-4 px-3 rounded-lg border border-dashed border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
            {isAr ? 'لا توجد صور مصنفة هنا بعد' : 'No photos assigned to this section'}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {items.map((photo) => (
              <div
                key={photo.id}
                className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col"
              >
                <div className="relative h-32 bg-slate-200 dark:bg-slate-800">
                  <img
                    src={photo.previewUrl}
                    alt={photo.fileName}
                    referrerPolicy="no-referrer"
                    onClick={() => onInspectPhoto(photo)}
                    className="w-full h-full object-cover cursor-pointer hover:opacity-95 transition"
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-2.5 py-1.5 flex items-center justify-between text-[11px] text-white">
                    <span className="font-mono tabular-nums truncate">{photo.time24}</span>
                    {photo.distanceMeters !== null && (
                      <span className="font-mono tabular-nums">{photo.distanceMeters}m</span>
                    )}
                  </div>
                </div>

                <div className="p-2.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-700 dark:text-slate-200 truncate" title={photo.fileName}>
                      {photo.fileName}
                    </span>
                    <button
                      type="button"
                      disabled={isReadOnly}
                      onClick={() => onDeletePhoto(photo.id)}
                      title={isAr ? 'حذف الصورة (يتطلب رمز المرور)' : 'Delete Photo (Passcode Required)'}
                      className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition cursor-pointer disabled:opacity-40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Role toggle segmented buttons */}
                  <div className="grid grid-cols-3 gap-1 bg-white dark:bg-slate-900 p-0.5 rounded-lg border border-slate-200 dark:border-slate-800">
                    {(['before', 'after', 'damage'] as PhotoServiceRole[]).map((roleOpt) => (
                      <button
                        key={roleOpt}
                        type="button"
                        disabled={isReadOnly}
                        onClick={() => onChangePhotoRole(photo.id, roleOpt)}
                        className={`py-1 px-1.5 rounded-md text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                          photo.serviceRole === roleOpt
                            ? roleOpt === 'before'
                              ? 'bg-amber-600 text-white'
                              : roleOpt === 'after'
                                ? 'bg-emerald-600 text-white'
                                : 'bg-rose-600 text-white'
                            : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {roleOpt === 'before'
                          ? isAr ? 'قبل' : 'Before'
                          : roleOpt === 'after'
                            ? isAr ? 'بعد' : 'After'
                            : isAr ? 'ضرر' : 'Issue'}
                      </button>
                    ))}
                  </div>

                  {/* Grease trap selector if multi-trap client */}
                  {trapCount > 1 && (
                    <div className="flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <select
                        value={photo.trapNumber || 1}
                        disabled={isReadOnly}
                        onChange={(e) => onChangePhotoTrap(photo.id, Number(e.target.value))}
                        className="w-full px-2 py-1 text-[11px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md text-slate-800 dark:text-slate-200"
                      >
                        {trapIndices.map((idx) => (
                          <option key={idx} value={idx}>
                            {getTrapDisplayLabel(clientObj, idx, isAr)}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {/* Editable per-photo date & timestamp */}
                  {onChangePhotoDateTime && (
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="date"
                        value={photo.captureDate}
                        disabled={isReadOnly}
                        onChange={(e) => onChangePhotoDateTime(photo.id, e.target.value, undefined)}
                        aria-label={isAr ? 'تاريخ الصورة' : 'Photo date'}
                        className="w-full px-1.5 py-1 text-[11px] font-mono tabular-nums bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md text-slate-800 dark:text-slate-200"
                      />
                      <input
                        type="time"
                        value={photo.time24}
                        disabled={isReadOnly}
                        onChange={(e) => onChangePhotoDateTime(photo.id, '', e.target.value)}
                        aria-label={isAr ? 'وقت الصورة' : 'Photo time'}
                        className="w-full px-1.5 py-1 text-[11px] font-mono tabular-nums bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md text-slate-800 dark:text-slate-200"
                      />
                    </div>
                  )}

                  {/* Reassign individual photo client if misgrouped */}
                  <div className="pt-0.5">
                    <SearchableClientSelect
                      clients={clients}
                      value={photo.matchedClientId}
                      disabled={isReadOnly}
                      onChange={(cid) => onReassignPhotoClient(photo.id, cid)}
                      placeholder={isAr ? 'نقل لعميل آخر...' : 'Move photo to client...'}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
      {/* Header Bar */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-slate-950/50">
        <div>
          <h4 className="text-base font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
            <span>{visit.clientName}</span>
            {visit.branchName && (
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                / {visit.branchName}
              </span>
            )}
          </h4>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
            <span>{visit.serviceDate}</span>
            <span aria-hidden="true">·</span>
            <span>{visit.timeIn} – {visit.timeOut}</span>
            <span aria-hidden="true">·</span>
            <span>
              {photos.length} {isAr ? 'صور' : 'photos'} ({beforePhotos.length} {isAr ? 'قبل' : 'before'} / {afterPhotos.length} {isAr ? 'بعد' : 'after'})
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isReadOnly && (
            <button
              type="button"
              onClick={() => onDeleteVisit(visit)}
              className="px-3 py-2 bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-900/40 border border-rose-200 dark:border-rose-900/40 text-rose-700 dark:text-rose-400 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{isAr ? 'حذف الزيارة' : 'Delete Visit'}</span>
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-500 hover:text-slate-800 dark:hover:text-white rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="p-5 space-y-6">
        {/* Existing Done Log Conflict Banner (Never Overwritten) */}
        {visit.existingConflictLog ? (
          <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/50 space-y-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="text-xs space-y-1 flex-1">
                <p className="font-bold text-amber-900 dark:text-amber-200">
                  {isAr
                    ? `يوجد سجل خدمة منجز مسبقاً لهذا العميل في ${visit.serviceDate} — لا يمكن استبداله`
                    : `Existing DONE Service Log found on ${visit.serviceDate} — Cannot Overwrite`}
                </p>
                <p className="text-amber-800 dark:text-amber-300/90">
                  {isAr
                    ? `السجل الموجود: الحالة "${visit.existingConflictLog.status}" · الوقت ${visit.existingConflictLog.timeIn || '—'}–${visit.existingConflictLog.timeOut || '—'} · ${(visit.existingConflictLog.beforeMedia?.length || 0) + (visit.existingConflictLog.afterMedia?.length || 0)} صور. السجلات المنجزة لا يتم استبدالها — يمكنك مقارنة وتعديل السجل القديم فقط أو تخطي الزيارة.`
                    : `Existing record: status "${visit.existingConflictLog.status}" · time ${visit.existingConflictLog.timeIn || '—'}–${visit.existingConflictLog.timeOut || '—'} · ${(visit.existingConflictLog.beforeMedia?.length || 0) + (visit.existingConflictLog.afterMedia?.length || 0)} photos. Marked-done logs are protected from overwrite—Compare & Edit Existing or Skip this visit.`}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {onCompareConflict && (
                <button
                  type="button"
                  onClick={() => onCompareConflict(visit)}
                  className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  <span>
                    {isAr ? 'مقارنة وتعديل السجل القديم فقط' : 'Compare & Edit Existing Log Only'}
                  </span>
                </button>
              )}
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={() => onSkipVisit(visit)}
                  className="px-3.5 py-2 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-amber-300 dark:border-amber-800 hover:bg-amber-100/70 dark:hover:bg-amber-950/60 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                  <span>{isAr ? 'تخطي الزيارة وإزالة الصور' : 'Skip Visit & Remove Photos'}</span>
                </button>
              )}
            </div>
          </div>
        ) : visit.existingScheduledLog ? (
          <div className="p-3.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/25 border border-indigo-200 dark:border-indigo-800/50 flex items-start gap-2.5 text-xs">
            <RefreshCw className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-bold text-indigo-900 dark:text-indigo-200">
                {isAr
                  ? `سيتم استبدال السجل المجدول الفارغ (${visit.existingScheduledLog.status}) وتحديثه إلى "${visit.status === 'done' ? 'منجز' : 'ملغى'}"`
                  : `Empty Scheduled Log (${visit.existingScheduledLog.status}) Will Be Overwritten -> ${visit.status.toUpperCase()}`}
              </p>
              <p className="text-indigo-800 dark:text-indigo-300/90">
                {isAr
                  ? `يوجد موعد مجدول غير مكتمل في ${visit.serviceDate}. عند الحفظ سيتم استبداله مباشرة بهذه الزيارة لمنع وجود سجلين في نفس اليوم.`
                  : `An uncompleted scheduled entry exists on ${visit.serviceDate}. Saving overwrites that record in-place so you never get two logs on the same day.`}
              </p>
            </div>
          </div>
        ) : null}

        {/* Primary Visit Metadata Fields */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-5 space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
              {isAr ? 'العميل' : 'Client'}
            </label>
            <SearchableClientSelect
              clients={clients}
              value={visit.clientId}
              disabled={isReadOnly}
              onChange={(cid) => {
                const targetClient = clients.find((c) => c.id === cid);
                if (!targetClient) return;
                if (onReassignVisitClient) {
                  onReassignVisitClient(visit.id, cid);
                  return;
                }
                photos.forEach((p) => onReassignPhotoClient(p.id, cid));
                onChangeVisit(visit.id, {
                  clientId: cid,
                  clientName: targetClient.name,
                  branchName: targetClient.branchName,
                  clientCode: targetClient.clientUniqueCode,
                });
              }}
            />
          </div>

          <div className="md:col-span-3 space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              <span>{isAr ? 'تاريخ الخدمة' : 'Service Date'}</span>
            </label>
            <input
              type="date"
              value={visit.serviceDate}
              disabled={isReadOnly}
              onChange={(e) => onChangeVisit(visit.id, { serviceDate: e.target.value })}
              className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white"
            />
          </div>

          <div className="md:col-span-2 space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              <span>{isAr ? 'وقت الدخول' : 'Time In'}</span>
            </label>
            <input
              type="time"
              value={visit.timeIn}
              disabled={isReadOnly}
              onChange={(e) => onChangeVisit(visit.id, { timeIn: e.target.value })}
              className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white"
            />
          </div>

          <div className="md:col-span-2 space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              <span>{isAr ? 'وقت الخروج' : 'Time Out'}</span>
            </label>
            <input
              type="time"
              value={visit.timeOut}
              disabled={isReadOnly}
              onChange={(e) => onChangeVisit(visit.id, { timeOut: e.target.value })}
              className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white"
            />
          </div>
        </div>

        {/* Status selector */}
        <div className="flex flex-wrap items-center justify-between gap-4 py-3 border-y border-slate-200 dark:border-slate-800">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            {isAr ? 'حالة الزيارة' : 'Visit Status'}
          </span>
          <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-950 p-1 rounded-lg border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              disabled={isReadOnly}
              onClick={() => onChangeVisit(visit.id, { status: 'done' })}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                visit.status === 'done'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-800'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{isAr ? 'تم التنفيذ' : 'Done (Completed)'}</span>
            </button>
            <button
              type="button"
              disabled={isReadOnly}
              onClick={() => onChangeVisit(visit.id, { status: 'cancelled' })}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                visit.status === 'cancelled'
                  ? 'bg-rose-600 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-800'
              }`}
            >
              <XCircle className="w-3.5 h-3.5" />
              <span>{isAr ? 'ملغاة' : 'Cancelled'}</span>
            </button>
          </div>
        </div>

        {/* Before / After / Damage Photos */}
        {visit.status === 'done' && (
          <div className="space-y-5">
            {renderPhotoStrip('Before Service Photos', 'صور قبل الخدمة', beforePhotos, 'amber')}
            {renderPhotoStrip('After Service Photos', 'صور بعد الخدمة', afterPhotos, 'emerald')}
            {(damagePhotos.length > 0 || visit.hasIssue) &&
              renderPhotoStrip('Issue / Damage Photos', 'صور الأعطال والأضرار', damagePhotos, 'rose')}
          </div>
        )}

        {/* Comments & Sign-Off */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-slate-400" />
                <span>{isAr ? 'ملاحظات الزيارة' : 'Service Comments / Technician Notes'}</span>
              </label>
              <textarea
                rows={3}
                value={visit.comments}
                disabled={isReadOnly}
                onChange={(e) => onChangeVisit(visit.id, { comments: e.target.value })}
                placeholder={isAr ? 'أضف ملاحظات التنظيف أو الموقع...' : 'Notes regarding grease trap condition or service...'}
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-900 dark:text-white resize-none"
              />
            </div>

            {/* Issue Toggle */}
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
              <label className="flex items-center justify-between cursor-pointer">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-500" />
                  <span>{isAr ? 'الإبلاغ عن مشكلة أو تلف بالموقع' : 'Report Site Issue / Damage'}</span>
                </span>
                <input
                  type="checkbox"
                  checked={visit.hasIssue}
                  disabled={isReadOnly}
                  onChange={(e) => onChangeVisit(visit.id, { hasIssue: e.target.checked })}
                  className="w-4 h-4 accent-rose-600 cursor-pointer"
                />
              </label>

              {visit.hasIssue && (
                <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex flex-wrap gap-1.5">
                    {ISSUE_TYPE_OPTIONS.map((opt) => {
                      const active = visit.issueTypes.includes(opt.key);
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          disabled={isReadOnly}
                          onClick={() => toggleIssueType(opt.key)}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer ${
                            active
                              ? 'bg-rose-600 text-white'
                              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
                          }`}
                        >
                          {isAr ? opt.ar : opt.en}
                        </button>
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={visit.issueSeverity}
                      disabled={isReadOnly}
                      onChange={(e) =>
                        onChangeVisit(visit.id, {
                          issueSeverity: e.target.value as DraftServiceVisit['issueSeverity'],
                        })
                      }
                      className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                    >
                      <option value="low">{isAr ? 'منخفضة' : 'Low Severity'}</option>
                      <option value="medium">{isAr ? 'متوسطة' : 'Medium Severity'}</option>
                      <option value="high">{isAr ? 'عالية' : 'High Severity'}</option>
                      <option value="critical">{isAr ? 'حرجة' : 'Critical Severity'}</option>
                    </select>
                    <input
                      type="text"
                      value={visit.issueDetails}
                      disabled={isReadOnly}
                      onChange={(e) => onChangeVisit(visit.id, { issueDetails: e.target.value })}
                      placeholder={isAr ? 'تفاصيل العطل...' : 'Issue details...'}
                      className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-4 pt-1 text-[11px] font-medium text-slate-700 dark:text-slate-300">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={visit.notifyManagement}
                        disabled={isReadOnly}
                        onChange={(e) => onChangeVisit(visit.id, { notifyManagement: e.target.checked })}
                        className="w-3.5 h-3.5 accent-rose-600 cursor-pointer"
                      />
                      <span>{isAr ? 'إشعار الإدارة' : 'Notify Management'}</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={visit.notifyClient}
                        disabled={isReadOnly}
                        onChange={(e) => onChangeVisit(visit.id, { notifyClient: e.target.checked })}
                        className="w-3.5 h-3.5 accent-rose-600 cursor-pointer"
                      />
                      <span>{isAr ? 'إشعار العميل' : 'Notify Client'}</span>
                    </label>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Client Sign-off */}
          {visit.status === 'done' && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <PenTool className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>{isAr ? 'اعتماد وتوقيع العميل' : 'Client Sign-Off'}</span>
                </span>
                <div className="flex items-center gap-1 bg-white dark:bg-slate-900 p-0.5 rounded-lg border border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={isReadOnly}
                    onClick={() => onChangeVisit(visit.id, { isSigned: true })}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                      visit.isSigned
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {isAr ? 'بتوقيع' : 'Signed'}
                  </button>
                  <button
                    type="button"
                    disabled={isReadOnly}
                    onClick={() => onChangeVisit(visit.id, { isSigned: false })}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                      !visit.isSigned
                        ? 'bg-slate-800 dark:bg-indigo-600 text-white'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {isAr ? 'بدون توقيع' : 'Unsigned'}
                  </button>
                </div>
              </div>

              {visit.isSigned ? (
                <div className="space-y-2.5">
                  <input
                    type="text"
                    value={visit.clientSigneeName}
                    disabled={isReadOnly}
                    onChange={(e) => onChangeVisit(visit.id, { clientSigneeName: e.target.value })}
                    placeholder={isAr ? 'اسم ممثل العميل الموقّع *' : 'Client Representative Name *'}
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white"
                  />
                  {visit.clientSignature && !isEditingSignature ? (
                    <div className="space-y-1.5">
                      <div className="h-24 bg-white rounded-lg border border-slate-200 flex items-center justify-center p-2">
                        <img
                          src={visit.clientSignature}
                          alt="Client signature"
                          className="max-h-full object-contain"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={isReadOnly}
                        onClick={handleClearSig}
                        className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                      >
                        {isAr ? 'إعادة التوقيع' : 'Clear / Re-sign'}
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <canvas
                        ref={canvasRef}
                        onMouseDown={handleStartDraw}
                        onMouseMove={handleMoveDraw}
                        onMouseUp={handleStopDraw}
                        onMouseLeave={handleStopDraw}
                        onTouchStart={handleStartDraw}
                        onTouchMove={handleMoveDraw}
                        onTouchEnd={handleStopDraw}
                        className="w-full h-28 bg-white rounded-lg border border-slate-200 touch-none cursor-crosshair"
                      />
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>{isAr ? 'وقّع داخل المربع أعلاه' : 'Sign inside box above'}</span>
                        <button
                          type="button"
                          disabled={isReadOnly}
                          onClick={handleClearSig}
                          className="text-rose-600 hover:underline cursor-pointer font-semibold"
                        >
                          {isAr ? 'مسح' : 'Clear'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  <select
                    value={visit.unsignedReasonCategory}
                    disabled={isReadOnly}
                    onChange={(e) => onChangeVisit(visit.id, { unsignedReasonCategory: e.target.value })}
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white"
                  >
                    {UNSIGNED_HISTORICAL_REASONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={visit.unsignedReasonDetails}
                    disabled={isReadOnly}
                    onChange={(e) => onChangeVisit(visit.id, { unsignedReasonDetails: e.target.value })}
                    placeholder={isAr ? 'ملاحظة إضافية لعدم التوقيع (اختياري)' : 'Additional note (optional)'}
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-white"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Save / Compare / Skip Actions Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {visit.existingConflictLog ? (
              <span className="text-amber-700 dark:text-amber-400 font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  {isAr
                    ? 'يوجد سجل منجز مسبقاً — يمنع الاستبدال (عدّل القديم أو تخطَّ الزيارة)'
                    : 'Done log already exists — Cannot overwrite (Compare & Edit Existing or Skip)'}
                </span>
              </span>
            ) : visit.existingScheduledLog ? (
              <span className="text-indigo-600 dark:text-indigo-400 font-semibold flex items-center gap-1.5">
                <RefreshCw className="w-4 h-4 shrink-0" />
                <span>
                  {isAr
                    ? 'سيتم استبدال السجل المجدول الفارغ وتحويله إلى منجز'
                    : 'Will overwrite empty scheduled slot -> Done'}
                </span>
              </span>
            ) : visit.saveState === 'saved' ? (
              <span className="text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1.5">
                <Check className="w-4 h-4" />
                <span>{isAr ? 'تم الحفظ في سجل الخدمات بنجاح' : 'Saved to Service Logs'}</span>
              </span>
            ) : null}
            {visit.saveError && (
              <span className="text-rose-600 dark:text-rose-400 font-semibold block mt-1">{visit.saveError}</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isReadOnly && (
              <button
                type="button"
                disabled={isSaving}
                onClick={() => onSkipVisit(visit)}
                className="px-3.5 py-2 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold transition cursor-pointer disabled:opacity-50 flex items-center gap-1.5 whitespace-nowrap"
              >
                <SkipForward className="w-3.5 h-3.5" />
                <span>{isAr ? 'تخطي الزيارة وإزالة الصور' : 'Skip Visit'}</span>
              </button>
            )}

            {visit.existingConflictLog ? (
              onCompareConflict && (
                <button
                  type="button"
                  onClick={() => onCompareConflict(visit)}
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  <span>{isAr ? 'مقارنة وتعديل السجل القديم فقط' : 'Compare & Edit Existing Log'}</span>
                </button>
              )
            ) : (
              <>
                <SaveActionButton
                  type="button"
                  isLoading={isSaving}
                  isAr={isAr}
                  savingText={isAr ? 'جاري الحفظ...' : 'Saving...'}
                  savedText={isAr ? 'تم الحفظ' : 'Saved'}
                  disabled={isReadOnly || isSaving}
                  onClick={() => onSaveVisit(visit, false)}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold transition cursor-pointer disabled:opacity-50 flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>
                    {visit.existingScheduledLog
                      ? isAr ? 'استبدال الموعد وحفظ كمنجز' : 'Overwrite Scheduled -> Save'
                      : isAr ? 'حفظ الزيارة وإزالتها من التدقيق' : 'Save Visit'}
                  </span>
                </SaveActionButton>

                {hasNext && (
                  <SaveActionButton
                    type="button"
                    isLoading={isSaving}
                    isAr={isAr}
                    savingText={isAr ? 'جاري الحفظ...' : 'Saving...'}
                    savedText={isAr ? 'تم الحفظ' : 'Saved'}
                    disabled={isReadOnly || isSaving}
                    onClick={() => onSaveVisit(visit, true)}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold transition cursor-pointer disabled:opacity-50 flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <span>{isAr ? 'حفظ والانتقال للتالي' : 'Save & Next'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </SaveActionButton>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
