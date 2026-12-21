import React, { useEffect, Suspense } from 'react';
import { History, Camera, Mail } from 'lucide-react';
import { BillingRecord, Client, ServiceLog, UserProfile } from '../types';
import { useLanguage } from '../utils/LanguageContext';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import WingiLoader from './WingiLoader';
import OriginAwareMenu, { OriginAwareMenuItem } from './OriginAwareMenu';

const ArchiveManager = lazyWithRetry(() => import('./ArchiveManager'));
const PhotoMetadataInspector = lazyWithRetry(() => import('./PhotoMetadataInspector'));
const EmailBackupManager = lazyWithRetry(() => import('./EmailBackupManager'));

export type ComplianceSubTab = 'archive' | 'photo_audit' | 'email_backup';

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
    emailBackup?: boolean;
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
  const isEmailBackupAllowed = allowedSubTabs.emailBackup !== false;

  useEffect(() => {
    const isCurrentAllowed =
      (activeSubTab === 'archive' && allowedSubTabs.archive) ||
      (activeSubTab === 'photo_audit' && allowedSubTabs.photoAudit) ||
      (activeSubTab === 'email_backup' && isEmailBackupAllowed);

    if (!isCurrentAllowed) {
      if (allowedSubTabs.archive) onSubTabChange('archive');
      else if (allowedSubTabs.photoAudit) onSubTabChange('photo_audit');
      else if (isEmailBackupAllowed) onSubTabChange('email_backup');
    }
  }, [activeSubTab, allowedSubTabs.archive, allowedSubTabs.photoAudit, isEmailBackupAllowed]);

  const subTabItems: OriginAwareMenuItem[] = (
    [
      allowedSubTabs.archive
        ? {
            id: 'archive',
            label: isAr ? 'الشهادات والأرشيف' : 'Certificates & Archive',
            description: isAr ? 'سجلات الخدمة وشهادات النظافة' : 'Compliance certs & saved logs',
            icon: History,
            iconColorClass: 'text-[#0d949b] dark:text-[#4ad6dc]',
          }
        : null,
      allowedSubTabs.photoAudit
        ? {
            id: 'photo_audit',
            label: isAr ? 'تدقيق صور GPS' : 'Photo Audit (GPS)',
            description: isAr ? 'مطابقة الصور والمواقع' : 'Verify timestamps & locations',
            icon: Camera,
            iconColorClass: 'text-amber-600 dark:text-amber-400',
          }
        : null,
      isEmailBackupAllowed
        ? {
            id: 'email_backup',
            label: isAr ? 'النسخ الاحتياطي' : 'Email Backup',
            description: isAr ? 'حفظ واستعادة البيانات' : 'Backup & restore snapshots',
            icon: Mail,
            iconColorClass: 'text-indigo-600 dark:text-indigo-400',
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
          onSelect={(id) => onSubTabChange(id as ComplianceSubTab)}
          language={isAr ? 'ar' : 'en'}
          menuTitle={isAr ? 'السجلات والتدقيق' : 'Records & Audit'}
          menuWidth={295}
          ariaLabel={isAr ? 'قائمة أقسام السجلات والتدقيق' : 'Records & Audit Sub-Tabs'}
        />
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

        {activeSubTab === 'email_backup' && isEmailBackupAllowed && (
          <EmailBackupManager
            clients={clients}
            serviceLogs={serviceLogs}
            billingRecords={billingRecords}
            currentUser={currentUser}
          />
        )}
      </Suspense>
    </div>
  );
}
