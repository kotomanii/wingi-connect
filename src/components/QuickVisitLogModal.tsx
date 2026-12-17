import React, { useState, useEffect, useMemo, useRef } from 'react';
import ExifReader from 'exifreader';
import { WingiInlineLoader } from './WingiLoader';
import SaveActionButton from './SaveActionButton';
import {
  db,
  collection,
  doc,
  query,
  where,
  getDocs,
  strictAddDocToCloud,
  strictSetDocToCloud,
  strictUpdateDocToCloud,
} from '../firebase';
import {
  Client,
  OffDay,
  ServiceLog,
  ServiceLogStatus,
  UserProfile,
  VisitMediaMeta,
} from '../types';
import { getQueuedServiceLogs, saveQueuedServiceLogs, QueuedServiceLog } from '../utils/OfflineSync';
import { isAppOnlineNow } from '../utils/networkConnectivity';
import { classifyFirestoreError } from '../utils/firestoreSyncState';
import {
  getClientTrapCount,
  getTrapDisplayLabel,
  buildAlignedMediaMeta,
} from '../utils/trapUtils';
import { encodeCanvasOptimized } from '../utils/imageUtils';
import { formatDateDDMMYYYY, formatDateTimeDDMMYYYY } from '../utils/dateFormat';
import { getCurrentHHMM, getLocalDateStr } from '../utils/locationUtils';
import {
  getEffectiveServiceLogDate,
  isUncompletedScheduledServiceLog,
  normalizeServiceDateISO,
} from '../utils/serviceLogUtils';
import {
  computeScheduledVisits,
  parseLocalDate,
  syncDailyTripRouteMembership,
  upsertScheduledVisitInCloud,
} from '../utils/scheduleEngine';
import { recordStaffAction } from '../utils/staffActivityTracker';
import { showAppToast } from '../utils/appToast';
import type { ServiceLogModalTarget } from './ServiceLogModal';
import {
  X,
  Search,
  Check,
  CheckCircle2,
  Calendar,
  Clock,
  Camera,
  Upload,
  XCircle,
  AlertTriangle,
  PenTool,
  Plus,
  ChevronDown,
  MapPin,
  RefreshCw,
  Bell,
  Send,
  Info,
} from 'lucide-react';

interface QuickVisitLogModalProps {
  isOpen: boolean;
  onClose: () => void;
  clients: Client[];
  serviceLogs: ServiceLog[];
  offDays: OffDay[];
  currentUser?: UserProfile;
  userRole?: string;
  language: 'en' | 'ar';
  defaultDate?: string;
  defaultStatus?: ServiceLogStatus;
  defaultClientId?: string;
  defaultServiceRequestId?: string;
  defaultLinkedLogId?: string;
  defaultComments?: string;
  onOpenAdvanced?: (target: ServiceLogModalTarget) => void;
  onSaveSuccess?: (info: { clientId: string; dateStr: string; status: ServiceLogStatus; savedLogId?: string; serviceRequestId?: string }) => void;
}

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

function getYesterdayDateStr(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getTomorrowDateStr(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function subtractMinutesHHMM(hhmm: string, mins: number): string {
  const parts = hhmm.split(':');
  const h = parseInt(parts[0] || '9', 10);
  const m = parseInt(parts[1] || '0', 10);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const total = Math.max(0, h * 60 + m - mins);
  const nh = String(Math.floor(total / 60) % 24).padStart(2, '0');
  const nm = String(total % 60).padStart(2, '0');
  return `${nh}:${nm}`;
}

export default function QuickVisitLogModal({
  isOpen,
  onClose,
  clients,
  serviceLogs,
  offDays,
  currentUser,
  userRole = 'owner',
  language,
  defaultDate,
  defaultStatus = 'done',
  defaultClientId,
  defaultServiceRequestId,
  defaultLinkedLogId,
  defaultComments,
  onOpenAdvanced,
  onSaveSuccess,
}: QuickVisitLogModalProps) {
  const isAr = language === 'ar';
  const isReadOnly = (userRole || '').toLowerCase().trim() === 'accountant';

  // Core 3 inputs
  const [selectedClientId, setSelectedClientId] = useState<string>('');
  const [clientSearch, setClientSearch] = useState<string>('');
  const [visitDate, setVisitDate] = useState<string>(() => defaultDate || getLocalDateStr());
  const [visitStatus, setVisitStatus] = useState<ServiceLogStatus>(defaultStatus);

  // Times & Notes
  const [timeIn, setTimeIn] = useState<string>(() => subtractMinutesHHMM(getCurrentHHMM(), 30));
  const [timeOut, setTimeOut] = useState<string>(() => getCurrentHHMM());
  const [notes, setNotes] = useState<string>('');

  // Media (Before / After / Damage) + Multi-trap support
  const [beforeMedia, setBeforeMedia] = useState<string[]>([]);
  const [afterMedia, setAfterMedia] = useState<string[]>([]);
  const [beforeMediaMeta, setBeforeMediaMeta] = useState<VisitMediaMeta[]>([]);
  const [afterMediaMeta, setAfterMediaMeta] = useState<VisitMediaMeta[]>([]);
  const [selectedBeforeTrap, setSelectedBeforeTrap] = useState<number>(1);
  const [selectedAfterTrap, setSelectedAfterTrap] = useState<number>(1);
  const [selectedDamageTrap, setSelectedDamageTrap] = useState<number>(1);

  // Optional Sign-off drawer (Collapsed by default; full Signed + Unsigned Reasons inside)
  const [showSignOffDrawer, setShowSignOffDrawer] = useState<boolean>(false);
  const [isSigned, setIsSigned] = useState<boolean>(true);
  const [signeeName, setSigneeName] = useState<string>('');
  const [signatureData, setSignatureData] = useState<string>('');
  const [unsignedReasonCategory, setUnsignedReasonCategory] = useState<string>('Client is not available at the location');
  const [unsignedReasonDetails, setUnsignedReasonDetails] = useState<string>('');
  const [isDrawing, setIsDrawing] = useState<boolean>(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Optional Issue drawer (Collapsed by default; full 6 types + Severity + Damage Photos + Notify toggles)
  const [showIssueDrawer, setShowIssueDrawer] = useState<boolean>(false);
  const [hasIssue, setHasIssue] = useState<boolean>(false);
  const [issueTypes, setIssueTypes] = useState<string[]>(['BLOCKAGE ON GREASE TRAP']);
  const [issueSeverity, setIssueSeverity] = useState<'low' | 'medium' | 'high' | 'critical'>('medium');
  const [issueDetails, setIssueDetails] = useState<string>('');
  const [notifyManagement, setNotifyManagement] = useState<boolean>(true);
  const [notifyClient, setNotifyClient] = useState<boolean>(true);
  const [damageMedia, setDamageMedia] = useState<string[]>([]);
  const [damageMediaMeta, setDamageMediaMeta] = useState<VisitMediaMeta[]>([]);

  // Large Media Warning + Photo Lightbox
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

  const [photoInspector, setPhotoInspector] = useState<{
    isOpen: boolean;
    photoUrl: string;
    caption?: string;
  }>({
    isOpen: false,
    photoUrl: '',
    caption: '',
  });

  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [justSavedClient, setJustSavedClient] = useState<string>('');
  const saveAnotherRef = useRef<boolean>(false);

  // Reset cleanly on open
  useEffect(() => {
    if (!isOpen) return;
    const now = getCurrentHHMM();
    setSelectedClientId(defaultClientId || '');
    setClientSearch('');
    setVisitDate(normalizeServiceDateISO(defaultDate) || getLocalDateStr());
    setVisitStatus(defaultStatus || 'done');
    setTimeIn(subtractMinutesHHMM(now, 30));
    setTimeOut(now);
    setNotes(defaultComments || '');
    setBeforeMedia([]);
    setAfterMedia([]);
    setBeforeMediaMeta([]);
    setAfterMediaMeta([]);
    setSelectedBeforeTrap(1);
    setSelectedAfterTrap(1);
    setSelectedDamageTrap(1);
    setShowSignOffDrawer(false);
    setIsSigned(true);
    setSigneeName('');
    setSignatureData('');
    setUnsignedReasonCategory('Client is not available at the location');
    setUnsignedReasonDetails('');
    setShowIssueDrawer(false);
    setHasIssue(false);
    setIssueTypes(['BLOCKAGE ON GREASE TRAP']);
    setIssueSeverity('medium');
    setIssueDetails('');
    setNotifyManagement(true);
    setNotifyClient(true);
    setDamageMedia([]);
    setDamageMediaMeta([]);
    setJustSavedClient('');
    saveAnotherRef.current = false;
  }, [isOpen, defaultDate, defaultStatus, defaultClientId, defaultComments]);

  // Adjust default schedule times when switching to Plan Visit
  useEffect(() => {
    if (!isOpen) return;
    if (visitStatus === 'rescheduled' && timeIn === subtractMinutesHHMM(timeOut, 30)) {
      setTimeIn('09:00');
      setTimeOut('11:00');
    }
  }, [visitStatus, isOpen]);

  // Reset selected trap indices when client switches
  useEffect(() => {
    setSelectedBeforeTrap(1);
    setSelectedAfterTrap(1);
    setSelectedDamageTrap(1);
  }, [selectedClientId]);

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(16, canvas.height - 20);
    ctx.lineTo(canvas.width - 16, canvas.height - 20);
    ctx.stroke();
    setSignatureData('');
  };

  useEffect(() => {
    if (isOpen && showSignOffDrawer && isSigned && visitStatus === 'done' && canvasRef.current) {
      const timer = setTimeout(() => {
        const canvas = canvasRef.current;
        if (canvas) {
          canvas.width = canvas.offsetWidth || 380;
          canvas.height = canvas.offsetHeight || 110;
          clearCanvas();
        }
      }, 80);
      return () => clearTimeout(timer);
    }
  }, [isOpen, showSignOffDrawer, isSigned, visitStatus]);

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
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.5;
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
      setSignatureData(canvas.toDataURL('image/png'));
    }
  };

  // Due clients on chosen date for 1-tap selection
  const scheduledForDateClients = useMemo(() => {
    const normalized = normalizeServiceDateISO(visitDate);
    if (!normalized) return [];
    const targetDay = parseLocalDate(normalized);
    const visits = computeScheduledVisits({
      clients,
      serviceLogs,
      offDays,
      rangeStart: targetDay,
      rangeEnd: targetDay,
      includeCancelled: false,
      includeInactiveManualLogs: true,
    });
    const seen = new Set<string>();
    const dueClients: Client[] = [];
    visits.forEach((v) => {
      if (v.currentDateStr === normalized && v.status !== 'done' && v.status !== 'cancelled' && v.client.id) {
        if (!seen.has(v.client.id)) {
          seen.add(v.client.id);
          dueClients.push(v.client);
        }
      }
    });
    return dueClients.slice(0, 8);
  }, [clients, serviceLogs, offDays, visitDate]);

  const filteredClients = useMemo(() => {
    const q = clientSearch.toLowerCase().trim();
    const activeFirst = [...clients].sort((a, b) => {
      const aAct = a.status === 'active' ? 0 : 1;
      const bAct = b.status === 'active' ? 0 : 1;
      if (aAct !== bAct) return aAct - bAct;
      return (a.name || '').localeCompare(b.name || '');
    });
    if (!q) return activeFirst.slice(0, 60);
    return activeFirst.filter(
      (c) =>
        (c.name || '').toLowerCase().includes(q) ||
        (c.nameAr || '').toLowerCase().includes(q) ||
        (c.branchName || '').toLowerCase().includes(q) ||
        (c.location || '').toLowerCase().includes(q) ||
        (c.id || '').toLowerCase().includes(q)
    );
  }, [clients, clientSearch]);

  const selectedClient = useMemo(
    () => clients.find((c) => c.id === selectedClientId) || null,
    [clients, selectedClientId]
  );

  const clientTrapCount = getClientTrapCount(selectedClient);
  const trapIndices = Array.from({ length: clientTrapCount }, (_, i) => i + 1);

  const selectedOffDay = useMemo(() => {
    const normalized = normalizeServiceDateISO(visitDate);
    if (!normalized) return null;
    return offDays.find((od) => od.date === normalized) || null;
  }, [offDays, visitDate]);

  const getClientLabel = (client: Client) => {
    const base = isAr && client.nameAr ? client.nameAr : client.name;
    if (client.branchName) return `${base} — ${client.branchName}`;
    return base;
  };

  const isVideoUrl = (url?: string | null) => {
    if (!url) return false;
    return (
      url.startsWith('data:video/') ||
      url.endsWith('.mp4') ||
      url.endsWith('.mov') ||
      url.endsWith('.webm') ||
      url.endsWith('.ogg')
    );
  };

  // Compress image + stamp dd-mm-yyyy hh:mm & optional trap watermark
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
            const fontSize = Math.max(10, Math.min(13, Math.round(width / 52)));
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

  // Extract photo snapped time (EXIF -> WhatsApp/Standard filename -> file.lastModified)
  const extractPhotoSnappedTime = async (
    file: File
  ): Promise<VisitMediaMeta & { exifTimestampMs?: number }> => {
    let time24 = '';
    let time12 = '';
    let fullDateTime = '';
    let exifTimestampMs: number | undefined;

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
                time24 = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
                const period = hh >= 12 ? 'PM' : 'AM';
                const h12 = hh % 12 === 0 ? 12 : hh % 12;
                time12 = `${String(h12).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${period}`;
                fullDateTime = formatDateTimeDDMMYYYY(isoDatePart, time24);
                const parsedDt = parseLocalDate(isoDatePart);
                parsedDt.setHours(hh, mm, 0, 0);
                if (!isNaN(parsedDt.getTime())) exifTimestampMs = parsedDt.getTime();
              }
            }
          }
        }
      } catch {
        // ignore EXIF read errors
      }
    }

    if (!time24) {
      const waMatch = file.name.match(/WhatsApp[ _]Image[ _](\d{4}-\d{2}-\d{2})[ _]at[ _](\d{2})\.(\d{2})\.(\d{2})/i);
      const stdMatch = file.name.match(/(\d{4})(\d{2})(\d{2})[_-](\d{2})(\d{2})(\d{2})/);
      const dashMatch = file.name.match(/(\d{4})-(\d{2})-(\d{2})[_-](\d{2})[_-](\d{2})[_-](\d{2})/);

      if (waMatch) {
        const hh = parseInt(waMatch[2], 10);
        const mm = parseInt(waMatch[3], 10);
        time24 = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
        const period = hh >= 12 ? 'PM' : 'AM';
        const h12 = hh % 12 === 0 ? 12 : hh % 12;
        time12 = `${String(h12).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${period}`;
        fullDateTime = formatDateTimeDDMMYYYY(waMatch[1], time24);
        const parsedDt = parseLocalDate(waMatch[1]);
        parsedDt.setHours(hh, mm, 0, 0);
        if (!isNaN(parsedDt.getTime())) exifTimestampMs = parsedDt.getTime();
      } else if (stdMatch) {
        const hh = parseInt(stdMatch[4], 10);
        const mm = parseInt(stdMatch[5], 10);
        const dateStr = `${stdMatch[1]}-${stdMatch[2]}-${stdMatch[3]}`;
        time24 = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
        const period = hh >= 12 ? 'PM' : 'AM';
        const h12 = hh % 12 === 0 ? 12 : hh % 12;
        time12 = `${String(h12).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${period}`;
        fullDateTime = formatDateTimeDDMMYYYY(dateStr, time24);
        const parsedDt = parseLocalDate(dateStr);
        parsedDt.setHours(hh, mm, 0, 0);
        if (!isNaN(parsedDt.getTime())) exifTimestampMs = parsedDt.getTime();
      } else if (dashMatch) {
        const hh = parseInt(dashMatch[4], 10);
        const mm = parseInt(dashMatch[5], 10);
        const dateStr = `${dashMatch[1]}-${dashMatch[2]}-${dashMatch[3]}`;
        time24 = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
        const period = hh >= 12 ? 'PM' : 'AM';
        const h12 = hh % 12 === 0 ? 12 : hh % 12;
        time12 = `${String(h12).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${period}`;
        fullDateTime = formatDateTimeDDMMYYYY(dateStr, time24);
        const parsedDt = parseLocalDate(dateStr);
        parsedDt.setHours(hh, mm, 0, 0);
        if (!isNaN(parsedDt.getTime())) exifTimestampMs = parsedDt.getTime();
      }
    }

    if (!time24) {
      const d = new Date(file.lastModified || Date.now());
      const hr = d.getHours();
      const mn = String(d.getMinutes()).padStart(2, '0');
      time24 = `${String(hr).padStart(2, '0')}:${mn}`;
      const ampm = hr >= 12 ? 'PM' : 'AM';
      const h12 = hr % 12 || 12;
      time12 = `${String(h12).padStart(2, '0')}:${mn} ${ampm}`;
      fullDateTime = formatDateTimeDDMMYYYY(d.getTime());
    }

    return { time24, time12, fullDateTime, fileName: file.name, exifTimestampMs };
  };

  const handleMediaUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    side: 'before' | 'after' | 'damage'
  ) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const trapNum =
      side === 'before' ? selectedBeforeTrap : side === 'after' ? selectedAfterTrap : selectedDamageTrap;
    const customTrapLabel = selectedClient?.trapLabels?.[trapNum - 1]?.trim();
    const trapWatermarkTag =
      clientTrapCount > 1 || trapNum > 1
        ? `Trap #${trapNum}${customTrapLabel ? ` (${customTrapLabel})` : ''}`
        : undefined;

    const maxImgSize = 15 * 1024 * 1024;
    const maxVidSize = 380 * 1024;
    const chosenDateStr = normalizeServiceDateISO(visitDate) || getLocalDateStr();
    const fallbackDt = parseLocalDate(chosenDateStr);
    const refHHMM = side === 'after' ? timeOut || timeIn : timeIn;
    const [hh, mm] = (refHHMM || getCurrentHHMM()).split(':').map((n) => parseInt(n, 10) || 0);
    fallbackDt.setHours(hh, mm, 0, 0);

    const newMedia: string[] = [];
    const newMeta: VisitMediaMeta[] = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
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
        continue;
      }

      const extracted = await extractPhotoSnappedTime(file);
      const { exifTimestampMs, ...metaFields } = extracted;

      const reader = new FileReader();
      const base64String = await new Promise<string>((resolve) => {
        reader.onloadend = () => resolve((reader.result as string) || '');
        reader.readAsDataURL(file);
      });
      if (!base64String) continue;

      const stampMs = exifTimestampMs ?? fallbackDt.getTime();
      let processed = isVideo
        ? base64String
        : await compressImage(base64String, 800, 0.6, stampMs, file.name, trapWatermarkTag);

      if (!isVideo && processed.startsWith('data:image/') && processed.length > 900000) {
        processed = await compressImage(base64String, 480, 0.38, stampMs, file.name, trapWatermarkTag);
      }

      if (processed.length > 900000) {
        showAppToast(
          isAr
            ? `تعذر ضغط الملف "${file.name}" للحد المسموح في السحابة.`
            : `Could not compress "${file.name}" within cloud limits. Please use a smaller photo.`,
          'warning'
        );
        continue;
      }

      newMeta.push({
        ...metaFields,
        trapNumber: trapNum,
        ...(customTrapLabel ? { trapLabel: customTrapLabel } : {}),
      });
      newMedia.push(processed);
    }

    if (newMedia.length > 0) {
      if (side === 'before') {
        const aligned = buildAlignedMediaMeta(beforeMedia, beforeMediaMeta);
        setBeforeMedia((prev) => [...prev, ...newMedia]);
        setBeforeMediaMeta([...aligned, ...newMeta]);
        if (newMeta[0]?.time24) setTimeIn(newMeta[0].time24);
      } else if (side === 'after') {
        const aligned = buildAlignedMediaMeta(afterMedia, afterMediaMeta);
        setAfterMedia((prev) => [...prev, ...newMedia]);
        setAfterMediaMeta([...aligned, ...newMeta]);
        if (newMeta[0]?.time24) setTimeOut(newMeta[0].time24);
      } else {
        const aligned = buildAlignedMediaMeta(damageMedia, damageMediaMeta);
        setDamageMedia((prev) => [...prev, ...newMedia]);
        setDamageMediaMeta([...aligned, ...newMeta]);
      }
    }
    e.target.value = '';
  };

  const updateMediaTrapTag = (side: 'before' | 'after', idx: number, trapNumber: number) => {
    const customLabel = selectedClient?.trapLabels?.[trapNumber - 1]?.trim();
    if (side === 'before') {
      const aligned = buildAlignedMediaMeta(beforeMedia, beforeMediaMeta);
      const existing = aligned[idx];
      if (!existing) return;
      const { trapLabel: _drop, ...rest } = existing;
      aligned[idx] = { ...rest, trapNumber, ...(customLabel ? { trapLabel: customLabel } : {}) };
      setBeforeMediaMeta(aligned);
    } else {
      const aligned = buildAlignedMediaMeta(afterMedia, afterMediaMeta);
      const existing = aligned[idx];
      if (!existing) return;
      const { trapLabel: _drop, ...rest } = existing;
      aligned[idx] = { ...rest, trapNumber, ...(customLabel ? { trapLabel: customLabel } : {}) };
      setAfterMediaMeta(aligned);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly || isSaving) return;

    if (!selectedClient || !selectedClient.id) {
      showAppToast(
        isAr ? 'اختر العميل أولاً.' : 'Please pick a client first.',
        'warning'
      );
      return;
    }

    // Only enforce signee name if user actively opened Sign-off drawer AND selected "Signed by Client"
    if (visitStatus === 'done' && showSignOffDrawer && isSigned && !signeeName.trim()) {
      showAppToast(
        isAr
          ? 'يرجى كتابة اسم ممثل العميل أو اختيار "بدون توقيع".'
          : 'Please enter the Client Representative Name (or pick Unsigned).',
        'warning'
      );
      return;
    }

    const canonicalDate = normalizeServiceDateISO(visitDate) || getLocalDateStr();
    const saveAnother = saveAnotherRef.current;
    saveAnotherRef.current = false;

    setIsSaving(true);
    try {
      // Branch 1: Plan / Schedule visit
      if (visitStatus === 'rescheduled') {
        const res = await upsertScheduledVisitInCloud({
          client: selectedClient,
          targetDateStr: canonicalDate,
          timeIn: timeIn || '09:00',
          timeOut: timeOut || '11:00',
          comments: notes.trim(),
          knownLogs: serviceLogs,
          updatedBy: currentUser?.name,
        });

        await syncDailyTripRouteMembership({
          clientId: selectedClient.id,
          addDates: [res.dateStr],
          updatedBy: currentUser?.name,
        });

        recordStaffAction(
          currentUser,
          'Scheduled Visit',
          `${selectedClient.name} (${res.dateStr})`,
          'service_reschedule'
        );

        showAppToast(
          isAr
            ? `تمت جدولة زيارة ${selectedClient.name} بتاريخ ${res.dateStr}`
            : `Scheduled ${selectedClient.name} for ${res.dateStr}`,
          'success'
        );

        onSaveSuccess?.({ clientId: selectedClient.id, dateStr: res.dateStr, status: 'rescheduled' });
        if (saveAnother) {
          setJustSavedClient(getClientLabel(selectedClient));
          setSelectedClientId('');
          setClientSearch('');
          setNotes('');
        } else {
          onClose();
        }
        return;
      }

      // Branch 2: Done or Skipped/Cancelled visit log
      const targetClientId = selectedClient.id.trim().slice(0, 150);
      const serviceLogsRef = collection(db, 'service_logs');

      let docIdToSave: string | null = null;
      let existingSourceDoc: ServiceLog | null = null;
      try {
        const snap = await getDocs(query(serviceLogsRef, where('clientId', '==', targetClientId)));
        const validDocs = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as any) } as ServiceLog))
          .filter(
            (c) =>
              (c.clientId || '').trim() === targetClientId &&
              Boolean(c.id) &&
              !c.id!.startsWith('synth_log_') &&
              !c.id!.startsWith('offline_temp_log_') &&
              !c.id!.startsWith('temp_') &&
              /^[a-zA-Z0-9_\-.:@]{1,200}$/.test(c.id!)
          );
        const byExplicitLink = validDocs.find(
          (c) =>
            (defaultLinkedLogId && c.id === defaultLinkedLogId) ||
            (defaultServiceRequestId && c.serviceRequestId === defaultServiceRequestId && c.status !== 'done')
        );
        const sameDay = validDocs.filter((c) => {
          const eff = normalizeServiceDateISO(getEffectiveServiceLogDate(c));
          const orig = normalizeServiceDateISO(c.originalDate);
          return eff === canonicalDate || orig === canonicalDate;
        });
        const uncompleted = byExplicitLink || sameDay.find((c) => isUncompletedScheduledServiceLog(c));
        if (uncompleted?.id) {
          docIdToSave = uncompleted.id;
          existingSourceDoc = uncompleted;
        } else if (
          defaultLinkedLogId &&
          !defaultLinkedLogId.startsWith('synth_log_') &&
          !defaultLinkedLogId.startsWith('offline_temp_log_') &&
          !defaultLinkedLogId.startsWith('temp_') &&
          /^[a-zA-Z0-9_\-.:@]{1,200}$/.test(defaultLinkedLogId)
        ) {
          docIdToSave = defaultLinkedLogId;
        }
      } catch (lookupErr) {
        console.warn('QuickVisitLogModal slot lookup warning:', lookupErr);
      }

      const resolvedOriginalDate =
        existingSourceDoc?.status === 'rescheduled' &&
        normalizeServiceDateISO(existingSourceDoc.originalDate)
          ? normalizeServiceDateISO(existingSourceDoc.originalDate)
          : canonicalDate;

      const resolvedRescheduledDate =
        existingSourceDoc?.status === 'rescheduled' && resolvedOriginalDate !== canonicalDate
          ? canonicalDate
          : '';

      const pickCover = (list: string[]) =>
        list.find((m) => (m.startsWith('data:image/') || /^https?:\/\//i.test(m)) && m.length <= 900000) || '';

      const logPayload: Omit<ServiceLog, 'id'> = {
        clientId: targetClientId,
        clientName: (selectedClient.name || 'Client').trim().slice(0, 300) || 'Client',
        originalDate: resolvedOriginalDate.slice(0, 40),
        status: visitStatus,
        rescheduledDate: resolvedRescheduledDate.slice(0, 40),
        comments: notes.trim().slice(0, 10000),
        updatedAt: new Date().toISOString().slice(0, 64),
      };

      const loc = (selectedClient.location || '').trim().slice(0, 600);
      if (loc) {
        logPayload.locationName = loc;
      }

      if (visitStatus === 'done') {
        const cappedBefore = beforeMedia.filter((m) => typeof m === 'string' && m.length <= 900000).slice(0, 30);
        const cappedAfter = afterMedia.filter((m) => typeof m === 'string' && m.length <= 900000).slice(0, 30);
        const safeSig = signatureData && signatureData.length <= 380000 ? signatureData : '';

        logPayload.timeIn = (timeIn || getCurrentHHMM()).slice(0, 40);
        logPayload.timeOut = (timeOut || getCurrentHHMM()).slice(0, 40);
        logPayload.beforeMedia = cappedBefore;
        logPayload.afterMedia = cappedAfter;
        logPayload.beforeMediaMeta = buildAlignedMediaMeta(cappedBefore, beforeMediaMeta).slice(0, 30);
        logPayload.afterMediaMeta = buildAlignedMediaMeta(cappedAfter, afterMediaMeta).slice(0, 30);
        logPayload.beforePicture = pickCover(cappedBefore);
        logPayload.afterPicture = pickCover(cappedAfter);

        // Sign-off logic (exact parity with ServiceLogModal, never blocks if Sign-off drawer wasn't opened)
        const activeSigned = showSignOffDrawer && isSigned;
        logPayload.isSigned = activeSigned;
        if (activeSigned) {
          logPayload.clientSigneeName = signeeName.trim().slice(0, 200);
          logPayload.clientSignature = safeSig;
          if (safeSig) {
            const todayLocal = getLocalDateStr();
            if (canonicalDate !== todayLocal) {
              const sigTime = (logPayload.timeOut || logPayload.timeIn || '12:00').slice(0, 5);
              logPayload.signedAt = `${canonicalDate}T${sigTime}:00`.slice(0, 64);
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
          logPayload.unsignedReasonCategory = showSignOffDrawer
            ? (unsignedReasonCategory || 'Client is not available at the location').trim().slice(0, 300)
            : 'Quick Field Visit Log';
          logPayload.unsignedReasonDetails = showSignOffDrawer ? unsignedReasonDetails.trim().slice(0, 2000) : '';
        }

        const issueActive = hasIssue;
        const allowedSeverities: Array<'low' | 'medium' | 'high' | 'critical'> = ['low', 'medium', 'high', 'critical'];
        const safeSeverity = allowedSeverities.includes(issueSeverity) ? issueSeverity : 'medium';

        logPayload.hasIssue = issueActive;
        if (issueActive) {
          const cappedDamage = damageMedia.filter((m) => typeof m === 'string' && m.length <= 900000).slice(0, 30);
          logPayload.issueTypes = (issueTypes.length > 0 ? issueTypes : ['BLOCKAGE ON GREASE TRAP']).slice(0, 20);
          logPayload.issueSeverity = safeSeverity;
          logPayload.issueDetails = issueDetails.trim().slice(0, 5000);
          logPayload.notifyManagement = notifyManagement;
          logPayload.notifyClient = notifyClient;
          logPayload.damagePhotos = cappedDamage;
          logPayload.damageMediaMeta = buildAlignedMediaMeta(cappedDamage, damageMediaMeta).slice(0, 30);
        } else {
          logPayload.issueTypes = [];
          logPayload.issueSeverity = 'low';
          logPayload.issueDetails = '';
          logPayload.notifyManagement = false;
          logPayload.notifyClient = false;
          logPayload.damagePhotos = [];
          logPayload.damageMediaMeta = [];
        }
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

      const linkedReqIdToSync = (
        existingSourceDoc?.serviceRequestId ||
        defaultServiceRequestId ||
        ''
      ).trim().slice(0, 150);
      if (linkedReqIdToSync) {
        logPayload.serviceRequestId = linkedReqIdToSync;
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

      // Multi-pass 1 MB Firestore safety compression
      if (visitStatus === 'done') {
        const encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
        const sizeOf = (obj: any) => {
          const j = JSON.stringify(obj);
          return encoder ? encoder.encode(j).length : j.length;
        };

        if (sizeOf(stripUndefinedDeep(logPayload)) > 720 * 1024) {
          logPayload.beforeMedia = await Promise.all(
            (logPayload.beforeMedia || []).map((m) => (m.startsWith('data:image/') ? compressImage(m, 640, 0.42) : m))
          );
          logPayload.afterMedia = await Promise.all(
            (logPayload.afterMedia || []).map((m) => (m.startsWith('data:image/') ? compressImage(m, 640, 0.42) : m))
          );
          logPayload.damagePhotos = await Promise.all(
            (logPayload.damagePhotos || []).map((m) => (m.startsWith('data:image/') ? compressImage(m, 640, 0.42) : m))
          );
          logPayload.beforePicture = pickCover(logPayload.beforeMedia);
          logPayload.afterPicture = pickCover(logPayload.afterMedia);
        }
        if (sizeOf(stripUndefinedDeep(logPayload)) > 780 * 1024) {
          logPayload.beforeMedia = await Promise.all(
            (logPayload.beforeMedia || []).map((m) => (m.startsWith('data:image/') ? compressImage(m, 480, 0.34) : m))
          );
          logPayload.afterMedia = await Promise.all(
            (logPayload.afterMedia || []).map((m) => (m.startsWith('data:image/') ? compressImage(m, 480, 0.34) : m))
          );
          logPayload.damagePhotos = await Promise.all(
            (logPayload.damagePhotos || []).map((m) => (m.startsWith('data:image/') ? compressImage(m, 480, 0.34) : m))
          );
          logPayload.beforePicture = pickCover(logPayload.beforeMedia);
          logPayload.afterPicture = pickCover(logPayload.afterMedia);
        }
        if (sizeOf(stripUndefinedDeep(logPayload)) > 820 * 1024) {
          if (logPayload.beforeMedia && logPayload.beforeMedia.length > 0) logPayload.beforePicture = '';
          if (logPayload.afterMedia && logPayload.afterMedia.length > 0) logPayload.afterPicture = '';
        }
        if (sizeOf(stripUndefinedDeep(logPayload)) > 880 * 1024) {
          showAppToast(
            isAr
              ? 'حجم الصور يتجاوز الحد الأقصى لسجل واحد (1 ميجابايت). يرجى تقليل عدد الملفات.'
              : 'Uploaded photos/videos exceed 1 MB per-visit limit. Please remove a file and try again.',
            'warning'
          );
          setIsSaving(false);
          return;
        }
      }

      const cleanPayload = stripUndefinedDeep(logPayload);

      if (!isAppOnlineNow()) {
        const queued = getQueuedServiceLogs();
        const item: QueuedServiceLog = {
          id: `offline_temp_log_${Date.now()}`,
          docIdToSave,
          logPayload: cleanPayload as any,
        };
        saveQueuedServiceLogs([...queued, item]);
        showAppToast(
          isAr ? 'تم حفظ الزيارة محلياً وستتم المزامنة تلقائياً.' : 'Visit saved offline. Will sync automatically.',
          'info'
        );
      } else {
        let savedId = docIdToSave || '';
        if (docIdToSave) {
          await strictSetDocToCloud(doc(db, 'service_logs', docIdToSave), cleanPayload as any);
        } else {
          const created = await strictAddDocToCloud(serviceLogsRef, cleanPayload as any);
          savedId = created.id;
        }

        if (visitStatus === 'done') {
          try {
            const currentMostRecent = selectedClient.mostRecentVisit || '';
            if (!currentMostRecent || canonicalDate > currentMostRecent) {
              await strictUpdateDocToCloud(doc(db, 'clients', targetClientId), {
                mostRecentVisit: canonicalDate,
              });
            }
          } catch {
            // non-blocking
          }
        }

        const linkedReqIdToSync = (
          existingSourceDoc?.serviceRequestId ||
          defaultServiceRequestId ||
          ''
        ).trim().slice(0, 150);

        if (linkedReqIdToSync && (visitStatus === 'done' || visitStatus === 'cancelled')) {
          try {
            const syncNow = new Date().toISOString();
            await strictUpdateDocToCloud(doc(db, 'service_requests', linkedReqIdToSync), {
              status: visitStatus === 'done' ? 'completed' : 'cancelled',
              linkedServiceLogId: savedId,
              ...(visitStatus === 'done' ? { completedAt: syncNow } : {}),
              updatedAt: syncNow,
            });
          } catch {
            // non-blocking
          }
        }

        recordStaffAction(
          currentUser,
          'Saved Service Log',
          `${selectedClient.name} (${canonicalDate})`,
          'service_log_save'
        );

        showAppToast(
          isAr ? `تم حفظ سجل زيارة ${selectedClient.name}!` : `Visit saved for ${selectedClient.name}!`,
          'success'
        );
      }

      onSaveSuccess?.({
        clientId: targetClientId,
        dateStr: canonicalDate,
        status: visitStatus,
        serviceRequestId: existingSourceDoc?.serviceRequestId || defaultServiceRequestId,
      });

      if (saveAnother) {
        setJustSavedClient(getClientLabel(selectedClient));
        setSelectedClientId('');
        setClientSearch('');
        setBeforeMedia([]);
        setAfterMedia([]);
        setBeforeMediaMeta([]);
        setAfterMediaMeta([]);
        setNotes('');
        setShowSignOffDrawer(false);
        setIsSigned(true);
        setSigneeName('');
        setSignatureData('');
        setUnsignedReasonDetails('');
        setShowIssueDrawer(false);
        setHasIssue(false);
        setIssueDetails('');
        setDamageMedia([]);
        setDamageMediaMeta([]);
      } else {
        setIsSaving(false);
        await new Promise((r) => setTimeout(r, 720));
        onClose();
      }
    } catch (err: any) {
      const classified = classifyFirestoreError(err);
      if (classified.category === 'network' || classified.category === 'quota' || !isAppOnlineNow()) {
        showAppToast(
          isAr ? 'تعذر الاتصال بالإنترنت. يرجى المحاولة مرة أخرى.' : 'Network unavailable. Please check connection and retry.',
          'warning'
        );
      } else {
        console.error('QuickVisitLogModal save error:', err);
        showAppToast(
          isAr
            ? `تعذر حفظ الزيارة (${classified.code || 'خطأ'}). يرجى التحقق من البيانات والمحاولة مرة أخرى.`
            : `Could not save visit (${classified.code || 'error'}). Please check inputs and try again.`,
          'error'
        );
      }
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  const todayStr = getLocalDateStr();
  const yesterdayStr = getYesterdayDateStr();
  const tomorrowStr = getTomorrowDateStr();

  const quickNotePresets = isAr
    ? ['تم تنظيف المصيدة بالكامل', 'ضخ وتفريغ وغسل الفلاتر', 'زيارة دورية مكتملة']
    : ['Trap cleaned & flushed', 'Pumped & filters washed', 'Routine visit completed'];

  const cancelReasonPresets = isAr
    ? ['الموقع مغلق', 'العميل طلب التأجيل', 'تعذر الدخول للموقع', 'لا توجد حاجة للخدمة اليوم']
    : ['Location closed', 'Client requested skip', 'No access to site', 'Not needed today'];

  return (
    <>
      <div
        className="fixed inset-0 z-[85] flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-sm sm:p-4 animate-fade-in"
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-visit-modal-title"
      >
        <div
          className="bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl w-full max-w-xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col max-h-[94vh] sm:max-h-[90vh] overflow-hidden"
          dir={isAr ? 'rtl' : 'ltr'}
        >
          {/* Compact Header */}
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0 bg-white dark:bg-slate-900">
            <div className="min-w-0">
              <h2 id="quick-visit-modal-title" className="text-base font-bold text-slate-900 dark:text-white tracking-tight">
                {isAr ? 'تسجيل زيارة جديدة' : 'New Visit Log'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {!selectedClient
                  ? isAr
                    ? 'اختر التاريخ والعميل للبدء'
                    : 'Pick the date and client to start'
                  : isAr
                    ? 'أكد الحالة ثم اضغط حفظ'
                    : 'Confirm status & optional details, then tap Save'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              aria-label={isAr ? 'إغلاق' : 'Close'}
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
            <div className="p-5 overflow-y-auto space-y-5 flex-1">
              {justSavedClient && (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 flex items-center justify-between gap-2 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
                  <span className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>
                      {isAr ? `تم حفظ ${justSavedClient}. اختر العميل التالي:` : `Saved ${justSavedClient}. Pick next client:`}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setJustSavedClient('')}
                    className="text-emerald-700 dark:text-emerald-300 hover:underline cursor-pointer text-[11px]"
                  >
                    {isAr ? 'إخفاء' : 'Dismiss'}
                  </button>
                </div>
              )}

              {isReadOnly && (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    {isAr
                      ? 'حسابك في وضع القراءة فقط.'
                      : 'Read-only account. Adding visit logs is limited to field staff and managers.'}
                  </span>
                </div>
              )}

              {/* STEP 1A: DATE ROW */}
              <section className="space-y-2">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-400 block">
                  {isAr ? 'التاريخ' : 'Visit Date'}
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { label: isAr ? 'اليوم' : 'Today', val: todayStr },
                    { label: isAr ? 'أمس' : 'Yesterday', val: yesterdayStr },
                    { label: isAr ? 'غداً' : 'Tomorrow', val: tomorrowStr },
                  ].map((d) => (
                    <button
                      key={d.val}
                      type="button"
                      onClick={() => setVisitDate(d.val)}
                      className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        visitDate === d.val
                          ? 'bg-slate-900 dark:bg-indigo-600 text-white border-slate-900 dark:border-indigo-600'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                  <input
                    type="date"
                    value={visitDate}
                    onChange={(e) => setVisitDate(e.target.value)}
                    required
                    aria-label={isAr ? 'اختر التاريخ' : 'Pick date'}
                    className="min-h-[42px] px-2.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                {selectedOffDay && (
                  <p className="text-xs text-amber-700 dark:text-amber-300 flex items-center gap-1.5 pt-0.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {isAr
                        ? `ملاحظة: عطلة رسمية (${selectedOffDay.reason}).`
                        : `Company off-day: ${selectedOffDay.reason}`}
                    </span>
                  </p>
                )}
              </section>

              {/* STEP 1B: CLIENT PICKER (Collapses cleanly to 1 line once selected) */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                    {isAr ? 'العميل' : 'Client'}
                  </label>
                  {selectedClient && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedClientId('');
                        setClientSearch('');
                      }}
                      className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      {isAr ? 'تغيير العميل' : 'Change'}
                    </button>
                  )}
                </div>

                {selectedClient ? (
                  <div className="p-3.5 rounded-xl border border-indigo-300 dark:border-indigo-700 bg-indigo-50/50 dark:bg-indigo-950/30 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {getClientLabel(selectedClient)}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{selectedClient.location || 'Al Ain'}</span>
                        <span aria-hidden="true">·</span>
                        <span>{selectedClient.serviceType}</span>
                        {clientTrapCount > 1 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-300">
                              {clientTrapCount} {isAr ? 'مصائد' : 'Traps'}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    <CheckCircle2 className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  </div>
                ) : (
                  <div className="space-y-3">
                    {scheduledForDateClients.length > 0 && (
                      <div className="space-y-1.5">
                        <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
                          {isAr
                            ? `المجدولين (${visitDate === todayStr ? 'اليوم' : formatDateDDMMYYYY(visitDate)}):`
                            : `Due on ${visitDate === todayStr ? 'Today' : formatDateDDMMYYYY(visitDate)} (tap to pick):`}
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {scheduledForDateClients.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => setSelectedClientId(c.id || '')}
                              className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-indigo-500 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-xs font-semibold text-slate-800 dark:text-slate-200 transition cursor-pointer"
                            >
                              {getClientLabel(c)}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={clientSearch}
                        onChange={(e) => setClientSearch(e.target.value)}
                        placeholder={isAr ? 'اكتب اسم العميل أو الفرع أو المنطقة...' : 'Search client name, branch, or area...'}
                        className="w-full min-h-[44px] pl-10 pr-9 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      {clientSearch && (
                        <button
                          type="button"
                          onClick={() => setClientSearch('')}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                          aria-label="Clear search"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    <div className="border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800 max-h-60 overflow-y-auto bg-white dark:bg-slate-900">
                      {filteredClients.length === 0 ? (
                        <div className="p-6 text-center text-xs text-slate-400">
                          {isAr ? 'لا يوجد عملاء مطابقين.' : 'No matching clients found.'}
                        </div>
                      ) : (
                        filteredClients.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => setSelectedClientId(c.id || '')}
                            className="w-full min-h-[48px] px-3.5 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/70 transition flex items-center justify-between gap-3 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {getClientLabel(c)}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                {c.location || 'Al Ain'}
                                {c.serviceType ? ` · ${c.serviceType}` : ''}
                              </div>
                            </div>
                            <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 shrink-0">
                              {isAr ? 'اختيار' : 'Select'}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </section>

              {/* STEP 2: ONLY SHOWN ONCE CLIENT IS SELECTED — KEEPS SCREEN SUPER SIMPLE */}
              {selectedClient && (
                <div className="space-y-5 pt-4 border-t border-slate-100 dark:border-slate-800 animate-fade-in">
                  {/* Outcome 3-way Selector */}
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-400 block">
                      {isAr ? 'حالة الزيارة' : 'What happened?'}
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => setVisitStatus('done')}
                        className={`min-h-[52px] p-2.5 rounded-xl border text-center transition cursor-pointer flex flex-col items-center justify-center gap-1 ${
                          visitStatus === 'done'
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-500 text-emerald-800 dark:text-emerald-200 ring-1 ring-emerald-500'
                            : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700/60'
                        }`}
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span className="text-xs font-bold">{isAr ? 'تم التنفيذ' : 'Done'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setVisitStatus('rescheduled')}
                        className={`min-h-[52px] p-2.5 rounded-xl border text-center transition cursor-pointer flex flex-col items-center justify-center gap-1 ${
                          visitStatus === 'rescheduled'
                            ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-500 text-indigo-800 dark:text-indigo-200 ring-1 ring-indigo-500'
                            : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700/60'
                        }`}
                      >
                        <Calendar className="w-4 h-4" />
                        <span className="text-xs font-bold">{isAr ? 'جدولة موعد' : 'Plan Visit'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setVisitStatus('cancelled')}
                        className={`min-h-[52px] p-2.5 rounded-xl border text-center transition cursor-pointer flex flex-col items-center justify-center gap-1 ${
                          visitStatus === 'cancelled'
                            ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-500 text-rose-800 dark:text-rose-200 ring-1 ring-rose-500'
                            : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700/60'
                        }`}
                      >
                        <XCircle className="w-4 h-4" />
                        <span className="text-xs font-bold">{isAr ? 'ملغي / تخطي' : 'Skipped'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Time In / Time Out (for Done & Plan Visit) */}
                  {visitStatus !== 'cancelled' && (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                              {visitStatus === 'done' ? (isAr ? 'وقت الدخول' : 'Time In') : isAr ? 'من الساعة' : 'From'}
                            </label>
                            {visitStatus === 'done' && (
                              <button
                                type="button"
                                onClick={() => setTimeIn(getCurrentHHMM())}
                                className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                              >
                                {isAr ? 'الآن' : 'Now'}
                              </button>
                            )}
                          </div>
                          <input
                            type="time"
                            value={timeIn}
                            onChange={(e) => setTimeIn(e.target.value)}
                            className="w-full min-h-[42px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                              {visitStatus === 'done' ? (isAr ? 'وقت الخروج' : 'Time Out') : isAr ? 'إلى الساعة' : 'To'}
                            </label>
                            {visitStatus === 'done' && (
                              <button
                                type="button"
                                onClick={() => setTimeOut(getCurrentHHMM())}
                                className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                              >
                                {isAr ? 'الآن' : 'Now'}
                              </button>
                            )}
                          </div>
                          <input
                            type="time"
                            value={timeOut}
                            onChange={(e) => setTimeOut(e.target.value)}
                            className="w-full min-h-[42px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>
                      </div>

                      {/* Detected Photo Times (Old Feature — clickable time chips) */}
                      {visitStatus === 'done' && (beforeMediaMeta.length > 0 || afterMediaMeta.length > 0) && (
                        <div className="p-2.5 bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 rounded-xl space-y-1.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-indigo-950 dark:text-indigo-200 flex items-center gap-1.5 text-[11px]">
                              <Clock className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                              <span>{isAr ? 'أوقات الصور المكتشفة:' : 'Detected Photo Times:'}</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                if (beforeMediaMeta[0]?.time24) setTimeIn(beforeMediaMeta[0].time24);
                                if (afterMediaMeta[0]?.time24) setTimeOut(afterMediaMeta[0].time24);
                              }}
                              className="px-2 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-semibold text-[10px] cursor-pointer shrink-0"
                            >
                              {isAr ? 'تطبيق الكل' : 'Apply All'}
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {beforeMediaMeta.map((meta, idx) =>
                              meta.time24 ? (
                                <button
                                  key={`bm-${idx}`}
                                  type="button"
                                  onClick={() => setTimeIn(meta.time24)}
                                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 text-slate-700 dark:text-slate-200 font-mono text-[10px] hover:border-indigo-500 cursor-pointer"
                                  title={isAr ? 'تعيين كوقت دخول' : 'Set as Time In'}
                                >
                                  B#{idx + 1}: <strong>{meta.time24}</strong>
                                </button>
                              ) : null
                            )}
                            {afterMediaMeta.map((meta, idx) =>
                              meta.time24 ? (
                                <button
                                  key={`am-${idx}`}
                                  type="button"
                                  onClick={() => setTimeOut(meta.time24)}
                                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 text-slate-700 dark:text-slate-200 font-mono text-[10px] hover:border-emerald-500 cursor-pointer"
                                  title={isAr ? 'تعيين كوقت خروج' : 'Set as Time Out'}
                                >
                                  A#{idx + 1}: <strong>{meta.time24}</strong>
                                </button>
                              ) : null
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Before & After Proof Media (with multi-trap + video + lightbox) */}
                  {visitStatus === 'done' && (
                    <div className="space-y-3">
                      {clientTrapCount > 1 && (
                        <div className="p-2.5 bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl space-y-1.5">
                          <span className="block text-[11px] font-semibold text-amber-900 dark:text-amber-300">
                            {isAr ? 'تغطية المصائد:' : 'Trap Coverage:'}
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {trapIndices.map((tNum) => {
                              const hasB = beforeMediaMeta.some((m) => m.trapNumber === tNum);
                              const hasA = afterMediaMeta.some((m) => m.trapNumber === tNum);
                              return (
                                <span
                                  key={tNum}
                                  className={`px-2 py-1 rounded-lg border text-[10px] font-bold font-mono inline-flex items-center gap-1.5 ${
                                    hasB && hasA
                                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
                                      : 'bg-white dark:bg-slate-900 border-amber-200 dark:border-amber-800 text-slate-700 dark:text-slate-200'
                                  }`}
                                >
                                  <span>{getTrapDisplayLabel(selectedClient, tNum, isAr)}</span>
                                  <span className={hasB ? 'text-amber-600' : 'text-slate-300'}>{hasB ? '✓B' : '○B'}</span>
                                  <span className={hasA ? 'text-emerald-600' : 'text-slate-300'}>{hasA ? '✓A' : '○A'}</span>
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {/* Before Card */}
                        <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 space-y-2.5">
                          <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200">
                            <span>{isAr ? 'قبل العمل' : 'Before Photos'}</span>
                            <span className="font-mono tabular-nums text-amber-600 dark:text-amber-400">
                              {beforeMedia.length}
                            </span>
                          </div>

                          {clientTrapCount > 1 && (
                            <div className="flex flex-wrap gap-1">
                              {trapIndices.map((tNum) => (
                                <button
                                  key={tNum}
                                  type="button"
                                  onClick={() => setSelectedBeforeTrap(tNum)}
                                  className={`px-2 py-1 rounded-lg text-[10px] font-bold font-mono cursor-pointer ${
                                    selectedBeforeTrap === tNum
                                      ? 'bg-amber-600 text-white'
                                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                                  }`}
                                >
                                  #{tNum}
                                </button>
                              ))}
                            </div>
                          )}

                          {beforeMedia.length > 0 && (
                            <div className="grid grid-cols-2 gap-1.5">
                              {beforeMedia.map((src, idx) => {
                                const assignedTrap = beforeMediaMeta[idx]?.trapNumber || 1;
                                return (
                                  <div
                                    key={idx}
                                    className="relative aspect-video rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-950"
                                  >
                                    {isVideoUrl(src) ? (
                                      <video src={src} controls className="w-full h-full object-cover" />
                                    ) : (
                                      <img
                                        src={src}
                                        alt={`Before ${idx + 1}`}
                                        onClick={() =>
                                          setPhotoInspector({
                                            isOpen: true,
                                            photoUrl: src,
                                            caption: `Before #${idx + 1}`,
                                          })
                                        }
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
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setBeforeMedia((prev) => prev.filter((_, i) => i !== idx));
                                        setBeforeMediaMeta((prev) =>
                                          buildAlignedMediaMeta(beforeMedia, prev).filter((_, i) => i !== idx)
                                        );
                                      }}
                                      className="absolute top-1 right-1 p-1 rounded-full bg-black/70 text-white hover:bg-rose-600 cursor-pointer z-10"
                                      aria-label="Remove"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          <div className="grid grid-cols-2 gap-2">
                            <label className="min-h-[44px] flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer transition">
                              <Camera className="w-3.5 h-3.5 text-slate-500" />
                              <span>{isAr ? 'كاميرا' : 'Camera'}</span>
                              <input
                                type="file"
                                accept="image/*,video/*"
                                capture="environment"
                                multiple
                                onChange={(e) => handleMediaUpload(e, 'before')}
                                className="hidden"
                              />
                            </label>
                            <label className="min-h-[44px] flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer transition">
                              <Upload className="w-3.5 h-3.5 text-slate-500" />
                              <span>{isAr ? 'المعرض' : 'Gallery'}</span>
                              <input
                                type="file"
                                accept="image/*,video/*"
                                multiple
                                onChange={(e) => handleMediaUpload(e, 'before')}
                                className="hidden"
                              />
                            </label>
                          </div>
                        </div>

                        {/* After Card */}
                        <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 space-y-2.5">
                          <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200">
                            <span>{isAr ? 'بعد العمل' : 'After Photos'}</span>
                            <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                              {afterMedia.length}
                            </span>
                          </div>

                          {clientTrapCount > 1 && (
                            <div className="flex flex-wrap gap-1">
                              {trapIndices.map((tNum) => (
                                <button
                                  key={tNum}
                                  type="button"
                                  onClick={() => setSelectedAfterTrap(tNum)}
                                  className={`px-2 py-1 rounded-lg text-[10px] font-bold font-mono cursor-pointer ${
                                    selectedAfterTrap === tNum
                                      ? 'bg-emerald-600 text-white'
                                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                                  }`}
                                >
                                  #{tNum}
                                </button>
                              ))}
                            </div>
                          )}

                          {afterMedia.length > 0 && (
                            <div className="grid grid-cols-2 gap-1.5">
                              {afterMedia.map((src, idx) => {
                                const assignedTrap = afterMediaMeta[idx]?.trapNumber || 1;
                                return (
                                  <div
                                    key={idx}
                                    className="relative aspect-video rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-950"
                                  >
                                    {isVideoUrl(src) ? (
                                      <video src={src} controls className="w-full h-full object-cover" />
                                    ) : (
                                      <img
                                        src={src}
                                        alt={`After ${idx + 1}`}
                                        onClick={() =>
                                          setPhotoInspector({
                                            isOpen: true,
                                            photoUrl: src,
                                            caption: `After #${idx + 1}`,
                                          })
                                        }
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
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setAfterMedia((prev) => prev.filter((_, i) => i !== idx));
                                        setAfterMediaMeta((prev) =>
                                          buildAlignedMediaMeta(afterMedia, prev).filter((_, i) => i !== idx)
                                        );
                                      }}
                                      className="absolute top-1 right-1 p-1 rounded-full bg-black/70 text-white hover:bg-rose-600 cursor-pointer z-10"
                                      aria-label="Remove"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          <div className="grid grid-cols-2 gap-2">
                            <label className="min-h-[44px] flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-emerald-400 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer transition">
                              <Camera className="w-3.5 h-3.5 text-slate-500" />
                              <span>{isAr ? 'كاميرا' : 'Camera'}</span>
                              <input
                                type="file"
                                accept="image/*,video/*"
                                capture="environment"
                                multiple
                                onChange={(e) => handleMediaUpload(e, 'after')}
                                className="hidden"
                              />
                            </label>
                            <label className="min-h-[44px] flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-emerald-400 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer transition">
                              <Upload className="w-3.5 h-3.5 text-slate-500" />
                              <span>{isAr ? 'المعرض' : 'Gallery'}</span>
                              <input
                                type="file"
                                accept="image/*,video/*"
                                multiple
                                onChange={(e) => handleMediaUpload(e, 'after')}
                                className="hidden"
                              />
                            </label>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Quick Note Presets + Notes Input */}
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-400 block">
                      {visitStatus === 'cancelled'
                        ? isAr
                          ? 'سبب الإلغاء (اختياري)'
                          : 'Reason / Note (Optional)'
                        : isAr
                          ? 'ملاحظات (اختياري)'
                          : 'Notes (Optional)'}
                    </label>
                    {(visitStatus === 'done' || visitStatus === 'cancelled') && (
                      <div className="flex flex-wrap gap-1.5">
                        {(visitStatus === 'done' ? quickNotePresets : cancelReasonPresets).map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setNotes(preset)}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition cursor-pointer ${
                              notes === preset
                                ? 'bg-slate-900 dark:bg-indigo-600 text-white border-slate-900 dark:border-indigo-600'
                                : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                            }`}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                    )}
                    <textarea
                      rows={2}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder={
                        visitStatus === 'rescheduled'
                          ? isAr
                            ? 'تعليمات للفريق (اختياري)...'
                            : 'Team note or arrival instruction (optional)...'
                          : isAr
                            ? 'أضف ملاحظة مختصرة (اختياري)...'
                            : 'Add a quick note (optional)...'
                      }
                      className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
                    />
                  </div>

                  {/* Optional Expandable Drawers (All old Sign-off & Issue Reporting features, 0 visual noise when collapsed) */}
                  {visitStatus === 'done' && (
                    <div className="space-y-3 pt-1">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setShowSignOffDrawer((prev) => !prev)}
                          className={`min-h-[42px] px-3.5 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                            showSignOffDrawer
                              ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-400 text-indigo-700 dark:text-indigo-300'
                              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          <PenTool className="w-3.5 h-3.5" />
                          <span>{isAr ? 'توقيع العميل' : 'Client Sign-off'}</span>
                          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showSignOffDrawer ? 'rotate-180' : ''}`} />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            const nextOpen = !showIssueDrawer;
                            setShowIssueDrawer(nextOpen);
                            if (nextOpen && !hasIssue) {
                              setHasIssue(true);
                            }
                          }}
                          className={`min-h-[42px] px-3.5 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                            showIssueDrawer || hasIssue
                              ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-400 text-rose-700 dark:text-rose-300'
                              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>{isAr ? 'الإبلاغ عن مشكلة' : 'Report Issue'}</span>
                          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showIssueDrawer ? 'rotate-180' : ''}`} />
                        </button>
                      </div>

                      {/* SIGN-OFF DRAWER (Signed + Unsigned Reasons) */}
                      {showSignOffDrawer && (
                        <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 space-y-3 animate-fade-in">
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => setIsSigned(true)}
                              className={`min-h-[40px] py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border cursor-pointer ${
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
                              className={`min-h-[40px] py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border cursor-pointer ${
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
                            <div className="space-y-2.5">
                              <input
                                type="text"
                                value={signeeName}
                                onChange={(e) => setSigneeName(e.target.value)}
                                placeholder={isAr ? 'اسم ممثل العميل (مثال: أحمد مدير المطعم)' : 'Client representative name'}
                                className="w-full min-h-[42px] px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white"
                              />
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
                                  className="w-full h-28 cursor-crosshair block touch-none"
                                />
                                <button
                                  type="button"
                                  onClick={clearCanvas}
                                  className="absolute bottom-2 right-2 text-[11px] font-semibold bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600 px-2.5 py-1 rounded-lg border border-slate-200 cursor-pointer"
                                >
                                  {isAr ? 'مسح' : 'Clear'}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-2.5">
                              <select
                                value={unsignedReasonCategory}
                                onChange={(e) => setUnsignedReasonCategory(e.target.value)}
                                className="w-full min-h-[42px] px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-800 dark:text-white"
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
                              <input
                                type="text"
                                value={unsignedReasonDetails}
                                onChange={(e) => setUnsignedReasonDetails(e.target.value)}
                                placeholder={isAr ? 'تفاصيل إضافية (اختياري)...' : 'Additional details (optional)...'}
                                className="w-full min-h-[40px] px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white"
                              />
                            </div>
                          )}
                        </div>
                      )}

                      {/* ISSUE REPORTING DRAWER (All 6 types + Severity + Damage Photos + Notify) */}
                      {showIssueDrawer && (
                        <div className="p-3.5 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/30 space-y-3 animate-fade-in">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-rose-900 dark:text-rose-200">
                              {isAr ? 'تفاصيل العطل أو الانسداد' : 'Issue / Damage Details'}
                            </span>
                            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={hasIssue}
                                onChange={(e) => setHasIssue(e.target.checked)}
                                className="rounded text-rose-600"
                              />
                              <span>{isAr ? 'تفعيل البلاغ' : 'Include issue'}</span>
                            </label>
                          </div>

                          {hasIssue && (
                            <>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                {[
                                  { id: 'BLOCKAGE ON MAIN DRAINAGE', en: 'Blockage on Main Drainage', ar: 'انسداد في الصرف الرئيسي' },
                                  { id: 'DAMAGED GREASE TRAP', en: 'Damaged Grease Trap', ar: 'تلف / كسر في المصيدة' },
                                  { id: 'BLOCKAGE ON GREASE TRAP', en: 'Blockage on Grease Trap', ar: 'انسداد في المصيدة' },
                                  { id: 'HIGH OIL & GREASE OVERFLOW', en: 'Oil & Grease Overflow', ar: 'فيضان زيوت وشحوم' },
                                  { id: 'ODOR / LEAKAGE DETECTED', en: 'Odor / Leakage', ar: 'تسريب أو روائح' },
                                  { id: 'MISSING BAFFLE / COVER', en: 'Missing Baffle / Cover', ar: 'غطاء أو حاجز مفقود' },
                                ].map((item) => {
                                  const active = issueTypes.includes(item.id);
                                  return (
                                    <button
                                      key={item.id}
                                      type="button"
                                      onClick={() =>
                                        setIssueTypes((prev) =>
                                          active ? prev.filter((x) => x !== item.id) : [...prev, item.id]
                                        )
                                      }
                                      className={`p-2 rounded-lg text-left text-[11px] font-semibold flex items-center gap-2 border cursor-pointer ${
                                        active
                                          ? 'bg-rose-600 text-white border-rose-700'
                                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-rose-200 dark:border-rose-800'
                                      }`}
                                    >
                                      <Check className={`w-3.5 h-3.5 shrink-0 ${active ? 'opacity-100' : 'opacity-20'}`} />
                                      <span>{isAr ? item.ar : item.en}</span>
                                    </button>
                                  );
                                })}
                              </div>

                              {/* Severity */}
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
                                placeholder={isAr ? 'وصف المشكلة والإجراء المطلوب...' : 'Describe the issue and recommended fix...'}
                                className="w-full p-2.5 bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-slate-900 dark:text-white resize-none"
                              />

                              {/* Damage Photos */}
                              <div className="space-y-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <label className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 hover:border-rose-400 rounded-xl text-xs font-semibold text-rose-700 dark:text-rose-300 cursor-pointer">
                                    <Camera className="w-3.5 h-3.5" />
                                    <span>{isAr ? 'تصوير العطل' : 'Damage Camera'}</span>
                                    <input
                                      type="file"
                                      accept="image/*"
                                      capture="environment"
                                      multiple
                                      onChange={(e) => handleMediaUpload(e, 'damage')}
                                      className="hidden"
                                    />
                                  </label>
                                  <label className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-900 border border-dashed border-rose-300 hover:border-rose-500 rounded-xl text-xs font-semibold text-rose-800 dark:text-rose-300 cursor-pointer">
                                    <Upload className="w-3.5 h-3.5" />
                                    <span>
                                      {isAr ? 'رفع من المعرض' : 'Damage Gallery'} ({damageMedia.length})
                                    </span>
                                    <input
                                      type="file"
                                      accept="image/*"
                                      multiple
                                      onChange={(e) => handleMediaUpload(e, 'damage')}
                                      className="hidden"
                                    />
                                  </label>
                                </div>
                                {damageMedia.length > 0 && (
                                  <div className="grid grid-cols-3 gap-2">
                                    {damageMedia.map((photo, pIdx) => (
                                      <div
                                        key={pIdx}
                                        className="relative rounded-lg overflow-hidden border border-rose-300 aspect-video bg-slate-950"
                                      >
                                        <img
                                          src={photo}
                                          alt={`Damage ${pIdx + 1}`}
                                          onClick={() =>
                                            setPhotoInspector({
                                              isOpen: true,
                                              photoUrl: photo,
                                              caption: `Damage #${pIdx + 1}`,
                                            })
                                          }
                                          className="w-full h-full object-cover cursor-pointer"
                                          referrerPolicy="no-referrer"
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

                              {/* Notify Management & Client Portal */}
                              <div className="grid grid-cols-2 gap-2">
                                <label className="flex items-center gap-2 bg-white dark:bg-slate-900 p-2 rounded-xl border border-rose-200 dark:border-rose-800 cursor-pointer text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                                  <input
                                    type="checkbox"
                                    checked={notifyManagement}
                                    onChange={(e) => setNotifyManagement(e.target.checked)}
                                    className="rounded text-rose-600"
                                  />
                                  <Bell className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                                  <span>{isAr ? 'إخطار الإدارة' : 'Notify Management'}</span>
                                </label>
                                <label className="flex items-center gap-2 bg-white dark:bg-slate-900 p-2 rounded-xl border border-rose-200 dark:border-rose-800 cursor-pointer text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                                  <input
                                    type="checkbox"
                                    checked={notifyClient}
                                    onChange={(e) => setNotifyClient(e.target.checked)}
                                    className="rounded text-rose-600"
                                  />
                                  <Send className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                                  <span>{isAr ? 'بوابة العميل' : 'Notify Client'}</span>
                                </label>
                              </div>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Sticky Bottom Action Bar */}
            <div className="px-5 py-3.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>

              {!isReadOnly && (
                <>
                  <SaveActionButton
                    type="submit"
                    isLoading={isSaving && saveAnotherRef.current}
                    isAr={isAr}
                    savingText={isAr ? 'جاري الحفظ...' : 'Saving...'}
                    savedText={isAr ? 'تم الحفظ' : 'Saved'}
                    disabled={isSaving || !selectedClientId}
                    onClick={() => {
                      saveAnotherRef.current = true;
                    }}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition cursor-pointer disabled:opacity-45 flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isAr ? 'حفظ وإضافة أخرى' : 'Save & Add Another'}</span>
                  </SaveActionButton>

                  <SaveActionButton
                    type="submit"
                    isLoading={isSaving && !saveAnotherRef.current}
                    isAr={isAr}
                    savingText={isAr ? 'جاري الحفظ...' : 'Saving visit...'}
                    savedText={isAr ? 'تم الحفظ' : 'Saved'}
                    disabled={isSaving || !selectedClientId}
                    onClick={() => {
                      saveAnotherRef.current = false;
                    }}
                    className="flex-1 min-h-[44px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-bold transition cursor-pointer disabled:opacity-45 flex items-center justify-center gap-2 shadow-xs whitespace-nowrap"
                  >
                    <Check className="w-4 h-4" />
                    <span>
                      {!selectedClientId
                        ? isAr
                          ? 'اختر العميل أولاً'
                          : 'Pick a client first'
                        : visitStatus === 'rescheduled'
                          ? isAr
                            ? 'حفظ في الجدول'
                            : 'Schedule Visit'
                          : isAr
                            ? 'حفظ الزيارة'
                            : 'Save Visit Log'}
                    </span>
                  </SaveActionButton>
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
                      ? 'مقاطع الفيديو يجب أن تكون أقل من 380 كيلوبايت.'
                      : 'Video clips must be under 380 KB.'
                    : isAr
                      ? 'يجب أن تكون الصور أقل من 15 ميجابايت.'
                      : 'Images must be under 15 MB.'}
                </span>
              </p>
              <button
                type="button"
                onClick={() => setLargeMediaWarning((prev) => ({ ...prev, isOpen: false }))}
                className="w-full min-h-[42px] py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl cursor-pointer"
              >
                {isAr ? 'فهمت' : 'Understood'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Photo Inspector Lightbox */}
      {photoInspector.isOpen && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/90 backdrop-blur-md p-4"
          onClick={() => setPhotoInspector({ isOpen: false, photoUrl: '', caption: '' })}
        >
          <div
            className="relative max-w-4xl w-full max-h-[90vh] flex flex-col items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setPhotoInspector({ isOpen: false, photoUrl: '', caption: '' })}
              className="absolute -top-11 right-0 p-2 text-white bg-white/10 hover:bg-white/20 rounded-full cursor-pointer"
              aria-label="Close preview"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={photoInspector.photoUrl}
              alt={photoInspector.caption || 'Inspection photo'}
              className="max-h-[80vh] w-auto object-contain rounded-xl border border-white/20"
            />
            {photoInspector.caption && (
              <div className="mt-2 px-3 py-1 rounded-lg bg-black/70 text-white text-xs font-mono">
                {photoInspector.caption}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
