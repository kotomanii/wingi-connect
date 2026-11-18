import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  Building2, 
  Compass, 
  PlusCircle, 
  Search, 
  Users, 
  Globe, 
  Bell, 
  QrCode, 
  Calendar, 
  Award, 
  CreditCard, 
  MessageSquare, 
  Settings, 
  Plus, 
  ChevronRight, 
  ChevronLeft, 
  X, 
  Check, 
  Smartphone, 
  Sparkles,
  Zap,
  CheckCircle2,
  HelpCircle,
  Eye
} from 'lucide-react';

export type TourUserRole = 'guest' | 'client' | 'employee';

export interface AppTourModalProps {
  isOpen: boolean;
  onClose: () => void;
  role: TourUserRole;
  language?: 'en' | 'ar';
  isForceReplay?: boolean;
}

export const DEVICE_REMEMBER_KEY = 'wingi_tutorial_device_remembered';

export function isDeviceTourRemembered(role?: TourUserRole): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const generalRemembered = localStorage.getItem(DEVICE_REMEMBER_KEY) === 'true';
    if (generalRemembered) return true;
    if (role) {
      return localStorage.getItem(`wingi_tour_completed_${role}`) === 'true';
    }
    return false;
  } catch (e) {
    return false;
  }
}

export function saveDeviceTourRemembered(role: TourUserRole) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(DEVICE_REMEMBER_KEY, 'true');
    localStorage.setItem(`wingi_tour_completed_${role}`, 'true');
    localStorage.setItem('wingi_tutorial_last_dismissed_at', new Date().toISOString());
  } catch (e) {
    console.warn('Could not save device tutorial memory:', e);
  }
}

export function resetDeviceTourMemory(role?: TourUserRole) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(DEVICE_REMEMBER_KEY);
    if (role) {
      localStorage.removeItem(`wingi_tour_completed_${role}`);
    } else {
      localStorage.removeItem('wingi_tour_completed_guest');
      localStorage.removeItem('wingi_tour_completed_client');
      localStorage.removeItem('wingi_tour_completed_employee');
    }
  } catch (e) {}
}

export interface TourStep {
  id: string;
  targetSelector: string;
  fallbackSelector?: string;
  icon: React.ComponentType<{ className?: string }>;
  tagEn: string;
  tagAr: string;
  titleEn: string;
  titleAr: string;
  buttonNameEn: string;
  buttonNameAr: string;
  whatItMakesEn: string;
  whatItMakesAr: string;
  preferredPlacement?: 'top' | 'bottom' | 'left' | 'right' | 'auto';
}

const GUEST_STEPS: TourStep[] = [
  {
    id: 'guest_client_portal',
    targetSelector: '[data-tour="guest-client-portal"]',
    fallbackSelector: 'main',
    icon: Building2,
    tagEn: 'Client Access · الدخول المعتمد',
    tagAr: 'بوابة العملاء · تسجيل الدخول',
    titleEn: '1. Registered Client Portal Sign In',
    titleAr: '١. بطاقة تسجيل دخول العملاء والمطاعم المسجلة',
    buttonNameEn: 'Client Portal Sign In Card',
    buttonNameAr: 'بطاقة الدخول لبوابة العملاء',
    whatItMakesEn: 'Opens the authenticated portal for registered restaurants, cafeterias, and commercial kitchens to view grease trap suction schedules, download municipality-approved QR certificates, and review billing invoices.',
    whatItMakesAr: 'ينقلك مباشرة إلى بوابة العملاء المخصصة للمطاعم والكافيهات المسجلة لمتابعة مواعيد شفط مصائد الدهون، وتحميل شهادات بلدية العين برمز QR، ومراجعة الفواتير وسجلات الامتثال.',
    preferredPlacement: 'bottom'
  },
  {
    id: 'guest_explore_card',
    targetSelector: '[data-tour="guest-explore-card"]',
    fallbackSelector: '[data-tour="guest-tab-explore"]',
    icon: Compass,
    tagEn: 'Guest Exploration · استكشاف المنصة',
    tagAr: 'تجربة حية · بدون تسجيل مسبق',
    titleEn: '2. Sign In as a Guest & Explore Services',
    titleAr: '٢. بطاقة الدخول كضيف واستكشاف الخدمات',
    buttonNameEn: 'Sign In as a Guest Card',
    buttonNameAr: 'بطاقة استكشاف الخدمات كضيف',
    whatItMakesEn: 'Scrolls directly to the interactive service hub and activates the live demonstration mode. You can test the smart kitchen plan calculator, view sample municipal certificates, and explore commercial packages without requiring an account.',
    whatItMakesAr: 'ينتقل بك فوراً إلى مركز الخدمات الحي ويفعل تبويب الاستكشاف كضيف لتجربة حاسبة الباقات التقديرية، والاطلاع على نماذج شهادات البلدية المعتمدة، واستكشاف حلول الصيانة دون الحاجة لحساب مسجل.',
    preferredPlacement: 'bottom'
  },
  {
    id: 'guest_tab_request',
    targetSelector: '[data-tour="guest-tab-request"]',
    fallbackSelector: '#home-service-hub',
    icon: PlusCircle,
    tagEn: 'Fast Booking · طلب صيانة',
    tagAr: 'طلب خدمة · فوري وطارئ',
    titleEn: '3. "Request a Service" Tab Button',
    titleAr: '٣. زر تبويب "طلب خدمة جديدة"',
    buttonNameEn: '"Request a Service" Tab Button',
    buttonNameAr: 'زر تقديم طلب صيانة وشفط',
    whatItMakesEn: 'Opens the instant online service request form. Any commercial food establishment can book grease trap pumping, emergency suction, or municipal compliance visits in under 60 seconds.',
    whatItMakesAr: 'يفتح نموذج إرسال طلب الصيانة والشفط الفوري. يمكن لأي منشأة تجارية أو مطعم طلب شفط مصيدة دهون طارئ أو دوري وتحديد الموعد المناسب خلال أقل من 60 ثانية.',
    preferredPlacement: 'bottom'
  },
  {
    id: 'guest_tab_track',
    targetSelector: '[data-tour="guest-tab-track"]',
    fallbackSelector: '#home-service-hub',
    icon: Search,
    tagEn: 'Real-Time Tracking · تتبع مباشر',
    tagAr: 'متابعة الطلب · رقم مرجعي',
    titleEn: '4. "Track Request" Tab Button',
    titleAr: '٤. زر تبويب "متابعة حالة الطلب"',
    buttonNameEn: '"Track Request" Tab Button',
    buttonNameAr: 'زر محرك تتبع حالة الطلب',
    whatItMakesEn: 'Switches to the live tracking engine. Enter your reference number (e.g. WNG-2026-...) to track dispatch approval, assigned tanker crew details, ETA, and instant municipal QR certificate generation.',
    whatItMakesAr: 'ينقلك لمحرك تتبع حالة الطلبات بالرقم المرجعي لمتابعة مراجعة الطلب، وبيانات السائق والصهريج المكلف، ووقت الوصول المتوقع، ولحظة إصدار شهادة البلدية المعتمدة.',
    preferredPlacement: 'bottom'
  },
  {
    id: 'guest_tab_explore',
    targetSelector: '[data-tour="guest-tab-explore"]',
    fallbackSelector: '#home-service-hub',
    icon: Zap,
    tagEn: 'Smart Engine · حاسبة الباقات',
    tagAr: 'توصيات ذكية · نسب الوفر',
    titleEn: '5. "Guest Explorer & Plans" Tab Button',
    titleAr: '٥. زر تبويب "استكشاف الباقات والأسعار"',
    buttonNameEn: '"Guest Explorer" Tab Button',
    buttonNameAr: 'زر حاسبة الباقات وتوفير التكاليف',
    whatItMakesEn: 'Launches the Smart Plan Calculator. Select your kitchen type, meal capacity, and trap volume to calculate the required municipal pumping frequency and see estimated savings vs ad-hoc emergency fines.',
    whatItMakesAr: 'يُشغّل حاسبة الباقات الذكية. حدد نوع المطبخ وعدد الوجبات وسعة المصيدة لحساب دورة الشفط البلدية المطلوبة ونسبة الوفر التقديرية مقارنة بالغرامات والشفط الفردي.',
    preferredPlacement: 'top'
  },
  {
    id: 'guest_employee_portal',
    targetSelector: '[data-tour="guest-employee-portal"]',
    fallbackSelector: 'header',
    icon: Users,
    tagEn: 'Staff Gate · بوابة الموظفين',
    tagAr: 'فريق العمل · العمليات الميدانية',
    titleEn: '6. Staff & Operations Portal Access',
    titleAr: '٦. بوابة الموظفين والفرق التشغيلية',
    buttonNameEn: 'Staff & Operations Portal Access Card',
    buttonNameAr: 'بطاقة دخول بوابة الموظفين',
    whatItMakesEn: 'Secure gateway for certified tanker drivers, field technicians, and operations management to access daily routing sheets, log suction volumes, and issue municipal certificates.',
    whatItMakesAr: 'المدخل المخصص لفريق العمل الميداني وسائقي الصهاريج ومدراء التشغيل لمتابعة الجداول اليومية وتوثيق عمليات الشفط إلكترونياً وتوقيع تقارير البلدية.',
    preferredPlacement: 'bottom'
  },
  {
    id: 'guest_language_toggle',
    targetSelector: '[data-tour="guest-language-toggle"]',
    fallbackSelector: 'header',
    icon: Globe,
    tagEn: 'Bilingual · ثنائي اللغة',
    tagAr: 'عربي / EN · تبديل اللغة',
    titleEn: '7. Bilingual Language Switcher (EN / عربي)',
    titleAr: '٧. زر التبديل الفوري بين اللغتين (عربي / English)',
    buttonNameEn: 'Language Switcher Button',
    buttonNameAr: 'زر تبديل لغة الواجهة',
    whatItMakesEn: 'Instantly switches the entire platform interface, calculators, certificates, and forms between English and Arabic with complete RTL layout alignment.',
    whatItMakesAr: 'يقوم فوراً بتبديل لغة المنصة والشهادات والحاسبة والنماذج بالكامل بين اللغتين العربية والإنجليزية مع ضبط كامل لاتجاه الشاشة والعناصر.',
    preferredPlacement: 'bottom'
  }
];

const CLIENT_STEPS: TourStep[] = [
  {
    id: 'client_request_service',
    targetSelector: '[data-tour="client-request-service"]',
    fallbackSelector: '#btn-instant-qr-compliance',
    icon: PlusCircle,
    tagEn: 'Quick Dispatch · طلب صيانة',
    tagAr: 'طلب خدمة جديدة · تدخّل فوري',
    titleEn: '1. "Request a Service" Action Button',
    titleAr: '١. زر "طلب خدمة جديدة فورية"',
    buttonNameEn: '"Request a Service" Button',
    buttonNameAr: 'زر طلب خدمة صيانة وشفط جديدة',
    whatItMakesEn: 'Launches the dedicated client service request portal. Enables you to book emergency grease trap pumping, request biological enzyme dosing, or schedule extra maintenance with top dispatch priority.',
    whatItMakesAr: 'يفتح نافذة تقديم طلب خدمة صيانة فورية. يتيح لك طلب شفط طارئ لمصيدة الدهون، أو إضافة جرعات بكتيريا حيوية لمعالجة الروائح، أو جدولة زيارة إضافية بأولوية قصوى لموقعك.',
    preferredPlacement: 'bottom'
  },
  {
    id: 'client_notification_bell',
    targetSelector: '[data-tour="client-notification-bell"]',
    fallbackSelector: 'header',
    icon: Bell,
    tagEn: 'Real-Time Alerts · تنبيهات حية',
    tagAr: 'جرس الإشعارات · وصول الصهريج',
    titleEn: '2. Live Dispatch & Broadcast Notification Bell',
    titleAr: '٢. جرس الإشعارات والتنبيهات المباشرة',
    buttonNameEn: 'Client Notification Bell',
    buttonNameAr: 'جرس الإشعارات والتنبيهات',
    whatItMakesEn: 'Displays real-time notifications when a suction tanker is dispatched to your kitchen, when municipal certificates are ready for download, and broadcasts from operations management.',
    whatItMakesAr: 'يعرض إشعارات وتنبيهات حية لحظة تحرك صهريج الشفط نحو موقعك، وعند جهوزية شهادات البلدية للتحميل، والتعاميم الإدارية الرسمية للامتثال البيئي.',
    preferredPlacement: 'bottom'
  },
  {
    id: 'client_instant_qr',
    targetSelector: '[data-tour="client-instant-qr"]',
    fallbackSelector: '[data-tour="client-request-service"]',
    icon: QrCode,
    tagEn: 'Municipal Audits · تفتيش البلدية',
    tagAr: 'رمز QR والامتثال · فحص فوري',
    titleEn: '3. Instant QR Verification & Municipal Compliance',
    titleAr: '٣. زر التحقق الفوري عبر رمز QR والامتثال البلدي',
    buttonNameEn: 'Instant QR Compliance Button',
    buttonNameAr: 'زر إبراز رمز QR لمفتشي البلدية',
    whatItMakesEn: 'Opens the live municipal inspector verification tool. Generates the scan-verified QR code and digital seal to present directly to Al Ain Municipality food safety inspectors during surprise kitchen audits.',
    whatItMakesAr: 'يفتح وثيقة التحقق السريع لمفتشي البلدية. يُظهر رمز الاستجابة السريعة QR والختم المعتمد لتقديمه فوراً لمفتشي الرقابة الغذائية لتفادي المخالفات والإنذارات.',
    preferredPlacement: 'bottom'
  },
  {
    id: 'client_tab_schedules',
    targetSelector: '[data-tour="client-tab-schedules"]',
    fallbackSelector: '[data-tour="client-tabs-menu"]',
    icon: Calendar,
    tagEn: 'Visits Calendar · جدول الزيارات',
    tagAr: 'جداول الخدمة · مواعيد العقود',
    titleEn: '4. "Schedules & Visits" Tab Button',
    titleAr: '٤. زر تبويب "جداول الخدمة والزيارات"',
    buttonNameEn: 'Schedules & Visits Tab',
    buttonNameAr: 'تبويب جداول مواعيد الشفط',
    whatItMakesEn: 'Shows your contracted cleaning frequencies, next scheduled suction date, past service records with tanker capacity pumped, and technician digital signatures.',
    whatItMakesAr: 'يعرض دورات الشفط المتفق عليها، وتاريخ الزيارة القادمة، وسجل الزيارات السابقة مع كميات الدهون المسحوبة وتوقيع المشرف الفني المعتمد.',
    preferredPlacement: 'top'
  },
  {
    id: 'client_tab_certificates',
    targetSelector: '[data-tour="client-tab-certificates"]',
    fallbackSelector: '[data-tour="client-tabs-menu"]',
    icon: Award,
    tagEn: 'Official Certificates · شهادات معتمدة',
    tagAr: 'شهادات الامتثال · تحميل PDF',
    titleEn: '5. "Compliance Certificates" Tab Button',
    titleAr: '٥. زر تبويب "شهادات الامتثال والمطابقة"',
    buttonNameEn: 'Compliance Certificates Tab',
    buttonNameAr: 'تبويب أرشيف شهادات البلدية',
    whatItMakesEn: 'Stores all official Al Ain Municipality grease trap maintenance certificates. You can download high-resolution PDF certificates stamped with official QR verification codes.',
    whatItMakesAr: 'يحتفظ بجميع شهادات بلدية العين الرسمية المعتمدة الخاصة بمنشأتك. يمكنك تحميل وطباعة الشهادات بصيغة PDF عالية الدقة برمز التحقق QR لجميع الزيارات المنجزة.',
    preferredPlacement: 'top'
  },
  {
    id: 'client_tab_billing',
    targetSelector: '[data-tour="client-tab-billing"]',
    fallbackSelector: '[data-tour="client-tabs-menu"]',
    icon: CreditCard,
    tagEn: 'Billing & Invoices · الحسابات',
    tagAr: 'الفواتير والمدفوعات · كشف حساب',
    titleEn: '6. "Invoices & Billing" Tab Button',
    titleAr: '٦. زر تبويب "الفواتير والمدفوعات المالية"',
    buttonNameEn: 'Billing & Invoices Tab',
    buttonNameAr: 'تبويب الفواتير وسندات القبض',
    whatItMakesEn: 'Provides instant access to VAT tax invoices, paid receipts, current outstanding statement balance, and official accounting payment logs.',
    whatItMakesAr: 'يمنحك وصولاً فورياً للفواتير الضريبية المعتمدة، وإيصالات القبض، وكشف الحساب المالي وسجل الدفعات الإلكترونية.',
    preferredPlacement: 'top'
  }
];

const EMPLOYEE_STEPS: TourStep[] = [
  {
    id: 'emp_nav_tabs',
    targetSelector: '[data-tour="emp-nav-tabs"]',
    fallbackSelector: 'header',
    icon: Settings,
    tagEn: 'Workspaces · مساحات العمل',
    tagAr: 'مساحات العمل · الإدارة والتشغيل',
    titleEn: '1. Unified Workspaces Navigation Bar',
    titleAr: '١. شريط مساحات العمل الموحدة السبع',
    buttonNameEn: 'Workspaces Navigation Bar',
    buttonNameAr: 'شريط التنقل بين مساحات العمل',
    whatItMakesEn: 'Central hub for switching between the 7 unified workspaces: Clients & Contracts, Field Ops & Schedule, Compliance & Audit, Finance & Stock, WhatsApp & Templates, Team Messages, and IT Admin Desk based on your role.',
    whatItMakesAr: 'المحور الرئيسي للتنقل السريع بين مساحات العمل السبع الموحدة: العملاء والعقود، الميدان والجدولة، الامتثال والصور، المالية والمخزون، الواتساب والقوالب، المحادثات، وإدارة تقنية المعلومات حسب صلاحيات حسابك.',
    preferredPlacement: 'bottom'
  },
  {
    id: 'emp_notification_bell',
    targetSelector: '[data-tour="emp-notification-bell"]',
    fallbackSelector: 'header',
    icon: Bell,
    tagEn: 'Dispatch Chimes · تنبيهات العمل',
    tagAr: 'جرس الطلبات · مهام الفرق',
    titleEn: '2. Real-Time Request & Job Dispatch Bell',
    titleAr: '٢. جرس طلبات الخدمة وتكليفات المهام',
    buttonNameEn: 'Service Notification Bell',
    buttonNameAr: 'جرس التنبيهات المباشرة للمهام',
    whatItMakesEn: 'Sounds immediate audio chimes and shows badge counters for new incoming restaurant requests, booked maintenance jobs, and urgent fleet dispatches.',
    whatItMakesAr: 'يصدر تنبيهات حية فورية عند ورود طلبات صيانة وشفط جديدة من المطاعم، وحجوزات المواعيد، وتكليفات فرق الصهاريج الميدانية.',
    preferredPlacement: 'bottom'
  },
  {
    id: 'emp_quick_chat',
    targetSelector: '[data-tour="emp-quick-chat"]',
    fallbackSelector: 'header',
    icon: MessageSquare,
    tagEn: 'Team Channels · محادثات العمل',
    tagAr: 'الدردشة الفورية · الفرق الميدانية',
    titleEn: '3. Team Channels & Field Messaging Button',
    titleAr: '٣. زر المحادثات الفورية وغرف العمليات الميدانية',
    buttonNameEn: 'Quick Messages Button',
    buttonNameAr: 'زر الدردشة التشغيلية وغرف الفرق',
    whatItMakesEn: 'Opens the WhatsApp-style team chat drawer. Coordinate directly with tanker drivers, supervisors, and operations dispatch with dedicated group channels, live GPS pins, and job photos.',
    whatItMakesAr: 'يفتح نافذة الدردشة الميدانية الفورية. تواصل مباشرة مع السائقين والمشرفين ومكتب الحركة عبر مجموعات متخصصة، وإرسال المواقع المباشرة والصور.',
    preferredPlacement: 'bottom'
  },
  {
    id: 'emp_settings_btn',
    targetSelector: '[data-tour="emp-settings-btn"]',
    fallbackSelector: 'header',
    icon: Settings,
    tagEn: 'Preferences · الإعدادات',
    tagAr: 'الملف الشخصي · إعادة الجولة',
    titleEn: '4. Profile Configuration & Tour Replay Button',
    titleAr: '٤. زر إعدادات الحساب وتفضيلات التطبيق وإعادة الجولة',
    buttonNameEn: 'Settings Shortcut Button',
    buttonNameAr: 'زر الإعدادات وإعادة تشغيل الجولة',
    whatItMakesEn: 'Access staff profile preferences, notification sounds, theme modes, and relaunch this interactive spotlight walkthrough on demand at any time.',
    whatItMakesAr: 'الوصول لإعدادات الملف الشخصي، أصوات التنبيهات، المظهر الداكن، مع إمكانية إعادة تشغيل هذه الجولة الإرشادية في أي لحظة.',
    preferredPlacement: 'bottom'
  },
  {
    id: 'emp_add_client',
    targetSelector: '[data-tour="emp-add-client"]',
    fallbackSelector: '[data-tour="emp-nav-tabs"]',
    icon: Plus,
    tagEn: 'Client Onboarding · تسجيل عميل',
    tagAr: 'إضافة عميل · إصدار عقد جديد',
    titleEn: '5. "+ Add New Client" Contract Setup Button',
    titleAr: '٥. زر "+ تسجيل عميل وعقد جديد"',
    buttonNameEn: 'Register Client Button',
    buttonNameAr: 'زر تسجيل منشأة جديدة وإصدار العقد',
    whatItMakesEn: 'Launches the comprehensive client onboarding form to register commercial food establishments, input grease trap capacity, set municipal cycles, and issue signed contracts.',
    whatItMakesAr: 'يفتح نموذج تسجيل المطاعم الجديدة، وتحديد سعة وأبعاد مصائد الدهون، وضبط دورات الشفط المعتمدة لدى البلدية، وإصدار عقود الخدمة الرسمية.',
    preferredPlacement: 'bottom'
  }
];

export default function AppTourModal({
  isOpen,
  onClose,
  role,
  language = 'ar',
  isForceReplay = false
}: AppTourModalProps) {
  const [currentStep, setCurrentStep] = useState(0);
  const [rememberDevice, setRememberDevice] = useState(true);
  const [targetRect, setTargetRect] = useState<DOMRect | null>(null);
  const [cardCoords, setCardCoords] = useState<{ x: number; y: number; placement: 'top' | 'bottom' }>({
    x: 20,
    y: 100,
    placement: 'bottom'
  });
  const [isElementResolved, setIsElementResolved] = useState(false);

  // Active step list according to role
  const steps: TourStep[] = 
    role === 'client' 
      ? CLIENT_STEPS 
      : role === 'employee' 
      ? EMPLOYEE_STEPS 
      : GUEST_STEPS;

  const currentStepData = steps[currentStep] || steps[0];
  const isFirstStep = currentStep === 0;
  const isLastStep = currentStep === steps.length - 1;

  // Measure and position calculations
  const updateTargetPosition = useCallback(() => {
    if (!isOpen || !currentStepData) return;

    let targetEl = document.querySelector(currentStepData.targetSelector);
    if (!targetEl && currentStepData.fallbackSelector) {
      targetEl = document.querySelector(currentStepData.fallbackSelector);
    }

    if (targetEl) {
      setIsElementResolved(true);
      const rect = targetEl.getBoundingClientRect();
      setTargetRect(rect);

      // Card dimensions calculation
      const cardWidth = Math.min(460, window.innerWidth - 32);
      const cardEstimatedHeight = 440;

      // Determine placement (top vs bottom)
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;

      let placement: 'top' | 'bottom' = 'bottom';
      let cardY = rect.bottom + 16;

      if (spaceBelow < cardEstimatedHeight && spaceAbove > cardEstimatedHeight) {
        placement = 'top';
        cardY = rect.top - cardEstimatedHeight - 16;
      } else if (spaceBelow < cardEstimatedHeight && spaceAbove < cardEstimatedHeight) {
        // If neither has ample space, clamp inside screen viewport
        placement = spaceBelow > spaceAbove ? 'bottom' : 'top';
        cardY = Math.max(16, Math.min(window.innerHeight - cardEstimatedHeight - 16, rect.bottom + 16));
      }

      // Center card horizontally around target center, clamped to viewport padding
      const targetCenterX = rect.left + rect.width / 2;
      let cardX = targetCenterX - cardWidth / 2;
      cardX = Math.max(16, Math.min(window.innerWidth - cardWidth - 16, cardX));

      setCardCoords({
        x: Math.round(cardX),
        y: Math.max(12, Math.round(cardY)),
        placement
      });
    } else {
      // Element not in DOM yet (e.g. mobile hidden or collapsed)
      setIsElementResolved(false);
      const cardWidth = Math.min(460, window.innerWidth - 32);
      setCardCoords({
        x: Math.max(16, (window.innerWidth - cardWidth) / 2),
        y: Math.max(30, (window.innerHeight - 440) / 2),
        placement: 'bottom'
      });
    }
  }, [isOpen, currentStepData]);

  // When step changes, scroll target element into viewport center
  useEffect(() => {
    if (!isOpen || !currentStepData) return;

    const timer = setTimeout(() => {
      let targetEl = document.querySelector(currentStepData.targetSelector);
      if (!targetEl && currentStepData.fallbackSelector) {
        targetEl = document.querySelector(currentStepData.fallbackSelector);
      }

      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
      }

      // Re-measure after smooth scroll tick
      setTimeout(updateTargetPosition, 250);
    }, 60);

    return () => clearTimeout(timer);
  }, [isOpen, currentStep, currentStepData, updateTargetPosition]);

  // Listen to window scroll & resize events
  useEffect(() => {
    if (!isOpen) return;

    updateTargetPosition();
    const handleScrollResize = () => {
      requestAnimationFrame(updateTargetPosition);
    };

    window.addEventListener('resize', handleScrollResize);
    window.addEventListener('scroll', handleScrollResize, { passive: true });

    return () => {
      window.removeEventListener('resize', handleScrollResize);
      window.removeEventListener('scroll', handleScrollResize);
    };
  }, [isOpen, updateTargetPosition]);

  // Reset step on open
  useEffect(() => {
    if (isOpen) {
      setCurrentStep(0);
    }
  }, [isOpen]);

  const handleSkip = () => {
    if (rememberDevice) {
      saveDeviceTourRemembered(role);
    }
    onClose();
  };

  const handleComplete = () => {
    if (rememberDevice) {
      saveDeviceTourRemembered(role);
    }
    onClose();
  };

  if (!isOpen) return null;

  const Icon = currentStepData.icon || HelpCircle;

  // Spotlight dimensions with generous padding
  const pad = 8;
  const spotX = targetRect ? Math.max(0, targetRect.left - pad) : 0;
  const spotY = targetRect ? Math.max(0, targetRect.top - pad) : 0;
  const spotWidth = targetRect ? targetRect.width + pad * 2 : 0;
  const spotHeight = targetRect ? targetRect.height + pad * 2 : 0;

  return (
    <div className="fixed inset-0 z-[9990] select-none no-print">
      {/* 1. Fullscreen SVG Cutout Backdrop */}
      <svg 
        className="fixed inset-0 w-full h-full pointer-events-auto"
        style={{ zIndex: 9991 }}
        onClick={handleSkip}
      >
        <defs>
          <mask id="spotlight-mask">
            {/* White covers entire viewport (visible mask area) */}
            <rect width="100%" height="100%" fill="white" />
            {/* Black cutout creates transparent hole for the spotlighted button */}
            {isElementResolved && targetRect && (
              <rect
                x={spotX}
                y={spotY}
                width={spotWidth}
                height={spotHeight}
                rx="14"
                fill="black"
              />
            )}
          </mask>
        </defs>

        {/* Darkened Backdrop Overlay */}
        <rect
          width="100%"
          height="100%"
          fill="#020617"
          opacity="0.80"
          mask="url(#spotlight-mask)"
        />

        {/* Glowing Cutout Border around highlighted button */}
        {isElementResolved && targetRect && (
          <>
            <rect
              x={spotX}
              y={spotY}
              width={spotWidth}
              height={spotHeight}
              rx="14"
              fill="none"
              stroke="#06b6d4"
              strokeWidth="2.5"
              className="animate-pulse"
              style={{
                filter: 'drop-shadow(0 0 14px rgba(6, 182, 212, 0.8))'
              }}
            />
            {/* Outer halo accent */}
            <rect
              x={spotX - 3}
              y={spotY - 3}
              width={spotWidth + 6}
              height={spotHeight + 6}
              rx="16"
              fill="none"
              stroke="#6366f1"
              strokeWidth="1.5"
              opacity="0.6"
            />
          </>
        )}
      </svg>

      {/* 2. Floating Callout Card (Textbox next to the button) */}
      <div
        className="fixed z-[9995] pointer-events-auto transition-all duration-300 ease-out"
        style={{
          left: `${cardCoords.x}px`,
          top: `${cardCoords.y}px`,
          width: 'min(460px, calc(100vw - 32px))'
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Animated Arrow pointing toward button */}
        {isElementResolved && targetRect && (
          <div
            className={`absolute left-1/2 -translate-x-1/2 w-0 h-0 border-x-8 border-x-transparent z-10 transition-all ${
              cardCoords.placement === 'bottom'
                ? '-top-2.5 border-b-8 border-b-slate-900'
                : '-bottom-2.5 border-t-8 border-t-slate-900'
            }`}
          />
        )}

        {/* Callout Card Container */}
        <div className="bg-slate-900/98 backdrop-blur-xl border border-slate-700/90 rounded-3xl shadow-2xl overflow-hidden ring-1 ring-cyan-500/30 flex flex-col max-h-[85vh]">
          {/* Top Header Bar with High-Visibility Skip Button */}
          <div className="p-3.5 sm:p-4 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between gap-2.5 shrink-0">
            {/* Left: Step Badge */}
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1 rounded-full text-[10px] font-mono font-black uppercase tracking-wider bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">
                Step {currentStep + 1} of {steps.length} · خطوة {currentStep + 1} من {steps.length}
              </span>
              <span className="text-[10px] text-slate-400 hidden sm:inline font-bold">
                {currentStepData.tagEn}
              </span>
            </div>

            {/* Right: THE MOST VISIBLE SKIP BUTTON IN COLOR */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSkip}
                className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-amber-400 via-amber-500 to-orange-500 hover:from-amber-300 hover:to-orange-400 text-slate-950 font-black text-xs uppercase tracking-wider shadow-lg shadow-amber-500/40 border border-amber-300 ring-2 ring-amber-400/50 hover:scale-[1.03] active:scale-95 transition-all cursor-pointer flex items-center gap-1.5"
                title="Skip this walkthrough and remember on device"
              >
                <Zap className="w-3.5 h-3.5 fill-slate-950 text-slate-950" />
                <span>Skip Tour · تخطي</span>
              </button>

              {/* Close Icon Button */}
              <button
                type="button"
                onClick={handleSkip}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                title="Close Walkthrough"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Main Content Body (Stacked Bilingual Sections) */}
          <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
            {/* Active Target Button Identification */}
            <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-cyan-950/40 border border-cyan-500/30 text-cyan-300 text-xs font-black">
              <Icon className="w-4 h-4 shrink-0 text-cyan-400" />
              <div className="truncate">
                <span className="text-[10px] uppercase tracking-wider text-cyan-400/80 block">
                  HIGHLIGHTED BUTTON · الزر المحدد في الشاشة:
                </span>
                <span className="text-white font-extrabold">{currentStepData.buttonNameEn}</span>
                <span className="text-slate-400 mx-1.5">|</span>
                <span className="text-cyan-200" dir="rtl">{currentStepData.buttonNameAr}</span>
              </div>
            </div>

            {/* SECTION 1: ENGLISH (Top) */}
            <div className="space-y-1.5 text-left">
              <div className="flex items-center gap-1.5 text-[10px] font-mono font-black uppercase tracking-wider text-indigo-400">
                <span className="w-2 h-2 rounded-full bg-indigo-500"></span>
                <span>WHAT THIS BUTTON DOES (ENGLISH)</span>
              </div>
              <h3 className="text-sm font-black text-white leading-tight">
                {currentStepData.titleEn}
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed bg-slate-950/60 p-3 rounded-xl border border-slate-800/80">
                {currentStepData.whatItMakesEn}
              </p>
            </div>

            {/* Subtle Glowing Divider */}
            <div className="relative py-1">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-slate-700/80"></div>
              </div>
              <div className="relative flex justify-center text-[9px] uppercase tracking-widest font-mono">
                <span className="bg-slate-900 px-3 text-slate-400">
                  Bilingual Copy · الشرح باللغتين
                </span>
              </div>
            </div>

            {/* SECTION 2: ARABIC (Stacked directly below, RTL) */}
            <div className="space-y-1.5 text-right" dir="rtl">
              <div className="flex items-center gap-1.5 text-[10px] font-mono font-black uppercase tracking-wider text-emerald-400 justify-start">
                <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                <span>وظيفة هذا الزر وما يقوم به (باللغة العربية)</span>
              </div>
              <h3 className="text-sm font-black text-white leading-tight">
                {currentStepData.titleAr}
              </h3>
              <p className="text-xs text-slate-200 leading-relaxed bg-slate-950/60 p-3 rounded-xl border border-slate-800/80">
                {currentStepData.whatItMakesAr}
              </p>
            </div>

            {/* Device Memory Checkbox Banner */}
            <div className="p-2.5 rounded-xl bg-slate-950/80 border border-slate-800 flex items-center justify-between gap-3 text-xs">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberDevice}
                  onChange={(e) => setRememberDevice(e.target.checked)}
                  className="w-4 h-4 rounded text-amber-500 focus:ring-amber-400 bg-slate-900 border-slate-700 cursor-pointer"
                />
                <span className="text-[11px] font-bold text-slate-300 flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5 text-amber-400" />
                  <span>
                    Remember this device (never auto-popup again) · حفظ الجهاز
                  </span>
                </span>
              </label>

              <span className="text-[9px] font-mono text-slate-400 hidden sm:inline">
                Replay in Settings
              </span>
            </div>
          </div>

          {/* Footer Controls: Back, Dots, Next/Finish, and Primary Amber Skip */}
          <div className="px-4 py-3 bg-slate-950 border-t border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
            {/* Step Dots */}
            <div className="flex items-center gap-1.5 order-2 sm:order-1">
              {steps.map((st, idx) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setCurrentStep(idx)}
                  className={`h-2 rounded-full transition-all cursor-pointer ${
                    currentStep === idx
                      ? 'w-6 bg-cyan-400 shadow-md shadow-cyan-400/40'
                      : 'w-2 bg-slate-700 hover:bg-slate-500'
                  }`}
                  title={`Step ${idx + 1}`}
                  aria-label={`Step ${idx + 1}`}
                />
              ))}
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-2 w-full sm:w-auto justify-end order-1 sm:order-2">
              {/* Back Button */}
              {!isFirstStep && (
                <button
                  type="button"
                  onClick={() => setCurrentStep((prev) => Math.max(0, prev - 1))}
                  className="px-3 py-2 rounded-xl text-xs font-bold text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 transition cursor-pointer flex items-center gap-1"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Back · السابق</span>
                </button>
              )}

              {/* Next / Finish Button */}
              {isLastStep ? (
                <button
                  type="button"
                  onClick={handleComplete}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-indigo-600 hover:from-emerald-400 hover:to-indigo-500 text-white font-black text-xs uppercase tracking-wider transition cursor-pointer shadow-md flex items-center gap-1.5 active:scale-95"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Finish Tour · إنهاء الجولة</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setCurrentStep((prev) => Math.min(steps.length - 1, prev + 1))}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-black text-xs uppercase tracking-wider transition cursor-pointer shadow-md flex items-center gap-1.5 active:scale-95"
                >
                  <span>Next · التالي</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}

              {/* High-Visibility Amber Skip Button in Footer */}
              <button
                type="button"
                onClick={handleSkip}
                className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-amber-400 via-amber-500 to-orange-500 hover:from-amber-300 hover:to-orange-400 text-slate-950 font-black text-xs uppercase tracking-wider shadow-lg shadow-amber-500/40 border border-amber-300 ring-2 ring-amber-400/50 hover:scale-[1.02] active:scale-95 transition-all cursor-pointer flex items-center gap-1 shrink-0"
              >
                <span>Skip · تخطي</span>
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
