import React, { useState, useEffect, useRef } from 'react';
import { db, doc, updateDoc } from '../firebase';
import { UserProfile, UserRole } from '../types';
import { useLanguage } from '../utils/LanguageContext';
import { 
  User, 
  Mail, 
  Key, 
  Palette, 
  Check, 
  Save, 
  AlertCircle,
  Settings,
  Shield,
  Smartphone,
  Info,
  Sliders,
  Sparkles,
  Volume2,
  Eye,
  EyeOff,
  CloudOff,
  Layout,
  RefreshCw,
  Camera,
  Trash2,
  Upload,
  Image as ImageIcon,
  Receipt
} from 'lucide-react';

interface ProfileSettingsProps {
  currentUser: UserProfile;
  onChangeCurrentUser: (updated: UserProfile) => void;
  onShowSuccessAlert: (title: string, message: string) => void;
  onReplayTour?: () => void;
}

const PALETTE_COLORS = [
  { class: 'bg-indigo-600', name: 'Royal Indigo' },
  { class: 'bg-emerald-600', name: 'Forest Emerald' },
  { class: 'bg-amber-600', name: 'Warm Amber' },
  { class: 'bg-rose-600', name: 'Crimson Rose' },
  { class: 'bg-purple-600', name: 'Amethyst Violet' },
  { class: 'bg-sky-600', name: 'Cerulean Sky' },
  { class: 'bg-slate-700', name: 'Charcoal Slate' },
  { class: 'bg-teal-600', name: 'Ocean Teal' },
];

// Beautiful abstract modern profile illustrations (base64 svg-based presets)
const PRESET_AVATARS = [
  {
    name: 'Tech Specialist',
    value: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none"><rect width="100" height="100" rx="20" fill="%236366F1"/><circle cx="50" cy="35" r="18" fill="white" opacity="0.9"/><path d="M20 78 C 20 58, 80 58, 80 78 Z" fill="white" opacity="0.95"/><circle cx="35" cy="35" r="3" fill="%23312E81"/><circle cx="65" cy="35" r="3" fill="%23312E81"/><line x1="42" y1="42" x2="58" y2="42" stroke="%23312E81" stroke-width="2" stroke-linecap="round"/></svg>'
  },
  {
    name: 'Ops Coordinator',
    value: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none"><rect width="100" height="100" rx="20" fill="%2310B981"/><circle cx="50" cy="35" r="18" fill="white" opacity="0.9"/><path d="M20 78 C 20 58, 80 58, 80 78 Z" fill="white" opacity="0.95"/><rect x="40" y="30" width="20" height="4" rx="2" fill="%23064E3B"/><circle cx="38" cy="32" r="1.5" fill="%23064E3B"/><circle cx="62" cy="32" r="1.5" fill="%23064E3B"/></svg>'
  },
  {
    name: 'Finance Officer',
    value: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none"><rect width="100" height="100" rx="20" fill="%23D97706"/><circle cx="50" cy="35" r="18" fill="white" opacity="0.9"/><path d="M20 78 C 20 58, 80 58, 80 78 Z" fill="white" opacity="0.95"/><path d="M45 28 L 55 28 M45 35 L 55 35 M50 24 L 50 40" stroke="%2378350F" stroke-width="2" stroke-linecap="round"/></svg>'
  },
  {
    name: 'Executive Partner',
    value: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none"><rect width="100" height="100" rx="20" fill="%23EC4899"/><circle cx="50" cy="35" r="18" fill="white" opacity="0.9"/><path d="M20 78 C 20 58, 80 58, 80 78 Z" fill="white" opacity="0.95"/><circle cx="34" cy="35" r="2.5" fill="%235B21B6"/><circle cx="66" cy="35" r="2.5" fill="%235B21B6"/><path d="M44 42 Q 50 46, 56 42" stroke="%235B21B6" stroke-width="2" stroke-linecap="round"/></svg>'
  },
];

import { isDeviceTourRemembered, resetDeviceTourMemory } from './AppTourModal';

export default function ProfileSettings({ 
  currentUser, 
  onChangeCurrentUser,
  onShowSuccessAlert,
  onReplayTour
}: ProfileSettingsProps) {
  const { language, setLanguage, theme, setTheme, t } = useLanguage();
  // Profile settings state
  const [name, setName] = useState(currentUser.name);
  const [email, setEmail] = useState(currentUser.email);
  const [passcode, setPasscode] = useState(currentUser.passcode || '');
  const [avatarColor, setAvatarColor] = useState(currentUser.avatarColor);
  const [photo, setPhoto] = useState<string | undefined>(currentUser.photo);
  const [showPin, setShowPin] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Drag and drop state
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);



  // Application settings state (loaded/saved to localStorage)
  const [autoRefresh, setAutoRefresh] = useState<'30s' | '1m' | '5m' | 'off'>(() => {
    return (localStorage.getItem('wingi_setting_refresh') as any) || '30s';
  });
  const [defaultScheduleView, setDefaultScheduleView] = useState<'month' | 'week' | 'list'>(() => {
    return (localStorage.getItem('wingi_setting_schedule_view') as any) || 'month';
  });
  const [compactDensity, setCompactDensity] = useState<boolean>(() => {
    return localStorage.getItem('wingi_setting_compact') === 'true';
  });
  const [soundsEnabled, setSoundsEnabled] = useState<boolean>(() => {
    return localStorage.getItem('wingi_setting_sounds') !== 'false';
  });
  const [simulatedOffline, setSimulatedOffline] = useState<boolean>(() => {
    return localStorage.getItem('wingi_setting_offline') === 'true';
  });
  const [doubleConfirm, setDoubleConfirm] = useState<boolean>(() => {
    return localStorage.getItem('wingi_setting_double_check') !== 'false';
  });
  const [companyTRN, setCompanyTRN] = useState<string>(() => {
    return localStorage.getItem('wingi_setting_company_trn') || '';
  });

  // Track profile changes when current user changes via role switcher
  useEffect(() => {
    setName(currentUser.name);
    setEmail(currentUser.email);
    setPasscode(currentUser.passcode || '');
    setAvatarColor(currentUser.avatarColor);
    setPhoto(currentUser.photo);
  }, [currentUser]);



  // Handle uploaded photo with client-side canvas resizing to ensure Firestore documents stay tiny and lightning fast!
  const processImageFile = (file: File) => {
    setProfileError(null);
    if (!file.type.startsWith('image/')) {
      setProfileError(language === 'ar' ? 'يرجى تقديم ملف صورة قياسي (PNG, JPG, WEBP).' : 'Please supply a standard image file (PNG, JPG, static WEBP).');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = document.createElement('img');
      img.onload = () => {
        const targetDimension = 160; // 160x160 keeps the base64 payload under 12KB, extremely memory efficient!
        let width = img.width;
        let height = img.height;

        // Custom crop & fit dimensions to square aspect ratio
        let offsetX = 0;
        let offsetY = 0;
        const minDim = Math.min(width, height);
        
        const canvas = document.createElement('canvas');
        canvas.width = targetDimension;
        canvas.height = targetDimension;
        const ctx = canvas.getContext('2d');
        
        if (ctx) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, targetDimension, targetDimension);
          
          // Draw standard centered image inside square crop coordinates
          ctx.drawImage(
            img,
            (width - minDim) / 2, // center horizontal crop
            (height - minDim) / 2, // center vertical crop
            minDim,
            minDim,
            0,
            0,
            targetDimension,
            targetDimension
          );
          
          const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.82);
          setPhoto(compressedDataUrl);
        }
      };
      img.src = event.target?.result as string;
    };
    reader.onerror = () => {
      setProfileError(language === 'ar' ? 'حدث خطأ غير متوقع أثناء قراءة ملف الصورة.' : 'An unexpected error occurred while reading the image file.');
    };
    reader.readAsDataURL(file);
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      processImageFile(e.target.files[0]);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      processImageFile(e.dataTransfer.files[0]);
    }
  };

  // Handle Profile Settings Save
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setIsSavingProfile(true);

    if (!name.trim()) {
      setProfileError(language === 'ar' ? 'الاسم المعروض للملف الشخصي مطلوب.' : 'Profile display name is required.');
      setIsSavingProfile(false);
      return;
    }

    if (!email.trim() || !email.includes('@')) {
      setProfileError(language === 'ar' ? 'البريد الإلكتروني للشركة غير صالح.' : 'A valid corporate email address is required.');
      setIsSavingProfile(false);
      return;
    }

    if (passcode && (!/^\d{4}$/.test(passcode))) {
      setProfileError(language === 'ar' ? 'يجب أن يتكون رمز PIN لقفل البوابة من 4 أرقام بالضبط.' : 'Gateway Lock PIN must be exactly 4 digits (numeric).');
      setIsSavingProfile(false);
      return;
    }

    try {
      // Sync to Firestore
      const userRef = doc(db, 'user_profiles', currentUser.id);
      const updatedFields: Partial<UserProfile> = {
        name: name.trim(),
        email: email.trim().toLowerCase(),
        avatarColor,
        passcode: passcode || '8888',
        photo: photo || '', // Update Firestore with base64 photo
      };

      await updateDoc(userRef, updatedFields);

      // Local state propagation
      const fullyUpdatedUser: UserProfile = {
        ...currentUser,
        ...updatedFields,
      };
      
      onChangeCurrentUser(fullyUpdatedUser);
      onShowSuccessAlert(
        language === 'ar' ? "تم تحديث بيانات الهوية" : "Identity Credentials Upgraded",
        language === 'ar' 
          ? "تمت مزامنة تعديلات ملف التعريف الإداري وصورة الملف الشخصي المرئية مع Firestore في الوقت الفعلي بنجاح."
          : "Your administrative profile modifications and visual profile photo have been synchronized to Firestore in real-time."
      );
    } catch (err: any) {
      console.error('Error synchronizing profile to Firestore:', err);
      setProfileError(language === 'ar' ? `فشل الإرسال: ${err.message || String(err)}` : `Submission failed: ${err.message || String(err)}`);
    } finally {
      setIsSavingProfile(false);
    }
  };

  // Handle App Settings Save
  const handleSaveAppSettings = () => {
    localStorage.setItem('wingi_setting_refresh', autoRefresh);
    localStorage.setItem('wingi_setting_schedule_view', defaultScheduleView);
    localStorage.setItem('wingi_setting_compact', compactDensity ? 'true' : 'false');
    localStorage.setItem('wingi_setting_sounds', soundsEnabled ? 'true' : 'false');
    localStorage.setItem('wingi_setting_offline', simulatedOffline ? 'true' : 'false');
    localStorage.setItem('wingi_setting_double_check', doubleConfirm ? 'true' : 'false');
    localStorage.setItem('wingi_setting_company_trn', companyTRN.trim());

    // Dispatch a storage event or window resize to notify other components to live-react
    try {
      if (typeof Event === 'function') {
        window.dispatchEvent(new Event('wingi_settings_updated'));
      } else {
        const evt = document.createEvent('Event');
        evt.initEvent('wingi_settings_updated', true, true);
        window.dispatchEvent(evt);
      }
    } catch (_) {}
    
    onShowSuccessAlert(
      language === 'ar' ? "تمت مزامنة تفضيلات التطبيق" : "App Parameters Synchronized",
      language === 'ar'
        ? `تم حفظ تفضيلات تطبيقك محلياً بنجاح. الوضع المبسط ${compactDensity ? 'مفعّل' : 'ملغى'} ومحاكاة وضع عدم الاتصال بالشبكة ${simulatedOffline ? 'نشط' : 'غير نشط'}.`
        : `Your active application experience preferences have been compiled and saved locally. Compact view is ${compactDensity ? 'enabled' : 'disabled'} and sandbox offline mode is ${simulatedOffline ? 'active' : 'inactive'}.`
    );
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 text-left">
      {/* LEFT COLUMN: IDENTITY PROFILE FORM */}
      <div className="lg:col-span-7 space-y-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
          <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-850/50 flex items-center justify-between">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-white flex items-center gap-2">
                <User className="w-4 h-4 text-indigo-500" />
                {language === 'ar' ? 'بيانات الهوية الإدارية' : 'Administrative ID Credentials'}
              </h3>
              <p className="text-[10px] text-slate-450 dark:text-slate-400 font-bold uppercase tracking-widest mt-0.5">
                {language === 'ar' ? 'مراجعة تمثيل الدليل ورموز مرور قفل البوابة الأمنية' : 'Revise directory representation and portal lock passcodes'}
              </p>
            </div>
            
            <span className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md border ${
              currentUser.role === 'owner' ? 'bg-indigo-50 text-indigo-700 border-indigo-100 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-900' :
              currentUser.role === 'manager' ? 'bg-emerald-50 text-emerald-700 border-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900' :
              currentUser.role === 'accountant' ? 'bg-amber-50 text-amber-700 border-amber-100 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900' :
              currentUser.role === 'sales' ? 'bg-cyan-50 text-cyan-700 border-cyan-100 dark:bg-cyan-950/40 dark:text-cyan-300 dark:border-cyan-900' :
              'bg-sky-50 text-sky-700 border-sky-100 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-900'
            }`}>
              {language === 'ar' ? 'الصلاحية: ' : 'Role: '}{currentUser.role}
            </span>
          </div>

          <form onSubmit={handleSaveProfile} className="p-6 space-y-6">
            {profileError && (
              <div className="p-4 bg-rose-50 border border-rose-100 rounded-xl text-rose-700 text-xs flex items-start gap-2.5 font-medium">
                <AlertCircle className="w-4 h-4 shrink-0 transition text-rose-500 mt-0.5" />
                <span>{profileError}</span>
              </div>
            )}

            {/* Custom Add & Edit Profile Photo Option Section */}
            <div className="space-y-4">
              <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400">
                {language === 'ar' ? 'صورة الملف الشخصي واللون المميز' : 'Identity Profile Picture & Accent'}
              </label>
              
              <div className="bg-slate-50 dark:bg-slate-850/60 border border-slate-200/60 dark:border-slate-800 p-5 rounded-2xl space-y-5">
                <div className="flex flex-col md:flex-row items-center gap-6">
                  {/* Left Avatar Showcase & Action Hub */}
                  <div className="flex flex-col items-center gap-2.5 shrink-0">
                    <div className="relative group">
                      {photo ? (
                        <img 
                          src={photo} 
                          alt={name} 
                          className="w-18 h-18 sm:w-22 sm:h-22 rounded-2xl object-cover shadow-md border-2 border-white ring-4 ring-slate-100 dark:ring-slate-800 transition-transform duration-300 group-hover:scale-[1.02]" 
                        />
                      ) : (
                        <div className={`w-18 h-18 sm:w-22 sm:h-22 rounded-2xl flex items-center justify-center text-white font-black text-2xl sm:text-3xl shadow-md transition-all border-2 border-white ring-4 ring-slate-100 dark:ring-slate-850 ${avatarColor}`}>
                          {name ? name.split(' ').filter(Boolean).map(n => n[0]).slice(0, 2).join('').toUpperCase() : 'UI'}
                        </div>
                      )}
                      
                      {/* Hover Camera quick trigger */}
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="absolute -bottom-1 -right-1 p-2 bg-indigo-600 border border-white hover:bg-indigo-700 text-white rounded-xl shadow-lg transition scale-90 sm:scale-100 hover:scale-110 cursor-pointer"
                        title={language === 'ar' ? 'تحميل صورة مخصصة' : "Upload Custom Photo"}
                      >
                        <Camera className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {photo && (
                      <button
                        type="button"
                        onClick={() => setPhoto(undefined)}
                        className="inline-flex items-center gap-1 text-[9px] font-black text-rose-600 hover:text-rose-800 uppercase tracking-widest transition cursor-pointer select-none bg-rose-50 hover:bg-rose-100 px-2.5 py-1 rounded-lg border border-rose-100 dark:bg-rose-950/20 dark:border-rose-900/40"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>{language === 'ar' ? 'مسح الصورة' : 'Clear Photo'}</span>
                      </button>
                    )}
                  </div>

                  {/* Right Zone: Drag Drop / Preset Selection Selector */}
                  <div className="flex-1 w-full space-y-4">
                    {/* Drag Zone */}
                    <div
                      onDragOver={handleDragOver}
                      onDragLeave={handleDragLeave}
                      onDrop={handleDrop}
                      onClick={() => fileInputRef.current?.click()}
                      className={`border-2 border-dashed rounded-xl p-4.5 text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-1.5 ${
                        isDragging 
                          ? 'border-indigo-500 bg-indigo-50/40' 
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 hover:bg-slate-50/30'
                      }`}
                    >
                      <input 
                        type="file" 
                        ref={fileInputRef}
                        onChange={handleFileInputChange}
                        accept="image/*"
                        className="hidden" 
                      />
                      <Upload className={`w-5 h-5 text-slate-400 ${isDragging ? 'text-indigo-500 animate-bounce' : ''}`} />
                      <div>
                        <p className="text-[10px] font-bold text-slate-700 dark:text-slate-200">
                          {isDragging ? (language === 'ar' ? 'أفلت صورة ملفك الشخصي الآن' : 'Drop profile picture now') : (language === 'ar' ? 'اسحب وأفلت الصورة، أو تصفح الملفات' : 'Drag & drop image, or browse files')}
                        </p>
                        <p className="text-[9px] text-slate-400 font-bold mt-0.5 uppercase tracking-wide">
                          {language === 'ar' ? 'PNG, JPG, WEBP • اقتصاص وتعديل تلقائي للمربع' : 'PNG, JPG, WEBP • Auto squared & optimized'}
                        </p>
                      </div>
                    </div>

                    {/* Presets Grid */}
                    <div className="space-y-2">
                      <label className="block text-[8px] font-extrabold uppercase tracking-widest text-slate-400 dark:text-slate-500">
                        {language === 'ar' ? 'أو اختر صورة رمزية إدارية جاهزة' : 'Or Pick An Administrative Avatar Badge'}
                      </label>
                      <div className="flex flex-wrap items-center gap-2.5">
                        {PRESET_AVATARS.map((preset) => {
                          const isSelected = photo === preset.value;
                          return (
                            <button
                              key={preset.name}
                              type="button"
                              onClick={() => setPhoto(preset.value)}
                              className={`w-9 h-9 rounded-xl outline-none transition overflow-hidden border cursor-pointer ${
                                isSelected 
                                  ? 'ring-2 ring-indigo-500 ring-offset-1 border-indigo-400 scale-105' 
                                  : 'border-slate-200 dark:border-slate-800 hover:scale-105 hover:border-slate-300 dark:hover:border-slate-700'
                              }`}
                              title={preset.name}
                            >
                              <img src={preset.value} alt={preset.name} className="w-full h-full object-cover" />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Accent Palette Grid */}
                <div className="border-t border-slate-200/50 dark:border-slate-800 pt-4 space-y-2">
                  <label className="block text-[9px] font-extrabold uppercase tracking-widest text-slate-400 dark:text-slate-500">
                    {language === 'ar' ? 'اللون الاحتياطي المميز للملف الشخصي' : 'Fallback Profile Color Accent'}
                  </label>
                  <p className="text-[9px] text-slate-400 dark:text-slate-500 font-bold uppercase tracking-wider">
                    {language === 'ar' ? 'يحدد نسق الحروف الأولى لاسمك كصورة رمزية عند عدم تعيين صورة للملف الشخصي' : 'Defines letter initials avatar theme when no profile photo is applied'}
                  </p>
                  <div className="grid grid-cols-4 sm:grid-cols-8 gap-2.5">
                    {PALETTE_COLORS.map((color) => {
                      const isActive = avatarColor === color.class;
                      return (
                        <button
                          key={color.class}
                          type="button"
                          onClick={() => setAvatarColor(color.class)}
                          className={`w-7.5 h-7.5 rounded-lg cursor-pointer ${color.class} transition-all relative outline-none flex items-center justify-center ${
                            isActive ? 'ring-2 ring-indigo-500 ring-offset-2 scale-110 shadow-xs' : 'hover:scale-105 opacity-80 hover:opacity-100'
                          }`}
                          title={color.name}
                        >
                          {isActive && <Check className="w-3.5 h-3.5 text-white stroke-[3px]" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

              </div>
            </div>

            {/* Input fields */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="space-y-1.5">
                <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
                  {language === 'ar' ? 'الاسم الكامل' : 'Full Name'}
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 pointer-events-none">
                    <User className="h-4 w-4 text-slate-400" />
                  </span>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="block w-full pl-10 pr-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 rounded-xl text-xs font-semibold text-slate-800 dark:text-white transition"
                    placeholder={language === 'ar' ? 'أدخل الاسم الثلاثي الكامل' : "Enter full identity name"}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
                  {language === 'ar' ? 'البريد الإلكتروني للشركة' : 'Corporate Email'}
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 pointer-events-none">
                    <Mail className="h-4 w-4 text-slate-400" />
                  </span>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="block w-full pl-10 pr-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 rounded-xl text-xs font-semibold text-slate-800 dark:text-white transition"
                    placeholder="name@wingiconnect.com"
                  />
                </div>
              </div>
            </div>

            {/* Security Passcode Pin Lock */}
            <div className="bg-slate-50 dark:bg-slate-850 p-4.5 rounded-2xl border border-slate-200/60 dark:border-slate-800 leading-relaxed text-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <h4 className="font-bold text-slate-800 dark:text-white flex items-center gap-1.5">
                    <Key className="w-3.5 h-3.5 text-indigo-500" />
                    {language === 'ar' ? 'رمز PIN الخاص بقفل البوابة الأمني' : 'Gateway lock security PIN'}
                  </h4>
                  <p className="text-[10px] text-slate-455 dark:text-slate-400">
                    {language === 'ar' ? 'يضمن رمز المرور المكون من 4 أرقام الأمان. أعد إدخاله لتسجيل الدخول الفوري.' : 'Your 4-digit passcode guarantees security. Re-enter this to instantly log back in.'}
                  </p>
                </div>
                
                <div className="flex items-center gap-2">
                  <input
                    type={showPin ? "text" : "password"}
                    maxLength={4}
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value.replace(/\D/g, ''))}
                    className="w-18 px-3 py-2 text-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-sm font-black text-slate-800 dark:text-white tracking-widest focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 rounded-xl"
                    placeholder="8888"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin(!showPin)}
                    className="p-2 bg-slate-200/70 dark:bg-slate-800 hover:bg-slate-200 text-slate-500 dark:text-slate-400 rounded-xl transition cursor-pointer"
                  >
                    {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-5">
              <div className="flex items-center gap-2 text-slate-450 dark:text-slate-400 text-[10px] font-bold uppercase tracking-widest">
                <Shield className="w-4 h-4 text-indigo-400" />
                <span>{language === 'ar' ? 'اتصال جلسة فايربيس آمن فوري' : 'Real-time Secure Firebase Session'}</span>
              </div>
              
              <button
                type="submit"
                disabled={isSavingProfile}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[10px] font-bold uppercase tracking-wider cursor-pointer shadow-sm disabled:opacity-50 transition"
              >
                {isSavingProfile ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                <span>{isSavingProfile ? (language === 'ar' ? 'جاري الحفظ...' : 'Saving...') : (language === 'ar' ? 'مزامنة تفاصيل الملف' : 'Sync Profile Details')}</span>
              </button>
            </div>
          </form>
        </div>

        {/* ACCESS EXPLANATION BENTO */}
        <div className="bg-white dark:bg-slate-900 text-slate-850 dark:text-white rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm dark:shadow-lg relative overflow-hidden">
          <div className="absolute top-[-50%] right-[-10%] w-[60%] h-[120%] bg-indigo-550/5 dark:bg-indigo-550/10 rounded-full blur-[100px] pointer-events-none"></div>
          <div className="relative z-10 space-y-3">
            <h4 className="text-[10px] font-extrabold uppercase tracking-widest text-indigo-600 dark:text-indigo-400">
              {language === 'ar' ? 'تصريح مستوى صلاحية الدور الإداري' : 'Role Authority Level Clearance'}
            </h4>
            
            <div className="space-y-2 mt-4 text-[11px] leading-relaxed text-slate-550 dark:text-slate-300">
              <p>
                {language === 'ar' 
                  ? `يمتلك حسابك صلاحية "${currentUser.role}". يتم فرض هذه الأذونات بشكل صارم سواء مرئياً في واجهات التصفح أو أمنياً على مستوى قواعد بيانات فايرستور:` 
                  : `Your account holds "${currentUser.role}" authority clearances. Permissions are hard-enforced both visually in the navigation system and securely on Firestore Security Rules level:`}
              </p>
              
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2">
                <div className="p-3 bg-slate-50 dark:bg-slate-850 rounded-xl border border-slate-150 dark:border-slate-800">
                  <span className="block text-[8px] font-black text-indigo-600 dark:text-indigo-400 uppercase tracking-widest mb-1">{language === 'ar' ? 'صلاحيات تعديل العقود' : 'Contract Data Range'}</span>
                  <span className="font-semibold text-slate-750 dark:text-slate-200">
                    {['owner', 'manager', 'sales'].includes(currentUser.role) ? (language === 'ar' ? '✅ كتابة وتعديل نشط' : '✅ Write/Edit access active') : (language === 'ar' ? '👁️ وضع القراءة فقط' : '👁️ Read-Only access mode')}
                  </span>
                </div>
                <div className="p-3 bg-slate-50 dark:bg-slate-850 rounded-xl border border-slate-150 dark:border-slate-800">
                  <span className="block text-[8px] font-black text-indigo-600 dark:text-indigo-400 uppercase tracking-widest mb-1">{language === 'ar' ? 'دفتر الحسابات والفوترة المالية' : 'Financial Billing Ledger'}</span>
                  <span className="font-semibold text-slate-750 dark:text-slate-200">
                    {['owner', 'accountant'].includes(currentUser.role) ? (language === 'ar' ? '✅ صلاحية كاملة قراءة وكتابة' : '✅ Comprehensive Write & Read') : (language === 'ar' ? '❌ غير مصرح لك بالوصول' : '❌ Access strictly unauthorized')}
                  </span>
                </div>
                <div className="p-3 bg-slate-50 dark:bg-slate-850 rounded-xl border border-slate-150 dark:border-slate-800">
                  <span className="block text-[8px] font-black text-indigo-600 dark:text-indigo-400 uppercase tracking-widest mb-1">{language === 'ar' ? 'إدارة لوجستيات الأسطول والجدول' : 'Logistics / Off Days control'}</span>
                  <span className="font-semibold text-slate-750 dark:text-slate-200">
                    {['owner', 'manager'].includes(currentUser.role) ? (language === 'ar' ? '✅ كتابة وتعديل نشط' : '✅ Write/Edit access active') : (language === 'ar' ? '👁️ وضع القراءة فقط' : '👁️ Read-Only access mode')}
                  </span>
                </div>
                <div className="p-3 bg-slate-50 dark:bg-slate-850 rounded-xl border border-slate-150 dark:border-slate-800">
                  <span className="block text-[8px] font-black text-indigo-600 dark:text-indigo-400 uppercase tracking-widest mb-1">{language === 'ar' ? 'مكتب أدوات تكنولوجيا المعلومات الإداري' : 'IT Admin Verification Desk'}</span>
                  <span className="font-semibold text-slate-750 dark:text-slate-200">
                    {['owner', 'it'].includes(currentUser.role) ? (language === 'ar' ? '✅ تم التحقق من التصريح الإداري' : '✅ Admin Clearance Verified') : (language === 'ar' ? '❌ الوصول مغلق ومحمي' : '❌ Access strictly locked')}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* RIGHT COLUMN: APPLICATION GRAPHICAL ENVIRONMENT SETTINGS */}
      <div className="lg:col-span-5 space-y-6">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
          <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-850/50">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-white flex items-center gap-2">
              <Sliders className="w-4 h-4 text-emerald-500" />
              {language === 'ar' ? 'التفضيلات التشغيلية للتطبيق' : 'App Operational Preferences'}
            </h3>
            <p className="text-[10px] text-slate-450 dark:text-slate-400 font-bold uppercase tracking-widest mt-0.5">
              {language === 'ar' ? 'تعديل تفضيلات العرض ومحاكاة وضع العمل غير المتصل' : 'Alter client-side rendering style & live simulation options'}
            </p>
          </div>

          <div className="p-6 space-y-6">
            {/* UAE Company Tax Identification */}
            <div className="space-y-2 border-b border-slate-100 dark:border-slate-800 pb-5">
              <label className="block text-[10px] font-bold uppercase tracking-widest text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5">
                <Receipt className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                <span>{language === 'ar' ? 'رقم التسجيل الضريبي للشركة في الإمارات (TRN)' : 'UAE Company Tax Registration Number (TRN)'}</span>
              </label>
              <div className="relative rounded-xl shadow-xs">
                <input
                  type="text"
                  maxLength={15}
                  value={companyTRN}
                  onChange={(e) => {
                    const val = e.target.value.replace(/\D/g, ''); // Numeric only
                    setCompanyTRN(val);
                  }}
                  placeholder="e.g. 100254854500003"
                  className="block w-full rounded-xl border border-slate-250 dark:border-slate-800 bg-slate-50/30 dark:bg-slate-850/40 py-2.5 px-4 text-xs font-semibold font-mono tracking-wider text-slate-800 dark:text-white focus:border-indigo-500 focus:bg-white focus:ring-indigo-500 transition"
                />
              </div>
              <p className="text-[9px] text-slate-400 dark:text-slate-500 leading-normal">
                {language === 'ar' 
                  ? 'سيتم عرض رقم التسجيل الضريبي (TRN) المحفوظ تلقائياً على فواتير أو إيصالات العملاء الصادرة ودمجه في حسابات الضرائب. التنسيق: ١٥ رقماً بيانياً إماراتياً.'
                  : 'Saved TRN will be automatically displayed on outgoing client invoices/receipts and included in tax filings. Format: 15-digit UAE numerical format.'}
              </p>
            </div>

            {/* Auto refresh trigger */}
            <div className="space-y-2">
              <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400 flex items-center justify-between">
                <span>{language === 'ar' ? 'مزامنة تحديث اتصال قاعدة البيانات' : 'Database Connection Refresh Sync'}</span>
                <span className="text-[9px] font-black bg-slate-100 dark:bg-slate-800 text-slate-650 dark:text-slate-350 px-1 py-0.2 rounded font-mono uppercase">
                  {autoRefresh === 'off' ? (language === 'ar' ? 'يدوي' : 'Manual') : autoRefresh}
                </span>
              </label>
              
              <div className="grid grid-cols-4 gap-2">
                {[
                  { value: '30s', label: language === 'ar' ? '٣٠ ثا' : '30 Sec' },
                  { value: '1m', label: language === 'ar' ? '١ د' : '1 Mins' },
                  { value: '5m', label: language === 'ar' ? '٥ د' : '5 Mins' },
                  { value: 'off', label: language === 'ar' ? 'يدوي' : 'Manual' },
                ].map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setAutoRefresh(option.value as any)}
                    className={`py-2 px-1 text-center rounded-xl text-[10px] font-extrabold uppercase transition cursor-pointer border ${
                      autoRefresh === option.value
                        ? 'bg-emerald-50 dark:bg-emerald-950 border-emerald-300 dark:border-emerald-900 text-emerald-700 dark:text-emerald-400 font-black'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Default Schedule View */}
            <div className="space-y-2">
              <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400 flex items-center justify-between">
                <span>{language === 'ar' ? 'عرض نافذة الجدولة الافتراضية' : 'Default Scheduling Window View'}</span>
                <span className="text-[9px] font-black bg-slate-100 dark:bg-slate-800 text-slate-655 dark:text-slate-350 px-1 py-0.2 rounded font-mono uppercase">
                  {defaultScheduleView}
                </span>
              </label>
              
              <div className="grid grid-cols-3 gap-2">
                {[
                  { value: 'month', label: language === 'ar' ? 'شبكة الشهر' : 'Month Grid' },
                  { value: 'week', label: language === 'ar' ? 'أسبوع كامل' : '7-Day Week' },
                  { value: 'list', label: language === 'ar' ? 'جدول الأعمال' : 'Agenda List' },
                ].map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setDefaultScheduleView(option.value as any)}
                    className={`py-2 px-1 text-center rounded-xl text-[10px] font-extrabold uppercase transition cursor-pointer border ${
                      defaultScheduleView === option.value
                        ? 'bg-emerald-50 dark:bg-emerald-950 border-emerald-300 dark:border-emerald-900 text-emerald-700 dark:text-emerald-400 font-black'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Language Selector (The button that changes the language to Arabic) */}
            <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-5">
              <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400 flex items-center justify-between">
                <span>{language === 'ar' ? 'لغة واجهة التطبيق' : 'Application Interface Language'}</span>
                <span className="text-[9px] font-black bg-slate-100 dark:bg-slate-800 text-slate-650 dark:text-slate-350 px-1 py-0.2 rounded font-mono uppercase">
                  {language === 'ar' ? 'العربية' : 'English'}
                </span>
              </label>
              
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setLanguage('en')}
                  className={`py-2.5 px-3 text-center rounded-xl text-[10px] font-extrabold uppercase transition cursor-pointer border flex items-center justify-center gap-1.5 ${
                    language === 'en'
                      ? 'bg-indigo-50 border-indigo-300 text-indigo-700 font-black shadow-xs dark:bg-indigo-950 dark:border-indigo-850 dark:text-indigo-400'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-850'
                  }`}
                >
                  🇬🇧 <span>{language === 'ar' ? 'الإنجليزية (English)' : 'English'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLanguage('ar')}
                  className={`py-2.5 px-3 text-center rounded-xl text-[10px] font-extrabold uppercase transition cursor-pointer border flex items-center justify-center gap-1.5 ${
                    language === 'ar'
                      ? 'bg-indigo-50 border-indigo-300 text-indigo-700 font-black shadow-xs dark:bg-indigo-950 dark:border-indigo-850 dark:text-indigo-400'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-850'
                  }`}
                >
                  🇦🇪 <span>{language === 'ar' ? 'العربية' : 'Arabic (العربية)'}</span>
                </button>
              </div>
            </div>

            {/* Dark Mode / Light Mode Setting */}
            <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-5">
              <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400 flex items-center justify-between">
                <span>{language === 'ar' ? 'المظهر والسمة' : 'Theme Settings'}</span>
                <span className="text-[9px] font-black bg-slate-100 dark:bg-slate-800 text-slate-650 dark:text-slate-350 px-1 py-0.2 rounded font-mono uppercase">
                  {theme === 'dark' ? (language === 'ar' ? 'الوضع الداكن' : 'Dark Mode') : (language === 'ar' ? 'الوضع الفاتح' : 'Light Mode')}
                </span>
              </label>
              
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setTheme('light')}
                  className={`py-2.5 px-3 text-center rounded-xl text-[10px] font-extrabold uppercase transition cursor-pointer border flex items-center justify-center gap-1.5 ${
                    theme === 'light'
                      ? 'bg-indigo-50 border-indigo-300 text-indigo-700 font-black shadow-xs dark:bg-indigo-950 dark:border-indigo-850 dark:text-indigo-400'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-50'
                  }`}
                >
                  ☀️ <span>{language === 'ar' ? 'الوضع الفاتح' : 'Light Mode'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTheme('dark')}
                  className={`py-2.5 px-3 text-center rounded-xl text-[10px] font-extrabold uppercase transition cursor-pointer border flex items-center justify-center gap-1.5 ${
                    theme === 'dark'
                      ? 'bg-indigo-950 border-indigo-850 text-white font-black shadow-xs'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-50'
                  }`}
                >
                  🌙 <span>{language === 'ar' ? 'الوضع الداكن' : 'Dark Mode'}</span>
                </button>
              </div>
            </div>

            {/* Toggle options */}
            <div className="border-t border-slate-100 dark:border-slate-800 pt-5 space-y-4">
              <h4 className="text-[9px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">{language === 'ar' ? 'تجاوزات ميزات التبديل والخصائص' : 'Feature Toggle Overrides'}</h4>
              
              <div className="space-y-3 bg-slate-50 dark:bg-slate-850 p-3.5 rounded-xl border border-slate-100 dark:border-slate-800">
                {/* Compact Density Mode */}
                <label className="flex items-center justify-between gap-3 cursor-pointer select-none">
                  <div className="space-y-0.5">
                    <span className="block text-xs font-bold text-slate-700 dark:text-slate-200">{language === 'ar' ? 'عرض التنسيق المبسط والمضغوط' : 'Display Minimal Layout'}</span>
                    <span className="block text-[10px] text-slate-400 dark:text-slate-500 leading-tight">{language === 'ar' ? 'تقليص الحشو العمودي للجداول لتناسب صفوف عملاء أكثر' : 'Reduce vertical table padding to fit more customer rows'}</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={compactDensity}
                    onChange={(e) => setCompactDensity(e.target.checked)}
                    className="w-4.5 h-4.5 rounded border-slate-300 dark:border-slate-700 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                  />
                </label>

                {/* Haptic Sounds Enabled */}
                <label className="flex items-center justify-between gap-3 cursor-pointer select-none border-t border-slate-200/60 dark:border-slate-800 pt-3">
                  <div className="space-y-0.5">
                    <span className="block text-xs font-bold text-slate-700 dark:text-slate-200">{language === 'ar' ? 'تأثيرات حركية وبصرية دقيقة' : 'Subtle Ring Animations'}</span>
                    <span className="block text-[10px] text-slate-400 dark:text-slate-500 leading-tight">{language === 'ar' ? 'تفعيل التأثيرات البصرية والنبضات اللطيفة عند اتخاذ إجراءات' : 'Enable visual bounces and micro pulse feedbacks on actions'}</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={soundsEnabled}
                    onChange={(e) => setSoundsEnabled(e.target.checked)}
                    className="w-4.5 h-4.5 rounded border-slate-300 dark:border-slate-700 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                  />
                </label>

                {/* Simulated Offline Mode */}
                <label className="flex items-center justify-between gap-3 cursor-pointer select-none border-t border-slate-200/60 dark:border-slate-800 pt-3">
                  <div className="space-y-0.5">
                    <span className="block text-xs font-bold text-slate-700 text-rose-700 dark:text-rose-400 flex items-center gap-1">
                      <CloudOff className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                      {language === 'ar' ? 'محاكاة وضع عدم الاتصال بالشبكة' : 'Simulated Offline Mode'}
                    </span>
                    <span className="block text-[10px] text-slate-400 dark:text-slate-500 leading-tight">{language === 'ar' ? 'فرض حالة عدم الاتصال لاختبار فاعلية التخزين المحلي الآمن' : "Force status to 'offline' to verify local storage fallback state handles safely"}</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={simulatedOffline}
                    onChange={(e) => setSimulatedOffline(e.target.checked)}
                    className="w-4.5 h-4.5 rounded border-slate-300 dark:border-slate-700 text-rose-600 focus:ring-rose-500 cursor-pointer"
                  />
                </label>

                {/* Double check confirmation */}
                <label className="flex items-center justify-between gap-3 cursor-pointer select-none border-t border-slate-200/60 dark:border-slate-800 pt-3">
                  <div className="space-y-0.5">
                    <span className="block text-xs font-bold text-slate-700 dark:text-slate-200">{language === 'ar' ? 'طلب تأكيدات الحذف المزدوجة' : 'Demolition Double Confirms'}</span>
                    <span className="block text-[10px] text-slate-400 dark:text-slate-500 leading-tight">{language === 'ar' ? 'تنبيه للتأكيد المزدوج قبل إتمام حذف عقود أو زيارات شفط' : 'Render confirmation alerts before deletion of contracts or logs'}</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={doubleConfirm}
                    onChange={(e) => setDoubleConfirm(e.target.checked)}
                    className="w-4.5 h-4.5 rounded border-slate-300 dark:border-slate-700 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                  />
                </label>

              </div>
            </div>

            <div className="flex items-center justify-end pt-5 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={handleSaveAppSettings}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[10px] font-bold uppercase tracking-wider cursor-pointer shadow-sm transition"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{language === 'ar' ? 'حفظ إعدادات وتفضيلات التطبيق' : 'Save App Preferences'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* QUICK TOUR & DEVICE REMEMBERED WALKTHROUGH */}
        <div className="bg-gradient-to-br from-indigo-950/40 via-slate-900 to-purple-950/40 rounded-2xl border border-indigo-500/40 p-5 shadow-sm space-y-4 text-xs">
          <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
            <div className="space-y-1">
              <span className="text-[9px] font-mono font-bold uppercase tracking-widest text-indigo-400">
                {language === 'ar' ? 'الجولة التعريفيّة وميزات التطبيق' : 'Onboarding Tour & Feature Guide'}
              </span>
              <h4 className="font-black text-white text-sm">
                {language === 'ar' ? 'دليل استخدام النظام للجهاز الحالي' : 'App Quick Tour on this Device'}
              </h4>
            </div>
            <div className="p-2 rounded-xl bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 shrink-0">
              <Sparkles className="w-4 h-4 text-amber-300" />
            </div>
          </div>

          <p className="text-[11px] text-slate-300 leading-relaxed">
            {language === 'ar'
              ? 'تم حفظ حالة تخطي أو إكمال الجولة التعريفيّة على هذا الجهاز تلقائياً حتى لا تظهر لك كإشعار مزعج في كل مرة. يمكنك في أي وقت إعادة تشغيلها للاطلاع على ميزات وأدوات النظام.'
              : 'The tour is remembered on this browser/device so it never interrupts you automatically. You can replay the walkthrough anytime to review workflows and team tools.'}
          </p>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                if (onReplayTour) {
                  onReplayTour();
                } else {
                  resetDeviceTourMemory('employee');
                  window.location.reload();
                }
              }}
              className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-black text-xs uppercase tracking-wider transition cursor-pointer shadow-md flex items-center justify-center gap-2 active:scale-95"
            >
              <Eye className="w-3.5 h-3.5 text-amber-300" />
              <span>{language === 'ar' ? 'إعادة تشغيل الجولة التعريفيّة' : 'Replay Quick Tour'}</span>
            </button>

            <span className="text-[10px] text-emerald-400 font-mono font-bold flex items-center justify-center gap-1 bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-1 rounded-lg">
              <Check className="w-3 h-3" />
              <span>{language === 'ar' ? 'الجهاز محفوظ: لا إزعاج تلقائي' : 'Device Remembered: No Popups'}</span>
            </span>
          </div>
        </div>

        {/* SYSTEM REFRESH INFO PANEL */}
        <div className="bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800 p-5 rounded-2xl space-y-3 leading-relaxed text-slate-650 dark:text-slate-300 text-xs">
          <div className="flex items-start gap-3">
            <Info className="w-5 h-5 text-indigo-500 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h5 className="font-bold text-slate-800 dark:text-white uppercase text-[10px] tracking-wider">{language === 'ar' ? 'الذاكرة المحلية السريعة للمتصفح' : 'Browser Local Cache Storage'}</h5>
              <p className="text-[11px] text-slate-550 dark:text-slate-400">
                {language === 'ar' 
                  ? 'يستخدم نظام وينجي التخزين المحلي للمتصفح لحفظ بيانات العمليات وتفضيلات التجربة محلياً. لا يؤدي مسح الذاكرة المؤقتة لمستعرض الويب إلى فقدان سجلات قاعدة البيانات السحابية فايرستور.'
                  : 'Wingi Connect utilizes browser-level localStorage for offline persistence state caching. Clearing your browser data will restore default values, but won\'t wipe remote Firestore database records.'}
              </p>
            </div>
          </div>
        </div>
      </div>

    </div>
  );
}
