import React from 'react';

const TRANSPARENT_OPENING_LOGO = '/assets/aistudio/regenerated_image_1784377830483-removebg-preview_6ac093be.png';

interface WingiLoaderProps {
  fullScreen?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
}

export default function WingiLoader({
  fullScreen = true,
  size = 'lg'
}: WingiLoaderProps) {
  const containerClasses = fullScreen
    ? 'fixed inset-0 z-[99999] bg-white dark:bg-slate-950 flex flex-col items-center justify-center p-6 transition-opacity duration-300'
    : 'w-full py-12 flex flex-col items-center justify-center p-6 bg-transparent';

  const sizeClass = size === 'xs' ? 'w-32 h-32' : size === 'sm' ? 'w-48 h-48' : size === 'md' ? 'w-64 h-64' : size === 'xl' ? 'w-[420px] h-[420px]' : 'w-80 h-80';

  return (
    <div className={containerClasses}>
      <div className={`relative ${sizeClass} flex items-center justify-center bg-transparent p-2 overflow-visible animate-bounce transition-all duration-1000`}>
        <img
          src={TRANSPARENT_OPENING_LOGO}
          alt="Wingi Clean Flow Solutions"
          className="w-full h-full object-contain bg-transparent drop-shadow-[0_4px_12px_rgba(15,23,42,0.18)] dark:brightness-125 dark:contrast-110 dark:drop-shadow-[0_0_16px_rgba(255,255,255,0.45)]"
          referrerPolicy="no-referrer"
        />
      </div>
    </div>
  );
}

