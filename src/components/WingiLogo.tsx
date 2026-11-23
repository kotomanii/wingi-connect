import React from 'react';

const TRANSPARENT_WINGI_LOGO = '/assets/aistudio/regenerated_image_1784377830483-removebg-preview_6ac093be.png';

interface WingiLogoProps {
  className?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'header';
  showTagline?: boolean;
  imgStyle?: React.CSSProperties;
  onClick?: (e: React.MouseEvent<HTMLElement>) => void;
  href?: string;
  isLink?: boolean;
  srcOverride?: string;
}

export default function WingiLogo({ className = '', size = 'md', showTagline = true, imgStyle, onClick, href = '/', isLink = true, srcOverride }: WingiLogoProps) {
  // Dimension mappings for different placements
  const iconDimensions = {
    xs: { width: '34px', height: '34px' },
    sm: { width: '52px', height: '52px' },
    md: { width: '84px', height: '84px' },
    lg: { width: '140px', height: '140px' },
    xl: { width: '220px', height: '220px' },
    header: { width: '52px', height: '52px' }
  };

  const dim = iconDimensions[size as keyof typeof iconDimensions] || iconDimensions.md;

  const handleClick = (e: React.MouseEvent<HTMLElement>) => {
    if (onClick) {
      onClick(e);
    }
    
    // If user clicked standard left-click without modifier keys
    if (isLink && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      
      // Dispatch SPA home navigation event
      try {
        if (typeof CustomEvent === 'function') {
          window.dispatchEvent(new CustomEvent('navigate-home'));
        } else {
          const evt = document.createEvent('CustomEvent');
          evt.initCustomEvent('navigate-home', true, true, null);
          window.dispatchEvent(evt);
        }
      } catch (_) {}

      // Reset search params / hashes to return to home root if present
      if (window.location.search || window.location.hash) {
        window.history.pushState({}, '', window.location.pathname);
      }
    }
  };

  const content = (
    <div
      className={`relative flex items-center justify-center bg-transparent shrink-0 overflow-visible p-0.5 ${
        size === 'header' ? 'w-9 h-9 sm:w-[52px] sm:h-[52px]' : ''
      }`}
      style={size === 'header' ? undefined : { width: dim.width, height: dim.height }}
    >
      <img
        src={srcOverride || TRANSPARENT_WINGI_LOGO}
        alt="Wingi Connect Logo"
        className="w-full h-full object-contain bg-transparent select-none drop-shadow-[0_1px_3px_rgba(15,23,42,0.16)] dark:brightness-125 dark:contrast-110 dark:drop-shadow-[0_0_8px_rgba(255,255,255,0.48)]"
        referrerPolicy="no-referrer"
        style={imgStyle}
      />
    </div>
  );

  if (!isLink) {
    return (
      <div
        onClick={onClick}
        className={`inline-flex flex-col items-center justify-center text-center select-none shrink-0 overflow-visible ${className}`}
      >
        {content}
      </div>
    );
  }

  return (
    <a
      href={href}
      onClick={handleClick}
      title="Wingi Connect - Return to Home Page"
      className={`inline-flex flex-col items-center justify-center text-center cursor-pointer hover:opacity-90 active:scale-95 transition-all no-underline print:no-underline select-none border-none outline-none shrink-0 overflow-visible ${className}`}
    >
      {content}
    </a>
  );
}
