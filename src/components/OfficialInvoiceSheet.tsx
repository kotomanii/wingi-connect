import React from 'react';
import WingiLogo from './WingiLogo';
import { BillingRecord, Client, FranchiseInvoiceBranchItem, InvoiceLineItem } from '../types';
import { formatInvoiceRef } from '../utils/invoiceUtils';
import { getInvoiceSummaryMetrics } from '../utils/invoiceRolloverUtils';
import { isValidSignatureDataUrl } from '../firebase';
import { formatFrequencyLabel } from '../utils/scheduleEngine';

export interface OfficialInvoiceSheetProps {
  record: BillingRecord;
  clients?: Client[];
  matchedClient?: Client | null;
  viewMode?: 'client' | 'accountant' | 'collection_receipt';
  lang?: 'en' | 'ar';
  signatureMode?: 'physical' | 'digital';
  issuerSignature?: string;
  issuerSignerName?: string;
  clientSignature?: string;
  clientSignerName?: string;
  logoDataUrl?: string;
  isExport?: boolean;
}

const fmtCurrency = (val: number) =>
  Number(val || 0).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

export default function OfficialInvoiceSheet({
  record,
  clients = [],
  matchedClient: explicitClient = null,
  viewMode = 'client',
  lang = 'en',
  signatureMode,
  issuerSignature,
  issuerSignerName,
  clientSignature,
  clientSignerName,
  logoDataUrl,
  isExport = false,
}: OfficialInvoiceSheetProps) {
  const isAr = lang === 'ar';
  const currencyUnit = isAr ? 'د.إ' : 'AED';

  const matchedClient = record.isFranchiseInvoice
    ? null
    : explicitClient ||
      clients.find((c) => c.id === record.clientId) ||
      clients.find(
        (c) =>
          Boolean(c.name && record.clientName) &&
          c.name.trim().toLowerCase() === (record.clientName || '').trim().toLowerCase()
      ) ||
      null;

  const rawIssuerSig = issuerSignature !== undefined ? issuerSignature : record.issuerSignature;
  const rawClientSig = clientSignature !== undefined ? clientSignature : record.clientSignature;
  const validIssuerSig = isValidSignatureDataUrl(rawIssuerSig) ? rawIssuerSig : undefined;
  const validClientSig = isValidSignatureDataUrl(rawClientSig) ? rawClientSig : undefined;

  const effectiveSigMode: 'physical' | 'digital' =
    signatureMode ??
    (record.signatureType || (validIssuerSig || validClientSig ? 'digital' : 'physical'));

  const resolvedIssuerSigner =
    issuerSignerName ||
    record.issuerSignerName ||
    record.dispatchedToCollector ||
    (isAr ? 'المفوض بالتوقيع' : 'Authorized Signatory');

  // Resolve Parent Company Name explicitly (never displayed as a branch)
  const resolvedFranchiseId = (record.franchiseId || matchedClient?.franchiseId || '').trim();
  const resolvedParentCompanyName = (
    record.franchiseName ||
    matchedClient?.franchiseName ||
    (record.isFranchiseInvoice ? record.clientName : '') ||
    ''
  ).trim();

  const isFranchiseContext = Boolean(
    record.isFranchiseInvoice ||
      (record.franchiseBranches && record.franchiseBranches.length > 0) ||
      matchedClient?.isFranchise ||
      resolvedParentCompanyName
  );

  const resolvedClientSigner =
    clientSignerName ||
    record.clientSignerName ||
    (record.isFranchiseInvoice && resolvedParentCompanyName
      ? resolvedParentCompanyName
      : matchedClient?.nameAr || matchedClient?.name || record.clientName || 'Client');

  const resolvedClientTrn = (record.clientTrn || matchedClient?.vatNumber || '').trim();

  const shouldShowCompanyTrn =
    record.showCompanyTrn !== false && (record.isTaxIncluded !== false || record.paysVat === true);
  const isTaxIncl =
    record.showCompanyTrn !== false && (record.isTaxIncluded !== false || record.paysVat === true);

  let trnNumber = '100483928100003';
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      trnNumber = localStorage.getItem('wingi_setting_company_trn') || trnNumber;
    }
  } catch (_) {}

  const invoiceMetrics = React.useMemo(() => getInvoiceSummaryMetrics(record), [record]);
  const detailedLineItems: InvoiceLineItem[] = React.useMemo(
    () => (Array.isArray(record.lineItems) ? record.lineItems : []),
    [record.lineItems]
  );

  const totalAmount = Number(record.amountDue) || 0;
  const netAmount = invoiceMetrics.currentServicesNet;
  const vatAmount = isTaxIncl ? invoiceMetrics.currentServicesVat : 0;
  const currentServicesTotal = invoiceMetrics.currentServicesTotal;
  const carriedForwardTotal = invoiceMetrics.carriedForwardTotal;
  const paidAmount =
    viewMode === 'collection_receipt' ? totalAmount : Number(record.amountPaid) || 0;
  const balanceRemaining =
    viewMode === 'collection_receipt' ? 0 : Math.max(0, totalAmount - paidAmount);

  // Connected franchise branches from client register
  const networkBranches = React.useMemo(() => {
    if (!isFranchiseContext) return [];
    const fIdLower = resolvedFranchiseId.toLowerCase();
    const fNameLower = resolvedParentCompanyName.toLowerCase();
    return clients.filter((c) => {
      if (fIdLower && (c.franchiseId || '').trim().toLowerCase() === fIdLower) return true;
      if (fNameLower && (c.franchiseName || '').trim().toLowerCase() === fNameLower) return true;
      return false;
    });
  }, [clients, isFranchiseContext, resolvedFranchiseId, resolvedParentCompanyName]);

  // Itemized connected branches breakdown (stored explicitly on consolidated invoices,
  // or derived when the client/record is billed at franchise level)
  const itemizedBranches: FranchiseInvoiceBranchItem[] = React.useMemo(() => {
    if (Array.isArray(record.franchiseBranches) && record.franchiseBranches.length > 0) {
      return record.franchiseBranches;
    }
    if (
      (record.isFranchiseInvoice || matchedClient?.billingResponsible === 'franchise_level') &&
      networkBranches.length > 0
    ) {
      return networkBranches.map((b) => {
        const freqNum = Math.max(1, parseInt(String(b.frequency || '1'), 10) || 1);
        let unitNet = 0;
        if (typeof b.monthlyAmountExclTax === 'number' && b.monthlyAmountExclTax > 0) {
          unitNet = Math.round(b.monthlyAmountExclTax * 100) / 100;
        } else if (typeof b.monthlyAmountInclTax === 'number' && b.monthlyAmountInclTax > 0) {
          unitNet = isTaxIncl
            ? Math.round((b.monthlyAmountInclTax / 1.05) * 100) / 100
            : Math.round(b.monthlyAmountInclTax * 100) / 100;
        } else {
          const fallbackMonthly = Number(b.monthlyAmountTyped) || Number(b.pricePerClean || 0) * freqNum;
          unitNet =
            b.monthlyAmountTaxType === 'tax_included' && isTaxIncl
              ? Math.round((fallbackMonthly / 1.05) * 100) / 100
              : Math.round(fallbackMonthly * 100) / 100;
        }
        const unitVat = isTaxIncl ? Math.round(unitNet * 0.05 * 100) / 100 : 0;
        const unitTotal = Math.round((unitNet + unitVat) * 100) / 100;
        return {
          clientId: b.id || '',
          branchName: b.branchName || b.name || 'Branch',
          clientName: b.name || '',
          nameAr: b.nameAr,
          location: b.location,
          phone: b.phone,
          vatNumber: b.vatNumber || resolvedClientTrn || '',
          serviceType: b.serviceType || record.serviceName || 'GTC',
          frequency: b.frequency || '1',
          billingPeriod: record.billingPeriod,
          netAmountExclVat: unitNet,
          vatAmount: unitVat,
          totalAmountInclVat: unitTotal,
          serviceDescription: `${b.serviceType || 'Grease Trap Cleaning'} — ${formatFrequencyLabel(b.frequency, lang)}`,
        };
      });
    }
    return [];
  }, [
    record.franchiseBranches,
    record.isFranchiseInvoice,
    record.billingPeriod,
    record.serviceName,
    matchedClient?.billingResponsible,
    networkBranches,
    isTaxIncl,
    resolvedClientTrn,
    lang,
  ]);

  const uniqueServiceTypes = React.useMemo(() => {
    if (itemizedBranches.length > 0) {
      return Array.from(new Set(itemizedBranches.map((b) => b.serviceType).filter(Boolean))).join(', ');
    }
    return (
      record.serviceName ||
      matchedClient?.serviceType ||
      (isAr ? 'تنظيف مصائد الدهون' : 'Grease Trap Cleaning')
    );
  }, [itemizedBranches, record.serviceName, matchedClient?.serviceType, isAr]);

  const uniqueFrequencies = React.useMemo(() => {
    if (itemizedBranches.length > 0) {
      return Array.from(
        new Set(itemizedBranches.map((b) => formatFrequencyLabel(b.frequency, lang)).filter(Boolean))
      ).join(' · ');
    }
    if (matchedClient?.frequency) {
      return formatFrequencyLabel(matchedClient.frequency, lang);
    }
    return isAr ? 'حسب العقد' : 'Per Contract';
  }, [itemizedBranches, matchedClient?.frequency, lang, isAr]);

  const issueDateStr =
    record.invoiceDate ||
    (record.createdAt ? record.createdAt.substring(0, 10) : new Date().toISOString().substring(0, 10));

  const documentTitle = isAr ? 'فاتورة ضريبية' : 'Tax Invoice';

  const statusText =
    viewMode === 'collection_receipt' || record.status === 'paid'
      ? isAr
        ? 'مسددة'
        : 'PAID'
      : record.status === 'late'
      ? isAr
        ? 'متأخرة'
        : 'OVERDUE'
      : isAr
      ? 'مستحقة'
      : 'UNPAID';

  // Suppress legacy auto-generated boilerplate notes on the invoice sheet
  const cleanNotes = React.useMemo(() => {
    const raw = (record.notes || '').trim();
    if (!raw) return '';
    if (/^Consolidated Tax Invoice for Parent Company\b/i.test(raw)) return '';
    return raw;
  }, [record.notes]);

  return (
    <div className="space-y-5 text-slate-900 bg-white" dir={isAr ? 'rtl' : 'ltr'}>
      {/* Clean UAE Tax Invoice Header */}
      <div className="border-b-2 border-slate-900 pb-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <WingiLogo
            size="sm"
            showTagline={false}
            isLink={!isExport}
            srcOverride={logoDataUrl}
            className="shrink-0"
          />
          <div className="space-y-0.5 text-xs">
            <h1 className="text-sm sm:text-base font-black text-slate-950 uppercase tracking-tight">
              {isAr
                ? 'وينجي لتنظيف مصائد الدهون وإزالة النفايات ذ.م.م - ش.ش.و'
                : 'WINGI For Grease Traps Cleaning & Wastes Removal L.L.C -S.P.C'}
            </h1>
            <p className="text-[11px] font-medium text-slate-700">
              {isAr ? 'العين، أبوظبي، الإمارات العربية المتحدة' : 'Al Ain, Abu Dhabi, UAE'} · +971 54 305 6752 · info@wingico.com
            </p>
            {shouldShowCompanyTrn && (
              <p className="text-[11px] font-mono font-bold text-slate-950 pt-0.5">
                {isAr ? `الرقم الضريبي (TRN): ${trnNumber}` : `TRN: ${trnNumber}`}
              </p>
            )}
          </div>
        </div>

        <div className={`${isAr ? 'text-right sm:text-left' : 'text-left sm:text-right'} shrink-0`}>
          <h2 className="text-xl sm:text-2xl font-black uppercase tracking-tight text-slate-950">
            {documentTitle}
          </h2>
          <div className="flex sm:justify-end items-center gap-2 mt-1">
            <span className="font-mono text-xs font-bold text-slate-700">
              #{formatInvoiceRef(record)}
            </span>
            <span
              className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${
                viewMode === 'collection_receipt' || record.status === 'paid'
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                  : record.status === 'late'
                  ? 'border-rose-300 bg-rose-50 text-rose-800'
                  : 'border-amber-300 bg-amber-50 text-amber-900'
              }`}
            >
              {statusText}
            </span>
          </div>
        </div>
      </div>

      {/* Billed To & UAE Tax Invoice Details */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        {/* Customer / Parent Company Box */}
        <div className="border border-slate-300 rounded-lg p-3.5 space-y-1.5">
          <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-950">
            {isAr ? 'فاتورة إلى' : 'Bill To'}
          </div>

          {isFranchiseContext && resolvedParentCompanyName ? (
            <>
              <div>
                <div className="text-[10.5px] font-bold uppercase tracking-wide text-slate-900">
                  {isAr ? 'الشركة الأم' : 'Parent Company'}
                </div>
                <div className="text-sm font-black text-slate-950">
                  {resolvedParentCompanyName}
                </div>
              </div>
              {!record.isFranchiseInvoice && matchedClient && (
                <div className="text-xs text-slate-900">
                  <span className="font-bold">{isAr ? 'الفرع:' : 'Branch:'}</span>{' '}
                  <span className="font-bold">{matchedClient.branchName || matchedClient.name}</span>
                </div>
              )}
            </>
          ) : (
            <div className="text-sm font-black text-slate-950">
              {record.clientName}
              {matchedClient?.nameAr ? ` (${matchedClient.nameAr})` : ''}
            </div>
          )}

          {resolvedClientTrn && (
            <div className="text-[11px] font-mono text-slate-900">
              <span className="font-bold text-slate-900">
                {isAr ? 'الرقم الضريبي للعميل (TRN):' : 'TRN:'}{' '}
              </span>
              <span className="font-bold text-slate-950">{resolvedClientTrn}</span>
            </div>
          )}

          {(record.clientLocation || matchedClient?.location) && (
            <div className="text-[11px] font-normal text-slate-700">
              {record.clientLocation || matchedClient?.location}
            </div>
          )}
          {(record.clientPhone || matchedClient?.phone) && (
            <div className="text-[11px] font-mono text-slate-700">
              {record.clientPhone || matchedClient?.phone}
            </div>
          )}
        </div>

        {/* Key UAE Tax Invoice Fields */}
        <div className="border border-slate-300 rounded-lg p-3.5 grid grid-cols-2 gap-x-4 gap-y-2.5 text-[11px] content-start">
          <div>
            <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-900">
              {isAr ? 'تاريخ الفاتورة' : 'Invoice Date'}
            </span>
            <span className="font-mono font-bold text-slate-950">{issueDateStr}</span>
          </div>
          <div>
            <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-900">
              {isAr ? 'تاريخ الاستحقاق' : 'Due Date'}
            </span>
            <span className="font-mono font-bold text-slate-950">{record.dueDate || '—'}</span>
          </div>
          <div>
            <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-900">
              {isAr ? 'فترة الفوترة' : 'Billing Period'}
            </span>
            <span className="font-bold text-slate-950">{record.billingPeriod || '—'}</span>
          </div>
          <div>
            <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-900">
              {isAr ? 'طريقة الدفع' : 'Payment'}
            </span>
            <span className="font-semibold text-slate-900">
              {(record.paymentType || 'postpaid') === 'prepaid'
                ? isAr
                  ? 'مسبق'
                  : 'Prepaid'
                : isAr
                ? 'آجل'
                : 'Postpaid'}
              {record.paidDate ? ` · ${record.paidDate}` : ''}
            </span>
          </div>
          {itemizedBranches.length === 0 && (
            <>
              <div>
                <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-900">
                  {isAr ? 'نوع الخدمة' : 'Service Type'}
                </span>
                <span className="font-semibold text-slate-950">{uniqueServiceTypes}</span>
              </div>
              <div>
                <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-900">
                  {isAr ? 'التكرار' : 'Frequency'}
                </span>
                <span className="font-semibold text-slate-950">{uniqueFrequencies}</span>
              </div>
            </>
          )}
          {record.serviceDate && (
            <div className="col-span-2">
              <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-900">
                {isAr ? 'تاريخ التوريد' : 'Supply Date'}
              </span>
              <span className="font-mono font-semibold text-slate-950">{record.serviceDate}</span>
            </div>
          )}
        </div>
      </div>

      {/* UAE Tax Invoice Line Items Table */}
      <div className="overflow-x-auto border border-slate-300 rounded-lg">
        {itemizedBranches.length > 0 ? (
          <table className="w-full text-start text-[11px] border-collapse">
            <thead>
              <tr className="bg-slate-100 text-slate-950 border-b-2 border-slate-900 text-[10px] font-extrabold uppercase tracking-wider [print-color-adjust:exact]">
                <th className="px-2.5 py-2.5 text-start font-extrabold">#</th>
                <th className="px-2.5 py-2.5 text-start font-extrabold">
                  {isAr ? 'الفرع' : 'Branch'}
                </th>
                <th className="px-2.5 py-2.5 text-start font-extrabold">
                  {isAr ? 'الرقم الضريبي' : 'TRN'}
                </th>
                <th className="px-2.5 py-2.5 text-start font-extrabold">
                  {isAr ? 'الخدمة والتكرار' : 'Service & Frequency'}
                </th>
                <th className="px-2.5 py-2.5 text-start font-extrabold">
                  {isAr ? 'الفترة' : 'Period'}
                </th>
                <th className="px-2.5 py-2.5 text-start font-extrabold">
                  {isAr ? 'البيان' : 'Description'}
                </th>
                <th className="px-2.5 py-2.5 text-end font-extrabold">
                  {isAr ? 'قبل الضريبة' : `Net (${currencyUnit})`}
                </th>
                <th className="px-2.5 py-2.5 text-end font-extrabold">
                  {isAr ? 'ضريبة 5%' : 'VAT 5%'}
                </th>
                <th className="px-2.5 py-2.5 text-end font-extrabold">
                  {isAr ? 'الإجمالي' : `Total (${currencyUnit})`}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white">
              {itemizedBranches.map((b, idx) => {
                const matchedBranchClient = clients.find(
                  (c) => Boolean(c.id && b.clientId) && c.id === b.clientId
                );
                const officialRegisteredName = (
                  isAr
                    ? b.nameAr || matchedBranchClient?.nameAr || matchedBranchClient?.name || b.clientName
                    : matchedBranchClient?.name || b.clientName
                )?.trim() || '';
                let rawBranchName = (b.branchName || matchedBranchClient?.branchName || '').trim();
                const rawLocation = (b.location || matchedBranchClient?.location || '').trim();

                if (rawBranchName && rawLocation) {
                  const locSuffixRegex = new RegExp(`\\s*\\(${rawLocation.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)\\s*$`, 'i');
                  rawBranchName = rawBranchName.replace(locSuffixRegex, '').trim();
                }

                const showLocationSeparately =
                  Boolean(rawLocation) &&
                  (!rawBranchName || !rawBranchName.toLowerCase().includes(rawLocation.toLowerCase()));

                return (
                  <tr key={`${b.clientId}_${idx}`} className="align-top">
                    <td className="px-2.5 py-2 font-mono font-semibold text-slate-700">{idx + 1}</td>
                    <td className="px-2.5 py-2 min-w-[150px]">
                      {officialRegisteredName && (
                        <div className="text-[9.5px] font-bold text-slate-800 leading-tight">
                          {officialRegisteredName}
                        </div>
                      )}
                      <div className="text-[11px] leading-snug mt-0.5">
                        {rawBranchName ? (
                          <>
                            <span className="font-bold text-slate-950">{rawBranchName}</span>
                            {showLocationSeparately && (
                              <span className="font-normal text-slate-700"> ({rawLocation})</span>
                            )}
                          </>
                        ) : rawLocation ? (
                          <span className="font-normal text-slate-700">{rawLocation}</span>
                        ) : (
                          <span className="font-bold text-slate-950">{officialRegisteredName}</span>
                        )}
                      </div>
                    </td>
                    <td className="px-2.5 py-2 font-mono text-[10px] text-slate-800 whitespace-nowrap">
                      {b.vatNumber || resolvedClientTrn || '—'}
                    </td>
                    <td className="px-2.5 py-2 min-w-[115px]">
                      <div className="font-semibold text-slate-900">{b.serviceType}</div>
                      <div className="text-[10px] text-slate-700">
                        {formatFrequencyLabel(b.frequency, lang)}
                      </div>
                    </td>
                    <td className="px-2.5 py-2 text-[10.5px] text-slate-800 whitespace-nowrap">
                      {b.billingPeriod || record.billingPeriod || '—'}
                    </td>
                    <td className="px-2.5 py-2 text-slate-800 min-w-[125px]">
                      {b.serviceDescription || `${b.serviceType} — ${formatFrequencyLabel(b.frequency, lang)}`}
                    </td>
                    <td className="px-2.5 py-2 text-end font-mono text-slate-900 tabular-nums whitespace-nowrap">
                      {fmtCurrency(b.netAmountExclVat)}
                    </td>
                    <td className="px-2.5 py-2 text-end font-mono text-slate-800 tabular-nums whitespace-nowrap">
                      {fmtCurrency(b.vatAmount)}
                    </td>
                    <td className="px-2.5 py-2 text-end font-mono font-bold text-slate-950 tabular-nums whitespace-nowrap">
                      {fmtCurrency(b.totalAmountInclVat)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-start text-xs border-collapse">
            <thead>
              <tr className="bg-slate-100 text-slate-950 border-b-2 border-slate-900 text-[10.5px] font-extrabold uppercase tracking-wider [print-color-adjust:exact]">
                <th className="px-2.5 py-2.5 text-start font-extrabold w-8">#</th>
                <th className="px-3 py-2.5 text-start font-extrabold">
                  {isAr ? 'البيان / السبب' : 'Description & Reason'}
                </th>
                <th className="px-3 py-2.5 text-end font-extrabold">
                  {isAr ? 'قبل الضريبة' : `Net (${currencyUnit})`}
                </th>
                <th className="px-3 py-2.5 text-end font-extrabold">
                  {isAr ? 'الضريبة' : `VAT (${currencyUnit})`}
                </th>
                <th className="px-3.5 py-2.5 text-end font-extrabold">
                  {isAr ? 'الإجمالي' : `Total (${currencyUnit})`}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white">
              {detailedLineItems.length > 0 ? (
                detailedLineItems.map((li, idx) => {
                  const isCarry = li.type === 'outstanding_balance';
                  const isEmerg = li.type === 'emergency_visit';
                  const isExtra = li.type === 'extra_visit';
                  const badgeLabel = isCarry
                    ? isAr ? 'رصيد مرحّل' : 'CARRIED FORWARD'
                    : isEmerg
                    ? isAr ? 'زيارة طارئة' : 'EMERGENCY VISIT'
                    : isExtra
                    ? isAr ? 'زيارة إضافية' : 'EXTRA VISIT'
                    : isAr ? 'خدمة العقد' : 'CONTRACT';
                  const badgeCls = isCarry
                    ? 'bg-rose-50 text-rose-800 border-rose-200'
                    : isEmerg
                    ? 'bg-amber-50 text-amber-900 border-amber-300'
                    : isExtra
                    ? 'bg-sky-50 text-sky-900 border-sky-200'
                    : 'bg-slate-100 text-slate-700 border-slate-200';
                  return (
                    <tr key={li.id || `${li.type}_${idx}`} className="align-top">
                      <td className="px-2.5 py-3 font-mono font-semibold text-slate-600">
                        {idx + 1}
                      </td>
                      <td className="px-3 py-3 text-start">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`px-1.5 py-0.5 rounded border text-[9px] font-extrabold uppercase tracking-wide [print-color-adjust:exact] ${badgeCls}`}>
                            {badgeLabel}
                          </span>
                          <span className="font-bold text-slate-950">
                            {isAr && li.descriptionAr ? li.descriptionAr : li.description}
                          </span>
                        </div>
                        {li.reason && (
                          <div className="text-[11px] text-slate-700 mt-1 leading-snug">
                            <span className="font-bold text-slate-900">
                              {isAr ? 'السبب:' : 'Reason:'}
                            </span>{' '}
                            {li.reason}
                          </div>
                        )}
                        {(li.serviceDate || li.referenceLabel) && (
                          <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                            {li.referenceLabel ? `${isAr ? 'المرجع:' : 'Ref:'} ${li.referenceLabel}` : ''}
                            {li.referenceLabel && li.serviceDate ? ' · ' : ''}
                            {li.serviceDate ? `${isAr ? 'التاريخ:' : 'Date:'} ${li.serviceDate}` : ''}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3 text-end font-mono text-slate-800 tabular-nums whitespace-nowrap">
                        {fmtCurrency(li.netAmountExclVat)}
                      </td>
                      <td className="px-3 py-3 text-end font-mono text-slate-700 tabular-nums whitespace-nowrap">
                        {isCarry ? (
                          <span className="text-[10px] font-semibold text-slate-500">
                            0.00 ({isAr ? 'مرحّل' : 'Prev'})
                          </span>
                        ) : (
                          fmtCurrency(li.vatAmount)
                        )}
                      </td>
                      <td className="px-3.5 py-3 text-end font-mono font-bold text-slate-950 tabular-nums whitespace-nowrap">
                        {fmtCurrency(li.totalAmountInclVat)}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td className="px-2.5 py-3 font-mono font-semibold text-slate-600">1</td>
                  <td className="px-3 py-3 text-start">
                    <div className="font-bold text-slate-950">
                      {record.serviceName ||
                        (isAr
                          ? 'خدمات تنظيف مصائد الدهون وإزالة النفايات'
                          : 'Grease Trap Cleaning & Waste Removal')}
                    </div>
                    {record.serviceDescription && (
                      <div className="text-[11px] text-slate-600 mt-0.5">
                        {record.serviceDescription}
                      </div>
                    )}
                    <div className="text-[10px] text-slate-500 mt-1">
                      {uniqueServiceTypes} · {uniqueFrequencies} · {record.billingPeriod}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-end font-mono text-slate-800 tabular-nums whitespace-nowrap">
                    {fmtCurrency(netAmount)}
                  </td>
                  <td className="px-3 py-3 text-end font-mono text-slate-700 tabular-nums whitespace-nowrap">
                    {fmtCurrency(vatAmount)}
                  </td>
                  <td className="px-3.5 py-3 text-end font-mono font-bold text-slate-950 tabular-nums whitespace-nowrap">
                    {fmtCurrency(totalAmount)}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      {/* UAE Tax Totals Box */}
      <div className="flex justify-end">
        <div className="w-full sm:w-80 border border-slate-300 rounded-lg p-3.5 space-y-1.5 text-xs bg-slate-50/60">
          <div className="flex justify-between text-slate-900">
            <span className="font-bold">
              {carriedForwardTotal > 0
                ? isAr ? 'الخدمات الحالية (قبل الضريبة):' : 'Current Services (Excl. VAT):'
                : isAr ? 'الإجمالي قبل الضريبة:' : 'Subtotal (Excl. VAT):'}
            </span>
            <span className="font-mono font-bold tabular-nums">
              {currencyUnit} {fmtCurrency(netAmount)}
            </span>
          </div>
          <div className="flex justify-between text-slate-900">
            <span className="font-bold">
              {carriedForwardTotal > 0
                ? isAr ? 'ضريبة 5% (على الخدمات الحالية):' : 'VAT 5% (Current Services):'
                : isAr ? 'ضريبة القيمة المضافة (5%):' : 'VAT (5%):'}
            </span>
            <span className="font-mono font-bold tabular-nums">
              {currencyUnit} {fmtCurrency(vatAmount)}
            </span>
          </div>
          {carriedForwardTotal > 0 && (
            <>
              <div className="flex justify-between text-slate-800 border-t border-slate-200 pt-1">
                <span className="font-semibold">
                  {isAr ? 'إجمالي الفترة الحالية (شامل الضريبة):' : 'Current Period Total (Incl. VAT):'}
                </span>
                <span className="font-mono font-semibold tabular-nums">
                  {currencyUnit} {fmtCurrency(currentServicesTotal)}
                </span>
              </div>
              <div className="flex justify-between text-rose-800 font-bold">
                <span>
                  {isAr ? 'رصيد سابق مرحّل (بدون ضريبة مكررة):' : 'Carried-Forward Balance (No VAT):'}
                </span>
                <span className="font-mono tabular-nums">
                  +{currencyUnit} {fmtCurrency(carriedForwardTotal)}
                </span>
              </div>
            </>
          )}
          <div className="border-t border-slate-300 pt-1.5 flex justify-between text-sm font-black text-slate-950">
            <span>
              {carriedForwardTotal > 0
                ? isAr ? 'الإجمالي الكلي المستحق:' : 'Grand Total Due:'
                : isAr ? 'الإجمالي شامل الضريبة:' : 'Total (Incl. VAT):'}
            </span>
            <span className="font-mono tabular-nums">
              {currencyUnit} {fmtCurrency(totalAmount)}
            </span>
          </div>
          {paidAmount > 0 && balanceRemaining > 0 && (
            <>
              <div className="flex justify-between text-emerald-800 text-[11px] font-bold pt-1 border-t border-slate-200">
                <span>{isAr ? 'المدفوع (دفعة جزئية):' : 'Paid (Partial):'}</span>
                <span className="font-mono tabular-nums">
                  {currencyUnit} {fmtCurrency(paidAmount)}
                </span>
              </div>
              <div className="flex justify-between text-[11px] font-extrabold text-rose-800">
                <span>{isAr ? 'المتبقي (يرحل للفاتورة القادمة):' : 'Balance Due (Next Invoice):'}</span>
                <span className="font-mono tabular-nums">
                  {currencyUnit} {fmtCurrency(balanceRemaining)}
                </span>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Custom Notes (only when manually entered) */}
      {cleanNotes && (
        <div className="border border-slate-300 rounded-lg p-3 text-[11px] text-slate-800">
          <span className="font-extrabold uppercase text-[10px] text-slate-950 block mb-0.5">
            {isAr ? 'ملاحظات' : 'Notes'}
          </span>
          {cleanNotes}
        </div>
      )}

      {/* Signatures */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
        <div className="border border-slate-300 rounded-lg p-3 flex flex-col justify-between min-h-[100px]">
          <div className="text-[10px] font-extrabold uppercase text-slate-950">
            {isAr ? 'توقيع وختم المورد (وينجي)' : 'Authorized Signature & Stamp (WINGI)'}
          </div>
          <div className="my-1.5 flex items-center justify-center min-h-[38px]">
            {effectiveSigMode === 'digital' && validIssuerSig ? (
              <img
                src={validIssuerSig}
                alt="Issuer Signature"
                className="h-10 max-w-[180px] object-contain mix-blend-multiply"
              />
            ) : (
              <div className="border-b border-slate-400 w-3/4 mt-4" />
            )}
          </div>
          <div className="flex justify-between text-[9.5px] font-mono font-bold text-slate-700">
            <span className="truncate">{resolvedIssuerSigner}</span>
            <span>{effectiveSigMode === 'digital' && validIssuerSig ? '✓' : 'Date: ___/___/2026'}</span>
          </div>
        </div>

        <div className="border border-slate-300 rounded-lg p-3 flex flex-col justify-between min-h-[100px]">
          <div className="text-[10px] font-extrabold uppercase text-slate-950">
            {isAr ? 'توقيع واستلام العميل' : 'Customer Signature & Stamp'}
          </div>
          <div className="my-1.5 flex items-center justify-center min-h-[38px]">
            {effectiveSigMode === 'digital' && validClientSig ? (
              <img
                src={validClientSig}
                alt="Client Signature"
                className="h-10 max-w-[180px] object-contain mix-blend-multiply"
              />
            ) : (
              <div className="border-b border-slate-400 w-3/4 mt-4" />
            )}
          </div>
          <div className="flex justify-between text-[9.5px] font-mono font-bold text-slate-700">
            <span className="truncate">{resolvedClientSigner}</span>
            <span>{effectiveSigMode === 'digital' && validClientSig ? '✓' : 'Date: ___/___/2026'}</span>
          </div>
        </div>
      </div>

      {/* Minimal Footer */}
      <div className="border-t border-slate-200 pt-2.5 text-center text-[9px] text-slate-500">
        {isAr
          ? 'وينجي لتنظيف مصائد الدهون وإزالة النفايات ذ.م.م - ش.ش.و • العين، الإمارات العربية المتحدة'
          : 'WINGI For Grease Traps Cleaning & Wastes Removal L.L.C -S.P.C • Al Ain, UAE'}
      </div>
    </div>
  );
}
