import React, { useId, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { WingiInlineLoader } from './WingiLoader';

export interface AuthFloatingFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: 'text' | 'email' | 'password' | 'tel';
  icon?: React.ReactNode;
  required?: boolean;
  maxLength?: number;
  autoComplete?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  showPasswordToggle?: boolean;
  passwordToggleLabel?: { show: string; hide: string };
  dark?: boolean;
  isRtl?: boolean;
  error?: boolean;
  disabled?: boolean;
  name?: string;
  helperText?: string;
  mono?: boolean;
  autoFocus?: boolean;
}

/**
 * Flutter-inspired floating label input with compositor-only transitions,
 * animated #23bcc3 focus border, RTL-safe logical spacing, and optional password toggle.
 */
export function AuthFloatingField({
  label,
  value,
  onChange,
  type = 'text',
  icon,
  required = false,
  maxLength,
  autoComplete,
  inputMode,
  showPasswordToggle = false,
  passwordToggleLabel = { show: 'Show password', hide: 'Hide password' },
  dark = false,
  isRtl = false,
  error = false,
  disabled = false,
  name,
  helperText,
  mono = false,
  autoFocus = false,
}: AuthFloatingFieldProps) {
  const inputId = useId();
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);

  const isFloating = focused || value.length > 0;
  const resolvedType = type === 'password' && showPasswordToggle && revealed ? 'text' : type;

  const containerSurface = dark
    ? error
      ? 'bg-[#1a2024] border-rose-500/60 shadow-[0_0_0_1px_rgba(244,63,94,0.18)]'
      : focused
        ? 'bg-[#141c21] border-[#23bcc3]/70 shadow-[0_0_0_3px_rgba(35,188,195,0.14)]'
        : 'bg-[#151c20] border-[#28333a] hover:border-[#37464f]'
    : error
      ? 'bg-rose-50/40 border-rose-400 shadow-[0_0_0_1px_rgba(244,63,94,0.15)]'
      : focused
        ? 'bg-white border-[#23bcc3] shadow-[0_6px_22px_-12px_rgba(35,188,195,0.45),0_0_0_3px_rgba(35,188,195,0.13)]'
        : 'bg-[#f6f8f9] border-[#dde3e7] hover:bg-white hover:border-[#c2cdd3]';

  const labelColor = error
    ? dark
      ? 'text-rose-300'
      : 'text-rose-600'
    : focused
      ? dark
        ? 'text-[#39d0d6]'
        : 'text-[#0e7c82]'
      : dark
        ? 'text-slate-400'
        : 'text-slate-500';

  const iconColor = error
    ? 'text-rose-500'
    : focused
      ? 'text-[#23bcc3]'
      : dark
        ? 'text-slate-500'
        : 'text-slate-400';

  return (
    <div className="space-y-1">
      <div
        className={`relative rounded-2xl border overflow-hidden transition-[background-color,border-color,box-shadow] duration-200 ease-out ${containerSurface} ${
          disabled ? 'opacity-60 pointer-events-none' : ''
        }`}
      >
        {/* Leading Icon */}
        {icon && (
          <span
            className={`pointer-events-none absolute top-1/2 -translate-y-1/2 start-3.5 flex items-center justify-center transition-colors duration-200 ${iconColor}`}
            aria-hidden="true"
          >
            {icon}
          </span>
        )}

        {/* Input */}
        <input
          id={inputId}
          name={name}
          type={resolvedType}
          required={required}
          maxLength={maxLength}
          autoComplete={autoComplete}
          inputMode={inputMode}
          value={value}
          disabled={disabled}
          autoFocus={autoFocus}
          placeholder=" "
          dir={type === 'email' || (type === 'password' && !revealed) ? 'ltr' : isRtl ? 'rtl' : 'ltr'}
          aria-invalid={error || undefined}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => onChange(e.target.value)}
          className={`peer w-full min-h-[54px] pt-5 pb-2 bg-transparent outline-none text-[14px] font-medium transition-colors ${
            icon ? 'ps-11' : 'ps-4'
          } ${showPasswordToggle && type === 'password' ? 'pe-12' : 'pe-4'} ${
            mono ? 'font-mono tracking-wider' : ''
          } ${
            dark ? 'text-white' : 'text-[#11181c]'
          } ${isRtl && type !== 'email' ? 'text-right' : 'text-left'}`}
        />

        {/* Smooth Floating Label */}
        <label
          htmlFor={inputId}
          className={`pointer-events-none absolute top-1/2 transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] origin-top-left rtl:origin-top-right truncate max-w-[calc(100%-4.5rem)] ${
            icon ? 'start-11' : 'start-4'
          } ${
            isFloating
              ? `text-[11px] font-semibold -translate-y-[1.22rem] tracking-[0.01em] ${labelColor}`
              : `text-[13.5px] font-normal -translate-y-1/2 ${
                  dark ? 'text-slate-400' : 'text-slate-500'
                }`
          }`}
        >
          {label}
        </label>

        {/* Show / Hide Password Toggle */}
        {showPasswordToggle && type === 'password' && (
          <button
            type="button"
            tabIndex={0}
            aria-label={revealed ? passwordToggleLabel.hide : passwordToggleLabel.show}
            onClick={() => setRevealed((prev) => !prev)}
            className={`absolute top-1/2 -translate-y-1/2 end-2 w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
              dark
                ? 'text-slate-400 hover:text-[#39d0d6] hover:bg-white/5'
                : 'text-slate-400 hover:text-[#0e7c82] hover:bg-slate-100'
            }`}
          >
            {revealed ? <EyeOff className="w-[18px] h-[18px]" /> : <Eye className="w-[18px] h-[18px]" />}
          </button>
        )}

        {/* Animated Bottom Focus Border (compositor scaleX) */}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute bottom-0 inset-x-0 h-[2px] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] origin-center ${
            error ? 'bg-rose-500 scale-x-100' : focused ? 'bg-[#23bcc3] scale-x-100' : 'bg-[#23bcc3] scale-x-0'
          }`}
        />
      </div>

      {helperText && (
        <p className={`px-1 text-[11.5px] leading-snug ${dark ? 'text-slate-400' : 'text-slate-500'}`}>
          {helperText}
        </p>
      )}
    </div>
  );
}

export interface AuthPrimaryButtonProps {
  children: React.ReactNode;
  type?: 'button' | 'submit';
  loading?: boolean;
  success?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  className?: string;
}

/**
 * High-contrast #23bcc3 brand primary button with subtle hover sheen,
 * tactile press feedback, inline Wingi loader, and checkmark draw confirmation.
 */
export function AuthPrimaryButton({
  children,
  type = 'submit',
  loading = false,
  success = false,
  disabled = false,
  onClick,
  className = '',
}: AuthPrimaryButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      onClick={onClick}
      className={`group relative w-full min-h-[52px] px-5 py-3 rounded-2xl overflow-hidden font-semibold text-[14.5px] tracking-[0.01em] text-white flex items-center justify-center gap-2.5 cursor-pointer select-none transition-[transform,box-shadow,opacity,background-color] duration-200 ease-out active:scale-[0.985] hover:-translate-y-[1px] disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:translate-y-0 disabled:active:scale-100 ${
        success
          ? 'bg-gradient-to-r from-[#0e8e94] to-[#129da3] shadow-[0_12px_28px_-12px_rgba(35,188,195,0.65)]'
          : 'bg-gradient-to-r from-[#138d93] via-[#179ea4] to-[#0f7e84] hover:from-[#169ca2] hover:via-[#1bb0b7] hover:to-[#118b92] shadow-[0_12px_28px_-12px_rgba(19,141,147,0.68)] hover:shadow-[0_16px_32px_-12px_rgba(35,188,195,0.72)]'
      } ${className}`}
    >
      {/* Subtle hover sheen sweep (compositor transform only) */}
      {!loading && !disabled && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -translate-x-full group-hover:translate-x-full transition-transform duration-700 ease-out bg-gradient-to-r from-transparent via-white/20 to-transparent"
        />
      )}

      <span className="relative z-10 inline-flex items-center justify-center gap-2.5">
        {loading ? (
          <>
            <WingiInlineLoader className="w-5 h-5" />
            <span>{children}</span>
          </>
        ) : success ? (
          <>
            <svg className="w-5 h-5 wingi-check-pop" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" className="wingi-check-circle opacity-40" />
              <path d="M8 12.5l2.7 2.7L16.5 9" className="wingi-check-path" />
            </svg>
            <span>{children}</span>
          </>
        ) : (
          children
        )}
      </span>
    </button>
  );
}
