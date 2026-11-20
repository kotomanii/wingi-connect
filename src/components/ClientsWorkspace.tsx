import React, { useEffect, Suspense } from 'react';
import { ClipboardList, Key, TrendingUp, Plus } from 'lucide-react';
import { BillingRecord, Client, ServiceLog, UserProfile } from '../types';
import { useLanguage } from '../utils/LanguageContext';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import DashboardStats from './DashboardStats';
import WingiLoader from './WingiLoader';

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

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Workspace Header & Segmented Sub-Tab Navigation */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto scrollbar-none">
          {allowedSubTabs.contracts && (
            <button
              type="button"
              onClick={() => onSubTabChange('contracts')}
              className={`px-3.5 py-2 rounded-lg text-xs font-extrabold uppercase tracking-wider transition cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeSubTab === 'contracts'
                  ? 'bg-slate-900 dark:bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5 shrink-0" />
              <span>{isAr ? 'مكتب العقود والعملاء' : 'Contracts Registry'}</span>
              <span className="font-mono tabular-nums text-[10px] px-1.5 py-0.5 rounded bg-black/10 dark:bg-white/10">
                {clients.length}
              </span>
            </button>
          )}

          {allowedSubTabs.cards && (
            <button
              type="button"
              onClick={() => onSubTabChange('cards')}
              className={`px-3.5 py-2 rounded-lg text-xs font-extrabold uppercase tracking-wider transition cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeSubTab === 'cards'
                  ? 'bg-slate-900 dark:bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800'
              }`}
            >
              <Key className="w-3.5 h-3.5 shrink-0" />
              <span>{isAr ? 'بطاقات العملاء (A7)' : 'Client Cards (A7)'}</span>
            </button>
          )}

          {allowedSubTabs.sales && (
            <button
              type="button"
              onClick={() => onSubTabChange('sales')}
              className={`px-3.5 py-2 rounded-lg text-xs font-extrabold uppercase tracking-wider transition cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeSubTab === 'sales'
                  ? 'bg-slate-900 dark:bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800'
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5 shrink-0" />
              <span>{isAr ? 'المبيعات والعملاء' : 'Sales Pipeline'}</span>
            </button>
          )}
        </div>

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
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold uppercase tracking-wider rounded-xl shadow-xs transition cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>{isAr ? 'تسجيل عميل جديد' : 'Register Client'}</span>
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
