import { db, collection, addDoc, updateDoc, doc, query, where, getDocs } from '../firebase';
import { ConsumableExpense } from '../types';

export interface QueuedServiceLog {
  id?: string; // local temporary id
  docIdToSave: string | null; // existing firestore doc ID to update
  logPayload: {
    clientId: string;
    clientName: string;
    originalDate: string;
    status: string;
    comments: string;
    updatedAt: string;
    timeIn?: string;
    timeOut?: string;
    beforeMedia?: string[];
    afterMedia?: string[];
    beforePicture?: string;
    afterPicture?: string;
    clientSigneeName?: string;
    clientSignature?: string;
    signedAt?: string;
    rescheduledDate?: string;
    hasIssue?: boolean;
    issueTypes?: string[];
    issueSeverity?: 'low' | 'medium' | 'high' | 'critical';
    issueDetails?: string;
    notifyManagement?: boolean;
    notifyClient?: boolean;
  };
}

export const getQueuedConsumables = (): ConsumableExpense[] => {
  try {
    const raw = localStorage.getItem('pending_offline_consumables');
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    console.error('Error reading pending consumables:', e);
    return [];
  }
};

export const saveQueuedConsumables = (items: ConsumableExpense[]) => {
  try {
    localStorage.setItem('pending_offline_consumables', JSON.stringify(items));
  } catch (e) {
    console.error('Error saving pending consumables queue:', e);
  }
};

export const getQueuedServiceLogs = (): QueuedServiceLog[] => {
  try {
    const raw = localStorage.getItem('pending_offline_service_logs');
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    console.error('Error reading pending service logs:', e);
    return [];
  }
};

export const saveQueuedServiceLogs = (items: QueuedServiceLog[]) => {
  try {
    localStorage.setItem('pending_offline_service_logs', JSON.stringify(items));
  } catch (e) {
    console.error('Error saving pending service logs queue:', e);
  }
};

// Main function to sync queued data to Firestore
export const syncQueuedData = async (
  onProgress?: (type: 'consumables' | 'service_logs', count: number) => void
): Promise<{ consumablesSynced: number; logsSynced: number; errors: string[] }> => {
  const result = {
    consumablesSynced: 0,
    logsSynced: 0,
    errors: [] as string[]
  };

  if (!navigator.onLine) {
    return result;
  }

  // 1. Sync Consumables
  const queuedConsumables = getQueuedConsumables();
  if (queuedConsumables.length > 0) {
    const remainingConsumables: ConsumableExpense[] = [];
    const consumablesCol = collection(db, 'consumables');

    for (const exp of queuedConsumables) {
      try {
        // Strip off local id if it exists and clean undefined keys
        const { id, ...payload } = exp;
        const cleanPayload: any = {};
        for (const [key, val] of Object.entries(payload)) {
          if (val !== undefined) {
            cleanPayload[key] = val;
          }
        }
        await addDoc(consumablesCol, cleanPayload);
        result.consumablesSynced++;
        if (onProgress) onProgress('consumables', result.consumablesSynced);
      } catch (err) {
        console.error('Failed to sync consumable item:', exp.productName, err);
        result.errors.push(`Consumable sync error (${exp.productName}): ${err instanceof Error ? err.message : String(err)}`);
        remainingConsumables.push(exp);
      }
    }
    saveQueuedConsumables(remainingConsumables);
  }

  // 2. Sync Service Logs
  const queuedLogs = getQueuedServiceLogs();
  if (queuedLogs.length > 0) {
    const remainingLogs: QueuedServiceLog[] = [];
    const logsCol = collection(db, 'service_logs');

    for (const item of queuedLogs) {
      try {
        let finalDocId = item.docIdToSave;

        // Double check if record exists in case of previous offline sync conflicts
        if (!finalDocId) {
          const q = query(
            logsCol,
            where('clientId', '==', item.logPayload.clientId),
            where('originalDate', '==', item.logPayload.originalDate)
          );
          const snapshot = await getDocs(q);
          if (!snapshot.empty) {
            finalDocId = snapshot.docs[0].id;
          }
        }

        if (finalDocId && !finalDocId.startsWith('synth_log_')) {
          // Update client visit date if complete
          if (item.logPayload.status === 'done') {
            try {
              const clientRef = doc(db, 'clients', item.logPayload.clientId);
              await updateDoc(clientRef, {
                mostRecentVisit: item.logPayload.originalDate
              });
            } catch (ce) {
              console.warn('Could not auto-update client last visit in sync:', ce);
            }
          }
          await updateDoc(doc(db, 'service_logs', finalDocId), item.logPayload as any);
        } else {
          // Create new log document
          await addDoc(logsCol, item.logPayload);
        }

        result.logsSynced++;
        if (onProgress) onProgress('service_logs', result.logsSynced);
      } catch (err) {
        console.error('Failed to sync service log item:', item.logPayload.clientName, err);
        result.errors.push(`Service Log sync error (${item.logPayload.clientName}): ${err instanceof Error ? err.message : String(err)}`);
        remainingLogs.push(item);
      }
    }
    saveQueuedServiceLogs(remainingLogs);
  }

  return result;
};
