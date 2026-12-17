import React, { useState } from 'react';
import { WingiInlineLoader } from './WingiLoader';
import { 
  ShieldAlert, 
  Lock, 
  RefreshCw, 
  LogOut, 
  MessageSquare, 
  User, 
  Mail, 
  Shield, 
  Key, 
  Clock, 
  AlertCircle,
  HelpCircle,
  CheckCircle2,
  ExternalLink
} from 'lucide-react';
import { UserProfile } from '../types';
import { useLanguage } from '../utils/LanguageContext';
import WingiLogo from './WingiLogo';

interface AccessRequiredViewProps {
  currentUser: UserProfile;
  onRefreshAccess: () => Promise<void> | void;
  onSignOut: () => void;
}

export default function AccessRequiredView({
  currentUser,
  onRefreshAccess,
  onSignOut
}: AccessRequiredViewProps) {
  const { language, isRtl, theme } = useLanguage();
  const isAr = language === 'ar';
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshNotice, setRefreshNotice] = useState<string | null>(null);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    setRefreshNotice(null);
    try {
      await onRefreshAccess();
      setRefreshNotice(
        isAr 
          ? 'تم فحص الصلاحيات من الخادم. إذا قام مدير تقنية المعلومات بمنحك الصلاحيات ستفتح الشاشة تلقائياً.' 
          : 'Permissions checked from server. If the IT Manager granted your access, your modules will unlock automatically.'
      );
      setTimeout(() => setRefreshNotice(null), 5000);
    } catch {
      setRefreshNotice(isAr ? 'تعذر الاتصال بالخادم مؤقتاً.' : 'Could not reach server temporarily.');
    } finally {
      setTimeout(() => setIsRefreshing(false), 600);
    }
  };

  const handleWhatsAppIT = () => {
    const itPhone = '971500000000'; // Standard enterprise IT support number
    const message = isAr
      ? `السلام عليكم، أنا الموظف ${currentUser.name} (${currentUser.email} - رتبة: ${currentUser.role}). قمت بتسجيل الدخول إلى النظام وأرجو التكرم بتفعيل ومنح صلاحيات منصة العمليات (Operations Hub Access) لحسابي.`
      : `Hello, I am ${currentUser.name} (${currentUser.email} - Role: ${currentUser.role}). I have signed into Wingi Connect and would like to request Operations Hub Access for my account.`;
    
    const url = `https://wa.me/${itPhone}?text=${encodeURIComponent(message)}`;
    window.open(url, '_blank');
  };

  return (
    <div 
      className="min-h-screen w-full bg-slate-950 text-white flex flex-col justify-between p-4 sm:p-8 selection:bg-rose-500 selection:text-white"
      dir={isRtl ? 'rtl' : 'ltr'}
    >
      {/* Top Header */}
      <header className="max-w-4xl mx-auto w-full flex items-center justify-between pb-6 border-b border-slate-800">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-slate-900 rounded-2xl border border-slate-800 shadow-md">
            <WingiLogo size="sm" showTagline={false} isLink={false} />
          </div>
          <div>
            <h1 className="text-lg font-black tracking-tight text-white flex items-center gap-2">
              Wingi Connect
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30 uppercase">
                {isAr ? 'صلاحيات مقفلة' : 'Access Restricted'}
              </span>
            </h1>
            <span className="text-[11px] font-mono text-slate-400">Operations Hub Access Control</span>
          </div>
        </div>

        {/* Sign Out Button */}
        <button
          type="button"
          onClick={onSignOut}
          className="px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 text-slate-300 text-xs font-bold transition flex items-center gap-2 cursor-pointer shadow-xs active:scale-95"
        >
          <LogOut className="w-3.5 h-3.5 text-slate-400" />
          <span>{isAr ? 'تسجيل الخروج' : 'Sign Out'}</span>
        </button>
      </header>

      {/* Main Empty State Content */}
      <main className="max-w-2xl mx-auto w-full my-auto py-10 text-center space-y-6">
        {/* Animated Lock Shield Graphic */}
        <div className="relative inline-flex items-center justify-center">
          <div className="w-24 h-24 rounded-3xl bg-gradient-to-tr from-rose-950/80 via-rose-900/40 to-amber-950/60 border-2 border-rose-500/40 shadow-2xl flex items-center justify-center relative">
            <Lock className="w-11 h-11 text-rose-400" />
          </div>
          <div className="absolute -top-1.5 -right-1.5 p-2 bg-amber-400 text-slate-950 rounded-2xl shadow-lg font-black border border-amber-300">
            <Key className="w-4 h-4" />
          </div>
        </div>

        {/* Primary Notification Message */}
        <div className="space-y-3">
          <span className="px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider font-mono bg-rose-500/10 text-rose-400 border border-rose-500/30 inline-block">
            {isAr ? 'لم يتم منحك صلاحية الوصول بعد' : 'No Operations Hub Access Granted Yet'}
          </span>

          <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight leading-snug">
            {isAr 
              ? 'يرجى التواصل مع مدير تقنية المعلومات أو المالك لمنحك صلاحية الوصول إلى النظام' 
              : 'Please contact the IT Manager or Owner to grant you access to the system'}
          </h2>

          <p className="text-sm text-slate-300 max-w-lg mx-auto leading-relaxed font-medium">
            {isAr
              ? 'لقد قمت بتسجيل الدخول بحسابك بنجاح. ولكن طبقاً لسياسة الأمان والتحكم، تظل واجهة التطبيق فارغة حتى يقوم المالك أو مدير تقنية المعلومات بمنحك وتفعيل صلاحيات التبويبات المحددة لك عبر تبويب (صلاحيات منصة العمليات).'
              : 'You have signed in with your account successfully. However, in accordance with security policy, the system remains empty until the Owner or IT Manager explicitly grants your tab permissions in the Operations Hub Access desk.'}
          </p>
        </div>

        {/* Authenticated Employee Details Card */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-5 text-left max-w-lg mx-auto shadow-xl space-y-3">
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-2xl flex items-center justify-center text-sm font-black text-white ${currentUser.avatarColor || 'bg-indigo-600'}`}>
                {currentUser.name.split(' ').map(n => n[0]).join('').substring(0, 2)}
              </div>
              <div>
                <h4 className="text-sm font-extrabold text-white leading-tight">{currentUser.name}</h4>
                <span className="text-[11px] font-mono text-slate-400">{currentUser.email}</span>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-lg text-[10px] font-mono font-black uppercase tracking-widest bg-slate-800 text-slate-300 border border-slate-700">
              {currentUser.role}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs font-mono pt-1">
            <div className="p-2.5 bg-slate-950/60 rounded-xl border border-slate-800/80">
              <span className="text-slate-400 text-[10px] block">{isAr ? 'حالة الحساب' : 'Account Status'}</span>
              <span className="text-emerald-400 font-bold flex items-center gap-1 mt-0.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {isAr ? 'موثق' : 'Authenticated'}
              </span>
            </div>
            <div className="p-2.5 bg-slate-950/60 rounded-xl border border-slate-800/80">
              <span className="text-slate-400 text-[10px] block">{isAr ? 'حالة الصلاحيات' : 'Hub Clearance'}</span>
              <span className="text-rose-400 font-bold flex items-center gap-1 mt-0.5">
                <Clock className="w-3.5 h-3.5" />
                {isAr ? 'بانتظار التفويض' : 'Awaiting Grant'}
              </span>
            </div>
          </div>
        </div>

        {/* Feedback or Server Check Notice */}
        {refreshNotice && (
          <div className="p-3 bg-indigo-950/60 border border-indigo-700/60 text-indigo-200 rounded-2xl text-xs max-w-lg mx-auto font-medium animate-fade-in flex items-center gap-2 text-left">
            <AlertCircle className="w-4 h-4 text-indigo-400 shrink-0" />
            <span>{refreshNotice}</span>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2 max-w-lg mx-auto">
          {/* WhatsApp IT Button */}
          <button
            type="button"
            onClick={handleWhatsAppIT}
            className="w-full sm:w-auto flex-1 px-5 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs uppercase tracking-wider transition cursor-pointer flex items-center justify-center gap-2 shadow-lg hover:shadow-emerald-600/30 active:scale-95"
          >
            <MessageSquare className="w-4 h-4" />
            <span>{isAr ? 'تواصل مع تقنية المعلومات عبر واتساب' : 'Contact IT Manager on WhatsApp'}</span>
            <ExternalLink className="w-3 h-3 opacity-70" />
          </button>

          {/* Refresh Access Button */}
          <button
            type="button"
            onClick={handleRefresh}
            disabled={isRefreshing}
            className="w-full sm:w-auto px-5 py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 border border-slate-700 hover:border-slate-600 text-slate-200 font-extrabold text-xs uppercase tracking-wider transition cursor-pointer flex items-center justify-center gap-2 active:scale-95 shadow-md disabled:opacity-50"
          >
            {isRefreshing ? <WingiInlineLoader className="w-5 h-5" /> : <RefreshCw className="w-4 h-4" />}
            <span>{isRefreshing ? (isAr ? 'جارٍ الفحص...' : 'Checking...') : (isAr ? 'تحديث والتحقق الآن' : 'Check Access Now')}</span>
          </button>
        </div>
      </main>

      {/* Footer */}
      <footer className="max-w-4xl mx-auto w-full text-center pt-6 border-t border-slate-800/60 text-slate-400 text-xs font-mono">
        {isAr 
          ? 'نظام إدارة وأمان الصلاحيات - وينجي كونيكت © 2026' 
          : 'Wingi Connect • Operations Hub Security & Zero-Trust Governance © 2026'}
      </footer>
    </div>
  );
}
