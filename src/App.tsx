import React, { useState, useEffect, useRef, useMemo } from 'react';
import { db, collection, onSnapshot, addDoc, doc, updateDoc, deleteDoc, getDocFromServer, setDoc, getDocs, handleFirestoreError, OperationType } from './firebase';
import { Client, OffDay, ServiceLog, BillingRecord } from './types';

import ClientForm from './components/ClientForm';
import FloatingScrollButton from './components/FloatingScrollButton';
import ClientList from './components/ClientList';
import DashboardStats from './components/DashboardStats';
import CalendarView from './components/CalendarView';
import LogisticsManager from './components/LogisticsManager';
import AccountingManager from './components/AccountingManager';
import SignInGate from './components/SignInGate';
import ITManager from './components/ITManager';
import WingiLogo from './components/WingiLogo';
import WingiLoader from './components/WingiLoader';
import ProfileSettings from './components/ProfileSettings';
import ClientPortal from './components/ClientPortal';
import HomePage from './components/HomePage';
import ConsumablesView from './components/ConsumablesView';
import WhatsAppCenter from './components/WhatsAppCenter';
import ArchiveManager from './components/ArchiveManager';
import PhotoMetadataInspector from './components/PhotoMetadataInspector';
import TripView from './components/TripView';
import RouteScheduleOps from './components/RouteScheduleOps';
import ServiceRequestModal from './components/ServiceRequestModal';
import ServiceNotificationBell from './components/ServiceNotificationBell';
import DevicePushModal from './components/DevicePushModal';
import { cleanContractTerms } from './utils/contractUtils';
import { useLanguage } from './utils/LanguageContext';
import { Sparkles, Plus, AlertCircle, RefreshCw, Layers, Calendar as CalendarIcon, ClipboardList, CreditCard, Check, Shield, ShieldAlert, User, LogOut, Settings, ArrowLeft, Bell, ShoppingCart, MessageSquare, History, Camera, Sun, Moon, TrendingUp, Navigation, Route, Wrench, MoreVertical, MoreHorizontal, ChevronDown, Palette, Key, Split, Crown, Lock, Unlock, Download, FileSpreadsheet } from 'lucide-react';
import DataExportCenterModal, { ExportReportType } from './components/DataExportCenterModal';
import { UserProfile, TabAccessGrant, EmployeeTabPermissionsProfile, EmployeeTabPermissionRule } from './types';
import { OPERATIONS_HUB_MODULES, getRoleDefaultPermission } from './components/TabAccessGrantsManager';
import SalesManager from './components/SalesManager';
import TemplateStudio from './components/TemplateStudio';
import AppLayoutStudio from './components/AppLayoutStudio';
import IncomeSplitManager from './components/IncomeSplitManager';
import OwnerPaymentScheduleDesk from './components/OwnerPaymentScheduleDesk';
import PublicCertificateDocumentView from './components/PublicCertificateDocumentView';
import EmployeeChat from './components/EmployeeChat';
import EmployeeAwaitingAccessView from './components/EmployeeAwaitingAccessView';
import AppTourModal, { isDeviceTourRemembered } from './components/AppTourModal';
import { syncQueuedData, getQueuedConsumables, getQueuedServiceLogs } from './utils/OfflineSync';
import { isPushSupported, subscribeDeviceToPush } from './utils/pushNotifications';
import PasswordDeleteConfirmModal from './components/PasswordDeleteConfirmModal';

import { deduplicateProfiles, getCanonicalEmail, isOwnerEmail, PRIMARY_OWNER_EMAIL } from './utils/userPrivacy';

const AVAILABLE_PROFILES: UserProfile[] = [
  {
    id: 'p1',
    name: 'Ahmed Hussein',
    role: 'owner',
    email: 'itzjustahmed@gmail.com',
    avatarColor: 'bg-indigo-600',
    passcode: '8888'
  },
  {
    id: 'p_sales',
    name: 'Zaid Al-Harbi (Sales)',
    role: 'sales',
    email: 'sales@wingico.com',
    avatarColor: 'bg-emerald-600',
    passcode: '1111'
  },
  {
    id: 'p_it',
    name: 'IT Support Desk',
    role: 'it',
    email: 'it@wingico.com',
    avatarColor: 'bg-purple-600',
    passcode: '1111'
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

  // Instant local cache hydration to prevent cold Firestore delay on startup
  const [clients, setClients] = useState<Client[]>(() => {
    const historicalClients: Client[] = [
      {
        id: 'client_1',
        name: 'Main Street Bakers',
        nameAr: 'مخبز شارع الرئيسي',
        phone: '0712345678',
        location: '123 Main St, London',
        frequency: '2',
        serviceType: 'GTC & MAINTENANCE',
        duration: '12',
        startDate: '2026-01-01',
        endDate: '2027-01-01',
        pricePerClean: 150,
        status: 'active',
        mostRecentVisit: '2026-08-05',
        notes: 'Bakehouse floor and drainage clearance. Requires early morning visits.',
        createdAt: new Date().toISOString(),
        passcode: '1234'
      },
      {
        id: 'client_2',
        name: 'Al-Madina Hypermarket',
        nameAr: 'أسواق المدينة هايبرماركت',
        phone: '0723456789',
        location: 'Airport Road, Riyadh',
        frequency: '4',
        serviceType: 'GTC & DRAINAIGE MAINTENANCE',
        duration: '6',
        startDate: '2026-03-15',
        endDate: '2026-09-15',
        pricePerClean: 450,
        status: 'active',
        mostRecentVisit: '2026-08-10',
        notes: 'Drainage grease trap filtration units. Needs double technician team.',
        createdAt: new Date().toISOString(),
        passcode: '5678'
      },
      {
        id: 'client_3',
        name: 'Coastal Seafood Diner',
        nameAr: 'مطعم المأكولات البحرية الساحلي',
        phone: '0734567890',
        location: 'Marina Wharf, Dubai',
        frequency: '1',
        serviceType: 'DRAINAIGE MAINTENANCE',
        duration: '24',
        startDate: '2025-05-01',
        endDate: '2027-05-01',
        pricePerClean: 220,
        status: 'active',
        mostRecentVisit: '2026-06-15',
        notes: 'Kitchen wet waste pipeline clearance. Clean after 11 PM closing.',
        createdAt: new Date().toISOString(),
        passcode: '9012'
      }
    ];

    try {
      let combined: Client[] = [...historicalClients];
      const cached = localStorage.getItem('wingi_cached_clients');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) {
          const existingIds = new Set(combined.map(c => c.id));
          parsed.forEach(p => {
            if (p && p.id && !existingIds.has(p.id)) {
              combined.push(p);
              existingIds.add(p.id);
            }
          });
        }
      }
      localStorage.setItem('wingi_cached_clients', JSON.stringify(combined));
      return combined;
    } catch (e) {}
    return historicalClients;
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
    const historicalFallback: ServiceLog[] = [
      {
        id: 'log_hist_1',
        clientId: 'client_1',
        clientName: 'Main Street Bakers',
        originalDate: '2026-04-15',
        status: 'done',
        timeIn: '06:00',
        timeOut: '07:30',
        comments: 'Routine Q2 grease trap maintenance and pipe sterilization.',
        updatedAt: new Date().toISOString(),
        clientSigneeName: 'Mark Fletcher',
        clientSignature: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
        signedAt: '2026-04-15T07:30:00.000Z',
        isSigned: true
      },
      {
        id: 'log_hist_2',
        clientId: 'client_1',
        clientName: 'Main Street Bakers',
        originalDate: '2026-05-15',
        status: 'done',
        timeIn: '06:15',
        timeOut: '07:45',
        comments: 'Monthly grease interceptor cleaning and effluent test passed.',
        updatedAt: new Date().toISOString(),
        clientSigneeName: 'Mark Fletcher',
        clientSignature: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
        signedAt: '2026-05-15T07:45:00.000Z',
        isSigned: true
      },
      {
        id: 'log_1',
        clientId: 'client_1',
        clientName: 'Main Street Bakers',
        originalDate: '2026-06-30',
        status: 'done',
        timeIn: '06:00',
        timeOut: '07:45',
        comments: 'Grease trap vacuumed and chemical sterilization complete. No residue detected.',
        updatedAt: new Date().toISOString(),
        clientSigneeName: 'Mark Fletcher',
        clientSignature: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
        signedAt: '2026-06-30T07:45:00.000Z',
        isSigned: true
      },
      {
        id: 'log_hist_3',
        clientId: 'client_1',
        clientName: 'Main Street Bakers',
        originalDate: '2026-07-28',
        status: 'done',
        timeIn: '06:30',
        timeOut: '08:00',
        comments: 'Summer sanitary flush and pipeline inspection. Fully compliant.',
        updatedAt: new Date().toISOString(),
        clientSigneeName: 'Mark Fletcher',
        clientSignature: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
        signedAt: '2026-07-28T08:00:00.000Z',
        isSigned: true
      },
      {
        id: 'log_hist_4',
        clientId: 'client_2',
        clientName: 'Al-Madina Hypermarket',
        originalDate: '2026-05-10',
        status: 'done',
        timeIn: '22:00',
        timeOut: '23:30',
        comments: 'Hypermarket main drainage stack hydro-jetting.',
        updatedAt: new Date().toISOString(),
        clientSigneeName: 'Saeed Al-Zahrani',
        clientSignature: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
        signedAt: '2026-05-10T23:30:00.000Z',
        isSigned: true
      },
      {
        id: 'log_2',
        clientId: 'client_2',
        clientName: 'Al-Madina Hypermarket',
        originalDate: '2026-07-02',
        status: 'done',
        timeIn: '22:15',
        timeOut: '23:55',
        comments: 'Quad drainage pipes flushed under high pressure. Verified clear flow.',
        updatedAt: new Date().toISOString(),
        clientSigneeName: 'Saeed Al-Zahrani',
        clientSignature: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
        signedAt: '2026-07-02T23:55:00.000Z',
        isSigned: true
      },
      {
        id: 'log_hist_5',
        clientId: 'client_3',
        clientName: 'Coastal Seafood Diner',
        originalDate: '2026-06-15',
        status: 'done',
        timeIn: '23:00',
        timeOut: '00:30',
        comments: 'Marina wharf grease interceptor maintenance and waste extraction.',
        updatedAt: new Date().toISOString(),
        clientSigneeName: 'Captain Rashid',
        clientSignature: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
        signedAt: '2026-06-16T00:30:00.000Z',
        isSigned: true
      },
      {
        id: 'log_hist_aug_1',
        clientId: 'client_1',
        clientName: 'Main Street Bakers',
        originalDate: '2026-08-05',
        status: 'done',
        timeIn: '06:00',
        timeOut: '07:30',
        comments: 'August 2026 scheduled maintenance and grease trap grease removal.',
        updatedAt: new Date().toISOString(),
        clientSigneeName: 'Mark Fletcher',
        clientSignature: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
        signedAt: '2026-08-05T07:30:00.000Z',
        isSigned: true
      },
      {
        id: 'log_hist_aug_2',
        clientId: 'client_2',
        clientName: 'Al-Madina Hypermarket',
        originalDate: '2026-08-10',
        status: 'done',
        timeIn: '22:00',
        timeOut: '23:45',
        comments: 'August 2026 hydro-jetting and line disinfection test.',
        updatedAt: new Date().toISOString(),
        clientSigneeName: 'Saeed Al-Zahrani',
        clientSignature: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
        signedAt: '2026-08-10T23:45:00.000Z',
        isSigned: true
      }
    ];

    try {
      let combined: ServiceLog[] = [...historicalFallback];
      const cached = localStorage.getItem('wingi_cached_service_logs');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) {
          const existingIds = new Set(combined.map(l => l.id));
          parsed.forEach(p => {
            if (p && p.id && !existingIds.has(p.id)) {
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
          const existingIds = new Set(combined.map(l => l.id));
          parsedBackup.forEach(b => {
            if (b && b.id && !existingIds.has(b.id)) {
              combined.push(b);
              existingIds.add(b.id);
            }
          });
        }
      }
      localStorage.setItem('wingi_backup_service_logs', JSON.stringify(combined));
      localStorage.setItem('wingi_cached_service_logs', JSON.stringify(combined));
      return combined;
    } catch (e) {}
    return historicalFallback;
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
  const [isNavigatingHome, setIsNavigatingHome] = useState<boolean>(false);

  // Merge real server service logs with offline-queued ones
  const fullyMergedServiceLogs = React.useMemo(() => {
    // 1. Load any offline queued service logs
    const offlineLogs: ServiceLog[] = getQueuedServiceLogs().map(q => ({
      id: q.id || `offline_temp_log_${Date.now()}`,
      clientId: q.logPayload.clientId,
      clientName: q.logPayload.clientName,
      originalDate: q.logPayload.originalDate,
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
      hasIssue: (q.logPayload as any).hasIssue,
      issueTypes: (q.logPayload as any).issueTypes,
      issueSeverity: (q.logPayload as any).issueSeverity,
      issueDetails: (q.logPayload as any).issueDetails,
      notifyManagement: (q.logPayload as any).notifyManagement,
      notifyClient: (q.logPayload as any).notifyClient,
      isOfflineQueued: true
    } as any));

    return [...serviceLogs, ...offlineLogs];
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
  const [activeMainTab, setActiveMainTab] = useState<'contracts' | 'client_cards' | 'schedules' | 'logistics' | 'trip' | 'accounting' | 'income_split' | 'owner_payment_schedule' | 'it_desk' | 'profile_settings' | 'expenses' | 'whatsapp' | 'archive' | 'photo_audit' | 'sales_desk' | 'templates' | 'route_schedule_ops' | 'layout_studio' | 'team_chat' | 'messages'>('contracts');
  const [isFloatingChatOpen, setIsFloatingChatOpen] = useState<boolean>(false);
  const [unreadChatCount, setUnreadChatCount] = useState<number>(0);
  const [isOpsNavOpen, setIsOpsNavOpen] = useState<boolean>(false);
  const [isExportCenterOpen, setIsExportCenterOpen] = useState<boolean>(false);
  const [exportCenterInitialTab, setExportCenterInitialTab] = useState<ExportReportType>('clients');

  // Real-time unread messages listener across team channels & direct messages
  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'chat_messages'), (snapshot) => {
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
  }, [currentUser]);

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
  const [isTourModalOpen, setIsTourModalOpen] = useState<boolean>(() => {
    return !isDeviceTourRemembered('employee');
  });
  const [isTourForceReplay, setIsTourForceReplay] = useState<boolean>(false);
  const [showTemplateWindowModal, setShowTemplateWindowModal] = useState<boolean>(false);
  const [whatsAppPreselectedClient, setWhatsAppPreselectedClient] = useState<Client | null>(null);
  const [whatsAppPreselectedTemplate, setWhatsAppPreselectedTemplate] = useState<'service_completed' | 'service_scheduled' | 'onboarding' | 'payment_reminder' | 'portal_instructions' | 'portal_direct_link' | 'feedback_request' | 'compliance_alert' | 'custom' | null>(null);
  const [navHistory, setNavHistory] = useState<string[]>(['contracts']);
  const [showForm, setShowForm] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<'connected' | 'checking' | 'failed'>('checking');
  const [isOnline, setIsOnline] = useState<boolean>(() => {
    const isOfflineSetting = localStorage.getItem('wingi_setting_offline') === 'true';
    return navigator.onLine && !isOfflineSetting;
  });
  const [isSyncing, setIsSyncing] = useState<boolean>(false);

  // Update queued items count efficiently
  const updateQueuedCount = React.useCallback(() => {
    const consumables = getQueuedConsumables().length;
    const logs = getQueuedServiceLogs().length;
    const total = consumables + logs;
    setQueuedCount(prev => (prev === total ? prev : total));
  }, []);

  // Sync effect and network status listener
  useEffect(() => {
    const checkOnlineStatus = () => {
      const isOfflineSetting = localStorage.getItem('wingi_setting_offline') === 'true';
      const onlineNow = navigator.onLine && !isOfflineSetting;
      setIsOnline(onlineNow);
      if (onlineNow) {
        setConnectionStatus('connected');
        // Trigger automatic sync when online
        triggerAutoSync();
      } else {
        setConnectionStatus('failed');
      }
      updateQueuedCount();
    };

    const triggerAutoSync = async () => {
      const pendingCount = getQueuedConsumables().length + getQueuedServiceLogs().length;
      if (pendingCount === 0 || isSyncing) return;

      setIsSyncing(true);
      try {
        const res = await syncQueuedData();
        if (res.consumablesSynced > 0 || res.logsSynced > 0) {
          const msg = `Synced ${res.consumablesSynced} consumables and ${res.logsSynced} logistics logs with cloud successfully!`;
          showCustomAlert('Offline Data Synced', msg);
        }
        if (res.errors.length > 0) {
          console.error('Some sync errors occurred:', res.errors);
        }
      } catch (err) {
        console.error('Auto-sync failed:', err);
      } finally {
        setIsSyncing(false);
        updateQueuedCount();
      }
    };

    checkOnlineStatus();
    updateQueuedCount();

    window.addEventListener('online', checkOnlineStatus);
    window.addEventListener('offline', checkOnlineStatus);
    window.addEventListener('wingi_settings_updated', checkOnlineStatus);
    window.addEventListener('wingi_queue_updated', updateQueuedCount);
    // Fallback refresh queue count every 10 seconds
    const queueInterval = setInterval(updateQueuedCount, 10000);

    return () => {
      window.removeEventListener('online', checkOnlineStatus);
      window.removeEventListener('offline', checkOnlineStatus);
      window.removeEventListener('wingi_settings_updated', checkOnlineStatus);
      window.removeEventListener('wingi_queue_updated', updateQueuedCount);
      clearInterval(queueInterval);
    };
  }, [isSyncing, updateQueuedCount]);

  // Initial splash screen loading timer (prevents unrendered flash and guarantees clean database setup)
  useEffect(() => {
    const timer = setTimeout(() => {
      setIsAppInitializing(false);
      setIsLoading(false);
    }, 1000);
    return () => clearTimeout(timer);
  }, []);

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

  // Auto-subscribe staff device for background push notifications upon authentication
  useEffect(() => {
    if (isAuthenticated && currentUser && currentUser.id && isPushSupported()) {
      subscribeDeviceToPush({
        role: currentUser.role || 'technician',
        userId: currentUser.id,
        userName: currentUser.name,
        userEmail: currentUser.email
      }).catch(err => console.warn('[Staff App Push] Auto-subscription error:', err));
    }
  }, [isAuthenticated, currentUser?.id, currentUser?.name, currentUser?.role]);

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
    };
    window.addEventListener('wingi_quota_exceeded_event', handleQuotaEvent);
    return () => {
      window.removeEventListener('wingi_quota_exceeded_event', handleQuotaEvent);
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

  // Listen to Firestore updates
  useEffect(() => {
    setIsLoading(true);
    const clientsCollection = collection(db, 'clients');
    
    // Realtime sync clients
    const unsubscribeClients = onSnapshot(
      clientsCollection,
      (snapshot) => {
        const clientData: Client[] = [];
        snapshot.forEach((doc) => {
          const data = doc.data() as Omit<Client, 'id'>;
          if (data.contractTerms) {
            data.contractTerms = cleanContractTerms(data.contractTerms);
          }
          clientData.push({
            id: doc.id,
            ...data,
          });
        });
        setClients(clientData);
        try {
          localStorage.setItem('wingi_cached_clients', JSON.stringify(clientData));
        } catch (e) {}
        setIsLoading(false);
        setConnectionStatus('connected');
      },
      (error) => {
        console.error('Firestore subscription error:', error);
        setIsLoading(false);
        if (localStorage.getItem('wingi_quota_exceeded') === 'true') {
          setConnectionStatus('connected');
        } else {
          setConnectionStatus('failed');
          try {
            handleFirestoreError(error, OperationType.GET, 'clients');
          } catch (e) {
            // Compliant diagnostic call
          }
        }
      }
    );

    // Realtime sync off days
    const offDaysCollection = collection(db, 'off_days');
    const unsubscribeOffDays = onSnapshot(
      offDaysCollection,
      (snapshot) => {
        const offDayData: OffDay[] = [];
        snapshot.forEach((doc) => {
          offDayData.push({
            id: doc.id,
            ...(doc.data() as Omit<OffDay, 'id'>),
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

    // Check if client is running in dedicated client portal mode on their device
    const isPureClientView = !isAuthenticated && (
      isClientPortal || 
      (typeof window !== 'undefined' && (
        localStorage.getItem('wingi_view_preference') === 'client' ||
        window.location.search.includes('portal=') ||
        window.location.search.includes('verify=') ||
        window.location.search.includes('cert=')
      ))
    );

    // Only subscribe to full global service_logs collection if in employee/admin mode.
    // In client portal mode, ClientPortal performs a targeted sub-10ms query for only their logs,
    // saving mobile devices from downloading 50MB+ of unrelated photos.
    let unsubscribeLogs = () => {};
    if (!isPureClientView) {
      const logsCollection = collection(db, 'service_logs');
      unsubscribeLogs = onSnapshot(
        logsCollection,
        (snapshot) => {
          const logData: ServiceLog[] = [];
          snapshot.forEach((doc) => {
            logData.push({
              id: doc.id,
              ...(doc.data() as Omit<ServiceLog, 'id'>),
            });
          });

          let mergedLogs: ServiceLog[] = [...logData];
          try {
            const existingBackup = localStorage.getItem('wingi_backup_service_logs');
            if (existingBackup) {
              const parsed = JSON.parse(existingBackup);
              if (Array.isArray(parsed)) {
                const fetchedIds = new Set(logData.map(l => l.id));
                mergedLogs = [...logData];
                parsed.forEach((b: ServiceLog) => {
                  if (b && b.id && !fetchedIds.has(b.id)) {
                    mergedLogs.push(b);
                  }
                });
              }
            }
            localStorage.setItem('wingi_cached_service_logs', JSON.stringify(mergedLogs));
            localStorage.setItem('wingi_backup_service_logs', JSON.stringify(mergedLogs));
          } catch (e) {}

          setServiceLogs(mergedLogs);
        },
        (error) => {
          console.error('Firestore subscription error (service_logs):', error);
          try {
            handleFirestoreError(error, OperationType.LIST, 'service_logs');
          } catch (e) {}
        }
      );
    }

    // Realtime sync billing records
    const billingCollection = collection(db, 'billing_records');
    const unsubscribeBilling = onSnapshot(
      billingCollection,
      (snapshot) => {
        const billingData: BillingRecord[] = [];
        snapshot.forEach((doc) => {
          billingData.push({
            id: doc.id,
            ...(doc.data() as Omit<BillingRecord, 'id'>),
          });
        });
        setBillingRecords(billingData);
        try {
          localStorage.setItem('wingi_cached_billing_records', JSON.stringify(billingData));
        } catch (e) {}
      },
      (error) => {
        console.error('Firestore subscription error (billing_records):', error);
        try {
          handleFirestoreError(error, OperationType.LIST, 'billing_records');
        } catch (e) {}
      }
    );

    // Test connection with getFromServer to comply with validation constraint
    const testConnection = async () => {
      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
      } catch (error: any) {
        if (error instanceof Error && error.message.includes('the client is offline')) {
          console.error("Please check your Firebase configuration.");
        }
      }
    };
    testConnection();

    // Realtime sync user profiles
    setProfilesLoading(true);
    const profilesCollection = collection(db, 'user_profiles');

    // One-time check, seed, and self-heal of profiles (loop-free)
    const runProfileMaintenance = async () => {
      try {
        const snapshot = await getDocs(profilesCollection);
        if (snapshot.empty) {
          // Seed initial profiles if remote DB is empty
          for (const sp of AVAILABLE_PROFILES) {
            try {
              await addDoc(profilesCollection, {
                name: sp.name,
                role: sp.role,
                email: sp.email,
                avatarColor: sp.avatarColor,
                passcode: sp.passcode || '1111'
              });
            } catch (seedErr) {
              console.error('Seeding user profiles failed:', seedErr);
            }
          }
        } else {
          let hasOwnerDoc = false;
          const seenCanonicalDocs = new Map<string, { id: string; isPrimaryEmail: boolean }>();

          for (const docSnap of snapshot.docs) {
            const data = docSnap.data() as any;
            const emailLower = (data.email || '').toLowerCase().trim();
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
            if (obsoleteEmails.includes(emailLower) || isObsoleteId) {
              const docRef = doc(db, 'user_profiles', docSnap.id);
              await deleteDoc(docRef);
              continue;
            }

            const canonicalEmail = getCanonicalEmail(emailLower);
            if (canonicalEmail) {
              const existing = seenCanonicalDocs.get(canonicalEmail);
              const isPrimaryOwner = emailLower === PRIMARY_OWNER_EMAIL;
              if (existing) {
                // Keep primary owner email or first existing record; remove duplicate doc
                if (isPrimaryOwner && !existing.isPrimaryEmail) {
                  await deleteDoc(doc(db, 'user_profiles', existing.id));
                  seenCanonicalDocs.set(canonicalEmail, { id: docSnap.id, isPrimaryEmail: true });
                } else {
                  await deleteDoc(doc(db, 'user_profiles', docSnap.id));
                  continue;
                }
              } else {
                seenCanonicalDocs.set(canonicalEmail, { id: docSnap.id, isPrimaryEmail: isPrimaryOwner });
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
                  password: data.password || 'Ahmed271025'
                });
              }
            }
          }

          // Self-heal: ensure single primary ownership profile exists in Firestore
          if (!hasOwnerDoc) {
            await addDoc(profilesCollection, {
              name: 'Ahmed Hussein',
              role: 'owner',
              email: PRIMARY_OWNER_EMAIL,
              avatarColor: 'bg-indigo-600',
              passcode: '8888',
              password: 'Ahmed271025'
            });
          }
        }
      } catch (err) {
        console.error('Profile maintenance failed:', err);
      }
    };
    runProfileMaintenance();

    // Strictly read-only realtime sync of user profiles to eliminate subscription feedback loop
    const unsubscribeProfiles = onSnapshot(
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

    // Real-time synchronization of IT Admin tab access grants
    const grantsCollection = collection(db, 'tab_access_grants');
    const unsubscribeGrants = onSnapshot(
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

    // Real-time synchronization of employee tab permissions matrix from IT Desk
    const permsCollection = collection(db, 'employee_tab_permissions');
    const unsubscribePerms = onSnapshot(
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

    // Cross-tab and immediate local synchronization event for tab access grants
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

    // Immediate local synchronization for employee tab permissions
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
  }, []);

  // Safe persistent cloud storage with no auto-purges on republish

  // Real-time back-office presence updates
  useEffect(() => {
    if (!isAuthenticated || !currentUser || !currentUser.id) return;

    const presenceRef = doc(db, 'online_presence', currentUser.id);

    const updatePresence = async (statusValue: 'online' | 'offline') => {
      try {
        await setDoc(presenceRef, {
          name: currentUser.name,
          role: currentUser.role,
          lastActive: new Date().toISOString(),
          currentActivity: statusValue === 'offline' ? 'Offline' : `Navigating: ${activeMainTab.toUpperCase().replace('_', ' ')}`,
          status: statusValue
        }, { merge: true });
      } catch (err) {
        console.error('Failed to update online presence:', err);
        handleFirestoreError(err, OperationType.WRITE, `online_presence/${currentUser.id}`);
      }
    };

    // Update immediately on mount / tab change
    updatePresence('online');

    // Run heartbeat every 20 seconds
    const interval = setInterval(() => {
      updatePresence('online');
    }, 20000);

    return () => {
      clearInterval(interval);
      // Mark as offline on unmount/tab leave/sign-out
      updatePresence('offline');
    };
  }, [isAuthenticated, currentUser, activeMainTab]);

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
    
    // Fallback if no matching historical step is permitted, reset to contracts if allowed, else schedules
    if (isTabAllowed('contracts')) {
      setActiveMainTab('contracts');
    } else {
      const allowed = ['contracts', 'schedules', 'logistics', 'accounting', 'it_desk'].filter(isTabAllowed);
      if (allowed.length > 0) {
        setActiveMainTab(allowed[0] as any);
      }
    }
  };

  useEffect(() => {
    if (!isTabAllowed(activeMainTab)) {
      if (currentUser.role === 'it') {
        setActiveMainTab('it_desk');
      } else if (currentUser.role === 'sales') {
        setActiveMainTab('sales_desk');
      } else if (currentUser.role === 'technician') {
        setActiveMainTab('schedules');
      } else if (currentUser.role === 'accountant') {
        setActiveMainTab('contracts');
      } else if (currentUser.role === 'manager') {
        setActiveMainTab('contracts');
      } else if (currentUser.role === 'owner') {
        setActiveMainTab('contracts');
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
        cleanedData.contractTerms = cleanContractTerms(cleanedData.contractTerms);
      }
      Object.keys(cleanedData).forEach(key => {
        if (cleanedData[key] === undefined) {
          cleanedData[key] = null;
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

      // Perform chunking if contractFile is large (>400 KB)
      const previousChunksCount = selectedClient?.contractChunksCount || 0;
      if (cleanedData.contractFile === 'chunked') {
        // Contract is already chunked and was not modified. Keep the existing chunks and metadata.
        cleanedData.contractChunksCount = previousChunksCount;
      } else if (cleanedData.contractFile && cleanedData.contractFile.length > 400000) {
        const fileStr = cleanedData.contractFile;
        const chunks: string[] = [];
        const CHUNK_SIZE = 400000;
        for (let i = 0; i < fileStr.length; i += CHUNK_SIZE) {
          chunks.push(fileStr.substring(i, i + CHUNK_SIZE));
        }
        
        // Save each chunk in contract_chunks subcollection
        for (let i = 0; i < chunks.length; i++) {
          const chunkRef = doc(db, 'clients', clientId, 'contract_chunks', `chunk_${i}`);
          await setDoc(chunkRef, {
            index: i,
            data: chunks[i],
            createdAt: new Date().toISOString()
          });
        }
        
        // Delete old extra chunks if any
        if (previousChunksCount > chunks.length) {
          for (let i = chunks.length; i < previousChunksCount; i++) {
            const chunkRef = doc(db, 'clients', clientId, 'contract_chunks', `chunk_${i}`);
            await deleteDoc(chunkRef);
          }
        }
        
        cleanedData.contractFile = "chunked";
        cleanedData.contractChunksCount = chunks.length;
      } else {
        // If contract file is not chunked, delete any old chunks that might have existed
        if (previousChunksCount > 0) {
          for (let i = 0; i < previousChunksCount; i++) {
            const chunkRef = doc(db, 'clients', clientId, 'contract_chunks', `chunk_${i}`);
            await deleteDoc(chunkRef);
          }
        }
        cleanedData.contractChunksCount = null;
      }

      if (selectedClient && selectedClient.id) {
        // Update existing client
        const clientRef = doc(db, 'clients', selectedClient.id);
        await updateDoc(clientRef, {
          ...cleanedData,
          createdAt: selectedClient.createdAt || new Date().toISOString(),
        } as any);
      } else {
        // Add new client
        // Generate a strictly unique 4-digit numeric passcode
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
          // Fallback: search sequentially
          for (let p = 1000; p <= 9999; p++) {
            const candidate = String(p);
            if (!existingPasscodes.has(candidate)) {
              generatedPasscode = candidate;
              break;
            }
          }
        }

        const clientRef = doc(db, 'clients', clientId);
        await setDoc(clientRef, {
          ...cleanedData,
          passcode: generatedPasscode,
          createdAt: new Date().toISOString(),
        });
      }
      setSelectedClient(null);
      setShowForm(false);
    } catch (err) {
      console.error('Error submitting form data:', err);
      alert('Failed to save client Details. Please verify connection and try again.');
      try {
        handleFirestoreError(err, selectedClient ? OperationType.UPDATE : OperationType.CREATE, 'clients');
      } catch (e) {}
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
      alert('Could not complete deletion request. Please check your internet connection.');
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
    setCurrentUser(profile);
    setIsAuthenticated(true);
    localStorage.setItem('wingi_current_user', JSON.stringify(profile));
    localStorage.setItem('wingi_authenticated', 'true');
  };

  const handleSignOut = () => {
    setIsAuthenticated(false);
    localStorage.removeItem('wingi_authenticated');
  };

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
            <ShieldAlert className="w-8 h-8 font-black animate-pulse" />
          </div>
          <div className="space-y-1.5">
            <h2 className={`text-2xl font-black tracking-tight ${theme === 'dark' ? 'text-white' : 'text-slate-900'} uppercase`}>{t('terminatedTitle')}</h2>
            <p className="text-[10px] text-rose-400 font-extrabold uppercase tracking-widest leading-none mt-1 font-mono">{t('terminatedSub')}</p>
          </div>
          
          <div className={`border p-5 rounded-2xl text-[11.5px] font-medium leading-relaxed text-left space-y-3 font-sans ${theme === 'dark' ? 'bg-slate-950 border-slate-850 text-slate-400' : 'bg-slate-50 border-slate-150 text-slate-600'}`}>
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
            <Bell className="w-7 h-7 sm:w-8 sm:h-8 font-black animate-bounce" />
            <span className="absolute top-2 right-2 w-3.5 h-3.5 rounded-full bg-indigo-500 border-2 border-slate-900 animate-ping"></span>
            <span className="absolute top-2 right-2 w-3.5 h-3.5 rounded-full bg-indigo-500 border-2 border-slate-900"></span>
          </div>
          <div className="space-y-1">
            <h2 className={`text-xl sm:text-2xl font-black tracking-tight ${theme === 'dark' ? 'text-white' : 'text-slate-900'} uppercase`}>{t('mandatoryTitle')}</h2>
            <p className="text-[10px] text-indigo-400 font-extrabold uppercase tracking-widest leading-none mt-1 font-mono font-black">{t('mandatorySub')}</p>
          </div>
          
          <div className={`border p-4 sm:p-5 rounded-2xl text-xs sm:text-[11.5px] font-medium leading-relaxed text-left space-y-2.5 font-sans ${theme === 'dark' ? 'bg-slate-950 border-slate-850 text-slate-400' : 'bg-slate-50 border-slate-150 text-slate-600'}`}>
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
                  if (typeof window !== 'undefined' && 'Notification' in window && typeof Notification !== 'undefined' && typeof Notification.requestPermission === 'function') {
                    await Notification.requestPermission();
                  }
                } catch (e) {
                  console.log('Notification request ignored or sandboxed:', e);
                }
                localStorage.setItem('wingi_notifications_accepted', 'true');
                setShowMandatoryPrompt(false);
              }}
              className="w-full py-3 sm:py-3.5 bg-indigo-600 hover:bg-indigo-550 text-white font-extrabold text-xs uppercase tracking-widest rounded-xl transition cursor-pointer text-center shadow-lg shadow-indigo-950/20 font-sans animate-pulse"
            >
              {t('mandatoryAccept')}
            </button>
            <button
              type="button"
              onClick={() => {
                setIsAppClosed(true);
              }}
              className={`w-full py-3 sm:py-3.5 ${theme === 'dark' ? 'bg-slate-800 hover:bg-slate-750 border-slate-750 text-slate-300' : 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-600'} hover:text-white font-extrabold text-xs uppercase tracking-widest rounded-xl transition cursor-pointer text-center font-sans border`}
            >
              {t('mandatoryClose')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (isAppInitializing || isNavigatingHome) {
    return <WingiLoader fullScreen />;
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
            <p className="text-[10px] text-indigo-450 font-extrabold uppercase tracking-widest leading-none mt-1">{t('adminGateway')}</p>
          </div>

          {urlActionStatus.loading ? (
            <div className="space-y-4 py-8 flex flex-col items-center justify-center text-slate-400 font-mono text-xs">
              <RefreshCw className="w-8 h-8 animate-spin text-indigo-400 mb-2" />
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
                    <span className="block text-[9px] text-slate-450 mt-2 font-medium leading-normal">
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
    );
  }

  if (isHomePage) {
    return (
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
    );
  }

  if (isClientPortal) {
    return (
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
    );
  }

  if (!isAuthenticated) {
    const listToProvide = userProfiles.length > 0 ? userProfiles : AVAILABLE_PROFILES;
    return (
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
    );
  }

  // Mandatory Access Control: If an employee's access has NOT been configured / granted by Owner or IT Manager:
  // The app is viewed empty with an informative screen to contact the IT Manager
  if (!isPrivileged && !hasOwnerOrITGrant) {
    return (
      <EmployeeAwaitingAccessView
        currentUser={currentUser}
        onSignOut={() => {
          localStorage.removeItem('wingi_authenticated');
          localStorage.removeItem('wingi_current_user');
          setIsAuthenticated(false);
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
    );
  }

  const handleManualSync = async () => {
    const isOfflineSetting = localStorage.getItem('wingi_setting_offline') === 'true';
    if (!navigator.onLine || isOfflineSetting) {
      showCustomAlert(
        language === 'ar' ? 'أنت غير متصل بالإنترنت' : 'You are currently offline',
        language === 'ar' 
          ? 'يرجى التحقق من اتصالك بالإنترنت قبل محاولة المزامنة اليدوية.' 
          : 'Please check your internet connection before manually synchronizing offline logs.'
      );
      return;
    }
    
    setIsSyncing(true);
    try {
      await syncQueuedData();

      // Force clear local caches
      localStorage.removeItem('wingi_cached_service_logs');
      localStorage.removeItem('wingi_cached_clients');
      localStorage.removeItem('wingi_cached_offdays');
      localStorage.removeItem('wingi_cached_billing_records');

      // Force fetch fresh data from cloud server for all collections
      const [clientsSnap, logsSnap, offDaysSnap, billingSnap] = await Promise.all([
        getDocs(collection(db, 'clients')),
        getDocs(collection(db, 'service_logs')),
        getDocs(collection(db, 'off_days')),
        getDocs(collection(db, 'billing_records'))
      ]);

      const clientData: Client[] = [];
      clientsSnap.forEach((docSnap) => {
        const data = docSnap.data() as Omit<Client, 'id'>;
        if (data.contractTerms) {
          data.contractTerms = cleanContractTerms(data.contractTerms);
        }
        clientData.push({ id: docSnap.id, ...data });
      });
      setClients(clientData);
      localStorage.setItem('wingi_cached_clients', JSON.stringify(clientData));

      const logData: ServiceLog[] = [];
      logsSnap.forEach((docSnap) => {
        logData.push({ id: docSnap.id, ...(docSnap.data() as Omit<ServiceLog, 'id'>) });
      });

      let mergedLogs: ServiceLog[] = [...logData];
      try {
        const existingBackup = localStorage.getItem('wingi_backup_service_logs');
        if (existingBackup) {
          const parsed = JSON.parse(existingBackup);
          if (Array.isArray(parsed)) {
            const fetchedIds = new Set(logData.map(l => l.id));
            mergedLogs = [...logData];
            parsed.forEach((b: ServiceLog) => {
              if (b && b.id && !fetchedIds.has(b.id)) {
                mergedLogs.push(b);
              }
            });
          }
        }
        localStorage.setItem('wingi_cached_service_logs', JSON.stringify(mergedLogs));
        localStorage.setItem('wingi_backup_service_logs', JSON.stringify(mergedLogs));
      } catch (e) {}

      setServiceLogs(mergedLogs);

      const offDayData: OffDay[] = [];
      offDaysSnap.forEach((docSnap) => {
        offDayData.push({ id: docSnap.id, ...(docSnap.data() as Omit<OffDay, 'id'>) });
      });
      setOffDays(offDayData);
      localStorage.setItem('wingi_cached_offdays', JSON.stringify(offDayData));

      const billingData: BillingRecord[] = [];
      billingSnap.forEach((docSnap) => {
        billingData.push({ id: docSnap.id, ...(docSnap.data() as Omit<BillingRecord, 'id'>) });
      });
      setBillingRecords(billingData);
      localStorage.setItem('wingi_cached_billing_records', JSON.stringify(billingData));

      window.dispatchEvent(new Event('wingi_force_refresh'));
    } catch (err) {
      console.error('Manual sync failed:', err);
    } finally {
      setTimeout(() => {
        setIsSyncing(false);
        updateQueuedCount();
      }, 600);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50/50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 font-sans antialiased transition-colors duration-200 flex flex-col items-center overflow-x-hidden w-full">
      {isQuotaExceeded && (
        <div id="wingi-quota-exceeded-banner" className="bg-gradient-to-r from-amber-500 to-orange-600 text-white px-6 py-3.5 shadow-md relative z-50 flex flex-col md:flex-row items-center justify-between gap-4 text-xs font-semibold">
          <div className="flex items-start md:items-center gap-3">
            <AlertCircle className="w-5 h-5 shrink-0 animate-bounce mt-0.5 md:mt-0" />
            <div>
              <span className="font-extrabold text-sm tracking-tight block md:inline-block">
                {language === 'ar' ? 'تجاوز حد الحصة لـ Firestore - وضع التجربة المحلي نشط' : 'Firestore Daily Free Quota Exceeded — Offline Local Sandbox Mode Active'}
              </span>
              <p className="text-[11px] text-amber-50 font-medium mt-0.5 max-w-4xl">
                {language === 'ar' 
                  ? 'تم تجاوز حد الاستخدام المجاني لـ Firestore اليوم. لقد قام تطبيق Wingi بتنشيط وضع التشغيل المحلي السلس والآمن لتتمكن من تصفح وتعديل وإضافة عملائك وفواتيرك وتقاريرك محلياً بالكامل!'
                  : 'The Google Firestore daily free quota has been fully utilized. Wingi has seamlessly activated its self-healing local database fallback so you can still browse, create, and manage clients, bills, logs, and expenses. All your changes are safely stored in your browser cache!'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 self-end md:self-center shrink-0">
            <button
              onClick={() => {
                localStorage.removeItem('wingi_quota_exceeded');
                localStorage.setItem('wingi_quota_exceeded', 'false');
                setIsQuotaExceeded(false);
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
      )}

      {/* Upper Navigation banner */}
      <header className="sticky top-0 z-40 bg-white/85 dark:bg-slate-950/85 backdrop-blur-md border-b border-slate-200 dark:border-slate-850 px-3 sm:px-6 py-4 w-full transition-colors">
        <div className="max-w-7xl mx-auto w-full flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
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
            className="flex items-center gap-3 group cursor-pointer no-underline select-none"
            title={language === 'ar' ? 'العودة للصفحة الرئيسية' : 'Return to Home Page'}
          >
            <div 
              className="p-1 px-1 bg-slate-950 dark:bg-indigo-950 text-white rounded-xl shadow-lg border border-slate-900 dark:border-indigo-900 flex items-center justify-center group-hover:scale-105 transition-transform"
              style={theme === 'dark' ? { backgroundColor: '#f7f7fc' } : undefined}
            >
              <WingiLogo size="sm" showTagline={false} isLink={false} />
            </div>
            <div>
              <h1 className="text-xl font-extrabold text-slate-900 dark:text-white tracking-tight flex items-center gap-2 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                Wingi Connect
                <span className="text-[9px] font-bold bg-cyan-50 dark:bg-cyan-950/40 text-cyan-700 dark:text-cyan-400 px-2 py-0.5 rounded-full uppercase tracking-wider border border-cyan-100 dark:border-cyan-900/40">
                  {language === 'ar' ? 'عمليات إدارة علاقات العملاء' : 'CRM Operations'}
                </span>
              </h1>
              <p className="text-[10px] text-slate-400 dark:text-slate-500 font-bold uppercase tracking-widest">
                {language === 'ar' ? 'نظام إدارة التدفق المهني وعلاقات العملاء' : 'Professional Flow & Client Relationship Manager'}
              </p>
            </div>
          </a>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={handleManualSync}
              disabled={isSyncing}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-[10px] font-black uppercase tracking-wider transition cursor-pointer shadow-sm ${isSyncing ? 'ring-2 ring-indigo-400 animate-pulse' : ''}`}
              title={language === 'ar' ? 'تحديث ومزامنة البيانات من قاعدة البيانات' : 'Refresh and sync data from database'}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-indigo-400' : ''}`} />
              <span>{language === 'ar' ? 'تحديث' : 'Refresh'}</span>
            </button>

            {isOnline ? (
              <div className="flex items-center gap-2">
                <span className="hidden md:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                  {language === 'ar' ? 'متصل بالشبكة' : 'Cloud Connected'}
                </span>
                {queuedCount > 0 && (
                  <button
                    onClick={handleManualSync}
                    disabled={isSyncing}
                    className="inline-flex items-center gap-1.5 px-3 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-full text-[10px] font-extrabold uppercase tracking-widest transition-all cursor-pointer animate-pulse shrink-0"
                    title={language === 'ar' ? 'انقر للمزامنة الفورية مع السحابة' : 'Click to sync offline records with cloud'}
                  >
                    {isSyncing ? (
                      <RefreshCw className="w-3 h-3 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    {language === 'ar' ? `${queuedCount} معلق` : `${queuedCount} Pending`}
                  </button>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <span className="hidden md:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-50 text-amber-700 border border-amber-250 animate-pulse">
                  <AlertCircle className="w-3.5 h-3.5" />
                  {language === 'ar' ? 'وضع غير متصل' : 'Offline Mode'}
                </span>
                {queuedCount > 0 && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-100 text-amber-800 rounded-full text-[9px] font-black uppercase tracking-wider">
                    {queuedCount} {language === 'ar' ? 'معلق' : 'Queued'}
                  </span>
                )}
              </div>
            )}

            {/* Active User Information Badge (Static - Quick Switch Removed) */}
            <div className="inline-flex items-center gap-2.5 px-3 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-250/60 dark:border-slate-800 rounded-xl text-slate-800 dark:text-white select-none shadow-sm text-left align-middle">
              {currentUser.photo ? (
                <img 
                  src={currentUser.photo} 
                  alt={currentUser.name} 
                  className="w-5.5 h-5.5 rounded-lg object-cover shrink-0 select-none border border-slate-200 dark:border-slate-750" 
                />
              ) : (
                <div className={`w-5.5 h-5.5 rounded-lg flex items-center justify-center font-black text-[9px] text-white shrink-0 ${currentUser.avatarColor}`}>
                  {currentUser.name.split(' ').map(n => n[0]).join('')}
                </div>
              )}
              <div>
                <span className="block text-[9px] font-extrabold text-slate-800 dark:text-slate-100 tracking-tight leading-none">{currentUser.name}</span>
                <span className="block text-[8px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest leading-none mt-1">{currentUser.role}</span>
              </div>
            </div>

            {/* Global Theme Segment Switcher */}
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-900 border border-slate-250/60 dark:border-slate-800 rounded-xl p-1 shrink-0 shadow-sm">
              <button
                type="button"
                onClick={() => setTheme('light')}
                className={`p-1 px-1.5 rounded-lg transition cursor-pointer flex items-center justify-center ${
                  theme === 'light'
                    ? 'bg-white text-amber-500 shadow-xs border border-slate-200'
                    : 'text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300'
                }`}
                title={language === 'ar' ? 'الوضع المضيء' : 'Light Mode'}
              >
                <Sun className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={`p-1 px-1.5 rounded-lg transition cursor-pointer flex items-center justify-center ${
                  theme === 'dark'
                    ? 'bg-slate-800 text-indigo-400 shadow-xs border border-slate-700'
                    : 'text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300'
                }`}
                title={language === 'ar' ? 'الوضع الداكن' : 'Dark Mode'}
              >
                <Moon className="w-3.5 h-3.5" />
              </button>
            </div>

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
              />
            </div>

            {/* Quick Messages Top Button with Live Notification Badge */}
            <button
              type="button"
              data-tour="emp-quick-chat"
              onClick={() => setIsFloatingChatOpen(prev => !prev)}
              className={`relative inline-flex items-center justify-center p-2 sm:p-2.5 rounded-xl cursor-pointer transition border shadow-xs ${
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
                  <span className="absolute -top-2.5 -right-3 min-w-4 h-4 px-1 rounded-full bg-rose-500 text-[8px] font-mono font-black text-white flex items-center justify-center border-2 border-white dark:border-slate-900 animate-pulse shadow-xs">
                    {unreadChatCount > 99 ? '99+' : unreadChatCount}
                  </span>
                )}
              </div>
            </button>

            {/* Direct Official Reports & UAE VAT Export Center Button */}
            {isTabAllowed('reports_vat_export') && (
              <button
                type="button"
                data-tour="emp-export-center-btn"
                onClick={() => {
                  setExportCenterInitialTab('clients');
                  setIsExportCenterOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-gradient-to-r from-emerald-600 via-teal-600 to-indigo-600 hover:from-emerald-700 hover:to-indigo-700 text-white rounded-xl text-[10px] font-black uppercase tracking-wider shadow-sm transition active:scale-95 cursor-pointer border border-emerald-400/40"
                title={language === 'ar' ? 'مركز تنزيل وتصدير التقارير والإقرارات الضريبية (PDF / Excel / ضريبة الإمارات)' : 'Official Reports & UAE VAT Export Center (PDF / Excel / FTA VAT201)'}
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{language === 'ar' ? 'تصدير التقارير والضريبة' : 'Reports & VAT Export'}</span>
                <span className="px-1.5 py-0.2 rounded bg-black/25 text-[8px] font-mono font-bold tracking-tight">VAT201</span>
              </button>
            )}

            {/* Direct Settings Shortcut Button */}
            <button
              data-tour="emp-settings-btn"
              onClick={() => setActiveMainTab('profile_settings')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 transition rounded-xl cursor-pointer text-[10px] font-bold uppercase tracking-wider shadow-sm border ${
                activeMainTab === 'profile_settings'
                  ? 'bg-emerald-50 font-black text-emerald-700 border-emerald-300'
                  : 'bg-white hover:bg-slate-100 border-slate-200 hover:border-slate-300 text-slate-650'
              }`}
              title={language === 'ar' ? 'تكوين الملف الشخصي وتجربة التطبيق' : 'Configure Profile & Application Experience'}
            >
              <Settings className={`w-3.5 h-3.5 text-slate-500 ${activeMainTab === 'profile_settings' ? 'text-emerald-600 animate-spin' : ''}`} style={{ animationDuration: '6s' }} />
              <span className="hidden sm:inline" style={theme === 'dark' ? { color: '#62748e', fontWeight: 'bold' } : undefined}>
                {language === 'ar' ? 'الإعدادات' : 'Settings'}
              </span>
            </button>

            {/* Direct Sign Out Button */}
            <button
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 border border-slate-200 hover:border-slate-300 text-slate-600 transition rounded-xl cursor-pointer text-[10px] font-bold uppercase tracking-wider shadow-sm"
              title={language === 'ar' ? 'تسجيل الخروج' : 'Sign Out of Portal'}
            >
              <LogOut className="w-3.5 h-3.5 text-slate-500" />
              <span className="hidden sm:inline">{language === 'ar' ? 'تسجيل الخروج' : 'Sign Out'}</span>
            </button>

            {!showForm && activeMainTab === 'contracts' && (currentUser.role === 'owner' || currentUser.role === 'manager' || currentUser.role === 'sales') && (
              <button
                id="add-new-client-trigger"
                data-tour="emp-add-client"
                onClick={handleAddNewClick}
                className="inline-flex items-center gap-1.5 px-4.5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-bold uppercase tracking-widest rounded-xl shadow-md transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {language === 'ar' ? 'تسجيل عميل جديد' : 'Register Client'}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Employee Workspace Layout */}
      <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 py-6 space-y-6 flex flex-col items-center">
        <div className="w-full space-y-6">
        {/* Top-Left Three-Dots Operations Dashboard Navigation Bar */}
        <div ref={opsTabsBarRef} data-tour="emp-nav-tabs" className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-3.5 shadow-sm no-print scroll-mt-6">
          <div className="flex items-center gap-3">
            {/* Three Dots Dropdown Menu Button */}
            <div className="relative inline-block text-left">
              <button
                type="button"
                onClick={() => setIsOpsNavOpen(!isOpsNavOpen)}
                className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white dark:bg-indigo-600 dark:hover:bg-indigo-500 rounded-2xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center gap-2.5 border border-slate-700 shadow-md active:scale-95"
                title={language === 'ar' ? 'قائمة لوحة عمليات الموظفين (ثلاث نقاط)' : 'Employee Operations Hub Tabs Menu (Three Dots)'}
              >
                <MoreVertical className="w-4 h-4 text-amber-300 animate-pulse" />
                <span className="font-extrabold">{language === 'ar' ? 'لوحة العمليات' : 'Operations Hub'}</span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isOpsNavOpen ? 'rotate-180' : ''}`} />
              </button>

              {/* Popover List Dropdown */}
              {isOpsNavOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40 bg-black/20 backdrop-blur-[1px]"
                    onClick={() => setIsOpsNavOpen(false)}
                  />
                  <div className={`absolute ${language === 'ar' ? 'right-0 text-right' : 'left-0 text-left'} mt-2 w-80 sm:w-96 max-w-[calc(100vw-1.5rem)] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl z-50 p-4 space-y-4 animate-fade-in`}>
                    <div className="px-1 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="w-2.5 h-2.5 rounded-full bg-indigo-600 animate-pulse"></div>
                        <h3 className="text-xs font-black uppercase tracking-widest text-slate-800 dark:text-slate-200 font-mono">
                          {language === 'ar' ? 'لوحة التحكم والعمليات' : 'Employee Operations Hub'}
                        </h3>
                      </div>
                      <span className="bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 text-[9px] font-mono font-black px-2 py-0.5 rounded-full border border-indigo-200 dark:border-indigo-800">
                        List Menu
                      </span>
                    </div>

                    <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1 scrollbar-thin">
                      {/* Category 1: Operations & Compliance */}
                      {['contracts', 'client_cards', 'schedules', 'route_schedule_ops', 'trip', 'photo_audit', 'archive'].some(t => isTabAllowed(t as any)) && (
                        <div className="space-y-2">
                          <span className="text-[10px] font-black uppercase tracking-widest text-slate-450 dark:text-slate-400 block font-mono px-1">
                            {language === 'ar' ? 'العمليات والامتثال' : 'Operations & Compliance'}
                          </span>
                          <div className="flex flex-col gap-1.5">
                            {isTabAllowed('route_schedule_ops') && (
                              <button
                                onClick={() => { setActiveMainTab('route_schedule_ops'); setIsOpsNavOpen(false); }}
                                className={`w-full px-3.5 py-2.5 rounded-2xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between border ${
                                  activeMainTab === 'route_schedule_ops'
                                    ? 'bg-indigo-600 text-white border-indigo-500 shadow-md'
                                    : 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800/60 hover:bg-amber-100/70 text-amber-900 dark:text-amber-200'
                                }`}
                              >
                                <span className="flex items-center gap-2 truncate">
                                  <Route className={`w-4 h-4 shrink-0 ${activeMainTab === 'route_schedule_ops' ? 'text-amber-300' : 'text-amber-600 dark:text-amber-400'}`} />
                                  <span className="truncate">{language === 'ar' ? 'ترتيب المسارات والجدولة' : 'Route & Schedule Ops'}</span>
                                </span>
                                <span className="text-[8px] px-1.5 py-0.5 rounded-md font-black uppercase tracking-wider bg-amber-400 text-slate-950 font-mono shrink-0">
                                  NEW
                                </span>
                              </button>
                            )}
                            {isTabAllowed('contracts') && (
                              <button
                                onClick={() => { setActiveMainTab('contracts'); setIsOpsNavOpen(false); }}
                                className={`w-full px-3.5 py-2.5 rounded-2xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between border ${
                                  activeMainTab === 'contracts'
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
                                    : 'bg-slate-50/50 dark:bg-slate-950/40 border-slate-150 dark:border-slate-800 hover:bg-slate-100 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                <span className="flex items-center gap-2 truncate">
                                  <ClipboardList className={`w-4 h-4 shrink-0 ${activeMainTab === 'contracts' ? 'text-amber-300' : 'text-indigo-600 dark:text-indigo-400'}`} />
                                  <span className="truncate">{language === 'ar' ? 'مكتب العقود' : 'Contracts Desk'}</span>
                                </span>
                                {getActiveTabGrant('contracts') && isPrivileged && formatGrantRemaining(getActiveTabGrant('contracts')!) ? (
                                  <span className="text-[8px] px-1.5 py-0.5 rounded-md font-black uppercase tracking-wider bg-amber-400 text-slate-950 font-mono shrink-0 shadow-xs flex items-center gap-1 border border-amber-500 animate-pulse">
                                    <Key className="w-2.5 h-2.5" />
                                    {formatGrantRemaining(getActiveTabGrant('contracts')!)}
                                  </span>
                                ) : (
                                  <span className="text-[8px] px-1.5 py-0.5 rounded-md font-bold font-mono border bg-slate-100 dark:bg-slate-800 border-slate-200 text-slate-500 shrink-0">
                                    SLA
                                  </span>
                                )}
                              </button>
                            )}
                            {isTabAllowed('client_cards') && (
                              <button
                                onClick={() => { setActiveMainTab('client_cards'); setIsOpsNavOpen(false); }}
                                className={`w-full px-3.5 py-2.5 rounded-2xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between border ${
                                  activeMainTab === 'client_cards'
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
                                    : 'bg-indigo-50/50 dark:bg-indigo-950/40 border-indigo-150 dark:border-indigo-800 hover:bg-indigo-100/70 text-indigo-900 dark:text-indigo-200'
                                }`}
                              >
                                <span className="flex items-center gap-2 truncate">
                                  <Key className={`w-4 h-4 shrink-0 ${activeMainTab === 'client_cards' ? 'text-amber-300' : 'text-indigo-600 dark:text-indigo-400'}`} />
                                  <span className="truncate">{language === 'ar' ? 'بطاقات العملاء' : 'Client Cards'}</span>
                                </span>
                                <span className="text-[8px] px-1.5 py-0.5 rounded-md font-bold font-mono border bg-amber-400 text-slate-950 border-amber-500 shrink-0">
                                  A7
                                </span>
                              </button>
                            )}
                            {isTabAllowed('schedules') && (
                              <button
                                onClick={() => { setActiveMainTab('schedules'); setIsOpsNavOpen(false); }}
                                className={`w-full px-3.5 py-2.5 rounded-2xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between border ${
                                  activeMainTab === 'schedules'
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
                                    : 'bg-slate-50/50 dark:bg-slate-950/40 border-slate-150 dark:border-slate-800 hover:bg-slate-100 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                <span className="flex items-center gap-2 truncate">
                                  <CalendarIcon className={`w-4 h-4 shrink-0 ${activeMainTab === 'schedules' ? 'text-amber-300' : 'text-indigo-600 dark:text-indigo-400'}`} />
                                  <span className="truncate">{language === 'ar' ? 'الجدولة الزمنية' : 'Schedules Window'}</span>
                                </span>
                                <span className="text-[8px] px-1.5 py-0.5 rounded-md font-bold font-mono border bg-slate-100 dark:bg-slate-800 border-slate-200 text-slate-500 shrink-0">
                                  Live
                                </span>
                              </button>
                            )}
                            {isTabAllowed('trip') && (
                              <button
                                onClick={() => { setActiveMainTab('trip'); setIsOpsNavOpen(false); }}
                                className={`w-full px-3.5 py-2.5 rounded-2xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between border ${
                                  activeMainTab === 'trip'
                                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-md'
                                    : 'bg-emerald-50/40 dark:bg-emerald-950/40 border-emerald-150 dark:border-emerald-900/50 hover:bg-emerald-100 text-emerald-800 dark:text-emerald-300'
                                }`}
                              >
                                <span className="flex items-center gap-2 truncate">
                                  <Navigation className={`w-4 h-4 shrink-0 ${activeMainTab === 'trip' ? 'text-amber-300 animate-pulse' : 'text-emerald-600 dark:text-emerald-400'}`} />
                                  <span className="truncate">{language === 'ar' ? 'رحلة العمليات' : 'TRIP GPS'}</span>
                                </span>
                                <span className="text-[8px] px-1.5 py-0.5 rounded-md font-black uppercase tracking-wider bg-emerald-100 dark:bg-emerald-950 border border-emerald-200 text-emerald-800 dark:text-emerald-400 font-mono shrink-0">
                                  GPS
                                </span>
                              </button>
                            )}
                            {isTabAllowed('photo_audit') && (
                              <button
                                onClick={() => { setActiveMainTab('photo_audit'); setIsOpsNavOpen(false); }}
                                className={`w-full px-3.5 py-2.5 rounded-2xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between border ${
                                  activeMainTab === 'photo_audit'
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
                                    : 'bg-slate-50/50 dark:bg-slate-950/40 border-slate-150 dark:border-slate-800 hover:bg-slate-100 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                <span className="flex items-center gap-2 truncate">
                                  <Camera className={`w-4 h-4 shrink-0 ${activeMainTab === 'photo_audit' ? 'text-amber-300' : 'text-indigo-600 dark:text-indigo-400'}`} />
                                  <span className="truncate">{language === 'ar' ? 'تدقيق صور GPS' : 'GPS Photo Audit'}</span>
                                </span>
                                <span className="text-[8px] px-1.5 py-0.5 rounded-md font-black uppercase tracking-wider border font-mono bg-indigo-50 dark:bg-indigo-950/30 border-indigo-150 text-indigo-700 dark:text-indigo-400 shrink-0">
                                  NEW
                                </span>
                              </button>
                            )}
                            {isTabAllowed('archive') && (
                              <button
                                onClick={() => { setActiveMainTab('archive'); setIsOpsNavOpen(false); }}
                                className={`w-full px-3.5 py-2.5 rounded-2xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between border ${
                                  activeMainTab === 'archive'
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
                                    : 'bg-slate-50/50 dark:bg-slate-950/40 border-slate-150 dark:border-slate-800 hover:bg-slate-100 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                <span className="flex items-center gap-2 truncate">
                                  <History className={`w-4 h-4 shrink-0 ${activeMainTab === 'archive' ? 'text-amber-300' : 'text-indigo-600 dark:text-indigo-400'}`} />
                                  <span className="truncate">{language === 'ar' ? 'أرشيف الامتثال' : 'Compliance Archive'}</span>
                                </span>
                                <span className="text-[8px] px-1.5 py-0.5 rounded-md font-bold font-mono border bg-slate-100 dark:bg-slate-800 border-slate-200 text-slate-500 shrink-0">
                                  Cert
                                </span>
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Category 2: Business & Resources */}
                      {['accounting', 'income_split', 'owner_payment_schedule', 'expenses', 'logistics', 'sales_desk', 'templates', 'reports_vat_export'].some(t => isTabAllowed(t as any)) && (
                        <div className="space-y-2">
                          <span className="text-[10px] font-black uppercase tracking-widest text-slate-450 dark:text-slate-400 block font-mono px-1">
                            {language === 'ar' ? 'الأعمال والموارد' : 'Business & Resources'}
                          </span>
                          <div className="flex flex-col gap-1.5">
                            {isTabAllowed('owner_payment_schedule') && (
                              <button
                                onClick={() => { setActiveMainTab('owner_payment_schedule'); setIsOpsNavOpen(false); }}
                                className={`w-full px-3.5 py-2.5 rounded-2xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between border ${
                                  activeMainTab === 'owner_payment_schedule'
                                    ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-md'
                                    : 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-250 dark:border-amber-900/60 hover:bg-amber-100/70 text-amber-950 dark:text-amber-200'
                                }`}
                              >
                                <span className="flex items-center gap-2 truncate">
                                  <Crown className={`w-4 h-4 shrink-0 ${activeMainTab === 'owner_payment_schedule' ? 'text-slate-950' : 'text-amber-600 dark:text-amber-400'}`} />
                                  <span className="truncate">{language === 'ar' ? 'جدولة دفعات العملاء (للمالك)' : 'Owner Payment Schedule Desk'}</span>
                                </span>
                                <span className="text-[8px] px-1.5 py-0.5 rounded-md font-black uppercase tracking-wider bg-amber-400 text-slate-950 font-mono shrink-0 border border-amber-500">
                                  OWNER
                                </span>
                              </button>
                            )}
                            {isTabAllowed('sales_desk') && (
                              <button
                                onClick={() => { setActiveMainTab('sales_desk'); setIsOpsNavOpen(false); }}
                                className={`w-full px-3.5 py-2.5 rounded-2xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between border ${
                                  activeMainTab === 'sales_desk'
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
                                    : 'bg-slate-50/50 dark:bg-slate-950/40 border-slate-150 dark:border-slate-800 hover:bg-slate-100 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                <span className="flex items-center gap-2 truncate">
                                  <TrendingUp className={`w-4 h-4 shrink-0 ${activeMainTab === 'sales_desk' ? 'text-amber-300' : 'text-indigo-600 dark:text-indigo-400'}`} />
                                  <span className="truncate">{language === 'ar' ? 'المبيعات والعملاء' : 'Sales Suite'}</span>
                                </span>
                                <span className="text-[8px] px-1.5 py-0.5 rounded-md font-bold font-mono border bg-slate-100 dark:bg-slate-800 border-slate-200 text-slate-500 shrink-0">
                                  SALES
                                </span>
                              </button>
                            )}
                            {isTabAllowed('accounting') && (
                              <button
                                onClick={() => { setActiveMainTab('accounting'); setIsOpsNavOpen(false); }}
                                className={`w-full px-3.5 py-2.5 rounded-2xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between border ${
                                  activeMainTab === 'accounting'
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
                                    : 'bg-slate-50/50 dark:bg-slate-950/40 border-slate-150 dark:border-slate-800 hover:bg-slate-100 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                <span className="flex items-center gap-2 truncate">
                                  <CreditCard className={`w-4 h-4 shrink-0 ${activeMainTab === 'accounting' ? 'text-amber-300' : 'text-emerald-600 dark:text-emerald-400'}`} />
                                  <span className="truncate">{language === 'ar' ? 'الحسابات والفواتير' : 'Accounting Desk'}</span>
                                </span>
                                {getActiveTabGrant('accounting') && isPrivileged && formatGrantRemaining(getActiveTabGrant('accounting')!) ? (
                                  <span className="text-[8px] px-1.5 py-0.5 rounded-md font-black uppercase tracking-wider bg-amber-400 text-slate-950 font-mono shrink-0 shadow-xs flex items-center gap-1 border border-amber-500 animate-pulse">
                                    <Key className="w-2.5 h-2.5" />
                                    {formatGrantRemaining(getActiveTabGrant('accounting')!)}
                                  </span>
                                ) : (
                                  <span className="text-[8px] px-1.5 py-0.5 rounded-md font-bold font-mono border bg-slate-100 dark:bg-slate-800 border-slate-200 text-slate-500 shrink-0">
                                    AED
                                  </span>
                                )}
                              </button>
                            )}
                            {isTabAllowed('income_split') && (
                              <button
                                onClick={() => { setActiveMainTab('income_split'); setIsOpsNavOpen(false); }}
                                className={`w-full px-3.5 py-2.5 rounded-2xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between border ${
                                  activeMainTab === 'income_split'
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
                                    : 'bg-slate-50/50 dark:bg-slate-950/40 border-slate-150 dark:border-slate-800 hover:bg-slate-100 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                <span className="flex items-center gap-2 truncate">
                                  <Split className={`w-4 h-4 shrink-0 ${activeMainTab === 'income_split' ? 'text-amber-300' : 'text-indigo-600 dark:text-indigo-400'}`} />
                                  <span className="truncate">{language === 'ar' ? 'تقسيم الدخل والمصروفات' : 'Income Split & Bills'}</span>
                                </span>
                                {getActiveTabGrant('income_split') && isPrivileged && formatGrantRemaining(getActiveTabGrant('income_split')!) ? (
                                  <span className="text-[8px] px-1.5 py-0.5 rounded-md font-black uppercase tracking-wider bg-amber-400 text-slate-950 font-mono shrink-0 shadow-xs flex items-center gap-1 border border-amber-500 animate-pulse">
                                    <Key className="w-2.5 h-2.5" />
                                    {formatGrantRemaining(getActiveTabGrant('income_split')!)}
                                  </span>
                                ) : (
                                  <span className="text-[8px] px-1.5 py-0.5 rounded-md font-bold font-mono border bg-slate-100 dark:bg-slate-800 border-slate-200 text-slate-500 shrink-0">
                                    SPLIT
                                  </span>
                                )}
                              </button>
                            )}
                            {isTabAllowed('templates') && (
                              <button
                                onClick={() => { setActiveMainTab('templates'); setIsOpsNavOpen(false); }}
                                className={`w-full px-3.5 py-2.5 rounded-2xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between border ${
                                  activeMainTab === 'templates'
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
                                    : 'bg-slate-50/50 dark:bg-slate-950/40 border-slate-150 dark:border-slate-800 hover:bg-slate-100 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                <span className="flex items-center gap-2 truncate">
                                  <Sparkles className={`w-4 h-4 shrink-0 ${activeMainTab === 'templates' ? 'text-amber-300' : 'text-indigo-600 dark:text-indigo-400'}`} />
                                  <span className="truncate">{language === 'ar' ? 'أستوديو القوالب' : 'Template Studio'}</span>
                                </span>
                                <span className="text-[8px] px-1.5 py-0.5 rounded-md font-bold font-mono border bg-slate-100 dark:bg-slate-800 border-slate-200 text-slate-500 shrink-0">
                                  AI
                                </span>
                              </button>
                            )}
                            {isTabAllowed('expenses') && (
                              <button
                                onClick={() => { setActiveMainTab('expenses'); setIsOpsNavOpen(false); }}
                                className={`w-full px-3.5 py-2.5 rounded-2xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between border ${
                                  activeMainTab === 'expenses'
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
                                    : 'bg-slate-50/50 dark:bg-slate-950/40 border-slate-150 dark:border-slate-800 hover:bg-slate-100 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                <span className="flex items-center gap-2 truncate">
                                  <ShoppingCart className={`w-4 h-4 shrink-0 ${activeMainTab === 'expenses' ? 'text-amber-300' : 'text-emerald-600 dark:text-emerald-400'}`} />
                                  <span className="truncate">{language === 'ar' ? 'المشتريات والمستودع' : 'Stock & Expenses'}</span>
                                </span>
                                {getActiveTabGrant('expenses') && isPrivileged && formatGrantRemaining(getActiveTabGrant('expenses')!) ? (
                                  <span className="text-[8px] px-1.5 py-0.5 rounded-md font-black uppercase tracking-wider bg-amber-400 text-slate-950 font-mono shrink-0 shadow-xs flex items-center gap-1 border border-amber-500 animate-pulse">
                                    <Key className="w-2.5 h-2.5" />
                                    {formatGrantRemaining(getActiveTabGrant('expenses')!)}
                                  </span>
                                ) : (
                                  <span className="text-[8px] px-1.5 py-0.5 rounded-md font-bold font-mono border bg-slate-100 dark:bg-slate-800 border-slate-200 text-slate-500 shrink-0">
                                    INV
                                  </span>
                                )}
                              </button>
                            )}
                            {isTabAllowed('logistics') && (
                              <button
                                onClick={() => { setActiveMainTab('logistics'); setIsOpsNavOpen(false); }}
                                className={`w-full px-3.5 py-2.5 rounded-2xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between border ${
                                  activeMainTab === 'logistics'
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
                                    : 'bg-slate-50/50 dark:bg-slate-950/40 border-slate-150 dark:border-slate-800 hover:bg-slate-100 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                <span className="flex items-center gap-2 truncate">
                                  <Layers className={`w-4 h-4 shrink-0 ${activeMainTab === 'logistics' ? 'text-amber-300' : 'text-emerald-600 dark:text-emerald-400'}`} />
                                  <span className="truncate">{language === 'ar' ? 'اللوجستيات والأسطول' : 'Logistics'}</span>
                                </span>
                                <span className="text-[8px] px-1.5 py-0.5 rounded-md font-bold font-mono border bg-slate-100 dark:bg-slate-800 border-slate-200 text-slate-500 shrink-0">
                                  Fleet
                                </span>
                              </button>
                            )}
                            {/* Official Export & UAE VAT Filing Center */}
                            {isTabAllowed('reports_vat_export') && (
                              <button
                                onClick={() => { setExportCenterInitialTab('clients'); setIsExportCenterOpen(true); setIsOpsNavOpen(false); }}
                                className="w-full px-3.5 py-2.5 rounded-2xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between border bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border-emerald-500/30 shadow-xs"
                              >
                                <span className="flex items-center gap-2 truncate">
                                  <Download className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                  <span className="truncate">{language === 'ar' ? 'مركز تصدير التقارير والضريبة' : 'Reports & VAT Export Center'}</span>
                                </span>
                                <span className="text-[8px] px-1.5 py-0.5 rounded-md font-black uppercase tracking-wider bg-emerald-600 text-white font-mono shrink-0">
                                  FTA
                                </span>
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Category 3: Channels & Administration */}
                      {['whatsapp', 'profile_settings', 'it_desk'].some(t => isTabAllowed(t as any)) && (
                        <div className="space-y-2">
                          <span className="text-[10px] font-black uppercase tracking-widest text-slate-450 dark:text-slate-400 block font-mono px-1">
                            {language === 'ar' ? 'القنوات والإدارة' : 'Channels & Administration'}
                          </span>
                          <div className="flex flex-col gap-1.5">
                            {isTabAllowed('whatsapp') && (
                              <button
                                onClick={() => { setActiveMainTab('whatsapp'); setIsOpsNavOpen(false); }}
                                className={`w-full px-3.5 py-2.5 rounded-2xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between border ${
                                  activeMainTab === 'whatsapp'
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
                                    : 'bg-slate-50/50 dark:bg-slate-950/40 border-slate-150 dark:border-slate-800 hover:bg-slate-100 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                <span className="flex items-center gap-2 truncate">
                                  <MessageSquare className={`w-4 h-4 shrink-0 ${activeMainTab === 'whatsapp' ? 'text-amber-300' : 'text-purple-600 dark:text-purple-400'}`} />
                                  <span className="truncate">{language === 'ar' ? 'مركز الواتساب' : 'WhatsApp Desk'}</span>
                                </span>
                                <span className="text-[8px] px-1.5 py-0.5 rounded-md font-black uppercase tracking-wider border font-mono bg-purple-50 dark:bg-purple-950/30 border-purple-150 text-purple-700 dark:text-purple-400 shrink-0">
                                  SMS
                                </span>
                              </button>
                            )}
                            {isTabAllowed('profile_settings') && (
                              <button
                                onClick={() => { setActiveMainTab('profile_settings'); setIsOpsNavOpen(false); }}
                                className={`w-full px-3.5 py-2.5 rounded-2xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between border ${
                                  activeMainTab === 'profile_settings'
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
                                    : 'bg-slate-50/50 dark:bg-slate-950/40 border-slate-150 dark:border-slate-800 hover:bg-slate-100 text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                <span className="flex items-center gap-2 truncate">
                                  <User className={`w-4 h-4 shrink-0 ${activeMainTab === 'profile_settings' ? 'text-amber-300' : 'text-purple-600 dark:text-purple-400'}`} />
                                  <span className="truncate">{language === 'ar' ? 'الملف الشخصي' : 'Profile & Settings'}</span>
                                </span>
                                <span className="text-[8px] px-1.5 py-0.5 rounded-md font-bold font-mono border bg-slate-100 dark:bg-slate-800 border-slate-200 text-slate-500 shrink-0">
                                  User
                                </span>
                              </button>
                            )}
                            {isTabAllowed('it_desk') && (
                              <button
                                onClick={() => { setActiveMainTab('it_desk'); setIsOpsNavOpen(false); }}
                                className={`w-full px-3.5 py-2.5 rounded-2xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between border ${
                                  activeMainTab === 'it_desk'
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
                                    : 'bg-indigo-50/30 dark:bg-indigo-950/40 border-indigo-150 dark:border-indigo-900/50 hover:bg-indigo-100 text-indigo-750 dark:text-indigo-300'
                                }`}
                              >
                                <span className="flex items-center gap-2 truncate">
                                  <Shield className={`w-4 h-4 shrink-0 ${activeMainTab === 'it_desk' ? 'text-amber-300' : 'text-indigo-600 dark:text-indigo-400'}`} />
                                  <span className="truncate">{language === 'ar' ? 'إدارة تقنية المعلومات' : 'IT Admin Desk'}</span>
                                </span>
                                <span className="text-[8px] px-1.5 py-0.5 rounded-md font-black uppercase tracking-wider border font-mono bg-indigo-100 dark:bg-indigo-950/80 border-indigo-200 text-indigo-700 dark:text-indigo-400 shrink-0">
                                  IT
                                </span>
                              </button>
                            )}
                            {isTabAllowed('layout_studio') && (
                              <button
                                onClick={() => { setActiveMainTab('layout_studio'); setIsOpsNavOpen(false); }}
                                className={`w-full px-3.5 py-2.5 rounded-2xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between border ${
                                  activeMainTab === 'layout_studio'
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
                                    : 'bg-purple-50/40 dark:bg-purple-950/30 border-purple-200 dark:border-purple-900/50 hover:bg-purple-100 text-purple-900 dark:text-purple-200'
                                }`}
                              >
                                <span className="flex items-center gap-2 truncate">
                                  <Palette className={`w-4 h-4 shrink-0 ${activeMainTab === 'layout_studio' ? 'text-amber-300' : 'text-purple-600 dark:text-purple-400'}`} />
                                  <span className="truncate">{language === 'ar' ? 'محرر وتنسيق الواجهة' : 'Layout & Design Studio'}</span>
                                </span>
                                <span className="text-[8px] px-1.5 py-0.5 rounded-md font-black uppercase tracking-wider border font-mono bg-purple-200 dark:bg-purple-900 text-purple-800 dark:text-purple-200 shrink-0">
                                  EDITOR
                                </span>
                              </button>
                            )}
                            {(isTabAllowed('team_chat') || isTabAllowed('messages')) && (
                              <button
                                onClick={() => { setActiveMainTab('messages'); setIsOpsNavOpen(false); }}
                                className={`w-full px-3.5 py-2.5 rounded-2xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between border ${
                                  activeMainTab === 'team_chat' || activeMainTab === 'messages'
                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
                                    : 'bg-indigo-50/40 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-900/50 hover:bg-indigo-100 text-indigo-900 dark:text-indigo-200'
                                }`}
                              >
                                <span className="flex items-center gap-2 truncate">
                                  <MessageSquare className={`w-4 h-4 shrink-0 ${activeMainTab === 'team_chat' || activeMainTab === 'messages' ? 'text-amber-300' : 'text-indigo-600 dark:text-indigo-400'}`} />
                                  <span className="truncate">{language === 'ar' ? 'الرسائل' : 'Messages'}</span>
                                </span>
                                {unreadChatCount > 0 ? (
                                  <span className="text-[8px] px-1.5 py-0.5 rounded-md font-black uppercase tracking-wider bg-rose-500 text-white font-mono shrink-0 animate-pulse">
                                    {unreadChatCount} {language === 'ar' ? 'جديد' : 'NEW'}
                                  </span>
                                ) : (
                                  <span className="text-[8px] px-1.5 py-0.5 rounded-md font-black uppercase tracking-wider border font-mono bg-indigo-200 dark:bg-indigo-900 text-indigo-800 dark:text-indigo-200 shrink-0">
                                    CHAT
                                  </span>
                                )}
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

            {/* Active View Indicator Badge */}
            <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 px-3.5 py-2 rounded-2xl text-xs font-black text-slate-800 dark:text-slate-100 shadow-2xs">
              <span className="text-[9px] text-slate-400 font-mono uppercase tracking-widest">{language === 'ar' ? 'الوحدة النشطة:' : 'Active Module:'}</span>
              {activeMainTab === 'route_schedule_ops' && <span className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400"><Route className="w-4 h-4 text-amber-500"/> {language === 'ar' ? 'ترتيب المسارات والجدولة' : 'Route & Schedule Operations'}</span>}
              {activeMainTab === 'contracts' && <span className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400"><ClipboardList className="w-4 h-4 text-indigo-500"/> {language === 'ar' ? 'مكتب العقود (SLA)' : 'Contracts Desk'}</span>}
              {activeMainTab === 'client_cards' && <span className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400"><Key className="w-4 h-4 text-amber-500"/> {language === 'ar' ? 'بطاقات العملاء (A7)' : 'Client Cards Desk'}</span>}
              {activeMainTab === 'schedules' && <span className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400"><CalendarIcon className="w-4 h-4 text-indigo-500"/> {language === 'ar' ? 'الجدولة الزمنية' : 'Schedules Window'}</span>}
              {activeMainTab === 'trip' && <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400"><Navigation className="w-4 h-4 text-emerald-500 animate-pulse"/> {language === 'ar' ? 'رحلة العمليات GPS' : 'TRIP GPS'}</span>}
              {activeMainTab === 'photo_audit' && <span className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400"><Camera className="w-4 h-4 text-indigo-500"/> {language === 'ar' ? 'تدقيق صور GPS' : 'GPS Photo Audit'}</span>}
              {activeMainTab === 'archive' && <span className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400"><History className="w-4 h-4 text-indigo-500"/> {language === 'ar' ? 'أرشيف الامتثال' : 'Compliance Archive'}</span>}
              {activeMainTab === 'sales_desk' && <span className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400"><TrendingUp className="w-4 h-4 text-indigo-500"/> {language === 'ar' ? 'المبيعات والعملاء' : 'Sales Suite'}</span>}
              {activeMainTab === 'accounting' && <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400"><CreditCard className="w-4 h-4 text-emerald-500"/> {language === 'ar' ? 'الحسابات والفواتير' : 'Accounting Desk'}</span>}
              {activeMainTab === 'income_split' && <span className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400"><Split className="w-4 h-4 text-indigo-500"/> {language === 'ar' ? 'تقسيم الدخل والمصروفات' : 'Income Split & Bills'}</span>}
              {activeMainTab === 'owner_payment_schedule' && <span className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-extrabold"><Crown className="w-4 h-4 text-amber-500"/> {language === 'ar' ? 'جدولة دفعات العملاء (خاص بالمالك)' : 'Owner Payment Schedule Desk'}</span>}
              {activeMainTab === 'templates' && <span className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400"><Sparkles className="w-4 h-4 text-indigo-500"/> {language === 'ar' ? 'أستوديو القوالب' : 'Template Studio'}</span>}
              {activeMainTab === 'expenses' && <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400"><ShoppingCart className="w-4 h-4 text-emerald-500"/> {language === 'ar' ? 'المشتريات والمستودع' : 'Stock & Expenses'}</span>}
              {activeMainTab === 'logistics' && <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400"><Layers className="w-4 h-4 text-emerald-500"/> {language === 'ar' ? 'اللوجستيات والأسطول' : 'Logistics'}</span>}
              {activeMainTab === 'whatsapp' && <span className="flex items-center gap-1.5 text-purple-600 dark:text-purple-400"><MessageSquare className="w-4 h-4 text-purple-500"/> {language === 'ar' ? 'مركز الواتساب' : 'WhatsApp Desk'}</span>}
              {(activeMainTab === 'team_chat' || activeMainTab === 'messages') && <span className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400 font-extrabold"><MessageSquare className="w-4 h-4 text-indigo-500 animate-pulse"/> {language === 'ar' ? 'الرسائل' : 'Messages'}</span>}
              {activeMainTab === 'profile_settings' && <span className="flex items-center gap-1.5 text-purple-600 dark:text-purple-400"><User className="w-4 h-4 text-purple-500"/> {language === 'ar' ? 'الملف الشخصي' : 'Profile & Settings'}</span>}
              {activeMainTab === 'it_desk' && <span className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400"><Shield className="w-4 h-4 text-indigo-500"/> {language === 'ar' ? 'إدارة تقنية المعلومات' : 'IT Admin Desk'}</span>}
              {activeMainTab === 'layout_studio' && <span className="flex items-center gap-1.5 text-purple-600 dark:text-purple-400"><Palette className="w-4 h-4 text-purple-500"/> {language === 'ar' ? 'محرر وتنسيق الواجهة' : 'Layout & Design Studio'}</span>}
            </div>
          </div>

          {/* Quick Module Jump Shortcuts */}
          <div className="hidden sm:flex items-center gap-2 overflow-x-auto max-w-full pb-1 scrollbar-none">
            {isTabAllowed('messages') && (
              <button
                onClick={() => setActiveMainTab('messages')}
                className={`relative p-2 sm:px-2.5 sm:py-1.5 rounded-xl text-[10px] font-extrabold uppercase transition cursor-pointer flex items-center justify-center gap-1.5 shrink-0 ${
                  activeMainTab === 'team_chat' || activeMainTab === 'messages'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-650 dark:text-slate-300 hover:bg-slate-200'
                }`}
                title={language === 'ar' ? 'الرسائل' : 'Messages'}
                aria-label={language === 'ar' ? 'الرسائل' : 'Messages'}
              >
                <MessageSquare className="w-4 h-4 text-indigo-500" />
                {unreadChatCount > 0 && (
                  <span className="min-w-3.5 h-3.5 px-1 rounded-full bg-rose-500 text-[8px] font-mono font-black text-white flex items-center justify-center animate-pulse">
                    {unreadChatCount > 99 ? '99+' : unreadChatCount}
                  </span>
                )}
              </button>
            )}

            {isTabAllowed('route_schedule_ops') && (
              <button
                onClick={() => setActiveMainTab('route_schedule_ops')}
                className={`px-3 py-1.5 rounded-xl text-[10px] font-extrabold uppercase transition cursor-pointer shrink-0 ${
                  activeMainTab === 'route_schedule_ops' ? 'bg-amber-500 text-slate-950 shadow-xs' : 'bg-slate-100 dark:bg-slate-800 text-slate-650 dark:text-slate-300 hover:bg-slate-200'
                }`}
              >
                {language === 'ar' ? 'المسارات' : 'Routes'}
              </button>
            )}

            {isTabAllowed('contracts') && (
              <button
                onClick={() => setActiveMainTab('contracts')}
                className={`px-3 py-1.5 rounded-xl text-[10px] font-extrabold uppercase transition cursor-pointer shrink-0 ${
                  activeMainTab === 'contracts' ? 'bg-indigo-600 text-white shadow-xs' : 'bg-slate-100 dark:bg-slate-800 text-slate-650 dark:text-slate-300 hover:bg-slate-200'
                }`}
              >
                {language === 'ar' ? 'العقود' : 'Contracts'}
              </button>
            )}

            {isTabAllowed('client_cards') && (
              <button
                onClick={() => setActiveMainTab('client_cards')}
                className={`px-3 py-1.5 rounded-xl text-[10px] font-extrabold uppercase transition cursor-pointer flex items-center gap-1.5 shrink-0 ${
                  activeMainTab === 'client_cards'
                    ? 'bg-amber-500 text-slate-950 shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-650 dark:text-slate-300 hover:bg-slate-200'
                }`}
                title={language === 'ar' ? 'بطاقات بيانات دخول العملاء' : 'Client Credential Cards A4 Sheet'}
              >
                <Key className="w-3.5 h-3.5" />
                <span>{language === 'ar' ? 'بطاقات العملاء' : 'Client Cards'}</span>
              </button>
            )}

            {isTabAllowed('schedules') && (
              <button
                onClick={() => setActiveMainTab('schedules')}
                className={`px-3 py-1.5 rounded-xl text-[10px] font-extrabold uppercase transition cursor-pointer flex items-center gap-1.5 shrink-0 ${
                  activeMainTab === 'schedules' ? 'bg-indigo-600 text-white shadow-xs' : 'bg-slate-100 dark:bg-slate-800 text-slate-650 dark:text-slate-300 hover:bg-slate-200'
                }`}
              >
                <CalendarIcon className="w-3.5 h-3.5 text-indigo-500" />
                <span>{language === 'ar' ? 'الجدولة' : 'Schedules'}</span>
              </button>
            )}

            {isTabAllowed('trip') && (
              <button
                onClick={() => setActiveMainTab('trip')}
                className={`px-3 py-1.5 rounded-xl text-[10px] font-extrabold uppercase transition cursor-pointer shrink-0 ${
                  activeMainTab === 'trip' ? 'bg-emerald-600 text-white shadow-xs' : 'bg-slate-100 dark:bg-slate-800 text-slate-650 dark:text-slate-300 hover:bg-slate-200'
                }`}
              >
                GPS TRIP
              </button>
            )}

            {isTabAllowed('photo_audit') && (
              <button
                onClick={() => setActiveMainTab('photo_audit')}
                className={`px-3 py-1.5 rounded-xl text-[10px] font-extrabold uppercase transition cursor-pointer flex items-center gap-1.5 shrink-0 ${
                  activeMainTab === 'photo_audit' ? 'bg-indigo-600 text-white shadow-xs' : 'bg-slate-100 dark:bg-slate-800 text-slate-650 dark:text-slate-300 hover:bg-slate-200'
                }`}
              >
                <Camera className="w-3.5 h-3.5 text-indigo-500" />
                <span>{language === 'ar' ? 'تدقيق الصور' : 'Photo Audit'}</span>
              </button>
            )}

            {/* Expenses & Stock Tab (Visible if allowed) */}
            {isTabAllowed('expenses') && (
              <button
                onClick={() => setActiveMainTab('expenses')}
                className={`px-3 py-1.5 rounded-xl text-[10px] font-extrabold uppercase transition cursor-pointer flex items-center gap-1.5 shrink-0 ${
                  activeMainTab === 'expenses'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-650 dark:text-slate-300 hover:bg-slate-200'
                }`}
                title={language === 'ar' ? 'المشتريات والمستودع والمصروفات' : 'Stock & Expenses Tab'}
              >
                <ShoppingCart className="w-3.5 h-3.5 text-emerald-500" />
                <span>{language === 'ar' ? 'المصروفات' : 'Expenses'}</span>
              </button>
            )}

            {/* Accounting Desk Button (Visible if allowed) */}
            {isTabAllowed('accounting') && (
              <button
                onClick={() => setActiveMainTab('accounting')}
                className={`px-3 py-1.5 rounded-xl text-[10px] font-extrabold uppercase transition cursor-pointer flex items-center gap-1.5 shrink-0 ${
                  activeMainTab === 'accounting'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-650 dark:text-slate-300 hover:bg-slate-200'
                }`}
                title={language === 'ar' ? 'الحسابات والفواتير' : 'Accounting Desk'}
              >
                <CreditCard className="w-3.5 h-3.5 text-emerald-500" />
                <span>{language === 'ar' ? 'الحسابات' : 'Accounting'}</span>
              </button>
            )}

            {/* Sales Desk Button (Visible if allowed) */}
            {isTabAllowed('sales_desk') && (
              <button
                onClick={() => setActiveMainTab('sales_desk')}
                className={`px-3 py-1.5 rounded-xl text-[10px] font-extrabold uppercase transition cursor-pointer flex items-center gap-1.5 shrink-0 ${
                  activeMainTab === 'sales_desk'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-650 dark:text-slate-300 hover:bg-slate-200'
                }`}
                title={language === 'ar' ? 'المبيعات والعملاء' : 'Sales Suite'}
              >
                <TrendingUp className="w-3.5 h-3.5 text-indigo-500" />
                <span>{language === 'ar' ? 'المبيعات' : 'Sales'}</span>
              </button>
            )}

            {isTabAllowed('income_split') && (
              <button
                onClick={() => setActiveMainTab('income_split')}
                className={`px-3 py-1.5 rounded-xl text-[10px] font-extrabold uppercase transition cursor-pointer flex items-center gap-1.5 shrink-0 ${
                  activeMainTab === 'income_split'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-650 dark:text-slate-300 hover:bg-slate-200'
                }`}
                title={language === 'ar' ? 'تقسيم الدخل والمصروفات حسب العميل' : 'Split Client Income to Bills'}
              >
                <Split className="w-3.5 h-3.5" />
                <span>{language === 'ar' ? 'تقسيم الدخل' : 'Income Split'}</span>
              </button>
            )}

            {isTabAllowed('archive') && (
              <button
                onClick={() => setActiveMainTab('archive')}
                className={`px-3 py-1.5 rounded-xl text-[10px] font-extrabold uppercase transition cursor-pointer flex items-center gap-1.5 shrink-0 ${
                  activeMainTab === 'archive' ? 'bg-indigo-600 text-white shadow-xs' : 'bg-slate-100 dark:bg-slate-800 text-slate-650 dark:text-slate-300 hover:bg-slate-200'
                }`}
              >
                <History className="w-3.5 h-3.5 text-indigo-500" />
                <span>{language === 'ar' ? 'الأرشيف' : 'Archive'}</span>
              </button>
            )}

            {isTabAllowed('templates') && (
              <button
                onClick={() => setActiveMainTab('templates')}
                className={`px-3 py-1.5 rounded-xl text-[10px] font-extrabold uppercase transition cursor-pointer flex items-center gap-1.5 shrink-0 ${
                  activeMainTab === 'templates' ? 'bg-indigo-600 text-white shadow-xs' : 'bg-slate-100 dark:bg-slate-800 text-slate-650 dark:text-slate-300 hover:bg-slate-200'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                <span>{language === 'ar' ? 'القوالب' : 'Templates'}</span>
              </button>
            )}

            {isTabAllowed('logistics') && (
              <button
                onClick={() => setActiveMainTab('logistics')}
                className={`px-3 py-1.5 rounded-xl text-[10px] font-extrabold uppercase transition cursor-pointer flex items-center gap-1.5 shrink-0 ${
                  activeMainTab === 'logistics' ? 'bg-indigo-600 text-white shadow-xs' : 'bg-slate-100 dark:bg-slate-800 text-slate-650 dark:text-slate-300 hover:bg-slate-200'
                }`}
              >
                <Layers className="w-3.5 h-3.5 text-emerald-500" />
                <span>{language === 'ar' ? 'اللوجستيات' : 'Logistics'}</span>
              </button>
            )}

            {isTabAllowed('owner_payment_schedule') && (
              <button
                onClick={() => setActiveMainTab('owner_payment_schedule')}
                className={`px-3 py-1.5 rounded-xl text-[10px] font-extrabold uppercase transition cursor-pointer flex items-center gap-1.5 shrink-0 ${
                  activeMainTab === 'owner_payment_schedule'
                    ? 'bg-amber-500 text-slate-950 shadow-xs'
                    : 'bg-amber-50 dark:bg-amber-950/50 text-amber-850 dark:text-amber-300 border border-amber-250 dark:border-amber-800 hover:bg-amber-100'
                }`}
                title={language === 'ar' ? 'جدولة مواعيد سداد الفواتير الشهرية للعملاء (خاص بالمالك)' : 'Client Monthly Due Periods (Owner Only)'}
              >
                <Crown className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>{language === 'ar' ? 'جدولة السداد' : 'Due Periods'}</span>
              </button>
            )}

            {/* Other extra granted tabs that might not be in the list above */}
            {currentUserActiveGrants
              .filter(g => isTabAllowed(g.tab) && !['messages', 'route_schedule_ops', 'contracts', 'client_cards', 'schedules', 'trip', 'photo_audit', 'archive', 'expenses', 'accounting', 'sales_desk', 'income_split', 'templates', 'logistics', 'owner_payment_schedule'].includes(g.tab))
              .map(g => (
                <button
                  key={`custom_bar_${g.id || g.tab}`}
                  onClick={() => setActiveMainTab(g.tab as any)}
                  className={`px-3 py-1.5 rounded-xl text-[10px] font-extrabold uppercase transition cursor-pointer flex items-center gap-1.5 shrink-0 ${
                    activeMainTab === g.tab
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-650 dark:text-slate-300 hover:bg-slate-200'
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
              onClick={handleGlobalBack}
              className="inline-flex items-center gap-2 px-4.5 py-2.5 bg-white hover:bg-slate-50 text-slate-700 hover:text-slate-900 border border-slate-200 hover:border-slate-300 rounded-xl text-xs font-black uppercase tracking-wider shadow-sm transition-all cursor-pointer active:scale-95 flex items-center"
            >
              <ArrowLeft className="w-4 h-4 text-indigo-600 animate-pulse" />
              <span>Go Back</span>
            </button>
          </div>
        )}
        {/* If Active Tab is Locked by IT Admin Desk, display clean restriction message and block ALL access */}
        {!isTabAllowed(activeMainTab) ? (
          <div className="bg-white dark:bg-slate-900 border-2 border-rose-250 dark:border-rose-800 rounded-3xl p-8 sm:p-12 text-center max-w-xl mx-auto space-y-5 shadow-xl animate-fade-in my-8">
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
                  const candidateTabs = ['route_schedule_ops', 'contracts', 'schedules', 'client_cards', 'messages', 'trip', 'profile_settings'];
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
          <>
            {activeMainTab === 'contracts' && (
              <div className="animate-fade-in space-y-6">
                {/* Statistics section */}
                <DashboardStats clients={clients} userRole={currentUser.role} />

                {/* Create/Edit Form container */}
                {showForm && (
                  <div className="animate-fade-in duration-200">
                    <ClientForm
                      initialClient={selectedClient}
                      clients={clients}
                      onSubmit={handleFormSubmit}
                      onCancel={() => {
                        setShowForm(false);
                        setSelectedClient(null);
                      }}
                      isSubmitting={isSubmitting}
                    />
                  </div>
                )}

                {/* Main Clients Database */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-widest text-indigo-600 flex items-center gap-2">
                      <span className="p-1 bg-indigo-50 text-indigo-600 rounded">
                        <ClipboardList className="w-4 h-4" />
                      </span>
                      Client Database Registry
                    </h3>
                    <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest font-mono">
                      {clients.length} contractor accounts active
                    </p>
                  </div>
                  
                  <ClientList
                    clients={clients}
                    serviceLogs={serviceLogs}
                    billingRecords={billingRecords}
                    currentUser={currentUser}
                    onEdit={handleEditSelect}
                    onDelete={handleDeleteClient}
                    isLoading={isLoading}
                    userRole={currentUser.role}
                    onSendWhatsApp={handleSendWhatsAppTrigger}
                    canExportReports={isTabAllowed('reports_vat_export')}
                  />
                </div>
              </div>
            )}

            {activeMainTab === 'client_cards' && (
              <div className="animate-fade-in space-y-6">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-widest text-indigo-600 flex items-center gap-2">
                    <span className="p-1 bg-indigo-50 text-indigo-600 rounded">
                      <Key className="w-4 h-4" />
                    </span>
                    {language === 'ar' ? 'بطاقات دخول العملاء (A7)' : 'Client Credential Cards Desk'}
                  </h3>
                  <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest font-mono">
                    {clients.length} {language === 'ar' ? 'بطاقة متعاقد نشطة' : 'active client cards'}
                  </p>
                </div>
                
                <ClientList
                  clients={clients}
                  serviceLogs={serviceLogs}
                  billingRecords={billingRecords}
                  currentUser={currentUser}
                  onEdit={handleEditSelect}
                  onDelete={handleDeleteClient}
                  isLoading={isLoading}
                  userRole={currentUser.role}
                  onSendWhatsApp={handleSendWhatsAppTrigger}
                  initialViewMode="a7_cards"
                  canExportReports={isTabAllowed('reports_vat_export')}
                />
              </div>
            )}

            {activeMainTab === 'schedules' && (
              <div className="animate-fade-in space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-widest text-indigo-600 flex items-center gap-2">
                    <span className="p-1 bg-indigo-50 text-indigo-700 rounded">
                      <CalendarIcon className="w-4 h-4" />
                    </span>
                    Schedules & Interactive Forecasts
                  </h3>
                  <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">
                    Full 30-Day contract Operations forecast
                  </p>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  {/* Left Column: Spacious Interactive Calendar view */}
                  <div className="lg:col-span-2">
                    <CalendarView clients={clients} offDays={offDays} serviceLogs={fullyMergedServiceLogs} userRole={currentUser.role} currentUser={currentUser} />
                  </div>

                  {/* Right Column: Administrative instructions & Summary metrics */}
                  <div className="space-y-4">
                    {/* Administrative guidance notice panel */}
                    <div className="bg-slate-50 dark:bg-slate-900 rounded-2xl p-6 text-slate-800 dark:text-white border border-slate-200 dark:border-slate-800 space-y-3.5 shadow-sm">
                      <div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-300">
                        <Layers className="w-4 h-4" />
                        <span className="text-[10px] font-bold tracking-widest uppercase">Administrative forecast guide</span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed font-normal">
                        Schedules are dynamically rendered within active contract dates. Click any calendar item card to mark cleanings as <span className="text-green-600 dark:text-green-400 font-semibold">Done</span>, <span className="text-rose-600 dark:text-rose-400 font-semibold">Cancelled</span>, or <span className="text-indigo-600 dark:text-indigo-400 font-semibold">Rescheduled</span>, logging service receipts in real-time.
                      </p>
                      <div className="pt-2 text-[10px] text-green-600 dark:text-green-400 font-bold uppercase tracking-widest flex gap-1.5 items-center">
                        <span className="w-1.5 h-1.5 rounded-full bg-green-500 dark:bg-green-400 animate-pulse"></span>
                        Dynamic cloud database synced instantly.
                      </div>
                    </div>

                    {/* KPI Overview and mini indices */}
                    <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
                      <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Forecast Summary Index</h4>
                      <div className="grid grid-cols-1 gap-3">
                        <div className="p-3 bg-indigo-50/70 text-slate-800 rounded-xl border border-indigo-100 flex justify-between items-center">
                          <div>
                            <span className="block text-[9px] font-bold text-slate-400 uppercase tracking-wider">Scheduled visits</span>
                            <span className="text-sm font-bold text-indigo-700 tracking-tight mt-0.5">Estimated frequency load</span>
                          </div>
                          <span className="text-lg font-bold font-mono text-indigo-700">
                            {clients.filter(c => c.status === 'active').reduce((sum, c) => sum + (parseInt(c.frequency, 10) || 0), 0)} / mo
                          </span>
                        </div>

                        <div className="p-3 bg-emerald-50/70 text-slate-800 rounded-xl border border-emerald-100 flex justify-between items-center">
                          <div>
                            <span className="block text-[9px] font-bold text-slate-400 uppercase tracking-wider">Unique sites</span>
                            <span className="text-sm font-bold text-emerald-700 tracking-tight mt-0.5">Authorized properties</span>
                          </div>
                          <span className="text-lg font-bold font-mono text-emerald-700">
                            {clients.filter(c => c.status === 'active').length}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeMainTab === 'trip' && (
              <div className="animate-fade-in">
                <TripView
                  clients={clients}
                  serviceLogs={fullyMergedServiceLogs}
                  offDays={offDays}
                  currentUser={currentUser}
                  language={language}
                />
              </div>
            )}

            {activeMainTab === 'archive' && (
              <div className="animate-fade-in">
                <ArchiveManager
                  clients={clients}
                  serviceLogs={fullyMergedServiceLogs}
                  billingRecords={billingRecords}
                  userRole={currentUser.role}
                  canExportReports={isTabAllowed('reports_vat_export')}
                />
              </div>
            )}

            {activeMainTab === 'logistics' && (
              <div className="animate-fade-in">
                <LogisticsManager
                  offDays={offDays}
                  serviceLogs={fullyMergedServiceLogs}
                  clients={clients}
                  userRole={currentUser.role}
                  currentUser={currentUser}
                  onSendWhatsApp={handleSendWhatsAppTrigger}
                />
              </div>
            )}

            {activeMainTab === 'accounting' && (
              <div className="animate-fade-in">
                <AccountingManager
                  clients={clients}
                  billingRecords={billingRecords}
                  serviceLogs={fullyMergedServiceLogs}
                  currentUser={currentUser}
                  canExportReports={isTabAllowed('reports_vat_export')}
                  onSendWhatsApp={handleSendWhatsAppTrigger}
                />
              </div>
            )}

            {activeMainTab === 'income_split' && (
              <div className="animate-fade-in">
                <IncomeSplitManager
                  clients={clients}
                  billingRecords={billingRecords}
                  currentUser={currentUser}
                />
              </div>
            )}

            {activeMainTab === 'owner_payment_schedule' && (
              <div className="animate-fade-in">
                <OwnerPaymentScheduleDesk
                  clients={clients}
                  currentUser={currentUser}
                  onSendWhatsApp={handleSendWhatsAppTrigger}
                />
              </div>
            )}

            {activeMainTab === 'it_desk' && (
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

            {activeMainTab === 'photo_audit' && (
              <div className="animate-fade-in">
                <PhotoMetadataInspector clients={clients} serviceLogs={fullyMergedServiceLogs} />
              </div>
            )}

            {activeMainTab === 'expenses' && (
              <div className="animate-fade-in">
                <ConsumablesView
                  currentUser={currentUser}
                  hasExtraAccess={isTabAllowed('expenses')}
                  canExportReports={isTabAllowed('reports_vat_export')}
                />
              </div>
            )}

            {activeMainTab === 'whatsapp' && (
              <div className="animate-fade-in">
                <WhatsAppCenter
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
                />
              </div>
            )}

            {activeMainTab === 'profile_settings' && (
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

            {activeMainTab === 'sales_desk' && (
              <div className="animate-fade-in">
                <SalesManager currentUser={currentUser} clients={clients} canExportReports={isTabAllowed('reports_vat_export')} />
              </div>
            )}

            {activeMainTab === 'templates' && (
              <div className="animate-fade-in">
                <TemplateStudio currentUser={currentUser} />
              </div>
            )}

            {activeMainTab === 'route_schedule_ops' && (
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
                />
              </div>
            )}

            {activeMainTab === 'layout_studio' && (
              <div className="animate-fade-in">
                <AppLayoutStudio />
              </div>
            )}

            {(activeMainTab === 'team_chat' || activeMainTab === 'messages') && (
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
          </>
        )}
      </main>
      </div>

      {/* Official Data & UAE VAT Export Center Modal (strictly gated by Operations Hub Access) */}
      {isTabAllowed('reports_vat_export') && (
        <DataExportCenterModal
          isOpen={isExportCenterOpen}
          onClose={() => setIsExportCenterOpen(false)}
          initialTab={exportCenterInitialTab}
          clients={clients}
          serviceLogs={serviceLogs}
          billingRecords={billingRecords}
          currentUser={currentUser}
        />
      )}

      {/* Service Request Modal for Employees */}
      <ServiceRequestModal
        isOpen={isServiceRequestModalOpen}
        onClose={() => setIsServiceRequestModalOpen(false)}
        clients={clients}
        currentUser={currentUser}
      />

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
        onClose={() => setIsDevicePushModalOpen(false)}
        language={language}
        userRole={currentUser.role}
        userName={currentUser.name}
        userId={currentUser.id || currentUser.email}
      />

      {/* Standalone Window Overlay for Template Studio */}
      {showTemplateWindowModal && (
        <TemplateStudio
          isOpenInWindow={true}
          onCloseWindow={() => setShowTemplateWindowModal(false)}
          currentUser={currentUser}
        />
      )}



      </div>

      {/* Universal Footer */}
      <footer className="max-w-7xl mx-auto px-6 py-12 mt-12 border-t border-slate-200 text-center text-[10px] text-slate-400 font-bold uppercase tracking-widest">
        <p>Wingi Connect Corporate Operations Systems &copy; 2026. All rights secured.</p>
        <p className="mt-1 font-medium text-slate-400 tracking-wider font-sans">Designed with desktop precision and modular Bento aesthetics.</p>
      </footer>

      {/* Dynamic Non-Blocking Notification Portal Modal */}
      {dialog?.isOpen && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-xs transition-opacity duration-300 animate-fade-in text-left overflow-y-auto">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-5 sm:p-6 overflow-hidden transform scale-100 transition-all duration-300 animate-scale-in max-h-[85vh] overflow-y-auto my-auto">
            <div className="flex items-start gap-3.5">
              <div className="p-2.5 sm:p-3 bg-emerald-50 text-emerald-600 border border-emerald-100 rounded-xl shrink-0">
                <Check className="w-5 h-5 sm:w-6 sm:h-6 text-emerald-600" />
              </div>
              <div className="space-y-1.5 flex-1 min-w-0">
                <h4 className="text-sm font-black uppercase tracking-wider text-slate-800">{dialog.title}</h4>
                <p className="text-xs text-slate-600 font-semibold leading-relaxed whitespace-pre-line">{dialog.message}</p>
              </div>
            </div>

            <div className="mt-5 sm:mt-6 flex items-center justify-end border-t border-slate-100 pt-3.5 sm:pt-4">
              <button
                type="button"
                onClick={() => setDialog(null)}
                className="w-full sm:w-auto px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 border border-indigo-500 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer shadow-sm select-none"
              >
                Close & Acknowledge
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating Messages Window */}
      {isFloatingChatOpen && (
        <EmployeeChat
          currentUser={currentUser}
          userProfiles={userProfiles}
          clients={clients}
          serviceLogs={serviceLogs}
          billingRecords={billingRecords}
          isFloating={true}
          onClose={() => setIsFloatingChatOpen(false)}
        />
      )}

      {/* Floating Messages Quick Toggle Button */}
      {!isFloatingChatOpen && isAuthenticated && (
        <button
          type="button"
          onClick={() => setIsFloatingChatOpen(true)}
          className={`fixed bottom-6 ${isRtl ? 'left-20' : 'right-20'} z-40 px-3.5 py-3 bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-700 hover:to-indigo-800 text-white rounded-2xl shadow-xl shadow-indigo-600/30 flex items-center justify-center gap-2 group transition-all duration-300 hover:scale-105 active:scale-95 cursor-pointer border border-indigo-400/30`}
          title={language === 'ar' ? 'الرسائل' : 'Messages'}
        >
          <div className="relative">
            <MessageSquare className="w-5 h-5 text-white" />
            {unreadChatCount > 0 ? (
              <span className="absolute -top-2 -right-2 min-w-4 h-4 px-1 rounded-full bg-rose-500 text-[9px] font-mono font-black text-white flex items-center justify-center border-2 border-indigo-700 animate-pulse">
                {unreadChatCount > 99 ? '99+' : unreadChatCount}
              </span>
            ) : (
              <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-emerald-400 border-2 border-indigo-700 rounded-full animate-pulse" />
            )}
          </div>
          <span className="hidden sm:inline-block text-xs font-black tracking-wide pr-1">
            {language === 'ar' ? 'الرسائل' : 'Messages'}
          </span>
        </button>
      )}

      {/* Global Floating Scroll Navigation Button */}
      <FloatingScrollButton disabled={isFloatingChatOpen || activeMainTab === 'messages' || activeMainTab === 'team_chat'} />

      {/* Global Account Password Confirmation Modal for Permanent Deletions */}
      <PasswordDeleteConfirmModal currentUser={currentUser} />
    </div>
  );
}
