import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useLanguage } from '../utils/LanguageContext';
import WingiLogo from './WingiLogo';
import { Client } from '../types';
import gsap from 'gsap';
import TrustedClientsBanner from './TrustedClientsBanner';
import ServiceMenuExporter from './ServiceMenuExporter';
import { db, collection, addDoc, getDocs, onSnapshot, query, where, setDoc, doc } from '../firebase';
import {
  ShieldCheck,
  Building2,
  Users,
  Wrench,
  Search,
  Sparkles,
  ArrowRight,
  Phone,
  MessageSquare,
  Truck,
  CheckCircle2,
  FileCheck2,
  Clock,
  AlertTriangle,
  ChevronRight,
  Sun,
  Moon,
  ExternalLink,
  Droplets,
  Award,
  Layers,
  MapPin,
  ShieldAlert,
  Calendar,
  Zap,
  Calculator,
  HelpCircle,
  X,
  FileText,
  Lock,
  KeyRound,
  BadgeCheck,
  Check,
  ChevronDown,
  BookOpen,
  Copy,
  Radio,
  Star,
  Tag,
  Eye,
  Compass,
  Send,
  CheckCheck,
  PlusCircle,
  QrCode,
  XCircle,
  CalendarCheck,
  ChefHat,
  Coffee,
  UtensilsCrossed,
  Factory,
  Flame
} from 'lucide-react';
import AppTourModal, { isDeviceTourRemembered } from './AppTourModal';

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

  // Section Tool Tab: (1) Request a Service, (2) Track Request, (3) Guest Explore Services & Prices
  const [homeToolTab, setHomeToolTab] = useState<'request_service' | 'track_request' | 'guest_explore'>('request_service');

  // 1. New Client Service Request Form State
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
  const [isSubmittingServiceReq, setIsSubmittingServiceReq] = useState(false);
  const [submittedReqNumber, setSubmittedReqNumber] = useState<string | null>(null);
  const [copiedReqNumber, setCopiedReqNumber] = useState(false);

  // 2. Request Status Tracker State (Live Real-Time)
  const [trackReqNumberInput, setTrackReqNumberInput] = useState('');
  const [isTrackingLoading, setIsTrackingLoading] = useState(false);
  const [trackedRequest, setTrackedRequest] = useState<any | null>(null);
  const [trackSearchAttempted, setTrackSearchAttempted] = useState(false);
  const [trackSearchError, setTrackSearchError] = useState<string | null>(null);
  const trackUnsubRef = useRef<(() => void) | null>(null);
  const [recentRequestsList, setRecentRequestsList] = useState<RecentServiceRequest[]>(() => {
    try {
      const saved = localStorage.getItem('wingi_recent_service_requests');
      return saved ? JSON.parse(saved) : [];
    } catch (e) {
      return [];
    }
  });

  // 3. Guest Exploration & Smart Plan Recommendation Calculator State
  const [guestSubTab, setGuestSubTab] = useState<'pricing' | 'calculator' | 'certificates' | 'demo'>('pricing');
  const [planWorkType, setPlanWorkType] = useState<'fast_food' | 'casual_dining' | 'cafe_bakery' | 'central_kitchen'>('fast_food');
  const [planTrapCapacity, setPlanTrapCapacity] = useState<number>(300); // in Liters
  const [planTrapCount, setPlanTrapCount] = useState<number>(1);
  const [planDailyMeals, setPlanDailyMeals] = useState<'light' | 'medium' | 'heavy' | 'extreme'>('medium');
  const [planOperatingHours, setPlanOperatingHours] = useState<'standard' | 'double_shift' | 'continuous_24_7'>('double_shift');
  const [planPriorityAudit, setPlanPriorityAudit] = useState(true);
  const [planPriorityBio, setPlanPriorityBio] = useState(true);
  const [planPriorityEmergency, setPlanPriorityEmergency] = useState(true);

  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const [showServiceBrochureModal, setShowServiceBrochureModal] = useState(false);
  const [isGuestTourOpen, setIsGuestTourOpen] = useState<boolean>(() => {
    return !isDeviceTourRemembered('guest');
  });
  const [isGuestTourForceReplay, setIsGuestTourForceReplay] = useState<boolean>(false);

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
      setReqServiceType(initialServiceOrder.serviceName || 'Grease Trap Suction & Deep Cleaning');
      if (initialServiceOrder.notes) {
        setReqNotes(initialServiceOrder.notes);
      }
      setHomeToolTab('request_service');
      setTimeout(() => {
        document.getElementById('home-service-hub')?.scrollIntoView({ behavior: 'smooth' });
      }, 120);
      onClearInitialServiceOrder?.();
    }
  }, [initialServiceOrder, onClearInitialServiceOrder]);

  // GSAP Animation Refs
  const headerLogoRef = useRef<HTMLDivElement>(null);
  const heroBadgeRef = useRef<HTMLDivElement>(null);
  const heroTitleRef = useRef<HTMLHeadingElement>(null);
  const heroSubtitleRef = useRef<HTMLParagraphElement>(null);
  const heroCardsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });

      if (headerLogoRef.current) {
        tl.fromTo(
          headerLogoRef.current,
          { y: -20, opacity: 0, scale: 0.95 },
          { y: 0, opacity: 1, scale: 1, duration: 0.6, clearProps: 'all' }
        );
      }

      if (heroBadgeRef.current) {
        tl.fromTo(
          heroBadgeRef.current,
          { y: 15, opacity: 0, scale: 0.95 },
          { y: 0, opacity: 1, scale: 1, duration: 0.5, clearProps: 'all' },
          '-=0.3'
        );
      }

      if (heroTitleRef.current) {
        tl.fromTo(
          heroTitleRef.current,
          { y: 20, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.7, clearProps: 'all' },
          '-=0.3'
        );
      }

      if (heroSubtitleRef.current) {
        tl.fromTo(
          heroSubtitleRef.current,
          { y: 20, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.7, clearProps: 'all' },
          '-=0.4'
        );
      }

      if (heroCardsRef.current) {
        tl.fromTo(
          heroCardsRef.current.children,
          { y: 25, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.6, stagger: 0.1, clearProps: 'all' },
          '-=0.4'
        );
      }
    });

    return () => ctx.revert();
  }, []);

  // Audio Chime on Submission
  const playSuccessChime = () => {
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(523.25, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(783.99, ctx.currentTime + 0.15);
      osc.frequency.exponentialRampToValueAtTime(1046.50, ctx.currentTime + 0.3);
      gain.gain.setValueAtTime(0.2, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.45);
    } catch (e) {}
  };

  // Helper to generate a memorable, unique request number
  const generateRequestNumber = () => {
    const year = new Date().getFullYear();
    const rand = Math.floor(1000 + Math.random() * 9000);
    return `WN-${year}-${rand}`;
  };

  // 1. Submit New Client Service Request
  const handleSubmitNewClientRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reqEstName.trim() || !reqPhone.trim()) {
      alert(isAr ? 'يرجى كتابة اسم المطعم / المنشأة ورقم الهاتف' : 'Please provide establishment name and contact phone.');
      return;
    }

    setIsSubmittingServiceReq(true);
    const newReqNumber = generateRequestNumber();
    const docId = `req_${Date.now()}_${newReqNumber.replace(/[^a-zA-Z0-9]/g, '')}`;

    const newRequestData = {
      id: docId,
      requestNumber: newReqNumber,
      isNewClient: true,
      clientName: reqEstName.trim(),
      contactPerson: reqContactPerson.trim() || reqEstName.trim(),
      contactPhone: reqPhone.trim(),
      location: reqLocation.trim(),
      serviceType: reqServiceType,
      trapCapacity: reqTrapCapacity,
      preferredDate: reqPreferredDate,
      preferredTime: reqPreferredTime,
      notes: reqNotes.trim(),
      status: 'pending',
      priority: reqServiceType.toLowerCase().includes('emergency') ? 'emergency' : 'regular',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    try {
      await setDoc(doc(db, 'service_requests', docId), newRequestData);
      
      // Update local storage recent requests
      const updatedRecent: RecentServiceRequest[] = [
        {
          requestNumber: newReqNumber,
          clientName: reqEstName.trim(),
          serviceType: reqServiceType,
          date: new Date().toISOString(),
          status: 'pending'
        },
        ...recentRequestsList.filter(r => r.requestNumber !== newReqNumber)
      ].slice(0, 5);

      setRecentRequestsList(updatedRecent);
      try {
        localStorage.setItem('wingi_recent_service_requests', JSON.stringify(updatedRecent));
      } catch (err) {}

      playSuccessChime();
      setSubmittedReqNumber(newReqNumber);
      setTrackReqNumberInput(newReqNumber);

    } catch (err) {
      console.warn('Firestore service request save error, saving locally:', err);
      // Local fallback
      const updatedRecent: RecentServiceRequest[] = [
        {
          requestNumber: newReqNumber,
          clientName: reqEstName.trim(),
          serviceType: reqServiceType,
          date: new Date().toISOString(),
          status: 'pending'
        },
        ...recentRequestsList
      ].slice(0, 5);
      setRecentRequestsList(updatedRecent);
      try {
        localStorage.setItem('wingi_recent_service_requests', JSON.stringify(updatedRecent));
      } catch (e) {}

      playSuccessChime();
      setSubmittedReqNumber(newReqNumber);
      setTrackReqNumberInput(newReqNumber);
    } finally {
      setIsSubmittingServiceReq(false);
    }
  };

  // 2. Track Existing Service Request by Request Number or Phone (Real-Time onSnapshot)
  const handleSearchTrack = (e?: React.FormEvent, overrideQuery?: string) => {
    if (e) e.preventDefault();
    const queryStr = (overrideQuery || trackReqNumberInput).trim().toUpperCase();
    if (!queryStr) {
      setTrackSearchError(isAr ? 'يرجى إدخال رقم الطلب أو رقم الهاتف' : 'Please enter request number or phone number.');
      return;
    }

    setIsTrackingLoading(true);
    setTrackSearchError(null);
    setTrackSearchAttempted(true);

    // Clean up previous real-time listener if active
    if (trackUnsubRef.current) {
      trackUnsubRef.current();
      trackUnsubRef.current = null;
    }

    try {
      // 1. Setup real-time listener by requestNumber
      const q1 = query(collection(db, 'service_requests'), where('requestNumber', '==', queryStr));
      const unsub = onSnapshot(
        q1,
        (snap) => {
          if (!snap.empty) {
            const foundData = { id: snap.docs[0].id, ...(snap.docs[0].data() as any) };
            setTrackedRequest(foundData);
            setIsTrackingLoading(false);
          } else {
            // 2. Try search by phone number
            const phoneClean = (overrideQuery || trackReqNumberInput).trim();
            const q2 = query(collection(db, 'service_requests'), where('contactPhone', '==', phoneClean));
            getDocs(q2).then((snap2) => {
              if (!snap2.empty) {
                const foundData = { id: snap2.docs[0].id, ...(snap2.docs[0].data() as any) };
                setTrackedRequest(foundData);
              } else {
                // 3. Fallback search in recent local requests
                const localMatch = recentRequestsList.find(
                  r => r.requestNumber.toUpperCase() === queryStr || r.clientName.toUpperCase().includes(queryStr)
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
                      ? `لم يتم العثور على طلب برقم (${queryStr}). يرجى التحقق من الرقم أو التواصل مع إدارة العمليات.` 
                      : `No service request found for (${queryStr}). Please check your tracking number or contact operations.`
                  );
                }
              }
              setIsTrackingLoading(false);
            }).catch(() => {
              setIsTrackingLoading(false);
            });
          }
        },
        (err) => {
          console.warn('Track request onSnapshot error (using local cache):', err);
          const localMatch = recentRequestsList.find(r => r.requestNumber.toUpperCase() === queryStr);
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
    } catch (err) {
      console.error('Track request error:', err);
      setIsTrackingLoading(false);
    }
  };

  // Re-submit helper for rejected or cancelled requests
  const handleEditAndResubmit = (req: any) => {
    setReqEstName(req.clientName || '');
    setReqContactPerson(req.contactPerson || '');
    setReqPhone(req.contactPhone || '');
    setReqLocation(req.location || 'Al Ain');
    setReqServiceType(req.serviceType || 'Grease Trap Suction & Deep Cleaning');
    setReqTrapCapacity(req.trapCapacity || 'Medium Commercial (150 - 500 L)');
    setReqNotes(isAr ? `إعادة تقديم وتحديث للطلب السابق (${req.requestNumber})` : `Updated re-submission for previous request (${req.requestNumber})`);
    setSubmittedReqNumber(null);
    setHomeToolTab('request_service');
    document.getElementById('home-service-hub')?.scrollIntoView({ behavior: 'smooth' });
  };

  // Request quote helper from guest exploration cards
  const handleRequestQuoteForService = (serviceName: string, perkSummary?: string) => {
    setReqServiceType(serviceName);
    if (perkSummary) {
      setReqNotes(isAr ? `طلب عرض سعر رسمي: ${perkSummary}` : `Commercial Quote Request: ${perkSummary}`);
    }
    setHomeToolTab('request_service');
    document.getElementById('home-service-hub')?.scrollIntoView({ behavior: 'smooth' });
  };

  // 3. Smart Plan Recommendation Calculator Engine (NO PRICES • REPLACES COST CALCULATOR)
  const planRecommendation = useMemo(() => {
    let greaseLoadScore = 1;
    if (planWorkType === 'fast_food') greaseLoadScore = 2.0;
    else if (planWorkType === 'central_kitchen') greaseLoadScore = 2.5;
    else if (planWorkType === 'casual_dining') greaseLoadScore = 1.3;
    else greaseLoadScore = 0.7;

    let mealMultiplier = 1;
    if (planDailyMeals === 'light') mealMultiplier = 0.8;
    else if (planDailyMeals === 'medium') mealMultiplier = 1.1;
    else if (planDailyMeals === 'heavy') mealMultiplier = 1.6;
    else mealMultiplier = 2.2;

    let shiftMultiplier = 1;
    if (planOperatingHours === 'standard') shiftMultiplier = 1.0;
    else if (planOperatingHours === 'double_shift') shiftMultiplier = 1.35;
    else shiftMultiplier = 1.8;

    const totalLoadIndex = greaseLoadScore * mealMultiplier * shiftMultiplier * (planTrapCapacity / 300) * planTrapCount;

    let planId = 'pro_sla';
    let planNameEn = 'Pro Commercial Kitchen SLA';
    let planNameAr = 'عقد الصيانة والامتثال التجاري المعتمد (Pro SLA)';
    let freqEn = 'Bi-Weekly (Every 14 Days - Municipal Code Mandate)';
    let freqAr = 'نصف شهري (كل 14 يوماً - معتمد ومطابق لاشتراطات البلدية)';
    let savingsPercent = 'Save ~30%';
    let savingsDetailEn = 'Save ~30% compared to ad-hoc emergency suction calls & pipe repairs';
    let savingsDetailAr = 'وفر حوالي 30% مقارنة بالشفط عند الطوارئ وتكاليف تسليك الانسدادات';
    let riskLevelEn = 'Zero Municipal Non-Compliance Risk';
    let riskLevelAr = 'حماية 100% من مخالفات البلدية والإنذارات';
    let greaseRateEn = '~85 - 130 Liters FOG accumulated per cycle';
    let greaseRateAr = '~85 إلى 130 لتر دهون وشحوم مستخلصة كل دورة';

    if (totalLoadIndex > 4.5 || planWorkType === 'central_kitchen' || planTrapCapacity >= 1200) {
      planId = 'enterprise_industrial';
      planNameEn = 'Enterprise Industrial High-Volume SLA';
      planNameAr = 'عقد المنشآت الكبرى والمطابخ المركزية (Enterprise SLA)';
      freqEn = 'Twice-Weekly Scheduled Vacuum Evacuation';
      freqAr = 'مرتان أسبوعياً (شفط مستمر عالي الكثافة)';
      savingsPercent = 'Save ~40%';
      savingsDetailEn = 'Save ~40% on industrial wastewater compliance, tanker dispatch, and plumbing overhead';
      savingsDetailAr = 'وفر حوالي 40% من تكاليف معالجة الصرف الصناعي وإدارة الأسطول المخصص';
      greaseRateEn = '~350 - 600 Liters FOG accumulated per week';
      greaseRateAr = '~350 إلى 600 لتر شحوم صناعية أسبوعياً';
    } else if (totalLoadIndex > 2.2 || planWorkType === 'fast_food' || planDailyMeals === 'heavy') {
      planId = 'heavy_prep_weekly';
      planNameEn = 'Master Chef High-Grease SLA (Weekly)';
      planNameAr = 'باقة مطاعم القلي والمندي عالية الكثافة (Weekly SLA)';
      freqEn = 'Weekly Suction & Wall Jet Wash';
      freqAr = 'أسبوعياً (شفط شامل + كشط وغسيل الجدران بالضغط العالي)';
      savingsPercent = 'Save ~35%';
      savingsDetailEn = 'Save ~35% on emergency blockage clearing & kitchen downtime';
      savingsDetailAr = 'وفر حوالي 35% بحماية المطبخ من الانسدادات المفاجئة وتوقف العمل';
      greaseRateEn = '~160 - 240 Liters FOG accumulated per week';
      greaseRateAr = '~160 إلى 240 لتر دهون وشحوم كل أسبوع';
    } else if (planWorkType === 'cafe_bakery' && planTrapCapacity <= 100) {
      planId = 'cafe_eco';
      planNameEn = 'Cafe & Bakery Eco-Hygiene Plan';
      planNameAr = 'باقة الكافيهات والمخابز الخفيفة (Eco-Hygiene)';
      freqEn = 'Monthly Scheduled Clean & Inspection';
      freqAr = 'شهرياً (تنظيف شامل ومعاينة دورية)';
      savingsPercent = 'Save ~20%';
      savingsDetailEn = 'Save ~20% with scheduled maintenance vs emergency callouts';
      savingsDetailAr = 'وفر 20% مع الجدولة المسبقة مقارنة بالطلب الفردي';
      greaseRateEn = '~25 - 45 Liters FOG accumulated per month';
      greaseRateAr = '~25 إلى 45 لتر دهون خفيفة شهرياً';
    }

    const perksEn = [
      'Al Ain Municipality Approved QR Certificate issued instantly',
      'Full wall scraping & heavy-duty vacuum tanker suction',
      'Official environmental waste manifest documentation',
      planPriorityBio ? 'Biological enzyme dosing for continuous odor control' : 'Standard sanitization & odor neutralizing wash',
      planPriorityEmergency ? 'Free 24/7 priority emergency overflow dispatch response' : 'Priority hotline access'
    ];

    const perksAr = [
      'إصدار فوري لشهادة الامتثال البيئي مع رمز QR المعتمد لبلدية العين',
      'شفط كامل بالصهريج وكشط الجدران بالضغط العالي',
      'سند نقل وتفريغ المخلفات البيئية الرسمي',
      planPriorityBio ? 'تزويد بكتيريا حيوية هاضمة للدهون والروائح مجاناً' : 'غسيل وتعقيم لإزالة الروائح الكريهة',
      planPriorityEmergency ? 'أولوية التدخل السريع لطوارئ الطفح مجاناً على مدار 24/7' : 'خط ساخن مخصص للبلاغات'
    ];

    return {
      planId,
      planNameEn,
      planNameAr,
      freqEn,
      freqAr,
      savingsPercent,
      savingsDetailEn,
      savingsDetailAr,
      riskLevelEn,
      riskLevelAr,
      greaseRateEn,
      greaseRateAr,
      perksEn,
      perksAr
    };
  }, [planWorkType, planTrapCapacity, planTrapCount, planDailyMeals, planOperatingHours, planPriorityAudit, planPriorityBio, planPriorityEmergency]);

  // Pre-fill request form from recommended plan
  const handleApplyCalculatedPlan = () => {
    setReqTrapCapacity(`${planTrapCapacity} L (${planTrapCount} Trap${planTrapCount > 1 ? 's' : ''})`);
    setReqServiceType('Periodic Maintenance Contract');
    setReqNotes(
      isAr 
        ? `باقة محسوبة موصى بها: ${planRecommendation.planNameAr} • التكرار الموصى به: ${planRecommendation.freqAr} • السعة: ${planTrapCount} مصائد (${planTrapCapacity} لتر)`
        : `Recommended Plan Request: ${planRecommendation.planNameEn} • Recommended Frequency: ${planRecommendation.freqEn} • Capacity: ${planTrapCount} Traps (${planTrapCapacity}L each)`
    );
    setHomeToolTab('request_service');
    document.getElementById('home-service-hub')?.scrollIntoView({ behavior: 'smooth' });
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedReqNumber(true);
    setTimeout(() => setCopiedReqNumber(false), 2500);
  };

  const faqs = [
    {
      qEn: 'How often does Al Ain Municipality mandate grease trap cleaning?',
      qAr: 'ما هي مواعيد تنظيف صائدات الدهون المعتمدة من بلدية العين؟',
      aEn: 'According to UAE municipal health codes, commercial kitchens must clean grease traps every 14 days or whenever fat accumulation exceeds 25% of liquid capacity.',
      aAr: 'وفقاً للشروط الصحية للبلدية، يجب تنظيف صائد الدهون كل 14 يوماً أو عندما تتجاوز نسبة الدهون المترسبة 25% من سعة الخزان.'
    },
    {
      qEn: 'How fast are compliance certificates issued after suction?',
      qAr: 'ما هي السرعة التي يتم بها إصدار شهادة الامتثال بعد الشفط؟',
      aEn: 'Instantly! As soon as the technician completes the service and records photo proof, the digital certificate with QR verification is available in your Client Portal.',
      aAr: 'فوراً! بمجرد إتمام الفني للعملية وتوثيق الصور، يتم رفع شهادة الامتثال مع رمز QR في بوابة العميل الإلكترونية مباشرة.'
    },
    {
      qEn: 'What happens if a municipal inspector visits our restaurant?',
      qAr: 'ماذا نفعل إذا زارنا مفتش البلدية في المطعم بشكل مفاجئ؟',
      aEn: 'Simply open the Wingi Client Portal on your phone or tablet, show your active QR certificate or download the PDF directly for the inspector.',
      aAr: 'ببساطة قم بفتح بوابة عملاء وينجي على هاتفك وإبراز رمز QR المعتمد أو تنزيل ملف PDF الخاص بالشهادة لمفتش البلدية.'
    },
    {
      qEn: 'How long are digital inspection records and certificates stored in the portal?',
      qAr: 'ما هي مدة حفظ سجلات المعاينة والشهادات الرقمية في البوابة؟',
      aEn: 'All service photo proofs, suction certificates, and tax invoices are permanently archived and accessible 24/7 for municipal inspection audits.',
      aAr: 'تُحفظ جميع صور المعاينة وشهادات الشفط والفواتير بشكل دائم وتكون متاحة على مدار الساعة للتفتيش الميداني والسجلات التاريخية.'
    }
  ];

  return (
    <div
      className={`min-h-screen ${
        theme === 'dark' ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900'
      } font-sans selection:bg-indigo-500 selection:text-white transition-colors duration-300 relative overflow-x-hidden`}
      dir={isRtl ? 'rtl' : 'ltr'}
    >
      {/* Top Background Glow Elements */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full max-w-7xl h-[550px] bg-gradient-to-b from-indigo-500/10 via-purple-500/5 to-transparent blur-3xl pointer-events-none -z-10" />

      {/* Main Top Header Navbar */}
      <header className="border-b border-slate-200/80 dark:border-slate-800/80 bg-white/80 dark:bg-slate-950/80 backdrop-blur-md sticky top-0 z-40 transition-colors">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-3.5 flex items-center justify-between gap-4">
          {/* Logo & Platform Name */}
          <div ref={headerLogoRef} className="flex items-center gap-3">
            <div className="p-1 bg-slate-950 dark:bg-indigo-950 rounded-2xl shadow-md border border-slate-800">
              <WingiLogo size="md" showTagline={false} isLink={false} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-black text-lg sm:text-xl tracking-tight text-slate-950 dark:text-white">
                  {isAr ? 'وينجي كونكت' : 'Wingi Connect'}
                </span>
                <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping"></span>
                  {isAr ? 'شبكة وينجي نشطة' : 'UAE Fleet Active'}
                </span>
              </div>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold tracking-wide hidden xs:block">
                {isAr ? 'شركة وينجي للخدمات البيئية وصيانة صائدات الدهون' : 'Wingi Environmental Services & Grease Trap Ops'}
              </p>
            </div>
          </div>

          {/* Quick Controls & Nav */}
          <div className="flex items-center gap-2.5">
            {/* Language Switcher */}
            <div data-tour="guest-language-toggle" className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
              <button
                type="button"
                onClick={() => setLanguage('en')}
                className={`px-2.5 py-1 text-[10px] font-black uppercase tracking-wider rounded-lg transition cursor-pointer ${
                  language === 'en'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLanguage('ar')}
                className={`px-2.5 py-1 text-[10px] font-black uppercase tracking-wider rounded-lg transition cursor-pointer ${
                  language === 'ar'
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                عربي
              </button>
            </div>

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              className="p-2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl transition cursor-pointer"
              title={isAr ? 'تغيير السمة' : 'Toggle Theme'}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-700" />}
            </button>

            {/* Sign in as Guest Button (Header Shortcut) */}
            <button
              type="button"
              onClick={() => {
                setHomeToolTab('guest_explore');
                document.getElementById('home-service-hub')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-black text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/60 hover:bg-purple-100 dark:hover:bg-purple-900/60 border border-purple-200 dark:border-purple-800 rounded-xl transition cursor-pointer shadow-xs"
              title={isAr ? 'دخول فوري كضيف لاستكشاف الخدمات والأسعار' : 'Instant Guest Access • Explore Services & Prices'}
            >
              <Compass className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 animate-spin" style={{ animationDuration: '8s' }} />
              <span>{isAr ? 'دخول كضيف' : 'Guest Sign In'}</span>
            </button>

            {/* View Official Service Menu & Brochure Button */}
            <button
              type="button"
              onClick={() => setShowServiceBrochureModal(true)}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-extrabold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800 rounded-xl transition cursor-pointer shadow-xs"
              title={isAr ? 'عرض قائمة وكتيب الخدمات المعتمدة' : 'View Official Service Menu & Brochure'}
            >
              <BookOpen className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>{isAr ? 'كتيب الخدمات' : 'Service Menu'}</span>
            </button>

            {/* Quick Staff Button */}
            <button
              type="button"
              onClick={onSelectEmployeePortal}
              className="hidden md:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl transition cursor-pointer"
            >
              <Wrench className="w-3.5 h-3.5 text-indigo-500" />
              <span>{isAr ? 'دخول الموظفين' : 'Staff Access'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Hero Container */}
      <main className="max-w-7xl mx-auto px-4 sm:px-8 py-8 sm:py-14 space-y-12 sm:space-y-16">
        {/* Top Hero Section */}
        <section className="text-center space-y-6 max-w-4xl mx-auto pt-2 sm:pt-6">
          <div ref={heroBadgeRef} className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-bold bg-indigo-500/10 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20 shadow-xs">
            <Sparkles className="w-4 h-4 text-indigo-500 animate-spin" style={{ animationDuration: '4s' }} />
            <span>{isAr ? 'المنصة الرسمية لإدارة عمليات الشفط والشهادات البيئية' : 'Official Portal • Wingi Environmental Operations'}</span>
          </div>

          <h1 ref={heroTitleRef} className="text-3xl sm:text-5xl md:text-6xl font-black tracking-tight text-slate-900 dark:text-white leading-[1.15]">
            {isAr ? (
              <>
                منصة <span className="bg-gradient-to-r from-indigo-600 via-cyan-500 to-emerald-500 bg-clip-text text-transparent">وينجي كونكت</span> لإدارة المطاعم والعمليات
              </>
            ) : (
              <>
                Grease Trap Compliance & <span className="bg-gradient-to-r from-indigo-600 via-cyan-500 to-emerald-500 bg-clip-text text-transparent">Fleet Operations</span>
              </>
            )}
          </h1>

          <p ref={heroSubtitleRef} className="text-sm sm:text-lg text-slate-600 dark:text-slate-300 max-w-2xl mx-auto leading-relaxed font-medium">
            {isAr
              ? 'البوابة الموحدة الرسمية لعملاء شركة وينجي والفرق الميدانية للتحقق من شهادات البلدية، تتبع مواعيد الشفط، وطلب خدمات صيانة مصائد الدهون الجديدة بسهولة تامة.'
              : 'The unified digital hub for restaurant managers, municipal compliance officers, and field operations. Submit service requests, track dispatches live, or sign in as a guest.'}
          </p>

          {/* 3 Quick Access Portal Selectors (Client, Guest, Staff) */}
          <div ref={heroCardsRef} className="pt-6 text-left max-w-3xl mx-auto space-y-3 sm:space-y-3.5">
            {/* 1. Client Portal Sign In Card */}
            <div 
              data-tour="guest-client-portal"
              className="flex items-center justify-between bg-gradient-to-r from-emerald-500/10 via-teal-500/10 to-emerald-500/10 dark:from-emerald-950/40 dark:to-teal-950/40 border-2 border-emerald-500/40 hover:border-emerald-600 rounded-2xl px-5 py-4 transition cursor-pointer group shadow-lg active:scale-[0.99]" 
              onClick={onSelectClientPortal}
            >
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-bold shadow-md shrink-0">
                  <Building2 className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white uppercase tracking-tight flex items-center gap-2">
                    <span>{isAr ? 'بوابة العملاء والمطاعم المسجلة (تسجيل الدخول)' : 'Registered Client Portal Sign In'}</span>
                    <span className="text-[9px] bg-emerald-600 text-white font-extrabold px-2 py-0.5 rounded-full">Secure</span>
                  </h4>
                  <p className="text-[10px] sm:text-xs text-slate-600 dark:text-slate-300 font-medium mt-0.5">
                    {isAr ? 'سجلات الامتثال والفواتير وشهادات بلدية العين المعتمدة' : 'View compliance logs, invoices & official municipal certificates'}
                  </p>
                </div>
              </div>
              <span className="text-xs font-black text-emerald-600 dark:text-emerald-400 group-hover:translate-x-1 rtl:group-hover:-translate-x-1 transition flex items-center gap-1 shrink-0">
                <span className="hidden xs:inline">{isAr ? 'دخول العملاء' : 'Client Login'}</span>
                <ArrowRight className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
              </span>
            </div>

            {/* 2. Sign In as a Guest Card (Brand New Feature for Prospective Clients) */}
            <div 
              data-tour="guest-explore-card"
              className="flex items-center justify-between bg-gradient-to-r from-purple-500/10 via-indigo-500/10 to-purple-500/10 dark:from-purple-950/40 dark:to-indigo-950/40 border-2 border-purple-500/40 hover:border-purple-600 rounded-2xl px-5 py-4 transition cursor-pointer group shadow-lg active:scale-[0.99]"
              onClick={() => {
                setHomeToolTab('guest_explore');
                document.getElementById('home-service-hub')?.scrollIntoView({ behavior: 'smooth' });
              }}
            >
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-purple-600 to-indigo-600 text-white flex items-center justify-center font-bold shadow-md shrink-0">
                  <Compass className="w-5 h-5 text-amber-300 animate-pulse" />
                </div>
                <div>
                  <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white uppercase tracking-tight flex items-center gap-2">
                    <span>{isAr ? 'الدخول كضيف • استكشاف الخدمات والأسعار' : 'Sign In as a Guest • Explore Services & Prices'}</span>
                    <span className="text-[9px] bg-purple-600 text-white font-extrabold px-2 py-0.5 rounded-full">New Clients</span>
                  </h4>
                  <p className="text-[10px] sm:text-xs text-slate-600 dark:text-slate-300 font-medium mt-0.5">
                    {isAr ? 'استكشف باقات الأسعار، حاسبة التكلفة، نماذج شهادات البلدية وتجربة المنصة الحية' : 'Explore price tiers, interactive cost calculator, sample certificates & demo'}
                  </p>
                </div>
              </div>
              <span className="text-xs font-black text-purple-600 dark:text-purple-400 group-hover:translate-x-1 rtl:group-hover:-translate-x-1 transition flex items-center gap-1 shrink-0">
                <span className="hidden xs:inline">{isAr ? 'استكشف كضيف' : 'Guest Access'}</span>
                <ArrowRight className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
              </span>
            </div>

            {/* 3. Staff & Operations Portal Card */}
            <div 
              data-tour="guest-employee-portal"
              className="flex items-center justify-between bg-slate-100 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 hover:border-cyan-500 rounded-2xl px-5 py-3.5 transition cursor-pointer group active:scale-[0.99]" 
              onClick={onSelectEmployeePortal}
            >
              <div className="flex items-center gap-3.5">
                <div className="w-9 h-9 rounded-xl bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 flex items-center justify-center font-bold shrink-0">
                  <Users className="w-4.5 h-4.5" />
                </div>
                <div>
                  <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white uppercase tracking-tight">
                    {isAr ? 'بوابة الموظفين والفنيين (تسجيل الدخول)' : 'Staff & Operations Portal (Internal)'}
                  </h4>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">
                    {isAr ? 'للفنيين والمشرفين والمحاسبين وإدارة الأسطول والميدان' : 'For field technicians, supervisors, dispatchers, and accounting'}
                  </p>
                </div>
              </div>
              <span className="text-xs font-black text-cyan-600 dark:text-cyan-400 group-hover:translate-x-1 rtl:group-hover:-translate-x-1 transition flex items-center gap-1 shrink-0">
                <span className="hidden xs:inline">{isAr ? 'دخول الموظفين' : 'Staff Portal'}</span>
                <ArrowRight className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
              </span>
            </div>
          </div>
        </section>

        {/* =========================================================================
            REPLACED SECTION: Commercial Client Services & Guest Hub
            Features:
            1. New Client Service Request Form (Generates unique Request Number)
            2. Request Status Tracker (Check status anytime with Request Number)
            3. Sign In as a Guest (Explore transparent services, price matrix, calculator)
           ========================================================================= */}
        <section 
          id="home-service-hub" 
          className="bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white rounded-3xl p-5 sm:p-8 md:p-10 shadow-2xl relative overflow-hidden border border-indigo-900/50 scroll-mt-20"
        >
          {/* Subtle Ambient Backing */}
          <div className="absolute top-0 right-0 w-96 h-96 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute bottom-0 left-0 w-96 h-96 bg-purple-500/10 rounded-full blur-3xl pointer-events-none" />

          <div className="max-w-4xl mx-auto space-y-6 sm:space-y-8 relative z-10">
            {/* Section Main Header */}
            <div className="text-center space-y-2">
              <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-[10px] sm:text-xs font-black uppercase tracking-wider bg-indigo-500/20 text-indigo-300 border border-indigo-500/40">
                <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                <span>{isAr ? 'مركز الخدمات السريعة وبوابة الضيوف' : 'New Client Request Hub & Guest Center'}</span>
              </div>
              <h2 className="text-2xl sm:text-3xl md:text-4xl font-black tracking-tight text-white">
                {isAr ? 'طلب خدمة جديدة • متابعة الطلب • استكشاف الأسعار كضيف' : 'Request Service • Track Status • Explore as Guest'}
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 font-medium max-w-2xl mx-auto">
                {isAr
                  ? 'خدمة متكاملة للمطاعم والمنشآت الجديدة في العين وأبوظبي لطلب الشفط الفوري، متابعة حالة الطلب برقم التتبع، أو استكشاف الخدمات وقوائم الأسعار.'
                  : 'Fast onboarding for UAE food establishments. Submit maintenance requests, monitor dispatch status with your request ID, or explore all services & pricing.'}
              </p>
            </div>

            {/* Hub Feature Navigation Tabs */}
            <div className="flex flex-wrap items-center justify-center gap-2 p-1.5 bg-slate-950/80 border border-slate-800 rounded-2xl max-w-2xl mx-auto shadow-inner">
              {/* Tab 1: Request a Service */}
              <button
                type="button"
                data-tour="guest-tab-request"
                onClick={() => setHomeToolTab('request_service')}
                className={`flex-1 min-w-[150px] py-2.5 px-3 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center gap-2 ${
                  homeToolTab === 'request_service'
                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                    : 'text-slate-400 hover:text-white hover:bg-slate-900/60'
                }`}
              >
                <PlusCircle className="w-4 h-4 text-amber-300" />
                <span>{isAr ? 'طلب خدمة جديدة' : 'Request Service'}</span>
              </button>

              {/* Tab 2: Track Service Request */}
              <button
                type="button"
                data-tour="guest-tab-track"
                onClick={() => setHomeToolTab('track_request')}
                className={`flex-1 min-w-[150px] py-2.5 px-3 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center gap-2 ${
                  homeToolTab === 'track_request'
                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                    : 'text-slate-400 hover:text-white hover:bg-slate-900/60'
                }`}
              >
                <Search className="w-4 h-4 text-cyan-300" />
                <span>{isAr ? 'متابعة حالة الطلب' : 'Track Request'}</span>
              </button>

              {/* Tab 3: Sign in as Guest & Explore */}
              <button
                type="button"
                data-tour="guest-tab-explore"
                onClick={() => setHomeToolTab('guest_explore')}
                className={`flex-1 min-w-[150px] py-2.5 px-3 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center gap-2 ${
                  homeToolTab === 'guest_explore'
                    ? 'bg-gradient-to-r from-purple-600 to-indigo-600 text-white shadow-md shadow-purple-600/30'
                    : 'text-slate-400 hover:text-white hover:bg-slate-900/60'
                }`}
              >
                <Compass className="w-4 h-4 text-amber-300 animate-pulse" />
                <span>{isAr ? 'استكشاف كضيف (الأسعار)' : 'Guest Explorer'}</span>
              </button>
            </div>

            {/* TAB 1 CONTENT: New Client Service Request Form */}
            {homeToolTab === 'request_service' && (
              <div className="bg-slate-950/90 border border-slate-800 rounded-2xl p-5 sm:p-7 space-y-6 shadow-xl animate-fade-in">
                {submittedReqNumber ? (
                  /* Celebration Confirmation Card with Request Number */
                  <div className="text-center py-6 px-4 space-y-5 animate-scale-up">
                    <div className="w-16 h-16 mx-auto rounded-3xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center shadow-lg shadow-emerald-900/30 animate-bounce">
                      <CheckCircle2 className="w-9 h-9" />
                    </div>

                    <div className="space-y-1.5 max-w-lg mx-auto">
                      <h3 className="text-xl sm:text-2xl font-black text-white">
                        {isAr ? 'تم استلام طلب الخدمة بنجاح!' : 'Service Request Submitted Successfully!'}
                      </h3>
                      <p className="text-xs text-slate-300 leading-relaxed font-medium">
                        {isAr
                          ? 'تم تسجيل طلب منشأتكم وتوجيهه إلى غرفة عمليات وينجي. احتفظ برقم الطلب لمتابعة حالة الزيارة والفريق الميداني.'
                          : 'Your request has been registered and dispatched to Wingi Operations. Save your tracking ID to monitor live status.'}
                      </p>
                    </div>

                    {/* Copyable Request Number Display Box */}
                    <div className="p-4 bg-slate-900 border-2 border-dashed border-amber-500/60 rounded-2xl max-w-md mx-auto space-y-2">
                      <span className="text-[10px] font-mono font-black uppercase tracking-widest text-amber-400">
                        {isAr ? 'رقم متابعة الطلب الخاص بك' : 'YOUR SERVICE TRACKING NUMBER'}
                      </span>
                      <div className="flex items-center justify-center gap-3">
                        <span className="text-2xl sm:text-3xl font-mono font-black text-white tracking-widest">
                          {submittedReqNumber}
                        </span>
                        <button
                          type="button"
                          onClick={() => copyToClipboard(submittedReqNumber)}
                          className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition cursor-pointer flex items-center gap-1 shadow-xs"
                          title={isAr ? 'نسخ رقم الطلب' : 'Copy Tracking ID'}
                        >
                          {copiedReqNumber ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                          <span className="text-[10px] font-bold">{copiedReqNumber ? (isAr ? 'تم النسخ!' : 'Copied!') : (isAr ? 'نسخ' : 'Copy')}</span>
                        </button>
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => {
                          setTrackReqNumberInput(submittedReqNumber);
                          setHomeToolTab('track_request');
                          handleSearchTrack();
                        }}
                        className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-black text-xs uppercase tracking-wider transition cursor-pointer shadow-md flex items-center gap-2"
                      >
                        <Search className="w-4 h-4" />
                        <span>{isAr ? 'متابعة حالة هذا الطلب الآن' : 'Track This Request Now'}</span>
                      </button>

                      <a
                        href={`https://wa.me/971543056752?text=${encodeURIComponent(
                          `Hello Wingi Operations, I have just submitted service request (${submittedReqNumber}) for ${reqEstName}. Please confirm dispatch ETA.`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs uppercase tracking-wider transition no-underline shadow-md flex items-center gap-2"
                      >
                        <MessageSquare className="w-4 h-4" />
                        <span>{isAr ? 'إرسال لواتساب العمليات' : 'WhatsApp Operations'}</span>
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
                        className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white font-bold text-xs transition cursor-pointer"
                      >
                        {isAr ? 'تقديم طلب جديد آخر' : 'Submit Another Request'}
                      </button>
                    </div>
                  </div>
                ) : (
                  /* Input Form */
                  <form onSubmit={handleSubmitNewClientRequest} className="space-y-4">
                    <div className="border-b border-slate-800 pb-3 flex items-center justify-between">
                      <div>
                        <h3 className="text-sm sm:text-base font-black text-white flex items-center gap-2">
                          <PlusCircle className="w-4 h-4 text-indigo-400" />
                          <span>{isAr ? 'تقديم طلب خدمة جديدة لمصيدة الدهون' : 'Commercial Service Request Form'}</span>
                        </h3>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          {isAr ? 'أدخل تفاصيل المنشأة وسيتم تزويدك برقم تتبع فوري لمتابعة تحرك الصهريج' : 'Fill in your establishment details to get an instant tracking ID'}
                        </p>
                      </div>
                      <span className="text-[9px] font-mono uppercase px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                        {isAr ? 'استجابة سريعة' : 'Fast SLA'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {/* Restaurant / Establishment Name */}
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1">
                          <span>{isAr ? 'اسم المطعم أو المنشأة' : 'Restaurant / Facility Name'}</span>
                          <span className="text-rose-400">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={reqEstName}
                          onChange={(e) => setReqEstName(e.target.value)}
                          placeholder={isAr ? 'مثال: مطعم بيت المندي، كافيه الأندلس...' : 'e.g. Al Safa Gourmet Restaurant'}
                          className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 focus:border-indigo-500 rounded-xl text-xs font-semibold text-white placeholder-slate-500 outline-none transition"
                        />
                      </div>

                      {/* Contact Person Name */}
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1">
                          <span>{isAr ? 'اسم مسؤول الموقع / التواصل' : 'Contact Person'}</span>
                        </label>
                        <input
                          type="text"
                          value={reqContactPerson}
                          onChange={(e) => setReqContactPerson(e.target.value)}
                          placeholder={isAr ? 'مثال: الشيف أحمد / مدير الفرع' : 'e.g. Ahmed Al-Mansoor (Branch Manager)'}
                          className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 focus:border-indigo-500 rounded-xl text-xs font-semibold text-white placeholder-slate-500 outline-none transition"
                        />
                      </div>

                      {/* Phone Number / WhatsApp */}
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1">
                          <Phone className="w-3 h-3 text-emerald-400" />
                          <span>{isAr ? 'رقم الهاتف / الواتساب للتواصل' : 'Mobile Phone (WhatsApp)'}</span>
                          <span className="text-rose-400">*</span>
                        </label>
                        <input
                          type="tel"
                          required
                          value={reqPhone}
                          onChange={(e) => setReqPhone(e.target.value)}
                          placeholder={isAr ? 'مثال: 0501234567 أو 054...' : 'e.g. +971 50 123 4567'}
                          className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 focus:border-emerald-500 rounded-xl text-xs font-mono font-semibold text-white placeholder-slate-500 outline-none transition"
                        />
                      </div>

                      {/* Branch / City Location */}
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-rose-400" />
                          <span>{isAr ? 'المنطقة أو الحي' : 'Branch / Location'}</span>
                        </label>
                        <input
                          type="text"
                          value={reqLocation}
                          onChange={(e) => setReqLocation(e.target.value)}
                          placeholder={isAr ? 'مثال: العين - المنطقة الصناعية / شارع خليفة' : 'e.g. Al Ain Industrial, Hili, Abu Dhabi'}
                          className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 focus:border-indigo-500 rounded-xl text-xs font-semibold text-white placeholder-slate-500 outline-none transition"
                        />
                      </div>

                      {/* Service Type Selection */}
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1">
                          <Wrench className="w-3 h-3 text-indigo-400" />
                          <span>{isAr ? 'نوع الخدمة المطلوبة' : 'Service Type Required'}</span>
                        </label>
                        <select
                          value={reqServiceType}
                          onChange={(e) => setReqServiceType(e.target.value)}
                          className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 focus:border-indigo-500 rounded-xl text-xs font-bold text-white outline-none transition cursor-pointer"
                        >
                          <option value="Grease Trap Suction & Deep Cleaning">{isAr ? '🛢️ شفط وتنظيف شامل لمصيدة الدهون' : '🛢️ Grease Trap Suction & Deep Cleaning'}</option>
                          <option value="Grease Traps Cleaning Only">{isAr ? '🧼 تنظيف مصايد الدهون فقط' : '🧼 Grease Traps Cleaning Only'}</option>
                          <option value="Grease Trap Cleaning & Inside Drainage Maintenance">{isAr ? '🔧 تنظيف مصايد الدهون وصيانة الصرف الداخلي' : '🔧 Grease Trap Cleaning & Inside Drainage Maintenance'}</option>
                          <option value="Sewage Unblockage / Maintenance">{isAr ? '🚿 تسليك وصيانة الصرف الصحي الرئيسي' : '🚿 Sewage Unblockage / Maintenance'}</option>
                          <option value="Drainage Maintenance">{isAr ? '💧 صيانة شبكات الصرف' : '💧 Drainage Maintenance'}</option>
                          <option value="Pest Control">{isAr ? '🛡️ مكافحة الآفات والحشرات' : '🛡️ Pest Control'}</option>
                          <option value="Hood Cleaning / Exhaust Cleaning">{isAr ? '🔥 تنظيف المداخن والشفاطات' : '🔥 Hood Cleaning / Exhaust Cleaning'}</option>
                          <option value="24/7 Emergency Overflow Suction">{isAr ? '🚨 طوارئ طفح وانسداد فوري 24/7' : '🚨 24/7 Emergency Overflow Suction'}</option>
                          <option value="Biological Bacteria Dosing & Odor Treatment">{isAr ? '🦠 معالجة بيولوجية للبكتيريا والروائح' : '🦠 Biological Bacteria Dosing & Odor Control'}</option>
                          <option value="Municipality Compliance Audit & Certificate">{isAr ? '📜 إصدار شهادة الامتثال لبلدية العين' : '📜 Municipality Compliance Audit & Certificate'}</option>
                          <option value="Periodic Maintenance Contract">{isAr ? '📋 عقد صيانة دوري معتمد (سنوي / نصف سنوي)' : '📋 Periodic Maintenance Contract (Plan Setup)'}</option>
                          <option value="Grease Trap Replacement & Installation">{isAr ? '🔧 توريد وتركيب مصيدة دهون جديدة' : '🔧 Grease Trap Replacement & Installation'}</option>
                          {![
                            'Grease Trap Suction & Deep Cleaning',
                            'Grease Traps Cleaning Only',
                            'Grease Trap Cleaning & Inside Drainage Maintenance',
                            'Sewage Unblockage / Maintenance',
                            'Drainage Maintenance',
                            'Pest Control',
                            'Hood Cleaning / Exhaust Cleaning',
                            '24/7 Emergency Overflow Suction',
                            'Biological Bacteria Dosing & Odor Treatment',
                            'Municipality Compliance Audit & Certificate',
                            'Periodic Maintenance Contract',
                            'Grease Trap Replacement & Installation'
                          ].includes(reqServiceType) && (
                            <option value={reqServiceType}>{reqServiceType}</option>
                          )}
                        </select>
                      </div>

                      {/* Trap Capacity */}
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1">
                          <Droplets className="w-3 h-3 text-cyan-400" />
                          <span>{isAr ? 'سعة المصيدة التقريبية' : 'Estimated Trap Capacity'}</span>
                        </label>
                        <select
                          value={reqTrapCapacity}
                          onChange={(e) => setReqTrapCapacity(e.target.value)}
                          className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 focus:border-indigo-500 rounded-xl text-xs font-bold text-white outline-none transition cursor-pointer"
                        >
                          <option value="Small Under-Sink (50 - 100 L)">{isAr ? 'صغيرة أسفل الحوض (50 - 100 لتر)' : 'Small Under-Sink (50 - 100 L)'}</option>
                          <option value="Medium Commercial (150 - 500 L)">{isAr ? 'متوسطة تجارية للمطاعم (150 - 500 لتر)' : 'Medium Commercial (150 - 500 L)'}</option>
                          <option value="Large Commercial (600 - 1500 L)">{isAr ? 'كبيرة للمطابخ المركزية (600 - 1500 لتر)' : 'Large Commercial (600 - 1500 L)'}</option>
                          <option value="Industrial Super-Trap (2000L+)">{isAr ? 'خزان ضخم صناعي (2000 لتر فما فوق)' : 'Industrial Super-Trap (2000L+)'}</option>
                          <option value="Multiple Traps">{isAr ? 'أكثر من مصيدة في الموقع' : 'Multiple Traps at Location'}</option>
                          <option value="Not Sure / Free On-Site Inspection">{isAr ? 'غير متأكد • أطلب معاينة مجانية من المهندس' : 'Not Sure • Request Free Site Survey'}</option>
                        </select>
                      </div>

                      {/* Preferred Date */}
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-amber-400" />
                          <span>{isAr ? 'التاريخ المفضل للزيارة' : 'Preferred Visit Date'}</span>
                        </label>
                        <input
                          type="date"
                          value={reqPreferredDate}
                          onChange={(e) => setReqPreferredDate(e.target.value)}
                          className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 focus:border-indigo-500 rounded-xl text-xs font-semibold text-white outline-none transition cursor-pointer"
                        />
                      </div>

                      {/* Preferred Time Window */}
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1">
                          <Clock className="w-3 h-3 text-indigo-400" />
                          <span>{isAr ? 'الفترة الزمنية المفضلة' : 'Preferred Time Slot'}</span>
                        </label>
                        <select
                          value={reqPreferredTime}
                          onChange={(e) => setReqPreferredTime(e.target.value)}
                          className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 focus:border-indigo-500 rounded-xl text-xs font-bold text-white outline-none transition cursor-pointer"
                        >
                          <option value="Morning (08:00 - 12:00)">{isAr ? 'صباحاً (08:00 - 12:00) قبل ضغط المطبخ' : 'Morning (08:00 - 12:00) Pre-Service'}</option>
                          <option value="Afternoon (12:00 - 16:00)">{isAr ? 'ظهراً (12:00 - 16:00)' : 'Afternoon (12:00 - 16:00)'}</option>
                          <option value="Evening (16:00 - 20:00)">{isAr ? 'مساءً (16:00 - 20:00)' : 'Evening (16:00 - 20:00)'}</option>
                          <option value="Night / Closing (After 23:00)">{isAr ? 'ليلاً بعد إغلاق المطعم (بعد 23:00)' : 'Night / After Closing (Post 23:00)'}</option>
                          <option value="Emergency Immediate (ASAP)">{isAr ? 'طوارئ فوري خلال ساعة (ASAP)' : 'Emergency Immediate (ASAP)'}</option>
                        </select>
                      </div>
                    </div>

                    {/* Specific Notes */}
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                        {isAr ? 'ملاحظات إضافية (موقع المصيدة، سهولة دخول الصهريج، إلخ)' : 'Special Instructions (Basement access, key contacts, trap location)'}
                      </label>
                      <input
                        type="text"
                        value={reqNotes}
                        onChange={(e) => setReqNotes(e.target.value)}
                        placeholder={isAr ? 'مثال: المصيدة في المطبخ الخلفي، التواصل مع الشيف عند الوصول' : 'e.g. Trap located in rear alley, please call before dispatch'}
                        className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 focus:border-indigo-500 rounded-xl text-xs font-medium text-white placeholder-slate-500 outline-none transition"
                      />
                    </div>

                    {/* Submit Bar */}
                    <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-[10.5px] text-slate-400">
                        <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>{isAr ? 'يتضمن تقرير ومعاينة معتمدة لبلدية العين' : 'Includes official municipality-approved compliance report'}</span>
                      </div>

                      <button
                        type="submit"
                        disabled={isSubmittingServiceReq}
                        className="w-full sm:w-auto px-6 py-3 rounded-2xl bg-gradient-to-r from-amber-500 via-rose-600 to-indigo-600 hover:from-amber-400 hover:to-indigo-500 text-white font-black text-xs uppercase tracking-wider transition cursor-pointer shadow-lg shadow-indigo-600/30 flex items-center justify-center gap-2 disabled:opacity-50"
                      >
                        {isSubmittingServiceReq ? (
                          <>
                            <Clock className="w-4 h-4 animate-spin" />
                            <span>{isAr ? 'جاري تسجيل الطلب وإصدار الرقم...' : 'Submitting & Issuing ID...'}</span>
                          </>
                        ) : (
                          <>
                            <Send className="w-4 h-4 text-amber-200" />
                            <span>{isAr ? 'إرسال الطلب وإصدار رقم المتابعة' : 'Submit & Generate Request Number'}</span>
                          </>
                        )}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {/* TAB 2 CONTENT: Request Status Tracker */}
            {homeToolTab === 'track_request' && (
              <div className="bg-slate-950/90 border border-slate-800 rounded-2xl p-5 sm:p-7 space-y-6 shadow-xl animate-fade-in">
                <div className="border-b border-slate-800 pb-3">
                  <h3 className="text-sm sm:text-base font-black text-white flex items-center gap-2">
                    <Search className="w-4 h-4 text-cyan-400" />
                    <span>{isAr ? 'نظام الاستعلام ومتابعة حالة الطلب المباشر' : 'Live Request Tracking & Inspection Status'}</span>
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {isAr
                      ? 'أدخل رقم المتابعة المعطى لك عند تقديم الطلب (مثال: WN-2026-8319) أو رقم هاتفك لمعرفة حالة التحرك'
                      : 'Enter the Request Number given to you upon submission (e.g. WN-2026-8319) or your mobile number'}
                  </p>
                </div>

                {/* Tracker Search Bar */}
                <form onSubmit={handleSearchTrack} className="flex flex-col sm:flex-row gap-2.5">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 rtl:right-3.5 rtl:left-auto top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={trackReqNumberInput}
                      onChange={(e) => setTrackReqNumberInput(e.target.value)}
                      placeholder={isAr ? 'أدخل رقم الطلب (مثال: WN-2026-8319) أو رقم الهاتف...' : 'Enter Request Number (e.g. WN-2026-8319) or Phone...'}
                      className="w-full pl-10 rtl:pr-10 pr-4 py-3 bg-slate-900 border border-slate-700 focus:border-cyan-500 rounded-xl text-xs font-mono font-bold text-white placeholder-slate-500 outline-none transition"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isTrackingLoading || !trackReqNumberInput.trim()}
                    className="px-6 py-3 bg-cyan-600 hover:bg-cyan-500 text-white font-black text-xs uppercase tracking-wider rounded-xl transition cursor-pointer flex items-center justify-center gap-2 shadow-md disabled:opacity-50 shrink-0"
                  >
                    {isTrackingLoading ? (
                      <>
                        <Clock className="w-4 h-4 animate-spin" />
                        <span>{isAr ? 'جاري البحث...' : 'Searching...'}</span>
                      </>
                    ) : (
                      <>
                        <Search className="w-4 h-4 text-cyan-200" />
                        <span>{isAr ? 'استعلام عن الحالة' : 'Track Status'}</span>
                      </>
                    )}
                  </button>
                </form>

                {/* Quick Recent Chips (if client submitted any on this browser) */}
                {recentRequestsList.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
                    <span className="text-slate-400 font-bold">{isAr ? 'طلباتك السابقة:' : 'Recent Requests:'}</span>
                    {recentRequestsList.map((r, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => {
                          setTrackReqNumberInput(r.requestNumber);
                          handleSearchTrack();
                        }}
                        className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-850 border border-slate-800 text-slate-300 hover:text-white font-mono text-[10.5px] transition cursor-pointer flex items-center gap-1.5"
                      >
                        <Tag className="w-3 h-3 text-cyan-400" />
                        <span>{r.requestNumber}</span>
                        <span className="text-slate-500 truncate max-w-[100px]">({r.clientName})</span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Search Error Message */}
                {trackSearchError && (
                  <div className="p-3.5 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs text-rose-300 font-bold flex items-center gap-2.5 animate-fade-in">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                    <span>{trackSearchError}</span>
                  </div>
                )}

                {/* Live Tracked Request Card & Responsive Execution Lifecycle */}
                {trackedRequest && (
                  <div className={`p-5 rounded-2xl space-y-5 animate-fade-in shadow-xl border-2 ${
                    trackedRequest.status === 'rejected'
                      ? 'bg-rose-950/40 border-rose-500/80 text-white'
                      : trackedRequest.status === 'booked' || trackedRequest.status === 'scheduled'
                      ? 'bg-emerald-950/40 border-emerald-500/80 text-white'
                      : 'bg-slate-900/90 border-indigo-500/40 text-white'
                  }`}>
                    {/* Header Info */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[10px] font-mono font-black uppercase tracking-wider text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-md border border-amber-500/20">
                            {trackedRequest.requestNumber || 'REQ-RECORD'}
                          </span>
                          
                          {/* Real-time Status Badge */}
                          {trackedRequest.status === 'rejected' ? (
                            <span className="inline-flex items-center gap-1 text-[9.5px] font-black uppercase px-2.5 py-0.5 rounded-full bg-rose-600 text-white shadow-xs">
                              <XCircle className="w-3.5 h-3.5" />
                              <span>{isAr ? 'تم رفض الطلب' : 'Request Rejected'}</span>
                            </span>
                          ) : trackedRequest.status === 'booked' || trackedRequest.status === 'scheduled' ? (
                            <span className="inline-flex items-center gap-1 text-[9.5px] font-black uppercase px-2.5 py-0.5 rounded-full bg-emerald-600 text-white shadow-xs">
                              <CalendarCheck className="w-3.5 h-3.5 text-amber-300" />
                              <span>{isAr ? 'تم حجز وتأكيد الموعد' : 'Booked & Scheduled'}</span>
                            </span>
                          ) : trackedRequest.status === 'en-route' || trackedRequest.status === 'in-progress' ? (
                            <span className="inline-flex items-center gap-1 text-[9.5px] font-black uppercase px-2.5 py-0.5 rounded-full bg-sky-500 text-white animate-pulse shadow-xs">
                              <Truck className="w-3.5 h-3.5 animate-bounce" />
                              <span>{isAr ? 'الصهريج في الطريق للموقع' : 'Crew En-Route'}</span>
                            </span>
                          ) : trackedRequest.status === 'completed' ? (
                            <span className="inline-flex items-center gap-1 text-[9.5px] font-black uppercase px-2.5 py-0.5 rounded-full bg-emerald-700 text-white shadow-xs">
                              <Award className="w-3.5 h-3.5" />
                              <span>{isAr ? 'الخدمة مكتملة والشهادة معتمدة' : 'Completed & Certified'}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[9.5px] font-black uppercase px-2.5 py-0.5 rounded-full bg-amber-500 text-slate-950 font-bold">
                              <Clock className="w-3.5 h-3.5" />
                              <span>{isAr ? 'قيد مراجعة وتعيين غرفة العمليات' : 'Under Dispatch Review'}</span>
                            </span>
                          )}
                        </div>
                        <h4 className="text-base font-black text-white mt-1.5">{trackedRequest.clientName}</h4>
                        <span className="text-[11px] text-slate-400 block font-medium">
                          {trackedRequest.serviceType} • {trackedRequest.location || 'Al Ain'}
                        </span>
                      </div>

                      <div className="text-left sm:text-right text-[11px] text-slate-400 font-mono">
                        <span>{isAr ? 'تاريخ التقديم:' : 'Submitted:'} </span>
                        <strong className="text-white">
                          {trackedRequest.createdAt ? new Date(trackedRequest.createdAt).toLocaleDateString() : 'Recent'}
                        </strong>
                      </div>
                    </div>

                    {/* DEDICATED REJECTED ALERT CARD */}
                    {trackedRequest.status === 'rejected' && (
                      <div className="p-4 rounded-xl bg-rose-500/15 border-2 border-rose-500/50 space-y-3 animate-fade-in">
                        <div className="flex items-center gap-2.5 text-rose-300">
                          <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0" />
                          <div>
                            <h5 className="text-xs sm:text-sm font-black text-white">
                              {isAr ? 'تنويه بخصوص عدم اعتماد هذا الطلب' : 'Service Request Rejection Notice'}
                            </h5>
                            <p className="text-[11px] text-rose-200 mt-0.5">
                              {trackedRequest.rejectionReason || (isAr
                                ? 'عذراً، تعذر قبول الطلب في الوقت الحالي لوجود تعارض في المواعيد أو لعدم استيفاء اشتراطات الموقع.'
                                : 'The requested dispatch could not be scheduled due to site access or timing constraints.')}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => handleEditAndResubmit(trackedRequest)}
                            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black text-xs transition cursor-pointer shadow-sm flex items-center gap-1.5"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>{isAr ? 'تعديل البيانات وإعادة الإرسال' : 'Edit & Re-Submit Request'}</span>
                          </button>
                          <a
                            href={`https://wa.me/971543056752?text=${encodeURIComponent(
                              `Hello Wingi Operations, my service request (${trackedRequest.requestNumber}) for ${trackedRequest.clientName} was rejected. Could you please clarify what is required?`
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition no-underline flex items-center gap-1.5 shadow-sm"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            <span>{isAr ? 'محادثة مسؤول العمليات عبر واتساب' : 'WhatsApp Support'}</span>
                          </a>
                        </div>
                      </div>
                    )}

                    {/* DEDICATED BOOKED & CONFIRMED CARD */}
                    {(trackedRequest.status === 'booked' || trackedRequest.status === 'scheduled') && (
                      <div className="p-4 rounded-xl bg-emerald-500/15 border-2 border-emerald-500/50 space-y-3 animate-fade-in">
                        <div className="flex items-center gap-2.5 text-emerald-300">
                          <CalendarCheck className="w-5 h-5 text-emerald-400 shrink-0" />
                          <div>
                            <h5 className="text-xs sm:text-sm font-black text-white">
                              {isAr ? 'تم حجز الموعد وتأكيد تحرك الفريق الفني' : 'Service Appointment Officially Booked'}
                            </h5>
                            <p className="text-[11px] text-emerald-200 mt-0.5">
                              {isAr 
                                ? `الموعد المؤكد: ${trackedRequest.preferredDate || 'بانتظار التأكيد'} • الفترة: ${trackedRequest.preferredTime || 'الصباح'}`
                                : `Confirmed Date: ${trackedRequest.preferredDate || 'Pending'} • Slot: ${trackedRequest.preferredTime || 'Morning'}`}
                            </p>
                          </div>
                        </div>

                        {/* Kitchen Preparation Checklist */}
                        <div className="p-2.5 rounded-lg bg-slate-950/60 border border-emerald-500/30 text-[11px] space-y-1">
                          <span className="font-black text-emerald-300 uppercase tracking-wider block text-[10px]">
                            {isAr ? '📋 إرشادات تجهيز موقع المطبخ قبل وصول الصهريج:' : '📋 Kitchen Prep Checklist Before Tanker Arrival:'}
                          </span>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-slate-300">
                            <span className="flex items-center gap-1">
                              <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                              <span>{isAr ? 'تأمين مسار خراطيم الشفط لمصيدة الدهون' : 'Clear tanker hose pathway to trap'}</span>
                            </span>
                            <span className="flex items-center gap-1">
                              <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                              <span>{isAr ? 'إبلاغ شيف النوبة / مسؤول الفرع' : 'Notify duty chef / branch supervisor'}</span>
                            </span>
                            <span className="flex items-center gap-1">
                              <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                              <span>{isAr ? 'توفير مصدر مياه للغسيل عالي الضغط' : 'Water tap ready for jet pressure wash'}</span>
                            </span>
                            <span className="flex items-center gap-1">
                              <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                              <span>{isAr ? 'استلام شهادة البلدية فور إتمام الشفط' : 'Municipal QR cert issued upon sign-off'}</span>
                            </span>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Interactive 4-Step Progress Stepper */}
                    <div className="space-y-2 py-1">
                      <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 font-mono block">
                        {isAr ? 'مراحل تنفيذ الخدمة:' : 'SERVICE EXECUTION LIFECYCLE:'}
                      </span>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        {/* Step 1: Request Logged */}
                        <div className="p-3 rounded-xl border bg-emerald-950/40 border-emerald-500/40 text-left space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="text-[9px] font-mono font-bold text-emerald-400">Step 1</span>
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                          </div>
                          <p className="text-xs font-black text-white">{isAr ? 'تم الاستلام والتسجيل' : 'Received & Logged'}</p>
                          <span className="text-[9px] text-emerald-300 block">{isAr ? 'مسجل في النظام' : 'In Dispatch Hub'}</span>
                        </div>

                        {/* Step 2: Reviewed & Scheduled OR Rejected */}
                        <div className={`p-3 rounded-xl border text-left space-y-1 ${
                          trackedRequest.status === 'rejected'
                            ? 'bg-rose-950/60 border-rose-500/80'
                            : trackedRequest.status === 'booked' || trackedRequest.status === 'scheduled' || trackedRequest.status === 'en-route' || trackedRequest.status === 'in-progress' || trackedRequest.status === 'completed'
                            ? 'bg-emerald-950/40 border-emerald-500/40'
                            : 'bg-slate-900/60 border-slate-800 opacity-60'
                        }`}>
                          <div className="flex items-center justify-between">
                            <span className="text-[9px] font-mono font-bold text-slate-400">Step 2</span>
                            {trackedRequest.status === 'rejected' ? (
                              <XCircle className="w-3.5 h-3.5 text-rose-400" />
                            ) : (trackedRequest.status === 'booked' || trackedRequest.status === 'scheduled' || trackedRequest.status === 'en-route' || trackedRequest.status === 'in-progress' || trackedRequest.status === 'completed') ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                            ) : null}
                          </div>
                          <p className="text-xs font-black text-white">
                            {trackedRequest.status === 'rejected' ? (isAr ? 'مرفوض' : 'Rejected') : (isAr ? 'المراجعة واعتماد الموعد' : 'Reviewed & Booked')}
                          </p>
                          <span className={`text-[9px] block ${trackedRequest.status === 'rejected' ? 'text-rose-300' : 'text-slate-300'}`}>
                            {trackedRequest.status === 'rejected' ? (isAr ? 'انظر التنبيه أعلاه' : 'See notice above') : (trackedRequest.preferredDate || 'Confirmed')}
                          </span>
                        </div>

                        {/* Step 3: Technical Team En-Route */}
                        <div className={`p-3 rounded-xl border text-left space-y-1 ${
                          trackedRequest.status === 'en-route' || trackedRequest.status === 'in-progress' || trackedRequest.status === 'completed'
                            ? 'bg-sky-950/40 border-sky-500/40'
                            : 'bg-slate-900/60 border-slate-800 opacity-60'
                        }`}>
                          <div className="flex items-center justify-between">
                            <span className="text-[9px] font-mono font-bold text-slate-400">Step 3</span>
                            <Truck className={`w-3.5 h-3.5 ${trackedRequest.status === 'en-route' || trackedRequest.status === 'in-progress' ? 'text-sky-400 animate-bounce' : 'text-slate-500'}`} />
                          </div>
                          <p className="text-xs font-black text-white">{isAr ? 'الفريق الفني في الطريق' : 'Crew En-Route'}</p>
                          <span className="text-[9px] text-sky-300 block">{isAr ? 'صهريج الشفط مخصص' : 'Tanker Assigned'}</span>
                        </div>

                        {/* Step 4: Service Completed */}
                        <div className={`p-3 rounded-xl border text-left space-y-1 ${
                          trackedRequest.status === 'completed'
                            ? 'bg-emerald-950/40 border-emerald-500/40'
                            : 'bg-slate-900/60 border-slate-800 opacity-60'
                        }`}>
                          <div className="flex items-center justify-between">
                            <span className="text-[9px] font-mono font-bold text-slate-400">Step 4</span>
                            <Award className="w-3.5 h-3.5 text-emerald-400" />
                          </div>
                          <p className="text-xs font-black text-white">{isAr ? 'اكتملت الخدمة والشهادة' : 'Certified & Closed'}</p>
                          <span className="text-[9px] text-emerald-300 block">{isAr ? 'شهادة البلدية جاهزة' : 'Cert Available'}</span>
                        </div>
                      </div>
                    </div>

                    {/* Operational Details Box */}
                    <div className="p-3.5 bg-slate-950 rounded-xl border border-slate-800 text-xs space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-slate-300">
                        <div>
                          <span className="text-[10px] text-slate-500 uppercase font-mono block">{isAr ? 'سعة المصيدة:' : 'Trap Size:'}</span>
                          <span className="font-bold">{trackedRequest.trapCapacity || 'Standard (Medium)'}</span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-500 uppercase font-mono block">{isAr ? 'الفترة الزمنية:' : 'Time Slot:'}</span>
                          <span className="font-bold">{trackedRequest.preferredTime || 'Morning Slot'}</span>
                        </div>
                      </div>
                      {trackedRequest.notes && (
                        <div className="pt-1 border-t border-slate-900 text-[11px] text-slate-400">
                          <span className="font-bold text-slate-300">{isAr ? 'تعليمات الزيارة:' : 'Notes:'}</span> {trackedRequest.notes}
                        </div>
                      )}
                    </div>

                    {/* Quick WhatsApp Support with Request Number */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <span className="text-[11px] text-slate-400">
                        {isAr ? 'هل تحتاج إلى تعديل الموعد أو استفسار عاجل؟' : 'Need urgent assistance or rescheduling?'}
                      </span>
                      <a
                        href={`https://wa.me/971543056752?text=${encodeURIComponent(
                          `Hello Wingi Dispatch, I am following up on service request ${trackedRequest.requestNumber} for ${trackedRequest.clientName}.`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition cursor-pointer no-underline flex items-center gap-1.5 shadow-sm"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>{isAr ? 'تواصل مع الدعم عبر واتساب' : 'WhatsApp Support'}</span>
                      </a>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 3 CONTENT: Sign in as a Guest • Explore Services & Plan Calculator */}
            {homeToolTab === 'guest_explore' && (
              <div className="bg-slate-950/90 border border-purple-500/40 rounded-2xl p-5 sm:p-7 space-y-6 shadow-2xl animate-fade-in">
                {/* Guest Explorer Header */}
                <div className="border-b border-slate-800 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-purple-500/20 text-purple-300 border border-purple-500/30 mb-1">
                      <Compass className="w-3.5 h-3.5 text-amber-300" />
                      <span>{isAr ? 'دخول كضيف • بدون كلمة سر' : 'Guest Mode • No Password Required'}</span>
                    </div>
                    <h3 className="text-base sm:text-lg font-black text-white">
                      {isAr ? 'استكشاف باقات الخدمات وحاسبة الباقة الذكية' : 'Commercial Food Service Packages & Smart Plan Calculator'}
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {isAr
                        ? 'استكشف باقات الشفط، احسب الباقة الأنسب لمطعمك حسب طاقتك وسعتك، واعرف نسب الوفر بدون التزام.'
                        : 'Explore service packages, calculate the best-fitting plan for your kitchen capacity, and discover savings.'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
                    {/* Replay Quick Tour */}
                    <button
                      type="button"
                      onClick={() => {
                        setIsGuestTourForceReplay(true);
                        setIsGuestTourOpen(true);
                      }}
                      className="px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-700 font-bold text-xs uppercase tracking-wider transition cursor-pointer flex items-center gap-1.5 active:scale-95 shadow-xs"
                      title={isAr ? 'إعادة تشغيل الجولة التعريفيّة على هذا الجهاز' : 'Replay quick tour on this device'}
                    >
                      <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                      <span>{isAr ? 'الجولة التعريفيّة' : 'Quick Tour'}</span>
                    </button>

                    {/* Test-Drive Portal Demo CTA */}
                    <button
                      type="button"
                      onClick={() => {
                        if (onSelectGuestMode) {
                          onSelectGuestMode();
                        } else {
                          onSelectClientPortal();
                        }
                      }}
                      className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white font-black text-xs uppercase tracking-wider transition cursor-pointer shadow-md flex items-center gap-2 shrink-0 active:scale-95"
                    >
                      <Eye className="w-4 h-4 text-amber-300" />
                      <span>{isAr ? 'تجربة لوحة العميل الحية كضيف' : 'Launch Guest Demo Portal'}</span>
                    </button>
                  </div>
                </div>

                {/* Guest Exploration Sub-Navigation */}
                <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
                  <button
                    type="button"
                    onClick={() => setGuestSubTab('pricing')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                      guestSubTab === 'pricing'
                        ? 'bg-purple-600 text-white shadow-xs font-black'
                        : 'bg-slate-900 text-slate-400 hover:text-white'
                    }`}
                  >
                    <Tag className="w-3.5 h-3.5" />
                    <span>{isAr ? 'باقات الخدمات ونسب الوفر' : 'Service Packages & Savings'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setGuestSubTab('calculator')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                      guestSubTab === 'calculator'
                        ? 'bg-purple-600 text-white shadow-xs font-black'
                        : 'bg-slate-900 text-slate-400 hover:text-white'
                    }`}
                  >
                    <Calculator className="w-3.5 h-3.5" />
                    <span>{isAr ? 'حاسبة الباقة الأنسب لمنشأتك' : 'Smart Plan Calculator'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setGuestSubTab('certificates')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                      guestSubTab === 'certificates'
                        ? 'bg-purple-600 text-white shadow-xs font-black'
                        : 'bg-slate-900 text-slate-400 hover:text-white'
                    }`}
                  >
                    <Award className="w-3.5 h-3.5" />
                    <span>{isAr ? 'شهادات البلدية وتقارير الفحص' : 'Municipal Certificates & Proofs'}</span>
                  </button>
                </div>

                {/* SubTab A: Service Packages & Savings (NO PRICES • REQUEST QUOTE ONLY) */}
                {guestSubTab === 'pricing' && (
                  <div className="space-y-4 animate-fade-in">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                      {/* Package 1: Regular Scheduled Suction */}
                      <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 hover:border-indigo-500/60 transition flex flex-col justify-between space-y-3">
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-mono font-bold uppercase text-indigo-400 bg-indigo-500/10 px-2 py-0.5 rounded">
                              {isAr ? 'جدولة منتظمة' : 'Scheduled Clean'}
                            </span>
                            <span className="text-[10px] font-black uppercase text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
                              {isAr ? 'وفر حتى 15%' : 'Save up to 15%'}
                            </span>
                          </div>
                          <h4 className="text-sm font-black text-white">{isAr ? 'تنظيف وشفط صائد الدهون الدوري' : 'Periodic Grease Trap Suction'}</h4>
                          <p className="text-[11px] text-slate-400 leading-relaxed">
                            {isAr 
                              ? 'شفط الصهريج، كشط الرواسب، غسيل الجدران بالضغط العالي، مع شهادة البلدية الإلكترونية الفورية.' 
                              : 'Vacuum tanker suction, wall scraping, high-pressure jet wash, and instant digital municipal certificate.'}
                          </p>
                          <ul className="text-[10.5px] text-slate-300 space-y-1 pt-1">
                            <li className="flex items-center gap-1.5">
                              <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                              <span>{isAr ? 'مطابق لاشتراطات بلدية العين' : '100% Al Ain Municipality Compliant'}</span>
                            </li>
                            <li className="flex items-center gap-1.5">
                              <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                              <span>{isAr ? 'توثيق صور قبل وبعد الشفط' : 'Before & After photo proof archived'}</span>
                            </li>
                          </ul>
                        </div>
                        <div className="pt-2 border-t border-slate-800">
                          <button
                            type="button"
                            onClick={() => handleRequestQuoteForService(
                              'Grease Trap Suction & Deep Cleaning',
                              isAr ? 'طلب عرض سعر لشفط وتنظيف مصيدة الدهون (وفر 15%)' : 'Quote request for Periodic Grease Trap Cleaning (Save 15%)'
                            )}
                            className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black uppercase tracking-wider transition cursor-pointer flex items-center justify-center gap-1.5 shadow-sm active:scale-95"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>{isAr ? 'طلب عرض سعر لهذه الخدمة' : 'Request Free Quote'}</span>
                          </button>
                        </div>
                      </div>

                      {/* Package 2: Comprehensive Annual SLA Contract (Recommended) */}
                      <div className="p-4 rounded-2xl bg-gradient-to-b from-indigo-950/60 to-purple-950/60 border-2 border-amber-500/60 relative overflow-hidden flex flex-col justify-between space-y-3 shadow-lg">
                        <div className="absolute top-2 right-2 rtl:left-2 rtl:right-auto">
                          <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-500 text-slate-950 shadow-xs">
                            {isAr ? 'الأكثر طلباً • وفر 30%' : 'Best Value • Save 30%'}
                          </span>
                        </div>
                        <div className="space-y-2 pt-3">
                          <span className="text-[10px] font-mono font-bold uppercase text-amber-300">
                            {isAr ? 'عقد سنوي معتمد' : 'Annual SLA Contract'}
                          </span>
                          <h4 className="text-sm font-black text-white">{isAr ? 'عقد الامتثال والصيانة الشامل' : 'Comprehensive SLA Maintenance'}</h4>
                          <p className="text-[11px] text-slate-300 leading-relaxed">
                            {isAr 
                              ? 'زيارات دورية نصف شهرية، توريد بكتيريا هاضمة، بلاغات طوارئ مجانية 24/7، وأرشفة سحابية دائمة للشهادات.' 
                              : 'Bi-weekly scheduled cleans, enzyme bacteria supply, free 24/7 emergency calls, and permanent cert archive.'}
                          </p>
                          <ul className="text-[10.5px] text-slate-200 space-y-1 pt-1">
                            <li className="flex items-center gap-1.5">
                              <Check className="w-3 h-3 text-amber-300 shrink-0" />
                              <span>{isAr ? 'حماية شاملة من غرامات ومخالفات البلدية' : 'Zero municipal fine guarantee'}</span>
                            </li>
                            <li className="flex items-center gap-1.5">
                              <Check className="w-3 h-3 text-amber-300 shrink-0" />
                              <span>{isAr ? 'أولوية التوجيه للبلاغات العاجلة 24/7' : '24/7 Priority Emergency dispatch'}</span>
                            </li>
                          </ul>
                        </div>
                        <div className="pt-2 border-t border-indigo-800/60">
                          <button
                            type="button"
                            onClick={() => handleRequestQuoteForService(
                              'Periodic Maintenance Contract',
                              isAr ? 'طلب عرض سعر لعقد صيانة سنوي معتمد SLA (وفر 30%)' : 'Quote request for Comprehensive SLA Contract (Save 30%)'
                            )}
                            className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black uppercase tracking-wider transition cursor-pointer flex items-center justify-center gap-1.5 shadow-md active:scale-95"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>{isAr ? 'طلب عرض سعر العقد المعتمد' : 'Request Contract Quote'}</span>
                          </button>
                        </div>
                      </div>

                      {/* Package 3: Emergency Overflow & Blockage 24/7 */}
                      <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 hover:border-rose-500/60 transition flex flex-col justify-between space-y-3">
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-mono font-bold uppercase text-rose-400 bg-rose-500/10 px-2 py-0.5 rounded">
                              {isAr ? 'طوارئ 24/7' : 'Emergency 24/7'}
                            </span>
                            <span className="text-[10px] font-black uppercase text-rose-400 bg-rose-500/10 px-2 py-0.5 rounded-full border border-rose-500/20">
                              {isAr ? 'وفر 40% وقائياً' : 'Save 40% vs Fines'}
                            </span>
                          </div>
                          <h4 className="text-sm font-black text-white">{isAr ? 'شفط الطفح والانسداد العاجل 24/7' : '24/7 Emergency Overflow Suction'}</h4>
                          <p className="text-[11px] text-slate-400 leading-relaxed">
                            {isAr 
                              ? 'استجابة سريعة خلال 60 دقيقة في العين لحل حالات الطفح والروائح وانقطاع العمل في ساعات الذروة.' 
                              : 'Rapid 60-minute dispatch across Al Ain to eliminate kitchen overflows and emergency odors.'}
                          </p>
                          <ul className="text-[10.5px] text-slate-300 space-y-1 pt-1">
                            <li className="flex items-center gap-1.5">
                              <Check className="w-3 h-3 text-rose-400 shrink-0" />
                              <span>{isAr ? 'أسطول صهاريج مجهز للتدخل الفوري' : 'Rapid vacuum tanker fleet standby'}</span>
                            </li>
                            <li className="flex items-center gap-1.5">
                              <Check className="w-3 h-3 text-rose-400 shrink-0" />
                              <span>{isAr ? 'تجنب إغلاق المطعم والغرامات البلدية' : 'Prevents kitchen downtime and fines'}</span>
                            </li>
                          </ul>
                        </div>
                        <div className="pt-2 border-t border-slate-800">
                          <button
                            type="button"
                            onClick={() => handleRequestQuoteForService(
                              '24/7 Emergency Overflow Suction',
                              isAr ? 'طلب تدخل طوارئ فوري أو عرض تسعير سريع' : 'Immediate emergency dispatch quote request'
                            )}
                            className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black uppercase tracking-wider transition cursor-pointer flex items-center justify-center gap-1.5 shadow-sm active:scale-95"
                          >
                            <Zap className="w-3.5 h-3.5" />
                            <span>{isAr ? 'طلب تسعير طوارئ فوري' : 'Request Urgent Relief'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* SubTab B: SMART PLAN RECOMMENDATION CALCULATOR (REPLACES COST CALCULATOR • NO PRICES) */}
                {guestSubTab === 'calculator' && (
                  <div className="p-4 sm:p-6 bg-slate-900/80 border border-purple-500/30 rounded-2xl space-y-6 animate-fade-in">
                    <div className="border-b border-slate-800 pb-3">
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-purple-500/20 text-purple-300 border border-purple-500/30 mb-1">
                        <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                        <span>{isAr ? 'حاسبة الباقة الذكية المطابقة لاشتراطات البلدية' : 'Municipal Compliance Plan Recommendation Engine'}</span>
                      </div>
                      <h4 className="text-base font-black text-white">
                        {isAr ? 'اكتشف الباقة الأنسب لمطعمك حسب طبيعة عملك وحجم مطبخك' : 'Find Which Maintenance Plan Suits Your Kitchen Best'}
                      </h4>
                      <p className="text-xs text-slate-400">
                        {isAr 
                          ? 'حدد نوع النشاط وسعة المصيدة وساعات التشغيل لتحصل على التوصية الفنية المعتمدة ومقدار الوفر المتوقع.' 
                          : 'Select your food establishment type, trap volume, and operational intensity for an instant tailored plan.'}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                      {/* Configuration Controls (Left 7 Cols) */}
                      <div className="lg:col-span-7 space-y-4">
                        {/* 1. Work / Kitchen Type */}
                        <div className="space-y-1.5">
                          <label className="text-xs font-black uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                            <UtensilsCrossed className="w-3.5 h-3.5 text-amber-400" />
                            <span>{isAr ? '١. نوع نشاط المطبخ والمنشأة الغذائية:' : '1. Kitchen & Establishment Type:'}</span>
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            {[
                              { id: 'fast_food', icon: Flame, labelEn: 'Fast Food & Grills / Mandi (Heavy Grease)', labelAr: 'وجبات سريعة، مندي، مشويات ومقالي (كثافة دهون عالية)' },
                              { id: 'casual_dining', icon: ChefHat, labelEn: 'Casual & Fine Dining Restaurant', labelAr: 'مطعم شامل ومأكولات شرقية / غربية' },
                              { id: 'cafe_bakery', icon: Coffee, labelEn: 'Cafe, Bakery & Dessert Shop', labelAr: 'كافيه، مخبز، حلويات ومشروبات (دهون خفيفة)' },
                              { id: 'central_kitchen', icon: Factory, labelEn: 'Central Kitchen / Hotel / Food Factory', labelAr: 'مطبخ مركزي، فندق أو مصنع أغذية (تشغيل ضخم)' },
                            ].map((w) => {
                              const Icon = w.icon;
                              const isSelected = planWorkType === w.id;
                              return (
                                <button
                                  key={w.id}
                                  type="button"
                                  onClick={() => setPlanWorkType(w.id as any)}
                                  className={`p-3 rounded-xl border text-left transition cursor-pointer flex items-start gap-2.5 ${
                                    isSelected
                                      ? 'bg-purple-600/30 border-purple-500 text-white ring-1 ring-purple-500'
                                      : 'bg-slate-950/70 border-slate-800 text-slate-400 hover:text-white hover:bg-slate-900'
                                  }`}
                                >
                                  <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${isSelected ? 'text-amber-300' : 'text-slate-500'}`} />
                                  <span className="text-[11px] font-bold leading-snug">
                                    {isAr ? w.labelAr : w.labelEn}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* 2. Trap Capacity & Count */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                          <div className="space-y-1.5">
                            <label className="text-xs font-bold text-slate-300 flex justify-between">
                              <span>{isAr ? 'سعة المصيدة التقديرية:' : 'Trap Capacity (Liters):'}</span>
                              <strong className="text-amber-400 font-mono">{planTrapCapacity} L</strong>
                            </label>
                            <div className="grid grid-cols-4 gap-1">
                              {[100, 300, 600, 1200].map((cap) => (
                                <button
                                  key={cap}
                                  type="button"
                                  onClick={() => setPlanTrapCapacity(cap)}
                                  className={`py-1.5 text-xs font-bold rounded-xl border transition cursor-pointer ${
                                    planTrapCapacity === cap
                                      ? 'bg-purple-600 border-purple-600 text-white font-black'
                                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                                  }`}
                                >
                                  {cap}L
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <label className="text-xs font-bold text-slate-300 flex justify-between">
                              <span>{isAr ? 'عدد المصائد في الموقع:' : 'Number of Traps:'}</span>
                              <strong className="text-cyan-400 font-mono">{planTrapCount} Trap(s)</strong>
                            </label>
                            <div className="grid grid-cols-4 gap-1">
                              {[1, 2, 3, 4].map((num) => (
                                <button
                                  key={num}
                                  type="button"
                                  onClick={() => setPlanTrapCount(num)}
                                  className={`py-1.5 text-xs font-bold rounded-xl border transition cursor-pointer ${
                                    planTrapCount === num
                                      ? 'bg-purple-600 border-purple-600 text-white font-black'
                                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                                  }`}
                                >
                                  {num} {isAr ? 'مصيدة' : 'Traps'}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>

                        {/* 3. Daily Kitchen Meal Volume & Operating Hours */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                          <div className="space-y-1.5">
                            <label className="text-xs font-bold text-slate-300">
                              {isAr ? 'حجم الوجبات اليومي:' : 'Daily Meal Volume:'}
                            </label>
                            <select
                              value={planDailyMeals}
                              onChange={(e) => setPlanDailyMeals(e.target.value as any)}
                              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs font-bold text-white outline-none cursor-pointer"
                            >
                              <option value="light">{isAr ? 'خفيف (< 150 وجبة يومياً)' : 'Light (< 150 meals/day)'}</option>
                              <option value="medium">{isAr ? 'متوسط (150 - 500 وجبة يومياً)' : 'Medium (150 - 500 meals/day)'}</option>
                              <option value="heavy">{isAr ? 'كبير (500 - 1500 وجبة يومياً)' : 'Heavy (500 - 1500 meals/day)'}</option>
                              <option value="extreme">{isAr ? 'ضخم (1500+ وجبة يومياً)' : 'Extreme (1500+ meals/day)'}</option>
                            </select>
                          </div>

                          <div className="space-y-1.5">
                            <label className="text-xs font-bold text-slate-300">
                              {isAr ? 'ساعات تشغيل المطبخ:' : 'Operating Shifts:'}
                            </label>
                            <select
                              value={planOperatingHours}
                              onChange={(e) => setPlanOperatingHours(e.target.value as any)}
                              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs font-bold text-white outline-none cursor-pointer"
                            >
                              <option value="standard">{isAr ? 'وردية واحدة (8 - 10 ساعات)' : 'Standard (8 - 10 hrs)'}</option>
                              <option value="double_shift">{isAr ? 'ورديتان (14 - 16 ساعة)' : 'Double Shift (14 - 16 hrs)'}</option>
                              <option value="continuous_24_7">{isAr ? 'تشغيل متواصل 24/7' : 'Continuous 24/7 Ops'}</option>
                            </select>
                          </div>
                        </div>

                        {/* 4. Priority Toggles */}
                        <div className="space-y-1.5 pt-1">
                          <label className="text-xs font-bold text-slate-300">
                            {isAr ? 'المتطلبات التشغيلية الإضافية:' : 'Operational Priority Inclusions:'}
                          </label>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                            <label className="flex items-center gap-2 p-2 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer text-slate-300 hover:text-white select-none">
                              <input
                                type="checkbox"
                                checked={planPriorityBio}
                                onChange={(e) => setPlanPriorityBio(e.target.checked)}
                                className="rounded text-purple-600 focus:ring-purple-500 w-4 h-4 cursor-pointer"
                              />
                              <span>{isAr ? 'معالجة بيولوجية للبكتيريا والروائح' : 'Biological Odor Treatment'}</span>
                            </label>
                            <label className="flex items-center gap-2 p-2 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer text-slate-300 hover:text-white select-none">
                              <input
                                type="checkbox"
                                checked={planPriorityEmergency}
                                onChange={(e) => setPlanPriorityEmergency(e.target.checked)}
                                className="rounded text-purple-600 focus:ring-purple-500 w-4 h-4 cursor-pointer"
                              />
                              <span>{isAr ? 'أولوية التدخل السريع 24/7 مجاناً' : '24/7 Priority Emergency Coverage'}</span>
                            </label>
                          </div>
                        </div>
                      </div>

                      {/* Tailored Plan Output Card (Right 5 Cols • NO PRICES) */}
                      <div className="lg:col-span-5 p-5 rounded-2xl bg-gradient-to-br from-indigo-950 via-slate-900 to-purple-950 border-2 border-purple-500/60 flex flex-col justify-between space-y-4 shadow-2xl relative overflow-hidden">
                        <div className="space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="text-[9.5px] font-mono font-black uppercase tracking-wider text-amber-300 bg-amber-500/10 px-2.5 py-0.5 rounded-full border border-amber-500/20">
                              {isAr ? 'الباقة الموصى بها لمطبخك' : 'BEST MATCH FOR YOUR KITCHEN'}
                            </span>
                            <span className="text-[9px] font-black uppercase text-emerald-400 bg-emerald-500/20 px-2 py-0.5 rounded-full">
                              {planRecommendation.savingsPercent}
                            </span>
                          </div>

                          <div>
                            <h3 className="text-lg sm:text-xl font-black text-white">
                              {isAr ? planRecommendation.planNameAr : planRecommendation.planNameEn}
                            </h3>
                            <p className="text-xs text-slate-300 font-semibold mt-1">
                              {isAr ? `تكرار الشفط الموصى به: ${planRecommendation.freqAr}` : `Recommended Frequency: ${planRecommendation.freqEn}`}
                            </p>
                          </div>

                          {/* Savings & Risk Assessment Box */}
                          <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-200 text-xs font-bold space-y-1">
                            <div className="flex items-center gap-1.5 text-emerald-300">
                              <Sparkles className="w-4 h-4 shrink-0 text-emerald-400" />
                              <strong className="text-white">{planRecommendation.savingsPercent}</strong>
                              <span>{isAr ? planRecommendation.savingsDetailAr : planRecommendation.savingsDetailEn}</span>
                            </div>
                            <div className="text-[10.5px] text-emerald-300/90 font-mono">
                              • {isAr ? planRecommendation.greaseRateAr : planRecommendation.greaseRateEn}
                            </div>
                          </div>

                          {/* Plan Feature Inclusions */}
                          <div className="space-y-1.5 pt-1">
                            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 font-mono">
                              {isAr ? 'مزايا هذه الباقة الشاملة:' : 'Included In This Plan:'}
                            </span>
                            <ul className="space-y-1 text-[11px] text-slate-300">
                              {(isAr ? planRecommendation.perksAr : planRecommendation.perksEn).map((perk, i) => (
                                <li key={i} className="flex items-start gap-1.5">
                                  <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                                  <span>{perk}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        </div>

                        {/* Direct CTA Button */}
                        <div className="pt-2 border-t border-indigo-900/60">
                          <button
                            type="button"
                            onClick={handleApplyCalculatedPlan}
                            className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-500 via-rose-500 to-indigo-600 hover:from-amber-400 hover:to-indigo-500 text-white font-black text-xs uppercase tracking-wider transition cursor-pointer shadow-lg shadow-indigo-900/40 flex items-center justify-center gap-2 active:scale-95"
                          >
                            <Send className="w-3.5 h-3.5 text-amber-200" />
                            <span>{isAr ? 'طلب عرض سعر رسمي لهذه الباقة' : 'Request Official Quote for This Plan'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* SubTab C: Municipality Certificates Sample */}
                {guestSubTab === 'certificates' && (
                  <div className="p-4 bg-slate-900/80 border border-slate-800 rounded-2xl space-y-4 animate-fade-in">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
                      <div>
                        <h4 className="text-sm font-black text-white flex items-center gap-2">
                          <Award className="w-4 h-4 text-emerald-400" />
                          <span>{isAr ? 'نموذج شهادة الامتثال البيئي المعتمدة' : 'Official Municipal Compliance Certificate Preview'}</span>
                        </h4>
                        <p className="text-[11px] text-slate-400">
                          {isAr ? 'تصدر فور إتمام عملية الشفط وترفق برمز QR للتحقق المباشر من قبل مفتشي البلدية' : 'Generated instantly upon suction completion with live QR verification'}
                        </p>
                      </div>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30">
                        OFFICIAL TEMPLATE
                      </span>
                    </div>

                    <div className="p-5 bg-white text-slate-900 rounded-2xl border border-slate-300 shadow-md space-y-3 font-sans max-w-xl mx-auto">
                      <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 rounded-lg bg-slate-950 text-white flex items-center justify-center font-black text-xs">
                            W
                          </div>
                          <div>
                            <span className="text-xs font-black block">WINGI ENVIRONMENTAL</span>
                            <span className="text-[9px] text-slate-500 block">Al Ain Municipality Permit #2026-EN-491</span>
                          </div>
                        </div>
                        <div className="text-right">
                          <span className="text-[8px] font-mono uppercase bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded font-black">
                            PASSED INSPECTION
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[10px]">
                        <div>
                          <span className="text-slate-400 block">{isAr ? 'اسم المنشأة:' : 'Facility:'}</span>
                          <strong className="text-slate-800">Sample Gourmet Kitchen LLC</strong>
                        </div>
                        <div>
                          <span className="text-slate-400 block">{isAr ? 'رقم الرخصة:' : 'License #:'}</span>
                          <strong className="text-slate-800 font-mono">CN-3918290</strong>
                        </div>
                        <div>
                          <span className="text-slate-400 block">{isAr ? 'تاريخ الخدمة:' : 'Service Date:'}</span>
                          <strong className="text-slate-800 font-mono">{new Date().toLocaleDateString()}</strong>
                        </div>
                        <div>
                          <span className="text-slate-400 block">{isAr ? 'حالة التفتيش:' : 'Result:'}</span>
                          <strong className="text-emerald-700 font-bold">100% 0cm FOG Cleared</strong>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-slate-200 flex items-center justify-between text-[9px] text-slate-500">
                        <div className="flex items-center gap-1.5">
                          <QrCode className="w-5 h-5 text-slate-900" />
                          <span>Scan for digital verification on food inspection visit</span>
                        </div>
                        <span className="font-mono font-bold text-slate-700">CERT-2026-SAMPLE</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Core Environmental Services Showcase */}
        <section className="space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <span className="text-[10px] font-black uppercase tracking-widest text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/60 px-3 py-1 rounded-full border border-indigo-200 dark:border-indigo-800">
                {isAr ? 'خدماتنا المعتمدة' : 'Official Service Portfolio'}
              </span>
              <h2 className="text-2xl sm:text-4xl font-black text-slate-900 dark:text-white tracking-tight">
                {isAr ? 'حلول بيئية متكاملة للمطاعم والمنشآت' : 'Complete Operational & Efficiency Solutions'}
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 font-medium">
                {isAr
                  ? 'نقدم أرقى معايير النظافة والامتثال البيئي المعتمدة من البلديات والهيئات الغذائية.'
                  : 'Built to conform directly with Al Ain Municipality & UAE Food Safety Authority standards.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowServiceBrochureModal(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl text-xs font-black shadow-lg shadow-indigo-500/20 transition self-start sm:self-auto cursor-pointer"
            >
              <BookOpen className="w-4 h-4" />
              <span>{isAr ? 'عرض كتيب وقائمة الخدمات' : 'View Service Menu & Brochure'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {/* Service 1 */}
            <div className="p-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl space-y-4 hover:border-indigo-500/50 transition duration-300">
              <div className="w-12 h-12 rounded-2xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-bold">
                <Zap className="w-6 h-6 text-indigo-500" />
              </div>
              <div>
                <h4 className="text-base font-black text-slate-900 dark:text-white">
                  {isAr ? 'الكفاءة التشغيلية وأسطول الشفط' : 'Operational & Fleet Efficiency'}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed font-medium">
                  {isAr
                    ? 'توجيه ذكي لمسارات الصهاريج وأسطول شفط عالي الكفاءة مصمم لرفع الجاهزية التشغيلية بأعلى سرعة.'
                    : 'Smart route dispatching and high-capacity vacuum tankers engineered to maximize operational uptime and speed.'}
                </p>
              </div>
            </div>

            {/* Service 2 */}
            <div className="p-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl space-y-4 hover:border-cyan-500/50 transition duration-300">
              <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 flex items-center justify-center font-bold">
                <Wrench className="w-6 h-6" />
              </div>
              <div>
                <h4 className="text-base font-black text-slate-900 dark:text-white">
                  {isAr ? 'تنظيف وشفط صائدات الدهون' : 'Grease Trap Cleaning & Pumping'}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed font-medium">
                  {isAr
                    ? 'خدمات شفط وتنظيف وتعقيم صائدات الدهون بالضغط العالي وفق أعلى المعايير البيئية المعتمدة لبلدية العين.'
                    : 'High-capacity vacuum suction, jet pressure cleaning, and sanitization strictly adhering to Al Ain Municipal standards.'}
                </p>
              </div>
            </div>

            {/* Service 3 */}
            <div className="p-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl space-y-4 hover:border-emerald-500/50 transition duration-300">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold">
                <FileCheck2 className="w-6 h-6" />
              </div>
              <div>
                <h4 className="text-base font-black text-slate-900 dark:text-white">
                  {isAr ? 'شهادات الامتثال البلدية' : 'Municipal Certificates'}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed font-medium">
                  {isAr
                    ? 'إصدار شهادات الامتثال البيئي الإلكترونية المعتمدة فور الانتهاء للتقديم لمفتشي البلدية.'
                    : 'Instant digital compliance certificates auto-generated and valid for municipal food inspectors.'}
                </p>
              </div>
            </div>

            {/* Service 4 */}
            <div className="p-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl space-y-4 hover:border-amber-500/50 transition duration-300">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center font-bold">
                <Award className="w-6 h-6" />
              </div>
              <div>
                <h4 className="text-base font-black text-slate-900 dark:text-white">
                  {isAr ? 'عقود المدى السنوي SLA' : 'Annual SLA Agreements'}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed font-medium">
                  {isAr
                    ? 'عقود صيانة سنوية ثابتة تشمل الزيارات الدورية والجرعات والبلاغات الطارئة بدون تكاليف خفية.'
                    : 'Fixed annual SLA contracts covering scheduled cleanings, dosing supplies, and zero-cost emergency calls.'}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Trusted Big Clients Moving Banner */}
        <div className="pt-4 sm:pt-6">
          <TrustedClientsBanner showHeading={true} />
        </div>

        {/* Municipal Compliance FAQ Section */}
        <section className="space-y-6 max-w-4xl mx-auto">
          <div className="text-center space-y-2">
            <span className="text-[10px] font-black uppercase tracking-widest text-cyan-600 dark:text-cyan-400 bg-cyan-50 dark:bg-cyan-950/60 px-3 py-1 rounded-full border border-cyan-200 dark:border-cyan-800">
              {isAr ? 'أسئلة وأحكام البلدية' : 'Municipal Compliance FAQ'}
            </span>
            <h2 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight">
              {isAr ? 'الأسئلة الشائعة حول شروط ومعايير البلدية' : 'Frequently Asked Questions'}
            </h2>
          </div>

          <div className="space-y-3">
            {faqs.map((faq, idx) => {
              const isOpen = openFaqIndex === idx;
              return (
                <div
                  key={idx}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden transition"
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                    className="w-full p-4 sm:p-5 text-left flex items-center justify-between gap-4 font-bold text-sm sm:text-base text-slate-900 dark:text-white cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 transition"
                  >
                    <span className="flex items-center gap-2.5">
                      <HelpCircle className="w-4 h-4 text-indigo-500 shrink-0" />
                      <span>{isAr ? faq.qAr : faq.qEn}</span>
                    </span>
                    <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${isOpen ? 'rotate-180 text-indigo-500' : ''}`} />
                  </button>

                  {isOpen && (
                    <div className="px-5 pb-5 pt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300 font-medium leading-relaxed border-t border-slate-100 dark:border-slate-800/80 animate-fadeIn">
                      {isAr ? faq.aAr : faq.aEn}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Network & Coverage Live Stats */}
        <section className="bg-slate-100 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-3xl p-8">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6 text-center">
            <div>
              <span className="text-3xl sm:text-4xl font-black text-indigo-600 dark:text-indigo-400 font-mono">1,480+</span>
              <span className="block text-xs font-bold text-slate-500 dark:text-slate-400 mt-1 uppercase tracking-wider">
                {isAr ? 'فخ دهون تحت الإشراف' : 'Traps Serviced'}
              </span>
            </div>
            <div>
              <span className="text-3xl sm:text-4xl font-black text-cyan-600 dark:text-cyan-400 font-mono">99.9%</span>
              <span className="block text-xs font-bold text-slate-500 dark:text-slate-400 mt-1 uppercase tracking-wider">
                {isAr ? 'نسبة الامتثال للبلدية' : 'Compliance Rate'}
              </span>
            </div>
            <div>
              <span className="text-3xl sm:text-4xl font-black text-emerald-600 dark:text-emerald-400 font-mono">100%</span>
              <span className="block text-xs font-bold text-slate-500 dark:text-slate-400 mt-1 uppercase tracking-wider">
                {isAr ? 'الاستجابة لطلبات الخدمة' : 'SLA Service Response'}
              </span>
            </div>
            <div>
              <span className="text-3xl sm:text-4xl font-black text-amber-600 dark:text-amber-400 font-mono">24 / 7</span>
              <span className="block text-xs font-bold text-slate-500 dark:text-slate-400 mt-1 uppercase tracking-wider">
                {isAr ? 'غرفة عمليات وتتبع' : 'Fleet Support'}
              </span>
            </div>
          </div>
        </section>
      </main>

      {/* Official Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 py-10 px-4 sm:px-8 transition-colors">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-6 text-center md:text-left text-xs text-slate-500 dark:text-slate-400 font-medium">
          <div className="flex items-center gap-3">
            <div className="p-1 bg-slate-950 dark:bg-indigo-950 rounded-xl">
              <WingiLogo size="sm" showTagline={false} isLink={false} />
            </div>
            <div>
              <span className="font-bold text-slate-900 dark:text-white">Wingi Connect Platform</span>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {isAr ? 'جميع الحقوق محفوظة © 2026 شركة وينجي للخدمات البيئية' : '© 2026 Wingi Environmental Services. All Rights Reserved.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-4 text-[11px]">
            <button type="button" onClick={() => setShowServiceBrochureModal(true)} className="hover:text-indigo-500 transition cursor-pointer font-bold text-indigo-600 dark:text-indigo-400">
              {isAr ? 'كتيب الخدمات المعتمدة' : 'Service Brochure'}
            </button>
            <span>•</span>
            <button 
              type="button" 
              onClick={() => {
                setHomeToolTab('guest_explore');
                document.getElementById('home-service-hub')?.scrollIntoView({ behavior: 'smooth' });
              }} 
              className="hover:text-purple-500 transition cursor-pointer font-bold text-purple-600 dark:text-purple-400"
            >
              {isAr ? 'دخول كضيف' : 'Guest Exploration'}
            </button>
            <span>•</span>
            <button type="button" onClick={onSelectClientPortal} className="hover:text-indigo-500 transition cursor-pointer">
              {isAr ? 'بوابة العملاء' : 'Client Portal'}
            </button>
            <span>•</span>
            <button type="button" onClick={onSelectEmployeePortal} className="hover:text-cyan-500 transition cursor-pointer">
              {isAr ? 'دخول الموظفين' : 'Employee Gate'}
            </button>
            <span>•</span>
            <a href="https://wa.me/971543056752" target="_blank" rel="noopener noreferrer" className="hover:text-emerald-500 transition no-underline">
              {isAr ? 'واتساب الدعم (+971 54 305 6752)' : 'WhatsApp Support (+971 54 305 6752)'}
            </a>
          </div>
        </div>
      </footer>

      {/* Service Menu & Brochure Export Modal (View-Only on HomePage) */}
      {showServiceBrochureModal && (
        <ServiceMenuExporter
          mode="view_only"
          onClose={() => setShowServiceBrochureModal(false)}
          onOrderService={(item) => {
            setShowServiceBrochureModal(false);
            setSubmittedReqNumber(null);
            setReqServiceType(item.titleEn || 'Grease Trap Suction & Deep Cleaning');
            setReqNotes(
              isAr
                ? `طلب خدمة من القائمة (${item.code}): ${item.titleAr || item.titleEn}`
                : `Service Menu Order (${item.code}): ${item.titleEn}`
            );
            setHomeToolTab('request_service');
            setTimeout(() => {
              document.getElementById('home-service-hub')?.scrollIntoView({ behavior: 'smooth' });
            }, 100);
          }}
        />
      )}

      {/* Interactive App Onboarding Tour for Guests */}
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
    </div>
  );
}
