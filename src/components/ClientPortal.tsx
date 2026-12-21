import React, { useState, useEffect, useRef } from 'react';
import { db, isValidSignatureDataUrl, handleFirestoreError, OperationType, collection, doc, getDoc, updateDoc, onSnapshot, query, where, setDoc, getDocs, limit, orderBy } from '../firebase';
import { Client, CleaningFrequency, ServiceLog, BillingRecord, BillingStatus, FranchiseInvoiceBranchItem, ServiceRequest, ServiceRequestPriority, ClientFeedback, ClientReport, OffDay } from '../types';
import PhotoInspectionGallery, { InspectionPhotoItem } from './PhotoInspectionGallery';
import ClientPortalSkeleton from './ClientPortalSkeleton';
import ServiceMenuExporter from './ServiceMenuExporter';
import { FranchiseOverviewDashboard } from './FranchiseOverviewDashboard';
import TrustedClientsBanner from './TrustedClientsBanner';
import ClientBalanceBar from './ClientBalanceBar';
import WingiLoader, { WingiInlineLoader } from './WingiLoader';
import SaveActionButton, { AnimatedCheckmark } from './SaveActionButton';
import OriginAwareMenu, { OriginAwareMenuItem } from './OriginAwareMenu';
import {
  getFastClientLogs,
  saveFastClientLogs,
  getSyncMemoryLogs,
  getFastClient,
  saveFastClient,
  getFastBillingRecords,
  saveFastBillingRecords,
  isRealDataImageUrl,
  mergeLogWithPreservedMedia,
  mergePreserveMediaLogs,
} from '../utils/portalFastStorage';
import { fetchClientServiceLogsSafe, isFirestoreMemoryLimitError } from '../utils/serviceLogsSync';
import { calculateClientBalance, shouldSkipMonthlyInvoiceForClient } from '../utils/clientBalanceUtils';
import { getClientTrapCount, resolveMediaTrapInfo, getTrapShortBadge } from '../utils/trapUtils';
import { formatDateDDMMYYYY, formatDateTimeDDMMYYYY } from '../utils/dateFormat';
import { showAppToast } from '../utils/appToast';
import { APP_VERSION } from '../version';
import {
  isSavedAndLoggedVisit,
  getEffectiveServiceLogDate,
  compareServiceLogsByDateDesc,
  getServiceLogArchiveMonthInfo,
  normalizeServiceDateISO,
  parseServiceDateLocal,
} from '../utils/serviceLogUtils';
import { 
  Building2, 
  Search, 
  Calendar, 
  MapPin, 
  Phone, 
  X,
  Radio,
  DollarSign, 
  FileText, 
  CheckCircle2, 
  XCircle, 
  AlertCircle, 
  CreditCard, 
  Download, 
  ArrowLeft, 
  Sparkles, 
  RefreshCw, 
  Printer, 
  Clock, 
  ExternalLink,
  AlertTriangle,
  ShieldAlert,
  ShieldCheck,
  Award,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Folder,
  FolderOpen,
  Camera,
  Check,
  Truck,
  Droplets,
  Activity,
  Eye,
  EyeOff,
  Home,
  Settings,
  Lock,
  Key,
  KeyRound,
  PenTool,
  BookOpen,
  ArrowRight,
  Info,
  Loader2,
  HelpCircle,
  Sun,
  Moon,
  Building,
  User,
  Image,
  MessageSquare,
  Link as LinkIcon,
  Copy,
  Wrench,
  Send,
  PlusCircle,
  Star,
  History as HistoryIcon,
  Bot,
  Headphones,
  AlertOctagon,
  ThumbsUp,
  MessageCircle,
  MoreVertical,
  MoreHorizontal,
  Edit3,
  LogOut,
  QrCode,
  Share2,
  Bell,
  Globe,
  CalendarCheck,
  FileCheck2
} from 'lucide-react';
import WingiLogo from './WingiLogo';
import { AuthPrimaryButton } from './AuthFloatingField';
import OfficialComplianceCertificateSheet from './OfficialComplianceCertificateSheet';
import OfficialInvoiceSheet from './OfficialInvoiceSheet';
import FloatingScrollButton from './FloatingScrollButton';
import ClientNotificationBell from './ClientNotificationBell';
import { downloadElementAsPdf, sendWhatsAppWithPdf } from '../utils/pdfGenerator';
import SignaturePad from './SignaturePad';
import { useLanguage } from '../utils/LanguageContext';
import DocumentShareModal from './DocumentShareModal';
import GoogleMiniMap from './GoogleMiniMap';
import InstantQrVerificationModal from './InstantQrVerificationModal';
import { recordClientActivity, updateClientPresenceSession, recordClientLogoutSession, recordPortalLoginAttempt } from '../utils/itAuditLogger';
import {
  generatePortalToken,
  getPortalAccessKey,
  generateSecurePortalUrl,
  generateSecureFranchiseUrl,
  verifyFranchiseAccessToken,
  isIdentifierFranchiseMatch,
  verifyClientAccessCandidate,
  verifyClientCredentials,
  matchClientIdentifier,
  matchClientPasscode,
  hashClientAuth,
  findClosestClientMatches,
  ClientLookupSuggestion,
} from '../utils/portalAuth';
import AppTourModal, { isDeviceTourRemembered } from './AppTourModal';
import ClientChatAndAnnouncements, { ClientFloatingChatBubble } from './ClientChatAndAnnouncements';
import DevicePushModal from './DevicePushModal';
import PWAInstallButton from './PWAInstallButton';
import {
  isPushSupported,
  subscribeDeviceToPush,
  syncExistingPushSubscription,
  checkDevicePushSubscription
} from '../utils/pushNotifications';

// Safe date-only local parsing helper to prevent negative offset timezone shift bugs
const parseLocalDate = (dateStr: string | null | undefined): Date => {
  if (!dateStr) return new Date();
  const parsed = parseServiceDateLocal(dateStr);
  if (parsed) return parsed;
  const fallback = new Date(dateStr);
  return Number.isNaN(fallback.getTime()) ? new Date() : fallback;
};

export const formatClientFrequency = (freq?: string | number, isAr?: boolean) => {
  if (!freq) return isAr ? 'غير محدد' : 'Not specified';
  const cleanFreq = String(freq).trim();
  
  if (/^\d+$/.test(cleanFreq)) {
    const num = parseInt(cleanFreq, 10);
    if (num === 1) return isAr ? '١ تنظيف / شهر' : '1 Clean / Month';
    if (num === 2) return isAr ? '٢ تنظيف / شهر' : '2 Cleans / Month';
    if (num === 3) return isAr ? '٣ تنظيف / شهر' : '3 Cleans / Month';
    if (num === 4) return isAr ? '٤ تنظيف / شهر' : '4 Cleans / Month';
    return isAr ? `${cleanFreq} تنظيف / شهر` : `${cleanFreq} Cleans / Month`;
  }
  
  const lower = cleanFreq.toLowerCase();
  if (lower.includes('bi-weekly') || lower.includes('biweekly')) return isAr ? 'كل أسبوعين (مرتان شهرياً)' : 'Bi-Weekly (2 Cleans / Month)';
  if (lower.includes('weekly')) return isAr ? 'أسبوعياً (٤ تنظيف / شهر)' : 'Weekly (4 Cleans / Month)';
  if (lower.includes('monthly')) return isAr ? 'شهرياً (تنظيف واحد)' : 'Monthly (1 Clean / Month)';

  return cleanFreq;
};

interface ClientPortalProps {
  clients: Client[];
  serviceLogs: ServiceLog[];
  billingRecords: BillingRecord[];
  onBackToLogin: () => void;
  onNavigateToServiceRequest?: (serviceName: string, notes?: string) => void;
  isEmployeeAuth?: boolean;
  currentUser?: any;
}

export default function ClientPortal({ clients = [], serviceLogs = [], billingRecords = [], onBackToLogin, onNavigateToServiceRequest, isEmployeeAuth = false, currentUser }: ClientPortalProps) {
  const { language, setLanguage, t, isRtl, theme, setTheme } = useLanguage();

  // Helper to convert service type string to label
  const getServiceLabel = (type?: string) => {
    if (!type) return 'N/A';
    const cleanType = type.toLowerCase().trim();
    if (cleanType.includes('grease') || cleanType.includes('trap')) return isRtl ? 'مصيدة شحوم' : 'Grease Trap';
    if (cleanType.includes('hood') || cleanType.includes('kitchen')) return isRtl ? 'مدخنة مطبخ' : 'Kitchen Hood';
    if (cleanType.includes('tank') || cleanType.includes('water')) return isRtl ? 'خزان مياه' : 'Water Tank';
    if (cleanType.includes('pest') || cleanType.includes('control')) return isRtl ? 'مكافحة حشرات' : 'Pest Control';
    return type;
  };

  const certT = React.useMemo(() => {
    return {
      en: {
        certificateHeader: 'CLEANING COMPLIANCE CERTIFICATE',
        certificateSub: 'Official Service History & Verification Log',
        dateOfIssue: 'Date of Issue',
        clientDetails: 'Client Information',
        serviceDetails: 'Service Parameters',
        beforeAfterPhotos: 'Proof of Execution Media',
        beforePhoto: 'Before Service',
        afterPhoto: 'After Service',
        technicianNotes: 'Technician Notes',
        clientSignature: 'Client Signature',
        notSigned: 'Unsigned / No Signature',
        printGuidance: 'Tip: For a gorgeous hardcopy, set your print layout to landscape.',
      },
      ar: {
        certificateHeader: 'شهادة امتثال التنظيف',
        certificateSub: 'سجل التحقق وإثبات تنفيذ الخدمة الفني للبلدية',
        dateOfIssue: 'تاريخ الإصدار',
        clientDetails: 'بيانات العميل المستفيد',
        serviceDetails: 'مواصفات وبارامترات الخدمة',
        beforeAfterPhotos: 'الصور الفوتوغرافية لإثبات الإنجاز',
        beforePhoto: 'قبل تقديم الخدمة',
        afterPhoto: 'بعد تقديم الخدمة',
        technicianNotes: 'ملاحظات الفني',
        clientSignature: 'توقيع العميل',
        notSigned: 'غير موقع / لا يوجد توقيع',
        printGuidance: 'نصيحة: للحصول على نسخة مطبوعة رائعة، اضبط تخطيط الطباعة على الوضع الأفقي.',
      }
    }[language === 'ar' ? 'ar' : 'en'];
  }, [language]);

  const [clientIdInput, setClientIdInput] = useState('');
  const [activeClient, setActiveClient] = useState<Client | null>(null);
  const [isolatedBranches, setIsolatedBranches] = useState<Client[]>([]);
  const [isolatedBillingRecords, setIsolatedBillingRecords] = useState<BillingRecord[]>([]);
  const [portalDirectoryClients, setPortalDirectoryClients] = useState<Client[]>([]);
  const appliedPreferredLangClientIdRef = useRef<string | null>(null);

  // Automatically apply the client's preferred portal language when entering their portal (unless manually overridden in-session)
  useEffect(() => {
    if (!activeClient?.id) return;
    if (appliedPreferredLangClientIdRef.current === activeClient.id) return;
    const pref = activeClient.preferredLanguage;
    if (pref !== 'en' && pref !== 'ar') return;
    try {
      if (typeof window !== 'undefined' && sessionStorage.getItem(`wingi_portal_lang_manual_${activeClient.id}`) === 'true') {
        appliedPreferredLangClientIdRef.current = activeClient.id;
        return;
      }
    } catch (_) {}
    appliedPreferredLangClientIdRef.current = activeClient.id;
    setLanguage(pref);
  }, [activeClient?.id, activeClient?.preferredLanguage, setLanguage]);

  // On foreign/fresh devices where parent app skipped downloading full company lists,
  // load a bounded public lookup directory so smart search & foreign-device login work smoothly.
  useEffect(() => {
    if (clients && clients.length > 0) return;
    let cancelled = false;
    getDocs(query(collection(db, 'clients'), limit(1500)))
      .then((snap) => {
        if (cancelled) return;
        const list: Client[] = [];
        snap.forEach((d) => list.push({ id: d.id, ...(d.data() as Omit<Client, 'id'>) }));
        if (list.length > 0) {
          setPortalDirectoryClients(list);
        }
      })
      .catch((err) => {
        console.warn('Portal directory lookup warning (non-fatal):', err);
      });
    return () => {
      cancelled = true;
    };
  }, [clients?.length]);

  const effectiveClients = React.useMemo(() => {
    const map = new Map<string, Client>();
    portalDirectoryClients.forEach((c) => {
      if (c?.id) map.set(c.id, c);
    });
    (clients || []).forEach((c) => {
      if (c?.id) map.set(c.id, c);
    });
    isolatedBranches.forEach((c) => {
      if (c?.id) map.set(c.id, c);
    });
    if (activeClient?.id) {
      map.set(activeClient.id, activeClient);
    }
    return Array.from(map.values());
  }, [clients, portalDirectoryClients, isolatedBranches, activeClient]);

  const effectiveBillingRecords = React.useMemo(() => {
    const map = new Map<string, BillingRecord>();
    (billingRecords || []).forEach((b) => {
      if (b?.id) map.set(b.id, b);
    });
    isolatedBillingRecords.forEach((b) => {
      if (b?.id) map.set(b.id, b);
    });
    return Array.from(map.values());
  }, [billingRecords, isolatedBillingRecords]);
  const [isFranchiseOverviewMode, setIsFranchiseOverviewMode] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const searchParams = new URLSearchParams(window.location.search);
      const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      const hasFranchise = !!(
        searchParams.get('franchise') || 
        searchParams.get('franchiseId') || 
        searchParams.get('franchiseName') || 
        hashParams.get('franchise') || 
        hashParams.get('franchiseId') || 
        hashParams.get('franchiseName')
      );
      if (hasFranchise) return true;
      const hasClient = !!(
        searchParams.get('client') || 
        searchParams.get('clientId') || 
        searchParams.get('cid') || 
        searchParams.get('magicToken') || 
        hashParams.get('client') || 
        hashParams.get('clientId') || 
        hashParams.get('cid')
      );
      if (hasClient) return false;
      return sessionStorage.getItem('wingi_portal_franchise_overview_mode') === 'true';
    }
    return false;
  });
  const [pendingFranchiseBanner, setPendingFranchiseBanner] = useState<{
    franchiseKey: string;
    displayName: string;
    candidate: Client;
  } | null>(null);
  const [offDays, setOffDays] = useState<OffDay[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'home' | 'overview' | 'schedules' | 'certificates' | 'services' | 'billing' | 'account' | 'request' | 'feedback' | 'report' | 'ai_assistant' | 'messages'>('home');
  const [rememberMe, setRememberMe] = useState<boolean>(() => {
    return localStorage.getItem('wingi_portal_remember_me') !== 'false';
  });
  const [magicLinkNotice, setMagicLinkNotice] = useState<string | null>(null);
  const [copyMagicLinkSuccess, setCopyMagicLinkSuccess] = useState<boolean>(false);
  const [isClientTourOpen, setIsClientTourOpen] = useState<boolean>(false);
  const [isClientTourForceReplay, setIsClientTourForceReplay] = useState<boolean>(false);
  const [isClientPushModalOpen, setIsClientPushModalOpen] = useState<boolean>(false);

  // Silently sync existing client push subscription if permission is already granted
  useEffect(() => {
    if (activeClient && activeClient.id && isPushSupported()) {
      syncExistingPushSubscription({
        role: 'client',
        clientId: activeClient.id,
        clientName: activeClient.name,
        userId: activeClient.id
      })
        .then((res) => {
          if (res.synced) {
            setIsSubscribed(true);
            setPushPermission('granted');
          }
        })
        .catch(err => console.warn('[Client Portal Push] Silent sync error:', err));
    }
  }, [activeClient?.id, activeClient?.name]);

  // Client Authentication States: Facility Identifier + 4-Digit PIN + Live Match Picker
  const [clientIdentifierInput, setClientIdentifierInput] = useState<string>('');
  const [clientPasscodeInput, setClientPasscodeInput] = useState<string>('');
  const [showLoginPasscode, setShowLoginPasscode] = useState<boolean>(false);
  const [selectedLoginCandidate, setSelectedLoginCandidate] = useState<Client | null>(null);
  const pinBoxRefs = useRef<(HTMLInputElement | null)[]>([]);
  const [isVerifyingCredentials, setIsVerifyingCredentials] = useState<boolean>(false);
  const [portalAuthError, setPortalAuthError] = useState<string | null>(null);
  const [portalAuthSuccess, setPortalAuthSuccess] = useState<string | null>(null);

  // Live smart matching facility lookup (supports spaceless input, reordered/transposed letters, Arabic, phone, ID)
  const matchingLoginCandidates: ClientLookupSuggestion[] = React.useMemo(() => {
    const raw = clientIdentifierInput.trim();
    if (!raw || selectedLoginCandidate) return [];

    let pool = effectiveClients || [];
    if (pool.length === 0 && typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem('wingi_cached_clients');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed)) pool = parsed;
        }
      } catch (_) {}
    }
    return findClosestClientMatches(raw, pool, 6);
  }, [clientIdentifierInput, effectiveClients, selectedLoginCandidate]);

  // Service Request state
  const [serviceRequests, setServiceRequests] = useState<ServiceRequest[]>([]);
  const [reqServiceType, setReqServiceType] = useState('Grease Trap Cleaning & Pumping');
  const [reqPriority, setReqPriority] = useState<ServiceRequestPriority>('regular');
  const [reqDate, setReqDate] = useState<string>(() => {
    const tmrw = new Date();
    tmrw.setDate(tmrw.getDate() + 1);
    return tmrw.toISOString().split('T')[0];
  });
  const [reqTimeSlot, setReqTimeSlot] = useState('Morning (08:00 - 12:00)');
  const [reqContactPerson, setReqContactPerson] = useState('');
  const [reqContactPhone, setReqContactPhone] = useState('');
  const [reqNotes, setReqNotes] = useState('');
  const [isSubmittingReq, setIsSubmittingReq] = useState(false);
  const [reqSuccessMsg, setReqSuccessMsg] = useState<string | null>(null);
  const [reqErrorMsg, setReqErrorMsg] = useState<string | null>(null);
  const [submittedReqRef, setSubmittedReqRef] = useState<string | null>(null);

  // Full Official Invoice Viewer State
  const [viewingInvoice, setViewingInvoice] = useState<BillingRecord | null>(null);
  const [invoicePreviewLang, setInvoicePreviewLang] = useState<'en' | 'ar'>(language);
  const [isDownloadingInvoicePdf, setIsDownloadingInvoicePdf] = useState<boolean>(false);

  // Feedback State
  const [clientFeedbacks, setClientFeedbacks] = useState<ClientFeedback[]>([]);
  const [feedbackRating, setFeedbackRating] = useState<number>(5);
  const [feedbackServiceType, setFeedbackServiceType] = useState<string>('Grease Trap Cleaning & Pumping');
  const [feedbackTags, setFeedbackTags] = useState<string[]>(['On-Time Arrival', 'Clean Work Area']);
  const [feedbackComments, setFeedbackComments] = useState<string>('');
  const [feedbackRequestCallback, setFeedbackRequestCallback] = useState<boolean>(false);
  const [isSubmittingFeedback, setIsSubmittingFeedback] = useState<boolean>(false);
  const [feedbackSuccessMsg, setFeedbackSuccessMsg] = useState<string | null>(null);

  // Issue & Incident Report State
  const [clientReports, setClientReports] = useState<ClientReport[]>([]);
  const [reportCategory, setReportCategory] = useState<string>('Grease Trap Overflow & Odor');
  const [reportSeverity, setReportSeverity] = useState<'low' | 'medium' | 'high' | 'critical'>('high');
  const [reportDescription, setReportDescription] = useState<string>('');
  const [reportPhoto, setReportPhoto] = useState<string | null>(null);
  const [isSubmittingReport, setIsSubmittingReport] = useState<boolean>(false);
  const [reportSuccessMsg, setReportSuccessMsg] = useState<string | null>(null);

  // Multilingual AI Chat Assistant State
  interface ClientChatMessage {
    id: string;
    sender: 'user' | 'ai';
    text: string;
    timestamp: string;
    actionInfo?: {
      type: string;
      refId?: string;
      details: string;
    };
  }
  const [isSyncingLogs, setIsSyncingLogs] = useState<boolean>(false);
  const [isRefreshingCloud, setIsRefreshingCloud] = useState<boolean>(false);
  const [syncStatusMsg, setSyncStatusMsg] = useState<string | null>(null);
  const [showServiceMenuModal, setShowServiceMenuModal] = useState<boolean>(false);

  // Real-time Management Broadcasts for Clients
  const [activeBroadcasts, setActiveBroadcasts] = useState<any[]>([]);
  const [dismissedBroadcastIds, setDismissedBroadcastIds] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem('wingi_dismissed_broadcasts');
      return saved ? new Set(JSON.parse(saved)) : new Set();
    } catch (e) {
      return new Set();
    }
  });

  useEffect(() => {
    if (!activeClient?.id) return;
    try {
      const broadcastsQuery = query(collection(db, 'broadcasts'), limit(30));
      const unsub = onSnapshot(broadcastsQuery, (snapshot) => {
        const list: any[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as any;
          if (data.audienceType === 'all_employees') return;
          if (data.audienceType === 'selected_contacts') {
            const ids = data.recipientIds || [];
            const names = data.recipientNames || [];
            const isTargeted = 
              ids.includes(activeClient.id) || 
              ids.includes(activeClient.email) || 
              names.includes(activeClient.name);
            if (!isTargeted) return;
          }
          list.push({ id: docSnap.id, ...data });
        });
        list.sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
        setActiveBroadcasts(list);
      });
      return () => unsub();
    } catch (e) {
      console.warn('Broadcasts client listener error:', e);
    }
  }, [activeClient?.id]);

  // Isolated Per-Client Profile + Sibling Franchise Branch Live Sync
  useEffect(() => {
    if (!activeClient?.id) return;
    let isCancelled = false;
    const unsubs: (() => void)[] = [];

    saveFastClient(activeClient);

    try {
      const unsubSelf = onSnapshot(doc(db, 'clients', activeClient.id), (docSnap) => {
        if (isCancelled || !docSnap.exists()) return;
        const fresh = { id: docSnap.id, ...(docSnap.data() as Omit<Client, 'id'>) } as Client;
        saveFastClient(fresh);
        setActiveClient((prev) => {
          if (!prev || prev.id !== fresh.id) return prev;
          return JSON.stringify(prev) === JSON.stringify(fresh) ? prev : fresh;
        });
      });
      unsubs.push(unsubSelf);
    } catch (e) {
      console.warn('Client single-doc listener error:', e);
    }

    if (activeClient.isFranchise && (activeClient.franchiseId || activeClient.franchiseName)) {
      try {
        const branchQueries: ReturnType<typeof query>[] = [];
        if (activeClient.franchiseId) {
          branchQueries.push(query(collection(db, 'clients'), where('franchiseId', '==', activeClient.franchiseId), limit(50)));
        }
        if (activeClient.franchiseName) {
          branchQueries.push(query(collection(db, 'clients'), where('franchiseName', '==', activeClient.franchiseName), limit(50)));
        }
        const branchMaps = new Map<number, Client[]>();
        branchQueries.forEach((bQuery, idx) => {
          const unsubBranches = onSnapshot(bQuery, (snap) => {
            if (isCancelled) return;
            const rows: Client[] = [];
            snap.forEach((d) => {
              const c = { id: d.id, ...(d.data() as Omit<Client, 'id'>) } as Client;
              rows.push(c);
              saveFastClient(c);
            });
            branchMaps.set(idx, rows);
            const merged = new Map<string, Client>();
            branchMaps.forEach((arr) => arr.forEach((c) => { if (c.id) merged.set(c.id, c); }));
            const mergedList = Array.from(merged.values());
            if (mergedList.length > 0) setIsolatedBranches(mergedList);
          });
          unsubs.push(unsubBranches);
        });
      } catch (e) {
        console.warn('Franchise branch scoped listener error:', e);
      }
    } else {
      setIsolatedBranches([]);
    }

    try {
      const offDaysQuery = query(collection(db, 'off_days'), limit(200));
      const unsubOffDays = onSnapshot(
        offDaysQuery,
        (snap) => {
          if (isCancelled) return;
          const rows: OffDay[] = [];
          snap.forEach((d) => rows.push({ id: d.id, ...(d.data() as Omit<OffDay, 'id'>) }));
          setOffDays(rows);
        },
        (err) => console.warn('Scoped off_days listener warning:', err)
      );
      unsubs.push(unsubOffDays);
    } catch (e) {
      console.warn('off_days listener error:', e);
    }

    return () => {
      isCancelled = true;
      unsubs.forEach((u) => u());
    };
  }, [activeClient?.id, activeClient?.isFranchise, activeClient?.franchiseId, activeClient?.franchiseName]);

  // Isolated Per-Client Billing Records Sync (IndexedDB hot hydration + scoped Firestore listener)
  useEffect(() => {
    if (!activeClient?.id) return;
    let isCancelled = false;
    const cid = activeClient.id.trim();

    getFastBillingRecords(cid).then((cachedBills) => {
      if (!isCancelled && cachedBills.length > 0) {
        setIsolatedBillingRecords(cachedBills);
      }
    }).catch(() => {});

    const activeFIdRaw = (activeClient.franchiseId || '').trim();
    const activeFNameRaw = (activeClient.franchiseName || '').trim();
    const activeFId = activeFIdRaw.toLowerCase();
    const activeFName = activeFNameRaw.toLowerCase();
    const targetIds = Array.from(
      new Set([
        cid,
        ...(activeClient.isFranchise && activeFIdRaw ? [activeFIdRaw] : []),
        ...isolatedBranches.map((b) => b.id).filter(Boolean),
        ...(clients || [])
          .filter((c) => {
            if (!activeClient.isFranchise || !c.isFranchise) return false;
            if (activeFId && c.franchiseId && c.franchiseId.trim().toLowerCase() === activeFId) return true;
            if (activeFName && c.franchiseName && c.franchiseName.trim().toLowerCase() === activeFName) return true;
            return false;
          })
          .map((c) => c.id),
      ].filter(Boolean))
    ) as string[];

    const chunks: string[][] = [];
    for (let i = 0; i < targetIds.length; i += 10) {
      chunks.push(targetIds.slice(i, i + 10));
    }

    const chunkMaps = new Map<string, BillingRecord[]>();
    const unsubs: (() => void)[] = [];

    const flushChunks = () => {
      if (isCancelled) return;
      const merged = new Map<string, BillingRecord>();
      chunkMaps.forEach((arr) => arr.forEach((b) => { if (b.id) merged.set(b.id, b); }));
      const list = Array.from(merged.values());
      setIsolatedBillingRecords(list);
      saveFastBillingRecords(cid, list);
    };

    chunks.forEach((idChunk, idx) => {
      try {
        const q = query(collection(db, 'billing_records'), where('clientId', 'in', idChunk), limit(200));
        const unsub = onSnapshot(q, (snap) => {
          const rows: BillingRecord[] = [];
          snap.forEach((d) => rows.push({ id: d.id, ...(d.data() as Omit<BillingRecord, 'id'>) }));
          chunkMaps.set(`cid_${idx}`, rows);
          flushChunks();
        }, (err) => {
          console.warn('Scoped billing_records listener warning:', err);
        });
        unsubs.push(unsub);
      } catch (e) {
        console.warn('Scoped billing query setup error:', e);
      }
    });

    if (activeClient.isFranchise && activeFIdRaw) {
      try {
        const qFid = query(collection(db, 'billing_records'), where('franchiseId', '==', activeFIdRaw), limit(200));
        const unsubFid = onSnapshot(qFid, (snap) => {
          const rows: BillingRecord[] = [];
          snap.forEach((d) => rows.push({ id: d.id, ...(d.data() as Omit<BillingRecord, 'id'>) }));
          chunkMaps.set('fid', rows);
          flushChunks();
        }, (err) => {
          console.warn('Franchise ID billing_records listener warning:', err);
        });
        unsubs.push(unsubFid);
      } catch (e) {
        console.warn('Franchise ID billing query setup error:', e);
      }
    }

    if (activeClient.isFranchise && activeFNameRaw) {
      try {
        const qFname = query(collection(db, 'billing_records'), where('franchiseName', '==', activeFNameRaw), limit(200));
        const unsubFname = onSnapshot(qFname, (snap) => {
          const rows: BillingRecord[] = [];
          snap.forEach((d) => rows.push({ id: d.id, ...(d.data() as Omit<BillingRecord, 'id'>) }));
          chunkMaps.set('fname', rows);
          flushChunks();
        }, (err) => {
          console.warn('Franchise Name billing_records listener warning:', err);
        });
        unsubs.push(unsubFname);
      } catch (e) {
        console.warn('Franchise Name billing query setup error:', e);
      }
    }

    return () => {
      isCancelled = true;
      unsubs.forEach((u) => u());
    };
  }, [activeClient?.id, activeClient?.isFranchise, activeClient?.franchiseId, activeClient?.franchiseName, isolatedBranches.length]);

  const [realtimePortalLogs, setRealtimePortalLogs] = useState<ServiceLog[] | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      if (activeClient?.id) {
        // Ultra-fast 0ms instant synchronous hot cache
        const mem = getSyncMemoryLogs(activeClient.id);
        if (mem && mem.length > 0) return mem;

        const clientSpecific = localStorage.getItem(`wingi_cached_service_logs_${activeClient.id}`);
        if (clientSpecific) {
          const parsed = JSON.parse(clientSpecific);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      }
      const cached = localStorage.getItem('wingi_cached_service_logs');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    return null;
  });

  // Fast direct cloud synchronization function
  const triggerCloudSync = async (silent: boolean = false) => {
    setIsRefreshingCloud(true);
    if (!silent) setSyncStatusMsg(language === 'ar' ? 'جارٍ مزامنة وتحديث البيانات من السحابة...' : 'Syncing live with cloud...');

    try {
      if (activeClient?.id) {
        const activeCid = (activeClient.id || '').trim();
        const seedIds = activeClient.isFranchise && franchiseBranchIds.length > 0 ? franchiseBranchIds : [activeCid];
        const variantIds = Array.from(
          new Set(
            seedIds.flatMap((cid) => {
              const clean = (cid || '').trim();
              if (!clean) return [];
              const rawNum = clean.toUpperCase().replace(/^CL[-_\s]*/i, '').replace(/[-_\s]/g, '');
              return [
                clean,
                clean.toUpperCase(),
                clean.toLowerCase(),
                clean.replace(/[-_\s]/g, ''),
                rawNum,
                rawNum ? `CL_${rawNum}` : '',
                rawNum ? `CL-${rawNum}` : '',
                rawNum ? `CL${rawNum}` : '',
              ].filter(Boolean);
            })
          )
        ) as string[];

        const candidateNames = activeClient.isFranchise
          ? Array.from(
              new Set(
                franchiseBranches
                  .flatMap((b) => [b.branchName, b.name, b.nameAr])
                  .map((n) => (n || '').trim())
                  .filter(Boolean)
              )
            ).slice(0, 12)
          : Array.from(
              new Set([activeClient.branchName, activeClient.name, activeClient.nameAr].map((n) => (n || '').trim()).filter(Boolean))
            );

        const rawFetchedLogs = await fetchClientServiceLogsSafe({
          clientIds: variantIds,
          clientNames: candidateNames,
          matchFn: isLogForFranchiseOrActiveClient,
        });

        if (rawFetchedLogs.length > 0) {
          const fetchedLogs = await mergePreserveMediaLogs(rawFetchedLogs);
          setRealtimePortalLogs(prev => {
            const map = new Map<string, ServiceLog>();
            (prev || []).forEach(l => {
              if (l.id) map.set(l.id, l);
            });
            fetchedLogs.forEach(l => {
              if (l.id) {
                const existing = map.get(l.id);
                map.set(l.id, existing ? mergeLogWithPreservedMedia(l, existing) : l);
              }
            });
            return Array.from(map.values());
          });
          // Save to IndexedDB and memory hot-cache (no 5MB quota errors)
          void saveFastClientLogs(activeCid, fetchedLogs);
          try {
            localStorage.setItem(`wingi_cached_service_logs_${activeCid}`, JSON.stringify(fetchedLogs));
          } catch (e) {}
        }
      }

      // Signal global parent app data refresh without page reload
      window.dispatchEvent(new CustomEvent('wingi_force_refresh'));

      if (!silent) {
        setSyncStatusMsg(language === 'ar' ? 'تم تحديث ومزامنة البيانات بنجاح' : 'Data synchronized successfully');
        setTimeout(() => setSyncStatusMsg(null), 3000);
      }
    } catch (err) {
      console.warn('Portal manual sync error:', err);
      if (!silent) {
        setSyncStatusMsg(language === 'ar' ? 'تم تحديث العرض' : 'View refreshed');
        setTimeout(() => setSyncStatusMsg(null), 2000);
      }
    } finally {
      setTimeout(() => {
        setIsRefreshingCloud(false);
      }, 600);
    }
  };

  // Automatically sync all cloud & Firestore records when a client signs in
  useEffect(() => {
    if (!activeClient?.id) return;
    triggerCloudSync(true);
  }, [activeClient?.id]);

  const renderTabRefreshButton = (customLabel?: string, extraClassName?: string) => (
    <button
      type="button"
      onClick={() => triggerCloudSync(false)}
      disabled={isRefreshingCloud}
      className={`relative group flex items-center justify-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white rounded-xl text-[11px] font-black uppercase tracking-wider transition cursor-pointer shadow-xs disabled:opacity-80 shrink-0 ${extraClassName || ''}`}
      title={language === 'ar' ? 'تحديث ومزامنة البيانات من السحابة فوراً' : 'Force real-time cloud synchronization for this tab'}
    >
      {isRefreshingCloud ? <WingiInlineLoader className="w-5 h-5" /> : <RefreshCw className="w-3.5 h-3.5 group-hover:rotate-180 transition-transform duration-700" />}
      <span>{customLabel || (language === 'ar' ? 'تحديث' : 'Refresh')}</span>
      {isRefreshingCloud && (
        <span className="absolute -top-1 -right-1 flex h-3 w-3">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
          <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
        </span>
      )}
    </button>
  );
  const [chatMessages, setChatMessages] = useState<ClientChatMessage[]>([
    {
      id: 'welcome-1',
      sender: 'ai',
      text: language === 'ar'
        ? 'مرحباً بك في وينجي كونيكت! أنا مساعد الخدمات والمتابعة المباشرة. كيف يمكنني مساعدتك اليوم؟ يمكنني حجز خدمات تنظيف مصيدة الدهون وتسليك المجاري، تسجيل الشكاوى والبلاغات، ومتابعة حالة حسابك بأي لغة تختارها!'
        : 'Welcome to Wingi Connect! I am your Live Operations Assistant. How can I assist you today? You can communicate in ANY language (English, Arabic, Urdu, Hindi, Tagalog, French, etc.) to book service dispatches, report emergency issues, or track your account!',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    }
  ]);
  const [chatInput, setChatInput] = useState<string>('');
  const [isAiThinking, setIsAiThinking] = useState<boolean>(false);
  const [floatingChatOpen, setFloatingChatOpen] = useState<boolean>(false);
  const [showInstantQrModal, setShowInstantQrModal] = useState<boolean>(false);

  // Scroll smoothly back to top on tab switch so client profile header & core tabs stay visible
  const portalTabsBarRef = useRef<HTMLDivElement>(null);
  const prevActiveTabRef = useRef(activeTab);
  useEffect(() => {
    if (prevActiveTabRef.current !== activeTab) {
      prevActiveTabRef.current = activeTab;
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  }, [activeTab]);

  // Employee Security Authentication & Edit Authorization State
  const [isEmployeeVerified, setIsEmployeeVerified] = useState<boolean>(Boolean(isEmployeeAuth));
  const [showStaffPinGateModal, setShowStaffPinGateModal] = useState<boolean>(false);
  const [staffPinInput, setStaffPinInput] = useState<string>('');
  const [staffPinError, setStaffPinError] = useState<string | null>(null);

  useEffect(() => {
    if (isEmployeeAuth) {
      setIsEmployeeVerified(true);
    }
  }, [isEmployeeAuth]);

  const triggerEmployeeEditFlow = () => {
    if (!isEmployeeVerified) {
      setStaffPinInput('');
      setStaffPinError(null);
      setShowStaffPinGateModal(true);
      return;
    }
    openEmployeeEditModal();
  };

  const handleVerifyStaffPin = (e: React.FormEvent) => {
    e.preventDefault();
    if (staffPinInput.trim() === '8888' || staffPinInput.trim() === '1111') {
      setIsEmployeeVerified(true);
      setShowStaffPinGateModal(false);
      setStaffPinError(null);
      openEmployeeEditModal();
    } else {
      setStaffPinError(language === 'ar' ? 'رمز أمان الموظف غير صحيح. التعديل مقتصر على موظفي وينجي المعتمدين.' : 'Invalid Employee Security PIN. Editing restricted to authorized Wingi staff.');
    }
  };

  // Employee Edit Client Details Modal State
  const [showEmployeeEditClientModal, setShowEmployeeEditClientModal] = useState(false);
  const [empEditName, setEmpEditName] = useState('');
  const [empEditNameAr, setEmpEditNameAr] = useState('');
  const [empEditTradeLicense, setEmpEditTradeLicense] = useState('');
  const [empEditPhone, setEmpEditPhone] = useState('');
  const [empEditPhoneTitle, setEmpEditPhoneTitle] = useState('');
  const [empEditEmail, setEmpEditEmail] = useState('');
  const [empEditLocation, setEmpEditLocation] = useState('');
  const [empEditTrapCapacity, setEmpEditTrapCapacity] = useState('');
  const [empEditNumberOfTraps, setEmpEditNumberOfTraps] = useState('1');
  const [empEditPricePerClean, setEmpEditPricePerClean] = useState('');
  const [empEditFrequency, setEmpEditFrequency] = useState('');
  const [empEditStartDate, setEmpEditStartDate] = useState('');
  const [empEditEndDate, setEmpEditEndDate] = useState('');
  const [empEditPasscode, setEmpEditPasscode] = useState('');
  const [empEditFranchiseName, setEmpEditFranchiseName] = useState('');
  const [empEditBranchName, setEmpEditBranchName] = useState('');
  const [isSavingEmpClient, setIsSavingEmpClient] = useState(false);
  const [empClientSuccess, setEmpClientSuccess] = useState<string | null>(null);
  const [empClientError, setEmpClientError] = useState<string | null>(null);

  const openEmployeeEditModal = () => {
    if (!activeClient) return;
    setEmpEditName(activeClient.name || '');
    setEmpEditNameAr(activeClient.nameAr || '');
    setEmpEditTradeLicense(activeClient.tradeLicense || '');
    setEmpEditPhone(activeClient.phone || '');
    setEmpEditPhoneTitle(activeClient.phoneTitle || '');
    setEmpEditEmail(activeClient.email || '');
    setEmpEditLocation(activeClient.location || '');
    setEmpEditTrapCapacity(activeClient.trapCapacity ? String(activeClient.trapCapacity) : '');
    setEmpEditNumberOfTraps(String(getClientTrapCount(activeClient)));
    setEmpEditPricePerClean(activeClient.pricePerClean ? String(activeClient.pricePerClean) : '');
    setEmpEditFrequency(activeClient.frequency || '14');
    setEmpEditStartDate(activeClient.startDate || '');
    setEmpEditEndDate(activeClient.endDate || '');
    setEmpEditPasscode(activeClient.passcode || '1111');
    setEmpEditFranchiseName(activeClient.franchiseName || '');
    setEmpEditBranchName(activeClient.branchName || '');
    setEmpClientSuccess(null);
    setEmpClientError(null);
    setShowEmployeeEditClientModal(true);
  };

  const handleSaveEmpClientDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClient || !activeClient.id) return;

    setIsSavingEmpClient(true);
    setEmpClientSuccess(null);
    setEmpClientError(null);

    try {
      const updatedFields: Partial<Client> = {
        name: empEditName,
        nameAr: empEditNameAr,
        tradeLicense: empEditTradeLicense,
        phone: empEditPhone,
        phoneTitle: empEditPhoneTitle,
        email: empEditEmail,
        location: empEditLocation,
        trapCapacity: empEditTrapCapacity ? Number(empEditTrapCapacity) : activeClient.trapCapacity,
        numberOfTraps: Math.max(1, Number(empEditNumberOfTraps) || 1),
        pricePerClean: empEditPricePerClean ? Number(empEditPricePerClean) : activeClient.pricePerClean,
        frequency: empEditFrequency as CleaningFrequency,
        startDate: empEditStartDate,
        endDate: empEditEndDate,
        passcode: empEditPasscode,
        franchiseName: empEditFranchiseName,
        branchName: empEditBranchName,
      };

      await updateDoc(doc(db, 'clients', activeClient.id), updatedFields);

      setActiveClient(prev => prev ? { ...prev, ...updatedFields } : null);

      const empMsg = language === 'ar' ? 'تم تحديث بيانات العميل بنجاح في النظام' : 'Client details updated successfully in database!';
      setIsSavingEmpClient(false);
      setEmpClientSuccess(empMsg);
      showAppToast(empMsg, 'success');
      setTimeout(() => {
        setShowEmployeeEditClientModal(false);
      }, 900);
    } catch (err: any) {
      console.error('Error updating client details:', err);
      const errMsg = err.message || 'Failed to update client details.';
      setEmpClientError(errMsg);
      showAppToast(errMsg, 'error');
      setIsSavingEmpClient(false);
    }
  };

  // Standard Client Portal UI styling
  const seniorMode = false;

  const bgClass = theme === 'dark' ? 'bg-slate-950 text-white' : 'bg-slate-50 text-slate-800';
  const cardClass = theme === 'dark' ? 'bg-slate-900 border border-slate-800 text-white shadow-sm' : 'bg-white border border-slate-200 text-slate-800 shadow-sm';
  const textMutedClass = theme === 'dark' ? 'text-slate-400 text-[10.5px]' : 'text-slate-500 text-[10.5px]';
  const labelClass = 'text-[10px] font-black uppercase tracking-widest text-slate-400 font-mono';
  const titleClass = 'text-base sm:text-xl font-extrabold text-slate-900 dark:text-white tracking-tight uppercase break-words max-w-full';
  const descClass = 'text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto font-medium';
  const inputClass = 'w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-200 text-slate-800 rounded-xl text-xs font-mono placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none transition uppercase font-bold';
  const btnPrimaryClass = 'w-full py-3 bg-indigo-600 hover:bg-indigo-500 border border-indigo-500 text-white font-extrabold text-xs uppercase tracking-widest rounded-xl transition cursor-pointer select-none text-center shadow-lg hover:shadow-indigo-500/10';
  const btnSecondaryClass = theme === 'dark' ? 'bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 py-2.5 px-4 rounded-xl text-xs uppercase tracking-wider text-center transition cursor-pointer' : 'bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-600 py-2.5 px-4 rounded-xl text-xs uppercase tracking-wider text-center transition cursor-pointer';
  const tagClass = 'text-[8px] font-black bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-900/40 px-2 py-0.5 rounded-full uppercase tracking-widest font-mono';

  const fontScaleClass = (normalClass: string, _seniorClass: string) => {
    return normalClass;
  };

  const tabBtnClass = (tabName: 'overview' | 'services' | 'billing' | 'account' | 'request' | 'feedback' | 'report' | 'ai_assistant' | 'messages') => {
    const isActive = activeTab === tabName;
    if (seniorMode) {
      return `px-5 py-4 text-xs md:text-sm uppercase tracking-wider font-black border-b-4 transition cursor-pointer shrink-0 ${
        isActive
          ? 'border-amber-600 text-amber-800 dark:text-amber-400 bg-amber-50/40 dark:bg-amber-950/20'
          : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-amber-600 hover:bg-amber-50/20 dark:hover:bg-amber-950/10'
      }`;
    } else {
      return `px-4 py-3 text-xs uppercase tracking-widest font-black border-b-2 transition cursor-pointer shrink-0 ${
        isActive
          ? 'border-indigo-600 text-slate-950 dark:text-white'
          : 'border-transparent text-slate-400 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-300'
      }`;
    }
  };

  // Account Settings form states
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editLat, setEditLat] = useState<number | undefined>(undefined);
  const [editLng, setEditLng] = useState<number | undefined>(undefined);
  const [editPasscode, setEditPasscode] = useState('');
  const [editPreferredLanguage, setEditPreferredLanguage] = useState<'en' | 'ar'>('en');
  const [applyPinToAllBranches, setApplyPinToAllBranches] = useState(false);
  const [accountSuccess, setAccountSuccess] = useState<string | null>(null);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [isSavingAccount, setIsSavingAccount] = useState(false);

  // Passcode credentials states
  const [passcodeInput, setPasscodeInput] = useState('');
  const [newPasscode, setNewPasscode] = useState('');
  const [passcodeSuccess, setPasscodeSuccess] = useState<string | null>(null);
  const [passcodeError, setPasscodeError] = useState<string | null>(null);
  const [isChangingPasscode, setIsChangingPasscode] = useState(false);
  const [showPasscode, setShowPasscode] = useState(false);

  // Checkout modal states
  const [selectedInvoice, setSelectedInvoice] = useState<BillingRecord | null>(null);
  const [isPaying, setIsPaying] = useState(false);
  const [paymentSuccess, setPaymentSuccess] = useState(false);
  const [cardName, setCardName] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvv, setCardCvv] = useState('');

  // Certificate & Inspector QR modal states (with non-mutating branch overrides for Franchise HQ mode)
  const [selectedCertificateLog, setSelectedCertificateLog] = useState<ServiceLog | null>(null);
  const [certificateClientOverride, setCertificateClientOverride] = useState<Client | null>(null);
  const [certViewerLang, setCertViewerLang] = useState<'en' | 'ar'>(language === 'ar' ? 'ar' : 'en');
  const [isDownloadingCertPdf, setIsDownloadingCertPdf] = useState<boolean>(false);
  const [qrClientOverride, setQrClientOverride] = useState<Client | null>(null);

  // Sync certificate viewer language to the client's preferred language whenever a certificate is opened
  useEffect(() => {
    if (!selectedCertificateLog) return;
    const targetPref = certificateClientOverride?.preferredLanguage || activeClient?.preferredLanguage;
    if (targetPref === 'ar' || targetPref === 'en') {
      setCertViewerLang(targetPref);
    } else {
      setCertViewerLang(language === 'ar' ? 'ar' : 'en');
    }
  }, [
    selectedCertificateLog?.id,
    certificateClientOverride?.id,
    certificateClientOverride?.preferredLanguage,
    activeClient?.id,
    activeClient?.preferredLanguage,
    language,
  ]);
  const [docShareConfig, setDocShareConfig] = useState<{
    isOpen: boolean;
    title: string;
    documentType: 'certificate' | 'invoice' | 'statement' | 'logbook' | 'contract' | 'manifest';
    clientName?: string;
    refCode?: string;
    shareUrl?: string;
  } | null>(null);

  // Contract visualization states
  const [showContractTerms, setShowContractTerms] = useState(false);
  const [showPdfModal, setShowPdfModal] = useState(false);
  const [modalTab, setModalTab] = useState<'preview' | 'terms'>('preview');

  // Autocomplete search states
  const [searchTerm, setSearchTerm] = useState('');
  const [showDropdown, setShowDropdown] = useState(false);

  // Collapsible logs folder & detail states
  const [expandedMonths, setExpandedMonths] = useState<Record<string, boolean>>({});
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  
  // High-Resolution Photo Inspection Gallery
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [galleryPhotos, setGalleryPhotos] = useState<InspectionPhotoItem[]>([]);
  const [galleryInitialIndex, setGalleryInitialIndex] = useState(0);

  const openPhotoGallery = (log?: ServiceLog | null, clickedUrl?: string, customTitle?: string, targetClientOverride?: Client | null) => {
    const resolvedBranch =
      targetClientOverride ||
      (log?.clientId ? effectiveClients.find((c) => c.id === log.clientId) : undefined) ||
      activeClient;
    const items: InspectionPhotoItem[] = [];
    if (log) {
      const beforeList = Array.from(new Set([
        log.beforePicture,
        ...(log.beforeMedia || [])
      ].filter(isRealDataImageUrl))) as string[];

      const afterList = Array.from(new Set([
        log.afterPicture,
        ...(log.afterMedia || [])
      ].filter(isRealDataImageUrl))) as string[];

      const issueList = Array.from(new Set(
        (log.damagePhotos || []).filter(isRealDataImageUrl)
      )) as string[];

      beforeList.forEach((url, i) => {
        const trapInfo = resolveMediaTrapInfo(log, 'before', url, i);
        const svcDate = formatDateDDMMYYYY(getEffectiveServiceLogDate(log) || log.originalDate);
        items.push({
          url,
          type: 'before',
          title: customTitle || `${language === 'ar' ? 'صورة قبل التنظيف' : 'Before Cleaning Proof'} #${i + 1}`,
          timestamp: svcDate ? `${svcDate} ${log.timeIn || '10:00'}` : undefined,
          gps: '📍 24.1302° N, 55.8023° E • Al Ain, UAE',
          logId: log.id,
          clientName: resolvedBranch?.name,
          locationName: resolvedBranch?.location,
          trapNumber: trapInfo.trapNumber,
          trapLabel: trapInfo.trapLabel
        });
      });

      afterList.forEach((url, i) => {
        const trapInfo = resolveMediaTrapInfo(log, 'after', url, i);
        const svcDate = formatDateDDMMYYYY(getEffectiveServiceLogDate(log) || log.originalDate);
        items.push({
          url,
          type: 'after',
          title: customTitle || `${language === 'ar' ? 'صورة بعد التنظيف' : 'After Cleaning Proof'} #${i + 1}`,
          timestamp: svcDate ? `${svcDate} ${log.timeOut || '11:00'}` : undefined,
          gps: '📍 24.1302° N, 55.8023° E • Al Ain, UAE',
          logId: log.id,
          clientName: resolvedBranch?.name,
          locationName: resolvedBranch?.location,
          trapNumber: trapInfo.trapNumber,
          trapLabel: trapInfo.trapLabel
        });
      });

      issueList.forEach((url, i) => {
        const trapInfo = resolveMediaTrapInfo(log, 'damage', url, i);
        const svcDate = formatDateDDMMYYYY(getEffectiveServiceLogDate(log) || log.originalDate);
        items.push({
          url,
          type: 'before',
          title: customTitle || `${language === 'ar' ? 'صورة ملاحظة / عطل فني' : 'Inspection Issue Photo'} #${i + 1}`,
          timestamp: svcDate ? `${svcDate} ${log.timeOut || log.timeIn || '10:30'}` : undefined,
          gps: '📍 24.1302° N, 55.8023° E • Al Ain, UAE',
          logId: log.id,
          clientName: resolvedBranch?.name,
          locationName: resolvedBranch?.location,
          trapNumber: trapInfo.trapNumber,
          trapLabel: trapInfo.trapLabel
        });
      });
    }

    if (items.length === 0 && clickedUrl) {
      items.push({
        url: clickedUrl,
        type: 'before',
        title: customTitle || (language === 'ar' ? 'صورة المعاينة' : 'Inspection Photograph'),
        logId: log?.id,
        clientName: resolvedBranch?.name
      });
    }

    const foundIndex = clickedUrl ? items.findIndex(p => p.url === clickedUrl) : 0;
    setGalleryPhotos(items);
    setGalleryInitialIndex(foundIndex >= 0 ? foundIndex : 0);
    setGalleryOpen(true);
  };

  const [logViewType, setLogViewType] = useState<'detailed' | 'brief'>('detailed');
  const [logStartDate, setLogStartDate] = useState('');
  const [logEndDate, setLogEndDate] = useState('');

  // Push notifications states
  const [pushSupported, setPushSupported] = useState(false);
  const [pushPermission, setPushPermission] = useState<'default' | 'granted' | 'denied'>('default');
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [isSubscribing, setIsSubscribing] = useState(false);
  const [pushFeedback, setPushFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Contract e-signature states
  const [portalClientSignature, setPortalClientSignature] = useState<string | undefined>(undefined);
  const [portalClientSigneeName, setPortalClientSigneeName] = useState('');
  const [portalOMSignature, setPortalOMSignature] = useState<string | undefined>(undefined);
  const [portalOMSigneeName, setPortalOMSigneeName] = useState('');
  const [isSavingContractSignatures, setIsSavingContractSignatures] = useState(false);
  const [contractSignSuccess, setContractSignSuccess] = useState<string | null>(null);
  const [contractSignError, setContractSignError] = useState<string | null>(null);

// Global in-memory contract chunk cache to ensure 0ms instant loading when switching or reopening client profiles
const contractChunkCache = new Map<string, string>();

  // Synchronize signature states when activeClient is loaded/updated
  useEffect(() => {
    if (activeClient) {
      setPortalClientSignature(activeClient.contractClientSignature);
      setPortalClientSigneeName(activeClient.contractClientSigneeName || '');
      setPortalOMSignature(activeClient.contractOMSignature);
      setPortalOMSigneeName(activeClient.contractOMSigneeName || '');
      setContractSignSuccess(null);
      setContractSignError(null);
    } else {
      setPortalClientSignature(undefined);
      setPortalClientSigneeName('');
      setPortalOMSignature(undefined);
      setPortalOMSigneeName('');
    }
  }, [activeClient?.id, activeClient?.contractClientSignature, activeClient?.contractOMSignature]);

  // Lazy contract file chunking states
  const [loadedContractFile, setLoadedContractFile] = useState<string | null>(null);
  const [contractBlobUrl, setContractBlobUrl] = useState<string | null>(null);
  const [isLoadingContract, setIsLoadingContract] = useState(false);

  // Fast, non-blocking asynchronous Data URL to Blob URL conversion using native browser fetch API
  useEffect(() => {
    if (!loadedContractFile) {
      setContractBlobUrl(null);
      return;
    }

    let isMounted = true;
    if (loadedContractFile.startsWith('data:')) {
      fetch(loadedContractFile)
        .then(res => res.blob())
        .then(blob => {
          if (isMounted) {
            const url = URL.createObjectURL(blob);
            setContractBlobUrl(url);
          }
        })
        .catch(err => {
          console.error('Error generating Blob URL asynchronously:', err);
          if (isMounted) setContractBlobUrl(loadedContractFile);
        });

      return () => {
        isMounted = false;
      };
    } else {
      setContractBlobUrl(loadedContractFile);
    }
  }, [loadedContractFile]);

  // Ultra-fast cached contract chunk loader (<0.1s cached, non-blocking background fetch)
  useEffect(() => {
    if (!activeClient || !activeClient.id) {
      setLoadedContractFile(null);
      setIsLoadingContract(false);
      return;
    }

    const clientId = activeClient.id;

    if (activeClient.contractFile === 'chunked') {
      // 1. Check in-memory map cache (0 ms load time)
      if (contractChunkCache.has(clientId)) {
        setLoadedContractFile(contractChunkCache.get(clientId)!);
        setIsLoadingContract(false);
        return;
      }

      // 2. Check sessionStorage cache (0 ms load time)
      try {
        const sessionCached = sessionStorage.getItem(`wingi_contract_chunk_${clientId}`);
        if (sessionCached) {
          contractChunkCache.set(clientId, sessionCached);
          setLoadedContractFile(sessionCached);
          setIsLoadingContract(false);
          return;
        }
      } catch (e) {}

      // 3. Fetch chunks asynchronously in background without blocking profile page mount
      setIsLoadingContract(true);
      let isMounted = true;
      const fetchChunks = async () => {
        try {
          const querySnapshot = await getDocs(collection(db, 'clients', clientId, 'contract_chunks'));
          const chunksList: { index: number; data: string }[] = [];
          querySnapshot.forEach((docSnap) => {
            const data = docSnap.data() as any;
            if (data && typeof data.index === 'number' && typeof data.data === 'string') {
              chunksList.push({ index: data.index, data: data.data });
            }
          });
          chunksList.sort((a, b) => a.index - b.index);
          const fullBase64 = chunksList.map(c => c.data).join('');
          if (fullBase64) {
            contractChunkCache.set(clientId, fullBase64);
            try {
              sessionStorage.setItem(`wingi_contract_chunk_${clientId}`, fullBase64);
            } catch (e) {}
            if (isMounted) setLoadedContractFile(fullBase64);
          }
        } catch (err) {
          console.error('Error fetching contract chunks in portal:', err);
        } finally {
          if (isMounted) setIsLoadingContract(false);
        }
      };
      fetchChunks();

      return () => {
        isMounted = false;
      };
    } else {
      setLoadedContractFile(activeClient.contractFile || null);
      setIsLoadingContract(false);
    }
  }, [activeClient?.id, activeClient?.contractFile]);

  // Franchise billing toggle state
  const [showAllBranchesBills, setShowAllBranchesBills] = useState(false);

  useEffect(() => {
    const supported = isPushSupported();
    setPushSupported(supported);
    if (typeof Notification !== 'undefined') {
      try {
        setPushPermission(Notification.permission);
      } catch (e) {
        console.warn('Notification permission read prevented:', e);
      }
    }
    if (supported) {
      checkDevicePushSubscription()
        .then((sub) => setIsSubscribed(!!sub))
        .catch(() => {});
    }
  }, [activeClient]);

  const handleSubscribePush = async () => {
    if (!activeClient || !activeClient.id) return;
    setIsSubscribing(true);
    setPushFeedback(null);

    try {
      const result = await subscribeDeviceToPush({
        role: 'client',
        clientId: activeClient.id,
        clientName: activeClient.name,
        userId: activeClient.id
      });
      setPushPermission((result.permission === 'unsupported' ? 'default' : result.permission) as 'default' | 'granted' | 'denied');
      if (result.success) {
        setIsSubscribed(true);
        setPushFeedback({
          type: 'success',
          message: language === 'ar'
            ? 'تم تفعيل إشعارات المتصفح بنجاح! ستصلك التنبيهات على هذا الجهاز حتى عند إغلاق المتصفح.'
            : 'Browser notifications activated! You will receive alerts on this device even when the browser is closed.'
        });
      } else {
        setPushFeedback({
          type: 'error',
          message: result.error || 'Could not enable push notifications on this device.'
        });
      }
    } catch (err: any) {
      setPushFeedback({ type: 'error', message: err?.message || 'Verification failed.' });
    } finally {
      setIsSubscribing(false);
    }
  };

  // WAY 2: Credentials-Based Login (Name EN/AR, Client ID, or Phone + Passcode)
  const handleCredentialsLogin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const rawIdentifier = clientIdentifierInput.trim();
    const rawPasscode = clientPasscodeInput.trim();

    if (!rawIdentifier || !rawPasscode) {
      setPortalAuthError(language === 'ar' 
        ? 'يرجى إدخال اسم المنشأة (عربي أو إنجليزي) أو المعرف أو رقم الهاتف المسجل، بالإضافة إلى رمز المرور (Passcode).' 
        : 'Please enter your Facility Name (EN/AR), Client ID, or Phone number, along with your 4-digit Passcode.');
      return;
    }

    setIsVerifyingCredentials(true);
    setPortalAuthError(null);
    setPortalAuthSuccess(null);

    try {
      let clientListToSearch = effectiveClients || [];
      if (clientListToSearch.length === 0 && typeof window !== 'undefined') {
        try {
          const cached = localStorage.getItem('wingi_cached_clients');
          if (cached) {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed)) clientListToSearch = parsed;
          }
        } catch (_) {}
      }

      let authResult: { isValid: boolean; matchedClient?: Client; errorReason?: 'CLIENT_NOT_FOUND' | 'INCORRECT_PASSCODE' | 'EMPTY_INPUT' } = selectedLoginCandidate
        ? (matchClientPasscode(rawPasscode, selectedLoginCandidate)
            ? { isValid: true, matchedClient: selectedLoginCandidate }
            : { isValid: false, errorReason: 'INCORRECT_PASSCODE' })
        : verifyClientCredentials(rawIdentifier, rawPasscode, clientListToSearch);
      let targetClient: Client | null = authResult.matchedClient || null;

      // Direct Firestore isolated lookup if client list in memory was empty or missing target
      if (!targetClient && !selectedLoginCandidate) {
        try {
          const cleanId = rawIdentifier.trim();
          const [doc1, doc2] = await Promise.all([
            getDoc(doc(db, 'clients', cleanId)).catch(() => null),
            getDoc(doc(db, 'clients', cleanId.toUpperCase())).catch(() => null)
          ]);

          let fetchedClient: Client | null = null;
          const isDoc1Exists = doc1 && (typeof doc1.exists === 'function' ? doc1.exists() : Boolean(doc1.exists));
          const isDoc2Exists = doc2 && (typeof doc2.exists === 'function' ? doc2.exists() : Boolean(doc2.exists));
          if (isDoc1Exists && typeof doc1?.data === 'function') {
            fetchedClient = { id: doc1.id, ...(doc1.data() as Omit<Client, 'id'>) };
          } else if (isDoc2Exists && typeof doc2?.data === 'function') {
            fetchedClient = { id: doc2.id, ...(doc2.data() as Omit<Client, 'id'>) };
          }

          // Search Firestore by registered phone if numeric
          if (!fetchedClient) {
            const digitsOnly = cleanId.replace(/\D/g, '');
            if (digitsOnly.length >= 7) {
              const qSnap = await getDocs(query(collection(db, 'clients'), where('phone', '==', digitsOnly), limit(5)));
              qSnap.forEach(d => {
                if (!fetchedClient) fetchedClient = { id: d.id, ...(d.data() as Omit<Client, 'id'>) };
              });
            }
          }

          // Search Firestore by exact name / Arabic name / franchiseId / franchiseName
          if (!fetchedClient) {
            const [nameSnap, nameArSnap, fIdSnap, fNameSnap] = await Promise.all([
              getDocs(query(collection(db, 'clients'), where('name', '==', cleanId), limit(5))).catch(() => null),
              getDocs(query(collection(db, 'clients'), where('nameAr', '==', cleanId), limit(5))).catch(() => null),
              getDocs(query(collection(db, 'clients'), where('franchiseId', '==', cleanId), limit(5))).catch(() => null),
              getDocs(query(collection(db, 'clients'), where('franchiseName', '==', cleanId), limit(5))).catch(() => null),
            ]);
            const candidatePool: Client[] = [];
            [nameSnap, nameArSnap, fIdSnap, fNameSnap].forEach((snap) => {
              snap?.forEach((d) => candidatePool.push({ id: d.id, ...(d.data() as Omit<Client, 'id'>) }));
            });
            if (candidatePool.length > 0) {
              fetchedClient = candidatePool.find((c) => matchClientPasscode(rawPasscode, c)) || candidatePool[0];
            }
          }

          // On-demand fallback query ONLY at login time if identifier is a partial, spaceless, or fuzzy name
          if (!fetchedClient && !authResult.errorReason) {
            const allSnap = await getDocs(query(collection(db, 'clients'), limit(1500)));
            const allList: Client[] = [];
            allSnap.forEach((d) => allList.push({ id: d.id, ...(d.data() as Omit<Client, 'id'>) }));
            if (allList.length > 0) setPortalDirectoryClients(allList);
            const fallbackVerify = verifyClientCredentials(rawIdentifier, rawPasscode, allList);
            if (fallbackVerify.matchedClient) {
              fetchedClient = fallbackVerify.matchedClient;
            } else if (fallbackVerify.errorReason) {
              authResult = fallbackVerify;
            }
          }

          if (fetchedClient) {
            if (matchClientPasscode(rawPasscode, fetchedClient)) {
              targetClient = fetchedClient;
              authResult = { isValid: true, matchedClient: fetchedClient };
            } else {
              authResult = { isValid: false, errorReason: 'INCORRECT_PASSCODE' };
            }
          }
        } catch (fErr) {
          console.warn('Firestore credentials query fallback warning:', fErr);
        }
      }

      if (targetClient) {
        saveFastClient(targetClient);
        // Authenticate client
        const secureToken = generatePortalToken(targetClient);
        const enterFranchiseOverview =
          Boolean(targetClient.isFranchise) &&
          (Boolean(pendingFranchiseBanner) || isIdentifierFranchiseMatch(rawIdentifier, targetClient));

        const preferredLang = targetClient.preferredLanguage;
        if (typeof window !== 'undefined' && targetClient.id) {
          sessionStorage.removeItem(`wingi_portal_lang_manual_${targetClient.id}`);
        }
        if (preferredLang === 'ar' || preferredLang === 'en') {
          appliedPreferredLangClientIdRef.current = targetClient.id || null;
          setLanguage(preferredLang);
        }
        const effectiveWelcomeLang = (preferredLang === 'ar' || preferredLang === 'en') ? preferredLang : language;

        setActiveClient(targetClient);
        setActiveTab('home');
        setIsFranchiseOverviewMode(enterFranchiseOverview);
        setPendingFranchiseBanner(null);

        if (typeof window !== 'undefined') {
          const safeTargetId = targetClient.id || '';
          sessionStorage.setItem('wingi_portal_auth_token', secureToken);
          if (safeTargetId) {
            sessionStorage.setItem('wingi_portal_verified_client_id', safeTargetId);
          }
          if (enterFranchiseOverview) {
            sessionStorage.setItem('wingi_portal_franchise_overview_mode', 'true');
          } else {
            sessionStorage.removeItem('wingi_portal_franchise_overview_mode');
          }
          if (rememberMe && safeTargetId) {
            localStorage.setItem('wingi_portal_remember_client_id', safeTargetId);
            localStorage.setItem('wingi_portal_client_id', safeTargetId);
            localStorage.setItem('wingi_portal_remember_me', 'true');
          } else {
            localStorage.removeItem('wingi_portal_remember_client_id');
            localStorage.removeItem('wingi_portal_client_id');
            localStorage.setItem('wingi_portal_remember_me', 'false');
          }
        }

        // Lightweight activity tracking: Record successful login attempt
        await recordPortalLoginAttempt({
          loginMethod: 'credentials',
          identifierAttempted: rawIdentifier,
          matchedClientId: targetClient.id,
          clientName: targetClient.name,
          status: 'SUCCESS'
        });

        setPortalAuthSuccess(effectiveWelcomeLang === 'ar' 
          ? `تم الدخول بنجاح! مرحباً بك في بوابة: ${targetClient.nameAr || targetClient.name}` 
          : `Welcome! Opening portal for ${targetClient.name}`);
        setPortalAuthError(null);
      } else {
        const errorReason = authResult.errorReason;
        let failMessage = '';
        if (errorReason === 'INCORRECT_PASSCODE') {
          failMessage = language === 'ar'
            ? 'رمز المرور (Passcode) غير صحيح لهذه المنشأة. يرجى إدخال الرمز الصحيح أو طلبه عبر واتساب.'
            : 'Incorrect 4-digit Passcode for this facility. Please enter the correct passcode or request it via WhatsApp.';
        } else {
          failMessage = language === 'ar'
            ? 'لم يتم العثور على منشأة تطابق هذا الاسم أو المعرف أو رقم الهاتف. يرجى التحقق من صحة البيانات أو التواصل مع الدعم.'
            : 'No facility found matching this Name, Client ID, or Phone Number. Please check your spelling or contact support.';
        }

        // Lightweight activity tracking: Record failed login attempt
        await recordPortalLoginAttempt({
          loginMethod: 'credentials',
          identifierAttempted: rawIdentifier,
          status: 'FAILED',
          failureReason: errorReason || 'CLIENT_NOT_FOUND'
        });

        setPortalAuthError(failMessage);
      }
    } catch (err: any) {
      console.error('Credentials login error:', err);
      setPortalAuthError(err.message || 'Login attempt failed. Please check network connection.');
    } finally {
      setIsVerifyingCredentials(false);
    }
  };

  // WAY 1: Unique Direct Link Auto-Verification (Generated only on contracts desk / client profile)
  useEffect(() => {
    let isCancelled = false;

    const processDirectPortalLink = async () => {
      if (typeof window === 'undefined') return;

      const searchParams = new URLSearchParams(window.location.search);
      const hash = window.location.hash || '';
      const hashQueryIdx = hash.indexOf('?');
      const hashQuery = hashQueryIdx !== -1 ? hash.substring(hashQueryIdx + 1) : hash.replace(/^#\/?/, '');
      const hashParams = new URLSearchParams(hashQuery);

      const targetClientId = (
        searchParams.get('client') ||
        searchParams.get('clientId') ||
        searchParams.get('cid') ||
        searchParams.get('id') ||
        hashParams.get('client') ||
        hashParams.get('clientId') ||
        hashParams.get('cid')
      )?.trim();

      const tokenParam = (
        searchParams.get('token') ||
        searchParams.get('accessKey') ||
        searchParams.get('portalKey') ||
        searchParams.get('clientToken') ||
        hashParams.get('token') ||
        hashParams.get('accessKey')
      )?.trim();

      const franchiseParam = (
        searchParams.get('franchise') ||
        searchParams.get('franchiseId') ||
        searchParams.get('franchiseName') ||
        hashParams.get('franchise') ||
        hashParams.get('franchiseId') ||
        hashParams.get('franchiseName')
      )?.trim();

      // 1. Handle Franchise HQ Direct Links (?portal=1&franchise=...&token=...)
      if (franchiseParam && !targetClientId) {
        const fKeyLower = franchiseParam.toLowerCase();
        let candidateList = [...(effectiveClients || [])];
        if (candidateList.length === 0) {
          try {
            const cached = localStorage.getItem('wingi_cached_clients');
            if (cached) {
              const parsed = JSON.parse(cached);
              if (Array.isArray(parsed)) candidateList = parsed;
            }
          } catch (_) {}
        }

        const filterMatchingBranches = (pool: Client[]) =>
          pool.filter((c) => {
            if (!c.isFranchise) return false;
            const fid = (c.franchiseId || '').trim().toLowerCase();
            const fname = (c.franchiseName || '').trim().toLowerCase();
            return (fid && fid === fKeyLower) || (fname && fname === fKeyLower);
          });

        let matchedBranches = filterMatchingBranches(candidateList);

        // Firestore lookup if new device / empty local memory
        if (matchedBranches.length === 0) {
          try {
            const [fIdSnap, fNameSnap] = await Promise.all([
              getDocs(query(collection(db, 'clients'), where('franchiseId', '==', franchiseParam), limit(50))).catch(() => null),
              getDocs(query(collection(db, 'clients'), where('franchiseName', '==', franchiseParam), limit(50))).catch(() => null),
            ]);
            const fsMap = new Map<string, Client>();
            [fIdSnap, fNameSnap].forEach((snap) => {
              snap?.forEach((d) => fsMap.set(d.id, { id: d.id, ...(d.data() as Omit<Client, 'id'>) }));
            });

            // Bounded case-insensitive fallback scan if direct exact query returned nothing
            if (fsMap.size === 0) {
              const broadSnap = await getDocs(query(collection(db, 'clients'), limit(500))).catch(() => null);
              broadSnap?.forEach((d) => {
                const c = { id: d.id, ...(d.data() as Omit<Client, 'id'>) } as Client;
                if (
                  c.isFranchise &&
                  ((c.franchiseId || '').trim().toLowerCase() === fKeyLower ||
                    (c.franchiseName || '').trim().toLowerCase() === fKeyLower)
                ) {
                  fsMap.set(d.id, c);
                }
              });
            }
            matchedBranches = Array.from(fsMap.values());
          } catch (err) {
            console.warn('Franchise direct link Firestore lookup error:', err);
          }
        }

        if (!isCancelled) {
          if (matchedBranches.length > 0) {
            matchedBranches.forEach((b) => saveFastClient(b));
            setIsolatedBranches(matchedBranches);
            const repBranch =
              matchedBranches.find((b) => b.billingResponsible === 'franchise_level') || matchedBranches[0];

            const savedTabSessionId = sessionStorage.getItem('wingi_portal_verified_client_id');
            const alreadyVerifiedSession =
              Boolean(isEmployeeAuth) ||
              (savedTabSessionId && matchedBranches.some((b) => b.id === savedTabSessionId));

            const isFranchiseTokenValid = tokenParam
              ? verifyFranchiseAccessToken(tokenParam, franchiseParam, matchedBranches)
              : false;

            if (isFranchiseTokenValid || alreadyVerifiedSession) {
              saveFastClient(repBranch);
              setActiveClient(repBranch);
              setIsFranchiseOverviewMode(true);
              setPendingFranchiseBanner(null);
              const safeBranchId = repBranch.id || '';
              sessionStorage.setItem('wingi_portal_franchise_overview_mode', 'true');
              sessionStorage.setItem('wingi_portal_auth_token', generatePortalToken(repBranch));
              if (safeBranchId) {
                sessionStorage.setItem('wingi_portal_verified_client_id', safeBranchId);
                if (localStorage.getItem('wingi_portal_remember_me') !== 'false') {
                  localStorage.setItem('wingi_portal_remember_client_id', safeBranchId);
                  localStorage.setItem('wingi_portal_client_id', safeBranchId);
                }
              }

              await recordPortalLoginAttempt({
                loginMethod: 'unique_link',
                identifierAttempted: `FRANCHISE:${franchiseParam}`,
                matchedClientId: repBranch.id,
                clientName: repBranch.franchiseName || repBranch.name,
                status: 'SUCCESS',
              });
            } else {
              // Untokenized or mismatched token -> show Franchise HQ prompt & require 4-digit PIN
              setIsFranchiseOverviewMode(true);
              setPendingFranchiseBanner({
                franchiseKey: franchiseParam,
                displayName: repBranch.franchiseName || franchiseParam,
                candidate: repBranch,
              });
              setSelectedLoginCandidate(repBranch);
              setClientIdentifierInput(repBranch.franchiseName || repBranch.franchiseId || franchiseParam);
              if (tokenParam) {
                setPortalAuthError(
                  language === 'ar'
                    ? 'رمز الأمان في رابط الامتياز غير صالح أو منتهي. يرجى إدخال رمز الدخول المكون من 4 أرقام للمتابعة.'
                    : 'This franchise HQ security token is invalid or expired. Please enter your 4-digit PIN to continue.'
                );
                await recordPortalLoginAttempt({
                  loginMethod: 'unique_link',
                  identifierAttempted: `FRANCHISE:${franchiseParam}`,
                  status: 'FAILED',
                  failureReason: 'TOKEN_MISMATCH',
                });
              }
            }
          } else {
            setPortalAuthError(
              language === 'ar'
                ? 'لم يتم العثور على سجل امتياز مطابق لهذا الرابط المباشر. يرجى تسجيل الدخول ببيانات المنشأة أدناه.'
                : 'No franchise network found for this direct link. Please sign in with your credentials below.'
            );
          }
        }
        return;
      }

      // 2. If a Direct Unique Client Link is being used
      if (targetClientId || tokenParam) {
        let matched: Client | null = null;
        let candidateList = clients || [];
        if (candidateList.length === 0) {
          try {
            const cached = localStorage.getItem('wingi_cached_clients');
            if (cached) {
              const parsed = JSON.parse(cached);
              if (Array.isArray(parsed)) candidateList = parsed;
            }
          } catch (_) {}
        }

        // Search in candidate list or fast IndexedDB cache by Client ID
        if (targetClientId) {
          matched = candidateList.find(c => (c.id || '').toUpperCase() === targetClientId.toUpperCase()) || null;
          if (!matched) {
            matched = await getFastClient(targetClientId).catch(() => null);
          }
        }

        // Direct single-document Firestore query if not loaded yet (no full collection download)
        if (!matched && targetClientId) {
          try {
            const [d1, d2] = await Promise.all([
              getDoc(doc(db, 'clients', targetClientId)).catch(() => null),
              getDoc(doc(db, 'clients', targetClientId.toUpperCase())).catch(() => null)
            ]);
            const isD1Exists = d1 && (typeof d1.exists === 'function' ? d1.exists() : Boolean(d1.exists));
            const isD2Exists = d2 && (typeof d2.exists === 'function' ? d2.exists() : Boolean(d2.exists));
            if (isD1Exists && typeof d1?.data === 'function') {
              matched = { id: d1.id, ...(d1.data() as Omit<Client, 'id'>) };
            } else if (isD2Exists && typeof d2?.data === 'function') {
              matched = { id: d2.id, ...(d2.data() as Omit<Client, 'id'>) };
            }
          } catch (_) {}
        }

        // Match by token if targetClientId was not in URL
        if (!matched && tokenParam) {
          matched = candidateList.find(c => {
            const genToken = generatePortalToken(c).toUpperCase();
            return genToken === tokenParam.toUpperCase() || tokenParam.toUpperCase().includes(hashClientAuth(c.id || '', c.passcode));
          }) || null;
        }

        if (!isCancelled) {
          if (matched) {
            // Verify token match strictly against this client to prevent cross-account leaks
            const isTokenValid = !tokenParam || verifyClientAccessCandidate(tokenParam, matched).isValid;
            if (isTokenValid) {
              saveFastClient(matched);
              setActiveClient(matched);
              setIsFranchiseOverviewMode(false);
              setPendingFranchiseBanner(null);
              const secureToken = generatePortalToken(matched);
              const safeMatchedId = matched.id || '';
              sessionStorage.removeItem('wingi_portal_franchise_overview_mode');
              sessionStorage.setItem('wingi_portal_auth_token', secureToken);
              if (safeMatchedId) {
                sessionStorage.setItem('wingi_portal_verified_client_id', safeMatchedId);
                if (localStorage.getItem('wingi_portal_remember_me') !== 'false') {
                  localStorage.setItem('wingi_portal_remember_client_id', safeMatchedId);
                  localStorage.setItem('wingi_portal_client_id', safeMatchedId);
                }
              }

              await recordPortalLoginAttempt({
                loginMethod: 'unique_link',
                identifierAttempted: targetClientId || tokenParam || 'direct_link',
                matchedClientId: matched.id,
                clientName: matched.name,
                status: 'SUCCESS'
              });
            } else {
              setPortalAuthError(language === 'ar'
                ? 'رمز التحقق في الرابط المباشر غير صالح أو منتهي الصلاحية. يرجى تسجيل الدخول باستخدام بيانات المنشأة أدناه.'
                : 'Direct link security token is invalid or expired for this facility. Please log in with your credentials below.');
              
              await recordPortalLoginAttempt({
                loginMethod: 'unique_link',
                identifierAttempted: targetClientId || tokenParam || 'invalid_link',
                status: 'FAILED',
                failureReason: 'TOKEN_MISMATCH'
              });
            }
          } else {
            setPortalAuthError(language === 'ar'
              ? 'لم يتم العثور على منشأة مسجلة لهذا الرابط المباشر. يرجى إدخال بيانات تسجيل الدخول أدناه.'
              : 'No registered facility found for this direct link. Please log in using your Facility credentials below.');
            
            await recordPortalLoginAttempt({
              loginMethod: 'unique_link',
              identifierAttempted: targetClientId || tokenParam || 'unknown_target',
              status: 'FAILED',
              failureReason: 'CLIENT_NOT_FOUND'
            });
          }
        }
        return;
      }

      // Check current tab session or remembered client session
      const shouldRememberDevice = localStorage.getItem('wingi_portal_remember_me') !== 'false';
      const tabSessionClientId =
        sessionStorage.getItem('wingi_portal_verified_client_id') ||
        (shouldRememberDevice
          ? localStorage.getItem('wingi_portal_remember_client_id') ||
            localStorage.getItem('wingi_portal_client_id') ||
            localStorage.getItem('wingi_portal_verified_client_id')
          : null);
      if (tabSessionClientId) {
        let sessionClient = (clients || []).find(c => c.id === tabSessionClientId) || null;
        if (!sessionClient) {
          sessionClient = await getFastClient(tabSessionClientId).catch(() => null);
          if (sessionClient && !isCancelled) {
            setActiveClient(sessionClient);
          }
          // Fetch fresh single client doc in background
          try {
            const snap = await getDoc(doc(db, 'clients', tabSessionClientId));
            if (snap.exists() && !isCancelled) {
              const fresh = { id: snap.id, ...(snap.data() as Omit<Client, 'id'>) };
              saveFastClient(fresh);
              setActiveClient(fresh);
            }
          } catch (_) {}
        } else if (!isCancelled) {
          setActiveClient(sessionClient);
        }
      }
    };

    processDirectPortalLink();

    return () => {
      isCancelled = true;
    };
  }, [clients]);

  // Sync edit state when activeClient changes
  useEffect(() => {
    if (activeClient) {
      setEditName(activeClient.name || '');
      setEditPhone(activeClient.phone || '');
      setEditLocation(activeClient.location || '');
      setEditLat(activeClient.latitude);
      setEditLng(activeClient.longitude);
      setEditPasscode(activeClient.passcode || '1111');
      setEditPreferredLanguage(activeClient.preferredLanguage === 'ar' ? 'ar' : 'en');
      setAccountSuccess(null);
      setAccountError(null);

      // Set default contact details for service requests
      setReqContactPerson(activeClient.phoneTitle || activeClient.name || '');
      setReqContactPhone(activeClient.phone || '');

      const activeClientId = activeClient.id || '';
      if (!activeClientId) return;

      // IT Desk Audit: Record client portal login and establish live presence heartbeat
      recordClientActivity({
        clientId: activeClientId,
        clientName: activeClient.name,
        action: 'login',
        actionTitle: 'Client Signed Into Portal',
        actionDetails: `Access established for ${activeClient.name} (${activeClient.location || 'Al Ain'})`
      });

      updateClientPresenceSession(
        activeClientId,
        activeClient.name,
        activeClient.phone,
        'online',
        'Viewing portal dashboard'
      );

      const heartbeatTimer = setInterval(() => {
        updateClientPresenceSession(
          activeClientId,
          activeClient.name,
          activeClient.phone,
          'online',
          `Active on portal (${activeTab})`
        );
      }, 30000);

      const handleBeforeUnload = () => {
        recordClientLogoutSession(activeClientId, activeClient.name, 'Browser tab closed or navigated away');
      };
      window.addEventListener('beforeunload', handleBeforeUnload);

      return () => {
        clearInterval(heartbeatTimer);
        window.removeEventListener('beforeunload', handleBeforeUnload);
        recordClientLogoutSession(activeClientId, activeClient.name, 'Client portal session ended');
      };
    }
  }, [activeClient?.id]);

  // Find all franchise branches belonging to the same franchise (canonical source of truth)
  const franchiseBranches = React.useMemo(() => {
    if (!activeClient || !activeClient.isFranchise) return [];

    const fName = (activeClient.franchiseName || '').trim().toLowerCase();
    const fId = (activeClient.franchiseId || '').trim().toLowerCase();

    const list = effectiveClients.filter(c => {
      if (!c.isFranchise) return false;
      if (fId && c.franchiseId && c.franchiseId.trim().toLowerCase() === fId) return true;
      if (fName && c.franchiseName && c.franchiseName.trim().toLowerCase() === fName) return true;
      return false;
    });

    return list.length > 0 ? list : [activeClient];
  }, [effectiveClients, activeClient]);

  const franchiseBranchIds = React.useMemo(() => {
    if (activeClient?.isFranchise && franchiseBranches.length > 0) {
      return Array.from(new Set(franchiseBranches.map(c => c.id).filter(Boolean))) as string[];
    }
    return activeClient?.id ? [activeClient.id] : [];
  }, [activeClient?.isFranchise, activeClient?.id, franchiseBranches]);

  const handleSelectBranch = (branch: Client) => {
    setActiveClient(branch);
    if (typeof window !== 'undefined') {
      sessionStorage.setItem('wingi_portal_verified_client_id', branch.id || '');
      sessionStorage.setItem('wingi_portal_auth_token', generatePortalToken(branch));
      localStorage.setItem('wingi_portal_client_id', branch.id || '');
    }
  };

  // Real-time Service Requests Listener (scoped across all franchise branches when activeClient.isFranchise)
  useEffect(() => {
    if (!activeClient?.id) return;
    let isCancelled = false;
    const targetIds = activeClient.isFranchise && franchiseBranchIds.length > 0 ? franchiseBranchIds : [activeClient.id];
    const chunks: string[][] = [];
    for (let i = 0; i < targetIds.length; i += 10) {
      chunks.push(targetIds.slice(i, i + 10));
    }
    const chunkMaps = new Map<number, ServiceRequest[]>();
    const unsubs: (() => void)[] = [];

    const flush = () => {
      if (isCancelled) return;
      const merged = new Map<string, ServiceRequest>();
      chunkMaps.forEach((arr) => arr.forEach((item) => { if (item.id) merged.set(item.id, item); }));
      const list = Array.from(merged.values()).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setServiceRequests(list);
    };

    chunks.forEach((chunkIds, idx) => {
      try {
        const q = query(collection(db, 'service_requests'), where('clientId', 'in', chunkIds), limit(200));
        const unsub = onSnapshot(q, (snapshot) => {
          const rows: ServiceRequest[] = [];
          snapshot.forEach((docSnap) => rows.push({ id: docSnap.id, ...docSnap.data() } as ServiceRequest));
          chunkMaps.set(idx, rows);
          flush();
        }, (err) => {
          console.warn('Firestore service_requests onSnapshot error:', err);
          handleFirestoreError(err, OperationType.GET, 'service_requests');
        });
        unsubs.push(unsub);
      } catch (e) {
        console.error('Error setting up service_requests listener:', e);
      }
    });

    return () => {
      isCancelled = true;
      unsubs.forEach((u) => u());
    };
  }, [activeClient?.id, activeClient?.isFranchise, franchiseBranchIds.join('|')]);

  // Real-time Client Feedback Listener
  useEffect(() => {
    if (!activeClient?.id) return;
    try {
      const q = query(
        collection(db, 'client_feedback'),
        where('clientId', '==', activeClient.id),
        limit(100)
      );
      const unsub = onSnapshot(q, (snapshot) => {
        const list: ClientFeedback[] = [];
        snapshot.forEach((docSnap) => {
          list.push({ id: docSnap.id, ...docSnap.data() } as ClientFeedback);
        });
        list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        setClientFeedbacks(list);
      }, (err) => {
        console.warn('Firestore client_feedback error:', err);
      });
      return () => unsub();
    } catch (e) {
      console.error('Error listening to client_feedback:', e);
    }
  }, [activeClient?.id]);

  // Real-time Client Incident Reports Listener (scoped across all franchise branches when activeClient.isFranchise)
  useEffect(() => {
    if (!activeClient?.id) return;
    let isCancelled = false;
    const targetIds = activeClient.isFranchise && franchiseBranchIds.length > 0 ? franchiseBranchIds : [activeClient.id];
    const chunks: string[][] = [];
    for (let i = 0; i < targetIds.length; i += 10) {
      chunks.push(targetIds.slice(i, i + 10));
    }
    const chunkMaps = new Map<number, ClientReport[]>();
    const unsubs: (() => void)[] = [];

    const flush = () => {
      if (isCancelled) return;
      const merged = new Map<string, ClientReport>();
      chunkMaps.forEach((arr) => arr.forEach((item) => { if (item.id) merged.set(item.id, item); }));
      const list = Array.from(merged.values()).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setClientReports(list);
    };

    chunks.forEach((chunkIds, idx) => {
      try {
        const q = query(collection(db, 'client_reports'), where('clientId', 'in', chunkIds), limit(200));
        const unsub = onSnapshot(q, (snapshot) => {
          const rows: ClientReport[] = [];
          snapshot.forEach((docSnap) => rows.push({ id: docSnap.id, ...docSnap.data() } as ClientReport));
          chunkMaps.set(idx, rows);
          flush();
        }, (err) => {
          console.warn('Firestore client_reports error:', err);
        });
        unsubs.push(unsub);
      } catch (e) {
        console.error('Error listening to client_reports:', e);
      }
    });

    return () => {
      isCancelled = true;
      unsubs.forEach((u) => u());
    };
  }, [activeClient?.id, activeClient?.isFranchise, franchiseBranchIds.join('|')]);

  // Single-branch scoped views for branch-level tabs (keeping full arrays available for FranchiseOverviewDashboard)
  const branchServiceRequests = React.useMemo(() => {
    if (!activeClient?.id) return [];
    const activeIdUpper = activeClient.id.trim().toUpperCase();
    return serviceRequests.filter((r) => (r.clientId || '').trim().toUpperCase() === activeIdUpper);
  }, [serviceRequests, activeClient?.id]);

  const branchClientReports = React.useMemo(() => {
    if (!activeClient?.id) return [];
    const activeIdUpper = activeClient.id.trim().toUpperCase();
    return clientReports.filter((r) => (r.clientId || '').trim().toUpperCase() === activeIdUpper);
  }, [clientReports, activeClient?.id]);

  // Strictly matches logs belonging to the currently selected activeClient branch
  const isLogForActiveClient = React.useCallback((log: ServiceLog) => {
    if (!activeClient || !log) return false;

    const activeCid = (activeClient.id || '').trim().toUpperCase();
    const activeCidRawNum = activeCid.replace(/^CL[-_\s]*/i, '').replace(/[-_\s]/g, '');

    const logCid = (log.clientId || '').trim().toUpperCase();
    const logCidRawNum = logCid.replace(/^CL[-_\s]*/i, '').replace(/[-_\s]/g, '');

    if (logCid && activeCid) {
      if (logCid === activeCid) return true;
      if (logCidRawNum && activeCidRawNum && logCidRawNum === activeCidRawNum) return true;
    }

    if (logCid && activeCid && logCid !== activeCid) {
      const isOtherKnownBranch = effectiveClients.some(c => {
        if (c.id === activeClient.id) return false;
        const cId = (c.id || '').trim().toUpperCase();
        const cRawNum = cId.replace(/^CL[-_\s]*/i, '').replace(/[-_\s]/g, '');
        return cId === logCid || (cRawNum && logCidRawNum && cRawNum === logCidRawNum);
      });
      if (isOtherKnownBranch) return false;
    }

    const logName = (log.clientName || '').trim().toLowerCase();
    if (logName) {
      const activeBranchName = (activeClient.branchName || '').trim().toLowerCase();
      const activeName = (activeClient.name || '').trim().toLowerCase();
      const activeNameAr = (activeClient.nameAr || '').trim().toLowerCase();

      if (activeBranchName) {
        if (logName.includes(activeBranchName) || activeBranchName.includes(logName)) {
          return true;
        }
        const otherBranchNames = franchiseBranches
          .filter(b => b.id !== activeClient.id && b.branchName)
          .map(b => b.branchName!.trim().toLowerCase());
        const matchesOtherBranch = otherBranchNames.some(obName => obName.length > 2 && logName.includes(obName));
        if (matchesOtherBranch) {
          return false;
        }
      }

      if (activeName && logName === activeName) return true;
      if (activeNameAr && logName === activeNameAr) return true;
    }

    return false;
  }, [activeClient, effectiveClients, franchiseBranches]);

  // Matches logs belonging to ANY branch of the franchise (so FranchiseOverviewDashboard always receives full multi-branch telemetry)
  const isLogForFranchiseOrActiveClient = React.useCallback((log: ServiceLog) => {
    if (isLogForActiveClient(log)) return true;
    if (!activeClient?.isFranchise || !log) return false;

    const logCid = (log.clientId || '').trim().toUpperCase();
    const logCidRawNum = logCid.replace(/^CL[-_\s]*/i, '').replace(/[-_\s]/g, '');
    if (logCid && franchiseBranchIds.some((bid) => {
      const bCid = bid.trim().toUpperCase();
      const bRawNum = bCid.replace(/^CL[-_\s]*/i, '').replace(/[-_\s]/g, '');
      return logCid === bCid || (logCidRawNum && bRawNum && logCidRawNum === bRawNum);
    })) {
      return true;
    }
    const logName = (log.clientName || '').trim().toLowerCase();
    if (logName) {
      return franchiseBranches.some((b) => {
        const bn = (b.branchName || '').trim().toLowerCase();
        const nm = (b.name || '').trim().toLowerCase();
        return (bn && logName === bn) || (nm && logName === nm);
      });
    }
    return false;
  }, [isLogForActiveClient, activeClient?.isFranchise, franchiseBranchIds, franchiseBranches]);

  // Real-time Service Logs Listener for Client Portal (always hydrates all franchise branches when activeClient.isFranchise)
  useEffect(() => {
    if (!activeClient?.id) return;
    let isCancelled = false;

    try {
      const activeCid = (activeClient.id || '').trim();
      if (!activeCid) return;

      const resultMap = new Map<string, ServiceLog>();
      const mergeIntoResultMap = (incoming: ServiceLog) => {
        if (!incoming?.id) return;
        const existing = resultMap.get(incoming.id);
        resultMap.set(incoming.id, existing ? mergeLogWithPreservedMedia(incoming, existing) : incoming);
      };

      const syncMem = getSyncMemoryLogs(activeCid);
      if (syncMem && syncMem.length > 0) {
        syncMem.forEach(mergeIntoResultMap);
        setRealtimePortalLogs(Array.from(resultMap.values()));
        setIsSyncingLogs(false);
      }

      getFastClientLogs(activeCid).then((fastLogs) => {
        if (isCancelled) return;
        if (fastLogs && fastLogs.length > 0) {
          fastLogs.forEach(mergeIntoResultMap);
          setRealtimePortalLogs(Array.from(resultMap.values()));
          setIsSyncingLogs(false);
        }
      }).catch(() => {});

      if (!realtimePortalLogs || realtimePortalLogs.length === 0) {
        try {
          const cached = localStorage.getItem(`wingi_cached_service_logs_${activeCid}`) || localStorage.getItem('wingi_cached_service_logs');
          if (cached) {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed) && parsed.length > 0) {
              parsed.forEach((l: ServiceLog) => {
                if (l?.id && isLogForFranchiseOrActiveClient(l)) {
                  mergeIntoResultMap(l);
                }
              });
              if (resultMap.size > 0) {
                setRealtimePortalLogs(Array.from(resultMap.values()));
                setIsSyncingLogs(false);
              }
            }
          }
        } catch (e) {}
      }

      const buildVariantsForId = (cid: string) => {
        const clean = (cid || '').trim();
        if (!clean) return [];
        const rawN = clean.replace(/^CL[-_\s]*/i, '').replace(/[-_\s]/g, '');
        return [
          clean,
          clean.toLowerCase(),
          clean.toUpperCase(),
          clean.replace(/[-_\s]/g, ''),
          rawN,
          rawN ? `CL_${rawN}` : '',
          rawN ? `CL-${rawN}` : '',
          rawN ? `CL${rawN}` : '',
        ].filter(Boolean);
      };

      const idSeedList =
        activeClient.isFranchise && franchiseBranchIds.length > 0
          ? franchiseBranchIds
          : [activeCid];

      const possibleIds = Array.from(new Set(idSeedList.flatMap(buildVariantsForId))) as string[];

      const logsCol = collection(db, 'service_logs');
      const unsubscribers: (() => void)[] = [];

      if (serviceLogs && serviceLogs.length > 0) {
        serviceLogs.forEach(l => {
          if (l.id && isLogForFranchiseOrActiveClient(l)) {
            mergeIntoResultMap(l);
          }
        });
        if (resultMap.size > 0) {
          setRealtimePortalLogs(Array.from(resultMap.values()));
          setIsSyncingLogs(false);
        }
      }

      const publishLogs = async () => {
        const rawList = Array.from(resultMap.values());
        const list = await mergePreserveMediaLogs(rawList);
        if (isCancelled) return;
        list.forEach(mergeIntoResultMap);
        const published = Array.from(resultMap.values());
        setRealtimePortalLogs(published);
        setIsSyncingLogs(false);
        void saveFastClientLogs(activeCid, published.filter(isLogForFranchiseOrActiveClient));
        try {
          localStorage.setItem(`wingi_cached_service_logs_${activeCid}`, JSON.stringify(published));
        } catch (e) {}
      };

      const idChunks: string[][] = [];
      for (let i = 0; i < possibleIds.length; i += 10) {
        idChunks.push(possibleIds.slice(i, i + 10));
      }

      const candidateNames = activeClient.isFranchise
        ? Array.from(
            new Set(
              franchiseBranches
                .flatMap((b) => [b.name, b.branchName, b.nameAr])
                .map((n) => (n || '').trim())
                .filter(Boolean)
            )
          ).slice(0, 12)
        : Array.from(
            new Set([activeClient.name, activeClient.branchName, activeClient.nameAr].map((n) => (n || '').trim()).filter(Boolean))
          );

      // Safe paginated/chunked initial fetch that resists 128 MiB query memory errors & media stripping
      void fetchClientServiceLogsSafe({
        clientIds: possibleIds,
        clientNames: candidateNames,
        matchFn: isLogForFranchiseOrActiveClient,
      }).then((safeLogs) => {
        if (isCancelled || safeLogs.length === 0) return;
        safeLogs.forEach(mergeIntoResultMap);
        void publishLogs();
      }).catch((e) => {
        console.warn('Initial safe client log fetch warning (non-fatal):', e);
      });

      let triggeredMemorySafeRecovery = false;
      const handleListenerMemoryFallback = (err: any) => {
        if (isCancelled || triggeredMemorySafeRecovery) return;
        if (isFirestoreMemoryLimitError(err)) {
          triggeredMemorySafeRecovery = true;
          void fetchClientServiceLogsSafe({
            clientIds: possibleIds,
            clientNames: candidateNames,
            matchFn: isLogForFranchiseOrActiveClient,
          }).then((safeLogs) => {
            if (isCancelled || safeLogs.length === 0) return;
            safeLogs.forEach(mergeIntoResultMap);
            void publishLogs();
          });
        }
      };

      idChunks.forEach((chunkIds) => {
        const inQuery = query(logsCol, where('clientId', 'in', chunkIds), limit(300));
        const unsubIn = onSnapshot(
          inQuery,
          (snapshot) => {
            if (isCancelled) return;
            snapshot.forEach((docSnap) => {
              const data = docSnap.data() as Omit<ServiceLog, 'id'>;
              const logItem = { id: docSnap.id, ...data };
              if (isLogForFranchiseOrActiveClient(logItem)) {
                mergeIntoResultMap(logItem);
              }
            });
            void publishLogs();
          },
          (err) => {
            console.warn('Firestore service_logs in-query error:', err);
            handleListenerMemoryFallback(err);
            setIsSyncingLogs(false);
          }
        );
        unsubscribers.push(unsubIn);
      });

      candidateNames.forEach((targetName) => {
        const nameQuery = query(logsCol, where('clientName', '==', targetName), limit(200));
        const unsubName = onSnapshot(
          nameQuery,
          (snapshot) => {
            if (isCancelled) return;
            snapshot.forEach((docSnap) => {
              const data = docSnap.data() as Omit<ServiceLog, 'id'>;
              const logItem = { id: docSnap.id, ...data };
              if (isLogForFranchiseOrActiveClient(logItem)) {
                mergeIntoResultMap(logItem);
              }
            });
            void publishLogs();
          },
          (err) => {
            console.warn('Firestore service_logs name-query error:', err);
            handleListenerMemoryFallback(err);
          }
        );
        unsubscribers.push(unsubName);
      });

      const timer = setTimeout(() => {
        if (!isCancelled) {
          setIsSyncingLogs(false);
        }
      }, 800);

      return () => {
        isCancelled = true;
        clearTimeout(timer);
        unsubscribers.forEach(u => u());
      };
    } catch (e) {
      console.error('Error listening to service_logs in ClientPortal:', e);
      setIsSyncingLogs(false);
    }
  }, [activeClient?.id, activeClient?.isFranchise, franchiseBranchIds.join('|'), isLogForFranchiseOrActiveClient]);

  // Submit Feedback Handler
  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClient?.id) return;
    setIsSubmittingFeedback(true);
    setFeedbackSuccessMsg(null);

    try {
      const fbId = `FB-${Math.floor(100000 + Math.random() * 900000)}`;
      const newFb: ClientFeedback = {
        clientId: activeClient.id,
        clientName: activeClient.name,
        rating: feedbackRating,
        serviceType: feedbackServiceType,
        tags: feedbackTags,
        comments: feedbackComments,
        requestCallback: feedbackRequestCallback,
        createdAt: new Date().toISOString()
      };

      await setDoc(doc(db, 'client_feedback', fbId), newFb);
      const fbMsg = language === 'ar'
        ? 'تم استلام تقييمك وملاحظاتك بنجاح! نشكرك على التعامل مع وينجي كونيكت.'
        : 'Thank you! Your rating and feedback have been recorded successfully.';
      setFeedbackSuccessMsg(fbMsg);
      showAppToast(fbMsg, 'success');
      setFeedbackComments('');
      setFeedbackRequestCallback(false);
    } catch (err: any) {
      console.error('Submit Feedback Error:', err);
      showAppToast(language === 'ar' ? 'تعذر إرسال التقييم، يرجى المحاولة مجدداً.' : 'Failed to submit feedback.', 'error');
      handleFirestoreError(err, OperationType.CREATE, 'client_feedback');
    } finally {
      setIsSubmittingFeedback(false);
    }
  };

  // Submit Incident Report Handler
  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClient?.id) return;
    setIsSubmittingReport(true);
    setReportSuccessMsg(null);

    try {
      const repId = `REP-${Math.floor(100000 + Math.random() * 900000)}`;
      const newRep: ClientReport = {
        clientId: activeClient.id,
        clientName: activeClient.name,
        issueCategory: reportCategory,
        severity: reportSeverity,
        description: reportDescription,
        photoUrl: reportPhoto || undefined,
        contactPhone: activeClient.phone,
        location: activeClient.location,
        status: 'open',
        createdAt: new Date().toISOString()
      };

      await setDoc(doc(db, 'client_reports', repId), newRep);

      // Auto-trigger a High Priority Service Request for urgent dispatch
      const reqId = `REQ-${Math.floor(100000 + Math.random() * 900000)}`;
      const autoReq: ServiceRequest = {
        clientId: activeClient.id,
        clientName: activeClient.name,
        branchName: activeClient.branchName || '',
        location: activeClient.location,
        serviceType: 'Emergency Drain Unblocking',
        priority: reportSeverity === 'critical' || reportSeverity === 'high' ? 'emergency' : 'urgent',
        preferredDate: new Date().toISOString().split('T')[0],
        preferredTimeSlot: 'Immediate Emergency Dispatch',
        contactPerson: activeClient.name,
        contactPhone: activeClient.phone,
        notes: `[CLIENT INCIDENT REPORT - ${reportCategory}] ${reportDescription}`,
        status: 'pending',
        createdAt: new Date().toISOString()
      };
      await setDoc(doc(db, 'service_requests', reqId), autoReq);

      const repMsg = language === 'ar'
        ? `تم تقديم البلاغ بنجاح برقم مرجعي (${repId})، وتم إنشاء طلب خدمة طارئة رقم (${reqId}) للبدء الفوري!`
        : `Incident report filed successfully (Ref: ${repId}). Emergency service request (${reqId}) generated!`;
      setReportSuccessMsg(repMsg);
      showAppToast(repMsg, 'success');
      setReportDescription('');
      setReportPhoto(null);
    } catch (err: any) {
      console.error('Submit Report Error:', err);
      showAppToast(language === 'ar' ? 'تعذر إرسال البلاغ، يرجى المحاولة مجدداً.' : 'Failed to file incident report.', 'error');
      handleFirestoreError(err, OperationType.CREATE, 'client_reports');
    } finally {
      setIsSubmittingReport(false);
    }
  };

  // Handle Send AI Assistant Message
  const handleSendAiMessage = async (textToSend?: string) => {
    const queryText = (textToSend || chatInput).trim();
    if (!queryText || isAiThinking || !activeClient?.id) return;

    const userMsgId = `msg-${Date.now()}`;
    const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const userMsg: ClientChatMessage = {
      id: userMsgId,
      sender: 'user',
      text: queryText,
      timestamp: timeStr
    };

    setChatMessages(prev => [...prev, userMsg]);
    if (!textToSend) setChatInput('');
    setIsAiThinking(true);

    try {
      const res = await fetch('/api/client/ai-assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userMessage: queryText,
          chatHistory: chatMessages.map(m => ({
            role: m.sender === 'user' ? 'user' : 'model',
            text: m.text
          })),
          clientContext: {
            name: activeClient.name,
            location: activeClient.location,
            phone: activeClient.phone,
            contractStatus: activeClient.status,
            outstandingBalance: outstandingBalance,
            nextServiceDate: formatDateDDMMYYYY(getEffectiveServiceLogDate([...clientLogs].filter(isSavedAndLoggedVisit).sort(compareServiceLogsByDateDesc)[0]), 'As per monthly schedule')
          },
          language: language
        })
      });

      const data = await res.json();
      let actionInfo: any = null;

      if (data.action && activeClient.id) {
        const act = data.action;
        if (act.type === 'create_service_request') {
          const reqId = `REQ-${Math.floor(100000 + Math.random() * 900000)}`;
          const newReq: ServiceRequest = {
            clientId: activeClient.id,
            clientName: activeClient.name,
            branchName: activeClient.branchName || '',
            location: activeClient.location,
            serviceType: act.data?.serviceType || 'Grease Trap Cleaning & Pumping',
            priority: act.data?.priority || 'regular',
            preferredDate: act.data?.preferredDate || new Date().toISOString().split('T')[0],
            preferredTimeSlot: act.data?.preferredTimeSlot || 'Morning (08:00 - 12:00)',
            contactPerson: activeClient.phoneTitle || activeClient.name,
            contactPhone: activeClient.phone,
            notes: `[AI Assistant Booking] ${act.data?.notes || ''}`,
            status: 'pending',
            createdAt: new Date().toISOString()
          };
          await setDoc(doc(db, 'service_requests', reqId), newReq);
          actionInfo = {
            type: 'create_service_request',
            refId: reqId,
            details: language === 'ar' ? `تم حجز طلب الخدمة رقم ${reqId}` : `Booked Service Request ${reqId}`
          };
        } else if (act.type === 'submit_feedback') {
          const fbId = `FB-${Date.now()}`;
          const newFb: ClientFeedback = {
            clientId: activeClient.id,
            clientName: activeClient.name,
            rating: Number(act.data?.rating) || 5,
            serviceType: 'AI Chat Assistant',
            comments: act.data?.comments || queryText,
            createdAt: new Date().toISOString()
          };
          await setDoc(doc(db, 'client_feedback', fbId), newFb);
          actionInfo = {
            type: 'submit_feedback',
            refId: fbId,
            details: language === 'ar' ? `تم تسجيل تقييمك (${newFb.rating} نجوم)` : `Recorded ${newFb.rating}-Star Rating`
          };
        } else if (act.type === 'submit_incident_report') {
          const repId = `REP-${Date.now()}`;
          const newRep: ClientReport = {
            clientId: activeClient.id,
            clientName: activeClient.name,
            issueCategory: act.data?.issueCategory || 'Emergency Drain / Overflow',
            severity: act.data?.severity || 'high',
            description: act.data?.description || queryText,
            contactPhone: activeClient.phone,
            location: activeClient.location,
            status: 'open',
            createdAt: new Date().toISOString()
          };
          await setDoc(doc(db, 'client_reports', repId), newRep);

          // Trigger emergency dispatch request
          const reqId = `REQ-${Math.floor(100000 + Math.random() * 900000)}`;
          await setDoc(doc(db, 'service_requests', reqId), {
            clientId: activeClient.id,
            clientName: activeClient.name,
            location: activeClient.location,
            serviceType: 'Emergency Drain Unblocking',
            priority: 'emergency',
            preferredDate: new Date().toISOString().split('T')[0],
            preferredTimeSlot: 'Immediate Dispatch',
            contactPerson: activeClient.name,
            contactPhone: activeClient.phone,
            notes: `[AI EMERGENCY REPORT] ${newRep.description}`,
            status: 'pending',
            createdAt: new Date().toISOString()
          });

          actionInfo = {
            type: 'submit_incident_report',
            refId: repId,
            details: language === 'ar' ? `تم إرسال بلاغ الطوارئ رقم ${repId}` : `Filed Emergency Incident ${repId}`
          };
        }
      }

      const aiMsg: ClientChatMessage = {
        id: `ai-${Date.now()}`,
        sender: 'ai',
        text: data.reply || (language === 'ar' ? 'يسعدني تقديم المساعدة دائماً!' : 'I am happy to assist you!'),
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        actionInfo: actionInfo
      };

      setChatMessages(prev => [...prev, aiMsg]);
    } catch (err) {
      console.error('AI Chat Assistant error:', err);
      setChatMessages(prev => [...prev, {
        id: `err-${Date.now()}`,
        sender: 'ai',
        text: language === 'ar'
          ? 'عذراً، حدث خطأ أثناء التواصل مع المساعد الذكي. الرجاء المحاولة مرة أخرى.'
          : 'Sorry, I encountered a temporary issue. Please try sending your message again.',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      }]);
    } finally {
      setIsAiThinking(false);
    }
  };

  // Submit Service Request Handler
  const handleSubmitServiceRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClient) return;
    setReqErrorMsg(null);
    setReqSuccessMsg(null);
    setIsSubmittingReq(true);

    try {
      const newReqId = `REQ-${Math.floor(100000 + Math.random() * 900000)}`;
      const newReq: ServiceRequest = {
        clientId: activeClient.id || '',
        clientName: activeClient.name,
        branchName: activeClient.branchName || '',
        location: activeClient.location,
        serviceType: reqServiceType,
        priority: reqPriority,
        preferredDate: reqDate,
        preferredTimeSlot: reqTimeSlot,
        contactPerson: reqContactPerson,
        contactPhone: reqContactPhone,
        notes: reqNotes,
        status: 'pending',
        createdAt: new Date().toISOString()
      };

      const reqRef = doc(db, 'service_requests', newReqId);
      await setDoc(reqRef, newReq);

      setSubmittedReqRef(newReqId);
      const reqOkMsg = language === 'ar'
        ? `تم إرسال طلب الخدمة بنجاح برقم المرجعية (${newReqId})!`
        : `Service request submitted successfully! Reference Code: ${newReqId}`;
      setReqSuccessMsg(reqOkMsg);
      showAppToast(reqOkMsg, 'success');
      setReqNotes('');
    } catch (err) {
      console.error('Error submitting service request:', err);
      const reqErr = language === 'ar'
        ? 'تعذر إرسال الطلب، يرجى المحاولة لاحقاً.'
        : 'Failed to submit request. Please try again.';
      setReqErrorMsg(reqErr);
      showAppToast(reqErr, 'error');
      handleFirestoreError(err, OperationType.WRITE, 'service_requests');
    } finally {
      setIsSubmittingReq(false);
    }
  };

  // Dispatch WhatsApp Notification for Service Request
  const handleSendWhatsAppNotification = (reqId: string, type: string, date: string, timeSlot: string, priority: string, notes: string) => {
    const branchInfo = activeClient?.branchName ? ` (Branch: ${activeClient.branchName})` : '';
    const text = language === 'ar'
      ? `📌 *طلب خدمة جديد - Wingi Connect* 🚚\n\n` +
        `• *رقم المرجعية:* \`${reqId}\`\n` +
        `• *العميل:* ${activeClient?.name}${branchInfo}\n` +
        `• *نوع الخدمة:* ${type}\n` +
        `• *الأولوية:* ${priority === 'emergency' ? '🚨 طوارئ عاجلة' : priority === 'urgent' ? '⚡ عاجل' : '📅 عادي'}\n` +
        `• *التاريخ المطلوب:* ${formatDateDDMMYYYY(date, date)} (${timeSlot})\n` +
        `• *الموقع:* ${activeClient?.location || 'Al Ain'}\n` +
        `• *مسؤول التواصل:* ${reqContactPerson} (${reqContactPhone})\n` +
        (notes ? `• *ملاحظات:* ${notes}\n` : '') +
        `\nيرجى تأكيد جدول الخدمة والاستجابة للطلب.`
      : `📌 *NEW SERVICE REQUEST - Wingi Connect* 🚚\n\n` +
        `• *Reference Code:* \`${reqId}\`\n` +
        `• *Client Name:* ${activeClient?.name}${branchInfo}\n` +
        `• *Service Type:* ${type}\n` +
        `• *Priority Level:* ${priority === 'emergency' ? '🚨 EMERGENCY' : priority === 'urgent' ? '⚡ URGENT' : '📅 REGULAR'}\n` +
        `• *Requested Date:* ${formatDateDDMMYYYY(date, date)} (${timeSlot})\n` +
        `• *Site Location:* ${activeClient?.location || 'Al Ain'}\n` +
        `• *Site Contact:* ${reqContactPerson} (${reqContactPhone})\n` +
        (notes ? `• *Special Notes:* ${notes}\n` : '') +
        `\nPlease confirm service scheduling and dispatch assignment.`;

    const encoded = encodeURIComponent(text);
    window.open(`https://wa.me/?text=${encoded}`, '_blank');
  };

  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;

  // Real-time client portal presence updates (debounced on tab switches, 60s heartbeat)
  useEffect(() => {
    if (!activeClient || !activeClient.id) return;

    const presenceRef = doc(db, 'online_presence', activeClient.id);
    let isDisposed = false;

    const updatePresence = async (statusValue: 'online' | 'offline') => {
      if (isDisposed && statusValue === 'online') return;
      if (statusValue === 'online' && (typeof navigator !== 'undefined' && !navigator.onLine)) return;
      if (statusValue === 'online' && typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      try {
        const safeClientName = (activeClient.name || '').trim().slice(0, 200) || 'Client Portal User';
        const tabCode = String(activeTabRef.current || 'overview').toUpperCase();
        await setDoc(presenceRef, {
          name: safeClientName,
          role: 'client',
          lastActive: new Date().toISOString().slice(0, 64),
          currentTab: tabCode.slice(0, 120),
          currentActivity: (statusValue === 'offline' ? 'Offline' : `Tab: ${tabCode}`).slice(0, 280),
          status: statusValue
        });
      } catch (err) {
        console.warn('Failed to update client presence:', err);
      }
    };

    const initTimer = setTimeout(() => {
      void updatePresence('online');
    }, 600);

    const interval = setInterval(() => {
      void updatePresence('online');
    }, 60000);

    return () => {
      isDisposed = true;
      clearTimeout(initTimer);
      clearInterval(interval);
      void updatePresence('offline');
    };
  }, [activeClient?.id]);

  // Debounced activity label update on tab switch without resetting online status
  useEffect(() => {
    if (!activeClient || !activeClient.id) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const presenceRef = doc(db, 'online_presence', activeClient.id);
    const timer = setTimeout(() => {
      const safeClientName = (activeClient.name || '').trim().slice(0, 200) || 'Client Portal User';
      const tabCode = String(activeTab || 'overview').toUpperCase();
      void setDoc(presenceRef, {
        name: safeClientName,
        role: 'client',
        lastActive: new Date().toISOString().slice(0, 64),
        currentTab: tabCode.slice(0, 120),
        currentActivity: `Tab: ${tabCode}`.slice(0, 280),
        status: 'online'
      }).catch(() => {});
    }, 800);
    return () => clearTimeout(timer);
  }, [activeClient?.id, activeTab]);

  const selectClient = (client: Client) => {
    setActiveClient(client);
    if (rememberMe) {
      localStorage.setItem('wingi_portal_client_id', client.id || '');
      localStorage.setItem('wingi_portal_remember_me', 'true');
    } else {
      localStorage.removeItem('wingi_portal_client_id');
      localStorage.setItem('wingi_portal_remember_me', 'false');
    }
    setSearchError(null);
    setSearchTerm('');
    setClientIdInput('');
    setPasscodeInput('');
    setShowDropdown(false);
  };

  const handleLogout = () => {
    const prevClientId = activeClient?.id;
    appliedPreferredLangClientIdRef.current = null;
    setActiveClient(null);
    setSelectedLoginCandidate(null);
    setPendingFranchiseBanner(null);
    setIsFranchiseOverviewMode(false);
    setSelectedCertificateLog(null);
    setCertificateClientOverride(null);
    setQrClientOverride(null);
    if (typeof window !== 'undefined') {
      if (prevClientId) {
        sessionStorage.removeItem(`wingi_portal_lang_manual_${prevClientId}`);
      }
      sessionStorage.removeItem('wingi_portal_franchise_overview_mode');
      sessionStorage.removeItem('wingi_portal_franchise_branch_chosen');
      sessionStorage.removeItem('wingi_portal_auth_token');
      sessionStorage.removeItem('wingi_portal_verified_client_id');
      sessionStorage.removeItem('wingi_portal_magic_token');
      localStorage.removeItem('wingi_portal_client_id');
      localStorage.removeItem('wingi_portal_remember_client_id');
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('franchise');
        url.searchParams.delete('franchiseId');
        url.searchParams.delete('franchiseName');
        url.searchParams.delete('client');
        url.searchParams.delete('clientId');
        url.searchParams.delete('cid');
        url.searchParams.delete('token');
        window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
      } catch (_) {}
    }
    setClientIdentifierInput('');
    setClientPasscodeInput('');
    setShowLoginPasscode(false);
    setPortalAuthError(null);
    setPortalAuthSuccess(null);
    setClientIdInput('');
    setPasscodeInput('');
    setSearchTerm('');
    setActiveTab('home');
    setShowPasscode(false);
    setNewPasscode('');
    setPasscodeSuccess(null);
    setPasscodeError(null);
  };

  const handleSaveAccountSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClient || !activeClient.id) return;

    const trimmedName = editName.trim();
    const trimmedPhone = editPhone.trim();
    const trimmedLocation = editLocation.trim();
    const trimmedPasscode = editPasscode.trim().toUpperCase();

    if (!trimmedName || !trimmedPhone || !trimmedLocation || !trimmedPasscode) {
      setAccountError(language === 'ar' ? 'خطأ: جميع الحقول المطلوبة إلزامية.' : 'Error: All fields are required.');
      return;
    }

    if (!/^\d{4}$/.test(trimmedPasscode)) {
      setAccountError(language === 'ar' ? 'خطأ: يجب أن يتكون رمز الدخول من 4 أرقام فقط (0-9).' : 'Error: Passcode must be exactly 4 digits (0-9).');
      return;
    }

    // Check passcode uniqueness outside sibling branches when updating across franchise or single branch
    let isPasscodeUnique = !effectiveClients.some(c => {
      if (c.id === activeClient.id) return false;
      if (applyPinToAllBranches && franchiseBranchIds.includes(c.id || '')) return false;
      return (c.passcode || '1111') === trimmedPasscode;
    });
    if (isPasscodeUnique) {
      try {
        const dupSnap = await getDocs(query(collection(db, 'clients'), where('passcode', '==', trimmedPasscode), limit(5)));
        dupSnap.forEach((d) => {
          if (d.id !== activeClient.id && !(applyPinToAllBranches && franchiseBranchIds.includes(d.id))) {
            isPasscodeUnique = false;
          }
        });
      } catch (_) {}
    }
    if (!isPasscodeUnique) {
      setAccountError(
        language === 'ar'
          ? 'هذا الرمز مستخدم بالفعل لدى منشأة أخرى. يرجى اختيار رمز مكون من 4 أرقام مختلفة.'
          : 'Error: This passcode is already in use by another client. Please choose a different 4-digit passcode.'
      );
      return;
    }

    setIsSavingAccount(true);
    setAccountError(null);
    setAccountSuccess(null);

    try {
      const clientRef = doc(db, 'clients', activeClient.id);
      const updateData: Partial<Client> = {
        name: trimmedName,
        phone: trimmedPhone,
        location: trimmedLocation,
        passcode: trimmedPasscode,
        preferredLanguage: editPreferredLanguage,
      };

      if (editLat !== undefined) updateData.latitude = Number(editLat);
      if (editLng !== undefined) updateData.longitude = Number(editLng);

      await updateDoc(clientRef, updateData);

      // Only propagate passcode across sibling franchise branches when explicitly opted in
      if (activeClient.isFranchise && applyPinToAllBranches && franchiseBranches.length > 1) {
        const otherBranches = franchiseBranches.filter((b) => b.id && b.id !== activeClient.id);
        await Promise.all(
          otherBranches.map((b) => updateDoc(doc(db, 'clients', b.id!), { passcode: trimmedPasscode }))
        );
      }

      if (typeof window !== 'undefined') {
        sessionStorage.removeItem(`wingi_portal_lang_manual_${activeClient.id}`);
      }
      appliedPreferredLangClientIdRef.current = activeClient.id;
      setLanguage(editPreferredLanguage);

      const updatedClient = {
        ...activeClient,
        ...updateData,
      };
      setActiveClient(updatedClient);
      const accMsg = activeClient.isFranchise && applyPinToAllBranches && franchiseBranches.length > 1
        ? language === 'ar'
          ? 'تم حفظ بيانات الفرع وتطبيق رمز الدخول الجديد على جميع فروع الامتياز.'
          : 'Branch details saved and new PIN applied across all franchise branches.'
        : language === 'ar'
          ? 'تم حفظ إعدادات هذا الفرع بنجاح.'
          : 'Branch account settings have been saved successfully.';
      setAccountSuccess(accMsg);
      showAppToast(accMsg, 'success');
    } catch (err) {
      console.error('Failed to update account settings:', err);
      const accErr = language === 'ar'
        ? 'تعذر حفظ الإعدادات. يرجى التحقق من الاتصال بالإنترنت والمحاولة مجدداً.'
        : 'Failed to save settings. Please check your network connection and try again.';
      setAccountError(accErr);
      showAppToast(accErr, 'error');
      handleFirestoreError(err, OperationType.UPDATE, `clients/${activeClient.id}`);
    } finally {
      setIsSavingAccount(false);
    }
  };

  // Contract e-signature access gate: true whenever client requires e-signature and has not signed yet
  const requiresContractSignature = Boolean(
    activeClient &&
    activeClient.contractIsAlreadySigned === false &&
    !activeClient.contractClientSignature
  );

  const handleSubmitContractSignature = async () => {
    if (!activeClient || !activeClient.id) return;

    if (!portalClientSignature) {
      setContractSignError(
        language === 'ar'
          ? 'يرجى رسم توقيع ممثل العميل أولاً.'
          : 'Please draw your signature first before submitting.'
      );
      return;
    }
    if (!portalClientSigneeName.trim()) {
      setContractSignError(
        language === 'ar'
          ? 'يرجى إدخال الاسم الكامل للموقع.'
          : 'Please enter your full name.'
      );
      return;
    }

    setIsSavingContractSignatures(true);
    setContractSignError(null);
    setContractSignSuccess(null);

    try {
      const clientRef = doc(db, 'clients', activeClient.id);
      const signedAtIso = new Date().toISOString();

      const updateData: Partial<Client> = {
        contractClientSignature: portalClientSignature,
        contractClientSigneeName: portalClientSigneeName.trim(),
        contractOMSignature: portalOMSignature || activeClient.contractOMSignature || undefined,
        contractOMSigneeName: portalOMSigneeName.trim() || activeClient.contractOMSigneeName || '',
        contractSignedAt: signedAtIso,
        status: activeClient.status && activeClient.status !== 'pending' ? activeClient.status : 'active',
      };

      await updateDoc(clientRef, updateData);

      // Update local state & fast storage so portal unlocks immediately
      const updatedClient = {
        ...activeClient,
        ...updateData,
      };
      saveFastClient(updatedClient);
      setActiveClient(updatedClient);
      setContractSignSuccess(
        language === 'ar'
          ? 'تم اعتماد توقيعك بنجاح! تم فتح الوصول الكامل لبوابة العميل.'
          : 'Signature saved! Your contract is signed and portal access is now unlocked.'
      );
      showAppToast(
        language === 'ar'
          ? 'تم توقيع العقد بنجاح وفتح بوابة العميل!'
          : 'Contract signed! Welcome to your Client Portal.',
        'success'
      );
    } catch (err) {
      console.error('Failed to submit contract signature:', err);
      setContractSignError(
        language === 'ar'
          ? 'تعذر حفظ التوقيع. يرجى التحقق من الاتصال بالإنترنت والمحاولة مرة أخرى.'
          : 'Failed to record signature. Please check your internet connection.'
      );
    } finally {
      setIsSavingContractSignatures(false);
    }
  };

  const handlePayInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInvoice || !selectedInvoice.id) return;

    setIsPaying(true);
    
    // Simulate payment transaction network latency
    setTimeout(async () => {
      try {
        const recordRef = doc(db, 'billing_records', selectedInvoice.id!);
        const todayStr = new Date().toISOString().split('T')[0];
        const scopeMeta = branchBillScopeMap.get(selectedInvoice.id!);

        if (scopeMeta && scopeMeta.isConsolidatedBranchSlice && activeClient?.id) {
          const branchShareOwed = Math.max(0, scopeMeta.branchDue - scopeMeta.branchPaid);
          const nextMasterPaid = Math.min(
            scopeMeta.masterDue,
            Math.round((scopeMeta.masterPaid + branchShareOwed) * 100) / 100
          );
          const isFullySettled = nextMasterPaid >= scopeMeta.masterDue - 0.01;
          const nextPaidBranchIds = Array.from(new Set([...scopeMeta.existingPaidBranchIds, activeClient.id]));
          const branchLabel = activeClient.branchName || activeClient.name;

          await updateDoc(recordRef, {
            amountPaid: nextMasterPaid,
            paidBranchIds: nextPaidBranchIds,
            ...(isFullySettled ? { status: 'paid', paidDate: todayStr } : {}),
            notes: `Branch payment (${branchLabel}: AED ${branchShareOwed.toFixed(2)}) via Secure Client Portal on ${todayStr}. Auth: WN-PAY-${Math.floor(100000 + Math.random() * 900000)}`
          });
        } else {
          await updateDoc(recordRef, {
            status: 'paid',
            paidDate: todayStr,
            amountPaid: selectedInvoice.amountDue,
            notes: `Paid via Secure Client Portal on ${todayStr}. Authorization token: WN-PAY-${Math.floor(100000 + Math.random() * 900000)}`
          });
        }

        setPaymentSuccess(true);
        setIsPaying(false);
        
        // Reset form inputs
        setCardName('');
        setCardNumber('');
        setCardExpiry('');
        setCardCvv('');
      } catch (err: any) {
        console.error('Payment processing failed:', err);
        showAppToast('Payment processing failed. Please check connection and try again.', 'error');
        setIsPaying(false);
        handleFirestoreError(err, OperationType.UPDATE, `billing_records/${selectedInvoice.id}`);
      }
    }, 2000);
  };

  // Combine cached serviceLogs prop with real-time Firestore portal logs & localStorage (never drop photos)
  const effectiveServiceLogs = React.useMemo(() => {
    const map = new Map<string, ServiceLog>();
    const upsertPreservingMedia = (l: ServiceLog) => {
      if (!l?.id) return;
      const existing = map.get(l.id);
      map.set(l.id, existing ? mergeLogWithPreservedMedia(l, existing) : l);
    };

    // 1. LocalStorage cached service logs (0ms instant render)
    try {
      const cachedStr = typeof window !== 'undefined' ? localStorage.getItem('wingi_cached_service_logs') : null;
      if (cachedStr) {
        const parsed = JSON.parse(cachedStr);
        if (Array.isArray(parsed)) {
          parsed.forEach(upsertPreservingMedia);
        }
      }
    } catch (e) {}

    // 2. Parent props serviceLogs
    if (serviceLogs && serviceLogs.length > 0) {
      serviceLogs.forEach(upsertPreservingMedia);
    }

    // 3. Targeted real-time portal logs from Firestore / IndexedDB
    if (realtimePortalLogs && realtimePortalLogs.length > 0) {
      realtimePortalLogs.forEach(upsertPreservingMedia);
    }

    return Array.from(map.values());
  }, [serviceLogs, realtimePortalLogs]);

  // Filter service logs for active client (or all franchise branches if enabled)
  const clientLogs = React.useMemo(() => {
    return effectiveServiceLogs.filter(isLogForActiveClient);
  }, [effectiveServiceLogs, isLogForActiveClient]);

  // Instant QR Verification & Auto Municipal Compliance Detection from URL
  useEffect(() => {
    if (typeof window === 'undefined' || !activeClient) return;
    try {
      const searchParams = new URLSearchParams(window.location.search);
      const hashParams = new URLSearchParams(window.location.hash.replace(/^#\/?/, ''));
      const isVerify = searchParams.get('verify') === '1' || hashParams.get('verify') === '1' || searchParams.get('qr_compliance') === '1';
      const targetCertId = searchParams.get('cert') || hashParams.get('cert');
      const autoDownload = searchParams.get('autoDownload') === '1';

      if (isVerify) {
        setShowInstantQrModal(true);
        if (targetCertId && clientLogs.length > 0) {
          const found = clientLogs.find(l => l.id === targetCertId);
          if (found) {
            setSelectedCertificateLog(found);
            if (autoDownload) {
              setTimeout(() => {
                downloadElementAsPdf(
                  'certificate-print-area',
                  `Cleaning_Certificate_${activeClient.name.replace(/[^a-zA-Z0-9]/g, '_')}_${getEffectiveServiceLogDate(found) || found.originalDate || 'verified'}.pdf`
                );
              }, 700);
            }
          }
        }
      }
    } catch (e) {
      console.warn('QR verification URL parse error:', e);
    }
  }, [activeClient, clientLogs]);

  // Compute & memoize compliance logs, most recent service, and monthly archive grouping (strictly by service date)
  const { sortedLogs, completedLogs, mostRecentLog, pastLogs, groupedPastLogs } = React.useMemo(() => {
    const executedOnly = clientLogs.filter(isSavedAndLoggedVisit);
    const sorted = [...executedOnly].sort(compareServiceLogsByDateDesc);

    const isCompletedLog = (log: ServiceLog) => {
      if ((log as any).isCompleted || log.clientSignature) return true;
      const st = (log.status || '').trim().toLowerCase();
      return st === 'done' || st === 'completed' || st === 'signed' || st === 'verified' || st === 'finished';
    };

    const completed = sorted.filter(isCompletedLog);
    const mostRecent = completed[0] || sorted[0] || null;

    // Apply date range filters across all logged visits using normalized service date
    const pastFiltered = sorted.filter(log => {
      const effDate = normalizeServiceDateISO(getEffectiveServiceLogDate(log));
      if (logStartDate && (!effDate || effDate < logStartDate)) return false;
      if (logEndDate && (!effDate || effDate > logEndDate)) return false;
      return true;
    });

    // Group logs strictly by canonical service month & sort archive folders newest service month first
    const monthBuckets = new Map<string, { label: string; sortKey: number; logs: ServiceLog[] }>();
    pastFiltered.forEach(log => {
      const info = getServiceLogArchiveMonthInfo(log, 'en-US');
      const existing = monthBuckets.get(info.monthKey);
      if (existing) {
        existing.logs.push(log);
      } else {
        monthBuckets.set(info.monthKey, {
          label: info.label,
          sortKey: info.sortKey,
          logs: [log],
        });
      }
    });

    const grouped: Record<string, ServiceLog[]> = {};
    Array.from(monthBuckets.values())
      .sort((a, b) => b.sortKey - a.sortKey)
      .forEach((bucket) => {
        grouped[bucket.label] = bucket.logs;
      });

    return {
      sortedLogs: sorted,
      completedLogs: completed,
      mostRecentLog: mostRecent,
      pastLogs: pastFiltered,
      groupedPastLogs: grouped
    };
  }, [clientLogs, logStartDate, logEndDate]);
  
  // Helper: locate this branch's specific line item inside a consolidated parent-company invoice
  const findBranchItemInFranchiseBill = React.useCallback((bill: BillingRecord, client: Client | null): FranchiseInvoiceBranchItem | null => {
    if (!client || !Array.isArray(bill.franchiseBranches) || bill.franchiseBranches.length === 0) return null;
    const cidNorm = (client.id || '').trim().toLowerCase();
    if (cidNorm) {
      const byId = bill.franchiseBranches.find((fb) => (fb.clientId || '').trim().toLowerCase() === cidNorm);
      if (byId) return byId;
    }
    const cBranchNorm = (client.branchName || '').trim().toLowerCase();
    const cNameNorm = (client.name || '').trim().toLowerCase();
    return (
      bill.franchiseBranches.find((fb) => {
        const fbBranch = (fb.branchName || '').trim().toLowerCase();
        const fbClient = (fb.clientName || '').trim().toLowerCase();
        if (cBranchNorm && fbBranch && fbBranch === cBranchNorm) return true;
        if (cNameNorm && fbClient && fbClient === cNameNorm) return true;
        return false;
      }) || null
    );
  }, []);

  // Filter billing records for active client; in single-branch portal mode, project consolidated parent invoices down to ONLY what that specific branch owes
  const { clientBills, branchBillScopeMap } = React.useMemo(() => {
    const activeFId = (activeClient?.franchiseId || '').trim().toLowerCase();
    const activeFName = (activeClient?.franchiseName || '').trim().toLowerCase();
    const scopedBills: BillingRecord[] = [];
    const scopeMetaMap = new Map<string, {
      masterDue: number;
      masterPaid: number;
      branchDue: number;
      branchPaid: number;
      existingPaidBranchIds: string[];
      branchItem: FranchiseInvoiceBranchItem;
      isConsolidatedBranchSlice: boolean;
    }>();

    effectiveBillingRecords.forEach(bill => {
      const branchItemMatch = findBranchItemInFranchiseBill(bill, activeClient);
      const matchesConsolidatedFranchise = Boolean(
        activeClient?.isFranchise &&
        bill.isFranchiseInvoice &&
        (
          (activeFId && (bill.franchiseId || '').trim().toLowerCase() === activeFId) ||
          (activeFName && (bill.franchiseName || '').trim().toLowerCase() === activeFName) ||
          (activeFId && (bill.clientId || '').trim().toLowerCase() === activeFId) ||
          Boolean(branchItemMatch)
        )
      );

      // Franchise HQ overview or explicit "All Branches" toggle shows all franchise bills in full
      if (isFranchiseOverviewMode || showAllBranchesBills) {
        if (
          bill.clientId === activeClient?.id ||
          matchesConsolidatedFranchise ||
          (activeClient?.isFranchise && franchiseBranchIds.includes(bill.clientId || ''))
        ) {
          scopedBills.push(bill);
        }
        return;
      }

      // Single-branch portal: isolate consolidated parent-company invoices to ONLY this specific branch's share
      if (bill.isFranchiseInvoice && (matchesConsolidatedFranchise || bill.clientId === activeClient?.id)) {
        if (Array.isArray(bill.franchiseBranches) && bill.franchiseBranches.length > 0) {
          if (!branchItemMatch) return; // This branch is not part of this consolidated invoice

          const masterDue = Math.round((Number(bill.amountDue) || 0) * 100) / 100;
          const masterPaid = Math.round((Number(bill.amountPaid) || 0) * 100) / 100;
          const branchDue = Math.round((Number(branchItemMatch.totalAmountInclVat) || 0) * 100) / 100;
          const paidBranchIds: string[] = Array.isArray((bill as any).paidBranchIds) ? (bill as any).paidBranchIds : [];

          let branchPaid = 0;
          if (
            bill.status === 'paid' ||
            (masterDue > 0 && masterPaid >= masterDue - 0.01) ||
            (activeClient?.id && paidBranchIds.includes(activeClient.id))
          ) {
            branchPaid = branchDue;
          } else if (masterPaid > 0 && masterDue > 0) {
            const allocatedToPaidBranches = bill.franchiseBranches
              .filter(fb => paidBranchIds.includes(fb.clientId))
              .reduce((s, fb) => s + (Number(fb.totalAmountInclVat) || 0), 0);
            const unattributedPaid = Math.max(0, masterPaid - allocatedToPaidBranches);
            const unpaidBranchesTotal = bill.franchiseBranches
              .filter(fb => !paidBranchIds.includes(fb.clientId))
              .reduce((s, fb) => s + (Number(fb.totalAmountInclVat) || 0), 0);
            if (unpaidBranchesTotal > 0 && unattributedPaid > 0.01) {
              branchPaid = Math.min(branchDue, Math.round((unattributedPaid * (branchDue / unpaidBranchesTotal)) * 100) / 100);
            }
          }

          const branchStatus: BillingStatus =
            branchDue > 0 && branchPaid >= branchDue - 0.01
              ? 'paid'
              : bill.status === 'late'
                ? 'late'
                : 'unpaid';

          const isVatActive = bill.paysVat !== false;
          const branchNet = branchItemMatch.netAmountExclVat !== undefined
            ? Math.round((Number(branchItemMatch.netAmountExclVat) || 0) * 100) / 100
            : (isVatActive ? Math.round((branchDue / 1.05) * 100) / 100 : branchDue);
          const branchVat = branchItemMatch.vatAmount !== undefined
            ? Math.round((Number(branchItemMatch.vatAmount) || 0) * 100) / 100
            : (isVatActive ? Math.round((branchDue - branchNet) * 100) / 100 : 0);

          const projectedBill: BillingRecord = {
            ...bill,
            amountDue: branchDue,
            amountPaid: branchPaid,
            vatAmount: branchVat,
            totalAmountExclVat: branchNet,
            status: branchStatus,
            paidDate: branchStatus === 'paid' ? (bill.paidDate || new Date().toISOString().split('T')[0]) : undefined,
            serviceName: branchItemMatch.serviceDescription || bill.serviceName,
            clientLocation: branchItemMatch.location || activeClient?.location || bill.clientLocation,
            clientPhone: branchItemMatch.phone || activeClient?.phone || bill.clientPhone,
            franchiseBranches: [branchItemMatch],
          };

          if (bill.id) {
            scopeMetaMap.set(bill.id, {
              masterDue,
              masterPaid,
              branchDue,
              branchPaid,
              existingPaidBranchIds: paidBranchIds,
              branchItem: branchItemMatch,
              isConsolidatedBranchSlice: true,
            });
          }
          scopedBills.push(projectedBill);
          return;
        }

        // Legacy consolidated record without itemized branches: only show if directly assigned to this client ID
        if (bill.clientId === activeClient?.id) {
          scopedBills.push(bill);
        }
        return;
      }

      if (bill.clientId === activeClient?.id) {
        scopedBills.push(bill);
      }
    });

    return { clientBills: scopedBills, branchBillScopeMap: scopeMetaMap };
  }, [
    effectiveBillingRecords,
    isFranchiseOverviewMode,
    showAllBranchesBills,
    activeClient,
    franchiseBranchIds,
    findBranchItemInFranchiseBill,
  ]);

  const outstandingInvoicesCount = React.useMemo(() => {
    return clientBills.filter(b => b.status !== 'paid').length;
  }, [clientBills]);

  const outstandingBalance = React.useMemo(() => {
    return clientBills
      .filter(b => b.status !== 'paid')
      .reduce((sum, b) => sum + Math.max(0, (Number(b.amountDue) || 0) - (Number(b.amountPaid) || 0)), 0);
  }, [clientBills]);

  const branchNameForBill = (clientId: string) => {
    if (!clientId) return activeClient?.branchName || activeClient?.name || 'Main Branch';
    const cidUpper = clientId.trim().toUpperCase();
    const branch = effectiveClients.find(c => {
      const bId = (c.id || '').trim().toUpperCase();
      return bId === cidUpper || bId.replace(/[-_\s]/g, '') === cidUpper.replace(/[-_\s]/g, '');
    });
    if (branch) {
      return branch.branchName || branch.name;
    }
    return clientId;
  };

  // Helper: calculate contract period progress percentage
  const getContractProgress = (startStr?: string, endStr?: string) => {
    if (!startStr || !endStr) return 0;
    const start = parseLocalDate(startStr);
    const end = parseLocalDate(endStr);
    const now = new Date();
    
    if (now < start) return 0;
    if (now > end) return 100;
    
    const total = end.getTime() - start.getTime();
    const elapsed = now.getTime() - start.getTime();
    return Math.min(100, Math.round((elapsed / total) * 100));
  };

  // Helper to calculate upcoming visits for a single client within the next 30 days
  const getUpcomingVisitsForClient = (client: Client, logs: ServiceLog[]) => {
    const effectiveStartDate = client.startDate || client.mostRecentVisit;
    if (!effectiveStartDate) return [];

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const endLimit = new Date();
    endLimit.setDate(today.getDate() + 30);
    endLimit.setHours(23, 59, 59, 999);

    const start = client.mostRecentVisit ? parseLocalDate(client.mostRecentVisit) : parseLocalDate(effectiveStartDate);
    const end = client.endDate ? parseLocalDate(client.endDate) : endLimit;

    let daysInterval = 7;
    const freqNum = parseInt(client.frequency, 10);
    if (!isNaN(freqNum)) {
      daysInterval = Math.max(1, Math.round(30 / freqNum));
    } else if ((client.frequency as string) === 'weekly') {
      daysInterval = 7;
    } else if ((client.frequency as string) === 'bi-weekly') {
      daysInterval = 14;
    } else if ((client.frequency as string) === 'monthly') {
      daysInterval = 30;
    }

    const upcoming: { dateStr: string; status: 'pending' | 'rescheduled' | 'done' | 'cancelled'; logId?: string; clientName: string; clientId: string }[] = [];
    let currentCleanDate = new Date(start);
    let iterations = 0;

    while (currentCleanDate <= end && currentCleanDate <= endLimit && iterations < 100) {
      if (currentCleanDate >= today) {
        const yyyy = currentCleanDate.getFullYear();
        const mm = String(currentCleanDate.getMonth() + 1).padStart(2, '0');
        const dd = String(currentCleanDate.getDate()).padStart(2, '0');
        const dateStr = `${yyyy}-${mm}-${dd}`;

        // Check if this date already has a completed/done service log or cancelled/rescheduled
        const safeCid = client.id || '';
        const cIdRaw = safeCid.replace(/^CL[-_\s]*/i, '').replace(/[-_\s]/g, '');
        const cName = (client.name || '').trim().toLowerCase();
        const cBranch = (client.branchName || '').trim().toLowerCase();

        const existingLog = logs.find(log => {
          const lIdRaw = (log.clientId || '').replace(/^CL[-_\s]*/i, '').replace(/[-_\s]/g, '');
          const lName = (log.clientName || '').trim().toLowerCase();
          
          const matchesClient = (log.clientId && (log.clientId === client.id || (lIdRaw && cIdRaw && lIdRaw === cIdRaw))) ||
            (lName && (cName && lName === cName) || (cBranch && lName === cBranch));

          return matchesClient && (log.originalDate === dateStr || log.rescheduledDate === dateStr);
        });
        let status: 'pending' | 'rescheduled' | 'done' | 'cancelled' = 'pending';
        let dateToUse = dateStr;
        
        if (existingLog) {
          status = existingLog.status as any;
          if (existingLog.status === 'rescheduled' && existingLog.rescheduledDate) {
            dateToUse = existingLog.rescheduledDate;
          }
        }

        const finalDate = parseLocalDate(dateToUse);
        if (finalDate >= today && finalDate <= endLimit) {
          if (!upcoming.some(item => item.dateStr === dateToUse)) {
            upcoming.push({
              dateStr: dateToUse,
              status: status,
              logId: existingLog?.id,
              clientName: client.branchName || client.name,
              clientId: client.id || ''
            });
          }
        }
      }
      currentCleanDate.setDate(currentCleanDate.getDate() + daysInterval);
      iterations++;
    }

    return upcoming;
  };

  const getUpcomingVisits = () => {
    if (!activeClient) return [];
    const upcoming = getUpcomingVisitsForClient(activeClient, effectiveServiceLogs);
    return upcoming.sort((a, b) => a.dateStr.localeCompare(b.dateStr));
  };

  const renderUpcomingSchedule = () => {
    const upcomingVisits = getUpcomingVisits();

    return (
      <div className={`${cardClass} p-5 sm:p-6 rounded-3xl space-y-4`}>
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
            <Calendar className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
              {language === 'ar' ? 'الزيارات القادمة (خلال 30 يوماً)' : 'Upcoming Visits (Next 30 Days)'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {language === 'ar'
                ? 'مواعيد التنظيف وسحب الشحوم المجدولة لموقعك'
                : 'Your scheduled grease trap cleanings'}
            </p>
          </div>
        </div>

        {upcomingVisits.length === 0 ? (
          <div className="p-6 bg-slate-50 dark:bg-slate-950/60 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl text-center space-y-3">
            <Clock className="w-6 h-6 text-slate-400 mx-auto" />
            <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
              {language === 'ar' ? 'لا توجد زيارات مجدولة خلال 30 يوماً' : 'No visits scheduled in the next 30 days'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
              {language === 'ar'
                ? 'تحتاج زيارة سريعة؟ اطلب موعداً من تبويب المساعدة أو اتصل بنا.'
                : 'Need a cleaning sooner? Book a visit anytime or call dispatch.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setActiveTab('request')}
                className="min-h-[40px] px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition cursor-pointer"
              >
                {language === 'ar' ? 'طلب موعد تنظيف' : 'Book a Visit'}
              </button>
              <a
                href="tel:+971543056752"
                className="min-h-[40px] px-4 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 rounded-xl text-xs font-bold transition no-underline flex items-center gap-1.5"
              >
                <Phone className="w-3.5 h-3.5" />
                <span className="tabular-nums">+971 54 305 6752</span>
              </a>
            </div>
          </div>
        ) : (
          <div className="space-y-3 max-h-[380px] overflow-y-auto pe-1">
            {upcomingVisits.map((visit: any, index: number) => {
              const visitDate = parseLocalDate(visit.dateStr);
              const dayNum = visitDate.getDate();
              const monthStr = visitDate.toLocaleString(language === 'ar' ? 'ar-AE' : 'en-US', { month: 'short' }).toUpperCase();
              const weekdayStr = visitDate.toLocaleDateString(language === 'ar' ? 'ar-AE' : 'en-US', { weekday: 'short' });
              const formattedDate = formatDateDDMMYYYY(visit.dateStr);

              const branchLogs = effectiveServiceLogs.filter(l => l.clientId === visit.clientId);
              const previousCompletedLog = branchLogs
                .filter(log => log.status === 'done' && log.originalDate < visit.dateStr)
                .sort((a, b) => b.originalDate.localeCompare(a.originalDate))[0];

              const statusText =
                visit.status === 'rescheduled'
                  ? (language === 'ar' ? 'موعد معدّل' : 'Rescheduled')
                  : visit.status === 'done'
                    ? (language === 'ar' ? 'مكتمل' : 'Done')
                    : visit.status === 'cancelled'
                      ? (language === 'ar' ? 'ملغي' : 'Cancelled')
                      : (language === 'ar' ? 'مجدول' : 'Scheduled');

              const statusTone =
                visit.status === 'done'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : visit.status === 'rescheduled'
                    ? 'text-sky-700 dark:text-sky-400'
                    : visit.status === 'cancelled'
                      ? 'text-rose-700 dark:text-rose-400'
                      : 'text-amber-700 dark:text-amber-400';

              return (
                <div
                  key={index}
                  className="p-3.5 sm:p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-2"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-12 h-12 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 overflow-hidden flex flex-col justify-between text-center shrink-0">
                        <div className="bg-indigo-600 text-white text-[10px] font-bold py-0.5 uppercase">
                          {monthStr}
                        </div>
                        <div className="text-slate-900 dark:text-white text-base font-extrabold leading-none pb-1.5 tabular-nums">
                          {dayNum}
                        </div>
                      </div>

                      <div className="min-w-0 text-start">
                        <div className="text-sm font-bold text-slate-900 dark:text-white truncate tabular-nums">
                          {weekdayStr}, {formattedDate}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          <span>{language === 'ar' ? 'الفترة الصباحية' : 'Morning (12 AM – 8 AM)'}</span>
                          <span aria-hidden="true">·</span>
                          <span className={`font-bold ${statusTone}`}>{statusText}</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {visit.status === 'pending' && previousCompletedLog && (
                    <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {language === 'ar' ? 'آخر تنظيف مكتمل:' : 'Last visit done on'}{' '}
                      <strong className="text-slate-700 dark:text-slate-200">{formatDateDDMMYYYY(previousCompletedLog.originalDate)}</strong>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const isDarkAuth = theme === 'dark';

  if (!activeClient) {
    const clientBrandFeatures = [
      {
        icon: <CalendarCheck className="w-[18px] h-[18px]" />,
        title: language === 'ar' ? 'سجل الزيارات والصور' : 'Service History & Photos',
        desc:
          language === 'ar'
            ? 'تابع كل زيارة تنظيف موثّقة بالصور والتاريخ والوقت'
            : 'Review every completed visit with before-and-after photos',
      },
      {
        icon: <FileCheck2 className="w-[18px] h-[18px]" />,
        title: language === 'ar' ? 'شهادات المطابقة البلدية' : 'Compliance Certificates',
        desc:
          language === 'ar'
            ? 'حمّل شهادات التنظيف الرسمية المعتمدة في أي وقت'
            : 'Download official cleaning certificates whenever needed',
      },
      {
        icon: <Droplets className="w-[18px] h-[18px]" />,
        title: language === 'ar' ? 'الفواتير والطلبات الفورية' : 'Invoices & Quick Requests',
        desc:
          language === 'ar'
            ? 'اطّلع على رصيدك واطلب زيارة صيانة أو طوارئ مباشرة'
            : 'Check invoices, balances, and request service in seconds',
      },
    ];

    const handleGoHome = () => {
      if (onBackToLogin) {
        onBackToLogin();
        return;
      }
      try {
        if (typeof CustomEvent === 'function') {
          window.dispatchEvent(new CustomEvent('navigate-home'));
        } else {
          const evt = document.createEvent('CustomEvent');
          evt.initCustomEvent('navigate-home', true, true, null);
          window.dispatchEvent(evt);
        }
      } catch (_) {}
    };

    return (
      <div
        className={`min-h-[100dvh] flex flex-col lg:flex-row font-sans overflow-x-clip ${
          isDarkAuth ? 'bg-[#0e1418] text-slate-100' : 'bg-[#f4f7f8] text-[#11181c]'
        }`}
        dir={isRtl ? 'rtl' : 'ltr'}
      >
        {/* ==================== DESKTOP BRAND PANEL ==================== */}
        <aside className="hidden lg:flex lg:w-[46%] xl:w-[44%] relative flex-col justify-between p-10 xl:p-14 bg-[#0d161a] text-white overflow-hidden shrink-0">
          {/* Subtle GPU-animated turquoise atmospheric orbs */}
          <div
            aria-hidden="true"
            className="wingi-orb-a pointer-events-none absolute -top-24 -start-24 w-[420px] h-[420px] rounded-full"
            style={{
              background: 'radial-gradient(circle, rgba(35,188,195,0.28) 0%, rgba(35,188,195,0.06) 48%, transparent 72%)',
            }}
          />
          <div
            aria-hidden="true"
            className="wingi-orb-b pointer-events-none absolute -bottom-32 -end-20 w-[460px] h-[460px] rounded-full"
            style={{
              background: 'radial-gradient(circle, rgba(35,188,195,0.18) 0%, rgba(16,96,102,0.08) 46%, transparent 72%)',
            }}
          />

          {/* Delicate concentric water-drop ripple rings */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-[34%] start-[50%] -translate-x-1/2 -translate-y-1/2 w-[380px] h-[380px]"
          >
            <div className="wingi-ripple-ring absolute inset-0 rounded-full border border-[#23bcc3]/20" />
            <div
              className="wingi-ripple-ring absolute inset-10 rounded-full border border-[#23bcc3]/15"
              style={{ animationDelay: '1.8s' }}
            />
            <div
              className="wingi-ripple-ring absolute inset-20 rounded-full border border-[#23bcc3]/10"
              style={{ animationDelay: '3.6s' }}
            />
          </div>

          {/* Brand Header */}
          <div className="relative z-10 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-white/10 border border-white/10 flex items-center justify-center p-1.5">
                <WingiLogo size="xs" isLink={false} />
              </div>
              <div className="text-start">
                <span className="block text-[17px] font-bold tracking-tight text-white leading-none">
                  Wingi Connect
                </span>
                <span className="block text-[12px] text-[#7fe0e4]/85 mt-1">
                  {language === 'ar' ? 'بوابة العملاء' : 'Customer Portal'}
                </span>
              </div>
            </div>
          </div>

          {/* Center Identity Showcase */}
          <div className="relative z-10 my-auto py-10 space-y-8 max-w-md">
            <div className="space-y-4">
              <div className="inline-flex items-center justify-center wingi-droplet-bob">
                <div className="relative w-24 h-24 rounded-3xl bg-white/[0.06] border border-[#23bcc3]/25 flex items-center justify-center p-3 shadow-[0_24px_60px_-20px_rgba(35,188,195,0.45)]">
                  <WingiLogo size="md" isLink={false} />
                </div>
              </div>

              <h2 className="text-[32px] xl:text-[38px] font-bold tracking-[-0.025em] leading-[1.15] text-white">
                {language === 'ar' ? 'سجلات خدماتك، دائماً في متناول يدك.' : 'Your service records, always at hand.'}
              </h2>
              <p className="text-[14.5px] leading-relaxed text-slate-300/90 max-w-[38ch]">
                {language === 'ar'
                  ? 'اطّلع على شهادات التنظيف، والصور الموثّقة، والفواتير، واطلب خدمات جديدة بكل سهولة.'
                  : 'Access compliance certificates, documented visit photos, invoices, and new service requests in one place.'}
              </p>
            </div>

            <div className="space-y-4 pt-2 border-t border-white/10">
              {clientBrandFeatures.map((item, idx) => (
                <div key={idx} className="flex items-start gap-3.5">
                  <span className="w-9 h-9 rounded-xl bg-[#23bcc3]/15 text-[#4ad6dc] flex items-center justify-center shrink-0 mt-0.5">
                    {item.icon}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-white leading-snug">{item.title}</p>
                    <p className="text-[12.5px] text-slate-400 leading-snug mt-0.5">{item.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Footer metadata */}
          <div className="relative z-10 flex items-center justify-between text-[12px] text-slate-400/80 border-t border-white/10 pt-5">
            <span>Wingi Solutions</span>
            <span className="tabular-nums font-mono text-[11.5px] text-slate-400">{APP_VERSION}</span>
          </div>
        </aside>

        {/* ==================== RIGHT / MOBILE AUTH WORKSPACE ==================== */}
        <div className="flex-1 flex flex-col min-h-[100dvh] relative">
          {/* Mobile Signature Curved Brand Header */}
          <div className="lg:hidden relative bg-[#0d161a] text-white px-5 pt-[calc(1.25rem+env(safe-area-inset-top))] pb-12 overflow-hidden shrink-0">
            <div
              aria-hidden="true"
              className="wingi-orb-a pointer-events-none absolute -top-16 -end-16 w-60 h-60 rounded-full"
              style={{
                background: 'radial-gradient(circle, rgba(35,188,195,0.34) 0%, transparent 70%)',
              }}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute bottom-2 start-[-40px] w-48 h-48 rounded-full"
              style={{
                background: 'radial-gradient(circle, rgba(35,188,195,0.16) 0%, transparent 70%)',
              }}
            />

            {/* Mobile top controls */}
            <div className="relative z-10 flex items-center justify-between gap-2 mb-6">
              <button
                type="button"
                onClick={handleGoHome}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-white text-[12.5px] font-medium transition cursor-pointer whitespace-nowrap"
              >
                <Home className="w-3.5 h-3.5 text-[#4ad6dc]" />
                <span>{language === 'ar' ? 'الرئيسية' : 'Home'}</span>
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setTheme(isDarkAuth ? 'light' : 'dark')}
                  aria-label={isDarkAuth ? 'Switch to light mode' : 'Switch to dark mode'}
                  className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/15 text-white flex items-center justify-center transition cursor-pointer"
                >
                  {isDarkAuth ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4 text-[#4ad6dc]" />}
                </button>

                <button
                  type="button"
                  onClick={() => setLanguage(language === 'ar' ? 'en' : 'ar')}
                  className="min-h-[36px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-white text-[12px] font-semibold transition cursor-pointer whitespace-nowrap"
                >
                  {language === 'ar' ? 'EN' : 'عربي'}
                </button>
              </div>
            </div>

            {/* Mobile Centered Logo */}
            <div className="relative z-10 flex flex-col items-center text-center gap-2.5">
              <div className="w-16 h-16 rounded-2xl bg-white/10 border border-[#23bcc3]/30 flex items-center justify-center p-2 shadow-[0_14px_34px_-12px_rgba(35,188,195,0.5)]">
                <WingiLogo size="sm" isLink={false} />
              </div>
              <div>
                <h1 className="text-[20px] font-bold tracking-tight text-white leading-tight">Wingi Connect</h1>
                <p className="text-[12.5px] text-slate-300/85 mt-0.5">
                  {language === 'ar' ? 'حساب العميل' : 'Customer Account'}
                </p>
              </div>
            </div>
          </div>

          {/* Desktop Minimal Top Controls */}
          <header className="hidden lg:flex items-center justify-end gap-2.5 px-8 pt-6 pb-2 shrink-0">
            <button
              type="button"
              onClick={handleGoHome}
              className={`min-h-[38px] px-3.5 rounded-xl text-[13px] font-medium transition cursor-pointer inline-flex items-center gap-1.5 border whitespace-nowrap ${
                isDarkAuth
                  ? 'bg-[#151d22] border-[#243037] text-slate-300 hover:text-white hover:border-[#34464f]'
                  : 'bg-white border-[#dde4e8] text-slate-700 hover:text-[#11181c] hover:bg-slate-50 shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
              }`}
            >
              <Home className="w-4 h-4 text-[#23bcc3]" />
              <span>{language === 'ar' ? 'الرئيسية' : 'Home'}</span>
            </button>

            <div
              className={`inline-flex items-center p-1 rounded-xl border ${
                isDarkAuth ? 'bg-[#151d22] border-[#243037]' : 'bg-white border-[#dde4e8] shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
              }`}
            >
              <button
                type="button"
                onClick={() => setTheme('light')}
                aria-label={language === 'ar' ? 'الوضع المضيء' : 'Light Mode'}
                className={`p-1.5 rounded-lg transition cursor-pointer ${
                  !isDarkAuth ? 'bg-[#eaf8f9] text-[#0e7c82]' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Sun className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                aria-label={language === 'ar' ? 'الوضع الداكن' : 'Dark Mode'}
                className={`p-1.5 rounded-lg transition cursor-pointer ${
                  isDarkAuth ? 'bg-[#23bcc3]/18 text-[#4ad6dc]' : 'text-slate-400 hover:text-slate-700'
                }`}
              >
                <Moon className="w-4 h-4" />
              </button>
            </div>

            <div
              className={`inline-flex items-center p-1 rounded-xl border ${
                isDarkAuth ? 'bg-[#151d22] border-[#243037]' : 'bg-white border-[#dde4e8] shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
              }`}
            >
              <button
                type="button"
                onClick={() => setLanguage('en')}
                className={`px-3 py-1 rounded-lg text-[12px] font-semibold transition cursor-pointer whitespace-nowrap ${
                  language === 'en'
                    ? 'bg-[#138d93] text-white'
                    : isDarkAuth
                      ? 'text-slate-400 hover:text-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLanguage('ar')}
                className={`px-3 py-1 rounded-lg text-[12px] font-semibold transition cursor-pointer whitespace-nowrap ${
                  language === 'ar'
                    ? 'bg-[#138d93] text-white'
                    : isDarkAuth
                      ? 'text-slate-400 hover:text-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                عربي
              </button>
            </div>
          </header>

          {/* Subtle desktop background ambient sheen */}
          <div
            aria-hidden="true"
            className="hidden lg:block pointer-events-none absolute top-0 end-0 w-[420px] h-[420px] opacity-60"
            style={{
              background: isDarkAuth
                ? 'radial-gradient(circle at 80% 15%, rgba(35,188,195,0.09) 0%, transparent 65%)'
                : 'radial-gradient(circle at 80% 15%, rgba(35,188,195,0.08) 0%, transparent 65%)',
            }}
          />

          {/* ==================== FORM CARD CONTAINER ==================== */}
          <main className="relative z-10 flex-1 flex flex-col justify-start lg:justify-center items-center px-4 sm:px-8 pb-[calc(2rem+env(safe-area-inset-bottom))] -mt-6 lg:mt-0 lg:py-6 gap-5">
            <div
              className={`wingi-auth-card-rise w-full max-w-[460px] rounded-[28px] overflow-hidden border transition-colors ${
                isDarkAuth
                  ? 'bg-[#141c21] border-[#232f37] shadow-[0_28px_70px_-30px_rgba(0,0,0,0.8)]'
                  : 'bg-white border-[#e4eaee] shadow-[0_24px_64px_-32px_rgba(15,35,42,0.18)]'
              }`}
            >
              {/* Slim top turquoise brand accent bar */}
              <div className="relative h-[3px] w-full bg-[#23bcc3]/15 overflow-hidden">
                {isVerifyingCredentials ? (
                  <div className="wingi-progress-sheen absolute inset-y-0 start-0 w-1/2 bg-gradient-to-r from-transparent via-[#23bcc3] to-transparent" />
                ) : (
                  <div className="h-full w-full bg-gradient-to-r from-[#23bcc3]/70 via-[#23bcc3] to-[#0f7e84]/80" />
                )}
              </div>

              <div className="p-6 sm:p-8 lg:p-9 space-y-6">
                {/* Context Title */}
                <div className="space-y-1.5">
                  <h2
                    className={`text-[24px] sm:text-[26px] font-bold tracking-[-0.02em] leading-tight ${
                      isDarkAuth ? 'text-white' : 'text-[#11181c]'
                    }`}
                  >
                    {language === 'ar' ? 'الدخول إلى حسابك' : 'Sign in to your account'}
                  </h2>
                  <p className={`text-[13.5px] leading-relaxed ${isDarkAuth ? 'text-slate-400' : 'text-slate-500'}`}>
                    {language === 'ar'
                      ? 'ابحث عن اسم المطعم أو رقم الهاتف، ثم أدخل الرمز المكون من 4 أرقام.'
                      : 'Type your restaurant name or phone, then enter your 4-digit PIN.'}
                  </p>
                </div>

                {/* Franchise HQ Link Banner */}
                {pendingFranchiseBanner && (
                  <div
                    className={`flex items-start gap-3 p-3.5 rounded-2xl border text-[13px] leading-snug ${
                      isDarkAuth
                        ? 'bg-[#23bcc3]/12 border-[#23bcc3]/30 text-[#9becef]'
                        : 'bg-[#effbfc] border-[#b7e9ec] text-[#0c686d]'
                    }`}
                  >
                    <Building2 className={`w-[18px] h-[18px] shrink-0 mt-0.5 ${isDarkAuth ? 'text-[#39d0d6]' : 'text-[#128d93]'}`} />
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-bold truncate">{pendingFranchiseBanner.displayName}</div>
                      <p className={isDarkAuth ? 'text-[#9becef]/85 text-[12px]' : 'text-[#0c686d]/85 text-[12px]'}>
                        {language === 'ar'
                          ? 'أدخل الرمز المكون من 4 أرقام لفتح لوحة جميع الفروع.'
                          : 'Enter your 4-digit PIN to open all branches.'}
                      </p>
                    </div>
                  </div>
                )}

                {/* Error Feedback Banner */}
                {portalAuthError && (
                  <div
                    role="alert"
                    className={`animate-shake p-3.5 rounded-2xl border text-[13px] leading-snug flex flex-col gap-3 ${
                      isDarkAuth
                        ? 'bg-rose-500/12 border-rose-500/30 text-rose-200'
                        : 'bg-rose-50 border-rose-200 text-rose-700'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertCircle className={`w-[18px] h-[18px] shrink-0 mt-0.5 ${isDarkAuth ? 'text-rose-400' : 'text-rose-600'}`} />
                      <span className="font-medium leading-relaxed">{portalAuthError}</span>
                    </div>
                    <a
                      href={`https://wa.me/971543056752?text=${encodeURIComponent(
                        `Hello Wingi Support, I need help signing into the Client Portal${clientIdentifierInput ? ` (${clientIdentifierInput})` : ''}.`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full min-h-[42px] px-4 py-2 bg-[#138d93] hover:bg-[#117d83] text-white rounded-xl text-[12.5px] font-semibold transition flex items-center justify-center gap-2 no-underline"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>{language === 'ar' ? 'اطلب الرمز عبر واتساب' : 'Get My PIN on WhatsApp'}</span>
                    </a>
                  </div>
                )}

                {/* Success Feedback Banner */}
                {portalAuthSuccess && (
                  <div
                    role="status"
                    className={`p-3.5 rounded-2xl border text-[13px] leading-snug flex items-start gap-2.5 ${
                      isDarkAuth
                        ? 'bg-[#23bcc3]/12 border-[#23bcc3]/30 text-[#9becef]'
                        : 'bg-[#effbfc] border-[#b7e9ec] text-[#0c686d]'
                    }`}
                  >
                    <CheckCircle2 className={`w-[18px] h-[18px] shrink-0 mt-0.5 ${isDarkAuth ? 'text-[#39d0d6]' : 'text-[#128d93]'}`} />
                    <span className="font-medium">{portalAuthSuccess}</span>
                  </div>
                )}

                {/* Client Portal Login Form (Client-Only Features) */}
                <form onSubmit={handleCredentialsLogin} className="space-y-4">
                  {/* Step 1: Restaurant Name or Phone */}
                  <div className="space-y-2">
                    <label
                      htmlFor="portal-client-identifier"
                      className={`block text-[12px] font-semibold ${isDarkAuth ? 'text-slate-300' : 'text-slate-600'}`}
                    >
                      {language === 'ar' ? 'اسم المطعم أو رقم الهاتف' : 'Restaurant name or phone'}
                    </label>
                    <div
                      className={`relative rounded-2xl border overflow-hidden transition-[background-color,border-color,box-shadow] duration-200 ${
                        isDarkAuth
                          ? 'bg-[#151c20] border-[#28333a] focus-within:bg-[#141c21] focus-within:border-[#23bcc3]/70 focus-within:shadow-[0_0_0_3px_rgba(35,188,195,0.14)]'
                          : 'bg-[#f6f8f9] border-[#dde3e7] focus-within:bg-white focus-within:border-[#23bcc3] focus-within:shadow-[0_6px_22px_-12px_rgba(35,188,195,0.45),0_0_0_3px_rgba(35,188,195,0.13)]'
                      }`}
                    >
                      <span
                        className={`pointer-events-none absolute top-1/2 -translate-y-1/2 start-3.5 flex items-center justify-center ${
                          isDarkAuth ? 'text-slate-500' : 'text-slate-400'
                        }`}
                        aria-hidden="true"
                      >
                        <Search className="w-[18px] h-[18px]" />
                      </span>
                      <input
                        id="portal-client-identifier"
                        type="text"
                        value={clientIdentifierInput}
                        onChange={(e) => {
                          setClientIdentifierInput(e.target.value);
                          setSelectedLoginCandidate(null);
                          if (portalAuthError) setPortalAuthError(null);
                        }}
                        placeholder={language === 'ar' ? 'اكتب اسم المطعم أو 050...' : 'Type restaurant name or 050...'}
                        className={`w-full min-h-[52px] ps-11 pe-10 py-3 bg-transparent outline-none text-[14px] font-medium placeholder:text-slate-400 ${
                          isDarkAuth ? 'text-white' : 'text-[#11181c]'
                        }`}
                        autoFocus
                      />
                      {clientIdentifierInput && (
                        <button
                          type="button"
                          onClick={() => {
                            setClientIdentifierInput('');
                            setSelectedLoginCandidate(null);
                            setPortalAuthError(null);
                          }}
                          className={`absolute inset-y-0 end-0 flex items-center pe-3.5 cursor-pointer transition ${
                            isDarkAuth ? 'text-slate-400 hover:text-white' : 'text-slate-400 hover:text-slate-700'
                          }`}
                          title={language === 'ar' ? 'مسح' : 'Clear'}
                          aria-label={language === 'ar' ? 'مسح' : 'Clear'}
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    {selectedLoginCandidate && (
                      <div
                        className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-[12.5px] ${
                          isDarkAuth
                            ? 'bg-[#23bcc3]/12 border-[#23bcc3]/30 text-[#9becef]'
                            : 'bg-[#effbfc] border-[#b7e9ec] text-[#0c686d]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <CheckCircle2 className={`w-4 h-4 shrink-0 ${isDarkAuth ? 'text-[#39d0d6]' : 'text-[#128d93]'}`} />
                          <span className="font-semibold truncate">
                            {language === 'ar' && selectedLoginCandidate.nameAr
                              ? selectedLoginCandidate.nameAr
                              : selectedLoginCandidate.name}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedLoginCandidate(null);
                            setClientIdentifierInput('');
                          }}
                          className="text-[12px] font-semibold underline cursor-pointer shrink-0"
                        >
                          {language === 'ar' ? 'تغيير' : 'Change'}
                        </button>
                      </div>
                    )}

                    {matchingLoginCandidates.length > 0 && (
                      <div
                        className={`rounded-2xl border overflow-hidden divide-y shadow-lg ${
                          isDarkAuth
                            ? 'bg-[#151c20] border-[#28333a] divide-[#232f37]'
                            : 'bg-white border-[#dde3e7] divide-[#edf1f3]'
                        }`}
                      >
                        <div
                          className={`px-3.5 py-2 text-[11.5px] font-semibold ${
                            isDarkAuth ? 'bg-[#0f161a] text-slate-400' : 'bg-[#f4f7f8] text-slate-500'
                          }`}
                        >
                          {language === 'ar' ? 'اضغط لاختيار مطعمك:' : 'Tap your restaurant:'}
                        </div>
                        {matchingLoginCandidates.map(({ client: cand }) => (
                          <button
                            key={cand.id}
                            type="button"
                            onClick={() => {
                              setSelectedLoginCandidate(cand);
                              setClientIdentifierInput(cand.name || cand.id || '');
                              setPortalAuthError(null);
                              setTimeout(() => pinBoxRefs.current[0]?.focus(), 50);
                            }}
                            className={`w-full px-4 py-3 text-start transition flex items-center justify-between gap-3 cursor-pointer min-h-[50px] ${
                              isDarkAuth ? 'hover:bg-[#23bcc3]/10' : 'hover:bg-[#effbfc]'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className={`text-[13.5px] font-semibold truncate ${isDarkAuth ? 'text-white' : 'text-[#11181c]'}`}>
                                {language === 'ar' && cand.nameAr ? cand.nameAr : cand.name}
                                {cand.branchName ? ` (${cand.branchName})` : ''}
                              </div>
                              <div className="text-[12px] text-slate-400 truncate tabular-nums">
                                {cand.location} · {cand.phone}
                              </div>
                            </div>
                            <span className={`text-[12px] font-semibold shrink-0 ${isDarkAuth ? 'text-[#4ad6dc]' : 'text-[#0e7c82]'}`}>
                              {language === 'ar' ? 'اختيار' : 'Select'}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Step 2: 4-Digit PIN */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className={`block text-[12px] font-semibold ${isDarkAuth ? 'text-slate-300' : 'text-slate-600'}`}>
                        {language === 'ar' ? 'الرمز السري (4 أرقام)' : '4-digit PIN'}
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowLoginPasscode((prev) => !prev)}
                        className={`inline-flex items-center gap-1.5 text-[12px] font-semibold hover:underline cursor-pointer py-0.5 px-1.5 ${
                          isDarkAuth ? 'text-[#4ad6dc]' : 'text-[#0e7c82]'
                        }`}
                      >
                        {showLoginPasscode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        <span>
                          {showLoginPasscode
                            ? language === 'ar' ? 'إخفاء' : 'Hide'
                            : language === 'ar' ? 'إظهار' : 'Show'}
                        </span>
                      </button>
                    </div>

                    <div className="grid grid-cols-4 gap-2.5 sm:gap-3" dir="ltr">
                      {[0, 1, 2, 3].map((idx) => {
                        const char = clientPasscodeInput[idx] || '';
                        return (
                          <input
                            key={idx}
                            ref={(el) => {
                              pinBoxRefs.current[idx] = el;
                            }}
                            type={showLoginPasscode ? 'text' : 'password'}
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            maxLength={4}
                            value={char}
                            aria-label={`PIN digit ${idx + 1}`}
                            onChange={(e) => {
                              const rawVal = e.target.value.replace(/\s+/g, '').toUpperCase();
                              if (portalAuthError) setPortalAuthError(null);
                              if (rawVal.length > 1) {
                                const sliced = rawVal.slice(0, 4);
                                setClientPasscodeInput(sliced);
                                const focusIdx = Math.min(sliced.length, 3);
                                pinBoxRefs.current[focusIdx]?.focus();
                                return;
                              }
                              const chars = [0, 1, 2, 3].map((i) => clientPasscodeInput[i] || '');
                              chars[idx] = rawVal;
                              const nextVal = chars.join('').slice(0, 4);
                              setClientPasscodeInput(nextVal);
                              if (rawVal && idx < 3) {
                                pinBoxRefs.current[idx + 1]?.focus();
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Backspace' && !char && idx > 0) {
                                e.preventDefault();
                                const chars = [0, 1, 2, 3].map((i) => clientPasscodeInput[i] || '');
                                chars[idx - 1] = '';
                                setClientPasscodeInput(chars.join(''));
                                pinBoxRefs.current[idx - 1]?.focus();
                              }
                            }}
                            className={`h-14 w-full text-center text-2xl font-bold font-mono rounded-2xl border outline-none transition-all duration-200 tabular-nums ${
                              isDarkAuth
                                ? 'bg-[#151c20] border-[#28333a] text-white focus:bg-[#141c21] focus:border-[#23bcc3] focus:shadow-[0_0_0_3px_rgba(35,188,195,0.14)]'
                                : 'bg-[#f6f8f9] border-[#dde3e7] text-[#11181c] focus:bg-white focus:border-[#23bcc3] focus:shadow-[0_6px_22px_-12px_rgba(35,188,195,0.45),0_0_0_3px_rgba(35,188,195,0.13)]'
                            }`}
                          />
                        );
                      })}
                    </div>
                  </div>

                  {/* Keep me signed in row */}
                  <div className="flex items-center justify-between gap-3 pt-0.5">
                    <label className="inline-flex items-center gap-2.5 cursor-pointer select-none group">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setRememberMe(checked);
                          try {
                            localStorage.setItem('wingi_portal_remember_me', checked ? 'true' : 'false');
                          } catch {}
                        }}
                        className="w-4 h-4 accent-[#138d93] rounded cursor-pointer shrink-0"
                      />
                      <span
                        className={`text-[13px] font-medium transition-colors ${
                          isDarkAuth ? 'text-slate-300 group-hover:text-white' : 'text-slate-600 group-hover:text-[#11181c]'
                        }`}
                      >
                        {language === 'ar' ? 'حفظ الدخول على هذا الهاتف' : 'Keep me signed in on this phone'}
                      </span>
                    </label>
                  </div>

                  {/* Primary Sign-In Button (identical to Staff Portal) */}
                  <div className="pt-1">
                    <AuthPrimaryButton loading={isVerifyingCredentials}>
                      {isVerifyingCredentials ? (
                        <span>{language === 'ar' ? 'جاري الدخول...' : 'Signing in...'}</span>
                      ) : (
                        <>
                          <ShieldCheck className="w-[18px] h-[18px]" />
                          <span>{language === 'ar' ? 'دخول' : 'Open My Portal'}</span>
                          <ArrowRight className={`w-4 h-4 transition-transform group-hover:translate-x-0.5 ${isRtl ? 'rotate-180 group-hover:-translate-x-0.5' : ''}`} />
                        </>
                      )}
                    </AuthPrimaryButton>
                  </div>

                  {/* Footer WhatsApp Help prompt (replaces Staff Portal footer row) */}
                  <div
                    className={`pt-4 border-t flex items-center justify-between gap-3 text-[13px] ${
                      isDarkAuth ? 'border-[#232f37]' : 'border-[#edf1f3]'
                    }`}
                  >
                    <span className={isDarkAuth ? 'text-slate-400' : 'text-slate-500'}>
                      {language === 'ar' ? 'نسيت الرمز السري؟' : 'Forgot your PIN?'}
                    </span>
                    <a
                      href={`https://wa.me/971543056752?text=${encodeURIComponent(
                        `Hello Wingi Support, please send my Client Portal PIN${clientIdentifierInput ? ` for: ${clientIdentifierInput}` : ''}.`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`inline-flex items-center gap-1.5 font-semibold no-underline hover:underline whitespace-nowrap ${
                        isDarkAuth ? 'text-[#4ad6dc] hover:text-[#7ee7ec]' : 'text-[#0e7c82] hover:text-[#0a5e63]'
                      }`}
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>{language === 'ar' ? 'واتساب الدعم' : 'WhatsApp Help'}</span>
                    </a>
                  </div>
                </form>
              </div>
            </div>

            <div className="w-full max-w-[460px]">
              <TrustedClientsBanner showHeading={true} />
            </div>
          </main>
        </div>
      </div>
    );
  }

  return (
    <div className={`min-h-[100dvh] ${bgClass} transition-colors duration-300 flex flex-col justify-between relative font-sans overflow-x-clip`} dir={isRtl ? 'rtl' : 'ltr'}>
      {/* Subtle Wingi ambient glow */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-0 h-[360px] bg-[radial-gradient(ellipse_at_top,rgba(35,188,195,0.12),transparent_68%)] dark:bg-[radial-gradient(ellipse_at_top,rgba(35,188,195,0.14),transparent_68%)]" />

      {/* Minimal Native App Top Bar */}
      <header className="pt-[env(safe-area-inset-top)] border-b border-slate-200/70 dark:border-slate-800/70 bg-white/80 dark:bg-slate-950/80 backdrop-blur-xl sticky top-0 z-40">
        <div className="max-w-5xl mx-auto px-3 sm:px-6 min-h-14 py-1.5 flex items-center justify-between gap-2 sm:gap-4">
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
            className="flex items-center gap-1.5 sm:gap-2.5 group cursor-pointer no-underline select-none min-w-0 shrink"
            title={language === 'ar' ? 'وينجي كونكت - الصفحة الرئيسية' : 'Wingi Connect - Home'}
          >
            <div className="flex items-center justify-center bg-transparent shrink-0">
              <WingiLogo size="header" showTagline={false} isLink={false} />
            </div>
            <h1 className="text-[13px] sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
              {language === 'ar' ? 'وينجي كونكت' : 'Wingi Connect'}
            </h1>
          </a>

          <div className={`flex flex-wrap sm:flex-nowrap items-center justify-end gap-1.5 sm:gap-2.5 ${activeClient?.isFranchise ? 'w-full sm:w-auto' : 'shrink-0'}`}>
            <PWAInstallButton language={language} />
            {/* Theme Toggle */}
            <button
              type="button"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              className="min-h-[36px] min-w-[36px] sm:min-h-[40px] sm:min-w-[40px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition cursor-pointer shrink-0"
              title={language === 'ar' ? 'تغيير السمة' : 'Toggle Theme'}
              aria-label={language === 'ar' ? 'تغيير السمة' : 'Toggle Theme'}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-700" />}
            </button>

            {/* Language Selector */}
            <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (activeClient?.id && typeof window !== 'undefined') {
                    sessionStorage.setItem(`wingi_portal_lang_manual_${activeClient.id}`, 'true');
                  }
                  setLanguage('en');
                }}
                className={`min-h-[32px] sm:min-h-[36px] px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-bold rounded-lg transition cursor-pointer whitespace-nowrap ${
                  language === 'en'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => {
                  if (activeClient?.id && typeof window !== 'undefined') {
                    sessionStorage.setItem(`wingi_portal_lang_manual_${activeClient.id}`, 'true');
                  }
                  setLanguage('ar');
                }}
                className={`min-h-[32px] sm:min-h-[36px] px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-bold rounded-lg transition cursor-pointer whitespace-nowrap ${
                  language === 'ar'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                عربي
              </button>
            </div>

            {/* Franchise Mode Switcher (only when logged into a franchise and unlocked) */}
            {activeClient?.isFranchise && !requiresContractSignature && (
              isFranchiseOverviewMode ? (
                <button
                  type="button"
                  onClick={() => {
                    setIsFranchiseOverviewMode(false);
                    if (typeof window !== 'undefined') {
                      sessionStorage.removeItem('wingi_portal_franchise_overview_mode');
                      if (activeClient) {
                        const branchUrl = generateSecurePortalUrl(activeClient).replace(window.location.origin, '');
                        window.history.replaceState({}, '', branchUrl || `?portal=1&client=${encodeURIComponent(activeClient.id || '')}`);
                      }
                    }
                  }}
                  className="flex-1 sm:flex-initial min-h-[36px] sm:min-h-[40px] px-2.5 sm:px-3 py-1.5 sm:py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-[11px] sm:text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180 shrink-0" />
                  <span className="sm:hidden">{language === 'ar' ? 'الفرع' : 'Branch'}</span>
                  <span className="hidden sm:inline">{language === 'ar' ? 'ملف الفرع' : 'Single Branch'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setIsFranchiseOverviewMode(true);
                    if (typeof window !== 'undefined') {
                      sessionStorage.setItem('wingi_portal_franchise_overview_mode', 'true');
                      const hqUrl = generateSecureFranchiseUrl(activeClient).replace(window.location.origin, '');
                      window.history.replaceState({}, '', hqUrl || `?portal=1&franchise=${encodeURIComponent(activeClient.franchiseId || activeClient.franchiseName || '')}`);
                    }
                  }}
                  className="flex-1 sm:flex-initial min-h-[36px] sm:min-h-[40px] px-2.5 sm:px-3 py-1.5 sm:py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[11px] sm:text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Building2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="sm:hidden">{language === 'ar' ? 'الإدارة العامة' : 'Franchise HQ'}</span>
                  <span className="hidden sm:inline">{language === 'ar' ? 'لوحة الامتياز (كل الفروع)' : 'Franchise HQ (All Branches)'}</span>
                </button>
              )
            )}

            {/* Sign Out / Back Home Button */}
            <button
              type="button"
              onClick={activeClient ? handleLogout : onBackToLogin}
              className={`${activeClient?.isFranchise ? 'flex-1 sm:flex-initial' : ''} min-h-[36px] sm:min-h-[40px] px-2.5 sm:px-3.5 py-1.5 sm:py-2 bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 rounded-xl text-[11px] sm:text-xs font-bold transition cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap`}
            >
              {activeClient ? <LogOut className="w-3.5 h-3.5 shrink-0" /> : <ArrowLeft className={`w-3.5 h-3.5 shrink-0 ${isRtl ? 'rotate-180' : ''}`} />}
              <span className="sm:hidden">{activeClient ? (language === 'ar' ? 'تبديل' : 'Switch') : (language === 'ar' ? 'الرئيسية' : 'Home')}</span>
              <span className="hidden sm:inline">{activeClient ? (language === 'ar' ? 'تبديل / خروج' : 'Switch Account') : (language === 'ar' ? 'الرئيسية' : 'Home')}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Service Menu & Brochure Export Modal */}
      {showServiceMenuModal && (
        <ServiceMenuExporter
          mode="view_only"
          onClose={() => setShowServiceMenuModal(false)}
          onOrderService={(item) => {
            setShowServiceMenuModal(false);
            const note =
              language === 'ar'
                ? `طلب خدمة من القائمة (${item.code}): ${item.titleAr || item.titleEn}`
                : `Service Menu Order (${item.code}): ${item.titleEn}`;

            if (activeClient) {
              const titleLower = (item.titleEn || '').toLowerCase();
              let mappedCategory = item.titleEn;
              if (titleLower.includes('hood') || titleLower.includes('exhaust')) {
                mappedCategory = 'Kitchen Hood & Exhaust Degreasing';
              } else if (titleLower === 'grease traps cleaning only') {
                mappedCategory = 'Grease Trap Cleaning & Pumping';
              }
              setReqServiceType(mappedCategory);
              setReqNotes(note);
              setReqSuccessMsg(null);
              setReqErrorMsg(null);
              setSubmittedReqRef(null);
              setActiveTab('request');
              setTimeout(() => {
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }, 80);
            } else if (onNavigateToServiceRequest) {
              onNavigateToServiceRequest(item.titleEn || 'Grease Trap Suction & Deep Cleaning', note);
            } else {
              onBackToLogin();
            }
          }}
        />
      )}

      {/* Main Content Area */}
      <main className={`flex-1 max-w-lg md:max-w-3xl lg:max-w-5xl mx-auto w-full px-4 sm:px-6 py-4 sm:py-6 ${activeClient && !requiresContractSignature ? 'pb-6' : 'pb-[calc(2rem+env(safe-area-inset-bottom))] sm:pb-8'} z-10 flex flex-col justify-center ${selectedCertificateLog ? 'no-print' : ''}`}>
        {requiresContractSignature ? (
          /* CONTRACT E-SIGNATURE PORTAL LOCK SCREEN & MANDATORY POPUP */
          <div className="w-full max-w-2xl mx-auto py-8 animate-fade-in">
            <div className="bg-white dark:bg-slate-900 border-2 border-amber-300 dark:border-amber-700 rounded-3xl p-6 sm:p-8 shadow-xl text-center space-y-5">
              <div className="w-16 h-16 rounded-2xl bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
                <Lock className="w-8 h-8" />
              </div>
              <div className="space-y-2">
                <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
                  {language === 'ar'
                    ? 'تم تقييد الوصول إلى معلومات البوابة'
                    : 'Portal Information Locked'}
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-300 max-w-lg mx-auto leading-relaxed">
                  {language === 'ar'
                    ? 'لا يمكن منحك الوصول إلى معلومات بوابة العميل إلا بعد توقيع العقد إلكترونياً.'
                    : 'Access to your portal information cannot be granted unless you sign the contract first.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleLogout}
                  className="min-h-[44px] px-5 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-2"
                >
                  <LogOut className="w-4 h-4" />
                  <span>{language === 'ar' ? 'تسجيل الخروج' : 'Sign Out'}</span>
                </button>
              </div>
            </div>

            {/* Blocking Popup Modal shown immediately on Client Portal sign-in */}
            <div
              className="fixed inset-0 z-[120] bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 overflow-y-auto animate-fade-in"
              role="dialog"
              aria-modal="true"
              aria-labelledby="portal-contract-lock-title"
            >
              <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-3xl shadow-2xl overflow-hidden my-auto max-h-[94vh] flex flex-col">
                {/* Popup Header */}
                <div className="p-5 sm:p-6 bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 text-white shrink-0">
                  <div className="flex items-start gap-3.5">
                    <div className="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur flex items-center justify-center shrink-0">
                      <PenTool className="w-6 h-6 text-white" />
                    </div>
                    <div className="flex-1 min-w-0 text-start">
                      <span className="inline-block text-[10px] font-black uppercase tracking-widest bg-black/20 px-2.5 py-0.5 rounded-full mb-1.5">
                        {language === 'ar' ? 'توقيع العقد مطلوب للمتابعة' : 'Action Required to Unlock Portal'}
                      </span>
                      <h3 id="portal-contract-lock-title" className="text-lg sm:text-xl font-extrabold leading-tight">
                        {language === 'ar'
                          ? 'يرجى توقيع العقد لفتح بوابة العميل'
                          : 'Contract E-Signature Required'}
                      </h3>
                      <p className="text-xs sm:text-sm text-white/95 mt-1 leading-relaxed font-medium">
                        {language === 'ar'
                          ? 'لا يمكن منحك صلاحية الوصول إلى معلومات البوابة (الزيارات، الشهادات، الفواتير) إلا بعد توقيع العقد الإلكتروني أدناه.'
                          : 'You cannot be given access to the portal information (visits, certificates, or invoices) unless you sign the contract below.'}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Popup Scrollable Body */}
                <div className="p-5 sm:p-6 space-y-5 overflow-y-auto flex-1 text-start">
                  {/* Facility Identity Only (No Sensitive Portal Data Exposed) */}
                  <div className="p-3.5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-2xl flex items-center justify-between gap-3 flex-wrap">
                    <div className="min-w-0">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                        {language === 'ar' ? 'المنشأة المسجلة' : 'Registered Facility'}
                      </span>
                      <p className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                        {language === 'ar' && activeClient.nameAr ? activeClient.nameAr : activeClient.name}
                        {activeClient.branchName ? ` (${activeClient.branchName})` : ''}
                      </p>
                    </div>
                    {activeClient.contractFile && (
                      <button
                        type="button"
                        onClick={() => {
                          setModalTab('preview');
                          setShowPdfModal(true);
                        }}
                        className="min-h-[40px] px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shrink-0 shadow-xs"
                      >
                        <FileText className="w-4 h-4" />
                        <span>{language === 'ar' ? 'عرض ملف العقد' : 'View Contract Document'}</span>
                      </button>
                    )}
                  </div>

                  {/* Contract Terms Summary (if available) */}
                  {activeClient.contractTerms && (
                    <div className="p-4 bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900/60 rounded-2xl space-y-1.5 max-h-40 overflow-y-auto">
                      <div className="flex items-center gap-1.5 text-indigo-700 dark:text-indigo-300 text-xs font-bold">
                        <FileText className="w-4 h-4 shrink-0" />
                        <span>{language === 'ar' ? 'شروط العقد' : 'Contract Summary & Terms'}</span>
                      </div>
                      <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                        {activeClient.contractTerms}
                      </p>
                    </div>
                  )}

                  {/* Operations Manager Signature Status (if already captured) */}
                  {activeClient.contractOMSignature && (
                    <div className="p-3.5 bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-2xl flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <div className="min-w-0">
                          <span className="text-xs font-bold text-emerald-900 dark:text-emerald-200 block">
                            {language === 'ar' ? 'توقيع مدير العمليات مكتمل' : 'Operations Manager Signed'}
                          </span>
                          {activeClient.contractOMSigneeName && (
                            <span className="text-[11px] text-emerald-700 dark:text-emerald-300 block truncate">
                              {activeClient.contractOMSigneeName}
                            </span>
                          )}
                        </div>
                      </div>
                      <img
                        src={activeClient.contractOMSignature}
                        alt="Operations Manager Signature"
                        className="h-10 max-w-[110px] object-contain bg-white rounded-lg p-1 border border-emerald-200 shrink-0"
                        referrerPolicy="no-referrer"
                      />
                    </div>
                  )}

                  {contractSignError && (
                    <div className="p-3.5 bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs rounded-xl font-bold flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>{contractSignError}</span>
                    </div>
                  )}

                  {/* Client E-Signature Board */}
                  <div className="space-y-2">
                    <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      {language === 'ar' ? 'توقيع ممثل العميل الإلكتروني *' : 'Your E-Signature (Required to Unlock) *'}
                    </label>
                    <SignaturePad
                      id="portal-gate-signature-pad"
                      placeholder={language === 'ar' ? 'ارسم توقيعك بالإصبع أو الماوس هنا' : 'Sign inside this box with your finger or mouse'}
                      value={portalClientSignature}
                      onChange={(sig) => {
                        setPortalClientSignature(sig);
                        if (contractSignError) setContractSignError(null);
                      }}
                      signeeName={portalClientSigneeName}
                      onSigneeNameChange={(val) => {
                        setPortalClientSigneeName(val);
                        if (contractSignError) setContractSignError(null);
                      }}
                      signeePlaceholder={language === 'ar' ? 'اكتب اسمك الكامل وصفتك...' : 'Enter your full name & title...'}
                    />
                  </div>
                </div>

                {/* Popup Footer Buttons */}
                <div className="p-4 sm:p-5 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="min-h-[46px] px-4 py-2.5 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition cursor-pointer flex items-center justify-center gap-2 order-2 sm:order-1"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>{language === 'ar' ? 'تسجيل الخروج' : 'Sign Out'}</span>
                  </button>
                  <SaveActionButton
                    type="button"
                    onClick={handleSubmitContractSignature}
                    isLoading={isSavingContractSignatures}
                    hasError={Boolean(contractSignError)}
                    isAr={language === 'ar'}
                    savingText={language === 'ar' ? 'جاري اعتماد التوقيع وفتح البوابة...' : 'Saving Signature & Unlocking...'}
                    savedText={language === 'ar' ? 'تم اعتماد التوقيع' : 'Contract Signed'}
                    className="min-h-[48px] flex-1 sm:flex-initial px-6 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-extrabold transition cursor-pointer flex items-center justify-center gap-2 shadow-lg order-1 sm:order-2"
                  >
                    <CheckCircle2 className="w-5 h-5" />
                    <span>{language === 'ar' ? 'توقيع العقد وفتح البوابة' : 'Sign Contract & Unlock Portal'}</span>
                  </SaveActionButton>
                </div>
              </div>
            </div>
          </div>
        ) : activeClient.isFranchise && isFranchiseOverviewMode ? (
          /* FRANCHISE OWNER ALL-BRANCHES UNIFIED DASHBOARD */
          <FranchiseOverviewDashboard
            franchiseName={activeClient.franchiseName || activeClient.name}
            franchiseId={activeClient.franchiseId || activeClient.id || ''}
            branches={franchiseBranches}
            serviceLogs={effectiveServiceLogs}
            billingRecords={effectiveBillingRecords}
            serviceRequests={serviceRequests}
            clientReports={clientReports}
            offDays={offDays}
            language={language}
            seniorMode={seniorMode}
            onSelectBranch={(branch) => {
              handleSelectBranch(branch);
              setIsFranchiseOverviewMode(false);
              if (typeof window !== 'undefined') {
                sessionStorage.removeItem('wingi_portal_franchise_overview_mode');
                const branchUrl = generateSecurePortalUrl(branch).replace(window.location.origin, '');
                window.history.replaceState({}, '', branchUrl || `?portal=1&client=${encodeURIComponent(branch.id || '')}`);
              }
            }}
            onOpenCertificate={(log, branch) => {
              setCertificateClientOverride(branch);
              setSelectedCertificateLog(log);
            }}
            onShowBranchQr={(branch) => {
              setQrClientOverride(branch);
              setShowInstantQrModal(true);
            }}
            onPayInvoice={(bill) => {
              setSelectedInvoice(bill);
              setPaymentSuccess(false);
            }}
            onViewInvoice={(bill) => {
              setInvoicePreviewLang(language);
              setViewingInvoice(bill);
            }}
            onRequestServiceForBranch={(branch) => {
              handleSelectBranch(branch);
              setIsFranchiseOverviewMode(false);
              setActiveTab('request');
              if (typeof window !== 'undefined') {
                sessionStorage.removeItem('wingi_portal_franchise_overview_mode');
              }
            }}
            onExitFranchise={handleLogout}
          />
        ) : (
          /* SIMPLE 4-SECTION CUSTOMER PORTAL */
          <div className="space-y-5">
            {/* Compact Native App Facility Header */}
            <div className={`${cardClass} p-3.5 sm:p-4 rounded-[22px] flex flex-col gap-3 w-full`}>
              <div className="flex items-center justify-between gap-2.5 min-w-0">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('home')}
                    className="w-10 h-10 rounded-2xl bg-[#23bcc3]/12 text-[#0d949b] dark:text-[#4ad6dc] flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition"
                    title={language === 'ar' ? 'الرئيسية' : 'Home'}
                  >
                    <Building2 className="w-5 h-5" />
                  </button>
                  <div className="min-w-0">
                    {activeClient.isFranchise && activeClient.franchiseName && (
                      <div className="text-[11px] font-semibold text-[#0d949b] dark:text-[#4ad6dc] truncate leading-tight">
                        {activeClient.franchiseName}
                      </div>
                    )}
                    <h2 className="text-[15px] sm:text-lg font-extrabold text-slate-900 dark:text-white leading-tight truncate">
                      {language === 'ar' && activeClient.nameAr
                        ? activeClient.nameAr
                        : activeClient.isFranchise && activeClient.branchName
                          ? activeClient.branchName
                          : activeClient.name}
                    </h2>
                    <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      <span className="truncate">{activeClient.location}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums whitespace-nowrap">{activeClient.phone}</span>
                    </div>
                  </div>
                </div>

                {/* Notification Bell + Compact Inspector QR Action */}
                <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                  <div data-tour="client-notification-bell" className="shrink-0">
                    <ClientNotificationBell
                      client={activeClient}
                      language={language}
                      onNavigateTab={(tab) => setActiveTab(tab as any)}
                      onOpenDevicePushModal={() => setIsClientPushModalOpen(true)}
                      serviceLogs={clientLogs}
                      billingRecords={clientBills}
                    />
                  </div>
                  <button
                    type="button"
                    data-tour="client-instant-qr"
                    id="btn-instant-qr-compliance"
                    onClick={() => setShowInstantQrModal(true)}
                    className="min-h-[42px] px-3 sm:px-4 bg-[#0d949b] hover:bg-[#0b7f85] text-white rounded-2xl text-xs sm:text-sm font-bold transition cursor-pointer flex items-center justify-center gap-1.5 shadow-xs whitespace-nowrap active:scale-95"
                  >
                    <QrCode className="w-4 h-4 shrink-0" />
                    <span className="sm:hidden">QR</span>
                    <span className="hidden sm:inline">{language === 'ar' ? 'رمز QR للمفتش' : 'Inspector QR'}</span>
                  </button>
                </div>
              </div>

              {activeClient.isFranchise && franchiseBranches.length > 1 && (
                <select
                  id="portal-branch-selector"
                  value={activeClient.id}
                  onChange={(e) => {
                    const match = effectiveClients.find((c) => c.id === e.target.value);
                    if (match) handleSelectBranch(match);
                  }}
                  className="w-full sm:w-auto sm:max-w-[320px] min-h-[42px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 px-3 rounded-xl focus:outline-none focus:border-[#23bcc3] cursor-pointer truncate"
                >
                  {franchiseBranches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.branchName ? `${branch.name} (${branch.branchName})` : branch.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Urgent Broadcast Banner (if any) */}
            {activeBroadcasts
              .filter(b => !dismissedBroadcastIds.has(b.id))
              .slice(0, 2)
              .map(b => (
                <div
                  key={b.id}
                  className={`p-4 rounded-2xl border shadow-sm transition-all flex items-start justify-between gap-3 ${
                    b.priority === 'urgent'
                      ? 'bg-rose-950 border-rose-700 text-white'
                      : 'bg-slate-900 border-indigo-700 text-white'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className={`p-2 rounded-xl shrink-0 ${b.priority === 'urgent' ? 'bg-rose-600 text-white' : 'bg-indigo-600 text-white'}`}>
                      <Radio className="w-4 h-4" />
                    </div>
                    <div className="space-y-1 text-start">
                      <div className="flex items-center gap-2 text-xs text-slate-300">
                        <span className="font-bold text-white">{b.title}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{new Date(b.timestamp).toLocaleDateString(language === 'ar' ? 'ar-AE' : 'en-US')}</span>
                      </div>
                      <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-wrap">{b.message}</p>
                      {b.mediaUrl && (
                        <div className="pt-1.5">
                          <img src={b.mediaUrl} alt="Notice" className="max-h-36 rounded-xl border border-white/20 object-cover" referrerPolicy="no-referrer" />
                        </div>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setDismissedBroadcastIds(prev => {
                        const next = new Set(prev);
                        next.add(b.id);
                        try {
                          localStorage.setItem('wingi_dismissed_broadcasts', JSON.stringify(Array.from(next)));
                        } catch (e) {}
                        return next;
                      });
                    }}
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-white/10 transition cursor-pointer shrink-0"
                    title={language === 'ar' ? 'إخفاء' : 'Dismiss'}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ))}

            {/* 4 CRYSTAL-CLEAR MAIN TABS */}
            {(() => {
              const isVisitsGroup = ['certificates', 'services', 'schedules'].includes(activeTab);
              const isHelpGroup = ['request', 'report', 'feedback', 'messages', 'ai_assistant'].includes(activeTab);
              const isBillsGroup = ['billing', 'overview', 'account'].includes(activeTab);

              const navItems = [
                { id: 'home' as const, shortLabel: language === 'ar' ? 'الرئيسية' : 'Home', label: language === 'ar' ? 'الرئيسية' : 'Home', icon: Home, active: activeTab === 'home' },
                { id: 'certificates' as const, shortLabel: language === 'ar' ? 'الزيارات' : 'Visits', label: language === 'ar' ? 'الزيارات' : 'Visits', icon: Award, active: isVisitsGroup, tour: 'client-tab-certificates' },
                { id: 'request' as const, shortLabel: language === 'ar' ? 'حجز' : 'Book', label: language === 'ar' ? 'حجز ومساعدة' : 'Book', icon: PlusCircle, active: isHelpGroup, tour: 'client-tab-request' },
                { id: 'billing' as const, shortLabel: language === 'ar' ? 'الفواتير' : 'Bills', label: language === 'ar' ? 'الفواتير' : 'Bills', icon: CreditCard, active: isBillsGroup, badge: outstandingInvoicesCount > 0 ? outstandingInvoicesCount : undefined, tour: 'client-tab-billing' }
              ];
              const activeNavIndex = Math.max(0, navItems.findIndex((item) => item.active));

              return (
                <div ref={portalTabsBarRef} className="space-y-3 no-print">
                  <nav
                    aria-label="Portal Navigation"
                    className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] inset-x-0 z-40 flex justify-center px-3 pointer-events-none"
                  >
                    <div className="pointer-events-auto relative grid grid-cols-4 w-full max-w-[440px] p-1.5 rounded-[28px] wingi-glass-dock">
                      <div
                        aria-hidden="true"
                        className="wingi-glass-active-bubble absolute top-1.5 bottom-1.5 rounded-[22px] pointer-events-none"
                        style={{
                          width: 'calc((100% - 12px) / 4)',
                          insetInlineStart: '6px',
                          transform: `translate3d(${(isRtl ? -activeNavIndex : activeNavIndex) * 100}%, 0, 0)`
                        }}
                      />
                      {navItems.map((item) => {
                        const IconComp = item.icon;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            data-tour={item.tour}
                            onClick={() => {
                              setActiveTab(item.id);
                              if (typeof window !== 'undefined') {
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }
                            }}
                            className={`relative z-10 min-w-0 w-full min-h-[54px] px-1 rounded-[22px] text-[11px] font-bold transition-colors flex flex-col items-center justify-center gap-1 cursor-pointer whitespace-nowrap active:scale-95 ${
                              item.active
                                ? 'text-white'
                                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                            }`}
                          >
                            <div className="relative flex items-center justify-center shrink-0">
                              <IconComp className="w-[19px] h-[19px] shrink-0" />
                              {item.badge && (
                                <span className={`absolute -top-1.5 -end-2.5 px-1 min-w-[16px] h-4 rounded-full text-[10px] font-extrabold tabular-nums flex items-center justify-center ${item.active ? 'bg-white text-[#0d949b]' : 'bg-amber-500 text-white'}`}>
                                  {item.badge}
                                </span>
                              )}
                            </div>
                            <span className="leading-none">{item.shortLabel}</span>
                          </button>
                        );
                      })}
                    </div>
                  </nav>

                  {/* Origin-Aware Contextual Sub-Tab Menu inside grouped sections */}
                  {isVisitsGroup && (
                    <div className="flex items-center justify-start">
                      <OriginAwareMenu
                        items={[
                          {
                            id: 'certificates',
                            label: language === 'ar' ? 'الشهادات والسجلات' : 'Certificates',
                            description: language === 'ar' ? 'شهادات النظافة ورمز QR' : 'Past cleanings & QR certs',
                            icon: Award,
                            iconColorClass: 'text-[#0d949b] dark:text-[#4ad6dc]',
                            badge: sortedLogs.length,
                            badgeTone: 'cyan',
                          },
                          {
                            id: 'schedules',
                            label: language === 'ar' ? 'الزيارات القادمة' : 'Next Visits',
                            description: language === 'ar' ? 'مواعيد التنظيف القادمة' : 'Upcoming scheduled dates',
                            icon: Calendar,
                            iconColorClass: 'text-indigo-600 dark:text-indigo-400',
                          },
                        ] as OriginAwareMenuItem[]}
                        activeId={activeTab === 'services' ? 'certificates' : activeTab}
                        onSelect={(id) => setActiveTab(id as any)}
                        language={language === 'ar' ? 'ar' : 'en'}
                        menuTitle={language === 'ar' ? 'الزيارات والشهادات' : 'Visits & Certs'}
                        menuWidth={280}
                        triggerVariant="glass"
                      />
                    </div>
                  )}

                  {isHelpGroup && (
                    <div className="flex items-center justify-start">
                      <OriginAwareMenu
                        items={[
                          {
                            id: 'request',
                            label: language === 'ar' ? 'حجز زيارة' : 'Book Visit',
                            description: language === 'ar' ? 'طلب موعد تنظيف جديد' : 'Order a cleaning visit',
                            icon: PlusCircle,
                            iconColorClass: 'text-emerald-600 dark:text-emerald-400',
                            group: language === 'ar' ? 'الطلبات' : 'Requests',
                          },
                          {
                            id: 'report',
                            label: language === 'ar' ? 'الإبلاغ عن مشكلة' : 'Report Issue',
                            description: language === 'ar' ? 'بلاغ صيانة أو شكوى' : 'Submit a problem report',
                            icon: AlertOctagon,
                            iconColorClass: 'text-rose-600 dark:text-rose-400',
                            group: language === 'ar' ? 'الطلبات' : 'Requests',
                          },
                          {
                            id: 'messages',
                            label: language === 'ar' ? 'الدردشة' : 'Chat',
                            description: language === 'ar' ? 'تواصل مباشر معنا' : 'Direct support chat',
                            icon: MessageSquare,
                            iconColorClass: 'text-[#0d949b] dark:text-[#4ad6dc]',
                            group: language === 'ar' ? 'التواصل والتقييم' : 'Support',
                          },
                          {
                            id: 'feedback',
                            label: language === 'ar' ? 'تقييم الزيارة' : 'Rate Visit',
                            description: language === 'ar' ? 'شاركنا رأيك في الخدمة' : 'Leave feedback',
                            icon: Star,
                            iconColorClass: 'text-amber-500',
                            group: language === 'ar' ? 'التواصل والتقييم' : 'Support',
                          },
                        ] as OriginAwareMenuItem[]}
                        activeId={activeTab === 'ai_assistant' ? 'messages' : activeTab}
                        onSelect={(id) => setActiveTab(id as any)}
                        language={language === 'ar' ? 'ar' : 'en'}
                        menuTitle={language === 'ar' ? 'طلب ومساعدة' : 'Book & Help'}
                        menuWidth={280}
                        triggerVariant="glass"
                      />
                    </div>
                  )}

                  {isBillsGroup && (
                    <div className="flex items-center justify-start">
                      <OriginAwareMenu
                        items={[
                          {
                            id: 'billing',
                            label: language === 'ar' ? 'الفواتير' : 'Bills',
                            description: language === 'ar' ? 'كشف الفواتير وحالة السداد' : 'Invoices & payment status',
                            icon: CreditCard,
                            iconColorClass: 'text-emerald-600 dark:text-emerald-400',
                            badge: outstandingInvoicesCount > 0 ? outstandingInvoicesCount : undefined,
                            badgeTone: 'amber',
                          },
                          {
                            id: 'overview',
                            label: language === 'ar' ? 'العقد والخطة' : 'My Plan',
                            description: language === 'ar' ? 'تفاصيل الاشتراك والخدمة' : 'Contract & schedule',
                            icon: FileText,
                            iconColorClass: 'text-indigo-600 dark:text-indigo-400',
                          },
                          {
                            id: 'account',
                            label: language === 'ar' ? 'الرمز والموقع' : 'PIN & Map',
                            description: language === 'ar' ? 'رمز الدخول وموقع الفرع' : 'Portal PIN & location',
                            icon: Settings,
                            iconColorClass: 'text-slate-600 dark:text-slate-300',
                          },
                        ] as OriginAwareMenuItem[]}
                        activeId={activeTab}
                        onSelect={(id) => setActiveTab(id as any)}
                        language={language === 'ar' ? 'ar' : 'en'}
                        menuTitle={language === 'ar' ? 'الفواتير والحساب' : 'Bills & Account'}
                        menuWidth={280}
                        triggerVariant="glass"
                      />
                    </div>
                  )}
                </div>
              );
            })()}

            {/* TAB CONTENTS */}
            <div className="text-start">
              {/* HOME TAB: ONLY THE 4 ESSENTIALS A CLIENT NEEDS */}
              {activeTab === 'home' && (() => {
                const upcoming = getUpcomingVisits();
                const nextVisit = upcoming[0] || null;
                const formattedNextVisit = nextVisit
                  ? `${parseLocalDate(nextVisit.dateStr).toLocaleDateString(language === 'ar' ? 'ar-AE' : 'en-US', {
                      weekday: 'short'
                    })}, ${formatDateDDMMYYYY(nextVisit.dateStr)}`
                  : null;
                const pendingRequestsCount = branchServiceRequests.filter((r) => r.status === 'pending').length;
                const usingStarterPin = !activeClient.passcode || activeClient.passcode === '1234' || activeClient.passcode === '1111';

                return (
                  <div className="space-y-4 sm:space-y-5 animate-fade-in">
                    {/* Optional Friendly PIN Tip */}
                    {usingStarterPin && (
                      <div className="bg-amber-50 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/70 rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <KeyRound className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                          <span className="text-xs sm:text-sm font-semibold text-amber-950 dark:text-amber-100 truncate">
                            {language === 'ar' ? 'غيّر رمز الدخول الافتراضي' : 'Update your starter PIN'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveTab('account')}
                          className="min-h-[38px] px-3.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0"
                        >
                          {language === 'ar' ? 'تغيير' : 'Set PIN'}
                        </button>
                      </div>
                    )}

                    {/* Mobile-App Hero Card: Next Visit & Quick Certificate/QR Access */}
                    <div className="rounded-[24px] p-5 sm:p-6 bg-gradient-to-br from-[#0d949b] via-[#0e8b96] to-[#0c6c7c] text-white shadow-[0_16px_38px_-14px_rgba(13,148,155,0.52)] space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <p className="text-xs font-medium text-teal-100">
                            {language === 'ar' ? 'موعد التنظيف القادم' : 'Next Cleaning Visit'}
                          </p>
                          <h3 className="text-xl sm:text-2xl font-extrabold tracking-tight tabular-nums leading-snug">
                            {formattedNextVisit
                              ? formattedNextVisit
                              : language === 'ar'
                                ? 'لا توجد مواعيد قريبة'
                                : 'No upcoming visit'}
                          </h3>
                          <p className="text-xs text-teal-100/90 tabular-nums">
                            {mostRecentLog
                              ? language === 'ar'
                                ? `آخر تنظيف: ${formatDateDDMMYYYY(getEffectiveServiceLogDate(mostRecentLog) || mostRecentLog.originalDate)} · ${sortedLogs.length} شهادة`
                                : `Last clean ${formatDateDDMMYYYY(getEffectiveServiceLogDate(mostRecentLog) || mostRecentLog.originalDate)} · ${sortedLogs.length} certs`
                              : language === 'ar'
                                ? 'جاهز للزيارة القادمة'
                                : 'All service records in one place'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveTab('schedules')}
                          className="w-10 h-10 rounded-2xl bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0 transition cursor-pointer"
                          title={language === 'ar' ? 'كل المواعيد' : 'View schedule'}
                          aria-label={language === 'ar' ? 'كل المواعيد' : 'View schedule'}
                        >
                          <Calendar className="w-5 h-5 text-white" />
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        {mostRecentLog ? (
                          <button
                            type="button"
                            onClick={() => setSelectedCertificateLog(mostRecentLog)}
                            className="min-h-[46px] px-3.5 rounded-2xl bg-white text-[#0b6f76] hover:bg-teal-50 text-xs sm:text-sm font-extrabold transition cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap active:scale-[0.98]"
                          >
                            <FileText className="w-4 h-4 shrink-0" />
                            <span>{language === 'ar' ? 'آخر شهادة' : 'Last Cert'}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setActiveTab('certificates')}
                            className="min-h-[46px] px-3.5 rounded-2xl bg-white text-[#0b6f76] hover:bg-teal-50 text-xs sm:text-sm font-extrabold transition cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap active:scale-[0.98]"
                          >
                            <Award className="w-4 h-4 shrink-0" />
                            <span>{language === 'ar' ? 'الشهادات' : 'Certificates'}</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setShowInstantQrModal(true)}
                          className="min-h-[46px] px-3.5 rounded-2xl bg-white/18 hover:bg-white/26 text-white border border-white/25 text-xs sm:text-sm font-bold transition cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap active:scale-[0.98]"
                        >
                          <QrCode className="w-4 h-4 shrink-0" />
                          <span>{language === 'ar' ? 'رمز QR' : 'Show QR'}</span>
                        </button>
                      </div>
                    </div>

                    {/* 2x2 Tactile App Quick Actions (4-col on desktop) */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-3.5">
                      <button
                        type="button"
                        onClick={() => setActiveTab('certificates')}
                        className="min-h-[112px] p-4 rounded-[22px] bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-[#23bcc3]/60 text-start transition cursor-pointer shadow-xs active:scale-[0.98] flex flex-col justify-between gap-2.5"
                      >
                        <div className="w-10 h-10 rounded-xl bg-[#23bcc3]/12 text-[#0d949b] dark:text-[#4ad6dc] flex items-center justify-center">
                          <Award className="w-5 h-5" />
                        </div>
                        <div>
                          <div className="text-[15px] font-bold text-slate-900 dark:text-white leading-tight">
                            {language === 'ar' ? 'الشهادات' : 'Certificates'}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5 truncate">
                            {language === 'ar' ? `${sortedLogs.length} زيارة مسجلة` : `${sortedLogs.length} saved visits`}
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        data-tour="client-request-service"
                        onClick={() => setActiveTab('request')}
                        className="min-h-[112px] p-4 rounded-[22px] bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-[#23bcc3]/60 text-start transition cursor-pointer shadow-xs active:scale-[0.98] flex flex-col justify-between gap-2.5"
                      >
                        <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                          <PlusCircle className="w-5 h-5" />
                        </div>
                        <div>
                          <div className="text-[15px] font-bold text-slate-900 dark:text-white leading-tight">
                            {language === 'ar' ? 'حجز زيارة' : 'Book Visit'}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5 truncate">
                            {pendingRequestsCount > 0
                              ? language === 'ar'
                                ? `${pendingRequestsCount} طلب قيد المتابعة`
                                : `${pendingRequestsCount} open`
                              : language === 'ar'
                                ? 'تنظيف إضافي'
                                : 'Extra clean'}
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveTab('report')}
                        className="min-h-[112px] p-4 rounded-[22px] bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-rose-400 text-start transition cursor-pointer shadow-xs active:scale-[0.98] flex flex-col justify-between gap-2.5"
                      >
                        <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                          <AlertOctagon className="w-5 h-5" />
                        </div>
                        <div>
                          <div className="text-[15px] font-bold text-slate-900 dark:text-white leading-tight">
                            {language === 'ar' ? 'بلاغ مشكلة' : 'Report Issue'}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                            {language === 'ar' ? 'انسداد أو رائحة' : 'Urgent help'}
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveTab('billing')}
                        className="min-h-[112px] p-4 rounded-[22px] bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-amber-400 text-start transition cursor-pointer shadow-xs active:scale-[0.98] flex flex-col justify-between gap-2.5"
                      >
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                            outstandingInvoicesCount > 0
                              ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400'
                              : 'bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400'
                          }`}
                        >
                          <CreditCard className="w-5 h-5" />
                        </div>
                        <div>
                          <div className="text-[15px] font-bold text-slate-900 dark:text-white leading-tight">
                            {language === 'ar' ? 'الفواتير' : 'Bills'}
                          </div>
                          <div
                            className={`text-xs font-semibold tabular-nums mt-0.5 truncate ${
                              outstandingInvoicesCount > 0
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {outstandingInvoicesCount > 0
                              ? language === 'ar'
                                ? `${outstandingBalance.toLocaleString()} د.إ مستحق`
                                : `${outstandingBalance.toLocaleString()} AED due`
                              : language === 'ar'
                                ? 'مدفوعة بالكامل'
                                : 'All paid'}
                          </div>
                        </div>
                      </button>
                    </div>

                    {/* iOS-Style Grouped Quick List */}
                    <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-[22px] overflow-hidden divide-y divide-slate-100 dark:divide-slate-800 shadow-xs">
                      <button
                        type="button"
                        onClick={() => setActiveTab('schedules')}
                        className="w-full min-h-[56px] px-4 py-3 flex items-center gap-3.5 text-start hover:bg-slate-50 dark:hover:bg-slate-800/50 transition cursor-pointer group"
                      >
                        <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                          <Calendar className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {language === 'ar' ? 'جدول الزيارات القادمة' : 'Upcoming Schedule'}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
                            {formattedNextVisit || (language === 'ar' ? 'عرض جميع المواعيد' : 'See upcoming dates')}
                          </div>
                        </div>
                        <ChevronRight className={`w-4 h-4 text-slate-400 shrink-0 transition-transform group-hover:translate-x-0.5 ${isRtl ? 'rotate-180 group-hover:-translate-x-0.5' : ''}`} />
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowServiceMenuModal(true)}
                        className="w-full min-h-[56px] px-4 py-3 flex items-center gap-3.5 text-start hover:bg-slate-50 dark:hover:bg-slate-800/50 transition cursor-pointer group"
                      >
                        <div className="w-9 h-9 rounded-xl bg-[#23bcc3]/12 text-[#0d949b] dark:text-[#4ad6dc] flex items-center justify-center shrink-0">
                          <BookOpen className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {language === 'ar' ? 'قائمة الخدمات والأسعار' : 'Service Menu'}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {language === 'ar' ? 'تصفح الخدمات واطلب بسهولة' : 'Browse services & pricing'}
                          </div>
                        </div>
                        <ChevronRight className={`w-4 h-4 text-slate-400 shrink-0 transition-transform group-hover:translate-x-0.5 ${isRtl ? 'rotate-180 group-hover:-translate-x-0.5' : ''}`} />
                      </button>

                      <a
                        href={`https://wa.me/971543056752?text=${encodeURIComponent(
                          `Hello Wingi Support, I need assistance for ${activeClient.name} (ID: ${activeClient.id}).`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full min-h-[56px] px-4 py-3 flex items-center gap-3.5 text-start hover:bg-slate-50 dark:hover:bg-slate-800/50 transition no-underline group"
                      >
                        <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                          <MessageCircle className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {language === 'ar' ? 'واتساب الدعم' : 'Chat on WhatsApp'}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
                            +971 54 305 6752
                          </div>
                        </div>
                        <ChevronRight className={`w-4 h-4 text-slate-400 shrink-0 transition-transform group-hover:translate-x-0.5 ${isRtl ? 'rotate-180 group-hover:-translate-x-0.5' : ''}`} />
                      </a>

                      <a
                        href="tel:+971543056752"
                        className="w-full min-h-[56px] px-4 py-3 flex items-center gap-3.5 text-start hover:bg-slate-50 dark:hover:bg-slate-800/50 transition no-underline group"
                      >
                        <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                          <Phone className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {language === 'ar' ? 'اتصال مباشر' : 'Call Support'}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
                            +971 54 305 6752
                          </div>
                        </div>
                        <ChevronRight className={`w-4 h-4 text-slate-400 shrink-0 transition-transform group-hover:translate-x-0.5 ${isRtl ? 'rotate-180 group-hover:-translate-x-0.5' : ''}`} />
                      </a>
                    </div>
                  </div>
                );
              })()}
              {activeTab === 'overview' && (
                <div className="grid grid-cols-1 md:grid-cols-12 gap-6 animate-fade-in">
                  
                  {/* Left block - cleaning plan card */}
                  <div className={`md:col-span-7 ${cardClass} p-5 sm:p-6 rounded-3xl space-y-5`}>
                    <div className="flex flex-wrap justify-between items-start gap-3">
                      <div>
                        <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                          {language === 'ar' ? 'خطة التنظيف الخاصة بك' : 'Your Cleaning Plan'}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {language === 'ar' ? 'تفاصيل الخدمة والأسعار ومدة العقد' : 'Your service schedule, pricing, and contract summary'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {renderTabRefreshButton(language === 'ar' ? 'تحديث الخطة' : 'Refresh Plan')}
                        <span className={`px-3 py-1 rounded-xl text-xs font-bold border ${
                          activeClient.status === 'active'
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                            : activeClient.status === 'suspended'
                              ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}>
                          {activeClient.status === 'active'
                            ? (language === 'ar' ? 'نشط' : 'Active')
                            : activeClient.status === 'suspended'
                              ? (language === 'ar' ? 'موقوف مؤقتاً' : 'Paused')
                              : activeClient.status}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 p-4 rounded-2xl">
                        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">{language === 'ar' ? 'نوع الخدمة' : 'Service'}</span>
                        <span className="text-sm font-extrabold text-slate-900 dark:text-white mt-1 block">{activeClient.serviceType || 'Grease Trap Cleaning'}</span>
                      </div>
                      <div className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 p-4 rounded-2xl">
                        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">{language === 'ar' ? 'عدد الزيارات' : 'How Often'}</span>
                        <span className="text-sm font-extrabold text-slate-900 dark:text-white mt-1 block">{formatClientFrequency(activeClient.frequency, language === 'ar')}</span>
                      </div>
                      <div className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 p-4 rounded-2xl">
                        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">{language === 'ar' ? 'سعر الزيارة' : 'Price per Visit'}</span>
                        <span className="text-sm font-extrabold text-emerald-700 dark:text-emerald-400 mt-1 block tabular-nums">
                          {(activeClient.pricePerClean || 0).toLocaleString()} {language === 'ar' ? 'د.إ / زيارة' : 'AED / visit'}
                        </span>
                      </div>
                      <div className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 p-4 rounded-2xl">
                        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">{language === 'ar' ? 'مدة العقد' : 'Contract Length'}</span>
                        <span className="text-sm font-extrabold text-slate-900 dark:text-white mt-1 block">{activeClient.duration || (language === 'ar' ? '12 شهر' : '12 Months')}</span>
                      </div>
                      <div className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 p-4 rounded-2xl">
                        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">{language === 'ar' ? 'موعد الدفع' : 'Payment Timing'}</span>
                        <span className="text-sm font-extrabold text-slate-900 dark:text-white mt-1 block">
                          {activeClient.paymentTiming === 'prepaid'
                            ? (language === 'ar' ? 'مسبق الدفع' : 'Pay Before Visit')
                            : (language === 'ar' ? 'دفع بعد الخدمة' : 'Pay After Visit')}
                        </span>
                      </div>
                      <div className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 p-4 rounded-2xl">
                        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">{language === 'ar' ? 'نظام الفواتير' : 'Billing Cycle'}</span>
                        <span className="text-sm font-extrabold text-slate-900 dark:text-white mt-1 block capitalize">
                          {activeClient.paymentType === 'monthly' ? (language === 'ar' ? 'شهري' : 'Monthly') : (activeClient.paymentType || 'Monthly')}
                        </span>
                      </div>
                      <div className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 p-4 rounded-2xl col-span-2">
                        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">{language === 'ar' ? 'مصائد الدهون المسجلة' : 'Grease Traps'}</span>
                        <div className="mt-1 space-y-1">
                          <span className="text-sm font-extrabold text-indigo-700 dark:text-indigo-400 tabular-nums block">
                            {getClientTrapCount(activeClient)} {language === 'ar' ? 'مصائد' : (getClientTrapCount(activeClient) === 1 ? 'Trap' : 'Traps')}
                          </span>
                          {activeClient.trapLabels && activeClient.trapLabels.some(l => l && l.trim()) && (
                            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                              {activeClient.trapLabels
                                .map((lbl, idx) => (lbl && lbl.trim() ? `#${idx + 1} ${lbl}` : null))
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Contract Period Progress */}
                    {activeClient.duration === 'No Contract' ? (
                      <div className="p-4 bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-2xl space-y-1 text-center">
                        <span className="text-xs font-bold text-slate-500 dark:text-slate-400 block">{language === 'ar' ? 'حالة العقد' : 'Contract Type'}</span>
                        <span className="text-sm font-extrabold text-indigo-600 dark:text-indigo-400 block">
                          {language === 'ar' ? 'بدون عقد مقيد (شهري مفتوح)' : 'Month-to-Month (No Fixed Contract)'}
                        </span>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {language === 'ar' ? 'تستمر الخدمة شهرياً دون مدة التزام ثابتة.' : 'Your plan continues month-to-month without a long lock-in.'}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2 pt-1">
                        <div className="flex justify-between items-center text-xs font-semibold">
                          <span className="text-slate-600 dark:text-slate-300">{language === 'ar' ? 'تقدم مدة العقد' : 'Contract Progress'}</span>
                          <span className="text-slate-500 dark:text-slate-400 tabular-nums">{getContractProgress(activeClient.startDate, activeClient.endDate)}%</span>
                        </div>
                        <div className="w-full h-2.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-indigo-600 rounded-full transition-all duration-500"
                            style={{ width: `${getContractProgress(activeClient.startDate, activeClient.endDate)}%` }}
                          />
                        </div>
                        <div className="flex justify-between items-center text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          <span>{language === 'ar' ? 'البداية:' : 'Start:'} {activeClient.startDate || '—'}</span>
                          <span>{language === 'ar' ? 'النهاية:' : 'End:'} {activeClient.endDate || '—'}</span>
                        </div>
                      </div>
                    )}

                    {/* Contract PDF Copy */}
                    {activeClient.contractFile ? (
                      <div className="pt-1 space-y-2">
                        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">
                          {language === 'ar' ? 'نسخة العقد' : 'Your Contract Document'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setModalTab('preview');
                            setShowPdfModal(true);
                          }}
                          className="w-full text-start p-4 bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 hover:border-indigo-500 rounded-2xl flex items-center justify-between gap-3 transition cursor-pointer group"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-11 h-11 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                              <FileText className="w-5 h-5" />
                            </div>
                            <div className="min-w-0">
                              <span className="block text-sm font-bold text-slate-900 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-indigo-400 truncate">
                                {activeClient.contractFileName || `Contract_${activeClient.name}.pdf`}
                              </span>
                              <span className="block text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                {language === 'ar' ? 'اضغط لعرض العقد الكامل' : 'Tap to open signed contract PDF'}
                              </span>
                            </div>
                          </div>
                          <span className="px-3 py-2 bg-indigo-600 text-white rounded-xl text-xs font-bold flex items-center gap-1 shrink-0">
                            {language === 'ar' ? 'فتح' : 'Open'} <ExternalLink className="w-3.5 h-3.5" />
                          </span>
                        </button>
                      </div>
                    ) : (
                      <div className="p-4 bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-2xl text-center text-slate-500 dark:text-slate-400 text-xs font-medium">
                        {language === 'ar' ? 'لا توجد نسخة عقد مرفوعة بعد.' : 'No contract file has been uploaded yet.'}
                      </div>
                    )}

                    {/* Contract Terms Toggle */}
                    {activeClient.contractTerms && (
                      <div className="pt-1 space-y-3">
                        <button
                          type="button"
                          onClick={() => setShowContractTerms(!showContractTerms)}
                          className={`${btnSecondaryClass} w-full min-h-[44px] py-2.5 px-4 flex items-center justify-center gap-2 select-none font-bold`}
                        >
                          {showContractTerms
                            ? (language === 'ar' ? 'إخفاء شروط العقد' : 'Hide Contract Summary')
                            : (language === 'ar' ? 'قراءة ملخص شروط العقد' : 'Read Contract Summary')}
                          <ChevronDown className={`w-4 h-4 transition-transform duration-300 ${showContractTerms ? 'rotate-180' : ''}`} />
                        </button>

                        {showContractTerms && (
                          <div className="bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900/60 rounded-2xl p-4 space-y-2 text-start animate-fade-in">
                            <div className="flex items-center gap-1.5 text-indigo-700 dark:text-indigo-300 text-xs font-bold">
                              <FileText className="w-4 h-4" />
                              <span>{language === 'ar' ? 'ملخص البنود' : 'Key Terms'}</span>
                            </div>
                            <p className="text-slate-700 dark:text-slate-200 text-xs sm:text-sm leading-relaxed whitespace-pre-line">
                              {activeClient.contractTerms}
                            </p>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Contract E-Signatures when signature pending */}
                    {activeClient.contractFile && activeClient.contractIsAlreadySigned === false && (
                      <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4">
                        <div className="flex items-center gap-2">
                          <PenTool className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                          <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                            {language === 'ar' ? 'توقيع العقد مطلوب' : 'Please Sign Your Contract'}
                          </h4>
                        </div>

                        {contractSignSuccess && (
                          <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs rounded-xl font-bold">
                            {contractSignSuccess}
                          </div>
                        )}
                        {contractSignError && (
                          <div className="p-3.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs rounded-xl font-bold">
                            {contractSignError}
                          </div>
                        )}

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          {/* Manager Signature Panel */}
                          <div className="p-4 bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-2xl">
                            <span className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                              {language === 'ar' ? '1. توقيع مدير العمليات' : '1. Operations Manager'}
                            </span>
                            {activeClient.contractOMSignature ? (
                              <div className="space-y-2 mt-2">
                                <div className="border border-slate-200 dark:border-slate-700 rounded-xl p-3 flex items-center justify-center bg-white">
                                  <img
                                    src={activeClient.contractOMSignature}
                                    alt="Manager Signature"
                                    className="max-h-16 object-contain"
                                    referrerPolicy="no-referrer"
                                  />
                                </div>
                                <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                                  {language === 'ar' ? 'تم التوقيع بواسطة:' : 'Signed by:'} {activeClient.contractOMSigneeName || 'Operations Manager'}
                                </span>
                              </div>
                            ) : (
                              <div className="space-y-3 mt-2">
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                  {language === 'ar' ? 'بانتظار توقيع المدير (أو التوقيع هنا مباشرة)' : 'Manager signature (sign here if manager is with you)'}
                                </p>
                                <SignaturePad
                                  placeholder="Draw Manager Signature"
                                  value={portalOMSignature}
                                  onChange={setPortalOMSignature}
                                  signeeName={portalOMSigneeName}
                                  onSigneeNameChange={setPortalOMSigneeName}
                                  signeePlaceholder="Manager's Name"
                                />
                              </div>
                            )}
                          </div>

                          {/* Client Signature Panel */}
                          <div className="p-4 bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-2xl">
                            <span className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                              {language === 'ar' ? '2. توقيعك' : '2. Your Signature'}
                            </span>
                            {activeClient.contractClientSignature ? (
                              <div className="space-y-2 mt-2">
                                <div className="border border-slate-200 dark:border-slate-700 rounded-xl p-3 flex items-center justify-center bg-white">
                                  <img
                                    src={activeClient.contractClientSignature}
                                    alt="Client Signature"
                                    className="max-h-16 object-contain"
                                    referrerPolicy="no-referrer"
                                  />
                                </div>
                                <span className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                                  {language === 'ar' ? 'تم التوقيع بواسطة:' : 'Signed by:'} {activeClient.contractClientSigneeName}
                                </span>
                              </div>
                            ) : (
                              <div className="space-y-3 mt-2">
                                <SignaturePad
                                  placeholder="Sign with your finger"
                                  value={portalClientSignature}
                                  onChange={setPortalClientSignature}
                                  signeeName={portalClientSigneeName}
                                  onSigneeNameChange={setPortalClientSigneeName}
                                  signeePlaceholder="Your Full Name"
                                />
                              </div>
                            )}
                          </div>
                        </div>

                        {(!activeClient.contractClientSignature || (!activeClient.contractOMSignature && portalOMSignature)) && (
                          <SaveActionButton
                            type="button"
                            fullWidth
                            onClick={handleSubmitContractSignature}
                            isLoading={isSavingContractSignatures}
                            hasError={Boolean(contractSignError)}
                            isAr={language === 'ar'}
                            savingText={language === 'ar' ? 'جاري حفظ التوقيع...' : 'Saving Signature...'}
                            savedText={language === 'ar' ? 'تم اعتماد التوقيع' : 'Signature Saved'}
                            className="w-full min-h-[48px] py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm rounded-xl transition cursor-pointer flex items-center justify-center gap-2"
                          >
                            <Check className="w-5 h-5" />
                            <span>{language === 'ar' ? 'اعتماد التوقيع' : 'Save & Submit Signature'}</span>
                          </SaveActionButton>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Right block - upcoming schedule & help */}
                  <div className="md:col-span-5 space-y-5">
                    {renderUpcomingSchedule()}

                    <div className="bg-indigo-50 dark:bg-slate-900 p-4 rounded-2xl border border-indigo-200 dark:border-slate-800 text-center space-y-2">
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        {language === 'ar' ? 'هل تريد تعديل خطتك أو موعدك؟' : 'Need to change your plan or cleaning day?'}
                      </p>
                      <a
                        href="tel:+971543056752"
                        className="inline-flex items-center gap-1.5 text-sm font-extrabold text-indigo-700 dark:text-indigo-400 hover:underline tabular-nums"
                      >
                        <Phone className="w-4 h-4" />
                        <span>{language === 'ar' ? 'اتصل بنا: 0543056752' : 'Call +971 54 305 6752'}</span>
                      </a>
                    </div>
                  </div>
                </div>
              )}

              {/* Schedules Dedicated Tab */}
              {activeTab === 'schedules' && (
                <div className="space-y-5 animate-fade-in">
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
                    <div className="md:col-span-6 space-y-5">
                      {renderUpcomingSchedule()}
                    </div>

                    <div className="md:col-span-6 space-y-5">
                      {/* Simple Plan Summary */}
                      <div className={`${cardClass} p-5 rounded-3xl space-y-4`}>
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-base font-extrabold text-slate-900 dark:text-white">
                            {language === 'ar' ? 'جدول التنظيف المعتمد' : 'Your Regular Cleaning Schedule'}
                          </h4>
                          {renderTabRefreshButton(language === 'ar' ? 'تحديث' : 'Refresh')}
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70">
                            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">{language === 'ar' ? 'التكرار' : 'How Often'}</span>
                            <span className="text-sm font-extrabold text-indigo-700 dark:text-indigo-400 mt-1 block">{formatClientFrequency(activeClient.frequency, language === 'ar')}</span>
                          </div>
                          <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70">
                            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">{language === 'ar' ? 'الخدمة' : 'Service'}</span>
                            <span className="text-sm font-extrabold text-slate-900 dark:text-white mt-1 block">{activeClient.serviceType || 'Grease Trap Cleaning'}</span>
                          </div>
                        </div>
                      </div>

                      {/* Quick Recent Completed Visits */}
                      <div className={`${cardClass} p-5 rounded-3xl space-y-4`}>
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-base font-extrabold text-slate-900 dark:text-white">
                            {language === 'ar' ? 'آخر الزيارات المكتملة' : 'Recent Completed Visits'}
                          </h4>
                          <button
                            type="button"
                            onClick={() => setActiveTab('certificates')}
                            className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                          >
                            {language === 'ar' ? 'كل السجلات ←' : 'See all →'}
                          </button>
                        </div>

                        {sortedLogs.length === 0 ? (
                          <div className="p-6 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl space-y-2">
                            <Folder className="w-6 h-6 text-slate-400 mx-auto" />
                            <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                              {language === 'ar' ? 'لا توجد زيارات منفذة بعد.' : 'No completed cleanings recorded yet.'}
                            </p>
                          </div>
                        ) : (
                          <div className="space-y-2.5">
                            {sortedLogs.slice(0, 4).map(log => (
                              <div key={log.id} className="p-3.5 bg-slate-50 dark:bg-slate-950/60 rounded-2xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                                <div className="min-w-0">
                                  <p className="text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                                    {formatDateDDMMYYYY(getEffectiveServiceLogDate(log) || log.originalDate)}
                                  </p>
                                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                    {log.timeIn || '08:30'} – {log.timeOut || '10:00'} · {log.status === 'done' ? (language === 'ar' ? 'مكتمل' : 'Completed') : (log.status || 'Done')}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedCertificateLog(log);
                                    setActiveTab('certificates');
                                  }}
                                  className="min-h-[40px] px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition flex items-center gap-1.5 shrink-0 cursor-pointer"
                                >
                                  <FileText className="w-3.5 h-3.5" />
                                  <span>{language === 'ar' ? 'الشهادة' : 'Certificate'}</span>
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {(activeTab === 'certificates' || activeTab === 'services') && (() => {

                const renderLogProofDetails = (log: ServiceLog) => (
                  <div className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 p-4 rounded-2xl text-start space-y-4 mt-3">
                    {/* Technician Reported Grease Trap Issue Alert */}
                    {log.hasIssue && (
                      <div className="p-4 bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 rounded-2xl space-y-2 text-start">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <div className="p-1.5 bg-rose-600 text-white rounded-lg">
                              <AlertTriangle className="w-4 h-4" />
                            </div>
                            <div>
                              <span className="block text-xs sm:text-sm font-extrabold text-rose-900 dark:text-rose-200">
                                {language === 'ar' ? 'ملاحظة مهمة من الفني' : 'Issue Found by Technician'}
                              </span>
                              <span className="block text-xs text-rose-700 dark:text-rose-300">
                                {language === 'ar' ? 'يرجى الانتباه لهذه الملاحظة' : 'Recommended for your attention'}
                              </span>
                            </div>
                          </div>
                          <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-rose-600 text-white">
                            {(log.issueSeverity || 'HIGH').toUpperCase()}
                          </span>
                        </div>

                        {log.issueTypes && log.issueTypes.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {log.issueTypes.map((type, idx) => (
                              <span key={idx} className="text-xs font-bold bg-rose-100 dark:bg-rose-900/80 text-rose-900 dark:text-rose-100 border border-rose-300 dark:border-rose-700 px-2.5 py-0.5 rounded-lg">
                                {type}
                              </span>
                            ))}
                          </div>
                        )}

                        {log.issueDetails && (
                          <p className="text-xs text-rose-950 dark:text-rose-100 font-medium leading-relaxed bg-white dark:bg-slate-900 p-3 rounded-xl border border-rose-200 dark:border-rose-800">
                            {log.issueDetails}
                          </p>
                        )}
                      </div>
                    )}

                    <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                      <Camera className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      <span>{language === 'ar' ? 'صور قبل وبعد التنظيف' : 'Before & After Photos'}</span>
                    </h4>

                    {/* Before & After Photos */}
                    {(() => {
                      const beforeImgs = Array.from(
                        new Set([log.beforePicture, ...(log.beforeMedia || [])].filter(isRealDataImageUrl))
                      ) as string[];
                      const afterImgs = Array.from(
                        new Set([log.afterPicture, ...(log.afterMedia || [])].filter(isRealDataImageUrl))
                      ) as string[];
                      const issueImgs = Array.from(
                        new Set((log.damagePhotos || []).filter(isRealDataImageUrl))
                      ) as string[];
                      const primaryBefore = beforeImgs[0];
                      const extraBefore = beforeImgs.slice(1);
                      const primaryAfter = afterImgs[0];
                      const extraAfter = afterImgs.slice(1);

                      return (
                        <>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                            {/* Before view */}
                            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2">
                              <div className="flex justify-between items-center">
                                <span className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                                  <Camera className="w-3.5 h-3.5 text-rose-500" />
                                  {language === 'ar' ? 'قبل التنظيف' : 'Before Cleaning'} ({beforeImgs.length})
                                </span>
                              </div>
                              {primaryBefore ? (() => {
                                const primaryTrap = resolveMediaTrapInfo(log, 'before', primaryBefore, 0);
                                return (
                                  <div
                                    onClick={() => openPhotoGallery(log, primaryBefore)}
                                    className="h-32 bg-slate-100 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden cursor-zoom-in hover:border-indigo-500 transition relative group"
                                  >
                                    <img src={primaryBefore} alt="Before cleaning" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                                    {primaryTrap.trapNumber && (
                                      <span className="absolute top-2 start-2 bg-indigo-600/95 text-white text-[11px] font-bold px-2 py-0.5 rounded-md shadow">
                                        {getTrapShortBadge(primaryTrap.trapNumber, language === 'ar', primaryTrap.trapLabel)}
                                      </span>
                                    )}
                                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                                      <span className="text-xs font-bold text-white bg-indigo-600 px-3 py-1.5 rounded-lg">
                                        {language === 'ar' ? 'تكبير الصورة' : 'Tap to Zoom'}
                                      </span>
                                    </div>
                                  </div>
                                );
                              })() : (
                                <div className="h-28 bg-slate-50 dark:bg-slate-950 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl flex flex-col items-center justify-center p-3 text-center">
                                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                                    {language === 'ar' ? 'تم التنظيف الكامل وإزالة الدهون' : 'Before photo not attached'}
                                  </span>
                                </div>
                              )}

                              {extraBefore.length > 0 && (
                                <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
                                    {language === 'ar' ? 'صور إضافية (قبل):' : 'More before photos:'}
                                  </span>
                                  <div className="flex flex-wrap gap-2">
                                    {extraBefore.map((mediaSrc, idx) => {
                                      const trapInfo = resolveMediaTrapInfo(log, 'before', mediaSrc, idx + 1);
                                      return (
                                        <div
                                          key={idx}
                                          onClick={() => openPhotoGallery(log, mediaSrc)}
                                          className="w-12 h-12 bg-slate-100 dark:bg-slate-950 rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden cursor-zoom-in hover:border-indigo-500 transition relative shrink-0"
                                        >
                                          <img src={mediaSrc} alt={`Before ${idx + 2}`} className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                                          {trapInfo.trapNumber && (
                                            <span className="absolute bottom-0 inset-x-0 bg-indigo-950/90 text-white text-[9px] font-bold text-center py-0.5 leading-none">
                                              #{trapInfo.trapNumber}
                                            </span>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}
                            </div>

                            {/* After view */}
                            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2">
                              <div className="flex justify-between items-center">
                                <span className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                                  <Camera className="w-3.5 h-3.5 text-emerald-500" />
                                  {language === 'ar' ? 'بعد التنظيف' : 'After Cleaning'} ({afterImgs.length})
                                </span>
                              </div>
                              {primaryAfter ? (() => {
                                const primaryAfterTrap = resolveMediaTrapInfo(log, 'after', primaryAfter, 0);
                                return (
                                  <div
                                    onClick={() => openPhotoGallery(log, primaryAfter)}
                                    className="h-32 bg-slate-100 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden cursor-zoom-in hover:border-indigo-500 transition relative group"
                                  >
                                    <img src={primaryAfter} alt="After cleaning" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                                    {primaryAfterTrap.trapNumber && (
                                      <span className="absolute top-2 start-2 bg-emerald-600/95 text-white text-[11px] font-bold px-2 py-0.5 rounded-md shadow">
                                        {getTrapShortBadge(primaryAfterTrap.trapNumber, language === 'ar', primaryAfterTrap.trapLabel)}
                                      </span>
                                    )}
                                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                                      <span className="text-xs font-bold text-white bg-indigo-600 px-3 py-1.5 rounded-lg">
                                        {language === 'ar' ? 'تكبير الصورة' : 'Tap to Zoom'}
                                      </span>
                                    </div>
                                  </div>
                                );
                              })() : (
                                <div className="h-28 bg-slate-50 dark:bg-slate-950 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl flex flex-col items-center justify-center p-3 text-center">
                                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                                    {language === 'ar' ? 'تم التنظيف والغسيل والتعقيم' : 'After photo not attached'}
                                  </span>
                                </div>
                              )}

                              {extraAfter.length > 0 && (
                                <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
                                    {language === 'ar' ? 'صور إضافية (بعد):' : 'More after photos:'}
                                  </span>
                                  <div className="flex flex-wrap gap-2">
                                    {extraAfter.map((mediaSrc, idx) => {
                                      const trapInfo = resolveMediaTrapInfo(log, 'after', mediaSrc, idx + 1);
                                      return (
                                        <div
                                          key={idx}
                                          onClick={() => openPhotoGallery(log, mediaSrc)}
                                          className="w-12 h-12 bg-slate-100 dark:bg-slate-950 rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden cursor-zoom-in hover:border-indigo-500 transition relative shrink-0"
                                        >
                                          <img src={mediaSrc} alt={`After ${idx + 2}`} className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                                          {trapInfo.trapNumber && (
                                            <span className="absolute bottom-0 inset-x-0 bg-emerald-950/90 text-white text-[9px] font-bold text-center py-0.5 leading-none">
                                              #{trapInfo.trapNumber}
                                            </span>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>

                          {issueImgs.length > 0 && (
                            <div className="bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 rounded-xl p-3 space-y-2 text-xs">
                              <span className="font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                                <Camera className="w-3.5 h-3.5 text-rose-600" />
                                {language === 'ar' ? 'صور الملاحظات والأعطال الفنية' : 'Inspection Issue Media'} ({issueImgs.length})
                              </span>
                              <div className="flex flex-wrap gap-2">
                                {issueImgs.map((mediaSrc, idx) => {
                                  const trapInfo = resolveMediaTrapInfo(log, 'damage', mediaSrc, idx);
                                  return (
                                    <div
                                      key={idx}
                                      onClick={() => openPhotoGallery(log, mediaSrc)}
                                      className="w-16 h-16 bg-slate-100 dark:bg-slate-950 rounded-lg border border-rose-200 dark:border-rose-800 overflow-hidden cursor-zoom-in hover:border-rose-500 transition relative shrink-0"
                                    >
                                      <img src={mediaSrc} alt={`Issue ${idx + 1}`} className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                                      {trapInfo.trapNumber && (
                                        <span className="absolute bottom-0 inset-x-0 bg-rose-950/90 text-white text-[9px] font-bold text-center py-0.5 leading-none">
                                          #{trapInfo.trapNumber}
                                        </span>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </>
                      );
                    })()}

                    {/* Sign-off Details */}
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                      <div className="space-y-0.5">
                        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">
                          {language === 'ar' ? 'تم التأكيد بواسطة' : 'Confirmed by'}
                        </span>
                        <span className="text-sm font-bold text-slate-900 dark:text-white">
                          {log.isSigned === false
                            ? (language === 'ar' ? 'زيارة بدون توقيع' : 'Unsigned Visit')
                            : (log.clientSigneeName || activeClient?.name || 'Site Supervisor')}
                        </span>
                      </div>

                      <div className="shrink-0">
                        {isValidSignatureDataUrl(log.clientSignature) ? (
                          <div
                            onClick={() => setLightboxImage(log.clientSignature || null)}
                            className="h-12 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1 bg-white flex items-center justify-center cursor-zoom-in transition"
                            title={language === 'ar' ? 'اضغط لتكبير التوقيع' : 'Tap to zoom signature'}
                          >
                            <img src={log.clientSignature} alt="Signature" className="h-full object-contain" referrerPolicy="no-referrer" />
                          </div>
                        ) : log.isSigned === false ? (
                          <div className="px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs font-bold text-amber-800 dark:text-amber-300">
                            {log.unsignedReasonCategory || (language === 'ar' ? 'بدون توقيع' : 'Unsigned')}
                          </div>
                        ) : (
                          <div className="px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                            {language === 'ar' ? 'زيارة موثقة ✓' : 'Verified Visit ✓'}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );

                return (
                  <div className="space-y-5 animate-fade-in">
                    {/* Prominent Inspector QR Quick Banner */}
                    <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3 text-start">
                        <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                          <QrCode className="w-5 h-5" />
                        </div>
                        <div>
                          <h4 className="text-sm font-extrabold text-emerald-950 dark:text-emerald-100">
                            {language === 'ar' ? 'هل يوجد مفتش بلدية الآن؟' : 'Health Inspector at Your Door?'}
                          </h4>
                          <p className="text-xs text-emerald-800 dark:text-emerald-300">
                            {language === 'ar' ? 'اعرض رمز التحقق الفوري فوراً بضغطة واحدة.' : 'Show your verified QR code and download official certificates in 1 tap.'}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowInstantQrModal(true)}
                        className="min-h-[44px] px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer flex items-center justify-center gap-2 shrink-0 whitespace-nowrap"
                      >
                        <QrCode className="w-4 h-4" />
                        <span>{language === 'ar' ? 'إبراز رمز QR الآن' : 'Show Inspector QR'}</span>
                      </button>
                    </div>

                    {/* Loading Records State */}
                    {isSyncingLogs && pastLogs.length === 0 ? (
                      <div className="p-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl flex flex-col items-center justify-center text-center space-y-2 shadow-xs">
                        <WingiLoader fullScreen={false} size="sm" />
                        <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
                          {language === 'ar' ? 'جاري تحميل السجلات والشهادات...' : 'Loading your cleanings & certificates...'}
                        </p>
                      </div>
                    ) : (
                      <>
                        {/* MOST RECENT CLEANING - FEATURED CARD */}
                        {mostRecentLog && (
                          <div className={`${cardClass} border-2 border-emerald-500/40 dark:border-emerald-700/60 p-5 sm:p-6 rounded-3xl space-y-4`}>
                            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                                    {language === 'ar' ? 'أحدث عملية تنظيف' : 'Latest Cleaning'}
                                  </span>
                                  {activeClient.isFranchise && (
                                    <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                                      · {branchNameForBill(mostRecentLog.clientId || '')}
                                    </span>
                                  )}
                                </div>
                                <h3 className="text-xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                                  {formatDateDDMMYYYY(getEffectiveServiceLogDate(mostRecentLog) || mostRecentLog.originalDate)}
                                </h3>
                                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 tabular-nums">
                                  {language === 'ar' ? 'الوقت:' : 'Time:'} {mostRecentLog.timeIn || '08:30'} – {mostRecentLog.timeOut || '10:00'} ·{' '}
                                  <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                                    {mostRecentLog.status === 'done' ? (language === 'ar' ? 'مكتمل ✓' : 'Completed ✓') : mostRecentLog.status}
                                  </span>
                                </p>
                              </div>

                              {mostRecentLog.status === 'done' && (
                                <div className="flex flex-wrap items-center gap-2.5">
                                  <button
                                    type="button"
                                    onClick={() => setShowInstantQrModal(true)}
                                    className="min-h-[44px] px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer flex items-center gap-2 shadow-sm"
                                  >
                                    <QrCode className="w-4 h-4" />
                                    <span>{language === 'ar' ? 'رمز QR للمفتش' : 'Inspector QR'}</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => setSelectedCertificateLog(mostRecentLog)}
                                    className="min-h-[44px] px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer flex items-center gap-2 shadow-sm"
                                  >
                                    <FileText className="w-4 h-4" />
                                    <span>{language === 'ar' ? 'تحميل الشهادة' : 'View Certificate'}</span>
                                  </button>
                                </div>
                              )}
                            </div>

                            {mostRecentLog.comments && (
                              <div className="bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-3.5 rounded-2xl">
                                <span className="text-xs font-bold text-slate-500 dark:text-slate-400 block mb-0.5">
                                  {language === 'ar' ? 'ملاحظات الفني' : 'Technician Note'}
                                </span>
                                <p className="text-xs sm:text-sm text-slate-800 dark:text-slate-200">"{mostRecentLog.comments}"</p>
                              </div>
                            )}

                            {renderLogProofDetails(mostRecentLog)}
                          </div>
                        )}

                        {/* ALL PAST CLEANINGS */}
                        <div className="space-y-3 pt-2">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-slate-200 dark:border-slate-800">
                            <div>
                              <h4 className="text-base font-extrabold text-slate-900 dark:text-white">
                                {language === 'ar' ? 'جميع الزيارات والشهادات السابقة' : 'All Past Cleanings'}
                              </h4>
                              <span className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 tabular-nums">
                                {isSyncingLogs && <WingiInlineLoader className="w-5 h-5" />}
                                {pastLogs.length} {language === 'ar' ? 'زيارة سابقة' : 'earlier visits'}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              {renderTabRefreshButton(language === 'ar' ? 'تحديث' : 'Refresh')}
                              <div className="flex bg-slate-100 dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-800">
                                <button
                                  type="button"
                                  onClick={() => setLogViewType('detailed')}
                                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                                    logViewType === 'detailed'
                                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white'
                                  }`}
                                >
                                  {language === 'ar' ? 'حسب الشهر' : 'By Month'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setLogViewType('brief')}
                                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                                    logViewType === 'brief'
                                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white'
                                  }`}
                                >
                                  {language === 'ar' ? 'بحث بالتاريخ' : 'Filter Dates'}
                                </button>
                              </div>
                            </div>
                          </div>

                          {/* Date Filter Inputs */}
                          {logViewType === 'brief' && (
                            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                                <div className="space-y-1">
                                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                                    {language === 'ar' ? 'من تاريخ' : 'From Date'}
                                  </label>
                                  <input
                                    type="date"
                                    value={logStartDate}
                                    onChange={(e) => setLogStartDate(e.target.value)}
                                    className="w-full min-h-[42px] px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                                  />
                                </div>
                                <div className="space-y-1">
                                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                                    {language === 'ar' ? 'إلى تاريخ' : 'To Date'}
                                  </label>
                                  <input
                                    type="date"
                                    value={logEndDate}
                                    onChange={(e) => setLogEndDate(e.target.value)}
                                    className="w-full min-h-[42px] px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                                  />
                                </div>
                                {(logStartDate || logEndDate) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setLogStartDate('');
                                      setLogEndDate('');
                                    }}
                                    className="min-h-[42px] px-4 py-2 text-xs font-bold rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                                  >
                                    {language === 'ar' ? 'مسح التاريخ' : 'Clear Filter'}
                                  </button>
                                )}
                              </div>
                            </div>
                          )}

                          {pastLogs.length === 0 ? (
                            <div className="text-center py-10 bg-slate-50 dark:bg-slate-900/40 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
                              <Folder className="w-6 h-6 text-slate-400 mx-auto" />
                              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-1.5">
                                {language === 'ar' ? 'لا توجد سجلات أقدم من آخر زيارة.' : 'No older visits yet.'}
                              </p>
                            </div>
                          ) : logViewType === 'detailed' ? (
                            <div className="space-y-3">
                              {(Object.entries(groupedPastLogs) as [string, ServiceLog[]][]).map(([monthYear, logs]) => {
                                const isMonthExpanded = expandedMonths[monthYear] ?? true;
                                return (
                                  <div key={monthYear} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
                                    <button
                                      type="button"
                                      onClick={() => setExpandedMonths(prev => ({ ...prev, [monthYear]: !isMonthExpanded }))}
                                      className="w-full px-4 py-3.5 bg-slate-50 dark:bg-slate-950/60 hover:bg-slate-100 dark:hover:bg-slate-800/60 flex items-center justify-between text-start transition cursor-pointer"
                                    >
                                      <div className="flex items-center gap-3">
                                        <div className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-100 dark:border-indigo-900 text-indigo-600 dark:text-indigo-400">
                                          {isMonthExpanded ? <FolderOpen className="w-4 h-4" /> : <Folder className="w-4 h-4" />}
                                        </div>
                                        <div>
                                          <span className="text-sm font-extrabold text-slate-900 dark:text-white">{monthYear}</span>
                                          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                            {logs.length} {language === 'ar' ? 'زيارات' : (logs.length === 1 ? 'visit' : 'visits')}
                                          </p>
                                        </div>
                                      </div>
                                      {isMonthExpanded ? <ChevronUp className="w-4 h-4 text-slate-500" /> : <ChevronDown className="w-4 h-4 text-slate-500" />}
                                    </button>

                                    {isMonthExpanded && (
                                      <div className="p-4 divide-y divide-slate-200 dark:divide-slate-800">
                                        {logs.map((log) => {
                                          const isLogExpanded = expandedLogId === log.id;
                                          return (
                                            <div key={log.id} className="py-3.5 first:pt-0 last:pb-0 space-y-3">
                                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                                <div>
                                                  <div className="flex flex-wrap items-center gap-2">
                                                    <span className="text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
                                                      {formatDateDDMMYYYY(getEffectiveServiceLogDate(log) || log.originalDate)}
                                                    </span>
                                                    <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                                      · {log.timeIn || '08:30'}
                                                    </span>
                                                    {activeClient.isFranchise && (
                                                      <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                                                        · {branchNameForBill(log.clientId || '')}
                                                      </span>
                                                    )}
                                                  </div>
                                                  {log.comments && (
                                                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-md mt-0.5">
                                                      "{log.comments}"
                                                    </p>
                                                  )}
                                                </div>

                                                <div className="flex items-center gap-2 shrink-0">
                                                  <button
                                                    type="button"
                                                    onClick={() => setExpandedLogId(isLogExpanded ? null : log.id || '')}
                                                    className="min-h-[38px] px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                                                  >
                                                    <span>{isLogExpanded ? (language === 'ar' ? 'إخفاء الصور' : 'Hide Photos') : (language === 'ar' ? 'الصور' : 'Photos')}</span>
                                                    {isLogExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                                  </button>

                                                  <button
                                                    type="button"
                                                    onClick={() => setSelectedCertificateLog(log)}
                                                    className="min-h-[38px] px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                                                  >
                                                    <FileText className="w-3.5 h-3.5" />
                                                    <span>{language === 'ar' ? 'الشهادة' : 'Certificate'}</span>
                                                  </button>
                                                </div>
                                              </div>

                                              {isLogExpanded && (
                                                <div className="pt-1 animate-fade-in text-start">
                                                  {renderLogProofDetails(log)}
                                                </div>
                                              )}
                                            </div>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          ) : (() => {
                            const filteredBriefLogs = pastLogs.filter(log => {
                              const effDate = normalizeServiceDateISO(getEffectiveServiceLogDate(log));
                              if (logStartDate && (!effDate || effDate < logStartDate)) return false;
                              if (logEndDate && (!effDate || effDate > logEndDate)) return false;
                              return true;
                            });

                            return (
                              <div className="space-y-2.5">
                                {filteredBriefLogs.length === 0 ? (
                                  <div className="text-center py-10 bg-slate-50 dark:bg-slate-900/40 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
                                    <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                                      {language === 'ar' ? 'لا توجد زيارات في هذا التاريخ.' : 'No visits found in this date range.'}
                                    </p>
                                  </div>
                                ) : (
                                  filteredBriefLogs.map((log) => (
                                    <div key={log.id} className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                      <div className="space-y-0.5">
                                        <div className="flex flex-wrap items-center gap-2">
                                          <span className="text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
                                            {formatDateDDMMYYYY(getEffectiveServiceLogDate(log) || log.originalDate)}
                                          </span>
                                          {activeClient.isFranchise && (
                                            <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                                              · {branchNameForBill(log.clientId || '')}
                                            </span>
                                          )}
                                          <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                                            · {log.status === 'done' ? (language === 'ar' ? 'مكتمل ✓' : 'Completed ✓') : log.status}
                                          </span>
                                        </div>
                                        <p className="text-xs text-slate-500 dark:text-slate-400">
                                          {activeClient.serviceType || 'Grease Trap Cleaning'}
                                        </p>
                                      </div>

                                      <button
                                        type="button"
                                        onClick={() => setSelectedCertificateLog(log)}
                                        className="min-h-[40px] px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer self-start sm:self-center shrink-0"
                                      >
                                        <FileText className="w-3.5 h-3.5" />
                                        <span>{language === 'ar' ? 'عرض الشهادة' : 'View Certificate'}</span>
                                      </button>
                                    </div>
                                  ))
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      </>
                    )}
                  </div>
                );
              })()}

              {activeTab === 'billing' && (() => {
                const unpaidBills = clientBills.filter(b => b.status !== 'paid');
                const unpaidTotal = unpaidBills.reduce((sum, b) => sum + Math.max(0, (Number(b.amountDue) || 0) - (Number(b.amountPaid) || 0)), 0);

                return (
                  <div className="space-y-5 animate-fade-in">
                    {/* Clear Balance Summary Banner */}
                    <div className={`rounded-3xl p-5 sm:p-6 border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                      unpaidTotal > 0
                        ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/80'
                        : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/80'
                    }`}>
                      <div className="space-y-1 text-start">
                        <span className="text-xs font-bold text-slate-600 dark:text-slate-300 block">
                          {language === 'ar' ? 'رصيد الفواتير الحالي' : 'Current Balance'}
                        </span>
                        <h3 className={`text-2xl font-extrabold tabular-nums ${
                          unpaidTotal > 0
                            ? 'text-amber-950 dark:text-amber-200'
                            : 'text-emerald-800 dark:text-emerald-300'
                        }`}>
                          {unpaidTotal > 0
                            ? `${unpaidTotal.toLocaleString()} AED ${language === 'ar' ? 'مستحق الدفع' : 'to pay'}`
                            : (language === 'ar' ? 'كل الفواتير مدفوعة ✓' : 'All bills paid ✓')}
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          {unpaidTotal > 0
                            ? (language === 'ar'
                                ? `لديك ${unpaidBills.length} فاتورة بانتظار السداد.`
                                : `You have ${unpaidBills.length} unpaid ${unpaidBills.length === 1 ? 'bill' : 'bills'}.`)
                            : (language === 'ar'
                                ? 'لا توجد عليك أي مبالغ مستحقة حالياً.'
                                : 'Nothing due right now.')}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {renderTabRefreshButton(language === 'ar' ? 'تحديث' : 'Refresh')}
                        {clientBills.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setInvoicePreviewLang(language);
                              setViewingInvoice(clientBills[0]);
                            }}
                            className="min-h-[44px] px-4 py-2.5 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold rounded-xl transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                            <span>{language === 'ar' ? 'عرض أحدث فاتورة' : 'Latest Invoice'}</span>
                          </button>
                        )}
                        {unpaidBills.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedInvoice(unpaidBills[0]);
                              setPaymentSuccess(false);
                            }}
                            className="min-h-[44px] px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold rounded-xl transition cursor-pointer shadow-sm whitespace-nowrap"
                          >
                            {language === 'ar' ? 'ادفع الآن' : 'Pay Now'}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Franchise Billing Info (Branch-Scoped) */}
                    {activeClient.isFranchise && activeClient.billingResponsible === 'franchise_level' && (
                      <div className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
                        <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                          {language === 'ar' ? 'مستحقات هذا الفرع (ضمن فاتورة الشركة الأم)' : 'This Branch Balance (Under Parent Company Billing)'}
                        </h4>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                          {language === 'ar'
                            ? 'يتم عرض المبالغ المستحقة على هذا الفرع فقط، دون عرض إجمالي فواتير الفروع الأخرى.'
                            : 'Only the amount owed by this specific branch is shown below.'}
                        </p>
                      </div>
                    )}

                    {activeClient.isFranchise && activeClient.billingResponsible !== 'franchise_level' && (
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 gap-3">
                        <div className="text-start">
                          <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                            {language === 'ar' ? 'عرض فواتير جميع الفروع' : 'Show Bills for All Branches'}
                          </h4>
                          <p className="text-xs text-slate-600 dark:text-slate-400">
                            {language === 'ar'
                              ? 'فعّل لعرض فواتير كافة الفروع معاً.'
                              : 'Turn on to see bills from all branches in one list.'}
                          </p>
                        </div>
                        <label className="relative inline-flex items-center cursor-pointer select-none shrink-0 gap-2.5">
                          <input
                            type="checkbox"
                            checked={showAllBranchesBills}
                            onChange={(e) => setShowAllBranchesBills(e.target.checked)}
                            className="sr-only peer"
                          />
                          <div className="w-11 h-6 bg-slate-300 dark:bg-slate-700 peer-checked:bg-indigo-600 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[3px] after:start-[3px] after:bg-white after:rounded-full after:h-4.5 after:w-4.5 after:transition-all relative" />
                          <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                            {language === 'ar' ? 'كل الفروع' : 'All Branches'}
                          </span>
                        </label>
                      </div>
                    )}

                    {/* Bills List (Clean Cards — Zero Horizontal Scroll) */}
                    {clientBills.length === 0 ? (
                      <div className="text-center py-14 bg-slate-50 dark:bg-slate-900/40 border border-dashed border-slate-200 dark:border-slate-800 rounded-3xl space-y-2">
                        <CreditCard className="w-8 h-8 text-slate-400 mx-auto" />
                        <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                          {language === 'ar' ? 'لا توجد فواتير مسجلة حتى الآن' : 'No bills yet'}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {language === 'ar' ? 'ستظهر فواتيرك هنا بمجرد إصدارها.' : 'Your bills will appear here as visits are billed.'}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {clientBills.map((bill) => {
                          const isPaid = bill.status === 'paid';
                          const isLate = bill.status === 'late';
                          const vatBase = Math.round((bill.amountDue / 1.05) * 100) / 100;
                          const vatAmt = Math.round((bill.amountDue - bill.amountDue / 1.05) * 100) / 100;
                          return (
                            <div
                              key={bill.id}
                              className={`${cardClass} p-4 sm:p-5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4`}
                            >
                              <div className="space-y-1 text-start">
                                <div className="flex flex-wrap items-center gap-2">
                                  <h4 className="text-base font-extrabold text-slate-900 dark:text-white">
                                    {bill.billingPeriod}
                                  </h4>
                                  {bill.isFranchiseInvoice ? (
                                    <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300">
                                      · {language === 'ar' ? 'الشركة الأم:' : 'Parent Company:'}{' '}
                                      {bill.franchiseName || bill.clientName}{' '}
                                      {showAllBranchesBills
                                        ? `(${bill.franchiseBranches?.length || franchiseBranches.length} ${language === 'ar' ? 'فروع' : 'Branches'})`
                                        : `— ${language === 'ar' ? 'حصة الفرع:' : 'Branch Share:'} ${activeClient.branchName || activeClient.name}`}
                                    </span>
                                  ) : activeClient.isFranchise ? (
                                    <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-400">
                                      · {activeClient.franchiseName ? `${activeClient.franchiseName} — ` : ''}
                                      {branchNameForBill(bill.clientId || '')}
                                    </span>
                                  ) : null}
                                  <span className={`text-xs font-bold ${
                                    isPaid
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : isLate
                                        ? 'text-rose-600 dark:text-rose-400'
                                        : 'text-amber-700 dark:text-amber-400'
                                  }`}>
                                    · {isPaid
                                        ? (language === 'ar' ? 'مدفوعة ✓' : 'Paid ✓')
                                        : isLate
                                          ? (language === 'ar' ? 'متأخرة' : 'Overdue')
                                          : (language === 'ar' ? 'بانتظار الدفع' : 'Unpaid')}
                                  </span>
                                </div>
                                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                  {isPaid && bill.paidDate
                                    ? `${language === 'ar' ? 'تم الدفع بتاريخ:' : 'Paid on:'} ${bill.paidDate}`
                                    : `${language === 'ar' ? 'تاريخ الاستحقاق:' : 'Due:'} ${bill.dueDate}`}
                                  {' · '}
                                  {(bill.paymentType || 'postpaid') === 'prepaid'
                                    ? (language === 'ar' ? 'مسبق' : 'Prepaid')
                                    : (language === 'ar' ? 'آجل' : 'Postpaid')}
                                </p>
                              </div>

                              <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2.5 sm:gap-3">
                                <div className="text-start sm:text-end">
                                  <span className="block text-lg font-extrabold text-slate-900 dark:text-white tabular-nums">
                                    {Math.max(0, (Number(bill.amountDue) || 0) - (Number(bill.amountPaid) || 0)) > 0 && (Number(bill.amountPaid) || 0) > 0 && !isPaid
                                      ? `${Math.max(0, (Number(bill.amountDue) || 0) - (Number(bill.amountPaid) || 0)).toLocaleString()} AED`
                                      : `${bill.amountDue.toLocaleString()} AED`}
                                  </span>
                                  <span className="block text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                    {language === 'ar' ? 'شامل الضريبة 5%' : `incl. VAT (${vatBase.toFixed(0)} + ${vatAmt.toFixed(0)})`}
                                  </span>
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setInvoicePreviewLang(language);
                                      setViewingInvoice(bill);
                                    }}
                                    className="min-h-[44px] px-3.5 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-bold rounded-xl transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                                  >
                                    <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                                    <span>{language === 'ar' ? 'عرض الفاتورة' : 'View Invoice'}</span>
                                  </button>

                                  {!isPaid ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedInvoice(bill);
                                        setPaymentSuccess(false);
                                      }}
                                      className="min-h-[44px] px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold rounded-xl transition cursor-pointer shrink-0 shadow-sm whitespace-nowrap"
                                    >
                                      {language === 'ar' ? 'ادفع الآن' : 'Pay Now'}
                                    </button>
                                  ) : (
                                    <span className="px-3 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-300 shrink-0 whitespace-nowrap">
                                      {language === 'ar' ? 'مسددة ✓' : 'Settled ✓'}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}

              {activeTab === 'account' && (
                <div className="space-y-6 animate-fade-in">
                  {/* Direct 1-Tap Portal Link Card */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                        <LinkIcon className="w-5 h-5" />
                      </div>
                      <div className="space-y-0.5 min-w-0 text-start">
                        <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                          {language === 'ar' ? 'رابط الدخول المباشر بدون رمز' : 'Your Direct 1-Tap Login Link'}
                        </h4>
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate max-w-md">
                          {typeof window !== 'undefined' ? `${window.location.protocol}//${window.location.host}?client=${activeClient.id}` : `?client=${activeClient.id}`}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const url = `${window.location.protocol}//${window.location.host}?client=${activeClient.id}`;
                        navigator.clipboard.writeText(url);
                        setMagicLinkNotice(language === 'ar' ? 'تم نسخ الرابط بنجاح!' : 'Direct login link copied!');
                        setTimeout(() => setMagicLinkNotice(null), 3000);
                      }}
                      className="min-h-[44px] px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 shrink-0 cursor-pointer whitespace-nowrap"
                    >
                      <Copy className="w-4 h-4" />
                      <span>{magicLinkNotice || (language === 'ar' ? 'نسخ الرابط' : 'Copy Direct Link')}</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap justify-between items-center gap-2">
                    <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                      {language === 'ar' ? 'بيانات المطعم ورمز الدخول والموقع' : 'Restaurant Info, 4-Digit PIN & Map'}
                    </h3>
                    <div className="flex items-center gap-3">
                      {renderTabRefreshButton(language === 'ar' ? 'تحديث' : 'Refresh')}
                    </div>
                  </div>

                  <form onSubmit={handleSaveAccountSettings} className="grid grid-cols-1 md:grid-cols-12 gap-6">
                    {/* Left Form Column */}
                    <div className="md:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 rounded-3xl space-y-6 flex flex-col justify-between shadow-sm">
                      <div className="space-y-4">
                        <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                          <Building2 className="w-4 h-4 text-indigo-500" />
                          <span>{language === 'ar' ? 'معلومات الحساب' : 'Account Details'}</span>
                        </h4>

                        {/* Restaurant Name */}
                        <div className="space-y-1.5">
                          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                            {language === 'ar' ? 'اسم المطعم / المنشأة' : 'Restaurant / Business Name'} <span className="text-rose-500">*</span>
                          </label>
                          <input
                            type="text"
                            required
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            placeholder="e.g. Al Ain Gourmet House"
                            className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-sm font-semibold focus:border-indigo-500 focus:outline-none transition text-slate-900 dark:text-white"
                          />
                        </div>

                        {/* Contact Phone */}
                        <div className="space-y-1.5">
                          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                            {language === 'ar' ? 'رقم الهاتف' : 'Phone Number'} <span className="text-rose-500">*</span>
                          </label>
                          <input
                            type="tel"
                            required
                            value={editPhone}
                            onChange={(e) => setEditPhone(e.target.value)}
                            placeholder="e.g. +971 50 123 4567"
                            className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-sm font-semibold focus:border-indigo-500 focus:outline-none transition text-slate-900 dark:text-white"
                          />
                        </div>

                        {/* 4-Digit PIN */}
                        <div className="space-y-1.5">
                          <div className="flex justify-between items-center">
                            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                              {language === 'ar' ? 'رمز الدخول السري (4 أرقام)' : '4-Digit Login PIN'} <span className="text-rose-500">*</span>
                            </label>
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              {language === 'ar' ? '4 أرقام أو أحرف' : '4 characters'}
                            </span>
                          </div>
                          <div className="relative">
                            <Lock className="absolute start-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                            <input
                              type="text"
                              maxLength={4}
                              required
                              value={editPasscode}
                              onChange={(e) => {
                                const val = e.target.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
                                setEditPasscode(val);
                              }}
                              placeholder="e.g. 1234"
                              className="w-full min-h-[44px] ps-10 pe-4 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-base font-mono font-bold tracking-widest focus:border-indigo-500 focus:outline-none transition text-slate-900 dark:text-white"
                            />
                          </div>
                          {activeClient.isFranchise && franchiseBranches.length > 1 && (
                            <label className="mt-2 flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={applyPinToAllBranches}
                                onChange={(e) => setApplyPinToAllBranches(e.target.checked)}
                                className="mt-0.5 rounded border-amber-400 text-indigo-600 focus:ring-indigo-500"
                              />
                              <span>
                                {language === 'ar'
                                  ? `تطبيق هذا الرمز أيضاً على كافة فروع الامتياز (${franchiseBranches.length} فروع). افتراضياً يتم تحديث هذا الفرع فقط.`
                                  : `Apply this PIN to all branches (${franchiseBranches.length} locations).`}
                              </span>
                            </label>
                          )}
                        </div>

                        {/* Preferred App Language */}
                        <div className="space-y-1.5">
                          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                            {language === 'ar' ? 'لغة البوابة الافتراضية' : 'Preferred Portal Language'}
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => setEditPreferredLanguage('en')}
                              className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                                editPreferredLanguage === 'en'
                                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                  : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              English (EN)
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditPreferredLanguage('ar')}
                              className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                                editPreferredLanguage === 'ar'
                                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                  : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              العربية (Arabic)
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="space-y-4 pt-2">
                        {accountError && (
                          <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-3.5 rounded-xl text-xs text-rose-700 dark:text-rose-300 font-medium leading-relaxed flex items-start gap-2">
                            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
                            <span>{accountError}</span>
                          </div>
                        )}

                        {accountSuccess && (
                          <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-3.5 rounded-xl text-xs text-emerald-700 dark:text-emerald-300 font-medium leading-relaxed flex items-start gap-2">
                            <AnimatedCheckmark size={18} strokeWidth={2.5} strokeColor="#10b981" circleColor="#10b981" />
                            <span>{accountSuccess}</span>
                          </div>
                        )}

                        <SaveActionButton
                          type="submit"
                          fullWidth
                          isLoading={isSavingAccount}
                          hasError={Boolean(accountError)}
                          isAr={language === 'ar'}
                          savingText={language === 'ar' ? 'جاري الحفظ...' : 'Saving...'}
                          savedText={language === 'ar' ? 'تم الحفظ' : 'Saved'}
                          className="w-full min-h-[48px] py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm rounded-xl transition cursor-pointer select-none text-center shadow-sm flex items-center justify-center gap-2"
                        >
                          <Check className="w-4 h-4 text-white" />
                          <span>{language === 'ar' ? 'حفظ التغييرات' : 'Save Changes'}</span>
                        </SaveActionButton>
                      </div>
                    </div>

                    {/* Right Mapping Column */}
                    <div className="md:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 rounded-3xl space-y-4 shadow-sm">
                      <div className="flex justify-between items-start gap-2">
                        <div>
                          <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                            <MapPin className="w-4 h-4 text-indigo-500" />
                            <span>{language === 'ar' ? 'موقع المطعم على الخريطة' : 'Your Location on Map'}</span>
                          </h4>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {language === 'ar' ? 'انقر مرتين أو اسحب الدبوس لتحديد موقع مطعمك بدقة.' : 'Tap or drag the pin so our team can find your door easily.'}
                          </p>
                        </div>
                        {editLat && editLng && (
                          <span className="text-xs bg-slate-100 dark:bg-slate-800 px-2.5 py-1 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300 font-mono tabular-nums shrink-0">
                            {editLat.toFixed(4)}, {editLng.toFixed(4)}
                          </span>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                          {language === 'ar' ? 'العنوان بالتفصيل' : 'Address / Area'} <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={editLocation}
                          onChange={(e) => setEditLocation(e.target.value)}
                          placeholder="Search address or enter details..."
                          className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-sm font-semibold focus:border-indigo-500 focus:outline-none transition text-slate-900 dark:text-white"
                        />
                      </div>

                      <div className="h-[260px] rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden relative">
                        <GoogleMiniMap
                          latitude={editLat}
                          longitude={editLng}
                          onChange={(lat, lng, address) => {
                            setEditLat(lat);
                            setEditLng(lng);
                            if (address && address !== 'Unnamed Road') {
                              setEditLocation(address);
                            }
                          }}
                        />
                      </div>

                      <div className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950/70 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                        {language === 'ar'
                          ? 'تُستخدم إحداثيات الخريطة لوصول فريق التنظيف بسرعة إلى موقعك.'
                          : 'Used by our drivers to reach your exact kitchen entrance on cleaning day.'}
                      </div>
                    </div>
                  </form>

                  {/* Phone Alerts Card */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 rounded-3xl space-y-4 text-start shadow-sm">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                          <Bell className="w-4 h-4 text-indigo-500" />
                          <span>{language === 'ar' ? 'تنبيهات الهاتف للزيارات والفواتير' : 'Phone Alerts for Visits & Bills'}</span>
                        </h4>
                        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed max-w-2xl">
                          {language === 'ar'
                            ? 'فعّل التنبيهات ليصلك إشعار قبل وصول فريق التنظيف وعند صدور فاتورة جديدة.'
                            : 'Turn on alerts to get notified on this device when our team is scheduled or a bill is ready.'}
                        </p>
                      </div>

                      <div>
                        {isSubscribed ? (
                          <span className="inline-flex items-center gap-1.5 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 px-3 py-1.5 rounded-xl text-xs font-bold text-emerald-700 dark:text-emerald-300">
                            {language === 'ar' ? 'مفعّلة ✓' : 'On ✓'}
                          </span>
                        ) : !pushSupported ? (
                          <span className="inline-flex items-center bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 py-1.5 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-400">
                            {language === 'ar' ? 'غير متاح هنا' : 'Not Supported'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 py-1.5 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-400">
                            {language === 'ar' ? 'متوقفة' : 'Off'}
                          </span>
                        )}
                      </div>
                    </div>

                    {pushSupported ? (
                      <div className="space-y-3">
                        {pushFeedback && (
                          <div className={`p-3.5 rounded-xl text-xs font-semibold ${
                            pushFeedback.type === 'success'
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                              : 'bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                          }`}>
                            {pushFeedback.message}
                          </div>
                        )}

                        {!isSubscribed && (
                          <button
                            type="button"
                            disabled={isSubscribing}
                            onClick={handleSubscribePush}
                            className="min-h-[44px] px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs sm:text-sm rounded-xl transition cursor-pointer"
                          >
                            {isSubscribing
                              ? (language === 'ar' ? 'جاري التفعيل...' : 'Turning On...')
                              : (language === 'ar' ? 'تفعيل تنبيهات الهاتف' : 'Turn On Phone Alerts')}
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3.5 rounded-xl text-xs text-slate-600 dark:text-slate-400">
                        {language === 'ar'
                          ? 'على آيفون، أضف الموقع إلى الشاشة الرئيسية لتفعيل الإشعارات.'
                          : 'On iPhone/iPad, tap Share → Add to Home Screen to enable alerts.'}
                      </div>
                    )}
                  </div>

                  {/* Quick Help Walkthrough Card */}
                  <div className="bg-indigo-50/70 dark:bg-slate-900 rounded-3xl border border-indigo-200 dark:border-slate-800 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1 text-start">
                      <h4 className="font-extrabold text-slate-900 dark:text-white text-sm">
                        {language === 'ar' ? 'دليل سريع لاستخدام البوابة' : 'Need Help Using This Portal?'}
                      </h4>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        {language === 'ar'
                          ? 'شاهد خطوات استخدام رمز المفتش، تنزيل الشهادات، ودفع الفواتير.'
                          : 'Replay the short step-by-step tour on this device.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setIsClientTourForceReplay(true);
                        setIsClientTourOpen(true);
                      }}
                      className="min-h-[44px] px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs sm:text-sm transition cursor-pointer flex items-center justify-center gap-2 shrink-0"
                    >
                      <Eye className="w-4 h-4" />
                      <span>{language === 'ar' ? 'عرض الدليل السريع' : 'Show Quick Guide'}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* REQUEST A SERVICE TAB VIEW */}
              {activeTab === 'request' && (
                <div className="space-y-5 animate-fade-in">
                  {/* Top Header Card */}
                  <div className={`${cardClass} p-5 rounded-3xl flex flex-col sm:flex-row sm:items-center justify-between gap-4`}>
                    <div className="space-y-1 text-start">
                      <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                        {language === 'ar' ? 'طلب تنظيف أو صيانة' : 'Order Cleaning or Emergency Visit'}
                      </h3>
                      <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                        {language === 'ar'
                          ? 'اختر نوع الخدمة والموعد المناسب وسيرد عليك فريقنا خلال 30 - 60 دقيقة.'
                          : 'Pick what you need cleaned and your preferred day. Our team replies in 30–60 mins.'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {renderTabRefreshButton(language === 'ar' ? 'تحديث' : 'Refresh')}
                    </div>
                  </div>

                  {/* Form & Tracking Split Grid */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    {/* Service Request Form Column */}
                    <div className={`lg:col-span-7 ${cardClass} p-5 sm:p-6 rounded-3xl space-y-5 text-start`}>
                      <form onSubmit={handleSubmitServiceRequest} className="space-y-5">
                        {/* Service Category Selection */}
                        <div className="space-y-2">
                          <label className="block text-sm font-extrabold text-slate-900 dark:text-white">
                            {language === 'ar' ? '1. ماذا تحتاج أن ننظف؟' : '1. What do you need cleaned?'} <span className="text-rose-500">*</span>
                          </label>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {(() => {
                              const baseCategories = [
                                { id: 'Grease Trap Cleaning & Pumping', labelEn: 'Grease Trap Cleaning & Pumping', labelAr: 'تنظيف وتفريغ مصيدة الدهون', icon: '🧼' },
                                { id: 'Grease Trap Cleaning & Inside Drainage Maintenance', labelEn: 'Grease Trap & Inside Drainage', labelAr: 'تنظيف المصيدة والصرف الداخلي', icon: '🔧' },
                                { id: 'Sewage Unblockage / Maintenance', labelEn: 'Sewage Unblockage', labelAr: 'تسليك الصرف الصحي', icon: '🚿' },
                                { id: 'Drainage Maintenance', labelEn: 'Drainage Maintenance', labelAr: 'صيانة شبكات الصرف', icon: '💧' },
                                { id: 'Pest Control', labelEn: 'Pest Control', labelAr: 'مكافحة الآفات والحشرات', icon: '🛡️' },
                                { id: 'Kitchen Hood & Exhaust Degreasing', labelEn: 'Kitchen Hood & Exhaust Cleaning', labelAr: 'تنظيف مدخنة المطبخ', icon: '🍳' },
                                { id: 'Water Tank Cleaning & Disinfection', labelEn: 'Water Tank Cleaning', labelAr: 'تنظيف خزان المياه', icon: '🚰' },
                                { id: 'Emergency Drainage Jetting & Unblocking', labelEn: 'Emergency Drain Unblocking', labelAr: 'طوارئ تسليك المجاري', icon: '🚨' },
                                { id: 'Routine Maintenance Inspection', labelEn: 'Quick Site Inspection', labelAr: 'فحص ومراجعة سريعة', icon: '🛠️' },
                                { id: 'Specialized Chemical Treatment', labelEn: 'Odor & Enzyme Treatment', labelAr: 'معالجة الروائح', icon: '🧪' },
                              ];
                              const categories = reqServiceType && !baseCategories.some(c => c.id === reqServiceType)
                                ? [{ id: reqServiceType, labelEn: reqServiceType, labelAr: reqServiceType, icon: '✨' }, ...baseCategories]
                                : baseCategories;
                              return categories.map((cat) => (
                                <button
                                  type="button"
                                  key={cat.id}
                                  onClick={() => setReqServiceType(cat.id)}
                                  className={`min-h-[48px] p-3 rounded-2xl border text-start transition cursor-pointer flex items-center gap-3 ${
                                    reqServiceType === cat.id
                                      ? 'bg-indigo-50 dark:bg-indigo-950/70 border-indigo-500 text-indigo-950 dark:text-indigo-100 font-bold ring-1 ring-indigo-500'
                                      : 'bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 font-semibold'
                                  }`}
                                >
                                  <span className="text-lg shrink-0">{cat.icon}</span>
                                  <span className="block text-xs sm:text-sm leading-tight">
                                    {language === 'ar' ? cat.labelAr : cat.labelEn}
                                  </span>
                                </button>
                              ));
                            })()}
                          </div>
                        </div>

                        {/* Urgency Level */}
                        <div className="space-y-2">
                          <label className="block text-sm font-extrabold text-slate-900 dark:text-white">
                            {language === 'ar' ? '2. ما مدى الاستعجال؟' : '2. How urgent is it?'} <span className="text-rose-500">*</span>
                          </label>
                          <div className="grid grid-cols-3 gap-2.5">
                            {[
                              { id: 'regular', labelEn: 'Normal', labelAr: 'عادي', badgeBg: 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-400' },
                              { id: 'urgent', labelEn: 'Urgent (24h)', labelAr: 'عاجل (24 س)', badgeBg: 'bg-amber-50 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border-amber-400' },
                              { id: 'emergency', labelEn: 'Emergency Now', labelAr: 'طوارئ الآن', badgeBg: 'bg-rose-50 dark:bg-rose-950 text-rose-800 dark:text-rose-300 border-rose-400' },
                            ].map((p) => (
                              <button
                                type="button"
                                key={p.id}
                                onClick={() => setReqPriority(p.id as ServiceRequestPriority)}
                                className={`min-h-[44px] py-2.5 px-3 rounded-xl border text-center text-xs sm:text-sm font-bold transition cursor-pointer ${
                                  reqPriority === p.id
                                    ? `${p.badgeBg} ring-2 ring-indigo-500`
                                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                                }`}
                              >
                                {language === 'ar' ? p.labelAr : p.labelEn}
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* Date & Time */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div className="space-y-1.5">
                            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                              {language === 'ar' ? '3. التاريخ المناسب' : '3. Pick a Date'} <span className="text-rose-500">*</span>
                            </label>
                            <input
                              type="date"
                              required
                              min={new Date().toISOString().split('T')[0]}
                              value={reqDate}
                              onChange={(e) => setReqDate(e.target.value)}
                              className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-sm font-semibold text-slate-800 dark:text-white focus:outline-none focus:border-indigo-500"
                            />
                          </div>

                          <div className="space-y-1.5">
                            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                              {language === 'ar' ? 'الوقت المناسب' : 'Best Time'}
                            </label>
                            <select
                              value={reqTimeSlot}
                              onChange={(e) => setReqTimeSlot(e.target.value)}
                              className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-sm font-semibold text-slate-800 dark:text-white focus:outline-none focus:border-indigo-500 cursor-pointer"
                            >
                              <option value="Morning (08:00 - 12:00)">Morning (08:00 - 12:00)</option>
                              <option value="Afternoon (12:00 - 16:00)">Afternoon (12:00 - 16:00)</option>
                              <option value="Evening (16:00 - 20:00)">Evening (16:00 - 20:00)</option>
                              <option value="Night / After Hours (20:00 - 02:00)">Night / After Hours (20:00 - 02:00)</option>
                            </select>
                          </div>
                        </div>

                        {/* Contact Person & Phone */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div className="space-y-1.5">
                            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                              {language === 'ar' ? 'اسم المسؤول في الموقع' : 'Contact Name'} <span className="text-rose-500">*</span>
                            </label>
                            <input
                              type="text"
                              required
                              value={reqContactPerson}
                              onChange={(e) => setReqContactPerson(e.target.value)}
                              placeholder="e.g. Mohammed Ali"
                              className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-sm font-semibold text-slate-800 dark:text-white focus:outline-none focus:border-indigo-500"
                            />
                          </div>

                          <div className="space-y-1.5">
                            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                              {language === 'ar' ? 'رقم الهاتف' : 'Phone Number'} <span className="text-rose-500">*</span>
                            </label>
                            <input
                              type="tel"
                              required
                              value={reqContactPhone}
                              onChange={(e) => setReqContactPhone(e.target.value)}
                              placeholder="e.g. +971 50 123 4567"
                              className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-sm font-semibold text-slate-800 dark:text-white focus:outline-none focus:border-indigo-500"
                            />
                          </div>
                        </div>

                        {/* Notes */}
                        <div className="space-y-1.5">
                          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                            {language === 'ar' ? 'ملاحظات إضافية (اختياري)' : 'Extra Notes (Optional)'}
                          </label>
                          <textarea
                            rows={2}
                            value={reqNotes}
                            onChange={(e) => setReqNotes(e.target.value)}
                            placeholder={language === 'ar' ? 'أي تفاصيل تساعد الفريق...' : 'Any details that help our team...'}
                            className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-sm text-slate-800 dark:text-white focus:outline-none focus:border-indigo-500 resize-none"
                          />
                        </div>

                        {reqErrorMsg && (
                          <div className="p-3.5 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 rounded-xl text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
                            <AlertCircle className="w-4 h-4 shrink-0 text-rose-500" />
                            <span>{reqErrorMsg}</span>
                          </div>
                        )}

                        {reqSuccessMsg && (
                          <div className="p-4 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-2xl text-xs text-emerald-800 dark:text-emerald-200 space-y-3">
                            <div className="flex items-center gap-2 font-bold text-sm">
                              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                              <span>{reqSuccessMsg}</span>
                            </div>

                            {submittedReqRef && (
                              <button
                                type="button"
                                onClick={() => handleSendWhatsAppNotification(submittedReqRef, reqServiceType, reqDate, reqTimeSlot, reqPriority, reqNotes)}
                                className="min-h-[42px] px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs flex items-center gap-2 shadow-sm transition cursor-pointer"
                              >
                                <MessageSquare className="w-4 h-4" />
                                <span>{language === 'ar' ? 'إرسال عبر واتساب أيضاً' : 'Also Send on WhatsApp'}</span>
                              </button>
                            )}
                          </div>
                        )}

                        <SaveActionButton
                          type="submit"
                          fullWidth
                          isLoading={isSubmittingReq}
                          hasError={Boolean(reqErrorMsg)}
                          isAr={language === 'ar'}
                          savingText={language === 'ar' ? 'جاري الإرسال...' : 'Sending Request...'}
                          savedText={language === 'ar' ? 'تم إرسال الطلب' : 'Request Sent'}
                          className="w-full min-h-[48px] py-3.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm rounded-xl transition shadow-md flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <Send className="w-4 h-4" />
                          <span>{language === 'ar' ? 'إرسال الطلب الآن' : 'Send Request'}</span>
                        </SaveActionButton>
                      </form>
                    </div>

                    {/* Request Tracking History Column */}
                    <div className={`lg:col-span-5 ${cardClass} p-5 sm:p-6 rounded-3xl space-y-4 text-start flex flex-col`}>
                      <div className="border-b border-slate-200 dark:border-slate-800 pb-3 flex items-center justify-between">
                        <div>
                          <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                            {language === 'ar' ? 'طلباتك السابقة' : 'Your Requests'}
                          </h4>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {language === 'ar' ? 'تابع حالة طلباتك هنا' : 'Track your sent requests here'}
                          </p>
                        </div>
                        <span className="text-xs font-bold bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-xl text-slate-700 dark:text-slate-300 tabular-nums">
                          {branchServiceRequests.length}
                        </span>
                      </div>

                      <div className="flex-1 overflow-y-auto max-h-[520px] space-y-3">
                        {branchServiceRequests.length === 0 ? (
                          <div className="text-center py-12 space-y-2 text-slate-400">
                            <Wrench className="w-9 h-9 mx-auto opacity-30 text-indigo-500" />
                            <p className="text-xs font-medium max-w-xs mx-auto text-slate-500 dark:text-slate-400">
                              {language === 'ar' ? 'لم ترسل أي طلبات بعد.' : 'No requests sent yet.'}
                            </p>
                          </div>
                        ) : (
                          branchServiceRequests.map((req) => (
                            <div
                              key={req.id}
                              className="p-4 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-2xl space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <h5 className="text-sm font-bold text-slate-900 dark:text-white leading-tight">
                                  {req.serviceType}
                                </h5>
                                <span className={`text-xs font-bold shrink-0 ${
                                  req.status === 'completed'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : req.status === 'scheduled' || req.status === 'in-progress'
                                      ? 'text-indigo-700 dark:text-indigo-400'
                                      : req.status === 'cancelled'
                                        ? 'text-slate-500'
                                        : 'text-amber-700 dark:text-amber-400'
                                }`}>
                                  {req.status === 'pending'
                                    ? (language === 'ar' ? 'قيد المراجعة' : 'Waiting')
                                    : req.status === 'scheduled'
                                      ? (language === 'ar' ? 'مجدول' : 'Scheduled')
                                      : req.status === 'completed'
                                        ? (language === 'ar' ? 'مكتمل ✓' : 'Done ✓')
                                        : req.status === 'cancelled'
                                          ? (language === 'ar' ? 'ملغي' : 'Cancelled')
                                          : req.status}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                                <span className="flex items-center gap-1">
                                  <Calendar className="w-3.5 h-3.5" />
                                  <span>{formatDateDDMMYYYY(req.preferredDate)}</span>
                                </span>
                                {req.preferredTimeSlot && (
                                  <span className="flex items-center gap-1">
                                    <Clock className="w-3.5 h-3.5" />
                                    <span>{req.preferredTimeSlot}</span>
                                  </span>
                                )}
                              </div>

                              {req.quotedPrice && Number(req.quotedPrice) > 0 && (
                                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 space-y-1">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                                      <DollarSign className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                                      <span>
                                        {language === 'ar' ? 'إشعار رسوم الخدمة (غير مجانية)' : 'Service Fee Quote (Not Free)'}
                                      </span>
                                    </span>
                                    <span className="text-sm font-extrabold font-mono tabular-nums text-amber-950 dark:text-amber-100">
                                      {Number(req.quotedPrice).toLocaleString()} AED
                                    </span>
                                  </div>
                                  <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                                    {language === 'ar'
                                      ? `يرجى العلم أن هذه الخدمة المطلوبة غير مجانية وتبلغ رسومها ${Number(req.quotedPrice).toLocaleString()} درهم إماراتي.`
                                      : `Please note that this requested service is not free and its service fee is AED ${Number(req.quotedPrice).toLocaleString()}.`}
                                  </p>
                                  {req.pricingNote && (
                                    <p className="text-[11px] text-amber-700 dark:text-amber-300/90">
                                      {req.pricingNote}
                                    </p>
                                  )}
                                </div>
                              )}

                              {req.notes && (
                                <p className="text-xs text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
                                  "{req.notes}"
                                </p>
                              )}

                              <div className="pt-1 flex items-center justify-between border-t border-slate-200 dark:border-slate-800 text-xs">
                                <span className="text-slate-400 tabular-nums">
                                  {req.createdAt ? new Date(req.createdAt).toLocaleDateString() : ''}
                                </span>

                                <button
                                  type="button"
                                  onClick={() => handleSendWhatsAppNotification(req.id || '', req.serviceType, req.preferredDate, req.preferredTimeSlot || '', req.priority, req.notes || '')}
                                  className="text-emerald-600 dark:text-emerald-400 hover:underline font-bold flex items-center gap-1 cursor-pointer"
                                >
                                  <MessageSquare className="w-3.5 h-3.5" />
                                  <span>{language === 'ar' ? 'واتساب' : 'WhatsApp'}</span>
                                </button>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* RATE & FEEDBACK TAB VIEW */}
              {activeTab === 'feedback' && (
                <div className="space-y-6 animate-fade-in text-slate-800">
                  <div className={`${cardClass} p-6 rounded-3xl bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-slate-900/5 border border-amber-200 dark:border-amber-900 flex flex-col md:flex-row items-start md:items-center justify-between gap-4`}>
                    <div className="space-y-1 text-left">
                      <div className="flex items-center gap-2">
                        <div className="p-2 bg-amber-500 text-white rounded-xl shadow-xs">
                          <Star className="w-5 h-5 fill-white" />
                        </div>
                        <h3 className="text-lg font-black uppercase tracking-tight text-slate-900 dark:text-white">
                          {language === 'ar' ? 'تقييم الخدمة والملاحظات' : 'Service Rating & Client Feedback'}
                        </h3>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 font-medium max-w-xl">
                        {language === 'ar'
                          ? 'نحرص في مؤسسة وينجي للخدمات التجاريه على أعلى معايير الجودة والتنفيذ. شاركنا رأيك لتعزيز مستوى الخدمة.'
                          : 'Your feedback helps Wingi Operations refine service delivery, technician response times, and environmental compliance quality.'}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {renderTabRefreshButton(language === 'ar' ? 'تحديث التقييمات' : 'Refresh Feedback')}
                      <div className="flex items-center gap-2 bg-white dark:bg-slate-900 px-4 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs">
                        <ThumbsUp className="w-4 h-4 text-amber-500" />
                        <div className="text-left">
                          <span className="text-[9px] font-mono text-slate-400 font-bold uppercase block">{language === 'ar' ? 'معدل رضا العملاء' : 'Client Satisfaction'}</span>
                          <span className="text-xs font-black text-slate-800 dark:text-slate-200">4.9 / 5.0 ⭐</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    {/* Feedback Submission Form */}
                    <div className={`lg:col-span-7 ${cardClass} p-6 md:p-8 rounded-3xl space-y-6 text-left shadow-sm`}>
                      <h4 className="text-xs font-black uppercase tracking-widest text-slate-800 dark:text-slate-200 font-mono border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center gap-2">
                        <Star className="w-4 h-4 text-amber-500 fill-amber-400" />
                        <span>{language === 'ar' ? 'تقديم تقييم وملاحظات جودة الخدمة' : 'Submit Service Evaluation'}</span>
                      </h4>

                      <form onSubmit={handleSubmitFeedback} className="space-y-5">
                        {/* Star Rating Picker */}
                        <div className="space-y-2">
                          <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                            {language === 'ar' ? 'التقييم العام للخدمة' : 'Overall Service Quality Rating'} <span className="text-rose-500">*</span>
                          </label>
                          <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-900/80 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 justify-around">
                            {[1, 2, 3, 4, 5].map((star) => (
                              <button
                                type="button"
                                key={star}
                                onClick={() => setFeedbackRating(star)}
                                className="flex flex-col items-center gap-1.5 p-2 group cursor-pointer transition transform hover:scale-110"
                              >
                                <Star
                                  className={`w-8 h-8 transition-colors ${
                                    star <= feedbackRating
                                      ? 'text-amber-400 fill-amber-400 drop-shadow-xs'
                                      : 'text-slate-300 dark:text-slate-700'
                                  }`}
                                />
                                <span className="text-[10px] font-mono font-black text-slate-500 group-hover:text-amber-500">
                                  {star === 5 ? (language === 'ar' ? 'ممتاز' : 'Excellent') :
                                   star === 4 ? (language === 'ar' ? 'جيد جداً' : 'Very Good') :
                                   star === 3 ? (language === 'ar' ? 'جيد' : 'Good') :
                                   star === 2 ? (language === 'ar' ? 'مقبول' : 'Fair') :
                                   (language === 'ar' ? 'ضعيف' : 'Poor')}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* Service Category */}
                        <div className="space-y-2">
                          <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                            {language === 'ar' ? 'نوع الخدمة المقيّمة' : 'Service Evaluated'}
                          </label>
                          <select
                            value={feedbackServiceType}
                            onChange={(e) => setFeedbackServiceType(e.target.value)}
                            className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-extrabold text-slate-800 dark:text-white focus:outline-none focus:border-amber-500"
                          >
                            <option value="Grease Trap Cleaning & Pumping">Grease Trap Cleaning & Pumping (تنظيف وتفريغ مصيدة الدهون)</option>
                            <option value="Drainage & Sewage Unblocking">Drainage & Sewage Unblocking (تسليك وشفط مجاري الصرف الصحي)</option>
                            <option value="Kitchen Hood & Exhaust Degreasing">Kitchen Hood & Exhaust Degreasing (تنظيف وغسيل مداخن المطبخ)</option>
                            <option value="Emergency Response">Emergency Jetting & Response (استجابة طوارئ)</option>
                            <option value="General Customer Service">Customer Support & Account Management (خدمة العملاء والإدارة)</option>
                          </select>
                        </div>

                        {/* Positive Highlights Tags */}
                        <div className="space-y-2">
                          <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                            {language === 'ar' ? 'أبرز الإيجابيات' : 'Highlights & Strengths'}
                          </label>
                          <div className="flex flex-wrap gap-2">
                            {[
                              { en: 'On-Time Arrival', ar: 'الوصول في الموعد' },
                              { en: 'Clean Work Area', ar: 'نظافة مكان العمل' },
                              { en: 'Polite Technicians', ar: 'تعامل فني محترف' },
                              { en: 'Zero Odor Left', ar: 'بدون أية روائح' },
                              { en: 'Fast Execution', ar: 'سرعة في الإنجاز' },
                              { en: 'Full Compliance', ar: 'التزام كامل بالمعايير' }
                            ].map((tag) => {
                              const selected = feedbackTags.includes(tag.en);
                              return (
                                <button
                                  type="button"
                                  key={tag.en}
                                  onClick={() => {
                                    if (selected) {
                                      setFeedbackTags(prev => prev.filter(t => t !== tag.en));
                                    } else {
                                      setFeedbackTags(prev => [...prev, tag.en]);
                                    }
                                  }}
                                  className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                                    selected
                                      ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                                      : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-300'
                                  }`}
                                >
                                  {selected && <Check className="w-3.5 h-3.5" />}
                                  <span>{language === 'ar' ? tag.ar : tag.en}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Detailed Comments */}
                        <div className="space-y-2">
                          <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                            {language === 'ar' ? 'ملاحظات وتوصيات إضافية' : 'Detailed Comments & Feedback'}
                          </label>
                          <textarea
                            rows={3}
                            value={feedbackComments}
                            onChange={(e) => setFeedbackComments(e.target.value)}
                            placeholder={language === 'ar' ? 'اكتب ملاحظاتك أو انطباعك عن أداء فريق العمل...' : 'Share your comments or feedback regarding technician performance...'}
                            className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-medium text-slate-800 dark:text-white focus:outline-none focus:border-amber-500 resize-none"
                          />
                        </div>

                        {/* Request Call Back Checkbox */}
                        <label className="flex items-center gap-3 p-3.5 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={feedbackRequestCallback}
                            onChange={(e) => setFeedbackRequestCallback(e.target.checked)}
                            className="w-4 h-4 rounded text-amber-500 focus:ring-amber-400"
                          />
                          <span className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                            {language === 'ar' ? 'أرغب في قيام مدير العمليات بالتواصل معي هاتفياً لمناقشة هذا التقييم' : 'I request a phone follow-up call from Wingi Operations Manager'}
                          </span>
                        </label>

                        {/* Success Banner */}
                        {feedbackSuccessMsg && (
                          <div className="p-4 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-2xl text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2 font-bold">
                            <AnimatedCheckmark size={20} strokeWidth={2.5} strokeColor="#059669" circleColor="#10b981" />
                            <span>{feedbackSuccessMsg}</span>
                          </div>
                        )}

                        <SaveActionButton
                          type="submit"
                          fullWidth
                          isLoading={isSubmittingFeedback}
                          isAr={language === 'ar'}
                          savingText={language === 'ar' ? 'جاري إرسال التقييم...' : 'Submitting Feedback...'}
                          savedText={language === 'ar' ? 'تم إرسال التقييم' : 'Feedback Saved'}
                          className="w-full py-3.5 bg-amber-500 hover:bg-amber-600 active:scale-[0.99] text-white font-black text-xs uppercase tracking-wider rounded-xl transition shadow-md flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <Star className="w-4 h-4 fill-white" />
                          <span>{language === 'ar' ? 'إرسال التقييم والملاحظات' : 'Submit Rating & Feedback'}</span>
                        </SaveActionButton>
                      </form>
                    </div>

                    {/* Feedback History Log */}
                    <div className={`lg:col-span-5 ${cardClass} p-6 rounded-3xl space-y-4 text-left shadow-sm flex flex-col`}>
                      <div className="border-b border-slate-200 dark:border-slate-800 pb-3 flex items-center justify-between">
                        <h4 className="text-xs font-black uppercase tracking-widest text-slate-800 dark:text-slate-200 font-mono flex items-center gap-2">
                          <MessageSquare className="w-4 h-4 text-amber-500" />
                          <span>{language === 'ar' ? 'سجل التقييمات المرفوعة' : 'Feedback History'}</span>
                        </h4>
                        <span className="text-xs font-mono font-bold bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 px-2.5 py-0.5 rounded-full">
                          {clientFeedbacks.length}
                        </span>
                      </div>

                      <div className="flex-1 overflow-y-auto max-h-[500px] space-y-3 pr-1">
                        {clientFeedbacks.length === 0 ? (
                          <div className="text-center py-12 space-y-3 text-slate-400">
                            <Star className="w-10 h-10 mx-auto opacity-30 text-amber-500" />
                            <p className="text-xs font-medium">
                              {language === 'ar' ? 'لم تقم بإرسال تقييمات سابقة بعد.' : 'No feedback records logged yet.'}
                            </p>
                          </div>
                        ) : (
                          clientFeedbacks.map((fb) => (
                            <div key={fb.id} className="p-4 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl space-y-2">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-1">
                                  {[1, 2, 3, 4, 5].map((s) => (
                                    <Star
                                      key={s}
                                      className={`w-3.5 h-3.5 ${s <= (fb.rating || 5) ? 'text-amber-400 fill-amber-400' : 'text-slate-300 dark:text-slate-700'}`}
                                    />
                                  ))}
                                </div>
                                <span className="text-[10px] font-mono text-slate-400 font-bold">
                                  {fb.createdAt ? new Date(fb.createdAt).toLocaleDateString() : ''}
                                </span>
                              </div>
                              <span className="block text-xs font-extrabold text-slate-800 dark:text-slate-200">
                                {fb.serviceType}
                              </span>
                              {fb.comments && (
                                <p className="text-xs text-slate-600 dark:text-slate-400 italic bg-white dark:bg-slate-950/60 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800">
                                  "{fb.comments}"
                                </p>
                              )}
                              {fb.requestCallback && (
                                <span className="inline-flex items-center gap-1 text-[9px] font-mono font-bold bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-400 px-2 py-0.5 rounded-md border border-amber-200 dark:border-amber-900">
                                  📞 Requested Callback
                                </span>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* REPORT ISSUE / INCIDENT TAB VIEW */}
              {activeTab === 'report' && (
                <div className="space-y-6 animate-fade-in text-slate-800">
                  <div className={`${cardClass} p-6 rounded-3xl bg-gradient-to-r from-rose-600/15 via-rose-500/5 to-slate-900/5 border border-rose-200 dark:border-rose-900 flex flex-col md:flex-row items-start md:items-center justify-between gap-4`}>
                    <div className="space-y-1 text-left">
                      <div className="flex items-center gap-2">
                        <div className="p-2 bg-rose-600 text-white rounded-xl shadow-xs">
                          <AlertOctagon className="w-5 h-5" />
                        </div>
                        <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                          {language === 'ar' ? 'الإبلاغ عن مشكلة أو طوارئ' : 'Report a Problem'}
                        </h3>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 font-medium max-w-xl">
                        {language === 'ar'
                          ? 'استخدم هذه النافذة للإبلاغ الفوري عن انسداد خطوط الصرف، تسرب روائح، أو أية أعطال طارئة للبدء في الاستجابة المباشرة.'
                          : 'Report immediate site issues such as grease overflow, sewage backup, odor leak, or technician conduct for immediate operational response.'}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {renderTabRefreshButton(language === 'ar' ? 'تحديث البلاغات' : 'Refresh Reports')}
                      <div className="flex items-center gap-2 bg-rose-50 dark:bg-rose-950/80 border border-rose-200 dark:border-rose-900 px-4 py-2.5 rounded-2xl shadow-2xs">
                        <ShieldAlert className="w-5 h-5 text-rose-600" />
                        <div className="text-left">
                          <span className="text-[9px] font-mono text-rose-700 dark:text-rose-400 font-extrabold uppercase block">{language === 'ar' ? 'طوارئ 24/7' : '24/7 Hotline'}</span>
                          <span className="text-xs font-black text-rose-800 dark:text-rose-200">+971 54 305 6752</span>
                        </div>
                      </div>
                      <div className="flex flex-col justify-center px-3 py-2 bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-2xl text-[10px] font-mono">
                        <span className="font-bold text-indigo-600 dark:text-indigo-400">✉ info@wingico.com</span>
                        <span className="font-bold text-emerald-600 dark:text-emerald-400">🌐 wingico.com</span>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    {/* Incident Report Form */}
                    <div className={`lg:col-span-7 ${cardClass} p-6 md:p-8 rounded-3xl space-y-6 text-left shadow-sm`}>
                      <h4 className="text-xs font-black uppercase tracking-widest text-slate-800 dark:text-slate-200 font-mono border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center gap-2 text-rose-600">
                        <AlertOctagon className="w-4 h-4" />
                        <span>{language === 'ar' ? 'تقديم بلاغ عن مشكلة / طوارئ' : 'File Incident Report'}</span>
                      </h4>

                      <form onSubmit={handleSubmitReport} className="space-y-5">
                        {/* Issue Category */}
                        <div className="space-y-2">
                          <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                            {language === 'ar' ? 'تصنيف البلاغ / المشكلة' : 'Issue Category'} <span className="text-rose-500">*</span>
                          </label>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {[
                              { id: 'Grease Trap Overflow & Odor', labelEn: 'Grease Trap Overflow & Odor', labelAr: 'طفح مصيدة الدهون وتسرب روائح', icon: '🚨' },
                              { id: 'Drainage & Sewage Blockage', labelEn: 'Drainage & Sewage Blockage', labelAr: 'انسداد مجاري الصرف الصحي', icon: '🚰' },
                              { id: 'Incomplete / Quality Dispute', labelEn: 'Incomplete Service / Quality Issue', labelAr: 'خدمة غير مكتملة / ملاحظة جودة', icon: '⚠️' },
                              { id: 'Pest Infestation', labelEn: 'Pest Outbreak', labelAr: 'ظهور حشرات أو آفات', icon: '🐜' },
                              { id: 'Billing & Invoice Dispute', labelEn: 'Billing & Invoice Dispute', labelAr: 'اعتراض أو استفسار مالي', icon: '📄' }
                            ].map((cat) => (
                              <button
                                type="button"
                                key={cat.id}
                                onClick={() => setReportCategory(cat.id)}
                                className={`p-3 rounded-2xl border text-left transition cursor-pointer flex items-center gap-3 ${
                                  reportCategory === cat.id
                                    ? 'bg-rose-50 dark:bg-rose-950/80 border-rose-500 text-rose-950 dark:text-rose-200 font-extrabold ring-1 ring-rose-500'
                                    : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 font-semibold'
                                }`}
                              >
                                <span className="text-lg">{cat.icon}</span>
                                <span className="text-xs leading-tight font-extrabold">
                                  {language === 'ar' ? cat.labelAr : cat.labelEn}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* Severity Level */}
                        <div className="space-y-2">
                          <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                            {language === 'ar' ? 'مستوى الخطورة والاستعجال' : 'Severity & Urgency Level'} <span className="text-rose-500">*</span>
                          </label>
                          <div className="grid grid-cols-4 gap-2">
                            {[
                              { id: 'low', labelEn: 'Low', labelAr: 'منخفض', color: 'bg-blue-500' },
                              { id: 'medium', labelEn: 'Medium', labelAr: 'متوسط', color: 'bg-amber-500' },
                              { id: 'high', labelEn: 'High', labelAr: 'عالي', color: 'bg-orange-600' },
                              { id: 'critical', labelEn: 'Emergency', labelAr: 'طارئ جداً', color: 'bg-rose-600' }
                            ].map((sev) => (
                              <button
                                type="button"
                                key={sev.id}
                                onClick={() => setReportSeverity(sev.id as any)}
                                className={`py-2.5 px-2 rounded-xl border text-center transition cursor-pointer text-xs font-black uppercase ${
                                  reportSeverity === sev.id
                                    ? `${sev.color} text-white border-transparent shadow-sm`
                                    : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                                }`}
                              >
                                {language === 'ar' ? sev.labelAr : sev.labelEn}
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* Detailed Description */}
                        <div className="space-y-2">
                          <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                            {language === 'ar' ? 'تفاصيل البلاغ والملاحظات الميدانية' : 'Detailed Description of the Issue'} <span className="text-rose-500">*</span>
                          </label>
                          <textarea
                            rows={4}
                            required
                            value={reportDescription}
                            onChange={(e) => setReportDescription(e.target.value)}
                            placeholder={language === 'ar' ? 'صف المشكلة بالتفصيل (مثال: طفح مياه المصيدة في المطبخ الخلفي مع انبعاث روائح شديدة...)' : 'Describe the issue clearly (e.g. Grease trap backing up into kitchen area, requires immediate suction)...'}
                            className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-medium text-slate-800 dark:text-white focus:outline-none focus:border-rose-500 resize-none"
                          />
                        </div>

                        {/* Photo Attachment */}
                        <div className="space-y-2">
                          <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                            {language === 'ar' ? 'إرفاق صورة توضيحية للموقع (اختياري)' : 'Attach Photo Evidence (Optional)'}
                          </label>
                          <div className="flex items-center gap-3">
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) {
                                  const reader = new FileReader();
                                  reader.onloadend = () => setReportPhoto(reader.result as string);
                                  reader.readAsDataURL(file);
                                }
                              }}
                              className="hidden"
                              id="report-photo-upload"
                            />
                            <label
                              htmlFor="report-photo-upload"
                              className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-2 cursor-pointer transition"
                            >
                              <Camera className="w-4 h-4 text-rose-500" />
                              <span>{reportPhoto ? (language === 'ar' ? 'تغيير الصورة' : 'Change Photo') : (language === 'ar' ? 'التقاط أو رفع صورة' : 'Upload / Capture Photo')}</span>
                            </label>
                            {reportPhoto && (
                              <div className="relative w-12 h-12 rounded-lg overflow-hidden border border-rose-300">
                                <img src={reportPhoto} alt="Report attachment" className="w-full h-full object-cover" />
                                <button
                                  type="button"
                                  onClick={() => setReportPhoto(null)}
                                  className="absolute top-0 right-0 bg-rose-600 text-white p-0.5 rounded-bl"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Success Banner */}
                        {reportSuccessMsg && (
                          <div className="p-4 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-2xl text-xs text-emerald-800 dark:text-emerald-200 space-y-2">
                            <div className="flex items-center gap-2 font-bold">
                              <AnimatedCheckmark size={20} strokeWidth={2.5} strokeColor="#059669" circleColor="#10b981" />
                              <span>{reportSuccessMsg}</span>
                            </div>
                          </div>
                        )}

                        <SaveActionButton
                          type="submit"
                          fullWidth
                          isLoading={isSubmittingReport}
                          isAr={language === 'ar'}
                          savingText={language === 'ar' ? 'جاري رفع البلاغ وتنبيه الطوارئ...' : 'Filing Incident & Alerting Emergency Team...'}
                          savedText={language === 'ar' ? 'تم إرسال البلاغ' : 'Report Filed'}
                          className="w-full py-3.5 bg-rose-600 hover:bg-rose-700 active:scale-[0.99] text-white font-black text-xs uppercase tracking-wider rounded-xl transition shadow-md flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <AlertOctagon className="w-4 h-4" />
                          <span>{language === 'ar' ? 'تقديم البلاغ وإرسال فرقة الاستجابة' : 'Submit Report & Trigger Emergency Response'}</span>
                        </SaveActionButton>
                      </form>
                    </div>

                    {/* Reports Tracker History */}
                    <div className={`lg:col-span-5 ${cardClass} p-6 rounded-3xl space-y-4 text-left shadow-sm flex flex-col`}>
                      <div className="border-b border-slate-200 dark:border-slate-800 pb-3 flex items-center justify-between">
                        <h4 className="text-xs font-black uppercase tracking-widest text-slate-800 dark:text-slate-200 font-mono flex items-center gap-2 text-rose-600">
                          <ShieldAlert className="w-4 h-4" />
                          <span>{language === 'ar' ? 'سجل متابعة البلاغات' : 'Active Incidents History'}</span>
                        </h4>
                        <span className="text-xs font-mono font-bold bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-300 px-2.5 py-0.5 rounded-full">
                          {branchClientReports.length}
                        </span>
                      </div>

                      <div className="flex-1 overflow-y-auto max-h-[500px] space-y-3 pr-1">
                        {branchClientReports.length === 0 ? (
                          <div className="text-center py-12 space-y-3 text-slate-400">
                            <ShieldCheck className="w-10 h-10 mx-auto text-emerald-500 opacity-60" />
                            <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
                              {language === 'ar' ? 'لا توجد أية بلاغات أو شكاوى مسجلة.' : 'All good! No open incident reports logged.'}
                            </p>
                          </div>
                        ) : (
                          branchClientReports.map((rep) => (
                            <div key={rep.id} className="p-4 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="text-[10px] font-mono font-black text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950 px-2 py-0.5 rounded border border-rose-200 dark:border-rose-900">
                                  Ref: {rep.id}
                                </span>
                                <span className={`text-[9px] font-mono uppercase font-black px-2 py-0.5 rounded-full ${
                                  rep.status === 'open' ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                }`}>
                                  {rep.status}
                                </span>
                              </div>
                              <h5 className="text-xs font-black text-slate-800 dark:text-slate-200">
                                {rep.issueCategory}
                              </h5>
                              <p className="text-xs text-slate-600 dark:text-slate-400">
                                {rep.description}
                              </p>
                              {rep.photoUrl && (
                                <img src={rep.photoUrl} alt="Incident" className="w-16 h-16 object-cover rounded-xl border border-slate-200 dark:border-slate-700 mt-1" />
                              )}
                              <div className="pt-1 flex items-center justify-between text-[10px] font-mono text-slate-400 border-t border-slate-200 dark:border-slate-800">
                                <span>Severity: {rep.severity?.toUpperCase()}</span>
                                <span>{rep.createdAt ? new Date(rep.createdAt).toLocaleDateString() : ''}</span>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* LIVE ASSISTANCE CHAT TAB VIEW */}
              {activeTab === 'ai_assistant' && (
                <div className="space-y-4 animate-fade-in">
                  {/* Switch between Direct Team Chat & Instant Helper */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab('messages')}
                      className="min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-indigo-400 cursor-pointer transition"
                    >
                      {language === 'ar' ? 'محادثة الفريق والإشعارات' : 'Messages & Notices'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('ai_assistant')}
                      className="min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold border border-emerald-600 bg-emerald-600 text-white cursor-pointer transition"
                    >
                      {language === 'ar' ? 'المساعد الفوري 24/7' : '24/7 Quick Helper'}
                    </button>
                  </div>

                  <div className={`${cardClass} p-4 rounded-2xl flex items-center justify-between gap-3`}>
                    <div className="flex items-center gap-3 text-start">
                      <div className="p-2.5 bg-indigo-600 text-white rounded-xl shrink-0">
                        <Headphones className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                          {language === 'ar' ? 'المساعد الفوري (24/7)' : '24/7 Quick Helper'}
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-400">
                          {language === 'ar'
                            ? 'اسأل بأي لغة لحجز زيارة أو متابعة فواتيرك.'
                            : 'Ask anything in your language to book a visit or check bills.'}
                        </p>
                      </div>
                    </div>
                    {renderTabRefreshButton(language === 'ar' ? 'تحديث' : 'Refresh')}
                  </div>

                  {/* Main Chat Interface */}
                  <div className={`${cardClass} rounded-3xl overflow-hidden flex flex-col h-[520px] shadow-sm`}>
                    {/* Message Stream */}
                    <div className="flex-1 p-4 sm:p-6 overflow-y-auto space-y-4 bg-slate-50/50 dark:bg-slate-950/50">
                      {chatMessages.map((msg) => (
                        <div
                          key={msg.id}
                          className={`flex items-start gap-3 text-start ${msg.sender === 'user' ? 'flex-row-reverse' : ''}`}
                        >
                          <div className={`w-8 h-8 rounded-2xl flex items-center justify-center shrink-0 text-white font-bold ${
                            msg.sender === 'user' ? 'bg-indigo-600' : 'bg-emerald-600'
                          }`}>
                            {msg.sender === 'user' ? <User className="w-4 h-4" /> : <Headphones className="w-4 h-4" />}
                          </div>

                          <div className={`max-w-[82%] space-y-1 ${msg.sender === 'user' ? 'text-end' : 'text-start'}`}>
                            <div className={`p-3.5 rounded-2xl text-xs sm:text-sm leading-relaxed font-medium ${
                              msg.sender === 'user'
                                ? 'bg-indigo-600 text-white'
                                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100'
                            }`}>
                              <p className="whitespace-pre-wrap">{msg.text}</p>

                              {msg.actionInfo && (
                                <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 p-2 rounded-xl">
                                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500" />
                                  <span>{msg.actionInfo.details}</span>
                                </div>
                              )}
                            </div>
                            <span className="text-[10px] text-slate-400 block px-1 tabular-nums">
                              {msg.timestamp}
                            </span>
                          </div>
                        </div>
                      ))}

                      {isAiThinking && (
                        <div className="flex items-center gap-3 text-start">
                          <div className="w-8 h-8 rounded-2xl bg-transparent flex items-center justify-center">
                            <WingiInlineLoader className="w-7 h-7" />
                          </div>
                          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 rounded-2xl text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                            <span>{language === 'ar' ? 'جاري الرد...' : 'Replying...'}</span>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Quick Prompts */}
                    <div className="p-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2 overflow-x-auto scrollbar-none">
                      {[
                        { ar: 'حجز تنظيف مصيدة الدهون', en: 'Book grease trap cleaning' },
                        { ar: 'طلب تسليك طوارئ', en: 'Need emergency cleaning' },
                        { ar: 'متى موعدي القادم؟', en: 'When is my next visit?' },
                        { ar: 'تحميل شهادة التنظيف', en: 'Download certificate' }
                      ].map((prompt, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => handleSendAiMessage(language === 'ar' ? prompt.ar : prompt.en)}
                          className="min-h-[38px] px-3 py-1.5 bg-slate-100 hover:bg-indigo-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition cursor-pointer border border-slate-200 dark:border-slate-700"
                        >
                          {language === 'ar' ? prompt.ar : prompt.en}
                        </button>
                      ))}
                    </div>

                    {/* Input Bar */}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleSendAiMessage();
                      }}
                      className="p-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
                    >
                      <input
                        type="text"
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        placeholder={language === 'ar' ? 'اكتب رسالتك هنا...' : 'Type your question in any language...'}
                        className="flex-1 min-h-[44px] px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                      />
                      <button
                        type="submit"
                        disabled={!chatInput.trim() || isAiThinking}
                        className="min-h-[44px] px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs sm:text-sm rounded-xl transition flex items-center gap-2 cursor-pointer disabled:opacity-50"
                      >
                        <Send className="w-4 h-4" />
                        <span className="hidden sm:inline">{language === 'ar' ? 'إرسال' : 'Send'}</span>
                      </button>
                    </form>
                  </div>
                </div>
              )}

              {/* LIVE OPERATIONS MESSAGES & OFFICIAL ANNOUNCEMENTS */}
              {activeTab === 'messages' && (
                <div className="space-y-4 animate-fade-in">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab('messages')}
                      className="min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold border border-emerald-600 bg-emerald-600 text-white cursor-pointer transition"
                    >
                      {language === 'ar' ? 'محادثة الفريق والإشعارات' : 'Messages & Notices'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('ai_assistant')}
                      className="min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-indigo-400 cursor-pointer transition"
                    >
                      {language === 'ar' ? 'المساعد الفوري 24/7' : '24/7 Quick Helper'}
                    </button>
                  </div>

                  <ClientChatAndAnnouncements
                    client={activeClient}
                    language={language}
                    isFloating={false}
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {/* Persistent Floating Chat Bubble for Instant Communication (Desktop/Tablet) */}
        {activeClient && (
          <div className="hidden md:block">
            <ClientFloatingChatBubble
              client={activeClient}
              language={language}
              onOpenFullTab={() => setActiveTab('messages')}
            />
          </div>
        )}
      </main>

      {/* SECURE ONLINE INVOICE CHECKOUT MODAL */}
      {selectedInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-fade-in">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-3xl overflow-hidden shadow-2xl max-w-md w-full p-6 sm:p-7 space-y-5 text-start">
            <div className="flex justify-between items-start">
              <div>
                <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5">
                  <CreditCard className="w-4 h-4" />
                  <span>{language === 'ar' ? 'دفع آمن عبر البطاقة' : 'Pay Bill by Card'}</span>
                </span>
                <h3 className="text-lg font-extrabold mt-1 text-slate-900 dark:text-white">
                  {selectedInvoice.billingPeriod}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  {language === 'ar' ? 'تاريخ الاستحقاق:' : 'Due:'} {selectedInvoice.dueDate}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedInvoice(null)}
                className="p-2 rounded-xl cursor-pointer transition bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            {!paymentSuccess ? (() => {
              const payableAmount =
                Math.max(0, (Number(selectedInvoice.amountDue) || 0) - (Number(selectedInvoice.amountPaid) || 0)) ||
                Number(selectedInvoice.amountDue) ||
                0;
              return (
              <form onSubmit={handlePayInvoice} className="space-y-4">
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      {language === 'ar' ? 'الإجمالي شامل الضريبة' : 'Total to Pay (incl. VAT)'}
                    </span>
                    <span className="text-xl font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {payableAmount.toLocaleString()} AED
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-[11px] text-slate-500 dark:text-slate-400 pt-1.5 border-t border-slate-200 dark:border-slate-800 tabular-nums">
                    <span>Base: {(Math.round((payableAmount / 1.05) * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED</span>
                    <span>+ 5% VAT: {(Math.round((payableAmount - (payableAmount / 1.05)) * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const inv = selectedInvoice;
                      setSelectedInvoice(null);
                      setInvoicePreviewLang(language);
                      setViewingInvoice(inv);
                    }}
                    className="w-full min-h-[40px] mt-1 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-indigo-600 dark:text-indigo-400 flex items-center justify-center gap-1.5 cursor-pointer transition"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{language === 'ar' ? 'عرض الفاتورة الضريبية الكاملة' : 'View Full Tax Invoice'}</span>
                  </button>
                </div>

                {/* Cardholder Input */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    {language === 'ar' ? 'الاسم على البطاقة' : 'Name on Card'}
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Ahmed Hussein"
                    value={cardName}
                    onChange={(e) => setCardName(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-sm font-semibold focus:border-indigo-500 focus:outline-none transition"
                  />
                </div>

                {/* Card Number Input */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    {language === 'ar' ? 'رقم البطاقة' : 'Card Number'}
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={19}
                    placeholder="4000 1234 5678 9010"
                    value={cardNumber}
                    onChange={(e) => {
                      const v = e.target.value.replace(/\s+/g, '').replace(/[^0-9]/gi, '');
                      const matches = v.match(/\d{4,16}/g);
                      const match = (matches && matches[0]) || '';
                      const parts: string[] = [];
                      for (let i = 0, len = match.length; i < len; i += 4) {
                        parts.push(match.substring(i, i + 4));
                      }
                      if (parts.length > 0) {
                        setCardNumber(parts.join(' '));
                      } else {
                        setCardNumber(v);
                      }
                    }}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-sm font-semibold focus:border-indigo-500 focus:outline-none transition"
                  />
                </div>

                {/* Expiry and CVV */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      {language === 'ar' ? 'تاريخ الانتهاء' : 'Expiry (MM/YY)'}
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={5}
                      placeholder="MM/YY"
                      value={cardExpiry}
                      onChange={(e) => {
                        const v = e.target.value.replace(/[^0-9]/gi, '');
                        if (v.length >= 2) {
                          setCardExpiry(v.substring(0, 2) + '/' + v.substring(2, 4));
                        } else {
                          setCardExpiry(v);
                        }
                      }}
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl font-mono text-center bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-sm font-semibold focus:border-indigo-500 focus:outline-none transition"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                      {language === 'ar' ? 'رمز الأمان CVV' : 'CVV'}
                    </label>
                    <input
                      type="password"
                      required
                      maxLength={3}
                      placeholder="***"
                      value={cardCvv}
                      onChange={(e) => setCardCvv(e.target.value.replace(/[^0-9]/gi, ''))}
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl font-mono text-center bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-sm font-semibold focus:border-indigo-500 focus:outline-none transition"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isPaying}
                  className="w-full min-h-[48px] py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-400 text-white font-bold text-sm transition cursor-pointer flex items-center justify-center gap-2 shadow-md"
                >
                  {isPaying ? (
                    <>
                      <WingiInlineLoader className="w-5 h-5" />
                      <span>{language === 'ar' ? 'جاري الدفع...' : 'Paying...'}</span>
                    </>
                  ) : (
                    <span>{language === 'ar' ? `ادفع ${payableAmount.toLocaleString()} درهم الآن` : `Pay ${payableAmount.toLocaleString()} AED`}</span>
                  )}
                </button>
              </form>
              );
            })() : (() => {
              const paidDisplayAmount =
                Math.max(0, (Number(selectedInvoice.amountDue) || 0) - (Number(selectedInvoice.amountPaid) || 0)) ||
                Number(selectedInvoice.amountDue) ||
                0;
              return (
              <div className="py-6 flex flex-col items-center text-center space-y-4 animate-fade-in">
                <div className="w-16 h-16 bg-emerald-50 dark:bg-emerald-950 border border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400 rounded-full flex items-center justify-center">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <div className="space-y-1">
                  <h4 className="font-extrabold text-lg text-slate-900 dark:text-white">
                    {language === 'ar' ? 'تم الدفع بنجاح ✓' : 'Bill Paid!'}
                  </h4>
                  <p className="max-w-xs text-xs text-slate-600 dark:text-slate-300">
                    {language === 'ar' ? 'تم تسجيل السداد وتحديث حسابك فوراً.' : 'Your payment is confirmed and your account is updated.'}
                  </p>
                </div>

                <div className="p-4 rounded-2xl w-full text-xs space-y-1.5 text-start border bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 tabular-nums">
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">{language === 'ar' ? 'المبلغ المدفوع:' : 'Paid:'}</span>
                    <span className="text-slate-900 dark:text-white font-bold">{paidDisplayAmount.toLocaleString()} AED</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">{language === 'ar' ? 'التاريخ:' : 'Date:'}</span>
                    <span className="text-slate-900 dark:text-white font-semibold">{new Date().toISOString().split('T')[0]}</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedInvoice(null);
                    setPaymentSuccess(false);
                  }}
                  className="min-h-[44px] px-6 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs sm:text-sm font-bold cursor-pointer transition"
                >
                  {language === 'ar' ? 'إغلاق' : 'Done'}
                </button>
              </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* CLIENT PORTAL FULL OFFICIAL INVOICE VIEWER MODAL */}
      {viewingInvoice && activeClient && (() => {
        const matchedInvClient = viewingInvoice.isFranchiseInvoice
          ? null
          : effectiveClients.find((c) => c.id === viewingInvoice.clientId) ||
            effectiveClients.find(
              (c) =>
                Boolean(c.name && viewingInvoice.clientName) &&
                c.name.trim().toLowerCase() === (viewingInvoice.clientName || '').trim().toLowerCase()
            ) ||
            activeClient;

        return (
          <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 backdrop-blur-md p-2 sm:p-4 overflow-y-auto animate-fade-in print:p-0 print:bg-white print:backdrop-blur-none">
            <style>{`
              @media print {
                body * {
                  visibility: hidden;
                }
                #client-portal-invoice-print-area,
                #client-portal-invoice-print-area * {
                  visibility: visible;
                }
                #client-portal-invoice-print-area {
                  position: absolute;
                  left: 0;
                  top: 0;
                  width: 100% !important;
                  max-width: 100% !important;
                  margin: 0 !important;
                  padding: 1rem !important;
                  border: none !important;
                  box-shadow: none !important;
                  background: #ffffff !important;
                }
                .no-print {
                  display: none !important;
                }
              }
            `}</style>

            <div className="flex flex-col max-h-[95vh] w-full max-w-4xl bg-white border border-slate-200 rounded-3xl shadow-2xl overflow-hidden print:shadow-none print:border-none print:max-h-none print:bg-white">
              {/* Top Bar (no-print): EN | AR + Top-Corner Close Icon */}
              <div className="px-4 sm:px-6 py-3.5 bg-slate-950 text-white flex items-center justify-between gap-2.5 border-b border-slate-800 no-print shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileText className="w-5 h-5 text-indigo-400 shrink-0" />
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-white truncate">
                      {invoicePreviewLang === 'ar' ? 'الفاتورة الضريبية الرسمية' : 'Official Tax Invoice'}
                    </h3>
                    <p className="text-[11px] text-slate-400 truncate">
                      {viewingInvoice.billingPeriod}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  {/* Language Toggle */}
                  <div className="flex bg-slate-800 p-1 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setInvoicePreviewLang('en')}
                      className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                        invoicePreviewLang === 'en'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      EN
                    </button>
                    <button
                      type="button"
                      onClick={() => setInvoicePreviewLang('ar')}
                      className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                        invoicePreviewLang === 'ar'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      العربية
                    </button>
                  </div>

                  {/* Top-Corner Close Icon Button */}
                  <button
                    type="button"
                    onClick={() => setViewingInvoice(null)}
                    className="w-10 h-10 rounded-xl bg-slate-800 hover:bg-rose-600 text-slate-200 hover:text-white cursor-pointer transition flex items-center justify-center shrink-0"
                    aria-label={language === 'ar' ? 'إغلاق الفاتورة' : 'Close Invoice'}
                    title={language === 'ar' ? 'إغلاق' : 'Close'}
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Scrollable Official Tax Invoice Area */}
              <div
                id="client-portal-invoice-print-area"
                className="flex-1 overflow-y-auto p-4 sm:p-8 bg-white text-slate-900 print:overflow-visible print:p-0"
                dir={invoicePreviewLang === 'ar' ? 'rtl' : 'ltr'}
              >
                <OfficialInvoiceSheet
                  record={viewingInvoice}
                  clients={effectiveClients}
                  matchedClient={matchedInvClient}
                  viewMode="client"
                  lang={invoicePreviewLang}
                />
              </div>

              {/* Bottom Bar (no-print): Pay Now (if unpaid) + Print + Download PDF Icon Button */}
              <div className="px-4 sm:px-6 py-3.5 bg-slate-900 border-t border-slate-800 flex flex-wrap items-center justify-end gap-2.5 no-print shrink-0">
                {viewingInvoice.status !== 'paid' && (
                  <button
                    type="button"
                    onClick={() => {
                      const inv = viewingInvoice;
                      setViewingInvoice(null);
                      setSelectedInvoice(inv);
                      setPaymentSuccess(false);
                    }}
                    className="min-h-[44px] px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold rounded-xl transition cursor-pointer whitespace-nowrap"
                  >
                    {language === 'ar' ? 'ادفع الآن' : 'Pay Now'}
                  </button>
                )}

                {/* Print */}
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="min-h-[44px] px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold rounded-xl transition cursor-pointer flex items-center gap-2 whitespace-nowrap active:scale-95"
                >
                  <Printer className="w-4 h-4 shrink-0" />
                  <span>{language === 'ar' ? 'طباعة' : 'Print'}</span>
                </button>

                {/* Download PDF Icon Button */}
                <button
                  type="button"
                  disabled={isDownloadingInvoicePdf}
                  onClick={async () => {
                    try {
                      setIsDownloadingInvoicePdf(true);
                      const safeClient = (
                        viewingInvoice.isFranchiseInvoice
                          ? (viewingInvoice.franchiseName || viewingInvoice.clientName || 'Franchise')
                          : (matchedInvClient?.name || 'Client')
                      ).replace(/[^a-zA-Z0-9_-]/g, '_');
                      const safePeriod = (viewingInvoice.billingPeriod || 'Invoice').replace(/[^a-zA-Z0-9_-]/g, '_');
                      await downloadElementAsPdf('client-portal-invoice-print-area', `Wingi_Invoice_${safeClient}_${safePeriod}.pdf`);
                    } finally {
                      setIsDownloadingInvoicePdf(false);
                    }
                  }}
                  className="w-11 h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white transition cursor-pointer flex items-center justify-center shadow-sm disabled:opacity-60 shrink-0 active:scale-95"
                  title={language === 'ar' ? 'تحميل الفاتورة PDF' : 'Download PDF'}
                  aria-label={language === 'ar' ? 'تحميل الفاتورة PDF' : 'Download PDF'}
                >
                  {isDownloadingInvoicePdf ? <WingiInlineLoader className="w-5 h-5" /> : <Download className="w-5 h-5" />}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* PRINTABLE DISPOSAL COMPLIANCE CERTIFICATE MODAL */}
      {selectedCertificateLog && activeClient && (() => {
        const certTargetClient = certificateClientOverride || activeClient;
        const isCertRtl = certViewerLang === 'ar';
        return (
        <div
          dir={isCertRtl ? 'rtl' : 'ltr'}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-3 sm:p-4 overflow-y-auto animate-fade-in print:p-0 print:bg-white print:backdrop-blur-none"
        >
          <div className="flex flex-col max-h-[95vh] w-full max-w-4xl bg-white border border-slate-200 rounded-3xl shadow-2xl overflow-hidden print:shadow-none print:border-none print:max-h-none print:bg-white print:text-black">
            
            {/* Top Bar: Title + EN|AR Switcher + Close Icon Only */}
            <div className="px-4 sm:px-6 py-3.5 bg-slate-950 text-white flex items-center justify-between gap-3 border-b border-slate-800 no-print shrink-0 font-sans">
              <div className="flex items-center gap-2.5 min-w-0">
                <Award className="w-5 h-5 text-indigo-400 shrink-0" />
                <span className="text-xs sm:text-sm font-bold tracking-wide text-white truncate">
                  {isCertRtl ? 'شهادة امتثال التنظيف' : 'Cleaning Compliance Certificate'}
                </span>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                {/* EN | AR Language Switcher */}
                <div
                  className="flex items-center gap-1 bg-slate-900 border border-slate-800 p-1 rounded-xl"
                  role="group"
                  aria-label={isCertRtl ? 'تغيير لغة المستند' : 'Document Language'}
                >
                  <Globe className="w-4 h-4 text-indigo-300 mx-1.5 shrink-0" />
                  <button
                    type="button"
                    onClick={() => setCertViewerLang('en')}
                    className={`min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                      certViewerLang === 'en'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    EN
                  </button>
                  <button
                    type="button"
                    onClick={() => setCertViewerLang('ar')}
                    className={`min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                      certViewerLang === 'ar'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    AR
                  </button>
                </div>

                {/* Close Icon Only */}
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCertificateLog(null);
                    setCertificateClientOverride(null);
                  }}
                  className="min-h-[40px] min-w-[40px] p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white cursor-pointer transition flex items-center justify-center shrink-0"
                  aria-label={isCertRtl ? 'إغلاق المستند' : 'Close Document'}
                  title={isCertRtl ? 'إغلاق' : 'Close'}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Certificate Print-Ready Container */}
            <div
              id="certificate-print-area"
              dir={isCertRtl ? 'rtl' : 'ltr'}
              className={`flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 print:p-0 print:space-y-3 print:overflow-visible text-slate-900 bg-white font-sans ${isCertRtl ? 'text-right' : 'text-left'}`}
            >
              <OfficialComplianceCertificateSheet
                log={selectedCertificateLog}
                client={certTargetClient}
                clients={effectiveClients}
                lang={certViewerLang}
                onPhotoClick={(imgSrc, title) => openPhotoGallery(selectedCertificateLog, imgSrc, title, certTargetClient)}
              />
            </div>

            {/* Bottom Bar: View Document & Download Only */}
            <div className="px-4 sm:px-6 py-3.5 bg-slate-900 border-t border-slate-800 flex flex-wrap items-center justify-end gap-2.5 no-print shrink-0">
              {/* View Document */}
              <button
                type="button"
                onClick={() => {
                  const printElem = document.getElementById('certificate-print-area');
                  if (!printElem) return;
                  const docWin = window.open('', '_blank');
                  if (docWin) {
                    docWin.document.write(`
                      <!DOCTYPE html>
                      <html dir="${isCertRtl ? 'rtl' : 'ltr'}" lang="${certViewerLang}">
                        <head>
                          <base href="${window.location.origin}/" />
                          <title>${isCertRtl ? 'شهادة' : 'Certificate'} - ${certTargetClient.name}</title>
                          <meta name="viewport" content="width=device-width, initial-scale=1.0">
                          <script src="https://cdn.tailwindcss.com"></script>
                          <style>
                            @media print { .no-print { display: none !important; } }
                            body { background-color: #f8fafc; color: #0f172a; padding: 20px; font-family: system-ui, -apple-system, sans-serif; }
                            .cert-container { background-color: #ffffff !important; color: #0f172a !important; }
                            .cert-container * { color-adjust: exact !important; -webkit-print-color-adjust: exact !important; }
                            .text-slate-400, .text-slate-500 { color: #334155 !important; font-weight: 700 !important; }
                            .text-slate-600, .text-slate-700 { color: #1e293b !important; font-weight: 700 !important; }
                            .text-slate-800, .text-slate-900 { color: #0f172a !important; font-weight: 800 !important; }
                            .bg-slate-50 { background-color: #f8fafc !important; border-color: #cbd5e1 !important; }
                          </style>
                        </head>
                        <body class="bg-slate-100 text-slate-900 min-h-screen p-4 md:p-8">
                          <div class="max-w-4xl mx-auto bg-white text-slate-900 p-6 md:p-10 rounded-2xl shadow-xl border border-slate-200 mb-6 cert-container">
                            <div class="flex flex-wrap items-center justify-between gap-3 mb-6 pb-4 border-b border-slate-200 no-print">
                              <h1 class="text-xs sm:text-sm font-extrabold text-slate-900">${isCertRtl ? 'شهادة امتثال التنظيف' : 'Cleaning Compliance Certificate'}</h1>
                              <div class="flex items-center gap-2">
                                <button onclick="window.print()" class="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer flex items-center gap-1.5 transition active:scale-95">
                                  <span>${isCertRtl ? 'طباعة / حفظ PDF' : 'Print / Save as PDF'}</span>
                                </button>
                                <button onclick="window.close()" class="w-9 h-9 bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold text-sm rounded-xl cursor-pointer flex items-center justify-center transition" aria-label="${isCertRtl ? 'إغلاق' : 'Close'}">✕</button>
                              </div>
                            </div>
                            ${printElem.innerHTML}
                          </div>
                          <script>
                            window.addEventListener('keydown', function(e) {
                              if (e.key === 'Escape') {
                                window.close();
                              }
                            });
                          </script>
                        </body>
                      </html>
                    `);
                    docWin.document.close();
                  }
                }}
                className="min-h-[44px] px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-2 shadow-sm whitespace-nowrap shrink-0"
              >
                <FileText className="w-4 h-4 shrink-0" />
                <span>{isCertRtl ? 'عرض المستند' : 'View Document'}</span>
              </button>

              {/* Download PDF */}
              <button
                type="button"
                disabled={isDownloadingCertPdf}
                onClick={async () => {
                  try {
                    setIsDownloadingCertPdf(true);
                    const svcDate = getEffectiveServiceLogDate(selectedCertificateLog) || selectedCertificateLog.originalDate || 'clean';
                    const filename = `Cleaning_Compliance_Certificate_${certTargetClient.name.replace(/[^a-zA-Z0-9]/g, '_')}_${svcDate}.pdf`;
                    await downloadElementAsPdf('certificate-print-area', filename);
                  } finally {
                    setIsDownloadingCertPdf(false);
                  }
                }}
                className="min-h-[44px] px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-2 shadow-sm disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {isDownloadingCertPdf ? (
                  <WingiInlineLoader className="w-5 h-5" />
                ) : (
                  <Download className="w-4 h-4 shrink-0" />
                )}
                <span>
                  {isDownloadingCertPdf
                    ? (isCertRtl ? 'جاري التحميل...' : 'Downloading...')
                    : (isCertRtl ? 'تحميل' : 'Download')}
                </span>
              </button>
            </div>
          </div>
        </div>
        );
      })()}

      {/* MODAL: PREMIUM CONTRACT PDF VIEW */}
      {showPdfModal && activeClient && (
        <div className="fixed inset-0 z-[130] bg-slate-950/85 backdrop-blur-md flex items-start justify-center overflow-y-auto p-4 md:p-8 animate-fade-in print:p-0 print:bg-white print:backdrop-none print:static">
          <div className="w-full max-w-4xl bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden shadow-2xl flex flex-col my-auto print:border-none print:shadow-none print:bg-white print:rounded-none">
            
            {/* Header / Actions (Hidden during print) */}
            <div className="px-6 py-4 bg-slate-950 text-white flex items-center justify-between border-b border-slate-800 print:hidden">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-rose-500/10 flex items-center justify-center text-rose-400">
                  <FileText className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-100">SLA Contract PDF Viewer</h4>
                  <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest leading-none mt-1">
                    {activeClient.contractFileName || `SLA_Contract_${activeClient.id?.substring(0, 8).toUpperCase()}.pdf`}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {loadedContractFile && (
                  <a
                    href={contractBlobUrl || loadedContractFile}
                    download={activeClient.contractFileName || `SLA_Contract_${activeClient.id?.substring(0, 8).toUpperCase()}.pdf`}
                    className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-[10px] font-bold text-white uppercase tracking-wider rounded-xl transition cursor-pointer select-none flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download Original
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[10px] font-bold text-slate-300 uppercase tracking-wider rounded-xl transition cursor-pointer select-none flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5 text-slate-400" />
                  Print Contract
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDocShareConfig({
                      isOpen: true,
                      title: activeClient.contractFileName || (language === 'ar' ? 'عقد اتفاقية مستوى الخدمة SLA' : 'SLA Maintenance Contract'),
                      documentType: 'contract',
                      clientName: activeClient.name,
                      refCode: `SLA-${activeClient.id?.substring(0, 6).toUpperCase()}`,
                      shareUrl: contractBlobUrl || loadedContractFile || window.location.href
                    });
                  }}
                  className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5"
                  title="Share Contract Document"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>{language === 'ar' ? 'مشاركة العقد' : 'Share'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowPdfModal(false)}
                  className="px-3.5 py-1.5 bg-rose-900/60 hover:bg-rose-800 border border-rose-700/60 text-rose-200 hover:text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5"
                  title="Close Contract Document"
                >
                  <XCircle className="w-4 h-4" />
                  <span>{language === 'ar' ? 'إغلاق المستند' : 'Close Document'}</span>
                </button>
              </div>
            </div>

            {/* Modal Tabs if custom document is loaded */}
            {loadedContractFile && !isLoadingContract && (
              <div className="px-6 bg-slate-950 border-b border-slate-800 flex gap-4 print:hidden">
                <button
                  type="button"
                  onClick={() => setModalTab('preview')}
                  className={`py-3 text-[11px] font-black uppercase tracking-wider border-b-2 transition cursor-pointer select-none ${
                    modalTab === 'preview'
                      ? 'border-indigo-500 text-indigo-400 font-extrabold'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Live Document Preview
                </button>
                {activeClient.contractTerms && (
                  <button
                    type="button"
                    onClick={() => setModalTab('terms')}
                    className={`py-3 text-[11px] font-black uppercase tracking-wider border-b-2 transition cursor-pointer select-none ${
                      modalTab === 'terms'
                        ? 'border-indigo-500 text-indigo-400 font-extrabold'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    AI Smart Summary
                  </button>
                )}
              </div>
            )}

            {/* A4 Document Stage or Uploaded File Embed */}
            <div className="p-4 md:p-10 bg-slate-950/40 text-slate-950 overflow-x-auto print:p-0 print:bg-white flex flex-col items-center justify-center min-h-[40vh]">
              {isLoadingContract ? (
                <div className="flex flex-col items-center justify-center p-10 text-slate-400 gap-2 font-mono text-xs">
                  <WingiLoader fullScreen={false} size="xs" />
                  <span>Reassembling Secure Contract Chunks...</span>
                </div>
              ) : loadedContractFile ? (
                modalTab === 'preview' ? (
                  <div className="w-full max-w-3xl flex flex-col items-center">
                    {/* Sandbox Notice Banner with Fallback Actions */}
                    <div className="bg-amber-500/10 border border-amber-500/20 rounded-2xl p-4 mb-4 text-amber-300 text-xs flex flex-col sm:flex-row items-center justify-between gap-4 w-full max-w-3xl print:hidden">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-amber-500/20 flex items-center justify-center text-amber-400 shrink-0">
                          <AlertCircle className="w-4 h-4" />
                        </div>
                        <div>
                          <p className="font-extrabold uppercase tracking-wider text-[11px] text-amber-200">Browser Security Preview Restriction</p>
                          <p className="text-[10px] text-slate-400 mt-0.5 leading-relaxed">
                            Websites cannot reliably embed PDFs inside sandboxed frames. If the viewer below is blank, use the buttons on the right or click "Open App in New Tab" on the top-right of your screen to view.
                          </p>
                        </div>
                      </div>
                      <div className="flex gap-2 shrink-0">
                        <a
                          href={contractBlobUrl || loadedContractFile}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-[10px] font-bold text-white uppercase tracking-wider rounded-xl transition cursor-pointer select-none"
                        >
                          Open in New Tab
                        </a>
                        <a
                          href={contractBlobUrl || loadedContractFile}
                          download={activeClient.contractFileName || `SLA_Contract_${activeClient.id?.substring(0, 8).toUpperCase()}.pdf`}
                          className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-bold text-slate-300 uppercase tracking-wider rounded-xl transition cursor-pointer select-none"
                        >
                          Download PDF
                        </a>
                      </div>
                    </div>

                    <div className="w-full max-w-3xl bg-white rounded-2xl shadow-lg overflow-hidden border border-slate-200">
                      {activeClient.contractFileType?.includes('pdf') || loadedContractFile?.startsWith('data:application/pdf') ? (
                        <iframe
                          src={contractBlobUrl || loadedContractFile || undefined}
                          title="Contract Document"
                          className="w-full h-[75vh] border-0"
                        />
                      ) : activeClient.contractFileType?.includes('image') || loadedContractFile?.startsWith('data:image/') ? (
                        <div className="p-4 bg-slate-50 flex justify-center overflow-auto max-h-[75vh]">
                          <img
                            src={contractBlobUrl || loadedContractFile || undefined}
                            alt="Contract Document"
                            className="max-w-full h-auto object-contain"
                            referrerPolicy="no-referrer"
                          />
                        </div>
                      ) : (
                        <div className="p-8 bg-slate-50 text-slate-800 font-mono text-xs whitespace-pre-wrap leading-relaxed max-h-[75vh] overflow-y-auto w-full">
                          <div className="flex items-center gap-2 mb-4 p-3 bg-indigo-50 border border-indigo-100 rounded-xl text-indigo-950">
                            <FileText className="w-4 h-4 shrink-0 text-indigo-600" />
                            <div>
                              <p className="font-bold text-[11px] uppercase tracking-wider">{activeClient.contractFileName || 'Document'}</p>
                              <p className="text-[10px] text-slate-500 font-sans mt-0.5">This file type is not natively embeddable in the browser. Please use the "Download Original" button to view it.</p>
                            </div>
                          </div>
                          <p className="text-slate-500 italic">The uploaded document has been securely stored on the compliance ledger. Use the "Download Original" button in the top bar to inspect files locally.</p>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  /* AI Smart Summary Tab */
                  <div className="w-full max-w-3xl bg-white border border-slate-200 rounded-2xl p-6 md:p-8 shadow-sm text-left text-slate-800 print:border-none print:shadow-none animate-fade-in">
                    <div className="flex items-center justify-between pb-4 border-b border-slate-200 mb-6 gap-4">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
                          <Sparkles className="w-5 h-5" />
                        </div>
                        <div>
                          <h4 className="text-xs font-black uppercase tracking-wider text-slate-900 font-sans">AI-Extracted Compliance SLA Terms</h4>
                          <p className="text-[9px] text-slate-500 font-mono uppercase tracking-widest leading-none mt-1">Legally binding covenant analysis</p>
                        </div>
                      </div>
                      <div className="shrink-0 bg-transparent">
                        <WingiLogo size="sm" showTagline={false} />
                      </div>
                    </div>
                    
                    <div className="space-y-4 font-sans text-xs leading-relaxed max-h-[60vh] overflow-y-auto pr-2">
                      <p className="whitespace-pre-wrap text-slate-600 font-medium font-sans">
                        {activeClient.contractTerms}
                      </p>
                    </div>

                    <div className="mt-6 pt-4 border-t border-slate-200 flex justify-end no-print">
                      <button
                        type="button"
                        onClick={() => setModalTab('preview')}
                        className="px-4 py-2 bg-slate-100 hover:bg-slate-200 border border-slate-200 text-[10px] font-bold text-slate-700 uppercase tracking-wider rounded-xl transition cursor-pointer select-none font-mono"
                      >
                        Back to Live Preview
                      </button>
                    </div>
                  </div>
                )
              ) : (
                <div className="w-full max-w-xl mx-auto p-8 bg-slate-900 border border-slate-800 rounded-3xl text-center space-y-4 text-slate-300">
                  <div className="w-12 h-12 rounded-full bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400 mx-auto">
                    <FileText className="w-6 h-6" />
                  </div>
                  <h3 className="text-sm font-black uppercase tracking-wider text-slate-100">No Contract Document Attached</h3>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    This account does not have an uploaded contract document. Only contract files uploaded during registration or editing will be displayed here.
                  </p>
                </div>
              )}
            </div>

            {/* Modal Bottom Close Bar (no-print) */}
            <div className="p-4 bg-slate-950 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3 no-print shrink-0">
              <span className="text-xs text-slate-400">
                {language === 'ar' ? 'انتهيت من مراجعة العقد؟' : 'Finished reviewing contract?'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDocShareConfig({
                      isOpen: true,
                      title: activeClient.contractFileName || (language === 'ar' ? 'عقد اتفاقية مستوى الخدمة SLA' : 'SLA Maintenance Contract'),
                      documentType: 'contract',
                      clientName: activeClient.name,
                      refCode: `SLA-${activeClient.id?.substring(0, 6).toUpperCase()}`,
                      shareUrl: contractBlobUrl || loadedContractFile || window.location.href
                    });
                  }}
                  className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition cursor-pointer flex items-center gap-2 shadow-md active:scale-95"
                >
                  <Share2 className="w-4 h-4" />
                  <span>{language === 'ar' ? 'مشاركة العقد' : 'Share Contract'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowPdfModal(false)}
                  className="px-5 py-2.5 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer flex items-center gap-2 shadow-lg active:scale-95"
                >
                  <XCircle className="w-4 h-4" />
                  <span>{language === 'ar' ? '✕ إغلاق المستند والرجوع' : '✕ Close Document & Return'}</span>
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* Employee Staff PIN Gate Modal */}
      {showStaffPinGateModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 no-print animate-fade-in">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-md w-full p-6 sm:p-8 space-y-6 shadow-2xl relative">
            <button
              type="button"
              onClick={() => setShowStaffPinGateModal(false)}
              className="absolute top-4 right-4 p-2 text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-xl bg-slate-100 dark:bg-slate-800 cursor-pointer transition"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div className="w-10 h-10 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center font-bold">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-amber-600 dark:text-amber-400 font-mono bg-amber-50 dark:bg-amber-950/60 px-2.5 py-0.5 rounded-full border border-amber-200 dark:border-amber-900/40">
                  {language === 'ar' ? 'الوصول محمي للموظفين' : 'Staff Restricted Access'}
                </span>
                <h3 className="text-lg font-black text-slate-900 dark:text-white mt-1">
                  {language === 'ar' ? 'التحقق من رمز الموظف' : 'Employee Staff Verification'}
                </h3>
              </div>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 font-medium">
              {language === 'ar'
                ? 'تعديل بيانات العملاء وسجلات العقد متاح حصراً لموظفي وينجي المعتمدين. يرجى إدخال رمز أمان الموظف للمتابعة.'
                : 'Editing master client records and contracts is restricted exclusively to authorized Wingi staff. Please enter your employee PIN to continue.'}
            </p>

            <form onSubmit={handleVerifyStaffPin} className="space-y-4">
              <div className="space-y-1">
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                  {language === 'ar' ? 'رمز أمان الموظف (PIN)' : 'Employee Staff Security PIN'}
                </label>
                <input
                  type="password"
                  maxLength={6}
                  autoFocus
                  required
                  value={staffPinInput}
                  onChange={(e) => setStaffPinInput(e.target.value)}
                  placeholder="••••"
                  className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-center text-lg font-mono font-black focus:border-amber-500 focus:outline-none transition text-slate-900 dark:text-white tracking-widest"
                />
              </div>

              {staffPinError && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-xs text-rose-500 font-bold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{staffPinError}</span>
                </div>
              )}

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowStaffPinGateModal(false)}
                  className="px-4 py-2.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 transition cursor-pointer"
                >
                  {language === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs uppercase tracking-wider rounded-xl transition cursor-pointer flex items-center gap-2 shadow-md active:scale-95"
                >
                  <Check className="w-4 h-4 text-slate-950" />
                  <span>{language === 'ar' ? 'تأكيد الدعم والتحقق' : 'Verify Staff Access'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Employee Edit Client Details Modal */}
      {showEmployeeEditClientModal && activeClient && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 no-print animate-fade-in">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-2xl w-full p-6 sm:p-8 space-y-6 shadow-2xl relative max-h-[90vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setShowEmployeeEditClientModal(false)}
              className="absolute top-4 right-4 p-2 text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-xl bg-slate-100 dark:bg-slate-800 cursor-pointer transition"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div className="w-10 h-10 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center font-bold">
                <Edit3 className="w-5 h-5" />
              </div>
              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-amber-600 dark:text-amber-400 font-mono bg-amber-50 dark:bg-amber-950/60 px-2.5 py-0.5 rounded-full border border-amber-200 dark:border-amber-900/40">
                  {language === 'ar' ? 'لوحة تحكم الموظفين' : 'Employee Management Control'}
                </span>
                <h3 className="text-lg font-black text-slate-900 dark:text-white mt-1">
                  {language === 'ar' ? 'تعديل بيانات العميل والسجل' : 'Edit Client Master Details'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                  Site ID: {activeClient.id}
                </p>
              </div>
            </div>

            <form onSubmit={handleSaveEmpClientDetails} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Establishment Name EN */}
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    {language === 'ar' ? 'اسم المنشأة (English)' : 'Establishment Name (EN)'}
                  </label>
                  <input
                    type="text"
                    required
                    value={empEditName}
                    onChange={(e) => setEmpEditName(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold focus:border-amber-500 focus:outline-none transition text-slate-900 dark:text-white"
                  />
                </div>

                {/* Establishment Name AR */}
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    {language === 'ar' ? 'اسم المنشأة (بالعربية)' : 'Establishment Name (Arabic)'}
                  </label>
                  <input
                    type="text"
                    value={empEditNameAr}
                    onChange={(e) => setEmpEditNameAr(e.target.value)}
                    dir="rtl"
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold focus:border-amber-500 focus:outline-none transition text-slate-900 dark:text-white"
                  />
                </div>

                {/* Trade License */}
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    {language === 'ar' ? 'رقم الرخصة التجارية' : 'Trade License No.'}
                  </label>
                  <input
                    type="text"
                    value={empEditTradeLicense}
                    onChange={(e) => setEmpEditTradeLicense(e.target.value)}
                    placeholder="CN-2026-XXXX"
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold focus:border-amber-500 focus:outline-none transition text-slate-900 dark:text-white"
                  />
                </div>

                {/* Phone Number */}
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    {language === 'ar' ? 'رقم الهاتف' : 'Contact Phone Number'}
                  </label>
                  <input
                    type="tel"
                    required
                    value={empEditPhone}
                    onChange={(e) => setEmpEditPhone(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold focus:border-amber-500 focus:outline-none transition text-slate-900 dark:text-white"
                  />
                </div>

                {/* Phone Contact Role / Title */}
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    {language === 'ar' ? 'صفة جهة الاتصال' : 'Contact Person Role'}
                  </label>
                  <input
                    type="text"
                    value={empEditPhoneTitle}
                    onChange={(e) => setEmpEditPhoneTitle(e.target.value)}
                    placeholder="Manager / Owner"
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold focus:border-amber-500 focus:outline-none transition text-slate-900 dark:text-white"
                  />
                </div>

                {/* Email Address */}
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    {language === 'ar' ? 'البريد الإلكتروني' : 'Email Address'}
                  </label>
                  <input
                    type="email"
                    value={empEditEmail}
                    onChange={(e) => setEmpEditEmail(e.target.value)}
                    placeholder="client@restaurant.ae"
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold focus:border-amber-500 focus:outline-none transition text-slate-900 dark:text-white"
                  />
                </div>

                {/* Location Address */}
                <div className="space-y-1 sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    {language === 'ar' ? 'العنوان والموقع' : 'Physical Location / Address'}
                  </label>
                  <input
                    type="text"
                    required
                    value={empEditLocation}
                    onChange={(e) => setEmpEditLocation(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold focus:border-amber-500 focus:outline-none transition text-slate-900 dark:text-white"
                  />
                </div>

                {/* Grease Trap Capacity */}
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    {language === 'ar' ? 'سعة مصيدة الدهون (جالون)' : 'Trap Capacity (Gallons)'}
                  </label>
                  <input
                    type="number"
                    value={empEditTrapCapacity}
                    onChange={(e) => setEmpEditTrapCapacity(e.target.value)}
                    placeholder="500"
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold focus:border-amber-500 focus:outline-none transition text-slate-900 dark:text-white"
                  />
                </div>

                {/* Number of Grease Traps */}
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    {language === 'ar' ? 'عدد مصائد الدهون' : 'Number of Grease Traps'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={empEditNumberOfTraps}
                    onChange={(e) => setEmpEditNumberOfTraps(e.target.value)}
                    placeholder="1"
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold focus:border-amber-500 focus:outline-none transition text-slate-900 dark:text-white"
                  />
                </div>

                {/* Price Per Clean */}
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    {language === 'ar' ? 'سعر الخدمة (درهم)' : 'Service Price (AED)'}
                  </label>
                  <input
                    type="number"
                    value={empEditPricePerClean}
                    onChange={(e) => setEmpEditPricePerClean(e.target.value)}
                    placeholder="350"
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold focus:border-amber-500 focus:outline-none transition text-slate-900 dark:text-white"
                  />
                </div>

                {/* Service Frequency */}
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    {language === 'ar' ? 'دورية الخدمة (بالأيام)' : 'Service Frequency (Days)'}
                  </label>
                  <select
                    value={empEditFrequency}
                    onChange={(e) => setEmpEditFrequency(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold focus:border-amber-500 focus:outline-none transition text-slate-900 dark:text-white"
                  >
                    <option value="7">Every 7 Days (Weekly)</option>
                    <option value="14">Every 14 Days (Bi-Weekly)</option>
                    <option value="30">Every 30 Days (Monthly)</option>
                    <option value="60">Every 60 Days (Bi-Monthly)</option>
                    <option value="90">Every 90 Days (Quarterly)</option>
                  </select>
                </div>

                {/* Passcode PIN */}
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    {language === 'ar' ? 'رمز البوابة (4 أرقام)' : 'Portal Passcode PIN (4 digits)'}
                  </label>
                  <input
                    type="text"
                    maxLength={4}
                    required
                    value={empEditPasscode}
                    onChange={(e) => setEmpEditPasscode(e.target.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase())}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-black focus:border-amber-500 focus:outline-none transition text-slate-900 dark:text-white"
                  />
                </div>

                {/* Contract Start Date */}
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    {language === 'ar' ? 'تاريخ بداية العقد' : 'Contract Start Date'}
                  </label>
                  <input
                    type="date"
                    value={empEditStartDate}
                    onChange={(e) => setEmpEditStartDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold focus:border-amber-500 focus:outline-none transition text-slate-900 dark:text-white"
                  />
                </div>

                {/* Contract End Date */}
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    {language === 'ar' ? 'تاريخ نهاية العقد' : 'Contract End Date'}
                  </label>
                  <input
                    type="date"
                    value={empEditEndDate}
                    onChange={(e) => setEmpEditEndDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold focus:border-amber-500 focus:outline-none transition text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {/* Status / Feedback messages */}
              {empClientError && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-xs text-rose-500 font-bold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{empClientError}</span>
                </div>
              )}

              {empClientSuccess && (
                <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-xs text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-2 animate-fade-in">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{empClientSuccess}</span>
                </div>
              )}

              {/* Action buttons */}
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowEmployeeEditClientModal(false)}
                  className="px-5 py-2.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 transition cursor-pointer"
                >
                  {language === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
                <SaveActionButton
                  type="submit"
                  isLoading={isSavingEmpClient}
                  hasError={Boolean(empClientError)}
                  isAr={language === 'ar'}
                  savingText={language === 'ar' ? 'جاري الحفظ...' : 'Saving Changes...'}
                  savedText={language === 'ar' ? 'تم الحفظ' : 'Saved'}
                  className="px-6 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs uppercase tracking-wider rounded-xl transition cursor-pointer flex items-center gap-2 shadow-md active:scale-95"
                >
                  <Check className="w-4 h-4 text-slate-950" />
                  <span>{language === 'ar' ? 'حفظ التغييرات في قاعدة البيانات' : 'Save Changes'}</span>
                </SaveActionButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quiet Footer Branding */}
      <footer className={`py-4 text-center z-10 text-[11px] text-slate-400 dark:text-slate-500 no-print ${activeClient && !isFranchiseOverviewMode && !requiresContractSignature ? 'pb-[calc(6rem+env(safe-area-inset-bottom))]' : 'pb-[calc(1.25rem+env(safe-area-inset-bottom))]'}`}>
        <div className="max-w-5xl mx-auto px-4 flex flex-col sm:flex-row justify-between items-center gap-1.5">
          <span>© 2026 Wingi Environmental Services</span>
          <div className="flex items-center gap-2 font-medium">
            <span className="tabular-nums">+971 54 305 6752</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{APP_VERSION}</span>
          </div>
        </div>
      </footer>

      {/* High-Resolution Photo Inspection Gallery Modal */}
      <PhotoInspectionGallery
        isOpen={galleryOpen}
        onClose={() => setGalleryOpen(false)}
        photos={galleryPhotos}
        initialIndex={galleryInitialIndex}
        language={language}
      />

      {/* Instant QR Verification & Municipal Compliance Modal */}
      {activeClient && (() => {
        const qrTargetClient = qrClientOverride || activeClient;
        const qrTargetLogs = qrClientOverride
          ? effectiveServiceLogs
              .filter((l) => {
                if (!isSavedAndLoggedVisit(l)) return false;
                const lCid = (l.clientId || '').trim().toUpperCase();
                const tCid = (qrTargetClient.id || '').trim().toUpperCase();
                if (lCid && tCid) return lCid === tCid;
                const lName = (l.clientName || '').trim().toLowerCase();
                return Boolean(lName && (lName === (qrTargetClient.branchName || '').trim().toLowerCase() || lName === (qrTargetClient.name || '').trim().toLowerCase()));
              })
              .sort(compareServiceLogsByDateDesc)
          : sortedLogs;
        const qrLatestLog = qrTargetLogs[0] || null;
        return (
        <InstantQrVerificationModal
          isOpen={showInstantQrModal && !requiresContractSignature}
          onClose={() => {
            setShowInstantQrModal(false);
            setQrClientOverride(null);
          }}
          client={qrTargetClient}
          latestLog={qrLatestLog}
          allLogs={qrTargetLogs}
          language={language}
          onViewCertificate={(log) => {
            if (qrClientOverride) setCertificateClientOverride(qrClientOverride);
            setSelectedCertificateLog(log);
          }}
        />
        );
      })()}

      {/* Lightbox Image Zoom Modal Fallback */}
      {lightboxImage && (
        <div 
          className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4 select-none no-print"
          onClick={() => setLightboxImage(null)}
        >
          <div className="relative max-w-4xl max-h-[85vh] flex flex-col items-center">
            <button
              onClick={() => setLightboxImage(null)}
              className="absolute -top-12 right-0 p-2 bg-slate-900/80 hover:bg-slate-800 border border-slate-800 text-white rounded-full transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            <img 
              src={lightboxImage} 
              alt="Zoomed document proof" 
              className="max-w-full max-h-[75vh] object-contain rounded-2xl shadow-2xl border border-slate-800"
              referrerPolicy="no-referrer"
              onClick={(e) => e.stopPropagation()} // Prevent closing when clicking the image itself
            />
            <div className="mt-4 flex gap-3">
              <a 
                href={lightboxImage} 
                target="_blank" 
                rel="noreferrer"
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-bold uppercase tracking-wider rounded-xl transition flex items-center gap-1.5"
                onClick={(e) => e.stopPropagation()}
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open In New Tab
              </a>
              <button
                onClick={() => setLightboxImage(null)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-800 border border-slate-700 text-slate-300 text-[10px] font-bold uppercase tracking-wider rounded-xl transition"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Interactive App Onboarding Tour for Clients */}
      <AppTourModal
        isOpen={isClientTourOpen && !requiresContractSignature}
        onClose={() => {
          setIsClientTourOpen(false);
          setIsClientTourForceReplay(false);
        }}
        role="client"
        language={language}
        isForceReplay={isClientTourForceReplay}
      />

      {/* Document Share Modal */}
      {docShareConfig && (
        <DocumentShareModal
          isOpen={docShareConfig.isOpen}
          onClose={() => setDocShareConfig(null)}
          title={docShareConfig.title}
          documentType={docShareConfig.documentType}
          clientName={docShareConfig.clientName || activeClient?.name}
          refCode={docShareConfig.refCode}
          shareUrl={docShareConfig.shareUrl}
          language={language}
          elementId={docShareConfig.documentType === 'contract' ? 'printable-sla-contract-sheet' : 'certificate-print-area'}
        />
      )}
      {/* Client Device Push Notifications Modal */}
      <DevicePushModal
        isOpen={isClientPushModalOpen}
        onClose={() => {
          setIsClientPushModalOpen(false);
          checkDevicePushSubscription().then((sub) => setIsSubscribed(!!sub)).catch(() => {});
        }}
        language={language}
        userRole="client"
        clientId={activeClient?.id}
        clientName={activeClient?.name}
        userId={activeClient?.id}
      />

      {/* Floating Page Up / Down Navigation Arrow */}
      <FloatingScrollButton
        disabled={
          activeTab === 'home' ||
          activeTab === 'messages' ||
          activeTab === 'ai_assistant' ||
          Boolean(selectedCertificateLog) ||
          requiresContractSignature ||
          showPdfModal ||
          showServiceMenuModal ||
          showInstantQrModal
        }
      />
    </div>
  );
}
