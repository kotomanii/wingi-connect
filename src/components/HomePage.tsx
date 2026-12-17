import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useLanguage } from '../utils/LanguageContext';
import WingiLogo from './WingiLogo';
import { WingiInlineLoader } from './WingiLoader';
import SaveActionButton from './SaveActionButton';
import { showAppToast } from '../utils/appToast';
import FloatingScrollButton from './FloatingScrollButton';
import { Client } from '../types';
import gsap from 'gsap';
import TrustedClientsBanner from './TrustedClientsBanner';
import ServiceMenuExporter from './ServiceMenuExporter';
import { db, collection, getDocs, getDoc, onSnapshot, query, where, setDoc, doc } from '../firebase';
import { getFastClient, saveFastClient } from '../utils/portalFastStorage';
import {
  ShieldCheck,
  Building2,
  Users,
  Search,
  ArrowRight,
  Phone,
  MessageSquare,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Sun,
  Moon,
  Award,
  MapPin,
  BookOpen,
  Copy,
  Check,
  ChevronDown,
  Send,
  PlusCircle,
  QrCode,
  XCircle,
  CalendarCheck,
  HelpCircle,
  Eye,
  SlidersHorizontal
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

  // Primary Hub Tab
  const [homeToolTab, setHomeToolTab] = useState<'request_service' | 'track_request' | 'browse_services'>('request_service');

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

  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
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
      setHomeToolTab('request_service');
      setTimeout(() => {
        document.getElementById('home-service-hub')?.scrollIntoView({ behavior: 'smooth' });
      }, 120);
      onClearInitialServiceOrder?.();
    }
  }, [initialServiceOrder, onClearInitialServiceOrder]);

  // Subtle entrance motion (brand logo remains immediately visible at full opacity)
  const headerLogoRef = useRef<HTMLDivElement>(null);
  const heroTitleRef = useRef<HTMLHeadingElement>(null);
  const heroCardsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: 'power2.out' } });
      if (headerLogoRef.current) {
        tl.fromTo(headerLogoRef.current, { y: -6 }, { y: 0, duration: 0.25, clearProps: 'all' });
      }
      if (heroTitleRef.current) {
        tl.fromTo(heroTitleRef.current, { y: 12 }, { y: 0, duration: 0.35, clearProps: 'all' }, '-=0.15');
      }
      if (heroCardsRef.current) {
        tl.fromTo(heroCardsRef.current, { y: 14 }, { y: 0, duration: 0.35, clearProps: 'all' }, '-=0.2');
      }
    });
    return () => ctx.revert();
  }, []);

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
    setHomeToolTab('request_service');
    document.getElementById('home-service-hub')?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleOrderServiceToForm = (serviceName: string, noteSummary?: string) => {
    setSubmittedReqNumber(null);
    setReqFormError(null);
    setReqServiceType(serviceName);
    if (noteSummary) {
      setReqNotes(noteSummary);
      setShowOptionalReqFields(true);
    }
    setHomeToolTab('request_service');
    setTimeout(() => {
      document.getElementById('home-service-hub')?.scrollIntoView({ behavior: 'smooth' });
    }, 80);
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

  const faqs = [
    {
      qEn: 'How often does Al Ain Municipality require grease trap cleaning?',
      qAr: 'ما هي مواعيد تنظيف مصائد الدهون المعتمدة من بلدية العين؟',
      aEn: 'Commercial kitchens typically require grease trap cleaning every 14 days, or before accumulated FOG reaches 25% of tank capacity.',
      aAr: 'تتطلب الاشتراطات الصحية للبلدية تنظيف مصيدة الدهون كل 14 يوماً أو قبل وصول نسبة الدهون إلى 25% من سعة الخزان.'
    },
    {
      qEn: 'How quickly are compliance certificates issued after cleaning?',
      qAr: 'متى تصدر شهادة الامتثال الإلكتروني بعد الشفط؟',
      aEn: 'Immediately after the crew completes suction and photo documentation. You can download it or show its QR code directly inside the Client Portal.',
      aAr: 'فوراً بعد إتمام الفني لعملية الشفط وتوثيق الصور، وتكون متاحة بالـ QR للعرض أو التحميل مباشرة داخل بوابة العميل.'
    },
    {
      qEn: 'What should our manager show during a municipal inspection?',
      qAr: 'ماذا نُري لمفتش البلدية عند زيارة المطعم؟',
      aEn: 'Open your Wingi Client Portal on any phone and tap "Show Inspector QR" to display your verified certificate and service history.',
      aAr: 'افتح بوابة عملاء وينجي على الهاتف واضغط "عرض QR للمفتش" لإبراز آخر شهادة معتمدة وسجل التنظيف فوراً.'
    },
    {
      qEn: 'Do we need an existing account to request a service or inspection?',
      qAr: 'هل نحتاج لحساب مسبق لطلب خدمة تنظيف أو معاينة؟',
      aEn: 'No. Any new restaurant can submit a request in under 30 seconds above and receive an instant tracking number.',
      aAr: 'لا، يمكن لأي مطعم جديد تقديم طلب خلال أقل من 30 ثانية عبر النموذج أعلاه والحصول على رقم متابعة فوري.'
    }
  ];

  return (
    <div
      className={`min-h-screen ${
        theme === 'dark' ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900'
      } font-sans selection:bg-indigo-500 selection:text-white transition-colors duration-300 relative overflow-x-clip`}
      dir={isRtl ? 'rtl' : 'ltr'}
    >
      {/* Clean 3-Zone Auto-Fitting Top Header Bar */}
      <header className="border-b border-slate-200/80 dark:border-slate-800/80 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md sticky top-0 z-40 transition-colors">
        <div className="max-w-6xl mx-auto px-2.5 sm:px-8 py-2 sm:py-3 flex items-center justify-between gap-2 sm:gap-6">
          {/* Zone 1: Brand Wordmark */}
          <div ref={headerLogoRef} className="flex items-center gap-1.5 sm:gap-3 min-w-0 shrink">
            <WingiLogo size="header" showTagline={false} isLink={false} />
            <span className="font-black text-[13px] sm:text-lg tracking-tight text-slate-950 dark:text-white truncate">
              {isAr ? 'وينجي كونكت' : 'Wingi Connect'}
            </span>
          </div>

          {/* Zone 2: Concise Single-Line Navigation Links (Desktop / Tablet) */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-semibold text-slate-600 dark:text-slate-300 shrink-0">
            <button
              type="button"
              onClick={() => setShowServiceBrochureModal(true)}
              className="hover:text-slate-950 dark:hover:text-white hover:underline underline-offset-4 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              {isAr ? 'الخدمات' : 'Services'}
            </button>
            <button
              type="button"
              onClick={() => {
                setHomeToolTab('track_request');
                document.getElementById('home-service-hub')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="hover:text-slate-950 dark:hover:text-white hover:underline underline-offset-4 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              {isAr ? 'متابعة طلب' : 'Track Request'}
            </button>
          </nav>

          {/* Zone 3: Language / Theme + Client Portal + Highlighted Staff Login */}
          <div className="flex items-center justify-end gap-1 sm:gap-2 shrink-0">
            <div data-tour="guest-language-toggle" className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shrink-0">
              <button
                type="button"
                onClick={() => setLanguage('en')}
                className={`min-h-[32px] sm:min-h-[36px] px-1.5 sm:px-2.5 py-1 text-[11px] sm:text-xs font-bold rounded-lg transition cursor-pointer whitespace-nowrap ${
                  language === 'en'
                    ? 'bg-slate-900 dark:bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLanguage('ar')}
                className={`min-h-[32px] sm:min-h-[36px] px-1.5 sm:px-2.5 py-1 text-[11px] sm:text-xs font-bold rounded-lg transition cursor-pointer whitespace-nowrap ${
                  language === 'ar'
                    ? 'bg-slate-900 dark:bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                عربي
              </button>
            </div>

            <button
              type="button"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              className="min-h-[36px] min-w-[36px] sm:min-h-[40px] sm:min-w-[40px] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl transition cursor-pointer shrink-0"
              title={isAr ? 'تغيير السمة' : 'Toggle Theme'}
              aria-label={isAr ? 'تغيير السمة' : 'Toggle Theme'}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-700" />}
            </button>

            <button
              type="button"
              onClick={() => {
                if (rememberedClient && onSelectDirectClient) {
                  try {
                    if (rememberedClient.id) {
                      sessionStorage.setItem('wingi_portal_verified_client_id', rememberedClient.id);
                    }
                  } catch {}
                  onSelectDirectClient(rememberedClient);
                } else {
                  onSelectClientPortal();
                }
              }}
              className="inline-flex items-center gap-1 sm:gap-1.5 min-h-[36px] sm:min-h-[40px] px-2 sm:px-4 py-1.5 sm:py-2 text-[11px] sm:text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition cursor-pointer shadow-sm whitespace-nowrap shrink-0"
            >
              <Building2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span className="sm:hidden">{isAr ? 'العملاء' : 'Portal'}</span>
              <span className="hidden sm:inline">{isAr ? 'دخول العملاء' : 'Client Portal'}</span>
            </button>

            <button
              type="button"
              onClick={onSelectEmployeePortal}
              className="inline-flex items-center gap-1 sm:gap-1.5 min-h-[36px] sm:min-h-[40px] px-2.5 sm:px-4 py-1.5 sm:py-2 text-[11px] sm:text-xs font-extrabold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl transition cursor-pointer shadow-sm ring-2 ring-indigo-500/25 whitespace-nowrap shrink-0"
            >
              <Users className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span className="sm:hidden">{isAr ? 'الموظفين' : 'Staff'}</span>
              <span className="hidden sm:inline">{isAr ? 'دخول الموظفين' : 'Staff Login'}</span>
            </button>
          </div>
        </div>

        {/* Mobile Auto-Fit Secondary Quick-Nav Row */}
        <nav
          aria-label="Mobile Navigation"
          className="grid grid-cols-3 md:hidden gap-1 px-2.5 py-1 border-t border-slate-100 dark:border-slate-800/80 text-[11px] font-bold text-slate-700 dark:text-slate-200"
        >
          <button
            type="button"
            onClick={() => setShowServiceBrochureModal(true)}
            className="min-h-[34px] px-2 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-900 transition cursor-pointer truncate text-center"
          >
            {isAr ? 'الخدمات' : 'Services'}
          </button>
          <button
            type="button"
            onClick={() => {
              setHomeToolTab('track_request');
              document.getElementById('home-service-hub')?.scrollIntoView({ behavior: 'smooth' });
            }}
            className="min-h-[34px] px-2 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-900 transition cursor-pointer truncate text-center"
          >
            {isAr ? 'متابعة طلب' : 'Track Request'}
          </button>
          <button
            type="button"
            onClick={onSelectEmployeePortal}
            className="min-h-[34px] px-2 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-900 transition cursor-pointer truncate text-center"
          >
            {isAr ? 'دخول الموظفين' : 'Staff Login'}
          </button>
        </nav>
      </header>

      {/* Main Content Container */}
      <main className="max-w-6xl mx-auto px-4 sm:px-8 py-10 sm:py-14 space-y-14 sm:space-y-20">
        {/* 1. Focused Hero Doorway */}
        <section className="text-center max-w-3xl mx-auto space-y-6">
          <div className="space-y-4">
            <p className="text-xs sm:text-sm font-semibold text-emerald-700 dark:text-emerald-400 tracking-wide">
              {isAr ? 'وينجي للخدمات البيئية · العين، الإمارات' : 'Wingi Environmental Services · Al Ain, UAE'}
            </p>
            <h1
              ref={heroTitleRef}
              className="text-3xl sm:text-5xl font-black tracking-tight text-slate-950 dark:text-white leading-[1.12] [text-wrap:balance]"
            >
              {isAr
                ? 'تنظيف مصائد الدهون وشهادات البلدية المعتمدة'
                : 'Grease Trap Cleaning & Municipal Compliance Certificates'}
            </h1>
            <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 max-w-2xl mx-auto leading-relaxed">
              {isAr
                ? 'البوابة الرسمية للمطاعم والمنشآت الغذائية. افتح بوابة منشأتك للحصول على شهادات البلدية ورمز QR، أو اطلب خدمة شفط جديدة خلال ثوانٍ.'
                : 'The official portal for UAE restaurants & kitchens. Open your facility portal for QR certificates, request a cleaning, or track your dispatch.'}
            </p>
          </div>

          {/* Clear Doorway Choices */}
          <div ref={heroCardsRef} className="pt-2 text-start max-w-xl mx-auto space-y-3">
            {rememberedClient && (
              <button
                type="button"
                onClick={() => {
                  try {
                    if (rememberedClient.id) {
                      sessionStorage.setItem('wingi_portal_verified_client_id', rememberedClient.id);
                      localStorage.setItem('wingi_portal_remember_client_id', rememberedClient.id);
                    }
                  } catch {}
                  if (onSelectDirectClient) {
                    onSelectDirectClient(rememberedClient);
                  } else {
                    onSelectClientPortal();
                  }
                }}
                className="w-full flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 sm:gap-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl p-4 sm:px-5 sm:py-4 transition cursor-pointer shadow-sm active:scale-[0.99] min-h-[68px] text-start"
              >
                <div className="flex items-start sm:items-center gap-3 sm:gap-3.5 min-w-0 flex-1">
                  <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-5 h-5 sm:w-6 sm:h-6 text-white" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] sm:text-xs font-semibold text-emerald-100 leading-snug">
                      {isAr ? 'مرحباً بعودتك · دخول بضغطة واحدة' : 'Welcome back · 1-Tap Access'}
                    </div>
                    <div className="text-[clamp(0.95rem,4.2vw,1.125rem)] font-extrabold leading-snug break-words [overflow-wrap:anywhere] mt-0.5">
                      {isAr && rememberedClient.nameAr ? rememberedClient.nameAr : rememberedClient.name}
                    </div>
                  </div>
                </div>
                <span className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 rounded-xl bg-white text-emerald-700 text-xs font-extrabold whitespace-nowrap shrink-0">
                  <span>{isAr ? 'فتح البوابة' : 'Open Portal'}</span>
                  <ArrowRight className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} />
                </span>
              </button>
            )}

            <button
              type="button"
              data-tour="guest-client-portal"
              onClick={onSelectClientPortal}
              className={`w-full flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 sm:gap-4 rounded-2xl p-4 sm:px-5 sm:py-4 transition cursor-pointer active:scale-[0.99] min-h-[68px] text-start ${
                rememberedClient
                  ? 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-500 shadow-xs'
                  : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm'
              }`}
            >
              <div className="flex items-start sm:items-center gap-3 sm:gap-3.5 min-w-0 flex-1">
                <div
                  className={`w-10 h-10 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center shrink-0 ${
                    rememberedClient
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400'
                      : 'bg-white/15 text-white'
                  }`}
                >
                  <Building2 className="w-5 h-5 sm:w-6 sm:h-6" />
                </div>
                <div className="min-w-0 flex-1">
                  <div
                    className={`text-sm sm:text-base font-extrabold leading-snug break-words ${
                      rememberedClient ? 'text-slate-900 dark:text-white' : 'text-white'
                    }`}
                  >
                    {isAr
                      ? rememberedClient
                        ? 'الدخول بحساب عميل آخر'
                        : 'عميل مسجل؟ افتح بوابة منشأتك'
                      : rememberedClient
                      ? 'Sign In with Another Client Account'
                      : "I'm a Registered Client — Open My Portal"}
                  </div>
                  <div
                    className={`text-xs mt-0.5 leading-relaxed ${
                      rememberedClient ? 'text-slate-600 dark:text-slate-400' : 'text-emerald-50'
                    }`}
                  >
                    {isAr
                      ? 'شهادات البلدية، رمز QR للمفتش، الزيارة القادمة، والفواتير'
                      : 'Municipal certificates, Inspector QR, next visit & invoices'}
                  </div>
                </div>
              </div>
              <span
                className={`w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 rounded-xl text-xs font-extrabold whitespace-nowrap shrink-0 ${
                  rememberedClient
                    ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                    : 'bg-white text-emerald-700'
                }`}
              >
                <span>{isAr ? 'دخول العملاء' : 'Sign In'}</span>
                <ArrowRight className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} />
              </span>
            </button>

            <button
              type="button"
              data-tour="guest-explore-card"
              onClick={() => {
                setHomeToolTab('request_service');
                document.getElementById('home-service-hub')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="w-full flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 sm:gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-500 rounded-2xl p-4 sm:px-5 sm:py-4 transition cursor-pointer shadow-xs active:scale-[0.99] min-h-[64px] text-start"
            >
              <div className="flex items-start sm:items-center gap-3 sm:gap-3.5 min-w-0 flex-1">
                <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                  <PlusCircle className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-snug break-words">
                    {isAr ? 'عميل جديد؟ اطلب خدمة تنظيف أو معاينة' : 'New Client? Request Cleaning or Site Inspection'}
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                    {isAr
                      ? 'طلب سريع في أقل من 30 ثانية مع رقم متابعة فوري'
                      : 'Submit a 30-second request, track status, or browse service plans'}
                  </div>
                </div>
              </div>
              <span className="w-full sm:w-auto inline-flex items-center justify-center sm:justify-end gap-1 text-xs font-bold text-indigo-600 dark:text-indigo-400 whitespace-nowrap shrink-0 pt-1 sm:pt-0">
                <span>{isAr ? 'طلب خدمة' : 'Request Now'}</span>
                <ArrowRight className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} />
              </span>
            </button>

            <div className="pt-1.5">
              <button
                type="button"
                data-tour="guest-employee-portal"
                onClick={onSelectEmployeePortal}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[46px] px-4 py-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-700 hover:border-indigo-400 text-xs sm:text-sm font-bold text-indigo-700 dark:text-indigo-200 shadow-xs transition cursor-pointer active:scale-[0.99]"
              >
                <Users className="w-4 h-4 shrink-0" />
                <span>{isAr ? 'هل أنت من فريق عمل وينجي؟ دخول بوابة الموظفين' : 'Wingi team member? Open Staff Portal'}</span>
                <ArrowRight className={`w-4 h-4 shrink-0 ${isRtl ? 'rotate-180' : ''}`} />
              </button>
            </div>
          </div>
        </section>

        {/* 2. Social Proof Immediately Adjacent to Hero Claims */}
        <section>
          <TrustedClientsBanner showHeading={true} />
        </section>

        {/* 3. Unified Quick Request, Tracker & Service Browser Hub */}
        <section
          id="home-service-hub"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-8 shadow-sm scroll-mt-20 space-y-6"
        >
          {/* Section Title & Clean Segmented Tab Switcher */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
            <div className="space-y-1 text-start">
              <h2 className="text-xl sm:text-2xl font-extrabold text-slate-950 dark:text-white tracking-tight">
                {isAr ? 'الطلبات السريعة واستكشاف الخدمات' : 'Quick Request, Live Tracker & Service Guide'}
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                {isAr
                  ? 'اطلب تنظيفاً لمطعمك، تابع حالة طلبك برقم التتبع، أو استعرض الباقات المناسبة لمطبخك.'
                  : 'Book a visit in 30 seconds, track an existing request, or compare service plans.'}
              </p>
            </div>

            <div className="inline-flex items-center p-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl self-start md:self-auto">
              <button
                type="button"
                data-tour="guest-tab-request"
                onClick={() => setHomeToolTab('request_service')}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  homeToolTab === 'request_service'
                    ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {isAr ? 'طلب خدمة' : 'Request Service'}
              </button>
              <button
                type="button"
                data-tour="guest-tab-track"
                onClick={() => setHomeToolTab('track_request')}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  homeToolTab === 'track_request'
                    ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {isAr ? 'متابعة طلب' : 'Track Request'}
              </button>
              <button
                type="button"
                data-tour="guest-tab-explore"
                onClick={() => setHomeToolTab('browse_services')}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  homeToolTab === 'browse_services'
                    ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {isAr ? 'استعراض الباقات' : 'Browse Plans'}
              </button>
            </div>
          </div>

          {/* TAB 1: Streamlined 4-Field Service Request Form */}
          {homeToolTab === 'request_service' && (
            <div>
              {submittedReqNumber ? (
                <div className="text-center py-8 px-4 space-y-5 max-w-lg mx-auto">
                  <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center">
                    <CheckCircle2 className="w-8 h-8" />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-xl font-extrabold text-slate-950 dark:text-white">
                      {isAr ? 'تم تسجيل طلبك بنجاح!' : 'Service Request Received!'}
                    </h3>
                    <p className="text-sm text-slate-600 dark:text-slate-300">
                      {isAr
                        ? 'احتفظ برقم المتابعة أدناه لمعرفة موعد وصول الفريق في أي وقت.'
                        : 'Save your tracking number below to check dispatch status anytime.'}
                    </p>
                  </div>

                  <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl space-y-2">
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">
                      {isAr ? 'رقم متابعة الطلب' : 'Your Request Number'}
                    </span>
                    <div className="flex items-center justify-center gap-3">
                      <span className="text-2xl font-mono font-black text-slate-950 dark:text-white tracking-wider tabular-nums">
                        {submittedReqNumber}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(submittedReqNumber)}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition cursor-pointer flex items-center gap-1.5"
                      >
                        {copiedReqNumber ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                        <span>{copiedReqNumber ? (isAr ? 'تم النسخ' : 'Copied') : (isAr ? 'نسخ' : 'Copy')}</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setTrackReqNumberInput(submittedReqNumber);
                        setHomeToolTab('track_request');
                        handleSearchTrack(undefined, submittedReqNumber);
                      }}
                      className="min-h-[44px] px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs transition cursor-pointer flex items-center gap-2 whitespace-nowrap"
                    >
                      <Search className="w-4 h-4" />
                      <span>{isAr ? 'متابعة الطلب الآن' : 'Track Status Now'}</span>
                    </button>

                    <a
                      href={`https://wa.me/971543056752?text=${encodeURIComponent(
                        `Hello Wingi Operations, I submitted service request (${submittedReqNumber}) for ${reqEstName}. Please confirm dispatch time.`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition no-underline flex items-center gap-2 whitespace-nowrap"
                    >
                      <MessageSquare className="w-4 h-4" />
                      <span>{isAr ? 'تأكيد عبر واتساب' : 'Confirm on WhatsApp'}</span>
                    </a>

                    <button
                      type="button"
                      onClick={() => {
                        setSubmittedReqNumber(null);
                        setReqEstName('');
                        setReqContactPerson('');
                        setReqPhone('');
                        setReqNotes('');
                      }}
                      className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs transition cursor-pointer whitespace-nowrap"
                    >
                      {isAr ? 'طلب جديد آخر' : 'New Request'}
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmitNewClientRequest} className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                        {isAr ? '1. اسم المطعم أو المنشأة' : '1. Restaurant or Facility Name'}{' '}
                        <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={reqEstName}
                        onChange={(e) => {
                          setReqEstName(e.target.value);
                          if (reqFormError) setReqFormError(null);
                        }}
                        placeholder={isAr ? 'مثال: مطعم بيت المندي' : 'e.g. Al Safa Gourmet Restaurant'}
                        className="w-full min-h-[46px] px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-indigo-500 rounded-xl text-sm font-medium text-slate-900 dark:text-white placeholder-slate-400 outline-none transition"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                        {isAr ? '2. رقم الهاتف / الواتساب' : '2. Mobile / WhatsApp Number'}{' '}
                        <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="tel"
                        required
                        value={reqPhone}
                        onChange={(e) => {
                          setReqPhone(e.target.value);
                          if (reqFormError) setReqFormError(null);
                        }}
                        placeholder={isAr ? 'مثال: 0501234567' : 'e.g. 050 123 4567'}
                        className="w-full min-h-[46px] px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-emerald-500 rounded-xl text-sm font-mono font-medium text-slate-900 dark:text-white placeholder-slate-400 outline-none transition"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                        {isAr ? '3. الخدمة المطلوبة' : '3. Service Needed'}
                      </label>
                      <select
                        value={reqServiceType}
                        onChange={(e) => setReqServiceType(e.target.value)}
                        className="w-full min-h-[46px] px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-indigo-500 rounded-xl text-sm font-medium text-slate-900 dark:text-white outline-none transition cursor-pointer"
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
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                        {isAr ? '4. المنطقة أو المدينة' : '4. Area / Location'}
                      </label>
                      <input
                        type="text"
                        value={reqLocation}
                        onChange={(e) => setReqLocation(e.target.value)}
                        placeholder={isAr ? 'مثال: العين - الهيلي' : 'e.g. Al Ain Industrial, Hili'}
                        className="w-full min-h-[46px] px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-indigo-500 rounded-xl text-sm font-medium text-slate-900 dark:text-white placeholder-slate-400 outline-none transition"
                      />
                    </div>
                  </div>

                  {/* Optional Details Toggle */}
                  <div>
                    <button
                      type="button"
                      onClick={() => setShowOptionalReqFields((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer py-1"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>
                        {showOptionalReqFields
                          ? isAr
                            ? 'إخفاء التفاصيل الإضافية'
                            : 'Hide optional date & trap details'
                          : isAr
                          ? '+ إضافة الموعد المفضل أو سعة المصيدة (اختياري)'
                          : '+ Add preferred date, trap size & notes (optional)'}
                      </span>
                    </button>

                    {showOptionalReqFields && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-4 mt-3 border-t border-slate-200 dark:border-slate-800">
                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold text-slate-600 dark:text-slate-400 block">
                            {isAr ? 'اسم مسؤول التواصل' : 'Contact Person'}
                          </label>
                          <input
                            type="text"
                            value={reqContactPerson}
                            onChange={(e) => setReqContactPerson(e.target.value)}
                            placeholder={isAr ? 'مثال: مدير الفرع' : 'e.g. Branch Manager'}
                            className="w-full min-h-[44px] px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white outline-none"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold text-slate-600 dark:text-slate-400 block">
                            {isAr ? 'سعة المصيدة التقريبية' : 'Estimated Trap Size'}
                          </label>
                          <select
                            value={reqTrapCapacity}
                            onChange={(e) => setReqTrapCapacity(e.target.value)}
                            className="w-full min-h-[44px] px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white outline-none cursor-pointer"
                          >
                            <option value="Small Under-Sink (50 - 100 L)">{isAr ? 'صغيرة (50 - 100 لتر)' : 'Small (50 - 100 L)'}</option>
                            <option value="Medium Commercial (150 - 500 L)">{isAr ? 'متوسطة للمطاعم (150 - 500 لتر)' : 'Medium (150 - 500 L)'}</option>
                            <option value="Large Commercial (600 - 1500 L)">{isAr ? 'كبيرة (600 - 1500 لتر)' : 'Large (600 - 1500 L)'}</option>
                            <option value="Not Sure / Free On-Site Inspection">{isAr ? 'غير متأكد · معاينة مجانية' : 'Not Sure / Free Survey'}</option>
                          </select>
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold text-slate-600 dark:text-slate-400 block">
                            {isAr ? 'التاريخ المفضل' : 'Preferred Date'}
                          </label>
                          <input
                            type="date"
                            value={reqPreferredDate}
                            onChange={(e) => setReqPreferredDate(e.target.value)}
                            className="w-full min-h-[44px] px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white outline-none cursor-pointer"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold text-slate-600 dark:text-slate-400 block">
                            {isAr ? 'الفترة الزمنية' : 'Preferred Time'}
                          </label>
                          <select
                            value={reqPreferredTime}
                            onChange={(e) => setReqPreferredTime(e.target.value)}
                            className="w-full min-h-[44px] px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white outline-none cursor-pointer"
                          >
                            <option value="Morning (08:00 - 12:00)">{isAr ? 'صباحاً (08:00 - 12:00)' : 'Morning (08:00 - 12:00)'}</option>
                            <option value="Afternoon (12:00 - 16:00)">{isAr ? 'ظهراً (12:00 - 16:00)' : 'Afternoon (12:00 - 16:00)'}</option>
                            <option value="Night / Closing (After 23:00)">{isAr ? 'ليلاً بعد الإغلاق' : 'Night / After Closing'}</option>
                            <option value="Emergency Immediate (ASAP)">{isAr ? 'طوارئ فوري' : 'Emergency ASAP'}</option>
                          </select>
                        </div>

                        <div className="space-y-1.5 sm:col-span-2 lg:col-span-4">
                          <label className="text-xs font-semibold text-slate-600 dark:text-slate-400 block">
                            {isAr ? 'ملاحظات إضافية' : 'Notes / Access Instructions'}
                          </label>
                          <input
                            type="text"
                            value={reqNotes}
                            onChange={(e) => setReqNotes(e.target.value)}
                            placeholder={isAr ? 'مثال: المصيدة في المطبخ الخلفي' : 'e.g. Trap located in rear service lane'}
                            className="w-full min-h-[44px] px-3.5 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white outline-none"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {reqFormError && (
                    <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{reqFormError}</span>
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                      <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>{isAr ? 'يتضمن شهادة امتثال رسمية لبلدية العين' : 'Includes Al Ain Municipality digital compliance certificate'}</span>
                    </div>
                    <SaveActionButton
                      type="submit"
                      isLoading={isSubmittingServiceReq}
                      hasError={Boolean(reqFormError)}
                      isAr={isAr}
                      savingText={isAr ? 'جاري التسجيل...' : 'Submitting...'}
                      savedText={isAr ? 'تم الإرسال' : 'Submitted'}
                      disabled={isSubmittingServiceReq}
                      className="w-full sm:w-auto min-h-[46px] px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm transition cursor-pointer shadow-sm flex items-center justify-center gap-2 disabled:opacity-50 whitespace-nowrap"
                    >
                      <Send className="w-4 h-4" />
                      <span>{isAr ? 'إرسال الطلب وإصدار الرقم' : 'Submit Service Request'}</span>
                    </SaveActionButton>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* TAB 2: Live Request Status Tracker */}
          {homeToolTab === 'track_request' && (
            <div className="space-y-5">
              <form onSubmit={(e) => handleSearchTrack(e)} className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={trackReqNumberInput}
                    onChange={(e) => setTrackReqNumberInput(e.target.value)}
                    placeholder={
                      isAr
                        ? 'أدخل رقم الطلب (مثال: WN-2026-8319) أو رقم الهاتف...'
                        : 'Enter Request Number (e.g. WN-2026-8319) or Phone...'
                    }
                    className="w-full min-h-[46px] ps-10 pe-4 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-indigo-500 rounded-xl text-sm font-mono font-semibold text-slate-900 dark:text-white placeholder-slate-400 outline-none transition"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isTrackingLoading || !trackReqNumberInput.trim()}
                  className="min-h-[46px] px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm rounded-xl transition cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50 shrink-0 whitespace-nowrap"
                >
                  <Search className="w-4 h-4" />
                  <span>{isTrackingLoading ? (isAr ? 'جاري البحث...' : 'Searching...') : (isAr ? 'متابعة الحالة' : 'Track Status')}</span>
                </button>
              </form>

              {recentRequestsList.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-slate-500 dark:text-slate-400 font-semibold">
                    {isAr ? 'طلباتك الأخيرة:' : 'Recent on this device:'}
                  </span>
                  {recentRequestsList.map((r, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        setTrackReqNumberInput(r.requestNumber);
                        handleSearchTrack(undefined, r.requestNumber);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-mono text-xs transition cursor-pointer"
                    >
                      {r.requestNumber} · {r.clientName}
                    </button>
                  ))}
                </div>
              )}

              {trackSearchError && (
                <div className="p-3.5 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-700 dark:text-rose-300 font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{trackSearchError}</span>
                </div>
              )}

              {trackedRequest && (
                <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                    <div>
                      <div className="flex items-center gap-2 text-xs font-mono text-slate-500 dark:text-slate-400">
                        <span className="font-bold text-indigo-600 dark:text-indigo-400">
                          {trackedRequest.requestNumber || 'REQ-RECORD'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {trackedRequest.status === 'rejected'
                            ? isAr ? 'مرفوض' : 'Rejected'
                            : trackedRequest.status === 'booked' || trackedRequest.status === 'scheduled'
                            ? isAr ? 'تم تأكيد الموعد' : 'Booked & Scheduled'
                            : trackedRequest.status === 'en-route' || trackedRequest.status === 'in-progress'
                            ? isAr ? 'الفريق في الطريق' : 'Crew En-Route'
                            : trackedRequest.status === 'completed'
                            ? isAr ? 'مكتمل ومعتمد' : 'Completed & Certified'
                            : isAr ? 'قيد المراجعة' : 'Under Review'}
                        </span>
                      </div>
                      <h4 className="text-base font-extrabold text-slate-950 dark:text-white mt-0.5">
                        {trackedRequest.clientName}
                      </h4>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        {trackedRequest.serviceType} · {trackedRequest.location || 'Al Ain'}
                      </p>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                      {isAr ? 'التاريخ:' : 'Submitted:'}{' '}
                      <strong className="text-slate-900 dark:text-white">
                        {trackedRequest.createdAt ? new Date(trackedRequest.createdAt).toLocaleDateString() : 'Recent'}
                      </strong>
                    </div>
                  </div>

                  {trackedRequest.status === 'rejected' && (
                    <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 space-y-3">
                      <div className="flex items-start gap-2 text-rose-800 dark:text-rose-200 text-xs">
                        <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-bold">{isAr ? 'ملاحظة بخصوص الطلب' : 'Request Update'}</div>
                          <p className="mt-0.5">
                            {trackedRequest.rejectionReason ||
                              (isAr
                                ? 'تعذر جدولة الطلب حالياً. يرجى التعديل وإعادة الإرسال.'
                                : 'Could not be scheduled for that slot. Please edit and re-submit.')}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleEditAndResubmit(trackedRequest)}
                          className="min-h-[40px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs transition cursor-pointer flex items-center gap-1.5"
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
                          className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition no-underline flex items-center gap-1.5"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>{isAr ? 'واتساب العمليات' : 'WhatsApp Support'}</span>
                        </a>
                      </div>
                    </div>
                  )}

                  {(trackedRequest.status === 'booked' || trackedRequest.status === 'scheduled') && (
                    <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 space-y-2 text-xs text-emerald-900 dark:text-emerald-200">
                      <div className="flex items-center gap-2 font-bold">
                        <CalendarCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        <span>
                          {isAr
                            ? `تم تأكيد الموعد: ${trackedRequest.preferredDate || 'قريباً'} · ${trackedRequest.preferredTime || ''}`
                            : `Confirmed Appointment: ${trackedRequest.preferredDate || 'Pending'} · ${trackedRequest.preferredTime || ''}`}
                        </span>
                      </div>
                      <p className="text-emerald-800 dark:text-emerald-300">
                        {isAr
                          ? 'يرجى تأمين مسار خراطيم الشفط وتوفير مصدر مياه قبل وصول الصهريج.'
                          : 'Please clear the tanker hose pathway and have a water tap ready before crew arrival.'}
                      </p>
                    </div>
                  )}

                  {/* Clean 4-Step Execution Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                    {[
                      {
                        step: 1,
                        titleEn: 'Logged',
                        titleAr: 'تم التسجيل',
                        active: true
                      },
                      {
                        step: 2,
                        titleEn: trackedRequest.status === 'rejected' ? 'Rejected' : 'Scheduled',
                        titleAr: trackedRequest.status === 'rejected' ? 'مرفوض' : 'مجدول',
                        active: ['booked', 'scheduled', 'en-route', 'in-progress', 'completed'].includes(trackedRequest.status)
                      },
                      {
                        step: 3,
                        titleEn: 'Crew En-Route',
                        titleAr: 'في الطريق',
                        active: ['en-route', 'in-progress', 'completed'].includes(trackedRequest.status)
                      },
                      {
                        step: 4,
                        titleEn: 'Certified',
                        titleAr: 'مكتمل ومعتمد',
                        active: trackedRequest.status === 'completed'
                      }
                    ].map((s) => (
                      <div
                        key={s.step}
                        className={`p-3 rounded-xl border ${
                          s.active
                            ? 'bg-white dark:bg-slate-900 border-emerald-300 dark:border-emerald-800 text-slate-900 dark:text-white'
                            : 'bg-white/60 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800 text-slate-400'
                        }`}
                      >
                        <div className="text-[11px] font-mono font-bold text-slate-400">0{s.step}</div>
                        <div className="font-bold mt-0.5">{isAr ? s.titleAr : s.titleEn}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: Flattened Browse Plans, Quick Plan Helper & Sample Certificate */}
          {homeToolTab === 'browse_services' && (
            <div className="space-y-8">
              {/* 3 Core Service Packages */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {[
                  {
                    code: '01',
                    titleEn: 'Periodic Grease Trap Suction',
                    titleAr: 'شفط وتنظيف مصيدة الدهون الدوري',
                    descEn: 'Vacuum suction, wall scraping, high-pressure wash, and instant municipal QR certificate.',
                    descAr: 'شفط بالصهريج، كشط الرواسب، غسيل بالضغط العالي، وإصدار شهادة البلدية فوراً.',
                    serviceName: 'Grease Trap Suction & Deep Cleaning'
                  },
                  {
                    code: '02',
                    titleEn: 'Annual Compliance Contract (SLA)',
                    titleAr: 'عقد الامتثال والصيانة السنوي (SLA)',
                    descEn: 'Bi-weekly scheduled visits, odor enzyme dosing, priority 24/7 calls, and permanent cert archive.',
                    descAr: 'زيارات نصف شهرية مجدولة، بكتيريا هاضمة للروائح، وأولوية طوارئ 24/7.',
                    serviceName: 'Periodic Maintenance Contract'
                  },
                  {
                    code: '03',
                    titleEn: '24/7 Emergency Overflow Suction',
                    titleAr: 'طوارئ الطفح والانسداد 24/7',
                    descEn: 'Rapid 60-minute dispatch across Al Ain to clear kitchen overflows and protect operations.',
                    descAr: 'تحرك سريع خلال 60 دقيقة في العين لإزالة الطفح والانسداد وحماية المطبخ.',
                    serviceName: '24/7 Emergency Overflow Suction'
                  }
                ].map((pkg) => (
                  <div
                    key={pkg.code}
                    className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-col justify-between space-y-4"
                  >
                    <div className="space-y-1.5">
                      <span className="text-xs font-mono font-bold text-indigo-600 dark:text-indigo-400">
                        {pkg.code}.
                      </span>
                      <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
                        {isAr ? pkg.titleAr : pkg.titleEn}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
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
                      className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-700 text-white text-xs font-bold transition cursor-pointer"
                    >
                      {isAr ? 'طلب هذه الخدمة' : 'Order Service'}
                    </button>
                  </div>
                ))}
              </div>

              {/* Quick 3-Tap Plan Helper & Sample QR Certificate Side by Side */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                {/* 3-Tap Plan Helper */}
                <div className="lg:col-span-7 p-5 sm:p-6 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-col justify-between space-y-5">
                  <div className="space-y-1">
                    <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
                      {isAr ? 'اعرف الباقة المناسبة لمطبخك في 3 خطوات' : 'Find the Right Cleaning Schedule in 3 Taps'}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {isAr ? 'اختر نوع المطبخ وحجم المصيدة والضغط اليومي' : 'Select kitchen type, trap size, and daily volume'}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-300 block">
                        {isAr ? 'نوع المطبخ' : 'Kitchen Type'}
                      </label>
                      <select
                        value={planWorkType}
                        onChange={(e) => setPlanWorkType(e.target.value as any)}
                        className="w-full min-h-[42px] px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white outline-none cursor-pointer"
                      >
                        <option value="fast_food">{isAr ? 'وجبات سريعة ومشويات' : 'Fast Food & Grills'}</option>
                        <option value="casual_dining">{isAr ? 'مطعم متكامل' : 'Full Restaurant'}</option>
                        <option value="cafe_bakery">{isAr ? 'كافيه أو مخبز' : 'Cafe / Bakery'}</option>
                        <option value="central_kitchen">{isAr ? 'مطبخ مركزي / فندق' : 'Central Kitchen / Hotel'}</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-300 block">
                        {isAr ? 'سعة المصيدة' : 'Trap Capacity'}
                      </label>
                      <select
                        value={planTrapCapacity}
                        onChange={(e) => setPlanTrapCapacity(Number(e.target.value))}
                        className="w-full min-h-[42px] px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white outline-none cursor-pointer"
                      >
                        <option value={100}>100 L ({isAr ? 'صغيرة' : 'Small'})</option>
                        <option value={300}>300 L ({isAr ? 'متوسطة' : 'Medium'})</option>
                        <option value={600}>600 L ({isAr ? 'كبيرة' : 'Large'})</option>
                        <option value={1200}>1200+ L ({isAr ? 'صناعية' : 'Industrial'})</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-300 block">
                        {isAr ? 'الوجبات اليومية' : 'Daily Meals'}
                      </label>
                      <select
                        value={planDailyMeals}
                        onChange={(e) => setPlanDailyMeals(e.target.value as any)}
                        className="w-full min-h-[42px] px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white outline-none cursor-pointer"
                      >
                        <option value="light">{isAr ? 'خفيف (<150)' : 'Light (<150)'}</option>
                        <option value="medium">{isAr ? 'متوسط (150-500)' : 'Medium (150-500)'}</option>
                        <option value="heavy">{isAr ? 'كثيف (500+)' : 'Heavy (500+)'}</option>
                      </select>
                    </div>
                  </div>

                  <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                        {isAr ? planRecommendation.savingsAr : planRecommendation.savingsEn}
                      </div>
                      <div className="text-sm font-extrabold text-slate-950 dark:text-white mt-0.5">
                        {isAr ? planRecommendation.planNameAr : planRecommendation.planNameEn}
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-400">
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
                      className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      {isAr ? 'طلب هذه الباقة' : 'Request This Plan'}
                    </button>
                  </div>
                </div>

                {/* Sample Municipal Compliance Certificate Preview */}
                <div className="lg:col-span-5 p-5 sm:p-6 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-col justify-between space-y-4">
                  <div className="space-y-1">
                    <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
                      {isAr ? 'نموذج شهادة الامتثال الإلكتروني' : 'Sample QR Compliance Certificate'}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {isAr ? 'معتمد للعرض الفوري لمفتشي البلدية' : 'Issued after every cleaning for municipal inspectors'}
                    </p>
                  </div>

                  <div className="p-4 bg-white text-slate-900 rounded-xl border border-slate-200 space-y-3 text-xs">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                      <div className="flex items-center gap-2">
                        <WingiLogo size="xs" showTagline={false} isLink={false} />
                        <div>
                          <div className="font-extrabold text-slate-900 leading-tight">WINGI ENVIRONMENTAL</div>
                          <div className="text-[10px] text-slate-500">Al Ain Municipality Permit</div>
                        </div>
                      </div>
                      <span className="text-[10px] font-bold text-emerald-700">PASSED</span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div>
                        <span className="text-slate-400 block">{isAr ? 'المنشأة:' : 'Facility:'}</span>
                        <strong>Sample Kitchen LLC</strong>
                      </div>
                      <div>
                        <span className="text-slate-400 block">{isAr ? 'الحالة:' : 'Result:'}</span>
                        <strong className="text-emerald-700">0cm FOG Cleared</strong>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-500">
                      <div className="flex items-center gap-1.5">
                        <QrCode className="w-4 h-4 text-slate-900" />
                        <span>Live QR Inspection Check</span>
                      </div>
                      <span className="font-mono font-bold text-slate-700">CERT-SAMPLE</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowServiceBrochureModal(true)}
                      className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer flex items-center gap-1.5"
                    >
                      <BookOpen className="w-4 h-4" />
                      <span>{isAr ? 'فتح كتيب الخدمات الكامل' : 'Open Service Menu'}</span>
                    </button>

                    {onSelectGuestMode && (
                      <button
                        type="button"
                        onClick={onSelectGuestMode}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-indigo-500 text-xs font-bold text-slate-800 dark:text-slate-200 transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{isAr ? 'تجربة البوابة كضيف' : 'Preview Client Portal'}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* 4. Editorial Core Capabilities */}
        <section className="space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                {isAr ? 'خدماتنا المعتمدة' : 'Core Capabilities'}
              </p>
              <h2 className="text-2xl sm:text-3xl font-black text-slate-950 dark:text-white tracking-tight [text-wrap:balance]">
                {isAr ? 'حلول بيئية متكاملة للمطاعم والمنشآت الغذائية' : 'Complete Grease Trap & Compliance Operations'}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setShowServiceBrochureModal(true)}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition self-start sm:self-auto cursor-pointer whitespace-nowrap"
            >
              <BookOpen className="w-4 h-4" />
              <span>{isAr ? 'عرض كتيب الخدمات' : 'View Service Menu'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {[
              {
                num: '01.',
                titleEn: 'Grease Trap Suction',
                titleAr: 'شفط وتنظيف مصائد الدهون',
                descEn: 'Vacuum pumping, tank wall scraping, and high-pressure sanitization to Al Ain Municipality standards.',
                descAr: 'شفط بالصهريج وكشط وغسيل بالضغط العالي وفق معايير بلدية العين.'
              },
              {
                num: '02.',
                titleEn: 'Instant QR Certificates',
                titleAr: 'شهادات QR فورية للبلدية',
                descEn: 'Digital compliance certificates with before/after photo proof available immediately after service.',
                descAr: 'شهادات امتثال رقمية موثقة بالصور متاحة مباشرة فور إتمام الزيارة.'
              },
              {
                num: '03.',
                titleEn: 'Annual SLA Schedules',
                titleAr: 'جدولة صيانة دورية SLA',
                descEn: 'Automated cleaning intervals, biological odor treatment, and zero-hassle compliance tracking.',
                descAr: 'مواعيد تنظيف تلقائية، معالجة للروائح، ومتابعة دائمة دون انقطاع.'
              },
              {
                num: '04.',
                titleEn: '24/7 Dispatch Support',
                titleAr: 'طوارئ ودعم على مدار الساعة',
                descEn: 'Dedicated vacuum tanker fleet ready for urgent overflow relief and fast kitchen turnaround.',
                descAr: 'أسطول صهاريج مجهز للتدخل السريع في حالات الطفح والانسداد.'
              }
            ].map((item) => (
              <div
                key={item.num}
                className="p-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl space-y-2"
              >
                <span className="text-xs font-mono font-bold text-indigo-600 dark:text-indigo-400 block">
                  {item.num}
                </span>
                <h3 className="text-base font-extrabold text-slate-950 dark:text-white">
                  {isAr ? item.titleAr : item.titleEn}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  {isAr ? item.descAr : item.descEn}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* 5. Top 4 Essential Municipal FAQs */}
        <section className="space-y-6 max-w-3xl mx-auto">
          <div className="text-center space-y-1.5">
            <h2 className="text-2xl sm:text-3xl font-black text-slate-950 dark:text-white tracking-tight">
              {isAr ? 'الأسئلة الشائعة' : 'Frequently Asked Questions'}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
              {isAr ? 'إجابات سريعة حول اشتراطات البلدية وبوابة العملاء' : 'Quick answers on municipal compliance and portal access'}
            </p>
          </div>

          <div className="space-y-3">
            {faqs.map((faq, idx) => {
              const isOpen = openFaqIndex === idx;
              return (
                <div
                  key={idx}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                    className="w-full p-4 sm:p-5 text-start flex items-center justify-between gap-4 font-bold text-sm sm:text-base text-slate-900 dark:text-white cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 transition"
                  >
                    <span className="flex items-center gap-2.5">
                      <HelpCircle className="w-4 h-4 text-indigo-500 shrink-0" />
                      <span>{isAr ? faq.qAr : faq.qEn}</span>
                    </span>
                    <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform shrink-0 ${isOpen ? 'rotate-180 text-indigo-500' : ''}`} />
                  </button>

                  {isOpen && (
                    <div className="px-5 pb-5 pt-2 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed border-t border-slate-100 dark:border-slate-800">
                      {isAr ? faq.aAr : faq.aEn}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </main>

      {/* Quiet Official Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 py-8 px-4 sm:px-8 transition-colors">
        <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center justify-between gap-6 text-center md:text-start text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-3">
            <WingiLogo size="sm" showTagline={false} isLink={false} />
            <div>
              <span className="font-bold text-slate-900 dark:text-white">Wingi Connect</span>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isAr ? '© 2026 شركة وينجي للخدمات البيئية' : '© 2026 Wingi Environmental Services'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-4 text-xs font-medium">
            <button type="button" onClick={() => setShowServiceBrochureModal(true)} className="hover:text-slate-900 dark:hover:text-white transition cursor-pointer">
              {isAr ? 'قائمة الخدمات' : 'Service Menu'}
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => {
                setHomeToolTab('request_service');
                document.getElementById('home-service-hub')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="hover:text-slate-900 dark:hover:text-white transition cursor-pointer"
            >
              {isAr ? 'طلب خدمة' : 'Request Service'}
            </button>
            <span aria-hidden="true">·</span>
            <button type="button" onClick={onSelectClientPortal} className="hover:text-slate-900 dark:hover:text-white transition cursor-pointer">
              {isAr ? 'بوابة العملاء' : 'Client Portal'}
            </button>
            <span aria-hidden="true">·</span>
            <button type="button" onClick={onSelectEmployeePortal} className="hover:text-slate-900 dark:hover:text-white transition cursor-pointer">
              {isAr ? 'بوابة الموظفين' : 'Staff Login'}
            </button>
            <span aria-hidden="true">·</span>
            <a href="https://wa.me/971543056752" target="_blank" rel="noopener noreferrer" className="hover:text-emerald-600 transition no-underline">
              +971 54 305 6752
            </a>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
              {APP_VERSION}
            </span>
          </div>
        </div>
      </footer>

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

      {/* Floating Page Up / Down Navigation Arrow */}
      <FloatingScrollButton disabled={showServiceBrochureModal || isGuestTourOpen} />
    </div>
  );
}
