export type WorkspaceId =
  | 'monthly_summary'
  | 'daily_tasks'
  | 'contracts'
  | 'route_schedule_ops'
  | 'archive'
  | 'accounting'
  | 'whatsapp'
  | 'messages'
  | 'it_desk'
  | 'profile_settings';

export type LegacyOrCanonicalTab =
  | 'monthly_summary'
  | 'daily_tasks'
  | 'contracts'
  | 'client_cards'
  | 'sales_desk'
  | 'route_schedule_ops'
  | 'schedules'
  | 'trip'
  | 'logistics'
  | 'visit_tracker'
  | 'archive'
  | 'photo_audit'
  | 'email_backup'
  | 'accounting'
  | 'income_split'
  | 'financial_obligations'
  | 'owner_payment_schedule'
  | 'expenses'
  | 'whatsapp'
  | 'templates'
  | 'messages'
  | 'team_chat'
  | 'it_desk'
  | 'profile_settings';

export interface WorkspaceRouteTarget {
  workspace: WorkspaceId;
  subTab: string;
}

export const TAB_TO_WORKSPACE_MAP: Record<string, WorkspaceRouteTarget> = {
  monthly_summary: { workspace: 'monthly_summary', subTab: 'monthly_summary' },
  daily_tasks: { workspace: 'daily_tasks', subTab: 'daily_tasks' },

  contracts: { workspace: 'contracts', subTab: 'contracts' },
  client_cards: { workspace: 'contracts', subTab: 'cards' },
  sales_desk: { workspace: 'contracts', subTab: 'sales' },

  route_schedule_ops: { workspace: 'route_schedule_ops', subTab: 'requests' },
  schedules: { workspace: 'route_schedule_ops', subTab: 'schedule' },
  trip: { workspace: 'route_schedule_ops', subTab: 'routes' },
  logistics: { workspace: 'route_schedule_ops', subTab: 'off-days' },
  visit_tracker: { workspace: 'route_schedule_ops', subTab: 'visit_tracker' },

  archive: { workspace: 'archive', subTab: 'archive' },
  photo_audit: { workspace: 'archive', subTab: 'photo_audit' },
  email_backup: { workspace: 'archive', subTab: 'email_backup' },

  accounting: { workspace: 'accounting', subTab: 'accounting' },
  income_split: { workspace: 'accounting', subTab: 'income_split' },
  financial_obligations: { workspace: 'accounting', subTab: 'financial_obligations' },
  owner_payment_schedule: { workspace: 'accounting', subTab: 'owner_payment_schedule' },
  expenses: { workspace: 'accounting', subTab: 'expenses' },

  whatsapp: { workspace: 'whatsapp', subTab: 'whatsapp' },
  templates: { workspace: 'whatsapp', subTab: 'templates' },

  messages: { workspace: 'messages', subTab: 'messages' },
  team_chat: { workspace: 'messages', subTab: 'messages' },

  it_desk: { workspace: 'it_desk', subTab: 'it_desk' },
  profile_settings: { workspace: 'profile_settings', subTab: 'profile_settings' },
};

export const WORKSPACE_MEMBER_TABS: Record<WorkspaceId, string[]> = {
  monthly_summary: ['monthly_summary'],
  daily_tasks: ['daily_tasks'],
  contracts: ['contracts', 'client_cards', 'sales_desk'],
  route_schedule_ops: ['schedules', 'trip', 'route_schedule_ops', 'visit_tracker', 'logistics'],
  archive: ['archive', 'photo_audit', 'email_backup'],
  accounting: ['accounting', 'income_split', 'financial_obligations', 'owner_payment_schedule', 'expenses'],
  whatsapp: ['whatsapp', 'templates'],
  messages: ['messages', 'team_chat'],
  it_desk: ['it_desk'],
  profile_settings: ['profile_settings'],
};

export const ALL_MAPPED_TAB_IDS = Object.keys(TAB_TO_WORKSPACE_MAP);

export function resolveWorkspaceTarget(tabId: string): WorkspaceRouteTarget {
  return TAB_TO_WORKSPACE_MAP[tabId] || { workspace: 'contracts', subTab: 'contracts' };
}

export function isWorkspacePermitted(
  workspaceId: WorkspaceId,
  isTabAllowed: (tabId: string) => boolean
): boolean {
  const members = WORKSPACE_MEMBER_TABS[workspaceId] || [workspaceId];
  return members.some((m) => isTabAllowed(m));
}
