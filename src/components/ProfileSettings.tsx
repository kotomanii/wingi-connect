import React, { useState, useEffect, useRef } from 'react';
import { WingiInlineLoader } from './WingiLoader';
import SaveActionButton from './SaveActionButton';
import { showAppToast } from '../utils/appToast';
import {
  db,
  doc,
  setDoc,
  updateDoc,
  addDoc,
  collection,
  getDocs,
  query,
  where,
  auth,
  googleProvider,
  appleProvider,
  signInWithPopup,
} from '../firebase';
import { UserProfile } from '../types';
import { getCanonicalEmail, isOwnerUser } from '../utils/userPrivacy';
import { useLanguage } from '../utils/LanguageContext';
import { encodeCanvasOptimized } from '../utils/imageUtils';
import { 
  User, 
  Mail, 
  Key, 
  Check, 
  Save, 
  AlertCircle,
  Shield,
  Info,
  Sliders,
  Sparkles,
  Eye,
  EyeOff,
  CloudOff,
  RefreshCw,
  Camera,
  Trash2,
  Upload,
  Receipt,
  Link2,
  Unlink,
  ScanFace,
  LayoutGrid,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  Smartphone,
  Copy,
} from 'lucide-react';
import {
  getEnrolledFaceIdForEmail,
  registerFaceIdCredential,
  removeFaceIdForEmail,
  getBiometricLabel,
  type FaceIdCredentialRecord,
} from '../utils/biometricAuth';
import {
  WorkspaceId,
  isWorkspacePermitted,
} from '../utils/workspaceConfig';
import {
  DEFAULT_WORKSPACE_ORDER,
  MAX_MOBILE_DOCK_TABS,
  WORKSPACE_LABELS,
  clearUserNavPreferences,
  loadUserNavPreferences,
  resolveNormalizedNavLists,
  saveUserNavPreferences,
} from '../utils/navPrefs';
import { buildScriptableWidgetCode, type ScriptableWidgetTheme } from '../utils/iosWidgetScript';
import { buildApiUrl } from '../utils/pushNotifications';

interface ProfileSettingsProps {
  currentUser: UserProfile;
  onChangeCurrentUser: (updated: UserProfile) => void;
  onShowSuccessAlert: (title: string, message: string) => void;
  onReplayTour?: () => void;
  isTabAllowed?: (tabId: string) => boolean;
}

const PALETTE_COLORS = [
  { class: 'bg-indigo-600', name: 'Royal Indigo' },
  { class: 'bg-emerald-600', name: 'Forest Emerald' },
  { class: 'bg-amber-600', name: 'Warm Amber' },
  { class: 'bg-rose-600', name: 'Crimson Rose' },
  { class: 'bg-purple-600', name: 'Amethyst Violet' },
  { class: 'bg-sky-600', name: 'Cerulean Sky' },
  { class: 'bg-slate-700', name: 'Charcoal Slate' },
  { class: 'bg-teal-600', name: 'Ocean Teal' },
];

// Beautiful abstract modern profile illustrations (base64 svg-based presets)
const PRESET_AVATARS = [
  {
    name: 'Tech Specialist',
    value: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none"><rect width="100" height="100" rx="20" fill="%236366F1"/><circle cx="50" cy="35" r="18" fill="white" opacity="0.9"/><path d="M20 78 C 20 58, 80 58, 80 78 Z" fill="white" opacity="0.95"/><circle cx="35" cy="35" r="3" fill="%23312E81"/><circle cx="65" cy="35" r="3" fill="%23312E81"/><line x1="42" y1="42" x2="58" y2="42" stroke="%23312E81" stroke-width="2" stroke-linecap="round"/></svg>'
  },
  {
    name: 'Ops Coordinator',
    value: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none"><rect width="100" height="100" rx="20" fill="%2310B981"/><circle cx="50" cy="35" r="18" fill="white" opacity="0.9"/><path d="M20 78 C 20 58, 80 58, 80 78 Z" fill="white" opacity="0.95"/><rect x="40" y="30" width="20" height="4" rx="2" fill="%23064E3B"/><circle cx="38" cy="32" r="1.5" fill="%23064E3B"/><circle cx="62" cy="32" r="1.5" fill="%23064E3B"/></svg>'
  },
  {
    name: 'Finance Officer',
    value: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none"><rect width="100" height="100" rx="20" fill="%23D97706"/><circle cx="50" cy="35" r="18" fill="white" opacity="0.9"/><path d="M20 78 C 20 58, 80 58, 80 78 Z" fill="white" opacity="0.95"/><path d="M45 28 L 55 28 M45 35 L 55 35 M50 24 L 50 40" stroke="%2378350F" stroke-width="2" stroke-linecap="round"/></svg>'
  },
  {
    name: 'Executive Partner',
    value: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none"><rect width="100" height="100" rx="20" fill="%23EC4899"/><circle cx="50" cy="35" r="18" fill="white" opacity="0.9"/><path d="M20 78 C 20 58, 80 58, 80 78 Z" fill="white" opacity="0.95"/><circle cx="34" cy="35" r="2.5" fill="%235B21B6"/><circle cx="66" cy="35" r="2.5" fill="%235B21B6"/><path d="M44 42 Q 50 46, 56 42" stroke="%235B21B6" stroke-width="2" stroke-linecap="round"/></svg>'
  },
];

import { isDeviceTourRemembered, resetDeviceTourMemory } from './AppTourModal';

export default function ProfileSettings({ 
  currentUser, 
  onChangeCurrentUser,
  onShowSuccessAlert,
  onReplayTour,
  isTabAllowed,
}: ProfileSettingsProps) {
  const { language, setLanguage, theme, setTheme, t } = useLanguage();
  const userNavKey = currentUser.email || currentUser.id;
  const permittedNavIds = React.useMemo<WorkspaceId[]>(
    () =>
      DEFAULT_WORKSPACE_ORDER.filter((id) =>
        isTabAllowed ? isWorkspacePermitted(id, isTabAllowed) : true
      ),
    [isTabAllowed]
  );
  const [navLayout, setNavLayout] = useState<{ visibleIds: WorkspaceId[]; otherIds: WorkspaceId[] }>(() =>
    resolveNormalizedNavLists(permittedNavIds, loadUserNavPreferences(userNavKey))
  );
  const [hasCustomNav, setHasCustomNav] = useState<boolean>(() =>
    Boolean(loadUserNavPreferences(userNavKey))
  );

  useEffect(() => {
    const saved = loadUserNavPreferences(userNavKey);
    setHasCustomNav(Boolean(saved));
    setNavLayout(resolveNormalizedNavLists(permittedNavIds, saved));
  }, [userNavKey, permittedNavIds.join(',')]);

  const applyNavLayout = (next: { visibleIds: WorkspaceId[]; otherIds: WorkspaceId[] }) => {
    setNavLayout(next);
    setHasCustomNav(true);
    saveUserNavPreferences(userNavKey, next);
  };

  const moveNavItem = (section: 'visible' | 'other', index: number, direction: 'up' | 'down') => {
    const key = section === 'visible' ? 'visibleIds' : 'otherIds';
    const list = [...navLayout[key]];
    const target = direction === 'up' ? index - 1 : index + 1;
    if (target < 0 || target >= list.length) return;
    const [moved] = list.splice(index, 1);
    list.splice(target, 0, moved);
    applyNavLayout({
      ...navLayout,
      [key]: list,
    });
  };

  const toggleNavItemSection = (id: WorkspaceId, from: 'visible' | 'other') => {
    if (from === 'visible') {
      applyNavLayout({
        visibleIds: navLayout.visibleIds.filter((item) => item !== id),
        otherIds: [id, ...navLayout.otherIds.filter((item) => item !== id)],
      });
    } else {
      applyNavLayout({
        visibleIds: [...navLayout.visibleIds.filter((item) => item !== id), id],
        otherIds: navLayout.otherIds.filter((item) => item !== id),
      });
    }
  };

  const resetNavLayout = () => {
    clearUserNavPreferences(userNavKey);
    setHasCustomNav(false);
    setNavLayout(resolveNormalizedNavLists(permittedNavIds, null));
    showAppToast(
      language === 'ar'
        ? 'تمت إعادة قائمة التبويبات إلى الترتيب الافتراضي.'
        : 'Floating tabs menu reset to default order.',
      'info'
    );
  };
  // Profile settings state
  const [name, setName] = useState(currentUser.name);
  const [email, setEmail] = useState(currentUser.email);
  const [passcode, setPasscode] = useState(currentUser.passcode || '');
  const [avatarColor, setAvatarColor] = useState(currentUser.avatarColor);
  const [photo, setPhoto] = useState<string | undefined>(currentUser.photo);
  const [showPin, setShowPin] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [linkingProvider, setLinkingProvider] = useState<'google' | 'apple' | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [faceIdRecord, setFaceIdRecord] = useState<FaceIdCredentialRecord | null>(() =>
    getEnrolledFaceIdForEmail(currentUser.email)
  );
  const [isUpdatingFaceId, setIsUpdatingFaceId] = useState(false);

  // Drag and drop state
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);



  // Application settings state (loaded/saved to localStorage)
  const [simulatedOffline, setSimulatedOffline] = useState<boolean>(() => {
    return localStorage.getItem('wingi_setting_offline') === 'true';
  });
  const [companyTRN, setCompanyTRN] = useState<string>(() => {
    return localStorage.getItem('wingi_setting_company_trn') || '';
  });

  // Owner-only iPhone Home Screen widget (Scriptable) state — raw token stays in memory only
  const isOwnerAccount = isOwnerUser(currentUser);
  const [widgetStatus, setWidgetStatus] = useState<'loading' | 'none' | 'env' | 'db'>('loading');
  const [widgetToken, setWidgetToken] = useState<string>('');
  const [showWidgetToken, setShowWidgetToken] = useState<boolean>(false);
  const [widgetBaseUrl, setWidgetBaseUrl] = useState<string>('https://wingico.com');
  const [widgetTheme, setWidgetTheme] = useState<ScriptableWidgetTheme>('auto');
  const [widgetTestMsg, setWidgetTestMsg] = useState<string | null>(null);
  const [widgetBusy, setWidgetBusy] = useState<boolean>(false);
  const [widgetCopied, setWidgetCopied] = useState<boolean>(false);
  const [widgetError, setWidgetError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOwnerAccount) return;
    let active = true;
    setWidgetStatus('loading');
    setWidgetError(null);
    fetch(buildApiUrl('/api/widget-token/status'), { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('status_failed'))))
      .then((data) => {
        if (!active) return;
        if (data?.source === 'env' || data?.source === 'db') {
          setWidgetStatus(data.source);
        } else {
          setWidgetStatus('none');
        }
      })
      .catch(() => {
        if (active) setWidgetStatus('none');
      });
    return () => {
      active = false;
    };
  }, [isOwnerAccount]);

  const handleGenerateWidgetKey = async () => {
    setWidgetBusy(true);
    setWidgetError(null);
    try {
      const res = await fetch(buildApiUrl('/api/widget-token/claim'), {
        method: 'POST',
        headers: { Accept: 'application/json' },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.token) {
        if (res.status === 409) {
          setWidgetStatus((prev) => (prev === 'env' ? 'env' : 'db'));
        }
        setWidgetError(
          data?.error ||
            (language === 'ar'
              ? 'تعذر إنشاء مفتاح الويدجت حالياً.'
              : 'Could not generate a widget key right now.')
        );
        return;
      }
      setWidgetToken(String(data.token));
      setWidgetStatus('db');
      setShowWidgetToken(false);
      showAppToast(
        language === 'ar'
          ? 'تم إنشاء المفتاح الخاص. انسخ السكربت الآن واحفظه في تطبيق Scriptable.'
          : 'Private key created. Copy the Scriptable script now and paste it into Scriptable.',
        'success'
      );
    } catch {
      setWidgetError(
        language === 'ar'
          ? 'تعذر الاتصال بالخادم. حاول مرة أخرى.'
          : 'Could not reach the server. Please try again.'
      );
    } finally {
      setWidgetBusy(false);
    }
  };

  const handleRotateWidgetKey = async () => {
    if (!isOwnerAccount) return;
    setWidgetBusy(true);
    setWidgetError(null);
    try {
      const randomBytes = new Uint8Array(32);
      window.crypto.getRandomValues(randomBytes);
      let binary = '';
      for (let i = 0; i < randomBytes.length; i += 1) {
        binary += String.fromCharCode(randomBytes[i]);
      }
      const nextToken = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      const hashBuffer = await window.crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(nextToken)
      );
      const hashHex = Array.from(new Uint8Array(hashBuffer))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');

      await setDoc(
        doc(db, 'app_settings', 'iphone_widget'),
        {
          widgetTokenHash: hashHex,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );

      setWidgetToken(nextToken);
      setWidgetStatus('db');
      setShowWidgetToken(false);
      showAppToast(
        language === 'ar'
          ? 'تم إنشاء مفتاح جديد واستبدال القديم. انسخ السكربت الآن!'
          : 'New private key created! Tap Copy Scriptable Script now.',
        'success'
      );
    } catch {
      setWidgetError(
        language === 'ar'
          ? 'تعذر إنشاء مفتاح جديد. حاول مرة أخرى.'
          : 'Could not replace the widget key. Please try again.'
      );
    } finally {
      setWidgetBusy(false);
    }
  };

  const handleCopyWidgetScript = async () => {
    const cleanUrl = widgetBaseUrl.trim().replace(/\/+$/, '');
    const cleanToken = widgetToken.trim();
    if (!cleanUrl) {
      setWidgetError(
        language === 'ar' ? 'يرجى إدخال رابط التطبيق أولاً.' : 'Please enter your app URL first.'
      );
      return;
    }
    if (!cleanToken) {
      setWidgetError(
        language === 'ar'
          ? 'يرجى إنشاء مفتاح خاص أو لصقه أولاً.'
          : 'Generate or paste your private widget key first.'
      );
      return;
    }
    setWidgetError(null);
    const code = buildScriptableWidgetCode(cleanUrl, cleanToken, widgetTheme);
    try {
      await navigator.clipboard.writeText(code);
      setWidgetCopied(true);
      showAppToast(
        language === 'ar'
          ? 'تم نسخ سكربت ويدجت الآيفون!'
          : 'iPhone Scriptable widget code copied!',
        'success'
      );
      window.setTimeout(() => setWidgetCopied(false), 2500);
    } catch {
      setWidgetError(
        language === 'ar'
          ? 'تعذر النسخ التلقائي. اسمح بالوصول للحافظة وحاول مجدداً.'
          : 'Clipboard copy was blocked. Please allow clipboard access and try again.'
      );
    }
  };

  // Track profile changes when current user changes via role switcher
  useEffect(() => {
    setName(currentUser.name);
    setEmail(currentUser.email);
    setPasscode(currentUser.passcode || '');
    setAvatarColor(currentUser.avatarColor);
    setPhoto(currentUser.photo);
    setFaceIdRecord(getEnrolledFaceIdForEmail(currentUser.email));
  }, [currentUser]);



  // Handle uploaded photo with client-side canvas resizing to ensure Firestore documents stay tiny and lightning fast!
  const processImageFile = (file: File) => {
    setProfileError(null);
    if (!file.type.startsWith('image/')) {
      setProfileError(language === 'ar' ? 'يرجى تقديم ملف صورة قياسي (PNG, JPG, WEBP).' : 'Please supply a standard image file (PNG, JPG, static WEBP).');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = document.createElement('img');
      img.onload = () => {
        const targetDimension = 160; // 160x160 keeps the base64 payload under 12KB, extremely memory efficient!
        let width = img.width;
        let height = img.height;

        // Custom crop & fit dimensions to square aspect ratio
        let offsetX = 0;
        let offsetY = 0;
        const minDim = Math.min(width, height);
        
        const canvas = document.createElement('canvas');
        canvas.width = targetDimension;
        canvas.height = targetDimension;
        const ctx = canvas.getContext('2d');
        
        if (ctx) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, targetDimension, targetDimension);
          
          // Draw standard centered image inside square crop coordinates
          ctx.drawImage(
            img,
            (width - minDim) / 2, // center horizontal crop
            (height - minDim) / 2, // center vertical crop
            minDim,
            minDim,
            0,
            0,
            targetDimension,
            targetDimension
          );
          
          const compressedDataUrl = encodeCanvasOptimized(canvas, 0.82);
          setPhoto(compressedDataUrl);
        }
      };
      img.src = event.target?.result as string;
    };
    reader.onerror = () => {
      setProfileError(language === 'ar' ? 'حدث خطأ غير متوقع أثناء قراءة ملف الصورة.' : 'An unexpected error occurred while reading the image file.');
    };
    reader.readAsDataURL(file);
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      processImageFile(e.target.files[0]);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      processImageFile(e.dataTransfer.files[0]);
    }
  };

  const isTemporaryProfileId = (id?: string) =>
    !id ||
    id.startsWith('seed_') ||
    id.startsWith('owner_') ||
    id.startsWith('linked_') ||
    id === 'p1_alt';

  // Resolve real Firestore user_profiles doc ID (handles seed/owner fallback sessions cleanly)
  const persistUserProfilePatch = async (patch: Record<string, any>): Promise<string> => {
    const canonicalEmail = getCanonicalEmail(currentUser.email) || currentUser.email.trim().toLowerCase();
    let targetDocId = isTemporaryProfileId(currentUser.id) ? '' : currentUser.id;

    if (!targetDocId && canonicalEmail) {
      const snap = await getDocs(query(collection(db, 'user_profiles'), where('email', '==', canonicalEmail)));
      if (!snap.empty) {
        targetDocId = snap.docs[0].id;
      }
    }

    if (targetDocId) {
      await updateDoc(doc(db, 'user_profiles', targetDocId), patch);
      return targetDocId;
    }

    const createdRef = await addDoc(collection(db, 'user_profiles'), {
      name: currentUser.name,
      email: canonicalEmail,
      role: currentUser.role,
      avatarColor: currentUser.avatarColor || 'bg-indigo-600',
      ...(currentUser.passcode ? { passcode: currentUser.passcode } : {}),
      ...(currentUser.password ? { password: currentUser.password } : {}),
      ...(currentUser.photo ? { photo: currentUser.photo } : {}),
      ...patch,
      createdAt: new Date().toISOString(),
    });
    return createdRef.id;
  };

  // Link Google or Apple account to the currently signed-in Wingi profile
  const handleLinkProvider = async (providerType: 'google' | 'apple') => {
    if (linkingProvider) return;
    setLinkError(null);
    setLinkingProvider(providerType);
    const provider = providerType === 'apple' ? appleProvider : googleProvider;
    const providerLabel = providerType === 'apple' ? 'Apple' : 'Google';

    try {
      // Must call signInWithPopup synchronously in click stack (before any await) so Safari/Chrome allow the popup
      const cred = await signInWithPopup(auth, provider);
      const fbUser = cred.user;
      const fbEmail = (
        fbUser.email ||
        fbUser.providerData?.find((p) => p?.email)?.email ||
        ''
      ).trim().toLowerCase();

      const linkPatch: Partial<UserProfile> =
        providerType === 'apple'
          ? {
              firebaseUid: fbUser.uid,
              authProvider: 'apple',
              linkedAppleUid: fbUser.uid,
              ...(fbEmail ? { linkedAppleEmail: fbEmail } : {}),
            }
          : {
              firebaseUid: fbUser.uid,
              authProvider: 'google',
              linkedGoogleUid: fbUser.uid,
              ...(fbEmail ? { linkedGoogleEmail: fbEmail } : {}),
            };

      const resolvedDocId = await persistUserProfilePatch(linkPatch);
      const updatedUser: UserProfile = {
        ...currentUser,
        id: resolvedDocId,
        ...linkPatch,
      };
      onChangeCurrentUser(updatedUser);
      onShowSuccessAlert(
        language === 'ar' ? `تم ربط حساب ${providerLabel}` : `${providerLabel} Account Linked`,
        language === 'ar'
          ? `تم ربط حساب ${providerLabel}${fbEmail ? ` (${fbEmail})` : ''} بملفك في Wingi بنجاح. يمكنك الآن استخدام زر المتابعة عبر ${providerLabel} لتسجيل الدخول مباشرة.`
          : `Your ${providerLabel} account${fbEmail ? ` (${fbEmail})` : ''} is now linked to your Wingi profile. You can use Continue with ${providerLabel} to sign in anytime.`
      );
    } catch (err: any) {
      const code = String(err?.code || '');
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setLinkingProvider(null);
        return;
      }
      if (code === 'auth/popup-blocked') {
        setLinkError(
          language === 'ar'
            ? `قام المتصفح بحظر نافذة ${providerLabel} المنبثقة. يرجى السماح بالنوافذ المنبثقة لهذا الموقع والمحاولة مرة أخرى.`
            : `${providerLabel} sign-in popup was blocked by your browser. Please allow popups for this site and try again.`
        );
      } else if (code === 'auth/operation-not-allowed') {
        const rawMsg = String(err?.message || '');
        const needsAppleCodeFlow = providerType === 'apple' && /code flow/i.test(rawMsg);
        setLinkError(
          needsAppleCodeFlow
            ? language === 'ar'
              ? `تم تفعيل Apple، لكن قسم "OAuth code flow configuration" غير مكتمل في Firebase Console (Authentication -> Sign-in method -> Apple). أضف Services ID و Apple Team ID و Key ID والمفتاح الخاص (.p8) ثم اضغط Save.`
              : `Apple is toggled on, but "OAuth code flow configuration" is not completed in Firebase Console (Authentication -> Sign-in method -> Apple). Expand OAuth code flow, enter your Services ID, Apple Team ID, Key ID, and .p8 private key, then click Save.`
            : language === 'ar'
            ? `تسجيل الدخول عبر ${providerLabel} غير مفعّل بعد في مشروع Firebase لهذا التطبيق.`
            : `${providerLabel} Sign-In is not yet enabled in the Firebase project for this app.`
        );
      } else if (code === 'auth/unauthorized-domain') {
        setLinkError(
          language === 'ar'
            ? `هذا النطاق (${window.location.hostname}) غير مضاف إلى النطاقات المصرح بها في Firebase Auth.`
            : `This domain (${window.location.hostname}) must be added to Authorized Domains in Firebase Authentication.`
        );
      } else {
        setLinkError(
          language === 'ar'
            ? `تعذر ربط حساب ${providerLabel}: ${err?.message || code || 'خطأ غير معروف'}`
            : `Could not link ${providerLabel} account: ${err?.message || code || 'Unknown error'}`
        );
      }
    } finally {
      setLinkingProvider(null);
    }
  };

  const handleUnlinkProvider = async (providerType: 'google' | 'apple') => {
    if (linkingProvider) return;
    setLinkError(null);
    setLinkingProvider(providerType);
    const providerLabel = providerType === 'apple' ? 'Apple' : 'Google';

    try {
      const clearPatch: Partial<UserProfile> =
        providerType === 'apple'
          ? {
              linkedAppleUid: '',
              linkedAppleEmail: '',
              ...(currentUser.authProvider === 'apple'
                ? { authProvider: currentUser.linkedGoogleUid ? 'google' : 'password' }
                : {}),
            }
          : {
              linkedGoogleUid: '',
              linkedGoogleEmail: '',
              ...(currentUser.authProvider === 'google'
                ? { authProvider: currentUser.linkedAppleUid ? 'apple' : 'password' }
                : {}),
            };

      const resolvedDocId = await persistUserProfilePatch(clearPatch);
      onChangeCurrentUser({
        ...currentUser,
        id: resolvedDocId,
        ...clearPatch,
      });
      onShowSuccessAlert(
        language === 'ar' ? `تم إلغاء ربط ${providerLabel}` : `${providerLabel} Unlinked`,
        language === 'ar'
          ? `تم فصل حساب ${providerLabel} عن ملفك الشخصي في Wingi.`
          : `${providerLabel} sign-in has been unlinked from your Wingi profile.`
      );
    } catch (err: any) {
      setLinkError(
        language === 'ar'
          ? `تعذر إلغاء ربط ${providerLabel}: ${err?.message || 'خطأ في الاتصال'}`
          : `Failed to unlink ${providerLabel}: ${err?.message || 'Connection error'}`
      );
    } finally {
      setLinkingProvider(null);
    }
  };

  // Handle Profile Settings Save
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setIsSavingProfile(true);

    if (!name.trim()) {
      setProfileError(language === 'ar' ? 'الاسم المعروض للملف الشخصي مطلوب.' : 'Profile display name is required.');
      setIsSavingProfile(false);
      return;
    }

    if (!email.trim() || !email.includes('@')) {
      setProfileError(language === 'ar' ? 'البريد الإلكتروني للشركة غير صالح.' : 'A valid corporate email address is required.');
      setIsSavingProfile(false);
      return;
    }

    if (passcode && (!/^\d{4}$/.test(passcode))) {
      setProfileError(language === 'ar' ? 'يجب أن يتكون رمز PIN لقفل البوابة من 4 أرقام بالضبط.' : 'Gateway Lock PIN must be exactly 4 digits (numeric).');
      setIsSavingProfile(false);
      return;
    }

    try {
      const updatedFields: Partial<UserProfile> = {
        name: name.trim(),
        email: getCanonicalEmail(email.trim().toLowerCase()) || email.trim().toLowerCase(),
        avatarColor,
        ...(passcode ? { passcode } : {}),
        photo: photo || '',
      };

      const resolvedDocId = await persistUserProfilePatch(updatedFields);

      // Local state propagation
      const fullyUpdatedUser: UserProfile = {
        ...currentUser,
        id: resolvedDocId,
        ...updatedFields,
      };
      
      onChangeCurrentUser(fullyUpdatedUser);
      showAppToast(
        language === 'ar' ? 'تمت مزامنة تفاصيل الملف الشخصي بنجاح!' : 'Profile details synchronized to cloud!',
        'success'
      );
      onShowSuccessAlert(
        language === 'ar' ? "تم تحديث بيانات الهوية" : "Identity Credentials Upgraded",
        language === 'ar' 
          ? "تمت مزامنة تعديلات ملف التعريف الإداري وصورة الملف الشخصي المرئية مع Firestore في الوقت الفعلي بنجاح."
          : "Your administrative profile modifications and visual profile photo have been synchronized to Firestore in real-time."
      );
    } catch (err: any) {
      console.error('Error synchronizing profile to Firestore:', err);
      const errMsg = language === 'ar' ? `فشل الإرسال: ${err.message || String(err)}` : `Submission failed: ${err.message || String(err)}`;
      setProfileError(errMsg);
      showAppToast(errMsg, 'error');
    } finally {
      setIsSavingProfile(false);
    }
  };

  // Handle App Settings Save
  const handleSaveAppSettings = () => {
    localStorage.setItem('wingi_setting_offline', simulatedOffline ? 'true' : 'false');
    localStorage.setItem('wingi_setting_company_trn', companyTRN.trim());

    try {
      if (typeof Event === 'function') {
        window.dispatchEvent(new Event('wingi_settings_updated'));
      } else {
        const evt = document.createEvent('Event');
        evt.initEvent('wingi_settings_updated', true, true);
        window.dispatchEvent(evt);
      }
    } catch (_) {}

    onShowSuccessAlert(
      language === 'ar' ? "تم حفظ تفضيلات التطبيق" : "App Settings Saved",
      language === 'ar'
        ? `تم حفظ الرقم الضريبي (${companyTRN.trim() || 'غير محدد'}) وإعدادات وضع عدم الاتصال (${simulatedOffline ? 'نشط' : 'غير نشط'}) بنجاح.`
        : `Your Company TRN (${companyTRN.trim() || 'Not set'}) and offline simulation mode (${simulatedOffline ? 'active' : 'inactive'}) have been saved.`
    );
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 text-left">
      {/* LEFT COLUMN: IDENTITY PROFILE FORM */}
      <div className="lg:col-span-7 space-y-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
          <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50 flex items-center justify-between">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-white flex items-center gap-2">
                <User className="w-4 h-4 text-indigo-500" />
                {language === 'ar' ? 'بيانات الهوية الإدارية' : 'Administrative ID Credentials'}
              </h3>
              <p className="text-[10px] text-slate-400 dark:text-slate-400 font-bold uppercase tracking-widest mt-0.5">
                {language === 'ar' ? 'مراجعة تمثيل الدليل ورموز مرور قفل البوابة الأمنية' : 'Revise directory representation and portal lock passcodes'}
              </p>
            </div>
            
            <span className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md border ${
              currentUser.role === 'owner' ? 'bg-indigo-50 text-indigo-700 border-indigo-100 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-900' :
              currentUser.role === 'manager' ? 'bg-emerald-50 text-emerald-700 border-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900' :
              currentUser.role === 'accountant' ? 'bg-amber-50 text-amber-700 border-amber-100 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900' :
              currentUser.role === 'sales' ? 'bg-cyan-50 text-cyan-700 border-cyan-100 dark:bg-cyan-950/40 dark:text-cyan-300 dark:border-cyan-900' :
              'bg-sky-50 text-sky-700 border-sky-100 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-900'
            }`}>
              {language === 'ar' ? 'الصلاحية: ' : 'Role: '}{currentUser.role}
            </span>
          </div>

          <form onSubmit={handleSaveProfile} className="p-6 space-y-6">
            {profileError && (
              <div className="p-4 bg-rose-50 border border-rose-100 rounded-xl text-rose-700 text-xs flex items-start gap-2.5 font-medium">
                <AlertCircle className="w-4 h-4 shrink-0 transition text-rose-500 mt-0.5" />
                <span>{profileError}</span>
              </div>
            )}

            {/* Custom Add & Edit Profile Photo Option Section */}
            <div className="space-y-4">
              <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 dark:text-slate-400">
                {language === 'ar' ? 'صورة الملف الشخصي واللون المميز' : 'Identity Profile Picture & Accent'}
              </label>
              
              <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-800 p-5 rounded-2xl space-y-5">
                <div className="flex flex-col md:flex-row items-center gap-6">
                  {/* Left Avatar Showcase & Action Hub */}
                  <div className="flex flex-col items-center gap-2.5 shrink-0">
                    <div className="relative group">
                      {photo ? (
                        <img 
                          src={photo} 
                          alt={name} 
                          className="w-18 h-18 sm:w-22 sm:h-22 rounded-2xl object-cover shadow-md border-2 border-white ring-4 ring-slate-100 dark:ring-slate-800 transition-transform duration-300 group-hover:scale-[1.02]" 
                        />
                      ) : (
                        <div className={`w-18 h-18 sm:w-22 sm:h-22 rounded-2xl flex items-center justify-center text-white font-black text-2xl sm:text-3xl shadow-md transition-all border-2 border-white ring-4 ring-slate-100 dark:ring-slate-800 ${avatarColor}`}>
                          {name ? name.split(' ').filter(Boolean).map(n => n[0]).slice(0, 2).join('').toUpperCase() : 'UI'}
                        </div>
                      )}
                      
                      {/* Hover Camera quick trigger */}
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="absolute -bottom-1 -right-1 p-2 bg-indigo-600 border border-white hover:bg-indigo-700 text-white rounded-xl shadow-lg transition scale-90 sm:scale-100 hover:scale-110 cursor-pointer"
                        title={language === 'ar' ? 'تحميل صورة مخصصة' : "Upload Custom Photo"}
                      >
                        <Camera className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {photo && (
                      <button
                        type="button"
                        onClick={() => setPhoto(undefined)}
                        className="inline-flex items-center gap-1 text-[9px] font-black text-rose-600 hover:text-rose-800 uppercase tracking-widest transition cursor-pointer select-none bg-rose-50 hover:bg-rose-100 px-2.5 py-1 rounded-lg border border-rose-100 dark:bg-rose-950/20 dark:border-rose-900/40"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>{language === 'ar' ? 'مسح الصورة' : 'Clear Photo'}</span>
                      </button>
                    )}
                  </div>

                  {/* Right Zone: Drag Drop / Preset Selection Selector */}
                  <div className="flex-1 w-full space-y-4">
                    {/* Drag Zone */}
                    <div
                      onDragOver={handleDragOver}
                      onDragLeave={handleDragLeave}
                      onDrop={handleDrop}
                      onClick={() => fileInputRef.current?.click()}
                      className={`border-2 border-dashed rounded-xl p-4.5 text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-1.5 ${
                        isDragging 
                          ? 'border-indigo-500 bg-indigo-50/40' 
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 hover:bg-slate-50/30'
                      }`}
                    >
                      <input 
                        type="file" 
                        ref={fileInputRef}
                        onChange={handleFileInputChange}
                        accept="image/*"
                        className="hidden" 
                      />
                      <Upload className={`w-5 h-5 text-slate-400 ${isDragging ? 'text-indigo-500 animate-bounce' : ''}`} />
                      <div>
                        <p className="text-[10px] font-bold text-slate-700 dark:text-slate-200">
                          {isDragging ? (language === 'ar' ? 'أفلت صورة ملفك الشخصي الآن' : 'Drop profile picture now') : (language === 'ar' ? 'اسحب وأفلت الصورة، أو تصفح الملفات' : 'Drag & drop image, or browse files')}
                        </p>
                        <p className="text-[9px] text-slate-400 font-bold mt-0.5 uppercase tracking-wide">
                          {language === 'ar' ? 'PNG, JPG, WEBP • اقتصاص وتعديل تلقائي للمربع' : 'PNG, JPG, WEBP • Auto squared & optimized'}
                        </p>
                      </div>
                    </div>

                    {/* Presets Grid */}
                    <div className="space-y-2">
                      <label className="block text-[8px] font-extrabold uppercase tracking-widest text-slate-400 dark:text-slate-500">
                        {language === 'ar' ? 'أو اختر صورة رمزية إدارية جاهزة' : 'Or Pick An Administrative Avatar Badge'}
                      </label>
                      <div className="flex flex-wrap items-center gap-2.5">
                        {PRESET_AVATARS.map((preset) => {
                          const isSelected = photo === preset.value;
                          return (
                            <button
                              key={preset.name}
                              type="button"
                              onClick={() => setPhoto(preset.value)}
                              className={`w-9 h-9 rounded-xl outline-none transition overflow-hidden border cursor-pointer ${
                                isSelected 
                                  ? 'ring-2 ring-indigo-500 ring-offset-1 border-indigo-400 scale-105' 
                                  : 'border-slate-200 dark:border-slate-800 hover:scale-105 hover:border-slate-300 dark:hover:border-slate-700'
                              }`}
                              title={preset.name}
                            >
                              <img src={preset.value} alt={preset.name} className="w-full h-full object-cover" />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Accent Palette Grid */}
                <div className="border-t border-slate-200/50 dark:border-slate-800 pt-4 space-y-2">
                  <label className="block text-[9px] font-extrabold uppercase tracking-widest text-slate-400 dark:text-slate-500">
                    {language === 'ar' ? 'اللون الاحتياطي المميز للملف الشخصي' : 'Fallback Profile Color Accent'}
                  </label>
                  <p className="text-[9px] text-slate-400 dark:text-slate-500 font-bold uppercase tracking-wider">
                    {language === 'ar' ? 'يحدد نسق الحروف الأولى لاسمك كصورة رمزية عند عدم تعيين صورة للملف الشخصي' : 'Defines letter initials avatar theme when no profile photo is applied'}
                  </p>
                  <div className="grid grid-cols-4 sm:grid-cols-8 gap-2.5">
                    {PALETTE_COLORS.map((color) => {
                      const isActive = avatarColor === color.class;
                      return (
                        <button
                          key={color.class}
                          type="button"
                          onClick={() => setAvatarColor(color.class)}
                          className={`w-7.5 h-7.5 rounded-lg cursor-pointer ${color.class} transition-all relative outline-none flex items-center justify-center ${
                            isActive ? 'ring-2 ring-indigo-500 ring-offset-2 scale-110 shadow-xs' : 'hover:scale-105 opacity-80 hover:opacity-100'
                          }`}
                          title={color.name}
                        >
                          {isActive && <Check className="w-3.5 h-3.5 text-white stroke-[3px]" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

              </div>
            </div>

            {/* Input fields */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="space-y-1.5">
                <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
                  {language === 'ar' ? 'الاسم الكامل' : 'Full Name'}
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 pointer-events-none">
                    <User className="h-4 w-4 text-slate-400" />
                  </span>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="block w-full pl-10 pr-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 rounded-xl text-xs font-semibold text-slate-800 dark:text-white transition"
                    placeholder={language === 'ar' ? 'أدخل الاسم الثلاثي الكامل' : "Enter full identity name"}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
                  {language === 'ar' ? 'البريد الإلكتروني للشركة' : 'Corporate Email'}
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 pointer-events-none">
                    <Mail className="h-4 w-4 text-slate-400" />
                  </span>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="block w-full pl-10 pr-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 rounded-xl text-xs font-semibold text-slate-800 dark:text-white transition"
                    placeholder="name@wingiconnect.com"
                  />
                </div>
              </div>
            </div>

            {/* Security Passcode Pin Lock */}
            <div className="bg-slate-50 dark:bg-slate-800 p-4.5 rounded-2xl border border-slate-200/60 dark:border-slate-800 leading-relaxed text-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <h4 className="font-bold text-slate-800 dark:text-white flex items-center gap-1.5">
                    <Key className="w-3.5 h-3.5 text-indigo-500" />
                    {language === 'ar' ? 'رمز PIN الخاص بقفل البوابة الأمني' : 'Gateway lock security PIN'}
                  </h4>
                  <p className="text-[10px] text-slate-455 dark:text-slate-400">
                    {language === 'ar' ? 'يضمن رمز المرور المكون من 4 أرقام الأمان. أعد إدخاله لتسجيل الدخول الفوري.' : 'Your 4-digit passcode guarantees security. Re-enter this to instantly log back in.'}
                  </p>
                </div>
                
                <div className="flex items-center gap-2">
                  <input
                    type={showPin ? "text" : "password"}
                    maxLength={4}
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value.replace(/\D/g, ''))}
                    className="w-18 px-3 py-2 text-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-sm font-black text-slate-800 dark:text-white tracking-widest focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 rounded-xl"
                    placeholder="••••"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin(!showPin)}
                    className="p-2 bg-slate-200/70 dark:bg-slate-800 hover:bg-slate-200 text-slate-500 dark:text-slate-400 rounded-xl transition cursor-pointer"
                  >
                    {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-5">
              <div className="flex items-center gap-2 text-slate-400 dark:text-slate-400 text-[10px] font-bold uppercase tracking-widest">
                <Shield className="w-4 h-4 text-indigo-400" />
                <span>{language === 'ar' ? 'اتصال جلسة فايربيس آمن فوري' : 'Real-time Secure Firebase Session'}</span>
              </div>
              
              <SaveActionButton
                type="submit"
                isLoading={isSavingProfile}
                hasError={Boolean(profileError)}
                isAr={language === 'ar'}
                savingText={language === 'ar' ? 'جاري الحفظ...' : 'Saving...'}
                savedText={language === 'ar' ? 'تم الحفظ' : 'Synced'}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[10px] font-bold uppercase tracking-wider cursor-pointer shadow-sm transition"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{language === 'ar' ? 'مزامنة تفاصيل الملف' : 'Sync Profile Details'}</span>
              </SaveActionButton>
            </div>
          </form>
        </div>

        {/* CONNECTED SIGN-IN METHODS (GOOGLE & APPLE LINKING) */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50 flex items-center justify-between">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-white flex items-center gap-2">
                <Link2 className="w-4 h-4 text-indigo-500" />
                {language === 'ar' ? 'طرق تسجيل الدخول المرتبطة (Face ID و Google و Apple)' : 'Connected Sign-In Methods (Face ID, Google & Apple)'}
              </h3>
              <p className="text-[10px] text-slate-400 dark:text-slate-400 font-bold uppercase tracking-widest mt-0.5">
                {language === 'ar'
                  ? 'فعّل Face ID على هذا الجهاز أو اربط حساب Google أو Apple للدخول بنقرة واحدة'
                  : 'Enable Face ID on this device or link Google / Apple for 1-tap login'}
              </p>
            </div>
          </div>

          <div className="p-6 space-y-4">
            {linkError && (
              <div className="p-3.5 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 rounded-xl text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2.5 font-medium">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-500 mt-0.5" />
                <span>{linkError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {/* Google Account Card */}
              {(() => {
                const isGoogleLinked = Boolean(currentUser.linkedGoogleUid || currentUser.authProvider === 'google');
                const linkedMail = currentUser.linkedGoogleEmail || (currentUser.authProvider === 'google' ? currentUser.email : '');
                return (
                  <div className={`p-4 rounded-xl border transition ${
                    isGoogleLinked
                      ? 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/60'
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-800'
                  }`}>
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0">
                          <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                            <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                            <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                            <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                            <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                          </svg>
                        </div>
                        <div>
                          <div className="text-xs font-bold text-slate-800 dark:text-white">Google</div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[160px]">
                            {isGoogleLinked ? (linkedMail || (language === 'ar' ? 'مرتبط' : 'Connected')) : (language === 'ar' ? 'غير مرتبط' : 'Not linked')}
                          </div>
                        </div>
                      </div>
                      {isGoogleLinked && (
                        <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300">
                          {language === 'ar' ? 'مرتبط' : 'Linked'}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={linkingProvider !== null}
                        onClick={() => void handleLinkProvider('google')}
                        className="flex-1 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-bold uppercase tracking-wider transition cursor-pointer disabled:opacity-50"
                      >
                        {linkingProvider === 'google'
                          ? (language === 'ar' ? 'جاري الربط...' : 'Linking...')
                          : isGoogleLinked
                          ? (language === 'ar' ? 'تغيير حساب Google' : 'Switch Google')
                          : (language === 'ar' ? 'ربط حساب Google' : 'Link Google')}
                      </button>
                      {isGoogleLinked && (
                        <button
                          type="button"
                          disabled={linkingProvider !== null}
                          onClick={() => void handleUnlinkProvider('google')}
                          title={language === 'ar' ? 'إلغاء ربط Google' : 'Unlink Google'}
                          className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition cursor-pointer disabled:opacity-50"
                        >
                          <Unlink className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Apple ID Card */}
              {(() => {
                const isAppleLinked = Boolean(currentUser.linkedAppleUid || currentUser.authProvider === 'apple');
                const linkedMail = currentUser.linkedAppleEmail || (currentUser.authProvider === 'apple' ? currentUser.email : '');
                return (
                  <div className={`p-4 rounded-xl border transition ${
                    isAppleLinked
                      ? 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/60'
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-800'
                  }`}>
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-slate-950 text-white flex items-center justify-center shrink-0">
                          <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z" />
                          </svg>
                        </div>
                        <div>
                          <div className="text-xs font-bold text-slate-800 dark:text-white">Apple ID</div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[160px]">
                            {isAppleLinked ? (linkedMail || (language === 'ar' ? 'مرتبط' : 'Connected')) : (language === 'ar' ? 'غير مرتبط' : 'Not linked')}
                          </div>
                        </div>
                      </div>
                      {isAppleLinked && (
                        <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300">
                          {language === 'ar' ? 'مرتبط' : 'Linked'}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={linkingProvider !== null}
                        onClick={() => void handleLinkProvider('apple')}
                        className="flex-1 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-950 dark:hover:bg-slate-800 text-white text-[10px] font-bold uppercase tracking-wider transition cursor-pointer disabled:opacity-50"
                      >
                        {linkingProvider === 'apple'
                          ? (language === 'ar' ? 'جاري الربط...' : 'Linking...')
                          : isAppleLinked
                          ? (language === 'ar' ? 'تغيير Apple ID' : 'Switch Apple')
                          : (language === 'ar' ? 'ربط Apple ID' : 'Link Apple')}
                      </button>
                      {isAppleLinked && (
                        <button
                          type="button"
                          disabled={linkingProvider !== null}
                          onClick={() => void handleUnlinkProvider('apple')}
                          title={language === 'ar' ? 'إلغاء ربط Apple' : 'Unlink Apple'}
                          className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition cursor-pointer disabled:opacity-50"
                        >
                          <Unlink className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Face ID / Device Biometrics Card */}
              <div className={`sm:col-span-2 p-4 rounded-xl border transition ${
                faceIdRecord
                  ? 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/60'
                  : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-800'
              }`}>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-[#0d949b]/15 dark:bg-[#23bcc3]/20 text-[#0d949b] dark:text-[#4ad6dc] flex items-center justify-center shrink-0">
                      <ScanFace className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-800 dark:text-white">
                          {getBiometricLabel(language === 'ar' ? 'ar' : 'en')}
                        </span>
                        {faceIdRecord && (
                          <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300">
                            {language === 'ar' ? 'مفعّل' : 'Active'}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {faceIdRecord
                          ? language === 'ar'
                            ? `مربوط على ${faceIdRecord.deviceLabel} — دخول فوري بدون كلمة مرور`
                            : `Enabled on ${faceIdRecord.deviceLabel} — passwordless sign-in ready`
                          : language === 'ar'
                            ? 'استخدم بصمة الوجه أو البصمة الحيوية لتسجيل الدخول بسرعة على هذا الجهاز'
                            : 'Use Face ID or device biometrics to sign in quickly on this device'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isUpdatingFaceId}
                      onClick={async () => {
                        setLinkError(null);
                        setIsUpdatingFaceId(true);
                        try {
                          const res = await registerFaceIdCredential(currentUser, language === 'ar' ? 'ar' : 'en');
                          if (res.ok && res.credential) {
                            setFaceIdRecord(res.credential);
                            onShowSuccessAlert(
                              language === 'ar' ? 'تم تفعيل Face ID' : 'Face ID Enabled',
                              language === 'ar'
                                ? 'يمكنك الآن تسجيل الدخول على هذا الجهاز باستخدام Face ID مباشرة.'
                                : 'You can now sign in to Wingi on this device using Face ID.'
                            );
                          } else {
                            setLinkError(res.message || (language === 'ar' ? 'تعذر تفعيل Face ID.' : 'Could not enable Face ID.'));
                          }
                        } finally {
                          setIsUpdatingFaceId(false);
                        }
                      }}
                      className="px-3.5 py-2 rounded-lg bg-[#0d949b] hover:bg-[#0b7f85] text-white text-[10px] font-bold uppercase tracking-wider transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      {isUpdatingFaceId
                        ? (language === 'ar' ? 'جاري الإعداد...' : 'Setting up...')
                        : faceIdRecord
                        ? (language === 'ar' ? 'إعادة تسجيل Face ID' : 'Re-register Face ID')
                        : (language === 'ar' ? 'تفعيل Face ID' : 'Enable Face ID')}
                    </button>
                    {faceIdRecord && (
                      <button
                        type="button"
                        disabled={isUpdatingFaceId}
                        onClick={() => {
                          removeFaceIdForEmail(currentUser.email);
                          setFaceIdRecord(null);
                          showAppToast(
                            language === 'ar'
                              ? 'تم تعطيل Face ID لهذا الحساب على هذا الجهاز.'
                              : 'Face ID disabled for this account on this device.',
                            'info',
                            language === 'ar' ? 'تم التعطيل' : 'Face ID Removed'
                          );
                        }}
                        title={language === 'ar' ? 'إزالة Face ID' : 'Remove Face ID'}
                        className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ACCESS EXPLANATION BENTO */}
        <div className="bg-white dark:bg-slate-900 text-slate-800 dark:text-white rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm dark:shadow-lg relative overflow-hidden">
          <div className="absolute top-[-50%] right-[-10%] w-[60%] h-[120%] bg-indigo-500/5 dark:bg-indigo-500/10 rounded-full blur-[100px] pointer-events-none"></div>
          <div className="relative z-10 space-y-3">
            <h4 className="text-[10px] font-extrabold uppercase tracking-widest text-indigo-600 dark:text-indigo-400">
              {language === 'ar' ? 'تصريح مستوى صلاحية الدور الإداري' : 'Role Authority Level Clearance'}
            </h4>
            
            <div className="space-y-2 mt-4 text-[11px] leading-relaxed text-slate-500 dark:text-slate-300">
              <p>
                {language === 'ar' 
                  ? `يمتلك حسابك صلاحية "${currentUser.role}". يتم فرض هذه الأذونات بشكل صارم سواء مرئياً في واجهات التصفح أو أمنياً على مستوى قواعد بيانات فايرستور:` 
                  : `Your account holds "${currentUser.role}" authority clearances. Permissions are hard-enforced both visually in the navigation system and securely on Firestore Security Rules level:`}
              </p>
              
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2">
                <div className="p-3 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
                  <span className="block text-[8px] font-black text-indigo-600 dark:text-indigo-400 uppercase tracking-widest mb-1">{language === 'ar' ? 'صلاحيات تعديل العقود' : 'Contract Data Range'}</span>
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    {['owner', 'manager', 'sales'].includes(currentUser.role) ? (language === 'ar' ? '✅ كتابة وتعديل نشط' : '✅ Write/Edit access active') : (language === 'ar' ? '👁️ وضع القراءة فقط' : '👁️ Read-Only access mode')}
                  </span>
                </div>
                <div className="p-3 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
                  <span className="block text-[8px] font-black text-indigo-600 dark:text-indigo-400 uppercase tracking-widest mb-1">{language === 'ar' ? 'دفتر الحسابات والفوترة المالية' : 'Financial Billing Ledger'}</span>
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    {['owner', 'accountant'].includes(currentUser.role) ? (language === 'ar' ? '✅ صلاحية كاملة قراءة وكتابة' : '✅ Comprehensive Write & Read') : (language === 'ar' ? '❌ غير مصرح لك بالوصول' : '❌ Access strictly unauthorized')}
                  </span>
                </div>
                <div className="p-3 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
                  <span className="block text-[8px] font-black text-indigo-600 dark:text-indigo-400 uppercase tracking-widest mb-1">{language === 'ar' ? 'إدارة لوجستيات الأسطول والجدول' : 'Logistics / Off Days control'}</span>
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    {['owner', 'manager'].includes(currentUser.role) ? (language === 'ar' ? '✅ كتابة وتعديل نشط' : '✅ Write/Edit access active') : (language === 'ar' ? '👁️ وضع القراءة فقط' : '👁️ Read-Only access mode')}
                  </span>
                </div>
                <div className="p-3 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
                  <span className="block text-[8px] font-black text-indigo-600 dark:text-indigo-400 uppercase tracking-widest mb-1">{language === 'ar' ? 'مكتب أدوات تكنولوجيا المعلومات الإداري' : 'IT Admin Verification Desk'}</span>
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    {['owner', 'it'].includes(currentUser.role) ? (language === 'ar' ? '✅ تم التحقق من التصريح الإداري' : '✅ Admin Clearance Verified') : (language === 'ar' ? '❌ الوصول مغلق ومحمي' : '❌ Access strictly locked')}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* RIGHT COLUMN: APPLICATION GRAPHICAL ENVIRONMENT SETTINGS */}
      <div className="lg:col-span-5 space-y-6">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
          <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-white flex items-center gap-2">
              <Sliders className="w-4 h-4 text-emerald-500" />
              {language === 'ar' ? 'التفضيلات التشغيلية للتطبيق' : 'App Operational Preferences'}
            </h3>
            <p className="text-[10px] text-slate-400 dark:text-slate-400 font-bold uppercase tracking-widest mt-0.5">
              {language === 'ar' ? 'تعديل تفضيلات العرض ومحاكاة وضع العمل غير المتصل' : 'Alter client-side rendering style & live simulation options'}
            </p>
          </div>

          <div className="p-6 space-y-6">
            {/* UAE Company Tax Identification */}
            <div className="space-y-2 border-b border-slate-100 dark:border-slate-800 pb-5">
              <label className="block text-[10px] font-bold uppercase tracking-widest text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5">
                <Receipt className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                <span>{language === 'ar' ? 'رقم التسجيل الضريبي للشركة في الإمارات (TRN)' : 'UAE Company Tax Registration Number (TRN)'}</span>
              </label>
              <div className="relative rounded-xl shadow-xs">
                <input
                  type="text"
                  maxLength={15}
                  value={companyTRN}
                  onChange={(e) => {
                    const val = e.target.value.replace(/\D/g, ''); // Numeric only
                    setCompanyTRN(val);
                  }}
                  placeholder="e.g. 100254854500003"
                  className="block w-full rounded-xl border border-slate-300 dark:border-slate-800 bg-slate-50/30 dark:bg-slate-800/40 py-2.5 px-4 text-xs font-semibold font-mono tracking-wider text-slate-800 dark:text-white focus:border-indigo-500 focus:bg-white focus:ring-indigo-500 transition"
                />
              </div>
              <p className="text-[9px] text-slate-400 dark:text-slate-500 leading-normal">
                {language === 'ar' 
                  ? 'سيتم عرض رقم التسجيل الضريبي (TRN) المحفوظ تلقائياً على فواتير أو إيصالات العملاء الصادرة ودمجه في حسابات الضرائب. التنسيق: ١٥ رقماً بيانياً إماراتياً.'
                  : 'Saved TRN will be automatically displayed on outgoing client invoices/receipts and included in tax filings. Format: 15-digit UAE numerical format.'}
              </p>
            </div>


            {/* Language Selector (The button that changes the language to Arabic) */}
            <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-5">
              <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400 flex items-center justify-between">
                <span>{language === 'ar' ? 'لغة واجهة التطبيق' : 'Application Interface Language'}</span>
                <span className="text-[9px] font-black bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-1 py-0.2 rounded font-mono uppercase">
                  {language === 'ar' ? 'العربية' : 'English'}
                </span>
              </label>
              
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setLanguage('en')}
                  className={`py-2.5 px-3 text-center rounded-xl text-[10px] font-extrabold uppercase transition cursor-pointer border flex items-center justify-center gap-1.5 ${
                    language === 'en'
                      ? 'bg-indigo-50 border-indigo-300 text-indigo-700 font-black shadow-xs dark:bg-indigo-950 dark:border-indigo-800 dark:text-indigo-400'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  🇬🇧 <span>{language === 'ar' ? 'الإنجليزية (English)' : 'English'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLanguage('ar')}
                  className={`py-2.5 px-3 text-center rounded-xl text-[10px] font-extrabold uppercase transition cursor-pointer border flex items-center justify-center gap-1.5 ${
                    language === 'ar'
                      ? 'bg-indigo-50 border-indigo-300 text-indigo-700 font-black shadow-xs dark:bg-indigo-950 dark:border-indigo-800 dark:text-indigo-400'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  🇦🇪 <span>{language === 'ar' ? 'العربية' : 'Arabic (العربية)'}</span>
                </button>
              </div>
            </div>

            {/* Dark Mode / Light Mode Setting */}
            <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-5">
              <label className="block text-[10px] font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400 flex items-center justify-between">
                <span>{language === 'ar' ? 'المظهر والسمة' : 'Theme Settings'}</span>
                <span className="text-[9px] font-black bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-1 py-0.2 rounded font-mono uppercase">
                  {theme === 'dark' ? (language === 'ar' ? 'الوضع الداكن' : 'Dark Mode') : (language === 'ar' ? 'الوضع الفاتح' : 'Light Mode')}
                </span>
              </label>
              
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setTheme('light')}
                  className={`py-2.5 px-3 text-center rounded-xl text-[10px] font-extrabold uppercase transition cursor-pointer border flex items-center justify-center gap-1.5 ${
                    theme === 'light'
                      ? 'bg-indigo-50 border-indigo-300 text-indigo-700 font-black shadow-xs dark:bg-indigo-950 dark:border-indigo-800 dark:text-indigo-400'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-50'
                  }`}
                >
                  ☀️ <span>{language === 'ar' ? 'الوضع الفاتح' : 'Light Mode'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTheme('dark')}
                  className={`py-2.5 px-3 text-center rounded-xl text-[10px] font-extrabold uppercase transition cursor-pointer border flex items-center justify-center gap-1.5 ${
                    theme === 'dark'
                      ? 'bg-indigo-950 border-indigo-800 text-white font-black shadow-xs'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-50'
                  }`}
                >
                  🌙 <span>{language === 'ar' ? 'الوضع الداكن' : 'Dark Mode'}</span>
                </button>
              </div>
            </div>

            {/* Offline Testing Option */}
            <div className="border-t border-slate-100 dark:border-slate-800 pt-5 space-y-3">
              <h4 className="text-[9px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">{language === 'ar' ? 'خيارات اختبار الاتصال' : 'Connectivity Controls'}</h4>

              <div className="bg-slate-50 dark:bg-slate-800 p-3.5 rounded-xl border border-slate-100 dark:border-slate-800">
                <label className="flex items-center justify-between gap-3 cursor-pointer select-none">
                  <div className="space-y-0.5">
                    <span className="block text-xs font-bold text-rose-700 dark:text-rose-400 flex items-center gap-1">
                      <CloudOff className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                      {language === 'ar' ? 'محاكاة وضع عدم الاتصال بالشبكة' : 'Simulated Offline Mode'}
                    </span>
                    <span className="block text-[10px] text-slate-400 dark:text-slate-500 leading-tight">{language === 'ar' ? 'فرض حالة عدم الاتصال لاختبار فاعلية التخزين المحلي الآمن' : "Force status to 'offline' to verify local storage queue fallback"}</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={simulatedOffline}
                    onChange={(e) => setSimulatedOffline(e.target.checked)}
                    className="w-4.5 h-4.5 rounded border-slate-300 dark:border-slate-700 text-rose-600 focus:ring-rose-500 cursor-pointer"
                  />
                </label>
              </div>
            </div>

            <div className="flex items-center justify-end pt-5 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={handleSaveAppSettings}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[10px] font-bold uppercase tracking-wider cursor-pointer shadow-sm transition"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{language === 'ar' ? 'حفظ إعدادات وتفضيلات التطبيق' : 'Save App Preferences'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* FLOATING TABS MENU CUSTOMIZATION */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50 flex items-start justify-between gap-3">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-white flex items-center gap-2">
                <LayoutGrid className="w-4 h-4 text-[#0e9aa1] dark:text-[#4dd8df]" />
                {language === 'ar' ? 'تخصيص قائمة التبويبات العائمة' : 'Floating Tabs Menu'}
              </h3>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold mt-0.5">
                {language === 'ar'
                  ? 'اختر التبويبات الظاهرة في القائمة الرئيسية وتلك الموضوعة في "أخرى" ورتّبها كما تريد.'
                  : 'Choose which tabs appear in your main bar vs Other, and arrange their order.'}
              </p>
            </div>
            {hasCustomNav && (
              <button
                type="button"
                onClick={resetNavLayout}
                className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-[10px] font-bold transition cursor-pointer"
                title={language === 'ar' ? 'استعادة الترتيب الافتراضي' : 'Reset to default'}
              >
                <RotateCcw className="w-3 h-3" />
                <span>{language === 'ar' ? 'افتراضي' : 'Reset'}</span>
              </button>
            )}
          </div>

          <div className="p-5 space-y-5 text-xs">
            {/* Main Visible Section */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-[#0e9aa1] dark:text-[#4dd8df]">
                  {language === 'ar' ? 'الظاهرة في القائمة الرئيسية' : 'Visible in Main Menu'} ({navLayout.visibleIds.length})
                </span>
                <span className="text-[10px] text-slate-400 dark:text-slate-500 font-medium">
                  {language === 'ar'
                    ? `أول ${MAX_MOBILE_DOCK_TABS} تظهر بالشريط السفلي`
                    : `First ${MAX_MOBILE_DOCK_TABS} show on mobile bar`}
                </span>
              </div>

              {navLayout.visibleIds.length === 0 ? (
                <div className="p-3 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 text-center text-[11px] text-slate-400">
                  {language === 'ar'
                    ? 'لا توجد تبويبات رئيسية. أضف تبويبات من قسم "أخرى" بالأسفل.'
                    : 'No main tabs selected. Move tabs up from Other below.'}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {navLayout.visibleIds.map((id, idx) => {
                    const meta = WORKSPACE_LABELS[id];
                    const inDock = idx < MAX_MOBILE_DOCK_TABS;
                    return (
                      <div
                        key={`nav_vis_${id}`}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-teal-50/50 dark:bg-teal-950/20 border border-teal-200/70 dark:border-teal-800/40"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-5 h-5 rounded-md bg-[#0e9aa1]/15 text-[#0e9aa1] dark:text-[#4dd8df] text-[10px] font-mono font-bold flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                            {language === 'ar' ? meta.labelAr : meta.labelEn}
                          </span>
                          {!inDock && (
                            <span className="hidden sm:inline text-[9px] text-slate-400 shrink-0">
                              {language === 'ar' ? '(القائمة الجانبية)' : '(Drawer on mobile)'}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveNavItem('visible', idx, 'up')}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-white/80 dark:hover:bg-slate-800 disabled:opacity-25 cursor-pointer transition"
                            aria-label="Move up"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === navLayout.visibleIds.length - 1}
                            onClick={() => moveNavItem('visible', idx, 'down')}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-white/80 dark:hover:bg-slate-800 disabled:opacity-25 cursor-pointer transition"
                            aria-label="Move down"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleNavItemSection(id, 'visible')}
                            className="px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer transition whitespace-nowrap"
                          >
                            {language === 'ar' ? 'إلى أخرى' : 'To Other'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Other / More Section */}
            <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-4">
              <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {language === 'ar' ? 'في قسم أخرى / المزيد' : 'Placed in Other / More'} ({navLayout.otherIds.length})
              </div>

              {navLayout.otherIds.length === 0 ? (
                <div className="p-3 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 text-center text-[11px] text-slate-400">
                  {language === 'ar'
                    ? 'جميع التبويبات ظاهرة في القائمة الرئيسية.'
                    : 'All permitted tabs are in the main menu.'}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {navLayout.otherIds.map((id, idx) => {
                    const meta = WORKSPACE_LABELS[id];
                    return (
                      <div
                        key={`nav_oth_${id}`}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/60"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-5 h-5 rounded-md bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300 text-[10px] font-mono font-bold flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <span className="font-medium text-slate-700 dark:text-slate-200 truncate">
                            {language === 'ar' ? meta.labelAr : meta.labelEn}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveNavItem('other', idx, 'up')}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-white dark:hover:bg-slate-700 disabled:opacity-25 cursor-pointer transition"
                            aria-label="Move up"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === navLayout.otherIds.length - 1}
                            onClick={() => moveNavItem('other', idx, 'down')}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-white dark:hover:bg-slate-700 disabled:opacity-25 cursor-pointer transition"
                            aria-label="Move down"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleNavItemSection(id, 'other')}
                            className="px-2 py-1 rounded-lg bg-[#0e9aa1] hover:bg-[#0b8187] text-white text-[10px] font-bold cursor-pointer transition whitespace-nowrap"
                          >
                            {language === 'ar' ? 'إظهار' : 'Show'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <p className="text-[10px] text-slate-400 dark:text-slate-500 leading-relaxed">
              {language === 'ar'
                ? 'تُحفظ التغييرات فوراً وتُطبَّق مباشرة على الشريط الجانبي والشريط السفلي العائم على هذا الجهاز.'
                : 'Changes apply instantly to your floating tabs bar and sidebar on this device.'}
            </p>
          </div>
        </div>

        {/* OWNER-ONLY IPHONE HOME SCREEN WIDGET (SCRIPTABLE) */}
        {isOwnerAccount && (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-4 text-xs">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="space-y-1">
                <span className="text-[9px] font-mono font-bold uppercase tracking-widest text-[#0e9aa1]">
                  {language === 'ar' ? 'خاص بالمالك · آيفون' : 'Owner Only · iOS Widget'}
                </span>
                <h4 className="font-black text-slate-900 dark:text-white text-sm">
                  {language === 'ar'
                    ? 'ويدجت الشاشة الرئيسية للآيفون (Scriptable)'
                    : 'iPhone Home Screen Widget (Scriptable)'}
                </h4>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                    widgetStatus === 'loading'
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700'
                      : widgetStatus === 'none'
                        ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                        : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                  }`}
                >
                  {widgetStatus === 'loading'
                    ? language === 'ar' ? 'جاري الفحص...' : 'Checking...'
                    : widgetStatus === 'none'
                      ? language === 'ar' ? 'غير مُعد' : 'Not configured'
                      : widgetStatus === 'env'
                        ? language === 'ar' ? 'مفتاح سري فعّال' : 'Secret key active'
                        : language === 'ar' ? 'مفتاح خاص فعّال' : 'Key active'}
                </span>
                <div className="p-2 rounded-xl bg-teal-50 dark:bg-teal-950/40 text-[#0e9aa1] border border-teal-200 dark:border-teal-800">
                  <Smartphone className="w-4 h-4" />
                </div>
              </div>
            </div>

            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              {language === 'ar'
                ? 'اعرض مؤشرات لوحة التحكم والتنبيهات والمهام اليومية وآخر المحادثات مباشرة على الشاشة الرئيسية للآيفون بأحجام صغير ومتوسط وكبير بدون أي تكلفة.'
                : 'See your dashboard KPIs, alerts, daily tasks, and latest chats right on your iPhone Home Screen in Small, Medium, or Large sizes.'}
            </p>

            <div className="space-y-3">
              <div className="space-y-1">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {language === 'ar' ? 'رابط التطبيق (App URL)' : 'App URL'}
                </label>
                <input
                  type="url"
                  value={widgetBaseUrl}
                  onChange={(e) => setWidgetBaseUrl(e.target.value)}
                  placeholder="https://wingico.com"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-[11px] font-mono focus:outline-none focus:ring-2 focus:ring-[#0e9aa1]/40"
                />
                {widgetBaseUrl.includes('ais-') && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <p className="text-[10px] text-amber-600 dark:text-amber-400 leading-relaxed">
                      {language === 'ar'
                        ? 'استخدم رابط wingico.com الرسمي حتى يعمل الويدجت مباشرة على الآيفون.'
                        : 'Use your official wingico.com link so your iPhone widget connects directly.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => setWidgetBaseUrl('https://wingico.com')}
                      className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-amber-700 dark:text-amber-300 text-[10px] font-bold cursor-pointer transition whitespace-nowrap"
                    >
                      {language === 'ar' ? 'استخدام wingico.com' : 'Use wingico.com'}
                    </button>
                  </div>
                )}
              </div>

              {widgetStatus === 'none' && !widgetToken ? (
                <button
                  type="button"
                  disabled={widgetBusy}
                  onClick={handleGenerateWidgetKey}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#0e9aa1] hover:bg-[#0b8187] disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer shadow-sm active:scale-[0.99]"
                >
                  <Key className="w-3.5 h-3.5" />
                  <span>
                    {widgetBusy
                      ? language === 'ar' ? 'جاري الإنشاء...' : 'Generating...'
                      : language === 'ar' ? 'إنشاء المفتاح الخاص' : 'Generate Private Key'}
                  </span>
                </button>
              ) : (
                <div className="space-y-2.5">
                  {widgetStatus === 'db' && !widgetToken && (
                    <div className="rounded-xl bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800/70 p-3 space-y-2">
                      <p className="text-[11px] text-teal-900 dark:text-teal-200 leading-relaxed">
                        {language === 'ar'
                          ? 'نسيت المفتاح السابق؟ أنشئ مفتاحاً جديداً بنقرة واحدة وسيتم استبدال القديم تلقائياً.'
                          : "Don't have your previous key? Create a fresh one in one tap — it automatically replaces the old key."}
                      </p>
                      <button
                        type="button"
                        disabled={widgetBusy}
                        onClick={handleRotateWidgetKey}
                        className="w-full py-2 px-3 rounded-xl bg-[#0e9aa1] hover:bg-[#0b8187] disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer shadow-sm active:scale-[0.99]"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${widgetBusy ? 'animate-spin' : ''}`} />
                        <span>
                          {widgetBusy
                            ? language === 'ar' ? 'جاري إنشاء مفتاح جديد...' : 'Creating new key...'
                            : language === 'ar' ? 'إنشاء مفتاح جديد وفتح النسخ' : 'Create New Key & Unlock Copy'}
                        </span>
                      </button>
                    </div>
                  )}

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        {widgetStatus === 'db' && !widgetToken
                          ? language === 'ar' ? 'أو الصق المفتاح المحفوظ' : 'Or Paste Existing Key'
                          : language === 'ar' ? 'المفتاح الخاص للويدجت' : 'Private Widget Key'}
                      </label>
                      {widgetStatus === 'db' && widgetToken && (
                        <button
                          type="button"
                          disabled={widgetBusy}
                          onClick={handleRotateWidgetKey}
                          className="text-[10px] font-bold text-[#0e9aa1] hover:underline cursor-pointer disabled:opacity-50"
                        >
                          {language === 'ar' ? 'استبدال المفتاح' : 'Replace key'}
                        </button>
                      )}
                    </div>
                    <div className="relative flex items-center">
                      <input
                        type={showWidgetToken ? 'text' : 'password'}
                        value={widgetToken}
                        onChange={(e) => setWidgetToken(e.target.value)}
                        autoComplete="off"
                        spellCheck={false}
                        placeholder={
                          widgetStatus === 'env'
                            ? language === 'ar'
                              ? 'الصق قيمة WIDGET_API_TOKEN هنا'
                              : 'Paste your WIDGET_API_TOKEN secret here'
                            : language === 'ar'
                              ? 'الصق المفتاح الخاص المحفوظ لديك'
                              : 'Paste your saved private widget key'
                        }
                        className="w-full px-3 py-2 pr-9 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-[11px] font-mono focus:outline-none focus:ring-2 focus:ring-[#0e9aa1]/40"
                      />
                      <button
                        type="button"
                        onClick={() => setShowWidgetToken((v) => !v)}
                        aria-label={showWidgetToken ? 'Hide key' : 'Show key'}
                        className="absolute right-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      >
                        {showWidgetToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <p className="text-[10px] text-slate-400 dark:text-slate-500 leading-relaxed">
                      {widgetToken
                        ? language === 'ar'
                          ? 'يُحفظ المفتاح في ذاكرة هذه الجلسة فقط ولا يُخزَّن في المتصفح. اضغط نسخ سكربت Scriptable الآن.'
                          : 'Kept in memory for this session only (never saved in browser storage). Tap Copy Scriptable Script now.'
                        : widgetStatus === 'env'
                          ? language === 'ar'
                            ? 'المفتاح مُعرَّف في إعدادات الأسرار (WIDGET_API_TOKEN).'
                            : 'This key is managed by your WIDGET_API_TOKEN secret.'
                          : language === 'ar'
                            ? 'لا يتم حفظ المفتاح الأصلي لأسباب أمنية — يمكنك إنشاء مفتاح جديد في أي وقت.'
                            : 'The raw key is never stored for security — create a new one anytime above.'}
                    </p>
                  </div>
                </div>
              )}

              {widgetError && (
                <div className="flex items-start gap-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-3 py-2 text-[11px] text-rose-700 dark:text-rose-300">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{widgetError}</span>
                </div>
              )}

              {/* Widget Appearance Theme */}
              <div className="space-y-1.5">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {language === 'ar' ? 'مظهر الويدجت' : 'Widget Appearance'}
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['auto', 'dark', 'light'] as ScriptableWidgetTheme[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setWidgetTheme(mode)}
                      className={`py-1.5 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
                        widgetTheme === mode
                          ? 'bg-[#0e9aa1] text-white border-[#0e9aa1]'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-[#0e9aa1]/50'
                      }`}
                    >
                      {mode === 'auto'
                        ? language === 'ar' ? 'تلقائي' : 'Auto'
                        : mode === 'dark'
                          ? language === 'ar' ? 'داكن' : 'Dark'
                          : language === 'ar' ? 'فاتح' : 'Light'}
                    </button>
                  ))}
                </div>
              </div>

              {widgetTestMsg && (
                <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800 px-3 py-2 text-[11px] text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                  <Check className="w-3.5 h-3.5 shrink-0" />
                  <span>{widgetTestMsg}</span>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  disabled={!widgetToken.trim() || widgetBusy}
                  onClick={async () => {
                    setWidgetBusy(true);
                    setWidgetError(null);
                    setWidgetTestMsg(null);
                    try {
                      const res = await fetch(buildApiUrl('/api/widget-summary'), {
                        headers: { Authorization: `Bearer ${widgetToken.trim()}`, Accept: 'application/json' },
                        cache: 'no-store',
                      });
                      const data = await res.json().catch(() => ({}));
                      if (!res.ok || data?.error) {
                        setWidgetError(typeof data?.error === 'string' ? data.error : `Feed check failed (HTTP ${res.status}).`);
                        return;
                      }
                      setWidgetTestMsg(
                        language === 'ar'
                          ? `متصل بنجاح · ${data.dashboard?.activeClients ?? 0} عميل · ${data.tasks?.pendingCount ?? 0} مهام · ${data.alerts?.total ?? 0} تنبيهات`
                          : `Feed live · ${data.dashboard?.activeClients ?? 0} clients · ${data.tasks?.pendingCount ?? 0} tasks · ${data.alerts?.total ?? 0} alerts`
                      );
                    } catch {
                      setWidgetError(language === 'ar' ? 'تعذر اختبار الاتصال بالخادم.' : 'Could not reach the widget feed endpoint.');
                    } finally {
                      setWidgetBusy(false);
                    }
                  }}
                  className="sm:w-auto px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 disabled:opacity-40 disabled:cursor-not-allowed text-slate-700 dark:text-slate-200 font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${widgetBusy ? 'animate-spin' : ''}`} />
                  <span>{language === 'ar' ? 'اختبار' : 'Test Feed'}</span>
                </button>

                <button
                  type="button"
                  disabled={!widgetToken.trim() || !widgetBaseUrl.trim()}
                  onClick={handleCopyWidgetScript}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-40 disabled:cursor-not-allowed text-white dark:text-slate-900 font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer shadow-sm active:scale-[0.99]"
                >
                  {widgetCopied ? <Check className="w-3.5 h-3.5 text-emerald-400 dark:text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>
                    {widgetCopied
                      ? language === 'ar' ? 'تم النسخ!' : 'Script Copied!'
                      : language === 'ar' ? 'نسخ سكربت Scriptable' : 'Copy Scriptable Script'}
                  </span>
                </button>
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/70 p-3.5 space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                {language === 'ar' ? 'خطوات التثبيت السريعة' : '3-Step iPhone Setup'}
              </div>
              <ol className="list-decimal list-inside space-y-1.5 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                <li>
                  {language === 'ar'
                    ? 'حمّل تطبيق Scriptable المجاني من متجر App Store.'
                    : 'Install the free Scriptable app from the App Store.'}
                </li>
                <li>
                  {language === 'ar'
                    ? 'اضغط (+)، الصق السكربت المنسوخ، وسمِّه Wingi Connect.'
                    : 'Tap +, paste the copied script, and name it Wingi Connect.'}
                </li>
                <li>
                  {language === 'ar'
                    ? 'أضف ويدجت Scriptable (صغير/متوسط/كبير) للشاشة الرئيسية واختر Wingi Connect.'
                    : 'Add a Scriptable widget (Small, Medium, or Large) to your iPhone Home Screen and choose Wingi Connect.'}
                </li>
              </ol>
            </div>
          </div>
        )}

        {/* QUICK TOUR & DEVICE REMEMBERED WALKTHROUGH */}
        <div className="bg-gradient-to-br from-indigo-950/40 via-slate-900 to-purple-950/40 rounded-2xl border border-indigo-500/40 p-5 shadow-sm space-y-4 text-xs">
          <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
            <div className="space-y-1">
              <span className="text-[9px] font-mono font-bold uppercase tracking-widest text-indigo-400">
                {language === 'ar' ? 'الجولة التعريفيّة وميزات التطبيق' : 'Onboarding Tour & Feature Guide'}
              </span>
              <h4 className="font-black text-white text-sm">
                {language === 'ar' ? 'دليل استخدام النظام للجهاز الحالي' : 'App Quick Tour on this Device'}
              </h4>
            </div>
            <div className="p-2 rounded-xl bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 shrink-0">
              <Sparkles className="w-4 h-4 text-amber-300" />
            </div>
          </div>

          <p className="text-[11px] text-slate-300 leading-relaxed">
            {language === 'ar'
              ? 'تم حفظ حالة تخطي أو إكمال الجولة التعريفيّة على هذا الجهاز تلقائياً حتى لا تظهر لك كإشعار مزعج في كل مرة. يمكنك في أي وقت إعادة تشغيلها للاطلاع على ميزات وأدوات النظام.'
              : 'The tour is remembered on this browser/device so it never interrupts you automatically. You can replay the walkthrough anytime to review workflows and team tools.'}
          </p>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                if (onReplayTour) {
                  onReplayTour();
                } else {
                  resetDeviceTourMemory('employee');
                  window.location.reload();
                }
              }}
              className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-black text-xs uppercase tracking-wider transition cursor-pointer shadow-md flex items-center justify-center gap-2 active:scale-95"
            >
              <Eye className="w-3.5 h-3.5 text-amber-300" />
              <span>{language === 'ar' ? 'إعادة تشغيل الجولة التعريفيّة' : 'Replay Quick Tour'}</span>
            </button>

            <span className="text-[10px] text-emerald-400 font-mono font-bold flex items-center justify-center gap-1 bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-1 rounded-lg">
              <Check className="w-3 h-3" />
              <span>{language === 'ar' ? 'الجهاز محفوظ: لا إزعاج تلقائي' : 'Device Remembered: No Popups'}</span>
            </span>
          </div>
        </div>

        {/* SYSTEM REFRESH INFO PANEL */}
        <div className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 p-5 rounded-2xl space-y-3 leading-relaxed text-slate-600 dark:text-slate-300 text-xs">
          <div className="flex items-start gap-3">
            <Info className="w-5 h-5 text-indigo-500 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h5 className="font-bold text-slate-800 dark:text-white uppercase text-[10px] tracking-wider">{language === 'ar' ? 'الذاكرة المحلية السريعة للمتصفح' : 'Browser Local Cache Storage'}</h5>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {language === 'ar' 
                  ? 'يستخدم نظام وينجي التخزين المحلي للمتصفح لحفظ بيانات العمليات وتفضيلات التجربة محلياً. لا يؤدي مسح الذاكرة المؤقتة لمستعرض الويب إلى فقدان سجلات قاعدة البيانات السحابية فايرستور.'
                  : 'Wingi Connect utilizes browser-level localStorage for offline persistence state caching. Clearing your browser data will restore default values, but won\'t wipe remote Firestore database records.'}
              </p>
            </div>
          </div>
        </div>
      </div>

    </div>
  );
}
