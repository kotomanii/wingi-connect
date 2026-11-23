import React from 'react';
import { createRoot } from 'react-dom/client';
import type { BillingRecord, Client, ServiceLog } from '../types';
import OfficialInvoiceSheet from '../components/OfficialInvoiceSheet';
import OfficialComplianceCertificateSheet from '../components/OfficialComplianceCertificateSheet';
import { generateElementPdfBlob } from './pdfGenerator';
import { buildCertificatePdfBuffer, buildInvoicePdfBuffer } from './archivePdfGenerators';
import {
  ClientMonthBundle,
  dataUrlToUint8Array,
  EmailAttachmentPayload,
  extractLogImageDescriptors,
} from './emailArchiveEngine';
import { mergePreserveMediaLogs } from './portalFastStorage';
import { getEffectiveServiceLogDate } from './serviceLogUtils';
import { formatInvoiceRef } from './invoiceUtils';
import { resolveMediaTrapInfo } from './trapUtils';

const WINGI_LOGO_ASSET_PATHS = [
  '/assets/aistudio/regenerated_image_1784377830483-removebg-preview_6ac093be.png',
  '/pwa-192x192.png',
];

let cachedLogoDataUrl: string | undefined;
let cachedLogoPromise: Promise<string | undefined> | null = null;
let renderQueue: Promise<any> = Promise.resolve();

function sanitizeFilename(raw: string): string {
  const cleaned = String(raw || 'file')
    .replace(/[\r\n\0"/\\:*?<>|]/g, '_')
    .replace(/\s+/g, '_')
    .trim();
  return cleaned || 'attachment';
}

function preloadWingiLogoDataUrl(): Promise<string | undefined> {
  if (typeof window === 'undefined') return Promise.resolve(undefined);
  if (cachedLogoDataUrl) return Promise.resolve(cachedLogoDataUrl);
  if (!cachedLogoPromise) {
    cachedLogoPromise = (async () => {
      for (const path of WINGI_LOGO_ASSET_PATHS) {
        try {
          const res = await fetch(path, { cache: 'force-cache' });
          if (!res.ok) continue;
          const contentType = (res.headers.get('content-type') || '').toLowerCase();
          if (contentType && !contentType.startsWith('image/')) continue;
          const blob = await res.blob();
          const dataUrl = await new Promise<string | undefined>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : undefined);
            reader.onerror = () => resolve(undefined);
            reader.readAsDataURL(blob);
          });
          if (dataUrl && dataUrl.startsWith('data:image/')) {
            cachedLogoDataUrl = dataUrl;
            return dataUrl;
          }
        } catch (_) {}
      }
      cachedLogoPromise = null;
      return undefined;
    })();
  }
  return cachedLogoPromise;
}

async function waitForImagesAndFrames(container: HTMLElement): Promise<void> {
  // Wait for React 19 concurrent commit to populate DOM & lay out height
  const deadline = Date.now() + 2500;
  while (Date.now() < deadline) {
    if (container.firstElementChild && container.scrollHeight > 120) {
      break;
    }
    await new Promise((r) => setTimeout(r, 40));
  }

  // Wait for webfonts if supported
  try {
    if (document.fonts && document.fonts.ready) {
      await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]);
    }
  } catch (_) {}

  const imgs = Array.from(container.querySelectorAll('img'));
  await Promise.all(
    imgs.map(async (img) => {
      if (!img.complete || img.naturalWidth === 0) {
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, 4000);
          img.onload = () => {
            clearTimeout(t);
            resolve();
          };
          img.onerror = () => {
            clearTimeout(t);
            resolve();
          };
        });
      }
      if (typeof img.decode === 'function') {
        try {
          await img.decode();
        } catch (_) {}
      }
    })
  );

  // Double animation frame for stable layout measurements
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}

function enqueueRenderTask<T>(task: () => Promise<T>): Promise<T> {
  const next = renderQueue.catch(() => {}).then(task);
  renderQueue = next;
  return next;
}

async function renderReactElementToPdfBytes(
  element: React.ReactElement,
  filename: string,
  maxPages: number
): Promise<Uint8Array | null> {
  if (typeof document === 'undefined') return null;

  return enqueueRenderTask(async () => {
    const wrapper = document.createElement('div');
    wrapper.id = `wingi-exact-pdf-host-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    wrapper.style.position = 'fixed';
    wrapper.style.left = '0';
    wrapper.style.top = '0';
    wrapper.style.width = '820px';
    wrapper.style.backgroundColor = '#ffffff';
    wrapper.style.color = '#0f172a';
    wrapper.style.padding = '28px';
    wrapper.style.boxSizing = 'border-box';
    wrapper.style.zIndex = '-9999';
    wrapper.style.pointerEvents = 'none';
    document.body.appendChild(wrapper);

    const root = createRoot(wrapper);
    try {
      root.render(element);
      await waitForImagesAndFrames(wrapper);

      const res = await generateElementPdfBlob(wrapper, filename, {
        maxPages,
        scale: 1.75,
      });
      if (!res?.blob) return null;

      try {
        URL.revokeObjectURL(res.blobUrl);
      } catch (_) {}

      const buf = await res.blob.arrayBuffer();
      return new Uint8Array(buf);
    } finally {
      try {
        root.unmount();
      } catch (_) {}
      try {
        wrapper.remove();
      } catch (_) {}
    }
  });
}

/**
 * Renders an invoice into a PDF matching #invoice-print-area pixel-for-pixel.
 */
export async function renderExactInvoicePdfBytes(
  record: BillingRecord,
  client?: Client | null
): Promise<{ uint8: Uint8Array; filename: string }> {
  const invRef = formatInvoiceRef(record);
  const statusUpper = String(record.status || 'unpaid').toUpperCase();
  const safeClient = sanitizeFilename(record.clientName || client?.name || 'Client').slice(0, 48);
  const filename = sanitizeFilename(`Invoice_WNG-${invRef}_${safeClient}_${statusUpper}.pdf`);

  const logoDataUrl = await preloadWingiLogoDataUrl();
  try {
    const bytes = await renderReactElementToPdfBytes(
      React.createElement(OfficialInvoiceSheet, {
        record,
        matchedClient: client || null,
        viewMode: 'client',
        lang: 'en',
        logoDataUrl,
        isExport: true,
      }),
      filename,
      3
    );
    if (bytes && bytes.byteLength > 0) {
      return { uint8: bytes, filename };
    }
  } catch (err) {
    console.warn('[ExactPdfRenderer] DOM invoice render failed, using vector fallback:', err);
  }

  return buildInvoicePdfBuffer(record, client, logoDataUrl);
}

/**
 * Renders a Compliance Certificate into a PDF matching #certificate-print-area pixel-for-pixel,
 * including embedded Before/After/Issue photos, trap badges, client details, and signatures.
 */
export async function renderExactCertificatePdfBytes(
  log: ServiceLog,
  client?: Client | null
): Promise<{ uint8: Uint8Array; filename: string }> {
  const effDate = getEffectiveServiceLogDate(log);
  const logShort = sanitizeFilename((log.id || 'LOG').slice(-6).toUpperCase());
  const safeClient = sanitizeFilename(client?.name || log.clientName || 'Client').slice(0, 48);
  const filename = sanitizeFilename(`Certificate_${effDate}_${safeClient}_${logShort}.pdf`);

  const logoDataUrl = await preloadWingiLogoDataUrl();
  try {
    const bytes = await renderReactElementToPdfBytes(
      React.createElement(OfficialComplianceCertificateSheet, {
        log,
        client: client || null,
        lang: 'en',
        logoDataUrl,
        isExport: true,
      }),
      filename,
      8
    );
    if (bytes && bytes.byteLength > 0) {
      return { uint8: bytes, filename };
    }
  } catch (err) {
    console.warn('[ExactPdfRenderer] DOM certificate render failed, using vector fallback:', err);
  }

  return buildCertificatePdfBuffer(log, client, logoDataUrl);
}

/**
 * Async pixel-exact counterpart to buildAttachmentsForBundle:
 * - Hydrates any missing full-res photos/signatures from IndexedDB fast storage.
 * - Generates pixel-identical Invoices and Compliance Certificates matching the in-app views.
 * - Attaches every real full-res Before/After/Issue photograph with trap labels when applicable.
 */
export async function buildExactAttachmentsForBundle(
  bundle: ClientMonthBundle,
  options?: {
    onlyUnsynced?: boolean;
    onProgress?: (detail: string) => void;
  }
): Promise<{
  attachments: EmailAttachmentPayload[];
  recoveryJsonFilename: string;
  invoiceCount: number;
  certificateCount: number;
  imageCount: number;
}> {
  const onlyUnsynced = Boolean(options?.onlyUnsynced);

  // Hydrate logs from IndexedDB so full-resolution photos and signatures are guaranteed even after fallback
  const hydratedAllLogs = await mergePreserveMediaLogs(bundle.logs);

  const targetInvoices = onlyUnsynced
    ? bundle.invoices.filter(
        (inv) =>
          inv.id &&
          (bundle.pendingInvoiceIds.includes(inv.id) || bundle.updatedInvoiceIds.includes(inv.id))
      )
    : bundle.invoices;

  const targetLogIds = new Set(bundle.pendingLogIds);
  const targetLogs = onlyUnsynced
    ? hydratedAllLogs.filter((log) => log.id && targetLogIds.has(log.id))
    : hydratedAllLogs;

  const attachments: EmailAttachmentPayload[] = [];

  // 1. Recovery Manifest JSON (with hydrated full-res logs)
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
      service_logs: hydratedAllLogs,
    },
  };
  const jsonBytes = new TextEncoder().encode(JSON.stringify(manifestObj, null, 2));
  attachments.push({
    filename: recoveryJsonFilename,
    mimeType: 'application/json',
    data: jsonBytes,
    category: 'recovery_json',
  });

  // 2. Pixel-Exact Invoice PDFs
  let invoiceCount = 0;
  for (let i = 0; i < targetInvoices.length; i++) {
    const inv = targetInvoices[i];
    options?.onProgress?.(
      `${bundle.clientName} (${bundle.monthKey}) — Rendering exact Invoice ${i + 1}/${targetInvoices.length}`
    );
    const { uint8, filename } = await renderExactInvoicePdfBytes(inv, bundle.client);
    attachments.push({
      filename: sanitizeFilename(filename),
      mimeType: 'application/pdf',
      data: uint8,
      category: 'invoice_pdf',
      sourceRecordId: inv.id ? `inv_${inv.id}` : undefined,
    });
    invoiceCount++;
  }

  // 3. Pixel-Exact Compliance Certificate PDFs + High-Res Service Photos
  let certificateCount = 0;
  let imageCount = 0;
  for (let i = 0; i < targetLogs.length; i++) {
    const log = targetLogs[i];
    const effDate = getEffectiveServiceLogDate(log);
    options?.onProgress?.(
      `${bundle.clientName} (${bundle.monthKey}) — Rendering exact Certificate ${i + 1}/${targetLogs.length} (${effDate})`
    );

    const { uint8, filename } = await renderExactCertificatePdfBytes(log, bundle.client);
    attachments.push({
      filename: sanitizeFilename(filename),
      mimeType: 'application/pdf',
      data: uint8,
      category: 'certificate_pdf',
      sourceRecordId: log.id ? `log_${log.id}` : undefined,
    });
    certificateCount++;

    const imgDescriptors = extractLogImageDescriptors(log);
    for (const desc of imgDescriptors) {
      const bytes = dataUrlToUint8Array(desc.dataUrl);
      if (!bytes || bytes.length === 0) continue;
      const trapType =
        desc.label === 'Before' ? 'before' : desc.label === 'After' ? 'after' : 'damage';
      const trapInfo = resolveMediaTrapInfo(log, trapType, desc.dataUrl, desc.index - 1);
      const trapTag = trapInfo.trapNumber ? `_Trap${trapInfo.trapNumber}` : '';
      const numStr = String(desc.index).padStart(2, '0');
      const photoName = sanitizeFilename(
        `${effDate}_${safeSlug}${trapTag}_${desc.label}_${numStr}.${desc.ext}`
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
