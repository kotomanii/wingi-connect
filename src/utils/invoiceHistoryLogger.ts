import { db, collection, addDoc, updateDoc, doc, getDocs, query, orderBy, limit } from '../firebase';
import { BillingRecord, InvoiceHistoryEntry, InvoiceHistoryAction } from '../types';
import { formatInvoiceRef } from './invoiceUtils';

const LOCAL_STORAGE_HISTORY_KEY = 'wingi_invoice_history_log';

function stripUndefinedValuesDeep<T>(val: T): T {
  if (Array.isArray(val)) {
    return val.filter((v) => v !== undefined).map((v) => stripUndefinedValuesDeep(v)) as unknown as T;
  }
  if (val && typeof val === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val as Record<string, any>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedValuesDeep(v);
      }
    }
    return out as T;
  }
  return val;
}

function buildLightweightInvoiceSnapshot(snapshot?: Partial<BillingRecord>): Partial<BillingRecord> | undefined {
  if (!snapshot) return undefined;
  const {
    clientSignature: _cs,
    issuerSignature: _is,
    history: _h,
    ...rest
  } = snapshot as any;
  return stripUndefinedValuesDeep(rest) as Partial<BillingRecord>;
}

/**
 * Persists an invoice event in Firestore (`invoice_history` collection)
 * and appends it to the `billing_records` document's history array if applicable.
 */
export async function saveInvoiceHistoryEvent(
  entry: Omit<InvoiceHistoryEntry, 'id'>,
  options: { updateInvoiceDoc?: boolean } = { updateInvoiceDoc: true }
): Promise<string | null> {
  const nowIso = (entry.timestamp || new Date().toISOString()).slice(0, 64);
  const lightweightSnapshot = buildLightweightInvoiceSnapshot(entry.snapshot);
  const cleanEntry: Omit<InvoiceHistoryEntry, 'id'> = stripUndefinedValuesDeep({
    ...entry,
    invoiceId: String(entry.invoiceId || 'N/A').trim().slice(0, 150) || 'N/A',
    ...(entry.invoiceRef !== undefined ? { invoiceRef: String(entry.invoiceRef).slice(0, 150) } : {}),
    ...(entry.clientName !== undefined ? { clientName: String(entry.clientName).slice(0, 300) } : {}),
    ...(entry.clientId !== undefined ? { clientId: String(entry.clientId).slice(0, 150) } : {}),
    action: (String(entry.action || 'updated').trim().slice(0, 64) || 'updated') as InvoiceHistoryAction,
    ...(entry.actionTitle !== undefined ? { actionTitle: String(entry.actionTitle).slice(0, 300) } : {}),
    ...(entry.actionTitleAr !== undefined ? { actionTitleAr: String(entry.actionTitle).slice(0, 300) } : {}),
    ...(entry.details !== undefined ? { details: String(entry.details).slice(0, 5000) } : {}),
    ...(entry.detailsAr !== undefined ? { detailsAr: String(entry.detailsAr).slice(0, 5000) } : {}),
    ...(typeof entry.amountDue === 'number' && Number.isFinite(entry.amountDue) ? { amountDue: entry.amountDue } : {}),
    ...(typeof entry.amountPaid === 'number' && Number.isFinite(entry.amountPaid) ? { amountPaid: entry.amountPaid } : {}),
    ...(entry.paymentMethod !== undefined ? { paymentMethod: String(entry.paymentMethod).slice(0, 64) } : {}),
    ...(entry.performedBy !== undefined ? { performedBy: String(entry.performedBy).slice(0, 200) } : {}),
    timestamp: nowIso,
    ...(lightweightSnapshot ? { snapshot: lightweightSnapshot } : {}),
  });

  let createdId: string | null = null;

  try {
    // 1. Add to dedicated persistent audit collection `invoice_history`
    const historyCol = collection(db, 'invoice_history');
    const docRef = await addDoc(historyCol, cleanEntry);
    createdId = docRef.id;

    // 2. Optionally update the invoice document's `history` array directly
    if (options.updateInvoiceDoc && entry.invoiceId && !entry.invoiceId.startsWith('temp_')) {
      try {
        const invDocRef = doc(db, 'billing_records', entry.invoiceId);
        // Note: we store clean serialized history item on invoice without recursive nested snapshot
        const { snapshot: _omitSnap, ...compactHistoryItem } = cleanEntry;
        const currentHistory = Array.isArray(entry.snapshot?.history) ? entry.snapshot!.history! : [];
        const newHistoryList = [
          ...currentHistory,
          { ...compactHistoryItem, id: createdId }
        ].slice(-50); // Keep last 50 events on the invoice itself to stay lightweight

        await updateDoc(invDocRef, {
          history: newHistoryList,
          updatedAt: nowIso
        });
      } catch (patchErr) {
        // Non-fatal if billing_records doc was just deleted
        console.warn('Invoice doc history patch note:', patchErr);
      }
    }
  } catch (err) {
    console.warn('Firestore invoice_history save warning, falling back to local storage cache:', err);
  }

  // 3. Keep local storage fallback cache for instant reactivity & offline resilience
  try {
    const existingRaw = localStorage.getItem(LOCAL_STORAGE_HISTORY_KEY);
    const existingList: InvoiceHistoryEntry[] = existingRaw ? JSON.parse(existingRaw) : [];
    const itemWithId: InvoiceHistoryEntry = {
      ...cleanEntry,
      id: createdId || `local_${Date.now()}`
    };
    const updated = [itemWithId, ...existingList.filter(e => e.id !== itemWithId.id)].slice(0, 500);
    localStorage.setItem(LOCAL_STORAGE_HISTORY_KEY, JSON.stringify(updated));
  } catch (e) {
    // Ignore storage quota
  }

  return createdId;
}

/**
 * Log Invoice Creation
 */
export async function logInvoiceCreated(
  invoice: BillingRecord,
  performedBy: string = 'Accounting Team',
  extraNotes?: string
): Promise<void> {
  const invoiceRef = formatInvoiceRef(invoice);
  const isAdhoc = Boolean(invoice.isUnregisteredClient);

  await saveInvoiceHistoryEvent({
    invoiceId: invoice.id || `temp_${Date.now()}`,
    invoiceRef,
    clientName: invoice.clientName,
    clientId: invoice.clientId,
    isUnregisteredClient: isAdhoc,
    action: 'created',
    actionTitle: isAdhoc ? 'Ad-hoc Invoice Generated' : 'Contract Invoice Generated',
    actionTitleAr: isAdhoc ? 'إنشاء فاتورة عميل غير مسجل (مباشرة)' : 'إنشاء فاتورة دورية للعميل',
    details: `${isAdhoc ? 'Generated new ad-hoc invoice for unregistered client' : 'Created billing invoice'} for period ${invoice.billingPeriod}. Amount: AED ${invoice.amountDue.toLocaleString()} (${invoice.isTaxIncluded !== false ? 'Tax Included' : 'Tax Excluded'}).${extraNotes ? ` ${extraNotes}` : ''}`,
    detailsAr: `تم إنشاء الفاتورة لدورة ${invoice.billingPeriod} بقيمة ${invoice.amountDue.toLocaleString()} درهم (${invoice.isTaxIncluded !== false ? 'شاملة الضريبة' : 'غير خاضعة للضريبة'}).${extraNotes ? ` ${extraNotes}` : ''}`,
    amountDue: invoice.amountDue,
    amountPaid: invoice.amountPaid || 0,
    billingPeriod: invoice.billingPeriod,
    serviceName: invoice.serviceName,
    performedBy,
    timestamp: new Date().toISOString(),
    snapshot: invoice
  });
}

/**
 * Log Payment Recorded
 */
export async function logInvoicePayment(
  invoice: BillingRecord,
  amountPaid: number,
  method: string = 'cash',
  performedBy: string = 'Treasury / Cashier',
  notes?: string
): Promise<void> {
  const invoiceRef = formatInvoiceRef(invoice);
  const nowIso = new Date().toISOString();

  await saveInvoiceHistoryEvent({
    invoiceId: invoice.id || 'N/A',
    invoiceRef,
    clientName: invoice.clientName,
    clientId: invoice.clientId,
    isUnregisteredClient: invoice.isUnregisteredClient,
    action: 'payment_recorded',
    actionTitle: 'Payment Recorded & Settled',
    actionTitleAr: 'تسجيل وتحصيل دفعة مالية',
    details: `Collected AED ${amountPaid.toLocaleString()} via ${method.toUpperCase()}. Paid date: ${invoice.paidDate || nowIso.slice(0, 10)}.${notes ? ` Remarks: ${notes}` : ''}`,
    detailsAr: `تم استلام وتحصيل مبلغ ${amountPaid.toLocaleString()} درهم عبر (${method}). تاريخ السداد: ${invoice.paidDate || nowIso.slice(0, 10)}.${notes ? ` ملاحظات: ${notes}` : ''}`,
    amountDue: invoice.amountDue,
    amountPaid: (invoice.amountPaid || 0) + amountPaid,
    paymentMethod: method,
    billingPeriod: invoice.billingPeriod,
    serviceName: invoice.serviceName,
    performedBy,
    timestamp: nowIso,
    snapshot: invoice
  });
}

/**
 * Log Invoice Updated / Edited
 */
export async function logInvoiceUpdated(
  oldInvoice: BillingRecord,
  updatedFields: Partial<BillingRecord>,
  performedBy: string = 'Accounting Admin',
  reason?: string
): Promise<void> {
  const invoiceRef = formatInvoiceRef(oldInvoice);
  const changes: string[] = [];
  const changesAr: string[] = [];

  if (updatedFields.amountDue !== undefined && updatedFields.amountDue !== oldInvoice.amountDue) {
    changes.push(`Amount changed from AED ${oldInvoice.amountDue} to AED ${updatedFields.amountDue}`);
    changesAr.push(`تعديل المبلغ من ${oldInvoice.amountDue} إلى ${updatedFields.amountDue} درهم`);
  }
  if (updatedFields.dueDate && updatedFields.dueDate !== oldInvoice.dueDate) {
    changes.push(`Due date updated to ${updatedFields.dueDate}`);
    changesAr.push(`تحديث تاريخ الاستحقاق إلى ${updatedFields.dueDate}`);
  }
  if (updatedFields.status && updatedFields.status !== oldInvoice.status) {
    changes.push(`Status changed from ${oldInvoice.status} to ${updatedFields.status}`);
    changesAr.push(`تعديل الحالة من ${oldInvoice.status} إلى ${updatedFields.status}`);
  }
  if (updatedFields.serviceName && updatedFields.serviceName !== oldInvoice.serviceName) {
    changes.push(`Service updated: ${updatedFields.serviceName}`);
    changesAr.push(`تحديث بيان الخدمة: ${updatedFields.serviceName}`);
  }

  const changeText = changes.join(', ') || 'Invoice record details updated';
  const changeTextAr = changesAr.join(', ') || 'تم تحديث بيانات سجل الفاتورة';

  await saveInvoiceHistoryEvent({
    invoiceId: oldInvoice.id || 'N/A',
    invoiceRef,
    clientName: updatedFields.clientName || oldInvoice.clientName,
    clientId: updatedFields.clientId || oldInvoice.clientId,
    isUnregisteredClient: oldInvoice.isUnregisteredClient,
    action: 'updated',
    actionTitle: 'Invoice Details Modified',
    actionTitleAr: 'تعديل بيانات الفاتورة',
    details: `${changeText}.${reason ? ` Reason: ${reason}` : ''}`,
    detailsAr: `${changeTextAr}.${reason ? ` السبب: ${reason}` : ''}`,
    amountDue: updatedFields.amountDue ?? oldInvoice.amountDue,
    amountPaid: updatedFields.amountPaid ?? oldInvoice.amountPaid,
    billingPeriod: updatedFields.billingPeriod ?? oldInvoice.billingPeriod,
    serviceName: updatedFields.serviceName ?? oldInvoice.serviceName,
    performedBy,
    timestamp: new Date().toISOString(),
    snapshot: { ...oldInvoice, ...updatedFields }
  });
}

/**
 * Log Invoice Dispatched to Field Collector
 */
export async function logInvoiceDispatched(
  invoice: BillingRecord,
  collectorName: string,
  performedBy: string = 'Operations Dispatcher'
): Promise<void> {
  const invoiceRef = formatInvoiceRef(invoice);

  await saveInvoiceHistoryEvent({
    invoiceId: invoice.id || 'N/A',
    invoiceRef,
    clientName: invoice.clientName,
    clientId: invoice.clientId,
    isUnregisteredClient: invoice.isUnregisteredClient,
    action: 'dispatched',
    actionTitle: 'Dispatched for Field Collection',
    actionTitleAr: 'تسليم الفاتورة لمندوب التحصيل الميداني',
    details: `Handed over to representative ${collectorName} for on-site cash/cheque collection.`,
    detailsAr: `تم تسليم الفاتورة والمطالبة للمندوب (${collectorName}) للتحصيل الميداني واستلام القيمة.`,
    amountDue: invoice.amountDue,
    amountPaid: invoice.amountPaid || 0,
    billingPeriod: invoice.billingPeriod,
    serviceName: invoice.serviceName,
    performedBy: `${performedBy} → ${collectorName}`,
    timestamp: new Date().toISOString(),
    snapshot: invoice
  });
}

/**
 * Log Invoice Printed
 */
export async function logInvoicePrinted(
  invoice: BillingRecord,
  printMode: string = 'client_invoice',
  performedBy: string = 'System User'
): Promise<void> {
  const invoiceRef = formatInvoiceRef(invoice);
  const isPaidReceipt = printMode === 'collection_receipt' || printMode.includes('paid');

  await saveInvoiceHistoryEvent({
    invoiceId: invoice.id || 'N/A',
    invoiceRef,
    clientName: invoice.clientName,
    clientId: invoice.clientId,
    isUnregisteredClient: invoice.isUnregisteredClient,
    action: 'printed',
    actionTitle: isPaidReceipt ? 'Official PAID Receipt Printed' : 'Official Tax Invoice Printed',
    actionTitleAr: isPaidReceipt ? 'طباعة إيصال سداد رسمي معتمد' : 'طباعة الفاتورة الضريبية الرسمية',
    details: `Physical/PDF printout generated in ${printMode} mode.`,
    detailsAr: `تم استخراج وطباعة المستند في وضع (${printMode}).`,
    amountDue: invoice.amountDue,
    amountPaid: invoice.amountPaid,
    billingPeriod: invoice.billingPeriod,
    performedBy,
    timestamp: new Date().toISOString(),
    snapshot: invoice
  });
}

/**
 * Log Invoice Shared via WhatsApp / Web Share
 */
export async function logInvoiceShared(
  invoice: BillingRecord,
  channel: string = 'whatsapp',
  performedBy: string = 'System User'
): Promise<void> {
  const invoiceRef = formatInvoiceRef(invoice);

  await saveInvoiceHistoryEvent({
    invoiceId: invoice.id || 'N/A',
    invoiceRef,
    clientName: invoice.clientName,
    clientId: invoice.clientId,
    isUnregisteredClient: invoice.isUnregisteredClient,
    action: 'shared',
    actionTitle: 'Document Shared Digitally',
    actionTitleAr: 'مشاركة الفاتورة إلكترونياً',
    details: `Shared with client representative via ${channel.toUpperCase()}.`,
    detailsAr: `تمت مشاركة المستند مع العميل عبر (${channel}).`,
    amountDue: invoice.amountDue,
    billingPeriod: invoice.billingPeriod,
    performedBy,
    timestamp: new Date().toISOString(),
    snapshot: invoice
  });
}

/**
 * Log Invoice Deleted (History is preserved with full invoice snapshot!)
 */
export async function logInvoiceDeleted(
  invoice: BillingRecord,
  performedBy: string = 'Accounting Admin',
  reason?: string
): Promise<void> {
  const invoiceRef = formatInvoiceRef(invoice);

  await saveInvoiceHistoryEvent({
    invoiceId: invoice.id || 'N/A',
    invoiceRef,
    clientName: invoice.clientName,
    clientId: invoice.clientId,
    isUnregisteredClient: invoice.isUnregisteredClient,
    action: 'deleted',
    actionTitle: 'Invoice Cancelled / Removed',
    actionTitleAr: 'إلغاء أو حذف الفاتورة من السجلات النشطة',
    details: `Invoice permanently removed from active ledger. Sum was AED ${invoice.amountDue.toLocaleString()}.${reason ? ` Reason: ${reason}` : ''}`,
    detailsAr: `تم حذف الفاتورة من السجلات النشطة بقيمة ${invoice.amountDue.toLocaleString()} درهم.${reason ? ` السبب: ${reason}` : ''}`,
    amountDue: invoice.amountDue,
    amountPaid: invoice.amountPaid,
    billingPeriod: invoice.billingPeriod,
    performedBy,
    timestamp: new Date().toISOString(),
    snapshot: invoice
  }, { updateInvoiceDoc: false });
}

/**
 * Fetches all persistent invoice history entries from Firestore and local cache
 */
export async function fetchAllInvoiceHistory(): Promise<InvoiceHistoryEntry[]> {
  const results: InvoiceHistoryEntry[] = [];
  const seenIds = new Set<string>();

  // 1. Try fetching from Firestore
  try {
    const historyCol = collection(db, 'invoice_history');
    const q = query(historyCol, orderBy('timestamp', 'desc'), limit(300));
    const snap = await getDocs(q);
    snap.forEach(docSnap => {
      const data = docSnap.data() as Omit<InvoiceHistoryEntry, 'id'>;
      results.push({
        ...data,
        id: docSnap.id
      });
      seenIds.add(docSnap.id);
    });
  } catch (err) {
    console.warn('Could not query invoice_history directly from Firestore:', err);
  }

  // 2. Fallback / merge with local storage backup
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_HISTORY_KEY);
    if (raw) {
      const localList: InvoiceHistoryEntry[] = JSON.parse(raw);
      localList.forEach(item => {
        if (item.id && !seenIds.has(item.id)) {
          results.push(item);
          seenIds.add(item.id);
        }
      });
    }
  } catch (e) {
    // Ignore
  }

  // Sort descending by timestamp
  return results.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
}
