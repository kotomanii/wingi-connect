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
