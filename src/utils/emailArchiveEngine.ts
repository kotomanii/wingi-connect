import type { BillingRecord, Client, ServiceLog } from '../types';
import { buildCertificatePdfBuffer, buildInvoicePdfBuffer } from './archivePdfGenerators';
import { getEffectiveServiceLogDate, isSavedAndLoggedVisit } from './serviceLogUtils';
import { formatInvoiceRef } from './invoiceUtils';

export interface EmailAttachmentPayload {
  filename: string;
  mimeType: string;
  data: Uint8Array;
  category: 'invoice_pdf' | 'certificate_pdf' | 'photo' | 'recovery_json';
  sourceRecordId?: string;
}

export interface EmailArchiveRecord {
  id?: string;
  recordId: string; // e.g. "inv_<id>" or "log_<id>" or "snap_<id>"
  recordType: 'invoice' | 'service_log' | 'full_snapshot';
  clientId?: string;
  clientName?: string;
  monthKey: string;
  stateHash: string;
  recipientEmail: string;
  transport: 'gmail_oauth' | 'smtp';
  messageId?: string;
  pdfCount?: number;
  imageCount?: number;
  archivedAt: string;
  archivedBy?: string;
}

export interface EmailArchiveSettings {
  recipientEmail: string;
  autoArchiveSmtpNewVisits: boolean;
  autoArchiveSmtpInvoices: boolean;
  lastFullSnapshotAt?: string;
  lastFullSnapshotBy?: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface ClientMonthBundle {
  groupKey: string; // `${clientKey}_${monthKey}`
  clientId: string;
  clientName: string;
  clientUniqueCode?: string;
  isUnregisteredGroup?: boolean;
  client: Client | null;
  monthKey: string; // YYYY-MM
  invoices: BillingRecord[];
  logs: ServiceLog[];
  totalBilledAed: number;
  imageCount: number;
  estimatedBytes: number;
  pendingInvoiceIds: string[];
  updatedInvoiceIds: string[];
  pendingLogIds: string[];
  syncStatus: 'archived' | 'needs_update' | 'partial' | 'pending';
  lastArchivedAt?: string;
}

const MONTH_NAME_MAP: Record<string, string> = {
  jan: '01', january: '01',
  feb: '02', february: '02',
  mar: '03', march: '03',
  apr: '04', april: '04',
  may: '05',
  jun: '06', june: '06',
  jul: '07', july: '07',
  aug: '08', august: '08',
  sep: '09', sept: '09', september: '09',
  oct: '10', october: '10',
  nov: '11', november: '11',
  dec: '12', december: '12',
};

export function normalizeMonthKeyFromString(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // 1. Direct YYYY-MM or YYYY-MM-DD
  const isoMatch = trimmed.match(/(\d{4})[-/](\d{1,2})/);
  if (isoMatch) {
    const year = isoMatch[1];
    const m = isoMatch[2].padStart(2, '0');
    if (Number(m) >= 1 && Number(m) <= 12) return `${year}-${m}`;
  }

  // 2. DD-MM-YYYY or MM/YYYY
  const dmyMatch = trimmed.match(/(\d{1,2})[-/](\d{4})/);
  if (dmyMatch) {
    const m = dmyMatch[1].padStart(2, '0');
    const year = dmyMatch[2];
    if (Number(m) >= 1 && Number(m) <= 12) return `${year}-${m}`;
  }

  // 3. "June 2026" or "2026 June"
  const lower = trimmed.toLowerCase();
  const yearMatch = lower.match(/(20\d{2}|19\d{2})/);
  if (yearMatch) {
    const year = yearMatch[1];
    for (const [name, num] of Object.entries(MONTH_NAME_MAP)) {
      const rx = new RegExp(`\\b${name}\\b`, 'i');
      if (rx.test(lower)) {
        return `${year}-${num}`;
      }
    }
  }

  return null;
}

export function resolveBillingMonthKey(record: BillingRecord): string {
  return (
    normalizeMonthKeyFromString(record.billingPeriod) ||
    normalizeMonthKeyFromString(record.invoiceDate) ||
    normalizeMonthKeyFromString(record.serviceDate) ||
    normalizeMonthKeyFromString(record.extraServiceDate) ||
    normalizeMonthKeyFromString(record.dueDate) ||
    normalizeMonthKeyFromString(record.paidDate) ||
    normalizeMonthKeyFromString(record.createdAt) ||
    new Date().toISOString().slice(0, 7)
  );
}

export function resolveServiceLogMonthKey(log: ServiceLog): string {
  const eff = getEffectiveServiceLogDate(log);
  return normalizeMonthKeyFromString(eff) || new Date().toISOString().slice(0, 7);
}

export function computeInvoiceStateHash(record: BillingRecord): string {
  return [
    record.status || 'unpaid',
    Number(record.amountDue) || 0,
    Number(record.amountPaid) || 0,
    record.paidDate || '',
    record.dueDate || '',
    record.billingPeriod || '',
    record.collectionMethod || '',
    record.collectionSettledAt || '',
    record.clientSignedAt || '',
    record.issuerSignedAt || '',
    record.paysVat === false ? '0' : '1',
  ].join('|');
}

export function computeServiceLogStateHash(log: ServiceLog): string {
  const imgCount = extractLogImageDescriptors(log).length;
  const eff = getEffectiveServiceLogDate(log);
  return [
    log.status || 'done',
    eff,
    imgCount,
    log.timeIn || '',
    log.timeOut || '',
    log.signedAt || '',
    log.updatedAt || '',
  ].join('|');
}

export interface RawImageDescriptor {
  dataUrl: string;
  mimeType: string;
  ext: string;
  label: 'Before' | 'After' | 'Issue';
  index: number;
}

export function extractLogImageDescriptors(log: ServiceLog): RawImageDescriptor[] {
  const seen = new Set<string>();
  const out: RawImageDescriptor[] = [];

  const pushUrls = (urls: (string | undefined)[], label: 'Before' | 'After' | 'Issue') => {
    let idx = 1;
    for (const raw of urls) {
      if (!raw || typeof raw !== 'string') continue;
      const trimmed = raw.trim();
      if (!trimmed.startsWith('data:image/')) continue;
      if (trimmed.length < 150) continue; // Skip 1x1 stub pixels
      // Deduplicate by exact prefix+length+tail hash so identical base64 pictures aren't attached twice
      const sig = `${trimmed.length}:${trimmed.slice(0, 64)}:${trimmed.slice(-48)}`;
      if (seen.has(sig)) continue;
      seen.add(sig);

      const mimeMatch = trimmed.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/i);
      const mimeType = mimeMatch ? mimeMatch[1].toLowerCase() : 'image/jpeg';
      const ext = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg';
      out.push({ dataUrl: trimmed, mimeType, ext, label, index: idx++ });
    }
  };

  pushUrls([...(log.beforeMedia || []), log.beforePicture], 'Before');
  pushUrls([...(log.afterMedia || []), log.afterPicture], 'After');
  pushUrls(log.damagePhotos || [], 'Issue');

  return out;
}

export function dataUrlToUint8Array(dataUrl: string): Uint8Array | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return null;
    const base64 = dataUrl.slice(commaIdx + 1).replace(/\s+/g, '');
    return base64ToUint8Array(base64);
  } catch (_) {
    return null;
  }
}

export function base64ToUint8Array(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function uint8ArrayToBase64Url(bytes: Uint8Array): string {
  return uint8ArrayToBase64(bytes)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export function sanitizeEmailHeader(val: string): string {
  return String(val || '').replace(/[\r\n\0]/g, ' ').trim();
}

function sanitizeFilename(raw: string): string {
  const cleaned = String(raw || 'file')
    .replace(/[\r\n\0"/\\:*?<>|]/g, '_')
    .replace(/\s+/g, '_')
    .trim();
  return cleaned || 'attachment';
}

export function encodeMimeSubject(subject: string): string {
  const clean = sanitizeEmailHeader(subject);
  if (/^[\x20-\x7E]*$/.test(clean)) {
    return clean;
  }
  const utf8 = new TextEncoder().encode(clean);
  return `=?UTF-8?B?${uint8ArrayToBase64(utf8)}?=`;
}

function estimateBase64DataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return 0;
  return Math.ceil(((dataUrl.length - commaIdx - 1) * 3) / 4);
}

/**
 * Aggregates all BillingRecords (invoices — priority) and completed ServiceLogs
 * into deduplicated (Client, YYYY-MM) bundles for display and sync tracking.
 */
export function buildClientMonthArchiveGroups(
  clients: Client[],
  serviceLogs: ServiceLog[],
  billingRecords: BillingRecord[],
  archiveRecords: EmailArchiveRecord[]
): ClientMonthBundle[] {
  const clientsById = new Map<string, Client>();
  const clientsByName = new Map<string, Client>();
  for (const c of clients) {
    if (c.id) clientsById.set(c.id, c);
    if (c.name) clientsByName.set(c.name.trim().toLowerCase(), c);
  }

  const archivedMap = new Map<string, EmailArchiveRecord>();
  for (const rec of archiveRecords) {
    if (rec.recordId) archivedMap.set(rec.recordId, rec);
  }

  const buckets = new Map<
    string,
    {
      clientId: string;
      clientName: string;
      clientUniqueCode?: string;
      isUnregisteredGroup?: boolean;
      client: Client | null;
      monthKey: string;
      invoices: BillingRecord[];
      logs: ServiceLog[];
    }
  >();

  const ensureBucket = (
    clientId: string,
    clientName: string,
    monthKey: string,
    client: Client | null,
    isUnregisteredGroup = false
  ) => {
    const key = `${clientId}__${monthKey}`;
    let b = buckets.get(key);
    if (!b) {
      b = {
        clientId,
        clientName,
        clientUniqueCode: client?.clientUniqueCode,
        isUnregisteredGroup,
        client,
        monthKey,
        invoices: [],
        logs: [],
      };
      buckets.set(key, b);
    }
    return b;
  };

  // 1. Group ALL completed service logs (done & saved)
  for (const log of serviceLogs) {
    if (!log.id || !isSavedAndLoggedVisit(log)) continue;
    const monthKey = resolveServiceLogMonthKey(log);
    const matchedClient =
      clientsById.get(log.clientId) ||
      clientsByName.get((log.clientName || '').trim().toLowerCase()) ||
      null;
    const cid = matchedClient?.id || log.clientId || 'unknown_client';
    const cname = matchedClient?.name || log.clientName || 'Client';
    ensureBucket(cid, cname, monthKey, matchedClient, !matchedClient).logs.push(log);
  }

  // 2. Group ALL billing invoices (contract invoices, extra service invoices, unregistered client invoices)
  for (const bill of billingRecords) {
    if (!bill.id) continue;
    const monthKey = resolveBillingMonthKey(bill);
    const matchedClient =
      (!bill.isUnregisteredClient && bill.clientId ? clientsById.get(bill.clientId) : undefined) ||
      (!bill.isUnregisteredClient && bill.clientName
        ? clientsByName.get(bill.clientName.trim().toLowerCase())
        : undefined) ||
      null;

    const cid = matchedClient?.id
      ? matchedClient.id
      : bill.isUnregisteredClient
      ? `unreg_${(bill.clientName || 'adhoc').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 32) || 'client'}`
      : bill.clientId || `unreg_${(bill.clientName || 'adhoc').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 32)}`;

    const cname = matchedClient?.name || bill.clientName || 'Unregistered / Ad-Hoc Client';
    ensureBucket(cid, cname, monthKey, matchedClient, !matchedClient).invoices.push(bill);
  }

  const bundles: ClientMonthBundle[] = [];

  for (const [groupKey, b] of buckets.entries()) {
    b.invoices.sort((a, c) => String(a.dueDate || a.createdAt || '').localeCompare(String(c.dueDate || c.createdAt || '')));
    b.logs.sort((a, c) => getEffectiveServiceLogDate(a).localeCompare(getEffectiveServiceLogDate(c)));

    const pendingInvoiceIds: string[] = [];
    const updatedInvoiceIds: string[] = [];
    const pendingLogIds: string[] = [];
    let latestArchivedAt = '';
    let totalBilledAed = 0;
    let imageCount = 0;
    let estimatedBytes = 0;

    for (const inv of b.invoices) {
      totalBilledAed += Number(inv.amountDue) || 0;
      estimatedBytes += 18 * 1024; // ~18KB average vector Invoice PDF
      const recId = `inv_${inv.id}`;
      const existing = archivedMap.get(recId);
      const currHash = computeInvoiceStateHash(inv);
      if (!existing) {
        pendingInvoiceIds.push(inv.id!);
      } else {
        if (existing.archivedAt > latestArchivedAt) latestArchivedAt = existing.archivedAt;
        if (existing.stateHash !== currHash) {
          updatedInvoiceIds.push(inv.id!);
        }
      }
    }

    for (const log of b.logs) {
      estimatedBytes += 16 * 1024; // ~16KB average vector Certificate PDF
      const imgs = extractLogImageDescriptors(log);
      imageCount += imgs.length;
      for (const img of imgs) {
        estimatedBytes += estimateBase64DataUrlBytes(img.dataUrl);
      }

      const recId = `log_${log.id}`;
      const existing = archivedMap.get(recId);
      const currHash = computeServiceLogStateHash(log);
      if (!existing || existing.stateHash !== currHash) {
        pendingLogIds.push(log.id!);
      } else if (existing.archivedAt > latestArchivedAt) {
        latestArchivedAt = existing.archivedAt;
      }
    }

    estimatedBytes += 8 * 1024; // recovery JSON manifest estimate

    const totalItems = b.invoices.length + b.logs.length;
    const needsSyncCount = pendingInvoiceIds.length + updatedInvoiceIds.length + pendingLogIds.length;

    let syncStatus: ClientMonthBundle['syncStatus'] = 'archived';
    if (updatedInvoiceIds.length > 0 && pendingInvoiceIds.length === 0 && pendingLogIds.length === 0) {
      syncStatus = 'needs_update';
    } else if (needsSyncCount === totalItems) {
      syncStatus = 'pending';
    } else if (needsSyncCount > 0) {
      syncStatus = updatedInvoiceIds.length > 0 ? 'needs_update' : 'partial';
    }

    bundles.push({
      groupKey,
      clientId: b.clientId,
      clientName: b.clientName,
      clientUniqueCode: b.clientUniqueCode,
      isUnregisteredGroup: b.isUnregisteredGroup,
      client: b.client,
      monthKey: b.monthKey,
      invoices: b.invoices,
      logs: b.logs,
      totalBilledAed: Math.round(totalBilledAed * 100) / 100,
      imageCount,
      estimatedBytes,
      pendingInvoiceIds,
      updatedInvoiceIds,
      pendingLogIds,
      syncStatus,
      lastArchivedAt: latestArchivedAt || undefined,
    });
  }

  // Sort newest month first, then pending/needs_update before archived, then client name
  bundles.sort((a, c) => {
    const mCmp = c.monthKey.localeCompare(a.monthKey);
    if (mCmp !== 0) return mCmp;
    const rank = (s: ClientMonthBundle['syncStatus']) =>
      s === 'needs_update' ? 0 : s === 'pending' ? 1 : s === 'partial' ? 2 : 3;
    const rCmp = rank(a.syncStatus) - rank(c.syncStatus);
    if (rCmp !== 0) return rCmp;
    return a.clientName.localeCompare(c.clientName);
  });

  return bundles;
}

/**
 * Generates all PDFs (Invoices + Compliance Certificates), JPG/PNG images,
 * and structured JSON recovery manifest for a Client+Month bundle.
 */
export function buildAttachmentsForBundle(
  bundle: ClientMonthBundle,
  options?: { onlyUnsynced?: boolean }
): {
  attachments: EmailAttachmentPayload[];
  recoveryJsonFilename: string;
  invoiceCount: number;
  certificateCount: number;
  imageCount: number;
} {
  const onlyUnsynced = Boolean(options?.onlyUnsynced);
  const targetInvoices = onlyUnsynced
    ? bundle.invoices.filter(
        (inv) =>
          inv.id &&
          (bundle.pendingInvoiceIds.includes(inv.id) || bundle.updatedInvoiceIds.includes(inv.id))
      )
    : bundle.invoices;

  const targetLogs = onlyUnsynced
    ? bundle.logs.filter((log) => log.id && bundle.pendingLogIds.includes(log.id))
    : bundle.logs;

  const attachments: EmailAttachmentPayload[] = [];

  // 1. Recovery Manifest JSON (always first — enables restoring exact structured DB records if cloud is lost)
  const safeSlug = sanitizeFilename(bundle.clientName).slice(0, 36);
  const recoveryJsonFilename = `wingi_recovery_${safeSlug}_${bundle.monthKey}.json`;
  const manifestObj = {
    schemaVersion: 'wingi-month-manifest-v1',
    exportedAt: new Date().toISOString(),
    monthKey: bundle.monthKey,
    clientId: bundle.clientId,
    clientName: bundle.clientName,
    collections: {
      clients: bundle.client ? [bundle.client] : [],
      billing_records: bundle.invoices,
      service_logs: bundle.logs,
    },
  };
  const jsonBytes = new TextEncoder().encode(JSON.stringify(manifestObj, null, 2));
  attachments.push({
    filename: recoveryJsonFilename,
    mimeType: 'application/json',
    data: jsonBytes,
    category: 'recovery_json',
  });

  // 2. Invoice PDFs (TOP PRIORITY)
  let invoiceCount = 0;
  for (const inv of targetInvoices) {
    const { uint8, filename } = buildInvoicePdfBuffer(inv, bundle.client);
    attachments.push({
      filename: sanitizeFilename(filename),
      mimeType: 'application/pdf',
      data: uint8,
      category: 'invoice_pdf',
      sourceRecordId: inv.id ? `inv_${inv.id}` : undefined,
    });
    invoiceCount++;
  }

  // 3. Compliance Certificate PDFs paired with each visit's service photos
  let certificateCount = 0;
  let imageCount = 0;
  for (const log of targetLogs) {
    const { uint8, filename } = buildCertificatePdfBuffer(log, bundle.client);
    attachments.push({
      filename: sanitizeFilename(filename),
      mimeType: 'application/pdf',
      data: uint8,
      category: 'certificate_pdf',
      sourceRecordId: log.id ? `log_${log.id}` : undefined,
    });
    certificateCount++;

    const effDate = getEffectiveServiceLogDate(log);
    const imgDescriptors = extractLogImageDescriptors(log);
    for (const desc of imgDescriptors) {
      const bytes = dataUrlToUint8Array(desc.dataUrl);
      if (!bytes || bytes.length === 0) continue;
      const numStr = String(desc.index).padStart(2, '0');
      const photoName = sanitizeFilename(
        `${effDate}_${safeSlug}_${desc.label}_${numStr}.${desc.ext}`
      );
      attachments.push({
        filename: photoName,
        mimeType: desc.mimeType,
        data: bytes,
        category: 'photo',
        sourceRecordId: log.id ? `log_${log.id}` : undefined,
      });
      imageCount++;
    }
  }

  return {
    attachments,
    recoveryJsonFilename,
    invoiceCount,
    certificateCount,
    imageCount,
  };
}

// ~5.5 MB binary payload cap (~7.5 MB base64 MIME, fast and reliable over Gmail JSON API)
export const SAFE_BINARY_PART_BYTES = 5.5 * 1024 * 1024;

export function splitAttachmentsIntoEmailParts(
  attachments: EmailAttachmentPayload[],
  maxBytes = SAFE_BINARY_PART_BYTES
): EmailAttachmentPayload[][] {
  if (attachments.length === 0) return [];

  const parts: EmailAttachmentPayload[][] = [];
  let current: EmailAttachmentPayload[] = [];
  let currentBytes = 0;

  for (const att of attachments) {
    const attSize = att.data.byteLength;
    if (current.length > 0 && currentBytes + attSize > maxBytes) {
      parts.push(current);
      current = [];
      currentBytes = 0;
    }
    current.push(att);
    currentBytes += attSize;
  }

  if (current.length > 0) {
    parts.push(current);
  }

  return parts;
}

function wrapBase6476(b64: string): string {
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += 76) {
    lines.push(b64.slice(i, i + 76));
  }
  return lines.join('\r\n');
}

/**
 * Builds an RFC 2822 multipart/mixed MIME message with headers sanitized against CRLF injection.
 */
export function buildRfc2822MultipartMime(params: {
  to: string;
  from?: string;
  subject: string;
  htmlBody: string;
  attachments: EmailAttachmentPayload[];
}): Uint8Array {
  const boundary = `----=_WingiArchive_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const toSafe = sanitizeEmailHeader(params.to);
  const fromSafe = params.from ? sanitizeEmailHeader(params.from) : 'me';
  const subjectEncoded = encodeMimeSubject(params.subject);

  const chunks: string[] = [
    `To: ${toSafe}\r\n`,
    ...(params.from ? [`From: ${fromSafe}\r\n`] : []),
    `Subject: ${subjectEncoded}\r\n`,
    `MIME-Version: 1.0\r\n`,
    `Content-Type: multipart/mixed; boundary="${boundary}"\r\n\r\n`,
    `--${boundary}\r\n`,
    `Content-Type: text/html; charset="UTF-8"\r\n`,
    `Content-Transfer-Encoding: base64\r\n\r\n`,
    `${wrapBase6476(uint8ArrayToBase64(new TextEncoder().encode(params.htmlBody)))}\r\n\r\n`,
  ];

  for (const att of params.attachments) {
    const safeName = sanitizeFilename(att.filename);
    const mime = sanitizeEmailHeader(att.mimeType || 'application/octet-stream');
    const b64 = wrapBase6476(uint8ArrayToBase64(att.data));
    chunks.push(
      `--${boundary}\r\n`,
      `Content-Type: ${mime}; name="${safeName}"\r\n`,
      `Content-Disposition: attachment; filename="${safeName}"\r\n`,
      `Content-Transfer-Encoding: base64\r\n\r\n`,
      `${b64}\r\n\r\n`
    );
  }

  chunks.push(`--${boundary}--\r\n`);
  return new TextEncoder().encode(chunks.join(''));
}

export function buildArchiveEmailHtml(params: {
  clientName: string;
  clientUniqueCode?: string;
  monthKey: string;
  partNumber: number;
  totalParts: number;
  invoices: BillingRecord[];
  logs: ServiceLog[];
  partAttachments: EmailAttachmentPayload[];
}): string {
  const partBadge = params.totalParts > 1 ? ` (Part ${params.partNumber} of ${params.totalParts})` : '';
  const invRows = params.invoices
    .map(
      (inv) =>
        `<tr>
          <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;font-family:monospace;">WNG-${formatInvoiceRef(inv)}</td>
          <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;">${inv.billingPeriod || params.monthKey}</td>
          <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;font-weight:bold;">AED ${(Number(inv.amountDue) || 0).toFixed(2)}</td>
          <td style="padding:6px 10px;border-bottom:1px solid #e2e8f0;text-transform:uppercase;font-weight:bold;color:${inv.status === 'paid' ? '#16a34a' : inv.status === 'late' ? '#dc2626' : '#d97706'};">${inv.status}</td>
        </tr>`
    )
    .join('');

  const visitRows = params.logs
    .map(
      (log) =>
        `<li style="margin-bottom:4px;"><strong>${getEffectiveServiceLogDate(log)}</strong> (${log.timeIn || '09:00'}–${log.timeOut || '09:45'}) — ${log.isSigned ? `Signed by ${log.clientSigneeName || 'Client'}` : 'Completed Log'}</li>`
    )
    .join('');

  return `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:680px;margin:0 auto;color:#0f172a;background:#ffffff;border:1px solid #cbd5e1;border-radius:10px;overflow:hidden;">
      <div style="background:#0f172a;color:#ffffff;padding:18px 22px;">
        <div style="font-size:11px;letter-spacing:1.2px;text-transform:uppercase;color:#38bdf8;font-weight:bold;">Wingi Connect Permanent Vault Archive${partBadge}</div>
        <h2 style="margin:6px 0 2px 0;font-size:19px;">${params.clientName}${params.clientUniqueCode ? ` (#${params.clientUniqueCode})` : ''}</h2>
        <div style="font-size:13px;color:#cbd5e1;">Archive Period: <strong>${params.monthKey}</strong> &bull; Attachments in this email: <strong>${params.partAttachments.length}</strong></div>
      </div>
      <div style="padding:18px 22px;">
        ${
          params.invoices.length > 0
            ? `<h3 style="margin:0 0 8px 0;font-size:14px;color:#0f172a;">Tax Invoices Included (${params.invoices.length})</h3>
               <table style="width:100%;border-collapse:collapse;font-size:12px;margin-bottom:16px;border:1px solid #e2e8f0;">
                 <thead>
                   <tr style="background:#f8fafc;text-align:left;">
                     <th style="padding:6px 10px;border-bottom:1px solid #cbd5e1;">Invoice Ref</th>
                     <th style="padding:6px 10px;border-bottom:1px solid #cbd5e1;">Period</th>
                     <th style="padding:6px 10px;border-bottom:1px solid #cbd5e1;">Amount</th>
                     <th style="padding:6px 10px;border-bottom:1px solid #cbd5e1;">Status</th>
                   </tr>
                 </thead>
                 <tbody>${invRows}</tbody>
               </table>`
            : ''
        }
        ${
          params.logs.length > 0
            ? `<h3 style="margin:0 0 8px 0;font-size:14px;color:#0f172a;">Compliance Visits & Photos (${params.logs.length} visits)</h3>
               <ul style="font-size:12px;padding-left:18px;margin:0 0 16px 0;color:#334155;">${visitRows}</ul>`
            : ''
        }
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px 14px;font-size:11.5px;color:#475569;">
          <strong>Disaster Recovery Included:</strong> Attached <code>.json</code> manifest allows rebuilding these client, invoice, and visit records directly inside Wingi Admin Recovery if cloud data is ever lost.
        </div>
      </div>
    </div>
  `;
}

/**
 * Dispatches RFC 2822 MIME message via Google Gmail API.
 * Prefers the CORS-reliable JSON endpoint (`messages/send`) for standard MIME payloads (<= 8.5 MB),
 * falling back to `uploadType=media` with a Blob body only when a single attachment exceeds that threshold.
 */
export async function sendMimeViaGmailApi(params: {
  accessToken: string;
  rawMimeBytes: Uint8Array;
}): Promise<{ id: string; threadId?: string }> {
  const useJsonEndpoint = params.rawMimeBytes.byteLength <= 8.5 * 1024 * 1024;

  const res = useJsonEndpoint
    ? await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${params.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          raw: uint8ArrayToBase64Url(params.rawMimeBytes),
        }),
      })
    : await fetch(
        'https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${params.accessToken}`,
            'Content-Type': 'message/rfc822',
          },
          body: new Blob([params.rawMimeBytes.buffer.slice(params.rawMimeBytes.byteOffset, params.rawMimeBytes.byteOffset + params.rawMimeBytes.byteLength) as ArrayBuffer], {
            type: 'message/rfc822',
          }),
        }
      );

  if (!res.ok) {
    let errDetail = `${res.status} ${res.statusText}`;
    try {
      const json = await res.json();
      errDetail = json?.error?.message || JSON.stringify(json);
    } catch (_) {}
    throw new Error(`Gmail API error (${res.status}): ${errDetail}`);
  }

  return (await res.json()) as { id: string; threadId?: string };
}
