import React, { useState, useEffect, useRef } from 'react';
import { WingiInlineLoader } from './WingiLoader';
import SaveActionButton from './SaveActionButton';
import {
  Navigation,
  MapPin,
  ExternalLink,
  Phone,
  MessageSquare,
  CheckCircle2,
  Clock,
  ArrowUp,
  ArrowDown,
  Copy,
  Check,
  Share2,
  RotateCcw,
  Calendar,
  Building2,
  X,
  FileText,
  Printer,
  Download,
  Sparkles,
  RefreshCw,
  Search,
  Trash2,
  Plus,
  WifiOff,
  Truck,
  ChevronDown,
  ChevronUp,
  User,
} from 'lucide-react';
import { db, collection, doc, onSnapshot, setDoc, deleteDoc } from '../firebase';
import { downloadElementAsPdf, sendWhatsAppWithPdf } from '../utils/pdfGenerator';
import { Client, ServiceLog, OffDay, UserProfile, FleetVehicle, DailyTripRoute } from '../types';
import OfficialComplianceCertificateSheet from './OfficialComplianceCertificateSheet';
import {
  computeScheduledVisits,
  parseLocalDate,
  formatLocalDateStr,
  upsertScheduledVisitInCloud,
  shiftScheduledVisitInCloud,
  deleteScheduledVisitInCloud,
} from '../utils/scheduleEngine';
import { useOfflineSync, getQueuedServiceLogs, QueuedServiceLog } from '../utils/OfflineSync';
import { showAppToast, markSaveActionFailure } from '../utils/appToast';
import { formatDateDDMMYYYY, formatDateTimeDDMMYYYY } from '../utils/dateFormat';
import {
  AREA_COORDINATES,
  getClientCoordinates,
  hasExactClientCoordinates,
  calculateDistanceKm,
  getLocalDateStr,
  getAllArrivalTimes,
  setStopArrivalTime,
} from '../utils/locationUtils';
import ServiceLogModal, { ServiceLogModalTarget } from './ServiceLogModal';
import { getEffectiveServiceLogDate, normalizeServiceDateISO } from '../utils/serviceLogUtils';
import { requestPasswordDeletion } from '../utils/passwordConfirmService';
import { canViewFinancials } from '../utils/roleUtils';

interface TripViewProps {
  clients: Client[];
  serviceLogs: ServiceLog[];
  offDays: OffDay[];
  currentUser: UserProfile;
  language: 'en' | 'ar';
}

interface ScheduledStop {
  sequence: number;
  clientId: string;
  client: Client;
  originalDateStr: string;
  currentDateStr: string;
  status: 'pending' | 'done' | 'cancelled' | 'rescheduled';
  log?: ServiceLog;
  latitude: number;
  longitude: number;
  hasExactCoords: boolean;
  locationName: string;
  isOffDay?: boolean;
  offDayReason?: string;
  isRecurringSlot?: boolean;
}

interface TripLayoutConfig {
  orderIds: string[];
  addedIds: string[];
  removedIds: string[];
}

const TRIP_LAYOUT_KEY_PREFIX = 'wingi_trip_layout_v1_';

function loadTripLayout(dateStr: string): TripLayoutConfig {
  try {
    const raw = localStorage.getItem(`${TRIP_LAYOUT_KEY_PREFIX}${dateStr}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        orderIds: Array.isArray(parsed.orderIds) ? parsed.orderIds : [],
        addedIds: Array.isArray(parsed.addedIds) ? parsed.addedIds : [],
        removedIds: Array.isArray(parsed.removedIds) ? parsed.removedIds : [],
      };
    }
  } catch {
    // ignore
  }
  return { orderIds: [], addedIds: [], removedIds: [] };
}

function saveTripLayout(dateStr: string, layout: TripLayoutConfig): void {
  try {
    localStorage.setItem(`${TRIP_LAYOUT_KEY_PREFIX}${dateStr}`, JSON.stringify(layout));
  } catch {
    // ignore storage errors
  }
}

// Default Al Ain HQ Depot Coordinates
const DEFAULT_DEPOT = {
  name: 'Wingi Al Ain Main Operations HQ / مستودع وينجي الرئيسي - العين',
  lat: 24.1705,
  lng: 55.7601,
};

// Split stops into Google Maps compliant legs (max 10 stops per leg: 9 waypoints + 1 destination)
function splitRouteLegs(allStops: ScheduledStop[], maxPerLeg = 10): ScheduledStop[][] {
  if (allStops.length === 0) return [];
  const legs: ScheduledStop[][] = [];
  for (let i = 0; i < allStops.length; i += maxPerLeg) {
    legs.push(allStops.slice(i, i + maxPerLeg));
  }
  return legs;
}

export default function TripView({
  clients,
  serviceLogs,
  offDays,
  currentUser,
  language,
}: TripViewProps) {
  const isAr = language === 'ar';

  // Offline visit auto-sync hook
  const {
    isOnline,
    pendingCount: offlinePendingCount,
    isSyncing: isOfflineSyncing,
    syncNow: triggerOfflineSync,
    lastSyncNotice
  } = useOfflineSync();

  // Merge offline queued service logs with cloud serviceLogs so completed/rescheduled visits update immediately
  const [offlineQueueLogs, setOfflineQueueLogs] = useState<QueuedServiceLog[]>(() => getQueuedServiceLogs());
  useEffect(() => {
    const syncQueueState = () => {
      const fresh = getQueuedServiceLogs();
      setOfflineQueueLogs((prev) =>
        prev.length === fresh.length && JSON.stringify(prev) === JSON.stringify(fresh) ? prev : fresh
      );
    };
    const interval = setInterval(syncQueueState, 8000);
    window.addEventListener('wingi_queue_updated', syncQueueState);
    return () => {
      clearInterval(interval);
      window.removeEventListener('wingi_queue_updated', syncQueueState);
    };
  }, []);

  const combinedLogs = React.useMemo<ServiceLog[]>(() => {
    const queuedAsLogs: ServiceLog[] = offlineQueueLogs.map((item) => ({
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
      rescheduledDate: item.logPayload.rescheduledDate,
      hasIssue: item.logPayload.hasIssue,
      issueTypes: item.logPayload.issueTypes,
      issueSeverity: item.logPayload.issueSeverity,
      issueDetails: item.logPayload.issueDetails,
      damagePhotos: item.logPayload.damagePhotos,
      damageMediaMeta: item.logPayload.damageMediaMeta,
    }));
    const overridden = new Set(
      queuedAsLogs.map((l) => `${l.clientId}_${normalizeServiceDateISO(l.originalDate) || l.originalDate}`)
    );
    return [
      ...queuedAsLogs,
      ...serviceLogs.filter(
        (l) => !overridden.has(`${l.clientId}_${normalizeServiceDateISO(l.originalDate) || l.originalDate}`)
      ),
    ];
  }, [serviceLogs, offlineQueueLogs]);

  // Selected date for field route (defaults to local today, remembers last dispatched date if switched from Service Request)
  const [selectedDateStr, setSelectedDateStr] = useState<string>(() => {
    try {
      const pendingNavDate = sessionStorage.getItem('wingi_trip_target_date');
      if (pendingNavDate) {
        sessionStorage.removeItem('wingi_trip_target_date');
        return pendingNavDate;
      }
    } catch {
      // ignore
    }
    return getLocalDateStr();
  });

  useEffect(() => {
    const handleSelectDateEvent = (ev: Event) => {
      const detail = (ev as CustomEvent).detail;
      if (detail?.dateStr) {
        setSelectedDateStr(detail.dateStr);
      }
    };
    window.addEventListener('wingi-trip-select-date', handleSelectDateEvent);
    return () => window.removeEventListener('wingi-trip-select-date', handleSelectDateEvent);
  }, []);

  // Current depot / starting GPS location (restored from localStorage if customized)
  const [depotCoords, setDepotCoords] = useState<{ lat: number; lng: number; name: string }>(() => {
    try {
      const saved = localStorage.getItem('wingi_depot_coords');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed.latitude === 'number' && typeof parsed.longitude === 'number') {
          return {
            name: parsed.name || DEFAULT_DEPOT.name,
            lat: parsed.latitude,
            lng: parsed.longitude,
          };
        }
      }
    } catch {
      // ignore
    }
    return DEFAULT_DEPOT;
  });
  const [showOriginPicker, setShowOriginPicker] = useState(false);
  const [useLiveMapsOrigin, setUseLiveMapsOrigin] = useState<boolean>(() => {
    try {
      return localStorage.getItem('wingi_depot_origin_mode') !== 'custom';
    } catch {
      return true;
    }
  });
  const [liveCoords, setLiveCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [isLocatingGps, setIsLocatingGps] = useState(false);
  const [customOriginInput, setCustomOriginInput] = useState('');

  // Cloud-synced Fleet Vehicles, Staff Drivers & Daily Trip Route
  const [fleetVehicles, setFleetVehicles] = useState<FleetVehicle[]>([]);
  const [staffDrivers, setStaffDrivers] = useState<UserProfile[]>([]);
  const [cloudRoute, setCloudRoute] = useState<DailyTripRoute | null>(null);
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>('');
  const [selectedDriverName, setSelectedDriverName] = useState<string>('');
  const [layoutRevision, setLayoutRevision] = useState(0);
  const sessionSavedClientIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    sessionSavedClientIdsRef.current.clear();
  }, [selectedDateStr]);

  useEffect(() => {
    const unsubFleet = onSnapshot(
      collection(db, 'fleet_vehicles'),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as FleetVehicle));
        setFleetVehicles(list.filter((v) => v.status !== 'retired'));
      },
      (err) => console.warn('Fleet listener warning:', err)
    );
    const unsubStaff = onSnapshot(
      collection(db, 'user_profiles'),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as UserProfile));
        setStaffDrivers(list);
      },
      (err) => console.warn('Staff listener warning:', err)
    );
    return () => {
      unsubFleet();
      unsubStaff();
    };
  }, []);

  useEffect(() => {
    if (!selectedDateStr) return;
    const unsub = onSnapshot(
      doc(db, 'daily_trip_routes', selectedDateStr),
      (snap) => {
        if (snap.exists()) {
          const data = { id: snap.id, ...(snap.data() as any) } as DailyTripRoute;
          setCloudRoute(data);
          setSelectedVehicleId(data.assignedVehicleId || '');
          setSelectedDriverName(data.assignedDriverName || '');
        } else {
          setCloudRoute(null);
          setSelectedVehicleId('');
          setSelectedDriverName('');
        }
      },
      (err) => console.warn('Daily route listener warning:', err)
    );
    return () => unsub();
  }, [selectedDateStr]);

  // Capture live GPS coordinates passively when Live Device GPS origin mode is enabled
  useEffect(() => {
    if (!useLiveMapsOrigin || typeof navigator === 'undefined' || !navigator.geolocation) return;
    let cancelled = false;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!cancelled) {
          setLiveCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        }
      },
      () => {
        // Silent fallback to depotCoords when GPS permission is unavailable
      },
      { enableHighAccuracy: false, timeout: 5000, maximumAge: 60000 }
    );
    return () => {
      cancelled = true;
    };
  }, [useLiveMapsOrigin]);

  const updateStartingPoint = (next: { lat: number; lng: number; name: string }) => {
    setDepotCoords(next);
    setUseLiveMapsOrigin(false);
    try {
      localStorage.setItem('wingi_depot_origin_mode', 'custom');
      localStorage.setItem(
        'wingi_depot_coords',
        JSON.stringify({ name: next.name, latitude: next.lat, longitude: next.lng })
      );
    } catch {
      // ignore
    }
  };

  const handleSelectLiveGpsOrigin = () => {
    setUseLiveMapsOrigin(true);
    setShowOriginPicker(false);
    try {
      localStorage.setItem('wingi_depot_origin_mode', 'live');
    } catch {
      // ignore
    }
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      setIsLocatingGps(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setLiveCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
          setIsLocatingGps(false);
        },
        () => setIsLocatingGps(false),
        { enableHighAccuracy: true, timeout: 6000 }
      );
    }
    showAppToast(
      isAr ? 'سيستخدم خرائط جوجل موقع جهازك المباشر كنقطة البداية.' : 'Google Maps will use your live device GPS on launch.',
      'success'
    );
  };

  // Scheduled stops list & leg index
  const [stops, setStops] = useState<ScheduledStop[]>([]);
  const [activeLegIndex, setActiveLegIndex] = useState(0);
  const [hasCustomLayout, setHasCustomLayout] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Technician arrival timestamps & active log modal target
  const [arrivalTimes, setArrivalTimes] = useState<Record<string, string>>(() => getAllArrivalTimes());
  const [activeLogTarget, setActiveLogTarget] = useState<ServiceLogModalTarget | null>(null);

  // UI States
  const [isCopiedRouteLink, setIsCopiedRouteLink] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [selectedStopForCert, setSelectedStopForCert] = useState<ScheduledStop | null>(null);
  const [certLang, setCertLang] = useState<'en' | 'ar'>(isAr ? 'ar' : 'en');
  const [certViewMode, setCertViewMode] = useState<'client' | 'accountant'>('client');
  const [showAddStopModal, setShowAddStopModal] = useState(false);
  const [addStopSearch, setAddStopSearch] = useState('');
  const [isSavingAddStop, setIsSavingAddStop] = useState(false);
  const [shiftStopTarget, setShiftStopTarget] = useState<ScheduledStop | null>(null);
  const [shiftNewDate, setShiftNewDate] = useState('');
  const [shiftTimeIn, setShiftTimeIn] = useState('09:00');
  const [shiftTimeOut, setShiftTimeOut] = useState('11:00');
  const [shiftComments, setShiftComments] = useState('');
  const [isSavingShiftStop, setIsSavingShiftStop] = useState(false);

  const persistTripLayoutAndRoute = (
    nextLayout: TripLayoutConfig,
    vehicleOverride?: { vehicleId?: string; driverName?: string }
  ) => {
    saveTripLayout(selectedDateStr, nextLayout);
    const vId = vehicleOverride?.vehicleId !== undefined ? vehicleOverride.vehicleId : selectedVehicleId;
    const dName = vehicleOverride?.driverName !== undefined ? vehicleOverride.driverName : selectedDriverName;
    const matchedVehicle = fleetVehicles.find((v) => v.id === vId);

    const payload: Record<string, any> = {
      date: selectedDateStr,
      orderIds: nextLayout.orderIds || [],
      addedIds: nextLayout.addedIds || [],
      removedIds: nextLayout.removedIds || [],
      updatedAt: new Date().toISOString(),
    };
    if (currentUser?.name) payload.updatedBy = currentUser.name;
    if (vId) {
      payload.assignedVehicleId = vId;
      if (matchedVehicle?.plateNumber) payload.assignedVehiclePlate = matchedVehicle.plateNumber;
      if (matchedVehicle?.name) payload.assignedVehicleName = matchedVehicle.name;
      if (matchedVehicle?.assignedDriverId) payload.assignedDriverId = matchedVehicle.assignedDriverId;
    }
    if (dName) {
      payload.assignedDriverName = dName;
    }

    setDoc(doc(db, 'daily_trip_routes', selectedDateStr), payload).catch((err) => {
      console.warn('Cloud trip route sync warning:', err);
    });

    try {
      window.dispatchEvent(
        new CustomEvent('wingi_trip_layout_updated', {
          detail: { dateStr: selectedDateStr, orderIds: nextLayout.orderIds || [] },
        })
      );
    } catch {
      // ignore
    }
  };

  const handleVehicleSelectionChange = (nextVehicleId: string) => {
    setSelectedVehicleId(nextVehicleId);
    const vehicleObj = fleetVehicles.find((v) => v.id === nextVehicleId);
    const nextDriver = vehicleObj?.assignedDriverName || selectedDriverName;
    if (vehicleObj?.assignedDriverName) {
      setSelectedDriverName(vehicleObj.assignedDriverName);
    }
    const baseLayout =
      cloudRoute && cloudRoute.date === selectedDateStr
        ? {
            orderIds: cloudRoute.orderIds || [],
            addedIds: cloudRoute.addedIds || [],
            removedIds: cloudRoute.removedIds || [],
          }
        : loadTripLayout(selectedDateStr);
    const layoutToSave: TripLayoutConfig = {
      orderIds: baseLayout.orderIds.length > 0 ? baseLayout.orderIds : stops.map((s) => s.clientId),
      addedIds: baseLayout.addedIds,
      removedIds: baseLayout.removedIds,
    };
    persistTripLayoutAndRoute(layoutToSave, { vehicleId: nextVehicleId, driverName: nextDriver });
    showAppToast(
      nextVehicleId
        ? isAr
          ? 'تم تعيين المركبة للرحلة ومزامنتها سحابياً.'
          : 'Vehicle assigned to trip & synced.'
        : isAr
        ? 'تم إلغاء تعيين المركبة.'
        : 'Vehicle assignment cleared.',
      'success'
    );
  };

  const handleDriverSelectionChange = (nextDriver: string) => {
    setSelectedDriverName(nextDriver);
    const baseLayout =
      cloudRoute && cloudRoute.date === selectedDateStr
        ? {
            orderIds: cloudRoute.orderIds || [],
            addedIds: cloudRoute.addedIds || [],
            removedIds: cloudRoute.removedIds || [],
          }
        : loadTripLayout(selectedDateStr);
    const layoutToSave: TripLayoutConfig = {
      orderIds: baseLayout.orderIds.length > 0 ? baseLayout.orderIds : stops.map((s) => s.clientId),
      addedIds: baseLayout.addedIds,
      removedIds: baseLayout.removedIds,
    };
    persistTripLayoutAndRoute(layoutToSave, { driverName: nextDriver });
  };

  const handleMarkArrived = (stop: ScheduledStop) => {
    const hhmm = setStopArrivalTime(selectedDateStr, stop.clientId);
    setArrivalTimes(getAllArrivalTimes());
    showAppToast(
      isAr ? `تم تسجيل الوصول للعميل ${stop.client.name} الساعة ${hhmm}` : `Marked arrived at ${stop.client.name} (${hhmm})`,
      'success'
    );
  };

  const openLogModalForStop = (stop: ScheduledStop) => {
    const arrivalKey = `${selectedDateStr}_${stop.clientId}`;
    const assignedVehicle = fleetVehicles.find((v) => v.id === selectedVehicleId);
    const stopLog = stop.log
      ? {
          ...stop.log,
          assignedVehicleId: stop.log.assignedVehicleId || assignedVehicle?.id || undefined,
          assignedVehiclePlate: stop.log.assignedVehiclePlate || assignedVehicle?.plateNumber || undefined,
          assignedDriverName: stop.log.assignedDriverName || selectedDriverName || undefined,
        }
      : undefined;
    setActiveLogTarget({
      id: `${stop.clientId}-${stop.originalDateStr}`,
      originalDateStr: stop.originalDateStr,
      currentDateStr: stop.currentDateStr,
      date: parseLocalDate(stop.currentDateStr),
      client: stop.client,
      isOffDay: !!stop.isOffDay,
      offDayReason: stop.offDayReason,
      status: stop.status,
      log: stopLog,
      defaultTimeIn: arrivalTimes[arrivalKey],
    });
  };

  const handleDeleteStop = async (index: number) => {
    if (index < 0 || index >= stops.length) return;
    const removedStop = stops[index];
    if (!removedStop) return;

    const confirmed = await requestPasswordDeletion({
      currentUser,
      actionType: 'SERVICE_LOG_DELETE',
      actionTitleEn: 'Delete Stop & Scheduled Visit',
      actionTitleAr: 'حذف المحطة والزيارة المجدولة',
      targetDetailsEn: `${removedStop.client.name} (${removedStop.clientId}) — ${removedStop.currentDateStr}`,
      targetDetailsAr: `${removedStop.client.name} (${removedStop.clientId}) — ${removedStop.currentDateStr}`,
      entityType: 'service_log',
      entityId: removedStop.log?.id || `${removedStop.clientId}-${removedStop.originalDateStr}`,
      entityLabel: `${removedStop.client.name} — ${removedStop.currentDateStr}`,
      changeSummary: `Deleted stop & scheduled visit for ${removedStop.client.name} (${removedStop.clientId}) on ${removedStop.currentDateStr} from GPS Route`,
      beforeSnapshot: {
        clientId: removedStop.clientId,
        clientName: removedStop.client.name,
        originalDate: removedStop.originalDateStr,
        currentDate: removedStop.currentDateStr,
        status: removedStop.status,
      },
    });
    if (!confirmed) {
      markSaveActionFailure();
      return false;
    }

    try {
      await deleteScheduledVisitInCloud({
        client: removedStop.client,
        originalDateStr: removedStop.originalDateStr,
        currentDateStr: removedStop.currentDateStr,
        isRecurringSlot: Boolean(removedStop.isRecurringSlot),
        existingLog: removedStop.log,
        reason: 'Deleted from GPS Route',
        updatedBy: currentUser?.name,
      });

      const updated = stops.filter((_, i) => i !== index).map((s, i) => ({ ...s, sequence: i + 1 }));
      setStops(updated);
      setOfflineQueueLogs(getQueuedServiceLogs());

      const baseLayout = loadTripLayout(selectedDateStr);
      baseLayout.addedIds = baseLayout.addedIds.filter((id) => id !== removedStop.clientId);
      baseLayout.removedIds = baseLayout.removedIds.filter((id) => id !== removedStop.clientId);
      baseLayout.orderIds = updated.map((s) => s.clientId);
      saveTripLayout(selectedDateStr, baseLayout);

      showAppToast(
        isAr
          ? 'تم حذف الزيارة ومزامنة التغيير مع الجدول الشهري ومحرر التقويم.'
          : 'Visit deleted and synced across GPS Route, Monthly Schedule & Schedule Editor.',
        'success'
      );
      return true;
    } catch (err) {
      console.error('Error deleting stop from GPS Route:', err);
      markSaveActionFailure();
      showAppToast(isAr ? 'فشل حذف الزيارة.' : 'Failed to delete stop from schedule.', 'error');
      return false;
    }
  };

  const handleAddClientAsStop = async (client: Client) => {
    if (!client.id || isSavingAddStop) {
      markSaveActionFailure();
      return false;
    }
    if (stops.some((s) => s.clientId === client.id)) {
      showAppToast(isAr ? 'العميل مضاف مسبقاً في هذه الرحلة.' : 'Client is already scheduled on this route.', 'info');
      markSaveActionFailure();
      return false;
    }

    setIsSavingAddStop(true);
    try {
      const result = await upsertScheduledVisitInCloud({
        client,
        targetDateStr: selectedDateStr,
        timeIn: '09:00',
        timeOut: '11:00',
        comments: '[Added from GPS Route]',
        knownLogs: combinedLogs,
        updatedBy: currentUser?.name,
      });

      setOfflineQueueLogs(getQueuedServiceLogs());

      const coords = getClientCoordinates(client);
      const exact = hasExactClientCoordinates(client);
      const newStop: ScheduledStop = {
        sequence: stops.length + 1,
        clientId: client.id,
        client,
        originalDateStr: selectedDateStr,
        currentDateStr: selectedDateStr,
        status: result.outcome === 'already_done' ? 'done' : 'rescheduled',
        latitude: coords.lat,
        longitude: coords.lng,
        hasExactCoords: exact,
        locationName: client.location || (isAr ? 'العين - التجارية' : 'Al Ain Commercial'),
        isOffDay: false,
        isRecurringSlot: false,
      };
      const updated = [...stops, newStop];
      setStops(updated);

      const layout = loadTripLayout(selectedDateStr);
      layout.removedIds = layout.removedIds.filter((id) => id !== client.id);
      layout.addedIds = layout.addedIds.filter((id) => id !== client.id);
      layout.orderIds = updated.map((s) => s.clientId);
      persistTripLayoutAndRoute(layout);
      setHasCustomLayout(true);

      showAppToast(
        isAr
          ? `تمت إضافة ${client.name} ومزامنتها في المسار والجدول الشهري ومحرر التقويم.`
          : `Added ${client.name} & synced to GPS Route, Monthly Schedule & Schedule Editor.`,
        'success'
      );
      await new Promise((resolve) => setTimeout(resolve, 550));
      setShowAddStopModal(false);
      return true;
    } catch (err) {
      console.error('Error adding stop to schedule:', err);
      markSaveActionFailure();
      showAppToast(isAr ? 'فشل إضافة المحطة.' : 'Failed to add stop to schedule.', 'error');
      return false;
    } finally {
      setIsSavingAddStop(false);
    }
  };

  const handleOpenShiftModal = (stop: ScheduledStop) => {
    setShiftStopTarget(stop);
    setShiftNewDate(stop.currentDateStr || selectedDateStr);
    setShiftTimeIn(stop.log?.timeIn || '09:00');
    setShiftTimeOut(stop.log?.timeOut || '11:00');
    setShiftComments(stop.log?.comments || '');
  };

  const handleSaveShiftStop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shiftStopTarget || !shiftNewDate || isSavingShiftStop) return;
    setIsSavingShiftStop(true);

    try {
      await shiftScheduledVisitInCloud({
        client: shiftStopTarget.client,
        originalDateStr: shiftStopTarget.originalDateStr,
        oldCurrentDateStr: shiftStopTarget.currentDateStr,
        newDateStr: shiftNewDate,
        existingLog: shiftStopTarget.log,
        timeIn: shiftTimeIn,
        timeOut: shiftTimeOut,
        comments: shiftComments,
        knownLogs: combinedLogs,
        updatedBy: currentUser?.name,
      });

      setOfflineQueueLogs(getQueuedServiceLogs());
      const normNew = normalizeServiceDateISO(shiftNewDate) || shiftNewDate;
      if (normNew !== selectedDateStr) {
        setStops((prev) =>
          prev
            .filter((s) => s.clientId !== shiftStopTarget.clientId)
            .map((s, idx) => ({ ...s, sequence: idx + 1 }))
        );
      }
      const shiftedName = shiftStopTarget.client.name;
      setIsSavingShiftStop(false);
      showAppToast(
        isAr
          ? `تم ترحيل زيارة ${shiftedName} إلى ${normNew} وتحديث جميع الجداول.`
          : `Shifted ${shiftedName} to ${normNew} — synced across GPS Route, Monthly Schedule & Schedule Editor.`,
        'success'
      );
      await new Promise((r) => setTimeout(r, 700));
      setShiftStopTarget(null);
    } catch (err) {
      console.error('Error shifting stop date:', err);
      showAppToast(isAr ? 'فشل ترحيل موعد الزيارة.' : 'Failed to shift visit date.', 'error');
      setIsSavingShiftStop(false);
    }
  };

  const handleResetRouteLayout = () => {
    try {
      localStorage.removeItem(`${TRIP_LAYOUT_KEY_PREFIX}${selectedDateStr}`);
    } catch {
      // ignore
    }
    deleteDoc(doc(db, 'daily_trip_routes', selectedDateStr)).catch((err) => {
      console.warn('Reset cloud route layout notice:', err);
    });
    setHasCustomLayout(false);
    setLayoutRevision((prev) => prev + 1);
    try {
      window.dispatchEvent(
        new CustomEvent('wingi_trip_layout_updated', {
          detail: { dateStr: selectedDateStr, orderIds: [] },
        })
      );
    } catch {
      // ignore
    }
    showAppToast(isAr ? 'تمت استعادة ترتيب الرحلة الافتراضي' : 'Route order reset to default schedule.', 'info');
  };

  // Load / Compute stops using shared scheduleEngine + cloud/local route customization
  useEffect(() => {
    if (!selectedDateStr) {
      setStops([]);
      return;
    }

    const activeLayout: TripLayoutConfig =
      cloudRoute && cloudRoute.date === selectedDateStr
        ? {
            orderIds: Array.isArray(cloudRoute.orderIds) ? cloudRoute.orderIds : [],
            addedIds: Array.isArray(cloudRoute.addedIds) ? cloudRoute.addedIds : [],
            removedIds: Array.isArray(cloudRoute.removedIds) ? cloudRoute.removedIds : [],
          }
        : loadTripLayout(selectedDateStr);

    if (cloudRoute && cloudRoute.date === selectedDateStr) {
      saveTripLayout(selectedDateStr, activeLayout);
    }

    const hasCustom =
      activeLayout.orderIds.length > 0 ||
      activeLayout.addedIds.length > 0 ||
      activeLayout.removedIds.length > 0;
    setHasCustomLayout(hasCustom);

    const targetDate = parseLocalDate(selectedDateStr);
    const engineVisits = computeScheduledVisits({
      clients,
      serviceLogs: combinedLogs,
      offDays,
      rangeStart: targetDate,
      rangeEnd: targetDate,
      includeInactiveManualLogs: true,
    });

    const computedStops: ScheduledStop[] = [];
    const includedClientIds = new Set<string>();
    const offDayMatch = offDays.find((d) => d.date === selectedDateStr);

    engineVisits.forEach((v) => {
      const cid = v.client.id || '';
      if (!cid) return;
      if (v.currentDateStr !== selectedDateStr) return;
      if (v.status === 'cancelled') return;
      const logUpdatedAt = v.log?.updatedAt || '';
      const routeUpdatedAt = cloudRoute?.updatedAt || '';
      const hasNewerLog = Boolean(logUpdatedAt && (!routeUpdatedAt || logUpdatedAt > routeUpdatedAt));
      if (activeLayout.removedIds.includes(cid) && v.status !== 'done' && !hasNewerLog) return;
      if (includedClientIds.has(cid)) return;

      const coords = getClientCoordinates(v.client);
      includedClientIds.add(cid);
      computedStops.push({
        sequence: computedStops.length + 1,
        clientId: cid,
        client: v.client,
        originalDateStr: v.originalDateStr,
        currentDateStr: v.currentDateStr,
        status: v.status,
        log: v.log,
        latitude: coords.lat,
        longitude: coords.lng,
        hasExactCoords: hasExactClientCoordinates(v.client),
        locationName: v.client.location || (isAr ? 'العين - التجارية' : 'Al Ain Commercial'),
        isOffDay: v.isOffDay,
        offDayReason: v.offDayReason,
        isRecurringSlot: v.isRecurringSlot,
      });
    });

    // Include legacy manually added clients (only if not cancelled in service_logs)
    activeLayout.addedIds.forEach((cid) => {
      if (includedClientIds.has(cid)) return;
      const client = clients.find((c) => c.id === cid);
      if (!client || !client.id) return;
      const existingLog = combinedLogs.find((l) => {
        if (l.clientId !== client.id) return false;
        const normOrig = normalizeServiceDateISO(l.originalDate) || l.originalDate;
        const normResched = l.rescheduledDate ? (normalizeServiceDateISO(l.rescheduledDate) || l.rescheduledDate) : '';
        return normResched === selectedDateStr || normOrig === selectedDateStr;
      });
      if (existingLog?.status === 'cancelled') return;
      const coords = getClientCoordinates(client);
      includedClientIds.add(client.id);
      computedStops.push({
        sequence: computedStops.length + 1,
        clientId: client.id,
        client,
        originalDateStr: normalizeServiceDateISO(existingLog?.originalDate) || existingLog?.originalDate || selectedDateStr,
        currentDateStr: selectedDateStr,
        status: existingLog ? existingLog.status : 'pending',
        log: existingLog,
        latitude: coords.lat,
        longitude: coords.lng,
        hasExactCoords: hasExactClientCoordinates(client),
        locationName: client.location || (isAr ? 'العين - التجارية' : 'Al Ain Commercial'),
        isOffDay: Boolean(offDayMatch),
        offDayReason: offDayMatch?.reason,
        isRecurringSlot: false,
      });
    });

    // Apply persisted orderIds if present
    if (activeLayout.orderIds.length > 0) {
      const orderMap = new Map<string, number>();
      activeLayout.orderIds.forEach((id, i) => orderMap.set(id, i));
      computedStops.sort((a, b) => {
        const idxA = orderMap.has(a.clientId) ? (orderMap.get(a.clientId) as number) : 9999;
        const idxB = orderMap.has(b.clientId) ? (orderMap.get(b.clientId) as number) : 9999;
        return idxA - idxB;
      });
    }

    const reindexed = computedStops.map((stop, idx) => ({ ...stop, sequence: idx + 1 }));
    setStops(reindexed);
    setActiveLegIndex(0);
  }, [selectedDateStr, clients, combinedLogs, offDays, cloudRoute, layoutRevision, isAr]);

  const handleApplyCustomOrigin = () => {
    const raw = customOriginInput.trim();
    if (!raw) return;

    // Match Google Maps @lat,lng or q=lat,lng or plain "lat, lng"
    const match =
      raw.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) ||
      raw.match(/[?&](?:q|ll|destination)=(-?\d+\.\d+),(-?\d+\.\d+)/) ||
      raw.match(/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);

    if (match) {
      const lat = parseFloat(match[1]);
      const lng = parseFloat(match[2]);
      if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        updateStartingPoint({
          name: isAr ? `موقع مخصص (${lat.toFixed(4)}, ${lng.toFixed(4)})` : `Custom Location (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
          lat,
          lng,
        });
        setCustomOriginInput('');
        setShowOriginPicker(false);
        showAppToast(isAr ? 'تم تحديث نقطة الانطلاق بنجاح.' : 'Starting origin updated.', 'success');
        return;
      }
    }

    // Also try matching known Al Ain area name
    const lower = raw.toLowerCase();
    for (const [key, coords] of Object.entries(AREA_COORDINATES)) {
      if (lower.includes(key)) {
        updateStartingPoint({
          name: `${key.replace(/\b\w/g, (c) => c.toUpperCase())} (Al Ain)`,
          lat: coords.lat,
          lng: coords.lng,
        });
        setCustomOriginInput('');
        setShowOriginPicker(false);
        showAppToast(isAr ? 'تم تحديث نقطة الانطلاق بنجاح.' : 'Starting origin updated.', 'success');
        return;
      }
    }

    showAppToast(
      isAr ? 'يرجى إدخال إحداثيات صالحة مثل 24.2075, 55.7447 أو رابط خرائط جوجل.' : 'Enter valid coordinates (e.g. 24.2075, 55.7447) or a Google Maps link.',
      'warning'
    );
  };

  // Jump a stop directly to any position (0-based index) & persist order
  const handleMoveStopToPosition = (fromIndex: number, toIndex: number) => {
    if (
      fromIndex < 0 ||
      fromIndex >= stops.length ||
      toIndex < 0 ||
      toIndex >= stops.length ||
      fromIndex === toIndex
    ) {
      return;
    }
    const newStops = [...stops];
    const [moved] = newStops.splice(fromIndex, 1);
    newStops.splice(toIndex, 0, moved);

    const updated = newStops.map((s, i) => ({ ...s, sequence: i + 1 }));
    setStops(updated);

    const baseLayout: TripLayoutConfig =
      cloudRoute && cloudRoute.date === selectedDateStr
        ? {
            orderIds: [...(cloudRoute.orderIds || [])],
            addedIds: [...(cloudRoute.addedIds || [])],
            removedIds: [...(cloudRoute.removedIds || [])],
          }
        : loadTripLayout(selectedDateStr);
    baseLayout.orderIds = updated.map((s) => s.clientId);
    persistTripLayoutAndRoute(baseLayout);
    setHasCustomLayout(true);

    showAppToast(
      isAr
        ? `تم نقل المحطة إلى الترتيب رقم #${toIndex + 1}`
        : `Moved stop to position #${toIndex + 1}`,
      'success'
    );
  };

  // Reorder stops (move up / down) & persist order
  const handleMoveStop = (index: number, direction: 'up' | 'down') => {
    if (index < 0 || index >= stops.length) return;
    if ((direction === 'up' && index === 0) || (direction === 'down' && index === stops.length - 1)) return;
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    handleMoveStopToPosition(index, targetIndex);
  };

  const effectiveOrigin = useLiveMapsOrigin && liveCoords ? liveCoords : depotCoords;

  // Optimize route order (Nearest Neighbor algorithm from Live GPS or Depot) & persist order
  const handleOptimizeRoute = () => {
    if (stops.length <= 1) return;

    const applyOptimization = (originLat: number, originLng: number, usedLiveGps: boolean) => {
      const unvisited = [...stops];
      let currentLat = originLat;
      let currentLng = originLng;
      const sorted: ScheduledStop[] = [];

      while (unvisited.length > 0) {
        let nearestIdx = 0;
        let minDistance = Infinity;

        unvisited.forEach((stop, idx) => {
          const dist = calculateDistanceKm(currentLat, currentLng, stop.latitude, stop.longitude);
          if (dist < minDistance) {
            minDistance = dist;
            nearestIdx = idx;
          }
        });

        const nextStop = unvisited[nearestIdx];
        sorted.push(nextStop);
        currentLat = nextStop.latitude;
        currentLng = nextStop.longitude;
        unvisited.splice(nearestIdx, 1);
      }

      const reindexed = sorted.map((s, i) => ({ ...s, sequence: i + 1 }));
      setStops(reindexed);

      const baseLayout: TripLayoutConfig =
        cloudRoute && cloudRoute.date === selectedDateStr
          ? {
              orderIds: [...(cloudRoute.orderIds || [])],
              addedIds: [...(cloudRoute.addedIds || [])],
              removedIds: [...(cloudRoute.removedIds || [])],
            }
          : loadTripLayout(selectedDateStr);
      baseLayout.orderIds = reindexed.map((s) => s.clientId);
      persistTripLayoutAndRoute(baseLayout);
      setHasCustomLayout(true);
      showAppToast(
        usedLiveGps
          ? isAr
            ? 'تم ترتيب المحطات حسب الأقرب من موقعك المباشر (GPS) ومزامنة الترتيب.'
            : 'Stops reordered nearest-first from your live GPS location.'
          : isAr
          ? 'تم ترتيب المحطات حسب الأقرب من نقطة الانطلاق وحفظ الترتيب.'
          : 'Stops reordered nearest-first from depot.',
        'success'
      );
    };

    if (useLiveMapsOrigin && !liveCoords && typeof navigator !== 'undefined' && navigator.geolocation) {
      setIsLocatingGps(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          setLiveCoords(coords);
          setIsLocatingGps(false);
          applyOptimization(coords.lat, coords.lng, true);
        },
        () => {
          setIsLocatingGps(false);
          applyOptimization(depotCoords.lat, depotCoords.lng, false);
        },
        { enableHighAccuracy: true, timeout: 4500 }
      );
      return;
    }

    applyOptimization(effectiveOrigin.lat, effectiveOrigin.lng, Boolean(useLiveMapsOrigin && liveCoords));
  };

  const routeLegs = React.useMemo(() => splitRouteLegs(stops, 10), [stops]);
  const safeLegIndex = Math.min(activeLegIndex, Math.max(0, routeLegs.length - 1));

  // Construct Google Maps Multi-Stop Navigation URL for a specific leg (max 10 stops per leg)
  const generateGoogleMapsMultiStopUrl = (legIdx: number = safeLegIndex): string => {
    if (!stops.length || !routeLegs[legIdx]?.length) {
      if (useLiveMapsOrigin) {
        return `https://www.google.com/maps/dir/?api=1&travelmode=driving`;
      }
      return `https://www.google.com/maps/dir/?api=1&origin=${depotCoords.lat},${depotCoords.lng}`;
    }

    const legStops = routeLegs[legIdx];
    const originStop = legIdx > 0 ? routeLegs[legIdx - 1][routeLegs[legIdx - 1].length - 1] : null;
    const omitOriginForLiveGps = legIdx === 0 && useLiveMapsOrigin;
    const origin = originStop
      ? `${originStop.latitude},${originStop.longitude}`
      : `${effectiveOrigin.lat},${effectiveOrigin.lng}`;

    const destinationStop = legStops[legStops.length - 1];
    const destination = `${destinationStop.latitude},${destinationStop.longitude}`;

    const waypointsStops = legStops.slice(0, legStops.length - 1);
    const waypoints = waypointsStops.map((s) => `${s.latitude},${s.longitude}`).join('|');

    const originParam = omitOriginForLiveGps ? '' : `&origin=${encodeURIComponent(origin)}`;

    if (waypointsStops.length > 0) {
      return `https://www.google.com/maps/dir/?api=1${originParam}&destination=${encodeURIComponent(destination)}&waypoints=${encodeURIComponent(waypoints)}&travelmode=driving`;
    }

    return `https://www.google.com/maps/dir/?api=1${originParam}&destination=${encodeURIComponent(destination)}&travelmode=driving`;
  };

  // Launch Google Maps Trip for active leg
  const handleStartTrip = (legIdx: number = safeLegIndex) => {
    const url = generateGoogleMapsMultiStopUrl(legIdx);
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const selectedVehicleObj = fleetVehicles.find((v) => v.id === selectedVehicleId);

  // Generate WhatsApp Share Message for Drivers (with Vehicle/Driver + ALL legs links)
  const generateWhatsAppRouteText = (): string => {
    const dateFormatted = parseLocalDate(selectedDateStr).toLocaleDateString(isAr ? 'ar-AE' : 'en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });

    const startLabel = useLiveMapsOrigin
      ? (isAr ? 'الموقع المباشر للجهاز (GPS)' : 'Live Device GPS')
      : depotCoords.name;

    const vehicleLine = selectedVehicleObj
      ? isAr
        ? `🚚 *المركبة:* ${selectedVehicleObj.name} (${selectedVehicleObj.plateNumber})\n`
        : `🚚 *Vehicle:* ${selectedVehicleObj.name} (${selectedVehicleObj.plateNumber})\n`
      : '';
    const driverLine = selectedDriverName
      ? isAr
        ? `👷 *السائق المسؤول:* ${selectedDriverName}\n`
        : `👷 *Assigned Driver:* ${selectedDriverName}\n`
      : '';

    let text = isAr
      ? `🚛 *جدول رحلة العمليات والمسار الميداني - شركة وينجي* 📍\n\n` +
        `📅 *التاريخ:* ${dateFormatted}\n` +
        vehicleLine +
        driverLine +
        `📍 *نقطة الانطلاق:* ${startLabel}\n` +
        `🏁 *عدد المحطات المجدولة:* ${stops.length} عملاء\n\n` +
        `----------------------------------------\n` +
        `📋 *تسلسل المحطات الميدانية:*\n`
      : `🚛 *Field Route & Multi-Stop Dispatch - Wingi Solutions* 📍\n\n` +
        `📅 *Date:* ${dateFormatted}\n` +
        vehicleLine +
        driverLine +
        `📍 *Start Point:* ${startLabel}\n` +
        `🏁 *Total Stops:* ${stops.length} Clients\n\n` +
        `----------------------------------------\n` +
        `📋 *Scheduled Sequence:*\n`;

    stops.forEach((s) => {
      const clientName = isAr && s.client.nameAr ? s.client.nameAr : s.client.name;
      const branchText = s.client.branchName ? ` (${s.client.branchName})` : '';
      const statusBadge = s.status === 'done' ? '✅' : s.status === 'rescheduled' ? '🔄' : '⏳';

      text += `${s.sequence}️⃣ ${statusBadge} *${clientName}*${branchText}\n`;
      text += `   📍 ${s.locationName}\n`;
      text += `   📞 ${s.client.phone}\n`;
      text += `   🗺️ https://www.google.com/maps/search/?api=1&query=${s.latitude},${s.longitude}\n\n`;
    });

    if (routeLegs.length <= 1) {
      const googleMapsUrl = generateGoogleMapsMultiStopUrl(0);
      text += isAr
        ? `🚀 *رابط الملاحة المباشر لجميع المحطات (خرائط جوجل):*\n${googleMapsUrl}\n\nبالتوفيق للفريق الميداني! 🧼`
        : `🚀 *Direct Multi-Stop Google Maps Navigation URL:*\n${googleMapsUrl}\n\nDrive safely and ensure full quality standards! 🧼`;
    } else {
      text += isAr
        ? `🚀 *روابط الملاحة على مراحل (بحد أقصى 10 محطات لكل مرحلة):*\n`
        : `🚀 *Multi-Leg Google Maps Navigation Links (10 stops max per leg):*\n`;
      routeLegs.forEach((leg, lIdx) => {
        const startSeq = lIdx * 10 + 1;
        const endSeq = lIdx * 10 + leg.length;
        text += `• Leg ${lIdx + 1} (${startSeq}–${endSeq}): ${generateGoogleMapsMultiStopUrl(lIdx)}\n`;
      });
      text += isAr
        ? `\nبالتوفيق للفريق الميداني! 🧼`
        : `\nDrive safely and ensure full quality standards! 🧼`;
    }

    return text;
  };

  const handleShareWhatsAppRoute = () => {
    const text = generateWhatsAppRouteText();
    const encoded = encodeURIComponent(text);
    window.open(`https://wa.me/?text=${encoded}`, '_blank', 'noopener,noreferrer');
  };

  const handleCopyRouteLink = () => {
    const url = generateGoogleMapsMultiStopUrl(safeLegIndex);
    navigator.clipboard.writeText(url);
    setIsCopiedRouteLink(true);
    setTimeout(() => setIsCopiedRouteLink(false), 2000);
  };

  // Filtered stops for quick search inside trip view
  const filteredStops = stops.filter((s) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      s.client.name.toLowerCase().includes(q) ||
      (s.client.nameAr && s.client.nameAr.toLowerCase().includes(q)) ||
      (s.client.branchName && s.client.branchName.toLowerCase().includes(q)) ||
      s.client.phone.includes(q) ||
      s.locationName.toLowerCase().includes(q)
    );
  });

  // Calculate total trip distance from Effective Origin -> Stop 1 -> ... -> Stop N
  let totalTripKm = 0;
  if (stops.length > 0) {
    let currLat = effectiveOrigin.lat;
    let currLng = effectiveOrigin.lng;
    stops.forEach((s) => {
      totalTripKm += calculateDistanceKm(currLat, currLng, s.latitude, s.longitude);
      currLat = s.latitude;
      currLng = s.longitude;
    });
  }

  const completedCount = stops.filter((s) => s.status === 'done').length;
  const pendingCount = stops.filter((s) => s.status === 'pending').length;

  return (
    <div className="space-y-4 sm:space-y-5 animate-fade-in pb-12">
      {/* Driver Route Hero Card */}
      <div className="bg-slate-900 dark:bg-slate-950 text-white p-5 sm:p-6 rounded-2xl border border-slate-800 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-300">
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-400">
                <Navigation className="w-3.5 h-3.5" />
                <span>{isAr ? 'مسار السائق الميداني' : 'Driver GPS Route'}</span>
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums font-semibold text-white">
                {formatDateDDMMYYYY(selectedDateStr)}
              </span>

              {!isOnline && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-rose-300 font-semibold">
                    <WifiOff className="w-3.5 h-3.5" />
                    <span>{isAr ? 'وضع أوفلاين' : 'Offline Mode'}</span>
                  </span>
                </>
              )}

              {offlinePendingCount > 0 && (
                <button
                  type="button"
                  onClick={triggerOfflineSync}
                  disabled={isOfflineSyncing || !isOnline}
                  className="px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 bg-amber-500/20 text-amber-200 border border-amber-500/40 hover:bg-amber-500/30 transition cursor-pointer"
                >
                  {isOfflineSyncing ? <WingiInlineLoader className="w-4 h-4" /> : <RefreshCw className="w-3.5 h-3.5 text-amber-300" />}
                  <span>
                    {isOfflineSyncing
                      ? isAr
                        ? 'جاري المزامنة...'
                        : 'Syncing...'
                      : isAr
                      ? `مزامنة ${offlinePendingCount} زيارات`
                      : `Sync ${offlinePendingCount} Queued`}
                  </span>
                </button>
              )}
            </div>

            {lastSyncNotice && (
              <div className="px-3 py-1.5 bg-emerald-500/20 border border-emerald-500/40 rounded-xl text-xs text-emerald-200 font-medium flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{lastSyncNotice}</span>
              </div>
            )}

            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
              {isAr ? 'خطة رحلة اليوم والتوجيه المباشر' : 'Daily Route & Turn-by-Turn Navigation'}
            </h2>

            {/* Clean Inline Summary Metrics (no boxed KPI bloat) */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm text-slate-300 tabular-nums pt-0.5">
              <span>
                <strong className="text-white font-semibold">{stops.length}</strong>{' '}
                {isAr ? 'محطات' : 'stops'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-emerald-400">
                <strong className="font-semibold">{completedCount}</strong>{' '}
                {isAr ? 'مكتملة' : 'done'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-amber-300">
                <strong className="font-semibold">{pendingCount}</strong>{' '}
                {isAr ? 'متبقية' : 'left'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-indigo-300">
                ~{totalTripKm.toFixed(1)} km
              </span>
            </div>
          </div>

          {/* Primary Driver Action: Launch Google Maps + Share */}
          <div className="flex flex-col items-stretch sm:items-end gap-2.5 shrink-0">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <button
                type="button"
                onClick={() => handleStartTrip(safeLegIndex)}
                disabled={!stops.length}
                className="min-h-[48px] px-5 py-3 bg-emerald-500 hover:bg-emerald-400 active:scale-[0.99] text-slate-950 font-bold text-sm rounded-xl transition cursor-pointer flex items-center justify-center gap-2.5 disabled:opacity-50 disabled:pointer-events-none shadow-sm"
              >
                <Navigation className="w-4 h-4 fill-slate-950 stroke-slate-950 shrink-0" />
                <span className="whitespace-nowrap">
                  {routeLegs.length > 1
                    ? isAr
                      ? `فتح المرحلة ${safeLegIndex + 1} في الخرائط`
                      : `Start Leg ${safeLegIndex + 1} in Maps`
                    : isAr
                    ? `بدء الرحلة في خرائط جوجل (${stops.length})`
                    : `Start Route in Google Maps (${stops.length})`}
                </span>
                <ExternalLink className="w-4 h-4 text-slate-950 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => setShowShareModal(true)}
                disabled={!stops.length}
                className="min-h-[48px] px-4 py-3 bg-slate-800 hover:bg-slate-700 text-white font-semibold text-sm rounded-xl transition border border-slate-700 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Share2 className="w-4 h-4 text-emerald-400" />
                <span>{isAr ? 'مشاركة' : 'Share Route'}</span>
              </button>
            </div>

            {routeLegs.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5 bg-slate-800/80 p-1.5 rounded-xl border border-slate-700">
                <span className="text-xs font-medium text-slate-300 px-1.5">
                  {isAr ? 'المراحل (10 محطات كحد أقصى):' : 'Legs (10 max):'}
                </span>
                {routeLegs.map((leg, lIdx) => {
                  const startSeq = lIdx * 10 + 1;
                  const endSeq = lIdx * 10 + leg.length;
                  return (
                    <button
                      key={lIdx}
                      type="button"
                      onClick={() => setActiveLegIndex(lIdx)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-semibold transition cursor-pointer ${
                        safeLegIndex === lIdx
                          ? 'bg-emerald-500 text-slate-950'
                          : 'bg-slate-900 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      Leg {lIdx + 1} ({startSeq}–{endSeq})
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Date, Route Actions & Collapsible Dispatch Settings */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Trip Date Selector */}
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <Calendar className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>{isAr ? 'التاريخ:' : 'Date:'}</span>
            </label>

            <input
              type="date"
              value={selectedDateStr}
              onChange={(e) => setSelectedDateStr(e.target.value)}
              className="min-h-[42px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono"
            />

            {(() => {
              const localTodayStr = getLocalDateStr();
              const tmr = new Date();
              tmr.setDate(tmr.getDate() + 1);
              const localTomorrowStr = getLocalDateStr(tmr);
              return (
                <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setSelectedDateStr(localTodayStr)}
                    className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                      selectedDateStr === localTodayStr
                        ? 'bg-white dark:bg-slate-700 text-emerald-600 dark:text-emerald-300 shadow-2xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {isAr ? 'اليوم' : 'Today'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedDateStr(localTomorrowStr)}
                    className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                      selectedDateStr === localTomorrowStr
                        ? 'bg-white dark:bg-slate-700 text-emerald-600 dark:text-emerald-300 shadow-2xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {isAr ? 'غداً' : 'Tomorrow'}
                  </button>
                </div>
              );
            })()}
          </div>

          {/* Route Sequence Tools */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAddStopModal(true)}
              className="min-h-[42px] px-3.5 py-2 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>{isAr ? 'إضافة محطة' : 'Add Stop'}</span>
            </button>

            <button
              type="button"
              onClick={handleOptimizeRoute}
              disabled={stops.length <= 1 || isLocatingGps}
              className="min-h-[42px] px-3.5 py-2 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {isLocatingGps ? (
                <WingiInlineLoader className="w-5 h-5" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              <span>{isAr ? 'ترتيب الأقرب أولاً' : 'Optimize Order'}</span>
            </button>

            {hasCustomLayout && (
              <button
                type="button"
                onClick={handleResetRouteLayout}
                className="min-h-[42px] px-3 py-2 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                title={isAr ? 'استعادة الترتيب التلقائي لهذا اليوم' : 'Reset custom order & removed stops'}
              >
                <RotateCcw className="w-4 h-4" />
                <span>{isAr ? 'استعادة' : 'Reset'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleCopyRouteLink}
              disabled={!stops.length}
              className="min-h-[42px] px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {isCopiedRouteLink ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4 text-slate-500" />}
              <span>{isCopiedRouteLink ? (isAr ? 'تم النسخ' : 'Copied') : (isAr ? 'نسخ الرابط' : 'Copy Link')}</span>
            </button>
          </div>
        </div>

        {/* 1-Line Collapsible Dispatch Settings Summary (Vehicle, Driver, Start Point) */}
        <div className="border-t border-slate-100 dark:border-slate-800 pt-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/70 rounded-xl">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-700 dark:text-slate-200 min-w-0">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <Truck className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>
                  {selectedVehicleObj
                    ? `${selectedVehicleObj.plateNumber} · ${selectedVehicleObj.name}`
                    : isAr
                    ? 'مركبة غير محددة'
                    : 'No Vehicle Assigned'}
                </span>
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
              <span className="inline-flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                <span>{selectedDriverName || (isAr ? 'بدون سائق' : 'No Driver')}</span>
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
              <span className="inline-flex items-center gap-1.5">
                {useLiveMapsOrigin ? (
                  <Navigation className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                ) : (
                  <Building2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                )}
                <span>
                  {isAr ? 'الانطلاق:' : 'Start:'}{' '}
                  <strong>
                    {useLiveMapsOrigin
                      ? isAr
                        ? 'GPS المباشر'
                        : 'Live GPS'
                      : depotCoords.name}
                  </strong>
                </span>
              </span>
            </div>

            <button
              type="button"
              onClick={() => setShowOriginPicker((v) => !v)}
              className="min-h-[38px] px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold transition flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
            >
              <span>{showOriginPicker ? (isAr ? 'إخفاء الإعدادات' : 'Done') : (isAr ? 'تعديل المركبة ونقطة الانطلاق' : 'Change Vehicle / Start')}</span>
              {showOriginPicker ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>

          {showOriginPicker && (
            <div className="mt-3 p-4 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl space-y-4 animate-fade-in">
              {/* Fleet Vehicle & Driver */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {isAr ? 'المركبة المخصصة للرحلة' : 'Dispatch Vehicle'}
                  </label>
                  <select
                    value={selectedVehicleId}
                    onChange={(e) => handleVehicleSelectionChange(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="">{isAr ? '— اختر مركبة الأسطول —' : '— Select Fleet Vehicle —'}</option>
                    {fleetVehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.plateNumber} · {v.name}
                        {v.assignedDriverName ? ` (${v.assignedDriverName})` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {isAr ? 'السائق / الفني المسؤول' : 'Driver / Field Lead'}
                  </label>
                  <input
                    type="text"
                    list="trip-driver-suggestions"
                    value={selectedDriverName}
                    onChange={(e) => setSelectedDriverName(e.target.value)}
                    onBlur={(e) => handleDriverSelectionChange(e.target.value)}
                    placeholder={isAr ? 'اسم السائق أو الفني...' : 'Driver or technician name...'}
                    className="w-full min-h-[42px] px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <datalist id="trip-driver-suggestions">
                    {staffDrivers.map((u) => (
                      <option key={u.id} value={u.name} />
                    ))}
                  </datalist>
                </div>
              </div>

              {/* Starting Point Presets + Coordinates Input */}
              <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {isAr ? 'نقطة انطلاق الرحلة:' : 'Starting Point:'}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={handleSelectLiveGpsOrigin}
                    className={`min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer flex items-center gap-1.5 transition ${
                      useLiveMapsOrigin
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white dark:bg-slate-900 hover:bg-indigo-50 text-indigo-700 dark:text-indigo-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    <span>{isAr ? 'موقع الجهاز المباشر (GPS)' : 'Live Device GPS'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      updateStartingPoint(DEFAULT_DEPOT);
                      setShowOriginPicker(false);
                    }}
                    className={`min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition ${
                      !useLiveMapsOrigin && depotCoords.name === DEFAULT_DEPOT.name
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white dark:bg-slate-900 hover:bg-emerald-50 text-emerald-700 dark:text-emerald-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {isAr ? 'المستودع الرئيسي (الصناعية)' : 'HQ Depot (Sanaiya)'}
                  </button>

                  {[
                    { key: 'al jimi', label: isAr ? 'الجيمي' : 'Al Jimi' },
                    { key: 'al khabisi', label: isAr ? 'الخبيصي' : 'Al Khabisi' },
                    { key: 'al mutaredh', label: isAr ? 'المعترض' : 'Al Mutaredh' },
                    { key: 'al muwaiji', label: isAr ? 'المويجعي' : 'Al Muwaiji' },
                    { key: 'al maqam', label: isAr ? 'المقام' : 'Al Maqam' },
                    { key: 'hili', label: isAr ? 'هيلي' : 'Hili' },
                    { key: 'al towayya', label: isAr ? 'الطوية' : 'Al Towayya' },
                    { key: 'zakher', label: isAr ? 'زاخر' : 'Zakher' },
                    { key: 'falaj hazzaa', label: isAr ? 'فلج هزاع' : 'Falaj Hazzaa' },
                    { key: 'al foah', label: isAr ? 'الفوعه' : 'Al Foah' },
                    { key: 'mezyad', label: isAr ? 'مزيد' : 'Mezyad' },
                  ].map((area) => {
                    const c = AREA_COORDINATES[area.key];
                    if (!c) return null;
                    const areaTitle = `${area.label} (Al Ain)`;
                    const isSelected = !useLiveMapsOrigin && depotCoords.name === areaTitle;
                    return (
                      <button
                        key={area.key}
                        type="button"
                        onClick={() => {
                          updateStartingPoint({ name: areaTitle, lat: c.lat, lng: c.lng });
                          setShowOriginPicker(false);
                        }}
                        className={`min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition ${
                          isSelected
                            ? 'bg-slate-900 dark:bg-emerald-600 text-white border-slate-900'
                            : 'bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {area.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <input
                    type="text"
                    value={customOriginInput}
                    onChange={(e) => setCustomOriginInput(e.target.value)}
                    placeholder={isAr ? 'أو الصق إحداثيات (24.2075, 55.7447) أو رابط خرائط جوجل...' : 'Or paste coordinates (24.2075, 55.7447) or Google Maps link...'}
                    className="flex-1 min-h-[40px] px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={handleApplyCustomOrigin}
                    className="min-h-[40px] px-4 py-2 bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold transition cursor-pointer shrink-0"
                  >
                    {isAr ? 'تطبيق' : 'Set Start'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Filter / Search inside stops */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder={isAr ? 'ابحث عن عميل أو منطقة في رحلة اليوم...' : 'Search client or area in this route...'}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full min-h-[44px] pl-10 pr-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-sm text-slate-800 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>

        <div className="text-xs text-slate-500 dark:text-slate-400 font-semibold tabular-nums">
          {filteredStops.length} / {stops.length} {isAr ? 'محطات مجدولة' : 'stops'}
        </div>
      </div>

      {/* Multi-Stop Sequence Cards */}
      {!stops.length ? (
        <div className="p-10 text-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl space-y-3">
          <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400 mx-auto flex items-center justify-center">
            <Calendar className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-slate-800 dark:text-white">
            {isAr ? 'لا توجد زيارات مجدولة لهذا التاريخ' : 'No stops scheduled for this date'}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {isAr
              ? 'اختر تاريخاً آخر من الأعلى أو اضغط إضافة محطة لإدراج عميل في مسار اليوم.'
              : 'Pick another date above or add a client stop manually to build this route.'}
          </p>
          <button
            type="button"
            onClick={() => setShowAddStopModal(true)}
            className="min-h-[44px] px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{isAr ? 'إضافة محطة للرحلة' : 'Add Stop to Route'}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredStops.map((stop) => {
            const trueIndex = stops.findIndex((s) => s.clientId === stop.clientId);
            const clientName = isAr && stop.client.nameAr ? stop.client.nameAr : stop.client.name;
            const secondName = stop.client.nameAr && !isAr ? stop.client.nameAr : stop.client.name;
            const singleStopNavUrl = `https://www.google.com/maps/dir/?api=1&destination=${stop.latitude},${stop.longitude}`;
            const arrivedAt = arrivalTimes[`${selectedDateStr}_${stop.clientId}`];
            const isPending = stop.status === 'pending' || stop.status === 'rescheduled';

            return (
              <div
                key={stop.clientId}
                className={`p-4 sm:p-5 bg-white dark:bg-slate-900 rounded-2xl border transition ${
                  stop.status === 'done'
                    ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/20 dark:bg-emerald-950/10'
                    : stop.status === 'rescheduled'
                    ? 'border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/15 dark:bg-indigo-950/10'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  {/* Left: Sequence & Stop Info */}
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div className="flex flex-col items-center gap-1 shrink-0">
                      <label
                        title={
                          isAr
                            ? 'اضغط لتغيير ترتيب المحطة مباشرة'
                            : 'Tap to jump this stop to any position'
                        }
                        className={`relative w-12 h-10 rounded-xl flex items-center justify-center gap-0.5 font-bold text-sm tabular-nums cursor-pointer transition active:scale-95 ring-1 ring-inset ring-white/15 hover:brightness-110 ${
                          stop.status === 'done'
                            ? 'bg-emerald-600 text-white'
                            : stop.status === 'rescheduled'
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-900 dark:bg-slate-700 text-white'
                        }`}
                      >
                        <span className="pointer-events-none select-none">#{stop.sequence}</span>
                        {stops.length > 1 && (
                          <ChevronDown className="w-3 h-3 opacity-75 pointer-events-none shrink-0" />
                        )}
                        {stops.length > 1 && (
                          <select
                            value={trueIndex}
                            onChange={(e) => {
                              const nextIdx = Number(e.target.value);
                              if (!Number.isNaN(nextIdx) && nextIdx !== trueIndex) {
                                handleMoveStopToPosition(trueIndex, nextIdx);
                              }
                            }}
                            aria-label={
                              isAr
                                ? `تغيير ترتيب المحطة ${clientName}`
                                : `Change position for ${clientName}`
                            }
                            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                          >
                            {stops.map((_, optIdx) => (
                              <option key={optIdx} value={optIdx}>
                                {isAr
                                  ? `#${optIdx + 1}${optIdx === trueIndex ? ' (الحالي)' : ''}`
                                  : `#${optIdx + 1}${optIdx === trueIndex ? ' (Current)' : ''}`}
                              </option>
                            ))}
                          </select>
                        )}
                      </label>

                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => handleMoveStop(trueIndex, 'up')}
                          disabled={trueIndex <= 0}
                          className="p-1.5 text-slate-400 hover:text-slate-800 dark:hover:text-white disabled:opacity-25 cursor-pointer rounded-md"
                          title="Move Up"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveStop(trueIndex, 'down')}
                          disabled={trueIndex < 0 || trueIndex >= stops.length - 1}
                          className="p-1.5 text-slate-400 hover:text-slate-800 dark:hover:text-white disabled:opacity-25 cursor-pointer rounded-md"
                          title="Move Down"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <SaveActionButton
                          compact
                          onClick={() => handleDeleteStop(trueIndex)}
                          className="p-1.5 text-rose-400 hover:text-rose-600 dark:hover:text-rose-300 transition cursor-pointer rounded-md"
                          title={isAr ? 'حذف المحطة' : 'Remove Stop'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </SaveActionButton>
                      </div>
                    </div>

                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <h3 className="text-base font-bold text-slate-900 dark:text-white">
                          {clientName}
                        </h3>
                        {secondName && secondName !== clientName && (
                          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            · {secondName}
                          </span>
                        )}
                        {stop.client.branchName && (
                          <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                            · {stop.client.branchName}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                          <span>{stop.locationName}</span>
                          {!stop.hasExactCoords && (
                            <span className="text-amber-600 dark:text-amber-400">
                              ({isAr ? 'منطقة تقريبية' : 'approx.'})
                            </span>
                          )}
                        </span>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                        <span>{stop.client.serviceType}</span>
                        {stop.client.phone && (
                          <>
                            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                            <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                              {stop.client.phone}
                            </span>
                          </>
                        )}
                      </div>

                      {/* Clean Inline Status + Arrival Line */}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs pt-0.5">
                        <span
                          className={`inline-flex items-center gap-1.5 font-semibold ${
                            stop.status === 'done'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : stop.status === 'rescheduled'
                              ? 'text-indigo-700 dark:text-indigo-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {stop.status === 'done' ? (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          ) : stop.status === 'rescheduled' ? (
                            <RefreshCw className="w-3.5 h-3.5" />
                          ) : (
                            <Clock className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {stop.status === 'done'
                              ? isAr
                                ? 'مكتمل وموثق'
                                : 'Completed'
                              : stop.status === 'rescheduled'
                              ? isAr
                                ? 'مؤجل لهذا اليوم'
                                : 'Rescheduled'
                              : isAr
                              ? 'في انتظار التنفيذ'
                              : 'Pending'}
                          </span>
                        </span>

                        {(arrivedAt || (stop.log?.timeIn && stop.log.timeIn !== '00:00')) && (
                          <span className="inline-flex items-center gap-1 font-mono text-indigo-700 dark:text-indigo-300">
                            <Clock className="w-3.5 h-3.5" />
                            <span>
                              {stop.status === 'done' && stop.log?.timeIn
                                ? `${stop.log.timeIn}${stop.log.timeOut ? ` – ${stop.log.timeOut}` : ''}`
                                : `${isAr ? 'الوصول:' : 'Arrived'} ${arrivedAt || stop.log?.timeIn}`}
                            </span>
                          </span>
                        )}

                        {stop.isOffDay && (
                          <span className="text-amber-700 dark:text-amber-300 font-medium">
                            {isAr ? 'عطلة:' : 'Off-Day:'} {stop.offDayReason}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right: Touch-Friendly Driver Action Bar (44px+ targets) */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0 pt-3 lg:pt-0 border-t lg:border-t-0 border-slate-100 dark:border-slate-800">
                    {/* Primary Action: Log Visit / Edit Log */}
                    <button
                      type="button"
                      onClick={() => openLogModalForStop(stop)}
                      className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                        stop.status === 'done'
                          ? 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700'
                          : 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>
                        {stop.status === 'done'
                          ? isAr
                            ? 'تعديل السجل'
                            : 'Edit Log'
                          : isAr
                          ? 'تسجيل الزيارة'
                          : 'Log Visit'}
                      </span>
                    </button>

                    {/* 1-Tap Arrival Check-in */}
                    {isPending && (
                      <button
                        type="button"
                        onClick={() => handleMarkArrived(stop)}
                        className="min-h-[44px] px-3.5 py-2 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/50 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                        title={isAr ? 'تسجيل وقت الوصول الآن' : 'Record current time as arrival'}
                      >
                        <Clock className="w-4 h-4" />
                        <span>{arrivedAt ? arrivedAt : isAr ? 'وصلت' : 'Arrived'}</span>
                      </button>
                    )}

                    {/* Navigate Single Stop */}
                    <a
                      href={singleStopNavUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] px-3.5 py-2 bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white rounded-xl text-xs font-semibold transition flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Navigation className="w-4 h-4 text-emerald-400" />
                      <span>{isAr ? 'الموقع' : 'Navigate'}</span>
                    </a>

                    {/* Move / Reschedule Date */}
                    <button
                      type="button"
                      onClick={() => handleOpenShiftModal(stop)}
                      className="min-h-[44px] px-3.5 py-2 bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-slate-700 text-indigo-700 dark:text-indigo-300 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                      title={isAr ? 'تغيير موعد الزيارة' : 'Move / Reschedule Date'}
                    >
                      <RefreshCw className="w-4 h-4" />
                      <span>{isAr ? 'تأجيل' : 'Move'}</span>
                    </button>

                    {/* Certificate / Job Card */}
                    <button
                      type="button"
                      onClick={() => setSelectedStopForCert(stop)}
                      className="min-h-[44px] px-3.5 py-2 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                      title={isAr ? 'الشهادة وبطاقة العمل' : 'Certificate & Job Card'}
                    >
                      <FileText className="w-4 h-4" />
                      <span>{isAr ? 'الشهادة' : 'Cert'}</span>
                    </button>

                    {/* Call & WhatsApp */}
                    <a
                      href={`tel:${stop.client.phone}`}
                      className="min-h-[44px] px-3 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      title={isAr ? 'اتصال' : 'Call'}
                    >
                      <Phone className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      <span className="hidden sm:inline">{isAr ? 'اتصال' : 'Call'}</span>
                    </a>

                    <a
                      href={`https://wa.me/${stop.client.phone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                        isAr
                          ? `السلام عليكم فريق ${stop.client.name}، نحن في الطريق إليكم لبدء خدمة تنظيف وتفريغ مصيدة الدهون. وشكراً!`
                          : `Hello ${stop.client.name}, our team is en route to your location for scheduled grease trap cleaning. Thank you!`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] px-3 py-2 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      title="WhatsApp"
                    >
                      <MessageSquare className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <span className="hidden sm:inline">WhatsApp</span>
                    </a>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Share Route WhatsApp Modal */}
      {showShareModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 animate-fade-in">
          <div className="bg-white dark:bg-slate-900 w-full max-w-xl rounded-2xl p-5 sm:p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Share2 className="w-5 h-5 text-emerald-600" />
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {isAr ? 'مشاركة مسار الرحلة' : 'Share Route Dispatch'}
                </h3>
              </div>
              <button
                onClick={() => setShowShareModal(false)}
                className="p-2 text-slate-400 hover:text-slate-800 dark:hover:text-white transition rounded-xl cursor-pointer"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                {isAr ? 'نص رسالة الواتساب للفريق:' : 'WhatsApp Route Message Preview:'}
              </label>
              <textarea
                readOnly
                value={generateWhatsAppRouteText()}
                className="w-full h-56 p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl font-mono text-xs text-slate-800 dark:text-slate-200 leading-relaxed focus:outline-none resize-none"
              />
            </div>

            <div className="flex flex-col sm:flex-row items-center gap-2.5 pt-2">
              <button
                onClick={handleShareWhatsAppRoute}
                className="w-full sm:flex-1 min-h-[44px] py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer"
              >
                <MessageSquare className="w-4 h-4" />
                <span>{isAr ? 'إرسال عبر واتساب' : 'Send via WhatsApp'}</span>
              </button>

              <button
                onClick={handleCopyRouteLink}
                className="w-full sm:flex-1 min-h-[44px] py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold transition flex items-center justify-center gap-2 cursor-pointer"
              >
                {isCopiedRouteLink ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4 text-slate-500" />}
                <span>{isCopiedRouteLink ? (isAr ? 'تم النسخ' : 'Copied!') : (isAr ? 'نسخ رابط الخريطة' : 'Copy Map Link')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bilingual Official PDF Certificate & Job Card Modal */}
      {selectedStopForCert && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/80 backdrop-blur-md p-4 overflow-y-auto animate-fade-in print:p-0 print:bg-white">
          <style>{`
            @media print {
              body * { visibility: hidden; }
              #trip-jobcard-print-area, #trip-jobcard-print-area * { visibility: visible; }
              #trip-jobcard-print-area {
                position: absolute; left: 0; top: 0; width: 100%;
                margin: 0 !important; padding: 1.5rem !important;
                background: white !important; border: none !important;
              }
              .no-print { display: none !important; }
            }
          `}</style>

          <div className="flex flex-col max-h-[95vh] w-full max-w-2xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden print:shadow-none print:border-none print:max-h-none">
            {/* Modal Topbar */}
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between no-print shrink-0">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-indigo-400" />
                <span className="text-xs font-bold uppercase tracking-widest">
                  {isAr ? 'معاينة بطاقة العمل والشهادة المعتمدة' : 'Official Job Card & Compliance Certificate'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStopForCert(null)}
                className="text-slate-400 hover:text-white transition p-1 hover:bg-white/10 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Language & Layout Toggles */}
            <div className="bg-slate-100 border-b border-slate-200 px-6 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3 no-print shrink-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">{isAr ? 'اللغة:' : 'Language:'}</span>
                <div className="flex bg-slate-200 p-1 rounded-xl">
                  <button
                    onClick={() => setCertLang('en')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold uppercase cursor-pointer ${certLang === 'en' ? 'bg-white text-indigo-600 shadow-xs' : 'text-slate-600'}`}
                  >
                    English
                  </button>
                  <button
                    onClick={() => setCertLang('ar')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold uppercase cursor-pointer ${certLang === 'ar' ? 'bg-white text-indigo-600 shadow-xs' : 'text-slate-600'}`}
                  >
                    العربية
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">{isAr ? 'نوع التقرير:' : 'Type:'}</span>
                <div className="flex bg-slate-200 p-1 rounded-xl">
                  <button
                    onClick={() => setCertViewMode('client')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold uppercase cursor-pointer ${certViewMode === 'client' ? 'bg-white text-indigo-600 shadow-xs' : 'text-slate-600'}`}
                  >
                    {isAr ? 'نسخة العميل' : 'Client Copy'}
                  </button>
                  {canViewFinancials(currentUser?.role) && (
                    <button
                      onClick={() => setCertViewMode('accountant')}
                      className={`px-3 py-1 rounded-lg text-xs font-bold uppercase cursor-pointer ${certViewMode === 'accountant' ? 'bg-white text-indigo-600 shadow-xs' : 'text-slate-600'}`}
                    >
                      {isAr ? 'نسخة المحاسب' : 'Accountant Copy'}
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Printable Certificate Layout (Unified OfficialComplianceCertificateSheet) */}
            <div id="trip-jobcard-print-area" className="flex-1 overflow-y-auto p-6 sm:p-8 space-y-5 print:overflow-visible bg-white" dir={certLang === 'ar' ? 'rtl' : 'ltr'}>
              {certViewMode === 'accountant' && canViewFinancials(currentUser?.role) && (
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
                  <span className="font-bold text-slate-600 uppercase tracking-wider font-sans">
                    {certLang === 'ar' ? 'بيان المحاسبة / الاشتراك:' : 'Accountant Ledger Summary:'}
                  </span>
                  <div className="flex items-center gap-4 text-slate-800 font-bold">
                    <span>
                      {certLang === 'ar' ? 'سعر الخدمة:' : 'Price/Clean:'} د.إ {selectedStopForCert.client.pricePerClean || 0}
                    </span>
                    <span>
                      {certLang === 'ar' ? 'مرجع العميل:' : 'Client ID:'} #{selectedStopForCert.clientId}
                    </span>
                  </div>
                </div>
              )}

              <OfficialComplianceCertificateSheet
                log={
                  selectedStopForCert.log || {
                    id: `trip_${selectedStopForCert.clientId}_${selectedStopForCert.originalDateStr}`,
                    clientId: selectedStopForCert.clientId,
                    clientName: selectedStopForCert.client.name,
                    originalDate: selectedStopForCert.originalDateStr,
                    rescheduledDate:
                      selectedStopForCert.currentDateStr !== selectedStopForCert.originalDateStr
                        ? selectedStopForCert.currentDateStr
                        : undefined,
                    status: selectedStopForCert.status === 'pending' ? 'rescheduled' : selectedStopForCert.status,
                    locationName: selectedStopForCert.locationName,
                    assignedVehiclePlate: selectedVehicleObj?.plateNumber,
                    assignedDriverName: selectedDriverName || undefined,
                  }
                }
                client={selectedStopForCert.client}
                clients={clients}
                lang={certLang}
              />
            </div>

            {/* Bottom Actions */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-end gap-3 no-print shrink-0">
              <button
                type="button"
                onClick={async () => {
                  if (!selectedStopForCert) return;
                  const clientName = selectedStopForCert.client.name;
                  const certId = selectedStopForCert.clientId.substring(0, 8).toUpperCase();
                  const formattedCertDt = formatDateTimeDDMMYYYY(
                    getEffectiveServiceLogDate(selectedStopForCert.log) ||
                      selectedStopForCert.currentDateStr ||
                      selectedStopForCert.originalDateStr,
                    selectedStopForCert.log?.timeIn
                  );
                  const msg = isAr
                    ? `🛡️ *شهادة معتمدة لتنظيف مصيدة الدهون - وينجي* 🚚\n\nعزيزي *${clientName}*،\n\nإليكم الشهادة الرقمية المعتمدة لخدمة صيانة وتفرغ مصيدة الدهون بتاريخ *${formattedCertDt}*.\n\n✨ *رمز العميل:* \`${selectedStopForCert.clientId}\`\n🌐 *البوابة الإلكترونية:* ${window.location.origin}\n\nشكرًا لتعاونكم مع وينجي! 🧼`
                    : `🛡️ *Official Service Certificate - Wingi* 🚚\n\nHello *${clientName}*,\n\nHere is your official digital certificate for grease trap service completed on *${formattedCertDt}*.\n\n✨ *Client Ref:* \`${selectedStopForCert.clientId}\`\n🌐 *Portal:* ${window.location.origin}\n\nThank you for choosing Wingi Solutions! 🧼`;

                  await sendWhatsAppWithPdf({
                    phone: selectedStopForCert.client.phone || '',
                    messageText: msg,
                    elementId: 'trip-jobcard-print-area',
                    pdfFilename: `Certificate_WNG-DISP-${certId}_${clientName.replace(/\s+/g, '_')}.pdf`
                  });
                }}
                className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition flex items-center gap-2 cursor-pointer shadow-sm"
              >
                <MessageSquare className="w-4 h-4" />
                <span>{isAr ? 'إرسال عبر WhatsApp' : 'Send via WhatsApp'}</span>
              </button>

              <button
                type="button"
                onClick={async () => {
                  if (!selectedStopForCert) return;
                  const certId = selectedStopForCert.clientId.substring(0, 8).toUpperCase();
                  const filename = `Certificate_WNG-DISP-${certId}_${selectedStopForCert.client.name.replace(/\s+/g, '_')}.pdf`;
                  await downloadElementAsPdf('trip-jobcard-print-area', filename);
                }}
                className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition flex items-center gap-2 cursor-pointer shadow-sm"
              >
                <Download className="w-4 h-4" />
                <span>{isAr ? 'تنزيل PDF' : 'Download PDF'}</span>
              </button>

              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition flex items-center gap-2 cursor-pointer shadow-sm"
              >
                <Printer className="w-4 h-4" />
                <span>{isAr ? 'طباعة' : 'Print'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Stop Modal */}
      {showAddStopModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-5 sm:p-6 shadow-2xl space-y-4 animate-scale-in text-left" dir={isAr ? 'rtl' : 'ltr'}>
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3.5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold">
                  <Plus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {isAr ? 'إضافة محطة إلى مسار الرحلة' : 'Add Client Stop to Route'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    {formatDateDDMMYYYY(selectedDateStr)}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowAddStopModal(false)}
                className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center text-slate-500 cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder={isAr ? 'ابحث عن عميل لإضافته...' : 'Search client to add...'}
                  value={addStopSearch}
                  onChange={(e) => setAddStopSearch(e.target.value)}
                  className="w-full min-h-[44px] pl-10 pr-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
                {clients
                  .filter(c => {
                    if (!addStopSearch.trim()) return true;
                    const q = addStopSearch.toLowerCase();
                    return c.name.toLowerCase().includes(q) || (c.nameAr && c.nameAr.toLowerCase().includes(q)) || Boolean(c.id && c.id.toLowerCase().includes(q));
                  })
                  .slice(0, 30)
                  .map(client => {
                    const alreadyAdded = stops.some(s => s.clientId === client.id);
                    return (
                      <div
                        key={client.id}
                        className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl flex items-center justify-between gap-2 hover:border-emerald-500 transition"
                      >
                        <div className="min-w-0">
                          <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">{client.name}</h4>
                          <p className="text-xs text-slate-500 dark:text-slate-400">{client.location || 'Al Ain'}</p>
                        </div>
                        <SaveActionButton
                          onClick={() => handleAddClientAsStop(client)}
                          disabled={alreadyAdded || isSavingAddStop}
                          className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition shrink-0 ${
                            alreadyAdded || isSavingAddStop
                              ? 'bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                              : 'bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer'
                          }`}
                        >
                          {alreadyAdded
                            ? isAr
                              ? 'مضاف'
                              : 'Added'
                            : isAr
                            ? '+ إضافة'
                            : '+ Add'}
                        </SaveActionButton>
                      </div>
                    );
                  })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Shift / Reschedule Stop Date Modal */}
      {shiftStopTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl space-y-4 animate-scale-in text-left" dir={isAr ? 'rtl' : 'ltr'}>
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 rounded-xl">
                  <RefreshCw className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {isAr ? 'تغيير موعد الزيارة' : 'Move Visit Date'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-medium truncate max-w-[230px]">
                    {shiftStopTarget.client.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShiftStopTarget(null)}
                className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-white rounded-lg cursor-pointer"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveShiftStop} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {isAr ? 'التاريخ الحالي' : 'Current Scheduled Date'}
                </label>
                <input
                  type="text"
                  disabled
                  value={formatDateDDMMYYYY(shiftStopTarget.currentDateStr)}
                  className="w-full min-h-[42px] px-3 py-2 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-semibold text-slate-500 cursor-not-allowed"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-indigo-700 dark:text-indigo-400 mb-1">
                  {isAr ? 'التاريخ الجديد' : 'New Date'}
                </label>
                <input
                  type="date"
                  required
                  value={shiftNewDate}
                  onChange={(e) => setShiftNewDate(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 bg-indigo-50/50 dark:bg-slate-800 border border-indigo-200 dark:border-indigo-700 rounded-xl text-sm font-mono font-semibold text-indigo-950 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {isAr ? 'وقت البدء' : 'Time In'}
                  </label>
                  <input
                    type="time"
                    value={shiftTimeIn}
                    onChange={(e) => setShiftTimeIn(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-semibold text-slate-800 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {isAr ? 'وقت الانتهاء' : 'Time Out'}
                  </label>
                  <input
                    type="time"
                    value={shiftTimeOut}
                    onChange={(e) => setShiftTimeOut(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-semibold text-slate-800 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {isAr ? 'ملاحظات' : 'Reason / Notes'}
                </label>
                <input
                  type="text"
                  placeholder={isAr ? 'مثال: بطلب العميل / تعديل خط السير' : 'e.g. Client requested / route change'}
                  value={shiftComments}
                  onChange={(e) => setShiftComments(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-white"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShiftStopTarget(null)}
                  className="min-h-[42px] px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <SaveActionButton
                  type="submit"
                  isLoading={isSavingShiftStop}
                  isAr={isAr}
                  savingText={isAr ? 'جاري الحفظ...' : 'Saving...'}
                  savedText={isAr ? 'تم الترحيل' : 'Date Saved'}
                  className="min-h-[42px] px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer"
                >
                  {isAr ? 'حفظ وتأجيل' : 'Save New Date'}
                </SaveActionButton>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Reusable 3-Step Field Visit Logger Modal (Complete & Save & Next Stop workflow) */}
      <ServiceLogModal
        isOpen={Boolean(activeLogTarget)}
        onClose={() => setActiveLogTarget(null)}
        target={activeLogTarget}
        clients={clients}
        userRole={currentUser?.role}
        currentUser={currentUser}
        language={language}
        hasNextStop={Boolean(
          activeLogTarget &&
            stops.some(
              (s) =>
                s.clientId !== activeLogTarget.client.id &&
                !sessionSavedClientIdsRef.current.has(s.clientId) &&
                (s.status === 'pending' || s.status === 'rescheduled')
            )
        )}
        onOpenJobCard={(target) => {
          const matchedStop = stops.find((s) => s.clientId === target.client.id);
          if (matchedStop) {
            setActiveLogTarget(null);
            setSelectedStopForCert(matchedStop);
          }
        }}
        onDeleted={() => {
          setOfflineQueueLogs(getQueuedServiceLogs());
        }}
        onSaveSuccess={({ clientId, openNextStop }) => {
          sessionSavedClientIdsRef.current.add(clientId);
          setOfflineQueueLogs(getQueuedServiceLogs());
          if (openNextStop) {
            const remainingPending = stops.filter(
              (s) =>
                s.clientId !== clientId &&
                !sessionSavedClientIdsRef.current.has(s.clientId) &&
                (s.status === 'pending' || s.status === 'rescheduled')
            );
            if (remainingPending.length > 0) {
              setTimeout(() => {
                openLogModalForStop(remainingPending[0]);
              }, 120);
            }
          }
        }}
      />
    </div>
  );
}
