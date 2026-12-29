import {
  BillingRecord,
  Client,
  ExtraService,
  InvoiceLineItem,
  ServiceRequest,
} from '../types';
import { formatInvoiceRef } from './invoiceUtils';

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

export interface PendingCarryForwardInvoice {
  invoiceId: string;
  invoiceRef: string;
  billingPeriod: string;
  dueDate: string;
  originalAmountDue: number;
  amountPaid: number;
  outstandingAmount: number;
  isPartiallyPaid: boolean;
  reasonEn: string;
  reasonAr: string;
}

export interface PendingExtraVisitCharge {
  id: string;
  source: 'extra_service' | 'service_request';
  type: 'extra_visit' | 'emergency_visit';
  date: string;
  title: string;
  titleAr: string;
  reason: string;
  reasonAr: string;
  netAmountExclVat: number;
  vatAmount: number;
  totalAmountInclVat: number;
}

export interface DetailedInvoiceBreakdown {
  lineItems: InvoiceLineItem[];
  currentNetExclVat: number;
  currentVatAmount: number;
  currentTotalInclVat: number;
  carriedForwardAmount: number;
  carriedForwardFromInvoiceIds: string[];
  extraChargesTotal: number;
  includedExtraServiceIds: string[];
  includedServiceRequestIds: string[];
  grandTotalDue: number;
}

/**
 * Finds all previous invoices for a client that still have an unpaid balance
 * and have NOT yet been carried forward onto a newer invoice.
 */
export function getPendingCarryForwardInvoices(
  clientId: string,
  billingRecords: BillingRecord[],
  excludeInvoiceId?: string
): PendingCarryForwardInvoice[] {
  if (!clientId) return [];
  const results: PendingCarryForwardInvoice[] = [];

  for (const r of billingRecords) {
    if (!r.id || r.id === excludeInvoiceId) continue;
    if (r.isFranchiseInvoice) continue;
    if (r.clientId !== clientId) continue;
    if (r.status === 'paid') continue;
    if (r.carriedForwardToInvoiceId) continue; // Already rolled into another invoice

    const amountDue = round2(Number(r.amountDue) || 0);
    const amountPaid = round2(Number(r.amountPaid) || 0);
    const outstanding = round2(amountDue - amountPaid);
    if (outstanding <= 0.01) continue;

    const ref = formatInvoiceRef(r);
    const isPartial = amountPaid > 0.01;
    const customReason = (r.partialPaymentReason || '').trim();

    results.push({
      invoiceId: r.id,
      invoiceRef: ref,
      billingPeriod: r.billingPeriod || r.dueDate || 'Previous Period',
      dueDate: r.dueDate || '',
      originalAmountDue: amountDue,
      amountPaid,
      outstandingAmount: outstanding,
      isPartiallyPaid: isPartial,
      reasonEn: isPartial
        ? `Remaining balance after partial payment of AED ${amountPaid.toLocaleString(undefined, { minimumFractionDigits: 2 })} out of AED ${amountDue.toLocaleString(undefined, { minimumFractionDigits: 2 })} on Invoice #${ref} (${r.billingPeriod || r.dueDate}).${customReason ? ` Note: ${customReason}` : ''}`
        : `Unpaid balance carried forward from Invoice #${ref} (${r.billingPeriod || r.dueDate}, Due: ${r.dueDate || '—'}).${customReason ? ` Note: ${customReason}` : ''}`,
      reasonAr: isPartial
        ? `الرصيد المتبقي بعد سداد جزئي بقيمة ${amountPaid.toLocaleString(undefined, { minimumFractionDigits: 2 })} د.إ من أصل ${amountDue.toLocaleString(undefined, { minimumFractionDigits: 2 })} د.إ على الفاتورة #${ref} (${r.billingPeriod || r.dueDate}).${customReason ? ` ملاحظة: ${customReason}` : ''}`
        : `رصيد غير مدفوع مرحّل من الفاتورة #${ref} (${r.billingPeriod || r.dueDate}، الاستحقاق: ${r.dueDate || '—'}).${customReason ? ` ملاحظة: ${customReason}` : ''}`,
    });
  }

  // Partially paid first, then oldest due date first
  results.sort((a, b) => {
    if (a.isPartiallyPaid !== b.isPartiallyPaid) return a.isPartiallyPaid ? -1 : 1;
    return (a.dueDate || '').localeCompare(b.dueDate || '');
  });

  return results;
}

/**
 * Finds all pending extra visits (from `extra_services`) and completed
 * emergency/urgent/paid `service_requests` not yet billed on an invoice.
 */
export function getPendingExtraVisitsForClient(
  clientId: string,
  extraServices: ExtraService[],
  serviceRequests: ServiceRequest[],
  paysVat: boolean
): PendingExtraVisitCharge[] {
  if (!clientId) return [];
  const items: PendingExtraVisitCharge[] = [];

  // 1. Pending extra_services not yet issued as separate invoices or added to a bill
  for (const ex of extraServices) {
    if (!ex.id || ex.clientId !== clientId) continue;
    if (ex.invoiceIssued || ex.invoiceId) continue;
    if (ex.status === 'invoiced' || ex.status === 'paid') continue;

    const isEmerg = /emerg|urgent|overflow|block|طارئ|طوارئ/i.test(`${ex.serviceName} ${ex.notes || ''}`);
    const baseNet = round2(Number(ex.priceExclTax) || 0);
    const totalStored = round2(Number(ex.totalPrice) || 0);

    let net = baseNet;
    let vat = 0;
    let total = totalStored;

    if (paysVat) {
      if (net > 0) {
        vat = typeof ex.vatAmount === 'number' && ex.vatAmount >= 0 ? round2(ex.vatAmount) : round2(net * 0.05);
        total = round2(net + vat);
      } else if (total > 0) {
        net = round2(total / 1.05);
        vat = round2(total - net);
      }
    } else {
      net = baseNet > 0 ? baseNet : totalStored;
      vat = 0;
      total = net;
    }

    if (total <= 0) continue;

    const cleanNote = (ex.notes || '').trim();
    items.push({
      id: ex.id,
      source: 'extra_service',
      type: isEmerg ? 'emergency_visit' : 'extra_visit',
      date: ex.date || '',
      title: isEmerg ? `Emergency Visit: ${ex.serviceName}` : `Extra Visit: ${ex.serviceName}`,
      titleAr: isEmerg ? `زيارة طارئة: ${ex.serviceName}` : `زيارة إضافية: ${ex.serviceName}`,
      reason: cleanNote || (isEmerg ? 'Unscheduled emergency service requested outside contract.' : 'Additional out-of-contract service.'),
      reasonAr: cleanNote || (isEmerg ? 'خدمة طارئة خارج العقد.' : 'خدمة إضافية خارج العقد.'),
      netAmountExclVat: net,
      vatAmount: vat,
      totalAmountInclVat: total,
    });
  }

  // 2. Completed emergency / urgent / paid service_requests not yet billed on an invoice
  for (const req of serviceRequests) {
    if (!req.id || req.clientId !== clientId) continue;
    if (req.addedToInvoiceId) continue;
    if (req.status === 'cancelled' || req.status === 'rejected') continue;
    const isEmergencyOrUrgent = req.priority === 'emergency' || req.priority === 'urgent';
    const hasQuote = Number(req.quotedPrice) > 0;
    if (!isEmergencyOrUrgent && !req.isPaidService && !hasQuote) continue;
    // Default only roll in completed visits or explicitly priced ones ready to bill
    if (req.status !== 'completed' && !hasQuote) continue;

    const quotedGross = round2(Number(req.quotedPrice) || 0);
    if (quotedGross <= 0) continue;

    const net = paysVat ? round2(quotedGross / 1.05) : quotedGross;
    const vat = paysVat ? round2(quotedGross - net) : 0;
    const reqDate = (req.completedAt || req.preferredDate || req.createdAt || '').slice(0, 10);
    const isEmerg = req.priority === 'emergency';
    const reasonText =
      (req.pricingNote || '').trim() ||
      (req.notes || '').trim() ||
      (req.adminNotes || '').trim() ||
      (isEmerg ? 'Emergency call-out requested by client.' : 'Extra service request billed outside contract.');

    items.push({
      id: req.id,
      source: 'service_request',
      type: isEmerg ? 'emergency_visit' : 'extra_visit',
      date: reqDate,
      title: isEmerg
        ? `Emergency Visit: ${req.serviceType}${req.requestNumber ? ` (${req.requestNumber})` : ''}`
        : `Extra Visit: ${req.serviceType}${req.requestNumber ? ` (${req.requestNumber})` : ''}`,
      titleAr: isEmerg
        ? `زيارة طارئة: ${req.serviceType}${req.requestNumber ? ` (${req.requestNumber})` : ''}`
        : `زيارة إضافية: ${req.serviceType}${req.requestNumber ? ` (${req.requestNumber})` : ''}`,
      reason: reasonText,
      reasonAr: reasonText,
      netAmountExclVat: net,
      vatAmount: vat,
      totalAmountInclVat: quotedGross,
    });
  }

  items.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  return items;
}

/**
 * Builds the full itemized invoice breakdown combining:
 *  1. Base Contract Service (taxed with 5% VAT when paysVat is true)
 *  2. Pending Extra & Emergency Visits (taxed with 5% VAT when paysVat is true)
 *  3. Carried-Forward Outstanding Balance from previous invoices (NO VAT re-applied!)
 */
export function buildDetailedInvoiceBreakdown(params: {
  client?: Client | null;
  baseAmountInclVat: number; // Gross base amount (or net if !paysVat)
  baseDescription: string;
  baseDescriptionAr?: string;
  baseReason?: string;
  billingPeriod: string;
  paysVat: boolean;
  carryForwardItems?: PendingCarryForwardInvoice[];
  extraVisitItems?: PendingExtraVisitCharge[];
}): DetailedInvoiceBreakdown {
  const {
    client,
    baseAmountInclVat,
    baseDescription,
    baseDescriptionAr,
    baseReason,
    billingPeriod,
    paysVat,
    carryForwardItems = [],
    extraVisitItems = [],
  } = params;

  const lineItems: InvoiceLineItem[] = [];

  // 1. Base Service Line
  const baseGross = round2(Math.max(0, Number(baseAmountInclVat) || 0));
  if (baseGross > 0) {
    const baseNet = paysVat ? round2(baseGross / 1.05) : baseGross;
    const baseVat = paysVat ? round2(baseGross - baseNet) : 0;
    lineItems.push({
      id: 'base_service',
      type: 'base_service',
      description: baseDescription || `${client?.serviceType || 'Grease Trap Cleaning'} — ${billingPeriod}`,
      descriptionAr: baseDescriptionAr || `خدمة ${client?.serviceType || 'تنظيف مصائد الدهون'} — ${billingPeriod}`,
      reason: baseReason || `Scheduled contract service (${billingPeriod})`,
      quantity: 1,
      unitPrice: baseNet,
      netAmountExclVat: baseNet,
      vatAmount: baseVat,
      totalAmountInclVat: baseGross,
      vatRate: paysVat ? 0.05 : 0,
      isVatApplicable: paysVat,
    });
  }

  // 2. Extra / Emergency Visit Lines (VAT applies if client pays VAT)
  let extraChargesTotal = 0;
  const includedExtraServiceIds: string[] = [];
  const includedServiceRequestIds: string[] = [];

  for (const ex of extraVisitItems) {
    lineItems.push({
      id: `${ex.source}_${ex.id}`,
      type: ex.type,
      description: ex.title,
      descriptionAr: ex.titleAr,
      reason: ex.reason,
      referenceId: ex.id,
      referenceLabel: ex.date || undefined,
      serviceDate: ex.date || undefined,
      quantity: 1,
      unitPrice: ex.netAmountExclVat,
      netAmountExclVat: ex.netAmountExclVat,
      vatAmount: ex.vatAmount,
      totalAmountInclVat: ex.totalAmountInclVat,
      vatRate: paysVat ? 0.05 : 0,
      isVatApplicable: paysVat,
    });
    extraChargesTotal = round2(extraChargesTotal + ex.totalAmountInclVat);
    if (ex.source === 'extra_service') includedExtraServiceIds.push(ex.id);
    if (ex.source === 'service_request') includedServiceRequestIds.push(ex.id);
  }

  // Current period taxable totals (base + extra/emergency visits only)
  const currentNetExclVat = round2(
    lineItems.reduce((s, li) => s + (Number(li.netAmountExclVat) || 0), 0)
  );
  const currentVatAmount = round2(
    lineItems.reduce((s, li) => s + (Number(li.vatAmount) || 0), 0)
  );
  const currentTotalInclVat = round2(currentNetExclVat + currentVatAmount);

  // 3. Carried-Forward Outstanding Balance Lines (VAT already charged on original invoice!)
  let carriedForwardAmount = 0;
  const carriedForwardFromInvoiceIds: string[] = [];

  for (const cf of carryForwardItems) {
    lineItems.push({
      id: `cf_${cf.invoiceId}`,
      type: 'outstanding_balance',
      description: cf.isPartiallyPaid
        ? `Outstanding Balance — Partial Payment (#${cf.invoiceRef})`
        : `Previous Unpaid Balance (#${cf.invoiceRef})`,
      descriptionAr: cf.isPartiallyPaid
        ? `رصيد متبقي بعد دفع جزئي (#${cf.invoiceRef})`
        : `رصيد غير مدفوع مرحّل (#${cf.invoiceRef})`,
      reason: cf.reasonEn,
      referenceId: cf.invoiceId,
      referenceLabel: `#${cf.invoiceRef} (${cf.billingPeriod})`,
      serviceDate: cf.dueDate || undefined,
      quantity: 1,
      unitPrice: cf.outstandingAmount,
      netAmountExclVat: cf.outstandingAmount,
      vatAmount: 0,
      totalAmountInclVat: cf.outstandingAmount,
      vatRate: 0,
      isVatApplicable: false,
    });
    carriedForwardAmount = round2(carriedForwardAmount + cf.outstandingAmount);
    carriedForwardFromInvoiceIds.push(cf.invoiceId);
  }

  const grandTotalDue = round2(currentTotalInclVat + carriedForwardAmount);

  return {
    lineItems,
    currentNetExclVat,
    currentVatAmount,
    currentTotalInclVat,
    carriedForwardAmount,
    carriedForwardFromInvoiceIds,
    extraChargesTotal,
    includedExtraServiceIds,
    includedServiceRequestIds,
    grandTotalDue,
  };
}

/**
 * Computes itemized invoice totals from any BillingRecord (supporting legacy records
 * without `lineItems` as well as new detailed itemized invoices).
 */
export function getInvoiceSummaryMetrics(record: BillingRecord): {
  hasLineItems: boolean;
  hasCarryForward: boolean;
  hasExtraVisits: boolean;
  currentServicesNet: number;
  currentServicesVat: number;
  currentServicesTotal: number;
  carriedForwardTotal: number;
  extraVisitsTotal: number;
  grandTotal: number;
} {
  const isTaxIncl =
    record.showCompanyTrn !== false && (record.isTaxIncluded !== false || record.paysVat === true);
  const items = Array.isArray(record.lineItems) && record.lineItems.length > 0 ? record.lineItems : [];

  if (items.length === 0) {
    const gross = round2(Number(record.amountDue) || 0);
    const cf = round2(Number(record.carriedForwardAmount) || 0);
    const currentGross = round2(Math.max(0, gross - cf));
    const net =
      typeof record.totalAmountExclVat === 'number' && record.totalAmountExclVat > 0 && cf === 0
        ? round2(record.totalAmountExclVat)
        : isTaxIncl
        ? round2(currentGross / 1.05)
        : currentGross;
    const vat =
      typeof record.vatAmount === 'number' && record.vatAmount >= 0 && isTaxIncl && cf === 0
        ? round2(record.vatAmount)
        : isTaxIncl
        ? round2(currentGross - net)
        : 0;
    return {
      hasLineItems: false,
      hasCarryForward: cf > 0.01,
      hasExtraVisits: false,
      currentServicesNet: net,
      currentServicesVat: vat,
      currentServicesTotal: currentGross,
      carriedForwardTotal: cf,
      extraVisitsTotal: round2(Number(record.extraChargesTotal) || 0),
      grandTotal: gross,
    };
  }

  let currentServicesNet = 0;
  let currentServicesVat = 0;
  let currentServicesTotal = 0;
  let carriedForwardTotal = 0;
  let extraVisitsTotal = 0;
  let hasExtraVisits = false;

  for (const li of items) {
    const liTotal = round2(Number(li.totalAmountInclVat) || 0);
    if (li.type === 'outstanding_balance') {
      carriedForwardTotal = round2(carriedForwardTotal + liTotal);
    } else {
      currentServicesNet = round2(currentServicesNet + (Number(li.netAmountExclVat) || 0));
      currentServicesVat = round2(currentServicesVat + (Number(li.vatAmount) || 0));
      currentServicesTotal = round2(currentServicesTotal + liTotal);
      if (li.type === 'extra_visit' || li.type === 'emergency_visit') {
        extraVisitsTotal = round2(extraVisitsTotal + liTotal);
        hasExtraVisits = true;
      }
    }
  }

  return {
    hasLineItems: true,
    hasCarryForward: carriedForwardTotal > 0.01,
    hasExtraVisits,
    currentServicesNet,
    currentServicesVat,
    currentServicesTotal,
    carriedForwardTotal,
    extraVisitsTotal,
    grandTotal: round2(currentServicesTotal + carriedForwardTotal),
  };
}
