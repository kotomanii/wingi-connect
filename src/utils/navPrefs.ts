import { WorkspaceId } from './workspaceConfig';

export interface UserNavPreferences {
  /** Custom ordered list of workspace IDs placed in the main visible floating menu. */
  visibleIds: WorkspaceId[];
  /** Custom ordered list of workspace IDs placed under "Other / More". */
  otherIds: WorkspaceId[];
}

export const NAV_PREFS_UPDATED_EVENT = 'wingi_nav_prefs_updated';

export const DEFAULT_WORKSPACE_ORDER: WorkspaceId[] = [
  'monthly_summary',
  'daily_tasks',
  'route_schedule_ops',
  'contracts',
  'archive',
  'accounting',
  'whatsapp',
  'messages',
  'it_desk',
  'profile_settings',
];

export const DEFAULT_VISIBLE_WORKSPACE_IDS: WorkspaceId[] = [
  'monthly_summary',
  'daily_tasks',
  'route_schedule_ops',
  'contracts',
];

export const MAX_MOBILE_DOCK_TABS = 4;

export interface NavWorkspaceLabel {
  id: WorkspaceId;
  labelEn: string;
  labelAr: string;
}

export const WORKSPACE_LABELS: Record<WorkspaceId, NavWorkspaceLabel> = {
  monthly_summary: { id: 'monthly_summary', labelEn: 'Owner Dashboard', labelAr: 'لوحة المالك' },
  daily_tasks: { id: 'daily_tasks', labelEn: 'Daily Tasks', labelAr: 'المهام اليومية' },
  route_schedule_ops: { id: 'route_schedule_ops', labelEn: 'Schedule & Field Ops', labelAr: 'الجدول والميدان' },
  contracts: { id: 'contracts', labelEn: 'Clients & Sales', labelAr: 'العملاء والمبيعات' },
  archive: { id: 'archive', labelEn: 'Records & Audit', labelAr: 'السجلات والتدقيق' },
  accounting: { id: 'accounting', labelEn: 'Money & Stock', labelAr: 'المالية والمخزون' },
  whatsapp: { id: 'whatsapp', labelEn: 'WhatsApp & Templates', labelAr: 'واتساب والقوالب' },
  messages: { id: 'messages', labelEn: 'Team Chat', labelAr: 'محادثة الفريق' },
  it_desk: { id: 'it_desk', labelEn: 'Admin & Access', labelAr: 'الإدارة والصلاحيات' },
  profile_settings: { id: 'profile_settings', labelEn: 'Settings', labelAr: 'الإعدادات' },
};

function getStorageKey(userKey?: string): string {
  const clean = (userKey || 'default').trim().toLowerCase().replace(/[^a-z0-9@._-]/g, '_');
  return `wingi_nav_prefs_${clean || 'default'}`;
}

export function loadUserNavPreferences(userKey?: string): UserNavPreferences | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(getStorageKey(userKey));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.visibleIds) || !Array.isArray(parsed.otherIds)) {
      return null;
    }
    const validSet = new Set<string>(DEFAULT_WORKSPACE_ORDER);
    const seen = new Set<WorkspaceId>();
    const cleanVisible: WorkspaceId[] = [];
    const cleanOther: WorkspaceId[] = [];

    for (const id of parsed.visibleIds) {
      if (validSet.has(id) && !seen.has(id)) {
        seen.add(id);
        cleanVisible.push(id);
      }
    }
    for (const id of parsed.otherIds) {
      if (validSet.has(id) && !seen.has(id)) {
        seen.add(id);
        cleanOther.push(id);
      }
    }

    return { visibleIds: cleanVisible, otherIds: cleanOther };
  } catch {
    return null;
  }
}

export function saveUserNavPreferences(userKey: string | undefined, prefs: UserNavPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(getStorageKey(userKey), JSON.stringify(prefs));
    window.dispatchEvent(new Event(NAV_PREFS_UPDATED_EVENT));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearUserNavPreferences(userKey?: string): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(getStorageKey(userKey));
    window.dispatchEvent(new Event(NAV_PREFS_UPDATED_EVENT));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Resolve the normalized ordered `visibleIds` and `otherIds` for a given set of permitted workspace IDs.
 * Any permitted workspace not yet saved in prefs is appended to `otherIds` in default order.
 */
export function resolveNormalizedNavLists(
  permittedIds: WorkspaceId[],
  prefs: UserNavPreferences | null
): { visibleIds: WorkspaceId[]; otherIds: WorkspaceId[] } {
  const permittedSet = new Set<WorkspaceId>(permittedIds);

  if (!prefs) {
    const visibleIds = DEFAULT_VISIBLE_WORKSPACE_IDS.filter((id) => permittedSet.has(id));
    const visibleSet = new Set(visibleIds);
    const otherIds = DEFAULT_WORKSPACE_ORDER.filter((id) => permittedSet.has(id) && !visibleSet.has(id));
    return { visibleIds, otherIds };
  }

  const seen = new Set<WorkspaceId>();
  const visibleIds: WorkspaceId[] = [];
  const otherIds: WorkspaceId[] = [];

  for (const id of prefs.visibleIds) {
    if (permittedSet.has(id) && !seen.has(id)) {
      seen.add(id);
      visibleIds.push(id);
    }
  }
  for (const id of prefs.otherIds) {
    if (permittedSet.has(id) && !seen.has(id)) {
      seen.add(id);
      otherIds.push(id);
    }
  }
  // Ensure any newly permitted tab always appears somewhere (under Other)
  for (const id of DEFAULT_WORKSPACE_ORDER) {
    if (permittedSet.has(id) && !seen.has(id)) {
      seen.add(id);
      otherIds.push(id);
    }
  }

  return { visibleIds, otherIds };
}
