import {
  db,
  collection,
  doc,
  getDocs,
  getDocsFromServer,
  setDoc,
  strictSetDocToCloud,
  isValidSignatureDataUrl,
} from '../firebase';
import { BillingRecord, Client, OffDay, ServiceLog, UserProfile } from '../types';
import {
  getAllFastBillingRecords,
  getAllFastClients,
  getAllFastServiceLogs,
  isRealDataImageUrl,
  mergePreserveMediaLogs,
} from './portalFastStorage';
import { logPasscodeAction, verifyUserAccountPassword } from './passcodeAuditLogger';
import { fetchAllServiceLogsPaginated } from './serviceLogsSync';

export const RECOVERY_COLLECTIONS = [
  'clients',
  'service_logs',
  'billing_records',
  'invoice_history',
  'consumables',
  'extra_services',
  'off_days',
  'financial_allocations',
  'job_inventory',
  'leads',
  'activities',
  'document_templates',
  'user_profiles',
  'app_settings',
  'email_archive_settings',
  'email_archive_records',
] as const;

export type RecoveryCollectionName = (typeof RECOVERY_COLLECTIONS)[number];

export interface FullSystemSnapshot {
  schemaVersion: 'wingi-dr-v1';
  exportedAt: string;
  exportedBy: string;
  includeMedia: boolean;
  counts: Record<string, number>;
  collections: Record<string, Array<{ id: string; data: Record<string, any> }>>;
  contractChunks?: Record<string, Array<{ id: string; data: Record<string, any> }>>;
}

export interface ParsedRecoveryPayload {
  format: 'full_snapshot' | 'month_manifest';
  exportedAt: string;
  label: string;
  collections: Record<string, Array<{ id: string; data: Record<string, any> }>>;
  contractChunks?: Record<string, Array<{ id: string; data: Record<string, any> }>>;
  totalRecords: number;
  countsByCollection: Record<string, number>;
}

function stripLargeBase64Media(obj: any): any {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(stripLargeBase64Media);
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === 'string' && v.startsWith('data:') && v.length > 2000) {
      out[k] = '';
    } else if ((k === 'beforeMedia' || k === 'afterMedia' || k === 'damagePhotos') && Array.isArray(v)) {
      out[k] = [];
    } else if (typeof v === 'object' && v !== null) {
      out[k] = stripLargeBase64Media(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export async function exportFullSystemSnapshot(options: {
  exportedBy: string;
  includeMedia: boolean;
  onProgress?: (label: string, completed: number, total: number) => void;
}): Promise<FullSystemSnapshot> {
  const collections: FullSystemSnapshot['collections'] = {};
  const counts: Record<string, number> = {};
  const contractChunks: Record<string, Array<{ id: string; data: Record<string, any> }>> = {};

  const totalSteps = RECOVERY_COLLECTIONS.length + 1;
  let step = 0;

  for (const colName of RECOVERY_COLLECTIONS) {
    step++;
    options.onProgress?.(`Reading ${colName}...`, step, totalSteps);
    try {
      if (colName === 'service_logs') {
        const { logs } = await fetchAllServiceLogsPaginated({ initialPageSize: 25 });
        const docs = logs.map((raw) => {
          const { id, ...rest } = raw;
          return {
            id: id || '',
            data: options.includeMedia ? rest : stripLargeBase64Media(rest),
          };
        });
        collections[colName] = docs;
        counts[colName] = docs.length;
        continue;
      }
      const snap = await getDocs(collection(db, colName));
      const docs: Array<{ id: string; data: Record<string, any> }> = [];
      snap.forEach((docSnap: any) => {
        const rawData = docSnap.data() || {};
        docs.push({
          id: docSnap.id,
          data: options.includeMedia ? rawData : stripLargeBase64Media(rawData),
        });
      });
      collections[colName] = docs;
      counts[colName] = docs.length;
    } catch (err) {
      console.warn(`[DR Export] Skipped ${colName}:`, err);
      collections[colName] = [];
      counts[colName] = 0;
    }
  }

  // Also capture split client contract chunks if includeMedia is enabled
  step++;
  options.onProgress?.('Reading client contract attachments...', step, totalSteps);
  if (options.includeMedia && Array.isArray(collections.clients)) {
    for (const c of collections.clients) {
      if (!c.data?.contractChunksCount) continue;
      try {
        const chunkSnap = await getDocs(collection(db, `clients/${c.id}/contract_chunks`));
        const chunkList: Array<{ id: string; data: Record<string, any> }> = [];
        chunkSnap.forEach((d: any) => {
          chunkList.push({ id: d.id, data: d.data() || {} });
        });
        if (chunkList.length > 0) {
          contractChunks[c.id] = chunkList;
        }
      } catch (_) {}
    }
  }

  return {
    schemaVersion: 'wingi-dr-v1',
    exportedAt: new Date().toISOString(),
    exportedBy: options.exportedBy,
    includeMedia: options.includeMedia,
    counts,
    collections,
    ...(Object.keys(contractChunks).length > 0 ? { contractChunks } : {}),
  };
}

export function parseRecoveryJsonPayload(jsonText: string): ParsedRecoveryPayload {
  let parsed: any;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    throw new Error('Invalid JSON file. Please upload a valid Wingi Snapshot (.json) or Monthly Email Manifest (.json).');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Unrecognized backup structure.');
  }

  // Case 1: Full System Snapshot ("wingi-dr-v1")
  if (parsed.schemaVersion === 'wingi-dr-v1' && parsed.collections && typeof parsed.collections === 'object') {
    const normalized: Record<string, Array<{ id: string; data: Record<string, any> }>> = {};
    const countsByCollection: Record<string, number> = {};
    let totalRecords = 0;

    for (const [colName, arr] of Object.entries(parsed.collections)) {
      if (!Array.isArray(arr)) continue;
      const cleanArr = arr
        .filter((item: any) => item && typeof item.id === 'string' && item.data && typeof item.data === 'object')
        .map((item: any) => ({ id: item.id, data: item.data }));
      if (cleanArr.length > 0) {
        normalized[colName] = cleanArr;
        countsByCollection[colName] = cleanArr.length;
        totalRecords += cleanArr.length;
      }
    }

    return {
      format: 'full_snapshot',
      exportedAt: parsed.exportedAt || new Date().toISOString(),
      label: `Full Database Snapshot (${parsed.exportedBy || 'Admin'})`,
      collections: normalized,
      contractChunks: parsed.contractChunks,
      totalRecords,
      countsByCollection,
    };
  }

  // Case 2: Monthly Client Manifest ("wingi-month-manifest-v1")
  if (parsed.schemaVersion === 'wingi-month-manifest-v1' && parsed.collections) {
    const normalized: Record<string, Array<{ id: string; data: Record<string, any> }>> = {};
    const countsByCollection: Record<string, number> = {};
    let totalRecords = 0;

    const mapRawArray = (colName: string, arr: any[]) => {
      if (!Array.isArray(arr)) return;
      const items = arr
        .filter((row: any) => row && typeof row === 'object')
        .map((row: any, idx: number) => {
          const id = String(row.id || `${colName}_restored_${Date.now()}_${idx}`);
          const copy = { ...row };
          delete copy.id;
          return { id, data: copy };
        });
      if (items.length > 0) {
        normalized[colName] = items;
        countsByCollection[colName] = items.length;
        totalRecords += items.length;
      }
    };

    mapRawArray('clients', parsed.collections.clients || []);
    mapRawArray('billing_records', parsed.collections.billing_records || []);
    mapRawArray('service_logs', parsed.collections.service_logs || []);

    return {
      format: 'month_manifest',
      exportedAt: parsed.exportedAt || new Date().toISOString(),
      label: `${parsed.clientName || 'Client'} — ${parsed.monthKey || ''}`,
      collections: normalized,
      totalRecords,
      countsByCollection,
    };
  }

  throw new Error('Unsupported backup schema version. Expected Wingi Full Snapshot or Monthly Archive Manifest.');
}

export async function executeDatabaseRestore(params: {
  payload: ParsedRecoveryPayload;
  mode: 'merge_missing' | 'upsert_all';
  passwordInput: string;
  actingUser: Partial<UserProfile>;
  onProgress?: (status: string, processed: number, total: number) => void;
}): Promise<{ restoredCount: number; skippedExistingCount: number; failedCount: number }> {
  const passCheck = await verifyUserAccountPassword(params.passwordInput, params.actingUser, {
    allowPin: true,
  });
  if (!passCheck.valid) {
    throw new Error(passCheck.reason || 'Incorrect account password or passcode.');
  }

  const total = params.payload.totalRecords;
  let processed = 0;
  let restoredCount = 0;
  let skippedExistingCount = 0;
  let failedCount = 0;

  for (const [colName, docs] of Object.entries(params.payload.collections)) {
    let existingIds = new Set<string>();
    if (params.mode === 'merge_missing') {
      try {
        const snap = await getDocs(collection(db, colName));
        snap.forEach((d: any) => existingIds.add(d.id));
      } catch (_) {}
    }

    for (const entry of docs) {
      processed++;
      params.onProgress?.(`Restoring ${colName} (${processed}/${total})...`, processed, total);

      if (params.mode === 'merge_missing' && existingIds.has(entry.id)) {
        skippedExistingCount++;
        continue;
      }

      try {
        const cleanData = sanitizeRecordForFirestore(colName, entry.data || {});
        await strictSetDocToCloud(doc(db, colName, entry.id), cleanData, { merge: params.mode === 'upsert_all' });
        restoredCount++;
      } catch (err) {
        console.error(`[DR Restore] Failed ${colName}/${entry.id}:`, err);
        failedCount++;
      }
    }
  }

  // Restore contract chunks if present
  if (params.payload.contractChunks) {
    for (const [clientId, chunks] of Object.entries(params.payload.contractChunks)) {
      for (const ch of chunks) {
        try {
          await setDoc(doc(db, `clients/${clientId}/contract_chunks`, ch.id), ch.data, { merge: true });
        } catch (_) {}
      }
    }
  }

  await logPasscodeAction({
    actionType: 'DATABASE_RESTORE',
    actionTitleEn: `Database Restore (${params.mode === 'merge_missing' ? 'Merge Missing Only' : 'Full Upsert'})`,
    actionTitleAr: 'استعادة نسخة احتياطية لقاعدة البيانات',
    entityType: 'system_record',
    entityId: `restore_${Date.now()}`,
    entityLabel: params.payload.label,
    userId: params.actingUser.id || 'admin',
    userName: params.actingUser.name || 'Admin',
    userRole: params.actingUser.role || 'owner',
    userEmail: params.actingUser.email || '',
    verifiedPasscodeMasked: 'Passcode Verified',
    changeSummary: `Restored ${restoredCount} records (${skippedExistingCount} existing skipped, ${failedCount} failed) from ${params.payload.label}.`,
  });

  return { restoredCount, skippedExistingCount, failedCount };
}

export interface LocalDeviceCacheBundle {
  clients: Client[];
  service_logs: ServiceLog[];
  billing_records: BillingRecord[];
  off_days: OffDay[];
  totalCount: number;
}

function readLocalStorageArray<T>(key: string): T[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function mergeById<T extends { id?: string }>(...lists: T[][]): T[] {
  const map = new Map<string, T>();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const id = String(item.id || '').trim();
      if (!id) continue;
      const prev = map.get(id);
      map.set(id, prev ? { ...prev, ...item, id } : { ...item, id });
    }
  }
  return Array.from(map.values());
}

/**
 * Collects all records currently cached locally on this browser/device across
 * in-memory state, IndexedDB (wingi_portal_fast_db), and localStorage fallbacks.
 */
export async function collectLocalDeviceCacheRecords(inMemoryState?: {
  clients?: Client[];
  serviceLogs?: ServiceLog[];
  billingRecords?: BillingRecord[];
  offDays?: OffDay[];
}): Promise<LocalDeviceCacheBundle> {
  const [fastClients, fastLogs, fastBills] = await Promise.all([
    getAllFastClients().catch(() => [] as Client[]),
    getAllFastServiceLogs().catch(() => [] as ServiceLog[]),
    getAllFastBillingRecords().catch(() => [] as BillingRecord[]),
  ]);

  const lsCachedClients = readLocalStorageArray<Client>('wingi_cached_clients');
  const lsFallbackClients = readLocalStorageArray<Client>('wingi_fallback_clients');

  const lsFallbackLogs = readLocalStorageArray<ServiceLog>('wingi_fallback_service_logs');

  const lsCachedBills = readLocalStorageArray<BillingRecord>('wingi_cached_billing_records');
  const lsFallbackBills = readLocalStorageArray<BillingRecord>('wingi_fallback_billing_records');

  const lsCachedOffDays = readLocalStorageArray<OffDay>('wingi_cached_offdays');
  const lsFallbackOffDays = readLocalStorageArray<OffDay>('wingi_fallback_off_days');

  const clients = mergeById(lsFallbackClients, lsCachedClients, fastClients, inMemoryState?.clients || []);
  const rawLogs = mergeById(lsFallbackLogs, fastLogs, inMemoryState?.serviceLogs || []);
  const service_logs =
    rawLogs.length > 0 ? await mergePreserveMediaLogs(rawLogs).catch(() => rawLogs) : [];
  const billing_records = mergeById(
    lsFallbackBills,
    lsCachedBills,
    fastBills,
    inMemoryState?.billingRecords || []
  );
  const off_days = mergeById(lsFallbackOffDays, lsCachedOffDays, inMemoryState?.offDays || []);

  return {
    clients,
    service_logs,
    billing_records,
    off_days,
    totalCount: clients.length + service_logs.length + billing_records.length + off_days.length,
  };
}

function approxJsonByteSize(obj: any): number {
  try {
    return new Blob([JSON.stringify(obj)]).size;
  } catch {
    return JSON.stringify(obj).length * 2;
  }
}

/**
 * Normalizes a local/restored record so it complies with firestore.rules validation blueprints
 * and stays safely within Firestore's 1 MB document limit.
 */
export function sanitizeRecordForFirestore(
  colName: string,
  rawData: Record<string, any>
): Record<string, any> {
  const clean: Record<string, any> = {};
  for (const [k, v] of Object.entries(rawData || {})) {
    if (k === 'id' || v === undefined) continue;
    clean[k] = v;
  }

  const today = new Date().toISOString().slice(0, 10);
  const coerceOptNum = (obj: Record<string, any>, key: string) => {
    if (!(key in obj) || obj[key] === null || obj[key] === '') {
      delete obj[key];
      return;
    }
    const n = Number(obj[key]);
    if (Number.isFinite(n)) obj[key] = n;
    else delete obj[key];
  };
  const coerceOptBool = (obj: Record<string, any>, key: string) => {
    if (!(key in obj) || obj[key] === null) {
      delete obj[key];
      return;
    }
    obj[key] = Boolean(obj[key]);
  };
  const clipOptStr = (obj: Record<string, any>, key: string, maxLen: number) => {
    if (!(key in obj) || obj[key] === null) return;
    if (typeof obj[key] !== 'string') obj[key] = String(obj[key]);
    if (obj[key].length > maxLen) obj[key] = obj[key].slice(0, maxLen);
  };

  if (colName === 'clients') {
    if (!clean.name || typeof clean.name !== 'string') clean.name = 'Unnamed Client';
    clean.name = clean.name.trim().slice(0, 300) || 'Unnamed Client';
    clean.phone = typeof clean.phone === 'string' && clean.phone.trim() ? clean.phone.trim().slice(0, 80) : 'N/A';
    clean.location =
      typeof clean.location === 'string' && clean.location.trim()
        ? clean.location.trim().slice(0, 500)
        : 'Al Ain, UAE';
    clean.frequency = String(clean.frequency || '1').trim().slice(0, 32) || '1';
    clean.serviceType =
      typeof clean.serviceType === 'string' && clean.serviceType.trim().length >= 2
        ? clean.serviceType.trim().slice(0, 100)
        : 'GTC';
    clean.startDate =
      typeof clean.startDate === 'string' && clean.startDate.trim().length >= 4
        ? clean.startDate.trim().slice(0, 40)
        : (typeof clean.createdAt === 'string' && clean.createdAt.length >= 10
            ? clean.createdAt.slice(0, 10)
            : today);
    clean.endDate =
      typeof clean.endDate === 'string' && clean.endDate.trim().length >= 4
        ? clean.endDate.trim().slice(0, 40)
        : clean.startDate;
    if (
      clean.status &&
      !['active', 'suspended', 'expired', 'completed', 'pending'].includes(clean.status)
    ) {
      clean.status = 'active';
    }
    for (const nk of [
      'trapCapacity',
      'numberOfTraps',
      'pricePerClean',
      'latitude',
      'longitude',
      'paymentDueDayStart',
      'paymentDueDayEnd',
      'contractChunksCount',
      'technicianCost',
      'fuelCost',
      'materialCost',
      'timeCost',
      'profit',
      'lastPaymentAmount',
      'lastPaymentCoveredMonths',
      'monthlyAmountExclTax',
      'monthlyAmountInclTax',
      'monthlyAmountTyped',
    ]) {
      coerceOptNum(clean, nk);
    }
    for (const bk of ['contractIsAlreadySigned', 'isFranchise', 'paysVat', 'isPrepaidUpfront']) {
      coerceOptBool(clean, bk);
    }
    clipOptStr(clean, 'notes', 10000);
    clipOptStr(clean, 'paymentNotes', 5000);
    clipOptStr(clean, 'contractTerms', 30000);
    clipOptStr(clean, 'nameAr', 300);
    clipOptStr(clean, 'clientUniqueCode', 64);
    clipOptStr(clean, 'email', 254);
    clipOptStr(clean, 'duration', 64);
    clipOptStr(clean, 'mostRecentVisit', 40);
    clipOptStr(clean, 'createdAt', 64);
    clipOptStr(clean, 'phoneTitle', 120);
    clipOptStr(clean, 'passcode', 150);
    clipOptStr(clean, 'paymentTiming', 20);
    clipOptStr(clean, 'paymentType', 40);
    clipOptStr(clean, 'paymentDuePeriod', 64);
    clipOptStr(clean, 'contractFileName', 300);
    clipOptStr(clean, 'contractFileType', 150);
    clipOptStr(clean, 'contractOMSigneeName', 200);
    clipOptStr(clean, 'contractClientSigneeName', 200);
    clipOptStr(clean, 'contractSignedAt', 64);
    clipOptStr(clean, 'franchiseName', 250);
    clipOptStr(clean, 'franchiseId', 120);
    clipOptStr(clean, 'branchName', 250);
    clipOptStr(clean, 'billingResponsible', 40);
    clipOptStr(clean, 'vatNumber', 64);
    clipOptStr(clean, 'lastPaymentDate', 40);
    clipOptStr(clean, 'paidThroughDate', 40);
    clipOptStr(clean, 'lastPaymentMethod', 40);
    clipOptStr(clean, 'lastPaymentReference', 120);
    clipOptStr(clean, 'monthlyAmountTaxType', 40);
    if (Array.isArray(clean.trapLabels)) {
      clean.trapLabels = clean.trapLabels.map((x: any) => String(x || '')).slice(0, 30);
    }
    if (Array.isArray(clean.additionalPhones)) clean.additionalPhones = clean.additionalPhones.slice(0, 20);
    if (Array.isArray(clean.additionalPhoneTitles)) clean.additionalPhoneTitles = clean.additionalPhoneTitles.slice(0, 20);
    if (typeof clean.contractFile === 'string' && clean.contractFile.length > 900000) {
      clean.contractFile = '';
    }
    if (typeof clean.contractOMSignature === 'string' && clean.contractOMSignature.length > 380000) {
      clean.contractOMSignature = '';
    }
    if (typeof clean.contractClientSignature === 'string' && clean.contractClientSignature.length > 380000) {
      clean.contractClientSignature = '';
    }
    if (approxJsonByteSize(clean) > 900000) {
      delete clean.contractFile;
      if (approxJsonByteSize(clean) > 900000) {
        delete clean.contractOMSignature;
        delete clean.contractClientSignature;
      }
    }
  } else if (colName === 'service_logs') {
    clean.clientId =
      typeof clean.clientId === 'string' && clean.clientId.trim()
        ? clean.clientId.trim().slice(0, 150)
        : 'UNKNOWN';
    clean.originalDate =
      typeof clean.originalDate === 'string' && clean.originalDate.trim().length >= 4
        ? clean.originalDate.trim().slice(0, 40)
        : today;
    if (!['done', 'cancelled', 'rescheduled'].includes(clean.status)) {
      clean.status = 'done';
    }
    for (const bk of ['isSigned', 'isSynthesized', 'isOfflineQueued', 'hasIssue', 'notifyManagement', 'notifyClient']) {
      coerceOptBool(clean, bk);
    }
    clipOptStr(clean, 'clientName', 300);
    clipOptStr(clean, 'locationName', 400);
    clipOptStr(clean, 'rescheduledDate', 40);
    clipOptStr(clean, 'timeIn', 40);
    clipOptStr(clean, 'timeOut', 40);
    clipOptStr(clean, 'comments', 10000);
    clipOptStr(clean, 'updatedAt', 64);
    clipOptStr(clean, 'clientSigneeName', 200);
    clipOptStr(clean, 'signedAt', 64);
    clipOptStr(clean, 'unsignedReasonCategory', 300);
    clipOptStr(clean, 'unsignedReasonDetails', 2000);
    clipOptStr(clean, 'issueSeverity', 32);
    clipOptStr(clean, 'issueDetails', 5000);
    if (clean.clientSignature && !isValidSignatureDataUrl(clean.clientSignature)) {
      clean.clientSignature = '';
    }
    if (typeof clean.clientSignature === 'string' && clean.clientSignature.length > 380000) {
      clean.clientSignature = '';
    }
    if (typeof clean.beforePicture === 'string' && clean.beforePicture.length > 900000) {
      clean.beforePicture = '';
    }
    if (typeof clean.afterPicture === 'string' && clean.afterPicture.length > 900000) {
      clean.afterPicture = '';
    }
    if (Array.isArray(clean.beforeMedia)) {
      clean.beforeMedia = clean.beforeMedia.filter(isRealDataImageUrl).slice(0, 30);
    }
    if (Array.isArray(clean.afterMedia)) {
      clean.afterMedia = clean.afterMedia.filter(isRealDataImageUrl).slice(0, 30);
    }
    if (Array.isArray(clean.damagePhotos)) {
      clean.damagePhotos = clean.damagePhotos.filter(isRealDataImageUrl).slice(0, 30);
    }
    if (Array.isArray(clean.beforeMediaMeta)) clean.beforeMediaMeta = clean.beforeMediaMeta.slice(0, 30);
    if (Array.isArray(clean.afterMediaMeta)) clean.afterMediaMeta = clean.afterMediaMeta.slice(0, 30);
    if (Array.isArray(clean.damageMediaMeta)) clean.damageMediaMeta = clean.damageMediaMeta.slice(0, 30);
    if (Array.isArray(clean.issueTypes)) clean.issueTypes = clean.issueTypes.slice(0, 20);
    // Keep serialized Firestore document below 900 KB (IndexedDB still holds full HD photos)
    if (approxJsonByteSize(clean) > 880000) {
      if (Array.isArray(clean.damagePhotos) && clean.damagePhotos.length > 1) {
        clean.damagePhotos = clean.damagePhotos.slice(0, 1);
      }
      while (approxJsonByteSize(clean) > 880000 && Array.isArray(clean.beforeMedia) && clean.beforeMedia.length > 0) {
        clean.beforeMedia.pop();
      }
      while (approxJsonByteSize(clean) > 880000 && Array.isArray(clean.afterMedia) && clean.afterMedia.length > 0) {
        clean.afterMedia.pop();
      }
      if (approxJsonByteSize(clean) > 880000 && typeof clean.beforePicture === 'string') {
        clean.beforePicture = '';
      }
      if (approxJsonByteSize(clean) > 880000 && typeof clean.afterPicture === 'string') {
        clean.afterPicture = '';
      }
    }
  } else if (colName === 'billing_records') {
    clean.clientId =
      typeof clean.clientId === 'string' && clean.clientId.trim()
        ? clean.clientId.trim().slice(0, 150)
        : 'UNKNOWN';
    clean.clientName =
      typeof clean.clientName === 'string' && clean.clientName.trim()
        ? clean.clientName.trim().slice(0, 300)
        : 'Client';
    const numDue = Number(clean.amountDue);
    clean.amountDue = Number.isFinite(numDue) && numDue >= 0 ? Math.min(numDue, 10000000) : 0;
    if (clean.amountPaid !== undefined && clean.amountPaid !== null) {
      const numPaid = Number(clean.amountPaid);
      clean.amountPaid = Number.isFinite(numPaid) && numPaid >= 0 ? Math.min(numPaid, 10000000) : 0;
    }
    coerceOptNum(clean, 'vatAmount');
    coerceOptNum(clean, 'unitPrice');
    coerceOptNum(clean, 'totalAmountExclVat');
    coerceOptBool(clean, 'paysVat');
    coerceOptBool(clean, 'isArchived');
    coerceOptBool(clean, 'isFranchiseInvoice');
    coerceOptBool(clean, 'isTaxIncluded');
    coerceOptBool(clean, 'showCompanyTrn');
    clean.dueDate =
      typeof clean.dueDate === 'string' && clean.dueDate.trim().length >= 4
        ? clean.dueDate.trim().slice(0, 40)
        : today;
    clipOptStr(clean, 'paidDate', 40);
    clipOptStr(clean, 'paymentType', 32);
    clipOptStr(clean, 'billingPeriod', 100);
    clipOptStr(clean, 'franchiseId', 150);
    clipOptStr(clean, 'franchiseName', 300);
    clipOptStr(clean, 'clientTrn', 80);
    clipOptStr(clean, 'clientLocation', 400);
    clipOptStr(clean, 'clientPhone', 80);
    clipOptStr(clean, 'serviceName', 300);
    clipOptStr(clean, 'serviceDescription', 2000);
    clipOptStr(clean, 'serviceDate', 40);
    clipOptStr(clean, 'invoiceDate', 40);
    clipOptStr(clean, 'notes', 10000);
    clipOptStr(clean, 'createdAt', 64);
    clipOptStr(clean, 'archivedAt', 64);
    clipOptStr(clean, 'dispatchedToCollector', 200);
    clipOptStr(clean, 'dispatchedAt', 64);
    clipOptStr(clean, 'collectionMethod', 40);
    clipOptStr(clean, 'collectorNotes', 5000);
    clipOptStr(clean, 'collectionReceiptRef', 150);
    clipOptStr(clean, 'collectionSettledAt', 64);
    clipOptStr(clean, 'clientSignerName', 200);
    clipOptStr(clean, 'clientSignedAt', 64);
    clipOptStr(clean, 'issuerSignerName', 200);
    clipOptStr(clean, 'issuerSignedAt', 64);
    clipOptStr(clean, 'signatureType', 32);
    if (Array.isArray(clean.franchiseBranches)) clean.franchiseBranches = clean.franchiseBranches.slice(0, 100);
    if (Array.isArray(clean.history)) clean.history = clean.history.slice(0, 200);
    if (!['paid', 'unpaid', 'late'].includes(clean.status)) {
      clean.status = 'unpaid';
    }
    if (clean.clientSignature && !isValidSignatureDataUrl(clean.clientSignature)) {
      clean.clientSignature = '';
    }
    if (clean.issuerSignature && !isValidSignatureDataUrl(clean.issuerSignature)) {
      clean.issuerSignature = '';
    }
    if (typeof clean.clientSignature === 'string' && clean.clientSignature.length > 380000) {
      clean.clientSignature = '';
    }
    if (typeof clean.issuerSignature === 'string' && clean.issuerSignature.length > 380000) {
      clean.issuerSignature = '';
    }
  } else if (colName === 'off_days') {
    // firestore.rules enforces keys().hasOnly(['date', 'reason', 'createdAt'])
    const offClean: Record<string, any> = {
      date:
        typeof clean.date === 'string' && clean.date.trim().length >= 4
          ? clean.date.trim().slice(0, 40)
          : today,
      reason:
        typeof clean.reason === 'string' && clean.reason.trim()
          ? clean.reason.trim().slice(0, 500)
          : 'Company Off Day',
    };
    if (typeof clean.createdAt === 'string' && clean.createdAt.trim()) {
      offClean.createdAt = clean.createdAt.trim().slice(0, 64);
    }
    return offClean;
  }

  return clean;
}

/**
 * Exports all locally cached device records as a standard wingi-dr-v1 JSON backup snapshot.
 */
export async function exportLocalDeviceCacheSnapshot(options: {
  exportedBy: string;
  inMemoryState?: {
    clients?: Client[];
    serviceLogs?: ServiceLog[];
    billingRecords?: BillingRecord[];
    offDays?: OffDay[];
  };
}): Promise<FullSystemSnapshot> {
  const bundle = await collectLocalDeviceCacheRecords(options.inMemoryState);
  const toEntries = (arr: any[]) =>
    arr
      .filter((it) => it && it.id)
      .map((it) => {
        const { id, ...rest } = it;
        return { id: String(id), data: rest };
      });

  const collections: FullSystemSnapshot['collections'] = {
    clients: toEntries(bundle.clients),
    service_logs: toEntries(bundle.service_logs),
    billing_records: toEntries(bundle.billing_records),
    off_days: toEntries(bundle.off_days),
  };

  return {
    schemaVersion: 'wingi-dr-v1',
    exportedAt: new Date().toISOString(),
    exportedBy: `${options.exportedBy} (Local Device Cache)`,
    includeMedia: true,
    counts: {
      clients: collections.clients.length,
      service_logs: collections.service_logs.length,
      billing_records: collections.billing_records.length,
      off_days: collections.off_days.length,
    },
    collections,
  };
}

export interface LocalCacheUploadResult {
  totalFound: number;
  uploadedCount: number;
  skippedExistingCount: number;
  failedCount: number;
  uploadedByCollection: Record<string, number>;
  sampleErrors: string[];
}

/**
 * Uploads cached local device records (clients, service_logs, billing_records, off_days)
 * directly to the active Cloud Firestore database using strict server writes.
 */
export async function uploadLocalDeviceCacheToCloud(options: {
  inMemoryState?: {
    clients?: Client[];
    serviceLogs?: ServiceLog[];
    billingRecords?: BillingRecord[];
    offDays?: OffDay[];
  };
  mode?: 'merge_missing' | 'upsert_all';
  onProgress?: (label: string, completed: number, total: number) => void;
}): Promise<LocalCacheUploadResult> {
  const mode = options.mode || 'merge_missing';
  const bundle = await collectLocalDeviceCacheRecords(options.inMemoryState);
  const pairs: Array<{ colName: 'clients' | 'service_logs' | 'billing_records' | 'off_days'; items: any[] }> = [
    { colName: 'clients', items: bundle.clients },
    { colName: 'off_days', items: bundle.off_days },
    { colName: 'service_logs', items: bundle.service_logs },
    { colName: 'billing_records', items: bundle.billing_records },
  ];

  const total = bundle.totalCount;
  let processed = 0;
  let uploadedCount = 0;
  let skippedExistingCount = 0;
  let failedCount = 0;
  const uploadedByCollection: Record<string, number> = {
    clients: 0,
    off_days: 0,
    service_logs: 0,
    billing_records: 0,
  };
  const sampleErrors: string[] = [];

  for (const { colName, items } of pairs) {
    if (items.length === 0) continue;

    const existingIds = new Set<string>();
    if (mode === 'merge_missing') {
      try {
        const snap = await getDocsFromServer(collection(db, colName));
        snap.forEach((d: any) => existingIds.add(d.id));
      } catch (_) {}
    }

    for (const item of items) {
      processed++;
      const docId = String(item?.id || '').trim();
      if (!docId || !/^[a-zA-Z0-9_\-.:@]+$/.test(docId)) {
        failedCount++;
        if (sampleErrors.length < 5) {
          sampleErrors.push(`${colName}: invalid document ID "${docId}"`);
        }
        continue;
      }

      options.onProgress?.(`Uploading ${colName} (${processed}/${total})...`, processed, total);

      if (mode === 'merge_missing' && existingIds.has(docId)) {
        skippedExistingCount++;
        continue;
      }

      try {
        const payload = sanitizeRecordForFirestore(colName, item);
        await strictSetDocToCloud(
          doc(db, colName, docId),
          payload,
          mode === 'merge_missing' ? { merge: true } : undefined
        );
        uploadedCount++;
        uploadedByCollection[colName] = (uploadedByCollection[colName] || 0) + 1;
      } catch (err: any) {
        failedCount++;
        const msg = err?.message || String(err);
        console.error(`[LocalCacheUpload] Failed ${colName}/${docId}:`, err);
        if (sampleErrors.length < 5) {
          sampleErrors.push(`${colName}/${docId}: ${msg}`);
        }
      }
    }
  }

  return {
    totalFound: total,
    uploadedCount,
    skippedExistingCount,
    failedCount,
    uploadedByCollection,
    sampleErrors,
  };
}

