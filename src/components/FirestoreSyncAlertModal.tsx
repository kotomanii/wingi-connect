import React from 'react';
import { WingiInlineLoader } from './WingiLoader';
import { AlertCircle, CloudOff, RefreshCw, ShieldAlert, X } from 'lucide-react';
import { SyncDiagnosticDetail } from '../utils/firestoreSyncState';

interface FirestoreSyncAlertModalProps {
  diagnostic: SyncDiagnosticDetail | null;
  language: 'en' | 'ar';
  isRetrying?: boolean;
  onRetry: () => void;
  onDismiss: () => void;
}

const getFriendlyAreaName = (path: string, isAr: boolean): string => {
  const root = (path || '').split('/')[0];
  switch (root) {
    case 'clients':
      return isAr ? 'بيانات العملاء' : 'Client Records';
    case 'service_logs':
      return isAr ? 'سجلات الخدمة والأرشيف' : 'Service Archive & Logs';
    case 'billing_records':
    case 'invoice_history':
      return isAr ? 'الفواتير والمدفوعات' : 'Invoices & Billing';
    case 'off_days':
      return isAr ? 'الجدول والعطلات' : 'Schedules & Off-Days';
    case 'user_profiles':
      return isAr ? 'حسابات الفريق' : 'Team Accounts';
    default:
      return isAr ? 'البيانات السحابية' : 'Cloud Records';
  }
};

export default function FirestoreSyncAlertModal({
  diagnostic,
  language,
  isRetrying = false,
  onRetry,
  onDismiss,
}: FirestoreSyncAlertModalProps) {
  if (!diagnostic) return null;
  const isAr = language === 'ar';
  const areaName = getFriendlyAreaName(diagnostic.path, isAr);

  const getHeadingAndGuidance = () => {
    switch (diagnostic.category) {
      case 'permission':
        return {
          badge: isAr ? 'صلاحية الوصول مطلوبة' : 'Access Check Needed',
          title: isAr
            ? `يتطلب عرض ${areaName} صلاحية حسابك`
            : `${areaName} Need Account Permission`,
          summary: isAr
            ? 'اتصالك بالإنترنت يعمل بشكل طبيعي، لكن حسابك لا يملك حالياً إذن الوصول إلى هذه السجلات. يرجى التواصل مع الإدارة أو مسؤول النظام لتحديث الصلاحية، ثم الضغط على إعادة المحاولة.'
            : `Your internet is working fine, but your current account doesn't have access to view or update ${areaName.toLowerCase()}. Please ask your manager or IT admin to check your permissions, then try again.`,
        };
      case 'unauthenticated':
        return {
          badge: isAr ? 'يرجى تسجيل الدخول' : 'Sign-In Required',
          title: isAr
            ? 'يرجى تأكيد تسجيل الدخول لمزامنة السجلات'
            : 'Please Sign In Again to Sync Your Data',
          summary: isAr
            ? 'انتهت صلاحية الجلسة الحالية. اتصالك بالإنترنت سليم، لكن يلزم تسجيل الدخول مجدداً لتحديث البيانات السحابية بأمان.'
            : 'Your session needs a quick refresh before cloud records can finish loading. Please sign in again or click Retry Sync below.',
        };
      case 'quota':
        return {
          badge: isAr ? 'الوضع المحلي النشط' : 'Daily Limit Reached',
          title: isAr
            ? 'تم الوصول للحد اليومي للمزامنة السحابية'
            : 'Cloud Sync Paused for Today',
          summary: isAr
            ? 'اتصالك بالإنترنت سليم، ولكن تم الوصول للحد اليومي للخادم السحابي. يمكنك الاستمرار في العمل بشكل طبيعي على النسخة المحفوظة على جهازك وسيتم استئناف المزامنة تلقائياً لاحقاً.'
            : 'Your internet connection is working normally, but the daily cloud usage limit has been reached. You can continue working smoothly with your saved records and syncing will resume automatically once the limit resets.',
        };
      case 'precondition':
      case 'config':
      case 'unknown':
        return {
          badge: isAr ? 'تنبيه المزامنة' : 'Cloud Sync Notice',
          title: isAr
            ? `تعذر تحميل ${areaName} مؤقتاً`
            : `We Couldn't Load ${areaName} Right Now`,
          summary: isAr
            ? 'اتصالك بالإنترنت متصل، لكن الخادم السحابي واجه مشكلة مؤقتة أثناء تجهيز هذه البيانات (وليست مشكلة في الإنترنت لديك). جرّب إعادة المحاولة بعد لحظات، وإذا استمرت المشكلة تواصل مع الدعم الفني.'
            : `Your internet connection is active, but the cloud service ran into a temporary setup issue while loading ${areaName.toLowerCase()}. Please click Retry Sync below, or let IT support know if it keeps happening.`,
        };
      case 'cache_only':
      case 'network':
      default:
        return {
          badge: isAr ? 'حالة الاتصال' : 'Offline Mode',
          title: isAr
            ? 'يتم عرض النسخة المحفوظة على جهازك'
            : 'Showing Saved Offline Copies',
          summary: isAr
            ? 'لم نتمكن من الوصول للخادم السحابي الآن، لذلك نعرض لك آخر نسخة محفوظة على جهازك. ستتم مزامنة أي تغييرات تلقائياً بمجرد عودة الاتصال.'
            : 'We could not reach the cloud server just now, so you are seeing the latest records saved on this device. Updates will sync automatically once connected.',
        };
    }
  };

  const info = getHeadingAndGuidance();
  const IconComp =
    diagnostic.isNetworkIssue || diagnostic.category === 'cache_only'
      ? CloudOff
      : diagnostic.category === 'permission' || diagnostic.category === 'unauthenticated'
      ? ShieldAlert
      : AlertCircle;

  return (
    <div
      className="fixed inset-0 z-[270] bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in no-print"
      dir={isAr ? 'rtl' : 'ltr'}
      role="dialog"
      aria-modal="true"
      aria-labelledby="firestore-sync-alert-title"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl max-w-md w-full overflow-hidden">
        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                  diagnostic.isNetworkIssue || diagnostic.category === 'cache_only'
                    ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800 text-amber-600 dark:text-amber-400'
                    : 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800 text-indigo-600 dark:text-indigo-400'
                }`}
              >
                <IconComp className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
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
              aria-label={isAr ? 'إغلاق التنبيه' : 'Close notice'}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {info.summary}
          </p>

          <details className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5 text-[11px] text-slate-500 dark:text-slate-400">
            <summary className="cursor-pointer font-bold select-none text-slate-600 dark:text-slate-300">
              {isAr ? 'تفاصيل تقنية للدعم الفني' : 'Technical details for support'}
            </summary>
            <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1 font-mono text-[10.5px] break-words">
              <div>{isAr ? 'القسم:' : 'Section:'} {diagnostic.path} ({diagnostic.operation})</div>
              <div>{isAr ? 'الحالة:' : 'Code:'} {diagnostic.code}</div>
              {diagnostic.message && <div className="opacity-80">{diagnostic.message}</div>}
            </div>
          </details>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={onDismiss}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer whitespace-nowrap"
            >
              {isAr ? 'حسناً' : 'Got It'}
            </button>
            <button
              type="button"
              onClick={onRetry}
              disabled={isRetrying}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              {isRetrying ? <WingiInlineLoader className="w-5 h-5" /> : <RefreshCw className="w-3.5 h-3.5" />}
              <span>{isAr ? 'إعادة المزامنة' : 'Retry Sync'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
