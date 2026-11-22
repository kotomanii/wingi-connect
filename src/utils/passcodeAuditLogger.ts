import { db, collection, addDoc, onSnapshot, getDocs, getDoc, doc, query, where, handleFirestoreError, OperationType } from '../firebase';
import { UserProfile } from '../types';
import { getCanonicalEmail, isOwnerEmail } from './userPrivacy';
import { recordStaffAction } from './staffActivityTracker';
import {
  verifySecret,
  BOOTSTRAP_OWNER_PASSWORD_HASH,
  BOOTSTRAP_OWNER_PIN_HASH,
  BOOTSTRAP_STAFF_PASSWORD_HASH,
  BOOTSTRAP_STAFF_PIN_HASH,
} from './security';

export type SecurityActionType =
  | 'INVOICE_EDIT'
  | 'INVOICE_DELETE'
  | 'INVOICE_DOWNLOAD'
  | 'INVOICE_CREATE'
  | 'PERMANENT_DELETE'
  | 'CLIENT_DELETE'
  | 'BILLING_DELETE'
  | 'SERVICE_LOG_DELETE'
  | 'EXTRA_SERVICE_DELETE'
  | 'INVENTORY_DELETE'
  | 'LEAD_DELETE'
  | 'TEMPLATE_DELETE'
  | 'ALLOCATION_DELETE'
  | 'OFF_DAY_DELETE'
  | 'USER_PROFILE_DELETE'
  | 'CUSTOM_ROLE_DELETE'
  | 'BROADCAST_DELETE'
  | 'ACCESS_GRANT_DELETE'
  | (string & {});

export type AuditEntityType =
  | 'expense_invoice'
  | 'client'
  | 'billing_record'
  | 'service_log'
  | 'extra_service'
  | 'job_inventory'
  | 'lead'
  | 'document_template'
  | 'financial_allocation'
  | 'off_day'
  | 'user_profile'
  | 'custom_role'
  | 'broadcast'
  | 'tab_access_grant'
  | 'system_record'
  | (string & {});

export interface PasscodeActionAudit {
  id?: string;
  timestamp: string; // ISO string
  actionType: SecurityActionType;
  actionTitleEn: string;
  actionTitleAr: string;
  entityType: AuditEntityType;
  entityId: string;
  entityLabel?: string;
  invoiceNumber?: string;
  vendorName?: string;
  totalAmount?: number;
  userId: string;
  userName: string;
  userRole: string;
  userEmail: string;
  verifiedPasscodeMasked: string; // e.g. "Password Verified" or "**34"
  changeSummary: string;
  beforeSnapshot?: any;
  afterSnapshot?: any;
  deviceInfo?: string;
}

const LOCAL_STORAGE_KEY = 'wingi_passcode_actions_history';

export function getLocalAuditRecords(): PasscodeActionAudit[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

export function saveLocalAuditRecord(record: PasscodeActionAudit) {
  if (typeof window === 'undefined') return;
  try {
    const existing = getLocalAuditRecords();
    const updated = [record, ...existing].slice(0, 500);
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(updated));
  } catch (e) {
    console.warn('Failed to cache audit record locally:', e);
  }
}

const BOOTSTRAP_HASHES_BY_EMAIL: Record<string, { passwordHash: string; pinHash: string }> = {
  'itzjustahmed@gmail.com': { passwordHash: BOOTSTRAP_OWNER_PASSWORD_HASH, pinHash: BOOTSTRAP_OWNER_PIN_HASH },
  'itsjustahmed@gmail.com': { passwordHash: BOOTSTRAP_OWNER_PASSWORD_HASH, pinHash: BOOTSTRAP_OWNER_PIN_HASH },
  'sale@wingico.com': { passwordHash: BOOTSTRAP_STAFF_PASSWORD_HASH, pinHash: BOOTSTRAP_STAFF_PIN_HASH },
  'sales@wingico.com': { passwordHash: BOOTSTRAP_STAFF_PASSWORD_HASH, pinHash: BOOTSTRAP_STAFF_PIN_HASH },
  'employee@wingico.com': { passwordHash: BOOTSTRAP_STAFF_PASSWORD_HASH, pinHash: BOOTSTRAP_STAFF_PIN_HASH },
  'tech@wingico.com': { passwordHash: BOOTSTRAP_STAFF_PASSWORD_HASH, pinHash: BOOTSTRAP_STAFF_PIN_HASH },
  'admin@wingico.com': { passwordHash: BOOTSTRAP_STAFF_PASSWORD_HASH, pinHash: BOOTSTRAP_STAFF_PIN_HASH },
  'manager@wingico.com': { passwordHash: BOOTSTRAP_STAFF_PASSWORD_HASH, pinHash: BOOTSTRAP_STAFF_PIN_HASH },
  'info@wingico.com': { passwordHash: BOOTSTRAP_STAFF_PASSWORD_HASH, pinHash: BOOTSTRAP_STAFF_PIN_HASH },
  'it@wingico.com': { passwordHash: BOOTSTRAP_STAFF_PASSWORD_HASH, pinHash: BOOTSTRAP_STAFF_PIN_HASH }
};

/**
 * Strictly verifies the acting user's own account password (or PIN when acting in admin approval mode).
 * Supports both SHA-256 hashed credentials and legacy un-migrated Firestore strings.
 */
export async function verifyUserAccountPassword(
  enteredPassword: string,
  user?: Partial<UserProfile> | null,
  options?: { allowPin?: boolean }
): Promise<{ valid: boolean; reason?: string }> {
  const cleanPass = (enteredPassword || '').trim();
  if (!cleanPass) {
    return { valid: false, reason: 'Password is required.' };
  }

  let effectiveUser: Partial<UserProfile> | null = user ? { ...user } : null;
  if (!effectiveUser && typeof window !== 'undefined') {
    try {
      const cached = localStorage.getItem('wingi_current_user');
      if (cached) effectiveUser = JSON.parse(cached);
    } catch (_) {}
  }

  if (!effectiveUser) {
    return { valid: false, reason: 'No active authenticated user session.' };
  }

  const emailNorm = (effectiveUser.email || '').trim().toLowerCase();
  const canonicalEmail = emailNorm ? getCanonicalEmail(emailNorm) : '';
  const userId = (effectiveUser.id || '').trim();
  const isOwner = isOwnerEmail(emailNorm) || isOwnerEmail(canonicalEmail) || (effectiveUser.role || '').toLowerCase() === 'owner';

  // Check Firestore live profile(s) first (to reflect any password/passcode resets/updates)
  const firestorePasswords: string[] = [];
  const firestorePasscodes: string[] = [];
  try {
    if (userId) {
      const dSnap = await getDoc(doc(db, 'user_profiles', userId));
      const exists = dSnap && (typeof dSnap.exists === 'function' ? dSnap.exists() : Boolean(dSnap));
      if (exists) {
        const data = dSnap.data();
        if (data?.password) firestorePasswords.push(String(data.password).trim());
        if (data?.passcode) firestorePasscodes.push(String(data.passcode).trim());
      }
    }

    const emailsToQuery = Array.from(new Set([emailNorm, canonicalEmail].filter(Boolean)));
    for (const targetEmail of emailsToQuery) {
      const qSnap = await getDocs(query(collection(db, 'user_profiles'), where('email', '==', targetEmail)));
      if (!qSnap.empty) {
        qSnap.docs.forEach((docSnap) => {
          const data = docSnap.data();
          if (data?.password) firestorePasswords.push(String(data.password).trim());
          if (data?.passcode) firestorePasscodes.push(String(data.passcode).trim());
        });
      }
    }
  } catch (err) {
    console.warn('Live password check fallback to session profile:', err);
  }

  const candidateSecrets: string[] = [...firestorePasswords];
  if (effectiveUser.password && String(effectiveUser.password).trim()) {
    candidateSecrets.push(String(effectiveUser.password).trim());
  }

  const bootstrapEntry =
    (emailNorm ? BOOTSTRAP_HASHES_BY_EMAIL[emailNorm] : undefined) ||
    (canonicalEmail ? BOOTSTRAP_HASHES_BY_EMAIL[canonicalEmail] : undefined);

  // If user is a bootstrap account (or owner) and has no custom Firestore password overriding it
  if (firestorePasswords.length === 0) {
    if (bootstrapEntry) {
      candidateSecrets.push(bootstrapEntry.passwordHash);
    } else if (isOwner) {
      candidateSecrets.push(BOOTSTRAP_OWNER_PASSWORD_HASH);
    }
  }

  if (options?.allowPin || candidateSecrets.length === 0) {
    candidateSecrets.push(...firestorePasscodes);
    if (effectiveUser.passcode && String(effectiveUser.passcode).trim()) {
      candidateSecrets.push(String(effectiveUser.passcode).trim());
    }
    if (firestorePasscodes.length === 0) {
      if (bootstrapEntry) {
        candidateSecrets.push(bootstrapEntry.pinHash);
      } else if (isOwner) {
        candidateSecrets.push(BOOTSTRAP_OWNER_PIN_HASH);
      }
    }
  }

  if (candidateSecrets.some((secret) => verifySecret(cleanPass, secret))) {
    return { valid: true };
  }

  return { valid: false, reason: 'Incorrect account password or passcode.' };
}

/**
 * Permanently logs an action executed with user verification to Actions History
 */
export async function logPasscodeAction(audit: Omit<PasscodeActionAudit, 'timestamp'>): Promise<string | null> {
  const cleanBefore = audit.beforeSnapshot !== undefined ? sanitizeForFirestore(audit.beforeSnapshot) : undefined;
  const cleanAfter = audit.afterSnapshot !== undefined ? sanitizeForFirestore(audit.afterSnapshot) : undefined;

  const fullAudit: PasscodeActionAudit = {
    ...audit,
    ...(cleanBefore !== undefined ? { beforeSnapshot: cleanBefore } : {}),
    ...(cleanAfter !== undefined ? { afterSnapshot: cleanAfter } : {}),
    timestamp: new Date().toISOString(),
    deviceInfo: typeof navigator !== 'undefined' ? `${navigator.userAgent}` : 'Unknown'
  };

  // Strip undefined top-level properties before Firestore write
  const payloadToSave = Object.fromEntries(
    Object.entries(fullAudit).filter(([, v]) => v !== undefined)
  ) as PasscodeActionAudit;

  // 1. Immediately cache locally
  saveLocalAuditRecord(payloadToSave);

  // Also push to real-time staff presence telemetry if an acting user is present
  recordStaffAction(
    { id: audit.userId, name: audit.userName, role: audit.userRole, email: audit.userEmail },
    audit.actionTitleEn || audit.actionType,
    audit.changeSummary || audit.entityLabel || '',
    audit.actionType.toLowerCase()
  ).catch(() => {});

  // 2. Persist to Firestore immutable collection
  try {
    const docRef = await addDoc(collection(db, 'passcode_actions_history'), payloadToSave);
    return docRef.id;
  } catch (err) {
    console.error('Failed to log passcode action to Firestore:', err);
    try {
      handleFirestoreError(err, OperationType.WRITE, 'passcode_actions_history');
    } catch (_) {}
    return null;
  }
}

function sanitizeForFirestore(val: any, depth = 0): any {
  if (depth > 4 || val === null || val === undefined) return val === undefined ? null : val;
  if (typeof val === 'string') {
    // Prevent bloated base64 images from breaking the 1MB Firestore audit document limit
    if (val.startsWith('data:') && val.length > 500) {
      return `[media_omitted_size_${val.length}]`;
    }
    return val.length > 2000 ? val.slice(0, 2000) + '...' : val;
  }
  if (typeof val !== 'object') return val;
  if (Array.isArray(val)) {
    return val.slice(0, 30).map((item) => sanitizeForFirestore(item, depth + 1));
  }
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(val)) {
    if (v === undefined || k === 'password') continue; // Never leak password in audit snapshots!
    out[k] = sanitizeForFirestore(v, depth + 1);
  }
  return out;
}

/**
 * Real-time subscription to passcode actions history for IT Admin Desk
 */
export function subscribePasscodeActions(
  callback: (records: PasscodeActionAudit[]) => void
): () => void {
  try {
    const colRef = collection(db, 'passcode_actions_history');
    return onSnapshot(
      colRef,
      (snapshot) => {
        const items: PasscodeActionAudit[] = [];
        snapshot.forEach((docSnap) => {
          items.push({ id: docSnap.id, ...(docSnap.data() as any) });
        });

        items.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

        const local = getLocalAuditRecords();
        const mergedMap = new Map<string, PasscodeActionAudit>();
        items.forEach((it) => mergedMap.set(it.id || `${it.timestamp}_${it.entityId}`, it));
        local.forEach((it) => {
          const key = it.id || `${it.timestamp}_${it.entityId}`;
          if (!mergedMap.has(key)) {
            mergedMap.set(key, it);
          }
        });

        const merged = Array.from(mergedMap.values());
        merged.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

        callback(merged);
      },
      (err) => {
        console.warn('Error subscribing to passcode actions history, using local cache:', err);
        callback(getLocalAuditRecords());
      }
    );
  } catch (e) {
    console.warn('Fallback to local passcode audit records:', e);
    callback(getLocalAuditRecords());
    return () => {};
  }
}
