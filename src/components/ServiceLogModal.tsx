import React, { useState, useRef, useEffect } from 'react';
import ExifReader from 'exifreader';
import { db, collection, updateDoc, doc, query, where, getDocs, deleteDoc, strictAddDocToCloud, strictSetDocToCloud, strictUpdateDocToCloud } from '../firebase';
import { Client, ServiceLog, ServiceLogStatus, VisitMediaMeta, UserProfile } from '../types';
import { getQueuedServiceLogs, saveQueuedServiceLogs, QueuedServiceLog } from '../utils/OfflineSync';
import { isAppOnlineNow } from '../utils/networkConnectivity';
import { classifyFirestoreError } from '../utils/firestoreSyncState';
import { getClientTrapCount, getTrapDisplayLabel, getTrapShortBadge, buildAlignedMediaMeta } from '../utils/trapUtils';
import { requestPasswordDeletion } from '../utils/passwordConfirmService';
import { showAppToast, markSaveActionFailure } from '../utils/appToast';
import SaveActionButton from './SaveActionButton';
import { encodeCanvasOptimized } from '../utils/imageUtils';
import { formatDateTimeDDMMYYYY } from '../utils/dateFormat';
import { getCurrentHHMM, getLocalDateStr, getStopArrivalTime } from '../utils/locationUtils';
import {
  getEffectiveServiceLogDate,
  isMarkedDoneServiceLog,
  isUncompletedScheduledServiceLog,
  normalizeServiceDateISO,
  stripSchedulePlaceholderComment,
} from '../utils/serviceLogUtils';
import {
  checkClientDailyLogDuplicate,
  DUPLICATE_CHECK_TIMEOUT_MS,
  FIRESTORE_WRITE_TIMEOUT_MS,
  MAX_PHOTO_GEOFENCE_METERS,
  verifyImageWithinClientRadius,
  withSaveTimeout,
} from '../utils/serviceLogGuards';
import { recordStaffAction } from '../utils/staffActivityTracker';

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const cleaned: Record<string, any> = {};
    for (const [k, v] of Object.entries(value as Record<string, any>)) {
      if (v !== undefined) {
        cleaned[k] = stripUndefinedDeep(v);
      }
    }
    return cleaned as T;
  }
  return value;
}
import SearchableClientSelect from './SearchableClientSelect';
import {
  User,
  Clock,
  CheckCircle,
  XCircle,
  RefreshCw,
  X,
  Camera,
  Upload,
  AlertTriangle,
  PenTool,
  Check,
  FileText,
  Bell,
  Send,
  Info,
  Calendar,
  ChevronRight,
  ChevronLeft,
  Layers,
} from 'lucide-react';

export interface ServiceLogModalTarget {
  id: string;
  originalDateStr: string;
  currentDateStr: string;
  date: Date;
  client: Client;
  isOffDay: boolean;
  offDayReason?: string;
  status: 'pending' | 'done' | 'cancelled' | 'rescheduled';
  log?: ServiceLog;
  isNewLogForm?: boolean;
  defaultTimeIn?: string;
  serviceRequestId?: string;
}

interface ServiceLogModalProps {
  isOpen: boolean;
  onClose: () => void;
  target: ServiceLogModalTarget | null;
  clients: Client[];
  userRole?: string;
  currentUser?: UserProfile;
  language: 'en' | 'ar';
  hasNextStop?: boolean;
  onSaveSuccess?: (info: { clientId: string; dateStr: string; status: ServiceLogStatus; openNextStop: boolean }) => void;
  onOpenJobCard?: (target: ServiceLogModalTarget) => void;
  onDeleted?: (deletedLogId: string) => void;
}

const parseLocalDate = (dateStr?: string | null): Date => {
  if (!dateStr) return new Date();
  const parts = dateStr.split('T')[0].split('-');
  if (parts.length === 3) {
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    const d = parseInt(parts[2], 10);
    if (!isNaN(y) && !isNaN(m) && !isNaN(d)) {
      return new Date(y, m - 1, d);
    }
  }
  return new Date(dateStr);
};

export default function ServiceLogModal({
  isOpen,
  onClose,
  target,
  clients,
  userRole = 'owner',
  currentUser,
  language,
  hasNextStop = false,
  onSaveSuccess,
  onOpenJobCard,
  onDeleted,
}: ServiceLogModalProps) {
  const isAr = language === 'ar';
  const isReadOnly = (userRole || '').toLowerCase() === 'accountant';

  // Stepper mode: 'step1' | 'step2' | 'step3' | 'all'
  const [activeStep, setActiveStep] = useState<'step1' | 'step2' | 'step3' | 'all'>('step1');

  const [isNewLogForm, setIsNewLogForm] = useState(false);
  const [newLogClientId, setNewLogClientId] = useState('');
  const [newLogDate, setNewLogDate] = useState(() => getLocalDateStr());
  const [visitDate, setVisitDate] = useState(() => getLocalDateStr());

  const [logStatus, setLogStatus] = useState<ServiceLogStatus>('done');
  const [timeIn, setTimeIn] = useState(() => getCurrentHHMM());
  const [timeOut, setTimeOut] = useState(() => getCurrentHHMM());
  const [rescheduledDate, setRescheduledDate] = useState('');
  const [beforeMedia, setBeforeMedia] = useState<string[]>([]);
  const [afterMedia, setAfterMedia] = useState<string[]>([]);
  const [beforeMediaMeta, setBeforeMediaMeta] = useState<VisitMediaMeta[]>([]);
  const [afterMediaMeta, setAfterMediaMeta] = useState<VisitMediaMeta[]>([]);
  const [selectedBeforeTrap, setSelectedBeforeTrap] = useState<number>(1);
  const [selectedAfterTrap, setSelectedAfterTrap] = useState<number>(1);
  const [selectedDamageTrap, setSelectedDamageTrap] = useState<number>(1);
  const [comments, setComments] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  // Client signature sign-off states
  const [clientSigneeName, setClientSigneeName] = useState('');
  const [clientSignature, setClientSignature] = useState('');
  const [isEditingSignature, setIsEditingSignature] = useState(false);
  const [isDrawing, setIsDrawing] = useState(false);
  const [isSigned, setIsSigned] = useState(true);
  const [unsignedReasonCategory, setUnsignedReasonCategory] = useState('Client is not available at the location');
  const [unsignedReasonDetails, setUnsignedReasonDetails] = useState('');

  // Grease Trap Issue states
  const [hasIssue, setHasIssue] = useState(false);
  const [issueTypes, setIssueTypes] = useState<string[]>([]);
  const [issueSeverity, setIssueSeverity] = useState<'low' | 'medium' | 'high' | 'critical'>('medium');
  const [issueDetails, setIssueDetails] = useState('');
  const [notifyManagement, setNotifyManagement] = useState(true);
  const [notifyClient, setNotifyClient] = useState(true);
  const [damageMedia, setDamageMedia] = useState<string[]>([]);
  const [damageMediaMeta, setDamageMediaMeta] = useState<VisitMediaMeta[]>([]);

  // Large Media Warning Pop-up State
  const [largeMediaWarning, setLargeMediaWarning] = useState<{
    isOpen: boolean;
    fileName: string;
    fileSizeMb: number;
    limitMb: number;
    isVideo: boolean;
  }>({
    isOpen: false,
    fileName: '',
    fileSizeMb: 0,
    limitMb: 0,
    isVideo: false,
  });

  // Photo Inspector / Lightbox Modal state
  const [photoInspectorModal, setPhotoInspectorModal] = useState<{
    isOpen: boolean;
    photoUrl: string;
    caption?: string;
  }>({
    isOpen: false,
    photoUrl: '',
    caption: '',
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const submitNextFlagRef = useRef<boolean>(false);

  // Hydrate form state whenever target changes or modal opens
  useEffect(() => {
    if (!isOpen || !target) return;

    const newMode = !!target.isNewLogForm;
    const initialEffectiveDate =
      getEffectiveServiceLogDate(target.log) ||
      target.currentDateStr ||
      target.originalDateStr ||
      getLocalDateStr();
    setIsNewLogForm(newMode);
    setNewLogClientId(target.client?.id || clients[0]?.id || '');
    setNewLogDate(initialEffectiveDate);
    setVisitDate(initialEffectiveDate);
    setIsDeleting(false);
    setShowDeleteConfirm(false);
    setActiveStep('step1');
    submitNextFlagRef.current = false;

    const nowHHMM = getCurrentHHMM();
    const recordedArrival =
      target.defaultTimeIn ||
      (target.client?.id ? getStopArrivalTime(target.currentDateStr || target.originalDateStr, target.client.id) : null);

    if (target.log) {
      // When opening a scheduled/rescheduled/pending visit to log service, normalize to a valid service_log status ('done' unless already 'cancelled')
      const rawStatus = (target.log.status || '').toString().trim().toLowerCase();
      setLogStatus(rawStatus === 'cancelled' ? 'cancelled' : 'done');
      setTimeIn(target.log.timeIn && target.log.timeIn !== '00:00' ? target.log.timeIn : recordedArrival || nowHHMM);
      setTimeOut(target.log.timeOut && target.log.timeOut !== '08:00' ? target.log.timeOut : nowHHMM);
      setRescheduledDate(target.log.rescheduledDate || '');
      const initialBefore = target.log.beforeMedia || (target.log.beforePicture ? [target.log.beforePicture] : []);
      const initialAfter = target.log.afterMedia || (target.log.afterPicture ? [target.log.afterPicture] : []);
      setBeforeMedia(initialBefore);
      setAfterMedia(initialAfter);
      setBeforeMediaMeta(buildAlignedMediaMeta(initialBefore, target.log.beforeMediaMeta));
      setAfterMediaMeta(buildAlignedMediaMeta(initialAfter, target.log.afterMediaMeta));
      setSelectedBeforeTrap(1);
      setSelectedAfterTrap(1);
      setSelectedDamageTrap(1);
      setComments(stripSchedulePlaceholderComment(target.log.comments));
      setClientSigneeName(target.log.clientSigneeName || '');
      setClientSignature(target.log.clientSignature || '');
      setIsEditingSignature(!target.log.clientSignature);
      setIsSigned(target.log.isSigned !== false);
      setUnsignedReasonCategory(target.log.unsignedReasonCategory || 'Client is not available at the location');
      setUnsignedReasonDetails(target.log.unsignedReasonDetails || '');
      setHasIssue(!!target.log.hasIssue);
      setIssueTypes(target.log.issueTypes || []);
      setIssueSeverity(target.log.issueSeverity || 'medium');
      setIssueDetails(target.log.issueDetails || '');
      setNotifyManagement(target.log.notifyManagement !== false);
      setNotifyClient(target.log.notifyClient !== false);
      setDamageMedia(target.log.damagePhotos || []);
      setDamageMediaMeta(target.log.damageMediaMeta || []);
    } else {
      setLogStatus('done');
      setTimeIn(recordedArrival || nowHHMM);
      setTimeOut(nowHHMM);
      setRescheduledDate('');
      setBeforeMedia([]);
      setAfterMedia([]);
      setBeforeMediaMeta([]);
      setAfterMediaMeta([]);
      setSelectedBeforeTrap(1);
      setSelectedAfterTrap(1);
      setSelectedDamageTrap(1);
      setDamageMedia([]);
      setDamageMediaMeta([]);
      setComments('');
      setClientSigneeName('');
      setClientSignature('');
      setIsEditingSignature(true);
      setIsSigned(!newMode);
      setUnsignedReasonCategory(newMode ? 'Quick Field Visit Log' : 'Client is not available at the location');
      setUnsignedReasonDetails('');
      setHasIssue(false);
      setIssueTypes([]);
      setIssueSeverity('medium');
      setIssueDetails('');
      setNotifyManagement(true);
      setNotifyClient(true);
    }
  }, [isOpen, target?.id, target?.originalDateStr, target?.client?.id, target?.isNewLogForm]);

  const isVideoUrl = (url?: string | null) => {
    if (!url) return false;
    return url.startsWith('data:video/') || url.endsWith('.mp4') || url.endsWith('.mov') || url.endsWith('.webm') || url.endsWith('.ogg');
  };

  // Signature pad helpers
  const getEventCoords = (
    e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>,
    canvas: HTMLCanvasElement
  ) => {
    const rect = canvas.getBoundingClientRect();
    if ('touches' in e) {
      if (e.touches.length === 0) return { x: 0, y: 0 };
      return {
        x: e.touches[0].clientX - rect.left,
        y: e.touches[0].clientY - rect.top,
      };
    }
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(20, canvas.height - 25);
    ctx.lineTo(canvas.width - 20, canvas.height - 25);
    ctx.stroke();
    setClientSignature('');
  };

  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const coords = getEventCoords(e, canvas);
    ctx.beginPath();
    ctx.moveTo(coords.x, coords.y);
    setIsDrawing(true);
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const coords = getEventCoords(e, canvas);
    ctx.lineTo(coords.x, coords.y);
    ctx.stroke();
  };

  const stopDrawing = () => {
    if (!isDrawing) return;
    setIsDrawing(false);
    const canvas = canvasRef.current;
    if (canvas) {
      setClientSignature(canvas.toDataURL('image/png'));
    }
  };

  useEffect(() => {
    const showSigSection = activeStep === 'step2' || activeStep === 'all';
    if (isOpen && logStatus === 'done' && isSigned && isEditingSignature && showSigSection && canvasRef.current) {
      const timer = setTimeout(() => {
        const canvas = canvasRef.current;
        if (canvas) {
          canvas.width = canvas.offsetWidth || 400;
          canvas.height = canvas.offsetHeight || 112;
          clearCanvas();
        }
      }, 120);
      return () => clearTimeout(timer);
    }
  }, [isOpen, logStatus, isSigned, isEditingSignature, activeStep]);

  // Compress image + stamp dd-mm-yyyy hh:mm & trap tag watermark
  const compressImage = (
    base64Str: string,
    maxDim = 800,
    quality = 0.6,
    lastModified?: number,
    fileName?: string,
    trapTag?: string
  ): Promise<string> => {
    return new Promise((resolve) => {
      if (!base64Str || !base64Str.startsWith('data:image/')) {
        resolve(base64Str);
        return;
      }
      const img = document.createElement('img');
      img.onload = () => {
        let width = img.width;
        let height = img.height;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          if (lastModified || trapTag) {
            const formattedDate = lastModified ? formatDateTimeDDMMYYYY(lastModified) : '';
            const trapPrefix = trapTag ? `Trap: ${trapTag}` : '';
            const timePart = formattedDate ? `${formattedDate}${fileName ? ` (${fileName})` : ''}` : '';
            const timestampText = [trapPrefix, timePart].filter(Boolean).join(' • ');
            const fontSize = Math.max(10, Math.min(14, Math.round(width / 50)));
            ctx.font = `bold ${fontSize}px sans-serif`;
            const paddingX = Math.round(fontSize * 0.7);
            const paddingY = Math.round(fontSize * 0.5);
            const textWidth = ctx.measureText(timestampText).width;
            const rectWidth = Math.min(width - 24, textWidth + paddingX * 2);
            const rectHeight = fontSize + paddingY * 2;
            const margin = 12;
            const safeX = Math.max(margin, width - rectWidth - margin);
            const safeY = Math.max(margin, height - rectHeight - margin);
            ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
            ctx.beginPath();
            if (ctx.roundRect) {
              ctx.roundRect(safeX, safeY, rectWidth, rectHeight, 6);
            } else {
              ctx.rect(safeX, safeY, rectWidth, rectHeight);
            }
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.textBaseline = 'middle';
            ctx.fillText(timestampText, safeX + paddingX, safeY + paddingY + fontSize / 2, rectWidth - paddingX * 2);
          }
          resolve(encodeCanvasOptimized(canvas, quality));
        } else {
          resolve(base64Str);
        }
      };
      img.onerror = () => resolve(base64Str);
      img.src = base64Str;
    });
  };

  const extractPhotoSnappedTime = async (
    file: File
  ): Promise<{ time24: string; time12: string; fullDateTime: string; fileName: string; exifTimestampMs?: number }> => {
    let time24 = '';
    let time12 = '';
    let fullDateTime = '';
    let exifTimestampMs: number | undefined = undefined;

    if (file.type.startsWith('image/')) {
      try {
        const buffer = await file.arrayBuffer();
        const tags = ExifReader.load(buffer);
        const dateDesc = tags.DateTimeOriginal?.description || tags.DateTime?.description;
        if (dateDesc) {
          const parts = dateDesc.split(' ');
          if (parts.length === 2) {
            const isoDatePart = parts[0].replace(/:/g, '-');
            const timeParts = parts[1].split(':');
            if (timeParts.length >= 2) {
              const hh = parseInt(timeParts[0], 10);
              const mm = parseInt(timeParts[1], 10);
              if (!isNaN(hh) && !isNaN(mm)) {
                time24 = `${hh.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')}`;
                const period = hh >= 12 ? 'PM' : 'AM';
                const h12 = hh % 12 === 0 ? 12 : hh % 12;
                time12 = `${h12.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')} ${period}`;
                fullDateTime = formatDateTimeDDMMYYYY(isoDatePart, time24);
                const parsedDt = parseLocalDate(isoDatePart);
                parsedDt.setHours(hh, mm, 0, 0);
                if (!isNaN(parsedDt.getTime())) exifTimestampMs = parsedDt.getTime();
              }
            }
          }
        }
      } catch {
        // skip EXIF error
      }
    }

    if (!time24) {
      const waMatch = file.name.match(/WhatsApp[ _]Image[ _](\d{4}-\d{2}-\d{2})[ _]at[ _](\d{2})\.(\d{2})\.(\d{2})/i);
      const stdMatch = file.name.match(/(\d{4})(\d{2})(\d{2})[_-](\d{2})(\d{2})(\d{2})/);
      const dashMatch = file.name.match(/(\d{4})-(\d{2})-(\d{2})[_-](\d{2})[_-](\d{2})[_-](\d{2})/);

      if (waMatch) {
        const hh = parseInt(waMatch[2], 10);
        const mm = parseInt(waMatch[3], 10);
        time24 = `${hh.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')}`;
        const period = hh >= 12 ? 'PM' : 'AM';
        const h12 = hh % 12 === 0 ? 12 : hh % 12;
        time12 = `${h12.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')} ${period}`;
        fullDateTime = formatDateTimeDDMMYYYY(waMatch[1], time24);
        const parsedDt = parseLocalDate(waMatch[1]);
        parsedDt.setHours(hh, mm, 0, 0);
        if (!isNaN(parsedDt.getTime())) exifTimestampMs = parsedDt.getTime();
      } else if (stdMatch) {
        const hh = parseInt(stdMatch[4], 10);
        const mm = parseInt(stdMatch[5], 10);
        const dateStr = `${stdMatch[1]}-${stdMatch[2]}-${stdMatch[3]}`;
        time24 = `${hh.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')}`;
        const period = hh >= 12 ? 'PM' : 'AM';
        const h12 = hh % 12 === 0 ? 12 : hh % 12;
        time12 = `${h12.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')} ${period}`;
        fullDateTime = formatDateTimeDDMMYYYY(dateStr, time24);
        const parsedDt = parseLocalDate(dateStr);
        parsedDt.setHours(hh, mm, 0, 0);
        if (!isNaN(parsedDt.getTime())) exifTimestampMs = parsedDt.getTime();
      } else if (dashMatch) {
        const hh = parseInt(dashMatch[4], 10);
        const mm = parseInt(dashMatch[5], 10);
        const dateStr = `${dashMatch[1]}-${dashMatch[2]}-${dashMatch[3]}`;
        time24 = `${hh.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')}`;
        const period = hh >= 12 ? 'PM' : 'AM';
        const h12 = hh % 12 === 0 ? 12 : hh % 12;
        time12 = `${h12.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')} ${period}`;
        fullDateTime = formatDateTimeDDMMYYYY(dateStr, time24);
        const parsedDt = parseLocalDate(dateStr);
        parsedDt.setHours(hh, mm, 0, 0);
        if (!isNaN(parsedDt.getTime())) exifTimestampMs = parsedDt.getTime();
      }
    }

    if (!time24) {
      const fileDate = new Date(file.lastModified);
      const hh = fileDate.getHours();
      const mm = fileDate.getMinutes();
      time24 = `${hh.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')}`;
      const period = hh >= 12 ? 'PM' : 'AM';
      const h12 = hh % 12 === 0 ? 12 : hh % 12;
      time12 = `${h12.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')} ${period}`;
      fullDateTime = formatDateTimeDDMMYYYY(fileDate);
    }

    return { time24, time12, fullDateTime, fileName: file.name, exifTimestampMs };
  };

  const targetCid = isNewLogForm ? newLogClientId : target?.client?.id;
  const activeClientForLog = clients.find((c) => c.id === targetCid) || target?.client;
  const clientTrapCount = getClientTrapCount(activeClientForLog);
  const trapIndices = Array.from({ length: clientTrapCount }, (_, i) => i + 1);

  const handleMediaUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    type: 'before' | 'after' | 'damage',
    explicitTrapNumber?: number
  ) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const trapNum =
      explicitTrapNumber ??
      (type === 'before' ? selectedBeforeTrap : type === 'after' ? selectedAfterTrap : selectedDamageTrap) ??
      1;
    const customTrapLabel = activeClientForLog?.trapLabels?.[trapNum - 1]?.trim();
    const trapWatermarkTag =
      clientTrapCount > 1 || trapNum > 1
        ? `Trap #${trapNum}${customTrapLabel ? ` (${customTrapLabel})` : ''}`
        : undefined;

    const newMedia: string[] = [];
    const newMeta: VisitMediaMeta[] = [];
    const maxImgSize = 15 * 1024 * 1024;
    const maxVidSize = 380 * 1024;

    const chosenVisitDateStr = normalizeServiceDateISO(isNewLogForm ? newLogDate : visitDate) || getLocalDateStr();
    const fallbackVisitDt = parseLocalDate(chosenVisitDateStr);
    const [hhFallback, mmFallback] = (type === 'after' ? (timeOut || timeIn || '12:00') : (timeIn || '12:00'))
      .split(':')
      .map((n) => parseInt(n, 10));
    fallbackVisitDt.setHours(isNaN(hhFallback) ? 12 : hhFallback, isNaN(mmFallback) ? 0 : mmFallback, 0, 0);

    const fileResults = await Promise.all(
      Array.from(files).map(async (file) => {
        const isVideo = file.type.startsWith('video/');
        const limit = isVideo ? maxVidSize : maxImgSize;

        if (file.size > limit) {
          setLargeMediaWarning({
            isOpen: true,
            fileName: file.name,
            fileSizeMb: Number((file.size / (1024 * 1024)).toFixed(2)),
            limitMb: isVideo ? 0.38 : 15,
            isVideo,
          });
          return null;
        }

        // Reject any image missing GPS or taken > 20m away from the client's saved location
        if (!isVideo) {
          const gpsCheck = await verifyImageWithinClientRadius(
            file,
            activeClientForLog,
            MAX_PHOTO_GEOFENCE_METERS
          );
          if (!gpsCheck.ok) {
            showAppToast(
              (isAr ? gpsCheck.messageAr : gpsCheck.messageEn) ||
                `Image rejected: must be within ${MAX_PHOTO_GEOFENCE_METERS}m of client location.`,
              'error'
            );
            return null;
          }
        }

        const [extracted, base64String] = await Promise.all([
          extractPhotoSnappedTime(file),
          new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve((reader.result as string) || '');
            reader.readAsDataURL(file);
          }),
        ]);
        if (!base64String) return null;

        const { exifTimestampMs, ...metaFields } = extracted;
        const watermarkTimestampMs = exifTimestampMs ?? fallbackVisitDt.getTime();
        let processed = isVideo
          ? base64String
          : await compressImage(base64String, 800, 0.6, watermarkTimestampMs, file.name, trapWatermarkTag);

        if (!isVideo && processed.startsWith('data:image/') && processed.length > 900000) {
          processed = await compressImage(base64String, 480, 0.38, watermarkTimestampMs, file.name, trapWatermarkTag);
        }

        if (processed.length > 900000) {
          showAppToast(
            isAr
              ? `تعذر ضغط الملف "${file.name}" للحد المسموح في السحابة. يرجى اختيار صورة أصغر أو تنسيق JPG/PNG.`
              : `Could not compress "${file.name}" within cloud storage limits. Please use a smaller JPG/PNG photo.`,
            'warning'
          );
          return null;
        }

        return {
          media: processed,
          meta: {
            ...metaFields,
            trapNumber: trapNum,
            ...(customTrapLabel ? { trapLabel: customTrapLabel } : {}),
          } as VisitMediaMeta,
        };
      })
    );

    for (const item of fileResults) {
      if (!item) continue;
      newMedia.push(item.media);
      newMeta.push(item.meta);
    }

    if (newMedia.length > 0) {
      if (type === 'before') {
        const alignedExisting = buildAlignedMediaMeta(beforeMedia, beforeMediaMeta);
        setBeforeMedia((prev) => [...prev, ...newMedia]);
        setBeforeMediaMeta([...alignedExisting, ...newMeta]);
        if (newMeta[0]?.time24 && !target?.log?.timeIn && !target?.defaultTimeIn) {
          setTimeIn(newMeta[0].time24);
        }
      } else if (type === 'after') {
        const alignedExisting = buildAlignedMediaMeta(afterMedia, afterMediaMeta);
        setAfterMedia((prev) => [...prev, ...newMedia]);
        setAfterMediaMeta([...alignedExisting, ...newMeta]);
        if (newMeta[0]?.time24) {
          setTimeOut(newMeta[0].time24);
        }
      } else {
        const alignedExisting = buildAlignedMediaMeta(damageMedia, damageMediaMeta);
        setDamageMedia((prev) => [...prev, ...newMedia]);
        setDamageMediaMeta([...alignedExisting, ...newMeta]);
      }
    }
    e.target.value = '';
  };

  const updateMediaTrapTag = (side: 'before' | 'after', idx: number, trapNumber: number) => {
    const customLabel = activeClientForLog?.trapLabels?.[trapNumber - 1]?.trim();
    if (side === 'before') {
      const aligned = buildAlignedMediaMeta(beforeMedia, beforeMediaMeta);
      const existingMeta = aligned[idx];
      if (!existingMeta) return;
      const { trapLabel: _removedBeforeLabel, ...restMeta } = existingMeta;
      aligned[idx] = {
        ...restMeta,
        trapNumber,
        ...(customLabel ? { trapLabel: customLabel } : {}),
      };
      setBeforeMediaMeta(aligned);
    } else {
      const aligned = buildAlignedMediaMeta(afterMedia, afterMediaMeta);
      const existingMeta = aligned[idx];
      if (!existingMeta) return;
      const { trapLabel: _removedAfterLabel, ...restMeta } = existingMeta;
      aligned[idx] = {
        ...restMeta,
        trapNumber,
        ...(customLabel ? { trapLabel: customLabel } : {}),
      };
      setAfterMediaMeta(aligned);
    }
  };

  const handleSaveLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!target || isReadOnly) return;

    if (logStatus === 'done' && isSigned && !clientSigneeName.trim()) {
      showAppToast(
        isAr ? 'يرجى إدخال اسم ممثل العميل أو اختيار "بدون توقيع" في الخطوة ٢.' : 'Please enter the Client Representative Name (or choose Unsigned) in Step 2.',
        'warning'
      );
      setActiveStep('step2');
      return;
    }

    if (logStatus === 'rescheduled' && !rescheduledDate) {
      showAppToast(isAr ? 'يرجى تحديد التاريخ الجديد.' : 'Please select the new rescheduled date.', 'warning');
      setActiveStep('step1');
      return;
    }

    const openNextStop = submitNextFlagRef.current;
    submitNextFlagRef.current = false;

    setIsSaving(true);
    const existingOfflineQueueId =
      target.log?.id && target.log.id.startsWith('offline_temp_log_') ? target.log.id : null;
    const rawLogId = target.log?.id || '';
    const isValidFirestoreDocId =
      Boolean(rawLogId) &&
      !rawLogId.startsWith('synth_log_') &&
      !rawLogId.startsWith('offline_temp_log_') &&
      !rawLogId.startsWith('temp_') &&
      /^[a-zA-Z0-9_\-.:@]{1,200}$/.test(rawLogId);
    let docIdToSave: string | null = isValidFirestoreDocId ? rawLogId : null;
    const rawTargetClientId = (isNewLogForm ? newLogClientId : target.client.id || '').trim();
    if (!rawTargetClientId) {
      showAppToast(
        isAr ? 'يرجى اختيار العميل قبل الحفظ.' : 'Please select a client before saving.',
        'warning'
      );
      setIsSaving(false);
      return;
    }
    const targetClientId = rawTargetClientId.slice(0, 150);
    const chosenDateRaw = isNewLogForm ? newLogDate : visitDate;
    const effectiveInputDateStr =
      normalizeServiceDateISO(chosenDateRaw) ||
      chosenDateRaw ||
      target.originalDateStr ||
      getLocalDateStr();
    const initialSlotDate =
      getEffectiveServiceLogDate(target.log) ||
      target.currentDateStr ||
      target.originalDateStr;
    const dateWasEdited = Boolean(
      initialSlotDate && effectiveInputDateStr !== normalizeServiceDateISO(initialSlotDate)
    );
    const keepRescheduledShift =
      !isNewLogForm &&
      !dateWasEdited &&
      logStatus !== 'rescheduled' &&
      Boolean(
        target.log?.rescheduledDate ||
          (target.currentDateStr &&
            target.originalDateStr &&
            target.currentDateStr !== target.originalDateStr)
      );
    const targetDateStr =
      logStatus === 'rescheduled'
        ? target.originalDateStr || effectiveInputDateStr
        : keepRescheduledShift
          ? target.originalDateStr || effectiveInputDateStr
          : effectiveInputDateStr;
    const resolvedEffectiveVisitDate =
      logStatus === 'rescheduled'
        ? normalizeServiceDateISO(rescheduledDate) || rescheduledDate
        : keepRescheduledShift
          ? normalizeServiceDateISO(
              target.log?.rescheduledDate || target.currentDateStr || targetDateStr
            ) || targetDateStr
          : effectiveInputDateStr;

    let cleanPayload: Omit<ServiceLog, 'id'> | null = null;

    try {
      const serviceLogsRef = collection(db, 'service_logs');

      let matchedExistingScheduledLog: ServiceLog | null = null;
      const canonicalEffectiveVisitDate =
        normalizeServiceDateISO(resolvedEffectiveVisitDate) ||
        normalizeServiceDateISO(targetDateStr) ||
        targetDateStr;
      const canonicalOriginalTargetDate = normalizeServiceDateISO(targetDateStr) || targetDateStr;

      const matchedClientObjForCheck = clients.find((c) => c.id === targetClientId);
      const checkClientName = isNewLogForm
        ? matchedClientObjForCheck?.name || target.client.name || 'Client'
        : target.client.name || matchedClientObjForCheck?.name || 'Client';

      let fetchedClientDocs: ServiceLog[] | undefined = undefined;
      if (targetClientId && (canonicalEffectiveVisitDate || canonicalOriginalTargetDate) && isAppOnlineNow()) {
        try {
          const q = query(serviceLogsRef, where('clientId', '==', targetClientId));
          const snapshot = await withSaveTimeout(
            getDocs(q),
            DUPLICATE_CHECK_TIMEOUT_MS,
            'Client log check timed out.'
          );
          fetchedClientDocs = snapshot.docs
            .map((d) => ({ id: d.id, ...(d.data() as any) }) as ServiceLog)
            .filter(
              (candidate) =>
                (candidate.clientId || '').trim() === targetClientId &&
                Boolean(candidate.id) &&
                !candidate.id!.startsWith('synth_log_') &&
                !candidate.id!.startsWith('offline_temp_log_') &&
                !candidate.id!.startsWith('temp_') &&
                /^[a-zA-Z0-9_\-.:@]{1,200}$/.test(candidate.id!)
            );

          if (!docIdToSave && fetchedClientDocs.length > 0) {
            const sameSlotDocs = fetchedClientDocs.filter((candidate) => {
              if (candidate.isSynthesized) return false;
              const effDate =
                normalizeServiceDateISO(getEffectiveServiceLogDate(candidate)) ||
                getEffectiveServiceLogDate(candidate);
              const origDate =
                normalizeServiceDateISO(candidate.originalDate) || candidate.originalDate;
              return (
                (canonicalEffectiveVisitDate && effDate === canonicalEffectiveVisitDate) ||
                (canonicalOriginalTargetDate && origDate === canonicalOriginalTargetDate)
              );
            });

            const existingCandidate = isNewLogForm
              ? sameSlotDocs.find((candidate) => isUncompletedScheduledServiceLog(candidate))
              : sameSlotDocs.find((candidate) => !isMarkedDoneServiceLog(candidate)) ||
                sameSlotDocs[0];

            if (existingCandidate?.id) {
              docIdToSave = existingCandidate.id;
              matchedExistingScheduledLog = existingCandidate;
            }
          }
        } catch {
          // If live check times out transiently, continue with offline/local duplicate check within 10s budget
        }
      }

      // Strictly enforce at most ONE saved service log per client per day (editing own log or completing scheduled slot allowed)
      if (logStatus === 'done' || logStatus === 'cancelled') {
        const dupCheck = await checkClientDailyLogDuplicate({
          clientId: targetClientId,
          clientName: checkClientName,
          targetDate: canonicalEffectiveVisitDate,
          excludeLogId: docIdToSave || existingOfflineQueueId,
          preFetchedCloudDocs: fetchedClientDocs,
          timeoutMs: DUPLICATE_CHECK_TIMEOUT_MS,
        });
        if (dupCheck.isDuplicate) {
          showAppToast(isAr ? dupCheck.messageAr : dupCheck.messageEn, 'error');
          setIsSaving(false);
          return;
        }
      }

      const preserveMatchedRescheduledSlot =
        !target.log &&
        matchedExistingScheduledLog &&
        (matchedExistingScheduledLog.status || '').toString().trim().toLowerCase() === 'rescheduled' &&
        normalizeServiceDateISO(matchedExistingScheduledLog.originalDate) &&
        normalizeServiceDateISO(matchedExistingScheduledLog.originalDate) !== canonicalEffectiveVisitDate
          ? normalizeServiceDateISO(matchedExistingScheduledLog.originalDate)
          : '';

      const existingSourceDoc = target.log || matchedExistingScheduledLog;
      const matchedClientObj = clients.find((c) => c.id === targetClientId);
      const matchedClientName = isNewLogForm
        ? matchedClientObj?.name || target.client.name || 'Client'
        : target.client.name || matchedClientObj?.name || 'Client';
      const safeOriginalDateRaw = (preserveMatchedRescheduledSlot || targetDateStr || getLocalDateStr()).trim();
      const safeOriginalDate =
        safeOriginalDateRaw.length >= 4 ? safeOriginalDateRaw.slice(0, 40) : getLocalDateStr();

      const logPayload: Omit<ServiceLog, 'id'> = {
        clientId: targetClientId,
        clientName: matchedClientName.trim().slice(0, 300) || 'Client',
        originalDate: safeOriginalDate,
        status: logStatus,
        comments: comments.trim().slice(0, 10000),
        updatedAt: new Date().toISOString().slice(0, 64),
      };

      const resolvedLocationName = (existingSourceDoc?.locationName || matchedClientObj?.location || target.client.location || '').trim().slice(0, 600);
      if (resolvedLocationName) {
        logPayload.locationName = resolvedLocationName;
      }

      const pickCoverImage = (mediaList: string[]) =>
        mediaList.find((m) => (m.startsWith('data:image/') || /^https?:\/\//i.test(m)) && m.length <= 900000) || '';

      if (logStatus === 'done') {
        const todayLocal = getLocalDateStr();
        const canonicalVisitDate = normalizeServiceDateISO(resolvedEffectiveVisitDate) || resolvedEffectiveVisitDate;
        const cappedBeforeMedia = beforeMedia.filter((m) => typeof m === 'string' && m.length <= 900000).slice(0, 30);
        const cappedAfterMedia = afterMedia.filter((m) => typeof m === 'string' && m.length <= 900000).slice(0, 30);
        const safeSignature =
          clientSignature && clientSignature.length > 380000
            ? ''
            : clientSignature;
        logPayload.timeIn = (timeIn || '').slice(0, 40);
        logPayload.timeOut = (timeOut || '').slice(0, 40);
        logPayload.beforeMedia = cappedBeforeMedia;
        logPayload.afterMedia = cappedAfterMedia;
        logPayload.beforeMediaMeta = buildAlignedMediaMeta(cappedBeforeMedia, beforeMediaMeta).slice(0, 30);
        logPayload.afterMediaMeta = buildAlignedMediaMeta(cappedAfterMedia, afterMediaMeta).slice(0, 30);
        logPayload.beforePicture = pickCoverImage(cappedBeforeMedia);
        logPayload.afterPicture = pickCoverImage(cappedAfterMedia);
        logPayload.isSigned = isSigned;
        if (isSigned) {
          logPayload.clientSigneeName = clientSigneeName.trim().slice(0, 200);
          logPayload.clientSignature = safeSignature;
          if (safeSignature) {
            if (target.log?.signedAt && normalizeServiceDateISO(target.log.signedAt) === canonicalVisitDate) {
              logPayload.signedAt = target.log.signedAt.slice(0, 64);
            } else if (canonicalVisitDate && canonicalVisitDate !== todayLocal) {
              const sigTime = (timeOut || timeIn || '12:00').slice(0, 5);
              logPayload.signedAt = `${canonicalVisitDate}T${sigTime}:00`.slice(0, 64);
            } else {
              logPayload.signedAt = new Date().toISOString().slice(0, 64);
            }
          } else {
            logPayload.signedAt = '';
          }
          logPayload.unsignedReasonCategory = '';
          logPayload.unsignedReasonDetails = '';
        } else {
          logPayload.clientSigneeName = '';
          logPayload.clientSignature = '';
          logPayload.signedAt = '';
          logPayload.unsignedReasonCategory = (unsignedReasonCategory || '').trim().slice(0, 300);
          logPayload.unsignedReasonDetails = unsignedReasonDetails.trim().slice(0, 2000);
        }
      } else if (logStatus === 'rescheduled') {
        logPayload.rescheduledDate = (normalizeServiceDateISO(rescheduledDate) || rescheduledDate || '').slice(0, 40);
      }
      if (logStatus !== 'rescheduled') {
        if (keepRescheduledShift) {
          logPayload.rescheduledDate = (
            normalizeServiceDateISO(target.log?.rescheduledDate || target.currentDateStr) ||
            target.log?.rescheduledDate ||
            target.currentDateStr ||
            ''
          ).slice(0, 40);
        } else if (preserveMatchedRescheduledSlot) {
          logPayload.rescheduledDate = (canonicalEffectiveVisitDate || '').slice(0, 40);
        } else {
          logPayload.rescheduledDate = '';
        }
      }

      const allowedSeverities: Array<'low' | 'medium' | 'high' | 'critical'> = ['low', 'medium', 'high', 'critical'];
      const safeSeverity = allowedSeverities.includes(issueSeverity) ? issueSeverity : 'medium';

      logPayload.hasIssue = hasIssue;
      if (hasIssue) {
        const cappedDamageMedia = damageMedia.filter((m) => typeof m === 'string' && m.length <= 900000).slice(0, 30);
        logPayload.issueTypes = (issueTypes.length > 0 ? issueTypes : ['BLOCKAGE ON GREASE TRAP']).slice(0, 20);
        logPayload.issueSeverity = safeSeverity;
        logPayload.issueDetails = issueDetails.trim().slice(0, 5000);
        logPayload.notifyManagement = notifyManagement;
        logPayload.notifyClient = notifyClient;
        logPayload.damagePhotos = cappedDamageMedia;
        logPayload.damageMediaMeta = buildAlignedMediaMeta(cappedDamageMedia, damageMediaMeta).slice(0, 30);
      } else {
        logPayload.hasIssue = false;
        logPayload.issueTypes = [];
        logPayload.issueSeverity = 'low';
        logPayload.issueDetails = '';
        logPayload.notifyManagement = false;
        logPayload.notifyClient = false;
        logPayload.damagePhotos = [];
        logPayload.damageMediaMeta = [];
      }

      if (existingSourceDoc?.serviceRequestId) {
        logPayload.serviceRequestId = String(existingSourceDoc.serviceRequestId).trim().slice(0, 150);
      }
      if (existingSourceDoc?.assignedVehicleId) {
        logPayload.assignedVehicleId = String(existingSourceDoc.assignedVehicleId).trim().slice(0, 150);
      }
      if (existingSourceDoc?.assignedVehiclePlate) {
        logPayload.assignedVehiclePlate = String(existingSourceDoc.assignedVehiclePlate).trim().slice(0, 80);
      }
      if (existingSourceDoc?.assignedDriverName) {
        logPayload.assignedDriverName = String(existingSourceDoc.assignedDriverName).trim().slice(0, 200);
      }

      // Enforce Firestore 1 MB document safety budget (< 820 KB UTF-8 JSON size) and strip undefined fields
      if (logStatus === 'done') {
        const textEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
        const estimateSize = (obj: any) => {
          const json = JSON.stringify(obj);
          return textEncoder ? textEncoder.encode(json).length : json.length;
        };

        if (estimateSize(stripUndefinedDeep(logPayload)) > 720 * 1024) {
          logPayload.beforeMedia = await Promise.all(
            (logPayload.beforeMedia || []).map((m) =>
              m.startsWith('data:image/') ? compressImage(m, 640, 0.42) : Promise.resolve(m)
            )
          );
          logPayload.afterMedia = await Promise.all(
            (logPayload.afterMedia || []).map((m) =>
              m.startsWith('data:image/') ? compressImage(m, 640, 0.42) : Promise.resolve(m)
            )
          );
          logPayload.damagePhotos = await Promise.all(
            (logPayload.damagePhotos || []).map((m) =>
              m.startsWith('data:image/') ? compressImage(m, 640, 0.42) : Promise.resolve(m)
            )
          );
          logPayload.beforePicture = pickCoverImage(logPayload.beforeMedia);
          logPayload.afterPicture = pickCoverImage(logPayload.afterMedia);
        }
        if (estimateSize(stripUndefinedDeep(logPayload)) > 780 * 1024) {
          logPayload.beforeMedia = await Promise.all(
            (logPayload.beforeMedia || []).map((m) =>
              m.startsWith('data:image/') ? compressImage(m, 480, 0.34) : Promise.resolve(m)
            )
          );
          logPayload.afterMedia = await Promise.all(
            (logPayload.afterMedia || []).map((m) =>
              m.startsWith('data:image/') ? compressImage(m, 480, 0.34) : Promise.resolve(m)
            )
          );
          logPayload.damagePhotos = await Promise.all(
            (logPayload.damagePhotos || []).map((m) =>
              m.startsWith('data:image/') ? compressImage(m, 480, 0.34) : Promise.resolve(m)
            )
          );
          logPayload.beforePicture = pickCoverImage(logPayload.beforeMedia);
          logPayload.afterPicture = pickCoverImage(logPayload.afterMedia);
        }
        if (estimateSize(stripUndefinedDeep(logPayload)) > 820 * 1024) {
          logPayload.beforeMedia = await Promise.all(
            (logPayload.beforeMedia || []).map((m) =>
              m.startsWith('data:image/') ? compressImage(m, 360, 0.28) : Promise.resolve(m)
            )
          );
          logPayload.afterMedia = await Promise.all(
            (logPayload.afterMedia || []).map((m) =>
              m.startsWith('data:image/') ? compressImage(m, 360, 0.28) : Promise.resolve(m)
            )
          );
          logPayload.damagePhotos = await Promise.all(
            (logPayload.damagePhotos || []).map((m) =>
              m.startsWith('data:image/') ? compressImage(m, 360, 0.28) : Promise.resolve(m)
            )
          );
          logPayload.beforePicture = pickCoverImage(logPayload.beforeMedia);
          logPayload.afterPicture = pickCoverImage(logPayload.afterMedia);
        }
        // Avoid duplicating the first base64 image in beforePicture/afterPicture if media arrays already hold it and budget is tight
        if (estimateSize(stripUndefinedDeep(logPayload)) > 820 * 1024) {
          if (logPayload.beforeMedia && logPayload.beforeMedia.length > 0) logPayload.beforePicture = '';
          if (logPayload.afterMedia && logPayload.afterMedia.length > 0) logPayload.afterPicture = '';
        }
        if (estimateSize(stripUndefinedDeep(logPayload)) > 880 * 1024) {
          showAppToast(
            isAr
              ? 'حجم الصور/الفيديو يتجاوز الحد الأقصى لسجل واحد (1 ميجابايت). يرجى تقليل عدد الملفات.'
              : 'Uploaded photos/videos exceed Firestore 1 MB per-visit limit. Please remove a photo or video and save again.',
            'warning'
          );
          setIsSaving(false);
          return;
        }
      }

      cleanPayload = stripUndefinedDeep(logPayload);

      const currentlyOnline = isAppOnlineNow();

      if (!currentlyOnline) {
        const queued = getQueuedServiceLogs();
        const queuedLogItem: QueuedServiceLog = {
          id: existingOfflineQueueId || `offline_temp_log_${Date.now()}`,
          docIdToSave,
          logPayload: cleanPayload as any,
        };
        const withoutExisting = existingOfflineQueueId
          ? queued.filter((q) => q.id !== existingOfflineQueueId)
          : queued;
        saveQueuedServiceLogs([...withoutExisting, queuedLogItem]);
        showAppToast(
          isAr
            ? 'تم حفظ تقرير الخدمة محلياً لأنك غير متصل بالإنترنت. ستتم المزامنة تلقائياً فور عودة الاتصال.'
            : 'Visit saved offline. It will automatically sync once connection returns.',
          'info'
        );
        onClose();
        onSaveSuccess?.({ clientId: targetClientId, dateStr: targetDateStr, status: logStatus, openNextStop });
        return;
      }

      // Persist service_logs cleanly with strict <=6.5s timeout so total save stays under 10s
      let savedLogId = docIdToSave || '';
      if (docIdToSave) {
        await withSaveTimeout(
          strictSetDocToCloud(doc(db, 'service_logs', docIdToSave), cleanPayload as any),
          FIRESTORE_WRITE_TIMEOUT_MS,
          'Saving service log timed out. Queuing offline instead.'
        );
      } else {
        const createdRef = await withSaveTimeout(
          strictAddDocToCloud(serviceLogsRef, cleanPayload),
          FIRESTORE_WRITE_TIMEOUT_MS,
          'Saving service log timed out. Queuing offline instead.'
        );
        savedLogId = createdRef.id;
      }

      if (existingOfflineQueueId) {
        saveQueuedServiceLogs(getQueuedServiceLogs().filter((q) => q.id !== existingOfflineQueueId));
      }

      // Fire non-critical follow-up updates asynchronously so save finishes immediately
      if (logStatus === 'done' && targetClientId) {
        const targetClient = clients.find((c) => c.id === targetClientId);
        if (targetClient) {
          const executedDateStr = cleanPayload.rescheduledDate || targetDateStr;
          const currentMostRecent = targetClient.mostRecentVisit || '';
          if (executedDateStr && (!currentMostRecent || executedDateStr > currentMostRecent)) {
            void strictUpdateDocToCloud(doc(db, 'clients', targetClientId), {
              mostRecentVisit: executedDateStr,
            }).catch((clientMetaErr) => {
              console.warn('Could not update client mostRecentVisit after saving service log:', clientMetaErr);
            });
          }
        }
      }

      const linkedServiceReqId = existingSourceDoc?.serviceRequestId || target?.serviceRequestId;
      if (linkedServiceReqId && (logStatus === 'done' || logStatus === 'cancelled')) {
        const nowIso = new Date().toISOString();
        void strictUpdateDocToCloud(doc(db, 'service_requests', linkedServiceReqId), {
          status: logStatus === 'done' ? 'completed' : 'cancelled',
          linkedServiceLogId: savedLogId,
          ...(logStatus === 'done' ? { completedAt: nowIso } : {}),
          updatedAt: nowIso,
        }).catch((syncErr) => {
          console.warn('Could not sync linked service request status:', syncErr);
        });
      }

      void recordStaffAction(
        currentUser,
        logStatus === 'rescheduled'
          ? 'Rescheduled Visit Date'
          : docIdToSave
            ? 'Updated Service Log'
            : 'Saved Service Log',
        `${cleanPayload.clientName} (${cleanPayload.rescheduledDate || targetDateStr})`,
        logStatus === 'rescheduled' ? 'service_reschedule' : 'service_log_save'
      );

      showAppToast(
        logStatus === 'rescheduled'
          ? isAr
            ? 'تمت إعادة جدولة الموعد وتحديث الجدول (لن يظهر في السجل أو الأرشيف حتى يتم توثيق الزيارة).'
            : 'Visit rescheduled on schedule (will not appear in History or Archive until saved and logged).'
          : isAr
            ? 'تم حفظ سجل الزيارة بنجاح!'
            : 'Visit record saved!',
        'success'
      );
      setIsSaving(false);
      onClose();
      onSaveSuccess?.({ clientId: targetClientId, dateStr: targetDateStr, status: logStatus, openNextStop });
    } catch (err: any) {
      const classified = classifyFirestoreError(err);
      const isTransientOffline =
        err?.code === 'deadline-exceeded' ||
        classified.category === 'network' ||
        classified.category === 'quota' ||
        !isAppOnlineNow();

      if (cleanPayload && isTransientOffline) {
        console.warn('Network/Firestore unavailable saving service log, queuing offline:', err);
        try {
          const queued = getQueuedServiceLogs();
          const withoutExisting = existingOfflineQueueId
            ? queued.filter((q) => q.id !== existingOfflineQueueId)
            : queued;
          saveQueuedServiceLogs([
            ...withoutExisting,
            {
              id: existingOfflineQueueId || `offline_temp_log_${Date.now()}`,
              docIdToSave,
              logPayload: cleanPayload as any,
            },
          ]);
          showAppToast(
            isAr
              ? 'تم حفظ الزيارة محلياً لضعف الشبكة. ستتم المزامنة تلقائياً!'
              : 'Saved to offline queue due to weak network. Auto-sync will retry automatically.',
            'warning'
          );
          onClose();
          onSaveSuccess?.({ clientId: targetClientId, dateStr: targetDateStr, status: logStatus, openNextStop });
        } catch {
          showAppToast(isAr ? 'فشل حفظ سجل الزيارة.' : 'Failed to save service log.', 'error');
        }
      } else {
        console.error('Firestore rejected service log write:', err);
        showAppToast(
          isAr
            ? `تعذر حفظ سجل الزيارة في السحابة (${classified.code || 'خطأ'}). يرجى التحقق من البيانات والمحاولة مرة أخرى.`
            : `Failed to save visit to cloud (${classified.code || 'error'}). Please check inputs or photo sizes and try again.`,
          'error'
        );
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteLog = async () => {
    if (!target || !target.log?.id) return;
    const docIdToDelete = target.log.id;
    const targetLog = target.log;
    const targetClientName = target.client?.name || 'Client';
    const actor: UserProfile = currentUser || {
      id: 'calendar_usr',
      name: 'Schedule Operations',
      email: '',
      role: (userRole as any) || 'owner',
      avatarColor: 'bg-indigo-600',
    };

    const confirmed = await requestPasswordDeletion({
      currentUser: actor,
      actionType: 'SERVICE_LOG_DELETE',
      entityType: 'service_log',
      entityId: docIdToDelete,
      entityLabel: `${targetClientName} — ${targetLog.rescheduledDate || targetLog.originalDate || target.currentDateStr}`,
      changeSummary: `Deleted service schedule / log (${targetLog.status}) for ${targetClientName} on ${targetLog.rescheduledDate || targetLog.originalDate || target.currentDateStr}`,
      beforeSnapshot: targetLog,
    });
    if (!confirmed) {
      markSaveActionFailure();
      return;
    }

    setIsDeleting(true);
    try {
      if (docIdToDelete.startsWith('offline_temp_log_')) {
        const remaining = getQueuedServiceLogs().filter((item) => item.id !== docIdToDelete);
        saveQueuedServiceLogs(remaining);
      } else {
        await deleteDoc(doc(db, 'service_logs', docIdToDelete));
      }

      if (targetLog.serviceRequestId) {
        try {
          await updateDoc(doc(db, 'service_requests', targetLog.serviceRequestId), {
            status: 'cancelled',
            updatedAt: new Date().toISOString(),
          });
        } catch (syncErr) {
          console.warn('Could not sync deleted log to service_requests:', syncErr);
        }
      }

      showAppToast(isAr ? 'تم حذف سجل الخدمة.' : 'Service log deleted.', 'success');
      setIsDeleting(false);
      await new Promise((r) => setTimeout(r, 620));
      setShowDeleteConfirm(false);
      onClose();
      onDeleted?.(docIdToDelete);
    } catch (err) {
      console.error('Error deleting service log:', err);
      showAppToast(isAr ? 'فشل حذف سجل الخدمة.' : 'Failed to delete service log.', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  if (!isOpen || !target) return null;

  const showStep1 = activeStep === 'step1' || activeStep === 'all';
  const showStep2 = activeStep === 'step2' || activeStep === 'all';
  const showStep3 = activeStep === 'step3' || activeStep === 'all';

  const step1Complete =
    logStatus !== 'done' || (Boolean(timeIn) && Boolean(timeOut) && (beforeMedia.length > 0 || afterMedia.length > 0));
  const step2Complete = logStatus !== 'done' || (isSigned ? Boolean(clientSigneeName.trim() && clientSignature) : Boolean(unsignedReasonCategory));
  const step3Complete = Boolean(comments.trim() || hasIssue);

  return (
    <>
      <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-slate-900/70 backdrop-blur-sm sm:p-4 animate-fade-in">
        <div
          className="bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl w-full max-w-xl shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800 flex flex-col max-h-[94vh] sm:max-h-[90vh]"
          dir={isAr ? 'rtl' : 'ltr'}
        >
          {/* Compact Modal Header */}
          <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between shrink-0 border-b border-slate-800">
            <div className="min-w-0 pr-2">
              <div className="flex items-center gap-2 text-[11px] font-semibold text-indigo-300">
                <span>{isAr ? 'توثيق الزيارة الميدانية' : 'Field Visit Log'}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-slate-300">
                  {formatDateTimeDDMMYYYY(isNewLogForm ? newLogDate : visitDate, timeIn)}
                </span>
              </div>
              <p className="text-sm font-bold text-white truncate mt-0.5">
                {isNewLogForm
                  ? isAr
                    ? 'إضافة سجل زيارة جديد'
                    : 'New Visit Record'
                  : `${isAr && target.client.nameAr ? target.client.nameAr : target.client.name}${
                      target.client.branchName ? ` — ${target.client.branchName}` : ''
                    }`}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="text-slate-400 hover:text-white transition p-2 hover:bg-white/10 rounded-xl cursor-pointer shrink-0"
              aria-label="Close modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* 3-Step Quick Stepper Bar */}
          <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-1.5 shrink-0 overflow-x-auto">
            <div className="flex items-center gap-1 flex-1 min-w-0">
              <button
                type="button"
                onClick={() => setActiveStep('step1')}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition whitespace-nowrap shrink-0 cursor-pointer ${
                  activeStep === 'step1'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span className="font-mono tabular-nums">1.</span>
                <span>{isAr ? 'الوقت والصور' : 'Timing & Photos'}</span>
                {step1Complete && activeStep !== 'step1' && <Check className="w-3 h-3 text-emerald-500" />}
              </button>

              {logStatus === 'done' && (
                <button
                  type="button"
                  onClick={() => setActiveStep('step2')}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition whitespace-nowrap shrink-0 cursor-pointer ${
                    activeStep === 'step2'
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="font-mono tabular-nums">2.</span>
                  <span>{isAr ? 'التوقيع' : 'Signature'}</span>
                  {step2Complete && activeStep !== 'step2' && <Check className="w-3 h-3 text-emerald-500" />}
                </button>
              )}

              <button
                type="button"
                onClick={() => setActiveStep('step3')}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition whitespace-nowrap shrink-0 cursor-pointer ${
                  activeStep === 'step3'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span className="font-mono tabular-nums">{logStatus === 'done' ? '3.' : '2.'}</span>
                <span>{isAr ? 'أعطال وملاحظات' : 'Issues & Notes'}</span>
                {step3Complete && activeStep !== 'step3' && <Check className="w-3 h-3 text-emerald-500" />}
              </button>
            </div>

            <button
              type="button"
              onClick={() => setActiveStep(activeStep === 'all' ? 'step1' : 'all')}
              className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold transition whitespace-nowrap shrink-0 cursor-pointer border flex items-center gap-1 ${
                activeStep === 'all'
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title={isAr ? 'عرض جميع الأقسام في صفحة واحدة' : 'View all sections in one scroll'}
            >
              <Layers className="w-3 h-3" />
              <span>{activeStep === 'all' ? (isAr ? 'عرض متدرج' : 'Steps') : isAr ? 'عرض الكل' : 'All'}</span>
            </button>
          </div>

          {/* Scrollable Body + Sticky Footer Form */}
          <form onSubmit={handleSaveLog} className="flex flex-col flex-1 min-h-0">
            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              {isNewLogForm && (
                <div className="space-y-3 p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-2xl">
                  <h5 className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <User className="w-4 h-4 text-slate-400" />
                    <span>{isAr ? 'العميل وتاريخ الزيارة' : 'Target Client & Visit Date'}</span>
                  </h5>
                  <div className="grid grid-cols-1 gap-3">
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                        {isAr ? 'اختر العميل' : 'Select Client'}
                      </label>
                      <SearchableClientSelect
                        clients={clients}
                        value={newLogClientId}
                        onChange={(cid) => setNewLogClientId(cid)}
                        placeholder={isAr ? 'اكتب للبحث أو اختر عميلاً...' : 'Type to search or select client...'}
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                        {isAr ? 'تاريخ الزيارة' : 'Visit Date'}
                      </label>
                      <input
                        type="date"
                        value={newLogDate}
                        onChange={(e) => setNewLogDate(e.target.value)}
                        className="w-full px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-slate-100"
                        required
                      />
                    </div>
                  </div>
                </div>
              )}

              {target.log?.status === 'done' && onOpenJobCard && (
                <button
                  type="button"
                  onClick={() => onOpenJobCard(target)}
                  className="w-full py-2.5 px-4 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 border border-indigo-200 dark:border-indigo-800 cursor-pointer"
                >
                  <FileText className="w-4 h-4" />
                  <span>{isAr ? 'عرض وتصدير بطاقة العمل الرسمية' : 'View & Export Official Job Card'}</span>
                </button>
              )}

              {isReadOnly && (
                <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 p-3.5 rounded-xl flex items-start gap-2.5 text-xs">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold block">{isAr ? 'وضع القراءة فقط' : 'Read-Only View'}</span>
                    <p className="text-[11px] mt-0.5 opacity-90">
                      {isAr
                        ? 'تسجيل الزيارات الميدانية مخصص للفنيين والمدراء.'
                        : 'Logging field visits is limited to technicians and operations managers.'}
                    </p>
                  </div>
                </div>
              )}

              <fieldset disabled={isReadOnly} className="space-y-4">
                {/* STEP 1: STATUS, TIMINGS, MEDIA */}
                {showStep1 && (
                  <div className="space-y-4 animate-fade-in">
                    {!isNewLogForm && logStatus !== 'rescheduled' && (
                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                          {isAr ? 'تاريخ الزيارة / الخدمة الفعلي' : 'Service / Visit Date'}
                        </label>
                        <input
                          type="date"
                          value={visitDate}
                          onChange={(e) => setVisitDate(e.target.value)}
                          className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-800 dark:text-slate-100"
                          required
                        />
                      </div>
                    )}

                    {/* Status 3-way selector */}
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        {isAr ? 'حالة الزيارة' : 'Visit Status'}
                      </label>
                      <div className="grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={() => setLogStatus('done')}
                          className={`py-2.5 rounded-xl text-xs font-bold flex flex-col items-center justify-center gap-1 transition border cursor-pointer ${
                            logStatus === 'done'
                              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-500 ring-1 ring-emerald-500'
                              : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-700'
                          }`}
                        >
                          <CheckCircle className="w-4 h-4" />
                          <span>{isAr ? 'مكتمل' : 'Done'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setLogStatus('cancelled')}
                          className={`py-2.5 rounded-xl text-xs font-bold flex flex-col items-center justify-center gap-1 transition border cursor-pointer ${
                            logStatus === 'cancelled'
                              ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-500 ring-1 ring-rose-500'
                              : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-700'
                          }`}
                        >
                          <XCircle className="w-4 h-4" />
                          <span>{isAr ? 'ملغي' : 'Cancel'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setLogStatus('rescheduled')}
                          className={`py-2.5 rounded-xl text-xs font-bold flex flex-col items-center justify-center gap-1 transition border cursor-pointer ${
                            logStatus === 'rescheduled'
                              ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-500 ring-1 ring-indigo-500'
                              : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-700'
                          }`}
                        >
                          <RefreshCw className="w-4 h-4" />
                          <span>{isAr ? 'إعادة جدولة' : 'Reschedule'}</span>
                        </button>
                      </div>
                    </div>

                    {logStatus === 'rescheduled' && (
                      <div className="space-y-2 pt-1 animate-fade-in">
                        <label className="block text-xs font-bold text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5">
                          <Calendar className="w-4 h-4" />
                          <span>{isAr ? 'التاريخ الجديد للخدمة' : 'New Rescheduled Date'}</span>
                        </label>
                        <input
                          type="date"
                          value={rescheduledDate}
                          onChange={(e) => setRescheduledDate(e.target.value)}
                          className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-white"
                          required
                        />
                      </div>
                    )}

                    {logStatus === 'done' && (
                      <div className="space-y-4">
                        {/* Time In / Time Out with 1-tap Now buttons */}
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <div className="flex items-center justify-between mb-1">
                              <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                                {isAr ? 'وقت الدخول' : 'Time In'}
                              </label>
                              <button
                                type="button"
                                onClick={() => setTimeIn(getCurrentHHMM())}
                                className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                              >
                                {isAr ? 'الآن' : 'Now'}
                              </button>
                            </div>
                            <input
                              type="time"
                              value={timeIn}
                              onChange={(e) => setTimeIn(e.target.value)}
                              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-800 dark:text-white"
                              required
                            />
                          </div>
                          <div>
                            <div className="flex items-center justify-between mb-1">
                              <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                                {isAr ? 'وقت الخروج' : 'Time Out'}
                              </label>
                              <button
                                type="button"
                                onClick={() => setTimeOut(getCurrentHHMM())}
                                className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                              >
                                {isAr ? 'الآن' : 'Now'}
                              </button>
                            </div>
                            <input
                              type="time"
                              value={timeOut}
                              onChange={(e) => setTimeOut(e.target.value)}
                              className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-800 dark:text-white"
                              required
                            />
                          </div>
                        </div>

                        {/* Photo Snapped Timestamps Banner */}
                        {(beforeMediaMeta.length > 0 || afterMediaMeta.length > 0) && (
                          <div className="p-3 bg-indigo-50/90 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 rounded-xl space-y-2 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-indigo-950 dark:text-indigo-200 flex items-center gap-1.5 text-[11px]">
                                <Clock className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                                <span>{isAr ? 'أوقات التقاط الصور:' : 'Detected Photo Times:'}</span>
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  if (beforeMediaMeta[0]?.time24) setTimeIn(beforeMediaMeta[0].time24);
                                  if (afterMediaMeta[0]?.time24) setTimeOut(afterMediaMeta[0].time24);
                                }}
                                className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold text-[10px] transition cursor-pointer shrink-0"
                              >
                                {isAr ? 'تطبيق الكل' : 'Apply All'}
                              </button>
                            </div>
                            <div className="flex flex-wrap gap-1.5 text-[11px]">
                              {beforeMediaMeta.map((meta, idx) => (
                                <button
                                  key={`bm-${idx}`}
                                  type="button"
                                  onClick={() => meta.time24 && setTimeIn(meta.time24)}
                                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 text-slate-700 dark:text-slate-200 font-mono text-[10px] hover:border-indigo-500 cursor-pointer"
                                  title={isAr ? 'تعيين كوقت دخول' : 'Set as Time In'}
                                >
                                  B#{idx + 1}: <strong>{meta.time24}</strong>
                                </button>
                              ))}
                              {afterMediaMeta.map((meta, idx) => (
                                <button
                                  key={`am-${idx}`}
                                  type="button"
                                  onClick={() => meta.time24 && setTimeOut(meta.time24)}
                                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 text-slate-700 dark:text-slate-200 font-mono text-[10px] hover:border-emerald-500 cursor-pointer"
                                  title={isAr ? 'تعيين كوقت خروج' : 'Set as Time Out'}
                                >
                                  A#{idx + 1}: <strong>{meta.time24}</strong>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Proof of Service Photos/Videos */}
                        <div className="space-y-3 p-3.5 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-700 pb-2">
                            <p className="text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                              <Camera className="w-4 h-4 text-slate-400" />
                              <span>{isAr ? 'صور إثبات الخدمة (قبل وبعد)' : 'Before & After Proof Media'}</span>
                            </p>
                            <span className="text-[11px] font-mono font-bold text-slate-500 dark:text-slate-400">
                              {clientTrapCount} {isAr ? (clientTrapCount === 1 ? 'مصيدة' : 'مصائد') : clientTrapCount === 1 ? 'Trap' : 'Traps'}
                            </span>
                          </div>

                          {clientTrapCount > 1 && (
                            <div className="p-2.5 bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl space-y-1.5">
                              <span className="block text-[10px] font-bold text-amber-900 dark:text-amber-300">
                                {isAr ? 'تغطية المصائد:' : 'Trap Coverage:'}
                              </span>
                              <div className="flex flex-wrap gap-1.5">
                                {trapIndices.map((tNum) => {
                                  const hasBefore = beforeMediaMeta.some((m) => m.trapNumber === tNum);
                                  const hasAfter = afterMediaMeta.some((m) => m.trapNumber === tNum);
                                  return (
                                    <div
                                      key={tNum}
                                      className={`px-2 py-1 rounded-lg border text-[10px] font-bold font-mono flex items-center gap-1.5 ${
                                        hasBefore && hasAfter
                                          ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                          : 'bg-white dark:bg-slate-900 border-amber-200 dark:border-amber-800 text-slate-700 dark:text-slate-200'
                                      }`}
                                    >
                                      <span>{getTrapDisplayLabel(activeClientForLog, tNum, isAr)}</span>
                                      <span className={hasBefore ? 'text-amber-600' : 'text-slate-300'}>{hasBefore ? '✓B' : '○B'}</span>
                                      <span className={hasAfter ? 'text-emerald-600' : 'text-slate-300'}>{hasAfter ? '✓A' : '○A'}</span>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {/* Before */}
                            <div className="space-y-2">
                              <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300">
                                <span>{isAr ? `قبل التنظيف (${beforeMedia.length})` : `Before (${beforeMedia.length})`}</span>
                                {clientTrapCount > 1 && <span className="font-mono text-amber-600">#{selectedBeforeTrap}</span>}
                              </div>
                              {clientTrapCount > 1 && (
                                <div className="flex flex-wrap gap-1">
                                  {trapIndices.map((tNum) => (
                                    <button
                                      key={tNum}
                                      type="button"
                                      onClick={() => setSelectedBeforeTrap(tNum)}
                                      className={`px-2 py-1 rounded-lg text-[10px] font-bold font-mono cursor-pointer ${
                                        selectedBeforeTrap === tNum ? 'bg-amber-600 text-white' : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                                      }`}
                                    >
                                      #{tNum}
                                    </button>
                                  ))}
                                </div>
                              )}
                              <div className="grid grid-cols-2 gap-2">
                                {beforeMedia.map((media, idx) => {
                                  const assignedTrap = beforeMediaMeta[idx]?.trapNumber || 1;
                                  return (
                                    <div key={idx} className="relative aspect-video w-full border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden bg-slate-950">
                                      {isVideoUrl(media) ? (
                                        <video src={media} controls className="w-full h-full object-cover" />
                                      ) : (
                                        <img
                                          src={media}
                                          alt={`Before ${idx + 1}`}
                                          onClick={() => setPhotoInspectorModal({ isOpen: true, photoUrl: media, caption: `Before #${idx + 1}` })}
                                          className="w-full h-full object-cover cursor-pointer"
                                          referrerPolicy="no-referrer"
                                        />
                                      )}
                                      {clientTrapCount > 1 && (
                                        <select
                                          value={assignedTrap}
                                          onChange={(e) => updateMediaTrapTag('before', idx, Number(e.target.value) || 1)}
                                          className="absolute top-1 left-1 bg-amber-600 text-white font-mono text-[9px] font-bold px-1 py-0.5 rounded z-10 cursor-pointer"
                                        >
                                          {trapIndices.map((tNum) => (
                                            <option key={tNum} value={tNum} className="bg-slate-900 text-white">
                                              #{tNum}
                                            </option>
                                          ))}
                                        </select>
                                      )}
                                      {beforeMediaMeta[idx]?.time24 && (
                                        <span className="absolute bottom-1 left-1 bg-black/75 text-white text-[9px] font-mono px-1.5 py-0.5 rounded">
                                          {beforeMediaMeta[idx].time24}
                                        </span>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setBeforeMedia(beforeMedia.filter((_, i) => i !== idx));
                                          setBeforeMediaMeta(buildAlignedMediaMeta(beforeMedia, beforeMediaMeta).filter((_, i) => i !== idx));
                                        }}
                                        className="absolute top-1 right-1 p-1 bg-black/70 hover:bg-rose-600 rounded-full text-white cursor-pointer z-10"
                                      >
                                        <X className="w-3 h-3" />
                                      </button>
                                    </div>
                                  );
                                })}
                                <div className="border-2 border-dashed border-slate-300 dark:border-slate-600 rounded-lg p-1.5 bg-white dark:bg-slate-900 flex items-center justify-center gap-1.5 aspect-video">
                                  <label className="flex-1 h-full rounded-md hover:bg-amber-50 dark:hover:bg-amber-950/40 flex flex-col items-center justify-center text-center transition cursor-pointer px-1">
                                    <Upload className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                                    <span className="text-[10px] font-bold text-slate-700 dark:text-slate-200 mt-0.5 leading-tight">
                                      {isAr ? 'المعرض' : 'Gallery'}
                                    </span>
                                    <input
                                      type="file"
                                      accept="image/*,video/*"
                                      multiple
                                      onChange={(e) => handleMediaUpload(e, 'before')}
                                      className="hidden"
                                    />
                                  </label>
                                  <div className="w-px h-2/3 bg-slate-200 dark:bg-slate-700" />
                                  <label className="flex-1 h-full rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 flex flex-col items-center justify-center text-center transition cursor-pointer px-1">
                                    <Camera className="w-4 h-4 text-slate-500 dark:text-slate-300" />
                                    <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300 mt-0.5 leading-tight">
                                      {isAr ? 'كاميرا' : 'Camera'}
                                    </span>
                                    <input
                                      type="file"
                                      accept="image/*,video/*"
                                      capture="environment"
                                      multiple
                                      onChange={(e) => handleMediaUpload(e, 'before')}
                                      className="hidden"
                                    />
                                  </label>
                                </div>
                              </div>
                            </div>

                            {/* After */}
                            <div className="space-y-2">
                              <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300">
                                <span>{isAr ? `بعد التنظيف (${afterMedia.length})` : `After (${afterMedia.length})`}</span>
                                {clientTrapCount > 1 && <span className="font-mono text-emerald-600">#{selectedAfterTrap}</span>}
                              </div>
                              {clientTrapCount > 1 && (
                                <div className="flex flex-wrap gap-1">
                                  {trapIndices.map((tNum) => (
                                    <button
                                      key={tNum}
                                      type="button"
                                      onClick={() => setSelectedAfterTrap(tNum)}
                                      className={`px-2 py-1 rounded-lg text-[10px] font-bold font-mono cursor-pointer ${
                                        selectedAfterTrap === tNum ? 'bg-emerald-600 text-white' : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                                      }`}
                                    >
                                      #{tNum}
                                    </button>
                                  ))}
                                </div>
                              )}
                              <div className="grid grid-cols-2 gap-2">
                                {afterMedia.map((media, idx) => {
                                  const assignedTrap = afterMediaMeta[idx]?.trapNumber || 1;
                                  return (
                                    <div key={idx} className="relative aspect-video w-full border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden bg-slate-950">
                                      {isVideoUrl(media) ? (
                                        <video src={media} controls className="w-full h-full object-cover" />
                                      ) : (
                                        <img
                                          src={media}
                                          alt={`After ${idx + 1}`}
                                          onClick={() => setPhotoInspectorModal({ isOpen: true, photoUrl: media, caption: `After #${idx + 1}` })}
                                          className="w-full h-full object-cover cursor-pointer"
                                          referrerPolicy="no-referrer"
                                        />
                                      )}
                                      {clientTrapCount > 1 && (
                                        <select
                                          value={assignedTrap}
                                          onChange={(e) => updateMediaTrapTag('after', idx, Number(e.target.value) || 1)}
                                          className="absolute top-1 left-1 bg-emerald-600 text-white font-mono text-[9px] font-bold px-1 py-0.5 rounded z-10 cursor-pointer"
                                        >
                                          {trapIndices.map((tNum) => (
                                            <option key={tNum} value={tNum} className="bg-slate-900 text-white">
                                              #{tNum}
                                            </option>
                                          ))}
                                        </select>
                                      )}
                                      {afterMediaMeta[idx]?.time24 && (
                                        <span className="absolute bottom-1 left-1 bg-black/75 text-white text-[9px] font-mono px-1.5 py-0.5 rounded">
                                          {afterMediaMeta[idx].time24}
                                        </span>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setAfterMedia(afterMedia.filter((_, i) => i !== idx));
                                          setAfterMediaMeta(buildAlignedMediaMeta(afterMedia, afterMediaMeta).filter((_, i) => i !== idx));
                                        }}
                                        className="absolute top-1 right-1 p-1 bg-black/70 hover:bg-rose-600 rounded-full text-white cursor-pointer z-10"
                                      >
                                        <X className="w-3 h-3" />
                                      </button>
                                    </div>
                                  );
                                })}
                                <div className="border-2 border-dashed border-slate-300 dark:border-slate-600 rounded-lg p-1.5 bg-white dark:bg-slate-900 flex items-center justify-center gap-1.5 aspect-video">
                                  <label className="flex-1 h-full rounded-md hover:bg-emerald-50 dark:hover:bg-emerald-950/40 flex flex-col items-center justify-center text-center transition cursor-pointer px-1">
                                    <Upload className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                                    <span className="text-[10px] font-bold text-slate-700 dark:text-slate-200 mt-0.5 leading-tight">
                                      {isAr ? 'المعرض' : 'Gallery'}
                                    </span>
                                    <input
                                      type="file"
                                      accept="image/*,video/*"
                                      multiple
                                      onChange={(e) => handleMediaUpload(e, 'after')}
                                      className="hidden"
                                    />
                                  </label>
                                  <div className="w-px h-2/3 bg-slate-200 dark:bg-slate-700" />
                                  <label className="flex-1 h-full rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 flex flex-col items-center justify-center text-center transition cursor-pointer px-1">
                                    <Camera className="w-4 h-4 text-slate-500 dark:text-slate-300" />
                                    <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300 mt-0.5 leading-tight">
                                      {isAr ? 'كاميرا' : 'Camera'}
                                    </span>
                                    <input
                                      type="file"
                                      accept="image/*,video/*"
                                      capture="environment"
                                      multiple
                                      onChange={(e) => handleMediaUpload(e, 'after')}
                                      className="hidden"
                                    />
                                  </label>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Quick Next Step button in compact wizard mode */}
                    {activeStep === 'step1' && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => setActiveStep(logStatus === 'done' ? 'step2' : 'step3')}
                          className="px-4 py-2 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <span>
                            {logStatus === 'done'
                              ? isAr
                                ? 'التالي: توقيع العميل'
                                : 'Next: Client Signature'
                              : isAr
                              ? 'التالي: الملاحظات'
                              : 'Next: Notes'}
                          </span>
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* STEP 2: CLIENT SIGNATURE */}
                {showStep2 && logStatus === 'done' && (
                  <div className="space-y-3 p-4 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl animate-fade-in">
                    <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-2">
                      <p className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                        <PenTool className="w-4 h-4 text-slate-400" />
                        <span>{isAr ? 'توقيع العميل' : 'Client Sign-off'}</span>
                      </p>
                      {activeStep === 'step2' && (
                        <button
                          type="button"
                          onClick={() => setActiveStep('step1')}
                          className="text-[11px] font-bold text-slate-500 hover:text-slate-800 flex items-center gap-0.5 cursor-pointer"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                          <span>{isAr ? 'رجوع' : 'Back'}</span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setIsSigned(true)}
                        className={`py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition border cursor-pointer ${
                          isSigned
                            ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-500 ring-1 ring-indigo-500'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{isAr ? 'موقع من العميل' : 'Signed by Client'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsSigned(false)}
                        className={`py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition border cursor-pointer ${
                          !isSigned
                            ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-500 ring-1 ring-amber-500'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500'
                        }`}
                      >
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>{isAr ? 'بدون توقيع' : 'Unsigned'}</span>
                      </button>
                    </div>

                    {isSigned ? (
                      <div className="space-y-3">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                            {isAr ? 'اسم ممثل العميل' : 'Client Representative Name'}
                          </label>
                          <input
                            type="text"
                            value={clientSigneeName}
                            onChange={(e) => setClientSigneeName(e.target.value)}
                            placeholder={isAr ? 'مثال: أحمد محمود (مدير المطعم)' : 'e.g. Restaurant Manager Name'}
                            className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-white"
                          />
                        </div>

                        {!isEditingSignature && clientSignature ? (
                          <div className="border border-slate-200 dark:border-slate-700 rounded-xl p-2 bg-white flex flex-col items-center justify-center relative">
                            <img src={clientSignature} alt="Client Signature" className="max-h-24 object-contain" referrerPolicy="no-referrer" />
                            <button
                              type="button"
                              onClick={() => setIsEditingSignature(true)}
                              className="absolute top-1.5 right-1.5 inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md cursor-pointer border border-slate-200"
                            >
                              <PenTool className="w-3 h-3" />
                              <span>{isAr ? 'إعادة التوقيع' : 'Resign'}</span>
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-1.5">
                            <div className="relative border border-slate-300 dark:border-slate-700 rounded-xl bg-white overflow-hidden">
                              <canvas
                                ref={canvasRef}
                                onMouseDown={startDrawing}
                                onMouseMove={draw}
                                onMouseUp={stopDrawing}
                                onMouseLeave={stopDrawing}
                                onTouchStart={startDrawing}
                                onTouchMove={draw}
                                onTouchEnd={stopDrawing}
                                className="w-full h-32 cursor-crosshair block touch-none"
                              />
                              <button
                                type="button"
                                onClick={clearCanvas}
                                className="absolute bottom-2 right-2 text-[10px] font-bold bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600 px-2.5 py-1 rounded-md border border-slate-200 cursor-pointer"
                              >
                                {isAr ? 'مسح' : 'Clear'}
                              </button>
                            </div>
                            <p className="text-[11px] text-slate-400">
                              {isAr ? 'اطلب من العميل التوقيع داخل المربع أعلاه.' : 'Ask client to sign inside the box above.'}
                            </p>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                            {isAr ? 'سبب عدم التوقيع' : 'Reason for No Signature'}
                          </label>
                          <select
                            value={unsignedReasonCategory}
                            onChange={(e) => setUnsignedReasonCategory(e.target.value)}
                            className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-white"
                          >
                            <option value="Client is not available at the location">
                              {isAr ? 'العميل غير متواجد في الموقع' : 'Client is not available at the location'}
                            </option>
                            <option value="Location is not open">
                              {isAr ? 'الموقع غير مفتوح' : 'Location is not open'}
                            </option>
                            <option value="Representative refused to sign / busy">
                              {isAr ? 'الممثل مشغول / تعذر التوقيع' : 'Representative refused to sign / busy'}
                            </option>
                            <option value="Unattended key-box / lock-box access">
                              {isAr ? 'الدخول عبر صندوق المفاتيح' : 'Unattended key-box access'}
                            </option>
                            <option value="Other / Custom Reason">
                              {isAr ? 'سبب آخر' : 'Other / Custom Reason'}
                            </option>
                          </select>
                        </div>
                        <input
                          type="text"
                          value={unsignedReasonDetails}
                          onChange={(e) => setUnsignedReasonDetails(e.target.value)}
                          placeholder={isAr ? 'تفاصيل إضافية...' : 'Additional details (optional)...'}
                          className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-white"
                        />
                      </div>
                    )}

                    {activeStep === 'step2' && (
                      <div className="flex justify-end pt-1">
                        <button
                          type="button"
                          onClick={() => setActiveStep('step3')}
                          className="px-4 py-2 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <span>{isAr ? 'التالي: الأعطال والملاحظات' : 'Next: Issues & Notes'}</span>
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* STEP 3: ISSUE REPORTING & REMARKS */}
                {showStep3 && (
                  <div className="space-y-4 animate-fade-in">
                    {/* Issue Toggle Box */}
                    <div
                      className={`p-4 rounded-xl border transition-all space-y-3 ${
                        hasIssue
                          ? 'bg-rose-50/90 dark:bg-rose-950/30 border-rose-300 dark:border-rose-800'
                          : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <div className={`p-2 rounded-xl ${hasIssue ? 'bg-rose-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'}`}>
                            <AlertTriangle className="w-4 h-4" />
                          </div>
                          <div>
                            <span className="block text-xs font-bold text-slate-800 dark:text-white">
                              {isAr ? 'الإبلاغ عن عطل أو انسداد' : 'Report Trap / Drainage Issue'}
                            </span>
                            <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                              {isAr ? 'إخطار الإدارة والعميل بوجود مشكلة' : 'Notify Management & Client if damage/blockage exists'}
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            const next = !hasIssue;
                            setHasIssue(next);
                            if (next && issueTypes.length === 0) {
                              setIssueTypes(['BLOCKAGE ON GREASE TRAP']);
                            }
                          }}
                          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                            hasIssue ? 'bg-rose-600' : 'bg-slate-300 dark:bg-slate-600'
                          }`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                              hasIssue ? (isAr ? '-translate-x-5' : 'translate-x-5') : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>

                      {hasIssue && (
                        <div className="space-y-3 pt-2 border-t border-rose-200 dark:border-rose-800/60">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {[
                              { id: 'BLOCKAGE ON MAIN DRAINAGE', en: 'Blockage on Main Drainage', ar: 'انسداد في الصرف الرئيسي' },
                              { id: 'DAMAGED GREASE TRAP', en: 'Damaged Grease Trap', ar: 'تلف / كسر في المصيدة' },
                              { id: 'BLOCKAGE ON GREASE TRAP', en: 'Blockage on Grease Trap', ar: 'انسداد في المصيدة' },
                              { id: 'HIGH OIL & GREASE OVERFLOW', en: 'Oil & Grease Overflow', ar: 'فيضان زيوت وشحوم' },
                              { id: 'ODOR / LEAKAGE DETECTED', en: 'Odor / Leakage', ar: 'تسريب أو روائح' },
                              { id: 'MISSING BAFFLE / COVER', en: 'Missing Baffle / Cover', ar: 'غطاء أو حاجز مفقود' },
                            ].map((t) => {
                              const selected = issueTypes.includes(t.id);
                              return (
                                <button
                                  key={t.id}
                                  type="button"
                                  onClick={() =>
                                    setIssueTypes(selected ? issueTypes.filter((x) => x !== t.id) : [...issueTypes, t.id])
                                  }
                                  className={`p-2 rounded-lg text-left text-[11px] font-bold flex items-center gap-2 border cursor-pointer ${
                                    selected
                                      ? 'bg-rose-600 text-white border-rose-700'
                                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-rose-200 dark:border-rose-800'
                                  }`}
                                >
                                  <Check className={`w-3.5 h-3.5 shrink-0 ${selected ? 'opacity-100' : 'opacity-20'}`} />
                                  <span>{isAr ? t.ar : t.en}</span>
                                </button>
                              );
                            })}
                          </div>

                          <div className="grid grid-cols-4 gap-1.5">
                            {(['low', 'medium', 'high', 'critical'] as const).map((sev) => (
                              <button
                                key={sev}
                                type="button"
                                onClick={() => setIssueSeverity(sev)}
                                className={`py-1.5 rounded-lg text-[10px] font-bold uppercase border cursor-pointer ${
                                  issueSeverity === sev
                                    ? 'bg-rose-700 text-white border-rose-900'
                                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-rose-200 dark:border-rose-800'
                                }`}
                              >
                                {sev}
                              </button>
                            ))}
                          </div>

                          <textarea
                            rows={2}
                            value={issueDetails}
                            onChange={(e) => setIssueDetails(e.target.value)}
                            placeholder={isAr ? 'وصف المشكلة...' : 'Issue details & corrective notes...'}
                            className="w-full p-2.5 bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-slate-800 dark:text-white"
                          />

                          <div className="space-y-2">
                            <input
                              type="file"
                              multiple
                              accept="image/*"
                              onChange={(e) => handleMediaUpload(e, 'damage')}
                              className="hidden"
                              id="shared-damage-photos-gallery-input"
                            />
                            <input
                              type="file"
                              multiple
                              accept="image/*"
                              capture="environment"
                              onChange={(e) => handleMediaUpload(e, 'damage')}
                              className="hidden"
                              id="shared-damage-photos-input"
                            />
                            <div className="flex flex-wrap items-center gap-2">
                              <label
                                htmlFor="shared-damage-photos-gallery-input"
                                className="inline-flex items-center gap-2 px-3 py-2 bg-white dark:bg-slate-900 border-2 border-dashed border-rose-300 hover:border-rose-500 rounded-xl text-xs font-bold text-rose-800 dark:text-rose-300 cursor-pointer"
                              >
                                <Upload className="w-4 h-4 text-rose-600" />
                                <span>{isAr ? 'رفع من المعرض' : 'Upload from Gallery'} ({damageMedia.length})</span>
                              </label>
                              <label
                                htmlFor="shared-damage-photos-input"
                                className="inline-flex items-center gap-2 px-3 py-2 bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 hover:border-rose-400 rounded-xl text-xs font-bold text-rose-700 dark:text-rose-300 cursor-pointer"
                              >
                                <Camera className="w-4 h-4 text-rose-600" />
                                <span>{isAr ? 'تصوير بالكاميرا' : 'Take Photo'}</span>
                              </label>
                            </div>
                            {damageMedia.length > 0 && (
                              <div className="grid grid-cols-3 gap-2">
                                {damageMedia.map((photo, pIdx) => (
                                  <div key={pIdx} className="relative rounded-lg overflow-hidden border border-rose-300 aspect-video">
                                    <img
                                      src={photo}
                                      alt={`Damage ${pIdx + 1}`}
                                      onClick={() => setPhotoInspectorModal({ isOpen: true, photoUrl: photo, caption: `Damage #${pIdx + 1}` })}
                                      className="w-full h-full object-cover cursor-pointer"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setDamageMedia(damageMedia.filter((_, i) => i !== pIdx));
                                        setDamageMediaMeta(damageMediaMeta.filter((_, i) => i !== pIdx));
                                      }}
                                      className="absolute top-1 right-1 p-1 bg-black/70 text-white rounded-full cursor-pointer"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <label className="flex items-center gap-2 bg-white dark:bg-slate-900 p-2 rounded-xl border border-rose-200 dark:border-rose-800 cursor-pointer text-[11px] font-bold">
                              <input type="checkbox" checked={notifyManagement} onChange={(e) => setNotifyManagement(e.target.checked)} className="rounded text-rose-600" />
                              <Bell className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                              <span>{isAr ? 'إدارة' : 'Management'}</span>
                            </label>
                            <label className="flex items-center gap-2 bg-white dark:bg-slate-900 p-2 rounded-xl border border-rose-200 dark:border-rose-800 cursor-pointer text-[11px] font-bold">
                              <input type="checkbox" checked={notifyClient} onChange={(e) => setNotifyClient(e.target.checked)} className="rounded text-rose-600" />
                              <Send className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                              <span>{isAr ? 'بوابة العميل' : 'Client Portal'}</span>
                            </label>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Comments */}
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                        {isAr ? 'ملاحظات العمليات' : 'Operations Notes'}
                      </label>
                      <textarea
                        value={comments}
                        onChange={(e) => setComments(e.target.value)}
                        placeholder={isAr ? 'مثال: تم تنظيف جميع الفلاتر وتفريغ المصيدة بالكامل...' : 'e.g. Cleared grease trap and flushed line...'}
                        className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-white h-20 resize-none"
                      />
                    </div>

                    {target.isOffDay && logStatus !== 'cancelled' && (
                      <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl flex gap-2 text-amber-800 dark:text-amber-200 text-xs">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        <span>
                          {isAr
                            ? `هذا اليوم عطلة رسمية (${target.offDayReason}).`
                            : `Note: This date is marked as a company off-day (${target.offDayReason}).`}
                        </span>
                      </div>
                    )}

                    {/* Delete option for existing non-synthetic logs */}
                    {!isReadOnly && target.log?.id && !target.log.id.startsWith('synth_log_') && (
                      <div className="pt-2 border-t border-dashed border-slate-200 dark:border-slate-700">
                        {showDeleteConfirm ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 rounded-xl p-2.5">
                            <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300">
                              {isAr ? 'تأكيد حذف هذا السجل؟' : 'Confirm permanent deletion?'}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setShowDeleteConfirm(false)}
                                className="px-3 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-lg text-[11px] font-bold cursor-pointer"
                              >
                                {isAr ? 'إلغاء' : 'Cancel'}
                              </button>
                              <SaveActionButton
                                type="button"
                                isLoading={isDeleting}
                                isAr={isAr}
                                savingText={isAr ? 'جاري الحذف...' : 'Deleting...'}
                                savedText={isAr ? 'تم الحذف' : 'Deleted'}
                                onClick={handleDeleteLog}
                                disabled={isDeleting}
                                className="px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[11px] font-bold cursor-pointer disabled:opacity-50"
                              >
                                {isAr ? 'حذف' : 'Delete'}
                              </SaveActionButton>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setShowDeleteConfirm(true)}
                            className="w-full py-2 border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-xl text-[11px] font-bold transition cursor-pointer"
                          >
                            {isAr ? 'حذف سجل الزيارة' : 'Delete Service Log'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </fieldset>
            </div>

            {/* Sticky Bottom Action Bar */}
            <div className="px-5 py-3.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap"
              >
                {isReadOnly ? (isAr ? 'إغلاق' : 'Close') : isAr ? 'إلغاء' : 'Discard'}
              </button>

              {!isReadOnly && (
                <>
                  <SaveActionButton
                    type="submit"
                    isLoading={isSaving && !submitNextFlagRef.current}
                    isAr={isAr}
                    savingText={isAr ? 'جاري الحفظ...' : 'Saving...'}
                    savedText={isAr ? 'تم الحفظ' : 'Saved'}
                    disabled={isSaving}
                    onClick={() => {
                      submitNextFlagRef.current = false;
                    }}
                    className={`py-2.5 px-4 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                      hasNextStop
                        ? 'bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white border border-slate-700'
                        : 'flex-1 bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm'
                    }`}
                  >
                    <Check className="w-4 h-4" />
                    <span>{isAr ? 'حفظ الزيارة' : 'Save Visit'}</span>
                  </SaveActionButton>

                  {hasNextStop && (
                    <SaveActionButton
                      type="submit"
                      isLoading={isSaving && submitNextFlagRef.current}
                      isAr={isAr}
                      savingText={isAr ? 'جاري الحفظ...' : 'Saving...'}
                      savedText={isAr ? 'تم الحفظ' : 'Saved'}
                      disabled={isSaving}
                      onClick={() => {
                        submitNextFlagRef.current = true;
                      }}
                      className="flex-1 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-sm whitespace-nowrap"
                    >
                      <span>{isAr ? 'حفظ والمحطة التالية' : 'Save & Next Stop'}</span>
                      <ChevronRight className="w-4 h-4" />
                    </SaveActionButton>
                  )}
                </>
              )}
            </div>
          </form>
        </div>
      </div>

      {/* Large Media Warning Modal */}
      {largeMediaWarning.isOpen && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/80 backdrop-blur-xs p-4">
          <div className="bg-white dark:bg-slate-900 border-2 border-rose-500 rounded-2xl shadow-2xl max-w-md w-full overflow-hidden">
            <div className="px-5 py-4 bg-rose-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-5 h-5" />
                <h3 className="text-sm font-bold">{isAr ? 'حجم الملف كبير جداً!' : 'File Exceeds Limit'}</h3>
              </div>
              <button
                type="button"
                onClick={() => setLargeMediaWarning((prev) => ({ ...prev, isOpen: false }))}
                className="p-1 hover:bg-white/20 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-500">{isAr ? 'الملف:' : 'File:'}</span>
                  <span className="font-mono font-bold truncate max-w-[200px]">{largeMediaWarning.fileName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">{isAr ? 'الحجم:' : 'Size:'}</span>
                  <span className="font-mono font-bold text-rose-600">{largeMediaWarning.fileSizeMb} MB</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">{isAr ? 'الحد المسموح:' : 'Allowed:'}</span>
                  <span className="font-mono font-bold">
                    {largeMediaWarning.limitMb < 1
                      ? `${Math.round(largeMediaWarning.limitMb * 1024)} KB`
                      : `${largeMediaWarning.limitMb} MB`}
                  </span>
                </div>
              </div>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed flex items-start gap-2">
                <Info className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" />
                <span>
                  {largeMediaWarning.isVideo
                    ? isAr
                      ? 'مقاطع الفيديو يجب أن تكون أقل من 380 كيلوبايت (مقطع قصير لثوانٍ).'
                      : 'Video clips must be under 380 KB.'
                    : isAr
                    ? 'يجب أن تكون الصور أقل من 15 ميجابايت.'
                    : 'Images must be under 15 MB.'}
                </span>
              </p>
              <button
                type="button"
                onClick={() => setLargeMediaWarning((prev) => ({ ...prev, isOpen: false }))}
                className="w-full py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl cursor-pointer"
              >
                {isAr ? 'فهمت' : 'Understood'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Photo Inspector Lightbox */}
      {photoInspectorModal.isOpen && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/90 backdrop-blur-md p-4"
          onClick={() => setPhotoInspectorModal({ isOpen: false, photoUrl: '', caption: '' })}
        >
          <div className="relative max-w-4xl w-full max-h-[90vh] flex flex-col items-center justify-center" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setPhotoInspectorModal({ isOpen: false, photoUrl: '', caption: '' })}
              className="absolute -top-11 right-0 p-2 text-white bg-white/10 hover:bg-white/20 rounded-full cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={photoInspectorModal.photoUrl}
              alt={photoInspectorModal.caption || 'Inspection photo'}
              className="max-h-[80vh] w-auto object-contain rounded-xl border border-white/20"
            />
            {photoInspectorModal.caption && (
              <div className="mt-2 px-3 py-1 rounded-lg bg-black/70 text-white text-xs font-mono">
                {photoInspectorModal.caption}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
