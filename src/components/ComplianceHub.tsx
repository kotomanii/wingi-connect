import React, { useEffect, Suspense } from 'react';
import { History, Camera } from 'lucide-react';
import { BillingRecord, Client, ServiceLog, UserProfile } from '../types';
import { useLanguage } from '../utils/LanguageContext';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import WingiLoader from './WingiLoader';

const ArchiveManager = lazyWithRetry(() => import('./ArchiveManager'));
const PhotoMetadataInspector = lazyWithRetry(() => import('./PhotoMetadataInspector'));

export type ComplianceSubTab = 'archive' | 'photo_audit';

interface ComplianceHubProps {
  clients: Client[];
  serviceLogs: ServiceLog[];
  billingRecords: BillingRecord[];
  currentUser?: UserProfile;
  userRole: string;
  canExportReports: boolean;
  activeSubTab: ComplianceSubTab;
  onSubTabChange: (subTab: ComplianceSubTab) => void;
  allowedSubTabs: {
    archive: boolean;
    photoAudit: boolean;
  };
}

export default function ComplianceHub({
  clients,
  serviceLogs,
  billingRecords,
  currentUser,
  userRole,
  canExportReports,
  activeSubTab,
  onSubTabChange,
  allowedSubTabs,
}: ComplianceHubProps) {
  const { language } = useLanguage();
  const isAr = language === 'ar';

  useEffect(() => {
    const isCurrentAllowed =
      (activeSubTab === 'archive' && allowedSubTabs.archive) ||
      (activeSubTab === 'photo_audit' && allowedSubTabs.photoAudit);

    if (!isCurrentAllowed) {
      if (allowedSubTabs.archive) onSubTabChange('archive');
      else if (allowedSubTabs.photoAudit) onSubTabChange('photo_audit');
    }
  }, [activeSubTab, allowedSubTabs.archive, allowedSubTabs.photoAudit]);

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto scrollbar-none">
          {allowedSubTabs.archive && (
            <button
              type="button"
              onClick={() => onSubTabChange('archive')}
              className={`px-3.5 py-2 rounded-lg text-xs font-extrabold uppercase tracking-wider transition cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeSubTab === 'archive'
                  ? 'bg-slate-900 dark:bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800'
              }`}
            >
              <History className="w-3.5 h-3.5 shrink-0" />
              <span>{isAr ? 'أرشيف الامتثال والشهادات' : 'Compliance Archive'}</span>
            </button>
          )}

          {allowedSubTabs.photoAudit && (
            <button
              type="button"
              onClick={() => onSubTabChange('photo_audit')}
              className={`px-3.5 py-2 rounded-lg text-xs font-extrabold uppercase tracking-wider transition cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeSubTab === 'photo_audit'
                  ? 'bg-slate-900 dark:bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800'
              }`}
            >
              <Camera className="w-3.5 h-3.5 shrink-0" />
              <span>{isAr ? 'تدقيق صور GPS' : 'GPS Photo Audit'}</span>
            </button>
          )}
        </div>
      </div>

      <Suspense fallback={<div className="min-h-[280px] flex items-center justify-center"><WingiLoader fullScreen={false} size="sm" /></div>}>
        {activeSubTab === 'archive' && allowedSubTabs.archive && (
          <ArchiveManager
            clients={clients}
            serviceLogs={serviceLogs}
            billingRecords={billingRecords}
            userRole={userRole}
            canExportReports={canExportReports}
          />
        )}

        {activeSubTab === 'photo_audit' && allowedSubTabs.photoAudit && (
          <PhotoMetadataInspector
            clients={clients}
            serviceLogs={serviceLogs}
            currentUser={currentUser}
            userRole={userRole}
          />
        )}
      </Suspense>
    </div>
  );
}
