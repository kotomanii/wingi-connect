import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useLanguage } from '../utils/LanguageContext';
import WingiLogo from './WingiLogo';
import SaveActionButton from './SaveActionButton';
import { showAppToast } from '../utils/appToast';
import FloatingScrollButton from './FloatingScrollButton';
import { Client } from '../types';
import TrustedClientsBanner from './TrustedClientsBanner';
import ServiceMenuExporter from './ServiceMenuExporter';
import { db, collection, getDocs, getDoc, onSnapshot, query, where, setDoc, doc } from '../firebase';
import { getFastClient, saveFastClient } from '../utils/portalFastStorage';
import {
  Home,
  ShieldCheck,
  Building2,
  Users,
  UserCheck,
  Search,
  ArrowRight,
  Phone,
  MessageSquare,
  CheckCircle2,
  AlertTriangle,
  Sun,
  Moon,
  BookOpen,
  Copy,
  Check,
  ChevronDown,
  ChevronRight,
  Send,
  PlusCircle,
  QrCode,
  XCircle,
  CalendarCheck,
  HelpCircle,
  Eye,
  SlidersHorizontal,
  Layers,
  Sparkles,
  FileText
} from 'lucide-react';
import AppTourModal from './AppTourModal';
import { APP_VERSION } from '../version';

interface HomePageProps {
  clients: Client[];
  onSelectClientPortal: () => void;
  onSelectEmployeePortal: () => void;
  onSelectDirectClient?: (client: Client) => void;
  onSelectGuestMode?: () => void;
  initialServiceOrder?: { serviceName: string; notes?: string } | null;
  onClearInitialServiceOrder?: () => void;
}

interface RecentServiceRequest {
  requestNumber: string;
  clientName: string;
  serviceType: string;
  date: string;
  status: string;
}

type HomeAppTab = 'home' | 'request_service' | 'track_request' | 'browse_services';

const CORE_SERVICE_OPTIONS = [
  {
    value: 'Grease Trap Suction & Deep Cleaning',
    labelEn: 'Grease Trap Suction & Deep Cleaning',
    labelAr: 'شفط وتنظيف شامل لمصيدة الدهون'
  },
  {
    value: 'Periodic Maintenance Contract',
    labelEn: 'Annual Maintenance Contract (SLA)',
    labelAr: 'عقد صيانة دوري معتمد (SLA)'
  },
  {
    value: '24/7 Emergency Overflow Suction',
    labelEn: '24/7 Emergency Overflow & Blockage',
    labelAr: 'طوارئ طفح وانسداد فوري 24/7'
  },
  {
    value: 'Sewage Unblockage / Maintenance',
    labelEn: 'Drainage & Sewage Unblockage',
    labelAr: 'تسليك وصيانة شبكات الصرف الصحي'
  },
  {
    value: 'Other / Not Sure',
    labelEn: 'Other Service / Need Site Inspection',
    labelAr: 'خدمة أخرى / أطلب معاينة مجانية'
  }
];

export default function HomePage({
  clients,
  onSelectClientPortal,
  onSelectEmployeePortal,
  onSelectDirectClient,
  onSelectGuestMode,
  initialServiceOrder,
  onClearInitialServiceOrder
}: HomePageProps) {
  const { language, setLanguage, isRtl, theme, setTheme } = useLanguage();
  const isAr = language === 'ar';

  // Mobile-app-first tab screen switcher
  const [homeToolTab, setHomeToolTab] = useState<HomeAppTab>('home');

  // 1. Quick Service Request Form State
  const [reqEstName, setReqEstName] = useState('');
  const [reqContactPerson, setReqContactPerson] = useState('');
  const [reqPhone, setReqPhone] = useState('');
  const [reqLocation, setReqLocation] = useState('Al Ain');
  const [reqServiceType, setReqServiceType] = useState('Grease Trap Suction & Deep Cleaning');
  const [reqTrapCapacity, setReqTrapCapacity] = useState('Medium Commercial (150 - 500 L)');
  const [reqPreferredDate, setReqPreferredDate] = useState(() => {
    const tmrw = new Date();
    tmrw.setDate(tmrw.getDate() + 1);
    return tmrw.toISOString().split('T')[0];
  });
  const [reqPreferredTime, setReqPreferredTime] = useState('Morning (08:00 - 12:00)');
  const [reqNotes, setReqNotes] = useState('');
  const [showOptionalReqFields, setShowOptionalReqFields] = useState(false);
  const [reqFormError, setReqFormError] = useState<string | null>(null);
  const [isSubmittingServiceReq, setIsSubmittingServiceReq] = useState(false);
  const [submittedReqNumber, setSubmittedReqNumber] = useState<string | null>(null);
  const [copiedReqNumber, setCopiedReqNumber] = useState(false);

  // 2. Live Request Status Tracker State
  const [trackReqNumberInput, setTrackReqNumberInput] = useState('');
  const [isTrackingLoading, setIsTrackingLoading] = useState(false);
  const [trackedRequest, setTrackedRequest] = useState<any | null>(null);
  const [trackSearchError, setTrackSearchError] = useState<string | null>(null);
  const trackUnsubRef = useRef<(() => void) | null>(null);
  const [recentRequestsList, setRecentRequestsList] = useState<RecentServiceRequest[]>(() => {
    try {
      const saved = localStorage.getItem('wingi_recent_service_requests');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // 3. Concise 3-Tap Plan Helper State
  const [planWorkType, setPlanWorkType] = useState<'fast_food' | 'casual_dining' | 'cafe_bakery' | 'central_kitchen'>('fast_food');
  const [planTrapCapacity, setPlanTrapCapacity] = useState<number>(300);
  const [planDailyMeals, setPlanDailyMeals] = useState<'light' | 'medium' | 'heavy'>('medium');

  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(null);
  const [showFaqSection, setShowFaqSection] = useState(false);
  const [showServiceBrochureModal, setShowServiceBrochureModal] = useState(false);
  const [isGuestTourOpen, setIsGuestTourOpen] = useState<boolean>(false);
  const [isGuestTourForceReplay, setIsGuestTourForceReplay] = useState<boolean>(false);

  const [isolatedRememberedClient, setIsolatedRememberedClient] = useState<Client | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (localStorage.getItem('wingi_portal_remember_me') === 'false') return;
    const savedId =
      localStorage.getItem('wingi_portal_remember_client_id') ||
      localStorage.getItem('wingi_portal_client_id');
    if (!savedId) return;

    const fromProp = (clients || []).find((c) => c.id === savedId);
    if (fromProp) {
      setIsolatedRememberedClient(fromProp);
      return;
    }

    let cancelled = false;
    getFastClient(savedId).then((cached) => {
      if (!cancelled && cached) setIsolatedRememberedClient(cached);
    }).catch(() => {});

    getDoc(doc(db, 'clients', savedId)).then((snap: any) => {
      if (cancelled) return;
      const exists = snap && (typeof snap.exists === 'function' ? snap.exists() : Boolean(snap.exists));
      if (exists && typeof snap.data === 'function') {
        const fetched = { id: snap.id, ...(snap.data() as Omit<Client, 'id'>) };
        setIsolatedRememberedClient(fetched);
        saveFastClient(fetched);
      }
    }).catch(() => {});

    return () => { cancelled = true; };
  }, [clients]);

  // Detect remembered client on this device for 1-tap portal entry
  const rememberedClient = useMemo(() => {
    if (typeof window === 'undefined') return null;
    try {
      if (localStorage.getItem('wingi_portal_remember_me') === 'false') return null;
      const savedId =
        localStorage.getItem('wingi_portal_remember_client_id') ||
        localStorage.getItem('wingi_portal_client_id');
      if (!savedId) return null;
      if (clients && clients.length > 0) {
        return clients.find((c) => c.id === savedId) || isolatedRememberedClient;
      }
      return isolatedRememberedClient;
    } catch {
      return null;
    }
  }, [clients, isolatedRememberedClient]);

  // Clean up live tracking subscription on unmount
  useEffect(() => {
    return () => {
      if (trackUnsubRef.current) {
        trackUnsubRef.current();
        trackUnsubRef.current = null;
      }
    };
  }, []);

  const switchTab = (next: HomeAppTab) => {
    setHomeToolTab(next);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Pre-fill Request a Service form when redirected from Service Menu "Order Service"
  useEffect(() => {
    if (initialServiceOrder) {
      setSubmittedReqNumber(null);
      setReqFormError(null);
      setReqServiceType(initialServiceOrder.serviceName || 'Grease Trap Suction & Deep Cleaning');
      if (initialServiceOrder.notes) {
        setReqNotes(initialServiceOrder.notes);
        setShowOptionalReqFields(true);
      }
      switchTab('request_service');
      onClearInitialServiceOrder?.();
    }
  }, [initialServiceOrder, onClearInitialServiceOrder]);

  const playSuccessChime = () => {
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(523.25, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(783.99, ctx.currentTime + 0.15);
      osc.frequency.exponentialRampToValueAtTime(1046.5, ctx.currentTime + 0.3);
      gain.gain.setValueAtTime(0.18, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.45);
    } catch {}
  };

  const generateRequestNumber = () => {
    const year = new Date().getFullYear();
    const rand = Math.floor(1000 + Math.random() * 9000);
    return `WN-${year}-${rand}`;
  };

  // Submit Quick Service Request
  const handleSubmitNewClientRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setReqFormError(null);
    if (!reqEstName.trim() || !reqPhone.trim()) {
      setReqFormError(
        isAr
          ? 'يرجى إدخال اسم المطعم أو المنشأة ورقم الهاتف للتواصل.'
          : 'Please enter your restaurant or facility name and a contact phone number.'
      );
      return;
    }

    setIsSubmittingServiceReq(true);
    const newReqNumber = generateRequestNumber();
    const docId = `req_${Date.now()}_${newReqNumber.replace(/[^a-zA-Z0-9]/g, '')}`;

    const newRequestData = {
      id: docId,
      requestNumber: newReqNumber,
      isNewClient: true,
      clientId: 'public_inquiry',
      clientName: reqEstName.trim(),
      contactPerson: reqContactPerson.trim() || reqEstName.trim(),
      contactPhone: reqPhone.trim(),
      location: reqLocation.trim() || 'Al Ain',
      serviceType: reqServiceType,
      trapCapacity: reqTrapCapacity,
      preferredDate: reqPreferredDate,
      preferredTimeSlot: reqPreferredTime,
      notes: reqNotes.trim(),
      status: 'pending',
      priority: reqServiceType.toLowerCase().includes('emergency') ? 'emergency' : 'regular',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    const updatedRecent: RecentServiceRequest[] = [
      {
        requestNumber: newReqNumber,
        clientName: reqEstName.trim(),
        serviceType: reqServiceType,
        date: new Date().toISOString(),
        status: 'pending'
      },
      ...recentRequestsList.filter((r) => r.requestNumber !== newReqNumber)
    ].slice(0, 5);

    try {
      await setDoc(doc(db, 'service_requests', docId), newRequestData);
    } catch (err) {
      console.warn('Firestore service request save error, storing locally:', err);
    } finally {
      setRecentRequestsList(updatedRecent);
      try {
        localStorage.setItem('wingi_recent_service_requests', JSON.stringify(updatedRecent));
      } catch {}
      playSuccessChime();
      showAppToast(
        isAr
          ? `تم إرسال طلب الخدمة (${newReqNumber}) بنجاح!`
          : `Service request (${newReqNumber}) submitted successfully!`,
        'success'
      );
      setIsSubmittingServiceReq(false);
      await new Promise((r) => setTimeout(r, 720));
      setSubmittedReqNumber(newReqNumber);
      setTrackReqNumberInput(newReqNumber);
    }
  };

  // Track Request in Real Time
  const handleSearchTrack = (e?: React.FormEvent, overrideQuery?: string) => {
    if (e) e.preventDefault();
    const rawQuery = (overrideQuery || trackReqNumberInput).trim();
    const queryStr = rawQuery.toUpperCase();
    if (!queryStr) {
      setTrackSearchError(isAr ? 'يرجى إدخال رقم الطلب أو رقم الهاتف.' : 'Please enter a request number or phone number.');
      return;
    }

    setIsTrackingLoading(true);
    setTrackSearchError(null);

    if (trackUnsubRef.current) {
      trackUnsubRef.current();
      trackUnsubRef.current = null;
    }

    try {
      const q1 = query(collection(db, 'service_requests'), where('requestNumber', '==', queryStr));
      const unsub = onSnapshot(
        q1,
        (snap) => {
          if (!snap.empty) {
            const foundData = { id: snap.docs[0].id, ...(snap.docs[0].data() as any) };
            setTrackedRequest(foundData);
            setIsTrackingLoading(false);
          } else {
            const q2 = query(collection(db, 'service_requests'), where('contactPhone', '==', rawQuery));
            getDocs(q2)
              .then((snap2) => {
                if (!snap2.empty) {
                  const foundData = { id: snap2.docs[0].id, ...(snap2.docs[0].data() as any) };
                  setTrackedRequest(foundData);
                } else {
                  const localMatch = recentRequestsList.find(
                    (r) =>
                      r.requestNumber.toUpperCase() === queryStr ||
                      r.clientName.toUpperCase().includes(queryStr)
                  );
                  if (localMatch) {
                    setTrackedRequest({
                      requestNumber: localMatch.requestNumber,
                      clientName: localMatch.clientName,
                      serviceType: localMatch.serviceType,
                      status: localMatch.status || 'pending',
                      createdAt: localMatch.date,
                      preferredDate: 'Pending assignment',
                      location: 'Al Ain'
                    });
                  } else {
                    setTrackedRequest(null);
                    setTrackSearchError(
                      isAr
                        ? `لم يتم العثور على طلب برقم (${queryStr}). تحقق من الرقم أو تواصل مع العمليات.`
                        : `No service request found for (${queryStr}). Please verify the number or contact operations.`
                    );
                  }
                }
                setIsTrackingLoading(false);
              })
              .catch(() => setIsTrackingLoading(false));
          }
        },
        () => {
          const localMatch = recentRequestsList.find((r) => r.requestNumber.toUpperCase() === queryStr);
          if (localMatch) {
            setTrackedRequest({
              requestNumber: localMatch.requestNumber,
              clientName: localMatch.clientName,
              serviceType: localMatch.serviceType,
              status: localMatch.status || 'pending',
              createdAt: localMatch.date
            });
          }
          setIsTrackingLoading(false);
        }
      );

      trackUnsubRef.current = unsub;
    } catch {
      setIsTrackingLoading(false);
    }
  };

  const handleEditAndResubmit = (req: any) => {
    setReqEstName(req.clientName || '');
    setReqContactPerson(req.contactPerson || '');
    setReqPhone(req.contactPhone || '');
    setReqLocation(req.location || 'Al Ain');
    setReqServiceType(req.serviceType || 'Grease Trap Suction & Deep Cleaning');
    setReqTrapCapacity(req.trapCapacity || 'Medium Commercial (150 - 500 L)');
    setReqNotes(
      isAr
        ? `إعادة تقديم للطلب (${req.requestNumber})`
        : `Updated submission for request (${req.requestNumber})`
    );
    setShowOptionalReqFields(true);
    setSubmittedReqNumber(null);
    switchTab('request_service');
  };

  const handleOrderServiceToForm = (serviceName: string, noteSummary?: string) => {
    setSubmittedReqNumber(null);
    setReqFormError(null);
    setReqServiceType(serviceName);
    if (noteSummary) {
      setReqNotes(noteSummary);
      setShowOptionalReqFields(true);
    }
    switchTab('request_service');
  };

  // Concise 3-Tap Plan Helper Calculation
  const planRecommendation = useMemo(() => {
    let greaseScore = 1.3;
    if (planWorkType === 'fast_food') greaseScore = 2.0;
    else if (planWorkType === 'central_kitchen') greaseScore = 2.5;
    else if (planWorkType === 'cafe_bakery') greaseScore = 0.7;

    const mealFactor = planDailyMeals === 'light' ? 0.85 : planDailyMeals === 'medium' ? 1.15 : 1.75;
    const totalLoad = greaseScore * mealFactor * (planTrapCapacity / 300);

    if (totalLoad > 3.6 || planWorkType === 'central_kitchen' || planTrapCapacity >= 1200) {
      return {
        planNameEn: 'Enterprise High-Volume SLA',
        planNameAr: 'باقة المطابخ المركزية والفنادق',
        freqEn: 'Twice Weekly Scheduled Suction',
        freqAr: 'مرتان أسبوعياً بجدولة تلقائية',
        savingsEn: 'Up to 40% lower emergency cost',
        savingsAr: 'وفر حتى 40% من تكاليف الطوارئ'
      };
    }
    if (totalLoad > 2.0 || planWorkType === 'fast_food' || planDailyMeals === 'heavy') {
      return {
        planNameEn: 'High-Grease Weekly Kitchen SLA',
        planNameAr: 'باقة مطاعم القلي والمندي الأسبوعية',
        freqEn: 'Weekly Suction & Jet Wash',
        freqAr: 'أسبوعياً (شفط + غسيل بالضغط)',
        savingsEn: 'Up to 35% lower emergency cost',
        savingsAr: 'وفر حتى 35% مقارنة بالطلب الفردي'
      };
    }
    if (planWorkType === 'cafe_bakery' && planTrapCapacity <= 100) {
      return {
        planNameEn: 'Cafe & Bakery Monthly Care',
        planNameAr: 'باقة الكافيهات والمخابز الشهرية',
        freqEn: 'Monthly Scheduled Clean',
        freqAr: 'زيارة شهرية مجدولة',
        savingsEn: 'Up to 20% contract savings',
        savingsAr: 'وفر حتى 20% مع العقد الدوري'
      };
    }
    return {
      planNameEn: 'Standard Restaurant Bi-Weekly SLA',
      planNameAr: 'الباقة القياسية للمطاعم (كل 14 يوماً)',
      freqEn: 'Every 14 Days (Municipality Compliant)',
      freqAr: 'كل 14 يوماً (مطابق لاشتراطات البلدية)',
      savingsEn: 'Up to 30% contract savings',
      savingsAr: 'وفر حتى 30% وحماية كاملة من الغرامات'
    };
  }, [planWorkType, planTrapCapacity, planDailyMeals]);

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedReqNumber(true);
    setTimeout(() => setCopiedReqNumber(false), 2500);
  };

  const handleOpenRememberedOrPortal = () => {
    if (rememberedClient && onSelectDirectClient) {
      try {
        if (rememberedClient.id) {
          sessionStorage.setItem('wingi_portal_verified_client_id', rememberedClient.id);
          localStorage.setItem('wingi_portal_remember_client_id', rememberedClient.id);
        }
      } catch {}
      onSelectDirectClient(rememberedClient);
    } else {
      onSelectClientPortal();
    }
  };

  const faqs = [
    {
      qEn: 'How often is grease trap cleaning required?',
      qAr: 'ما هي مواعيد تنظيف مصائد الدهون المعتمدة؟',
      aEn: 'Commercial kitchens typically require cleaning every 14 days, or before accumulated FOG reaches 25% of tank capacity.',
      aAr: 'تتطلب الاشتراطات الصحية تنظيف مصيدة الدهون كل 14 يوماً أو قبل وصول نسبة الدهون إلى 25% من سعة الخزان.'
    },
    {
      qEn: 'When are certificates issued?',
      qAr: 'متى تصدر شهادة الامتثال الإلكتروني؟',
      aEn: 'Immediately after suction and photo documentation. Press the blue button on Home to see or download it in your account.',
      aAr: 'فوراً بعد إتمام الفني لعملية الشفط وتوثيق الصور. اضغط الزر الأزرق في الرئيسية لعرضها أو تحميلها من حسابك.'
    },
    {
      qEn: 'What should I show a municipal inspector?',
      qAr: 'ماذا نُري لمفتش البلدية؟',
      aEn: 'Open your account on any phone and tap Show QR to display your latest verified certificate and cleaning history.',
      aAr: 'افتح حسابك على الهاتف واضغط عرض QR لإبراز آخر شهادة معتمدة وسجل التنظيف فوراً.'
    },
    {
      qEn: 'Do I need an account to book a visit?',
      qAr: 'هل نحتاج لحساب مسبق لطلب خدمة؟',
      aEn: 'No. Tap Book to submit a request in under 30 seconds and receive an instant tracking number.',
      aAr: 'لا، اضغط حجز لإرسال طلب خلال أقل من 30 ثانية والحصول على رقم متابعة فوري.'
    }
  ];

  const dockItems: {
    id: HomeAppTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    tour?: string;
  }[] = [
    { id: 'home', label: isAr ? 'الرئيسية' : 'Home', icon: Home },
    { id: 'request_service', label: isAr ? 'حجز' : 'Book', icon: PlusCircle, tour: 'guest-tab-request' },
    { id: 'track_request', label: isAr ? 'متابعة' : 'Track', icon: Search, tour: 'guest-tab-track' },
    { id: 'browse_services', label: isAr ? 'الباقات' : 'Plans', icon: Layers, tour: 'guest-tab-explore' }
  ];

  const activeDockIndex = Math.max(0, dockItems.findIndex((i) => i.id === homeToolTab));

  const ChevronEnd = (
    <ChevronRight
      className={`w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0 transition-transform group-hover:translate-x-0.5 ${
        isRtl ? 'rotate-180 group-hover:-translate-x-0.5' : ''
      }`}
    />
  );

  return (
    <div
      className={`min-h-[100dvh] ${
        theme === 'dark' ? 'bg-slate-950 text-slate-100' : 'bg-[#f4f7f8] text-slate-900'
      } font-sans selection:bg-[#23bcc3]/30 selection:text-slate-950 transition-colors duration-300 relative overflow-x-clip`}
      dir={isRtl ? 'rtl' : 'ltr'}
    >
      {/* Subtle Wingi ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-[360px] bg-[radial-gradient(ellipse_at_top,rgba(35,188,195,0.12),transparent_68%)] dark:bg-[radial-gradient(ellipse_at_top,rgba(35,188,195,0.14),transparent_68%)]"
      />

      {/* Minimal Native App Top Bar (single clean row) */}
      <header className="sticky top-0 z-40 pt-[env(safe-area-inset-top)] bg-white/80 dark:bg-slate-950/80 backdrop-blur-xl border-b border-slate-200/70 dark:border-slate-800/70">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          {/* Brand */}
          <button
            type="button"
            onClick={() => switchTab('home')}
            className="flex items-center gap-2 min-w-0 shrink cursor-pointer bg-transparent border-0 p-0"
          >
            <WingiLogo size="header" showTagline={false} isLink={false} />
            <span className="font-extrabold text-[15px] sm:text-base tracking-tight text-slate-900 dark:text-white whitespace-nowrap truncate">
              {isAr ? 'وينجي' : 'Wingi'}
            </span>
          </button>

          {/* Right controls */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div
              data-tour="guest-language-toggle"
              className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl shrink-0"
            >
              <button
                type="button"
                onClick={() => setLanguage('en')}
                className={`min-h-[32px] px-2.5 text-[11px] font-bold rounded-[10px] transition cursor-pointer whitespace-nowrap ${
                  language === 'en'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLanguage('ar')}
                className={`min-h-[32px] px-2.5 text-[11px] font-bold rounded-[10px] transition cursor-pointer whitespace-nowrap ${
                  language === 'ar'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                عربي
              </button>
            </div>

            <button
              type="button"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition cursor-pointer shrink-0 active:scale-95"
              title={isAr ? 'تغيير السمة' : 'Toggle Theme'}
              aria-label={isAr ? 'تغيير السمة' : 'Toggle Theme'}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={onSelectEmployeePortal}
              className="min-h-[38px] px-2.5 sm:px-3.5 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-100 text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 active:scale-95"
              aria-label={isAr ? 'دخول الموظفين' : 'Staff Login'}
            >
              <Users className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">{isAr ? 'الموظفين' : 'Staff'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main App Viewport (Mobile-first, scales cleanly to Tablet & Desktop) */}
      <main className="relative z-10 max-w-lg md:max-w-3xl lg:max-w-5xl mx-auto px-4 sm:px-6 pt-5 sm:pt-7 pb-[calc(6.75rem+env(safe-area-inset-bottom))] space-y-5 sm:space-y-6">
        {/* ================= SCREEN 1: APP HOME ================= */}
        {homeToolTab === 'home' && (
          <div className="space-y-5 sm:space-y-6 animate-fade-in">
            {/* Compact App Greeting */}
            <div className="flex items-end justify-between gap-3 px-0.5">
              <div className="min-w-0">
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight">
                  {isAr ? 'مرحباً بك في وينجي' : 'Wingi Connect'}
                </h1>
                <p className="text-xs font-medium text-[#0d949b] dark:text-[#4ad6dc] mt-0.5">
                  {isAr ? 'العين · الإمارات' : 'Al Ain · UAE'}
                </p>
              </div>
              <button
                type="button"
                onClick={handleOpenRememberedOrPortal}
                className="hidden sm:inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition cursor-pointer shadow-xs whitespace-nowrap shrink-0 active:scale-[0.98]"
              >
                <Building2 className="w-4 h-4 shrink-0" />
                <span>{isAr ? 'افتح حسابي' : 'Open My Account'}</span>
              </button>
            </div>

            {/* Primary Client Access Card (Kept BLUE per user preference) */}
            <div className="space-y-2.5">
              {rememberedClient ? (
                <>
                  <button
                    type="button"
                    data-tour="guest-client-portal"
                    onClick={handleOpenRememberedOrPortal}
                    className="w-full rounded-[24px] p-5 sm:p-6 bg-blue-600 hover:bg-blue-700 text-white text-start transition cursor-pointer shadow-[0_14px_34px_-12px_rgba(37,99,235,0.48)] active:scale-[0.99] flex items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-3.5 min-w-0 flex-1">
                      <div className="w-12 h-12 rounded-2xl bg-white/18 flex items-center justify-center shrink-0">
                        <CheckCircle2 className="w-6 h-6 text-white" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-blue-100">
                          {isAr ? 'اضغط هنا لفتح حسابك فوراً' : 'Tap here to open your account'}
                        </p>
                        <p className="text-lg sm:text-xl font-extrabold leading-snug truncate mt-0.5">
                          {isAr && rememberedClient.nameAr ? rememberedClient.nameAr : rememberedClient.name}
                        </p>
                      </div>
                    </div>
                    <span className="w-10 h-10 rounded-full bg-white text-blue-700 flex items-center justify-center shrink-0">
                      <ArrowRight className={`w-5 h-5 ${isRtl ? 'rotate-180' : ''}`} />
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={onSelectClientPortal}
                    className="w-full min-h-[44px] px-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-blue-400 text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center justify-between cursor-pointer transition group"
                  >
                    <span>{isAr ? 'ليس مطعمك؟ اضغط هنا للدخول بحساب آخر' : 'Not your restaurant? Tap here to use another account'}</span>
                    {ChevronEnd}
                  </button>
                </>
              ) : (
                <div className="rounded-[24px] p-5 sm:p-6 bg-blue-600 text-white shadow-[0_14px_34px_-12px_rgba(37,99,235,0.48)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                    <div className="w-12 h-12 rounded-2xl bg-white/18 flex items-center justify-center shrink-0">
                      <UserCheck className="w-6 h-6 text-white" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-lg sm:text-xl font-extrabold leading-snug">
                        {isAr ? 'هل أنت عميل لدينا؟' : 'Are you already our customer?'}
                      </h2>
                      <p className="text-xs sm:text-sm text-blue-100 mt-0.5 leading-snug">
                        {isAr
                          ? 'اضغط على الزر لعرض شهاداتك وموعد التنظيف القادم وفواتيرك.'
                          : 'Press the button to see your certificates, next cleaning date, and bills.'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    data-tour="guest-client-portal"
                    onClick={onSelectClientPortal}
                    className="w-full sm:w-auto min-h-[48px] px-5 py-2.5 rounded-2xl bg-white hover:bg-blue-50 text-blue-700 text-sm font-extrabold leading-tight transition cursor-pointer flex items-center justify-center gap-2 text-center sm:whitespace-nowrap shrink-0 active:scale-[0.98]"
                  >
                    <span>{isAr ? 'اضغط هنا للدخول إلى حسابك' : 'Press Here to Open Your Account'}</span>
                    <ArrowRight className={`w-4 h-4 shrink-0 ${isRtl ? 'rotate-180' : ''}`} />
                  </button>
                </div>
              )}
            </div>

            {/* 2x2 Native App Quick Actions (4-col on desktop) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              <button
                type="button"
                data-tour="guest-explore-card"
                onClick={() => switchTab('request_service')}
                className="min-h-[118px] p-4 rounded-[22px] bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-[#23bcc3]/60 text-start transition cursor-pointer shadow-xs active:scale-[0.98] flex flex-col justify-between gap-3"
              >
                <div className="w-10 h-10 rounded-xl bg-[#23bcc3]/12 text-[#0d949b] dark:text-[#4ad6dc] flex items-center justify-center">
                  <PlusCircle className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-[15px] font-bold text-slate-900 dark:text-white leading-tight">
                    {isAr ? 'حجز زيارة' : 'Book Visit'}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {isAr ? 'طلب في 30 ثانية' : '30-sec request'}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => switchTab('track_request')}
                className="min-h-[118px] p-4 rounded-[22px] bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-[#23bcc3]/60 text-start transition cursor-pointer shadow-xs active:scale-[0.98] flex flex-col justify-between gap-3"
              >
                <div className="w-10 h-10 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 flex items-center justify-center">
                  <Search className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-[15px] font-bold text-slate-900 dark:text-white leading-tight">
                    {isAr ? 'متابعة طلب' : 'Track Order'}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {isAr ? 'حالة الفريق الآن' : 'Live status'}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => switchTab('browse_services')}
                className="min-h-[118px] p-4 rounded-[22px] bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-[#23bcc3]/60 text-start transition cursor-pointer shadow-xs active:scale-[0.98] flex flex-col justify-between gap-3"
              >
                <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                  <Layers className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-[15px] font-bold text-slate-900 dark:text-white leading-tight">
                    {isAr ? 'الباقات والأسعار' : 'Plans'}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {isAr ? 'اختر الأنسب' : 'Compare plans'}
                  </div>
                </div>
              </button>

              <button
                type="button"
                data-tour="guest-employee-portal"
                onClick={onSelectEmployeePortal}
                className="min-h-[118px] p-4 rounded-[22px] bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600 text-start transition cursor-pointer shadow-xs active:scale-[0.98] flex flex-col justify-between gap-3"
              >
                <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center">
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-[15px] font-bold text-slate-900 dark:text-white leading-tight">
                    {isAr ? 'دخول الموظفين' : 'Staff Login'}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {isAr ? 'فريق وينجي' : 'Team workspace'}
                  </div>
                </div>
              </button>
            </div>

            {/* Grouped Native List + Trusted Strip (clean 2-col on desktop) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
              {/* iOS-Style Grouped Quick List */}
              <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-[22px] overflow-hidden divide-y divide-slate-100 dark:divide-slate-800 shadow-xs">
                <button
                  type="button"
                  onClick={() => setShowServiceBrochureModal(true)}
                  className="w-full min-h-[58px] px-4 py-3 flex items-center gap-3.5 text-start hover:bg-slate-50 dark:hover:bg-slate-800/50 transition cursor-pointer group"
                >
                  <div className="w-9 h-9 rounded-xl bg-[#23bcc3]/12 text-[#0d949b] dark:text-[#4ad6dc] flex items-center justify-center shrink-0">
                    <BookOpen className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {isAr ? 'كتيب الخدمات' : 'Service Menu'}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {isAr ? 'قائمة جميع الخدمات والتفاصيل' : 'Browse full brochure & details'}
                    </div>
                  </div>
                  {ChevronEnd}
                </button>

                <a
                  href="https://wa.me/971543056752"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[58px] px-4 py-3 flex items-center gap-3.5 text-start hover:bg-slate-50 dark:hover:bg-slate-800/50 transition no-underline group"
                >
                  <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <MessageSquare className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {isAr ? 'واتساب الدعم' : 'WhatsApp Support'}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
                      +971 54 305 6752
                    </div>
                  </div>
                  {ChevronEnd}
                </a>

                <a
                  href="tel:+971543056752"
                  className="w-full min-h-[58px] px-4 py-3 flex items-center gap-3.5 text-start hover:bg-slate-50 dark:hover:bg-slate-800/50 transition no-underline group"
                >
                  <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                    <Phone className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {isAr ? 'اتصال مباشر' : 'Call Operations'}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {isAr ? 'طوارئ وخدمة على مدار الساعة' : '24/7 dispatch & urgent suction'}
                    </div>
                  </div>
                  {ChevronEnd}
                </a>

                {onSelectGuestMode && (
                  <button
                    type="button"
                    onClick={onSelectGuestMode}
                    className="w-full min-h-[58px] px-4 py-3 flex items-center gap-3.5 text-start hover:bg-slate-50 dark:hover:bg-slate-800/50 transition cursor-pointer group"
                  >
                    <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                      <Eye className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {isAr ? 'شاهد نموذجاً للحساب' : 'See a Demo Account'}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {isAr ? 'تعرّف على شكل شهاداتك قبل الدخول' : 'See how your certificates look inside'}
                      </div>
                    </div>
                    {ChevronEnd}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowFaqSection((prev) => !prev)}
                  className="w-full min-h-[58px] px-4 py-3 flex items-center gap-3.5 text-start hover:bg-slate-50 dark:hover:bg-slate-800/50 transition cursor-pointer group"
                >
                  <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                    <HelpCircle className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {isAr ? 'الأسئلة الشائعة' : 'Quick FAQs'}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {isAr ? 'إجابات سريعة عن البلدية والشهادات' : 'Compliance & certificate answers'}
                    </div>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 transition-transform shrink-0 ${
                      showFaqSection ? 'rotate-180 text-[#0d949b]' : ''
                    }`}
                  />
                </button>
              </div>

              {/* Right Column: Trusted strip + optional expandable FAQs */}
              <div className="lg:col-span-6 space-y-4">
                <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-[22px] p-4 shadow-xs overflow-hidden">
                  <TrustedClientsBanner showHeading={true} />
                </div>

                {showFaqSection && (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-[22px] overflow-hidden divide-y divide-slate-100 dark:divide-slate-800 shadow-xs">
                    {faqs.map((faq, idx) => {
                      const isOpen = openFaqIndex === idx;
                      return (
                        <div key={idx}>
                          <button
                            type="button"
                            onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                            className="w-full min-h-[50px] px-4 py-3 text-start flex items-center justify-between gap-3 text-sm font-semibold text-slate-900 dark:text-white cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 transition"
                          >
                            <span>{isAr ? faq.qAr : faq.qEn}</span>
                            <ChevronDown
                              className={`w-4 h-4 text-slate-400 transition-transform shrink-0 ${
                                isOpen ? 'rotate-180 text-[#0d949b]' : ''
                              }`}
                            />
                          </button>
                          {isOpen && (
                            <div className="px-4 pb-3.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                              {isAr ? faq.aAr : faq.aEn}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Quiet version line inside scroll area */}
            <div className="pt-1 flex items-center justify-center gap-2 text-[11px] text-slate-400 dark:text-slate-500">
              <span>{isAr ? '© 2026 وينجي للخدمات البيئية' : '© 2026 Wingi Environmental Services'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{APP_VERSION}</span>
            </div>
          </div>
        )}

        {/* ================= SCREEN 2: BOOK SERVICE ================= */}
        {homeToolTab === 'request_service' && (
          <section id="home-service-hub" className="space-y-4 animate-fade-in">
            <div className="px-0.5">
              <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                {isAr ? 'حجز زيارة' : 'Book a Visit'}
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                {isAr ? 'أدخل البيانات الأساسية لإصدار رقم متابعة فوري.' : 'Enter your basics for an instant tracking number.'}
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-[24px] p-5 sm:p-6 shadow-xs">
              {submittedReqNumber ? (
                <div className="text-center py-6 px-2 space-y-5 max-w-md mx-auto">
                  <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                    <CheckCircle2 className="w-8 h-8" />
                  </div>
                  <div className="space-y-1">
                    <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
                      {isAr ? 'تم تسجيل طلبك!' : 'Request Received!'}
                    </h2>
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      {isAr ? 'احتفظ بالرقم لمتابعة موعد الفريق.' : 'Save this number to track your crew.'}
                    </p>
                  </div>

                  <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 rounded-2xl space-y-2">
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
                      {isAr ? 'رقم الطلب' : 'Tracking Number'}
                    </span>
                    <div className="flex items-center justify-center gap-3">
                      <span className="text-2xl font-mono font-black text-slate-900 dark:text-white tracking-wider tabular-nums">
                        {submittedReqNumber}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(submittedReqNumber)}
                        className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition cursor-pointer flex items-center gap-1.5"
                      >
                        {copiedReqNumber ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                        <span>{copiedReqNumber ? (isAr ? 'نُسخ' : 'Copied') : (isAr ? 'نسخ' : 'Copy')}</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setTrackReqNumberInput(submittedReqNumber);
                        switchTab('track_request');
                        handleSearchTrack(undefined, submittedReqNumber);
                      }}
                      className="flex-1 min-h-[46px] px-4 rounded-2xl bg-[#0d949b] hover:bg-[#0b7f85] text-white font-bold text-sm transition cursor-pointer flex items-center justify-center gap-2"
                    >
                      <Search className="w-4 h-4" />
                      <span>{isAr ? 'متابعة الطلب' : 'Track Status'}</span>
                    </button>

                    <a
                      href={`https://wa.me/971543056752?text=${encodeURIComponent(
                        `Hello Wingi Operations, I submitted service request (${submittedReqNumber}) for ${reqEstName}. Please confirm dispatch time.`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 min-h-[46px] px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm transition no-underline flex items-center justify-center gap-2"
                    >
                      <MessageSquare className="w-4 h-4" />
                      <span>{isAr ? 'واتساب' : 'WhatsApp'}</span>
                    </a>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setSubmittedReqNumber(null);
                      setReqEstName('');
                      setReqContactPerson('');
                      setReqPhone('');
                      setReqNotes('');
                    }}
                    className="w-full min-h-[44px] rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs transition cursor-pointer"
                  >
                    {isAr ? 'طلب جديد آخر' : 'New Request'}
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSubmitNewClientRequest} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                        {isAr ? 'اسم المطعم أو المنشأة' : 'Facility Name'} <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={reqEstName}
                        onChange={(e) => {
                          setReqEstName(e.target.value);
                          if (reqFormError) setReqFormError(null);
                        }}
                        placeholder={isAr ? 'مثال: مطعم بيت المندي' : 'e.g. Al Safa Restaurant'}
                        className="w-full min-h-[48px] px-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 focus:border-[#23bcc3] rounded-2xl text-sm font-medium text-slate-900 dark:text-white placeholder-slate-400 outline-none transition"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                        {isAr ? 'رقم الهاتف / الواتساب' : 'Phone / WhatsApp'} <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="tel"
                        required
                        value={reqPhone}
                        onChange={(e) => {
                          setReqPhone(e.target.value);
                          if (reqFormError) setReqFormError(null);
                        }}
                        placeholder={isAr ? '0501234567' : '050 123 4567'}
                        className="w-full min-h-[48px] px-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 focus:border-[#23bcc3] rounded-2xl text-sm font-mono font-medium text-slate-900 dark:text-white placeholder-slate-400 outline-none transition"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                        {isAr ? 'الخدمة المطلوبة' : 'Service'}
                      </label>
                      <select
                        value={reqServiceType}
                        onChange={(e) => setReqServiceType(e.target.value)}
                        className="w-full min-h-[48px] px-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 focus:border-[#23bcc3] rounded-2xl text-sm font-medium text-slate-900 dark:text-white outline-none transition cursor-pointer"
                      >
                        {CORE_SERVICE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {isAr ? opt.labelAr : opt.labelEn}
                          </option>
                        ))}
                        {!CORE_SERVICE_OPTIONS.some((o) => o.value === reqServiceType) && (
                          <option value={reqServiceType}>{reqServiceType}</option>
                        )}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
                        {isAr ? 'المنطقة' : 'Area'}
                      </label>
                      <input
                        type="text"
                        value={reqLocation}
                        onChange={(e) => setReqLocation(e.target.value)}
                        placeholder={isAr ? 'العين - الهيلي' : 'e.g. Al Ain, Hili'}
                        className="w-full min-h-[48px] px-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 focus:border-[#23bcc3] rounded-2xl text-sm font-medium text-slate-900 dark:text-white placeholder-slate-400 outline-none transition"
                      />
                    </div>
                  </div>

                  {/* Optional Details Toggle */}
                  <div>
                    <button
                      type="button"
                      onClick={() => setShowOptionalReqFields((prev) => !prev)}
                      className="min-h-[40px] inline-flex items-center gap-1.5 text-xs font-semibold text-[#0d949b] dark:text-[#4ad6dc] hover:underline cursor-pointer"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>
                        {showOptionalReqFields
                          ? isAr
                            ? 'إخفاء التفاصيل الإضافية'
                            : 'Hide extra details'
                          : isAr
                          ? 'إضافة موعد أو سعة المصيدة (اختياري)'
                          : 'Add date, trap size & notes (optional)'}
                      </span>
                    </button>

                    {showOptionalReqFields && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 pt-3.5 mt-2 border-t border-slate-100 dark:border-slate-800">
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-slate-600 dark:text-slate-400 block">
                            {isAr ? 'مسؤول التواصل' : 'Contact Person'}
                          </label>
                          <input
                            type="text"
                            value={reqContactPerson}
                            onChange={(e) => setReqContactPerson(e.target.value)}
                            placeholder={isAr ? 'مدير الفرع' : 'Branch Manager'}
                            className="w-full min-h-[44px] px-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white outline-none"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-medium text-slate-600 dark:text-slate-400 block">
                            {isAr ? 'سعة المصيدة' : 'Trap Size'}
                          </label>
                          <select
                            value={reqTrapCapacity}
                            onChange={(e) => setReqTrapCapacity(e.target.value)}
                            className="w-full min-h-[44px] px-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white outline-none cursor-pointer"
                          >
                            <option value="Small Under-Sink (50 - 100 L)">{isAr ? 'صغيرة (50 - 100 لتر)' : 'Small (50 - 100 L)'}</option>
                            <option value="Medium Commercial (150 - 500 L)">{isAr ? 'متوسطة (150 - 500 لتر)' : 'Medium (150 - 500 L)'}</option>
                            <option value="Large Commercial (600 - 1500 L)">{isAr ? 'كبيرة (600 - 1500 لتر)' : 'Large (600 - 1500 L)'}</option>
                            <option value="Not Sure / Free On-Site Inspection">{isAr ? 'غير متأكد · معاينة مجانية' : 'Not Sure / Free Survey'}</option>
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-medium text-slate-600 dark:text-slate-400 block">
                            {isAr ? 'التاريخ المفضل' : 'Preferred Date'}
                          </label>
                          <input
                            type="date"
                            value={reqPreferredDate}
                            onChange={(e) => setReqPreferredDate(e.target.value)}
                            className="w-full min-h-[44px] px-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white outline-none cursor-pointer"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-xs font-medium text-slate-600 dark:text-slate-400 block">
                            {isAr ? 'الوقت المفضل' : 'Time Slot'}
                          </label>
                          <select
                            value={reqPreferredTime}
                            onChange={(e) => setReqPreferredTime(e.target.value)}
                            className="w-full min-h-[44px] px-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white outline-none cursor-pointer"
                          >
                            <option value="Morning (08:00 - 12:00)">{isAr ? 'صباحاً (08:00 - 12:00)' : 'Morning (08:00 - 12:00)'}</option>
                            <option value="Afternoon (12:00 - 16:00)">{isAr ? 'ظهراً (12:00 - 16:00)' : 'Afternoon (12:00 - 16:00)'}</option>
                            <option value="Night / Closing (After 23:00)">{isAr ? 'ليلاً بعد الإغلاق' : 'Night / After Closing'}</option>
                            <option value="Emergency Immediate (ASAP)">{isAr ? 'طوارئ فوري' : 'Emergency ASAP'}</option>
                          </select>
                        </div>

                        <div className="space-y-1 sm:col-span-2 lg:col-span-4">
                          <label className="text-xs font-medium text-slate-600 dark:text-slate-400 block">
                            {isAr ? 'ملاحظات' : 'Notes'}
                          </label>
                          <input
                            type="text"
                            value={reqNotes}
                            onChange={(e) => setReqNotes(e.target.value)}
                            placeholder={isAr ? 'موقع المصيدة أو تعليمات الدخول' : 'Trap location or access instructions'}
                            className="w-full min-h-[44px] px-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white outline-none"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {reqFormError && (
                    <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{reqFormError}</span>
                    </div>
                  )}

                  <div className="pt-2 space-y-3">
                    <SaveActionButton
                      type="submit"
                      isLoading={isSubmittingServiceReq}
                      hasError={Boolean(reqFormError)}
                      isAr={isAr}
                      savingText={isAr ? 'جاري الإرسال...' : 'Submitting...'}
                      savedText={isAr ? 'تم الإرسال' : 'Submitted'}
                      disabled={isSubmittingServiceReq}
                      className="w-full min-h-[50px] px-6 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm transition cursor-pointer shadow-sm flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      <Send className="w-4 h-4" />
                      <span>{isAr ? 'إرسال الطلب' : 'Submit Request'}</span>
                    </SaveActionButton>
                    <p className="flex items-center justify-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                      <ShieldCheck className="w-4 h-4 text-[#0d949b] shrink-0" />
                      <span>{isAr ? 'يشمل شهادة امتثال رسمية بالـ QR' : 'Includes digital QR compliance certificate'}</span>
                    </p>
                  </div>
                </form>
              )}
            </div>
          </section>
        )}

        {/* ================= SCREEN 3: TRACK ORDER ================= */}
        {homeToolTab === 'track_request' && (
          <section id="home-service-hub" className="space-y-4 animate-fade-in">
            <div className="px-0.5">
              <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                {isAr ? 'متابعة الطلب' : 'Track Order'}
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                {isAr ? 'ابحث برقم الطلب أو رقم الهاتف.' : 'Enter your ticket number or phone.'}
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-[24px] p-5 sm:p-6 shadow-xs space-y-4">
              <form onSubmit={(e) => handleSearchTrack(e)} className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute start-4 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={trackReqNumberInput}
                    onChange={(e) => setTrackReqNumberInput(e.target.value)}
                    placeholder={isAr ? 'WN-2026-8319 أو رقم الهاتف' : 'WN-2026-8319 or phone'}
                    className="w-full min-h-[48px] ps-11 pe-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 focus:border-[#23bcc3] rounded-2xl text-sm font-mono font-semibold text-slate-900 dark:text-white placeholder-slate-400 outline-none transition"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isTrackingLoading || !trackReqNumberInput.trim()}
                  className="min-h-[48px] px-6 bg-[#0d949b] hover:bg-[#0b7f85] text-white font-bold text-sm rounded-2xl transition cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50 shrink-0 whitespace-nowrap"
                >
                  <Search className="w-4 h-4" />
                  <span>{isTrackingLoading ? (isAr ? 'بحث...' : 'Searching...') : (isAr ? 'بحث' : 'Track')}</span>
                </button>
              </form>

              {trackSearchError && (
                <div className="p-3.5 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-2xl text-xs text-rose-700 dark:text-rose-300 font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{trackSearchError}</span>
                </div>
              )}

              {trackedRequest && (
                <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200/80 dark:border-slate-800">
                    <div>
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono font-bold text-[#0d949b] dark:text-[#4ad6dc]">
                          {trackedRequest.requestNumber || 'REQ-RECORD'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium">
                          {trackedRequest.status === 'rejected'
                            ? isAr ? 'مرفوض' : 'Rejected'
                            : trackedRequest.status === 'booked' || trackedRequest.status === 'scheduled'
                            ? isAr ? 'تم تأكيد الموعد' : 'Scheduled'
                            : trackedRequest.status === 'en-route' || trackedRequest.status === 'in-progress'
                            ? isAr ? 'الفريق في الطريق' : 'Crew En-Route'
                            : trackedRequest.status === 'completed'
                            ? isAr ? 'مكتمل ومعتمد' : 'Completed'
                            : isAr ? 'قيد المراجعة' : 'Under Review'}
                        </span>
                      </div>
                      <h3 className="text-base font-extrabold text-slate-900 dark:text-white mt-0.5">
                        {trackedRequest.clientName}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {trackedRequest.serviceType} · {trackedRequest.location || 'Al Ain'}
                      </p>
                    </div>
                    <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      {trackedRequest.createdAt ? new Date(trackedRequest.createdAt).toLocaleDateString() : 'Recent'}
                    </span>
                  </div>

                  {trackedRequest.status === 'rejected' && (
                    <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 space-y-3">
                      <div className="flex items-start gap-2 text-rose-800 dark:text-rose-200 text-xs">
                        <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <p>
                          {trackedRequest.rejectionReason ||
                            (isAr
                              ? 'تعذر جدولة الطلب حالياً. يرجى التعديل وإعادة الإرسال.'
                              : 'Could not be scheduled for that slot. Please edit and re-submit.')}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleEditAndResubmit(trackedRequest)}
                          className="min-h-[42px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs transition cursor-pointer flex items-center gap-1.5"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>{isAr ? 'تعديل وإعادة الإرسال' : 'Edit & Re-Submit'}</span>
                        </button>
                        <a
                          href={`https://wa.me/971543056752?text=${encodeURIComponent(
                            `Hello Wingi Operations, following up on request ${trackedRequest.requestNumber} for ${trackedRequest.clientName}.`
                          )}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition no-underline flex items-center gap-1.5"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>{isAr ? 'واتساب' : 'WhatsApp'}</span>
                        </a>
                      </div>
                    </div>
                  )}

                  {(trackedRequest.status === 'booked' || trackedRequest.status === 'scheduled') && (
                    <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 space-y-1.5 text-xs text-emerald-900 dark:text-emerald-200">
                      <div className="flex items-center gap-2 font-bold">
                        <CalendarCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span>
                          {isAr
                            ? `${trackedRequest.preferredDate || 'قريباً'} · ${trackedRequest.preferredTime || ''}`
                            : `${trackedRequest.preferredDate || 'Pending'} · ${trackedRequest.preferredTime || ''}`}
                        </span>
                      </div>
                      <p className="text-emerald-800 dark:text-emerald-300">
                        {isAr
                          ? 'يرجى تأمين مسار الخراطيم وتوفير مصدر مياه قبل الوصول.'
                          : 'Please keep the hose pathway clear and water tap ready.'}
                      </p>
                    </div>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    {[
                      { step: 1, titleEn: 'Logged', titleAr: 'تم التسجيل', active: true },
                      {
                        step: 2,
                        titleEn: trackedRequest.status === 'rejected' ? 'Rejected' : 'Scheduled',
                        titleAr: trackedRequest.status === 'rejected' ? 'مرفوض' : 'مجدول',
                        active: ['booked', 'scheduled', 'en-route', 'in-progress', 'completed'].includes(trackedRequest.status)
                      },
                      {
                        step: 3,
                        titleEn: 'En-Route',
                        titleAr: 'في الطريق',
                        active: ['en-route', 'in-progress', 'completed'].includes(trackedRequest.status)
                      },
                      {
                        step: 4,
                        titleEn: 'Certified',
                        titleAr: 'معتمد',
                        active: trackedRequest.status === 'completed'
                      }
                    ].map((s) => (
                      <div
                        key={s.step}
                        className={`p-3 rounded-xl border ${
                          s.active
                            ? 'bg-white dark:bg-slate-900 border-[#23bcc3]/60 text-slate-900 dark:text-white'
                            : 'bg-white/50 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800 text-slate-400'
                        }`}
                      >
                        <div className="text-[11px] font-mono text-slate-400">0{s.step}</div>
                        <div className="font-bold mt-0.5">{isAr ? s.titleAr : s.titleEn}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Recent requests as clean native tap list rows */}
              {recentRequestsList.length > 0 && (
                <div className="pt-2 space-y-2">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">
                    {isAr ? 'الأخيرة على هذا الجهاز' : 'Recent on this device'}
                  </p>
                  <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                    {recentRequestsList.map((r, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => {
                          setTrackReqNumberInput(r.requestNumber);
                          handleSearchTrack(undefined, r.requestNumber);
                        }}
                        className="w-full min-h-[54px] px-4 py-2.5 flex items-center justify-between gap-3 text-start hover:bg-slate-50 dark:hover:bg-slate-800/50 transition cursor-pointer group"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                            {r.clientName}
                          </div>
                          <div className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                            {r.requestNumber} · {r.serviceType}
                          </div>
                        </div>
                        {ChevronEnd}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* ================= SCREEN 4: SERVICE PLANS ================= */}
        {homeToolTab === 'browse_services' && (
          <section id="home-service-hub" className="space-y-5 animate-fade-in">
            <div className="flex items-end justify-between gap-3 px-0.5">
              <div>
                <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                  {isAr ? 'الباقات والخدمات' : 'Service Plans'}
                </h1>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                  {isAr ? 'اختر الباقة المناسبة لمطبخك.' : 'Pick the schedule that fits your kitchen.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowServiceBrochureModal(true)}
                className="min-h-[42px] px-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#23bcc3] text-xs font-bold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap shrink-0"
              >
                <BookOpen className="w-4 h-4 text-[#0d949b] shrink-0" />
                <span>{isAr ? 'الكتيب' : 'Menu'}</span>
              </button>
            </div>

            {/* 3 Core Packages */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              {[
                {
                  num: '01.',
                  titleEn: 'Periodic Suction',
                  titleAr: 'شفط وتنظيف دوري',
                  descEn: 'Vacuum pumping, scraping, jet wash & instant QR certificate.',
                  descAr: 'شفط وكشط وغسيل بالضغط وشهادة QR فورية.',
                  serviceName: 'Grease Trap Suction & Deep Cleaning'
                },
                {
                  num: '02.',
                  titleEn: 'Annual SLA Plan',
                  titleAr: 'عقد صيانة سنوي',
                  descEn: 'Bi-weekly visits, odor treatment, priority 24/7 calls & archive.',
                  descAr: 'زيارات نصف شهرية، معالجة روائح، وأولوية طوارئ 24/7.',
                  serviceName: 'Periodic Maintenance Contract'
                },
                {
                  num: '03.',
                  titleEn: '24/7 Emergency',
                  titleAr: 'طوارئ 24/7',
                  descEn: 'Rapid 60-minute dispatch across Al Ain for urgent overflows.',
                  descAr: 'تحرك سريع خلال 60 دقيقة لإزالة الطفح والانسداد.',
                  serviceName: '24/7 Emergency Overflow Suction'
                }
              ].map((pkg) => (
                <div
                  key={pkg.num}
                  className="p-5 rounded-[22px] bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between gap-4"
                >
                  <div className="space-y-1">
                    <span className="text-xs font-mono font-semibold text-[#0d949b] dark:text-[#4ad6dc]">
                      {pkg.num}
                    </span>
                    <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                      {isAr ? pkg.titleAr : pkg.titleEn}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      {isAr ? pkg.descAr : pkg.descEn}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleOrderServiceToForm(
                        pkg.serviceName,
                        isAr ? `طلب خدمة: ${pkg.titleAr}` : `Service request: ${pkg.titleEn}`
                      )
                    }
                    className="w-full min-h-[44px] rounded-xl bg-slate-900 dark:bg-[#0d949b] hover:bg-slate-800 dark:hover:bg-[#0b7f85] text-white text-xs font-bold transition cursor-pointer"
                  >
                    {isAr ? 'اطلب الباقة' : 'Order Plan'}
                  </button>
                </div>
              ))}
            </div>

            {/* 3-Tap Plan Helper + Sample Cert */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
              <div className="lg:col-span-7 p-5 rounded-[22px] bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between gap-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#23bcc3]/12 text-[#0d949b] dark:text-[#4ad6dc] flex items-center justify-center shrink-0">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                      {isAr ? 'مساعد اختيار الباقة' : 'Quick Plan Finder'}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isAr ? '3 اختيارات لمعرفة الجدول الأنسب' : '3 quick picks for your kitchen'}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="space-y-1">
                    <label className="font-semibold text-slate-600 dark:text-slate-300 block">
                      {isAr ? 'نوع المطبخ' : 'Kitchen Type'}
                    </label>
                    <select
                      value={planWorkType}
                      onChange={(e) => setPlanWorkType(e.target.value as any)}
                      className="w-full min-h-[44px] px-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white outline-none cursor-pointer"
                    >
                      <option value="fast_food">{isAr ? 'وجبات سريعة' : 'Fast Food'}</option>
                      <option value="casual_dining">{isAr ? 'مطعم متكامل' : 'Restaurant'}</option>
                      <option value="cafe_bakery">{isAr ? 'كافيه / مخبز' : 'Cafe / Bakery'}</option>
                      <option value="central_kitchen">{isAr ? 'مطبخ مركزي' : 'Central Kitchen'}</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold text-slate-600 dark:text-slate-300 block">
                      {isAr ? 'سعة المصيدة' : 'Trap Size'}
                    </label>
                    <select
                      value={planTrapCapacity}
                      onChange={(e) => setPlanTrapCapacity(Number(e.target.value))}
                      className="w-full min-h-[44px] px-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white outline-none cursor-pointer"
                    >
                      <option value={100}>100 L</option>
                      <option value={300}>300 L</option>
                      <option value={600}>600 L</option>
                      <option value={1200}>1200+ L</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold text-slate-600 dark:text-slate-300 block">
                      {isAr ? 'الوجبات يومياً' : 'Daily Meals'}
                    </label>
                    <select
                      value={planDailyMeals}
                      onChange={(e) => setPlanDailyMeals(e.target.value as any)}
                      className="w-full min-h-[44px] px-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white outline-none cursor-pointer"
                    >
                      <option value="light">{isAr ? 'خفيف (<150)' : 'Light (<150)'}</option>
                      <option value="medium">{isAr ? 'متوسط (150-500)' : 'Medium (150-500)'}</option>
                      <option value="heavy">{isAr ? 'كثيف (500+)' : 'Heavy (500+)'}</option>
                    </select>
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-[#23bcc3]/10 dark:bg-[#23bcc3]/12 border border-[#23bcc3]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-[#0d949b] dark:text-[#4ad6dc]">
                      {isAr ? planRecommendation.savingsAr : planRecommendation.savingsEn}
                    </div>
                    <div className="text-sm font-extrabold text-slate-900 dark:text-white mt-0.5">
                      {isAr ? planRecommendation.planNameAr : planRecommendation.planNameEn}
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-300">
                      {isAr ? planRecommendation.freqAr : planRecommendation.freqEn}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setReqTrapCapacity(`${planTrapCapacity} L`);
                      handleOrderServiceToForm(
                        'Periodic Maintenance Contract',
                        isAr
                          ? `طلب الباقة الموصى بها: ${planRecommendation.planNameAr} (${planRecommendation.freqAr})`
                          : `Recommended Plan: ${planRecommendation.planNameEn} (${planRecommendation.freqEn})`
                      );
                    }}
                    className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    {isAr ? 'اختر الباقة' : 'Request Plan'}
                  </button>
                </div>
              </div>

              <div className="lg:col-span-5 p-5 rounded-[22px] bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between gap-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                      {isAr ? 'نموذج شهادة QR' : 'Sample Certificate'}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isAr ? 'جاهزة لمفتش البلدية فوراً' : 'Ready for municipal inspection'}
                    </p>
                  </div>
                </div>

                <div className="p-4 bg-slate-50 dark:bg-slate-950 rounded-2xl border border-slate-200/80 dark:border-slate-800 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between border-b border-slate-200/70 dark:border-slate-800 pb-2">
                    <div className="flex items-center gap-2">
                      <WingiLogo size="xs" showTagline={false} isLink={false} />
                      <span className="font-extrabold text-slate-900 dark:text-white">Wingi Solutions</span>
                    </div>
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">Passed</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div>
                      <span className="text-slate-400 block">{isAr ? 'المنشأة' : 'Facility'}</span>
                      <strong className="text-slate-900 dark:text-white">Sample Kitchen</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block">{isAr ? 'النتيجة' : 'Result'}</span>
                      <strong className="text-emerald-600 dark:text-emerald-400">0cm FOG Cleared</strong>
                    </div>
                  </div>
                  <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1.5">
                      <QrCode className="w-4 h-4 text-slate-700 dark:text-slate-200" />
                      <span>QR Verification</span>
                    </span>
                    <span className="font-mono font-bold">CERT-SAMPLE</span>
                  </div>
                </div>

                {onSelectGuestMode && (
                  <button
                    type="button"
                    onClick={onSelectGuestMode}
                    className="w-full min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 transition cursor-pointer flex items-center justify-center gap-2"
                  >
                    <Eye className="w-4 h-4" />
                    <span>{isAr ? 'شاهد نموذجاً للحساب' : 'See a Demo Account'}</span>
                  </button>
                )}
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Floating Liquid Glass Bottom Navigation Dock (Native App Experience on Mobile, Tablet & Desktop) */}
      <nav
        aria-label="App Navigation"
        className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] inset-x-0 z-40 flex justify-center px-3 pointer-events-none"
      >
        <div className="pointer-events-auto relative grid grid-cols-4 w-full max-w-[440px] p-1.5 rounded-[28px] wingi-glass-dock">
          {/* Smooth sliding Wingi glass bubble */}
          <div
            aria-hidden="true"
            className="wingi-glass-active-bubble absolute top-1.5 bottom-1.5 rounded-[22px] pointer-events-none"
            style={{
              width: 'calc((100% - 12px) / 4)',
              insetInlineStart: '6px',
              transform: `translate3d(${(isRtl ? -activeDockIndex : activeDockIndex) * 100}%, 0, 0)`
            }}
          />
          {dockItems.map((item) => {
            const IconComp = item.icon;
            const isActive = homeToolTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-tour={item.tour}
                onClick={() => switchTab(item.id)}
                className={`relative z-10 min-h-[54px] rounded-[22px] flex flex-col items-center justify-center gap-1 text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap px-1 active:scale-95 ${
                  isActive
                    ? 'text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <IconComp className="w-[19px] h-[19px] shrink-0" />
                <span className="leading-none">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Service Menu & Brochure Modal */}
      {showServiceBrochureModal && (
        <ServiceMenuExporter
          mode="view_only"
          onClose={() => setShowServiceBrochureModal(false)}
          onOrderService={(item) => {
            setShowServiceBrochureModal(false);
            handleOrderServiceToForm(
              item.titleEn || 'Grease Trap Suction & Deep Cleaning',
              isAr
                ? `طلب خدمة من القائمة (${item.code}): ${item.titleAr || item.titleEn}`
                : `Service Menu Order (${item.code}): ${item.titleEn}`
            );
          }}
        />
      )}

      {/* Optional Tour Modal */}
      <AppTourModal
        isOpen={isGuestTourOpen}
        onClose={() => {
          setIsGuestTourOpen(false);
          setIsGuestTourForceReplay(false);
        }}
        role="guest"
        language={isAr ? 'ar' : 'en'}
        isForceReplay={isGuestTourForceReplay}
      />

      {/* Scroll helper only on longer sub-screens */}
      <FloatingScrollButton disabled={showServiceBrochureModal || isGuestTourOpen || homeToolTab === 'home'} />
    </div>
  );
}
