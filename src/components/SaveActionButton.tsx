import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getLastSaveFailureAt } from '../utils/appToast';

export interface AnimatedCheckmarkProps {
  className?: string;
  size?: number;
  strokeWidth?: number;
  withCircle?: boolean;
  strokeColor?: string;
  circleColor?: string;
}

/**
 * Crisp animated SVG checkmark that draws its ring and check stroke smoothly.
 */
export const AnimatedCheckmark: React.FC<AnimatedCheckmarkProps> = ({
  className = '',
  size = 20,
  strokeWidth = 2.6,
  withCircle = true,
  strokeColor = 'currentColor',
  circleColor = 'currentColor',
}) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 wingi-check-pop ${className}`}
    >
      {withCircle && (
        <circle
          cx="12"
          cy="12"
          r="9.5"
          stroke={circleColor}
          strokeWidth={Math.max(1.8, strokeWidth - 0.5)}
          strokeOpacity="0.45"
          strokeLinecap="round"
          className="wingi-check-circle"
        />
      )}
      <path
        d="M7.5 12.5L10.6 15.6L16.8 9"
        stroke={strokeColor}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="wingi-check-path"
      />
    </svg>
  );
};

export interface SaveActionButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> {
  /** External loading/saving state (button morphs to progress bar while true, then checkmark draw when finished) */
  isLoading?: boolean;
  /** Optional explicit failure flag; if true when isLoading ends, resets directly to idle without checkmark */
  hasError?: boolean;
  /** Optional Arabic mode toggle for default labels */
  isAr?: boolean;
  /** Label shown inside the progress bar while action is running */
  savingText?: string;
  /** Label shown alongside the animated checkmark when action finishes */
  savedText?: string;
  /** Optional explicit progress 0..100; when omitted, smoothly animates and snaps to 100% on completion */
  progress?: number;
  /** Duration in ms to display the checkmark draw before morphing back into a button */
  successDurationMs?: number;
  /** Optional async or sync click handler; if async Promise resolves without throwing, plays progress -> checkmark -> idle automatically */
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void | Promise<unknown>;
  /** Optional callback fired after the checkmark draw completes */
  onSuccessComplete?: () => void;
  /** Keeps the button width/flex behavior cleanly aligned during progress & checkmark phases */
  fullWidth?: boolean;
  /** Compact mode for small icon-only buttons (e.g., table delete icons) */
  compact?: boolean;
  children: React.ReactNode;
}

type ButtonPhase = 'idle' | 'saving' | 'success';

function sanitizeButtonClasses(raw: string): string {
  return raw
    .split(/\s+/)
    .filter(Boolean)
    .filter((tok) => !/^(hover:|focus:|focus-visible:|active:|disabled:|cursor-|opacity-)/.test(tok))
    .join(' ');
}

function extractBackgroundClasses(raw: string): string {
  return raw
    .split(/\s+/)
    .filter(Boolean)
    .filter(
      (tok) =>
        /^(?:dark:)?(?:bg-|from-|via-|to-)/.test(tok) &&
        tok !== 'bg-transparent' &&
        tok !== 'bg-none'
    )
    .join(' ');
}

function isLightOrTintedButton(raw: string): boolean {
  const hasExplicitWhiteText = /(?:^|\s)(?:dark:)?text-white(?:\s|$)/.test(raw);
  const hasLightBg =
    /\bbg-(?:white|slate-(?:50|100|200)|gray-(?:50|100|200)|zinc-(?:50|100)|neutral-(?:50|100)|rose-(?:50|100|200)|red-(?:50|100|200)|indigo-(?:50|100|200)|emerald-(?:50|100|200)|green-(?:50|100|200)|amber-(?:50|100|200|300|400|500)|yellow-(?:50|100|200|300|400|500)|cyan-(?:50|100|200)|sky-(?:50|100|200)|orange-(?:50|100|200))\b/.test(
      raw
    );
  const hasDarkText =
    /\btext-(?:slate-(?:600|700|800|900|950)|gray-(?:600|700|800|900)|rose-(?:600|700)|red-(?:600|700)|indigo-(?:600|700)|emerald-(?:600|700|800)|amber-(?:700|800|900)|black)\b/.test(
      raw
    );
  if (hasLightBg && !hasExplicitWhiteText) return true;
  if (hasDarkText && !hasExplicitWhiteText) return true;
  return false;
}

/**
 * Drop-in Action/Save/Delete Button that smoothly transitions:
 * Idle Button -> Live Progress Bar (exact same button color) -> Drawn Checkmark (on success) -> Back to Idle Button.
 */
export const SaveActionButton: React.FC<SaveActionButtonProps> = ({
  isLoading = false,
  hasError = false,
  isAr = false,
  savingText,
  savedText,
  progress,
  successDurationMs = 1050,
  onClick,
  onSuccessComplete,
  disabled,
  className = '',
  type = 'button',
  fullWidth = false,
  compact = false,
  children,
  ...rest
}) => {
  const [internalLoading, setInternalLoading] = useState(false);
  const [phase, setPhase] = useState<ButtonPhase>('idle');
  const [simProgress, setSimProgress] = useState(0);

  const effectiveLoading = isLoading || internalLoading;
  const prevLoadingRef = useRef<boolean>(false);
  const loadingStartedAtRef = useRef<number>(0);
  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const snapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const internalHadErrorRef = useRef<boolean>(false);

  const clearTimers = () => {
    if (successTimerRef.current) {
      clearTimeout(successTimerRef.current);
      successTimerRef.current = null;
    }
    if (snapTimerRef.current) {
      clearTimeout(snapTimerRef.current);
      snapTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearTimers();
  }, []);

  // Track external + internal loading transitions -> progress bar -> checkmark draw -> idle button
  useEffect(() => {
    const wasLoading = prevLoadingRef.current;
    prevLoadingRef.current = effectiveLoading;

    if (effectiveLoading && !wasLoading) {
      clearTimers();
      loadingStartedAtRef.current = Date.now();
      internalHadErrorRef.current = false;
      setPhase('saving');
      setSimProgress(typeof progress === 'number' ? progress : 14);
    } else if (!effectiveLoading && wasLoading) {
      const errorFiredDuringSave =
        hasError ||
        internalHadErrorRef.current ||
        getLastSaveFailureAt() >= loadingStartedAtRef.current - 50;

      if (errorFiredDuringSave) {
        clearTimers();
        setPhase('idle');
        setSimProgress(0);
        return;
      }

      // Snap progress bar to 100%, then draw checkmark, then morph back to idle button
      setSimProgress(100);
      snapTimerRef.current = setTimeout(() => {
        setPhase('success');
        successTimerRef.current = setTimeout(() => {
          setPhase('idle');
          setSimProgress(0);
          onSuccessComplete?.();
        }, successDurationMs);
      }, 140);
    }
  }, [effectiveLoading, hasError, progress, successDurationMs, onSuccessComplete]);

  // Smooth decelerating progress fill while running
  useEffect(() => {
    if (phase !== 'saving') return;
    if (typeof progress === 'number') {
      setSimProgress(Math.max(0, Math.min(100, progress)));
      return;
    }
    const interval = setInterval(() => {
      setSimProgress((prev) => {
        if (prev >= 92) return 92;
        const remaining = 93 - prev;
        return Math.min(92, prev + Math.max(1.4, remaining * 0.16));
      });
    }, 80);
    return () => clearInterval(interval);
  }, [phase, progress]);

  const handleClick = async (e: React.MouseEvent<HTMLButtonElement>) => {
    if (phase !== 'idle' || disabled) {
      if (type === 'submit') return;
      e.preventDefault();
      return;
    }
    if (!onClick) return;
    const maybePromise = onClick(e);
    if (maybePromise && typeof (maybePromise as Promise<unknown>).then === 'function') {
      setInternalLoading(true);
      try {
        const res = await maybePromise;
        if (res === false) {
          internalHadErrorRef.current = true;
        }
      } catch (err) {
        internalHadErrorRef.current = true;
        throw err;
      } finally {
        setInternalLoading(false);
      }
    }
  };

  const displayProgress = Math.round(
    typeof progress === 'number' ? Math.max(0, Math.min(100, progress)) : simProgress
  );

  const defaultSavingLabel = isAr ? 'جاري التنفيذ...' : 'Working...';
  const defaultSavedLabel = isAr ? 'تم' : 'Done';

  const { baseShellClasses, bgTokens, lightSurface, autoCompact } = useMemo(() => {
    const sanitized = sanitizeButtonClasses(className);
    const extractedBg = extractBackgroundClasses(sanitized);
    const light = isLightOrTintedButton(sanitized);
    const hasTightIconPadding =
      /\bp-(?:1|1\.5|2)\b/.test(sanitized) && !/\bpx-(?:3|4|5|6|7|8)\b/.test(sanitized);
    return {
      baseShellClasses: sanitized,
      bgTokens: extractedBg,
      lightSurface: light,
      autoCompact: compact || hasTightIconPadding,
    };
  }, [className, compact]);

  const widthOverride = fullWidth ? 'w-full' : '';
  const fallbackBgClass = bgTokens
    ? ''
    : lightSurface
    ? 'bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700'
    : 'bg-indigo-600 text-white';

  if (phase === 'saving') {
    const minWidthClass = autoCompact ? 'min-w-[60px]' : '';
    const amberDark = /\b(?:bg-amber-|bg-yellow-)/.test(bgTokens);

    return (
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={displayProgress}
        aria-label={savingText || defaultSavingLabel}
        className={`relative overflow-hidden select-none flex items-center justify-center transition-all duration-200 ease-out ${baseShellClasses} ${fallbackBgClass} ${minWidthClass} ${widthOverride}`}
      >
        {/* Subtle recessed track tint matching the exact button color */}
        {!lightSurface && (
          <div className="absolute inset-0 bg-black/28 pointer-events-none" />
        )}

        {/* Live progress fill rendered in the button's exact color */}
        <div
          className={`absolute inset-y-0 start-0 overflow-hidden transition-[width] duration-150 ease-out pointer-events-none ${
            lightSurface
              ? amberDark
                ? 'bg-amber-950/18'
                : 'bg-current opacity-15'
              : bgTokens || 'bg-indigo-600'
          }`}
          style={{ width: `${displayProgress}%` }}
        >
          {!lightSurface && (
            <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/25 to-transparent wingi-progress-sheen" />
          )}
          {lightSurface && (
            <div className="absolute inset-0 bg-gradient-to-r from-transparent via-current/15 to-transparent wingi-progress-sheen" />
          )}
          {/* Crisp leading highlight edge */}
          <div
            className={`absolute inset-y-0 end-0 w-[2px] ${
              lightSurface ? 'bg-current opacity-35' : 'bg-white/55'
            }`}
          />
        </div>

        {/* Centered progress label + percentage in the button's own text color */}
        <div
          className={`relative z-10 flex items-center justify-center gap-1.5 whitespace-nowrap ${
            lightSurface ? '' : 'drop-shadow-[0_1px_1px_rgba(0,0,0,0.35)]'
          }`}
        >
          {!autoCompact && <span>{savingText || defaultSavingLabel}</span>}
          <span className="font-mono text-[11px] font-bold opacity-95 tabular-nums">
            {displayProgress}%
          </span>
        </div>
      </div>
    );
  }

  if (phase === 'success') {
    return (
      <div
        role="status"
        aria-live="polite"
        className={`relative overflow-hidden select-none flex items-center justify-center gap-1.5 transition-all duration-200 ease-out ${baseShellClasses} ${fallbackBgClass} ${widthOverride}`}
      >
        <AnimatedCheckmark
          size={autoCompact ? 16 : 18}
          strokeWidth={2.7}
          strokeColor="currentColor"
          circleColor="currentColor"
        />
        {!autoCompact && (
          <span className="whitespace-nowrap">
            {savedText || defaultSavedLabel}
          </span>
        )}
      </div>
    );
  }

  return (
    <button
      type={type}
      disabled={disabled}
      onClick={handleClick}
      className={`transition-all duration-200 ease-out ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
};

export { SaveActionButton as ActionProgressButton };
export default SaveActionButton;
