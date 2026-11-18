import React from 'react';
import { Download } from 'lucide-react';
import { usePWAInstall } from '../utils/usePWAInstall';

interface PWAInstallButtonProps {
  language?: 'en' | 'ar';
  className?: string;
}

export default function PWAInstallButton({
  language = 'en',
  className = '',
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, promptToInstall } = usePWAInstall();

  if (isInstalled || !isInstallable) {
    return null;
  }

  return (
    <button
      type="button"
      onClick={promptToInstall}
      className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-black uppercase tracking-wider transition cursor-pointer shadow-xs whitespace-nowrap ${className}`}
      title={language === 'ar' ? 'تثبيت تطبيق Wingi Connect للعمل بدون إنترنت' : 'Install Wingi Connect App for Offline Field Access'}
    >
      <Download className="w-3.5 h-3.5 shrink-0" />
      <span className="hidden sm:inline">
        {language === 'ar' ? 'تثبيت التطبيق' : 'Install App'}
      </span>
    </button>
  );
}
