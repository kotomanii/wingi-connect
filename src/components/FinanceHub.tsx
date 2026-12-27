import React, { useEffect, Suspense } from 'react';
import { CreditCard, Split, Crown, ShoppingCart, Download, Wallet } from 'lucide-react';
import { BillingRecord, Client, ServiceLog, UserProfile } from '../types';
import { useLanguage } from '../utils/LanguageContext';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import WingiLoader from './WingiLoader';
import OriginAwareMenu, { OriginAwareMenuItem } from './OriginAwareMenu';

const AccountingManager = lazyWithRetry(() => import('./AccountingManager'));
const IncomeSplitManager = lazyWithRetry(() => import('./IncomeSplitManager'));
const OwnerPaymentScheduleDesk = lazyWithRetry(() => import('./OwnerPaymentScheduleDesk'));
const ConsumablesView = lazyWithRetry(() => import('./ConsumablesView'));
const FinancialObligationsManager = lazyWithRetry(() => import('./FinancialObligationsManager'));

export type FinanceSubTab =
  | 'accounting'
  | 'income_split'
  | 'financial_obligations'
  | 'owner_payment_schedule'
  | 'expenses';

interface FinanceHubProps {
  clients: Client[];
  billingRecords: BillingRecord[];
  serviceLogs: ServiceLog[];
  currentUser: UserProfile;
  userProfiles?: UserProfile[];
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
    financialObligations: boolean;
    ownerPaymentSchedule: boolean;
    expenses: boolean;
  };
}

export default function FinanceHub({
  clients,
  billingRecords,
  serviceLogs,
  currentUser,
  userProfiles = [],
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
      (activeSubTab === 'financial_obligations' && allowedSubTabs.financialObligations) ||
      (activeSubTab === 'owner_payment_schedule' && allowedSubTabs.ownerPaymentSchedule) ||
      (activeSubTab === 'expenses' && allowedSubTabs.expenses);

    if (!isCurrentAllowed) {
      if (allowedSubTabs.accounting) onSubTabChange('accounting');
      else if (allowedSubTabs.financialObligations) onSubTabChange('financial_obligations');
      else if (allowedSubTabs.incomeSplit) onSubTabChange('income_split');
      else if (allowedSubTabs.expenses) onSubTabChange('expenses');
      else if (allowedSubTabs.ownerPaymentSchedule) onSubTabChange('owner_payment_schedule');
    }
  }, [
    activeSubTab,
    allowedSubTabs.accounting,
    allowedSubTabs.incomeSplit,
    allowedSubTabs.financialObligations,
    allowedSubTabs.ownerPaymentSchedule,
    allowedSubTabs.expenses,
  ]);

  const subTabItems: OriginAwareMenuItem[] = (
    [
      allowedSubTabs.accounting
        ? {
            id: 'accounting',
            label: isAr ? 'الفواتير والتحصيل' : 'Invoices & Billing',
            description: isAr ? 'الفواتير النشطة والمتأخرة' : 'Active bills & collections',
            icon: CreditCard,
            iconColorClass: 'text-[#0d949b] dark:text-[#4ad6dc]',
            group: isAr ? 'العمل اليومي' : 'Daily',
          }
        : null,
      allowedSubTabs.expenses
        ? {
            id: 'expenses',
            label: isAr ? 'المخزون والمشتريات' : 'Stock & Purchases',
            description: isAr ? 'الكميات والإيصالات' : 'Inventory & vendor receipts',
            icon: ShoppingCart,
            iconColorClass: 'text-emerald-600 dark:text-emerald-400',
            group: isAr ? 'العمل اليومي' : 'Daily',
          }
        : null,
      allowedSubTabs.incomeSplit
        ? {
            id: 'income_split',
            label: isAr ? 'تقسيم الدخل' : 'Income Split',
            description: isAr ? 'توزيع الإيرادات والمصروفات' : 'Revenue & bill allocation',
            icon: Split,
            iconColorClass: 'text-sky-600 dark:text-sky-400',
            group: isAr ? 'الإدارة والتوزيع' : 'Planning',
          }
        : null,
      allowedSubTabs.financialObligations
        ? {
            id: 'financial_obligations',
            label: isAr ? 'الالتزامات والأرباح' : 'Obligations & Profit',
            description: isAr ? 'خطة الالتزامات، ملخص الربح والرواتب' : 'Future obligations, profit & payroll',
            icon: Wallet,
            iconColorClass: 'text-teal-600 dark:text-teal-400',
            group: isAr ? 'الإدارة والتوزيع' : 'Planning',
          }
        : null,
      allowedSubTabs.ownerPaymentSchedule
        ? {
            id: 'owner_payment_schedule',
            label: isAr ? 'دفعات المالك' : 'Owner Payments',
            description: isAr ? 'جدول مواعيد السداد الخاصة' : 'Private payment windows',
            icon: Crown,
            iconColorClass: 'text-amber-600 dark:text-amber-400',
            accent: 'amber',
            group: isAr ? 'الإدارة والتوزيع' : 'Planning',
          }
        : null,
    ] as (OriginAwareMenuItem | null)[]
  ).filter((item): item is OriginAwareMenuItem => item !== null);

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 sm:p-4 flex flex-wrap items-center justify-between gap-2.5">
        <OriginAwareMenu
          items={subTabItems}
          activeId={activeSubTab}
          onSelect={(id) => onSubTabChange(id as FinanceSubTab)}
          language={isAr ? 'ar' : 'en'}
          menuTitle={isAr ? 'المالية والمخزون' : 'Money & Stock'}
          menuWidth={295}
          ariaLabel={isAr ? 'قائمة أقسام المالية' : 'Finance Sub-Tabs'}
        />

        {canExportReports && (
          <button
            type="button"
            onClick={() => {
              window.dispatchEvent(
                new CustomEvent('wingi-open-export-center', { detail: { tab: 'vat' } })
              );
            }}
            className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs sm:text-[13px] font-semibold transition cursor-pointer whitespace-nowrap active:scale-[0.98]"
          >
            <Download className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>{isAr ? 'تصدير التقارير والضريبة' : 'Export VAT & Reports'}</span>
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

        {activeSubTab === 'financial_obligations' && allowedSubTabs.financialObligations && (
          <FinancialObligationsManager
            clients={clients}
            billingRecords={billingRecords}
            currentUser={currentUser}
            userProfiles={userProfiles}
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
