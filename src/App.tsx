import React, { useState, useEffect, useRef, useMemo, useCallback, Suspense } from 'react';
import { lazyWithRetry } from './utils/lazyWithRetry';
import { db, auth, onAuthStateChanged, firebaseSignOut, testFirestoreConnection, reconnectFirestoreNetwork, clearCloudFallbackFlags, collection, onSnapshot, addDoc, doc, updateDoc, deleteDoc, getDocFromServer, getDocsFromServer, ACTIVE_FIREBASE_PROJECT_ID, ACTIVE_FIRESTORE_DATABASE_ID, setDoc, strictSetDocToCloud, strictUpdateDocToCloud, isFirestoreOfflineOrUnavailableError, getDocs, query, orderBy, limit, handleFirestoreError, OperationType, cacheServiceLogsFallback } from './firebase';
import { subscribeServiceLogsSafe, fetchAllServiceLogsPaginated } from './utils/serviceLogsSync';
import { Client, OffDay, ServiceLog, BillingRecord } from './types';
import {
  isAppOnlineNow,
  probeConnectivity,
  subscribeConnectivity,
} from './utils/networkConnectivity';

import type { ClientsSubTab } from './components/ClientsWorkspace';
import type { ComplianceSubTab } from './components/ComplianceHub';
import type { FinanceSubTab } from './components/FinanceHub';
import type { CommunicationsSubTab } from './components/CommunicationsHub';
import type { RouteOpsSubTab } from './components/RouteScheduleOps';
import WingiLogo from './components/WingiLogo';
import WingiLoader, { WingiInlineLoader } from './components/WingiLoader';
import ServiceNotificationBell from './components/ServiceNotificationBell';
import DevicePushModal from './components/DevicePushModal';
import FloatingScrollButton from './components/FloatingScrollButton';
import FirestoreSyncAlertModal from './components/FirestoreSyncAlertModal';
import PWAInstallButton from './components/PWAInstallButton';
import OfflineIndicator from './components/OfflineIndicator';
import { cleanContractTerms } from './utils/contractUtils';
import { useLanguage } from './utils/LanguageContext';
import { APP_VERSION } from './version';
import {
  getStaffSessionState,
  recordStaffAction,
  recordStaffScreenOpen,
  resetStaffSessionTelemetry,
  formatTabLabel,
} from './utils/staffActivityTracker';
import {
  SyncDiagnosticDetail,
  classifyFirestoreError,
  clearLastDiagnosticError,
  getFirestoreSyncSnapshot,
} from './utils/firestoreSyncState';
import {
  ALL_MAPPED_TAB_IDS,
  WORKSPACE_MEMBER_TABS,
  WorkspaceId,
  isWorkspacePermitted,
  resolveWorkspaceTarget,
} from './utils/workspaceConfig';
import { Sparkles, AlertCircle, RefreshCw, ClipboardList, CreditCard, Check, Shield, ShieldAlert, User, LogOut, Settings, ArrowLeft, MessageSquare, History, Sun, Moon, Route, MoreVertical, ChevronDown, Key, Lock, Download, X, Bell, Upload, Database } from 'lucide-react';
import type { ExportReportType } from './components/DataExportCenterModal';
import { UserProfile, TabAccessGrant, EmployeeTabPermissionsProfile } from './types';
import { OPERATIONS_HUB_MODULES, getRoleDefaultPermission } from './utils/tabPermissionsConfig';
import EmployeeAwaitingAccessView from './components/EmployeeAwaitingAccessView';
import AppTourModal, { isDeviceTourRemembered } from './components/AppTourModal';
import { syncQueuedData, getQueuedConsumables, getQueuedServiceLogs, getTotalPendingOfflineCount } from './utils/OfflineSync';
import {
  isPushSupported,
  subscribeDeviceToPush,
  syncExistingPushSubscription,
  checkDevicePushSubscription
} from './utils/pushNotifications';
import PasswordDeleteConfirmModal from './components/PasswordDeleteConfirmModal';
import { AnimatedCheckmark } from './components/SaveActionButton';
import { AppToastDetail, showAppToast } from './utils/appToast';
import {
  getAllFastClients,
  saveAllFastClients,
  saveFastClient,
  getAllFastServiceLogs,
  saveAllFastServiceLogs,
  getAllFastBillingRecords,
  saveAllFastBillingRecords,
  mergePreserveMediaLogs,
} from './utils/portalFastStorage';
import {
  collectLocalDeviceCacheRecords,
  exportLocalDeviceCacheSnapshot,
  uploadLocalDeviceCacheToCloud,
} from './utils/disasterRecovery';

const ClientsWorkspace = lazyWithRetry(() => import('./components/ClientsWorkspace'));
const ComplianceHub = lazyWithRetry(() => import('./components/ComplianceHub'));
const FinanceHub = lazyWithRetry(() => import('./components/FinanceHub'));
const CommunicationsHub = lazyWithRetry(() => import('./components/CommunicationsHub'));
const RouteScheduleOps = lazyWithRetry(() => import('./components/RouteScheduleOps'));
const SignInGate = lazyWithRetry(() => import('./components/SignInGate'));
const ITManager = lazyWithRetry(() => import('./components/ITManager'));
const ProfileSettings = lazyWithRetry(() => import('./components/ProfileSettings'));
const ClientPortal = lazyWithRetry(() => import('./components/ClientPortal'));
const HomePage = lazyWithRetry(() => import('./components/HomePage'));
const ServiceRequestModal = lazyWithRetry(() => import('./components/ServiceRequestModal'));
const DataExportCenterModal = lazyWithRetry(() => import('./components/DataExportCenterModal'));
const PublicCertificateDocumentView = lazyWithRetry(() => import('./components/PublicCertificateDocumentView'));
const EmployeeChat = lazyWithRetry(() => import('./components/EmployeeChat'));

import { deduplicateProfiles, getCanonicalEmail, isOwnerEmail, PRIMARY_OWNER_EMAIL } from './utils/userPrivacy';
import {
  BOOTSTRAP_OWNER_PASSWORD_HASH,
  BOOTSTRAP_OWNER_PIN_HASH,
  BOOTSTRAP_STAFF_PIN_HASH,
} from './utils/security';

const AVAILABLE_PROFILES: UserProfile[] = [
  {
    id: 'p1',
    name: 'Ahmed Hussein',
    role: 'owner',
    email: 'itzjustahmed@gmail.com',
    avatarColor: 'bg-indigo-600',
    passcode: BOOTSTRAP_OWNER_PIN_HASH
  },
  {
    id: 'p_sales',
    name: 'Zaid Al-Harbi (Sales)',
    role: 'sales',
    email: 'sales@wingico.com',
    avatarColor: 'bg-emerald-600',
    passcode: BOOTSTRAP_STAFF_PIN_HASH
  },
  {
    id: 'p_it',
    name: 'IT Support Desk',
    role: 'it',
    email: 'it@wingico.com',
    avatarColor: 'bg-purple-600',
    passcode: BOOTSTRAP_STAFF_PIN_HASH
  }
];

export default function App() {
  const { language, setLanguage, t, isRtl, theme, setTheme } = useLanguage();
  const [currentUser, setCurrentUser] = useState<UserProfile>(() => {
    const cached = localStorage.getItem('wingi_current_user');
    if (cached) {
      try {
        return JSON.parse(cached);
      } catch (e) {}
    }
    return AVAILABLE_PROFILES[0];
  });
  const [tabAccessGrants, setTabAccessGrants] = useState<TabAccessGrant[]>(() => {
    try {
      const cached = localStorage.getItem('wingi_tab_access_grants');
      return cached ? JSON.parse(cached) : [];
    } catch {
      return [];
    }
  });
  const [employeeTabPermissions, setEmployeeTabPermissions] = useState<Record<string, EmployeeTabPermissionsProfile>>(() => {
    try {
      const cached = localStorage.getItem('wingi_employee_tab_permissions');
      return cached ? JSON.parse(cached) : {};
    } catch {
      return {};
    }
  });
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    return localStorage.getItem('wingi_authenticated') === 'true';
  });
  const [isQuotaExceeded, setIsQuotaExceeded] = useState<boolean>(() => {
    return localStorage.getItem('wingi_quota_exceeded') === 'true';
  });
  const [quotaErrorDetail, setQuotaErrorDetail] = useState<SyncDiagnosticDetail | null>(null);
  const [userProfiles, setUserProfiles] = useState<UserProfile[]>([]);
  const [profilesLoading, setProfilesLoading] = useState(true);

  // Combined & deduplicated list of Firestore profiles + predefined accounts
  const allManagedProfiles = useMemo(() => {
    const list = [...userProfiles];
    AVAILABLE_PROFILES.forEach(p => {
      const pCanon = getCanonicalEmail(p.email);
      if (!list.some(existing => getCanonicalEmail(existing.email) === pCanon || existing.id === p.id)) {
        list.push(p);
      }
    });
    return deduplicateProfiles(list);
  }, [userProfiles]);

  // Instant local cache hydration from previous real Firestore sync (no fake hardcoded demo clients)
  const [clients, setClients] = useState<Client[]>(() => {
    const LEGACY_DEMO_CLIENT_IDS = new Set(['client_1', 'client_2', 'client_3']);
    try {
      const cached = localStorage.getItem('wingi_cached_clients');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) {
          const cleaned = parsed.filter((p) => p && p.id && !LEGACY_DEMO_CLIENT_IDS.has(p.id));
          if (cleaned.length !== parsed.length) {
            localStorage.setItem('wingi_cached_clients', JSON.stringify(cleaned));
          }
          return cleaned;
        }
      }
    } catch (e) {}
    return [];
  });
  const [offDays, setOffDays] = useState<any[]>(() => {
    try {
      const cached = localStorage.getItem('wingi_cached_offdays');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {}
    return [];
  });
  const [serviceLogs, setServiceLogs] = useState<ServiceLog[]>(() => {
    const LEGACY_DEMO_LOG_IDS = new Set([
      'log_hist_1', 'log_hist_2', 'log_1', 'log_hist_3',
      'log_hist_4', 'log_2', 'log_hist_5', 'log_hist_aug_1', 'log_hist_aug_2'
    ]);
    try {
      let combined: ServiceLog[] = [];
      const existingIds = new Set<string>();
      const cached = localStorage.getItem('wingi_cached_service_logs');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) {
          parsed.forEach(p => {
            if (p && p.id && !LEGACY_DEMO_LOG_IDS.has(p.id) && !existingIds.has(p.id)) {
              combined.push(p);
              existingIds.add(p.id);
            }
          });
        }
      }
      const backup = localStorage.getItem('wingi_backup_service_logs');
      if (backup) {
        const parsedBackup = JSON.parse(backup);
        if (Array.isArray(parsedBackup)) {
          parsedBackup.forEach(b => {
            if (b && b.id && !LEGACY_DEMO_LOG_IDS.has(b.id) && !existingIds.has(b.id)) {
              combined.push(b);
              existingIds.add(b.id);
            }
          });
        }
      }
      return combined;
    } catch (e) {}
    return [];
  });
  const [billingRecords, setBillingRecords] = useState<BillingRecord[]>(() => {
    try {
      const cached = localStorage.getItem('wingi_cached_billing_records');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {}
    return [];
  });
  const [queuedCount, setQueuedCount] = useState<number>(0);
  const [isAppInitializing, setIsAppInitializing] = useState<boolean>(true);
  const [isSplashExiting, setIsSplashExiting] = useState<boolean>(false);
  const [isNavigatingHome, setIsNavigatingHome] = useState<boolean>(false);
  const splashFinishRef = useRef<boolean>(false);

  const triggerSplashExit = useCallback(() => {
    if (splashFinishRef.current) return;
    splashFinishRef.current = true;
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      setIsAppInitializing(false);
      setIsLoading(false);
      return;
    }
    setIsSplashExiting(true);
    window.setTimeout(() => {
      setIsAppInitializing(false);
      setIsLoading(false);
    }, 320);
  }, []);

  // Merge real server service logs with offline-queued ones
  const fullyMergedServiceLogs = React.useMemo(() => {
    // 1. Load any offline queued service logs
    const offlineLogs: ServiceLog[] = getQueuedServiceLogs().map(q => ({
      id: q.id || `offline_temp_log_${Date.now()}`,
      clientId: q.logPayload.clientId,
      clientName: q.logPayload.clientName,
      originalDate: q.logPayload.originalDate,
      rescheduledDate: q.logPayload.rescheduledDate,
      status: q.logPayload.status as any,
      comments: q.logPayload.comments,
      updatedAt: q.logPayload.updatedAt,
      timeIn: q.logPayload.timeIn,
      timeOut: q.logPayload.timeOut,
      beforeMedia: q.logPayload.beforeMedia,
      afterMedia: q.logPayload.afterMedia,
      beforeMediaMeta: q.logPayload.beforeMediaMeta,
      afterMediaMeta: q.logPayload.afterMediaMeta,
      beforePicture: q.logPayload.beforePicture,
      afterPicture: q.logPayload.afterPicture,
      clientSigneeName: q.logPayload.clientSigneeName,
      clientSignature: q.logPayload.clientSignature,
      signedAt: q.logPayload.signedAt,
      isSigned: (q.logPayload as any).isSigned,
      unsignedReasonCategory: q.logPayload.unsignedReasonCategory,
      unsignedReasonDetails: q.logPayload.unsignedReasonDetails,
      hasIssue: (q.logPayload as any).hasIssue,
      issueTypes: (q.logPayload as any).issueTypes,
      issueSeverity: (q.logPayload as any).issueSeverity,
      issueDetails: (q.logPayload as any).issueDetails,
      notifyManagement: (q.logPayload as any).notifyManagement,
      notifyClient: (q.logPayload as any).notifyClient,
      damagePhotos: q.logPayload.damagePhotos,
      damageMediaMeta: q.logPayload.damageMediaMeta,
      isOfflineQueued: true
    } as any));

    const overriddenKeys = new Set(
      offlineLogs.map((l) => `${l.clientId}_${(l.originalDate || '').split('T')[0].trim()}`)
    );
    return [
      ...offlineLogs,
      ...serviceLogs.filter(
        (l) => !overriddenKeys.has(`${l.clientId}_${(l.originalDate || '').split('T')[0].trim()}`)
      ),
    ];
  }, [serviceLogs, queuedCount]);
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [isPublicCertificateDoc, setIsPublicCertificateDoc] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const searchParams = new URLSearchParams(window.location.search);
      const hash = window.location.hash || '';
      const hashQueryIdx = hash.indexOf('?');
      const hashQuery = hashQueryIdx !== -1 ? hash.substring(hashQueryIdx + 1) : hash.replace(/^#\/?/, '');
      const hashParams = new URLSearchParams(hashQuery);
      if (
        searchParams.has('verify') || 
        searchParams.has('cert') || 
        searchParams.has('doc') || 
        searchParams.has('qr_compliance') ||
        hashParams.has('verify') ||
        hashParams.has('cert') ||
        hashParams.has('doc')
      ) {
        return true;
      }
    }
    return false;
  });
  const [pendingServiceOrder, setPendingServiceOrder] = useState<{ serviceName: string; notes?: string } | null>(null);
  const [isHomePage, setIsHomePage] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const searchParams = new URLSearchParams(window.location.search);
      const hash = window.location.hash || '';
      const hashQueryIdx = hash.indexOf('?');
      const hashQuery = hashQueryIdx !== -1 ? hash.substring(hashQueryIdx + 1) : hash.replace(/^#\/?/, '');
      const hashParams = new URLSearchParams(hashQuery);
      const pathname = window.location.pathname.toLowerCase();

      // If URL is for QR verification document, bypass home
      if (
        searchParams.has('verify') || 
        searchParams.has('cert') || 
        searchParams.has('doc') || 
        searchParams.has('qr_compliance') ||
        hashParams.has('verify') ||
        hashParams.has('cert') ||
        hashParams.has('doc')
      ) {
        return false;
      }

      // If URL has direct magic parameters pointing directly to client, franchise, or employee portal, bypass home
      if (
        pathname.includes('/portal') ||
        pathname.includes('/client') ||
        searchParams.has('client') ||
        searchParams.has('portal') ||
        searchParams.has('clientId') ||
        searchParams.has('franchise') ||
        searchParams.has('franchiseId') ||
        searchParams.has('magicToken') ||
        searchParams.has('token') ||
        searchParams.has('cid') ||
        searchParams.has('id') ||
        hashParams.has('client') ||
        hashParams.has('portal') ||
        hashParams.has('clientId') ||
        hashParams.has('franchise') ||
        hashParams.has('franchiseId') ||
        hashParams.has('magicToken') ||
        hashParams.has('token') ||
        hashParams.has('cid') ||
        hashParams.has('id')
      ) {
        return false;
      }
    }
    return true; // Default to official HomePage
  });
  const [isClientPortal, setIsClientPortal] = useState<boolean>(() => {
    // Check if URL contains direct magic access link parameters or path
    if (typeof window !== 'undefined') {
      const searchParams = new URLSearchParams(window.location.search);
      const hash = window.location.hash || '';
      const hashQueryIdx = hash.indexOf('?');
      const hashQuery = hashQueryIdx !== -1 ? hash.substring(hashQueryIdx + 1) : hash.replace(/^#\/?/, '');
      const hashParams = new URLSearchParams(hashQuery);
      const pathname = window.location.pathname.toLowerCase();

      // If URL is for QR verification document, do not route to Client Portal
      if (
        searchParams.has('verify') || 
        searchParams.has('cert') || 
        searchParams.has('doc') || 
        searchParams.has('qr_compliance') ||
        hashParams.has('verify') ||
        hashParams.has('cert') ||
        hashParams.has('doc')
      ) {
        return false;
      }

      // PRIORITY 1: Explicit URL parameter pointing to a client, portal, or franchise
      const hasDirectPortalParam =
        pathname.includes('/portal') ||
        pathname.includes('/client') ||
        searchParams.has('client') ||
        searchParams.has('portal') ||
        searchParams.has('clientId') ||
        searchParams.has('franchise') ||
        searchParams.has('franchiseId') ||
        searchParams.has('magicToken') ||
        searchParams.has('token') ||
        searchParams.has('cid') ||
        searchParams.has('id') ||
        hashParams.has('client') ||
        hashParams.has('portal') ||
        hashParams.has('clientId') ||
        hashParams.has('franchise') ||
        hashParams.has('franchiseId') ||
        hashParams.has('magicToken') ||
        hashParams.has('token') ||
        hashParams.has('cid') ||
        hashParams.has('id');

      if (hasDirectPortalParam) {
        return true;
      }

      const magicToken = searchParams.get('clientId') || 
                         searchParams.get('clientToken') || 
                         searchParams.get('magicToken') || 
                         searchParams.get('token') || 
                         searchParams.get('client') || 
                         searchParams.get('portal') || 
                         searchParams.get('cid') || 
                         searchParams.get('id') || 
                         searchParams.get('franchise') ||
                         hashParams.get('clientId') || 
                         hashParams.get('token') || 
                         hashParams.get('magicToken') || 
                         hashParams.get('client') || 
                         hashParams.get('portal') || 
                         hashParams.get('cid') || 
                         hashParams.get('id') || 
                         hashParams.get('franchise') ||
                         sessionStorage.getItem('wingi_portal_magic_token');

      if (magicToken && magicToken !== 'undefined' && magicToken !== 'null' && magicToken.trim().length > 0) {
        try {
          sessionStorage.setItem('wingi_portal_magic_token', magicToken.trim());
        } catch (e) {}
        return true;
      }
    }

    // Respect any explicitly saved view preference, or default to client portal
    const savedPref = localStorage.getItem('wingi_view_preference');
    if (savedPref) {
      return savedPref === 'client';
    }

    // If authenticated as employee, default to employee dashboard; otherwise client portal
    const isEmpAuthenticated = localStorage.getItem('wingi_authenticated') === 'true';
    if (isEmpAuthenticated) {
      return false;
    }
    return true;
  });
  const [activeMainTab, setActiveMainTab] = useState<'contracts' | 'client_cards' | 'schedules' | 'logistics' | 'trip' | 'accounting' | 'income_split' | 'owner_payment_schedule' | 'it_desk' | 'profile_settings' | 'expenses' | 'whatsapp' | 'archive' | 'photo_audit' | 'email_backup' | 'sales_desk' | 'templates' | 'route_schedule_ops' | 'team_chat' | 'messages'>('contracts');
  const [isFloatingChatOpen, setIsFloatingChatOpen] = useState<boolean>(false);
  const [unreadChatCount, setUnreadChatCount] = useState<number>(0);
  const [isOpsNavOpen, setIsOpsNavOpen] = useState<boolean>(false);
  const [isExportCenterOpen, setIsExportCenterOpen] = useState<boolean>(false);
  const [exportCenterInitialTab, setExportCenterInitialTab] = useState<ExportReportType>('clients');

  // Real-time unread messages listener across team channels & direct messages (employees only, bounded)
  useEffect(() => {
    if (!isAuthenticated || isClientPortal || isHomePage || isPublicCertificateDoc) {
      setUnreadChatCount(0);
      return;
    }

    const chatQuery = query(
      collection(db, 'chat_messages'),
      orderBy('timestamp', 'desc'),
      limit(200)
    );

    const unsub = onSnapshot(chatQuery, (snapshot) => {
      const lastRead = typeof window !== 'undefined' ? (localStorage.getItem('wingi_last_read_messages') || '') : '';
      const currentUserId = currentUser?.id || currentUser?.email || '';
      let count = 0;
      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        if (data.senderId === currentUserId || (currentUser?.email && data.senderId === currentUser.email)) return;
        if (data.recipientId && data.recipientId !== currentUserId && data.recipientId !== currentUser?.email) return;
        if (!lastRead || (data.timestamp || '') > lastRead) {
          count++;
        }
      });
      setUnreadChatCount(count);
    }, (err) => console.warn('chat_messages count listener error:', err));

    return () => unsub();
  }, [currentUser, isAuthenticated, isClientPortal, isHomePage, isPublicCertificateDoc]);

  // Mark messages as read when messages screen or floating window is opened
  useEffect(() => {
    if (isFloatingChatOpen || activeMainTab === 'messages' || activeMainTab === 'team_chat') {
      localStorage.setItem('wingi_last_read_messages', new Date().toISOString());
      setUnreadChatCount(0);
    }
  }, [isFloatingChatOpen, activeMainTab]);

  // Auto scroll adjustment for employee portal operations tab selection
  const opsTabsBarRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (activeMainTab && opsTabsBarRef.current) {
      opsTabsBarRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [activeMainTab]);

  useEffect(() => {
    if (isOpsNavOpen && opsTabsBarRef.current) {
      setTimeout(() => {
        opsTabsBarRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 50);
    }
  }, [isOpsNavOpen]);
  const [isServiceRequestModalOpen, setIsServiceRequestModalOpen] = useState<boolean>(false);
  const [isDevicePushModalOpen, setIsDevicePushModalOpen] = useState<boolean>(false);
  const [isStaffPushSubscribed, setIsStaffPushSubscribed] = useState<boolean>(false);
  const [isTourModalOpen, setIsTourModalOpen] = useState<boolean>(() => {
    return !isDeviceTourRemembered('employee');
  });
  const [isTourForceReplay, setIsTourForceReplay] = useState<boolean>(false);
  const [toasts, setToasts] = useState<AppToastDetail[]>([]);

  useEffect(() => {
    const handleToast = (e: Event) => {
      const customEvent = e as CustomEvent<AppToastDetail>;
      const detail = customEvent.detail;
      if (!detail?.message) return;
      setToasts((prev) => [...prev.slice(-3), detail]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== detail.id));
      }, 4800);
    };
    window.addEventListener('wingi-app-toast', handleToast);
    return () => window.removeEventListener('wingi-app-toast', handleToast);
  }, []);
  const [whatsAppPreselectedClient, setWhatsAppPreselectedClient] = useState<Client | null>(null);
  const [whatsAppPreselectedTemplate, setWhatsAppPreselectedTemplate] = useState<'service_completed' | 'service_scheduled' | 'onboarding' | 'payment_reminder' | 'portal_instructions' | 'portal_direct_link' | 'feedback_request' | 'compliance_alert' | 'custom' | null>(null);
  const [navHistory, setNavHistory] = useState<string[]>(['contracts']);
  const [showForm, setShowForm] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<'connected' | 'checking' | 'failed'>('checking');
  const [isOnline, setIsOnline] = useState<boolean>(() => isAppOnlineNow());
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [cloudEmptyRecoverySummary, setCloudEmptyRecoverySummary] = useState<{
    clients: number;
    serviceLogs: number;
    billingRecords: number;
    offDays: number;
  } | null>(null);
  const [isUploadingLocalCache, setIsUploadingLocalCache] = useState<boolean>(false);
  const [localUploadProgress, setLocalUploadProgress] = useState<string>('');

  // Update queued items count efficiently
  const updateQueuedCount = React.useCallback(() => {
    const total = getTotalPendingOfflineCount();
    setQueuedCount(prev => (prev === total ? prev : total));
  }, []);

  const isSyncingRef = React.useRef<boolean>(false);
  const autoCloudRestoreInFlightRef = React.useRef<boolean>(false);
  const autoCloudRestoreAttemptedRef = React.useRef<boolean>(false);

  // Sync effect and cellular-aware network status listener
  useEffect(() => {
    let wasOnline = isAppOnlineNow();

    const triggerAutoSync = async () => {
      const pendingCount = getTotalPendingOfflineCount();
      if (pendingCount === 0 || isSyncingRef.current) return;

      isSyncingRef.current = true;
      setIsSyncing(true);
      try {
        const res = await syncQueuedData();
        const totalSynced = res.consumablesSynced + res.logsSynced + res.cloudMutationsSynced;
        if (totalSynced > 0) {
          const msg = `Synced ${totalSynced} queued change${totalSynced > 1 ? 's' : ''} with cloud successfully!`;
          showCustomAlert('Offline Data Synced', msg);
        }
        if (res.errors.length > 0) {
          console.error('Some sync errors occurred:', res.errors);
        }
      } catch (err) {
        console.error('Auto-sync failed:', err);
      } finally {
        isSyncingRef.current = false;
        setIsSyncing(false);
        updateQueuedCount();
      }
    };

    const applyConnectivityState = (onlineNow: boolean) => {
      const recoveredFromOffline = !wasOnline && onlineNow;
      wasOnline = onlineNow;
      setIsOnline(onlineNow);
      if (onlineNow) {
        setConnectionStatus('connected');
        if (recoveredFromOffline) {
          void reconnectFirestoreNetwork();
        }
        triggerAutoSync();
      } else {
        setConnectionStatus('failed');
      }
      updateQueuedCount();
    };

    applyConnectivityState(isAppOnlineNow());
    void probeConnectivity(true).then((onlineNow) => {
      applyConnectivityState(onlineNow);
    });

    const unsubConn = subscribeConnectivity((onlineNow) => {
      applyConnectivityState(onlineNow);
    });

    window.addEventListener('wingi_queue_updated', updateQueuedCount);
    // Fallback refresh queue count every 10 seconds
    const queueInterval = setInterval(updateQueuedCount, 10000);

    return () => {
      unsubConn();
      window.removeEventListener('wingi_queue_updated', updateQueuedCount);
      clearInterval(queueInterval);
    };
  }, [updateQueuedCount]);

  // Initial splash screen loading fallback timer (primary completion fires at 3.65s via WingiLoader reveal onComplete)
  useEffect(() => {
    const timer = setTimeout(() => {
      triggerSplashExit();
    }, 3950);
    return () => clearTimeout(timer);
  }, [triggerSplashExit]);

  // Global Home Navigation Listener with smooth Wingi transition animation
  useEffect(() => {
    const handleHomeNav = () => {
      setIsNavigatingHome(true);
      setIsHomePage(true);
      if (window.location.search || window.location.hash) {
        window.history.pushState({}, '', window.location.pathname);
      }
      setTimeout(() => {
        setIsNavigatingHome(false);
      }, 550);
    };

    window.addEventListener('navigate-home', handleHomeNav);
    return () => window.removeEventListener('navigate-home', handleHomeNav);
  }, []);

  // Silently sync staff device for background push notifications if browser permission is already granted
  useEffect(() => {
    if (isAuthenticated && currentUser && currentUser.id && isPushSupported()) {
      syncExistingPushSubscription({
        role: currentUser.role || 'technician',
        userId: currentUser.id,
        userName: currentUser.name,
        userEmail: currentUser.email
      })
        .then((res) => {
          if (res.synced) {
            setIsStaffPushSubscribed(true);
          } else {
            checkDevicePushSubscription()
              .then((sub) => setIsStaffPushSubscribed(!!sub))
              .catch(() => {});
          }
        })
        .catch(err => console.warn('[Staff App Push] Silent sync error:', err));
    }
  }, [isAuthenticated, currentUser?.id, currentUser?.name, currentUser?.role, currentUser?.email]);

  // Listen for dynamic URL changes to switch to Client Portal automatically if portal/client link opened
  useEffect(() => {
    const checkUrlForPortal = () => {
      if (typeof window !== 'undefined') {
        const searchParams = new URLSearchParams(window.location.search);
        const hash = window.location.hash || '';
        const hashQueryIdx = hash.indexOf('?');
        const hashQuery = hashQueryIdx !== -1 ? hash.substring(hashQueryIdx + 1) : hash.replace(/^#\/?/, '');
        const hashParams = new URLSearchParams(hashQuery);
        const pathname = window.location.pathname.toLowerCase();

        // Check if verify/doc view requested
        const isDoc = searchParams.has('verify') || searchParams.has('cert') || searchParams.has('doc') || searchParams.has('qr_compliance') || hashParams.has('verify') || hashParams.has('cert') || hashParams.has('doc');
        if (isDoc) {
          setIsPublicCertificateDoc(true);
          setIsHomePage(false);
          setIsClientPortal(false);
          return;
        }

        const isPortalDirect =
          pathname.includes('/portal') ||
          pathname.includes('/client') ||
          searchParams.has('client') ||
          searchParams.has('portal') ||
          searchParams.has('clientId') ||
          searchParams.has('franchise') ||
          searchParams.has('franchiseId') ||
          searchParams.has('magicToken') ||
          searchParams.has('token') ||
          searchParams.has('cid') ||
          searchParams.has('id') ||
          hashParams.has('client') ||
          hashParams.has('portal') ||
          hashParams.has('clientId') ||
          hashParams.has('franchise') ||
          hashParams.has('franchiseId') ||
          hashParams.has('magicToken') ||
          hashParams.has('token') ||
          hashParams.has('cid') ||
          hashParams.has('id');

        const magicToken = searchParams.get('clientId') || 
                           searchParams.get('clientToken') || 
                           searchParams.get('magicToken') || 
                           searchParams.get('token') || 
                           searchParams.get('client') || 
                           searchParams.get('portal') || 
                           searchParams.get('cid') || 
                           searchParams.get('id') || 
                           searchParams.get('franchise') ||
                           hashParams.get('clientId') || 
                           hashParams.get('token') || 
                           hashParams.get('magicToken') || 
                           hashParams.get('client') || 
                           hashParams.get('portal') || 
                           hashParams.get('cid') || 
                           hashParams.get('id') || 
                           hashParams.get('franchise');

        if (isPortalDirect || (magicToken && magicToken !== 'undefined' && magicToken !== 'null' && magicToken.trim().length > 0)) {
          if (magicToken && magicToken !== '1' && magicToken !== 'true' && magicToken.trim().length > 0) {
            try {
              sessionStorage.setItem('wingi_portal_magic_token', magicToken.trim());
            } catch (e) {}
          }
          setIsClientPortal(true);
          setIsHomePage(false);
          setIsPublicCertificateDoc(false);
        }
      }
    };

    checkUrlForPortal();
    window.addEventListener('popstate', checkUrlForPortal);
    window.addEventListener('hashchange', checkUrlForPortal);
    return () => {
      window.removeEventListener('popstate', checkUrlForPortal);
      window.removeEventListener('hashchange', checkUrlForPortal);
    };
  }, []);

  useEffect(() => {
    const handleQuotaEvent = () => {
      setIsQuotaExceeded(true);
      setConnectionStatus('failed');
      const snap = getFirestoreSyncSnapshot();
      if (snap.lastError && snap.lastError.category === 'quota') {
        setQuotaErrorDetail(snap.lastError);
      }
    };
    const handleQuotaClearedEvent = () => {
      setIsQuotaExceeded(false);
      setQuotaErrorDetail(null);
      if (isAppOnlineNow()) {
        setConnectionStatus('connected');
      }
    };
    window.addEventListener('wingi_quota_exceeded_event', handleQuotaEvent);
    window.addEventListener('wingi_quota_cleared_event', handleQuotaClearedEvent);
    return () => {
      window.removeEventListener('wingi_quota_exceeded_event', handleQuotaEvent);
      window.removeEventListener('wingi_quota_cleared_event', handleQuotaClearedEvent);
    };
  }, []);

  // Firestore non-network diagnostic popup & auth session listener
  const [syncAlertDiagnostic, setSyncAlertDiagnostic] = useState<SyncDiagnosticDetail | null>(null);
  const [syncAlertRetrying, setSyncAlertRetrying] = useState(false);
  const dismissedSyncKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (fbUser) => {
      if (fbUser?.photoURL) {
        setCurrentUser((prev) => {
          if (!prev || prev.photo) return prev;
          const next = { ...prev, photo: fbUser.photoURL || prev.photo };
          try {
            localStorage.setItem('wingi_current_user', JSON.stringify(next));
          } catch (_) {}
          return next;
        });
      }
    });
    return () => unsubAuth();
  }, []);

  const canAutoShowSyncAlertRef = useRef<boolean>(false);
  useEffect(() => {
    canAutoShowSyncAlertRef.current =
      isAuthenticated && !isClientPortal && !isHomePage && !isPublicCertificateDoc;
  }, [isAuthenticated, isClientPortal, isHomePage, isPublicCertificateDoc]);

  useEffect(() => {
    const handleSyncErrorEvent = (e: Event) => {
      const detail = (e as CustomEvent<SyncDiagnosticDetail>).detail;
      if (!detail) return;
      if (!canAutoShowSyncAlertRef.current) return;
      if (detail.isNetworkIssue || detail.category === 'cache_only' || detail.category === 'unauthenticated') {
        return;
      }
      if ((detail.path || '').startsWith('test/') && detail.category !== 'permission' && detail.category !== 'config') {
        return;
      }
      const key = `${detail.category}:${detail.path.split('/')[0]}`;
      if (!dismissedSyncKeysRef.current.has(key)) {
        setSyncAlertDiagnostic(detail);
      }
    };

    const handleOpenDiagnosis = (e: Event) => {
      const detail = (e as CustomEvent<SyncDiagnosticDetail>).detail;
      if (detail) {
        setSyncAlertDiagnostic(detail);
      } else {
        const snap = getFirestoreSyncSnapshot();
        if (snap.lastError) setSyncAlertDiagnostic(snap.lastError);
      }
    };

    window.addEventListener('wingi_firestore_sync_error', handleSyncErrorEvent);
    window.addEventListener('wingi_open_sync_diagnosis', handleOpenDiagnosis);

    return () => {
      window.removeEventListener('wingi_firestore_sync_error', handleSyncErrorEvent);
      window.removeEventListener('wingi_open_sync_diagnosis', handleOpenDiagnosis);
    };
  }, []);

  // Mandatory notification consent states
  const [showMandatoryPrompt, setShowMandatoryPrompt] = useState<boolean>(() => {
    return localStorage.getItem('wingi_notifications_accepted') !== 'true';
  });
  const [isAppClosed, setIsAppClosed] = useState<boolean>(false);

  // Custom visual state alerts to bypass blocking browser dialog popups
  const [dialog, setDialog] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
  } | null>(null);

  const showCustomAlert = (title: string, message: string) => {
    setDialog({
      isOpen: true,
      title,
      message
    });
  };

  const [urlActionStatus, setUrlActionStatus] = useState<{
    loading: boolean;
    result: { success: boolean; message: string; otp?: string } | null;
  } | null>(null);

  // Monitor URL parameters for secure, real-world Gmail-mediated approval buttons
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const approveId = params.get('approve_id');
    const rejectId = params.get('reject_id');

    if (approveId || rejectId) {
      const processAction = async () => {
        setUrlActionStatus({ loading: true, result: null });
        try {
          const id = approveId || rejectId;
          const isApprove = !!approveId;
          const docRef = doc(db, 'pending_signups', id!);
          
          if (isApprove) {
            const otpValue = Math.floor(100000 + Math.random() * 900000).toString();
            await updateDoc(docRef, {
              status: 'approved',
              otp: otpValue
            });
            setUrlActionStatus({
              loading: false,
              result: {
                success: true,
                message: `SUCCESS: Registration request has been APPROVED by administrative clearance. A secure 6-digit dynamic OTP code has been logged in the applicant's real-time terminal.`,
                otp: otpValue
              }
            });
          } else {
            await updateDoc(docRef, {
              status: 'declined'
            });
            setUrlActionStatus({
              loading: false,
              result: {
                success: true,
                message: `SUCCESS: Registration request has been DECLINED by administrative clearance.`
              }
            });
          }
        } catch (err: any) {
          console.error('Error in URL action handler:', err);
          setUrlActionStatus({
            loading: false,
            result: {
              success: false,
              message: `Clearance action failed: ${err.message || String(err)}`
            }
          });
        }
      };
      processAction();
    }
  }, []);

  // Auto-upgrade in-session role cached values for Ahmed Hussein
  useEffect(() => {
    if (currentUser) {
      const emailLower = (currentUser.email || '').toLowerCase().trim();
      if (emailLower === 'itzjustahmed@gmail.com' || emailLower === 'itsjustahmed@gmail.com') {
        if (currentUser.role !== 'owner' || currentUser.name !== 'Ahmed Hussein') {
          const upgraded = { ...currentUser, role: 'owner' as any, name: 'Ahmed Hussein' };
          setCurrentUser(upgraded);
          localStorage.setItem('wingi_current_user', JSON.stringify(upgraded));
        }
      }
    }
  }, [currentUser]);

  // Listen to Firestore updates (strictly isolated by active portal/auth mode)
  useEffect(() => {
    const isClientOrPublicMode = !isAuthenticated && (isClientPortal || isHomePage || isPublicCertificateDoc);
    const isEmployeeAuthGateOnly = !isAuthenticated && !isClientOrPublicMode;

    // Startup Firestore server reachability & rules diagnostic check (only popup on real config/permission blockers)
    testFirestoreConnection().then((res) => {
      if (
        !isClientOrPublicMode &&
        !isEmployeeAuthGateOnly &&
        !res.ok &&
        res.diagnostic &&
        (res.diagnostic.category === 'permission' || res.diagnostic.category === 'config')
      ) {
        const key = `${res.diagnostic.category}:${res.diagnostic.path}`;
        if (!dismissedSyncKeysRef.current.has(key)) {
          setSyncAlertDiagnostic(res.diagnostic);
        }
      }
    });

    // In Client Portal, Home Page, or Public QR Verification mode, NEVER download company-wide collections.
    // ClientPortal & PublicCertificateDocumentView perform isolated single-client queries for <1s sync.
    if (isClientOrPublicMode) {
      setIsLoading(false);
      setProfilesLoading(false);
      setConnectionStatus(isAppOnlineNow() ? 'connected' : 'failed');
      return;
    }

    let unsubscribeClients = () => {};
    let unsubscribeOffDays = () => {};
    let unsubscribeLogs = () => {};
    let unsubscribeBilling = () => {};
    let unsubscribeProfiles = () => {};
    let unsubscribeGrants = () => {};
    let unsubscribePerms = () => {};

    // Staff profiles are needed both at the Employee Sign-In Gate and inside Employee Portal
    setProfilesLoading(true);
    const profilesCollection = collection(db, 'user_profiles');

    unsubscribeProfiles = onSnapshot(
      profilesCollection,
      (snapshot) => {
        const profileData: UserProfile[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as any;
          profileData.push({
            id: docSnap.id,
            ...data,
          });
        });
        setUserProfiles(deduplicateProfiles(profileData));
        setProfilesLoading(false);
      },
      (error) => {
        console.error('Firestore subscription error (user_profiles):', error);
        setProfilesLoading(false);
        try {
          handleFirestoreError(error, OperationType.LIST, 'user_profiles');
        } catch (e) {}
      }
    );

    // At the unauthenticated Employee Sign-In Gate, stop here (don't download clients/logs/bills until signed in)
    if (isEmployeeAuthGateOnly) {
      setIsLoading(false);
      return () => {
        unsubscribeProfiles();
      };
    }

    // --- AUTHENTICATED EMPLOYEE / OPERATIONS PORTAL SYNC ---
    let isCancelled = false;
    let hasCachedFastClients = false;
    let hasCachedFastLogs = false;
    let hasCachedFastBills = false;
    let sawNonEmptyCloudClients = false;
    let sawNonEmptyCloudLogs = false;
    let sawNonEmptyCloudBills = false;

    // Instant IndexedDB hydration (<50ms) so employees see cached clients, bills, and full HD photos immediately
    const fastHydrationPromise = Promise.all([
      getAllFastClients().catch(() => []),
      getAllFastServiceLogs().catch(() => []),
      getAllFastBillingRecords().catch(() => []),
    ]).then(([fastClients, fastLogs, fastBills]) => {
      if (isCancelled) return;
      if (fastClients.length > 0) {
        hasCachedFastClients = true;
        setClients((prev) => (prev.length === 0 ? fastClients : prev));
        setIsLoading(false);
      }
      if (fastLogs.length > 0) {
        hasCachedFastLogs = true;
        setServiceLogs((prev) => (prev.length === 0 ? fastLogs : prev));
      }
      if (fastBills.length > 0) {
        hasCachedFastBills = true;
        setBillingRecords((prev) => (prev.length === 0 ? fastBills : prev));
      }
    });

    const scheduleIdleWrite = (fn: () => void) => {
      if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
        (window as any).requestIdleCallback(fn, { timeout: 2500 });
      } else {
        setTimeout(fn, 80);
      }
    };

    setIsLoading(true);
    const clientsCollection = collection(db, 'clients');

    unsubscribeClients = onSnapshot(
      clientsCollection,
      async (snapshot) => {
        await fastHydrationPromise;
        if (isCancelled) return;
        const clientData: Client[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as Omit<Client, 'id'>;
          if (data.contractTerms) {
            data.contractTerms = cleanContractTerms(data.contractTerms);
          }
          clientData.push({
            id: docSnap.id,
            ...data,
          });
        });
        if (clientData.length > 0) {
          sawNonEmptyCloudClients = true;
          setCloudEmptyRecoverySummary(null);
          setClients(clientData);
          scheduleIdleWrite(() => saveAllFastClients(clientData));
        } else if (!snapshot.metadata?.fromCache && !sawNonEmptyCloudClients) {
          void collectLocalDeviceCacheRecords().then((bundle) => {
            if (isCancelled) return;
            if (bundle.clients.length === 0) {
              if (!hasCachedFastClients) setClients(clientData);
              return;
            }
            setClients((prev) => (prev.length === 0 ? bundle.clients : prev));
            setCloudEmptyRecoverySummary({
              clients: bundle.clients.length,
              serviceLogs: bundle.service_logs.length,
              billingRecords: bundle.billing_records.length,
              offDays: bundle.off_days.length,
            });
            if (!autoCloudRestoreAttemptedRef.current && !autoCloudRestoreInFlightRef.current) {
              autoCloudRestoreAttemptedRef.current = true;
              setTimeout(() => {
                if (isCancelled || autoCloudRestoreInFlightRef.current) return;
                autoCloudRestoreInFlightRef.current = true;
                setIsUploadingLocalCache(true);
                setLocalUploadProgress(
                  language === 'ar'
                    ? `جاري استعادة ${bundle.clients.length} عميل تلقائياً إلى السحابة...`
                    : `Auto-restoring ${bundle.clients.length} cached clients to Cloud...`
                );
                void uploadLocalDeviceCacheToCloud({
                  mode: 'merge_missing',
                  onProgress: (label) => {
                    if (!isCancelled) setLocalUploadProgress(label);
                  },
                })
                  .then((res) => {
                    if (isCancelled) return;
                    setLocalUploadProgress('');
                    if (res.uploadedCount > 0 && res.failedCount === 0) {
                      setCloudEmptyRecoverySummary(null);
                      showAppToast(
                        language === 'ar'
                          ? `تمت استعادة ${res.uploadedByCollection.clients || 0} عميل و ${res.uploadedByCollection.service_logs || 0} زيارة و ${res.uploadedByCollection.billing_records || 0} فاتورة تلقائياً إلى السحابة.`
                          : `Auto-restored ${res.uploadedByCollection.clients || 0} clients, ${res.uploadedByCollection.service_logs || 0} visits, and ${res.uploadedByCollection.billing_records || 0} invoices to Cloud.`,
                        'success',
                        language === 'ar' ? 'تمت الاستعادة التلقائية' : 'Cloud Auto-Restored'
                      );
                    } else if (res.failedCount > 0) {
                      showAppToast(
                        `Auto-restore uploaded ${res.uploadedCount} records (${res.failedCount} failed${res.sampleErrors[0] ? `: ${res.sampleErrors[0]}` : ''}).`,
                        'warning',
                        'Cloud Restore Attention'
                      );
                    }
                  })
                  .catch((err) => {
                    console.warn('Auto cloud cache restore skipped:', err);
                  })
                  .finally(() => {
                    autoCloudRestoreInFlightRef.current = false;
                    if (!isCancelled) {
                      setLocalUploadProgress('');
                      setIsUploadingLocalCache(false);
                    }
                  });
              }, 900);
            }
          });
        } else if (!hasCachedFastClients || sawNonEmptyCloudClients) {
          setClients(clientData);
        }
        setIsLoading(false);
        setConnectionStatus('connected');
      },
      (error) => {
        console.error('Firestore subscription error:', error);
        setIsLoading(false);
        const classified = classifyFirestoreError(error);
        if (classified.code === 'target-id-exists') {
          setConnectionStatus('connected');
        } else if (localStorage.getItem('wingi_quota_exceeded') === 'true') {
          setConnectionStatus('failed');
        } else if (classified.category === 'network') {
          void probeConnectivity(true).then((onlineNow) => {
            setConnectionStatus(onlineNow ? 'connected' : 'failed');
          });
          try {
            handleFirestoreError(error, OperationType.GET, 'clients');
          } catch (e) {}
        } else {
          setConnectionStatus('failed');
          try {
            handleFirestoreError(error, OperationType.GET, 'clients');
          } catch (e) {}
        }
      }
    );

    const offDaysCollection = collection(db, 'off_days');
    unsubscribeOffDays = onSnapshot(
      offDaysCollection,
      (snapshot) => {
        const offDayData: OffDay[] = [];
        snapshot.forEach((docSnap) => {
          offDayData.push({
            id: docSnap.id,
            ...(docSnap.data() as Omit<OffDay, 'id'>),
          });
        });
        setOffDays(offDayData);
        try {
          localStorage.setItem('wingi_cached_offdays', JSON.stringify(offDayData));
        } catch (e) {}
      },
      (error) => {
        console.error('Firestore subscription error (off_days):', error);
        try {
          handleFirestoreError(error, OperationType.LIST, 'off_days');
        } catch (e) {}
      }
    );

    unsubscribeLogs = subscribeServiceLogsSafe({
      onLogsUpdated: async (logData) => {
        await fastHydrationPromise;
        if (isCancelled) return;
        // Full high-resolution photos stay cached natively in IndexedDB;
        // avoid blocking the main thread with synchronous multi-MB localStorage JSON stringification.
        if (logData.length > 0) {
          sawNonEmptyCloudLogs = true;
          const preservedLogs = await mergePreserveMediaLogs(logData);
          if (isCancelled) return;
          setServiceLogs(preservedLogs);
          scheduleIdleWrite(() => {
            void saveAllFastServiceLogs(preservedLogs);
            cacheServiceLogsFallback(preservedLogs);
          });
        } else if (!hasCachedFastLogs || sawNonEmptyCloudLogs) {
          setServiceLogs(logData);
        }
      },
      onError: (error) => {
        console.error('Firestore subscription error (service_logs):', error);
        try {
          handleFirestoreError(error, OperationType.LIST, 'service_logs');
        } catch (e) {}
      },
    });

    const billingCollection = collection(db, 'billing_records');
    unsubscribeBilling = onSnapshot(
      billingCollection,
      async (snapshot) => {
        await fastHydrationPromise;
        if (isCancelled) return;
        const billingData: BillingRecord[] = [];
        snapshot.forEach((docSnap) => {
          billingData.push({
            id: docSnap.id,
            ...(docSnap.data() as Omit<BillingRecord, 'id'>),
          });
        });
        if (billingData.length > 0) {
          sawNonEmptyCloudBills = true;
          setBillingRecords(billingData);
          scheduleIdleWrite(() => saveAllFastBillingRecords(billingData));
        } else if (!hasCachedFastBills || sawNonEmptyCloudBills) {
          setBillingRecords(billingData);
        }
      },
      (error) => {
        console.error('Firestore subscription error (billing_records):', error);
        try {
          handleFirestoreError(error, OperationType.LIST, 'billing_records');
        } catch (e) {}
      }
    );

    // One-time check, seed, and self-heal of profiles (authenticated staff only)
    const runProfileMaintenance = async () => {
      try {
        const snapshot = await getDocs(profilesCollection);
        if (snapshot.empty) {
          for (const sp of AVAILABLE_PROFILES) {
            try {
              await addDoc(profilesCollection, {
                name: sp.name,
                role: sp.role,
                email: sp.email,
                avatarColor: sp.avatarColor,
                passcode: sp.passcode || BOOTSTRAP_STAFF_PIN_HASH
              });
            } catch (seedErr) {
              console.error('Seeding user profiles failed:', seedErr);
            }
          }
        } else {
          let hasOwnerDoc = false;
          const seenCanonicalDocs = new Map<string, { id: string; isPrimaryEmail: boolean; role?: string }>();

          for (const docSnap of snapshot.docs) {
            const data = docSnap.data() as any;
            const emailLower = (data.email || '').toLowerCase().trim();
            const docRoleLower = (data.role || '').toLowerCase().trim();
            const obsoleteEmails = [
              'john.it@wingiconnect.com',
              'sarah.j@wingiconnect.com',
              'robert.v@wingiconnect.com',
              'marcus.v@wingiconnect.com',
              'marcus.vance@wingiconnect.com',
              'john.davis@wingiconnect.com',
              'sarah.jenkins@wingiconnect.com',
              'robert.vance@wingiconnect.com'
            ];
            const isObsoleteId = ['p0', 'p1_alt', 'p2', 'p3', 'p4'].includes(docSnap.id);
            if ((obsoleteEmails.includes(emailLower) || isObsoleteId) && docRoleLower !== 'owner') {
              const docRef = doc(db, 'user_profiles', docSnap.id);
              await deleteDoc(docRef);
              continue;
            }

            const canonicalEmail = getCanonicalEmail(emailLower);
            if (canonicalEmail) {
              const existing = seenCanonicalDocs.get(canonicalEmail);
              const isPrimaryOwner = emailLower === PRIMARY_OWNER_EMAIL;
              if (existing) {
                if (isPrimaryOwner && !existing.isPrimaryEmail && (existing.role || '').toLowerCase() !== 'owner') {
                  await deleteDoc(doc(db, 'user_profiles', existing.id));
                  seenCanonicalDocs.set(canonicalEmail, { id: docSnap.id, isPrimaryEmail: true, role: docRoleLower });
                } else if (docRoleLower !== 'owner') {
                  await deleteDoc(doc(db, 'user_profiles', docSnap.id));
                  continue;
                }
              } else {
                seenCanonicalDocs.set(canonicalEmail, { id: docSnap.id, isPrimaryEmail: isPrimaryOwner, role: docRoleLower });
              }
            }

            if (isOwnerEmail(emailLower)) {
              hasOwnerDoc = true;
              if (data.role !== 'owner' || data.name !== 'Ahmed Hussein' || emailLower !== PRIMARY_OWNER_EMAIL) {
                const docRef = doc(db, 'user_profiles', docSnap.id);
                await updateDoc(docRef, {
                  role: 'owner',
                  name: 'Ahmed Hussein',
                  email: PRIMARY_OWNER_EMAIL,
                  password: data.password || BOOTSTRAP_OWNER_PASSWORD_HASH
                });
              }
            }
          }

          if (!hasOwnerDoc) {
            await addDoc(profilesCollection, {
              name: 'Ahmed Hussein',
              role: 'owner',
              email: PRIMARY_OWNER_EMAIL,
              avatarColor: 'bg-indigo-600',
              passcode: BOOTSTRAP_OWNER_PIN_HASH,
              password: BOOTSTRAP_OWNER_PASSWORD_HASH
            });
          }
        }
      } catch (err) {
        console.error('Profile maintenance failed:', err);
      }
    };
    runProfileMaintenance();

    const grantsCollection = collection(db, 'tab_access_grants');
    unsubscribeGrants = onSnapshot(
      grantsCollection,
      (snapshot) => {
        const grantsData: TabAccessGrant[] = [];
        snapshot.forEach((docSnap) => {
          grantsData.push({
            id: docSnap.id,
            ...(docSnap.data() as any),
          });
        });
        setTabAccessGrants(grantsData);
        try {
          localStorage.setItem('wingi_tab_access_grants', JSON.stringify(grantsData));
        } catch (_) {}
      },
      (error) => {
        console.warn('Firestore subscription error (tab_access_grants):', error);
        try {
          handleFirestoreError(error, OperationType.LIST, 'tab_access_grants');
        } catch (e) {}
      }
    );

    const permsCollection = collection(db, 'employee_tab_permissions');
    unsubscribePerms = onSnapshot(
      permsCollection,
      (snapshot) => {
        const permsMap: Record<string, EmployeeTabPermissionsProfile> = {};
        snapshot.forEach((docSnap) => {
          permsMap[docSnap.id] = {
            id: docSnap.id,
            ...(docSnap.data() as any),
          };
        });
        setEmployeeTabPermissions(permsMap);
        try {
          localStorage.setItem('wingi_employee_tab_permissions', JSON.stringify(permsMap));
        } catch (_) {}
      },
      (error) => {
        console.warn('Firestore subscription error (employee_tab_permissions):', error);
      }
    );

    const handleLocalGrantsUpdate = (e: any) => {
      if (e?.detail && Array.isArray(e.detail)) {
        setTabAccessGrants(e.detail);
      } else {
        try {
          const cached = localStorage.getItem('wingi_tab_access_grants');
          if (cached) setTabAccessGrants(JSON.parse(cached));
        } catch (_) {}
      }
    };

    const handleLocalPermsUpdate = (e: any) => {
      if (e?.detail && typeof e.detail === 'object') {
        setEmployeeTabPermissions(prev => ({ ...prev, ...e.detail }));
      }
      try {
        const cached = localStorage.getItem('wingi_employee_tab_permissions');
        if (cached) setEmployeeTabPermissions(JSON.parse(cached));
      } catch (_) {}
    };

    window.addEventListener('wingi_tab_access_grants_updated', handleLocalGrantsUpdate);
    window.addEventListener('wingi_employee_tab_permissions_updated', handleLocalPermsUpdate);
    window.addEventListener('storage', handleLocalGrantsUpdate);
    window.addEventListener('storage', handleLocalPermsUpdate);

    return () => {
      isCancelled = true;
      unsubscribeClients();
      unsubscribeOffDays();
      unsubscribeLogs();
      unsubscribeBilling();
      unsubscribeProfiles();
      unsubscribeGrants();
      unsubscribePerms();
      window.removeEventListener('wingi_tab_access_grants_updated', handleLocalGrantsUpdate);
      window.removeEventListener('wingi_employee_tab_permissions_updated', handleLocalPermsUpdate);
      window.removeEventListener('storage', handleLocalGrantsUpdate);
      window.removeEventListener('storage', handleLocalPermsUpdate);
    };
  }, [isAuthenticated, isClientPortal, isHomePage, isPublicCertificateDoc]);

  // Safe persistent cloud storage with no auto-purges on republish

  // Real-time back-office presence heartbeat & session tracking
  useEffect(() => {
    if (!isAuthenticated || !currentUser || !currentUser.id) return;

    const presenceRef = doc(db, 'online_presence', currentUser.id);
    let isDisposed = false;

    const updatePresence = async (statusValue: 'online' | 'offline') => {
      if (isDisposed && statusValue === 'online') return;
      if (statusValue === 'online' && (!isAppOnlineNow() || (typeof document !== 'undefined' && document.visibilityState === 'hidden'))) {
        return;
      }
      try {
        const sessionState = getStaffSessionState(currentUser.id);
        const label = formatTabLabel(activeMainTab);
        const nowIso = new Date().toISOString().slice(0, 64);
        const safeName = (currentUser.name || '').trim().slice(0, 200) || 'Staff Member';
        const safeRole = (currentUser.role || '').trim().slice(0, 40) || 'operator';
        await setDoc(presenceRef, {
          name: safeName,
          role: safeRole,
          lastActive: nowIso,
          sessionStartedAt: (sessionState.sessionStartedAt || nowIso).slice(0, 64),
          currentTab: (label || 'Dashboard').slice(0, 120),
          openedScreens: (sessionState.openedScreens || []).slice(0, 20),
          recentActions: (sessionState.recentActions || []).slice(0, 20),
          currentActivity: (statusValue === 'offline' ? 'Offline' : `Opened: ${label}`).slice(0, 280),
          status: statusValue
        });
      } catch (err) {
        console.warn('Failed to update online presence:', err);
      }
    };

    // Delay initial heartbeat so it does not collide with recordStaffScreenOpen on mount
    const bootTimer = setTimeout(() => {
      void updatePresence('online');
    }, 1500);
    const interval = setInterval(() => {
      void updatePresence('online');
    }, 60000);

    return () => {
      isDisposed = true;
      clearTimeout(bootTimer);
      clearInterval(interval);
      if (isAppOnlineNow()) {
        void updatePresence('offline');
      }
    };
  }, [isAuthenticated, currentUser?.id]);

  // Track every opened screen/tab in real time
  useEffect(() => {
    if (!isAuthenticated || !currentUser || !currentUser.id) return;
    recordStaffScreenOpen(currentUser, activeMainTab);
  }, [isAuthenticated, currentUser?.id, activeMainTab]);

  // Dynamically resolve the IT Desk employee tab permissions profile for currentUser
  const currentUserPermissionsProfile = useMemo((): EmployeeTabPermissionsProfile | null => {
    if (!currentUser) return null;
    const userEmail = (currentUser.email || '').toLowerCase().trim();
    const userId = (currentUser.id || '').trim();
    const userName = (currentUser.name || '').toLowerCase().trim();
    const userRole = (currentUser.role || '').toLowerCase().trim();

    // 0. Direct tabPermissions saved permanently on currentUser profile document
    if ((currentUser as any)?.tabPermissions && Object.keys((currentUser as any).tabPermissions).length > 0) {
      return {
        id: currentUser.id,
        employeeId: currentUser.id,
        employeeName: currentUser.name,
        employeeEmail: currentUser.email,
        employeeRole: currentUser.role,
        permissions: (currentUser as any).tabPermissions,
        updatedAt: (currentUser as any).permissionsUpdatedAt || new Date().toISOString(),
        updatedBy: (currentUser as any).permissionsUpdatedBy || 'IT Admin Desk'
      };
    }

    // Merge in-memory state with localStorage cache to guarantee instant zero-delay resolution
    let permsSource: Record<string, EmployeeTabPermissionsProfile> = { ...employeeTabPermissions };
    try {
      const cached = localStorage.getItem('wingi_employee_tab_permissions');
      if (cached) {
        const parsed = JSON.parse(cached);
        permsSource = { ...parsed, ...permsSource };
      }
    } catch (_) {}

    const profilesList = Object.values(permsSource);

    // 1. Direct match by employeeId or doc ID
    const byId = profilesList.find(p => p.employeeId === userId || p.id === userId);
    if (byId) return byId;

    // 2. Direct match by corporate email address
    if (userEmail) {
      const byEmail = profilesList.find(p =>
        (p.employeeEmail && p.employeeEmail.toLowerCase().trim() === userEmail) ||
        p.id?.toLowerCase() === userEmail ||
        p.id?.toLowerCase() === userEmail.replace(/[^a-z0-9_]/g, '_')
      );
      if (byEmail) return byEmail;

      // 2b. Normalized email (handles slight seed differences e.g. sale@ vs sales@)
      const byNormEmail = profilesList.find(p => {
        const pEmail = (p.employeeEmail || p.id || '').toLowerCase().trim();
        if (!pEmail) return false;
        return (
          pEmail.replace(/[^a-z0-9]/g, '') === userEmail.replace(/[^a-z0-9]/g, '') ||
          (pEmail.includes('@') && userEmail.includes('@') && pEmail.split('@')[0] === userEmail.split('@')[0])
        );
      });
      if (byNormEmail) return byNormEmail;
    }

    // 2c. Match by Employee Name (e.g. "Zaid Al-Harbi (Sales)" matches "Zaid Al-Harbi")
    if (userName) {
      const cleanCurrentName = userName.replace(/[^a-z0-9]/g, '');
      const byName = profilesList.find(p => {
        if (!p.employeeName) return false;
        const cleanPName = p.employeeName.toLowerCase().replace(/[^a-z0-9]/g, '');
        return cleanPName === cleanCurrentName || 
          (cleanCurrentName.length > 3 && cleanPName.includes(cleanCurrentName)) ||
          (cleanPName.length > 3 && cleanCurrentName.includes(cleanPName));
      });
      if (byName) return byName;
    }

    // 3. Match by role-wide target (e.g. all_sales or role matches)
    if (userRole) {
      const byRole = profilesList.find(p =>
        p.employeeId === `all_${userRole}` ||
        p.id === `all_${userRole}` ||
        (p.employeeRole && p.employeeRole.toLowerCase() === userRole && p.employeeId?.startsWith('all_'))
      );
      if (byRole) return byRole;
    }

    return null;
  }, [currentUser, employeeTabPermissions]);

  // Helper to retrieve an active IT Admin tab grant for the current user and tab
  const getActiveTabGrant = (tab: string): TabAccessGrant | null => {
    return tabAccessGrants.find(grant => {
      if (grant.status !== 'active') return false;
      if (grant.tab !== tab && grant.tab?.toLowerCase() !== tab.toLowerCase()) return false;

      const userEmail = (currentUser?.email || '').toLowerCase().trim();
      const grantEmail = (grant.employeeEmail || '').toLowerCase().trim();
      const userName = (currentUser?.name || '').toLowerCase().trim();
      const grantName = (grant.employeeName || '').toLowerCase().trim();
      const userRole = (currentUser?.role || '').toLowerCase().trim();
      const grantRole = (grant.employeeRole || '').toLowerCase().trim();
      const userId = (currentUser?.id || '').toLowerCase().trim();
      const grantEmpId = (grant.employeeId || '').toLowerCase().trim();

      // Check all matching possibilities:
      const idMatch = Boolean(grantEmpId && (
        grantEmpId === userId ||
        grantEmpId === userEmail ||
        grantEmpId === 'all' ||
        grantEmpId === 'all_role' ||
        grantEmpId === 'all_employees' ||
        grantEmpId === `all_${userRole}`
      ));

      const emailMatch = Boolean(grantEmail && userEmail && (
        grantEmail === userEmail ||
        grantEmail.replace(/[^a-z0-9]/g, '') === userEmail.replace(/[^a-z0-9]/g, '') ||
        grantEmail.split('@')[0] === userEmail.split('@')[0]
      ));

      const nameMatch = Boolean(grantName && userName && (
        grantName === userName ||
        (grantName.length > 3 && userName.length > 3 && (grantName.includes(userName) || userName.includes(grantName)))
      ));

      // Role match ONLY applies if grant was explicitly designated for the entire role or enterprise
      const roleMatch = Boolean(
        (grantEmpId === `all_${userRole}` || grantEmpId === 'all_role' || grantEmpId === 'all_employees' || grantEmail === 'all@wingico.com') &&
        (grantRole === userRole || grantRole === 'all' || !grantRole)
      );

      const isMatch = Boolean(idMatch || emailMatch || nameMatch || roleMatch);
      if (!isMatch) return false;

      if (grant.accessType === 'temporary') {
        if (!grant.expiresAt) return false;
        return new Date(grant.expiresAt).getTime() > Date.now();
      }
      return true; // permanent access
    }) || null;
  };

  // Dynamically compute all active extra tab access clearances for current employee
  const currentUserActiveGrants = useMemo(() => {
    const list: TabAccessGrant[] = [];
    const seen = new Set<string>();

    // 1. Grants from tabAccessGrants collection (ledger)
    tabAccessGrants.forEach(grant => {
      if (grant.status === 'active' && !seen.has(grant.tab)) {
        const activeGrant = getActiveTabGrant(grant.tab);
        if (activeGrant) {
          seen.add(grant.tab);
          list.push(activeGrant);
        }
      }
    });

    // 2. Clearances from employeeTabPermissions matrix
    if (currentUserPermissionsProfile && currentUserPermissionsProfile.permissions) {
      Object.entries(currentUserPermissionsProfile.permissions).forEach(([tabId, rule]) => {
        if (rule.status === 'unlocked' && !seen.has(tabId)) {
          // Check expiration if temporary
          if (rule.accessType === 'temporary' && rule.expiresAt) {
            if (new Date(rule.expiresAt).getTime() <= Date.now()) return;
          }
          const def = getRoleDefaultPermission(tabId, currentUser.role);
          // Highlight if it's restricted for their role or temporary clearance
          if (def === 'locked' || rule.accessType === 'temporary') {
            seen.add(tabId);
            const tabMeta = OPERATIONS_HUB_MODULES.find(m => m.id === tabId);
            list.push({
              employeeId: currentUser.id,
              employeeName: currentUser.name,
              employeeEmail: currentUser.email,
              employeeRole: currentUser.role,
              tab: tabId,
              tabLabel: tabMeta ? (language === 'ar' ? tabMeta.labelAr : tabMeta.label) : tabId,
              accessType: rule.accessType || 'permanent',
              durationDays: rule.durationDays,
              grantedAt: rule.grantedAt || new Date().toISOString(),
              expiresAt: rule.expiresAt,
              status: 'active',
              grantedBy: currentUserPermissionsProfile.updatedBy || 'IT Admin Desk',
              reason: rule.reason || 'Authorized by IT Admin Desk'
            });
          }
        }
      });
    }

    return list;
  }, [tabAccessGrants, currentUserPermissionsProfile, currentUser, language]);

  const isPrivileged = useMemo(() => {
    if (!currentUser) return false;
    const userRole = (currentUser.role || '').toLowerCase();
    const userEmail = (currentUser.email || '').toLowerCase();
    return userRole === 'owner' || userRole === 'admin' || userRole === 'it' || userRole === 'it_manager' || userEmail.includes('itzjustahmed@gmail.com') || userEmail.includes('itsjustahmed@gmail.com') || userEmail === 'it@wingico.com';
  }, [currentUser]);

  // Mandatory Operations Hub Access Check:
  // If access is not made by the Owner or IT Manager, regular employees have NO access to operational tabs.
  const hasOwnerOrITGrant = useMemo(() => {
    if (isPrivileged) return true; // Owner and IT Manager always have clearance
    if (!currentUser) return false;

    const currentEmail = (currentUser.email || '').toLowerCase().trim();
    const currentId = (currentUser.id || '').trim();
    const currentName = (currentUser.name || '').toLowerCase().trim();

    // 1. Check in currentUserPermissionsProfile (from employee_tab_permissions)
    if (currentUserPermissionsProfile && currentUserPermissionsProfile.permissions) {
      const hasActiveUnlocked = Object.values(currentUserPermissionsProfile.permissions).some(
        rule => rule.status === 'unlocked' && (!rule.expiresAt || new Date(rule.expiresAt).getTime() > Date.now())
      );
      if (hasActiveUnlocked) return true;
    }

    // 2. Check all loaded employeeTabPermissions records
    const permProfiles = Object.values(employeeTabPermissions);
    const matchedProfile = permProfiles.find(p => {
      const pEmpId = (p.employeeId || p.id || '').trim();
      const pEmail = (p.employeeEmail || '').toLowerCase().trim();
      const pName = (p.employeeName || '').toLowerCase().trim();
      return (
        (pEmpId && pEmpId === currentId) ||
        (pEmail && currentEmail && pEmail === currentEmail) ||
        (pName && currentName && pName === currentName)
      );
    });
    if (matchedProfile && matchedProfile.permissions) {
      const hasActiveUnlocked = Object.values(matchedProfile.permissions).some(
        rule => rule.status === 'unlocked' && (!rule.expiresAt || new Date(rule.expiresAt).getTime() > Date.now())
      );
      if (hasActiveUnlocked) return true;
    }

    // 3. Check active grants from tabAccessGrants collection
    const activeGrant = tabAccessGrants.find(grant => {
      if (grant.status !== 'active') return false;
      const gEmpId = (grant.employeeId || '').trim();
      const gEmail = (grant.employeeEmail || '').toLowerCase().trim();
      const gName = (grant.employeeName || '').toLowerCase().trim();
      const isMatch = (
        (gEmpId && gEmpId === currentId) ||
        (gEmail && currentEmail && gEmail === currentEmail) ||
        (gName && currentName && gName === currentName)
      );
      if (!isMatch) return false;
      if (grant.accessType === 'temporary' && grant.expiresAt) {
        return new Date(grant.expiresAt).getTime() > Date.now();
      }
      return true;
    });
    if (activeGrant) return true;

    // 4. Check direct tabPermissions attached to profile
    if ((currentUser as any).tabPermissions && Object.keys((currentUser as any).tabPermissions).length > 0) {
      const hasActiveUnlocked = Object.values((currentUser as any).tabPermissions).some(
        (rule: any) => rule.status === 'unlocked' && (!rule.expiresAt || new Date(rule.expiresAt).getTime() > Date.now())
      );
      if (hasActiveUnlocked) return true;
    }

    return false;
  }, [isPrivileged, currentUser, currentUserPermissionsProfile, employeeTabPermissions, tabAccessGrants]);

  const formatGrantRemaining = (grant: TabAccessGrant): string => {
    // For regular employees, never display duration numbers, countdowns or expiry dates
    if (!isPrivileged) {
      return '';
    }
    if (grant.accessType === 'permanent') return language === 'ar' ? 'صلاحية دائمة' : 'Permanent';
    if (!grant.expiresAt) return language === 'ar' ? 'صلاحية مؤقتة' : 'Temporary';
    const diffMs = new Date(grant.expiresAt).getTime() - Date.now();
    if (diffMs <= 0) return language === 'ar' ? 'منتهية' : 'Expired';
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
    const diffHours = Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    if (diffDays > 0) return `${diffDays}d ${diffHours}h left`;
    return `${diffHours}h left`;
  };

  // Role Access helpers and automatic tab alignment
  const isTabAllowed = (tab: string): boolean => {
    if (!currentUser) return false;
    const userRole = (currentUser.role || '').toLowerCase();
    const userEmail = (currentUser.email || '').toLowerCase();
    const isOwner = userRole === 'owner' || userRole === 'admin' || userEmail.includes('itzjustahmed@gmail.com') || userEmail.includes('itsjustahmed@gmail.com');
    const isIT = userRole === 'it' || userEmail === 'it@wingico.com';

    // System management tabs: Owner & IT only
    if (tab === 'it_desk') {
      return isOwner || isIT;
    }

    // Owner payment schedule is strictly Owner-only
    if (tab === 'owner_payment_schedule') {
      return isOwner;
    }

    // Profile settings is always available so users can customize language, theme, or sign out
    if (tab === 'profile_settings') {
      return true;
    }

    // Owner has universal master access to operational & financial desks
    if (isOwner) {
      return true;
    }

    // Reports & VAT Export Center is strictly visible to employees granted explicit access via Operations Hub Access
    if (tab === 'reports_vat_export') {
      if (currentUserPermissionsProfile && currentUserPermissionsProfile.permissions) {
        const rule = currentUserPermissionsProfile.permissions[tab];
        if (rule) {
          if (rule.status === 'locked') {
            return false;
          } else if (rule.status === 'unlocked') {
            if (rule.accessType === 'temporary' && rule.expiresAt) {
              return new Date(rule.expiresAt).getTime() > Date.now();
            }
            return true;
          }
        }
      }
      const activeGrant = getActiveTabGrant(tab);
      return Boolean(activeGrant);
    }

    // IT Administrator clearance
    if (isIT) {
      return true;
    }

    // For any regular employee:
    // If the employee has NOT been granted access by Owner or IT Manager, they get NO access!
    if (!hasOwnerOrITGrant) {
      return false;
    }

    // 1. Check granular Operations Hub Access permissions matrix profile for this specific employee
    if (currentUserPermissionsProfile && currentUserPermissionsProfile.permissions) {
      const rule = currentUserPermissionsProfile.permissions[tab];
      if (rule) {
        if (rule.status === 'locked') {
          return false;
        } else if (rule.status === 'unlocked') {
          if (rule.accessType === 'temporary' && rule.expiresAt) {
            return new Date(rule.expiresAt).getTime() > Date.now();
          }
          return true;
        }
      }
    }

    // 2. Check if the IT Admin Desk has granted access in tabAccessGrants
    const activeGrant = getActiveTabGrant(tab);
    if (activeGrant) {
      return true;
    }

    // For regular employees: If not explicitly granted, ACCESS IS STRICTLY DENIED!
    return false;
  };

  // Global listener to trigger export center modal from any sub-component (gated by Operations Hub Access)
  useEffect(() => {
    const handleOpenExportCenter = (e: Event) => {
      if (!isTabAllowed('reports_vat_export')) {
        return;
      }
      const customEvent = e as CustomEvent<{ tab?: ExportReportType }>;
      if (customEvent.detail?.tab) {
        setExportCenterInitialTab(customEvent.detail.tab);
      }
      setIsExportCenterOpen(true);
    };
    window.addEventListener('wingi-open-export-center', handleOpenExportCenter);
    return () => window.removeEventListener('wingi-open-export-center', handleOpenExportCenter);
  }, [currentUser, employeeTabPermissions, tabAccessGrants, currentUserPermissionsProfile]);

  // Keep track of navigation stack when the active tab is verified as allowed
  useEffect(() => {
    if (isTabAllowed(activeMainTab)) {
      setNavHistory(prev => {
        if (prev[prev.length - 1] === activeMainTab) return prev;
        return [...prev, activeMainTab];
      });
    }
  }, [activeMainTab]);

  const handleGlobalBack = () => {
    if (showForm) {
      setShowForm(false);
      setSelectedClient(null);
      return;
    }

    if (navHistory.length > 1) {
      const updatedHistory = [...navHistory];
      updatedHistory.pop(); // remove current active tab
      
      // Look backward for a tab that is valid and authorized for current role
      while (updatedHistory.length > 0) {
        const previousPage = updatedHistory.pop();
        if (previousPage && isTabAllowed(previousPage as any)) {
          setNavHistory([...updatedHistory, previousPage]);
          setActiveMainTab(previousPage as any);
          return;
        }
      }
    }
    
    // Fallback if no matching historical step is permitted: select the first actually permitted tab
    const candidateFallbackTabs = [
      'schedules',
      'route_schedule_ops',
      'contracts',
      'trip',
      'accounting',
      'sales_desk',
      'expenses',
      'archive',
      'messages',
      'it_desk',
      ...OPERATIONS_HUB_MODULES.map((m) => m.id),
      'profile_settings',
    ];
    const allowed = candidateFallbackTabs.find((t) => isTabAllowed(t));
    if (allowed) {
      setActiveMainTab(allowed as any);
    }
  };

  const resolvedWorkspaceTarget = resolveWorkspaceTarget(activeMainTab);
  const activeWorkspace = resolvedWorkspaceTarget.workspace;
  const activeSubTab = resolvedWorkspaceTarget.subTab;

  const openWorkspace = (workspaceId: WorkspaceId) => {
    const members = WORKSPACE_MEMBER_TABS[workspaceId] || [workspaceId];
    // Stay on current sub-tab if already inside this workspace and allowed
    if (members.includes(activeMainTab) && isTabAllowed(activeMainTab)) {
      setIsOpsNavOpen(false);
      return;
    }
    const firstAllowed = members.find((tab) => isTabAllowed(tab));
    if (firstAllowed) {
      setActiveMainTab(firstAllowed as any);
    }
    setIsOpsNavOpen(false);
  };

  useEffect(() => {
    if (!isTabAllowed(activeMainTab)) {
      const candidateTabs = [
        'schedules',
        'route_schedule_ops',
        'contracts',
        'sales_desk',
        'expenses',
        'accounting',
        'archive',
        'whatsapp',
        'messages',
        'it_desk',
        ...OPERATIONS_HUB_MODULES.map((m) => m.id),
      ];
      if (currentUser.role === 'it') {
        setActiveMainTab('it_desk');
      } else {
        const firstAllowed = candidateTabs.find((t) => isTabAllowed(t)) || 'profile_settings';
        setActiveMainTab(firstAllowed as any);
      }
    }
  }, [currentUser, activeMainTab]);

  // Handler for adding/updating client details
  const handleFormSubmit = async (clientData: Omit<Client, 'id'>) => {
    setIsSubmitting(true);
    try {
      // Clean undefined properties by turning them to null so Firestore doesn't throw unsupported field value errors
      const cleanedData: any = { ...clientData };
      if (cleanedData.contractTerms) {
        cleanedData.contractTerms = cleanContractTerms(cleanedData.contractTerms).slice(0, 29500);
      }
      if (typeof cleanedData.name === 'string') cleanedData.name = cleanedData.name.slice(0, 295);
      if (typeof cleanedData.nameAr === 'string') cleanedData.nameAr = cleanedData.nameAr.slice(0, 295);
      if (typeof cleanedData.phone === 'string') cleanedData.phone = cleanedData.phone.slice(0, 75);
      if (typeof cleanedData.phoneTitle === 'string') cleanedData.phoneTitle = cleanedData.phoneTitle.slice(0, 115);
      if (typeof cleanedData.location === 'string') cleanedData.location = cleanedData.location.slice(0, 495);
      if (typeof cleanedData.duration === 'string') cleanedData.duration = cleanedData.duration.slice(0, 60);
      if (typeof cleanedData.notes === 'string') cleanedData.notes = cleanedData.notes.slice(0, 9900);
      if (typeof cleanedData.paymentNotes === 'string') cleanedData.paymentNotes = cleanedData.paymentNotes.slice(0, 4900);
      if (typeof cleanedData.contractFileName === 'string') cleanedData.contractFileName = cleanedData.contractFileName.slice(0, 295);
      if (typeof cleanedData.contractFileType === 'string') cleanedData.contractFileType = cleanedData.contractFileType.slice(0, 145);
      if (typeof cleanedData.contractOMSigneeName === 'string') cleanedData.contractOMSigneeName = cleanedData.contractOMSigneeName.slice(0, 195);
      if (typeof cleanedData.contractClientSigneeName === 'string') cleanedData.contractClientSigneeName = cleanedData.contractClientSigneeName.slice(0, 195);
      if (typeof cleanedData.contractSignedAt === 'string') cleanedData.contractSignedAt = cleanedData.contractSignedAt.slice(0, 60);
      if (typeof cleanedData.franchiseName === 'string') cleanedData.franchiseName = cleanedData.franchiseName.slice(0, 245);
      if (typeof cleanedData.franchiseId === 'string') cleanedData.franchiseId = cleanedData.franchiseId.slice(0, 115);
      if (typeof cleanedData.branchName === 'string') cleanedData.branchName = cleanedData.branchName.slice(0, 245);
      if (typeof cleanedData.billingResponsible === 'string') cleanedData.billingResponsible = cleanedData.billingResponsible.slice(0, 38);
      if (typeof cleanedData.vatNumber === 'string') cleanedData.vatNumber = cleanedData.vatNumber.slice(0, 60);
      if (Array.isArray(cleanedData.additionalPhones)) cleanedData.additionalPhones = cleanedData.additionalPhones.slice(0, 20);
      if (Array.isArray(cleanedData.additionalPhoneTitles)) cleanedData.additionalPhoneTitles = cleanedData.additionalPhoneTitles.slice(0, 20);
      if (Array.isArray(cleanedData.trapLabels)) cleanedData.trapLabels = cleanedData.trapLabels.slice(0, 30);

      for (const numKey of [
        'latitude',
        'longitude',
        'pricePerClean',
        'numberOfTraps',
        'monthlyAmountTyped',
        'monthlyAmountExclTax',
        'monthlyAmountInclTax',
        'paymentDueDayStart',
        'paymentDueDayEnd',
      ]) {
        if (cleanedData[numKey] !== undefined && cleanedData[numKey] !== null) {
          const n = Number(cleanedData[numKey]);
          cleanedData[numKey] = Number.isFinite(n) ? n : null;
        }
      }

      delete cleanedData.id;
      Object.keys(cleanedData).forEach(key => {
        if (cleanedData[key] === undefined) {
          if (selectedClient && selectedClient.id) {
            cleanedData[key] = null;
          } else {
            delete cleanedData[key];
          }
        }
      });

      let clientId = selectedClient?.id;
      let generatedId = '';

      if (!clientId) {
        // Find the next unique CL ID (starts at 3 digits e.g. CL100, up to 6 digits e.g. CL999999)
        let nextIdNum = 100;
        const existingIds = new Set(clients.map(c => c.id?.toUpperCase() || ''));
        
        while (nextIdNum <= 999999) {
          const candidateId = `CL${nextIdNum}`;
          if (!existingIds.has(candidateId)) {
            generatedId = candidateId;
            break;
          }
          nextIdNum++;
        }

        if (!generatedId) {
          throw new Error('Maximum client limit reached (CL999999).');
        }
        clientId = generatedId;
      }

      const persistClientAndChunks = async (useStrictCloud: boolean) => {
        const writeDocFn = useStrictCloud ? strictSetDocToCloud : setDoc;
        const updateDocFn = useStrictCloud ? strictUpdateDocToCloud : updateDoc;

        // Perform chunking if contractFile is >200 KB so client document stays well under Firestore 1MB limit
        const previousChunksCount = selectedClient?.contractChunksCount || 0;
        const payloadForSave: any = { ...cleanedData };

        if (payloadForSave.contractFile === 'chunked') {
          payloadForSave.contractChunksCount = previousChunksCount;
        } else if (payloadForSave.contractFile && payloadForSave.contractFile.length > 200000) {
          const fileStr = payloadForSave.contractFile;
          const chunks: string[] = [];
          const CHUNK_SIZE = 250000;
          for (let i = 0; i < fileStr.length; i += CHUNK_SIZE) {
            chunks.push(fileStr.substring(i, i + CHUNK_SIZE));
          }

          for (let i = 0; i < chunks.length; i++) {
            const chunkRef = doc(db, 'clients', clientId!, 'contract_chunks', `chunk_${i}`);
            await writeDocFn(chunkRef, {
              index: i,
              data: chunks[i],
              createdAt: new Date().toISOString()
            });
          }

          if (previousChunksCount > chunks.length) {
            for (let i = chunks.length; i < previousChunksCount; i++) {
              const chunkRef = doc(db, 'clients', clientId!, 'contract_chunks', `chunk_${i}`);
              try {
                await deleteDoc(chunkRef);
              } catch (_) {}
            }
          }

          payloadForSave.contractFile = 'chunked';
          payloadForSave.contractChunksCount = chunks.length;
        } else {
          if (previousChunksCount > 0) {
            for (let i = 0; i < previousChunksCount; i++) {
              const chunkRef = doc(db, 'clients', clientId!, 'contract_chunks', `chunk_${i}`);
              try {
                await deleteDoc(chunkRef);
              } catch (_) {}
            }
          }
          payloadForSave.contractChunksCount = null;
        }

        if (selectedClient && selectedClient.id) {
          const clientRef = doc(db, 'clients', selectedClient.id);
          const updatedPayload = {
            ...payloadForSave,
            createdAt: selectedClient.createdAt || new Date().toISOString(),
          };
          await updateDocFn(clientRef, updatedPayload as any);
          const mergedClient = { ...selectedClient, ...updatedPayload, id: selectedClient.id } as Client;
          setClients((prev) => prev.map((c) => (c.id === selectedClient.id ? mergedClient : c)));
          void saveFastClient(mergedClient);
          return mergedClient;
        } else {
          const existingPasscodes = new Set(
            clients
              .map(c => c.passcode || '')
              .filter(pc => /^\d{4}$/.test(pc))
          );
          let generatedPasscode = '';
          let foundUnique = false;
          let attempts = 0;
          while (!foundUnique && attempts < 1000) {
            attempts++;
            const candidate = String(Math.floor(1000 + Math.random() * 9000));
            if (!existingPasscodes.has(candidate)) {
              generatedPasscode = candidate;
              foundUnique = true;
            }
          }
          if (!generatedPasscode) {
            for (let p = 1000; p <= 9999; p++) {
              const candidate = String(p);
              if (!existingPasscodes.has(candidate)) {
                generatedPasscode = candidate;
                break;
              }
            }
          }

          const newCreatedAt = new Date().toISOString();
          const clientPayload = {
            ...payloadForSave,
            passcode: generatedPasscode,
            createdAt: newCreatedAt,
          };
          const clientRef = doc(db, 'clients', clientId!);
          await writeDocFn(clientRef, clientPayload);
          const savedClient = { id: clientId!, ...clientPayload } as Client;
          setClients((prev) => (prev.some((c) => c.id === clientId) ? prev : [savedClient, ...prev]));
          void saveFastClient(savedClient);
          return savedClient;
        }
      };

      let savedOfflineOnly = false;
      try {
        await persistClientAndChunks(true);
      } catch (cloudErr: any) {
        if (!isAppOnlineNow() || isFirestoreOfflineOrUnavailableError(cloudErr)) {
          await persistClientAndChunks(false);
          savedOfflineOnly = true;
        } else {
          throw cloudErr;
        }
      }

      recordStaffAction(
        currentUser,
        selectedClient ? 'Updated Client Profile' : 'Created New Client',
        cleanedData.name || clientId,
        selectedClient ? 'client_update' : 'client_create'
      );
      showAppToast(
        savedOfflineOnly
          ? (language === 'ar'
              ? `تم حفظ العميل "${cleanedData.name}" محلياً في وضع عدم الاتصال وسيتم رفعه عند عودة الشبكة.`
              : `Client "${cleanedData.name}" saved locally offline and will sync when back online.`)
          : selectedClient
          ? (language === 'ar' ? `تم تحديث بيانات العميل "${cleanedData.name}" بنجاح.` : `Client "${cleanedData.name}" updated successfully.`)
          : (language === 'ar'
              ? `تم تسجيل العميل "${cleanedData.name}" كعميل نشط (${clientId}).`
              : `Client "${cleanedData.name}" registered as Active (${clientId}).`),
        savedOfflineOnly ? 'warning' : 'success'
      );
      setIsSubmitting(false);
      await new Promise((r) => setTimeout(r, 720));
      setSelectedClient(null);
      setShowForm(false);
    } catch (err: any) {
      console.error('Error submitting form data:', err);
      const rawErr = err?.message || String(err || '');
      const friendlyMsg =
        language === 'ar'
          ? `فشل حفظ بيانات العميل في السحابة: ${rawErr}`
          : `Failed to save client to Cloud: ${rawErr}`;
      showAppToast(friendlyMsg, 'error');
      throw new Error(friendlyMsg);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handler for deleting a client
  const handleDeleteClient = async (clientId: string) => {
    // Optimistic local state update so card disappears immediately
    setClients((prev) => prev.filter((c) => c.id !== clientId));

    // If form was actively editing this client, reset form state
    if (selectedClient?.id === clientId) {
      setSelectedClient(null);
      setShowForm(false);
    }

    try {
      const clientRef = doc(db, 'clients', clientId);
      await deleteDoc(clientRef);

      // Clean up contract chunks subcollection if any exist
      try {
        const chunksSnap = await getDocs(collection(db, `clients/${clientId}/contract_chunks`));
        for (const chunkDoc of chunksSnap.docs) {
          if (chunkDoc.id) {
            await deleteDoc(doc(db, 'clients', clientId, 'contract_chunks', chunkDoc.id));
          }
        }
      } catch (chunkErr) {
        // chunk deletion optional
      }
    } catch (err) {
      console.error('Error deleting client document:', err);
      window.dispatchEvent(new CustomEvent('wingi-app-toast', { detail: { id: `t_${Date.now()}`, type: 'error', message: 'Could not complete deletion request. Please check your internet connection.' } }));
      try {
        handleFirestoreError(err, OperationType.DELETE, `clients/${clientId}`);
      } catch (e) {}
    }
  };

  const handleEditSelect = (client: Client) => {
    setSelectedClient(client);
    setShowForm(true);
    // Smooth scroll form into view
    setTimeout(() => {
      document.getElementById('client-form-container')?.scrollIntoView({ behavior: 'smooth' });
    }, 100);
  };

  const handleAddNewClick = () => {
    setSelectedClient(null);
    setShowForm(true);
    setTimeout(() => {
      document.getElementById('client-form-container')?.scrollIntoView({ behavior: 'smooth' });
    }, 100);
  };

  const handleSignInSuccess = (profile: UserProfile) => {
    resetStaffSessionTelemetry(profile.id);
    setCurrentUser(profile);
    setIsAuthenticated(true);
    const hadOfflineFallback = localStorage.getItem('wingi_offline_fallback') === 'true';
    localStorage.setItem('wingi_current_user', JSON.stringify(profile));
    localStorage.setItem('wingi_authenticated', 'true');
    localStorage.removeItem('wingi_offline_fallback');
    void probeConnectivity(true).then((onlineNow) => {
      if (onlineNow) {
        setIsOnline(true);
        setConnectionStatus('connected');
      }
    });
    if (hadOfflineFallback) {
      void reconnectFirestoreNetwork(true);
    }
    recordStaffAction(profile, 'Signed In', `${profile.name} (${profile.role}) logged in`, 'login');
  };

  const handleSignOut = () => {
    if (currentUser) {
      recordStaffAction(currentUser, 'Signed Out', `${currentUser.name} ended session`, 'logout');
      resetStaffSessionTelemetry(currentUser.id);
    }
    setIsAuthenticated(false);
    localStorage.removeItem('wingi_authenticated');
    firebaseSignOut(auth).catch(() => {});
  };

  const handleManualSync = async () => {
    const isOfflineSetting = localStorage.getItem('wingi_setting_offline') === 'true';
    if (isOfflineSetting) {
      showCustomAlert(
        language === 'ar' ? 'الوضع غير المتصل مفعل' : 'Offline Mode Setting Enabled',
        language === 'ar'
          ? 'يرجى إيقاف تشغيل خيار الوضع غير المتصل من الإعدادات قبل المزامنة.'
          : 'Please disable simulated Offline Mode in Profile Settings before synchronizing.'
      );
      return;
    }

    const onlineNow = await probeConnectivity(true);
    if (!onlineNow) {
      showCustomAlert(
        language === 'ar' ? 'أنت غير متصل بالإنترنت' : 'You are currently offline',
        language === 'ar'
          ? 'يرجى التحقق من اتصالك بالإنترنت قبل محاولة المزامنة اليدوية.'
          : 'Please check your internet connection before manually synchronizing offline logs.'
      );
      return;
    }

    setIsOnline(true);
    setConnectionStatus('connected');
    isSyncingRef.current = true;
    setIsSyncing(true);
    try {
      // Clear stale local-only fallback flags and force transport reconnect before syncing
      clearCloudFallbackFlags();
      setIsQuotaExceeded(false);
      setQuotaErrorDetail(null);
      await reconnectFirestoreNetwork(true);

      const conn = await testFirestoreConnection();
      if (!conn.ok && conn.diagnostic) {
        setConnectionStatus('failed');
        setSyncAlertDiagnostic(conn.diagnostic);
      }

      const syncRes = await syncQueuedData();
      if (syncRes.errors.length > 0) {
        showAppToast(
          language === 'ar'
            ? `تعذر رفع ${syncRes.errors.length} تغيير إلى السحابة: ${syncRes.errors[0]}`
            : `${syncRes.errors.length} queued change(s) failed to save to Cloud: ${syncRes.errors[0]}`,
          'error',
          language === 'ar' ? 'تحذير مزامنة السحابة' : 'Cloud Upload Warning'
        );
      }

      const withSyncTimeout = <T,>(promise: Promise<T>, label: string, ms = 15000): Promise<T> =>
        Promise.race([
          promise,
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms)
          ),
        ]);

      // Fetch core collections independently so a slow cellular stall on one does not discard the others
      const [clientsRes, logsRes, offDaysRes, billingRes] = await Promise.allSettled([
        withSyncTimeout(getDocsFromServer(collection(db, 'clients')), 'clients'),
        withSyncTimeout(fetchAllServiceLogsPaginated({ fromServer: true }), 'service_logs', 45000),
        withSyncTimeout(getDocsFromServer(collection(db, 'off_days')), 'off_days'),
        withSyncTimeout(getDocsFromServer(collection(db, 'billing_records')), 'billing_records'),
      ]);

      const clientData: Client[] = [];
      if (clientsRes.status === 'fulfilled') {
        clientsRes.value.forEach((docSnap) => {
          const data = docSnap.data() as Omit<Client, 'id'>;
          if (data.contractTerms) {
            data.contractTerms = cleanContractTerms(data.contractTerms);
          }
          clientData.push({ id: docSnap.id, ...data });
        });
      }

      const rawLogData: ServiceLog[] =
        logsRes.status === 'fulfilled' ? logsRes.value.logs : [];
      const logData = rawLogData.length > 0 ? await mergePreserveMediaLogs(rawLogData) : [];

      const offDayData: OffDay[] = [];
      if (offDaysRes.status === 'fulfilled') {
        offDaysRes.value.forEach((docSnap) => {
          offDayData.push({ id: docSnap.id, ...(docSnap.data() as Omit<OffDay, 'id'>) });
        });
      }

      const billingData: BillingRecord[] = [];
      if (billingRes.status === 'fulfilled') {
        billingRes.value.forEach((docSnap) => {
          billingData.push({ id: docSnap.id, ...(docSnap.data() as Omit<BillingRecord, 'id'>) });
        });
      }

      // Protect locally cached device records if the connected cloud database currently contains 0 records
      const localBundle = await collectLocalDeviceCacheRecords({
        clients,
        serviceLogs,
        billingRecords,
        offDays,
      });
      const cloudClientsVerifiedEmpty =
        clientsRes.status === 'fulfilled' &&
        (clientsRes.value as any)?.metadata?.fromCache === false &&
        clientData.length === 0;
      const cloudIsEmptyButLocalHasData =
        clientsRes.status === 'fulfilled' &&
        logsRes.status === 'fulfilled' &&
        billingRes.status === 'fulfilled' &&
        clientData.length === 0 &&
        logData.length === 0 &&
        billingData.length === 0 &&
        localBundle.totalCount > 0;

      if (cloudIsEmptyButLocalHasData || (cloudClientsVerifiedEmpty && localBundle.clients.length > 0)) {
        if (clients.length === 0 && localBundle.clients.length > 0) setClients(localBundle.clients);
        if (serviceLogs.length === 0 && localBundle.service_logs.length > 0) setServiceLogs(localBundle.service_logs);
        if (billingRecords.length === 0 && localBundle.billing_records.length > 0) setBillingRecords(localBundle.billing_records);
        if (offDays.length === 0 && localBundle.off_days.length > 0) setOffDays(localBundle.off_days);

        // Automatically upload preserved device records up to Cloud Firestore when Cloud is empty
        if (!autoCloudRestoreInFlightRef.current) {
          autoCloudRestoreInFlightRef.current = true;
          setIsUploadingLocalCache(true);
          setLocalUploadProgress(
            language === 'ar'
              ? `جاري استعادة ${localBundle.clients.length} عميل إلى السحابة...`
              : `Restoring ${localBundle.clients.length} cached clients to Cloud...`
          );
          try {
            const res = await uploadLocalDeviceCacheToCloud({
              inMemoryState: { clients, serviceLogs, billingRecords, offDays },
              mode: 'merge_missing',
              onProgress: (label) => setLocalUploadProgress(label),
            });
            setLocalUploadProgress('');
            if (res.uploadedCount > 0 && res.failedCount === 0) {
              setCloudEmptyRecoverySummary(null);
              showAppToast(
                language === 'ar'
                  ? `تمت استعادة ${res.uploadedByCollection.clients || 0} عميل و ${res.uploadedByCollection.service_logs || 0} زيارة و ${res.uploadedByCollection.billing_records || 0} فاتورة إلى السحابة (${ACTIVE_FIREBASE_PROJECT_ID}).`
                  : `Restored ${res.uploadedByCollection.clients || 0} clients, ${res.uploadedByCollection.service_logs || 0} visits, and ${res.uploadedByCollection.billing_records || 0} invoices to Cloud (${ACTIVE_FIREBASE_PROJECT_ID}).`,
                'success',
                language === 'ar' ? 'تمت استعادة السجل السحابي' : 'Cloud Records Restored'
              );
            } else {
              setCloudEmptyRecoverySummary({
                clients: localBundle.clients.length,
                serviceLogs: localBundle.service_logs.length,
                billingRecords: localBundle.billing_records.length,
                offDays: localBundle.off_days.length,
              });
              showAppToast(
                res.uploadedCount > 0
                  ? `Restored ${res.uploadedCount} records (${res.failedCount} failed${res.sampleErrors[0] ? `: ${res.sampleErrors[0]}` : ''}).`
                  : `Cloud (${ACTIVE_FIREBASE_PROJECT_ID}) has 0 records — preserved ${localBundle.clients.length} clients locally (${res.sampleErrors[0] || 'retry upload above'}).`,
                'warning',
                language === 'ar' ? 'نتيجة المزامنة' : 'Cloud Restore Notice'
              );
            }
          } catch (uploadErr: any) {
            setLocalUploadProgress('');
            setCloudEmptyRecoverySummary({
              clients: localBundle.clients.length,
              serviceLogs: localBundle.service_logs.length,
              billingRecords: localBundle.billing_records.length,
              offDays: localBundle.off_days.length,
            });
            showAppToast(
              uploadErr?.message || `Preserved ${localBundle.clients.length} cached clients locally.`,
              'warning',
              language === 'ar' ? 'نتيجة المزامنة' : 'Cloud Sync Notice'
            );
          } finally {
            autoCloudRestoreInFlightRef.current = false;
            setIsUploadingLocalCache(false);
          }
        }
      } else {
        if (clientData.length > 0) {
          setCloudEmptyRecoverySummary(null);
        }
        if (clientsRes.status === 'fulfilled') setClients(clientData);
        if (logsRes.status === 'fulfilled') setServiceLogs(logData);
        if (offDaysRes.status === 'fulfilled') setOffDays(offDayData);
        if (billingRes.status === 'fulfilled') setBillingRecords(billingData);

        if (clientData.length > 0) void saveAllFastClients(clientData);
        if (logData.length > 0) void saveAllFastServiceLogs(logData);
        if (billingData.length > 0) void saveAllFastBillingRecords(billingData);
        try {
          if (clientData.length > 0) localStorage.setItem('wingi_cached_clients', JSON.stringify(clientData));
          if (offDayData.length > 0) localStorage.setItem('wingi_cached_offdays', JSON.stringify(offDayData));
          if (billingData.length > 0) localStorage.setItem('wingi_cached_billing_records', JSON.stringify(billingData));
        } catch (_) {}

        const failedCount = [clientsRes, logsRes, offDaysRes, billingRes].filter((r) => r.status === 'rejected').length;
        if (failedCount > 0) {
          showAppToast(
            language === 'ar'
              ? `اكتملت المزامنة الجزئية: ${clientData.length} عميل، ${logData.length} زيارة، ${billingData.length} فاتورة (${failedCount} تعذر على الشبكة).`
              : `Partial Sync: ${clientData.length} clients, ${logData.length} visits, ${billingData.length} invoices (${failedCount} timed out).`,
            'warning',
            language === 'ar' ? 'مزامنة جزئية' : 'Partial Cloud Sync'
          );
        } else if (clientData.length === 0 && logData.length === 0 && billingData.length === 0) {
          showAppToast(
            language === 'ar'
              ? `متصل بالسحابة (${ACTIVE_FIREBASE_PROJECT_ID}) ولكن قاعدة البيانات تحتوي على 0 سجلات حالياً.`
              : `Connected to Cloud (${ACTIVE_FIREBASE_PROJECT_ID}): 0 clients, 0 visits, 0 invoices found in this database.`,
            'info',
            language === 'ar' ? 'اكتملت المزامنة' : 'Cloud Sync Complete'
          );
        } else {
          showAppToast(
            language === 'ar'
              ? `تمت المزامنة: ${clientData.length} عميل، ${logData.length} زيارة، ${billingData.length} فاتورة.`
              : `Synced from Cloud: ${clientData.length} clients, ${logData.length} visits, ${billingData.length} invoices.`,
            'success',
            language === 'ar' ? 'اكتملت المزامنة' : 'Cloud Synced'
          );
        }
      }

      const latestSnap = getFirestoreSyncSnapshot();
      if (!latestSnap.lastError && conn.ok) {
        clearLastDiagnosticError();
        setSyncAlertDiagnostic(null);
      }

      window.dispatchEvent(new Event('wingi_force_refresh'));
    } catch (err: any) {
      console.error('Manual sync failed:', err);
      showAppToast(
        language === 'ar'
          ? `تعذر إكمال المزامنة السحابية: ${err?.message || 'تحقق من الشبكة أو صلاحيات قاعدة البيانات'}`
          : `Cloud sync could not complete: ${err?.message || 'Check network or database access'}`,
        'error',
        language === 'ar' ? 'فشل المزامنة' : 'Sync Error'
      );
    } finally {
      setTimeout(() => {
        isSyncingRef.current = false;
        setIsSyncing(false);
        updateQueuedCount();
      }, 600);
    }
  };

  const handleManualSyncRef = useRef(handleManualSync);
  handleManualSyncRef.current = handleManualSync;

  useEffect(() => {
    const onRequestManualSync = () => {
      void handleManualSyncRef.current();
    };
    window.addEventListener('wingi_request_manual_sync', onRequestManualSync);
    return () => window.removeEventListener('wingi_request_manual_sync', onRequestManualSync);
  }, []);

  const globalSyncAndOfflineOverlays = (
    <>
      <FirestoreSyncAlertModal
        diagnostic={syncAlertDiagnostic}
        language={language}
        isRetrying={syncAlertRetrying}
        onRetry={async () => {
          setSyncAlertRetrying(true);
          try {
            dismissedSyncKeysRef.current.clear();
            await handleManualSync();
            const res = await testFirestoreConnection();
            if (!res.ok && res.diagnostic) {
              setSyncAlertDiagnostic(res.diagnostic);
            } else {
              clearLastDiagnosticError();
              setSyncAlertDiagnostic(null);
            }
          } finally {
            setSyncAlertRetrying(false);
          }
        }}
        onDismiss={() => {
          if (syncAlertDiagnostic) {
            const key = `${syncAlertDiagnostic.category}:${syncAlertDiagnostic.path.split('/')[0]}`;
            dismissedSyncKeysRef.current.add(key);
          }
          setSyncAlertDiagnostic(null);
        }}
      />
      <OfflineIndicator language={language} queuedCount={queuedCount} />
      {toasts.length > 0 && (
        <div className={`fixed top-4 ${isRtl ? 'left-4' : 'right-4'} z-[300] flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none no-print`}>
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`pointer-events-auto flex items-start gap-2.5 p-3.5 rounded-2xl border shadow-xl backdrop-blur-md text-xs font-bold animate-fade-in ${
                toast.type === 'error'
                  ? 'bg-rose-950/95 border-rose-700 text-rose-100'
                  : toast.type === 'warning'
                  ? 'bg-amber-950/95 border-amber-700 text-amber-100'
                  : toast.type === 'success'
                  ? 'bg-emerald-950/95 border-emerald-500/60 text-emerald-50 shadow-emerald-950/30'
                  : 'bg-slate-900/95 border-slate-700 text-slate-100'
              }`}
            >
              {toast.type === 'success' ? (
                <AnimatedCheckmark
                  size={20}
                  strokeWidth={2.7}
                  strokeColor="#34d399"
                  circleColor="#34d399"
                  className="mt-0.5"
                />
              ) : (
                <AlertCircle className={`w-4 h-4 shrink-0 mt-0.5 ${
                  toast.type === 'error' ? 'text-rose-400' : toast.type === 'warning' ? 'text-amber-400' : 'text-indigo-400'
                }`} />
              )}
              <div className="flex-1 min-w-0 leading-relaxed whitespace-pre-line">{toast.message}</div>
              <button
                type="button"
                onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
                className="p-0.5 opacity-70 hover:opacity-100 cursor-pointer shrink-0"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );

  const handleSendWhatsAppTrigger = (client: Client, template: 'service_completed' | 'service_scheduled' | 'onboarding' | 'payment_reminder' | 'portal_instructions' | 'feedback_request' | 'compliance_alert' | 'custom' = 'onboarding') => {
    setWhatsAppPreselectedClient(client);
    setWhatsAppPreselectedTemplate(template);
    setActiveMainTab('whatsapp');
  };

  if (isAppClosed) {
    return (
      <div className={`min-h-screen ${theme === 'dark' ? 'bg-slate-950 text-white' : 'bg-slate-50 text-slate-800'} flex flex-col items-center justify-center p-6 relative font-sans select-none`} dir={isRtl ? 'rtl' : 'ltr'}>
        <div className="absolute top-4 right-4 left-4 flex justify-end z-50 print:hidden">
          <div className={`flex items-center gap-1 ${theme === 'dark' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-xs'} rounded-2xl p-1`}>
            <button
              type="button"
              onClick={() => setLanguage('en')}
              className={`px-3 py-1 text-[10px] font-black uppercase tracking-wider rounded-xl transition cursor-pointer ${
                language === 'en'
                  ? 'bg-indigo-600 text-white shadow-md'
                  : theme === 'dark' ? 'text-slate-400 hover:text-white' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => setLanguage('ar')}
              className={`px-3 py-1 text-[10px] font-black uppercase tracking-wider rounded-xl transition cursor-pointer ${
                language === 'ar'
                  ? 'bg-indigo-600 text-white shadow-md'
                  : theme === 'dark' ? 'text-slate-400 hover:text-white' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              العربية
            </button>
          </div>
        </div>

        <div className="absolute top-[-10%] left-[-10%] w-[55%] h-[55%] bg-rose-500/5 rounded-full blur-[140px] pointer-events-none"></div>
        <div className="absolute bottom-[-15%] right-[-10%] w-[55%] h-[55%] bg-slate-500/5 rounded-full blur-[140px] pointer-events-none"></div>

        <div className={`w-full max-w-md ${theme === 'dark' ? 'bg-slate-900 border-slate-800/80 text-white' : 'bg-white border-slate-200 text-slate-800'} p-8 rounded-3xl shadow-2xl relative z-10 text-center space-y-6 border`}>
          <div className="inline-flex p-3.5 bg-rose-500/10 text-rose-400 rounded-2xl">
            <ShieldAlert className="w-8 h-8 font-black" />
          </div>
          <div className="space-y-1.5">
            <h2 className={`text-2xl font-black tracking-tight ${theme === 'dark' ? 'text-white' : 'text-slate-900'} uppercase`}>{t('terminatedTitle')}</h2>
            <p className="text-[10px] text-rose-400 font-extrabold uppercase tracking-widest leading-none mt-1 font-mono">{t('terminatedSub')}</p>
          </div>
          
          <div className={`border p-5 rounded-2xl text-[11.5px] font-medium leading-relaxed text-left space-y-3 font-sans ${theme === 'dark' ? 'bg-slate-950 border-slate-800 text-slate-400' : 'bg-slate-50 border-slate-200 text-slate-600'}`}>
            <p>
              {t('terminatedDesc1')}
            </p>
            <p>
              {t('terminatedDesc2')}
            </p>
            <p className="text-slate-500 text-[10px] font-mono leading-tight">
              {t('terminatedDesc3')}
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              window.location.reload();
            }}
            className="w-full py-3.5 bg-rose-950/40 hover:bg-rose-900/40 border border-rose-800/40 text-rose-600 font-extrabold text-xs uppercase tracking-widest rounded-xl transition cursor-pointer text-center font-sans"
          >
            {t('terminatedReload')}
          </button>
        </div>
      </div>
    );
  }

  if (showMandatoryPrompt && !isClientPortal) {
    return (
      <div className={`min-h-screen ${theme === 'dark' ? 'bg-slate-950 text-white' : 'bg-slate-50 text-slate-800'} flex flex-col items-center justify-center p-3 sm:p-6 py-6 sm:py-10 relative font-sans select-none overflow-y-auto`} dir={isRtl ? 'rtl' : 'ltr'}>
        <div className="w-full max-w-md flex justify-end mb-3 z-50 print:hidden shrink-0">
          <div className={`flex items-center gap-1 ${theme === 'dark' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-xs'} rounded-2xl p-1`}>
            <button
              type="button"
              onClick={() => setLanguage('en')}
              className={`px-3 py-1 text-[10px] font-black uppercase tracking-wider rounded-xl transition cursor-pointer ${
                language === 'en'
                  ? 'bg-indigo-600 text-white shadow-md'
                  : theme === 'dark' ? 'text-slate-400 hover:text-white' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => setLanguage('ar')}
              className={`px-3 py-1 text-[10px] font-black uppercase tracking-wider rounded-xl transition cursor-pointer ${
                language === 'ar'
                  ? 'bg-indigo-600 text-white shadow-md'
                  : theme === 'dark' ? 'text-slate-400 hover:text-white' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              العربية
            </button>
          </div>
        </div>

        <div className="absolute top-[-10%] left-[-10%] w-[55%] h-[55%] bg-indigo-500/5 rounded-full blur-[140px] pointer-events-none"></div>
        <div className="absolute bottom-[-15%] right-[-10%] w-[55%] h-[55%] bg-purple-500/5 rounded-full blur-[140px] pointer-events-none"></div>

        <div className={`w-full max-w-md ${theme === 'dark' ? 'bg-slate-900 border-slate-800/80 text-white' : 'bg-white border-slate-200 text-slate-800'} p-5 sm:p-8 rounded-3xl shadow-2xl relative z-10 text-center space-y-4 sm:space-y-6 border max-h-[85vh] sm:max-h-none overflow-y-auto my-auto`}>
          <div className="inline-flex p-3 sm:p-3.5 bg-indigo-500/10 text-indigo-400 rounded-2xl relative">
            <Bell className="w-7 h-7 sm:w-8 sm:h-8 font-black" />
            <span className="absolute top-2 right-2 w-3.5 h-3.5 rounded-full bg-indigo-500 border-2 border-slate-900"></span>
          </div>
          <div className="space-y-1">
            <h2 className={`text-xl sm:text-2xl font-black tracking-tight ${theme === 'dark' ? 'text-white' : 'text-slate-900'} uppercase`}>{t('mandatoryTitle')}</h2>
            <p className="text-[10px] text-indigo-400 font-extrabold uppercase tracking-widest leading-none mt-1 font-mono font-black">{t('mandatorySub')}</p>
          </div>
          
          <div className={`border p-4 sm:p-5 rounded-2xl text-xs sm:text-[11.5px] font-medium leading-relaxed text-left space-y-2.5 font-sans ${theme === 'dark' ? 'bg-slate-950 border-slate-800 text-slate-400' : 'bg-slate-50 border-slate-200 text-slate-600'}`}>
            <p>
              {t('mandatoryDesc1')}
            </p>
            <p className={theme === 'dark' ? 'text-slate-400' : 'text-slate-500'}>
              {t('mandatoryDesc2')}
            </p>
          </div>

          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              onClick={async () => {
                try {
                  const res = await subscribeDeviceToPush({
                    role: currentUser?.role || 'technician',
                    userId: currentUser?.id || currentUser?.email,
                    userName: currentUser?.name,
                    userEmail: currentUser?.email
                  });
                  if (res.success) {
                    setIsStaffPushSubscribed(true);
                  }
                } catch (e) {
                  console.log('Notification request ignored or sandboxed:', e);
                }
                localStorage.setItem('wingi_notifications_accepted', 'true');
                setShowMandatoryPrompt(false);
              }}
              className="w-full py-3 sm:py-3.5 bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold text-xs uppercase tracking-widest rounded-xl transition cursor-pointer text-center shadow-lg shadow-indigo-950/20 font-sans"
            >
              {t('mandatoryAccept')}
            </button>
            <button
              type="button"
              onClick={() => {
                setIsAppClosed(true);
              }}
              className={`w-full py-3 sm:py-3.5 ${theme === 'dark' ? 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-300' : 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-600'} hover:text-white font-extrabold text-xs uppercase tracking-widest rounded-xl transition cursor-pointer text-center font-sans border`}
            >
              {t('mandatoryClose')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (isNavigatingHome) {
    return <WingiLoader fullScreen loop />;
  }

  if (isAppInitializing) {
    return (
      <div
        className={`fixed inset-0 z-[99999] flex flex-col items-center justify-center overflow-hidden transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          theme === 'dark' ? 'bg-[#0b1114]' : 'bg-[#f6f9fa]'
        } ${isSplashExiting ? 'opacity-0 scale-[1.03] pointer-events-none' : 'opacity-100 scale-100'}`}
      >
        {/* Subtle ambient turquoise water glow inspired by Wingi's identity */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              theme === 'dark'
                ? 'radial-gradient(circle at 50% 48%, rgba(35,188,195,0.16) 0%, rgba(35,188,195,0.04) 36%, transparent 68%)'
                : 'radial-gradient(circle at 50% 48%, rgba(35,188,195,0.14) 0%, rgba(35,188,195,0.03) 38%, transparent 68%)',
          }}
        />
        <WingiLoader
          fullScreen
          loop={false}
          onComplete={triggerSplashExit}
        />
      </div>
    );
  }

  if (urlActionStatus) {
    return (
      <div className={`min-h-screen ${theme === 'dark' ? 'bg-slate-950 text-white' : 'bg-slate-50 text-slate-800'} flex flex-col items-center justify-center p-6 relative font-sans`} dir={isRtl ? 'rtl' : 'ltr'}>
        <div className="absolute top-[-10%] left-[-10%] w-[55%] h-[55%] bg-indigo-500/5 rounded-full blur-[140px] pointer-events-none"></div>
        <div className="absolute bottom-[-15%] right-[-10%] w-[55%] h-[55%] bg-purple-500/5 rounded-full blur-[140px] pointer-events-none"></div>

        <div className={`w-full max-w-md ${theme === 'dark' ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-800'} p-8 rounded-3xl shadow-2xl relative z-10 text-center space-y-6 border`}>
          <div className="inline-flex p-3.5 bg-indigo-500/10 text-indigo-400 rounded-2xl">
            <ShieldAlert className="w-8 h-8 font-black" />
          </div>
          <div className="space-y-1.5">
            <h2 className={`text-2xl font-black tracking-tight ${theme === 'dark' ? 'text-white' : 'text-slate-900'}`}>{t('ownerAuth')}</h2>
            <p className="text-[10px] text-indigo-400 font-extrabold uppercase tracking-widest leading-none mt-1">{t('adminGateway')}</p>
          </div>

          {urlActionStatus.loading ? (
            <div className="space-y-3 py-6 flex flex-col items-center justify-center text-slate-400 font-mono text-xs">
              <WingiLoader fullScreen={false} size="sm" />
              <span>Transacting secure state clearance in Firestore...</span>
            </div>
          ) : (
            <div className="space-y-5 select-none text-left">
              <div className={`p-5 rounded-2xl text-[11.5px] font-semibold leading-relaxed ${urlActionStatus.result?.success ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-300' : 'bg-rose-500/10 border border-rose-500/10 text-rose-600 dark:text-rose-300'}`}>
                {urlActionStatus.result?.message}
                {urlActionStatus.result?.otp && (
                  <div className="mt-4 pt-4 border-t border-emerald-500/20 text-center">
                    <span className="block text-[8px] uppercase tracking-widest text-emerald-500 font-black mb-1">Generated Access OTP</span>
                    <span className={`text-3xl font-black font-mono tracking-widest ${theme === 'dark' ? 'text-white' : 'text-slate-900'}`}>{urlActionStatus.result.otp}</span>
                    <span className="block text-[9px] text-slate-400 mt-2 font-medium leading-normal">
                      The candidate's terminal has unlocked in real time. For offline compliance, copy this passcode and send it to them manually.
                    </span>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  window.history.replaceState({}, document.title, window.location.pathname);
                  setUrlActionStatus(null);
                }}
                className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold text-xs uppercase tracking-widest rounded-xl transition cursor-pointer text-center"
              >
                {t('gatewayReturn')}
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (isPublicCertificateDoc) {
    const searchParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
    const hashParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.hash.replace(/^#/, '')) : new URLSearchParams();
    const targetClientId = searchParams.get('client') || searchParams.get('clientId') || hashParams.get('client') || hashParams.get('clientId') || (clients.length > 0 ? clients[0].id : undefined);
    const targetCertId = searchParams.get('cert') || searchParams.get('certId') || hashParams.get('cert');

    const targetClient = (targetClientId ? clients.find(c => c.id === targetClientId) : null) || (clients.length > 0 ? clients[0] : null);
    const targetLogs = targetClient ? fullyMergedServiceLogs.filter(l => l.clientId === targetClient.id) : [];
    const targetLog = (targetCertId ? targetLogs.find(l => l.id === targetCertId) : null) || (targetLogs.length > 0 ? targetLogs[0] : null);

    return (
      <Suspense fallback={<WingiLoader fullScreen={true} size="md" />}>
        <PublicCertificateDocumentView
          client={targetClient}
          selectedLog={targetLog}
          allLogs={targetLogs}
          clientId={targetClientId}
          certId={targetCertId || undefined}
          onNavigateHome={() => {
            window.history.replaceState({}, document.title, window.location.pathname);
            setIsPublicCertificateDoc(false);
            setIsHomePage(true);
          }}
        />
      </Suspense>
    );
  }

  if (isHomePage) {
    return (
      <>
        <Suspense fallback={<WingiLoader fullScreen={true} size="md" />}>
          <HomePage
            clients={clients}
            initialServiceOrder={pendingServiceOrder}
            onClearInitialServiceOrder={() => setPendingServiceOrder(null)}
            onSelectClientPortal={() => {
              localStorage.setItem('wingi_view_preference', 'client');
              setIsClientPortal(true);
              setIsHomePage(false);
            }}
            onSelectEmployeePortal={() => {
              localStorage.setItem('wingi_view_preference', 'employee');
              setIsClientPortal(false);
              setIsHomePage(false);
            }}
            onSelectDirectClient={(client) => {
              localStorage.setItem('wingi_view_preference', 'client');
              setSelectedClient(client);
              setIsClientPortal(true);
              setIsHomePage(false);
            }}
            onSelectGuestMode={() => {
              localStorage.setItem('wingi_view_preference', 'client');
              const guestDemoClient: Client = clients[0] || {
                id: 'demo_guest_restaurant',
                name: 'Al Fanar Restaurant & Cafe (Guest Demo)',
                nameAr: 'مطعم ومقهى الفنار (عرض تجريبي للضيوف)',
                phone: '+971 50 123 4567',
                location: 'Al Ain Mall, Al Ain, UAE',
                frequency: '14',
                serviceType: 'GTC & MAINTENANCE',
                duration: '12',
                startDate: '2026-01-01',
                endDate: '2026-12-31',
                pricePerClean: 550,
                status: 'active' as any,
                trapCapacity: 350
              };
              setSelectedClient(guestDemoClient);
              setIsClientPortal(true);
              setIsHomePage(false);
            }}
          />
        </Suspense>
        {globalSyncAndOfflineOverlays}
      </>
    );
  }

  if (isClientPortal) {
    return (
      <>
        <Suspense fallback={<WingiLoader fullScreen={true} size="md" />}>
          <ClientPortal
            clients={clients}
            serviceLogs={fullyMergedServiceLogs}
            billingRecords={billingRecords}
            isEmployeeAuth={isAuthenticated}
            currentUser={currentUser}
            onBackToLogin={() => {
              setIsHomePage(true);
            }}
            onNavigateToServiceRequest={(serviceName, notes) => {
              setPendingServiceOrder({ serviceName, notes });
              setIsClientPortal(false);
              setIsHomePage(true);
            }}
          />
        </Suspense>
        {globalSyncAndOfflineOverlays}
      </>
    );
  }

  if (!isAuthenticated) {
    const listToProvide = userProfiles.length > 0 ? userProfiles : AVAILABLE_PROFILES;
    return (
      <>
        <Suspense fallback={<WingiLoader fullScreen={true} size="md" />}>
          <SignInGate 
            availableProfiles={listToProvide} 
            onSignInSuccess={handleSignInSuccess} 
            onAccessClientPortal={() => {
              localStorage.setItem('wingi_view_preference', 'client');
              setIsClientPortal(true);
              setIsHomePage(false);
            }} 
            onNavigateHome={() => {
              setIsHomePage(true);
            }}
          />
        </Suspense>
        {globalSyncAndOfflineOverlays}
      </>
    );
  }

  // Mandatory Access Control: If an employee's access has NOT been configured / granted by Owner or IT Manager:
  // The app is viewed empty with an informative screen to contact the IT Manager
  if (!isPrivileged && !hasOwnerOrITGrant) {
    return (
      <>
        <EmployeeAwaitingAccessView
          currentUser={currentUser}
          onSignOut={() => {
            localStorage.removeItem('wingi_authenticated');
            localStorage.removeItem('wingi_current_user');
            setIsAuthenticated(false);
            firebaseSignOut(auth).catch(() => {});
          }}
          onRefreshPermissions={async () => {
            try {
              const permsSnap = await getDocs(collection(db, 'employee_tab_permissions'));
              const permsMap: Record<string, EmployeeTabPermissionsProfile> = {};
              permsSnap.forEach(d => {
                permsMap[d.id] = { id: d.id, ...(d.data() as any) };
              });
              setEmployeeTabPermissions(permsMap);
              localStorage.setItem('wingi_employee_tab_permissions', JSON.stringify(permsMap));

              const grantsSnap = await getDocs(collection(db, 'tab_access_grants'));
              const grantsList: TabAccessGrant[] = [];
              grantsSnap.forEach(d => {
                grantsList.push({ id: d.id, ...(d.data() as any) });
              });
              setTabAccessGrants(grantsList);
              localStorage.setItem('wingi_tab_access_grants', JSON.stringify(grantsList));
            } catch (err) {
              console.warn('Refresh error:', err);
            }
          }}
        />
        {globalSyncAndOfflineOverlays}
      </>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50/50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 font-sans antialiased transition-colors duration-200 flex flex-col items-center overflow-x-hidden w-full">
      {isQuotaExceeded && (() => {
        const rawErrMsg = quotaErrorDetail?.message || '';
        const isFreeTierMsg = /free daily|free tier/i.test(rawErrMsg);
        return (
          <div id="wingi-quota-exceeded-banner" className="bg-gradient-to-r from-amber-500 to-orange-600 text-white px-6 py-3.5 shadow-md relative z-50 flex flex-col md:flex-row items-center justify-between gap-4 text-xs font-semibold">
            <div className="flex items-start md:items-center gap-3">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 md:mt-0" />
              <div>
                <span className="font-extrabold text-sm tracking-tight block md:inline-block">
                  {isFreeTierMsg
                    ? (language === 'ar'
                        ? 'تجاوز حد الحصة المجانية لـ Firestore — الوضع المحلي نشط'
                        : 'Firestore Free-Tier Quota Exceeded — Local Fallback Mode Active')
                    : (language === 'ar'
                        ? 'تم بلوغ حد موارد أو معدل Firestore السحابي — الوضع المحلي نشط'
                        : 'Firestore Resource / Rate Limit Reached — Local Fallback Mode Active')}
                </span>
                <p className="text-[11px] text-amber-50 font-medium mt-0.5 max-w-4xl">
                  {language === 'ar'
                    ? 'تم تفعيل وضع الحفظ المحلي مؤقتاً للحفاظ على بياناتك. إذا كنت على خطة Blaze المدفوعة، فقد يكون السبب حد استعلام/معدل لحظي أو سقف إنفاق في Google Cloud أو عدم مطابقة معرّف المشروع.'
                    : 'Local cache fallback is temporarily active so your edits stay safe. On a Blaze plan, this is triggered by a Firestore rate/resource limit, a Cloud billing cap, or a project mismatch.'}
                </p>
                <div className="mt-1 text-[10px] font-mono bg-black/20 rounded-md px-2.5 py-1 text-amber-50/95 break-words">
                  <span>Project: {ACTIVE_FIREBASE_PROJECT_ID || 'unknown'} · DB: {ACTIVE_FIRESTORE_DATABASE_ID}</span>
                  {quotaErrorDetail && (
                    <span> · {quotaErrorDetail.path} ({quotaErrorDetail.code}): {quotaErrorDetail.message}</span>
                  )}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 self-end md:self-center shrink-0">
              <button
                onClick={() => {
                  clearCloudFallbackFlags();
                  setIsQuotaExceeded(false);
                  setQuotaErrorDetail(null);
                  window.location.reload();
                }}
                className="px-3 py-1 bg-white hover:bg-amber-50 text-amber-800 rounded-lg shadow-sm font-bold transition-all cursor-pointer text-[10px] uppercase tracking-wider"
              >
                {language === 'ar' ? 'إعادة التحقق من السحابة' : 'Retry Cloud'}
              </button>
              <button
                onClick={() => {
                  setIsQuotaExceeded(false);
                }}
                className="px-3 py-1 bg-white/20 hover:bg-white/30 text-white rounded-lg border border-white/25 transition-all cursor-pointer text-[10px] font-bold uppercase tracking-wider"
              >
                {language === 'ar' ? 'إغلاق' : 'Dismiss'}
              </button>
            </div>
          </div>
        );
      })()}

      {/* Upper Navigation banner */}
      <header className="sm:sticky sm:top-0 z-40 bg-white/85 dark:bg-slate-950/85 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-2.5 sm:px-6 py-2.5 sm:py-4 w-full transition-colors">
        <div className="max-w-7xl mx-auto w-full flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-4">
          <a
            href="/"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey) {
                e.preventDefault();
                try {
                  if (typeof CustomEvent === 'function') {
                    window.dispatchEvent(new CustomEvent('navigate-home'));
                  } else {
                    const evt = document.createEvent('CustomEvent');
                    evt.initCustomEvent('navigate-home', true, true, null);
                    window.dispatchEvent(evt);
                  }
                } catch (_) {}
              }
            }}
            className="flex items-center gap-2 sm:gap-3 group cursor-pointer no-underline select-none min-w-0"
            title={language === 'ar' ? 'العودة للصفحة الرئيسية' : 'Return to Home Page'}
          >
            <div className="flex items-center justify-center bg-transparent group-hover:scale-105 transition-transform shrink-0">
              <WingiLogo size="header" showTagline={false} isLink={false} />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="text-base sm:text-xl font-extrabold text-slate-900 dark:text-white tracking-tight flex flex-wrap items-center gap-1.5 sm:gap-2 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                <span className="truncate">Wingi Connect</span>
                <span className="text-[9px] font-bold bg-cyan-50 dark:bg-cyan-950/40 text-cyan-700 dark:text-cyan-400 px-2 py-0.5 rounded-full uppercase tracking-wider border border-cyan-100 dark:border-cyan-900/40 whitespace-nowrap">
                  {language === 'ar' ? 'عمليات إدارة علاقات العملاء' : 'CRM Operations'}
                </span>
              </h1>
              <p className="hidden sm:block text-[10px] text-slate-400 dark:text-slate-500 font-bold uppercase tracking-widest truncate">
                {language === 'ar' ? 'نظام إدارة التدفق المهني وعلاقات العملاء' : 'Professional Flow & Client Relationship Manager'}
              </p>
            </div>
          </a>

          <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-2 w-full sm:w-auto">
            <PWAInstallButton language={language} />
            <button
              onClick={handleManualSync}
              disabled={isSyncing}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-[10px] font-black uppercase tracking-wider transition cursor-pointer shadow-xs whitespace-nowrap ${isSyncing ? 'ring-2 ring-indigo-400' : ''}`}
              title={language === 'ar' ? 'تحديث ومزامنة البيانات من قاعدة البيانات' : 'Refresh and sync data from database'}
            >
              {isSyncing ? <WingiInlineLoader className="w-5 h-5" /> : <RefreshCw className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{language === 'ar' ? 'تحديث' : 'Refresh'}</span>
            </button>

            {isOnline ? (
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center gap-1 px-2 md:px-2.5 py-1 rounded-full text-[9px] md:text-[10px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap" title={language === 'ar' ? 'متصل بالشبكة' : 'Cloud Connected'}>
                  <Check className="w-3 h-3 text-emerald-600" />
                  <span className="hidden md:inline">{language === 'ar' ? 'متصل بالشبكة' : 'Cloud Connected'}</span>
                </span>
                {queuedCount > 0 && (
                  <button
                    onClick={handleManualSync}
                    disabled={isSyncing}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-full text-[10px] font-extrabold uppercase tracking-wider transition-all cursor-pointer shrink-0 whitespace-nowrap tabular-nums"
                    title={language === 'ar' ? 'انقر للمزامنة الفورية مع السحابة' : 'Click to sync offline records with cloud'}
                  >
                    {isSyncing ? <WingiInlineLoader className="w-4 h-4" /> : <Check className="w-3 h-3" />}
                    {language === 'ar' ? `${queuedCount} معلق` : `${queuedCount} Pending`}
                  </button>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center gap-1 px-2 md:px-2.5 py-1 rounded-full text-[9px] md:text-[10px] font-bold uppercase tracking-wider bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap" title={language === 'ar' ? 'وضع غير متصل' : 'Offline Mode'}>
                  <AlertCircle className="w-3 h-3" />
                  <span className="hidden md:inline">{language === 'ar' ? 'وضع غير متصل' : 'Offline Mode'}</span>
                </span>
                {queuedCount > 0 && (
                  <span className="inline-flex items-center gap-1 px-2 py-1 bg-amber-100 text-amber-800 rounded-full text-[9px] font-black uppercase tracking-wider whitespace-nowrap">
                    {queuedCount}
                  </span>
                )}
              </div>
            )}

            {/* Compact Single-Tap Theme Toggle */}
            <button
              type="button"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              className="p-2 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-amber-400 hover:bg-slate-200 dark:hover:bg-slate-800 transition cursor-pointer shadow-xs shrink-0"
              title={theme === 'dark' ? (language === 'ar' ? 'الوضع المضيء' : 'Switch to Light Mode') : (language === 'ar' ? 'الوضع الداكن' : 'Switch to Dark Mode')}
              aria-label="Toggle Theme"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Real-time Client Service Request & Team Messages Notification Bell */}
            <div data-tour="emp-notification-bell">
              <ServiceNotificationBell
                onOpenRequestsTab={() => setActiveMainTab('route_schedule_ops')}
                onOpenServiceRequestModal={() => setIsServiceRequestModalOpen(true)}
                onOpenMessages={() => setIsFloatingChatOpen(true)}
                onOpenDevicePushModal={() => setIsDevicePushModalOpen(true)}
                onNavigateTab={(tab) => {
                  if (tab === 'messages' || tab === 'team_chat') {
                    setIsFloatingChatOpen(true);
                  } else {
                    setActiveMainTab(tab as any);
                  }
                }}
                language={language}
                currentUser={currentUser}
                billingRecords={billingRecords}
              />
            </div>

            {/* Single Unified Quick Messages Top Button */}
            <button
              type="button"
              data-tour="emp-quick-chat"
              onClick={() => setIsFloatingChatOpen(prev => !prev)}
              className={`relative inline-flex items-center justify-center p-2 rounded-xl cursor-pointer transition border shadow-xs ${
                isFloatingChatOpen || activeMainTab === 'messages' || activeMainTab === 'team_chat'
                  ? 'bg-indigo-600 text-white border-indigo-700 shadow-md'
                  : unreadChatCount > 0
                  ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 ring-2 ring-indigo-400/30'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
              title={language === 'ar' ? 'الرسائل' : 'Messages'}
              aria-label={language === 'ar' ? 'الرسائل' : 'Messages'}
            >
              <div className="relative flex items-center justify-center">
                <MessageSquare className={`w-4 h-4 ${
                  isFloatingChatOpen || activeMainTab === 'messages' || activeMainTab === 'team_chat'
                    ? 'text-white'
                    : 'text-indigo-600 dark:text-indigo-400'
                }`} />
                {unreadChatCount > 0 && (
                  <span className="absolute -top-2.5 -right-2.5 min-w-4 h-4 px-1 rounded-full bg-rose-500 text-[8px] font-mono font-black text-white flex items-center justify-center border-2 border-white dark:border-slate-900 shadow-xs tabular-nums">
                    {unreadChatCount > 99 ? '99+' : unreadChatCount}
                  </span>
                )}
              </div>
            </button>

            {/* Clickable User Profile & Settings Shortcut */}
            <button
              type="button"
              data-tour="emp-settings-btn"
              onClick={() => setActiveMainTab('profile_settings')}
              className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl transition cursor-pointer shadow-xs text-left border ${
                activeMainTab === 'profile_settings'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                  : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-white'
              }`}
              title={language === 'ar' ? 'الملف الشخصي وتفضيلات التطبيق' : 'Profile & Settings'}
            >
              {currentUser.photo ? (
                <img
                  src={currentUser.photo}
                  alt={currentUser.name}
                  className="w-5.5 h-5.5 rounded-lg object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                />
              ) : (
                <div className={`w-5.5 h-5.5 rounded-lg flex items-center justify-center font-black text-[9px] text-white shrink-0 ${currentUser.avatarColor}`}>
                  {currentUser.name.split(' ').map(n => n[0]).join('')}
                </div>
              )}
              <div className="min-w-0 max-w-[110px]">
                <span className="block text-[9.5px] font-extrabold tracking-tight leading-none truncate">{currentUser.name}</span>
                <span className="block text-[8px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest leading-none mt-1 truncate">{currentUser.role}</span>
              </div>
              <Settings className={`w-3.5 h-3.5 shrink-0 ${activeMainTab === 'profile_settings' ? 'text-emerald-600' : 'text-slate-400'}`} />
            </button>

            {/* Direct Sign Out Button */}
            <button
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 transition rounded-xl cursor-pointer text-[10px] font-bold uppercase tracking-wider shadow-xs whitespace-nowrap"
              title={language === 'ar' ? 'تسجيل الخروج' : 'Sign Out of Portal'}
            >
              <LogOut className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              <span className="hidden sm:inline">{language === 'ar' ? 'خروج' : 'Sign Out'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Employee Workspace Layout */}
      <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 py-6 space-y-6 flex flex-col items-center">
        <div className="w-full space-y-6">
        {/* Local Cache -> Cloud Database Recovery Banner (shown when cloud DB has 0 clients while device has cached records) */}
        {cloudEmptyRecoverySummary && cloudEmptyRecoverySummary.clients > 0 && (
          <div className="no-print bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-800 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-xs">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-amber-500 text-white shrink-0">
                <Database className="w-4 h-4" />
              </div>
              <div className="space-y-1 text-start">
                <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                  {language === 'ar'
                    ? `قاعدة البيانات السحابية (${ACTIVE_FIREBASE_PROJECT_ID}) فارغة (0 سجل) — يوجد ${cloudEmptyRecoverySummary.clients} عميل محفوظ في ذاكرة هذا الجهاز`
                    : `Cloud Database (${ACTIVE_FIREBASE_PROJECT_ID}) has 0 records — ${cloudEmptyRecoverySummary.clients} cached clients found on this device`}
                </p>
                <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                  {language === 'ar'
                    ? `تُظهر هذه الصفحة البيانات المحفوظة محلياً في متصفح هذا الجهاز (${cloudEmptyRecoverySummary.clients} عميل، ${cloudEmptyRecoverySummary.serviceLogs} زيارة، ${cloudEmptyRecoverySummary.billingRecords} فاتورة). يمكنك رفعها الآن إلى السحابة لمزامنتها مع جميع الأجهزة أو تحميل نسخة احتياطية.`
                    : `Your old records (${cloudEmptyRecoverySummary.clients} clients, ${cloudEmptyRecoverySummary.serviceLogs} visits, ${cloudEmptyRecoverySummary.billingRecords} invoices) are currently stored in this device's local cache because the connected Firebase database is empty. Upload them to Cloud Firestore or download a JSON backup.`}
                </p>
                {localUploadProgress && (
                  <p className="text-[11px] font-mono font-bold text-indigo-700 dark:text-indigo-300">
                    {localUploadProgress}
                  </p>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0 self-end lg:self-center">
              <button
                type="button"
                disabled={isUploadingLocalCache}
                onClick={async () => {
                  try {
                    const snap = await exportLocalDeviceCacheSnapshot({
                      exportedBy: currentUser?.name || currentUser?.email || 'Admin',
                      inMemoryState: { clients, serviceLogs, billingRecords, offDays },
                    });
                    const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `wingi_device_cache_backup_${new Date().toISOString().slice(0, 10)}.json`;
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    URL.revokeObjectURL(url);
                    showAppToast(
                      language === 'ar'
                        ? `تم تحميل نسخة احتياطية لـ ${snap.counts.clients} عميل.`
                        : `Downloaded backup of ${snap.counts.clients} cached clients.`,
                      'success',
                      language === 'ar' ? 'تم التحميل' : 'Backup Downloaded'
                    );
                  } catch (err: any) {
                    showAppToast(err?.message || 'Backup export failed', 'error', 'Backup Error');
                  }
                }}
                className="px-3 py-1.5 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-amber-300 dark:border-amber-700 text-slate-800 dark:text-slate-100 rounded-xl text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{language === 'ar' ? 'تحميل نسخة JSON' : 'Download Backup (.json)'}</span>
              </button>
              <button
                type="button"
                disabled={isUploadingLocalCache}
                onClick={async () => {
                  setIsUploadingLocalCache(true);
                  setLocalUploadProgress(language === 'ar' ? 'جاري فحص السجلات المحلية...' : 'Preparing cached device records...');
                  try {
                    const res = await uploadLocalDeviceCacheToCloud({
                      inMemoryState: { clients, serviceLogs, billingRecords, offDays },
                      mode: 'merge_missing',
                      onProgress: (label) => setLocalUploadProgress(label),
                    });
                    setLocalUploadProgress('');
                    if (res.uploadedCount > 0 && res.failedCount === 0) {
                      setCloudEmptyRecoverySummary(null);
                      showAppToast(
                        language === 'ar'
                          ? `تم رفع ${res.uploadedByCollection.clients || 0} عميل و ${res.uploadedByCollection.service_logs || 0} زيارة و ${res.uploadedByCollection.billing_records || 0} فاتورة إلى السحابة بنجاح!`
                          : `Uploaded ${res.uploadedByCollection.clients || 0} clients, ${res.uploadedByCollection.service_logs || 0} visits, and ${res.uploadedByCollection.billing_records || 0} invoices to Cloud!`,
                        'success',
                        language === 'ar' ? 'اكتملت الاستعادة السحابية' : 'Cloud Restored'
                      );
                      await handleManualSync();
                    } else if (res.uploadedCount > 0) {
                      showAppToast(
                        `Uploaded ${res.uploadedCount} records (${res.failedCount} failed: ${res.sampleErrors[0] || 'check rules'})`,
                        'warning',
                        'Partial Cloud Upload'
                      );
                      await handleManualSync();
                    } else {
                      showAppToast(
                        res.sampleErrors[0] || 'No new records needed upload.',
                        res.failedCount > 0 ? 'error' : 'info',
                        res.failedCount > 0 ? 'Upload Blocked' : 'Upload Complete'
                      );
                    }
                  } catch (err: any) {
                    setLocalUploadProgress('');
                    showAppToast(err?.message || 'Failed uploading cached data', 'error', 'Upload Failed');
                  } finally {
                    setIsUploadingLocalCache(false);
                  }
                }}
                className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-xl text-[11px] font-extrabold flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                {isUploadingLocalCache ? <WingiInlineLoader className="w-5 h-5" /> : <Upload className="w-3.5 h-3.5" />}
                <span>{language === 'ar' ? 'رفع البيانات المحلية إلى السحابة' : 'Upload Local Cache to Cloud'}</span>
              </button>
              <button
                type="button"
                onClick={() => setCloudEmptyRecoverySummary(null)}
                className="px-2 py-1.5 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40 rounded-lg text-[11px] font-bold cursor-pointer"
              >
                {language === 'ar' ? 'إخفاء' : 'Dismiss'}
              </button>
            </div>
          </div>
        )}

        {/* Streamlined 7-Workspace Operations Navigation Bar */}
        <div ref={opsTabsBarRef} data-tour="emp-nav-tabs" className="flex flex-col gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 sm:p-3.5 shadow-xs no-print scroll-mt-6">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Workspace Dropdown Launcher */}
              <div className="relative inline-block text-left">
                <button
                  type="button"
                  onClick={() => setIsOpsNavOpen(!isOpsNavOpen)}
                  className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-xl text-xs font-extrabold uppercase tracking-wider transition-all cursor-pointer flex items-center gap-2 border border-slate-700 dark:border-indigo-500 shadow-xs whitespace-nowrap active:scale-95"
                  title={language === 'ar' ? 'قائمة مساحات العمل السبع' : '7 Unified Workspaces Menu'}
                >
                  <MoreVertical className="w-4 h-4 text-amber-300 shrink-0" />
                  <span>{language === 'ar' ? 'مساحات العمل' : 'Workspaces'}</span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform shrink-0 ${isOpsNavOpen ? 'rotate-180' : ''}`} />
                </button>

                {isOpsNavOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-40 bg-black/20 backdrop-blur-[1px]"
                      onClick={() => setIsOpsNavOpen(false)}
                    />
                    <div className={`absolute ${language === 'ar' ? 'right-0 text-right' : 'left-0 text-left'} mt-2 w-80 sm:w-96 max-w-[calc(100vw-1.5rem)] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl z-50 p-4 space-y-4 animate-fade-in`}>
                      <div className="px-1 pb-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                        <h3 className="text-xs font-black uppercase tracking-widest text-slate-800 dark:text-slate-200 font-mono">
                          {language === 'ar' ? 'مساحات عمل الموظفين' : 'Employee Workspaces'}
                        </h3>
                        <span className="bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 text-[10px] font-mono font-bold px-2 py-0.5 rounded-md border border-indigo-200 dark:border-indigo-800 tabular-nums whitespace-nowrap">
                          {language === 'ar' ? '٧ مساحات' : '7 Hubs'}
                        </span>
                      </div>

                      <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1 scrollbar-thin">
                        {/* Group 1: Core Operations & Clients */}
                        {(['contracts', 'route_schedule_ops', 'archive'] as WorkspaceId[]).some(w => isWorkspacePermitted(w, isTabAllowed)) && (
                          <div className="space-y-1.5">
                            <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 block font-mono px-1">
                              {language === 'ar' ? 'العمليات والعملاء والامتثال' : 'Clients, Field Ops & Compliance'}
                            </span>
                            <div className="flex flex-col gap-1.5">
                              {isWorkspacePermitted('contracts', isTabAllowed) && (() => {
                                const grant =
                                  (getActiveTabGrant('contracts') && isPrivileged ? getActiveTabGrant('contracts') : null) ||
                                  (getActiveTabGrant('client_cards') && isPrivileged ? getActiveTabGrant('client_cards') : null) ||
                                  (getActiveTabGrant('sales_desk') && isPrivileged ? getActiveTabGrant('sales_desk') : null);
                                const remaining = grant ? formatGrantRemaining(grant) : null;
                                return (
                                  <button
                                    type="button"
                                    onClick={() => openWorkspace('contracts')}
                                    className={`w-full px-3.5 py-2.5 rounded-xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between gap-2 border ${
                                      activeWorkspace === 'contracts'
                                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                        : 'bg-slate-50 dark:bg-slate-950/40 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                                    }`}
                                  >
                                    <span className="flex items-center gap-2 truncate">
                                      <ClipboardList className={`w-4 h-4 shrink-0 ${activeWorkspace === 'contracts' ? 'text-amber-300' : 'text-indigo-600 dark:text-indigo-400'}`} />
                                      <span className="truncate">{language === 'ar' ? 'العملاء والعقود والمبيعات' : 'Clients, Contracts & Sales'}</span>
                                    </span>
                                    {remaining ? (
                                      <span className="text-[9px] px-1.5 py-0.5 rounded-md font-black uppercase bg-amber-400 text-slate-950 font-mono shrink-0 flex items-center gap-1 border border-amber-500 tabular-nums">
                                        <Key className="w-2.5 h-2.5" />
                                        {remaining}
                                      </span>
                                    ) : (
                                      <span className={`text-[9px] px-1.5 py-0.5 rounded-md font-bold font-mono border shrink-0 whitespace-nowrap ${
                                        activeWorkspace === 'contracts'
                                          ? 'bg-indigo-700 border-indigo-400 text-indigo-100'
                                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                                      }`}>
                                        CRM
                                      </span>
                                    )}
                                  </button>
                                );
                              })()}

                              {isWorkspacePermitted('route_schedule_ops', isTabAllowed) && (
                                <button
                                  type="button"
                                  onClick={() => openWorkspace('route_schedule_ops')}
                                  className={`w-full px-3.5 py-2.5 rounded-xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between gap-2 border ${
                                    activeWorkspace === 'route_schedule_ops'
                                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                      : 'bg-slate-50 dark:bg-slate-950/40 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  <span className="flex items-center gap-2 truncate">
                                    <Route className={`w-4 h-4 shrink-0 ${activeWorkspace === 'route_schedule_ops' ? 'text-amber-300' : 'text-amber-600 dark:text-amber-400'}`} />
                                    <span className="truncate">{language === 'ar' ? 'العمليات الميدانية والجدولة' : 'Field Ops & Schedule'}</span>
                                  </span>
                                  <span className={`text-[9px] px-1.5 py-0.5 rounded-md font-bold font-mono border shrink-0 whitespace-nowrap ${
                                    activeWorkspace === 'route_schedule_ops'
                                      ? 'bg-indigo-700 border-indigo-400 text-indigo-100'
                                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                                  }`}>
                                    OPS
                                  </span>
                                </button>
                              )}

                              {isWorkspacePermitted('archive', isTabAllowed) && (
                                <button
                                  type="button"
                                  onClick={() => openWorkspace('archive')}
                                  className={`w-full px-3.5 py-2.5 rounded-xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between gap-2 border ${
                                    activeWorkspace === 'archive'
                                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                      : 'bg-slate-50 dark:bg-slate-950/40 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  <span className="flex items-center gap-2 truncate">
                                    <History className={`w-4 h-4 shrink-0 ${activeWorkspace === 'archive' ? 'text-amber-300' : 'text-indigo-600 dark:text-indigo-400'}`} />
                                    <span className="truncate">{language === 'ar' ? 'الامتثال وتدقيق الصور' : 'Compliance & Photo Audit'}</span>
                                  </span>
                                  <span className={`text-[9px] px-1.5 py-0.5 rounded-md font-bold font-mono border shrink-0 whitespace-nowrap ${
                                    activeWorkspace === 'archive'
                                      ? 'bg-indigo-700 border-indigo-400 text-indigo-100'
                                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                                  }`}>
                                    CERT
                                  </span>
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Group 2: Finance, Billing & Messaging */}
                        {(['accounting', 'whatsapp'] as WorkspaceId[]).some(w => isWorkspacePermitted(w, isTabAllowed)) || isTabAllowed('reports_vat_export') ? (
                          <div className="space-y-1.5">
                            <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 block font-mono px-1">
                              {language === 'ar' ? 'المالية والمخزون والتواصل' : 'Finance, Stock & Channels'}
                            </span>
                            <div className="flex flex-col gap-1.5">
                              {isWorkspacePermitted('accounting', isTabAllowed) && (() => {
                                const grant =
                                  (getActiveTabGrant('accounting') && isPrivileged ? getActiveTabGrant('accounting') : null) ||
                                  (getActiveTabGrant('income_split') && isPrivileged ? getActiveTabGrant('income_split') : null) ||
                                  (getActiveTabGrant('expenses') && isPrivileged ? getActiveTabGrant('expenses') : null);
                                const remaining = grant ? formatGrantRemaining(grant) : null;
                                return (
                                  <button
                                    type="button"
                                    onClick={() => openWorkspace('accounting')}
                                    className={`w-full px-3.5 py-2.5 rounded-xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between gap-2 border ${
                                      activeWorkspace === 'accounting'
                                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                        : 'bg-slate-50 dark:bg-slate-950/40 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                                    }`}
                                  >
                                    <span className="flex items-center gap-2 truncate">
                                      <CreditCard className={`w-4 h-4 shrink-0 ${activeWorkspace === 'accounting' ? 'text-amber-300' : 'text-emerald-600 dark:text-emerald-400'}`} />
                                      <span className="truncate">{language === 'ar' ? 'المالية والفواتير والمخزون' : 'Finance, Billing & Stock'}</span>
                                    </span>
                                    {remaining ? (
                                      <span className="text-[9px] px-1.5 py-0.5 rounded-md font-black uppercase bg-amber-400 text-slate-950 font-mono shrink-0 flex items-center gap-1 border border-amber-500 tabular-nums">
                                        <Key className="w-2.5 h-2.5" />
                                        {remaining}
                                      </span>
                                    ) : (
                                      <span className={`text-[9px] px-1.5 py-0.5 rounded-md font-bold font-mono border shrink-0 whitespace-nowrap ${
                                        activeWorkspace === 'accounting'
                                          ? 'bg-indigo-700 border-indigo-400 text-indigo-100'
                                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                                      }`}>
                                        AED
                                      </span>
                                    )}
                                  </button>
                                );
                              })()}

                              {isWorkspacePermitted('whatsapp', isTabAllowed) && (
                                <button
                                  type="button"
                                  onClick={() => openWorkspace('whatsapp')}
                                  className={`w-full px-3.5 py-2.5 rounded-xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between gap-2 border ${
                                    activeWorkspace === 'whatsapp'
                                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                      : 'bg-slate-50 dark:bg-slate-950/40 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  <span className="flex items-center gap-2 truncate">
                                    <Sparkles className={`w-4 h-4 shrink-0 ${activeWorkspace === 'whatsapp' ? 'text-amber-300' : 'text-purple-600 dark:text-purple-400'}`} />
                                    <span className="truncate">{language === 'ar' ? 'الواتساب وأستوديو القوالب' : 'WhatsApp & Templates'}</span>
                                  </span>
                                  <span className={`text-[9px] px-1.5 py-0.5 rounded-md font-bold font-mono border shrink-0 whitespace-nowrap ${
                                    activeWorkspace === 'whatsapp'
                                      ? 'bg-indigo-700 border-indigo-400 text-indigo-100'
                                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                                  }`}>
                                    WA
                                  </span>
                                </button>
                              )}

                              {isTabAllowed('reports_vat_export') && (
                                <button
                                  type="button"
                                  onClick={() => { setExportCenterInitialTab('clients'); setIsExportCenterOpen(true); setIsOpsNavOpen(false); }}
                                  className="w-full px-3.5 py-2.5 rounded-xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between gap-2 border bg-emerald-50/70 dark:bg-emerald-950/30 hover:bg-emerald-100/70 dark:hover:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                                >
                                  <span className="flex items-center gap-2 truncate">
                                    <Download className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                    <span className="truncate">{language === 'ar' ? 'مركز تصدير التقارير والضريبة' : 'Reports & VAT Export'}</span>
                                  </span>
                                  <span className="text-[9px] px-1.5 py-0.5 rounded-md font-black uppercase bg-emerald-600 text-white font-mono shrink-0 whitespace-nowrap">
                                    FTA
                                  </span>
                                </button>
                              )}
                            </div>
                          </div>
                        ) : null}

                        {/* Group 3: Team & Administration */}
                        {(['messages', 'it_desk', 'profile_settings'] as WorkspaceId[]).some(w => isWorkspacePermitted(w, isTabAllowed)) && (
                          <div className="space-y-1.5">
                            <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 block font-mono px-1">
                              {language === 'ar' ? 'الفريق والإدارة' : 'Team & Administration'}
                            </span>
                            <div className="flex flex-col gap-1.5">
                              {isWorkspacePermitted('messages', isTabAllowed) && (
                                <button
                                  type="button"
                                  onClick={() => openWorkspace('messages')}
                                  className={`w-full px-3.5 py-2.5 rounded-xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between gap-2 border ${
                                    activeWorkspace === 'messages'
                                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                      : 'bg-slate-50 dark:bg-slate-950/40 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  <span className="flex items-center gap-2 truncate">
                                    <MessageSquare className={`w-4 h-4 shrink-0 ${activeWorkspace === 'messages' ? 'text-amber-300' : 'text-indigo-600 dark:text-indigo-400'}`} />
                                    <span className="truncate">{language === 'ar' ? 'محادثات الفريق' : 'Team Messages'}</span>
                                  </span>
                                  {unreadChatCount > 0 ? (
                                    <span className="text-[9px] px-1.5 py-0.5 rounded-md font-black uppercase bg-rose-500 text-white font-mono shrink-0 tabular-nums whitespace-nowrap">
                                      {unreadChatCount > 99 ? '99+' : unreadChatCount}
                                    </span>
                                  ) : (
                                    <span className={`text-[9px] px-1.5 py-0.5 rounded-md font-bold font-mono border shrink-0 whitespace-nowrap ${
                                      activeWorkspace === 'messages'
                                        ? 'bg-indigo-700 border-indigo-400 text-indigo-100'
                                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                                    }`}>
                                      CHAT
                                    </span>
                                  )}
                                </button>
                              )}

                              {isWorkspacePermitted('it_desk', isTabAllowed) && (
                                <button
                                  type="button"
                                  onClick={() => openWorkspace('it_desk')}
                                  className={`w-full px-3.5 py-2.5 rounded-xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between gap-2 border ${
                                    activeWorkspace === 'it_desk'
                                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                      : 'bg-slate-50 dark:bg-slate-950/40 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  <span className="flex items-center gap-2 truncate">
                                    <Shield className={`w-4 h-4 shrink-0 ${activeWorkspace === 'it_desk' ? 'text-amber-300' : 'text-indigo-600 dark:text-indigo-400'}`} />
                                    <span className="truncate">{language === 'ar' ? 'إدارة تقنية المعلومات' : 'IT Admin Desk'}</span>
                                  </span>
                                  <span className={`text-[9px] px-1.5 py-0.5 rounded-md font-bold font-mono border shrink-0 whitespace-nowrap ${
                                    activeWorkspace === 'it_desk'
                                      ? 'bg-indigo-700 border-indigo-400 text-indigo-100'
                                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                                  }`}>
                                    IT
                                  </span>
                                </button>
                              )}

                              {isWorkspacePermitted('profile_settings', isTabAllowed) && (
                                <button
                                  type="button"
                                  onClick={() => openWorkspace('profile_settings')}
                                  className={`w-full px-3.5 py-2.5 rounded-xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between gap-2 border ${
                                    activeWorkspace === 'profile_settings'
                                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                      : 'bg-slate-50 dark:bg-slate-950/40 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  <span className="flex items-center gap-2 truncate">
                                    <User className={`w-4 h-4 shrink-0 ${activeWorkspace === 'profile_settings' ? 'text-amber-300' : 'text-purple-600 dark:text-purple-400'}`} />
                                    <span className="truncate">{language === 'ar' ? 'الملف الشخصي والإعدادات' : 'Profile & Settings'}</span>
                                  </span>
                                  <span className={`text-[9px] px-1.5 py-0.5 rounded-md font-bold font-mono border shrink-0 whitespace-nowrap ${
                                    activeWorkspace === 'profile_settings'
                                      ? 'bg-indigo-700 border-indigo-400 text-indigo-100'
                                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                                  }`}>
                                    USER
                                  </span>
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* Active Workspace Indicator */}
              <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 px-3 py-1.5 rounded-xl text-xs font-black text-slate-800 dark:text-slate-100 whitespace-nowrap">
                <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono uppercase tracking-wider hidden sm:inline">
                  {language === 'ar' ? 'المساحة:' : 'Workspace:'}
                </span>
                {activeWorkspace === 'contracts' && (
                  <span className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400">
                    <ClipboardList className="w-3.5 h-3.5 shrink-0" />
                    {language === 'ar' ? 'العملاء والعقود والمبيعات' : 'Clients, Contracts & Sales'}
                  </span>
                )}
                {activeWorkspace === 'route_schedule_ops' && (
                  <span className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400">
                    <Route className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    {language === 'ar' ? 'العمليات الميدانية والجدولة' : 'Field Ops & Schedule'}
                  </span>
                )}
                {activeWorkspace === 'archive' && (
                  <span className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400">
                    <History className="w-3.5 h-3.5 shrink-0" />
                    {language === 'ar' ? 'الامتثال وتدقيق الصور' : 'Compliance & Photo Audit'}
                  </span>
                )}
                {activeWorkspace === 'accounting' && (
                  <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                    <CreditCard className="w-3.5 h-3.5 shrink-0" />
                    {language === 'ar' ? 'المالية والفواتير والمخزون' : 'Finance, Billing & Stock'}
                  </span>
                )}
                {activeWorkspace === 'whatsapp' && (
                  <span className="flex items-center gap-1.5 text-purple-600 dark:text-purple-400">
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    {language === 'ar' ? 'الواتساب والقوالب' : 'WhatsApp & Templates'}
                  </span>
                )}
                {activeWorkspace === 'messages' && (
                  <span className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400">
                    <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                    {language === 'ar' ? 'محادثات الفريق' : 'Team Messages'}
                  </span>
                )}
                {activeWorkspace === 'it_desk' && (
                  <span className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400">
                    <Shield className="w-3.5 h-3.5 shrink-0" />
                    {language === 'ar' ? 'إدارة تقنية المعلومات' : 'IT Admin Desk'}
                  </span>
                )}
                {activeWorkspace === 'profile_settings' && (
                  <span className="flex items-center gap-1.5 text-purple-600 dark:text-purple-400">
                    <User className="w-3.5 h-3.5 shrink-0" />
                    {language === 'ar' ? 'الملف الشخصي والإعدادات' : 'Profile & Settings'}
                  </span>
                )}
              </div>
            </div>

          </div>

          {/* Unified 7-Workspace Tab Strip */}
          <div className="flex items-center gap-1.5 overflow-x-auto w-full pt-1 border-t border-slate-100 dark:border-slate-800/80 scrollbar-none">
            {isWorkspacePermitted('contracts', isTabAllowed) && (
              <button
                type="button"
                onClick={() => openWorkspace('contracts')}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold uppercase tracking-wide transition cursor-pointer flex items-center gap-1.5 shrink-0 whitespace-nowrap border ${
                  activeWorkspace === 'contracts'
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                    : 'bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <ClipboardList className="w-3.5 h-3.5 shrink-0" />
                <span>{language === 'ar' ? 'العملاء والعقود' : 'Clients & Contracts'}</span>
              </button>
            )}

            {isWorkspacePermitted('route_schedule_ops', isTabAllowed) && (
              <button
                type="button"
                onClick={() => openWorkspace('route_schedule_ops')}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold uppercase tracking-wide transition cursor-pointer flex items-center gap-1.5 shrink-0 whitespace-nowrap border ${
                  activeWorkspace === 'route_schedule_ops'
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                    : 'bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Route className="w-3.5 h-3.5 shrink-0" />
                <span>{language === 'ar' ? 'الميدان والجدولة' : 'Field Ops & Schedule'}</span>
              </button>
            )}

            {isWorkspacePermitted('archive', isTabAllowed) && (
              <button
                type="button"
                onClick={() => openWorkspace('archive')}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold uppercase tracking-wide transition cursor-pointer flex items-center gap-1.5 shrink-0 whitespace-nowrap border ${
                  activeWorkspace === 'archive'
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                    : 'bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <History className="w-3.5 h-3.5 shrink-0" />
                <span>{language === 'ar' ? 'الامتثال والصور' : 'Compliance & Audit'}</span>
              </button>
            )}

            {isWorkspacePermitted('accounting', isTabAllowed) && (
              <button
                type="button"
                onClick={() => openWorkspace('accounting')}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold uppercase tracking-wide transition cursor-pointer flex items-center gap-1.5 shrink-0 whitespace-nowrap border ${
                  activeWorkspace === 'accounting'
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                    : 'bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <CreditCard className="w-3.5 h-3.5 shrink-0" />
                <span>{language === 'ar' ? 'المالية والمخزون' : 'Finance & Stock'}</span>
              </button>
            )}

            {isWorkspacePermitted('whatsapp', isTabAllowed) && (
              <button
                type="button"
                onClick={() => openWorkspace('whatsapp')}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold uppercase tracking-wide transition cursor-pointer flex items-center gap-1.5 shrink-0 whitespace-nowrap border ${
                  activeWorkspace === 'whatsapp'
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                    : 'bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>{language === 'ar' ? 'الواتساب والقوالب' : 'WhatsApp & Templates'}</span>
              </button>
            )}

            {isWorkspacePermitted('messages', isTabAllowed) && (
              <button
                type="button"
                onClick={() => openWorkspace('messages')}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold uppercase tracking-wide transition cursor-pointer flex items-center gap-1.5 shrink-0 whitespace-nowrap border ${
                  activeWorkspace === 'messages'
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                    : 'bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                <span>{language === 'ar' ? 'الرسائل' : 'Messages'}</span>
                {unreadChatCount > 0 && (
                  <span className="min-w-4 h-4 px-1 rounded-full bg-rose-500 text-[9px] font-mono font-black text-white flex items-center justify-center tabular-nums">
                    {unreadChatCount > 99 ? '99+' : unreadChatCount}
                  </span>
                )}
              </button>
            )}

            {isWorkspacePermitted('it_desk', isTabAllowed) && (
              <button
                type="button"
                onClick={() => openWorkspace('it_desk')}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold uppercase tracking-wide transition cursor-pointer flex items-center gap-1.5 shrink-0 whitespace-nowrap border ${
                  activeWorkspace === 'it_desk'
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                    : 'bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Shield className="w-3.5 h-3.5 shrink-0" />
                <span>{language === 'ar' ? 'تقنية المعلومات' : 'IT Admin Desk'}</span>
              </button>
            )}

            {/* Unmapped custom extra granted tabs (excludes all 19 consolidated workspace members) */}
            {currentUserActiveGrants
              .filter(g => isTabAllowed(g.tab) && !ALL_MAPPED_TAB_IDS.includes(g.tab))
              .map(g => (
                <button
                  key={`custom_bar_${g.id || g.tab}`}
                  type="button"
                  onClick={() => setActiveMainTab(g.tab as any)}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold uppercase tracking-wide transition cursor-pointer flex items-center gap-1.5 shrink-0 whitespace-nowrap border ${
                    activeMainTab === g.tab
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                      : 'bg-slate-50 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Key className="w-3.5 h-3.5 shrink-0" />
                  <span>{g.tabLabel || g.tab}</span>
                </button>
              ))}
          </div>
        </div>

        {/* Main Body workspace view */}
        <main className="w-full space-y-6">

        {/* Nav Header Page Back Button */}
        {(activeMainTab !== 'contracts' || showForm) && (
          <div className="flex animate-fade-in">
            <button
              type="button"
              onClick={handleGlobalBack}
              className="inline-flex items-center gap-2 px-4 py-2 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 rounded-xl text-xs font-black uppercase tracking-wider shadow-xs transition-all cursor-pointer active:scale-95 whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>{language === 'ar' ? 'رجوع' : 'Go Back'}</span>
            </button>
          </div>
        )}
        {!isTabAllowed(activeMainTab) ? (
          <div className="bg-white dark:bg-slate-900 border-2 border-rose-300 dark:border-rose-800 rounded-3xl p-8 sm:p-12 text-center max-w-xl mx-auto space-y-5 shadow-xl animate-fade-in my-8">
            <div className="w-16 h-16 rounded-3xl bg-rose-100 dark:bg-rose-950/80 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto border border-rose-200 dark:border-rose-800 shadow-inner">
              <Lock className="w-8 h-8" />
            </div>
            <div className="space-y-2">
              <span className="text-[10px] font-mono font-black uppercase tracking-widest px-3 py-1 rounded-full bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-300">
                IT DESK RESTRICTION APPLIED
              </span>
              <h3 className="text-lg font-black text-slate-900 dark:text-white">
                {language === 'ar' ? 'هذا التبويب مقفل لملفك التعريفي' : 'Module Locked by IT Administrator'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                {language === 'ar'
                  ? `تم قفل صلاحية الوصول إلى "${activeMainTab.toUpperCase().replace('_', ' ')}" لحساب ${currentUser.name} (${currentUser.role}). لطلب الفتح، يرجى مراجعة مسؤول تقنية المعلومات IT Desk.`
                  : `Access to the "${activeMainTab.toUpperCase().replace('_', ' ')}" module has been locked for ${currentUser.name} (${currentUser.role.toUpperCase()}). Clearance can be adjusted via the IT Desk.`}
              </p>
            </div>
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  const candidateTabs = ['schedules', 'route_schedule_ops', 'contracts', 'client_cards', 'messages', 'trip', 'profile_settings'];
                  const fallbackTab = candidateTabs.find(t => isTabAllowed(t)) ||
                    OPERATIONS_HUB_MODULES.map(m => m.id).find(t => isTabAllowed(t)) ||
                    'profile_settings';
                  setActiveMainTab(fallbackTab as any);
                }}
                className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer shadow-md"
              >
                {language === 'ar' ? 'العودة للتبويبات المتاحة' : 'Go to Allowed Module'}
              </button>
              {(currentUser.role === 'owner' || currentUser.role === 'it' || currentUser.role === 'admin') && (
                <button
                  type="button"
                  onClick={() => setActiveMainTab('it_desk')}
                  className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200 rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer border border-slate-300 dark:border-slate-700"
                >
                  {language === 'ar' ? 'فتح لوحة IT لضبط الأذونات' : 'Open IT Desk to Unlock'}
                </button>
              )}
            </div>
          </div>
        ) : (
          <Suspense fallback={<div className="min-h-[360px] flex items-center justify-center"><WingiLoader fullScreen={false} size="sm" /></div>}>
            {/* 1. Clients, Contracts, A7 Cards & Sales Pipeline Workspace */}
            {activeWorkspace === 'contracts' && (
              <ClientsWorkspace
                clients={clients}
                serviceLogs={fullyMergedServiceLogs}
                billingRecords={billingRecords}
                currentUser={currentUser}
                isLoading={isLoading}
                showForm={showForm}
                selectedClient={selectedClient}
                isSubmitting={isSubmitting}
                onAddNewClick={handleAddNewClick}
                onEditSelect={handleEditSelect}
                onDeleteClient={handleDeleteClient}
                onFormSubmit={handleFormSubmit}
                onFormCancel={() => {
                  setShowForm(false);
                  setSelectedClient(null);
                }}
                onSendWhatsApp={handleSendWhatsAppTrigger}
                canExportReports={isTabAllowed('reports_vat_export')}
                activeSubTab={activeSubTab as ClientsSubTab}
                onSubTabChange={(sub) => {
                  const target = sub === 'contracts' ? 'contracts' : sub === 'cards' ? 'client_cards' : 'sales_desk';
                  setActiveMainTab(target);
                }}
                allowedSubTabs={{
                  contracts: isTabAllowed('contracts'),
                  cards: isTabAllowed('client_cards'),
                  sales: isTabAllowed('sales_desk'),
                }}
              />
            )}

            {/* 2. Field Operations, Schedule, GPS Trip & Fleet Logistics */}
            {activeWorkspace === 'route_schedule_ops' && (
              <div className="animate-fade-in">
                <RouteScheduleOps
                  clients={clients}
                  offDays={offDays}
                  serviceLogs={fullyMergedServiceLogs}
                  currentUser={currentUser}
                  language={language}
                  canExportReports={isTabAllowed('reports_vat_export')}
                  onOpenServiceRequestModal={() => setIsServiceRequestModalOpen(true)}
                  onSendWhatsApp={handleSendWhatsAppTrigger}
                  defaultSubTab={activeSubTab as RouteOpsSubTab}
                  onSubTabChange={(sub) => {
                    const target =
                      sub === 'requests'
                        ? 'route_schedule_ops'
                        : sub === 'schedule'
                        ? 'schedules'
                        : sub === 'routes'
                        ? 'trip'
                        : 'logistics';
                    setActiveMainTab(target);
                  }}
                  allowedSubTabs={{
                    requests: isTabAllowed('route_schedule_ops'),
                    schedule: isTabAllowed('schedules'),
                    routes: isTabAllowed('trip'),
                    offDays:
                      ['manager', 'accountant', 'owner', 'hr'].includes(
                        (currentUser?.role || '').toLowerCase().trim()
                      ) && isTabAllowed('logistics'),
                  }}
                />
              </div>
            )}

            {/* 3. Compliance Archive, GPS Photo Audit & Email Backup Hub */}
            {activeWorkspace === 'archive' && (
              <ComplianceHub
                clients={clients}
                serviceLogs={fullyMergedServiceLogs}
                billingRecords={billingRecords}
                currentUser={currentUser}
                userRole={currentUser.role}
                canExportReports={isTabAllowed('reports_vat_export')}
                activeSubTab={activeSubTab as ComplianceSubTab}
                onSubTabChange={(sub) => setActiveMainTab(sub)}
                allowedSubTabs={{
                  archive: isTabAllowed('archive'),
                  photoAudit: isTabAllowed('photo_audit'),
                  emailBackup: isTabAllowed('email_backup'),
                }}
              />
            )}

            {/* 4. Finance, Billing, Income Split, Owner Schedule & Stock/Expenses */}
            {activeWorkspace === 'accounting' && (
              <FinanceHub
                clients={clients}
                billingRecords={billingRecords}
                serviceLogs={fullyMergedServiceLogs}
                currentUser={currentUser}
                canExportReports={isTabAllowed('reports_vat_export')}
                onSendWhatsApp={handleSendWhatsAppTrigger}
                activeSubTab={activeSubTab as FinanceSubTab}
                onSubTabChange={(sub) => setActiveMainTab(sub)}
                allowedSubTabs={{
                  accounting: isTabAllowed('accounting'),
                  incomeSplit: isTabAllowed('income_split'),
                  ownerPaymentSchedule: isTabAllowed('owner_payment_schedule'),
                  expenses: isTabAllowed('expenses'),
                }}
              />
            )}

            {/* 5. Client WhatsApp Desk & Document Template Studio */}
            {activeWorkspace === 'whatsapp' && (
              <CommunicationsHub
                clients={clients}
                serviceLogs={fullyMergedServiceLogs}
                billingRecords={billingRecords}
                currentUser={currentUser}
                preselectedClient={whatsAppPreselectedClient}
                preselectedTemplate={whatsAppPreselectedTemplate}
                onClearPreselections={() => {
                  setWhatsAppPreselectedClient(null);
                  setWhatsAppPreselectedTemplate(null);
                }}
                activeSubTab={activeSubTab as CommunicationsSubTab}
                onSubTabChange={(sub) => setActiveMainTab(sub)}
                allowedSubTabs={{
                  whatsapp: isTabAllowed('whatsapp'),
                  templates: isTabAllowed('templates'),
                }}
              />
            )}

            {/* 6. Team Channels & Direct Messaging */}
            {activeWorkspace === 'messages' && (
              <div className="animate-fade-in max-w-7xl mx-auto p-0 sm:py-2 h-[calc(100dvh-130px)] sm:h-[84vh] w-full">
                <EmployeeChat
                  currentUser={currentUser}
                  userProfiles={userProfiles}
                  clients={clients}
                  serviceLogs={serviceLogs}
                  billingRecords={billingRecords}
                  isFloating={false}
                />
              </div>
            )}

            {/* 7. IT Admin & Access Governance Desk */}
            {activeWorkspace === 'it_desk' && (
              <div className="animate-fade-in">
                <ITManager
                  profiles={allManagedProfiles}
                  currentUserId={currentUser.id}
                  currentUser={currentUser}
                  isLoading={profilesLoading}
                  onGrantChanged={() => {
                    try {
                      const cached = localStorage.getItem('wingi_employee_tab_permissions');
                      if (cached) setEmployeeTabPermissions(JSON.parse(cached));
                      const cachedGrants = localStorage.getItem('wingi_tab_access_grants');
                      if (cachedGrants) setTabAccessGrants(JSON.parse(cachedGrants));
                    } catch (_) {}
                  }}
                />
              </div>
            )}

            {/* 8. User Profile & Preferences */}
            {activeWorkspace === 'profile_settings' && (
              <div className="animate-fade-in">
                <ProfileSettings
                  currentUser={currentUser}
                  onChangeCurrentUser={(updated) => {
                    setCurrentUser(updated);
                    localStorage.setItem('wingi_current_user', JSON.stringify(updated));
                  }}
                  onShowSuccessAlert={(title, message) => showCustomAlert(title, message)}
                  onReplayTour={() => {
                    setIsTourForceReplay(true);
                    setIsTourModalOpen(true);
                  }}
                />
              </div>
            )}
          </Suspense>
        )}
      </main>
        </div>
      </div>

      <footer className="w-full max-w-7xl mx-auto px-4 sm:px-6 py-6 border-t border-slate-200/70 dark:border-slate-800/70 text-center text-[11px] font-bold text-slate-400 dark:text-slate-500 no-print">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>Wingi Connect · Operations & Compliance Hub</span>
          <div className="flex items-center gap-2.5">
            <span className="font-mono text-[10px]">UAE · Municipality Compliance & Fleet Operations</span>
            <span className="font-mono text-[10px] px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
              {APP_VERSION}
            </span>
          </div>
        </div>
      </footer>

      {/* Custom Visual Modal for System & Sync Alerts */}
      {dialog?.isOpen && (
        <div className="fixed inset-0 z-[250] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in no-print">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center border border-indigo-100 dark:border-indigo-900 shrink-0">
                  <AlertCircle className="w-5 h-5" />
                </div>
                <h3 className="text-sm font-black text-slate-900 dark:text-white">{dialog.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setDialog(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Close dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">{dialog.message}</p>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setDialog(null)}
                className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-500 text-white text-xs font-black uppercase tracking-wider cursor-pointer"
              >
                {language === 'ar' ? 'حسناً' : 'OK'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating Team Messages Drawer */}
      {isFloatingChatOpen && (
        <Suspense fallback={null}>
          <EmployeeChat
            currentUser={currentUser}
            userProfiles={userProfiles}
            clients={clients}
            serviceLogs={serviceLogs}
            billingRecords={billingRecords}
            isFloating={true}
            onClose={() => setIsFloatingChatOpen(false)}
          />
        </Suspense>
      )}

      {/* Official Data & UAE VAT Export Center Modal (strictly gated by Operations Hub Access) */}
      {isTabAllowed('reports_vat_export') && isExportCenterOpen && (
        <Suspense fallback={null}>
          <DataExportCenterModal
            isOpen={isExportCenterOpen}
            onClose={() => setIsExportCenterOpen(false)}
            initialTab={exportCenterInitialTab}
            clients={clients}
            serviceLogs={serviceLogs}
            billingRecords={billingRecords}
            currentUser={currentUser}
          />
        </Suspense>
      )}

      {/* Service Request Modal for Employees */}
      {isServiceRequestModalOpen && (
        <Suspense fallback={null}>
          <ServiceRequestModal
            isOpen={isServiceRequestModalOpen}
            onClose={() => setIsServiceRequestModalOpen(false)}
            clients={clients}
            currentUser={currentUser}
          />
        </Suspense>
      )}

      {/* Interactive App Onboarding Tour for Employees */}
      <AppTourModal
        isOpen={isTourModalOpen}
        onClose={() => {
          setIsTourModalOpen(false);
          setIsTourForceReplay(false);
        }}
        role="employee"
        language={language}
        isForceReplay={isTourForceReplay}
      />

      {/* Device Push Notifications Modal */}
      <DevicePushModal
        isOpen={isDevicePushModalOpen}
        onClose={() => {
          setIsDevicePushModalOpen(false);
          checkDevicePushSubscription().then((sub) => setIsStaffPushSubscribed(!!sub)).catch(() => {});
        }}
        language={language}
        userRole={currentUser.role}
        userName={currentUser.name}
        userId={currentUser.id || currentUser.email}
      />

      {/* Global Floating Scroll Navigation Button */}
      <FloatingScrollButton disabled={isFloatingChatOpen || activeMainTab === 'messages' || activeMainTab === 'team_chat'} />

      {/* Global Account Password Confirmation Modal for Permanent Deletions */}
      <PasswordDeleteConfirmModal currentUser={currentUser} />
      {globalSyncAndOfflineOverlays}
    </div>
  );
}
