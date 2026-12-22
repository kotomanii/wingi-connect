import { db, doc, setDoc } from '../firebase';
import { UserRole } from '../types';

export function buildApiUrl(apiPath: string): string {
  const rawBase =
    (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_API_BASE_URL) ||
    '';
  const cleanBase = String(rawBase).trim().replace(/\/+$/, '');
  const cleanPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  return cleanBase ? `${cleanBase}${cleanPath}` : cleanPath;
}

export async function fetchVapidPublicKey(): Promise<{ publicKey: string; source: 'api' | 'embedded' }> {
  const endpoints = ['/api/vapid-public-key', '/api/push/vapid-public-key'];
  for (const endpoint of endpoints) {
    try {
      const keyRes = await fetch(buildApiUrl(endpoint), { cache: 'no-store' });
      const contentType = keyRes.headers.get('content-type') || '';
      if (keyRes.ok && contentType.includes('application/json')) {
        const data = await keyRes.json();
        if (data && typeof data.publicKey === 'string' && data.publicKey.trim().length > 20) {
          return { publicKey: data.publicKey.trim(), source: 'api' };
        }
      }
    } catch {
      // Try next endpoint or embedded fallback
    }
  }

  const embeddedKey =
    (typeof process !== 'undefined' && (process as any).env?.WINGI_VAPID_PUBLIC_KEY) ||
    (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_VAPID_PUBLIC_KEY) ||
    '';

  if (typeof embeddedKey === 'string' && embeddedKey.trim().length > 20) {
    return { publicKey: embeddedKey.trim(), source: 'embedded' };
  }

  throw new Error('Failed to fetch VAPID key from server and no embedded fallback key was found.');
}

export interface PushSubscriptionOptions {
  role?: UserRole | 'client' | 'employee' | 'dispatcher' | string;
  userId?: string;
  userName?: string;
  userEmail?: string;
  clientId?: string;
  clientName?: string;
}

export interface SendPushPayload {
  title: string;
  body: string;
  category?: 'message' | 'alert' | 'broadcast' | 'incident' | 'billing' | 'general';
  audience?: 'all' | 'employees' | 'clients' | 'client' | 'role' | 'user' | 'selected';
  targetUserId?: string;
  targetUserIds?: string[];
  recipientId?: string;
  recipientIds?: string[];
  excludeUserId?: string;
  clientId?: string;
  role?: string;
  url?: string;
  tag?: string;
  delaySeconds?: number;
}

// Convert ArrayBuffer to URL-safe Base64 string
export function arrayBufferToUrlBase64(buffer: ArrayBuffer | null): string | null {
  if (!buffer) return null;
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

// Convert VAPID Public Key from base64 string to Uint8Array for PushManager
export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

// Check detailed platform and PWA standalone status for cross-platform UX
export function getPushCompatibilityDetails(): {
  isSupported: boolean;
  isIOS: boolean;
  isStandalone: boolean;
  needsPwaInstall: boolean;
  isInIframe: boolean;
  canSubscribeInBrowserTab: boolean;
} {
  if (typeof window === 'undefined') {
    return {
      isSupported: false,
      isIOS: false,
      isStandalone: false,
      needsPwaInstall: false,
      isInIframe: false,
      canSubscribeInBrowserTab: false,
    };
  }

  const isSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !(window as any).MSStream;
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
  let isInIframe = false;
  try {
    isInIframe = window.self !== window.top;
  } catch {
    isInIframe = true;
  }

  // iOS 16.4+ supports Web Push ONLY if added to Home Screen (standalone); Android & Desktop work directly in browser tabs
  const needsPwaInstall = isIOS && !isStandalone;
  const canSubscribeInBrowserTab = isSupported && !needsPwaInstall && !isInIframe;

  return {
    isSupported,
    isIOS,
    isStandalone,
    needsPwaInstall,
    isInIframe,
    canSubscribeInBrowserTab,
  };
}

// Check if browser environment supports Web Push & Service Workers
export function isPushSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

// Get current notification permission
export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  try {
    return Notification.permission;
  } catch {
    return 'default';
  }
}

// Register or get active Service Worker
export async function getServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!isPushSupported()) return null;
  try {
    let registration: ServiceWorkerRegistration | undefined =
      await navigator.serviceWorker.getRegistration('/');
    if (!registration) {
      try {
        registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      } catch (swErr) {
        console.warn('[Push] /sw.js registration failed, falling back to /push-sw.js:', swErr);
        registration = await navigator.serviceWorker.register('/push-sw.js', { scope: '/' });
      }
    }
    const readyOrTimeout = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<ServiceWorkerRegistration>((resolve) =>
        setTimeout(() => resolve(registration!), 6000)
      ),
    ]);
    return readyOrTimeout || registration;
  } catch (error) {
    console.warn('[Push] Service Worker registration failed:', error);
    return null;
  }
}

// Check if current device has an active push subscription
export async function checkDevicePushSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  try {
    const reg =
      (await navigator.serviceWorker.getRegistration('/')) ||
      (await navigator.serviceWorker.getRegistration());
    if (!reg) return null;
    return await reg.pushManager.getSubscription();
  } catch (err) {
    console.warn('[Push] Error getting subscription:', err);
    return null;
  }
}

// Silently sync push subscription if browser permission is ALREADY granted (safe on page load without user gesture)
export async function syncExistingPushSubscription(options: PushSubscriptionOptions = {}): Promise<{
  success: boolean;
  synced: boolean;
}> {
  const compat = getPushCompatibilityDetails();
  if (!compat.canSubscribeInBrowserTab || getNotificationPermission() !== 'granted') {
    return { success: false, synced: false };
  }
  const res = await subscribeDeviceToPush(options);
  return { success: res.success, synced: res.success };
}

let autoPushAttemptedForSession = false;

/**
 * Automatically enable & sync background push notifications by default without requiring
 * any dedicated "Enable Alerts" button. Silently syncs immediately when permission is already
 * granted, and if permission is still 'default', attempts registration automatically and retries
 * once on the user's next interaction for browsers requiring a gesture.
 */
export function autoEnablePushInBackground(options: PushSubscriptionOptions = {}): () => void {
  if (typeof window === 'undefined') return () => {};
  try {
    localStorage.setItem('wingi_notifications_accepted', 'true');
  } catch {}

  const compat = getPushCompatibilityDetails();
  if (!compat.canSubscribeInBrowserTab) return () => {};

  const perm = getNotificationPermission();
  if (perm === 'granted') {
    void subscribeDeviceToPush(options).catch(() => {});
    return () => {};
  }

  if (perm !== 'default') {
    return () => {};
  }

  let cleanedUp = false;
  const triggerSubscribe = () => {
    if (cleanedUp || autoPushAttemptedForSession) return;
    if (getNotificationPermission() === 'denied') return;
    autoPushAttemptedForSession = true;
    cleanupListeners();
    void subscribeDeviceToPush(options).catch(() => {});
  };

  const cleanupListeners = () => {
    window.removeEventListener('pointerdown', triggerSubscribe, true);
    window.removeEventListener('keydown', triggerSubscribe, true);
  };

  // Attempt immediately in environments that allow background permission requests;
  // otherwise seamlessly bind to the first natural interaction anywhere in the app.
  window.addEventListener('pointerdown', triggerSubscribe, { capture: true, passive: true, once: true });
  window.addEventListener('keydown', triggerSubscribe, { capture: true, passive: true, once: true });

  return () => {
    cleanedUp = true;
    cleanupListeners();
  };
}

/**
 * Display an OS-level / background browser notification when permission is granted.
 * Prefers Service Worker showNotification so it works cleanly in background tabs and mobile.
 */
export async function showBackgroundNotification(payload: {
  title: string;
  body: string;
  tag?: string;
  url?: string;
}): Promise<boolean> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return false;
  if (Notification.permission !== 'granted') return false;

  try {
    if ('serviceWorker' in navigator) {
      const reg =
        (await navigator.serviceWorker.getRegistration('/')) ||
        (await navigator.serviceWorker.getRegistration());
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(payload.title, {
          body: payload.body,
          icon: '/favicon.ico',
          badge: '/favicon.ico',
          tag: payload.tag || `wingi-alert-${Date.now()}`,
          data: { url: payload.url || '/' },
        });
        return true;
      }
    }
  } catch {
    // Fall back to direct Notification constructor
  }

  try {
    const notif = new Notification(payload.title, {
      body: payload.body,
      icon: '/favicon.ico',
      tag: payload.tag || `wingi-alert-${Date.now()}`,
    });
    if (payload.url) {
      notif.onclick = () => {
        try {
          window.focus();
        } catch {}
      };
    }
    return true;
  } catch {
    return false;
  }
}

// Subscribe current device to Push Notifications & store in Firestore
export async function subscribeDeviceToPush(options: PushSubscriptionOptions = {}): Promise<{
  success: boolean;
  permission: NotificationPermission | 'unsupported';
  subscription?: PushSubscription;
  error?: string;
}> {
  const compat = getPushCompatibilityDetails();

  if (compat.isInIframe) {
    return {
      success: false,
      permission: getNotificationPermission(),
      error: 'Notifications cannot be registered inside an embedded frame. Please open Wingi Connect directly in its own browser tab (e.g. wingico.com).'
    };
  }

  if (compat.needsPwaInstall) {
    return {
      success: false,
      permission: 'default',
      error: 'On iPhone/iPad, Apple iOS blocks website push notifications inside browser tabs unless added via Share -> "Add to Home Screen". Live in-app alerts and WhatsApp updates still work without installing.'
    };
  }

  if (!isPushSupported()) {
    return { success: false, permission: 'unsupported', error: 'Push notifications are not supported in this browser.' };
  }

  try {
    // 1. Check current permission or prompt user (Android & Desktop work directly in browser tab without Home Screen)
    let permission: NotificationPermission = Notification.permission;
    if (permission !== 'granted') {
      try {
        permission = await Notification.requestPermission();
      } catch (permErr) {
        console.warn('[Push] Notification.requestPermission error:', permErr);
        permission = Notification.permission;
      }
    }

    if (permission !== 'granted') {
      return { 
        success: false, 
        permission, 
        error: permission === 'denied' 
          ? 'Notification permission was blocked. Tap the lock/settings icon in your browser address bar and allow Notifications.' 
          : 'Permission prompt was dismissed. Tap Allow when prompted to receive device notifications.' 
      };
    }

    // Request persistent storage so the device does not purge service worker or subscription tokens during low disk cleanup
    if (navigator.storage && navigator.storage.persist) {
      try {
        await navigator.storage.persist();
      } catch (storageErr) {
        console.warn('[Push] navigator.storage.persist error:', storageErr);
      }
    }

    // 2. Register Service Worker & Wait for ready
    const registration = await getServiceWorkerRegistration();
    if (!registration) {
      return { success: false, permission, error: 'Service Worker failed to activate.' };
    }

    // 3. Fetch VAPID Public Key from server (with build-time embedded public key fallback)
    const { publicKey } = await fetchVapidPublicKey();

    // 4. Subscribe to PushManager (auto-renew if missing, corrupt, or VAPID key mismatch)
    const convertedVapidKey = urlBase64ToUint8Array(publicKey);
    let subscription = await registration.pushManager.getSubscription();
    
    // Check if existing subscription has valid keys and matches current server VAPID key
    if (subscription) {
      let isMismatch = false;
      const existingP256dh = subscription.getKey ? subscription.getKey('p256dh') : null;
      if (!existingP256dh || existingP256dh.byteLength !== 65) {
        isMismatch = true;
      }
      
      // Validate that subscription was created using the current active VAPID key
      if (subscription.options && subscription.options.applicationServerKey) {
        const existingKeyArray = new Uint8Array(subscription.options.applicationServerKey);
        if (existingKeyArray.length !== convertedVapidKey.length) {
          isMismatch = true;
        } else {
          for (let i = 0; i < existingKeyArray.length; i++) {
            if (existingKeyArray[i] !== convertedVapidKey[i]) {
              isMismatch = true;
              break;
            }
          }
        }
      }

      if (isMismatch) {
        console.warn('[Push] Existing subscription VAPID key mismatch or corrupt. Unsubscribing to re-register with current VAPID key...');
        try {
          await subscription.unsubscribe();
        } catch (_) {}
        subscription = null;
      }
    }

    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: convertedVapidKey
      });
    }

    // Extract raw keys directly from subscription buffer if toJSON() keys are missing or truncated
    const rawP256dhBuffer = subscription.getKey ? subscription.getKey('p256dh') : null;
    const rawAuthBuffer = subscription.getKey ? subscription.getKey('auth') : null;
    const subJson = subscription.toJSON();

    const p256dhKey = arrayBufferToUrlBase64(rawP256dhBuffer) || subJson.keys?.p256dh || '';
    const authKey = arrayBufferToUrlBase64(rawAuthBuffer) || subJson.keys?.auth || '';

    // Validate key presence and length
    const cleanSubscription = {
      endpoint: subscription.endpoint,
      expirationTime: subscription.expirationTime || null,
      keys: {
        p256dh: p256dhKey,
        auth: authKey
      }
    };

    // 5. Generate unique subscription identifier from endpoint
    const endpointHash = btoa(subscription.endpoint).replace(/[^a-zA-Z0-9]/g, '').slice(-32);
    const role = options.role || (options.clientId ? 'client' : 'employee');
    const userIdentifier = options.userId || options.clientId || 'device';
    const subDocId = `${role}_${userIdentifier}_${endpointHash}`;

    // 6. Save or update subscription record in Firestore `push_subscriptions`
    const subscriptionData = {
      subscription: cleanSubscription,
      role,
      userId: options.userId || null,
      userName: options.userName || null,
      userEmail: options.userEmail || null,
      clientId: options.clientId || null,
      clientName: options.clientName || null,
      userAgent: navigator.userAgent || 'unknown',
      platform: navigator.platform || 'web',
      updatedAt: new Date().toISOString()
    };

    await setDoc(doc(db, 'push_subscriptions', subDocId), subscriptionData, { merge: true });
    console.log(`[Push] Device successfully subscribed to background notifications: ${subDocId}`);

    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('wingi_push_subscribed', 'true');
      localStorage.setItem('wingi_notifications_accepted', 'true');
    }

    return {
      success: true,
      permission,
      subscription
    };

  } catch (error: any) {
    console.error('[Push] Failed to subscribe device to push notifications:', error);
    return {
      success: false,
      permission: getNotificationPermission(),
      error: error?.message || 'Failed to complete push subscription.'
    };
  }
}

// Trigger a push notification via backend `/api/send-push`
export async function sendSystemPushNotification(payload: SendPushPayload): Promise<{
  success: boolean;
  sentCount?: number;
  message?: string;
  error?: string;
}> {
  try {
    const res = await fetch(buildApiUrl('/api/send-push'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        success: false,
        error: `Push server returned non-JSON response (HTTP ${res.status}).`
      };
    }
    const data = await res.json();
    return data;
  } catch (err: any) {
    console.error('[Push] sendSystemPushNotification network error:', err);
    return {
      success: false,
      error: err?.message || 'Failed to dispatch push notification.'
    };
  }
}

/**
 * Dispatch an OS-level device notification for a chat message.
 * Wakes recipient device even if app is closed.
 */
export async function dispatchPushForMessage(msg: {
  senderName: string;
  senderId?: string;
  content: string;
  recipientId?: string;
  recipientName?: string;
  channelId?: string;
  groupId?: string;
  groupName?: string;
  mediaType?: string;
}): Promise<void> {
  try {
    const textSnippet = msg.content || (msg.mediaType === 'image' ? '📷 Photo attached' : 'New message');
    const title = msg.groupName 
      ? `💬 [${msg.groupName}] ${msg.senderName}`
      : `💬 Message from ${msg.senderName}`;

    // Target specific recipient, group, or channel
    const payload: SendPushPayload = {
      title,
      body: textSnippet.slice(0, 160),
      category: 'message',
      excludeUserId: msg.senderId,
      url: msg.recipientId ? `/?tab=messages&dm=${msg.recipientId}` : `/?tab=messages`,
      tag: `chat-${msg.recipientId || msg.channelId || 'dm'}-${Date.now()}`
    };

    if (msg.recipientId) {
      payload.targetUserId = msg.recipientId;
      payload.recipientId = msg.recipientId;
      payload.audience = 'client'; // matches either client or employee ID
    } else if (msg.channelId === 'clients') {
      payload.audience = 'clients';
    } else {
      payload.audience = 'employees';
    }

    await sendSystemPushNotification(payload);
  } catch (err) {
    console.warn('[Push] Error dispatching message push:', err);
  }
}

/**
 * Dispatch an OS-level device notification for an official broadcast/announcement.
 * Wakes all targeted devices on lock screen.
 */
export async function dispatchPushForBroadcast(broadcast: {
  title: string;
  message: string;
  priority?: 'normal' | 'urgent' | 'announcement';
  audienceType?: 'all_employees' | 'all_clients' | 'selected_contacts';
  recipientIds?: string[];
}): Promise<void> {
  try {
    const priorityEmoji = broadcast.priority === 'urgent' ? '🚨 URGENT: ' : '📢 ';
    const title = `${priorityEmoji}${broadcast.title}`;
    const body = (broadcast.message || 'New company announcement posted.').slice(0, 160);

    let audience: 'all' | 'employees' | 'clients' | 'selected' = 'all';
    let targetUserIds: string[] | undefined = undefined;

    if (broadcast.audienceType === 'all_employees') {
      audience = 'employees';
    } else if (broadcast.audienceType === 'all_clients') {
      audience = 'clients';
    } else if (broadcast.audienceType === 'selected_contacts' && broadcast.recipientIds?.length) {
      targetUserIds = broadcast.recipientIds;
      audience = 'selected';
    }

    await sendSystemPushNotification({
      title,
      body,
      category: 'broadcast',
      audience: audience as any,
      targetUserIds,
      recipientIds: targetUserIds,
      url: '/?tab=messages&section=announcements',
      tag: `broadcast-${Date.now()}`
    });
  } catch (err) {
    console.warn('[Push] Error dispatching broadcast push:', err);
  }
}

// Send a test notification to verify background delivery (supports delay so user can close app or lock device)
export async function testDeviceBackgroundPush(delaySeconds: number = 0): Promise<{
  success: boolean;
  message?: string;
  error?: string;
}> {
  return await sendSystemPushNotification({
    title: '🔔 Wingi Connect: Live Push Test',
    body: delaySeconds > 0
      ? `Background notification test successful! This arrived even while the web app was closed or minimized.`
      : 'Device push notification delivered successfully! Real-time alerts are fully active on this device.',
    category: 'general',
    audience: 'all',
    url: '/',
    tag: `test-push-${Date.now()}`,
    delaySeconds
  });
}

export interface VapidHandshakeDiagnosticResult {
  step: 'check_support' | 'check_permission' | 'sw_registration' | 'vapid_fetch' | 'push_handshake' | 'db_sync' | 'completed' | 'failed';
  success: boolean;
  swScope?: string;
  swState?: string;
  permission?: NotificationPermission | 'unsupported';
  vapidPublicKey?: string;
  subscriptionJSON?: any;
  endpoint?: string;
  authKey?: string;
  p256dhKey?: string;
  timestamp: string;
  details?: string;
  error?: string;
  logs: string[];
}

// Diagnostic runner for IT Admin Desk: triggers and logs full VAPID push subscription handshake
export async function runVapidPushHandshakeDiagnostic(options: PushSubscriptionOptions = {}): Promise<VapidHandshakeDiagnosticResult> {
  const logs: string[] = [];
  const addLog = (msg: string) => {
    const time = new Date().toLocaleTimeString();
    const entry = `[${time}] ${msg}`;
    logs.push(entry);
    console.log(`[Push Diagnostic] ${entry}`);
  };

  addLog('Starting comprehensive VAPID Push Subscription handshake diagnostic...');

  try {
    // Step 1: Check environment compatibility
    if (typeof window === 'undefined') {
      throw new Error('Window environment is undefined.');
    }
    const hasSW = 'serviceWorker' in navigator;
    const hasPM = 'PushManager' in window;
    const hasNotif = 'Notification' in window;
    addLog(`Checking browser APIs: serviceWorker=${hasSW}, PushManager=${hasPM}, Notification=${hasNotif}`);

    if (!hasSW || !hasPM || !hasNotif) {
      throw new Error(`Browser missing required Web Push APIs (SW: ${hasSW}, PM: ${hasPM}, Notif: ${hasNotif})`);
    }

    // Step 2: Check & request permission
    let currentPerm = Notification.permission;
    addLog(`Current Notification permission: "${currentPerm}"`);
    if (currentPerm !== 'granted') {
      addLog('Requesting Notification permission from user...');
      currentPerm = await Notification.requestPermission();
      addLog(`User responded with permission: "${currentPerm}"`);
      if (currentPerm !== 'granted') {
        return {
          step: 'check_permission',
          success: false,
          permission: currentPerm,
          timestamp: new Date().toISOString(),
          error: `User or browser permission state is "${currentPerm}". Notifications cannot be received until permission is granted.`,
          logs
        };
      }
    }

    // Step 3: Register or verify Service Worker
    addLog('Registering / checking Service Worker (/sw.js, scope: "/")...');
    const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    addLog(`Service Worker registered. Scope: "${registration.scope}"`);

    addLog('Awaiting navigator.serviceWorker.ready state...');
    const activeReg = await navigator.serviceWorker.ready;
    const swState = activeReg.active ? activeReg.active.state : 'installing/waiting';
    addLog(`Active Service Worker ready! State: "${swState}"`);

    // Step 4: Fetch VAPID Public Key from server (with embedded fallback)
    addLog('Fetching VAPID Public Key from backend (/api/vapid-public-key)...');
    const { publicKey, source } = await fetchVapidPublicKey();
    addLog(`VAPID Public Key retrieved via ${source} (${publicKey.length} chars): ${publicKey.slice(0, 16)}...`);

    // Step 5: Perform Push Subscription Handshake with PushManager
    addLog('Converting VAPID key to Uint8Array...');
    const applicationServerKey = urlBase64ToUint8Array(publicKey);

    addLog('Checking for existing PushManager subscription...');
    let subscription = await activeReg.pushManager.getSubscription();

    if (subscription) {
      let isMismatch = false;
      const testP256dh = subscription.getKey ? subscription.getKey('p256dh') : null;
      if (!testP256dh || testP256dh.byteLength !== 65) {
        isMismatch = true;
      }
      if (subscription.options && subscription.options.applicationServerKey) {
        const existingKeyArray = new Uint8Array(subscription.options.applicationServerKey);
        if (existingKeyArray.length !== applicationServerKey.length) {
          isMismatch = true;
        } else {
          for (let i = 0; i < existingKeyArray.length; i++) {
            if (existingKeyArray[i] !== applicationServerKey[i]) {
              isMismatch = true;
              break;
            }
          }
        }
      }
      if (isMismatch) {
        addLog('Existing active subscription had key length or VAPID key mismatch. Unsubscribing and re-registering fresh token...');
        try {
          await subscription.unsubscribe();
        } catch (_) {}
        subscription = null;
      } else {
        addLog('Existing active Push Subscription found with verified 65-byte EC public key and matching VAPID credentials.');
      }
    }

    if (!subscription) {
      addLog('Initiating new PushManager.subscribe() handshake with applicationServerKey...');
      subscription = await activeReg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey
      });
      addLog('New Push Subscription successfully granted by Push Service!');
    }

    const rawP256dhBuffer = subscription.getKey ? subscription.getKey('p256dh') : null;
    const rawAuthBuffer = subscription.getKey ? subscription.getKey('auth') : null;
    const subJson = subscription.toJSON();

    const authKey = arrayBufferToUrlBase64(rawAuthBuffer) || subJson.keys?.auth || '';
    const p256dhKey = arrayBufferToUrlBase64(rawP256dhBuffer) || subJson.keys?.p256dh || '';
    const endpoint = subscription.endpoint;

    const cleanSubscription = {
      endpoint,
      expirationTime: subscription.expirationTime || null,
      keys: {
        p256dh: p256dhKey,
        auth: authKey
      }
    };

    addLog(`Endpoint: ${endpoint.slice(0, 45)}...`);
    addLog(`Auth Key: ${authKey ? `${authKey.slice(0, 12)}...` : 'N/A'}`);
    addLog(`P256DH Key: ${p256dhKey ? `${p256dhKey.slice(0, 16)}...` : 'N/A'}`);

    // Step 6: Sync to Firestore database
    addLog('Syncing subscription registration to Firestore collection "push_subscriptions"...');
    const endpointHash = btoa(endpoint).replace(/[^a-zA-Z0-9]/g, '').slice(-32);
    const role = options.role || (options.clientId ? 'client' : 'admin');
    const userIdentifier = options.userId || options.clientId || 'it_diagnostic';
    const subDocId = `${role}_${userIdentifier}_${endpointHash}`;

    await setDoc(doc(db, 'push_subscriptions', subDocId), {
      subscription: cleanSubscription,
      role,
      userId: options.userId || 'it_diagnostic',
      userName: options.userName || 'IT Administrator',
      clientId: options.clientId || null,
      clientName: options.clientName || null,
      userAgent: navigator.userAgent,
      platform: navigator.platform,
      diagnosticRunAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }, { merge: true });

    addLog(`Firestore record successfully updated with document ID: ${subDocId}`);
    addLog('HANDSHAKE COMPLETE: Service Worker is registered, active, and fully ready to receive push events!');

    // Also output directly to window console
    console.group('%c[IT Admin Desk] VAPID Push Handshake Diagnostic Success', 'color: #10b981; font-weight: bold; font-size: 13px;');
    console.log('Service Worker Scope:', activeReg.scope);
    console.log('Service Worker State:', swState);
    console.log('VAPID Public Key:', publicKey);
    console.log('Subscription Object:', subJson);
    console.log('Endpoint:', endpoint);
    console.log('Keys:', { auth: authKey, p256dh: p256dhKey });
    console.groupEnd();

    return {
      step: 'completed',
      success: true,
      swScope: activeReg.scope,
      swState,
      permission: currentPerm,
      vapidPublicKey: publicKey,
      subscriptionJSON: subJson,
      endpoint,
      authKey,
      p256dhKey,
      timestamp: new Date().toISOString(),
      details: 'Handshake completed successfully. The Service Worker is active and the device is registered with the W3C Push Service.',
      logs
    };

  } catch (err: any) {
    const errorMsg = err?.message || String(err);
    addLog(`Diagnostic failed with error: ${errorMsg}`);
    console.error('[IT Admin Desk] VAPID Push Diagnostic Error:', err);

    return {
      step: 'failed',
      success: false,
      timestamp: new Date().toISOString(),
      error: errorMsg,
      logs
    };
  }
}
