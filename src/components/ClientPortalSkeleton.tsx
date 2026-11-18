import React from 'react';
import { Building2, ShieldCheck, FileText, Calendar, FolderArchive, Loader2 } from 'lucide-react';

interface ClientPortalSkeletonProps {
  seniorMode?: boolean;
  language?: 'en' | 'ar';
}

export const ClientPortalSkeleton: React.FC<ClientPortalSkeletonProps> = ({
  seniorMode = false,
  language = 'en',
}) => {
  const isRtl = language === 'ar';

  return (
    <div className="w-full max-w-6xl mx-auto space-y-6 select-none" dir={isRtl ? 'rtl' : 'ltr'}>
      {/* Top Spinning Loading Circle Badge */}
      <div className="flex items-center justify-center gap-3 py-2.5 px-5 bg-indigo-50 dark:bg-indigo-950/70 border border-indigo-200 dark:border-indigo-800 rounded-2xl w-fit mx-auto text-indigo-700 dark:text-indigo-300 text-xs font-extrabold font-mono shadow-xs">
        <div className="relative flex items-center justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-indigo-600 dark:text-indigo-400" />
          <div className="absolute inset-0 rounded-full border-2 border-indigo-400/20 animate-ping" />
        </div>
        <span>{isRtl ? 'جاري تحميل الملف وسجلات الامتثال من قاعدة البيانات...' : 'Loading client profile & municipal compliance records...'}</span>
      </div>

      <div className="space-y-6 animate-pulse">
        {/* Top Banner Loader */}
        <div className="bg-slate-200/60 dark:bg-slate-900/60 border border-slate-300/40 dark:border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-3 w-full sm:w-auto">
            <div className="w-9 h-9 bg-slate-300 dark:bg-slate-800 rounded-xl shrink-0 flex items-center justify-center">
              <Loader2 className="w-4 h-4 animate-spin text-slate-400" />
            </div>
            <div className="space-y-1.5 flex-1">
              <div className="h-3.5 bg-slate-300 dark:bg-slate-800 rounded w-48 sm:w-64" />
              <div className="h-2.5 bg-slate-300 dark:bg-slate-800 rounded w-32" />
            </div>
          </div>
          <div className="h-8 bg-slate-300 dark:bg-slate-800 rounded-xl w-full sm:w-28 shrink-0" />
        </div>

      {/* Profile Header Skeleton Card */}
      <div className={`p-6 rounded-3xl border ${seniorMode ? 'bg-amber-100/30 border-amber-300/50' : 'bg-white dark:bg-slate-900/80 border-slate-200 dark:border-slate-800'} space-y-5 shadow-xs`}>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 bg-indigo-500/20 dark:bg-indigo-500/10 rounded-2xl flex items-center justify-center shrink-0">
              <Building2 className="w-7 h-7 text-indigo-400 dark:text-indigo-500/60" />
            </div>
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <div className="h-6 bg-slate-300 dark:bg-slate-800 rounded-lg w-48" />
                <div className="h-5 bg-emerald-500/20 rounded-full w-20" />
              </div>
              <div className="h-3.5 bg-slate-300 dark:bg-slate-800 rounded w-64" />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="h-9 bg-slate-200 dark:bg-slate-800 rounded-xl w-28" />
            <div className="h-9 bg-slate-200 dark:bg-slate-800 rounded-xl w-32" />
          </div>
        </div>

        {/* Quick SLA Parameters Grid */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-2">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="p-3 bg-slate-100/80 dark:bg-slate-950/60 border border-slate-200/60 dark:border-slate-800 rounded-2xl space-y-2">
              <div className="h-3 bg-slate-300 dark:bg-slate-800 rounded w-20" />
              <div className="h-5 bg-slate-300 dark:bg-slate-700 rounded w-28" />
            </div>
          ))}
        </div>
      </div>

      {/* Navigation Tabs Skeleton */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
        <div className="h-10 bg-indigo-600/30 rounded-2xl w-36 shrink-0" />
        <div className="h-10 bg-slate-200 dark:bg-slate-900 rounded-2xl w-32 shrink-0" />
        <div className="h-10 bg-slate-200 dark:bg-slate-900 rounded-2xl w-28 shrink-0" />
        <div className="h-10 bg-slate-200 dark:bg-slate-900 rounded-2xl w-32 shrink-0" />
      </div>

      {/* Main Tab Content Skeleton Layout */}
      <div className="space-y-6">
        {/* Featured Card: Most Recent Compliance Record */}
        <div className="p-6 bg-gradient-to-br from-indigo-950/20 via-slate-900/40 to-slate-950/60 border border-indigo-500/30 rounded-3xl space-y-4">
          <div className="flex items-center justify-between border-b border-indigo-900/30 pb-4">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-5 h-5 text-indigo-400" />
              <div className="h-4 bg-indigo-500/30 rounded w-44" />
            </div>
            <div className="h-6 bg-emerald-500/20 rounded-full w-24" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-2">
              <div className="h-3 bg-slate-700/50 rounded w-24" />
              <div className="h-5 bg-slate-600/60 rounded w-36" />
            </div>
            <div className="space-y-2">
              <div className="h-3 bg-slate-700/50 rounded w-24" />
              <div className="h-5 bg-slate-600/60 rounded w-32" />
            </div>
            <div className="space-y-2">
              <div className="h-3 bg-slate-700/50 rounded w-24" />
              <div className="h-5 bg-slate-600/60 rounded w-28" />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="flex items-center gap-2">
              <div className="h-8 bg-indigo-600/40 rounded-xl w-36" />
              <div className="h-8 bg-emerald-600/40 rounded-xl w-32" />
            </div>
            <div className="h-8 bg-slate-800 rounded-xl w-28" />
          </div>
        </div>

        {/* Compliance Archive Table Skeleton */}
        <div className="bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FolderArchive className="w-5 h-5 text-slate-400" />
              <div className="h-4 bg-slate-300 dark:bg-slate-800 rounded w-40" />
            </div>
            <div className="h-8 bg-slate-200 dark:bg-slate-800 rounded-xl w-32" />
          </div>

          {/* Grouped Month Accordion Items Skeleton */}
          {[1, 2, 3].map((monthIndex) => (
            <div key={monthIndex} className="border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 bg-slate-200 dark:bg-slate-800 rounded-lg shrink-0" />
                  <div className="space-y-1">
                    <div className="h-4 bg-slate-300 dark:bg-slate-800 rounded w-32" />
                    <div className="h-2.5 bg-slate-200 dark:bg-slate-800 rounded w-24" />
                  </div>
                </div>
                <div className="w-6 h-6 bg-slate-200 dark:bg-slate-800 rounded-full" />
              </div>

              {/* Rows inside month */}
              <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                {[1, 2].map((rowIndex) => (
                  <div key={rowIndex} className="p-3 bg-slate-50 dark:bg-slate-950/50 rounded-xl flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <Calendar className="w-4 h-4 text-slate-400" />
                      <div className="space-y-1">
                        <div className="h-3.5 bg-slate-300 dark:bg-slate-800 rounded w-28" />
                        <div className="h-2.5 bg-slate-200 dark:bg-slate-800 rounded w-20" />
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="h-6 bg-emerald-500/20 rounded w-16" />
                      <div className="h-7 bg-indigo-600/30 rounded-lg w-20" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  </div>
);
};

export default ClientPortalSkeleton;
