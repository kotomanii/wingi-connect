import React, { useState, useEffect } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';

export default function FloatingScrollButton() {
  const [scrollDirection, setScrollDirection] = useState<'down' | 'up'>('down');
  const [isVisible, setIsVisible] = useState(true);

  useEffect(() => {
    const handleScroll = () => {
      const formElem = document.getElementById('client-form-container') || document.querySelector('form');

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

      // No form present: check global page scroll
      const scrollY = window.scrollY || window.pageYOffset || document.documentElement.scrollTop || document.body.scrollTop || 0;
      const windowHeight = window.innerHeight;
      const fullHeight = Math.max(
        document.documentElement.scrollHeight,
        document.body.scrollHeight,
        document.documentElement.offsetHeight,
        document.body.offsetHeight
      );

      // Only display if page content exceeds viewport
      const isScrollable = fullHeight > windowHeight + 100;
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
  }, []);

  const handleScrollToggle = () => {
    const formElem = document.getElementById('client-form-container') || document.querySelector('form');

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

  if (!isVisible) return null;

  return (
    <div className="fixed bottom-6 right-6 z-50">
      <button
        type="button"
        onClick={handleScrollToggle}
        id="global-floating-scroll-btn"
        className="bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white p-3.5 rounded-full shadow-2xl hover:shadow-blue-500/40 hover:scale-110 active:scale-95 transition-all duration-300 flex items-center justify-center border-2 border-white cursor-pointer"
        title={scrollDirection === 'down' ? 'Scroll down' : 'Scroll up'}
        aria-label={scrollDirection === 'down' ? 'Scroll down' : 'Scroll up'}
      >
        {scrollDirection === 'down' ? (
          <ArrowDown className="w-6 h-6 stroke-[2.5]" />
        ) : (
          <ArrowUp className="w-6 h-6 stroke-[2.5]" />
        )}
      </button>
    </div>
  );
}
