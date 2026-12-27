import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Camera,
  CheckCircle2,
  ChevronRight,
  Clock,
  Images,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  Save,
  SkipForward,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { Client, ServiceLog, UserProfile } from '../types';
import {
  AuditedPhoto,
  buildVisitClustersAndAssignRoles,
  classifyExistingDayLogs,
  compareDateTimeDesc,
  DraftServiceVisit,
  formatTime12From24,
  parseExifPhoto,
  PhotoServiceRole,
  propagateSessionClients,
  saveDraftVisitToFirestore,
} from '../utils/photoAuditUtils';
import { calculateDistanceKm, hasExactClientCoordinates } from '../utils/locationUtils';
import { showAppToast } from '../utils/appToast';
import SearchableClientSelect from './SearchableClientSelect';
import PhotoAuditVisitEditor from './PhotoAuditVisitEditor';
import SaveActionButton from './SaveActionButton';

interface BatchPhotoLogModalProps {
  isOpen: boolean;
  onClose: () => void;
  clients: Client[];
  serviceLogs: ServiceLog[];
  currentUser: UserProfile;
  language: 'en' | 'ar';
  onSaveSuccess?: () => void;
}

const DEFAULT_MATCH_RADIUS_METERS = 500;
const AUTO_COMMENT_PREFIX = 'Historical service logged via Photo Audit';

export default function BatchPhotoLogModal({
  isOpen,
  onClose,
  clients,
  serviceLogs,
  currentUser,
  language,
  onSaveSuccess,
}: BatchPhotoLogModalProps) {
  const isAr = language === 'ar';
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [photos, setPhotos] = useState<AuditedPhoto[]>([]);
  const [draftVisits, setDraftVisits] = useState<DraftServiceVisit[]>([]);
  const [activeVisitId, setActiveVisitId] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null);
  const [savingVisitId, setSavingVisitId] = useState<string | null>(null);
  const [batchSaving, setBatchSaving] = useState<{ done: number; total: number; label: string } | null>(null);
  const [savedCount, setSavedCount] = useState(0);
  const [lightboxPhoto, setLightboxPhoto] = useState<AuditedPhoto | null>(null);

  const photosRef = useRef<AuditedPhoto[]>([]);
  photosRef.current = photos;

  // Release object URLs cleanly whenever modal closes/unmounts
  const revokeAllPreviews = (list: AuditedPhoto[]) => {
    list.forEach((p) => {
      try {
        URL.revokeObjectURL(p.previewUrl);
      } catch {
        // ignore
      }
    });
  };

  useEffect(() => {
    if (!isOpen && photosRef.current.length > 0) {
      revokeAllPreviews(photosRef.current);
      setPhotos([]);
      setDraftVisits([]);
      setActiveVisitId(null);
      setImportProgress(null);
      setSavingVisitId(null);
      setBatchSaving(null);
      setSavedCount(0);
      setLightboxPhoto(null);
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      revokeAllPreviews(photosRef.current);
    };
  }, []);

  const photoMap = useMemo(() => {
    const map = new Map<string, AuditedPhoto>();
    photos.forEach((p) => map.set(p.id, p));
    return map;
  }, [photos]);

  const unassignedPhotos = useMemo(
    () =>
      photos
        .filter((p) => !p.matchedClientId)
        .sort((a, b) => compareDateTimeDesc(a.captureDate, a.captureTime, b.captureDate, b.captureTime)),
    [photos]
  );

  const activeVisit = useMemo(
    () => (activeVisitId ? draftVisits.find((v) => v.id === activeVisitId) || null : null),
    [activeVisitId, draftVisits]
  );

  const activeVisitPhotos = useMemo(() => {
    if (!activeVisit) return [];
    return activeVisit.photoIds
      .map((id) => photoMap.get(id))
      .filter((p): p is AuditedPhoto => !!p);
  }, [activeVisit, photoMap]);

  const readyVisits = useMemo(
    () =>
      draftVisits.filter(
        (v) =>
          !v.existingConflictLog &&
          Boolean(v.clientId) &&
          /^\d{4}-\d{2}-\d{2}$/.test(v.serviceDate) &&
          !(v.status === 'done' && v.isSigned && !v.clientSigneeName.trim())
      ),
    [draftVisits]
  );

  const sanitizeFreshDrafts = (nextDrafts: DraftServiceVisit[], prevIds: Set<string>): DraftServiceVisit[] =>
    nextDrafts.map((d) =>
      prevIds.has(d.id)
        ? d
        : {
            ...d,
            comments: d.comments?.startsWith(AUTO_COMMENT_PREFIX) ? '' : d.comments,
            unsignedReasonCategory: 'Client is not available at the location',
          }
    );

  const recomputeClusters = (
    nextPhotos: AuditedPhoto[],
    prevDrafts: DraftServiceVisit[] = draftVisits
  ) => {
    const prevIds = new Set(prevDrafts.map((d) => d.id));
    const { photosWithRoles, draftVisits: nextDrafts } = buildVisitClustersAndAssignRoles(
      nextPhotos,
      clients,
      serviceLogs,
      prevDrafts
    );
    const cleaned = sanitizeFreshDrafts(nextDrafts, prevIds);
    setPhotos(photosWithRoles);
    setDraftVisits(cleaned);
    return { photosWithRoles, nextDrafts: cleaned };
  };

  // Re-evaluate duplicate/scheduled slot status if live logs update while modal is open
  useEffect(() => {
    if (!isOpen || photos.length === 0) return;
    recomputeClusters(photos, draftVisits);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serviceLogs]);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const imageFiles: File[] = [];
    for (let i = 0; i < fileList.length; i++) {
      const f = fileList[i];
      if (f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name)) {
        imageFiles.push(f);
      }
    }
    if (imageFiles.length === 0) {
      showAppToast(isAr ? 'لم يتم العثور على صور صالحة.' : 'No valid image files selected.', 'warning');
      return;
    }

    setImportProgress({ done: 0, total: imageFiles.length });
    const parsedBatch: AuditedPhoto[] = [];
    const CHUNK_SIZE = 6;

    for (let i = 0; i < imageFiles.length; i += CHUNK_SIZE) {
      const slice = imageFiles.slice(i, i + CHUNK_SIZE);
      const results = await Promise.all(
        slice.map((file) => parseExifPhoto(file, clients, DEFAULT_MATCH_RADIUS_METERS))
      );
      parsedBatch.push(...results);
      setImportProgress({ done: Math.min(i + CHUNK_SIZE, imageFiles.length), total: imageFiles.length });
      await new Promise((r) => setTimeout(r, 0));
    }

    const combined = [...photos, ...parsedBatch];
    const { updated: propagated, propagatedCount } = propagateSessionClients(combined, 90);
    propagated.sort((a, b) =>
      compareDateTimeDesc(a.captureDate, a.captureTime, b.captureDate, b.captureTime)
    );

    const { nextDrafts } = recomputeClusters(propagated, draftVisits);
    setImportProgress(null);

    if (fileInputRef.current) fileInputRef.current.value = '';

    showAppToast(
      isAr
        ? `تم تجميع ${parsedBatch.length} صورة في ${nextDrafts.length} زيارة${propagatedCount > 0 ? ` (${propagatedCount} مطابقة بالوقت)` : ''}.`
        : `Grouped ${parsedBatch.length} photo(s) into ${nextDrafts.length} visit stop(s)${propagatedCount > 0 ? ` (${propagatedCount} matched by time)` : ''}.`,
      'success'
    );
  };

  const handleAutoMatchByTime = () => {
    const { updated, propagatedCount } = propagateSessionClients(photos, 90);
    if (propagatedCount === 0) {
      showAppToast(
        isAr ? 'لا توجد صور إضافية قريبة زمنياً لمطابقتها.' : 'No extra nearby-time photos could be auto-matched.',
        'info'
      );
      return;
    }
    recomputeClusters(updated, draftVisits);
    showAppToast(
      isAr ? `تمت مطابقة ${propagatedCount} صورة بالوقت.` : `Matched ${propagatedCount} photo(s) using nearby stop time.`,
      'success'
    );
  };

  const handleReassignPhotoClient = (photoId: string, newClientId: string) => {
    const targetClient = clients.find((c) => c.id === newClientId) || null;
    const nextPhotos = photos.map((p) => {
      if (p.id !== photoId) return p;
      let dist: number | null = p.distanceMeters;
      if (p.latitude !== null && p.longitude !== null && targetClient && hasExactClientCoordinates(targetClient)) {
        dist = Math.round(
          calculateDistanceKm(
            p.latitude,
            p.longitude,
            Number(targetClient.latitude),
            Number(targetClient.longitude)
          ) * 1000
        );
      }
      return {
        ...p,
        matchedClientId: newClientId,
        matchedClient: targetClient,
        matchSource: (newClientId ? 'manual' : 'unmatched') as AuditedPhoto['matchSource'],
        distanceMeters: dist,
        manualVisitGroupId: undefined,
      };
    });
    recomputeClusters(nextPhotos, draftVisits);
  };

  const handleReassignVisitClient = (visitId: string, newClientId: string) => {
    const visit = draftVisits.find((d) => d.id === visitId);
    const targetClient = clients.find((c) => c.id === newClientId) || null;
    if (!visit || !targetClient) return;

    const photoSet = new Set(visit.photoIds);
    const preservedDate = visit.serviceDate;
    const nextGroupKey = `${newClientId}__${preservedDate}`;

    const nextPhotos = photos.map((p) => {
      if (!photoSet.has(p.id)) return p;
      let dist: number | null = p.distanceMeters;
      if (p.latitude !== null && p.longitude !== null && hasExactClientCoordinates(targetClient)) {
        dist = Math.round(
          calculateDistanceKm(
            p.latitude,
            p.longitude,
            Number(targetClient.latitude),
            Number(targetClient.longitude)
          ) * 1000
        );
      }
      return {
        ...p,
        matchedClientId: newClientId,
        matchedClient: targetClient,
        matchSource: 'manual' as AuditedPhoto['matchSource'],
        captureDate: preservedDate || p.captureDate,
        manualVisitGroupId: nextGroupKey,
        distanceMeters: dist,
      };
    });

    const preservedDraft: DraftServiceVisit = {
      ...visit,
      id: nextGroupKey,
      clientId: newClientId,
      clientName: targetClient.name,
      branchName: targetClient.branchName,
      clientCode: targetClient.clientUniqueCode,
      saveError: undefined,
    };

    const updatedDrafts = [...draftVisits.filter((d) => d.id !== visitId), preservedDraft];
    recomputeClusters(nextPhotos, updatedDrafts);
    if (activeVisitId === visitId) setActiveVisitId(nextGroupKey);
  };

  const handleChangeVisit = (visitId: string, patch: Partial<DraftServiceVisit>) => {
    const targetVisit = draftVisits.find((v) => v.id === visitId);
    let nextPhotosSnapshot = photos;

    if ('serviceDate' in patch && patch.serviceDate && targetVisit) {
      const idSet = new Set(targetVisit.photoIds);
      const nextDate = patch.serviceDate;
      nextPhotosSnapshot = photos.map((p) =>
        idSet.has(p.id)
          ? {
              ...p,
              captureDate: nextDate,
              uploadedCaptureDate: nextDate,
              timestampSource: 'manual' as const,
              uploadedTimestampSource: 'manual' as const,
            }
          : p
      );
      setPhotos(nextPhotosSnapshot);
    }

    setDraftVisits((prev) =>
      prev.map((v) => {
        if (v.id !== visitId) return v;
        const nextVisit: DraftServiceVisit = { ...v, ...patch, saveError: undefined };
        if ('clientId' in patch || 'serviceDate' in patch) {
          const visitPhotos = nextVisit.photoIds
            .map((pid) => nextPhotosSnapshot.find((p) => p.id === pid))
            .filter((p): p is AuditedPhoto => !!p);
          const { doneLog, scheduledLogs } = classifyExistingDayLogs(
            nextVisit.clientId,
            nextVisit.serviceDate,
            serviceLogs,
            visitPhotos
          );
          nextVisit.existingConflictLog = doneLog;
          nextVisit.existingScheduledLog = !doneLog ? scheduledLogs[0] : undefined;
          nextVisit.conflictResolution = doneLog ? 'compare_existing' : 'skip';
        }
        return nextVisit;
      })
    );
  };

  const handleChangePhotoDateTime = (photoId: string, newDate: string, newTime?: string) => {
    const targetPhoto = photos.find((p) => p.id === photoId);
    const nextPhotos = photos.map((p) => {
      if (p.id !== photoId) return p;
      const t24 = newTime ? newTime.slice(0, 5) : p.time24;
      const nextDate = newDate || p.captureDate;
      return {
        ...p,
        captureDate: nextDate,
        ...(newDate ? { uploadedCaptureDate: nextDate, uploadedTimestampSource: 'manual' as const } : {}),
        time24: t24,
        captureTime: newTime ? `${t24}:00` : p.captureTime,
        time12: formatTime12From24(t24),
        timestampSource: 'manual' as const,
        ...(p.manualVisitGroupId && p.matchedClientId && newDate
          ? { manualVisitGroupId: `${p.matchedClientId}__${newDate}` }
          : {}),
      };
    });

    let nextDraftsInput = draftVisits;
    if (targetPhoto && newDate && targetPhoto.matchedClientId) {
      const oldDraft = draftVisits.find((d) => d.photoIds.includes(photoId));
      const newKey = `${targetPhoto.matchedClientId}__${newDate}`;
      if (oldDraft && oldDraft.id !== newKey && !draftVisits.some((d) => d.id === newKey)) {
        nextDraftsInput = [...draftVisits, { ...oldDraft, id: newKey, serviceDate: newDate }];
      }
    }
    const { nextDrafts } = recomputeClusters(nextPhotos, nextDraftsInput);
    if (activeVisitId && !nextDrafts.some((d) => d.id === activeVisitId) && targetPhoto && newDate && targetPhoto.matchedClientId) {
      const newKey = `${targetPhoto.matchedClientId}__${newDate}`;
      if (nextDrafts.some((d) => d.id === newKey)) {
        setActiveVisitId(newKey);
      }
    }
  };

  const handleChangePhotoRole = (photoId: string, role: PhotoServiceRole) => {
    const nextPhotos = photos.map((p) =>
      p.id === photoId ? { ...p, serviceRole: role, roleSource: 'manual' as const } : p
    );
    recomputeClusters(nextPhotos, draftVisits);
  };

  const handleChangePhotoTrap = (photoId: string, trapNumber: number) => {
    setPhotos((prev) => prev.map((p) => (p.id === photoId ? { ...p, trapNumber } : p)));
  };

  const handleRemovePhoto = (photoId: string) => {
    const target = photos.find((p) => p.id === photoId);
    if (target) {
      try {
        URL.revokeObjectURL(target.previewUrl);
      } catch {
        // ignore
      }
    }
    const remaining = photos.filter((p) => p.id !== photoId);
    const { nextDrafts } = recomputeClusters(remaining, draftVisits);
    if (activeVisitId && !nextDrafts.some((d) => d.id === activeVisitId)) {
      setActiveVisitId(null);
    }
  };

  const removeVisitFromQueue = (
    visit: DraftServiceVisit,
    currentPhotos: AuditedPhoto[] = photos,
    currentDrafts: DraftServiceVisit[] = draftVisits
  ) => {
    const toRemove = new Set(visit.photoIds);
    currentPhotos.forEach((p) => {
      if (toRemove.has(p.id)) {
        try {
          URL.revokeObjectURL(p.previewUrl);
        } catch {
          // ignore
        }
      }
    });
    const remainingPhotos = currentPhotos.filter((p) => !toRemove.has(p.id));
    const remainingDrafts = currentDrafts.filter((d) => d.id !== visit.id);
    const prevIds = new Set(remainingDrafts.map((d) => d.id));
    const { photosWithRoles, draftVisits: nextDrafts } = buildVisitClustersAndAssignRoles(
      remainingPhotos,
      clients,
      serviceLogs,
      remainingDrafts
    );
    const cleaned = sanitizeFreshDrafts(nextDrafts, prevIds);
    setPhotos(photosWithRoles);
    setDraftVisits(cleaned);
    return { photosWithRoles, nextDrafts: cleaned };
  };

  const handleSkipVisit = (visit: DraftServiceVisit) => {
    const { nextDrafts } = removeVisitFromQueue(visit);
    if (activeVisitId === visit.id) {
      setActiveVisitId(nextDrafts[0]?.id || null);
    }
    showAppToast(
      isAr ? `تم تخطي زيارة ${visit.clientName}.` : `Skipped ${visit.clientName} (${visit.serviceDate}).`,
      'info'
    );
  };

  const handleSaveVisit = async (visit: DraftServiceVisit, advanceNext = false) => {
    if (visit.existingConflictLog) {
      showAppToast(
        isAr
          ? 'يوجد سجل زيارة محفوظ مسبقاً لهذا العميل في نفس اليوم.'
          : 'This client already has a saved log on this date (1 log per day max).',
        'warning'
      );
      return;
    }

    if (visit.status === 'done' && visit.isSigned && !visit.clientSigneeName.trim()) {
      showAppToast(
        isAr
          ? 'يرجى إدخال اسم الموقّع أو تحويل التوقيع إلى "بدون توقيع".'
          : 'Enter the Client Representative Name or switch Sign-Off to Unsigned.',
        'warning'
      );
      return;
    }

    setSavingVisitId(visit.id);
    handleChangeVisit(visit.id, { saveState: 'saving', saveError: undefined });

    try {
      const res = await saveDraftVisitToFirestore(visit, photoMap, clients, currentUser, serviceLogs);
      setSavedCount((c) => c + 1);
      const { nextDrafts } = removeVisitFromQueue(visit);
      onSaveSuccess?.();
      window.dispatchEvent(new Event('wingi_queue_updated'));

      showAppToast(
        res.action === 'overwritten'
          ? isAr
            ? `تم تحديث الموعد المجدول وحفظ زيارة ${visit.clientName}.`
            : `Completed scheduled visit for ${visit.clientName} (${visit.serviceDate}).`
          : isAr
            ? `تم حفظ زيارة ${visit.clientName} (${visit.serviceDate}) بنجاح.`
            : `Saved visit for ${visit.clientName} (${visit.serviceDate}).`,
        'success'
      );

      if (advanceNext && nextDrafts.length > 0) {
        setActiveVisitId(nextDrafts[0].id);
      } else {
        setActiveVisitId(null);
      }
    } catch (err: any) {
      const msg = err?.message || (isAr ? 'تعذر حفظ الزيارة.' : 'Failed to save visit.');
      handleChangeVisit(visit.id, { saveState: 'error', saveError: msg });
      showAppToast(msg, 'error');
    } finally {
      setSavingVisitId(null);
    }
  };

  const handleSaveAllReady = async () => {
    if (readyVisits.length === 0 || batchSaving) return;

    const total = readyVisits.length;
    setBatchSaving({ done: 0, total, label: readyVisits[0].clientName });

    let workingPhotos = [...photos];
    let workingDrafts = [...draftVisits];
    let okCount = 0;
    let failCount = 0;

    for (let i = 0; i < readyVisits.length; i++) {
      const v = readyVisits[i];
      setBatchSaving({ done: i, total, label: v.clientName });
      try {
        await saveDraftVisitToFirestore(v, photoMap, clients, currentUser, serviceLogs);
        okCount += 1;
        setSavedCount((c) => c + 1);
        const nextState = removeVisitFromQueue(v, workingPhotos, workingDrafts);
        workingPhotos = nextState.photosWithRoles;
        workingDrafts = nextState.nextDrafts;
      } catch (err: any) {
        failCount += 1;
        handleChangeVisit(v.id, {
          saveState: 'error',
          saveError: err?.message || 'Failed to save visit.',
        });
      }
    }

    setBatchSaving(null);
    onSaveSuccess?.();
    window.dispatchEvent(new Event('wingi_queue_updated'));

    showAppToast(
      isAr
        ? `تم حفظ ${okCount} زيارة${failCount > 0 ? ` (${failCount} تعذر حفظها)` : ''}.`
        : `Saved ${okCount} visit(s)${failCount > 0 ? ` (${failCount} failed)` : ''}.`,
      failCount > 0 ? 'warning' : 'success'
    );
  };

  if (!isOpen) return null;

  const activeIdx = activeVisit ? draftVisits.findIndex((v) => v.id === activeVisit.id) : -1;
  const hasNextVisit = activeIdx >= 0 && draftVisits.length > 1;

  return (
    <div
      className="fixed inset-0 z-[105] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
      dir={isAr ? 'rtl' : 'ltr'}
      role="dialog"
      aria-modal="true"
      aria-label={isAr ? 'رفع وتجميع الصور دفعة واحدة' : 'Batch Photo Upload & Group Visits'}
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-5xl max-h-[94vh] flex flex-col overflow-hidden">
        {/* Top Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50 dark:bg-slate-950/60 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {activeVisit && (
              <button
                type="button"
                onClick={() => setActiveVisitId(null)}
                className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                aria-label={isAr ? 'رجوع للقائمة' : 'Back to stops'}
              >
                <ArrowLeft className={`w-4 h-4 ${isAr ? 'rotate-180' : ''}`} />
              </button>
            )}
            <div className="w-9 h-9 rounded-xl bg-[#0d949b]/15 text-[#0d949b] dark:text-[#4ad6dc] flex items-center justify-center shrink-0">
              <Images className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                {activeVisit
                  ? isAr
                    ? `مراجعة وتعديل زيارة: ${activeVisit.clientName}`
                    : `Edit Visit Log: ${activeVisit.clientName}`
                  : isAr
                    ? 'دفعة صور — تجميع الزيارات تلقائياً'
                    : 'Batch Photos — Auto-Group Visits'}
              </h3>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                {photos.length === 0
                  ? isAr
                    ? 'اختر جميع صور اليوم من المعرض ليتم تجميعها حسب الموقع والوقت'
                    : 'Select all day’s gallery photos to group by client, location & time'
                  : isAr
                    ? `${photos.length} صورة · ${draftVisits.length} زيارة للمراجعة${savedCount > 0 ? ` · تم حفظ ${savedCount}` : ''}`
                    : `${photos.length} photo(s) · ${draftVisits.length} stop(s) to review${savedCount > 0 ? ` · ${savedCount} saved` : ''}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => void handleFiles(e.target.files)}
            />
            {photos.length > 0 && !activeVisit && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={Boolean(importProgress) || Boolean(batchSaving)}
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{isAr ? 'إضافة صور' : 'Add Photos'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              disabled={Boolean(batchSaving)}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer disabled:opacity-50"
              aria-label={isAr ? 'إغلاق' : 'Close'}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* Import progress bar */}
          {importProgress && (
            <div className="p-4 rounded-xl bg-[#0d949b]/10 border border-[#0d949b]/30 flex items-center gap-3">
              <Loader2 className="w-5 h-5 text-[#0d949b] animate-spin shrink-0" />
              <div className="flex-1 space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-100">
                  <span>{isAr ? 'جاري قراءة بيانات GPS والوقت...' : 'Reading GPS & photo timestamps...'}</span>
                  <span className="font-mono tabular-nums">
                    {importProgress.done}/{importProgress.total}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                  <div
                    className="h-full bg-[#0d949b] transition-all duration-200"
                    style={{ width: `${Math.round((importProgress.done / Math.max(1, importProgress.total)) * 100)}%` }}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Batch save progress bar */}
          {batchSaving && (
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 flex items-center gap-3">
              <Loader2 className="w-5 h-5 text-emerald-600 animate-spin shrink-0" />
              <div className="flex-1 space-y-1">
                <div className="flex items-center justify-between text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                  <span>
                    {isAr ? `جاري حفظ: ${batchSaving.label}` : `Saving: ${batchSaving.label}`}
                  </span>
                  <span className="font-mono tabular-nums">
                    {batchSaving.done}/{batchSaving.total}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-emerald-200 dark:bg-emerald-900 overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 transition-all duration-200"
                    style={{ width: `${Math.round((batchSaving.done / Math.max(1, batchSaving.total)) * 100)}%` }}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Empty state / dropzone */}
          {photos.length === 0 && !importProgress ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                void handleFiles(e.dataTransfer.files);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-2xl p-10 sm:p-14 text-center cursor-pointer transition space-y-4 ${
                isDragging
                  ? 'border-[#0d949b] bg-[#0d949b]/10'
                  : 'border-slate-300 dark:border-slate-700 hover:border-[#0d949b] bg-slate-50/70 dark:bg-slate-950/40'
              }`}
            >
              <div className="w-16 h-16 mx-auto rounded-2xl bg-[#0d949b]/15 text-[#0d949b] dark:text-[#4ad6dc] flex items-center justify-center">
                <Upload className="w-8 h-8" />
              </div>
              <div className="space-y-1.5 max-w-md mx-auto">
                <h4 className="text-base font-bold text-slate-900 dark:text-white">
                  {isAr ? 'اختر جميع صور اليوم من المعرض دفعة واحدة' : 'Drop or select all of today’s gallery photos'}
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {isAr
                    ? 'سيقوم النظام بتجميع الصور تلقائياً حسب العميل والموقع والوقت، مع إمكانية تعديل التاريخ، الوقت، التوقيع، الملاحظات، وجميع بيانات كل زيارة قبل الحفظ.'
                    : 'Photos are automatically grouped by client, location, and time into Before/After visits. You can edit the date, timestamps, client, signature, notes, and every other field before saving.'}
                </p>
              </div>
              <div className="pt-1">
                <span className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0d949b] hover:bg-[#0b7f85] text-white text-xs sm:text-sm font-semibold shadow-sm">
                  <Camera className="w-4 h-4" />
                  <span>{isAr ? 'اختيار الصور من المعرض' : 'Select Photos from Gallery'}</span>
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isAr
                  ? 'ملاحظة: الصور الأصلية من الكاميرا تحفظ الموقع والوقت بشكل أفضل من صور واتساب.'
                  : 'Tip: Original camera-roll photos keep GPS & capture times (WhatsApp strips them).'}
              </p>
            </div>
          ) : activeVisit ? (
            /* Full editable visit log form */
            <PhotoAuditVisitEditor
              visit={activeVisit}
              photos={activeVisitPhotos}
              clients={clients}
              isReadOnly={false}
              isSaving={savingVisitId === activeVisit.id}
              hasNext={hasNextVisit}
              onChangeVisit={handleChangeVisit}
              onChangePhotoRole={handleChangePhotoRole}
              onChangePhotoTrap={handleChangePhotoTrap}
              onChangePhotoDateTime={handleChangePhotoDateTime}
              onReassignPhotoClient={handleReassignPhotoClient}
              onReassignVisitClient={handleReassignVisitClient}
              onDeletePhoto={handleRemovePhoto}
              onSaveVisit={(v, advance) => void handleSaveVisit(v, advance)}
              onSkipVisit={handleSkipVisit}
              onDeleteVisit={handleSkipVisit}
              onInspectPhoto={(p) => setLightboxPhoto(p)}
            />
          ) : (
            /* Grouped stops review */
            <div className="space-y-5">
              {/* Unassigned photos needing manual client match */}
              {unassignedPhotos.length > 0 && (
                <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/50 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-200">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>
                        {isAr
                          ? `${unassignedPhotos.length} صورة تحتاج تحديد العميل يدوياً`
                          : `${unassignedPhotos.length} photo(s) need a client assigned`}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleAutoMatchByTime}
                      className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>{isAr ? 'مطابقة تلقائية بالوقت القريب' : 'Match by Nearby Time'}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {unassignedPhotos.map((p) => (
                      <div
                        key={p.id}
                        className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-900/50 rounded-xl p-2.5 flex items-center gap-2.5"
                      >
                        <img
                          src={p.previewUrl}
                          alt={p.fileName}
                          onClick={() => setLightboxPhoto(p)}
                          className="w-14 h-14 rounded-lg object-cover shrink-0 cursor-pointer bg-slate-200 dark:bg-slate-800"
                        />
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300 truncate">
                              {p.captureDate} · {p.time24}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleRemovePhoto(p.id)}
                              className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                              aria-label={isAr ? 'حذف' : 'Remove'}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <SearchableClientSelect
                            clients={clients}
                            value=""
                            onChange={(cid) => handleReassignPhotoClient(p.id, cid)}
                            placeholder={isAr ? 'اختر العميل...' : 'Assign client...'}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Grouped Visits List */}
              {draftVisits.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  {savedCount > 0
                    ? isAr
                      ? 'تم حفظ جميع الزيارات بنجاح!'
                      : 'All grouped visits have been saved!'
                    : isAr
                      ? 'حدد العميل للصور أعلاه لإنشاء زيارات.'
                      : 'Assign clients to the photos above to create grouped visit stops.'}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      {isAr ? `الزيارات المجمّعة (${draftVisits.length})` : `Grouped Visit Stops (${draftVisits.length})`}
                    </h4>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {isAr
                        ? 'اضغط على أي زيارة لتعديل التاريخ والوقت والتوقيع والتفاصيل'
                        : 'Click any stop to edit date, timestamps, signature & all details'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-3">
                    {draftVisits.map((visit) => {
                      const stopPhotos = visit.photoIds
                        .map((id) => photoMap.get(id))
                        .filter((p): p is AuditedPhoto => !!p);
                      const hasConflict = Boolean(visit.existingConflictLog);
                      const hasScheduled = Boolean(visit.existingScheduledLog);
                      const hasGps = stopPhotos.some((p) => p.gpsStatus === 'valid');

                      return (
                        <div
                          key={visit.id}
                          className={`rounded-2xl border p-4 transition flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                            hasConflict
                              ? 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800/50'
                              : hasScheduled
                                ? 'bg-indigo-50/50 dark:bg-indigo-950/15 border-indigo-200 dark:border-indigo-800/40'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-[#0d949b]/60'
                          }`}
                        >
                          <div className="flex items-start gap-3.5 min-w-0 flex-1">
                            {/* Photo cluster preview */}
                            <div className="flex -space-x-2 rtl:space-x-reverse shrink-0 pt-0.5">
                              {stopPhotos.slice(0, 3).map((p) => (
                                <img
                                  key={p.id}
                                  src={p.previewUrl}
                                  alt={p.fileName}
                                  onClick={() => setLightboxPhoto(p)}
                                  className="w-12 h-12 rounded-xl object-cover ring-2 ring-white dark:ring-slate-900 bg-slate-200 dark:bg-slate-800 cursor-pointer"
                                />
                              ))}
                              {stopPhotos.length > 3 && (
                                <div className="w-12 h-12 rounded-xl bg-slate-800 text-white text-xs font-bold flex items-center justify-center ring-2 ring-white dark:ring-slate-900">
                                  +{stopPhotos.length - 3}
                                </div>
                              )}
                            </div>

                            {/* Stop summary */}
                            <div className="min-w-0 flex-1 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <h5 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                  {visit.clientName}
                                  {visit.branchName ? (
                                    <span className="font-medium text-slate-500 dark:text-slate-400">
                                      {' '}/ {visit.branchName}
                                    </span>
                                  ) : null}
                                </h5>

                                {hasConflict ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200">
                                    <AlertTriangle className="w-3 h-3" />
                                    <span>{isAr ? 'مسجّلة اليوم بالفعل' : 'Already logged today'}</span>
                                  </span>
                                ) : hasScheduled ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800 dark:bg-indigo-900/50 dark:text-indigo-200">
                                    <RefreshCw className="w-3 h-3" />
                                    <span>{isAr ? 'سيكمل الموعد المجدول' : 'Completes scheduled slot'}</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200">
                                    <CheckCircle2 className="w-3 h-3" />
                                    <span>{isAr ? 'جاهز للمراجعة' : 'Ready'}</span>
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                                <span className="inline-flex items-center gap-1">
                                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                                  {visit.serviceDate}
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                                  {visit.timeIn}–{visit.timeOut}
                                </span>
                                <span>
                                  {visit.beforePhotoIds.length} {isAr ? 'قبل' : 'before'} · {visit.afterPhotoIds.length} {isAr ? 'بعد' : 'after'}
                                </span>
                                {hasGps && (
                                  <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-sans font-medium">
                                    <MapPin className="w-3 h-3" />
                                    {isAr ? 'موقع GPS مطابق' : 'GPS matched'}
                                  </span>
                                )}
                                {visit.isSigned && (
                                  <span className="font-sans font-medium text-indigo-600 dark:text-indigo-400">
                                    {isAr ? 'موقّع' : 'Signed'}
                                  </span>
                                )}
                              </div>

                              {visit.saveError && (
                                <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                                  {visit.saveError}
                                </p>
                              )}
                            </div>
                          </div>

                          {/* Actions */}
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleSkipVisit(visit)}
                              disabled={Boolean(batchSaving)}
                              className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              <SkipForward className="w-3.5 h-3.5" />
                              <span>{isAr ? 'تخطي' : 'Skip'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setActiveVisitId(visit.id)}
                              disabled={Boolean(batchSaving)}
                              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#0d949b] hover:bg-[#0b7f85] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              <span>{isAr ? 'تعديل النموذج' : 'Edit Visit Form'}</span>
                              <ChevronRight className={`w-3.5 h-3.5 ${isAr ? 'rotate-180' : ''}`} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sticky Footer (only in overview mode when stops exist) */}
        {!activeVisit && photos.length > 0 && (
          <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="text-xs text-slate-600 dark:text-slate-400">
              {readyVisits.length > 0 ? (
                <span>
                  <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
                    {readyVisits.length}
                  </strong>{' '}
                  {isAr ? 'زيارة جاهزة للحفظ' : 'visit(s) ready to save'}
                </span>
              ) : (
                <span>{isAr ? 'راجع الزيارات أعلاه قبل الحفظ' : 'Review stops above before saving'}</span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={Boolean(batchSaving)}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                {isAr ? 'إغلاق' : 'Close'}
              </button>

              {readyVisits.length > 0 && (
                <SaveActionButton
                  type="button"
                  isLoading={Boolean(batchSaving)}
                  isAr={isAr}
                  savingText={isAr ? 'جاري الحفظ...' : 'Saving...'}
                  savedText={isAr ? 'تم الحفظ' : 'Saved'}
                  disabled={Boolean(batchSaving)}
                  onClick={() => void handleSaveAllReady()}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>
                    {isAr
                      ? `حفظ الجاهز (${readyVisits.length})`
                      : `Save All Ready (${readyVisits.length})`}
                  </span>
                </SaveActionButton>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Lightbox photo preview */}
      {lightboxPhoto && (
        <div
          className="fixed inset-0 z-[120] bg-black/85 flex items-center justify-center p-4"
          onClick={() => setLightboxPhoto(null)}
        >
          <div className="relative max-w-4xl max-h-[90vh] flex flex-col items-center gap-3" onClick={(e) => e.stopPropagation()}>
            <img
              src={lightboxPhoto.previewUrl}
              alt={lightboxPhoto.fileName}
              className="max-h-[78vh] w-auto rounded-xl object-contain"
            />
            <div className="flex flex-wrap items-center justify-center gap-3 text-xs text-slate-200 font-mono">
              <span>{lightboxPhoto.fileName}</span>
              <span>·</span>
              <span>{lightboxPhoto.captureDate} {lightboxPhoto.time24}</span>
              {lightboxPhoto.distanceMeters !== null && (
                <>
                  <span>·</span>
                  <span>{lightboxPhoto.distanceMeters}m</span>
                </>
              )}
              <button
                type="button"
                onClick={() => setLightboxPhoto(null)}
                className="px-3 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white font-sans font-semibold cursor-pointer"
              >
                {isAr ? 'إغلاق' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
