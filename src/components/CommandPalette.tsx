import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  X,
  ArrowRight,
  Building2,
  CheckSquare,
  Moon,
  Sun,
  Languages,
  LayoutGrid,
  Settings,
  BarChart3,
  CornerDownLeft,
} from 'lucide-react';
import { Client, DailyTask } from '../types';
import { WorkspaceId } from '../utils/workspaceConfig';
import { DEFAULT_WORKSPACE_ORDER, WORKSPACE_LABELS } from '../utils/navPrefs';

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  clients: Client[];
  dailyTasks: DailyTask[];
  language: 'en' | 'ar';
  theme: 'light' | 'dark';
  isTabAllowed: (tabId: string) => boolean;
  onSelectWorkspace: (ws: WorkspaceId) => void;
  onToggleTheme: () => void;
  onToggleLanguage: () => void;
  onOpenProfile: () => void;
}

interface PaletteItem {
  id: string;
  group: 'workspaces' | 'clients' | 'tasks' | 'actions';
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  onSelect: () => void;
}

export default function CommandPalette({
  isOpen,
  onClose,
  clients,
  dailyTasks,
  language,
  theme,
  isTabAllowed,
  onSelectWorkspace,
  onToggleTheme,
  onToggleLanguage,
  onOpenProfile,
}: CommandPaletteProps) {
  const isAr = language === 'ar';
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setActiveIndex(0);
      const t = window.setTimeout(() => inputRef.current?.focus(), 20);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [isOpen]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const results: PaletteItem[] = [];

    // 1. Permitted Workspaces
    for (const id of DEFAULT_WORKSPACE_ORDER) {
      if (!isTabAllowed(id)) continue;
      const meta = WORKSPACE_LABELS[id];
      const title = isAr ? meta.labelAr : meta.labelEn;
      if (!q || title.toLowerCase().includes(q) || id.toLowerCase().includes(q)) {
        results.push({
          id: `ws_${id}`,
          group: 'workspaces',
          title,
          subtitle: isAr ? 'مساحة عمل' : 'Workspace',
          icon:
            id === 'monthly_summary' ? (
              <BarChart3 className="w-4 h-4 text-[#0e9aa1]" />
            ) : id === 'daily_tasks' ? (
              <CheckSquare className="w-4 h-4 text-emerald-500" />
            ) : (
              <LayoutGrid className="w-4 h-4 text-slate-500 dark:text-slate-400" />
            ),
          onSelect: () => {
            onSelectWorkspace(id);
            onClose();
          },
        });
      }
    }

    // 2. Quick Actions
    const actions: PaletteItem[] = [
      {
        id: 'act_profile',
        group: 'actions',
        title: isAr ? 'إعدادات الحساب والويدجت' : 'Profile & Widget Settings',
        subtitle: isAr ? 'تخصيص القائمة · ويدجت الآيفون' : 'Menu layout · iPhone Widget',
        icon: <Settings className="w-4 h-4 text-[#0e9aa1]" />,
        onSelect: () => {
          onOpenProfile();
          onClose();
        },
      },
      {
        id: 'act_theme',
        group: 'actions',
        title:
          theme === 'dark'
            ? isAr ? 'التبديل للوضع الفاتح' : 'Switch to Light Mode'
            : isAr ? 'التبديل للوضع الداكن' : 'Switch to Dark Mode',
        subtitle: isAr ? 'المظهر' : 'Appearance',
        icon:
          theme === 'dark' ? (
            <Sun className="w-4 h-4 text-amber-400" />
          ) : (
            <Moon className="w-4 h-4 text-slate-600" />
          ),
        onSelect: () => {
          onToggleTheme();
          onClose();
        },
      },
      {
        id: 'act_lang',
        group: 'actions',
        title: isAr ? 'Switch to English' : 'التبديل إلى العربية',
        subtitle: isAr ? 'اللغة' : 'Language',
        icon: <Languages className="w-4 h-4 text-sky-500" />,
        onSelect: () => {
          onToggleLanguage();
          onClose();
        },
      },
    ];

    for (const act of actions) {
      if (!q || act.title.toLowerCase().includes(q) || (act.subtitle || '').toLowerCase().includes(q)) {
        results.push(act);
      }
    }

    // 3. Matching Clients (max 6 for instant speed)
    if (q && isTabAllowed('contracts')) {
      let count = 0;
      for (const c of clients) {
        if (count >= 6) break;
        const name = (c.name || '').toLowerCase();
        const phone = (c.phone || '').toLowerCase();
        const loc = (c.location || '').toLowerCase();
        if (name.includes(q) || phone.includes(q) || loc.includes(q)) {
          results.push({
            id: `cli_${c.id}`,
            group: 'clients',
            title: c.name,
            subtitle: [c.location, c.phone].filter(Boolean).join(' · '),
            icon: <Building2 className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />,
            onSelect: () => {
              onSelectWorkspace('contracts');
              onClose();
            },
          });
          count += 1;
        }
      }
    }

    // 4. Matching Daily Tasks (max 5)
    if (q && isTabAllowed('daily_tasks')) {
      let count = 0;
      for (const task of dailyTasks) {
        if (count >= 5) break;
        if (task.status === 'completed') continue;
        if ((task.title || '').toLowerCase().includes(q) || (task.assignedToName || '').toLowerCase().includes(q)) {
          results.push({
            id: `task_${task.id}`,
            group: 'tasks',
            title: task.title,
            subtitle: [task.dueDate, task.assignedToName].filter(Boolean).join(' · '),
            icon: <CheckSquare className="w-4 h-4 text-amber-500" />,
            onSelect: () => {
              onSelectWorkspace('daily_tasks');
              onClose();
            },
          });
          count += 1;
        }
      }
    }

    return results.slice(0, 18);
  }, [clients, dailyTasks, isAr, isTabAllowed, onClose, onOpenProfile, onSelectWorkspace, onToggleLanguage, onToggleTheme, query, theme]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((idx) => (items.length === 0 ? 0 : (idx + 1) % items.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((idx) => (items.length === 0 ? 0 : (idx - 1 + items.length) % items.length));
      } else if (e.key === 'Enter' && items[activeIndex]) {
        e.preventDefault();
        items[activeIndex].onSelect();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, isOpen, items, onClose]);

  if (!isOpen) return null;

  const groupLabel: Record<PaletteItem['group'], string> = {
    workspaces: isAr ? 'مساحات العمل' : 'Workspaces',
    clients: isAr ? 'العملاء' : 'Clients',
    tasks: isAr ? 'المهام المفتوحة' : 'Open Tasks',
    actions: isAr ? 'إجراءات سريعة' : 'Quick Actions',
  };

  let lastGroup: PaletteItem['group'] | null = null;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-start justify-center pt-[12vh] px-4 bg-slate-950/35"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={isAr ? 'البحث السريع' : 'Quick Search'}
    >
      <div
        dir={isAr ? 'rtl' : 'ltr'}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-2xl bg-white/95 dark:bg-slate-900/95 border border-slate-200/90 dark:border-slate-700/80 shadow-2xl overflow-hidden animate-scale-up"
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200/80 dark:border-slate-800">
          <Search className="w-4 h-4 text-[#0e9aa1] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              isAr
                ? 'ابحث عن تبويب، عميل، مهمة، أو إجراء سريع...'
                : 'Jump to a workspace, client, task, or quick action...'
            }
            className="w-full bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto custom-scrollbar py-2 px-2">
          {items.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              {isAr ? 'لا توجد نتائج مطابقة.' : 'No matching workspaces, clients, or tasks.'}
            </div>
          ) : (
            items.map((item, idx) => {
              const showHeader = item.group !== lastGroup;
              lastGroup = item.group;
              const isSelected = idx === activeIndex;
              return (
                <React.Fragment key={item.id}>
                  {showHeader && (
                    <div className="px-3 pt-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {groupLabel[item.group]}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={item.onSelect}
                    className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition cursor-pointer ${
                      isSelected
                        ? 'bg-[#0e9aa1]/12 text-slate-900 dark:text-white'
                        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100/80 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                        {item.icon}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">{item.title}</div>
                        {item.subtitle && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {item.subtitle}
                          </div>
                        )}
                      </div>
                    </div>
                    {isSelected ? (
                      <CornerDownLeft className="w-3.5 h-3.5 text-[#0e9aa1] shrink-0" />
                    ) : (
                      <ArrowRight className={`w-3.5 h-3.5 text-slate-300 shrink-0 ${isAr ? 'rotate-180' : ''}`} />
                    )}
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between px-4 py-2 border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-[10px] text-slate-400">
          <span>{isAr ? 'الأسهم للتنقل · Enter للفتح · Esc للإغلاق' : '↑↓ navigate · Enter open · Esc close'}</span>
          <span className="font-mono font-semibold text-slate-500">⌘K / Ctrl+K</span>
        </div>
      </div>
    </div>
  );
}
