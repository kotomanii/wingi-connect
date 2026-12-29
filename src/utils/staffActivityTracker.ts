import { db, collection, addDoc, doc, setDoc } from '../firebase';
import { UserProfile } from '../types';
import { detectDeviceInfo } from './itAuditLogger';
import { isAppOnlineNow } from './networkConnectivity';

const presenceWriteChains = new Map<string, Promise<void>>();
function enqueuePresenceWrite(actorId: string, writer: () => Promise<void>): Promise<void> {
  if (!isAppOnlineNow()) return Promise.resolve();
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return Promise.resolve();
  const prev = presenceWriteChains.get(actorId) || Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(async () => {
      await writer();
    });
  presenceWriteChains.set(actorId, next);
  return next;
}

export interface OpenedScreenEntry {
  tabId: string;
  screenLabel: string;
  openedAt: string; // ISO
}

export interface StaffActionEntry {
  action: string;
  details: string;
  timestamp: string; // ISO
}

interface SessionTelemetryState {
  sessionStartedAt: string;
  openedScreens: OpenedScreenEntry[];
  recentActions: StaffActionEntry[];
}

const STORAGE_PREFIX = 'wingi_staff_telemetry_v1_';

export const TAB_DISPLAY_LABELS: Record<string, string> = {
  contracts: 'Client Contracts',
  client_cards: 'Client Profiles & Cards',
  schedules: 'Monthly Schedule Editor',
  route_schedule_ops: 'Service Requests & Ops',
  visit_tracker: 'Client Visit Tracker',
  trip: 'Field Trip Routes',
  logistics: 'Off Days & Logistics',
  archive: 'Compliance Archive & Certificates',
  email_backup: 'Email Backup & Disaster Recovery',
  photo_audit: 'GPS Photo Audit & Bulk Uploader',
  accounting: 'Billing & Invoicing',
  income_split: 'Income Split Ledger',
  owner_payment_schedule: 'Owner Payment Schedule',
  expenses: 'Stock & Expenses',
  whatsapp: 'Client WhatsApp Desk',
  templates: 'Document Templates',
  sales_desk: 'Sales Desk & CRM',
  team_chat: 'Team Chat',
  messages: 'Messages & Broadcasts',
  it_desk: 'IT Admin Desk',
  profile_settings: 'Account & Notification Settings',
};

export function formatTabLabel(tabId: string, customLabel?: string): string {
  if (customLabel) return customLabel;
  return (
    TAB_DISPLAY_LABELS[tabId] ||
    tabId
      .split('_')
      .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
      .join(' ')
  );
}

function getStorageKey(userId: string): string {
  return `${STORAGE_PREFIX}${userId}`;
}

export function getStaffSessionState(userId: string): SessionTelemetryState {
  const now = new Date().toISOString();
  if (typeof window === 'undefined' || !userId) {
    return { sessionStartedAt: now, openedScreens: [], recentActions: [] };
  }
  try {
    const raw = sessionStorage.getItem(getStorageKey(userId));
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        sessionStartedAt: parsed.sessionStartedAt || now,
        openedScreens: Array.isArray(parsed.openedScreens) ? parsed.openedScreens : [],
        recentActions: Array.isArray(parsed.recentActions) ? parsed.recentActions : [],
      };
    }
  } catch {
    // ignore storage read error
  }
  const initial: SessionTelemetryState = {
    sessionStartedAt: now,
    openedScreens: [],
    recentActions: [],
  };
  saveStaffSessionState(userId, initial);
  return initial;
}

function saveStaffSessionState(userId: string, state: SessionTelemetryState): void {
  if (typeof window === 'undefined' || !userId) return;
  try {
    sessionStorage.setItem(getStorageKey(userId), JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

export function resetStaffSessionTelemetry(userId?: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (userId) {
      sessionStorage.removeItem(getStorageKey(userId));
    } else {
      Object.keys(sessionStorage).forEach((k) => {
        if (k.startsWith(STORAGE_PREFIX)) sessionStorage.removeItem(k);
      });
    }
  } catch {
    // ignore
  }
}

function resolveUser(user?: Partial<UserProfile> | null): Partial<UserProfile> | null {
  if (user?.id) return user;
  if (typeof window !== 'undefined') {
    try {
      const cached = localStorage.getItem('wingi_current_user');
      if (cached) return JSON.parse(cached);
    } catch {
      // ignore
    }
  }
  return null;
}

export async function recordStaffScreenOpen(
  user: Partial<UserProfile> | null | undefined,
  tabId: string,
  customLabel?: string
): Promise<void> {
  const actor = resolveUser(user);
  if (!actor?.id) return;

  const now = new Date().toISOString();
  const label = formatTabLabel(tabId, customLabel);
  const state = getStaffSessionState(actor.id);

  // Deduplicate immediate duplicate identical screen opens within 2 seconds
  const top = state.openedScreens[0];
  const isImmediateDup =
    top &&
    top.screenLabel === label &&
    Math.abs(new Date(now).getTime() - new Date(top.openedAt).getTime()) < 2000;

  const nextScreens: OpenedScreenEntry[] = isImmediateDup
    ? state.openedScreens
    : [{ tabId, screenLabel: label, openedAt: now }, ...state.openedScreens].slice(0, 20);

  const nextState: SessionTelemetryState = {
    ...state,
    openedScreens: nextScreens,
  };
  saveStaffSessionState(actor.id, nextState);

  const safeName = (actor.name || '').trim().slice(0, 200) || 'Staff Member';
  const safeRole = (actor.role || '').trim().slice(0, 40) || 'operator';
  const safeScreens = nextScreens.slice(0, 20);
  const safeActions = (nextState.recentActions || []).slice(0, 20);

  try {
    await enqueuePresenceWrite(actor.id, () =>
      setDoc(
        doc(db, 'online_presence', actor.id!),
        {
          name: safeName,
          role: safeRole,
          status: 'online',
          currentTab: (label || 'Dashboard').slice(0, 120),
          currentActivity: `Opened: ${label}`.slice(0, 280),
          sessionStartedAt: (nextState.sessionStartedAt || now).slice(0, 64),
          openedScreens: safeScreens,
          recentActions: safeActions,
          lastActive: now.slice(0, 64),
        }
      )
    );
  } catch (err) {
    console.warn('Presence screen-open sync failed:', err);
  }

  if (!isImmediateDup) {
    try {
      const dev = detectDeviceInfo();
      await addDoc(collection(db, 'it_activity_logs'), {
        clientId: actor.id,
        clientName: actor.name || 'Staff Member',
        action: 'screen_open',
        actionTitle: `Opened: ${label}`,
        actionDetails: `${actor.name || 'User'} (${actor.role || 'staff'}) opened ${label}`,
        timestamp: now,
        deviceInfo: {
          deviceType: dev.deviceType,
          deviceModel: dev.deviceModel,
          browser: dev.browser,
          platform: dev.platform,
        },
        location: `Role: ${(actor.role || 'staff').toUpperCase()}`,
      });
    } catch {
      // non-blocking
    }
  }
}

export async function recordStaffAction(
  user: Partial<UserProfile> | null | undefined,
  actionTitle: string,
  actionDetails = '',
  actionKey = 'staff_action'
): Promise<void> {
  const actor = resolveUser(user);
  if (!actor?.id) return;

  const now = new Date().toISOString();
  const state = getStaffSessionState(actor.id);
  const entry: StaffActionEntry = {
    action: actionTitle.slice(0, 140),
    details: actionDetails.slice(0, 260),
    timestamp: now,
  };

  const nextActions = [entry, ...state.recentActions].slice(0, 20);
  const nextState: SessionTelemetryState = {
    ...state,
    recentActions: nextActions,
  };
  saveStaffSessionState(actor.id, nextState);

  const safeName = (actor.name || '').trim().slice(0, 200) || 'Staff Member';
  const safeRole = (actor.role || '').trim().slice(0, 40) || 'operator';
  const safeScreens = (nextState.openedScreens || []).slice(0, 20);
  const safeActions = nextActions.slice(0, 20);
  const currentTabLabel = (safeScreens[0]?.screenLabel || 'Dashboard').slice(0, 120);

  try {
    await enqueuePresenceWrite(actor.id, () =>
      setDoc(
        doc(db, 'online_presence', actor.id!),
        {
          name: safeName,
          role: safeRole,
          status: 'online',
          currentTab: currentTabLabel,
          currentActivity: `${actionTitle}${actionDetails ? `: ${actionDetails}` : ''}`.slice(0, 280),
          sessionStartedAt: (nextState.sessionStartedAt || now).slice(0, 64),
          openedScreens: safeScreens,
          recentActions: safeActions,
          lastActive: now.slice(0, 64),
        }
      )
    );
  } catch (err) {
    console.warn('Presence action sync failed:', err);
  }

  try {
    const dev = detectDeviceInfo();
    await addDoc(collection(db, 'it_activity_logs'), {
      clientId: actor.id,
      clientName: actor.name || 'Staff Member',
      action: actionKey.slice(0, 80),
      actionTitle: actionTitle.slice(0, 380),
      actionDetails: (actionDetails || `${actor.name || 'User'} performed ${actionTitle}`).slice(0, 4800),
      timestamp: now,
      deviceInfo: {
        deviceType: dev.deviceType,
        deviceModel: dev.deviceModel,
        browser: dev.browser,
        platform: dev.platform,
      },
      location: `Role: ${(actor.role || 'staff').toUpperCase()}`,
    });
  } catch {
    // non-blocking
  }
}
