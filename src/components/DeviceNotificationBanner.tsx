import React, { useState, useEffect } from 'react';
import { 
  Bell, 
  Smartphone, 
  CheckCircle2, 
  X, 
  Sparkles, 
  Clock,
  Share,
  PlusSquare
} from 'lucide-react';
import { 
  isPushSupported, 
  getNotificationPermission, 
  getPushCompatibilityDetails,
  subscribeDeviceToPush, 
  testDeviceBackgroundPush 
} from '../utils/pushNotifications';

interface DeviceNotificationBannerProps {
  language: 'en' | 'ar';
  userRole?: string;
  userName?: string;
  userId?: string;
  clientId?: string;
  clientName?: string;
}

export default function DeviceNotificationBanner({
  language,
  userRole = 'employee',
  userName,
  userId,
  clientId,
  clientName
}: DeviceNotificationBannerProps) {
  const isAr = language === 'ar';
  const [permission, setPermission] = useState<string>('default');
  const [supported, setSupported] = useState<boolean>(false);
  const [dismissed, setDismissed] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [showIosGuide, setShowIosGuide] = useState<boolean>(false);
  const compat = getPushCompatibilityDetails();

  useEffect(() => {
    const isSupp = isPushSupported();
    setSupported(isSupp || compat.isIOS);
    if (!isSupp && !compat.isIOS) return;

    const currentPerm = getNotificationPermission();
    setPermission(currentPerm);

    // If permission was already granted in browser, automatically keep subscription alive in Firestore
    if (currentPerm === 'granted') {
      subscribeDeviceToPush({
        role: userRole as any,
        userId,
        userName,
        clientId,
        clientName
      }).catch(err => console.warn('[DeviceNotificationBanner] Auto-subscribe error:', err));
    }

    // Check if user dismissed it in this session
    const isDismissed = sessionStorage.getItem('wingi_push_banner_dismissed') === 'true';
    setDismissed(isDismissed);
  }, [userRole, userId, userName, clientId, clientName, compat.isIOS]);

  // Countdown timer for 5-second lock screen test
  useEffect(() => {
    let timer: any;
    if (countdown !== null && countdown > 0) {
      timer = setTimeout(() => {
        setCountdown(countdown - 1);
      }, 1000);
    } else if (countdown === 0) {
      setCountdown(null);
    }
    return () => clearTimeout(timer);
  }, [countdown]);

  // Hide banner if notifications are not supported or if user has already granted permission or dismissed banner
  if ((!supported && !compat.isIOS) || dismissed || permission === 'granted') {
    return null;
  }

  const handleEnable = async () => {
    if (compat.needsPwaInstall) {
      setShowIosGuide(true);
      return;
    }

    setLoading(true);
    setStatusMessage(null);

    // Explicitly triggers the device system dialog requesting permission to send notifications
    const result = await subscribeDeviceToPush({
      role: userRole as any,
      userId,
      userName,
      clientId,
      clientName
    });

    setLoading(false);
    setPermission(result.permission);

    if (result.success) {
      setStatusMessage(
        isAr 
          ? 'تم تفعيل التنبيهات بنجاح! ستصلك الرسائل والتحديثات حتى عند إغلاق التطبيق.' 
          : 'Push alerts enabled! You will receive notifications even when the app is closed.'
      );
      // Auto-hide after 5 seconds
      setTimeout(() => setDismissed(true), 5000);
    } else {
      setStatusMessage(
        result.error || (isAr ? 'تعذر التفعيل أو تم رفض الإذن.' : 'Permission denied or not granted.')
      );
    }
  };

  const handleBackgroundTest = async () => {
    setCountdown(5);
    setStatusMessage(
      isAr 
        ? 'سيصل الإشعار خلال 5 ثوانٍ! يمكنك الآن قفل شاشة هاتفك أو إغلاق المتصفح لاختبار وصول التنبيه في الخلفية.'
        : 'Notification scheduled in 5 seconds! Lock your phone screen or close the web app now to verify background arrival.'
    );
    await testDeviceBackgroundPush(5);
  };

  const handleDismiss = () => {
    setDismissed(true);
    sessionStorage.setItem('wingi_push_banner_dismissed', 'true');
  };

  return (
    <div className="w-full bg-linear-to-r from-indigo-900 via-slate-900 to-indigo-950 text-white border-b-2 border-indigo-500/30 px-3 py-2.5 sm:px-4 sm:py-3 shadow-xl relative z-40 animate-fade-in">
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
        {/* Left / Info info */}
        <div className="flex items-start sm:items-center gap-3">
          <div className="p-2 rounded-xl bg-indigo-500/20 text-amber-300 border border-indigo-400/30 shrink-0">
            <Bell className="w-5 h-5 animate-pulse text-amber-300" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs sm:text-sm font-black tracking-wide text-white flex items-center gap-1.5">
                {isAr ? 'تفعيل إشعارات شاشة القفل والخلفية' : 'Enable Device Lock Screen Notifications'}
              </span>
              <span className="px-2 py-0.5 rounded-full text-[9.5px] font-mono font-bold bg-amber-400/20 text-amber-300 border border-amber-400/40">
                {isAr ? 'حتى عند إغلاق التطبيق' : 'Works When Closed'}
              </span>
            </div>
            <p className="text-[11px] sm:text-xs text-slate-300 mt-0.5 leading-relaxed">
              {isAr
                ? 'استلم تنبيهات الرسائل الجديدة، بلاغات الأعطال، والفواتير مباشرة على شاشة هاتفك أو حاسوبك حتى عند إطفاء الشاشة أو إغلاق المتصفح.'
                : 'Receive real-time chat messages, urgent incident alerts, and job updates directly on your device lock screen even when the app is closed or screen is off.'}
            </p>
            {statusMessage && (
              <p className="text-[11px] font-bold text-emerald-300 mt-1 flex items-center gap-1 animate-fade-in">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>{statusMessage}</span>
              </p>
            )}
          </div>
        </div>

        {/* Right / Actions */}
        <div className="flex items-center gap-2 self-end md:self-center shrink-0">
          <button
            type="button"
            onClick={handleEnable}
            disabled={loading}
            className="px-3.5 py-1.5 sm:px-4 sm:py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 active:bg-indigo-700 text-white text-xs font-black transition-all shadow-md shadow-indigo-600/40 cursor-pointer flex items-center gap-1.5 active:scale-95 disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            <span>{isAr ? 'تفعيل تنبيهات الجهاز' : 'Enable Device Push Alerts'}</span>
          </button>

          <button
            type="button"
            onClick={handleBackgroundTest}
            disabled={loading || countdown !== null}
            className="px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-xl bg-slate-800 hover:bg-slate-700 active:bg-slate-900 border border-slate-700 text-amber-300 text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 disabled:opacity-50"
            title={isAr ? 'اختبار وصول الإشعار مع إطفاء الشاشة' : 'Test lock screen push (5s delay)'}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>
              {countdown !== null 
                ? `${countdown}s...` 
                : (isAr ? 'اختبار قفل الشاشة (5ث)' : 'Screen-Off Test (5s)')}
            </span>
          </button>

          <button
            type="button"
            onClick={handleDismiss}
            className="p-1.5 sm:p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/80 transition cursor-pointer"
            title={isAr ? 'تجاهل' : 'Dismiss'}
            aria-label={isAr ? 'تجاهل' : 'Dismiss'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* iOS Safari Home Screen Required Modal */}
      {showIosGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-xs animate-fade-in">
          <div className="bg-slate-900 border border-indigo-500/40 rounded-2xl max-w-md w-full p-6 text-white shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-indigo-500/20 text-indigo-400">
                  <Smartphone className="w-5 h-5" />
                </div>
                <h3 className="font-bold text-base text-white">
                  {isAr ? 'خطوة تفعيل الإشعارات على iPhone / iPad' : 'iOS Notification Setup Required'}
                </h3>
              </div>
              <button 
                type="button" 
                onClick={() => setShowIosGuide(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              {isAr
                ? 'يشترط نظام Apple iOS إضافة الموقع إلى الشاشة الرئيسية أولاً لتشغيل إشعارات شاشة القفل والخلفية:'
                : 'Apple iOS requires adding this web app to your Home Screen first to enable background lock-screen notifications:'}
            </p>

            <div className="space-y-3 bg-slate-950/60 p-3.5 rounded-xl border border-slate-800 text-xs">
              <div className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-indigo-600 text-white flex items-center justify-center font-bold text-[11px] shrink-0 mt-0.5">1</span>
                <div>
                  <span className="font-bold text-slate-200">{isAr ? 'اضغط زر المشاركة' : 'Tap the Share button'}</span>
                  <div className="flex items-center gap-1 text-slate-400 mt-0.5">
                    <Share className="w-3.5 h-3.5 text-indigo-400" />
                    <span>{isAr ? 'في شريط Safari السفلي' : 'in Safari\'s bottom toolbar'}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-indigo-600 text-white flex items-center justify-center font-bold text-[11px] shrink-0 mt-0.5">2</span>
                <div>
                  <span className="font-bold text-slate-200">{isAr ? 'اختر "إضافة إلى الصفحة الرئيسية"' : 'Select "Add to Home Screen"'}</span>
                  <div className="flex items-center gap-1 text-slate-400 mt-0.5">
                    <PlusSquare className="w-3.5 h-3.5 text-indigo-400" />
                    <span>{isAr ? 'ثم اضغط "إضافة" (Add)' : 'then tap "Add" in top right'}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <span className="w-5 h-5 rounded-full bg-indigo-600 text-white flex items-center justify-center font-bold text-[11px] shrink-0 mt-0.5">3</span>
                <div>
                  <span className="font-bold text-slate-200">{isAr ? 'افتح التطبيق من الشاشة الرئيسية' : 'Open from Home Screen'}</span>
                  <p className="text-slate-400 mt-0.5">{isAr ? 'واضغط "تفعيل" لتصلك كافة البلاغات والرسائل فوراً.' : 'Tap "Enable on Device" to receive instant alerts with phone locked.'}</p>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowIosGuide(false)}
              className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 font-bold text-xs text-white transition shadow-md cursor-pointer"
            >
              {isAr ? 'حسناً، فهمت' : 'Got it'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
