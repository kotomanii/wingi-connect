import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  db,
  auth,
  googleProvider,
  appleProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  sendPasswordResetEmail,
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
import { WingiInlineLoader } from './WingiLoader';
import { AuthFloatingField, AuthPrimaryButton } from './AuthFloatingField';
import {
  Lock,
  Unlock,
  AlertCircle,
  Mail,
  CheckCircle2,
  UserCheck,
  ArrowRight,
  ArrowLeft,
  ShieldCheck,
  Smartphone,
  Sun,
  Moon,
  Globe,
  User as UserIcon,
  Briefcase,
  Home,
  Copy,
  Check,
  KeyRound,
  Droplets,
  CalendarCheck,
  FileCheck2,
  ScanFace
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
import {
  authenticateWithFaceId,
  getBiometricLabel,
  getEnrolledFaceIdCredentials,
  isPlatformAuthenticatorAvailable,
  registerFaceIdCredential,
  type FaceIdCredentialRecord,
} from '../utils/biometricAuth';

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
  // Navigation states: 'signin_email' | 'signin_password' | 'forgot_password' | 'link_account' | 'signup' | 'pending_auth' | 'verify_otp' | 'reset_password'
  const [authState, setAuthState] = useState<'signin_email' | 'signin_password' | 'forgot_password' | 'link_account' | 'signup' | 'pending_auth' | 'verify_otp' | 'reset_password'>('signin_email');
  const [loginPortalMode, setLoginPortalMode] = useState<'staff' | 'client'>('staff');

  // Input states
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loginSuccess, setLoginSuccess] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotSubmitted, setForgotSubmitted] = useState(false);
  const [forgotFirebaseSent, setForgotFirebaseSent] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [appleLoading, setAppleLoading] = useState(false);
  const [faceIdLoading, setFaceIdLoading] = useState(false);
  const [faceIdAvailable, setFaceIdAvailable] = useState(false);
  const [enrolledFaceIds, setEnrolledFaceIds] = useState<FaceIdCredentialRecord[]>(() =>
    getEnrolledFaceIdCredentials()
  );
  const [enableFaceIdAfterLogin, setEnableFaceIdAfterLogin] = useState(false);
  const [showFaceIdEnrollHint, setShowFaceIdEnrollHint] = useState(false);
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
    let mounted = true;
    isPlatformAuthenticatorAvailable()
      .then((avail) => {
        if (mounted) setFaceIdAvailable(avail);
      })
      .catch(() => {});
    setEnrolledFaceIds(getEnrolledFaceIdCredentials());
    return () => {
      mounted = false;
    };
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
    if (authState === 'signin_password' || authState === 'forgot_password') {
      setForgotSubmitted(false);
      setForgotFirebaseSent(false);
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

  // --- WEBAUTHN FACE ID / BIOMETRIC SIGN IN ---
  const handleFaceIdSignIn = async () => {
    if (loading || googleLoading || appleLoading || faceIdLoading || loginSuccess) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setPopupBlockedUrl(null);

    const currentEnrolled = getEnrolledFaceIdCredentials();
    setEnrolledFaceIds(currentEnrolled);

    if (currentEnrolled.length === 0) {
      setShowFaceIdEnrollHint(true);
      setEnableFaceIdAfterLogin(true);
      setInfoMsg(
        language === 'ar'
          ? 'لم يتم تفعيل Face ID على هذا الجهاز بعد. أدخل بريدك وكلمة المرور أدناه لتسجيل الدخول وتفعيل Face ID فوراً للمرات القادمة.'
          : 'Face ID is not enabled on this device yet. Sign in once with your email and password below to activate Face ID for next time.'
      );
      return;
    }

    setFaceIdLoading(true);
    try {
      const preferred = email.trim().includes('@') ? email.trim().toLowerCase() : undefined;
      const result = await authenticateWithFaceId(preferred, language);

      if (!result.ok || !result.credential) {
        if (result.errorCode === 'iframe_blocked' && typeof window !== 'undefined') {
          setPopupBlockedUrl(window.location.href);
        }
        if (result.errorCode === 'no_enrollment') {
          setShowFaceIdEnrollHint(true);
          setEnableFaceIdAfterLogin(true);
          setInfoMsg(result.message || null);
        } else {
          setErrorMsg(
            result.message ||
              (language === 'ar' ? 'تعذر التحقق عبر Face ID.' : 'Face ID verification failed.')
          );
        }
        return;
      }

      const enrolled = result.credential;
      const normEmail = enrolled.email.trim().toLowerCase();
      const canonicalNorm = getCanonicalEmail(normEmail);

      // 1. Resolve instantly from live in-memory profiles (avoids slow cold Firestore round-trips)
      let finalProfile: UserProfile | null =
        availableProfiles?.find(
          (p) =>
            p.email &&
            (p.email.trim().toLowerCase() === normEmail || getCanonicalEmail(p.email) === canonicalNorm)
        ) || null;

      // 2. Only hit Firestore if not already loaded in memory, with a fast 1.8s timeout so login never hangs
      if (!finalProfile) {
        try {
          const q = query(collection(db, 'user_profiles'), where('email', '==', canonicalNorm || normEmail));
          const snap = await Promise.race([
            getDocs(q),
            new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1800)),
          ]);
          if (snap && !snap.empty) {
            const d = snap.docs[0];
            finalProfile = { id: d.id, ...(d.data() as Omit<UserProfile, 'id'>) } as UserProfile;
          }
        } catch (lookupErr) {
          console.warn('Face ID profile refresh fallback:', lookupErr);
        }
      }

      // 3. Fallback to bootstrap seed descriptors if matching
      if (!finalProfile) {
        const seedMatch = DEFAULT_SEED_ACCOUNTS.find(
          (s) => s.email.toLowerCase() === normEmail || getCanonicalEmail(s.email) === canonicalNorm
        );
        if (seedMatch) {
          finalProfile = {
            id: 'seed_' + seedMatch.role,
            name: seedMatch.name,
            role: seedMatch.role as UserRole,
            email: canonicalNorm || seedMatch.email,
            avatarColor: 'bg-[#138d93]',
            passcode: seedMatch.passcodeHash,
            password: seedMatch.passwordHash,
          };
        }
      }

      if (!finalProfile) {
        setErrorMsg(
          language === 'ar'
            ? 'تم التحقق من Face ID لكن لم يعد لهذا الحساب ملف موظف نشط في الدليل.'
            : 'Face ID verified, but this account is no longer active in the Wingi staff directory.'
        );
        return;
      }

      setLoginSuccess(true);
      onSignInSuccess(finalProfile);
    } finally {
      setFaceIdLoading(false);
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

  // --- UNIFIED SIGN IN (EMAIL OR USERNAME + PASSWORD, PRESERVING ALL EXISTING AUTH LOGIC) ---
  const handleUnifiedSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || loginSuccess) return;
    setErrorMsg(null);
    setInfoMsg(null);

    const rawIdentifier = email.trim().toLowerCase();
    if (!rawIdentifier) {
      setErrorMsg(
        language === 'ar'
          ? 'يرجى إدخال البريد الإلكتروني أو اسم المستخدم.'
          : 'Please enter your email address or username.'
      );
      return;
    }

    if (!password) {
      setErrorMsg(
        language === 'ar'
          ? 'يرجى إدخال كلمة المرور أو رمز الدخول.'
          : 'Please enter your password or passcode.'
      );
      return;
    }

    setLoading(true);

    try {
      const canonicalNorm = rawIdentifier.includes('@') ? getCanonicalEmail(rawIdentifier) : '';

      const matchesIdentifier = (candidateEmail?: string, candidateName?: string) => {
        const cEmail = (candidateEmail || '').trim().toLowerCase();
        const cName = (candidateName || '').trim().toLowerCase();
        const cPrefix = cEmail.split('@')[0] || '';
        if (rawIdentifier.includes('@')) {
          return cEmail === rawIdentifier || (canonicalNorm !== '' && getCanonicalEmail(cEmail) === canonicalNorm);
        }
        return (
          cEmail === rawIdentifier ||
          cPrefix === rawIdentifier ||
          cName === rawIdentifier
        );
      };

      // 1. Check availableProfiles prop
      let resolvedProfile: UserProfile | null = null;
      const propMatch = availableProfiles?.find((p) => matchesIdentifier(p.email, p.name));
      if (propMatch) {
        resolvedProfile = { ...propMatch };
      }

      // 2. Check DEFAULT_SEED_ACCOUNTS (digest-backed)
      const seedMatch = DEFAULT_SEED_ACCOUNTS.find((s) => matchesIdentifier(s.email, s.name));
      if (!resolvedProfile && seedMatch) {
        resolvedProfile = {
          id: 'seed_' + seedMatch.role,
          name: seedMatch.name,
          role: seedMatch.role as UserRole,
          email: seedMatch.email,
          avatarColor: 'bg-[#138d93]',
          passcode: seedMatch.passcodeHash,
          password: seedMatch.passwordHash,
        };
      }

      // 3. Query Firestore user_profiles
      let matchedDocId = resolvedProfile?.id || '';
      let storedData: Record<string, any> | null = null;
      try {
        if (rawIdentifier.includes('@')) {
          const q = query(collection(db, 'user_profiles'), where('email', '==', canonicalNorm || rawIdentifier));
          const querySnapshot = await getDocs(q);
          if (!querySnapshot.empty) {
            const docSnap = querySnapshot.docs[0];
            storedData = (docSnap.data() || {}) as Record<string, any>;
            matchedDocId = docSnap.id;
            resolvedProfile = {
              id: docSnap.id,
              ...(storedData as Omit<UserProfile, 'id'>),
            } as UserProfile;
          }
        }
        if (!resolvedProfile) {
          const allSnap = await getDocs(collection(db, 'user_profiles'));
          allSnap.forEach((docSnap: any) => {
            if (resolvedProfile) return;
            const d = (docSnap.data() || {}) as Record<string, any>;
            if (matchesIdentifier(d.email, d.name)) {
              storedData = d;
              matchedDocId = docSnap.id;
              resolvedProfile = {
                id: docSnap.id,
                ...(d as Omit<UserProfile, 'id'>),
              } as UserProfile;
            }
          });
        }
      } catch (lookupErr) {
        console.warn('Directory lookup fallback:', lookupErr);
      }

      if (!resolvedProfile) {
        setErrorMsg(
          language === 'ar'
            ? 'تعذر العثور على هذا الحساب في دليل الموظفين. يرجى التحقق من البيانات أو طلب حساب جديد.'
            : 'Account not found in the Wingi directory. Check your email/username or request access.'
        );
        return;
      }

      const normEmail = (resolvedProfile.email || '').trim().toLowerCase();
      const canonicalFinal = getCanonicalEmail(normEmail);
      const isOwner = isOwnerEmail(normEmail);
      const finalSeedMatch = DEFAULT_SEED_ACCOUNTS.find(
        (s) => s.email.toLowerCase() === normEmail || getCanonicalEmail(s.email) === canonicalFinal
      );

      // Re-fetch authoritative stored password/passcode if resolved from propMatch
      if (!storedData && normEmail) {
        const verifySnap = await getDocs(
          query(collection(db, 'user_profiles'), where('email', '==', canonicalFinal || normEmail))
        ).catch(() => ({ empty: true, docs: [] } as any));
        if (verifySnap && !verifySnap.empty) {
          storedData = (verifySnap.docs[0].data() || {}) as Record<string, any>;
          matchedDocId = verifySnap.docs[0].id;
        }
      }

      const storedPassword =
        storedData?.password || finalSeedMatch?.passwordHash || resolvedProfile.password || BOOTSTRAP_STAFF_PASSWORD_HASH;
      const storedPasscode =
        storedData?.passcode || finalSeedMatch?.passcodeHash || resolvedProfile.passcode || '';
      const storedRole = (storedData?.role || resolvedProfile.role) as UserRole;
      const storedName = storedData?.name || resolvedProfile.name;

      const isValidPassword =
        verifySecret(password, storedPassword) ||
        verifySecret(password, storedPasscode) ||
        (isOwner && (verifySecret(password, BOOTSTRAP_OWNER_PASSWORD_HASH) || verifySecret(password, BOOTSTRAP_OWNER_PIN_HASH)));

      if (!isValidPassword) {
        setErrorMsg(
          language === 'ar'
            ? 'كلمة المرور أو رمز الدخول غير صحيح. يرجى المحاولة مرة أخرى.'
            : 'Incorrect password or passcode. Please try again or reset your password.'
        );
        return;
      }

      if (rememberMe) {
        localStorage.setItem('wingi_remembered_email', email.trim());
        localStorage.setItem('wingi_remembered_pass', password);
      } else {
        localStorage.removeItem('wingi_remembered_email');
        localStorage.removeItem('wingi_remembered_pass');
      }

      setMatchingProfile(resolvedProfile);
      setLoginSuccess(true);
      setInfoMsg(
        language === 'ar'
          ? `مرحباً ${storedName}، جاري تسجيل الدخول...`
          : `Welcome back, ${storedName}. Signing you in...`
      );

      const finalProfile: UserProfile = {
        ...resolvedProfile,
        ...(storedData || {}),
        id: matchedDocId || resolvedProfile.id,
        name: storedName,
        email: canonicalFinal || normEmail,
        role: storedRole,
        avatarColor: storedData?.avatarColor || resolvedProfile.avatarColor || 'bg-[#138d93]',
        passcode: storedPasscode,
        password: storedPassword,
        photo: storedData?.photo || resolvedProfile.photo,
      };

      if (enableFaceIdAfterLogin) {
        try {
          const enrollRes = await registerFaceIdCredential(finalProfile, language);
          if (enrollRes.ok) {
            setEnrolledFaceIds(getEnrolledFaceIdCredentials());
            setInfoMsg(
              language === 'ar'
                ? `تم تفعيل Face ID ومرحباً ${storedName}!`
                : `Face ID enabled! Welcome back, ${storedName}.`
            );
          }
        } catch {
          // Non-fatal: still let the user finish signing in with verified password
        }
      }

      window.setTimeout(() => {
        onSignInSuccess(finalProfile);
      }, 360);
    } catch (err: any) {
      console.error('Unified sign-in error:', err);
      setErrorMsg(
        language === 'ar'
          ? 'حدث خطأ أثناء التحقق من بيانات الدخول. يرجى المحاولة مرة أخرى.'
          : 'Unable to verify credentials right now. Please check your connection and try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  // --- REAL PASSWORD RECOVERY FLOW (Firebase Reset Email + IT Administrator Dispatch) ---
  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setErrorMsg(null);
    setInfoMsg(null);

    const targetEmail = forgotEmail.trim().toLowerCase();
    if (!targetEmail || !targetEmail.includes('@')) {
      setErrorMsg(
        language === 'ar'
          ? 'يرجى إدخال بريد إلكتروني صالح لإعادة تعيين كلمة المرور.'
          : 'Please enter a valid corporate email address.'
      );
      return;
    }

    setLoading(true);
    let firebaseResetDispatched = false;

    try {
      await sendPasswordResetEmail(auth, targetEmail);
      firebaseResetDispatched = true;
    } catch (fbErr: any) {
      const code = String(fbErr?.code || '');
      // auth/user-not-found or missing email-password provider is expected for directory-only staff accounts
      if (code === 'auth/too-many-requests') {
        setErrorMsg(
          language === 'ar'
            ? 'محاولات كثيرة متتالية. يرجى الانتظار قليلاً ثم المحاولة مرة أخرى.'
            : 'Too many reset attempts. Please wait a moment and try again.'
        );
        setLoading(false);
        return;
      }
    }

    // Best-effort push alert to Owner / IT devices so directory-managed accounts get fast help
    fetch('/api/send-push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        audience: 'employees',
        title: 'Password Reset Request',
        body: `Account ${targetEmail} requested a password reset on Wingi Connect.`
      })
    }).catch(() => {});

    setForgotFirebaseSent(firebaseResetDispatched);
    setForgotSubmitted(true);
    setInfoMsg(
      firebaseResetDispatched
        ? language === 'ar'
          ? `تم إرسال رابط إعادة التعيين إلى ${targetEmail}. تحقق من بريدك الوارد أو مجلد الرسائل غير المرغوب فيها.`
          : `If ${targetEmail} uses email sign-in, a password reset link has been sent. You can also notify IT below for directory passwords.`
        : language === 'ar'
          ? `تم تسجيل طلب إعادة التعيين للحساب ${targetEmail}. أرسل رسالة الدعم أدناه إلى مسؤول تقنية المعلومات لإعادة تعيين رمز الدخول المؤسسي.`
          : `Reset request prepared for ${targetEmail}. Use the IT support button below to receive a new corporate password or passcode.`
    );
    setLoading(false);
  };

  const generateResetMailtoLink = () => {
    const targetEmail = forgotEmail.trim().toLowerCase() || email.trim().toLowerCase();
    const subject = `[Wingi Connect] Password Reset Request - ${targetEmail}`;
    const body =
      `Hello IT Administrator,\n\n` +
      `I am requesting a password/passcode reset for my Wingi Connect account:\n\n` +
      `• Account Email: ${targetEmail}\n` +
      `• Requested At: ${new Date().toISOString()}\n\n` +
      `Thank you.`;
    return `mailto:${IT_ADMIN_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };

  const isDark = theme === 'dark';

  const brandFeatures = [
    {
      icon: <Droplets className="w-[18px] h-[18px]" />,
      title: language === 'ar' ? 'عمليات الصيانة والامتثال' : 'Field Operations & Compliance',
      desc: language === 'ar' ? 'إدارة السجلات والشهادات الرقمية بدقة.' : 'Digital logs, media, and municipal certificates.',
    },
    {
      icon: <CalendarCheck className="w-[18px] h-[18px]" />,
      title: language === 'ar' ? 'جدولة الفرق والمسارات' : 'Smart Crew Scheduling',
      desc: language === 'ar' ? 'تنسيق الزيارات اليومية والمتابعة الفورية.' : 'Coordinate routes, dispatches, and client updates.',
    },
    {
      icon: <FileCheck2 className="w-[18px] h-[18px]" />,
      title: language === 'ar' ? 'الفوترة وبوابة العملاء' : 'Unified Billing & Client Portal',
      desc: language === 'ar' ? 'وصول فوري للفواتير وسجلات الخدمة.' : 'Instant invoice visibility and service history.',
    },
  ];

  const backButton = authState !== 'signin_email' && (
    <button
      type="button"
      onClick={handleBack}
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12.5px] font-medium transition-colors cursor-pointer select-none ${
        isDark
          ? 'text-slate-300 hover:text-white hover:bg-white/5'
          : 'text-slate-600 hover:text-[#11181c] hover:bg-slate-100'
      }`}
    >
      <ArrowLeft className={`w-4 h-4 text-[#23bcc3] ${isRtl ? 'rotate-180' : ''}`} />
      <span>{language === 'ar' ? 'رجوع' : 'Back'}</span>
    </button>
  );

  const authHeader = (() => {
    switch (authState) {
      case 'signin_email':
        return {
          title: language === 'ar' ? 'مرحباً بعودتك' : 'Welcome back',
          subtitle:
            language === 'ar'
              ? 'سجّل الدخول إلى حساب Wingi Connect للمتابعة'
              : 'Sign in to your Wingi Connect workspace to continue',
        };
      case 'signin_password':
        return {
          title: language === 'ar' ? 'أدخل كلمة المرور' : 'Enter your password',
          subtitle:
            language === 'ar'
              ? 'أكمل التحقق للوصول إلى لوحة العمليات'
              : 'Verify your credentials to access your workspace',
        };
      case 'forgot_password':
        return {
          title: language === 'ar' ? 'استعادة كلمة المرور' : 'Reset password',
          subtitle:
            language === 'ar'
              ? 'أدخل بريدك المؤسسي وسنساعدك في استعادة الوصول'
              : 'Enter your registered email to restore account access',
        };
      case 'link_account':
        return {
          title:
            language === 'ar'
              ? `ربط حساب ${pendingFederatedLink?.provider === 'apple' ? 'Apple' : 'Google'}`
              : `Link ${pendingFederatedLink?.provider === 'apple' ? 'Apple' : 'Google'} account`,
          subtitle:
            language === 'ar'
              ? 'أدخل بيانات Wingi مرة واحدة لتفعيل الدخول السريع'
              : 'Verify your Wingi credentials once to enable one-tap sign-in',
        };
      case 'signup':
        return {
          title: language === 'ar' ? 'طلب حساب جديد' : 'Request an account',
          subtitle:
            language === 'ar'
              ? 'أرسل طلبك لمراجعة واعتماد مسؤول تقنية المعلومات'
              : 'Submit your details for administrator approval',
        };
      case 'pending_auth':
        return {
          title: language === 'ar' ? 'بانتظار الاعتماد' : 'Approval pending',
          subtitle:
            language === 'ar'
              ? 'تم حفظ طلبك بنجاح وبانتظار موافقة الإدارة'
              : 'Your request is saved and awaiting administrator review',
        };
      case 'verify_otp':
        return {
          title: language === 'ar' ? 'التحقق من الرمز' : 'Verify access code',
          subtitle:
            language === 'ar'
              ? 'أدخل رمز التحقق المكون من 6 أرقام للمتابعة'
              : 'Enter your 6-digit one-time verification code',
        };
      case 'reset_password':
        return {
          title: language === 'ar' ? 'إنشاء كلمة مرور جديدة' : 'Set your password',
          subtitle:
            language === 'ar'
              ? 'اختر كلمة مرور قوية لتأمين حسابك'
              : 'Choose a secure password to finish activating your account',
        };
    }
  })();

  return (
    <div
      className={`min-h-[100dvh] flex flex-col lg:flex-row font-sans overflow-x-clip ${
        isDark ? 'bg-[#0e1418] text-slate-100' : 'bg-[#f4f7f8] text-[#11181c]'
      }`}
      dir={isRtl ? 'rtl' : 'ltr'}
    >
      {/* ==================== DESKTOP BRAND PANEL ==================== */}
      <aside className="hidden lg:flex lg:w-[46%] xl:w-[44%] relative flex-col justify-between p-10 xl:p-14 bg-[#0d161a] text-white overflow-hidden shrink-0">
        {/* Subtle GPU-animated turquoise atmospheric orbs */}
        <div
          aria-hidden="true"
          className="wingi-orb-a pointer-events-none absolute -top-24 -start-24 w-[420px] h-[420px] rounded-full"
          style={{
            background: 'radial-gradient(circle, rgba(35,188,195,0.28) 0%, rgba(35,188,195,0.06) 48%, transparent 72%)',
          }}
        />
        <div
          aria-hidden="true"
          className="wingi-orb-b pointer-events-none absolute -bottom-32 -end-20 w-[460px] h-[460px] rounded-full"
          style={{
            background: 'radial-gradient(circle, rgba(35,188,195,0.18) 0%, rgba(16,96,102,0.08) 46%, transparent 72%)',
          }}
        />

        {/* Delicate concentric water-drop ripple rings */}
        <div aria-hidden="true" className="pointer-events-none absolute top-[34%] start-[50%] -translate-x-1/2 -translate-y-1/2 w-[380px] h-[380px]">
          <div className="wingi-ripple-ring absolute inset-0 rounded-full border border-[#23bcc3]/20" />
          <div
            className="wingi-ripple-ring absolute inset-10 rounded-full border border-[#23bcc3]/15"
            style={{ animationDelay: '1.8s' }}
          />
          <div
            className="wingi-ripple-ring absolute inset-20 rounded-full border border-[#23bcc3]/10"
            style={{ animationDelay: '3.6s' }}
          />
        </div>

        {/* Subtle geometric top hairline */}
        <div className="relative z-10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-white/10 border border-white/10 flex items-center justify-center p-1.5">
              <WingiLogo size="xs" isLink={false} />
            </div>
            <div className="text-start">
              <span className="block text-[17px] font-bold tracking-tight text-white leading-none">
                Wingi Connect
              </span>
              <span className="block text-[12px] text-[#7fe0e4]/85 mt-1">
                {language === 'ar' ? 'منصة إدارة العمليات' : 'Operations Suite'}
              </span>
            </div>
          </div>
        </div>

        {/* Center Identity Showcase */}
        <div className="relative z-10 my-auto py-10 space-y-8 max-w-md">
          <div className="space-y-4">
            <div className="inline-flex items-center justify-center wingi-droplet-bob">
              <div className="relative w-24 h-24 rounded-3xl bg-white/[0.06] border border-[#23bcc3]/25 flex items-center justify-center p-3 shadow-[0_24px_60px_-20px_rgba(35,188,195,0.45)]">
                <WingiLogo size="md" isLink={false} />
              </div>
            </div>

            <h2 className="text-[32px] xl:text-[38px] font-bold tracking-[-0.025em] leading-[1.15] text-white">
              {language === 'ar' ? 'عملياتك المؤسسية، في مكان واحد.' : 'Clean operations, effortlessly connected.'}
            </h2>
            <p className="text-[14.5px] leading-relaxed text-slate-300/90 max-w-[38ch]">
              {language === 'ar'
                ? 'أدِر الجداول اليومية، وسجلات الامتثال، والعملاء، والفواتير من بوابة موحدة وسريعة.'
                : 'Manage schedules, compliance certificates, client accounts, and billing from one unified enterprise workspace.'}
            </p>
          </div>

          <div className="space-y-4 pt-2 border-t border-white/10">
            {brandFeatures.map((item, idx) => (
              <div key={idx} className="flex items-start gap-3.5">
                <span className="w-9 h-9 rounded-xl bg-[#23bcc3]/15 text-[#4ad6dc] flex items-center justify-center shrink-0 mt-0.5">
                  {item.icon}
                </span>
                <div className="min-w-0">
                  <p className="text-[13.5px] font-semibold text-white leading-snug">{item.title}</p>
                  <p className="text-[12.5px] text-slate-400 leading-snug mt-0.5">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer metadata */}
        <div className="relative z-10 flex items-center justify-between text-[12px] text-slate-400/80 border-t border-white/10 pt-5">
          <span>Wingi Solutions</span>
          <span className="tabular-nums font-mono text-[11.5px] text-slate-400">{APP_VERSION}</span>
        </div>
      </aside>

      {/* ==================== RIGHT / MOBILE AUTH WORKSPACE ==================== */}
      <div className="flex-1 flex flex-col min-h-[100dvh] relative">
        {/* Mobile Signature Curved Brand Header (Flutter-inspired) */}
        <div className="lg:hidden relative bg-[#0d161a] text-white px-5 pt-[calc(1.25rem+env(safe-area-inset-top))] pb-12 overflow-hidden shrink-0">
          <div
            aria-hidden="true"
            className="wingi-orb-a pointer-events-none absolute -top-16 -end-16 w-60 h-60 rounded-full"
            style={{
              background: 'radial-gradient(circle, rgba(35,188,195,0.34) 0%, transparent 70%)',
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-2 start-[-40px] w-48 h-48 rounded-full"
            style={{
              background: 'radial-gradient(circle, rgba(35,188,195,0.16) 0%, transparent 70%)',
            }}
          />

          {/* Mobile top controls */}
          <div className="relative z-10 flex items-center justify-between gap-2 mb-6">
            {onNavigateHome ? (
              <button
                type="button"
                onClick={onNavigateHome}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-white text-[12.5px] font-medium transition cursor-pointer whitespace-nowrap"
              >
                <Home className="w-3.5 h-3.5 text-[#4ad6dc]" />
                <span>{language === 'ar' ? 'الرئيسية' : 'Home'}</span>
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setTheme(isDark ? 'light' : 'dark')}
                aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/15 text-white flex items-center justify-center transition cursor-pointer"
              >
                {isDark ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4 text-[#4ad6dc]" />}
              </button>

              <button
                type="button"
                onClick={() => setLanguage(language === 'ar' ? 'en' : 'ar')}
                className="min-h-[36px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-white text-[12px] font-semibold transition cursor-pointer whitespace-nowrap"
              >
                {language === 'ar' ? 'EN' : 'عربي'}
              </button>
            </div>
          </div>

          {/* Mobile Centered Logo */}
          <div className="relative z-10 flex flex-col items-center text-center gap-2.5">
            <div className="w-16 h-16 rounded-2xl bg-white/10 border border-[#23bcc3]/30 flex items-center justify-center p-2 shadow-[0_14px_34px_-12px_rgba(35,188,195,0.5)]">
              <WingiLogo size="sm" isLink={false} />
            </div>
            <div>
              <h1 className="text-[20px] font-bold tracking-tight text-white leading-tight">Wingi Connect</h1>
              <p className="text-[12.5px] text-slate-300/85 mt-0.5">
                {language === 'ar' ? 'بوابة العمليات المؤسسية' : 'Enterprise Operations Portal'}
              </p>
            </div>
          </div>
        </div>

        {/* Desktop Minimal Top Controls */}
        <header className="hidden lg:flex items-center justify-end gap-2.5 px-8 pt-6 pb-2 shrink-0">
          {onNavigateHome && (
            <button
              type="button"
              onClick={onNavigateHome}
              className={`min-h-[38px] px-3.5 rounded-xl text-[13px] font-medium transition cursor-pointer inline-flex items-center gap-1.5 border whitespace-nowrap ${
                isDark
                  ? 'bg-[#151d22] border-[#243037] text-slate-300 hover:text-white hover:border-[#34464f]'
                  : 'bg-white border-[#dde4e8] text-slate-700 hover:text-[#11181c] hover:bg-slate-50 shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
              }`}
            >
              <Home className="w-4 h-4 text-[#23bcc3]" />
              <span>{language === 'ar' ? 'الرئيسية' : 'Home'}</span>
            </button>
          )}

          <div
            className={`inline-flex items-center p-1 rounded-xl border ${
              isDark ? 'bg-[#151d22] border-[#243037]' : 'bg-white border-[#dde4e8] shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
            }`}
          >
            <button
              type="button"
              onClick={() => setTheme('light')}
              aria-label={language === 'ar' ? 'الوضع المضيء' : 'Light Mode'}
              className={`p-1.5 rounded-lg transition cursor-pointer ${
                !isDark
                  ? 'bg-[#eaf8f9] text-[#0e7c82]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Sun className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setTheme('dark')}
              aria-label={language === 'ar' ? 'الوضع الداكن' : 'Dark Mode'}
              className={`p-1.5 rounded-lg transition cursor-pointer ${
                isDark
                  ? 'bg-[#23bcc3]/18 text-[#4ad6dc]'
                  : 'text-slate-400 hover:text-slate-700'
              }`}
            >
              <Moon className="w-4 h-4" />
            </button>
          </div>

          <div
            className={`inline-flex items-center p-1 rounded-xl border ${
              isDark ? 'bg-[#151d22] border-[#243037]' : 'bg-white border-[#dde4e8] shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
            }`}
          >
            <button
              type="button"
              onClick={() => setLanguage('en')}
              className={`px-3 py-1 rounded-lg text-[12px] font-semibold transition cursor-pointer whitespace-nowrap ${
                language === 'en'
                  ? 'bg-[#138d93] text-white'
                  : isDark
                    ? 'text-slate-400 hover:text-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLanguage('ar')}
              className={`px-3 py-1 rounded-lg text-[12px] font-semibold transition cursor-pointer whitespace-nowrap ${
                language === 'ar'
                  ? 'bg-[#138d93] text-white'
                  : isDark
                    ? 'text-slate-400 hover:text-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              عربي
            </button>
          </div>
        </header>

        {/* Subtle desktop background ambient sheen */}
        <div
          aria-hidden="true"
          className="hidden lg:block pointer-events-none absolute top-0 end-0 w-[420px] h-[420px] opacity-60"
          style={{
            background: isDark
              ? 'radial-gradient(circle at 80% 15%, rgba(35,188,195,0.09) 0%, transparent 65%)'
              : 'radial-gradient(circle at 80% 15%, rgba(35,188,195,0.08) 0%, transparent 65%)',
          }}
        />

        {/* ==================== FORM CARD CONTAINER ==================== */}
        <main className="relative z-10 flex-1 flex flex-col justify-start lg:justify-center items-center px-4 sm:px-8 pb-[calc(2rem+env(safe-area-inset-bottom))] -mt-6 lg:mt-0 lg:py-6">
          <div
            className={`wingi-auth-card-rise w-full max-w-[460px] rounded-[28px] overflow-hidden border transition-colors ${
              isDark
                ? 'bg-[#141c21] border-[#232f37] shadow-[0_28px_70px_-30px_rgba(0,0,0,0.8)]'
                : 'bg-white border-[#e4eaee] shadow-[0_24px_64px_-32px_rgba(15,35,42,0.18)]'
            }`}
          >
            {/* Slim top turquoise brand accent bar (indeterminate sheen while loading) */}
            <div className="relative h-[3px] w-full bg-[#23bcc3]/15 overflow-hidden">
              {(loading || googleLoading || appleLoading || faceIdLoading) && (
                <div className="wingi-progress-sheen absolute inset-y-0 start-0 w-1/2 bg-gradient-to-r from-transparent via-[#23bcc3] to-transparent" />
              )}
              {!loading && !googleLoading && !appleLoading && !faceIdLoading && (
                <div className="h-full w-full bg-gradient-to-r from-[#23bcc3]/70 via-[#23bcc3] to-[#0f7e84]/80" />
              )}
            </div>

            <div className="p-6 sm:p-8 lg:p-9 space-y-6">
              {/* Top Back Control (sub-steps only) + Context Title */}
              <div className="space-y-4">
                {backButton && <div className="-ms-2">{backButton}</div>}

                <div className="space-y-1.5">
                  {authState === 'signin_password' && matchingProfile && (
                    <div
                      className={`inline-flex items-center gap-2.5 px-2.5 py-1.5 mb-2 rounded-xl border ${
                        isDark ? 'bg-[#10171b] border-[#26333b]' : 'bg-[#f4f7f8] border-[#e2e8ec]'
                      }`}
                    >
                      <span className="w-6 h-6 rounded-lg bg-[#138d93] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                        {matchingProfile.name
                          ? matchingProfile.name
                              .split(' ')
                              .map((n) => n[0])
                              .slice(0, 2)
                              .join('')
                              .toUpperCase()
                          : 'U'}
                      </span>
                      <span className={`text-[12.5px] font-medium truncate max-w-[260px] ${isDark ? 'text-slate-200' : 'text-slate-700'}`}>
                        {matchingProfile.email}
                      </span>
                    </div>
                  )}

                  <h2
                    className={`text-[24px] sm:text-[26px] font-bold tracking-[-0.02em] leading-tight ${
                      isDark ? 'text-white' : 'text-[#11181c]'
                    }`}
                  >
                    {authHeader.title}
                  </h2>
                  <p className={`text-[13.5px] leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                    {authHeader.subtitle}
                  </p>
                </div>
              </div>

              {/* Error Feedback Banner */}
              {errorMsg && (
                <div
                  role="alert"
                  className={`animate-shake p-3.5 rounded-2xl border text-[13px] leading-snug flex flex-col gap-2.5 ${
                    isDark
                      ? 'bg-rose-500/12 border-rose-500/30 text-rose-200'
                      : 'bg-rose-50 border-rose-200 text-rose-700'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className={`w-[18px] h-[18px] shrink-0 mt-0.5 ${isDark ? 'text-rose-400' : 'text-rose-600'}`} />
                    <span className="select-text">{errorMsg}</span>
                  </div>
                  {popupBlockedUrl && (
                    <a
                      href={popupBlockedUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[12px] font-semibold transition"
                    >
                      <span>{language === 'ar' ? 'فتح في علامة تبويب جديدة' : 'Open in new tab'}</span>
                      <ArrowRight className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
                    </a>
                  )}
                </div>
              )}

              {/* Success / Info Feedback Banner */}
              {infoMsg && (
                <div
                  role="status"
                  className={`p-3.5 rounded-2xl border text-[13px] leading-snug flex items-start gap-2.5 ${
                    isDark
                      ? 'bg-[#23bcc3]/12 border-[#23bcc3]/30 text-[#9becef]'
                      : 'bg-[#effbfc] border-[#b7e9ec] text-[#0c686d]'
                  }`}
                >
                  <CheckCircle2 className={`w-[18px] h-[18px] shrink-0 mt-0.5 ${isDark ? 'text-[#39d0d6]' : 'text-[#128d93]'}`} />
                  <span>{infoMsg}</span>
                </div>
              )}

              {/* Animated View Container */}
              <div key={`${authState}-${loginPortalMode}`} className="wingi-auth-enter">
                {/* Staff / Client Portal Segmented Switcher */}
                {authState === 'signin_email' && (
                  <div
                    className={`grid grid-cols-2 p-1 rounded-2xl mb-6 border ${
                      isDark ? 'bg-[#0f161a] border-[#222e36]' : 'bg-[#f1f5f7] border-[#e2e8ec]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setLoginPortalMode('staff')}
                      className={`min-h-[40px] px-3 rounded-xl text-[13px] font-semibold transition-all duration-200 cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap ${
                        loginPortalMode === 'staff'
                          ? isDark
                            ? 'bg-[#1c2830] text-[#4ad6dc] shadow-sm'
                            : 'bg-white text-[#0e7c82] shadow-[0_2px_8px_-2px_rgba(15,23,42,0.1)]'
                          : isDark
                            ? 'text-slate-400 hover:text-slate-200'
                            : 'text-slate-600 hover:text-[#11181c]'
                      }`}
                    >
                      <UserCheck className="w-4 h-4" />
                      <span>{language === 'ar' ? 'الموظفين' : 'Staff Portal'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLoginPortalMode('client');
                        if (onAccessClientPortal) onAccessClientPortal();
                      }}
                      className={`min-h-[40px] px-3 rounded-xl text-[13px] font-semibold transition-all duration-200 cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap ${
                        loginPortalMode === 'client'
                          ? isDark
                            ? 'bg-[#1c2830] text-[#4ad6dc] shadow-sm'
                            : 'bg-white text-[#0e7c82] shadow-[0_2px_8px_-2px_rgba(15,23,42,0.1)]'
                          : isDark
                            ? 'text-slate-400 hover:text-slate-200'
                            : 'text-slate-600 hover:text-[#11181c]'
                      }`}
                    >
                      <Globe className="w-4 h-4" />
                      <span>{language === 'ar' ? 'العملاء' : 'Client Portal'}</span>
                    </button>
                  </div>
                )}

                {/* 1. PRIMARY WELCOME BACK LOGIN (EMAIL/USERNAME + PASSWORD + REMEMBER + FORGOT) */}
                {authState === 'signin_email' && loginPortalMode === 'staff' && (
                  <form onSubmit={handleUnifiedSignIn} className="space-y-4">
                    <AuthFloatingField
                      label={language === 'ar' ? 'البريد الإلكتروني أو اسم المستخدم' : 'Email or username'}
                      type="text"
                      inputMode="email"
                      autoComplete="username"
                      required
                      value={email}
                      onChange={setEmail}
                      dark={isDark}
                      isRtl={isRtl}
                      icon={<Mail className="w-[18px] h-[18px]" />}
                      disabled={loading || googleLoading || appleLoading || loginSuccess}
                    />

                    <AuthFloatingField
                      label={language === 'ar' ? 'كلمة المرور' : 'Password'}
                      type="password"
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={setPassword}
                      showPasswordToggle
                      passwordToggleLabel={{
                        show: language === 'ar' ? 'إظهار كلمة المرور' : 'Show password',
                        hide: language === 'ar' ? 'إخفاء كلمة المرور' : 'Hide password',
                      }}
                      dark={isDark}
                      isRtl={isRtl}
                      icon={<Lock className="w-[18px] h-[18px]" />}
                      disabled={loading || googleLoading || appleLoading || loginSuccess}
                    />

                    {/* Remember me + Forgot password row */}
                    <div className="flex items-center justify-between gap-3 pt-0.5">
                      <label
                        htmlFor="rememberMeStaff"
                        className="inline-flex items-center gap-2.5 cursor-pointer select-none group"
                      >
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
                          className="w-4 h-4 accent-[#138d93] rounded cursor-pointer"
                        />
                        <span
                          className={`text-[13px] font-medium transition-colors ${
                            isDark ? 'text-slate-300 group-hover:text-white' : 'text-slate-600 group-hover:text-[#11181c]'
                          }`}
                        >
                          {language === 'ar' ? 'تذكرني' : 'Remember me'}
                        </span>
                      </label>

                      <button
                        type="button"
                        onClick={() => {
                          setErrorMsg(null);
                          setInfoMsg(null);
                          setForgotSubmitted(false);
                          setForgotFirebaseSent(false);
                          setForgotEmail(email.includes('@') ? email : '');
                          setAuthState('forgot_password');
                        }}
                        className={`text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap hover:underline ${
                          isDark ? 'text-[#4ad6dc] hover:text-[#7ee7ec]' : 'text-[#0e7c82] hover:text-[#0a5e63]'
                        }`}
                      >
                        {language === 'ar' ? 'نسيت كلمة المرور؟' : 'Forgot password?'}
                      </button>
                    </div>

                    {/* Optional one-step Face ID enrollment toggle when not yet registered on this device */}
                    {(faceIdAvailable || showFaceIdEnrollHint) &&
                      !enrolledFaceIds.some(
                        (r) => r.email.toLowerCase() === email.trim().toLowerCase()
                      ) && (
                        <label
                          htmlFor="enableFaceIdStaff"
                          className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border cursor-pointer select-none transition-colors ${
                            enableFaceIdAfterLogin
                              ? isDark
                                ? 'bg-[#23bcc3]/12 border-[#23bcc3]/40 text-[#9becef]'
                                : 'bg-[#effbfc] border-[#9be3e7] text-[#0c686d]'
                              : isDark
                                ? 'bg-[#10171b] border-[#26333b] text-slate-300'
                                : 'bg-[#f4f7f8] border-[#e2e8ec] text-slate-600'
                          }`}
                        >
                          <input
                            type="checkbox"
                            id="enableFaceIdStaff"
                            checked={enableFaceIdAfterLogin}
                            onChange={(e) => setEnableFaceIdAfterLogin(e.target.checked)}
                            className="w-4 h-4 accent-[#138d93] rounded cursor-pointer shrink-0"
                          />
                          <ScanFace className="w-4 h-4 shrink-0 text-[#138d93] dark:text-[#4ad6dc]" />
                          <span className="text-[12.5px] font-medium leading-tight">
                            {language === 'ar'
                              ? 'تفعيل Face ID على هذا الجهاز بعد تسجيل الدخول'
                              : 'Enable Face ID on this device after signing in'}
                          </span>
                        </label>
                      )}

                    <div className="pt-1">
                      <AuthPrimaryButton
                        loading={loading}
                        success={loginSuccess}
                        disabled={googleLoading || appleLoading || faceIdLoading}
                      >
                        {loginSuccess
                          ? language === 'ar'
                            ? 'تم تسجيل الدخول'
                            : 'Signed in'
                          : loading
                            ? language === 'ar'
                              ? 'جاري تسجيل الدخول...'
                              : 'Signing in...'
                            : (
                              <>
                                <span>{language === 'ar' ? 'تسجيل الدخول' : 'Sign In'}</span>
                                <ArrowRight className={`w-4 h-4 transition-transform group-hover:translate-x-0.5 ${isRtl ? 'rotate-180 group-hover:-translate-x-0.5' : ''}`} />
                              </>
                            )}
                      </AuthPrimaryButton>
                    </div>

                    {/* Divider */}
                    <div className="relative flex items-center py-1.5">
                      <div className={`flex-grow border-t ${isDark ? 'border-[#253139]' : 'border-[#e6ecef]'}`} />
                      <span className={`px-3 text-[12px] font-medium ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                        {language === 'ar' ? 'أو المتابعة باستخدام' : 'or continue with'}
                      </span>
                      <div className={`flex-grow border-t ${isDark ? 'border-[#253139]' : 'border-[#e6ecef]'}`} />
                    </div>

                    {/* Face ID / Biometric Sign-In Button */}
                    <button
                      type="button"
                      onClick={() => void handleFaceIdSignIn()}
                      disabled={faceIdLoading || loading || googleLoading || appleLoading || loginSuccess}
                      className={`w-full min-h-[48px] px-4 rounded-2xl border text-[13.5px] font-semibold transition-all duration-150 active:scale-[0.985] flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60 ${
                        enrolledFaceIds.length > 0
                          ? isDark
                            ? 'bg-[#23bcc3]/14 hover:bg-[#23bcc3]/22 border-[#23bcc3]/45 text-[#9becef]'
                            : 'bg-[#effbfc] hover:bg-[#def5f7] border-[#98e0e4] text-[#0c686d]'
                          : isDark
                            ? 'bg-[#10171b] hover:bg-[#1a242a] border-[#293740] text-slate-100'
                            : 'bg-white hover:bg-[#f6f9fa] border-[#d6dfe4] text-[#11181c]'
                      }`}
                    >
                      {faceIdLoading ? (
                        <WingiInlineLoader className="w-5 h-5" />
                      ) : (
                        <ScanFace className="w-[19px] h-[19px] shrink-0 text-[#138d93] dark:text-[#4ad6dc]" />
                      )}
                      <span>
                        {faceIdLoading
                          ? language === 'ar'
                            ? 'جاري التحقق من الوجه...'
                            : 'Scanning Face ID...'
                          : language === 'ar'
                            ? `تسجيل الدخول عبر ${getBiometricLabel('ar')}`
                            : `Sign in with ${getBiometricLabel('en')}`}
                      </span>
                    </button>
                    {enrolledFaceIds.length > 0 && (
                      <p className={`text-center text-[11px] -mt-2 truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                        {enrolledFaceIds.length === 1
                          ? language === 'ar'
                            ? `مفعّل لحساب ${enrolledFaceIds[0].email}`
                            : `Ready for ${enrolledFaceIds[0].email}`
                          : language === 'ar'
                            ? `${enrolledFaceIds.length} حسابات مفعّلة على هذا الجهاز`
                            : `${enrolledFaceIds.length} accounts ready on this device`}
                      </p>
                    )}

                    {/* Federated OAuth Providers (Side-by-side compact on sm+) */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => handleFederatedSignIn('google')}
                        disabled={googleLoading || appleLoading || faceIdLoading || loading || loginSuccess}
                        className={`min-h-[46px] px-4 rounded-2xl border text-[13.5px] font-semibold transition-all duration-150 active:scale-[0.985] flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60 ${
                          isDark
                            ? 'bg-[#10171b] hover:bg-[#1a242a] border-[#293740] text-slate-100'
                            : 'bg-white hover:bg-[#f6f9fa] border-[#d6dfe4] text-[#11181c]'
                        }`}
                      >
                        {googleLoading ? (
                          <WingiInlineLoader className="w-5 h-5" />
                        ) : (
                          <svg className="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                            <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                            <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
                            <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                            <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
                          </svg>
                        )}
                        <span>Google</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleFederatedSignIn('apple')}
                        disabled={appleLoading || googleLoading || faceIdLoading || loading || loginSuccess}
                        className={`min-h-[46px] px-4 rounded-2xl border text-[13.5px] font-semibold transition-all duration-150 active:scale-[0.985] flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60 ${
                          isDark
                            ? 'bg-white hover:bg-slate-100 border-white text-[#11181c]'
                            : 'bg-[#11181c] hover:bg-[#1e292f] border-[#11181c] text-white'
                        }`}
                      >
                        {appleLoading ? (
                          <WingiInlineLoader className="w-5 h-5" />
                        ) : (
                          <svg className="w-[18px] h-[18px] shrink-0 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09l.01-.01ZM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25Z" />
                          </svg>
                        )}
                        <span>Apple</span>
                      </button>
                    </div>

                    {/* Footer Sign Up prompt */}
                    <div
                      className={`pt-4 border-t flex items-center justify-center gap-1.5 text-[13.5px] ${
                        isDark ? 'border-[#232f37]' : 'border-[#edf1f3]'
                      }`}
                    >
                      <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>
                        {language === 'ar' ? 'موظف جديد؟' : 'New to Wingi Connect?'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthState('signup');
                          setErrorMsg(null);
                          setInfoMsg(null);
                        }}
                        className={`font-semibold cursor-pointer hover:underline ${
                          isDark ? 'text-[#4ad6dc] hover:text-[#7ee7ec]' : 'text-[#0e7c82] hover:text-[#0a5e63]'
                        }`}
                      >
                        {language === 'ar' ? 'طلب حساب' : 'Request access'}
                      </button>
                    </div>
                  </form>
                )}

                {/* CLIENT PORTAL INSTANT ACCESS VIEW */}
                {authState === 'signin_email' && loginPortalMode === 'client' && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const identifier = clientIdentifierInput.trim() || 'demo_client';
                      sessionStorage.setItem('wingi_portal_verified_client_id', identifier);
                      localStorage.setItem('wingi_view_preference', 'client');
                      if (rememberClient) {
                        localStorage.setItem('wingi_remembered_client_id', clientIdentifierInput);
                        localStorage.setItem('wingi_remembered_client_pass', clientPasscodeInput);
                      }
                      if (onAccessClientPortal) onAccessClientPortal();
                    }}
                    className="space-y-4"
                  >
                    <AuthFloatingField
                      label={language === 'ar' ? 'اسم المنشأة أو رقم الهاتف' : 'Company name, phone, or ID'}
                      type="text"
                      required
                      value={clientIdentifierInput}
                      onChange={setClientIdentifierInput}
                      dark={isDark}
                      isRtl={isRtl}
                      icon={<UserIcon className="w-[18px] h-[18px]" />}
                    />

                    <AuthFloatingField
                      label={language === 'ar' ? 'رمز المرور' : 'Access passcode'}
                      type="password"
                      value={clientPasscodeInput}
                      onChange={setClientPasscodeInput}
                      showPasswordToggle
                      mono
                      dark={isDark}
                      isRtl={isRtl}
                      icon={<KeyRound className="w-[18px] h-[18px]" />}
                    />

                    <label
                      htmlFor="rememberMeClient"
                      className="inline-flex items-center gap-2.5 cursor-pointer select-none"
                    >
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
                        className="w-4 h-4 accent-[#138d93] rounded cursor-pointer"
                      />
                      <span className={`text-[13px] font-medium ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                        {language === 'ar' ? 'تذكر بيانات الدخول' : 'Remember me'}
                      </span>
                    </label>

                    <AuthPrimaryButton>
                      <span>{language === 'ar' ? 'دخول بوابة العملاء' : 'Open Client Portal'}</span>
                      <ArrowRight className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} />
                    </AuthPrimaryButton>
                  </form>
                )}

                {/* 1B. FORGOT PASSWORD RECOVERY VIEW */}
                {authState === 'forgot_password' && (
                  <div className="space-y-4">
                    {!forgotSubmitted ? (
                      <form onSubmit={handleForgotPasswordSubmit} className="space-y-4">
                        <AuthFloatingField
                          label={language === 'ar' ? 'البريد الإلكتروني المؤسسي' : 'Corporate email address'}
                          type="email"
                          autoComplete="email"
                          required
                          autoFocus
                          value={forgotEmail}
                          onChange={setForgotEmail}
                          dark={isDark}
                          isRtl={isRtl}
                          icon={<Mail className="w-[18px] h-[18px]" />}
                          disabled={loading}
                        />

                        <AuthPrimaryButton loading={loading}>
                          {loading
                            ? language === 'ar'
                              ? 'جاري المعالجة...'
                              : 'Sending instructions...'
                            : language === 'ar'
                              ? 'إرسال تعليمات الاستعادة'
                              : 'Send reset instructions'}
                        </AuthPrimaryButton>
                      </form>
                    ) : (
                      <div className="space-y-3">
                        {forgotFirebaseSent && (
                          <p className={`text-[13px] leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                            {language === 'ar'
                              ? 'تم إرسال رسالة إلكترونية تلقائية إذا كان الحساب مفعلاً عبر البريد.'
                              : 'Check your inbox for a password reset link if your account uses email authentication.'}
                          </p>
                        )}
                        <a
                          href={generateResetMailtoLink()}
                          className={`w-full min-h-[50px] px-4 rounded-2xl border text-[13.5px] font-semibold flex items-center justify-center gap-2 transition-colors ${
                            isDark
                              ? 'bg-[#10171b] hover:bg-[#1a242a] border-[#293740] text-[#4ad6dc]'
                              : 'bg-[#effbfc] hover:bg-[#e1f5f7] border-[#b7e9ec] text-[#0e7c82]'
                          }`}
                        >
                          <Mail className="w-4 h-4" />
                          <span>
                            {language === 'ar'
                              ? `مراسلة تقنية المعلومات (${IT_ADMIN_EMAIL})`
                              : `Contact IT Support (${IT_ADMIN_EMAIL})`}
                          </span>
                        </a>
                      </div>
                    )}

                    <div className="pt-2 text-center">
                      <button
                        type="button"
                        onClick={handleBack}
                        className={`text-[13px] font-semibold cursor-pointer hover:underline ${
                          isDark ? 'text-slate-400 hover:text-white' : 'text-slate-600 hover:text-[#11181c]'
                        }`}
                      >
                        {language === 'ar' ? 'العودة لتسجيل الدخول' : 'Return to sign in'}
                      </button>
                    </div>
                  </div>
                )}

                {/* 2. SIGNIN STEP TWO: PASSWORD (preserved fallback path) */}
                {authState === 'signin_password' && (
                  <form onSubmit={handlePasswordSignIn} className="space-y-4">
                    <AuthFloatingField
                      label={language === 'ar' ? 'كلمة المرور' : 'Password'}
                      type="password"
                      autoComplete="current-password"
                      required
                      autoFocus
                      value={password}
                      onChange={setPassword}
                      showPasswordToggle
                      dark={isDark}
                      isRtl={isRtl}
                      icon={<Lock className="w-[18px] h-[18px]" />}
                      disabled={loading}
                    />

                    <div className="flex items-center justify-between text-[13px]">
                      <button
                        type="button"
                        onClick={() => {
                          setAuthState('signin_email');
                          setErrorMsg(null);
                        }}
                        className={`font-medium cursor-pointer hover:underline ${
                          isDark ? 'text-slate-400 hover:text-white' : 'text-slate-600 hover:text-[#11181c]'
                        }`}
                      >
                        {language === 'ar' ? 'تغيير الحساب' : 'Change account'}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setErrorMsg(null);
                          setInfoMsg(null);
                          setForgotSubmitted(false);
                          setForgotEmail(matchingProfile?.email || email);
                          setAuthState('forgot_password');
                        }}
                        className={`font-semibold cursor-pointer hover:underline ${
                          isDark ? 'text-[#4ad6dc]' : 'text-[#0e7c82]'
                        }`}
                      >
                        {language === 'ar' ? 'نسيت كلمة المرور؟' : 'Forgot password?'}
                      </button>
                    </div>

                    <AuthPrimaryButton
                      loading={loading}
                      onClick={() => {
                        if (rememberMe) {
                          localStorage.setItem('wingi_remembered_email', email);
                          localStorage.setItem('wingi_remembered_pass', password);
                        }
                      }}
                    >
                      {loading ? (language === 'ar' ? 'جاري التحقق...' : 'Signing in...') : (
                        <>
                          <span>{language === 'ar' ? 'دخول' : 'Sign In'}</span>
                          <Unlock className="w-4 h-4" />
                        </>
                      )}
                    </AuthPrimaryButton>
                  </form>
                )}

                {/* 2B. LINK GOOGLE / APPLE ACCOUNT TO EXISTING WINGI ACCOUNT */}
                {authState === 'link_account' && pendingFederatedLink && (
                  <form onSubmit={handleLinkExistingAccount} className="space-y-4">
                    <div
                      className={`p-3.5 rounded-2xl border flex items-center gap-3 ${
                        isDark ? 'bg-[#10171b] border-[#253139]' : 'bg-[#f4f7f8] border-[#e2e8ec]'
                      }`}
                    >
                      <ShieldCheck className="w-5 h-5 text-[#23bcc3] shrink-0" />
                      <div className="min-w-0">
                        <span className={`block text-[13px] font-semibold truncate ${isDark ? 'text-white' : 'text-[#11181c]'}`}>
                          {pendingFederatedLink.provider === 'apple' ? 'Apple ID Verified' : 'Google Account Verified'}
                        </span>
                        <span className="block text-[12px] text-slate-500 truncate">
                          {pendingFederatedLink.email || `ID: ${pendingFederatedLink.uid.slice(0, 12)}...`}
                        </span>
                      </div>
                    </div>

                    <AuthFloatingField
                      label={language === 'ar' ? 'البريد الإلكتروني لحساب Wingi' : 'Existing Wingi email'}
                      type="email"
                      required
                      value={linkEmail}
                      onChange={setLinkEmail}
                      dark={isDark}
                      isRtl={isRtl}
                      icon={<Mail className="w-[18px] h-[18px]" />}
                    />

                    <AuthFloatingField
                      label={language === 'ar' ? 'كلمة مرور Wingi أو رمز PIN' : 'Wingi password or PIN'}
                      type="password"
                      required
                      value={linkPassword}
                      onChange={setLinkPassword}
                      showPasswordToggle
                      dark={isDark}
                      isRtl={isRtl}
                      icon={<Lock className="w-[18px] h-[18px]" />}
                    />

                    <AuthPrimaryButton loading={loading}>
                      {language === 'ar' ? 'ربط الحساب والدخول' : 'Link account & sign in'}
                    </AuthPrimaryButton>

                    <div
                      className={`pt-3.5 border-t flex items-center justify-center gap-1.5 text-[13px] ${
                        isDark ? 'border-[#232f37]' : 'border-[#edf1f3]'
                      }`}
                    >
                      <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>
                        {language === 'ar' ? 'ليس لديك حساب؟' : 'No Wingi account yet?'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setErrorMsg(null);
                          setAuthState('signup');
                        }}
                        className={`font-semibold cursor-pointer hover:underline ${
                          isDark ? 'text-[#4ad6dc]' : 'text-[#0e7c82]'
                        }`}
                      >
                        {language === 'ar' ? 'طلب حساب' : 'Request access'}
                      </button>
                    </div>
                  </form>
                )}

                {/* 3. SIGNUP REQUEST */}
                {authState === 'signup' && (
                  <form onSubmit={handleSignUpSubmit} className="space-y-3.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <AuthFloatingField
                        label={language === 'ar' ? 'الاسم الأول' : 'First name'}
                        type="text"
                        required
                        maxLength={20}
                        value={signupFirstName}
                        onChange={setSignupFirstName}
                        dark={isDark}
                        isRtl={isRtl}
                        icon={<UserIcon className="w-[18px] h-[18px]" />}
                      />

                      <AuthFloatingField
                        label={language === 'ar' ? 'الاسم الأخير' : 'Last name'}
                        type="text"
                        required
                        maxLength={20}
                        value={signupLastName}
                        onChange={setSignupLastName}
                        dark={isDark}
                        isRtl={isRtl}
                      />
                    </div>

                    <AuthFloatingField
                      label={language === 'ar' ? 'البريد الإلكتروني' : 'Email address'}
                      type="email"
                      autoComplete="email"
                      required
                      value={signupEmail}
                      onChange={setSignupEmail}
                      dark={isDark}
                      isRtl={isRtl}
                      icon={<Mail className="w-[18px] h-[18px]" />}
                    />

                    <AuthFloatingField
                      label={language === 'ar' ? 'المسمى الوظيفي المطلوب' : 'Requested role'}
                      type="text"
                      required
                      maxLength={50}
                      value={signupRole}
                      onChange={setSignupRole}
                      dark={isDark}
                      isRtl={isRtl}
                      icon={<Briefcase className="w-[18px] h-[18px]" />}
                      helperText={language === 'ar' ? 'مثال: فني عمليات، مبيعات، محاسب' : 'e.g. Technician, Sales Executive, Accountant'}
                    />

                    <div className="pt-1">
                      <AuthPrimaryButton loading={loading}>
                        <UserCheck className="w-4 h-4" />
                        <span>{language === 'ar' ? 'إرسال طلب الصلاحية' : 'Submit access request'}</span>
                      </AuthPrimaryButton>
                    </div>

                    <div
                      className={`pt-3.5 border-t text-center text-[13.5px] ${
                        isDark ? 'border-[#232f37]' : 'border-[#edf1f3]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setAuthState('signin_email');
                          setErrorMsg(null);
                          setInfoMsg(null);
                        }}
                        className={`font-semibold cursor-pointer hover:underline ${
                          isDark ? 'text-[#4ad6dc]' : 'text-[#0e7c82]'
                        }`}
                      >
                        {language === 'ar' ? 'لديك حساب بالفعل؟ تسجيل الدخول' : 'Already have an account? Sign in'}
                      </button>
                    </div>
                  </form>
                )}

                {/* 4. PENDING APPROVAL */}
                {authState === 'pending_auth' && (
                  <div className="space-y-4">
                    <div
                      className={`p-4 rounded-2xl border space-y-2.5 text-[13px] leading-relaxed ${
                        isDark
                          ? 'bg-[#23bcc3]/10 border-[#23bcc3]/25 text-slate-200'
                          : 'bg-[#effbfc] border-[#b7e9ec] text-[#0c565b]'
                      }`}
                    >
                      <div className="flex items-center gap-2 font-semibold">
                        <ShieldCheck className="w-5 h-5 shrink-0 text-[#23bcc3]" />
                        <span>{language === 'ar' ? 'تم تسجيل طلبك بنجاح' : 'Request recorded in cloud'}</span>
                      </div>
                      <p className={isDark ? 'text-slate-300' : 'text-slate-700'}>
                        {language === 'ar'
                          ? `للحصول على رمز التفعيل، أرسل طلب الموافقة إلى مسؤول تقنية المعلومات (${IT_ADMIN_EMAIL}).`
                          : `To receive clearance, send the pre-composed approval email to the IT administrator (${IT_ADMIN_EMAIL}).`}
                      </p>
                      <a
                        href={generateMailtoLink()}
                        className="mt-2 w-full min-h-[46px] px-4 rounded-xl bg-gradient-to-r from-[#138d93] to-[#0f7e84] hover:from-[#169ca2] hover:to-[#118b92] text-white font-semibold text-[13.5px] transition flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Mail className="w-4 h-4" />
                        <span>{language === 'ar' ? 'إرسال الطلب عبر البريد' : 'Email IT Administrator'}</span>
                      </a>
                    </div>

                    <div
                      className={`rounded-2xl border p-4 space-y-2.5 ${
                        isDark ? 'bg-[#10171b] border-[#253139]' : 'bg-[#f6f9fa] border-[#e2e8ec]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-[12px] font-semibold ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                          {language === 'ar' ? 'نموذج البريد اليدوي' : 'Manual email template'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const origin = window.location.origin;
                            const approveUrl = `${origin}/?approve_id=${activePendingSignupId}`;
                            const rejectUrl = `${origin}/?reject_id=${activePendingSignupId}`;
                            const fullName = `${signupFirstName.trim()} ${signupLastName.trim()}`;
                            const textToCopy =
                              `Hello IT Administrator,\n\n` +
                              `A new candidate is requesting authorized access clearance for Wingi Connect:\n\n` +
                              `• Candidate Name: ${fullName}\n` +
                              `• Requested Role: ${(signupRole.trim() || 'STAFF').toUpperCase()}\n` +
                              `• Registered Email: ${signupEmail.trim().toLowerCase()}\n\n` +
                              `APPROVE REGISTRATION & DISPATCH OTP:\n${approveUrl}\n\n` +
                              `REJECT REGISTRATION:\n${rejectUrl}\n\n` +
                              `Sincerely,\nWingi Connect Security Dispatcher`;
                            navigator.clipboard.writeText(textToCopy);
                            setCopiedPayload(true);
                            setTimeout(() => setCopiedPayload(false), 2000);
                          }}
                          className={`inline-flex items-center gap-1 text-[12px] font-semibold cursor-pointer ${
                            isDark ? 'text-[#4ad6dc]' : 'text-[#0e7c82]'
                          }`}
                        >
                          {copiedPayload ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{copiedPayload ? (language === 'ar' ? 'تم النسخ' : 'Copied') : (language === 'ar' ? 'نسخ' : 'Copy')}</span>
                        </button>
                      </div>
                      <div className="space-y-1 text-[12px]">
                        <p className="text-slate-500">
                          To: <span className={`font-mono select-all ${isDark ? 'text-slate-200' : 'text-slate-800'}`}>{IT_ADMIN_EMAIL}</span>
                        </p>
                        <p className="text-slate-500 truncate">
                          Subject: <span className={isDark ? 'text-slate-300' : 'text-slate-700'}>[Wingi Connect] Access Request - {signupFirstName} {signupLastName}</span>
                        </p>
                      </div>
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
                      className={`w-full min-h-[44px] rounded-xl border text-[13px] font-semibold transition cursor-pointer ${
                        isDark
                          ? 'bg-transparent border-[#26333b] text-slate-300 hover:bg-white/5'
                          : 'bg-white border-[#dbe2e6] text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {language === 'ar' ? 'إلغاء الطلب والعودة' : 'Cancel request & return'}
                    </button>
                  </div>
                )}

                {/* 5. VERIFY OTP CODE */}
                {authState === 'verify_otp' && (
                  <form onSubmit={handleVerifyOtpSubmit} className="space-y-4">
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 text-[12.5px] font-semibold text-[#0e7c82] dark:text-[#4ad6dc]">
                        <Smartphone className="w-4 h-4" />
                        <span>{language === 'ar' ? 'رمز التحقق (6 أرقام)' : '6-digit verification code'}</span>
                      </div>
                      <input
                        type="text"
                        inputMode="numeric"
                        required
                        maxLength={6}
                        value={otpInput}
                        onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ''))}
                        placeholder="000000"
                        className={`w-full min-h-[58px] px-4 rounded-2xl border text-center text-[24px] font-bold tracking-[0.38em] font-mono outline-none transition ${
                          isDark
                            ? 'bg-[#10171b] border-[#28333a] text-white focus:border-[#23bcc3] focus:shadow-[0_0_0_3px_rgba(35,188,195,0.14)]'
                            : 'bg-[#f6f8f9] border-[#dde3e7] text-[#11181c] focus:bg-white focus:border-[#23bcc3] focus:shadow-[0_0_0_3px_rgba(35,188,195,0.12)]'
                        }`}
                      />
                    </div>

                    {otpSent && (
                      <div
                        className={`p-4 rounded-2xl border text-center font-mono space-y-1.5 ${
                          isDark
                            ? 'bg-[#23bcc3]/10 border-[#23bcc3]/30 text-[#4ad6dc]'
                            : 'bg-[#effbfc] border-[#b7e9ec] text-[#0e7c82]'
                        }`}
                      >
                        <span className="block text-[11.5px] font-sans font-medium opacity-80">
                          {language === 'ar' ? 'رمز التحقق المعتمد' : 'Issued verification code'}
                        </span>
                        <span className="block text-[28px] font-bold tracking-[0.22em] select-all">{otpSent}</span>
                      </div>
                    )}

                    <AuthPrimaryButton disabled={otpInput.length !== 6}>
                      <Unlock className="w-4 h-4" />
                      <span>{language === 'ar' ? 'تأكيد الرمز' : 'Verify code'}</span>
                    </AuthPrimaryButton>
                  </form>
                )}

                {/* 6. SET NEW PASSWORD */}
                {authState === 'reset_password' && (
                  <form onSubmit={handleResetPasswordSubmit} className="space-y-4">
                    <AuthFloatingField
                      label={language === 'ar' ? 'كلمة المرور الجديدة' : 'New password'}
                      type="password"
                      autoComplete="new-password"
                      required
                      value={newPassword}
                      onChange={setNewPassword}
                      showPasswordToggle
                      dark={isDark}
                      isRtl={isRtl}
                      icon={<Lock className="w-[18px] h-[18px]" />}
                      helperText={
                        language === 'ar'
                          ? '8 أحرف على الأقل، حرف كبير واحد ورقم واحد'
                          : 'At least 8 characters, 1 uppercase letter, and 1 number'
                      }
                    />

                    <AuthFloatingField
                      label={language === 'ar' ? 'تأكيد كلمة المرور' : 'Confirm password'}
                      type="password"
                      autoComplete="new-password"
                      required
                      value={confirmNewPassword}
                      onChange={setConfirmNewPassword}
                      showPasswordToggle
                      dark={isDark}
                      isRtl={isRtl}
                      icon={<Lock className="w-[18px] h-[18px]" />}
                    />

                    <AuthPrimaryButton loading={loading}>
                      <ShieldCheck className="w-4 h-4" />
                      <span>{language === 'ar' ? 'حفظ وتفعيل الحساب' : 'Save & activate account'}</span>
                    </AuthPrimaryButton>
                  </form>
                )}
              </div>
            </div>
          </div>

          {/* Minimal Footer */}
          <p className={`mt-6 text-[12px] text-center ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
            Wingi Connect · <span className="tabular-nums">{APP_VERSION}</span>
          </p>
        </main>
      </div>
    </div>
  );
}
