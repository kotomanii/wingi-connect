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
      const isScrollable = fullHeight > windowHeight + 250;
      setIsVisible(isScrollable);

      // When scrolled past 250px or near bottom, show UP arrow; otherwise DOWN arrow
      if (scrollY > 250 || (scrollY + windowHeight >= fullHeight - 150)) {
        setScrollDirection('up');
      } else {
        setScrollDirection('down');
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true, capture: true });
    document.addEventListener('scroll', handleScroll, { passive: true, capture: true });
    window.addEventListener('resize', handleScroll);
    
    handleScroll();

    return () => {
      window.removeEventListener('scroll', handleScroll, { capture: true } as any);
      document.removeEventListener('scroll', handleScroll, { capture: true } as any);
      window.removeEventListener('resize', handleScroll);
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
    <div className="fixed bottom-20 sm:bottom-6 right-5 sm:right-6 z-30 pointer-events-auto">
      <button
        type="button"
        onClick={handleScrollToggle}
        id="global-floating-scroll-btn"
        className="bg-blue-600/90 hover:bg-blue-600 active:bg-blue-700 text-white p-3 rounded-full shadow-xl hover:shadow-blue-500/40 hover:scale-110 active:scale-95 transition-all duration-300 flex items-center justify-center border-2 border-white cursor-pointer"
        title={scrollDirection === 'down' ? 'Scroll down' : 'Scroll up'}
        aria-label={scrollDirection === 'down' ? 'Scroll down' : 'Scroll up'}
      >
        {scrollDirection === 'down' ? (
          <ArrowDown className="w-5 h-5 stroke-[2.5]" />
        ) : (
          <ArrowUp className="w-5 h-5 stroke-[2.5]" />
        )}
      </button>
    </div>
  );
}
