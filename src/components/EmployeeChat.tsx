import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  MessageSquare, 
  Send, 
  Image as ImageIcon, 
  Search, 
  Users, 
  User as UserIcon, 
  Clock, 
  CheckCheck, 
  X, 
  Volume2, 
  VolumeX, 
  AlertTriangle, 
  CheckCircle2, 
  PhoneCall, 
  RefreshCw, 
  PanelLeftClose, 
  PanelLeft, 
  ArrowLeft, 
  Radio, 
  Megaphone, 
  Plus, 
  Building2, 
  ClipboardList, 
  Calendar, 
  ExternalLink,
  ShieldCheck,
  Check,
  Sparkles,
  Maximize2,
  Minimize2,
  FolderOpen,
  DollarSign
} from 'lucide-react';
import { db, collection, onSnapshot, addDoc, doc, query, limit } from '../firebase';
import { EmployeeChatMessage, UserProfile, Client, BroadcastRecord, ServiceLog, BillingRecord } from '../types';
import { useLanguage } from '../utils/LanguageContext';
import { deduplicateProfiles, maskEmailForViewer, shouldHideEmailForViewer } from '../utils/userPrivacy';
import { compressImage } from '../utils/imageUtils';
import { isPushSupported, getNotificationPermission, subscribeDeviceToPush, dispatchPushForMessage } from '../utils/pushNotifications';
import BroadcastModal from './BroadcastModal';
import ClientProfileModal from './ClientProfileModal';
import { canViewFinancials } from '../utils/roleUtils';

interface EmployeeChatProps {
  currentUser: UserProfile;
  userProfiles: UserProfile[];
  clients?: Client[];
  serviceLogs?: ServiceLog[];
  billingRecords?: BillingRecord[];
  isFloating?: boolean;
  onClose?: () => void;
}

const QUICK_TAGS = [
  { id: 'urgent', labelEn: '🚨 Urgent', labelAr: '🚨 طارئ', color: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950 dark:text-rose-300 dark:border-rose-800' },
  { id: 'en_route', labelEn: '📍 En Route', labelAr: '📍 في الطريق', color: 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950 dark:text-sky-300 dark:border-sky-800' },
  { id: 'completed', labelEn: '✅ Done', labelAr: '✅ تم الإنجاز', color: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-800' },
  { id: 'info', labelEn: 'ℹ️ Info', labelAr: 'ℹ️ معلومة', color: 'bg-indigo-100 text-indigo-800 border-indigo-200 dark:bg-indigo-950 dark:text-indigo-300 dark:border-indigo-800' },
];

const DEFAULT_OFFICIAL_ANNOUNCEMENTS: BroadcastRecord[] = [
  {
    id: 'broad_muni_1',
    title: 'Urgent: Municipality Inspection Compliance & Digital Signatures',
    titleAr: 'عاجل: معايير الامتثال البلدي والتواقيع الرقمية الفورية',
    message: 'All field operations technicians must obtain digital signature and upload before/after photos with timestamps for all grease trap pumping manifests to guarantee municipal compliance.',
    messageAr: 'إلى كافة الفرق الميدانية: التأكيد على توثيق التواقيع الرقمية للعملاء ورفع صور ما قبل وبعد الخدمة فوراً لضمان المطابقة البلدية الكاملة وتجنب أي مخالفات.',
    priority: 'urgent',
    audienceType: 'all_employees',
    recipientTarget: 'employees',
    senderId: 'operations_director',
    senderName: 'Operations Director',
    senderRole: 'manager',
    timestamp: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
    status: 'delivered'
  },
  {
    id: 'broad_weather_2',
    title: 'Field Safety Directive: Adverse Weather & Route Clearance',
    titleAr: 'توجيه سلامة ميدانية: الأحوال الجوية وتأمين المسارات',
    message: 'Tanker drivers are advised to maintain safe following distance, verify underground trap lid stability, and report waterlogged restaurant loading zones immediately to Dispatch.',
    messageAr: 'يرجى من جميع سائقي الصهاريج والفرق الميدانية توخي الحيطة والالتزام بمسافات الأمان والتأكد من إحكام أغطية المصائد الأرضية وإبلاغ العمليات بأي عوائق.',
    priority: 'announcement',
    audienceType: 'all_employees',
    recipientTarget: 'employees',
    senderId: 'fleet_dispatch',
    senderName: 'Fleet Operations',
    senderRole: 'manager',
    timestamp: new Date(Date.now() - 14 * 3600 * 1000).toISOString(),
    status: 'delivered'
  },
  {
    id: 'broad_client_3',
    title: 'Monthly Grease Trap Maintenance & TRN Invoices Issued',
    titleAr: 'إصدار فواتير الصيانة الدورية وكشوفات الحساب الضريبية (TRN)',
    message: 'Periodic grease trap suction statements for this billing cycle have been generated. Commercial clients can download verified municipal compliance certificates directly from their secure portal.',
    messageAr: 'تم تحديث فواتير وسندات صيانة مصائد الدهون الدورية للشهر الحالي، ويمكن لكافة العملاء تحميل شهادات الامتثال والتقارير المعتمدة عبر بوابتهم الخاصة.',
    priority: 'normal',
    audienceType: 'all_clients',
    recipientTarget: 'clients',
    senderId: 'finance_desk',
    senderName: 'Wingi Finance Desk',
    senderRole: 'accountant',
    timestamp: new Date(Date.now() - 36 * 3600 * 1000).toISOString(),
    status: 'delivered'
  },
  {
    id: 'broad_emergency_4',
    title: '24/7 Emergency Rapid Suction Unit On Standby',
    titleAr: 'جاهزية طوارئ مصائد الدهون والتدخل السريع 24/7',
    message: 'Rapid response vacuum suction units are stationed across central Al Ain and Dubai commercial zones for immediate grease overflow clearance.',
    messageAr: 'صهاريج التدخل السريع وسحب فيضان مصائد الدهون المجهزة تعمل على مدار الساعة 24/7 في كافة القطاعات التجارية.',
    priority: 'announcement',
    audienceType: 'all_employees',
    recipientTarget: 'employees',
    senderId: 'central_dispatch',
    senderName: 'Central Dispatch',
    senderRole: 'dispatcher',
    timestamp: new Date(Date.now() - 48 * 3600 * 1000).toISOString(),
    status: 'delivered'
  }
];

export default function EmployeeChat({ 
  currentUser, 
  userProfiles, 
  clients = [], 
  serviceLogs = [],
  billingRecords = [],
  isFloating = false, 
  onClose 
}: EmployeeChatProps) {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const canSeeFinancials = canViewFinancials(currentUser?.role);

  // 3 Primary Workspaces: 💬 Chats vs 📢 Official Announcements vs 📋 Full Clients & Contracts
  const [mainViewMode, setMainViewMode] = useState<'chats' | 'announcements' | 'contracts'>('chats');

  // Active Chat State: Client OR 1-on-1 Colleague (NO ROOMS!)
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [selectedDmUser, setSelectedDmUser] = useState<UserProfile | null>(null);

  // Selected client for 360 Profile Modal
  const [profileModalClient, setProfileModalClient] = useState<Client | null>(null);

  // Lists & Data
  const [broadcastsList, setBroadcastsList] = useState<BroadcastRecord[]>(() => {
    try {
      const cached = localStorage.getItem('wingi_cached_broadcasts');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (_) {}
    return DEFAULT_OFFICIAL_ANNOUNCEMENTS;
  });

  const [messages, setMessages] = useState<EmployeeChatMessage[]>(() => {
    try {
      const cached = localStorage.getItem('wingi_cached_chat_messages');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (_) {}
    return [];
  });

  // Search & Filtering State
  const [sidebarSearchQuery, setSidebarSearchQuery] = useState('');
  const [sidebarFilterTab, setSidebarFilterTab] = useState<'all' | 'clients' | 'active_contracts' | 'expired_contracts' | 'team'>('all');
  const [announcementFilter, setAnnouncementFilter] = useState<'all' | 'urgent' | 'employees' | 'clients'>('all');
  const [contractsSearchQuery, setContractsSearchQuery] = useState('');
  const [contractsFilterStatus, setContractsFilterStatus] = useState<'all' | 'active' | 'expired'>('all');
  const [contractsSortBy, setContractsSortBy] = useState<'name' | 'price' | 'date'>('name');
  const [inChatSearchQuery, setInChatSearchQuery] = useState('');

  // Composer State
  const [inputText, setInputText] = useState('');
  const [selectedTag, setSelectedTag] = useState<'urgent' | 'completed' | 'info' | 'en_route' | undefined>(undefined);
  const [attachedImage, setAttachedImage] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  // Modals & Layout
  const [isBroadcastModalOpen, setIsBroadcastModalOpen] = useState(false);
  const [activeBroadcastBanner, setActiveBroadcastBanner] = useState<BroadcastRecord | null>(null);
  const [floatingWidth, setFloatingWidth] = useState<'half' | 'wide' | 'full'>('half');
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [mobileView, setMobileView] = useState<'list' | 'chat'>('list');

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Frequency Label Helper
  const getFrequencyLabel = (freq?: string) => {
    if (!freq) return '—';
    if (freq === '1' || freq === '30') return isAr ? 'شهرياً' : 'Monthly';
    if (freq === '2' || freq === '14') return isAr ? 'كل أسبوعين' : 'Bi-Weekly';
    if (freq === '4') return isAr ? '4 زيارات سنوياً' : '4 Visits/Year';
    if (freq === '7') return isAr ? 'أسبوعياً' : 'Weekly';
    return `${freq} ${isAr ? 'يوم' : 'days'}`;
  };

  // Derive unique team members
  const allEmployees = useMemo(() => {
    const combined: UserProfile[] = [];
    if (currentUser) combined.push(currentUser);
    combined.push(...userProfiles);
    return deduplicateProfiles(combined);
  }, [currentUser, userProfiles]);

  // Permission check for Broadcasting announcements
  const canBroadcast = useMemo(() => {
    if (!currentUser) return false;
    const role = (currentUser.role || '').toLowerCase();
    const email = (currentUser.email || '').toLowerCase();
    return (
      role === 'owner' ||
      role === 'manager' ||
      role === 'it' ||
      role === 'it_manager' ||
      role === 'admin' ||
      email.includes('itzjustahmed@gmail.com') ||
      email.includes('itsjustahmed@gmail.com') ||
      email === 'it@wingico.com'
    );
  }, [currentUser]);

  // Detect Sales Role (restricted to employee-to-employee messaging & team broadcasts/announcements only)
  const isSalesRole = useMemo(() => {
    if (!currentUser) return false;
    const role = (currentUser.role || '').toLowerCase();
    const email = (currentUser.email || '').toLowerCase();
    if (
      ['owner', 'admin', 'it', 'it_manager'].includes(role) ||
      email.includes('itzjustahmed@gmail.com') ||
      email.includes('itsjustahmed@gmail.com') ||
      email === 'it@wingico.com'
    ) {
      return false;
    }
    return role.includes('sales');
  }, [currentUser]);

  // Enforce Sales Team messaging restrictions whenever user/view changes
  useEffect(() => {
    if (isSalesRole) {
      if (mainViewMode === 'contracts') {
        setMainViewMode('chats');
      }
      if (sidebarFilterTab !== 'team') {
        setSidebarFilterTab('team');
      }
      if (selectedClient) {
        setSelectedClient(null);
      }
      if (announcementFilter === 'clients') {
        setAnnouncementFilter('all');
      }
    }
  }, [isSalesRole, mainViewMode, sidebarFilterTab, selectedClient, announcementFilter]);

  // Compute conversation key deterministically (NO ROOMS: only Client or DM)
  const currentChannelKey = useMemo(() => {
    if (!isSalesRole && selectedClient && selectedClient.id) {
      return selectedClient.id;
    }
    if (selectedDmUser) {
      const ids = [currentUser.id || currentUser.email, selectedDmUser.id || selectedDmUser.email].sort();
      return `dm_${ids[0]}_${ids[1]}`;
    }
    return '';
  }, [isSalesRole, selectedClient, selectedDmUser, currentUser]);

  // Set default selection: Sales defaults strictly to a team colleague; others default to first client
  useEffect(() => {
    if (isSalesRole) {
      if (!selectedDmUser && allEmployees.length > 1) {
        const other = allEmployees.find(e => (e.id || e.email) !== (currentUser.id || currentUser.email));
        if (other) setSelectedDmUser(other);
      }
      return;
    }
    if (!selectedClient && !selectedDmUser) {
      if (clients && clients.length > 0) {
        setSelectedClient(clients[0]);
      } else if (allEmployees.length > 1) {
        const other = allEmployees.find(e => (e.id || e.email) !== (currentUser.id || currentUser.email));
        if (other) setSelectedDmUser(other);
      }
    }
  }, [isSalesRole, clients, allEmployees, currentUser, selectedClient, selectedDmUser]);

  // Real-time Firestore sync for chat_messages
  useEffect(() => {
    const chatColl = collection(db, 'chat_messages');
    const q = query(chatColl, limit(600));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: EmployeeChatMessage[] = [];
        snapshot.forEach((docSnap) => {
          list.push({ id: docSnap.id, ...(docSnap.data() as EmployeeChatMessage) });
        });
        // Sort chronologically ascending
        list.sort((a, b) => new Date(a.timestamp || 0).getTime() - new Date(b.timestamp || 0).getTime());
        setMessages(list);
        try {
          localStorage.setItem('wingi_cached_chat_messages', JSON.stringify(list));
        } catch (_) {}
      },
      (err) => {
        console.warn('Firestore chat onSnapshot warning:', err);
      }
    );

    return () => unsubscribe();
  }, []);

  // Real-time Firestore sync for official broadcasts & custom events
  useEffect(() => {
    const handleBroadcastEvent = () => {
      try {
        const cached = localStorage.getItem('wingi_cached_broadcasts');
        if (cached) {
          const list = JSON.parse(cached);
          if (Array.isArray(list) && list.length > 0) {
            setBroadcastsList(list);
          }
        }
      } catch (_) {}
    };

    window.addEventListener('wingi-new-broadcast', handleBroadcastEvent);

    let unsubscribe = () => {};
    try {
      const broadColl = collection(db, 'broadcasts');
      unsubscribe = onSnapshot(
        broadColl,
        (snapshot) => {
          if (!snapshot.empty) {
            const list: BroadcastRecord[] = [];
            snapshot.forEach((docSnap) => {
              list.push({ id: docSnap.id, ...(docSnap.data() as BroadcastRecord) });
            });
            // Sort newest first
            list.sort((a, b) => new Date(b.timestamp || b.createdAt || 0).getTime() - new Date(a.timestamp || a.createdAt || 0).getTime());
            setBroadcastsList(list);
            try {
              localStorage.setItem('wingi_cached_broadcasts', JSON.stringify(list));
            } catch (_) {}

            const visibleList = isSalesRole
              ? list.filter(b => b.audienceType !== 'all_clients')
              : list;
            const latestDoc = visibleList[0];
            if (latestDoc) {
              const ageHours = (Date.now() - new Date(latestDoc.timestamp).getTime()) / (1000 * 60 * 60);
              if (ageHours <= 72 && (latestDoc.audienceType === 'all_employees' || latestDoc.audienceType === 'all_clients' || latestDoc.audienceType === 'selected_contacts')) {
                setActiveBroadcastBanner(latestDoc);
              } else {
                setActiveBroadcastBanner(null);
              }
            } else {
              setActiveBroadcastBanner(null);
            }
          } else {
            const visibleDefaults = isSalesRole
              ? DEFAULT_OFFICIAL_ANNOUNCEMENTS.filter(b => b.audienceType !== 'all_clients')
              : DEFAULT_OFFICIAL_ANNOUNCEMENTS;
            setBroadcastsList(visibleDefaults);
            setActiveBroadcastBanner(visibleDefaults[0] || null);
          }
        },
        (err) => {
          console.warn('Broadcast listener error in EmployeeChat (using fallback announcements):', err);
        }
      );
    } catch (e) {
      console.warn('Failed to listen to broadcasts:', e);
    }

    return () => {
      unsubscribe();
      window.removeEventListener('wingi-new-broadcast', handleBroadcastEvent);
    };
  }, [isSalesRole]);

  // Filter messages for current active chat
  const channelMessages = useMemo(() => {
    return messages.filter((m) => {
      if (!isSalesRole && selectedClient) {
        const cId = selectedClient.id || '';
        const cEmail = selectedClient.email || '';
        const cName = (selectedClient.name || '').toLowerCase();
        return (
          m.channelId === cId ||
          m.recipientId === cId ||
          m.senderId === cId ||
          m.recipientId === cEmail ||
          m.senderId === cEmail ||
          (m.recipientName && m.recipientName.toLowerCase() === cName) ||
          (m.channelId && m.channelId.includes(cId))
        );
      }
      if (selectedDmUser) {
        return m.channelId === currentChannelKey;
      }
      return false;
    });
  }, [messages, selectedClient, selectedDmUser, currentChannelKey]);

  // Filter messages by in-chat search query if present
  const displayedMessages = useMemo(() => {
    if (!inChatSearchQuery.trim()) return channelMessages;
    const q = inChatSearchQuery.toLowerCase();
    return channelMessages.filter(
      (m) =>
        m.content.toLowerCase().includes(q) ||
        m.senderName.toLowerCase().includes(q) ||
        (m.tag && m.tag.toLowerCase().includes(q))
    );
  }, [channelMessages, inChatSearchQuery]);

  // Play audio chime for messages
  const playChime = () => {
    if (!soundEnabled) return;
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.15);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.15);
    } catch (_) {}
  };

  // Scroll to bottom on new messages
  useEffect(() => {
    if (mainViewMode === 'chats') {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [channelMessages, mainViewMode]);

  // TOP SEARCH & FILTER FOR CLIENTS IN SIDEBAR
  const isSearchAll = useMemo(() => {
    const q = sidebarSearchQuery.toLowerCase().trim();
    return q === 'all' || q === 'الكل' || sidebarFilterTab === 'all';
  }, [sidebarSearchQuery, sidebarFilterTab]);

  const filteredClients = useMemo(() => {
    if (!clients || clients.length === 0) return [];
    let list = clients;

    // Filter by contract status tab if selected
    if (sidebarFilterTab === 'active_contracts') {
      list = list.filter(c => c.status === 'active' && (!c.endDate || new Date(c.endDate) >= new Date(new Date().setHours(0,0,0,0))));
    } else if (sidebarFilterTab === 'expired_contracts') {
      list = list.filter(c => c.status === 'expired' || (c.endDate && new Date(c.endDate) < new Date(new Date().setHours(0,0,0,0))));
    }

    if (!sidebarSearchQuery.trim() || sidebarSearchQuery.trim().toLowerCase() === 'all' || sidebarSearchQuery.trim() === 'الكل') {
      return list;
    }

    const q = sidebarSearchQuery.toLowerCase().trim();
    return list.filter(c => 
      (c.name && c.name.toLowerCase().includes(q)) ||
      (c.nameAr && c.nameAr.toLowerCase().includes(q)) ||
      (c.id && c.id.toLowerCase().includes(q)) ||
      (c.clientUniqueCode && c.clientUniqueCode.toLowerCase().includes(q)) ||
      (c.phone && c.phone.includes(q)) ||
      (c.location && c.location.toLowerCase().includes(q)) ||
      (c.branchName && c.branchName.toLowerCase().includes(q)) ||
      (c.status && c.status.toLowerCase().includes(q))
    );
  }, [clients, sidebarSearchQuery, sidebarFilterTab]);

  // Filter Team Members for Sidebar
  const filteredEmployees = useMemo(() => {
    const list = allEmployees.filter(e => (e.id || e.email) !== (currentUser.id || currentUser.email));
    if (!sidebarSearchQuery.trim() || sidebarSearchQuery.trim().toLowerCase() === 'all' || sidebarSearchQuery.trim() === 'الكل') {
      return list;
    }
    const q = sidebarSearchQuery.toLowerCase().trim();
    return list.filter(e => {
      const hideEmail = shouldHideEmailForViewer(e.email, e.role, currentUser);
      return (
        (e.name && e.name.toLowerCase().includes(q)) ||
        (!hideEmail && e.email && e.email.toLowerCase().includes(q)) ||
        (e.role && e.role.toLowerCase().includes(q))
      );
    });
  }, [allEmployees, currentUser, sidebarSearchQuery]);

  // Filter Announcements (Sales team receives team/company broadcasts only, never client-only notices)
  const visibleBroadcasts = useMemo(() => {
    return isSalesRole
      ? broadcastsList.filter(b => b.audienceType !== 'all_clients')
      : broadcastsList;
  }, [broadcastsList, isSalesRole]);

  const filteredAnnouncements = useMemo(() => {
    let list = visibleBroadcasts;
    if (announcementFilter === 'urgent') {
      list = list.filter(b => b.priority === 'urgent');
    } else if (announcementFilter === 'employees') {
      list = list.filter(b => b.audienceType === 'all_employees');
    } else if (!isSalesRole && announcementFilter === 'clients') {
      list = list.filter(b => b.audienceType === 'all_clients');
    }
    if (!inChatSearchQuery.trim()) return list;
    const q = inChatSearchQuery.toLowerCase().trim();
    return list.filter(b => 
      (b.title && b.title.toLowerCase().includes(q)) ||
      (b.titleAr && b.titleAr.toLowerCase().includes(q)) ||
      (b.message && b.message.toLowerCase().includes(q)) ||
      (b.senderName && b.senderName.toLowerCase().includes(q))
    );
  }, [visibleBroadcasts, announcementFilter, inChatSearchQuery, isSalesRole]);

  // Filter Full Clients & Contracts List for Workspace 3
  const filteredContractsList = useMemo(() => {
    let list = [...(clients || [])];
    if (contractsFilterStatus === 'active') {
      list = list.filter(c => c.status === 'active' && (!c.endDate || new Date(c.endDate) >= new Date(new Date().setHours(0,0,0,0))));
    } else if (contractsFilterStatus === 'expired') {
      list = list.filter(c => c.status === 'expired' || (c.endDate && new Date(c.endDate) < new Date(new Date().setHours(0,0,0,0))));
    }
    if (contractsSearchQuery.trim()) {
      const q = contractsSearchQuery.toLowerCase().trim();
      list = list.filter(c => 
        (c.name && c.name.toLowerCase().includes(q)) ||
        (c.nameAr && c.nameAr.toLowerCase().includes(q)) ||
        (c.id && c.id.toLowerCase().includes(q)) ||
        (c.clientUniqueCode && c.clientUniqueCode.toLowerCase().includes(q)) ||
        (c.phone && c.phone.includes(q)) ||
        (c.location && c.location.toLowerCase().includes(q)) ||
        (c.serviceType && c.serviceType.toLowerCase().includes(q))
      );
    }
    // Sorting
    if (contractsSortBy === 'name') {
      list.sort((a, b) => a.name.localeCompare(b.name));
    } else if (contractsSortBy === 'price') {
      list.sort((a, b) => (Number(b.pricePerClean) || 0) - (Number(a.pricePerClean) || 0));
    } else if (contractsSortBy === 'date') {
      list.sort((a, b) => (a.endDate || '9999').localeCompare(b.endDate || '9999'));
    }
    return list;
  }, [clients, contractsFilterStatus, contractsSearchQuery, contractsSortBy]);

  // Financial calculations for Full Clients Registry
  const contractsMetrics = useMemo(() => {
    const total = clients.length;
    const activeList = clients.filter(c => c.status === 'active' && (!c.endDate || new Date(c.endDate) >= new Date(new Date().setHours(0,0,0,0))));
    const activeCount = activeList.length;
    const expiredCount = total - activeCount;
    const totalMonthlyValue = clients.reduce((sum, c) => sum + (Number(c.pricePerClean) || 0), 0);
    const totalVat = Math.round(totalMonthlyValue * 0.05 * 100) / 100;
    const grossTotal = Math.round((totalMonthlyValue + totalVat) * 100) / 100;
    return { total, activeCount, expiredCount, totalMonthlyValue, totalVat, grossTotal };
  }, [clients]);

  // Send Message (Blocked from messaging clients when isSalesRole)
  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isSalesRole && !selectedDmUser) return;
    if (isSalesRole && selectedClient) return;
    const text = inputText.trim();
    if (!text && !attachedImage) return;

    setIsSending(true);

    const recipientId = !isSalesRole ? (selectedClient?.id || selectedDmUser?.id) : selectedDmUser?.id;
    const recipientName = !isSalesRole ? (selectedClient?.name || selectedDmUser?.name) : selectedDmUser?.name;

    const rawMsg: EmployeeChatMessage = {
      channelId: currentChannelKey,
      senderId: currentUser.id || currentUser.email || 'emp_user',
      senderName: currentUser.name || 'Team Member',
      senderRole: currentUser.role || 'technician',
      senderAvatarColor: currentUser.avatarColor || 'bg-indigo-600',
      senderPhoto: currentUser.photo,
      content: text,
      timestamp: new Date().toISOString(),
      tag: selectedTag,
      mediaUrl: attachedImage || undefined,
      mediaType: attachedImage ? 'image' : undefined,
      mediaName: attachedImage ? `photo_${Date.now()}.jpg` : undefined,
      recipientId,
      recipientName
    };

    const newMsg: EmployeeChatMessage = JSON.parse(JSON.stringify(rawMsg));

    // Optimistic UI update
    const optimisticMsg: EmployeeChatMessage = { ...newMsg, id: `local_${Date.now()}` };
    setMessages((prev) => [...prev, optimisticMsg]);
    playChime();
    setInputText('');
    setAttachedImage(null);
    setSelectedTag(undefined);

    try {
      await addDoc(collection(db, 'chat_messages'), newMsg);

      // Dispatch background push notification to wake client / staff device even if app is closed
      try {
        await dispatchPushForMessage({
          senderName: currentUser.name,
          senderId: currentUser.id || currentUser.email,
          content: text || (attachedImage ? 'Photo attached' : 'New message'),
          recipientId,
          recipientName,
          channelId: currentChannelKey,
          mediaType: attachedImage ? 'image' : undefined
        });
      } catch (pushErr) {
        console.warn('Push dispatch warning:', pushErr);
      }
    } catch (err) {
      console.warn('Firestore write warning (stored locally):', err);
    } finally {
      setIsSending(false);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const compressed = await compressImage(reader.result as string, 1000, 0.75);
        setAttachedImage(compressed);
      } catch {
        setAttachedImage(reader.result as string);
      }
    };
    reader.readAsDataURL(file);
  };

  // Quick Canned Responses for fast coordination
  const sendCannedResponse = (text: string) => {
    setInputText(text);
  };

  return (
    <div
      className={`flex flex-col bg-slate-100 dark:bg-slate-950 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden ${
        isFloating
          ? `fixed bottom-4 right-4 z-50 shadow-2xl ${
              floatingWidth === 'full' 
                ? 'w-[96vw] h-[92vh]' 
                : floatingWidth === 'wide' 
                ? 'w-[90vw] sm:w-[750px] h-[85vh]' 
                : 'w-[92vw] sm:w-[500px] md:w-[620px] h-[78vh]'
            }`
          : 'w-full h-full'
      }`}
    >
      {/* TOP HEADER: 3 PRIMARY WORKSPACES (CHATS | ANNOUNCEMENTS | FULL CLIENTS LIST) */}
      <div className="bg-slate-950 text-white px-3 sm:px-4 py-2.5 flex items-center justify-between gap-2 border-b border-slate-800 shrink-0">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {/* TAB 1: 💬 CHATS & MESSAGES */}
          <button
            type="button"
            onClick={() => setMainViewMode('chats')}
            className={`py-1.5 px-3 rounded-xl text-xs font-black transition flex items-center gap-1.5 cursor-pointer shrink-0 ${
              mainViewMode === 'chats'
                ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                : 'text-slate-400 hover:text-white hover:bg-slate-900'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>{isAr ? 'المحادثات والرسائل' : 'Chats & Messages'}</span>
          </button>

          {/* TAB 2: 📢 OFFICIAL ANNOUNCEMENTS */}
          <button
            type="button"
            onClick={() => setMainViewMode('announcements')}
            className={`py-1.5 px-3 rounded-xl text-xs font-black transition flex items-center gap-1.5 cursor-pointer relative shrink-0 ${
              mainViewMode === 'announcements'
                ? 'bg-amber-600 text-white shadow-md shadow-amber-600/30'
                : 'text-slate-400 hover:text-white hover:bg-slate-900'
            }`}
          >
            <Radio className="w-3.5 h-3.5 text-amber-300" />
            <span>{isAr ? 'التعاميم الرسمية' : 'Official Announcements'}</span>
            {visibleBroadcasts.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[9px] font-mono font-bold bg-amber-500/20 text-amber-300">
                {visibleBroadcasts.length}
              </span>
            )}
          </button>

          {/* TAB 3: 📋 FULL CLIENTS & CONTRACT STATUS LIST (Hidden for Sales role) */}
          {!isSalesRole && (
            <button
              type="button"
              onClick={() => setMainViewMode('contracts')}
              className={`py-1.5 px-3 rounded-xl text-xs font-black transition flex items-center gap-1.5 cursor-pointer relative shrink-0 ${
                mainViewMode === 'contracts'
                  ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
                  : 'text-slate-400 hover:text-white hover:bg-slate-900'
              }`}
            >
              <ClipboardList className="w-3.5 h-3.5 text-emerald-300" />
              <span>{isAr ? 'سجل العملاء والعقود الشامل' : 'Full Clients & Contracts'}</span>
              <span className="px-1.5 py-0.2 rounded-full text-[9px] font-mono font-bold bg-emerald-500/20 text-emerald-300">
                {clients.length}
              </span>
            </button>
          )}
        </div>

        {/* Action icons (New Broadcast, Sound, Floating Controls) */}
        <div className="flex items-center gap-1.5 shrink-0">
          {canBroadcast && (
            <button
              type="button"
              onClick={() => setIsBroadcastModalOpen(true)}
              className="px-2.5 py-1 rounded-xl bg-gradient-to-r from-amber-500 to-rose-600 hover:from-amber-400 hover:to-rose-500 text-white text-[10.5px] font-black uppercase tracking-wider flex items-center gap-1 shadow-sm cursor-pointer border border-rose-400/30"
              title={isAr ? 'إرسال تعميم رسمي' : 'Send Official Announcement'}
            >
              <Radio className="w-3 h-3 text-amber-200" />
              <span className="hidden sm:inline">{isAr ? 'تعميم جديد' : 'New Broadcast'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setSoundEnabled(!soundEnabled)}
            className="p-1.5 rounded-lg bg-slate-900 text-slate-400 hover:text-white transition cursor-pointer"
            title={soundEnabled ? 'Mute' : 'Unmute'}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4 text-emerald-400" /> : <VolumeX className="w-4 h-4 text-slate-500" />}
          </button>

          {isFloating && (
            <>
              <button
                type="button"
                onClick={() => setFloatingWidth(prev => prev === 'half' ? 'wide' : prev === 'wide' ? 'full' : 'half')}
                className="p-1.5 rounded-lg bg-slate-900 text-slate-400 hover:text-white transition cursor-pointer hidden sm:block"
                title="Resize"
              >
                {floatingWidth === 'full' ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg bg-slate-900 hover:bg-rose-950 text-slate-400 hover:text-white transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* WORKSPACE 1: 💬 CHATS & DIRECT MESSAGING (PURE CHATS - NO ROOMS!) */}
      {mainViewMode === 'chats' && (
        <div className="flex-1 flex overflow-hidden relative">
          {/* Mobile switcher when on phone screen */}
          <div className="sm:hidden absolute top-0 inset-x-0 z-20 flex items-center border-b border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950 p-1 gap-1">
            <button
              type="button"
              onClick={() => setMobileView('list')}
              className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-black transition flex items-center justify-center gap-1.5 cursor-pointer ${
                mobileView === 'list' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>{isAr ? 'قائمة المحادثات' : 'Conversations'}</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileView('chat')}
              className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-black transition flex items-center justify-center gap-1.5 cursor-pointer ${
                mobileView === 'chat' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span className="truncate">
                {selectedClient ? selectedClient.name : selectedDmUser ? selectedDmUser.name : (isAr ? 'المحادثة' : 'Chat')}
              </span>
            </button>
          </div>

          {/* LEFT SIDEBAR: PURE CHAT CONVERSATIONS LIST (NO ROOMS!) */}
          <div
            className={`${
              mobileView === 'list' ? 'flex w-full pt-10 sm:pt-0' : 'hidden'
            } sm:flex ${
              isSidebarOpen ? 'sm:w-72 md:w-80 lg:w-92' : 'sm:hidden'
            } bg-slate-50 dark:bg-slate-950/70 border-r border-slate-200 dark:border-slate-800 flex-col shrink-0 overflow-y-auto`}
          >
            {/* TOP SEARCH BAR (SEARCH CLIENTS, ALL, OR TEAM) */}
            <div className="p-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sticky top-0 z-10 space-y-2 shadow-2xs">
              <div className="relative flex items-center">
                <Search className="w-4 h-4 absolute left-3 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  value={sidebarSearchQuery}
                  onChange={(e) => setSidebarSearchQuery(e.target.value)}
                  placeholder={
                    isSalesRole
                      ? (isAr ? 'ابحث عن زميل أو عضو في الفريق...' : 'Search colleague or team member...')
                      : (isAr ? 'ابحث عن عميل بالاسم أو "ALL" للكل...' : 'Search client, contract, or type "ALL"...')
                  }
                  className="w-full pl-9 pr-8 py-2 text-xs rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-indigo-500 font-medium text-slate-900 dark:text-white"
                />
                {sidebarSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setSidebarSearchQuery('')}
                    className="absolute right-2.5 p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* QUICK FILTER PILLS: ALL, CLIENTS, ACTIVE, EXPIRED, TEAM */}
              <div className="flex items-center gap-1 text-[10px] font-black uppercase tracking-wider overflow-x-auto no-scrollbar pt-0.5">
                {!isSalesRole && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setSidebarFilterTab('all');
                        setSidebarSearchQuery('');
                      }}
                      className={`py-1 px-2.5 rounded-lg text-center transition cursor-pointer shrink-0 ${
                        sidebarFilterTab === 'all'
                          ? 'bg-indigo-600 text-white shadow-xs font-black'
                          : 'text-slate-500 hover:text-slate-900 dark:hover:text-white bg-slate-100 dark:bg-slate-800/60'
                      }`}
                    >
                      {isAr ? 'الكل' : 'ALL'}
                    </button>

                    <button
                      type="button"
                      onClick={() => setSidebarFilterTab('clients')}
                      className={`py-1 px-2.5 rounded-lg text-center transition cursor-pointer flex items-center gap-1 shrink-0 ${
                        sidebarFilterTab === 'clients'
                          ? 'bg-indigo-600 text-white shadow-xs font-black'
                          : 'text-slate-500 hover:text-slate-900 dark:hover:text-white bg-slate-100 dark:bg-slate-800/60'
                      }`}
                    >
                      <Building2 className="w-2.5 h-2.5" />
                      <span>{isAr ? 'العملاء' : 'Clients'}</span>
                      {clients.length > 0 && (
                        <span className="text-[9px] px-1 rounded-full bg-slate-200 dark:bg-slate-700 font-mono">
                          {clients.length}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setSidebarFilterTab('active_contracts')}
                      className={`py-1 px-2 rounded-lg text-center transition cursor-pointer flex items-center gap-1 shrink-0 ${
                        sidebarFilterTab === 'active_contracts'
                          ? 'bg-emerald-600 text-white shadow-xs font-black'
                          : 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100'
                      }`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      <span>{isAr ? 'سارية' : 'Active'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSidebarFilterTab('expired_contracts')}
                      className={`py-1 px-2 rounded-lg text-center transition cursor-pointer flex items-center gap-1 shrink-0 ${
                        sidebarFilterTab === 'expired_contracts'
                          ? 'bg-rose-600 text-white shadow-xs font-black'
                          : 'text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100'
                      }`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                      <span>{isAr ? 'منتهية' : 'Expired'}</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setSidebarFilterTab('team')}
                  className={`py-1 px-2.5 rounded-lg text-center transition cursor-pointer flex items-center gap-1 shrink-0 ${
                    sidebarFilterTab === 'team'
                      ? 'bg-indigo-600 text-white shadow-xs font-black'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white bg-slate-100 dark:bg-slate-800/60'
                  }`}
                >
                  <UserIcon className="w-2.5 h-2.5" />
                  <span>{isAr ? 'الفريق' : 'Team'}</span>
                  <span className="text-[9px] px-1 rounded-full bg-slate-200 dark:bg-slate-700 font-mono">
                    {filteredEmployees.length}
                  </span>
                </button>
              </div>
              {isSalesRole && (
                <div className="px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-[10px] font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-amber-600" />
                  <span>{isAr ? 'المبيعات: المراسلة متاحة مع الموظفين والتعاميم فقط' : 'Sales Team: Employee Messaging & Announcements Only'}</span>
                </div>
              )}
            </div>

            {/* CONVERSATION LIST (CLIENTS + TEAM ONLY) */}
            <div className="p-2 space-y-3">
              {/* SECTION: CLIENT CONVERSATIONS (Hidden for Sales role) */}
              {!isSalesRole && (sidebarFilterTab === 'all' || sidebarFilterTab === 'clients' || sidebarFilterTab === 'active_contracts' || sidebarFilterTab === 'expired_contracts') && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between px-2 pt-1 pb-0.5">
                    <span className="text-[10px] font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400 flex items-center gap-1">
                      <Building2 className="w-3 h-3" />
                      <span>{isAr ? 'محادثات العملاء المباشرة' : 'Client Conversations'}</span>
                    </span>
                    <span className="text-[9px] font-mono text-slate-400">
                      {filteredClients.length}
                    </span>
                  </div>

                  {filteredClients.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-400 bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800">
                      {isAr ? 'لا يوجد عملاء مطابقين للبحث' : 'No clients match your search'}
                    </div>
                  ) : (
                    filteredClients.map((c) => {
                      const isSelected = selectedClient?.id === c.id;
                      const clientMessages = messages.filter(m => 
                        m.channelId === c.id || 
                        m.recipientId === c.id || 
                        m.senderId === c.id ||
                        (c.id && m.channelId && m.channelId.includes(c.id))
                      );
                      const lastMsg = clientMessages[clientMessages.length - 1];
                      const isContractActive = c.status === 'active' && (!c.endDate || new Date(c.endDate) >= new Date(new Date().setHours(0,0,0,0)));

                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setSelectedClient(c);
                            setSelectedDmUser(null);
                            setMobileView('chat');
                          }}
                          className={`w-full p-2.5 rounded-2xl flex items-center gap-2.5 transition text-left cursor-pointer border ${
                            isSelected
                              ? 'bg-indigo-600 text-white border-indigo-600 shadow-md font-bold'
                              : 'bg-white dark:bg-slate-900/80 text-slate-700 dark:text-slate-300 hover:bg-slate-100/90 dark:hover:bg-slate-800 border-slate-200/80 dark:border-slate-800'
                          }`}
                        >
                          {/* Avatar with Contract Indicator */}
                          <div className="relative shrink-0">
                            <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-xs font-black text-white shadow-xs ${
                              isSelected 
                                ? 'bg-indigo-800' 
                                : isContractActive
                                ? 'bg-gradient-to-tr from-emerald-600 to-indigo-600'
                                : 'bg-gradient-to-tr from-amber-600 to-slate-600'
                            }`}>
                              {c.name.charAt(0).toUpperCase()}
                            </div>
                            <span className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 ${
                              isSelected ? 'border-indigo-600' : 'border-white dark:border-slate-900'
                            } ${isContractActive ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                          </div>

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate font-black text-xs">
                                {isAr ? (c.nameAr || c.name) : c.name}
                              </span>
                              {lastMsg?.timestamp && (
                                <span className={`text-[8.5px] font-mono shrink-0 ${isSelected ? 'text-indigo-200' : 'text-slate-400'}`}>
                                  {new Date(lastMsg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                </span>
                              )}
                            </div>

                            {/* Contract Status & Price Sub-row */}
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <span className={`text-[9px] font-extrabold px-1.5 py-0.2 rounded ${
                                isSelected 
                                  ? 'bg-white/20 text-white' 
                                  : isContractActive
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                  : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                              }`}>
                                {isContractActive ? (isAr ? 'عقد ساري' : 'Active') : (isAr ? 'منتهي' : 'Expired')}
                              </span>
                              {(canSeeFinancials && c.pricePerClean) || c.frequency ? (
                                <span className={`text-[9.5px] font-mono ${isSelected ? 'text-indigo-200' : 'text-slate-500 dark:text-slate-400'}`}>
                                  {canSeeFinancials && c.pricePerClean ? `${c.pricePerClean} AED • ` : ''}
                                  {getFrequencyLabel(c.frequency)}
                                </span>
                              ) : null}
                            </div>

                            {/* Last message or location */}
                            <p className={`text-[10px] truncate mt-0.5 ${isSelected ? 'text-indigo-100' : 'text-slate-400'}`}>
                              {lastMsg?.content || (c.location ? `📍 ${c.location}` : (isAr ? 'اضغط للمحادثة' : 'Tap to start chat'))}
                            </p>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              )}

              {/* SECTION: DIRECT TEAM COLLEAGUES */}
              {(sidebarFilterTab === 'all' || sidebarFilterTab === 'team') && (
                <div className="space-y-1 pt-1">
                  <div className="flex items-center justify-between px-2 mb-1">
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      <UserIcon className="w-3 h-3" />
                      <span>{isAr ? 'محادثات الزملاء (1-على-1)' : 'Direct Team Chats'}</span>
                    </span>
                    <span className="text-[9px] font-mono text-slate-400">
                      {filteredEmployees.length}
                    </span>
                  </div>

                  {filteredEmployees.map((emp) => {
                    const isSelected = selectedDmUser?.id === emp.id || selectedDmUser?.email === emp.email;
                    const ids = [currentUser.id || currentUser.email, emp.id || emp.email].sort();
                    const dmKey = `dm_${ids[0]}_${ids[1]}`;
                    const dmMessages = messages.filter(m => m.channelId === dmKey);
                    const lastMsg = dmMessages[dmMessages.length - 1];

                    return (
                      <button
                        key={emp.id || emp.email}
                        type="button"
                        onClick={() => {
                          setSelectedDmUser(emp);
                          setSelectedClient(null);
                          setMobileView('chat');
                        }}
                        className={`w-full p-2.5 rounded-2xl flex items-center gap-2.5 text-xs font-bold transition text-left cursor-pointer border ${
                          isSelected
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-md font-black'
                            : 'bg-white dark:bg-slate-900/80 text-slate-700 dark:text-slate-300 hover:bg-slate-100/90 dark:hover:bg-slate-800 border-slate-200/80 dark:border-slate-800'
                        }`}
                      >
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-xs font-black text-white shrink-0 shadow-xs ${emp.avatarColor || 'bg-indigo-600'}`}>
                          {emp.name.charAt(0).toUpperCase()}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-1">
                            <span className="truncate font-black text-xs">
                              {emp.name}
                            </span>
                            <span className={`text-[9px] font-mono uppercase font-bold shrink-0 ${isSelected ? 'text-indigo-200' : 'text-slate-400'}`}>
                              [{emp.role || 'Staff'}]
                            </span>
                          </div>
                          <p className={`text-[10px] truncate ${isSelected ? 'text-indigo-100 font-medium' : 'text-slate-400'}`}>
                            {lastMsg?.content || (isAr ? 'اضغط لبدء محادثة خاصة' : 'Tap to start direct chat')}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* RIGHT CHAT AREA */}
          <div
            className={`${
              mobileView === 'chat' ? 'flex w-full pt-10 sm:pt-0' : 'hidden'
            } sm:flex flex-1 flex-col bg-white dark:bg-slate-900 min-w-0 h-full`}
          >
            {/* Active Announcement Banner if any */}
            {activeBroadcastBanner && (
              <div className="bg-gradient-to-r from-amber-500 via-rose-600 to-indigo-600 text-white px-3.5 py-2 flex items-center justify-between gap-2 shadow-md shrink-0 animate-fade-in">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="p-1 rounded-lg bg-black/20 shrink-0">
                    <Megaphone className="w-3.5 h-3.5 text-amber-200" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[10px] font-black uppercase tracking-wider font-mono mr-1 text-amber-200">
                      [{isAr ? 'تعميم رسمي' : 'OFFICIAL BROADCAST'}]:
                    </span>
                    <span className="text-xs font-black truncate">{activeBroadcastBanner.title}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMainViewMode('announcements')}
                  className="px-2.5 py-1 rounded-lg bg-black/40 hover:bg-black/60 text-white text-[10px] font-black uppercase tracking-wider shrink-0 transition cursor-pointer"
                >
                  {isAr ? 'عرض التعميم' : 'View'}
                </button>
              </div>
            )}

            {/* CHAT HEADER: CLIENT OR TEAM MEMBER */}
            <div className="px-3.5 py-2.5 bg-slate-50/90 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                {/* Mobile Back Button */}
                <button
                  type="button"
                  onClick={() => setMobileView('list')}
                  className="sm:hidden p-1.5 px-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center gap-1 shadow-sm active:scale-95 shrink-0 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" />
                  <span>{isAr ? 'المحادثات' : 'Chats'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsSidebarOpen(prev => !prev)}
                  className="hidden sm:inline-flex p-1.5 px-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800 text-xs font-bold items-center gap-1.5 hover:bg-indigo-100 cursor-pointer shrink-0"
                >
                  {isSidebarOpen ? <PanelLeftClose className="w-3.5 h-3.5" /> : <PanelLeft className="w-3.5 h-3.5" />}
                  <span>{isSidebarOpen ? (isAr ? 'إخفاء' : 'Collapse') : (isAr ? 'المحادثات' : 'Chats')}</span>
                </button>

                {/* Selected Client Header with Full Financials & Contract Status */}
                {!isSalesRole && selectedClient ? (
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-emerald-600 to-indigo-600 flex items-center justify-center text-xs font-black text-white shrink-0 shadow-xs">
                      {selectedClient.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
                          {isAr ? (selectedClient.nameAr || selectedClient.name) : selectedClient.name}
                        </span>
                        {/* Contract Status Badge */}
                        <span className={`px-2 py-0.5 rounded-md text-[9px] font-black uppercase font-mono ${
                          selectedClient.status === 'active' && (!selectedClient.endDate || new Date(selectedClient.endDate) >= new Date(new Date().setHours(0,0,0,0)))
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                            : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300 border border-rose-300 dark:border-rose-800'
                        }`}>
                          {selectedClient.status === 'active' && (!selectedClient.endDate || new Date(selectedClient.endDate) >= new Date(new Date().setHours(0,0,0,0)))
                            ? (isAr ? 'عقد ساري' : 'Active Contract')
                            : (isAr ? 'منتهي / معلق' : 'Expired / Pending')}
                        </span>

                        {selectedClient.startDate && selectedClient.endDate && (
                          <span className="hidden md:inline-block text-[9px] font-mono text-slate-400">
                            ({selectedClient.startDate} → {selectedClient.endDate})
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-[10.5px] text-slate-500 font-medium truncate">
                        <span className="font-mono">ID: {selectedClient.id}</span>
                        {canSeeFinancials && selectedClient.pricePerClean ? (
                          <>
                            <span>•</span>
                            <span className="font-bold text-slate-700 dark:text-slate-300 font-mono">
                              {selectedClient.pricePerClean} AED (+5% VAT = {Math.round(selectedClient.pricePerClean * 1.05)} AED)
                            </span>
                            <span>•</span>
                            <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                              {getFrequencyLabel(selectedClient.frequency)}
                            </span>
                          </>
                        ) : selectedClient.frequency ? (
                          <>
                            <span>•</span>
                            <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                              {getFrequencyLabel(selectedClient.frequency)}
                            </span>
                          </>
                        ) : null}
                        {selectedClient.phone && (
                          <>
                            <span>•</span>
                            <a href={`tel:${selectedClient.phone}`} className="hover:text-indigo-600 font-mono flex items-center gap-1 text-slate-600 dark:text-slate-400">
                              <PhoneCall className="w-2.5 h-2.5 text-emerald-500" />
                              <span>{selectedClient.phone}</span>
                            </a>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                ) : selectedDmUser ? (
                  <div className="flex items-center gap-2 min-w-0 truncate">
                    <div className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs font-black text-white shrink-0 shadow-xs ${selectedDmUser.avatarColor || 'bg-indigo-600'}`}>
                      {selectedDmUser.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <span className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate block">
                        {selectedDmUser.name}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400 uppercase font-bold">
                        [{selectedDmUser.role || 'Team Member'}] • {maskEmailForViewer(selectedDmUser.email, selectedDmUser.role, currentUser, isAr)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="text-xs font-bold text-slate-400">
                    {isAr ? 'اختر محادثة من القائمة للبدء' : 'Select a conversation from the sidebar'}
                  </div>
                )}
              </div>

              {/* Action Buttons: 360 Client File & In-chat search input */}
              <div className="flex items-center gap-1.5 shrink-0">
                {!isSalesRole && selectedClient && (
                  <button
                    type="button"
                    onClick={() => setProfileModalClient(selectedClient)}
                    className="p-1.5 px-2 rounded-xl bg-slate-100 hover:bg-indigo-50 dark:bg-slate-800 dark:hover:bg-indigo-950 text-indigo-600 dark:text-indigo-400 border border-slate-200 dark:border-slate-700 text-xs font-black flex items-center gap-1 cursor-pointer transition"
                    title={isAr ? 'فتح ملف العميل الشامل والعقد' : 'Open 360° Profile & Contract'}
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span className="hidden md:inline">{isAr ? 'ملف العميل 360°' : 'Client 360°'}</span>
                  </button>
                )}

                <div className="relative w-28 sm:w-40 shrink-0">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={inChatSearchQuery}
                    onChange={(e) => setInChatSearchQuery(e.target.value)}
                    placeholder={isAr ? 'بحث في الرسائل...' : 'Search chat...'}
                    className="w-full pl-8 pr-6 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none"
                  />
                  {inChatSearchQuery && (
                    <button onClick={() => setInChatSearchQuery('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* MESSAGES FEED */}
            <div className="flex-1 p-3.5 sm:p-4 overflow-y-auto space-y-3.5 bg-slate-50/50 dark:bg-slate-900/50">
              {displayedMessages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-400 space-y-2">
                  <div className="p-4 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400">
                    <MessageSquare className="w-8 h-8" />
                  </div>
                  <h4 className="text-sm font-black text-slate-700 dark:text-slate-300">
                    {selectedClient 
                      ? (isAr ? `محادثة مع (${selectedClient.nameAr || selectedClient.name})` : `Conversation with ${selectedClient.name}`)
                      : (isAr ? 'لا توجد رسائل سابقة هنا' : 'No messages in this chat yet')}
                  </h4>
                  <p className="text-xs text-slate-400 max-w-sm">
                    {selectedClient
                      ? (isAr ? 'يمكنك إرسال التحديثات الميدانية والصور وتأكيدات الصيانة مباشرة للعميل.' : 'Send route updates, service confirmations, and photos directly.')
                      : (isAr ? 'ابدأ بكتابة رسالة أو إرفاق صورة بالأسفل.' : 'Start the conversation below.')}
                  </p>
                </div>
              ) : (
                displayedMessages.map((msg, index) => {
                  const isMe = msg.senderId === (currentUser.id || currentUser.email);
                  const isClient = msg.senderRole === 'client';
                  const tagInfo = QUICK_TAGS.find(t => t.id === msg.tag);

                  return (
                    <div
                      key={msg.id || index}
                      className={`flex flex-col ${isMe ? 'items-end' : 'items-start'} space-y-1 animate-fade-in`}
                    >
                      {/* Sender Info for incoming messages */}
                      {!isMe && (
                        <div className="flex items-center gap-1.5 px-1">
                          <span className={`text-[10px] font-black uppercase tracking-wider ${isClient ? 'text-emerald-600 dark:text-emerald-400' : 'text-indigo-600 dark:text-indigo-400'}`}>
                            {msg.senderName}
                          </span>
                          <span className="text-[9px] font-mono text-slate-400">
                            [{isClient ? (isAr ? 'عميل' : 'Client') : (msg.senderRole || 'Staff')}]
                          </span>
                        </div>
                      )}

                      {/* Message Bubble */}
                      <div
                        className={`max-w-[85%] sm:max-w-[70%] rounded-2xl p-3 shadow-2xs space-y-2 ${
                          isMe
                            ? 'bg-indigo-600 text-white rounded-tr-xs'
                            : isClient
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-slate-800 dark:text-slate-100 rounded-tl-xs'
                            : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-tl-xs'
                        }`}
                      >
                        {/* Quick Tag Badge */}
                        {tagInfo && (
                          <span className={`inline-block text-[9.5px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md border ${tagInfo.color}`}>
                            {isAr ? tagInfo.labelAr : tagInfo.labelEn}
                          </span>
                        )}

                        {/* Image Attachment */}
                        {msg.mediaUrl && (
                          <div className="rounded-xl overflow-hidden border border-black/10">
                            <img
                              src={msg.mediaUrl}
                              alt="Attached"
                              className="w-full max-h-60 object-cover cursor-pointer hover:opacity-95 transition"
                              onClick={() => setPreviewImage(msg.mediaUrl || null)}
                            />
                          </div>
                        )}

                        {/* Text Content */}
                        {msg.content && (
                          <p className="text-xs sm:text-sm whitespace-pre-wrap leading-relaxed font-medium">
                            {msg.content}
                          </p>
                        )}

                        {/* Timestamp & Delivery status */}
                        <div className={`flex items-center justify-end gap-1 text-[9px] font-mono ${isMe ? 'text-indigo-200' : 'text-slate-400'}`}>
                          <span>
                            {msg.timestamp ? new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                          </span>
                          {isMe && <CheckCheck className="w-3 h-3 text-indigo-200" />}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* QUICK CANNED REPLIES CHIPS FOR CLIENTS */}
            {selectedClient && (
              <div className="px-3 py-1.5 bg-slate-100 dark:bg-slate-950/80 border-t border-slate-200 dark:border-slate-800 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
                <span className="text-[9.5px] font-bold text-slate-400 shrink-0 uppercase tracking-wider">
                  {isAr ? 'ردود سريعة:' : 'Quick:'}
                </span>
                <button
                  type="button"
                  onClick={() => sendCannedResponse(isAr ? '📍 فريق العمليات الميداني في الطريق إلى موقعكم الآن.' : '📍 Our field suction unit is currently en route to your site.')}
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-sky-950 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-[10px] font-bold shrink-0 cursor-pointer"
                >
                  📍 {isAr ? 'في الطريق إليكم' : 'En Route'}
                </button>
                <button
                  type="button"
                  onClick={() => sendCannedResponse(isAr ? '✅ تم إنجاز صيانة وسحب مصيدة الدهون بنجاح وتوثيق التقرير في البوابة.' : '✅ Grease trap maintenance successfully completed. Report logged in portal.')}
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-[10px] font-bold shrink-0 cursor-pointer"
                >
                  ✅ {isAr ? 'تم إنجاز الخدمة' : 'Completed'}
                </button>
                <button
                  type="button"
                  onClick={() => sendCannedResponse(isAr ? '📋 يرجى تأكيد موعد الزيارة الدورية القادمة المجدولة لمصيدة الدهون.' : '📋 Please confirm your availability for the next scheduled periodic service.')}
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-[10px] font-bold shrink-0 cursor-pointer"
                >
                  📋 {isAr ? 'تأكيد الموعد' : 'Confirm Visit'}
                </button>
                <button
                  type="button"
                  onClick={() => sendCannedResponse(isAr ? '💳 تم رفع الفاتورة الشهرية وكشف الحساب عبر بوابتكم الخاصة.' : '💳 Periodic maintenance invoice and TRN statement uploaded to your portal.')}
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-amber-50 dark:hover:bg-amber-950 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-[10px] font-bold shrink-0 cursor-pointer"
                >
                  💳 {isAr ? 'فاتورة الصيانة' : 'Invoice Ready'}
                </button>
              </div>
            )}

            {/* COMPOSER BAR */}
            <form onSubmit={handleSendMessage} className="p-3 bg-white dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 space-y-2 shrink-0">
              {/* Attached Image Preview */}
              {attachedImage && (
                <div className="relative inline-block">
                  <img src={attachedImage} alt="Attached Preview" className="w-16 h-16 object-cover rounded-xl border border-slate-300 dark:border-slate-700" />
                  <button
                    type="button"
                    onClick={() => setAttachedImage(null)}
                    className="absolute -top-1.5 -right-1.5 p-0.5 rounded-full bg-rose-600 text-white cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}

              {/* Tag selector chips */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {QUICK_TAGS.map((tag) => {
                  const isSelected = selectedTag === tag.id;
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() => setSelectedTag(isSelected ? undefined : tag.id as any)}
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider border transition cursor-pointer shrink-0 ${
                        isSelected ? tag.color + ' ring-2 ring-indigo-500' : 'bg-slate-100 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {isAr ? tag.labelAr : tag.labelEn}
                    </button>
                  );
                })}
              </div>

              {/* Input row */}
              <div className="flex items-center gap-2">
                <input
                  type="file"
                  accept="image/*"
                  ref={fileInputRef}
                  onChange={handleImageUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-600 dark:text-slate-300 transition cursor-pointer shrink-0"
                  title="Attach Photo"
                >
                  <ImageIcon className="w-4 h-4" />
                </button>

                <input
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder={
                    selectedClient 
                      ? (isAr ? `اكتب رسالة إلى (${selectedClient.nameAr || selectedClient.name})...` : `Message ${selectedClient.name}...`)
                      : (isAr ? 'اكتب رسالة...' : 'Type your message...')
                  }
                  className="flex-1 px-4 py-2 text-xs sm:text-sm bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-indigo-500 font-medium"
                />

                <button
                  type="submit"
                  disabled={isSending || (!inputText.trim() && !attachedImage)}
                  className="p-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl transition text-xs font-black flex items-center gap-1.5 cursor-pointer shrink-0 shadow-sm"
                >
                  {isSending ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <span>{isAr ? 'إرسال' : 'Send'}</span>
                      <Send className="w-3.5 h-3.5 rtl:rotate-180" />
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* WORKSPACE 2: 📢 OFFICIAL ANNOUNCEMENTS FEED */}
      {mainViewMode === 'announcements' && (
        <div className="flex-1 flex flex-col bg-slate-50 dark:bg-slate-900 overflow-y-auto">
          {/* Announcements Header */}
          <div className="p-4 sm:p-5 bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div>
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-amber-500/10 text-amber-500">
                  <Radio className="w-5 h-5" />
                </div>
                <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                  {isAr ? 'التعاميم والإعلانات الرسمية المعتمدة' : 'Official Operations Bulletins & Announcements'}
                </h3>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {isAr 
                  ? 'البلاغات الإدارية المعتمدة، التوجيهات التشغيلية، وبلاغات الطوارئ العامة لكافة الموظفين والعملاء.'
                  : 'Official management notices, operational directives, and priority alerts dispatched across all active devices.'}
              </p>
            </div>

            <div className="flex items-center gap-2">
              {canBroadcast && (
                <button
                  type="button"
                  onClick={() => setIsBroadcastModalOpen(true)}
                  className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-amber-500 via-rose-500 to-indigo-600 hover:from-amber-400 hover:to-indigo-500 text-white text-xs font-black uppercase tracking-wider flex items-center gap-2 shadow-md shadow-rose-900/20 transition cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{isAr ? 'إرسال تعميم جديد' : 'New Announcement'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Filter chips & Search */}
          <div className="p-3 sm:px-5 bg-slate-100/60 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setAnnouncementFilter('all')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  announcementFilter === 'all'
                    ? 'bg-amber-600 text-white shadow-xs font-black'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                {isAr ? 'جميع التعاميم' : 'All Announcements'} ({visibleBroadcasts.length})
              </button>
              <button
                type="button"
                onClick={() => setAnnouncementFilter('urgent')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                  announcementFilter === 'urgent'
                    ? 'bg-rose-600 text-white shadow-xs font-black'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <span>🚨 {isAr ? 'عاجل وهام' : 'Urgent Only'}</span>
              </button>
              <button
                type="button"
                onClick={() => setAnnouncementFilter('employees')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                  announcementFilter === 'employees'
                    ? 'bg-indigo-600 text-white shadow-xs font-black'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <span>👥 {isAr ? 'فريق العمل' : 'For Team'}</span>
              </button>
              {!isSalesRole && (
                <button
                  type="button"
                  onClick={() => setAnnouncementFilter('clients')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                    announcementFilter === 'clients'
                      ? 'bg-emerald-600 text-white shadow-xs font-black'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  <span>🏢 {isAr ? 'العملاء' : 'For Clients'}</span>
                </button>
              )}
            </div>

            <div className="relative w-full sm:w-56">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={inChatSearchQuery}
                onChange={(e) => setInChatSearchQuery(e.target.value)}
                placeholder={isAr ? 'بحث في التعاميم...' : 'Search announcements...'}
                className="w-full pl-8 pr-7 py-1.5 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none"
              />
              {inChatSearchQuery && (
                <button onClick={() => setInChatSearchQuery('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {/* Announcements Cards Stream */}
          <div className="p-4 sm:p-6 space-y-4 max-w-5xl mx-auto w-full">
            {filteredAnnouncements.map((broad) => {
              const isUrgent = broad.priority === 'urgent';
              return (
                <div
                  key={broad.id}
                  className={`bg-white dark:bg-slate-950 rounded-2xl border p-4 sm:p-5 shadow-xs transition hover:shadow-md space-y-3 ${
                    isUrgent 
                      ? 'border-rose-300 dark:border-rose-900/60 ring-1 ring-rose-500/20' 
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  {/* Top Meta Bar */}
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <span className={`px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase font-mono ${
                        isUrgent 
                          ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300' 
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                      }`}>
                        {isUrgent ? (isAr ? '🚨 عاجل وهام' : '🚨 URGENT ALERT') : (isAr ? '📢 بلاغ رسمي' : '📢 OFFICIAL BULLETIN')}
                      </span>

                      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {broad.audienceType === 'all_employees' 
                          ? (isAr ? '👥 لكافة الموظفين' : 'For Team') 
                          : broad.audienceType === 'all_clients'
                          ? (isAr ? '🏢 لكافة العملاء' : 'For Clients')
                          : (isAr ? '🎯 جهات اتصال محددة' : 'Custom Recipients')}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 text-xs text-slate-400 font-mono">
                      <Clock className="w-3.5 h-3.5" />
                      <span>{new Date(broad.timestamp || broad.createdAt || Date.now()).toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                    </div>
                  </div>

                  {/* Title & Message */}
                  <div>
                    <h4 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
                      {isAr ? (broad.titleAr || broad.title) : broad.title}
                    </h4>
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-2 leading-relaxed whitespace-pre-line font-medium">
                      {isAr ? (broad.messageAr || broad.message) : broad.message}
                    </p>

                    {broad.mediaUrl && (
                      <div className="mt-3">
                        <img
                          src={broad.mediaUrl}
                          alt="Attachment"
                          className="max-h-72 rounded-xl object-cover border border-slate-200 dark:border-slate-800"
                        />
                      </div>
                    )}
                  </div>

                  {/* Footer */}
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
                    <div className="flex items-center gap-1.5 font-medium">
                      <span className="text-slate-400">{isAr ? 'المرسل:' : 'By:'}</span>
                      <span className="font-bold text-slate-800 dark:text-slate-200">{broad.senderName || 'Management'}</span>
                      {broad.senderRole && (
                        <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 uppercase font-bold">
                          {broad.senderRole}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-emerald-600 font-bold flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                        <span>{isAr ? 'معتمد رسمياً' : 'Verified'}</span>
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* WORKSPACE 3: 📋 FULL CLIENTS & CONTRACT STATUS LIST */}
      {mainViewMode === 'contracts' && (
        <div className="flex-1 flex flex-col bg-slate-50 dark:bg-slate-900 overflow-y-auto">
          {/* Header */}
          <div className="p-4 sm:p-5 bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div>
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                  <ClipboardList className="w-5 h-5" />
                </div>
                <h3 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                  {isAr ? 'سجل العملاء والعقود الشامل (مع الحالة والأسعار والضريبة)' : 'Full Clients & Contract Status Directory'}
                </h3>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {isAr
                  ? 'قائمة شاملة بجميع المنشآت والمتعاقدين مع تفاصيل العقود: الحالة (ساري / منتهي)، السعر، ضريبة 5% (VAT)، الإجمالي، دورية التنظيف، وتواريخ بداية ونهاية العقد.'
                  : 'Complete contractor directory with real-time contract status (Active/Expired), price, 5% VAT, total, frequency, and start/end dates.'}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <span className="px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 font-mono text-xs font-black">
                {filteredContractsList.length} {isAr ? 'منشأة' : 'Clients'}
              </span>
            </div>
          </div>

          {/* Metric KPI Cards */}
          <div className={`p-4 sm:px-6 grid grid-cols-2 sm:grid-cols-3 ${canSeeFinancials ? 'lg:grid-cols-6' : 'lg:grid-cols-3'} gap-3 shrink-0 bg-slate-100/40 dark:bg-slate-900/40 border-b border-slate-200 dark:border-slate-800`}>
            <div className="p-3 bg-white dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs">
              <span className="text-[10px] font-black uppercase text-slate-400 block">{isAr ? 'إجمالي العملاء' : 'Total Clients'}</span>
              <span className="text-lg font-black text-slate-900 dark:text-white font-mono">{contractsMetrics.total}</span>
            </div>

            <div className="p-3 bg-white dark:bg-slate-950 rounded-xl border border-emerald-200 dark:border-emerald-900 shadow-2xs">
              <span className="text-[10px] font-black uppercase text-emerald-600 block">{isAr ? 'عقود سارية (نشطة)' : 'Active Contracts'}</span>
              <span className="text-lg font-black text-emerald-700 dark:text-emerald-400 font-mono">
                {contractsMetrics.activeCount} <span className="text-[10px] font-normal">({contractsMetrics.total > 0 ? Math.round((contractsMetrics.activeCount / contractsMetrics.total) * 100) : 0}%)</span>
              </span>
            </div>

            <div className="p-3 bg-white dark:bg-slate-950 rounded-xl border border-rose-200 dark:border-rose-900 shadow-2xs">
              <span className="text-[10px] font-black uppercase text-rose-600 block">{isAr ? 'عقود منتهية / معلقة' : 'Expired / Pending'}</span>
              <span className="text-lg font-black text-rose-700 dark:text-rose-400 font-mono">{contractsMetrics.expiredCount}</span>
            </div>

            {canSeeFinancials && (
              <>
                <div className="p-3 bg-white dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs">
                  <span className="text-[10px] font-black uppercase text-slate-400 block">{isAr ? 'قيمة العقود الشهرية' : 'Monthly Base'}</span>
                  <span className="text-base font-black text-slate-900 dark:text-white font-mono">{contractsMetrics.totalMonthlyValue.toLocaleString()} <span className="text-[9px]">AED</span></span>
                </div>

                <div className="p-3 bg-white dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 shadow-2xs">
                  <span className="text-[10px] font-black uppercase text-slate-400 block">{isAr ? 'ضريبة القيمة المضافة 5%' : 'VAT 5%'}</span>
                  <span className="text-base font-black text-slate-700 dark:text-slate-300 font-mono">{contractsMetrics.totalVat.toLocaleString()} <span className="text-[9px]">AED</span></span>
                </div>

                <div className="p-3 bg-white dark:bg-slate-950 rounded-xl border border-indigo-200 dark:border-indigo-900 shadow-2xs">
                  <span className="text-[10px] font-black uppercase text-indigo-600 block">{isAr ? 'الإجمالي مع الضريبة' : 'Gross Total'}</span>
                  <span className="text-base font-black text-indigo-600 dark:text-indigo-400 font-mono">{contractsMetrics.grossTotal.toLocaleString()} <span className="text-[9px]">AED</span></span>
                </div>
              </>
            )}
          </div>

          {/* Filters Bar */}
          <div className="p-3 sm:px-6 bg-slate-100/60 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setContractsFilterStatus('all')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  contractsFilterStatus === 'all'
                    ? 'bg-indigo-600 text-white shadow-xs font-black'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                {isAr ? 'جميع العقود' : 'All Contracts'} ({clients.length})
              </button>
              <button
                type="button"
                onClick={() => setContractsFilterStatus('active')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                  contractsFilterStatus === 'active'
                    ? 'bg-emerald-600 text-white shadow-xs font-black'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-emerald-400" />
                <span>{isAr ? 'العقود السارية (نشطة)' : 'Active Contracts Only'}</span>
              </button>
              <button
                type="button"
                onClick={() => setContractsFilterStatus('expired')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                  contractsFilterStatus === 'expired'
                    ? 'bg-rose-600 text-white shadow-xs font-black'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-rose-400" />
                <span>{isAr ? 'المنتهية / للتجديد' : 'Expired / Due for Renewal'}</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={contractsSearchQuery}
                  onChange={(e) => setContractsSearchQuery(e.target.value)}
                  placeholder={isAr ? 'بحث بالاسم، الكود، الهاتف...' : 'Search name, code, phone...'}
                  className="w-full pl-8 pr-7 py-1.5 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none"
                />
                {contractsSearchQuery && (
                  <button onClick={() => setContractsSearchQuery('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              <select
                value={contractsSortBy}
                onChange={(e) => setContractsSortBy(e.target.value as any)}
                className="py-1.5 px-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200"
              >
                <option value="name">{isAr ? 'ترتيب: بالاسم' : 'Sort: Name'}</option>
                {canSeeFinancials && (
                  <option value="price">{isAr ? 'ترتيب: بالسعر الأعلى' : 'Sort: Highest Price'}</option>
                )}
                <option value="date">{isAr ? 'ترتيب: بتاريخ الانتهاء' : 'Sort: Expiry Date'}</option>
              </select>
            </div>
          </div>

          {/* Full Table */}
          <div className="p-4 sm:p-6 overflow-x-auto">
            <div className="bg-white dark:bg-slate-950 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 font-mono">
                    <th className="py-3 px-4">{isAr ? 'المنشأة والرمز' : 'Client Name & ID'}</th>
                    <th className="py-3 px-4">{isAr ? 'حالة العقد' : 'Contract Status'}</th>
                    {canSeeFinancials && (
                      <>
                        <th className="py-3 px-4 text-right">{isAr ? 'السعر (AED)' : 'Price (AED)'}</th>
                        <th className="py-3 px-4 text-right">{isAr ? 'الضريبة 5% (VAT)' : 'Tax (5% VAT)'}</th>
                        <th className="py-3 px-4 text-right">{isAr ? 'الإجمالي مع الضريبة' : 'Total Price'}</th>
                      </>
                    )}
                    <th className="py-3 px-4">{isAr ? 'دورية التنظيف' : 'Frequency'}</th>
                    <th className="py-3 px-4">{isAr ? 'تاريخ بداية العقد' : 'Start Date'}</th>
                    <th className="py-3 px-4">{isAr ? 'تاريخ نهاية العقد' : 'End Date'}</th>
                    <th className="py-3 px-4 text-right">{isAr ? 'إجراء' : 'Action'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredContractsList.map((client) => {
                    const price = Number(client.pricePerClean) || 0;
                    const tax = Math.round(price * 0.05 * 100) / 100;
                    const total = Math.round((price + tax) * 100) / 100;
                    const isContractActive = client.status === 'active' && (!client.endDate || new Date(client.endDate) >= new Date(new Date().setHours(0,0,0,0)));

                    return (
                      <tr key={client.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-900/60 transition-colors">
                        <td className="py-3.5 px-4">
                          <div className="flex flex-col">
                            <span className="font-extrabold text-slate-900 dark:text-white text-xs sm:text-sm">
                              {client.name}
                            </span>
                            {client.nameAr && (
                              <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                                {client.nameAr}
                              </span>
                            )}
                            <div className="flex items-center gap-1.5 mt-0.5 font-mono text-[9.5px] text-slate-400">
                              <span>ID: {client.id}</span>
                              {client.clientUniqueCode && <span>• Code: {client.clientUniqueCode}</span>}
                              {client.branchName && <span>• {client.branchName}</span>}
                              {client.phone && <span>• {client.phone}</span>}
                            </div>
                          </div>
                        </td>

                        {/* Contract Status (Active or Not) */}
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider border shadow-2xs whitespace-nowrap ${
                            isContractActive
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950 dark:text-emerald-300'
                              : client.status === 'expired' || (client.endDate && new Date(client.endDate) < new Date())
                              ? 'bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950 dark:text-rose-300'
                              : 'bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950 dark:text-amber-300'
                          }`}>
                            <span>
                              {isContractActive
                                ? (isAr ? 'عقد ساري (نشط)' : 'Contract Active')
                                : client.status === 'expired' || (client.endDate && new Date(client.endDate) < new Date())
                                ? (isAr ? 'عقد منتهي' : 'Contract Expired')
                                : (isAr ? 'معلق / للتجديد' : 'Pending')}
                            </span>
                          </span>
                        </td>

                        {/* Price, Tax & Total */}
                        {canSeeFinancials && (
                          <>
                            <td className="py-3.5 px-4 text-right whitespace-nowrap font-extrabold text-slate-900 dark:text-white font-mono tabular-nums">
                              {price.toLocaleString()} <span className="text-[10px] text-slate-400 font-normal">AED</span>
                            </td>

                            <td className="py-3.5 px-4 text-right whitespace-nowrap font-mono text-slate-600 dark:text-slate-400">
                              <span className="bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700">
                                {tax.toFixed(2)} AED
                              </span>
                            </td>

                            <td className="py-3.5 px-4 text-right whitespace-nowrap font-mono font-black text-indigo-600 dark:text-indigo-400">
                              <span className="bg-indigo-50 dark:bg-indigo-950/80 px-2 py-0.5 rounded-md border border-indigo-200 dark:border-indigo-800">
                                {total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
                              </span>
                            </td>
                          </>
                        )}

                        {/* Frequency */}
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className="font-bold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded-md text-[11px]">
                            {getFrequencyLabel(client.frequency)}
                          </span>
                        </td>

                        {/* Contract Start Date */}
                        <td className="py-3.5 px-4 whitespace-nowrap font-mono text-slate-700 dark:text-slate-300">
                          {client.startDate || <span className="text-slate-300 italic">—</span>}
                        </td>

                        {/* Contract End Date */}
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className={`font-mono ${
                            client.endDate && new Date(client.endDate) < new Date()
                              ? 'text-rose-600 dark:text-rose-400 font-black'
                              : 'text-slate-700 dark:text-slate-300'
                          }`}>
                            {client.endDate || <span className="text-slate-300 italic">Open-Ended</span>}
                          </span>
                        </td>

                        {/* Action Buttons: Chat Now, Call, 360 Profile */}
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedClient(client);
                                setSelectedDmUser(null);
                                setMainViewMode('chats');
                                setMobileView('chat');
                              }}
                              className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-black flex items-center gap-1 cursor-pointer transition shadow-2xs"
                              title={isAr ? 'محادثة فورية مع العميل' : 'Chat with Client'}
                            >
                              <MessageSquare className="w-3 h-3" />
                              <span>{isAr ? 'محادثة' : 'Chat'}</span>
                            </button>

                            {client.phone && (
                              <a
                                href={`tel:${client.phone}`}
                                className="p-1 rounded-lg bg-emerald-50 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-100 transition"
                                title="Call Client"
                              >
                                <PhoneCall className="w-3.5 h-3.5" />
                              </a>
                            )}

                            <button
                              type="button"
                              onClick={() => setProfileModalClient(client)}
                              className="p-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 transition cursor-pointer"
                              title={isAr ? 'فتح ملف العميل والعقد 360°' : 'Client 360° Profile'}
                            >
                              <FolderOpen className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Broadcast Creation Modal */}
      <BroadcastModal
        isOpen={isBroadcastModalOpen}
        onClose={() => setIsBroadcastModalOpen(false)}
        currentUser={currentUser}
        userProfiles={userProfiles}
        clients={clients}
        onBroadcastSent={(b) => {
          setBroadcastsList((prev) => [b, ...prev.filter(x => x.id !== b.id)]);
        }}
      />

      {/* 360 Client Profile Modal */}
      {profileModalClient && (
        <ClientProfileModal
          client={profileModalClient}
          serviceLogs={serviceLogs}
          billingRecords={billingRecords}
          currentUser={currentUser}
          isOpen={true}
          onClose={() => setProfileModalClient(null)}
        />
      )}

      {/* Fullscreen Image Preview */}
      {previewImage && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 backdrop-blur-xs cursor-pointer"
          onClick={() => setPreviewImage(null)}
        >
          <div className="relative max-w-4xl max-h-[90vh]">
            <img src={previewImage} alt="Fullscreen Preview" className="max-w-full max-h-[85vh] object-contain rounded-2xl shadow-2xl" />
            <button
              onClick={() => setPreviewImage(null)}
              className="absolute top-2 right-2 p-2 bg-black/60 hover:bg-black text-white rounded-full transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
