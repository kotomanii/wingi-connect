import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface OriginAwareMenuItem {
  id: string;
  label: string;
  description?: string;
  icon?: React.ComponentType<{ className?: string }>;
  iconColorClass?: string;
  badge?: string | number;
  badgeTone?: 'default' | 'amber' | 'emerald' | 'rose' | 'indigo' | 'cyan';
  accent?: 'default' | 'amber' | 'emerald';
  disabled?: boolean;
  /** Optional subtle section header used to group related sub-tabs */
  group?: string;
}

export interface OriginAwareMenuProps {
  items: OriginAwareMenuItem[];
  activeId: string;
  onSelect: (id: string) => void;
  language?: 'en' | 'ar';
  menuTitle?: string;
  triggerLabel?: string;
  triggerIcon?: React.ComponentType<{ className?: string }>;
  triggerBadge?: string | number;
  triggerClassName?: string;
  menuWidth?: number;
  align?: 'start' | 'end' | 'center';
  placement?: 'auto' | 'bottom' | 'top';
  className?: string;
  ariaLabel?: string;
  /** Optional controlled mode for attaching to custom trigger buttons (e.g. dock tabs) */
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  externalAnchorRef?: React.RefObject<HTMLElement | null>;
  hideDefaultTrigger?: boolean;
  onTriggerClick?: () => void;
  /** Visual variant for the default trigger pill */
  triggerVariant?: 'glass' | 'workspace';
}

interface MenuGeometry {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  originX: number;
  originY: number;
}

const VIEWPORT_MARGIN = 12;
const MENU_GAP = 10;
const CLOSE_ANIMATION_MS = 220;

const BADGE_TONE_CLASSES: Record<NonNullable<OriginAwareMenuItem['badgeTone']>, string> = {
  default: 'bg-slate-900/8 dark:bg-white/12 text-slate-700 dark:text-slate-200',
  amber: 'bg-amber-500/18 text-amber-800 dark:text-amber-300',
  emerald: 'bg-emerald-500/18 text-emerald-800 dark:text-emerald-300',
  rose: 'bg-rose-500 text-white',
  indigo: 'bg-indigo-500/18 text-indigo-800 dark:text-indigo-300',
  cyan: 'bg-[#23bcc3]/18 text-[#0c7f85] dark:text-[#66e1e7]',
};

export default function OriginAwareMenu({
  items,
  activeId,
  onSelect,
  language,
  menuTitle,
  triggerLabel,
  triggerIcon,
  triggerBadge,
  triggerClassName = '',
  menuWidth = 280,
  align = 'start',
  placement = 'auto',
  className = '',
  ariaLabel,
  isOpen: controlledIsOpen,
  onOpenChange,
  externalAnchorRef,
  hideDefaultTrigger = false,
  onTriggerClick,
  triggerVariant = 'workspace',
}: OriginAwareMenuProps) {
  const isControlled = typeof controlledIsOpen === 'boolean';
  const resolvedLang =
    language ||
    (typeof document !== 'undefined' && document.documentElement.dir === 'rtl'
      ? 'ar'
      : 'en');
  const isAr = resolvedLang === 'ar';

  const [internalOpen, setInternalOpen] = useState(false);
  const open = isControlled ? (controlledIsOpen as boolean) : internalOpen;

  const [isRendered, setIsRendered] = useState(false);
  const [phase, setPhase] = useState<'entering' | 'open' | 'closing'>('closing');
  const [geometry, setGeometry] = useState<MenuGeometry | null>(null);

  const localTriggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);

  const getAnchorElement = useCallback((): HTMLElement | null => {
    return externalAnchorRef?.current || localTriggerRef.current;
  }, [externalAnchorRef]);

  const setOpenState = useCallback(
    (next: boolean) => {
      if (!isControlled) {
        setInternalOpen(next);
      }
      onOpenChange?.(next);
    },
    [isControlled, onOpenChange]
  );

  const computeGeometry = useCallback((): MenuGeometry | null => {
    const anchor = getAnchorElement();
    if (!anchor || typeof window === 'undefined') return null;

    const rect = anchor.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const width = Math.min(menuWidth, Math.max(220, vw - VIEWPORT_MARGIN * 2));
    const triggerCenterX = rect.left + rect.width / 2;
    const triggerCenterY = rect.top + rect.height / 2;

    // Horizontal alignment mirrored cleanly for RTL
    const effectiveAlign =
      align === 'center'
        ? 'center'
        : isAr
          ? align === 'start'
            ? 'end'
            : 'start'
          : align;

    let left: number;
    if (effectiveAlign === 'end') {
      left = rect.right - width;
    } else if (effectiveAlign === 'center') {
      left = triggerCenterX - width / 2;
    } else {
      left = rect.left;
    }

    // Clamp horizontally inside viewport
    left = Math.max(VIEWPORT_MARGIN, Math.min(left, vw - width - VIEWPORT_MARGIN));

    // Estimate desired menu height for intelligent above/below placement
    const measuredHeight = menuRef.current?.scrollHeight || 0;
    const estimatedHeight =
      measuredHeight > 0
        ? Math.min(measuredHeight, Math.max(220, vh * 0.65))
        : Math.min(items.length * 52 + (menuTitle ? 54 : 20), Math.max(240, vh * 0.65));

    const spaceBelow = vh - rect.bottom - VIEWPORT_MARGIN - MENU_GAP;
    const spaceAbove = rect.top - VIEWPORT_MARGIN - MENU_GAP;

    let openAbove = false;
    if (placement === 'top') {
      openAbove = true;
    } else if (placement === 'bottom') {
      openAbove = false;
    } else {
      if (spaceBelow < estimatedHeight && spaceAbove > spaceBelow) {
        openAbove = true;
      }
    }

    let top: number;
    let maxHeight: number;

    if (openAbove) {
      maxHeight = Math.max(160, Math.min(spaceAbove, vh - VIEWPORT_MARGIN * 2));
      const actualH = Math.min(estimatedHeight, maxHeight);
      top = Math.max(VIEWPORT_MARGIN, rect.top - MENU_GAP - actualH);
    } else {
      maxHeight = Math.max(160, Math.min(spaceBelow, vh - VIEWPORT_MARGIN * 2));
      top = Math.min(rect.bottom + MENU_GAP, vh - VIEWPORT_MARGIN - Math.min(estimatedHeight, maxHeight));
      top = Math.max(VIEWPORT_MARGIN, top);
    }

    // Transform origin points directly to the triggering control center
    const originX = Math.max(16, Math.min(width - 16, triggerCenterX - left));
    const originY = openAbove
      ? Math.max(0, Math.min(Math.min(estimatedHeight, maxHeight), triggerCenterY - top))
      : Math.max(-16, Math.min(28, triggerCenterY - top));

    return { top, left, width, maxHeight, originX, originY };
  }, [align, getAnchorElement, isAr, items.length, menuTitle, menuWidth, placement]);

  // Orchestrate smooth spring-open and collapse-to-origin close
  useEffect(() => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }

    if (open) {
      const nextGeo = computeGeometry();
      if (nextGeo) setGeometry(nextGeo);
      setIsRendered(true);
      setPhase('entering');
      const raf1 = requestAnimationFrame(() => {
        const refined = computeGeometry();
        if (refined) setGeometry(refined);
        setPhase('open');
      });
      return () => cancelAnimationFrame(raf1);
    }

    if (isRendered) {
      const refreshed = computeGeometry();
      if (refreshed) setGeometry(refreshed);
      setPhase('closing');
      closeTimerRef.current = window.setTimeout(() => {
        setIsRendered(false);
      }, CLOSE_ANIMATION_MS);
    }

    return () => {
      if (closeTimerRef.current) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, [open]);

  // Keep menu anchored cleanly while scrolling or resizing
  useLayoutEffect(() => {
    if (!isRendered || !open) return;

    const reposition = () => {
      const nextGeo = computeGeometry();
      if (nextGeo) setGeometry(nextGeo);
    };

    reposition();
    window.addEventListener('resize', reposition, { passive: true });
    window.addEventListener('scroll', reposition, { passive: true, capture: true });
    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, { capture: true } as AddEventListenerOptions);
    };
  }, [isRendered, open, computeGeometry, items.length]);

  // Outside click / Escape dismissal
  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      const anchor = getAnchorElement();
      if (menuRef.current && target && menuRef.current.contains(target)) return;
      if (anchor && target && anchor.contains(target)) return;
      setOpenState(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpenState(false);
        const anchor = getAnchorElement();
        if (anchor && 'focus' in anchor) {
          (anchor as HTMLElement).focus();
        }
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, getAnchorElement, setOpenState]);

  const activeItem = items.find((i) => i.id === activeId) || items[0];
  const ResolvedTriggerIcon = triggerIcon || activeItem?.icon;
  const resolvedTriggerLabel = triggerLabel || activeItem?.label || '';
  const resolvedTriggerBadge =
    triggerBadge !== undefined ? triggerBadge : activeItem?.badge;

  const handleSelectItem = (item: OriginAwareMenuItem) => {
    if (item.disabled) return;
    onSelect(item.id);
    setOpenState(false);
  };

  const portalContent =
    isRendered && geometry && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={menuRef}
            role="menu"
            dir={isAr ? 'rtl' : 'ltr'}
            aria-label={ariaLabel || menuTitle || resolvedTriggerLabel}
            style={{
              position: 'fixed',
              top: `${geometry.top}px`,
              left: `${geometry.left}px`,
              width: `${geometry.width}px`,
              maxHeight: `${geometry.maxHeight}px`,
              transformOrigin: `${geometry.originX}px ${geometry.originY}px`,
            }}
            className={`wingi-origin-menu z-[260] overflow-y-auto custom-scrollbar overscroll-contain rounded-[22px] p-1.5 ${
              phase === 'open'
                ? 'wingi-origin-menu-open'
                : phase === 'closing'
                  ? 'wingi-origin-menu-closing'
                  : 'wingi-origin-menu-entering'
            }`}
          >
            {menuTitle && (
              <div className="px-3 pt-2 pb-1.5 mb-1 border-b border-slate-900/8 dark:border-white/10 flex items-center justify-between gap-2 sticky top-0 z-10 wingi-origin-menu-header">
                <span className="text-[11px] font-semibold tracking-wide text-slate-500 dark:text-slate-400 truncate">
                  {menuTitle}
                </span>
                <span className="text-[10px] font-mono tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                  {items.length}
                </span>
              </div>
            )}

            <div className="flex flex-col gap-0.5">
              {items.map((item, idx) => {
                const Icon = item.icon;
                const isActive = item.id === activeId;
                const badgeTone = item.badgeTone || (item.accent === 'amber' ? 'amber' : 'default');
                const prevGroup = idx > 0 ? items[idx - 1].group : undefined;
                const showGroupHeader = Boolean(item.group && item.group !== prevGroup);

                return (
                  <React.Fragment key={item.id}>
                    {showGroupHeader && (
                      <div
                        className={`px-3 text-[10px] font-bold tracking-wider uppercase text-slate-400 dark:text-slate-500 ${
                          idx === 0
                            ? 'pt-1 pb-1'
                            : 'pt-2.5 pb-1 mt-1 border-t border-slate-900/7 dark:border-white/8'
                        }`}
                      >
                        {item.group}
                      </div>
                    )}
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={isActive}
                      disabled={item.disabled}
                      onClick={() => handleSelectItem(item)}
                    style={{
                      transitionDelay:
                        phase === 'open' ? `${Math.min(idx * 16, 110)}ms` : '0ms',
                    }}
                    className={`wingi-origin-menu-item group relative w-full min-h-[44px] px-3 py-2 rounded-[15px] flex items-center justify-between gap-2.5 text-start cursor-pointer transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#23bcc3]/60 active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed ${
                      isActive
                        ? item.accent === 'amber'
                          ? 'bg-amber-500/18 text-amber-900 dark:text-amber-200 ring-1 ring-amber-500/35'
                          : 'bg-[#23bcc3]/16 dark:bg-[#23bcc3]/22 text-slate-950 dark:text-white ring-1 ring-[#23bcc3]/35'
                        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-900/6 dark:hover:bg-white/10'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0 flex-1">
                      {Icon && (
                        <span
                          className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105 ${
                            isActive
                              ? item.accent === 'amber'
                                ? 'bg-amber-500 text-slate-950 shadow-xs'
                                : 'bg-[#23bcc3] text-white shadow-[0_6px_14px_-6px_rgba(35,188,195,0.8)]'
                              : 'bg-white/65 dark:bg-white/10 border border-white/70 dark:border-white/10'
                          }`}
                        >
                          <Icon
                            className={`w-4 h-4 ${
                              isActive
                                ? item.accent === 'amber'
                                  ? 'text-slate-950'
                                  : 'text-white'
                                : item.iconColorClass || 'text-slate-600 dark:text-slate-300'
                            }`}
                          />
                        </span>
                      )}

                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-semibold leading-tight truncate">
                          {item.label}
                        </span>
                        {item.description && (
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5 leading-tight">
                            {item.description}
                          </span>
                        )}
                      </span>
                    </span>

                    <span className="flex items-center gap-1.5 shrink-0">
                      {item.badge !== undefined && item.badge !== '' && (
                        <span
                          className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold tabular-nums leading-none ${
                            isActive
                              ? 'bg-[#23bcc3]/20 text-[#0c7f85] dark:text-[#7ee7ec]'
                              : BADGE_TONE_CLASSES[badgeTone]
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                      {isActive && (
                        <Check
                          className={`w-4 h-4 shrink-0 ${
                            item.accent === 'amber'
                              ? 'text-amber-600 dark:text-amber-300'
                              : 'text-[#0ea5b7] dark:text-[#4ad6dc]'
                          }`}
                        />
                      )}
                    </span>
                  </button>
                  </React.Fragment>
                );
              })}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div className={`relative inline-flex items-center max-w-full ${className}`}>
      {!hideDefaultTrigger && (
        <button
          ref={localTriggerRef}
          type="button"
          onClick={() => {
            if (onTriggerClick) onTriggerClick();
            setOpenState(!open);
          }}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={ariaLabel || resolvedTriggerLabel}
          className={`group inline-flex items-center justify-between gap-2.5 min-h-[42px] max-w-full px-3.5 py-2 rounded-2xl transition-all duration-200 cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#23bcc3]/60 ${
            triggerVariant === 'glass'
              ? 'wingi-origin-trigger-glass text-slate-900 dark:text-white'
              : 'wingi-origin-trigger text-slate-900 dark:text-white'
          } ${open ? 'wingi-origin-trigger-active' : ''} ${triggerClassName}`}
        >
          <span className="flex items-center gap-2 min-w-0">
            {ResolvedTriggerIcon && (
              <span className="w-7 h-7 rounded-xl bg-[#23bcc3]/16 dark:bg-[#23bcc3]/22 text-[#0d8d94] dark:text-[#56dce3] flex items-center justify-center shrink-0">
                <ResolvedTriggerIcon className="w-4 h-4" />
              </span>
            )}
            <span className="text-[13px] font-semibold tracking-tight truncate">
              {resolvedTriggerLabel}
            </span>
            {resolvedTriggerBadge !== undefined && resolvedTriggerBadge !== '' && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold tabular-nums bg-slate-900/8 dark:bg-white/12 text-slate-700 dark:text-slate-200 shrink-0 leading-none">
                {resolvedTriggerBadge}
              </span>
            )}
          </span>
          <ChevronDown
            className={`w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 transition-transform duration-250 ${
              open ? 'rotate-180 text-[#0ea5b7] dark:text-[#56dce3]' : ''
            }`}
          />
        </button>
      )}
      {portalContent}
    </div>
  );
}
