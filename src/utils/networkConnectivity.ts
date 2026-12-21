/**
 * Reliable cellular- and Wi-Fi-aware connectivity monitor.
 *
 * Mobile browsers and PWAs frequently misreport `navigator.onLine === false` or miss
 * `'online'` events when switching between Wi-Fi and cellular data (4G/5G carrier NAT).
 * This module combines OS/browser network events, `navigator.connection` change events,
 * active same-origin HTTP probes (`/api/health`), and live Firestore server confirmations
 * so cellular users are never falsely locked into Offline Mode.
 */

type ConnectivityListener = (online: boolean) => void;

const listeners = new Set<ConnectivityListener>();

function isManualOfflineEnabled(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    return window.localStorage.getItem('wingi_setting_offline') === 'true';
  } catch {
    return false;
  }
}

let verifiedOnline: boolean =
  typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
let consecutiveProbeFailures = 0;
let lastProbeTimestamp = 0;
let inFlightProbe: Promise<boolean> | null = null;
let initialized = false;

function notifyListeners() {
  const effective = isAppOnlineNow();
  listeners.forEach((cb) => {
    try {
      cb(effective);
    } catch {
      // ignore listener errors
    }
  });
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('wingi_connectivity_changed', { detail: { online: effective } })
      );
    } catch {
      // ignore event dispatch errors
    }
  }
}

export function clearStaleOfflineFallbackFlag(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem('wingi_offline_fallback');
  } catch {
    // ignore storage errors
  }
}

/**
 * Synchronous online status check. Returns true if manual offline simulation is OFF
 * and either browser `navigator.onLine` is true OR an active network probe / Firestore
 * server response recently succeeded.
 */
export function isAppOnlineNow(): boolean {
  if (isManualOfflineEnabled()) return false;
  const navOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  return verifiedOnline || navOnline;
}

/**
 * Called whenever Firestore confirms a live server round-trip (`!fromCache` or server write).
 */
export function markCloudReachable(): void {
  consecutiveProbeFailures = 0;
  clearStaleOfflineFallbackFlag();
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const hadQuotaFlag = window.localStorage.getItem('wingi_quota_exceeded') === 'true';
      if (hadQuotaFlag) {
        window.localStorage.removeItem('wingi_quota_exceeded');
        window.dispatchEvent(new Event('wingi_quota_cleared_event'));
      }
    } catch {
      // ignore storage errors
    }
  }
  const changed = !verifiedOnline;
  verifiedOnline = true;
  if (changed) {
    notifyListeners();
  }
}

/**
 * Actively verifies internet / cellular data reachability against `/api/health`.
 * Overrides false-negative `navigator.onLine === false` on cellular transitions.
 */
export async function probeConnectivity(force = false): Promise<boolean> {
  if (isManualOfflineEnabled()) {
    verifiedOnline = false;
    notifyListeners();
    return false;
  }

  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return verifiedOnline;
  }

  const now = Date.now();
  if (!force && inFlightProbe) {
    return inFlightProbe;
  }
  if (!force && now - lastProbeTimestamp < 4000) {
    return isAppOnlineNow();
  }

  inFlightProbe = (async () => {
    lastProbeTimestamp = Date.now();
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 4500) : null;

    try {
      const res = await fetch(`/api/health?t=${Date.now()}`, {
        method: 'GET',
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (timeoutId) clearTimeout(timeoutId);

      // Any valid HTTP response from our origin (<500 or 200) confirms network transport works
      if (res && res.status > 0) {
        consecutiveProbeFailures = 0;
        clearStaleOfflineFallbackFlag();
        const prevEffective = verifiedOnline;
        verifiedOnline = true;
        if (!prevEffective || navigator.onLine === false) {
          notifyListeners();
        }
        return true;
      }
      throw new Error('Empty HTTP response');
    } catch {
      if (timeoutId) clearTimeout(timeoutId);
      consecutiveProbeFailures += 1;
      const navOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      // Only mark offline if OS agrees it's offline OR two consecutive HTTP probes fail
      if (navOffline || consecutiveProbeFailures >= 2) {
        const prev = verifiedOnline;
        verifiedOnline = false;
        if (prev) {
          notifyListeners();
        }
        return false;
      }
      return isAppOnlineNow();
    } finally {
      inFlightProbe = null;
    }
  })();

  return inFlightProbe;
}

export function ensureConnectivityListeners(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  const scheduleCellularHandoffReprobes = () => {
    // During Wi-Fi -> Cellular handoffs, mobile OSes drop Wi-Fi briefly before cellular radio attaches.
    // Re-probe immediately and after 1.5s & 4s so the UI clears offline status automatically.
    void probeConnectivity(true);
    setTimeout(() => void probeConnectivity(true), 1500);
    setTimeout(() => void probeConnectivity(true), 4000);
  };

  window.addEventListener('online', () => {
    verifiedOnline = true;
    consecutiveProbeFailures = 0;
    clearStaleOfflineFallbackFlag();
    notifyListeners();
    void probeConnectivity(true);
  });

  window.addEventListener('offline', () => {
    // Don't permanently trust a momentary offline event during Wi-Fi -> Cellular handoff
    notifyListeners();
    scheduleCellularHandoffReprobes();
  });

  window.addEventListener('focus', () => {
    void probeConnectivity(false);
  });

  window.addEventListener('pageshow', () => {
    void probeConnectivity(true);
  });

  window.addEventListener('wingi_settings_updated', () => {
    if (isManualOfflineEnabled()) {
      verifiedOnline = false;
      notifyListeners();
    } else {
      void probeConnectivity(true);
    }
  });

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void probeConnectivity(true);
      }
    });
  }

  const navConn =
    typeof navigator !== 'undefined'
      ? (navigator as any).connection || (navigator as any).mozConnection || (navigator as any).webkitConnection
      : null;

  if (navConn && typeof navConn.addEventListener === 'function') {
    navConn.addEventListener('change', () => {
      scheduleCellularHandoffReprobes();
    });
  }

  // Initial cellular-safe verification right on boot
  void probeConnectivity(true);
}

export function subscribeConnectivity(listener: ConnectivityListener): () => void {
  ensureConnectivityListeners();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
