import React, { useState, useEffect } from 'react';
import { 
  Layout, 
  Sparkles, 
  Palette, 
  Type, 
  Megaphone, 
  Plus, 
  Trash2, 
  Edit3, 
  Save, 
  RotateCcw, 
  Eye, 
  Check, 
  AlertCircle, 
  Sliders, 
  Layers,
  HelpCircle,
  FileText,
  Building
} from 'lucide-react';

export interface CustomBanner {
  id: string;
  titleEn: string;
  titleAr: string;
  messageEn: string;
  messageAr: string;
  type: 'info' | 'warning' | 'emergency' | 'success';
  isActive: boolean;
  targetTab?: string;
}

export interface CustomLayoutCard {
  id: string;
  titleEn: string;
  titleAr: string;
  descriptionEn: string;
  descriptionAr: string;
  iconName: string;
  accentColor: 'indigo' | 'emerald' | 'amber' | 'blue' | 'purple' | 'rose';
  linkTab?: string;
  isActive: boolean;
}

export interface AppBrandingConfig {
  companyNameEn: string;
  companyNameAr: string;
  companySubtitleEn: string;
  companySubtitleAr: string;
  trnNumber: string;
  emergencyHotline: string;
  licenseNumber: string;
  primaryAccent: 'indigo' | 'emerald' | 'amber' | 'blue' | 'purple';
  uiDensity: 'comfortable' | 'compact';
}

const DEFAULT_BRANDING: AppBrandingConfig = {
  companyNameEn: 'WINGI For Grease Traps Cleaning & Wastes Removal L.L.C -S.P.C',
  companyNameAr: 'وينجي لتنظيف مصائد الدهون وإزالة النفايات ذ.م.م - ش.ش.و',
  companySubtitleEn: 'Smart Environmental & Waste Solutions',
  companySubtitleAr: 'الحلول الذكية للبيئة وإدارة النفايات والمصارف',
  trnNumber: '100483928100003',
  emergencyHotline: '+971 50 123 4567',
  licenseNumber: 'CN-4938210',
  primaryAccent: 'indigo',
  uiDensity: 'comfortable'
};

const DEFAULT_BANNERS: CustomBanner[] = [
  {
    id: 'banner-1',
    titleEn: 'Al Ain Municipality Compliance Active',
    titleAr: 'تطبيق اشتراطات ومعايير بلدية مدينة العين',
    messageEn: 'All grease trap suction operations must adhere to municipal disposal log recording.',
    messageAr: 'يجب تدوين كافة عمليات الشفط والتفريغ في السجل المطبوع المعتمد لدى بلدية العين.',
    type: 'info',
    isActive: true,
    targetTab: 'all'
  }
];

const DEFAULT_CARDS: CustomLayoutCard[] = [
  {
    id: 'card-1',
    titleEn: 'Al Ain Municipality Log Book',
    titleAr: 'سجل بلدية العين المطبوع',
    descriptionEn: 'Instant printable grease trap maintenance & suction logbook for client sites.',
    descriptionAr: 'طباعة فورية لسجل صيانة وتفريغ مصائد الدهون المعتمد لتسليمه للمنشآت.',
    iconName: 'FileText',
    accentColor: 'emerald',
    linkTab: 'schedules',
    isActive: true
  },
  {
    id: 'card-2',
    titleEn: 'Official Tax Invoices & Field Vouchers',
    titleAr: 'الفواتير الضريبية وإيصالات التحصيل',
    descriptionEn: 'Standardized FTA TRN 100483928100003 certified invoices with QR verification.',
    descriptionAr: 'فواتير رسمية معتمدة برقم ضريبي موحد وختم التحقق الرقمي الذكي.',
    iconName: 'Building',
    accentColor: 'indigo',
    linkTab: 'accounting',
    isActive: true
  }
];

interface AppLayoutStudioProps {
  language?: 'en' | 'ar';
}

export const AppLayoutStudio: React.FC<AppLayoutStudioProps> = ({ language = 'ar' }) => {
  const isAr = language === 'ar';

  // Branding state
  const [branding, setBranding] = useState<AppBrandingConfig>(() => {
    try {
      const saved = localStorage.getItem('wingi_app_branding_config');
      return saved ? JSON.parse(saved) : DEFAULT_BRANDING;
    } catch {
      return DEFAULT_BRANDING;
    }
  });

  // Banners state
  const [banners, setBanners] = useState<CustomBanner[]>(() => {
    try {
      const saved = localStorage.getItem('wingi_app_custom_banners');
      return saved ? JSON.parse(saved) : DEFAULT_BANNERS;
    } catch {
      return DEFAULT_BANNERS;
    }
  });

  // Custom layout cards state
  const [cards, setCards] = useState<CustomLayoutCard[]>(() => {
    try {
      const saved = localStorage.getItem('wingi_app_custom_cards');
      return saved ? JSON.parse(saved) : DEFAULT_CARDS;
    } catch {
      return DEFAULT_CARDS;
    }
  });

  const [activeSubTab, setActiveSubTab] = useState<'banners' | 'branding' | 'cards' | 'preview'>('banners');
  const [saveSuccess, setSaveSuccess] = useState(false);

  // New banner form state
  const [newBannerTitleEn, setNewBannerTitleEn] = useState('');
  const [newBannerTitleAr, setNewBannerTitleAr] = useState('');
  const [newBannerMsgEn, setNewBannerMsgEn] = useState('');
  const [newBannerMsgAr, setNewBannerMsgAr] = useState('');
  const [newBannerType, setNewBannerType] = useState<'info' | 'warning' | 'emergency' | 'success'>('info');

  // New card form state
  const [newCardTitleEn, setNewCardTitleEn] = useState('');
  const [newCardTitleAr, setNewCardTitleAr] = useState('');
  const [newCardDescEn, setNewCardDescEn] = useState('');
  const [newCardDescAr, setNewCardDescAr] = useState('');
  const [newCardColor, setNewCardColor] = useState<'indigo' | 'emerald' | 'amber' | 'blue' | 'purple' | 'rose'>('indigo');
  const [newCardLink, setNewCardLink] = useState('schedules');

  const handleSaveAll = () => {
    localStorage.setItem('wingi_app_branding_config', JSON.stringify(branding));
    localStorage.setItem('wingi_app_custom_banners', JSON.stringify(banners));
    localStorage.setItem('wingi_app_custom_cards', JSON.stringify(cards));
    
    // Also save legacy TRN key for accounting compatibility
    localStorage.setItem('wingi_setting_company_trn', branding.trnNumber);
    
    // Dispatch custom event to notify App.tsx immediately
    window.dispatchEvent(new Event('wingi_layout_updated'));

    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 3000);
  };

  const handleResetDefaults = () => {
    if (window.confirm(isAr ? 'هل تريد استعادة الإعدادات والتصميم الافتراضي للواجهة؟' : 'Reset all layout and branding customizations to system defaults?')) {
      setBranding(DEFAULT_BRANDING);
      setBanners(DEFAULT_BANNERS);
      setCards(DEFAULT_CARDS);
      localStorage.removeItem('wingi_app_branding_config');
      localStorage.removeItem('wingi_app_custom_banners');
      localStorage.removeItem('wingi_app_custom_cards');
      window.dispatchEvent(new Event('wingi_layout_updated'));
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    }
  };

  const handleAddBanner = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBannerTitleEn.trim() && !newBannerTitleAr.trim()) return;

    const newBanner: CustomBanner = {
      id: `banner-${Date.now()}`,
      titleEn: newBannerTitleEn || 'Notice',
      titleAr: newBannerTitleAr || 'تنبيه',
      messageEn: newBannerMsgEn,
      messageAr: newBannerMsgAr,
      type: newBannerType,
      isActive: true,
      targetTab: 'all'
    };

    const updated = [newBanner, ...banners];
    setBanners(updated);
    localStorage.setItem('wingi_app_custom_banners', JSON.stringify(updated));
    window.dispatchEvent(new Event('wingi_layout_updated'));

    setNewBannerTitleEn('');
    setNewBannerTitleAr('');
    setNewBannerMsgEn('');
    setNewBannerMsgAr('');
  };

  const handleDeleteBanner = (id: string) => {
    const updated = banners.filter(b => b.id !== id);
    setBanners(updated);
    localStorage.setItem('wingi_app_custom_banners', JSON.stringify(updated));
    window.dispatchEvent(new Event('wingi_layout_updated'));
  };

  const handleToggleBanner = (id: string) => {
    const updated = banners.map(b => b.id === id ? { ...b, isActive: !b.isActive } : b);
    setBanners(updated);
    localStorage.setItem('wingi_app_custom_banners', JSON.stringify(updated));
    window.dispatchEvent(new Event('wingi_layout_updated'));
  };

  const handleAddCard = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCardTitleEn.trim() && !newCardTitleAr.trim()) return;

    const newCard: CustomLayoutCard = {
      id: `card-${Date.now()}`,
      titleEn: newCardTitleEn || 'Custom Section',
      titleAr: newCardTitleAr || 'قسم مخصص',
      descriptionEn: newCardDescEn,
      descriptionAr: newCardDescAr,
      iconName: 'Sparkles',
      accentColor: newCardColor,
      linkTab: newCardLink,
      isActive: true
    };

    const updated = [...cards, newCard];
    setCards(updated);
    localStorage.setItem('wingi_app_custom_cards', JSON.stringify(updated));
    window.dispatchEvent(new Event('wingi_layout_updated'));

    setNewCardTitleEn('');
    setNewCardTitleAr('');
    setNewCardDescEn('');
    setNewCardDescAr('');
  };

  const handleDeleteCard = (id: string) => {
    const updated = cards.filter(c => c.id !== id);
    setCards(updated);
    localStorage.setItem('wingi_app_custom_cards', JSON.stringify(updated));
    window.dispatchEvent(new Event('wingi_layout_updated'));
  };

  return (
    <div className="space-y-6 animate-fade-in" dir={isAr ? 'rtl' : 'ltr'}>
      {/* Studio Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-6 sm:p-8 rounded-3xl shadow-xl border border-indigo-900/50 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 bg-indigo-500/20 text-indigo-400 rounded-2xl border border-indigo-500/30">
              <Layout className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-black tracking-tight">
                  {isAr ? 'محرر واستوديو تصميم وتخصيص الواجهات' : 'Operation Hub Layout & Design Studio'}
                </h1>
                <span className="bg-amber-400 text-slate-950 text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md font-mono">
                  EDITOR
                </span>
              </div>
              <p className="text-xs sm:text-sm text-indigo-200/80 font-medium">
                {isAr
                  ? 'أداة الإدارة والتحكم الكامل في تصميم الواجهة، البنرات التنبيهية، الهوية، والبطاقات المخصصة على مستوى التطبيق'
                  : 'Full control editor to add, edit, or delete announcement banners, branding details, and custom layout blocks.'}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleResetDefaults}
            className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-2xl text-xs font-black uppercase tracking-wider transition border border-slate-700 flex items-center gap-2 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>{isAr ? 'استعادة الافتراضي' : 'Reset Defaults'}</span>
          </button>

          <button
            type="button"
            onClick={handleSaveAll}
            className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-2xl text-xs font-black uppercase tracking-wider transition shadow-lg flex items-center gap-2 cursor-pointer border border-emerald-400"
          >
            {saveSuccess ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
            <span>{saveSuccess ? (isAr ? 'تم الحفظ بنجاح!' : 'Saved Successfully!') : (isAr ? 'حفظ وتطبيق التغييرات' : 'Save & Apply')}</span>
          </button>
        </div>
      </div>

      {/* Sub Tab Navigation */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <button
          type="button"
          onClick={() => setActiveSubTab('banners')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer border ${
            activeSubTab === 'banners'
              ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
          }`}
        >
          <Megaphone className="w-4 h-4 text-amber-300" />
          <span>{isAr ? 'البنرات والإعلانات التنبيهية' : 'Announcement Banners'}</span>
          <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded-full font-mono font-bold">
            {banners.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('branding')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer border ${
            activeSubTab === 'branding'
              ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
          }`}
        >
          <Type className="w-4 h-4 text-indigo-300" />
          <span>{isAr ? 'بيانات الهوية والرقم الضريبي' : 'Branding & Legal Info'}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('cards')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer border ${
            activeSubTab === 'cards'
              ? 'bg-indigo-600 text-white border-indigo-600 shadow-md'
              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
          }`}
        >
          <Layers className="w-4 h-4 text-emerald-300" />
          <span>{isAr ? 'البطاقات والأقسام المخصصة' : 'Custom Layout Blocks'}</span>
          <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded-full font-mono font-bold">
            {cards.length}
          </span>
        </button>
      </div>

      {/* VIEW 1: ANNOUNCEMENT BANNERS */}
      {activeSubTab === 'banners' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Create Banner Form */}
          <div className="lg:col-span-1 bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <Plus className="w-5 h-5 text-indigo-600" />
              <h3 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-slate-100">
                {isAr ? 'إضافة بنر تنبيهي جديد' : 'Add New Notice Banner'}
              </h3>
            </div>

            <form onSubmit={handleAddBanner} className="space-y-3.5 text-xs">
              <div className="space-y-1">
                <label className="font-bold text-slate-700 dark:text-slate-300">
                  {isAr ? 'نوع البنر / اللون:' : 'Banner Type / Mood:'}
                </label>
                <select
                  value={newBannerType}
                  onChange={(e) => setNewBannerType(e.target.value as any)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 font-bold"
                >
                  <option value="info">ℹ️ {isAr ? 'معلوماتي (أزرق - Info)' : 'Info (Blue)'}</option>
                  <option value="warning">⚠️ {isAr ? 'تحذيري (أصفر - Warning)' : 'Warning (Amber)'}</option>
                  <option value="emergency">🚨 {isAr ? 'طارئ / هام (أحمر - Emergency)' : 'Emergency (Red)'}</option>
                  <option value="success">✅ {isAr ? 'إيجابي / اعتماد (أخضر - Success)' : 'Success (Green)'}</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700 dark:text-slate-300">
                  {isAr ? 'عنوان البنر (بالعربية):' : 'Banner Title (Arabic):'}
                </label>
                <input
                  type="text"
                  value={newBannerTitleAr}
                  onChange={(e) => setNewBannerTitleAr(e.target.value)}
                  placeholder="مثال: تنبيه هام لفرق التحصيل الميداني"
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2"
                  dir="rtl"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700 dark:text-slate-300">
                  {isAr ? 'عنوان البنر (بالإنجليزية):' : 'Banner Title (English):'}
                </label>
                <input
                  type="text"
                  value={newBannerTitleEn}
                  onChange={(e) => setNewBannerTitleEn(e.target.value)}
                  placeholder="e.g., Al Ain Municipality Inspection Notice"
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2"
                  dir="ltr"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700 dark:text-slate-300">
                  {isAr ? 'نص الرسالة (بالعربية):' : 'Message Details (Arabic):'}
                </label>
                <textarea
                  value={newBannerMsgAr}
                  onChange={(e) => setNewBannerMsgAr(e.target.value)}
                  rows={2}
                  placeholder="تفاصيل التنبيه أو التوجيه للموظفين..."
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2"
                  dir="rtl"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700 dark:text-slate-300">
                  {isAr ? 'نص الرسالة (بالإنجليزية):' : 'Message Details (English):'}
                </label>
                <textarea
                  value={newBannerMsgEn}
                  onChange={(e) => setNewBannerMsgEn(e.target.value)}
                  rows={2}
                  placeholder="Notice message for all technicians..."
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2"
                  dir="ltr"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-black rounded-xl uppercase tracking-wider transition cursor-pointer shadow-md"
              >
                {isAr ? '+ إضافة وتفعيل البنر' : '+ Add & Activate Banner'}
              </button>
            </form>
          </div>

          {/* Active Banners List */}
          <div className="lg:col-span-2 space-y-4">
            <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <h3 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-slate-100">
                  {isAr ? 'البنرات الحالية وتخصيص ظهورها' : 'Existing Notice Banners'}
                </h3>
                <span className="text-xs text-slate-500 font-bold">
                  {banners.length} {isAr ? 'بنرات مسجلة' : 'Total Banners'}
                </span>
              </div>

              {banners.length === 0 ? (
                <div className="p-8 text-center text-slate-400 bg-slate-50 dark:bg-slate-850 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700">
                  <Megaphone className="w-8 h-8 mx-auto mb-2 opacity-40" />
                  <p className="font-bold text-xs">{isAr ? 'لا توجد بنرات تنبيهية حالياً' : 'No custom notice banners created yet.'}</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {banners.map((banner) => {
                    const colorStyles = {
                      info: 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200',
                      warning: 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200',
                      emergency: 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200',
                      success: 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                    }[banner.type];

                    return (
                      <div
                        key={banner.id}
                        className={`p-4 rounded-2xl border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 transition ${colorStyles} ${
                          !banner.isActive ? 'opacity-50 grayscale' : ''
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-black text-xs uppercase tracking-wide">
                              {isAr ? banner.titleAr || banner.titleEn : banner.titleEn || banner.titleAr}
                            </span>
                            <span className="text-[9px] uppercase font-mono px-2 py-0.5 rounded-full font-bold bg-white/50 dark:bg-black/30 border border-current">
                              {banner.type}
                            </span>
                            {banner.isActive ? (
                              <span className="text-[9px] bg-emerald-600 text-white px-2 py-0.5 rounded-full font-bold">
                                {isAr ? 'مفعّل' : 'Active'}
                              </span>
                            ) : (
                              <span className="text-[9px] bg-slate-400 text-white px-2 py-0.5 rounded-full font-bold">
                                {isAr ? 'معطل' : 'Disabled'}
                              </span>
                            )}
                          </div>
                          <p className="text-xs opacity-90">
                            {isAr ? banner.messageAr || banner.messageEn : banner.messageEn || banner.messageAr}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                          <button
                            type="button"
                            onClick={() => handleToggleBanner(banner.id)}
                            className="px-3 py-1.5 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 hover:bg-slate-100 transition cursor-pointer"
                          >
                            {banner.isActive ? (isAr ? 'تعطيل' : 'Disable') : (isAr ? 'تفعيل' : 'Enable')}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteBanner(banner.id)}
                            className="p-1.5 bg-rose-100 dark:bg-rose-950 text-rose-600 hover:bg-rose-200 rounded-xl transition cursor-pointer"
                            title="Delete banner"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* VIEW 2: BRANDING & LEGAL METADATA */}
      {activeSubTab === 'branding' && (
        <div className="bg-white dark:bg-slate-900 p-6 sm:p-8 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-6">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
            <div>
              <h3 className="text-base font-black uppercase tracking-wider text-slate-900 dark:text-slate-100">
                {isAr ? 'تخصيص الهوية التجارية والبيانات الرسمية' : 'Company Branding & Legal Settings'}
              </h3>
              <p className="text-xs text-slate-500">
                {isAr
                  ? 'هذه البيانات تُستخدم في ترويسة الفواتير، السجلات المطبوعة، وإيصالات التحصيل الميداني'
                  : 'These details are populated across all official invoices, municipal logbooks, and handover vouchers.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
            <div className="space-y-1.5">
              <label className="font-black text-slate-800 dark:text-slate-200">
                {isAr ? 'الاسم التجاري للشركة (بالعربية):' : 'Company Legal Name (Arabic):'}
              </label>
              <input
                type="text"
                value={branding.companyNameAr}
                onChange={(e) => setBranding({ ...branding, companyNameAr: e.target.value })}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-2xl px-4 py-2.5 font-bold"
                dir="rtl"
              />
            </div>

            <div className="space-y-1.5">
              <label className="font-black text-slate-800 dark:text-slate-200">
                {isAr ? 'الاسم التجاري للشركة (بالإنجليزية):' : 'Company Legal Name (English):'}
              </label>
              <input
                type="text"
                value={branding.companyNameEn}
                onChange={(e) => setBranding({ ...branding, companyNameEn: e.target.value })}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-2xl px-4 py-2.5 font-bold"
                dir="ltr"
              />
            </div>

            <div className="space-y-1.5">
              <label className="font-black text-slate-800 dark:text-slate-200">
                {isAr ? 'الرقم الضريبي الموحد للهيئة (TRN):' : 'UAE FTA Tax Registration Number (TRN):'}
              </label>
              <input
                type="text"
                value={branding.trnNumber}
                onChange={(e) => setBranding({ ...branding, trnNumber: e.target.value })}
                className="w-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200 rounded-2xl px-4 py-2.5 font-mono font-black"
                dir="ltr"
              />
            </div>

            <div className="space-y-1.5">
              <label className="font-black text-slate-800 dark:text-slate-200">
                {isAr ? 'رقم الرخصة والاعتماد البلدي:' : 'Commercial License / Municipal Permit No:'}
              </label>
              <input
                type="text"
                value={branding.licenseNumber}
                onChange={(e) => setBranding({ ...branding, licenseNumber: e.target.value })}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-2xl px-4 py-2.5 font-mono font-bold"
                dir="ltr"
              />
            </div>

            <div className="space-y-1.5">
              <label className="font-black text-slate-800 dark:text-slate-200">
                {isAr ? 'هاتف الطوارئ والعمليات المعتمد:' : 'Emergency & Operations Hotline:'}
              </label>
              <input
                type="text"
                value={branding.emergencyHotline}
                onChange={(e) => setBranding({ ...branding, emergencyHotline: e.target.value })}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-2xl px-4 py-2.5 font-mono font-bold"
                dir="ltr"
              />
            </div>

            <div className="space-y-1.5">
              <label className="font-black text-slate-800 dark:text-slate-200">
                {isAr ? 'الشعار الفرعي (بالعربية):' : 'Tagline Subtitle (Arabic):'}
              </label>
              <input
                type="text"
                value={branding.companySubtitleAr}
                onChange={(e) => setBranding({ ...branding, companySubtitleAr: e.target.value })}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-2xl px-4 py-2.5"
                dir="rtl"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex justify-end">
            <button
              type="button"
              onClick={handleSaveAll}
              className="px-6 py-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-2xl text-xs font-black uppercase tracking-wider transition shadow-md flex items-center gap-2 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{isAr ? 'حفظ البيانات الرسمية' : 'Save Legal Details'}</span>
            </button>
          </div>
        </div>
      )}

      {/* VIEW 3: CUSTOM LAYOUT BLOCKS & CARDS */}
      {activeSubTab === 'cards' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Create Card Form */}
          <div className="lg:col-span-1 bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <Plus className="w-5 h-5 text-emerald-600" />
              <h3 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-slate-100">
                {isAr ? 'إضافة بطاقة / قسم مخصص' : 'Add Custom Layout Card'}
              </h3>
            </div>

            <form onSubmit={handleAddCard} className="space-y-3.5 text-xs">
              <div className="space-y-1">
                <label className="font-bold text-slate-700 dark:text-slate-300">
                  {isAr ? 'عنوان البطاقة (عربي):' : 'Card Title (Arabic):'}
                </label>
                <input
                  type="text"
                  value={newCardTitleAr}
                  onChange={(e) => setNewCardTitleAr(e.target.value)}
                  placeholder="مثال: روابط سريعة لبلدية العين"
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2"
                  dir="rtl"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700 dark:text-slate-300">
                  {isAr ? 'عنوان البطاقة (إنجليزي):' : 'Card Title (English):'}
                </label>
                <input
                  type="text"
                  value={newCardTitleEn}
                  onChange={(e) => setNewCardTitleEn(e.target.value)}
                  placeholder="e.g. Quick Municipal Links"
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2"
                  dir="ltr"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700 dark:text-slate-300">
                  {isAr ? 'وصف البطاقة:' : 'Description:'}
                </label>
                <textarea
                  value={newCardDescAr}
                  onChange={(e) => setNewCardDescAr(e.target.value)}
                  rows={2}
                  placeholder="شرح موجز للقسم..."
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2"
                />
              </div>

              <div className="space-y-1">
                <label className="font-bold text-slate-700 dark:text-slate-300">
                  {isAr ? 'لون البطاقة المميز:' : 'Accent Color:'}
                </label>
                <select
                  value={newCardColor}
                  onChange={(e) => setNewCardColor(e.target.value as any)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 font-bold"
                >
                  <option value="indigo">Indigo (أرجواني)</option>
                  <option value="emerald">Emerald (أخضر زمردي)</option>
                  <option value="amber">Amber (كهرماني)</option>
                  <option value="blue">Blue (أزرق)</option>
                  <option value="purple">Purple (بنفسجي)</option>
                  <option value="rose">Rose (وردي)</option>
                </select>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-black rounded-xl uppercase tracking-wider transition cursor-pointer shadow-md"
              >
                {isAr ? '+ إضافة البطاقة للواجهة' : '+ Add Card to Layout'}
              </button>
            </form>
          </div>

          {/* Existing Cards List */}
          <div className="lg:col-span-2 space-y-4">
            <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <h3 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-slate-100">
                  {isAr ? 'البطاقات والأقسام المخصصة المعتمدة' : 'Active Custom Layout Blocks'}
                </h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {cards.map((card) => (
                  <div
                    key={card.id}
                    className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex flex-col justify-between gap-3 relative group"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-black text-xs text-slate-900 dark:text-slate-100">
                          {isAr ? card.titleAr || card.titleEn : card.titleEn || card.titleAr}
                        </span>
                        <span className="text-[9px] uppercase font-mono px-2 py-0.5 rounded-full font-bold bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-400">
                          {card.accentColor}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500">
                        {isAr ? card.descriptionAr || card.descriptionEn : card.descriptionEn || card.descriptionAr}
                      </p>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-700">
                      <span className="text-[10px] text-slate-400 font-mono">ID: {card.id}</span>
                      <button
                        type="button"
                        onClick={() => handleDeleteCard(card.id)}
                        className="text-rose-500 hover:text-rose-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{isAr ? 'حذف' : 'Delete'}</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AppLayoutStudio;
