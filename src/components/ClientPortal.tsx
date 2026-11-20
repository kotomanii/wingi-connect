import React, { useState, useEffect, useRef } from 'react';
import { db, handleFirestoreError, OperationType, collection, doc, getDoc, updateDoc, onSnapshot, query, where, setDoc, getDocs, limit, orderBy } from '../firebase';
import { Client, CleaningFrequency, ServiceLog, BillingRecord, ServiceRequest, ServiceRequestPriority, ClientFeedback, ClientReport } from '../types';
import PhotoInspectionGallery, { InspectionPhotoItem } from './PhotoInspectionGallery';
import ClientPortalSkeleton from './ClientPortalSkeleton';
import ServiceMenuExporter from './ServiceMenuExporter';
import { FranchiseOverviewDashboard } from './FranchiseOverviewDashboard';
import TrustedClientsBanner from './TrustedClientsBanner';
import ClientBalanceBar from './ClientBalanceBar';
import {
  getFastClientLogs,
  saveFastClientLogs,
  getSyncMemoryLogs,
  getFastClient,
  saveFastClient,
  getFastBillingRecords,
  saveFastBillingRecords,
} from '../utils/portalFastStorage';
import { calculateClientBalance, shouldSkipMonthlyInvoiceForClient } from '../utils/clientBalanceUtils';
import { getClientTrapCount, resolveMediaTrapInfo, getTrapShortBadge } from '../utils/trapUtils';
import { formatDateTimeDDMMYYYY } from '../utils/dateFormat';
import { showAppToast } from '../utils/appToast';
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
  Share2
} from 'lucide-react';
import WingiLogo from './WingiLogo';
import FloatingScrollButton from './FloatingScrollButton';
import ClientNotificationBell from './ClientNotificationBell';
import { downloadElementAsPdf, sendWhatsAppWithPdf } from '../utils/pdfGenerator';
import SignaturePad from './SignaturePad';
import { useLanguage } from '../utils/LanguageContext';
import DocumentShareModal from './DocumentShareModal';
import GoogleMiniMap from './GoogleMiniMap';
import InstantQrVerificationModal from './InstantQrVerificationModal';
import { recordClientActivity, updateClientPresenceSession, recordClientLogoutSession, recordPortalLoginAttempt } from '../utils/itAuditLogger';
import { generatePortalToken, getPortalAccessKey, generateSecurePortalUrl, verifyClientAccessCandidate, verifyClientCredentials, matchClientIdentifier, matchClientPasscode, hashClientAuth } from '../utils/portalAuth';
import AppTourModal, { isDeviceTourRemembered } from './AppTourModal';
import ClientChatAndAnnouncements, { ClientFloatingChatBubble } from './ClientChatAndAnnouncements';
import { isPushSupported, subscribeDeviceToPush } from '../utils/pushNotifications';

// Safe date-only local parsing helper to prevent negative offset timezone shift bugs
const parseLocalDate = (dateStr: string | null | undefined): Date => {
  if (!dateStr) return new Date();
  const parts = dateStr.split('T')[0].split('-');
  if (parts.length === 3) {
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    const d = parseInt(parts[2], 10);
    if (!isNaN(y) && !isNaN(m) && !isNaN(d)) {
      return new Date(y, m - 1, d);
    }
  }
  return new Date(dateStr);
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
        certificateHeader: 'MUNICIPAL CLEANING COMPLIANCE CERTIFICATE',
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
        certificateHeader: 'شهادة امتثال أعمال التنظيف والتعقيم الرسمية',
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

  const effectiveClients = React.useMemo(() => {
    const map = new Map<string, Client>();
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
  }, [clients, isolatedBranches, activeClient]);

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
  const [isFranchiseBranchChosen, setIsFranchiseBranchChosen] = useState<boolean>(true);
  const [branchSearchTerm, setBranchSearchTerm] = useState<string>('');
  const [searchError, setSearchError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'home' | 'overview' | 'schedules' | 'certificates' | 'services' | 'billing' | 'account' | 'request' | 'feedback' | 'report' | 'ai_assistant' | 'messages'>('home');
  const [rememberMe, setRememberMe] = useState<boolean>(() => {
    return localStorage.getItem('wingi_portal_remember_me') !== 'false';
  });
  const [magicLinkNotice, setMagicLinkNotice] = useState<string | null>(null);
  const [copyMagicLinkSuccess, setCopyMagicLinkSuccess] = useState<boolean>(false);
  const [isClientTourOpen, setIsClientTourOpen] = useState<boolean>(false);
  const [isClientTourForceReplay, setIsClientTourForceReplay] = useState<boolean>(false);

  // Auto-enroll client device for background push notifications upon portal session
  useEffect(() => {
    if (activeClient && activeClient.id && isPushSupported()) {
      subscribeDeviceToPush({
        role: 'client',
        clientId: activeClient.id,
        clientName: activeClient.name,
        userId: activeClient.id
      }).catch(err => console.warn('[Client Portal Push] Auto-subscribe error:', err));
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

  // Live matching facility lookup as the user types phone, name (EN/AR), or ID
  const matchingLoginCandidates = React.useMemo(() => {
    const raw = clientIdentifierInput.trim();
    if (!raw || raw.length < 3 || selectedLoginCandidate) return [];
    const digits = raw.replace(/\D/g, '');
    if (/^\d+$/.test(raw) && digits.length < 4) return [];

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
    return pool.filter((c) => matchClientIdentifier(raw, c)).slice(0, 4);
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
        const branchQuery = activeClient.franchiseId
          ? query(collection(db, 'clients'), where('franchiseId', '==', activeClient.franchiseId), limit(50))
          : query(collection(db, 'clients'), where('franchiseName', '==', activeClient.franchiseName), limit(50));

        const unsubBranches = onSnapshot(branchQuery, (snap) => {
          if (isCancelled) return;
          const list: Client[] = [];
          snap.forEach((d) => {
            const c = { id: d.id, ...(d.data() as Omit<Client, 'id'>) } as Client;
            list.push(c);
            saveFastClient(c);
          });
          if (list.length > 0) setIsolatedBranches(list);
        });
        unsubs.push(unsubBranches);
      } catch (e) {
        console.warn('Franchise branch scoped listener error:', e);
      }
    } else {
      setIsolatedBranches([]);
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

    const targetIds = Array.from(
      new Set([
        cid,
        ...isolatedBranches.map((b) => b.id).filter(Boolean),
        ...(clients || [])
          .filter((c) => activeClient.isFranchise && activeClient.franchiseId && c.franchiseId === activeClient.franchiseId)
          .map((c) => c.id),
      ].filter(Boolean))
    ) as string[];

    const chunks: string[][] = [];
    for (let i = 0; i < targetIds.length; i += 10) {
      chunks.push(targetIds.slice(i, i + 10));
    }

    const chunkMaps = new Map<number, BillingRecord[]>();
    const unsubs: (() => void)[] = [];

    const flushChunks = () => {
      if (isCancelled) return;
      const merged = new Map<string, BillingRecord>();
      chunkMaps.forEach((arr) => arr.forEach((b) => { if (b.id) merged.set(b.id, b); }));
      const list = Array.from(merged.values());
      setIsolatedBillingRecords(list);
      saveFastBillingRecords(cid, list.filter((b) => b.clientId === cid));
    };

    chunks.forEach((idChunk, idx) => {
      try {
        const q = query(collection(db, 'billing_records'), where('clientId', 'in', idChunk), limit(200));
        const unsub = onSnapshot(q, (snap) => {
          const rows: BillingRecord[] = [];
          snap.forEach((d) => rows.push({ id: d.id, ...(d.data() as Omit<BillingRecord, 'id'>) }));
          chunkMaps.set(idx, rows);
          flushChunks();
        }, (err) => {
          console.warn('Scoped billing_records listener warning:', err);
        });
        unsubs.push(unsub);
      } catch (e) {
        console.warn('Scoped billing query setup error:', e);
      }
    });

    return () => {
      isCancelled = true;
      unsubs.forEach((u) => u());
    };
  }, [activeClient?.id, activeClient?.isFranchise, activeClient?.franchiseId, isolatedBranches.length]);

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
        const rawNum = activeCid.toUpperCase().replace(/^CL[-_\s]*/i, '').replace(/[-_\s]/g, '');
        const possibleIds = Array.from(new Set([
          activeCid,
          activeCid.toUpperCase(),
          activeCid.toLowerCase(),
          activeCid.replace(/[-_\s]/g, ''),
          rawNum,
          `CL_${rawNum}`,
          `CL-${rawNum}`,
          `CL${rawNum}`
        ].filter(Boolean))).slice(0, 10) as string[];

        const logsCol = collection(db, 'service_logs');
        const queries: Promise<any>[] = [
          getDocs(query(logsCol, where('clientId', 'in', possibleIds)))
        ];

        const targetName = (activeClient.branchName || activeClient.name || '').trim();
        if (targetName) {
          queries.push(getDocs(query(logsCol, where('clientName', '==', targetName))));
        }

        const snapshots = await Promise.allSettled(queries);
        const fetchedMap = new Map<string, ServiceLog>();

        snapshots.forEach(res => {
          if (res.status === 'fulfilled' && res.value) {
            res.value.forEach((docSnap: any) => {
              const data = docSnap.data() as Record<string, any>;
              const item = { id: docSnap.id, ...data } as ServiceLog;
              fetchedMap.set(docSnap.id, item);
            });
          }
        });

        const fetchedLogs = Array.from(fetchedMap.values());
        if (fetchedLogs.length > 0) {
          setRealtimePortalLogs(prev => {
            const map = new Map<string, ServiceLog>();
            (prev || []).forEach(l => { if (l.id) map.set(l.id, l); });
            fetchedLogs.forEach(l => { if (l.id) map.set(l.id, l); });
            return Array.from(map.values());
          });
          // Save to IndexedDB and memory hot-cache (no 5MB quota errors)
          saveFastClientLogs(activeCid, fetchedLogs);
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
      <RefreshCw className={`w-3.5 h-3.5 transition-transform duration-700 ${isRefreshingCloud ? 'animate-spin text-amber-300' : 'group-hover:rotate-180'}`} />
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

      setEmpClientSuccess(language === 'ar' ? 'تم تحديث بيانات العميل بنجاح في النظام' : 'Client details updated successfully in database!');
      setTimeout(() => {
        setShowEmployeeEditClientModal(false);
      }, 1200);
    } catch (err: any) {
      console.error('Error updating client details:', err);
      setEmpClientError(err.message || 'Failed to update client details.');
    } finally {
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

  // Certificate modal state
  const [selectedCertificateLog, setSelectedCertificateLog] = useState<ServiceLog | null>(null);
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

  const openPhotoGallery = (log?: ServiceLog | null, clickedUrl?: string, customTitle?: string) => {
    const items: InspectionPhotoItem[] = [];
    if (log) {
      const beforeList = Array.from(new Set([
        log.beforePicture,
        ...(log.beforeMedia || [])
      ].filter(Boolean))) as string[];

      const afterList = Array.from(new Set([
        log.afterPicture,
        ...(log.afterMedia || [])
      ].filter(Boolean))) as string[];

      beforeList.forEach((url, i) => {
        const trapInfo = resolveMediaTrapInfo(log, 'before', url, i);
        items.push({
          url,
          type: 'before',
          title: customTitle || `${language === 'ar' ? 'صورة قبل التنظيف' : 'Before Cleaning Proof'} #${i + 1}`,
          timestamp: log.signedAt || log.originalDate ? `${log.originalDate} ${log.timeIn || '10:00'}` : undefined,
          gps: '📍 24.1302° N, 55.8023° E • Al Ain, UAE',
          logId: log.id,
          clientName: activeClient?.name,
          locationName: activeClient?.location,
          trapNumber: trapInfo.trapNumber,
          trapLabel: trapInfo.trapLabel
        });
      });

      afterList.forEach((url, i) => {
        const trapInfo = resolveMediaTrapInfo(log, 'after', url, i);
        items.push({
          url,
          type: 'after',
          title: customTitle || `${language === 'ar' ? 'صورة بعد التنظيف' : 'After Cleaning Proof'} #${i + 1}`,
          timestamp: log.signedAt || log.originalDate ? `${log.originalDate} ${log.timeOut || '11:00'}` : undefined,
          gps: '📍 24.1302° N, 55.8023° E • Al Ain, UAE',
          logId: log.id,
          clientName: activeClient?.name,
          locationName: activeClient?.location,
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
        clientName: activeClient?.name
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

  // Franchise features states
  const [showAllBranchesLogs, setShowAllBranchesLogs] = useState(false);
  const [showAllBranchesBills, setShowAllBranchesBills] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window) {
      setPushSupported(true);
      if (typeof Notification !== 'undefined') {
        try {
          setPushPermission(Notification.permission);
        } catch (e) {
          console.warn('Notification permission read prevented:', e);
        }
      }
      
      navigator.serviceWorker.ready.then(async (registration) => {
        const sub = await registration.pushManager.getSubscription();
        setIsSubscribed(!!sub);
      }).catch(err => console.log('SW registration or push manager query failed:', err));
    }
  }, [activeClient]);

  const urlBase64ToUint8Array = (base64String: string) => {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/\-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  };

  const handleSubscribePush = async () => {
    if (!activeClient || !activeClient.id) return;
    setIsSubscribing(true);
    setPushFeedback(null);

    try {
      let permission = 'default';
      try {
        permission = await Notification.requestPermission();
        setPushPermission(permission as 'default' | 'granted' | 'denied');
      } catch (permissionErr) {
        console.warn('Notification permission request was blocked/ignored by environment:', permissionErr);
      }

      if (permission !== 'granted') {
        // Fallback to simulated subscription if permission is not granted or if blocked in sandbox
        console.log('Push permission not granted/blocked in sandbox, establishing simulated notification channel...');
        const mockEndpoint = `https://fcm.googleapis.com/fcm/send/simulated_${activeClient.id}_${Math.random().toString(36).substring(2, 10)}`;
        const subId = btoa(mockEndpoint).replace(/[^a-zA-Z0-9]/g, "").substring(0, 50);
        
        const mockSubscription = {
          endpoint: mockEndpoint,
          keys: {
            p256dh: "MOCK_KEY_p256dh_" + Math.random().toString(36).substring(2, 15),
            auth: "MOCK_AUTH_" + Math.random().toString(36).substring(2, 15)
          }
        };

        try {
          await setDoc(doc(db, 'push_subscriptions', `${activeClient.id}_${subId}`), {
            clientId: activeClient.id,
            clientName: activeClient.name,
            subscription: mockSubscription,
            isSimulated: true,
            createdAt: new Date().toISOString()
          });
        } catch (firestoreErr) {
          handleFirestoreError(firestoreErr, OperationType.WRITE, `push_subscriptions/${activeClient.id}_${subId}`);
        }

        setIsSubscribed(true);
        setPushFeedback({
          type: 'success',
          message: 'Notification permission restricted by sandbox/browser. Established a high-fidelity Simulated Background Delivery channel instead!'
        });
        return;
      }

      // Standard real Web-Push flow
      let publicKey = '';
      try {
        const response = await fetch('/api/vapid-public-key');
        const data = await response.json();
        publicKey = data.publicKey;
      } catch (fetchErr) {
        console.warn('VAPID public key fetch failed, falling back to simulated push:', fetchErr);
      }

      if (!publicKey) {
        // Fallback to simulated if API route is not available
        const mockEndpoint = `https://fcm.googleapis.com/fcm/send/simulated_${activeClient.id}_${Math.random().toString(36).substring(2, 10)}`;
        const subId = btoa(mockEndpoint).replace(/[^a-zA-Z0-9]/g, "").substring(0, 50);
        const mockSubscription = {
          endpoint: mockEndpoint,
          keys: {
            p256dh: "MOCK_KEY_p256dh_" + Math.random().toString(36).substring(2, 15),
            auth: "MOCK_AUTH_" + Math.random().toString(36).substring(2, 15)
          }
        };
        try {
          await setDoc(doc(db, 'push_subscriptions', `${activeClient.id}_${subId}`), {
            clientId: activeClient.id,
            clientName: activeClient.name,
            subscription: mockSubscription,
            isSimulated: true,
            createdAt: new Date().toISOString()
          });
        } catch (firestoreErr) {
          handleFirestoreError(firestoreErr, OperationType.WRITE, `push_subscriptions/${activeClient.id}_${subId}`);
        }
        setIsSubscribed(true);
        setPushFeedback({
          type: 'success',
          message: 'VAPID public key not configured on host. Activated a Simulated Background Delivery channel!'
        });
        return;
      }

      const registration = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;

      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey)
      });

      const endpoint = subscription.endpoint;
      const subId = btoa(endpoint).replace(/[^a-zA-Z0-9]/g, "").substring(0, 50);
      
      try {
        await setDoc(doc(db, 'push_subscriptions', `${activeClient.id}_${subId}`), {
          clientId: activeClient.id,
          clientName: activeClient.name,
          subscription: JSON.parse(JSON.stringify(subscription)),
          createdAt: new Date().toISOString()
        });
      } catch (firestoreErr) {
        handleFirestoreError(firestoreErr, OperationType.WRITE, `push_subscriptions/${activeClient.id}_${subId}`);
      }

      setIsSubscribed(true);
      setPushFeedback({ type: 'success', message: 'Background notifications configured successfully for this device!' });
    } catch (err: any) {
      console.warn('Real Web-Push subscription failed, using simulated fallback:', err);
      // Fallback to simulated registration rather than crashing/throwing
      const mockEndpoint = `https://fcm.googleapis.com/fcm/send/simulated_${activeClient.id}_${Math.random().toString(36).substring(2, 10)}`;
      const subId = btoa(mockEndpoint).replace(/[^a-zA-Z0-9]/g, "").substring(0, 50);
      const mockSubscription = {
        endpoint: mockEndpoint,
        keys: {
          p256dh: "MOCK_KEY_p256dh_" + Math.random().toString(36).substring(2, 15),
          auth: "MOCK_AUTH_" + Math.random().toString(36).substring(2, 15)
        }
      };
      try {
        await setDoc(doc(db, 'push_subscriptions', `${activeClient.id}_${subId}`), {
          clientId: activeClient.id,
          clientName: activeClient.name,
          subscription: mockSubscription,
          isSimulated: true,
          createdAt: new Date().toISOString()
        });
        setIsSubscribed(true);
        setPushFeedback({
          type: 'success',
          message: 'Browser environment restricted standard Web-Push permissions. Activated a Simulated Background Delivery channel!'
        });
      } catch (firestoreErr) {
        console.error('Simulated fallback write also failed:', firestoreErr);
        setPushFeedback({ type: 'error', message: err.message || 'Verification failed.' });
      }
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

      let authResult = verifyClientCredentials(rawIdentifier, rawPasscode, clientListToSearch);
      let targetClient: Client | null = authResult.matchedClient || null;

      // Direct Firestore isolated lookup if client list in memory was empty or missing target
      if (!targetClient) {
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

          // Search Firestore by exact name / Arabic name before broader fallback
          if (!fetchedClient) {
            const [nameSnap, nameArSnap] = await Promise.all([
              getDocs(query(collection(db, 'clients'), where('name', '==', cleanId), limit(5))).catch(() => null),
              getDocs(query(collection(db, 'clients'), where('nameAr', '==', cleanId), limit(5))).catch(() => null),
            ]);
            nameSnap?.forEach(d => {
              if (!fetchedClient) fetchedClient = { id: d.id, ...(d.data() as Omit<Client, 'id'>) };
            });
            if (!fetchedClient) {
              nameArSnap?.forEach(d => {
                if (!fetchedClient) fetchedClient = { id: d.id, ...(d.data() as Omit<Client, 'id'>) };
              });
            }
          }

          // On-demand fallback query ONLY at login time if identifier is a partial name or non-exact phone format
          if (!fetchedClient && !authResult.errorReason) {
            const allSnap = await getDocs(query(collection(db, 'clients'), limit(500)));
            const allList: Client[] = [];
            allSnap.forEach((d) => allList.push({ id: d.id, ...(d.data() as Omit<Client, 'id'>) }));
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
        setActiveClient(targetClient);
        setActiveTab('home');
        setIsFranchiseBranchChosen(true);

        if (typeof window !== 'undefined') {
          sessionStorage.setItem('wingi_portal_auth_token', secureToken);
          sessionStorage.setItem('wingi_portal_verified_client_id', targetClient.id);
          if (rememberMe) {
            localStorage.setItem('wingi_portal_remember_client_id', targetClient.id);
            localStorage.setItem('wingi_portal_client_id', targetClient.id);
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

        setPortalAuthSuccess(language === 'ar' 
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

      if (franchiseParam) {
        setIsFranchiseOverviewMode(true);
        try {
          sessionStorage.setItem('wingi_portal_franchise_overview_mode', 'true');
        } catch (_) {}
      }

      // If a Direct Unique Link is being used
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

        // 1. Search in candidate list or fast IndexedDB cache by Client ID
        if (targetClientId) {
          matched = candidateList.find(c => (c.id || '').toUpperCase() === targetClientId.toUpperCase()) || null;
          if (!matched) {
            matched = await getFastClient(targetClientId).catch(() => null);
          }
        }

        // 2. Direct single-document Firestore query if not loaded yet (no full collection download)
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

        // 3. Match by token if targetClientId was not in URL
        if (!matched && tokenParam) {
          matched = candidateList.find(c => {
            const genToken = generatePortalToken(c).toUpperCase();
            return genToken === tokenParam.toUpperCase() || tokenParam.toUpperCase().includes(hashClientAuth(c.id, c.passcode));
          }) || null;
        }

        if (!isCancelled) {
          if (matched) {
            // Verify token match strictly against this client to prevent cross-account leaks
            const isTokenValid = !tokenParam || verifyClientAccessCandidate(tokenParam, matched).isValid;
            if (isTokenValid) {
              saveFastClient(matched);
              setActiveClient(matched);
              setIsFranchiseBranchChosen(true);
              const secureToken = generatePortalToken(matched);
              sessionStorage.setItem('wingi_portal_auth_token', secureToken);
              sessionStorage.setItem('wingi_portal_verified_client_id', matched.id);
              if (localStorage.getItem('wingi_portal_remember_me') !== 'false') {
                localStorage.setItem('wingi_portal_remember_client_id', matched.id);
                localStorage.setItem('wingi_portal_client_id', matched.id);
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
      setAccountSuccess(null);
      setAccountError(null);

      // Set default contact details for service requests
      setReqContactPerson(activeClient.phoneTitle || activeClient.name || '');
      setReqContactPhone(activeClient.phone || '');

      // IT Desk Audit: Record client portal login and establish live presence heartbeat
      recordClientActivity({
        clientId: activeClient.id,
        clientName: activeClient.name,
        action: 'login',
        actionTitle: 'Client Signed Into Portal',
        actionDetails: `Access established for ${activeClient.name} (${activeClient.location || 'Al Ain'})`
      });

      updateClientPresenceSession(
        activeClient.id,
        activeClient.name,
        activeClient.phone,
        'online',
        'Viewing portal dashboard'
      );

      const heartbeatTimer = setInterval(() => {
        updateClientPresenceSession(
          activeClient.id,
          activeClient.name,
          activeClient.phone,
          'online',
          `Active on portal (${activeTab})`
        );
      }, 30000);

      const handleBeforeUnload = () => {
        recordClientLogoutSession(activeClient.id, activeClient.name, 'Browser tab closed or navigated away');
      };
      window.addEventListener('beforeunload', handleBeforeUnload);

      return () => {
        clearInterval(heartbeatTimer);
        window.removeEventListener('beforeunload', handleBeforeUnload);
        recordClientLogoutSession(activeClient.id, activeClient.name, 'Client portal session ended');
      };
    }
  }, [activeClient?.id]);

  // Real-time Service Requests Listener for active client
  useEffect(() => {
    if (!activeClient?.id) return;
    try {
      const q = query(
        collection(db, 'service_requests'),
        where('clientId', '==', activeClient.id)
      );
      const unsub = onSnapshot(q, (snapshot) => {
        const list: ServiceRequest[] = [];
        snapshot.forEach((docSnap) => {
          list.push({ id: docSnap.id, ...docSnap.data() } as ServiceRequest);
        });
        // Sort newest first
        list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        setServiceRequests(list);
      }, (err) => {
        console.warn('Firestore service_requests onSnapshot error:', err);
        handleFirestoreError(err, OperationType.GET, 'service_requests');
      });
      return () => unsub();
    } catch (e) {
      console.error('Error setting up service_requests listener:', e);
    }
  }, [activeClient?.id]);

  // Real-time Client Feedback Listener
  useEffect(() => {
    if (!activeClient?.id) return;
    try {
      const q = query(
        collection(db, 'client_feedback'),
        where('clientId', '==', activeClient.id)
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

  // Real-time Client Incident Reports Listener
  useEffect(() => {
    if (!activeClient?.id) return;
    try {
      const q = query(
        collection(db, 'client_reports'),
        where('clientId', '==', activeClient.id)
      );
      const unsub = onSnapshot(q, (snapshot) => {
        const list: ClientReport[] = [];
        snapshot.forEach((docSnap) => {
          list.push({ id: docSnap.id, ...docSnap.data() } as ClientReport);
        });
        list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        setClientReports(list);
      }, (err) => {
        console.warn('Firestore client_reports error:', err);
      });
      return () => unsub();
    } catch (e) {
      console.error('Error listening to client_reports:', e);
    }
  }, [activeClient?.id]);

  // Find all franchise branches belonging to the same franchise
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

  const filteredBranches = React.useMemo(() => {
    if (!branchSearchTerm.trim()) return franchiseBranches;
    const term = branchSearchTerm.toLowerCase().trim();
    return franchiseBranches.filter(b => 
      (b.branchName && b.branchName.toLowerCase().includes(term)) ||
      (b.name && b.name.toLowerCase().includes(term)) ||
      (b.nameAr && b.nameAr.includes(term)) ||
      (b.id && b.id.toLowerCase().includes(term)) ||
      (b.location && b.location.toLowerCase().includes(term))
    );
  }, [franchiseBranches, branchSearchTerm]);

  const handleSelectBranch = (branch: Client) => {
    setActiveClient(branch);
    setIsFranchiseBranchChosen(true);
    if (typeof window !== 'undefined') {
      sessionStorage.setItem('wingi_portal_franchise_branch_chosen', branch.id || 'true');
      localStorage.setItem('wingi_portal_client_id', branch.id || '');
    }
  };

  const handleLogoutFromBranch = () => {
    setIsFranchiseBranchChosen(false);
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('wingi_portal_franchise_branch_chosen');
    }
  };

  const franchiseBranchIds = React.useMemo(() => {
    return activeClient?.isFranchise && activeClient?.franchiseId
      ? effectiveClients.filter(c => c.isFranchise && c.franchiseId === activeClient.franchiseId).map(c => c.id).filter(Boolean) as string[]
      : [activeClient?.id || ''];
  }, [activeClient?.isFranchise, activeClient?.franchiseId, activeClient?.id, effectiveClients]);

  const isLogForActiveClient = React.useCallback((log: ServiceLog) => {
    if (!activeClient || !log) return false;

    const activeCid = (activeClient.id || '').trim().toUpperCase();
    const activeCidRawNum = activeCid.replace(/^CL[-_\s]*/i, '').replace(/[-_\s]/g, '');

    const logCid = (log.clientId || '').trim().toUpperCase();
    const logCidRawNum = logCid.replace(/^CL[-_\s]*/i, '').replace(/[-_\s]/g, '');

    // 1. Direct or normalized ID matching for THIS specific active branch
    if (logCid && activeCid) {
      if (logCid === activeCid) return true;
      if (logCidRawNum && activeCidRawNum && logCidRawNum === activeCidRawNum) return true;
    }

    // 2. Franchise Client Matching ONLY IF showAllBranchesLogs is explicitly enabled
    if (activeClient.isFranchise && showAllBranchesLogs) {
      if (franchiseBranchIds && franchiseBranchIds.length > 0) {
        const matchesBranch = franchiseBranchIds.some(bid => {
          const bCid = bid.trim().toUpperCase();
          const bRawNum = bCid.replace(/^CL[-_\s]*/i, '').replace(/[-_\s]/g, '');
          return logCid === bCid || (logCidRawNum && bRawNum && logCidRawNum === bRawNum);
        });
        if (matchesBranch) return true;
      }
      if (activeClient.franchiseId) {
        const fid = activeClient.franchiseId.trim().toUpperCase();
        const fRawNum = fid.replace(/^CL[-_\s]*/i, '').replace(/[-_\s]/g, '');
        if (logCid === fid || (logCidRawNum && fRawNum && logCidRawNum === fRawNum)) return true;
      }
    }

    // If log.clientId is present and points to a DIFFERENT known client branch, reject it
    if (logCid && activeCid && logCid !== activeCid) {
      const isOtherKnownBranch = effectiveClients.some(c => {
        if (c.id === activeClient.id) return false;
        const cId = (c.id || '').trim().toUpperCase();
        const cRawNum = cId.replace(/^CL[-_\s]*/i, '').replace(/[-_\s]/g, '');
        return cId === logCid || (cRawNum && logCidRawNum && cRawNum === logCidRawNum);
      });
      if (isOtherKnownBranch) return false;
    }

    // 3. Client Name / Branch Name matching (for logs without explicit clientId)
    const logName = (log.clientName || '').trim().toLowerCase();
    if (logName) {
      const activeBranchName = (activeClient.branchName || '').trim().toLowerCase();
      const activeName = (activeClient.name || '').trim().toLowerCase();
      const activeNameAr = (activeClient.nameAr || '').trim().toLowerCase();

      // If activeClient has a specific branch name, check for branch name in logName
      if (activeBranchName) {
        if (logName.includes(activeBranchName) || activeBranchName.includes(logName)) {
          return true;
        }

        // Rejection check: if logName mentions another branch's name, reject it
        const otherBranchNames = franchiseBranches
          .filter(b => b.id !== activeClient.id && b.branchName)
          .map(b => b.branchName!.trim().toLowerCase());
        
        const matchesOtherBranch = otherBranchNames.some(obName => obName.length > 2 && logName.includes(obName));
        if (matchesOtherBranch) {
          return false;
        }
      }

      // Exact name match
      if (activeName && logName === activeName) {
        return true;
      }
      if (activeNameAr && logName === activeNameAr) {
        return true;
      }
    }

    return false;
  }, [activeClient, franchiseBranchIds, showAllBranchesLogs, effectiveClients, franchiseBranches]);

  // Real-time Service Logs Listener for Client Portal
  useEffect(() => {
    if (!activeClient?.id) return;
    let isCancelled = false;

    try {
      const activeCid = (activeClient.id || '').trim();
      if (!activeCid) return;

      const resultMap = new Map<string, ServiceLog>();

      // 1. Ultra-fast sub-10ms IndexedDB / Memory Cache Hydration
      const syncMem = getSyncMemoryLogs(activeCid);
      if (syncMem && syncMem.length > 0) {
        syncMem.forEach(l => { if (l.id) resultMap.set(l.id, l); });
        setRealtimePortalLogs(Array.from(resultMap.values()));
        setIsSyncingLogs(false);
      } else {
        getFastClientLogs(activeCid).then((fastLogs) => {
          if (isCancelled) return;
          if (fastLogs && fastLogs.length > 0) {
            fastLogs.forEach(l => {
              if (l.id) resultMap.set(l.id, l);
            });
            setRealtimePortalLogs(Array.from(resultMap.values()));
            setIsSyncingLogs(false);
          }
        }).catch(() => {});
      }

      // 2. Hydrate from localStorage as secondary instant fallback
      if (!realtimePortalLogs || realtimePortalLogs.length === 0) {
        try {
          const cached = localStorage.getItem(`wingi_cached_service_logs_${activeCid}`) || localStorage.getItem('wingi_cached_service_logs');
          if (cached) {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed) && parsed.length > 0) {
              setRealtimePortalLogs(parsed);
              setIsSyncingLogs(false);
            }
          }
        } catch (e) {}
      }
      
      const rawNum = activeCid.replace(/^CL[-_\s]*/i, '').replace(/[-_\s]/g, '');
      const possibleIds = Array.from(new Set([
        activeCid,
        activeCid.toLowerCase(),
        activeCid.toUpperCase(),
        activeCid.replace(/[-_\s]/g, ''),
        rawNum,
        `CL_${rawNum}`,
        `CL-${rawNum}`,
        `CL${rawNum}`
      ].filter(Boolean))) as string[];

      const logsCol = collection(db, 'service_logs');
      const unsubscribers: (() => void)[] = [];

      // Populate initial resultMap with parent serviceLogs prop items matching active client
      if (serviceLogs && serviceLogs.length > 0) {
        serviceLogs.forEach(l => {
          if (l.id && isLogForActiveClient(l)) {
            resultMap.set(l.id, l);
          }
        });
        if (resultMap.size > 0) {
          setRealtimePortalLogs(Array.from(resultMap.values()));
          setIsSyncingLogs(false);
        }
      }

      // Fast initial query via getDocs to prevent 3-5 minute cold start waiting
      const inQuery = query(logsCol, where('clientId', 'in', possibleIds.slice(0, 10)));
      getDocs(inQuery).then((snapshot) => {
        if (isCancelled) return;
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as Omit<ServiceLog, 'id'>;
          const logItem = { id: docSnap.id, ...data };
          if (isLogForActiveClient(logItem)) {
            resultMap.set(docSnap.id, logItem);
          }
        });
        if (resultMap.size > 0) {
          const list = Array.from(resultMap.values());
          setRealtimePortalLogs(list);
          setIsSyncingLogs(false);
          // Persist to both IndexedDB and memory hot-cache
          saveFastClientLogs(activeCid, list);
          try {
            localStorage.setItem(`wingi_cached_service_logs_${activeCid}`, JSON.stringify(list));
          } catch (e) {}
        }
      }).catch((e) => {
        console.warn('Initial fast getDocs error (non-fatal):', e);
      });

      // Batch 1: Query by clientId using 'in' operator exclusively for active client possible IDs
      const unsubIn = onSnapshot(
        inQuery,
        (snapshot) => {
          if (isCancelled) return;
          snapshot.forEach((docSnap) => {
            const data = docSnap.data() as Omit<ServiceLog, 'id'>;
            const logItem = { id: docSnap.id, ...data };
            if (isLogForActiveClient(logItem)) {
              resultMap.set(docSnap.id, logItem);
            }
          });
          const list = Array.from(resultMap.values());
          setRealtimePortalLogs(list);
          setIsSyncingLogs(false);
          saveFastClientLogs(activeCid, list);
          try {
            localStorage.setItem(`wingi_cached_service_logs_${activeCid}`, JSON.stringify(list));
          } catch (e) {}
        },
        (err) => {
          console.warn('Firestore service_logs in-query error:', err);
          setIsSyncingLogs(false);
        }
      );
      unsubscribers.push(unsubIn);

      // Batch 2: Query by clientName if available
      const targetName = activeClient.branchName || activeClient.name;
      if (targetName) {
        const nameQuery = query(logsCol, where('clientName', '==', targetName));
        const unsubName = onSnapshot(
          nameQuery,
          (snapshot) => {
            if (isCancelled) return;
            snapshot.forEach((docSnap) => {
              const data = docSnap.data() as Omit<ServiceLog, 'id'>;
              const logItem = { id: docSnap.id, ...data };
              if (isLogForActiveClient(logItem)) {
                resultMap.set(docSnap.id, logItem);
              }
            });
            const list = Array.from(resultMap.values());
            setRealtimePortalLogs(list);
            setIsSyncingLogs(false);
            saveFastClientLogs(activeCid, list);
            try {
              localStorage.setItem(`wingi_cached_service_logs_${activeCid}`, JSON.stringify(list));
            } catch (e) {}
          },
          (err) => {
            console.warn('Firestore service_logs name-query error:', err);
          }
        );
        unsubscribers.push(unsubName);
      }

      // Safety timeout to guarantee loader resolves even if Firestore takes time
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
  }, [activeClient?.id, isLogForActiveClient]);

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
      setFeedbackSuccessMsg(
        language === 'ar' 
          ? 'تم استلام تقييمك وملاحظاتك بنجاح! نشكرك على التعامل مع وينجي كونيكت.'
          : 'Thank you! Your rating and feedback have been recorded successfully.'
      );
      setFeedbackComments('');
      setFeedbackRequestCallback(false);
    } catch (err: any) {
      console.error('Submit Feedback Error:', err);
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

      setReportSuccessMsg(
        language === 'ar'
          ? `تم تقديم البلاغ بنجاح برقم مرجعي (${repId})، وتم إنشاء طلب خدمة طارئة رقم (${reqId}) للبدء الفوري!`
          : `Incident report filed successfully (Ref: ${repId}). Emergency service request (${reqId}) generated!`
      );
      setReportDescription('');
      setReportPhoto(null);
    } catch (err: any) {
      console.error('Submit Report Error:', err);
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
            nextServiceDate: clientLogs[0]?.originalDate || 'As per monthly schedule'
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
      setReqSuccessMsg(
        language === 'ar'
          ? `تم إرسال طلب الخدمة بنجاح برقم المرجعية (${newReqId})!`
          : `Service request submitted successfully! Reference Code: ${newReqId}`
      );
      setReqNotes('');
    } catch (err) {
      console.error('Error submitting service request:', err);
      setReqErrorMsg(
        language === 'ar'
          ? 'تعذر إرسال الطلب، يرجى المحاولة لاحقاً.'
          : 'Failed to submit request. Please try again.'
      );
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
        `• *التاريخ المطلوب:* ${date} (${timeSlot})\n` +
        `• *الموقع:* ${activeClient?.location || 'Al Ain'}\n` +
        `• *مسؤول التواصل:* ${reqContactPerson} (${reqContactPhone})\n` +
        (notes ? `• *ملاحظات:* ${notes}\n` : '') +
        `\nيرجى تأكيد جدول الخدمة والاستجابة للطلب.`
      : `📌 *NEW SERVICE REQUEST - Wingi Connect* 🚚\n\n` +
        `• *Reference Code:* \`${reqId}\`\n` +
        `• *Client Name:* ${activeClient?.name}${branchInfo}\n` +
        `• *Service Type:* ${type}\n` +
        `• *Priority Level:* ${priority === 'emergency' ? '🚨 EMERGENCY' : priority === 'urgent' ? '⚡ URGENT' : '📅 REGULAR'}\n` +
        `• *Requested Date:* ${date} (${timeSlot})\n` +
        `• *Site Location:* ${activeClient?.location || 'Al Ain'}\n` +
        `• *Site Contact:* ${reqContactPerson} (${reqContactPhone})\n` +
        (notes ? `• *Special Notes:* ${notes}\n` : '') +
        `\nPlease confirm service scheduling and dispatch assignment.`;

    const encoded = encodeURIComponent(text);
    window.open(`https://wa.me/?text=${encoded}`, '_blank');
  };

  // Real-time client portal presence updates
  useEffect(() => {
    if (!activeClient || !activeClient.id) return;

    const presenceRef = doc(db, 'online_presence', activeClient.id);

    const updatePresence = async (statusValue: 'online' | 'offline') => {
      try {
        await setDoc(presenceRef, {
          name: activeClient.name,
          role: 'client',
          lastActive: new Date().toISOString(),
          currentActivity: statusValue === 'offline' ? 'Offline' : `Tab: ${activeTab.toUpperCase()}`,
          status: statusValue
        }, { merge: true });
      } catch (err) {
        console.error('Failed to update client presence:', err);
        handleFirestoreError(err, OperationType.WRITE, `online_presence/${activeClient.id}`);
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

  const handlePortalLogin = (e: React.FormEvent) => {
    e.preventDefault();
    setSearchError(null);
    const rawIdInput = clientIdInput.trim();

    if (!rawIdInput) {
      setSearchError(language === 'ar' ? 'يرجى إدخال معرّف العميل أو رقم الهاتف أو اسم المنشأة.' : 'Please enter your Client ID, Phone Number, or Branch Name.');
      return;
    }

    const trimmedId = rawIdInput.toUpperCase();
    const normalizedInputId = trimmedId.replace(/[-_\s]/g, '');
    const digitsOnlyInput = rawIdInput.replace(/\D/g, '');
    const isPhoneSearch = digitsOnlyInput.length >= 7;

    // Find first client matching normalized ID, franchise ID, name, or phone number
    const match = effectiveClients.find(c => {
      // Check exact / normalized client ID
      const targetId = (c.id || '').toUpperCase();
      const targetIdNormalized = targetId.replace(/[-_\s]/g, '');
      if (targetId === trimmedId || targetIdNormalized === normalizedInputId) {
        return true;
      }

      // Check franchise ID
      if (c.isFranchise && c.franchiseId) {
        const targetFranchiseId = c.franchiseId.toUpperCase();
        const targetFranchiseIdNormalized = targetFranchiseId.replace(/[-_\s]/g, '');
        if (targetFranchiseId === trimmedId || targetFranchiseIdNormalized === normalizedInputId) {
          return true;
        }
      }

      // Check name / nameAr
      if (c.name && c.name.toUpperCase().includes(trimmedId)) return true;
      if (c.nameAr && c.nameAr.includes(rawIdInput)) return true;

      // Check primary & additional phone numbers if the user enters a phone number
      if (isPhoneSearch) {
        const clientPhoneDigits = (c.phone || '').replace(/\D/g, '');
        if (clientPhoneDigits.length >= 7 && (clientPhoneDigits.endsWith(digitsOnlyInput) || digitsOnlyInput.endsWith(clientPhoneDigits))) {
          return true;
        }

        if (c.additionalPhones && c.additionalPhones.length > 0) {
          const matchAltPhone = c.additionalPhones.some(p => {
            const altPhoneDigits = (p || '').replace(/\D/g, '');
            return altPhoneDigits.length >= 7 && (altPhoneDigits.endsWith(digitsOnlyInput) || digitsOnlyInput.endsWith(altPhoneDigits));
          });
          if (matchAltPhone) return true;
        }
      }

      return false;
    });

    if (match) {
      selectClient(match);
    } else {
      setSearchError(language === 'ar' ? 'لم يتم العثور على العميل. يرجى التأكد من المعرّف أو البحث باسم المنشأة.' : 'No client account found. Please verify your Client ID, Phone Number, or Name.');
    }
  };

  const handleLogout = () => {
    setActiveClient(null);
    setIsFranchiseBranchChosen(false);
    setSelectedLoginCandidate(null);
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('wingi_portal_franchise_branch_chosen');
      sessionStorage.removeItem('wingi_portal_auth_token');
      sessionStorage.removeItem('wingi_portal_verified_client_id');
      sessionStorage.removeItem('wingi_portal_magic_token');
      localStorage.removeItem('wingi_portal_client_id');
      localStorage.removeItem('wingi_portal_remember_client_id');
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

  const handleUpdatePasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClient || !activeClient.id) return;
    
    const trimmed = newPasscode.trim();
    if (!/^\d{4}$/.test(trimmed)) {
      setPasscodeError('Error: Passcode must be exactly 4 digits (0-9).');
      return;
    }

    // Check if passcode is unique among all clients (scoped Firestore query when global list not loaded)
    let isPasscodeUnique = !effectiveClients.some(c => c.id !== activeClient.id && (c.passcode || '1111') === trimmed);
    if (isPasscodeUnique) {
      try {
        const dupSnap = await getDocs(query(collection(db, 'clients'), where('passcode', '==', trimmed), limit(5)));
        dupSnap.forEach((d) => {
          if (d.id !== activeClient.id) isPasscodeUnique = false;
        });
      } catch (_) {}
    }
    if (!isPasscodeUnique) {
      setPasscodeError('Error: This passcode is already in use by another client. Please choose a different 4-digit passcode.');
      return;
    }

    setIsChangingPasscode(true);
    setPasscodeError(null);
    setPasscodeSuccess(null);

    try {
      if (activeClient.isFranchise && activeClient.franchiseId) {
        // Find all branches of the same franchise and update them concurrently
        const branches = effectiveClients.filter(
          c => c.isFranchise && c.franchiseId === activeClient.franchiseId
        );
        const updatePromises = branches.map(b => {
          const bRef = doc(db, 'clients', b.id);
          return updateDoc(bRef, { passcode: trimmed });
        });
        await Promise.all(updatePromises);
      } else {
        const clientRef = doc(db, 'clients', activeClient.id);
        await updateDoc(clientRef, {
          passcode: trimmed
        });
      }
      
      // Update local activeClient state
      const updatedClient = { ...activeClient, passcode: trimmed };
      setActiveClient(updatedClient);
      setNewPasscode('');
      setPasscodeSuccess(`Success! Your franchise-wide passcode has been updated to ${trimmed}.`);
    } catch (err) {
      console.error('Failed to change passcode:', err);
      setPasscodeError('Failed to update passcode. Please check your connection and try again.');
      handleFirestoreError(err, OperationType.UPDATE, `clients/${activeClient.id}`);
    } finally {
      setIsChangingPasscode(false);
    }
  };

  const handleSaveAccountSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClient || !activeClient.id) return;

    const trimmedName = editName.trim();
    const trimmedPhone = editPhone.trim();
    const trimmedLocation = editLocation.trim();
    const trimmedPasscode = editPasscode.trim().toUpperCase();

    if (!trimmedName || !trimmedPhone || !trimmedLocation || !trimmedPasscode) {
      setAccountError('Error: All fields are required.');
      return;
    }

    if (!/^\d{4}$/.test(trimmedPasscode)) {
      setAccountError('Error: Passcode must be exactly 4 digits (0-9).');
      return;
    }

    // Check if passcode is unique among all other clients
    let isPasscodeUnique = !effectiveClients.some(c => c.id !== activeClient.id && (c.passcode || '1111') === trimmedPasscode);
    if (isPasscodeUnique) {
      try {
        const dupSnap = await getDocs(query(collection(db, 'clients'), where('passcode', '==', trimmedPasscode), limit(5)));
        dupSnap.forEach((d) => {
          if (d.id !== activeClient.id) isPasscodeUnique = false;
        });
      } catch (_) {}
    }
    if (!isPasscodeUnique) {
      setAccountError('Error: This passcode is already in use by another client. Please choose a different 4-digit passcode.');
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
      };

      if (editLat !== undefined) updateData.latitude = Number(editLat);
      if (editLng !== undefined) updateData.longitude = Number(editLng);

      await updateDoc(clientRef, updateData);

      if (activeClient.isFranchise && activeClient.franchiseId) {
        // Sync passcode across all branches of the franchise
        const otherBranches = effectiveClients.filter(
          c => c.isFranchise && c.franchiseId === activeClient.franchiseId && c.id !== activeClient.id
        );
        const updatePromises = otherBranches.map(b => {
          const bRef = doc(db, 'clients', b.id);
          return updateDoc(bRef, { passcode: trimmedPasscode });
        });
        await Promise.all(updatePromises);
      }

      // Update local activeClient state
      const updatedClient = {
        ...activeClient,
        ...updateData,
      };
      setActiveClient(updatedClient);
      setAccountSuccess('Your account details have been successfully saved.');
    } catch (err) {
      console.error('Failed to update account settings:', err);
      setAccountError('Failed to save settings. Please check your network connection and try again.');
      handleFirestoreError(err, OperationType.UPDATE, `clients/${activeClient.id}`);
    } finally {
      setIsSavingAccount(false);
    }
  };

  const handleSubmitContractSignature = async () => {
    if (!activeClient || !activeClient.id) return;

    if (!portalClientSignature) {
      setContractSignError('Please draw the Client Representative signature first.');
      return;
    }
    if (!portalClientSigneeName.trim()) {
      setContractSignError('Please enter the Client Signee name.');
      return;
    }

    setIsSavingContractSignatures(true);
    setContractSignError(null);
    setContractSignSuccess(null);

    try {
      const clientRef = doc(db, 'clients', activeClient.id);
      
      // Determine if both signatures are present
      const hasOMSignature = !!(portalOMSignature || activeClient.contractOMSignature);
      const hasClientSignature = !!portalClientSignature;
      
      const shouldBeActive = hasOMSignature && hasClientSignature;
      const finalStatus = shouldBeActive ? 'active' : 'pending';

      const updateData: Partial<Client> = {
        contractClientSignature: portalClientSignature,
        contractClientSigneeName: portalClientSigneeName.trim(),
        contractOMSignature: portalOMSignature || activeClient.contractOMSignature || undefined,
        contractOMSigneeName: portalOMSigneeName.trim() || activeClient.contractOMSigneeName || '',
        status: finalStatus,
      };

      if (shouldBeActive) {
        updateData.contractSignedAt = new Date().toISOString();
      }

      await updateDoc(clientRef, updateData);

      // Update local state
      const updatedClient = {
        ...activeClient,
        ...updateData,
      };
      setActiveClient(updatedClient);
      setContractSignSuccess(shouldBeActive 
        ? 'Success! Both signatures have been captured. Your contract is now ACTIVE!'
        : 'Your signature was saved successfully. Waiting for the Operations Manager to sign.'
      );
    } catch (err) {
      console.error('Failed to submit contract signature:', err);
      setContractSignError('Failed to record signature. Please check your internet connection.');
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
        
        await updateDoc(recordRef, {
          status: 'paid',
          paidDate: todayStr,
          amountPaid: selectedInvoice.amountDue,
          notes: `Paid via Secure Client Portal on ${todayStr}. Authorization token: WN-PAY-${Math.floor(100000 + Math.random() * 900000)}`
        });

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

  // Combine cached serviceLogs prop with real-time Firestore portal logs & localStorage
  const effectiveServiceLogs = React.useMemo(() => {
    const map = new Map<string, ServiceLog>();

    // 1. LocalStorage cached service logs (0ms instant render)
    try {
      const cachedStr = typeof window !== 'undefined' ? localStorage.getItem('wingi_cached_service_logs') : null;
      if (cachedStr) {
        const parsed = JSON.parse(cachedStr);
        if (Array.isArray(parsed)) {
          parsed.forEach((l: ServiceLog) => { if (l.id) map.set(l.id, l); });
        }
      }
    } catch (e) {}

    // 2. Parent props serviceLogs
    if (serviceLogs && serviceLogs.length > 0) {
      serviceLogs.forEach(l => { if (l.id) map.set(l.id, l); });
    }

    // 3. Targeted real-time portal logs from Firestore
    if (realtimePortalLogs && realtimePortalLogs.length > 0) {
      realtimePortalLogs.forEach(l => { if (l.id) map.set(l.id, l); });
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
                  `Cleaning_Certificate_${activeClient.name.replace(/[^a-zA-Z0-9]/g, '_')}_${found.originalDate || 'verified'}.pdf`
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

  // Compute & memoize compliance logs, most recent service, and monthly archive grouping
  const { sortedLogs, completedLogs, mostRecentLog, pastLogs, groupedPastLogs } = React.useMemo(() => {
    const sorted = [...clientLogs].sort((a, b) => {
      const timeA = parseLocalDate(a.originalDate || a.updatedAt || a.signedAt).getTime();
      const timeB = parseLocalDate(b.originalDate || b.updatedAt || b.signedAt).getTime();
      if (timeB !== timeA) return timeB - timeA;
      const secA = new Date(a.updatedAt || a.signedAt || 0).getTime();
      const secB = new Date(b.updatedAt || b.signedAt || 0).getTime();
      if (secB !== secA) return secB - secA;
      return (b.id || '').localeCompare(a.id || '');
    });

    const isCompletedLog = (log: ServiceLog) => {
      if ((log as any).isCompleted || log.clientSignature) return true;
      const st = (log.status || '').trim().toLowerCase();
      return st === 'done' || st === 'completed' || st === 'signed' || st === 'verified' || st === 'finished';
    };

    const completed = sorted.filter(isCompletedLog);
    const mostRecent = completed[0] || sorted[0] || null;

    // Apply date range filters across all logs for the compliance archive
    const pastFiltered = sorted.filter(log => {
      if (logStartDate && log.originalDate < logStartDate) return false;
      if (logEndDate && log.originalDate > logEndDate) return false;
      return true;
    });

    // Group logs by Month Year
    const grouped: Record<string, ServiceLog[]> = {};
    pastFiltered.forEach(log => {
      const dateObj = parseLocalDate(log.originalDate);
      const monthYear = dateObj.toLocaleString('en-US', { month: 'long', year: 'numeric' });
      if (!grouped[monthYear]) {
        grouped[monthYear] = [];
      }
      grouped[monthYear].push(log);
    });

    return {
      sortedLogs: sorted,
      completedLogs: completed,
      mostRecentLog: mostRecent,
      pastLogs: pastFiltered,
      groupedPastLogs: grouped
    };
  }, [clientLogs, logStartDate, logEndDate]);
  
  // Filter billing records for active client (or all franchise branches if unified billing or checked)
  const clientBills = React.useMemo(() => {
    return effectiveBillingRecords.filter(bill => 
      ((showAllBranchesBills || activeClient?.billingResponsible === 'franchise_level') && activeClient?.isFranchise)
        ? franchiseBranchIds.includes(bill.clientId || '')
        : bill.clientId === activeClient?.id
    );
  }, [effectiveBillingRecords, showAllBranchesBills, activeClient?.billingResponsible, activeClient?.isFranchise, activeClient?.id, franchiseBranchIds]);

  const outstandingInvoicesCount = React.useMemo(() => {
    return clientBills.filter(b => b.status !== 'paid').length;
  }, [clientBills]);

  const outstandingBalance = React.useMemo(() => {
    return clientBills
      .filter(b => b.status !== 'paid')
      .reduce((sum, b) => sum + (b.amountDue - b.amountPaid), 0);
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
        const cIdRaw = client.id.replace(/^CL[-_\s]*/i, '').replace(/[-_\s]/g, '');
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
              clientId: client.id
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
    
    if (activeClient.isFranchise && showAllBranchesLogs) {
      // Collect from all branches
      const allBranches = effectiveClients.filter(c => c.isFranchise && c.franchiseId === activeClient.franchiseId);
      let allUpcoming: any[] = [];
      allBranches.forEach(branch => {
        const branchUpcoming = getUpcomingVisitsForClient(branch, effectiveServiceLogs);
        allUpcoming = [...allUpcoming, ...branchUpcoming];
      });
      // Sort by date ascending
      return allUpcoming.sort((a, b) => a.dateStr.localeCompare(b.dateStr));
    } else {
      // Current branch only
      const upcoming = getUpcomingVisitsForClient(activeClient, effectiveServiceLogs);
      return upcoming.sort((a, b) => a.dateStr.localeCompare(b.dateStr));
    }
  };

  const renderUpcomingSchedule = () => {
    const upcomingVisits = getUpcomingVisits();
    
    return (
      <div className={`${cardClass} p-6 rounded-3xl space-y-4 shadow-sm`}>
        <div className="flex items-center gap-3">
          <div className={`p-2.5 ${seniorMode ? 'bg-amber-100 dark:bg-amber-900/40 text-amber-900 dark:text-amber-300 border-2 border-amber-300' : 'bg-indigo-50 text-indigo-600 border border-indigo-200'} rounded-xl`}>
            <Calendar className={`w-5 h-5 ${seniorMode ? 'text-amber-800' : 'text-indigo-600'}`} />
          </div>
          <div>
            <h4 className={labelClass}>
              {language === 'ar' ? 'الجدول الزمني للزيارات القادمة' : 'Upcoming Visit Schedule'}
            </h4>
            <h3 className={fontScaleClass('text-base font-extrabold mt-1 text-slate-900', 'text-xl font-black mt-1 text-[#1E1E1C] dark:text-[#EFEAE2]')}>
              {language === 'ar' ? 'الزيارات المجدولة للـ 30 يوماً القادمة' : 'Next 30 Days Visit Schedule'}
            </h3>
          </div>
        </div>

        <p className={descClass}>
          {language === 'ar' 
            ? 'عمليات سحب الشحوم المجدولة وفحوصات الامتثال المخطط لها لضمان توافق المنشأة مع معايير بلدية العين.' 
            : 'Scheduled grease trap suctions and compliance inspections planned to ensure environmental safety standards.'}
        </p>

        {upcomingVisits.length === 0 ? (
          <div className={`p-6 ${seniorMode ? 'bg-amber-50/50 dark:bg-[#201D1A] border-2 border-dashed border-amber-300' : 'bg-slate-50 border border-dashed border-slate-200'} rounded-2xl text-center space-y-2`}>
            <Clock className={`w-6 h-6 ${seniorMode ? 'text-amber-700' : 'text-slate-400'} mx-auto`} />
            <p className={`font-black uppercase tracking-widest ${seniorMode ? 'text-sm text-amber-950 dark:text-amber-300' : 'text-xs text-slate-500'}`}>
              {language === 'ar' ? 'لا توجد زيارات مجدولة في الـ 30 يوماً القادمة' : 'No scheduled visits in the next 30 days'}
            </p>
            <p className={`${seniorMode ? 'text-xs font-bold text-slate-600 dark:text-slate-400' : 'text-[10px] text-slate-400'} max-w-xs mx-auto`}>
              {language === 'ar'
                ? 'إذا كنت بحاجة إلى عملية شفط طارئة أو صيانة عاجلة للمصيدة، يرجى الاتصال بمركز الاتصال مباشرة.'
                : 'If you require an emergency grease trap pumping or urgent service adjustment, please contact Al Ain dispatch directly.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 text-[10px] font-mono text-indigo-600 dark:text-indigo-400 font-bold pt-1">
              <span>✉ info@wingico.com</span>
              <span>•</span>
              <span>🌐 wingico.com</span>
              <span>•</span>
              <span>📞 +971 54 305 6752</span>
            </div>
          </div>
        ) : (
          <div className="space-y-3 max-h-[350px] overflow-y-auto pr-1 scrollbar-thin">
            {upcomingVisits.map((visit: any, index: number) => {
              const visitDate = parseLocalDate(visit.dateStr);
              const dayNum = visitDate.getDate();
              const monthStr = visitDate.toLocaleString('en-US', { month: 'short' }).toUpperCase();
              const weekdayStr = language === 'ar' 
                ? visitDate.toLocaleDateString('ar-AE', { weekday: 'long' })
                : visitDate.toLocaleDateString('en-US', { weekday: 'long' });
              
              const formattedDate = language === 'ar'
                ? visitDate.toLocaleDateString('ar-AE', { day: 'numeric', month: 'long', year: 'numeric' })
                : visitDate.toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' });
 
              const branchLogs = effectiveServiceLogs.filter(l => l.clientId === visit.clientId);
              const previousCompletedLog = branchLogs
                .filter(log => log.status === 'done' && log.originalDate < visit.dateStr)
                .sort((a, b) => b.originalDate.localeCompare(a.originalDate))[0];

              return (
                <div 
                  key={index} 
                  className={`p-4 rounded-2xl flex flex-col gap-2 transition group shadow-sm ${
                    seniorMode 
                      ? 'bg-amber-50/50 hover:bg-amber-100/60 dark:bg-[#201D1A] dark:hover:bg-[#2A231C] border-2 border-amber-300 dark:border-amber-900 hover:border-amber-400' 
                      : 'bg-slate-50 hover:bg-slate-100 border border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-4 w-full">
                    <div className="flex items-center gap-3.5">
                      {/* Calendar Sheet Detail */}
                      <div className={`w-14 h-14 rounded-xl ${seniorMode ? 'bg-amber-100 border-2 border-amber-400' : 'bg-white border border-slate-200'} overflow-hidden flex flex-col justify-between text-center shrink-0 shadow-sm transition`}>
                        <div 
                          className={`${
                            seniorMode 
                              ? 'bg-amber-800 text-white text-[10px]' 
                              : (index === 0 || index === 1 || index === 2)
                                ? ''
                                : 'bg-indigo-600 text-white text-[8px]'
                          } font-black tracking-widest py-0.5 uppercase font-mono`}
                          style={
                            index === 0 
                              ? { color: '#131313', fontSize: '12px', backgroundColor: '#e5e4e4' } 
                              : index === 1 
                                ? { color: '#050505', fontSize: '12px', backgroundColor: '#e5e4e4' } 
                                : index === 2 
                                  ? { backgroundColor: '#e5e4e4', borderColor: '#e5e4e4', borderWidth: '1px', borderStyle: 'solid', fontSize: '12px', color: '#000000' } 
                                  : undefined
                          }
                        >
                          {monthStr}
                        </div>
                        <div className={`${seniorMode ? 'text-amber-950 text-lg' : 'text-slate-800 text-base'} font-black leading-none pb-1.5 pt-0.5`}>
                          {dayNum}
                        </div>
                      </div>

                      <div className="text-left space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`${seniorMode ? 'text-[#1E1E1C] dark:text-[#EFEAE2] text-sm md:text-base' : 'text-xs text-slate-700 group-hover:text-slate-900'} font-black transition`}>
                            {weekdayStr}, {formattedDate}</span>
                          {activeClient?.isFranchise && showAllBranchesLogs && (
                            <span className={`${seniorMode ? 'text-[10px] bg-amber-200 text-amber-950 border-2 border-amber-400' : 'text-[8px] bg-cyan-50 text-cyan-700 border border-cyan-200'} px-1.5 py-0.5 rounded font-mono font-bold uppercase`}>
                              {visit.clientName}
                            </span>
                          )}
                        </div>
                        <div className={`flex items-center gap-2 ${textMutedClass} leading-none`}>
                          <Truck className={`${seniorMode ? 'w-4 h-4 text-amber-700' : 'w-3.5 h-3.5 text-slate-400'}`} />
                          <span>
                            {language === 'ar' ? 'فترة الصباح: 00:00 - 08:00 ص' : 'Morning Slot (00:00 - 08:00 AM)'}
                          </span>
                          <span className="text-slate-400">•</span>
                          <span>{activeClient?.serviceType || 'GTC'}</span>
                        </div>
                      </div>
                    </div>

                    {/* Status Badge */}
                    <div className="shrink-0">
                      {visit.status === 'rescheduled' ? (
                        <span className={`px-2.5 py-1 ${seniorMode ? 'bg-sky-100 text-sky-950 border-2 border-sky-400 text-xs' : 'bg-sky-50 text-sky-700 border border-sky-200 text-[9px]'} font-black uppercase tracking-wider rounded-xl font-mono`}>
                          {language === 'ar' ? 'مؤجل' : 'Rescheduled'}
                        </span>
                      ) : visit.status === 'done' ? (
                        <span className={`px-2.5 py-1 ${seniorMode ? 'bg-emerald-100 text-emerald-950 border-2 border-emerald-400 text-xs' : 'bg-emerald-50 text-emerald-700 border border-emerald-200 text-[9px]'} font-black uppercase tracking-wider rounded-xl font-mono`}>
                          {language === 'ar' ? 'مكتمل' : 'Completed'}
                        </span>
                      ) : visit.status === 'cancelled' ? (
                        <span className={`px-2.5 py-1 ${seniorMode ? 'bg-rose-100 text-rose-950 border-2 border-rose-400 text-xs' : 'bg-rose-50 text-rose-700 border border-rose-200 text-[9px]'} font-black uppercase tracking-wider rounded-xl font-mono`}>
                          {language === 'ar' ? 'ملغي' : 'Cancelled'}
                        </span>
                      ) : (
                        <span className={`px-2.5 py-1 ${seniorMode ? 'bg-amber-100 text-amber-950 border-2 border-amber-400 text-xs' : 'bg-amber-50 text-amber-700 border border-amber-200 text-[9px]'} font-black uppercase tracking-wider rounded-xl font-mono whitespace-nowrap`}>
                          {language === 'ar' ? 'معلق (بانتظار الإجراء)' : 'Pending Completion'}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Reassuring Footer: Previous Completed Service Log Info */}
                  {visit.status === 'pending' && previousCompletedLog && (
                    <div className={`pt-2 border-t flex flex-wrap items-center gap-1.5 text-[11px] ${seniorMode ? 'border-amber-200/80 text-amber-900/90 font-bold' : 'border-slate-200 text-slate-500'}`}>
                      <span className={`shrink-0 font-extrabold uppercase text-[9px] px-1.5 py-0.5 rounded border ${
                        seniorMode ? 'bg-emerald-100 text-emerald-950 border-emerald-400' : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}>
                        {language === 'ar' ? 'الخدمة السابقة' : 'Previous Service'}
                      </span>
                      <span>
                        {language === 'ar' ? 'اكتملت بنجاح بتاريخ' : 'Completed successfully on'}{' '}
                        <strong className="font-mono">{previousCompletedLog.originalDate}</strong>
                      </span>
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

  return (
    <div className={`min-h-screen ${bgClass} transition-colors duration-300 flex flex-col justify-between relative font-sans overflow-x-clip`} dir={isRtl ? 'rtl' : 'ltr'}>
      {/* Background visual glowing atmosphere */}
      <div className="absolute top-[-20%] left-[-20%] w-[60%] h-[60%] bg-indigo-500/5 rounded-full blur-[160px] pointer-events-none"></div>
      <div className="absolute bottom-[-20%] right-[-20%] w-[60%] h-[60%] bg-purple-500/5 rounded-full blur-[160px] pointer-events-none"></div>

      {/* Clean Auto-Fitting Mobile-Responsive Top Header Navigation */}
      <header className="border-b border-slate-200/80 dark:border-slate-800 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md sticky top-0 z-40">
        <div className="max-w-6xl mx-auto px-2.5 sm:px-6 py-2 sm:py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sm:gap-4">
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
                onClick={() => setLanguage('en')}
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
                onClick={() => setLanguage('ar')}
                className={`min-h-[32px] sm:min-h-[36px] px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-bold rounded-lg transition cursor-pointer whitespace-nowrap ${
                  language === 'ar'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                عربي
              </button>
            </div>

            {/* Franchise Mode Switcher (only when logged into a franchise) */}
            {activeClient?.isFranchise && (
              isFranchiseOverviewMode ? (
                <button
                  type="button"
                  onClick={() => {
                    setIsFranchiseOverviewMode(false);
                    if (typeof window !== 'undefined') {
                      sessionStorage.removeItem('wingi_portal_franchise_overview_mode');
                      if (activeClient) {
                        window.history.replaceState({}, '', `?client=${encodeURIComponent(activeClient.id)}`);
                      }
                    }
                  }}
                  className="flex-1 sm:flex-initial min-h-[36px] sm:min-h-[40px] px-2.5 sm:px-3 py-1.5 sm:py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-[11px] sm:text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180 shrink-0" />
                  <span className="sm:hidden">{language === 'ar' ? 'الفرع' : 'Branch'}</span>
                  <span className="hidden sm:inline">{language === 'ar' ? 'الرجوع للفرع' : 'Single Branch'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setIsFranchiseOverviewMode(true);
                    if (typeof window !== 'undefined') {
                      sessionStorage.setItem('wingi_portal_franchise_overview_mode', 'true');
                      window.history.replaceState({}, '', `?franchise=${encodeURIComponent(activeClient.franchiseId || activeClient.franchiseName || '')}`);
                    }
                  }}
                  className="flex-1 sm:flex-initial min-h-[36px] sm:min-h-[40px] px-2.5 sm:px-3 py-1.5 sm:py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[11px] sm:text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Building2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="sm:hidden">{language === 'ar' ? 'كل الفروع' : 'Branches'}</span>
                  <span className="hidden sm:inline">{language === 'ar' ? 'كل الفروع' : 'All Branches'}</span>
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
      <main className={`flex-1 max-w-6xl mx-auto w-full px-4 py-6 sm:py-8 ${activeClient ? 'pb-24 md:pb-10' : ''} z-10 flex flex-col justify-center ${selectedCertificateLog ? 'no-print' : ''}`}>
        {!activeClient ? (
          /* 10/10 ONE-CARD CLIENT PORTAL LOGIN (SMART LOOKUP + 4-BOX PIN + AUTO-REMEMBER) */
          <div className="w-full max-w-lg mx-auto space-y-6 animate-fade-in py-4">
            <div className="text-center space-y-3">
              <div className="flex justify-center">
                <WingiLogo size="lg" showTagline={false} isLink={false} />
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                {language === 'ar' ? 'فتح بوابة المطعم أو المنشأة' : 'Open Your Restaurant Portal'}
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                {language === 'ar'
                  ? 'أدخل رقم هاتفك أو اسم المطعم مع الرمز المكون من 4 أرقام. سيتذكر هذا الجهاز حسابك تلقائياً بعد أول مرة.'
                  : 'Enter your phone number or restaurant name and your 4-digit PIN. This device will remember you after your first login.'}
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 shadow-xl space-y-5">
              <form onSubmit={handleCredentialsLogin} className="space-y-5">
                {/* Step 1: Smart Phone / Restaurant Lookup */}
                <div className="space-y-2">
                  <label className="block text-sm font-bold text-slate-800 dark:text-slate-200">
                    {language === 'ar' ? '1. رقم الهاتف أو اسم المطعم' : '1. Phone Number or Restaurant Name'}
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 start-0 flex items-center ps-3.5 pointer-events-none text-slate-400">
                      <Search className="w-4 h-4" />
                    </div>
                    <input
                      type="text"
                      value={clientIdentifierInput}
                      onChange={(e) => {
                        setClientIdentifierInput(e.target.value);
                        setSelectedLoginCandidate(null);
                        if (portalAuthError) setPortalAuthError(null);
                      }}
                      placeholder={language === 'ar' ? 'مثال: 0501234567 أو اسم المطعم' : 'e.g. 050 123 4567 or Restaurant Name'}
                      className="w-full min-h-[48px] ps-10 pe-10 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-2xl text-slate-900 dark:text-white text-base font-medium placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 transition"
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
                        className="absolute inset-y-0 end-0 flex items-center pe-3.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                        title={language === 'ar' ? 'مسح' : 'Clear'}
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {/* Selected Account Confirmation */}
                  {selectedLoginCandidate && (
                    <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs text-emerald-800 dark:text-emerald-200">
                      <div className="flex items-center gap-2 min-w-0">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="font-bold truncate">
                          {language === 'ar' && selectedLoginCandidate.nameAr ? selectedLoginCandidate.nameAr : selectedLoginCandidate.name}
                        </span>
                        <span className="text-emerald-600/70 dark:text-emerald-300/70 truncate hidden sm:inline">
                          · {selectedLoginCandidate.location}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedLoginCandidate(null);
                          setClientIdentifierInput('');
                        }}
                        className="text-xs font-bold underline cursor-pointer shrink-0"
                      >
                        {language === 'ar' ? 'تغيير' : 'Change'}
                      </button>
                    </div>
                  )}

                  {/* Live Matching Restaurant Suggestions */}
                  {matchingLoginCandidates.length > 0 && (
                    <div className="border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-800/90 shadow-md">
                      {matchingLoginCandidates.map((cand) => (
                        <button
                          key={cand.id}
                          type="button"
                          onClick={() => {
                            setSelectedLoginCandidate(cand);
                            setClientIdentifierInput(cand.id || cand.name);
                            setPortalAuthError(null);
                            setTimeout(() => pinBoxRefs.current[0]?.focus(), 50);
                          }}
                          className="w-full px-4 py-3 text-start hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition flex items-center justify-between gap-3 cursor-pointer min-h-[48px]"
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                              {language === 'ar' && cand.nameAr ? cand.nameAr : cand.name}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                              {cand.location} · {cand.phone}
                            </div>
                          </div>
                          <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                            {language === 'ar' ? 'اختيار' : 'Select'}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Step 2: 4 Big PIN Digit Boxes + Show/Hide PIN Toggle */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="block text-sm font-bold text-slate-800 dark:text-slate-200">
                      {language === 'ar' ? '2. رمز الدخول (4 أرقام)' : '2. Your 4-Digit PIN'}
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowLoginPasscode((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer py-1 px-2"
                    >
                      {showLoginPasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      <span>
                        {showLoginPasscode
                          ? language === 'ar' ? 'إخفاء الرمز' : 'Hide PIN'
                          : language === 'ar' ? 'إظهار الرمز' : 'Show PIN'}
                      </span>
                    </button>
                  </div>

                  <div className="grid grid-cols-4 gap-3" dir="ltr">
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
                              // Handle paste of full 4-digit PIN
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
                          className="h-14 w-full text-center text-2xl font-extrabold font-mono bg-slate-50 dark:bg-slate-800 border-2 border-slate-300 dark:border-slate-700 rounded-2xl text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition tabular-nums"
                        />
                      );
                    })}
                  </div>
                </div>

                {/* Step 3: Auto-Remember Device Toggle */}
                <label className="flex items-start gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 cursor-pointer select-none">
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
                    className="mt-0.5 w-5 h-5 rounded accent-emerald-600 cursor-pointer shrink-0"
                  />
                  <div className="text-start">
                    <div className="text-sm font-bold text-slate-900 dark:text-white">
                      {language === 'ar' ? 'تذكر هذا الجهاز تلقائياً' : 'Keep me signed in on this device'}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {language === 'ar'
                        ? 'لن تحتاج لإدخال الرمز مرة أخرى في زياراتك القادمة.'
                        : "You won't need to enter your PIN again next time you open the portal."}
                    </div>
                  </div>
                </label>

                {/* Error Banner with Pre-filled WhatsApp Recovery */}
                {portalAuthError && (
                  <div className="p-4 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 rounded-2xl space-y-3 text-rose-800 dark:text-rose-200 text-xs">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                      <span className="font-semibold leading-relaxed">{portalAuthError}</span>
                    </div>
                    <a
                      href={`https://wa.me/971543056752?text=${encodeURIComponent(
                        `Hello Wingi Support, I need help signing into the Client Portal${clientIdentifierInput ? ` (${clientIdentifierInput})` : ''}.`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full min-h-[42px] px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 no-underline"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>{language === 'ar' ? 'احصل على الرمز عبر واتساب الآن' : 'Get My PIN on WhatsApp'}</span>
                    </a>
                  </div>
                )}

                {/* Success Banner */}
                {portalAuthSuccess && (
                  <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 rounded-2xl flex items-center gap-2 text-emerald-800 dark:text-emerald-300 text-xs font-bold">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>{portalAuthSuccess}</span>
                  </div>
                )}

                {/* Primary Submit Button */}
                <button
                  type="submit"
                  disabled={isVerifyingCredentials}
                  className="w-full min-h-[52px] py-3.5 px-6 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 disabled:opacity-50 text-white rounded-2xl text-base font-extrabold transition shadow-lg flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isVerifyingCredentials ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      <span>{language === 'ar' ? 'جاري الفتح...' : 'Opening Portal...'}</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-5 h-5" />
                      <span>{language === 'ar' ? 'دخول إلى بوابة منشأتي' : 'Open My Portal'}</span>
                    </>
                  )}
                </button>
              </form>
            </div>

            {/* Instant WhatsApp Recovery Bar */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="text-center sm:text-start">
                <div className="text-sm font-bold text-slate-900 dark:text-white">
                  {language === 'ar' ? 'نسيت الرمز أو تحتاج رابط دخول مباشر؟' : 'Forgot your PIN or lost your direct link?'}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {language === 'ar' ? 'فريقنا يرسل لك الرابط أو الرمز خلال ثوانٍ' : 'Our support team sends your direct link in seconds'}
                </div>
              </div>
              <a
                href={`https://wa.me/971543056752?text=${encodeURIComponent(
                  `Hello Wingi Support, please send my Client Portal PIN or direct link${clientIdentifierInput ? ` for: ${clientIdentifierInput}` : ''}.`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-2 no-underline shrink-0 whitespace-nowrap"
              >
                <MessageCircle className="w-4 h-4" />
                <span>{language === 'ar' ? 'تواصل عبر واتساب' : 'WhatsApp Help'}</span>
              </a>
            </div>

            <div className="pt-1">
              <TrustedClientsBanner showHeading={true} />
            </div>
          </div>
        ) : activeClient.isFranchise && isFranchiseOverviewMode ? (
          /* FRANCHISE OWNER ALL-BRANCHES UNIFIED DASHBOARD */
          <FranchiseOverviewDashboard
            franchiseName={activeClient.franchiseName || activeClient.name}
            franchiseId={activeClient.franchiseId || activeClient.id}
            branches={franchiseBranches}
            allClients={effectiveClients}
            serviceLogs={effectiveServiceLogs}
            billingRecords={effectiveBillingRecords}
            serviceRequests={serviceRequests}
            clientReports={clientReports}
            language={language}
            onSelectBranch={(branch) => {
              handleSelectBranch(branch);
              setIsFranchiseOverviewMode(false);
              if (typeof window !== 'undefined') {
                sessionStorage.removeItem('wingi_portal_franchise_overview_mode');
                window.history.replaceState({}, '', `?client=${encodeURIComponent(branch.id)}`);
              }
            }}
            onOpenCertificate={(log, branch) => {
              setActiveClient(branch);
              setSelectedCertificateLog(log);
            }}
            onExitFranchise={handleLogout}
          />
        ) : (
          /* FULL LOGGED-IN CUSTOMER DASHBOARD (BRANCH OR INDEPENDENT CLIENT) */
          <div className="space-y-5">
            {/* Clean Facility Header Banner Card (Icon + Client Name send user to Client Home page) */}
            <div className={`${cardClass} p-4 sm:p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3.5 sm:gap-4 w-full max-w-full overflow-hidden`}>
              <div className="flex flex-col gap-2.5 min-w-0 flex-1 w-full">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCertificateLog(null);
                    setShowServiceMenuModal(false);
                    setActiveTab('home');
                    if (typeof window !== 'undefined') {
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }
                  }}
                  title={language === 'ar' ? 'العودة إلى الرئيسية للعميل' : 'Go to Client Home'}
                  className="group flex items-start sm:items-center gap-3 sm:gap-3.5 text-start w-full min-w-0 cursor-pointer rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 transition"
                >
                  <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 group-hover:bg-emerald-100 dark:group-hover:bg-emerald-900/70 group-hover:border-emerald-400 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 transition">
                    <Building2 className="w-5 h-5 sm:w-6 sm:h-6" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                      <h2 className="text-[clamp(1.05rem,4.4vw,1.5rem)] leading-tight font-extrabold text-slate-900 dark:text-white group-hover:text-emerald-700 dark:group-hover:text-emerald-400 tracking-tight break-words [overflow-wrap:anywhere] transition-colors">
                        {language === 'ar' && activeClient.nameAr
                          ? activeClient.nameAr
                          : activeClient.isFranchise && activeClient.branchName
                            ? `${activeClient.name} (${activeClient.branchName})`
                            : activeClient.name}
                      </h2>
                      {activeTab !== 'home' && (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-400 group-hover:underline shrink-0">
                          <Home className="w-3.5 h-3.5" />
                          <span>{language === 'ar' ? 'رئيسية العميل' : 'Client Home'}</span>
                        </span>
                      )}
                    </div>
                  </div>
                </button>

                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 sm:ps-[62px] min-w-0">
                  <span className="break-words [overflow-wrap:anywhere] min-w-0">{activeClient.location}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums whitespace-nowrap">{activeClient.phone}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums whitespace-nowrap">ID: {activeClient.id}</span>
                </div>

                {/* Franchise Branch Switcher (only shown for multi-branch accounts) */}
                {activeClient.isFranchise && franchiseBranches.length > 1 && (
                  <div className="flex items-center gap-2 pt-0.5 sm:ps-[62px] w-full min-w-0">
                    <select
                      id="portal-branch-selector"
                      value={activeClient.id}
                      onChange={(e) => {
                        const match = effectiveClients.find((c) => c.id === e.target.value);
                        if (match) handleSelectBranch(match);
                      }}
                      className="w-full sm:w-auto sm:max-w-[320px] min-w-0 min-h-[42px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 px-3 py-2 rounded-xl focus:outline-none focus:border-emerald-500 cursor-pointer truncate"
                    >
                      {franchiseBranches.map((branch) => (
                        <option key={branch.id} value={branch.id}>
                          {branch.branchName ? `${branch.name} (${branch.branchName})` : branch.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Right Side / Bottom Mobile Row: Notifications + Single Primary Inspector QR CTA */}
              <div className="w-full md:w-auto flex items-center gap-2.5 sm:gap-3 pt-3 md:pt-0 border-t border-slate-100 dark:border-slate-800/80 md:border-t-0 shrink-0">
                <div data-tour="client-notification-bell" className="shrink-0">
                  <ClientNotificationBell
                    client={activeClient}
                    language={language}
                    onNavigateTab={(tab) => setActiveTab(tab as any)}
                    serviceLogs={clientLogs}
                    billingRecords={clientBills}
                  />
                </div>
                <button
                  type="button"
                  data-tour="client-instant-qr"
                  id="btn-instant-qr-compliance"
                  onClick={() => setShowInstantQrModal(true)}
                  className="flex-1 md:flex-initial min-w-0 min-h-[44px] sm:min-h-[48px] px-3.5 sm:px-5 py-2.5 sm:py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl sm:rounded-2xl text-xs sm:text-sm font-extrabold transition cursor-pointer flex items-center justify-center gap-2 shadow-md active:scale-[0.98]"
                >
                  <QrCode className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                  <span className="truncate">{language === 'ar' ? 'رمز QR للمفتش' : 'Show Inspector QR'}</span>
                </button>
              </div>
            </div>

            {/* Live Management Broadcast Announcement Banner for Clients */}
            {activeBroadcasts
              .filter(b => !dismissedBroadcastIds.has(b.id))
              .slice(0, 2)
              .map(b => (
                <div
                  key={b.id}
                  className={`p-4 rounded-2xl border shadow-sm transition-all animate-fade-in flex items-start justify-between gap-3 ${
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
                        <span className="font-mono tabular-nums">{new Date(b.timestamp).toLocaleDateString(language === 'ar' ? 'ar-AE' : 'en-US')}</span>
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

            {/* Always-Visible 5-Tab Navigation Bar (Mobile + Tablet + Desktop, Sticky on Desktop/Tablet) */}
            {(() => {
              const isMoreGroup = ['billing', 'messages', 'overview', 'account', 'feedback', 'report', 'ai_assistant'].includes(activeTab);
              const navItems = [
                { id: 'home' as const, shortLabel: language === 'ar' ? 'الرئيسية' : 'Home', label: language === 'ar' ? 'الرئيسية' : 'Home', icon: Home, active: activeTab === 'home' },
                { id: 'certificates' as const, shortLabel: language === 'ar' ? 'الشهادات' : 'Certs', label: language === 'ar' ? 'الشهادات' : 'Certificates', icon: Award, active: activeTab === 'certificates' || activeTab === 'services', tour: 'client-tab-certificates' },
                { id: 'schedules' as const, shortLabel: language === 'ar' ? 'الزيارات' : 'Visits', label: language === 'ar' ? 'الزيارات' : 'Visits', icon: Calendar, active: activeTab === 'schedules', tour: 'client-tab-schedules' },
                { id: 'request' as const, shortLabel: language === 'ar' ? 'طلب' : 'Request', label: language === 'ar' ? 'طلب خدمة' : 'Request', icon: PlusCircle, active: activeTab === 'request', tour: 'client-tab-request' },
                { id: 'billing' as const, shortLabel: language === 'ar' ? 'المزيد' : 'More', label: language === 'ar' ? 'الفواتير والمزيد' : 'Bills & More', icon: CreditCard, active: isMoreGroup, badge: outstandingInvoicesCount > 0 ? outstandingInvoicesCount : undefined, tour: 'client-tab-billing' }
              ];
              return (
                <div ref={portalTabsBarRef} className="space-y-2.5 no-print md:sticky md:top-[80px] md:z-30">
                  <nav
                    aria-label="Portal Navigation"
                    className="grid grid-cols-5 gap-1 sm:gap-2 p-1 sm:p-1.5 bg-slate-100/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm"
                  >
                    {navItems.map((item) => {
                      const IconComp = item.icon;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          data-tour={item.tour}
                          onClick={() => setActiveTab(item.id)}
                          className={`relative min-h-[46px] px-1 sm:px-3 py-2 sm:py-2.5 rounded-xl text-[11px] sm:text-xs font-bold transition flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 cursor-pointer whitespace-nowrap ${
                            item.active
                              ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 shadow-sm border border-slate-200/80 dark:border-slate-700'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          <div className="relative flex items-center justify-center shrink-0">
                            <IconComp className="w-4 h-4 shrink-0" />
                            {item.badge && (
                              <span className="sm:hidden absolute -top-1.5 -end-2.5 px-1 min-w-[15px] h-4 rounded-md bg-amber-500 text-white text-[9px] font-extrabold font-mono tabular-nums flex items-center justify-center">
                                {item.badge}
                              </span>
                            )}
                          </div>
                          <span className="sm:hidden leading-none truncate max-w-full">{item.shortLabel}</span>
                          <span className="hidden sm:inline">{item.label}</span>
                          {item.badge && (
                            <span className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-extrabold font-mono tabular-nums rounded-md bg-amber-500 text-white">
                              {item.badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </nav>

                  {/* Sub-Navigation Strip for Bills & More Group */}
                  {isMoreGroup && (
                    <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                      {[
                        { id: 'billing' as const, label: language === 'ar' ? 'الفواتير' : 'Invoices', icon: CreditCard },
                        { id: 'messages' as const, label: language === 'ar' ? 'الرسائل' : 'Messages', icon: MessageSquare },
                        { id: 'overview' as const, label: language === 'ar' ? 'العقد' : 'My Contract', icon: FileText },
                        { id: 'account' as const, label: language === 'ar' ? 'الحساب والرمز' : 'Account & PIN', icon: Settings },
                        { id: 'feedback' as const, label: language === 'ar' ? 'التقييم' : 'Rate Visit', icon: Star },
                        { id: 'report' as const, label: language === 'ar' ? 'الإبلاغ عن مشكلة' : 'Report Issue', icon: AlertOctagon },
                        { id: 'ai_assistant' as const, label: language === 'ar' ? 'المساعد المباشر' : '24/7 Help', icon: Headphones }
                      ].map((sub) => {
                        const SubIcon = sub.icon;
                        const isSubActive = activeTab === sub.id;
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => setActiveTab(sub.id)}
                            className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 border ${
                              isSubActive
                                ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-indigo-400'
                            }`}
                          >
                            <SubIcon className="w-3.5 h-3.5 shrink-0" />
                            <span>{sub.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Quick Return to Client Home Bar when viewing any inner card/section */}
                  {activeTab !== 'home' && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('home');
                          if (typeof window !== 'undefined') {
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }
                        }}
                        className="min-h-[40px] px-3.5 py-2 bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 border border-slate-200 dark:border-slate-800 hover:border-emerald-400 text-slate-800 dark:text-slate-100 rounded-xl text-xs font-bold transition flex items-center gap-2 cursor-pointer shadow-xs whitespace-nowrap"
                      >
                        <ArrowLeft className={`w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 ${isRtl ? 'rotate-180' : ''}`} />
                        <span>{language === 'ar' ? 'العودة إلى الرئيسية والبطاقات' : 'Back to Client Home & Cards'}</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* TAB CONTENTS */}
            <div className="text-start">
              {/* NEW 10/10 HOME TAB: 4 BIG PLAIN-LANGUAGE ACTION CARDS */}
              {activeTab === 'home' && (() => {
                const upcoming = getUpcomingVisits();
                const nextVisit = upcoming[0] || null;
                const formattedNextVisit = nextVisit
                  ? parseLocalDate(nextVisit.dateStr).toLocaleDateString(language === 'ar' ? 'ar-AE' : 'en-US', {
                      weekday: 'short',
                      month: 'short',
                      day: 'numeric'
                    })
                  : null;
                const pendingRequestsCount = serviceRequests.filter((r) => r.status === 'pending').length;
                const usingStarterPin = !activeClient.passcode || activeClient.passcode === '1234' || activeClient.passcode === '1111';

                return (
                  <div className="space-y-6 animate-fade-in">
                    {/* Optional Friendly PIN Tip */}
                    {usingStarterPin && (
                      <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/80 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <KeyRound className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
                          <div className="text-sm text-amber-950 dark:text-amber-100">
                            <span className="font-bold">
                              {language === 'ar' ? 'هل تريد رمزاً خاصاً بك؟ ' : 'Want your own 4-digit PIN? '}
                            </span>
                            <span className="text-amber-800 dark:text-amber-300">
                              {language === 'ar'
                                ? 'يمكنك تغيير الرمز الافتراضي في أي وقت.'
                                : 'You can set a private PIN in 10 seconds (optional).'}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveTab('account')}
                          className="min-h-[40px] px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0"
                        >
                          {language === 'ar' ? 'تغيير الرمز' : 'Set My PIN'}
                        </button>
                      </div>
                    )}

                    {/* 4 Big Primary Action Cards */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {/* Card 1: Municipality Certificates & Inspector QR */}
                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-sm flex flex-col justify-between gap-5">
                        <div className="space-y-2">
                          <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                            <Award className="w-6 h-6" />
                          </div>
                          <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                            {language === 'ar' ? 'شهادات البلدية ورمز QR' : 'Municipality Certificates'}
                          </h3>
                          <p className="text-sm text-slate-600 dark:text-slate-400 tabular-nums">
                            {mostRecentLog
                              ? language === 'ar'
                                ? `${clientLogs.length} شهادة جاهزة · آخر تنظيف ${mostRecentLog.originalDate}`
                                : `${clientLogs.length} certificate(s) ready · Last clean ${mostRecentLog.originalDate}`
                              : language === 'ar'
                                ? 'افتح لعرض أحدث شهادة وإبراز رمز QR للمفتش'
                                : 'Open your latest certificate or show QR code to a health inspector'}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => setShowInstantQrModal(true)}
                            className="flex-1 min-h-[44px] px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                          >
                            <QrCode className="w-4 h-4" />
                            <span>{language === 'ar' ? 'رمز QR للمفتش' : 'Inspector QR'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveTab('certificates')}
                            className="flex-1 min-h-[44px] px-4 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <span>{language === 'ar' ? 'كل الشهادات' : 'All Certificates'}</span>
                            <ArrowRight className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
                          </button>
                        </div>
                      </div>

                      {/* Card 2: Next Cleaning Visit */}
                      <button
                        type="button"
                        onClick={() => setActiveTab('schedules')}
                        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-500 rounded-3xl p-6 shadow-sm flex flex-col justify-between gap-5 text-start transition cursor-pointer group"
                      >
                        <div className="space-y-2">
                          <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                            <Calendar className="w-6 h-6" />
                          </div>
                          <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                            {language === 'ar' ? 'موعد التنظيف القادم' : 'Next Cleaning Visit'}
                          </h3>
                          <p className="text-sm font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">
                            {formattedNextVisit
                              ? language === 'ar'
                                ? `الزيارة القادمة: ${formattedNextVisit}`
                                : `Upcoming: ${formattedNextVisit}`
                              : language === 'ar'
                                ? 'لا توجد زيارات مجدولة خلال 30 يوماً'
                                : 'No visits scheduled in the next 30 days'}
                          </p>
                        </div>
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300 group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                          <span>{language === 'ar' ? 'عرض كل المواعيد وسجل الزيارات' : 'See full visit schedule & history'}</span>
                          <ArrowRight className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} />
                        </span>
                      </button>

                      {/* Card 3: Order Cleaning / Emergency Service */}
                      <button
                        type="button"
                        data-tour="client-request-service"
                        onClick={() => setActiveTab('request')}
                        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-500 rounded-3xl p-6 shadow-sm flex flex-col justify-between gap-5 text-start transition cursor-pointer group"
                      >
                        <div className="space-y-2">
                          <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                            <PlusCircle className="w-6 h-6" />
                          </div>
                          <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                            {language === 'ar' ? 'طلب خدمة أو تنظيف طارئ' : 'Request Cleaning / Service'}
                          </h3>
                          <p className="text-sm text-slate-600 dark:text-slate-400 tabular-nums">
                            {pendingRequestsCount > 0
                              ? language === 'ar'
                                ? `لديك ${pendingRequestsCount} طلب قيد المتابعة · اضغط لطلب خدمة جديدة`
                                : `${pendingRequestsCount} request(s) in progress · Tap to request another`
                              : language === 'ar'
                                ? 'اطلب تنظيفاً إضافياً، صيانة شفاطات، أو زيارة طارئة بضغطة واحدة'
                                : 'Book an extra trap suction, hood cleaning, or emergency callout'}
                          </p>
                        </div>
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600 dark:text-indigo-400">
                          <span>{language === 'ar' ? 'تقديم طلب الآن' : 'Order a service'}</span>
                          <ArrowRight className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} />
                        </span>
                      </button>

                      {/* Card 4: Bills & Payments */}
                      <button
                        type="button"
                        onClick={() => setActiveTab('billing')}
                        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-500 rounded-3xl p-6 shadow-sm flex flex-col justify-between gap-5 text-start transition cursor-pointer group"
                      >
                        <div className="space-y-2">
                          <div
                            className={`w-12 h-12 rounded-2xl flex items-center justify-center ${
                              outstandingInvoicesCount > 0
                                ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400'
                                : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            <CreditCard className="w-6 h-6" />
                          </div>
                          <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                            {language === 'ar' ? 'الفواتير والمدفوعات' : 'Bills & Payments'}
                          </h3>
                          <p
                            className={`text-sm font-semibold tabular-nums ${
                              outstandingInvoicesCount > 0
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {outstandingInvoicesCount > 0
                              ? language === 'ar'
                                ? `${outstandingInvoicesCount} فواتير غير مدفوعة · الإجمالي ${outstandingBalance.toLocaleString()} د.إ`
                                : `${outstandingInvoicesCount} unpaid bill(s) · ${outstandingBalance.toLocaleString()} AED due`
                              : language === 'ar'
                                ? 'جميع الفواتير مسددة بالكامل'
                                : 'All paid · No unpaid bills'}
                          </p>
                        </div>
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300 group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                          <span>{language === 'ar' ? 'عرض الفواتير والإيصالات' : 'View invoices & receipts'}</span>
                          <ArrowRight className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} />
                        </span>
                      </button>
                    </div>

                    {/* 4 Simple Secondary Shortcuts */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <button
                        type="button"
                        onClick={() => setShowServiceMenuModal(true)}
                        className="min-h-[56px] p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-500 rounded-2xl text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2.5 cursor-pointer transition"
                      >
                        <BookOpen className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span className="truncate">{language === 'ar' ? 'قائمة الخدمات' : 'Service Menu'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveTab('messages')}
                        className="min-h-[56px] p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-500 rounded-2xl text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2.5 cursor-pointer transition"
                      >
                        <MessageSquare className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span className="truncate">{language === 'ar' ? 'الرسائل والإعلانات' : 'Messages'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveTab('overview')}
                        className="min-h-[56px] p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-500 rounded-2xl text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2.5 cursor-pointer transition"
                      >
                        <FileText className="w-4 h-4 text-slate-600 dark:text-slate-400 shrink-0" />
                        <span className="truncate">{language === 'ar' ? 'تفاصيل العقد' : 'My Contract'}</span>
                      </button>

                      <a
                        href={`https://wa.me/971543056752?text=${encodeURIComponent(
                          `Hello Wingi Support, I need assistance for ${activeClient.name} (ID: ${activeClient.id}).`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[56px] p-3.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 hover:border-emerald-500 rounded-2xl text-xs font-bold text-emerald-800 dark:text-emerald-200 flex items-center gap-2.5 no-underline transition"
                      >
                        <MessageCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="truncate">{language === 'ar' ? 'مساعدة واتساب' : 'WhatsApp Help'}</span>
                      </a>
                    </div>
                  </div>
                );
              })()}
              {activeTab === 'overview' && (
                <div className="grid grid-cols-1 md:grid-cols-12 gap-6 animate-fade-in text-slate-800">
                  
                  {/* Left block - primary subscription card */}
                  <div className={`md:col-span-7 ${cardClass} p-6 rounded-3xl space-y-6`}>
                    <div className="flex justify-between items-start">
                      <div>
                        <h4 className={labelClass}>
                          {language === 'ar' ? 'اتفاقية مستوى الخدمة (SLA)' : 'Service Level Agreement (SLA)'}
                        </h4>
                        <h3 className="text-base font-extrabold mt-1 text-slate-900 font-sans">
                          {language === 'ar' ? 'نطاق عقد SLA' : 'SLA Contract Scope'}
                        </h3>
                      </div>
                      <div className="flex items-center gap-2">
                        {renderTabRefreshButton(language === 'ar' ? 'تحديث العقد' : 'Refresh SLA')}
                        <span className={`px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-widest border ${
                          activeClient.status === 'active' 
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200' 
                            : activeClient.status === 'suspended' 
                              ? 'bg-amber-50 text-amber-700 border-amber-200' 
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}>
                          {activeClient.status === 'active' ? (language === 'ar' ? 'نشط' : 'active') : activeClient.status}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl">
                        <span className={labelClass}>{language === 'ar' ? 'نوع الخدمة' : 'Service Type'}</span>
                        <span className="text-xs font-extrabold text-slate-800 mt-1 block uppercase">{activeClient.serviceType}</span>
                      </div>
                      <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl">
                        <span className={labelClass}>{language === 'ar' ? 'تكرار الزيارات' : 'Visit Frequency'}</span>
                        <span className="text-xs font-extrabold text-slate-800 mt-1 block">{formatClientFrequency(activeClient.frequency, language === 'ar')}</span>
                      </div>
                      <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl">
                        <span className={labelClass}>{language === 'ar' ? 'سعر الخدمة' : 'Service Price Rate'}</span>
                        <span className="text-xs font-black text-emerald-700 mt-1 block font-mono">{(activeClient.pricePerClean || 0).toLocaleString()} {language === 'ar' ? 'د.إ / زيارة' : 'AED / visit'}</span>
                      </div>
                      <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl">
                        <span className={labelClass}>{language === 'ar' ? 'مدة العقد' : 'Contract Duration'}</span>
                        <span className="text-xs font-extrabold text-slate-800 mt-1 block">{activeClient.duration || (language === 'ar' ? '12 شهر' : '12 Months')}</span>
                      </div>
                      <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl">
                        <span className={labelClass}>{language === 'ar' ? 'توقيت الدفع' : 'Payment Timing'}</span>
                        <span className="text-xs font-extrabold text-slate-800 mt-1 block capitalize">{activeClient.paymentTiming === 'prepaid' ? (language === 'ar' ? 'مسبق الدفع' : 'prepaid') : (language === 'ar' ? 'آجل' : 'postpaid')}</span>
                      </div>
                      <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl">
                        <span className={labelClass}>{language === 'ar' ? 'دورة الدفع' : 'Payment Cycle'}</span>
                        <span className="text-xs font-extrabold text-slate-800 mt-1 block capitalize">{activeClient.paymentType === 'monthly' ? (language === 'ar' ? 'شهري' : 'monthly') : activeClient.paymentType}</span>
                      </div>
                      <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl col-span-2">
                        <span className={labelClass}>{language === 'ar' ? 'عدد مصائد الدهون' : 'Grease Traps Registered'}</span>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          <span className="text-xs font-extrabold text-indigo-700 font-mono">
                            {getClientTrapCount(activeClient)} {language === 'ar' ? 'مصائد' : (getClientTrapCount(activeClient) === 1 ? 'Trap' : 'Traps')}
                          </span>
                          {activeClient.trapLabels && activeClient.trapLabels.some(l => l && l.trim()) && activeClient.trapLabels.map((lbl, idx) => (
                            lbl && lbl.trim() ? (
                              <span key={idx} className="text-[9.5px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 px-2 py-0.5 rounded-full">
                                #{idx + 1}: {lbl}
                              </span>
                            ) : null
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Progress representation */}
                    {activeClient.duration === 'No Contract' ? (
                      <div className={`p-4 ${seniorMode ? 'bg-amber-100/20 dark:bg-[#231F1B] border-2 border-amber-300' : 'bg-slate-50 border border-slate-200'} rounded-xl space-y-1 text-center`}>
                        <span className={labelClass}>Contract Status</span>
                        <span className={`${seniorMode ? 'text-sm font-black text-amber-900 dark:text-amber-400' : 'text-xs font-extrabold text-indigo-600'} font-mono block uppercase`}>No Contract (Open-Ended Duration)</span>
                        <p className={descClass}>This subscription continues month-to-month without a fixed-term contract.</p>
                      </div>
                    ) : (
                      <div className="space-y-2 pt-2">
                        <div className="flex justify-between items-center">
                          <span className={labelClass}>Contract Period Status</span>
                          <span className={textMutedClass}>{getContractProgress(activeClient.startDate, activeClient.endDate)}% Elapsed</span>
                        </div>
                        <div className={`w-full ${seniorMode ? 'h-3.5 bg-amber-100/55 dark:bg-[#25211D] border-2 border-amber-300' : 'h-2.5 bg-slate-100 border border-slate-200'} rounded-full overflow-hidden`}>
                          <div 
                            className={`h-full ${seniorMode ? 'bg-amber-600' : 'bg-indigo-600'} rounded-full transition-all duration-500`}
                            style={{ width: `${getContractProgress(activeClient.startDate, activeClient.endDate)}%` }}
                          />
                        </div>
                        <div className={`flex justify-between items-center ${textMutedClass} font-mono`}>
                          <span>Start: {activeClient.startDate || 'N/A'}</span>
                          <span>End: {activeClient.endDate || 'N/A'}</span>
                        </div>
                      </div>
                    )}

                    {/* Contract PDF Copy Attachment */}
                    {activeClient.contractFile ? (
                      <div className="pt-2 space-y-2">
                        <span className={labelClass}>Signed Contract Document</span>
                        <button
                          type="button"
                          onClick={() => {
                            setModalTab('preview');
                            setShowPdfModal(true);
                          }}
                          className={`w-full text-left p-4 ${
                            seniorMode 
                              ? 'bg-amber-50 hover:bg-amber-100/60 dark:bg-[#231F1B] border-2 border-amber-300 dark:border-amber-900' 
                              : 'bg-slate-50 border border-slate-200 hover:bg-slate-100'
                          } rounded-2xl flex items-center justify-between transition cursor-pointer group`}
                        >
                          <div className="flex items-center gap-3">
                            <div className={`w-12 h-12 rounded-xl ${seniorMode ? 'bg-amber-100 border-2 border-amber-300 text-amber-900' : 'bg-rose-50 border border-rose-200 text-rose-600'} flex items-center justify-center shrink-0`}>
                              <FileText className="w-6 h-6" />
                            </div>
                            <div>
                              <span className={`block ${seniorMode ? 'text-sm font-black text-slate-900 dark:text-white' : 'text-xs font-bold text-slate-700'} group-hover:text-indigo-600 transition leading-snug`}>
                                {activeClient.contractFileName || `SLA_Contract_${activeClient.id?.substring(0, 8).toUpperCase() || 'WINGI'}.pdf`}
                              </span>
                              <span className={`block ${textMutedClass} font-mono mt-0.5 font-bold`}>
                                Uploaded Custom Document • Signed
                              </span>
                            </div>
                          </div>
                          <div className={`px-3 py-1.5 ${
                            seniorMode 
                              ? 'bg-amber-200 border-2 border-amber-400 text-amber-950 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-900' 
                              : 'bg-indigo-50 border border-indigo-200 text-indigo-600'
                          } rounded-lg text-xs font-black uppercase tracking-widest transition flex items-center gap-1`}>
                            Open Document <ExternalLink className="w-3.5 h-3.5" />
                          </div>
                        </button>
                      </div>
                    ) : (
                      <div className={`pt-2 p-5 ${seniorMode ? 'bg-amber-50 dark:bg-[#231F1B] border-2 border-amber-300 dark:border-amber-900' : 'bg-slate-50 border border-slate-200'} rounded-2xl text-center text-slate-500 text-xs font-bold leading-normal`}>
                        📂 No contract copy uploaded by the operations manager.
                      </div>
                    )}

                    {/* AI Extracted Contract Terms Toggled with Button */}
                    {activeClient.contractTerms && (
                      <div className="pt-2 space-y-3">
                        <button
                          type="button"
                          onClick={() => setShowContractTerms(!showContractTerms)}
                          className={`${btnSecondaryClass} w-full py-3 px-4 flex items-center justify-center gap-2 select-none font-bold`}
                        >
                          {showContractTerms ? 'Hide Contract Terms' : 'View Contract Terms'}
                          <ChevronDown className={`w-4 h-4 transition-transform duration-300 ${showContractTerms ? 'rotate-180' : ''}`} />
                        </button>

                        {showContractTerms && (
                          <div className={`${
                            seniorMode 
                              ? 'bg-amber-50/50 dark:bg-[#201D1A] border-2 border-amber-300 dark:border-amber-900/80' 
                              : 'bg-indigo-500/5 border border-indigo-500/20'
                          } rounded-2xl p-4 space-y-2 text-left animate-fade-in font-sans`}>
                            <div className={`flex items-center gap-1.5 ${seniorMode ? 'text-amber-900 dark:text-amber-300 text-xs font-black' : 'text-indigo-400 text-[10px]'} uppercase tracking-wider font-mono`}>
                              <FileText className="w-4 h-4" />
                              AI-Analyzed Contract terms
                            </div>
                            <p className={`${seniorMode ? 'text-[#3E3830] dark:text-[#E2DAD1] text-sm font-bold' : 'text-slate-300 text-xs'} leading-relaxed whitespace-pre-line`}>
                              {activeClient.contractTerms}
                            </p>
                          </div>
                        )}
                      </div>
                    )}

                    {activeClient.contractFile && activeClient.contractIsAlreadySigned === false && (
                      <div className={`pt-4 ${seniorMode ? 'border-t-2 border-amber-300' : 'border-t border-slate-200'} space-y-4`}>
                        <div className="flex items-center gap-2">
                          <PenTool className={`w-4 h-4 ${seniorMode ? 'text-amber-800 dark:text-amber-400' : 'text-indigo-400'}`} />
                          <h4 className={labelClass}>
                            Contract E-Signatures Required
                          </h4>
                        </div>

                        {contractSignSuccess && (
                          <div className="p-3.5 bg-emerald-100 dark:bg-emerald-950/40 border-2 border-emerald-400 text-emerald-950 dark:text-emerald-300 text-xs rounded-xl font-bold">
                            {contractSignSuccess}
                          </div>
                        )}
                        {contractSignError && (
                          <div className="p-3.5 bg-rose-100 dark:bg-rose-950/40 border-2 border-rose-400 text-rose-950 dark:text-rose-300 text-xs rounded-xl font-bold">
                            {contractSignError}
                          </div>
                        )}

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          {/* OM Signature Panel */}
                          <div className={`p-4 ${seniorMode ? 'bg-amber-50/50 dark:bg-[#201D1A] border-2 border-amber-300 dark:border-amber-900/85' : 'bg-slate-50 border border-slate-300'} rounded-2xl`}>
                            <span className={labelClass}>
                              1. Operations Manager Signature
                            </span>
                            {activeClient.contractOMSignature ? (
                              <div className="space-y-2 mt-2">
                                <div className={`border rounded-xl p-3 flex items-center justify-center ${seniorMode ? 'bg-white border-amber-300' : 'bg-slate-900 border-slate-800'}`}>
                                  <img 
                                    src={activeClient.contractOMSignature} 
                                    alt="OM Signature" 
                                    className={`max-h-16 object-contain ${seniorMode ? '' : 'invert'}`}
                                    referrerPolicy="no-referrer"
                                  />
                                </div>
                                <span className={`block text-xs font-bold ${seniorMode ? 'text-amber-900 dark:text-amber-300' : 'text-slate-400'}`}>
                                  Signed by: {activeClient.contractOMSigneeName || 'Operations Manager'}
                                </span>
                              </div>
                            ) : (
                              <div className="space-y-3 mt-2">
                                <p className={descClass}>
                                  Operations Manager hasn't signed yet. (Draw below if manager is in-person)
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
                          <div className={`p-4 ${seniorMode ? 'bg-amber-50/50 dark:bg-[#201D1A] border-2 border-amber-300 dark:border-amber-900/85' : 'bg-slate-50 border border-slate-300'} rounded-2xl`}>
                            <span className={labelClass}>
                              2. Client Representative Signature
                            </span>
                            {activeClient.contractClientSignature ? (
                              <div className="space-y-2 mt-2">
                                <div className={`border rounded-xl p-3 flex items-center justify-center ${seniorMode ? 'bg-white border-amber-300' : 'bg-slate-900 border-slate-800'}`}>
                                  <img 
                                    src={activeClient.contractClientSignature} 
                                    alt="Client Signature" 
                                    className={`max-h-16 object-contain ${seniorMode ? '' : 'invert'}`}
                                    referrerPolicy="no-referrer"
                                  />
                                </div>
                                <span className={`block text-xs font-bold ${seniorMode ? 'text-amber-900 dark:text-amber-300' : 'text-slate-400'}`}>
                                  Signed by: {activeClient.contractClientSigneeName}
                                </span>
                              </div>
                            ) : (
                              <div className="space-y-3 mt-2">
                                <SignaturePad
                                  placeholder="Draw Client Signature"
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
                          <button
                            type="button"
                            onClick={handleSubmitContractSignature}
                            disabled={isSavingContractSignatures}
                            className={btnPrimaryClass}
                          >
                            {isSavingContractSignatures ? (
                              <>
                                <div className="animate-spin rounded-full h-4.5 w-4.5 border-b-2 border-white"></div>
                                Recording Signature...
                              </>
                            ) : (
                              <>
                                <Check className="w-5 h-5" /> Submit E-Signature
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Right block - upcoming schedule */}
                  <div className="md:col-span-5 space-y-6">
                    {renderUpcomingSchedule()}

                    <div className="bg-slate-950 p-4 rounded-2xl border border-slate-900 text-center text-[10.5px] text-indigo-400/90 font-mono font-bold leading-relaxed">
                      💡 Need service adjustments or emergency trap pumping? Call Al Ain Dispatch directly: <strong>054 305 6752</strong> or open IT support request.
                    </div>
                  </div>
                </div>
              )}

              {/* Schedules Dedicated Tab */}
              {activeTab === 'schedules' && (
                <div className="space-y-6 animate-fade-in">
                  <div className={`${seniorMode ? 'bg-amber-100 dark:bg-[#1E1B18] border-2 border-amber-300 dark:border-amber-900' : 'bg-gradient-to-r from-indigo-900 via-indigo-800 to-slate-900'} p-6 rounded-3xl text-white shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4`}>
                    <div className="flex items-center gap-3">
                      <div className="p-3 bg-white/10 backdrop-blur-xs rounded-2xl border border-white/20 shrink-0">
                        <Calendar className="w-6 h-6 text-indigo-300" />
                      </div>
                      <div>
                        <h3 className="text-lg font-black uppercase tracking-wide">
                          {language === 'ar' ? 'جدول المواعيد والزيارات الدورية' : 'Service Schedules & Visit Itinerary'}
                        </h3>
                        <p className="text-xs text-indigo-200/80 font-medium">
                          {language === 'ar' 
                            ? 'استعراض مواعيد زيارات الشفط والتنظيف القادمة مع إمكانية طلب تعديل الموعد مباشرة'
                            : 'View upcoming cleaning & pumping visits for your facility with live schedule tracking'}
                        </p>
                      </div>
                    </div>
                    {renderTabRefreshButton(language === 'ar' ? 'تحديث الجدول' : 'Refresh Schedules', 'bg-white/20 hover:bg-white/30 border border-white/30 text-white')}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
                    <div className="md:col-span-7 space-y-6">
                      <div className={`${cardClass} p-6 rounded-3xl space-y-4`}>
                        <h4 className={labelClass}>{language === 'ar' ? 'معلومات العقد والتكرار' : 'Contract & Frequency Details'}</h4>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div className={`p-4 rounded-2xl border ${seniorMode ? 'bg-amber-50 border-amber-300' : 'bg-slate-950 border-slate-900'}`}>
                            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block mb-1">Service Frequency</span>
                            <span className="text-sm font-black text-indigo-400 uppercase font-mono">{formatClientFrequency(activeClient.frequency, language === 'ar')}</span>
                          </div>
                          <div className={`p-4 rounded-2xl border ${seniorMode ? 'bg-amber-50 border-amber-300' : 'bg-slate-950 border-slate-900'}`}>
                            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block mb-1">Service Type</span>
                            <span className="text-sm font-black text-amber-400 uppercase font-mono">{activeClient.serviceType || 'Grease Trap Cleaning'}</span>
                          </div>
                          {getClientTrapCount(activeClient) > 1 && (
                            <div className={`p-4 rounded-2xl border sm:col-span-2 ${seniorMode ? 'bg-amber-50 border-amber-300' : 'bg-slate-950 border-slate-900'}`}>
                              <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block mb-1">
                                {language === 'ar' ? 'عدد مصائد الدهون المسجلة' : 'Registered Grease Traps'}
                              </span>
                              <span className="text-sm font-black text-emerald-400 uppercase font-mono">
                                🛢️ {getClientTrapCount(activeClient)} {language === 'ar' ? 'مصائد دهون' : 'Grease Traps'}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Executed Visit History & Service Logs Section */}
                      <div className={`${cardClass} p-6 rounded-3xl space-y-4`}>
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <HistoryIcon className="w-5 h-5 text-indigo-500" />
                            <h4 className={labelClass}>
                              {language === 'ar' ? 'سجل الزيارات والخدمات المنفذة' : 'Executed Service Visit History & Logs'}
                            </h4>
                          </div>
                          <button
                            type="button"
                            onClick={() => setActiveTab('certificates')}
                            className="text-xs font-mono font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                          >
                            {language === 'ar' ? 'عرض الشهادات والأرشيف الكامل ←' : 'View Full Certificates Archive →'}
                          </button>
                        </div>

                        {clientLogs.length === 0 ? (
                          <div className="p-6 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl space-y-2">
                            <Folder className="w-6 h-6 text-slate-400 mx-auto" />
                            <p className="text-xs text-slate-500 font-mono font-bold">
                              {language === 'ar' ? 'لا توجد سجلات زيارات منفذة سابقة لهذا الحساب حتى الآن' : 'No executed visit logs found for this account.'}
                            </p>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            {sortedLogs.slice(0, 5).map(log => (
                              <div key={log.id} className="p-4 bg-slate-50 dark:bg-slate-950/60 rounded-2xl border border-slate-200/80 dark:border-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div className="space-y-1">
                                  <div className="flex items-center gap-2">
                                    <span className="text-xs font-black font-mono text-slate-800 dark:text-slate-200">WT-LOG-{log.id?.substring(0, 6).toUpperCase()}</span>
                                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 font-black uppercase">
                                      {log.status || 'Done'}
                                    </span>
                                  </div>
                                  <p className="text-xs text-slate-500 font-medium">Executed: <strong className="text-slate-800 dark:text-slate-200">{log.originalDate}</strong> ({log.timeIn || '08:30'} - {log.timeOut || '10:00'})</p>
                                  {log.comments && (
                                    <p className="text-[11px] text-slate-400 italic font-mono truncate max-w-md">"{log.comments}"</p>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedCertificateLog(log);
                                    setActiveTab('certificates');
                                  }}
                                  className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition flex items-center justify-center gap-1.5 self-start sm:self-center cursor-pointer shadow-sm"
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

                    <div className="md:col-span-5 space-y-6">
                      {renderUpcomingSchedule()}
                      <div className="bg-slate-950 p-4 rounded-2xl border border-slate-900 text-center text-[10.5px] text-indigo-400/90 font-mono font-bold leading-relaxed">
                        💡 Need service adjustments or emergency trap pumping? Call Al Ain Dispatch directly: <strong>054 305 6752</strong> or open IT support request.
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {(activeTab === 'certificates' || activeTab === 'services') && (() => {

                const renderLogProofDetails = (log: ServiceLog) => (
                  <div className={`${seniorMode ? 'bg-amber-50 dark:bg-[#201D1A] border-2 border-amber-300 dark:border-amber-900/80' : 'bg-slate-950 border border-slate-900'} p-4 rounded-xl text-left space-y-4 mt-3`}>
                    
                    {/* Technician Reported Grease Trap Issue Alert */}
                    {log.hasIssue && (
                      <div className="p-4 bg-rose-50 dark:bg-rose-950/70 border-2 border-rose-300 dark:border-rose-800 rounded-2xl space-y-2 text-left mb-3 shadow-xs font-sans">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <div className="p-1.5 bg-rose-600 text-white rounded-lg">
                              <AlertTriangle className="w-4 h-4" />
                            </div>
                            <div>
                              <span className="block text-xs font-black uppercase text-rose-900 dark:text-rose-200">
                                Technician Reported Grease Trap Issue
                              </span>
                              <span className="block text-[10px] font-bold text-rose-700 dark:text-rose-300">
                                Action / Attention Recommended
                              </span>
                            </div>
                          </div>
                          <span className="text-[9px] font-mono font-black uppercase px-2.5 py-0.5 rounded-full bg-rose-600 text-white">
                            {(log.issueSeverity || 'HIGH').toUpperCase()} SEVERITY
                          </span>
                        </div>

                        {log.issueTypes && log.issueTypes.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {log.issueTypes.map((type, idx) => (
                              <span key={idx} className="text-[9.5px] font-black bg-rose-100 dark:bg-rose-900/90 text-rose-900 dark:text-rose-100 border border-rose-300 dark:border-rose-700 px-2.5 py-0.5 rounded-md">
                                ⚠️ {type}
                              </span>
                            ))}
                          </div>
                        )}

                        {log.issueDetails && (
                          <p className="text-[11px] text-rose-950 dark:text-rose-100 font-medium leading-relaxed bg-white/80 dark:bg-slate-900/80 p-2.5 rounded-xl border border-rose-200 dark:border-rose-800">
                            {log.issueDetails}
                          </p>
                        )}
                      </div>
                    )}

                    <h4 className={labelClass + ' flex items-center gap-1.5'} style={{ color: '#ffffff' }}>
                      <Activity className={`w-3.5 h-3.5 ${seniorMode ? 'text-amber-800 dark:text-amber-400' : 'text-indigo-500'}`} />
                      Wastewater Disposal & Trap Cleansing Metrics
                    </h4>

                    {/* Visual Before/After mockup frames */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      {/* Before view */}
                      <div className={`${seniorMode ? 'bg-amber-100/30 dark:bg-[#1C1814] border-2 border-amber-300 dark:border-amber-900/60' : 'bg-slate-900/60 border border-slate-800'} rounded-xl p-3.5 space-y-2`}>
                        <div className="flex justify-between items-center text-[9px] font-bold text-slate-400 font-mono">
                          <span className={`flex items-center gap-1 uppercase font-black ${seniorMode ? 'text-amber-950 dark:text-amber-400' : 'text-slate-400'}`}><Camera className="w-3 h-3 text-rose-500" /> BEFORE OPERATION</span>
                          <span className={`font-extrabold ${seniorMode ? 'bg-rose-100 dark:bg-rose-950 text-rose-950 dark:text-rose-300 border border-rose-300' : 'bg-rose-500/10 text-rose-400'} px-1.5 py-0.5 rounded`}>95% FOG Saturated</span>
                        </div>
                        {log.beforePicture ? (() => {
                          const primaryTrap = resolveMediaTrapInfo(log, 'before', log.beforePicture, 0);
                          return (
                            <div 
                              onClick={() => openPhotoGallery(log, log.beforePicture)}
                              className="h-28 bg-slate-950 rounded-lg border border-slate-800 overflow-hidden cursor-zoom-in hover:border-indigo-500 transition relative group"
                            >
                              <img src={log.beforePicture} alt="Before" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                              {primaryTrap.trapNumber && (
                                <span className="absolute top-1.5 left-1.5 bg-indigo-600/95 text-white text-[9px] font-black font-mono px-2 py-0.5 rounded-md shadow">
                                  🛢️ {getTrapShortBadge(primaryTrap.trapNumber, language === 'ar', primaryTrap.trapLabel)}
                                </span>
                              )}
                              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                                <span className="text-[10px] font-extrabold uppercase tracking-wider text-white bg-indigo-600 px-2.5 py-1 rounded-lg">Zoom In 🔍</span>
                              </div>
                            </div>
                          );
                        })() : (
                          <div className={`h-28 ${seniorMode ? 'bg-amber-100/15 border-2 border-amber-200' : 'bg-slate-950/80 border border-slate-800'} rounded-lg flex flex-col items-center justify-center p-3 relative overflow-hidden`}>
                            {seniorMode ? null : <div className="absolute inset-0 bg-gradient-to-b from-rose-950/10 to-amber-950/15 pointer-events-none"></div>}
                            <span className="text-[20px]">🛢️</span>
                            <span className={`text-[9.5px] font-black mt-1 uppercase font-mono tracking-wider ${seniorMode ? 'text-amber-950 dark:text-amber-400' : 'text-rose-300'}`}>Thick Grease Cap</span>
                            <p className={`${seniorMode ? 'text-[10px] text-amber-800 dark:text-amber-400 font-bold' : 'text-[8.5px] text-slate-400'} text-center leading-normal mt-1 max-w-[200px]`}>Solid FOG fat layers fully blocking baffle plate inflow.</p>
                          </div>
                        )}

                        {/* Additional Before Media Uploads */}
                        {log.beforeMedia && log.beforeMedia.length > 0 && (
                          <div className={`space-y-1 mt-2 border-t ${seniorMode ? 'border-amber-300 dark:border-amber-900/60' : 'border-slate-900/60'} pt-2`}>
                            <span className={`text-[8px] uppercase font-mono block ${seniorMode ? 'text-amber-900 dark:text-amber-400 font-bold' : 'text-slate-500'}`}>Additional Photos Uploaded:</span>
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {log.beforeMedia.map((mediaSrc, idx) => {
                                const trapInfo = resolveMediaTrapInfo(log, 'before', mediaSrc, idx);
                                return (
                                  <div 
                                    key={idx}
                                    onClick={() => openPhotoGallery(log, mediaSrc)}
                                    className="w-12 h-12 bg-slate-950 rounded-lg border border-slate-800 overflow-hidden cursor-zoom-in hover:border-indigo-500 transition relative group shrink-0"
                                  >
                                    <img src={mediaSrc} alt={`Before ${idx}`} className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                                    {trapInfo.trapNumber && (
                                      <span className="absolute bottom-0 inset-x-0 bg-indigo-950/90 text-indigo-200 text-[7px] font-black font-mono text-center py-0.5 leading-none">
                                        T#{trapInfo.trapNumber}
                                      </span>
                                    )}
                                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                                      <span className="text-[8px] text-white">🔍</span>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* After view */}
                      <div className={`${seniorMode ? 'bg-amber-100/30 dark:bg-[#1C1814] border-2 border-amber-300 dark:border-amber-900/60' : 'bg-slate-900/60 border border-slate-800'} rounded-xl p-3.5 space-y-2`}>
                        <div className="flex justify-between items-center text-[9px] font-bold text-slate-400 font-mono">
                          <span className={`flex items-center gap-1 uppercase font-black ${seniorMode ? 'text-amber-950 dark:text-amber-400' : 'text-slate-400'}`}><Camera className="w-3 h-3 text-emerald-500" /> AFTER OPERATION</span>
                          <span className={`font-extrabold ${seniorMode ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-950 dark:text-emerald-300 border border-emerald-300' : 'bg-emerald-500/10 text-emerald-400'} px-1.5 py-0.5 rounded`}>0% FOG (Cleared)</span>
                        </div>
                        {log.afterPicture ? (() => {
                          const primaryAfterTrap = resolveMediaTrapInfo(log, 'after', log.afterPicture, 0);
                          return (
                            <div 
                              onClick={() => openPhotoGallery(log, log.afterPicture)}
                              className="h-28 bg-slate-950 rounded-lg border border-slate-800 overflow-hidden cursor-zoom-in hover:border-indigo-500 transition relative group"
                            >
                              <img src={log.afterPicture} alt="After" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                              {primaryAfterTrap.trapNumber && (
                                <span className="absolute top-1.5 left-1.5 bg-emerald-600/95 text-white text-[9px] font-black font-mono px-2 py-0.5 rounded-md shadow">
                                  🛢️ {getTrapShortBadge(primaryAfterTrap.trapNumber, language === 'ar', primaryAfterTrap.trapLabel)}
                                </span>
                              )}
                              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                                <span className="text-[10px] font-extrabold uppercase tracking-wider text-white bg-indigo-600 px-2.5 py-1 rounded-lg">Zoom In 🔍</span>
                              </div>
                            </div>
                          );
                        })() : (
                          <div className={`h-28 ${seniorMode ? 'bg-amber-100/15 border-2 border-amber-200' : 'bg-slate-950/80 border border-slate-800'} rounded-lg flex flex-col items-center justify-center p-3 relative overflow-hidden`}>
                            {seniorMode ? null : <div className="absolute inset-0 bg-gradient-to-b from-emerald-950/10 to-indigo-950/15 pointer-events-none"></div>}
                            <span className="text-[20px]">💧</span>
                            <span className={`text-[9.5px] font-black mt-1 uppercase font-mono tracking-wider ${seniorMode ? 'text-amber-950 dark:text-amber-400' : 'text-emerald-300'}`}>Trap Decanted & Flushed</span>
                            <p className={`${seniorMode ? 'text-[10px] text-amber-800 dark:text-amber-400 font-bold' : 'text-[8.5px] text-slate-400'} text-center leading-normal mt-1 max-w-[200px]`}>Grease siphoned, high-pressure hot water flushed, and deodorized.</p>
                          </div>
                        )}

                        {/* Additional After Media Uploads */}
                        {log.afterMedia && log.afterMedia.length > 0 && (
                          <div className={`space-y-1 mt-2 border-t ${seniorMode ? 'border-amber-300 dark:border-amber-900/60' : 'border-slate-900/60'} pt-2`}>
                            <span className={`text-[8px] uppercase font-mono block ${seniorMode ? 'text-amber-900 dark:text-amber-400 font-bold' : 'text-slate-500'}`}>Additional Photos Uploaded:</span>
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {log.afterMedia.map((mediaSrc, idx) => {
                                const trapInfo = resolveMediaTrapInfo(log, 'after', mediaSrc, idx);
                                return (
                                  <div 
                                    key={idx}
                                    onClick={() => openPhotoGallery(log, mediaSrc)}
                                    className="w-12 h-12 bg-slate-950 rounded-lg border border-slate-800 overflow-hidden cursor-zoom-in hover:border-indigo-500 transition relative group shrink-0"
                                  >
                                    <img src={mediaSrc} alt={`After ${idx}`} className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                                    {trapInfo.trapNumber && (
                                      <span className="absolute bottom-0 inset-x-0 bg-emerald-950/90 text-emerald-200 text-[7px] font-black font-mono text-center py-0.5 leading-none">
                                        T#{trapInfo.trapNumber}
                                      </span>
                                    )}
                                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                                      <span className="text-[8px] text-white">🔍</span>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Signature details */}
                    <div className={`flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pt-3 border-t ${seniorMode ? 'border-amber-300 dark:border-amber-900/60' : 'border-slate-900/60'}`}>
                      <div className="space-y-0.5">
                        <span className={`text-[8.5px] font-mono uppercase block ${seniorMode ? 'text-amber-900 dark:text-amber-400 font-bold' : 'text-slate-500'}`} style={{ color: '#ffffff' }}>Authorized Client Signee</span>
                        <span className={`${seniorMode ? 'text-slate-900 dark:text-white text-sm font-black' : 'text-xs text-slate-300 font-extrabold'} uppercase`} style={{ color: '#ffffff', fontFamily: 'Georgia, serif' }}>
                          {log.isSigned === false ? 'Unsigned Visit' : (log.clientSigneeName || activeClient?.name || 'Site Supervisor')}
                        </span>
                      </div>

                      <div className="space-y-1 sm:text-right shrink-0">
                        <span className={`text-[8.5px] font-mono uppercase block ${seniorMode ? 'text-amber-900 dark:text-amber-400 font-bold' : 'text-slate-500'}`} style={{ color: '#ffffff' }}>Digital Sign-off Stamp</span>
                        {log.clientSignature ? (
                          <div 
                            onClick={() => setLightboxImage(log.clientSignature || null)}
                            className={`h-12 border border-dashed rounded px-3 py-1 bg-white flex items-center justify-center cursor-zoom-in transition ${seniorMode ? 'border-amber-400' : 'border-slate-800'}`}
                          >
                            <img src={log.clientSignature} alt="Signature" className="h-full object-contain" referrerPolicy="no-referrer" />
                          </div>
                        ) : log.isSigned === false ? (
                          <div className={`h-12 border border-dashed rounded px-3 py-1 bg-amber-50 dark:bg-amber-950 flex items-center justify-center ${seniorMode ? 'border-amber-400' : 'border-slate-800'}`}>
                            <span className="text-xs text-amber-800 dark:text-amber-300 font-black font-mono uppercase text-center max-w-[150px] leading-none">
                              {log.unsignedReasonCategory || 'Unsigned'}
                            </span>
                          </div>
                        ) : (
                          <div className={`h-12 border border-dashed rounded px-3 py-1 bg-emerald-50 dark:bg-emerald-950 flex items-center justify-center ${seniorMode ? 'border-emerald-400' : 'border-slate-800'}`}>
                            <span className="text-[10px] text-emerald-800 dark:text-emerald-300 font-black tracking-widest font-mono uppercase">Verified Operational Dispatch</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );

                return (
                  <div className="space-y-6 animate-fade-in">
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
                        className="min-h-[44px] px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center justify-center gap-2 shrink-0 whitespace-nowrap"
                      >
                        <QrCode className="w-4 h-4" />
                        <span>{language === 'ar' ? 'إبراز رمز QR الآن' : 'Show Inspector QR'}</span>
                      </button>
                    </div>
                    
                    {/* Background Syncing State - Animated Loading Circle */}
                    {isSyncingLogs && pastLogs.length === 0 ? (
                      <div className="p-12 bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-3xl flex flex-col items-center justify-center text-center space-y-4 my-4 animate-fade-in shadow-xs">
                        <div className="relative flex items-center justify-center">
                          <Loader2 className="w-10 h-10 text-indigo-600 dark:text-indigo-400 animate-spin shrink-0" />
                          <div className="absolute inset-0 rounded-full border-4 border-indigo-500/20 animate-ping" />
                        </div>
                        <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
                          {language === 'ar' ? 'جاري تحميل سجلات الامتثال الميدانية...' : 'Loading compliance records & certificates...'}
                        </p>
                      </div>
                    ) : (
                      <>
                        {/* MOST RECENT LOG FEATURE - HERO SECTION */}
                        {mostRecentLog && (
                      <div className={`${
                        seniorMode 
                          ? 'bg-amber-50 dark:bg-[#23201C] border-2 border-amber-500 shadow-md' 
                          : 'bg-gradient-to-r from-indigo-950/20 via-slate-900/40 to-indigo-950/10 border-2 border-indigo-500/40'
                      } p-6 rounded-3xl space-y-4 shadow-xl relative overflow-hidden`}>
                        <div className={`absolute top-0 right-0 ${seniorMode ? 'bg-amber-600' : 'bg-indigo-505 bg-indigo-500'} text-white text-[9px] font-black uppercase tracking-widest px-4 py-2 rounded-bl-2xl font-mono flex items-center gap-1 whitespace-nowrap`}>
                          <Sparkles className="w-3.5 h-3.5 text-white" />
                          Most Recent Compliance Service
                        </div>

                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pt-2">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className={labelClass}>CURRENT COMPLIANCE STATUS: ACTIVE & CERTIFIED</span>
                              {activeClient.isFranchise && (
                                <span className={`inline-block ${seniorMode ? 'bg-amber-200 border-2 border-amber-400 text-amber-950' : 'bg-cyan-950/90 text-cyan-400 border border-cyan-800/50'} text-[9px] font-extrabold uppercase px-2 py-0.5 rounded font-mono`}>
                                  Branch: {branchNameForBill(mostRecentLog.clientId || '')}
                                </span>
                              )}
                            </div>
                            <h3 className={fontScaleClass('text-lg font-black tracking-tight', 'text-2xl font-black tracking-tight text-amber-950 dark:text-amber-300')}>WT-LOG-{mostRecentLog.id?.substring(0, 6).toUpperCase()}</h3>
                            <p className={textMutedClass}>Executed on: <strong className={seniorMode ? 'text-amber-900 dark:text-amber-400' : 'text-white'}>{mostRecentLog.originalDate}</strong> at <strong className={seniorMode ? 'text-amber-950 dark:text-amber-300' : 'text-white'}>{mostRecentLog.timeIn || '08:30'}</strong>.</p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2.5">
                            <span className={`px-3.5 py-1.5 ${seniorMode ? 'bg-emerald-100 border-2 border-emerald-400 text-emerald-950 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-900 text-xs' : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[10px]'} font-black uppercase tracking-widest rounded-full font-mono flex items-center gap-1`}>
                              <ShieldCheck className="w-4 h-4 text-emerald-500" />
                              {mostRecentLog.status}
                            </span>
                            {mostRecentLog.status === 'done' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setShowInstantQrModal(true)}
                                  className={`px-3.5 py-2.5 ${seniorMode ? 'bg-emerald-700 hover:bg-emerald-600 border-2 border-emerald-800' : 'bg-emerald-600 hover:bg-emerald-500'} text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer select-none flex items-center gap-1.5 font-mono shadow-md`}
                                  title="Generate Instant QR for Municipal Health Inspectors"
                                >
                                  <QrCode className="w-4 h-4 text-emerald-200" />
                                  <span>{language === 'ar' ? 'رمز QR البلدي' : 'Instant QR'}</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => setSelectedCertificateLog(mostRecentLog)}
                                  className={`px-4 py-2.5 ${seniorMode ? 'bg-amber-600 hover:bg-amber-500 border-2 border-amber-700' : 'bg-indigo-600 hover:bg-indigo-500'} text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer select-none flex items-center gap-1.5 font-mono shadow-md`}
                                >
                                  <FileText className="w-4 h-4" />
                                  View Certificate
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Detailed feedback and specs for most recent */}
                        {mostRecentLog.comments && (
                          <div className={`space-y-1 text-left ${seniorMode ? 'bg-amber-100/30 dark:bg-[#1A1815] border-2 border-amber-300 dark:border-amber-900/60' : 'bg-slate-950/40 border border-slate-900/60'} p-3.5 rounded-xl`}>
                            <span className={labelClass}>Technician Dispatch Feedback</span>
                            <p className={`${seniorMode ? 'text-slate-900 dark:text-[#EFEAE2] text-sm font-bold' : 'text-slate-300 text-xs'} leading-relaxed`}>"{mostRecentLog.comments}"</p>
                          </div>
                        )}

                        {/* Expand/embed proof details by default for the most recent log */}
                        {renderLogProofDetails(mostRecentLog)}
                      </div>
                    )}

                    {/* Certificates Archive Section */}
                    <div className="space-y-3 pt-4">
                      <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b pb-3 ${seniorMode ? 'border-amber-300' : 'border-slate-200'}`}>
                        <div>
                          <h4 className={labelClass}>
                            Compliance Records Archive
                          </h4>
                          <span className={textMutedClass + ' flex items-center gap-1.5'}>
                            {isSyncingLogs && <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600 dark:text-indigo-400 shrink-0" />}
                            {pastLogs.length} Total Logs
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
                          {renderTabRefreshButton(language === 'ar' ? 'تحديث السجلات' : 'Refresh Records')}
                          {/* View Type Switcher */}
                          <div className="flex bg-slate-100 dark:bg-slate-900/60 p-1 rounded-xl border border-slate-200/50 dark:border-slate-800">
                          <button
                            type="button"
                            onClick={() => setLogViewType('detailed')}
                            className={`px-3 py-1.5 rounded-lg text-[10.5px] font-black uppercase tracking-wider transition ${
                              logViewType === 'detailed'
                                ? (seniorMode ? 'bg-amber-600 text-white font-bold' : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-white shadow-sm')
                                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
                            }`}
                          >
                            Detailed View
                          </button>
                          <button
                            type="button"
                            onClick={() => setLogViewType('brief')}
                            className={`px-3 py-1.5 rounded-lg text-[10.5px] font-black uppercase tracking-wider transition ${
                              logViewType === 'brief'
                                ? (seniorMode ? 'bg-amber-600 text-white font-bold' : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-white shadow-sm')
                                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
                            }`}
                          >
                            Brief Logs Tab
                          </button>
                        </div>
                      </div>
                    </div>

                      {/* Date Picking Filters */}
                      {logViewType === 'brief' && (
                        <div className={`p-4 rounded-2xl space-y-3 ${seniorMode ? 'bg-amber-50/50 dark:bg-[#1E1B18] border-2 border-amber-300' : 'bg-slate-50 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-800'}`}>
                          <div className="flex items-center gap-2">
                            <Calendar className={`w-4 h-4 ${seniorMode ? 'text-amber-700' : 'text-indigo-500'}`} />
                            <span className={`text-xs font-black uppercase tracking-wider ${seniorMode ? 'text-[#1E1E1C] dark:text-[#EFEAE2]' : 'text-slate-700 dark:text-slate-300'}`}>
                              Filter Logs by Date Range
                            </span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 items-end">
                            <div className="space-y-1 text-left">
                              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                Start Date
                              </label>
                              <input
                                type="date"
                                value={logStartDate}
                                onChange={(e) => setLogStartDate(e.target.value)}
                                className={`w-full p-2.5 rounded-xl text-xs font-semibold ${
                                  seniorMode 
                                    ? 'bg-[#FCF8F2] dark:bg-[#151311] border-2 border-[#8A7F72] text-[#221F1D] dark:text-[#EFEAE2]' 
                                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                                }`}
                              />
                            </div>
                            <div className="space-y-1 text-left">
                              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                End Date
                              </label>
                              <input
                                type="date"
                                value={logEndDate}
                                onChange={(e) => setLogEndDate(e.target.value)}
                                className={`w-full p-2.5 rounded-xl text-xs font-semibold ${
                                  seniorMode 
                                    ? 'bg-[#FCF8F2] dark:bg-[#151311] border-2 border-[#8A7F72] text-[#221F1D] dark:text-[#EFEAE2]' 
                                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                                }`}
                              />
                            </div>
                            {(logStartDate || logEndDate) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setLogStartDate('');
                                  setLogEndDate('');
                                }}
                                className={`py-2.5 px-4 text-xs font-black uppercase tracking-wider rounded-xl transition-colors cursor-pointer text-center select-none ${
                                  seniorMode 
                                    ? 'bg-amber-100 hover:bg-amber-200 border-2 border-amber-300 text-amber-950 font-bold' 
                                    : 'bg-slate-200 hover:bg-slate-300 text-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-400'
                                }`}
                              >
                                Clear Date Filter
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {pastLogs.length === 0 ? (
                        <div className={`text-center py-10 ${seniorMode ? 'bg-amber-50/10 border-2 border-dashed border-amber-300' : 'bg-slate-50 border border-dashed border-slate-200'} rounded-2xl`}>
                          <Folder className={`w-6 h-6 ${seniorMode ? 'text-amber-700' : 'text-slate-400'} mx-auto`} />
                          <p className={`font-black uppercase tracking-widest mt-1 ${seniorMode ? 'text-xs text-amber-950' : 'text-[10px] text-slate-500'}`}>No additional archive logs</p>
                        </div>
                      ) : logViewType === 'detailed' ? (
                        <div className="space-y-3">
                          {(Object.entries(groupedPastLogs) as [string, ServiceLog[]][]).map(([monthYear, logs]) => {
                            const isMonthExpanded = expandedMonths[monthYear] ?? true;
                            return (
                              <div key={monthYear} className={`${seniorMode ? 'bg-amber-50/45 dark:bg-[#1E1B18] border-2 border-amber-300 dark:border-amber-900/60' : 'bg-slate-50 border border-slate-200'} rounded-2xl overflow-hidden`}>
                                {/* Folder Header */}
                                <button
                                  type="button"
                                  onClick={() => setExpandedMonths(prev => ({ ...prev, [monthYear]: !isMonthExpanded }))}
                                  className={`w-full px-5 py-4 ${seniorMode ? 'bg-amber-100/40 hover:bg-amber-200/50 dark:bg-[#201D1A] dark:hover:bg-[#26211C]' : 'bg-slate-100/40 hover:bg-slate-100/85'} flex items-center justify-between text-left transition select-none cursor-pointer`}
                                >
                                  <div className="flex items-center gap-3">
                                    <div className={`p-2 rounded-lg ${seniorMode ? 'bg-amber-100 border-2 border-amber-300 text-amber-800' : 'bg-indigo-50 border border-indigo-100 text-indigo-500'}`}>
                                      {isMonthExpanded ? <FolderOpen className="w-4 h-4" /> : <Folder className="w-4 h-4" />}
                                    </div>
                                    <div>
                                      <span className={fontScaleClass('text-xs font-extrabold text-slate-800 dark:text-white uppercase tracking-wider', 'text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider')}>{monthYear}</span>
                                      <p className={textMutedClass}>Contains {logs.length} commercial compliance logs</p>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <span className={`text-[9px] ${seniorMode ? 'bg-amber-200 border-2 border-amber-300 text-amber-950' : 'bg-slate-200 text-slate-600'} px-2 py-0.5 rounded font-mono font-bold uppercase`}>ARCHIVE</span>
                                    {isMonthExpanded ? <ChevronUp className="w-4 h-4 text-slate-500" /> : <ChevronDown className="w-4 h-4 text-slate-500" />}
                                  </div>
                                </button>

                                {/* Folder Contents */}
                                {isMonthExpanded && (
                                  <div className={`p-4 ${seniorMode ? 'bg-amber-50/20 dark:bg-[#1C1814] border-t-2 border-amber-300' : 'bg-white border-t border-slate-200'} divide-y divide-slate-200`}>
                                    {logs.map((log) => {
                                      const isLogExpanded = expandedLogId === log.id;
                                      return (
                                        <div key={log.id} className="py-4 first:pt-0 last:pb-0 space-y-3">
                                          <div className="flex items-center justify-between gap-4">
                                            <div className="space-y-0.5">
                                              <span className={labelClass}>Log Reference</span>
                                              <div className="flex flex-wrap items-center gap-2">
                                                <span className={fontScaleClass('text-xs font-bold text-slate-800 dark:text-slate-300 font-mono', 'text-sm font-black text-slate-900 dark:text-white font-mono')}>WT-LOG-{log.id?.substring(0, 6).toUpperCase()}</span>
                                                <span className={textMutedClass}>({log.originalDate})</span>
                                                {activeClient.isFranchise && (
                                                  <span className={`text-[8px] ${seniorMode ? 'bg-amber-200 text-amber-950 border border-amber-300' : 'bg-cyan-50 text-cyan-700 border border-cyan-200'} px-1.5 py-0.5 rounded font-mono font-bold uppercase tracking-wider`}>
                                                    Branch: {branchNameForBill(log.clientId || '')}
                                                  </span>
                                                )}
                                              </div>
                                            </div>

                                            <div className="flex items-center gap-2">
                                              <button
                                                type="button"
                                                onClick={() => setExpandedLogId(isLogExpanded ? null : log.id || '')}
                                                className={`px-3 py-1.5 ${seniorMode ? 'bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/60 dark:hover:bg-amber-950 border-2 border-amber-300 dark:border-amber-900 text-amber-950 dark:text-amber-300 text-xs' : 'bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-600 text-[9.5px]'} font-bold uppercase transition flex items-center gap-1 select-none`}
                                              >
                                                {isLogExpanded ? 'Hide Details' : 'View Details'}
                                                {isLogExpanded ? <ChevronUp className="w-3.5 h-3.5 text-slate-400" /> : <ChevronDown className="w-3.5 h-3.5 text-slate-400" />}
                                              </button>

                                              <button
                                                type="button"
                                                onClick={() => setSelectedCertificateLog(log)}
                                                className={`p-1.5 ${seniorMode ? 'text-amber-800 hover:text-amber-600 dark:text-amber-400 dark:hover:text-amber-300' : 'text-indigo-500 hover:text-indigo-600'} transition`}
                                                title="View certificate"
                                              >
                                                <FileText className="w-5 h-5" />
                                              </button>
                                            </div>
                                          </div>

                                          {/* Log details expansion */}
                                          {isLogExpanded && (
                                            <div className="pt-2 animate-fade-in text-left">
                                              {log.comments && (
                                                <div className={`${seniorMode ? 'bg-amber-100/30 dark:bg-[#1A1815] border-2 border-amber-300 dark:border-amber-900/80' : 'bg-slate-50 border border-slate-200'} p-2.5 rounded-lg mb-2 text-left`}>
                                                  <span className={labelClass}>Technician comments</span>
                                                  <p className={`${seniorMode ? 'text-slate-950 dark:text-[#EFEAE2] text-xs font-bold' : 'text-slate-500 text-[10.5px]'}`}>"{log.comments}"</p>
                                                </div>
                                              )}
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
                          if (logStartDate && log.originalDate < logStartDate) {
                            return false;
                          }
                          if (logEndDate && log.originalDate > logEndDate) {
                            return false;
                          }
                          return true;
                        });

                        return (
                          <div className="space-y-3">
                            {filteredBriefLogs.length === 0 ? (
                              <div className={`text-center py-10 ${seniorMode ? 'bg-amber-50/10 border-2 border-dashed border-amber-300' : 'bg-slate-50 dark:bg-slate-900/10 border border-dashed border-slate-200 dark:border-slate-800'} rounded-2xl`}>
                                <p className={`font-black uppercase tracking-widest ${seniorMode ? 'text-xs text-amber-950 dark:text-amber-300' : 'text-[10px] text-slate-500'}`}>
                                  No compliance logs match the date range
                                </p>
                              </div>
                            ) : (
                              <div className={`overflow-x-auto rounded-2xl border ${
                                seniorMode ? 'border-amber-300' : 'border-slate-200 dark:border-slate-800'
                              }`}>
                                <table className="w-full text-left border-collapse min-w-[500px]">
                                  <thead>
                                    <tr className={`border-b ${
                                      seniorMode 
                                        ? 'bg-amber-100 border-amber-300 text-amber-950 font-black text-xs' 
                                        : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-400 text-[10px] uppercase font-mono font-bold'
                                    }`}>
                                      <th className="p-4">Date</th>
                                      <th className="p-4">Ticket ID</th>
                                      {activeClient.isFranchise && <th className="p-4">Branch</th>}
                                      <th className="p-4">Service Type</th>
                                      <th className="p-4">Status</th>
                                      <th className="p-4 text-right">Actions</th>
                                    </tr>
                                  </thead>
                                  <tbody className={`divide-y ${
                                    seniorMode ? 'divide-amber-300 text-xs text-slate-900 font-bold' : 'divide-slate-200 dark:divide-slate-800 text-xs text-slate-700 dark:text-slate-300'
                                  }`}>
                                    {filteredBriefLogs.map((log) => (
                                      <tr 
                                        key={log.id} 
                                        className={`transition-colors ${
                                          seniorMode 
                                            ? 'hover:bg-amber-50/30' 
                                            : 'hover:bg-slate-50/50 dark:hover:bg-slate-900/20'
                                        }`}
                                      >
                                        <td className="p-4 font-mono font-bold whitespace-nowrap">
                                          {log.originalDate}
                                        </td>
                                        <td className="p-4 font-mono text-[11px] font-bold">
                                          WT-LOG-{log.id?.substring(0, 6).toUpperCase()}
                                        </td>
                                        {activeClient.isFranchise && (
                                          <td className="p-4 font-bold">
                                            {branchNameForBill(log.clientId || '')}
                                          </td>
                                        )}
                                        <td className="p-4 font-semibold uppercase">
                                          {activeClient.serviceType || 'GTC'}
                                        </td>
                                        <td className="p-4">
                                          <span className={`inline-block px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wide border ${
                                            log.status === 'done' 
                                              ? 'bg-green-50 text-green-700 border-green-200' 
                                              : 'bg-amber-50 text-amber-700 border-amber-200'
                                          }`}>
                                            {log.status === 'done' ? 'Completed' : log.status}
                                          </span>
                                        </td>
                                        <td className="p-4 text-right">
                                          <button
                                            type="button"
                                            onClick={() => setSelectedCertificateLog(log)}
                                            className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition-colors cursor-pointer select-none font-mono ${
                                              seniorMode 
                                                ? 'bg-amber-200 hover:bg-amber-300 text-amber-950 border border-amber-400 font-bold' 
                                                : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-600 dark:bg-indigo-950/40 dark:hover:bg-indigo-900/40 dark:text-indigo-400 border border-indigo-200'
                                            }`}
                                          >
                                            View Certificate
                                          </button>
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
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

              {activeTab === 'billing' && (
                <div className="space-y-4 animate-fade-in">
                  {/* Franchise Consolidated/Unified Billing Information */}
                  {activeClient.isFranchise && activeClient.billingResponsible === 'franchise_level' && (
                    <div className={`${seniorMode ? 'bg-amber-50 dark:bg-[#201D1A] border-2 border-amber-300 dark:border-amber-900' : 'bg-slate-900/10 border border-slate-900'} rounded-2xl p-4`}>
                      <h4 className={fontScaleClass('text-xs font-bold text-white uppercase tracking-wider', 'text-sm font-black text-amber-950 dark:text-amber-300 uppercase tracking-wider')}>Unified Franchise Billing Active</h4>
                      <p className={descClass}>Billing is configured at the franchise level. Invoices for all branches are consolidated here under your single login account.</p>
                    </div>
                  )}

                  {activeClient.isFranchise && activeClient.billingResponsible !== 'franchise_level' && (
                    <div className={`flex justify-between items-center ${seniorMode ? 'bg-amber-50 dark:bg-[#201D1A] border-2 border-amber-300 dark:border-amber-900' : 'bg-slate-900/30 border border-slate-900'} rounded-2xl p-4 gap-4`}>
                      <div className="text-left">
                        <h4 className={fontScaleClass('text-xs font-bold text-white uppercase tracking-wider', 'text-sm font-black text-amber-950 dark:text-amber-300 uppercase tracking-wider')}>Multi-Branch Consolidated Billing</h4>
                        <p className={descClass}>Toggle to aggregate invoice statements for all branches of this franchise in one unified view.</p>
                      </div>
                      <label className="relative inline-flex items-center cursor-pointer select-none shrink-0">
                        <input 
                          type="checkbox" 
                          checked={showAllBranchesBills} 
                          onChange={(e) => setShowAllBranchesBills(e.target.checked)}
                          className="sr-only peer"
                        />
                        <div className={`w-10 h-6 ${seniorMode ? 'bg-amber-200 peer-checked:bg-amber-600' : 'bg-slate-800 peer-checked:bg-cyan-600'} peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[4px] after:left-[4px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all`}></div>
                        <span className={`ml-2 text-xs font-black uppercase tracking-wider ${seniorMode ? 'text-amber-950 dark:text-amber-300' : 'text-cyan-400'}`}>Consolidate Invoices</span>
                      </label>
                    </div>
                  )}

                  <div className="flex flex-wrap justify-between items-center gap-2 pb-1">
                    <h3 className={labelClass}>
                      Invoice History & Pay Outstanding Balance
                    </h3>
                    <div className="flex items-center gap-3">
                      {renderTabRefreshButton(language === 'ar' ? 'تحديث الفواتير' : 'Refresh Invoices')}
                      <span className={textMutedClass}>
                        Showing {clientBills.length} Billing Invoices
                      </span>
                    </div>
                  </div>

                  {clientBills.length === 0 ? (
                    <div className={`text-center py-16 ${seniorMode ? 'bg-amber-50/10 border-2 border-dashed border-amber-300' : 'bg-slate-50 border border-dashed border-slate-200'} rounded-3xl space-y-2`}>
                      <CreditCard className={`w-8 h-8 ${seniorMode ? 'text-amber-700' : 'text-slate-400'} mx-auto`} />
                      <p className={`font-black uppercase tracking-widest ${seniorMode ? 'text-sm text-amber-950' : 'text-xs text-slate-500'}`}>No invoices registered</p>
                      <p className={descClass}>Invoice lists are processed by Accounting department upon scheduled clean cycles.</p>
                    </div>
                  ) : (
                    <div className={`${seniorMode ? 'border-2 border-amber-300 bg-amber-50/20 dark:bg-[#1E1B18] dark:border-amber-900/60' : 'border border-slate-200 bg-white'} rounded-2xl overflow-hidden shadow-lg`}>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className={`border-b bg-slate-50 dark:bg-[#201D1A] ${seniorMode ? 'border-amber-300 text-xs text-amber-950 dark:text-amber-300' : 'border-slate-200 text-[9.5px] text-slate-500'} font-black uppercase tracking-widest font-mono`}>
                              <th className="p-4">Reference</th>
                              <th className="p-4">Billing Period</th>
                              <th className="p-4">Due Date</th>
                              <th className="p-4">Paid Date</th>
                              <th className="p-4">Amount Due</th>
                              <th className="p-4">Billing Term</th>
                              <th className="p-4">Status</th>
                              <th className="p-4 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className={`divide-y ${seniorMode ? 'divide-amber-200/50 dark:divide-amber-900/40 text-sm' : 'divide-slate-200 text-xs'} font-medium text-slate-600 dark:text-slate-300`}>
                            {clientBills.map((bill) => (
                              <tr key={bill.id} className={`${seniorMode ? 'hover:bg-amber-100/30 dark:hover:bg-[#23201C] border-b border-amber-100/50 dark:border-amber-900/20' : 'hover:bg-slate-50'} transition`}>
                                <td className="p-4 font-mono">
                                  <div className="flex flex-col gap-0.5">
                                    <span className={`${seniorMode ? 'text-slate-900 dark:text-white font-black' : 'text-slate-700 font-semibold'}`}>WN-INV-{bill.id?.substring(0, 6).toUpperCase()}</span>
                                    {activeClient.isFranchise && (
                                      <span className={`text-[9px] font-black uppercase font-mono tracking-wider ${seniorMode ? 'text-amber-800 dark:text-amber-400' : 'text-cyan-600'}`}>
                                        Branch: {branchNameForBill(bill.clientId || '')}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className={`p-4 uppercase tracking-wider font-black ${seniorMode ? 'text-slate-900 dark:text-amber-200 text-sm' : 'text-slate-800'}`}>
                                  {bill.billingPeriod}
                                </td>
                                <td className="p-4 font-mono text-slate-800 dark:text-slate-300">
                                  {bill.dueDate}
                                </td>
                                <td className={`p-4 font-mono ${seniorMode ? 'text-slate-600 dark:text-slate-400 font-bold' : 'text-slate-400'}`}>
                                  {bill.paidDate || '-'}
                                </td>
                                <td className="p-4 font-mono">
                                  <span className={`block ${seniorMode ? 'text-emerald-800 dark:text-emerald-400 text-sm font-black' : 'text-emerald-500 font-extrabold'}`}>
                                    {bill.amountDue.toLocaleString()} AED
                                  </span>
                                  <span className="block text-[9px] text-slate-400 font-sans font-medium mt-0.5">
                                    Base: {(Math.round((bill.amountDue / 1.05) * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} + VAT: {(Math.round((bill.amountDue - (bill.amountDue / 1.05)) * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  </span>
                                </td>
                                <td className="p-4">
                                  <span className={`px-2.5 py-1 rounded text-[10px] font-black uppercase tracking-widest border inline-block font-mono ${
                                    (bill.paymentType || 'postpaid') === 'prepaid' 
                                      ? seniorMode 
                                        ? 'bg-purple-100 dark:bg-purple-950 border-2 border-purple-300 dark:border-purple-900 text-purple-900 dark:text-purple-300 font-black'
                                        : 'bg-purple-500/10 text-purple-400 border-purple-500/20' 
                                      : seniorMode
                                        ? 'bg-blue-100 dark:bg-blue-950 border-2 border-blue-300 dark:border-blue-900 text-blue-900 dark:text-blue-300 font-black'
                                        : 'bg-blue-500/10 text-blue-400 border-blue-500/20'
                                  }`}>
                                    {bill.paymentType || 'postpaid'}
                                  </span>
                                </td>
                                <td className="p-4">
                                  <span className={`px-2.5 py-1 rounded text-[10px] font-black uppercase tracking-widest border inline-block ${
                                    bill.status === 'paid' 
                                      ? seniorMode 
                                        ? 'bg-emerald-100 dark:bg-emerald-950 border-2 border-emerald-300 dark:border-emerald-900 text-emerald-900 dark:text-emerald-300 font-black'
                                        : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' 
                                      : bill.status === 'late' 
                                        ? seniorMode
                                          ? 'bg-rose-100 dark:bg-rose-950 border-2 border-rose-300 dark:border-rose-900 text-rose-900 dark:text-rose-300 font-black animate-pulse'
                                          : 'bg-rose-500/10 text-rose-400 border-rose-500/20 animate-pulse'
                                        : seniorMode
                                          ? 'bg-amber-100 dark:bg-amber-950 border-2 border-amber-300 dark:border-amber-900 text-amber-950 dark:text-amber-300 font-black'
                                          : 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                                  }`}>
                                    {bill.status}
                                  </span>
                                </td>
                                <td className="p-4 text-right">
                                  {bill.status !== 'paid' ? (
                                    <button
                                      onClick={() => {
                                        setSelectedInvoice(bill);
                                        setPaymentSuccess(false);
                                      }}
                                      className={`px-4 py-2 ${seniorMode ? 'bg-emerald-700 hover:bg-emerald-600 border-2 border-emerald-800 text-xs' : 'bg-emerald-600 hover:bg-emerald-500 text-[9px]'} text-white font-black uppercase tracking-widest rounded-lg transition cursor-pointer select-none shadow-md`}
                                    >
                                      Pay Invoice
                                    </button>
                                  ) : (
                                    <span className={`font-mono font-black ${seniorMode ? 'text-xs text-slate-500' : 'text-[10px] text-slate-400'}`}>Receipt Settled</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}

              

              {activeTab === 'account' && (
                <div className="space-y-6 animate-fade-in">
                  {/* Direct 1-Tap Portal Link Card (Moved cleanly here from header) */}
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
                    <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200">
                      {language === 'ar' ? 'تعديل بيانات المنشأة ورمز الدخول' : 'Edit Account PIN & Site Details'}
                    </h3>
                    <div className="flex items-center gap-3">
                      {renderTabRefreshButton(language === 'ar' ? 'تحديث الحساب' : 'Refresh Details')}
                      <span className="text-xs text-slate-500 font-mono">
                        ID: {activeClient.id}
                      </span>
                    </div>
                  </div>

                  <form onSubmit={handleSaveAccountSettings} className="grid grid-cols-1 md:grid-cols-12 gap-6">
                    {/* Left Form Column */}
                    <div className="md:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 rounded-3xl space-y-6 flex flex-col justify-between shadow-sm">
                      <div className="space-y-4">
                        <h4 className="text-[11px] font-black uppercase tracking-widest text-indigo-600 dark:text-indigo-400 font-mono flex items-center gap-1.5">
                          <Building2 className="w-4 h-4 text-indigo-500" />
                          General Information
                        </h4>

                        {/* Client Name / Establishment */}
                        <div className="space-y-1.5">
                          <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                            Establishment / Business Name <span className="text-rose-500">*</span>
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
                          <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                            Contact Phone Number <span className="text-rose-500">*</span>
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

                        {/* Passcode Security */}
                        <div className="space-y-1.5">
                          <div className="flex justify-between items-center">
                            <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                              Portal Passcode PIN <span className="text-rose-500">*</span>
                            </label>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium font-mono">Exactly 4-digits</span>
                          </div>
                          <div className="relative">
                            <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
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
                              className="w-full min-h-[44px] pl-10 pr-4 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-sm font-mono font-bold tracking-widest focus:border-indigo-500 focus:outline-none transition text-slate-900 dark:text-white"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="space-y-4 pt-4">
                        {/* Status / Feedback messages */}
                        {accountError && (
                          <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 p-3.5 rounded-xl text-xs text-rose-700 dark:text-rose-300 font-medium leading-relaxed flex items-start gap-2">
                            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
                            <span>{accountError}</span>
                          </div>
                        )}

                        {accountSuccess && (
                          <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-3.5 rounded-xl text-xs text-emerald-700 dark:text-emerald-300 font-medium leading-relaxed flex items-start gap-2">
                            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-500" />
                            <span>{accountSuccess}</span>
                          </div>
                        )}

                        {/* Save Button */}
                        <button
                          type="submit"
                          disabled={isSavingAccount}
                          className="w-full min-h-[48px] py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm rounded-xl transition cursor-pointer disabled:opacity-50 select-none text-center shadow-sm flex items-center justify-center gap-2"
                        >
                          {isSavingAccount ? (
                            <>
                              <RefreshCw className="w-4 h-4 animate-spin" />
                              <span>Saving Settings...</span>
                            </>
                          ) : (
                            <>
                              <Check className="w-4 h-4 text-white" />
                              <span>Save Changes</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Right Mapping Column */}
                    <div className="md:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 rounded-3xl space-y-4 shadow-sm">
                      <div className="flex justify-between items-start gap-2">
                        <div>
                          <h4 className="text-[11px] font-black uppercase tracking-widest text-indigo-600 dark:text-indigo-400 font-mono flex items-center gap-1.5">
                            <MapPin className="w-4 h-4 text-indigo-500" />
                            Site Mapping & Geofencing
                          </h4>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                            Double click on the map or drag the pin to set your exact location coordinates.
                          </p>
                        </div>
                        {editLat && editLng && (
                          <span className="text-[11px] bg-slate-100 dark:bg-slate-800 px-2.5 py-1 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300 font-mono shrink-0">
                            {editLat.toFixed(5)}, {editLng.toFixed(5)}
                          </span>
                        )}
                      </div>

                      {/* Service Location Address Text field */}
                      <div className="space-y-1.5">
                        <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                          Physical Address Description <span className="text-rose-500">*</span>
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

                      {/* Embedded GoogleMiniMap */}
                      <div className="h-[280px] rounded-2xl border border-slate-200 overflow-hidden relative shadow-inner">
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

                      <div className="text-[9.5px] text-slate-500 leading-relaxed font-mono bg-slate-50 p-3 rounded-xl border border-slate-200 flex items-start gap-1.5">
                        💡
                        <span>Coordinates are matched in real-time with dispatcher specialised technical teams to optimize route scheduling and compliance inspections at Al Ain site.</span>
                      </div>
                    </div>
                  </form>

                  {/* Pair with Web-Push Background Notifications Module */}
                  <div className="bg-white border border-slate-200 p-6 rounded-3xl space-y-5 text-left animate-fade-in shadow-sm">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <h4 className="text-xs font-black uppercase tracking-widest text-indigo-600 font-mono flex items-center gap-1.5">
                          <Activity className="w-4 h-4 text-indigo-500" />
                          Platform Web-Push Background Notifications
                        </h4>
                        <p className="text-[10.5px] text-slate-600 leading-relaxed max-w-2xl font-medium">
                          Authorize background notifications to receive high-priority alerts regarding scheduled inspections, specialised technical team dispatch progress, and overdue invoices directly on your lockscreen, even when this tab or browser is closed.
                        </p>
                      </div>

                      {/* Status indicator badge */}
                      <div>
                        {isSubscribed ? (
                          <span className="inline-flex items-center gap-1.5 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-widest text-emerald-700 font-mono animate-pulse">
                            <span className="w-2 h-2 rounded-full bg-emerald-500" />
                            Activated
                          </span>
                        ) : !pushSupported ? (
                          <span className="inline-flex items-center gap-1.5 bg-rose-50 border border-rose-200 px-3 py-1.5 rounded-xl text-[10px] font-bold uppercase tracking-widest text-rose-700 font-mono">
                            Unsupported
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 bg-slate-100 border border-slate-300 px-3 py-1.5 rounded-xl text-[10px] font-bold uppercase tracking-widest text-slate-600 font-mono">
                            Deactivated
                          </span>
                        )}
                      </div>
                    </div>

                    {pushSupported ? (
                      <div className="space-y-4">
                        <div className="bg-slate-50 p-4 rounded-2xl space-y-3 border border-slate-200">
                          <div className="flex items-center justify-between text-xs text-slate-500 font-mono">
                            <span>Device Compatibility:</span>
                            <span className="text-slate-800 font-bold">Standard Web Push API Detected</span>
                          </div>
                          <div className="flex items-center justify-between text-xs text-slate-500 font-mono">
                            <span>Browser Permissions:</span>
                            <span className={`font-black uppercase ${
                              pushPermission === 'granted' ? 'text-emerald-700' :
                              pushPermission === 'denied' ? 'text-rose-700 animate-pulse' :
                              'text-slate-500'
                            }`}>
                              {pushPermission}
                            </span>
                          </div>
                        </div>

                        {pushFeedback && (
                          <div className={`p-4 rounded-xl text-xs font-semibold leading-relaxed flex items-start gap-2.5 ${
                            pushFeedback.type === 'success' 
                              ? 'bg-emerald-50 border border-emerald-200 text-emerald-700' 
                              : 'bg-rose-50 border border-rose-200 text-rose-700'
                          }`}>
                            {pushFeedback.type === 'success' ? '✅' : '❌'}
                            <span>{pushFeedback.message}</span>
                          </div>
                        )}

                        <div className="flex flex-col sm:flex-row gap-3">
                          <button
                            type="button"
                            disabled={isSubscribing || isSubscribed}
                            onClick={handleSubscribePush}
                            className={`px-6 py-3.5 border text-white font-extrabold text-xs uppercase tracking-widest rounded-xl transition cursor-pointer select-none text-center shadow-lg hover:shadow-indigo-500/10 animate-fade-in ${seniorMode ? 'bg-indigo-700 hover:bg-indigo-600 border-indigo-800' : 'bg-indigo-600 hover:bg-indigo-500 border-indigo-500'}`}
                          >
                            {isSubscribing ? 'Configuring System...' : isSubscribed ? 'Notifications Activated' : 'Authorize Desktop & Mobile Push'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="bg-rose-50 border border-rose-200 p-4.5 rounded-2xl text-xs text-rose-700 leading-relaxed">
                        ⚠️ Push notifications are not supported on this browser version or hardware context. Ensure your browser is up to date, or use Safari on iOS by adding this applet to your Home Screen first.
                      </div>
                    )}
                  </div>

                  {/* Quick Tour & Device Memory Card for Clients */}
                  <div className="bg-gradient-to-br from-indigo-950/40 via-slate-900 to-purple-950/40 rounded-3xl border border-indigo-500/40 p-6 shadow-sm space-y-4 text-xs text-white">
                    <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
                      <div className="space-y-1">
                        <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-indigo-400">
                          {language === 'ar' ? 'الجولة التعريفيّة لبوابة العميل' : 'Client Portal Walkthrough'}
                        </span>
                        <h4 className="font-black text-white text-sm">
                          {language === 'ar' ? 'دليل استخدام ميزات البوابة على هذا الجهاز' : 'Portal Features Quick Tour'}
                        </h4>
                      </div>
                      <div className="p-2 rounded-xl bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 shrink-0">
                        <Sparkles className="w-4 h-4 text-amber-300" />
                      </div>
                    </div>

                    <p className="text-[11px] text-slate-300 leading-relaxed">
                      {language === 'ar'
                        ? 'تم حفظ حالة تخطي أو إكمال الجولة التعريفيّة على هذا الجهاز تلقائياً حتى لا تظهر لك كإشعار مزعج في كل مرة تسجل فيها الدخول. يمكنك إعادة تشغيلها في أي وقت لمعرفة كيفية متابعة الصهاريج، وتحميل شهادات البلدية، وطلب الخدمات.'
                        : 'Your tour preferences are permanently remembered on this browser/device so it never interrupts your workflow. You can replay the walkthrough anytime to review schedule tracking, QR certificates, and service requests.'}
                    </p>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setIsClientTourForceReplay(true);
                          setIsClientTourOpen(true);
                        }}
                        className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-black text-xs uppercase tracking-wider transition cursor-pointer shadow-md flex items-center justify-center gap-2 active:scale-95"
                      >
                        <Eye className="w-4 h-4 text-amber-300" />
                        <span>{language === 'ar' ? 'إعادة تشغيل الجولة التعريفيّة على هذا الجهاز' : 'Replay Quick Tour on this Device'}</span>
                      </button>

                      <span className="text-[10px] text-emerald-400 font-mono font-bold flex items-center justify-center gap-1.5 bg-emerald-500/10 border border-emerald-500/20 px-3 py-1.5 rounded-xl">
                        <Check className="w-3.5 h-3.5" />
                        <span>{language === 'ar' ? 'الجهاز محفوظ: لا إزعاج تلقائي' : 'Device Remembered: No Popups'}</span>
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* REQUEST A SERVICE TAB VIEW */}
              {activeTab === 'request' && (
                <div className="space-y-6 animate-fade-in text-slate-800">
                  {/* Quick Switcher for Order / Issue / Rating */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab('request')}
                      className="min-h-[40px] px-4 py-2 bg-indigo-600 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <PlusCircle className="w-4 h-4" />
                      <span>{language === 'ar' ? 'طلب خدمة' : 'Order Cleaning'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('report')}
                      className="min-h-[40px] px-4 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-rose-400 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <AlertOctagon className="w-4 h-4 text-rose-500" />
                      <span>{language === 'ar' ? 'الإبلاغ عن مشكلة' : 'Report Issue'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('feedback')}
                      className="min-h-[40px] px-4 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-amber-400 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Star className="w-4 h-4 text-amber-500" />
                      <span>{language === 'ar' ? 'تقييم الخدمة' : 'Rate Last Visit'}</span>
                    </button>
                  </div>

                  {/* Top Header Banner for Request a Service */}
                  <div className={`${cardClass} p-6 rounded-3xl bg-gradient-to-r from-indigo-900/10 via-indigo-600/5 to-slate-900/5 dark:from-indigo-950/40 dark:to-slate-900/60 border border-indigo-200 dark:border-indigo-900 flex flex-col md:flex-row items-start md:items-center justify-between gap-4`}>
                    <div className="space-y-1 text-left">
                      <div className="flex items-center gap-2">
                        <div className="p-2 bg-indigo-600 text-white rounded-xl shadow-xs">
                          <Wrench className="w-5 h-5" />
                        </div>
                        <h3 className="text-lg font-black uppercase tracking-tight text-slate-900 dark:text-white font-sans">
                          {language === 'ar' ? 'طلب خدمة جديدة أو صيانة طارئة' : 'Request a New Service or Emergency Visit'}
                        </h3>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 font-medium max-w-xl">
                        {language === 'ar'
                          ? 'يمكنك تقديم طلب تنظيف إضافي، شفط طوارئ، صيانة وقائية، أو معاينة فنية مباشرة لطاقم عمليات وينجي.'
                          : 'Submit an additional grease trap cleaning, emergency drain jetting, preventive maintenance, or technical inspection request directly to Wingi operations team.'}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {renderTabRefreshButton(language === 'ar' ? 'تحديث الطلبات' : 'Refresh Requests')}
                      <div className="flex items-center gap-2 bg-white dark:bg-slate-900 px-3.5 py-2 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs">
                        <Clock className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                        <div className="text-left">
                          <span className="text-[9px] font-mono text-slate-400 font-bold uppercase block">{language === 'ar' ? 'استجابة العمليات' : 'Operations Response'}</span>
                          <span className="text-xs font-black text-slate-800 dark:text-slate-200">{language === 'ar' ? 'خلال 30 - 60 دقيقة' : 'Within 30-60 mins'}</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Form & Tracking Split Grid */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    
                    {/* Service Request Form Column */}
                    <div className={`lg:col-span-7 ${cardClass} p-6 rounded-3xl space-y-6 text-left shadow-sm`}>
                      <div className="border-b border-slate-200 dark:border-slate-800 pb-4 flex items-center justify-between">
                        <div>
                          <h4 className="text-xs font-black uppercase tracking-widest text-indigo-600 dark:text-indigo-400 font-mono">
                            {language === 'ar' ? 'تفاصيل طلب الخدمة' : 'Service Request Specifications'}
                          </h4>
                          <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                            {language === 'ar' ? 'اختر نوع الخدمة، درجة الأولوية، والموعد المفضل' : 'Select service category, priority tier, and preferred timing'}
                          </p>
                        </div>
                        <span className="text-[9px] bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 px-2.5 py-1 rounded-full font-mono font-bold border border-indigo-200 dark:border-indigo-800">
                          {activeClient.name}
                        </span>
                      </div>

                      <form onSubmit={handleSubmitServiceRequest} className="space-y-5">
                        
                        {/* Service Category Selection */}
                        <div className="space-y-2">
                          <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                            {language === 'ar' ? 'نوع الخدمة المطلوبة' : 'Requested Service Category'} <span className="text-rose-500">*</span>
                          </label>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {(() => {
                              const baseCategories = [
                                { id: 'Grease Trap Cleaning & Pumping', labelEn: 'Grease Trap Cleaning & Pumping', labelAr: 'تنظيف وتفريغ مصيدة الدهون', icon: '🧼' },
                                { id: 'Grease Trap Cleaning & Inside Drainage Maintenance', labelEn: 'Grease Trap & Inside Drainage Maintenance', labelAr: 'تنظيف مصيدة الدهون وصيانة الصرف الداخلي', icon: '🔧' },
                                { id: 'Sewage Unblockage / Maintenance', labelEn: 'Sewage Unblockage / Maintenance', labelAr: 'تسليك وصيانة الصرف الصحي الرئيسي', icon: '🚿' },
                                { id: 'Drainage Maintenance', labelEn: 'Drainage Maintenance', labelAr: 'صيانة شبكات الصرف', icon: '💧' },
                                { id: 'Pest Control', labelEn: 'Pest Control', labelAr: 'مكافحة الآفات والحشرات', icon: '🛡️' },
                                { id: 'Kitchen Hood & Exhaust Degreasing', labelEn: 'Kitchen Hood & Exhaust Degreasing', labelAr: 'تنظيف ومدخنة المطبخ', icon: '🍳' },
                                { id: 'Water Tank Cleaning & Disinfection', labelEn: 'Water Tank Disinfection', labelAr: 'تنظيف وتطهير خزان المياه', icon: '🚰' },
                                { id: 'Emergency Drainage Jetting & Unblocking', labelEn: 'Emergency Drain Unblocking', labelAr: 'شفط وتسليك مجاري الطوارئ', icon: '🚨' },
                                { id: 'Routine Maintenance Inspection', labelEn: 'Routine Preventive Inspection', labelAr: 'فحص وصيانة دورية وقائية', icon: '🛠️' },
                                { id: 'Specialized Chemical Treatment', labelEn: 'Specialized Enzyme Treatment', labelAr: 'معالجة إنزيمية وكيميائية', icon: '🧪' },
                              ];
                              const categories = reqServiceType && !baseCategories.some(c => c.id === reqServiceType)
                                ? [{ id: reqServiceType, labelEn: reqServiceType, labelAr: reqServiceType, icon: '✨' }, ...baseCategories]
                                : baseCategories;
                              return categories.map((cat) => (
                                <button
                                  type="button"
                                  key={cat.id}
                                  onClick={() => setReqServiceType(cat.id)}
                                  className={`p-3 rounded-2xl border text-left transition-all duration-150 cursor-pointer flex items-center gap-3 ${
                                    reqServiceType === cat.id
                                      ? 'bg-indigo-50/90 dark:bg-indigo-950/80 border-indigo-500 text-indigo-950 dark:text-indigo-200 font-extrabold shadow-2xs ring-1 ring-indigo-500'
                                      : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 font-semibold'
                                  }`}
                                >
                                  <span className="text-xl shrink-0">{cat.icon}</span>
                                  <div className="min-w-0">
                                    <span className="block text-xs leading-tight truncate">
                                      {language === 'ar' ? cat.labelAr : cat.labelEn}
                                    </span>
                                  </div>
                                </button>
                              ));
                            })()}
                          </div>
                        </div>

                        {/* Priority Level */}
                        <div className="space-y-2">
                          <label className="block text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                            {language === 'ar' ? 'مستوى الأولوية والاستجابة' : 'Priority Level & Urgency'} <span className="text-rose-500">*</span>
                          </label>
                          <div className="grid grid-cols-3 gap-2.5">
                            {[
                              { id: 'regular', labelEn: 'Standard', labelAr: 'عادي (مجدول)', badgeBg: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300' },
                              { id: 'urgent', labelEn: 'Urgent (24h)', labelAr: 'عاجل (خلال 24 س)', badgeBg: 'bg-amber-50 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border-amber-300' },
                              { id: 'emergency', labelEn: '🚨 Emergency', labelAr: '🚨 طوارئ فورية', badgeBg: 'bg-rose-50 dark:bg-rose-950 text-rose-800 dark:text-rose-300 border-rose-300' },
                            ].map((p) => (
                              <button
                                type="button"
                                key={p.id}
                                onClick={() => setReqPriority(p.id as ServiceRequestPriority)}
                                className={`py-2.5 px-3 rounded-xl border text-center text-xs font-black transition-all cursor-pointer ${
                                  reqPriority === p.id
                                    ? `${p.badgeBg} shadow-xs ring-2 ring-offset-1 ring-indigo-500`
                                    : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 opacity-70 hover:opacity-100'
                                }`}
                              >
                                {language === 'ar' ? p.labelAr : p.labelEn}
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* Date and Time Slot Picker */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div className="space-y-1.5">
                            <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                              {language === 'ar' ? 'التاريخ المطلوب' : 'Preferred Date'} <span className="text-rose-500">*</span>
                            </label>
                            <div className="relative">
                              <Calendar className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                              <input
                                type="date"
                                required
                                min={new Date().toISOString().split('T')[0]}
                                value={reqDate}
                                onChange={(e) => setReqDate(e.target.value)}
                                className="w-full pl-10 pr-4 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold text-slate-800 dark:text-white focus:outline-none focus:border-indigo-500"
                              />
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                              {language === 'ar' ? 'الفترة الزمنية المرجوة' : 'Preferred Time Slot'}
                            </label>
                            <select
                              value={reqTimeSlot}
                              onChange={(e) => setReqTimeSlot(e.target.value)}
                              className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold text-slate-800 dark:text-white focus:outline-none focus:border-indigo-500 cursor-pointer"
                            >
                              <option value="Morning (08:00 - 12:00)">Morning (08:00 - 12:00)</option>
                              <option value="Afternoon (12:00 - 16:00)">Afternoon (12:00 - 16:00)</option>
                              <option value="Evening (16:00 - 20:00)">Evening (16:00 - 20:00)</option>
                              <option value="Night / After Hours (20:00 - 02:00)">Night / After Hours (20:00 - 02:00)</option>
                            </select>
                          </div>
                        </div>

                        {/* Contact Person & Contact Phone */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div className="space-y-1.5">
                            <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                              {language === 'ar' ? 'اسم مسؤول الموقع' : 'Site Contact Person'} <span className="text-rose-500">*</span>
                            </label>
                            <input
                              type="text"
                              required
                              value={reqContactPerson}
                              onChange={(e) => setReqContactPerson(e.target.value)}
                              placeholder="e.g. Mohammed Ali"
                              className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold text-slate-800 dark:text-white focus:outline-none focus:border-indigo-500"
                            />
                          </div>

                          <div className="space-y-1.5">
                            <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                              {language === 'ar' ? 'رقم الهاتف للتواصل' : 'Contact Phone Number'} <span className="text-rose-500">*</span>
                            </label>
                            <input
                              type="tel"
                              required
                              value={reqContactPhone}
                              onChange={(e) => setReqContactPhone(e.target.value)}
                              placeholder="e.g. +971 50 123 4567"
                              className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold text-slate-800 dark:text-white focus:outline-none focus:border-indigo-500 font-mono"
                            />
                          </div>
                        </div>

                        {/* Additional Notes */}
                        <div className="space-y-1.5">
                          <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                            {language === 'ar' ? 'ملاحظات وتوجيهات خاصة' : 'Special Instructions / Site Notes'}
                          </label>
                          <textarea
                            rows={2}
                            value={reqNotes}
                            onChange={(e) => setReqNotes(e.target.value)}
                            placeholder={language === 'ar' ? 'مثال: وجود انسداد طفيف في المصيدة، رمز البوابة الخلفية 4092...' : 'e.g. Minor blockage observed, rear door code 4092, parking key at security...'}
                            className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-medium text-slate-800 dark:text-white focus:outline-none focus:border-indigo-500 resize-none"
                          />
                        </div>

                        {/* Error Banner */}
                        {reqErrorMsg && (
                          <div className="p-3.5 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 rounded-xl text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
                            <AlertCircle className="w-4 h-4 shrink-0 text-rose-500" />
                            <span>{reqErrorMsg}</span>
                          </div>
                        )}

                        {/* Success Banner */}
                        {reqSuccessMsg && (
                          <div className="p-4 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-2xl text-xs text-emerald-800 dark:text-emerald-200 space-y-3">
                            <div className="flex items-center gap-2 font-bold text-sm">
                              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                              <span>{reqSuccessMsg}</span>
                            </div>
                            
                            {submittedReqRef && (
                              <div className="pt-1 flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleSendWhatsAppNotification(submittedReqRef, reqServiceType, reqDate, reqTimeSlot, reqPriority, reqNotes)}
                                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs flex items-center gap-2 shadow-sm transition cursor-pointer"
                                >
                                  <MessageSquare className="w-4 h-4" />
                                  <span>{language === 'ar' ? 'إرسال تفاصيل الطلب عبر واتساب للعمليات' : 'Dispatch Alert via WhatsApp'}</span>
                                </button>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Submit Action Button */}
                        <button
                          type="submit"
                          disabled={isSubmittingReq}
                          className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 active:scale-[0.99] text-white font-extrabold text-xs uppercase tracking-wider rounded-xl transition shadow-md flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                        >
                          {isSubmittingReq ? (
                            <>
                              <RefreshCw className="w-4 h-4 animate-spin" />
                              <span>{language === 'ar' ? 'جاري إرسال الطلب...' : 'Submitting Request...'}</span>
                            </>
                          ) : (
                            <>
                              <Send className="w-4 h-4" />
                              <span>{language === 'ar' ? 'إرسال طلب الخدمة الآن' : 'Submit Service Request Now'}</span>
                            </>
                          )}
                        </button>
                      </form>
                    </div>

                    {/* Service Request Tracking & History Column */}
                    <div className={`lg:col-span-5 ${cardClass} p-6 rounded-3xl space-y-5 text-left shadow-sm flex flex-col`}>
                      <div className="border-b border-slate-200 dark:border-slate-800 pb-3 flex items-center justify-between">
                        <div>
                          <h4 className="text-xs font-black uppercase tracking-widest text-slate-800 dark:text-slate-200 font-mono">
                            {language === 'ar' ? 'سجل ومتابعة الطلبات' : 'Request Tracking History'}
                          </h4>
                          <p className="text-[10px] text-slate-500 font-medium">
                            {language === 'ar' ? 'حالة الطلبات المقدمة مسبقاً' : 'Live status of submitted dispatch requests'}
                          </p>
                        </div>
                        <span className="text-xs font-mono font-bold bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 rounded-full text-slate-600 dark:text-slate-300">
                          {serviceRequests.length}
                        </span>
                      </div>

                      <div className="flex-1 overflow-y-auto max-h-[520px] space-y-3 pr-1">
                        {serviceRequests.length === 0 ? (
                          <div className="text-center py-12 space-y-3 text-slate-400">
                            <Wrench className="w-10 h-10 mx-auto opacity-30 text-indigo-500" />
                            <p className="text-xs font-medium max-w-xs mx-auto">
                              {language === 'ar' ? 'لم تقم بتقديم أية طلبات خدمة حتى الآن.' : 'No service requests submitted yet for this site.'}
                            </p>
                          </div>
                        ) : (
                          serviceRequests.map((req) => (
                            <div
                              key={req.id}
                              className="p-4 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl space-y-2.5 hover:border-slate-300 transition shadow-2xs"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[10px] font-mono font-black text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950 px-2 py-0.5 rounded border border-indigo-200 dark:border-indigo-800">
                                  {req.id}
                                </span>

                                <span className={`text-[9px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-full border ${
                                  req.status === 'completed'
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-300'
                                    : req.status === 'scheduled' || req.status === 'in-progress'
                                    ? 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950 dark:text-indigo-300'
                                    : req.status === 'cancelled'
                                    ? 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400'
                                    : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950 dark:text-amber-300 animate-pulse'
                                }`}>
                                  {req.status === 'pending'
                                    ? (language === 'ar' ? 'قيد المراجعة' : 'Pending Review')
                                    : req.status}
                                </span>
                              </div>

                              <div className="space-y-1">
                                <h5 className="text-xs font-extrabold text-slate-900 dark:text-white leading-tight">
                                  {req.serviceType}
                                </h5>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-slate-500 font-medium">
                                  <span className="flex items-center gap-1">
                                    <Calendar className="w-3 h-3 text-slate-400" />
                                    <span>{req.preferredDate}</span>
                                  </span>
                                  {req.preferredTimeSlot && (
                                    <span className="flex items-center gap-1 font-mono">
                                      <Clock className="w-3 h-3 text-slate-400" />
                                      <span>{req.preferredTimeSlot}</span>
                                    </span>
                                  )}
                                </div>
                              </div>

                              {req.notes && (
                                <p className="text-[10.5px] text-slate-600 dark:text-slate-400 bg-white dark:bg-slate-950 p-2 rounded-xl border border-slate-200 dark:border-slate-800 font-medium italic">
                                  "{req.notes}"
                                </p>
                              )}

                              <div className="pt-1 flex items-center justify-between border-t border-slate-200 dark:border-slate-800 text-[10px] text-slate-400">
                                <span className="font-mono">
                                  {req.createdAt ? new Date(req.createdAt).toLocaleDateString() : ''}
                                </span>

                                <button
                                  type="button"
                                  onClick={() => handleSendWhatsAppNotification(req.id || '', req.serviceType, req.preferredDate, req.preferredTimeSlot || '', req.priority, req.notes || '')}
                                  className="text-emerald-600 hover:text-emerald-700 font-bold flex items-center gap-1 cursor-pointer"
                                >
                                  <MessageSquare className="w-3 h-3" />
                                  <span>{language === 'ar' ? 'متابعة عبر واتساب' : 'WhatsApp Followup'}</span>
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
                            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                            <span>{feedbackSuccessMsg}</span>
                          </div>
                        )}

                        <button
                          type="submit"
                          disabled={isSubmittingFeedback}
                          className="w-full py-3.5 bg-amber-500 hover:bg-amber-600 active:scale-[0.99] text-white font-black text-xs uppercase tracking-wider rounded-xl transition shadow-md flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                        >
                          {isSubmittingFeedback ? (
                            <>
                              <RefreshCw className="w-4 h-4 animate-spin" />
                              <span>{language === 'ar' ? 'جاري إرسال التقييم...' : 'Submitting Feedback...'}</span>
                            </>
                          ) : (
                            <>
                              <Star className="w-4 h-4 fill-white" />
                              <span>{language === 'ar' ? 'إرسال التقييم والملاحظات' : 'Submit Rating & Feedback'}</span>
                            </>
                          )}
                        </button>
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
                        <div className="p-2 bg-rose-600 text-white rounded-xl shadow-xs animate-pulse">
                          <AlertOctagon className="w-5 h-5" />
                        </div>
                        <h3 className="text-lg font-black uppercase tracking-tight text-slate-900 dark:text-white">
                          {language === 'ar' ? 'مركز البلاغات وطوارئ العمليات' : 'Incident Escalation & Emergency Report'}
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
                              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                              <span>{reportSuccessMsg}</span>
                            </div>
                          </div>
                        )}

                        <button
                          type="submit"
                          disabled={isSubmittingReport}
                          className="w-full py-3.5 bg-rose-600 hover:bg-rose-700 active:scale-[0.99] text-white font-black text-xs uppercase tracking-wider rounded-xl transition shadow-md flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                        >
                          {isSubmittingReport ? (
                            <>
                              <RefreshCw className="w-4 h-4 animate-spin" />
                              <span>{language === 'ar' ? 'جاري رفع البلاغ وتنبيه الطوارئ...' : 'Filing Incident & Alerting Emergency Team...'}</span>
                            </>
                          ) : (
                            <>
                              <AlertOctagon className="w-4 h-4" />
                              <span>{language === 'ar' ? 'تقديم البلاغ وإرسال فرقة الاستجابة' : 'Submit Report & Trigger Emergency Response'}</span>
                            </>
                          )}
                        </button>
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
                          {clientReports.length}
                        </span>
                      </div>

                      <div className="flex-1 overflow-y-auto max-h-[500px] space-y-3 pr-1">
                        {clientReports.length === 0 ? (
                          <div className="text-center py-12 space-y-3 text-slate-400">
                            <ShieldCheck className="w-10 h-10 mx-auto text-emerald-500 opacity-60" />
                            <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
                              {language === 'ar' ? 'لا توجد أية بلاغات أو شكاوى مسجلة.' : 'All good! No open incident reports logged.'}
                            </p>
                          </div>
                        ) : (
                          clientReports.map((rep) => (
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
                <div className="space-y-4 animate-fade-in text-slate-800">
                  {/* Top Header */}
                  <div className={`${cardClass} p-5 rounded-3xl bg-gradient-to-r from-indigo-900/20 via-purple-900/10 to-slate-900/20 border border-indigo-200 dark:border-indigo-900 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4`}>
                    <div className="flex items-center gap-3 text-left">
                      <div className="p-3 bg-gradient-to-tr from-indigo-600 to-purple-600 text-white rounded-2xl shadow-md animate-pulse">
                        <Headphones className="w-6 h-6" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-base font-black uppercase tracking-tight text-slate-900 dark:text-white">
                            {language === 'ar' ? 'مكتب خدمات المساعدة المباشرة' : 'Wingi Operations Live Assistance'}
                          </h3>
                          <span className="bg-emerald-500 text-white text-[8px] font-mono font-bold px-2 py-0.5 rounded-full uppercase">
                            Online 24/7
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 font-medium">
                          {language === 'ar'
                            ? 'تحدث مع مكتب المساعدة المباشرة بحدث لغتك الطبيعية (عربي، إنجليزي، أردو، هندي...) لطلب الخدمات، تقديم البلاغات، والاستفسارات!'
                            : 'Speak in any language to book dispatches, register complaints, check invoices, or ask operational queries!'}
                        </p>
                      </div>
                    </div>
                    {renderTabRefreshButton(language === 'ar' ? 'تحديث المساعد' : 'Refresh Chat')}
                  </div>

                  {/* Main Chat Interface */}
                  <div className={`${cardClass} rounded-3xl overflow-hidden flex flex-col h-[600px] border border-slate-200 dark:border-slate-800 shadow-md`}>
                    {/* Message Stream */}
                    <div className="flex-1 p-6 overflow-y-auto space-y-4 bg-slate-50/50 dark:bg-slate-950/50">
                      {chatMessages.map((msg) => (
                        <div
                          key={msg.id}
                          className={`flex items-start gap-3 text-left ${msg.sender === 'user' ? 'flex-row-reverse' : ''}`}
                        >
                          <div className={`w-8 h-8 rounded-2xl flex items-center justify-center shrink-0 text-white shadow-xs font-bold ${
                            msg.sender === 'user' ? 'bg-indigo-600' : 'bg-gradient-to-tr from-indigo-600 to-purple-600'
                          }`}>
                            {msg.sender === 'user' ? <User className="w-4 h-4" /> : <Headphones className="w-4 h-4" />}
                          </div>

                          <div className={`max-w-[80%] space-y-1.5 ${msg.sender === 'user' ? 'text-right' : 'text-left'}`}>
                            <div className={`p-4 rounded-2xl text-xs leading-relaxed font-medium shadow-2xs ${
                              msg.sender === 'user'
                                ? 'bg-indigo-600 text-white rounded-tr-none'
                                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 rounded-tl-none'
                            }`}>
                              <p className="whitespace-pre-wrap">{msg.text}</p>
                              
                              {/* Action execution info badge */}
                              {msg.actionInfo && (
                                <div className="mt-2.5 pt-2 border-t border-indigo-100 dark:border-slate-800 flex items-center gap-2 text-[10px] font-mono font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/80 p-2 rounded-xl">
                                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500" />
                                  <span>{msg.actionInfo.details}</span>
                                </div>
                              )}
                            </div>
                            <span className="text-[9px] font-mono text-slate-400 block px-1">
                              {msg.timestamp}
                            </span>
                          </div>
                        </div>
                      ))}

                      {isAiThinking && (
                        <div className="flex items-center gap-3 text-left">
                          <div className="w-8 h-8 rounded-2xl bg-gradient-to-tr from-indigo-600 to-purple-600 flex items-center justify-center text-white">
                            <Headphones className="w-4 h-4 animate-spin" />
                          </div>
                          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 rounded-2xl text-xs font-mono text-indigo-600 dark:text-indigo-400 flex items-center gap-2">
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            <span>{language === 'ar' ? 'المساعد المباشر يراجع الطلب وتفاصيل الموقع...' : 'Live Assistant processing request & executing actions...'}</span>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Multilingual Quick Prompts Bar */}
                    <div className="p-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2 overflow-x-auto scrollbar-none">
                      {[
                        { ar: '🧼 حجز تنظيف مصيدة الدهون', en: '🧼 Book Grease Trap Cleaning' },
                        { ar: '🚨 طلب تسليك طوارئ', en: '🚨 Request Emergency Jetting' },
                        { ar: '📅 متى موعد الخدمة القادم؟', en: '📅 Next scheduled visit?' },
                        { ar: '⭐ تقديم تقييم 5 نجوم', en: '⭐ Submit 5-Star Feedback' },
                        { ar: '📄 طلب شهادة ومطابقة بلدي', en: '📄 Request Compliance Certificate' }
                      ].map((prompt, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => handleSendAiMessage(language === 'ar' ? prompt.ar : prompt.en)}
                          className="px-3 py-1.5 bg-slate-100 hover:bg-indigo-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition cursor-pointer border border-slate-200 dark:border-slate-700"
                        >
                          {language === 'ar' ? prompt.ar : prompt.en}
                        </button>
                      ))}
                    </div>

                    {/* Chat Input Bar */}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleSendAiMessage();
                      }}
                      className="p-3.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
                    >
                      <input
                        type="text"
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        placeholder={
                          language === 'ar'
                            ? 'اكتب طلبك أو استفسارك بأي لغة (عربي، إنجليزي، أردو...)'
                            : 'Type your message in any language (English, Arabic, Urdu, Hindi...)'
                        }
                        className="flex-1 px-4 py-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl text-xs font-medium text-slate-800 dark:text-white focus:outline-none focus:border-indigo-500"
                      />
                      <button
                        type="submit"
                        disabled={!chatInput.trim() || isAiThinking}
                        className="px-5 py-3 bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white font-extrabold text-xs uppercase tracking-wider rounded-2xl transition shadow-md flex items-center gap-2 cursor-pointer disabled:opacity-50"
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
                <div className="space-y-4 animate-fade-in text-slate-800">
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

      {/* Mobile Fixed Thumb-Zone Bottom Navigation Bar (Always Visible on Mobile) */}
      {activeClient && !isFranchiseOverviewMode && (
        <nav
          aria-label="Mobile Portal Navigation"
          className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 no-print shadow-lg"
        >
          <div className="grid grid-cols-5 h-16">
            {[
              { id: 'home' as const, label: language === 'ar' ? 'الرئيسية' : 'Home', icon: Home, active: activeTab === 'home' },
              { id: 'certificates' as const, label: language === 'ar' ? 'الشهادات' : 'Certs', icon: Award, active: activeTab === 'certificates' || activeTab === 'services' },
              { id: 'schedules' as const, label: language === 'ar' ? 'الزيارات' : 'Visits', icon: Calendar, active: activeTab === 'schedules' },
              { id: 'request' as const, label: language === 'ar' ? 'طلب' : 'Request', icon: PlusCircle, active: activeTab === 'request' },
              {
                id: 'billing' as const,
                label: language === 'ar' ? 'المزيد' : 'More',
                icon: CreditCard,
                active: ['billing', 'messages', 'overview', 'account', 'feedback', 'report', 'ai_assistant'].includes(activeTab),
                badge: outstandingInvoicesCount > 0 ? outstandingInvoicesCount : undefined
              }
            ].map((item) => {
              const MIcon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className={`relative flex flex-col items-center justify-center gap-1 min-h-[44px] transition cursor-pointer ${
                    item.active
                      ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                      : 'text-slate-500 dark:text-slate-400 font-medium'
                  }`}
                >
                  <div className="relative">
                    <MIcon className="w-5 h-5" />
                    {item.badge && (
                      <span className="absolute -top-1.5 -end-2.5 px-1 min-w-[16px] h-4 rounded-full bg-amber-500 text-white text-[9px] font-extrabold font-mono flex items-center justify-center">
                        {item.badge}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] leading-none whitespace-nowrap">{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* SECURE ONLINE INVOICE CHECKOUT MODAL */}
      {selectedInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-fade-in">
          <div className={`${seniorMode ? 'bg-[#FCF8F2] dark:bg-[#1C1A17] border-4 border-amber-400 dark:border-amber-900 text-slate-950 dark:text-white' : 'bg-slate-900 border border-slate-800 text-white'} rounded-3xl overflow-hidden shadow-2xl max-w-md w-full p-6 md:p-8 space-y-6 text-left`}>
            <div className="flex justify-between items-start">
              <div>
                <span className={`text-[8.5px] font-black uppercase tracking-widest font-mono flex items-center gap-1 ${seniorMode ? 'text-amber-800 dark:text-amber-400 text-xs font-black' : 'text-indigo-400'}`}>
                  <CreditCard className="w-3.5 h-3.5" />
                  Secure SSL Checkout
                </span>
                <h3 className={`font-black mt-1 ${seniorMode ? 'text-slate-950 dark:text-white text-lg' : 'text-base text-white'}`}>Settle Service Invoice</h3>
                <p className={`text-[10px] font-mono mt-0.5 ${seniorMode ? 'text-slate-800 dark:text-slate-300 text-xs font-bold' : 'text-slate-400 font-semibold'}`}>
                  Ref: WN-INV-{selectedInvoice.id?.substring(0, 6).toUpperCase()}
                </p>
              </div>
              <button
                onClick={() => setSelectedInvoice(null)}
                className={`p-1.5 rounded-lg cursor-pointer transition ${seniorMode ? 'bg-amber-200 hover:bg-amber-300 dark:bg-[#2D2924] text-amber-950 dark:text-[#EFEAE2]' : 'bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-455 hover:text-white'}`}
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            {!paymentSuccess ? (
              <form onSubmit={handlePayInvoice} className="space-y-4">
                <div className={`p-4 rounded-2xl ${seniorMode ? 'bg-amber-100/60 dark:bg-[#25221F] border-2 border-amber-300 dark:border-amber-900' : 'bg-slate-950/60 border border-slate-900'}`}>
                  <div className="flex items-center justify-between">
                    <span className={`text-xs font-semibold ${seniorMode ? 'text-amber-950 dark:text-amber-300 text-sm font-black' : 'text-slate-400'}`}>Total Amount Due (Tax Included)</span>
                    <span className={`text-lg font-black font-mono ${seniorMode ? 'text-emerald-800 dark:text-emerald-400 text-xl' : 'text-emerald-400'}`}>
                      {selectedInvoice.amountDue.toLocaleString()} AED
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-[10px] font-mono text-slate-400 mt-1 pt-1 border-t border-slate-800/40">
                    <span>Base: {(Math.round((selectedInvoice.amountDue / 1.05) * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED</span>
                    <span>+ 5% VAT: {(Math.round((selectedInvoice.amountDue - (selectedInvoice.amountDue / 1.05)) * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED</span>
                  </div>
                </div>

                {/* Cardholder Input */}
                <div className="space-y-1.5">
                  <label className={`text-[9px] font-extrabold uppercase tracking-wider font-mono ${seniorMode ? 'text-amber-950 dark:text-amber-300 text-xs font-black' : 'text-slate-400'}`}>
                    Cardholder Name
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Ahmed Hussein"
                    value={cardName}
                    onChange={(e) => setCardName(e.target.value)}
                    className={`w-full px-3.5 py-3 rounded-xl focus:border-indigo-500 focus:outline-none transition ${
                      seniorMode 
                        ? 'bg-white dark:bg-[#282522] border-2 border-amber-300 dark:border-amber-900 text-slate-950 dark:text-[#EFEAE2] text-sm font-black placeholder:text-slate-400' 
                        : 'bg-slate-950 border border-slate-800 text-white text-xs placeholder:text-slate-700'
                    }`}
                  />
                </div>

                {/* Card Number Input */}
                <div className="space-y-1.5">
                  <label className={`text-[9px] font-extrabold uppercase tracking-wider font-mono ${seniorMode ? 'text-amber-950 dark:text-amber-300 text-xs font-black' : 'text-slate-400'}`}>
                    Card Number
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
                      const parts = [];
                      for (let i = 0, len = match.length; i < len; i += 4) {
                        parts.push(match.substring(i, i + 4));
                      }
                      if (parts.length > 0) {
                        setCardNumber(parts.join(' '));
                      } else {
                        setCardNumber(v);
                      }
                    }}
                    className={`w-full px-3.5 py-3 rounded-xl font-mono focus:border-indigo-500 focus:outline-none transition ${
                      seniorMode 
                        ? 'bg-white dark:bg-[#282522] border-2 border-amber-300 dark:border-amber-900 text-slate-950 dark:text-[#EFEAE2] text-sm font-black placeholder:text-slate-400' 
                        : 'bg-slate-950 border border-slate-800 text-white text-xs placeholder:text-slate-700'
                    }`}
                  />
                </div>

                {/* Expiry and CVV */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className={`text-[9px] font-extrabold uppercase tracking-wider font-mono ${seniorMode ? 'text-amber-950 dark:text-amber-300 text-xs font-black' : 'text-slate-400'}`}>
                      Expiry Date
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
                      className={`w-full px-3.5 py-3 rounded-xl font-mono text-center focus:border-indigo-500 focus:outline-none transition ${
                        seniorMode 
                          ? 'bg-white dark:bg-[#282522] border-2 border-amber-300 dark:border-amber-900 text-slate-950 dark:text-[#EFEAE2] text-sm font-black placeholder:text-slate-400' 
                          : 'bg-slate-950 border border-slate-800 text-white text-xs placeholder:text-slate-700'
                      }`}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className={`text-[9px] font-extrabold uppercase tracking-wider font-mono ${seniorMode ? 'text-amber-950 dark:text-amber-300 text-xs font-black' : 'text-slate-400'}`}>
                      CVV Code
                    </label>
                    <input
                      type="password"
                      required
                      maxLength={3}
                      placeholder="***"
                      value={cardCvv}
                      onChange={(e) => setCardCvv(e.target.value.replace(/[^0-9]/gi, ''))}
                      className={`w-full px-3.5 py-3 rounded-xl font-mono text-center focus:border-indigo-500 focus:outline-none transition ${
                        seniorMode 
                          ? 'bg-white dark:bg-[#282522] border-2 border-amber-300 dark:border-amber-900 text-slate-950 dark:text-[#EFEAE2] text-sm font-black placeholder:text-slate-400' 
                          : 'bg-slate-950 border border-slate-800 text-white text-xs placeholder:text-slate-700'
                      }`}
                    />
                  </div>
                </div>

                <div className={`text-[9.5px] leading-relaxed font-mono p-3 rounded-xl flex items-start gap-1.5 mt-2 ${
                  seniorMode 
                    ? 'text-amber-950 dark:text-amber-300 text-xs font-bold bg-amber-100/50 dark:bg-[#25221F] border-2 border-amber-200 dark:border-amber-900/60' 
                    : 'text-slate-455 bg-slate-950/20 border border-slate-800/40'
                }`}>
                  <span className="text-emerald-400">🛡️</span>
                  <span>SSL encrypted banking channel. Funds will instantly clear the ledger. No processing surcharges applicable in Al Ain region.</span>
                </div>

                <button
                  type="submit"
                  disabled={isPaying}
                  className={`w-full py-4 rounded-xl transition cursor-pointer select-none text-center flex items-center justify-center gap-1.5 ${
                    seniorMode 
                      ? 'bg-emerald-700 hover:bg-emerald-600 text-sm font-black border-2 border-emerald-900 text-white shadow-md shadow-emerald-700/25' 
                      : 'bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 text-white font-extrabold text-xs uppercase tracking-widest shadow-lg shadow-emerald-600/20'
                  }`}
                >
                  {isPaying ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Securing Clearance Auth...</span>
                    </>
                  ) : (
                    <span>Authorize Secure Payment</span>
                  )}
                </button>
              </form>
            ) : (
              /* SUCCESS STATE DISPLAY */
              <div className="py-8 flex flex-col items-center text-center space-y-4 animate-fade-in">
                <div className="w-16 h-16 bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 rounded-full flex items-center justify-center">
                  <CheckCircle2 className="w-8 h-8 text-emerald-400" />
                </div>
                <div className="space-y-1.5">
                  <h4 className={`font-black ${seniorMode ? 'text-lg text-slate-950 dark:text-white' : 'text-base text-white'}`}>Payment Completed Successfully!</h4>
                  <p className={`max-w-xs leading-relaxed ${seniorMode ? 'text-sm text-slate-800 dark:text-slate-300 font-bold' : 'text-xs text-slate-400'}`}>
                    Your invoice balance has been cleared in our central database in real-time. A digital receipt has been appended to your commercial account record.
                  </p>
                </div>
                
                <div className={`p-4 rounded-2xl w-full text-xs font-mono space-y-1.5 text-left border ${
                  seniorMode 
                    ? 'bg-white dark:bg-[#25221F] border-2 border-amber-300 dark:border-amber-900 text-slate-950 dark:text-[#EFEAE2] text-sm' 
                    : 'bg-slate-950 border border-slate-900 text-slate-400'
                }`}>
                  <div className="flex justify-between">
                    <span>Amount Settled:</span>
                    <span className={`${seniorMode ? 'text-slate-950 dark:text-white font-black' : 'text-white'} font-bold`}>{selectedInvoice.amountDue.toLocaleString()} AED</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Reference Token:</span>
                    <span className="text-emerald-500 dark:text-emerald-400 font-bold">WN-PAY-{Math.floor(100000 + Math.random() * 900000)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Receipt Date:</span>
                    <span className={seniorMode ? 'text-slate-950 dark:text-white font-bold' : 'text-white'}>{new Date().toISOString().split('T')[0]}</span>
                  </div>
                </div>

                <button
                  onClick={() => {
                    setSelectedInvoice(null);
                    setPaymentSuccess(false);
                  }}
                  className={`px-6 py-3 rounded-xl transition cursor-pointer select-none font-bold uppercase tracking-widest ${
                    seniorMode 
                      ? 'bg-amber-200 hover:bg-amber-300. dark:bg-[#2D2924] border-2 border-amber-300 dark:border-amber-900 text-amber-950 dark:text-[#EFEAE2] text-xs font-black' 
                      : 'bg-slate-950 hover:bg-slate-800 border border-slate-800 text-[10px] text-slate-300'
                  }`}
                >
                  Close Receipt View
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* PRINTABLE DISPOSAL COMPLIANCE CERTIFICATE MODAL */}
      {selectedCertificateLog && activeClient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 overflow-y-auto animate-fade-in print:p-0 print:bg-white print:backdrop-blur-none">
          <div className="flex flex-col max-h-[95vh] w-full max-w-4xl bg-white border border-slate-100 rounded-3xl shadow-2xl overflow-hidden print:shadow-none print:border-none print:max-h-none print:bg-white print:text-black">
            
            {/* Control Bar (no-print) */}
            <div className="px-6 py-4 bg-slate-950 text-white flex items-center justify-between border-b border-slate-900 no-print shrink-0 font-sans">
              <div className="flex items-center gap-2">
                <Award className="w-4.5 h-4.5 text-indigo-400" />
                <span className="text-[10px] font-black uppercase tracking-widest font-mono">DISPOSAL CERTIFICATE</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {/* Direct 1-Tap PDF Download (iOS & Android Compatible) */}
                <button
                  type="button"
                  onClick={async () => {
                    const filename = `Municipal_Certificate_${activeClient.name.replace(/[^a-zA-Z0-9]/g, '_')}_${selectedCertificateLog.originalDate || 'clean'}.pdf`;
                    await downloadElementAsPdf('certificate-print-area', filename);
                  }}
                  className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black uppercase tracking-wider rounded-lg transition cursor-pointer select-none flex items-center gap-1.5 shadow-sm"
                  title="Direct Download PDF formatted for iOS and Android devices"
                >
                  <Download className="w-3.5 h-3.5 text-white" />
                  <span>{language === 'ar' ? 'تحميل PDF (آيفون وأندرويد)' : 'Download PDF (iOS/Android)'}</span>
                </button>

                {/* Instant QR Verification Modal Trigger */}
                <button
                  type="button"
                  onClick={() => setShowInstantQrModal(true)}
                  className="px-3.5 py-1.5 bg-emerald-800 hover:bg-emerald-700 text-emerald-200 text-[10px] font-black uppercase tracking-wider rounded-lg transition cursor-pointer select-none flex items-center gap-1.5 shadow-sm border border-emerald-600"
                  title="Open Municipal QR Verification Code"
                >
                  <QrCode className="w-3.5 h-3.5 text-emerald-300" />
                  <span>QR Code</span>
                </button>

                {/* View Document in Browser / Mobile View */}
                <button
                  onClick={() => {
                    const printElem = document.getElementById('certificate-print-area');
                    if (!printElem) return;
                    const docWin = window.open('', '_blank');
                    if (docWin) {
                      docWin.document.write(`
                        <!DOCTYPE html>
                        <html dir="${language === 'ar' ? 'rtl' : 'ltr'}">
                          <head>
                            <base href="${window.location.origin}/" />
                            <title>Certificate - ${activeClient.name}</title>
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
                                <div class="flex items-center gap-2">
                                  <button onclick="if(window.history.length > 1){window.history.back();}else{window.close();}" class="px-3.5 py-2 bg-slate-700 hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer flex items-center gap-1.5 transition active:scale-95">
                                    <span>←</span>
                                    <span>${language === 'ar' ? 'رجوع' : 'Back'}</span>
                                  </button>
                                  <button onclick="window.close()" class="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer flex items-center gap-1.5 transition active:scale-95">
                                    <span>✕</span>
                                    <span>${language === 'ar' ? 'إغلاق المستند' : 'Close Document'}</span>
                                  </button>
                                </div>
                                <h1 class="text-xs sm:text-sm font-extrabold text-slate-900 hidden md:block">🛡️ Official Municipal Certificate Document</h1>
                                <div class="flex items-center gap-2">
                                  {/* Share Button & Dropdown */}
                                  <div class="relative inline-block text-left no-print">
                                    <button type="button" onclick="document.getElementById('share-dropdown').classList.toggle('hidden')" class="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer flex items-center gap-1.5 transition active:scale-95">
                                      <span>📤</span>
                                      <span>${language === 'ar' ? 'مشاركة' : 'Share'}</span>
                                    </button>
                                    <div id="share-dropdown" class="hidden absolute ${language === 'ar' ? 'left-0' : 'right-0'} mt-2 w-72 bg-slate-900 border border-slate-700 text-white rounded-2xl shadow-2xl p-2.5 z-50 text-xs">
                                      <div class="px-3 py-1.5 border-b border-slate-800 font-extrabold text-slate-300 flex items-center justify-between text-xs">
                                        <span>${language === 'ar' ? 'حفظ ومشاركة ملف المستند (PDF):' : 'Save & Share Document (PDF):'}</span>
                                        <button onclick="document.getElementById('share-dropdown').classList.add('hidden')" class="text-slate-400 hover:text-white cursor-pointer">&times;</button>
                                      </div>
                                      <button onclick="window.print();" class="w-full flex items-center gap-2.5 px-3 py-2.5 hover:bg-emerald-600/20 text-slate-200 hover:text-emerald-400 rounded-xl transition cursor-pointer text-left rtl:text-right">
                                        <span class="text-base">💾</span>
                                        <div>
                                          <div class="font-bold text-xs">${language === 'ar' ? 'حفظ كملف PDF في جهازك' : 'Save as PDF File to Device'}</div>
                                          <div class="text-[10px] text-slate-400">${language === 'ar' ? 'حفظ ملف المستند في المجلد أو الموقع المحدد' : 'Download and save PDF to your chosen folder'}</div>
                                        </div>
                                      </button>
                                      <button onclick="window.print(); setTimeout(() => window.open('https://drive.google.com/drive/u/0/my-drive', '_blank'), 1000);" class="w-full flex items-center gap-2.5 px-3 py-2.5 hover:bg-amber-600/20 text-slate-200 hover:text-amber-400 rounded-xl transition cursor-pointer text-left rtl:text-right">
                                        <span class="text-base">📁</span>
                                        <div>
                                          <div class="font-bold text-xs">Google Drive</div>
                                          <div class="text-[10px] text-slate-400">${language === 'ar' ? 'حفظ كـ PDF ورفع في مجلد جوجل درايف' : 'Save as PDF & upload to Google Drive'}</div>
                                        </div>
                                      </button>
                                      <button onclick="window.print(); setTimeout(() => window.open('https://api.whatsapp.com', '_blank'), 1000);" class="w-full flex items-center gap-2.5 px-3 py-2.5 hover:bg-emerald-600/20 text-slate-200 hover:text-emerald-400 rounded-xl transition cursor-pointer text-left rtl:text-right">
                                        <span class="text-base">💬</span>
                                        <div>
                                          <div class="font-bold text-xs">WhatsApp</div>
                                          <div class="text-[10px] text-slate-400">${language === 'ar' ? 'حفظ كـ PDF وإرفاقه في محادثة واتساب' : 'Save as PDF to attach in WhatsApp'}</div>
                                        </div>
                                      </button>
                                    </div>
                                  </div>
                                  <button onclick="window.print()" class="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer flex items-center gap-1.5 transition active:scale-95">
                                    <span>🖨️</span>
                                    <span>${language === 'ar' ? 'طباعة / حفظ PDF' : 'Print / Save as PDF'}</span>
                                  </button>
                                </div>
                              </div>
                              ${printElem.innerHTML}
                            </div>

                            {/* Floating Sticky Close Button */}
                            <div class="no-print fixed bottom-6 right-6 z-50">
                              <button onclick="window.close()" class="px-5 py-3 bg-slate-900/90 hover:bg-slate-950 text-white font-black text-xs rounded-2xl shadow-2xl border border-slate-700 flex items-center gap-2 backdrop-blur-md cursor-pointer transition active:scale-95">
                                <span>✕</span>
                                <span>${language === 'ar' ? 'إغلاق المستند' : 'Close Document'}</span>
                              </button>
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
                  className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-bold uppercase tracking-wider rounded-lg transition cursor-pointer select-none flex items-center gap-1.5 shadow-sm"
                >
                  <FileText className="w-3.5 h-3.5 text-white" />
                  <span>View Document</span>
                </button>

                {/* Share Document Button */}
                <button
                  type="button"
                  onClick={() => {
                    if (!selectedCertificateLog) return;
                    const certRef = `WT-DISP-${selectedCertificateLog.id?.substring(0, 6).toUpperCase()}`;
                    const certUrl = `${window.location.origin}/certificate/${selectedCertificateLog.id}`;
                    setDocShareConfig({
                      isOpen: true,
                      title: language === 'ar' ? 'شهادة إنجاز خدمة وتصريف مصائد الدهون' : 'Municipal Grease Trap Cleaning Certificate',
                      documentType: 'certificate',
                      clientName: activeClient.name,
                      refCode: certRef,
                      shareUrl: certUrl
                    });
                  }}
                  className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold uppercase tracking-wider rounded-lg transition cursor-pointer select-none flex items-center gap-1.5 shadow-sm"
                  title="Share Document (Google Drive, WhatsApp, etc.)"
                >
                  <Share2 className="w-3.5 h-3.5 text-white" />
                  <span>{language === 'ar' ? 'مشاركة المستند' : 'Share Document'}</span>
                </button>

                <button
                  onClick={() => setSelectedCertificateLog(null)}
                  className="px-3 py-1.5 bg-rose-900/60 hover:bg-rose-800 border border-rose-700/60 text-rose-200 hover:text-white rounded-lg cursor-pointer transition flex items-center gap-1.5 text-xs font-bold"
                  title="Close Certificate Document"
                >
                  <XCircle className="w-4 h-4" />
                  <span>{language === 'ar' ? 'إغلاق المستند' : 'Close Document'}</span>
                </button>
              </div>
            </div>

            {/* Warning on sandboxed environment */}
            <div className="bg-slate-950/80 border-b border-slate-900 px-6 py-3 text-left space-y-1 text-slate-400 text-[10px] leading-relaxed no-print shrink-0 font-sans">
              <span className="text-amber-500 font-extrabold mr-1">⚠️ Sandbox Alert:</span> 
              In the AI Studio sandbox iframe, direct PDF saving is constrained. If print controls fail, click the **"Open App in New Tab"** button in the preview window to print beautifully.
            </div>

            {/* Certificate Print-Ready Container */}
            <div id="certificate-print-area" className="flex-1 overflow-y-auto p-6 space-y-4 print:p-0 print:space-y-3 print:overflow-visible text-slate-900 bg-white text-left font-sans">
              
              {/* Badge/Seal */}
              <div className="flex flex-col sm:flex-row justify-between items-center pb-4 border-b border-slate-200 gap-3 cert-block-avoid-break">
                <div className="flex items-center gap-3">
                  <div className="flex items-center justify-center bg-transparent">
                    <WingiLogo size="sm" showTagline={false} />
                  </div>
                  <div>
                    <h2 className="text-sm font-black uppercase tracking-tight text-slate-900">WINGI SOLUTIONS FOR GREASE TRAPS CLEANING</h2>
                    <p className="text-[9px] text-slate-800 uppercase tracking-widest font-mono font-bold">Commercial Wastewater Services</p>
                    <p className="text-[9px] text-slate-800 font-mono font-bold mt-0.5">Al Ain Division, UAE</p>
                  </div>
                </div>

                <div className="text-center sm:text-right space-y-0.5 border border-indigo-200 bg-indigo-50/70 px-3.5 py-2 rounded-xl">
                  <span className="text-[8.5px] font-black uppercase tracking-widest text-indigo-700 font-mono block">Compliance Certificate</span>
                  <span className="text-xs font-black text-slate-900 block font-mono">
                    WT-DISP-{selectedCertificateLog.id?.substring(0, 6).toUpperCase()}
                  </span>
                  <span className="text-[8px] font-extrabold text-slate-800 block font-mono">
                    {certT.dateOfIssue}: {formatDateTimeDDMMYYYY(selectedCertificateLog.signedAt || selectedCertificateLog.originalDate || new Date(), selectedCertificateLog.timeOut || selectedCertificateLog.timeIn)}
                  </span>
                </div>
              </div>

              {/* Title Header */}
              <div className="text-center space-y-1 py-1 cert-block-avoid-break">
                <h1 className="text-xs sm:text-sm font-black uppercase tracking-wider text-slate-900 font-sans">
                  {certT.certificateHeader}
                </h1>
                <p className="text-[9.5px] text-slate-800 font-extrabold uppercase tracking-widest font-mono">
                  {certT.certificateSub}
                </p>
              </div>

              {/* Core Details Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[10.5px] font-medium cert-block-avoid-break">
                
                {/* Client Details */}
                {(() => {
                  const targetCertClient = (() => {
                    if (selectedCertificateLog?.clientId) {
                      const cidUpper = (selectedCertificateLog.clientId || '').trim().toUpperCase();
                      const matched = effectiveClients.find(c => {
                        const id = (c.id || '').trim().toUpperCase();
                        return id === cidUpper || id.replace(/[-_\s]/g, '') === cidUpper.replace(/[-_\s]/g, '');
                      });
                      if (matched) return matched;
                    }
                    return activeClient;
                  })();

                  return (
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2">
                      <h4 className="text-[9.5px] font-black uppercase tracking-widest text-slate-800 border-b border-slate-200 pb-1 flex items-center gap-1.5">
                        <Building className="w-3.5 h-3.5 text-indigo-600" />
                        {certT.clientDetails}
                      </h4>
                      <div className="space-y-1.5">
                        <div className="flex justify-between">
                          <span className="text-slate-700 font-extrabold">{isRtl ? 'اسم المنشأة:' : 'Client Name:'}</span>
                          <span className="font-extrabold text-slate-900">{targetCertClient.name}</span>
                        </div>
                        {targetCertClient.branchName && (
                          <div className="flex justify-between">
                            <span className="text-slate-700 font-extrabold">{isRtl ? 'فرع المنشأة:' : 'Branch Name:'}</span>
                            <span className="font-extrabold text-indigo-700">{targetCertClient.branchName}</span>
                          </div>
                        )}
                        <div className="flex justify-between">
                          <span className="text-slate-700 font-extrabold">{isRtl ? 'معرف المنشأة:' : 'Client ID:'}</span>
                          <span className="font-mono font-bold text-slate-900">{targetCertClient.id}</span>
                        </div>
                        {targetCertClient.passcode && (
                          <div className="flex justify-between">
                            <span className="text-slate-700 font-extrabold">{isRtl ? 'رمز المرور:' : 'Passcode:'}</span>
                            <span className="font-mono font-bold text-slate-900">{targetCertClient.passcode}</span>
                          </div>
                        )}
                        {targetCertClient.location && (
                          <div className="flex justify-between">
                            <span className="text-slate-700 font-extrabold">{isRtl ? 'الموقع البلدي:' : 'Municipal Area:'}</span>
                            <span className="font-bold text-slate-900">{targetCertClient.location}</span>
                          </div>
                        )}
                        {getClientTrapCount(targetCertClient) > 1 && (
                          <div className="flex justify-between">
                            <span className="text-slate-700 font-extrabold">{isRtl ? 'عدد مصائد الدهون:' : 'Grease Traps:'}</span>
                            <span className="font-extrabold text-indigo-700 font-mono">
                              {getClientTrapCount(targetCertClient)} {isRtl ? 'مصائد' : 'Traps'}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* Service Parameters */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2">
                  <h4 className="text-[9.5px] font-black uppercase tracking-widest text-slate-800 border-b border-slate-200 pb-1 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                    {certT.serviceDetails}
                  </h4>
                  <div className="space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-slate-700 font-extrabold">{isRtl ? 'تاريخ الخدمة:' : 'Service Date:'}</span>
                      <span className="font-bold text-slate-900 font-mono">
                        {formatDateTimeDDMMYYYY(selectedCertificateLog.originalDate, selectedCertificateLog.timeIn)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-700 font-extrabold">{isRtl ? 'نوع الأعمال:' : 'Service Type:'}</span>
                      <span className="font-extrabold text-indigo-700">{getServiceLabel(activeClient.serviceType)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-700 font-extrabold">{isRtl ? 'توقيت الحضور:' : 'Work Hours:'}</span>
                      <span className="font-mono font-bold text-slate-900">
                        {selectedCertificateLog.timeIn && selectedCertificateLog.timeOut ? `${selectedCertificateLog.timeIn} - ${selectedCertificateLog.timeOut}` : 'N/A'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-700 font-extrabold">{isRtl ? 'مؤشر الامتثال:' : 'Compliance Status:'}</span>
                      <span className={`font-bold uppercase ${selectedCertificateLog.status === 'done' ? 'text-emerald-700' : 'text-rose-600'}`}>
                        {selectedCertificateLog.status === 'done' ? 'Verified Done' : selectedCertificateLog.status}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Proof Photographs Section */}
              {(() => {
                const beforeImages = Array.from(new Set([
                  selectedCertificateLog.beforePicture,
                  ...(selectedCertificateLog.beforeMedia || [])
                ].filter(Boolean))) as string[];

                const afterImages = Array.from(new Set([
                  selectedCertificateLog.afterPicture,
                  ...(selectedCertificateLog.afterMedia || [])
                ].filter(Boolean))) as string[];

                return (
                  <div className="space-y-3 pt-1 font-sans cert-block-avoid-break">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 border-b border-slate-200 pb-1.5">
                      <h4 className="text-[9.5px] font-black uppercase tracking-widest text-slate-800 flex items-center gap-1.5 font-sans">
                        <Camera className="w-3.5 h-3.5 text-indigo-600" />
                        {certT.beforeAfterPhotos} ({beforeImages.length + afterImages.length} {isRtl ? 'صور موثقة' : 'Verified Photos'})
                      </h4>
                      <span className="text-[8.5px] font-bold text-indigo-600 font-mono bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-100 no-print">
                        {isRtl ? '🔍 انقر على أي صورة للتكبير والمعاينة عالية الدقة' : '🔍 Click photo to launch High-Res Inspector'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {/* Before Pictures Box */}
                      <div className="border border-slate-200 rounded-xl p-3 bg-slate-50/70 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[9.5px] font-black text-amber-700 uppercase tracking-wider font-sans flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                            {certT.beforePhoto} ({beforeImages.length})
                          </span>
                          <span className="text-[8.5px] text-slate-700 font-mono font-bold">
                            {selectedCertificateLog.timeIn ? `In: ${selectedCertificateLog.timeIn}` : 'Before Operations'}
                          </span>
                        </div>

                        {beforeImages.length > 0 ? (
                          <div className={`grid ${beforeImages.length === 1 ? 'grid-cols-1' : 'grid-cols-2'} gap-2`}>
                            {beforeImages.map((imgSrc, i) => {
                              const trapInfo = resolveMediaTrapInfo(selectedCertificateLog, 'before', imgSrc, i);
                              return (
                                <div 
                                  key={i} 
                                  onClick={() => openPhotoGallery(selectedCertificateLog, imgSrc, `Before Photo #${i + 1}`)}
                                  className="group relative h-28 sm:h-32 w-full bg-slate-900 rounded-lg overflow-hidden border border-slate-200 flex items-center justify-center p-1 cursor-pointer shadow-sm hover:border-indigo-500 transition cert-photo-card"
                                >
                                  <img
                                    src={imgSrc}
                                    alt={`Before cleaning proof ${i + 1}`}
                                    className="object-contain max-h-full max-w-full w-auto h-auto rounded select-none cert-photo-img"
                                    referrerPolicy="no-referrer"
                                  />
                                  <div className="absolute bottom-1 left-1 bg-slate-950/85 backdrop-blur-sm text-amber-300 font-mono text-[7.5px] font-extrabold px-1.5 py-0.5 rounded border border-slate-800 flex items-center gap-1">
                                    <span>BEFORE #{i + 1}</span>
                                  </div>
                                  {trapInfo.trapNumber && (
                                    <div className="absolute top-1 left-1 bg-indigo-600/95 text-white font-mono text-[7.5px] font-black px-1.5 py-0.5 rounded shadow">
                                      🛢️ {getTrapShortBadge(trapInfo.trapNumber, isRtl, trapInfo.trapLabel)}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="h-20 w-full rounded-lg bg-slate-100 border border-dashed border-slate-300 flex flex-col items-center justify-center text-slate-500 text-[9px] font-bold">
                            <Camera className="w-5 h-5 text-slate-400 mb-0.5" />
                            <span>No "Before" attachment recorded</span>
                          </div>
                        )}
                      </div>

                      {/* After Pictures Box */}
                      <div className="border border-slate-200 rounded-xl p-3 bg-slate-50/70 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[9.5px] font-black text-emerald-700 uppercase tracking-wider font-sans flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                            {certT.afterPhoto} ({afterImages.length})
                          </span>
                          <span className="text-[8.5px] text-slate-700 font-mono font-bold">
                            {selectedCertificateLog.timeOut ? `Out: ${selectedCertificateLog.timeOut}` : 'After Operations'}
                          </span>
                        </div>

                        {afterImages.length > 0 ? (
                          <div className={`grid ${afterImages.length === 1 ? 'grid-cols-1' : 'grid-cols-2'} gap-2`}>
                            {afterImages.map((imgSrc, i) => {
                              const trapInfo = resolveMediaTrapInfo(selectedCertificateLog, 'after', imgSrc, i);
                              return (
                                <div 
                                  key={i} 
                                  onClick={() => openPhotoGallery(selectedCertificateLog, imgSrc, `After Photo #${i + 1}`)}
                                  className="group relative h-28 sm:h-32 w-full bg-slate-900 rounded-lg overflow-hidden border border-slate-200 flex items-center justify-center p-1 cursor-pointer shadow-sm hover:border-indigo-500 transition cert-photo-card"
                                >
                                  <img
                                    src={imgSrc}
                                    alt={`After cleaning proof ${i + 1}`}
                                    className="object-contain max-h-full max-w-full w-auto h-auto rounded select-none cert-photo-img"
                                    referrerPolicy="no-referrer"
                                  />
                                  <div className="absolute bottom-1 left-1 bg-slate-950/85 backdrop-blur-sm text-emerald-300 font-mono text-[7.5px] font-extrabold px-1.5 py-0.5 rounded border border-slate-800 flex items-center gap-1">
                                    <span>AFTER #{i + 1}</span>
                                  </div>
                                  {trapInfo.trapNumber && (
                                    <div className="absolute top-1 left-1 bg-emerald-600/95 text-white font-mono text-[7.5px] font-black px-1.5 py-0.5 rounded shadow">
                                      🛢️ {getTrapShortBadge(trapInfo.trapNumber, isRtl, trapInfo.trapLabel)}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="h-20 w-full rounded-lg bg-slate-100 border border-dashed border-slate-300 flex flex-col items-center justify-center text-slate-500 text-[9px] font-bold">
                            <Camera className="w-5 h-5 text-slate-400 mb-0.5" />
                            <span>No "After" attachment recorded</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Technician Notes / Comments */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-1.5 cert-block-avoid-break">
                <h4 className="text-[9.5px] font-black uppercase tracking-widest text-slate-800 border-b border-slate-200 pb-1 flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-indigo-600" />
                  {certT.technicianNotes}
                </h4>
                <p className="text-[10px] text-slate-900 italic leading-relaxed whitespace-pre-line font-semibold font-sans">
                  {selectedCertificateLog.comments || 'No custom notes logged. Service verified compliant with local municipality standards and grease clearance directives.'}
                </p>
              </div>

              {/* Status Declaration */}
              <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl text-center space-y-1 cert-block-avoid-break">
                <span className="text-indigo-600 text-base">🎖️</span>
                <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-900">
                  {isRtl ? 'إقرار التحقق والمطابقة التنظيمية المعتمد' : 'VALIDATION & REGULATORY DECLARATION'}
                </h4>
                <p className="text-[9.5px] text-slate-800 leading-relaxed font-semibold">
                  {isRtl 
                    ? 'نشهد بموجب هذا أن أعمال تنظيف وشفط المياه العادمة لمصيدة الشحوم في التاريخ المحدد قد تمت معالجتها والتخلص منها بما يتوافق مع اللوائح البيئية المحلية المعتمدة لدى بلدية العين، دولة الإمارات العربية المتحدة.' 
                    : 'We certify that the grease trap waste volume extracted on the specified date has been processed and disposed of in compliance with local environment regulations of Al Ain Municipality, United Arab Emirates.'}
                </p>
              </div>

              {/* Footer signatures and seals */}
              <div className="pt-4 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-4 text-center text-xs cert-block-avoid-break">
                
                {/* Operator signature */}
                <div className="space-y-1.5 text-center sm:text-left">
                  <h5 className="text-[8.5px] font-black uppercase tracking-widest text-slate-800">
                    Technical Representative Sign-off
                  </h5>
                  <div className="py-3 px-4 border border-dashed border-slate-300 bg-slate-50 rounded-xl flex flex-col items-center justify-center text-slate-700 text-[9.5px] max-w-[260px] mx-auto sm:mx-0">
                    <div className="font-serif italic font-bold text-sm text-indigo-800 select-none">
                      Wingi Tech Representative
                    </div>
                    <span className="text-[7.5px] uppercase tracking-widest font-mono text-slate-700 font-bold mt-1">
                      Digitally Issued
                    </span>
                  </div>
                </div>

                {/* Customer representative signature if present */}
                <div className="space-y-1.5 text-center sm:text-right flex flex-col items-center sm:items-end">
                  <h5 className="text-[8.5px] font-black uppercase tracking-widest text-slate-800">
                    {certT.clientSignature}
                  </h5>
                  {selectedCertificateLog.clientSignature || selectedCertificateLog.isSigned ? (
                    <div className="space-y-1 text-center sm:text-right w-full max-w-[260px]">
                      <div className="p-2 border border-slate-200 bg-white rounded-xl flex items-center justify-center">
                        <img
                          src={selectedCertificateLog.clientSignature || 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='}
                          alt="Client signature"
                          className="h-10 object-contain"
                          referrerPolicy="no-referrer"
                        />
                      </div>
                      <span className="block text-[9.5px] font-bold text-slate-900 font-sans">
                        {selectedCertificateLog.clientSigneeName || 'Representative Manager'}
                      </span>
                      <span className="block text-[7.5px] font-bold text-slate-700 font-mono">
                        {selectedCertificateLog.signedAt ? `${isRtl ? 'وُقّع في' : 'Signed at'} ${formatDateTimeDDMMYYYY(selectedCertificateLog.signedAt)}` : ''}
                      </span>
                    </div>
                  ) : (
                    <div className="py-3 px-3 border border-dashed border-slate-300 bg-slate-50 rounded-xl flex flex-col items-center justify-center text-slate-700 text-[9.5px] max-w-[260px] w-full text-center">
                      <AlertCircle className="w-4 h-4 text-amber-500 mb-0.5" />
                      <span className="font-bold text-slate-800 block">
                        {selectedCertificateLog.unsignedReasonCategory || certT.notSigned}
                      </span>
                      {selectedCertificateLog.unsignedReasonDetails && (
                        <span className="text-[8px] text-slate-700 leading-tight block mt-0.5 font-medium">
                          {selectedCertificateLog.unsignedReasonDetails}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Seal text */}
              <div className="text-center text-[8.5px] font-mono text-slate-700 font-bold pt-2 border-t border-slate-200 space-y-1">
                <div>Secure certificate ledger blockchain hash: 557601-{selectedCertificateLog.id?.substring(0,8).toUpperCase()}</div>
                <div className="flex flex-wrap items-center justify-center gap-2.5 text-[9px] text-slate-500">
                  <span className="text-indigo-600 font-bold">✉ info@wingico.com</span>
                  <span>•</span>
                  <span className="text-emerald-700 font-bold">🌐 wingico.com</span>
                  <span>•</span>
                  <span>📞 +971 54 305 6752</span>
                </div>
              </div>
            </div>

            {/* Modal Bottom Close Bar (no-print) */}
            <div className="p-4 bg-slate-900 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3 no-print shrink-0">
              <span className="text-xs text-slate-400">
                {language === 'ar' ? 'انتهيت من مراجعة المستند؟' : 'Finished viewing this certificate?'}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (!selectedCertificateLog) return;
                    const certRef = `WT-DISP-${selectedCertificateLog.id?.substring(0, 6).toUpperCase()}`;
                    const certUrl = `${window.location.origin}/certificate/${selectedCertificateLog.id}`;
                    setDocShareConfig({
                      isOpen: true,
                      title: language === 'ar' ? 'شهادة إنجاز خدمة وتصريف مصائد الدهون' : 'Municipal Grease Trap Cleaning Certificate',
                      documentType: 'certificate',
                      clientName: activeClient.name,
                      refCode: certRef,
                      shareUrl: certUrl
                    });
                  }}
                  className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition cursor-pointer flex items-center gap-2 shadow-md active:scale-95"
                >
                  <Share2 className="w-4 h-4" />
                  <span>{language === 'ar' ? 'مشاركة المستند' : 'Share Document'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedCertificateLog(null)}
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

      {/* MODAL: PREMIUM CONTRACT PDF VIEW */}
      {showPdfModal && activeClient && (
        <div className="fixed inset-0 z-[110] bg-slate-950/85 backdrop-blur-md flex items-start justify-center overflow-y-auto p-4 md:p-8 animate-fade-in print:p-0 print:bg-white print:backdrop-none print:static">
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
                <div className="flex flex-col items-center justify-center p-12 text-slate-400 gap-3 font-mono text-xs">
                  <div className="w-8 h-8 rounded-full border-2 border-indigo-500 border-t-transparent animate-spin" />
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
                <button
                  type="submit"
                  disabled={isSavingEmpClient}
                  className="px-6 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs uppercase tracking-wider rounded-xl transition cursor-pointer flex items-center gap-2 shadow-md active:scale-95 disabled:opacity-50"
                >
                  {isSavingEmpClient ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin text-slate-950" />
                      <span>{language === 'ar' ? 'جاري الحفظ...' : 'Saving Changes...'}</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4 text-slate-950" />
                      <span>{language === 'ar' ? 'حفظ التغييرات في قاعدة البيانات' : 'Save Changes'}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Clean Footer Branding */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 py-4 text-center z-10 text-xs text-slate-500 dark:text-slate-400 no-print">
        <div className="max-w-6xl mx-auto px-6 flex flex-col sm:flex-row justify-between items-center gap-2">
          <span>© 2026 Wingi Environmental Services</span>
          <div className="flex items-center gap-3 font-medium">
            <span>info@wingico.com</span>
            <span aria-hidden="true">·</span>
            <span>+971 54 305 6752</span>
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
      {activeClient && (
        <InstantQrVerificationModal
          isOpen={showInstantQrModal}
          onClose={() => setShowInstantQrModal(false)}
          client={activeClient}
          latestLog={mostRecentLog}
          allLogs={clientLogs}
          language={language}
          onViewCertificate={(log) => setSelectedCertificateLog(log)}
        />
      )}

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
        isOpen={isClientTourOpen}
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
      {/* Floating Page Up / Down Navigation Arrow */}
      <FloatingScrollButton
        disabled={
          activeTab === 'messages' ||
          activeTab === 'ai_assistant' ||
          Boolean(selectedCertificateLog) ||
          showPdfModal ||
          showServiceMenuModal ||
          showInstantQrModal
        }
      />
    </div>
  );
}
