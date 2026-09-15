import { db, doc, setDoc } from '../firebase';

export interface PushSubscriptionOptions {
  role?: 'employee' | 'admin' | 'technician' | 'dispatcher' | 'accountant' | 'client';
  userId?: string;
  userName?: string;
  clientId?: string;
  clientName?: string;
}

export interface SendPushPayload {
  title: string;
  body: string;
  category?: 'message' | 'alert' | 'broadcast' | 'incident' | 'billing' | 'general';
  audience?: 'all' | 'employees' | 'clients' | 'client' | 'role';
  clientId?: string;
  role?: string;
  url?: string;
  tag?: string;
  delaySeconds?: number;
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
    const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    await navigator.serviceWorker.ready;
    return registration;
  } catch (error) {
    console.warn('[Push] Service Worker registration failed:', error);
    return null;
  }
}

// Check if current device has an active push subscription
export async function checkDevicePushSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.ready;
    return await reg.pushManager.getSubscription();
  } catch (err) {
    console.warn('[Push] Error getting subscription:', err);
    return null;
  }
}

// Subscribe current device to Push Notifications & store in Firestore
export async function subscribeDeviceToPush(options: PushSubscriptionOptions = {}): Promise<{
  success: boolean;
  permission: NotificationPermission | 'unsupported';
  subscription?: PushSubscription;
  error?: string;
}> {
  if (!isPushSupported()) {
    return { success: false, permission: 'unsupported', error: 'Push notifications are not supported in this browser.' };
  }

  try {
    // 1. Request Browser Notification Permission
    let permission = Notification.permission;
    if (permission !== 'granted') {
      permission = await Notification.requestPermission();
    }

    if (permission !== 'granted') {
      return { success: false, permission, error: 'Notification permission was not granted by user.' };
    }

    // 2. Register Service Worker & Wait for ready
    const registration = await getServiceWorkerRegistration();
    if (!registration) {
      return { success: false, permission, error: 'Service Worker failed to activate.' };
    }

    // 3. Fetch VAPID Public Key from server
    const keyRes = await fetch('/api/vapid-public-key');
    if (!keyRes.ok) {
      throw new Error(`Failed to fetch VAPID key: ${keyRes.statusText}`);
    }
    const { publicKey } = await keyRes.json();
    if (!publicKey) {
      throw new Error('VAPID public key was empty from server.');
    }

    // 4. Subscribe to PushManager
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      const convertedVapidKey = urlBase64ToUint8Array(publicKey);
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: convertedVapidKey
      });
    }

    // 5. Generate unique subscription identifier from endpoint
    const endpointHash = btoa(subscription.endpoint).replace(/[^a-zA-Z0-9]/g, '').slice(-32);
    const role = options.role || (options.clientId ? 'client' : 'employee');
    const userIdentifier = options.userId || options.clientId || 'device';
    const subDocId = `${role}_${userIdentifier}_${endpointHash}`;

    // 6. Save or update subscription record in Firestore `push_subscriptions`
    const subscriptionData = {
      subscription: subscription.toJSON(),
      role,
      userId: options.userId || null,
      userName: options.userName || null,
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
    const res = await fetch('/api/send-push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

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
