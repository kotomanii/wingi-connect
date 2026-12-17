import React, { useState, useEffect, useRef } from 'react';
import { ShieldAlert, Lock, Eye, EyeOff, Trash2, X, AlertCircle, CheckCircle2 } from 'lucide-react';
import { WingiInlineLoader } from './WingiLoader';
import { UserProfile } from '../types';
import { useLanguage } from '../utils/LanguageContext';
import { logPasscodeAction, verifyUserAccountPassword } from '../utils/passcodeAuditLogger';
import { PasswordDeletionRequest, registerPasswordDeletionModalHandler } from '../utils/passwordConfirmService';
import { maskEmailForViewer } from '../utils/userPrivacy';

interface PasswordDeleteConfirmModalProps {
  currentUser?: Partial<UserProfile> | null;
}

export default function PasswordDeleteConfirmModal({ currentUser }: PasswordDeleteConfirmModalProps) {
  const { language } = useLanguage();
  const isAr = language === 'ar';

  const [pending, setPending] = useState<{
    request: PasswordDeletionRequest;
    resolve: (confirmed: boolean) => void;
  } | null>(null);

  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    registerPasswordDeletionModalHandler((request, resolve) => {
      setPasswordInput('');
      setShowPassword(false);
      setError(null);
      setIsVerifying(false);
      setPending({ request, resolve });
    });

    return () => {
      registerPasswordDeletionModalHandler(null);
    };
  }, []);

  useEffect(() => {
    if (pending) {
      setTimeout(() => inputRef.current?.focus(), 80);
    }
  }, [pending]);

  const handleCancel = () => {
    if (isVerifying) return;
    if (pending) {
      pending.resolve(false);
      setPending(null);
    }
  };

  const getActingUser = (): Partial<UserProfile> => {
    let sessionUser: Partial<UserProfile> | null = null;
    try {
      const raw = localStorage.getItem('wingi_current_user');
      if (raw) sessionUser = JSON.parse(raw);
    } catch (_) {}

    const modalUser = (currentUser?.email || currentUser?.password || currentUser?.passcode)
      ? currentUser
      : sessionUser;
    const reqUser = pending?.request.currentUser;

    if (reqUser && (reqUser.email || reqUser.password || reqUser.passcode)) {
      return { ...(modalUser || {}), ...reqUser };
    }
    if (modalUser) {
      return modalUser;
    }
    if (reqUser?.id || reqUser?.name) {
      return reqUser;
    }
    if (currentUser?.id || currentUser?.name) {
      return currentUser;
    }
    return { id: 'unknown', name: 'Authorized Staff', role: 'staff', email: '' };
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pending || isVerifying) return;

    const cleanPass = passwordInput.trim();
    if (!cleanPass) {
      setError(isAr ? 'يرجى كتابة كلمة مرور الحساب أو رمز المرور لتأكيد الحذف النهائي.' : 'Please type your account password or passcode to confirm permanent deletion.');
      return;
    }

    setIsVerifying(true);
    setError(null);

    const actingUser = getActingUser();

    try {
      const verification = await verifyUserAccountPassword(cleanPass, actingUser, { allowPin: true });
      if (!verification.valid) {
        setError(
          isAr
            ? 'كلمة المرور أو رمز المرور غير صحيح! يرجى إدخال كلمة مرور حسابك الشخصي أو رمز المرور لتنفيذ الحذف النهائي.'
            : 'Incorrect password or passcode! Type your account password or passcode to confirm permanent deletion.'
        );
        setIsVerifying(false);
        return;
      }

      const req = pending.request;
      const defaultTitleEn = req.actionTitleEn || `Permanent Delete: ${req.entityLabel || req.entityType}`;
      const defaultTitleAr = req.actionTitleAr || `حذف نهائي: ${req.entityLabel || req.entityType}`;
      // Record immutable audit entry in Actions History BEFORE confirming deletion
      await logPasscodeAction({
        actionType: req.actionType || 'PERMANENT_DELETE',
        actionTitleEn: defaultTitleEn,
        actionTitleAr: defaultTitleAr,
        entityType: req.entityType,
        entityId: req.entityId || 'unknown',
        entityLabel: req.entityLabel,
        invoiceNumber: req.invoiceNumber,
        vendorName: req.vendorName,
        totalAmount: req.totalAmount,
        userId: actingUser.id || actingUser.email || 'unknown',
        userName: actingUser.name || 'Staff Member',
        userRole: actingUser.role || 'staff',
        userEmail: actingUser.email || '',
        verifiedPasscodeMasked: 'Password Verified',
        changeSummary: req.changeSummary,
        beforeSnapshot: req.beforeSnapshot
      });

      const resolver = pending.resolve;
      setPending(null);
      setPasswordInput('');
      setIsVerifying(false);
      resolver(true);
    } catch (err) {
      console.error('Password deletion confirmation error:', err);
      setError(isAr ? 'تعذر التحقق من كلمة المرور. حاول مرة أخرى.' : 'Failed to verify password. Please try again.');
      setIsVerifying(false);
    }
  };

  if (!pending) return null;

  const { request } = pending;
  const actingUser = getActingUser();

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md animate-fade-in no-print"
      dir={isAr ? 'rtl' : 'ltr'}
      onClick={handleCancel}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-slate-900 border-2 border-rose-500/40 rounded-3xl p-6 shadow-2xl space-y-5 text-slate-900 dark:text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/70 border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 shrink-0">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div>
              <span className="text-[10px] font-mono font-black uppercase tracking-widest text-rose-600 dark:text-rose-400 block">
                {isAr ? 'تأكيد أمني للحذف النهائي' : 'PASSWORD REQUIRED · PERMANENT DELETE'}
              </span>
              <h3 className="text-base font-black text-slate-900 dark:text-white leading-snug">
                {isAr
                  ? (request.actionTitleAr || `حذف نهائي: ${request.entityLabel || request.entityType}`)
                  : (request.actionTitleEn || `Permanent Delete: ${request.entityLabel || request.entityType}`)}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            disabled={isVerifying}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Warning & Target Details */}
        <div className="space-y-2.5">
          {(request.actionSubtitleEn || request.actionSubtitleAr) && (
            <p className="text-xs text-slate-600 dark:text-slate-300 font-medium leading-relaxed">
              {isAr ? (request.actionSubtitleAr || request.actionSubtitleEn) : request.actionSubtitleEn}
            </p>
          )}

          {(request.targetDetailsEn || request.targetDetailsAr) && (
            <div className="p-3 rounded-2xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-xs font-bold text-rose-900 dark:text-rose-200 break-words">
              {isAr ? (request.targetDetailsAr || request.targetDetailsEn) : request.targetDetailsEn}
            </div>
          )}

          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px]">
            <span className="text-slate-500 font-semibold">
              {isAr ? 'سيتم تسجيل الإجراء باسم:' : 'Audited Actor:'}
            </span>
            <span className="font-black text-slate-800 dark:text-slate-200">
              {actingUser.name} ({String(actingUser.role || 'staff').toUpperCase()}) · {maskEmailForViewer(actingUser.email, actingUser.role, actingUser as UserProfile, isAr)}
            </span>
          </div>
        </div>

        {/* Password Input Form */}
        <form onSubmit={handleConfirm} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-[11px] font-black uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-rose-600" />
              <span>{isAr ? 'اكتب كلمة مرور حسابك أو رمز المرور للتأكيد:' : 'Type Your Account Password or Passcode to Confirm:'}</span>
            </label>
            <div className="relative">
              <input
                ref={inputRef}
                type={showPassword ? 'text' : 'password'}
                value={passwordInput}
                onChange={(e) => {
                  setPasswordInput(e.target.value);
                  setError(null);
                }}
                placeholder={isAr ? 'أدخل كلمة المرور أو رمز المرور...' : 'Enter your password or passcode...'}
                autoComplete="current-password"
                className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border-2 border-slate-200 dark:border-slate-700 focus:border-rose-500 rounded-2xl text-sm font-mono outline-none text-slate-900 dark:text-white pr-11"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-3 rtl:right-auto rtl:left-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                tabIndex={-1}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            {error && (
              <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-300 text-xs font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
          </div>

          <p className="text-[10px] text-slate-400 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span>
              {isAr
                ? 'سيتم توثيق عملية الحذف النهائية وحفظ لقطة السجل تلقائياً في سجل الإجراءات (Actions History).'
                : 'This permanent deletion and a full record snapshot will be logged to Actions History.'}
            </span>
          </p>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={handleCancel}
              disabled={isVerifying}
              className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 transition cursor-pointer"
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={isVerifying || !passwordInput.trim()}
              className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer shadow-md flex items-center gap-2"
            >
              {isVerifying ? (
                <>
                  <WingiInlineLoader className="w-5 h-5" />
                  <span>{isAr ? 'جارٍ التحقق...' : 'Verifying...'}</span>
                </>
              ) : (
                <>
                  <Trash2 className="w-4 h-4" />
                  <span>{isAr ? 'تأكيد الحذف النهائي' : 'Confirm Permanent Delete'}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
