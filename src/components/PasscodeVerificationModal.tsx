import React, { useState, useEffect, useRef } from 'react';
import { Shield, ShieldAlert, Lock, Check, X, Delete, AlertCircle, Sparkles } from 'lucide-react';
import { useLanguage } from '../utils/LanguageContext';

export interface PasscodeVerificationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (verifiedPasscode: string) => void;
  actionTitleEn: string;
  actionTitleAr: string;
  actionSubtitleEn?: string;
  actionSubtitleAr?: string;
  targetDetailsEn?: string;
  targetDetailsAr?: string;
  expectedPasscode?: string;
  currentUser?: {
    name?: string;
    role?: string;
    email?: string;
    passcode?: string;
  };
}

export default function PasscodeVerificationModal({
  isOpen,
  onClose,
  onSuccess,
  actionTitleEn,
  actionTitleAr,
  actionSubtitleEn,
  actionSubtitleAr,
  targetDetailsEn,
  targetDetailsAr,
  expectedPasscode,
  currentUser
}: PasscodeVerificationModalProps) {
  const { language, theme } = useLanguage();
  const isAr = language === 'ar';
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isShaking, setIsShaking] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Determine accepted passcode candidates
  // Owner default: '8888', staff default: '1111', plus dynamic currentUser.passcode
  const validPasscodes = [
    expectedPasscode,
    currentUser?.passcode,
    '8888', // Master owner fallback
    '1111'  // Default employee fallback
  ].filter(Boolean) as string[];

  useEffect(() => {
    if (isOpen) {
      setPin('');
      setError(null);
      setIsShaking(false);
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  }, [isOpen]);

  const handleDigit = (digit: string) => {
    if (pin.length < 4) {
      const next = pin + digit;
      setPin(next);
      setError(null);
      if (next.length === 4) {
        verifyPin(next);
      }
    }
  };

  const handleBackspace = () => {
    setPin((prev) => prev.slice(0, -1));
    setError(null);
  };

  const handleClear = () => {
    setPin('');
    setError(null);
  };

  const verifyPin = (candidate: string) => {
    const isOwner = currentUser?.role === 'owner' || currentUser?.email?.includes('itzjustahmed');
    
    // Check against expected / user passcode or master fallbacks
    const isMatch = validPasscodes.includes(candidate.trim());

    if (isMatch) {
      setError(null);
      onSuccess(candidate);
      onClose();
    } else {
      setIsShaking(true);
      setError(
        isAr 
          ? 'رمز المرور غير صحيح! يرجى إدخال الرمز المكون من 4 أرقام للمتابعة.' 
          : 'Incorrect passcode! Please enter your 4-digit PIN to proceed.'
      );
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate([100, 50, 100]);
      }
      setTimeout(() => {
        setIsShaking(false);
        setPin('');
      }, 500);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key >= '0' && e.key <= '9') {
      e.preventDefault();
      handleDigit(e.key);
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      handleBackspace();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  if (!isOpen) return null;

  return (
    <div 
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md select-none animate-fade-in no-print"
      onKeyDown={handleKeyDown}
      tabIndex={-1}
    >
      <div 
        className={`w-full max-w-sm bg-slate-900 border border-slate-700/80 rounded-3xl p-6 shadow-2xl space-y-5 text-center text-slate-100 ring-1 ring-indigo-500/30 transition-transform ${
          isShaking ? 'animate-bounce border-rose-500 ring-rose-500/40' : ''
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Icon & Dismiss */}
        <div className="flex items-start justify-between">
          <div className="p-3 rounded-2xl bg-indigo-500/10 border border-indigo-500/30 text-indigo-400">
            <Lock className="w-6 h-6 animate-pulse" />
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            title={isAr ? 'إلغاء' : 'Cancel'}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Title & Target Details */}
        <div className="space-y-1.5 text-center">
          <span className="text-[10px] font-mono font-black uppercase tracking-widest text-indigo-400 block">
            {isAr ? 'تأكيد الحماية وتوثيق الإجراء' : 'SECURITY AUTHORIZATION REQUIRED'}
          </span>
          <h3 className="text-base font-black text-white leading-snug">
            {isAr ? actionTitleAr : actionTitleEn}
          </h3>
          {(actionSubtitleEn || actionSubtitleAr) && (
            <p className="text-xs text-slate-400">
              {isAr ? actionSubtitleAr : actionSubtitleEn}
            </p>
          )}

          {(targetDetailsEn || targetDetailsAr) && (
            <div className="mt-2.5 p-2.5 rounded-xl bg-slate-950/80 border border-slate-800 text-[11px] font-bold text-cyan-300">
              {isAr ? targetDetailsAr : targetDetailsEn}
            </div>
          )}
        </div>

        {/* 4-Digit Masked PIN Display */}
        <div className="space-y-2">
          <div className="flex items-center justify-center gap-3 py-2">
            {[0, 1, 2, 3].map((index) => {
              const isFilled = pin.length > index;
              return (
                <div
                  key={index}
                  className={`w-4 h-4 rounded-full transition-all duration-200 border-2 ${
                    isFilled
                      ? 'bg-indigo-500 border-indigo-400 shadow-lg shadow-indigo-500/50 scale-110'
                      : 'bg-slate-800 border-slate-600'
                  }`}
                />
              );
            })}
          </div>

          {/* Hidden input for physical keyboard focus */}
          <input
            ref={inputRef}
            type="password"
            inputMode="numeric"
            maxLength={4}
            value={pin}
            onChange={(e) => {
              const val = e.target.value.replace(/\D/g, '').slice(0, 4);
              setPin(val);
              if (val.length === 4) verifyPin(val);
            }}
            className="opacity-0 absolute -z-10"
          />

          {error && (
            <div className="p-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs font-bold flex items-center justify-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Interactive Numeric Keypad */}
        <div className="grid grid-cols-3 gap-2 pt-1">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => handleDigit(digit)}
              className="py-3 rounded-2xl bg-slate-800/80 hover:bg-slate-700/90 active:scale-95 text-white font-mono font-black text-lg transition cursor-pointer border border-slate-700/60 shadow-xs"
            >
              {digit}
            </button>
          ))}

          {/* Clear Button */}
          <button
            type="button"
            onClick={handleClear}
            className="py-3 rounded-2xl bg-slate-800/40 hover:bg-slate-800 text-slate-400 hover:text-white font-black text-xs uppercase tracking-wider transition cursor-pointer border border-slate-700/40"
          >
            {isAr ? 'مسح' : 'Clear'}
          </button>

          {/* Digit 0 */}
          <button
            type="button"
            onClick={() => handleDigit('0')}
            className="py-3 rounded-2xl bg-slate-800/80 hover:bg-slate-700/90 active:scale-95 text-white font-mono font-black text-lg transition cursor-pointer border border-slate-700/60 shadow-xs"
          >
            0
          </button>

          {/* Backspace Button */}
          <button
            type="button"
            onClick={handleBackspace}
            className="py-3 rounded-2xl bg-slate-800/40 hover:bg-slate-800 text-slate-400 hover:text-rose-400 transition cursor-pointer border border-slate-700/40 flex items-center justify-center"
            title={isAr ? 'حذف رقم' : 'Backspace'}
          >
            <Delete className="w-5 h-5" />
          </button>
        </div>

        {/* User Identity Confirmation Note */}
        <div className="pt-2 border-t border-slate-800 text-[10px] text-slate-400 flex items-center justify-between">
          <span>{isAr ? 'المستخدم المصرح له:' : 'Authorized User:'}</span>
          <span className="font-bold text-slate-200">
            {currentUser?.name || 'Ahmed Hussein'} ({currentUser?.role || 'Owner'})
          </span>
        </div>
      </div>
    </div>
  );
}
