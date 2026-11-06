import React, { useState, useEffect } from 'react';
import { 
  History, 
  X, 
  Calendar, 
  DollarSign, 
  CheckCircle2, 
  Printer, 
  Share2, 
  Truck, 
  Edit3, 
  Trash2, 
  FileText, 
  ArrowRight,
  ShieldCheck,
  User,
  Clock,
  Sparkles,
  Receipt
} from 'lucide-react';
import { BillingRecord, InvoiceHistoryEntry } from '../types';
import { useLanguage } from '../utils/LanguageContext';
import { formatInvoiceRef } from '../utils/invoiceUtils';
import WingiLogo from './WingiLogo';

interface InvoiceHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  record?: BillingRecord | null;
  historyEntries?: InvoiceHistoryEntry[];
  onOpenInvoicePreview?: (record: BillingRecord) => void;
}

export default function InvoiceHistoryModal({
  isOpen,
  onClose,
  record,
  historyEntries = [],
  onOpenInvoicePreview
}: InvoiceHistoryModalProps) {
  const { language } = useLanguage();
  const isAr = language === 'ar';

  if (!isOpen || (!record && historyEntries.length === 0)) return null;

  const targetInvoiceRef = record ? formatInvoiceRef(record) : (historyEntries[0]?.invoiceRef || 'N/A');
  const targetClientName = record ? record.clientName : (historyEntries[0]?.clientName || 'Client');

  // Combine inline record history with external history entries
  const combinedHistory = React.useMemo(() => {
    const list: InvoiceHistoryEntry[] = [];
    const seenTimestamps = new Set<string>();

    // 1. From record.history
    if (record?.history && Array.isArray(record.history)) {
      record.history.forEach(h => {
        const key = `${h.action}_${h.timestamp}`;
        if (!seenTimestamps.has(key)) {
          list.push(h);
          seenTimestamps.add(key);
        }
      });
    }

    // 2. From passed historyEntries
    historyEntries.forEach(h => {
      const key = `${h.action}_${h.timestamp}`;
      if (!seenTimestamps.has(key)) {
        list.push(h);
        seenTimestamps.add(key);
      }
    });

    // 3. Fallback synthesis if brand new or legacy record without entries
    if (list.length === 0 && record) {
      // Creation entry
      list.push({
        invoiceId: record.id || 'N/A',
        invoiceRef: targetInvoiceRef,
        clientName: record.clientName,
        clientId: record.clientId,
        isUnregisteredClient: record.isUnregisteredClient,
        action: 'created',
        actionTitle: record.isUnregisteredClient ? 'Ad-hoc Invoice Created' : 'Invoice Generated',
        actionTitleAr: record.isUnregisteredClient ? 'إنشاء فاتورة عميل غير مسجل' : 'إنشاء وتوثيق الفاتورة',
        details: `Initial billing record created for ${record.billingPeriod}. Total: AED ${record.amountDue.toLocaleString()}`,
        detailsAr: `تم إنشاء الفاتورة لأول مرة لفترة ${record.billingPeriod} بقيمة ${record.amountDue.toLocaleString()} درهم.`,
        amountDue: record.amountDue,
        amountPaid: record.amountPaid || 0,
        billingPeriod: record.billingPeriod,
        timestamp: record.createdAt || record.invoiceDate || new Date().toISOString()
      });

      // If paid, synthesize payment entry
      if (record.status === 'paid' || (record.amountPaid || 0) > 0) {
        list.push({
          invoiceId: record.id || 'N/A',
          invoiceRef: targetInvoiceRef,
          clientName: record.clientName,
          clientId: record.clientId,
          isUnregisteredClient: record.isUnregisteredClient,
          action: 'payment_recorded',
          actionTitle: 'Payment Settled',
          actionTitleAr: 'تسجيل سداد القيمة',
          details: `Settled sum of AED ${(record.amountPaid || record.amountDue).toLocaleString()} on ${record.paidDate || 'recorded date'}.`,
          detailsAr: `تم تسجيل سداد المبلغ بقيمة ${(record.amountPaid || record.amountDue).toLocaleString()} درهم بتاريخ ${record.paidDate || 'اليوم'}.`,
          amountDue: record.amountDue,
          amountPaid: record.amountPaid || record.amountDue,
          timestamp: record.paidDate ? `${record.paidDate}T12:00:00.000Z` : new Date().toISOString()
        });
      }

      // If dispatched to collector
      if (record.dispatchedToCollector) {
        list.push({
          invoiceId: record.id || 'N/A',
          invoiceRef: targetInvoiceRef,
          clientName: record.clientName,
          clientId: record.clientId,
          action: 'dispatched',
          actionTitle: 'Collector Dispatched',
          actionTitleAr: 'تكليف مندوب التحصيل',
          details: `Assigned to representative ${record.dispatchedToCollector} for collection.`,
          detailsAr: `تم إسناد الفاتورة للمندوب (${record.dispatchedToCollector}) للتحصيل الميداني.`,
          amountDue: record.amountDue,
          performedBy: record.dispatchedToCollector,
          timestamp: record.dispatchedAt || new Date().toISOString()
        });
      }
    }

    // Sort descending by timestamp
    return list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }, [record, historyEntries, targetInvoiceRef]);

  const getActionBadge = (action: string) => {
    switch (action) {
      case 'created':
        return {
          icon: <Sparkles className="w-4 h-4 text-indigo-600" />,
          bg: 'bg-indigo-50 border-indigo-200 text-indigo-700',
          dot: 'bg-indigo-600'
        };
      case 'payment_recorded':
      case 'settled':
        return {
          icon: <CheckCircle2 className="w-4 h-4 text-emerald-600" />,
          bg: 'bg-emerald-50 border-emerald-200 text-emerald-700',
          dot: 'bg-emerald-600'
        };
      case 'printed':
        return {
          icon: <Printer className="w-4 h-4 text-amber-600" />,
          bg: 'bg-amber-50 border-amber-200 text-amber-700',
          dot: 'bg-amber-600'
        };
      case 'shared':
        return {
          icon: <Share2 className="w-4 h-4 text-cyan-600" />,
          bg: 'bg-cyan-50 border-cyan-200 text-cyan-700',
          dot: 'bg-cyan-600'
        };
      case 'dispatched':
        return {
          icon: <Truck className="w-4 h-4 text-purple-600" />,
          bg: 'bg-purple-50 border-purple-200 text-purple-700',
          dot: 'bg-purple-600'
        };
      case 'updated':
        return {
          icon: <Edit3 className="w-4 h-4 text-blue-600" />,
          bg: 'bg-blue-50 border-blue-200 text-blue-700',
          dot: 'bg-blue-600'
        };
      case 'deleted':
        return {
          icon: <Trash2 className="w-4 h-4 text-rose-600" />,
          bg: 'bg-rose-50 border-rose-200 text-rose-700',
          dot: 'bg-rose-600'
        };
      default:
        return {
          icon: <FileText className="w-4 h-4 text-slate-600" />,
          bg: 'bg-slate-50 border-slate-200 text-slate-700',
          dot: 'bg-slate-600'
        };
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/80 backdrop-blur-xs p-4 overflow-y-auto animate-fade-in no-print">
      <div className="bg-white rounded-3xl w-full max-w-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col my-auto max-h-[92vh]">
        
        {/* Modal Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center border border-indigo-400/30">
              <History className="w-5 h-5 text-indigo-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-black uppercase tracking-wider text-white">
                  {isAr ? 'سجل العمليات والتوثيق الزمني للفاتورة' : 'Invoice Audit Trail & History Log'}
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[9px] font-mono font-bold bg-indigo-900/60 text-indigo-300 border border-indigo-700/50">
                  #{targetInvoiceRef}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                {targetClientName} {record?.isUnregisteredClient && (
                  <span className="text-violet-400 font-bold">({isAr ? 'عميل غير مسجل' : 'Ad-hoc Client'})</span>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {record && onOpenInvoicePreview && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenInvoicePreview(record);
                }}
                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-sm"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{isAr ? 'معاينة / طباعة' : 'View / Print'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-white rounded-lg transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Invoice Summary Banner */}
        {record && (
          <div className="bg-slate-50 border-b border-slate-200 px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
            <div className="flex items-center gap-4">
              <div>
                <span className="text-[9px] uppercase font-bold text-slate-400 block">{isAr ? 'المبلغ الإجمالي' : 'Total Due'}</span>
                <span className="font-black text-sm font-mono text-slate-900">AED {record.amountDue.toLocaleString()}</span>
              </div>
              <div>
                <span className="text-[9px] uppercase font-bold text-slate-400 block">{isAr ? 'المسدد' : 'Paid'}</span>
                <span className="font-bold text-xs font-mono text-emerald-700">AED {(record.amountPaid || 0).toLocaleString()}</span>
              </div>
              <div>
                <span className="text-[9px] uppercase font-bold text-slate-400 block">{isAr ? 'دورة الفوترة' : 'Period'}</span>
                <span className="font-bold text-xs text-slate-800">{record.billingPeriod}</span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className={`px-2.5 py-1 rounded-full text-[9px] font-black uppercase tracking-wider border ${
                record.status === 'paid' ? 'bg-emerald-100 text-emerald-800 border-emerald-300' :
                record.status === 'late' ? 'bg-rose-100 text-rose-800 border-rose-300' :
                'bg-amber-100 text-amber-800 border-amber-300'
              }`}>
                {record.status === 'paid' ? (isAr ? '✓ مدفوعة بالكامل' : '✓ PAID') :
                 record.status === 'late' ? (isAr ? 'متأخرة السداد' : 'OVERDUE') :
                 (isAr ? 'مستحقة السداد' : 'UNPAID')}
              </span>
              {record.isTaxIncluded === false && (
                <span className="px-2 py-0.5 rounded text-[8.5px] font-bold bg-slate-200 text-slate-700 border border-slate-300">
                  {isAr ? 'بدون ضريبة' : 'Non-VAT'}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Timeline Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <div className="relative pl-6 rtl:pl-0 rtl:pr-6 space-y-6 before:absolute before:left-2.5 rtl:before:left-auto rtl:before:right-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
            {combinedHistory.map((item, index) => {
              const badge = getActionBadge(item.action);
              const dateObj = new Date(item.timestamp);
              const formattedDate = !isNaN(dateObj.getTime())
                ? dateObj.toLocaleDateString(isAr ? 'ar-AE' : 'en-US', {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit'
                  })
                : item.timestamp;

              return (
                <div key={item.id || index} className="relative group">
                  {/* Timeline Dot */}
                  <div className={`absolute -left-6 rtl:-left-auto rtl:-right-6 top-1.5 w-5 h-5 rounded-full bg-white border-2 border-slate-300 flex items-center justify-center shadow-xs`}>
                    <div className={`w-2 h-2 rounded-full ${badge.dot}`} />
                  </div>

                  {/* Card Content */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs hover:border-slate-300 transition space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-black uppercase tracking-wide border ${badge.bg}`}>
                          {badge.icon}
                          <span>{isAr ? (item.actionTitleAr || item.actionTitle) : item.actionTitle}</span>
                        </span>
                        {item.performedBy && (
                          <span className="text-[10px] text-slate-500 font-semibold flex items-center gap-1 bg-slate-100 px-2 py-0.5 rounded">
                            <User className="w-3 h-3 text-slate-400" />
                            <span>{item.performedBy}</span>
                          </span>
                        )}
                      </div>

                      <span className="text-[10px] font-mono font-medium text-slate-400 whitespace-nowrap">
                        {formattedDate}
                      </span>
                    </div>

                    <p className="text-xs text-slate-700 leading-relaxed font-medium">
                      {isAr ? (item.detailsAr || item.details) : item.details}
                    </p>

                    {/* Metadata chips if present */}
                    {(item.amountPaid !== undefined || item.paymentMethod || item.serviceName) && (
                      <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2 text-[10px] text-slate-600 font-mono">
                        {item.serviceName && (
                          <span className="bg-slate-50 px-2 py-0.5 rounded border border-slate-200">
                            🔧 {item.serviceName}
                          </span>
                        )}
                        {item.paymentMethod && (
                          <span className="bg-emerald-50 text-emerald-800 px-2 py-0.5 rounded border border-emerald-200 uppercase font-bold">
                            💳 {item.paymentMethod}
                          </span>
                        )}
                        {item.amountDue !== undefined && (
                          <span className="bg-slate-100 px-2 py-0.5 rounded font-bold text-slate-800">
                            Due: AED {item.amountDue.toLocaleString()}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500 shrink-0">
          <span className="text-[11px] font-semibold">
            {isAr ? `إجمالي العمليات المسجلة: ${combinedHistory.length} حدث` : `Total Audit Records: ${combinedHistory.length} events`}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white font-bold rounded-xl transition cursor-pointer"
          >
            {isAr ? 'إغلاق' : 'Close'}
          </button>
        </div>

      </div>
    </div>
  );
}
