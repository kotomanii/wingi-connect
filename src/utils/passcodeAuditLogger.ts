import { db, collection, addDoc, onSnapshot, query, orderBy, handleFirestoreError, OperationType } from '../firebase';

export interface PasscodeActionAudit {
  id?: string;
  timestamp: string; // ISO string
  actionType: 'INVOICE_EDIT' | 'INVOICE_DELETE' | 'INVOICE_DOWNLOAD' | 'INVOICE_CREATE';
  actionTitleEn: string;
  actionTitleAr: string;
  entityType: 'expense_invoice';
  entityId: string;
  invoiceNumber?: string;
  vendorName?: string;
  totalAmount?: number;
  userId: string;
  userName: string;
  userRole: string;
  userEmail: string;
  verifiedPasscodeMasked: string; // e.g. "**34" or "Verified PIN"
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
    const updated = [record, ...existing].slice(0, 500); // Keep last 500
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(updated));
  } catch (e) {
    console.warn('Failed to cache audit record locally:', e);
  }
}

/**
 * Permanently logs an action executed with a user passcode
 */
export async function logPasscodeAction(audit: Omit<PasscodeActionAudit, 'timestamp'>): Promise<string | null> {
  const fullAudit: PasscodeActionAudit = {
    ...audit,
    timestamp: new Date().toISOString(),
    deviceInfo: typeof navigator !== 'undefined' ? `${navigator.userAgent}` : 'Unknown'
  };

  // 1. Immediately cache locally
  saveLocalAuditRecord(fullAudit);

  // 2. Persist to Firestore immutable collection
  try {
    const docRef = await addDoc(collection(db, 'passcode_actions_history'), fullAudit);
    return docRef.id;
  } catch (err) {
    console.error('Failed to log passcode action to Firestore:', err);
    handleFirestoreError(err, OperationType.WRITE, 'passcode_actions_history');
    return null;
  }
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
        snapshot.forEach((doc) => {
          items.push({ id: doc.id, ...(doc.data() as any) });
        });

        // Sort descending by timestamp
        items.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

        // Merge with any local offline actions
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
