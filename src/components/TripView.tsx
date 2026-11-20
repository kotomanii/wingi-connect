import React, { useState, useEffect } from 'react';
import {
  Navigation,
  MapPin,
  Compass,
  ExternalLink,
  Phone,
  MessageSquare,
  CheckCircle2,
  Clock,
  ArrowUp,
  ArrowDown,
  Layers,
  Copy,
  Check,
  Share2,
  RotateCcw,
  Route,
  Car,
  AlertCircle,
  Calendar,
  Building2,
  X,
  FileText,
  Printer,
  Download,
  Sparkles,
  RefreshCw,
  Search,
  ChevronRight,
  ShieldCheck,
  Trash2,
  Plus,
  Wifi,
  WifiOff
} from 'lucide-react';
import { downloadElementAsPdf, sendWhatsAppWithPdf } from '../utils/pdfGenerator';
import { Client, ServiceLog, OffDay, UserProfile } from '../types';
import WingiLogo from './WingiLogo';
import { getClientTrapCount, resolveMediaTrapInfo, getTrapShortBadge } from '../utils/trapUtils';
import { useOfflineSync, getQueuedServiceLogs, QueuedServiceLog } from '../utils/OfflineSync';
import { showAppToast } from '../utils/appToast';
import { formatDateTimeDDMMYYYY } from '../utils/dateFormat';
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

// Helper: parse local YYYY-MM-DD
function parseLocalDateStr(dateStr: string): Date {
  const [year, month, day] = dateStr.split('-').map(Number);
  return new Date(year, month - 1, day);
}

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
      clientSigneeName: item.logPayload.clientSigneeName,
      clientSignature: item.logPayload.clientSignature,
      signedAt: item.logPayload.signedAt,
      rescheduledDate: item.logPayload.rescheduledDate,
    }));
    const overridden = new Set(queuedAsLogs.map((l) => `${l.clientId}_${l.originalDate}`));
    return [...queuedAsLogs, ...serviceLogs.filter((l) => !overridden.has(`${l.clientId}_${l.originalDate}`))];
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
  const [isLocatingDepot, setIsLocatingDepot] = useState(false);
  const [showOriginPicker, setShowOriginPicker] = useState(false);
  const [gpsFallbackReason, setGpsFallbackReason] = useState<'iframe_blocked' | 'denied' | 'unavailable' | null>(null);
  const [useLiveMapsOrigin, setUseLiveMapsOrigin] = useState(false);
  const [customOriginInput, setCustomOriginInput] = useState('');

  const updateStartingPoint = (next: { lat: number; lng: number; name: string }) => {
    setDepotCoords(next);
    setUseLiveMapsOrigin(false);
    setGpsFallbackReason(null);
    try {
      localStorage.setItem(
        'wingi_depot_coords',
        JSON.stringify({ name: next.name, latitude: next.lat, longitude: next.lng })
      );
    } catch {
      // ignore
    }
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
    setActiveLogTarget({
      id: `${stop.clientId}-${stop.originalDateStr}`,
      originalDateStr: stop.originalDateStr,
      currentDateStr: stop.currentDateStr,
      date: parseLocalDateStr(stop.currentDateStr),
      client: stop.client,
      isOffDay: !!stop.isOffDay,
      offDayReason: stop.offDayReason,
      status: stop.status,
      log: stop.log,
      defaultTimeIn: arrivalTimes[arrivalKey],
    });
  };

  const handleDeleteStop = (index: number) => {
    const removedStop = stops[index];
    const updated = stops.filter((_, i) => i !== index).map((s, i) => ({ ...s, sequence: i + 1 }));
    setStops(updated);

    if (removedStop) {
      const layout = loadTripLayout(selectedDateStr);
      layout.addedIds = layout.addedIds.filter((id) => id !== removedStop.clientId);
      if (!layout.removedIds.includes(removedStop.clientId)) {
        layout.removedIds.push(removedStop.clientId);
      }
      layout.orderIds = updated.map((s) => s.clientId);
      saveTripLayout(selectedDateStr, layout);
      setHasCustomLayout(true);
    }
  };

  const handleAddClientAsStop = (client: Client) => {
    const coords = getClientCoordinates(client);
    const exact = hasExactClientCoordinates(client);
    const existingLog = combinedLogs.find(
      (l) => l.clientId === client.id && (l.rescheduledDate === selectedDateStr || l.originalDate === selectedDateStr)
    );
    const newStop: ScheduledStop = {
      sequence: stops.length + 1,
      clientId: client.id || '',
      client,
      originalDateStr: existingLog?.originalDate || selectedDateStr,
      currentDateStr: selectedDateStr,
      status: existingLog ? existingLog.status : 'pending',
      log: existingLog,
      latitude: coords.lat,
      longitude: coords.lng,
      hasExactCoords: exact,
      locationName: client.location || (isAr ? 'العين - التجارية' : 'Al Ain Commercial'),
      isOffDay: false,
    };
    const updated = [...stops, newStop];
    setStops(updated);

    if (client.id) {
      const layout = loadTripLayout(selectedDateStr);
      layout.removedIds = layout.removedIds.filter((id) => id !== client.id);
      if (!layout.addedIds.includes(client.id)) {
        layout.addedIds.push(client.id);
      }
      layout.orderIds = updated.map((s) => s.clientId);
      saveTripLayout(selectedDateStr, layout);
      setHasCustomLayout(true);
    }

    setShowAddStopModal(false);
  };

  const handleResetRouteLayout = () => {
    try {
      localStorage.removeItem(`${TRIP_LAYOUT_KEY_PREFIX}${selectedDateStr}`);
    } catch {
      // ignore
    }
    setHasCustomLayout(false);
    // Re-trigger base computation via state refresh
    setSelectedDateStr((prev) => prev);
    showAppToast(isAr ? 'تمت استعادة ترتيب الرحلة الافتراضي' : 'Route order reset to default schedule.', 'info');
  };

  // Load / Compute stops for selected date, preserving saved route customization
  useEffect(() => {
    if (!selectedDateStr || !clients.length) return;

    const layout = loadTripLayout(selectedDateStr);
    const hasCustom = layout.orderIds.length > 0 || layout.addedIds.length > 0 || layout.removedIds.length > 0;
    setHasCustomLayout(hasCustom);

    const activeClients = clients.filter((c) => c.status === 'active');
    const computedStops: ScheduledStop[] = [];
    const includedClientIds = new Set<string>();

    activeClients.forEach((client) => {
      if (!client.id) return;
      if (layout.removedIds.includes(client.id)) return;

      const effectiveStartDate = client.startDate || client.mostRecentVisit;
      let isScheduledToday = false;

      if (effectiveStartDate) {
        const start = client.mostRecentVisit ? parseLocalDateStr(client.mostRecentVisit) : parseLocalDateStr(effectiveStartDate);
        const end = client.endDate ? parseLocalDateStr(client.endDate) : new Date(2027, 11, 31);
        const targetDate = parseLocalDateStr(selectedDateStr);

        if (targetDate >= start && targetDate <= end) {
          const freqNum = parseInt(client.frequency, 10);
          const daysInterval = !isNaN(freqNum) ? Math.max(1, Math.round(30 / freqNum)) : 7;

          let curr = new Date(start);
          let iteration = 0;

          while (curr <= targetDate && iteration < 100) {
            const currStr = getLocalDateStr(curr);
            if (currStr === selectedDateStr) {
              isScheduledToday = true;
              break;
            }
            curr.setDate(curr.getDate() + daysInterval);
            iteration++;
          }
        }
      }

      // Check for log on selectedDateStr (rescheduled TO this date OR originalDate === selectedDateStr)
      const rescheduledInLog = combinedLogs.find(
        (l) => l.clientId === client.id && l.status === 'rescheduled' && l.rescheduledDate === selectedDateStr
      );
      const originalLog = combinedLogs.find(
        (l) => l.clientId === client.id && l.originalDate === selectedDateStr
      );
      const existingLog = rescheduledInLog || originalLog;

      // Exclude cancelled visits or visits rescheduled AWAY from selectedDateStr
      if (existingLog?.status === 'cancelled') return;
      if (
        existingLog?.status === 'rescheduled' &&
        existingLog.rescheduledDate &&
        existingLog.rescheduledDate !== selectedDateStr
      ) {
        return;
      }

      const wasAddedManually = layout.addedIds.includes(client.id);

      if (isScheduledToday || existingLog || wasAddedManually) {
        const offDayMatch = offDays.find((d) => d.date === selectedDateStr);
        const finalStatus: 'pending' | 'done' | 'cancelled' | 'rescheduled' = existingLog ? existingLog.status : 'pending';

        // Off-Day Synchronization: skip auto-generated pending stops on off days unless manually added or explicitly logged
        if (offDayMatch && !existingLog && !wasAddedManually) {
          return;
        }

        const coords = getClientCoordinates(client);
        const exact = hasExactClientCoordinates(client);

        includedClientIds.add(client.id);
        computedStops.push({
          sequence: computedStops.length + 1,
          clientId: client.id,
          client,
          originalDateStr: existingLog?.originalDate || selectedDateStr,
          currentDateStr: selectedDateStr,
          status: finalStatus,
          log: existingLog,
          latitude: coords.lat,
          longitude: coords.lng,
          hasExactCoords: exact,
          locationName: client.location || (isAr ? 'العين - التجارية' : 'Al Ain Commercial'),
          isOffDay: !!offDayMatch,
          offDayReason: offDayMatch?.reason,
        });
      }
    });

    // Also include manually added inactive/other clients from layout.addedIds
    layout.addedIds.forEach((cid) => {
      if (includedClientIds.has(cid)) return;
      const client = clients.find((c) => c.id === cid);
      if (!client || !client.id) return;
      const existingLog = combinedLogs.find(
        (l) => l.clientId === client.id && (l.rescheduledDate === selectedDateStr || l.originalDate === selectedDateStr)
      );
      const coords = getClientCoordinates(client);
      computedStops.push({
        sequence: computedStops.length + 1,
        clientId: client.id,
        client,
        originalDateStr: existingLog?.originalDate || selectedDateStr,
        currentDateStr: selectedDateStr,
        status: existingLog ? existingLog.status : 'pending',
        log: existingLog,
        latitude: coords.lat,
        longitude: coords.lng,
        hasExactCoords: hasExactClientCoordinates(client),
        locationName: client.location || (isAr ? 'العين - التجارية' : 'Al Ain Commercial'),
        isOffDay: false,
      });
    });

    // Apply persisted orderIds if present
    if (layout.orderIds.length > 0) {
      const orderMap = new Map<string, number>();
      layout.orderIds.forEach((id, i) => orderMap.set(id, i));
      computedStops.sort((a, b) => {
        const idxA = orderMap.has(a.clientId) ? (orderMap.get(a.clientId) as number) : 9999;
        const idxB = orderMap.has(b.clientId) ? (orderMap.get(b.clientId) as number) : 9999;
        return idxA - idxB;
      });
    }

    const reindexed = computedStops.map((stop, idx) => ({ ...stop, sequence: idx + 1 }));
    setStops(reindexed);
    setActiveLegIndex(0);
  }, [selectedDateStr, clients, combinedLogs, offDays, hasCustomLayout]);

  // Acquire Browser Geolocation for Starting Point
  const handleAcquireLocation = () => {
    if (!navigator.geolocation) {
      setShowOriginPicker(true);
      setGpsFallbackReason('unavailable');
      showAppToast(isAr ? 'عذراً، متصفحك لا يدعم تحديد الموقع GPS — اختر نقطة البداية أدناه.' : 'Geolocation is not supported by your browser. Choose a starting point below.', 'warning');
      return;
    }
    setIsLocatingDepot(true);
    setGpsFallbackReason(null);

    const onSuccess = (pos: GeolocationPosition) => {
      setIsLocatingDepot(false);
      setShowOriginPicker(false);
      updateStartingPoint({
        name: isAr ? 'موقعي الحالي (GPS)' : 'My Current Location (GPS)',
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
      });
      showAppToast(isAr ? 'تم تحديد موقعك الحالي بنجاح' : 'Current GPS location acquired.', 'success');
    };

    const isEmbeddedIframe = (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

    const handleFinalFailure = (err: GeolocationPositionError) => {
      setIsLocatingDepot(false);
      const reasonText = err?.message || `Code ${err?.code ?? 'unknown'}`;
      console.warn('GPS location unavailable, falling back to manual/depot origin:', reasonText);
      const isPolicyBlocked = /permissions policy/i.test(reasonText) || (isEmbeddedIframe && err?.code === 1);

      setShowOriginPicker(true);
      if (isPolicyBlocked) {
        setGpsFallbackReason('iframe_blocked');
        showAppToast(
          isAr
            ? 'نافذة المعاينة تحظر إذن GPS — افتح التطبيق في نافذة جديدة أو اختر منطقة البداية أدناه.'
            : 'Preview window blocks browser GPS — open in a new tab or pick your starting area below.',
          'info'
        );
      } else if (err?.code === 1) {
        setGpsFallbackReason('denied');
        showAppToast(
          isAr
            ? 'تم رفض إذن الموقع — يمكنك اختيار منطقة البداية يدوياً أو استخدام موقع الهاتف في خرائط جوجل.'
            : 'Location permission denied. Pick a starting area below or let Google Maps use live location.',
          'info'
        );
      } else {
        setGpsFallbackReason('unavailable');
        showAppToast(
          isAr
            ? 'تعذر التقاط إشارة GPS على هذا الجهاز — اختر منطقة البداية أدناه.'
            : 'Device GPS unavailable right now. Pick a starting area below or let Google Maps use live location.',
          'info'
        );
      }
    };

    navigator.geolocation.getCurrentPosition(
      onSuccess,
      (err) => {
        if (err && err.code !== 1) {
          navigator.geolocation.getCurrentPosition(
            onSuccess,
            handleFinalFailure,
            { enableHighAccuracy: false, timeout: 6000, maximumAge: 120000 }
          );
        } else {
          handleFinalFailure(err);
        }
      },
      { enableHighAccuracy: true, timeout: 4500, maximumAge: 60000 }
    );
  };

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

  // Reorder stops (move up / down) & persist order
  const handleMoveStop = (index: number, direction: 'up' | 'down') => {
    if ((direction === 'up' && index === 0) || (direction === 'down' && index === stops.length - 1)) return;
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    const newStops = [...stops];
    const temp = newStops[index];
    newStops[index] = newStops[targetIndex];
    newStops[targetIndex] = temp;

    const updated = newStops.map((s, i) => ({ ...s, sequence: i + 1 }));
    setStops(updated);

    const layout = loadTripLayout(selectedDateStr);
    layout.orderIds = updated.map((s) => s.clientId);
    saveTripLayout(selectedDateStr, layout);
    setHasCustomLayout(true);
  };

  // Optimize route order (Nearest Neighbor algorithm from Depot) & persist order
  const handleOptimizeRoute = () => {
    if (stops.length <= 1) return;

    let unvisited = [...stops];
    let currentLat = depotCoords.lat;
    let currentLng = depotCoords.lng;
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

    const layout = loadTripLayout(selectedDateStr);
    layout.orderIds = reindexed.map((s) => s.clientId);
    saveTripLayout(selectedDateStr, layout);
    setHasCustomLayout(true);
    showAppToast(isAr ? 'تم ترتيب المحطات حسب الأقرب وحفظ الترتيب.' : 'Stops reordered nearest-first from depot.', 'success');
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
      : `${depotCoords.lat},${depotCoords.lng}`;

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

  // Generate WhatsApp Share Message for Drivers
  const generateWhatsAppRouteText = (): string => {
    const dateFormatted = new Date(selectedDateStr).toLocaleDateString(isAr ? 'ar-AE' : 'en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });

    let text = isAr
      ? `🚛 *جدول رحلة العمليات والمسار الميداني - شركة وينجي* 📍\n\n` +
        `📅 *التاريخ:* ${dateFormatted}\n` +
        `📍 *نقطة الانطلاق:* ${depotCoords.name}\n` +
        `🏁 *عدد المحطات المجدولة:* ${stops.length} عملاء\n\n` +
        `----------------------------------------\n` +
        `📋 *تسلسل المحطات الميدانية:*\n`
      : `🚛 *Field Route & Multi-Stop Dispatch - Wingi Solutions* 📍\n\n` +
        `📅 *Date:* ${dateFormatted}\n` +
        `📍 *Start Depot:* ${depotCoords.name}\n` +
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

    const googleMapsUrl = generateGoogleMapsMultiStopUrl();
    text += isAr
      ? `🚀 *رابط الملاحة المباشر لجميع المحطات (خرائط جوجل):*\n${googleMapsUrl}\n\n` +
        `بالتوفيق للفريق الميداني! 🧼`
      : `🚀 *Direct Multi-Stop Google Maps Navigation URL:*\n${googleMapsUrl}\n\n` +
        `Drive safely and ensure full quality standards! 🧼`;

    return text;
  };

  const handleShareWhatsAppRoute = () => {
    const text = generateWhatsAppRouteText();
    const encoded = encodeURIComponent(text);
    window.open(`https://wa.me/?text=${encoded}`, '_blank', 'noopener,noreferrer');
  };

  const handleCopyRouteLink = () => {
    const url = generateGoogleMapsMultiStopUrl();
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

  // Calculate total trip distance from Depot -> Stop 1 -> Stop 2 -> ... -> Stop N
  let totalTripKm = 0;
  if (stops.length > 0) {
    let currLat = depotCoords.lat;
    let currLng = depotCoords.lng;
    stops.forEach((s) => {
      totalTripKm += calculateDistanceKm(currLat, currLng, s.latitude, s.longitude);
      currLat = s.latitude;
      currLng = s.longitude;
    });
  }

  const completedCount = stops.filter((s) => s.status === 'done').length;
  const pendingCount = stops.filter((s) => s.status === 'pending').length;

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      {/* Top Header Card */}
      <div className="bg-slate-900 dark:bg-slate-950 text-white p-6 rounded-3xl shadow-xl border border-slate-800 relative overflow-hidden">
        {/* Background Decorative Pattern */}
        <div className="absolute top-0 right-0 -mt-10 -mr-10 w-64 h-64 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none"></div>
        <div className="absolute bottom-0 left-0 -mb-10 -ml-10 w-64 h-64 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none"></div>

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-[10px] font-black uppercase tracking-widest rounded-full whitespace-nowrap">
                <Navigation className="w-3.5 h-3.5" />
                <span>{isAr ? 'وحدة الملاحة الميدانية GPS' : 'GPS Field Route Navigator'}</span>
              </span>
              <span className="text-[10px] font-mono text-slate-400 font-bold bg-slate-800 px-2.5 py-0.5 rounded-full border border-slate-700 whitespace-nowrap tabular-nums">
                {selectedDateStr}
              </span>

              {/* Offline Recording & Auto-Sync Status Badge */}
              <div className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 border whitespace-nowrap ${
                isOnline 
                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20' 
                  : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
              }`}>
                {isOnline ? <Wifi className="w-3 h-3 text-emerald-400" /> : <WifiOff className="w-3 h-3 text-rose-400" />}
                <span>{isOnline ? (isAr ? 'سحابي (Online)' : 'Online Cloud') : (isAr ? 'وضع أوفلاين (Offline Mode)' : 'Offline Mode')}</span>
              </div>

              {offlinePendingCount > 0 && (
                <button
                  type="button"
                  onClick={triggerOfflineSync}
                  disabled={isOfflineSyncing || !isOnline}
                  className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 bg-amber-500/20 text-amber-300 border border-amber-500/40 hover:bg-amber-500/30 transition cursor-pointer"
                  title="Auto-syncs automatically in background when online"
                >
                  <RefreshCw className={`w-3 h-3 text-amber-400 ${isOfflineSyncing ? 'animate-spin' : ''}`} />
                  <span>
                    {isOfflineSyncing 
                      ? (isAr ? 'مزامنة...' : 'Syncing...') 
                      : (isAr ? `${offlinePendingCount} زيارات بانتظار المزامنة` : `${offlinePendingCount} Queued`)}
                  </span>
                </button>
              )}
            </div>

            {lastSyncNotice && (
              <div className="px-3 py-1 bg-emerald-500/20 border border-emerald-500/40 rounded-xl text-xs text-emerald-300 font-bold flex items-center gap-2 animate-fade-in">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>{lastSyncNotice}</span>
              </div>
            )}

            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-white flex items-center gap-2.5">
              <span>{isAr ? 'مسار الرحلة الميدانية والملاحة المتعددة' : 'Field Route & GPS Multi-Stop Navigator'}</span>
            </h1>
            <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
              {isAr
                ? 'خطة تنقلات الفرق الميدانية وتتبع المحطات مع إمكانية إرسال المسار الميداني كاملاً إلى خرائط جوجل لتشغيل الملاحة الصوتية المباشرة (Multi-Stop Navigation).'
                : 'Plan operational team field dispatches, optimize visit stop sequences, and launch Google Maps multi-stop turn-by-turn route navigation directly.'}
            </p>
          </div>

          {/* Start Trip Hero Action Button + Multi-Leg Split Support */}
          <div className="flex flex-col items-stretch sm:items-end gap-2 shrink-0">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <button
                type="button"
                onClick={() => handleStartTrip(safeLegIndex)}
                disabled={!stops.length}
                className="px-6 py-4 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-slate-950 font-black text-xs sm:text-sm uppercase tracking-wider rounded-2xl shadow-xl hover:shadow-2xl hover:scale-[1.02] active:scale-95 transition-all cursor-pointer flex items-center justify-center gap-2.5 border border-emerald-300 disabled:opacity-50 disabled:pointer-events-none group"
              >
                <Navigation className="w-5 h-5 fill-slate-950 stroke-slate-950 group-hover:rotate-12 transition-transform" />
                <div className="text-left font-sans">
                  <span className="block font-black text-xs sm:text-sm leading-none text-slate-950">
                    {routeLegs.length > 1
                      ? isAr
                        ? `بدء المرحلة ${safeLegIndex + 1} عبر الخرائط`
                        : `START LEG ${safeLegIndex + 1} ON GOOGLE MAPS`
                      : isAr
                      ? 'بدء الرحلة عبر خرائط جوجل'
                      : 'START TRIP ON GOOGLE MAPS'}
                  </span>
                  <span className="block text-[9px] font-bold text-slate-900/80 uppercase tracking-widest mt-1">
                    {routeLegs.length > 1
                      ? isAr
                        ? `المحطات ${safeLegIndex * 10 + 1} إلى ${safeLegIndex * 10 + (routeLegs[safeLegIndex]?.length || 0)}`
                        : `Stops ${safeLegIndex * 10 + 1}–${safeLegIndex * 10 + (routeLegs[safeLegIndex]?.length || 0)} of ${stops.length}`
                      : isAr
                      ? `توجيه مباشر لـ ${stops.length} محطات`
                      : `Multi-Stop Navigation (${stops.length} Stops)`}
                  </span>
                </div>
                <ExternalLink className="w-4 h-4 text-slate-950 ml-1" />
              </button>

              <button
                type="button"
                onClick={() => setShowShareModal(true)}
                disabled={!stops.length}
                className="px-4 py-4 bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs rounded-2xl transition border border-slate-700 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                title={isAr ? 'مشاركة المسار عبر الواتساب' : 'Share Route via WhatsApp'}
              >
                <Share2 className="w-4.5 h-4.5 text-emerald-400" />
                <span className="hidden sm:inline text-[11px] font-black uppercase tracking-wider">
                  {isAr ? 'مشاركة المسار' : 'Share Route'}
                </span>
              </button>
            </div>

            {routeLegs.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5 bg-slate-800/80 p-1.5 rounded-xl border border-slate-700">
                <span className="text-[10px] font-bold text-slate-300 px-1.5">
                  {isAr ? 'تقسيم 10 محطات:' : 'Google Maps Legs (10 max):'}
                </span>
                {routeLegs.map((leg, lIdx) => {
                  const startSeq = lIdx * 10 + 1;
                  const endSeq = lIdx * 10 + leg.length;
                  return (
                    <button
                      key={lIdx}
                      type="button"
                      onClick={() => setActiveLegIndex(lIdx)}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold transition cursor-pointer ${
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

        {/* Key Operational Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 pt-6 border-t border-slate-800/80 font-mono">
          <div className="bg-slate-800/60 p-3 rounded-2xl border border-slate-700">
            <span className="block text-[9px] font-extrabold uppercase tracking-widest text-slate-400 font-sans">
              {isAr ? 'إجمالي المحطات' : 'Total Stops'}
            </span>
            <span className="text-lg font-black text-white">{stops.length}</span>
          </div>

          <div className="bg-slate-800/60 p-3 rounded-2xl border border-slate-700">
            <span className="block text-[9px] font-extrabold uppercase tracking-widest text-emerald-400 font-sans">
              {isAr ? 'المكتملة' : 'Completed'}
            </span>
            <span className="text-lg font-black text-emerald-400">{completedCount}</span>
          </div>

          <div className="bg-slate-800/60 p-3 rounded-2xl border border-slate-700">
            <span className="block text-[9px] font-extrabold uppercase tracking-widest text-amber-400 font-sans">
              {isAr ? 'المتبقية' : 'Pending'}
            </span>
            <span className="text-lg font-black text-amber-400">{pendingCount}</span>
          </div>

          <div className="bg-slate-800/60 p-3 rounded-2xl border border-slate-700">
            <span className="block text-[9px] font-extrabold uppercase tracking-widest text-indigo-400 font-sans">
              {isAr ? 'مسافة الطريق المقدرة' : 'Est. Distance'}
            </span>
            <span className="text-lg font-black text-indigo-300">~{totalTripKm.toFixed(1)} km</span>
          </div>
        </div>
      </div>

      {/* Date & Start Depot Controls */}
      <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
          {/* Date Selector */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 font-sans">
              <Calendar className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>{isAr ? 'تاريخ الرحلة:' : 'Trip Date:'}</span>
            </div>

            <input
              type="date"
              value={selectedDateStr}
              onChange={(e) => setSelectedDateStr(e.target.value)}
              className="px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono"
            />

            {(() => {
              const localTodayStr = getLocalDateStr();
              const tmr = new Date();
              tmr.setDate(tmr.getDate() + 1);
              const localTomorrowStr = getLocalDateStr(tmr);
              return (
                <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl text-xs">
                  <button
                    type="button"
                    onClick={() => setSelectedDateStr(localTodayStr)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase transition cursor-pointer ${
                      selectedDateStr === localTodayStr
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {isAr ? 'اليوم' : 'Today'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedDateStr(localTomorrowStr)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase transition cursor-pointer ${
                      selectedDateStr === localTomorrowStr
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {isAr ? 'غداً' : 'Tomorrow'}
                  </button>
                </div>
              );
            })()}
          </div>

          {/* Optimization & Reorder Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAddStopModal(true)}
              className="px-3.5 py-2 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-xl text-[10px] font-extrabold uppercase tracking-wider transition flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>{isAr ? '+ إضافة محطة جديدة' : '+ Add Stop'}</span>
            </button>

            <button
              type="button"
              onClick={handleOptimizeRoute}
              disabled={stops.length <= 1}
              className="px-3.5 py-2 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 rounded-xl text-[10px] font-extrabold uppercase tracking-wider transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>{isAr ? 'تحسين المسار (الأقرب أولاً)' : 'Optimize Route (Nearest First)'}</span>
            </button>

            {hasCustomLayout && (
              <button
                type="button"
                onClick={handleResetRouteLayout}
                className="px-3 py-2 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 rounded-xl text-[10px] font-extrabold uppercase tracking-wider transition flex items-center gap-1.5 cursor-pointer"
                title={isAr ? 'استعادة الجدول التلقائي لهذا اليوم' : 'Reset custom order & removed stops'}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{isAr ? 'إعادة الترتيب' : 'Reset Order'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleCopyRouteLink}
              disabled={!stops.length}
              className="px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-[10px] font-extrabold uppercase tracking-wider transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {isCopiedRouteLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-slate-500" />}
              <span>{isCopiedRouteLink ? (isAr ? 'تم نسخ الرابط!' : 'Copied!') : (isAr ? 'نسخ رابط الخريطة' : 'Copy Route Link')}</span>
            </button>
          </div>
        </div>

        {/* Depot Start Point Information */}
        <div className="p-3.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 rounded-xl text-xs space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold shrink-0 ${useLiveMapsOrigin ? 'bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-400' : 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400'}`}>
                <Building2 className="w-4 h-4" />
              </div>
              <div>
                <span className="block text-[9px] font-black uppercase tracking-wider text-slate-400">
                  {isAr ? 'نقطة انطلاق الرحلة (المستودع):' : 'Starting Depot / Origin:'}
                </span>
                <p className="font-extrabold text-slate-800 dark:text-slate-200">
                  {useLiveMapsOrigin
                    ? (isAr ? 'الموقع الحالي التلقائي داخل خرائط جوجل' : "Phone's Live GPS (Auto in Google Maps)")
                    : depotCoords.name}
                </p>
                <span className="text-[10px] font-mono text-slate-400">
                  {useLiveMapsOrigin
                    ? (isAr ? 'تستخدم خرائط جوجل موقعك المباشر عند البدء' : 'Google Maps detects your live GPS on launch')
                    : `${depotCoords.lat.toFixed(4)}, ${depotCoords.lng.toFixed(4)}`}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleAcquireLocation}
                disabled={isLocatingDepot}
                className="px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-[10px] font-bold uppercase tracking-wider transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Compass className={`w-3.5 h-3.5 text-emerald-600 ${isLocatingDepot ? 'animate-spin' : ''}`} />
                <span>{isLocatingDepot ? (isAr ? 'جاري تحديد الموقع...' : 'Locating...') : (isAr ? 'استخدام موقعي الميداني' : 'Use My GPS Location')}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowOriginPicker((v) => !v)}
                className="px-3 py-1.5 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 rounded-lg text-[10px] font-bold uppercase tracking-wider transition flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>{isAr ? 'تغيير نقطة البداية' : 'Pick Area'}</span>
              </button>
            </div>
          </div>

          {showOriginPicker && (
            <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 space-y-3 animate-fade-in">
              {gpsFallbackReason && (
                <div className="p-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-amber-900 dark:text-amber-200">
                  <div>
                    {gpsFallbackReason === 'iframe_blocked' ? (
                      <span>
                        {isAr
                          ? 'نافذة المعاينة المدمجة تمنع المتصفح من قراءة GPS تلقائياً. يمكنك فتح التطبيق في تبويب مستقل أو اختيار نقطة الانطلاق أدناه:'
                          : 'This embedded preview blocks browser GPS permissions. Open the app in a new tab for live browser GPS, or pick a starting option below:'}
                      </span>
                    ) : gpsFallbackReason === 'denied' ? (
                      <span>
                        {isAr
                          ? 'تم رفض إذن الموقع في المتصفح. اسمح بالموقع من إعدادات المتصفح أو اختر منطقة البداية أدناه:'
                          : 'Browser location permission was denied. Allow location in browser settings or pick a starting option below:'}
                      </span>
                    ) : (
                      <span>
                        {isAr
                          ? 'تعذر الحصول على إشارة GPS من هذا الجهاز حالياً. اختر منطقتك أو استخدم خيار الموقع التلقائي في خرائط جوجل:'
                          : 'Browser GPS could not get a fix right now. Select your area or let Google Maps use your live location:'}
                      </span>
                    )}
                  </div>
                  {gpsFallbackReason === 'iframe_blocked' && typeof window !== 'undefined' && (
                    <a
                      href={window.location.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[10px] font-black uppercase tracking-wider shrink-0 inline-flex items-center gap-1"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>{isAr ? 'فتح في نافذة جديدة' : 'Open New Tab'}</span>
                    </a>
                  )}
                </div>
              )}

              {/* Option 1: Let Google Maps use phone's real GPS when Trip starts */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="text-[11px]">
                  <span className="font-extrabold text-slate-800 dark:text-slate-100 block">
                    {isAr ? 'بدء الملاحة من موقع الهاتف الفعلي في خرائط جوجل' : 'Let Google Maps use my live device GPS on launch'}
                  </span>
                  <span className="text-[10px] text-slate-500">
                    {isAr ? 'لا يتطلب إذن GPS في المتصفح — يفتح المسار من موقعك الحقيقي فوراً' : 'Works even when browser GPS is blocked; Google Maps starts from Current Location'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = !useLiveMapsOrigin;
                    setUseLiveMapsOrigin(next);
                    if (next) {
                      showAppToast(
                        isAr ? 'سيتم استخدام موقعك الفعلي عند فتح خرائط جوجل.' : 'Google Maps will now use your live device location as origin.',
                        'success'
                      );
                    }
                  }}
                  className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition cursor-pointer shrink-0 ${
                    useLiveMapsOrigin
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-indigo-50 border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {useLiveMapsOrigin ? (isAr ? '✓ مفعّل' : '✓ Enabled') : (isAr ? 'تفعيل' : 'Enable')}
                </button>
              </div>

              {/* Option 2: Quick Al Ain Area Presets */}
              <div className="space-y-1.5">
                <span className="block text-[9px] font-black uppercase tracking-wider text-slate-400">
                  {isAr ? 'أو اختر منطقة البداية (العين):' : 'Or select starting area (Al Ain):'}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      updateStartingPoint(DEFAULT_DEPOT);
                      setShowOriginPicker(false);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px] font-bold cursor-pointer"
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
                    return (
                      <button
                        key={area.key}
                        type="button"
                        onClick={() => {
                          updateStartingPoint({ name: `${area.label} (Al Ain)`, lat: c.lat, lng: c.lng });
                          setShowOriginPicker(false);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-[10px] font-bold cursor-pointer"
                      >
                        {area.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Option 3: Paste Google Maps Link or lat,lng */}
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={customOriginInput}
                  onChange={(e) => setCustomOriginInput(e.target.value)}
                  placeholder={isAr ? 'أو الصق إحداثيات (24.2075, 55.7447) أو رابط خرائط جوجل...' : 'Or paste coordinates (24.2075, 55.7447) or Google Maps URL...'}
                  className="flex-1 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-[11px] font-medium text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <button
                  type="button"
                  onClick={handleApplyCustomOrigin}
                  className="px-3.5 py-1.5 bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 text-white rounded-lg text-[10px] font-black uppercase tracking-wider transition cursor-pointer shrink-0"
                >
                  {isAr ? 'تعيين' : 'Set Origin'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Filter / Search inside stops */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder={isAr ? 'ابحث عن عميل في رحلة اليوم...' : 'Search clients in today\'s trip...'}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-xs font-bold text-slate-800 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>

        <div className="text-xs text-slate-500 font-bold font-mono">
          {filteredStops.length} / {stops.length} {isAr ? 'عملاء مجدولين' : 'Scheduled Clients'}
        </div>
      </div>

      {/* Multi-Stop Sequence Cards */}
      {!stops.length ? (
        <div className="p-12 text-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl space-y-3">
          <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400 mx-auto flex items-center justify-center">
            <Calendar className="w-6 h-6" />
          </div>
          <h3 className="text-sm font-extrabold text-slate-700 dark:text-slate-200 uppercase tracking-wider">
            {isAr ? 'لا يوجد خدمات مجدولة لهذا التاريخ' : 'No Visits Scheduled For This Date'}
          </h3>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            {isAr
              ? 'اختر تاريخاً آخر من الأعلى أو تحقق من عقد العميل وجدول مواعيد الخدمات.'
              : 'Select a different date above or verify active client contract schedules.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredStops.map((stop, idx) => {
            const clientName = isAr && stop.client.nameAr ? stop.client.nameAr : stop.client.name;
            const secondName = stop.client.nameAr && !isAr ? stop.client.nameAr : stop.client.name;
            const singleStopNavUrl = `https://www.google.com/maps/dir/?api=1&destination=${stop.latitude},${stop.longitude}`;
            const arrivedAt = arrivalTimes[`${selectedDateStr}_${stop.clientId}`];
            const isPending = stop.status === 'pending' || stop.status === 'rescheduled';

            return (
              <div
                key={stop.clientId + '-' + idx}
                className={`p-5 bg-white dark:bg-slate-900 rounded-3xl border transition-all shadow-sm hover:shadow-md ${
                  stop.status === 'done'
                    ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/10'
                    : stop.status === 'rescheduled'
                    ? 'border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/10'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  {/* Left: Sequence Number & Client Details */}
                  <div className="flex items-start gap-4">
                    {/* Sequence Badge */}
                    <div className="flex flex-col items-center gap-1 shrink-0">
                      <div
                        className={`w-10 h-10 rounded-2xl flex items-center justify-center font-black text-sm shadow-sm ${
                          stop.status === 'done'
                            ? 'bg-emerald-600 text-white'
                            : stop.status === 'rescheduled'
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-900 dark:bg-slate-800 text-white'
                        }`}
                      >
                        #{stop.sequence}
                      </div>

                      {/* Reorder Up/Down & Delete */}
                      <div className="flex flex-col items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => handleMoveStop(idx, 'up')}
                          disabled={idx === 0}
                          className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-white disabled:opacity-20 cursor-pointer"
                          title="Move Up"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveStop(idx, 'down')}
                          disabled={idx === stops.length - 1}
                          className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-white disabled:opacity-20 cursor-pointer"
                          title="Move Down"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteStop(idx)}
                          className="p-1 text-rose-400 hover:text-rose-600 dark:hover:text-rose-300 transition cursor-pointer mt-1"
                          title={isAr ? 'حذف المحطة' : 'Delete Stop'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Main Client Info */}
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-tight">
                          {clientName}
                        </h3>

                        {secondName && (
                          <span className="text-[10px] font-bold text-slate-500 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 font-sans">
                            {secondName}
                          </span>
                        )}

                        {stop.client.branchName && (
                          <span className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 px-2 py-0.5 rounded-lg border border-indigo-200 dark:border-indigo-800">
                            {isAr ? `فرع: ${stop.client.branchName}` : `Branch: ${stop.client.branchName}`}
                          </span>
                        )}

                        <span className="text-[9px] font-extrabold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 px-2 py-0.5 rounded-md border border-amber-200 dark:border-amber-800 uppercase font-mono">
                          {stop.client.serviceType}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400 font-medium">
                        <span className="flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                          <span>{stop.locationName}</span>
                        </span>

                        <span className="flex items-center gap-1 font-mono text-[11px]">
                          <Compass className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>
                            {stop.latitude.toFixed(4)}, {stop.longitude.toFixed(4)}
                          </span>
                          {!stop.hasExactCoords && (
                            <span className="text-[9px] text-amber-600 dark:text-amber-400 font-sans font-semibold ml-1">
                              ({isAr ? 'منطقة تقريبية' : 'Approx Area'})
                            </span>
                          )}
                        </span>

                        <span className="flex items-center gap-1 font-mono text-[11px] text-emerald-600 dark:text-emerald-400 font-bold">
                          <span>{stop.client.phone}</span>
                        </span>
                      </div>

                      {/* Status badge, Arrival chip & Off Day notice */}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-widest ${
                            stop.status === 'done'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300'
                              : stop.status === 'rescheduled'
                              ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/80 dark:text-indigo-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300'
                          }`}
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          <span>
                            {stop.status === 'done'
                              ? isAr
                                ? 'مكتمل وموثق'
                                : 'Verified Done'
                              : stop.status === 'rescheduled'
                              ? isAr
                                ? 'إعادة جدولة'
                                : 'Rescheduled'
                              : isAr
                              ? 'في الانتظار'
                              : 'Pending Dispatch'}
                          </span>
                        </span>

                        {(arrivedAt || (stop.log?.timeIn && stop.log.timeIn !== '00:00')) && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                            <Clock className="w-3 h-3" />
                            <span>
                              {stop.status === 'done' && stop.log?.timeIn
                                ? `${stop.log.timeIn} – ${stop.log.timeOut || ''}`
                                : `${isAr ? 'وصل:' : 'Arrived'} ${arrivedAt || stop.log?.timeIn}`}
                            </span>
                          </span>
                        )}

                        {stop.isOffDay && (
                          <span className="text-[9px] font-bold text-amber-700 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 px-2 py-0.5 rounded-full">
                            ⚠️ {isAr ? 'عطلة رسمية:' : 'Company Off-Day:'} {stop.offDayReason}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right: Direct Field Actions & Visit Completion */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0 pt-2 lg:pt-0 border-t lg:border-t-0 border-slate-100 dark:border-slate-800">
                    {/* Direct Call */}
                    <a
                      href={`tel:${stop.client.phone}`}
                      className="px-3 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
                      title="Call Phone"
                    >
                      <Phone className="w-3.5 h-3.5 text-indigo-600" />
                      <span className="hidden sm:inline">{isAr ? 'اتصال' : 'Call'}</span>
                    </a>

                    {/* Direct WhatsApp */}
                    <a
                      href={`https://wa.me/${stop.client.phone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                        isAr
                          ? `السلام عليكم فريق ${stop.client.name}، نحن في الطريق إليكم لبدء خدمة تنظيف وتفريغ مصيدة الدهون. وشكراً!`
                          : `Hello ${stop.client.name}, our team is en route to your location for scheduled grease trap cleaning. Thank you!`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-2 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-emerald-600" />
                      <span className="hidden sm:inline">WhatsApp</span>
                    </a>

                    {/* Single Stop Navigation */}
                    <a
                      href={singleStopNavUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-2 bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition shadow-sm flex items-center gap-1.5"
                    >
                      <Navigation className="w-3.5 h-3.5 text-emerald-400" />
                      <span>{isAr ? 'خرائط' : 'Navigate'}</span>
                    </a>

                    {/* Arrived Check-in */}
                    {isPending && (
                      <button
                        type="button"
                        onClick={() => handleMarkArrived(stop)}
                        className="px-3 py-2 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/50 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                        title={isAr ? 'تسجيل وقت الوصول الآن' : 'Record current time as arrival'}
                      >
                        <Clock className="w-3.5 h-3.5" />
                        <span>{arrivedAt ? arrivedAt : isAr ? 'وصلت' : 'Arrived'}</span>
                      </button>
                    )}

                    {/* Primary Action: Complete & Log Visit directly in Trip Mode */}
                    <button
                      type="button"
                      onClick={() => openLogModalForStop(stop)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition shadow-sm flex items-center gap-1.5 cursor-pointer ${
                        stop.status === 'done'
                          ? 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700'
                          : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>
                        {stop.status === 'done'
                          ? isAr
                            ? 'تعديل السجل'
                            : 'Edit Log'
                          : isAr
                          ? 'توثيق الزيارة'
                          : 'Log Visit'}
                      </span>
                    </button>

                    {/* View Certificate / Job Card Button */}
                    <button
                      type="button"
                      onClick={() => setSelectedStopForCert(stop)}
                      className="px-3 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition shadow-sm flex items-center gap-1.5 cursor-pointer"
                      title={isAr ? 'بطاقة العمل والشهادة' : 'Job Card & Cert'}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span className="hidden xl:inline">{isAr ? 'الشهادة' : 'Cert'}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Share Route WhatsApp Modal */}
      {showShareModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/80 backdrop-blur-md p-4 animate-fade-in">
          <div className="bg-white dark:bg-slate-900 w-full max-w-xl rounded-3xl p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Share2 className="w-5 h-5 text-emerald-600" />
                <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
                  {isAr ? 'مشاركة مسار الرحلة الميدانية' : 'Share Field Route Dispatch'}
                </h3>
              </div>
              <button
                onClick={() => setShowShareModal(false)}
                className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-white transition rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2">
              <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                {isAr ? 'معاينة نص الرسالة المرسلة للفريق الميداني:' : 'WhatsApp Route Dispatch Message Preview:'}
              </label>
              <textarea
                readOnly
                value={generateWhatsAppRouteText()}
                className="w-full h-56 p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl font-mono text-xs text-slate-800 dark:text-slate-200 leading-relaxed focus:outline-none resize-none"
              />
            </div>

            <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
              <button
                onClick={handleShareWhatsAppRoute}
                className="w-full sm:flex-1 py-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black uppercase tracking-wider transition flex items-center justify-center gap-2 cursor-pointer shadow-md"
              >
                <MessageSquare className="w-4 h-4" />
                <span>{isAr ? 'إرسال مباشر عبر الواتساب' : 'Send via WhatsApp'}</span>
              </button>

              <button
                onClick={handleCopyRouteLink}
                className="w-full sm:flex-1 py-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-extrabold uppercase tracking-wider transition flex items-center justify-center gap-2 cursor-pointer"
              >
                {isCopiedRouteLink ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4 text-slate-500" />}
                <span>{isCopiedRouteLink ? (isAr ? 'تم النسخ!' : 'Copied!') : (isAr ? 'نسخ الرابط فقط' : 'Copy Route URL')}</span>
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
                  <button
                    onClick={() => setCertViewMode('accountant')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold uppercase cursor-pointer ${certViewMode === 'accountant' ? 'bg-white text-indigo-600 shadow-xs' : 'text-slate-600'}`}
                  >
                    {isAr ? 'نسخة المحاسب' : 'Accountant Copy'}
                  </button>
                </div>
              </div>
            </div>

            {/* Printable Certificate Layout */}
            <div id="trip-jobcard-print-area" className="flex-1 overflow-y-auto p-8 space-y-6 print:overflow-visible" dir={certLang === 'ar' ? 'rtl' : 'ltr'}>
              {/* Header */}
              <div className="border-b-2 border-slate-900 pb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <WingiLogo size="sm" showTagline={false} className="shrink-0" />
                  <div className="space-y-0.5">
                    <h1 className="text-xl font-black text-slate-900 tracking-tight leading-none uppercase">
                      {certLang === 'ar' ? 'وينجي لتنظيف مصائد الدهون' : 'Wingi solutions for grease traps cleaning'}
                    </h1>
                    <p className="text-[9px] font-bold uppercase tracking-widest text-indigo-600 leading-normal">
                      {certLang === 'ar' ? 'شهادة إرسال وإنجاز الخدمة الرسمية' : 'Official Service Dispatch Certificate'}
                    </p>
                    <p className="text-[8px] text-slate-400 font-bold uppercase tracking-widest leading-none mt-0.5">
                      {certLang === 'ar' ? 'الحلول الذكية لإدارة النفايات وحماية البيئة' : 'Smart Environmental & Waste Solutions'}
                    </p>
                  </div>
                </div>

                <div className={certLang === 'ar' ? 'text-right sm:text-left' : 'text-left sm:text-right'}>
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-50 border border-emerald-200 text-emerald-800 text-[9px] font-extrabold uppercase tracking-widest rounded-full select-none">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    <span>{certLang === 'ar' ? 'شهادة معتمدة' : 'Official Certificate'}</span>
                  </span>
                  <p className="text-[10px] font-mono font-semibold text-slate-400 mt-1.5">
                    REF: #WNG-DISP-{selectedStopForCert.clientId.substring(0, 8).toUpperCase()}
                  </p>
                </div>
              </div>

              {/* Status Banner */}
              <div className="bg-slate-50 border border-slate-200 p-4 rounded-2xl flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-full bg-emerald-600 text-white flex items-center justify-center font-black shadow-md shrink-0">
                  ✓
                </div>
                <div>
                  <h3 className="text-xs font-black text-slate-900 uppercase tracking-wide">
                    {certLang === 'ar' ? 'شهادة نظافة وسلامة مصيدة الدهون والشبكة' : 'Certificate of Grease Trap Cleanliness'}
                  </h3>
                  <p className="text-[10px] text-slate-500 leading-normal mt-0.5">
                    {certLang === 'ar'
                      ? 'تشهد هذه الوثيقة الرسمية بأن البنية التحتية لمصيدة الدهون والشبكة الملحقة بموقع العميل قد تم خدمتها وتفريغها وفق أعلى الاشتراطات البيئية.'
                      : 'This document certifies that the commercial grease trap/drainage infrastructure on the client site has been thoroughly serviced, cleared, and validated under Wingi operations protocols.'}
                  </p>
                </div>
              </div>

              {/* Client & Service Info Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 border-b border-slate-100 pb-6 text-xs">
                <div className="space-y-2">
                  <h4 className="text-[9px] font-bold uppercase tracking-widest text-indigo-600 border-b border-indigo-100 pb-1">
                    {certLang === 'ar' ? 'معلومات العميل والموقع' : 'Client & Site Location'}
                  </h4>
                  <p className="font-extrabold text-slate-900 uppercase">
                    {certLang === 'ar' && selectedStopForCert.client.nameAr ? selectedStopForCert.client.nameAr : selectedStopForCert.client.name}
                  </p>
                  <p className="text-slate-500">{selectedStopForCert.locationName}</p>
                  <p className="text-slate-400">{certLang === 'ar' ? 'الهاتف:' : 'Phone:'} {selectedStopForCert.client.phone}</p>
                </div>

                <div className="space-y-2">
                  <h4 className="text-[9px] font-bold uppercase tracking-widest text-indigo-600 border-b border-indigo-100 pb-1">
                    {certLang === 'ar' ? 'تفاصيل تاريخ التنفيذ' : 'Service Schedule & Timing'}
                  </h4>
                  <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-700 font-mono">
                    <div>
                      <span className="block text-[8px] font-bold uppercase text-slate-400 font-sans">
                        {certLang === 'ar' ? 'تاريخ الخدمة' : 'Service Date'}
                      </span>
                      <span>{formatDateTimeDDMMYYYY(selectedStopForCert.originalDateStr, selectedStopForCert.log?.timeIn)}</span>
                    </div>
                    <div>
                      <span className="block text-[8px] font-bold uppercase text-slate-400 font-sans">
                        {certLang === 'ar' ? 'حالة الاعتماد' : 'Verification'}
                      </span>
                      <span className="font-bold text-emerald-600">
                        {selectedStopForCert.status === 'done' ? (certLang === 'ar' ? 'مكتمل' : 'Certified') : selectedStopForCert.status}
                      </span>
                    </div>
                    {getClientTrapCount(selectedStopForCert.client) > 1 && (
                      <div className="col-span-2">
                        <span className="block text-[8px] font-bold uppercase text-slate-400 font-sans">
                          {certLang === 'ar' ? 'عدد مصائد الدهون' : 'Grease Traps'}
                        </span>
                        <span className="font-bold text-indigo-700">
                          🛢️ {getClientTrapCount(selectedStopForCert.client)} {certLang === 'ar' ? 'مصائد دهون' : 'Traps'}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Photos Proof */}
              {(() => {
                const beforeImages = Array.from(new Set([
                  selectedStopForCert.log?.beforePicture,
                  ...(selectedStopForCert.log?.beforeMedia || [])
                ].filter(Boolean))) as string[];
                const afterImages = Array.from(new Set([
                  selectedStopForCert.log?.afterPicture,
                  ...(selectedStopForCert.log?.afterMedia || [])
                ].filter(Boolean))) as string[];

                return (
                  <div className="space-y-2">
                    <h4 className="text-[9px] font-bold uppercase tracking-widest text-indigo-600 border-b border-indigo-100 pb-1">
                      {certLang === 'ar' ? 'إثبات الخدمة بالصور الرقمية' : 'Service Media Proof'} ({beforeImages.length + afterImages.length})
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-center text-[9px] font-bold text-slate-500">
                      <div className="border border-slate-200 rounded-xl p-2 bg-slate-50 space-y-1.5">
                        <span className="block">{certLang === 'ar' ? 'قبل التنظيف' : 'BEFORE CLEANING'} ({beforeImages.length})</span>
                        {beforeImages.length > 0 ? (
                          <div className={`grid ${beforeImages.length === 1 ? 'grid-cols-1' : 'grid-cols-2'} gap-1.5`}>
                            {beforeImages.map((src, idx) => {
                              const trapInfo = resolveMediaTrapInfo(selectedStopForCert.log, 'before', src, idx);
                              return (
                                <div key={idx} className="relative">
                                  <img src={src} alt={`Before ${idx + 1}`} className="w-full aspect-video object-cover rounded-lg" />
                                  {trapInfo.trapNumber && (
                                    <span className="absolute top-1 left-1 bg-indigo-600/95 text-white text-[7.5px] font-black font-mono px-1.5 py-0.5 rounded shadow">
                                      🛢️ {getTrapShortBadge(trapInfo.trapNumber, certLang === 'ar', trapInfo.trapLabel)}
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="aspect-video bg-slate-100 rounded-lg flex items-center justify-center text-slate-400">
                            {certLang === 'ar' ? 'لا يوجد صور' : 'No photo uploaded'}
                          </div>
                        )}
                      </div>

                      <div className="border border-slate-200 rounded-xl p-2 bg-slate-50 space-y-1.5">
                        <span className="block">{certLang === 'ar' ? 'بعد التنظيف' : 'AFTER CLEANING'} ({afterImages.length})</span>
                        {afterImages.length > 0 ? (
                          <div className={`grid ${afterImages.length === 1 ? 'grid-cols-1' : 'grid-cols-2'} gap-1.5`}>
                            {afterImages.map((src, idx) => {
                              const trapInfo = resolveMediaTrapInfo(selectedStopForCert.log, 'after', src, idx);
                              return (
                                <div key={idx} className="relative">
                                  <img src={src} alt={`After ${idx + 1}`} className="w-full aspect-video object-cover rounded-lg" />
                                  {trapInfo.trapNumber && (
                                    <span className="absolute top-1 left-1 bg-emerald-600/95 text-white text-[7.5px] font-black font-mono px-1.5 py-0.5 rounded shadow">
                                      🛢️ {getTrapShortBadge(trapInfo.trapNumber, certLang === 'ar', trapInfo.trapLabel)}
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="aspect-video bg-slate-100 rounded-lg flex items-center justify-center text-slate-400">
                            {certLang === 'ar' ? 'لا يوجد صور' : 'No photo uploaded'}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Official Footer */}
              <div className="pt-4 border-t border-slate-200 flex items-center justify-between text-[8px] font-mono text-slate-400">
                <span>Wingi Connect Environmental Compliance Ledger</span>
                <span>Audit ID: WNG-{selectedStopForCert.clientId.substring(0,6).toUpperCase()}</span>
              </div>
            </div>

            {/* Bottom Actions */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-end gap-3 no-print shrink-0">
              <button
                type="button"
                onClick={async () => {
                  if (!selectedStopForCert) return;
                  const clientName = selectedStopForCert.client.name;
                  const certId = selectedStopForCert.clientId.substring(0, 8).toUpperCase();
                  const formattedCertDt = formatDateTimeDDMMYYYY(selectedStopForCert.originalDateStr, selectedStopForCert.log?.timeIn);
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
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-5 animate-scale-in text-left" dir={isAr ? 'rtl' : 'ltr'}>
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold">
                  <Plus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-white uppercase tracking-tight">
                    {isAr ? 'إضافة محطة جديدة إلى مسار الرحلة' : 'Add Client Stop to Route'}
                  </h3>
                  <p className="text-xs text-slate-500 font-medium">{selectedDateStr}</p>
                </div>
              </div>
              <button
                onClick={() => setShowAddStopModal(false)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder={isAr ? 'البحث عن عميل لإضافته...' : 'Search client to add to route...'}
                  value={addStopSearch}
                  onChange={(e) => setAddStopSearch(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-white"
                />
              </div>

              <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
                {clients
                  .filter(c => {
                    if (!addStopSearch.trim()) return true;
                    const q = addStopSearch.toLowerCase();
                    return c.name.toLowerCase().includes(q) || (c.nameAr && c.nameAr.toLowerCase().includes(q)) || c.id.toLowerCase().includes(q);
                  })
                  .slice(0, 30)
                  .map(client => {
                    const alreadyAdded = stops.some(s => s.clientId === client.id);
                    return (
                      <div
                        key={client.id}
                        className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl flex items-center justify-between hover:border-emerald-500 transition"
                      >
                        <div>
                          <h4 className="text-xs font-black text-slate-900 dark:text-white uppercase">{client.name}</h4>
                          <p className="text-[10px] text-slate-500 font-mono">{client.location || 'Al Ain'} • {client.id}</p>
                        </div>
                        <button
                          onClick={() => handleAddClientAsStop(client)}
                          disabled={alreadyAdded}
                          className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition ${
                            alreadyAdded
                              ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                              : 'bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer'
                          }`}
                        >
                          {alreadyAdded ? (isAr ? 'مضاف مسبقاً' : 'Added') : (isAr ? '+ إضافة' : '+ Add')}
                        </button>
                      </div>
                    );
                  })}
              </div>
            </div>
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
        onSaveSuccess={({ clientId, openNextStop }) => {
          setOfflineQueueLogs(getQueuedServiceLogs());
          if (openNextStop) {
            const remainingPending = stops.filter(
              (s) => s.clientId !== clientId && (s.status === 'pending' || s.status === 'rescheduled')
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
