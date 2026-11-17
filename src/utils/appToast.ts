export type AppToastType = 'success' | 'error' | 'info' | 'warning';

export interface AppToastDetail {
  id: string;
  message: string;
  type: AppToastType;
  title?: string;
}

export function showAppToast(
  message: string,
  type: AppToastType = 'info',
  title?: string
): void {
  if (typeof window === 'undefined') return;
  try {
    const detail: AppToastDetail = {
      id: `toast_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      message,
      type,
      title,
    };
    window.dispatchEvent(new CustomEvent('wingi-app-toast', { detail }));
  } catch (err) {
    console.warn('[AppToast] Failed to dispatch toast:', err);
  }
}
