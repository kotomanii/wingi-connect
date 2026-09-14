import React from 'react';
// @ts-ignore
import companyLogo from '../assets/images/regenerated_image_1784377830483.jpg';

interface WingiLoaderProps {
  fullScreen?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
}

export default function WingiLoader({
  fullScreen = true,
  size = 'lg'
}: WingiLoaderProps) {
  const containerClasses = fullScreen
    ? 'fixed inset-0 z-[99999] bg-white flex flex-col items-center justify-center p-6 transition-opacity duration-300'
    : 'w-full py-12 flex flex-col items-center justify-center p-6 bg-white';

  const sizeClass = size === 'xs' ? 'w-32 h-32' : size === 'sm' ? 'w-48 h-48' : size === 'md' ? 'w-64 h-64' : size === 'xl' ? 'w-[420px] h-[420px]' : 'w-80 h-80';

  return (
    <div className={containerClasses}>
      <div className={`relative ${sizeClass} flex items-center justify-center animate-bounce transition-all duration-1000`}>
        <img
          src={companyLogo}
          alt="Wingi Clean Flow Solutions"
          className="w-full h-full object-contain"
          referrerPolicy="no-referrer"
        />
      </div>
    </div>
  );
}

