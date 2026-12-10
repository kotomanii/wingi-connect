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
    <div className="space-y-4 animate-fade-in">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-2.5 sm:p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto scrollbar-none">
          {allowedSubTabs.accounting && (
            <button
              type="button"
              onClick={() => onSubTabChange('accounting')}
              className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeSubTab === 'accounting'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs ring-1 ring-slate-200/80 dark:ring-slate-700'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <CreditCard className="w-4 h-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
              <span>{isAr ? 'الفواتير والحسابات' : 'Invoices & Billing'}</span>
            </button>
          )}

          {allowedSubTabs.incomeSplit && (
            <button
              type="button"
              onClick={() => onSubTabChange('income_split')}
              className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeSubTab === 'income_split'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs ring-1 ring-slate-200/80 dark:ring-slate-700'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Split className="w-4 h-4 shrink-0 text-sky-600 dark:text-sky-400" />
              <span>{isAr ? 'تقسيم الدخل والمصروفات' : 'Income Split & Bills'}</span>
            </button>
          )}

          {allowedSubTabs.expenses && (
            <button
              type="button"
              onClick={() => onSubTabChange('expenses')}
              className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeSubTab === 'expenses'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs ring-1 ring-slate-200/80 dark:ring-slate-700'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ShoppingCart className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>{isAr ? 'المستودع والمشتريات' : 'Stock & Purchases'}</span>
            </button>
          )}

          {allowedSubTabs.ownerPaymentSchedule && (
            <button
              type="button"
              onClick={() => onSubTabChange('owner_payment_schedule')}
              className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeSubTab === 'owner_payment_schedule'
                  ? 'bg-amber-500 text-slate-950 shadow-xs'
                  : 'text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40'
              }`}
            >
              <Crown className="w-4 h-4 shrink-0" />
              <span>{isAr ? 'مواعيد السداد (للمالك)' : 'Payment Windows'}</span>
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
            className="min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold transition cursor-pointer shadow-xs whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            <span>{isAr ? 'تصدير التقارير والضريبة' : 'VAT & Reports Export'}</span>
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
