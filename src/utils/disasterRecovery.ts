import { db, collection, doc, getDocs, setDoc } from '../firebase';
import { UserProfile } from '../types';
import { logPasscodeAction, verifyUserAccountPassword } from './passcodeAuditLogger';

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
        const cleanData = Object.fromEntries(
          Object.entries(entry.data || {}).filter(([, v]) => v !== undefined)
        );
        await setDoc(doc(db, colName, entry.id), cleanData, { merge: params.mode === 'upsert_all' });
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
