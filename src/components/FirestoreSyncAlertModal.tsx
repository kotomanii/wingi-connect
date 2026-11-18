import React from 'react';
import { AlertCircle, Database, RefreshCw, ShieldAlert, WifiOff, X } from 'lucide-react';
import { SyncDiagnosticDetail } from '../utils/firestoreSyncState';

interface FirestoreSyncAlertModalProps {
  diagnostic: SyncDiagnosticDetail | null;
  language: 'en' | 'ar';
  isRetrying?: boolean;
  onRetry: () => void;
  onDismiss: () => void;
}

export default function FirestoreSyncAlertModal({
  diagnostic,
  language,
  isRetrying = false,
  onRetry,
  onDismiss,
}: FirestoreSyncAlertModalProps) {
  if (!diagnostic) return null;
  const isAr = language === 'ar';

  const getHeadingAndGuidance = () => {
    switch (diagnostic.category) {
      case 'permission':
        return {
          badge: isAr ? 'ليست مشكلة شبكة · قواعد الحماية' : 'Not a Network Issue · Security Rules',
          title: isAr
            ? 'تعذر تحميل البيانات أو الأرشيف بسبب صلاحيات Firestore'
            : 'Firestore Sync Blocked (Not a Network Issue)',
          summary: isAr
            ? 'رفضت قاعدة بيانات Firestore قراءة أو مزامنة البيانات بسبب قواعد الأمان أو الصلاحيات (Permission Denied)، ولذلك قد لا تظهر البيانات أو الأرشيف رغم وجود اتصال بالإنترنت.'
            : 'Firestore rejected syncing this collection or archive due to security rules or missing permissions — NOT because of an internet or network failure.',
        };
      case 'unauthenticated':
        return {
          badge: isAr ? 'ليست مشكلة شبكة · مطلوب تسجيل الدخول' : 'Not a Network Issue · Auth Session',
          title: isAr
            ? 'مطلوب مصادقة Firebase لعرض السجلات والأرشيف'
            : 'Firebase Session Required for Cloud Sync',
          summary: isAr
            ? 'اتصالك بالإنترنت سليم، لكن Firestore يتطلب جلسة مصادقة نشطة (مثل تسجيل الدخول عبر Google) لمزامنة البيانات والأرشيف.'
            : 'Your internet connection is working, but Firestore requires an active Firebase Auth session before syncing cloud records and archives.',
        };
      case 'quota':
        return {
          badge: isAr ? 'ليست مشكلة شبكة · تجاوز الحصة اليومية' : 'Not a Network Issue · Quota Exceeded',
          title: isAr
            ? 'تم بلوغ الحد اليومي لقراءة Firestore'
            : 'Firestore Daily Quota Limit Reached',
          summary: isAr
            ? 'البيانات غير ظاهرة من السحابة بسبب استهلاك حصة القراءة المجانية اليومية في Firestore، وليس بسبب انقطاع الشبكة.'
            : 'Cloud data and archive synchronization paused because the Firebase project reached its daily Firestore quota — this is NOT a network issue.',
        };
      case 'precondition':
        return {
          badge: isAr ? 'ليست مشكلة شبكة · إعداد الاستعلام/الفهرس' : 'Not a Network Issue · Query / Index',
          title: isAr
            ? 'تحتاج عملية مزامنة Firestore إلى فهرس أو تهيئة استعلام'
            : 'Firestore Query Precondition Failed',
          summary: isAr
            ? 'اتصالك بالشبكة نشط، لكن الاستعلام السحابي يفتقر إلى فهرس أو شرط مسبق في Firestore (Failed Precondition).'
            : 'Your network is connected, but Firestore reported a failed precondition or missing composite index on this query.',
        };
      case 'config':
        return {
          badge: isAr ? 'ليست مشكلة شبكة · إعدادات المشروع' : 'Not a Network Issue · Configuration',
          title: isAr
            ? 'تعذر العثور على قاعدة بيانات Firestore المحددة'
            : 'Firestore Project or Database Configuration Mismatch',
          summary: isAr
            ? 'الشبكة متصلة، لكن معرف المشروع أو قاعدة البيانات في الإعدادات لا يطابق قاعدة Firestore نشطة.'
            : 'Your network is online, but the configured Firebase project or database ID did not respond.',
        };
      case 'cache_only':
        return {
          badge: isAr ? 'ليست مشكلة شبكة · السحابة لم ترد' : 'Not a Network Issue · Server Unconfirmed',
          title: isAr
            ? 'الجهاز متصل بالإنترنت ولكن Firestore لم يزامن السجلات أو الأرشيف'
            : 'Online, Yet Firestore Did Not Sync Data or Archive',
          summary: isAr
            ? 'تم اكتشاف اتصال إنترنت نشط، ومع ذلك يعرض التطبيق الذاكرة المحلية فقط لأن خادم Firestore لم يؤكد مزامنة البيانات بعد.'
            : 'Your device is online, so missing data or archive items are NOT caused by a local network outage — Firestore has not returned a live server snapshot yet.',
        };
      case 'network':
        return {
          badge: isAr ? 'تنبيه الاتصال بالشبكة' : 'Network / Offline State',
          title: isAr
            ? 'تعذر الوصول إلى خادم Firestore بسبب الشبكة'
            : 'Cannot Reach Firestore Server (Network Offline)',
          summary: isAr
            ? 'يبدو أن الاتصال بالإنترنت منقطع أو غير مستقر. يتم عرض السجلات المحفوظة محلياً مؤقتاً.'
            : 'Your device appears offline or unable to reach Cloud Firestore. Locally cached records are shown until connection returns.',
        };
      default:
        return {
          badge: isAr ? 'ليست مشكلة شبكة · خطأ في الخادم' : 'Not a Network Issue · Sync Exception',
          title: isAr
            ? 'توقفت مزامنة Firestore عن جلب البيانات أو الأرشيف'
            : 'Firestore Cloud Sync Failed (Not a Network Issue)',
          summary: isAr
            ? 'حدث خطأ تقني في مزامنة Firestore منع تحديث البيانات أو الأرشيف، رغم سلامة اتصال الشبكة.'
            : 'A non-network Firestore error prevented syncing cloud data or archive records.',
        };
    }
  };

  const info = getHeadingAndGuidance();
  const IconComp = diagnostic.isNetworkIssue
    ? WifiOff
    : diagnostic.category === 'permission' || diagnostic.category === 'unauthenticated'
    ? ShieldAlert
    : diagnostic.category === 'quota'
    ? Database
    : AlertCircle;

  return (
    <div
      className="fixed inset-0 z-[270] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in no-print"
      dir={isAr ? 'rtl' : 'ltr'}
      role="dialog"
      aria-modal="true"
      aria-labelledby="firestore-sync-alert-title"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden">
        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                  diagnostic.isNetworkIssue
                    ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800 text-amber-600 dark:text-amber-400'
                    : 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400'
                }`}
              >
                <IconComp className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <div className="text-[11px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                  {info.badge}
                </div>
                <h3
                  id="firestore-sync-alert-title"
                  className="text-base font-black text-slate-900 dark:text-white leading-snug"
                >
                  {info.title}
                </h3>
              </div>
            </div>
            <button
              type="button"
              onClick={onDismiss}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
              aria-label={isAr ? 'إغلاق التنبيه' : 'Close alert'}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {info.summary}
          </p>

          <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-1.5 text-xs font-mono">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">
                {isAr ? 'النطاق المتأثر:' : 'Affected Scope:'}
              </span>
              <span className="font-bold text-slate-900 dark:text-slate-100">
                {diagnostic.path} ({diagnostic.operation})
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">
                {isAr ? 'التصنيف:' : 'Diagnosis:'}
              </span>
              <span className="font-bold text-slate-900 dark:text-slate-100">
                {diagnostic.code} · {diagnostic.isNetworkIssue ? 'NETWORK' : 'NON-NETWORK'}
              </span>
            </div>
            {diagnostic.message && (
              <div className="pt-1.5 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 break-words">
                {diagnostic.message}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={onDismiss}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer whitespace-nowrap"
            >
              {isAr ? 'فهمت · إغلاق' : 'Dismiss'}
            </button>
            <button
              type="button"
              onClick={onRetry}
              disabled={isRetrying}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRetrying ? 'animate-spin' : ''}`} />
              <span>{isAr ? 'إعادة محاولة المزامنة' : 'Retry Cloud Sync'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
