import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../utils/useOnlineStatus';

interface OfflineIndicatorProps {
  language?: 'en' | 'ar';
  queuedCount?: number;
}

export default function OfflineIndicator({
  language = 'en',
  queuedCount = 0,
}: OfflineIndicatorProps) {
  const browserOnline = useOnlineStatus();
  const manualOfflineSetting =
    typeof window !== 'undefined' &&
    window.localStorage?.getItem('wingi_setting_offline') === 'true';

  if (browserOnline && !manualOfflineSetting) return null;
  const isAr = language === 'ar';

  return (
    <div
      className="fixed bottom-[calc(5.75rem+env(safe-area-inset-bottom))] md:bottom-4 left-4 right-4 sm:left-auto sm:right-6 sm:w-auto max-w-md z-[120] bg-amber-950/95 text-amber-50 border border-amber-700/80 px-4 py-2.5 rounded-xl shadow-xl flex items-center gap-2.5 text-xs font-semibold no-print"
      dir={isAr ? 'rtl' : 'ltr'}
      role="status"
      aria-live="polite"
    >
      <WifiOff className="w-4 h-4 text-amber-300 shrink-0" />
      <span className="leading-snug">
        {isAr
          ? `أنت غير متصل بالإنترنت — يتم حفظ التغييرات محلياً للمزامنة التلقائية.${queuedCount > 0 ? ` (${queuedCount} بانتظار الرفع)` : ''}`
          : `Offline Mode — Field changes are queued locally and will auto-sync.${queuedCount > 0 ? ` (${queuedCount} queued)` : ''}`}
      </span>
    </div>
  );
}
