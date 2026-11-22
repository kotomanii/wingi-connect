import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Calendar,
  Camera,
  Clock,
  FileText,
  Save,
  SkipForward,
  X,
} from 'lucide-react';
import { ServiceLog, UserProfile } from '../types';
import { useLanguage } from '../utils/LanguageContext';
import {
  AuditedPhoto,
  DraftServiceVisit,
  UNSIGNED_HISTORICAL_REASONS,
  updateExistingServiceLogInFirestore,
} from '../utils/photoAuditUtils';
import { getEffectiveServiceLogDate } from '../utils/serviceLogUtils';
import { showAppToast } from '../utils/appToast';

interface PhotoAuditCompareModalProps {
  visit: DraftServiceVisit;
  photos: AuditedPhoto[];
  existingLog: ServiceLog;
  currentUser?: UserProfile;
  isReadOnly: boolean;
  onClose: () => void;
  onExistingSavedAndSkipNew: (visit: DraftServiceVisit) => void;
  onSkipNewVisit: (visit: DraftServiceVisit) => void;
  onInspectPhoto?: (photo: AuditedPhoto) => void;
}

export default function PhotoAuditCompareModal({
  visit,
  photos,
  existingLog,
  currentUser,
  isReadOnly,
  onClose,
  onExistingSavedAndSkipNew,
  onSkipNewVisit,
  onInspectPhoto,
}: PhotoAuditCompareModalProps) {
  const { language } = useLanguage();
  const isAr = language === 'ar';

  const effectiveOldDate = getEffectiveServiceLogDate(existingLog) || existingLog.originalDate;

  const [form, setForm] = useState({
    serviceDate: effectiveOldDate,
    timeIn: existingLog.timeIn || '09:00',
    timeOut: existingLog.timeOut || '09:30',
    status: (existingLog.status === 'cancelled' ? 'cancelled' : 'done') as 'done' | 'cancelled',
    isSigned: existingLog.isSigned !== false,
    clientSigneeName: existingLog.clientSigneeName || '',
    unsignedReasonCategory:
      existingLog.unsignedReasonCategory || UNSIGNED_HISTORICAL_REASONS[0],
    unsignedReasonDetails: existingLog.unsignedReasonDetails || '',
    comments: existingLog.comments || '',
  });
  const [saving, setSaving] = useState(false);

  const oldBefore = existingLog.beforeMedia || (existingLog.beforePicture ? [existingLog.beforePicture] : []);
  const oldAfter = existingLog.afterMedia || (existingLog.afterPicture ? [existingLog.afterPicture] : []);

  const newBefore = photos.filter((p) => p.serviceRole === 'before');
  const newAfter = photos.filter((p) => p.serviceRole === 'after');
  const newDamage = photos.filter((p) => p.serviceRole === 'damage');

  const handleSaveOldLogOnly = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly || !existingLog.id) return;

    if (form.status === 'done' && form.isSigned && !form.clientSigneeName.trim()) {
      showAppToast(
        isAr
          ? 'يرجى إدخال اسم ممثل العميل الموقّع أو اختيار بدون توقيع.'
          : 'Please enter Client Signee Name or switch to Unsigned.',
        'warning'
      );
      return;
    }

    setSaving(true);
    try {
      await updateExistingServiceLogInFirestore(
        existingLog.id,
        {
          originalDate: existingLog.rescheduledDate ? existingLog.originalDate : form.serviceDate,
          ...(existingLog.rescheduledDate ? { rescheduledDate: form.serviceDate } : {}),
          timeIn: form.timeIn,
          timeOut: form.timeOut,
          status: form.status,
          isSigned: form.isSigned,
          clientSigneeName: form.isSigned ? form.clientSigneeName.trim() : '',
          unsignedReasonCategory: form.isSigned ? '' : form.unsignedReasonCategory,
          unsignedReasonDetails: form.isSigned ? '' : form.unsignedReasonDetails.trim(),
          comments: form.comments.trim(),
        },
        existingLog,
        currentUser
      );

      onExistingSavedAndSkipNew(visit);
    } catch (err: any) {
      showAppToast(err?.message || 'Failed to update existing service log.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-start justify-center p-4 overflow-y-auto no-print"
      onClick={onClose}
    >
      <div
        className="w-full max-w-6xl my-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-amber-50/70 dark:bg-amber-950/20 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <ArrowLeftRight className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {isAr
                  ? `مقارنة وتعديل السجل القديم فقط — ${visit.clientName}`
                  : `Compare Visits & Edit Existing Log Only — ${visit.clientName}`}
              </h3>
              <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">
                {isAr
                  ? 'بسبب وجود سجل خدمة محفوظ مسبقاً، لا يمكن حفظ السجل الجديد من تدقيق الصور. يمكنك فقط تعديل السجل القديم وحفظه (وبعدها يتم تخطي السجل الجديد وإزالة صوره تلقائياً) أو تخطي الزيارة الجديدة.'
                  : 'Because a matching service log already exists, the new Photo Audit log cannot be saved. Edit & save ONLY the existing log below (which automatically skips and removes the new visit & photos), or skip this new visit.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-800 dark:hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Side-by-Side Comparison Grid */}
        <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 text-xs">
          {/* LEFT: Read-Only Reference — New Photo Audit Visit */}
          <div className="lg:col-span-5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
              <div>
                <h4 className="font-bold text-slate-900 dark:text-white text-sm">
                  {isAr ? 'الزيارة الجديدة (تدقيق الصور — للمعاينة فقط)' : 'New Photo Audit Visit (Reference Only)'}
                </h4>
                <span className="text-[11px] text-amber-700 dark:text-amber-400 font-semibold">
                  {isAr ? 'لن يتم حفظ هذا السجل — سيتم إزالته بعد الحفظ أو التخطي' : 'Will NOT be saved · Removed after Save Existing or Skip'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 font-mono tabular-nums">
              <div className="p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
                <span className="text-[10px] text-slate-500 block font-sans">{isAr ? 'التاريخ' : 'Detected Date'}</span>
                <span className="font-bold text-slate-900 dark:text-white">{visit.serviceDate}</span>
              </div>
              <div className="p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
                <span className="text-[10px] text-slate-500 block font-sans">{isAr ? 'الوقت' : 'Detected Time'}</span>
                <span className="font-bold text-slate-900 dark:text-white">{visit.timeIn} – {visit.timeOut}</span>
              </div>
            </div>

            <div className="space-y-1">
              <span className="font-semibold text-slate-600 dark:text-slate-300 block">
                {isAr ? 'ملخص الصور المكتشفة' : 'Detected Photos'} ({photos.length})
              </span>
              <div className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                {newBefore.length} Before · {newAfter.length} After
                {newDamage.length > 0 ? ` · ${newDamage.length} Issue` : ''}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 max-h-72 overflow-y-auto pr-1">
              {photos.map((p) => (
                <div
                  key={p.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden"
                >
                  <img
                    src={p.previewUrl}
                    alt={p.fileName}
                    onClick={() => onInspectPhoto?.(p)}
                    className="w-full h-20 object-cover cursor-pointer"
                  />
                  <div className="p-1.5 font-mono tabular-nums text-[10px]">
                    <div className="font-bold text-slate-700 dark:text-slate-200">{p.time24}</div>
                    <div
                      className={
                        p.serviceRole === 'before'
                          ? 'text-amber-600 font-semibold'
                          : p.serviceRole === 'after'
                            ? 'text-emerald-600 font-semibold'
                            : 'text-rose-600 font-semibold'
                      }
                    >
                      {p.serviceRole.toUpperCase()}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* RIGHT: Editable Existing Service Log ONLY */}
          <form
            onSubmit={handleSaveOldLogOnly}
            className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
              <div>
                <h4 className="font-bold text-emerald-700 dark:text-emerald-400 text-sm">
                  {isAr ? 'السجل القديم المحفوظ (قابل للتعديل)' : 'Matched Existing Service Log (Editable)'}
                </h4>
                <span className="text-[11px] text-slate-500">
                  {isAr
                    ? `رقم السجل: ${existingLog.id || '—'} · ${oldBefore.length} قبل · ${oldAfter.length} بعد`
                    : `Saved Log ID: ${existingLog.id || '—'} · ${oldBefore.length} Before · ${oldAfter.length} After photos saved`}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                  <span>{isAr ? 'تاريخ الخدمة' : 'Service Date'}</span>
                </label>
                <input
                  type="date"
                  value={form.serviceDate}
                  disabled={isReadOnly}
                  onChange={(e) => setForm({ ...form, serviceDate: e.target.value })}
                  className="w-full px-3 py-2 font-mono tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  <span>{isAr ? 'وقت الدخول' : 'Time In'}</span>
                </label>
                <input
                  type="time"
                  value={form.timeIn}
                  disabled={isReadOnly}
                  onChange={(e) => setForm({ ...form, timeIn: e.target.value })}
                  className="w-full px-3 py-2 font-mono tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  <span>{isAr ? 'وقت الخروج' : 'Time Out'}</span>
                </label>
                <input
                  type="time"
                  value={form.timeOut}
                  disabled={isReadOnly}
                  onChange={(e) => setForm({ ...form, timeOut: e.target.value })}
                  className="w-full px-3 py-2 font-mono tabular-nums bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-semibold text-slate-700 dark:text-slate-300 block">
                  {isAr ? 'الحالة' : 'Status'}
                </label>
                <select
                  value={form.status}
                  disabled={isReadOnly}
                  onChange={(e) =>
                    setForm({ ...form, status: e.target.value as 'done' | 'cancelled' })
                  }
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                >
                  <option value="done">Done (Completed)</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="font-semibold text-slate-700 dark:text-slate-300 block">
                  {isAr ? 'التوقيع' : 'Sign-Off'}
                </label>
                <select
                  value={form.isSigned ? 'signed' : 'unsigned'}
                  disabled={isReadOnly}
                  onChange={(e) => setForm({ ...form, isSigned: e.target.value === 'signed' })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                >
                  <option value="signed">{isAr ? 'موقّع' : 'Signed'}</option>
                  <option value="unsigned">{isAr ? 'بدون توقيع' : 'Unsigned'}</option>
                </select>
              </div>
            </div>

            {form.isSigned ? (
              <div className="space-y-1">
                <label className="font-semibold text-slate-700 dark:text-slate-300 block">
                  {isAr ? 'اسم ممثل العميل الموقّع *' : 'Client Signee Name *'}
                </label>
                <input
                  type="text"
                  value={form.clientSigneeName}
                  disabled={isReadOnly}
                  onChange={(e) => setForm({ ...form, clientSigneeName: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700 dark:text-slate-300 block">
                    {isAr ? 'سبب عدم التوقيع' : 'Unsigned Reason'}
                  </label>
                  <select
                    value={form.unsignedReasonCategory}
                    disabled={isReadOnly}
                    onChange={(e) => setForm({ ...form, unsignedReasonCategory: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                  >
                    {UNSIGNED_HISTORICAL_REASONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="font-semibold text-slate-700 dark:text-slate-300 block">
                    {isAr ? 'تفاصيل' : 'Details'}
                  </label>
                  <input
                    type="text"
                    value={form.unsignedReasonDetails}
                    disabled={isReadOnly}
                    onChange={(e) => setForm({ ...form, unsignedReasonDetails: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1">
              <label className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                <FileText className="w-3.5 h-3.5 text-slate-400" />
                <span>{isAr ? 'ملاحظات السجل القديم' : 'Existing Log Comments'}</span>
              </label>
              <textarea
                rows={3}
                value={form.comments}
                disabled={isReadOnly}
                onChange={(e) => setForm({ ...form, comments: e.target.value })}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg resize-none"
              />
            </div>

            {/* Existing saved media preview */}
            {(oldBefore.length > 0 || oldAfter.length > 0) && (
              <div className="space-y-1.5">
                <span className="font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1">
                  <Camera className="w-3.5 h-3.5 text-slate-400" />
                  <span>{isAr ? 'الصور المحفوظة في السجل القديم' : 'Photos Currently Saved on Existing Log'}</span>
                </span>
                <div className="flex flex-wrap gap-2">
                  {oldBefore.slice(0, 4).map((src, i) => (
                    <img
                      key={`ob_${i}`}
                      src={src}
                      alt={`Old Before ${i + 1}`}
                      className="w-14 h-14 rounded-lg object-cover border border-amber-300 dark:border-amber-800"
                    />
                  ))}
                  {oldAfter.slice(0, 4).map((src, i) => (
                    <img
                      key={`oa_${i}`}
                      src={src}
                      alt={`Old After ${i + 1}`}
                      className="w-14 h-14 rounded-lg object-cover border border-emerald-300 dark:border-emerald-800"
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => onSkipNewVisit(visit)}
                className="px-3.5 py-2 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
              >
                <SkipForward className="w-3.5 h-3.5" />
                <span>{isAr ? 'تخطي الزيارة الجديدة وإزالة صورها' : 'Skip & Remove New Visit'}</span>
              </button>

              {!isReadOnly && (
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50 flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>
                    {saving
                      ? isAr ? 'جاري حفظ السجل القديم...' : 'Saving Existing Log...'
                      : isAr
                        ? 'حفظ تعديلات السجل القديم وإزالة الجديد'
                        : 'Save Existing Log Edits & Remove New'}
                  </span>
                </button>
              )}
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
