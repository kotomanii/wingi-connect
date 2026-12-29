import React, { ComponentType, LazyExoticComponent, lazy } from 'react';

const RETRY_DELAYS_MS = [350, 850, 1600];

export function isDynamicImportError(error: unknown): boolean {
  const msg = String((error as any)?.message || error || '').toLowerCase();
  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('chunkloaderror') ||
    msg.includes('loading chunk')
  );
}

/**
 * Detects invalid hook crashes caused by a stale browser tab loading a lazy chunk
 * from a newer Vite dep-optimization hash than the cached React DOM bundle.
 */
export function isStaleReactHookError(error: unknown): boolean {
  const msg = String((error as any)?.message || error || '').toLowerCase();
  return (
    msg.includes('invalid hook call') ||
    (msg.includes('cannot read properties of null') &&
      (msg.includes("reading 'usestate'") ||
        msg.includes("reading 'useeffect'") ||
        msg.includes("reading 'usecontext'") ||
        msg.includes("reading 'useref'") ||
        msg.includes("reading 'usememo'") ||
        msg.includes("reading 'usecallback'") ||
        msg.includes("reading 'usereducer'")))
  );
}

/**
 * Wraps React.lazy with automatic retry + backoff so transient Vite dev-server
 * restarts or container wakeups don't crash the app into ErrorBoundary.
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>
): LazyExoticComponent<T> {
  return lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
      try {
        return await importer();
      } catch (err) {
        lastError = err;
        if (!isDynamicImportError(err) || attempt === RETRY_DELAYS_MS.length) {
          throw err;
        }
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
      }
    }
    throw lastError;
  });
}
