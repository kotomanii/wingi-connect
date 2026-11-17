import React from 'react';

const TRANSPARENT_OPENING_LOGO = '/assets/aistudio/IMG_20260905_065837-removebg-preview_4721a64a.png';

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
      <div className={`relative ${sizeClass} flex items-center justify-center bg-transparent animate-bounce transition-all duration-1000`}>
        <img
          src={TRANSPARENT_OPENING_LOGO}
          alt="Wingi Clean Flow Solutions"
          className="w-full h-full object-contain bg-transparent drop-shadow-xl"
          referrerPolicy="no-referrer"
        />
      </div>
    </div>
  );
}

