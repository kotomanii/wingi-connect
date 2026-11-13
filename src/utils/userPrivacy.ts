import { UserProfile } from '../types';

export const PRIMARY_OWNER_EMAIL = 'itzjustahmed@gmail.com';
export const OWNER_EMAIL_ALIASES = ['itzjustahmed@gmail.com', 'itsjustahmed@gmail.com'];
export const IT_ADMIN_EMAIL = 'it@wingico.com';

export function normalizeEmail(email?: string | null): string {
  return (email || '').trim().toLowerCase();
}

export function isOwnerEmail(email?: string | null): boolean {
  const norm = normalizeEmail(email);
  return OWNER_EMAIL_ALIASES.includes(norm);
}

export function isOwnerUser(user?: Partial<UserProfile> | null): boolean {
  if (!user) return false;
  const role = (user.role || '').trim().toLowerCase();
  return role === 'owner' || isOwnerEmail(user.email);
}

export function isITUser(user?: Partial<UserProfile> | null): boolean {
  if (!user) return false;
  const role = (user.role || '').trim().toLowerCase();
  const email = normalizeEmail(user.email);
  return (
    role === 'it' ||
    role === 'it_manager' ||
    role === 'admin' ||
    email === IT_ADMIN_EMAIL
  );
}

export function isOwnerOrIT(user?: Partial<UserProfile> | null): boolean {
  return isOwnerUser(user) || isITUser(user);
}

/**
 * Collapses Owner email aliases (itsjustahmed@gmail.com -> itzjustahmed@gmail.com)
 * for directory listing & duplicate prevention while allowing login with either.
 */
export function getCanonicalEmail(email?: string | null): string {
  const norm = normalizeEmail(email);
  if (!norm) return '';
  if (OWNER_EMAIL_ALIASES.includes(norm)) return PRIMARY_OWNER_EMAIL;
  return norm;
}

/**
 * Returns true if the target email belongs to the Owner and the current viewer is NOT the Owner.
 */
export function shouldHideEmailForViewer(
  targetEmail?: string | null,
  targetRole?: string | null,
  viewer?: Partial<UserProfile> | null
): boolean {
  if (isOwnerUser(viewer)) return false;
  const targetIsOwner =
    isOwnerEmail(targetEmail) ||
    (targetRole || '').trim().toLowerCase() === 'owner';
  return targetIsOwner;
}

/**
 * Masks Owner's email address when displayed to any employee.
 */
export function maskEmailForViewer(
  targetEmail?: string | null,
  targetRole?: string | null,
  viewer?: Partial<UserProfile> | null,
  isAr: boolean = false
): string {
  if (shouldHideEmailForViewer(targetEmail, targetRole, viewer)) {
    return isAr ? 'خاص (المالك التنفيذي)' : 'Private (Executive Owner)';
  }
  return targetEmail || '';
}

/**
 * Deduplicates UserProfile records by canonical email (and fallback id/name),
 * preferring non-seed Firestore records with the primary Owner email or a password set.
 */
export function deduplicateProfiles(profiles: UserProfile[]): UserProfile[] {
  const byKey = new Map<string, UserProfile>();

  const scoreProfile = (p: UserProfile): number => {
    let score = 0;
    const norm = normalizeEmail(p.email);
    if (norm === PRIMARY_OWNER_EMAIL) score += 20;
    if (p.id && !p.id.startsWith('seed_') && p.id !== 'p1_alt') score += 10;
    if (p.password) score += 5;
    if (p.photo) score += 2;
    return score;
  };

  for (const profile of profiles) {
    if (!profile) continue;
    const canonical = getCanonicalEmail(profile.email);
    const key = canonical || `id:${(profile.id || profile.name || '').trim().toLowerCase()}`;
    if (!key) continue;

    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, profile);
    } else if (scoreProfile(profile) > scoreProfile(existing)) {
      byKey.set(key, profile);
    }
  }

  return Array.from(byKey.values());
}
