import ExifReader from 'exifreader';
import { db, collection, deleteDoc, doc, getDocs, query, where, strictAddDocToCloud, strictSetDocToCloud, strictUpdateDocToCloud } from '../firebase';
import {
  Client,
  ServiceLog,
  ServiceLogStatus,
  UserProfile,
  VisitMediaMeta,
} from '../types';
import {
  calculateDistanceKm,
  getLocalDateStr,
  hasExactClientCoordinates,
} from './locationUtils';
import { encodeCanvasOptimized } from './imageUtils';
import { formatDateTimeDDMMYYYY } from './dateFormat';
import {
  getEffectiveServiceLogDate,
  isMarkedDoneServiceLog,
  isUncompletedScheduledServiceLog,
  normalizeServiceDateISO,
} from './serviceLogUtils';
import { buildAlignedMediaMeta } from './trapUtils';
import { logPasscodeAction } from './passcodeAuditLogger';
import {
  FIRESTORE_WRITE_TIMEOUT_MS,
  MAX_PHOTO_GEOFENCE_METERS,
  withSaveTimeout,
} from './serviceLogGuards';

export type PhotoServiceRole = 'before' | 'after' | 'damage';
export type PhotoMatchSource =
  | 'gps_verified'
  | 'gps_out_of_bounds'
  | 'filename_match'
  | 'session_propagated'
  | 'manual'
  | 'unmatched';
export type TimestampSource = 'exif' | 'filename' | 'file_system' | 'manual';
export type ConflictResolutionMode = 'compare_existing' | 'skip';

export interface CandidateClientMatch {
  clientId: string;
  clientName: string;
  branchName?: string;
  distanceMeters: number;
}

export interface AuditedPhoto {
  id: string;
  file: File;
  fileName: string;
  fileSizeBytes: number;
  fileSizeLabel: string;
  previewUrl: string;
  captureDate: string; // YYYY-MM-DD
  uploadedCaptureDate?: string; // Original YYYY-MM-DD extracted from uploaded photo
  captureTime: string; // HH:MM:SS
  time24: string; // HH:MM
  time12: string; // hh:mm AM/PM
  latitude: number | null;
  longitude: number | null;
  cameraModel: string;
  gpsStatus: 'valid' | 'missing' | 'out_of_bounds';
  timestampSource: TimestampSource;
  uploadedTimestampSource?: TimestampSource;
  matchSource: PhotoMatchSource;
  matchedClientId: string;
  matchedClient: Client | null;
  distanceMeters: number | null;
  topCandidates: CandidateClientMatch[];
  serviceRole: PhotoServiceRole;
  roleSource: 'filename' | 'chronological' | 'manual';
  trapNumber: number;
  visitClusterKey: string;
  manualVisitGroupId?: string;
  isSavedToLog?: boolean;
  savedLogId?: string;
}

export interface DraftServiceVisit {
  id: string;
  clientId: string;
  clientName: string;
  branchName?: string;
  clientCode?: string;
  serviceDate: string; // YYYY-MM-DD
  timeIn: string; // HH:MM
  timeOut: string; // HH:MM
  status: 'done' | 'cancelled';
  photoIds: string[];
  beforePhotoIds: string[];
  afterPhotoIds: string[];
  damagePhotoIds: string[];
  isSigned: boolean;
  clientSigneeName: string;
  clientSignature: string;
  unsignedReasonCategory: string;
  unsignedReasonDetails: string;
  comments: string;
  hasIssue: boolean;
  issueTypes: string[];
  issueSeverity: 'low' | 'medium' | 'high' | 'critical';
  issueDetails: string;
  notifyManagement: boolean;
  notifyClient: boolean;
  existingConflictLog?: ServiceLog;
  existingScheduledLog?: ServiceLog;
  conflictResolution: ConflictResolutionMode;
  selectedForBulk: boolean;
  saveState: 'pending' | 'saving' | 'saved' | 'skipped' | 'error';
  savedLogId?: string;
  saveError?: string;
  lastSavedAt?: string;
}

export interface AuditIssue {
  id: string;
  severity: 'error' | 'warning' | 'info';
  code:
    | 'UNASSIGNED_CLIENT'
    | 'OFF_SITE_GPS'
    | 'MISSING_GPS'
    | 'NO_EXIF_TIMESTAMP'
    | 'MISSING_BEFORE_PHOTO'
    | 'MISSING_AFTER_PHOTO'
    | 'REVERSED_TIMES'
    | 'EXISTING_LOG_CONFLICT'
    | 'SCHEDULED_LOG_OVERWRITE'
    | 'MISSING_SIGNEE'
    | 'INVALID_DATE'
    | 'HIGH_PHOTO_COUNT';
  visitId?: string;
  photoId?: string;
  clientId?: string;
  clientName?: string;
  serviceDate?: string;
  titleEn: string;
  titleAr: string;
  detailEn: string;
  detailAr: string;
}

export interface BulkAuditSessionEntry {
  id: string;
  timestamp: string;
  mode: 'all_at_once' | 'single_visit' | 'per_client' | 'log_edit' | 'log_delete';
  actorName: string;
  actorRole: string;
  clientId?: string;
  clientName?: string;
  serviceDate?: string;
  totalProcessed: number;
  savedCount: number;
  updatedCount: number;
  skippedCount: number;
  failedCount: number;
  summary: string;
  errors: string[];
}

export const UNSIGNED_HISTORICAL_REASONS = [
  'Historical Visit — Bulk Photo Audit Upload',
  'Client is not available at the location',
  'Signed on paper job card (attached / archived)',
  'Branch manager requested digital copy later',
  'Emergency after-hours service',
];

export function formatTime12From24(time24: string): string {
  const [hhStr, mmStr] = (time24 || '00:00').split(':');
  const hh = parseInt(hhStr, 10);
  const mm = parseInt(mmStr, 10);
  if (isNaN(hh) || isNaN(mm)) return time24;
  const period = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${String(h12).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${period}`;
}

export function timeStrToMinutes(timeStr: string): number {
  const parts = (timeStr || '00:00').split(':');
  const hh = parseInt(parts[0], 10) || 0;
  const mm = parseInt(parts[1], 10) || 0;
  return hh * 60 + mm;
}

export function compareDateTimeDesc(
  aDate: string,
  aTime: string,
  bDate: string,
  bTime: string
): number {
  if (aDate !== bDate) return bDate.localeCompare(aDate);
  return bTime.localeCompare(aTime);
}

export function compareDateTimeAsc(
  aDate: string,
  aTime: string,
  bDate: string,
  bTime: string
): number {
  if (aDate !== bDate) return aDate.localeCompare(bDate);
  return aTime.localeCompare(bTime);
}

function normalizeRational(val: unknown): number | null {
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (Array.isArray(val) && val.length === 2) {
    const num = Number(val[0]);
    const den = Number(val[1]);
    if (Number.isFinite(num) && Number.isFinite(den) && den !== 0) {
      return num / den;
    }
  }
  return null;
}

function parseDmsCoordinate(
  tag: any,
  refTag: any
): number | null {
  if (!tag) return null;

  let coord: number | null = null;
  const desc = tag.description;
  const val = tag.value;

  if (typeof desc === 'number' && Number.isFinite(desc)) {
    coord = desc;
  } else if (typeof desc === 'string') {
    const cleaned = desc.trim();
    const numeric = Number(cleaned);
    if (Number.isFinite(numeric) && cleaned !== '') {
      coord = numeric;
    } else {
      // Handle DMS string like `24° 14' 48.12"` or `24, 14, 48.12`
      const nums = cleaned.match(/-?\d+(?:\.\d+)?/g);
      if (nums && nums.length >= 3) {
        const d = Math.abs(parseFloat(nums[0]));
        const m = parseFloat(nums[1]);
        const s = parseFloat(nums[2]);
        if (Number.isFinite(d) && Number.isFinite(m) && Number.isFinite(s)) {
          coord = d + m / 60 + s / 3600;
          if (cleaned.startsWith('-')) coord = -coord;
        }
      }
    }
  }

  if (coord === null && Array.isArray(val) && val.length >= 3) {
    const d = normalizeRational(val[0]);
    const m = normalizeRational(val[1]);
    const s = normalizeRational(val[2]);
    if (d !== null && m !== null && s !== null) {
      coord = Math.abs(d) + Math.abs(m) / 60 + Math.abs(s) / 3600;
      if (d < 0) coord = -coord;
    }
  }

  if (coord === null || !Number.isFinite(coord)) return null;

  const refRaw = String(
    refTag?.value?.[0] ?? refTag?.description ?? ''
  )
    .trim()
    .toUpperCase();

  if (refRaw === 'S' || refRaw === 'W' || refRaw === 'SOUTH' || refRaw === 'WEST') {
    coord = -Math.abs(coord);
  } else if (refRaw === 'N' || refRaw === 'E' || refRaw === 'NORTH' || refRaw === 'EAST') {
    coord = Math.abs(coord);
  }

  if (Math.abs(coord) < 0.0001) return null;
  return coord;
}

function parseExifDateString(raw?: string | null): { date: string; time: string } | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim();
  const match = cleaned.match(/(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!match) return null;
  const [, y, m, d, hh, mm, ss = '00'] = match;
  if (y === '0000' || m === '00' || d === '00') return null;
  return {
    date: `${y}-${m}-${d}`,
    time: `${hh}:${mm}:${ss}`,
  };
}

export function extractTimeFromFileName(
  fileName: string
): { date: string; time: string } | null {
  // 1. WhatsApp style: "WhatsApp Image 2026-07-11 at 15.30.22.jpeg" or "15.30.22 PM"
  const waMatch = fileName.match(
    /WhatsApp[ _]Image[ _](\d{4}-\d{2}-\d{2})[ _]at[ _](\d{1,2})\.(\d{2})(?:\.(\d{2}))?(?:\s*(AM|PM))?/i
  );
  if (waMatch) {
    let hh = parseInt(waMatch[2], 10);
    const mm = waMatch[3];
    const ss = waMatch[4] || '00';
    const mer = (waMatch[5] || '').toUpperCase();
    if (mer === 'PM' && hh < 12) hh += 12;
    if (mer === 'AM' && hh === 12) hh = 0;
    return {
      date: waMatch[1],
      time: `${String(hh).padStart(2, '0')}:${mm}:${ss}`,
    };
  }

  // 2. Android / Samsung / Pixel / iPhone style: "20260711_153022.jpg"
  const standardMatch = fileName.match(/(\d{4})(\d{2})(\d{2})[_-](\d{2})(\d{2})(\d{2})/);
  if (standardMatch) {
    return {
      date: `${standardMatch[1]}-${standardMatch[2]}-${standardMatch[3]}`,
      time: `${standardMatch[4]}:${standardMatch[5]}:${standardMatch[6]}`,
    };
  }

  // 3. Dashed style: "2026-07-11_15-30-22" or "2026-07-11 15.30.22"
  const dashMatch = fileName.match(
    /(\d{4})-(\d{2})-(\d{2})[ _-](\d{2})[:._-](\d{2})(?:[:._-](\d{2}))?/
  );
  if (dashMatch) {
    return {
      date: `${dashMatch[1]}-${dashMatch[2]}-${dashMatch[3]}`,
      time: `${dashMatch[4]}:${dashMatch[5]}:${dashMatch[6] || '00'}`,
    };
  }

  // 4. WhatsApp Android format: "IMG-20260711-WA0002.jpg"
  const waAndroidMatch = fileName.match(/(?:IMG|VID|PXL)[_-](\d{4})(\d{2})(\d{2})[_-]/i);
  if (waAndroidMatch) {
    return {
      date: `${waAndroidMatch[1]}-${waAndroidMatch[2]}-${waAndroidMatch[3]}`,
      time: '12:00:00',
    };
  }

  // 5. Bare YYYY-MM-DD or DD-MM-YYYY anywhere in filename
  const isoOnly = fileName.match(/(20\d{2})-(\d{2})-(\d{2})/);
  if (isoOnly) {
    return { date: `${isoOnly[1]}-${isoOnly[2]}-${isoOnly[3]}`, time: '12:00:00' };
  }

  const dmyOnly = fileName.match(/(\d{2})[-.](\d{2})[-.](20\d{2})/);
  if (dmyOnly) {
    return { date: `${dmyOnly[3]}-${dmyOnly[2]}-${dmyOnly[1]}`, time: '12:00:00' };
  }

  return null;
}

export function detectPhotoRoleFromFileName(
  fileName: string
): PhotoServiceRole | null {
  const lower = fileName.toLowerCase();
  if (/\b(damage|issue|broken|blocked|blockage|crack|leak|problem)\b/.test(lower) || /ضرر|عطل|انسداد/.test(fileName)) {
    return 'damage';
  }
  if (/\b(before|b4|pre|dirty)\b/.test(lower) || /قبل/.test(fileName)) {
    return 'before';
  }
  if (/\b(after|aft|post|clean|cleaned|done|finished)\b/.test(lower) || /بعد/.test(fileName)) {
    return 'after';
  }
  return null;
}

export function matchClientByFileNameHint(
  fileName: string,
  clients: Client[]
): Client | null {
  const cleanName = fileName.toLowerCase().replace(/[^a-z0-9\u0600-\u06FF]+/g, ' ').trim();
  if (!cleanName) return null;

  // 1. Check unique client codes first (strongest identifier, e.g. CL101 or 118)
  for (const c of clients) {
    const code = (c.clientUniqueCode || c.id || '').trim().toLowerCase();
    if (code.length >= 2) {
      const codeRegex = new RegExp(`(?:^|\\s|[_-])${code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|\\s|[_-])`, 'i');
      if (codeRegex.test(fileName)) {
        return c;
      }
    }
  }

  // 2. Check significant client names (>= 4 chars)
  let bestClient: Client | null = null;
  let bestScore = 0;
  for (const c of clients) {
    const candidates = [c.name, c.branchName, c.franchiseName, c.nameAr]
      .filter((s): s is string => !!s && s.trim().length >= 4);
    for (const label of candidates) {
      const normalizedLabel = label.toLowerCase().replace(/[^a-z0-9\u0600-\u06FF]+/g, ' ').trim();
      if (normalizedLabel.length >= 4 && cleanName.includes(normalizedLabel)) {
        if (normalizedLabel.length > bestScore) {
          bestScore = normalizedLabel.length;
          bestClient = c;
        }
      }
    }
  }

  return bestClient;
}

export async function parseExifPhoto(
  file: File,
  clients: Client[],
  maxGpsRadiusMeters = MAX_PHOTO_GEOFENCE_METERS
): Promise<AuditedPhoto> {
  let latitude: number | null = null;
  let longitude: number | null = null;
  let captureDate = '';
  let captureTime = '';
  let cameraModel = 'Unknown Camera';
  let timestampSource: TimestampSource = 'file_system';

  try {
    const buffer = await file.arrayBuffer();
    const expandedTags: any = ExifReader.load(buffer, { expanded: true });
    const flatTags: any = expandedTags?.exif || expandedTags || {};

    // 1. Extract GPS from expanded.gps first (handles N/S/E/W automatically), then fallback
    if (
      typeof expandedTags?.gps?.Latitude === 'number' &&
      typeof expandedTags?.gps?.Longitude === 'number' &&
      Number.isFinite(expandedTags.gps.Latitude) &&
      Number.isFinite(expandedTags.gps.Longitude) &&
      (Math.abs(expandedTags.gps.Latitude) > 0.0001 || Math.abs(expandedTags.gps.Longitude) > 0.0001)
    ) {
      latitude = expandedTags.gps.Latitude;
      longitude = expandedTags.gps.Longitude;
    } else {
      const gpsGroup = expandedTags?.gps || flatTags;
      const lat = parseDmsCoordinate(
        gpsGroup?.GPSLatitude || flatTags?.GPSLatitude,
        gpsGroup?.GPSLatitudeRef || flatTags?.GPSLatitudeRef
      );
      const lon = parseDmsCoordinate(
        gpsGroup?.GPSLongitude || flatTags?.GPSLongitude,
        gpsGroup?.GPSLongitudeRef || flatTags?.GPSLongitudeRef
      );
      if (lat !== null && lon !== null) {
        latitude = lat;
        longitude = lon;
      }
    }

    // 2. Extract capture DateTime priority chain
    const dateCandidates = [
      flatTags?.DateTimeOriginal?.description,
      flatTags?.DateTimeDigitized?.description,
      flatTags?.CreateDate?.description,
      flatTags?.DateTime?.description,
      expandedTags?.xmp?.CreateDate?.description,
      expandedTags?.xmp?.DateCreated?.description,
    ];
    for (const rawDate of dateCandidates) {
      const parsed = parseExifDateString(rawDate);
      if (parsed) {
        captureDate = parsed.date;
        captureTime = parsed.time;
        timestampSource = 'exif';
        break;
      }
    }

    // Check GPSDateStamp + GPSTimeStamp as fallback EXIF timestamp
    if (!captureDate && flatTags?.GPSDateStamp?.description) {
      const gpsDate = String(flatTags.GPSDateStamp.description).replace(/:/g, '-').trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(gpsDate)) {
        captureDate = gpsDate;
        captureTime = String(flatTags?.GPSTimeStamp?.description || '12:00:00').slice(0, 8);
        timestampSource = 'exif';
      }
    }

    // 3. Camera make & model
    const make = flatTags?.Make?.description || '';
    const model = flatTags?.Model?.description || '';
    if (model) {
      cameraModel = model.toLowerCase().startsWith(make.toLowerCase())
        ? model.trim()
        : `${make} ${model}`.trim();
    }
  } catch (err) {
    console.warn('EXIF parse skipped for', file.name, err);
  }

  // Fallback date/time: Filename -> Local File Modified Time
  if (!captureDate) {
    const fromName = extractTimeFromFileName(file.name);
    if (fromName) {
      captureDate = fromName.date;
      captureTime = fromName.time;
      timestampSource = 'filename';
    } else {
      const localDate = new Date(file.lastModified || Date.now());
      captureDate = getLocalDateStr(localDate);
      captureTime = `${String(localDate.getHours()).padStart(2, '0')}:${String(
        localDate.getMinutes()
      ).padStart(2, '0')}:${String(localDate.getSeconds()).padStart(2, '0')}`;
      timestampSource = 'file_system';
    }
  }

  const time24 = captureTime.slice(0, 5) || '12:00';
  const time12 = formatTime12From24(time24);

  // Spatial Client Matching (Exact GPS clients first)
  let matchedClient: Client | null = null;
  let distanceMeters: number | null = null;
  let gpsStatus: 'valid' | 'missing' | 'out_of_bounds' = 'missing';
  let matchSource: PhotoMatchSource = 'unmatched';
  let topCandidates: CandidateClientMatch[] = [];

  if (latitude !== null && longitude !== null) {
    const ranked: CandidateClientMatch[] = [];
    for (const c of clients) {
      if (!c.id || !hasExactClientCoordinates(c)) continue;
      const distMeters = Math.round(
        calculateDistanceKm(latitude, longitude, Number(c.latitude), Number(c.longitude)) * 1000
      );
      ranked.push({
        clientId: c.id,
        clientName: c.name,
        branchName: c.branchName,
        distanceMeters: distMeters,
      });
    }
    ranked.sort((a, b) => a.distanceMeters - b.distanceMeters);
    topCandidates = ranked.slice(0, 4);

    if (ranked.length > 0) {
      const best = ranked[0];
      const bestClient = clients.find((c) => c.id === best.clientId) || null;
      distanceMeters = best.distanceMeters;
      if (best.distanceMeters <= maxGpsRadiusMeters) {
        matchedClient = bestClient;
        gpsStatus = 'valid';
        matchSource = 'gps_verified';
      } else {
        // Assign nearest candidate as suggested out-of-bounds match if within 2500m, else keep unmatched
        if (best.distanceMeters <= 2500 && bestClient) {
          matchedClient = bestClient;
        }
        gpsStatus = 'out_of_bounds';
        matchSource = 'gps_out_of_bounds';
      }
    } else {
      gpsStatus = 'out_of_bounds';
      matchSource = 'gps_out_of_bounds';
    }
  }

  // Secondary client match via filename hint if no verified GPS match
  if (!matchedClient) {
    const hintClient = matchClientByFileNameHint(file.name, clients);
    if (hintClient) {
      matchedClient = hintClient;
      matchSource = 'filename_match';
    }
  }

  const filenameRole = detectPhotoRoleFromFileName(file.name);
  const previewUrl = URL.createObjectURL(file);

  return {
    id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 7)}`,
    file,
    fileName: file.name,
    fileSizeBytes: file.size,
    fileSizeLabel: `${(file.size / 1024 / 1024).toFixed(2)} MB`,
    previewUrl,
    captureDate,
    uploadedCaptureDate: captureDate,
    captureTime,
    time24,
    time12,
    latitude,
    longitude,
    cameraModel,
    gpsStatus,
    timestampSource,
    uploadedTimestampSource: timestampSource,
    matchSource,
    matchedClientId: matchedClient?.id || '',
    matchedClient,
    distanceMeters,
    topCandidates,
    serviceRole: filenameRole || 'before',
    roleSource: filenameRole ? 'filename' : 'chronological',
    trapNumber: 1,
    visitClusterKey: '',
  };
}

/**
 * Propagates client matches from GPS-verified photos to missing-GPS photos captured on the
 * same date within ±windowMinutes (great for WhatsApp photos mixed with camera GPS photos).
 */
export function propagateSessionClients(
  photos: AuditedPhoto[],
  windowMinutes = 90
): { updated: AuditedPhoto[]; propagatedCount: number } {
  const verifiedPhotos = photos.filter(
    (p) => p.matchedClientId && (p.matchSource === 'gps_verified' || p.matchSource === 'manual' || p.matchSource === 'filename_match')
  );
  if (verifiedPhotos.length === 0) return { updated: photos, propagatedCount: 0 };

  let propagatedCount = 0;
  const updated = photos.map((photo) => {
    if (photo.matchedClientId) return photo;

    const photoMins = timeStrToMinutes(photo.time24);
    const sameDayCandidates = verifiedPhotos.filter((vp) => {
      if (vp.captureDate !== photo.captureDate) return false;
      return Math.abs(timeStrToMinutes(vp.time24) - photoMins) <= windowMinutes;
    });

    if (sameDayCandidates.length === 0) return photo;

    // Only propagate if all close-time verified photos agree on 1 client OR take nearest timestamp if tight
    const uniqueClients = new Map<string, AuditedPhoto>();
    sameDayCandidates.forEach((c) => {
      if (!uniqueClients.has(c.matchedClientId)) uniqueClients.set(c.matchedClientId, c);
    });

    if (uniqueClients.size === 1) {
      const winner = sameDayCandidates[0];
      propagatedCount += 1;
      return {
        ...photo,
        matchedClientId: winner.matchedClientId,
        matchedClient: winner.matchedClient,
        matchSource: 'session_propagated' as PhotoMatchSource,
      };
    }

    return photo;
  });

  return { updated, propagatedCount };
}

/**
 * Classifies existing Firestore service_logs for the given client + effective date into:
 * - `doneLog`: an existing log already marked DONE/completed (MUST NEVER be overwritten)
 * - `scheduledLogs`: existing empty/uncompleted scheduled Firestore docs on the EXACT same day
 *   as the uploaded image/photo(s), so saving overwrites only a matching-date scheduled entry.
 */
export function classifyExistingDayLogs(
  clientId: string,
  serviceDate: string,
  logs: ServiceLog[],
  uploadedPhotos?: Pick<
    AuditedPhoto,
    'captureDate' | 'uploadedCaptureDate' | 'uploadedTimestampSource'
  >[]
): { doneLog?: ServiceLog; scheduledLogs: ServiceLog[] } {
  const cleanClientId = (clientId || '').trim();
  const cleanDate = normalizeServiceDateISO(serviceDate) || (serviceDate || '').trim();
  if (!cleanClientId || !cleanDate) return { scheduledLogs: [] };

  const matchingDocs = logs.filter((log) => {
    if (!log || log.isSynthesized) return false;
    if (!log.id || log.id.startsWith('synth_log_')) return false;
    if ((log.clientId || '').trim() !== cleanClientId) return false;
    const effectiveLogDate =
      normalizeServiceDateISO(getEffectiveServiceLogDate(log)) || getEffectiveServiceLogDate(log);
    return effectiveLogDate === cleanDate;
  });

  const doneLog = matchingDocs.find((log) => isMarkedDoneServiceLog(log));
  if (doneLog) {
    return { doneLog, scheduledLogs: [] };
  }

  // Overwriting an uncompleted scheduled entry -> done is ONLY allowed when the uploaded
  // photo(s) themselves belong to this exact same normalized YYYY-MM-DD date.
  if (uploadedPhotos !== undefined) {
    if (uploadedPhotos.length === 0) {
      return { doneLog: undefined, scheduledLogs: [] };
    }
    const allPhotosMatchSameDate = uploadedPhotos.every((photo) => {
      const activePhotoDate = normalizeServiceDateISO(photo.captureDate);
      if (!activePhotoDate || activePhotoDate !== cleanDate) return false;
      const originalPhotoDate = normalizeServiceDateISO(
        photo.uploadedCaptureDate || photo.captureDate
      );
      if (
        (photo.uploadedTimestampSource === 'exif' ||
          photo.uploadedTimestampSource === 'filename') &&
        originalPhotoDate &&
        originalPhotoDate !== cleanDate
      ) {
        return false;
      }
      return true;
    });
    if (!allPhotosMatchSameDate) {
      return { doneLog: undefined, scheduledLogs: [] };
    }
  }

  const scheduledLogs = matchingDocs.filter((log) => isUncompletedScheduledServiceLog(log));
  return { doneLog: undefined, scheduledLogs };
}

/**
 * Groups matched photos into chronological service visit clusters per (clientId, date),
 * automatically classifying untagged photos in each visit into Before vs After by timestamp.
 */
export function buildVisitClustersAndAssignRoles(
  photos: AuditedPhoto[],
  clients: Client[],
  existingServiceLogs: ServiceLog[],
  previousDrafts: DraftServiceVisit[] = []
): { photosWithRoles: AuditedPhoto[]; draftVisits: DraftServiceVisit[] } {
  const prevDraftMap = new Map<string, DraftServiceVisit>();
  previousDrafts.forEach((d) => prevDraftMap.set(d.id, d));

  // Separate matched and unmatched photos
  const matchedPhotos = photos.filter((p) => !!p.matchedClientId);
  const byClientAndDate = new Map<string, AuditedPhoto[]>();

  for (const p of matchedPhotos) {
    const key = p.manualVisitGroupId || `${p.matchedClientId}__${p.captureDate}`;
    const list = byClientAndDate.get(key) || [];
    list.push(p);
    byClientAndDate.set(key, list);
  }

  const updatedRoleMap = new Map<string, { role: PhotoServiceRole; clusterKey: string }>();
  const draftVisits: DraftServiceVisit[] = [];

  for (const [baseKey, group] of byClientAndDate.entries()) {
    const sorted = [...group].sort((a, b) =>
      compareDateTimeAsc(a.captureDate, a.captureTime, b.captureDate, b.captureTime)
    );

    // Split same client+day into separate visit sessions if > 210 minutes (3.5h) gap and not manually pinned
    const clusters: AuditedPhoto[][] = [];
    for (const p of sorted) {
      if (p.manualVisitGroupId) {
        if (clusters.length === 0) clusters.push([]);
        clusters[0].push(p);
        continue;
      }
      if (clusters.length === 0) {
        clusters.push([p]);
      } else {
        const lastCluster = clusters[clusters.length - 1];
        const prevPhoto = lastCluster[lastCluster.length - 1];
        const gap = timeStrToMinutes(p.time24) - timeStrToMinutes(prevPhoto.time24);
        if (gap > 210) {
          clusters.push([p]);
        } else {
          lastCluster.push(p);
        }
      }
    }

    clusters.forEach((cluster, idx) => {
      const clusterId = clusters.length > 1 && !cluster[0].manualVisitGroupId
        ? `${baseKey}__s${idx + 1}`
        : baseKey;

      // Chronological Before/After classification for photos without manual/filename role
      const untagged = cluster.filter((p) => p.roleSource !== 'manual' && p.roleSource !== 'filename');
      const midIdx = Math.ceil(untagged.length / 2);

      cluster.forEach((p) => {
        let assignedRole: PhotoServiceRole = p.serviceRole;
        if (p.roleSource !== 'manual' && p.roleSource !== 'filename') {
          if (untagged.length === 1) {
            assignedRole = 'before';
          } else {
            const untaggedIdx = untagged.findIndex((u) => u.id === p.id);
            assignedRole = untaggedIdx < midIdx ? 'before' : 'after';
          }
        }
        updatedRoleMap.set(p.id, { role: assignedRole, clusterKey: clusterId });
      });

      const firstPhoto = cluster[0];
      const client =
        clients.find((c) => c.id === firstPhoto.matchedClientId) || firstPhoto.matchedClient;
      const beforeIds = cluster
        .filter((p) => updatedRoleMap.get(p.id)?.role === 'before')
        .map((p) => p.id);
      const afterIds = cluster
        .filter((p) => updatedRoleMap.get(p.id)?.role === 'after')
        .map((p) => p.id);
      const damageIds = cluster
        .filter((p) => updatedRoleMap.get(p.id)?.role === 'damage')
        .map((p) => p.id);

      const times = cluster.map((p) => p.time24).sort();
      const autoTimeIn = times[0] || '09:00';
      const autoTimeOut = times[times.length - 1] || autoTimeIn;

      const prev = prevDraftMap.get(clusterId);
      const targetDate = prev?.serviceDate || firstPhoto.captureDate;

      // Classify existing Firestore logs on same client + effective date matching the uploaded photos:
      // - Marked DONE log => strict conflict blocker (never overwrite)
      // - Uncompleted scheduled log on the EXACT uploaded photo date => overwrite in-place on save
      const { doneLog: conflictingLog, scheduledLogs } = classifyExistingDayLogs(
        firstPhoto.matchedClientId,
        targetDate,
        existingServiceLogs,
        cluster
      );
      const scheduledLog = !conflictingLog ? scheduledLogs[0] : undefined;

      draftVisits.push({
        id: clusterId,
        clientId: firstPhoto.matchedClientId,
        clientName: client?.name || 'Unknown Client',
        branchName: client?.branchName,
        clientCode: client?.clientUniqueCode,
        serviceDate: targetDate,
        timeIn: prev?.timeIn || autoTimeIn,
        timeOut: prev?.timeOut || autoTimeOut,
        status: prev?.status || 'done',
        photoIds: cluster.map((p) => p.id),
        beforePhotoIds: beforeIds,
        afterPhotoIds: afterIds,
        damagePhotoIds: damageIds,
        isSigned: prev ? prev.isSigned : false,
        clientSigneeName: prev?.clientSigneeName || '',
        clientSignature: prev?.clientSignature || '',
        unsignedReasonCategory:
          prev?.unsignedReasonCategory || UNSIGNED_HISTORICAL_REASONS[0],
        unsignedReasonDetails: prev?.unsignedReasonDetails || '',
        comments:
          prev?.comments ??
          `Historical service logged via Photo Audit (${cluster.length} photos).`,
        hasIssue: prev ? prev.hasIssue : damageIds.length > 0,
        issueTypes:
          prev?.issueTypes?.length
            ? prev.issueTypes
            : damageIds.length > 0
              ? ['DAMAGED GREASE TRAP']
              : [],
        issueSeverity: prev?.issueSeverity || 'medium',
        issueDetails: prev?.issueDetails || '',
        notifyManagement: prev ? prev.notifyManagement : damageIds.length > 0,
        notifyClient: prev ? prev.notifyClient : false,
        existingConflictLog: conflictingLog,
        existingScheduledLog: scheduledLog,
        conflictResolution: conflictingLog
          ? prev?.conflictResolution === 'skip'
            ? 'skip'
            : 'compare_existing'
          : 'skip',
        selectedForBulk: conflictingLog ? false : prev ? prev.selectedForBulk : true,
        saveState: prev?.saveState === 'saved' ? 'saved' : 'pending',
        savedLogId: prev?.savedLogId,
        lastSavedAt: prev?.lastSavedAt,
      });
    });
  }

  // Sort draft visits strictly Newest First (Date DESC, TimeIn DESC)
  draftVisits.sort((a, b) =>
    compareDateTimeDesc(a.serviceDate, a.timeIn, b.serviceDate, b.timeIn)
  );

  const photosWithRoles = photos.map((p) => {
    const info = updatedRoleMap.get(p.id);
    if (!info) return { ...p, visitClusterKey: '' };
    return {
      ...p,
      serviceRole: info.role,
      visitClusterKey: info.clusterKey,
    };
  });

  return { photosWithRoles, draftVisits };
}

export function analyzeBatchErrors(
  photos: AuditedPhoto[],
  draftVisits: DraftServiceVisit[]
): AuditIssue[] {
  const issues: AuditIssue[] = [];
  const photoMap = new Map<string, AuditedPhoto>();
  photos.forEach((p) => photoMap.set(p.id, p));

  // 1. Unassigned photos
  const unassigned = photos.filter((p) => !p.matchedClientId);
  unassigned.forEach((p) => {
    issues.push({
      id: `err_unassigned_${p.id}`,
      severity: 'error',
      code: 'UNASSIGNED_CLIENT',
      photoId: p.id,
      serviceDate: p.captureDate,
      titleEn: `Unassigned Client: ${p.fileName}`,
      titleAr: `صورة بدون عميل: ${p.fileName}`,
      detailEn:
        p.gpsStatus === 'missing'
          ? 'No GPS EXIF data found and filename does not match any client. Assign a client manually or propagate from nearby-time photos.'
          : `GPS coordinates did not match any branch within geofence (${p.distanceMeters ? `${p.distanceMeters}m away` : 'no branch GPS'}).`,
      detailAr:
        p.gpsStatus === 'missing'
          ? 'لا توجد إحداثيات GPS في الصورة ولم يطابق الاسم أي عميل. عيّن العميل يدوياً أو استخدم المطابقة الزمنية.'
          : `إحداثيات GPS لم تطابق أي فرع ضمن النطاق المسموح.`,
    });
  });

  // 2. Photo-level warnings
  photos.forEach((p) => {
    if (p.matchedClientId && p.gpsStatus === 'out_of_bounds') {
      issues.push({
        id: `warn_gps_oob_${p.id}`,
        severity: 'warning',
        code: 'OFF_SITE_GPS',
        photoId: p.id,
        visitId: p.visitClusterKey,
        clientId: p.matchedClientId,
        clientName: p.matchedClient?.name,
        serviceDate: p.captureDate,
        titleEn: `Off-Site GPS (${p.distanceMeters ?? '?'}m): ${p.fileName}`,
        titleAr: `موقع GPS خارج النطاق (${p.distanceMeters ?? '?'}م): ${p.fileName}`,
        detailEn: `Photo was taken ${p.distanceMeters ?? '?'}m away from ${p.matchedClient?.name || 'client coordinates'}. Verify client assignment before saving.`,
        detailAr: `تم التقاط الصورة على بُعد ${p.distanceMeters ?? '?'} متر من موقع ${p.matchedClient?.name || 'العميل'}.`,
      });
    }
    if (p.timestampSource === 'file_system') {
      issues.push({
        id: `info_ts_fs_${p.id}`,
        severity: 'warning',
        code: 'NO_EXIF_TIMESTAMP',
        photoId: p.id,
        visitId: p.visitClusterKey,
        clientId: p.matchedClientId,
        clientName: p.matchedClient?.name,
        serviceDate: p.captureDate,
        titleEn: `No EXIF Date/Time: ${p.fileName}`,
        titleAr: `لا يوجد تاريخ EXIF أصلي: ${p.fileName}`,
        detailEn: `Using file modified time (${p.captureDate} ${p.time24}). Verify actual service date & Time In/Out.`,
        detailAr: `تم استخدام تاريخ تعديل الملف (${p.captureDate} ${p.time24}). يرجى التأكد من التاريخ الفعلي للزيارة.`,
      });
    }
  });

  // 3. Visit-level validation
  draftVisits.forEach((v) => {
    if (v.saveState === 'saved') return;

    if (!v.serviceDate || !/^\d{4}-\d{2}-\d{2}$/.test(v.serviceDate)) {
      issues.push({
        id: `err_date_${v.id}`,
        severity: 'error',
        code: 'INVALID_DATE',
        visitId: v.id,
        clientId: v.clientId,
        clientName: v.clientName,
        titleEn: `Invalid Service Date for ${v.clientName}`,
        titleAr: `تاريخ خدمة غير صالح للعميل ${v.clientName}`,
        detailEn: 'Provide a valid YYYY-MM-DD service date.',
        detailAr: 'يرجى تحديد تاريخ زيارة صحيح.',
      });
    }

    if (v.status === 'done' && v.isSigned && !v.clientSigneeName.trim()) {
      issues.push({
        id: `err_signee_${v.id}`,
        severity: 'error',
        code: 'MISSING_SIGNEE',
        visitId: v.id,
        clientId: v.clientId,
        clientName: v.clientName,
        serviceDate: v.serviceDate,
        titleEn: `Missing Signee Name: ${v.clientName} (${v.serviceDate})`,
        titleAr: `اسم الموقّع مفقود: ${v.clientName} (${v.serviceDate})`,
        detailEn: 'Marked as signed by client, but Client Representative Name is empty.',
        detailAr: 'الزيارة محددة كموقّعة ولكن اسم ممثل العميل فارغ.',
      });
    }

    if (v.status === 'done' && v.beforePhotoIds.length === 0) {
      issues.push({
        id: `warn_nobefore_${v.id}`,
        severity: 'warning',
        code: 'MISSING_BEFORE_PHOTO',
        visitId: v.id,
        clientId: v.clientId,
        clientName: v.clientName,
        serviceDate: v.serviceDate,
        titleEn: `Missing Before Photo: ${v.clientName} (${v.serviceDate})`,
        titleAr: `صورة ما قبل الخدمة مفقودة: ${v.clientName} (${v.serviceDate})`,
        detailEn: 'Visit has no Before photo assigned. Re-tag an image as Before if available.',
        detailAr: 'لا توجد صورة (قبل الخدمة) لهذه الزيارة. يمكنك تعديل تصنيف إحدى الصور.',
      });
    }

    if (v.status === 'done' && v.afterPhotoIds.length === 0) {
      issues.push({
        id: `warn_noafter_${v.id}`,
        severity: 'warning',
        code: 'MISSING_AFTER_PHOTO',
        visitId: v.id,
        clientId: v.clientId,
        clientName: v.clientName,
        serviceDate: v.serviceDate,
        titleEn: `Missing After Photo: ${v.clientName} (${v.serviceDate})`,
        titleAr: `صورة ما بعد الخدمة مفقودة: ${v.clientName} (${v.serviceDate})`,
        detailEn: 'Visit has only Before/Damage photos and no After completion photo.',
        detailAr: 'لا توجد صورة (بعد الخدمة) لهذه الزيارة. يمكنك تعديل تصنيف إحدى الصور.',
      });
    }

    if (v.timeIn && v.timeOut && v.timeOut < v.timeIn) {
      issues.push({
        id: `warn_time_${v.id}`,
        severity: 'warning',
        code: 'REVERSED_TIMES',
        visitId: v.id,
        clientId: v.clientId,
        clientName: v.clientName,
        serviceDate: v.serviceDate,
        titleEn: `Time Out Before Time In: ${v.clientName} (${v.serviceDate})`,
        titleAr: `وقت الخروج قبل وقت الدخول: ${v.clientName} (${v.serviceDate})`,
        detailEn: `Time In (${v.timeIn}) is later than Time Out (${v.timeOut}).`,
        detailAr: `وقت الدخول (${v.timeIn}) أحدث من وقت الخروج (${v.timeOut}).`,
      });
    }

    if (v.existingConflictLog) {
      issues.push({
        id: `warn_dup_${v.id}`,
        severity: 'warning',
        code: 'EXISTING_LOG_CONFLICT',
        visitId: v.id,
        clientId: v.clientId,
        clientName: v.clientName,
        serviceDate: v.serviceDate,
        titleEn: `Done Log Exists (Cannot Overwrite): ${v.clientName} (${v.serviceDate})`,
        titleAr: `يوجد سجل منجز مسبقاً (يمنع الاستبدال): ${v.clientName} (${v.serviceDate})`,
        detailEn: `A service log is already marked "${v.existingConflictLog.status}" (${
          (v.existingConflictLog.beforeMedia?.length || 0) + (v.existingConflictLog.afterMedia?.length || 0)
        } photos). Completed/done logs are never overwritten—Compare & Edit Existing Log or Skip this visit.`,
        detailAr: `يوجد سجل منجز مسبقاً في نفس التاريخ (${v.existingConflictLog.status}). لا يمكن استبدال السجل المنجز — يمكنك مقارنة وتعديل السجل القديم أو تخطي هذه الزيارة.`,
      });
    } else if (v.existingScheduledLog) {
      issues.push({
        id: `info_sched_overwrite_${v.id}`,
        severity: 'info',
        code: 'SCHEDULED_LOG_OVERWRITE',
        visitId: v.id,
        clientId: v.clientId,
        clientName: v.clientName,
        serviceDate: v.serviceDate,
        titleEn: `Scheduled Slot Will Be Overwritten -> ${v.status.toUpperCase()}: ${v.clientName} (${v.serviceDate})`,
        titleAr: `سيتم استبدال الموعد المجدول الفارغ -> منجز: ${v.clientName} (${v.serviceDate})`,
        detailEn: `An empty/uncompleted scheduled record (${v.existingScheduledLog.status}) exists on ${v.serviceDate}. Saving will overwrite it directly as "${v.status}" so there is only 1 log on that day.`,
        detailAr: `يوجد سجل مجدول غير مكتمل (${v.existingScheduledLog.status}) في ${v.serviceDate}. عند الحفظ سيتم استبداله مباشرة وتحويل حالته إلى "${v.status}" لمنع وجود سجلين في نفس اليوم.`,
      });
    }

    if (v.photoIds.length > 14) {
      issues.push({
        id: `info_heavy_${v.id}`,
        severity: 'info',
        code: 'HIGH_PHOTO_COUNT',
        visitId: v.id,
        clientId: v.clientId,
        clientName: v.clientName,
        serviceDate: v.serviceDate,
        titleEn: `Large Batch (${v.photoIds.length} photos): ${v.clientName}`,
        titleAr: `عدد صور كبير (${v.photoIds.length} صورة): ${v.clientName}`,
        detailEn: 'High compression will be applied automatically to keep Firestore document within 1MB.',
        detailAr: 'سيتم تطبيق ضغط تلقائي أعلى للحفاظ على حجم المستند ضمن حدود قاعدة البيانات.',
      });
    }
  });

  return issues;
}

/**
 * Compresses & watermarks a File to a data URL suitable for Firestore service_logs.
 */
async function compressAndWatermarkPhoto(
  photo: AuditedPhoto,
  client: Client | null | undefined,
  maxDim: number,
  quality: number
): Promise<{ dataUrl: string; meta: VisitMediaMeta }> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Failed to read ${photo.fileName}`));
    reader.readAsDataURL(photo.file);
  });

  const trapCount = Number(client?.numberOfTraps) || 1;
  const customTrapLabel = client?.trapLabels?.[photo.trapNumber - 1]?.trim();
  const trapTag =
    trapCount > 1 || photo.trapNumber > 1
      ? `Trap #${photo.trapNumber}${customTrapLabel ? ` (${customTrapLabel})` : ''}`
      : undefined;

  const compressedUrl = await new Promise<string>((resolve) => {
    const img = document.createElement('img');
    img.onload = () => {
      let width = img.naturalWidth || img.width;
      let height = img.naturalHeight || img.height;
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
      canvas.width = Math.max(1, width);
      canvas.height = Math.max(1, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(rawDataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);

      const formattedDateTime = formatDateTimeDDMMYYYY(photo.captureDate, photo.time24);
      const stampParts = [
        trapTag ? `Trap: ${trapTag}` : '',
        `${formattedDateTime} (${photo.fileName})`,
      ].filter(Boolean);
      const stampText = stampParts.join(' • ');

      const fontSize = Math.max(10, Math.min(13, Math.round(width / 52)));
      ctx.font = `bold ${fontSize}px sans-serif`;
      const paddingX = Math.round(fontSize * 0.7);
      const paddingY = Math.round(fontSize * 0.45);
      const textWidth = ctx.measureText(stampText).width;
      const rectWidth = Math.min(width - 20, textWidth + paddingX * 2);
      const rectHeight = fontSize + paddingY * 2;
      const margin = 10;
      const safeX = Math.max(margin, width - rectWidth - margin);
      const safeY = Math.max(margin, height - rectHeight - margin);

      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(safeX, safeY, rectWidth, rectHeight, 6);
      } else {
        ctx.rect(safeX, safeY, rectWidth, rectHeight);
      }
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        stampText,
        safeX + paddingX,
        safeY + paddingY + fontSize / 2,
        rectWidth - paddingX * 2
      );

      resolve(encodeCanvasOptimized(canvas, quality));
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });

  const meta: VisitMediaMeta = {
    time24: photo.time24,
    time12: photo.time12,
    fullDateTime: formatDateTimeDDMMYYYY(photo.captureDate, photo.time24),
    fileName: photo.fileName,
    ...(trapCount > 1 || photo.trapNumber > 1 ? { trapNumber: photo.trapNumber } : {}),
    ...(customTrapLabel ? { trapLabel: customTrapLabel } : {}),
  };

  return { dataUrl: compressedUrl, meta };
}

function estimatePayloadBytes(obj: unknown): number {
  try {
    return new Blob([JSON.stringify(obj)]).size;
  } catch {
    return JSON.stringify(obj).length * 2;
  }
}

export async function saveDraftVisitToFirestore(
  visit: DraftServiceVisit,
  photoMap: Map<string, AuditedPhoto>,
  clients: Client[],
  currentUser?: Partial<UserProfile> | null,
  existingLogs: ServiceLog[] = []
): Promise<{ action: 'created' | 'overwritten' | 'skipped'; docId?: string; loggedImageCount: number }> {
  // Strict protection: if an existing matching log is already marked DONE, NEVER overwrite or duplicate it.
  if (visit.existingConflictLog && isMarkedDoneServiceLog(visit.existingConflictLog)) {
    throw new Error(
      `A service log marked DONE already exists for ${visit.clientName} (${visit.serviceDate}) and cannot be overwritten. Use Compare & Edit Existing or Skip.`
    );
  }

  // Live Firestore check for same client + same serviceDate before spending time compressing/saving
  let clientLogsForCheck: ServiceLog[] = [];
  let usedLiveSnapshot = false;
  try {
    const liveSnap = await getDocs(
      query(collection(db, 'service_logs'), where('clientId', '==', visit.clientId))
    );
    const liveDocs: ServiceLog[] = [];
    liveSnap.forEach((docSnap: any) => {
      const data = typeof docSnap.data === 'function' ? docSnap.data() : {};
      liveDocs.push({ id: docSnap.id, ...data } as ServiceLog);
    });
    clientLogsForCheck = liveDocs;
    usedLiveSnapshot = true;
  } catch (err) {
    console.warn('Live service_logs check failed during Bulk Photo Audit save; using in-memory logs:', err);
  }

  const visitPhotos = visit.photoIds
    .map((id) => photoMap.get(id))
    .filter((p): p is AuditedPhoto => !!p);

  const candidateSourceLogs = usedLiveSnapshot
    ? clientLogsForCheck
    : [
        ...existingLogs,
        ...(visit.existingScheduledLog ? [visit.existingScheduledLog] : []),
        ...(visit.existingConflictLog ? [visit.existingConflictLog] : []),
      ];

  const { doneLog: liveDoneLog, scheduledLogs } = classifyExistingDayLogs(
    visit.clientId,
    visit.serviceDate,
    candidateSourceLogs,
    visitPhotos
  );

  if (liveDoneLog) {
    throw new Error(
      `A service log marked DONE already exists for ${visit.clientName} (${visit.serviceDate}) and cannot be overwritten. Use Compare & Edit Existing or Skip.`
    );
  }

  const primaryScheduledDoc = scheduledLogs[0];
  const normalizedVisitDate = normalizeServiceDateISO(visit.serviceDate) || visit.serviceDate;
  const preserveOriginalSlotDate =
    primaryScheduledDoc?.id &&
    (primaryScheduledDoc.status || '').toString().trim().toLowerCase() === 'rescheduled' &&
    normalizeServiceDateISO(primaryScheduledDoc.originalDate) &&
    normalizeServiceDateISO(primaryScheduledDoc.originalDate) !== normalizedVisitDate
      ? normalizeServiceDateISO(primaryScheduledDoc.originalDate)
      : '';

  const client = clients.find((c) => c.id === visit.clientId) || null;
  if (!client || !hasExactClientCoordinates(client)) {
    throw new Error(
      `Cannot save "${visit.clientName}": client GPS coordinates are not set. Save the client's exact map location first to verify the ${MAX_PHOTO_GEOFENCE_METERS}m photo radius.`
    );
  }
  const beforePhotos = visit.beforePhotoIds
    .map((id) => photoMap.get(id))
    .filter((p): p is AuditedPhoto => !!p)
    .slice(0, 25);
  const afterPhotos = visit.afterPhotoIds
    .map((id) => photoMap.get(id))
    .filter((p): p is AuditedPhoto => !!p)
    .slice(0, 25);
  const damagePhotos = visit.damagePhotoIds
    .map((id) => photoMap.get(id))
    .filter((p): p is AuditedPhoto => !!p)
    .slice(0, 20);

  for (const photo of [...beforePhotos, ...afterPhotos, ...damagePhotos]) {
    if (photo.latitude === null || photo.longitude === null) {
      throw new Error(
        `Photo rejected ("${photo.fileName}"): missing GPS metadata. Only photos within ${MAX_PHOTO_GEOFENCE_METERS}m of ${client.name} are accepted.`
      );
    }
    const distMeters =
      calculateDistanceKm(photo.latitude, photo.longitude, Number(client.latitude), Number(client.longitude)) * 1000;
    if (distMeters > MAX_PHOTO_GEOFENCE_METERS) {
      throw new Error(
        `Photo rejected ("${photo.fileName}"): taken ${Math.round(distMeters)}m away from ${client.name} (max allowed: ${MAX_PHOTO_GEOFENCE_METERS}m).`
      );
    }
  }

  const totalCount = beforePhotos.length + afterPhotos.length + damagePhotos.length;

  const presets =
    totalCount <= 4
      ? [
          { maxDim: 800, quality: 0.62 },
          { maxDim: 640, quality: 0.5 },
        ]
      : totalCount <= 10
        ? [
            { maxDim: 680, quality: 0.55 },
            { maxDim: 540, quality: 0.45 },
          ]
        : [
            { maxDim: 560, quality: 0.48 },
            { maxDim: 440, quality: 0.4 },
          ];

  let finalPayload: Omit<ServiceLog, 'id'> | null = null;

  for (const preset of presets) {
    const beforeEncoded = await Promise.all(
      beforePhotos.map((p) => compressAndWatermarkPhoto(p, client, preset.maxDim, preset.quality))
    );
    const afterEncoded = await Promise.all(
      afterPhotos.map((p) => compressAndWatermarkPhoto(p, client, preset.maxDim, preset.quality))
    );
    const damageEncoded = await Promise.all(
      damagePhotos.map((p) => compressAndWatermarkPhoto(p, client, preset.maxDim, preset.quality))
    );

    const mergedBefore = beforeEncoded.map((b) => b.dataUrl).slice(0, 30);
    const mergedAfter = afterEncoded.map((a) => a.dataUrl).slice(0, 30);
    const mergedDamage = damageEncoded.map((d) => d.dataUrl).slice(0, 30);

    const mergedBeforeMeta = buildAlignedMediaMeta(
      mergedBefore,
      beforeEncoded.map((b) => b.meta)
    ).slice(0, 30);
    const mergedAfterMeta = buildAlignedMediaMeta(
      mergedAfter,
      afterEncoded.map((a) => a.meta)
    ).slice(0, 30);
    const mergedDamageMeta = buildAlignedMediaMeta(
      mergedDamage,
      damageEncoded.map((d) => d.meta)
    ).slice(0, 30);

    const candidatePayload: Omit<ServiceLog, 'id'> = {
      clientId: visit.clientId,
      clientName: client?.name || visit.clientName,
      ...(client?.location ? { locationName: client.location.slice(0, 400) } : {}),
      originalDate: preserveOriginalSlotDate || normalizedVisitDate,
      rescheduledDate: preserveOriginalSlotDate ? normalizedVisitDate : '',
      ...(primaryScheduledDoc?.serviceRequestId
        ? { serviceRequestId: primaryScheduledDoc.serviceRequestId }
        : {}),
      status: visit.status as ServiceLogStatus,
      comments: visit.comments.trim().slice(0, 10000),
      updatedAt: new Date().toISOString(),
      isSynthesized: false,
    };

    if (visit.status === 'done') {
      candidatePayload.timeIn = visit.timeIn || '09:00';
      candidatePayload.timeOut = visit.timeOut || visit.timeIn || '09:30';
      candidatePayload.beforeMedia = mergedBefore;
      candidatePayload.afterMedia = mergedAfter;
      candidatePayload.beforeMediaMeta = mergedBeforeMeta;
      candidatePayload.afterMediaMeta = mergedAfterMeta;
      candidatePayload.beforePicture = mergedBefore[0] || '';
      candidatePayload.afterPicture = mergedAfter[0] || '';
      candidatePayload.isSigned = visit.isSigned;

      if (visit.isSigned) {
        candidatePayload.clientSigneeName = visit.clientSigneeName.trim().slice(0, 200);
        candidatePayload.clientSignature = (visit.clientSignature || '').slice(0, 400000);
        const now = new Date();
        const todayLocal = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        const sigTime = (visit.timeOut || visit.timeIn || '12:00').slice(0, 5);
        candidatePayload.signedAt = visit.clientSignature
          ? visit.serviceDate && visit.serviceDate !== todayLocal
            ? `${visit.serviceDate}T${sigTime}:00`
            : now.toISOString()
          : '';
        candidatePayload.unsignedReasonCategory = '';
        candidatePayload.unsignedReasonDetails = '';
      } else {
        candidatePayload.clientSigneeName = '';
        candidatePayload.clientSignature = '';
        candidatePayload.signedAt = '';
        candidatePayload.unsignedReasonCategory = visit.unsignedReasonCategory.slice(0, 300);
        candidatePayload.unsignedReasonDetails = visit.unsignedReasonDetails.trim().slice(0, 2000);
      }
    }

    candidatePayload.hasIssue = visit.hasIssue || mergedDamage.length > 0;
    if (candidatePayload.hasIssue) {
      candidatePayload.issueTypes = (visit.issueTypes.length > 0 ? visit.issueTypes : ['DAMAGED GREASE TRAP']).slice(0, 20);
      candidatePayload.issueSeverity = visit.issueSeverity;
      candidatePayload.issueDetails = visit.issueDetails.trim().slice(0, 5000);
      candidatePayload.notifyManagement = visit.notifyManagement;
      candidatePayload.notifyClient = visit.notifyClient;
      candidatePayload.damagePhotos = mergedDamage;
      candidatePayload.damageMediaMeta = mergedDamageMeta;
    } else {
      candidatePayload.issueTypes = [];
      candidatePayload.issueSeverity = 'low';
      candidatePayload.issueDetails = '';
      candidatePayload.notifyManagement = false;
      candidatePayload.notifyClient = false;
      candidatePayload.damagePhotos = [];
      candidatePayload.damageMediaMeta = [];
    }

    finalPayload = candidatePayload;
    if (estimatePayloadBytes(candidatePayload) <= 880_000) {
      break;
    }
  }

  if (!finalPayload) {
    throw new Error('Failed to build service log payload.');
  }

  const finalBytes = estimatePayloadBytes(finalPayload);
  if (finalBytes > 990_000) {
    throw new Error(
      `Combined compressed payload (${Math.round(finalBytes / 1024)} KB) exceeds Firestore 1 MB document limit. Remove a few photos or split into 2 visits.`
    );
  }

  let savedDocId = '';
  let action: 'created' | 'overwritten' = 'created';

  if (primaryScheduledDoc?.id) {
    // Cleanly overwrite the empty/uncompleted scheduled doc in-place so legacy/stale fields cannot trigger permission-denied
    await withSaveTimeout(
      strictSetDocToCloud(doc(db, 'service_logs', primaryScheduledDoc.id), finalPayload as any),
      FIRESTORE_WRITE_TIMEOUT_MS,
      'Saving service log timed out (exceeded 10 seconds).'
    );
    savedDocId = primaryScheduledDoc.id;
    action = 'overwritten';

    // Remove any extra empty uncompleted duplicate docs asynchronously
    for (const extraDoc of scheduledLogs.slice(1)) {
      if (!extraDoc.id || !isUncompletedScheduledServiceLog(extraDoc)) continue;
      void deleteDoc(doc(db, 'service_logs', extraDoc.id)).catch((delErr) => {
        console.warn('Could not clean up extra empty scheduled log:', extraDoc.id, delErr);
      });
    }
  } else {
    const docRef = await withSaveTimeout(
      strictAddDocToCloud(collection(db, 'service_logs'), finalPayload),
      FIRESTORE_WRITE_TIMEOUT_MS,
      'Saving service log timed out (exceeded 10 seconds).'
    );
    savedDocId = docRef.id;
    action = 'created';
  }

  // Fire non-critical follow-ups asynchronously so saving completes fast
  if (visit.status === 'done' && client?.id) {
    const executedDate = normalizedVisitDate || finalPayload.originalDate;
    const currentRecent = client.mostRecentVisit || '';
    if (!currentRecent || executedDate > currentRecent) {
      void strictUpdateDocToCloud(doc(db, 'clients', client.id), {
        mostRecentVisit: executedDate,
      }).catch(() => {});
    }
  }

  void logPasscodeAction({
    actionType:
      action === 'overwritten' ? 'BULK_PHOTO_AUDIT_OVERWRITE_SCHEDULED' : 'BULK_PHOTO_AUDIT_SAVE',
    actionTitleEn:
      action === 'overwritten'
        ? 'Overwrote Scheduled Log -> Done via Photo Audit'
        : 'Saved Historical Service Log via Photo Audit',
    actionTitleAr:
      action === 'overwritten'
        ? 'استبدال السجل المجدول الفارغ وتحويله إلى منجز عبر تدقيق الصور'
        : 'حفظ سجل خدمة تاريخي عبر تدقيق الصور',
    entityType: 'service_log',
    entityId: savedDocId || visit.id,
    entityLabel: `${finalPayload.clientName} (${finalPayload.originalDate})`,
    userId: currentUser?.id || 'operator',
    userName: currentUser?.name || 'Operator',
    userRole: currentUser?.role || 'operator',
    userEmail: currentUser?.email || '',
    verifiedPasscodeMasked: 'Audit Session',
    changeSummary:
      action === 'overwritten'
        ? `Overwrote scheduled slot (${primaryScheduledDoc?.status || 'scheduled'}) on ${visit.serviceDate} -> ${visit.status} (${visit.timeIn}-${visit.timeOut}) with ${beforePhotos.length} before & ${afterPhotos.length} after photos`
        : `Logged ${visit.serviceDate} (${visit.timeIn}-${visit.timeOut}) with ${beforePhotos.length} before & ${afterPhotos.length} after photos`,
    ...(action === 'overwritten' && primaryScheduledDoc
      ? {
          beforeSnapshot: {
            id: primaryScheduledDoc.id,
            status: primaryScheduledDoc.status,
            originalDate: primaryScheduledDoc.originalDate,
            rescheduledDate: primaryScheduledDoc.rescheduledDate,
            comments: primaryScheduledDoc.comments,
          },
        }
      : {}),
    afterSnapshot: {
      clientId: finalPayload.clientId,
      clientName: finalPayload.clientName,
      originalDate: finalPayload.originalDate,
      timeIn: finalPayload.timeIn,
      timeOut: finalPayload.timeOut,
      status: finalPayload.status,
      beforeCount: finalPayload.beforeMedia?.length || 0,
      afterCount: finalPayload.afterMedia?.length || 0,
    },
  });

  return { action, docId: savedDocId, loggedImageCount: totalCount };
}

export async function updateExistingServiceLogInFirestore(
  logId: string,
  updates: Partial<ServiceLog>,
  beforeSnapshot: ServiceLog,
  currentUser?: Partial<UserProfile> | null
): Promise<void> {
  const payload = {
    ...updates,
    updatedAt: new Date().toISOString(),
  };
  await strictUpdateDocToCloud(doc(db, 'service_logs', logId), payload as any);

  await logPasscodeAction({
    actionType: 'SERVICE_LOG_EDIT',
    actionTitleEn: 'Edited Saved Service Log in Photo Audit History',
    actionTitleAr: 'تعديل سجل خدمة محفوظ في سجل تدقيق الصور',
    entityType: 'service_log',
    entityId: logId,
    entityLabel: `${beforeSnapshot.clientName} (${getEffectiveServiceLogDate(beforeSnapshot)})`,
    userId: currentUser?.id || 'operator',
    userName: currentUser?.name || 'Operator',
    userRole: currentUser?.role || 'operator',
    userEmail: currentUser?.email || '',
    verifiedPasscodeMasked: 'Audit Session',
    changeSummary: `Updated service log fields (${Object.keys(updates).join(', ')})`,
    beforeSnapshot,
    afterSnapshot: { ...beforeSnapshot, ...payload },
  });
}

export async function deleteSavedServiceLogDoc(logId: string): Promise<void> {
  await deleteDoc(doc(db, 'service_logs', logId));
}
