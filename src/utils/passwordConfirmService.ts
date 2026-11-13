import { UserProfile } from '../types';
import { SecurityActionType, AuditEntityType } from './passcodeAuditLogger';

export interface PasswordDeletionRequest {
  currentUser?: Partial<UserProfile> | null;
  actionType: SecurityActionType;
  actionTitleEn?: string;
  actionTitleAr?: string;
  actionSubtitleEn?: string;
  actionSubtitleAr?: string;
  targetDetailsEn?: string;
  targetDetailsAr?: string;
  entityType: AuditEntityType;
  entityId: string;
  entityLabel?: string;
  invoiceNumber?: string;
  vendorName?: string;
  totalAmount?: number;
  changeSummary: string;
  beforeSnapshot?: any;
}

type PendingHandler = (
  request: PasswordDeletionRequest,
  resolve: (confirmed: boolean) => void
) => void;

let registeredHandler: PendingHandler | null = null;

export function registerPasswordDeletionModalHandler(handler: PendingHandler | null) {
  registeredHandler = handler;
}

/**
 * Prompts the acting user to type their account password to confirm any permanent deletion.
 * Automatically logs confirmed deletions to the immutable Actions History collection (`passcode_actions_history`).
 * Resolves to `true` only after password verification AND audit logging succeed; otherwise `false`.
 */
export function requestPasswordDeletion(request: PasswordDeletionRequest): Promise<boolean> {
  return new Promise((resolve) => {
    if (registeredHandler) {
      registeredHandler(request, resolve);
      return;
    }
    // Safety fail-closed if modal isn't mounted
    console.warn('PasswordDeleteConfirmModal is not mounted; deletion blocked for security.');
    resolve(false);
  });
}
