import React, { useEffect, Suspense } from 'react';
import { CreditCard, Split, Crown, ShoppingCart, Download } from 'lucide-react';
import { BillingRecord, Client, ServiceLog, UserProfile } from '../types';
import { useLanguage } from '../utils/LanguageContext';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import WingiLoader from './WingiLoader';

const AccountingManager = lazyWithRetry(() => import('./AccountingManager'));
const IncomeSplitManager = lazyWithRetry(() => import('./IncomeSplitManager'));
const OwnerPaymentScheduleDesk = lazyWithRetry(() => import('./OwnerPaymentScheduleDesk'));
const ConsumablesView = lazyWithRetry(() => import('./ConsumablesView'));

export type FinanceSubTab =
  | 'accounting'
  | 'income_split'
  | 'owner_payment_schedule'
  | 'expenses';

interface FinanceHubProps {
  clients: Client[];
  billingRecords: BillingRecord[];
  serviceLogs: ServiceLog[];
  currentUser: UserProfile;
  canExportReports: boolean;
  onSendWhatsApp: (
    client: Client,
    template:
      | 'service_completed'
      | 'service_scheduled'
      | 'onboarding'
      | 'payment_reminder'
      | 'portal_instructions'
      | 'feedback_request'
      | 'compliance_alert'
      | 'custom'
  ) => void;
  activeSubTab: FinanceSubTab;
  onSubTabChange: (subTab: FinanceSubTab) => void;
  allowedSubTabs: {
    accounting: boolean;
    incomeSplit: boolean;
    ownerPaymentSchedule: boolean;
    expenses: boolean;
  };
}

export default function FinanceHub({
  clients,
  billingRecords,
  serviceLogs,
  currentUser,
  canExportReports,
  onSendWhatsApp,
  activeSubTab,
  onSubTabChange,
  allowedSubTabs,
}: FinanceHubProps) {
  const { language } = useLanguage();
  const isAr = language === 'ar';

  useEffect(() => {
    const isCurrentAllowed =
      (activeSubTab === 'accounting' && allowedSubTabs.accounting) ||
      (activeSubTab === 'income_split' && allowedSubTabs.incomeSplit) ||
      (activeSubTab === 'owner_payment_schedule' && allowedSubTabs.ownerPaymentSchedule) ||
      (activeSubTab === 'expenses' && allowedSubTabs.expenses);

    if (!isCurrentAllowed) {
      if (allowedSubTabs.accounting) onSubTabChange('accounting');
      else if (allowedSubTabs.incomeSplit) onSubTabChange('income_split');
      else if (allowedSubTabs.expenses) onSubTabChange('expenses');
      else if (allowedSubTabs.ownerPaymentSchedule) onSubTabChange('owner_payment_schedule');
    }
  }, [
    activeSubTab,
    allowedSubTabs.accounting,
    allowedSubTabs.incomeSplit,
    allowedSubTabs.ownerPaymentSchedule,
    allowedSubTabs.expenses,
  ]);

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto scrollbar-none">
          {allowedSubTabs.accounting && (
            <button
              type="button"
              onClick={() => onSubTabChange('accounting')}
              className={`px-3.5 py-2 rounded-lg text-xs font-extrabold uppercase tracking-wider transition cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeSubTab === 'accounting'
                  ? 'bg-slate-900 dark:bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800'
              }`}
            >
              <CreditCard className="w-3.5 h-3.5 shrink-0" />
              <span>{isAr ? 'الحسابات والفواتير' : 'Accounting Desk'}</span>
            </button>
          )}

          {allowedSubTabs.incomeSplit && (
            <button
              type="button"
              onClick={() => onSubTabChange('income_split')}
              className={`px-3.5 py-2 rounded-lg text-xs font-extrabold uppercase tracking-wider transition cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeSubTab === 'income_split'
                  ? 'bg-slate-900 dark:bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800'
              }`}
            >
              <Split className="w-3.5 h-3.5 shrink-0" />
              <span>{isAr ? 'تقسيم الدخل والمصروفات' : 'Income Split & Bills'}</span>
            </button>
          )}

          {allowedSubTabs.expenses && (
            <button
              type="button"
              onClick={() => onSubTabChange('expenses')}
              className={`px-3.5 py-2 rounded-lg text-xs font-extrabold uppercase tracking-wider transition cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeSubTab === 'expenses'
                  ? 'bg-slate-900 dark:bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800'
              }`}
            >
              <ShoppingCart className="w-3.5 h-3.5 shrink-0" />
              <span>{isAr ? 'المشتريات والمستودع' : 'Stock & Expenses'}</span>
            </button>
          )}

          {allowedSubTabs.ownerPaymentSchedule && (
            <button
              type="button"
              onClick={() => onSubTabChange('owner_payment_schedule')}
              className={`px-3.5 py-2 rounded-lg text-xs font-extrabold uppercase tracking-wider transition cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeSubTab === 'owner_payment_schedule'
                  ? 'bg-amber-500 text-slate-950 shadow-xs'
                  : 'text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40'
              }`}
            >
              <Crown className="w-3.5 h-3.5 shrink-0" />
              <span>{isAr ? 'جدولة السداد (للمالك)' : 'Owner Due Periods'}</span>
            </button>
          )}
        </div>

        {canExportReports && (
          <button
            type="button"
            onClick={() => {
              window.dispatchEvent(
                new CustomEvent('wingi-open-export-center', { detail: { tab: 'vat' } })
              );
            }}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-extrabold uppercase tracking-wider transition cursor-pointer shadow-xs whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isAr ? 'تصدير التقارير والضريبة' : 'VAT & Financial Export'}</span>
          </button>
        )}
      </div>

      <Suspense fallback={<div className="min-h-[280px] flex items-center justify-center"><WingiLoader fullScreen={false} size="sm" /></div>}>
        {activeSubTab === 'accounting' && allowedSubTabs.accounting && (
          <AccountingManager
            clients={clients}
            billingRecords={billingRecords}
            serviceLogs={serviceLogs}
            currentUser={currentUser}
            canExportReports={canExportReports}
            onSendWhatsApp={onSendWhatsApp}
          />
        )}

        {activeSubTab === 'income_split' && allowedSubTabs.incomeSplit && (
          <IncomeSplitManager
            clients={clients}
            billingRecords={billingRecords}
            currentUser={currentUser}
          />
        )}

        {activeSubTab === 'expenses' && allowedSubTabs.expenses && (
          <ConsumablesView
            currentUser={currentUser}
            hasExtraAccess={allowedSubTabs.expenses}
            canExportReports={canExportReports}
          />
        )}

        {activeSubTab === 'owner_payment_schedule' && allowedSubTabs.ownerPaymentSchedule && (
          <OwnerPaymentScheduleDesk
            clients={clients}
            currentUser={currentUser}
            onSendWhatsApp={onSendWhatsApp}
          />
        )}
      </Suspense>
    </div>
  );
}
