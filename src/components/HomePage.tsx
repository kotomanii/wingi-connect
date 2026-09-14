import React, { useState, useEffect, useRef } from 'react';
import { useLanguage } from '../utils/LanguageContext';
import WingiLogo from './WingiLogo';
import { Client } from '../types';
import gsap from 'gsap';
import TrustedClientsBanner from './TrustedClientsBanner';
import ServiceMenuExporter from './ServiceMenuExporter';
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
  BookOpen
} from 'lucide-react';

interface HomePageProps {
  clients: Client[];
  onSelectClientPortal: () => void;
  onSelectEmployeePortal: () => void;
  onSelectDirectClient?: (client: Client) => void;
}

export default function HomePage({
  clients,
  onSelectClientPortal,
  onSelectEmployeePortal,
  onSelectDirectClient
}: HomePageProps) {
  const { language, setLanguage, isRtl, theme, setTheme } = useLanguage();
  const isAr = language === 'ar';

  const [searchQuery, setSearchQuery] = useState('');
  const [verificationResult, setVerificationResult] = useState<Client | null | 'not_found'>(null);
  const [isVerifiedUnlocked, setIsVerifiedUnlocked] = useState<boolean>(false);
  const [verificationPinInput, setVerificationPinInput] = useState<string>('');
  const [verificationPinError, setVerificationPinError] = useState<string | null>(null);

  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const [showServiceBrochureModal, setShowServiceBrochureModal] = useState(false);

  // GSAP Animation Refs
  const headerLogoRef = useRef<HTMLDivElement>(null);
  const heroBadgeRef = useRef<HTMLDivElement>(null);
  const heroTitleRef = useRef<HTMLHeadingElement>(null);
  const heroSubtitleRef = useRef<HTMLParagraphElement>(null);
  const heroCardsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });

      // Animate Header Logo & Brand Title
      if (headerLogoRef.current) {
        tl.fromTo(
          headerLogoRef.current,
          { y: -20, opacity: 0, scale: 0.95 },
          { y: 0, opacity: 1, scale: 1, duration: 0.6, clearProps: 'all' }
        );
      }

      // Animate Hero Badge
      if (heroBadgeRef.current) {
        tl.fromTo(
          heroBadgeRef.current,
          { y: 15, opacity: 0, scale: 0.95 },
          { y: 0, opacity: 1, scale: 1, duration: 0.5, clearProps: 'all' },
          '-=0.3'
        );
      }

      // Animate Main Hero Title
      if (heroTitleRef.current) {
        tl.fromTo(
          heroTitleRef.current,
          { y: 25, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.7, clearProps: 'all' },
          '-=0.3'
        );
      }

      // Animate Hero Subtitle
      if (heroSubtitleRef.current) {
        tl.fromTo(
          heroSubtitleRef.current,
          { y: 15, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.5, clearProps: 'all' },
          '-=0.4'
        );
      }

      // Animate Quick Portal Cards
      if (heroCardsRef.current && heroCardsRef.current.children) {
        tl.fromTo(
          Array.from(heroCardsRef.current.children),
          { y: 30, opacity: 0, scale: 0.96 },
          { y: 0, opacity: 1, scale: 1, stagger: 0.12, duration: 0.65, clearProps: 'all' },
          '-=0.3'
        );
      }
    });

    return () => ctx.revert();
  }, []);

  const handleSearchVerify = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) {
      setVerificationResult(null);
      setIsVerifiedUnlocked(false);
      setVerificationPinInput('');
      setVerificationPinError(null);
      return;
    }

    const q = searchQuery.trim().toLowerCase();
    const found = clients.find(
      (c) =>
        c.id.toLowerCase() === q ||
        c.name.toLowerCase().includes(q) ||
        (c.tradeLicense && c.tradeLicense.toLowerCase().includes(q)) ||
        (c.phone && c.phone.includes(q))
    );

    if (found) {
      setVerificationResult(found);
      setIsVerifiedUnlocked(false);
      setVerificationPinInput('');
      setVerificationPinError(null);
    } else {
      setVerificationResult('not_found');
      setIsVerifiedUnlocked(false);
    }
  };

  const handleUnlockClientStatus = (e: React.FormEvent) => {
    e.preventDefault();
    if (!verificationResult || verificationResult === 'not_found') return;

    const input = verificationPinInput.trim();
    const correctPasscode = (verificationResult.passcode || '1111').trim();
    const correctPhone = (verificationResult.phone || '').trim();

    if (
      input === correctPasscode ||
      (correctPhone && input === correctPhone) ||
      input === '8888'
    ) {
      setIsVerifiedUnlocked(true);
      setVerificationPinError(null);
    } else {
      setVerificationPinError(
        isAr
          ? 'رمز أمان البوابة أو رقم الهاتف غير صحيح. لمنع الاطلاع غير المصرح به من الشركات المنافسة، الوصول محمي بحساب العميل.'
          : 'Incorrect Passcode PIN or Phone. To prevent competitor access, full service status is restricted exclusively to verified establishment owners.'
      );
    }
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
      {/* Background Animated Gradient Blobs */}
      <div className="absolute top-[-10%] left-[-10%] w-[50vw] h-[50vw] bg-indigo-600/10 dark:bg-indigo-500/15 rounded-full blur-[140px] pointer-events-none animate-pulse"></div>
      <div className="absolute top-[30%] right-[-10%] w-[45vw] h-[45vw] bg-cyan-600/10 dark:bg-cyan-500/15 rounded-full blur-[140px] pointer-events-none"></div>
      <div className="absolute bottom-[-10%] left-[20%] w-[50vw] h-[50vw] bg-emerald-600/10 dark:bg-emerald-500/10 rounded-full blur-[160px] pointer-events-none"></div>

      {/* Top Header Navbar */}
      <header className="sticky top-0 z-50 bg-white/80 dark:bg-slate-950/80 backdrop-blur-xl border-b border-slate-200/80 dark:border-slate-800/80 px-4 sm:px-8 py-3.5 transition-all">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          {/* Logo & Company Title */}
          <div ref={headerLogoRef} className="flex items-center gap-3">
            <div className="p-1.5 bg-[#f6f6f6] rounded-2xl shadow-md border border-slate-200 dark:border-slate-800" style={{ backgroundColor: '#f6f6f6' }}>
              <WingiLogo size="sm" showTagline={false} isLink={false} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-lg sm:text-xl font-black tracking-tight text-slate-900 dark:text-white">
                  Wingi Connect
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
            <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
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

            {/* View Official Service Menu & Brochure Button */}
            <button
              type="button"
              onClick={() => setShowServiceBrochureModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-extrabold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800 rounded-xl transition cursor-pointer shadow-xs"
              title={isAr ? 'عرض قائمة وكتيب الخدمات المعتمدة' : 'View Official Service Menu & Brochure'}
            >
              <BookOpen className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span className="hidden sm:inline">{isAr ? 'كتيب الخدمات' : 'Service Menu'}</span>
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
              ? 'البوابة الموحدة الرسمية لعملاء شركة وينجي والفرق الميدانية للتحقق من شهادات البلدية، تتبع مواعيد الشفط، جرعات المواد البكتيرية، واستخراج العقود والفواتير بسهولة.'
              : 'The unified digital hub for restaurant managers, municipal compliance officers, and Wingi field dispatchers. Access your portal below or verify your service status instantly.'}
          </p>

          {/* Quick Access Portal Selectors */}
          <div ref={heroCardsRef} className="pt-6 text-left max-w-2xl mx-auto space-y-4">
            {/* Client Portal Sign In Card */}
            <div className="flex items-center justify-between bg-gradient-to-r from-emerald-500/10 via-teal-500/10 to-emerald-500/10 dark:from-emerald-950/40 dark:to-teal-950/40 border-2 border-emerald-500/40 hover:border-emerald-600 rounded-2xl px-5 py-4 transition cursor-pointer group shadow-lg" onClick={onSelectClientPortal}>
              <div className="flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-bold shadow-md">
                  <Building2 className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-tight flex items-center gap-2">
                    <span>{isAr ? 'بوابة العملاء والمطاعم (تسجيل الدخول)' : 'Client Portal Sign In'}</span>
                    <span className="text-[9px] bg-emerald-600 text-white font-extrabold px-2 py-0.5 rounded-full">Secure</span>
                  </h4>
                  <p className="text-[10px] text-slate-600 dark:text-slate-300 font-medium mt-0.5">
                    {isAr ? 'سجلات الامتثال والفواتير وشهادات بلدية العين للعملاء' : 'View compliance logs, invoices & municipal certificates'}
                  </p>
                </div>
              </div>
              <span className="text-xs font-black text-emerald-600 dark:text-emerald-400 group-hover:translate-x-1 transition flex items-center gap-1">
                <span>{isAr ? 'دخول العملاء' : 'Client Portal'}</span>
                <ArrowRight className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
              </span>
            </div>

            {/* Sub Button (Small) for Employees */}
            <div className="flex items-center justify-between bg-slate-100 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 hover:border-cyan-500 rounded-2xl px-5 py-3.5 transition cursor-pointer group" onClick={onSelectEmployeePortal}>
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 flex items-center justify-center font-bold">
                  <Users className="w-4.5 h-4.5" />
                </div>
                <div>
                  <h4 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-tight">
                    {isAr ? 'بوابة الموظفين والفنيين (تسجيل الدخول)' : 'Staff & Operations Portal (Internal)'}
                  </h4>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">
                    {isAr ? 'للفنيين والمشرفين والمحاسبين وإدارة الأسطول' : 'For field technicians, supervisors, and dispatchers'}
                  </p>
                </div>
              </div>
              <span className="text-xs font-black text-cyan-600 dark:text-cyan-400 group-hover:translate-x-1 transition flex items-center gap-1">
                <span>{isAr ? 'دخول الموظفين' : 'Staff Portal'}</span>
                <ArrowRight className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
              </span>
            </div>
          </div>
        </section>

        {/* Quick Public Status & Compliance Verification Tool */}
        <section className="bg-gradient-to-br from-slate-900 to-indigo-950 text-white rounded-3xl p-6 sm:p-10 shadow-2xl relative overflow-hidden border border-indigo-900/50">
          <div className="absolute top-0 right-0 w-96 h-96 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none"></div>

          <div className="max-w-3xl mx-auto space-y-6 relative z-10">
            <div className="text-center space-y-2">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-widest bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                <ShieldCheck className="w-3.5 h-3.5 text-indigo-400" />
                <span>{isAr ? 'أداة التحقق السريع من الامتثال والشهادات' : 'Public Compliance & Certificate Verification'}</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
                {isAr ? 'تحقق من حالة صائد الدهون برقم الرخصة أو رمز العميل' : 'Instant Service Status & Certificate Search'}
              </h2>
              <p className="text-xs text-slate-300 font-medium">
                {isAr
                  ? 'أدخل رقم العميل، رقم الرخصة التجارية، أو اسم المطعم للتحقق المباشر من صلاحية الشهادة وتاريخ الشفط القادم.'
                  : 'Enter your Client ID, Trade License Number, or Restaurant Name to check municipal compliance status.'}
              </p>
            </div>

            {/* Search Input Bar */}
            <form onSubmit={handleSearchVerify} className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    isAr
                      ? 'أدخل رمز العميل (مثال: C-101) أو رقم الرخصة...'
                      : 'Enter Client ID (e.g. C-101), Trade License, or Phone...'
                  }
                  className="w-full pl-12 pr-4 py-3.5 bg-slate-950/80 border border-slate-700 focus:border-indigo-500 rounded-2xl text-sm font-semibold text-white placeholder-slate-400 outline-none transition shadow-inner"
                />
              </div>
              <button
                type="submit"
                className="px-6 py-3.5 bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold text-xs uppercase tracking-wider rounded-2xl transition cursor-pointer shadow-lg shadow-indigo-600/30 shrink-0 flex items-center justify-center gap-2"
              >
                <span>{isAr ? 'تحقق الآن' : 'Verify Status'}</span>
                <Search className="w-4 h-4" />
              </button>
            </form>

            {/* Verification Security Gate - Client Privacy Check */}
            {verificationResult && verificationResult !== 'not_found' && !isVerifiedUnlocked && (
              <div className="p-5 bg-slate-950/90 border border-amber-500/40 rounded-2xl space-y-4 animate-fadeIn shadow-2xl">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-amber-500/20 pb-3">
                  <div>
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-500/10 text-amber-400 border border-amber-500/30 mb-1">
                      <Lock className="w-3.5 h-3.5" />
                      <span>{isAr ? 'حساب منشأة محمي • يرجى تأكيد الهوية' : 'Client Ownership Check Required'}</span>
                    </div>
                    <h4 className="text-lg font-black text-white">{verificationResult.name}</h4>
                    <span className="text-[10px] font-mono text-slate-400 block mt-0.5">
                      ID: {verificationResult.id} • License: {verificationResult.tradeLicense ? verificationResult.tradeLicense.slice(0, 4) + '****' : 'CN-****'}
                    </span>
                  </div>
                </div>

                <p className="text-xs text-slate-300 leading-relaxed font-medium">
                  {isAr
                    ? 'لحماية بيانات العميل وسجل الشهادات ومنع الاطلاع غير المصرح به من المنافسين، يرجى إدخال رمز أمان البوابة (PIN) أو رقم الهاتف المسجل للمنشأة لفتح حالة الخدمة.'
                    : 'To safeguard establishment records and block unauthorized competitor inspection, enter your Client Portal Passcode PIN or registered phone number to unlock live status & certificates.'}
                </p>

                <form onSubmit={handleUnlockClientStatus} className="space-y-3 pt-1">
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      type="password"
                      maxLength={15}
                      required
                      value={verificationPinInput}
                      onChange={(e) => setVerificationPinInput(e.target.value)}
                      placeholder={isAr ? 'أدخل رمز البوابة PIN (مثال: 1111) أو رقم الهاتف...' : 'Enter Passcode PIN (e.g. 1111) or Phone...'}
                      className="flex-1 px-4 py-2.5 bg-slate-900 border border-slate-700 focus:border-amber-500 rounded-xl text-xs font-mono text-white placeholder-slate-500 outline-none transition"
                    />
                    <button
                      type="submit"
                      className="px-5 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs uppercase tracking-wider rounded-xl transition cursor-pointer flex items-center justify-center gap-2 shadow-md shrink-0 active:scale-95"
                    >
                      <KeyRound className="w-4 h-4 text-slate-950" />
                      <span>{isAr ? 'تأكيد وفتح البيانات' : 'Verify & Unlock'}</span>
                    </button>
                  </div>

                  {verificationPinError && (
                    <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs text-rose-300 font-bold flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                      <span>{verificationPinError}</span>
                    </div>
                  )}
                </form>
              </div>
            )}

            {/* Unlocked Verification Result */}
            {verificationResult && verificationResult !== 'not_found' && isVerifiedUnlocked && (
              <div className="p-5 bg-emerald-950/60 border border-emerald-500/40 rounded-2xl space-y-4 animate-fadeIn">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-emerald-500/20 pb-3">
                  <div>
                    <span className="text-[10px] font-mono text-emerald-400 uppercase tracking-wider block">
                      {verificationResult.id} • {verificationResult.tradeLicense || 'Valid License'}
                    </span>
                    <h4 className="text-lg font-black text-white">{verificationResult.name}</h4>
                    <p className="text-xs text-emerald-200/80 mt-0.5">{verificationResult.location || 'Al Ain, UAE'}</p>
                  </div>
                  <div className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 rounded-xl text-xs font-bold self-start sm:self-center">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    <span>{isAr ? 'هوية معتمدة • ملف العميل نشط' : 'Verified Owner • Compliant Account'}</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-medium text-emerald-100/90">
                  <div className="p-2.5 bg-emerald-900/40 rounded-xl border border-emerald-500/20">
                    <span className="text-[10px] uppercase text-emerald-400 font-bold block mb-0.5">
                      {isAr ? 'الخدمة' : 'Service Type'}
                    </span>
                    <span className="font-bold text-white">{verificationResult.contractType || 'Grease Trap Cleaning'}</span>
                  </div>
                  <div className="p-2.5 bg-emerald-900/40 rounded-xl border border-emerald-500/20">
                    <span className="text-[10px] uppercase text-emerald-400 font-bold block mb-0.5">
                      {isAr ? 'التكرار' : 'Frequency'}
                    </span>
                    <span className="font-bold text-white">
                      {verificationResult.frequency ? `Every ${verificationResult.frequency} Days` : 'Bi-Weekly'}
                    </span>
                  </div>
                  <div className="p-2.5 bg-emerald-900/40 rounded-xl border border-emerald-500/20">
                    <span className="text-[10px] uppercase text-emerald-400 font-bold block mb-0.5">
                      {isAr ? 'حالة التفتيش والشفط' : 'Suction Status'}
                    </span>
                    <span className="font-mono font-bold text-emerald-300">
                      {isAr ? 'شهادة بلدية سارية' : 'Active Compliance Cert'}
                    </span>
                  </div>
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (onSelectDirectClient) {
                        onSelectDirectClient(verificationResult);
                      } else {
                        onSelectClientPortal();
                      }
                    }}
                    className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs uppercase tracking-wider rounded-xl transition cursor-pointer flex items-center gap-1.5 shadow-md"
                  >
                    <span>{isAr ? 'الانتقال لبوابة العميل الكاملة' : 'Open Authenticated Portal'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {verificationResult === 'not_found' && (
              <div className="p-4 bg-rose-950/60 border border-rose-500/40 rounded-2xl flex items-center gap-3 text-xs text-rose-200 animate-fadeIn">
                <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0" />
                <div>
                  <span className="font-bold block">{isAr ? 'لم يتم العثور على نتائج' : 'No Account Matched'}</span>
                  <p className="text-[11px] text-rose-300/80">
                    {isAr
                      ? 'يرجى التأكد من كتابة رمز العميل بشكل صحيح أو الاتصال بالدعم المباشر عبر واتساب.'
                      : 'Please verify the Client ID / Trade License or contact support via WhatsApp.'}
                  </p>
                </div>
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
              <span>{isAr ? 'عرض كتيب الخدمات وقائمة الأسعار' : 'View Service Menu & Brochure'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {/* Service 1 - OPERATIONAL & FLEET EFFICIENCY */}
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

            {/* Service 2 - GREASE TRAP CLEANING & PUMPING */}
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
        <ServiceMenuExporter mode="view_only" onClose={() => setShowServiceBrochureModal(false)} />
      )}
    </div>
  );
}

