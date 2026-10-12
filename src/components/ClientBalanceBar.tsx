import React from 'react';
import { 
  CreditCard, 
  CheckCircle2, 
  AlertTriangle, 
  Clock, 
  ArrowDownCircle, 
  PlusCircle, 
  Sparkles, 
  FileText, 
  Check, 
  HelpCircle 
} from 'lucide-react';
import { Client, ServiceLog, BillingRecord } from '../types';
import { calculateClientBalance, ClientBalanceMetrics } from '../utils/clientBalanceUtils';
import { useLanguage } from '../utils/LanguageContext';

interface ClientBalanceBarProps {
  client: Client;
  serviceLogs?: ServiceLog[];
  billingRecords?: BillingRecord[];
  metrics?: ClientBalanceMetrics;
  variant?: 'compact' | 'standard' | 'expanded';
  showActions?: boolean;
  onOpenUpfrontModal?: (client: Client) => void;
  onGenerateInvoice?: (client: Client) => void;
  onSettlePayment?: (client: Client) => void;
}

export default function ClientBalanceBar({
  client,
  serviceLogs = [],
  billingRecords = [],
  metrics: providedMetrics,
  variant = 'standard',
  showActions = false,
  onOpenUpfrontModal,
  onGenerateInvoice,
  onSettlePayment
}: ClientBalanceBarProps) {
  const { language, isRtl } = useLanguage();
  const isAr = language === 'ar';

  const metrics = providedMetrics || calculateClientBalance(client, serviceLogs, billingRecords);

  const {
    isPrepaid,
    isPostpaid,
    completedServicesCount,
    pricePerClean,
    prepaidDeposit,
    prepaidBalance,
    prepaidDeductions,
    prepaidRemainingVisits,
    prepaidPercent,
    postpaidBalance,
    postpaidAccruedDebt,
    isPostpaidSettled,
    postpaidDebtPercent,
    paidThroughDate,
    coveredMonths,
    statusLevel,
    calculatedDueDate
  } = metrics;

  // COMPACT VARIANT (for small cards or table rows)
  if (variant === 'compact') {
    return (
      <div className="w-full space-y-1.5" dir={isRtl ? 'rtl' : 'ltr'}>
        <div className="flex items-center justify-between text-[10px]">
          <div className="flex items-center gap-1.5 font-bold">
            <span className={`px-1.5 py-0.5 rounded text-[9px] uppercase tracking-wider font-extrabold border ${
              isPrepaid 
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200' 
                : 'bg-indigo-50 text-indigo-700 border-indigo-200'
            }`}>
              {isPrepaid ? (isAr ? 'مسبق الدفع' : 'PREPAID') : (isAr ? 'دفع آجل' : 'POSTPAID')}
            </span>
            <span className="text-slate-400 font-normal">
              {isPrepaid ? (isAr ? 'الرصيد المتاح:' : 'Balance:') : (isAr ? 'الرصيد المعلق:' : 'Balance:')}
            </span>
          </div>
          <span className={`font-mono font-black text-[11px] ${
            isPrepaid
              ? prepaidBalance > 0 ? 'text-emerald-600' : 'text-rose-600'
              : isPostpaidSettled ? 'text-emerald-600' : 'text-rose-600'
          }`}>
            {isPrepaid 
              ? `${prepaidBalance > 0 ? '+' : ''}${prepaidBalance.toLocaleString()} ${isAr ? 'د.إ' : 'AED'}`
              : `${postpaidBalance < 0 ? '' : ''}${postpaidBalance.toLocaleString()} ${isAr ? 'د.إ' : 'AED'}`
            }
          </span>
        </div>

        {/* Compact Bar */}
        <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden border border-slate-200/60 relative">
          {isPrepaid ? (
            <div 
              className={`h-full transition-all duration-500 rounded-full ${
                prepaidPercent > 40 
                  ? 'bg-gradient-to-r from-emerald-500 to-teal-500' 
                  : prepaidPercent > 15 
                    ? 'bg-gradient-to-r from-amber-400 to-orange-500' 
                    : 'bg-rose-500'
              }`}
              style={{ width: `${Math.max(4, Math.min(100, prepaidPercent))}%` }}
            />
          ) : (
            <div 
              className={`h-full transition-all duration-500 rounded-full ${
                isPostpaidSettled 
                  ? 'bg-emerald-500 w-full' 
                  : 'bg-gradient-to-r from-rose-500 to-amber-500'
              }`}
              style={{ width: isPostpaidSettled ? '100%' : `${Math.max(10, Math.min(100, postpaidDebtPercent))}%` }}
            />
          )}
        </div>
      </div>
    );
  }

  // STANDARD & EXPANDED VARIANT
  return (
    <div 
      className={`w-full rounded-2xl border transition-all ${
        isPrepaid
          ? statusLevel === 'healthy'
            ? 'bg-gradient-to-br from-emerald-50/70 via-teal-50/30 to-white border-emerald-200/80'
            : statusLevel === 'warning'
              ? 'bg-gradient-to-br from-amber-50/70 via-orange-50/30 to-white border-amber-200/80'
              : 'bg-gradient-to-br from-rose-50/70 via-red-50/30 to-white border-rose-200/80'
          : isPostpaidSettled
            ? 'bg-gradient-to-br from-emerald-50/60 via-slate-50 to-white border-emerald-200/70'
            : 'bg-gradient-to-br from-amber-50/70 via-rose-50/30 to-white border-amber-200/80'
      } p-3.5 sm:p-4 shadow-xs`}
      dir={isRtl ? 'rtl' : 'ltr'}
    >
      {/* Top Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2">
          {/* Badge: Prepaid vs Postpaid */}
          <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider border shadow-2xs ${
            isPrepaid
              ? 'bg-emerald-600 text-white border-emerald-700'
              : 'bg-indigo-600 text-white border-indigo-700'
          }`}>
            <CreditCard className="w-3 h-3 shrink-0" />
            <span>{isPrepaid ? (isAr ? 'دفع مسبق (مقدم)' : 'PREPAID UPFRONT') : (isAr ? 'دفع آجل (بعد الإنجاز)' : 'POSTPAID')}</span>
          </span>

          {/* Sub status tag */}
          {isPrepaid && coveredMonths && coveredMonths > 0 && (
            <span className="hidden sm:inline-flex items-center text-[10px] font-bold text-teal-800 bg-teal-100/80 px-2 py-0.5 rounded-lg border border-teal-200">
              {isAr ? `تغطية ${coveredMonths} أشهر` : `${coveredMonths} Mo Advance`}
            </span>
          )}

          {isPostpaid && (
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-lg border ${
              isPostpaidSettled 
                ? 'bg-emerald-100/80 text-emerald-800 border-emerald-200' 
                : 'bg-amber-100/80 text-amber-800 border-amber-200'
            }`}>
              {isPostpaidSettled ? (isAr ? 'مسدد بالكامل' : 'Zero Debt') : (isAr ? 'مديونية معلقة' : 'Accruing Debt')}
            </span>
          )}
        </div>

        {/* Right side: Amount and Balance Figure */}
        <div className="flex items-baseline gap-1.5">
          <span className="text-[10.5px] font-bold text-slate-400">
            {isPrepaid ? (isAr ? 'الرصيد المتبقي:' : 'Pending Balance:') : (isAr ? 'الرصيد الحالي:' : 'Current Balance:')}
          </span>
          <span className={`font-mono text-base sm:text-lg font-black tracking-tight ${
            isPrepaid
              ? prepaidBalance > 0 ? 'text-emerald-700' : 'text-rose-700'
              : isPostpaidSettled ? 'text-emerald-700' : 'text-rose-700 font-bold'
          }`}>
            {isPrepaid ? (
              <>
                <span className="text-xs font-bold text-slate-400 mr-0.5">AED</span>
                {prepaidBalance.toLocaleString()}
              </>
            ) : isPostpaidSettled ? (
              <>
                <span className="text-xs font-bold text-emerald-600 mr-0.5">AED</span>
                0.00
              </>
            ) : (
              <>
                <span className="text-rose-600 font-extrabold">-</span>
                <span className="text-xs font-bold text-rose-500 mr-0.5">AED</span>
                {postpaidAccruedDebt.toLocaleString()}
              </>
            )}
          </span>
        </div>
      </div>

      {/* THE PENDING BALANCE BAR */}
      <div className="space-y-1.5 my-2.5">
        <div className="relative w-full h-3.5 sm:h-4 bg-slate-200/80 dark:bg-slate-700/60 rounded-full overflow-hidden p-0.5 border border-slate-300/70 shadow-inner">
          {isPrepaid ? (
            /* PREPAID BAR: Deducted after each completed service */
            <div 
              className={`h-full rounded-full transition-all duration-700 relative shadow-sm ${
                prepaidPercent > 45 
                  ? 'bg-gradient-to-r from-emerald-500 via-teal-500 to-emerald-400' 
                  : prepaidPercent > 20 
                    ? 'bg-gradient-to-r from-amber-400 to-orange-500' 
                    : 'bg-gradient-to-r from-rose-500 to-red-600'
              }`}
              style={{ width: `${Math.max(prepaidDeposit > 0 ? 3 : 0, Math.min(100, prepaidPercent))}%` }}
            >
              {/* Optional inner light pulse indicator */}
              <div className="absolute inset-0 bg-white/20 animate-pulse rounded-full pointer-events-none" />
            </div>
          ) : (
            /* POSTPAID BAR: Balance is on negative after each completed service until paid, then turns 0 */
            <div 
              className={`h-full rounded-full transition-all duration-700 relative shadow-sm ${
                isPostpaidSettled
                  ? 'bg-gradient-to-r from-emerald-500 to-teal-500 w-full'
                  : 'bg-gradient-to-r from-amber-500 via-rose-500 to-rose-600'
              }`}
              style={{ 
                width: isPostpaidSettled 
                  ? '100%' 
                  : `${Math.max(8, Math.min(100, postpaidDebtPercent))}%` 
              }}
            >
              {!isPostpaidSettled && (
                <div className="absolute inset-0 bg-white/20 animate-pulse rounded-full pointer-events-none" />
              )}
            </div>
          )}
        </div>

        {/* Bar Subtitle Breakdown */}
        <div className="flex flex-wrap items-center justify-between gap-1 text-[10.5px] font-semibold text-slate-600">
          {isPrepaid ? (
            <>
              <div className="flex items-center gap-1.5">
                <span className="text-slate-400">{isAr ? 'الدفعة المقدمة:' : 'Initial Deposit:'}</span>
                <span className="font-mono font-bold text-slate-800">{prepaidDeposit.toLocaleString()} AED</span>
                <span className="text-slate-300">•</span>
                <span className="text-rose-600 font-medium">
                  {isAr ? `المخصوم (${completedServicesCount} زيارة):` : `Deducted (${completedServicesCount} visits):`}
                  <strong className="font-mono ml-1">-{prepaidDeductions.toLocaleString()} AED</strong>
                </span>
              </div>
              <div className="flex items-center gap-1 font-bold text-emerald-700">
                <Sparkles className="w-3 h-3 text-emerald-500" />
                <span>
                  {isAr 
                    ? `متبقي يغطي ${prepaidRemainingVisits} زيارة` 
                    : `${prepaidRemainingVisits} clean${prepaidRemainingVisits === 1 ? '' : 's'} remaining`}
                </span>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-1.5">
                <span className="text-slate-400">{isAr ? 'الخدمات المنفذة:' : 'Completed Services:'}</span>
                <span className="font-mono font-bold text-slate-800">{completedServicesCount} {isAr ? 'زيارة' : 'visits'}</span>
                <span className="text-slate-300">•</span>
                <span className="text-slate-600">
                  {isAr ? 'تكلفة الزيارة:' : 'Rate:'} <strong className="font-mono">{pricePerClean} AED</strong>
                </span>
              </div>
              <div className="flex items-center gap-1">
                {isPostpaidSettled ? (
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-bold">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    <span>{isAr ? 'الرصيد مسدد 0 د.إ' : 'Zero Debt • Fully Settled'}</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-rose-700 font-bold">
                    <Clock className="w-3.5 h-3.5 text-rose-500" />
                    <span>
                      {isAr 
                        ? `مديونية تزداد بالسالب حتى السداد` 
                        : `Accrues negative until settlement`}
                    </span>
                  </span>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Detail Footer & Action Buttons */}
      <div className="pt-2 border-t border-slate-200/60 flex flex-wrap items-center justify-between gap-2 text-[10px]">
        <div className="flex flex-wrap items-center gap-2 text-slate-500">
          {isPrepaid && paidThroughDate && (
            <span className="inline-flex items-center gap-1 text-teal-700 font-medium">
              <Clock className="w-3 h-3 text-teal-500" />
              <span>{isAr ? `مغطى حتى: ${paidThroughDate} (لن تصدر فواتير شهرية خلالها)` : `Covered until: ${paidThroughDate} (Monthly invoices skipped)`}</span>
            </span>
          )}

          {isPostpaid && (
            <span className="inline-flex items-center gap-1 text-slate-500 font-medium">
              <FileText className="w-3 h-3 text-indigo-500" />
              <span>{isAr ? `تُجمع جميع الخدمات في فاتورة شهرية موحدة تستحق في ${calculatedDueDate}` : `All completed services gathered into 1 monthly invoice due ${calculatedDueDate}`}</span>
            </span>
          )}
        </div>

        {/* Action buttons (if enabled) */}
        {showActions && (
          <div className="flex items-center gap-1.5 ml-auto">
            {isPrepaid ? (
              onOpenUpfrontModal && (
                <button
                  type="button"
                  onClick={() => onOpenUpfrontModal(client)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg transition shadow-2xs cursor-pointer text-[10px]"
                >
                  <PlusCircle className="w-3 h-3" />
                  <span>{isAr ? 'تسجيل دفعة مقدمة جديدة' : 'Record Upfront Deposit'}</span>
                </button>
              )
            ) : (
              <>
                {onGenerateInvoice && !isPostpaidSettled && (
                  <button
                    type="button"
                    onClick={() => onGenerateInvoice(client)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg transition shadow-2xs cursor-pointer text-[10px]"
                  >
                    <FileText className="w-3 h-3" />
                    <span>{isAr ? 'إصدار فاتورة مجمعة للخدمات' : 'Generate Consolidated Bill'}</span>
                  </button>
                )}
                {onSettlePayment && !isPostpaidSettled && (
                  <button
                    type="button"
                    onClick={() => onSettlePayment(client)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg transition shadow-2xs cursor-pointer text-[10px]"
                  >
                    <Check className="w-3 h-3" />
                    <span>{isAr ? 'تسجيل السداد (تصفير الرصيد)' : 'Settle to 0 AED'}</span>
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
