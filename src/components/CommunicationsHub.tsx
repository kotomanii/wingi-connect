import React, { useEffect, Suspense } from 'react';
import { MessageSquare, Sparkles } from 'lucide-react';
import { BillingRecord, Client, ServiceLog, UserProfile, WhatsAppTemplateType } from '../types';
import { useLanguage } from '../utils/LanguageContext';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import WingiLoader from './WingiLoader';

const WhatsAppCenter = lazyWithRetry(() => import('./WhatsAppCenter'));
const TemplateStudio = lazyWithRetry(() => import('./TemplateStudio'));

export type CommunicationsSubTab = 'whatsapp' | 'templates';

interface CommunicationsHubProps {
  clients: Client[];
  serviceLogs: ServiceLog[];
  billingRecords: BillingRecord[];
  currentUser: UserProfile;
  preselectedClient: Client | null;
  preselectedTemplate: WhatsAppTemplateType | string | null;
  onClearPreselections: () => void;
  activeSubTab: CommunicationsSubTab;
  onSubTabChange: (subTab: CommunicationsSubTab) => void;
  allowedSubTabs: {
    whatsapp: boolean;
    templates: boolean;
  };
}

export default function CommunicationsHub({
  clients,
  serviceLogs,
  billingRecords,
  currentUser,
  preselectedClient,
  preselectedTemplate,
  onClearPreselections,
  activeSubTab,
  onSubTabChange,
  allowedSubTabs,
}: CommunicationsHubProps) {
  const { language } = useLanguage();
  const isAr = language === 'ar';

  useEffect(() => {
    const isCurrentAllowed =
      (activeSubTab === 'whatsapp' && allowedSubTabs.whatsapp) ||
      (activeSubTab === 'templates' && allowedSubTabs.templates);

    if (!isCurrentAllowed) {
      if (allowedSubTabs.whatsapp) onSubTabChange('whatsapp');
      else if (allowedSubTabs.templates) onSubTabChange('templates');
    }
  }, [activeSubTab, allowedSubTabs.whatsapp, allowedSubTabs.templates]);

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto scrollbar-none">
          {allowedSubTabs.whatsapp && (
            <button
              type="button"
              onClick={() => onSubTabChange('whatsapp')}
              className={`px-3.5 py-2 rounded-lg text-xs font-extrabold uppercase tracking-wider transition cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeSubTab === 'whatsapp'
                  ? 'bg-slate-900 dark:bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5 shrink-0" />
              <span>{isAr ? 'مركز الواتساب' : 'WhatsApp Desk'}</span>
            </button>
          )}

          {allowedSubTabs.templates && (
            <button
              type="button"
              onClick={() => onSubTabChange('templates')}
              className={`px-3.5 py-2 rounded-lg text-xs font-extrabold uppercase tracking-wider transition cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeSubTab === 'templates'
                  ? 'bg-slate-900 dark:bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>{isAr ? 'أستوديو القوالب' : 'Template Studio'}</span>
            </button>
          )}
        </div>
      </div>

      <Suspense fallback={<div className="min-h-[280px] flex items-center justify-center"><WingiLoader fullScreen={false} size="sm" /></div>}>
        {activeSubTab === 'whatsapp' && allowedSubTabs.whatsapp && (
          <WhatsAppCenter
            clients={clients}
            serviceLogs={serviceLogs}
            billingRecords={billingRecords}
            currentUser={currentUser}
            preselectedClient={preselectedClient}
            preselectedTemplate={preselectedTemplate as WhatsAppTemplateType | null}
            onClearPreselections={onClearPreselections}
          />
        )}

        {activeSubTab === 'templates' && allowedSubTabs.templates && (
          <TemplateStudio currentUser={currentUser} />
        )}
      </Suspense>
    </div>
  );
}
