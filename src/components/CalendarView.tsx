import React, { useState, useRef, useEffect, useMemo } from 'react';
import ExifReader from 'exifreader';
import { db, handleFirestoreError, OperationType, collection, addDoc, updateDoc, doc, setDoc, query, where, getDocs, deleteDoc, onSnapshot } from '../firebase';
import { Client, OffDay, ServiceLog, ServiceLogStatus, VisitMediaMeta, UserProfile } from '../types';
import { getQueuedServiceLogs, saveQueuedServiceLogs, QueuedServiceLog } from '../utils/OfflineSync';
import { getClientTrapCount, getTrapDisplayLabel, getTrapShortBadge, buildAlignedMediaMeta, resolveMediaTrapInfo } from '../utils/trapUtils';
import { useLanguage } from '../utils/LanguageContext';
import { Calendar, User, Clock, CheckCircle, XCircle, RefreshCw, X, Camera, Upload, AlertTriangle, CalendarOff, MessageSquare, PenTool, Check, FileText, Download, Route, MapPin, Sparkles, ClipboardList, History, Search, Plus, ChevronLeft, ChevronRight, Grid, List, Maximize2, ArrowLeft, Phone, Bell, Send, ShieldAlert, Trash2, ChevronDown, Eye, Info } from 'lucide-react';
import WingiLogo from './WingiLogo';
import SearchableClientSelect from './SearchableClientSelect';
import { downloadElementAsPdf, sendWhatsAppWithPdf } from '../utils/pdfGenerator';
import { canViewFinancials } from '../utils/roleUtils';
import TemplateStudio from './TemplateStudio';
import { MunicipalLogBookModal } from './MunicipalLogBookModal';
import { requestPasswordDeletion } from '../utils/passwordConfirmService';
import { showAppToast } from '../utils/appToast';
import { encodeCanvasOptimized } from '../utils/imageUtils';
import { formatDateTimeDDMMYYYY } from '../utils/dateFormat';

// Safe date-only local parsing helper to prevent negative offset timezone shift bugs
const parseLocalDate = (dateStr: string | null | undefined): Date => {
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

// Key mappings for major Al Ain commercial areas to exact coordinates
const AREA_COORDINATES: Record<string, { lat: number; lng: number }> = {
  'al jimi': { lat: 24.2467, lng: 55.7369 },
  'jimi': { lat: 24.2467, lng: 55.7369 },
  'al maqam': { lat: 24.2255, lng: 55.6578 },
  'maqam': { lat: 24.2255, lng: 55.6578 },
  'al khabisi': { lat: 24.2325, lng: 55.7270 },
  'khabisi': { lat: 24.2325, lng: 55.7270 },
  'al mutaredh': { lat: 24.2183, lng: 55.7431 },
  'mutaredh': { lat: 24.2183, lng: 55.7431 },
  'zakher': { lat: 24.1350, lng: 55.7111 },
  'al muwaiji': { lat: 24.2148, lng: 55.7140 },
  'muwaiji': { lat: 24.2148, lng: 55.7140 },
  'al foah': { lat: 24.3412, lng: 55.7895 },
  'foah': { lat: 24.3412, lng: 55.7895 },
  'sanaiya': { lat: 24.1705, lng: 55.7601 },
  'industrial area': { lat: 24.1681, lng: 55.7472 },
  'hili': { lat: 24.2753, lng: 55.7781 },
  'towayya': { lat: 24.2628, lng: 55.7136 },
  'al towayya': { lat: 24.2628, lng: 55.7136 },
  'falaj hazzaa': { lat: 24.1884, lng: 55.7161 },
  'falaj': { lat: 24.1884, lng: 55.7161 },
  'mezyad': { lat: 24.0322, lng: 55.8398 }
};

function getCleanCoordinates(client: Client) {
  if (client.latitude !== undefined && client.longitude !== undefined) {
    return { lat: Number(client.latitude), lng: Number(client.longitude) };
  }
  const locLower = (client.location || '').toLowerCase().trim();
  for (const [key, coords] of Object.entries(AREA_COORDINATES)) {
    if (locLower.includes(key)) {
      return coords;
    }
  }
  const hash = client.id ? client.id.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0) : 0;
  const scatterLat = 24.1950 + ((hash % 100) - 50) * 0.0008;
  const scatterLng = 55.7550 + ((hash % 80) - 40) * 0.0008;
  return { lat: scatterLat, lng: scatterLng };
}

function getHaversineDistance(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371; // km
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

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
      const coords = getCleanCoordinates(unvisited[i].client);
      const dist = getHaversineDistance(currentLat, currentLng, coords.lat, coords.lng);
      if (dist < minDist) {
        minDist = dist;
        nearestIdx = i;
      }
    }

    const nextItem = unvisited.splice(nearestIdx, 1)[0];
    optimized.push(nextItem);
    const nextCoords = getCleanCoordinates(nextItem.client);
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
}

interface ScheduledClean {
  id: string; // client.id + originalDateStr
  originalDateStr: string; // YYYY-MM-DD
  currentDateStr: string; // YYYY-MM-DD
  date: Date;
  client: Client;
  isOffDay: boolean;
  offDayReason?: string;
  status: 'pending' | 'done' | 'cancelled' | 'rescheduled';
  log?: ServiceLog;
}

export default function CalendarView({ clients, offDays, serviceLogs, userRole = 'owner', currentUser }: CalendarViewProps) {
  const { language } = useLanguage();
  const [selectedService, setSelectedService] = useState<ScheduledClean | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [offlineServiceLogs, setOfflineServiceLogs] = useState<QueuedServiceLog[]>([]);

  // Tab and Logs Filtering states
  const [activeTab, setActiveTab] = useState<'schedule' | 'editor' | 'logs' | 'briefLogs'>('schedule');
  const [showTemplateStudioModal, setShowTemplateStudioModal] = useState(false);
  const [showMunicipalLogBookModal, setShowMunicipalLogBookModal] = useState(false);
  const [logSearchQuery, setLogSearchQuery] = useState('');

  const [logStatusFilter, setLogStatusFilter] = useState<'all' | 'done' | 'cancelled' | 'rescheduled'>('all');
  const [logDateRange, setLogDateRange] = useState<'all' | 'thisMonth' | 'lastMonth' | '30days' | '90days'>('all');

  // Monthly Schedule Customizer & Editor states
  const [showMonthlyCustomizer, setShowMonthlyCustomizer] = useState(false);
  const [showCalendarDocModal, setShowCalendarDocModal] = useState(false);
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

  const handlePrevCustomizerMonth = () => {
    const parts = customizerMonth.split('-');
    const y = parseInt(parts[0], 10) || new Date().getFullYear();
    const m = parseInt(parts[1], 10) || (new Date().getMonth() + 1);
    const prevDate = new Date(y, m - 2, 1);
    const newY = prevDate.getFullYear();
    const newM = String(prevDate.getMonth() + 1).padStart(2, '0');
    setCustomizerMonth(`${newY}-${newM}`);
  };

  const handleNextCustomizerMonth = () => {
    const parts = customizerMonth.split('-');
    const y = parseInt(parts[0], 10) || new Date().getFullYear();
    const m = parseInt(parts[1], 10) || (new Date().getMonth() + 1);
    const nextDate = new Date(y, m, 1);
    const newY = nextDate.getFullYear();
    const newM = String(nextDate.getMonth() + 1).padStart(2, '0');
    setCustomizerMonth(`${newY}-${newM}`);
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
        setIsDeletingAutoSchedules(false);
        return;
      }

      let deletedCount = 0;
      for (const docSnap of docsToDelete) {
        await deleteDoc(doc(db, 'service_logs', docSnap.id));
        deletedCount++;
      }

      await handleSaveTimetableToCloud(true);
      window.dispatchEvent(new Event('wingi_force_refresh'));

      setCustomScheduleSuccess(
        language === 'ar'
          ? `تم بنجاح حذف الجداول غير المكتملة (${deletedCount} سجل) نهائياً من النظام ونشر التحديث!`
          : `Successfully deleted uncompleted schedules (${deletedCount} records) permanently from the system and published!`
      );
    } catch (err) {
      console.error('Error deleting all schedules:', err);
      setCustomScheduleSuccess(
        language === 'ar' ? 'فشل حذف الجداول غير المكتملة.' : 'Failed to delete all schedules.'
      );
    } finally {
      setIsDeletingAutoSchedules(false);
    }
  };

  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'system_metadata', 'timetable_master'), () => {
      window.dispatchEvent(new Event('wingi_force_refresh'));
    }, (err) => {
      console.warn('Timetable master listener notice:', err);
    });
    const handleForceRefresh = () => {
      setCustomScheduleSuccess(language === 'ar' ? 'تم تحديث الجدول بنجاح من السحابة' : 'Timetable updated successfully from cloud');
      setTimeout(() => setCustomScheduleSuccess(null), 3000);
    };
    window.addEventListener('wingi_force_refresh', handleForceRefresh);
    return () => {
      unsub();
      window.removeEventListener('wingi_force_refresh', handleForceRefresh);
    };
  }, [language]);

  const [addCustomClientId, setAddCustomClientId] = useState<string>('');
  const [addCustomDate, setAddCustomDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [addCustomTimeIn, setAddCustomTimeIn] = useState<string>('00:00');
  const [addCustomTimeOut, setAddCustomTimeOut] = useState<string>('08:00');
  const [addCustomComments, setAddCustomComments] = useState<string>('');
  const [isSavingCustomVisit, setIsSavingCustomVisit] = useState(false);
  const [customScheduleSuccess, setCustomScheduleSuccess] = useState<string | null>(null);

  // Quick Reschedule / Shift Visit Modal state
  const [rescheduleTarget, setRescheduleTarget] = useState<ScheduledClean | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState<string>('');
  const [rescheduleTimeIn, setRescheduleTimeIn] = useState<string>('00:00');
  const [rescheduleTimeOut, setRescheduleTimeOut] = useState<string>('08:00');
  const [rescheduleComments, setRescheduleComments] = useState<string>('');
  const [isSavingReschedule, setIsSavingReschedule] = useState(false);
  const [showRescheduleDeleteConfirm, setShowRescheduleDeleteConfirm] = useState(false);

  // Brief logs filtering states
  const [briefStartDate, setBriefStartDate] = useState<string>('');
  const [briefEndDate, setBriefEndDate] = useState<string>('');
  const [briefSearchQuery, setBriefSearchQuery] = useState<string>('');

  // Check local queue of service logs smartly on event and fallback interval
  useEffect(() => {
    const updateLogs = () => {
      const fresh = getQueuedServiceLogs();
      setOfflineServiceLogs(prev => {
        if (prev.length === fresh.length && JSON.stringify(prev) === JSON.stringify(fresh)) {
          return prev;
        }
        return fresh;
      });
    };
    updateLogs();
    const interval = setInterval(updateLogs, 8000);
    window.addEventListener('wingi_queue_updated', updateLogs);
    return () => {
      clearInterval(interval);
      window.removeEventListener('wingi_queue_updated', updateLogs);
    };
  }, []);

  const combinedServiceLogs = React.useMemo(() => {
    const queuedAsLogs: ServiceLog[] = offlineServiceLogs.map(item => ({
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
      clientSigneeName: item.logPayload.clientSigneeName,
      clientSignature: item.logPayload.clientSignature,
      signedAt: item.logPayload.signedAt,
      rescheduledDate: item.logPayload.rescheduledDate,
      isOfflinePending: true
    } as any));

    const overriddenIds = new Set(queuedAsLogs.map(l => `${l.clientId}_${l.originalDate}`));
    const nonOverridden = serviceLogs.filter(l => !overriddenIds.has(`${l.clientId}_${l.originalDate}`));

    return [...queuedAsLogs, ...nonOverridden];
  }, [serviceLogs, offlineServiceLogs]);

  // Computed filtered logs for the Logs tab
  const filteredLogs = React.useMemo(() => {
    const sorted = [...combinedServiceLogs].sort((a, b) => {
      return (b.originalDate || '').localeCompare(a.originalDate || '');
    });

    const now = new Date();
    now.setHours(0, 0, 0, 0);

    return sorted.filter((log) => {
      const clientNameLower = (log.clientName || '').toLowerCase();
      const matchesSearch = clientNameLower.includes(logSearchQuery.toLowerCase());
      const matchesStatus = logStatusFilter === 'all' || log.status === logStatusFilter;

      let matchesDate = true;
      if (log.originalDate) {
        const itemDate = parseLocalDate(log.originalDate);
        itemDate.setHours(0, 0, 0, 0);

        if (logDateRange === 'thisMonth') {
          const startOfThisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
          matchesDate = itemDate >= startOfThisMonth && itemDate <= now;
        } else if (logDateRange === 'lastMonth') {
          const startOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
          const endOfLastMonth = new Date(now.getFullYear(), now.getMonth(), 0);
          endOfLastMonth.setHours(23, 59, 59, 999);
          matchesDate = itemDate >= startOfLastMonth && itemDate <= endOfLastMonth;
        } else if (logDateRange === '30days') {
          const boundary = new Date(now);
          boundary.setDate(now.getDate() - 30);
          matchesDate = itemDate >= boundary && itemDate <= now;
        } else if (logDateRange === '90days') {
          const boundary = new Date(now);
          boundary.setDate(now.getDate() - 90);
          matchesDate = itemDate >= boundary && itemDate <= now;
        }
      }

      return matchesSearch && matchesStatus && matchesDate;
    });
  }, [combinedServiceLogs, logSearchQuery, logStatusFilter, logDateRange]);

  // Computed filtered logs for the Brief Logs tab
  const briefFilteredLogs = React.useMemo(() => {
    const sorted = [...combinedServiceLogs].sort((a, b) => {
      return (b.originalDate || '').localeCompare(a.originalDate || '');
    });

    return sorted.filter((log) => {
      const client = clients.find(c => c.id === log.clientId);
      const clientNameLower = (log.clientName || '').toLowerCase();
      const branchNameLower = (client?.branchName || '').toLowerCase();
      
      const matchesSearch = 
        clientNameLower.includes(briefSearchQuery.toLowerCase()) || 
        branchNameLower.includes(briefSearchQuery.toLowerCase());

      let matchesDate = true;
      if (log.originalDate) {
        if (briefStartDate) {
          matchesDate = matchesDate && log.originalDate >= briefStartDate;
        }
        if (briefEndDate) {
          matchesDate = matchesDate && log.originalDate <= briefEndDate;
        }
      }

      return matchesSearch && matchesDate;
    });
  }, [combinedServiceLogs, clients, briefSearchQuery, briefStartDate, briefEndDate]);

  // Dynamic schedule filtering states
  const [scheduleFilter, setScheduleFilter] = useState<'today' | 'tomorrow' | 'date' | 'weekly' | 'monthly' | 'all'>('today');
  const [customFilterDate, setCustomFilterDate] = useState<string>('');

  // Modal form states
  const [logStatus, setLogStatus] = useState<ServiceLogStatus>('done');
  const [timeIn, setTimeIn] = useState('00:00');
  const [timeOut, setTimeOut] = useState('08:00');
  const [rescheduledDate, setRescheduledDate] = useState('');
  const [beforePicture, setBeforePicture] = useState('');
  const [afterPicture, setAfterPicture] = useState('');
  const [beforeMedia, setBeforeMedia] = useState<string[]>([]);
  const [afterMedia, setAfterMedia] = useState<string[]>([]);
  const [beforeMediaMeta, setBeforeMediaMeta] = useState<VisitMediaMeta[]>([]);
  const [afterMediaMeta, setAfterMediaMeta] = useState<VisitMediaMeta[]>([]);
  const [selectedBeforeTrap, setSelectedBeforeTrap] = useState<number>(1);
  const [selectedAfterTrap, setSelectedAfterTrap] = useState<number>(1);
  const [selectedDamageTrap, setSelectedDamageTrap] = useState<number>(1);
  const [jobCardTrapFilter, setJobCardTrapFilter] = useState<number | 'all'>('all');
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

  // Grease Trap Issue Notification & Reporting States
  const [hasIssue, setHasIssue] = useState(false);
  const [issueTypes, setIssueTypes] = useState<string[]>([]);
  const [issueSeverity, setIssueSeverity] = useState<'low' | 'medium' | 'high' | 'critical'>('medium');
  const [issueDetails, setIssueDetails] = useState('');
  const [notifyManagement, setNotifyManagement] = useState(true);
  const [notifyClient, setNotifyClient] = useState(true);
  const [damageMedia, setDamageMedia] = useState<string[]>([]);
  const [damageMediaMeta, setDamageMediaMeta] = useState<VisitMediaMeta[]>([]);

  // Large Media Upload Warning Pop-up State
  const [largeMediaWarning, setLargeMediaWarning] = useState<{
    isOpen: boolean;
    fileName: string;
    fileSizeMb: number;
    limitMb: number;
    isVideo: boolean;
    reason?: string;
  }>({
    isOpen: false,
    fileName: '',
    fileSizeMb: 0,
    limitMb: 0,
    isVideo: false,
    reason: '',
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

  // Schedule Forecast Status Filter ('all' | 'completed' | 'pending' | 'rescheduled' | 'cancelled')
  const [scheduleStatusFilter, setScheduleStatusFilter] = useState<'all' | 'completed' | 'pending' | 'rescheduled' | 'cancelled'>('all');
  
  // Job Card view state
  const [showJobCardPreview, setShowJobCardPreview] = useState(false);
  const [jobCardViewMode, setJobCardViewMode] = useState<'client' | 'accountant'>('client');
  const [jobCardLang, setJobCardLang] = useState<'en' | 'ar'>('en');

  // New Log Custom Creation States
  const [isNewLogForm, setIsNewLogForm] = useState(false);
  const [newLogClientId, setNewLogClientId] = useState('');
  const [newLogDate, setNewLogDate] = useState(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    return todayStr;
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Canvas drawing event handlers
  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.strokeStyle = '#1e293b'; // Slate dark premium stroke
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
      const dataUrl = canvas.toDataURL('image/png');
      setClientSignature(dataUrl);
    }
  };

  const getEventCoords = (
    e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>,
    canvas: HTMLCanvasElement
  ) => {
    const rect = canvas.getBoundingClientRect();
    if ('touches' in e) {
      if (e.touches.length === 0) return { x: 0, y: 0 };
      // Handle page-scroll offset vs client offset
      return {
        x: e.touches[0].clientX - rect.left,
        y: e.touches[0].clientY - rect.top,
      };
    } else {
      return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      };
    }
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    // Draw subtle line baseline for signature guidance
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(20, canvas.height - 25);
    ctx.lineTo(canvas.width - 20, canvas.height - 25);
    ctx.stroke();

    setClientSignature('');
  };

  // Pre-draw baseline guidance whenever canvas becomes active
  useEffect(() => {
    if (showModal && logStatus === 'done' && isEditingSignature && canvasRef.current) {
      // Small timeout to let rendering finish and DOM layout stabilize
      const timer = setTimeout(() => {
        const canvas = canvasRef.current;
        if (canvas) {
          // Adjust canvas internal dimensions to physical dimensions to prevent stretching
          canvas.width = canvas.offsetWidth;
          canvas.height = canvas.offsetHeight;
          clearCanvas();
        }
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [showModal, logStatus, isEditingSignature]);

  // Generate list of scheduled cleans in the next 180 days to support rich filtering
  const activeClients = clients.filter((c) => c.status === 'active');
  const upcomingCleans: ScheduledClean[] = [];

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const sevenDaysAgo = new Date(today);
  sevenDaysAgo.setDate(today.getDate() - 7);

  const endLimit = new Date();
  endLimit.setDate(today.getDate() + 180); // 180-day pool for rich filtering

  activeClients.forEach((client) => {
    const effectiveStartDate = client.startDate || client.mostRecentVisit;
    if (!effectiveStartDate) return;

    const start = client.mostRecentVisit ? parseLocalDate(client.mostRecentVisit) : parseLocalDate(effectiveStartDate);
    const end = client.endDate ? parseLocalDate(client.endDate) : endLimit;

    // Loop to generate dates
    let currentCleanDate = new Date(start);
    let daysInterval = 7;

    const freqNum = parseInt(client.frequency, 10);
    if (!isNaN(freqNum)) {
      daysInterval = Math.max(1, Math.round(30 / freqNum));
    } else {
      daysInterval = 7;
    }

    let iterations = 0;
    while (currentCleanDate <= end && currentCleanDate <= endLimit && iterations < 50) {
      // YYYY-MM-DD format
      const yyyy = currentCleanDate.getFullYear();
      const mm = String(currentCleanDate.getMonth() + 1).padStart(2, '0');
      const dd = String(currentCleanDate.getDate()).padStart(2, '0');
      const dateStr = `${yyyy}-${mm}-${dd}`;

      // Find if this specific instance has a custom log registered
      const existingLog = combinedServiceLogs.find(
        (log) => log.clientId === client.id && log.originalDate === dateStr
      );

      if (existingLog?.status === 'cancelled') {
        currentCleanDate.setDate(currentCleanDate.getDate() + daysInterval);
        iterations++;
        continue;
      }

      // Include this date if it is in the next 180 days, the past 7 days, OR has an existing log
      if (currentCleanDate >= sevenDaysAgo || existingLog) {
        // Find if this date is a registered company holiday/off-day
        const companyOffDay = offDays.find((day) => day.date === dateStr);

        let finalDate = new Date(currentCleanDate);
        let finalDateStr = dateStr;
        let finalStatus: 'pending' | 'done' | 'cancelled' | 'rescheduled' = 'pending';

        if (existingLog) {
          finalStatus = existingLog.status;
          if (existingLog.status === 'rescheduled' && existingLog.rescheduledDate) {
            finalDateStr = existingLog.rescheduledDate;
            finalDate = parseLocalDate(existingLog.rescheduledDate);
          }
        }

        // Adjust off-day flag based on the actual occurrence date
        let actualOffDay = offDays.find((day) => day.date === finalDateStr);

        // OFF DAY SYNCHRONIZATION POLICY:
        // When an off day is registered in Logistics & Off-days, NO work must be scheduled on this day.
        // If a pending/recurring visit falls on an off day, automatically shift it to the next working day.
        if (actualOffDay && (!existingLog || (existingLog.status as string) === 'pending')) {
          let shiftedDate = new Date(finalDate);
          let safeGuard = 0;
          while (safeGuard < 30) {
            shiftedDate.setDate(shiftedDate.getDate() + 1);
            const yyyy = shiftedDate.getFullYear();
            const mm = String(shiftedDate.getMonth() + 1).padStart(2, '0');
            const dd = String(shiftedDate.getDate()).padStart(2, '0');
            const shiftedStr = `${yyyy}-${mm}-${dd}`;
            if (!offDays.some((d) => d.date === shiftedStr)) {
              finalDate = shiftedDate;
              finalDateStr = shiftedStr;
              if (finalStatus === 'pending') {
                finalStatus = 'rescheduled';
              }
              break;
            }
            safeGuard++;
          }
        }

        // Re-check off day status for the final date
        const isTargetOffDay = offDays.some((day) => day.date === finalDateStr);

        upcomingCleans.push({
          id: `${client.id}-${dateStr}`,
          originalDateStr: dateStr,
          currentDateStr: finalDateStr,
          date: finalDate,
          client: client,
          isOffDay: isTargetOffDay,
          offDayReason: companyOffDay?.reason || actualOffDay?.reason,
          status: finalStatus,
          log: existingLog,
        });
      }

      currentCleanDate.setDate(currentCleanDate.getDate() + daysInterval);
      iterations++;
    }

    // Include any custom/manually logged visits from the database that don't align with the generated calendar loop (or are in the past)
    const generatedDatesForClient = new Set(upcomingCleans.filter(uc => uc.client.id === client.id).map(uc => uc.originalDateStr));
    const clientLogs = combinedServiceLogs.filter(log => log.clientId === client.id);
    clientLogs.forEach(log => {
      if (!log.originalDate) return;
      if (!generatedDatesForClient.has(log.originalDate)) {
        const logDate = parseLocalDate(log.originalDate);
        const actualOffDay = offDays.find((day) => day.date === log.originalDate);

        upcomingCleans.push({
          id: `${client.id}-${log.originalDate}`,
          originalDateStr: log.originalDate,
          currentDateStr: log.originalDate,
          date: logDate,
          client: client,
          isOffDay: !!actualOffDay,
          offDayReason: actualOffDay?.reason,
          status: log.status,
          log: log,
        });
      }
    });
  });

  // Group by date string to optimize routes for same-day scheduled clients
  const cleansByDate: Record<string, ScheduledClean[]> = {};
  upcomingCleans.forEach((clean) => {
    const dStr = clean.currentDateStr;
    if (!cleansByDate[dStr]) {
      cleansByDate[dStr] = [];
    }
    cleansByDate[dStr].push(clean);
  });

  // Optimize route for each date starting from the Al Ain Sanaiya Depot
  const optimizedUpcomingCleans: ScheduledClean[] = [];
  Object.keys(cleansByDate).forEach((dStr) => {
    const optimizedDay = optimizeDayRoute(cleansByDate[dStr]);
    optimizedUpcomingCleans.push(...optimizedDay);
  });

  // Finally, sort upcoming cleans chronologically by date
  // For same-day items, keep their optimized route index sequence!
  optimizedUpcomingCleans.sort((a, b) => {
    const timeDiff = a.date.getTime() - b.date.getTime();
    if (timeDiff !== 0) return timeDiff;
    const group = cleansByDate[a.currentDateStr];
    const indexA = group.findIndex(x => x.id === a.id);
    const indexB = group.findIndex(x => x.id === b.id);
    return indexA - indexB;
  });

  // Filter schedule based on current selected time filter
  const timeFilteredCleans = optimizedUpcomingCleans.filter((scheduled) => {
    const itemDate = new Date(scheduled.date);
    itemDate.setHours(0, 0, 0, 0);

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
    if (scheduleFilter === 'date') {
      if (!customFilterDate) return false;
      const targetDate = new Date(customFilterDate);
      targetDate.setHours(0, 0, 0, 0);
      return itemDate.getTime() === targetDate.getTime();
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

  // Apply Status Filter to the schedule forecast (done, left/pending, rescheduled, cancelled)
  const filteredCleans = timeFilteredCleans.filter((scheduled) => {
    const isDone = scheduled.status === 'done';
    const isRescheduled = scheduled.status === 'rescheduled';
    const isCancelled = scheduled.status === 'cancelled';
    const isPending = !isDone && !isRescheduled && !isCancelled;

    if (scheduleStatusFilter === 'completed') {
      return isDone;
    }
    if (scheduleStatusFilter === 'pending') {
      return isPending;
    }
    if (scheduleStatusFilter === 'rescheduled') {
      return isRescheduled;
    }
    if (scheduleStatusFilter === 'cancelled') {
      return isCancelled;
    }

    // When status filter is 'all': show all items
    return true;
  });

  // Dynamic header title based on active filter
  const getHeaderTitle = () => {
    switch (scheduleFilter) {
      case 'today':
        return language === 'ar' ? "جدول اليوم" : "TODAY'S SCHEDULE";
      case 'tomorrow':
        return language === 'ar' ? "جدول الغد" : "TOMORROW'S SCHEDULE";
      case 'weekly':
        return language === 'ar' ? "الجدول الأسبوعي" : "WEEKLY SCHEDULE";
      case 'monthly':
        return language === 'ar' ? "الجدول الشهري" : "MONTHLY SCHEDULE";
      case 'date':
        if (customFilterDate) {
          const d = new Date(customFilterDate);
          const formatted = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).toUpperCase();
          return language === 'ar' ? `جدول تاريخ ${formatted}` : `${formatted} SCHEDULE`;
        }
        return language === 'ar' ? "جدول تاريخ مخصص" : "CUSTOM DATE SCHEDULE";
      default:
        return language === 'ar' ? "توقعات الـ 30 يوماً التفاعلية" : "Interactive 30-Day Forecast";
    }
  };

  const isVideoUrl = (url?: string) => {
    if (!url) return false;
    return url.startsWith('data:video/') || url.endsWith('.mp4') || url.endsWith('.mov') || url.endsWith('.webm') || url.endsWith('.ogg');
  };

  const getServiceColor = (type: string) => {
    switch (type) {
      case 'GTC': return 'border-indigo-500 bg-indigo-50/50 text-indigo-700';
      case 'GTC & MAINTENANCE': return 'border-emerald-500 bg-emerald-50/50 text-emerald-700';
      case 'GTC & DRAINAIGE MAINTENANCE': return 'border-rose-500 bg-rose-50/50 text-rose-700';
      case 'DRAINAIGE MAINTENANCE': return 'border-amber-500 bg-amber-50/50 text-amber-700';
      case 'MAINTENANCE': return 'border-sky-500 bg-sky-50/50 text-sky-700';
      default: return 'border-slate-300 bg-slate-50 text-slate-700';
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

  const getServiceLabelAr = (srv: string) => {
    switch (srv) {
      case 'GTC': return 'تنظيف مصائد الدهون (GTC)';
      case 'GTC & MAINTENANCE': return 'تنظيف مصائد الدهون والصيانة';
      case 'GTC & DRAINAIGE MAINTENANCE': return 'تنظيف مصائد الدهون وصيانة الصرف الصحي';
      case 'DRAINAIGE MAINTENANCE': return 'صيانة الصرف الصحي';
      case 'MAINTENANCE': return 'الصيانة';
      default: return srv;
    }
  };

  // Open modal with pre-filled state for the selected item
  const handleItemClick = (service: ScheduledClean) => {
    setIsNewLogForm(false);
    setSelectedService(service);
    setIsDeleting(false);
    setShowDeleteConfirm(false);
    if (service.log) {
      setLogStatus(service.log.status);
      setTimeIn(service.log.timeIn || '00:00');
      setTimeOut(service.log.timeOut || '08:00');
      setRescheduledDate(service.log.rescheduledDate || '');
      setBeforePicture(service.log.beforePicture || '');
      setAfterPicture(service.log.afterPicture || '');
      const initialBefore = service.log.beforeMedia || (service.log.beforePicture ? [service.log.beforePicture] : []);
      const initialAfter = service.log.afterMedia || (service.log.afterPicture ? [service.log.afterPicture] : []);
      setBeforeMedia(initialBefore);
      setAfterMedia(initialAfter);
      setBeforeMediaMeta(buildAlignedMediaMeta(initialBefore, service.log.beforeMediaMeta));
      setAfterMediaMeta(buildAlignedMediaMeta(initialAfter, service.log.afterMediaMeta));
      setSelectedBeforeTrap(1);
      setSelectedAfterTrap(1);
      setSelectedDamageTrap(1);
      setJobCardTrapFilter('all');
      setComments(service.log.comments || '');
      setClientSigneeName(service.log.clientSigneeName || '');
      setClientSignature(service.log.clientSignature || '');
      setIsEditingSignature(!service.log.clientSignature);
      setIsSigned(service.log.isSigned !== false);
      setUnsignedReasonCategory(service.log.unsignedReasonCategory || 'Client is not available at the location');
      setUnsignedReasonDetails(service.log.unsignedReasonDetails || '');
      setHasIssue(!!service.log.hasIssue);
      setIssueTypes(service.log.issueTypes || []);
      setIssueSeverity(service.log.issueSeverity || 'medium');
      setIssueDetails(service.log.issueDetails || '');
      setNotifyManagement(service.log.notifyManagement !== false);
      setNotifyClient(service.log.notifyClient !== false);
      setDamageMedia(service.log.damagePhotos || []);
      setDamageMediaMeta(service.log.damageMediaMeta || []);
    } else {
      setLogStatus('done');
      setTimeIn('00:00');
      setTimeOut('08:00');
      setRescheduledDate('');
      setBeforePicture('');
      setAfterPicture('');
      setBeforeMedia([]);
      setAfterMedia([]);
      setBeforeMediaMeta([]);
      setAfterMediaMeta([]);
      setSelectedBeforeTrap(1);
      setSelectedAfterTrap(1);
      setSelectedDamageTrap(1);
      setJobCardTrapFilter('all');
      setDamageMedia([]);
      setDamageMediaMeta([]);
      setComments('');
      setClientSigneeName('');
      setClientSignature('');
      setIsEditingSignature(true);
      setIsSigned(true);
      setUnsignedReasonCategory('Client is not available at the location');
      setUnsignedReasonDetails('');
      setHasIssue(false);
      setIssueTypes([]);
      setIssueSeverity('medium');
      setIssueDetails('');
      setNotifyManagement(true);
      setNotifyClient(true);
    }
    setShowModal(true);
  };

  const handleAddNewLogClick = () => {
    setIsNewLogForm(true);
    setIsDeleting(false);
    setShowDeleteConfirm(false);
    const initialClientId = clients[0]?.id || '';
    setNewLogClientId(initialClientId);
    
    const todayStr = new Date().toISOString().split('T')[0];
    setNewLogDate(todayStr);

    setLogStatus('done');
    setTimeIn('00:00');
    setTimeOut('08:00');
    setRescheduledDate('');
    setBeforePicture('');
    setAfterPicture('');
    setBeforeMedia([]);
    setAfterMedia([]);
    setBeforeMediaMeta([]);
    setAfterMediaMeta([]);
    setSelectedBeforeTrap(1);
    setSelectedAfterTrap(1);
    setSelectedDamageTrap(1);
    setJobCardTrapFilter('all');
    setComments('');
    setClientSigneeName('');
    setClientSignature('');
    setIsEditingSignature(true);
    setIsSigned(true);
    setUnsignedReasonCategory('Client is not available at the location');
    setUnsignedReasonDetails('');
    setHasIssue(false);
    setIssueTypes([]);
    setIssueSeverity('medium');
    setIssueDetails('');
    setNotifyManagement(true);
    setNotifyClient(true);
    setDamageMedia([]);
    setDamageMediaMeta([]);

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
      id: `new-log-temp`,
      originalDateStr: todayStr,
      currentDateStr: todayStr,
      date: new Date(),
      client: firstClient as any,
      isOffDay: false,
      status: 'done',
    };
    setSelectedService(dummyService);
    setShowModal(true);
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

    const scheduled: ScheduledClean = {
      id: `${log.clientId}-${log.originalDate}`,
      originalDateStr: log.originalDate,
      currentDateStr: log.rescheduledDate || log.originalDate,
      date: parseLocalDate(log.rescheduledDate || log.originalDate),
      client: client,
      isOffDay: false,
      status: log.status,
      log: log,
    };

    handleItemClick(scheduled);
  };

  // Compress image to ensure it fits into Firestore's 1MB document limit
  const compressImage = (base64Str: string, maxDim = 800, quality = 0.6, lastModified?: number, fileName?: string, trapTag?: string): Promise<string> => {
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

          // Bake/type device date/time and optional grease trap tag directly into the image
          if (lastModified || trapTag) {
            let formattedDate = '';
            if (lastModified) {
              const date = new Date(lastModified);
              formattedDate = date.toLocaleDateString('en-US', {
                year: 'numeric',
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                hour12: true
              });
            }
            
            const trapPrefix = trapTag ? `🛢️ ${trapTag}` : '';
            const timePart = formattedDate ? `📷 ${formattedDate}${fileName ? ` (${fileName})` : ''}` : '';
            const timestampText = [trapPrefix, timePart].filter(Boolean).join(' • ');
            
            // Set up font styling (dynamic size depending on image dimensions)
            const fontSize = Math.max(10, Math.min(14, Math.round(width / 50)));
            ctx.font = `bold ${fontSize}px sans-serif`;
            
            // Measure text width to size the capsule correctly
            const paddingX = Math.round(fontSize * 0.7);
            const paddingY = Math.round(fontSize * 0.5);
            const textMetrics = ctx.measureText(timestampText);
            const textWidth = textMetrics.width;
            const rectWidth = textWidth + paddingX * 2;
            const rectHeight = fontSize + paddingY * 2;
            
            // Position near bottom-right corner with 12px margin
            const margin = 12;
            const x = width - rectWidth - margin;
            const y = height - rectHeight - margin;
            
            // Make sure coordinates are within bounds
            const safeX = Math.max(margin, x);
            const safeY = Math.max(margin, y);
            
            // Draw background semi-transparent rounded rectangle (capsule)
            ctx.fillStyle = 'rgba(15, 23, 42, 0.85)'; // deep slate with 85% opacity
            ctx.beginPath();
            if (ctx.roundRect) {
              ctx.roundRect(safeX, safeY, rectWidth, rectHeight, 6);
            } else {
              ctx.rect(safeX, safeY, rectWidth, rectHeight);
            }
            ctx.fill();
            
            // Draw text over the capsule
            ctx.fillStyle = '#ffffff';
            ctx.textBaseline = 'middle';
            ctx.fillText(timestampText, safeX + paddingX, safeY + paddingY + fontSize / 2);
          }

          resolve(encodeCanvasOptimized(canvas, quality));
        } else {
          resolve(base64Str);
        }
      };
      img.onerror = () => {
        resolve(base64Str);
      };
      img.src = base64Str;
    });
  };

  // Helper to extract precise snapped time from photo EXIF, filename, or file modification date
  const extractPhotoSnappedTime = async (file: File): Promise<{ time24: string; time12: string; fullDateTime: string; fileName: string }> => {
    let time24 = '';
    let time12 = '';
    let fullDateTime = '';

    if (file.type.startsWith('image/')) {
      try {
        const buffer = await file.arrayBuffer();
        const tags = ExifReader.load(buffer);
        const dateDesc = tags.DateTimeOriginal?.description || tags.DateTime?.description;
        if (dateDesc) {
          const parts = dateDesc.split(' ');
          if (parts.length === 2) {
            const timeParts = parts[1].split(':');
            if (timeParts.length >= 2) {
              const hh = parseInt(timeParts[0], 10);
              const mm = parseInt(timeParts[1], 10);
              if (!isNaN(hh) && !isNaN(mm)) {
                time24 = `${hh.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')}`;
                const period = hh >= 12 ? 'PM' : 'AM';
                const h12 = hh % 12 === 0 ? 12 : hh % 12;
                time12 = `${h12.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')} ${period}`;
                fullDateTime = `${parts[0].replace(/:/g, '-')} ${time12}`;
              }
            }
          }
        }
      } catch (e) {
        console.warn('EXIF extraction skipped:', e);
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
        fullDateTime = `${waMatch[1]} ${time12}`;
      } else if (stdMatch) {
        const hh = parseInt(stdMatch[4], 10);
        const mm = parseInt(stdMatch[5], 10);
        time24 = `${hh.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')}`;
        const period = hh >= 12 ? 'PM' : 'AM';
        const h12 = hh % 12 === 0 ? 12 : hh % 12;
        time12 = `${h12.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')} ${period}`;
        fullDateTime = `${stdMatch[1]}-${stdMatch[2]}-${stdMatch[3]} ${time12}`;
      } else if (dashMatch) {
        const hh = parseInt(dashMatch[4], 10);
        const mm = parseInt(dashMatch[5], 10);
        time24 = `${hh.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')}`;
        const period = hh >= 12 ? 'PM' : 'AM';
        const h12 = hh % 12 === 0 ? 12 : hh % 12;
        time12 = `${h12.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')} ${period}`;
        fullDateTime = `${dashMatch[1]}-${dashMatch[2]}-${dashMatch[3]} ${time12}`;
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
      fullDateTime = fileDate.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      });
    }

    return { time24, time12, fullDateTime, fileName: file.name };
  };

  // Handle files
  const handleMediaUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    type: 'before' | 'after' | 'damage',
    explicitTrapNumber?: number
  ) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const targetCid = isNewLogForm ? newLogClientId : selectedService?.client?.id;
    const activeClientForLog = clients.find(c => c.id === targetCid) || selectedService?.client;
    const clientTrapCount = getClientTrapCount(activeClientForLog);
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
    const maxImgSize = 15 * 1024 * 1024; // 15MB allowed because we compress client-side
    const maxVidSize = 700 * 1024; // 700KB to fit inside Firestore 1MB document size limit

    const uploadedFilesMeta: { name: string; formattedDate: string }[] = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const isVideo = file.type.startsWith('video/');
      const limit = isVideo ? maxVidSize : maxImgSize;

      if (file.size > limit) {
        const sizeMb = Number((file.size / (1024 * 1024)).toFixed(2));
        const limitMb = isVideo ? 0.7 : 15;
        setLargeMediaWarning({
          isOpen: true,
          fileName: file.name,
          fileSizeMb: sizeMb,
          limitMb: limitMb,
          isVideo: isVideo,
          reason: isVideo 
            ? 'Videos stored directly in the database must be under 700KB (short clips). Please compress the video or record a shorter clip.'
            : 'Images must be under 15MB to ensure fast processing and database efficiency. Please select a smaller photo or take a new snapshot.'
        });
        continue;
      }

      // Extract precise snapped timestamp from EXIF / filename / device metadata and attach Trap # tag
      const extracted = await extractPhotoSnappedTime(file);
      const meta: VisitMediaMeta = {
        ...extracted,
        trapNumber: trapNum,
        ...(customTrapLabel ? { trapLabel: customTrapLabel } : {}),
      };
      newMeta.push(meta);

      uploadedFilesMeta.push({ name: file.name, formattedDate: meta.fullDateTime });

      const reader = new FileReader();
      const readPromise = new Promise<string>((resolve) => {
        reader.onloadend = () => {
          resolve(reader.result as string);
        };
        reader.readAsDataURL(file);
      });

      let base64String = await readPromise;
      if (!isVideo) {
        // Compress the image before adding to the payload and bake the trap tag + device metadata timestamp
        base64String = await compressImage(base64String, 800, 0.6, file.lastModified, file.name, trapWatermarkTag);
      }
      newMedia.push(base64String);
    }

    if (newMedia.length > 0) {
      if (type === 'before') {
        const alignedExisting = buildAlignedMediaMeta(beforeMedia, beforeMediaMeta);
        setBeforeMedia((prev) => [...prev, ...newMedia]);
        setBeforeMediaMeta([...alignedExisting, ...newMeta]);
        if (newMeta[0]?.time24 && (!timeIn || timeIn === '00:00')) {
          setTimeIn(newMeta[0].time24);
        }
      } else if (type === 'after') {
        const alignedExisting = buildAlignedMediaMeta(afterMedia, afterMediaMeta);
        setAfterMedia((prev) => [...prev, ...newMedia]);
        setAfterMediaMeta([...alignedExisting, ...newMeta]);
        if (newMeta[0]?.time24 && (!timeOut || timeOut === '08:00')) {
          setTimeOut(newMeta[0].time24);
        }
      } else if (type === 'damage') {
        const alignedExisting = buildAlignedMediaMeta(damageMedia, damageMediaMeta);
        setDamageMedia((prev) => [...prev, ...newMedia]);
        setDamageMediaMeta([...alignedExisting, ...newMeta]);
      }
    }
    e.target.value = '';
  };

  // Submit log
  const handleSaveLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedService) return;

    setIsSaving(true);
    let docIdToSave = selectedService.log?.id || null;
    const targetClientId = isNewLogForm ? newLogClientId : (selectedService.client.id || '');
    const targetDateStr = isNewLogForm ? newLogDate : selectedService.originalDateStr;
    let logPayload: Omit<ServiceLog, 'id'> | null = null;

    try {
      // Find if we already have a log document in collection with this unique combination
      const serviceLogsRef = collection(db, 'service_logs');

      if (!docIdToSave && targetClientId && targetDateStr) {
        // Query to be extra safe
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

      logPayload = {
        clientId: targetClientId,
        clientName: isNewLogForm ? (clients.find(c => c.id === targetClientId)?.name || selectedService.client.name) : selectedService.client.name,
        originalDate: targetDateStr,
        status: logStatus,
        comments: comments.trim(),
        updatedAt: new Date().toISOString(),
      };

      if (logStatus === 'done') {
        logPayload.timeIn = timeIn;
        logPayload.timeOut = timeOut;
        logPayload.beforeMedia = beforeMedia;
        logPayload.afterMedia = afterMedia;
        logPayload.beforeMediaMeta = buildAlignedMediaMeta(beforeMedia, beforeMediaMeta);
        logPayload.afterMediaMeta = buildAlignedMediaMeta(afterMedia, afterMediaMeta);
        logPayload.beforePicture = beforeMedia.find(m => m.startsWith('data:image/')) || beforeMedia[0] || '';
        logPayload.afterPicture = afterMedia.find(m => m.startsWith('data:image/')) || afterMedia[0] || '';
        logPayload.isSigned = isSigned;
        if (isSigned) {
          logPayload.clientSigneeName = clientSigneeName.trim();
          logPayload.clientSignature = clientSignature;
          logPayload.signedAt = clientSignature ? new Date().toISOString() : '';
          logPayload.unsignedReasonCategory = '';
          logPayload.unsignedReasonDetails = '';
        } else {
          logPayload.clientSigneeName = '';
          logPayload.clientSignature = '';
          logPayload.signedAt = '';
          logPayload.unsignedReasonCategory = unsignedReasonCategory;
          logPayload.unsignedReasonDetails = unsignedReasonDetails.trim();
        }
      } else if (logStatus === 'rescheduled') {
        if (!rescheduledDate) {
          showAppToast('Please supply the adjusted schedule date.', 'warning');
          setIsSaving(false);
          return;
        }
        logPayload.rescheduledDate = rescheduledDate;
      }

      logPayload.hasIssue = hasIssue;
      if (hasIssue) {
        logPayload.issueTypes = issueTypes.length > 0 ? issueTypes : ['BLOCKAGE ON GREASE TRAP'];
        logPayload.issueSeverity = issueSeverity;
        logPayload.issueDetails = issueDetails.trim();
        logPayload.notifyManagement = notifyManagement;
        logPayload.notifyClient = notifyClient;
        logPayload.damagePhotos = damageMedia;
        logPayload.damageMediaMeta = damageMediaMeta;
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

      const isOfflineSetting = localStorage.getItem('wingi_setting_offline') === 'true';
      const currentlyOnline = navigator.onLine && !isOfflineSetting;

      if (!currentlyOnline) {
        const queued = getQueuedServiceLogs();
        const queuedLogItem: QueuedServiceLog = {
          id: `offline_temp_log_${Date.now()}`,
          docIdToSave: docIdToSave,
          logPayload: logPayload as any
        };

        saveQueuedServiceLogs([...queued, queuedLogItem]);
        setOfflineServiceLogs([...queued, queuedLogItem]);

        setShowModal(false);
        setSelectedService(null);
        setIsNewLogForm(false);
        showAppToast(
          language === 'ar'
            ? 'تم حفظ تقرير الخدمة محلياً بنجاح لأنك في وضع غير متصل. ستتم المزامنة تلقائياً بمجرد استعادة الاتصال بالإنترنت!'
            : 'Service log saved locally because you are offline. It will be automatically synced as soon as you are back online!',
          'info'
        );
        setIsSaving(false);
        return;
      }

      if (logStatus === 'done' && targetClientId) {
        // Auto-update client's mostRecentVisit to this date if it is newer
        const targetClient = clients.find(c => c.id === targetClientId);
        if (targetClient) {
          const clientRef = doc(db, 'clients', targetClientId);
          const currentMostRecent = targetClient.mostRecentVisit || '';
          if (!currentMostRecent || targetDateStr > currentMostRecent) {
            await updateDoc(clientRef, {
              mostRecentVisit: targetDateStr
            });
          }
        }
      }

      if (docIdToSave && !docIdToSave.startsWith('synth_log_')) {
        await updateDoc(doc(db, 'service_logs', docIdToSave), logPayload as any);
      } else {
        await addDoc(serviceLogsRef, logPayload);
      }

      setShowModal(false);
      setSelectedService(null);
      setIsNewLogForm(false);
    } catch (err) {
      console.warn('Network or Firestore error saving service log, enqueuing offline:', err);
      if (logPayload) {
        try {
          const queuedLogItem: QueuedServiceLog = {
            id: `offline_temp_log_${Date.now()}`,
            docIdToSave: docIdToSave,
            logPayload: logPayload as any
          };
          const queued = getQueuedServiceLogs();
          saveQueuedServiceLogs([...queued, queuedLogItem]);
          setOfflineServiceLogs([...queued, queuedLogItem]);

          setShowModal(false);
          setSelectedService(null);
          setIsNewLogForm(false);
          showAppToast(
            language === 'ar'
              ? 'تم حفظ الزيارة والتوقيع والصور محلياً لضعف إشارة الإنترنت. ستتم المزامنة التلقائية فور توفر الاتصال بالشبكة!'
              : 'Visit, signature, and photos saved to offline cache due to weak connection. Auto-sync will complete once connection is restored!',
            'warning'
          );
        } catch (finalErr) {
          showAppToast('Failed to save service logistics info.', 'error');
        }
      } else {
        showAppToast('Failed to save service logistics info.', 'error');
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteLog = async () => {
    if (!selectedService || !selectedService.log?.id) return;
    const docIdToDelete = selectedService.log.id;
    const targetLog = selectedService.log;
    const targetClientName = selectedService.client?.name || 'Client';
    const actor: UserProfile = currentUser || {
      id: 'calendar_usr',
      name: 'Schedule Operations',
      email: '',
      role: (userRole as any) || 'owner',
      avatarColor: 'bg-indigo-600'
    };

    setShowDeleteConfirm(false);

    const confirmed = await requestPasswordDeletion({
      currentUser: actor,
      actionType: 'SERVICE_LOG_DELETE',
      entityType: 'service_log',
      entityId: docIdToDelete,
      entityLabel: `${targetClientName} — ${targetLog.rescheduledDate || targetLog.originalDate || selectedService.currentDateStr}`,
      changeSummary: `Deleted service schedule / log (${targetLog.status}) for ${targetClientName} on ${targetLog.rescheduledDate || targetLog.originalDate || selectedService.currentDateStr}`,
      beforeSnapshot: targetLog
    });
    if (!confirmed) return;

    setIsDeleting(true);
    try {
      const serviceLogsRef = doc(db, 'service_logs', docIdToDelete);
      await deleteDoc(serviceLogsRef);

      setShowModal(false);
      setSelectedService(null);
      setIsNewLogForm(false);
      setShowDeleteConfirm(false);
      
      setCustomScheduleSuccess(
        language === 'ar' ? 'تم حذف تقرير الخدمة بنجاح وتوثيق العملية.' : 'Service log deleted and recorded in Actions History.'
      );
    } catch (err) {
      console.error('Error deleting service log:', err);
      setCustomScheduleSuccess(
        language === 'ar' ? 'فشل حذف تقرير الخدمة.' : 'Failed to delete service log.'
      );
    } finally {
      setIsDeleting(false);
    }
  };

  // Open Quick Reschedule Modal
  const handleOpenQuickReschedule = (clean: ScheduledClean, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setRescheduleTarget(clean);
    setRescheduleDate(clean.originalDateStr);
    setRescheduleTimeIn(clean.log?.timeIn || '00:00');
    setRescheduleTimeOut(clean.log?.timeOut || '08:00');
    setRescheduleComments(clean.log?.comments || '');
  };

  // Submit Quick Reschedule
  const handleSaveQuickReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleTarget || !rescheduleDate) return;
    setIsSavingReschedule(true);

    try {
      const targetClientId = rescheduleTarget.client.id || '';
      const targetDateStr = rescheduleTarget.originalDateStr;
      const serviceLogsRef = collection(db, 'service_logs');

      let docIdToSave = rescheduleTarget.log?.id || null;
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

      const logPayload: Omit<ServiceLog, 'id'> = {
        clientId: targetClientId,
        clientName: rescheduleTarget.client.name,
        originalDate: targetDateStr,
        status: 'rescheduled',
        rescheduledDate: rescheduleDate,
        timeIn: rescheduleTimeIn,
        timeOut: rescheduleTimeOut,
        comments: rescheduleComments.trim(),
        updatedAt: new Date().toISOString(),
      };

      if (docIdToSave && !docIdToSave.startsWith('synth_log_')) {
        await updateDoc(doc(db, 'service_logs', docIdToSave), logPayload as any);
      } else {
        await addDoc(serviceLogsRef, logPayload);
      }

      setRescheduleTarget(null);
      showAppToast(language === 'ar' ? 'تم تعديل وتأخير/تقديم الموعد بنجاح!' : 'Visit schedule successfully moved!', 'success');
    } catch (err) {
      console.error('Error saving rescheduled visit:', err);
      showAppToast('Failed to reschedule visit.', 'error');
    } finally {
      setIsSavingReschedule(false);
    }
  };

  const handleDeleteVisitFromReschedule = async () => {
    if (!rescheduleTarget) return;
    setIsSavingReschedule(true);
    try {
      const targetClientId = rescheduleTarget.client.id || '';
      const targetDateStr = rescheduleTarget.originalDateStr;
      const serviceLogsRef = collection(db, 'service_logs');

      let docIdToSave = rescheduleTarget.log?.id || null;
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

      const logPayload: Omit<ServiceLog, 'id'> = {
        clientId: targetClientId,
        clientName: rescheduleTarget.client.name,
        originalDate: targetDateStr,
        status: 'cancelled',
        comments: rescheduleComments.trim() || (language === 'ar' ? 'تم حذف الزيارة من جدول المواعيد' : 'Visit deleted from schedule editor'),
        updatedAt: new Date().toISOString(),
      };

      if (docIdToSave && !docIdToSave.startsWith('synth_log_')) {
        await updateDoc(doc(db, 'service_logs', docIdToSave), logPayload as any);
      } else {
        await addDoc(serviceLogsRef, logPayload);
      }

      setRescheduleTarget(null);
      setShowRescheduleDeleteConfirm(false);
      showAppToast(language === 'ar' ? 'تم حذف الزيارة من جدول المواعيد بنجاح.' : 'Visit successfully deleted from schedule.', 'success');
    } catch (err) {
      console.error('Error deleting visit from schedule:', err);
      showAppToast('Failed to delete visit.', 'error');
    } finally {
      setIsSavingReschedule(false);
    }
  };

  // Save Custom Visit in Monthly Schedule Customizer
  const handleSaveCustomVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addCustomClientId || !addCustomDate) {
      showAppToast(language === 'ar' ? 'يرجى اختيار العميل وتحديد التاريخ.' : 'Please select a client and date.', 'warning');
      return;
    }
    setIsSavingCustomVisit(true);
    setCustomScheduleSuccess(null);

    try {
      const client = clients.find(c => c.id === addCustomClientId);
      const clientName = client?.name || 'Client';
      const serviceLogsRef = collection(db, 'service_logs');

      const logPayload: Omit<ServiceLog, 'id'> = {
        clientId: addCustomClientId,
        clientName: clientName,
        originalDate: addCustomDate,
        status: 'rescheduled',
        rescheduledDate: addCustomDate,
        timeIn: addCustomTimeIn,
        timeOut: addCustomTimeOut,
        comments: addCustomComments.trim() ? `[Custom Scheduled] ${addCustomComments.trim()}` : '[Custom Scheduled Visit]',
        updatedAt: new Date().toISOString(),
      };

      await addDoc(serviceLogsRef, logPayload);
      await handleSaveTimetableToCloud(true);
      setCustomScheduleSuccess(
        language === 'ar'
          ? `تم إضافة ونشر الموعد المخصص للعميل ${clientName} في تاريخ ${addCustomDate}!`
          : `Custom visit added & published for ${clientName} on ${addCustomDate}!`
      );
      setAddCustomComments('');
    } catch (err) {
      console.error('Error adding custom visit:', err);
      showAppToast('Failed to add custom visit to schedule.', 'error');
    } finally {
      setIsSavingCustomVisit(false);
    }
  };

  // Function to delete routing group schedule and auto-generated visits from database
  const handlePurgeAutoGeneratedSchedules = async () => {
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
        entityId: 'bulk_auto_generated',
        entityLabel: `Uncompleted Auto-Generated Schedules (${docsToDelete.length} records)`,
        changeSummary: `Purged ${docsToDelete.length} uncompleted auto-generated service schedules`,
        beforeSnapshot: {
          count: docsToDelete.length,
          ids: docsToDelete.slice(0, 20).map(d => d.id)
        }
      });
      if (!confirmed) {
        setIsDeletingAutoSchedules(false);
        return;
      }

      let deletedCount = 0;
      for (const docSnap of docsToDelete) {
        await deleteDoc(doc(db, 'service_logs', docSnap.id));
        deletedCount++;
      }

      await handleSaveTimetableToCloud(true);
      window.dispatchEvent(new Event('wingi_force_refresh'));

      setCustomScheduleSuccess(
        language === 'ar'
          ? `تم حذف جدول المسارات وإزالة عدد ${deletedCount} جدول وموعد غير مكتمل بنجاح!`
          : `Successfully purged ${deletedCount} uncompleted auto-generated schedules!`
      );
    } catch (err) {
      console.error('Error purging auto-generated schedules:', err);
      setCustomScheduleSuccess(
        language === 'ar' ? 'فشل حذف الجداول التلقائية.' : 'Failed to delete auto-generated schedules.'
      );
    } finally {
      setIsDeletingAutoSchedules(false);
    }
  };

  // Option 2 Handler: Client-Specific Whole-Month Schedule Generator
  const handleGenerateClientMonthlySchedule = async (e: React.FormEvent) => {
    e.preventDefault();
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
      const generatedDates: string[] = [];

      if (monthlyPattern === 'weekly') {
        for (let day = 1; day <= daysInMonth; day++) {
          const dateObj = new Date(year, monthIdx, day);
          const dayOfWeek = dateObj.getDay();
          if (monthlySelectedDaysOfWeek.includes(dayOfWeek)) {
            const formattedDate = `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            generatedDates.push(formattedDate);
          }
        }
      } else if (monthlyPattern === 'interval') {
        const interval = Math.max(1, monthlyIntervalDays);
        for (let day = 1; day <= daysInMonth; day += interval) {
          const formattedDate = `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          generatedDates.push(formattedDate);
        }
      } else if (monthlyPattern === 'specific_days') {
        const parsedDays = monthlySpecificDaysStr
          .split(',')
          .map(d => parseInt(d.trim(), 10))
          .filter(d => !isNaN(d) && d >= 1 && d <= daysInMonth);

        for (const day of parsedDays) {
          const formattedDate = `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
          generatedDates.push(formattedDate);
        }
      }

      if (generatedDates.length === 0) {
        showAppToast(language === 'ar' ? 'لم يتم إنتاج أي تواريخ مطابقة للشروط المحددة.' : 'No matching dates generated for the specified parameters.', 'warning');
        setIsSavingMonthlySchedule(false);
        return;
      }

      const client = clients.find(c => c.id === monthlyClientId);
      const clientName = client?.name || 'Client';
      const serviceLogsRef = collection(db, 'service_logs');

      for (const dateStr of generatedDates) {
        const logPayload: Omit<ServiceLog, 'id'> = {
          clientId: monthlyClientId,
          clientName: clientName,
          originalDate: dateStr,
          status: 'rescheduled',
          rescheduledDate: dateStr,
          timeIn: monthlyTimeIn,
          timeOut: monthlyTimeOut,
          comments: monthlyComments.trim() 
            ? `[Monthly Auto-Schedule] ${monthlyComments.trim()}` 
            : `[Monthly Scheduled Visit]`,
          updatedAt: new Date().toISOString(),
        };
        await addDoc(serviceLogsRef, logPayload);
      }

      await handleSaveTimetableToCloud(true);

      setCustomScheduleSuccess(
        language === 'ar'
          ? `تم إنشاء وجدولة ونشر ${generatedDates.length} موعد للعميل ${clientName} لشهر ${monthlyTargetMonth} بنجاح!`
          : `Successfully generated, scheduled & published ${generatedDates.length} visits for ${clientName} for ${monthlyTargetMonth}!`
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
    <div id="calendar-schedule-card" className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
      {/* Tab Navigation - Fully Visible Horizontal List Menu */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between border-b border-slate-100 -mx-6 px-6 pb-4 mb-6 gap-3">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('schedule')}
            className={`flex items-center gap-2 px-3.5 py-2 text-xs font-black uppercase tracking-wider rounded-xl transition-all cursor-pointer border ${
              activeTab === 'schedule'
                ? 'bg-blue-600 text-white border-blue-600 shadow-md'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>{language === 'ar' ? 'جدول المواعيد المتوقعة' : 'Schedule Forecast'}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('editor')}
            className={`flex items-center gap-2 px-3.5 py-2 text-xs font-black uppercase tracking-wider rounded-xl transition-all cursor-pointer border ${
              activeTab === 'editor'
                ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <Grid className="w-3.5 h-3.5 text-indigo-300" />
            <span>{language === 'ar' ? 'محرر التقويم' : 'Schedule Editor'}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('logs')}
            className={`flex items-center gap-2 px-3.5 py-2 text-xs font-black uppercase tracking-wider rounded-xl transition-all cursor-pointer border ${
              activeTab === 'logs'
                ? 'bg-blue-600 text-white border-blue-600 shadow-md'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5" />
            <span>{language === 'ar' ? 'سجل الزيارات والعمليات' : 'Visit History & Logs'}</span>
            {combinedServiceLogs.length > 0 && (
              <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded-full ${activeTab === 'logs' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'}`}>
                {combinedServiceLogs.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('briefLogs')}
            className={`flex items-center gap-2 px-3.5 py-2 text-xs font-black uppercase tracking-wider rounded-xl transition-all cursor-pointer border ${
              activeTab === 'briefLogs'
                ? 'bg-blue-600 text-white border-blue-600 shadow-md'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{language === 'ar' ? 'موجز السجلات' : 'Brief Logs'}</span>
          </button>
        </div>

        {userRole !== 'accountant' && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowMunicipalLogBookModal(true)}
              className="flex items-center gap-1.5 px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[10px] font-black uppercase tracking-wider transition shadow-sm cursor-pointer border border-emerald-400"
              title={language === 'ar' ? 'طباعة سجل صيانة ومتابعة مصائد الدهون المعتمد لدى بلدية مدينة العين' : 'Print official Al Ain Municipality Grease Trap Log Book'}
            >
              <FileText className="w-3.5 h-3.5 text-emerald-200" />
              <span>{language === 'ar' ? 'سجل بلدية العين (Log Book)' : 'Municipal Log Book'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowTemplateStudioModal(true)}
              className="flex items-center gap-1.5 px-3.5 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-[10px] font-black uppercase tracking-wider transition shadow-sm cursor-pointer"
              title="Open Invoice & Contract Template Studio in separate window"
            >
              <Sparkles className="w-3.5 h-3.5 text-purple-200" />
              <span>{language === 'ar' ? 'أستوديو القوالب' : 'Template Studio'}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('editor')}
              className="flex items-center gap-1.5 px-3.5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[10px] font-black uppercase tracking-wider transition shadow-sm cursor-pointer"
              title="Open dedicated Schedule Editor Window"
            >
              <Grid className="w-3.5 h-3.5 text-indigo-100" />
              <span>{language === 'ar' ? 'تخصيص الجدول' : 'Customize'}</span>
            </button>
            <button
              type="button"
              onClick={handleAddNewLogClick}
              className="flex items-center gap-1.5 px-4 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white rounded-xl text-[11px] font-black uppercase tracking-wider transition shadow-md cursor-pointer border border-blue-400"
            >
              <Plus className="w-4 h-4 stroke-[3px]" />
              <span>{language === 'ar' ? '+ إضافة سجل جديد' : '+ Add New Log'}</span>
            </button>
          </div>
        )}
      </div>

      {activeTab === 'schedule' ? (
        <>
          {/* Header and Filter Controls */}
          <div className="flex flex-col gap-4 mb-6 pb-4 border-b border-slate-100">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-blue-50 text-blue-600 rounded-xl">
                  <Calendar className="w-4 h-4 shrink-0 text-blue-600" />
                </div>
                <div>
                  <h3 id="schedule-header" className="text-xs font-bold uppercase tracking-widest text-[#2563eb] font-sans">
                    {getHeaderTitle()}
                  </h3>
                  <p className="text-[10px] text-slate-400 font-medium font-mono uppercase mt-0.5">
                    {language === 'ar' ? 'التخطيط اللوجستي للعمليات' : 'Logistics Planning'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[9px] font-bold text-slate-500 bg-slate-100 border border-slate-200 px-2.5 py-0.5 rounded-full select-none uppercase tracking-wider font-mono">
                  {filteredCleans.length} {language === 'ar' ? 'خدمة جدولة' : 'Services'}
                </span>
                <span className="text-[9px] font-bold text-indigo-600 bg-indigo-50 border border-indigo-100 px-2.5 py-0.5 rounded-full select-none uppercase tracking-wider font-mono">
                  {language === 'ar' ? 'اضغط للتسجيل والمطابقة' : 'Click To Log'}
                </span>
              </div>
            </div>

            {/* Filter Quick-Buttons Grid */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setScheduleFilter('today')}
                className={`px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider rounded-xl transition cursor-pointer ${
                  scheduleFilter === 'today'
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-200'
                    : 'bg-slate-50 text-slate-600 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                {language === 'ar' ? 'اليوم' : "Today's"}
              </button>
              <button
                type="button"
                onClick={() => setScheduleFilter('tomorrow')}
                className={`px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider rounded-xl transition cursor-pointer ${
                  scheduleFilter === 'tomorrow'
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-200'
                    : 'bg-slate-50 text-slate-600 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                {language === 'ar' ? 'الغد' : "Tomorrow's"}
              </button>
              <button
                type="button"
                onClick={() => setScheduleFilter('weekly')}
                className={`px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider rounded-xl transition cursor-pointer ${
                  scheduleFilter === 'weekly'
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-200'
                    : 'bg-slate-50 text-slate-600 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                {language === 'ar' ? 'الأسبوعي' : 'Weekly'}
              </button>
              <button
                type="button"
                onClick={() => setScheduleFilter('monthly')}
                className={`px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider rounded-xl transition cursor-pointer ${
                  scheduleFilter === 'monthly'
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-200'
                    : 'bg-slate-50 text-slate-600 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                {language === 'ar' ? 'الشهري' : 'Monthly'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setScheduleFilter('all');
                  setCustomFilterDate('');
                }}
                className={`px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider rounded-xl transition cursor-pointer ${
                  scheduleFilter === 'all'
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-200'
                    : 'bg-slate-50 text-slate-600 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                {language === 'ar' ? 'توقعات الـ 30 يوماً' : '30-Day Forecast'}
              </button>

              {/* Date Picker Filter with visual prompt */}
              <div className="flex items-center gap-1.5 ml-auto sm:ml-0 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl px-2.5 py-1.5 transition">
                <span className="text-[9px] font-extrabold uppercase tracking-widest text-slate-400 font-mono">
                  {language === 'ar' ? 'التاريخ:' : 'Date:'}
                </span>
                <input
                  type="date"
                  value={customFilterDate}
                  onChange={(e) => {
                    const selectedVal = e.target.value;
                    setCustomFilterDate(selectedVal);
                    if (selectedVal) {
                      setScheduleFilter('date');
                    }
                  }}
                  className="bg-transparent border-none text-[10px] font-bold font-mono text-slate-700 focus:outline-none cursor-pointer"
                />
                {scheduleFilter === 'date' && (
                  <button
                    type="button"
                    onClick={() => {
                      setScheduleFilter('all');
                      setCustomFilterDate('');
                    }}
                    className="text-slate-400 hover:text-rose-500 p-0.5 cursor-pointer transition"
                    title={language === 'ar' ? 'مسح التصفية بالتاريخ' : 'Clear date filter'}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Status Outcome Filter Row: Done, Left/Pending, Rescheduled, Cancelled */}
            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mr-1 font-mono">
                {language === 'ar' ? 'حالة التنفيذ:' : 'Status Filter:'}
              </span>
              <button
                type="button"
                onClick={() => setScheduleStatusFilter('all')}
                className={`px-2.5 py-1 text-[10px] font-bold rounded-lg transition cursor-pointer flex items-center gap-1.5 ${
                  scheduleStatusFilter === 'all'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
                }`}
              >
                <span>{language === 'ar' ? 'الكل' : 'All'}</span>
                <span className={`px-1.5 py-0.2 rounded-full text-[9px] font-mono font-black ${
                  scheduleStatusFilter === 'all' ? 'bg-slate-700 text-white' : 'bg-slate-200 text-slate-700'
                }`}>
                  {scheduleStatusCounts.all}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setScheduleStatusFilter('completed')}
                className={`px-2.5 py-1 text-[10px] font-bold rounded-lg transition cursor-pointer flex items-center gap-1.5 ${
                  scheduleStatusFilter === 'completed'
                    ? 'bg-emerald-600 text-white shadow-xs shadow-emerald-200'
                    : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200'
                }`}
              >
                <span>{language === 'ar' ? '✅ ما تم إنجازه' : '✅ Done'}</span>
                <span className={`px-1.5 py-0.2 rounded-full text-[9px] font-mono font-black ${
                  scheduleStatusFilter === 'completed' ? 'bg-emerald-700 text-white' : 'bg-emerald-200 text-emerald-800'
                }`}>
                  {scheduleStatusCounts.completed}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setScheduleStatusFilter('pending')}
                className={`px-2.5 py-1 text-[10px] font-bold rounded-lg transition cursor-pointer flex items-center gap-1.5 ${
                  scheduleStatusFilter === 'pending'
                    ? 'bg-amber-600 text-white shadow-xs shadow-amber-200'
                    : 'bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200'
                }`}
              >
                <span>{language === 'ar' ? '⏳ المتبقي' : "⏳ What's Left"}</span>
                <span className={`px-1.5 py-0.2 rounded-full text-[9px] font-mono font-black ${
                  scheduleStatusFilter === 'pending' ? 'bg-amber-700 text-white' : 'bg-amber-200 text-amber-800'
                }`}>
                  {scheduleStatusCounts.pending}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setScheduleStatusFilter('rescheduled')}
                className={`px-2.5 py-1 text-[10px] font-bold rounded-lg transition cursor-pointer flex items-center gap-1.5 ${
                  scheduleStatusFilter === 'rescheduled'
                    ? 'bg-purple-600 text-white shadow-xs shadow-purple-200'
                    : 'bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200'
                }`}
              >
                <span>{language === 'ar' ? '🔄 معاد جدولتها' : '🔄 Rescheduled'}</span>
                <span className={`px-1.5 py-0.2 rounded-full text-[9px] font-mono font-black ${
                  scheduleStatusFilter === 'rescheduled' ? 'bg-purple-700 text-white' : 'bg-purple-200 text-purple-800'
                }`}>
                  {scheduleStatusCounts.rescheduled}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setScheduleStatusFilter('cancelled')}
                className={`px-2.5 py-1 text-[10px] font-bold rounded-lg transition cursor-pointer flex items-center gap-1.5 ${
                  scheduleStatusFilter === 'cancelled'
                    ? 'bg-rose-600 text-white shadow-xs shadow-rose-200'
                    : 'bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200'
                }`}
              >
                <span>{language === 'ar' ? '❌ الملغاة' : '❌ Cancelled'}</span>
                <span className={`px-1.5 py-0.2 rounded-full text-[9px] font-mono font-black ${
                  scheduleStatusFilter === 'cancelled' ? 'bg-rose-700 text-white' : 'bg-rose-200 text-rose-800'
                }`}>
                  {scheduleStatusCounts.cancelled}
                </span>
              </button>
            </div>
          </div>

          {/* Route Fuel/Time Savings Alert Box */}
          {filteredCleans.length > 1 && (
            <div className="mb-4 p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-3 animate-fade-in shadow-sm">
              <div className="p-1.5 bg-emerald-500 text-white rounded-lg shrink-0">
                <Route className="w-4 h-4 text-emerald-100" />
              </div>
              <div className="flex-1">
                <h5 className="text-xs font-bold text-emerald-900 flex items-center gap-1.5 uppercase tracking-wider">
                  {language === 'ar' ? 'مسار تقليل استهلاك الوقود الأنسب نشط' : 'Optimal Fuel-Saving Route Active'}
                  <span className="text-[9px] bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded-md font-mono border border-emerald-200">
                    {language === 'ar' ? 'تلقائي ١٠٠٪' : '100% Automatic'}
                  </span>
                </h5>
                <p className="text-[10px] text-emerald-700/90 leading-relaxed font-medium mt-1">
                  {language === 'ar'
                    ? 'تم تنظيم مواعيد التنظيف اليومية تلقائياً في أقصر تسلسل بدءاً من مستودع العين الصناعية لتقليل زمن التنقل واستهلاك الوقود.'
                    : 'Your daily cleanings have been automatically structured into the absolute shortest sequence starting from your Al Ain Sanaiya Depot. This layout cuts transit time and limits fuel costs by routing from closest to furthest client systematically.'}
                </p>
              </div>
            </div>
          )}

          {filteredCleans.length === 0 ? (
            <div className="text-center py-16 text-slate-400 border border-dashed border-slate-200 rounded-2xl bg-slate-50/50">
              <Calendar className="w-9 h-9 text-slate-300 mx-auto mb-2" />
              <p className="text-xs font-bold uppercase tracking-widest text-slate-500">
                {language === 'ar' ? (
                  scheduleFilter === 'today' ? "لا توجد عمليات تنظيف مجدولة اليوم" :
                  scheduleFilter === 'tomorrow' ? "لا توجد عمليات تنظيف مجدولة غداً" :
                  scheduleFilter === 'date' ? `لا توجد عمليات تنظيف مجدولة بتاريخ ${customFilterDate}` :
                  scheduleFilter === 'weekly' ? "لا توجد عمليات تنظيف مجدولة هذا الأسبوع" :
                  scheduleFilter === 'monthly' ? "لا توجد عمليات تنظيف مجدولة هذا الشهر" :
                  "لا توجد عمليات تنظيف نشطة مجدولة"
                ) : (
                  scheduleFilter === 'today' ? "No cleanings scheduled for today" :
                  scheduleFilter === 'tomorrow' ? "No cleanings scheduled for tomorrow" :
                  scheduleFilter === 'date' ? `No cleanings scheduled for ${customFilterDate}` :
                  scheduleFilter === 'weekly' ? "No cleanings scheduled for this week" :
                  scheduleFilter === 'monthly' ? "No cleanings scheduled for this month" :
                  "No active cleanings scheduled"
                )}
              </p>
              <p className="text-[10px] mt-1 text-slate-400 font-medium max-w-xs mx-auto">
                {language === 'ar' ? 'تحقق من حالة اشتراكات العملاء أو أضف سجل إعادة جدولة لضبط الخدمات.' : 'Check client subscription status or add a rescheduling log to set services.'}
              </p>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
              {filteredCleans.map((scheduled, index) => {
                const isToday = scheduled.date.toDateString() === today.toDateString();
                
                return (
                  <div
                    key={`${scheduled.id}-${index}`}
                    onClick={() => handleItemClick(scheduled)}
                    className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition hover:bg-slate-50 cursor-pointer ${
                      scheduled.status === 'done' ? 'border-green-300 bg-green-50/15' :
                      scheduled.status === 'cancelled' ? 'border-rose-200 bg-rose-50/10 opacity-75' :
                      scheduled.status === 'rescheduled' ? 'border-indigo-300 bg-indigo-50/10' :
                      scheduled.isOffDay ? 'border-amber-300 bg-amber-50/10' :
                      isToday ? 'border-blue-500 bg-blue-50/20 ring-1 ring-blue-500' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex items-start sm:items-center gap-3">
                      {/* Calendar Badge */}
                      <button
                        type="button"
                        onClick={() => setFullScreenDayDate(scheduled.currentDateStr)}
                        className={`p-2 rounded-xl text-center flex flex-col justify-center min-w-[58px] border shrink-0 transition hover:scale-105 hover:shadow-md cursor-pointer ${
                          scheduled.status === 'done' ? 'bg-green-600 text-white border-green-600' :
                          scheduled.status === 'cancelled' ? 'bg-rose-500 text-white border-rose-500' :
                          scheduled.status === 'rescheduled' ? 'bg-indigo-600 text-white border-indigo-600' :
                          scheduled.isOffDay ? 'bg-amber-555 text-white border-amber-555' :
                          isToday ? 'bg-blue-600 text-white border-blue-600' : 'bg-slate-50 hover:bg-indigo-50 text-slate-700 hover:text-indigo-900 border-slate-300 hover:border-indigo-300'
                        }`}
                        title={language === 'ar' ? `فتح صفحة ملء الشاشة لليوم (${scheduled.currentDateStr})` : `Open full screen page view for ${scheduled.currentDateStr}`}
                      >
                        <span className="text-[9px] font-bold uppercase tracking-widest block leading-none">
                          {scheduled.date.toLocaleDateString('en-US', { weekday: 'short' })}
                        </span>
                        <span className="text-sm font-bold tracking-tight block mt-0.5 leading-none font-mono">
                          {scheduled.date.getDate()}
                        </span>
                        <span className="text-[8px] block uppercase mt-0.5 tracking-wider font-extrabold opacity-90 leading-none">
                          {scheduled.date.toLocaleDateString('en-US', { month: 'short' })}
                        </span>
                      </button>
     
                      <div>
                        <h4 className="font-bold text-slate-800 text-xs flex flex-wrap items-center gap-1.5 uppercase tracking-wider">
                          {(language === 'ar' && scheduled.client.nameAr) ? scheduled.client.nameAr : scheduled.client.name}
                          {scheduled.client.nameAr && language !== 'ar' && (
                            <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200/60 font-sans">
                              {scheduled.client.nameAr}
                            </span>
                          )}
                          {scheduled.client.branchName && (
                            <span className="text-slate-500 text-[9px] lowercase font-semibold bg-slate-50 border border-slate-200 px-1.5 py-0.5 rounded ml-1 tracking-normal font-sans capitalize">
                              {language === 'ar' ? `الفرع: ${scheduled.client.branchName}` : `Branch: ${scheduled.client.branchName}`}
                            </span>
                          )}
                          {scheduled.status === 'done' && <CheckCircle className="w-3.5 h-3.5 text-green-600 shrink-0" />}
                          {scheduled.status === 'cancelled' && <XCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />}
                          {scheduled.status === 'rescheduled' && <RefreshCw className="w-3.5 h-3.5 text-indigo-500 shrink-0" />}
                          {(scheduled.log as any)?.isOfflinePending && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[8px] font-black uppercase tracking-wider bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap">
                              <AlertTriangle className="w-2.5 h-2.5 text-amber-500 shrink-0" />
                              {language === 'ar' ? 'مزامنة معلقة' : 'Pending Sync'}
                            </span>
                          )}
                        </h4>
     
                        <div className="flex flex-col gap-0.5 mt-1">
                          {scheduled.isOffDay ? (
                            <span className="text-[10px] text-amber-600 font-bold tracking-wider flex items-center gap-1">
                              <CalendarOff className="w-3 h-3 text-amber-500 shrink-0" />
                              {scheduled.offDayReason || (language === 'ar' ? 'عطلة رسمية للشركة' : 'Company Off Day')}
                            </span>
                          ) : scheduled.status === 'rescheduled' ? (
                            <p className="text-[10px] text-indigo-600 font-semibold">
                              {language === 'ar' ? 'تمت إعادة الجدولة من' : 'Rescheduled from'} <span className="font-mono">{scheduled.originalDateStr}</span>
                            </p>
                          ) : (
                            <p className="text-[10px] text-slate-400 font-medium">
                              {language === 'ar' ? 'الخطة الأصلية:' : 'Original plan:'} <span className="font-mono">{scheduled.originalDateStr}</span>
                            </p>
                          )}
    
                          {/* Same-day Optimized Routing Route Stop indicator */}
                          {(() => {
                            const sameDayCleans = filteredCleans.filter(c => c.currentDateStr === scheduled.currentDateStr);
                            if (sameDayCleans.length > 1) {
                              const stopIdx = sameDayCleans.findIndex(c => c.id === scheduled.id) + 1;
                              return (
                                <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                                  <span className="text-[9px] bg-indigo-600 text-white font-mono px-2 py-0.5 rounded-md font-black uppercase tracking-wider flex items-center gap-1 shadow-sm">
                                    <Route className="w-3 h-3 text-indigo-200" />
                                    Stop #{stopIdx}
                                  </span>
                                  <span className="text-[9px] text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-100">
                                    Eco Route Active
                                  </span>
                                </div>
                              );
                            }
                            return null;
                          })()}
                        </div>
                      </div>
                    </div>
     
                    {/* Right side Badge, prices, and Reschedule action */}
                    <div className="flex flex-col sm:items-end gap-1.5 pl-12 sm:pl-0 shrink-0">
                      <div className="flex items-center gap-1.5">
                        <span className={`text-[9px] font-extrabold tracking-widest uppercase px-2 py-0.5 border rounded-md select-none ${getServiceColor(scheduled.client.serviceType)}`}>
                          {getServiceLabel(scheduled.client.serviceType)}
                        </span>
                        {userRole !== 'accountant' && (
                          <button
                            type="button"
                            onClick={(e) => handleOpenQuickReschedule(scheduled, e)}
                            className="p-1 px-1.5 bg-slate-100 hover:bg-indigo-50 hover:text-indigo-600 text-slate-500 rounded-lg text-[9px] font-extrabold uppercase border border-slate-200 hover:border-indigo-200 transition cursor-pointer flex items-center gap-1"
                            title="Move or reschedule this visit"
                          >
                            <RefreshCw className="w-2.5 h-2.5 text-indigo-500" />
                            <span>{language === 'ar' ? 'تعديل التاريخ' : 'Move Date'}</span>
                          </button>
                        )}
                      </div>
                      {canViewFinancials(userRole) && (
                        <span className="text-[11px] font-bold text-slate-600 font-mono">
                          د.إ {scheduled.client.pricePerClean}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : activeTab === 'editor' ? (
        <div className="space-y-6 animate-fade-in">
          {/* Header & Back Navigation Banner */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between bg-gradient-to-r from-indigo-900 via-indigo-800 to-slate-900 p-5 rounded-2xl text-white shadow-md gap-4">
            <div className="flex items-center gap-3">
              <div className="p-3 bg-white/10 backdrop-blur-xs rounded-2xl border border-white/20">
                <Grid className="w-6 h-6 text-indigo-300" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base sm:text-lg font-extrabold uppercase tracking-wide">
                    {language === 'ar' ? 'نافذة محرر التقويم والجدول الشهري' : 'Interactive Monthly Schedule Editor Window'}
                  </h3>
                  <span className="text-[9px] bg-indigo-500/30 border border-indigo-400/40 text-indigo-200 font-mono font-bold px-2 py-0.5 rounded-full uppercase">
                    {language === 'ar' ? 'مستقلة' : 'Dedicated Window'}
                  </span>
                </div>
                <p className="text-xs text-indigo-200/80 font-medium mt-0.5">
                  {language === 'ar'
                    ? 'تعديل وملاءمة مواعيد الزيارات الشهرية وإضافة زيارات مخصصة مع إمكانية السحب والتغيير المباشر'
                    : 'Customize, edit, and tailor client visit dates directly on the full interactive calendar grid'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('schedule')}
              className="flex items-center gap-2 px-4 py-2.5 bg-white/15 hover:bg-white/25 border border-white/30 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition cursor-pointer shrink-0 self-start sm:self-auto shadow-sm"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>{language === 'ar' ? 'العودة لجدول المواعيد' : 'Back to Schedule Forecast'}</span>
            </button>
          </div>

          {/* Month & Filter Controls Toolbar */}
          <div className="bg-slate-50 border border-slate-200 p-4 rounded-2xl space-y-3">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              {/* Month Navigator with Arrows */}
              <div className="flex items-center gap-2 bg-white border border-slate-200 p-1.5 rounded-xl shadow-2xs">
                <button
                  type="button"
                  onClick={handlePrevCustomizerMonth}
                  className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-600 transition cursor-pointer"
                  title="Previous Month"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <input
                  type="month"
                  value={customizerMonth}
                  onChange={(e) => setCustomizerMonth(e.target.value)}
                  className="px-2 py-1 bg-transparent text-xs font-black font-mono text-indigo-900 text-center focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleNextCustomizerMonth}
                  className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-600 transition cursor-pointer"
                  title="Next Month"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              {/* View Mode Switcher */}
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div className="flex items-center bg-slate-200/80 p-1 rounded-xl gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setCustomizerViewMode('grid')}
                    className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[10px] font-black uppercase transition cursor-pointer ${
                      customizerViewMode === 'grid'
                        ? 'bg-indigo-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Grid className="w-3.5 h-3.5" />
                    <span>{language === 'ar' ? 'عرض التقويم الشهري' : 'Calendar Grid'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomizerViewMode('list')}
                    className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[10px] font-black uppercase transition cursor-pointer ${
                      customizerViewMode === 'list'
                        ? 'bg-indigo-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <List className="w-3.5 h-3.5" />
                    <span>{language === 'ar' ? 'عرض القائمة' : 'List View'}</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200/60">
              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  {language === 'ar' ? 'تصفية حسب العميل:' : 'Filter Client:'}
                </label>
                <select
                  value={customizerClientId}
                  onChange={(e) => setCustomizerClientId(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="all">{language === 'ar' ? 'جميع العملاء (الكل)' : 'All Clients'}</option>
                  {clients.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.branchName ? `(${c.branchName})` : ''} - {c.id}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                  {language === 'ar' ? 'بحث بالاسم / المعرف / الفرع:' : 'Search Name / ID / Branch:'}
                </label>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                  <input
                    type="text"
                    placeholder={language === 'ar' ? 'ابحث هنا...' : 'Search clients...'}
                    value={customizerSearch}
                    onChange={(e) => setCustomizerSearch(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* ➕ Schedule Maker Toolbar & Drawer */}
          <div className="bg-indigo-50/70 border border-indigo-200 rounded-2xl p-4 space-y-4 shadow-2xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-indigo-200 pb-3 gap-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-indigo-600" />
                <h4 className="text-xs font-black uppercase tracking-wider text-indigo-950">
                  {language === 'ar' ? 'أدوات صناعة وجدولة المواعيد' : 'Calendar Schedule Maker Studio'}
                </h4>
              </div>

              {/* Mode Switcher Buttons */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap items-center gap-2 w-full shrink-0 pt-2 sm:pt-0">
                <div className="grid grid-cols-2 bg-indigo-100/90 p-1 rounded-xl gap-1">
                  <button
                    type="button"
                    onClick={() => setScheduleMakerMode('single')}
                    className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-[10px] font-black uppercase transition cursor-pointer ${
                      scheduleMakerMode === 'single'
                        ? 'bg-indigo-600 text-white shadow-2xs'
                        : 'text-indigo-800 hover:bg-indigo-200/60'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{language === 'ar' ? 'زيارة واحدة' : 'Single Visit'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setScheduleMakerMode('client_monthly')}
                    className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-[10px] font-black uppercase transition cursor-pointer ${
                      scheduleMakerMode === 'client_monthly'
                        ? 'bg-indigo-600 text-white shadow-2xs'
                        : 'text-indigo-800 hover:bg-indigo-200/60'
                    }`}
                  >
                    <Calendar className="w-3.5 h-3.5" />
                    <span>{language === 'ar' ? 'جدولة شهرية' : 'Client Monthly'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={handlePurgeAutoGeneratedSchedules}
                    disabled={isDeletingAutoSchedules}
                    className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-[10px] font-black uppercase transition cursor-pointer bg-rose-600 hover:bg-rose-700 text-white shadow-xs"
                    title="Delete routing group schedule and all auto-generated visits"
                  >
                    {isDeletingAutoSchedules ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                    <span>{language === 'ar' ? 'حذف التلقائية' : 'Auto Schedules'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDeleteAllSchedules}
                    disabled={isDeletingAutoSchedules}
                    className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-[10px] font-black uppercase transition cursor-pointer bg-amber-600 hover:bg-amber-700 text-white shadow-xs"
                    title="Delete all schedules permanently from system"
                  >
                    {isDeletingAutoSchedules ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                    <span>{language === 'ar' ? 'حذف الكل' : 'Delete All'}</span>
                  </button>
                </div>
              </div>
            </div>

            {customScheduleSuccess && (
              <div className="p-3 bg-emerald-100 border border-emerald-300 text-emerald-900 text-xs font-bold rounded-xl flex items-center justify-between animate-fade-in">
                <span>{customScheduleSuccess}</span>
                <button type="button" onClick={() => setCustomScheduleSuccess(null)} className="text-emerald-700">
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* MODE 1: SINGLE VISIT */}
            {scheduleMakerMode === 'single' && (
              <form onSubmit={handleSaveCustomVisit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end animate-fade-in">
                <div className="lg:col-span-2">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-indigo-950 mb-1">
                    {language === 'ar' ? 'اختر العميل:' : 'Select Client:'}
                  </label>
                  <select
                    required
                    value={addCustomClientId}
                    onChange={(e) => setAddCustomClientId(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-indigo-200 rounded-xl text-xs font-bold text-slate-800"
                  >
                    <option value="">{language === 'ar' ? '-- اختر عميل --' : '-- Select Client --'}</option>
                    {clients.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.branchName ? `(${c.branchName})` : ''} - {c.id}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-indigo-950 mb-1">
                    {language === 'ar' ? 'تاريخ الزيارة:' : 'Visit Date:'}
                  </label>
                  <input
                    type="date"
                    required
                    value={addCustomDate}
                    onChange={(e) => setAddCustomDate(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-indigo-200 rounded-xl text-xs font-mono font-bold text-indigo-900"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-indigo-950 mb-1">
                    {language === 'ar' ? 'الوقت المتوقع:' : 'Target Time:'}
                  </label>
                  <div className="flex items-center gap-1">
                    <input
                      type="time"
                      value={addCustomTimeIn}
                      onChange={(e) => setAddCustomTimeIn(e.target.value)}
                      className="w-1/2 px-2 py-2 bg-white border border-indigo-200 rounded-xl text-[10px] font-mono font-bold"
                    />
                    <input
                      type="time"
                      value={addCustomTimeOut}
                      onChange={(e) => setAddCustomTimeOut(e.target.value)}
                      className="w-1/2 px-2 py-2 bg-white border border-indigo-200 rounded-xl text-[10px] font-mono font-bold"
                    />
                  </div>
                </div>

                <div>
                  <button
                    type="submit"
                    disabled={isSavingCustomVisit}
                    className="w-full py-2 px-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[10px] font-extrabold uppercase tracking-wider transition shadow-sm cursor-pointer flex items-center justify-center gap-1"
                  >
                    {isSavingCustomVisit ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                    <span>{language === 'ar' ? 'إضافة للجدول' : 'Add to Schedule'}</span>
                  </button>
                </div>
              </form>
            )}

            {/* MODE 3: CLIENT MONTHLY SCHEDULE GENERATOR */}
            {scheduleMakerMode === 'client_monthly' && (
              <form onSubmit={handleGenerateClientMonthlySchedule} className="space-y-4 animate-fade-in">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                  {/* Select Client & Month */}
                  <div className="md:col-span-6 bg-white p-3.5 rounded-xl border border-indigo-200 space-y-3">
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-indigo-950 mb-1">
                        {language === 'ar' ? '1. اختر العميل:' : '1. Select Client:'}
                      </label>
                      <select
                        required
                        value={monthlyClientId}
                        onChange={(e) => setMonthlyClientId(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                      >
                        <option value="">{language === 'ar' ? '-- اختر عميل محدد --' : '-- Select Specific Client --'}</option>
                        {clients.map(c => (
                          <option key={c.id} value={c.id}>
                            {c.name} {c.branchName ? `(${c.branchName})` : ''} - {c.id}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-indigo-950 mb-1">
                        {language === 'ar' ? '2. الشهر المستهدف:' : '2. Target Month:'}
                      </label>
                      <input
                        type="month"
                        required
                        value={monthlyTargetMonth}
                        onChange={(e) => setMonthlyTargetMonth(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-indigo-900"
                      />
                    </div>
                  </div>

                  {/* Pattern Configuration */}
                  <div className="md:col-span-6 bg-white p-3.5 rounded-xl border border-indigo-200 space-y-3">
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-indigo-950 mb-1">
                      {language === 'ar' ? '3. نمط التكرار الشهري:' : '3. Monthly Frequency Pattern:'}
                    </label>

                    <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-xl">
                      <button
                        type="button"
                        onClick={() => setMonthlyPattern('weekly')}
                        className={`py-1.5 rounded-lg text-[9px] font-black uppercase transition cursor-pointer ${
                          monthlyPattern === 'weekly' ? 'bg-indigo-600 text-white' : 'text-slate-600'
                        }`}
                      >
                        {language === 'ar' ? 'أيام أسبوعية' : 'Days of Week'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setMonthlyPattern('interval')}
                        className={`py-1.5 rounded-lg text-[9px] font-black uppercase transition cursor-pointer ${
                          monthlyPattern === 'interval' ? 'bg-indigo-600 text-white' : 'text-slate-600'
                        }`}
                      >
                        {language === 'ar' ? 'تكرار بأيام' : 'Interval Days'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setMonthlyPattern('specific_days')}
                        className={`py-1.5 rounded-lg text-[9px] font-black uppercase transition cursor-pointer ${
                          monthlyPattern === 'specific_days' ? 'bg-indigo-600 text-white' : 'text-slate-600'
                        }`}
                      >
                        {language === 'ar' ? 'أيام محددة' : 'Specific Dates'}
                      </button>
                    </div>

                    {/* Pattern UI Details */}
                    {monthlyPattern === 'weekly' && (
                      <div className="space-y-1.5">
                        <span className="text-[10px] font-bold text-slate-500">Select days of week:</span>
                        <div className="flex flex-wrap gap-1">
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
                                className={`px-2.5 py-1 rounded-md text-[10px] font-mono font-black transition cursor-pointer ${
                                  isSelected ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                }`}
                              >
                                {d.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {monthlyPattern === 'interval' && (
                      <div className="space-y-1">
                        <span className="text-[10px] font-bold text-slate-500">Every N days in month:</span>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min="1"
                            max="30"
                            value={monthlyIntervalDays}
                            onChange={(e) => setMonthlyIntervalDays(parseInt(e.target.value, 10) || 1)}
                            className="w-24 px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono font-bold"
                          />
                          <span className="text-[11px] text-slate-500">days (e.g., 7, 10, 14 days)</span>
                        </div>
                      </div>
                    )}

                    {monthlyPattern === 'specific_days' && (
                      <div className="space-y-1">
                        <span className="text-[10px] font-bold text-slate-500">Enter comma-separated days of month:</span>
                        <input
                          type="text"
                          placeholder="e.g. 1, 10, 20, 30"
                          value={monthlySpecificDaysStr}
                          onChange={(e) => setMonthlySpecificDaysStr(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono font-bold"
                        />
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 border-t border-indigo-200">
                  <div className="flex items-center gap-2 w-full sm:w-1/2">
                    <input
                      type="time"
                      value={monthlyTimeIn}
                      onChange={(e) => setMonthlyTimeIn(e.target.value)}
                      className="w-1/2 px-2 py-1.5 bg-white border border-indigo-200 rounded-xl text-xs font-mono font-bold"
                    />
                    <input
                      type="time"
                      value={monthlyTimeOut}
                      onChange={(e) => setMonthlyTimeOut(e.target.value)}
                      className="w-1/2 px-2 py-1.5 bg-white border border-indigo-200 rounded-xl text-xs font-mono font-bold"
                    />
                  </div>

                  <div className="flex flex-col sm:flex-row items-center gap-2 w-full">
                    <button
                      type="submit"
                      disabled={isSavingMonthlySchedule}
                      className="w-full sm:w-1/2 py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-extrabold uppercase tracking-wider transition cursor-pointer flex items-center justify-center gap-2 shadow-sm"
                    >
                      {isSavingMonthlySchedule ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Calendar className="w-4 h-4" />}
                      <span>{language === 'ar' ? 'توليد وجدولة الشهر بالكامل' : 'Generate Full Month Schedule'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSaveTimetableToCloud()}
                      disabled={isSavingTimetableGlobal}
                      className="w-full sm:w-1/2 py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold uppercase tracking-wider transition cursor-pointer flex items-center justify-center gap-2 shadow-sm"
                      title={language === 'ar' ? 'حفظ ونشر جدول المواعيد لجميع أجهزة الفنيين' : 'Save and broadcast timetable to all technicians'}
                    >
                      {isSavingTimetableGlobal ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                      <span>{language === 'ar' ? 'حفظ ونشر جدول المواعيد' : 'Save & Publish Timetable'}</span>
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>

          {/* CALENDAR GRID VIEW */}
          {customizerViewMode === 'grid' && (
            <div id="printable-calendar-container" className="space-y-3 bg-white p-4 rounded-2xl shadow-xs">
              <style>{`
                @media print {
                  body * {
                    visibility: hidden;
                  }
                  #printable-calendar-container, #printable-calendar-container * {
                    visibility: visible;
                  }
                  #printable-calendar-container {
                    position: absolute;
                    left: 0;
                    top: 0;
                    width: 100%;
                    max-width: 100% !important;
                    margin: 0 !important;
                    padding: 1rem !important;
                    border: none !important;
                    box-shadow: none !important;
                    background: white !important;
                  }
                  .no-print {
                    display: none !important;
                  }
                }
              `}</style>
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-indigo-600" />
                  <span>
                    {language === 'ar'
                      ? `التقويم التفاعلي لشهر ${customizerMonth}`
                      : `Interactive Calendar Grid for ${customizerMonth}`}
                  </span>
                </h4>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold text-slate-500 hidden sm:inline">
                    {language === 'ar' ? 'اضغط على أي عميل للتعديل، أو + لإضافة زيارة' : 'Click any client to edit, or + to add visit'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowCalendarDocModal(true)}
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[10px] font-bold uppercase tracking-wider transition flex items-center gap-1.5 cursor-pointer shadow-sm no-print"
                    title="View Calendar Document"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{language === 'ar' ? 'عرض المستند' : 'View Calendar'}</span>
                  </button>
                </div>
              </div>

              {(() => {
                const parts = customizerMonth.split('-');
                const calYear = parseInt(parts[0], 10) || new Date().getFullYear();
                const calMonth = parseInt(parts[1], 10) || (new Date().getMonth() + 1);
                const daysInCalMonth = new Date(calYear, calMonth, 0).getDate();
                const firstDayOfWeek = new Date(calYear, calMonth - 1, 1).getDay(); // 0 = Sun
                const todayStr = new Date().toISOString().split('T')[0];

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
                  <div className="space-y-2">
                    {/* Weekday headers */}
                    <div className="grid grid-cols-7 gap-1 sm:gap-1.5 text-center">
                      {weekdays.map((wd, i) => (
                        <div key={i} className="py-2 bg-indigo-900 text-white rounded-xl text-[10px] font-black uppercase tracking-wider">
                          {wd}
                        </div>
                      ))}
                    </div>

                    {/* Month days grid */}
                    <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
                      {/* Blank lead-in cells */}
                      {Array.from({ length: firstDayOfWeek }).map((_, i) => (
                        <div key={`blank-${i}`} className="min-h-[100px] bg-slate-50/50 rounded-2xl border border-slate-100/60" />
                      ))}

                      {/* Days cells */}
                      {Array.from({ length: daysInCalMonth }).map((_, i) => {
                        const dayNum = i + 1;
                        const dateStr = `${calYear}-${String(calMonth).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
                        const isToday = dateStr === todayStr;
                        const dayVisits = visitsByDateMap[dateStr] || [];

                        return (
                          <div
                            key={dateStr}
                            onClick={() => setFullScreenDayDate(dateStr)}
                            className={`min-h-[110px] p-2.5 rounded-2xl border transition flex flex-col justify-between cursor-pointer group hover:border-indigo-400 hover:shadow-md ${
                              isToday
                                ? 'bg-indigo-50/50 border-indigo-300 ring-2 ring-indigo-300/60 shadow-xs'
                                : 'bg-white border-slate-200 shadow-2xs'
                            }`}
                            title={language === 'ar' ? `اضغط لفتح الصفحة الكاملة ليوم ${dateStr}` : `Click to open full page view for ${dateStr}`}
                          >
                            {/* Cell Header */}
                            <div className="flex items-center justify-between border-b border-slate-100 pb-1.5 mb-1.5">
                              <div className="flex items-center gap-1.5">
                                <span className={`text-xs font-black font-mono px-1.5 py-0.5 rounded-md ${
                                  isToday ? 'bg-indigo-600 text-white shadow-2xs' : 'text-slate-800'
                                }`}>
                                  {dayNum}
                                </span>
                                {dayVisits.length > 0 && (
                                  <span className="text-[9px] font-extrabold bg-indigo-100 text-indigo-800 px-1.5 py-0.2 rounded-full font-mono">
                                    {dayVisits.length}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-0.5">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setFullScreenDayDate(dateStr);
                                  }}
                                  className="p-1 hover:bg-indigo-100 text-indigo-600 hover:text-indigo-800 rounded-lg transition cursor-pointer"
                                  title={language === 'ar' ? 'عرض الصفحة الكاملة' : 'Open Full Screen Page'}
                                >
                                  <Maximize2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setAddCustomDate(dateStr);
                                    setCustomScheduleSuccess(null);
                                  }}
                                  className="p-1 hover:bg-indigo-100 text-slate-400 hover:text-indigo-700 rounded-lg transition cursor-pointer"
                                  title={`Add visit on ${dateStr}`}
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            {/* Visits inside cell */}
                            <div className="space-y-1 flex-1 overflow-y-auto max-h-[130px] pr-0.5">
                              {dayVisits.map((visit, vIdx) => (
                                <div
                                  key={`${visit.id}-${vIdx}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleOpenQuickReschedule(visit, e);
                                  }}
                                  className="p-1.5 bg-slate-50 hover:bg-indigo-50/90 border border-slate-200 hover:border-indigo-300 rounded-xl shadow-2xs transition cursor-pointer group/item"
                                  title="Click to reschedule or move visit date"
                                >
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="text-[10px] font-extrabold text-slate-800 group-hover/item:text-indigo-900 truncate max-w-[85px]">
                                      {visit.client.name}
                                    </span>
                                    <span className={`text-[7.5px] font-black uppercase px-1 py-0.2 rounded border shrink-0 ${getServiceColor(visit.client.serviceType)}`}>
                                      {visit.client.serviceType.substring(0, 3)}
                                    </span>
                                  </div>
                                  {visit.client.branchName && (
                                    <span className="text-[8.5px] text-slate-500 block truncate font-medium mt-0.5">
                                      {visit.client.branchName}
                                    </span>
                                  )}
                                </div>
                              ))}
                              {dayVisits.length === 0 && (
                                <span className="text-[9px] text-slate-300 group-hover:text-indigo-500 italic block text-center py-3 font-medium transition">
                                  {language === 'ar' ? '+ اضغط لفتح اليوم' : '+ Click for full page'}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* LIST VIEW */}
          {customizerViewMode === 'list' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-2">
                  <ClipboardList className="w-4 h-4 text-slate-500" />
                  <span>
                    {language === 'ar'
                      ? `زيارات الجدول المحددة لشهر ${customizerMonth}`
                      : `Scheduled Visits for ${customizerMonth}`}
                  </span>
                </h4>
                <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 rounded-full font-mono">
                  {(() => {
                    const monthVisits = optimizedUpcomingCleans.filter(c => {
                      if (!c.currentDateStr.startsWith(customizerMonth)) return false;
                      if (customizerClientId !== 'all' && c.client.id !== customizerClientId) return false;
                      if (customizerSearch) {
                        const q = customizerSearch.toLowerCase();
                        return c.client.name.toLowerCase().includes(q) || (c.client.id || '').toLowerCase().includes(q);
                      }
                      return true;
                    });
                    return `${monthVisits.length} ${language === 'ar' ? 'زيارة' : 'visits'}`;
                  })()}
                </span>
              </div>

              <div className="space-y-2 max-h-[400px] overflow-y-auto pr-1">
                {(() => {
                  const monthVisits = optimizedUpcomingCleans.filter(c => {
                    if (!c.currentDateStr.startsWith(customizerMonth)) return false;
                    if (customizerClientId !== 'all' && c.client.id !== customizerClientId) return false;
                    if (customizerSearch) {
                      const q = customizerSearch.toLowerCase();
                      return c.client.name.toLowerCase().includes(q) || (c.client.id || '').toLowerCase().includes(q);
                    }
                    return true;
                  });

                  if (monthVisits.length === 0) {
                    return (
                      <div className="text-center py-12 text-slate-400 bg-slate-50 border border-dashed border-slate-200 rounded-2xl">
                        <p className="text-xs font-bold uppercase tracking-wider">
                          {language === 'ar' ? 'لا توجد زيارات مجدولة في هذا الشهر للتصفية المحددة' : 'No visits scheduled for this month under current filter'}
                        </p>
                        <p className="text-[10px] mt-1 text-slate-400">
                          {language === 'ar' ? 'استخدم نموذج الإضافة السريع أعلاه لإدراج مواعيد مخصصة' : 'Use the form above to add custom visit dates'}
                        </p>
                      </div>
                    );
                  }

                  return monthVisits.map((visit, idx) => (
                    <div
                      key={`${visit.id}-${idx}`}
                      className="p-3.5 bg-white border border-slate-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs hover:bg-slate-50/80 transition"
                    >
                      <div className="flex items-center gap-3">
                        <div className="p-2.5 bg-slate-100 border border-slate-200 rounded-xl text-center min-w-[55px]">
                          <span className="text-[9px] font-extrabold uppercase text-slate-500 block">
                            {visit.date.toLocaleDateString('en-US', { weekday: 'short' })}
                          </span>
                          <span className="text-sm font-extrabold font-mono text-slate-800 block">
                            {visit.date.getDate()}
                          </span>
                        </div>

                        <div>
                          <h5 className="text-xs font-bold text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
                            {visit.client.name}
                            {visit.client.branchName && (
                              <span className="text-[9px] text-slate-500 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded capitalize">
                                {visit.client.branchName}
                              </span>
                            )}
                            <span className={`text-[8px] font-black uppercase px-1.5 py-0.5 rounded border ${getServiceColor(visit.client.serviceType)}`}>
                              {getServiceLabel(visit.client.serviceType)}
                            </span>
                          </h5>
                          <p className="text-[10px] text-slate-400 font-mono mt-0.5">
                            {language === 'ar' ? 'التاريخ الحالي:' : 'Current Date:'} <strong className="text-indigo-900">{visit.currentDateStr}</strong> | ID: {visit.client.id}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 self-end sm:self-auto">
                        <button
                          type="button"
                          onClick={(e) => handleOpenQuickReschedule(visit, e)}
                          className="px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-[10px] font-extrabold uppercase tracking-wider transition cursor-pointer flex items-center gap-1"
                        >
                          <RefreshCw className="w-3 h-3 text-indigo-600" />
                          <span>{language === 'ar' ? 'تغيير الموعد' : 'Shift Date'}</span>
                        </button>
                      </div>
                    </div>
                  ));
                })()}
              </div>
            </div>
          )}
        </div>
      ) : activeTab === 'logs' ? (
        <>
          {/* Logs Filter Controls */}
          <div className="flex flex-col gap-4 mb-6 pb-4 border-b border-slate-100">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl">
                  <ClipboardList className="w-4 h-4 shrink-0 text-indigo-600" />
                </div>
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-widest text-indigo-600 font-sans">
                    {language === 'ar' ? 'سجل الزيارات والعمليات' : 'VISIT HISTORY & LOGS'}
                  </h3>
                  <p className="text-[10px] text-slate-400 font-medium font-mono uppercase mt-0.5">
                    {language === 'ar' ? 'الأرشيف السجل التاريخي' : 'Historic Archive'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[9px] font-bold text-slate-500 bg-slate-100 border border-slate-200 px-2.5 py-0.5 rounded-full uppercase tracking-wider font-mono">
                  {language === 'ar' ? `تم العثور على ${filteredLogs.length} سجل` : `${filteredLogs.length} Records Found`}
                </span>
                <span className="text-[9px] font-bold text-indigo-600 bg-indigo-50 border border-indigo-100 px-2.5 py-0.5 rounded-full uppercase tracking-wider font-mono">
                  {language === 'ar' ? 'انقر للمراجعة' : 'Click to Review'}
                </span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              {/* Search Bar */}
              <div className="flex-1 flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 focus-within:border-indigo-500 focus-within:ring-1 focus-within:ring-indigo-500 transition animate-fade-in">
                <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <input
                  type="text"
                  placeholder={language === 'ar' ? 'ابحث في السجلات باسم العميل...' : 'Search visit logs by client...'}
                  value={logSearchQuery}
                  onChange={(e) => setLogSearchQuery(e.target.value)}
                  className="bg-transparent border-none text-[11px] font-bold text-slate-700 placeholder:text-slate-400 focus:outline-none w-full"
                />
                {logSearchQuery && (
                  <button type="button" onClick={() => setLogSearchQuery('')} className="text-slate-400 hover:text-rose-500 p-0.5 transition cursor-pointer">
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Date Filter Selector */}
              <div className="w-full sm:w-44">
                <select
                  value={logDateRange}
                  onChange={(e) => setLogDateRange(e.target.value as any)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-[11px] font-bold text-slate-700 focus:border-indigo-500 focus:outline-none cursor-pointer h-full"
                >
                  <option value="all">{language === 'ar' ? 'كل الأوقات' : 'All Time'}</option>
                  <option value="thisMonth">{language === 'ar' ? 'هذا الشهر' : 'This Month'}</option>
                  <option value="lastMonth">{language === 'ar' ? 'الشهر الماضي' : 'Last Month'}</option>
                  <option value="30days">{language === 'ar' ? 'آخر 30 يومًا' : 'Last 30 Days'}</option>
                  <option value="90days">{language === 'ar' ? 'آخر 90 يومًا' : 'Last 90 Days'}</option>
                </select>
              </div>

              {/* Status Selectors */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setLogStatusFilter('all')}
                  className={`px-3 py-1.5 text-[9px] font-bold uppercase tracking-wider rounded-xl transition cursor-pointer ${
                    logStatusFilter === 'all'
                      ? 'bg-indigo-600 text-white shadow-md shadow-indigo-200'
                      : 'bg-slate-50 text-slate-600 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => setLogStatusFilter('done')}
                  className={`px-3 py-1.5 text-[9px] font-bold uppercase tracking-wider rounded-xl transition cursor-pointer ${
                    logStatusFilter === 'done'
                      ? 'bg-green-600 text-white shadow-md shadow-green-200'
                      : 'bg-slate-50 text-slate-600 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  Completed
                </button>
                <button
                  type="button"
                  onClick={() => setLogStatusFilter('cancelled')}
                  className={`px-3 py-1.5 text-[9px] font-bold uppercase tracking-wider rounded-xl transition cursor-pointer ${
                    logStatusFilter === 'cancelled'
                      ? 'bg-rose-600 text-white shadow-md shadow-rose-200'
                      : 'bg-slate-50 text-slate-600 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  Cancelled
                </button>
                <button
                  type="button"
                  onClick={() => setLogStatusFilter('rescheduled')}
                  className={`px-3 py-1.5 text-[9px] font-bold uppercase tracking-wider rounded-xl transition cursor-pointer ${
                    logStatusFilter === 'rescheduled'
                      ? 'bg-indigo-600 text-white shadow-md shadow-indigo-200'
                      : 'bg-slate-50 text-slate-600 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  Rescheduled
                </button>
              </div>
            </div>
          </div>

          {/* Logs List */}
          {filteredLogs.length === 0 ? (
            <div className="text-center py-16 text-slate-400 border border-dashed border-slate-200 rounded-2xl bg-slate-50/50">
              <ClipboardList className="w-9 h-9 text-slate-300 mx-auto mb-2" />
              <p className="text-xs font-bold uppercase tracking-widest text-slate-500">
                No matching visit logs found
              </p>
              <p className="text-[10px] mt-1 text-slate-400 font-medium max-w-xs mx-auto">
                Try adjusting your search criteria or check client profiles.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
              {filteredLogs.map((log, index) => {
                const client = clients.find(c => c.id === log.clientId);
                const serviceType = client?.serviceType || 'GTC';
                const price = client?.pricePerClean || 0;
                
                // Parse date nicely
                let logDate: Date;
                try {
                  logDate = parseLocalDate(log.originalDate);
                } catch (e) {
                  logDate = new Date();
                }

                return (
                  <div
                    key={`${log.id}-${index}`}
                    onClick={() => handleLogClick(log)}
                    className="p-3 rounded-xl border border-slate-200 hover:border-slate-300 hover:bg-slate-50/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition cursor-pointer"
                  >
                    <div className="flex items-start sm:items-center gap-3">
                      {/* Date Badge */}
                      <div className={`p-2 rounded-xl text-center flex flex-col justify-center min-w-[58px] border shrink-0 ${
                        log.status === 'done' ? 'bg-green-600 text-white border-green-600' :
                        log.status === 'cancelled' ? 'bg-rose-500 text-white border-rose-500' :
                        'bg-indigo-600 text-white border-indigo-600'
                      }`}>
                        <span className="text-[9px] font-bold uppercase tracking-widest block leading-none">
                          {logDate.toLocaleDateString('en-US', { weekday: 'short' })}
                        </span>
                        <span className="text-sm font-bold tracking-tight block mt-0.5 leading-none font-mono">
                          {logDate.getDate()}
                        </span>
                        <span className="text-[8px] block uppercase mt-0.5 tracking-wider font-extrabold opacity-90 leading-none">
                          {logDate.toLocaleDateString('en-US', { month: 'short' })}
                        </span>
                      </div>

                      <div>
                        <h4 className="font-bold text-slate-800 text-xs flex flex-wrap items-center gap-1.5 uppercase tracking-wider">
                          {log.clientName || 'Unknown Client'}
                          {client?.branchName && (
                            <span className="text-slate-500 text-[9px] lowercase font-semibold bg-slate-50 border border-slate-200 px-1.5 py-0.5 rounded ml-1 tracking-normal font-sans capitalize">
                              Branch: {client.branchName}
                            </span>
                          )}
                          {log.status === 'done' && <CheckCircle className="w-3.5 h-3.5 text-green-600 shrink-0" />}
                          {log.status === 'cancelled' && <XCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />}
                          {log.status === 'rescheduled' && <RefreshCw className="w-3.5 h-3.5 text-indigo-500 shrink-0" />}
                          {(log as any).isOfflinePending && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[8px] font-black uppercase tracking-wider bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap">
                              <AlertTriangle className="w-2.5 h-2.5 text-amber-500 shrink-0" />
                              {language === 'ar' ? 'معلق' : 'Pending'}
                            </span>
                          )}
                        </h4>

                        <div className="flex flex-col gap-0.5 mt-1 text-[10px] text-slate-400 font-medium">
                          <p>
                            Visit Date: <span className="font-mono font-bold text-slate-600">{log.originalDate}</span>
                            {log.status === 'rescheduled' && log.rescheduledDate && (
                              <span> → New Date: <span className="font-mono font-bold text-indigo-600">{log.rescheduledDate}</span></span>
                            )}
                          </p>
                          {log.status === 'done' && log.timeIn && log.timeOut && (
                            <p className="flex items-center gap-1 mt-0.5">
                              <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                              <span>Time: {log.timeIn} - {log.timeOut}</span>
                              {log.clientSigneeName && (
                                <span className="bg-emerald-50 text-emerald-700 font-extrabold px-1.5 py-0.5 rounded border border-emerald-200 text-[8px] ml-1">
                                  ✍️ Signed by {log.clientSigneeName}
                                </span>
                              )}
                            </p>
                          )}
                          {log.comments && (
                            <p className="text-slate-500 italic mt-0.5 truncate max-w-xs">
                              "{log.comments}"
                            </p>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right side Badge and prices */}
                    <div className="flex flex-col sm:items-end gap-1 pl-12 sm:pl-0 shrink-0">
                      <span className={`text-[9px] font-extrabold tracking-widest uppercase px-2 py-0.5 border rounded-md select-none ${getServiceColor(serviceType)}`}>
                        {getServiceLabel(serviceType)}
                      </span>
                      {price > 0 && canViewFinancials(userRole) && (
                        <span className="text-[11px] font-bold text-slate-600 font-mono">
                          د.إ {price}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <>
          {/* Brief Logs Tab View */}
          <div className="flex flex-col gap-4 mb-6 pb-4 border-b border-slate-100">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl">
                  <FileText className="w-4 h-4 shrink-0 text-indigo-600" />
                </div>
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-widest text-indigo-600 font-sans">
                    {language === 'ar' ? 'ملخص تقارير الخدمات' : 'BRIEF SERVICE LOGS'}
                  </h3>
                  <p className="text-[10px] text-slate-400 font-medium font-mono uppercase mt-0.5">
                    {language === 'ar' ? 'البحث والتصفية بالتواريخ' : 'Search & Date Range Filtering'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[9px] font-bold text-slate-500 bg-slate-100 border border-slate-200 px-2.5 py-0.5 rounded-full uppercase tracking-wider font-mono">
                  {briefFilteredLogs.length} {language === 'ar' ? 'سجلات معثور عليها' : 'Records Found'}
                </span>
              </div>
            </div>

            <div className="flex flex-col md:flex-row gap-3 items-end">
              {/* Client/Branch Search */}
              <div className="flex-1 w-full">
                <label className="block text-[9px] font-extrabold uppercase tracking-wider text-slate-400 mb-1 font-mono">
                  {language === 'ar' ? 'بحث عن عميل أو فرع' : 'Search Client / Branch'}
                </label>
                <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 focus-within:border-indigo-500 focus-within:ring-1 focus-within:ring-indigo-500 transition">
                  <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <input
                    type="text"
                    placeholder={language === 'ar' ? 'ابحث باسم العميل أو الفرع...' : 'Search by client name or branch...'}
                    value={briefSearchQuery}
                    onChange={(e) => setBriefSearchQuery(e.target.value)}
                    className="bg-transparent border-none text-[11px] font-bold text-slate-700 placeholder:text-slate-400 focus:outline-none w-full"
                  />
                  {briefSearchQuery && (
                    <button type="button" onClick={() => setBriefSearchQuery('')} className="text-slate-400 hover:text-rose-500 p-0.5 transition cursor-pointer">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* From Date Picker */}
              <div className="w-full md:w-44">
                <label className="block text-[9px] font-extrabold uppercase tracking-wider text-slate-400 mb-1 font-mono">
                  {language === 'ar' ? 'من تاريخ' : 'From Date'}
                </label>
                <input
                  type="date"
                  value={briefStartDate}
                  onChange={(e) => setBriefStartDate(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-[11px] font-bold text-slate-700 focus:border-indigo-500 focus:outline-none cursor-pointer h-[34px]"
                />
              </div>

              {/* To Date Picker */}
              <div className="w-full md:w-44">
                <label className="block text-[9px] font-extrabold uppercase tracking-wider text-slate-400 mb-1 font-mono">
                  {language === 'ar' ? 'إلى تاريخ' : 'To Date'}
                </label>
                <input
                  type="date"
                  value={briefEndDate}
                  onChange={(e) => setBriefEndDate(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-[11px] font-bold text-slate-700 focus:border-indigo-500 focus:outline-none cursor-pointer h-[34px]"
                />
              </div>

              {/* Quick Actions / Reset */}
              <div className="flex gap-2 w-full md:w-auto shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const todayStr = new Date().toISOString().split('T')[0];
                    setBriefStartDate(todayStr);
                    setBriefEndDate(todayStr);
                  }}
                  className="flex-1 md:flex-none px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold uppercase tracking-wider rounded-xl transition cursor-pointer border border-slate-200 h-[34px]"
                >
                  {language === 'ar' ? 'اليوم' : 'Today'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBriefStartDate('');
                    setBriefEndDate('');
                    setBriefSearchQuery('');
                  }}
                  className="flex-1 md:flex-none px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[10px] font-bold uppercase tracking-wider rounded-xl transition cursor-pointer border border-rose-100 h-[34px]"
                >
                  {language === 'ar' ? 'إعادة تعيين' : 'Reset'}
                </button>
              </div>
            </div>
          </div>

          {/* Scannable Compact Table/Grid */}
          {briefFilteredLogs.length === 0 ? (
            <div className="text-center py-16 text-slate-400 border border-dashed border-slate-200 rounded-2xl bg-slate-50/50">
              <ClipboardList className="w-9 h-9 text-slate-300 mx-auto mb-2" />
              <p className="text-xs font-bold uppercase tracking-widest text-slate-500">
                {language === 'ar' ? 'لم يتم العثور على تقارير مطابقة' : 'No matching brief logs found'}
              </p>
              <p className="text-[10px] mt-1 text-slate-400 font-medium max-w-xs mx-auto">
                {language === 'ar' ? 'حاول تغيير نطاق التاريخ أو الكلمات المفتاحية للبحث.' : 'Try adjusting your date range or search keyword.'}
              </p>
            </div>
          ) : (
            <div className="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-sm max-h-[420px] overflow-y-auto">
              {/* Mobile Stacked Cards (<768px) */}
              <div className="md:hidden divide-y divide-slate-100">
                {briefFilteredLogs.map((log, index) => {
                  const client = clients.find(c => c.id === log.clientId);
                  const serviceType = client?.serviceType || 'GTC';
                  const price = client?.pricePerClean || 0;
                  let displayLogDate = '';
                  try {
                    if (log.originalDate) {
                      const parsed = parseLocalDate(log.originalDate);
                      displayLogDate = parsed.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
                    }
                  } catch (e) {
                    displayLogDate = log.originalDate || '';
                  }

                  return (
                    <div
                      key={`mob-brief-${log.id}-${index}`}
                      className="p-3.5 space-y-2 hover:bg-slate-50/70 transition cursor-pointer"
                      onClick={() => handleLogClick(log)}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-slate-800 text-xs truncate">{log.clientName || 'Unknown Client'}</div>
                          {client?.branchName && (
                            <span className="text-[9px] text-indigo-600 font-bold bg-indigo-50 border border-indigo-100 px-1.5 py-0.5 rounded inline-block mt-0.5">
                              {language === 'ar' ? `الفرع: ${client.branchName}` : `Branch: ${client.branchName}`}
                            </span>
                          )}
                        </div>
                        <span className="font-mono font-bold text-slate-600 text-[10px] tabular-nums whitespace-nowrap shrink-0">
                          {displayLogDate}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`text-[8px] font-black tracking-widest uppercase px-1.5 py-0.5 border rounded whitespace-nowrap ${getServiceColor(serviceType)}`}>
                            {getServiceLabel(serviceType)}
                          </span>
                          {price > 0 && canViewFinancials(userRole) && (
                            <span className="text-[10px] font-bold text-slate-600 font-mono tabular-nums whitespace-nowrap">
                              د.إ {price}
                            </span>
                          )}
                          {log.status === 'done' && log.timeIn && log.timeOut && (
                            <span className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-500 tabular-nums whitespace-nowrap">
                              <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                              {log.timeIn}-{log.timeOut}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                          {log.status === 'done' && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-green-50 text-green-700 border border-green-200 text-[9px] font-bold whitespace-nowrap">
                              <CheckCircle className="w-3 h-3 shrink-0 text-green-600" />
                              {language === 'ar' ? 'مكتمل' : 'Completed'}
                            </span>
                          )}
                          {log.status === 'cancelled' && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[9px] font-bold whitespace-nowrap">
                              <XCircle className="w-3 h-3 shrink-0 text-rose-500" />
                              {language === 'ar' ? 'ملغي' : 'Cancelled'}
                            </span>
                          )}
                          {log.status === 'rescheduled' && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[9px] font-bold whitespace-nowrap">
                              <RefreshCw className="w-3 h-3 shrink-0 text-indigo-500" />
                              {language === 'ar' ? 'مؤجل' : 'Rescheduled'}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => handleLogClick(log)}
                            className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-600 border border-indigo-200 rounded text-[9px] font-bold uppercase tracking-wider transition cursor-pointer whitespace-nowrap"
                          >
                            {language === 'ar' ? 'مراجعة' : 'Review'}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse tabular-nums">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-100 text-[9px] font-black uppercase tracking-wider text-slate-400 font-mono">
                      <th className="py-2.5 px-3">{language === 'ar' ? 'التاريخ' : 'Date'}</th>
                      <th className="py-2.5 px-3">{language === 'ar' ? 'العميل والفرع' : 'Client & Branch'}</th>
                      <th className="py-2.5 px-3">{language === 'ar' ? 'الخدمة والسعر' : 'Service & Price'}</th>
                      <th className="py-2.5 px-3">{language === 'ar' ? 'التوقيت' : 'Timing'}</th>
                      <th className="py-2.5 px-3">{language === 'ar' ? 'الحالة' : 'Status'}</th>
                      <th className="py-2.5 px-3 text-right">{language === 'ar' ? 'الإجراءات' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-[11px]">
                    {briefFilteredLogs.map((log, index) => {
                      const client = clients.find(c => c.id === log.clientId);
                      const serviceType = client?.serviceType || 'GTC';
                      const price = client?.pricePerClean || 0;

                      let displayLogDate = '';
                      try {
                        if (log.originalDate) {
                          const parsed = parseLocalDate(log.originalDate);
                          displayLogDate = parsed.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
                        }
                      } catch (e) {
                        displayLogDate = log.originalDate || '';
                      }

                      return (
                        <tr 
                          key={`brief-${log.id}-${index}`} 
                          className="hover:bg-slate-50/50 transition cursor-pointer"
                          onClick={() => handleLogClick(log)}
                        >
                          <td className="py-2.5 px-3 font-mono font-bold text-slate-600 whitespace-nowrap">
                            {displayLogDate}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-slate-800">{log.clientName || 'Unknown Client'}</div>
                            {client?.branchName ? (
                              <div className="text-[9px] text-indigo-600 font-bold bg-indigo-50 border border-indigo-100 px-1.5 py-0.5 rounded inline-block mt-0.5 leading-none font-sans capitalize">
                                {language === 'ar' ? `الفرع: ${client.branchName}` : `Branch: ${client.branchName}`}
                              </div>
                            ) : (
                              <div className="text-[9px] text-slate-400 italic">No Branch Assigned</div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className={`text-[8px] font-black tracking-widest uppercase px-1.5 py-0.5 border rounded ${getServiceColor(serviceType)}`}>
                              {getServiceLabel(serviceType)}
                            </span>
                            {price > 0 && canViewFinancials(userRole) && (
                              <span className="ml-1.5 text-[10px] font-bold text-slate-600 font-mono">
                                د.إ {price}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-500 whitespace-nowrap">
                            {log.status === 'done' && log.timeIn && log.timeOut ? (
                              <span className="flex items-center gap-1">
                                <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                                <span>{log.timeIn} - {log.timeOut}</span>
                              </span>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            {log.status === 'done' && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-green-50 text-green-700 border border-green-200 text-[9px] font-bold font-sans">
                                <CheckCircle className="w-3 h-3 shrink-0 text-green-600" />
                                {language === 'ar' ? 'مكتمل' : 'Completed'}
                              </span>
                            )}
                            {log.status === 'cancelled' && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[9px] font-bold font-sans">
                                <XCircle className="w-3 h-3 shrink-0 text-rose-500" />
                                {language === 'ar' ? 'ملغي' : 'Cancelled'}
                              </span>
                            )}
                            {log.status === 'rescheduled' && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[9px] font-bold font-sans">
                                <RefreshCw className="w-3 h-3 shrink-0 text-indigo-500" />
                                {language === 'ar' ? 'مؤجل' : 'Rescheduled'}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => handleLogClick(log)}
                              className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-600 border border-indigo-200 rounded text-[9px] font-bold uppercase tracking-wider transition cursor-pointer font-sans"
                            >
                              {language === 'ar' ? 'مراجعة' : 'Review'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* Slide-over Dialogue / Modal for client logistic service */}
      {showModal && selectedService && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 animate-fade-in">
          <div className="bg-white rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden border border-slate-200 animate-slide-up flex flex-col max-h-[90vh]">
            {/* Header */}
            <div className="px-6 py-4.5 bg-slate-900 text-white flex items-center justify-between shrink-0">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-indigo-400">
                  {language === 'ar' ? 'عمليات اللوجستيات' : 'Logistics operations'}
                </h4>
                <p className="text-sm font-bold text-white mt-0.5">
                  {isNewLogForm
                    ? (language === 'ar' ? 'إضافة سجل زيارة جديد' : 'Add New Visit Log')
                    : `${(language === 'ar' && selectedService.client.nameAr) ? selectedService.client.nameAr : selectedService.client.name}${selectedService.client.branchName ? (language === 'ar' ? ` - فرع: ${selectedService.client.branchName}` : ` - ${selectedService.client.branchName}`) : ''}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowModal(false);
                  setSelectedService(null);
                  setIsNewLogForm(false);
                }}
                className="text-slate-400 hover:text-white transition p-1.5 hover:bg-white/10 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Form Body */}
            <form onSubmit={handleSaveLog} className="p-6 overflow-y-auto space-y-4.5">
              {isNewLogForm && (
                <div className="space-y-4.5 p-4.5 bg-slate-50 border border-slate-200 rounded-2xl mb-4.5 animate-fade-in">
                  <h5 className="text-[10px] font-black uppercase tracking-widest text-slate-500 border-b border-slate-200 pb-2 flex items-center gap-1.5">
                    <User className="w-4 h-4 text-slate-400" />
                    {language === 'ar' ? 'العميل المستهدف وتاريخ الزيارة' : 'Target Client & Visit Date'}
                  </h5>
                  <div className="grid grid-cols-1 gap-4">
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                        {language === 'ar' ? 'اختر العميل' : 'Select Client'}
                      </label>
                      <SearchableClientSelect
                        clients={clients}
                        value={newLogClientId}
                        onChange={(cid) => {
                          setNewLogClientId(cid);
                          const chosen = clients.find(c => c.id === cid);
                          if (chosen && selectedService) {
                            setSelectedService({
                              ...selectedService,
                              client: chosen
                            });
                          }
                        }}
                        placeholder={language === 'ar' ? 'اكتب للبحث أو اختر عميلاً...' : 'Type to search or select client...'}
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                        {language === 'ar' ? 'تاريخ الزيارة' : 'Visit Date'}
                      </label>
                      <input
                        type="date"
                        value={newLogDate}
                        onChange={(e) => {
                          const dVal = e.target.value;
                          setNewLogDate(dVal);
                          if (selectedService) {
                            setSelectedService({
                              ...selectedService,
                              originalDateStr: dVal,
                              currentDateStr: dVal,
                              date: parseLocalDate(dVal)
                            });
                          }
                        }}
                        className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 text-xs text-slate-800"
                        required
                      />
                    </div>
                  </div>
                </div>
              )}

              {selectedService.log?.status === 'done' && (
                <button
                  type="button"
                  onClick={() => setShowJobCardPreview(true)}
                  className="w-full py-3 px-4 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl text-[10px] font-black uppercase tracking-widest transition flex items-center justify-center gap-2 border border-indigo-200 cursor-pointer shadow-xs mb-1 animate-fade-in"
                >
                  <FileText className="w-4 h-4 text-indigo-600" />
                  <span>{language === 'ar' ? 'عرض وتصدير بطاقة العمل الرسمية' : 'View & Export Official Job Card'}</span>
                </button>
              )}

              {userRole === 'accountant' && (
                <div className="bg-amber-50 border border-amber-200 text-amber-900 p-4 rounded-xl flex items-start gap-2.5 text-xs animate-fade-in mb-3">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-amber-800">
                      {language === 'ar' ? 'عمليات للقراءة فقط' : 'Read-Only Operations'}
                    </span>
                    <p className="text-[11px] leading-relaxed mt-0.5 text-amber-700 font-medium">
                      {language === 'ar'
                        ? 'بصفتك محاسباً، لديك صلاحية العرض فقط لجدول العمليات. تسجيل زيارات التنفيذ مقتصر على الفنيين والمدراء.'
                        : 'As an accountant, you have view-only access to operations schedules. Logging cleaning service dispatches is limited to technicians and managers.'}
                    </p>
                  </div>
                </div>
              )}
              <fieldset disabled={userRole === 'accountant'} className="space-y-4.5">
                {/* Service status select */}
              <div className="space-y-2">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {language === 'ar' ? 'تغيير حالة الخدمة' : 'Change Service Status'}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setLogStatus('done')}
                    className={`py-3 rounded-xl text-xs font-bold uppercase tracking-wider flex flex-col items-center justify-center gap-1.5 transition border cursor-pointer ${
                      logStatus === 'done'
                        ? 'bg-green-50 text-green-700 border-green-500 ring-1 ring-green-500'
                        : 'bg-slate-50 border-slate-200 text-slate-400 hover:text-slate-600'
                    }`}
                  >
                    <CheckCircle className="w-4 h-4" />
                    {language === 'ar' ? 'مكتمل' : 'Mark Done'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setLogStatus('cancelled')}
                    className={`py-3 rounded-xl text-xs font-bold uppercase tracking-wider flex flex-col items-center justify-center gap-1.5 transition border cursor-pointer ${
                      logStatus === 'cancelled'
                        ? 'bg-rose-50 text-rose-700 border-rose-500 ring-1 ring-rose-500'
                        : 'bg-slate-50 border-slate-200 text-slate-400 hover:text-slate-600'
                    }`}
                  >
                    <XCircle className="w-4 h-4" />
                    {language === 'ar' ? 'ملغي' : 'Cancel'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setLogStatus('rescheduled')}
                    className={`py-3 rounded-xl text-xs font-bold uppercase tracking-wider flex flex-col items-center justify-center gap-1.5 transition border cursor-pointer ${
                      logStatus === 'rescheduled'
                        ? 'bg-indigo-50 text-indigo-700 border-indigo-500 ring-1 ring-indigo-500'
                        : 'bg-slate-50 border-slate-200 text-slate-400 hover:text-slate-600'
                    }`}
                  >
                    <RefreshCw className="w-4 h-4" />
                    {language === 'ar' ? 'إعادة جدولة' : 'Reschedule'}
                  </button>
                </div>
              </div>

              {/* Status Specific Conditional Fields */}
              {logStatus === 'done' && (
                <div className="space-y-4 pt-1 animate-fade-in">
                  
                  {/* Detected Photo Snapped Timestamps Banner */}
                  {(beforeMediaMeta.length > 0 || afterMediaMeta.length > 0) && (
                    <div className="p-3.5 bg-indigo-50/90 border border-indigo-200/80 rounded-2xl space-y-2.5 text-xs animate-fade-in shadow-2xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-extrabold text-indigo-950 flex items-center gap-1.5 text-[11px]">
                          <Clock className="w-4 h-4 text-indigo-600 shrink-0" />
                          <span>
                            {language === 'ar'
                              ? 'أوقات التقاط الصور المكتشفة (لتقييم وقت الدخول والخروج):'
                              : 'Detected Photo Snapped Times (For Time In & Time Out):'}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (beforeMediaMeta[0]?.time24) setTimeIn(beforeMediaMeta[0].time24);
                            if (afterMediaMeta[0]?.time24) setTimeOut(afterMediaMeta[0].time24);
                          }}
                          className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-extrabold text-[9.5px] uppercase tracking-wider transition cursor-pointer shadow-2xs shrink-0 active:scale-95"
                        >
                          {language === 'ar' ? 'تطبيق جميع الأوقات' : 'Apply All Photo Times'}
                        </button>
                      </div>

                      <div className="flex flex-wrap gap-2 text-[11px]">
                        {beforeMediaMeta.map((meta, idx) => (
                          <div key={idx} className="flex items-center gap-1.5 bg-white px-3 py-1.5 rounded-xl border border-indigo-200 shadow-2xs">
                            <span className="text-slate-500 font-bold">
                              {language === 'ar' ? `صورة قبل ${idx + 1}:` : `Before #${idx + 1}:`}
                            </span>
                            {meta.trapNumber && (
                              <span className="text-[9.5px] font-black font-mono bg-indigo-100 text-indigo-700 px-1.5 py-0.5 rounded">
                                {language === 'ar' ? `مصيدة #${meta.trapNumber}` : `Trap #${meta.trapNumber}`}
                              </span>
                            )}
                            <strong className="text-indigo-700 font-mono font-bold text-xs">{meta.time12}</strong>
                            <button
                              type="button"
                              onClick={() => setTimeIn(meta.time24)}
                              className="ml-1 text-[10px] text-indigo-600 hover:text-indigo-800 font-extrabold underline cursor-pointer"
                            >
                              ({language === 'ar' ? 'تعيين كوقت دخول' : 'Set as Time In'})
                            </button>
                          </div>
                        ))}
                        {afterMediaMeta.map((meta, idx) => (
                          <div key={idx} className="flex items-center gap-1.5 bg-white px-3 py-1.5 rounded-xl border border-indigo-200 shadow-2xs">
                            <span className="text-slate-500 font-bold">
                              {language === 'ar' ? `صورة بعد ${idx + 1}:` : `After #${idx + 1}:`}
                            </span>
                            {meta.trapNumber && (
                              <span className="text-[9.5px] font-black font-mono bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded">
                                {language === 'ar' ? `مصيدة #${meta.trapNumber}` : `Trap #${meta.trapNumber}`}
                              </span>
                            )}
                            <strong className="text-indigo-700 font-mono font-bold text-xs">{meta.time12}</strong>
                            <button
                              type="button"
                              onClick={() => setTimeOut(meta.time24)}
                              className="ml-1 text-[10px] text-indigo-600 hover:text-indigo-800 font-extrabold underline cursor-pointer"
                            >
                              ({language === 'ar' ? 'تعيين كوقت خروج' : 'Set as Time Out'})
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Timings */}
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                        {language === 'ar' ? 'وقت الدخول (الوصول)' : 'Time In (Arrival)'}
                      </label>
                      <input
                        type="time"
                        value={timeIn}
                        onChange={(e) => setTimeIn(e.target.value)}
                        className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 text-xs text-slate-800"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                        {language === 'ar' ? 'وقت الخروج (المغادرة)' : 'Time Out (Departure)'}
                      </label>
                      <input
                        type="time"
                        value={timeOut}
                        onChange={(e) => setTimeOut(e.target.value)}
                        className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 text-xs text-slate-800"
                        required
                      />
                    </div>
                  </div>

                  {/* Proof of Service (Before & After Pictures/Videos Tagged by Grease Trap #) */}
                  {(() => {
                    const targetCid = isNewLogForm ? newLogClientId : selectedService?.client?.id;
                    const activeClientForLog = clients.find(c => c.id === targetCid) || selectedService?.client;
                    const clientTrapCount = getClientTrapCount(activeClientForLog);
                    const trapIndices = Array.from({ length: clientTrapCount }, (_, i) => i + 1);

                    const updateMediaTrapTag = (side: 'before' | 'after', idx: number, trapNumber: number) => {
                      const customLabel = activeClientForLog?.trapLabels?.[trapNumber - 1]?.trim();
                      if (side === 'before') {
                        const aligned = buildAlignedMediaMeta(beforeMedia, beforeMediaMeta);
                        aligned[idx] = {
                          ...aligned[idx],
                          trapNumber,
                          ...(customLabel ? { trapLabel: customLabel } : { trapLabel: undefined }),
                        };
                        setBeforeMediaMeta(aligned);
                      } else {
                        const aligned = buildAlignedMediaMeta(afterMedia, afterMediaMeta);
                        aligned[idx] = {
                          ...aligned[idx],
                          trapNumber,
                          ...(customLabel ? { trapLabel: customLabel } : { trapLabel: undefined }),
                        };
                        setAfterMediaMeta(aligned);
                      }
                    };

                    return (
                      <div className="space-y-3 p-3.5 bg-slate-50 border border-slate-300/70 rounded-xl">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                            <Camera className="w-4 h-4 text-slate-400" />
                            {language === 'ar' ? 'إثبات تقديم الخدمة (صور / فيديوهات مصنفة برقم المصيدة)' : 'Proof of Service Uploads (Tagged by Grease Trap #)'}
                          </p>
                          <span className={`text-[10px] font-mono font-black px-2.5 py-0.5 rounded-full border ${
                            clientTrapCount > 1
                              ? 'bg-amber-100 text-amber-900 border-amber-300'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}>
                            🛢️ {clientTrapCount} {language === 'ar' ? (clientTrapCount === 1 ? 'مصيدة دهون' : 'مصائد دهون') : (clientTrapCount === 1 ? 'Grease Trap' : 'Grease Traps')}
                          </span>
                        </div>

                        {clientTrapCount > 1 && (
                          <div className="p-2.5 bg-amber-50/80 border border-amber-200 rounded-xl space-y-1.5">
                            <span className="block text-[9.5px] font-black uppercase tracking-wider text-amber-900">
                              {language === 'ar' ? 'حالة التوثيق حسب رقم مصيدة الدهون:' : 'Multi-Trap Photo Coverage Checklist:'}
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {trapIndices.map(tNum => {
                                const hasBefore = beforeMediaMeta.some(m => m.trapNumber === tNum);
                                const hasAfter = afterMediaMeta.some(m => m.trapNumber === tNum);
                                return (
                                  <div
                                    key={tNum}
                                    className={`px-2 py-1 rounded-lg border text-[10px] font-bold font-mono flex items-center gap-1.5 ${
                                      hasBefore && hasAfter
                                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                        : 'bg-white border-amber-200 text-slate-700'
                                    }`}
                                  >
                                    <span>{getTrapDisplayLabel(activeClientForLog, tNum, language === 'ar')}</span>
                                    <span className={hasBefore ? 'text-amber-600' : 'text-slate-300'}>
                                      {hasBefore ? '✓B' : '○B'}
                                    </span>
                                    <span className={hasAfter ? 'text-emerald-600' : 'text-slate-300'}>
                                      {hasAfter ? '✓A' : '○A'}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          {/* Before Media */}
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                {language === 'ar' ? `إثبات قبل التنظيف (${beforeMedia.length} ملفات)` : `Before Proof (${beforeMedia.length} files)`}
                              </span>
                              {clientTrapCount > 1 && (
                                <span className="text-[9.5px] font-extrabold text-amber-700 font-mono">
                                  {language === 'ar' ? `الرفع للمصيدة #${selectedBeforeTrap}` : `Importing to Trap #${selectedBeforeTrap}`}
                                </span>
                              )}
                            </div>

                            {clientTrapCount > 1 && (
                              <div className="flex flex-wrap gap-1 bg-white p-1.5 rounded-xl border border-amber-200/80">
                                {trapIndices.map(tNum => (
                                  <button
                                    key={tNum}
                                    type="button"
                                    onClick={() => setSelectedBeforeTrap(tNum)}
                                    className={`px-2 py-1 rounded-lg text-[10px] font-black font-mono transition cursor-pointer ${
                                      selectedBeforeTrap === tNum
                                        ? 'bg-amber-600 text-white shadow-2xs'
                                        : 'bg-slate-50 text-slate-600 hover:bg-amber-50'
                                    }`}
                                  >
                                    {getTrapDisplayLabel(activeClientForLog, tNum, language === 'ar')}
                                  </button>
                                ))}
                              </div>
                            )}

                            <div className="grid grid-cols-2 gap-2">
                              {beforeMedia.map((media, idx) => {
                                const assignedTrap = beforeMediaMeta[idx]?.trapNumber || 1;
                                const assignedLabel = beforeMediaMeta[idx]?.trapLabel || activeClientForLog?.trapLabels?.[assignedTrap - 1];
                                return (
                                  <div key={idx} className="relative aspect-video w-full border border-slate-200 rounded-lg overflow-hidden bg-slate-950 group">
                                    {isVideoUrl(media) ? (
                                      <video src={media} controls className="w-full h-full object-cover" />
                                    ) : (
                                      <img src={media} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                                    )}

                                    {/* Grease Trap # Badge / Reassign Dropdown */}
                                    <div className="absolute top-1.5 left-1.5 z-10">
                                      {clientTrapCount > 1 ? (
                                        <select
                                          value={assignedTrap}
                                          onChange={(e) => updateMediaTrapTag('before', idx, Number(e.target.value) || 1)}
                                          className="bg-amber-600/95 hover:bg-amber-500 text-white font-mono text-[9px] font-black px-1.5 py-0.5 rounded-md border border-amber-300/60 shadow-sm cursor-pointer focus:outline-none"
                                          title={language === 'ar' ? 'تغيير رقم المصيدة' : 'Change Grease Trap #'}
                                        >
                                          {trapIndices.map(tNum => (
                                            <option key={tNum} value={tNum} className="bg-slate-900 text-white">
                                              {getTrapDisplayLabel(activeClientForLog, tNum, language === 'ar')}
                                            </option>
                                          ))}
                                        </select>
                                      ) : (
                                        <span className="bg-slate-950/80 text-amber-300 font-mono text-[8.5px] font-black px-1.5 py-0.5 rounded border border-amber-500/40">
                                          {getTrapShortBadge(assignedTrap, language === 'ar', assignedLabel)}
                                        </span>
                                      )}
                                    </div>

                                    {beforeMediaMeta[idx]?.time12 && (
                                      <div className="absolute bottom-0 inset-x-0 bg-slate-950/85 backdrop-blur-xs text-white text-[9px] px-1.5 py-1 flex items-center justify-between font-mono z-10 border-t border-slate-800">
                                        <span className="flex items-center gap-1 truncate text-slate-200">
                                          <Clock className="w-3 h-3 text-emerald-400 shrink-0" />
                                          <span className="font-bold">{beforeMediaMeta[idx].time12}</span>
                                        </span>
                                        {beforeMediaMeta[idx]?.time24 && (
                                          <button
                                            type="button"
                                            onClick={() => setTimeIn(beforeMediaMeta[idx].time24)}
                                            className="text-[8px] bg-indigo-600 hover:bg-indigo-500 px-1.5 py-0.5 rounded text-white font-sans font-extrabold shrink-0 cursor-pointer"
                                            title={language === 'ar' ? 'تعيين كوقت دخول' : 'Set as Time In'}
                                          >
                                            {language === 'ar' ? 'دخول' : 'Set In'}
                                          </button>
                                        )}
                                      </div>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setBeforeMedia(beforeMedia.filter((_, i) => i !== idx));
                                        setBeforeMediaMeta(buildAlignedMediaMeta(beforeMedia, beforeMediaMeta).filter((_, i) => i !== idx));
                                      }}
                                      className="absolute top-1.5 right-1.5 p-1 bg-black/65 hover:bg-rose-600 rounded-full text-white transition cursor-pointer z-10"
                                      title="Remove file"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </div>
                                );
                              })}
                              
                              {/* Dotted Upload Card for Before */}
                              <label className="border-2 border-dashed border-slate-300 hover:border-amber-500 rounded-lg p-2 bg-white hover:bg-amber-50/30 flex flex-col items-center justify-center text-center transition cursor-pointer aspect-video group">
                                <Upload className="w-4 h-4 text-slate-400 group-hover:text-amber-600 transition-colors" />
                                <span className="text-[8px] text-slate-600 group-hover:text-amber-800 font-black uppercase tracking-wider mt-1">
                                  {clientTrapCount > 1
                                    ? (language === 'ar' ? `إضافة للمصيدة #${selectedBeforeTrap}` : `Add for Trap #${selectedBeforeTrap}`)
                                    : (language === 'ar' ? 'إضافة وسائط' : 'Add Media')}
                                </span>
                                <span className="text-[7px] text-slate-400">
                                  {language === 'ar' ? 'صورة أو فيديو' : 'Pic or Video'}
                                </span>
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

                          {/* After Media */}
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                {language === 'ar' ? `إثبات بعد التنظيف (${afterMedia.length} ملفات)` : `After Proof (${afterMedia.length} files)`}
                              </span>
                              {clientTrapCount > 1 && (
                                <span className="text-[9.5px] font-extrabold text-emerald-700 font-mono">
                                  {language === 'ar' ? `الرفع للمصيدة #${selectedAfterTrap}` : `Importing to Trap #${selectedAfterTrap}`}
                                </span>
                              )}
                            </div>

                            {clientTrapCount > 1 && (
                              <div className="flex flex-wrap gap-1 bg-white p-1.5 rounded-xl border border-emerald-200/80">
                                {trapIndices.map(tNum => (
                                  <button
                                    key={tNum}
                                    type="button"
                                    onClick={() => setSelectedAfterTrap(tNum)}
                                    className={`px-2 py-1 rounded-lg text-[10px] font-black font-mono transition cursor-pointer ${
                                      selectedAfterTrap === tNum
                                        ? 'bg-emerald-600 text-white shadow-2xs'
                                        : 'bg-slate-50 text-slate-600 hover:bg-emerald-50'
                                    }`}
                                  >
                                    {getTrapDisplayLabel(activeClientForLog, tNum, language === 'ar')}
                                  </button>
                                ))}
                              </div>
                            )}

                            <div className="grid grid-cols-2 gap-2">
                              {afterMedia.map((media, idx) => {
                                const assignedTrap = afterMediaMeta[idx]?.trapNumber || 1;
                                const assignedLabel = afterMediaMeta[idx]?.trapLabel || activeClientForLog?.trapLabels?.[assignedTrap - 1];
                                return (
                                  <div key={idx} className="relative aspect-video w-full border border-slate-200 rounded-lg overflow-hidden bg-slate-950 group">
                                    {isVideoUrl(media) ? (
                                      <video src={media} controls className="w-full h-full object-cover" />
                                    ) : (
                                      <img src={media} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                                    )}

                                    {/* Grease Trap # Badge / Reassign Dropdown */}
                                    <div className="absolute top-1.5 left-1.5 z-10">
                                      {clientTrapCount > 1 ? (
                                        <select
                                          value={assignedTrap}
                                          onChange={(e) => updateMediaTrapTag('after', idx, Number(e.target.value) || 1)}
                                          className="bg-emerald-600/95 hover:bg-emerald-500 text-white font-mono text-[9px] font-black px-1.5 py-0.5 rounded-md border border-emerald-300/60 shadow-sm cursor-pointer focus:outline-none"
                                          title={language === 'ar' ? 'تغيير رقم المصيدة' : 'Change Grease Trap #'}
                                        >
                                          {trapIndices.map(tNum => (
                                            <option key={tNum} value={tNum} className="bg-slate-900 text-white">
                                              {getTrapDisplayLabel(activeClientForLog, tNum, language === 'ar')}
                                            </option>
                                          ))}
                                        </select>
                                      ) : (
                                        <span className="bg-slate-950/80 text-emerald-300 font-mono text-[8.5px] font-black px-1.5 py-0.5 rounded border border-emerald-500/40">
                                          {getTrapShortBadge(assignedTrap, language === 'ar', assignedLabel)}
                                        </span>
                                      )}
                                    </div>

                                    {afterMediaMeta[idx]?.time12 && (
                                      <div className="absolute bottom-0 inset-x-0 bg-slate-950/85 backdrop-blur-xs text-white text-[9px] px-1.5 py-1 flex items-center justify-between font-mono z-10 border-t border-slate-800">
                                        <span className="flex items-center gap-1 truncate text-slate-200">
                                          <Clock className="w-3 h-3 text-emerald-400 shrink-0" />
                                          <span className="font-bold">{afterMediaMeta[idx].time12}</span>
                                        </span>
                                        {afterMediaMeta[idx]?.time24 && (
                                          <button
                                            type="button"
                                            onClick={() => setTimeOut(afterMediaMeta[idx].time24)}
                                            className="text-[8px] bg-indigo-600 hover:bg-indigo-500 px-1.5 py-0.5 rounded text-white font-sans font-extrabold shrink-0 cursor-pointer"
                                            title={language === 'ar' ? 'تعيين كوقت خروج' : 'Set as Time Out'}
                                          >
                                            {language === 'ar' ? 'خروج' : 'Set Out'}
                                          </button>
                                        )}
                                      </div>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setAfterMedia(afterMedia.filter((_, i) => i !== idx));
                                        setAfterMediaMeta(buildAlignedMediaMeta(afterMedia, afterMediaMeta).filter((_, i) => i !== idx));
                                      }}
                                      className="absolute top-1.5 right-1.5 p-1 bg-black/65 hover:bg-rose-600 rounded-full text-white transition cursor-pointer z-10"
                                      title="Remove file"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </div>
                                );
                              })}
                              
                              {/* Dotted Upload Card for After */}
                              <label className="border-2 border-dashed border-slate-300 hover:border-emerald-500 rounded-lg p-2 bg-white hover:bg-emerald-50/30 flex flex-col items-center justify-center text-center transition cursor-pointer aspect-video group">
                                <Upload className="w-4 h-4 text-slate-400 group-hover:text-emerald-600 transition-colors" />
                                <span className="text-[8px] text-slate-600 group-hover:text-emerald-800 font-black uppercase tracking-wider mt-1">
                                  {clientTrapCount > 1
                                    ? (language === 'ar' ? `إضافة للمصيدة #${selectedAfterTrap}` : `Add for Trap #${selectedAfterTrap}`)
                                    : (language === 'ar' ? 'إضافة وسائط' : 'Add Media')}
                                </span>
                                <span className="text-[7px] text-slate-400">
                                  {language === 'ar' ? 'صورة أو فيديو' : 'Pic or Video'}
                                </span>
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
                    );
                  })()}

                  {/* Client Signature & Sign-off */}
                  <div className="space-y-3 p-3.5 bg-slate-50 border border-slate-300/70 rounded-xl">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 border-b border-slate-100 pb-2">
                      <PenTool className="w-4 h-4 text-slate-400" />
                      {language === 'ar' ? 'توقيع العميل والتحقق' : 'Client Sign-off & Verification'}
                    </p>

                    <div className="space-y-4">
                      {/* Signed / Unsigned selection */}
                      <div className="space-y-1.5">
                        <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">
                          {language === 'ar' ? 'حالة التوقيع' : 'Signature Status'}
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setIsSigned(true)}
                            className={`py-2 rounded-xl text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition border cursor-pointer ${
                              isSigned
                                ? 'bg-indigo-50 text-indigo-700 border-indigo-500 ring-1 ring-indigo-500 font-extrabold'
                                : 'bg-white border-slate-200 text-slate-400 hover:text-slate-600'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" />
                            {language === 'ar' ? 'موقع من العميل' : 'Signed by Client'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setIsSigned(false)}
                            className={`py-2 rounded-xl text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition border cursor-pointer ${
                              !isSigned
                                ? 'bg-amber-50 text-amber-700 border-amber-500 ring-1 ring-amber-500 font-extrabold'
                                : 'bg-white border-slate-200 text-slate-400 hover:text-slate-600'
                            }`}
                          >
                            <AlertTriangle className="w-3.5 h-3.5" />
                            {language === 'ar' ? 'غير موقع / بدون توقيع' : 'Unsigned / No Signature'}
                          </button>
                        </div>
                      </div>

                      {isSigned ? (
                        <div className="space-y-3 animate-fade-in">
                          <div>
                            <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                              {language === 'ar' ? 'اسم ممثل العميل' : 'Client Representative Name'}
                            </label>
                            <input
                              type="text"
                              value={clientSigneeName}
                              onChange={(e) => setClientSigneeName(e.target.value)}
                              placeholder={language === 'ar' ? 'مثال: أحمد محمود (مدير المطعم)' : 'e.g. John Doe (Restaurant Manager)'}
                              className="w-full px-4 py-2 bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 text-xs text-slate-800 font-medium"
                              required={logStatus === 'done' && isSigned}
                            />
                          </div>

                          {/* Signature Box */}
                          <div className="space-y-1.5">
                            <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">
                              {language === 'ar' ? 'توقيع العميل' : 'Client Signature'}
                            </span>
                            
                            {!isEditingSignature && clientSignature ? (
                              <div className="border border-slate-200 rounded-lg p-2 bg-white flex flex-col items-center justify-center relative">
                                <img src={clientSignature} alt="Client Signature" className="max-h-24 object-contain" referrerPolicy="no-referrer" />
                                <button
                                  type="button"
                                  onClick={() => setIsEditingSignature(true)}
                                  className="absolute top-1.5 right-1.5 inline-flex items-center gap-1 px-2.5 py-1 text-[8px] font-extrabold uppercase tracking-wider bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md transition cursor-pointer border border-slate-200"
                                >
                                  <PenTool className="w-3 h-3" />
                                  <span>{language === 'ar' ? 'إعادة التوقيع' : 'Resign'}</span>
                                </button>
                              </div>
                            ) : (
                              <div className="space-y-2">
                                <div className="relative border border-slate-300 rounded-lg bg-white overflow-hidden">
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
                                    className="absolute bottom-1.5 right-1.5 text-[8px] font-extrabold uppercase tracking-wider bg-slate-100 hover:bg-rose-50 text-slate-500 hover:text-rose-600 px-2 py-1 rounded transition border border-slate-200 cursor-pointer"
                                  >
                                    {language === 'ar' ? 'مسح التوقيع' : 'Clear Pad'}
                                  </button>
                                </div>
                                
                                <p className="text-[9px] text-slate-400 italic">
                                  {language === 'ar'
                                    ? '* اطلب من العميل رسم التوقيع على شاشة الهاتف داخل المربع أعلاه.'
                                    : '*Ask client to draw signature on phone screen inside box above.'}
                                </p>
                              </div>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-3 animate-fade-in">
                          <div>
                            <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                              {language === 'ar' ? 'سبب عدم التوقيع' : 'Reason for Not Signing'}
                            </label>
                            <select
                              value={unsignedReasonCategory}
                              onChange={(e) => setUnsignedReasonCategory(e.target.value)}
                              className="w-full px-4 py-2 bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 text-xs text-slate-800 font-bold"
                              required={logStatus === 'done' && !isSigned}
                            >
                              <option value="Client is not available at the location">
                                {language === 'ar' ? 'العميل غير متواجد في الموقع' : 'Client is not available at the location'}
                              </option>
                              <option value="Location is not open">
                                {language === 'ar' ? 'الموقع غير مفتوح' : 'Location is not open'}
                              </option>
                              <option value="Representative refused to sign / busy">
                                {language === 'ar' ? 'الممثل رفض التوقيع / مشغول' : 'Representative refused to sign / busy'}
                              </option>
                              <option value="Unattended key-box / lock-box access">
                                {language === 'ar' ? 'الدخول عبر صندوق المفاتيح الذاتي' : 'Unattended key-box / lock-box access'}
                              </option>
                              <option value="Other / Custom Reason">
                                {language === 'ar' ? 'سبب آخر / مخصص' : 'Other / Custom Reason'}
                              </option>
                            </select>
                          </div>

                          <div>
                            <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                              {language === 'ar' ? 'توضيح إضافي / تفاصيل مخصصة' : 'Additional Explanation / Custom Details'}
                            </label>
                            <input
                              type="text"
                              value={unsignedReasonDetails}
                              onChange={(e) => setUnsignedReasonDetails(e.target.value)}
                              placeholder={language === 'ar' ? 'اكتب التوضيح المخصص هنا...' : 'Type custom explanation here...'}
                              className="w-full px-4 py-2 bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 text-xs text-slate-800 font-medium"
                              required={logStatus === 'done' && !isSigned && unsignedReasonCategory === 'Other / Custom Reason'}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {logStatus === 'rescheduled' && (
                <div className="space-y-2 pt-1 animate-fade-in">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5 flex items-center gap-1.5 text-indigo-600 font-bold">
                    <Calendar className="w-4 h-4 text-indigo-500" />
                    {language === 'ar' ? 'التاريخ الجديد المعدل للخدمة' : 'New Adjusted Service Date'}
                  </label>
                  <input
                    type="date"
                    value={rescheduledDate}
                    onChange={(e) => setRescheduledDate(e.target.value)}
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 text-xs text-slate-800"
                    required
                  />
                  <p className="text-[10px] text-slate-400 leading-normal">
                    {language === 'ar'
                      ? 'سيتم نقل موعد التنظيف هذا في جدول المواعيد إلى التاريخ المحدد أعلاه.'
                      : 'This cleaning event will be shifted on the schedule board to the date selected above.'}
                  </p>
                </div>
              )}

              {/* Grease Trap Issue Reporting & Notifications Section */}
              <div className={`p-4 rounded-2xl border transition-all space-y-3 font-sans ${
                hasIssue 
                  ? 'bg-rose-50/90 border-rose-300 ring-1 ring-rose-300 shadow-xs' 
                  : 'bg-slate-50 border-slate-200'
              }`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className={`p-2 rounded-xl transition ${hasIssue ? 'bg-rose-600 text-white shadow-xs' : 'bg-slate-200 text-slate-600'}`}>
                      <AlertTriangle className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="block text-xs font-black uppercase tracking-wider text-slate-800 font-sans">
                        {language === 'ar' ? 'الإبلاغ عن عطل / مشكلة في مصيدة الدهون' : 'Report Grease Trap Issue'}
                      </span>
                      <span className="block text-[10px] font-medium text-slate-500">
                        {language === 'ar' ? 'إخطار الإدارة والعميل فوراً بوجود انسداد أو تلف' : 'Notify Management & Client of drainage/trap issues'}
                      </span>
                    </div>
                  </div>

                  {/* Toggle Button */}
                  <button
                    type="button"
                    onClick={() => {
                      const next = !hasIssue;
                      setHasIssue(next);
                      if (next && issueTypes.length === 0) {
                        setIssueTypes(['BLOCKAGE ON GREASE TRAP']);
                      }
                    }}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                      hasIssue ? 'bg-rose-600' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                        hasIssue ? (language === 'ar' ? '-translate-x-5' : 'translate-x-5') : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {hasIssue && (
                  <div className="space-y-3.5 pt-3 border-t border-rose-200/80 animate-fade-in">
                    {/* Category Selection */}
                    <div className="space-y-1.5">
                      <label className="block text-[9.5px] font-extrabold uppercase tracking-wider text-rose-950 font-sans">
                        {language === 'ar' ? 'حدد نوع العطل / المشكلة (يمكن اختيار أكثر من خيار):' : 'Select Specific Issue Types:'}
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {[
                          { id: 'BLOCKAGE ON MAIN DRAINAGE', labelEn: 'Blockage on Main Drainage', labelAr: 'انسداد في شبكة الصرف الرئيسية' },
                          { id: 'DAMAGED GREASE TRAP', labelEn: 'Damaged Grease Trap', labelAr: 'تلف / كسر في مصيدة الدهون' },
                          { id: 'BLOCKAGE ON GREASE TRAP', labelEn: 'Blockage on Grease Trap', labelAr: 'انسداد في مصيدة الدهون' },
                          { id: 'HIGH OIL & GREASE OVERFLOW', labelEn: 'High Oil & Grease Overflow', labelAr: 'فيضان زيوت وشحوم زائد' },
                          { id: 'ODOR / LEAKAGE DETECTED', labelEn: 'Odor / Leakage Detected', labelAr: 'تسريب أو روائح كريهة جداً' },
                          { id: 'MISSING BAFFLE / COVER', labelEn: 'Missing Baffle or Cover', labelAr: 'حاجز أو غطاء مفقود / مكسور' },
                          { id: 'OTHER ISSUE', labelEn: 'Other Custom Issue', labelAr: 'مشكلة أخرى غير مذكورة' }
                        ].map((type) => {
                          const isSelected = issueTypes.includes(type.id);
                          return (
                            <button
                              type="button"
                              key={type.id}
                              onClick={() => {
                                if (isSelected) {
                                  setIssueTypes(issueTypes.filter(t => t !== type.id));
                                } else {
                                  setIssueTypes([...issueTypes, type.id]);
                                }
                              }}
                              className={`p-2.5 rounded-xl text-left text-xs font-bold transition flex items-start gap-2 border cursor-pointer ${
                                isSelected
                                  ? 'bg-rose-600 text-white border-rose-700 shadow-xs'
                                  : 'bg-white text-slate-700 border-rose-200 hover:bg-rose-100/50'
                              }`}
                            >
                              <div className={`w-3.5 h-3.5 rounded mt-0.5 flex items-center justify-center border shrink-0 ${
                                isSelected ? 'bg-white text-rose-600 border-white' : 'border-slate-300 bg-slate-50'
                              }`}>
                                {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                              </div>
                              <span className="leading-tight text-[11px]">
                                {language === 'ar' ? type.labelAr : type.labelEn}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Severity Selector */}
                    <div className="space-y-1.5">
                      <label className="block text-[9.5px] font-extrabold uppercase tracking-wider text-rose-950 font-sans">
                        {language === 'ar' ? 'درجة الخطورة الأهمية:' : 'Issue Severity Level:'}
                      </label>
                      <div className="grid grid-cols-4 gap-2 text-center">
                        {[
                          { id: 'low', labelEn: 'Low', labelAr: 'منخفضة' },
                          { id: 'medium', labelEn: 'Medium', labelAr: 'متوسطة' },
                          { id: 'high', labelEn: 'High', labelAr: 'عالية' },
                          { id: 'critical', labelEn: 'CRITICAL', labelAr: 'طوارئ' }
                        ].map((sev) => (
                          <button
                            type="button"
                            key={sev.id}
                            onClick={() => setIssueSeverity(sev.id as any)}
                            className={`py-2 px-1 rounded-xl text-[10px] font-black uppercase tracking-wider transition border cursor-pointer ${
                              issueSeverity === sev.id
                                ? 'bg-rose-700 text-white border-rose-900 ring-2 ring-rose-400 shadow-xs'
                                : 'bg-white text-slate-600 border-rose-200 hover:bg-rose-100/40'
                            }`}
                          >
                            {language === 'ar' ? sev.labelAr : sev.labelEn}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Detailed Notes */}
                    <div className="space-y-1">
                      <label className="block text-[9.5px] font-extrabold uppercase tracking-wider text-rose-950 font-sans">
                        {language === 'ar' ? 'تفاصيل الملاحظات والتوصيات الموجهة للإدارة والعميل:' : 'Issue Description & Technical Recommendations:'}
                      </label>
                      <textarea
                        rows={2}
                        value={issueDetails}
                        onChange={(e) => setIssueDetails(e.target.value)}
                        placeholder={language === 'ar' ? 'اكتب وصف العطل بالتفصيل والإجراء المطلوبة...' : 'Type detailed issue description and suggested corrective action...'}
                        className="w-full p-2.5 bg-white border border-rose-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-rose-500 text-xs text-slate-800 font-medium"
                      />
                    </div>

                    {/* Damage Photos Attachment for Visit / Damage Report */}
                    <div className="space-y-2 pt-2 border-t border-rose-200/80">
                      <div className="flex items-center justify-between">
                        <label className="block text-[9.5px] font-extrabold uppercase tracking-wider text-rose-950 font-sans">
                          {language === 'ar' ? 'صور توثيق العطل والتلف (Damage Photos):' : 'Attach Damage & Defect Photos:'}
                        </label>
                        <span className="text-[9px] font-mono font-bold text-rose-700 bg-rose-100 px-2 py-0.5 rounded-md">
                          {damageMedia.length} {language === 'ar' ? 'صور مرفقة' : 'photos'}
                        </span>
                      </div>

                      {/* Damage Photo Upload Input & Trigger */}
                      {(() => {
                        const targetCid = isNewLogForm ? newLogClientId : selectedService?.client?.id;
                        const activeClientForLog = clients.find(c => c.id === targetCid) || selectedService?.client;
                        const clientTrapCount = getClientTrapCount(activeClientForLog);
                        const trapIndices = Array.from({ length: clientTrapCount }, (_, i) => i + 1);
                        return (
                          <>
                            <input
                              type="file"
                              multiple
                              accept="image/*"
                              onChange={(e) => handleMediaUpload(e, 'damage')}
                              className="hidden"
                              id="damage-photos-input"
                            />
                            
                            {clientTrapCount > 1 && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[9.5px] font-bold text-rose-900">
                                  {language === 'ar' ? 'اختر المصيدة المصابة:' : 'Tag damage photo to:'}
                                </span>
                                {trapIndices.map(tNum => (
                                  <button
                                    key={tNum}
                                    type="button"
                                    onClick={() => setSelectedDamageTrap(tNum)}
                                    className={`px-2 py-0.5 rounded-lg text-[10px] font-black font-mono transition cursor-pointer ${
                                      selectedDamageTrap === tNum
                                        ? 'bg-rose-600 text-white shadow-2xs'
                                        : 'bg-white border border-rose-200 text-rose-900 hover:bg-rose-50'
                                    }`}
                                  >
                                    {getTrapDisplayLabel(activeClientForLog, tNum, language === 'ar')}
                                  </button>
                                ))}
                              </div>
                            )}

                            <div className="flex flex-wrap gap-2">
                              <label
                                htmlFor="damage-photos-input"
                                className="flex items-center gap-2 px-3 py-2 bg-white hover:bg-rose-100/60 border-2 border-dashed border-rose-300 rounded-xl text-xs font-bold text-rose-900 transition cursor-pointer shadow-2xs"
                              >
                                <Camera className="w-4 h-4 text-rose-600" />
                                <span>
                                  {clientTrapCount > 1
                                    ? (language === 'ar' ? `إرفاق صورة عطل (مصيدة #${selectedDamageTrap})` : `Add Damage Photo (Trap #${selectedDamageTrap})`)
                                    : (language === 'ar' ? 'إرفاق صور العطل / الكسر' : 'Add Damage Photos')}
                                </span>
                              </label>
                            </div>

                            {/* Damage Photos Previews */}
                            {damageMedia.length > 0 && (
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                                {damageMedia.map((photo, pIdx) => {
                                  const dTrap = damageMediaMeta[pIdx]?.trapNumber;
                                  return (
                                    <div key={pIdx} className="relative group rounded-xl overflow-hidden border border-rose-300 bg-rose-900/10 aspect-video shadow-2xs">
                                      <img
                                        src={photo}
                                        alt={`Damage ${pIdx + 1}`}
                                        onClick={() => setPhotoInspectorModal({ isOpen: true, photoUrl: photo, caption: `Damage Report Photo #${pIdx + 1}${dTrap ? ` - Trap #${dTrap}` : ''}` })}
                                        className="w-full h-full object-cover cursor-pointer hover:opacity-95 transition"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setDamageMedia(damageMedia.filter((_, i) => i !== pIdx));
                                          setDamageMediaMeta(damageMediaMeta.filter((_, i) => i !== pIdx));
                                        }}
                                        className="absolute top-1 right-1 p-1 bg-black/70 hover:bg-rose-600 rounded-full text-white transition cursor-pointer z-10"
                                        title="Delete Photo"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                      </button>
                                      <span className="absolute bottom-1 left-1 px-1.5 py-0.5 bg-black/70 text-white text-[8px] font-mono rounded">
                                        {dTrap ? getTrapShortBadge(dTrap, language === 'ar', damageMediaMeta[pIdx]?.trapLabel) : `#${pIdx + 1}`}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </>
                        );
                      })()}
                    </div>

                    {/* Instant Notification Toggles */}
                    <div className="pt-2 border-t border-rose-200/80 space-y-2">
                      <span className="block text-[9px] font-black uppercase tracking-wider text-rose-950 font-sans">
                        {language === 'ar' ? 'خيارات إرسال التنبيهات الفورية:' : 'Instant Alert Dispatch Settings:'}
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <label className="flex items-center gap-2 bg-white p-2.5 rounded-xl border border-rose-200 cursor-pointer shadow-2xs">
                          <input
                            type="checkbox"
                            checked={notifyManagement}
                            onChange={(e) => setNotifyManagement(e.target.checked)}
                            className="w-4 h-4 text-rose-600 rounded focus:ring-rose-500"
                          />
                          <span className="text-[11px] font-bold text-slate-800 flex items-center gap-1.5">
                            <Bell className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                            {language === 'ar' ? 'إخطار إدارة الشركة' : 'Notify Management'}
                          </span>
                        </label>

                        <label className="flex items-center gap-2 bg-white p-2.5 rounded-xl border border-rose-200 cursor-pointer shadow-2xs">
                          <input
                            type="checkbox"
                            checked={notifyClient}
                            onChange={(e) => setNotifyClient(e.target.checked)}
                            className="w-4 h-4 text-rose-600 rounded focus:ring-rose-500"
                          />
                          <span className="text-[11px] font-bold text-slate-800 flex items-center gap-1.5">
                            <Send className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                            {language === 'ar' ? 'إخطار العميل في البوابة' : 'Notify Client Portal'}
                          </span>
                        </label>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Comments Field */}
              <div className="space-y-2">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {language === 'ar' ? 'التعليقات وملاحظات العمليات' : 'Comments & Operations Remarks'}
                </label>
                <textarea
                  value={comments}
                  onChange={(e) => setComments(e.target.value)}
                  placeholder={language === 'ar' ? 'مثال: تم تنظيف جميع فلاتر الشحوم، والتحقق من ملاحظات العميل' : 'e.g. Cleared all drainage filters, verified client feedback, received receipt confirmation'}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 text-xs text-slate-800 h-20 resize-none"
                />
              </div>

              {/* Warning about off-day conflict if we are setting 'done' or 'rescheduled'/empty */}
              {selectedService.isOffDay && logStatus !== 'cancelled' && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex gap-2.5 text-amber-800 text-[11px] leading-relaxed">
                  <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold">{language === 'ar' ? 'تنبيه تعارض التاريخ:' : 'Date conflict notice:'}</span> {language === 'ar' ? `هذا التاريخ مسجل كعطلة رسمية للشركة (${selectedService.offDayReason}). قد يتطلب تعيين خدمة في هذا اليوم مراجعة توفر طاقم العمل.` : `This date is registered as a company off-day (${selectedService.offDayReason}). Marking this service as Done or Rescheduling on this day may require double checking staff availability.`}
                  </div>
                </div>
              )}

              </fieldset>

              {/* Submit footer buttons */}
              <div className="pt-4 flex flex-col gap-3 border-t border-slate-100 shrink-0">
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setShowModal(false);
                      setSelectedService(null);
                    }}
                    className="flex-1 py-3 border border-slate-200 hover:bg-slate-50 text-slate-500 rounded-xl text-[10px] font-bold uppercase tracking-widest transition cursor-pointer"
                  >
                    {language === 'ar' ? (userRole === 'accountant' ? 'إغلاق النافذة' : 'إلغاء التغييرات') : (userRole === 'accountant' ? 'Close Window' : 'Discard Changes')}
                  </button>
                  {userRole !== 'accountant' && (
                    <button
                      type="submit"
                      disabled={isSaving}
                      className="flex-1 py-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-[10px] font-bold uppercase tracking-widest transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {isSaving ? (language === 'ar' ? 'جاري الحفظ...' : 'Saving...') : (language === 'ar' ? 'حفظ سجل اللوجستيات' : 'Save Logistics Record')}
                    </button>
                  )}
                </div>

                {userRole !== 'accountant' && selectedService?.log?.id && !selectedService.log.id.startsWith('synth_log_') && (
                  <div className="pt-2 border-t border-dashed border-slate-100">
                    {showDeleteConfirm ? (
                      <div className="flex flex-col sm:flex-row items-center gap-2 bg-rose-50/55 border border-rose-100 rounded-xl p-2 px-3">
                        <span className="text-[9px] font-extrabold text-rose-600 uppercase font-mono mr-auto leading-none text-center sm:text-left py-1">
                          {language === 'ar' ? '⚠️ تأكيد الحذف؟ لا يمكن التراجع عن هذا الإجراء!' : '⚠️ Confirm Delete? This action cannot be undone!'}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setShowDeleteConfirm(false)}
                            className="px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-500 rounded-lg text-[9px] font-bold uppercase tracking-wider transition cursor-pointer"
                          >
                            {language === 'ar' ? 'إلغاء' : 'Cancel'}
                          </button>
                          <button
                            type="button"
                            onClick={handleDeleteLog}
                            disabled={isDeleting}
                            className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[9px] font-bold uppercase tracking-wider transition cursor-pointer disabled:opacity-50"
                          >
                            {isDeleting ? (language === 'ar' ? 'جاري الحذف...' : 'Deleting...') : (language === 'ar' ? 'نعم، احذف' : 'Yes, Delete')}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowDeleteConfirm(true)}
                        className="w-full py-2 border border-rose-200 hover:border-rose-300 hover:bg-rose-50/20 text-rose-600 hover:text-rose-700 rounded-xl text-[9px] font-black uppercase tracking-widest transition cursor-pointer"
                      >
                        {language === 'ar' ? 'حذف تقرير الخدمة' : 'Delete Service Log'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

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

            {/* Printable Document Area */}
            <div id="job-card-print-area" className="flex-1 overflow-y-auto p-8 space-y-6 print:overflow-visible" dir={jobCardLang === 'ar' ? 'rtl' : 'ltr'}>
              {/* Certificate Header with Company Logo */}
              <div className="border-b-2 border-slate-900 pb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <WingiLogo size="sm" showTagline={false} className="shrink-0" />
                  <div className="space-y-0.5">
                    <h1 className="text-xl font-black text-slate-900 tracking-tight leading-none uppercase">
                      {jobCardLang === 'ar' ? 'وينجي لتنظيف مصائد الدهون' : 'Wingi solutions for grease traps cleaning'}
                    </h1>
                    <p className="text-[9px] font-bold uppercase tracking-widest text-indigo-600 leading-normal">
                      {jobCardLang === 'ar' ? 'شهادة إرسال وإنجاز الخدمة الرسمية' : 'Official Service Dispatch Certificate'}
                    </p>
                    <p className="text-[8px] text-slate-400 font-bold uppercase tracking-widest leading-none mt-0.5">
                      {jobCardLang === 'ar' ? 'الحلول الذكية لإدارة النفايات وحماية البيئة' : 'Smart Environmental & Waste Solutions'}
                    </p>
                  </div>
                </div>
                <div className={jobCardLang === 'ar' ? 'text-right sm:text-left' : 'text-left sm:text-right'}>
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-50 border border-emerald-200 text-emerald-800 text-[9px] font-extrabold uppercase tracking-widest rounded-full select-none">
                    <Check className="w-3.5 h-3.5 stroke-[3px]" />
                    <span>{jobCardLang === 'ar' ? 'تم اعتماد العمل وإنجازه' : 'Job Certified'}</span>
                  </span>
                  <p className="text-[10px] font-mono font-semibold text-slate-400 mt-1.5">
                    {jobCardViewMode === 'accountant' 
                      ? `${jobCardLang === 'ar' ? 'الرقم التعريفي للمستند' : 'ID'}: WNG-JC-${selectedService.id.replace('-', '').substring(0, 12).toUpperCase()}` 
                      : `${jobCardLang === 'ar' ? 'مرجع العمل' : 'Job Ref'}: #WNG-${selectedService.id.substring(0, 8).toUpperCase()}`}
                  </p>
                </div>
              </div>

              {/* Service Status Ribbon banner */}
              <div className="bg-slate-50 border border-slate-200 p-4.5 rounded-xl flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-full bg-emerald-600 text-white flex items-center justify-center font-black shadow-md shrink-0 select-none">
                  ✓
                </div>
                <div>
                  <h3 className="text-xs font-black text-slate-900 uppercase tracking-wide">
                    {jobCardLang === 'ar' ? 'شهادة نظافة وسلامة مصيدة الدهون والمصارف' : 'Certificate of Grease Trap Cleanliness'}
                  </h3>
                  <p className="text-[10px] text-slate-500 leading-normal mt-0.5">
                    {jobCardLang === 'ar' 
                      ? 'تشهد هذه الوثيقة الرسمية بأن البنية التحتية لمصيدة الدهون والشبكة الملحقة بموقع العميل قد تم خدمتها، تفريغها، وتنظيفها بالكامل وفق أعلى بروتوكولات وشروط عمليات وينجي للحلول البيئية.' 
                      : 'This document certifies that the commercial grease trap/drainage infrastructure on the client site has been thoroughly serviced, cleared, and validated under Wingi operations protocols.'}
                  </p>
                </div>
              </div>

              {/* Information Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 border-b border-slate-100 pb-6">
                {/* Client Information */}
                <div className="space-y-2">
                  <h4 className="text-[9px] font-bold uppercase tracking-widest text-indigo-600 border-b border-indigo-100 pb-1">
                    {jobCardLang === 'ar' 
                      ? (jobCardViewMode === 'accountant' ? 'بيانات موقع العميل وسجلات المحاسبة' : 'معلومات وموقع العميل') 
                      : (jobCardViewMode === 'accountant' ? 'Client Location Metadata' : 'Client & Site Location')}
                  </h4>
                  <div className="space-y-1 text-xs">
                    <p className="font-extrabold text-slate-800 uppercase tracking-wide">{selectedService.client.name}</p>
                    <p className="text-slate-500 font-medium">{selectedService.client.location}</p>
                    <p className="text-slate-400 font-medium">
                      {jobCardLang === 'ar' ? 'الهاتف' : 'Phone'}: {[selectedService.client.phone, ...(selectedService.client.additionalPhones || [])].join(', ')}
                    </p>
                  </div>
                </div>

                {/* Operations & Dispatch Information */}
                <div className="space-y-2">
                  <h4 className="text-[9px] font-bold uppercase tracking-widest text-indigo-600 border-b border-indigo-100 pb-1">
                    {jobCardLang === 'ar' 
                      ? (jobCardViewMode === 'accountant' ? 'تفاصيل إرسال وتوقيت العملية' : 'توقيت وجدول الخدمة') 
                      : (jobCardViewMode === 'accountant' ? 'Service Dispatch Info' : 'Service Schedule & Timing')}
                  </h4>
                  <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 text-[11px] text-slate-600">
                    <div>
                      <span className="block text-[8px] font-bold uppercase text-slate-400">
                        {jobCardLang === 'ar' ? 'التاريخ المجدول' : 'Scheduled Date'}
                      </span>
                      <span className="font-mono font-bold text-slate-800">{formatDateTimeDDMMYYYY(selectedService.originalDateStr, selectedService.log.timeIn)}</span>
                    </div>
                    <div>
                      <span className="block text-[8px] font-bold uppercase text-slate-400">
                        {jobCardLang === 'ar' ? 'تاريخ التنفيذ' : 'Execution Date'}
                      </span>
                      <span className="font-mono font-bold text-slate-800">
                        {formatDateTimeDDMMYYYY(selectedService.log.updatedAt || selectedService.originalDateStr, selectedService.log.timeOut || selectedService.log.timeIn)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[8px] font-bold uppercase text-slate-400">
                        {jobCardLang === 'ar' ? 'وقت الدخول' : 'Arrival (Time In)'}
                      </span>
                      <span className="font-mono font-semibold text-slate-800">{selectedService.log.timeIn || '00:00'}</span>
                    </div>
                    <div>
                      <span className="block text-[8px] font-bold uppercase text-slate-400">
                        {jobCardLang === 'ar' ? 'وقت الخروج' : 'Departure (Time Out)'}
                      </span>
                      <span className="font-mono font-semibold text-slate-800">{selectedService.log.timeOut || '08:00'}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Service Type Details Section */}
              <div className={`grid grid-cols-1 ${jobCardViewMode === 'accountant' ? 'md:grid-cols-2' : ''} gap-6 border-b border-slate-100 pb-6`}>
                <div>
                  <span className="block text-[8px] font-bold uppercase text-slate-400 mb-1">
                    {jobCardLang === 'ar' ? 'فئة الخدمة المقدمة' : 'Service category'}
                  </span>
                  <span className={`inline-block text-[10px] font-extrabold tracking-widest uppercase px-3 py-1 border rounded-md select-none ${getServiceColor(selectedService.client.serviceType)}`}>
                    {jobCardLang === 'ar' ? getServiceLabelAr(selectedService.client.serviceType) : getServiceLabel(selectedService.client.serviceType)}
                  </span>
                </div>
                {jobCardViewMode === 'accountant' && (
                  <div>
                    <span className="block text-[8px] font-bold uppercase text-slate-400 mb-1">
                      {jobCardLang === 'ar' ? 'سعر اشتراك الدورة الواحدة' : 'Subscription Price per Clean'}
                    </span>
                    <span className="text-sm font-extrabold text-slate-800 font-mono">
                      د.إ {selectedService.client.pricePerClean}
                    </span>
                  </div>
                )}
              </div>

              {/* Proof of Service (Before & After Pictures/Videos) */}
              <div className="space-y-3">
                {(() => {
                  const rawBefore = Array.from(new Set([
                    selectedService.log?.beforePicture,
                    ...(selectedService.log?.beforeMedia || [])
                  ].filter(Boolean))) as string[];

                  const rawAfter = Array.from(new Set([
                    selectedService.log?.afterPicture,
                    ...(selectedService.log?.afterMedia || [])
                  ].filter(Boolean))) as string[];

                  const availableCardTraps = Array.from(new Set([
                    ...(selectedService.log?.beforeMediaMeta || []).map(m => m.trapNumber).filter((n): n is number => !!n),
                    ...(selectedService.log?.afterMediaMeta || []).map(m => m.trapNumber).filter((n): n is number => !!n),
                  ])).sort((a, b) => a - b);

                  const beforeImages = jobCardTrapFilter === 'all'
                    ? rawBefore
                    : rawBefore.filter((media, idx) => resolveMediaTrapInfo(selectedService.log, 'before', media, idx).trapNumber === jobCardTrapFilter);

                  const afterImages = jobCardTrapFilter === 'all'
                    ? rawAfter
                    : rawAfter.filter((media, idx) => resolveMediaTrapInfo(selectedService.log, 'after', media, idx).trapNumber === jobCardTrapFilter);

                  return (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-100 pb-1.5">
                        <h4 className="text-[9px] font-bold uppercase tracking-widest text-indigo-600">
                          {jobCardLang === 'ar' ? 'الصور والوسائط الرقمية لإثبات جودة الخدمة (قبل وبعد)' : 'Before & After Service Proof Media'}
                        </h4>
                        {availableCardTraps.length > 1 && (
                          <div className="flex flex-wrap items-center gap-1 no-print">
                            <button
                              type="button"
                              onClick={() => setJobCardTrapFilter('all')}
                              className={`px-2 py-0.5 rounded-md text-[9px] font-black font-mono cursor-pointer transition ${
                                jobCardTrapFilter === 'all' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                              }`}
                            >
                              {jobCardLang === 'ar' ? 'الكل' : 'All Traps'}
                            </button>
                            {availableCardTraps.map(tNum => (
                              <button
                                key={tNum}
                                type="button"
                                onClick={() => setJobCardTrapFilter(tNum)}
                                className={`px-2 py-0.5 rounded-md text-[9px] font-black font-mono cursor-pointer transition ${
                                  jobCardTrapFilter === tNum ? 'bg-amber-600 text-white' : 'bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100'
                                }`}
                              >
                                {jobCardLang === 'ar' ? `مصيدة #${tNum}` : `Trap #${tNum}`}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 font-sans">
                        {/* Before */}
                        <div className="border border-slate-200 rounded-xl p-3 bg-slate-50 flex flex-col space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[9px] font-black uppercase text-amber-700 tracking-wide font-sans">
                              {jobCardLang === 'ar' ? 'حالة الموقع قبل بدء العمل' : 'BEFORE OPERATIONS'} ({beforeImages.length})
                            </span>
                          </div>
                          {beforeImages.length > 0 ? (
                            <div className={`grid ${beforeImages.length === 1 ? 'grid-cols-1' : 'grid-cols-2'} gap-2`}>
                              {beforeImages.map((media, idx) => {
                                const trapInfo = resolveMediaTrapInfo(selectedService.log, 'before', media, idx);
                                return (
                                  <div key={idx} className="h-44 sm:h-52 w-full bg-slate-900 border border-slate-200 rounded-lg overflow-hidden flex items-center justify-center p-1 relative">
                                    {isVideoUrl(media) ? (
                                      <video src={media} controls className="w-full h-full object-contain" />
                                    ) : (
                                      <img src={media} alt={`Before clean ${idx + 1}`} className="w-full h-full object-contain select-none" referrerPolicy="no-referrer" />
                                    )}
                                    {trapInfo.trapNumber && (
                                      <span className="absolute top-1.5 left-1.5 bg-amber-600/95 text-white text-[8px] font-mono font-black px-1.5 py-0.5 rounded shadow">
                                        {getTrapShortBadge(trapInfo.trapNumber, jobCardLang === 'ar', trapInfo.trapLabel)}
                                      </span>
                                    )}
                                    <span className="absolute bottom-1.5 left-1.5 bg-slate-950/80 text-amber-300 text-[8px] font-mono font-black px-1.5 py-0.5 rounded">
                                      BEFORE #{idx + 1}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="h-28 w-full bg-white border border-dashed border-slate-200 rounded-lg flex flex-col items-center justify-center text-slate-400">
                              <span className="text-[10px] font-bold uppercase tracking-wider">
                                {jobCardLang === 'ar' ? 'لا يوجد صور قبل العمل' : 'No proof uploaded'}
                              </span>
                            </div>
                          )}
                        </div>

                        {/* After */}
                        <div className="border border-slate-200 rounded-xl p-3 bg-slate-50 flex flex-col space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[9px] font-black uppercase text-emerald-700 tracking-wide font-sans">
                              {jobCardLang === 'ar' ? 'حالة الموقع بعد اكتمال الخدمة' : 'AFTER OPERATIONS'} ({afterImages.length})
                            </span>
                          </div>
                          {afterImages.length > 0 ? (
                            <div className={`grid ${afterImages.length === 1 ? 'grid-cols-1' : 'grid-cols-2'} gap-2`}>
                              {afterImages.map((media, idx) => {
                                const trapInfo = resolveMediaTrapInfo(selectedService.log, 'after', media, idx);
                                return (
                                  <div key={idx} className="h-44 sm:h-52 w-full bg-slate-900 border border-slate-200 rounded-lg overflow-hidden flex items-center justify-center p-1 relative">
                                    {isVideoUrl(media) ? (
                                      <video src={media} controls className="w-full h-full object-contain" />
                                    ) : (
                                      <img src={media} alt={`After clean ${idx + 1}`} className="w-full h-full object-contain select-none" referrerPolicy="no-referrer" />
                                    )}
                                    {trapInfo.trapNumber && (
                                      <span className="absolute top-1.5 left-1.5 bg-emerald-600/95 text-white text-[8px] font-mono font-black px-1.5 py-0.5 rounded shadow">
                                        {getTrapShortBadge(trapInfo.trapNumber, jobCardLang === 'ar', trapInfo.trapLabel)}
                                      </span>
                                    )}
                                    <span className="absolute bottom-1.5 left-1.5 bg-slate-950/80 text-emerald-300 text-[8px] font-mono font-black px-1.5 py-0.5 rounded">
                                      AFTER #{idx + 1}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="h-28 w-full bg-white border border-dashed border-slate-200 rounded-lg flex flex-col items-center justify-center text-slate-400">
                              <span className="text-[10px] font-bold uppercase tracking-wider">
                                {jobCardLang === 'ar' ? 'لا يوجد صور بعد العمل' : 'No proof uploaded'}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    </>
                  );
                })()}
              </div>

              {/* Grease Trap Reported Issue Block */}
              {selectedService.log.hasIssue && (
                <div className="p-4 bg-rose-50 border-2 border-rose-300 rounded-2xl space-y-2.5 font-sans shadow-xs">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="p-1.5 bg-rose-600 text-white rounded-lg">
                        <AlertTriangle className="w-4 h-4" />
                      </div>
                      <h4 className="text-[10px] font-black uppercase tracking-wider text-rose-900">
                        {jobCardLang === 'ar' ? 'تقرير عطل / ملاحظة حرجة لمصيدة الدهون' : 'Grease Trap Issue Alert & Technical Notice'}
                      </h4>
                    </div>
                    <span className="text-[9px] font-mono font-black uppercase px-2.5 py-0.5 rounded-full bg-rose-600 text-white">
                      {(selectedService.log.issueSeverity || 'HIGH').toUpperCase()} {jobCardLang === 'ar' ? 'خطورة' : 'SEVERITY'}
                    </span>
                  </div>

                  {selectedService.log.issueTypes && selectedService.log.issueTypes.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {selectedService.log.issueTypes.map((type, idx) => (
                        <span key={idx} className="text-[9.5px] font-black bg-rose-100 text-rose-900 border border-rose-300 px-2.5 py-0.5 rounded-md">
                          ⚠️ {type}
                        </span>
                      ))}
                    </div>
                  )}

                  {selectedService.log.issueDetails && (
                    <p className="text-[11px] text-rose-950 font-medium leading-relaxed bg-white/80 p-2.5 rounded-xl border border-rose-200 shadow-2xs">
                      {selectedService.log.issueDetails}
                    </p>
                  )}

                  {/* Attached Damage Photos */}
                  {selectedService.log.damagePhotos && selectedService.log.damagePhotos.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <span className="text-[9px] font-black uppercase tracking-wider text-rose-900 block font-mono">
                        {jobCardLang === 'ar' ? 'صور توثيق العطل المرفقة من الفني:' : 'Technician Attached Defect Photos:'}
                      </span>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {selectedService.log.damagePhotos.map((photo, pIdx) => (
                          <div 
                            key={pIdx} 
                            onClick={() => setPhotoInspectorModal({ isOpen: true, photoUrl: photo, caption: `Damage Inspection Photo #${pIdx + 1}` })}
                            className="relative group rounded-xl overflow-hidden border border-rose-300 aspect-video shadow-2xs cursor-pointer hover:ring-2 hover:ring-rose-400 transition bg-black"
                          >
                            <img src={photo} alt={`Damage photo ${pIdx + 1}`} className="w-full h-full object-cover" />
                            <span className="absolute bottom-1 left-1 px-1.5 py-0.5 bg-black/60 text-white text-[8px] font-mono rounded">
                              #{pIdx + 1}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Remarks Section */}
              {selectedService.log.comments && (
                <div className="space-y-1.5">
                  <h4 className="text-[9px] font-bold uppercase tracking-widest text-indigo-600 border-b border-indigo-100 pb-1">
                    {jobCardLang === 'ar' ? 'ملاحظات وتوجيهات الأخصائي الفني' : 'Specialist Operations Remarks'}
                  </h4>
                  <p className="text-[11px] text-slate-700 leading-relaxed font-medium">
                    {selectedService.log.comments}
                  </p>
                </div>
              )}

              {/* Verification Sign-offs Columns */}
              <div className="grid grid-cols-2 gap-6 pt-4">
                {/* Operations Dispatcher */}
                <div className="border border-slate-200 rounded-xl p-4.5 bg-slate-50/50 flex flex-col justify-between h-40">
                  <div>
                    <h5 className="text-[9px] font-bold uppercase tracking-widest text-slate-500 border-b border-slate-200 pb-1">
                      {jobCardLang === 'ar' ? 'مركز مراقبة العمليات والمطابقة' : 'OPERATIONS CONTROL CENTER'}
                    </h5>
                    <p className="text-[9px] font-extrabold text-emerald-700 uppercase mt-3 tracking-wide bg-emerald-50 border border-emerald-100 px-2 py-1 rounded-md text-center">
                      {jobCardLang === 'ar' ? '✓ معتمد وموثق إلكترونياً' : '✓ ELECTRONICALLY APPROVED'}
                    </p>
                  </div>
                  <div>
                    <span className="block text-[8px] font-bold uppercase text-slate-400">
                      {jobCardLang === 'ar' ? 'سجل نظام وينجي الرقمي الموحد' : 'Wingi Connect System Registry'}
                    </span>
                    <span className="text-[9px] font-mono text-slate-400">
                      {jobCardLang === 'ar' ? 'توقيع وختم النظام المعتمد' : 'SYSTEM STAMP SIGNATURE'}
                    </span>
                  </div>
                </div>

                {/* Client Verification Representative */}
                <div className="border border-slate-200 rounded-xl p-4.5 bg-slate-50/50 flex flex-col justify-between h-40">
                  <div>
                    <h5 className="text-[9px] font-bold uppercase tracking-widest text-slate-500 border-b border-slate-200 pb-1">
                      {jobCardLang === 'ar' ? 'ممثل موقع العميل المفوض' : 'CLIENT SITE REPRESENTATIVE'}
                    </h5>
                    {selectedService.log.isSigned !== false ? (
                      <p className="text-[10px] font-extrabold text-slate-800 mt-2.5 uppercase tracking-wide">
                        {selectedService.log.clientSigneeName || (jobCardLang === 'ar' ? 'تم التوقيع بنجاح' : 'Representative Signed')}
                      </p>
                    ) : (
                      <p className="text-[9px] font-extrabold text-amber-700 mt-2 bg-amber-50 border border-amber-100 px-1.5 py-0.5 rounded text-center uppercase tracking-wide">
                        {jobCardLang === 'ar' ? 'لم يتم التوقيع - تقرير معتمد' : 'Unsigned - System Approved'}
                      </p>
                    )}
                  </div>
                  
                  <div className="flex flex-col items-center justify-center text-center">
                    {selectedService.log.isSigned !== false && selectedService.log.clientSignature ? (
                      <img src={selectedService.log.clientSignature} alt="Signature preview" className="max-h-16 object-contain" referrerPolicy="no-referrer" />
                    ) : selectedService.log.isSigned === false ? (
                      <div className="text-[9px] leading-tight text-amber-600 font-semibold">
                        <span className="block text-[8px] font-black uppercase text-slate-600">{selectedService.log.unsignedReasonCategory}</span>
                        {selectedService.log.unsignedReasonDetails && (
                          <span className="block text-slate-400 italic font-medium mt-0.5">"{selectedService.log.unsignedReasonDetails}"</span>
                        )}
                      </div>
                    ) : (
                      <span className="text-[9px] text-slate-400 italic font-medium">
                        {jobCardLang === 'ar' ? 'لم يتم تسجيل توقيع العميل' : 'No signature captured'}
                      </span>
                    )}
                  </div>

                  <div>
                    <span className="block text-[8px] font-bold uppercase text-slate-400">
                      {jobCardLang === 'ar' ? 'طابع وتوقيت الاعتماد والتحقق' : 'Sign-off Timestamp'}
                    </span>
                    <span className="text-[9px] font-mono text-slate-500">
                      {selectedService.log.isSigned === false ? (jobCardLang === 'ar' ? 'إثبات غير موقع' : 'Unsigned proof') : (selectedService.log.signedAt ? formatDateTimeDDMMYYYY(selectedService.log.signedAt) : (jobCardLang === 'ar' ? 'غير متوفر' : 'N/A'))}
                    </span>
                  </div>
                </div>
              </div>

              {/* Legal Note footer */}
              <div className="border-t border-slate-200 pt-5 text-center">
                <p className="text-[8px] font-bold uppercase tracking-widest text-slate-400 leading-normal">
                  {jobCardLang === 'ar' 
                    ? 'وينجي لتنظيف مصائد الدهون • حلول ذكية ومتكاملة لإدارة النفايات والبيئة والمصارف' 
                    : 'Wingi For Grease Traps Cleaning • Smart Environmental & Waste Management Solutions'}
                </p>
                <p className="text-[8px] font-medium text-slate-400 mt-0.5">
                  {jobCardLang === 'ar' 
                    ? 'تم إنشاء هذا المستند تلقائياً عبر سجل نظام قاعدة بيانات فايرستور الآمن والمحمي.' 
                    : 'Generated automatically on secure Firestore Cloud Platform.'}
                </p>
              </div>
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
                    const formattedServiceDt = formatDateTimeDDMMYYYY(selectedService.originalDateStr, selectedService.log.timeIn);
                    const msg = jobCardLang === 'ar'
                      ? `🛡️ *شهادة تنظيف وصيانة مصيدة الدهون - وينجي للحلول البيئية* 🚚\n\nعزيزي *${client.name}*${branchText}،\n\nنود إعلامكم بإنجاز واعتماد عملية تنظيف وصيانة مصيدة الدهون بفرعكم بنجاح بتاريخ *${formattedServiceDt}*.\n\n✨ *بيانات الخدمة المنجزة:*\n• *نوع الخدمة:* ${client.serviceType}\n• *حالة المطابقة:* نظيفة ومعتمدة إلكترونياً ✓\n• *التوقيت:* ${selectedService.log.timeIn || '00:00'} - ${selectedService.log.timeOut || '08:00'}\n${client.isFranchise ? `• *الفرع:* ${client.branchName || 'Main Branch'}\n` : ''}\n📸 *معاينة الصور والشهادة الرسمية:* ${window.location.origin}\n🔑 *رمز العميل:* \`${client.id}\`\n\nمرفق نسخة PDF رسمية بالشهادة البلدية لتفتيش السلامة والصحة. شكرًا لتعاونكم! 🧼`
                      : `🛡️ *Official Grease Trap Service Certificate - Wingi Solutions* 🚚\n\nHello *${client.name}*${branchText},\n\nOur operations team has completed and certified the scheduled grease trap cleaning and maintenance service on *${formattedServiceDt}*.\n\n✨ *Service Summary:*\n• *Category:* ${client.serviceType}\n• *Compliance Status:* Fully Compliant & Certified ✓\n• *Service Window:* ${selectedService.log.timeIn || '00:00'} - ${selectedService.log.timeOut || '08:00'}\n${client.isFranchise ? `• *Branch:* ${client.branchName || 'Main Branch'}\n` : ''}\n📸 *View Photos & Digital Record:* ${window.location.origin}\n🔑 *Client ID:* \`${client.id}\`\n\nOfficial PDF Compliance Certificate attached for health inspector audits. Thank you! 🧼`;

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
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-[80] animate-fade-in">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full shadow-2xl p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl">
                  <RefreshCw className="w-5 h-5 text-indigo-600" />
                </div>
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    {language === 'ar' ? 'تعديل وإعادة جدولة الزيارة' : 'Reschedule & Shift Visit Date'}
                  </h3>
                  <p className="text-[10px] text-slate-400 font-mono">
                    {rescheduleTarget.client.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRescheduleTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveQuickReschedule} className="space-y-4">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  {language === 'ar' ? 'التاريخ الأصلي للمخطط' : 'Original Scheduled Date'}
                </label>
                <input
                  type="text"
                  disabled
                  value={rescheduleTarget.originalDateStr}
                  className="w-full px-3 py-2 bg-slate-100 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-500 cursor-not-allowed"
                />
              </div>

              <div>
                <label className="block text-[10px] font-extrabold uppercase tracking-wider text-indigo-700 mb-1">
                  {language === 'ar' ? 'تحديد التاريخ الجديد المعدل' : 'Select New Rescheduled Date'}
                </label>
                <input
                  type="date"
                  required
                  value={rescheduleDate}
                  onChange={(e) => setRescheduleDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-indigo-50/50 border border-indigo-200 rounded-xl text-xs font-mono font-bold text-indigo-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    {language === 'ar' ? 'وقت البدء المتوقع' : 'Target Time In'}
                  </label>
                  <input
                    type="time"
                    value={rescheduleTimeIn}
                    onChange={(e) => setRescheduleTimeIn(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                    {language === 'ar' ? 'وقت الانتهاء المتوقع' : 'Target Time Out'}
                  </label>
                  <input
                    type="time"
                    value={rescheduleTimeOut}
                    onChange={(e) => setRescheduleTimeOut(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  {language === 'ar' ? 'سبب التغيير / ملاحظات' : 'Reason / Notes'}
                </label>
                <input
                  type="text"
                  placeholder={language === 'ar' ? 'مثال: بطلب من العميل / صيانة الموقع' : 'e.g. Client requested delay'}
                  value={rescheduleComments}
                  onChange={(e) => setRescheduleComments(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800"
                />
              </div>

              <div className="pt-2 border-t border-slate-100 flex flex-col gap-2">
                {showRescheduleDeleteConfirm ? (
                  <div className="flex items-center justify-between gap-2 bg-rose-50 border border-rose-200 rounded-xl p-2 px-3">
                    <span className="text-[9px] font-extrabold text-rose-600 uppercase font-mono">
                      {language === 'ar' ? '⚠️ تأكيد حذف هذه الزيارة؟' : '⚠️ Confirm Delete Visit?'}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setShowRescheduleDeleteConfirm(false)}
                        className="px-2.5 py-1 bg-white border border-slate-200 hover:bg-slate-50 text-slate-600 rounded-lg text-[9px] font-bold uppercase tracking-wider transition cursor-pointer"
                      >
                        {language === 'ar' ? 'إلغاء' : 'Cancel'}
                      </button>
                      <button
                        type="button"
                        onClick={handleDeleteVisitFromReschedule}
                        disabled={isSavingReschedule}
                        className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[9px] font-bold uppercase tracking-wider transition cursor-pointer disabled:opacity-50"
                      >
                        {language === 'ar' ? 'نعم، احذف' : 'Yes, Delete'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowRescheduleDeleteConfirm(true)}
                    className="w-full py-2 border border-rose-200 hover:border-rose-300 hover:bg-rose-50/20 text-rose-600 hover:text-rose-700 rounded-xl text-[9px] font-black uppercase tracking-widest transition cursor-pointer"
                  >
                    {language === 'ar' ? 'حذف هذه الزيارة من المنهج' : 'Delete This Visit'}
                  </button>
                )}

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setRescheduleTarget(null);
                      setShowRescheduleDeleteConfirm(false);
                    }}
                    className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-[10px] font-bold uppercase tracking-wider transition cursor-pointer"
                  >
                    {language === 'ar' ? 'إلغاء' : 'Cancel'}
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingReschedule}
                    className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[10px] font-bold uppercase tracking-wider transition shadow-md cursor-pointer flex items-center gap-1.5"
                  >
                    {isSavingReschedule && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                    <span>{language === 'ar' ? 'حفظ التعديل' : 'Save Reschedule'}</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ---------------------------------------------------- */}
      {/* FULL-SCREEN DAY / DATE CLIENTS OVERLAY PAGE           */}
      {/* ---------------------------------------------------- */}
      {fullScreenDayDate && (
        <div className="fixed inset-0 z-50 bg-slate-900/95 backdrop-blur-md overflow-y-auto p-3 sm:p-6 lg:p-8 animate-fade-in text-slate-100 flex flex-col min-h-screen">
          <div className="max-w-7xl w-full mx-auto space-y-6 my-auto py-4">
            {/* Header & Back Navigation Banner */}
            <div className="flex flex-col md:flex-row md:items-center justify-between bg-gradient-to-r from-indigo-950 via-slate-900 to-indigo-900 border border-indigo-500/30 p-6 rounded-3xl shadow-2xl gap-4">
              <div className="flex items-center gap-4">
                <div className="p-4 bg-indigo-600/30 border border-indigo-400/40 rounded-2xl text-indigo-300">
                  <Calendar className="w-8 h-8" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] font-mono font-bold uppercase text-indigo-400 bg-indigo-950 border border-indigo-800 px-2.5 py-0.5 rounded-full">
                      {language === 'ar' ? 'معاينة ملء الشاشة' : 'Full-Screen Day View'}
                    </span>
                    <span className="text-[10px] font-extrabold text-emerald-400 bg-emerald-950/80 border border-emerald-800 px-2.5 py-0.5 rounded-full font-mono">
                      {fullScreenDayDate}
                    </span>
                  </div>
                  <h2 className="text-xl sm:text-2xl font-black uppercase tracking-tight text-white mt-1">
                    {(() => {
                      const dateObj = parseLocalDate(fullScreenDayDate);
                      return dateObj.toLocaleDateString(language === 'ar' ? 'ar-AE' : 'en-US', {
                        weekday: 'long',
                        year: 'numeric',
                        month: 'long',
                        day: 'numeric'
                      });
                    })()}
                  </h2>
                  <p className="text-xs text-indigo-200/80 font-medium mt-1">
                    {language === 'ar'
                      ? 'عرض شامل لجميع العملاء المجدولين والمواعيد والتفاصيل المخصصة لهذا اليوم'
                      : 'Comprehensive view of all scheduled clients, appointments, and details for this day'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    setAddCustomDate(fullScreenDayDate);
                    setShowDayAddForm(!showDayAddForm);
                  }}
                  className="flex items-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs uppercase tracking-wider rounded-xl transition shadow-lg cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{language === 'ar' ? 'إضافة زيارة لهذا اليوم' : 'Add Visit to Date'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFullScreenDayDate(null);
                    setShowDayAddForm(false);
                  }}
                  className="flex items-center gap-2 px-5 py-2.5 bg-white/10 hover:bg-white/20 border border-white/20 text-white font-extrabold text-xs uppercase tracking-wider rounded-xl transition shadow-lg cursor-pointer"
                >
                  <X className="w-5 h-5 text-indigo-300" />
                  <span>{language === 'ar' ? 'إغلاق الصفحة' : 'Close Full View'}</span>
                </button>
              </div>
            </div>

            {/* Stats Summary & Client List Body */}
            {(() => {
              const dayVisits = optimizedUpcomingCleans.filter(c => c.currentDateStr === fullScreenDayDate);
              const filteredDayVisits = dayVisits.filter(c => {
                if (dayServiceFilter !== 'all' && c.client.serviceType !== dayServiceFilter) return false;
                if (daySearchQuery) {
                  const q = daySearchQuery.toLowerCase();
                  return (
                    c.client.name.toLowerCase().includes(q) ||
                    (c.client.branchName || '').toLowerCase().includes(q) ||
                    (c.client.id || '').toLowerCase().includes(q)
                  );
                }
                return true;
              });

              const totalClients = dayVisits.length;
              const gtcCount = dayVisits.filter(v => (v.client.serviceType as string).includes('GTC')).length;
              const drainCount = dayVisits.filter(v => (v.client.serviceType as string).includes('DRAINAIGE')).length;
              const maintCount = dayVisits.filter(v => (v.client.serviceType as string).includes('MAINTENANCE')).length;

              return (
                <>
                  {/* Quick Stats Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="bg-slate-800/90 border border-slate-700/80 p-4 rounded-2xl">
                      <span className="text-[10px] font-black uppercase text-indigo-400 block tracking-wider">
                        {language === 'ar' ? 'إجمالي العملاء اليوم' : 'Total Clients Today'}
                      </span>
                      <span className="text-2xl font-black font-mono text-white mt-1 block">
                        {totalClients}
                      </span>
                    </div>
                    <div className="bg-slate-800/90 border border-slate-700/80 p-4 rounded-2xl">
                      <span className="text-[10px] font-black uppercase text-sky-400 block tracking-wider">
                        {language === 'ar' ? 'خدمات تنظيف المصائد (GTC)' : 'GTC Services'}
                      </span>
                      <span className="text-2xl font-black font-mono text-white mt-1 block">
                        {gtcCount}
                      </span>
                    </div>
                    <div className="bg-slate-800/90 border border-slate-700/80 p-4 rounded-2xl">
                      <span className="text-[10px] font-black uppercase text-emerald-400 block tracking-wider">
                        {language === 'ar' ? 'صيانة الصرف الصحي' : 'Drainage Maintenance'}
                      </span>
                      <span className="text-2xl font-black font-mono text-white mt-1 block">
                        {drainCount}
                      </span>
                    </div>
                    <div className="bg-slate-800/90 border border-slate-700/80 p-4 rounded-2xl">
                      <span className="text-[10px] font-black uppercase text-purple-400 block tracking-wider">
                        {language === 'ar' ? 'الصيانة العامة' : 'General Maintenance'}
                      </span>
                      <span className="text-2xl font-black font-mono text-white mt-1 block">
                        {maintCount}
                      </span>
                    </div>
                  </div>

                  {/* Inline Add Visit Form Drawer */}
                  {showDayAddForm && (
                    <div className="bg-indigo-950/90 border border-indigo-500/40 rounded-2xl p-5 space-y-3 animate-fade-in shadow-xl">
                      <div className="flex items-center justify-between border-b border-indigo-800/80 pb-2">
                        <h4 className="text-xs font-black uppercase tracking-wider text-indigo-200 flex items-center gap-2">
                          <Plus className="w-4 h-4 text-emerald-400" />
                          <span>{language === 'ar' ? `إضافة زيارة عميل جديدة لتاريخ ${fullScreenDayDate}` : `Add New Client Visit for ${fullScreenDayDate}`}</span>
                        </h4>
                        <button type="button" onClick={() => setShowDayAddForm(false)} className="text-slate-400 hover:text-white">
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <form onSubmit={handleSaveCustomVisit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
                        <div className="lg:col-span-2">
                          <label className="block text-[10px] font-bold uppercase tracking-wider text-indigo-300 mb-1">
                            {language === 'ar' ? 'اختر العميل:' : 'Select Client:'}
                          </label>
                          <select
                            required
                            value={addCustomClientId}
                            onChange={(e) => setAddCustomClientId(e.target.value)}
                            className="w-full px-3 py-2 bg-slate-900 border border-indigo-700/80 rounded-xl text-xs font-bold text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          >
                            <option value="">{language === 'ar' ? '-- اختر عميل --' : '-- Select Client --'}</option>
                            {clients.map(c => (
                              <option key={c.id} value={c.id}>
                                {c.name} {c.branchName ? `(${c.branchName})` : ''} - {c.id}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-[10px] font-bold uppercase tracking-wider text-indigo-300 mb-1">
                            {language === 'ar' ? 'تاريخ الزيارة:' : 'Visit Date:'}
                          </label>
                          <input
                            type="date"
                            required
                            value={addCustomDate}
                            onChange={(e) => setAddCustomDate(e.target.value)}
                            className="w-full px-3 py-2 bg-slate-900 border border-indigo-700/80 rounded-xl text-xs font-mono font-bold text-white"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-bold uppercase tracking-wider text-indigo-300 mb-1">
                            {language === 'ar' ? 'الوقت المتوقع:' : 'Target Time:'}
                          </label>
                          <div className="flex items-center gap-1">
                            <input
                              type="time"
                              value={addCustomTimeIn}
                              onChange={(e) => setAddCustomTimeIn(e.target.value)}
                              className="w-1/2 px-2 py-2 bg-slate-900 border border-indigo-700/80 rounded-xl text-[10px] font-mono font-bold text-white"
                            />
                            <input
                              type="time"
                              value={addCustomTimeOut}
                              onChange={(e) => setAddCustomTimeOut(e.target.value)}
                              className="w-1/2 px-2 py-2 bg-slate-900 border border-indigo-700/80 rounded-xl text-[10px] font-mono font-bold text-white"
                            />
                          </div>
                        </div>

                        <div>
                          <button
                            type="submit"
                            disabled={isSavingCustomVisit}
                            className="w-full py-2 px-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-[10px] font-extrabold uppercase tracking-wider transition shadow-sm cursor-pointer flex items-center justify-center gap-1"
                          >
                            {isSavingCustomVisit ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                            <span>{language === 'ar' ? 'حفظ الزيارة' : 'Save Visit'}</span>
                          </button>
                        </div>
                      </form>
                    </div>
                  )}

                  {/* Filter & Search Toolbar */}
                  <div className="bg-slate-800/80 border border-slate-700/80 p-4 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-3">
                    <div className="relative w-full sm:w-80">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                      <input
                        type="text"
                        placeholder={language === 'ar' ? 'بحث عن عميل أو فرع في هذا اليوم...' : 'Search clients on this day...'}
                        value={daySearchQuery}
                        onChange={(e) => setDaySearchQuery(e.target.value)}
                        className="w-full pl-9 pr-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <div className="flex items-center gap-2 w-full sm:w-auto">
                      <span className="text-[10px] font-black uppercase text-slate-400 shrink-0">
                        {language === 'ar' ? 'نوع الخدمة:' : 'Service Type:'}
                      </span>
                      <select
                        value={dayServiceFilter}
                        onChange={(e) => setDayServiceFilter(e.target.value)}
                        className="bg-slate-900 border border-slate-700 text-white text-xs font-bold rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 w-full sm:w-auto"
                      >
                        <option value="all">{language === 'ar' ? 'جميع الخدمات' : 'All Services'}</option>
                        <option value="GTC">{language === 'ar' ? 'تنظيف مصائد الدهون (GTC)' : 'GTC'}</option>
                        <option value="GTC & MAINTENANCE">{language === 'ar' ? 'GTC والصيانة' : 'GTC & Maintenance'}</option>
                        <option value="GTC & DRAINAIGE MAINTENANCE">{language === 'ar' ? 'GTC وصيانة الصرف' : 'GTC & Drainage'}</option>
                        <option value="DRAINAIGE MAINTENANCE">{language === 'ar' ? 'صيانة الصرف الصحي' : 'Drainage Maintenance'}</option>
                        <option value="MAINTENANCE">{language === 'ar' ? 'الصيانة' : 'Maintenance'}</option>
                      </select>
                    </div>
                  </div>

                  {/* Client Cards Display Grid */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                        <User className="w-4 h-4 text-indigo-400" />
                        <span>
                          {language === 'ar'
                            ? `قائمة العملاء المجدولين (${filteredDayVisits.length})`
                            : `Scheduled Clients List (${filteredDayVisits.length})`}
                        </span>
                      </h3>
                    </div>

                    {filteredDayVisits.length === 0 ? (
                      <div className="text-center py-16 bg-slate-800/40 border border-dashed border-slate-700/80 rounded-3xl p-8 space-y-3">
                        <Calendar className="w-12 h-12 text-slate-600 mx-auto" />
                        <h4 className="text-sm font-extrabold uppercase text-slate-300">
                          {language === 'ar' ? 'لا يوجد عملاء مجدولون في هذا اليوم' : 'No clients scheduled on this date'}
                        </h4>
                        <p className="text-xs text-slate-400 max-w-md mx-auto">
                          {language === 'ar'
                            ? 'لا توجد مواعيد زيارات مسجلة لهذا التاريخ. يمكنك إضافة زيارات جديدة مباشرة بالضغط على الزر أعلاه.'
                            : 'There are no scheduled visit appointments for this date. You can add new visits using the button above.'}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setAddCustomDate(fullScreenDayDate);
                            setShowDayAddForm(true);
                          }}
                          className="mt-2 inline-flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-extrabold uppercase tracking-wider shadow-md transition cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                          <span>{language === 'ar' ? 'إضافة أول زيارة اليوم' : 'Add First Visit Today'}</span>
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {filteredDayVisits.map((visit, idx) => (
                          <div
                            key={`${visit.id}-${idx}`}
                            className="bg-slate-800 border border-slate-700 hover:border-indigo-500/80 rounded-2xl p-5 shadow-xl transition-all space-y-4 flex flex-col justify-between group"
                          >
                            <div className="space-y-3">
                              {/* Top Card Bar */}
                              <div className="flex items-start justify-between gap-2 border-b border-slate-700/80 pb-3">
                                <div>
                                  <span className="text-[9px] font-mono font-bold text-indigo-400 bg-indigo-950/80 border border-indigo-800 px-2 py-0.5 rounded-md uppercase block w-fit mb-1">
                                    ID: {visit.client.id}
                                  </span>
                                  <h4 className="text-base font-extrabold text-white group-hover:text-indigo-300 transition">
                                    {visit.client.name}
                                  </h4>
                                  {visit.client.branchName && (
                                    <p className="text-xs text-slate-400 flex items-center gap-1 mt-0.5 font-medium">
                                      <MapPin className="w-3 h-3 text-indigo-400 shrink-0" />
                                      <span>{visit.client.branchName}</span>
                                    </p>
                                  )}
                                </div>

                                <span className={`text-[9px] font-black uppercase px-2.5 py-1 rounded-lg border shrink-0 ${getServiceColor(visit.client.serviceType)}`}>
                                  {getServiceLabel(visit.client.serviceType)}
                                </span>
                              </div>

                              {/* Details List */}
                              <div className="space-y-2 text-xs font-medium text-slate-300">
                                <div className="flex items-center justify-between bg-slate-900/60 p-2.5 rounded-xl border border-slate-700/50">
                                  <span className="text-slate-400 text-[10px] uppercase font-bold tracking-wider flex items-center gap-1">
                                    <Clock className="w-3.5 h-3.5 text-indigo-400" />
                                    {language === 'ar' ? 'الوقت المخصص:' : 'Target Time:'}
                                  </span>
                                  <span className="font-mono font-black text-indigo-300 text-xs">
                                    {(visit as any).timeIn || visit.log?.timeIn || '00:00'} - {(visit as any).timeOut || visit.log?.timeOut || '08:00'}
                                  </span>
                                </div>

                                {visit.client.phone && (
                                  <div className="flex items-center justify-between bg-slate-900/60 p-2.5 rounded-xl border border-slate-700/50">
                                    <span className="text-slate-400 text-[10px] uppercase font-bold tracking-wider flex items-center gap-1">
                                      <Phone className="w-3.5 h-3.5 text-emerald-400" />
                                      {language === 'ar' ? 'الهاتف:' : 'Phone:'}
                                    </span>
                                    <div className="flex items-center gap-2 font-mono text-white font-bold">
                                      <span>{visit.client.phone}</span>
                                      <a
                                        href={`https://wa.me/${visit.client.phone.replace(/[^0-9]/g, '')}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-emerald-400 hover:text-emerald-300 p-1 hover:bg-emerald-950 rounded transition"
                                        title="WhatsApp"
                                      >
                                        <MessageSquare className="w-3.5 h-3.5" />
                                      </a>
                                    </div>
                                  </div>
                                )}

                                {visit.client.location && (
                                  <div className="flex items-center justify-between text-[11px] text-slate-400 px-1">
                                    <span>{language === 'ar' ? 'الموقع / العنوان:' : 'Location / Address:'}</span>
                                    <span className="font-bold text-slate-200 truncate max-w-[180px]">{visit.client.location}</span>
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Card Actions */}
                            <div className="pt-3 border-t border-slate-700/80 flex items-center gap-2">
                              <button
                                type="button"
                                onClick={(e) => handleOpenQuickReschedule(visit, e)}
                                className="flex-1 py-2 px-3 bg-indigo-600/30 hover:bg-indigo-600/50 border border-indigo-500/50 text-indigo-200 rounded-xl text-[10px] font-extrabold uppercase tracking-wider transition cursor-pointer flex items-center justify-center gap-1"
                              >
                                <RefreshCw className="w-3.5 h-3.5 text-indigo-400" />
                                <span>{language === 'ar' ? 'تغيير الموعد' : 'Shift Date'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedService(visit);
                                  setShowModal(true);
                                }}
                                className="flex-1 py-2 px-3 bg-emerald-600/30 hover:bg-emerald-600/50 border border-emerald-500/50 text-emerald-200 rounded-xl text-[10px] font-extrabold uppercase tracking-wider transition cursor-pointer flex items-center justify-center gap-1"
                              >
                                <CheckCircle className="w-3.5 h-3.5 text-emerald-400" />
                                <span>{language === 'ar' ? 'تسجيل الإنجاز' : 'Log Service'}</span>
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* Standalone Window Overlay for Template Studio */}
      {showTemplateStudioModal && (
        <TemplateStudio
          isOpenInWindow={true}
          onCloseWindow={() => setShowTemplateStudioModal(false)}
        />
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

                              {/* Floating Sticky Close Button */}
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
              {/* Document Header Letterhead */}
              <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-xs flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <div className="w-14 h-14 bg-indigo-600 rounded-2xl flex items-center justify-center text-white shadow-lg font-bold text-xl">
                    W
                  </div>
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
                <div className="text-right font-mono text-xs text-slate-500">
                  <p>Generated: {formatDateTimeDDMMYYYY(new Date())}</p>
                  <p className="text-indigo-600 font-bold">Status: OFFICIAL SCHEDULE</p>
                </div>
              </div>

              {/* Render calendar grid form for customizerMonth */}
              <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-xs">
                {(() => {
                  const parts = customizerMonth.split('-');
                  const calYear = parseInt(parts[0], 10) || new Date().getFullYear();
                  const calMonth = parseInt(parts[1], 10) || (new Date().getMonth() + 1);
                  const firstDayOfMonth = new Date(calYear, calMonth - 1, 1).getDay();
                  const daysInMonth = new Date(calYear, calMonth, 0).getDate();
                  const dayNames = language === 'ar' 
                    ? ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']
                    : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

                  const cells = [];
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
                          const dateStr = `${calYear}-${String(calMonth).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
                          const dayOff = offDays.find(o => o.date === dateStr);
                          
                          // Gather visits for this date
                          const dayVisits: any[] = [];
                          clients.forEach(client => {
                            const clientLogs = serviceLogs.filter(l => l.clientId === client.id && l.originalDate === dateStr);
                            const isOff = dayOff;
                            if (isOff) return;

                            const startD = parseLocalDate(client.startDate);
                            const endD = parseLocalDate(client.endDate);
                            const currD = parseLocalDate(dateStr);
                            if (currD >= startD && currD <= endD) {
                              const freq = parseInt(client.frequency || '1', 10);
                              const dayOfWeek = currD.getDay();
                              let isMatch = false;
                              if (freq === 1 && (dayOfWeek === 1 || dayOfWeek === 4)) isMatch = true;
                              else if (freq === 2 && dayOfWeek === 1) isMatch = true;
                              else if (freq === 4) isMatch = true;
                              else {
                                const diffTime = Math.abs(currD.getTime() - startD.getTime());
                                const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                                const interval = freq === 7 ? 7 : (freq === 14 ? 14 : 7);
                                if (diffDays % interval === 0) isMatch = true;
                              }

                              if (isMatch) {
                                const existingLog = clientLogs.find(l => l.originalDate === dateStr);
                                dayVisits.push({
                                  client,
                                  log: existingLog,
                                  status: existingLog ? existingLog.status : 'pending'
                                });
                              }
                            }

                            clientLogs.forEach(log => {
                              if (!dayVisits.some(v => v.client.id === client.id)) {
                                dayVisits.push({
                                  client,
                                  log,
                                  status: log.status
                                });
                              }
                            });
                          });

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

      {/* Large Media Upload Warning Pop-up Modal */}
      {largeMediaWarning.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-xs p-4 animate-fade-in">
          <div className="bg-white dark:bg-slate-900 border-2 border-rose-500 rounded-3xl shadow-2xl max-w-md w-full overflow-hidden animate-scale-up">
            {/* Modal Header */}
            <div className="px-6 py-5 bg-gradient-to-r from-rose-600 to-rose-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-2xl bg-white/20 backdrop-blur-md">
                  <AlertTriangle className="w-6 h-6 text-white" />
                </div>
                <div>
                  <h3 className="text-base font-black tracking-tight text-white">
                    {language === 'ar' ? 'حجم الملف كبير جداً!' : 'File Exceeds Upload Limit!'}
                  </h3>
                  <p className="text-xs text-rose-100 font-medium">
                    {language === 'ar' ? 'تعذر رفع الملف لمخالفته حدود النظام' : 'Media cannot be attached to this service log'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLargeMediaWarning(prev => ({ ...prev, isOpen: false }))}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 space-y-4">
              {/* File Info Card */}
              <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-500 dark:text-slate-400">
                    {language === 'ar' ? 'اسم الملف:' : 'File Name:'}
                  </span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white truncate max-w-[200px]" title={largeMediaWarning.fileName}>
                    {largeMediaWarning.fileName}
                  </span>
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-500 dark:text-slate-400">
                    {language === 'ar' ? 'الحجم الفعلي للملف:' : 'Selected File Size:'}
                  </span>
                  <span className="font-mono font-black text-rose-600 dark:text-rose-400 text-sm">
                    {largeMediaWarning.fileSizeMb} MB
                  </span>
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-500 dark:text-slate-400">
                    {language === 'ar' ? 'الحد الأقصى المسموح:' : 'Maximum Allowed:'}
                  </span>
                  <span className="font-mono font-bold text-slate-700 dark:text-slate-300">
                    {largeMediaWarning.limitMb < 1 ? `${Math.round(largeMediaWarning.limitMb * 1024)} KB` : `${largeMediaWarning.limitMb} MB`}
                  </span>
                </div>
              </div>

              {/* Message Explanation */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs leading-relaxed space-y-1.5 border border-slate-200 dark:border-slate-700">
                <p className="font-bold flex items-center gap-1.5 text-slate-900 dark:text-white">
                  <Info className="w-4 h-4 text-indigo-500 shrink-0" />
                  <span>{language === 'ar' ? 'سبب الرفض والحلول المقترحة:' : 'Why this happens & how to fix it:'}</span>
                </p>
                <p>
                  {largeMediaWarning.isVideo
                    ? (language === 'ar' 
                        ? 'يتم تخزين الفيديوهات مباشرة في قاعدة بيانات النظام السحابية، لذا يجب ألا يتجاوز الفيديو 700 كيلوبايت (مقاطع توثيقية قصيرة لثوانٍ معدودة). يرجى ضغط الفيديو أو تسجيل مقطع أقصر.'
                        : 'Videos are stored directly in the operational database and must be under 700KB (short 3-5 second verification clips). Please compress the clip or record a shorter snippet.')
                    : (language === 'ar'
                        ? 'الصور يجب أن تكون أقل من 15 ميجابايت لتفادي استهلاك باقة الإنترنت وبطء الرفع الميداني. يرجى اختيار صورة عادية أو التقاط صورة جديدة من الكاميرا.'
                        : 'Images must be under 15MB to ensure fast mobile uploads in the field. Please select a standard photo or snap a new image.')
                  }
                </p>
              </div>

              {/* Dismiss Button */}
              <button
                type="button"
                onClick={() => setLargeMediaWarning(prev => ({ ...prev, isOpen: false }))}
                className="w-full py-3 px-4 bg-rose-600 hover:bg-rose-700 text-white font-black text-xs uppercase tracking-wider rounded-xl transition shadow-md shadow-rose-600/30 cursor-pointer flex items-center justify-center gap-2"
              >
                <Check className="w-4 h-4" />
                <span>{language === 'ar' ? 'فهمت ذلك (إغلاق التنبيه)' : 'Understood (Dismiss)'}</span>
              </button>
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
