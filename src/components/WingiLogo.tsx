import React from 'react';

const TRANSPARENT_WINGI_LOGO = '/assets/aistudio/IMG_20260905_065837-removebg-preview_4721a64a.png';

interface WingiLogoProps {
  className?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  showTagline?: boolean;
  imgStyle?: React.CSSProperties;
  onClick?: (e: React.MouseEvent<HTMLElement>) => void;
  href?: string;
  isLink?: boolean;
}

export default function WingiLogo({ className = '', size = 'md', showTagline = true, imgStyle, onClick, href = '/', isLink = true }: WingiLogoProps) {
  // Dimension mappings for different placements
  const iconDimensions = {
    xs: { width: '28px', height: '28px' },
    sm: { width: '48px', height: '48px' },
    md: { width: '84px', height: '84px' },
    lg: { width: '140px', height: '140px' },
    xl: { width: '220px', height: '220px' }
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
    <div className="relative flex items-center justify-center bg-transparent" style={{ width: dim.width, height: dim.height }}>
      <img
        src={TRANSPARENT_WINGI_LOGO}
        alt="Wingi Connect Logo"
        className="w-full h-full object-contain bg-transparent"
        referrerPolicy="no-referrer"
        style={imgStyle}
      />
    </div>
  );

  if (!isLink) {
    return (
      <div
        onClick={onClick}
        className={`inline-flex flex-col items-center justify-center text-center select-none ${className}`}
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
      className={`inline-flex flex-col items-center justify-center text-center cursor-pointer hover:opacity-90 active:scale-95 transition-all no-underline print:no-underline select-none border-none outline-none ${className}`}
    >
      {content}
    </a>
  );
}
