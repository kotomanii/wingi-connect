import React, { useEffect, Suspense } from 'react';
import { ClipboardList, Key, TrendingUp, Plus, Download } from 'lucide-react';
import { BillingRecord, Client, ServiceLog, UserProfile } from '../types';
import { useLanguage } from '../utils/LanguageContext';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import DashboardStats from './DashboardStats';
import WingiLoader from './WingiLoader';
import OriginAwareMenu, { OriginAwareMenuItem } from './OriginAwareMenu';

const ClientForm = lazyWithRetry(() => import('./ClientForm'));
const ClientList = lazyWithRetry(() => import('./ClientList'));
const SalesManager = lazyWithRetry(() => import('./SalesManager'));

export type ClientsSubTab = 'contracts' | 'cards' | 'sales';

interface ClientsWorkspaceProps {
  clients: Client[];
  serviceLogs: ServiceLog[];
  billingRecords: BillingRecord[];
  currentUser: UserProfile;
  isLoading: boolean;
  showForm: boolean;
  selectedClient: Client | null;
  isSubmitting: boolean;
  onAddNewClick: () => void;
  onEditSelect: (client: Client) => void;
  onDeleteClient: (clientId: string) => Promise<void>;
  onFormSubmit: (clientData: Omit<Client, 'id'>) => Promise<void>;
  onFormCancel: () => void;
  onSendWhatsApp: (
    client: Client,
    template?:
      | 'service_completed'
      | 'service_scheduled'
      | 'onboarding'
      | 'payment_reminder'
      | 'portal_instructions'
      | 'portal_direct_link'
      | 'feedback_request'
      | 'compliance_alert'
      | 'custom'
  ) => void;
  canExportReports: boolean;
  activeSubTab: ClientsSubTab;
  onSubTabChange: (subTab: ClientsSubTab) => void;
  allowedSubTabs: {
    contracts: boolean;
    cards: boolean;
    sales: boolean;
  };
}

export default function ClientsWorkspace({
  clients,
  serviceLogs,
  billingRecords,
  currentUser,
  isLoading,
  showForm,
  selectedClient,
  isSubmitting,
  onAddNewClick,
  onEditSelect,
  onDeleteClient,
  onFormSubmit,
  onFormCancel,
  onSendWhatsApp,
  canExportReports,
  activeSubTab,
  onSubTabChange,
  allowedSubTabs,
}: ClientsWorkspaceProps) {
  const { language } = useLanguage();
  const isAr = language === 'ar';

  // Ensure active sub-tab always resolves to an allowed sub-tab
  useEffect(() => {
    const isCurrentAllowed =
      (activeSubTab === 'contracts' && allowedSubTabs.contracts) ||
      (activeSubTab === 'cards' && allowedSubTabs.cards) ||
      (activeSubTab === 'sales' && allowedSubTabs.sales);

    if (!isCurrentAllowed) {
      if (allowedSubTabs.contracts) onSubTabChange('contracts');
      else if (allowedSubTabs.cards) onSubTabChange('cards');
      else if (allowedSubTabs.sales) onSubTabChange('sales');
    }
  }, [activeSubTab, allowedSubTabs.contracts, allowedSubTabs.cards, allowedSubTabs.sales]);

  const canRegisterClient =
    currentUser.role === 'owner' ||
    currentUser.role === 'manager' ||
    currentUser.role === 'sales';

  const subTabItems: OriginAwareMenuItem[] = (
    [
      allowedSubTabs.contracts
        ? {
            id: 'contracts',
            label: isAr ? 'العملاء والعقود' : 'Clients & Contracts',
            description: isAr ? 'القائمة الرئيسية والعقود النشطة' : 'Directory & active contracts',
            icon: ClipboardList,
            iconColorClass: 'text-[#0d949b] dark:text-[#4ad6dc]',
            badge: clients.length,
            badgeTone: 'cyan',
          }
        : null,
      allowedSubTabs.cards
        ? {
            id: 'cards',
            label: isAr ? 'بطاقات الدخول (A7)' : 'Client Cards (A7)',
            description: isAr ? 'رموز البوابة للطباعة' : 'Printable portal PIN cards',
            icon: Key,
            iconColorClass: 'text-amber-600 dark:text-amber-400',
          }
        : null,
      allowedSubTabs.sales
        ? {
            id: 'sales',
            label: isAr ? 'المبيعات والفرص' : 'Sales Pipeline',
            description: isAr ? 'العملاء المحتملون والربحية' : 'Leads, follow-ups & profit',
            icon: TrendingUp,
            iconColorClass: 'text-emerald-600 dark:text-emerald-400',
          }
        : null,
      canExportReports
        ? {
            id: 'export_clients',
            label: isAr ? 'تصدير العملاء' : 'Export Clients',
            description: isAr ? 'تحميل القائمة بصيغة Excel / PDF' : 'Download list (Excel / PDF)',
            icon: Download,
            iconColorClass: 'text-emerald-600 dark:text-emerald-400',
            group: isAr ? 'إجراءات' : 'Actions',
          }
        : null,
    ] as (OriginAwareMenuItem | null)[]
  ).filter((item): item is OriginAwareMenuItem => item !== null);

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Workspace Header & Origin-Aware Sub-Tab Navigation */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3">
        <OriginAwareMenu
          items={subTabItems}
          activeId={activeSubTab}
          onSelect={(id) => {
            if (id === 'export_clients') {
              window.dispatchEvent(
                new CustomEvent('wingi-open-export-center', { detail: { tab: 'clients' } })
              );
              return;
            }
            onSubTabChange(id as ClientsSubTab);
          }}
          language={isAr ? 'ar' : 'en'}
          menuTitle={isAr ? 'العملاء والمبيعات' : 'Clients & Sales'}
          menuWidth={290}
          ariaLabel={isAr ? 'قائمة أقسام العملاء والمبيعات' : 'Clients & Sales Sub-Tabs'}
        />

        {(activeSubTab === 'contracts' || activeSubTab === 'cards') &&
          !showForm &&
          canRegisterClient &&
          allowedSubTabs.contracts && (
            <button
              id="add-new-client-trigger"
              data-tour="emp-add-client"
              type="button"
              onClick={() => {
                if (activeSubTab !== 'contracts') onSubTabChange('contracts');
                onAddNewClick();
              }}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#0d949b] hover:bg-[#0b7f85] text-white text-xs sm:text-[13px] font-semibold rounded-xl shadow-xs transition cursor-pointer whitespace-nowrap active:scale-[0.98]"
            >
              <Plus className="w-4 h-4" />
              <span>{isAr ? 'عميل جديد' : 'New Client'}</span>
            </button>
          )}
      </div>

      <Suspense fallback={<div className="min-h-[280px] flex items-center justify-center"><WingiLoader fullScreen={false} size="sm" /></div>}>
        {/* Sub-Tab 1: Contracts & Client Database */}
        {activeSubTab === 'contracts' && allowedSubTabs.contracts && (
          <div className="space-y-6">
            <DashboardStats clients={clients} userRole={currentUser.role} />

            {showForm && (
              <div className="animate-fade-in duration-200">
                <ClientForm
                  initialClient={selectedClient}
                  clients={clients}
                  onSubmit={onFormSubmit}
                  onCancel={onFormCancel}
                  isSubmitting={isSubmitting}
                />
              </div>
            )}

            <ClientList
              clients={clients}
              serviceLogs={serviceLogs}
              billingRecords={billingRecords}
              currentUser={currentUser}
              onEdit={onEditSelect}
              onDelete={onDeleteClient}
              isLoading={isLoading}
              userRole={currentUser.role}
              onSendWhatsApp={onSendWhatsApp}
              canExportReports={canExportReports}
            />
          </div>
        )}

        {/* Sub-Tab 2: Client Credential Cards (A7) */}
        {activeSubTab === 'cards' && allowedSubTabs.cards && (
          <div className="space-y-4">
            {showForm && (
              <div className="animate-fade-in duration-200">
                <ClientForm
                  initialClient={selectedClient}
                  clients={clients}
                  onSubmit={onFormSubmit}
                  onCancel={onFormCancel}
                  isSubmitting={isSubmitting}
                />
              </div>
            )}

            <ClientList
              clients={clients}
              serviceLogs={serviceLogs}
              billingRecords={billingRecords}
              currentUser={currentUser}
              onEdit={onEditSelect}
              onDelete={onDeleteClient}
              isLoading={isLoading}
              userRole={currentUser.role}
              onSendWhatsApp={onSendWhatsApp}
              initialViewMode="a7_cards"
              canExportReports={canExportReports}
            />
          </div>
        )}

        {/* Sub-Tab 3: Sales Pipeline & Call Copilot */}
        {activeSubTab === 'sales' && allowedSubTabs.sales && (
          <SalesManager
            currentUser={currentUser}
            clients={clients}
            canExportReports={canExportReports}
          />
        )}
      </Suspense>
    </div>
  );
}
