import React, { useEffect, useId, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';

export interface LiquidGlassSearchProps {
  value: string;
  onChange: (nextValue: string) => void;
  placeholder?: string;
  language?: 'en' | 'ar';
  className?: string;
  expandedWidthClass?: string;
  align?: 'start' | 'end';
  ariaLabel?: string;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onFocus?: (e: React.FocusEvent<HTMLInputElement>) => void;
  onClear?: () => void;
  defaultExpanded?: boolean;
  inputId?: string;
  size?: 'sm' | 'md';
}

export default function LiquidGlassSearch({
  value,
  onChange,
  placeholder,
  language,
  className = '',
  expandedWidthClass = 'w-[min(320px,calc(100vw-3rem))] sm:w-[290px] md:w-[320px]',
  align = 'end',
  ariaLabel,
  onKeyDown,
  onFocus,
  onClear,
  defaultExpanded = false,
  inputId,
  size = 'md',
}: LiquidGlassSearchProps) {
  const generatedId = useId();
  const resolvedId = inputId || generatedId;
  const resolvedLang =
    language ||
    (typeof document !== 'undefined' && document.documentElement.dir === 'rtl'
      ? 'ar'
      : 'en');
  const isAr = resolvedLang === 'ar';
  const resolvedPlaceholder =
    placeholder || (isAr ? 'ابحث عن أي شيء...' : 'Search anything...');

  const [isExpanded, setIsExpanded] = useState<boolean>(defaultExpanded);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const hasValue = value.trim().length > 0;
  const heightClass = size === 'sm' ? 'h-9' : 'h-10';
  const collapsedWidthClass = size === 'sm' ? 'w-9' : 'w-10';

  const focusInputSafely = () => {
    const el = inputRef.current;
    if (!el) return;
    try {
      el.focus({ preventScroll: true });
    } catch {
      el.focus();
    }
    const len = el.value.length;
    try {
      el.setSelectionRange(len, len);
    } catch {
      // ignore non-selectable input types
    }
  };

  const handleOpen = () => {
    if (!isExpanded) {
      setIsExpanded(true);
      // Synchronous focus attempt keeps iOS Safari soft keyboard permission intact
      requestAnimationFrame(() => {
        focusInputSafely();
      });
      setTimeout(() => {
        focusInputSafely();
      }, 60);
    } else {
      focusInputSafely();
    }
  };

  const handleCollapse = () => {
    if (!isExpanded) return;
    setIsExpanded(false);
    inputRef.current?.blur();
  };

  const handleClear = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    onChange('');
    onClear?.();
    focusInputSafely();
  };

  useEffect(() => {
    if (!isExpanded) return;

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (containerRef.current && target && !containerRef.current.contains(target)) {
        handleCollapse();
      }
    };

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        handleCollapse();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isExpanded]);

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      handleCollapse();
      return;
    }
    onKeyDown?.(e);
  };

  return (
    <div
      ref={containerRef}
      dir={isAr ? 'rtl' : 'ltr'}
      className={`relative inline-flex items-center max-w-full ${
        align === 'end' ? 'justify-end' : 'justify-start'
      } ${className}`}
    >
      <div
        role="search"
        onClick={!isExpanded ? handleOpen : undefined}
        className={`wingi-liquid-search ${heightClass} ${
          isExpanded
            ? `wingi-liquid-search-expanded ${expandedWidthClass}`
            : `wingi-liquid-search-collapsed ${collapsedWidthClass} cursor-pointer`
        } ${!isExpanded && hasValue ? 'wingi-liquid-search-has-query' : ''}`}
      >
        {/* Persistent morphing search icon button */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (!isExpanded) handleOpen();
            else focusInputSafely();
          }}
          aria-label={ariaLabel || resolvedPlaceholder}
          aria-expanded={isExpanded}
          aria-controls={resolvedId}
          title={resolvedPlaceholder}
          className={`relative flex items-center justify-center shrink-0 rounded-full text-slate-600 dark:text-slate-200 transition-transform duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#23bcc3]/60 cursor-pointer ${
            size === 'sm' ? 'w-9 h-9' : 'w-10 h-10'
          } ${isExpanded ? 'text-[#0d949b] dark:text-[#4ad6dc]' : 'hover:scale-105 active:scale-95'}`}
        >
          <Search
            className={`transition-transform duration-300 ${
              size === 'sm' ? 'w-4 h-4' : 'w-[18px] h-[18px]'
            } ${isExpanded ? 'scale-95' : 'scale-100'}`}
          />
          {!isExpanded && hasValue && (
            <span
              aria-hidden="true"
              className="absolute top-1.5 end-1.5 w-2 h-2 rounded-full bg-[#23bcc3] shadow-[0_0_0_2px_rgba(255,255,255,0.9)] dark:shadow-[0_0_0_2px_rgba(15,23,42,0.9)]"
            />
          )}
        </button>

        {/* Smoothly revealed input inside the same transforming glass capsule */}
        <input
          ref={inputRef}
          id={resolvedId}
          type="search"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleInputKeyDown}
          onFocus={onFocus}
          placeholder={resolvedPlaceholder}
          aria-label={ariaLabel || resolvedPlaceholder}
          tabIndex={isExpanded ? 0 : -1}
          autoComplete="off"
          enterKeyHint="search"
          className={`wingi-liquid-search-input flex-1 min-w-0 bg-transparent border-0 outline-none text-[13.5px] sm:text-sm font-medium text-slate-900 dark:text-white placeholder:text-slate-500/85 dark:placeholder:text-slate-400/85 ${
            isExpanded
              ? 'opacity-100 pointer-events-auto pe-1'
              : 'opacity-0 pointer-events-none w-0 p-0'
          }`}
        />

        {/* Animated Clear (X) button inside the expanded capsule */}
        {isExpanded && hasValue && (
          <button
            type="button"
            onClick={handleClear}
            aria-label={isAr ? 'مسح البحث' : 'Clear search'}
            title={isAr ? 'مسح البحث' : 'Clear search'}
            className="me-1.5 w-6 h-6 rounded-full flex items-center justify-center shrink-0 bg-slate-900/10 hover:bg-slate-900/20 dark:bg-white/14 dark:hover:bg-white/24 text-slate-700 dark:text-slate-100 transition-all duration-150 cursor-pointer active:scale-90 wingi-liquid-clear-pop"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
