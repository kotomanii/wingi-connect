import React, { useEffect, Suspense } from 'react';
import { MessageSquare, Sparkles } from 'lucide-react';
import { BillingRecord, Client, ServiceLog, UserProfile, WhatsAppTemplateType } from '../types';
import { useLanguage } from '../utils/LanguageContext';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import WingiLoader from './WingiLoader';
import OriginAwareMenu, { OriginAwareMenuItem } from './OriginAwareMenu';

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

  const subTabItems: OriginAwareMenuItem[] = (
    [
      allowedSubTabs.whatsapp
        ? {
            id: 'whatsapp',
            label: isAr ? 'واتساب' : 'WhatsApp',
            description: isAr ? 'إرسال الرسائل وسجل الإرسال' : 'Send messages & logs',
            icon: MessageSquare,
            iconColorClass: 'text-emerald-600 dark:text-emerald-400',
          }
        : null,
      allowedSubTabs.templates
        ? {
            id: 'templates',
            label: isAr ? 'القوالب' : 'Templates',
            description: isAr ? 'تحرير الرسائل الجاهزة' : 'Edit reusable messages',
            icon: Sparkles,
            iconColorClass: 'text-[#0d949b] dark:text-[#4ad6dc]',
          }
        : null,
    ] as (OriginAwareMenuItem | null)[]
  ).filter((item): item is OriginAwareMenuItem => item !== null);

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3">
        <OriginAwareMenu
          items={subTabItems}
          activeId={activeSubTab}
          onSelect={(id) => onSubTabChange(id as CommunicationsSubTab)}
          language={isAr ? 'ar' : 'en'}
          menuTitle={isAr ? 'واتساب والقوالب' : 'WhatsApp & Templates'}
          menuWidth={270}
          ariaLabel={isAr ? 'قائمة أقسام التواصل' : 'Communications Sub-Tabs'}
        />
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
