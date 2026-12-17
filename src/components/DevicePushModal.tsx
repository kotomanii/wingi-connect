import React, { useState, useEffect } from 'react';
import { WingiInlineLoader } from './WingiLoader';
import { 
  Bell, 
  Smartphone, 
  CheckCircle2, 
  AlertCircle, 
  Send, 
  Clock, 
  MessageSquare, 
  AlertOctagon, 
  Radio, 
  Receipt, 
  X, 
  RefreshCw,
  Sparkles,
  ShieldCheck,
  Check
} from 'lucide-react';
import { 
  isPushSupported, 
  getNotificationPermission, 
  getPushCompatibilityDetails,
  checkDevicePushSubscription, 
  subscribeDeviceToPush, 
  testDeviceBackgroundPush 
} from '../utils/pushNotifications';

interface DevicePushModalProps {
  isOpen: boolean;
  onClose: () => void;
  language: 'en' | 'ar';
  userRole?: string;
  userName?: string;
  userId?: string;
  clientId?: string;
  clientName?: string;
}

export default function DevicePushModal({
  isOpen,
  onClose,
  language,
  userRole = 'employee',
  userName,
  userId,
  clientId,
  clientName
}: DevicePushModalProps) {
  const isAr = language === 'ar';

  const [supported, setSupported] = useState(false);
  const [compat, setCompat] = useState(() => getPushCompatibilityDetails());
  const [permission, setPermission] = useState<string>('default');
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [testCountdown, setTestCountdown] = useState<number | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    const checkStatus = async () => {
      const details = getPushCompatibilityDetails();
      setCompat(details);
      const isSupp = isPushSupported();
      setSupported(isSupp);
      const perm = getNotificationPermission();
      setPermission(perm);

      if (isSupp) {
        const sub = await checkDevicePushSubscription();
        setIsSubscribed(!!sub);
      }
    };

    checkStatus();
  }, [isOpen]);

  // Countdown handler for 5-second test push
  useEffect(() => {
    let timer: any;
    if (testCountdown !== null && testCountdown > 0) {
      timer = setTimeout(() => {
        setTestCountdown(testCountdown - 1);
      }, 1000);
    } else if (testCountdown === 0) {
      setTestCountdown(null);
    }
    return () => clearTimeout(timer);
  }, [testCountdown]);

  if (!isOpen) return null;

  const handleSubscribe = async () => {
    setLoading(true);
    setFeedback(null);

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
      setIsSubscribed(true);
      setFeedback({
        type: 'success',
        text: isAr
          ? 'تم تفعيل التنبيهات بنجاح! ستصلك الإشعارات على هذا الجهاز حتى لو كان التطبيق أو المتصفح مغلقاً.'
          : 'Background push notifications activated! You will receive alerts on this device even when the app is closed.'
      });
    } else {
      setFeedback({
        type: 'error',
        text: result.error || (isAr ? 'تعذر تفعيل الإشعارات. يرجى التحقق من إعدادات المتصفح.' : 'Failed to enable notifications. Please check your browser permission settings.')
      });
    }
  };

  const handleTestNotification = async (delaySeconds: number = 0) => {
    setLoading(true);
    setFeedback(null);

    if (delaySeconds > 0) {
      setTestCountdown(delaySeconds);
      setFeedback({
        type: 'info',
        text: isAr
          ? `سيتم إرسال التنبيه خلال ${delaySeconds} ثوانٍ! أغلق هذه النافذة أو اقفل شاشة هاتفك الآن لتجربة وصول الإشعار في الخلفية.`
          : `Alert will arrive in ${delaySeconds} seconds! Lock your phone screen or close this tab now to verify background delivery.`
      });
    }

    const res = await testDeviceBackgroundPush(delaySeconds);
    setLoading(false);

    if (res.success) {
      if (delaySeconds === 0) {
        setFeedback({
          type: 'success',
          text: isAr ? 'تم إرسال إشعار تجريبي فوري لجهازك بنجاح!' : 'Test notification sent successfully to your device!'
        });
      }
    } else {
      setFeedback({
        type: 'error',
        text: res.error || (isAr ? 'فشل إرسال الإشعار التجريبي.' : 'Failed to send test notification.')
      });
    }
  };

  const alertCategories = [
    {
      id: 'messages',
      icon: MessageSquare,
      color: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/60 dark:text-indigo-400',
      titleEn: 'Team & Client Messages',
      titleAr: 'رسائل الفريق والعملاء',
      descEn: 'Direct messages, dispatch instructions, and channel chats.',
      descAr: 'المحادثات المباشرة، توجيهات الشفط، ورسائل غرف العمليات.'
    },
    {
      id: 'alerts',
      icon: AlertOctagon,
      color: 'text-rose-600 bg-rose-50 dark:bg-rose-950/60 dark:text-rose-400',
      titleEn: 'Emergency & Service Alerts',
      titleAr: 'تنبيهات الطوارئ والخدمة',
      descEn: 'Urgent cleaning requests, tanker callouts, and schedule changes.',
      descAr: 'طلبات الشفط الطارئة، نداءات الصهاريج، وتعديلات المواعيد.'
    },
    {
      id: 'broadcasts',
      icon: Radio,
      color: 'text-amber-600 bg-amber-50 dark:bg-amber-950/60 dark:text-amber-400',
      titleEn: 'Corporate Broadcasts',
      titleAr: 'الإعلانات والتعميمات',
      descEn: 'Operational announcements, safety protocols, and municipal updates.',
      descAr: 'التعميمات الإدارية، تعليمات السلامة، ومستجدات البلدية.'
    },
    {
      id: 'incidents',
      icon: AlertCircle,
      color: 'text-orange-600 bg-orange-50 dark:bg-orange-950/60 dark:text-orange-400',
      titleEn: 'Incidents & Damage Reports',
      titleAr: 'بلاغات الحوادث والأضرار',
      descEn: 'Grease trap overflows, pipe leaks, and compliance warnings.',
      descAr: 'طفح مصائد الدهون، تسربات الأنابيب، وإنذارات الامتثال.'
    },
    {
      id: 'billings',
      icon: Receipt,
      color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 dark:text-emerald-400',
      titleEn: 'Billing & Invoices',
      titleAr: 'الفواتير والتحصيلات',
      descEn: 'Invoices issued (tax included), due date reminders, and receipts.',
      descAr: 'الفواتير الصادرة شاملة الضريبة، تذكيرات السداد، وسندات القبض.'
    }
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div 
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        dir={isAr ? 'rtl' : 'ltr'}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-600/20">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 dark:text-white text-base">
                {isAr ? 'تنبيهات الجهاز في الخلفية' : 'Background Device Notifications'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isAr ? 'تصلك الإشعارات حتى عندما يكون التطبيق مغلقاً' : 'Delivers alerts even when the web app is closed'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-6">
          {/* Device Status Card */}
          <div className={`p-4 rounded-xl border transition-all ${
            isSubscribed 
              ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/50' 
              : 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/50'
          }`}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                  isSubscribed 
                    ? 'bg-emerald-600 text-white shadow-xs' 
                    : 'bg-amber-500 text-white shadow-xs'
                }`}>
                  {isSubscribed ? <CheckCircle2 className="w-5 h-5" /> : <Bell className="w-5 h-5" />}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-slate-900 dark:text-white">
                      {isAr ? 'حالة التنبيهات على هذا الجهاز' : 'Device Notification Status'}
                    </span>
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      isSubscribed
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-300'
                    }`}>
                      {isSubscribed ? (isAr ? 'مفعلة ونشطة' : 'Active & Connected') : (isAr ? 'غير مفعلة' : 'Not Activated')}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                    {isSubscribed
                      ? (isAr 
                          ? 'الجهاز متصل ومسجل لاستقبال كافة التنبيهات حتى أثناء قفل الشاشة أو إغلاق المتصفح.' 
                          : 'This device is connected to receive push alerts even when the browser or app is closed.')
                      : (isAr 
                          ? 'اضغط زر التفعيل بالأسفل لتفويض جهازك باستقبال التنبيهات الفورية المهمة.' 
                          : 'Click below to authorize background notifications so you never miss critical updates.')}
                  </p>
                </div>
              </div>
            </div>

            {/* Action Buttons inside Status */}
            <div className="mt-4 pt-3 border-t border-slate-200/60 dark:border-slate-700/60 flex flex-wrap gap-2">
              {compat.isInIframe ? (
                <a
                  href={typeof window !== 'undefined' ? window.location.href : '/'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full sm:w-auto px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-lg transition flex items-center justify-center gap-2 shadow-sm"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{isAr ? 'فتح الصفحة مباشرة لتفعيل الإشعارات' : 'Open Direct Page to Enable Alerts'}</span>
                </a>
              ) : !isSubscribed ? (
                <button
                  type="button"
                  onClick={handleSubscribe}
                  disabled={loading}
                  className="w-full sm:w-auto px-4 py-2 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white font-bold text-xs rounded-lg transition flex items-center justify-center gap-2 shadow-sm cursor-pointer"
                >
                  {loading ? <WingiInlineLoader className="w-5 h-5" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                  <span>{isAr ? 'تفعيل الإشعارات في المتصفح (بدون تثبيت تطبيق)' : 'Enable Browser Notifications (No App Install Needed)'}</span>
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2 w-full">
                  <button
                    type="button"
                    onClick={() => handleTestNotification(5)}
                    disabled={loading || testCountdown !== null}
                    className="flex-1 min-w-[180px] px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-lg transition flex items-center justify-center gap-2 shadow-xs cursor-pointer"
                    title={isAr ? 'اختبار الإشعار بعد 5 ثوانٍ لتجربة قفل الهاتف أو إغلاق التطبيق' : 'Test after 5 seconds so you can close tab or lock phone'}
                  >
                    {testCountdown !== null ? (
                      <>
                        <WingiInlineLoader className="w-5 h-5" />
                        <span>{isAr ? `تصل خلال ${testCountdown} ثوانٍ...` : `Arrives in ${testCountdown}s...`}</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-3.5 h-3.5" />
                        <span>{isAr ? 'تجربة إشعار في الخلفية (٥ ثوانٍ)' : 'Test Background Push (5s Timer)'}</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleTestNotification(0)}
                    disabled={loading}
                    className="px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs rounded-lg transition flex items-center gap-1.5 shadow-xs cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                    <span>{isAr ? 'إشعار فوري' : 'Instant Test'}</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Feedback Messages */}
          {feedback && (
            <div className={`p-3.5 rounded-xl text-xs flex items-start gap-2.5 ${
              feedback.type === 'success' 
                ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                : feedback.type === 'error'
                ? 'bg-rose-50 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                : 'bg-indigo-50 text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
            }`}>
              <div className="shrink-0 mt-0.5">
                {feedback.type === 'success' && <CheckCircle2 className="w-4 h-4 text-emerald-600" />}
                {feedback.type === 'error' && <AlertCircle className="w-4 h-4 text-rose-600" />}
                {feedback.type === 'info' && <Clock className="w-4 h-4 text-indigo-600" />}
              </div>
              <span className="leading-relaxed">{feedback.text}</span>
            </div>
          )}

          {/* Categories Grid */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h4 className="font-bold text-xs text-slate-500 uppercase tracking-wider">
                {isAr ? 'أنواع التنبيهات المشمولة في الخلفية' : 'Covered Background Alert Categories'}
              </h4>
              <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-1">
                <Check className="w-3 h-3" />
                {isAr ? 'كافة التنبيهات مفعلة' : 'All Channels Enabled'}
              </span>
            </div>

            <div className="space-y-2.5">
              {alertCategories.map(cat => {
                const IconComponent = cat.icon;
                return (
                  <div 
                    key={cat.id}
                    className="p-3 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50 flex items-start gap-3"
                  >
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${cat.color}`}>
                      <IconComponent className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-xs text-slate-800 dark:text-slate-100">
                          {isAr ? cat.titleAr : cat.titleEn}
                        </span>
                        <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-normal">
                        {isAr ? cat.descAr : cat.descEn}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Browser Compatibility & iOS Platform Note */}
          <div className="p-3 bg-slate-100 dark:bg-slate-800 rounded-xl text-[11px] text-slate-600 dark:text-slate-400 space-y-1.5">
            <p className="font-semibold text-slate-800 dark:text-slate-200">
              {isAr ? 'كيف تعمل الإشعارات بدون تثبيت التطبيق:' : 'How Notifications Work Without Installing:'}
            </p>
            <p>
              {isAr
                ? 'على هواتف أندرويد وأجهزة الكمبيوتر (ويندوز/ماك)، تصل الإشعارات فور السماح بها مباشرة من المتصفح أو موقع wingico.com حتى بعد إغلاق المتصفح — دون الحاجة لإضافة التطبيق للشاشة الرئيسية.'
                : 'On Android and Desktop (Windows/Mac), notifications work directly from the browser or wingico.com even when the browser is closed — no Home Screen install needed.'}
            </p>
            <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
              {isAr
                ? 'ملاحظة لمستخدمي آيفون/آيباد: نظام أبل iOS يمنع إشعارات شاشة القفل من تبويب المتصفح فقط، لكن يمكنك استلام التنبيهات عبر واتساب أو عند فتح البوابة — أو اختيار "إضافة إلى الشاشة الرئيسية" في سفاري لإشعارات شاشة القفل.'
                : 'Apple iPhone/iPad note: iOS blocks web lockscreen push inside Safari tabs unless added via Share -> Add to Home Screen; WhatsApp and live portal alerts still deliver without installing.'}
            </p>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs rounded-xl transition cursor-pointer"
          >
            {isAr ? 'إغلاق' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
}
