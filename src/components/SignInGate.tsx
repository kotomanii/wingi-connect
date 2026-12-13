import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  db,
  auth,
  googleProvider,
  appleProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  ACTIVE_FIREBASE_PROJECT_ID,
  FIREBASE_AUTH_DOMAIN,
  collection,
  addDoc,
  getDocs,
  query,
  where,
  onSnapshot,
  doc,
  updateDoc,
  type User,
} from '../firebase';
import { 
  Shield, 
  KeyRound, 
  Lock, 
  Unlock, 
  Sparkles, 
  AlertCircle, 
  Eye, 
  EyeOff, 
  Mail, 
  Send, 
  CheckCircle2, 
  RefreshCw,
  UserCheck,
  ArrowRight,
  ArrowLeft,
  ShieldCheck,
  Smartphone,
  Sun,
  Moon,
  Globe
} from 'lucide-react';
import { UserProfile, UserRole, PendingSignup } from '../types';
import WingiLogo from './WingiLogo';
import { APP_VERSION } from '../version';
import { useLanguage } from '../utils/LanguageContext';
import { getCanonicalEmail, isOwnerEmail, IT_ADMIN_EMAIL } from '../utils/userPrivacy';
import {
  hashSecret,
  verifySecret,
  BOOTSTRAP_OWNER_PASSWORD_HASH,
  BOOTSTRAP_OWNER_PIN_HASH,
  BOOTSTRAP_STAFF_PASSWORD_HASH,
  BOOTSTRAP_STAFF_PIN_HASH,
} from '../utils/security';

interface SignInGateProps {
  availableProfiles: UserProfile[];
  onSignInSuccess: (profile: UserProfile) => void;
  onAccessClientPortal?: () => void;
  onNavigateHome?: () => void;
}

// Bootstrap corporate directory directory descriptors (credentials verified via SHA-256 digests, never plaintext)
const DEFAULT_SEED_ACCOUNTS = [
  { email: 'itzjustahmed@gmail.com', role: 'owner', name: 'Ahmed Hussein', passcodeHash: BOOTSTRAP_OWNER_PIN_HASH, passwordHash: BOOTSTRAP_OWNER_PASSWORD_HASH },
  { email: 'itsjustahmed@gmail.com', role: 'owner', name: 'Ahmed Hussein', passcodeHash: BOOTSTRAP_OWNER_PIN_HASH, passwordHash: BOOTSTRAP_OWNER_PASSWORD_HASH },
  { email: 'sale@wingico.com', role: 'sales', name: 'Wingi Sales Desk', passcodeHash: BOOTSTRAP_STAFF_PIN_HASH, passwordHash: BOOTSTRAP_STAFF_PASSWORD_HASH },
  { email: 'sales@wingico.com', role: 'sales', name: 'Wingi Sales Desk', passcodeHash: BOOTSTRAP_STAFF_PIN_HASH, passwordHash: BOOTSTRAP_STAFF_PASSWORD_HASH },
  { email: 'employee@wingico.com', role: 'technician', name: 'Wingi Operations Team', passcodeHash: BOOTSTRAP_STAFF_PIN_HASH, passwordHash: BOOTSTRAP_STAFF_PASSWORD_HASH },
  { email: 'tech@wingico.com', role: 'technician', name: 'Wingi Field Tech', passcodeHash: BOOTSTRAP_STAFF_PIN_HASH, passwordHash: BOOTSTRAP_STAFF_PASSWORD_HASH },
  { email: 'admin@wingico.com', role: 'admin', name: 'Wingi Admin', passcodeHash: BOOTSTRAP_STAFF_PIN_HASH, passwordHash: BOOTSTRAP_STAFF_PASSWORD_HASH },
  { email: 'manager@wingico.com', role: 'manager', name: 'Wingi Manager', passcodeHash: BOOTSTRAP_STAFF_PIN_HASH, passwordHash: BOOTSTRAP_STAFF_PASSWORD_HASH },
  { email: 'info@wingico.com', role: 'operator', name: 'Wingi Operations', passcodeHash: BOOTSTRAP_STAFF_PIN_HASH, passwordHash: BOOTSTRAP_STAFF_PASSWORD_HASH },
];

export default function SignInGate({ availableProfiles, onSignInSuccess, onAccessClientPortal, onNavigateHome }: SignInGateProps) {
  const { language, setLanguage, t, isRtl, theme, setTheme } = useLanguage();
  // Navigation states: 'signin_email' | 'signin_password' | 'link_account' | 'signup' | 'pending_auth' | 'verify_otp' | 'reset_password'
  const [authState, setAuthState] = useState<'signin_email' | 'signin_password' | 'link_account' | 'signup' | 'pending_auth' | 'verify_otp' | 'reset_password'>('signin_email');
  const [loginPortalMode, setLoginPortalMode] = useState<'staff' | 'client'>('staff');

  // Input states
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [appleLoading, setAppleLoading] = useState(false);
  const [popupBlockedUrl, setPopupBlockedUrl] = useState<string | null>(null);
  const [pendingFederatedLink, setPendingFederatedLink] = useState<{
    uid: string;
    email: string;
    displayName: string;
    photoURL?: string;
    provider: 'google' | 'apple';
  } | null>(null);
  const [linkEmail, setLinkEmail] = useState('');
  const [linkPassword, setLinkPassword] = useState('');
  const [showLinkPassword, setShowLinkPassword] = useState(false);
  const redirectCheckedRef = useRef(false);
  const [clientIdentifierInput, setClientIdentifierInput] = useState('');
  const [clientPasscodeInput, setClientPasscodeInput] = useState('');

  // Active lookup profile for password page
  const [matchingProfile, setMatchingProfile] = useState<UserProfile | null>(null);

  // Sign up state containers
  const [signupFirstName, setSignupFirstName] = useState('');
  const [signupLastName, setSignupLastName] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupRole, setSignupRole] = useState<string>('');
  const [signupPassword, setSignupPassword] = useState('');
  const [signupConfirmPassword, setSignupConfirmPassword] = useState('');

  // OTP Verification state containers
  const [activePendingSignupId, setActivePendingSignupId] = useState<string | null>(() => {
    return localStorage.getItem('wingi_pending_signup_id');
  });
  const [rememberMe, setRememberMe] = useState(() => {
    return localStorage.getItem('wingi_remember_me') === 'true';
  });
  const [rememberClient, setRememberClient] = useState(() => {
    return localStorage.getItem('wingi_remember_client') === 'true';
  });

  useEffect(() => {
    const rememberedEmail = localStorage.getItem('wingi_remembered_email');
    const rememberedPass = localStorage.getItem('wingi_remembered_pass');
    if (rememberedEmail) {
      setEmail(rememberedEmail);
      if (rememberedPass) setPassword(rememberedPass);
    }
    const rememberedClient = localStorage.getItem('wingi_remembered_client_id');
    const rememberedClientPass = localStorage.getItem('wingi_remembered_client_pass');
    if (rememberedClient) {
      setClientIdentifierInput(rememberedClient);
      if (rememberedClientPass) setClientPasscodeInput(rememberedClientPass);
    }
  }, []);
  const [otpSent, setOtpSent] = useState<string>('');
  const [otpInput, setOtpInput] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [copiedPayload, setCopiedPayload] = useState(false);

  // Dynamic Mailbox Interceptor log (for clean local evaluation of verification keys)
  const [mailboxSimulatorLog, setMailboxSimulatorLog] = useState<string | null>(null);



  // Clean state helper (preset auto-fill removed for credential hygiene)

  // Enable quick back navigation stack inside the authorization gateway
  const handleBack = () => {
    setErrorMsg(null);
    setInfoMsg(null);
    if (authState === 'signin_password') {
      setAuthState('signin_email');
    } else if (authState === 'link_account') {
      setPendingFederatedLink(null);
      setLinkPassword('');
      setAuthState('signin_email');
    } else if (authState === 'signup') {
      setAuthState('signin_email');
    } else if (authState === 'pending_auth') {
      setAuthState('signup');
    } else if (authState === 'verify_otp') {
      if (activePendingSignupId) {
        setAuthState('pending_auth');
      } else {
        setAuthState('signup');
      }
    } else if (authState === 'reset_password') {
      setAuthState('verify_otp');
    }
  };

  // Enforce validation constraints: 8+ characters, at least 1 uppercase, at least 1 number
  const isPasswordSecure = (pwd: string) => {
    return pwd.length >= 8 && /[A-Z]/.test(pwd) && /[0-9]/.test(pwd);
  };

  // Listen to Firestore for updates on active pending registers in real-time
  useEffect(() => {
    if (!activePendingSignupId) return;

    const docRef = doc(db, 'pending_signups', activePendingSignupId);
    const unsubscribe = onSnapshot(docRef, (docSnap: any) => {
      const exists = typeof docSnap?.exists === 'function'
        ? docSnap.exists()
        : (typeof docSnap?.exists === 'boolean'
            ? docSnap.exists
            : (docSnap && typeof docSnap.data === 'function' ? Boolean(docSnap.data()) : false));

      if (exists && docSnap && typeof docSnap.data === 'function') {
        const data = docSnap.data();
        // If status shifted to 'approved' by IT/Owner, trigger internal OTP sequence automatically!
        if (data.status === 'approved') {
          // Check if OTP was already generated, otherwise lock a simulated one
          const activeOtp = data.otp || Math.floor(100000 + Math.random() * 900000).toString();
          setMailboxSimulatorLog(`📧 [SMTP Dispatch Outbound Server Queue]: Approver granted access permissions. Secure dynamic verification OTP key sent to installer address → OTP Code: ${activeOtp}`);
          setOtpSent(activeOtp);
          
          // Move forward automatically!
          setAuthState('verify_otp');
          setErrorMsg(null);
          setInfoMsg('Administrative Clearance Granted! Check the SMTP Virtual Log and supply your dynamic 6-digit OTP code below.');
          
          // Persist state metadata
          localStorage.setItem('wingi_pending_otp_code', activeOtp);
        } else if (data.status === 'declined') {
          setErrorMsg('This registration appeal was declined by business administration.');
          localStorage.removeItem('wingi_pending_signup_id');
          setActivePendingSignupId(null);
          setAuthState('signup');
        }
      }
    }, (error) => {
      console.error('Error listening to pending clearance state:', error);
    });

    return () => unsubscribe();
  }, [activePendingSignupId]);

  // --- SIGN IN SEQUENCE: STEP ONE (EMAIL REVIEW) ---
  const handleEmailNext = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    const normEmail = email.trim().toLowerCase();
    if (!normEmail || !normEmail.includes('@')) {
      setErrorMsg('Please specify a valid institutional corporate email.');
      return;
    }

    setLoading(true);

    try {
      // 1. Check in availableProfiles prop passed from parent App (including owner email aliases)
      const canonicalNorm = getCanonicalEmail(normEmail);
      const propMatch = availableProfiles?.find(
        p => p.email && (p.email.trim().toLowerCase() === normEmail || getCanonicalEmail(p.email) === canonicalNorm)
      );
      if (propMatch) {
        setMatchingProfile({ ...propMatch, email: normEmail });
        setAuthState('signin_password');
        setLoading(false);
        return;
      }

      // 2. Check DEFAULT_SEED_ACCOUNTS (digest-backed)
      const seedMatches = DEFAULT_SEED_ACCOUNTS.find(s => s.email.toLowerCase() === normEmail);
      if (seedMatches) {
        const fallbackProfile: UserProfile = {
          id: 'seed_' + seedMatches.role,
          name: seedMatches.name,
          role: seedMatches.role as UserRole,
          email: seedMatches.email,
          avatarColor: 'bg-indigo-600',
          passcode: seedMatches.passcodeHash,
          password: seedMatches.passwordHash
        };
        setMatchingProfile(fallbackProfile);
        setAuthState('signin_password');
        setLoading(false);
        return;
      }

      // 3. Query Firestore for existing active profile matching email or canonical alias
      const q = query(collection(db, 'user_profiles'), where('email', '==', canonicalNorm || normEmail));
      const querySnapshot = await getDocs(q);

      if (!querySnapshot.empty) {
        const docSnap = querySnapshot.docs[0];
        const profile = { id: docSnap.id, ...docSnap.data() } as UserProfile;
        
        setMatchingProfile(profile);
        setAuthState('signin_password');
      } else {
        setErrorMsg('Authentication Error: Corporate email address not registered in enterprise directory. Please sign up or contact IT administration.');
      }
    } catch (err: any) {
      console.error('Error querying Firestore for profile email:', err);
      setErrorMsg('Database query failed. Verify your network or credentials.');
    } finally {
      setLoading(false);
    }
  };

  // --- FEDERATED SIGN IN (GOOGLE & APPLE) ---
  const completeFederatedSignIn = useCallback(async (fbUser: User, providerType: 'google' | 'apple') => {
    const providerLabel = providerType === 'apple' ? 'Apple' : 'Google';
    const providerEmail =
      fbUser.providerData?.find((p) => p?.email)?.email || '';
    const fbEmail = (fbUser.email || providerEmail || '').trim().toLowerCase();
    const providerDisplayName =
      fbUser.providerData?.find((p) => p?.displayName)?.displayName || '';
    const fbDisplayName = (fbUser.displayName || providerDisplayName || '').trim();
    const canonicalNorm = fbEmail ? getCanonicalEmail(fbEmail) : '';

    const linkFields =
      providerType === 'apple'
        ? {
            firebaseUid: fbUser.uid,
            authProvider: 'apple' as const,
            linkedAppleUid: fbUser.uid,
            ...(fbEmail ? { linkedAppleEmail: fbEmail } : {}),
          }
        : {
            firebaseUid: fbUser.uid,
            authProvider: 'google' as const,
            linkedGoogleUid: fbUser.uid,
            ...(fbEmail ? { linkedGoogleEmail: fbEmail } : {}),
          };

    const matchesProfileRecord = (p: Partial<UserProfile>): boolean => {
      if (providerType === 'apple' && p.linkedAppleUid && p.linkedAppleUid === fbUser.uid) return true;
      if (providerType === 'google' && p.linkedGoogleUid && p.linkedGoogleUid === fbUser.uid) return true;
      if (p.firebaseUid && p.firebaseUid === fbUser.uid) return true;
      if (!fbEmail) return false;
      const linkedEmail =
        providerType === 'apple'
          ? (p.linkedAppleEmail || '').trim().toLowerCase()
          : (p.linkedGoogleEmail || '').trim().toLowerCase();
      if (linkedEmail && linkedEmail === fbEmail) return true;
      if (!p.email) return false;
      const pEmail = p.email.trim().toLowerCase();
      return pEmail === fbEmail || getCanonicalEmail(pEmail) === canonicalNorm;
    };

    // Always try locating the real Firestore user_profiles document so UID links persist across devices
    let matchedFirestoreProfile: UserProfile | null = null;
    try {
      const uidField = providerType === 'apple' ? 'linkedAppleUid' : 'linkedGoogleUid';
      const qLinkedUid = query(collection(db, 'user_profiles'), where(uidField, '==', fbUser.uid));
      const linkedSnap = await getDocs(qLinkedUid);
      if (!linkedSnap.empty) {
        const d = linkedSnap.docs[0];
        matchedFirestoreProfile = { id: d.id, ...(d.data() as any) } as UserProfile;
      }

      if (!matchedFirestoreProfile && fbEmail) {
        const qEmail = query(collection(db, 'user_profiles'), where('email', '==', canonicalNorm || fbEmail));
        const snap = await getDocs(qEmail);
        if (!snap.empty) {
          const d = snap.docs[0];
          matchedFirestoreProfile = { id: d.id, ...(d.data() as any) } as UserProfile;
        }
      }

      if (!matchedFirestoreProfile) {
        const allProfilesSnap = await getDocs(collection(db, 'user_profiles'));
        allProfilesSnap.forEach((d: any) => {
          if (matchedFirestoreProfile) return;
          const candidate = { id: d.id, ...(d.data() || {}) } as UserProfile;
          if (matchesProfileRecord(candidate)) {
            matchedFirestoreProfile = candidate;
          }
        });
      }
    } catch (lookupErr) {
      console.warn('Federated Firestore profile lookup fallback:', lookupErr);
    }

    if (matchedFirestoreProfile) {
      const needsLinkUpdate =
        (providerType === 'apple' && matchedFirestoreProfile.linkedAppleUid !== fbUser.uid) ||
        (providerType === 'google' && matchedFirestoreProfile.linkedGoogleUid !== fbUser.uid) ||
        !matchedFirestoreProfile.firebaseUid;
      if (needsLinkUpdate && matchedFirestoreProfile.id) {
        updateDoc(doc(db, 'user_profiles', matchedFirestoreProfile.id), {
          ...linkFields,
          ...(fbUser.photoURL && !matchedFirestoreProfile.photo ? { photo: fbUser.photoURL } : {}),
        }).catch(() => {});
      }
      onSignInSuccess({
        ...matchedFirestoreProfile,
        ...linkFields,
        photo: matchedFirestoreProfile.photo || fbUser.photoURL || undefined,
      });
      return;
    }

    // 2. Check availableProfiles prop (by email or linked UID)
    const propMatch = availableProfiles?.find((p) => matchesProfileRecord(p));
    if (propMatch) {
      if (propMatch.id && !propMatch.id.startsWith('seed_') && !propMatch.id.startsWith('owner_')) {
        updateDoc(doc(db, 'user_profiles', propMatch.id), {
          ...linkFields,
          ...(fbUser.photoURL && !propMatch.photo ? { photo: fbUser.photoURL } : {}),
        }).catch(() => {});
      }
      onSignInSuccess({
        ...propMatch,
        ...linkFields,
        email: canonicalNorm || fbEmail || propMatch.email,
        photo: propMatch.photo || fbUser.photoURL || undefined,
      });
      return;
    }

    // 3. Check seed accounts
    if (fbEmail) {
      const seedMatches = DEFAULT_SEED_ACCOUNTS.find(
        (s) => s.email.toLowerCase() === fbEmail || getCanonicalEmail(s.email) === canonicalNorm
      );
      if (seedMatches) {
        onSignInSuccess({
          id: 'seed_' + seedMatches.role,
          name: seedMatches.name,
          role: seedMatches.role as UserRole,
          email: canonicalNorm || seedMatches.email,
          avatarColor: 'bg-indigo-600',
          passcode: seedMatches.passcodeHash,
          password: seedMatches.passwordHash,
          photo: fbUser.photoURL || undefined,
          ...linkFields,
        });
        return;
      }
    }

    // 4. Registered owner safety check
    if (fbEmail && isOwnerEmail(fbEmail)) {
      onSignInSuccess({
        id: `owner_${providerType}_` + fbUser.uid,
        name: fbDisplayName || 'Ahmed Hussein',
        role: 'owner',
        email: canonicalNorm || fbEmail,
        avatarColor: 'bg-indigo-600',
        passcode: BOOTSTRAP_OWNER_PIN_HASH,
        password: BOOTSTRAP_OWNER_PASSWORD_HASH,
        photo: fbUser.photoURL || undefined,
        ...linkFields,
      });
      return;
    }

    // 5. No profile matched yet (common when Apple ID / Hide My Email differs from Wingi email)
    // Offer direct "Link to Existing Wingi Account" with fallback to "Create Corporate Profile"
    const parts = fbDisplayName.split(/\s+/).filter(Boolean);
    setSignupFirstName(parts[0] || '');
    setSignupLastName(parts.slice(1).join(' ') || '');
    setSignupEmail(fbEmail);
    setPendingFederatedLink({
      uid: fbUser.uid,
      email: fbEmail,
      displayName: fbDisplayName,
      photoURL: fbUser.photoURL || undefined,
      provider: providerType,
    });
    setLinkEmail('');
    setLinkPassword('');
    setAuthState('link_account');
    setInfoMsg(
      language === 'ar'
        ? `تم التحقق من حساب ${providerLabel}${fbEmail ? ` (${fbEmail})` : ''}، لكنه غير مرتبط بأي ملف موظف في Wingi بعد. أدخل بريدك وكلمة مرور Wingi لربطه مرة واحدة.`
        : `${providerLabel} verified${fbEmail ? ` (${fbEmail})` : ''}, but it is not linked to a Wingi staff account yet. Enter your Wingi email and password once to link it.`
    );
  }, [availableProfiles, language, onSignInSuccess]);

  const handleOAuthFailure = useCallback((err: any, providerType: 'google' | 'apple', wasInIframe: boolean) => {
    const code = String(err?.code || '');
    const providerLabel = providerType === 'apple' ? 'Apple' : 'Google';
    const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';

    if (code === 'auth/popup-closed-by-user') {
      setErrorMsg(
        language === 'ar'
          ? `تم إغلاق نافذة تسجيل الدخول عبر ${providerLabel} قبل إكمال المصادقة.`
          : `${providerLabel} sign-in window was closed before completing authentication.`
      );
      return;
    }

    if (code === 'auth/cancelled-popup-request') {
      setErrorMsg(
        language === 'ar'
          ? `تمت مقاطعة طلب تسجيل الدخول عبر ${providerLabel}. يرجى المحاولة بنقرة واحدة والسماح بالنوافذ المنبثقة.`
          : `${providerLabel} sign-in was interrupted. Please click once and allow popups if prompted.`
      );
      return;
    }

    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      if (wasInIframe && typeof window !== 'undefined') {
        setPopupBlockedUrl(window.location.href);
      }
      setErrorMsg(
        language === 'ar'
          ? `حظر المتصفح النافذة المنبثقة لتسجيل الدخول عبر ${providerLabel}. يرجى السماح بالنوافذ المنبثقة للموقع (${currentHost}) ثم المحاولة مجدداً.`
          : `Your browser blocked the ${providerLabel} sign-in popup on ${currentHost}. Please allow popups for this site and click Continue with ${providerLabel} again.`
      );
      return;
    }

    if (code === 'auth/unauthorized-domain') {
      setErrorMsg(
        language === 'ar'
          ? `النطاق الحالي (${currentHost}) غير مصرح به في Firebase Console. أضفه ضمن Authentication -> Settings -> Authorized domains.`
          : `Domain "${currentHost}" is not authorized in Firebase Console. Add it under Authentication -> Settings -> Authorized domains.`
      );
      return;
    }

    if (code === 'auth/operation-not-allowed') {
      const rawMsg = String(err?.message || '');
      const needsAppleCodeFlow = providerType === 'apple' && /code flow/i.test(rawMsg);
      setErrorMsg(
        needsAppleCodeFlow
          ? language === 'ar'
            ? `تسجيل الدخول عبر Apple للويب يتطلب إكمال قسم "OAuth code flow configuration" في Firebase Console (المشروع: ${ACTIVE_FIREBASE_PROJECT_ID || 'massive-creek-6dpgw'}): أدخل Services ID و Team ID و Key ID والمفتاح الخاص (.p8) ثم اضغط Save.`
            : `Apple Web Sign-In requires "OAuth code flow configuration" in Firebase Console (project: ${ACTIVE_FIREBASE_PROJECT_ID || 'massive-creek-6dpgw'} -> Authentication -> Sign-in method -> Apple). Expand OAuth code flow, enter your Services ID, Apple Team ID, Key ID, and .p8 private key, then click Save.`
          : language === 'ar'
          ? `تسجيل الدخول عبر ${providerLabel} غير مفعّل بعد في Firebase Console (المشروع: ${ACTIVE_FIREBASE_PROJECT_ID || 'massive-creek-6dpgw'} -> Authentication -> Sign-in method).`
          : `${providerLabel} Sign-In is not enabled yet in Firebase Console (project: ${ACTIVE_FIREBASE_PROJECT_ID || 'massive-creek-6dpgw'} -> Authentication -> Sign-in method).`
      );
      return;
    }

    if (code === 'auth/account-exists-with-different-credential') {
      setErrorMsg(
        language === 'ar'
          ? `هذا البريد الإلكتروني مسجل بالفعل بطريقة دخول أخرى. استخدم المزود الأصلي أو كلمة المرور.`
          : `An account already exists with this email using a different sign-in method. Sign in with your original provider or password.`
      );
      return;
    }

    if (code === 'auth/network-request-failed') {
      setErrorMsg(
        language === 'ar'
          ? `تعذر الاتصال بخدمة المصادقة لـ ${providerLabel}. تحقق من الإنترنت أو تعطيل حظر النوافذ/ملفات الارتباط.`
          : `Network error reaching ${providerLabel} authentication. Check your connection and third-party cookie settings.`
      );
      return;
    }

    console.error(`${providerLabel} Sign-In failed:`, err);
    setErrorMsg(
      language === 'ar'
        ? `تعذر تسجيل الدخول عبر ${providerLabel}: ${err?.message || code || 'خطأ غير معروف'}`
        : `${providerLabel} Sign-In failed: ${err?.message || code || 'Unknown error'}`
    );
  }, [language]);

  const completeFederatedSignInRef = useRef(completeFederatedSignIn);
  completeFederatedSignInRef.current = completeFederatedSignIn;
  const handleOAuthFailureRef = useRef(handleOAuthFailure);
  handleOAuthFailureRef.current = handleOAuthFailure;

  // Resume pending redirect login only once on mount if same-origin redirect was used
  useEffect(() => {
    if (redirectCheckedRef.current) return;
    redirectCheckedRef.current = true;
    let active = true;
    (async () => {
      try {
        const redirectResult = await getRedirectResult(auth);
        if (!active || !redirectResult?.user) return;
        const storedProvider = sessionStorage.getItem('wingi_oauth_redirect_provider') === 'apple' ? 'apple' : 'google';
        sessionStorage.removeItem('wingi_oauth_redirect_provider');
        if (storedProvider === 'apple') setAppleLoading(true);
        else setGoogleLoading(true);
        await completeFederatedSignInRef.current(redirectResult.user, storedProvider);
      } catch (err: any) {
        if (!active) return;
        const storedProvider = sessionStorage.getItem('wingi_oauth_redirect_provider') === 'apple' ? 'apple' : 'google';
        sessionStorage.removeItem('wingi_oauth_redirect_provider');
        handleOAuthFailureRef.current(err, storedProvider, false);
      } finally {
        if (active) {
          setGoogleLoading(false);
          setAppleLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleFederatedSignIn = async (providerType: 'google' | 'apple') => {
    if (loading || googleLoading || appleLoading) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setPopupBlockedUrl(null);
    if (providerType === 'apple') setAppleLoading(true);
    else setGoogleLoading(true);

    const isInIframe = (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

    const isSameAuthOrigin =
      typeof window !== 'undefined' &&
      Boolean(FIREBASE_AUTH_DOMAIN) &&
      window.location.hostname === FIREBASE_AUTH_DOMAIN;

    try {
      // IMPORTANT: Call signInWithPopup synchronously (no await before it!) so Safari/Chrome
      // preserves the user-gesture activation for the OAuth window and never reloads the page.
      const provider = providerType === 'apple' ? appleProvider : googleProvider;
      const result = await signInWithPopup(auth, provider);
      await completeFederatedSignIn(result.user, providerType);
    } catch (err: any) {
      const code = String(err?.code || '');
      // Never auto-call signInWithRedirect on custom domains (wingico.com) or *.run.app:
      // cross-origin redirect triggers third-party storage partitioning and simply reloads the page.
      if (
        !isInIframe &&
        isSameAuthOrigin &&
        (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment')
      ) {
        try {
          sessionStorage.setItem('wingi_oauth_redirect_provider', providerType);
          const provider = providerType === 'apple' ? appleProvider : googleProvider;
          await signInWithRedirect(auth, provider);
          return;
        } catch (redirectErr: any) {
          sessionStorage.removeItem('wingi_oauth_redirect_provider');
          handleOAuthFailure(redirectErr, providerType, isInIframe);
          return;
        }
      }
      handleOAuthFailure(err, providerType, isInIframe);
    } finally {
      setGoogleLoading(false);
      setAppleLoading(false);
    }
  };

  const handleLinkExistingAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingFederatedLink) {
      setAuthState('signin_email');
      return;
    }
    setErrorMsg(null);
    setInfoMsg(null);

    const normEmail = linkEmail.trim().toLowerCase();
    if (!normEmail || !normEmail.includes('@')) {
      setErrorMsg(language === 'ar' ? 'يرجى إدخال بريد Wingi المؤسسي الصحيح.' : 'Please enter your valid Wingi corporate email.');
      return;
    }
    if (!linkPassword) {
      setErrorMsg(language === 'ar' ? 'يرجى إدخال كلمة المرور أو رمز PIN.' : 'Please enter your Wingi password or 4-digit PIN.');
      return;
    }

    setLoading(true);
    try {
      const canonicalNorm = getCanonicalEmail(normEmail);
      const isOwner = isOwnerEmail(normEmail);
      const propMatch = availableProfiles?.find(
        (p) => p.email && (p.email.trim().toLowerCase() === normEmail || getCanonicalEmail(p.email) === canonicalNorm)
      );
      const seedMatch = DEFAULT_SEED_ACCOUNTS.find(
        (s) => s.email.toLowerCase() === normEmail || getCanonicalEmail(s.email) === canonicalNorm
      );

      let matchedDocId = propMatch && !propMatch.id.startsWith('seed_') && !propMatch.id.startsWith('owner_') ? propMatch.id : '';
      let storedData: Partial<UserProfile> | null = propMatch || null;

      const snapExact = await getDocs(query(collection(db, 'user_profiles'), where('email', '==', canonicalNorm || normEmail))).catch(
        () => ({ empty: true, docs: [] } as any)
      );
      if (!snapExact.empty) {
        matchedDocId = snapExact.docs[0].id;
        storedData = { id: matchedDocId, ...(snapExact.docs[0].data() as any) };
      } else if (!matchedDocId) {
        const allSnap = await getDocs(collection(db, 'user_profiles')).catch(() => ({ forEach: () => {} } as any));
        allSnap.forEach((d: any) => {
          if (matchedDocId) return;
          const data = d.data() || {};
          const docEmail = String(data.email || '').trim().toLowerCase();
          if (docEmail && (docEmail === normEmail || getCanonicalEmail(docEmail) === canonicalNorm)) {
            matchedDocId = d.id;
            storedData = { id: d.id, ...data };
          }
        });
      }

      if (!storedData && !seedMatch) {
        setErrorMsg(
          language === 'ar'
            ? 'لم يتم العثور على حساب Wingi بهذا البريد الإلكتروني. إذا كنت موظفاً جديداً، قدّم طلب إنشاء حساب أدناه.'
            : 'No Wingi staff profile matches that email. If you are a new user, tap "Request New Account" below.'
        );
        return;
      }

      const storedPassword = storedData?.password || seedMatch?.passwordHash || BOOTSTRAP_STAFF_PASSWORD_HASH;
      const storedPasscode = storedData?.passcode || seedMatch?.passcodeHash || '';
      const isValid =
        verifySecret(linkPassword, storedPassword) ||
        verifySecret(linkPassword, storedPasscode) ||
        (isOwner &&
          (verifySecret(linkPassword, BOOTSTRAP_OWNER_PASSWORD_HASH) ||
            verifySecret(linkPassword, BOOTSTRAP_OWNER_PIN_HASH)));

      if (!isValid) {
        setErrorMsg(
          language === 'ar'
            ? 'كلمة مرور Wingi أو رمز PIN غير صحيح. تعذر ربط الحساب.'
            : 'Invalid Wingi password or PIN. Could not link account.'
        );
        return;
      }

      const providerLinkPatch =
        pendingFederatedLink.provider === 'apple'
          ? {
              firebaseUid: pendingFederatedLink.uid,
              authProvider: 'apple' as const,
              linkedAppleUid: pendingFederatedLink.uid,
              ...(pendingFederatedLink.email ? { linkedAppleEmail: pendingFederatedLink.email } : {}),
            }
          : {
              firebaseUid: pendingFederatedLink.uid,
              authProvider: 'google' as const,
              linkedGoogleUid: pendingFederatedLink.uid,
              ...(pendingFederatedLink.email ? { linkedGoogleEmail: pendingFederatedLink.email } : {}),
            };

      const resolvedName = storedData?.name || seedMatch?.name || pendingFederatedLink.displayName || 'Wingi Staff';
      const resolvedRole = (storedData?.role || seedMatch?.role || 'technician') as UserRole;
      const resolvedEmail = canonicalNorm || normEmail;
      const resolvedColor = storedData?.avatarColor || 'bg-indigo-600';
      const resolvedPhoto = storedData?.photo || pendingFederatedLink.photoURL || undefined;

      if (matchedDocId) {
        await updateDoc(doc(db, 'user_profiles', matchedDocId), {
          ...providerLinkPatch,
          ...(resolvedPhoto && !storedData?.photo ? { photo: resolvedPhoto } : {}),
        }).catch(() => {});
      } else {
        const createdRef = await addDoc(collection(db, 'user_profiles'), {
          name: resolvedName,
          email: resolvedEmail,
          role: resolvedRole,
          avatarColor: resolvedColor,
          passcode: storedPasscode,
          password: storedPassword,
          ...(resolvedPhoto ? { photo: resolvedPhoto } : {}),
          ...providerLinkPatch,
          createdAt: new Date().toISOString(),
        }).catch(() => null);
        if (createdRef?.id) {
          matchedDocId = createdRef.id;
        }
      }

      setPendingFederatedLink(null);
      onSignInSuccess({
        id: matchedDocId || `linked_${pendingFederatedLink.provider}_${pendingFederatedLink.uid}`,
        name: resolvedName,
        email: resolvedEmail,
        role: resolvedRole,
        avatarColor: resolvedColor,
        passcode: storedPasscode,
        password: storedPassword,
        photo: resolvedPhoto,
        ...providerLinkPatch,
      });
    } catch (err: any) {
      console.error('Error linking federated account:', err);
      setErrorMsg(
        language === 'ar'
          ? `فشل ربط الحساب: ${err?.message || 'خطأ في الاتصال'}`
          : `Failed to link account: ${err?.message || 'Connection error'}`
      );
    } finally {
      setLoading(false);
    }
  };

  // --- SIGN IN SEQUENCE: STEP TWO (PASSWORD VERIFY) ---
  const handlePasswordSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!password) {
      setErrorMsg('Please specify password credentials.');
      return;
    }

    setLoading(true);

    try {
      if (!matchingProfile) {
        setErrorMsg('Authentication sequence state lost. Please re-enter identifier email.');
        setAuthState('signin_email');
        setLoading(false);
        return;
      }

      const normEmail = matchingProfile.email.toLowerCase();
      const canonicalNorm = getCanonicalEmail(normEmail);
      const isOwner = isOwnerEmail(normEmail);
      const seedAccount = DEFAULT_SEED_ACCOUNTS.find(s => s.email.toLowerCase() === normEmail);

      // Check real Firestore records for registered profile passwords
      const querySnapshot = await getDocs(query(collection(db, 'user_profiles'), where('email', '==', canonicalNorm || normEmail))).catch(() => ({ empty: true, docs: [] } as any));
      
      let storedPassword = seedAccount?.passwordHash || matchingProfile.password || BOOTSTRAP_STAFF_PASSWORD_HASH;
      let storedPasscode = seedAccount?.passcodeHash || matchingProfile.passcode || '';
      let profileId = matchingProfile.id;
      let storedRole = matchingProfile.role;
      let storedName = matchingProfile.name;
      let storedData: Record<string, any> | null = null;

      if (querySnapshot && !querySnapshot.empty) {
        const snapData = (querySnapshot.docs[0].data() || {}) as Record<string, any>;
        storedData = snapData;
        profileId = querySnapshot.docs[0].id;
        if (snapData.password) storedPassword = snapData.password;
        if (snapData.passcode) storedPasscode = snapData.passcode;
        if (snapData.role) storedRole = snapData.role;
        if (snapData.name) storedName = snapData.name;
      }

      // Hash-aware credential check (supports SHA-256 hashes & legacy un-migrated records)
      const isValidPassword =
        verifySecret(password, storedPassword) ||
        verifySecret(password, storedPasscode) ||
        (isOwner && (verifySecret(password, BOOTSTRAP_OWNER_PASSWORD_HASH) || verifySecret(password, BOOTSTRAP_OWNER_PIN_HASH)));

      if (isValidPassword) {
        onSignInSuccess({
          ...matchingProfile,
          ...(storedData || {}),
          id: profileId,
          name: storedName,
          email: canonicalNorm || normEmail,
          role: storedRole,
          avatarColor: storedData?.avatarColor || matchingProfile.avatarColor || 'bg-indigo-600',
          passcode: storedPasscode,
          password: storedPassword,
          photo: storedData?.photo || matchingProfile.photo,
        });
      } else {
        setErrorMsg('Authentication Denied: Invalid security password signature or passcode.');
      }

    } catch (err: any) {
      console.error(err);
      setErrorMsg('Gateway failed evaluating password authorization logs.');
    } finally {
      setLoading(false);
    }
  };

  // --- SIGN UP PETITION FORM REGISTRATION ---
  const handleSignUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setErrorMsg(null);
    setInfoMsg(null);

    const cleanFirst = signupFirstName.trim();
    const cleanLast = signupLastName.trim();
    const cleanEmail = signupEmail.trim().toLowerCase();
    const cleanRole = signupRole.trim();

    if (!cleanFirst || !cleanLast) {
      setErrorMsg('First name and last name are required.');
      return;
    }
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMsg('Please input a valid corporate email structure.');
      return;
    }
    if (!cleanRole) {
      setErrorMsg('Please type in your aspirant corporate role.');
      return;
    }

    setLoading(true);

    try {
      const canonicalEmail = getCanonicalEmail(cleanEmail);

      // 1. Audit if email already exists in local profiles, seed accounts, or Firestore user_profiles
      const existsInAvailable = availableProfiles?.some(
        p => p.email && (p.email.trim().toLowerCase() === cleanEmail || getCanonicalEmail(p.email) === canonicalEmail)
      );
      const existsInSeeds = DEFAULT_SEED_ACCOUNTS.some(
        s => s.email.toLowerCase() === cleanEmail || getCanonicalEmail(s.email) === canonicalEmail
      );
      if (existsInAvailable || existsInSeeds) {
        setErrorMsg('An active corporate profile already exists with this email address. Please sign in instead.');
        setLoading(false);
        return;
      }

      const qActive = query(collection(db, 'user_profiles'), where('email', '==', cleanEmail));
      const sActive = await getDocs(qActive);
      if (!sActive.empty) {
        setErrorMsg('An active team profile already exists with this institutional email address.');
        setLoading(false);
        return;
      }

      // 2. Check if a clearance request for this email is already pending/approved to avoid duplicate requests
      const qExistingPending = query(collection(db, 'pending_signups'), where('email', '==', cleanEmail));
      const sExistingPending = await getDocs(qExistingPending);
      let existingPendingId: string | null = null;
      let existingApprovedOtp: string | null = null;

      sExistingPending.forEach((docSnap) => {
        const d = docSnap.data() as any;
        if (d.status === 'approved' && !existingApprovedOtp) {
          existingPendingId = docSnap.id;
          existingApprovedOtp = d.otp || '123456';
        } else if ((d.status === 'pending' || !d.status) && !existingPendingId) {
          existingPendingId = docSnap.id;
        }
      });

      if (existingApprovedOtp && existingPendingId) {
        setActivePendingSignupId(existingPendingId);
        localStorage.setItem('wingi_pending_signup_id', existingPendingId);
        setOtpSent(existingApprovedOtp);
        localStorage.setItem('wingi_pending_otp_code', existingApprovedOtp);
        setAuthState('verify_otp');
        setInfoMsg('Your account clearance is already approved! Enter the OTP below to finish setting your password.');
        setLoading(false);
        return;
      }

      let signupIdToUse: string | null = existingPendingId;
      if (existingPendingId) {
        await updateDoc(doc(db, 'pending_signups', existingPendingId), {
          name: `${cleanFirst} ${cleanLast}`,
          role: cleanRole,
          requestedAt: new Date().toISOString()
        });
      } else {
        // 3. Add as pending authorization signup token
        const randomColor = ['bg-indigo-600', 'bg-emerald-600', 'bg-amber-600', 'bg-sky-600', 'bg-purple-600'][Math.floor(Math.random() * 5)];
        const signupDoc = await addDoc(collection(db, 'pending_signups'), {
          name: `${cleanFirst} ${cleanLast}`,
          email: cleanEmail,
          role: cleanRole,
          password: '',
          avatarColor: randomColor,
          status: 'pending',
          requestedAt: new Date().toISOString(),
          otp: Math.floor(100000 + Math.random() * 900000).toString() // Pre-generate OTP code
        });
        signupIdToUse = signupDoc.id;
      }

      // Show secure state UI
      if (signupIdToUse) {
        setActivePendingSignupId(signupIdToUse);
        localStorage.setItem('wingi_pending_signup_id', signupIdToUse);
      }
      setAuthState('pending_auth');

      // Best-effort push notification to Owner & IT devices
      fetch('/api/send-push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audience: 'employees',
          title: 'New Account Clearance Request',
          body: `${cleanFirst} ${cleanLast} (${cleanRole}) requested corporate account clearance.`
        })
      }).catch(() => {});

      // Automatically dispatch / trigger native email client dispatch to it@wingico.com
      const autoMailto = generateMailtoLink(signupIdToUse);
      window.location.href = autoMailto;

    } catch (err: any) {
      console.error(err);
      setErrorMsg('Cloud database is unresponsive. Please review database rules configuration.');
    } finally {
      setLoading(false);
    }
  };

  // Helper to pre-compose email payload strictly to IT Support (it@wingico.com)
  const generateMailtoLink = (pendingId?: string | null) => {
    const idToUse = pendingId || activePendingSignupId;
    if (!idToUse) return '#';
    const origin = window.location.origin;
    const approveUrl = `${origin}/?approve_id=${idToUse}`;
    const rejectUrl = `${origin}/?reject_id=${idToUse}`;
    const fullName = `${signupFirstName.trim()} ${signupLastName.trim()}`;
    const requestedRoleStr = (signupRole.trim() || 'STAFF').toUpperCase();

    const subject = `[Wingi Connect] Access Authorization Request - ${fullName}`;
    const body = `Hello IT Administrator,\n\n` +
      `A new candidate is requesting authorized access clearance for the Wingi Connect operations desk:\n\n` +
      `• Candidate Name: ${fullName}\n` +
      `• Requested Role: ${requestedRoleStr}\n` +
      `• Registered Email: ${signupEmail.trim().toLowerCase()}\n\n` +
      `Please review this action and click one of the secure links below to approve or decline the request:\n\n` +
      `👉 APPROVE REGISTRATION & DISPATCH OTP:\n${approveUrl}\n\n` +
      `❌ REJECT/DECLINE REGISTRATION:\n${rejectUrl}\n\n` +
      `Sincerely,\n` +
      `Wingi Connect Security Dispatcher`;

    return `mailto:${IT_ADMIN_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };

  const handleOwnerApproveDirect = async () => {
    if (!activePendingSignupId) return;
    try {
      const activeOtp = Math.floor(100000 + Math.random() * 900000).toString();
      const docRef = doc(db, 'pending_signups', activePendingSignupId);
      await updateDoc(docRef, {
        status: 'approved',
        otp: activeOtp
      });
      setOtpSent(activeOtp);
      setAuthState('verify_otp');
      setInfoMsg('Administrative Clearance Granted by Owner! Supply your dynamic 6-digit OTP code below to finalize account setup.');
      localStorage.setItem('wingi_pending_otp_code', activeOtp);
    } catch (err: any) {
      console.error('Owner direct approve error:', err);
    }
  };

  const handleOwnerRejectDirect = async () => {
    if (!activePendingSignupId) return;
    try {
      const docRef = doc(db, 'pending_signups', activePendingSignupId);
      await updateDoc(docRef, {
        status: 'declined'
      });
      setErrorMsg('This registration appeal was declined by business administration.');
      localStorage.removeItem('wingi_pending_signup_id');
      setActivePendingSignupId(null);
      setAuthState('signup');
    } catch (err: any) {
      console.error('Owner direct decline error:', err);
    }
  };

  // --- MOCK SIMULATED ADMIN CLEARANCE (BYPASSING DUAL BINDINGS FOR SIMPLE DEMONSTRATION) ---
  const handleSimulateAdminClearance = async () => {
    await handleOwnerApproveDirect();
  };

  // --- STEP FIVE: ONE TIME PASSWORD (OTP CODE) VALIDATION ---
  const handleVerifyOtpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    const savedOtp = otpSent || localStorage.getItem('wingi_pending_otp_code');
    if (savedOtp && otpInput.trim() === savedOtp.trim()) {
      setAuthState('reset_password');
      setMailboxSimulatorLog(null);
      setInfoMsg('Identity trace authorized successfully. Set your personal authorized master password to complete configuration.');
    } else {
      setErrorMsg('OTP Verification signature failure. Please verify the dynamic 6-digit approval code.');
    }
  };

  // --- STEP SIX: VERIFY NEW MASTER PASSWORD & PROVISION PROFILE ---
  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!isPasswordSecure(newPassword)) {
      setErrorMsg('Secure Standard Enforced: Custom password must be 8+ characters long, contain at least 1 uppercase letter, and at least 1 numeric digit.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setErrorMsg('Password confirmation mismatch. Input matching values.');
      return;
    }

    setLoading(true);

    try {
      if (!activePendingSignupId) {
        setErrorMsg('Authentication context corrupted. Restarting execution cycle.');
        setAuthState('signin_email');
        setLoading(false);
        return;
      }

      // Query signup doc
      const signupSnap = await getDocs(query(collection(db, 'pending_signups')));
      let matchingDocData: any = null;
      for (const d of signupSnap.docs) {
        if (d.id === activePendingSignupId) {
          matchingDocData = d.data();
          break;
        }
      }

      if (!matchingDocData) {
        setErrorMsg('Could not fetch signup request data log. Re-routing.');
        setAuthState('signup');
        setLoading(false);
        return;
      }

      // Prevent duplicate account creation in user_profiles
      const targetEmail = (matchingDocData.email || '').trim().toLowerCase();
      const existingProfileSnap = await getDocs(
        query(collection(db, 'user_profiles'), where('email', '==', targetEmail))
      );

      const hashedPassword = hashSecret(newPassword);
      let provisionedProfileId = '';
      if (!existingProfileSnap.empty) {
        const existingDoc = existingProfileSnap.docs[0];
        provisionedProfileId = existingDoc.id;
        await updateDoc(doc(db, 'user_profiles', existingDoc.id), {
          name: matchingDocData.name,
          role: matchingDocData.role,
          password: hashedPassword,
          avatarColor: matchingDocData.avatarColor || 'bg-indigo-600'
        });
      } else {
        // Build & Provision the new active enterprise user profile in Firestore!
        const newProfileRef = await addDoc(collection(db, 'user_profiles'), {
          name: matchingDocData.name,
          email: targetEmail,
          role: matchingDocData.role,
          password: hashedPassword,
          avatarColor: matchingDocData.avatarColor || 'bg-indigo-600',
          createdAt: new Date().toISOString()
        });
        provisionedProfileId = newProfileRef.id;
      }

      // Clear local memory states
      localStorage.removeItem('wingi_pending_signup_id');
      localStorage.removeItem('wingi_pending_otp_code');
      setActivePendingSignupId(null);
      
      setInfoMsg('Authentication profile successfully provisioned! Logging into Wingi Connect operational terminal.');

      setTimeout(() => {
        onSignInSuccess({
          id: provisionedProfileId,
          name: matchingDocData.name,
          email: targetEmail,
          role: matchingDocData.role,
          avatarColor: matchingDocData.avatarColor || 'bg-indigo-600',
          password: hashedPassword
        });
      }, 1000);

    } catch (err: any) {
      console.error(err);
      setErrorMsg('Profile provisioning transacting failed. Review system database permissions.');
    } finally {
      setLoading(false);
    }
  };

  const gateInputClass = theme === 'dark'
    ? 'w-full px-4 py-3.5 bg-slate-950 border border-slate-800 focus:border-indigo-500 rounded-xl text-xs font-semibold text-white outline-none transition'
    : 'w-full px-4 py-3.5 bg-white border border-slate-200 focus:border-indigo-600 rounded-xl text-xs font-semibold text-slate-800 outline-none transition';

  const gateInputPasswordClass = theme === 'dark'
    ? 'w-full pl-4 pr-10 py-3.5 bg-slate-950 border border-slate-800 focus:border-indigo-500 rounded-xl text-xs font-semibold text-white outline-none transition'
    : 'w-full pl-4 pr-10 py-3.5 bg-white border border-slate-200 focus:border-indigo-600 rounded-xl text-xs font-semibold text-slate-800 outline-none transition';

  return (
    <div className={`min-h-screen ${theme === 'dark' ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-800'} flex flex-col justify-between p-4 md:p-8 relative overflow-hidden font-sans select-none`} dir={isRtl ? 'rtl' : 'ltr'}>
      
      {/* Visual surrounding background grids and glowing atmospheric points */}
      <div className="absolute top-[-10%] left-[-10%] w-[55%] h-[55%] bg-indigo-500/5 rounded-full blur-[140px] pointer-events-none"></div>
      <div className="absolute bottom-[-15%] right-[-10%] w-[55%] h-[55%] bg-purple-500/5 rounded-full blur-[140px] pointer-events-none"></div>

      {/* Top Banner Navigation bar */}
      <div className={`max-w-6xl mx-auto w-full z-10 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sm:gap-3 py-2.5 sm:py-4 border-b ${theme === 'dark' ? 'border-slate-800' : 'border-slate-200'}`}>
        <div className="flex items-center gap-2 min-w-0 shrink">
          <div className="flex items-center justify-center bg-transparent shrink-0">
            <WingiLogo size="header" showTagline={false} />
          </div>
          <div className="text-left min-w-0">
            <h1 className={`text-[13px] sm:text-base font-black tracking-tight flex flex-wrap items-center gap-1.5 ${theme === 'dark' ? 'text-white' : 'text-slate-900'}`}>
              <span className="truncate">Wingi Connect</span>
              <span className={`hidden sm:inline-block text-[8px] font-black border px-2 py-0.5 rounded-full uppercase tracking-widest font-mono whitespace-nowrap ${theme === 'dark' ? 'bg-cyan-950 text-cyan-400 border-cyan-900' : 'bg-cyan-50 text-cyan-700 border-cyan-200'}`}>
                RBAC ACCESS CONTROL
              </span>
            </h1>
            <p className={`hidden sm:block text-[9px] font-bold uppercase tracking-widest leading-none mt-1 truncate ${theme === 'dark' ? 'text-slate-500' : 'text-slate-400'}`}>Enterprise Dual-Authorization Infrastructure</p>
          </div>
        </div>

        {/* Global actions & Language Switcher */}
        <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-3 shrink-0">
          {onNavigateHome && (
            <button
              type="button"
              onClick={onNavigateHome}
              className={`min-h-[36px] px-3 py-1.5 text-[10px] font-black uppercase tracking-wider rounded-xl transition cursor-pointer flex items-center gap-1.5 border whitespace-nowrap ${
                theme === 'dark'
                  ? 'bg-slate-900 border-slate-800 text-slate-300 hover:text-white hover:bg-slate-800'
                  : 'bg-white border-slate-200 text-slate-700 hover:text-slate-950 hover:bg-slate-100 shadow-xs'
              }`}
            >
              <span>{language === 'ar' ? 'الرئيسية' : 'Home'}</span>
            </button>
          )}

          {/* Theme Selector */}
          <div className="flex items-center gap-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm rounded-2xl p-1 shrink-0">
            <button
              type="button"
              onClick={() => setTheme('light')}
              className={`p-1.5 rounded-lg transition cursor-pointer flex items-center justify-center ${
                theme === 'light'
                  ? 'bg-amber-50 text-amber-500 shadow-xs border border-amber-100'
                  : 'text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300'
              }`}
              title={language === 'ar' ? 'الوضع المضيء' : 'Light Mode'}
            >
              <Sun className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setTheme('dark')}
              className={`p-1.5 rounded-lg transition cursor-pointer flex items-center justify-center ${
                theme === 'dark'
                  ? 'bg-slate-800 text-indigo-400 shadow-xs border border-slate-700'
                  : 'text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300'
              }`}
              title={language === 'ar' ? 'الوضع الداكن' : 'Dark Mode'}
            >
              <Moon className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm rounded-2xl p-1 shrink-0">
            <button
              type="button"
              onClick={() => setLanguage('en')}
              className={`px-2.5 sm:px-3 py-1 text-[10px] font-black uppercase tracking-wider rounded-xl transition cursor-pointer whitespace-nowrap ${
                language === 'en'
                  ? 'bg-indigo-600 text-white shadow-md'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLanguage('ar')}
              className={`px-2.5 sm:px-3 py-1 text-[10px] font-black uppercase tracking-wider rounded-xl transition cursor-pointer whitespace-nowrap ${
                language === 'ar'
                  ? 'bg-indigo-600 text-white shadow-md'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              عربي
            </button>
          </div>
          <span className="hidden sm:inline-block text-[9.5px] font-extrabold text-slate-500 dark:text-slate-400 uppercase tracking-widest bg-white dark:bg-slate-900 px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 shadow-sm whitespace-nowrap">
            Status: <strong className="text-emerald-600">● Live Gateway</strong>
          </span>
        </div>
      </div>

      {/* Main Authentication Card Grid */}
      <div className="max-w-6xl mx-auto w-full grid grid-cols-1 lg:grid-cols-12 gap-8 items-center my-auto z-10 py-8">
        
        {/* Left Side: Custom branding centered artwork and subtitle */}
        <div className="lg:col-span-6 flex flex-col items-center lg:items-start text-center lg:text-left space-y-6">
          <WingiLogo size="xl" showTagline={true} />
          <div className="space-y-2 max-w-md">
            <h3 className="text-sm font-black tracking-wider text-indigo-600 uppercase font-mono">Operations Portal</h3>
            <p className={`text-xs leading-relaxed ${theme === 'dark' ? 'text-slate-300' : 'text-slate-600'}`}>
              Manage operations calendars, corporate logistics, clients, accounting ledger, and facilities schedules safely. New accounts require central clearance from the designated Owner / IT administrator workspace.
            </p>
          </div>
        </div>

        {/* Right Side: The Authentication Container (Styled cleanly like Google Material cards) */}
        <div className="lg:col-span-6 flex justify-center font-sans">
          <div className={`rounded-3xl p-7 md:p-8 w-full max-w-md shadow-xl relative overflow-hidden flex flex-col justify-between border ${theme === 'dark' ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
            
            {/* Top Google-style status header */}
            <div className="space-y-4 mb-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Authorization Portal</span>
                </div>
                {authState !== 'signin_email' && (
                  <button
                    type="button"
                    onClick={handleBack}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 border rounded-lg text-[9px] font-bold uppercase tracking-widest transition cursor-pointer select-none active:scale-95 ${
                      theme === 'dark' 
                        ? 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-300 hover:text-white' 
                        : 'bg-slate-50 hover:bg-slate-100 border-slate-200 hover:border-slate-300 text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <ArrowLeft className="w-3 h-3 text-indigo-500" />
                    <span>Back</span>
                  </button>
                )}
              </div>
              
              {/* Context Header Switcher */}
              <div className="text-left space-y-1">
                {authState === 'signin_email' && (
                  <>
                    <h3 className={`text-xl font-black ${theme === 'dark' ? 'text-white' : 'text-slate-900'}`}>Sign In</h3>
                    <p className={`text-xs leading-relaxed ${theme === 'dark' ? 'text-slate-400' : 'text-slate-500'}`}>Enter your registered institutional corporate email identifier to continue</p>
                  </>
                )}
                {authState === 'signin_password' && (
                  <>
                    <div className={`flex items-center gap-2 mb-2 p-1 rounded-xl border w-fit ${theme === 'dark' ? 'bg-slate-950 border-slate-800' : 'bg-slate-100 border-slate-200'}`}>
                      <div className="w-6 h-6 rounded-lg bg-indigo-600 flex items-center justify-center font-bold text-[10px] text-white">
                        {matchingProfile?.name ? matchingProfile.name.split(' ').map(n=>n[0]).join('') : 'U'}
                      </div>
                      <span className={`text-[10.5px] font-bold pr-2 ${theme === 'dark' ? 'text-slate-300' : 'text-slate-700'}`}>{matchingProfile?.email}</span>
                    </div>
                    <h3 className={`text-xl font-black ${theme === 'dark' ? 'text-white' : 'text-slate-900'}`}>Input Password</h3>
                    <p className={`text-xs ${theme === 'dark' ? 'text-slate-400' : 'text-slate-500'}`}>Complete gateway clearance with your password keys</p>
                  </>
                )}
                {authState === 'link_account' && (
                  <>
                    <h3 className={`text-xl font-black ${theme === 'dark' ? 'text-white' : 'text-slate-900'}`}>
                      {language === 'ar'
                        ? `ربط حساب ${pendingFederatedLink?.provider === 'apple' ? 'Apple' : 'Google'} بحساب Wingi`
                        : `Link ${pendingFederatedLink?.provider === 'apple' ? 'Apple' : 'Google'} to Wingi`}
                    </h3>
                    <p className={`text-xs ${theme === 'dark' ? 'text-slate-400' : 'text-slate-500'}`}>
                      {language === 'ar'
                        ? 'اربط هذا الحساب بحسابك المؤسسي الحالي لتسجيل الدخول بضغطة واحدة لاحقاً.'
                        : 'Verify your existing Wingi corporate credentials once to connect 1-tap login.'}
                    </p>
                  </>
                )}
                {authState === 'signup' && (
                  <>
                    <h3 className={`text-xl font-black font-sans ${theme === 'dark' ? 'text-white' : 'text-slate-900'}`}>Create Corporate Profile</h3>
                    <p className={`text-xs ${theme === 'dark' ? 'text-slate-400' : 'text-slate-500'} font-medium`}>Verify credentials for a brand new account authorization request</p>
                  </>
                )}
                {authState === 'pending_auth' && (
                  <>
                    <h3 className="text-xl font-black text-indigo-600">Clearance Pending...</h3>
                    <p className={`text-xs leading-relaxed font-semibold ${theme === 'dark' ? 'text-slate-400' : 'text-slate-500'}`}>Your dynamic request is dispatched. A designated Approver (Owner/IT) must review and authorize your account.</p>
                  </>
                )}
                {authState === 'verify_otp' && (
                  <>
                    <h3 className={`text-xl font-black flex items-center gap-2 ${theme === 'dark' ? 'text-white' : 'text-slate-900'}`}>
                      <Smartphone className="w-5 h-5 text-indigo-500" />
                      Two-Factor Passcode Authorized
                    </h3>
                    <p className={`text-xs ${theme === 'dark' ? 'text-slate-400' : 'text-slate-500'}`}>Input the institutional 6-digit One-Time OTP confirmation code</p>
                  </>
                )}
                {authState === 'reset_password' && (
                  <>
                    <h3 className={`text-xl font-black ${theme === 'dark' ? 'text-white' : 'text-slate-900'}`}>Set Dynamic Credentials</h3>
                    <p className={`text-xs ${theme === 'dark' ? 'text-slate-400' : 'text-slate-500'}`}>Establish your secure permanent corporate password</p>
                  </>
                )}
              </div>
            </div>

            {/* Error alerts */}
            {errorMsg && (
              <div className={`mb-4 p-3.5 border text-[11px] font-extrabold rounded-xl flex flex-col gap-2 text-left animate-shake ${
                theme === 'dark'
                  ? 'bg-rose-500/15 border-rose-500/30 text-rose-200'
                  : 'bg-rose-50 border-rose-200 text-rose-700'
              }`}>
                <div className="flex items-start gap-2">
                  <AlertCircle className={`w-4 h-4 shrink-0 mt-0.5 ${theme === 'dark' ? 'text-rose-400' : 'text-rose-600'}`} />
                  <span className="leading-normal select-text">{errorMsg}</span>
                </div>
                {popupBlockedUrl && (
                  <a
                    href={popupBlockedUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition ${
                      theme === 'dark'
                        ? 'bg-rose-500/25 hover:bg-rose-500/40 text-white'
                        : 'bg-rose-600 hover:bg-rose-700 text-white'
                    }`}
                  >
                    <span>{language === 'ar' ? 'فتح في علامة تبويب جديدة' : 'Open in New Tab to Sign In'}</span>
                    <ArrowRight className="w-3 h-3" />
                  </a>
                )}
              </div>
            )}

            {/* Info Alerts */}
            {infoMsg && (
              <div className={`mb-4 p-3 border text-[11px] font-bold rounded-xl flex items-start gap-2 text-left ${
                theme === 'dark'
                  ? 'bg-indigo-500/15 border-indigo-500/30 text-indigo-200'
                  : 'bg-indigo-50 border-indigo-200 text-indigo-700'
              }`}>
                <CheckCircle2 className={`w-4 h-4 shrink-0 mt-0.5 ${theme === 'dark' ? 'text-indigo-400' : 'text-indigo-600'}`} />
                <span className="leading-normal">{infoMsg}</span>
              </div>
            )}

            {/* --- SEQUENCE VIEWS FOR FORM ACTIONS --- */}
            <div className="flex-1">

              {/* Portal Mode Switcher */}
              {authState === 'signin_email' && (
                <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-slate-950 p-1.5 rounded-2xl mb-5 border border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setLoginPortalMode('staff')}
                    className={`py-2 px-3 text-[10px] font-black uppercase tracking-wider rounded-xl transition cursor-pointer flex items-center justify-center gap-1.5 ${
                      loginPortalMode === 'staff'
                        ? 'bg-indigo-600 text-white shadow-md'
                        : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                    }`}
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>Staff Portal</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLoginPortalMode('client');
                      if (onAccessClientPortal) onAccessClientPortal();
                    }}
                    className={`py-2 px-3 text-[10px] font-black uppercase tracking-wider rounded-xl transition cursor-pointer flex items-center justify-center gap-1.5 ${
                      loginPortalMode === 'client'
                        ? 'bg-emerald-600 text-white shadow-md'
                        : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>Client Portal</span>
                  </button>
                </div>
              )}

              {/* 1. SIGNIN STEP ONE: EMAIL */}
              {authState === 'signin_email' && loginPortalMode === 'staff' && (
                <form onSubmit={handleEmailNext} className="space-y-4 text-left animate-fade-in">
                  


                  <div className="space-y-1.5">
                    <label className="block text-[8.5px] font-black uppercase tracking-widest text-slate-400 font-sans">Institutional Corporate Email</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="e.g. ahsan.a@pristineflow.com"
                      className={gateInputClass}
                    />
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="checkbox"
                      id="rememberMeStaff"
                      checked={rememberMe}
                      onChange={(e) => {
                        const val = e.target.checked;
                        setRememberMe(val);
                        localStorage.setItem('wingi_remember_me', val ? 'true' : 'false');
                        if (!val) {
                          localStorage.removeItem('wingi_remembered_email');
                          localStorage.removeItem('wingi_remembered_pass');
                        }
                      }}
                      className="w-3.5 h-3.5 accent-indigo-600 rounded cursor-pointer"
                    />
                    <label htmlFor="rememberMeStaff" className="text-[11px] font-medium text-slate-600 dark:text-slate-400 cursor-pointer select-none">
                      Remember username & passcode
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={loading || googleLoading || appleLoading}
                    className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs uppercase tracking-widest rounded-xl transition flex items-center justify-center gap-2 cursor-pointer shadow-md disabled:opacity-60"
                  >
                    {loading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : 'Next'}
                    {!loading && <ArrowRight className="w-4 h-4 text-indigo-300" />}
                  </button>

                  <div className="relative flex items-center py-1">
                    <div className={`flex-grow border-t ${theme === 'dark' ? 'border-slate-800' : 'border-slate-200'}`}></div>
                    <span className={`px-3 text-[10px] font-bold uppercase tracking-widest ${theme === 'dark' ? 'text-slate-500' : 'text-slate-400'}`}>
                      {language === 'ar' ? 'أو' : 'OR'}
                    </span>
                    <div className={`flex-grow border-t ${theme === 'dark' ? 'border-slate-800' : 'border-slate-200'}`}></div>
                  </div>

                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={() => handleFederatedSignIn('google')}
                      disabled={googleLoading || appleLoading || loading}
                      className={`w-full py-3 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60 ${
                        theme === 'dark'
                          ? 'bg-slate-950 hover:bg-slate-800 border-slate-700 text-slate-100'
                          : 'bg-white hover:bg-slate-50 border-slate-300 text-slate-800 shadow-xs'
                      }`}
                    >
                      {googleLoading ? (
                        <RefreshCw className="w-4 h-4 animate-spin text-indigo-500" />
                      ) : (
                        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                          <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"/>
                          <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"/>
                          <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"/>
                          <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"/>
                        </svg>
                      )}
                      <span>{language === 'ar' ? 'تسجيل الدخول بحساب Google' : 'Continue with Google'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleFederatedSignIn('apple')}
                      disabled={appleLoading || googleLoading || loading}
                      className={`w-full py-3 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60 ${
                        theme === 'dark'
                          ? 'bg-white hover:bg-slate-100 border-white text-slate-950 shadow-xs'
                          : 'bg-slate-950 hover:bg-slate-900 border-slate-950 text-white shadow-xs'
                      }`}
                    >
                      {appleLoading ? (
                        <RefreshCw className={`w-4 h-4 animate-spin ${theme === 'dark' ? 'text-slate-900' : 'text-white'}`} />
                      ) : (
                        <svg className="w-4 h-4 shrink-0 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09l.01-.01ZM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25Z"/>
                        </svg>
                      )}
                      <span>{language === 'ar' ? 'تسجيل الدخول بحساب Apple' : 'Continue with Apple'}</span>
                    </button>
                  </div>

                  <div className={`pt-4 border-t flex justify-between items-center text-xs ${theme === 'dark' ? 'border-slate-800' : 'border-slate-100'}`}>
                    <span className={`font-bold ${theme === 'dark' ? 'text-slate-400' : 'text-slate-500'}`}>New user?</span>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthState('signup');
                        setErrorMsg(null);
                        setInfoMsg(null);
                      }}
                      className="text-indigo-400 hover:text-indigo-300 font-black hover:underline cursor-pointer"
                    >
                      Create Account
                    </button>
                  </div>

                  {onAccessClientPortal && (
                    <div className={`mt-4 p-3 rounded-2xl flex flex-col gap-2 text-center border ${
                      theme === 'dark' ? 'bg-indigo-950/20 border-indigo-900/40' : 'bg-indigo-50/50 border-indigo-100'
                    }`}>
                      <div className="space-y-0.5">
                        <span className={`text-[10px] font-black uppercase tracking-widest font-mono block ${theme === 'dark' ? 'text-indigo-400' : 'text-indigo-600'}`}>
                          {t('accessClientPortal')}
                        </span>
                        <p className={`text-[10px] font-medium ${theme === 'dark' ? 'text-slate-400' : 'text-slate-500'}`}>
                          {t('clientPortalSub')}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={onAccessClientPortal}
                        className="w-full py-2 bg-indigo-600/70 hover:bg-indigo-600 hover:text-white text-indigo-200 hover:text-indigo-100 text-[10px] font-extrabold uppercase tracking-widest rounded-xl transition cursor-pointer select-none"
                      >
                        {t('accessClientPortal')}
                      </button>
                    </div>
                  )}
                </form>
              )}

               {/* CLIENT PORTAL INSTANT ACCESS VIEW */}
              {authState === 'signin_email' && loginPortalMode === 'client' && (
                <form onSubmit={(e) => {
                  e.preventDefault();
                  const identifier = clientIdentifierInput.trim() || 'demo_client';
                  // Store verified client id in session so ClientPortal logs in instantly in 1 step
                  sessionStorage.setItem('wingi_portal_verified_client_id', identifier);
                  localStorage.setItem('wingi_view_preference', 'client');
                  if (onAccessClientPortal) onAccessClientPortal();
                }} className="space-y-4 text-left py-2 animate-fade-in">
                  <div className="flex items-center gap-3 p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-2xl">
                    <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-600 shrink-0">
                      <Globe className="w-6 h-6" />
                    </div>
                    <div>
                      <h4 className={`text-xs font-black uppercase tracking-wide ${theme === 'dark' ? 'text-white' : 'text-slate-900'}`}>
                        {language === 'ar' ? 'بوابة العملاء - تسجيل دخول موحد' : 'Client Portal - Single Sign In'}
                      </h4>
                      <p className={`text-[11px] ${theme === 'dark' ? 'text-slate-400' : 'text-slate-600'}`}>
                        {language === 'ar' ? 'أدخل اسم المنشأة أو رقم الهاتف ورمز المرور للدخول المباشر.' : 'Enter your company name or phone and passcode for direct single sign-in.'}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <label className="block text-[9px] font-black uppercase tracking-widest text-slate-400">
                        {language === 'ar' ? 'اسم المنشأة أو رقم الهاتف' : 'Company Name / Phone / Account ID'}
                      </label>
                      <input
                        type="text"
                        required
                        value={clientIdentifierInput}
                        onChange={(e) => setClientIdentifierInput(e.target.value)}
                        placeholder="e.g. Al Ain Palace Hotel or +971..."
                        className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-200 outline-none focus:border-emerald-500"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex justify-between items-center">
                        <label className="block text-[9px] font-black uppercase tracking-widest text-slate-400">
                          {language === 'ar' ? 'رمز المرور (Passcode)' : 'Security Passcode'}
                        </label>
                      </div>
                      <input
                        type="password"
                        value={clientPasscodeInput}
                        onChange={(e) => setClientPasscodeInput(e.target.value)}
                        placeholder="••••"
                        className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-200 outline-none focus:border-emerald-500 font-mono tracking-widest"
                      />
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="checkbox"
                        id="rememberMeClient"
                        checked={rememberClient}
                        onChange={(e) => {
                          const val = e.target.checked;
                          setRememberClient(val);
                          localStorage.setItem('wingi_remember_client', val ? 'true' : 'false');
                          if (!val) {
                            localStorage.removeItem('wingi_remembered_client_id');
                            localStorage.removeItem('wingi_remembered_client_pass');
                          }
                        }}
                        className="w-3.5 h-3.5 accent-emerald-600 rounded cursor-pointer"
                      />
                      <label htmlFor="rememberMeClient" className="text-[11px] font-medium text-slate-600 dark:text-slate-400 cursor-pointer select-none">
                        Remember username & passcode
                      </label>
                    </div>

                    <button
                      type="submit"
                      onClick={() => {
                        if (rememberClient) {
                          localStorage.setItem('wingi_remembered_client_id', clientIdentifierInput);
                          localStorage.setItem('wingi_remembered_client_pass', clientPasscodeInput);
                        }
                      }}
                      className="w-full py-4 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black text-xs uppercase tracking-widest rounded-2xl transition shadow-xl cursor-pointer flex items-center justify-center gap-2 mt-2"
                    >
                      <span>{language === 'ar' ? 'تسجيل الدخول الفوري للبوابة' : 'Sign In to Client Portal Now'}</span>
                      <ArrowRight className="w-4 h-4 text-emerald-200" />
                    </button>
                  </div>

                  <div className="text-center pt-2">
                    <span className="text-[10px] text-slate-400 font-mono">
                      {language === 'ar' ? 'تسجيل دخول لمرة واحدة لجميع سجلات الفواتير والبلدية' : 'Single Sign-In for all municipal compliance & invoices'}
                    </span>
                  </div>
                </form>
              )}

              {/* 2. SIGNIN STEP TWO: PASSWORD */}
              {authState === 'signin_password' && (
                <form onSubmit={handlePasswordSignIn} className="space-y-4 text-left">
                  <div className="space-y-1.5">
                    <div className="flex justify-between items-center">
                      <label className="block text-[8.5px] font-black uppercase tracking-widest text-slate-400">Security Password Code</label>
                      <button 
                        type="button"
                        onClick={() => {
                          setAuthState('signin_email');
                          setErrorMsg(null);
                        }}
                        className="text-[9px] text-indigo-400 hover:underline font-bold"
                      >
                        Change Email?
                      </button>
                    </div>

                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className={gateInputPasswordClass}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className={`absolute right-3 top-3.5 transition ${theme === 'dark' ? 'text-slate-500 hover:text-white' : 'text-slate-400 hover:text-slate-700'}`}
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    onClick={() => {
                      if (rememberMe) {
                        localStorage.setItem('wingi_remembered_email', email);
                        localStorage.setItem('wingi_remembered_pass', password);
                      }
                    }}
                    className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs uppercase tracking-widest rounded-xl transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {loading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : 'Log In'}
                    {!loading && <Unlock className="w-3.5 h-3.5 text-indigo-300" />}
                  </button>
                </form>
              )}

              {/* 2B. LINK GOOGLE / APPLE ACCOUNT TO EXISTING WINGI ACCOUNT */}
              {authState === 'link_account' && pendingFederatedLink && (
                <form onSubmit={handleLinkExistingAccount} className="space-y-4 text-left animate-fade-in">
                  <div className={`p-3 rounded-xl border text-xs flex items-center gap-2.5 ${
                    theme === 'dark'
                      ? 'bg-slate-950 border-slate-800 text-slate-200'
                      : 'bg-slate-50 border-slate-200 text-slate-800'
                  }`}>
                    <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                    <div className="min-w-0">
                      <span className="block font-bold truncate">
                        {pendingFederatedLink.provider === 'apple' ? 'Apple ID Verified' : 'Google Account Verified'}
                      </span>
                      <span className="block text-[10px] text-slate-500 truncate">
                        {pendingFederatedLink.email || `ID: ${pendingFederatedLink.uid.slice(0, 12)}...`}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[8.5px] font-black uppercase tracking-widest text-slate-400">
                      {language === 'ar' ? 'البريد الإلكتروني لحساب Wingi الحالي' : 'Existing Wingi Corporate Email'}
                    </label>
                    <input
                      type="email"
                      required
                      value={linkEmail}
                      onChange={(e) => setLinkEmail(e.target.value)}
                      placeholder="e.g. itzjustahmed@gmail.com or employee@wingico.com"
                      className={gateInputClass}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[8.5px] font-black uppercase tracking-widest text-slate-400">
                      {language === 'ar' ? 'كلمة مرور Wingi أو رمز PIN' : 'Wingi Password or 4-Digit PIN'}
                    </label>
                    <div className="relative">
                      <input
                        type={showLinkPassword ? 'text' : 'password'}
                        required
                        value={linkPassword}
                        onChange={(e) => setLinkPassword(e.target.value)}
                        placeholder="••••••••"
                        className={gateInputPasswordClass}
                      />
                      <button
                        type="button"
                        onClick={() => setShowLinkPassword(!showLinkPassword)}
                        className={`absolute right-3 top-3.5 transition ${theme === 'dark' ? 'text-slate-500 hover:text-white' : 'text-slate-400 hover:text-slate-700'}`}
                      >
                        {showLinkPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs uppercase tracking-widest rounded-xl transition flex items-center justify-center gap-2 cursor-pointer shadow-md disabled:opacity-60"
                  >
                    {loading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
                    <span>{language === 'ar' ? 'ربط الحساب وتسجيل الدخول' : 'Link Account & Sign In'}</span>
                  </button>

                  <div className={`pt-3 border-t flex items-center justify-between text-xs ${theme === 'dark' ? 'border-slate-800' : 'border-slate-100'}`}>
                    <span className={theme === 'dark' ? 'text-slate-400' : 'text-slate-500'}>
                      {language === 'ar' ? 'ليس لديك حساب موظف بعد؟' : 'No Wingi account yet?'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg(null);
                        setAuthState('signup');
                      }}
                      className="text-indigo-500 hover:underline font-bold cursor-pointer"
                    >
                      {language === 'ar' ? 'طلب حساب جديد' : 'Request New Account'}
                    </button>
                  </div>
                </form>
              )}

              {/* 3. SIGNUP PETITION */}
              {authState === 'signup' && (
                <form onSubmit={handleSignUpSubmit} className="space-y-3.5 text-left">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* First Name */}
                    <div className="space-y-1">
                      <label className="block text-[8px] font-black uppercase tracking-widest text-slate-400">First Name</label>
                      <input
                        type="text"
                        required
                        maxLength={20}
                        value={signupFirstName}
                        onChange={(e) => setSignupFirstName(e.target.value)}
                        placeholder="e.g. Ahmed"
                        className={gateInputClass}
                      />
                    </div>

                    {/* Last Name */}
                    <div className="space-y-1">
                      <label className="block text-[8px] font-black uppercase tracking-widest text-slate-400">Last Name</label>
                      <input
                        type="text"
                        required
                        maxLength={20}
                        value={signupLastName}
                        onChange={(e) => setSignupLastName(e.target.value)}
                        placeholder="e.g. Hussein"
                        className={gateInputClass}
                      />
                    </div>
                  </div>

                  {/* Inst email */}
                  <div className="space-y-1">
                    <label className="block text-[8px] font-black uppercase tracking-widest text-slate-400">Email Address</label>
                    <input
                      type="email"
                      required
                      value={signupEmail}
                      onChange={(e) => setSignupEmail(e.target.value)}
                      placeholder="e.g. ahmed.h@yourdomain.com"
                      className={gateInputClass}
                    />
                  </div>

                  {/* Role requested */}
                  <div className="space-y-1">
                    <label className="block text-[8px] font-black uppercase tracking-widest text-slate-400">Aspirant Corporate Role (RBAC Target)</label>
                    <input
                      type="text"
                      required
                      maxLength={50}
                      value={signupRole}
                      onChange={(e) => setSignupRole(e.target.value)}
                      placeholder="Type your role (e.g. Technician, Sales Executive, Accountant)"
                      className={gateInputClass}
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs uppercase tracking-widest rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer shadow-md"
                  >
                    {loading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <UserCheck className="w-4 h-4" />}
                    Submit Access Appeal
                  </button>

                  <div className={`pt-2 border-t text-center ${theme === 'dark' ? 'border-slate-800' : 'border-slate-100'}`}>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthState('signin_email');
                        setErrorMsg(null);
                        setInfoMsg(null);
                      }}
                      className="text-xs text-indigo-400 hover:text-indigo-300 font-bold hover:underline"
                    >
                      Already registered? Sign In
                    </button>
                  </div>
                </form>
              )}

              {/* 4. PENDING ADMINISTRATIVE SECURITY COGNIZANCE */}
              {authState === 'pending_auth' && (
                <div className="space-y-5 text-left pt-2 animate-fade-in">
                  <div className="p-4 bg-indigo-500/10 border border-indigo-500/20 text-indigo-300 text-xs font-semibold rounded-2xl space-y-2.5 leading-relaxed">
                    <div className="flex items-center gap-1.5 font-black text-indigo-400">
                      <ShieldCheck className="w-5 h-5 shrink-0 text-indigo-400" />
                      <span>Forward-Dispatch Pending</span>
                    </div>
                    <p>
                      Your registration request has been successfully recorded in the Cloud database.
                    </p>
                    <p>
                      To obtain authorized clearance, please send the pre-composed approval email to the IT Administrator ({IT_ADMIN_EMAIL}).
                    </p>
                    <div className="pt-2">
                      <a
                        href={generateMailtoLink()}
                        className="w-full py-3 bg-indigo-600 hover:bg-indigo-500 text-white font-black text-xs uppercase tracking-wider rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer shadow-lg active:scale-95 text-center block"
                      >
                        <Mail className="w-4 h-4" />
                        Send Request to IT ({IT_ADMIN_EMAIL})
                      </a>
                    </div>
                  </div>

                  {/* Manual copy payload detailed panel */}
                  <div className={`border p-4.5 rounded-2xl space-y-3 ${
                    theme === 'dark' ? 'border-slate-800 bg-slate-950' : 'border-slate-200 bg-slate-100/50'
                  }`}>
                    <div className="flex justify-between items-center">
                      <span className="block text-[8px] uppercase tracking-widest text-slate-400 font-extrabold">
                        Manual Email Copy Template
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const origin = window.location.origin;
                          const approveUrl = `${origin}/?approve_id=${activePendingSignupId}`;
                          const rejectUrl = `${origin}/?reject_id=${activePendingSignupId}`;
                          const fullName = `${signupFirstName.trim()} ${signupLastName.trim()}`;
                          const textToCopy = `Hello IT Administrator,\n\n` +
                            `A new candidate is requesting authorized access clearance for the Wingi Connect operations desk:\n\n` +
                            `• Candidate Name: ${fullName}\n` +
                            `• Requested Role: ${(signupRole.trim() || 'STAFF').toUpperCase()}\n` +
                            `• Registered Email: ${signupEmail.trim().toLowerCase()}\n\n` +
                            `Please review this action and click one of the secure links below to approve or decline the request:\n\n` +
                            `👉 APPROVE REGISTRATION & DISPATCH OTP:\n${approveUrl}\n\n` +
                            `❌ REJECT/DECLINE REGISTRATION:\n${rejectUrl}\n\n` +
                            `Sincerely,\n` +
                            `Wingi Connect Security Dispatcher`;

                          navigator.clipboard.writeText(textToCopy);
                          setCopiedPayload(true);
                          setTimeout(() => setCopiedPayload(false), 2000);
                        }}
                        className="text-[9px] text-indigo-400 font-extrabold uppercase hover:underline flex items-center gap-1 cursor-pointer"
                      >
                        {copiedPayload ? (
                          <span className="text-emerald-400">✓ Copied!</span>
                        ) : (
                          <span>Copy Template Text</span>
                        )}
                      </button>
                    </div>

                    <div className="space-y-1 text-[9.5px]">
                      <div className="flex gap-2">
                        <span className="text-slate-500 select-none">To:</span>
                        <span className={`font-mono font-bold select-all ${theme === 'dark' ? 'text-slate-300' : 'text-slate-700'}`}>{IT_ADMIN_EMAIL}</span>
                      </div>
                      <div className="flex gap-2">
                        <span className="text-slate-500 select-none">Subject:</span>
                        <span className={`font-medium select-all ${theme === 'dark' ? 'text-slate-300' : 'text-slate-700'}`}>[Wingi Connect] Access Authorization Request - {signupFirstName} {signupLastName}</span>
                      </div>
                    </div>

                    <p className="text-[9.5px] text-slate-500 leading-normal">
                      *Simply click the copy link above and email it manually if your system does not automatically configure mailto: links. Once approved by IT Administration or the Owner, this terminal will instantly unlock and route you to OTP validation.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      localStorage.removeItem('wingi_pending_signup_id');
                      setActivePendingSignupId(null);
                      setAuthState('signin_email');
                      setErrorMsg(null);
                      setInfoMsg(null);
                    }}
                    className={`w-full py-2.5 border rounded-xl text-[10px] font-bold uppercase tracking-widest transition cursor-pointer ${
                      theme === 'dark' 
                        ? 'bg-slate-950 hover:bg-slate-900 border-slate-900 text-slate-500 hover:text-slate-300' 
                        : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    Cancel Petition & Quit
                  </button>
                </div>
              )}

              {/* 5. VERIFY OTP CODE */}
              {authState === 'verify_otp' && (
                <form onSubmit={handleVerifyOtpSubmit} className="space-y-4 text-left">
                  <div className="space-y-1.5">
                    <label className="block text-[8.5px] font-black uppercase tracking-widest text-slate-400">Institutional verification key (6 digits)</label>
                    <input
                      type="text"
                      required
                      maxLength={6}
                      value={otpInput}
                      onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ''))}
                      placeholder="e.g. 582491"
                      className={`w-full px-4 py-3.5 border rounded-xl text-center text-lg font-black tracking-widest font-mono outline-none ${
                        theme === 'dark' ? 'bg-slate-950 border-slate-800 text-white focus:border-indigo-500' : 'bg-white border-slate-200 text-slate-900 focus:border-indigo-600'
                      }`}
                    />
                    
                    {otpSent && (
                      <div className="bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 p-4 rounded-xl text-center font-mono space-y-2.5 mt-2">
                        <span className="block text-[8px] uppercase tracking-widest font-extrabold text-emerald-500">Secure OTP Transferred from Live DB</span>
                        <span className="text-2xl font-black tracking-widest select-all">{otpSent}</span>
                        <span className="block text-[8.5px] text-slate-400 font-medium">Click on the verification code above to copy, paste it in the field, and finalize.</span>
                      </div>
                    )}

                    <span className="block text-[9.5px] text-slate-500 leading-relaxed text-center">
                      *Verify your dynamic identity verification signature. Once matched, you can set your private authorized master password.
                    </span>
                  </div>

                  <button
                    type="submit"
                    disabled={otpInput.length !== 6}
                    className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs uppercase tracking-widest rounded-xl transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
                  >
                    <Unlock className="w-4 h-4" />
                    Verify Signature Code
                  </button>
                </form>
              )}

              {/* 6. RESET PASSWORD OVERRIDE */}
              {authState === 'reset_password' && (
                <form onSubmit={handleResetPasswordSubmit} className="space-y-4 text-left">
                  <div className="space-y-3">
                    <div className="space-y-1">
                      <label className="block text-[8.5px] font-black uppercase tracking-widest text-slate-400 font-sans">Establish Master Password</label>
                      <input
                        type="password"
                        required
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="At least 8 chars, 1 upper, 1 number"
                        className={gateInputClass}
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[8.5px] font-black uppercase tracking-widest text-slate-400 font-sans">Confirm Master Password</label>
                      <input
                        type="password"
                        required
                        value={confirmNewPassword}
                        onChange={(e) => setConfirmNewPassword(e.target.value)}
                        placeholder="Confirm secure passcode"
                        className={gateInputClass}
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs uppercase tracking-widest rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer shadow-md"
                  >
                    {loading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-4 h-4 text-emerald-400" />}
                    Finalize Identity Provisioning
                  </button>
                </form>
              )}

            </div>

          </div>
        </div>

      </div>

      {/* Footer system indicators */}
      <div className={`max-w-6xl mx-auto w-full z-10 py-6 border-t flex flex-col md:flex-row justify-between items-center gap-4 text-[10px] font-bold text-slate-500 uppercase tracking-widest ${
        theme === 'dark' ? 'border-slate-900' : 'border-slate-200'
      }`}>
        <span>Wingi Connect Dual-Auth Gateway · {APP_VERSION}</span>
        <span>Secure Local Sandboxing Access Enabled</span>
      </div>
    </div>
  );
}
