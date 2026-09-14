import React from 'react';

interface RequireAuthProps {
  tab: string;
  currentUserRole: string;
  isTabAllowed: (tab: string) => boolean;
  children: React.ReactNode;
}

/**
 * Centralized higher-order component / middleware guard that explicitly verifies
 * the user's role and tab permissions before mounting sensitive components.
 * Prevents unauthorized access for sales, technicians, or restricted roles.
 */
export default function RequireAuth({
  tab,
  currentUserRole,
  isTabAllowed,
  children
}: RequireAuthProps) {
  const allowed = isTabAllowed(tab);

  if (!allowed) {
    return (
      <div className="p-12 text-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-sm space-y-4 my-8">
        <div className="w-16 h-16 rounded-2xl bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto font-bold text-xl shadow-inner">
          🔒
        </div>
        <div className="space-y-1 max-w-md mx-auto">
          <h3 className="text-base font-black uppercase tracking-wider text-slate-900 dark:text-white">
            Access Restricted by Enterprise Security Middleware
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
            Your current role (<span className="font-mono font-bold text-rose-600 uppercase">{currentUserRole || 'Guest'}</span>) is strictly unauthorized to mount or view the <span className="font-mono font-bold uppercase">{tab}</span> module.
          </p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
