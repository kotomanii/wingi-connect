import React, { useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../utils/LanguageContext';
import { Client, ServiceLog, UserProfile } from '../types';
import { WingiInlineLoader } from './WingiLoader';
import SaveActionButton from './SaveActionButton';
import LiquidGlassSearch from './LiquidGlassSearch';
import OriginAwareMenu, { OriginAwareMenuItem } from './OriginAwareMenu';
import {
  Camera,
  MapPin,
  Calendar,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  AlertTriangle,
  Building2,
  Printer,
  Upload,
  Trash2,
  HelpCircle,
  X,
  Download,
  Users,
  ListChecks,
  ChevronLeft,
  ChevronRight,
  Wand2,
  ShieldAlert,
  History,
  Edit3,
  Save,
  Search,
  CheckSquare,
  Square,
  RefreshCw,
  ArrowLeftRight,
  SkipForward,
  Loader2,
} from 'lucide-react';
import WingiLogo from './WingiLogo';
import SearchableClientSelect from './SearchableClientSelect';
import PhotoAuditVisitEditor from './PhotoAuditVisitEditor';
import PhotoAuditCompareModal from './PhotoAuditCompareModal';
import {
  analyzeBatchErrors,
  AuditedPhoto,
  BulkAuditSessionEntry,
  buildVisitClustersAndAssignRoles,
  classifyExistingDayLogs,
  compareDateTimeDesc,
  deleteSavedServiceLogDoc,
  DraftServiceVisit,
  formatTime12From24,
  parseExifPhoto,
  PhotoServiceRole,
  propagateSessionClients,
  saveDraftVisitToFirestore,
  updateExistingServiceLogInFirestore,
} from '../utils/photoAuditUtils';
import { getEffectiveServiceLogDate, isSavedAndLoggedVisit } from '../utils/serviceLogUtils';
import { requestPasswordDeletion } from '../utils/passwordConfirmService';
import {
  PasscodeActionAudit,
  subscribePasscodeActions,
} from '../utils/passcodeAuditLogger';
import { recordStaffAction } from '../utils/staffActivityTracker';
import { showAppToast } from '../utils/appToast';
import { hasExactClientCoordinates, calculateDistanceKm } from '../utils/locationUtils';

interface PhotoMetadataInspectorProps {
  clients: Client[];
  serviceLogs: ServiceLog[];
  currentUser?: UserProfile;
  userRole?: string;
}

type AuditWorkspaceMode =
  | 'way1_all'
  | 'way2_single'
  | 'way3_client'
  | 'error_analyzer'
  | 'audit_history';

const BULK_HISTORY_STORAGE_KEY = 'wingi_bulk_photo_audit_sessions_v1';

export default function PhotoMetadataInspector({
  clients,
  serviceLogs,
  currentUser,
  userRole = 'owner',
}: PhotoMetadataInspectorProps) {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const isReadOnly = (userRole || '').toLowerCase() === 'accountant';

  const actor: UserProfile = currentUser || {
    id: 'photo_audit_operator',
    name: 'Photo Audit Operator',
    email: '',
    role: (userRole as any) || 'operator',
    avatarColor: 'bg-indigo-600',
  };

  // Core state
  const [photos, setPhotos] = useState<AuditedPhoto[]>([]);
  const [draftVisits, setDraftVisits] = useState<DraftServiceVisit[]>([]);
  const [activeMode, setActiveMode] = useState<AuditWorkspaceMode>('way1_all');
  const [gpsRadiusMeters, setGpsRadiusMeters] = useState<number>(20);
  const [isProcessing, setIsProcessing] = useState(false);
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [showHelp, setShowHelp] = useState(false);

  // Real-time session counters & progress telemetry
  const [totalImagesProcessedCount, setTotalImagesProcessedCount] = useState(0);
  const [imagesLoggedToHistoryCount, setImagesLoggedToHistoryCount] = useState(0);
  const [visitsLoggedToHistoryCount, setVisitsLoggedToHistoryCount] = useState(0);
  const [visitsSkippedCount, setVisitsSkippedCount] = useState(0);
  const [comparingVisitId, setComparingVisitId] = useState<string | null>(null);

  // Batch Save Progress
  const [bulkSaveProgress, setBulkSaveProgress] = useState<{
    running: boolean;
    doneVisits: number;
    totalVisits: number;
    doneImages: number;
    totalImages: number;
    loggedImages: number;
    label: string;
  } | null>(null);

  // Way 1 filters & editing modal/drawer
  const [way1Filter, setWay1Filter] = useState<'all' | 'ready' | 'issues' | 'conflicts'>('all');
  const [editingVisitId, setEditingVisitId] = useState<string | null>(null);

  // Way 2 steppers (Image-by-Image OR Visit-by-Visit)
  const [way2SubMode, setWay2SubMode] = useState<'visit_by_visit' | 'image_by_image'>('visit_by_visit');
  const [way2VisitIndex, setWay2VisitIndex] = useState<number>(0);
  const [way2PhotoIndex, setWay2PhotoIndex] = useState<number>(0);

  // Way 3 per-client expansion & filtering
  const [clientSearchTerm, setClientSearchTerm] = useState('');
  const [expandedClients, setExpandedClients] = useState<Record<string, boolean>>({});
  const [way3ExpandedVisitId, setWay3ExpandedVisitId] = useState<string | null>(null);

  // Lightbox
  const [lightboxPhoto, setLightboxPhoto] = useState<AuditedPhoto | null>(null);

  // History Audit & Saved Logs management
  const [bulkSessions, setBulkSessions] = useState<BulkAuditSessionEntry[]>(() => {
    try {
      const raw = localStorage.getItem(BULK_HISTORY_STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [passcodeHistory, setPasscodeHistory] = useState<PasscodeActionAudit[]>([]);
  const [savedLogSearch, setSavedLogSearch] = useState('');
  const [editingSavedLog, setEditingSavedLog] = useState<ServiceLog | null>(null);
  const [savedLogForm, setSavedLogForm] = useState<{
    originalDate: string;
    timeIn: string;
    timeOut: string;
    status: 'done' | 'cancelled';
    comments: string;
    isSigned: boolean;
    clientSigneeName: string;
    unsignedReasonCategory: string;
  } | null>(null);

  // Subscribe to passcode_actions_history for audit trail
  useEffect(() => {
    const unsub = subscribePasscodeActions((records) => {
      setPasscodeHistory(records);
    });
    return () => unsub();
  }, []);

  // Clamp steppers within bounds after deletions or re-grouping
  useEffect(() => {
    if (draftVisits.length > 0 && way2VisitIndex >= draftVisits.length) {
      setWay2VisitIndex(draftVisits.length - 1);
    }
  }, [draftVisits.length, way2VisitIndex]);

  useEffect(() => {
    if (photos.length > 0 && way2PhotoIndex >= photos.length) {
      setWay2PhotoIndex(photos.length - 1);
    }
  }, [photos.length, way2PhotoIndex]);

  // Cleanup preview object URLs on unmount
  useEffect(() => {
    return () => {
      photos.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-cluster draft visits whenever photos, clients, or serviceLogs change
  const recomputeClusters = (
    nextPhotos: AuditedPhoto[],
    prevDrafts: DraftServiceVisit[] = draftVisits
  ) => {
    const { photosWithRoles, draftVisits: nextDrafts } = buildVisitClustersAndAssignRoles(
      nextPhotos,
      clients,
      serviceLogs,
      prevDrafts
    );
    setPhotos(photosWithRoles);
    setDraftVisits(nextDrafts);
    return { photosWithRoles, nextDrafts };
  };

  // Re-evaluate existing conflict logs whenever live Firestore serviceLogs update
  useEffect(() => {
    if (photos.length === 0) return;
    recomputeClusters(photos, draftVisits);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serviceLogs]);

  const recordBulkSessionEntry = (entry: Omit<BulkAuditSessionEntry, 'id' | 'timestamp' | 'actorName' | 'actorRole'>) => {
    const full: BulkAuditSessionEntry = {
      ...entry,
      id: `bulk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      actorName: actor.name || 'Operator',
      actorRole: actor.role || 'operator',
    };
    setBulkSessions((prev) => {
      const next = [full, ...prev].slice(0, 60);
      try {
        localStorage.setItem(BULK_HISTORY_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota
      }
      return next;
    });
  };

  // Bulk file importer (supports 100+ files without locking UI)
  const handleFiles = async (fileList: FileList) => {
    const imageFiles: File[] = [];
    for (let i = 0; i < fileList.length; i++) {
      const f = fileList[i];
      if (f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name)) {
        imageFiles.push(f);
      }
    }
    if (imageFiles.length === 0) {
      showAppToast(isAr ? 'لم يتم العثور على ملفات صور صالحة.' : 'No valid image files found.', 'warning');
      return;
    }

    setIsProcessing(true);
    setImportProgress({ done: 0, total: imageFiles.length });

    const parsedBatch: AuditedPhoto[] = [];
    const CHUNK_SIZE = 8;

    for (let i = 0; i < imageFiles.length; i += CHUNK_SIZE) {
      const slice = imageFiles.slice(i, i + CHUNK_SIZE);
      const chunkResults = await Promise.all(
        slice.map((file) => parseExifPhoto(file, clients, gpsRadiusMeters))
      );
      parsedBatch.push(...chunkResults);
      setImportProgress({ done: Math.min(i + CHUNK_SIZE, imageFiles.length), total: imageFiles.length });
      setTotalImagesProcessedCount((prev) => prev + slice.length);
      // Yield to browser paint loop for responsiveness on 100+ photos
      await new Promise((r) => setTimeout(r, 0));
    }

    const combined = [...photos, ...parsedBatch];
    // Auto-run nearby-time GPS propagation for missing-GPS photos (e.g. WhatsApp stripped images)
    const { updated: propagated, propagatedCount } = propagateSessionClients(combined, 90);
    // Sort photos strictly Newest First
    propagated.sort((a, b) =>
      compareDateTimeDesc(a.captureDate, a.captureTime, b.captureDate, b.captureTime)
    );

    const { nextDrafts } = recomputeClusters(propagated, draftVisits);
    setExpandedClients((prev) => {
      const next = { ...prev };
      nextDrafts.forEach((v) => {
        if (next[v.clientId] === undefined) next[v.clientId] = true;
      });
      return next;
    });

    setIsProcessing(false);
    setImportProgress(null);

    void recordStaffAction(
      actor,
      'Photo Audit Bulk Import',
      `Imported & scanned ${parsedBatch.length} photos into ${nextDrafts.length} visits`
    );

    showAppToast(
      isAr
        ? `تم تحليل ${parsedBatch.length} صورة واكتشاف ${nextDrafts.length} زيارة${propagatedCount > 0 ? ` (مطابقة زمنية لـ ${propagatedCount} صورة)` : ''}.`
        : `Analyzed ${parsedBatch.length} images into ${nextDrafts.length} service visits${propagatedCount > 0 ? ` (${propagatedCount} matched by nearby session time)` : ''}.`,
      'success'
    );
  };

  // Re-evaluate all GPS distances if geofence tolerance radius changes
  const handleRadiusChange = (newRadius: number) => {
    setGpsRadiusMeters(newRadius);
    if (photos.length === 0) return;

    const rescored = photos.map((p) => {
      if (p.latitude === null || p.longitude === null || p.matchSource === 'manual') return p;
      let bestClient: Client | null = null;
      let minDist = Infinity;
      for (const c of clients) {
        if (!c.id || !hasExactClientCoordinates(c)) continue;
        const d = Math.round(
          calculateDistanceKm(p.latitude, p.longitude, Number(c.latitude), Number(c.longitude)) * 1000
        );
        if (d < minDist) {
          minDist = d;
          bestClient = c;
        }
      }
      if (!bestClient) return p;
      const valid = minDist <= newRadius;
      return {
        ...p,
        gpsStatus: (valid ? 'valid' : 'out_of_bounds') as AuditedPhoto['gpsStatus'],
        distanceMeters: minDist,
        matchedClientId: valid || minDist <= 2500 ? bestClient.id || '' : '',
        matchedClient: valid || minDist <= 2500 ? bestClient : null,
        matchSource: (valid ? 'gps_verified' : 'gps_out_of_bounds') as AuditedPhoto['matchSource'],
      };
    });

    recomputeClusters(rescored, draftVisits);
  };

  // Photo-level mutations
  const handleReassignPhotoClient = (photoId: string, newClientId: string) => {
    if (isReadOnly) return;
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
    if (isReadOnly) return;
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
    if (editingVisitId === visitId) setEditingVisitId(nextGroupKey);
    if (way3ExpandedVisitId === visitId) setWay3ExpandedVisitId(nextGroupKey);
  };

  const handleChangePhotoDateTime = (photoId: string, newDate: string, newTime?: string) => {
    if (isReadOnly) return;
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
    recomputeClusters(nextPhotos, nextDraftsInput);
  };

  const handleChangePhotoRole = (photoId: string, role: PhotoServiceRole) => {
    if (isReadOnly) return;
    const nextPhotos = photos.map((p) =>
      p.id === photoId ? { ...p, serviceRole: role, roleSource: 'manual' as const } : p
    );
    recomputeClusters(nextPhotos, draftVisits);
  };

  const handleChangePhotoTrap = (photoId: string, trapNumber: number) => {
    if (isReadOnly) return;
    setPhotos((prev) => prev.map((p) => (p.id === photoId ? { ...p, trapNumber } : p)));
  };

  // Passcode-protected Photo Delete
  const handleDeletePhotoWithPasscode = async (photo: AuditedPhoto) => {
    if (isReadOnly) return;
    const confirmed = await requestPasswordDeletion({
      currentUser: actor,
      actionType: 'SERVICE_LOG_DELETE',
      actionTitleEn: 'Delete Photo from Photo Audit Queue',
      actionTitleAr: 'حذف صورة من قائمة تدقيق الصور',
      targetDetailsEn: `${photo.fileName} (${photo.captureDate} ${photo.time24})`,
      targetDetailsAr: `${photo.fileName} (${photo.captureDate} ${photo.time24})`,
      entityType: 'service_log',
      entityId: photo.id,
      entityLabel: `${photo.matchedClient?.name || 'Unassigned'} - ${photo.fileName}`,
      changeSummary: `Deleted photo "${photo.fileName}" (${photo.captureDate}) from photo audit batch`,
      beforeSnapshot: {
        fileName: photo.fileName,
        captureDate: photo.captureDate,
        captureTime: photo.captureTime,
        clientName: photo.matchedClient?.name || 'Unassigned',
      },
    });
    if (!confirmed) return;

    URL.revokeObjectURL(photo.previewUrl);
    const remaining = photos.filter((p) => p.id !== photo.id);
    recomputeClusters(remaining, draftVisits);
    showAppToast(isAr ? 'تم حذف الصورة وتسجيل العملية.' : 'Photo deleted & audited.', 'info');
  };

  // Passcode-protected Visit Delete
  const handleDeleteVisitWithPasscode = async (visit: DraftServiceVisit) => {
    if (isReadOnly) return;
    const confirmed = await requestPasswordDeletion({
      currentUser: actor,
      actionType: 'SERVICE_LOG_DELETE',
      actionTitleEn: 'Delete Staged Visit from Photo Audit',
      actionTitleAr: 'حذف زيارة مجدولة من تدقيق الصور',
      targetDetailsEn: `${visit.clientName} · ${visit.serviceDate} (${visit.photoIds.length} photos)`,
      targetDetailsAr: `${visit.clientName} · ${visit.serviceDate} (${visit.photoIds.length} صور)`,
      entityType: 'service_log',
      entityId: visit.id,
      entityLabel: `${visit.clientName} (${visit.serviceDate})`,
      changeSummary: `Deleted staged photo-audit visit for ${visit.clientName} on ${visit.serviceDate} (${visit.photoIds.length} photos)`,
      beforeSnapshot: {
        clientId: visit.clientId,
        clientName: visit.clientName,
        serviceDate: visit.serviceDate,
        photoCount: visit.photoIds.length,
      },
    });
    if (!confirmed) return;

    const toRemove = new Set(visit.photoIds);
    photos.forEach((p) => {
      if (toRemove.has(p.id)) URL.revokeObjectURL(p.previewUrl);
    });
    const remaining = photos.filter((p) => !toRemove.has(p.id));
    const remainingDrafts = draftVisits.filter((d) => d.id !== visit.id);
    recomputeClusters(remaining, remainingDrafts);
    if (editingVisitId === visit.id) setEditingVisitId(null);
    showAppToast(isAr ? 'تم حذف الزيارة وتسجيل العملية.' : 'Visit removed & action audited.', 'info');
  };

  // Passcode-protected Clear All
  const handleClearAllWithPasscode = async () => {
    if (photos.length === 0 || isReadOnly) return;
    const confirmed = await requestPasswordDeletion({
      currentUser: actor,
      actionType: 'SERVICE_LOG_DELETE',
      actionTitleEn: 'Clear All Staged Photos & Visits in Photo Audit',
      actionTitleAr: 'مسح جميع الصور والزيارات في أداة تدقيق الصور',
      targetDetailsEn: `${photos.length} photos across ${draftVisits.length} staged visits`,
      targetDetailsAr: `${photos.length} صورة عبر ${draftVisits.length} زيارة`,
      entityType: 'service_log',
      entityId: `bulk_clear_${Date.now()}`,
      entityLabel: `Clear ${photos.length} Staged Photos`,
      changeSummary: `Cleared entire staged Photo Audit queue (${photos.length} photos, ${draftVisits.length} visits)`,
      beforeSnapshot: { photoCount: photos.length, visitCount: draftVisits.length },
    });
    if (!confirmed) return;

    photos.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    setPhotos([]);
    setDraftVisits([]);
    setEditingVisitId(null);
    setComparingVisitId(null);
    setWay3ExpandedVisitId(null);
    setWay2VisitIndex(0);
    setWay2PhotoIndex(0);
    showAppToast(isAr ? 'تم مسح قائمة التدقيق وتسجيل العملية.' : 'Photo Audit workspace cleared & audited.', 'info');
  };

  // Remove a saved or skipped visit & its staged photos cleanly from Photo Audit
  const removeVisitFromQueue = (
    visit: DraftServiceVisit,
    currentPhotos: AuditedPhoto[],
    currentDrafts: DraftServiceVisit[]
  ) => {
    const toRemove = new Set(visit.photoIds);
    currentPhotos.forEach((p) => {
      if (toRemove.has(p.id)) URL.revokeObjectURL(p.previewUrl);
    });
    const remainingPhotos = currentPhotos.filter((p) => !toRemove.has(p.id));
    const remainingDrafts = currentDrafts.filter((d) => d.id !== visit.id);
    const { photosWithRoles, draftVisits: nextDrafts } = buildVisitClustersAndAssignRoles(
      remainingPhotos,
      clients,
      serviceLogs,
      remainingDrafts
    );
    setPhotos(photosWithRoles);
    setDraftVisits(nextDrafts);
    if (editingVisitId === visit.id) setEditingVisitId(null);
    if (comparingVisitId === visit.id) setComparingVisitId(null);
    if (way3ExpandedVisitId === visit.id) setWay3ExpandedVisitId(null);
    return { photosWithRoles, nextDrafts };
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
              timestampSource: 'manual' as const,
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
          if (doneLog) nextVisit.selectedForBulk = false;
        }
        return nextVisit;
      })
    );
  };

  const photoMap = useMemo(() => {
    const map = new Map<string, AuditedPhoto>();
    photos.forEach((p) => map.set(p.id, p));
    return map;
  }, [photos]);

  const auditIssues = useMemo(
    () => analyzeBatchErrors(photos, draftVisits),
    [photos, draftVisits]
  );

  const blockingErrorVisitIds = useMemo(() => {
    const set = new Set<string>();
    auditIssues.forEach((iss) => {
      if (iss.severity === 'error' && iss.visitId) set.add(iss.visitId);
    });
    return set;
  }, [auditIssues]);

  // Case 2: Skip logging a visit — deletes the photos & draft log from Photo Audit (keeps matched old log untouched)
  const handleSkipVisit = (
    visit: DraftServiceVisit,
    mode: BulkAuditSessionEntry['mode'] = 'single_visit'
  ) => {
    if (isReadOnly) return;
    removeVisitFromQueue(visit, photos, draftVisits);
    setVisitsSkippedCount((c) => c + 1);

    recordBulkSessionEntry({
      mode,
      clientId: visit.clientId,
      clientName: visit.clientName,
      serviceDate: visit.serviceDate,
      totalProcessed: 1,
      savedCount: 0,
      updatedCount: 0,
      skippedCount: 1,
      failedCount: 0,
      summary: `Skipped ${visit.clientName} (${visit.serviceDate}) — removed ${visit.photoIds.length} photo(s) from Photo Audit`,
      errors: [],
    });

    void recordStaffAction(
      actor,
      'Photo Audit Visit Skipped',
      `Skipped & removed ${visit.clientName} (${visit.serviceDate}, ${visit.photoIds.length} photos)`
    );

    showAppToast(
      isAr
        ? `تم تخطي الزيارة وإزالة ${visit.photoIds.length} صورة من تدقيق الصور.`
        : `Visit skipped — removed draft log & ${visit.photoIds.length} photo(s) from Photo Audit.`,
      'info'
    );
  };

  // Case 1B: Existing log edited & saved inside Compare modal -> auto-skip & remove new photo audit visit & its photos
  const handleExistingSavedAndSkipNew = (visit: DraftServiceVisit) => {
    removeVisitFromQueue(visit, photos, draftVisits);
    setVisitsSkippedCount((c) => c + 1);

    recordBulkSessionEntry({
      mode: 'log_edit',
      clientId: visit.clientId,
      clientName: visit.clientName,
      serviceDate: visit.serviceDate,
      totalProcessed: 1,
      savedCount: 0,
      updatedCount: 1,
      skippedCount: 1,
      failedCount: 0,
      summary: `Edited existing log for ${visit.clientName} (${visit.serviceDate}) & removed new Photo Audit visit (${visit.photoIds.length} photos)`,
      errors: [],
    });

    void recordStaffAction(
      actor,
      'Updated Existing Log Only',
      `Edited old log for ${visit.clientName} (${visit.serviceDate}); new Photo Audit visit removed`
    );

    showAppToast(
      isAr
        ? 'تم حفظ تعديلات السجل القديم وإزالة الزيارة الجديدة وصورها تلقائياً.'
        : 'Existing log updated! New Photo Audit visit & its photos were automatically skipped and removed.',
      'success'
    );
  };

  // Case 1A: Save a single DraftServiceVisit (only allowed when NO matching existing log exists!)
  const handleSaveSingleVisit = async (
    visit: DraftServiceVisit,
    advanceNext = false,
    mode: BulkAuditSessionEntry['mode'] = 'single_visit'
  ) => {
    if (isReadOnly) return;

    // Strict conflict rule: if matching existing service log exists, NEVER save Photo Audit log
    if (visit.existingConflictLog) {
      setComparingVisitId(visit.id);
      showAppToast(
        isAr
          ? 'يوجد سجل خدمة محفوظ مسبقاً — لا يمكن حفظ سجل تدقيق الصور الجديد. يمكنك مقارنة وتعديل السجل القديم فقط أو تخطي الزيارة.'
          : 'Matching existing service log found — new Photo Audit log cannot be saved. Compare & edit the existing log only or Skip.',
        'warning'
      );
      return;
    }

    if (visit.status === 'done' && visit.isSigned && !visit.clientSigneeName.trim()) {
      showAppToast(
        isAr
          ? 'يرجى إدخال اسم ممثل العميل أو تحويل التوقيع إلى "بدون توقيع".'
          : 'Please enter Client Signee Name or switch Sign-Off to Unsigned.',
        'warning'
      );
      return;
    }

    handleChangeVisit(visit.id, { saveState: 'saving', saveError: undefined });

    try {
      const res = await saveDraftVisitToFirestore(visit, photoMap, clients, actor, serviceLogs);
      const loggedCount = res.loggedImageCount ?? visit.photoIds.length;
      const wasOverwritten = res.action === 'overwritten';

      setImagesLoggedToHistoryCount((c) => c + loggedCount);
      setVisitsLoggedToHistoryCount((c) => c + 1);

      recordBulkSessionEntry({
        mode,
        clientId: visit.clientId,
        clientName: visit.clientName,
        serviceDate: visit.serviceDate,
        totalProcessed: 1,
        savedCount: wasOverwritten ? 0 : 1,
        updatedCount: wasOverwritten ? 1 : 0,
        skippedCount: 0,
        failedCount: 0,
        summary: wasOverwritten
          ? `Overwrote empty scheduled slot -> ${visit.status.toUpperCase()} for ${visit.clientName} (${visit.serviceDate}) with ${loggedCount} photos & removed from Photo Audit`
          : `Saved ${visit.clientName} (${visit.serviceDate}) with ${loggedCount} photos & removed from Photo Audit`,
        errors: [],
      });

      void recordStaffAction(
        actor,
        wasOverwritten ? 'Photo Audit Overwrote Scheduled Slot' : 'Photo Audit Visit Saved',
        wasOverwritten
          ? `Overwrote scheduled slot -> ${visit.status} for ${visit.clientName} (${visit.serviceDate}, ${loggedCount} photos)`
          : `Saved ${visit.clientName} (${visit.serviceDate}, ${loggedCount} photos)`
      );

      // Immediately remove saved visit & its photos from Photo Audit
      removeVisitFromQueue(visit, photos, draftVisits);

      showAppToast(
        wasOverwritten
          ? isAr
            ? `تم استبدال السجل المجدول الفارغ وتحويله إلى منجز للعميل ${visit.clientName} (${visit.serviceDate})!`
            : `Overwrote scheduled slot -> ${visit.status.toUpperCase()} for ${visit.clientName} (${visit.serviceDate}) & removed from Photo Audit!`
          : isAr
            ? `تم حفظ سجل ${visit.clientName} (${visit.serviceDate}) وإزالته من قائمة تدقيق الصور!`
            : `Saved Service Log for ${visit.clientName} (${visit.serviceDate}) & removed from Photo Audit!`,
        'success'
      );

      if (advanceNext && way2VisitIndex >= Math.max(0, draftVisits.length - 1)) {
        setWay2VisitIndex((idx) => Math.max(0, idx - 1));
      }
    } catch (err: any) {
      const msg = err?.message || 'Failed to save service log';
      handleChangeVisit(visit.id, { saveState: 'error', saveError: msg });
      recordBulkSessionEntry({
        mode,
        clientId: visit.clientId,
        clientName: visit.clientName,
        serviceDate: visit.serviceDate,
        totalProcessed: 1,
        savedCount: 0,
        updatedCount: 0,
        skippedCount: 0,
        failedCount: 1,
        summary: `Failed saving ${visit.clientName} (${visit.serviceDate})`,
        errors: [msg],
      });
      showAppToast(msg, 'error');
    }
  };

  // Batch save multiple visits (Way 1 All OR Way 3 Per Client) — NEVER saves visits that match an existing log
  const runBatchSave = async (
    targets: DraftServiceVisit[],
    mode: 'all_at_once' | 'per_client',
    clientLabel?: string
  ) => {
    if (isReadOnly || targets.length === 0) return;

    const safeTargets = targets.filter((v) => !v.existingConflictLog);
    const conflictSkipped = targets.length - safeTargets.length;

    if (safeTargets.length === 0) {
      showAppToast(
        isAr
          ? 'جميع الزيارات المحددة تتعارض مع سجلات موجودة ولا يمكن حفظها تلقائياً — استخدم المقارنة والتعديل أو التخطي.'
          : 'All selected visits match existing service logs and cannot be saved directly — use Compare & Edit Existing or Skip.',
        'warning'
      );
      return;
    }

    // Validate before batch run
    const invalidTargets = safeTargets.filter(
      (v) =>
        !v.clientId ||
        !/^\d{4}-\d{2}-\d{2}$/.test(v.serviceDate) ||
        (v.status === 'done' && v.isSigned && !v.clientSigneeName.trim())
    );
    if (invalidTargets.length > 0) {
      showAppToast(
        isAr
          ? `توجد ${invalidTargets.length} زيارات تحتاج لمراجعة البيانات (اسم الموقّع أو التاريخ). راجع محلل الأخطاء.`
          : `${invalidTargets.length} visit(s) have blocking errors (missing signee name or date). Fix in Error Analyzer first.`,
        'warning'
      );
      setActiveMode('error_analyzer');
      return;
    }

    const totalImagesInBatch = safeTargets.reduce((sum, v) => sum + v.photoIds.length, 0);
    setBulkSaveProgress({
      running: true,
      doneVisits: 0,
      totalVisits: safeTargets.length,
      doneImages: 0,
      totalImages: totalImagesInBatch,
      loggedImages: 0,
      label: clientLabel || (isAr ? 'الدفعة الكاملة' : 'All Selected Visits'),
    });

    let savedCount = 0;
    let overwrittenCount = 0;
    let failedCount = 0;
    let processedImages = 0;
    let loggedImagesInBatch = 0;
    const errorMessages: string[] = [];

    let workingPhotos = [...photos];
    let workingDrafts = [...draftVisits];

    for (let i = 0; i < safeTargets.length; i++) {
      const visit = safeTargets[i];
      handleChangeVisit(visit.id, { saveState: 'saving', saveError: undefined });
      processedImages += visit.photoIds.length;
      try {
        const res = await saveDraftVisitToFirestore(visit, photoMap, clients, actor, serviceLogs);
        const loggedCount = res.loggedImageCount ?? visit.photoIds.length;
        if (res.action === 'overwritten') {
          overwrittenCount += 1;
        } else {
          savedCount += 1;
        }
        loggedImagesInBatch += loggedCount;

        setImagesLoggedToHistoryCount((c) => c + loggedCount);
        setVisitsLoggedToHistoryCount((c) => c + 1);

        const nextState = removeVisitFromQueue(visit, workingPhotos, workingDrafts);
        workingPhotos = nextState.photosWithRoles;
        workingDrafts = nextState.nextDrafts;
      } catch (err: any) {
        failedCount += 1;
        const msg = `${visit.clientName} (${visit.serviceDate}): ${err?.message || 'Save failed'}`;
        errorMessages.push(msg);
        handleChangeVisit(visit.id, { saveState: 'error', saveError: err?.message || 'Save failed' });
      }
      setBulkSaveProgress({
        running: true,
        doneVisits: i + 1,
        totalVisits: safeTargets.length,
        doneImages: processedImages,
        totalImages: totalImagesInBatch,
        loggedImages: loggedImagesInBatch,
        label: visit.clientName,
      });
    }

    const totalLoggedVisits = savedCount + overwrittenCount;

    recordBulkSessionEntry({
      mode,
      clientName: clientLabel,
      totalProcessed: safeTargets.length,
      savedCount,
      updatedCount: overwrittenCount,
      skippedCount: conflictSkipped,
      failedCount,
      summary: `${clientLabel || 'Bulk Batch'}: ${savedCount} new + ${overwrittenCount} overwritten scheduled -> done (${loggedImagesInBatch} images logged & removed), ${conflictSkipped} held due to marked-done log conflicts, ${failedCount} failed`,
      errors: errorMessages,
    });

    void recordStaffAction(
      actor,
      'Photo Audit Batch Upload',
      `Logged ${totalLoggedVisits} visits (${savedCount} new, ${overwrittenCount} overwritten scheduled, ${loggedImagesInBatch} images) in ${mode}`
    );

    setBulkSaveProgress(null);

    showAppToast(
      isAr
        ? `اكتمل الحفظ: ${totalLoggedVisits} زيارة (${overwrittenCount} استبدال لموعد مجدول · ${loggedImagesInBatch} صورة) مسجلة ومزالة من التدقيق${conflictSkipped > 0 ? ` · ${conflictSkipped} سجل منجز لا يمكن استبداله` : ''}${failedCount > 0 ? ` · ${failedCount} فشل` : ''}`
        : `Batch complete: ${totalLoggedVisits} visit(s) (${overwrittenCount} scheduled overwritten -> done, ${loggedImagesInBatch} images logged)${conflictSkipped > 0 ? ` · ${conflictSkipped} done conflict(s) blocked` : ''}${failedCount > 0 ? ` · ${failedCount} failed` : ''}`,
      failedCount > 0 || conflictSkipped > 0 ? 'warning' : 'success'
    );
  };

  // Auto-fix utilities inside Error Analyzer
  const handleAutoPropagateSession = () => {
    const { updated, propagatedCount } = propagateSessionClients(photos, 90);
    if (propagatedCount === 0) {
      showAppToast(
        isAr ? 'لم يتم العثور على صور قريبة زمنياً لمطابقتها.' : 'No additional nearby-time photos could be auto-matched.',
        'info'
      );
      return;
    }
    recomputeClusters(updated, draftVisits);
    showAppToast(
      isAr ? `تمت مطابقة ${propagatedCount} صورة تلقائياً حسب وقت الزيارة.` : `Matched ${propagatedCount} photo(s) from nearby-time session.`,
      'success'
    );
  };

  const handleAutoSwapReversedTimes = () => {
    let fixed = 0;
    setDraftVisits((prev) =>
      prev.map((v) => {
        if (v.timeIn && v.timeOut && v.timeOut < v.timeIn) {
          fixed += 1;
          return { ...v, timeIn: v.timeOut, timeOut: v.timeIn };
        }
        return v;
      })
    );
    showAppToast(
      fixed > 0
        ? isAr ? `تم تصحيح الوقت في ${fixed} زيارة.` : `Fixed reversed Time In/Out on ${fixed} visit(s).`
        : isAr ? 'لا توجد أوقات معكوسة.' : 'No reversed timestamps found.',
      fixed > 0 ? 'success' : 'info'
    );
  };

  const handleSkipAllConflicts = () => {
    if (isReadOnly) return;
    const conflicting = draftVisits.filter((v) => !!v.existingConflictLog);
    if (conflicting.length === 0) return;

    const toRemovePhotos = new Set<string>();
    const toRemoveVisits = new Set<string>();
    conflicting.forEach((v) => {
      toRemoveVisits.add(v.id);
      v.photoIds.forEach((pid) => toRemovePhotos.add(pid));
    });

    photos.forEach((p) => {
      if (toRemovePhotos.has(p.id)) URL.revokeObjectURL(p.previewUrl);
    });
    const remainingPhotos = photos.filter((p) => !toRemovePhotos.has(p.id));
    const remainingDrafts = draftVisits.filter((d) => !toRemoveVisits.has(d.id));
    recomputeClusters(remainingPhotos, remainingDrafts);
    setVisitsSkippedCount((c) => c + conflicting.length);

    recordBulkSessionEntry({
      mode: 'all_at_once',
      totalProcessed: conflicting.length,
      savedCount: 0,
      updatedCount: 0,
      skippedCount: conflicting.length,
      failedCount: 0,
      summary: `Skipped all ${conflicting.length} conflicting visit(s) & removed ${toRemovePhotos.size} staged photos`,
      errors: [],
    });

    void recordStaffAction(
      actor,
      'Skipped Photo Audit Conflicts',
      `Skipped ${conflicting.length} conflicting visits & removed ${toRemovePhotos.size} photos`
    );

    showAppToast(
      isAr
        ? `تم تخطي ${conflicting.length} زيارة متعارضة وإزالة ${toRemovePhotos.size} صورة (مع الإبقاء على السجلات القديمة).`
        : `Skipped ${conflicting.length} conflicting visit(s) & removed ${toRemovePhotos.size} photo(s) from Photo Audit.`,
      'info'
    );
  };

  // Watermark Download (Preserved existing capability)
  const downloadWatermarkedImage = (photo: AuditedPhoto) => {
    const img = document.createElement('img');
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0);

      const padding = Math.max(20, canvas.width * 0.02);
      const fontSizeTitle = Math.max(14, canvas.width * 0.015);
      const fontSizeBody = Math.max(11, canvas.width * 0.011);
      const boxWidth = Math.max(280, canvas.width * 0.32);
      const boxHeight = Math.max(125, canvas.height * 0.16);
      const x = padding;
      const y = canvas.height - boxHeight - padding;

      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, boxWidth, boxHeight, 12);
      else ctx.rect(x, y, boxWidth, boxHeight);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${fontSizeTitle}px sans-serif`;
      ctx.fillText('WINGI SOLUTIONS · AUDIT VERIFIED', x + 16, y + fontSizeTitle + 16);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = `${fontSizeBody}px monospace`;
      ctx.fillText(`Date: ${photo.captureDate}`, x + 16, y + fontSizeTitle + 16 + fontSizeBody + 10);
      ctx.fillText(`Time: ${photo.captureTime} (${photo.serviceRole.toUpperCase()})`, x + 16, y + fontSizeTitle + 16 + (fontSizeBody + 10) * 2);
      ctx.fillText(
        photo.latitude && photo.longitude
          ? `GPS: ${photo.latitude.toFixed(6)}, ${photo.longitude.toFixed(6)}`
          : 'GPS: NO EXIF TAG',
        x + 16,
        y + fontSizeTitle + 16 + (fontSizeBody + 10) * 3
      );
      if (photo.matchedClient) {
        ctx.fillStyle = '#67e8f9';
        ctx.font = `bold ${fontSizeBody}px sans-serif`;
        ctx.fillText(`Client: ${photo.matchedClient.name}`, x + 16, y + fontSizeTitle + 16 + (fontSizeBody + 10) * 4);
      }

      const link = document.createElement('a');
      link.download = `WINGI_AUDIT_${photo.fileName}`;
      link.href = canvas.toDataURL('image/jpeg', 0.9);
      link.click();
    };
    img.src = photo.previewUrl;
  };

  // Way 1 Filtered list
  const filteredWay1Visits = useMemo(() => {
    return draftVisits.filter((v) => {
      if (way1Filter === 'conflicts') return !!v.existingConflictLog;
      if (way1Filter === 'issues') {
        return auditIssues.some((iss) => iss.visitId === v.id);
      }
      if (way1Filter === 'ready') {
        return !v.existingConflictLog && !blockingErrorVisitIds.has(v.id);
      }
      return true;
    });
  }, [draftVisits, way1Filter, auditIssues, blockingErrorVisitIds]);

  const selectedReadyVisits = useMemo(
    () =>
      draftVisits.filter(
        (v) => v.selectedForBulk && !v.existingConflictLog && !blockingErrorVisitIds.has(v.id)
      ),
    [draftVisits, blockingErrorVisitIds]
  );

  // Way 3 Per-Client Grouping (strictly sorted Newest First per client!)
  const clientGroups = useMemo(() => {
    const groupsMap = new Map<
      string,
      {
        clientId: string;
        clientName: string;
        branchName?: string;
        clientCode?: string;
        visits: DraftServiceVisit[];
        photos: AuditedPhoto[];
      }
    >();

    draftVisits.forEach((v) => {
      const existing = groupsMap.get(v.clientId) || {
        clientId: v.clientId,
        clientName: v.clientName,
        branchName: v.branchName,
        clientCode: v.clientCode,
        visits: [],
        photos: [],
      };
      existing.visits.push(v);
      v.photoIds.forEach((pid) => {
        const p = photoMap.get(pid);
        if (p) existing.photos.push(p);
      });
      groupsMap.set(v.clientId, existing);
    });

    const result = Array.from(groupsMap.values());
    result.forEach((g) => {
      g.visits.sort((a, b) => compareDateTimeDesc(a.serviceDate, a.timeIn, b.serviceDate, b.timeIn));
      g.photos.sort((a, b) => compareDateTimeDesc(a.captureDate, a.captureTime, b.captureDate, b.captureTime));
    });

    // Sort client groups by their newest photo/visit first
    result.sort((a, b) => {
      const aTop = a.visits[0];
      const bTop = b.visits[0];
      if (!aTop || !bTop) return 0;
      return compareDateTimeDesc(aTop.serviceDate, aTop.timeIn, bTop.serviceDate, bTop.timeIn);
    });

    if (clientSearchTerm.trim()) {
      const q = clientSearchTerm.toLowerCase().trim();
      return result.filter(
        (g) =>
          g.clientName.toLowerCase().includes(q) ||
          (g.branchName || '').toLowerCase().includes(q) ||
          (g.clientCode || '').toLowerCase().includes(q)
      );
    }

    return result;
  }, [draftVisits, photoMap, clientSearchTerm]);

  const unassignedPhotos = useMemo(
    () =>
      photos
        .filter((p) => !p.matchedClientId)
        .sort((a, b) => compareDateTimeDesc(a.captureDate, a.captureTime, b.captureDate, b.captureTime)),
    [photos]
  );

  // Saved logs filtered & sorted newest first for Log History Audit
  const savedAuditLogs = useMemo(() => {
    const q = savedLogSearch.toLowerCase().trim();
    return serviceLogs
      .filter((log) => isSavedAndLoggedVisit(log))
      .filter((log) => {
        if (!q) return true;
        return (
          (log.clientName || '').toLowerCase().includes(q) ||
          getEffectiveServiceLogDate(log).toLowerCase().includes(q) ||
          (log.comments || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) =>
        compareDateTimeDesc(
          getEffectiveServiceLogDate(a),
          a.timeIn || '00:00',
          getEffectiveServiceLogDate(b),
          b.timeIn || '00:00'
        )
      );
  }, [serviceLogs, savedLogSearch]);

  const serviceLogPasscodeAudits = useMemo(
    () =>
      passcodeHistory.filter(
        (rec) =>
          rec.entityType === 'service_log' ||
          rec.actionType.includes('SERVICE_LOG') ||
          rec.actionType.includes('PHOTO_AUDIT')
      ),
    [passcodeHistory]
  );

  // Edit / Delete Saved Firestore Service Log handlers
  const openSavedLogEditor = (log: ServiceLog) => {
    setEditingSavedLog(log);
    setSavedLogForm({
      originalDate: getEffectiveServiceLogDate(log) || log.originalDate,
      timeIn: log.timeIn || '09:00',
      timeOut: log.timeOut || '09:30',
      status: log.status === 'cancelled' ? 'cancelled' : 'done',
      comments: log.comments || '',
      isSigned: log.isSigned !== false,
      clientSigneeName: log.clientSigneeName || '',
      unsignedReasonCategory:
        log.unsignedReasonCategory || 'Historical Visit — Bulk Photo Audit Upload',
    });
  };

  const handleSaveEditedExistingLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSavedLog?.id || !savedLogForm || isReadOnly) return;

    try {
      await updateExistingServiceLogInFirestore(
        editingSavedLog.id,
        {
          originalDate: savedLogForm.originalDate,
          rescheduledDate: '',
          timeIn: savedLogForm.timeIn,
          timeOut: savedLogForm.timeOut,
          status: savedLogForm.status,
          comments: savedLogForm.comments.trim(),
          isSigned: savedLogForm.isSigned,
          clientSigneeName: savedLogForm.isSigned ? savedLogForm.clientSigneeName.trim() : '',
          unsignedReasonCategory: savedLogForm.isSigned ? '' : savedLogForm.unsignedReasonCategory,
        },
        editingSavedLog,
        actor
      );
      showAppToast(isAr ? 'تم تحديث السجل المحفوظ وتسجيل المراجعة.' : 'Saved service log updated & audited.', 'success');
      setEditingSavedLog(null);
      setSavedLogForm(null);
    } catch (err: any) {
      showAppToast(err?.message || 'Failed to update service log', 'error');
    }
  };

  const handleDeleteSavedLogWithPasscode = async (log: ServiceLog) => {
    if (!log.id || isReadOnly) return;
    const effDate = getEffectiveServiceLogDate(log);
    const confirmed = await requestPasswordDeletion({
      currentUser: actor,
      actionType: 'SERVICE_LOG_DELETE',
      actionTitleEn: 'Delete Saved Service Log (Photo Audit History)',
      actionTitleAr: 'حذف سجل خدمة محفوظ (سجل تدقيق الصور)',
      targetDetailsEn: `${log.clientName} · ${effDate} (${log.timeIn || '—'}–${log.timeOut || '—'})`,
      targetDetailsAr: `${log.clientName} · ${effDate}`,
      entityType: 'service_log',
      entityId: log.id,
      entityLabel: `${log.clientName} (${effDate})`,
      changeSummary: `Permanently deleted saved service log for ${log.clientName} on ${effDate} from Photo Audit History`,
      beforeSnapshot: log,
    });
    if (!confirmed) return;

    try {
      await deleteSavedServiceLogDoc(log.id);
      recordBulkSessionEntry({
        mode: 'log_delete',
        clientId: log.clientId,
        clientName: log.clientName,
        serviceDate: effDate,
        totalProcessed: 1,
        savedCount: 0,
        updatedCount: 0,
        skippedCount: 0,
        failedCount: 0,
        summary: `Passcode-verified deletion of ${log.clientName} (${effDate})`,
        errors: [],
      });
      showAppToast(isAr ? 'تم حذف سجل الخدمة نهائياً وتسجيله في التدقيق.' : 'Service log deleted & audited.', 'success');
    } catch (err: any) {
      showAppToast(err?.message || 'Failed to delete service log', 'error');
    }
  };

  // Summary metrics
  const totalPhotos = photos.length;
  const totalVisits = draftVisits.length;
  const errorCount = auditIssues.filter((i) => i.severity === 'error').length;
  const warningCount = auditIssues.filter((i) => i.severity === 'warning').length;
  const conflictCount = draftVisits.filter((v) => !!v.existingConflictLog).length;

  const editingVisitObj = editingVisitId ? draftVisits.find((v) => v.id === editingVisitId) || null : null;
  const comparingVisitObj = comparingVisitId ? draftVisits.find((v) => v.id === comparingVisitId) || null : null;
  const way2CurrentVisit = draftVisits[way2VisitIndex] || null;
  const way2CurrentPhoto = photos[way2PhotoIndex] || null;

  return (
    <div className="space-y-5 max-w-7xl mx-auto pb-16 px-1 animate-fade-in text-slate-800 dark:text-slate-200">
      {/* Header Zone */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-xl md:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
              {isAr ? 'تدقيق الصور والتوثيق الجماعي للزيارات السابقة' : 'Bulk Photo Audit & Historical Service Logging'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isAr
                ? 'استيراد عشرات الصور دفعة واحدة، تحديد العميل والتاريخ والوقت تلقائياً عبر GPS وبيانات EXIF، تصنيف قبل/بعد الخدمة، ثم الحفظ جماعياً أو لكل زيارة أو حسب العميل.'
                : 'Import bulk historical service photos, auto-match clients via GPS/EXIF/timestamps, classify Before & After photos, and save logs in bulk, visit-by-visit, or grouped per client.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Geofence tolerance control */}
            <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5">
              <MapPin className="w-3.5 h-3.5 text-slate-400" />
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">
                {isAr ? 'نطاق GPS:' : 'GPS Radius:'}
              </span>
              <select
                value={gpsRadiusMeters}
                onChange={(e) => handleRadiusChange(Number(e.target.value))}
                className="text-xs font-mono font-semibold bg-transparent text-slate-800 dark:text-slate-200 focus:outline-none cursor-pointer"
              >
                <option value={20}>20m</option>
                <option value={250}>250m</option>
                <option value={500}>500m</option>
                <option value={1000}>1,000m</option>
                <option value={2000}>2,000m</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => setShowHelp(!showHelp)}
              className="px-3 py-2 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
            >
              <HelpCircle className="w-3.5 h-3.5 text-slate-400" />
              <span>{showHelp ? (isAr ? 'إخفاء الدليل' : 'Hide Guide') : (isAr ? 'كيف يعمل' : 'How it works')}</span>
            </button>

            {totalPhotos > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 py-2 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{isAr ? 'طباعة التقرير' : 'Print Audit'}</span>
                </button>
                {!isReadOnly && (
                  <button
                    type="button"
                    onClick={handleClearAllWithPasscode}
                    className="px-3 py-2 bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-900/40 border border-rose-200 dark:border-rose-900/40 text-rose-700 dark:text-rose-400 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{isAr ? 'مسح الكل' : 'Clear All'}</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Clean Unboxed Tabular Summary Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">{isAr ? 'صور تمت معالجتها' : 'Images Processed'}</span>
            <span className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">{totalImagesProcessedCount}</span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">{isAr ? 'قيد التدقيق حالياً' : 'Staged in Queue'}</span>
            <span className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {totalPhotos} img · {totalVisits} vis
            </span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">{isAr ? 'مسجلة في السجلات' : 'Logged to History'}</span>
            <span className="text-lg font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
              {imagesLoggedToHistoryCount} img ({visitsLoggedToHistoryCount} vis)
            </span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">{isAr ? 'تعارضات وأخطاء' : 'Conflicts & Errors'}</span>
            <span className={`text-lg font-bold font-mono tabular-nums ${conflictCount + errorCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-900 dark:text-white'}`}>
              {conflictCount} conf · {errorCount} err
            </span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">{isAr ? 'تم تخطيها وإزالتها' : 'Skipped & Removed'}</span>
            <span className="text-lg font-bold font-mono tabular-nums text-indigo-600 dark:text-indigo-400">
              {visitsSkippedCount} vis
            </span>
          </div>
        </div>
      </div>

      {/* Help Guide */}
      {showHelp && (
        <div className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 text-xs space-y-3 no-print">
          <h4 className="font-bold text-sm text-slate-900 dark:text-white">
            {isAr ? 'آلية عمل توثيق الزيارات السابقة بالجملة' : 'Bulk Historical Photo Audit Workflow'}
          </h4>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1">
              <span className="font-semibold text-slate-900 dark:text-white block">
                {isAr ? '1. استخراج الموقع والوقت والتصنيف' : '1. Smart EXIF, GPS & Role Matching'}
              </span>
              <p className="text-slate-600 dark:text-slate-400">
                {isAr
                  ? 'يقرأ النظام إحداثيات GPS وتاريخ الالتقاط الأصلي (أو من اسم الملف) ثم يربط الصور بالعميل الأقرب ويصنفها تلقائياً إلى قبل الخدمة وبعدها.'
                  : 'Extracts GPS coordinates, original camera timestamps, and filename hints, matches each photo to the closest client branch, propagates client matches to nearby-time photos, and classifies Before vs After chronologically.'}
              </p>
            </div>
            <div className="space-y-1">
              <span className="font-semibold text-slate-900 dark:text-white block">
                {isAr ? '2. ثلاث طرق مرنة للرفع' : '2. Three Flexible Upload Modes'}
              </span>
              <p className="text-slate-600 dark:text-slate-400">
                {isAr
                  ? 'اختر رفع الكل دفعة واحدة، أو مراجعة زيارة تلو الأخرى / صورة بصورة، أو التجميع حسب اسم العميل مرتباً من الأحدث للأقدم.'
                  : 'Save all visits at once (Way 1), step visit-by-visit or image-by-image (Way 2), or upload grouped per client sorted newest first (Way 3).'}
              </p>
            </div>
            <div className="space-y-1">
              <span className="font-semibold text-slate-900 dark:text-white block">
                {isAr ? '3. محلل الأخطاء والحماية برمز المرور' : '3. Error Analyzer & Passcode Security'}
              </span>
              <p className="text-slate-600 dark:text-slate-400">
                {isAr
                  ? 'يكشف السجلات المكررة والصور المفقودة ومشاكل الموقع قبل الحفظ، ويتطلب أي إجراء حذف إدخال كلمة المرور مع تسجيل دائم في سجل التدقيق.'
                  : 'Detects duplicate existing logs, missing photos, and timestamp issues before saving. Every delete operation requires account password verification and records an audit entry.'}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Dropzone */}
      <div
        onDragEnter={onDrag}
        onDragLeave={onDrag}
        onDragOver={onDrag}
        onDrop={onDrop}
        className={`relative border-2 border-dashed rounded-2xl p-6 text-center transition-all no-print ${
          dragActive
            ? 'border-indigo-600 bg-indigo-50/70 dark:bg-indigo-950/30'
            : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-slate-400 dark:hover:border-slate-600'
        }`}
      >
        <input
          type="file"
          multiple
          accept="image/*"
          onChange={(e) => {
            if (e.target.files?.length) handleFiles(e.target.files);
            e.target.value = '';
          }}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
        />
        <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pointer-events-none">
          <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0">
            <Upload className="w-5 h-5" />
          </div>
          <div className="text-center sm:text-left">
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              {isProcessing && importProgress
                ? isAr
                  ? `جاري فحص الصور: ${importProgress.done} / ${importProgress.total}...`
                  : `Scanning EXIF & GPS: ${importProgress.done} / ${importProgress.total} images...`
                : isAr
                  ? 'اسحب وأفلت عشرات أو مئات صور الزيارات السابقة هنا (أو اضغط للاختيار)'
                  : 'Drag & drop bulk historical service photos here (100+ supported) or click to browse'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isAr
                ? 'يدعم JPEG / PNG / WEBP — يستخرج GPS والتاريخ والوقت ويضغط الصور تلقائياً قبل الحفظ'
                : 'Supports JPEG / PNG / WEBP — extracts GPS coordinates, capture date/time, and compresses images cleanly for storage'}
            </p>
          </div>
        </div>
      </div>

      {/* Real-Time Bulk Upload Progress Bar & Live Status Indicator */}
      {(isProcessing || bulkSaveProgress?.running || totalImagesProcessedCount > 0) && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2.5 no-print">
          {isProcessing && importProgress ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
                <span className="flex items-center gap-2 text-indigo-700 dark:text-indigo-300">
                  <WingiInlineLoader className="w-5 h-5" />
                  <span>
                    {isAr
                      ? `جاري فحص واستخراج بيانات الصور (${importProgress.done} / ${importProgress.total})...`
                      : `Scanning EXIF, GPS & Matching Owners (${importProgress.done} / ${importProgress.total} images)...`}
                  </span>
                </span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-white font-bold">
                  {Math.round((importProgress.done / Math.max(1, importProgress.total)) * 100)}%
                </span>
              </div>
              <div className="h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-indigo-600 transition-all duration-150"
                  style={{ width: `${Math.round((importProgress.done / Math.max(1, importProgress.total)) * 100)}%` }}
                />
              </div>
            </>
          ) : bulkSaveProgress && bulkSaveProgress.running ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
                <span className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300">
                  <WingiInlineLoader className="w-5 h-5" />
                  <span>
                    {isAr
                      ? `جاري رفع وحفظ السجلات: ${bulkSaveProgress.label}`
                      : `Logging Service Visits & Photos: ${bulkSaveProgress.label}`}
                  </span>
                </span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-white font-bold">
                  {bulkSaveProgress.doneVisits} / {bulkSaveProgress.totalVisits} {isAr ? 'زيارة' : 'visits'} ·{' '}
                  {bulkSaveProgress.loggedImages} / {bulkSaveProgress.totalImages} {isAr ? 'صورة' : 'images'} (
                  {Math.round((bulkSaveProgress.doneVisits / Math.max(1, bulkSaveProgress.totalVisits)) * 100)}%)
                </span>
              </div>
              <div className="h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-600 transition-all duration-200"
                  style={{ width: `${Math.round((bulkSaveProgress.doneVisits / Math.max(1, bulkSaveProgress.totalVisits)) * 100)}%` }}
                />
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>
                    {isAr
                      ? `حالة الرفع الجماعي: تمت معالجة ${totalImagesProcessedCount} صورة · تم تسجيل ${imagesLoggedToHistoryCount} صورة (${visitsLoggedToHistoryCount} زيارة) في سجل الخدمات`
                      : `Bulk Upload Status: ${totalImagesProcessedCount} image(s) processed · ${imagesLoggedToHistoryCount} image(s) (${visitsLoggedToHistoryCount} visit(s)) logged to Service History`}
                  </span>
                </div>
                <span className="font-mono tabular-nums font-bold text-slate-700 dark:text-slate-300">
                  {totalImagesProcessedCount > 0
                    ? `${Math.round(((imagesLoggedToHistoryCount) / Math.max(1, totalImagesProcessedCount)) * 100)}% ${isAr ? 'مسجّل' : 'logged'}`
                    : '0%'}
                </span>
              </div>
              <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-600 transition-all duration-300"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round((imagesLoggedToHistoryCount / Math.max(1, totalImagesProcessedCount)) * 100)
                    )}%`,
                  }}
                />
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                <span>Processed: {totalImagesProcessedCount} images</span>
                <span>Logged: {imagesLoggedToHistoryCount} images / {visitsLoggedToHistoryCount} visits</span>
                <span>Remaining in Queue: {totalPhotos} images / {totalVisits} visits</span>
                {visitsSkippedCount > 0 && <span>Skipped & Removed: {visitsSkippedCount} visits</span>}
              </div>
            </>
          )}
        </div>
      )}

      {/* Grouped Origin-Aware Mode Switcher */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2 no-print">
        <OriginAwareMenu
          items={[
            {
              id: 'way1_all',
              label: isAr ? 'كل الزيارات (دفعة واحدة)' : 'All Visits (Bulk)',
              description: isAr ? 'فرز ورفع جميع الصور معاً' : 'Import & match all at once',
              icon: ListChecks,
              iconColorClass: 'text-[#0d949b] dark:text-[#4ad6dc]',
              badge: totalVisits,
              badgeTone: 'cyan',
              group: isAr ? 'الرفع والمطابقة' : 'Upload & Match',
            },
            {
              id: 'way3_client',
              label: isAr ? 'حسب العميل' : 'By Client',
              description: isAr ? 'تجميع الصور لكل موقع' : 'Grouped per client site',
              icon: Users,
              iconColorClass: 'text-emerald-600 dark:text-emerald-400',
              badge: clientGroups.length,
              badgeTone: 'emerald',
              group: isAr ? 'الرفع والمطابقة' : 'Upload & Match',
            },
            {
              id: 'way2_single',
              label: isAr ? 'صورة بصورة' : 'One by One',
              description: isAr ? 'مراجعة وتعيين فردي' : 'Single visit or image check',
              icon: Camera,
              iconColorClass: 'text-indigo-600 dark:text-indigo-400',
              group: isAr ? 'الرفع والمطابقة' : 'Upload & Match',
            },
            {
              id: 'error_analyzer',
              label: isAr ? 'إصلاح الأخطاء' : 'Fix Errors',
              description: isAr ? 'الصور غير المطابقة أو الناقصة' : 'Unmatched or flagged photos',
              icon: ShieldAlert,
              iconColorClass: 'text-amber-600 dark:text-amber-400',
              badge: errorCount + warningCount > 0 ? errorCount + warningCount : undefined,
              badgeTone: errorCount > 0 ? 'rose' : 'amber',
              group: isAr ? 'المراجعة' : 'Review',
            },
            {
              id: 'audit_history',
              label: isAr ? 'السجل المحفوظ' : 'Saved History',
              description: isAr ? 'مراجعة وتعديل السجلات' : 'Inspect logged visits',
              icon: History,
              iconColorClass: 'text-slate-600 dark:text-slate-300',
              group: isAr ? 'المراجعة' : 'Review',
            },
          ] as OriginAwareMenuItem[]}
          activeId={activeMode}
          onSelect={(id) => setActiveMode(id as AuditWorkspaceMode)}
          language={isAr ? 'ar' : 'en'}
          menuTitle={isAr ? 'طريقة التدقيق' : 'Audit Mode'}
          menuWidth={295}
          ariaLabel={isAr ? 'قائمة أوضاع تدقيق الصور' : 'Photo Audit Mode Menu'}
        />
      </div>

      {/* ===================================================================== */}
      {/* WAY 1: ALL VISITS AT ONCE (BULK QUEUE)                                */}
      {/* ===================================================================== */}
      {activeMode === 'way1_all' && (
        <div className="space-y-4 no-print">
          {totalVisits === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-2">
              <Camera className="w-9 h-9 text-slate-300 dark:text-slate-700 mx-auto" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                {unassignedPhotos.length > 0
                  ? isAr
                    ? `تم استيراد ${unassignedPhotos.length} صورة ولكنها غير مربوطة بعميل بعد. انتقل لطريقة 2 أو محلل الأخطاء لتعيين العملاء.`
                    : `${unassignedPhotos.length} imported image(s) still need a client match. Assign them in Way 2 (Image-by-Image) or Error Analyzer.`
                  : isAr
                    ? 'قم باستيراد صور الزيارات لبدء التجميع والتوثيق الجماعي.'
                    : 'Import historical service photos above to group visits and review them here.'}
              </p>
            </div>
          ) : (
            <>
              {/* Bulk Action Toolbar */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'all', en: `All (${totalVisits})`, ar: `الكل (${totalVisits})` },
                      { id: 'ready', en: 'Ready to Save', ar: 'جاهز للحفظ' },
                      { id: 'issues', en: `Issues (${auditIssues.length})`, ar: `تنبيهات` },
                      { id: 'conflicts', en: `Existing Log Match (${conflictCount})`, ar: `مطابق لسجل قديم (${conflictCount})` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setWay1Filter(f.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                        way1Filter === f.id
                          ? 'bg-slate-900 dark:bg-indigo-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {isAr ? f.ar : f.en}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const nonConflicting = draftVisits.filter((v) => !v.existingConflictLog);
                      const allSelected = nonConflicting.length > 0 && nonConflicting.every((v) => v.selectedForBulk);
                      setDraftVisits((prev) =>
                        prev.map((v) => ({
                          ...v,
                          selectedForBulk: v.existingConflictLog ? false : !allSelected,
                        }))
                      );
                    }}
                    className="px-3 py-1.5 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    {draftVisits.some((v) => !v.existingConflictLog && !v.selectedForBulk)
                      ? isAr ? 'تحديد كل الزيارات الجاهزة' : 'Select Ready Visits'
                      : isAr ? 'إلغاء تحديد الكل' : 'Deselect All'}
                  </button>

                  {!isReadOnly && (
                    <SaveActionButton
                      type="button"
                      isLoading={Boolean(bulkSaveProgress?.running)}
                      progress={
                        bulkSaveProgress?.running && bulkSaveProgress.totalVisits > 0
                          ? Math.round((bulkSaveProgress.doneVisits / bulkSaveProgress.totalVisits) * 100)
                          : undefined
                      }
                      isAr={isAr}
                      savingText={isAr ? 'جاري الحفظ...' : 'Saving Batch...'}
                      savedText={isAr ? 'تم الحفظ' : 'Saved'}
                      disabled={selectedReadyVisits.length === 0 || !!bulkSaveProgress?.running}
                      onClick={() => runBatchSave(selectedReadyVisits, 'all_at_once')}
                      className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition cursor-pointer disabled:opacity-50 flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>
                        {isAr
                          ? `حفظ كل الزيارات الجاهزة (${selectedReadyVisits.length})`
                          : `Save All Ready Visits (${selectedReadyVisits.length})`}
                      </span>
                    </SaveActionButton>
                  )}
                </div>
              </div>

              {/* Bulk Visits Table */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-semibold">
                      <tr>
                        <th className="py-3 px-3 w-10"></th>
                        <th className="py-3 px-3">{isAr ? 'العميل' : 'Client'}</th>
                        <th className="py-3 px-3">{isAr ? 'تاريخ الخدمة' : 'Service Date'}</th>
                        <th className="py-3 px-3">{isAr ? 'وقت الدخول / الخروج' : 'Time In – Out'}</th>
                        <th className="py-3 px-3">{isAr ? 'قبل / بعد / عطل' : 'Before / After'}</th>
                        <th className="py-3 px-3">{isAr ? 'الحالة والتعارض' : 'Status / Conflict'}</th>
                        <th className="py-3 px-3 text-right">{isAr ? 'إجراءات' : 'Actions'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {filteredWay1Visits.map((visit) => {
                        const visitIssues = auditIssues.filter((i) => i.visitId === visit.id);
                        const hasBlocking = visitIssues.some((i) => i.severity === 'error');
                        const thumbIds = visit.photoIds.slice(0, 3);

                        return (
                          <tr
                            key={visit.id}
                            className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition"
                          >
                            <td className="py-3 px-3 align-top">
                              <button
                                type="button"
                                disabled={!!visit.existingConflictLog}
                                title={
                                  visit.existingConflictLog
                                    ? isAr
                                      ? 'لا يمكن الحفظ الجماعي لوجود سجل قديم مطابق'
                                      : 'Cannot batch-save while matching existing log exists'
                                    : undefined
                                }
                                onClick={() =>
                                  handleChangeVisit(visit.id, { selectedForBulk: !visit.selectedForBulk })
                                }
                                className="p-1 text-slate-600 dark:text-slate-300 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                              >
                                {visit.selectedForBulk && !visit.existingConflictLog ? (
                                  <CheckSquare className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                                ) : (
                                  <Square className="w-4 h-4" />
                                )}
                              </button>
                            </td>

                            <td className="py-3 px-3 align-top">
                              <div className="font-semibold text-slate-900 dark:text-white">
                                {visit.clientName}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {visit.branchName || (visit.clientCode ? `Code ${visit.clientCode}` : visit.clientId)}
                              </div>
                              <div className="flex items-center gap-1 mt-1.5">
                                {thumbIds.map((pid) => {
                                  const p = photoMap.get(pid);
                                  if (!p) return null;
                                  return (
                                    <img
                                      key={pid}
                                      src={p.previewUrl}
                                      alt={p.fileName}
                                      onClick={() => setLightboxPhoto(p)}
                                      className="w-8 h-8 rounded object-cover border border-slate-200 dark:border-slate-700 cursor-pointer"
                                    />
                                  );
                                })}
                                {visit.photoIds.length > 3 && (
                                  <span className="text-[11px] font-mono text-slate-500 px-1">
                                    +{visit.photoIds.length - 3}
                                  </span>
                                )}
                              </div>
                            </td>

                            <td className="py-3 px-3 align-top">
                              <input
                                type="date"
                                value={visit.serviceDate}
                                disabled={isReadOnly || !!visit.existingConflictLog}
                                onChange={(e) =>
                                  handleChangeVisit(visit.id, { serviceDate: e.target.value })
                                }
                                className="px-2 py-1 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md disabled:opacity-60"
                              />
                            </td>

                            <td className="py-3 px-3 align-top">
                              <div className="flex items-center gap-1 font-mono tabular-nums">
                                <input
                                  type="time"
                                  value={visit.timeIn}
                                  disabled={isReadOnly || !!visit.existingConflictLog}
                                  onChange={(e) =>
                                    handleChangeVisit(visit.id, { timeIn: e.target.value })
                                  }
                                  className="px-1.5 py-1 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md disabled:opacity-60"
                                />
                                <span>–</span>
                                <input
                                  type="time"
                                  value={visit.timeOut}
                                  disabled={isReadOnly || !!visit.existingConflictLog}
                                  onChange={(e) =>
                                    handleChangeVisit(visit.id, { timeOut: e.target.value })
                                  }
                                  className="px-1.5 py-1 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md disabled:opacity-60"
                                />
                              </div>
                            </td>

                            <td className="py-3 px-3 align-top font-mono tabular-nums">
                              <div className="space-y-0.5">
                                <span className="text-amber-700 dark:text-amber-400 font-semibold">
                                  {visit.beforePhotoIds.length} {isAr ? 'قبل' : 'Before'}
                                </span>
                                <span className="text-slate-400"> · </span>
                                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                                  {visit.afterPhotoIds.length} {isAr ? 'بعد' : 'After'}
                                </span>
                                {visit.damagePhotoIds.length > 0 && (
                                  <>
                                    <span className="text-slate-400"> · </span>
                                    <span className="text-rose-600 dark:text-rose-400 font-semibold">
                                      {visit.damagePhotoIds.length} {isAr ? 'ضرر' : 'Issue'}
                                    </span>
                                  </>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {visit.isSigned
                                  ? `${isAr ? 'موقّع:' : 'Signed:'} ${visit.clientSigneeName || '—'}`
                                  : isAr ? 'بدون توقيع (أرشيف)' : 'Unsigned (Historical)'}
                              </div>
                            </td>

                            <td className="py-3 px-3 align-top space-y-1">
                              {visit.existingConflictLog ? (
                                <div className="space-y-1">
                                  <span className="text-amber-700 dark:text-amber-400 font-bold flex items-center gap-1">
                                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                    <span>{isAr ? 'سجل منجز مسبقاً — يمنع الاستبدال' : 'Done Log Exists — Overwrite Blocked'}</span>
                                  </span>
                                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block font-mono tabular-nums">
                                    Old: {visit.existingConflictLog.status} · {visit.existingConflictLog.timeIn || '—'}–{visit.existingConflictLog.timeOut || '—'}
                                  </span>
                                </div>
                              ) : visit.saveState === 'error' ? (
                                <span className="text-rose-600 dark:text-rose-400 font-semibold">
                                  {visit.saveError || 'Error'}
                                </span>
                              ) : hasBlocking ? (
                                <span className="text-rose-600 dark:text-rose-400 font-semibold flex items-center gap-1">
                                  <XCircle className="w-3.5 h-3.5" />
                                  <span>{isAr ? 'خطأ يمنع الحفظ' : 'Blocking Error'}</span>
                                </span>
                              ) : visit.existingScheduledLog ? (
                                <div className="space-y-0.5">
                                  <span className="text-indigo-600 dark:text-indigo-400 font-semibold flex items-center gap-1">
                                    <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                                    <span>{isAr ? 'سيستبدل الموعد الفارغ ← منجز' : 'Will Overwrite Scheduled -> Done'}</span>
                                  </span>
                                  {visitIssues.length > 0 && (
                                    <span className="text-[11px] text-amber-600 dark:text-amber-400 block">
                                      {visitIssues.length} {isAr ? 'تنبيه' : 'Notice(s)'}
                                    </span>
                                  )}
                                </div>
                              ) : visitIssues.length > 0 ? (
                                <span className="text-amber-600 dark:text-amber-400 font-semibold flex items-center gap-1">
                                  <AlertTriangle className="w-3.5 h-3.5" />
                                  <span>{visitIssues.length} {isAr ? 'تنبيه' : 'Warning(s)'}</span>
                                </span>
                              ) : (
                                <span className="text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>{isAr ? 'جاهز للحفظ' : 'Ready to Save'}</span>
                                </span>
                              )}
                            </td>

                            <td className="py-3 px-3 align-top text-right">
                              <div className="flex flex-wrap items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setEditingVisitId(visit.id)}
                                  className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                                >
                                  {isAr ? 'عرض النموذج' : 'Open Form'}
                                </button>
                                {!isReadOnly && (
                                  <>
                                    {visit.existingConflictLog ? (
                                      <button
                                        type="button"
                                        onClick={() => setComparingVisitId(visit.id)}
                                        className="px-2.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1 whitespace-nowrap"
                                      >
                                        <ArrowLeftRight className="w-3 h-3" />
                                        <span>{isAr ? 'مقارنة وتعديل القديم' : 'Compare & Edit Existing'}</span>
                                      </button>
                                    ) : (
                                      <SaveActionButton
                                        type="button"
                                        isLoading={visit.saveState === 'saving'}
                                        hasError={visit.saveState === 'error'}
                                        isAr={isAr}
                                        savingText={isAr ? 'حفظ...' : 'Saving...'}
                                        savedText={isAr ? 'تم' : 'Saved'}
                                        disabled={visit.saveState === 'saving'}
                                        onClick={() => handleSaveSingleVisit(visit, false, 'all_at_once')}
                                        className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50 flex items-center gap-1 whitespace-nowrap"
                                      >
                                        <Save className="w-3 h-3" />
                                        <span>
                                          {visit.existingScheduledLog
                                            ? isAr ? 'استبدال وحفظ' : 'Overwrite -> Done'
                                            : isAr ? 'حفظ' : 'Save'}
                                        </span>
                                      </SaveActionButton>
                                    )}
                                    <button
                                      type="button"
                                      disabled={visit.saveState === 'saving'}
                                      onClick={() => handleSkipVisit(visit, 'all_at_once')}
                                      className="px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1 whitespace-nowrap"
                                    >
                                      <SkipForward className="w-3 h-3" />
                                      <span>{isAr ? 'تخطي' : 'Skip'}</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteVisitWithPasscode(visit)}
                                      title={isAr ? 'حذف (برمز المرور)' : 'Delete (Passcode Required)'}
                                      className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* WAY 2: SINGLE VISIT-BY-VISIT OR IMAGE-BY-IMAGE                        */}
      {/* ===================================================================== */}
      {activeMode === 'way2_single' && (
        <div className="space-y-4 no-print">
          {/* Sub-mode switch: Visit-by-Visit vs Image-by-Image */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-950 p-1 rounded-lg border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setWay2SubMode('visit_by_visit')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer whitespace-nowrap ${
                  way2SubMode === 'visit_by_visit'
                    ? 'bg-white dark:bg-indigo-600 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {isAr ? `زيارة بزيارة (${totalVisits})` : `Visit by Visit (${totalVisits})`}
              </button>
              <button
                type="button"
                onClick={() => setWay2SubMode('image_by_image')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer whitespace-nowrap ${
                  way2SubMode === 'image_by_image'
                    ? 'bg-white dark:bg-indigo-600 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {isAr ? `صورة بصورة (${totalPhotos})` : `Image by Image (${totalPhotos})`}
              </button>
            </div>

            {way2SubMode === 'visit_by_visit' && totalVisits > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={way2VisitIndex <= 0}
                  onClick={() => setWay2VisitIndex((i) => Math.max(0, i - 1))}
                  className="p-2 border border-slate-200 dark:border-slate-800 rounded-lg disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-xs font-mono tabular-nums font-semibold">
                  {isAr ? 'زيارة' : 'Visit'} {way2VisitIndex + 1} / {totalVisits}
                </span>
                <button
                  type="button"
                  disabled={way2VisitIndex >= totalVisits - 1}
                  onClick={() => setWay2VisitIndex((i) => Math.min(totalVisits - 1, i + 1))}
                  className="p-2 border border-slate-200 dark:border-slate-800 rounded-lg disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}

            {way2SubMode === 'image_by_image' && totalPhotos > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={way2PhotoIndex <= 0}
                  onClick={() => setWay2PhotoIndex((i) => Math.max(0, i - 1))}
                  className="p-2 border border-slate-200 dark:border-slate-800 rounded-lg disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-xs font-mono tabular-nums font-semibold">
                  {isAr ? 'صورة' : 'Image'} {way2PhotoIndex + 1} / {totalPhotos}
                </span>
                <button
                  type="button"
                  disabled={way2PhotoIndex >= totalPhotos - 1}
                  onClick={() => setWay2PhotoIndex((i) => Math.min(totalPhotos - 1, i + 1))}
                  className="p-2 border border-slate-200 dark:border-slate-800 rounded-lg disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {way2SubMode === 'visit_by_visit' ? (
            way2CurrentVisit ? (
              <PhotoAuditVisitEditor
                visit={way2CurrentVisit}
                photos={way2CurrentVisit.photoIds
                  .map((pid) => photoMap.get(pid))
                  .filter((p): p is AuditedPhoto => !!p)}
                clients={clients}
                isReadOnly={isReadOnly}
                isSaving={way2CurrentVisit.saveState === 'saving'}
                hasNext={way2VisitIndex < totalVisits - 1}
                onChangeVisit={handleChangeVisit}
                onChangePhotoRole={handleChangePhotoRole}
                onChangePhotoTrap={handleChangePhotoTrap}
                onReassignPhotoClient={handleReassignPhotoClient}
                onReassignVisitClient={handleReassignVisitClient}
                onDeletePhoto={(pid) => {
                  const target = photoMap.get(pid);
                  if (target) handleDeletePhotoWithPasscode(target);
                }}
                onSaveVisit={(v, advance) => handleSaveSingleVisit(v, advance, 'single_visit')}
                onSkipVisit={(v) => handleSkipVisit(v, 'single_visit')}
                onCompareConflict={(v) => setComparingVisitId(v.id)}
                onDeleteVisit={handleDeleteVisitWithPasscode}
                onInspectPhoto={setLightboxPhoto}
              />
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-500">
                {isAr ? 'لا توجد زيارات مجمّعة بعد. جرب عرض "صورة بصورة" لتعيين العملاء يدوياً.' : 'No grouped visits yet. Switch to Image by Image to assign clients manually.'}
              </div>
            )
          ) : way2CurrentPhoto ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Image Preview + Actions */}
              <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col">
                <div className="relative h-72 bg-slate-950 flex items-center justify-center">
                  <img
                    src={way2CurrentPhoto.previewUrl}
                    alt={way2CurrentPhoto.fileName}
                    referrerPolicy="no-referrer"
                    onClick={() => setLightboxPhoto(way2CurrentPhoto)}
                    className="max-h-full max-w-full object-contain cursor-pointer"
                  />
                </div>
                <div className="p-4 space-y-2 text-xs border-t border-slate-200 dark:border-slate-800">
                  <div className="font-bold text-slate-900 dark:text-white truncate">{way2CurrentPhoto.fileName}</div>
                  <div className="flex flex-wrap items-center gap-2 text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    <span>{way2CurrentPhoto.fileSizeLabel}</span>
                    <span>·</span>
                    <span>{way2CurrentPhoto.cameraModel}</span>
                    <span>·</span>
                    <span>{way2CurrentPhoto.timestampSource.toUpperCase()}</span>
                  </div>
                  <div className="flex items-center gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => downloadWatermarkedImage(way2CurrentPhoto)}
                      className="px-3 py-1.5 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{isAr ? 'تنزيل بعلامة مائية' : 'Watermarked Copy'}</span>
                    </button>
                    {!isReadOnly && (
                      <button
                        type="button"
                        onClick={() => handleDeletePhotoWithPasscode(way2CurrentPhoto)}
                        className="px-3 py-1.5 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-900/40 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{isAr ? 'حذف الصورة' : 'Delete Photo'}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Image EXIF + Owner Assignment Form */}
              <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 text-xs">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  {isAr ? 'بيانات الصورة وتحديد المالك والخدمة' : 'Image Identification & Service Tagging'}
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5 sm:col-span-2">
                    <label className="font-semibold text-slate-700 dark:text-slate-300 block">
                      {isAr ? 'العميل المالك للصورة' : 'Assigned Client Owner'}
                    </label>
                    <SearchableClientSelect
                      clients={clients}
                      value={way2CurrentPhoto.matchedClientId}
                      disabled={isReadOnly}
                      onChange={(cid) => handleReassignPhotoClient(way2CurrentPhoto.id, cid)}
                    />
                  </div>

                  {/* Quick suggested nearest GPS branches */}
                  {way2CurrentPhoto.topCandidates.length > 0 && (
                    <div className="sm:col-span-2 space-y-1.5">
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
                        {isAr ? 'أقرب الفروع بناءً على GPS:' : 'Closest Branches by EXIF GPS:'}
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {way2CurrentPhoto.topCandidates.map((cand) => (
                          <button
                            key={cand.clientId}
                            type="button"
                            disabled={isReadOnly}
                            onClick={() => handleReassignPhotoClient(way2CurrentPhoto.id, cand.clientId)}
                            className={`px-2.5 py-1.5 rounded-lg text-xs border transition cursor-pointer ${
                              way2CurrentPhoto.matchedClientId === cand.clientId
                                ? 'bg-indigo-600 text-white border-indigo-600'
                                : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-100'
                            }`}
                          >
                            {cand.clientName} ({cand.distanceMeters}m)
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className="font-semibold text-slate-700 dark:text-slate-300 block">
                      {isAr ? 'تاريخ الالتقاط / الخدمة' : 'Capture / Service Date'}
                    </label>
                    <input
                      type="date"
                      value={way2CurrentPhoto.captureDate}
                      disabled={isReadOnly}
                      onChange={(e) =>
                        handleChangePhotoDateTime(way2CurrentPhoto.id, e.target.value)
                      }
                      className="w-full px-3 py-2 font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="font-semibold text-slate-700 dark:text-slate-300 block">
                      {isAr ? 'وقت الالتقاط' : 'Capture Time'}
                    </label>
                    <input
                      type="time"
                      value={way2CurrentPhoto.time24}
                      disabled={isReadOnly}
                      onChange={(e) =>
                        handleChangePhotoDateTime(
                          way2CurrentPhoto.id,
                          way2CurrentPhoto.captureDate,
                          e.target.value
                        )
                      }
                      className="w-full px-3 py-2 font-mono tabular-nums bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="font-semibold text-slate-700 dark:text-slate-300 block">
                      {isAr ? 'نوع الصورة في الزيارة' : 'Photo Service Stage'}
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(['before', 'after', 'damage'] as PhotoServiceRole[]).map((role) => (
                        <button
                          key={role}
                          type="button"
                          disabled={isReadOnly}
                          onClick={() => handleChangePhotoRole(way2CurrentPhoto.id, role)}
                          className={`py-2 px-3 rounded-lg font-semibold cursor-pointer ${
                            way2CurrentPhoto.serviceRole === role
                              ? role === 'before'
                                ? 'bg-amber-600 text-white'
                                : role === 'after'
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-rose-600 text-white'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {role === 'before'
                            ? isAr ? 'قبل الخدمة' : 'Before'
                            : role === 'after'
                              ? isAr ? 'بعد الخدمة' : 'After'
                              : isAr ? 'عطل / ضرر' : 'Damage'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="font-semibold text-slate-700 dark:text-slate-300 block">
                      {isAr ? 'موقع GPS المستخرج' : 'Extracted GPS Coordinates'}
                    </label>
                    <div className="px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg font-mono tabular-nums flex items-center justify-between">
                      <span>
                        {way2CurrentPhoto.latitude !== null && way2CurrentPhoto.longitude !== null
                          ? `${way2CurrentPhoto.latitude.toFixed(6)}, ${way2CurrentPhoto.longitude.toFixed(6)}`
                          : isAr ? 'لا توجد إحداثيات GPS' : 'No GPS EXIF tag'}
                      </span>
                      {way2CurrentPhoto.distanceMeters !== null && (
                        <span className={way2CurrentPhoto.gpsStatus === 'valid' ? 'text-emerald-600 font-bold' : 'text-amber-600 font-bold'}>
                          {way2CurrentPhoto.distanceMeters}m
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-800">
                  {way2CurrentPhoto.visitClusterKey ? (
                    <button
                      type="button"
                      onClick={() => {
                        const vIdx = draftVisits.findIndex(
                          (v) => v.id === way2CurrentPhoto.visitClusterKey
                        );
                        if (vIdx >= 0) {
                          setWay2VisitIndex(vIdx);
                          setWay2SubMode('visit_by_visit');
                        }
                      }}
                      className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-semibold cursor-pointer"
                    >
                      {isAr ? 'فتح نموذج سجل هذه الزيارة' : 'Open Full Visit Service Log Form'}
                    </button>
                  ) : (
                    <span className="text-amber-600 dark:text-amber-400 font-semibold">
                      {isAr ? 'عيّن عميلاً لإنشاء سجل الزيارة' : 'Assign a client to build its Visit Service Log'}
                    </span>
                  )}

                  {way2PhotoIndex < totalPhotos - 1 && (
                    <button
                      type="button"
                      onClick={() => setWay2PhotoIndex((i) => Math.min(totalPhotos - 1, i + 1))}
                      className="px-3.5 py-2 bg-slate-900 dark:bg-slate-800 text-white rounded-lg font-semibold cursor-pointer flex items-center gap-1.5"
                    >
                      <span>{isAr ? 'الصورة التالية' : 'Next Photo'}</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-500">
              {isAr ? 'لا توجد صور مستوردة بعد.' : 'No photos imported yet.'}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* WAY 3: UPLOAD PER CLIENT (SORTED BY DATE & TIME NEWEST FIRST)         */}
      {/* ===================================================================== */}
      {activeMode === 'way3_client' && (
        <div className="space-y-4 no-print">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <LiquidGlassSearch
              value={clientSearchTerm}
              onChange={setClientSearchTerm}
              language={isAr ? 'ar' : 'en'}
              align="start"
              ariaLabel={isAr ? 'بحث باسم العميل أو الكود' : 'Filter grouped clients by name or code'}
              expandedWidthClass="w-[min(320px,calc(100vw-4rem))] sm:w-[290px]"
            />
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {isAr
                ? 'مرتبة تحت كل عميل حسب التاريخ والوقت (الأحدث أولاً)'
                : 'Separated per client · Sorted by date & time (Newest First)'}
            </div>
          </div>

          {clientGroups.length === 0 && unassignedPhotos.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-500">
              {isAr ? 'استورد الصور أولاً لعرضها مجمّعة حسب كل عميل.' : 'Import photos above to group visits under each client.'}
            </div>
          ) : (
            <div className="space-y-4">
              {clientGroups.map((group) => {
                const isOpen = expandedClients[group.clientId] !== false;
                const pendingForClient = group.visits.filter(
                  (v) => !v.existingConflictLog
                );
                const newestDate = group.visits[0]?.serviceDate || '';
                const oldestDate = group.visits[group.visits.length - 1]?.serviceDate || '';

                return (
                  <div
                    key={group.clientId}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden"
                  >
                    {/* Client Header */}
                    <div
                      onClick={() =>
                        setExpandedClients((prev) => ({ ...prev, [group.clientId]: !isOpen }))
                      }
                      className="px-5 py-4 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 cursor-pointer"
                    >
                      <div>
                        <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                          <Building2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                          <span>{group.clientName}</span>
                          {group.branchName && (
                            <span className="text-xs font-medium text-slate-500">/ {group.branchName}</span>
                          )}
                        </h4>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                          <span>{group.visits.length} {isAr ? 'زيارات' : 'visits'}</span>
                          <span>·</span>
                          <span>{group.photos.length} {isAr ? 'صور' : 'photos'}</span>
                          <span>·</span>
                          <span>
                            {newestDate === oldestDate ? newestDate : `${newestDate} → ${oldestDate}`}
                          </span>
                        </div>
                      </div>

                      <div
                        className="flex flex-wrap items-center gap-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {!isReadOnly && pendingForClient.length > 0 && (
                          <SaveActionButton
                            type="button"
                            isLoading={Boolean(bulkSaveProgress?.running)}
                            progress={
                              bulkSaveProgress?.running && bulkSaveProgress.totalVisits > 0
                                ? Math.round((bulkSaveProgress.doneVisits / bulkSaveProgress.totalVisits) * 100)
                                : undefined
                            }
                            isAr={isAr}
                            savingText={isAr ? 'جاري الحفظ...' : 'Saving Client...'}
                            savedText={isAr ? 'تم الحفظ' : 'Saved'}
                            disabled={!!bulkSaveProgress?.running}
                            onClick={() =>
                              runBatchSave(pendingForClient, 'per_client', group.clientName)
                            }
                            className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <Save className="w-3.5 h-3.5" />
                            <span>
                              {isAr
                                ? `حفظ كل زيارات هذا العميل (${pendingForClient.length})`
                                : `Save All for Client (${pendingForClient.length})`}
                            </span>
                          </SaveActionButton>
                        )}
                      </div>
                    </div>

                    {/* Client Visits List (Newest First) */}
                    {isOpen && (
                      <div className="divide-y divide-slate-200 dark:divide-slate-800">
                        {group.visits.map((visit) => {
                          const visitPhotos = visit.photoIds
                            .map((pid) => photoMap.get(pid))
                            .filter((p): p is AuditedPhoto => !!p)
                            .sort((a, b) =>
                              compareDateTimeDesc(a.captureDate, a.captureTime, b.captureDate, b.captureTime)
                            );
                          const isVisitEditorOpen = way3ExpandedVisitId === visit.id;

                          return (
                            <div key={visit.id} className="p-4 space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                                    <span>{visit.serviceDate}</span>
                                    <span className="text-slate-400">·</span>
                                    <span>{visit.timeIn} – {visit.timeOut}</span>
                                    <span className="text-slate-400">·</span>
                                    <span className="text-amber-600 dark:text-amber-400">
                                      {visit.beforePhotoIds.length} Before
                                    </span>
                                    <span>/</span>
                                    <span className="text-emerald-600 dark:text-emerald-400">
                                      {visit.afterPhotoIds.length} After
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                    {visit.existingConflictLog
                                      ? isAr
                                        ? 'يوجد سجل منجز مسبقاً — لا يمكن استبداله (قارن وعدّل القديم أو تخطَّ الزيارة)'
                                        : 'Done Service Log already exists — Cannot overwrite (Compare & Edit Existing or Skip)'
                                      : visit.existingScheduledLog
                                        ? isAr
                                          ? 'يوجد موعد مجدول فارغ في هذا اليوم — عند الحفظ سيتم استبداله وتحويله إلى منجز'
                                          : 'Empty scheduled slot found on this day — Saving will overwrite it to Done'
                                        : isAr
                                          ? 'جاهز للمراجعة والحفظ'
                                          : 'Pending review & save'}
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setWay3ExpandedVisitId(isVisitEditorOpen ? null : visit.id)
                                    }
                                    className="px-3 py-1.5 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                                  >
                                    {isVisitEditorOpen
                                      ? isAr ? 'إخفاء التفاصيل' : 'Collapse Form'
                                      : isAr ? 'تعديل التفاصيل' : 'Edit Visit Details'}
                                  </button>

                                  {!isReadOnly && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteVisitWithPasscode(visit)}
                                      className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                                      title={isAr ? 'حذف (برمز المرور)' : 'Delete (Passcode Required)'}
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>

                              {/* Sorted Newest First Thumbnail Strip */}
                              {!isVisitEditorOpen && (
                                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2.5">
                                  {visitPhotos.map((p) => (
                                    <div
                                      key={p.id}
                                      className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden text-[11px]"
                                    >
                                      <img
                                        src={p.previewUrl}
                                        alt={p.fileName}
                                        onClick={() => setLightboxPhoto(p)}
                                        className="w-full h-20 object-cover cursor-pointer"
                                      />
                                      <div className="p-1.5 space-y-1">
                                        <div className="font-mono tabular-nums text-slate-700 dark:text-slate-300 flex items-center justify-between">
                                          <span>{p.time24}</span>
                                          <span
                                            className={`font-bold ${
                                              p.serviceRole === 'before'
                                                ? 'text-amber-600'
                                                : p.serviceRole === 'after'
                                                  ? 'text-emerald-600'
                                                  : 'text-rose-600'
                                            }`}
                                          >
                                            {p.serviceRole.toUpperCase()}
                                          </span>
                                        </div>
                                        <button
                                          type="button"
                                          disabled={isReadOnly}
                                          onClick={() =>
                                            handleChangePhotoRole(
                                              p.id,
                                              p.serviceRole === 'before' ? 'after' : 'before'
                                            )
                                          }
                                          className="w-full py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[10px] font-semibold hover:bg-slate-100 cursor-pointer"
                                        >
                                          {isAr ? 'تبديل قبل/بعد' : 'Flip Before/After'}
                                        </button>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}

                              {isVisitEditorOpen && (
                                <PhotoAuditVisitEditor
                                  visit={visit}
                                  photos={visitPhotos}
                                  clients={clients}
                                  isReadOnly={isReadOnly}
                                  isSaving={visit.saveState === 'saving'}
                                  onChangeVisit={handleChangeVisit}
                                  onChangePhotoRole={handleChangePhotoRole}
                                  onChangePhotoTrap={handleChangePhotoTrap}
                                  onReassignPhotoClient={handleReassignPhotoClient}
                                  onReassignVisitClient={handleReassignVisitClient}
                                  onDeletePhoto={(pid) => {
                                    const target = photoMap.get(pid);
                                    if (target) handleDeletePhotoWithPasscode(target);
                                  }}
                                  onSaveVisit={(v) => handleSaveSingleVisit(v, false, 'per_client')}
                                  onSkipVisit={(v) => handleSkipVisit(v, 'per_client')}
                                  onCompareConflict={(v) => setComparingVisitId(v.id)}
                                  onDeleteVisit={handleDeleteVisitWithPasscode}
                                  onInspectPhoto={setLightboxPhoto}
                                  onClose={() => setWay3ExpandedVisitId(null)}
                                />
                              )}

                              {/* Bottom Save / Compare / Skip Bar Directly Under Each Visit */}
                              {!isVisitEditorOpen && !isReadOnly && (
                                <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/70">
                                  <button
                                    type="button"
                                    disabled={visit.saveState === 'saving'}
                                    onClick={() => handleSkipVisit(visit, 'per_client')}
                                    className="px-3 py-1.5 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                                  >
                                    <SkipForward className="w-3.5 h-3.5" />
                                    <span>{isAr ? 'تخطي الزيارة وإزالة الصور' : 'Skip Visit'}</span>
                                  </button>
                                  {visit.existingConflictLog ? (
                                    <button
                                      type="button"
                                      onClick={() => setComparingVisitId(visit.id)}
                                      className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                                    >
                                      <ArrowLeftRight className="w-3.5 h-3.5" />
                                      <span>{isAr ? 'مقارنة وتعديل السجل القديم فقط' : 'Compare & Edit Existing Log Only'}</span>
                                    </button>
                                  ) : (
                                    <SaveActionButton
                                      type="button"
                                      isLoading={visit.saveState === 'saving'}
                                      hasError={visit.saveState === 'error'}
                                      isAr={isAr}
                                      savingText={isAr ? 'جاري الحفظ...' : 'Saving...'}
                                      savedText={isAr ? 'تم الحفظ' : 'Saved'}
                                      disabled={visit.saveState === 'saving'}
                                      onClick={() => handleSaveSingleVisit(visit, false, 'per_client')}
                                      className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50 flex items-center gap-1.5 whitespace-nowrap"
                                    >
                                      <Save className="w-3.5 h-3.5" />
                                      <span>
                                        {visit.existingScheduledLog
                                          ? isAr ? 'استبدال الموعد وحفظ كمنجز' : 'Overwrite Scheduled -> Save'
                                          : isAr ? 'حفظ الزيارة وإزالتها من التدقيق' : 'Save Visit'}
                                      </span>
                                    </SaveActionButton>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Unassigned Photos Bucket */}
              {unassignedPhotos.length > 0 && (
                <div className="bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 rounded-2xl p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-amber-800 dark:text-amber-300 flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4" />
                      <span>
                        {isAr
                          ? `صور غير مطابقة لعميل (${unassignedPhotos.length})`
                          : `Unassigned Images Needing Client Match (${unassignedPhotos.length})`}
                      </span>
                    </h4>
                    <button
                      type="button"
                      onClick={handleAutoPropagateSession}
                      className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
                    >
                      {isAr ? 'محاولة المطابقة الزمنية التلقائية' : 'Auto-Match by Nearby Session Time'}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {unassignedPhotos.map((p) => (
                      <div
                        key={p.id}
                        className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl space-y-2 text-xs"
                      >
                        <div className="flex items-center gap-3">
                          <img
                            src={p.previewUrl}
                            alt={p.fileName}
                            onClick={() => setLightboxPhoto(p)}
                            className="w-16 h-16 rounded-lg object-cover cursor-pointer shrink-0"
                          />
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="font-semibold truncate">{p.fileName}</div>
                            <div className="font-mono tabular-nums text-slate-500">
                              {p.captureDate} · {p.time24}
                            </div>
                            <div className="text-[11px] text-amber-600">
                              {p.gpsStatus === 'missing'
                                ? isAr ? 'بدون GPS' : 'No GPS EXIF'
                                : `${p.distanceMeters ?? '?'}m away`}
                            </div>
                          </div>
                        </div>
                        <SearchableClientSelect
                          clients={clients}
                          value={p.matchedClientId}
                          disabled={isReadOnly}
                          onChange={(cid) => handleReassignPhotoClient(p.id, cid)}
                          placeholder={isAr ? 'اختر العميل لربط الصورة...' : 'Assign client owner...'}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* ERROR ANALYZER & PRE-FLIGHT DIAGNOSTICS                               */}
      {/* ===================================================================== */}
      {activeMode === 'error_analyzer' && (
        <div className="space-y-4 no-print">
          {/* Auto-Fix Toolbar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {isAr ? 'محلل الأخطاء والتعارضات قبل الحفظ' : 'Bulk Pre-Flight Error & Conflict Analyzer'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isAr
                  ? 'يعرض الصور غير المطابقة والسجلات المكررة وفقدان صور قبل/بعد لتقليل الأخطاء قبل الحفظ الجماعي.'
                  : 'Inspect blocking validation errors, duplicate saved logs, missing Before/After photos, and GPS/EXIF gaps before saving.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleAutoPropagateSession}
                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>{isAr ? 'مطابقة الصور بدون GPS زمنياً' : 'Propagate Session GPS (±90m)'}</span>
              </button>
              <button
                type="button"
                onClick={handleAutoSwapReversedTimes}
                className="px-3 py-1.5 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                {isAr ? 'تصحيح وقت الدخول/الخروج المعكوس' : 'Fix Reversed Time In/Out'}
              </button>
              {conflictCount > 0 && !isReadOnly && (
                <button
                  type="button"
                  onClick={handleSkipAllConflicts}
                  className="px-3 py-1.5 border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap flex items-center gap-1.5"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                  <span>{isAr ? 'تخطي كل التعارضات وإزالة الصور الجديدة' : 'Skip All Conflicts (Remove New Photos)'}</span>
                </button>
              )}
            </div>
          </div>

          {auditIssues.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-2">
              <CheckCircle2 className="w-9 h-9 text-emerald-500 mx-auto" />
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                {isAr ? 'لا توجد أخطاء أو تعارضات حالياً!' : 'Zero Errors or Conflicts Detected!'}
              </p>
              <p className="text-xs text-slate-500">
                {isAr ? 'جميع الصور والزيارات جاهزة للحفظ.' : 'All imported photos and grouped service logs pass validation checks.'}
              </p>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200 dark:divide-slate-800">
              {auditIssues.map((issue) => (
                <div
                  key={issue.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-start gap-3">
                    {issue.severity === 'error' ? (
                      <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    ) : issue.severity === 'warning' ? (
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                    )}
                    <div className="space-y-0.5">
                      <div className="font-bold text-slate-900 dark:text-white">
                        {isAr ? issue.titleAr : issue.titleEn}
                      </div>
                      <p className="text-slate-600 dark:text-slate-400">
                        {isAr ? issue.detailAr : issue.detailEn}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {issue.code === 'EXISTING_LOG_CONFLICT' && issue.visitId && (
                      <>
                        <button
                          type="button"
                          onClick={() => setComparingVisitId(issue.visitId!)}
                          className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold cursor-pointer whitespace-nowrap flex items-center gap-1"
                        >
                          <ArrowLeftRight className="w-3 h-3" />
                          <span>{isAr ? 'مقارنة وتعديل القديم' : 'Compare & Edit Existing'}</span>
                        </button>
                        {!isReadOnly && (
                          <button
                            type="button"
                            onClick={() => {
                              const targetVisit = draftVisits.find((v) => v.id === issue.visitId);
                              if (targetVisit) handleSkipVisit(targetVisit, 'all_at_once');
                            }}
                            className="px-3 py-1.5 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg font-semibold cursor-pointer whitespace-nowrap"
                          >
                            {isAr ? 'تخطي وإزالة الصور' : 'Skip & Remove'}
                          </button>
                        )}
                      </>
                    )}
                    {issue.code !== 'EXISTING_LOG_CONFLICT' && issue.visitId && (
                      <button
                        type="button"
                        onClick={() => setEditingVisitId(issue.visitId!)}
                        className="px-3 py-1.5 border border-slate-200 dark:border-slate-700 rounded-lg font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                      >
                        {isAr ? 'إصلاح في النموذج' : 'Fix Visit'}
                      </button>
                    )}
                    {!issue.visitId && issue.photoId && (
                      <button
                        type="button"
                        onClick={() => {
                          const pIdx = photos.findIndex((p) => p.id === issue.photoId);
                          if (pIdx >= 0) {
                            setWay2PhotoIndex(pIdx);
                            setWay2SubMode('image_by_image');
                            setActiveMode('way2_single');
                          }
                        }}
                        className="px-3 py-1.5 border border-slate-200 dark:border-slate-700 rounded-lg font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                      >
                        {isAr ? 'تعيين العميل للصورة' : 'Fix Image'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* LOG HISTORY AUDIT & SAVED SERVICE LOGS MANAGEMENT                     */}
      {/* ===================================================================== */}
      {activeMode === 'audit_history' && (
        <div className="space-y-5 no-print">
          {/* 1. Batch Import Sessions & Passcode Audit Trail */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <RefreshCw className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>{isAr ? 'سجل عمليات الرفع الجماعي' : 'Bulk Upload Audit Sessions'}</span>
              </h4>
              {bulkSessions.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">
                  {isAr ? 'لم يتم حفظ أي دفعات عبر تدقيق الصور في هذه الجلسة بعد.' : 'No bulk save runs recorded yet.'}
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-72 overflow-y-auto">
                  {bulkSessions.map((entry) => (
                    <div key={entry.id} className="py-2.5 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white">{entry.summary}</span>
                        <span className="font-mono tabular-nums text-[11px] text-slate-500">
                          {new Date(entry.timestamp).toLocaleString()}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {entry.actorName} ({entry.actorRole}) · {entry.mode}
                      </div>
                      {entry.errors.length > 0 && (
                        <div className="text-[11px] text-rose-600 dark:text-rose-400">
                          {entry.errors.join(' | ')}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                <span>{isAr ? 'سجل التدقيق الأمني (تعديل / حذف برمز المرور)' : 'Security Action Audit (Saves, Edits & Passcode Deletes)'}</span>
              </h4>
              {serviceLogPasscodeAudits.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">
                  {isAr ? 'لا توجد إجراءات مسجلة على سجلات الخدمات بعد.' : 'No service log audit records found yet.'}
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-72 overflow-y-auto">
                  {serviceLogPasscodeAudits.slice(0, 40).map((rec, idx) => (
                    <div key={rec.id || idx} className="py-2.5 text-xs space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {isAr ? rec.actionTitleAr : rec.actionTitleEn}
                        </span>
                        <span className="font-mono tabular-nums text-[11px] text-slate-500">
                          {new Date(rec.timestamp).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">{rec.changeSummary}</p>
                      <div className="text-[11px] text-slate-500">
                        {rec.userName} ({rec.userRole}) · {rec.verifiedPasscodeMasked}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 2. Saved Service Logs Manager (Edit / Passcode Delete) */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  {isAr ? 'سجلات الزيارات المحفوظة (مرتبة من الأحدث)' : 'Saved Service Logs Explorer (Newest First)'}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isAr
                    ? 'يمكن تعديل السجلات المحفوظة مباشرة، ويتطلب أي حذف التحقق من كلمة المرور.'
                    : 'Inspect or edit saved service logs. Any delete action requires user password confirmation & audit logging.'}
                </p>
              </div>
              <LiquidGlassSearch
                value={savedLogSearch}
                onChange={setSavedLogSearch}
                language={isAr ? 'ar' : 'en'}
                align="end"
                ariaLabel={isAr ? 'بحث باسم العميل أو التاريخ' : 'Search client or date'}
                expandedWidthClass="w-[min(300px,calc(100vw-4rem))] sm:w-[270px]"
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-semibold">
                  <tr>
                    <th className="py-3 px-4">{isAr ? 'العميل' : 'Client'}</th>
                    <th className="py-3 px-4">{isAr ? 'التاريخ والوقت' : 'Date & Time'}</th>
                    <th className="py-3 px-4">{isAr ? 'الصور' : 'Media'}</th>
                    <th className="py-3 px-4">{isAr ? 'الحالة والتوقيع' : 'Status & Sign-off'}</th>
                    <th className="py-3 px-4 text-right">{isAr ? 'إجراءات' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {savedAuditLogs.slice(0, 80).map((log) => {
                    const effDate = getEffectiveServiceLogDate(log);
                    const bCount = log.beforeMedia?.length || (log.beforePicture ? 1 : 0);
                    const aCount = log.afterMedia?.length || (log.afterPicture ? 1 : 0);
                    return (
                      <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">
                          {log.clientName}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {effDate} · {log.timeIn || '—'}–{log.timeOut || '—'}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {bCount} Before · {aCount} After
                        </td>
                        <td className="py-3 px-4">
                          <span className="font-semibold">{log.status.toUpperCase()}</span>
                          <span className="text-slate-400"> · </span>
                          <span className="text-slate-500">
                            {log.isSigned ? log.clientSigneeName || 'Signed' : 'Unsigned'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          {!isReadOnly && (
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => openSavedLogEditor(log)}
                                className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer flex items-center gap-1"
                              >
                                <Edit3 className="w-3 h-3" />
                                <span>{isAr ? 'تعديل' : 'Edit'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteSavedLogWithPasscode(log)}
                                className="px-2.5 py-1.5 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/40 text-rose-700 dark:text-rose-400 rounded-lg text-xs font-semibold hover:bg-rose-100 cursor-pointer flex items-center gap-1"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>{isAr ? 'حذف' : 'Delete'}</span>
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* FULL SERVICE LOG VISIT EDITOR MODAL (From Way 1 or Error Analyzer)    */}
      {/* ===================================================================== */}
      {editingVisitObj && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-start justify-center p-4 overflow-y-auto no-print"
          onClick={() => setEditingVisitId(null)}
        >
          <div
            className="w-full max-w-5xl my-6"
            onClick={(e) => e.stopPropagation()}
          >
            <PhotoAuditVisitEditor
              visit={editingVisitObj}
              photos={editingVisitObj.photoIds
                .map((pid) => photoMap.get(pid))
                .filter((p): p is AuditedPhoto => !!p)}
              clients={clients}
              isReadOnly={isReadOnly}
              isSaving={editingVisitObj.saveState === 'saving'}
              onChangeVisit={handleChangeVisit}
              onChangePhotoRole={handleChangePhotoRole}
              onChangePhotoTrap={handleChangePhotoTrap}
              onReassignPhotoClient={handleReassignPhotoClient}
              onReassignVisitClient={handleReassignVisitClient}
              onDeletePhoto={(pid) => {
                const target = photoMap.get(pid);
                if (target) handleDeletePhotoWithPasscode(target);
              }}
              onSaveVisit={(v) => handleSaveSingleVisit(v, false, 'all_at_once')}
              onSkipVisit={(v) => handleSkipVisit(v, 'all_at_once')}
              onCompareConflict={(v) => setComparingVisitId(v.id)}
              onDeleteVisit={handleDeleteVisitWithPasscode}
              onInspectPhoto={setLightboxPhoto}
              onClose={() => setEditingVisitId(null)}
            />
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* COMPARE & EDIT EXISTING SERVICE LOG ONLY MODAL                        */}
      {/* ===================================================================== */}
      {comparingVisitObj && comparingVisitObj.existingConflictLog && (
        <PhotoAuditCompareModal
          visit={comparingVisitObj}
          photos={comparingVisitObj.photoIds
            .map((pid) => photoMap.get(pid))
            .filter((p): p is AuditedPhoto => !!p)
            .sort((a, b) =>
              compareDateTimeDesc(a.captureDate, a.captureTime, b.captureDate, b.captureTime)
            )}
          existingLog={comparingVisitObj.existingConflictLog}
          currentUser={actor}
          isReadOnly={isReadOnly}
          onClose={() => setComparingVisitId(null)}
          onExistingSavedAndSkipNew={handleExistingSavedAndSkipNew}
          onSkipNewVisit={(v) => handleSkipVisit(v, 'all_at_once')}
          onInspectPhoto={setLightboxPhoto}
        />
      )}

      {/* ===================================================================== */}
      {/* SAVED LOG INLINE EDITOR MODAL (History Audit)                         */}
      {/* ===================================================================== */}
      {editingSavedLog && savedLogForm && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 no-print"
          onClick={() => {
            setEditingSavedLog(null);
            setSavedLogForm(null);
          }}
        >
          <form
            onSubmit={handleSaveEditedExistingLog}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  {isAr ? 'تعديل سجل خدمة محفوظ' : 'Edit Saved Service Log'}
                </h4>
                <p className="text-slate-500">{editingSavedLog.clientName}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingSavedLog(null);
                  setSavedLogForm(null);
                }}
                className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="font-semibold block">{isAr ? 'التاريخ' : 'Date'}</label>
                <input
                  type="date"
                  value={savedLogForm.originalDate}
                  onChange={(e) =>
                    setSavedLogForm({ ...savedLogForm, originalDate: e.target.value })
                  }
                  className="w-full px-2.5 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold block">{isAr ? 'دخول' : 'Time In'}</label>
                <input
                  type="time"
                  value={savedLogForm.timeIn}
                  onChange={(e) =>
                    setSavedLogForm({ ...savedLogForm, timeIn: e.target.value })
                  }
                  className="w-full px-2.5 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold block">{isAr ? 'خروج' : 'Time Out'}</label>
                <input
                  type="time"
                  value={savedLogForm.timeOut}
                  onChange={(e) =>
                    setSavedLogForm({ ...savedLogForm, timeOut: e.target.value })
                  }
                  className="w-full px-2.5 py-2 font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-semibold block">{isAr ? 'الحالة' : 'Status'}</label>
                <select
                  value={savedLogForm.status}
                  onChange={(e) =>
                    setSavedLogForm({
                      ...savedLogForm,
                      status: e.target.value as 'done' | 'cancelled',
                    })
                  }
                  className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                >
                  <option value="done">Done</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="font-semibold block">{isAr ? 'التوقيع' : 'Sign-Off'}</label>
                <select
                  value={savedLogForm.isSigned ? 'signed' : 'unsigned'}
                  onChange={(e) =>
                    setSavedLogForm({
                      ...savedLogForm,
                      isSigned: e.target.value === 'signed',
                    })
                  }
                  className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                >
                  <option value="signed">{isAr ? 'موقّع' : 'Signed'}</option>
                  <option value="unsigned">{isAr ? 'بدون توقيع' : 'Unsigned'}</option>
                </select>
              </div>
            </div>

            {savedLogForm.isSigned && (
              <div className="space-y-1">
                <label className="font-semibold block">{isAr ? 'اسم الموقّع' : 'Client Signee Name'}</label>
                <input
                  type="text"
                  value={savedLogForm.clientSigneeName}
                  onChange={(e) =>
                    setSavedLogForm({ ...savedLogForm, clientSigneeName: e.target.value })
                  }
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg"
                />
              </div>
            )}

            <div className="space-y-1">
              <label className="font-semibold block">{isAr ? 'ملاحظات' : 'Comments'}</label>
              <textarea
                rows={3}
                value={savedLogForm.comments}
                onChange={(e) =>
                  setSavedLogForm({ ...savedLogForm, comments: e.target.value })
                }
                className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg resize-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setEditingSavedLog(null);
                  setSavedLogForm(null);
                }}
                className="px-4 py-2 border border-slate-200 dark:border-slate-700 rounded-lg font-semibold cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-slate-900 dark:bg-indigo-600 text-white rounded-lg font-semibold cursor-pointer"
              >
                {isAr ? 'حفظ التعديلات' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ===================================================================== */}
      {/* LIGHTBOX VIEWER                                                       */}
      {/* ===================================================================== */}
      {lightboxPhoto && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 no-print"
          onClick={() => setLightboxPhoto(null)}
        >
          <div
            className="relative max-w-4xl w-full bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between text-xs text-white">
              <div className="font-mono tabular-nums truncate">
                {lightboxPhoto.fileName} · {lightboxPhoto.captureDate} {lightboxPhoto.captureTime} · {lightboxPhoto.serviceRole.toUpperCase()}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => downloadWatermarkedImage(lightboxPhoto)}
                  className="px-3 py-1 bg-indigo-600 hover:bg-indigo-500 rounded-lg font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isAr ? 'تنزيل' : 'Download'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxPhoto(null)}
                  className="p-1 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="bg-black flex items-center justify-center max-h-[78vh]">
              <img
                src={lightboxPhoto.previewUrl}
                alt={lightboxPhoto.fileName}
                className="max-h-[78vh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* PRINT REPORT VIEW (OFFICIAL MUNICIPAL PHOTO VERIFICATION)             */}
      {/* ===================================================================== */}
      <div className="hidden print-only p-8 bg-white text-black space-y-6">
        <div className="flex justify-between items-center border-b-2 border-slate-900 pb-4">
          <div className="flex items-center gap-3">
            <WingiLogo />
            <div>
              <h1 className="text-xl font-black uppercase">Photo Audit & Service Log Verification Report</h1>
              <p className="text-xs text-slate-600">Bulk GPS & EXIF Evidence Summary</p>
            </div>
          </div>
          <div className="text-right text-xs font-mono">
            <div>Generated: {new Date().toLocaleString()}</div>
            <div>Photos: {totalPhotos} · Visits: {totalVisits}</div>
          </div>
        </div>

        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-300 font-bold">
              <th className="py-2">File</th>
              <th className="py-2">Client</th>
              <th className="py-2">Date / Time</th>
              <th className="py-2">Stage</th>
              <th className="py-2">GPS Distance</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 font-mono">
            {photos.map((p) => (
              <tr key={p.id}>
                <td className="py-1.5">{p.fileName}</td>
                <td className="py-1.5 font-sans">{p.matchedClient?.name || 'Unassigned'}</td>
                <td className="py-1.5">{p.captureDate} {p.time24}</td>
                <td className="py-1.5 uppercase">{p.serviceRole}</td>
                <td className="py-1.5">{p.distanceMeters !== null ? `${p.distanceMeters}m` : 'No GPS'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );

  function onDrag(e: React.DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') setDragActive(true);
    else if (e.type === 'dragleave') setDragActive(false);
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files?.length) handleFiles(e.dataTransfer.files);
  }
}
