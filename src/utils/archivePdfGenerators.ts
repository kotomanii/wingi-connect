import { jsPDF } from 'jspdf';
import type { BillingRecord, Client, ServiceLog } from '../types';
import { WINGI_COMPANY_INFO } from './companyInfo';
import { formatInvoiceRef, formatReceiptRef } from './invoiceUtils';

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
  // Built-in jsPDF Helvetica supports Latin characters cleanly; replace unsupported non-Latin glyphs with readable fallback
  const ascii = str.replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim();
  return ascii || fallback;
}

function getEffectiveDate(log: Partial<ServiceLog>): string {
  if (log.status === 'rescheduled' && log.rescheduledDate) {
    return String(log.rescheduledDate).slice(0, 10);
  }
  return String(log.originalDate || log.updatedAt || '').slice(0, 10) || new Date().toISOString().slice(0, 10);
}

function embedSignatureImage(doc: jsPDF, dataUrl: string | undefined, x: number, y: number, w: number, h: number): boolean {
  if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) return false;
  // Skip 1x1 dummy placeholder pixel
  if (dataUrl.length < 180) return false;
  try {
    const lower = dataUrl.slice(0, 40).toLowerCase();
    const fmt = lower.includes('jpeg') || lower.includes('jpg') ? 'JPEG' : 'PNG';
    doc.addImage(dataUrl, fmt, x, y, w, h);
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
 * Generates an official Wingi UAE Invoice / Tax Invoice PDF vector document.
 * Runs identically in both browser (Gmail OAuth backfill) and Node.js (SMTP automation).
 */
export function buildInvoicePdfBuffer(
  record: BillingRecord,
  client?: Client | null
): GeneratedPdfResult {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  const invRef = formatInvoiceRef(record);
  const recRef = formatReceiptRef(record);
  const clientNameRaw = record.clientName || client?.name || 'Client';
  const clientCode = client?.clientUniqueCode ? ` (#${safeAscii(client.clientUniqueCode)})` : '';

  const isVatApplicable =
    record.paysVat !== false &&
    record.showCompanyTrn !== false &&
    (client ? client.paysVat !== false : true);

  const amountDue = Math.round((Number(record.amountDue) || 0) * 100) / 100;
  const amountPaid = Math.round((Number(record.amountPaid) || 0) * 100) / 100;
  const balanceRemaining = Math.max(0, Math.round((amountDue - amountPaid) * 100) / 100);

  let subtotalExclVat = 0;
  let vatAmount = 0;

  if (typeof record.totalAmountExclVat === 'number' && record.totalAmountExclVat > 0) {
    subtotalExclVat = Math.round(record.totalAmountExclVat * 100) / 100;
    vatAmount = typeof record.vatAmount === 'number'
      ? Math.round(record.vatAmount * 100) / 100
      : isVatApplicable
      ? Math.round((amountDue - subtotalExclVat) * 100) / 100
      : 0;
  } else if (typeof record.vatAmount === 'number' && record.vatAmount >= 0 && isVatApplicable) {
    vatAmount = Math.round(record.vatAmount * 100) / 100;
    subtotalExclVat = Math.round((amountDue - vatAmount) * 100) / 100;
  } else if (isVatApplicable) {
    subtotalExclVat = Math.round((amountDue / 1.05) * 100) / 100;
    vatAmount = Math.round((amountDue - subtotalExclVat) * 100) / 100;
  } else {
    subtotalExclVat = amountDue;
    vatAmount = 0;
  }

  // Top Header Band
  doc.setFillColor(15, 23, 42); // Slate-900
  doc.rect(0, 0, pageWidth, 34, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(safeAscii(WINGI_COMPANY_INFO.nameEn), margin, 12, { maxWidth: 132 });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(safeAscii(WINGI_COMPANY_INFO.addressEn), margin, 22);
  doc.text(`Tel: ${WINGI_COMPANY_INFO.phone}  |  Web: ${WINGI_COMPANY_INFO.website}  |  ${WINGI_COMPANY_INFO.email}`, margin, 27.5);

  // Right Document Title Box
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(56, 189, 248);
  doc.text(isVatApplicable ? 'TAX INVOICE' : 'INVOICE', pageWidth - margin, 14, { align: 'right' });

  if (isVatApplicable) {
    doc.setFontSize(8.5);
    doc.setTextColor(226, 232, 240);
    doc.text(`TRN: ${WINGI_COMPANY_INFO.trn}`, pageWidth - margin, 21, { align: 'right' });
  }

  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text(`REF: WNG-${invRef}`, pageWidth - margin, 27.5, { align: 'right' });

  // Status Banner
  const statusUpper = String(record.status || 'unpaid').toUpperCase();
  let statusBg: [number, number, number] = [217, 119, 6]; // Amber
  if (statusUpper === 'PAID') statusBg = [22, 163, 74]; // Green
  else if (statusUpper === 'LATE' || statusUpper === 'OVERDUE') statusBg = [220, 38, 38]; // Crimson

  doc.setFillColor(...statusBg);
  doc.roundedRect(margin, 40, 34, 8, 1.5, 1.5, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(statusUpper, margin + 17, 45.4, { align: 'center' });

  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const issueDate = safeAscii(record.invoiceDate || record.createdAt?.slice(0, 10) || record.dueDate);
  doc.text(`Issue Date: ${issueDate}   |   Due Date: ${safeAscii(record.dueDate)}   |   Period: ${safeAscii(record.billingPeriod)}`, pageWidth - margin, 45.4, { align: 'right' });

  // Client & Payment Metadata Boxes
  const boxY = 54;
  const halfW = (contentWidth - 6) / 2;

  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin, boxY, halfW, 38, 2, 2, 'FD');
  doc.roundedRect(margin + halfW + 6, boxY, halfW, 38, 2, 2, 'FD');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('BILL TO / CLIENT DETAILS', margin + 4, boxY + 6);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(safeAscii(clientNameRaw) + clientCode, margin + 4, boxY + 13, { maxWidth: halfW - 8 });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  const clientLoc = safeAscii(record.clientLocation || client?.location || 'Al Ain / Abu Dhabi, UAE');
  const clientPhone = safeAscii(record.clientPhone || client?.phone || '-');
  doc.text(`Location: ${clientLoc}`, margin + 4, boxY + 21, { maxWidth: halfW - 8 });
  doc.text(`Phone: ${clientPhone}`, margin + 4, boxY + 29);
  if (record.clientTrn || client?.vatNumber) {
    doc.text(`Client TRN: ${safeAscii(record.clientTrn || client?.vatNumber)}`, margin + 4, boxY + 34.5);
  }

  // Right Box: Payment & Settlement Info
  const rx = margin + halfW + 6;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('SETTLEMENT & COLLECTION RECORD', rx + 4, boxY + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text(`Receipt Ref: ${recRef}`, rx + 4, boxY + 13);
  doc.text(`Payment Terms: ${safeAscii((record.paymentType || client?.paymentType || 'Monthly Contract').toUpperCase())}`, rx + 4, boxY + 19);
  doc.text(`Paid Date: ${safeAscii(record.paidDate || (statusUpper === 'PAID' ? record.dueDate : 'Pending Settlement'))}`, rx + 4, boxY + 25);
  doc.text(`Method: ${safeAscii(record.collectionMethod ? record.collectionMethod.toUpperCase() : 'Bank Transfer / Cash / Cheque')}`, rx + 4, boxY + 31);
  if (record.collectionReceiptRef) {
    doc.text(`Collection Ref: ${safeAscii(record.collectionReceiptRef)}`, rx + 4, boxY + 36);
  }

  // Line Items Table
  const tableY = 100;
  doc.setFillColor(15, 23, 42);
  doc.rect(margin, tableY, contentWidth, 9, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('SERVICE DESCRIPTION', margin + 4, tableY + 6);
  doc.text('PERIOD / DATE', margin + 96, tableY + 6);
  doc.text('TAXABLE (AED)', margin + 136, tableY + 6, { align: 'right' });
  doc.text('TOTAL (AED)', pageWidth - margin - 4, tableY + 6, { align: 'right' });

  const serviceTitle = record.isExtraServiceInvoice
    ? `Extra Service: ${safeAscii(record.extraServiceName || record.serviceName || 'Drainage / Grease Trap Service')}`
    : record.isUnregisteredClient
    ? safeAscii(record.serviceName || 'Grease Trap Cleaning & Waste Removal')
    : `Contract Maintenance (${safeAscii(client?.serviceType || 'GTC')}) - ${safeAscii(record.billingPeriod)}`;

  const serviceDesc = safeAscii(record.serviceDescription || record.notes || 'Certified Grease Trap Pumping, Hydro-Maintenance & Municipal Disposal');

  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(255, 255, 255);
  doc.rect(margin, tableY + 9, contentWidth, 26, 'FD');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(serviceTitle, margin + 4, tableY + 16, { maxWidth: 88 });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(serviceDesc, margin + 4, tableY + 23, { maxWidth: 88 });

  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(safeAscii(record.serviceDate || record.extraServiceDate || record.billingPeriod), margin + 96, tableY + 17);
  doc.text(subtotalExclVat.toFixed(2), margin + 136, tableY + 17, { align: 'right' });
  doc.setFont('helvetica', 'bold');
  doc.text(amountDue.toFixed(2), pageWidth - margin - 4, tableY + 17, { align: 'right' });

  // Financial Summary Box
  const sumY = tableY + 42;
  const sumX = pageWidth - margin - 76;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(sumX, sumY, 76, 46, 2, 2, 'FD');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  doc.text('Subtotal (Excl. VAT):', sumX + 4, sumY + 8);
  doc.text(`AED ${subtotalExclVat.toFixed(2)}`, pageWidth - margin - 4, sumY + 8, { align: 'right' });

  doc.text(isVatApplicable ? 'UAE VAT (5%):' : 'Tax / VAT (Exempt):', sumX + 4, sumY + 15);
  doc.text(`AED ${vatAmount.toFixed(2)}`, pageWidth - margin - 4, sumY + 15, { align: 'right' });

  doc.setDrawColor(203, 213, 225);
  doc.line(sumX + 4, sumY + 19, pageWidth - margin - 4, sumY + 19);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Total Amount Due:', sumX + 4, sumY + 26);
  doc.text(`AED ${amountDue.toFixed(2)}`, pageWidth - margin - 4, sumY + 26, { align: 'right' });

  doc.setFontSize(9.5);
  doc.setTextColor(22, 163, 74);
  doc.text('Amount Paid:', sumX + 4, sumY + 34);
  doc.text(`AED ${amountPaid.toFixed(2)}`, pageWidth - margin - 4, sumY + 34, { align: 'right' });

  doc.setTextColor(balanceRemaining > 0 ? 220 : 15, balanceRemaining > 0 ? 38 : 23, balanceRemaining > 0 ? 38 : 42);
  doc.text('Balance Remaining:', sumX + 4, sumY + 41);
  doc.text(`AED ${balanceRemaining.toFixed(2)}`, pageWidth - margin - 4, sumY + 41, { align: 'right' });

  // Signatures Area
  const sigY = 200;
  doc.setDrawColor(203, 213, 225);
  doc.rect(margin, sigY, halfW, 38);
  doc.rect(margin + halfW + 6, sigY, halfW, 38);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text('AUTHORIZED ISSUER SIGNATURE (WINGI)', margin + 4, sigY + 6);
  doc.text('CLIENT ACKNOWLEDGMENT SIGNATURE', rx + 4, sigY + 6);

  embedSignatureImage(doc, record.issuerSignature, margin + 6, sigY + 9, 44, 18);
  embedSignatureImage(doc, record.clientSignature, rx + 6, sigY + 9, 44, 18);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(`Issuer: ${safeAscii(record.issuerSignerName || 'Wingi Accounts Department')}`, margin + 4, sigY + 33);
  doc.text(`Client Rep: ${safeAscii(record.clientSignerName || clientNameRaw)}`, rx + 4, sigY + 33);

  // Footer
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, 276, pageWidth - margin, 276);
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Wingi Connect Archive Record  |  Record ID: ${safeAscii(record.id || invRef)}  |  Generated: ${new Date().toISOString()}`,
    pageWidth / 2,
    282,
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
 * Generates an official Wingi Municipal Compliance & Service Certificate PDF vector document.
 * Runs identically in both browser (Gmail OAuth backfill) and Node.js (SMTP automation).
 */
export function buildCertificatePdfBuffer(
  log: ServiceLog,
  client?: Client | null
): GeneratedPdfResult {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  const effDate = getEffectiveDate(log);
  const clientNameRaw = client?.name || log.clientName || 'Client Facility';
  const logShort = sanitizeFileSegment((log.id || 'LOG').slice(-6).toUpperCase(), 'CERT');
  const certId = `WC-${effDate.replace(/-/g, '')}-${logShort}`;

  // Official Green & Slate Border
  doc.setDrawColor(16, 185, 129);
  doc.setLineWidth(0.9);
  doc.rect(8, 8, pageWidth - 16, 281);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.3);
  doc.rect(10.5, 10.5, pageWidth - 21, 276);

  // Header
  doc.setFillColor(15, 23, 42);
  doc.rect(11, 11, pageWidth - 22, 34, 'F');

  doc.setTextColor(16, 185, 129);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('MUNICIPAL ENVIRONMENTAL COMPLIANCE VERIFICATION', pageWidth / 2, 18.5, { align: 'center' });

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(13.5);
  doc.text('CERTIFICATE OF GREASE TRAP CLEANING & DISPOSAL', pageWidth / 2, 26.5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `${safeAscii(WINGI_COMPANY_INFO.nameEn)}  |  ${WINGI_COMPANY_INFO.phone}`,
    pageWidth / 2,
    34,
    { align: 'center' }
  );
  doc.text(`Certificate Serial: ${certId}`, pageWidth / 2, 40.5, { align: 'center' });

  // Verification Badge
  doc.setFillColor(236, 253, 245);
  doc.setDrawColor(16, 185, 129);
  doc.roundedRect(margin, 51, contentWidth, 12, 2, 2, 'FD');
  doc.setTextColor(6, 95, 70);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(
    `STATUS: COMPLETED & VERIFIED   |   SERVICE DATE: ${effDate}   |   TIME: ${safeAscii(log.timeIn || '09:00')} - ${safeAscii(log.timeOut || '09:45')}`,
    pageWidth / 2,
    58.5,
    { align: 'center' }
  );

  // Client & Facility Details Box
  const infoY = 69;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, infoY, contentWidth, 46, 2, 2, 'FD');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('1. CERTIFIED FACILITY & EQUIPMENT SPECIFICATION', margin + 4, infoY + 7);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const col2X = margin + contentWidth / 2 + 2;

  doc.text(`Facility Name: ${safeAscii(clientNameRaw)}`, margin + 4, infoY + 15, { maxWidth: contentWidth / 2 - 6 });
  doc.text(`Client Code: ${safeAscii(client?.clientUniqueCode || log.clientId)}`, margin + 4, infoY + 23);
  doc.text(`Location / Branch: ${safeAscii(log.locationName || client?.location || client?.branchName || 'Al Ain, UAE')}`, margin + 4, infoY + 31, { maxWidth: contentWidth / 2 - 6 });
  doc.text(`Contact Phone: ${safeAscii(client?.phone || '-')}`, margin + 4, infoY + 40);

  doc.text(`Service Type: ${safeAscii(client?.serviceType || 'GTC')}`, col2X, infoY + 15);
  doc.text(`Grease Traps Serviced: ${Number(client?.numberOfTraps) || 1} Unit(s)`, col2X, infoY + 23);
  doc.text(`Trap Capacity: ${client?.trapCapacity ? `${client.trapCapacity} Gallons` : 'Standard Commercial'}`, col2X, infoY + 31);
  doc.text(`Maintenance Schedule: ${safeAscii(client?.frequency || 'Monthly')} visit(s) / month`, col2X, infoY + 40);

  // Execution & Photo Evidence Summary
  const execY = 122;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, execY, contentWidth, 56, 2, 2, 'FD');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('2. SERVICE EXECUTION & PHOTOGRAPHIC EVIDENCE LOG', margin + 4, execY + 7);

  const beforeCount = Array.isArray(log.beforeMedia) && log.beforeMedia.length > 0 ? log.beforeMedia.length : log.beforePicture ? 1 : 0;
  const afterCount = Array.isArray(log.afterMedia) && log.afterMedia.length > 0 ? log.afterMedia.length : log.afterPicture ? 1 : 0;
  const damageCount = Array.isArray(log.damagePhotos) ? log.damagePhotos.length : 0;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  doc.text(`- Complete extraction of FOG (Fats, Oils, Grease) and settled solids performed.`, margin + 4, execY + 15);
  doc.text(`- High-pressure internal baffle, inlet/outlet tee, and wall scrubbing completed.`, margin + 4, execY + 22);
  doc.text(`- Photographic Proof Archived: ${beforeCount} Before Photo(s) | ${afterCount} After Photo(s) | ${damageCount} Issue Photo(s).`, margin + 4, execY + 29);

  if (log.hasIssue && Array.isArray(log.issueTypes) && log.issueTypes.length > 0) {
    doc.setTextColor(180, 83, 9);
    doc.text(`- Technical Note / Issue Flagged: ${safeAscii(log.issueTypes.join(', '))}`, margin + 4, execY + 37, { maxWidth: contentWidth - 8 });
  } else {
    doc.setTextColor(22, 101, 52);
    doc.text(`- Condition Check: No structural blockage or trap damage detected during inspection.`, margin + 4, execY + 37);
  }

  doc.setTextColor(51, 65, 85);
  doc.text(`Remarks: ${safeAscii(log.comments || 'Routine scheduled compliance servicing completed satisfactorily.')}`, margin + 4, execY + 46, { maxWidth: contentWidth - 8 });

  // Signatures Block
  const sigY = 186;
  const halfW = (contentWidth - 6) / 2;
  doc.setDrawColor(203, 213, 225);
  doc.rect(margin, sigY, halfW, 48);
  doc.rect(margin + halfW + 6, sigY, halfW, 48);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('CLIENT / FACILITY SIGN-OFF', margin + 4, sigY + 7);
  doc.text('WINGI AUTHORIZED COMPLIANCE STAMP', margin + halfW + 10, sigY + 7);

  const hasClientSig = embedSignatureImage(doc, log.clientSignature, margin + 6, sigY + 10, 48, 22);
  if (!hasClientSig) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      log.isSigned === false
        ? `Unsigned Reason: ${safeAscii(log.unsignedReasonCategory || 'Facility representative unavailable')}`
        : 'Electronically Logged & Verified',
      margin + 4,
      sigY + 22,
      { maxWidth: halfW - 8 }
    );
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text(`Signee: ${safeAscii(log.clientSigneeName || clientNameRaw)}`, margin + 4, sigY + 39);
  doc.text(`Signed At: ${safeAscii(log.signedAt ? log.signedAt.slice(0, 16).replace('T', ' ') : effDate)}`, margin + 4, sigY + 44.5);

  const stampX = margin + halfW + 10;
  doc.setDrawColor(16, 185, 129);
  doc.setFillColor(236, 253, 245);
  doc.roundedRect(stampX, sigY + 12, halfW - 16, 22, 2, 2, 'FD');
  doc.setTextColor(6, 95, 70);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('WINGI OPERATIONS VERIFIED', stampX + (halfW - 16) / 2, sigY + 21, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text('Municipality Waste Removal Compliance', stampX + (halfW - 16) / 2, sigY + 28, { align: 'center' });

  // Compliance Attestation Footer
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, 242, contentWidth, 26, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('COMPLIANCE ATTESTATION', margin + 4, 248);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(
    'This official compliance certificate confirms that all servicing and grease trap waste removal were executed in accordance with UAE Municipality Food Control and Tadweer Environmental Regulations. Accompanying service photographs are archived alongside this certificate.',
    margin + 4,
    254,
    { maxWidth: contentWidth - 8 }
  );

  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Wingi Compliance Archive  |  Log ID: ${safeAscii(log.id || certId)}  |  Generated: ${new Date().toISOString()}`,
    pageWidth / 2,
    279,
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
