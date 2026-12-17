import React, { useState, useEffect, useMemo } from 'react';
import { db, collection, doc, setDoc, query, where, getDocs, onSnapshot } from '../firebase';
import { Client, OffDay, ServiceLog, UserProfile } from '../types';
import { getQueuedServiceLogs, saveQueuedServiceLogs, QueuedServiceLog } from '../utils/OfflineSync';
import { useLanguage } from '../utils/LanguageContext';
import { Calendar, User, Clock, CheckCircle, XCircle, RefreshCw, X, AlertTriangle, CalendarOff, MessageSquare, Check, FileText, Download, Route, MapPin, Sparkles, ClipboardList, Search, Plus, ChevronLeft, ChevronRight, Grid, List, Maximize2, Phone, Navigation, Trash2, Eye } from 'lucide-react';
import WingiLogo from './WingiLogo';
import { WingiInlineLoader } from './WingiLoader';
import SaveActionButton from './SaveActionButton';
import OfficialComplianceCertificateSheet from './OfficialComplianceCertificateSheet';
import { downloadElementAsPdf, sendWhatsAppWithPdf } from '../utils/pdfGenerator';
import { canViewFinancials } from '../utils/roleUtils';
import { MunicipalLogBookModal } from './MunicipalLogBookModal';
import { requestPasswordDeletion } from '../utils/passwordConfirmService';
import { showAppToast, markSaveActionFailure } from '../utils/appToast';
import { formatDateDDMMYYYY, formatDateTimeDDMMYYYY } from '../utils/dateFormat';
import { getClientCoordinates, calculateDistanceKm, getLocalDateStr, getStopArrivalTime } from '../utils/locationUtils';
import {
  isSavedAndLoggedVisit,
  getEffectiveServiceLogDate,
  compareServiceLogsByDateDesc,
  normalizeServiceDateISO,
} from '../utils/serviceLogUtils';
import {
  computeScheduledVisits,
  parseLocalDate,
  formatLocalDateStr,
  batchCommitOperations,
  BatchMutationOp,
  upsertScheduledVisitInCloud,
  shiftScheduledVisitInCloud,
  syncDailyTripRouteMembership,
  sanitizeFirestoreWritePayload,
} from '../utils/scheduleEngine';
import ServiceLogModal, { ServiceLogModalTarget } from './ServiceLogModal';
import ClientLookupInput from './ClientLookupInput';

function optimizeDayRoute(items: ScheduledClean[]): ScheduledClean[] {
  if (items.length <= 1) return items;

  let depot = { lat: 24.1705, lng: 55.7601 };
  try {
    const saved = localStorage.getItem('wingi_depot_coords');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && typeof parsed.latitude === 'number' && typeof parsed.longitude === 'number') {
        depot = { lat: parsed.latitude, lng: parsed.longitude };
      }
    }
  } catch (e) {
    // ignore
  }

  const unvisited = [...items];
  const optimized: ScheduledClean[] = [];
  let currentLat = depot.lat;
  let currentLng = depot.lng;

  while (unvisited.length > 0) {
    let nearestIdx = 0;
    let minDist = Infinity;

    for (let i = 0; i < unvisited.length; i++) {
      const coords = getClientCoordinates(unvisited[i].client);
      const dist = calculateDistanceKm(currentLat, currentLng, coords.lat, coords.lng);
      if (dist < minDist) {
        minDist = dist;
        nearestIdx = i;
      }
    }

    const nextItem = unvisited.splice(nearestIdx, 1)[0];
    optimized.push(nextItem);
    const nextCoords = getClientCoordinates(nextItem.client);
    currentLat = nextCoords.lat;
    currentLng = nextCoords.lng;
  }

  return optimized;
}

interface CalendarViewProps {
  clients: Client[];
  offDays: OffDay[];
  serviceLogs: ServiceLog[];
  userRole?: string;
  currentUser?: UserProfile;
  onOpenQuickVisitLog?: (opts?: { date?: string; status?: 'done' | 'rescheduled' | 'cancelled' }) => void;
}

interface ScheduledClean {
  id: string; // client.id + originalDateStr
  originalDateStr: string; // YYYY-MM-DD
  currentDateStr: string; // YYYY-MM-DD
  date: Date;
  client: Client;
  isOffDay: boolean;
  offDayReason?: string;
  isOffDayShifted?: boolean;
  status: 'pending' | 'done' | 'cancelled' | 'rescheduled';
  log?: ServiceLog;
  isRecurringSlot?: boolean;
}

export default function CalendarView({ clients, offDays, serviceLogs, userRole = 'owner', currentUser, onOpenQuickVisitLog }: CalendarViewProps) {
  const { language } = useLanguage();
  const isTechnician = (userRole || '').toLowerCase().trim() === 'technician';
  const [selectedService, setSelectedService] = useState<ScheduledClean | null>(null);
  const [logModalTarget, setLogModalTarget] = useState<ServiceLogModalTarget | null>(null);
  const [offlineServiceLogs, setOfflineServiceLogs] = useState<QueuedServiceLog[]>(() => getQueuedServiceLogs());
  const [scheduleSearchQuery, setScheduleSearchQuery] = useState<string>('');

  useEffect(() => {
    const syncQueue = () => setOfflineServiceLogs(getQueuedServiceLogs());
    syncQueue();
    const interval = setInterval(syncQueue, 8000);
    window.addEventListener('wingi_queue_updated', syncQueue);
    const handleOpenAdvanced = (evt: Event) => {
      const detail = (evt as CustomEvent).detail as ServiceLogModalTarget | undefined;
      if (detail) {
        setSelectedService(detail);
        setLogModalTarget(detail);
      }
    };
    window.addEventListener('wingi-open-advanced-visit-modal', handleOpenAdvanced);
    return () => {
      clearInterval(interval);
      window.removeEventListener('wingi_queue_updated', syncQueue);
      window.removeEventListener('wingi-open-advanced-visit-modal', handleOpenAdvanced);
    };
  }, []);

  const [optimisticScheduledLogs, setOptimisticScheduledLogs] = useState<ServiceLog[]>([]);

  useEffect(() => {
    setOptimisticScheduledLogs((prev) =>
      prev.filter((opt) => {
        const optEff = getEffectiveServiceLogDate(opt) || normalizeServiceDateISO(opt.originalDate) || opt.originalDate;
        const matchedInCloud = serviceLogs.some((srv) => {
          if (opt.id && srv.id === opt.id && !opt.id.startsWith('temp_')) return true;
          const srvEff = getEffectiveServiceLogDate(srv) || normalizeServiceDateISO(srv.originalDate) || srv.originalDate;
          return srv.clientId === opt.clientId && srvEff === optEff && srv.updatedAt === opt.updatedAt;
        });
        return !matchedInCloud;
      })
    );
  }, [serviceLogs]);

  const combinedServiceLogs = useMemo<ServiceLog[]>(() => {
    const queuedAsLogs: ServiceLog[] = offlineServiceLogs.map((item) => ({
      id: item.id || `offline_temp_log_${Date.now()}`,
      clientId: item.logPayload.clientId,
      clientName: item.logPayload.clientName,
      originalDate: item.logPayload.originalDate,
      status: item.logPayload.status as any,
      comments: item.logPayload.comments,
      updatedAt: item.logPayload.updatedAt,
      timeIn: item.logPayload.timeIn,
      timeOut: item.logPayload.timeOut,
      beforeMedia: item.logPayload.beforeMedia,
      afterMedia: item.logPayload.afterMedia,
      beforeMediaMeta: item.logPayload.beforeMediaMeta,
      afterMediaMeta: item.logPayload.afterMediaMeta,
      beforePicture: item.logPayload.beforePicture,
      afterPicture: item.logPayload.afterPicture,
      isSigned: item.logPayload.isSigned,
      clientSigneeName: item.logPayload.clientSigneeName,
      clientSignature: item.logPayload.clientSignature,
      signedAt: item.logPayload.signedAt,
      unsignedReasonCategory: item.logPayload.unsignedReasonCategory,
      unsignedReasonDetails: item.logPayload.unsignedReasonDetails,
      rescheduledDate: item.logPayload.rescheduledDate,
      hasIssue: item.logPayload.hasIssue,
      issueTypes: item.logPayload.issueTypes,
      issueSeverity: item.logPayload.issueSeverity,
      issueDetails: item.logPayload.issueDetails,
      notifyManagement: item.logPayload.notifyManagement,
      notifyClient: item.logPayload.notifyClient,
      damagePhotos: item.logPayload.damagePhotos,
      damageMediaMeta: item.logPayload.damageMediaMeta,
      ...( { isOfflinePending: true } as any ),
    }));
    const overridden = new Set(
      queuedAsLogs.map((l) => `${l.clientId}_${normalizeServiceDateISO(l.originalDate) || l.originalDate}`)
    );
    const activeOptimistic = optimisticScheduledLogs.filter((opt) => {
      const optEff = getEffectiveServiceLogDate(opt) || normalizeServiceDateISO(opt.originalDate) || opt.originalDate;
      const inQueued = queuedAsLogs.some(
        (q) => q.clientId === opt.clientId && (getEffectiveServiceLogDate(q) || q.originalDate) === optEff
      );
      const inCloud = serviceLogs.some(
        (srv) =>
          (opt.id && srv.id === opt.id && !opt.id.startsWith('temp_')) ||
          (srv.clientId === opt.clientId &&
            (getEffectiveServiceLogDate(srv) || srv.originalDate) === optEff &&
            srv.updatedAt === opt.updatedAt)
      );
      return !inQueued && !inCloud;
    });
    return [
      ...activeOptimistic,
      ...queuedAsLogs,
      ...serviceLogs.filter(
        (l) => !overridden.has(`${l.clientId}_${normalizeServiceDateISO(l.originalDate) || l.originalDate}`)
      ),
    ];
  }, [serviceLogs, offlineServiceLogs, optimisticScheduledLogs]);

  // Only visits that have actually been saved and logged (excludes schedule-only / rescheduled slots)
  const loggedServiceLogs = React.useMemo(() => {
    return combinedServiceLogs.filter(isSavedAndLoggedVisit);
  }, [combinedServiceLogs]);

  // Tab and Logs Filtering states
  const [activeTab, setActiveTab] = useState<'schedule' | 'editor' | 'logs'>('schedule');
  const [showMunicipalLogBookModal, setShowMunicipalLogBookModal] = useState(false);
  const [logSearchQuery, setLogSearchQuery] = useState('');

  const [logStatusFilter, setLogStatusFilter] = useState<'all' | 'done' | 'cancelled'>('all');
  const [logDateRange, setLogDateRange] = useState<'all' | 'thisMonth' | 'lastMonth' | '30days' | '90days'>('all');
  const [logStartDate, setLogStartDate] = useState<string>('');
  const [logEndDate, setLogEndDate] = useState<string>('');
  const [showCustomHistoryDates, setShowCustomHistoryDates] = useState<boolean>(false);

  // Monthly Schedule Customizer & Editor states
  const [showCalendarDocModal, setShowCalendarDocModal] = useState(false);
  const [showScheduleMaker, setShowScheduleMaker] = useState(false);
  const [quickCompletingId, setQuickCompletingId] = useState<string | null>(null);
  const [customizerViewMode, setCustomizerViewMode] = useState<'grid' | 'list'>('grid');
  const [customizerMonth, setCustomizerMonth] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const [customizerClientId, setCustomizerClientId] = useState<string>('all');
  const [customizerSearch, setCustomizerSearch] = useState<string>('');

  // Full Screen Day Page view states
  const [fullScreenDayDate, setFullScreenDayDate] = useState<string | null>(null);
  const [daySearchQuery, setDaySearchQuery] = useState<string>('');
  const [dayServiceFilter, setDayServiceFilter] = useState<string>('all');
  const [showDayAddForm, setShowDayAddForm] = useState<boolean>(false);

  // Interactive Monthly Schedule Editor multi-select & bulk action states
  const [editorDateFilter, setEditorDateFilter] = useState<string>('');
  const [selectedVisitIds, setSelectedVisitIds] = useState<Set<string>>(() => new Set());
  const [bulkShiftTargets, setBulkShiftTargets] = useState<ScheduledClean[]>([]);
  const [showBulkShiftModal, setShowBulkShiftModal] = useState<boolean>(false);
  const [bulkShiftDate, setBulkShiftDate] = useState<string>('');
  const [bulkShiftUpdateTime, setBulkShiftUpdateTime] = useState<boolean>(false);
  const [bulkShiftTimeIn, setBulkShiftTimeIn] = useState<string>('09:00');
  const [bulkShiftTimeOut, setBulkShiftTimeOut] = useState<string>('11:00');
  const [bulkShiftComments, setBulkShiftComments] = useState<string>('');
  const [isBulkProcessing, setIsBulkProcessing] = useState<boolean>(false);
  const [deletingVisitId, setDeletingVisitId] = useState<string | null>(null);

  const handlePrevCustomizerMonth = () => {
    const parts = customizerMonth.split('-');
    const y = parseInt(parts[0], 10) || new Date().getFullYear();
    const m = parseInt(parts[1], 10) || (new Date().getMonth() + 1);
    const prevDate = new Date(y, m - 2, 1);
    const newY = prevDate.getFullYear();
    const newM = String(prevDate.getMonth() + 1).padStart(2, '0');
    setCustomizerMonth(`${newY}-${newM}`);
    setEditorDateFilter('');
    setSelectedVisitIds(new Set());
  };

  const handleNextCustomizerMonth = () => {
    const parts = customizerMonth.split('-');
    const y = parseInt(parts[0], 10) || new Date().getFullYear();
    const m = parseInt(parts[1], 10) || (new Date().getMonth() + 1);
    const nextDate = new Date(y, m, 1);
    const newY = nextDate.getFullYear();
    const newM = String(nextDate.getMonth() + 1).padStart(2, '0');
    setCustomizerMonth(`${newY}-${newM}`);
    setEditorDateFilter('');
    setSelectedVisitIds(new Set());
  };
  
  // Custom Visit Creation form inside Schedule Editor
  const [scheduleMakerMode, setScheduleMakerMode] = useState<'single' | 'client_monthly'>('single');
  const [isDeletingAutoSchedules, setIsDeletingAutoSchedules] = useState<boolean>(false);

  // Option 2: Client-Specific Whole-Month Schedule Generator
  const [monthlyClientId, setMonthlyClientId] = useState<string>('');
  const [monthlyTargetMonth, setMonthlyTargetMonth] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const [monthlyPattern, setMonthlyPattern] = useState<'weekly' | 'interval' | 'specific_days'>('weekly');
  const [monthlySelectedDaysOfWeek, setMonthlySelectedDaysOfWeek] = useState<number[]>([1, 4]); // 1=Mon, 4=Thu by default
  const [monthlyIntervalDays, setMonthlyIntervalDays] = useState<number>(14);
  const [monthlySpecificDaysStr, setMonthlySpecificDaysStr] = useState<string>('1, 15, 30');
  const [monthlyTimeIn, setMonthlyTimeIn] = useState<string>('09:00');
  const [monthlyTimeOut, setMonthlyTimeOut] = useState<string>('11:00');
  const [monthlyComments, setMonthlyComments] = useState<string>('');
  const [isSavingMonthlySchedule, setIsSavingMonthlySchedule] = useState<boolean>(false);
  const [isSavingTimetableGlobal, setIsSavingTimetableGlobal] = useState<boolean>(false);

  const handleSaveTimetableToCloud = async (silent = false) => {
    setIsSavingTimetableGlobal(true);
    try {
      await setDoc(doc(db, 'system_metadata', 'timetable_master'), {
        updatedAt: new Date().toISOString(),
        version: Date.now(),
        status: 'published'
      });
      if (!silent) {
        showAppToast(language === 'ar' ? 'تم حفظ ونشر جدول المواعيد بنجاح لجميع أجهزة الفنيين!' : 'Timetable successfully saved and broadcasted to all technician devices!', 'success');
      }
    } catch (err) {
      console.error('Error saving timetable:', err);
      if (!silent) {
        showAppToast(language === 'ar' ? 'فشل حفظ جدول المواعيد.' : 'Failed to save timetable.', 'error');
      }
    } finally {
      setIsSavingTimetableGlobal(false);
    }
  };

  const handleDeleteAllSchedules = async () => {
    const actor: UserProfile = currentUser || {
      id: 'calendar_usr',
      name: 'Schedule Operations',
      email: '',
      role: (userRole as any) || 'owner',
      avatarColor: 'bg-indigo-600'
    };

    setIsDeletingAutoSchedules(true);
    setCustomScheduleSuccess(null);

    try {
      const serviceLogsRef = collection(db, 'service_logs');
      const snapshot = await getDocs(serviceLogsRef);
      const docsToDelete = snapshot.docs.filter(docSnap => {
        const data = docSnap.data();
        const status = (data.status || 'pending').toString().toLowerCase();
        return !(status === 'done' || status === 'completed' || data.isSigned || data.clientSignature);
      });

      const confirmed = await requestPasswordDeletion({
        currentUser: actor,
        actionType: 'SERVICE_LOG_DELETE',
        entityType: 'service_log',
        entityId: 'bulk_uncompleted_all',
        entityLabel: `All Uncompleted Schedules (${docsToDelete.length} records)`,
        changeSummary: `Bulk permanent deletion of all ${docsToDelete.length} uncompleted service schedules from Calendar & Schedule Ops`,
        beforeSnapshot: {
          count: docsToDelete.length,
          ids: docsToDelete.slice(0, 20).map(d => d.id)
        }
      });
      if (!confirmed) {
        markSaveActionFailure();
        setIsDeletingAutoSchedules(false);
        return;
      }

      const ops: BatchMutationOp[] = [];
      const nowIso = new Date().toISOString();
      docsToDelete.forEach((docSnap) => {
        ops.push({ type: 'delete', ref: doc(db, 'service_logs', docSnap.id) });
        const srId = (docSnap.data() as any)?.serviceRequestId;
        if (srId) {
          ops.push({
            type: 'update',
            ref: doc(db, 'service_requests', srId),
            data: { status: 'cancelled', updatedAt: nowIso },
          });
        }
      });

      await batchCommitOperations(ops);
      const remainingQueue = getQueuedServiceLogs().filter((qItem) => qItem.logPayload?.status === 'done');
      saveQueuedServiceLogs(remainingQueue);
      setOfflineServiceLogs(remainingQueue);

      const deletedCount = docsToDelete.length;
      await handleSaveTimetableToCloud(true);
      window.dispatchEvent(new Event('wingi_force_refresh'));

      const msg =
        language === 'ar'
          ? `تم بنجاح حذف الجداول غير المكتملة (${deletedCount} سجل) نهائياً من النظام ونشر التحديث!`
          : `Successfully cleared ${deletedCount} uncompleted schedules from the system and published!`;
      setCustomScheduleSuccess(msg);
      showAppToast(msg, 'success');
    } catch (err) {
      console.error('Error deleting uncompleted schedules:', err);
      markSaveActionFailure();
      setCustomScheduleSuccess(
        language === 'ar' ? 'فشل حذف الجداول غير المكتملة.' : 'Failed to clear uncompleted schedules.'
      );
    } finally {
      setIsDeletingAutoSchedules(false);
    }
  };

  const [dailyTripOrders, setDailyTripOrders] = useState<Record<string, string[]>>({});
  const [tripLayoutVersion, setTripLayoutVersion] = useState(0);

  useEffect(() => {
    const unsubRoutes = onSnapshot(
      collection(db, 'daily_trip_routes'),
      (snap) => {
        const nextOrders: Record<string, string[]> = {};
        snap.forEach((docItem: any) => {
          const data = docItem.data();
          const rawKey = data?.date || docItem.id;
          const dateKey = normalizeServiceDateISO(rawKey) || rawKey;
          if (dateKey && Array.isArray(data?.orderIds) && data.orderIds.length > 0) {
            nextOrders[dateKey] = data.orderIds;
          }
        });
        setDailyTripOrders(nextOrders);
      },
      (err) => {
        console.warn('Daily trip routes listener notice:', err);
      }
    );
    const handleTripLayoutUpdate = () => setTripLayoutVersion((prev) => prev + 1);
    window.addEventListener('wingi_trip_layout_updated', handleTripLayoutUpdate);
    window.addEventListener('storage', handleTripLayoutUpdate);
    return () => {
      unsubRoutes();
      window.removeEventListener('wingi_trip_layout_updated', handleTripLayoutUpdate);
      window.removeEventListener('storage', handleTripLayoutUpdate);
    };
  }, []);

  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'system_metadata', 'timetable_master'), () => {
      window.dispatchEvent(new Event('wingi_force_refresh'));
    }, (err) => {
      console.warn('Timetable master listener notice:', err);
    });
    const handleForceRefresh = () => {
      setCustomScheduleSuccess((prev) => prev || (language === 'ar' ? 'تم تحديث الجدول بنجاح من السحابة' : 'Timetable updated successfully from cloud'));
      setTimeout(() => setCustomScheduleSuccess(null), 3500);
    };
    window.addEventListener('wingi_force_refresh', handleForceRefresh);
    return () => {
      unsub();
      window.removeEventListener('wingi_force_refresh', handleForceRefresh);
    };
  }, [language]);

  useEffect(() => {
    setSelectedVisitIds(new Set());
  }, [fullScreenDayDate, activeTab]);

  const [addCustomClientId, setAddCustomClientId] = useState<string>('');
  const [addCustomDate, setAddCustomDate] = useState<string>(() => getLocalDateStr());
  const [addCustomTimeIn, setAddCustomTimeIn] = useState<string>('09:00');
  const [addCustomTimeOut, setAddCustomTimeOut] = useState<string>('11:00');
  const [addCustomComments, setAddCustomComments] = useState<string>('');
  const [isSavingCustomVisit, setIsSavingCustomVisit] = useState(false);
  const [customScheduleSuccess, setCustomScheduleSuccess] = useState<string | null>(null);

  // Quick Reschedule / Shift Visit Modal state
  const [rescheduleTarget, setRescheduleTarget] = useState<ScheduledClean | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState<string>('');
  const [rescheduleTimeIn, setRescheduleTimeIn] = useState<string>('09:00');
  const [rescheduleTimeOut, setRescheduleTimeOut] = useState<string>('11:00');
  const [rescheduleComments, setRescheduleComments] = useState<string>('');
  const [isSavingReschedule, setIsSavingReschedule] = useState(false);
  const [showRescheduleDeleteConfirm, setShowRescheduleDeleteConfirm] = useState(false);

  // Computed filtered logs for the unified Logs tab (only saved & logged visits)
  const filteredLogs = React.useMemo(() => {
    const sorted = [...loggedServiceLogs].sort(compareServiceLogsByDateDesc);

    const now = new Date();
    now.setHours(0, 0, 0, 0);
    const searchLower = logSearchQuery.toLowerCase().trim();

    return sorted.filter((log) => {
      const client = clients.find(c => c.id === log.clientId);
      const clientNameLower = (log.clientName || '').toLowerCase();
      const branchNameLower = (client?.branchName || '').toLowerCase();
      const matchesSearch =
        !searchLower ||
        clientNameLower.includes(searchLower) ||
        branchNameLower.includes(searchLower);
      const matchesStatus = logStatusFilter === 'all' || log.status === logStatusFilter;

      let matchesDate = true;
      const effectiveDate = getEffectiveServiceLogDate(log);
      if (effectiveDate) {
        if (logStartDate) {
          matchesDate = matchesDate && effectiveDate >= logStartDate;
        }
        if (logEndDate) {
          matchesDate = matchesDate && effectiveDate <= logEndDate;
        }

        if (logDateRange !== 'all') {
          const itemDate = parseLocalDate(effectiveDate);
          itemDate.setHours(0, 0, 0, 0);

          if (logDateRange === 'thisMonth') {
            const startOfThisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
            matchesDate = matchesDate && itemDate >= startOfThisMonth && itemDate <= now;
          } else if (logDateRange === 'lastMonth') {
            const startOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
            const endOfLastMonth = new Date(now.getFullYear(), now.getMonth(), 0);
            endOfLastMonth.setHours(23, 59, 59, 999);
            matchesDate = matchesDate && itemDate >= startOfLastMonth && itemDate <= endOfLastMonth;
          } else if (logDateRange === '30days') {
            const boundary = new Date(now);
            boundary.setDate(now.getDate() - 30);
            matchesDate = matchesDate && itemDate >= boundary && itemDate <= now;
          } else if (logDateRange === '90days') {
            const boundary = new Date(now);
            boundary.setDate(now.getDate() - 90);
            matchesDate = matchesDate && itemDate >= boundary && itemDate <= now;
          }
        }
      }

      return matchesSearch && matchesStatus && matchesDate;
    });
  }, [loggedServiceLogs, clients, logSearchQuery, logStatusFilter, logDateRange, logStartDate, logEndDate]);

  // Dynamic schedule filtering states
  const [scheduleFilter, setScheduleFilter] = useState<'today' | 'tomorrow' | 'date' | 'weekly' | 'monthly' | 'all'>('today');
  const [customFilterDate, setCustomFilterDate] = useState<string>('');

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

  // Schedule Forecast Status Filter ('all' | 'completed' | 'pending' | 'rescheduled' | 'cancelled')
  const [scheduleStatusFilter, setScheduleStatusFilter] = useState<'all' | 'completed' | 'pending' | 'rescheduled' | 'cancelled'>('all');
  
  // Job Card view state
  const [showJobCardPreview, setShowJobCardPreview] = useState(false);
  const [jobCardViewMode, setJobCardViewMode] = useState<'client' | 'accountant'>('client');
  const [jobCardLang, setJobCardLang] = useState<'en' | 'ar'>('en');

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const sevenDaysAgo = new Date(today);
  sevenDaysAgo.setDate(today.getDate() - 7);

  const endLimit = new Date();
  endLimit.setDate(today.getDate() + 180);

  const [custYearStr, custMonthStr] = customizerMonth.split('-');
  const custYearNum = parseInt(custYearStr, 10) || today.getFullYear();
  const custMonthNum = parseInt(custMonthStr, 10) || (today.getMonth() + 1);
  const custMonthStart = new Date(custYearNum, custMonthNum - 1, 1);
  const custMonthEnd = new Date(custYearNum, custMonthNum, 0);

  let computeStart = custMonthStart < sevenDaysAgo ? custMonthStart : sevenDaysAgo;
  let computeEnd = custMonthEnd > endLimit ? custMonthEnd : endLimit;
  if (scheduleFilter === 'date' && customFilterDate) {
    const customD = parseLocalDate(customFilterDate);
    if (customD < computeStart) computeStart = customD;
    if (customD > computeEnd) computeEnd = customD;
  }
  if (fullScreenDayDate) {
    const fullD = parseLocalDate(fullScreenDayDate);
    if (fullD < computeStart) computeStart = fullD;
    if (fullD > computeEnd) computeEnd = fullD;
  }
  if (addCustomDate) {
    const addD = parseLocalDate(addCustomDate);
    if (addD < computeStart) computeStart = addD;
    if (addD > computeEnd) computeEnd = addD;
  }

  const upcomingCleans: ScheduledClean[] = computeScheduledVisits({
    clients,
    serviceLogs: combinedServiceLogs,
    offDays,
    rangeStart: computeStart,
    rangeEnd: computeEnd,
    includeInactiveManualLogs: true,
  });

  // Helper reading saved GPS Field Route Navigator stop sequence for a date (cloud first, then local layout cache)
  const getSavedTripOrderIds = (dateStr: string): string[] => {
    void tripLayoutVersion;
    const norm = normalizeServiceDateISO(dateStr) || dateStr;
    if (dailyTripOrders[norm] && dailyTripOrders[norm].length > 0) {
      return dailyTripOrders[norm];
    }
    try {
      const raw = localStorage.getItem(`wingi_trip_layout_v1_${norm}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.orderIds) && parsed.orderIds.length > 0) {
          return parsed.orderIds;
        }
      }
    } catch {
      // ignore storage errors
    }
    return [];
  };

  // Group by date string to apply GPS Route Navigator custom sequence or Eco Route fallback
  const cleansByDate: Record<string, ScheduledClean[]> = {};
  upcomingCleans.forEach((clean) => {
    const dStr = clean.currentDateStr;
    if (!cleansByDate[dStr]) {
      cleansByDate[dStr] = [];
    }
    cleansByDate[dStr].push(clean);
  });

  // Sort each date using saved GPS Route orderIds if available, falling back to shortest depot route
  const orderedByDate: Record<string, ScheduledClean[]> = {};
  Object.keys(cleansByDate).forEach((dStr) => {
    const baseOptimized = optimizeDayRoute(cleansByDate[dStr]);
    const savedOrderIds = getSavedTripOrderIds(dStr);
    if (savedOrderIds.length > 0) {
      const orderIndexMap = new Map<string, number>();
      savedOrderIds.forEach((cid, idx) => orderIndexMap.set(cid, idx));
      orderedByDate[dStr] = [...baseOptimized].sort((a, b) => {
        const cidA = a.client.id || '';
        const cidB = b.client.id || '';
        const idxA = orderIndexMap.has(cidA) ? (orderIndexMap.get(cidA) as number) : 999999;
        const idxB = orderIndexMap.has(cidB) ? (orderIndexMap.get(cidB) as number) : 999999;
        return idxA - idxB;
      });
    } else {
      orderedByDate[dStr] = baseOptimized;
    }
  });

  // Sort chronologically across dates while preserving each day's exact GPS Route / Eco Route sequence
  const optimizedUpcomingCleans: ScheduledClean[] = Object.keys(orderedByDate)
    .sort((dA, dB) => parseLocalDate(dA).getTime() - parseLocalDate(dB).getTime())
    .flatMap((dStr) => orderedByDate[dStr]);

  // Compute automatic chronological Visit Number per client per calendar month (YYYY-MM)
  // e.g. cl101 first active visit in Nov -> Visit 1, second visit after it -> Visit 2, etc.
  const visitNumberMap = new Map<string, { visitNumber: number; totalInMonth: number }>();
  const visitsByClientMonth = new Map<string, ScheduledClean[]>();
  optimizedUpcomingCleans.forEach((visit) => {
    if (visit.status === 'cancelled') return;
    const clientKey = visit.client.id || visit.client.name;
    const monthKey = (visit.currentDateStr || '').slice(0, 7);
    if (!clientKey || !monthKey) return;
    const bucketKey = `${clientKey}__${monthKey}`;
    const bucket = visitsByClientMonth.get(bucketKey);
    if (bucket) {
      bucket.push(visit);
    } else {
      visitsByClientMonth.set(bucketKey, [visit]);
    }
  });
  visitsByClientMonth.forEach((group) => {
    group.sort((a, b) => {
      const dateCmp = a.currentDateStr.localeCompare(b.currentDateStr);
      if (dateCmp !== 0) return dateCmp;
      const timeCmp = (a.log?.timeIn || '00:00').localeCompare(b.log?.timeIn || '00:00');
      if (timeCmp !== 0) return timeCmp;
      const origCmp = a.originalDateStr.localeCompare(b.originalDateStr);
      if (origCmp !== 0) return origCmp;
      return a.id.localeCompare(b.id);
    });
    group.forEach((visit, idx) => {
      visitNumberMap.set(visit.id, {
        visitNumber: idx + 1,
        totalInMonth: group.length,
      });
    });
  });

  // Filter schedule based on current selected time filter
  const timeFilteredCleans = optimizedUpcomingCleans.filter((scheduled) => {
    const itemDate = new Date(scheduled.date);
    itemDate.setHours(0, 0, 0, 0);

    if (scheduleFilter === 'date') {
      if (!customFilterDate) return false;
      const targetDate = parseLocalDate(customFilterDate);
      targetDate.setHours(0, 0, 0, 0);
      return itemDate.getTime() === targetDate.getTime();
    }

    const startOfCurrentMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    startOfCurrentMonth.setHours(0, 0, 0, 0);

    // If the visit month has passed, it is archived and does not show in the active Schedule Forecast
    if (itemDate < startOfCurrentMonth) {
      return false;
    }

    if (scheduleFilter === 'today') {
      return itemDate.getTime() === today.getTime();
    }
    if (scheduleFilter === 'tomorrow') {
      const tomorrow = new Date(today);
      tomorrow.setDate(today.getDate() + 1);
      return itemDate.getTime() === tomorrow.getTime();
    }
    if (scheduleFilter === 'weekly') {
      const endOfWeek = new Date(today);
      endOfWeek.setDate(today.getDate() + 7);
      return itemDate >= sevenDaysAgo && itemDate < endOfWeek;
    }
    if (scheduleFilter === 'monthly') {
      const endOfMonth = new Date(today);
      endOfMonth.setDate(today.getDate() + 30);
      return itemDate >= sevenDaysAgo && itemDate < endOfMonth;
    }
    // Default / All: matches original 30-day forecast view
    const endOf30Days = new Date(today);
    endOf30Days.setDate(today.getDate() + 30);
    return itemDate >= sevenDaysAgo && itemDate < endOf30Days;
  });

  // Calculate counts for each status within the current time window
  const scheduleStatusCounts = useMemo(() => {
    const counts = {
      all: timeFilteredCleans.length,
      completed: 0,
      pending: 0,
      rescheduled: 0,
      cancelled: 0,
    };
    timeFilteredCleans.forEach((c) => {
      if (c.status === 'done') counts.completed++;
      else if (c.status === 'rescheduled') counts.rescheduled++;
      else if (c.status === 'cancelled') counts.cancelled++;
      else counts.pending++; // what's left
    });
    return counts;
  }, [timeFilteredCleans]);

  // Apply Status + Search Filter to the schedule forecast
  const filteredCleans = timeFilteredCleans.filter((scheduled) => {
    const isDone = scheduled.status === 'done';
    const isRescheduled = scheduled.status === 'rescheduled';
    const isCancelled = scheduled.status === 'cancelled';
    const isPending = !isDone && !isRescheduled && !isCancelled;

    if (scheduleStatusFilter === 'completed' && !isDone) return false;
    if (scheduleStatusFilter === 'pending' && !isPending) return false;
    if (scheduleStatusFilter === 'rescheduled' && !isRescheduled) return false;
    if (scheduleStatusFilter === 'cancelled' && !isCancelled) return false;

    const q = scheduleSearchQuery.trim().toLowerCase();
    if (q) {
      const matchName = (scheduled.client.name || '').toLowerCase().includes(q);
      const matchAr = (scheduled.client.nameAr || '').toLowerCase().includes(q);
      const matchBranch = (scheduled.client.branchName || '').toLowerCase().includes(q);
      const matchLoc = (scheduled.client.location || '').toLowerCase().includes(q);
      if (!matchName && !matchAr && !matchBranch && !matchLoc) return false;
    }

    return true;
  });

  // Dynamic header title based on active filter
  const getHeaderTitle = () => {
    switch (scheduleFilter) {
      case 'today':
        return language === 'ar' ? 'جدول اليوم' : "Today's Schedule";
      case 'tomorrow':
        return language === 'ar' ? 'جدول الغد' : "Tomorrow's Schedule";
      case 'weekly':
        return language === 'ar' ? 'الجدول الأسبوعي' : 'Weekly Schedule';
      case 'monthly':
        return language === 'ar' ? 'الجدول الشهري' : 'Monthly Schedule';
      case 'date':
        if (customFilterDate) {
          const formatted = formatDateDDMMYYYY(customFilterDate);
          return language === 'ar' ? `جدول تاريخ ${formatted}` : `Schedule · ${formatted}`;
        }
        return language === 'ar' ? 'جدول تاريخ مخصص' : 'Custom Date Schedule';
      default:
        return language === 'ar' ? 'المواعيد القادمة (30 يوماً)' : 'Upcoming 30 Days';
    }
  };

  const getServiceColor = (type: string) => {
    switch (type) {
      case 'GTC':
        return 'border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300';
      case 'GTC & MAINTENANCE':
        return 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300';
      case 'GTC & DRAINAIGE MAINTENANCE':
        return 'border-rose-200 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300';
      case 'DRAINAIGE MAINTENANCE':
        return 'border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300';
      case 'MAINTENANCE':
        return 'border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300';
      default:
        return 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300';
    }
  };

  const getServiceLabel = (srv: string) => {
    switch (srv) {
      case 'GTC': return 'GTC';
      case 'GTC & MAINTENANCE': return 'GTC & Maint.';
      case 'GTC & DRAINAIGE MAINTENANCE': return 'GTC & Drain Maint.';
      case 'DRAINAIGE MAINTENANCE': return 'Drain Maint.';
      case 'MAINTENANCE': return 'Maintenance';
      default: return srv;
    }
  };

  // Open reusable 3-step ServiceLogModal for the selected item
  const handleItemClick = (service: ScheduledClean) => {
    setSelectedService(service);
    setLogModalTarget({
      ...service,
      defaultTimeIn: getStopArrivalTime(service.currentDateStr, service.client.id || '') || undefined,
    });
  };

  const handleAddNewLogClick = () => {
    if (onOpenQuickVisitLog) {
      onOpenQuickVisitLog({
        date: scheduleFilter === 'date' && customFilterDate ? customFilterDate : getLocalDateStr(),
        status: 'done',
      });
      return;
    }

    const todayStr = getLocalDateStr();
    const firstClient = clients[0] || {
      id: '',
      name: 'No Clients Available',
      status: 'active',
      serviceType: 'GTC',
      pricePerClean: 0,
      startDate: '',
      frequency: '1',
      location: '',
      phone: '',
      contactPerson: '',
    };

    const dummyService: ScheduledClean = {
      id: 'new-log-temp',
      originalDateStr: todayStr,
      currentDateStr: todayStr,
      date: new Date(),
      client: firstClient as any,
      isOffDay: false,
      status: 'done',
    };
    setSelectedService(dummyService);
    setLogModalTarget({
      ...dummyService,
      isNewLogForm: true,
    });
  };

  const handleLogClick = (log: ServiceLog) => {
    const client = clients.find((c) => c.id === log.clientId) || {
      id: log.clientId,
      name: log.clientName || 'Unknown Client',
      status: 'active',
      serviceType: 'GTC',
      pricePerClean: 0,
      startDate: log.originalDate,
      frequency: '1',
      location: '',
      phone: '',
      contactPerson: '',
    } as unknown as Client;

    const effectiveDateStr = getEffectiveServiceLogDate(log) || log.originalDate;
    const scheduled: ScheduledClean = {
      id: `${log.clientId}-${log.originalDate}`,
      originalDateStr: log.originalDate,
      currentDateStr: effectiveDateStr,
      date: parseLocalDate(effectiveDateStr),
      client: client,
      isOffDay: false,
      status: log.status,
      log: log,
    };

    handleItemClick(scheduled);
  };

  // Open Quick Reschedule Modal
  const handleOpenQuickReschedule = (clean: ScheduledClean, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setRescheduleTarget(clean);
    setRescheduleDate(clean.originalDateStr);
    setRescheduleTimeIn(clean.log?.timeIn || '09:00');
    setRescheduleTimeOut(clean.log?.timeOut || '11:00');
    setRescheduleComments(clean.log?.comments || '');
  };

  // Submit Quick Reschedule
  const handleSaveQuickReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleTarget || !rescheduleDate || isSavingReschedule) return;
    setIsSavingReschedule(true);

    try {
      await shiftScheduledVisitInCloud({
        client: rescheduleTarget.client,
        originalDateStr: rescheduleTarget.originalDateStr,
        oldCurrentDateStr: rescheduleTarget.currentDateStr,
        newDateStr: rescheduleDate,
        existingLog: rescheduleTarget.log,
        timeIn: rescheduleTimeIn,
        timeOut: rescheduleTimeOut,
        comments: rescheduleComments,
        knownLogs: combinedServiceLogs,
        updatedBy: currentUser?.name,
      });

      setOfflineServiceLogs(getQueuedServiceLogs());
      await handleSaveTimetableToCloud(true);
      showAppToast(
        language === 'ar'
          ? 'تم تعديل موعد الزيارة ومزامنته مع الجدول الشهري ومحرر التقويم ومسار GPS.'
          : 'Visit moved & synced across Monthly Schedule, Schedule Editor & GPS Route.',
        'success'
      );
      setIsSavingReschedule(false);
      await new Promise((r) => setTimeout(r, 700));
      setRescheduleTarget(null);
    } catch (err) {
      console.error('Error saving rescheduled visit:', err);
      showAppToast(language === 'ar' ? 'فشل تعديل موعد الزيارة.' : 'Failed to reschedule visit.', 'error');
    } finally {
      setIsSavingReschedule(false);
    }
  };

  // 1-Tap Quick Complete for routine pending/scheduled visits
  const handleQuickMarkDone = async (scheduled: ScheduledClean, e: React.MouseEvent) => {
    e.stopPropagation();
    if (quickCompletingId || scheduled.status === 'done') return;
    setQuickCompletingId(scheduled.id);

    try {
      const now = new Date();
      const nowIso = now.toISOString();
      const currentHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const arrivalTime = getStopArrivalTime(scheduled.currentDateStr, scheduled.client.id || '');
      const existing = scheduled.log;
      const isExistingDoc = Boolean(
        existing?.id &&
          !existing.id.startsWith('synth_log_') &&
          !existing.id.startsWith('offline_temp_log_')
      );
      const docRef = isExistingDoc ? doc(db, 'service_logs', existing!.id!) : doc(collection(db, 'service_logs'));
      const originalDate = (existing?.originalDate || scheduled.originalDateStr || scheduled.currentDateStr).trim().slice(0, 40);
      const isRescheduled = scheduled.currentDateStr && scheduled.currentDateStr !== originalDate;
      const clientLoc = (existing?.locationName || scheduled.client.location || '').trim().slice(0, 600);

      const payload = sanitizeFirestoreWritePayload({
        clientId: (scheduled.client.id || 'UNKNOWN').slice(0, 150),
        clientName: (scheduled.client.name || 'Client').trim().slice(0, 300),
        ...(clientLoc ? { locationName: clientLoc } : {}),
        originalDate,
        ...(isRescheduled ? { rescheduledDate: scheduled.currentDateStr.slice(0, 40) } : existing?.rescheduledDate ? { rescheduledDate: existing.rescheduledDate.slice(0, 40) } : {}),
        status: 'done' as const,
        timeIn: (existing?.timeIn || arrivalTime || currentHHMM).slice(0, 40),
        timeOut: (existing?.timeOut || currentHHMM).slice(0, 40),
        comments: (existing?.comments || (language === 'ar' ? 'تم الإنجاز بضغطة واحدة' : 'Quick completed from schedule')).slice(0, 10000),
        ...(existing?.serviceRequestId ? { serviceRequestId: String(existing.serviceRequestId).slice(0, 150) } : {}),
        ...(existing?.assignedVehicleId ? { assignedVehicleId: String(existing.assignedVehicleId).slice(0, 150) } : {}),
        ...(existing?.assignedVehiclePlate ? { assignedVehiclePlate: String(existing.assignedVehiclePlate).slice(0, 80) } : {}),
        ...(existing?.assignedDriverName || currentUser?.name ? { assignedDriverName: String(existing?.assignedDriverName || currentUser?.name).slice(0, 200) } : {}),
        updatedAt: nowIso.slice(0, 64),
      });

      const optimisticEntry: ServiceLog = {
        id: docRef.id,
        ...(payload as any),
      };

      setOptimisticScheduledLogs((prev) => [
        optimisticEntry,
        ...prev.filter((p) => !(p.clientId === optimisticEntry.clientId && (getEffectiveServiceLogDate(p) || p.originalDate) === scheduled.currentDateStr)),
      ]);

      await setDoc(docRef, payload, { merge: true });
      if (existing?.serviceRequestId) {
        await setDoc(doc(db, 'service_requests', existing.serviceRequestId), { status: 'completed', updatedAt: nowIso }, { merge: true }).catch(() => {});
      }

      showAppToast(
        language === 'ar'
          ? `تم تسجيل إنجاز زيارة ${scheduled.client.name} بنجاح`
          : `Marked ${scheduled.client.name} as done`,
        'success'
      );
    } catch (err) {
      console.error('Error quick-completing visit:', err);
      showAppToast(language === 'ar' ? 'تعذر إتمام الزيارة سريعاً، اضغط توثيق.' : 'Quick finish failed — tap Log to save.', 'error');
    } finally {
      setQuickCompletingId(null);
    }
  };

  const getSecurityActor = (): UserProfile => {
    if (currentUser && (currentUser.email || currentUser.password || currentUser.passcode)) {
      return currentUser;
    }
    try {
      const raw = localStorage.getItem('wingi_current_user');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed) return parsed;
      }
    } catch (_) {}
    return currentUser || {
      id: 'calendar_usr',
      name: 'Schedule Operations',
      email: '',
      role: (userRole as any) || 'owner',
      avatarColor: 'bg-indigo-600'
    };
  };

  // Build atomic batch operations for deleting a single visit/log
  const buildVisitDeletionOps = async (
    visit: ScheduledClean,
    reason?: string
  ): Promise<{ ops: BatchMutationOp[]; removedOfflineIds: string[] }> => {
    const targetClientId = visit.client.id || '';
    const targetDateStr = visit.originalDateStr;
    const serviceLogsRef = collection(db, 'service_logs');
    const ops: BatchMutationOp[] = [];
    const removedOfflineIds: string[] = [];
    const nowIso = new Date().toISOString();

    let docIdToSave = visit.log?.id || null;
    if (docIdToSave && docIdToSave.startsWith('offline_temp_log_')) {
      removedOfflineIds.push(docIdToSave);
      docIdToSave = null;
    } else if (docIdToSave && docIdToSave.startsWith('synth_log_')) {
      docIdToSave = null;
    }

    if (!docIdToSave && targetClientId && targetDateStr) {
      const q = query(
        serviceLogsRef,
        where('clientId', '==', targetClientId),
        where('originalDate', '==', targetDateStr)
      );
      const snapshot = await getDocs(q);
      if (!snapshot.empty) {
        docIdToSave = snapshot.docs[0].id;
      }
    }

    if (visit.log?.serviceRequestId) {
      ops.push({
        type: 'update',
        ref: doc(db, 'service_requests', visit.log.serviceRequestId),
        data: { status: 'cancelled', updatedAt: nowIso },
      });
    }

    if (!visit.isRecurringSlot && docIdToSave) {
      ops.push({ type: 'delete', ref: doc(db, 'service_logs', docIdToSave) });
      return { ops, removedOfflineIds };
    }

    const logPayload: Omit<ServiceLog, 'id'> = sanitizeFirestoreWritePayload({
      clientId: targetClientId.slice(0, 150) || 'UNKNOWN',
      clientName: (visit.client.name || '').trim().slice(0, 300) || 'Client',
      originalDate: targetDateStr.trim().slice(0, 40),
      status: 'cancelled',
      comments: (reason
        ? `[Schedule Slot Removed] ${reason}`
        : '[Schedule Slot Removed] Deleted from schedule editor'
      ).slice(0, 10000),
      ...(visit.log?.serviceRequestId ? { serviceRequestId: String(visit.log.serviceRequestId).slice(0, 150) } : {}),
      updatedAt: nowIso.slice(0, 64),
    });

    if (docIdToSave) {
      ops.push({ type: 'set', ref: doc(db, 'service_logs', docIdToSave), data: logPayload });
    } else {
      ops.push({ type: 'set', ref: doc(serviceLogsRef), data: logPayload });
    }

    return { ops, removedOfflineIds };
  };

  const performVisitDeletion = async (visit: ScheduledClean, reason?: string) => {
    const { ops, removedOfflineIds } = await buildVisitDeletionOps(visit, reason);
    await batchCommitOperations(ops);
    const normOrig = normalizeServiceDateISO(visit.originalDateStr) || visit.originalDateStr;
    const nextQueue = getQueuedServiceLogs().filter(
      (q) =>
        !removedOfflineIds.includes(q.id || '') &&
        !(
          q.logPayload.clientId === visit.client.id &&
          (normalizeServiceDateISO(q.logPayload.originalDate) || q.logPayload.originalDate) === normOrig
        )
    );
    saveQueuedServiceLogs(nextQueue);
    setOfflineServiceLogs(nextQueue);
    try {
      window.dispatchEvent(new Event('wingi_queue_updated'));
    } catch {}
    if (visit.client.id) {
      await syncDailyTripRouteMembership({
        clientId: visit.client.id,
        removeDates: [visit.currentDateStr, normOrig],
        updatedBy: currentUser?.name,
      });
    }
  };

  // Single Delete Log action (requires user passcode + writes immutable audit record)
  const handleDeleteSingleVisit = async (visit: ScheduledClean, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const visitInfo = visitNumberMap.get(visit.id);
    const visitNumText = visitInfo ? `Visit ${visitInfo.visitNumber}` : 'Visit';
    setDeletingVisitId(visit.id);
    try {
      const confirmed = await requestPasswordDeletion({
        currentUser: getSecurityActor(),
        actionType: 'SERVICE_LOG_DELETE',
        actionTitleEn: 'Delete Scheduled Service Log',
        actionTitleAr: 'حذف سجل الزيارة المجدولة',
        targetDetailsEn: `${visit.client.name} (${visit.client.id}) — ${visit.currentDateStr} • ${visitNumText}`,
        targetDetailsAr: `${visit.client.name} (${visit.client.id}) — ${visit.currentDateStr} • زيارة ${visitInfo?.visitNumber || ''}`,
        entityType: 'service_log',
        entityId: visit.log?.id || visit.id,
        entityLabel: `${visit.client.name} — ${visit.currentDateStr} (${visitNumText})`,
        changeSummary: `Deleted service log for ${visit.client.name} (${visit.client.id}) on ${visit.currentDateStr} [${visitNumText}, original date: ${visit.originalDateStr}]`,
        beforeSnapshot: {
          visitId: visit.id,
          logId: visit.log?.id || null,
          clientId: visit.client.id,
          clientName: visit.client.name,
          originalDate: visit.originalDateStr,
          currentDate: visit.currentDateStr,
          status: visit.status,
          visitNumber: visitInfo?.visitNumber || null,
        }
      });
      if (!confirmed) {
        markSaveActionFailure();
        return;
      }

      await performVisitDeletion(visit);
      setSelectedVisitIds((prev) => {
        if (!prev.has(visit.id)) return prev;
        const next = new Set(prev);
        next.delete(visit.id);
        return next;
      });
      await handleSaveTimetableToCloud(true);
      showAppToast(
        language === 'ar' ? 'تم حذف سجل الزيارة بنجاح وتوثيق العملية.' : 'Service log deleted and action recorded.',
        'success'
      );
    } catch (err) {
      console.error('Error deleting visit log:', err);
      showAppToast(language === 'ar' ? 'فشل حذف سجل الزيارة.' : 'Failed to delete service log.', 'error');
    } finally {
      setDeletingVisitId(null);
    }
  };

  // Bulk Delete Selected Visits/Logs (single passcode prompt + atomic batch commit)
  const handleBulkDeleteSelected = async (targetVisits: ScheduledClean[]) => {
    if (!targetVisits || targetVisits.length === 0) return;
    setIsBulkProcessing(true);
    try {
      const summaryList = targetVisits
        .slice(0, 8)
        .map((v) => `${v.client.name} (${v.currentDateStr})`)
        .join(', ');
      const extraCount = targetVisits.length > 8 ? ` +${targetVisits.length - 8} more` : '';

      const confirmed = await requestPasswordDeletion({
        currentUser: getSecurityActor(),
        actionType: 'SERVICE_LOG_DELETE',
        actionTitleEn: `Bulk Delete ${targetVisits.length} Service Logs`,
        actionTitleAr: `حذف جماعي لعدد ${targetVisits.length} سجل زيارة`,
        targetDetailsEn: `${summaryList}${extraCount}`,
        targetDetailsAr: `${summaryList}${extraCount}`,
        entityType: 'service_log',
        entityId: `bulk_logs_${targetVisits.length}_${Date.now()}`,
        entityLabel: `${targetVisits.length} Scheduled Service Logs`,
        changeSummary: `Bulk deleted ${targetVisits.length} scheduled service logs: ${summaryList}${extraCount}`,
        beforeSnapshot: {
          count: targetVisits.length,
          visits: targetVisits.slice(0, 30).map((v) => ({
            visitId: v.id,
            logId: v.log?.id || null,
            clientId: v.client.id,
            clientName: v.client.name,
            originalDate: v.originalDateStr,
            currentDate: v.currentDateStr,
            status: v.status,
            visitNumber: visitNumberMap.get(v.id)?.visitNumber || null,
          })),
        }
      });
      if (!confirmed) return;

      const allOps: BatchMutationOp[] = [];
      const removedOfflineSet = new Set<string>();
      const prepared = await Promise.all(targetVisits.map((v) => buildVisitDeletionOps(v)));
      prepared.forEach(({ ops, removedOfflineIds }) => {
        allOps.push(...ops);
        removedOfflineIds.forEach((id) => removedOfflineSet.add(id));
      });

      await batchCommitOperations(allOps);
      const deletedMatchKeys = new Set(
        targetVisits.map(
          (v) => `${v.client.id}__${normalizeServiceDateISO(v.originalDateStr) || v.originalDateStr}`
        )
      );
      const nextQueue = getQueuedServiceLogs().filter(
        (q) =>
          !removedOfflineSet.has(q.id || '') &&
          !deletedMatchKeys.has(
            `${q.logPayload.clientId}__${normalizeServiceDateISO(q.logPayload.originalDate) || q.logPayload.originalDate}`
          )
      );
      saveQueuedServiceLogs(nextQueue);
      setOfflineServiceLogs(nextQueue);
      try {
        window.dispatchEvent(new Event('wingi_queue_updated'));
      } catch {}

      await Promise.all(
        targetVisits
          .filter((v) => Boolean(v.client.id))
          .map((v) =>
            syncDailyTripRouteMembership({
              clientId: v.client.id || '',
              removeDates: [v.currentDateStr, v.originalDateStr],
              updatedBy: currentUser?.name,
            })
          )
      );

      await handleSaveTimetableToCloud(true);
      setSelectedVisitIds(new Set());
      showAppToast(
        language === 'ar'
          ? `تم حذف ${targetVisits.length} سجل زيارة بنجاح وتوثيق العملية!`
          : `Successfully deleted ${targetVisits.length} service logs and recorded action!`,
        'success'
      );
    } catch (err) {
      console.error('Error bulk deleting visits:', err);
      showAppToast(language === 'ar' ? 'فشل الحذف الجماعي للسجلات.' : 'Failed to delete selected logs.', 'error');
    } finally {
      setIsBulkProcessing(false);
    }
  };

  // Bulk Shift Selected Visits Modal Helpers
  const handleOpenBulkShiftModal = (targetVisits: ScheduledClean[]) => {
    if (!targetVisits || targetVisits.length === 0) return;
    setBulkShiftTargets(targetVisits);
    setBulkShiftDate(fullScreenDayDate || editorDateFilter || targetVisits[0].currentDateStr || '');
    setBulkShiftUpdateTime(false);
    setBulkShiftTimeIn('09:00');
    setBulkShiftTimeOut('11:00');
    setBulkShiftComments('');
    setShowBulkShiftModal(true);
  };

  const handleExecuteBulkShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bulkShiftDate || bulkShiftTargets.length === 0 || isBulkProcessing) return;
    setIsBulkProcessing(true);
    try {
      const serviceLogsRef = collection(db, 'service_logs');
      const ops: BatchMutationOp[] = [];
      const nowIso = new Date().toISOString();
      const normDestDate = normalizeServiceDateISO(bulkShiftDate) || bulkShiftDate;

      await Promise.all(
        bulkShiftTargets.map(async (visit) => {
          const targetClientId = visit.client.id || '';
          const targetDateStr = normalizeServiceDateISO(visit.originalDateStr) || visit.originalDateStr;
          let docIdToSave = visit.log?.id || null;
          if (docIdToSave && (docIdToSave.startsWith('synth_log_') || docIdToSave.startsWith('offline_temp_log_'))) {
            docIdToSave = null;
          }

          if (!docIdToSave && targetClientId && targetDateStr) {
            const q = query(
              serviceLogsRef,
              where('clientId', '==', targetClientId),
              where('originalDate', '==', targetDateStr)
            );
            const snapshot = await getDocs(q);
            if (!snapshot.empty) {
              docIdToSave = snapshot.docs[0].id;
            }
          }

          // Clear any cancelled marker sitting on the destination date so shifted visits remain visible
          if (targetClientId && normDestDate !== targetDateStr) {
            const destCancelled = combinedServiceLogs.filter(
              (l) =>
                l.clientId === targetClientId &&
                l.id &&
                l.id !== docIdToSave &&
                !l.id.startsWith('offline_temp_log_') &&
                !l.id.startsWith('synth_log_') &&
                (l.status || '').toLowerCase() === 'cancelled' &&
                ((normalizeServiceDateISO(l.originalDate) || l.originalDate) === normDestDate ||
                  (l.rescheduledDate && (normalizeServiceDateISO(l.rescheduledDate) || l.rescheduledDate) === normDestDate))
            );
            destCancelled.forEach((cDoc) => {
              ops.push({ type: 'delete', ref: doc(db, 'service_logs', cDoc.id!) });
            });
          }

          const safeShiftLocation = (visit.log?.locationName || visit.client.location || '').trim().slice(0, 600);
          const logPayload = sanitizeFirestoreWritePayload({
            clientId: targetClientId.slice(0, 150) || 'UNKNOWN',
            clientName: (visit.client.name || '').trim().slice(0, 300) || 'Client',
            ...(safeShiftLocation ? { locationName: safeShiftLocation } : {}),
            originalDate: targetDateStr.trim().slice(0, 40),
            status: 'rescheduled',
            rescheduledDate: normDestDate.trim().slice(0, 40),
            timeIn: (bulkShiftUpdateTime ? bulkShiftTimeIn : (visit.log?.timeIn || '09:00')).slice(0, 40),
            timeOut: (bulkShiftUpdateTime ? bulkShiftTimeOut : (visit.log?.timeOut || '11:00')).slice(0, 40),
            comments: (bulkShiftComments.trim() || visit.log?.comments || '').slice(0, 10000),
            ...(visit.log?.serviceRequestId ? { serviceRequestId: String(visit.log.serviceRequestId).slice(0, 150) } : {}),
            ...(visit.log?.assignedVehicleId ? { assignedVehicleId: String(visit.log.assignedVehicleId).slice(0, 150) } : {}),
            ...(visit.log?.assignedVehiclePlate ? { assignedVehiclePlate: String(visit.log.assignedVehiclePlate).slice(0, 80) } : {}),
            ...(visit.log?.assignedDriverName ? { assignedDriverName: String(visit.log.assignedDriverName).slice(0, 200) } : {}),
            updatedAt: nowIso.slice(0, 64),
          });

          if (docIdToSave) {
            ops.push({ type: 'set', ref: doc(db, 'service_logs', docIdToSave), data: logPayload });
          } else {
            ops.push({ type: 'set', ref: doc(serviceLogsRef), data: logPayload });
          }
        })
      );

      await batchCommitOperations(ops);
      await Promise.all(
        bulkShiftTargets
          .filter((v) => Boolean(v.client.id))
          .map((v) =>
            syncDailyTripRouteMembership({
              clientId: v.client.id || '',
              removeDates: v.currentDateStr !== normDestDate ? [v.currentDateStr] : [],
              addDates: [normDestDate],
              updatedBy: currentUser?.name,
            })
          )
      );

      await handleSaveTimetableToCloud(true);
      const shiftedCount = bulkShiftTargets.length;
      setShowBulkShiftModal(false);
      setBulkShiftTargets([]);
      setSelectedVisitIds(new Set());
      showAppToast(
        language === 'ar'
          ? `تم ترحيل ${shiftedCount} زيارة إلى ${normDestDate} ومزامنتها عبر كل الجداول ومسار GPS.`
          : `Shifted ${shiftedCount} visits to ${normDestDate} — synced across Monthly Schedule, Schedule Editor & GPS Route.`,
        'success'
      );
    } catch (err) {
      console.error('Error shifting selected visits:', err);
      showAppToast(language === 'ar' ? 'فشل ترحيل المواعيد المحددة.' : 'Failed to shift selected visits.', 'error');
    } finally {
      setIsBulkProcessing(false);
    }
  };

  const toggleVisitSelection = (visitId: string, e?: React.MouseEvent | React.ChangeEvent) => {
    if (e) e.stopPropagation();
    setSelectedVisitIds((prev) => {
      const next = new Set(prev);
      if (next.has(visitId)) {
        next.delete(visitId);
      } else {
        next.add(visitId);
      }
      return next;
    });
  };

  const handleToggleSelectAllForList = (visits: ScheduledClean[]) => {
    const visibleIds = visits.map((v) => v.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedVisitIds.has(id));
    setSelectedVisitIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        visibleIds.forEach((id) => next.delete(id));
      } else {
        visibleIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const handleDeleteVisitFromReschedule = async () => {
    if (!rescheduleTarget) return;
    setIsSavingReschedule(true);
    try {
      const visitInfo = visitNumberMap.get(rescheduleTarget.id);
      const confirmed = await requestPasswordDeletion({
        currentUser: getSecurityActor(),
        actionType: 'SERVICE_LOG_DELETE',
        actionTitleEn: 'Delete Scheduled Service Log',
        actionTitleAr: 'حذف سجل الزيارة المجدولة',
        targetDetailsEn: `${rescheduleTarget.client.name} (${rescheduleTarget.client.id}) — ${rescheduleTarget.currentDateStr}`,
        targetDetailsAr: `${rescheduleTarget.client.name} (${rescheduleTarget.client.id}) — ${rescheduleTarget.currentDateStr}`,
        entityType: 'service_log',
        entityId: rescheduleTarget.log?.id || rescheduleTarget.id,
        entityLabel: `${rescheduleTarget.client.name} — ${rescheduleTarget.currentDateStr}`,
        changeSummary: `Deleted service log for ${rescheduleTarget.client.name} (${rescheduleTarget.client.id}) scheduled on ${rescheduleTarget.currentDateStr} (original: ${rescheduleTarget.originalDateStr})`,
        beforeSnapshot: {
          visitId: rescheduleTarget.id,
          logId: rescheduleTarget.log?.id || null,
          clientId: rescheduleTarget.client.id,
          clientName: rescheduleTarget.client.name,
          originalDate: rescheduleTarget.originalDateStr,
          currentDate: rescheduleTarget.currentDateStr,
          status: rescheduleTarget.status,
          visitNumber: visitInfo?.visitNumber || null,
        }
      });
      if (!confirmed) {
        markSaveActionFailure();
        return;
      }

      await performVisitDeletion(rescheduleTarget, rescheduleComments.trim());
      setSelectedVisitIds((prev) => {
        if (!prev.has(rescheduleTarget.id)) return prev;
        const next = new Set(prev);
        next.delete(rescheduleTarget.id);
        return next;
      });
      await handleSaveTimetableToCloud(true);
      showAppToast(language === 'ar' ? 'تم حذف الزيارة من جدول المواعيد وتوثيق العملية بنجاح.' : 'Visit successfully deleted from schedule and action recorded.', 'success');
      setIsSavingReschedule(false);
      await new Promise((r) => setTimeout(r, 620));
      setRescheduleTarget(null);
      setShowRescheduleDeleteConfirm(false);
    } catch (err) {
      console.error('Error deleting visit from schedule:', err);
      showAppToast('Failed to delete visit.', 'error');
    } finally {
      setIsSavingReschedule(false);
    }
  };

  // Save Custom Visit in Monthly Schedule Customizer / Day View
  const handleSaveCustomVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingCustomVisit) return;
    if (!addCustomClientId || !addCustomDate) {
      showAppToast(language === 'ar' ? 'يرجى اختيار العميل وتحديد التاريخ.' : 'Please select a client and date.', 'warning');
      return;
    }
    const client = clients.find(c => c.id === addCustomClientId);
    if (!client) {
      showAppToast(language === 'ar' ? 'العميل غير موجود.' : 'Selected client not found.', 'error');
      return;
    }

    setIsSavingCustomVisit(true);
    setCustomScheduleSuccess(null);

    try {
      const result = await upsertScheduledVisitInCloud({
        client,
        targetDateStr: addCustomDate,
        timeIn: addCustomTimeIn,
        timeOut: addCustomTimeOut,
        comments: addCustomComments.trim()
          ? `[Custom Scheduled] ${addCustomComments.trim()}`
          : '[Custom Scheduled Visit]',
        knownLogs: combinedServiceLogs,
        updatedBy: currentUser?.name,
      });

      if (result.savedLog && result.outcome !== 'already_done') {
        setOptimisticScheduledLogs((prev) => {
          const effTarget = result.dateStr;
          const filtered = prev.filter(
            (p) =>
              !(
                p.clientId === client.id &&
                (getEffectiveServiceLogDate(p) || normalizeServiceDateISO(p.originalDate) || p.originalDate) === effTarget
              )
          );
          return [result.savedLog, ...filtered];
        });
      }

      setOfflineServiceLogs(getQueuedServiceLogs());
      await handleSaveTimetableToCloud(true);

      // Keep Calendar / Day View synced to the date of the added visit
      if (result.dateStr && result.dateStr.length >= 7) {
        const targetMonth = result.dateStr.slice(0, 7);
        if (targetMonth !== customizerMonth && !fullScreenDayDate) {
          setCustomizerMonth(targetMonth);
        }
        if (fullScreenDayDate && fullScreenDayDate !== result.dateStr) {
          setFullScreenDayDate(result.dateStr);
        }
      }

      if (result.outcome === 'already_done') {
        const msg = language === 'ar'
          ? `توجد زيارة مكتملة وموثقة بالفعل للعميل ${client.name} بتاريخ ${result.dateStr} — لم يتم إنشاء تكرار.`
          : `${client.name} already has a completed visit logged on ${result.dateStr} — duplicate skipped.`;
        setCustomScheduleSuccess(msg);
        showAppToast(msg, 'info');
      } else if (result.outcome === 'updated') {
        const msg = language === 'ar'
          ? `تم تحديث ومزامنة موعد العميل ${client.name} بتاريخ ${result.dateStr} عبر الجدول الشهري ومحرر التقويم ومسار GPS (بدون تكرار).`
          : `Updated & synced ${client.name} on ${result.dateStr} across Monthly Schedule, Schedule Editor & GPS Route (no duplicate created).`;
        setCustomScheduleSuccess(msg);
        showAppToast(msg, 'success');
        setShowDayAddForm(false);
        setAddCustomClientId('');
      } else if (result.outcome === 'queued') {
        const msg = language === 'ar'
          ? `تم حفظ موعد ${client.name} بتاريخ ${result.dateStr} محلياً وسيتم رفعه تلقائياً عند توفر الاتصال.`
          : `Saved ${client.name} on ${result.dateStr} locally — will sync to cloud automatically.`;
        setCustomScheduleSuccess(msg);
        showAppToast(msg, 'success');
        setShowDayAddForm(false);
        setAddCustomClientId('');
      } else {
        const msg = language === 'ar'
          ? `تمت جدولة ونشر الموعد للعميل ${client.name} بتاريخ ${result.dateStr} ومزامنته مع مسار GPS والجدول الشهري.`
          : `Scheduled & synced ${client.name} on ${result.dateStr} across Monthly Schedule, Schedule Editor & GPS Route.`;
        setCustomScheduleSuccess(msg);
        showAppToast(msg, 'success');
        setShowDayAddForm(false);
        setAddCustomClientId('');
      }
      setAddCustomComments('');
    } catch (err) {
      console.error('Error adding custom visit:', err);
      showAppToast(language === 'ar' ? 'فشل إضافة الزيارة المجدولة.' : 'Failed to add custom visit to schedule.', 'error');
    } finally {
      setIsSavingCustomVisit(false);
    }
  };

  // Client-Specific Whole-Month Schedule Generator
  const handleGenerateClientMonthlySchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingMonthlySchedule) return;
    if (!monthlyClientId) {
      showAppToast(language === 'ar' ? 'يرجى اختيار العميل.' : 'Please select a client.', 'warning');
      return;
    }
    if (!monthlyTargetMonth) {
      showAppToast(language === 'ar' ? 'يرجى اختيار الشهر المستهدف.' : 'Please select target month.', 'warning');
      return;
    }

    setIsSavingMonthlySchedule(true);
    setCustomScheduleSuccess(null);

    try {
      const parts = monthlyTargetMonth.split('-');
      const year = parseInt(parts[0], 10);
      const monthIdx = parseInt(parts[1], 10) - 1; // 0-indexed month

      const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
      const rawDates: string[] = [];

      if (monthlyPattern === 'weekly') {
        for (let day = 1; day <= daysInMonth; day++) {
          const dateObj = new Date(year, monthIdx, day);
          const dayOfWeek = dateObj.getDay();
          if (monthlySelectedDaysOfWeek.includes(dayOfWeek)) {
            const formattedDate = `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            rawDates.push(formattedDate);
          }
        }
      } else if (monthlyPattern === 'interval') {
        const interval = Math.max(1, monthlyIntervalDays);
        for (let day = 1; day <= daysInMonth; day += interval) {
          const formattedDate = `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          rawDates.push(formattedDate);
        }
      } else if (monthlyPattern === 'specific_days') {
        const parsedDays = monthlySpecificDaysStr
          .split(',')
          .map(d => parseInt(d.trim(), 10))
          .filter(d => !isNaN(d) && d >= 1 && d <= daysInMonth);

        for (const day of parsedDays) {
          const formattedDate = `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          rawDates.push(formattedDate);
        }
      }

      const generatedDates = Array.from(new Set(rawDates)).sort();

      if (generatedDates.length === 0) {
        showAppToast(language === 'ar' ? 'لم يتم إنتاج أي تواريخ مطابقة للشروط المحددة.' : 'No matching dates generated for the specified parameters.', 'warning');
        setIsSavingMonthlySchedule(false);
        return;
      }

      const client = clients.find(c => c.id === monthlyClientId);
      const clientName = client?.name || 'Client';
      const serviceLogsRef = collection(db, 'service_logs');
      const nowIso = new Date().toISOString();

      // Load client's existing cloud logs so we never create simultaneous duplicate entries
      const clientLogsSnapshot = await getDocs(
        query(serviceLogsRef, where('clientId', '==', monthlyClientId))
      );
      const cloudClientLogs: ServiceLog[] = clientLogsSnapshot.docs.map(
        (d: any) => ({ id: d.id, ...(d.data() as any) } as ServiceLog)
      );

      const ops: BatchMutationOp[] = [];
      const syncedDates: string[] = [];

      generatedDates.forEach((dateStr) => {
        const matching = cloudClientLogs.filter((l) => {
          const orig = normalizeServiceDateISO(l.originalDate) || l.originalDate;
          const resched = l.rescheduledDate ? (normalizeServiceDateISO(l.rescheduledDate) || l.rescheduledDate) : '';
          return orig === dateStr || resched === dateStr;
        });

        // Never overwrite or duplicate an already completed visit on this date
        if (matching.some((l) => (l.status || '').toLowerCase() === 'done')) {
          syncedDates.push(dateStr);
          return;
        }

        const existingDoc = matching[0];
        const origDate = existingDoc
          ? (normalizeServiceDateISO(existingDoc.originalDate) || existingDoc.originalDate)
          : dateStr;

        const safeMonthlyLoc = (existingDoc?.locationName || client?.location || '').trim().slice(0, 600);
        const payload = sanitizeFirestoreWritePayload({
          clientId: monthlyClientId.slice(0, 150) || 'UNKNOWN',
          clientName: clientName.trim().slice(0, 300) || 'Client',
          ...(safeMonthlyLoc ? { locationName: safeMonthlyLoc } : {}),
          originalDate: origDate.trim().slice(0, 40),
          status: 'rescheduled' as const,
          rescheduledDate: dateStr.trim().slice(0, 40),
          timeIn: monthlyTimeIn.slice(0, 40),
          timeOut: monthlyTimeOut.slice(0, 40),
          comments: (monthlyComments.trim()
            ? `[Monthly Auto-Schedule] ${monthlyComments.trim()}`
            : `[Monthly Scheduled Visit]`
          ).slice(0, 10000),
          ...(existingDoc?.serviceRequestId ? { serviceRequestId: String(existingDoc.serviceRequestId).slice(0, 150) } : {}),
          ...(existingDoc?.assignedVehicleId ? { assignedVehicleId: String(existingDoc.assignedVehicleId).slice(0, 150) } : {}),
          ...(existingDoc?.assignedVehiclePlate ? { assignedVehiclePlate: String(existingDoc.assignedVehiclePlate).slice(0, 80) } : {}),
          ...(existingDoc?.assignedDriverName ? { assignedDriverName: String(existingDoc.assignedDriverName).slice(0, 200) } : {}),
          updatedAt: nowIso.slice(0, 64),
        });

        syncedDates.push(dateStr);
        if (existingDoc?.id && !existingDoc.id.startsWith('synth_log_') && !existingDoc.id.startsWith('offline_temp_log_')) {
          ops.push({ type: 'set', ref: doc(db, 'service_logs', existingDoc.id), data: payload });
        } else {
          ops.push({ type: 'set', ref: doc(serviceLogsRef), data: payload });
        }
      });

      await batchCommitOperations(ops);
      if (syncedDates.length > 0) {
        await syncDailyTripRouteMembership({
          clientId: monthlyClientId,
          addDates: syncedDates,
          updatedBy: currentUser?.name,
        });
      }
      await handleSaveTimetableToCloud(true);

      setCustomScheduleSuccess(
        language === 'ar'
          ? `تمت جدولة ومزامنة ${syncedDates.length} موعد للعميل ${clientName} لشهر ${monthlyTargetMonth} عبر كل الجداول ومسار GPS (بدون تكرار).`
          : `Scheduled & synced ${syncedDates.length} visits for ${clientName} (${monthlyTargetMonth}) across Monthly Schedule, Schedule Editor & GPS Route.`
      );
      setMonthlyComments('');
    } catch (err) {
      console.error('Error generating monthly schedule:', err);
      showAppToast('Failed to generate monthly schedule for client.', 'error');
    } finally {
      setIsSavingMonthlySchedule(false);
    }
  };

  return (
    <div id="calendar-schedule-card" className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-6">
      {/* Inner View Navigation */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4 mb-5 gap-3">
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('schedule')}
            className={`min-h-[44px] flex items-center justify-center sm:justify-start gap-2 px-3.5 py-2 text-xs font-semibold rounded-xl transition cursor-pointer ${
              activeTab === 'schedule'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 sm:bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Calendar className="w-4 h-4 shrink-0" />
            <span>{language === 'ar' ? 'الجدول اليومي' : 'Daily Schedule'}</span>
          </button>
          {!isTechnician && (
            <button
              type="button"
              onClick={() => setActiveTab('editor')}
              className={`min-h-[44px] flex items-center justify-center sm:justify-start gap-2 px-3.5 py-2 text-xs font-semibold rounded-xl transition cursor-pointer ${
                activeTab === 'editor'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 sm:bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Grid className="w-4 h-4 shrink-0" />
              <span>{language === 'ar' ? 'التقويم الشهري' : 'Monthly Calendar'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('logs')}
            className={`min-h-[44px] flex items-center justify-center sm:justify-start gap-2 px-3.5 py-2 text-xs font-semibold rounded-xl transition cursor-pointer col-span-2 sm:col-span-1 ${
              activeTab === 'logs'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 sm:bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <ClipboardList className="w-4 h-4 shrink-0" />
            <span>{language === 'ar' ? 'سجل الزيارات' : 'Visit History'}</span>
            {loggedServiceLogs.length > 0 && (
              <span className={`text-xs font-mono tabular-nums ${activeTab === 'logs' ? 'text-indigo-100' : 'text-slate-400'}`}>
                {loggedServiceLogs.length}
              </span>
            )}
          </button>
        </div>

        {userRole !== 'accountant' && (!isTechnician || !onOpenQuickVisitLog) && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!isTechnician && (
              <button
                type="button"
                onClick={() => setShowMunicipalLogBookModal(true)}
                className="min-h-[44px] flex items-center gap-1.5 px-3.5 py-2 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold transition cursor-pointer border border-slate-200 dark:border-slate-700 whitespace-nowrap shrink-0"
                title={language === 'ar' ? 'طباعة سجل صيانة مصائد الدهون المعتمد لدى بلدية مدينة العين' : 'Print Al Ain Municipality Grease Trap Log Book'}
              >
                <FileText className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>{language === 'ar' ? 'سجل البلدية' : 'Municipal Log Book'}</span>
              </button>
            )}
            {!onOpenQuickVisitLog && (
              <button
                type="button"
                onClick={handleAddNewLogClick}
                className="min-h-[44px] flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>{language === 'ar' ? 'تسجيل زيارة' : 'Add Visit Log'}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {activeTab === 'schedule' ? (
        <>
          {/* Clean Schedule Filter & Search Toolbar */}
          <div className="space-y-3 mb-5 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 id="schedule-header" className="text-base font-bold text-slate-900 dark:text-white">
                  {getHeaderTitle()}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  <span className="font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-300">
                    {filteredCleans.length}
                  </span>{' '}
                  {language === 'ar' ? 'زيارة · اضغط تم للإنجاز السريع أو توثيق للصور والتوقيع' : 'visits · tap Quick Done for routine check-off or Log for photos & signature'}
                </p>
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={scheduleSearchQuery}
                  onChange={(e) => setScheduleSearchQuery(e.target.value)}
                  placeholder={language === 'ar' ? 'ابحث باسم العميل أو المنطقة...' : 'Search client or area...'}
                  className="w-full min-h-[44px] pl-9 pr-8 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                {scheduleSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setScheduleSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer p-1"
                    aria-label="Clear filter"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'today', label: language === 'ar' ? 'اليوم' : 'Today' },
                  { id: 'tomorrow', label: language === 'ar' ? 'الغد' : 'Tomorrow' },
                  { id: 'weekly', label: language === 'ar' ? 'الأسبوع' : 'This Week' },
                  { id: 'monthly', label: language === 'ar' ? '30 يوم' : '30 Days' },
                ].map((win) => (
                  <button
                    key={win.id}
                    type="button"
                    onClick={() => {
                      setScheduleFilter(win.id as any);
                      if (win.id !== 'monthly') setCustomFilterDate('');
                    }}
                    className={`min-h-[40px] px-3 py-1.5 text-xs font-semibold rounded-xl transition cursor-pointer ${
                      scheduleFilter === win.id
                        ? 'bg-slate-900 dark:bg-indigo-600 text-white'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {win.label}
                  </button>
                ))}

                <div className="flex items-center gap-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 min-h-[40px]">
                  <input
                    type="date"
                    value={customFilterDate}
                    onChange={(e) => {
                      const selectedVal = e.target.value;
                      setCustomFilterDate(selectedVal);
                      if (selectedVal) setScheduleFilter('date');
                    }}
                    className="bg-transparent border-none text-xs font-mono font-semibold text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer"
                    aria-label={language === 'ar' ? 'تاريخ محدد' : 'Pick a date'}
                  />
                  {scheduleFilter === 'date' && (
                    <button
                      type="button"
                      onClick={() => {
                        setScheduleFilter('today');
                        setCustomFilterDate('');
                      }}
                      className="text-slate-400 hover:text-rose-500 p-1 cursor-pointer"
                      title={language === 'ar' ? 'مسح التاريخ' : 'Clear date'}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'all', label: language === 'ar' ? 'الكل' : 'All', count: scheduleStatusCounts.all },
                  { id: 'pending', label: language === 'ar' ? 'متبقي' : 'Pending', count: scheduleStatusCounts.pending },
                  { id: 'completed', label: language === 'ar' ? 'مكتمل' : 'Done', count: scheduleStatusCounts.completed },
                  { id: 'rescheduled', label: language === 'ar' ? 'مؤجل' : 'Scheduled', count: scheduleStatusCounts.rescheduled },
                  { id: 'cancelled', label: language === 'ar' ? 'ملغي' : 'Cancelled', count: scheduleStatusCounts.cancelled },
                ].map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setScheduleStatusFilter(st.id as any)}
                    className={`min-h-[38px] px-2.5 py-1 text-xs font-semibold rounded-lg transition cursor-pointer flex items-center gap-1.5 ${
                      scheduleStatusFilter === st.id
                        ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-700'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span>{st.label}</span>
                    <span className="font-mono tabular-nums text-[11px] opacity-75">{st.count}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {filteredCleans.length === 0 ? (
            <div className="text-center py-12 px-4 text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-2xl bg-slate-50/50 dark:bg-slate-800/30 space-y-3">
              <Calendar className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto" />
              <div>
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  {language === 'ar'
                    ? scheduleFilter === 'today'
                      ? 'لا توجد زيارات مجدولة لليوم'
                      : scheduleFilter === 'tomorrow'
                        ? 'لا توجد زيارات مجدولة للغد'
                        : scheduleFilter === 'date'
                          ? `لا توجد زيارات مجدولة بتاريخ ${formatDateDDMMYYYY(customFilterDate)}`
                          : 'لا توجد زيارات مطابقة للتصفية'
                    : scheduleFilter === 'today'
                      ? 'No visits scheduled for today'
                      : scheduleFilter === 'tomorrow'
                        ? 'No visits scheduled for tomorrow'
                        : scheduleFilter === 'date'
                          ? `No visits scheduled for ${formatDateDDMMYYYY(customFilterDate)}`
                          : 'No visits match your current filter'}
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  {language === 'ar'
                    ? 'يمكنك تسجيل زيارة جديدة الآن أو تغيير نطاق التاريخ.'
                    : 'Tap New Visit Log to record a visit, or pick another day above.'}
                </p>
              </div>
              {userRole !== 'accountant' && (
                <button
                  type="button"
                  onClick={handleAddNewLogClick}
                  className="min-h-[44px] px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>{language === 'ar' ? 'تسجيل زيارة جديدة' : 'New Visit Log'}</span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[560px] overflow-y-auto pr-1">
              {filteredCleans.map((scheduled, index) => {
                const isToday = scheduled.date.toDateString() === today.toDateString();
                const coords = getClientCoordinates(scheduled.client);
                const phoneClean = (scheduled.client.phone || '').replace(/[^0-9+]/g, '');
                const sameDayCleans = filteredCleans.filter((c) => c.currentDateStr === scheduled.currentDateStr);
                const stopIdx = sameDayCleans.length > 1 ? sameDayCleans.findIndex((c) => c.id === scheduled.id) + 1 : 0;
                const vInfo = scheduled.status !== 'cancelled' ? visitNumberMap.get(scheduled.id) : undefined;
                const canQuickComplete = userRole !== 'accountant' && scheduled.status !== 'done' && scheduled.status !== 'cancelled';
                const isQuickSaving = quickCompletingId === scheduled.id;

                const statusText =
                  scheduled.status === 'done'
                    ? language === 'ar' ? 'مكتمل' : 'Done'
                    : scheduled.status === 'cancelled'
                      ? language === 'ar' ? 'ملغي' : 'Cancelled'
                      : scheduled.status === 'rescheduled'
                        ? language === 'ar' ? 'مجدول' : 'Scheduled'
                        : language === 'ar' ? 'قيد الانتظار' : 'Pending';

                return (
                  <div
                    key={`${scheduled.id}-${index}`}
                    onClick={() => handleItemClick(scheduled)}
                    className={`p-3.5 rounded-xl border flex flex-col lg:flex-row lg:items-center justify-between gap-3 transition cursor-pointer ${
                      scheduled.status === 'done'
                        ? 'border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/20 dark:bg-emerald-950/15 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/30'
                        : scheduled.status === 'cancelled'
                          ? 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60 opacity-75'
                          : isToday
                            ? 'border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <div className="flex items-start sm:items-center gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setFullScreenDayDate(scheduled.currentDateStr);
                        }}
                        className={`p-2 rounded-xl text-center flex flex-col justify-center min-w-[54px] min-h-[54px] border shrink-0 transition cursor-pointer ${
                          scheduled.status === 'done'
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : scheduled.status === 'cancelled'
                              ? 'bg-rose-600 text-white border-rose-600'
                              : isToday
                                ? 'bg-indigo-600 text-white border-indigo-600'
                                : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                        }`}
                        title={language === 'ar' ? `فتح يوم ${formatDateDDMMYYYY(scheduled.currentDateStr)}` : `Open full day view for ${formatDateDDMMYYYY(scheduled.currentDateStr)}`}
                      >
                        <span className="text-[10px] font-semibold uppercase leading-none opacity-85">
                          {scheduled.date.toLocaleDateString('en-US', { weekday: 'short' })}
                        </span>
                        <span className="text-base font-bold font-mono tabular-nums leading-tight mt-0.5">
                          {scheduled.date.getDate()}
                        </span>
                        <span className="text-[9px] uppercase leading-none opacity-80">
                          {scheduled.date.toLocaleDateString('en-US', { month: 'short' })}
                        </span>
                      </button>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-bold text-slate-900 dark:text-white text-sm truncate">
                            {language === 'ar' && scheduled.client.nameAr ? scheduled.client.nameAr : scheduled.client.name}
                          </h4>
                          <span className={`inline-flex items-center gap-1 text-xs font-semibold ${
                            scheduled.status === 'done'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : scheduled.status === 'cancelled'
                                ? 'text-rose-700 dark:text-rose-400'
                                : scheduled.status === 'rescheduled'
                                  ? 'text-indigo-700 dark:text-indigo-400'
                                  : 'text-amber-700 dark:text-amber-400'
                          }`}>
                            {scheduled.status === 'done' ? (
                              <CheckCircle className="w-3.5 h-3.5 shrink-0" />
                            ) : scheduled.status === 'cancelled' ? (
                              <XCircle className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <Clock className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span>{statusText}</span>
                          </span>
                          {(scheduled.log as any)?.isOfflinePending && (
                            <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                              · {language === 'ar' ? 'بانتظار المزامنة' : 'Pending sync'}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-mono tabular-nums">{formatDateDDMMYYYY(scheduled.currentDateStr)}</span>
                          {scheduled.client.branchName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{scheduled.client.branchName}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{getServiceLabel(scheduled.client.serviceType)}</span>
                          {stopIdx > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums text-indigo-600 dark:text-indigo-400 font-semibold">
                                {language === 'ar' ? `محطة #${stopIdx}` : `Stop #${stopIdx}`}
                              </span>
                            </>
                          )}
                          {vInfo && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">
                                {language === 'ar' ? `زيارة ${vInfo.visitNumber}` : `Visit ${vInfo.visitNumber}`}
                              </span>
                            </>
                          )}
                          {scheduled.isOffDay && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-amber-600 dark:text-amber-400 font-medium">
                                {scheduled.offDayReason || (language === 'ar' ? 'عطلة' : 'Off Day')}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right Side Quick Field Actions (44px+ touch targets) */}
                    <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
                      {canViewFinancials(userRole) && scheduled.client.pricePerClean > 0 && (
                        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 font-mono tabular-nums mr-1">
                          AED {scheduled.client.pricePerClean}
                        </span>
                      )}

                      {phoneClean && (
                        <>
                          <a
                            href={`tel:${phoneClean}`}
                            onClick={(e) => e.stopPropagation()}
                            className="min-h-[42px] min-w-[42px] p-2 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-xl border border-slate-200 dark:border-slate-700 transition flex items-center justify-center"
                            title={language === 'ar' ? 'اتصال' : 'Call'}
                          >
                            <Phone className="w-4 h-4" />
                          </a>
                          <a
                            href={`https://wa.me/${phoneClean.replace(/[^0-9]/g, '')}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="min-h-[42px] min-w-[42px] p-2 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 text-emerald-700 dark:text-emerald-300 rounded-xl border border-emerald-200 dark:border-emerald-800 transition flex items-center justify-center"
                            title="WhatsApp"
                          >
                            <MessageSquare className="w-4 h-4" />
                          </a>
                        </>
                      )}

                      <a
                        href={`https://www.google.com/maps/dir/?api=1&destination=${coords.lat},${coords.lng}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="min-h-[42px] px-3 py-2 bg-slate-50 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 transition flex items-center gap-1.5"
                        title={language === 'ar' ? 'خرائط جوجل' : 'Navigate'}
                      >
                        <Navigation className="w-4 h-4" />
                        <span>{language === 'ar' ? 'خريطة' : 'Map'}</span>
                      </a>

                      {userRole !== 'accountant' && (
                        <button
                          type="button"
                          onClick={(e) => handleOpenQuickReschedule(scheduled, e)}
                          className="min-h-[42px] px-3 py-2 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 transition cursor-pointer flex items-center gap-1.5"
                          title={language === 'ar' ? 'تغيير التاريخ' : 'Move Date'}
                        >
                          <RefreshCw className="w-3.5 h-3.5 text-indigo-500" />
                          <span>{language === 'ar' ? 'تأجيل' : 'Move'}</span>
                        </button>
                      )}

                      {canQuickComplete && (
                        <button
                          type="button"
                          disabled={isQuickSaving}
                          onClick={(e) => handleQuickMarkDone(scheduled, e)}
                          className="min-h-[42px] px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                          title={language === 'ar' ? 'تأكيد الإنجاز بضغطة واحدة' : 'Mark completed in 1 tap'}
                        >
                          {isQuickSaving ? <WingiInlineLoader className="w-5 h-5" /> : <Check className="w-4 h-4" />}
                          <span>{language === 'ar' ? 'تم' : 'Quick Done'}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleItemClick(scheduled);
                        }}
                        className={`min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                          scheduled.status === 'done'
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                            : 'bg-slate-900 dark:bg-indigo-600 text-white hover:bg-slate-800 dark:hover:bg-indigo-500'
                        }`}
                      >
                        <span>
                          {scheduled.status === 'done'
                            ? language === 'ar' ? 'عرض' : 'View'
                            : language === 'ar' ? 'توثيق' : 'Log'}
                        </span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : activeTab === 'editor' ? (
        <div className="space-y-4">
          {/* Clean Compact Month & Tools Header */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-1 rounded-xl">
                <button
                  type="button"
                  onClick={handlePrevCustomizerMonth}
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center hover:bg-white dark:hover:bg-slate-700 rounded-lg text-slate-600 dark:text-slate-300 transition cursor-pointer"
                  title={language === 'ar' ? 'الشهر السابق' : 'Previous Month'}
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <input
                  type="month"
                  value={customizerMonth}
                  onChange={(e) => {
                    setCustomizerMonth(e.target.value);
                    setEditorDateFilter('');
                    setSelectedVisitIds(new Set());
                  }}
                  className="px-2 py-1 bg-transparent text-xs font-bold font-mono tabular-nums text-slate-900 dark:text-white text-center focus:outline-none cursor-pointer"
                />
                <button
                  type="button"
                  onClick={handleNextCustomizerMonth}
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center hover:bg-white dark:hover:bg-slate-700 rounded-lg text-slate-600 dark:text-slate-300 transition cursor-pointer"
                  title={language === 'ar' ? 'الشهر التالي' : 'Next Month'}
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl gap-1 border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setCustomizerViewMode('grid')}
                  className={`min-h-[36px] flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    customizerViewMode === 'grid'
                      ? 'bg-white dark:bg-indigo-600 text-indigo-700 dark:text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Grid className="w-3.5 h-3.5" />
                  <span>{language === 'ar' ? 'التقويم' : 'Calendar'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCustomizerViewMode('list')}
                  className={`min-h-[36px] flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    customizerViewMode === 'list'
                      ? 'bg-white dark:bg-indigo-600 text-indigo-700 dark:text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  <span>{language === 'ar' ? 'قائمة' : 'List'}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowScheduleMaker((prev) => !prev)}
                className={`min-h-[42px] flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                  showScheduleMaker
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-700'
                    : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                }`}
              >
                <Plus className="w-4 h-4" />
                <span>{language === 'ar' ? 'إضافة / توليد جدول' : 'Add Schedule'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowCalendarDocModal(true)}
                className="min-h-[42px] flex items-center gap-1.5 px-3.5 py-2 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold transition cursor-pointer"
              >
                <Eye className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>{language === 'ar' ? 'طباعة / PDF' : 'Print / PDF'}</span>
              </button>
            </div>
          </div>

          {/* Client & Search Filters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <ClientLookupInput
              clients={clients}
              value={customizerClientId}
              onChange={setCustomizerClientId}
              language={language}
              variant="light"
              emptyValue="all"
              emptyOptionLabel={language === 'ar' ? 'جميع العملاء (الكل)' : 'All Clients'}
              placeholder={language === 'ar' ? 'اختر عميلاً أو عرض الكل...' : 'Filter by client...'}
              inputClassName="w-full min-h-[42px] pl-9 pr-14 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-800 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
              <input
                type="text"
                placeholder={language === 'ar' ? 'بحث بالاسم أو الفرع...' : 'Search by client name or branch...'}
                value={customizerSearch}
                onChange={(e) => setCustomizerSearch(e.target.value)}
                className="w-full min-h-[42px] pl-9 pr-8 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              {customizerSearch && (
                <button
                  type="button"
                  onClick={() => setCustomizerSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer p-1"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {customScheduleSuccess && (
            <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-semibold rounded-xl flex items-center justify-between gap-2">
              <span>{customScheduleSuccess}</span>
              <button type="button" onClick={() => setCustomScheduleSuccess(null)} className="p-1 text-emerald-700 dark:text-emerald-300 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Collapsible Add / Generate Schedule Panel */}
          {showScheduleMaker && (
            <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3 gap-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    {language === 'ar' ? 'إضافة أو توليد مواعيد' : 'Add or Generate Visits'}
                  </h4>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="grid grid-cols-2 bg-slate-200/80 dark:bg-slate-900 p-1 rounded-xl gap-1">
                    <button
                      type="button"
                      onClick={() => setScheduleMakerMode('single')}
                      className={`min-h-[38px] flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                        scheduleMakerMode === 'single'
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{language === 'ar' ? 'زيارة واحدة' : 'Single Visit'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setScheduleMakerMode('client_monthly')}
                      className={`min-h-[38px] flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                        scheduleMakerMode === 'client_monthly'
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Calendar className="w-3.5 h-3.5" />
                      <span>{language === 'ar' ? 'جدول شهري للعميل' : 'Client Monthly'}</span>
                    </button>
                  </div>

                  <SaveActionButton
                    type="button"
                    isLoading={isDeletingAutoSchedules}
                    isAr={language === 'ar'}
                    savingText={language === 'ar' ? 'جاري المسح...' : 'Clearing...'}
                    savedText={language === 'ar' ? 'تم المسح' : 'Cleared'}
                    onClick={handleDeleteAllSchedules}
                    disabled={isDeletingAutoSchedules}
                    className="min-h-[40px] flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 whitespace-nowrap"
                    title={language === 'ar' ? 'حذف جميع الجداول غير المكتملة' : 'Clear all uncompleted schedules'}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{language === 'ar' ? 'مسح غير المكتملة' : 'Clear Uncompleted'}</span>
                  </SaveActionButton>
                </div>
              </div>

              {scheduleMakerMode === 'single' && (
                <form onSubmit={handleSaveCustomVisit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
                  <div className="lg:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {language === 'ar' ? 'العميل' : 'Client'}
                    </label>
                    <ClientLookupInput
                      clients={clients}
                      value={addCustomClientId}
                      onChange={setAddCustomClientId}
                      language={language}
                      variant="light"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {language === 'ar' ? 'التاريخ' : 'Visit Date'}
                    </label>
                    <input
                      type="date"
                      required
                      value={addCustomDate}
                      onChange={(e) => setAddCustomDate(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-semibold text-slate-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {language === 'ar' ? 'الوقت المتوقع' : 'Time Window'}
                    </label>
                    <div className="flex items-center gap-1">
                      <input
                        type="time"
                        value={addCustomTimeIn}
                        onChange={(e) => setAddCustomTimeIn(e.target.value)}
                        className="w-1/2 min-h-[42px] px-2 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-900 dark:text-white"
                      />
                      <input
                        type="time"
                        value={addCustomTimeOut}
                        onChange={(e) => setAddCustomTimeOut(e.target.value)}
                        className="w-1/2 min-h-[42px] px-2 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {language === 'ar' ? 'ملاحظات (اختياري)' : 'Notes (optional)'}
                    </label>
                    <input
                      type="text"
                      value={addCustomComments}
                      onChange={(e) => setAddCustomComments(e.target.value)}
                      placeholder={language === 'ar' ? 'تعليمات للفريق...' : 'Team notes...'}
                      className="w-full min-h-[42px] px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <SaveActionButton
                      type="submit"
                      isLoading={isSavingCustomVisit}
                      isAr={language === 'ar'}
                      savingText={language === 'ar' ? 'جاري الحفظ...' : 'Saving...'}
                      savedText={language === 'ar' ? 'تمت الإضافة' : 'Saved'}
                      disabled={isSavingCustomVisit}
                      className="w-full min-h-[42px] py-2 px-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      <Plus className="w-4 h-4" />
                      <span>{language === 'ar' ? 'إضافة للجدول' : 'Add Visit'}</span>
                    </SaveActionButton>
                  </div>
                </form>
              )}

              {scheduleMakerMode === 'client_monthly' && (
                <form onSubmit={handleGenerateClientMonthlySchedule} className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                    <div className="md:col-span-6 bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          {language === 'ar' ? '1. اختر العميل' : '1. Select Client'}
                        </label>
                        <ClientLookupInput
                          clients={clients}
                          value={monthlyClientId}
                          onChange={setMonthlyClientId}
                          language={language}
                          variant="light"
                          required
                          inputClassName="w-full min-h-[42px] pl-9 pr-14 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          {language === 'ar' ? '2. الشهر المستهدف' : '2. Target Month'}
                        </label>
                        <input
                          type="month"
                          required
                          value={monthlyTargetMonth}
                          onChange={(e) => setMonthlyTargetMonth(e.target.value)}
                          className="w-full min-h-[42px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-semibold text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>

                    <div className="md:col-span-6 bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3">
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        {language === 'ar' ? '3. نمط التكرار' : '3. Repeat Pattern'}
                      </label>

                      <div className="grid grid-cols-3 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                        <button
                          type="button"
                          onClick={() => setMonthlyPattern('weekly')}
                          className={`min-h-[36px] py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                            monthlyPattern === 'weekly' ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {language === 'ar' ? 'أسبوعي' : 'Weekdays'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setMonthlyPattern('interval')}
                          className={`min-h-[36px] py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                            monthlyPattern === 'interval' ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {language === 'ar' ? 'كل X يوم' : 'Every N Days'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setMonthlyPattern('specific_days')}
                          className={`min-h-[36px] py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                            monthlyPattern === 'specific_days' ? 'bg-indigo-600 text-white' : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {language === 'ar' ? 'أيام محددة' : 'Day Numbers'}
                        </button>
                      </div>

                      {monthlyPattern === 'weekly' && (
                        <div className="flex flex-wrap gap-1.5">
                          {[
                            { day: 0, label: 'Sun' },
                            { day: 1, label: 'Mon' },
                            { day: 2, label: 'Tue' },
                            { day: 3, label: 'Wed' },
                            { day: 4, label: 'Thu' },
                            { day: 5, label: 'Fri' },
                            { day: 6, label: 'Sat' },
                          ].map(d => {
                            const isSelected = monthlySelectedDaysOfWeek.includes(d.day);
                            return (
                              <button
                                key={d.day}
                                type="button"
                                onClick={() => {
                                  if (isSelected) {
                                    setMonthlySelectedDaysOfWeek(prev => prev.filter(x => x !== d.day));
                                  } else {
                                    setMonthlySelectedDaysOfWeek(prev => [...prev, d.day]);
                                  }
                                }}
                                className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                                  isSelected ? 'bg-indigo-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                                }`}
                              >
                                {d.label}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {monthlyPattern === 'interval' && (
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min="1"
                            max="30"
                            value={monthlyIntervalDays}
                            onChange={(e) => setMonthlyIntervalDays(parseInt(e.target.value, 10) || 1)}
                            className="w-24 min-h-[40px] px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold text-slate-900 dark:text-white"
                          />
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            {language === 'ar' ? 'أيام (مثال: 7 أو 14 يوم)' : 'days (e.g. 7, 10, 14 days)'}
                          </span>
                        </div>
                      )}

                      {monthlyPattern === 'specific_days' && (
                        <input
                          type="text"
                          placeholder={language === 'ar' ? 'مثال: 1, 15, 30' : 'e.g. 1, 10, 20, 30'}
                          value={monthlySpecificDaysStr}
                          onChange={(e) => setMonthlySpecificDaysStr(e.target.value)}
                          className="w-full min-h-[40px] px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-900 dark:text-white"
                        />
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-200 dark:border-slate-700 items-center">
                    <div className="flex items-center gap-2">
                      <input
                        type="time"
                        value={monthlyTimeIn}
                        onChange={(e) => setMonthlyTimeIn(e.target.value)}
                        className="w-1/2 min-h-[42px] px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-900 dark:text-white"
                      />
                      <input
                        type="time"
                        value={monthlyTimeOut}
                        onChange={(e) => setMonthlyTimeOut(e.target.value)}
                        className="w-1/2 min-h-[42px] px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-900 dark:text-white"
                      />
                    </div>

                    <input
                      type="text"
                      value={monthlyComments}
                      onChange={(e) => setMonthlyComments(e.target.value)}
                      placeholder={language === 'ar' ? 'ملاحظات الجدول (اختياري)...' : 'Notes (optional)...'}
                      className="w-full min-h-[42px] px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white"
                    />

                    <div className="lg:col-span-2 flex flex-col sm:flex-row items-center gap-2">
                      <SaveActionButton
                        type="submit"
                        isLoading={isSavingMonthlySchedule}
                        isAr={language === 'ar'}
                        savingText={language === 'ar' ? 'جاري التوليد...' : 'Generating...'}
                        savedText={language === 'ar' ? 'تم الحفظ' : 'Saved'}
                        disabled={isSavingMonthlySchedule}
                        className="w-full sm:w-1/2 min-h-[42px] py-2 px-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap"
                      >
                        <Calendar className="w-4 h-4" />
                        <span>{language === 'ar' ? 'توليد مواعيد الشهر' : 'Generate Month'}</span>
                      </SaveActionButton>

                      <SaveActionButton
                        type="button"
                        isLoading={isSavingTimetableGlobal}
                        isAr={language === 'ar'}
                        savingText={language === 'ar' ? 'جاري النشر...' : 'Publishing...'}
                        savedText={language === 'ar' ? 'تم النشر' : 'Published'}
                        onClick={() => handleSaveTimetableToCloud()}
                        disabled={isSavingTimetableGlobal}
                        className="w-full sm:w-1/2 min-h-[42px] py-2 px-4 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap"
                      >
                        <Check className="w-4 h-4" />
                        <span>{language === 'ar' ? 'حفظ ونشر للجميع' : 'Save & Publish'}</span>
                      </SaveActionButton>
                    </div>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* CALENDAR GRID VIEW */}
          {customizerViewMode === 'grid' && (
            <div id="printable-calendar-container" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {language === 'ar'
                    ? 'اضغط على أي يوم لفتح تفاصيله، أو اضغط على اسم العميل لتعديل الموعد'
                    : 'Tap any day to open its visits, or tap a client name to move it'}
                </p>
                <button
                  type="button"
                  onClick={() => setCustomizerViewMode('list')}
                  className="sm:hidden text-xs font-semibold text-indigo-600 dark:text-indigo-400 cursor-pointer"
                >
                  {language === 'ar' ? 'عرض كقائمة أسهل للموبايل ←' : 'Switch to List View →'}
                </button>
              </div>

              {(() => {
                const parts = customizerMonth.split('-');
                const calYear = parseInt(parts[0], 10) || new Date().getFullYear();
                const calMonth = parseInt(parts[1], 10) || (new Date().getMonth() + 1);
                const daysInCalMonth = new Date(calYear, calMonth, 0).getDate();
                const firstDayOfWeek = new Date(calYear, calMonth - 1, 1).getDay(); // 0 = Sun
                const todayStr = getLocalDateStr();

                // Group filtered visits by date string
                const visitsByDateMap: Record<string, ScheduledClean[]> = {};
                optimizedUpcomingCleans.forEach(visit => {
                  if (visit.status === 'cancelled') return;
                  if (!visit.currentDateStr.startsWith(customizerMonth)) return;
                  if (customizerClientId !== 'all' && visit.client.id !== customizerClientId) return;
                  if (customizerSearch) {
                    const q = customizerSearch.toLowerCase();
                    const matchName = visit.client.name.toLowerCase().includes(q);
                    const matchId = (visit.client.id || '').toLowerCase().includes(q);
                    const matchBranch = (visit.client.branchName || '').toLowerCase().includes(q);
                    if (!matchName && !matchId && !matchBranch) return;
                  }
                  if (!visitsByDateMap[visit.currentDateStr]) {
                    visitsByDateMap[visit.currentDateStr] = [];
                  }
                  visitsByDateMap[visit.currentDateStr].push(visit);
                });

                const weekdays = language === 'ar'
                  ? ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']
                  : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

                return (
                  <div className="overflow-x-auto pb-2">
                    <div className="min-w-[680px] space-y-2">
                      {/* Weekday headers */}
                      <div className="grid grid-cols-7 gap-1.5 text-center">
                        {weekdays.map((wd, i) => (
                          <div key={i} className="py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold">
                            {wd}
                          </div>
                        ))}
                      </div>

                      {/* Month days grid */}
                      <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
                        {Array.from({ length: firstDayOfWeek }).map((_, i) => (
                          <div key={`blank-${i}`} className="min-h-[104px] bg-slate-50/50 dark:bg-slate-900/40 rounded-xl border border-slate-100 dark:border-slate-800/70" />
                        ))}

                        {Array.from({ length: daysInCalMonth }).map((_, i) => {
                          const dayNum = i + 1;
                          const dateStr = `${calYear}-${String(calMonth).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
                          const isToday = dateStr === todayStr;
                          const dayVisits = visitsByDateMap[dateStr] || [];

                          return (
                            <div
                              key={dateStr}
                              onClick={() => {
                                setAddCustomDate(dateStr);
                                setFullScreenDayDate(dateStr);
                                setShowDayAddForm(false);
                              }}
                              className={`min-h-[108px] p-2 rounded-xl border transition flex flex-col justify-between cursor-pointer group hover:border-indigo-400 ${
                                isToday
                                  ? 'bg-indigo-50/50 dark:bg-indigo-950/30 border-indigo-400 dark:border-indigo-600'
                                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                              }`}
                              title={language === 'ar' ? `فتح يوم ${formatDateDDMMYYYY(dateStr)}` : `Open day ${formatDateDDMMYYYY(dateStr)}`}
                            >
                              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-1 mb-1">
                                <div className="flex items-center gap-1.5">
                                  <span className={`text-xs font-bold font-mono tabular-nums px-1.5 py-0.5 rounded-md ${
                                    isToday ? 'bg-indigo-600 text-white' : 'text-slate-800 dark:text-slate-200'
                                  }`}>
                                    {dayNum}
                                  </span>
                                  {dayVisits.length > 0 && (
                                    <span className="text-[11px] font-semibold font-mono tabular-nums text-indigo-600 dark:text-indigo-400">
                                      {dayVisits.length}
                                    </span>
                                  )}
                                </div>

                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setAddCustomDate(dateStr);
                                    setFullScreenDayDate(dateStr);
                                    setShowDayAddForm(true);
                                    setCustomScheduleSuccess(null);
                                  }}
                                  className="p-1 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 text-slate-400 hover:text-emerald-600 rounded-lg transition cursor-pointer"
                                  title={language === 'ar' ? `إضافة زيارة ليوم ${formatDateDDMMYYYY(dateStr)}` : `Add visit on ${formatDateDDMMYYYY(dateStr)}`}
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </div>

                              <div className="space-y-1 flex-1 overflow-y-auto max-h-[120px]">
                                {dayVisits.map((visit, vIdx) => {
                                  const vInfo = visitNumberMap.get(visit.id);
                                  return (
                                    <div
                                      key={`${visit.id}-${vIdx}`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleOpenQuickReschedule(visit, e);
                                      }}
                                      className="p-1.5 bg-slate-50 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 border border-slate-200 dark:border-slate-700 rounded-lg transition cursor-pointer"
                                      title={language === 'ar' ? 'اضغط لتعديل الموعد' : 'Tap to move visit date'}
                                    >
                                      <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                                        {visit.client.name}
                                      </p>
                                      <div className="flex items-center justify-between gap-1 text-[10px] text-slate-500 dark:text-slate-400">
                                        <span className="truncate">{visit.client.serviceType.substring(0, 3)}</span>
                                        {vInfo && (
                                          <span className="font-mono tabular-nums text-amber-700 dark:text-amber-400 shrink-0">
                                            #{vInfo.visitNumber}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                                {dayVisits.length === 0 && (
                                  <span className="text-[10px] text-slate-300 dark:text-slate-600 group-hover:text-indigo-500 block text-center py-3 transition">
                                    {language === 'ar' ? '+ فتح اليوم' : '+ Open'}
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* LIST VIEW */}
          {customizerViewMode === 'list' && (() => {
            const monthVisitsBase = optimizedUpcomingCleans.filter(c => {
              if (c.status === 'cancelled') return false;
              if (!c.currentDateStr.startsWith(customizerMonth)) return false;
              if (customizerClientId !== 'all' && c.client.id !== customizerClientId) return false;
              if (customizerSearch) {
                const q = customizerSearch.toLowerCase();
                return (
                  c.client.name.toLowerCase().includes(q) ||
                  (c.client.id || '').toLowerCase().includes(q) ||
                  (c.client.branchName || '').toLowerCase().includes(q)
                );
              }
              return true;
            });

            const distinctDates = Array.from(new Set(monthVisitsBase.map(v => v.currentDateStr))).sort();
            const monthVisits = editorDateFilter
              ? monthVisitsBase.filter(v => v.currentDateStr === editorDateFilter)
              : monthVisitsBase;

            const selectedListVisits = monthVisits.filter(v => selectedVisitIds.has(v.id));
            const allListSelected = monthVisits.length > 0 && monthVisits.every(v => selectedVisitIds.has(v.id));

            return (
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3 gap-2">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <ClipboardList className="w-4 h-4 text-slate-500" />
                    <span>
                      {language === 'ar'
                        ? `الزيارات المجدولة لشهر ${customizerMonth}`
                        : `Scheduled Visits · ${customizerMonth}`}
                    </span>
                  </h4>
                  <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-300 font-mono tabular-nums">
                    {`${monthVisits.length} ${language === 'ar' ? 'زيارة' : 'visits'}`}
                  </span>
                </div>

                {/* Date Picker / Specific Date Multi-Select & Bulk Action Bar */}
                <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-2xl p-3 space-y-2.5">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="date"
                        value={editorDateFilter}
                        onChange={(e) => {
                          setEditorDateFilter(e.target.value);
                          setSelectedVisitIds(new Set());
                        }}
                        className="min-h-[40px] px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-semibold text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        aria-label={language === 'ar' ? 'تحديد تاريخ' : 'Filter date'}
                      />
                      {distinctDates.length > 0 && (
                        <select
                          value={editorDateFilter}
                          onChange={(e) => {
                            setEditorDateFilter(e.target.value);
                            setSelectedVisitIds(new Set());
                          }}
                          className="min-h-[40px] px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        >
                          <option value="">
                            {language === 'ar' ? `كل تواريخ الشهر (${monthVisitsBase.length})` : `All Dates (${monthVisitsBase.length})`}
                          </option>
                          {distinctDates.map((dStr) => {
                            const countOnDate = monthVisitsBase.filter(v => v.currentDateStr === dStr).length;
                            return (
                              <option key={dStr} value={dStr}>
                                {formatDateDDMMYYYY(dStr)} ({countOnDate})
                              </option>
                            );
                          })}
                        </select>
                      )}
                      {editorDateFilter && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditorDateFilter('');
                            setSelectedVisitIds(new Set());
                          }}
                          className="min-h-[40px] px-3 py-1.5 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold cursor-pointer transition"
                        >
                          {language === 'ar' ? 'الكل' : 'All Dates'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const targetD = editorDateFilter || `${customizerMonth}-01`;
                          if (onOpenQuickVisitLog) {
                            onOpenQuickVisitLog({ date: targetD, status: 'rescheduled' });
                            return;
                          }
                          setAddCustomDate(targetD);
                          setFullScreenDayDate(targetD);
                          setShowDayAddForm(true);
                          setCustomScheduleSuccess(null);
                        }}
                        className="min-h-[40px] px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold cursor-pointer transition flex items-center gap-1.5"
                      >
                        <Plus className="w-4 h-4" />
                        <span>{language === 'ar' ? 'إضافة زيارة' : 'Add Visit'}</span>
                      </button>
                    </div>

                    {monthVisits.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleToggleSelectAllForList(monthVisits)}
                        className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer flex items-center gap-2 w-fit ${
                          allListSelected
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-slate-800 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-700'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={allListSelected}
                          onChange={() => {}}
                          className="w-4 h-4 accent-indigo-600 pointer-events-none"
                        />
                        <span>
                          {editorDateFilter
                            ? (language === 'ar' ? `تحديد ${formatDateDDMMYYYY(editorDateFilter)} (${monthVisits.length})` : `Select ${formatDateDDMMYYYY(editorDateFilter)} (${monthVisits.length})`)
                            : (language === 'ar' ? `تحديد الكل (${monthVisits.length})` : `Select All (${monthVisits.length})`)}
                        </span>
                      </button>
                    )}
                  </div>

                  {selectedListVisits.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-200 dark:border-slate-700">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300 font-mono tabular-nums">
                          {language === 'ar'
                            ? `تم تحديد ${selectedListVisits.length}`
                            : `${selectedListVisits.length} selected`}
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedVisitIds(new Set())}
                          className="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white underline cursor-pointer"
                        >
                          {language === 'ar' ? 'إلغاء' : 'Clear'}
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isBulkProcessing}
                          onClick={() => handleOpenBulkShiftModal(selectedListVisits)}
                          className="min-h-[40px] px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>{language === 'ar' ? `تأجيل المحدد (${selectedListVisits.length})` : `Move Selected (${selectedListVisits.length})`}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBulkProcessing}
                          onClick={() => handleBulkDeleteSelected(selectedListVisits)}
                          className="min-h-[40px] px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                        >
                          {isBulkProcessing ? <WingiInlineLoader className="w-5 h-5" /> : <Trash2 className="w-3.5 h-3.5" />}
                          <span>{language === 'ar' ? `حذف المحدد (${selectedListVisits.length})` : `Delete Selected (${selectedListVisits.length})`}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
                  {monthVisits.length === 0 ? (
                    <div className="text-center py-12 text-slate-400 bg-slate-50/50 dark:bg-slate-800/30 border border-dashed border-slate-200 dark:border-slate-700 rounded-2xl">
                      <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                        {language === 'ar' ? 'لا توجد زيارات مجدولة في هذا الشهر' : 'No visits scheduled under current filter'}
                      </p>
                      <p className="text-xs mt-1 text-slate-400">
                        {language === 'ar' ? 'اضغط إضافة / توليد جدول لإضافة مواعيد جديدة.' : 'Tap Add Schedule above to schedule visits.'}
                      </p>
                    </div>
                  ) : (
                    monthVisits.map((visit, idx) => {
                      const vInfo = visitNumberMap.get(visit.id);
                      const isSelected = selectedVisitIds.has(visit.id);
                      const isDeletingThis = deletingVisitId === visit.id;
                      return (
                        <div
                          key={`${visit.id}-${idx}`}
                          className={`p-3.5 border rounded-xl flex flex-col lg:flex-row lg:items-center justify-between gap-3 transition ${
                            isSelected
                              ? 'bg-indigo-50/60 dark:bg-indigo-950/40 border-indigo-400 dark:border-indigo-600'
                              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={(e) => toggleVisitSelection(visit.id, e)}
                              aria-label={`Select ${visit.client.name} on ${visit.currentDateStr}`}
                              className="w-4 h-4 accent-indigo-600 rounded cursor-pointer shrink-0"
                            />

                            <div className="p-2 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-center min-w-[52px] shrink-0">
                              <span className="text-[10px] font-semibold uppercase text-slate-500 dark:text-slate-400 block">
                                {visit.date.toLocaleDateString('en-US', { weekday: 'short' })}
                              </span>
                              <span className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white block">
                                {visit.date.getDate()}
                              </span>
                            </div>

                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <h5 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                  {visit.client.name}
                                </h5>
                                <span className={`text-xs font-semibold ${
                                  visit.status === 'done'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : visit.status === 'rescheduled'
                                      ? 'text-indigo-700 dark:text-indigo-400'
                                      : 'text-amber-700 dark:text-amber-400'
                                }`}>
                                  {visit.status === 'done'
                                    ? (language === 'ar' ? 'مكتمل' : 'Done')
                                    : visit.status === 'rescheduled'
                                      ? (language === 'ar' ? 'مجدول' : 'Scheduled')
                                      : (language === 'ar' ? 'قيد الانتظار' : 'Pending')}
                                </span>
                              </div>
                              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2">
                                <span className="font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-300">
                                  {formatDateDDMMYYYY(visit.currentDateStr)}
                                </span>
                                {visit.client.branchName && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>{visit.client.branchName}</span>
                                  </>
                                )}
                                <span aria-hidden="true">·</span>
                                <span>{getServiceLabel(visit.client.serviceType)}</span>
                                {vInfo && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono tabular-nums">
                                      {language === 'ar' ? `زيارة ${vInfo.visitNumber}` : `Visit ${vInfo.visitNumber}`}
                                    </span>
                                  </>
                                )}
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => handleOpenQuickReschedule(visit, e)}
                              className="min-h-[40px] px-3 py-1.5 bg-slate-50 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold transition cursor-pointer flex items-center gap-1.5"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              <span>{language === 'ar' ? 'تأجيل' : 'Move'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleItemClick(visit)}
                              className="min-h-[40px] px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5"
                            >
                              <CheckCircle className="w-3.5 h-3.5" />
                              <span>{language === 'ar' ? 'توثيق' : 'Log'}</span>
                            </button>
                            <SaveActionButton
                              type="button"
                              compact
                              isLoading={isDeletingThis}
                              isAr={language === 'ar'}
                              disabled={isDeletingThis}
                              onClick={(e) => handleDeleteSingleVisit(visit, e)}
                              className="min-h-[40px] min-w-[40px] p-2 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 rounded-xl transition cursor-pointer flex items-center justify-center disabled:opacity-50"
                              title={language === 'ar' ? 'حذف' : 'Delete'}
                            >
                              <Trash2 className="w-4 h-4" />
                            </SaveActionButton>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })()}
        </div>
      ) : activeTab === 'logs' ? (
        <>
          {/* Visit History & Logs Filters */}
          <div className="space-y-3 mb-5 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {language === 'ar' ? 'سجل الزيارات والعمليات' : 'Visit History'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  <span className="font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-300">
                    {filteredLogs.length}
                  </span>{' '}
                  {language === 'ar' ? 'سجل محفوظ · اضغط للمراجعة والتعديل' : 'saved logs · tap any record to review'}
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder={language === 'ar' ? 'ابحث باسم العميل أو الفرع...' : 'Search client or branch...'}
                  value={logSearchQuery}
                  onChange={(e) => setLogSearchQuery(e.target.value)}
                  className="w-full min-h-[42px] pl-9 pr-8 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                {logSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setLogSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-rose-500 cursor-pointer p-1"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <select
                value={showCustomHistoryDates ? 'custom' : logDateRange}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === 'custom') {
                    setShowCustomHistoryDates(true);
                    setLogDateRange('all');
                  } else {
                    setShowCustomHistoryDates(false);
                    setLogDateRange(val as any);
                    setLogStartDate('');
                    setLogEndDate('');
                  }
                }}
                className="min-h-[42px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
              >
                <option value="all">{language === 'ar' ? 'كل الأوقات' : 'All Time'}</option>
                <option value="thisMonth">{language === 'ar' ? 'هذا الشهر' : 'This Month'}</option>
                <option value="lastMonth">{language === 'ar' ? 'الشهر الماضي' : 'Last Month'}</option>
                <option value="30days">{language === 'ar' ? 'آخر 30 يومًا' : 'Last 30 Days'}</option>
                <option value="90days">{language === 'ar' ? 'آخر 90 يومًا' : 'Last 90 Days'}</option>
                <option value="custom">{language === 'ar' ? 'تحديد فترة...' : 'Custom Dates...'}</option>
              </select>

              <div className="flex items-center gap-1.5 flex-wrap">
                {[
                  { id: 'all', label: language === 'ar' ? 'الكل' : 'All' },
                  { id: 'done', label: language === 'ar' ? 'مكتمل' : 'Done' },
                  { id: 'cancelled', label: language === 'ar' ? 'ملغي' : 'Cancelled' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setLogStatusFilter(opt.id as any)}
                    className={`min-h-[42px] px-3 py-1.5 text-xs font-semibold rounded-xl transition cursor-pointer ${
                      logStatusFilter === opt.id
                        ? 'bg-slate-900 dark:bg-indigo-600 text-white'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}

                <button
                  type="button"
                  onClick={() => {
                    const todayStr = getLocalDateStr();
                    setShowCustomHistoryDates(true);
                    setLogDateRange('all');
                    setLogStartDate(todayStr);
                    setLogEndDate(todayStr);
                  }}
                  className="min-h-[42px] px-3 py-1.5 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl transition cursor-pointer border border-slate-200 dark:border-slate-700"
                >
                  {language === 'ar' ? 'اليوم' : 'Today'}
                </button>

                {(logStartDate || logEndDate || logSearchQuery || logDateRange !== 'all' || logStatusFilter !== 'all' || showCustomHistoryDates) && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowCustomHistoryDates(false);
                      setLogStartDate('');
                      setLogEndDate('');
                      setLogSearchQuery('');
                      setLogDateRange('all');
                      setLogStatusFilter('all');
                    }}
                    className="min-h-[42px] px-3 py-1.5 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-700 dark:text-rose-300 text-xs font-semibold rounded-xl transition cursor-pointer border border-rose-200 dark:border-rose-800"
                  >
                    {language === 'ar' ? 'مسح' : 'Reset'}
                  </button>
                )}
              </div>
            </div>

            {showCustomHistoryDates && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 min-h-[40px]">
                  <span className="text-xs font-semibold text-slate-400">
                    {language === 'ar' ? 'من:' : 'From:'}
                  </span>
                  <input
                    type="date"
                    value={logStartDate}
                    onChange={(e) => {
                      setLogStartDate(e.target.value);
                      if (e.target.value) setLogDateRange('all');
                    }}
                    className="bg-transparent border-none text-xs font-mono font-semibold text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer"
                  />
                </div>
                <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 min-h-[40px]">
                  <span className="text-xs font-semibold text-slate-400">
                    {language === 'ar' ? 'إلى:' : 'To:'}
                  </span>
                  <input
                    type="date"
                    value={logEndDate}
                    onChange={(e) => {
                      setLogEndDate(e.target.value);
                      if (e.target.value) setLogDateRange('all');
                    }}
                    className="bg-transparent border-none text-xs font-mono font-semibold text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Logs List */}
          {filteredLogs.length === 0 ? (
            <div className="text-center py-14 text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-2xl bg-slate-50/50 dark:bg-slate-800/30">
              <ClipboardList className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
              <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                {language === 'ar' ? 'لا توجد سجلات مطابقة' : 'No matching visit logs found'}
              </p>
              <p className="text-xs mt-1 text-slate-400">
                {language === 'ar' ? 'جرب تغيير الفلتر أو أضف زيارة جديدة.' : 'Try adjusting your search filters or log a new visit.'}
              </p>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
              {filteredLogs.map((log, index) => {
                const client = clients.find((c) => c.id === log.clientId);
                const serviceType = client?.serviceType || 'GTC';
                const price = client?.pricePerClean || 0;
                const effectiveDateStr = getEffectiveServiceLogDate(log);
                let logDate: Date;
                try {
                  logDate = parseLocalDate(effectiveDateStr);
                } catch {
                  logDate = new Date();
                }

                return (
                  <div
                    key={`${log.id}-${index}`}
                    onClick={() => handleLogClick(log)}
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition cursor-pointer"
                  >
                    <div className="flex items-start sm:items-center gap-3 min-w-0">
                      <div
                        className={`p-2 rounded-xl text-center flex flex-col justify-center min-w-[54px] border shrink-0 ${
                          log.status === 'done'
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : log.status === 'cancelled'
                              ? 'bg-rose-600 text-white border-rose-600'
                              : 'bg-indigo-600 text-white border-indigo-600'
                        }`}
                      >
                        <span className="text-[10px] font-semibold uppercase leading-none opacity-85">
                          {logDate.toLocaleDateString('en-US', { weekday: 'short' })}
                        </span>
                        <span className="text-base font-bold font-mono tabular-nums leading-tight mt-0.5">
                          {logDate.getDate()}
                        </span>
                        <span className="text-[9px] uppercase leading-none opacity-80">
                          {logDate.toLocaleDateString('en-US', { month: 'short' })}
                        </span>
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-bold text-slate-900 dark:text-white text-sm truncate">
                            {log.clientName || 'Unknown Client'}
                          </h4>
                          <span className={`inline-flex items-center gap-1 text-xs font-semibold ${
                            log.status === 'done'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : log.status === 'cancelled'
                                ? 'text-rose-700 dark:text-rose-400'
                                : 'text-indigo-700 dark:text-indigo-400'
                          }`}>
                            {log.status === 'done' ? (
                              <CheckCircle className="w-3.5 h-3.5 shrink-0" />
                            ) : log.status === 'cancelled' ? (
                              <XCircle className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <Clock className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span>
                              {log.status === 'done'
                                ? (language === 'ar' ? 'مكتمل' : 'Done')
                                : log.status === 'cancelled'
                                  ? (language === 'ar' ? 'ملغي' : 'Cancelled')
                                  : (language === 'ar' ? 'مجدول' : 'Scheduled')}
                            </span>
                          </span>
                          {(log as any).isOfflinePending && (
                            <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                              · {language === 'ar' ? 'بانتظار المزامنة' : 'Pending sync'}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300 font-semibold">
                            {formatDateDDMMYYYY(effectiveDateStr)}
                          </span>
                          {client?.branchName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{client.branchName}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{getServiceLabel(serviceType)}</span>
                          {log.status === 'done' && log.timeIn && log.timeOut && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">{log.timeIn}–{log.timeOut}</span>
                            </>
                          )}
                          {log.clientSigneeName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                                {language === 'ar' ? `وقع: ${log.clientSigneeName}` : `Signed: ${log.clientSigneeName}`}
                              </span>
                            </>
                          )}
                        </div>
                        {log.comments && (
                          <p className="text-xs text-slate-500 dark:text-slate-400 italic mt-1 truncate max-w-md">
                            "{log.comments}"
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-3 shrink-0">
                      {price > 0 && canViewFinancials(userRole) && (
                        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                          AED {price}
                        </span>
                      )}
                      <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                        {language === 'ar' ? 'عرض' : 'Open'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : null}

      {/* Reusable 3-Step Service Log Modal */}
      <ServiceLogModal
        isOpen={Boolean(logModalTarget)}
        onClose={() => setLogModalTarget(null)}
        target={logModalTarget}
        clients={clients}
        userRole={userRole}
        currentUser={currentUser}
        language={language as 'en' | 'ar'}
        onOpenJobCard={(target) => {
          setLogModalTarget(null);
          setSelectedService({
            id: target.id,
            originalDateStr: target.originalDateStr,
            currentDateStr: target.currentDateStr,
            date: target.date,
            client: target.client,
            isOffDay: target.isOffDay,
            offDayReason: target.offDayReason,
            status: target.status,
            log: target.log,
          });
          setShowJobCardPreview(true);
        }}
        onSaveSuccess={() => {
          setOfflineServiceLogs(getQueuedServiceLogs());
        }}
        onDeleted={() => {
          setOfflineServiceLogs(getQueuedServiceLogs());
        }}
      />

      {/* Job Card Document Certificate Preview Modal */}
      {showJobCardPreview && selectedService && selectedService.log && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/80 backdrop-blur-md p-4 overflow-y-auto animate-fade-in print:p-0 print:bg-white print:backdrop-blur-none">
          {/* Custom Print Style Element */}
          <style>{`
            @media print {
              body * {
                visibility: hidden;
              }
              #job-card-print-area, #job-card-print-area * {
                visibility: visible;
              }
              #job-card-print-area {
                position: absolute;
                left: 0;
                top: 0;
                width: 100%;
                max-width: 100% !important;
                margin: 0 !important;
                padding: 1.5rem !important;
                border: none !important;
                box-shadow: none !important;
                background: white !important;
              }
              .no-print {
                display: none !important;
              }
            }
          `}</style>

          <div className="flex flex-col max-h-[95vh] w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden print:shadow-none print:border-none print:max-h-none">
            {/* Modal top bar */}
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between no-print shrink-0">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-indigo-400" />
                <span className="text-xs font-bold uppercase tracking-widest">Document Certificate Preview</span>
              </div>
              <button
                type="button"
                onClick={() => setShowJobCardPreview(false)}
                className="text-slate-400 hover:text-white transition p-1 hover:bg-white/10 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* View Mode Toggle (no-print) */}
            <div className="bg-slate-100 border-b border-slate-200 px-6 py-3 flex flex-col md:flex-row md:items-center justify-between gap-4 no-print shrink-0">
              <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">Document Layout:</span>
                </div>
                <div className="flex bg-slate-200/80 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setJobCardViewMode('client')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-all uppercase tracking-wider cursor-pointer ${
                      jobCardViewMode === 'client'
                        ? 'bg-white text-indigo-600 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-300/50'
                    }`}
                  >
                    Client-Friendly
                  </button>
                  {canViewFinancials(userRole) && (
                    <button
                      type="button"
                      onClick={() => setJobCardViewMode('accountant')}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition-all uppercase tracking-wider cursor-pointer ${
                        jobCardViewMode === 'accountant'
                          ? 'bg-white text-indigo-600 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-300/50'
                      }`}
                    >
                      Accountant-Friendly
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">Language:</span>
                </div>
                <div className="flex bg-slate-200/80 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setJobCardLang('en')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-all uppercase tracking-wider cursor-pointer ${
                      jobCardLang === 'en'
                        ? 'bg-white text-indigo-600 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-300/50'
                    }`}
                  >
                    English
                  </button>
                  <button
                    type="button"
                    onClick={() => setJobCardLang('ar')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-all uppercase tracking-wider cursor-pointer ${
                      jobCardLang === 'ar'
                        ? 'bg-white text-indigo-600 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-300/50'
                    }`}
                  >
                    العربية (Arabic)
                  </button>
                </div>
              </div>
            </div>

            {/* Printable Document Area (Unified OfficialComplianceCertificateSheet) */}
            <div id="job-card-print-area" className="flex-1 overflow-y-auto p-6 sm:p-8 space-y-5 print:overflow-visible bg-white" dir={jobCardLang === 'ar' ? 'rtl' : 'ltr'}>
              {jobCardViewMode === 'accountant' && canViewFinancials(userRole) && (
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
                  <span className="font-bold text-slate-600 uppercase tracking-wider font-sans">
                    {jobCardLang === 'ar' ? 'بيان المحاسبة / الاشتراك:' : 'Accountant Ledger Summary:'}
                  </span>
                  <div className="flex items-center gap-4 text-slate-800 font-bold">
                    <span>
                      {jobCardLang === 'ar' ? 'سعر الدورة:' : 'Subscription/Clean:'} د.إ {selectedService.client.pricePerClean || 0}
                    </span>
                    <span>
                      {jobCardLang === 'ar' ? 'رقم المستند:' : 'Doc Ref:'} WNG-JC-{selectedService.id.replace('-', '').substring(0, 12).toUpperCase()}
                    </span>
                  </div>
                </div>
              )}

              <OfficialComplianceCertificateSheet
                log={selectedService.log}
                client={selectedService.client}
                clients={clients}
                lang={jobCardLang}
                onPhotoClick={(src, title) =>
                  setPhotoInspectorModal({
                    isOpen: true,
                    photoUrl: src,
                    caption: title,
                  })
                }
              />
            </div>

            {/* Document Action Footer bar */}
            <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex flex-col gap-3.5 no-print shrink-0">
              {window.self !== window.top && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-[10px] text-amber-900 leading-relaxed font-semibold">
                  ⚠️ <strong className="font-bold">Iframe Sandbox Restriction:</strong> Due to browser security inside the AI Studio preview window, direct PDF printing/exporting is restricted by default. Please 
                  <a 
                    href={window.location.href} 
                    target="_blank" 
                    rel="noopener noreferrer" 
                    className="mx-1 px-2 py-0.5 bg-amber-200 hover:bg-amber-300 rounded text-amber-950 font-bold underline transition inline-flex items-center gap-1 cursor-pointer select-none"
                  >
                    Open the App in a New Tab
                  </a>
                  to print or export your PDF successfully!
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-3.5 w-full">
                <button
                  type="button"
                  onClick={() => setShowJobCardPreview(false)}
                  className="px-5 py-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-600 rounded-xl text-[10px] font-bold uppercase tracking-widest transition cursor-pointer"
                >
                  Close Preview
                </button>
                
                {/* Send via WhatsApp */}
                <button
                  type="button"
                  onClick={async () => {
                    if (!selectedService) return;
                    const client = selectedService.client;
                    const logId = selectedService.id ? selectedService.id.substring(0, 8).toUpperCase() : 'DISP';
                    const branchText = client.isFranchise ? ` (Branch: *${client.branchName || 'Main Branch'}*)` : '';
                    const formattedServiceDt = formatDateTimeDDMMYYYY(
                      (selectedService.log ? getEffectiveServiceLogDate(selectedService.log) : '') ||
                        selectedService.currentDateStr ||
                        selectedService.originalDateStr,
                      selectedService.log?.timeIn
                    );
                    const msg = jobCardLang === 'ar'
                      ? `🛡️ *شهادة تنظيف وصيانة مصيدة الدهون - وينجي للحلول البيئية* 🚚\n\nعزيزي *${client.name}*${branchText}،\n\nنود إعلامكم بإنجاز واعتماد عملية تنظيف وصيانة مصيدة الدهون بفرعكم بنجاح بتاريخ *${formattedServiceDt}*.\n\n✨ *بيانات الخدمة المنجزة:*\n• *نوع الخدمة:* ${client.serviceType}\n• *حالة المطابقة:* نظيفة ومعتمدة إلكترونياً ✓\n• *التوقيت:* ${selectedService.log?.timeIn || '00:00'} - ${selectedService.log?.timeOut || '08:00'}\n${client.isFranchise ? `• *الفرع:* ${client.branchName || 'Main Branch'}\n` : ''}\n📸 *معاينة الصور والشهادة الرسمية:* ${window.location.origin}\n🔑 *رمز العميل:* \`${client.id || ''}\`\n\nمرفق نسخة PDF رسمية بالشهادة البلدية لتفتيش السلامة والصحة. شكرًا لتعاونكم! 🧼`
                      : `🛡️ *Official Grease Trap Service Certificate - Wingi Solutions* 🚚\n\nHello *${client.name}*${branchText},\n\nOur operations team has completed and certified the scheduled grease trap cleaning and maintenance service on *${formattedServiceDt}*.\n\n✨ *Service Summary:*\n• *Category:* ${client.serviceType}\n• *Compliance Status:* Fully Compliant & Certified ✓\n• *Service Window:* ${selectedService.log?.timeIn || '00:00'} - ${selectedService.log?.timeOut || '08:00'}\n${client.isFranchise ? `• *Branch:* ${client.branchName || 'Main Branch'}\n` : ''}\n📸 *View Photos & Digital Record:* ${window.location.origin}\n🔑 *Client ID:* \`${client.id || ''}\`\n\nOfficial PDF Compliance Certificate attached for health inspector audits. Thank you! 🧼`;

                    await sendWhatsAppWithPdf({
                      phone: client.phone || '',
                      messageText: msg,
                      elementId: 'job-card-print-area',
                      pdfFilename: `Certificate_WNG-DISP-${logId}_${client.name.replace(/\s+/g, '_')}.pdf`
                    });
                  }}
                  className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[10px] font-bold uppercase tracking-widest transition flex items-center gap-1.5 cursor-pointer shadow-md"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Send PDF via WhatsApp</span>
                </button>

                {/* Direct PDF Download */}
                <button
                  type="button"
                  onClick={async () => {
                    if (!selectedService) return;
                    const logId = selectedService.id ? selectedService.id.substring(0, 8).toUpperCase() : 'DISP';
                    const filename = `Certificate_WNG-DISP-${logId}_${selectedService.client.name.replace(/\s+/g, '_')}.pdf`;
                    await downloadElementAsPdf('job-card-print-area', filename);
                  }}
                  className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[10px] font-bold uppercase tracking-widest transition flex items-center gap-1.5 cursor-pointer shadow-md"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download PDF</span>
                </button>

                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-[10px] font-bold uppercase tracking-widest transition flex items-center gap-1.5 cursor-pointer shadow-md"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Print</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* ---------------------------------------------------- */}
      {/* 1. QUICK RESCHEDULE / MOVE DATE MODAL               */}
      {/* ---------------------------------------------------- */}
      {rescheduleTarget && (
        <div className="fixed inset-0 bg-slate-900/70 flex items-center justify-center p-4 z-[80]">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 max-w-md w-full shadow-2xl p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 rounded-xl">
                  <RefreshCw className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {language === 'ar' ? 'تغيير موعد الزيارة' : 'Move Visit Date'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[240px]">
                    {rescheduleTarget.client.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRescheduleTarget(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveQuickReschedule} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  {language === 'ar' ? 'التاريخ الأصلي' : 'Original Date'}
                </label>
                <input
                  type="text"
                  disabled
                  value={formatDateDDMMYYYY(rescheduleTarget.originalDateStr)}
                  className="w-full min-h-[42px] px-3 py-2 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-semibold text-slate-500 dark:text-slate-400 cursor-not-allowed"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-indigo-700 dark:text-indigo-300 mb-1">
                  {language === 'ar' ? 'التاريخ الجديد' : 'New Visit Date'}
                </label>
                <input
                  type="date"
                  required
                  value={rescheduleDate}
                  onChange={(e) => setRescheduleDate(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 bg-indigo-50/50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-700 rounded-xl text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {language === 'ar' ? 'وقت البدء' : 'Start Time'}
                  </label>
                  <input
                    type="time"
                    value={rescheduleTimeIn}
                    onChange={(e) => setRescheduleTimeIn(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-semibold text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {language === 'ar' ? 'وقت الانتهاء' : 'End Time'}
                  </label>
                  <input
                    type="time"
                    value={rescheduleTimeOut}
                    onChange={(e) => setRescheduleTimeOut(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-semibold text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  {language === 'ar' ? 'ملاحظات (اختياري)' : 'Reason / Notes (optional)'}
                </label>
                <input
                  type="text"
                  placeholder={language === 'ar' ? 'مثال: بطلب من العميل...' : 'e.g. Client requested change'}
                  value={rescheduleComments}
                  onChange={(e) => setRescheduleComments(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col gap-2">
                {showRescheduleDeleteConfirm ? (
                  <div className="flex items-center justify-between gap-2 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl p-2.5 px-3">
                    <span className="text-xs font-semibold text-rose-700 dark:text-rose-300">
                      {language === 'ar' ? 'حذف هذه الزيارة؟' : 'Delete this visit?'}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setShowRescheduleDeleteConfirm(false)}
                        className="min-h-[36px] px-3 py-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold transition cursor-pointer"
                      >
                        {language === 'ar' ? 'إلغاء' : 'Cancel'}
                      </button>
                      <SaveActionButton
                        type="button"
                        isLoading={isSavingReschedule}
                        isAr={language === 'ar'}
                        savingText={language === 'ar' ? 'جاري الحذف...' : 'Deleting...'}
                        savedText={language === 'ar' ? 'تم الحذف' : 'Deleted'}
                        onClick={handleDeleteVisitFromReschedule}
                        disabled={isSavingReschedule}
                        className="min-h-[36px] px-3 py-1 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-xs font-bold transition cursor-pointer disabled:opacity-50"
                      >
                        {language === 'ar' ? 'نعم، احذف' : 'Delete'}
                      </SaveActionButton>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowRescheduleDeleteConfirm(true)}
                    className="w-full min-h-[40px] py-2 border border-rose-200 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 rounded-xl text-xs font-semibold transition cursor-pointer"
                  >
                    {language === 'ar' ? 'حذف هذه الزيارة' : 'Delete Visit'}
                  </button>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setRescheduleTarget(null);
                      setShowRescheduleDeleteConfirm(false);
                    }}
                    className="min-h-[42px] px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold transition cursor-pointer"
                  >
                    {language === 'ar' ? 'إلغاء' : 'Cancel'}
                  </button>
                  <SaveActionButton
                    type="submit"
                    isLoading={isSavingReschedule}
                    isAr={language === 'ar'}
                    savingText={language === 'ar' ? 'جاري الحفظ...' : 'Saving...'}
                    savedText={language === 'ar' ? 'تم الحفظ' : 'Saved'}
                    disabled={isSavingReschedule}
                    className="min-h-[42px] px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5"
                  >
                    <span>{language === 'ar' ? 'حفظ الموعد' : 'Save Date'}</span>
                  </SaveActionButton>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ---------------------------------------------------- */}
      {/* 1B. BULK SHIFT SELECTED VISITS MODAL                  */}
      {/* ---------------------------------------------------- */}
      {showBulkShiftModal && bulkShiftTargets.length > 0 && (
        <div className="fixed inset-0 bg-slate-900/70 flex items-center justify-center p-4 z-[85]">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 max-w-md w-full shadow-2xl p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 rounded-xl">
                  <RefreshCw className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {language === 'ar'
                      ? `نقل موعد ${bulkShiftTargets.length} زيارة`
                      : `Move ${bulkShiftTargets.length} Visits`}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[240px]">
                    {bulkShiftTargets.slice(0, 3).map(v => v.client.name).join(', ')}
                    {bulkShiftTargets.length > 3 ? ` +${bulkShiftTargets.length - 3}` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowBulkShiftModal(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleExecuteBulkShift} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-indigo-700 dark:text-indigo-300 mb-1">
                  {language === 'ar' ? 'التاريخ الجديد للمحدد' : 'New Date for Selected Visits'}
                </label>
                <input
                  type="date"
                  required
                  value={bulkShiftDate}
                  onChange={(e) => setBulkShiftDate(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 bg-indigo-50/50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-700 rounded-xl text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="space-y-2 bg-slate-50 dark:bg-slate-800/70 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bulkShiftUpdateTime}
                    onChange={(e) => setBulkShiftUpdateTime(e.target.checked)}
                    className="w-4 h-4 accent-indigo-600 rounded"
                  />
                  <span>{language === 'ar' ? 'تحديث وقت الزيارة للجميع' : 'Also update start/end time for all'}</span>
                </label>
                {bulkShiftUpdateTime && (
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                        {language === 'ar' ? 'من' : 'Start Time'}
                      </label>
                      <input
                        type="time"
                        value={bulkShiftTimeIn}
                        onChange={(e) => setBulkShiftTimeIn(e.target.value)}
                        className="w-full min-h-[40px] px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-semibold text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                        {language === 'ar' ? 'إلى' : 'End Time'}
                      </label>
                      <input
                        type="time"
                        value={bulkShiftTimeOut}
                        onChange={(e) => setBulkShiftTimeOut(e.target.value)}
                        className="w-full min-h-[40px] px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-semibold text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  {language === 'ar' ? 'ملاحظات (اختياري)' : 'Reason / Notes (optional)'}
                </label>
                <input
                  type="text"
                  placeholder={language === 'ar' ? 'مثال: تعديل مواعيد اليوم' : 'e.g. Bulk schedule change'}
                  value={bulkShiftComments}
                  onChange={(e) => setBulkShiftComments(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowBulkShiftModal(false)}
                  className="min-h-[42px] px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold transition cursor-pointer"
                >
                  {language === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
                <SaveActionButton
                  type="submit"
                  isLoading={isBulkProcessing}
                  isAr={language === 'ar'}
                  savingText={language === 'ar' ? 'جاري النقل...' : 'Moving...'}
                  savedText={language === 'ar' ? 'تم النقل' : 'Moved'}
                  disabled={isBulkProcessing}
                  className="min-h-[42px] px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                >
                  <span>{language === 'ar' ? `نقل (${bulkShiftTargets.length})` : `Move All (${bulkShiftTargets.length})`}</span>
                </SaveActionButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ---------------------------------------------------- */}
      {/* FULL-SCREEN DAY / DATE CLIENTS OVERLAY PAGE           */}
      {/* ---------------------------------------------------- */}
      {fullScreenDayDate && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 overflow-y-auto p-3 sm:p-6 animate-fade-in">
          <div className="max-w-6xl w-full mx-auto bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden my-2 sm:my-4">
            {/* Simple Header Bar */}
            <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-indigo-600 dark:text-indigo-400">
                    <Calendar className="w-4 h-4 shrink-0" />
                    <span>{language === 'ar' ? 'جدول اليوم الكامل' : 'Full Day Schedule'}</span>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                    {formatDateDDMMYYYY(fullScreenDayDate)}
                  </span>
                </div>

                <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
                  {(() => {
                    const dateObj = parseLocalDate(fullScreenDayDate);
                    return dateObj.toLocaleDateString(language === 'ar' ? 'ar-AE' : 'en-US', {
                      weekday: 'long',
                      year: 'numeric',
                      month: 'long',
                      day: 'numeric',
                    });
                  })()}
                </h2>

                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                  {language === 'ar'
                    ? 'جميع الزيارات والمواعيد المجدولة لهذا اليوم مع إمكانية التوثيق أو التعديل الفوري'
                    : 'All scheduled clients and appointments for this day in one simple list'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setAddCustomDate(fullScreenDayDate);
                    setShowDayAddForm(!showDayAddForm);
                  }}
                  className="min-h-[44px] px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl transition cursor-pointer flex items-center gap-2 whitespace-nowrap shrink-0 shadow-xs"
                >
                  <Plus className="w-4 h-4" />
                  <span>{language === 'ar' ? 'إضافة زيارة' : 'Add Visit'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setFullScreenDayDate(null);
                    setShowDayAddForm(false);
                    setSelectedVisitIds(new Set());
                  }}
                  className="min-h-[44px] px-4 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-xs rounded-xl transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <X className="w-4 h-4" />
                  <span>{language === 'ar' ? 'إغلاق' : 'Close'}</span>
                </button>
              </div>
            </div>

            {/* Body Content */}
            <div className="p-4 sm:p-6 space-y-4">
              {(() => {
                const dayVisits = optimizedUpcomingCleans.filter(
                  (c) => c.currentDateStr === fullScreenDayDate && c.status !== 'cancelled'
                );
                const filteredDayVisits = dayVisits.filter((c) => {
                  if (dayServiceFilter !== 'all' && c.client.serviceType !== dayServiceFilter) return false;
                  if (daySearchQuery) {
                    const q = daySearchQuery.toLowerCase();
                    return (
                      c.client.name.toLowerCase().includes(q) ||
                      (c.client.nameAr || '').toLowerCase().includes(q) ||
                      (c.client.branchName || '').toLowerCase().includes(q) ||
                      (c.client.location || '').toLowerCase().includes(q) ||
                      (c.client.id || '').toLowerCase().includes(q)
                    );
                  }
                  return true;
                });

                const totalClients = dayVisits.length;
                const doneCount = dayVisits.filter((v) => v.status === 'done').length;
                const gtcCount = dayVisits.filter((v) => (v.client.serviceType as string).includes('GTC')).length;
                const drainCount = dayVisits.filter((v) => (v.client.serviceType as string).includes('DRAINAIGE')).length;
                const maintCount = dayVisits.filter((v) => (v.client.serviceType as string).includes('MAINTENANCE')).length;

                const selectedDayVisits = filteredDayVisits.filter((v) => selectedVisitIds.has(v.id));
                const allDaySelected =
                  filteredDayVisits.length > 0 && filteredDayVisits.every((v) => selectedVisitIds.has(v.id));

                const isDarkModeActive =
                  typeof document !== 'undefined' && document.documentElement.classList.contains('dark');

                return (
                  <>
                    {/* Clean Inline Summary Metrics (no 4-box clutter) */}
                    <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300 tabular-nums">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span>
                          <strong className="text-slate-900 dark:text-white font-bold">{totalClients}</strong>{' '}
                          {language === 'ar' ? 'إجمالي الزيارات' : 'visits total'}
                        </span>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                        <span className="text-emerald-700 dark:text-emerald-400">
                          <strong className="font-bold">{doneCount}</strong>{' '}
                          {language === 'ar' ? 'مكتملة' : 'done'}
                        </span>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                        <span>
                          <strong className="font-semibold">{gtcCount}</strong> GTC
                        </span>
                        {drainCount > 0 && (
                          <>
                            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                            <span>
                              <strong className="font-semibold">{drainCount}</strong>{' '}
                              {language === 'ar' ? 'صرف صحي' : 'Drainage'}
                            </span>
                          </>
                        )}
                        {maintCount > 0 && (
                          <>
                            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                            <span>
                              <strong className="font-semibold">{maintCount}</strong>{' '}
                              {language === 'ar' ? 'صيانة' : 'Maintenance'}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Feedback Banner */}
                    {customScheduleSuccess && (
                      <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-semibold rounded-xl flex items-center justify-between gap-3 animate-fade-in">
                        <div className="flex items-center gap-2">
                          <CheckCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span>{customScheduleSuccess}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setCustomScheduleSuccess(null)}
                          className="p-1 text-emerald-700 dark:text-emerald-300 hover:opacity-75 cursor-pointer"
                          aria-label="Dismiss"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    )}

                    {/* Collapsible Quick Add Visit Form */}
                    {showDayAddForm && (
                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4 shadow-xs animate-fade-in">
                        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                          <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                            <Plus className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                            <span>
                              {language === 'ar'
                                ? `إضافة زيارة لتاريخ ${formatDateDDMMYYYY(fullScreenDayDate)}`
                                : `Add Visit · ${formatDateDDMMYYYY(fullScreenDayDate)}`}
                            </span>
                          </h4>
                          <button
                            type="button"
                            onClick={() => setShowDayAddForm(false)}
                            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg cursor-pointer"
                            aria-label="Close form"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>

                        <form onSubmit={handleSaveCustomVisit} className="space-y-3">
                          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                            <div>
                              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                {language === 'ar' ? 'العميل' : 'Client'}
                              </label>
                              <ClientLookupInput
                                clients={clients}
                                value={addCustomClientId}
                                onChange={setAddCustomClientId}
                                language={language}
                                variant={isDarkModeActive ? 'dark' : 'light'}
                                inputClassName="w-full min-h-[44px] pl-9 pr-14 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-semibold text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                required
                              />
                            </div>

                            <div>
                              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                {language === 'ar' ? 'تاريخ الزيارة' : 'Visit Date'}
                              </label>
                              <input
                                type="date"
                                required
                                value={addCustomDate}
                                onChange={(e) => setAddCustomDate(e.target.value)}
                                className="w-full min-h-[44px] px-3 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-mono font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              />
                            </div>

                            <div>
                              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                {language === 'ar' ? 'وقت الزيارة (من - إلى)' : 'Time Window (From – To)'}
                              </label>
                              <div className="flex items-center gap-2">
                                <input
                                  type="time"
                                  value={addCustomTimeIn}
                                  onChange={(e) => setAddCustomTimeIn(e.target.value)}
                                  className="w-1/2 min-h-[44px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-semibold text-slate-900 dark:text-white"
                                />
                                <input
                                  type="time"
                                  value={addCustomTimeOut}
                                  onChange={(e) => setAddCustomTimeOut(e.target.value)}
                                  className="w-1/2 min-h-[44px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-semibold text-slate-900 dark:text-white"
                                />
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                            <input
                              type="text"
                              value={addCustomComments}
                              onChange={(e) => setAddCustomComments(e.target.value)}
                              placeholder={language === 'ar' ? 'ملاحظات اختيارية للفريق...' : 'Optional team notes...'}
                              className="flex-1 min-h-[44px] px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                            <SaveActionButton
                              type="submit"
                              isLoading={isSavingCustomVisit}
                              isAr={language === 'ar'}
                              savingText={language === 'ar' ? 'جاري الحفظ...' : 'Saving...'}
                              savedText={language === 'ar' ? 'تم الحفظ' : 'Saved'}
                              disabled={isSavingCustomVisit}
                              className="min-h-[44px] px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-50"
                            >
                              <Plus className="w-4 h-4" />
                              <span>{language === 'ar' ? 'حفظ الزيارة' : 'Save Visit'}</span>
                            </SaveActionButton>
                          </div>
                        </form>
                      </div>
                    )}

                    {/* Unified Search, Filter & Bulk Actions Bar */}
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 sm:p-4 rounded-2xl space-y-3 shadow-xs">
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                        <div className="relative flex-1 max-w-md">
                          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            placeholder={language === 'ar' ? 'ابحث باسم العميل أو المنطقة...' : 'Search client, branch, or area...'}
                            value={daySearchQuery}
                            onChange={(e) => setDaySearchQuery(e.target.value)}
                            className="w-full min-h-[44px] pl-10 pr-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={dayServiceFilter}
                            onChange={(e) => setDayServiceFilter(e.target.value)}
                            className="min-h-[44px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold rounded-xl px-3.5 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                          >
                            <option value="all">{language === 'ar' ? 'جميع الخدمات' : 'All Services'}</option>
                            <option value="GTC">{language === 'ar' ? 'تنظيف مصائد الدهون (GTC)' : 'GTC'}</option>
                            <option value="GTC & MAINTENANCE">{language === 'ar' ? 'GTC والصيانة' : 'GTC & Maintenance'}</option>
                            <option value="GTC & DRAINAIGE MAINTENANCE">{language === 'ar' ? 'GTC وصيانة الصرف' : 'GTC & Drainage'}</option>
                            <option value="DRAINAIGE MAINTENANCE">{language === 'ar' ? 'صيانة الصرف الصحي' : 'Drainage Maintenance'}</option>
                            <option value="MAINTENANCE">{language === 'ar' ? 'الصيانة' : 'Maintenance'}</option>
                          </select>

                          {filteredDayVisits.length > 0 && (
                            <button
                              type="button"
                              onClick={() => handleToggleSelectAllForList(filteredDayVisits)}
                              className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer flex items-center gap-2 whitespace-nowrap shrink-0 ${
                                allDaySelected
                                  ? 'bg-indigo-600 text-white border-indigo-600'
                                  : 'bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={allDaySelected}
                                onChange={() => {}}
                                className="w-4 h-4 accent-indigo-600 pointer-events-none"
                              />
                              <span>
                                {language === 'ar'
                                  ? `تحديد الكل (${filteredDayVisits.length})`
                                  : `Select All (${filteredDayVisits.length})`}
                              </span>
                            </button>
                          )}
                        </div>
                      </div>

                      {selectedDayVisits.length > 0 && (
                        <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-300 tabular-nums">
                            {selectedDayVisits.length} {language === 'ar' ? 'محدد' : 'selected'}
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={isBulkProcessing}
                              onClick={() => handleOpenBulkShiftModal(selectedDayVisits)}
                              className="min-h-[40px] px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              <span>{language === 'ar' ? 'نقل التاريخ' : 'Move Date'}</span>
                            </button>

                            <button
                              type="button"
                              disabled={isBulkProcessing}
                              onClick={() => handleBulkDeleteSelected(selectedDayVisits)}
                              className="min-h-[40px] px-3.5 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                            >
                              {isBulkProcessing ? (
                                <WingiInlineLoader className="w-5 h-5" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                              <span>{language === 'ar' ? 'حذف المحدد' : 'Delete Selected'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setSelectedVisitIds(new Set())}
                              className="min-h-[40px] px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-semibold cursor-pointer"
                            >
                              {language === 'ar' ? 'إلغاء' : 'Clear'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Scheduled Clients Cards */}
                    {filteredDayVisits.length === 0 ? (
                      <div className="text-center py-14 bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-6 space-y-3">
                        <Calendar className="w-10 h-10 text-slate-400 mx-auto" />
                        <h4 className="text-base font-bold text-slate-800 dark:text-white">
                          {language === 'ar' ? 'لا يوجد عملاء مجدولون في هذا اليوم' : 'No visits scheduled for this day'}
                        </h4>
                        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                          {language === 'ar'
                            ? 'لا توجد مواعيد مسجلة لهذا التاريخ. اضغط الزر بالأسفل لإضافة زيارة جديدة.'
                            : 'Nothing is scheduled on this date yet. Tap below to add a client visit.'}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setAddCustomDate(fullScreenDayDate);
                            setShowDayAddForm(true);
                          }}
                          className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                          <span>{language === 'ar' ? 'إضافة زيارة اليوم' : 'Add Visit to Date'}</span>
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                        {filteredDayVisits.map((visit, idx) => {
                          const vInfo = visitNumberMap.get(visit.id);
                          const isSelected = selectedVisitIds.has(visit.id);
                          const isDeletingThis = deletingVisitId === visit.id;
                          const isDone = visit.status === 'done';
                          const clientDisplayName =
                            language === 'ar' && visit.client.nameAr ? visit.client.nameAr : visit.client.name;
                          const timeRange = `${(visit as any).timeIn || visit.log?.timeIn || '08:00'} – ${(visit as any).timeOut || visit.log?.timeOut || '10:00'}`;

                          return (
                            <div
                              key={`${visit.id}-${idx}`}
                              className={`bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 transition flex flex-col justify-between gap-4 border ${
                                isSelected
                                  ? 'border-indigo-500 ring-2 ring-indigo-500/25'
                                  : isDone
                                  ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/15 dark:bg-emerald-950/10'
                                  : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                              }`}
                            >
                              <div className="space-y-3">
                                {/* Card Top: Selection, Client Name, Plain Metadata */}
                                <div className="flex items-start gap-3">
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={(e) => toggleVisitSelection(visit.id, e)}
                                    aria-label={`Select ${visit.client.name}`}
                                    className="w-4 h-4 mt-1 accent-indigo-600 rounded cursor-pointer shrink-0"
                                  />
                                  <div className="min-w-0 flex-1 space-y-1">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <h4 className="text-base font-bold text-slate-900 dark:text-white truncate">
                                        {clientDisplayName}
                                      </h4>
                                      <span
                                        className={`inline-flex items-center gap-1 text-xs font-semibold shrink-0 ${
                                          isDone
                                            ? 'text-emerald-700 dark:text-emerald-400'
                                            : visit.status === 'rescheduled'
                                            ? 'text-indigo-700 dark:text-indigo-400'
                                            : 'text-amber-700 dark:text-amber-400'
                                        }`}
                                      >
                                        {isDone ? (
                                          <CheckCircle className="w-3.5 h-3.5" />
                                        ) : visit.status === 'rescheduled' ? (
                                          <RefreshCw className="w-3.5 h-3.5" />
                                        ) : (
                                          <Clock className="w-3.5 h-3.5" />
                                        )}
                                        <span>
                                          {isDone
                                            ? language === 'ar'
                                              ? 'مكتمل'
                                              : 'Done'
                                            : visit.status === 'rescheduled'
                                            ? language === 'ar'
                                              ? 'مؤجل'
                                              : 'Rescheduled'
                                            : language === 'ar'
                                            ? 'مجدول'
                                            : 'Scheduled'}
                                        </span>
                                      </span>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                                      {vInfo && (
                                        <>
                                          <span className="font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                                            {language === 'ar' ? `زيارة ${vInfo.visitNumber}` : `Visit ${vInfo.visitNumber}`}
                                          </span>
                                          <span aria-hidden="true">·</span>
                                        </>
                                      )}
                                      <span className="font-medium text-indigo-600 dark:text-indigo-400">
                                        {getServiceLabel(visit.client.serviceType)}
                                      </span>
                                      {visit.client.branchName && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span className="truncate">{visit.client.branchName}</span>
                                        </>
                                      )}
                                    </div>
                                  </div>
                                </div>

                                {/* Clean Unboxed Info Lines */}
                                <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 border-t border-slate-100 dark:border-slate-800 pt-3">
                                  <div className="flex items-center gap-2">
                                    <Clock className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                                    <span className="font-mono tabular-nums font-medium">{timeRange}</span>
                                  </div>

                                  {visit.client.location && (
                                    <div className="flex items-center gap-2 min-w-0">
                                      <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                                      <span className="truncate">{visit.client.location}</span>
                                    </div>
                                  )}

                                  {visit.client.phone && (
                                    <div className="flex items-center justify-between gap-2">
                                      <a
                                        href={`tel:${visit.client.phone}`}
                                        className="inline-flex items-center gap-2 font-mono font-semibold text-slate-800 dark:text-slate-200 hover:text-indigo-600 dark:hover:text-indigo-400"
                                      >
                                        <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                        <span>{visit.client.phone}</span>
                                      </a>
                                      <a
                                        href={`https://wa.me/${visit.client.phone.replace(/[^0-9]/g, '')}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline font-semibold"
                                      >
                                        <MessageSquare className="w-3.5 h-3.5" />
                                        <span>WhatsApp</span>
                                      </a>
                                    </div>
                                  )}
                                </div>
                              </div>

                              {/* Touch-Friendly Card Actions (44px+ targets) */}
                              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2">
                                {!isDone && (
                                  <button
                                    type="button"
                                    disabled={quickCompletingId === visit.id}
                                    onClick={(e) => handleQuickMarkDone(visit, e)}
                                    className="flex-1 min-h-[42px] px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                                  >
                                    <CheckCircle className="w-3.5 h-3.5 shrink-0" />
                                    <span>
                                      {quickCompletingId === visit.id
                                        ? '...'
                                        : language === 'ar'
                                        ? 'تمت الآن'
                                        : 'Quick Done'}
                                    </span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => handleItemClick(visit)}
                                  className={`flex-1 min-h-[42px] px-3 py-2 rounded-xl text-xs font-semibold transition cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap border ${
                                    isDone
                                      ? 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700'
                                      : 'bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                                  }`}
                                >
                                  <span>
                                    {isDone
                                      ? language === 'ar'
                                        ? 'عرض / تعديل'
                                        : 'View / Edit'
                                      : language === 'ar'
                                      ? 'توثيق'
                                      : 'Log'}
                                  </span>
                                </button>

                                <button
                                  type="button"
                                  onClick={(e) => handleOpenQuickReschedule(visit, e)}
                                  className="min-h-[42px] px-3 py-2 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 rounded-xl text-xs font-semibold transition cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap"
                                  title={language === 'ar' ? 'نقل التاريخ' : 'Move Date'}
                                >
                                  <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                                  <span>{language === 'ar' ? 'نقل' : 'Move'}</span>
                                </button>

                                <SaveActionButton
                                  type="button"
                                  compact
                                  isLoading={isDeletingThis}
                                  isAr={language === 'ar'}
                                  disabled={isDeletingThis}
                                  onClick={(e) => handleDeleteSingleVisit(visit, e)}
                                  className="min-h-[42px] min-w-[42px] p-2 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800 rounded-xl transition cursor-pointer flex items-center justify-center disabled:opacity-50"
                                  title={language === 'ar' ? 'حذف الزيارة' : 'Delete Visit'}
                                  aria-label="Delete visit"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </SaveActionButton>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Al Ain Municipality Printable Client Log Book Modal */}
      {showMunicipalLogBookModal && (
        <MunicipalLogBookModal
          clients={clients}
          onClose={() => setShowMunicipalLogBookModal(false)}
          language={language as 'ar' | 'en'}
        />
      )}

      {/* Calendar Document View Modal */}
      {showCalendarDocModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-md p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden border border-slate-200">
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 bg-slate-900 text-white shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-600 flex items-center justify-center shadow-md">
                  <Calendar className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold uppercase tracking-wider">
                    {language === 'ar' ? 'مستند جدول المواعيد الشهري' : 'Monthly Schedule Document & Calendar'}
                  </h3>
                  <p className="text-xs text-indigo-300 font-mono">
                    {customizerMonth} — WINGI GTC & DRAINAGE MAINTENANCE SERVICES
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    const printContent = document.getElementById('printable-calendar-doc-content');
                    if (printContent) {
                      const printWin = window.open('', '_blank');
                      if (printWin) {
                        printWin.document.write(`
                          <!DOCTYPE html>
                          <html>
                            <head>
                              <title>Schedule_Document_${customizerMonth}</title>
                              <script src="https://cdn.tailwindcss.com"></script>
                              <style>
                                @media print { .no-print { display: none !important; } }
                                body { font-family: 'Inter', system-ui, sans-serif; padding: 20px; background: #f8fafc; color: #000; }
                                h1, h2, h3, h4 { color: #1e293b; }
                                table { width: 100%; border-collapse: collapse; margin-top: 10px; }
                                th, td { border: 1px solid #cbd5e1; padding: 10px; text-align: left; vertical-align: top; font-size: 11px; }
                                th { background: #f1f5f9; font-weight: bold; text-transform: uppercase; }
                              </style>
                            </head>
                            <body class="bg-slate-100 min-h-screen p-4 md:p-8">
                              <div class="max-w-5xl mx-auto mb-6 flex flex-wrap items-center justify-between gap-3 no-print bg-slate-900 text-white p-4 rounded-2xl shadow-xl">
                                <div class="flex items-center gap-2">
                                  <button onclick="if(window.history.length > 1){window.history.back();}else{window.close();}" class="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer flex items-center gap-1.5 transition active:scale-95 border border-slate-700">
                                    <span>← Back / رجوع</span>
                                  </button>
                                  <button onclick="window.close()" class="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer flex items-center gap-1.5 transition active:scale-95">
                                    <span>✕ Close Document / إغلاق المستند</span>
                                  </button>
                                </div>
                                <div class="text-xs font-black uppercase tracking-wider text-slate-300 hidden md:block">
                                  📅 Monthly Service Operations Schedule (${customizerMonth})
                                </div>
                                <button onclick="window.print()" class="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer flex items-center gap-1.5 transition active:scale-95">
                                  <span>🖨️ Print / Save as PDF</span>
                                </button>
                              </div>

                              <div class="max-w-5xl mx-auto bg-white p-6 rounded-2xl shadow-xl border border-slate-200 print:shadow-none print:border-none print:p-0">
                                ${printContent.innerHTML}
                              </div>

                              <div class="no-print fixed bottom-6 right-6 z-50">
                                <button onclick="window.close()" class="px-5 py-3 bg-slate-900/90 hover:bg-slate-950 text-white font-black text-xs rounded-2xl shadow-2xl border border-slate-700 flex items-center gap-2 backdrop-blur-md cursor-pointer transition active:scale-95">
                                  <span>✕ Close Document / إغلاق المستند</span>
                                </button>
                              </div>

                              <script>
                                window.addEventListener('keydown', function(e) {
                                  if (e.key === 'Escape') {
                                    window.close();
                                  }
                                });
                              </script>
                            </body>
                          </html>
                        `);
                        printWin.document.close();
                      } else {
                        window.print();
                      }
                    }
                  }}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition flex items-center gap-1.5 cursor-pointer shadow-md"
                >
                  <FileText className="w-4 h-4" />
                  <span>{language === 'ar' ? 'طباعة المستند' : 'Print Document'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowCalendarDocModal(false)}
                  className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Modal Body / Document Preview */}
            <div id="printable-calendar-doc-content" className="p-6 overflow-y-auto space-y-6 bg-slate-50 flex-1">
              {/* Document Header Letterhead with Official WingiLogo */}
              <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-xs flex items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <WingiLogo size="sm" showTagline={false} className="shrink-0" />
                  <div>
                    <h2 className="text-lg font-extrabold text-slate-900 tracking-wide">
                      WINGI GTC & DRAINAGE MAINTENANCE SERVICES
                    </h2>
                    <p className="text-xs text-slate-500 font-medium">
                      {language === 'ar' ? 'سجل تقويم وزيارات الصيانة المعتمد' : 'Official Verified Maintenance & Visit Calendar Document'} — {customizerMonth}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] font-mono text-slate-500 mt-1">
                      <span className="font-semibold text-indigo-700">✉ info@wingico.com</span>
                      <span className="text-slate-300">•</span>
                      <span className="font-semibold text-emerald-700">🌐 wingico.com</span>
                      <span className="text-slate-300">•</span>
                      <span>📞 +971 54 305 6752</span>
                    </div>
                  </div>
                </div>
                <div className="text-right font-mono text-xs text-slate-500 shrink-0">
                  <p>Generated: {formatDateTimeDDMMYYYY(new Date())}</p>
                  <p className="text-indigo-600 font-bold">Status: OFFICIAL SCHEDULE</p>
                </div>
              </div>

              {/* Render calendar grid form using unified computeScheduledVisits for customizerMonth */}
              <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-xs">
                {(() => {
                  const parts = customizerMonth.split('-');
                  const calYear = parseInt(parts[0], 10) || new Date().getFullYear();
                  const calMonth = parseInt(parts[1], 10) || (new Date().getMonth() + 1);
                  const firstDayOfMonth = new Date(calYear, calMonth - 1, 1).getDay();
                  const daysInMonth = new Date(calYear, calMonth, 0).getDate();
                  const monthStart = new Date(calYear, calMonth - 1, 1);
                  const monthEnd = new Date(calYear, calMonth - 1, daysInMonth);

                  const monthEngineVisits = computeScheduledVisits({
                    clients,
                    serviceLogs: combinedServiceLogs,
                    offDays,
                    rangeStart: monthStart,
                    rangeEnd: monthEnd,
                    includeInactiveManualLogs: true,
                  });

                  const visitsByDay: Record<string, ScheduledClean[]> = {};
                  monthEngineVisits.forEach((v) => {
                    if (v.status === 'cancelled') return;
                    if (!v.currentDateStr.startsWith(customizerMonth)) return;
                    if (customizerClientId !== 'all' && v.client.id !== customizerClientId) return;
                    if (customizerSearch) {
                      const q = customizerSearch.toLowerCase();
                      const hit =
                        v.client.name.toLowerCase().includes(q) ||
                        (v.client.id || '').toLowerCase().includes(q) ||
                        (v.client.branchName || '').toLowerCase().includes(q);
                      if (!hit) return;
                    }
                    if (!visitsByDay[v.currentDateStr]) visitsByDay[v.currentDateStr] = [];
                    visitsByDay[v.currentDateStr].push(v);
                  });

                  const dayNames = language === 'ar' 
                    ? ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']
                    : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

                  const cells: (number | null)[] = [];
                  for (let i = 0; i < firstDayOfMonth; i++) {
                    cells.push(null);
                  }
                  for (let d = 1; d <= daysInMonth; d++) {
                    cells.push(d);
                  }

                  return (
                    <div className="space-y-4">
                      <div className="grid grid-cols-7 gap-2 border-b border-slate-200 pb-3">
                        {dayNames.map((dName, idx) => (
                          <div key={idx} className="text-center text-xs font-black uppercase text-slate-700 tracking-wider">
                            {dName}
                          </div>
                        ))}
                      </div>

                      <div className="grid grid-cols-7 gap-2">
                        {cells.map((dayNum, cellIdx) => {
                          if (dayNum === null) {
                            return <div key={`empty-${cellIdx}`} className="min-h-[110px] bg-slate-50/50 rounded-xl border border-slate-100 opacity-40"></div>;
                          }
                          const dateStr = formatLocalDateStr(new Date(calYear, calMonth - 1, dayNum));
                          const dayOff = offDays.find(o => o.date === dateStr);
                          const dayVisits = visitsByDay[dateStr] || [];

                          return (
                            <div key={dateStr} className={`min-h-[120px] p-2.5 rounded-2xl border flex flex-col justify-between ${dayOff ? 'bg-amber-50/60 border-amber-200' : 'bg-white border-slate-200 shadow-2xs'}`}>
                              <div>
                                <div className="flex items-center justify-between mb-1.5">
                                  <span className="text-xs font-black font-mono text-slate-800 bg-slate-100 px-2 py-0.5 rounded-md">
                                    {dayNum}
                                  </span>
                                  {dayOff && (
                                    <span className="text-[9px] font-bold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded">
                                      {dayOff.reason || 'Off'}
                                    </span>
                                  )}
                                </div>

                                <div className="space-y-1.5 overflow-y-auto max-h-[85px]">
                                  {dayVisits.map((visit, vIdx) => (
                                    <div key={vIdx} className="bg-indigo-50/80 border border-indigo-100 rounded-xl p-1.5 text-[10px] space-y-0.5">
                                      <div className="font-extrabold text-indigo-950 truncate">
                                        {visit.client.name}
                                      </div>
                                      <div className="flex items-center justify-between text-[9px] text-indigo-700 font-medium">
                                        <span>{visit.client.serviceType || 'GTC'}</span>
                                        <span className={`px-1.5 py-0.5 rounded font-bold ${visit.status === 'done' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                                          {visit.status}
                                        </span>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>

                              <div className="text-[9px] font-mono text-slate-400 text-right pt-1 border-t border-slate-100">
                                {dayVisits.length} {language === 'ar' ? 'زيارة' : 'Visits'}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Document Official Footer */}
              <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left text-[10px] text-slate-500">
                <div>
                  <p className="font-extrabold text-slate-800 uppercase tracking-wider">
                    {language === 'ar' ? 'وينجي لتنظيف مصائد الدهون وإزالة النفايات ذ.م.م - ش.ش.و' : 'WINGI For Grease Traps Cleaning & Wastes Removal L.L.C -S.P.C'}
                  </p>
                  <p className="text-[9px] text-slate-400">
                    {language === 'ar' ? 'سجل العمليات التشغيلية المعتمد • بلدية العين' : 'Official Operations & Field Schedule Registry • Al Ain, UAE'}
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
        </div>
      )}

      {/* Photo Inspector / Lightbox Modal */}
      {photoInspectorModal.isOpen && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-md p-4 animate-fade-in"
          onClick={() => setPhotoInspectorModal({ isOpen: false, photoUrl: '', caption: '' })}
        >
          <div 
            className="relative max-w-4xl w-full max-h-[90vh] flex flex-col items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setPhotoInspectorModal({ isOpen: false, photoUrl: '', caption: '' })}
              className="absolute -top-12 right-0 p-2 text-white/80 hover:text-white bg-white/10 hover:bg-white/20 rounded-full transition cursor-pointer"
              title="Close Preview"
            >
              <X className="w-6 h-6" />
            </button>
            <div className="rounded-2xl overflow-hidden shadow-2xl border border-white/20 max-h-[80vh] flex items-center justify-center bg-black">
              <img 
                src={photoInspectorModal.photoUrl} 
                alt={photoInspectorModal.caption || 'Damage inspection photo'} 
                className="max-h-[80vh] w-auto object-contain"
              />
            </div>
            {photoInspectorModal.caption && (
              <div className="mt-3 px-4 py-1.5 rounded-full bg-black/70 text-white text-xs font-mono font-bold border border-white/10">
                {photoInspectorModal.caption}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
