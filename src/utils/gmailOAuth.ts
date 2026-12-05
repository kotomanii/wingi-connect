import {
  GoogleAuthProvider,
  User,
  onAuthStateChanged,
  signInWithPopup,
} from 'firebase/auth';
import { auth, ensureAuthPersistence } from '../firebase';

export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';

const gmailProvider = new GoogleAuthProvider();
gmailProvider.addScope(GMAIL_SEND_SCOPE);
gmailProvider.setCustomParameters({
  prompt: 'consent select_account',
  include_granted_scopes: 'true',
});

export interface GmailAuthState {
  connected: boolean;
  email: string | null;
  displayName: string | null;
  accessToken: string | null;
  connectedAt: number | null;
}

// Access token is cached strictly in JS runtime memory (never written to localStorage/sessionStorage)
let cachedGmailAccessToken: string | null = null;
let cachedGmailUser: User | null = null;
let cachedConnectedAt: number | null = null;
let isGmailSigningIn = false;

const listeners = new Set<(state: GmailAuthState) => void>();

function notifyListeners() {
  const snapshot = getGmailAuthState();
  listeners.forEach((cb) => {
    try {
      cb(snapshot);
    } catch (_) {}
  });
}

// Clear cached Gmail access token automatically whenever Firebase Auth signs out
onAuthStateChanged(auth, (user) => {
  if (!user) {
    cachedGmailAccessToken = null;
    cachedGmailUser = null;
    cachedConnectedAt = null;
    notifyListeners();
  } else if (!isGmailSigningIn && !cachedGmailAccessToken) {
    // User is signed into Firebase, but Gmail OAuth scope token is not yet obtained in this memory session
    cachedGmailUser = user;
    notifyListeners();
  }
});

export function getGmailAuthState(): GmailAuthState {
  const isFresh =
    Boolean(cachedGmailAccessToken) &&
    Boolean(cachedConnectedAt) &&
    Date.now() - (cachedConnectedAt || 0) < 55 * 60 * 1000;

  return {
    connected: Boolean(isFresh && cachedGmailAccessToken),
    email: cachedGmailUser?.email || auth.currentUser?.email || null,
    displayName: cachedGmailUser?.displayName || auth.currentUser?.displayName || null,
    accessToken: isFresh ? cachedGmailAccessToken : null,
    connectedAt: isFresh ? cachedConnectedAt : null,
  };
}

export function subscribeGmailAuthState(cb: (state: GmailAuthState) => void): () => void {
  listeners.add(cb);
  cb(getGmailAuthState());
  return () => {
    listeners.delete(cb);
  };
}

export async function connectGmailAccount(): Promise<GmailAuthState> {
  isGmailSigningIn = true;
  try {
    await ensureAuthPersistence();
    const result = await signInWithPopup(auth, gmailProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Google did not return a Gmail access token. Please allow Gmail send permission and retry.');
    }
    cachedGmailAccessToken = credential.accessToken;
    cachedGmailUser = result.user;
    cachedConnectedAt = Date.now();
    notifyListeners();
    return getGmailAuthState();
  } catch (err: any) {
    const code = String(err?.code || '');
    if (code === 'auth/popup-blocked') {
      throw new Error('Popup blocked by your browser. Allow popups for this site or open the app in a standalone tab, then retry.');
    }
    if (code === 'auth/unauthorized-domain') {
      const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
      throw new Error(`Domain "${host}" is not authorized in Firebase Console (Authentication -> Settings -> Authorized domains).`);
    }
    if (code === 'auth/operation-not-allowed') {
      throw new Error('Google Sign-In provider is not enabled in Firebase Console (Authentication -> Sign-in method).');
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Google sign-in popup was closed before finishing.');
    }
    throw err;
  } finally {
    isGmailSigningIn = false;
  }
}

export function clearGmailAccessToken(): void {
  cachedGmailAccessToken = null;
  cachedConnectedAt = null;
  notifyListeners();
}

export function getGmailAccessToken(): string | null {
  const state = getGmailAuthState();
  return state.accessToken;
}
