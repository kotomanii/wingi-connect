import ExifReader from 'exifreader';
import { db, collection, getDocs, query, where } from '../firebase';
import { Client, ServiceLog } from '../types';
import { calculateDistanceKm, hasExactClientCoordinates } from './locationUtils';
import { getQueuedServiceLogs } from './OfflineSync';
import { isAppOnlineNow } from './networkConnectivity';
import {
  getEffectiveServiceLogDate,
  isSavedAndLoggedVisit,
  normalizeServiceDateISO,
} from './serviceLogUtils';

/** Maximum allowed distance in meters between an uploaded photo's GPS coordinates and the client site. */
export const MAX_PHOTO_GEOFENCE_METERS = 20;

/** Strict upper budget for saving a service log to Firestore so UI never hangs past 10s. */
export const MAX_LOG_SAVE_TIMEOUT_MS = 10_000;
export const DUPLICATE_CHECK_TIMEOUT_MS = 2_500;
export const FIRESTORE_WRITE_TIMEOUT_MS = 6_500;

export function normalizeClientIdKey(raw?: string | null): string {
  const upper = (raw || '').trim().toUpperCase();
  if (!upper) return '';
  return upper.replace(/^CL[-_\s]*/i, '').replace(/[-_\s]/g, '');
}

export function isSameClientRecordId(idA?: string | null, idB?: string | null): boolean {
  const a = (idA || '').trim().toUpperCase();
  const b = (idB || '').trim().toUpperCase();
  if (!a || !b) return false;
  if (a === b) return true;
  const rawA = normalizeClientIdKey(a);
  const rawB = normalizeClientIdKey(b);
  return Boolean(rawA && rawB && rawA === rawB);
}

/**
 * Runs a promise with a strict timeout, always clearing the timer when settled.
 */
export async function withSaveTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage = 'Saving timed out (exceeded 10 seconds).'
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race<T>([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          const err: any = new Error(timeoutMessage);
          err.code = 'deadline-exceeded';
          reject(err);
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function parseDmsToDecimal(coordTag: any, refTag: any): number | null {
  if (!coordTag) return null;

  let value: number | null = null;
  if (Array.isArray(coordTag.value) && coordTag.value.length >= 3) {
    const toNum = (item: any): number => {
      if (typeof item === 'number') return item;
      if (Array.isArray(item) && item.length === 2) {
        return Number(item[1]) ? Number(item[0]) / Number(item[1]) : 0;
      }
      const parsed = Number(item);
      return Number.isFinite(parsed) ? parsed : 0;
    };
    const deg = toNum(coordTag.value[0]);
    const min = toNum(coordTag.value[1]);
    const sec = toNum(coordTag.value[2]);
    if (Number.isFinite(deg) && Number.isFinite(min) && Number.isFinite(sec)) {
      value = deg + min / 60 + sec / 3600;
    }
  } else if (typeof coordTag.description === 'string') {
    const num = parseFloat(coordTag.description);
    if (Number.isFinite(num)) value = num;
  } else if (typeof coordTag.value === 'number' && Number.isFinite(coordTag.value)) {
    value = coordTag.value;
  }

  if (value === null || !Number.isFinite(value)) return null;

  const refStr = String(refTag?.value?.[0] ?? refTag?.description ?? refTag ?? '')
    .trim()
    .toUpperCase();
  if (refStr === 'S' || refStr === 'W') {
    value = -Math.abs(value);
  }
  if (Math.abs(value) < 0.0001) return null;
  return value;
}

export async function extractImageGpsFromFile(
  file: File
): Promise<{ lat: number; lng: number } | null> {
  if (!file || !file.type.startsWith('image/')) return null;
  try {
    const buffer = await file.arrayBuffer();
    const expandedTags: any = ExifReader.load(buffer, { expanded: true });
    const flatTags: any = expandedTags?.exif || expandedTags || {};

    if (
      typeof expandedTags?.gps?.Latitude === 'number' &&
      typeof expandedTags?.gps?.Longitude === 'number' &&
      Number.isFinite(expandedTags.gps.Latitude) &&
      Number.isFinite(expandedTags.gps.Longitude) &&
      (Math.abs(expandedTags.gps.Latitude) > 0.0001 ||
        Math.abs(expandedTags.gps.Longitude) > 0.0001)
    ) {
      return {
        lat: expandedTags.gps.Latitude,
        lng: expandedTags.gps.Longitude,
      };
    }

    const gpsGroup = expandedTags?.gps || flatTags;
    const lat = parseDmsToDecimal(
      gpsGroup?.GPSLatitude || flatTags?.GPSLatitude,
      gpsGroup?.GPSLatitudeRef || flatTags?.GPSLatitudeRef
    );
    const lng = parseDmsToDecimal(
      gpsGroup?.GPSLongitude || flatTags?.GPSLongitude,
      gpsGroup?.GPSLongitudeRef || flatTags?.GPSLongitudeRef
    );
    if (lat !== null && lng !== null) {
      return { lat, lng };
    }
  } catch {
    // Missing/corrupt EXIF metadata handled as null
  }
  return null;
}

export interface PhotoGeofenceCheckResult {
  ok: boolean;
  reason?: 'missing_client_coords' | 'missing_photo_gps' | 'out_of_range' | 'non_image';
  distanceMeters?: number;
  photoCoords?: { lat: number; lng: number };
  messageEn?: string;
  messageAr?: string;
}

/**
 * Verifies that an uploaded image contains GPS EXIF coordinates within `maxRadiusMeters` (default 20m)
 * of the client's saved map location. Rejects images missing GPS or outside the allowed radius.
 */
export async function verifyImageWithinClientRadius(
  file: File,
  client: Client | null | undefined,
  maxRadiusMeters = MAX_PHOTO_GEOFENCE_METERS
): Promise<PhotoGeofenceCheckResult> {
  if (!file.type.startsWith('image/')) {
    return { ok: true, reason: 'non_image' };
  }

  if (!client || !hasExactClientCoordinates(client)) {
    const clientLabel = client?.name || 'this client';
    return {
      ok: false,
      reason: 'missing_client_coords',
      messageEn: `Image rejected: GPS location is not set for ${clientLabel}. Please save the client's exact map coordinates before uploading photos.`,
      messageAr: `تم رفض الصورة: لم يتم تحديد إحداثيات GPS للعميل (${clientLabel}). يرجى حفظ موقع العميل الدقيق على الخريطة أولاً.`,
    };
  }

  const photoCoords = await extractImageGpsFromFile(file);
  if (!photoCoords) {
    return {
      ok: false,
      reason: 'missing_photo_gps',
      messageEn: `Image rejected ("${file.name}"): No GPS location data found. Enable camera location and capture/upload the photo within ${maxRadiusMeters}m of the client.`,
      messageAr: `تم رفض الصورة ("${file.name}"): لا تحتوي على بيانات الموقع (GPS). يرجى تفعيل الموقع في الكاميرا والتقاط الصورة ضمن نطاق ${maxRadiusMeters} متر من موقع العميل.`,
    };
  }

  const distanceMeters =
    calculateDistanceKm(
      photoCoords.lat,
      photoCoords.lng,
      Number(client.latitude),
      Number(client.longitude)
    ) * 1000;

  if (distanceMeters > maxRadiusMeters) {
    const rounded = Math.round(distanceMeters);
    return {
      ok: false,
      reason: 'out_of_range',
      distanceMeters,
      photoCoords,
      messageEn: `Image rejected ("${file.name}"): Taken ${rounded}m away from ${client.name} (max allowed radius is ${maxRadiusMeters}m).`,
      messageAr: `تم رفض الصورة ("${file.name}"): التُقطت على بُعد ${rounded} متر من موقع العميل (${client.name}) — الحد الأقصى المسموح ${maxRadiusMeters} متر.`,
    };
  }

  return {
    ok: true,
    distanceMeters,
    photoCoords,
  };
}

export interface DailyDuplicateCheckResult {
  isDuplicate: boolean;
  existingLog?: ServiceLog;
  source?: 'local' | 'offline_queue' | 'cloud';
  messageEn: string;
  messageAr: string;
}

function logMatchesDate(log: Partial<ServiceLog>, canonicalDate: string): boolean {
  if (!canonicalDate) return false;
  const eff = normalizeServiceDateISO(getEffectiveServiceLogDate(log)) || getEffectiveServiceLogDate(log);
  return eff === canonicalDate;
}

function buildDuplicateMessages(clientName: string, dateStr: string): {
  messageEn: string;
  messageAr: string;
} {
  return {
    messageEn: `Only 1 service log per day is allowed per client. ${clientName || 'This client'} already has a saved log on ${dateStr}.`,
    messageAr: `يُسمح بسجل زيارة واحد فقط يومياً لكل عميل. يوجد بالفعل سجل محفوظ للعميل (${clientName || 'هذا العميل'}) بتاريخ ${dateStr}.`,
  };
}

/**
 * Checks offline queue, optional in-memory logs, and live Firestore (bounded by a fast timeout)
 * to ensure at most ONE saved service log per client per calendar day.
 * Editing an existing log (`excludeLogId`) or completing an uncompleted scheduled slot is allowed.
 */
export async function checkClientDailyLogDuplicate(params: {
  clientId: string;
  clientName?: string;
  targetDate: string;
  excludeLogId?: string | null;
  inMemoryLogs?: ServiceLog[];
  preFetchedCloudDocs?: ServiceLog[];
  timeoutMs?: number;
}): Promise<DailyDuplicateCheckResult> {
  const {
    clientId,
    clientName = '',
    excludeLogId,
    inMemoryLogs,
    preFetchedCloudDocs,
    timeoutMs = DUPLICATE_CHECK_TIMEOUT_MS,
  } = params;
  const canonicalDate = normalizeServiceDateISO(params.targetDate) || params.targetDate.trim();
  const baseMsgs = buildDuplicateMessages(clientName, canonicalDate);

  if (!clientId || !canonicalDate) {
    return { isDuplicate: false, ...baseMsgs };
  }

  const isExcluded = (id?: string | null) =>
    Boolean(excludeLogId && id && id === excludeLogId);

  // 1. Offline queue check (0ms)
  const queued = getQueuedServiceLogs();
  for (const item of queued) {
    if (isExcluded(item.id) || isExcluded(item.docIdToSave)) continue;
    const payloadAsLog: ServiceLog = {
      id: item.id,
      ...(item.logPayload as any),
    };
    if (
      isSameClientRecordId(payloadAsLog.clientId, clientId) &&
      logMatchesDate(payloadAsLog, canonicalDate) &&
      isSavedAndLoggedVisit(payloadAsLog)
    ) {
      return {
        isDuplicate: true,
        existingLog: payloadAsLog,
        source: 'offline_queue',
        ...buildDuplicateMessages(payloadAsLog.clientName || clientName, canonicalDate),
      };
    }
  }

  // 2. Optional in-memory logs check (0ms)
  if (Array.isArray(inMemoryLogs)) {
    for (const log of inMemoryLogs) {
      if (!log || isExcluded(log.id)) continue;
      if (
        isSameClientRecordId(log.clientId, clientId) &&
        logMatchesDate(log, canonicalDate) &&
        isSavedAndLoggedVisit(log)
      ) {
        return {
          isDuplicate: true,
          existingLog: log,
          source: 'local',
          ...buildDuplicateMessages(log.clientName || clientName, canonicalDate),
        };
      }
    }
  }

  // 3. Re-use already fetched cloud docs if caller fetched them in this save flow (0 extra reads!)
  if (Array.isArray(preFetchedCloudDocs)) {
    for (const docItem of preFetchedCloudDocs) {
      if (!docItem || isExcluded(docItem.id)) continue;
      if (
        isSameClientRecordId(docItem.clientId, clientId) &&
        logMatchesDate(docItem, canonicalDate) &&
        isSavedAndLoggedVisit(docItem)
      ) {
        return {
          isDuplicate: true,
          existingLog: docItem,
          source: 'cloud',
          ...buildDuplicateMessages(docItem.clientName || clientName, canonicalDate),
        };
      }
    }
    return { isDuplicate: false, ...baseMsgs };
  }

  // 4. Fast live Firestore check (bounded so saving stays well under 10s)
  if (isAppOnlineNow()) {
    try {
      const q = query(collection(db, 'service_logs'), where('clientId', '==', clientId));
      const snap = await withSaveTimeout(
        getDocs(q),
        timeoutMs,
        'Duplicate check timed out.'
      );
      for (const d of snap.docs) {
        if (isExcluded(d.id)) continue;
        const candidate = { id: d.id, ...(d.data() as any) } as ServiceLog;
        if (
          isSameClientRecordId(candidate.clientId, clientId) &&
          logMatchesDate(candidate, canonicalDate) &&
          isSavedAndLoggedVisit(candidate)
        ) {
          return {
            isDuplicate: true,
            existingLog: candidate,
            source: 'cloud',
            ...buildDuplicateMessages(candidate.clientName || clientName, canonicalDate),
          };
        }
      }
    } catch {
      // If quick cloud check times out or fails transiently, rely on local/offline guard so save completes within 10s
    }
  }

  return { isDuplicate: false, ...baseMsgs };
}
