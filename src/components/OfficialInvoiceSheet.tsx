import React from 'react';
import { AlertTriangle, Check, Clock, Truck } from 'lucide-react';
import WingiLogo from './WingiLogo';
import { BillingRecord, Client } from '../types';
import { formatInvoiceRef } from '../utils/invoiceUtils';
import { isValidSignatureDataUrl } from '../firebase';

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
  const matchedClient =
    explicitClient ||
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
    (lang === 'ar' ? 'مندوب العمليات والتحصيل المعتمد' : 'Authorized Treasury / Operations Officer');

  const resolvedClientSigner =
    clientSignerName ||
    record.clientSignerName ||
    matchedClient?.nameAr ||
    matchedClient?.name ||
    record.clientName ||
    'Client';

  const shouldShowCompanyTrn =
    record.showCompanyTrn !== false && (record.isTaxIncluded !== false || record.paysVat === true);
  const isVatClient =
    shouldShowCompanyTrn &&
    (record.paysVat !== undefined
      ? record.paysVat
      : Boolean(matchedClient?.vatNumber && matchedClient.vatNumber.trim() && matchedClient?.paysVat !== false));

  let trnNumber = '100483928100003';
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      trnNumber = localStorage.getItem('wingi_setting_company_trn') || trnNumber;
    }
  } catch (_) {}

  const isTaxIncl =
    record.showCompanyTrn !== false && (record.isTaxIncluded !== false || record.paysVat === true);
  const totalAmount = Number(record.amountDue) || 0;
  const netAmount = isTaxIncl ? Math.round((totalAmount / 1.05) * 100) / 100 : totalAmount;
  const vatAmount = isTaxIncl ? Math.round((totalAmount - netAmount) * 100) / 100 : 0;
  const paidAmount =
    viewMode === 'collection_receipt' ? totalAmount : Number(record.amountPaid) || 0;
  const balanceRemaining =
    viewMode === 'collection_receipt' ? 0 : Math.max(0, totalAmount - paidAmount);

  return (
    <div className="space-y-6 text-slate-800 bg-white" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      {/* Document Header */}
      <div className="border-b-2 border-slate-900 pb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <WingiLogo
            size="sm"
            showTagline={false}
            isLink={!isExport}
            srcOverride={logoDataUrl}
            className="shrink-0"
          />
          <div className="space-y-0.5">
            <h1 className="text-base sm:text-lg font-black text-slate-900 tracking-tight leading-tight uppercase">
              {lang === 'ar'
                ? 'وينجي لتنظيف مصائد الدهون وإزالة النفايات ذ.م.م - ش.ش.و'
                : 'WINGI For Grease Traps Cleaning & Wastes Removal L.L.C -S.P.C'}
            </h1>
            <p className="text-[9px] font-bold uppercase tracking-widest text-indigo-600 leading-normal">
              {lang === 'ar'
                ? 'الحلول الذكية للبيئة وإدارة النفايات والمصارف'
                : 'Smart Environmental & Waste Solutions'}
            </p>
            <p className="text-[8px] text-slate-400 font-bold uppercase tracking-widest leading-none mt-0.5">
              {lang === 'ar'
                ? 'حساب الفوترة وتفريغ مصائد الدهون التشغيلي'
                : 'Operational Dispatch Billing & Ledger Account'}
            </p>

            {isVatClient && shouldShowCompanyTrn ? (
              <div className="mt-1 pb-1">
                <p className="text-[9px] font-mono font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 inline-block">
                  {lang === 'ar'
                    ? `الرقم الضريبي الموحد للهيئة (TRN): ${trnNumber}`
                    : `UAE FTA Tax Registration No (TRN): ${trnNumber}`}
                </p>
                {(record.clientTrn || matchedClient?.vatNumber) && (
                  <p className="text-[8.5px] font-mono text-slate-500 mt-0.5">
                    {lang === 'ar' ? 'الرقم الضريبي للعميل' : 'Customer TRN'}:{' '}
                    {record.clientTrn || matchedClient?.vatNumber}
                  </p>
                )}
              </div>
            ) : (
              <div className="mt-1 pb-1">
                <span className="text-[8.5px] font-bold uppercase tracking-wider text-slate-500 bg-slate-100 px-2 py-0.5 rounded border border-slate-200 inline-block">
                  {lang === 'ar'
                    ? 'فاتورة تجارية (غير خاضعة لضريبة القيمة المضافة)'
                    : 'Commercial Non-VAT Invoice'}
                </span>
              </div>
            )}

            {/* Official Contact Row */}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[9px] font-mono text-slate-500 mt-1">
              <span className="font-semibold text-indigo-700">✉ info@wingico.com</span>
              <span className="text-slate-300">•</span>
              <span className="font-semibold text-emerald-700">🌐 wingico.com</span>
              <span className="text-slate-300">•</span>
              <span>📞 +971 54 305 6752</span>
            </div>
          </div>
        </div>

        <div className={lang === 'ar' ? 'text-right sm:text-left' : 'text-left sm:text-right'}>
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 text-[9px] font-extrabold uppercase tracking-widest rounded-full select-none border whitespace-nowrap ${
              viewMode === 'collection_receipt' || record.status === 'paid'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : record.status === 'late'
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : 'bg-indigo-50 border-indigo-200 text-indigo-800'
            }`}
          >
            {(viewMode === 'collection_receipt' || record.status === 'paid') && (
              <Check className="w-3.5 h-3.5 stroke-[3px]" />
            )}
            {viewMode !== 'collection_receipt' && record.status === 'late' && (
              <AlertTriangle className="w-3.5 h-3.5" />
            )}
            {viewMode !== 'collection_receipt' && record.status === 'unpaid' && (
              <Clock className="w-3.5 h-3.5" />
            )}
            <span>
              {viewMode === 'collection_receipt'
                ? lang === 'ar'
                  ? '✓ تم السداد والتحصيل الميداني'
                  : '✓ PAID & COLLECTED (RECEIPT)'
                : record.status === 'paid'
                ? lang === 'ar'
                  ? 'تم السداد بالكامل'
                  : 'Ledger Paid'
                : record.status === 'late'
                ? lang === 'ar'
                  ? 'متأخرة السداد'
                  : 'Overdue'
                : lang === 'ar'
                ? 'مستحقة السداد'
                : 'Outstanding'}
            </span>
          </span>
          <p className="text-[10px] font-mono font-bold text-slate-500 mt-1.5">
            {viewMode === 'accountant'
              ? `${lang === 'ar' ? 'الرقم التعريفي للمستند' : 'Doc Ref'}: #${formatInvoiceRef(record)}`
              : viewMode === 'collection_receipt'
              ? `${lang === 'ar' ? 'رقم إيصال التحصيل المعتمد' : 'Receipt Ref'}: #${formatInvoiceRef(record)}`
              : `${lang === 'ar' ? 'مرجع الفاتورة الرسمية' : 'Official Invoice Ref'}: #${formatInvoiceRef(record)}`}
          </p>
        </div>
      </div>

      {/* Collector notice banner if in collection mode */}
      {viewMode === 'collection_receipt' && (
        <div className="bg-emerald-500/10 border border-emerald-300/40 rounded-xl p-3.5 flex items-start gap-3 no-print">
          <Truck className="w-4 h-4 text-emerald-700 mt-0.5 shrink-0" />
          <div className="text-[11px] text-emerald-900 leading-relaxed font-medium">
            <span className="font-black uppercase tracking-wider block text-emerald-800 text-[10px]">
              {lang === 'ar'
                ? 'إشعار وضع تسليم التحصيل الميداني:'
                : 'Field Collection Handover Voucher Mode:'}
            </span>
            {lang === 'ar'
              ? 'تتم طباعة هذه الفاتورة كـ "مسددة بالكامل" لتسليمها للعميل فور استلام المبلغ نقداً أو شيكاً. حالة السجل في النظام تبقى (غير مسددة) حتى يتم الاعتماد المالي في مكتب التحصيل.'
              : 'This document is formatted as PAID for immediate customer hand-off upon cash/cheque collection. The system record remains unpaid until officially settled.'}
          </div>
        </div>
      )}

      {/* Status Ribbon banner - Official Collection Document & Settlement Voucher */}
      <div className="bg-slate-100 border-2 border-slate-900 p-5 rounded-xl flex items-center gap-4 print:border-black print:bg-white">
        <div
          className={`w-12 h-12 rounded-xl text-white flex items-center justify-center font-black text-lg shadow-md shrink-0 select-none ${
            viewMode === 'collection_receipt' || record.status === 'paid'
              ? 'bg-emerald-700'
              : record.status === 'late'
              ? 'bg-rose-700'
              : 'bg-slate-900'
          }`}
        >
          {viewMode === 'collection_receipt' || record.status === 'paid' ? '✓' : '$'}
        </div>
        <div className="space-y-0.5">
          <h3 className="text-sm sm:text-base font-black text-slate-950 uppercase tracking-wider print:text-black">
            {lang === 'ar'
              ? 'مستند تحصيل رسمي • سند تسوية وإثبات سداد معتمد'
              : 'OFFICIAL COLLECTION DOCUMENT • SETTLEMENT VOUCHER & PROOF OF PAYMENT'}
          </h3>
          <p className="text-[11px] font-bold text-slate-700 leading-normal print:text-black">
            {viewMode === 'collection_receipt'
              ? lang === 'ar'
                ? 'إيصال رسمي معتمد لسداد وتخليص قيمة خدمات سحب مصائد الدهون والصرف الصحي الميداني.'
                : 'Certified official settlement voucher and proof of payment for commercial wastewater and grease trap maintenance services.'
              : record.status === 'paid'
              ? lang === 'ar'
                ? 'إيصال سداد مالي معتمد • تم استلام وتوثيق القيمة بالكامل.'
                : 'Official Payment Receipt & Statement of Settled Account.'
              : lang === 'ar'
              ? 'فاتورة مطالبة رسمية • سند استحقاق مالي لخدمات سحب مصائد الدهون.'
              : 'Official Billing Invoice & Settlement Statement. Please remit payment on or before due date.'}
          </p>
        </div>
      </div>

      {/* Information Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 border-b border-slate-200 pb-6">
        {/* Client Information */}
        <div className="space-y-2">
          <h4 className="text-[9px] font-bold uppercase tracking-widest text-indigo-600 border-b border-indigo-100 pb-1">
            {lang === 'ar'
              ? viewMode === 'accountant'
                ? 'تفاصيل ومعلومات الجهة المدينة (العميل)'
                : 'الجهة المفوترة (العميل)'
              : viewMode === 'accountant'
              ? 'Client & Debtor Information'
              : 'Billed To (Client)'}
          </h4>
          <div className="space-y-1 text-xs">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="font-extrabold text-slate-800 uppercase tracking-wide">
                {record.clientName}
              </p>
              {record.isUnregisteredClient && (
                <span className="text-[9px] font-black uppercase text-violet-800 bg-violet-100 px-2 py-0.5 rounded border border-violet-300">
                  {lang === 'ar' ? 'عميل جديد (غير مسجل)' : 'New / Unregistered Client'}
                </span>
              )}
              {matchedClient?.nameAr && (
                <span className="text-[11px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                  {matchedClient.nameAr}
                </span>
              )}
            </div>

            {matchedClient?.isFranchise && (
              <div className="bg-cyan-50/80 border border-cyan-200 p-2.5 rounded-xl text-[10.5px] space-y-0.5 mt-1">
                <p className="font-black text-cyan-950 uppercase">
                  🏢 {lang === 'ar' ? 'اسم الفرع المفوتر' : 'Branch Name'}:{' '}
                  {matchedClient.branchName || 'Main Branch'}
                </p>
                {matchedClient.franchiseName && (
                  <p className="text-cyan-900 font-bold">
                    {lang === 'ar' ? 'المجموعة التجارية' : 'Franchise Group'}:{' '}
                    {matchedClient.franchiseName}
                  </p>
                )}
                <p className="text-[9.5px] text-cyan-800 font-semibold">
                  {lang === 'ar' ? 'مستوى الفوترة' : 'Billing Level'}:{' '}
                  {matchedClient.billingResponsible === 'franchise_level'
                    ? lang === 'ar'
                      ? 'فوترة مركزية على مستوى الفرنشايز'
                      : 'Consolidated Franchise Billing'
                    : lang === 'ar'
                    ? 'فوترة خاصة بالفرع'
                    : 'Branch Level Independent Billing'}
                </p>
              </div>
            )}

            {viewMode === 'accountant' && (
              <p className="text-[10px] font-mono font-semibold text-slate-400">
                {lang === 'ar' ? 'الرقم التعريفي للعميل' : 'Client ID'}: {record.clientId}
              </p>
            )}
            <p className="text-slate-500 font-medium mt-1">
              {record.clientLocation ||
                matchedClient?.location ||
                (lang === 'ar'
                  ? 'العنوان الرسمي المعتمد في السجلات والملف المحاسبي.'
                  : 'Official Address registered on billing ledger profiles.')}
            </p>
            {(record.clientPhone || matchedClient?.phone) && (
              <p className="text-slate-500 font-mono text-[10.5px]">
                📞 {record.clientPhone || matchedClient?.phone}
              </p>
            )}
          </div>
        </div>

        {/* Billing Details */}
        <div className="space-y-2">
          <h4 className="text-[9px] font-bold uppercase tracking-widest text-indigo-600 border-b border-indigo-100 pb-1">
            {lang === 'ar'
              ? viewMode === 'accountant'
                ? 'معلومات دفتر الأستاذ والتسويات'
                : 'تفاصيل ومعلومات الفاتورة'
              : viewMode === 'accountant'
              ? 'Ledger Meta Information'
              : 'Invoice Details'}
          </h4>
          <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 text-[11px] text-slate-600">
            <div>
              <span className="block text-[8px] font-bold uppercase text-slate-400">
                {lang === 'ar' ? 'دورة وفترة الفاتورة' : 'Billing Period'}
              </span>
              <span className="font-bold text-slate-800 uppercase">{record.billingPeriod}</span>
            </div>
            <div>
              <span className="block text-[8px] font-bold uppercase text-slate-400">
                {lang === 'ar' ? 'تاريخ الفاتورة' : 'Invoice Date'}
              </span>
              <span className="font-mono font-bold text-slate-800">
                {record.invoiceDate ||
                  (record.createdAt
                    ? record.createdAt.substring(0, 10)
                    : new Date().toISOString().substring(0, 10))}
              </span>
            </div>
            {record.serviceDate && (
              <div>
                <span className="block text-[8px] font-bold uppercase text-violet-600">
                  {lang === 'ar' ? 'تاريخ الخدمة الميدانية' : 'Service Date'}
                </span>
                <span className="font-mono font-bold text-violet-900">{record.serviceDate}</span>
              </div>
            )}
            <div>
              <span className="block text-[8px] font-bold uppercase text-slate-400">
                {lang === 'ar' ? 'تاريخ استحقاق السداد' : 'Payment Due Date'}
              </span>
              <span className="font-mono font-semibold text-slate-800">{record.dueDate}</span>
            </div>
            <div>
              <span className="block text-[8px] font-bold uppercase text-slate-400">
                {lang === 'ar' ? 'تاريخ معالجة السداد' : 'Payment Processed'}
              </span>
              <span className="font-mono font-semibold text-slate-800">
                {record.paidDate || '—'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Ledger Summary Tables */}
      <div className="space-y-3">
        <div className="flex items-center justify-between border-b border-indigo-100 pb-1">
          <h4 className="text-[9px] font-bold uppercase tracking-widest text-indigo-600">
            {lang === 'ar'
              ? viewMode === 'accountant'
                ? 'تفصيل خطوط المطالبة والمطابقة المحاسبية والضريبية'
                : 'ملخص تفاصيل الفوترة والخدمة المنجزة'
              : viewMode === 'accountant'
              ? 'Accounting & Tax Line Item Breakdown'
              : 'Service & Billing Summary'}
          </h4>
          <span
            className={`text-[9px] font-bold font-mono px-2 py-0.5 rounded border ${
              isTaxIncl
                ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                : 'text-slate-600 bg-slate-100 border-slate-300'
            }`}
          >
            {isTaxIncl
              ? lang === 'ar'
                ? 'جميع المبالغ والأسعار شاملة ضريبة 5%'
                : 'All Amounts & Prices Include 5% VAT'
              : lang === 'ar'
              ? 'السعر غير خاضع للضريبة / معفي'
              : 'Tax Excluded / Non-VAT Service'}
          </span>
        </div>

        <table className="w-full text-left text-xs border border-slate-200 rounded-lg overflow-hidden">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-[9px] font-bold uppercase tracking-wider text-slate-400">
              <th className="px-3.5 py-2.5 text-start">
                {lang === 'ar' ? 'البند والوصف' : 'Description'}
              </th>
              <th className="px-3 py-2.5 text-right">
                {lang === 'ar' ? 'المبلغ الأصلي' : 'Original Amount'}
              </th>
              <th className="px-3 py-2.5 text-right text-indigo-600">
                {lang === 'ar' ? 'الضريبة (5%)' : 'Tax (5% VAT)'}
              </th>
              <th className="px-3 py-2.5 text-right font-black text-slate-800">
                {lang === 'ar' ? 'المبلغ الإجمالي' : 'Total Amount'}
              </th>
              <th className="px-3 py-2.5 text-right text-emerald-600">
                {lang === 'ar' ? 'المبلغ المسدد' : 'Amount Paid'}
              </th>
              <th className="px-3 py-2.5 text-right text-rose-600">
                {lang === 'ar' ? 'الرصيد المتبقي' : 'Balance Outstanding'}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <tr className="font-medium text-slate-800">
              <td className="px-3.5 py-3 text-start">
                <span className="font-bold block uppercase tracking-wide">
                  {record.serviceName ||
                    (lang === 'ar'
                      ? viewMode === 'accountant'
                        ? 'عقد خدمات سحب النفايات وتنظيف مصائد الدهون الدوري'
                        : 'خدمات سحب وتنظيف مصائد الدهون والشبكات والتعقيم'
                      : viewMode === 'accountant'
                      ? 'Grease Trap & Drainage Cleaning Contract Subscription'
                      : 'Grease Trap Maintenance & Cleaning Service')}
                </span>
                {record.serviceDescription && (
                  <p className="text-[10px] text-slate-600 font-normal mt-0.5 leading-relaxed">
                    {record.serviceDescription}
                  </p>
                )}
                <span className="text-[9px] text-slate-400 block mt-0.5 font-mono">
                  {record.serviceDate
                    ? `${lang === 'ar' ? 'تاريخ الخدمة: ' : 'Service Date: '}${record.serviceDate} • `
                    : ''}
                  {lang === 'ar'
                    ? 'دورة الفوترة والعمليات المجدولة: '
                    : 'Recurring operations billing cycle: '}{' '}
                  {record.billingPeriod}
                </span>
              </td>
              <td className="px-3 py-3 text-right font-mono font-bold text-slate-700">
                د.إ {netAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </td>
              <td className="px-3 py-3 text-right font-mono font-bold text-indigo-600">
                د.إ {vatAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </td>
              <td className="px-3.5 py-3 text-right font-mono font-black text-slate-900">
                د.إ {totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </td>
              <td className="px-3.5 py-3 text-right font-mono font-bold text-emerald-600">
                د.إ {paidAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </td>
              <td className="px-3.5 py-3 text-right font-mono font-bold text-rose-600">
                د.إ {balanceRemaining.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </td>
            </tr>
          </tbody>
        </table>

        {/* Tax & Total Calculation Summary Box */}
        <div className="flex justify-end pt-1">
          <div className="w-full sm:w-80 bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2 text-xs">
            <div className="flex justify-between items-center text-slate-600 font-medium">
              <span>{lang === 'ar' ? 'المبلغ الأصلي (قبل الضريبة):' : 'Original Amount (Excl. Tax):'}</span>
              <span className="font-mono font-bold text-slate-800">
                د.إ {netAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
            <div className="flex justify-between items-center text-indigo-700 font-medium">
              <span>{lang === 'ar' ? 'ضريبة القيمة المضافة (5% VAT):' : 'Federal Tax Authority (5% VAT):'}</span>
              <span className="font-mono font-bold">
                + د.إ {vatAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
            <div className="border-t-2 border-slate-300 pt-2 flex justify-between items-center text-sm font-black text-slate-900">
              <span>{lang === 'ar' ? 'المبلغ الإجمالي (شامل الضريبة):' : 'Total Amount (Tax Included):'}</span>
              <span className="font-mono text-base font-black text-indigo-600">
                د.إ {totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
            {paidAmount > 0 && (
              <div className="flex justify-between items-center text-emerald-700 text-xs font-semibold pt-1 border-t border-slate-200">
                <span>{lang === 'ar' ? 'المبلغ المسدد:' : 'Amount Paid:'}</span>
                <span className="font-mono font-bold">
                  د.إ {paidAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              </div>
            )}
            <div className="flex justify-between items-center text-slate-700 text-xs font-semibold">
              <span>{lang === 'ar' ? 'الرصيد المتبقي:' : 'Balance Due:'}</span>
              <span className={`font-mono font-black ${balanceRemaining > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                د.إ {balanceRemaining.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Special Notes Remarks */}
      {record.notes && (
        <div className="space-y-1.5 bg-slate-50/50 border border-slate-200 p-4 rounded-xl">
          <h4 className="text-[9px] font-bold uppercase tracking-widest text-indigo-600">
            {lang === 'ar'
              ? 'ملاحظات وتوجيهات الإدارة المالية والحسابات'
              : 'Accounts Notes & Invoice Remarks'}
          </h4>
          <p className="text-[11px] text-slate-600 leading-relaxed font-medium">{record.notes}</p>
        </div>
      )}

      {/* Signatures & Stamps Section */}
      <div className="grid grid-cols-2 gap-6 pt-6">
        {/* Issuer / Collector Box */}
        <div className="border border-slate-200 rounded-xl p-4.5 bg-slate-50/50 flex flex-col justify-between min-h-[170px]">
          <div>
            <div className="flex items-center justify-between border-b border-slate-200 pb-1">
              <h5 className="text-[9px] font-bold uppercase tracking-widest text-slate-500">
                {lang === 'ar'
                  ? viewMode === 'collection_receipt'
                    ? 'اعتماد ومصادقة مندوب التحصيل الميداني'
                    : viewMode === 'accountant'
                    ? 'الختم الرسمي والاعتماد للخزانة'
                    : 'حالة سداد الرصيد والاعتماد'
                  : viewMode === 'collection_receipt'
                  ? 'AUTHORIZED FIELD COLLECTOR SEAL'
                  : viewMode === 'accountant'
                  ? 'AUTHORIZED TREASURY SEAL'
                  : 'OFFICIAL PAYMENT STATUS'}
              </h5>
              {effectiveSigMode === 'digital' && validIssuerSig && (
                <span className="text-[7.5px] font-mono text-emerald-600 font-bold bg-emerald-50 px-1 py-0.2 rounded border border-emerald-200 uppercase">
                  ✓ {lang === 'ar' ? 'توقيع إلكتروني' : 'Digital Signature'}
                </span>
              )}
            </div>
            <p
              className={`text-[9px] font-black uppercase mt-2 tracking-wide border px-2 py-0.5 rounded-md text-center ${
                viewMode === 'collection_receipt' || record.status === 'paid'
                  ? 'text-emerald-700 bg-emerald-50 border-emerald-100'
                  : 'text-amber-700 bg-amber-50 border-amber-100'
              }`}
            >
              {viewMode === 'collection_receipt'
                ? lang === 'ar'
                  ? '✓ تم الاستلام والتحصيل الميداني نقداً / شيك'
                  : '✓ PAID IN FULL (COLLECTION RECEIPT)'
                : record.status === 'paid'
                ? lang === 'ar'
                  ? '✓ تم السداد والاعتماد بنجاح'
                  : '✓ PAID & CONFIRMED'
                : lang === 'ar'
                ? '⚠ رصيد معلق مستحق السداد'
                : '⚠ OUTSTANDING BALANCE'}
            </p>
          </div>

          {/* Center Signature Area */}
          <div className="my-1.5 min-h-[50px] flex flex-col items-center justify-center">
            {effectiveSigMode === 'digital' && validIssuerSig ? (
              <div className="text-center w-full">
                <img
                  src={validIssuerSig}
                  alt="Issuer Signature"
                  className="h-11 max-w-[200px] object-contain mx-auto mix-blend-multiply"
                />
                <div className="text-[8px] font-mono text-indigo-800 font-bold mt-0.5 truncate">
                  ✓ {resolvedIssuerSigner}
                </div>
              </div>
            ) : (
              <div className="w-full text-center py-1">
                <div className="border-b border-slate-300 w-3/4 mx-auto mb-1"></div>
                <span className="text-[7.5px] font-mono text-slate-400 block">
                  {lang === 'ar'
                    ? '[ مكان التوقيع والختم الفعلي بالقلم ]'
                    : '[ Physical Signature & Stamp Area ]'}
                </span>
              </div>
            )}
          </div>

          <div className="border-t border-slate-100 pt-1 flex justify-between items-end">
            <div>
              <span className="block text-[8px] font-bold uppercase text-slate-400">
                {lang === 'ar'
                  ? viewMode === 'collection_receipt'
                    ? 'مندوب التحصيل المعتمد لشركة وينجي'
                    : viewMode === 'accountant'
                    ? 'مركز وينجي الموحد لدفاتر الحسابات'
                    : 'إدارة عمليات وينجي'
                  : viewMode === 'collection_receipt'
                  ? 'Wingi Field Representative / Collector'
                  : viewMode === 'accountant'
                  ? 'Wingi Ledger Hub'
                  : 'Wingi Operations'}
              </span>
              <span className="text-[8.5px] font-mono text-slate-500 truncate max-w-[140px] block">
                {lang === 'ar'
                  ? viewMode === 'collection_receipt'
                    ? `المندوب: ${record.dispatchedToCollector || resolvedIssuerSigner}`
                    : viewMode === 'accountant'
                    ? 'سجل محاسبي رقمي معتمد وتلقائي'
                    : 'فاتورة معتمدة وسجل رسمي'
                  : viewMode === 'collection_receipt'
                  ? `Collector: ${record.dispatchedToCollector || resolvedIssuerSigner}`
                  : viewMode === 'accountant'
                  ? 'AUTOMATIC ELECTRONIC RECORD'
                  : 'OFFICIAL INVOICE RECORD'}
              </span>
            </div>
            <div className="text-right text-[8px] font-mono text-slate-400 shrink-0">
              {effectiveSigMode === 'digital' && validIssuerSig ? (
                <span className="text-emerald-700 font-semibold">
                  {lang === 'ar' ? 'موقع ومعتمد رقمياً' : 'Digitally Certified'}
                </span>
              ) : (
                <span>{lang === 'ar' ? 'التاريخ: ____/____/2026' : 'Date: ____/____/2026'}</span>
              )}
            </div>
          </div>
        </div>

        {/* Client / Payer Receiver Acknowledgement Box */}
        <div className="border border-slate-200 rounded-xl p-4.5 bg-slate-50/50 flex flex-col justify-between min-h-[170px] text-center">
          <div>
            <div className="flex items-center justify-between border-b border-slate-200 pb-1">
              <h5 className="text-[9px] font-bold uppercase tracking-widest text-slate-500">
                {lang === 'ar' ? 'إقرار واستلام العميل المفوض' : 'CLIENT / PAYER ACKNOWLEDGEMENT'}
              </h5>
              {effectiveSigMode === 'digital' && validClientSig && (
                <span className="text-[7.5px] font-mono text-emerald-600 font-bold bg-emerald-50 px-1 py-0.2 rounded border border-emerald-200 uppercase">
                  ✓ {lang === 'ar' ? 'توقيع إلكتروني' : 'Digital Signature'}
                </span>
              )}
            </div>
            <p className="text-[8px] text-slate-400 mt-1 italic">
              {lang === 'ar'
                ? 'إقرار باستلام الفاتورة وخدمات الصرف المنجزة'
                : 'Invoice receipt & SLA service confirmation'}
            </p>
          </div>

          <div className="my-1.5 min-h-[50px] flex flex-col items-center justify-center">
            {effectiveSigMode === 'digital' && validClientSig ? (
              <div className="text-center w-full">
                <img
                  src={validClientSig}
                  alt="Client Signature"
                  className="h-11 max-w-[200px] object-contain mx-auto mix-blend-multiply"
                />
                <div className="text-[8px] font-mono text-slate-800 font-bold mt-0.5 truncate">
                  ✓ {resolvedClientSigner}
                </div>
              </div>
            ) : (
              <div className="w-full text-center py-1">
                <div className="border-b border-slate-300 w-3/4 mx-auto mb-1"></div>
                <span className="text-[7.5px] font-mono text-slate-400 block">
                  {lang === 'ar'
                    ? '[ توقيع وختم العميل الفعلي باليد ]'
                    : '[ Physical Signature & Rubber Stamp Here ]'}
                </span>
              </div>
            )}
          </div>

          <div className="border-t border-slate-100 pt-1 flex justify-between items-end">
            <div className="text-start">
              <span className="block text-[8px] font-bold uppercase text-slate-400">
                {lang === 'ar' ? 'التوقيع والختم المفوض للعميل' : 'Authorized Signature & Stamp'}
              </span>
              <span className="text-[8.5px] font-mono text-slate-500 font-semibold truncate max-w-[130px] block">
                {resolvedClientSigner}
              </span>
            </div>
            <div className="text-right text-[8px] font-mono text-slate-400 shrink-0">
              {effectiveSigMode === 'digital' && validClientSig ? (
                <span className="text-emerald-700 font-semibold">
                  {lang === 'ar' ? 'معتمد وموقع' : 'Signed'}
                </span>
              ) : (
                <span>{lang === 'ar' ? 'التاريخ: ____/____/2026' : 'Date: ____/____/2026'}</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Legal Footer Note */}
      <div className="border-t border-slate-200 pt-5 text-center space-y-1">
        <p className="text-[8px] font-bold uppercase tracking-widest text-slate-400 leading-normal">
          {lang === 'ar'
            ? 'وينجي لتنظيف مصائد الدهون وإزالة النفايات ذ.م.م - ش.ش.و • حلول ذكية ومتكاملة لإدارة النفايات والبيئة والمصارف'
            : 'WINGI For Grease Traps Cleaning & Wastes Removal L.L.C -S.P.C • Waste Management & Smart Drainage Systems'}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 text-[8.5px] font-mono font-bold text-slate-500">
          <span className="text-indigo-600">✉ info@wingico.com</span>
          <span>•</span>
          <span className="text-emerald-700">🌐 wingico.com</span>
          <span>•</span>
          <span>📞 +971 54 305 6752</span>
        </div>
        <p className="text-[8px] font-medium text-slate-400 mt-0.5">
          {lang === 'ar'
            ? 'تم إنشاء الفاتورة من دفاتر الحسابات الرسمية المعتمدة. خاضعة للوائح واللوائح البيئية لمياه الصرف الصحي التجاري في العين، الإمارات العربية المتحدة.'
            : 'Generated on official ledger. Subject to commercial wastewater guidelines in Al Ain, UAE.'}
        </p>
      </div>
    </div>
  );
}
