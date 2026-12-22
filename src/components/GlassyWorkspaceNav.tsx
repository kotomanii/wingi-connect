import React, { useEffect, useMemo, useState } from 'react';
import {
  ClipboardList,
  Route,
  History,
  CreditCard,
  Sparkles,
  MessageSquare,
  Shield,
  User,
  Download,
  Key,
  LayoutGrid,
  ChevronLeft,
  ChevronRight,
  X,
  FileText,
  BarChart3,
  CheckSquare,
} from 'lucide-react';
import {
  ALL_MAPPED_TAB_IDS,
  WorkspaceId,
  isWorkspacePermitted,
} from '../utils/workspaceConfig';
import {
  NAV_PREFS_UPDATED_EVENT,
  MAX_MOBILE_DOCK_TABS,
  loadUserNavPreferences,
  resolveNormalizedNavLists,
  type UserNavPreferences,
} from '../utils/navPrefs';
import { TabAccessGrant } from '../types';

interface GlassyWorkspaceNavProps {
  language: 'en' | 'ar';
  activeWorkspace: WorkspaceId;
  activeMainTab: string;
  isTabAllowed: (tabId: string) => boolean;
  onOpenWorkspace: (workspaceId: WorkspaceId) => void;
  onSelectCustomTab: (tabId: string) => void;
  onOpenExportCenter: () => void;
  unreadChatCount: number;
  currentUserActiveGrants: TabAccessGrant[];
  isPrivileged: boolean;
  getActiveTabGrant: (tabId: string) => TabAccessGrant | null | undefined;
  formatGrantRemaining: (grant: TabAccessGrant) => string | null;
  isDrawerOpen: boolean;
  setIsDrawerOpen: (open: boolean) => void;
  hideMobileDock?: boolean;
  onOpenLogBook?: () => void;
  userKey?: string;
}

interface NavWorkspaceMeta {
  id: WorkspaceId;
  labelEn: string;
  labelAr: string;
  shortEn: string;
  shortAr: string;
  group: 'ops' | 'finance' | 'team';
  icon: React.ComponentType<{ className?: string }>;
  iconColorClass: string;
  grantKeys?: string[];
}

const WORKSPACE_ITEMS: NavWorkspaceMeta[] = [
  // 1. Daily Work (most frequently used every morning)
  {
    id: 'monthly_summary',
    labelEn: 'Owner Dashboard',
    labelAr: 'لوحة المالك',
    shortEn: 'Summary',
    shortAr: 'الملخص',
    group: 'ops',
    icon: BarChart3,
    iconColorClass: 'text-[#0e9aa1] dark:text-[#4dd8df]',
  },
  {
    id: 'daily_tasks',
    labelEn: 'Daily Tasks',
    labelAr: 'المهام اليومية',
    shortEn: 'Tasks',
    shortAr: 'المهام',
    group: 'ops',
    icon: CheckSquare,
    iconColorClass: 'text-emerald-600 dark:text-emerald-400',
  },
  {
    id: 'route_schedule_ops',
    labelEn: 'Schedule & Field Ops',
    labelAr: 'الجدول والميدان',
    shortEn: 'Schedule',
    shortAr: 'الجدول',
    group: 'ops',
    icon: Route,
    iconColorClass: 'text-amber-600 dark:text-amber-400',
  },
  {
    id: 'contracts',
    labelEn: 'Clients & Sales',
    labelAr: 'العملاء والمبيعات',
    shortEn: 'Clients',
    shortAr: 'العملاء',
    group: 'ops',
    icon: ClipboardList,
    iconColorClass: 'text-[#0e9aa1] dark:text-[#4dd8df]',
    grantKeys: ['contracts', 'client_cards', 'sales_desk'],
  },
  {
    id: 'archive',
    labelEn: 'Records & Audit',
    labelAr: 'السجلات والتدقيق',
    shortEn: 'Records',
    shortAr: 'السجلات',
    group: 'ops',
    icon: History,
    iconColorClass: 'text-cyan-700 dark:text-cyan-400',
  },

  // 2. Money & Messages (finance + all communication channels together)
  {
    id: 'accounting',
    labelEn: 'Money & Stock',
    labelAr: 'المالية والمخزون',
    shortEn: 'Money',
    shortAr: 'المالية',
    group: 'finance',
    icon: CreditCard,
    iconColorClass: 'text-emerald-600 dark:text-emerald-400',
    grantKeys: ['accounting', 'income_split', 'expenses'],
  },
  {
    id: 'whatsapp',
    labelEn: 'WhatsApp & Templates',
    labelAr: 'واتساب والقوالب',
    shortEn: 'WhatsApp',
    shortAr: 'واتساب',
    group: 'finance',
    icon: Sparkles,
    iconColorClass: 'text-emerald-600 dark:text-emerald-400',
  },
  {
    id: 'messages',
    labelEn: 'Team Chat',
    labelAr: 'محادثة الفريق',
    shortEn: 'Chat',
    shortAr: 'المحادثة',
    group: 'finance',
    icon: MessageSquare,
    iconColorClass: 'text-[#0e9aa1] dark:text-[#4dd8df]',
  },

  // 3. Admin & Account
  {
    id: 'it_desk',
    labelEn: 'Admin & Access',
    labelAr: 'الإدارة والصلاحيات',
    shortEn: 'Admin',
    shortAr: 'الإدارة',
    group: 'team',
    icon: Shield,
    iconColorClass: 'text-slate-700 dark:text-slate-300',
  },
  {
    id: 'profile_settings',
    labelEn: 'Settings',
    labelAr: 'الإعدادات',
    shortEn: 'Settings',
    shortAr: 'الإعدادات',
    group: 'team',
    icon: User,
    iconColorClass: 'text-slate-600 dark:text-slate-400',
  },
];

const SIDEBAR_COLLAPSED_KEY = 'wingi_sidebar_collapsed';

export default function GlassyWorkspaceNav({
  language,
  activeWorkspace,
  activeMainTab,
  isTabAllowed,
  onOpenWorkspace,
  onSelectCustomTab,
  onOpenExportCenter,
  unreadChatCount,
  currentUserActiveGrants,
  isPrivileged,
  getActiveTabGrant,
  formatGrantRemaining,
  isDrawerOpen,
  setIsDrawerOpen,
  hideMobileDock = false,
  onOpenLogBook,
  userKey,
}: GlassyWorkspaceNavProps) {
  const isAr = language === 'ar';

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const [customPrefs, setCustomPrefs] = useState<UserNavPreferences | null>(() =>
    loadUserNavPreferences(userKey)
  );

  useEffect(() => {
    setCustomPrefs(loadUserNavPreferences(userKey));
    const handlePrefsUpdate = () => setCustomPrefs(loadUserNavPreferences(userKey));
    window.addEventListener(NAV_PREFS_UPDATED_EVENT, handlePrefsUpdate);
    return () => window.removeEventListener(NAV_PREFS_UPDATED_EVENT, handlePrefsUpdate);
  }, [userKey]);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  useEffect(() => {
    if (!isDrawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDrawerOpen, setIsDrawerOpen]);

  const permittedItems = useMemo(
    () => WORKSPACE_ITEMS.filter((item) => isWorkspacePermitted(item.id, isTabAllowed)),
    [isTabAllowed]
  );

  const customExtraGrants = useMemo(
    () =>
      currentUserActiveGrants.filter(
        (g) => isTabAllowed(g.tab) && !ALL_MAPPED_TAB_IDS.includes(g.tab)
      ),
    [currentUserActiveGrants, isTabAllowed]
  );

  const canExportReports = isTabAllowed('reports_vat_export');

  const normalizedCustomNav = useMemo(() => {
    if (!customPrefs) return null;
    const { visibleIds, otherIds } = resolveNormalizedNavLists(
      permittedItems.map((i) => i.id),
      customPrefs
    );
    const byId = new Map<WorkspaceId, NavWorkspaceMeta>(
      permittedItems.map((item) => [item.id, item])
    );
    return {
      visibleItems: visibleIds
        .map((id) => byId.get(id))
        .filter((item): item is NavWorkspaceMeta => Boolean(item)),
      otherItems: otherIds
        .map((id) => byId.get(id))
        .filter((item): item is NavWorkspaceMeta => Boolean(item)),
    };
  }, [customPrefs, permittedItems]);

  // Mobile floating bottom bar shows user's chosen visible tabs (up to 4) + "More" drawer trigger
  const mobileDockItems = useMemo(() => {
    if (normalizedCustomNav) {
      return normalizedCustomNav.visibleItems.slice(0, MAX_MOBILE_DOCK_TABS);
    }
    const priorityOrder: WorkspaceId[] = [
      'monthly_summary',
      'daily_tasks',
      'route_schedule_ops',
      'contracts',
      'accounting',
      'archive',
      'messages',
      'whatsapp',
      'it_desk',
      'profile_settings',
    ];
    const ordered = priorityOrder
      .map((id) => permittedItems.find((item) => item.id === id))
      .filter((item): item is NavWorkspaceMeta => Boolean(item));
    return ordered.slice(0, MAX_MOBILE_DOCK_TABS);
  }, [normalizedCustomNav, permittedItems]);

  const dockSlotCount = mobileDockItems.length + 1;
  const activeDockIndex = useMemo(() => {
    if (isDrawerOpen) return mobileDockItems.length;
    const idx = mobileDockItems.findIndex((item) => item.id === activeWorkspace);
    return idx >= 0 ? idx : mobileDockItems.length;
  }, [isDrawerOpen, mobileDockItems, activeWorkspace]);

  const getGrantRemainingForItem = (item: NavWorkspaceMeta): string | null => {
    if (!isPrivileged || !item.grantKeys) return null;
    for (const key of item.grantKeys) {
      const grant = getActiveTabGrant(key);
      if (grant) {
        const rem = formatGrantRemaining(grant);
        if (rem) return rem;
      }
    }
    return null;
  };

  const groups: Array<{ id: 'ops' | 'finance' | 'team'; labelEn: string; labelAr: string }> = [
    { id: 'ops', labelEn: 'Daily Work', labelAr: 'العمل اليومي' },
    { id: 'finance', labelEn: 'Money & Messages', labelAr: 'المالية والرسائل' },
    { id: 'team', labelEn: 'Admin & Account', labelAr: 'الإدارة والحساب' },
  ];

  const renderSidebarLinks = (isMobileDrawer: boolean) => {
    const showLabels = isMobileDrawer || !collapsed;
    let animIndex = 0;

    return (
      <div
        className={`flex-1 space-y-5 px-2 py-2 ${
          showLabels ? 'overflow-y-auto custom-scrollbar' : 'overflow-visible'
        }`}
      >
        {(normalizedCustomNav
          ? ([
              {
                id: 'visible',
                labelEn: 'Main Tabs',
                labelAr: 'التبويبات الرئيسية',
                items: normalizedCustomNav.visibleItems,
                showExportHere: false,
              },
              {
                id: 'other',
                labelEn: 'Other Tabs',
                labelAr: 'تبويبات أخرى',
                items: normalizedCustomNav.otherItems,
                showExportHere: canExportReports,
              },
            ] as Array<{
              id: string;
              labelEn: string;
              labelAr: string;
              items: NavWorkspaceMeta[];
              showExportHere: boolean;
            }>)
          : groups.map((group) => ({
              id: group.id,
              labelEn: group.labelEn,
              labelAr: group.labelAr,
              items: permittedItems.filter((item) => item.group === group.id),
              showExportHere: group.id === 'finance' && canExportReports,
            }))
        ).map((group) => {
          const items = group.items;
          const showExportHere = group.showExportHere;
          if (items.length === 0 && !showExportHere) return null;

          return (
            <div key={group.id} className="space-y-1">
              {showLabels ? (
                <div className="px-3 pb-1 text-[10px] font-semibold tracking-wider text-slate-500 dark:text-slate-400">
                  {isAr ? group.labelAr : group.labelEn}
                </div>
              ) : (
                <div className="mx-3 my-1.5 border-t border-slate-300/40 dark:border-white/10" />
              )}

              {items.map((item) => {
                const Icon = item.icon;
                const isActive = activeWorkspace === item.id;
                const remaining = getGrantRemainingForItem(item);
                const delayMs = isMobileDrawer && isDrawerOpen ? Math.min(animIndex++ * 35, 280) : 0;

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onOpenWorkspace(item.id);
                      if (isMobileDrawer) setIsDrawerOpen(false);
                    }}
                    title={!showLabels ? (isAr ? item.labelAr : item.labelEn) : undefined}
                    className={`group relative w-full min-h-[42px] rounded-xl flex items-center transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#23bcc3]/60 active:scale-[0.98] ${
                      showLabels ? 'gap-3 px-3 py-2.5 justify-between' : 'justify-center p-2.5'
                    } ${
                      isActive
                        ? 'wingi-glass-active-bubble text-white font-semibold'
                        : 'text-slate-700 dark:text-slate-200 hover:bg-white/60 dark:hover:bg-white/8'
                    } ${isMobileDrawer && isDrawerOpen ? 'wingi-nav-item-in' : ''}`}
                    style={delayMs ? { animationDelay: `${delayMs}ms` } : undefined}
                  >
                    <span className={`flex items-center min-w-0 ${showLabels ? 'gap-3' : 'justify-center'}`}>
                      <Icon
                        className={`w-[19px] h-[19px] shrink-0 transition-transform duration-200 group-hover:scale-110 ${
                          isActive ? 'text-white' : item.iconColorClass
                        }`}
                      />
                      {showLabels && (
                        <span className="text-[13px] leading-tight whitespace-nowrap truncate">
                          {isAr ? item.labelAr : item.labelEn}
                        </span>
                      )}
                    </span>

                    {showLabels && item.id === 'messages' && unreadChatCount > 0 && (
                      <span
                        className={`min-w-5 h-5 px-1.5 rounded-full text-[10px] font-mono font-bold flex items-center justify-center shrink-0 tabular-nums ${
                          isActive
                            ? 'bg-white/25 text-white'
                            : 'bg-rose-500 text-white'
                        }`}
                      >
                        {unreadChatCount > 99 ? '99+' : unreadChatCount}
                      </span>
                    )}

                    {!showLabels && item.id === 'messages' && unreadChatCount > 0 && (
                      <span className="absolute top-1.5 right-1.5 min-w-4 h-4 px-1 rounded-full bg-rose-500 text-[9px] font-mono font-bold text-white flex items-center justify-center tabular-nums">
                        {unreadChatCount > 9 ? '9+' : unreadChatCount}
                      </span>
                    )}

                    {showLabels && remaining && (
                      <span
                        className={`text-[10px] font-mono font-semibold shrink-0 tabular-nums ${
                          isActive ? 'text-white/90' : 'text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {remaining}
                      </span>
                    )}

                    {!showLabels && (
                      <span
                        className={`pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute ${
                          isAr ? 'right-full mr-3' : 'left-full ml-3'
                        } top-1/2 -translate-y-1/2 px-2.5 py-1.5 rounded-lg bg-slate-900/92 dark:bg-slate-800/95 text-white text-xs font-medium whitespace-nowrap shadow-lg z-50`}
                      >
                        {isAr ? item.labelAr : item.labelEn}
                      </span>
                    )}
                  </button>
                );
              })}

              {showExportHere && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenExportCenter();
                    if (isMobileDrawer) setIsDrawerOpen(false);
                  }}
                  title={!showLabels ? (isAr ? 'تصدير التقارير' : 'Export Reports') : undefined}
                  className={`group relative w-full min-h-[42px] rounded-xl flex items-center transition-all duration-200 cursor-pointer text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/12 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 active:scale-[0.98] ${
                    showLabels ? 'gap-3 px-3 py-2.5' : 'justify-center p-2.5'
                  }`}
                >
                  <Download className="w-[19px] h-[19px] shrink-0 transition-transform duration-200 group-hover:scale-110" />
                  {showLabels && (
                    <span className="text-[13px] font-medium whitespace-nowrap truncate">
                      {isAr ? 'تصدير التقارير' : 'Export Reports'}
                    </span>
                  )}
                  {!showLabels && (
                    <span
                      className={`pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute ${
                        isAr ? 'right-full mr-3' : 'left-full ml-3'
                      } top-1/2 -translate-y-1/2 px-2.5 py-1.5 rounded-lg bg-slate-900/92 dark:bg-slate-800/95 text-white text-xs font-medium whitespace-nowrap shadow-lg z-50`}
                    >
                      {isAr ? 'تصدير التقارير' : 'Export Reports'}
                    </span>
                  )}
                </button>
              )}
            </div>
          );
        })}

        {customExtraGrants.length > 0 && (
          <div className="space-y-1">
            {showLabels ? (
              <div className="px-3 pb-1 text-[10px] font-semibold tracking-wider text-slate-500 dark:text-slate-400">
                {isAr ? 'صلاحيات إضافية' : 'Extra Access'}
              </div>
            ) : (
              <div className="mx-3 my-1.5 border-t border-slate-300/40 dark:border-white/10" />
            )}
            {customExtraGrants.map((g) => {
              const isActive = activeMainTab === g.tab;
              return (
                <button
                  key={`extra_${g.id || g.tab}`}
                  type="button"
                  onClick={() => {
                    onSelectCustomTab(g.tab);
                    if (isMobileDrawer) setIsDrawerOpen(false);
                  }}
                  title={!showLabels ? g.tabLabel || g.tab : undefined}
                  className={`group relative w-full min-h-[42px] rounded-xl flex items-center transition-all duration-200 cursor-pointer active:scale-[0.98] ${
                    showLabels ? 'gap-3 px-3 py-2.5' : 'justify-center p-2.5'
                  } ${
                    isActive
                      ? 'wingi-glass-active-bubble text-white font-semibold'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-white/60 dark:hover:bg-white/8'
                  }`}
                >
                  <Key className="w-[18px] h-[18px] shrink-0" />
                  {showLabels && (
                    <span className="text-[13px] whitespace-nowrap truncate">
                      {g.tabLabel || g.tab}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {onOpenLogBook && (
          <div className="space-y-1">
            {showLabels ? (
              <div className="px-3 pb-1 text-[10px] font-semibold tracking-wider text-slate-500 dark:text-slate-400">
                {isAr ? 'أخرى' : 'Other'}
              </div>
            ) : (
              <div className="mx-3 my-1.5 border-t border-slate-300/40 dark:border-white/10" />
            )}
            <button
              type="button"
              onClick={() => {
                onOpenLogBook();
                if (isMobileDrawer) setIsDrawerOpen(false);
              }}
              title={!showLabels ? (isAr ? 'سجل البلدية' : 'Log Book') : undefined}
              className={`group relative w-full min-h-[42px] rounded-xl flex items-center transition-all duration-200 cursor-pointer text-slate-700 dark:text-slate-200 hover:bg-white/60 dark:hover:bg-white/8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#23bcc3]/60 active:scale-[0.98] ${
                showLabels ? 'gap-3 px-3 py-2.5' : 'justify-center p-2.5'
              }`}
            >
              <FileText className="w-[19px] h-[19px] shrink-0 text-emerald-600 dark:text-emerald-400 transition-transform duration-200 group-hover:scale-110" />
              {showLabels && (
                <span className="text-[13px] font-medium whitespace-nowrap truncate">
                  {isAr ? 'سجل البلدية' : 'Log Book'}
                </span>
              )}
              {!showLabels && (
                <span
                  className={`pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute ${
                    isAr ? 'right-full mr-3' : 'left-full ml-3'
                  } top-1/2 -translate-y-1/2 px-2.5 py-1.5 rounded-lg bg-slate-900/92 dark:bg-slate-800/95 text-white text-xs font-medium whitespace-nowrap shadow-lg z-50`}
                >
                  {isAr ? 'سجل البلدية' : 'Log Book'}
                </span>
              )}
            </button>
          </div>
        )}
      </div>
    );
  };

  const activeWorkspaceMeta =
    permittedItems.find((i) => i.id === activeWorkspace) || WORKSPACE_ITEMS[0];

  return (
    <>
      {/* Desktop & Tablet Glassy Animated Sidebar */}
      <aside
        data-tour="emp-nav-tabs"
        aria-label={isAr ? 'قائمة مساحات العمل' : 'Workspace Navigation'}
        className={`hidden md:flex flex-col shrink-0 sticky top-[92px] self-start h-[calc(100vh-116px)] max-h-[820px] rounded-3xl wingi-glass-sidebar no-print z-30 ${
          collapsed ? 'w-[72px]' : 'w-[254px]'
        }`}
      >
        <div
          className={`flex items-center border-b border-slate-300/35 dark:border-white/10 shrink-0 ${
            collapsed ? 'justify-center px-2 py-3.5' : 'justify-between px-4 py-3.5'
          }`}
        >
          {!collapsed && (
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                {isAr ? 'مساحات العمل' : 'Workspaces'}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {isAr ? activeWorkspaceMeta.labelAr : activeWorkspaceMeta.labelEn}
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={toggleCollapsed}
            className="w-8 h-8 rounded-xl flex items-center justify-center bg-white/55 dark:bg-white/8 hover:bg-white/90 dark:hover:bg-white/16 border border-white/70 dark:border-white/12 text-slate-600 dark:text-slate-200 transition-all duration-200 cursor-pointer shrink-0 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#23bcc3]/60"
            title={
              collapsed
                ? isAr ? 'توسيع القائمة الجانبية' : 'Expand sidebar'
                : isAr ? 'طي القائمة الجانبية' : 'Collapse sidebar'
            }
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
          >
            {isAr ? (
              collapsed ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />
            ) : collapsed ? (
              <ChevronRight className="w-4 h-4" />
            ) : (
              <ChevronLeft className="w-4 h-4" />
            )}
          </button>
        </div>

        {renderSidebarLinks(false)}
      </aside>

      {/* Mobile Glassy Slide-Over Sidebar Drawer */}
      <div
        className={`md:hidden fixed inset-0 z-50 no-print transition-opacity duration-250 ${
          isDrawerOpen ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
        }`}
        aria-hidden={!isDrawerOpen}
      >
        <div
          className="absolute inset-0 wingi-glass-scrim"
          onClick={() => setIsDrawerOpen(false)}
        />
        <aside
          aria-label={isAr ? 'جميع التبويبات' : 'All Tabs Menu'}
          className={`absolute top-0 bottom-0 h-[100dvh] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] ${
            isAr ? 'right-0 border-l' : 'left-0 border-r'
          } w-[290px] max-w-[84vw] flex flex-col wingi-glass-drawer ${
            isDrawerOpen
              ? 'translate-x-0'
              : isAr
                ? 'translate-x-full'
                : '-translate-x-full'
          }`}
        >
          <div className="flex items-center justify-between px-4 py-4 border-b border-slate-300/35 dark:border-white/10 shrink-0">
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {isAr ? 'مساحات العمل' : 'Workspaces'}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {isAr ? activeWorkspaceMeta.labelAr : activeWorkspaceMeta.labelEn}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsDrawerOpen(false)}
              className="w-9 h-9 rounded-xl flex items-center justify-center bg-white/60 dark:bg-white/10 hover:bg-white/90 dark:hover:bg-white/20 text-slate-700 dark:text-slate-200 transition cursor-pointer active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#23bcc3]/60"
              aria-label={isAr ? 'إغلاق القائمة' : 'Close menu'}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {renderSidebarLinks(true)}
        </aside>
      </div>

      {/* Mobile Glassy Floating Bottom Dock (4 Main Tabs + More Drawer Trigger) */}
      {!hideMobileDock && (
        <nav
          aria-label={isAr ? 'التنقل السريع' : 'Quick Navigation'}
          className="md:hidden fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-3 right-3 z-40 no-print"
        >
          <div className="relative wingi-glass-dock rounded-[26px] p-1.5">
            {/* Sliding Turquoise Glass Active Bubble */}
            <div
              aria-hidden="true"
              className="wingi-glass-active-bubble pointer-events-none absolute top-1.5 bottom-1.5 rounded-[20px]"
              style={{
                width: `calc((100% - 12px) / ${dockSlotCount})`,
                transform: `translate3d(${(isAr ? -1 : 1) * activeDockIndex * 100}%, 0, 0)`,
                ...(isAr ? { right: '6px' } : { left: '6px' }),
              }}
            />

            <div
              className="relative grid items-center"
              style={{ gridTemplateColumns: `repeat(${dockSlotCount}, minmax(0, 1fr))` }}
            >
              {mobileDockItems.map((item) => {
                const Icon = item.icon;
                const isActive = !isDrawerOpen && activeWorkspace === item.id;
                return (
                  <button
                    key={`dock_${item.id}`}
                    type="button"
                    onClick={() => {
                      setIsDrawerOpen(false);
                      onOpenWorkspace(item.id);
                    }}
                    className={`relative min-h-[50px] px-1 py-1.5 rounded-[20px] flex flex-col items-center justify-center gap-0.5 transition-colors duration-200 cursor-pointer active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#23bcc3]/60 ${
                      isActive
                        ? 'text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Icon className="w-[19px] h-[19px] shrink-0" />
                    <span className="text-[10px] font-semibold tracking-tight leading-none whitespace-nowrap truncate max-w-full">
                      {isAr ? item.shortAr : item.shortEn}
                    </span>
                    {item.id === 'messages' && unreadChatCount > 0 && (
                      <span className="absolute top-1 right-2 min-w-4 h-4 px-1 rounded-full bg-rose-500 text-[9px] font-mono font-bold text-white flex items-center justify-center tabular-nums">
                        {unreadChatCount > 9 ? '9+' : unreadChatCount}
                      </span>
                    )}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setIsDrawerOpen(!isDrawerOpen)}
                className={`relative min-h-[50px] px-1 py-1.5 rounded-[20px] flex flex-col items-center justify-center gap-0.5 transition-colors duration-200 cursor-pointer active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#23bcc3]/60 ${
                  isDrawerOpen || !mobileDockItems.some((item) => item.id === activeWorkspace)
                    ? 'text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
                aria-label={isAr ? 'جميع التبويبات' : 'All tabs'}
                aria-expanded={isDrawerOpen}
              >
                <LayoutGrid className="w-[19px] h-[19px] shrink-0" />
                <span className="text-[10px] font-semibold tracking-tight leading-none whitespace-nowrap truncate max-w-full">
                  {isAr ? 'المزيد' : 'More'}
                </span>
              </button>
            </div>
          </div>
        </nav>
      )}
    </>
  );
}
