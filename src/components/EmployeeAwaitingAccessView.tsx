import React, { useState } from 'react';
import { WingiInlineLoader } from './WingiLoader';
import { 
  ShieldAlert, 
  Lock, 
  RefreshCw, 
  LogOut, 
  Mail, 
  Copy, 
  Check, 
  UserCheck, 
  AlertCircle,
  Sun,
  Moon
} from 'lucide-react';
import { UserProfile } from '../types';
import { useLanguage } from '../utils/LanguageContext';

interface EmployeeAwaitingAccessViewProps {
  currentUser: UserProfile;
  onSignOut: () => void;
  onRefreshPermissions: () => Promise<void> | void;
}

export default function EmployeeAwaitingAccessView({
  currentUser,
  onSignOut,
  onRefreshPermissions
}: EmployeeAwaitingAccessViewProps) {
  const { language, setLanguage, theme, setTheme, isRtl } = useLanguage();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [refreshMessage, setRefreshMessage] = useState<string | null>(null);

  const itEmail = 'it@wingico.com';

  const handleCopyEmail = () => {
    navigator.clipboard.writeText(itEmail);
    setCopiedEmail(true);
    setTimeout(() => setCopiedEmail(false), 2500);
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    setRefreshMessage(null);
    try {
      await onRefreshPermissions();
      setRefreshMessage(
        language === 'ar'
          ? 'تم التحقق من قاعدة البيانات: لم يتم منح صلاحيات بعد. يرجى مراجعة مسؤول IT.'
          : 'Checked database: No access has been granted yet. Please contact your IT Manager.'
      );
    } catch (_) {
      setRefreshMessage(
        language === 'ar' 
          ? 'حدث خطأ أثناء فحص الصلاحيات، يرجى المحاولة لاحقاً.' 
          : 'Error re-checking permissions, please try again.'
      );
    } finally {
      setIsRefreshing(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 flex flex-col font-sans transition-colors duration-200">
      {/* Top Header Bar */}
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/80 backdrop-blur-md sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          {/* Logo & App Brand */}
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 flex items-center justify-center text-white font-black text-sm shadow-md shadow-indigo-600/20">
              W
            </div>
            <div>
              <span className="font-black text-base tracking-tight text-slate-900 dark:text-white flex items-center gap-1.5">
                WINGI <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">OPS</span>
              </span>
              <span className="text-[10px] text-slate-400 font-mono block leading-none">
                Enterprise Operations Portal
              </span>
            </div>
          </div>

          {/* User Badge, Theme & Language Controls, Sign Out */}
          <div className="flex items-center gap-2 sm:gap-3">
            {/* User Profile Pill */}
            <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
              <div className={`w-6 h-6 rounded-full ${currentUser.avatarColor || 'bg-indigo-600'} text-white flex items-center justify-center text-[10px] font-black`}>
                {currentUser.name ? currentUser.name.charAt(0).toUpperCase() : 'U'}
              </div>
              <div className="text-left">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block leading-tight">
                  {currentUser.name}
                </span>
                <span className="text-[9px] uppercase font-mono text-slate-400 block leading-none">
                  {currentUser.role}
                </span>
              </div>
            </div>

            {/* Language Switcher */}
            <button
              type="button"
              onClick={() => setLanguage(language === 'ar' ? 'en' : 'ar')}
              className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition cursor-pointer border border-slate-200 dark:border-slate-700"
              title="Toggle Language"
            >
              {language === 'ar' ? 'English' : 'العربية'}
            </button>

            {/* Theme Switcher */}
            <button
              type="button"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition cursor-pointer border border-slate-200 dark:border-slate-700"
              title="Toggle Theme"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-indigo-500" />}
            </button>

            {/* Sign Out Button */}
            <button
              type="button"
              onClick={onSignOut}
              className="px-3 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 dark:text-rose-400 border border-rose-200 dark:border-rose-800 transition cursor-pointer flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{language === 'ar' ? 'تسجيل الخروج' : 'Sign Out'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Empty State Content Container */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6 lg:p-8">
        <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border-2 border-slate-200/80 dark:border-slate-800 rounded-3xl p-6 sm:p-10 shadow-2xl space-y-8 animate-fade-in text-center relative overflow-hidden">
          {/* Decorative Security Background Glow */}
          <div className="absolute -top-24 -left-24 w-48 h-48 bg-amber-500/10 dark:bg-amber-500/5 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute -bottom-24 -right-24 w-48 h-48 bg-indigo-500/10 dark:bg-indigo-500/5 rounded-full blur-3xl pointer-events-none" />

          {/* Central Security Shield & Lock Badge */}
          <div className="relative mx-auto w-24 h-24">
            <div className="w-24 h-24 rounded-3xl bg-amber-50 dark:bg-amber-950/60 border-2 border-amber-300 dark:border-amber-700 text-amber-600 dark:text-amber-400 flex items-center justify-center shadow-lg shadow-amber-500/10 mx-auto">
              <ShieldAlert className="w-12 h-12" />
            </div>
            <div className="absolute -bottom-2 -right-2 w-9 h-9 rounded-2xl bg-slate-900 text-white flex items-center justify-center border-2 border-white dark:border-slate-800 shadow-md">
              <Lock className="w-4 h-4 text-amber-400" />
            </div>
          </div>

          {/* Main Informational Texts */}
          <div className="space-y-3">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-100 dark:bg-amber-950/80 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-800 text-[10px] font-mono font-black uppercase tracking-widest">
              <AlertCircle className="w-3.5 h-3.5" />
              <span>
                {language === 'ar' ? 'بانتظار اعتماد الصلاحيات من الإدارة' : 'Operations Hub Access Required'}
              </span>
            </div>

            <h2 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight">
              {language === 'ar' 
                ? 'لم يتم منحك صلاحية الوصول للنظام بعد' 
                : 'Access Has Not Been Granted Yet'}
            </h2>

            <p className="text-sm text-slate-600 dark:text-slate-300 max-w-lg mx-auto leading-relaxed">
              {language === 'ar' ? (
                <>
                  مرحباً <span className="font-bold text-slate-900 dark:text-white">{currentUser.name}</span>. تم تسجيل دخول حسابك بنجاح، ولكن لم يتم تحديد أو منح صلاحيات الأقسام لك من قِبل <span className="font-bold text-indigo-600 dark:text-indigo-400">المالك أو مدير تقنية المعلومات (IT Manager)</span> حتى الآن.
                  <br />
                  <span className="block mt-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    يرجى التواصل مع مسؤول تقنية المعلومات لمنحك الصلاحيات المناسبة عبر لوحة (Operations Hub Access).
                  </span>
                </>
              ) : (
                <>
                  Welcome <span className="font-bold text-slate-900 dark:text-white">{currentUser.name}</span>. You have successfully authenticated, but access permissions have not been assigned to your account by the <span className="font-bold text-indigo-600 dark:text-indigo-400">Company Owner or IT Manager</span> yet.
                  <br />
                  <span className="block mt-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Please contact the IT Manager or Company Owner to configure and grant your system access via Operations Hub Access.
                  </span>
                </>
              )}
            </p>
          </div>

          {/* Account Details Box */}
          <div className="bg-slate-50 dark:bg-slate-800/60 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800 max-w-md mx-auto text-left space-y-2.5">
            <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5 text-indigo-500" />
              <span>{language === 'ar' ? 'بيانات الحساب الحالي' : 'Authenticated Employee Profile'}</span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <span className="text-[10px] text-slate-400 block">{language === 'ar' ? 'الاسم:' : 'Name:'}</span>
                <span className="font-bold text-slate-800 dark:text-slate-200 truncate block">{currentUser.name}</span>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 block">{language === 'ar' ? 'الدور الوظيفي:' : 'Assigned Role:'}</span>
                <span className="font-mono font-bold uppercase text-indigo-600 dark:text-indigo-400">{currentUser.role}</span>
              </div>
              <div className="col-span-2">
                <span className="text-[10px] text-slate-400 block">{language === 'ar' ? 'البريد الإلكتروني:' : 'Email Address:'}</span>
                <span className="font-mono text-slate-700 dark:text-slate-300 break-all">{currentUser.email || 'N/A'}</span>
              </div>
            </div>
          </div>

          {/* IT Manager Contact Card */}
          <div className="p-4 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 max-w-md mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-left">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-md">
                <Mail className="w-4 h-4" />
              </div>
              <div>
                <span className="text-xs font-bold text-indigo-950 dark:text-indigo-200 block">
                  {language === 'ar' ? 'مكتب مسؤول تقنية المعلومات (IT Desk)' : 'IT Administrator Desk'}
                </span>
                <span className="text-[11px] font-mono text-indigo-700 dark:text-indigo-300 block">
                  {itEmail}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleCopyEmail}
              className="px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-indigo-100 dark:hover:bg-slate-700 text-indigo-600 dark:text-indigo-300 rounded-xl text-xs font-bold border border-indigo-200 dark:border-slate-700 transition cursor-pointer flex items-center gap-1.5 shrink-0"
            >
              {copiedEmail ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedEmail ? (language === 'ar' ? 'تم النسخ' : 'Copied') : (language === 'ar' ? 'نسخ الإيميل' : 'Copy Email')}</span>
            </button>
          </div>

          {/* Feedback Refresh Banner */}
          {refreshMessage && (
            <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 max-w-md mx-auto animate-fade-in">
              {refreshMessage}
            </div>
          )}

          {/* Bottom Actions */}
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isRefreshing}
              className="w-full sm:w-auto px-6 py-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-2xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer shadow-lg shadow-indigo-600/20 flex items-center justify-center gap-2 active:scale-95 disabled:opacity-60"
            >
              {isRefreshing ? <WingiInlineLoader className="w-5 h-5" /> : <RefreshCw className="w-4 h-4" />}
              <span>
                {isRefreshing 
                  ? (language === 'ar' ? 'جارٍ الفحص...' : 'Checking...') 
                  : (language === 'ar' ? 'فحص الصلاحيات الآن' : 'Check Access Status')}
              </span>
            </button>

            <button
              type="button"
              onClick={onSignOut}
              className="w-full sm:w-auto px-6 py-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-2xl text-xs font-black uppercase tracking-wider transition cursor-pointer border border-slate-200 dark:border-slate-700 flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4 text-slate-500" />
              <span>{language === 'ar' ? 'تسجيل الخروج لحساب آخر' : 'Sign In as Another User'}</span>
            </button>
          </div>
        </div>
      </main>

      {/* Footer Minimal Notice */}
      <footer className="py-4 text-center text-[10px] text-slate-400 font-mono">
        Wingi Operations Governance System • Operations Hub Access Control Protocol
      </footer>
    </div>
  );
}
