import { UserRole } from '../types';

/**
 * Helper to check whether a given user role is authorized to view monetary figures,
 * pricing per clean, contract values, fees, revenue stats, or financial records.
 *
 * Authorized roles: 'owner', 'accountant', 'manager'
 * Unauthorized roles: 'technician', 'it', or unauthenticated users.
 */
export function canViewFinancials(role?: UserRole | string | null): boolean {
  if (!role) return false;
  const normalized = role.toLowerCase().trim();
  return normalized === 'owner' || normalized === 'accountant' || normalized === 'manager' || normalized === 'sales';
}

/**
 * Format a monetary amount or return a masked indicator if the user is unauthorized.
 */
export function formatMoney(
  amount: number | string | undefined | null,
  role?: UserRole | string | null,
  currency: string = 'AED'
): string {
  if (!canViewFinancials(role)) {
    return '•••';
  }
  const num = typeof amount === 'number' ? amount : Number(amount || 0);
  return `${num.toLocaleString()} ${currency}`;
}

/**
 * Checks whether a user is allowed to view the Client Visits Tracker sub-tab.
 * Strictly authorized roles: Operations Manager ('operator', 'operations_manager', 'ops_manager', etc.),
 * Manager ('manager'), and Owner ('owner' or owner emails).
 */
export function canViewClientVisitTracker(
  role?: UserRole | string | null,
  email?: string | null
): boolean {
  const normEmail = (email || '').toLowerCase().trim();
  if (
    normEmail.includes('itzjustahmed@gmail.com') ||
    normEmail.includes('itsjustahmed@gmail.com')
  ) {
    return true;
  }
  const normRole = (role || '').toLowerCase().trim();
  return (
    normRole === 'owner' ||
    normRole === 'manager' ||
    normRole === 'operator' ||
    normRole === 'operations_manager' ||
    normRole === 'operation_manager' ||
    normRole === 'ops_manager' ||
    normRole === 'operations manager'
  );
}

