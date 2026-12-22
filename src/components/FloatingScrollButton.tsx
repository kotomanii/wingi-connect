import React, { useState, useEffect } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';

interface FloatingScrollButtonProps {
  disabled?: boolean;
}

export default function FloatingScrollButton({ disabled = false }: FloatingScrollButtonProps) {
  const [scrollDirection, setScrollDirection] = useState<'down' | 'up'>('down');
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    if (disabled) {
      setIsVisible(false);
      return;
    }

    const handleScroll = () => {
      // Never display floating scroll button if chat window or messages tab is open/active
      const isChatActive = document.querySelector('[data-chat-window]') || 
                           document.querySelector('[data-chat-form]') ||
                           document.querySelector('#employee-chat-workspace');
      if (isChatActive || disabled) {
        setIsVisible(false);
        return;
      }

      // Check specifically for dedicated client form container or explicit scroll-nav forms
      const formElem = document.getElementById('client-form-container') || 
                       document.querySelector('form[data-scroll-nav="true"]');

      if (formElem) {
        setIsVisible(true);
        const rect = formElem.getBoundingClientRect();
        const viewportHeight = window.innerHeight;

        // Remaining scrollable distance to reach bottom of form
        const remainingFormScroll = rect.bottom - viewportHeight;
        
        // If remaining distance to bottom of form is less than half the form height (or < 150px), point UP; otherwise DOWN
        if (remainingFormScroll < Math.max(150, rect.height * 0.45)) {
          setScrollDirection('up');
        } else {
          setScrollDirection('down');
        }
        return;
      }

      // No long form present: check global page scroll
      const scrollY = window.scrollY || window.pageYOffset || document.documentElement.scrollTop || document.body.scrollTop || 0;
      const windowHeight = window.innerHeight;
      const fullHeight = Math.max(
        document.documentElement.scrollHeight,
        document.body.scrollHeight,
        document.documentElement.offsetHeight,
        document.body.offsetHeight
      );

      // Only display if page content exceeds viewport by a notable margin
      const isScrollable = fullHeight > windowHeight + 120;
      setIsVisible(isScrollable);

      // When scrolled past 200px or near bottom, show UP arrow; otherwise DOWN arrow
      if (scrollY > 200 || (scrollY + windowHeight >= fullHeight - 120)) {
        setScrollDirection('up');
      } else {
        setScrollDirection('down');
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true, capture: true });
    document.addEventListener('scroll', handleScroll, { passive: true, capture: true });
    window.addEventListener('resize', handleScroll);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && document.body) {
      resizeObserver = new ResizeObserver(() => handleScroll());
      resizeObserver.observe(document.body);
    }
    
    handleScroll();

    return () => {
      window.removeEventListener('scroll', handleScroll, { capture: true } as any);
      document.removeEventListener('scroll', handleScroll, { capture: true } as any);
      window.removeEventListener('resize', handleScroll);
      if (resizeObserver) {
        resizeObserver.disconnect();
      }
    };
  }, [disabled]);

  const handleScrollToggle = () => {
    const formElem = document.getElementById('client-form-container') || 
                     document.querySelector('form[data-scroll-nav="true"]');

    if (formElem) {
      if (scrollDirection === 'down') {
        formElem.scrollIntoView({ block: 'end', behavior: 'smooth' });
      } else {
        formElem.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }
      return;
    }

    // Global page scroll
    if (scrollDirection === 'down') {
      const fullHeight = Math.max(
        document.documentElement.scrollHeight,
        document.body.scrollHeight
      );
      window.scrollTo({
        top: fullHeight,
        behavior: 'smooth',
      });
    } else {
      window.scrollTo({
        top: 0,
        behavior: 'smooth',
      });
    }
  };

  if (!isVisible || disabled) return null;

  return (
    <div className="fixed bottom-[calc(5.75rem+env(safe-area-inset-bottom))] md:bottom-6 right-4 md:right-6 z-40 pointer-events-auto no-print">
      <button
        type="button"
        onClick={handleScrollToggle}
        id="global-floating-scroll-btn"
        className="wingi-liquid-glass-orb text-slate-900 dark:text-white w-12 h-12 rounded-full hover:scale-108 active:scale-94 transition-transform duration-200 flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0e9aa1]/50"
        title={scrollDirection === 'down' ? 'Scroll down' : 'Scroll up'}
        aria-label={scrollDirection === 'down' ? 'Scroll down' : 'Scroll up'}
      >
        {scrollDirection === 'down' ? (
          <ArrowDown className="relative z-10 w-5 h-5 stroke-[2.25] drop-shadow-[0_1px_1px_rgba(255,255,255,0.65)] dark:drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)]" />
        ) : (
          <ArrowUp className="relative z-10 w-5 h-5 stroke-[2.25] drop-shadow-[0_1px_1px_rgba(255,255,255,0.65)] dark:drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)]" />
        )}
      </button>
    </div>
  );
}
