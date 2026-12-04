import { db, collection, addDoc, doc, setDoc, updateDoc, getDoc } from '../firebase';
import { QrScanLog, ClientActivityLog, ClientSessionPresence, PortalLoginAttempt } from '../types';

let cachedClientIp: string | null = null;

/**
 * Lightweight public IP resolver with quick 1.2s timeout fallback
 */
export async function fetchClientIpAddress(): Promise<string> {
  if (cachedClientIp) return cachedClientIp;
  if (typeof window === 'undefined') return '127.0.0.1 (Server)';
  
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1200);
    const res = await fetch('https://api.ipify.org?format=json', { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const data = await res.json();
      if (data && data.ip) {
        cachedClientIp = String(data.ip).trim();
        return cachedClientIp;
      }
    }
  } catch (e) {
    // Non-blocking timeout / network fallback
  }

  try {
    const controller2 = new AbortController();
    const timer2 = setTimeout(() => controller2.abort(), 1000);
    const res2 = await fetch('https://ipapi.co/json/', { signal: controller2.signal });
    clearTimeout(timer2);
    if (res2.ok) {
      const data2 = await res2.json();
      if (data2 && data2.ip) {
        cachedClientIp = String(data2.ip).trim();
        return cachedClientIp;
      }
    }
  } catch (e2) {
    // Non-blocking
  }

  return 'Local / Client IP';
}

export interface DeviceInfo {
  deviceType: string;
  deviceModel: string;
  browser: string;
  userAgent: string;
  screenResolution: string;
  platform: 'mobile' | 'tablet' | 'desktop';
}

export interface LocationInfo {
  latitude?: number;
  longitude?: number;
  accuracy?: number;
  approxLocation?: string;
  timezone: string;
  locale: string;
}

/**
 * Parses user agent & screen to determine accurate device model, OS, and browser
 */
export function detectDeviceInfo(): DeviceInfo {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      deviceType: 'Unknown Device',
      deviceModel: 'Server / Node Environment',
      browser: 'Unknown',
      userAgent: '',
      screenResolution: '1920x1080',
      platform: 'desktop'
    };
  }

  const ua = navigator.userAgent || '';
  const screen = window.screen;
  const screenResolution = `${screen.width}x${screen.height} (${screen.colorDepth || 24}bit)`;

  let platform: 'mobile' | 'tablet' | 'desktop' = 'desktop';
  let deviceType = 'Desktop PC';
  let deviceModel = 'Personal Computer';
  let browser = 'Web Browser';

  // 1. Check Tablet
  const isIPad = /iPad/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroidTablet = /Android/i.test(ua) && !/Mobile/i.test(ua);

  if (isIPad) {
    platform = 'tablet';
    deviceType = 'Apple iPad';
    deviceModel = 'Apple iPad (iPadOS)';
  } else if (isAndroidTablet) {
    platform = 'tablet';
    deviceType = 'Android Tablet';
    deviceModel = 'Android Tablet Device';
  }
  // 2. Check Mobile
  else if (/iPhone/i.test(ua)) {
    platform = 'mobile';
    deviceType = 'Apple iPhone';
    
    // Attempt to distinguish iPhone models by screen height / aspect ratio
    const h = Math.max(screen.width, screen.height);
    const w = Math.min(screen.width, screen.height);
    const ratio = window.devicePixelRatio || 1;

    if (h === 932 && w === 430) {
      deviceModel = 'Apple iPhone 15 Pro Max / 14 Pro Max';
    } else if (h === 852 && w === 393) {
      deviceModel = 'Apple iPhone 15 / 15 Pro / 14 Pro';
    } else if (h === 844 && w === 390) {
      deviceModel = 'Apple iPhone 14 / 13 / 12';
    } else if (h === 926 && w === 428) {
      deviceModel = 'Apple iPhone 13 Pro Max / 12 Pro Max';
    } else if (h === 812 && w === 375) {
      deviceModel = 'Apple iPhone 13 mini / 12 mini / X / XS';
    } else if (h === 896 && w === 414) {
      deviceModel = 'Apple iPhone 11 Pro Max / XS Max / XR';
    } else {
      deviceModel = `Apple iPhone (iOS ${getIOSVersion(ua) || 'Mobile'})`;
    }
  } else if (/Android/i.test(ua)) {
    platform = 'mobile';
    deviceType = 'Android Smartphone';
    
    // Extract Android Model name if present in UA (e.g. "SM-G998B", "Pixel 7")
    const match = ua.match(/Android [^;]+; ([^;)]+)\)/);
    if (match && match[1]) {
      const rawModel = match[1].replace(/Build\/.*/, '').trim();
      deviceModel = `${rawModel} (Android ${getAndroidVersion(ua) || ''})`.trim();
    } else {
      deviceModel = `Android Smartphone (v${getAndroidVersion(ua) || 'Mobile'})`;
    }
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    platform = 'desktop';
    deviceType = 'Apple Mac';
    deviceModel = 'Apple Mac Desktop / MacBook (macOS)';
  } else if (/Windows NT/i.test(ua)) {
    platform = 'desktop';
    deviceType = 'Windows PC';
    deviceModel = 'Windows Workstation / Laptop (PC)';
  } else if (/Linux/i.test(ua)) {
    platform = 'desktop';
    deviceType = 'Linux Desktop';
    deviceModel = 'Linux Workstation';
  }

  // Detect Browser
  if (/CriOS/i.test(ua)) {
    browser = 'Chrome on iOS';
  } else if (/FxiOS/i.test(ua)) {
    browser = 'Firefox on iOS';
  } else if (/EdgiOS|EdgA|Edge/i.test(ua)) {
    browser = 'Microsoft Edge';
  } else if (/SamsungBrowser/i.test(ua)) {
    browser = 'Samsung Internet';
  } else if (/Chrome/i.test(ua) && !/Edge|OPR/i.test(ua)) {
    const vMatch = ua.match(/Chrome\/(\d+)/);
    browser = `Google Chrome ${vMatch ? vMatch[1] : ''}`.trim();
  } else if (/Safari/i.test(ua) && !/Chrome/i.test(ua)) {
    const vMatch = ua.match(/Version\/(\d+)/);
    browser = `Apple Safari ${vMatch ? vMatch[1] : ''}`.trim();
  } else if (/Firefox/i.test(ua)) {
    const vMatch = ua.match(/Firefox\/(\d+)/);
    browser = `Mozilla Firefox ${vMatch ? vMatch[1] : ''}`.trim();
  }

  return {
    deviceType,
    deviceModel,
    browser,
    userAgent: ua,
    screenResolution,
    platform
  };
}

function getIOSVersion(ua: string): string | null {
  const match = ua.match(/OS (\d+[_\d]*)/);
  return match ? match[1].replace(/_/g, '.') : null;
}

function getAndroidVersion(ua: string): string | null {
  const match = ua.match(/Android (\d+(\.\d+)?)/);
  return match ? match[1] : null;
}

/**
 * Retrieves location context including timezone, locale, and geolocation if accessible
 */
export async function getDeviceLocationInfo(facilityLocation?: string): Promise<LocationInfo> {
  const timezone = typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'Asia/Dubai';
  const locale = typeof navigator !== 'undefined' ? navigator.language : 'en-AE';
  
  // Default approximate location
  let approxLocation = facilityLocation || 'Al Ain, Abu Dhabi, United Arab Emirates';
  let latitude: number | undefined = undefined;
  let longitude: number | undefined = undefined;
  let accuracy: number | undefined = undefined;

  // Attempt non-blocking Geolocation if available
  if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
    try {
      const position = await new Promise<GeolocationPosition | null>((resolve) => {
        const timeout = setTimeout(() => resolve(null), 1200); // quick timeout so page render is never delayed
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            clearTimeout(timeout);
            resolve(pos);
          },
          () => {
            clearTimeout(timeout);
            resolve(null);
          },
          { enableHighAccuracy: false, timeout: 1000, maximumAge: 600000 }
        );
      });

      if (position) {
        latitude = Number(position.coords.latitude.toFixed(5));
        longitude = Number(position.coords.longitude.toFixed(5));
        accuracy = Math.round(position.coords.accuracy);
        approxLocation = `GPS (${latitude}, ${longitude}) • ${facilityLocation || 'Al Ain, UAE'}`;
      }
    } catch (e) {
      // Ignored: fallback to facility location
    }
  }

  const locInfo: LocationInfo = {
    approxLocation,
    timezone,
    locale
  };
  if (typeof latitude === 'number') locInfo.latitude = latitude;
  if (typeof longitude === 'number') locInfo.longitude = longitude;
  if (typeof accuracy === 'number') locInfo.accuracy = accuracy;
  return locInfo;
}

/**
 * Records an official QR scan event for the IT Desk
 */
export async function recordQrScanAudit(payload: {
  clientId: string;
  clientName: string;
  branchName?: string;
  clientLocation?: string;
  certificateId?: string;
  serviceDate?: string;
  inspectorType?: string;
}): Promise<QrScanLog | null> {
  try {
    const deviceInfo = detectDeviceInfo();
    const locationInfo = await getDeviceLocationInfo(payload.clientLocation);
    const now = new Date().toISOString();

    const scanRecord: Omit<QrScanLog, 'id'> = {
      clientId: payload.clientId,
      clientName: payload.clientName,
      branchName: payload.branchName || '',
      clientLocation: payload.clientLocation || '',
      certificateId: payload.certificateId || '',
      serviceDate: payload.serviceDate || now.split('T')[0],
      scannedAt: now,
      deviceType: deviceInfo.deviceType,
      deviceModel: deviceInfo.deviceModel,
      browser: deviceInfo.browser,
      userAgent: deviceInfo.userAgent,
      screenResolution: deviceInfo.screenResolution,
      platform: deviceInfo.platform,
      locationInfo,
      inspectorType: payload.inspectorType || 'Municipal Inspector / QR Scan Visitor',
      verifiedStatus: 'valid'
    };

    // 1. Write to qr_scan_logs collection
    const qrLogsRef = collection(db, 'qr_scan_logs');
    const docRef = await addDoc(qrLogsRef, scanRecord);

    // 2. Write to unified it_activity_logs collection
    const activityLogsRef = collection(db, 'it_activity_logs');
    await addDoc(activityLogsRef, {
      clientId: payload.clientId,
      clientName: payload.clientName,
      action: 'qr_scan',
      actionTitle: `QR Code Scanned (${deviceInfo.deviceType})`,
      actionDetails: `Municipal QR verification code was scanned from ${deviceInfo.deviceModel} in ${locationInfo.approxLocation}. Verified certificate #${payload.certificateId || 'LATEST'}.`,
      timestamp: now,
      deviceInfo: {
        deviceType: deviceInfo.deviceType,
        deviceModel: deviceInfo.deviceModel,
        browser: deviceInfo.browser,
        platform: deviceInfo.platform
      },
      location: locationInfo.approxLocation
    });

    // 3. Update client summary telemetry document in Firestore
    try {
      const clientTelemetryRef = doc(db, 'client_telemetry', payload.clientId);
      const existingDoc: any = await getDoc(clientTelemetryRef);
      const isExists = existingDoc && (typeof existingDoc.exists === 'function' ? existingDoc.exists() : Boolean(existingDoc.exists));
      const currentCount = isExists && typeof existingDoc?.data === 'function' ? (existingDoc.data()?.totalScansCount || 0) : 0;

      await setDoc(clientTelemetryRef, {
        clientId: payload.clientId,
        clientName: payload.clientName,
        branchName: payload.branchName || '',
        location: payload.clientLocation || '',
        lastScannedAt: now,
        lastScannedDevice: deviceInfo.deviceModel,
        lastScannedBrowser: deviceInfo.browser,
        lastScannedLocation: locationInfo.approxLocation,
        totalScansCount: currentCount + 1,
        lastActive: now,
        updatedAt: now
      }, { merge: true });
    } catch (telemetryErr) {
      console.warn('Telemetry summary update warning:', telemetryErr);
    }

    return { id: docRef.id, ...scanRecord };
  } catch (err) {
    console.error('Error logging QR scan audit to IT Desk:', err);
    return null;
  }
}

/**
 * Records a client user action (e.g. login, logout, service request, pdf download)
 */
export async function recordClientActivity(payload: {
  clientId: string;
  clientName: string;
  action: 'login' | 'logout' | 'qr_scan' | 'view_certificate' | 'download_pdf' | 'request_service' | 'signed_document' | 'viewed_photos' | 'updated_profile' | 'other';
  actionTitle: string;
  actionDetails: string;
  location?: string;
}): Promise<void> {
  try {
    const deviceInfo = detectDeviceInfo();
    const now = new Date().toISOString();

    const activityLogsRef = collection(db, 'it_activity_logs');
    await addDoc(activityLogsRef, {
      clientId: payload.clientId,
      clientName: payload.clientName,
      action: payload.action,
      actionTitle: payload.actionTitle,
      actionDetails: payload.actionDetails,
      timestamp: now,
      deviceInfo: {
        deviceType: deviceInfo.deviceType,
        deviceModel: deviceInfo.deviceModel,
        browser: deviceInfo.browser,
        platform: deviceInfo.platform
      },
      location: payload.location || 'Al Ain, UAE'
    });

    // If login or logout, record presence in online_presence and client_presence
    if (payload.action === 'login' || payload.action === 'logout') {
      const presenceDocRef = doc(db, 'client_presence', payload.clientId);
      const isOnline = payload.action === 'login';

      await setDoc(presenceDocRef, {
        clientId: payload.clientId,
        clientName: payload.clientName,
        status: isOnline ? 'online' : 'offline',
        ...(isOnline ? { loginAt: now } : { logoutAt: now }),
        lastActive: now,
        currentActivity: isOnline ? 'Client Logged In to Portal' : 'Logged Out / Offline',
        deviceType: deviceInfo.deviceType,
        deviceModel: deviceInfo.deviceModel,
        browser: deviceInfo.browser,
        approxLocation: payload.location || 'Al Ain, UAE'
      }, { merge: true });
    }
  } catch (err) {
    console.warn('Error recording client activity:', err);
  }
}

/**
 * Updates client presence heartbeat session
 */
export async function updateClientPresenceSession(
  clientId: string,
  clientName: string,
  clientPhone?: string,
  status: 'online' | 'idle' | 'offline' = 'online',
  currentActivity: string = 'Active on portal'
): Promise<void> {
  try {
    const deviceInfo = detectDeviceInfo();
    const now = new Date().toISOString();
    const presenceDocRef = doc(db, 'client_presence', clientId);

    await setDoc(presenceDocRef, {
      clientId,
      clientName,
      status,
      lastActive: now,
      currentActivity,
      deviceType: deviceInfo.deviceType,
      deviceModel: deviceInfo.deviceModel,
      browser: deviceInfo.browser,
      approxLocation: 'Al Ain, UAE'
    }, { merge: true });
  } catch (e) {
    // Non-blocking
  }
}

/**
 * Records client logging out / becoming offline
 */
export async function recordClientLogoutSession(
  clientId: string,
  clientName: string,
  reason: string = 'Session closed'
): Promise<void> {
  try {
    const now = new Date().toISOString();
    const presenceDocRef = doc(db, 'client_presence', clientId);

    await setDoc(presenceDocRef, {
      clientId,
      clientName,
      status: 'offline',
      logoutAt: now,
      lastActive: now,
      currentActivity: reason
    }, { merge: true });

    await recordClientActivity({
      clientId,
      clientName,
      action: 'logout',
      actionTitle: 'Client Signed Out / Became Offline',
      actionDetails: `${clientName} ended session: ${reason}`
    });
  } catch (e) {
    // Non-blocking
  }
}

/**
 * Lightweight Telemetry: Logs timestamp and IP address of each login attempt for connection troubleshooting
 */
export async function recordPortalLoginAttempt(payload: {
  loginMethod: 'unique_link' | 'credentials';
  identifierAttempted: string;
  matchedClientId?: string;
  clientName?: string;
  status: 'SUCCESS' | 'FAILED';
  failureReason?: string;
  ipAddress?: string;
}): Promise<PortalLoginAttempt> {
  const deviceInfo = detectDeviceInfo();
  const timestamp = new Date().toISOString();
  const ipAddress = payload.ipAddress || await fetchClientIpAddress();

  const attemptRecord: PortalLoginAttempt = {
    timestamp,
    ipAddress,
    loginMethod: payload.loginMethod,
    identifierAttempted: payload.identifierAttempted,
    ...(payload.matchedClientId ? { matchedClientId: payload.matchedClientId } : {}),
    ...(payload.clientName ? { clientName: payload.clientName } : {}),
    status: payload.status,
    ...(payload.failureReason ? { failureReason: payload.failureReason } : {}),
    deviceInfo: {
      deviceType: deviceInfo.deviceType,
      deviceModel: deviceInfo.deviceModel,
      browser: deviceInfo.browser,
      platform: deviceInfo.platform,
      userAgent: deviceInfo.userAgent
    }
  };

  // 1. Write to Firestore portal_login_attempts
  try {
    const collRef = collection(db, 'portal_login_attempts');
    await addDoc(collRef, attemptRecord);
  } catch (err) {
    console.warn('Firestore portal_login_attempts log warning:', err);
  }

  // 2. Also record in unified IT activity log
  try {
    const activityLogsRef = collection(db, 'it_activity_logs');
    const isSuccess = payload.status === 'SUCCESS';
    await addDoc(activityLogsRef, {
      clientId: payload.matchedClientId || payload.identifierAttempted,
      clientName: payload.clientName || `Attempt: ${payload.identifierAttempted}`,
      action: isSuccess ? 'login' : 'other',
      actionTitle: isSuccess 
        ? `Client Portal Login (${payload.loginMethod === 'unique_link' ? 'Unique Link' : 'Credentials'})`
        : `Failed Portal Login Attempt (${payload.identifierAttempted})`,
      actionDetails: isSuccess
        ? `Logged in via ${payload.loginMethod === 'unique_link' ? 'Direct Unique Link' : 'Name/ID & Passcode'}. IP: ${ipAddress} | Device: ${deviceInfo.deviceModel}`
        : `Login failed for [${payload.identifierAttempted}]: ${payload.failureReason || 'Invalid credentials'}. IP: ${ipAddress}`,
      timestamp,
      deviceInfo: {
        deviceType: deviceInfo.deviceType,
        deviceModel: deviceInfo.deviceModel,
        browser: deviceInfo.browser,
        platform: deviceInfo.platform
      },
      location: `IP: ${ipAddress} • Al Ain, UAE`
    });
  } catch (err) {
    console.warn('Firestore it_activity_logs login attempt warning:', err);
  }

  // 3. Keep in localStorage for fast local troubleshooting
  if (typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem('wingi_portal_login_attempts');
      const list: PortalLoginAttempt[] = stored ? JSON.parse(stored) : [];
      list.unshift(attemptRecord);
      if (list.length > 50) list.pop(); // keep last 50
      localStorage.setItem('wingi_portal_login_attempts', JSON.stringify(list));
    } catch (e) {
      // ignore
    }
  }

  return attemptRecord;
}
