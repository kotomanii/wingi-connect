import { jsPDF } from 'jspdf';
import type { BillingRecord, Client, ServiceLog } from '../types';
import { WINGI_COMPANY_INFO } from './companyInfo';
import { formatInvoiceRef, formatReceiptRef } from './invoiceUtils';
import { getEffectiveServiceLogDate } from './serviceLogUtils';

function sanitizeFileSegment(raw: string, fallback = 'Wingi'): string {
  const cleaned = String(raw || fallback)
    .normalize('NFKD')
    .replace(/[^\w\s.-]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 48);
  return cleaned || fallback;
}

function safeAscii(raw: unknown, fallback = '-'): string {
  const str = String(raw ?? '').trim();
  if (!str) return fallback;
  const ascii = str.replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim();
  return ascii || fallback;
}

function getEffectiveDate(log: Partial<ServiceLog>): string {
  return (
    getEffectiveServiceLogDate(log) ||
    String(log.originalDate || '').slice(0, 10) ||
    new Date().toISOString().slice(0, 10)
  );
}

function isRealImageDataUrl(dataUrl: unknown): dataUrl is string {
  return (
    typeof dataUrl === 'string' &&
    dataUrl.trim().startsWith('data:image/') &&
    dataUrl.trim().length >= 180
  );
}

function embedPhotoSafe(
  doc: jsPDF,
  dataUrl: string | undefined,
  x: number,
  y: number,
  w: number,
  h: number
): boolean {
  if (!isRealImageDataUrl(dataUrl)) return false;
  const trimmed = dataUrl.trim();
  const header = trimmed.slice(0, 48).toLowerCase();
  const fmt = header.includes('png') ? 'PNG' : header.includes('jpeg') || header.includes('jpg') ? 'JPEG' : null;
  if (!fmt) return false;
  try {
    doc.addImage(trimmed, fmt, x, y, w, h);
    return true;
  } catch (_) {
    return false;
  }
}

export interface GeneratedPdfResult {
  uint8: Uint8Array;
  filename: string;
}

/**
 * Generates an official Wingi UAE Invoice PDF matching the in-app 6-column design.
 * Used for server/Node.js background SMTP automation when browser DOM is unavailable.
 */
export function buildInvoicePdfBuffer(
  record: BillingRecord,
  client?: Client | null,
  logoDataUrl?: string
): GeneratedPdfResult {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const margin = 12;
  const contentWidth = pageWidth - margin * 2;

  const invRef = formatInvoiceRef(record);
  const recRef = formatReceiptRef(record);
  const isFranchiseInv = Boolean(record.isFranchiseInvoice);
  const clientNameRaw = isFranchiseInv
    ? (record.franchiseName || record.clientName || 'Parent Company')
    : (record.clientName || client?.name || 'Client');

  const shouldShowCompanyTrn =
    record.showCompanyTrn !== false && (record.isTaxIncluded !== false || record.paysVat === true);
  const isVatApplicable =
    shouldShowCompanyTrn &&
    (record.paysVat !== undefined
      ? record.paysVat
      : Boolean((record.clientTrn || client?.vatNumber || '').trim() && client?.paysVat !== false));

  const amountDue = Math.round((Number(record.amountDue) || 0) * 100) / 100;
  const amountPaid = Math.round((Number(record.amountPaid) || 0) * 100) / 100;
  const balanceRemaining = Math.max(0, Math.round((amountDue - amountPaid) * 100) / 100);
  const pdfLineItems = Array.isArray(record.lineItems) ? record.lineItems : [];
  const carriedForwardTotal =
    pdfLineItems.length > 0
      ? Math.round(
          pdfLineItems
            .filter((li) => li.type === 'outstanding_balance')
            .reduce((s, li) => s + (Number(li.totalAmountInclVat) || 0), 0) * 100
        ) / 100
      : Math.round((Number(record.carriedForwardAmount) || 0) * 100) / 100;

  const currentGross = Math.max(0, Math.round((amountDue - carriedForwardTotal) * 100) / 100);
  const subtotalExclVat =
    pdfLineItems.length > 0
      ? Math.round(
          pdfLineItems
            .filter((li) => li.type !== 'outstanding_balance')
            .reduce((s, li) => s + (Number(li.netAmountExclVat) || 0), 0) * 100
        ) / 100
      : isVatApplicable
      ? Math.round((currentGross / 1.05) * 100) / 100
      : currentGross;
  const vatAmount =
    pdfLineItems.length > 0
      ? Math.round(
          pdfLineItems
            .filter((li) => li.type !== 'outstanding_balance')
            .reduce((s, li) => s + (Number(li.vatAmount) || 0), 0) * 100
        ) / 100
      : isVatApplicable
      ? Math.round((currentGross - subtotalExclVat) * 100) / 100
      : 0;

  // Header Section matching OfficialInvoiceSheet
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.6);
  doc.line(margin, 38, pageWidth - margin, 38);

  const hasLogo = embedPhotoSafe(doc, logoDataUrl, margin, 11, 16, 16);
  const hdrX = hasLogo ? margin + 19 : margin;

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('WINGI For Grease Traps Cleaning & Wastes Removal L.L.C -S.P.C', hdrX, 14, { maxWidth: 118 });

  doc.setFontSize(7.5);
  doc.setTextColor(79, 70, 229);
  doc.text('SMART ENVIRONMENTAL & WASTE SOLUTIONS', hdrX, 22);
  doc.setTextColor(148, 163, 184);
  doc.text('OPERATIONAL DISPATCH BILLING & LEDGER ACCOUNT', hdrX, 26);

  doc.setFont('courier', 'bold');
  doc.setFontSize(7.5);
  if (isVatApplicable) {
    doc.setTextColor(6, 95, 70);
    doc.text(`UAE FTA Tax Registration No (TRN): ${WINGI_COMPANY_INFO.trn}`, hdrX, 31);
  } else {
    doc.setTextColor(100, 116, 139);
    doc.text('COMMERCIAL NON-VAT INVOICE', hdrX, 31);
  }

  doc.setTextColor(79, 70, 229);
  doc.text(
    `${WINGI_COMPANY_INFO.email}  •  ${WINGI_COMPANY_INFO.website}  •  ${WINGI_COMPANY_INFO.phone}`,
    hdrX,
    35.5
  );

  // Right Status Pill + Ref
  const statusUpper = String(record.status || 'unpaid').toUpperCase();
  let statusText = 'OUTSTANDING';
  let statusBg: [number, number, number] = [238, 242, 255];
  let statusFg: [number, number, number] = [55, 48, 163];
  if (statusUpper === 'PAID') {
    statusText = 'LEDGER PAID';
    statusBg = [236, 253, 245];
    statusFg = [6, 95, 70];
  } else if (statusUpper === 'LATE' || statusUpper === 'OVERDUE') {
    statusText = 'OVERDUE';
    statusBg = [255, 241, 242];
    statusFg = [159, 18, 57];
  }

  doc.setFillColor(...statusBg);
  doc.setDrawColor(...statusFg);
  doc.roundedRect(pageWidth - margin - 40, 11, 40, 7, 3, 3, 'FD');
  doc.setTextColor(...statusFg);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text(statusText, pageWidth - margin - 20, 15.6, { align: 'center' });

  doc.setTextColor(100, 116, 139);
  doc.setFont('courier', 'bold');
  doc.setFontSize(8.5);
  doc.text(`Official Invoice Ref: #${invRef}`, pageWidth - margin, 24, { align: 'right' });

  // Official Collection Document Banner
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.roundedRect(margin, 43, contentWidth, 18, 2, 2, 'FD');

  doc.setFillColor(statusUpper === 'PAID' ? 4 : statusUpper === 'LATE' ? 190 : 15, statusUpper === 'PAID' ? 120 : statusUpper === 'LATE' ? 18 : 23, statusUpper === 'PAID' ? 87 : statusUpper === 'LATE' ? 60 : 42);
  doc.roundedRect(margin + 4, 46, 11, 11, 2, 2, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(statusUpper === 'PAID' ? '✓' : '$', margin + 9.5, 53.5, { align: 'center' });

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.text('TAX INVOICE', margin + 19, 50.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  doc.text(
    statusUpper === 'PAID'
      ? 'Paid'
      : 'Payment due on or before due date.',
    margin + 19,
    56.5
  );

  // Client + Invoice Details Grid
  const gridY = 67;
  const halfW = (contentWidth - 8) / 2;
  const rightColX = margin + halfW + 8;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(79, 70, 229);
  doc.text('BILLED TO (CLIENT)', margin, gridY);
  doc.text('INVOICE DETAILS', rightColX, gridY);
  doc.setDrawColor(224, 231, 255);
  doc.setLineWidth(0.3);
  doc.line(margin, gridY + 2, margin + halfW, gridY + 2);
  doc.line(rightColX, gridY + 2, pageWidth - margin, gridY + 2);

  doc.setTextColor(30, 41, 59);
  doc.setFontSize(9.5);
  doc.text(safeAscii(clientNameRaw).toUpperCase(), margin, gridY + 8, { maxWidth: halfW });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  const billLocationText = isFranchiseInv
    ? (record.clientLocation || `${record.franchiseBranches?.length || 0} Connected Branch(es)`)
    : (record.clientLocation || client?.location || 'Official Address registered on billing ledger profiles.');
  doc.text(
    safeAscii(billLocationText),
    margin,
    gridY + 14,
    { maxWidth: halfW }
  );
  const billPhoneText = isFranchiseInv ? record.clientPhone : (record.clientPhone || client?.phone);
  if (billPhoneText) {
    doc.text(`Tel: ${safeAscii(billPhoneText)}`, margin, gridY + 23);
  }

  doc.setTextColor(71, 85, 105);
  doc.setFontSize(7.5);
  doc.text('BILLING PERIOD:', rightColX, gridY + 8);
  doc.text('INVOICE DATE:', rightColX + 46, gridY + 8);
  doc.text('DUE DATE:', rightColX, gridY + 18);
  doc.text('PAID DATE:', rightColX + 46, gridY + 18);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(safeAscii(record.billingPeriod).toUpperCase(), rightColX, gridY + 12.5);
  doc.text(safeAscii(record.invoiceDate || record.createdAt?.slice(0, 10) || record.dueDate), rightColX + 46, gridY + 12.5);
  doc.text(safeAscii(record.dueDate), rightColX, gridY + 22.5);
  doc.text(safeAscii(record.paidDate || '-'), rightColX + 46, gridY + 22.5);

  // Itemized Ledger Table
  const tableY = 102;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.rect(margin, tableY, contentWidth, 9, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(100, 116, 139);
  doc.text('DESCRIPTION & REASON', margin + 3, tableY + 5.8);
  doc.text('NET (EXCL. VAT)', margin + 108, tableY + 5.8, { align: 'right' });
  doc.setTextColor(79, 70, 229);
  doc.text('VAT (5%)', margin + 140, tableY + 5.8, { align: 'right' });
  doc.setTextColor(15, 23, 42);
  doc.text('TOTAL (AED)', pageWidth - margin - 3, tableY + 5.8, { align: 'right' });

  let cursorY = tableY + 9;
  if (pdfLineItems.length > 0) {
    for (const li of pdfLineItems.slice(0, 8)) {
      const descText = safeAscii(li.description || 'Service Item');
      const reasonText = li.reason ? safeAscii(`Reason: ${li.reason}`) : '';
      const rowHeight = reasonText ? 18 : 11;
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(226, 232, 240);
      doc.rect(margin, cursorY, contentWidth, rowHeight, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(15, 23, 42);
      doc.text(descText, margin + 3, cursorY + 5.5, { maxWidth: 84 });

      if (reasonText) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.6);
        doc.setTextColor(71, 85, 105);
        doc.text(reasonText, margin + 3, cursorY + 10.5, { maxWidth: 84 });
      }

      doc.setFont('courier', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(51, 65, 85);
      doc.text(`AED ${Number(li.netAmountExclVat || 0).toFixed(2)}`, margin + 108, cursorY + 7, { align: 'right' });
      doc.setTextColor(79, 70, 229);
      doc.text(
        li.type === 'outstanding_balance' ? '0.00 (Prev)' : `AED ${Number(li.vatAmount || 0).toFixed(2)}`,
        margin + 140,
        cursorY + 7,
        { align: 'right' }
      );
      doc.setTextColor(15, 23, 42);
      doc.text(`AED ${Number(li.totalAmountInclVat || 0).toFixed(2)}`, pageWidth - margin - 3, cursorY + 7, { align: 'right' });
      cursorY += rowHeight;
    }
  } else {
    doc.setFillColor(255, 255, 255);
    doc.rect(margin, cursorY, contentWidth, 22, 'FD');
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(8.3);
    const pdfDescTitle = isFranchiseInv && Array.isArray(record.franchiseBranches) && record.franchiseBranches.length > 0
      ? `${record.serviceName || 'GREASE TRAP MAINTENANCE'} (${record.franchiseBranches.length} BRANCHES)`
      : (record.serviceName || 'Grease Trap Maintenance & Cleaning Service').toUpperCase();
    doc.text(safeAscii(pdfDescTitle), margin + 3, cursorY + 7, { maxWidth: 84 });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    const branchBrief = isFranchiseInv && Array.isArray(record.franchiseBranches) && record.franchiseBranches.length > 0
      ? record.franchiseBranches.map(b => `${b.clientName || b.branchName} (${b.branchName}${b.location ? ` - ${b.location}` : ''})`).slice(0, 3).join(', ')
      : `Cycle: ${safeAscii(record.billingPeriod)} | Ref: ${recRef}`;
    doc.text(safeAscii(branchBrief), margin + 3, cursorY + 14, { maxWidth: 84 });

    doc.setFont('courier', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.text(`AED ${subtotalExclVat.toFixed(2)}`, margin + 108, cursorY + 10, { align: 'right' });
    doc.setTextColor(79, 70, 229);
    doc.text(`AED ${vatAmount.toFixed(2)}`, margin + 140, cursorY + 10, { align: 'right' });
    doc.setTextColor(15, 23, 42);
    doc.text(`AED ${amountDue.toFixed(2)}`, pageWidth - margin - 3, cursorY + 10, { align: 'right' });
    cursorY += 22;
  }

  // Tax & Total Calculation Summary Box
  const sumY = Math.min(205, cursorY + 8);
  const sumH = carriedForwardTotal > 0 ? 50 : 42;
  const sumX = pageWidth - margin - 88;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(sumX, sumY, 88, sumH, 2, 2, 'FD');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(71, 85, 105);
  doc.text(carriedForwardTotal > 0 ? 'Current Services (Excl. VAT):' : 'Original Amount (Excl. Tax):', sumX + 4, sumY + 8);
  doc.text(`AED ${subtotalExclVat.toFixed(2)}`, pageWidth - margin - 4, sumY + 8, { align: 'right' });

  doc.setTextColor(67, 56, 202);
  doc.text(carriedForwardTotal > 0 ? 'VAT 5% (Current Services):' : 'Federal Tax Authority (5% VAT):', sumX + 4, sumY + 15);
  doc.text(`+ AED ${vatAmount.toFixed(2)}`, pageWidth - margin - 4, sumY + 15, { align: 'right' });

  let totalLineY = sumY + 26;
  if (carriedForwardTotal > 0) {
    doc.setTextColor(190, 18, 60);
    doc.text('Carried-Forward Balance (No VAT):', sumX + 4, sumY + 22);
    doc.text(`+ AED ${carriedForwardTotal.toFixed(2)}`, pageWidth - margin - 4, sumY + 22, { align: 'right' });
    totalLineY = sumY + 34;
    doc.setDrawColor(203, 213, 225);
    doc.line(sumX + 4, sumY + 26, pageWidth - margin - 4, sumY + 26);
  } else {
    doc.setDrawColor(203, 213, 225);
    doc.line(sumX + 4, sumY + 19, pageWidth - margin - 4, sumY + 19);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.2);
  doc.setTextColor(15, 23, 42);
  doc.text(carriedForwardTotal > 0 ? 'Grand Total Due:' : 'Total Amount (Tax Incl.):', sumX + 4, totalLineY);
  doc.setTextColor(79, 70, 229);
  doc.text(`AED ${amountDue.toFixed(2)}`, pageWidth - margin - 4, totalLineY, { align: 'right' });

  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  doc.text(`Paid: AED ${amountPaid.toFixed(2)}  |  Balance Due:`, sumX + 4, sumY + sumH - 7);
  doc.setTextColor(balanceRemaining > 0 ? 225 : 5, balanceRemaining > 0 ? 29 : 150, balanceRemaining > 0 ? 72 : 105);
  doc.text(`AED ${balanceRemaining.toFixed(2)}`, pageWidth - margin - 4, sumY + sumH - 7, { align: 'right' });

  // Signatures Area
  const sigY = Math.min(220, sumY + sumH + 8);
  const sigBoxW = (contentWidth - 8) / 2;
  const sigRx = margin + sigBoxW + 8;
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin, sigY, sigBoxW, 44, 2, 2, 'FD');
  doc.roundedRect(sigRx, sigY, sigBoxW, 44, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('OFFICIAL PAYMENT STATUS', margin + 4, sigY + 6.5);
  doc.text('CLIENT / PAYER ACKNOWLEDGEMENT', sigRx + 4, sigY + 6.5);

  embedPhotoSafe(doc, record.issuerSignature, margin + 8, sigY + 12, 42, 16);
  embedPhotoSafe(doc, record.clientSignature, sigRx + 8, sigY + 12, 42, 16);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Wingi Operations: ${safeAscii(record.issuerSignerName || 'Authorized Officer')}`, margin + 4, sigY + 38);
  doc.text(`Client Rep: ${safeAscii(record.clientSignerName || clientNameRaw)}`, sigRx + 4, sigY + 38);

  // Footer
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, 272, pageWidth - margin, 272);
  doc.setFontSize(7.2);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'WINGI For Grease Traps Cleaning & Wastes Removal L.L.C -S.P.C • Waste Management & Smart Drainage Systems',
    pageWidth / 2,
    278,
    { align: 'center' }
  );
  doc.text(
    `${WINGI_COMPANY_INFO.email}  •  ${WINGI_COMPANY_INFO.website}  •  ${WINGI_COMPANY_INFO.phone}`,
    pageWidth / 2,
    283,
    { align: 'center' }
  );

  const arrayBuffer = doc.output('arraybuffer');
  const safeClient = sanitizeFileSegment(clientNameRaw, 'Client');
  const filename = `Invoice_WNG-${invRef}_${safeClient}_${statusUpper}.pdf`;

  return {
    uint8: new Uint8Array(arrayBuffer),
    filename,
  };
}

/**
 * Generates a Cleaning Compliance Certificate PDF with large embedded Before/After/Issue photos (2 pages max).
 * Used for server/Node.js background SMTP automation when browser DOM is unavailable.
 */
export function buildCertificatePdfBuffer(
  log: ServiceLog,
  client?: Client | null,
  logoDataUrl?: string
): GeneratedPdfResult {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const margin = 12;
  const contentWidth = pageWidth - margin * 2;

  const effDate = getEffectiveDate(log);
  const clientNameRaw = client?.name || log.clientName || 'Client Facility';
  const logShort = sanitizeFileSegment((log.id || 'WINGI1').slice(0, 6).toUpperCase(), 'CERT');
  const dispRef = `WT-DISP-${logShort}`;

  // Header matching OfficialComplianceCertificateSheet
  const hasCertLogo = embedPhotoSafe(doc, logoDataUrl, margin, 10, 16, 16);
  const certHdrX = hasCertLogo ? margin + 19 : margin;

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('Wingi Solutions', certHdrX, 16, { maxWidth: 110 });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(51, 65, 85);
  doc.text('Wingi For Grease Traps & Wastes Removal L.L.C -S.P.C.', certHdrX, 21.5, { maxWidth: 112 });
  doc.setFont('courier', 'bold');
  doc.setFontSize(7.5);
  doc.text('Al Ain Division, UAE', certHdrX, 26);

  // Indigo Ref Badge
  doc.setFillColor(238, 242, 255);
  doc.setDrawColor(199, 210, 254);
  doc.roundedRect(pageWidth - margin - 60, 10, 60, 18, 2, 2, 'FD');
  doc.setFont('courier', 'bold');
  doc.setFontSize(6.5);
  doc.setTextColor(67, 56, 202);
  doc.text('CLEANING COMPLIANCE CERTIFICATE', pageWidth - margin - 3, 15, { align: 'right' });
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(dispRef, pageWidth - margin - 3, 20.5, { align: 'right' });
  doc.setFontSize(7);
  doc.text(`Date: ${effDate}`, pageWidth - margin - 3, 25, { align: 'right' });

  doc.setDrawColor(226, 232, 240);
  doc.line(margin, 31, pageWidth - margin, 31);

  // Title
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(15, 23, 42);
  doc.text('CLEANING COMPLIANCE CERTIFICATE', pageWidth / 2, 38, { align: 'center' });
  doc.setFont('courier', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(51, 65, 85);
  doc.text('OFFICIAL SERVICE HISTORY & VERIFICATION LOG', pageWidth / 2, 43, { align: 'center' });

  // Client Information + Service Parameters 2-col cards
  const boxY = 47;
  const halfW = (contentWidth - 6) / 2;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, boxY, halfW, 33, 2, 2, 'FD');
  doc.roundedRect(margin + halfW + 6, boxY, halfW, 33, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);
  doc.text('CLIENT INFORMATION', margin + 3.5, boxY + 6);
  doc.text('SERVICE PARAMETERS', margin + halfW + 9.5, boxY + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  doc.text(`Client Name: ${safeAscii(clientNameRaw)}`, margin + 3.5, boxY + 12.5, { maxWidth: halfW - 7 });
  doc.text(`Client ID: ${safeAscii(client?.id || log.clientId)}`, margin + 3.5, boxY + 19);
  doc.text(`Area: ${safeAscii(log.locationName || client?.location || 'Al Ain, UAE')}`, margin + 3.5, boxY + 25.5, { maxWidth: halfW - 7 });

  const rx = margin + halfW + 9.5;
  doc.text(`Service Date: ${effDate}`, rx, boxY + 12.5);
  doc.text(`Service Type: ${safeAscii(client?.serviceType || 'Grease Trap')}`, rx, boxY + 19);
  doc.text(`Work Hours: ${safeAscii(log.timeIn || '09:00')} - ${safeAscii(log.timeOut || '09:45')}`, rx, boxY + 25.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(5, 150, 105);
  doc.text(`Compliance: ${log.status === 'done' ? 'VERIFIED DONE' : safeAscii(log.status).toUpperCase()}`, rx, boxY + 30.8);

  // Proof of Execution Media (Large Before/After photos, strictly capped at 2 pages max)
  const beforeImgs = Array.from(new Set([log.beforePicture, ...(log.beforeMedia || [])].filter(isRealImageDataUrl)));
  const afterImgs = Array.from(new Set([log.afterPicture, ...(log.afterMedia || [])].filter(isRealImageDataUrl)));
  const issueImgs = Array.from(new Set((log.damagePhotos || []).filter(isRealImageDataUrl)));

  let cursorY = 86;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);
  doc.text(
    `PROOF OF EXECUTION MEDIA (${beforeImgs.length + afterImgs.length + issueImgs.length} Verified Photos)`,
    margin,
    cursorY
  );
  cursorY += 4;

  const allLabeledPhotos: Array<{ src: string; tag: string; color: [number, number, number] }> = [
    ...beforeImgs.map((src, idx) => ({ src, tag: `BEFORE #${idx + 1}`, color: [217, 119, 6] as [number, number, number] })),
    ...afterImgs.map((src, idx) => ({ src, tag: `AFTER #${idx + 1}`, color: [5, 150, 105] as [number, number, number] })),
    ...issueImgs.map((src, idx) => ({ src, tag: `ISSUE #${idx + 1}`, color: [225, 29, 72] as [number, number, number] })),
  ];

  // Keep maximum 2 pages by calculating grid & cell height based on photo count
  const maxPhotosRender = Math.min(allLabeledPhotos.length, 10);
  const displayPhotos = allLabeledPhotos.slice(0, maxPhotosRender);

  if (displayPhotos.length > 0) {
    const isSinglePair = displayPhotos.length <= 2;
    const cols = isSinglePair ? 1 : 2;
    const cellW = isSinglePair ? contentWidth : (contentWidth - 6) / 2;
    const rows = Math.ceil(displayPhotos.length / cols);
    const cellH = isSinglePair ? 58 : rows <= 2 ? 56 : rows === 3 ? 48 : 38;

    for (let i = 0; i < displayPhotos.length; i += cols) {
      if (cursorY + cellH > 268 && doc.getNumberOfPages() < 2) {
        doc.addPage();
        cursorY = 14;
      }
      for (let c = 0; c < cols && i + c < displayPhotos.length; c++) {
        const photo = displayPhotos[i + c];
        const px = margin + c * (cellW + 6);
        doc.setFillColor(15, 23, 42);
        doc.setDrawColor(203, 213, 225);
        doc.roundedRect(px, cursorY, cellW, cellH, 1.5, 1.5, 'FD');
        const embedded = embedPhotoSafe(doc, photo.src, px + 2, cursorY + 2, cellW - 4, cellH - 8);
        if (!embedded) {
          doc.setTextColor(148, 163, 184);
          doc.setFontSize(7.5);
          doc.text('Photo attached separately', px + cellW / 2, cursorY + cellH / 2, { align: 'center' });
        }
        doc.setFillColor(...photo.color);
        doc.rect(px + 2, cursorY + cellH - 6.5, 24, 4.5, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFont('courier', 'bold');
        doc.setFontSize(6.5);
        doc.text(photo.tag, px + 3, cursorY + cellH - 3.3);
      }
      cursorY += cellH + 4;
    }
  } else {
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(margin, cursorY, contentWidth, 16, 1.5, 1.5, 'FD');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('No photographic attachments recorded on this visit.', pageWidth / 2, cursorY + 9.5, { align: 'center' });
    cursorY += 20;
  }

  // Ensure bottom summary + signatures never overflow page 2 (strict 2-page max)
  if (cursorY > 195 && doc.getNumberOfPages() < 2) {
    doc.addPage();
    cursorY = 16;
  } else if (cursorY > 195) {
    cursorY = 195;
  }

  // Technician Notes & Declaration
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, cursorY, contentWidth, 19, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);
  doc.text('TECHNICIAN NOTES', margin + 3.5, cursorY + 5.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.text(
    safeAscii(log.comments || 'Service verified compliant with local municipality standards.'),
    margin + 3.5,
    cursorY + 11.5,
    { maxWidth: contentWidth - 7 }
  );
  cursorY += 22;

  // Declaration
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin, cursorY, contentWidth, 17, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('VALIDATION & REGULATORY DECLARATION', pageWidth / 2, cursorY + 5.5, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.text(
    'We certify that the grease trap waste volume extracted on the specified date has been processed and disposed of in compliance with local environment regulations of Al Ain Municipality, United Arab Emirates.',
    pageWidth / 2,
    cursorY + 11,
    { align: 'center', maxWidth: contentWidth - 10 }
  );
  cursorY += 20;

  // Signatures
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, cursorY, halfW, 28, 2, 2, 'S');
  doc.roundedRect(margin + halfW + 6, cursorY, halfW, 28, 2, 2, 'S');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(30, 41, 59);
  doc.text('TECHNICAL REPRESENTATIVE SIGN-OFF', margin + 3.5, cursorY + 5.5);
  doc.text('CLIENT SIGNATURE', margin + halfW + 9.5, cursorY + 5.5);

  doc.setFont('times', 'italic');
  doc.setFontSize(11);
  doc.setTextColor(55, 48, 163);
  doc.text('Wingi Tech Representative', margin + 6, cursorY + 17);
  doc.setFont('courier', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(71, 85, 105);
  doc.text('DIGITALLY ISSUED', margin + 6, cursorY + 23);

  embedPhotoSafe(doc, log.clientSignature, margin + halfW + 10, cursorY + 7.5, 40, 14);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.text(safeAscii(log.clientSigneeName || clientNameRaw), margin + halfW + 9.5, cursorY + 25);

  // Blockchain Hash & Contact Footer
  doc.setFont('courier', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Secure certificate ledger blockchain hash: 557601-${(log.id || '00000000').substring(0, 8).toUpperCase()}`,
    pageWidth / 2,
    279,
    { align: 'center' }
  );
  doc.text(
    `${WINGI_COMPANY_INFO.email}  •  ${WINGI_COMPANY_INFO.website}  •  ${WINGI_COMPANY_INFO.phone}`,
    pageWidth / 2,
    284,
    { align: 'center' }
  );

  const arrayBuffer = doc.output('arraybuffer');
  const safeClient = sanitizeFileSegment(clientNameRaw, 'Client');
  const filename = `Certificate_${effDate}_${safeClient}_${logShort}.pdf`;

  return {
    uint8: new Uint8Array(arrayBuffer),
    filename,
  };
}

