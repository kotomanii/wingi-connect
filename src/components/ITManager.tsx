import React, { useState, useEffect, useMemo, useRef, useCallback, Suspense } from 'react';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import { db, handleFirestoreError, OperationType, collection, addDoc, updateDoc, deleteDoc, doc, onSnapshot, query, getDocs, where } from '../firebase';
import { UserProfile, UserRole, PendingSignup } from '../types';
import { deduplicateProfiles, getCanonicalEmail, isOwnerEmail, isOwnerUser, maskEmailForViewer, shouldHideEmailForViewer } from '../utils/userPrivacy';
import SearchableClientSelect from './SearchableClientSelect';
import { useLanguage } from '../utils/LanguageContext';
import { 
  Shield, 
  UserPlus, 
  Key, 
  Trash2, 
  Edit2, 
  Check, 
  RefreshCw, 
  X, 
  Info, 
  Sparkles, 
  Mail, 
  UserCheck, 
  Clock, 
  ThumbsUp, 
  ThumbsDown,
  AlertCircle,
  Radio,
  Activity,
  Bell,
  Send,
  Wifi,
  QrCode,
  Smartphone,
  Eye,
  Layers,
  Plus,
  ChevronDown,
  Terminal,
  Cpu,
  Copy,
  History
} from 'lucide-react';
import { runVapidPushHandshakeDiagnostic, testDeviceBackgroundPush, VapidHandshakeDiagnosticResult } from '../utils/pushNotifications';
import { requestPasswordDeletion } from '../utils/passwordConfirmService';
import WingiLoader, { WingiInlineLoader } from './WingiLoader';
import SaveActionButton, { AnimatedCheckmark } from './SaveActionButton';
import { showAppToast } from '../utils/appToast';

const ITQrScanTelemetry = lazyWithRetry(() => import('./ITQrScanTelemetry'));
const ITClientActivityDesk = lazyWithRetry(() => import('./ITClientActivityDesk'));
const TabAccessGrantsManager = lazyWithRetry(() => import('./TabAccessGrantsManager'));
const ITActionsHistoryDesk = lazyWithRetry(() => import('./ITActionsHistoryDesk'));

interface ITManagerProps {
  profiles: UserProfile[];
  currentUserId: string;
  currentUser?: UserProfile;
  isLoading: boolean;
  onGrantChanged?: () => void;
}

const AVATAR_COLORS = [
  'bg-indigo-600',
  'bg-emerald-600',
  'bg-amber-600',
  'bg-sky-600',
  'bg-purple-600',
  'bg-rose-600',
  'bg-fuchsia-600',
  'bg-violet-600'
];

type ITActiveTab = 'tab_access_grants' | 'actions_history' | 'qr_scans' | 'client_activity' | 'directory' | 'pending' | 'presence' | 'broadcast' | 'custom_roles' | 'overview_list';

export default function ITManager({ profiles, currentUserId, currentUser, isLoading, onGrantChanged }: ITManagerProps) {
  const { theme } = useLanguage();
  const [activeSubTab, setActiveSubTab] = useState<ITActiveTab>('tab_access_grants');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'declined'>('all');

  // Deduplicated directory accounts so Active Accounts never shows duplicates
  const uniqueProfiles = useMemo(() => deduplicateProfiles(profiles), [profiles]);

  // IT Console Hub Dropdown Menu state & viewport-safe fixed positioning
  const [isConsoleMenuOpen, setIsConsoleMenuOpen] = useState(false);
  const consoleTriggerRef = useRef<HTMLButtonElement | null>(null);
  const consoleMenuRef = useRef<HTMLDivElement | null>(null);
  const [consoleMenuStyle, setConsoleMenuStyle] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    maxHeight: number;
  }>({ top: 80, left: 16, width: 288, maxHeight: 420 });

  const updateConsoleMenuPosition = useCallback(() => {
    const trigger = consoleTriggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const padding = 12;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(296, vw - padding * 2);

    // Align right edge to trigger right edge when space allows, always clamped within screen bounds
    let left = rect.right - width;
    if (left < padding) left = rect.left;
    if (left + width > vw - padding) left = vw - width - padding;
    if (left < padding) left = padding;

    const spaceBelow = vh - rect.bottom - padding;
    const spaceAbove = rect.top - padding;

    if (spaceBelow >= 340 || spaceBelow >= spaceAbove) {
      setConsoleMenuStyle({
        top: Math.max(padding, rect.bottom + 8),
        left,
        width,
        maxHeight: Math.max(200, spaceBelow - 12),
      });
    } else {
      setConsoleMenuStyle({
        bottom: Math.max(padding, vh - rect.top + 8),
        left,
        width,
        maxHeight: Math.max(200, spaceAbove - 12),
      });
    }
  }, []);

  useEffect(() => {
    if (!isConsoleMenuOpen) return;
    updateConsoleMenuPosition();

    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        consoleMenuRef.current?.contains(target) ||
        consoleTriggerRef.current?.contains(target)
      ) {
        return;
      }
      setIsConsoleMenuOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsConsoleMenuOpen(false);
    };
    const handleReposition = () => updateConsoleMenuPosition();

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [isConsoleMenuOpen, updateConsoleMenuPosition]);

  // Listen to direct subtab navigation events (e.g. clicking New Account Clearance alert)
  useEffect(() => {
    const handleSubTabEvent = (e: any) => {
      const targetSubTab = e?.detail as ITActiveTab | undefined;
      if (targetSubTab) {
        setActiveSubTab(targetSubTab);
        if (targetSubTab === 'pending') {
          setStatusFilter('pending');
        }
      }
    };
    window.addEventListener('wingi_open_it_subtab', handleSubTabEvent);
    return () => window.removeEventListener('wingi_open_it_subtab', handleSubTabEvent);
  }, []);

  // Custom Roles & Access Builder state
  const [customRoles, setCustomRoles] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem('wingi_custom_roles');
      return saved ? JSON.parse(saved) : [
        { id: 'supervisor', name: 'Supervisor', description: 'Can view schedules, contracts, and logistics with reporting', allowedTabs: ['contracts', 'client_cards', 'schedules', 'logistics', 'archive', 'photo_audit'] },
        { id: 'auditor', name: 'Compliance Auditor', description: 'Read-only access to all compliance archives and records', allowedTabs: ['archive', 'client_cards', 'schedules', 'templates'] }
      ];
    } catch {
      return [];
    }
  });

  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleDesc, setNewRoleDesc] = useState('');
  const [selectedRoleTabs, setSelectedRoleTabs] = useState<string[]>(['contracts', 'client_cards', 'schedules', 'logistics']);
  const [roleSuccessMsg, setRoleSuccessMsg] = useState<string | null>(null);

  const saveCustomRolesToStorage = (roles: any[]) => {
    setCustomRoles(roles);
    try {
      localStorage.setItem('wingi_custom_roles', JSON.stringify(roles));
    } catch (e) {
      console.error('Error saving custom roles:', e);
    }
  };

  // Client list & Presence state
  const [clients, setClients] = useState<any[]>([]);
  const [presenceList, setPresenceList] = useState<any[]>([]);
  const [presenceLoading, setPresenceLoading] = useState(true);
  const [itActivityFeed, setItActivityFeed] = useState<any[]>([]);
  const [presenceNowMs, setPresenceNowMs] = useState<number>(() => Date.now());
  const [selectedPresenceUser, setSelectedPresenceUser] = useState<any | null>(null);

  // Push Broadcast forms state
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastBody, setBroadcastBody] = useState('');
  const [broadcastClientId, setBroadcastClientId] = useState(''); // empty string means "All Clients"
  const [broadcastSending, setBroadcastSending] = useState(false);
  const [broadcastSuccess, setBroadcastSuccess] = useState<string | null>(null);
  const [broadcastError, setBroadcastError] = useState<string | null>(null);

  // Live 1-second timer tick while viewing Live Presence so session duration ticks cleanly
  useEffect(() => {
    if (activeSubTab !== 'presence') return;
    setPresenceNowMs(Date.now());
    const timer = setInterval(() => {
      setPresenceNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [activeSubTab]);

  // Subscribe to clients list
  useEffect(() => {
    const q = query(collection(db, 'clients'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: any[] = [];
      snapshot.forEach((doc) => {
        list.push({ id: doc.id, ...doc.data() });
      });
      setClients(list);
    }, (err) => {
      console.error('Error listening to clients:', err);
    });
    return () => unsubscribe();
  }, []);

  // Subscribe to real-time online presence
  useEffect(() => {
    setPresenceLoading(true);
    const q = query(collection(db, 'online_presence'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: any[] = [];
      snapshot.forEach((doc) => {
        list.push({ id: doc.id, ...doc.data() });
      });
      // Sort presence: Online first, then Idle, then Offline, ordered by lastActive descending
      list.sort((a, b) => {
        const lastA = new Date(a.lastActive).getTime();
        const lastB = new Date(b.lastActive).getTime();
        return lastB - lastA;
      });
      setPresenceList(list);
      setPresenceLoading(false);
    }, (err) => {
      console.error('Error listening to presence:', err);
      setPresenceLoading(false);
    });
    return () => unsubscribe();
  }, []);

  // Subscribe to it_activity_logs for real-time per-user opened screens & actions timeline
  useEffect(() => {
    const q = query(collection(db, 'it_activity_logs'));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const logs: any[] = [];
        snapshot.forEach((d) => {
          logs.push({ id: d.id, ...d.data() });
        });
        logs.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
        setItActivityFeed(logs.slice(0, 350));
      },
      (err) => {
        console.warn('Error listening to it_activity_logs:', err);
      }
    );
    return () => unsubscribe();
  }, []);

  // Handler to send background push notification via server endpoint
  const handleSendPushBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broadcastTitle.trim() || !broadcastBody.trim()) {
      setBroadcastError('Please provide both a title and a body message.');
      return;
    }

    setBroadcastSending(true);
    setBroadcastError(null);
    setBroadcastSuccess(null);

    try {
      const response = await fetch('/api/send-push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: broadcastClientId || undefined,
          audience: broadcastClientId ? 'client' : 'all',
          title: broadcastTitle.trim(),
          body: broadcastBody.trim()
        })
      });

      const resData = await response.json();
      if (resData.success) {
        setBroadcastSuccess(resData.message || 'Notification broadcast completed successfully.');
        setBroadcastTitle('');
        setBroadcastBody('');
      } else {
        setBroadcastError(resData.error || 'Failed to send notifications.');
      }
    } catch (err) {
      console.error('Broadcast fetch error:', err);
      setBroadcastError('Failed to establish connection with notification server.');
    } finally {
      setBroadcastSending(false);
    }
  };

  const handleApplyNotificationTemplate = (title: string, body: string) => {
    setBroadcastTitle(title);
    setBroadcastBody(body);
  };

  // VAPID Handshake Diagnostic State & Test Dispatcher for IT Admin Desk
  const [diagnosticRunning, setDiagnosticRunning] = useState(false);
  const [diagnosticResult, setDiagnosticResult] = useState<VapidHandshakeDiagnosticResult | null>(null);
  const [testPushSending, setTestPushSending] = useState(false);
  const [testPushMessage, setTestPushMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedObject, setCopiedObject] = useState(false);

  // Trigger the VAPID push notification subscription handshake
  const handleTriggerVapidDiagnostic = async () => {
    setDiagnosticRunning(true);
    setDiagnosticResult(null);
    setTestPushMessage(null);

    try {
      const result = await runVapidPushHandshakeDiagnostic({
        role: 'admin',
        userId: currentUserId || 'it_admin',
        userName: 'IT Administrator Desk'
      });
      setDiagnosticResult(result);

      if (result.success) {
        showCustomAlert(
          "VAPID Handshake Successful",
          `Service Worker is correctly registered and active (Scope: ${result.swScope}). The W3C Push Subscription endpoint and crypto keys were verified and saved to Firestore.`
        );
      } else {
        showCustomAlert(
          "Handshake Warning",
          `Diagnostic completed with notice: ${result.error || 'Check browser permissions or console logs.'}`
        );
      }
    } catch (err: any) {
      console.error('[ITManager] Diagnostic error:', err);
      showCustomAlert("Diagnostic Error", `Handshake execution failed: ${err?.message || err}`);
    } finally {
      setDiagnosticRunning(false);
    }
  };

  // Trigger immediate live push test
  const handleSendTestPush = async (delaySec: number = 0) => {
    setTestPushSending(true);
    setTestPushMessage(null);

    try {
      const res = await testDeviceBackgroundPush(delaySec);
      if (res.success) {
        setTestPushMessage({
          type: 'success',
          text: delaySec > 0 
            ? `Test alert queued! Lock your phone screen or close the web app now; it will ring in ${delaySec} seconds.`
            : 'Push test sent! Check your system tray, notification center, or lock screen.'
        });
      } else {
        setTestPushMessage({
          type: 'error',
          text: res.error || 'Failed to dispatch test notification.'
        });
      }
    } catch (err: any) {
      setTestPushMessage({
        type: 'error',
        text: err?.message || 'Network error dispatching test notification.'
      });
    } finally {
      setTestPushSending(false);
    }
  };
  
  // Pending approvals state
  const [pendingRequests, setPendingRequests] = useState<PendingSignup[]>([]);
  const [pendingLoading, setPendingLoading] = useState<boolean>(true);

  // Profile forms state
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<UserRole>('technician');
  const [passcode, setPasscode] = useState('');
  
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState<UserProfile | null>(null);
  
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Custom visual state confirmation dialogs to avoid popup-blocking within dev iframe sandboxes
  const [dialog, setDialog] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    type: 'alert' | 'confirm';
    confirmColor?: 'indigo' | 'rose' | 'emerald';
    onConfirm?: () => void;
  } | null>(null);

  const showCustomAlert = (title: string, message: string) => {
    setDialog({
      isOpen: true,
      title,
      message,
      type: 'alert'
    });
  };

  const showCustomConfirm = (title: string, message: string, onConfirm: () => void, confirmColor: 'indigo' | 'rose' | 'emerald' = 'indigo') => {
    setDialog({
      isOpen: true,
      title,
      message,
      type: 'confirm',
      confirmColor,
      onConfirm
    });
  };

  // Realtime subscribe to pending signups
  useEffect(() => {
    setPendingLoading(true);
    const q = query(collection(db, 'pending_signups'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const requests: PendingSignup[] = [];
      snapshot.forEach((doc) => {
        requests.push({
          id: doc.id,
          ...(doc.data() as Omit<PendingSignup, 'id'>)
        });
      });
      // Sort: newest first
      requests.sort((a, b) => new Date(b.requestedAt).getTime() - new Date(a.requestedAt).getTime());
      setPendingRequests(requests);
      setPendingLoading(false);
    }, (error) => {
      console.error('Error loading pending requests:', error);
      setPendingLoading(false);
      try {
        handleFirestoreError(error, OperationType.LIST, 'pending_signups');
      } catch (err: any) {
        // Log formatted error
      }
    });

    return () => unsubscribe();
  }, []);

  // Auto-generate random passcode (4 digits)
  const generateRandomPasscode = () => {
    const code = Math.floor(1000 + Math.random() * 9000).toString();
    setPasscode(code);
  };

  // Suggest dynamic institutional email matching name
  const handleNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setName(value);
    
    if (value.trim()) {
      const sanitized = value.toLowerCase().replace(/[^a-z0-9]/g, '.');
      setEmail(`${sanitized}@wingiconnect.com`);
    } else {
      setEmail('');
    }
  };

  const resetForm = () => {
    setName('');
    setEmail('');
    setRole('technician');
    setPasscode('');
    setEditingProfile(null);
    setIsFormOpen(false);
    setFeedback(null);
  };

  const handleEditClick = (profile: UserProfile) => {
    const targetIsOwner = isOwnerEmail(profile.email) || (profile.role || '').toLowerCase() === 'owner';
    if (targetIsOwner && !isOwnerUser(currentUser)) {
      showCustomAlert(
        'Protected Executive Account',
        'For privacy and security, the Owner email and credentials cannot be viewed or edited by employees.'
      );
      return;
    }
    setEditingProfile(profile);
    setName(profile.name);
    setEmail(profile.email);
    setRole(profile.role);
    setPasscode(profile.passcode || '1111');
    setIsFormOpen(true);
    setFeedback(null);
  };

  // Create or Update Profile
  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const cleanEmail = email.trim().toLowerCase();
    const canonicalEmail = getCanonicalEmail(cleanEmail);

    if (!name.trim()) {
      setFeedback({ type: 'error', message: 'User Name cannot be empty.' });
      return;
    }
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setFeedback({ type: 'error', message: 'A valid email address is required.' });
      return;
    }
    if (!/^\d{4}$/.test(passcode)) {
      setFeedback({ type: 'error', message: 'Passcode must be a strict 4-digit number (e.g. 1234)' });
      return;
    }

    setSubmitting(true);
    setFeedback(null);

    try {
      if (editingProfile) {
        const targetIsOwner = isOwnerEmail(editingProfile.email) || (editingProfile.role || '').toLowerCase() === 'owner';
        if (targetIsOwner && !isOwnerUser(currentUser)) {
          setFeedback({ type: 'error', message: 'Employees are not permitted to modify the Owner account.' });
          setSubmitting(false);
          return;
        }

        const duplicateOther = uniqueProfiles.some(
          p => p.id !== editingProfile.id && getCanonicalEmail(p.email) === canonicalEmail
        );
        if (duplicateOther) {
          setFeedback({ type: 'error', message: 'Another active account already uses this email address.' });
          setSubmitting(false);
          return;
        }

        // Update existing profile
        const profileRef = doc(db, 'user_profiles', editingProfile.id);
        try {
          await updateDoc(profileRef, {
            name: name.trim(),
            email: cleanEmail,
            role,
            passcode
          });
        } catch (err: any) {
          handleFirestoreError(err, OperationType.UPDATE, `user_profiles/${editingProfile.id}`);
        }
        const okMsg = `Profile for "${name}" successfully updated!`;
        setFeedback({ type: 'success', message: okMsg });
        showAppToast(okMsg, 'success');
      } else {
        // Prevent duplicate accounts across local directory AND Firestore
        const existsLocally = uniqueProfiles.some(
          p => getCanonicalEmail(p.email) === canonicalEmail
        );
        const existingRemote = await getDocs(
          query(collection(db, 'user_profiles'), where('email', '==', cleanEmail))
        );
        if (existsLocally || !existingRemote.empty) {
          setFeedback({ type: 'error', message: 'Duplicate prevented: an active account with this email already exists.' });
          setSubmitting(false);
          return;
        }

        // Create new profile
        const randomColor = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
        const profilesRef = collection(db, 'user_profiles');
        try {
          await addDoc(profilesRef, {
            name: name.trim(),
            email: cleanEmail,
            role,
            passcode,
            avatarColor: randomColor,
            createdAt: new Date().toISOString()
          });
        } catch (err: any) {
          handleFirestoreError(err, OperationType.CREATE, 'user_profiles');
        }
        const okMsg = `New profile for "${name}" generated and verified successfully!`;
        setFeedback({ type: 'success', message: okMsg });
        showAppToast(okMsg, 'success');
      }

      setSubmitting(false);
      setTimeout(() => {
        resetForm();
      }, 950);
    } catch (err: any) {
      const errMsg = err.message || 'Firestore update failed.';
      setFeedback({ type: 'error', message: errMsg });
      showAppToast(errMsg, 'error');
      setSubmitting(false);
    }
  };

  // Revoke active user account profile (Account Password Required + Actions History Logged)
  const handleDeleteProfile = async (profileId: string, profileName: string, profileEmail?: string, profileRole?: string) => {
    if (profileId === currentUserId) {
      showCustomAlert(
        "Security Breach Prevented",
        "You cannot delete your currently active IT administrative session."
      );
      return;
    }

    if (isOwnerEmail(profileEmail) || (profileRole || '').toLowerCase() === 'owner') {
      showCustomAlert(
        "Protected Executive Account",
        "The Owner account cannot be deleted from the directory."
      );
      return;
    }

    const actor: UserProfile = currentUser || {
      id: currentUserId,
      name: 'IT Admin Desk',
      email: '',
      role: 'it',
      avatarColor: 'bg-indigo-600'
    };

    const confirmed = await requestPasswordDeletion({
      currentUser: actor,
      actionType: 'USER_PROFILE_DELETE',
      entityType: 'user_profile',
      entityId: profileId,
      entityLabel: `${profileName} (${profileRole || 'Staff'})`,
      changeSummary: `Permanently deleted employee profile "${profileName}" (role: ${profileRole || 'N/A'}) from IT Admin Desk`,
      beforeSnapshot: {
        id: profileId,
        name: profileName,
        role: profileRole || 'N/A',
        email: profileEmail && !isOwnerEmail(profileEmail) ? profileEmail : '[Protected]'
      }
    });
    if (!confirmed) return;

    try {
      await deleteDoc(doc(db, 'user_profiles', profileId));
      showCustomAlert("Profile Deleted", `User profile "${profileName}" has been permanently deleted and logged in Actions History.`);
    } catch (err: any) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `user_profiles/${profileId}`);
      } catch (formattedErr: any) {
        showCustomAlert("Error", `Profile deletion failed: ${formattedErr.message}`);
      }
    }
  };

  // --- ACTIONS FOR PENIDNG REQUESTS ---
  
  // IT Authorizes and Approves Account Submission
  const handleApproveRequest = async (request: PendingSignup) => {
    if (!request.id) return;
    try {
      const generatedOtp = Math.floor(100000 + Math.random() * 900000).toString();
      const docRef = doc(db, 'pending_signups', request.id);
      
      await updateDoc(docRef, {
        status: 'approved',
        otp: generatedOtp
      });
      
      showCustomAlert(
        "🔐 Authorization Appeal Approved",
        `Dynamic One-Time OTP Verification Code of (${generatedOtp}) has been dispatched to applicant "${request.name}". Their client terminal will automatically transition to OTP verification!`
      );
    } catch (err: any) {
      console.error('Approval failed:', err);
      showCustomAlert("Authorization Failed", `Authorization failed to write to Firestore: ${err.message}`);
    }
  };

  // IT Declines and Suspends Submission
  const handleDeclineRequest = async (requestId: string, requesterName: string) => {
    showCustomConfirm(
      "Decline Signup Request",
      `Are you sure you want to decline and erase signup request from "${requesterName}"? This action rejects their appeal.`,
      async () => {
        try {
          const docRef = doc(db, 'pending_signups', requestId);
          await updateDoc(docRef, {
            status: 'declined'
          });
          showCustomAlert("Request Declined", `The signup request from "${requesterName}" has been declined.`);
        } catch (err: any) {
          console.error('Decline request failed:', err);
          try {
            handleFirestoreError(err, OperationType.DELETE, `pending_signups/${requestId}`);
          } catch (formattedErr: any) {
            showCustomAlert("Error", `Decline transaction failed: ${formattedErr.message}`);
          }
        }
      },
      'rose'
    );
  };

  return (
    <div className="space-y-6">
      
      {/* 2-Tier Header and Information Core */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-5 text-left">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-purple-600" />
            <h3 className="text-sm font-black uppercase tracking-wider text-slate-800">IT Security & Gate Clearance Console</h3>
          </div>
          <p className="text-xs text-slate-400 font-medium max-w-xl">
            Authorize dynamic registrations, audit active enterprise profiles, and manage corporate role permissions from a centralized Firestore clearance datastore.
          </p>
        </div>

        {/* Action Controls & Dropdown Menu for IT Security Console */}
        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={handleTriggerVapidDiagnostic}
            disabled={diagnosticRunning}
            className="px-3.5 py-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 rounded-2xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center gap-2 shadow-xs active:scale-95 disabled:opacity-50"
            title="Trigger VAPID Push Handshake Diagnostic"
          >
            {diagnosticRunning ? (
              <WingiInlineLoader className="w-5 h-5" />
            ) : (
              <Cpu className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            )}
            <span>VAPID Handshake Test</span>
          </button>

          <button
            type="button"
            onClick={() => handleSendTestPush(0)}
            disabled={testPushSending}
            className="px-3.5 py-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-2xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center gap-2 shadow-xs active:scale-95 disabled:opacity-50"
            title="Dispatch immediate Push Notification test to all registered devices"
          >
            {testPushSending ? (
              <WingiInlineLoader className="w-5 h-5" />
            ) : (
              <Bell className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            )}
            <span>Send Push Test</span>
          </button>

          <div className="relative inline-block text-left">
            <button
              ref={consoleTriggerRef}
              type="button"
              onClick={() => setIsConsoleMenuOpen((prev) => !prev)}
              aria-expanded={isConsoleMenuOpen}
              className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white dark:bg-purple-600 dark:hover:bg-purple-500 rounded-2xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center gap-2.5 border border-slate-700 shadow-md active:scale-95"
              title="IT Admin Console Hub Menu"
            >
              <Shield className="w-4 h-4 text-purple-300" />
              <span className="font-extrabold">IT Console Hub</span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${isConsoleMenuOpen ? 'rotate-180' : ''}`} />
            </button>

            {/* Popover List Dropdown - Fixed & Viewport Clamped for 100% visibility */}
            {isConsoleMenuOpen && (
              <div
                ref={consoleMenuRef}
                id="it_admin_dropdown_popover"
                style={{
                  position: 'fixed',
                  top: consoleMenuStyle.top !== undefined ? `${consoleMenuStyle.top}px` : undefined,
                  bottom: consoleMenuStyle.bottom !== undefined ? `${consoleMenuStyle.bottom}px` : undefined,
                  left: `${consoleMenuStyle.left}px`,
                  width: `${consoleMenuStyle.width}px`,
                  maxHeight: `${consoleMenuStyle.maxHeight}px`,
                }}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl z-[250] p-3 space-y-2 animate-fade-in text-left overflow-y-auto overscroll-contain"
              >
                <div className="px-2 pb-2 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between sticky top-0 bg-white dark:bg-slate-900 z-10">
                  <span className="text-xs font-black uppercase tracking-widest text-slate-800 dark:text-slate-200 font-mono">
                    IT Security Hub
                  </span>
                  <span className="bg-purple-50 dark:bg-purple-950 text-purple-600 dark:text-purple-400 text-[9px] font-mono font-black px-2 py-0.5 rounded-full border border-purple-200 dark:border-purple-800">
                    Menu
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  {[
                    { id: 'tab_access_grants', label: 'Operations Hub Access', icon: Key, color: 'text-amber-500' },
                    { id: 'actions_history', label: 'Actions History (Passcode Audit)', icon: History, color: 'text-purple-500' },
                    { id: 'qr_scans', label: 'QR Scans Telemetry', icon: QrCode, color: 'text-indigo-600' },
                    { id: 'client_activity', label: 'Client Session & Audits', icon: Activity, color: 'text-emerald-500' },
                    { id: 'directory', label: 'Active Team Directory', icon: UserCheck, color: 'text-slate-600' },
                    { id: 'pending', label: `Pending Signups (${pendingRequests.filter(r => (r.status || 'pending') === 'pending').length})`, icon: Clock, color: 'text-amber-500' },
                    { id: 'presence', label: 'Live Team Presence', icon: Wifi, color: 'text-emerald-500' },
                    { id: 'overview_list', label: 'Master Overview List', icon: Layers, color: 'text-indigo-600' },
                    { id: 'broadcast', label: 'Push Broadcaster', icon: Radio, color: 'text-rose-500' },
                    { id: 'custom_roles', label: 'Custom Roles & Access', icon: Shield, color: 'text-purple-600' },
                  ].map((item) => {
                    const IconComponent = item.icon;
                    return (
                      <button
                        type="button"
                        key={item.id}
                        onClick={() => {
                          setActiveSubTab(item.id as ITActiveTab);
                          setIsConsoleMenuOpen(false);
                        }}
                        className={`w-full px-3.5 py-2.5 rounded-2xl text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-between border ${
                          activeSubTab === item.id
                            ? 'bg-purple-600 text-white border-purple-500 shadow-md'
                            : 'bg-slate-50 dark:bg-slate-950/40 border-slate-200 dark:border-slate-800 hover:bg-slate-100 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <span className="flex items-center gap-2 text-left">
                          <IconComponent className={`w-3.5 h-3.5 shrink-0 ${activeSubTab === item.id ? 'text-white' : item.color}`} />
                          <span>{item.label}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Horizontal Sub-Navigation Tab Switcher for Quick Access */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
        {[
          { id: 'tab_access_grants', label: 'Operations Hub Access', icon: Key, badge: 'KEY' },
          { id: 'actions_history', label: 'Actions History', icon: History, badge: 'PASSCODE' },
          { id: 'qr_scans', label: 'QR Scans', icon: QrCode },
          { id: 'client_activity', label: 'Client Activity', icon: Activity },
          { id: 'directory', label: 'Team Directory', icon: UserCheck },
          { id: 'pending', label: `Pending (${pendingRequests.filter(r => (r.status || 'pending') === 'pending').length})`, icon: Clock },
          { id: 'presence', label: 'Live Presence', icon: Wifi },
          { id: 'overview_list', label: 'Master Overview', icon: Layers },
          { id: 'broadcast', label: 'Broadcast', icon: Radio },
          { id: 'custom_roles', label: 'Custom Roles', icon: Shield },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeSubTab === tab.id;
          return (
            <button
              type="button"
              key={tab.id}
              onClick={() => setActiveSubTab(tab.id as ITActiveTab)}
              className={`px-3.5 py-2 rounded-2xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center gap-2 shrink-0 border ${
                isActive
                  ? 'bg-indigo-600 text-white border-indigo-700 shadow-md'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-amber-300' : 'text-indigo-600 dark:text-indigo-400'}`} />
              <span>{tab.label}</span>
              {tab.badge && (
                <span className="px-1.5 py-0.2 bg-amber-400 text-slate-950 rounded text-[8px] font-mono font-black">
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Persistent Diagnostic Visual Feedback Card (visible whenever diagnostic is running or result exists) */}
      {(diagnosticRunning || diagnosticResult || testPushMessage) && (
        <div className="bg-slate-950 text-slate-100 rounded-2xl p-6 border border-slate-800 space-y-4 font-mono text-xs animate-fade-in shadow-2xl text-left">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3.5">
            <div className="flex items-center gap-2.5">
              <div className="p-1.5 rounded-lg bg-indigo-950 text-indigo-400 border border-indigo-800">
                <Terminal className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-200">
                  VAPID Push Subscription & Service Worker Live Console
                </h4>
                <p className="text-[10px] text-slate-400 font-sans">
                  Real-time cryptographic handshake status and device PushManager registration state.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleTriggerVapidDiagnostic}
                disabled={diagnosticRunning}
                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-[11px] font-extrabold rounded-xl transition cursor-pointer flex items-center gap-1.5"
              >
                {diagnosticRunning ? <WingiInlineLoader className="w-4 h-4" /> : <RefreshCw className="w-3 h-3" />}
                <span>{diagnosticRunning ? 'Verifying Handshake...' : 'Re-run Handshake'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleSendTestPush(0)}
                disabled={testPushSending}
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-extrabold rounded-xl transition cursor-pointer flex items-center gap-1.5"
              >
                <Bell className="w-3 h-3" />
                <span>Push Test</span>
              </button>

              {diagnosticResult?.subscriptionJSON && (
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(JSON.stringify(diagnosticResult.subscriptionJSON, null, 2));
                    setCopiedObject(true);
                    setTimeout(() => setCopiedObject(false), 2000);
                  }}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] rounded-xl transition cursor-pointer border border-slate-700 flex items-center gap-1.5"
                >
                  <Copy className="w-3 h-3" />
                  <span>{copiedObject ? 'Copied!' : 'Copy JSON'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setDiagnosticResult(null);
                  setTestPushMessage(null);
                }}
                className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white rounded-xl transition cursor-pointer border border-slate-700"
                title="Dismiss Console"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Test push notification toast inside diagnostic panel */}
          {testPushMessage && (
            <div className={`p-3 rounded-xl text-xs font-sans font-medium flex items-center gap-2 ${
              testPushMessage.type === 'success'
                ? 'bg-emerald-950/60 border border-emerald-800 text-emerald-300'
                : 'bg-rose-950/60 border border-rose-800 text-rose-300'
            }`}>
              {testPushMessage.type === 'success' ? (
                <Check className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              )}
              <span>{testPushMessage.text}</span>
            </div>
          )}

          {/* Metadata Cards */}
          {diagnosticResult && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-[11px]">
              <div className="bg-slate-900/90 p-3 rounded-xl border border-slate-800/80">
                <span className="text-[10px] uppercase text-slate-500 block">SW Scope</span>
                <span className="text-emerald-400 font-bold truncate block" title={diagnosticResult.swScope || 'None'}>
                  {diagnosticResult.swScope || 'None'}
                </span>
              </div>

              <div className="bg-slate-900/90 p-3 rounded-xl border border-slate-800/80">
                <span className="text-[10px] uppercase text-slate-500 block">Worker State</span>
                <span className="text-indigo-400 font-bold uppercase block">
                  {diagnosticResult.swState || 'active'}
                </span>
              </div>

              <div className="bg-slate-900/90 p-3 rounded-xl border border-slate-800/80">
                <span className="text-[10px] uppercase text-slate-500 block">Permission</span>
                <span className={`font-bold uppercase block ${diagnosticResult.permission === 'granted' ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {diagnosticResult.permission || 'granted'}
                </span>
              </div>

              <div className="bg-slate-900/90 p-3 rounded-xl border border-slate-800/80">
                <span className="text-[10px] uppercase text-slate-500 block">Push Endpoint</span>
                <span className="text-slate-300 truncate block" title={diagnosticResult.endpoint || 'N/A'}>
                  {diagnosticResult.endpoint ? `${diagnosticResult.endpoint.slice(0, 32)}...` : 'Connected'}
                </span>
              </div>
            </div>
          )}

          {/* Cryptographic Key Tokens */}
          {diagnosticResult?.success && (
            <div className="bg-slate-900/80 p-3.5 rounded-xl border border-slate-800/80 space-y-1.5 text-[11px]">
              <div className="text-[10px] uppercase tracking-wider text-indigo-400 font-bold">
                Cryptographic VAPID & ECDH P-256 Handshake Signature
              </div>
              <div className="space-y-1 text-slate-400">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <span className="text-slate-500">Public Key:</span>
                  <span className="font-mono text-slate-200 text-[10px] truncate max-w-md">{diagnosticResult.vapidPublicKey || 'N/A'}</span>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <span className="text-slate-500">Auth Secret Token:</span>
                  <span className="font-mono text-emerald-400 text-[10px] truncate max-w-md">{diagnosticResult.authKey || 'Verified'}</span>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <span className="text-slate-500">P256DH Public Curve:</span>
                  <span className="font-mono text-indigo-300 text-[10px] truncate max-w-md">{diagnosticResult.p256dhKey || 'Verified'}</span>
                </div>
              </div>
            </div>
          )}

          {/* Step Log Stream */}
          {diagnosticResult?.logs && (
            <div className="space-y-1">
              <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Handshake Diagnostic Stream</span>
              <div className="bg-slate-900 p-3 rounded-xl border border-slate-800/80 max-h-36 overflow-y-auto space-y-1 font-mono text-[10px]">
                {diagnosticResult.logs.map((logLine, idx) => (
                  <div key={idx} className={`${logLine.includes('failed') || logLine.includes('Error') ? 'text-rose-400 font-bold' : logLine.includes('COMPLETE') || logLine.includes('Success') ? 'text-emerald-400 font-bold' : 'text-slate-400'}`}>
                    {logLine}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* VIEW SUB TAB: OPERATIONS HUB ACCESS GRANTS */}
      {activeSubTab === 'tab_access_grants' && (
        <Suspense fallback={<div className="min-h-[240px] flex items-center justify-center"><WingiLoader fullScreen={false} size="sm" /></div>}>
          <TabAccessGrantsManager
            profiles={uniqueProfiles}
            currentUserId={currentUserId}
            currentUserName={currentUser?.name || "IT Admin Desk"}
            currentUser={currentUser}
            onGrantChanged={onGrantChanged}
          />
        </Suspense>
      )}

      {/* VIEW SUB TAB: ACTIONS HISTORY (PASSCODE AUDIT LEDGER) */}
      {activeSubTab === 'actions_history' && (
        <Suspense fallback={<div className="min-h-[240px] flex items-center justify-center"><WingiLoader fullScreen={false} size="sm" /></div>}>
          <ITActionsHistoryDesk currentUser={currentUser} />
        </Suspense>
      )}

      {activeSubTab === 'overview_list' && (
        <div className="space-y-6 text-left animate-fade-in">
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-2">
                  <Layers className="w-4 h-4 text-indigo-600" />
                  Master Consolidated IT Security & Clearance List View
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Complete unified registry of all pending signups, team directory accounts, presence statuses, and security telemetry records.
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <h5 className="text-[11px] font-black uppercase tracking-wider text-slate-700">Pending Authorization Requests ({pendingRequests.length})</h5>
              {/* Mobile Pending Authorization Cards (<768px) */}
              <div className="md:hidden border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
                {pendingRequests.length === 0 ? (
                  <div className="p-6 text-center text-slate-400 italic text-xs">No pending requests found.</div>
                ) : (
                  pendingRequests.map((req) => (
                    <div key={`mob-pend-${req.id}`} className="p-3.5 space-y-2 bg-white">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-slate-800 text-xs truncate">{req.name}</div>
                          <div className="text-[11px] text-slate-600 font-mono truncate">{maskEmailForViewer(req.email, req.role, currentUser)}</div>
                        </div>
                        <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase shrink-0 whitespace-nowrap ${req.status === 'approved' ? 'bg-emerald-100 text-emerald-800' : req.status === 'declined' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'}`}>
                          {req.status || 'pending'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-2 py-0.5 bg-purple-50 text-purple-800 border border-purple-200 rounded-lg text-[10px] font-bold uppercase whitespace-nowrap">{req.role}</span>
                        {(req.status || 'pending') === 'pending' && (
                          <div className="flex items-center gap-1.5">
                            <button type="button" onClick={() => handleApproveRequest(req)} className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-bold uppercase cursor-pointer whitespace-nowrap">
                              Approve
                            </button>
                            <button type="button" onClick={() => handleDeclineRequest(req.id!, req.name)} className="px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[10px] font-bold uppercase cursor-pointer whitespace-nowrap">
                              Decline
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Desktop Pending Authorization Table */}
              <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-2xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase text-slate-500 tracking-wider">
                      <th className="p-3.5">Applicant Name</th>
                      <th className="p-3.5">Email</th>
                      <th className="p-3.5">Role</th>
                      <th className="p-3.5">Status</th>
                      <th className="p-3.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pendingRequests.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="p-6 text-center text-slate-400 italic">No pending requests found.</td>
                      </tr>
                    ) : (
                      pendingRequests.map((req) => (
                        <tr key={req.id} className="hover:bg-slate-50/80 transition">
                          <td className="p-3.5 font-bold text-slate-800">{req.name}</td>
                          <td className="p-3.5 text-slate-600 font-mono text-[11px]">{maskEmailForViewer(req.email, req.role, currentUser)}</td>
                          <td className="p-3.5"><span className="px-2 py-0.5 bg-purple-50 text-purple-800 border border-purple-200 rounded-lg text-[10px] font-bold uppercase whitespace-nowrap">{req.role}</span></td>
                          <td className="p-3.5">
                            <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase whitespace-nowrap ${req.status === 'approved' ? 'bg-emerald-100 text-emerald-800' : req.status === 'declined' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'}`}>
                              {req.status || 'pending'}
                            </span>
                          </td>
                          <td className="p-3.5 text-right space-x-2">
                            {(req.status || 'pending') === 'pending' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleApproveRequest(req)}
                                  className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-bold uppercase cursor-pointer"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeclineRequest(req.id!, req.name)}
                                  className="px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[10px] font-bold uppercase cursor-pointer"
                                >
                                  Decline
                                </button>
                              </>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="space-y-4 pt-4">
              <h5 className="text-[11px] font-black uppercase tracking-wider text-slate-700">Active Team Directory ({uniqueProfiles.length})</h5>
              {/* Mobile Active Team Directory Cards (<768px) */}
              <div className="md:hidden border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
                {uniqueProfiles.map((p) => (
                  <div key={`mob-dir-${p.id}`} className="p-3.5 flex items-center justify-between gap-2 bg-white">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-7 h-7 rounded-full bg-indigo-600 text-white flex items-center justify-center text-[10px] font-bold shrink-0">
                        {p.name.charAt(0)}
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-slate-800 text-xs truncate">{p.name}</div>
                        <div className="text-[10px] text-slate-500 font-mono truncate">{maskEmailForViewer(p.email, p.role, currentUser)}</div>
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span className="px-2 py-0.5 bg-indigo-50 text-indigo-800 border border-indigo-200 rounded-lg text-[9px] font-bold uppercase whitespace-nowrap">{p.role}</span>
                      <span className="text-[9px] text-slate-500">{(p as any).department || 'Operations'}</span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Active Team Directory Table */}
              <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-2xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase text-slate-500 tracking-wider">
                      <th className="p-3.5">Team Member</th>
                      <th className="p-3.5">Email</th>
                      <th className="p-3.5">Role</th>
                      <th className="p-3.5">Department</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {uniqueProfiles.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/80 transition">
                        <td className="p-3.5 font-bold text-slate-800 flex items-center gap-2">
                          <div className="w-7 h-7 rounded-full bg-indigo-600 text-white flex items-center justify-center text-[10px] font-bold">
                            {p.name.charAt(0)}
                          </div>
                          <span>{p.name}</span>
                        </td>
                        <td className="p-3.5 text-slate-600 font-mono text-[11px]">{maskEmailForViewer(p.email, p.role, currentUser)}</td>
                        <td className="p-3.5"><span className="px-2 py-0.5 bg-indigo-50 text-indigo-800 border border-indigo-200 rounded-lg text-[10px] font-bold uppercase whitespace-nowrap">{p.role}</span></td>
                        <td className="p-3.5 text-slate-600 font-medium">{(p as any).department || 'Operations'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VIEW SUB TAB: CUSTOM ROLES & ACCESS BUILDER */}
      {activeSubTab === 'custom_roles' && (
        <div className="space-y-6 text-left animate-fade-in">
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div>
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-2">
                  <Shield className="w-4 h-4 text-purple-600" />
                  Custom Company Roles & Granular Permission Builder
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Define new organizational roles with custom names and enforce granular access restrictions across every platform module.
                </p>
              </div>
            </div>

            {roleSuccessMsg && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium rounded-xl flex items-center gap-2">
                <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{roleSuccessMsg}</span>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newRoleName.trim()) return;
                const newRole = {
                  id: newRoleName.toLowerCase().replace(/\s+/g, '_'),
                  name: newRoleName.trim(),
                  description: newRoleDesc.trim() || 'Custom corporate role with specific permission privileges',
                  allowedTabs: selectedRoleTabs
                };
                const updated = [...customRoles.filter(r => r.id !== newRole.id), newRole];
                saveCustomRolesToStorage(updated);
                setNewRoleName('');
                setNewRoleDesc('');
                setRoleSuccessMsg(`Successfully created role "${newRole.name}" with ${selectedRoleTabs.length} module permissions!`);
                setTimeout(() => setRoleSuccessMsg(null), 4000);
              }}
              className="space-y-4 bg-slate-50 p-5 rounded-2xl border border-slate-200"
            >
              <h5 className="text-[11px] font-black uppercase tracking-wider text-slate-700">Create New Custom Role</h5>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Role Title / Name</label>
                  <input
                    type="text"
                    required
                    value={newRoleName}
                    onChange={(e) => setNewRoleName(e.target.value)}
                    placeholder="e.g. Regional Supervisor"
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-200 focus:border-purple-500 rounded-xl text-xs font-semibold text-slate-800 outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Role Description</label>
                  <input
                    type="text"
                    value={newRoleDesc}
                    onChange={(e) => setNewRoleDesc(e.target.value)}
                    placeholder="e.g. Manages branch operations and field inspections"
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-200 focus:border-purple-500 rounded-xl text-xs font-semibold text-slate-800 outline-none"
                  />
                </div>
              </div>

              <div className="space-y-2 pt-2">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">Allowed Modules & Operational Tabs</label>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                  {[
                    { id: 'contracts', label: 'Contracts Suite' },
                    { id: 'client_cards', label: 'Client Cards' },
                    { id: 'schedules', label: 'Schedules Calendar' },
                    { id: 'logistics', label: 'Logistics Fleet' },
                    { id: 'trip', label: 'Trip Navigator' },
                    { id: 'accounting', label: 'Accounting Ledger' },
                    { id: 'expenses', label: 'Expenses & Petty Cash' },
                    { id: 'whatsapp', label: 'WhatsApp Center' },
                    { id: 'archive', label: 'Compliance Archive' },
                    { id: 'photo_audit', label: 'Photo Audit Logs' },
                    { id: 'sales_desk', label: 'Sales Suite' },
                    { id: 'templates', label: 'Template Studio' },
                    { id: 'route_schedule_ops', label: 'Route & Schedule Ops' }
                  ].map((tab) => {
                    const isChecked = selectedRoleTabs.includes(tab.id);
                    return (
                      <label
                        key={tab.id}
                        className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs font-medium cursor-pointer transition select-none ${
                          isChecked ? 'bg-purple-50 border-purple-300 text-purple-900 font-bold' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedRoleTabs([...selectedRoleTabs, tab.id]);
                            } else {
                              setSelectedRoleTabs(selectedRoleTabs.filter(t => t !== tab.id));
                            }
                          }}
                          className="rounded text-purple-600 focus:ring-purple-500 w-4 h-4"
                        />
                        <span className="text-[11px]">{tab.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition shadow-sm cursor-pointer flex items-center gap-2"
                >
                  <Plus className="w-4 h-4" />
                  Save Custom Role & Permissions
                </button>
              </div>
            </form>

            <div className="space-y-3 pt-4">
              <h5 className="text-[11px] font-black uppercase tracking-wider text-slate-700">Existing Custom Roles ({customRoles.length})</h5>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {customRoles.map((role) => (
                  <div key={role.id} className="p-4 rounded-2xl border border-slate-200 bg-white shadow-xs space-y-3 flex flex-col justify-between">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black uppercase tracking-wide text-purple-900 bg-purple-50 border border-purple-200 px-2.5 py-1 rounded-lg">
                          {role.name}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            const actor: UserProfile = currentUser || {
                              id: currentUserId,
                              name: 'IT Admin Desk',
                              email: '',
                              role: 'it',
                              avatarColor: 'bg-indigo-600'
                            };
                            const confirmed = await requestPasswordDeletion({
                              currentUser: actor,
                              actionType: 'CUSTOM_ROLE_DELETE',
                              entityType: 'custom_role',
                              entityId: role.id,
                              entityLabel: role.name,
                              changeSummary: `Deleted custom clearance role "${role.name}"`,
                              beforeSnapshot: role
                            });
                            if (!confirmed) return;
                            const updated = customRoles.filter(r => r.id !== role.id);
                            saveCustomRolesToStorage(updated);
                          }}
                          className="text-slate-400 hover:text-rose-600 transition p-1 cursor-pointer"
                          title="Delete Role"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      <p className="text-xs text-slate-600 font-medium pt-1">{role.description}</p>
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-slate-100">
                      <span className="text-[9.5px] font-black uppercase tracking-widest text-slate-400">Permitted Modules ({role.allowedTabs?.length || 0}):</span>
                      <div className="flex flex-wrap gap-1">
                        {(role.allowedTabs || []).map((t: string) => (
                          <span key={t} className="text-[9px] bg-slate-100 text-slate-700 font-mono px-2 py-0.5 rounded-md border border-slate-200">
                            {t}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VIEW SUB TAB: QR SCANS TELEMETRY */}
      {activeSubTab === 'qr_scans' && (
        <Suspense fallback={<div className="min-h-[240px] flex items-center justify-center"><WingiLoader fullScreen={false} size="sm" /></div>}>
          <ITQrScanTelemetry />
        </Suspense>
      )}

      {/* VIEW SUB TAB: CLIENT SESSION & ACTIVITY AUDITS */}
      {activeSubTab === 'client_activity' && (
        <Suspense fallback={<div className="min-h-[240px] flex items-center justify-center"><WingiLoader fullScreen={false} size="sm" /></div>}>
          <ITClientActivityDesk />
        </Suspense>
      )}

      {/* VIEW SUB TAB A: ACTIVE DIRECTORY MANAGMENT */}
      {activeSubTab === 'directory' && (
        <div className="space-y-6">
          
          <div className="flex justify-end">
            {!isFormOpen && (
              <button
                onClick={() => {
                  setIsFormOpen(true);
                  generateRandomPasscode();
                }}
                className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-[10px] font-bold uppercase tracking-widest transition flex items-center justify-center gap-2 cursor-pointer shadow-sm"
              >
                <UserPlus className="w-4 h-4" />
                Initialize Single Account
              </button>
            )}
          </div>

          {isFormOpen && (
            <form onSubmit={handleFormSubmit} className="bg-white rounded-2xl border border-slate-200 overflow-hidden animate-fade-in shadow-sm">
              <div className="px-6 py-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-purple-500" />
                  {editingProfile ? `Configure User: ${editingProfile.name}` : 'Provision Custom Access Credentials'}
                </h4>
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-slate-400 hover:text-slate-600 transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                
                {feedback && (
                  <div className={`p-4 rounded-xl text-xs flex items-center gap-2.5 ${
                    feedback.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
                  }`}>
                    {feedback.type === 'success' ? (
                      <AnimatedCheckmark size={18} strokeWidth={2.5} strokeColor="#059669" circleColor="#10b981" />
                    ) : (
                      <Info className="w-4 h-4 shrink-0" />
                    )}
                    <span className="font-medium text-[11px] leading-relaxed">{feedback.message}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  
                  {/* Name Input */}
                  <div className="space-y-2 text-left">
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Requester Full Name</label>
                    <div className="relative">
                      <UserCheck className="w-4 h-4 text-slate-400 absolute left-3 top-3.5" />
                      <input
                        type="text"
                        required
                        value={name}
                        onChange={handleNameChange}
                        placeholder="e.g. David Hasselhoff"
                        className="w-full pl-9 pr-4 py-3 bg-slate-105 border border-slate-200 focus:border-purple-500 focus:bg-white rounded-xl text-xs font-semibold text-slate-800 transition outline-none"
                      />
                    </div>
                  </div>

                  {/* Email */}
                  <div className="space-y-2 text-left">
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Institutional Email Address</label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-3.5" />
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="e.g. david.h@wingiconnect.com"
                        className="w-full pl-9 pr-4 py-3 bg-slate-105 border border-slate-200 focus:border-purple-500 focus:bg-white rounded-xl text-xs font-semibold text-slate-800 transition outline-none"
                      />
                    </div>
                  </div>

                  {/* Corporate User Role Selector */}
                  <div className="space-y-2 text-left">
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Corporate Authorization Level (RBAC Role)</label>
                    <select
                      value={role}
                      onChange={(e) => setRole(e.target.value as UserRole)}
                      className="w-full px-4 py-3 bg-slate-105 border border-slate-200 focus:border-purple-505 focus:bg-white rounded-xl text-xs font-semibold text-slate-800 transition outline-none cursor-pointer"
                    >
                      <option value="technician">Technician (Schedules only, proof logging)</option>
                      <option value="sales">Sales (Quotes, proposals, client agreements & sales desk)</option>
                      <option value="accountant">Accountant (Invoices, budgets, read-only structures)</option>
                      <option value="hr">HR (Human Resources, fleet & off-days management)</option>
                      <option value="manager">Manager (Enters clients & schedules, read operational statistics)</option>
                      <option value="owner">Owner (Full business administrator, complete clearance)</option>
                      <option value="it">IT Administrator (Access configuration engine, dynamic accounts console)</option>
                    </select>
                  </div>

                  {/* Access Pin Code (Password) */}
                  <div className="space-y-2 text-left">
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Numeric Entry Passcode (PIN Password)</label>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Key className="w-4 h-4 text-slate-400 absolute left-3 top-3.5" />
                        <input
                          type="text"
                          required
                          maxLength={4}
                          value={passcode}
                          onChange={(e) => setPasscode(e.target.value.replace(/\D/g, '').substring(0, 4))}
                          placeholder="4 Digit Passcode e.g. 1234"
                          className="w-full pl-9 pr-4 py-3 bg-slate-105 border border-slate-200 focus:border-purple-500 focus:bg-white rounded-xl text-xs font-semibold text-slate-800 tracking-widest font-mono transition outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={generateRandomPasscode}
                        className="px-3.5 bg-slate-100 hover:bg-slate-200 border border-slate-200 hover:border-slate-300 text-slate-700 font-bold text-[10px] uppercase tracking-wide rounded-xl transition cursor-pointer flex items-center gap-1 shrink-0"
                      >
                        <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                        Auto-Gen
                      </button>
                    </div>
                  </div>

                </div>

                <div className="bg-purple-50 border border-purple-100 rounded-xl p-3 text-[10.5px] text-purple-950 font-medium leading-relaxed text-left">
                  <span className="font-extrabold block mb-0.5">Authorization Mapping Matrix:</span>
                  Adding an account directly here bypasses the sign-up review queue. Once provisioned on the cloud, the team member can instantly log in by choosing their profile at the terminal list.
                </div>

              </div>

              <div className="px-6 py-4 bg-slate-50/80 border-t border-slate-100 flex justify-end gap-3.5">
                <button
                  type="button"
                  onClick={resetForm}
                  className="px-4 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-600 rounded-xl text-[10px] font-bold uppercase tracking-widest transition cursor-pointer"
                >
                  Cancel
                </button>
                <SaveActionButton
                  type="submit"
                  isLoading={submitting}
                  hasError={feedback?.type === 'error'}
                  savingText="Updating database..."
                  savedText={editingProfile ? 'Saved' : 'Activated'}
                  className="px-5 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-[10px] font-bold uppercase tracking-widest transition cursor-pointer"
                >
                  {editingProfile ? 'Save Changes' : 'Generate & Activate'}
                </SaveActionButton>
              </div>
            </form>
          )}

          {/* Directory Listings */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="px-6 py-5 border-b border-slate-100 flex items-center justify-between text-left">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">Dynamic RBAC Corporate Directory</h4>
                <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mt-0.5">Current authorized sessions in cloud datastore</p>
              </div>
              <span className="text-[10px] font-extrabold text-purple-700 bg-purple-50 border border-purple-100 px-3 py-1 rounded-full uppercase tracking-wider font-mono">
                {uniqueProfiles.length} Active Accounts
              </span>
            </div>

            {isLoading ? (
              <div className="p-8 text-center text-slate-400 text-xs font-bold flex flex-col items-center justify-center gap-2">
                <WingiLoader fullScreen={false} size="xs" />
                Synchronizing team ledger with Firestore...
              </div>
            ) : uniqueProfiles.length === 0 ? (
              <div className="p-12 text-center text-slate-400 text-xs font-medium">
                No authorized profiles found. Click "Initialize Single Account" to provision.
              </div>
            ) : (
              <>
                {/* Mobile Team Profiles Cards (<768px) */}
                <div className="md:hidden divide-y divide-slate-100">
                  {uniqueProfiles.map((profile) => {
                    const isSelf = profile.id === currentUserId;
                    const profileIsOwner = isOwnerEmail(profile.email) || (profile.role || '').toLowerCase() === 'owner';
                    const hideEmail = shouldHideEmailForViewer(profile.email, profile.role, currentUser);
                    const profilePasscode = hideEmail ? '••••' : (profile.passcode || '----');

                    return (
                      <div key={`mob-prof-${profile.id}`} className="p-4 space-y-2.5 bg-white">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-3 min-w-0">
                            {profile.photo ? (
                              <img src={profile.photo} alt={profile.name} className="w-9 h-9 rounded-xl object-cover shrink-0 border border-slate-200" />
                            ) : (
                              <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-white font-black text-xs shrink-0 ${profile.avatarColor}`}>
                                {profile.name.split(' ').map(n => n[0]).join('')}
                              </div>
                            )}
                            <div className="min-w-0">
                              <span className="block text-xs font-bold text-slate-800 truncate">{profile.name}</span>
                              <span className="text-[11px] font-bold font-mono text-slate-500 block truncate" style={theme === 'dark' ? { color: '#000000' } : undefined}>
                                {maskEmailForViewer(profile.email, profile.role, currentUser)}
                              </span>
                            </div>
                          </div>
                          <span className={`text-[9px] font-black uppercase tracking-wider px-2 py-1 rounded-md border whitespace-nowrap shrink-0 ${
                            profile.role === 'owner' ? 'bg-indigo-50 text-indigo-700 border-indigo-100' :
                            profile.role === 'manager' ? 'bg-emerald-50 text-emerald-700 border-emerald-100' :
                            profile.role === 'sales' ? 'bg-cyan-50 text-cyan-700 border-cyan-100' :
                            profile.role === 'accountant' ? 'bg-amber-50 text-amber-700 border-amber-100' :
                            profile.role === 'it' ? 'bg-purple-50 text-purple-700 border-purple-100' :
                            'bg-sky-50 text-sky-700 border-sky-100'
                          }`}>
                            {profile.role}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-bold text-slate-400 uppercase font-mono">PIN:</span>
                            <span className="px-2 py-0.5 bg-slate-100 border border-slate-200 font-mono text-xs font-black text-slate-700 rounded-lg tabular-nums" style={theme === 'dark' ? { color: '#000000' } : undefined}>
                              {profilePasscode}
                            </span>
                            {isSelf && (
                              <span className="text-[8px] font-extrabold uppercase text-purple-600 font-mono">Active Session</span>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={profileIsOwner && !isOwnerUser(currentUser)}
                              onClick={() => handleEditClick(profile)}
                              className={`p-1.5 text-slate-500 hover:text-purple-600 hover:bg-purple-50 border border-slate-200 rounded-lg transition ${
                                profileIsOwner && !isOwnerUser(currentUser) ? 'opacity-30 cursor-not-allowed' : 'cursor-pointer'
                              }`}
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={isSelf || profileIsOwner}
                              onClick={() => handleDeleteProfile(profile.id, profile.name, profile.email, profile.role)}
                              className={`p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-slate-200 rounded-lg transition ${
                                isSelf || profileIsOwner ? 'opacity-30 cursor-not-allowed' : 'cursor-pointer'
                              }`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Team Directory Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-100">
                        <th className="px-6 py-3.5 text-[9px] font-bold text-slate-400 uppercase tracking-widest">Team Profile Name</th>
                        <th className="px-6 py-3.5 text-[9px] font-bold text-slate-400 uppercase tracking-widest font-mono">Institutional Email</th>
                        <th className="px-6 py-3.5 text-[9px] font-bold text-slate-400 uppercase tracking-widest text-center">Authorization Role</th>
                        <th className="px-6 py-3.5 text-[9px] font-bold text-slate-400 uppercase tracking-widest text-center font-mono">Active PIN passcode</th>
                        <th className="px-6 py-3.5 text-[9px] font-bold text-slate-400 uppercase tracking-widest text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {uniqueProfiles.map((profile) => {
                        const isSelf = profile.id === currentUserId;
                        const profileIsOwner = isOwnerEmail(profile.email) || (profile.role || '').toLowerCase() === 'owner';
                        const hideEmail = shouldHideEmailForViewer(profile.email, profile.role, currentUser);
                        const profilePasscode = hideEmail ? '••••' : (profile.passcode || '----');

                        return (
                          <tr key={profile.id} className="hover:bg-slate-50/50 transition">
                            <td className="px-6 py-4.5">
                              <div className="flex items-center gap-3">
                                {profile.photo ? (
                                  <img 
                                    src={profile.photo} 
                                    alt={profile.name} 
                                    className="w-8.5 h-8.5 rounded-xl object-cover shrink-0 select-none border border-slate-200" 
                                  />
                                ) : (
                                  <div className={`w-8.5 h-8.5 rounded-xl flex items-center justify-center text-white font-black text-xs shrink-0 select-none ${profile.avatarColor}`}>
                                    {profile.name.split(' ').map(n => n[0]).join('')}
                                  </div>
                                )}
                                <div>
                                  <span className="block text-xs font-bold text-slate-800">{profile.name}</span>
                                  {isSelf && (
                                    <span className="inline-flex items-center gap-1 text-[8px] font-extrabold uppercase tracking-wide text-purple-600 font-mono mt-0.5">
                                      [ Active IT Administrative Session ]
                                    </span>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="px-6 py-4.5">
                              <span className="text-xs font-bold font-mono text-slate-400" style={theme === 'dark' ? { color: '#000000' } : undefined}>
                                {maskEmailForViewer(profile.email, profile.role, currentUser)}
                              </span>
                            </td>
                            <td className="px-6 py-4.5 text-center">
                              <span className={`text-[9px] font-black uppercase tracking-wider px-2 py-1 rounded-md inline-block border whitespace-nowrap ${
                                profile.role === 'owner' ? 'bg-indigo-50 text-indigo-700 border-indigo-100' :
                                profile.role === 'manager' ? 'bg-emerald-50 text-emerald-700 border-emerald-100' :
                                profile.role === 'sales' ? 'bg-cyan-50 text-cyan-700 border-cyan-100 font-bold' :
                                profile.role === 'accountant' ? 'bg-amber-50 text-amber-700 border-amber-100' :
                                profile.role === 'it' ? 'bg-purple-50 text-purple-700 border-purple-100 font-bold' :
                                'bg-sky-50 text-sky-700 border-sky-100'
                              }`}>
                                {profile.role}
                              </span>
                            </td>
                            <td className="px-6 py-4.5 text-center">
                              <span className="px-2.5 py-1 bg-slate-100 border border-slate-200 font-mono text-xs font-black text-slate-700 rounded-lg select-all tabular-nums" style={theme === 'dark' ? { color: '#000000' } : undefined}>
                                {profilePasscode}
                              </span>
                            </td>
                            <td className="px-6 py-4.5">
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  disabled={profileIsOwner && !isOwnerUser(currentUser)}
                                  onClick={() => handleEditClick(profile)}
                                  className={`p-1.5 text-slate-500 hover:text-purple-600 hover:bg-purple-50 border border-slate-200 hover:border-purple-100 rounded-lg transition ${
                                    profileIsOwner && !isOwnerUser(currentUser) ? 'opacity-30 cursor-not-allowed' : 'cursor-pointer'
                                  }`}
                                  title={profileIsOwner && !isOwnerUser(currentUser) ? 'Protected Owner Account' : 'Edit details'}
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                
                                <button
                                  type="button"
                                  disabled={isSelf || profileIsOwner}
                                  onClick={() => handleDeleteProfile(profile.id, profile.name, profile.email, profile.role)}
                                  className={`p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-slate-200 hover:border-rose-100 rounded-lg transition ${
                                    isSelf || profileIsOwner ? 'opacity-30 cursor-not-allowed' : 'cursor-pointer'
                                  }`}
                                  title={profileIsOwner ? 'Owner account is protected' : isSelf ? 'Cannot delete current IT session' : 'Revoke profile'}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* VIEW SUB TAB B: REVIEW ONBOARDING SIGN-UP REQUESTS */}
      {activeSubTab === 'pending' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
            {/* Styled header with filter controls */}
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-left">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">Signup Verification Requests</h4>
                <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mt-0.5">
                  Authorize registration appeals or monitor real-time email-mediated action logs
                </p>
              </div>
              
              <div className="flex flex-wrap items-center bg-slate-100 p-1 rounded-xl border border-slate-200 select-none text-[9px] font-bold uppercase tracking-wider">
                {[
                  { value: 'all', label: 'All', count: pendingRequests.length, activeColor: 'bg-white text-slate-800 shadow-sm border border-slate-200 font-extrabold' },
                  { value: 'pending', label: 'Pending', count: pendingRequests.filter(r => (r.status || 'pending') === 'pending').length, activeColor: 'bg-white text-amber-600 shadow-sm border border-slate-200 font-extrabold' },
                  { value: 'approved', label: 'Approved', count: pendingRequests.filter(r => r.status === 'approved').length, activeColor: 'bg-white text-emerald-600 shadow-sm border border-slate-200 font-extrabold' },
                  { value: 'declined', label: 'Declined', count: pendingRequests.filter(r => r.status === 'declined').length, activeColor: 'bg-white text-rose-600 shadow-sm border border-slate-200 font-extrabold' }
                ].map(tab => (
                  <button
                    key={tab.value}
                    type="button"
                    onClick={() => setStatusFilter(tab.value as any)}
                    className={`px-3 py-1.5 rounded-lg cursor-pointer transition flex items-center gap-1.5 ${
                      statusFilter === tab.value
                        ? tab.activeColor
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className={`px-1.5 py-0.2 rounded-md font-sans font-black ${
                      statusFilter === tab.value
                        ? 'bg-slate-105 text-slate-800'
                        : 'bg-slate-200/60 text-slate-600'
                    }`}>
                      {tab.count}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {pendingLoading ? (
              <div className="p-8 text-center text-slate-400 text-xs font-bold flex flex-col items-center justify-center gap-2">
                <WingiLoader fullScreen={false} size="xs" />
                Querying verification queue from Firestore...
              </div>
            ) : pendingRequests.length === 0 ? (
              <div className="p-12 text-center text-slate-400 text-xs font-medium bg-slate-50/50">
                <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-3" />
                All clear! No signup requests currently recorded.
              </div>
            ) : pendingRequests.filter(req => {
                const status = req.status || 'pending';
                if (statusFilter === 'all') return true;
                return status === statusFilter;
              }).length === 0 ? (
              <div className="p-12 text-center text-slate-400 text-xs font-medium bg-slate-50/50">
                No onboardings in database match the "{statusFilter.toUpperCase()}" filter category.
              </div>
            ) : (
              <>
                {/* Mobile Signup Verification Cards (<768px) */}
                <div className="md:hidden divide-y divide-slate-100">
                  {pendingRequests
                    .filter(req => {
                      const status = req.status || 'pending';
                      if (statusFilter === 'all') return true;
                      return status === statusFilter;
                    })
                    .map((req) => {
                      const isApproved = req.status === 'approved';
                      const isDeclined = req.status === 'declined';
                      return (
                        <div key={`mob-ver-${req.id}`} className="p-4 space-y-2.5 bg-white">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className={`w-8.5 h-8.5 rounded-xl flex items-center justify-center text-white font-black text-xs shrink-0 ${
                                isApproved ? 'bg-emerald-600' : isDeclined ? 'bg-rose-600' : 'bg-amber-600'
                              }`}>
                                {req.name.split(' ').map(n => n[0]).join('')}
                              </div>
                              <div className="min-w-0">
                                <span className="block text-xs font-bold text-slate-800 truncate">{req.name}</span>
                                <span className="text-[11px] font-bold font-mono text-slate-500 block truncate">{maskEmailForViewer(req.email, req.role, currentUser)}</span>
                              </div>
                            </div>
                            <span className="text-[9px] font-black uppercase tracking-wider px-2 py-1 rounded-md border bg-slate-50 text-slate-700 border-slate-200 whitespace-nowrap shrink-0">
                              {req.role}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono tabular-nums">
                            <div className="flex items-center gap-2">
                              <span className="px-1.5 py-0.5 bg-slate-100 border border-slate-200 font-black text-slate-700 rounded">PIN: {req.passcode}</span>
                              {isApproved && (
                                <span className="px-1.5 py-0.5 bg-emerald-50 border border-emerald-200 font-black text-emerald-700 rounded">OTP: {req.otp || '------'}</span>
                              )}
                            </div>
                            <span className="text-slate-400">{new Date(req.requestedAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</span>
                          </div>

                          <div className="flex items-center justify-end gap-2 pt-0.5">
                            {isApproved ? (
                              <button type="button" onClick={() => handleDeclineRequest(req.id!, req.name)} className="px-2.5 py-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 border border-slate-200 rounded-lg text-[9px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer whitespace-nowrap">
                                <ThumbsDown className="w-3.5 h-3.5" />
                                <span>Reject</span>
                              </button>
                            ) : isDeclined ? (
                              <div className="px-2.5 py-1.5 bg-rose-50 text-rose-700 border border-rose-100 rounded-lg flex items-center gap-1 text-[9px] font-black uppercase tracking-wider whitespace-nowrap">
                                <X className="w-3.5 h-3.5 text-rose-500" />
                                <span>Declined</span>
                              </div>
                            ) : (
                              <button type="button" onClick={() => handleDeclineRequest(req.id!, req.name)} className="px-2.5 py-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 border border-slate-200 rounded-lg text-[9px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer whitespace-nowrap">
                                <ThumbsDown className="w-3.5 h-3.5" />
                                <span>Reject</span>
                              </button>
                            )}
                            {isApproved ? (
                              <div className="px-2.5 py-1.5 bg-emerald-50 text-emerald-700 border border-emerald-100 rounded-lg flex items-center gap-1 text-[9px] font-black uppercase tracking-wider whitespace-nowrap">
                                <Check className="w-3.5 h-3.5 text-emerald-500" />
                                <span>Cleared</span>
                              </div>
                            ) : (
                              <button type="button" onClick={() => handleApproveRequest(req)} className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[9px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer whitespace-nowrap">
                                <ThumbsUp className="w-3.5 h-3.5" />
                                <span>{isDeclined ? 'Approve' : 'Approve User'}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>

                {/* Desktop Signup Verification Table */}
                <div className="hidden md:block overflow-x-auto text-left">
                  <table className="w-full border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-100 font-sans">
                        <th className="px-6 py-3.5 text-[9px] font-bold text-slate-400 uppercase tracking-widest">Requester Profiling</th>
                        <th className="px-6 py-3.5 text-[9px] font-bold text-slate-400 uppercase tracking-widest font-mono">Email Address</th>
                        <th className="px-6 py-3.5 text-[9px] font-bold text-slate-400 uppercase tracking-widest text-center">Requested Authorization Role</th>
                        <th className="px-6 py-3.5 text-[9px] font-bold text-slate-400 uppercase tracking-widest text-center font-mono">Clearance Credentials</th>
                        <th className="px-6 py-3.5 text-[9px] font-bold text-slate-400 uppercase tracking-widest text-center font-mono">Timestamp</th>
                        <th className="px-6 py-3.5 text-[9px] font-bold text-slate-400 uppercase tracking-widest text-right">Approval Decision</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-sans">
                      {pendingRequests
                        .filter(req => {
                          const status = req.status || 'pending';
                          if (statusFilter === 'all') return true;
                          return status === statusFilter;
                        })
                        .map((req) => {
                          const isApproved = req.status === 'approved';
                          const isDeclined = req.status === 'declined';
                          const isPending = !isApproved && !isDeclined;

                          return (
                            <tr key={req.id} className="hover:bg-slate-50/50 transition">
                              {/* Name Info & Visual Status Sub-badge */}
                              <td className="px-6 py-4.5">
                                <div className="flex items-center gap-3">
                                  <div className={`w-8.5 h-8.5 rounded-xl flex items-center justify-center text-white font-black text-xs shrink-0 select-none ${
                                    isApproved ? 'bg-emerald-600' : isDeclined ? 'bg-rose-600' : 'bg-amber-600'
                                  }`}>
                                    {req.name.split(' ').map(n => n[0]).join('')}
                                  </div>
                                  <div>
                                    <span className="block text-xs font-bold text-slate-800">{req.name}</span>
                                    {isApproved && (
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[7px] font-extrabold uppercase bg-emerald-50 text-emerald-700 border border-emerald-100 rounded-md mt-0.5">
                                        Approved & Active
                                      </span>
                                    )}
                                    {isDeclined && (
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[7px] font-extrabold uppercase bg-rose-50 text-rose-700 border border-rose-100 rounded-md mt-0.5">
                                        Declined/Rejected
                                      </span>
                                    )}
                                    {isPending && (
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[7px] font-extrabold uppercase bg-amber-50 text-amber-700 border border-amber-100 rounded-md mt-0.5">
                                        Awaiting Clearance
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </td>

                              {/* Email */}
                              <td className="px-6 py-4.5">
                                <span className="text-xs font-bold font-mono text-slate-400">{maskEmailForViewer(req.email, req.role, currentUser)}</span>
                              </td>

                              {/* Role Requested */}
                              <td className="px-6 py-4.5 text-center">
                                <span className={`text-[9px] font-black uppercase tracking-wider px-2 py-1 rounded-md inline-block border whitespace-nowrap ${
                                  req.role === 'owner' ? 'bg-indigo-50 text-indigo-700 border-indigo-100' :
                                  req.role === 'manager' ? 'bg-emerald-50 text-emerald-700 border-emerald-100' :
                                  req.role === 'sales' ? 'bg-cyan-50 text-cyan-700 border-cyan-100 font-bold' :
                                  req.role === 'accountant' ? 'bg-amber-50 text-amber-700 border-amber-100' :
                                  req.role === 'it' ? 'bg-purple-50 text-purple-700 border-purple-100' :
                                  'bg-sky-50 text-sky-700 border-sky-100'
                                }`}>
                                  {req.role}
                                </span>
                              </td>

                              {/* PIN & OTP code clearings */}
                              <td className="px-6 py-4.5 text-center">
                                <div className="flex flex-col items-center justify-center gap-1 tabular-nums">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[8px] font-extrabold uppercase tracking-widest text-slate-400 font-mono">PIN:</span>
                                    <span className="px-1.5 py-0.5 bg-slate-100 border border-slate-200 font-mono text-[10px] font-black text-slate-700 rounded">
                                      {req.passcode}
                                    </span>
                                  </div>
                                  {isApproved && (
                                    <div className="flex items-center gap-1.5 animate-fade-in">
                                      <span className="text-[8px] font-extrabold uppercase tracking-widest text-emerald-600 font-mono">OTP:</span>
                                      <span className="px-1.5 py-0.5 bg-emerald-50 border border-emerald-200 font-mono text-[10px] font-black text-emerald-700 rounded-md">
                                        {req.otp || '------'}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              </td>

                              {/* Timestamp */}
                              <td className="px-6 py-4.5 text-center font-mono text-[10px] text-slate-400 font-bold tabular-nums">
                                {new Date(req.requestedAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                              </td>

                              {/* Interactive Approve / Decline Decision Actions */}
                              <td className="px-6 py-4.5">
                                <div className="flex items-center justify-end gap-2.5">
                                  {/* Decline / Reject Trigger */}
                                  {isApproved ? (
                                    <button
                                      type="button"
                                      onClick={() => handleDeclineRequest(req.id!, req.name)}
                                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-slate-200 hover:border-rose-100 rounded-lg transition cursor-pointer flex items-center gap-1 text-[9px] font-black uppercase tracking-wider whitespace-nowrap"
                                      title="Revoke and Reject Clearance"
                                    >
                                      <ThumbsDown className="w-3.5 h-3.5" />
                                      <span className="hidden lg:inline pr-1">Reject</span>
                                    </button>
                                  ) : isDeclined ? (
                                    <div className="px-2.5 py-1.5 bg-rose-50 text-rose-700 border border-rose-100 rounded-lg flex items-center gap-1 text-[9px] font-black uppercase tracking-wider select-none whitespace-nowrap">
                                      <X className="w-3.5 h-3.5 text-rose-500" />
                                      <span>Declined</span>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => handleDeclineRequest(req.id!, req.name)}
                                      className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 border border-slate-200 hover:border-rose-100 rounded-lg transition cursor-pointer flex items-center gap-1 text-[9px] font-black uppercase tracking-wider whitespace-nowrap"
                                      title="Decline Account Review Appeal"
                                    >
                                      <ThumbsDown className="w-3.5 h-3.5" />
                                      <span className="hidden lg:inline pr-1">Reject</span>
                                    </button>
                                  )}

                                  {/* Approval Trigger */}
                                  {isApproved ? (
                                    <div className="px-2.5 py-1.5 bg-emerald-50 text-emerald-700 border border-emerald-100 rounded-lg flex items-center gap-1 text-[9px] font-black uppercase tracking-wider select-none animate-fade-in whitespace-nowrap">
                                      <Check className="w-3.5 h-3.5 text-emerald-500 font-extrabold" />
                                      <span>Cleared</span>
                                    </div>
                                  ) : isDeclined ? (
                                    <button
                                      type="button"
                                      onClick={() => handleApproveRequest(req)}
                                      className="p-1.5 px-3 bg-indigo-50 hover:bg-indigo-600 border border-indigo-200 hover:border-indigo-600 text-indigo-700 hover:text-white rounded-lg transition cursor-pointer flex items-center gap-1 text-[9px] font-black uppercase tracking-wider shadow-xs whitespace-nowrap"
                                      title="Authorize & Dispatch OTP Code"
                                    >
                                      <ThumbsUp className="w-3.5 h-3.5" />
                                      <span className="hidden lg:inline pr-1">Approve</span>
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => handleApproveRequest(req)}
                                      className="p-1.5 px-3 bg-indigo-600 hover:bg-indigo-700 border border-indigo-500 hover:border-indigo-600 text-white rounded-lg transition cursor-pointer flex items-center gap-1 text-[9px] font-black uppercase tracking-wider shadow-sm whitespace-nowrap"
                                      title="Authorize & Dispatch OTP Code"
                                    >
                                      <ThumbsUp className="w-3.5 h-3.5" />
                                      <span className="hidden lg:inline pr-1">Approve User</span>
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {activeSubTab === 'pending' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
            {/* Styled header with filter controls */}
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-left">
              <div>
                <h4 className="text-xs font-black uppercase tracking-widest text-slate-800 flex items-center gap-1.5 font-mono">
                  <Mail className="w-4 h-4 text-slate-500" />
                  Access OTP Requests
                </h4>
                <p className="text-[10px] text-slate-400 mt-0.5">Filter and review credentials requested by operators during institutional registration.</p>
              </div>

              {/* Filtering Controls */}
              <div className="flex bg-slate-200/60 p-0.5 rounded-lg border border-slate-300 select-none">
                {(['all', 'pending', 'approved', 'declined'] as const).map((filter) => (
                  <button
                    key={filter}
                    onClick={() => setStatusFilter(filter)}
                    className={`px-3 py-1.5 rounded-md text-[9px] font-bold uppercase tracking-wider transition cursor-pointer ${
                      statusFilter === filter
                        ? 'bg-white text-slate-800 shadow-xs font-black'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {filter}
                  </button>
                ))}
              </div>
            </div>

            {pendingLoading ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2">
                <WingiLoader fullScreen={false} size="sm" />
                <span className="text-xs font-bold text-slate-400 uppercase tracking-widest font-mono">Retrieving Signup Database...</span>
              </div>
            ) : pendingRequests.length === 0 ? (
              <div className="py-20 flex flex-col items-center justify-center gap-3 bg-slate-50/20">
                <div className="p-3 bg-slate-100 text-slate-400 rounded-full border border-slate-200">
                  <Mail className="w-6 h-6" />
                </div>
                <div className="space-y-1 text-center">
                  <span className="block text-xs font-bold text-slate-800 uppercase tracking-wider">Zero Entries Recorded</span>
                  <span className="block text-[11px] text-slate-400 max-w-xs px-4">There are no pending, approved, or declined operator registrations currently logged.</span>
                </div>
              </div>
            ) : (
              <>
                {/* Mobile Access OTP Cards (<768px) */}
                <div className="md:hidden divide-y divide-slate-100">
                  {pendingRequests
                    .filter(req => {
                      if (statusFilter === 'all') return true;
                      if (statusFilter === 'pending') return req.status === 'pending' || !req.status;
                      return req.status === statusFilter;
                    })
                    .map((req) => {
                      const isApproved = req.status === 'approved';
                      const isDeclined = req.status === 'declined';
                      return (
                        <div key={`mob-otp-${req.id}`} className="p-4 space-y-2.5 bg-white">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className={`w-8.5 h-8.5 rounded-xl flex items-center justify-center text-white font-black text-xs shrink-0 ${
                                isApproved ? 'bg-emerald-600' : isDeclined ? 'bg-rose-600' : 'bg-amber-600'
                              }`}>
                                {req.name.split(' ').map(n => n[0]).join('')}
                              </div>
                              <div className="min-w-0">
                                <span className="block text-xs font-bold text-slate-800 truncate">{req.name}</span>
                                <span className="text-[11px] font-bold font-mono text-slate-500 block truncate">{maskEmailForViewer(req.email, req.role, currentUser)}</span>
                              </div>
                            </div>
                            <span className="text-[9px] font-black uppercase tracking-wider px-2 py-1 rounded-md border bg-slate-50 text-slate-700 border-slate-200 whitespace-nowrap shrink-0">
                              {req.role}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono tabular-nums">
                            <div className="flex items-center gap-2">
                              <span className="px-1.5 py-0.5 bg-slate-100 border border-slate-200 font-black text-slate-700 rounded">PIN: {req.passcode}</span>
                              {isApproved && (
                                <span className="px-1.5 py-0.5 bg-emerald-50 border border-emerald-200 font-black text-emerald-700 rounded">OTP: {req.otp || '------'}</span>
                              )}
                            </div>
                            <span className="text-slate-400">{new Date(req.requestedAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</span>
                          </div>

                          <div className="flex items-center justify-end gap-2 pt-0.5">
                            {isApproved ? (
                              <button type="button" onClick={() => handleDeclineRequest(req.id!, req.name)} className="px-2.5 py-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 border border-slate-200 rounded-lg text-[9px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer whitespace-nowrap">
                                <ThumbsDown className="w-3.5 h-3.5" />
                                <span>Reject</span>
                              </button>
                            ) : isDeclined ? (
                              <div className="px-2.5 py-1.5 bg-rose-50 text-rose-700 border border-rose-100 rounded-lg flex items-center gap-1 text-[9px] font-black uppercase tracking-wider whitespace-nowrap">
                                <X className="w-3.5 h-3.5 text-rose-500" />
                                <span>Declined</span>
                              </div>
                            ) : (
                              <button type="button" onClick={() => handleDeclineRequest(req.id!, req.name)} className="px-2.5 py-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 border border-slate-200 rounded-lg text-[9px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer whitespace-nowrap">
                                <ThumbsDown className="w-3.5 h-3.5" />
                                <span>Reject</span>
                              </button>
                            )}
                            {isApproved ? (
                              <div className="px-2.5 py-1.5 bg-emerald-50 text-emerald-700 border border-emerald-100 rounded-lg flex items-center gap-1 text-[9px] font-black uppercase tracking-wider whitespace-nowrap">
                                <Check className="w-3.5 h-3.5 text-emerald-500" />
                                <span>Cleared</span>
                              </div>
                            ) : (
                              <button type="button" onClick={() => handleApproveRequest(req)} className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[9px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer whitespace-nowrap">
                                <ThumbsUp className="w-3.5 h-3.5" />
                                <span>{isDeclined ? 'Approve' : 'Approve User'}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>

                {/* Desktop Access OTP Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50/50 border-b border-slate-200/60">
                        <th className="px-6 py-4.5 text-[10px] font-black uppercase tracking-wider text-slate-400 font-mono">Requested Operator</th>
                        <th className="px-6 py-4.5 text-[10px] font-black uppercase tracking-wider text-slate-400 font-mono text-center">Assigned Role</th>
                        <th className="px-6 py-4.5 text-[10px] font-black uppercase tracking-wider text-slate-400 font-mono text-center">Security Clearance</th>
                        <th className="px-6 py-4.5 text-[10px] font-black uppercase tracking-wider text-slate-400 font-mono text-center">Requested Date</th>
                        <th className="px-6 py-4.5 text-[10px] font-black uppercase tracking-wider text-slate-400 font-mono text-right">Gate Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pendingRequests
                        .filter(req => {
                          if (statusFilter === 'all') return true;
                          if (statusFilter === 'pending') return req.status === 'pending' || !req.status;
                          return req.status === statusFilter;
                        })
                        .map((req) => {
                          const isApproved = req.status === 'approved';
                          const isDeclined = req.status === 'declined';
                          const isPending = !isApproved && !isDeclined;

                          return (
                            <tr key={req.id} className="hover:bg-slate-50/50 transition">
                              {/* Name Info & Visual Status Sub-badge */}
                              <td className="px-6 py-4.5">
                                <div className="flex items-center gap-3">
                                  <div className={`w-8.5 h-8.5 rounded-xl flex items-center justify-center text-white font-black text-xs shrink-0 select-none ${
                                    isApproved ? 'bg-emerald-600' : isDeclined ? 'bg-rose-600' : 'bg-amber-600'
                                  }`}>
                                    {req.name.split(' ').map(n => n[0]).join('')}
                                  </div>
                                  <div>
                                    <span className="block text-xs font-bold text-slate-800">{req.name}</span>
                                    <span className="text-xs font-bold font-mono text-slate-400">{maskEmailForViewer(req.email, req.role, currentUser)}</span>
                                  </div>
                                </div>
                              </td>

                              {/* Role Requested */}
                              <td className="px-6 py-4.5 text-center">
                                <span className={`text-[9px] font-black uppercase tracking-wider px-2 py-1 rounded-md inline-block border whitespace-nowrap ${
                                  req.role === 'owner' ? 'bg-indigo-50 text-indigo-700 border-indigo-100' :
                                  req.role === 'manager' ? 'bg-emerald-50 text-emerald-700 border-emerald-100' :
                                  req.role === 'sales' ? 'bg-cyan-50 text-cyan-700 border-cyan-100 font-bold' :
                                  req.role === 'accountant' ? 'bg-amber-50 text-amber-700 border-amber-100' :
                                  req.role === 'it' ? 'bg-purple-50 text-purple-700 border-purple-100' :
                                  'bg-sky-50 text-sky-700 border-sky-100'
                                }`}>
                                  {req.role}
                                </span>
                              </td>

                              {/* PIN & OTP code clearings */}
                              <td className="px-6 py-4.5 text-center">
                                <div className="flex flex-col items-center justify-center gap-1 tabular-nums">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[8px] font-extrabold uppercase tracking-widest text-slate-400 font-mono">PIN:</span>
                                    <span className="px-1.5 py-0.5 bg-slate-100 border border-slate-200 font-mono text-[10px] font-black text-slate-700 rounded">
                                      {req.passcode}
                                    </span>
                                  </div>
                                  {isApproved && (
                                    <div className="flex items-center gap-1.5 animate-fade-in">
                                      <span className="text-[8px] font-extrabold uppercase tracking-widest text-emerald-600 font-mono">OTP:</span>
                                      <span className="px-1.5 py-0.5 bg-emerald-50 border border-emerald-200 font-mono text-[10px] font-black text-emerald-700 rounded-md">
                                        {req.otp || '------'}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              </td>

                              {/* Timestamp */}
                              <td className="px-6 py-4.5 text-center font-mono text-[10px] text-slate-400 font-bold tabular-nums">
                                {new Date(req.requestedAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                              </td>

                              {/* Interactive Approve / Decline Decision Actions */}
                              <td className="px-6 py-4.5">
                                <div className="flex items-center justify-end gap-2.5">
                                  {/* Decline / Reject Trigger */}
                                  {isApproved ? (
                                    <button
                                      type="button"
                                      onClick={() => handleDeclineRequest(req.id!, req.name)}
                                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-slate-200 hover:border-rose-100 rounded-lg transition cursor-pointer flex items-center gap-1 text-[9px] font-black uppercase tracking-wider whitespace-nowrap"
                                      title="Revoke and Reject Clearance"
                                    >
                                      <ThumbsDown className="w-3.5 h-3.5" />
                                      <span className="hidden lg:inline pr-1">Reject</span>
                                    </button>
                                  ) : isDeclined ? (
                                    <div className="px-2.5 py-1.5 bg-rose-50 text-rose-700 border border-rose-100 rounded-lg flex items-center gap-1 text-[9px] font-black uppercase tracking-wider select-none whitespace-nowrap">
                                      <X className="w-3.5 h-3.5 text-rose-500" />
                                      <span>Declined</span>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => handleDeclineRequest(req.id!, req.name)}
                                      className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 border border-slate-200 hover:border-rose-100 rounded-lg transition cursor-pointer flex items-center gap-1 text-[9px] font-black uppercase tracking-wider whitespace-nowrap"
                                      title="Decline Account Review Appeal"
                                    >
                                      <ThumbsDown className="w-3.5 h-3.5" />
                                      <span className="hidden lg:inline pr-1">Reject</span>
                                    </button>
                                  )}

                                  {/* Approval Trigger */}
                                  {isApproved ? (
                                    <div className="px-2.5 py-1.5 bg-emerald-50 text-emerald-700 border border-emerald-100 rounded-lg flex items-center gap-1 text-[9px] font-black uppercase tracking-wider select-none animate-fade-in whitespace-nowrap">
                                      <Check className="w-3.5 h-3.5 text-emerald-500 font-extrabold" />
                                      <span>Cleared</span>
                                    </div>
                                  ) : isDeclined ? (
                                    <button
                                      type="button"
                                      onClick={() => handleApproveRequest(req)}
                                      className="p-1.5 px-3 bg-indigo-50 hover:bg-indigo-600 border border-indigo-200 hover:border-indigo-600 text-indigo-700 hover:text-white rounded-lg transition cursor-pointer flex items-center gap-1 text-[9px] font-black uppercase tracking-wider shadow-xs whitespace-nowrap"
                                      title="Authorize & Dispatch OTP Code"
                                    >
                                      <ThumbsUp className="w-3.5 h-3.5" />
                                      <span className="hidden lg:inline pr-1">Approve</span>
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => handleApproveRequest(req)}
                                      className="p-1.5 px-3 bg-indigo-600 hover:bg-indigo-700 border border-indigo-500 hover:border-indigo-600 text-white rounded-lg transition cursor-pointer flex items-center gap-1 text-[9px] font-black uppercase tracking-wider shadow-sm whitespace-nowrap"
                                      title="Authorize & Dispatch OTP Code"
                                    >
                                      <ThumbsUp className="w-3.5 h-3.5" />
                                      <span className="hidden lg:inline pr-1">Approve User</span>
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Push Broadcast forms state was kept above via normal state; note: verify broadcast states below are intact */}
      {/* VIEW SUB TAB C: REAL-TIME ONLINE PRESENCE & LIVE ACTIVITY MONITOR */}
      {activeSubTab === 'presence' && (
        <div className="space-y-6 animate-fade-in">
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-5">
            <div className="flex flex-wrap justify-between items-start gap-3">
              <div className="text-left">
                <h4 className="text-xs font-black uppercase tracking-widest text-slate-800 flex items-center gap-1.5 font-mono">
                  <Activity className="w-4 h-4 text-emerald-500" />
                  Live Presence, Opened Modules & Action Telemetry
                </h4>
                <p className="text-[11px] text-slate-500 mt-1">
                  Monitor every active staff & client session: what screens they opened inside the app, every recorded action with exact timestamps, and how long they have been online.
                </p>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-600">
                <span className="font-bold text-emerald-700">
                  {presenceList.filter((p) => p.status !== 'offline' && (presenceNowMs - new Date(p.lastActive).getTime()) / 1000 <= 180).length} Active Now
                </span>
                <span className="text-slate-400"> · </span>
                <span>{presenceList.length} Tracked Sessions</span>
              </div>
            </div>

            {presenceLoading ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2">
                <WingiLoader fullScreen={false} size="sm" />
                <span className="text-xs font-bold text-slate-400 uppercase tracking-widest font-mono">Synchronizing connection states...</span>
              </div>
            ) : presenceList.length === 0 ? (
              <div className="py-20 flex flex-col items-center justify-center gap-3 bg-slate-50/20 rounded-xl">
                <Wifi className="w-8 h-8 text-slate-300" />
                <span className="text-xs font-black text-slate-700 uppercase tracking-wider">No Heartbeats Detected</span>
                <span className="text-[11px] text-slate-400 max-w-xs text-center">Currently there are no active connections. Sessions appear here as users open modules or perform actions.</span>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {presenceList.map((presence) => {
                  const lastActiveTime = new Date(presence.lastActive).getTime();
                  const timeDiffSeconds = Math.max(0, (presenceNowMs - lastActiveTime) / 1000);

                  let liveStatus: 'online' | 'idle' | 'offline' = 'offline';
                  if (presence.status !== 'offline') {
                    if (timeDiffSeconds <= 45) liveStatus = 'online';
                    else if (timeDiffSeconds <= 180) liveStatus = 'idle';
                  }

                  const sessionStartIso = presence.sessionStartedAt || presence.loginAt || presence.lastActive;
                  const sessionStartMs = new Date(sessionStartIso).getTime();
                  const endPointMs = liveStatus === 'offline' ? lastActiveTime : presenceNowMs;
                  const onlineDurationSecs = Math.max(0, Math.floor((endPointMs - sessionStartMs) / 1000));

                  const formatDurationHMS = (totalSecs: number) => {
                    const hrs = Math.floor(totalSecs / 3600);
                    const mins = Math.floor((totalSecs % 3600) / 60);
                    const secs = totalSecs % 60;
                    if (hrs > 0) return `${hrs}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
                    return `${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
                  };

                  const userActivityLogs = itActivityFeed.filter(
                    (log) =>
                      log.clientId === presence.id ||
                      (presence.name && log.clientName === presence.name)
                  );

                  const openedScreens: { screenLabel: string; openedAt: string }[] = Array.isArray(presence.openedScreens) && presence.openedScreens.length > 0
                    ? presence.openedScreens
                    : userActivityLogs
                        .filter((l) => l.action === 'screen_open')
                        .slice(0, 6)
                        .map((l) => ({
                          screenLabel: l.actionTitle?.replace(/^Opened:\s*/i, '') || l.action,
                          openedAt: l.timestamp,
                        }));

                  const recentActions: { action: string; details: string; timestamp: string }[] = (() => {
                    const fromPresence = Array.isArray(presence.recentActions) ? presence.recentActions : [];
                    const fromLogs = userActivityLogs
                      .filter((l) => l.action !== 'screen_open')
                      .slice(0, 12)
                      .map((l) => ({
                        action: l.actionTitle || l.action,
                        details: l.actionDetails || '',
                        timestamp: l.timestamp,
                      }));
                    const seen = new Set<string>();
                    const merged = [...fromPresence, ...fromLogs].filter((item) => {
                      const key = `${item.action}_${item.timestamp?.slice(0, 19)}`;
                      if (seen.has(key)) return false;
                      seen.add(key);
                      return true;
                    });
                    merged.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
                    return merged.slice(0, 12);
                  })();

                  const timeElapsedText = (() => {
                    if (timeDiffSeconds < 10) return 'Just now';
                    if (timeDiffSeconds < 60) return `${Math.floor(timeDiffSeconds)}s ago`;
                    const mins = Math.floor(timeDiffSeconds / 60);
                    if (mins < 60) return `${mins}m ago`;
                    const hours = Math.floor(mins / 60);
                    if (hours < 24) return `${hours}h ago`;
                    return new Date(presence.lastActive).toLocaleDateString();
                  })();

                  return (
                    <div
                      key={presence.id}
                      className={`p-5 rounded-2xl border text-left flex flex-col justify-between transition-all bg-white ${
                        liveStatus === 'online'
                          ? 'border-emerald-200'
                          : liveStatus === 'idle'
                            ? 'border-amber-200'
                            : 'border-slate-200 bg-slate-50/40 opacity-85'
                      }`}
                    >
                      <div className="space-y-3.5">
                        {/* Top User Row */}
                        <div className="flex justify-between items-start gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div
                              className={`w-9 h-9 rounded-lg flex items-center justify-center font-bold text-xs text-white shrink-0 ${
                                presence.role === 'admin' || presence.role === 'owner'
                                  ? 'bg-indigo-600'
                                  : presence.role === 'manager'
                                    ? 'bg-teal-600'
                                    : presence.role === 'client'
                                      ? 'bg-emerald-600'
                                      : 'bg-slate-700'
                              }`}
                            >
                              {presence.name ? presence.name.split(' ').map((n: any) => n[0]).join('').slice(0, 2) : 'OP'}
                            </div>
                            <div className="min-w-0">
                              <h5 className="text-xs font-bold text-slate-900 truncate">{presence.name || 'User'}</h5>
                              <div className="text-[11px] text-slate-500 font-medium capitalize">
                                {presence.role === 'admin' ? 'Owner / Admin' : presence.role}
                              </div>
                            </div>
                          </div>

                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-md border shrink-0 font-mono uppercase ${
                              liveStatus === 'online'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : liveStatus === 'idle'
                                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                                  : 'bg-slate-100 text-slate-500 border-slate-200'
                            }`}
                          >
                            {liveStatus}
                          </span>
                        </div>

                        {/* Session Online Duration & Opened Screen */}
                        <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                          <div>
                            <span className="text-[10px] font-semibold text-slate-500 block">Online Duration</span>
                            <span className="font-mono tabular-nums font-bold text-slate-900">
                              {formatDurationHMS(onlineDurationSecs)}
                            </span>
                            <span className="text-[10px] text-slate-500 font-mono block">
                              Since {new Date(sessionStartIso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] font-semibold text-slate-500 block">Currently Opened</span>
                            <span className="font-semibold text-indigo-700 block truncate" title={presence.currentTab || presence.currentActivity}>
                              {liveStatus === 'offline' ? 'Disconnected' : presence.currentTab || presence.currentActivity || 'Dashboard'}
                            </span>
                            <span className="text-[10px] text-slate-500 font-mono block">Seen {timeElapsedText}</span>
                          </div>
                        </div>

                        {/* Recently Opened Screens */}
                        <div className="space-y-1">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                            Opened Inside App ({openedScreens.length})
                          </span>
                          {openedScreens.length === 0 ? (
                            <p className="text-[11px] text-slate-400">
                              {presence.currentActivity || 'No screen navigation logged yet'}
                            </p>
                          ) : (
                            <div className="space-y-1 max-h-24 overflow-y-auto pr-1">
                              {openedScreens.slice(0, 4).map((sc, idx) => (
                                <div key={idx} className="flex items-center justify-between gap-2 text-[11px]">
                                  <span className="text-slate-700 font-medium truncate">{sc.screenLabel}</span>
                                  <span className="font-mono tabular-nums text-[10px] text-slate-500 shrink-0">
                                    {new Date(sc.openedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Actions Done & Exact Timestamps */}
                        <div className="space-y-1 pt-2 border-t border-slate-100">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                            Actions Done ({recentActions.length})
                          </span>
                          {recentActions.length === 0 ? (
                            <p className="text-[11px] text-slate-400">No actions recorded yet in this session</p>
                          ) : (
                            <div className="space-y-1 max-h-28 overflow-y-auto pr-1">
                              {recentActions.slice(0, 4).map((act, idx) => (
                                <div key={idx} className="text-[11px] flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <span className="font-semibold text-slate-800 block truncate">{act.action}</span>
                                    {act.details && (
                                      <span className="text-[10px] text-slate-500 block truncate">{act.details}</span>
                                    )}
                                  </div>
                                  <span className="font-mono tabular-nums text-[10px] text-slate-500 shrink-0">
                                    {new Date(act.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="pt-3 border-t border-slate-100 mt-4 flex items-center justify-between">
                        <span className="text-[10px] font-mono text-slate-400">
                          Last active: {new Date(presence.lastActive).toLocaleTimeString()}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedPresenceUser({
                              presence,
                              liveStatus,
                              onlineDurationText: formatDurationHMS(onlineDurationSecs),
                              sessionStartIso,
                              openedScreens,
                              recentActions,
                              userActivityLogs,
                            })
                          }
                          className="px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-[11px] font-semibold cursor-pointer flex items-center gap-1 whitespace-nowrap"
                        >
                          <Eye className="w-3 h-3" />
                          <span>Full Timeline</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Full Live Presence User Activity Modal */}
          {selectedPresenceUser && (
            <div
              className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
              onClick={() => setSelectedPresenceUser(null)}
            >
              <div
                className="bg-white rounded-2xl border border-slate-200 max-w-3xl w-full max-h-[85vh] overflow-hidden flex flex-col"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      {selectedPresenceUser.presence.name} · Session & Activity Timeline
                    </h4>
                    <div className="text-xs font-mono tabular-nums text-slate-500 mt-0.5">
                      Online Duration: {selectedPresenceUser.onlineDurationText} · Started{' '}
                      {new Date(selectedPresenceUser.sessionStartIso).toLocaleString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedPresenceUser(null)}
                    className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-5 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
                  <div className="space-y-2.5">
                    <h5 className="font-bold text-slate-800 uppercase tracking-wider text-[11px] border-b border-slate-200 pb-1.5">
                      Screens Opened Inside App ({selectedPresenceUser.openedScreens.length})
                    </h5>
                    {selectedPresenceUser.openedScreens.length === 0 ? (
                      <p className="text-slate-400">No screen opens recorded.</p>
                    ) : (
                      <div className="space-y-2">
                        {selectedPresenceUser.openedScreens.map((s: any, idx: number) => (
                          <div key={idx} className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-800">{s.screenLabel}</span>
                            <span className="font-mono tabular-nums text-[11px] text-slate-500 shrink-0">
                              {new Date(s.openedAt).toLocaleTimeString()}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    <h5 className="font-bold text-slate-800 uppercase tracking-wider text-[11px] border-b border-slate-200 pb-1.5">
                      Actions Performed & Exact Times ({selectedPresenceUser.recentActions.length})
                    </h5>
                    {selectedPresenceUser.recentActions.length === 0 ? (
                      <p className="text-slate-400">No actions logged yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {selectedPresenceUser.recentActions.map((a: any, idx: number) => (
                          <div key={idx} className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg space-y-0.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-slate-900">{a.action}</span>
                              <span className="font-mono tabular-nums text-[11px] text-slate-500 shrink-0">
                                {new Date(a.timestamp).toLocaleTimeString()}
                              </span>
                            </div>
                            {a.details && <p className="text-[11px] text-slate-600">{a.details}</p>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* VIEW SUB TAB D: BACKGROUND PUSH BROADCASTER CONSOLE */}
      {activeSubTab === 'broadcast' && (
        <div className="space-y-6 animate-fade-in">
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6 text-left">
            <div>
              <h4 className="text-xs font-black uppercase tracking-widest text-slate-800 flex items-center gap-1.5 font-mono">
                <Radio className="w-4 h-4 text-rose-500" />
                Centralized Web-Push Notification Broadcaster
              </h4>
              <p className="text-[10px] text-slate-400 mt-1">
                Trigger high-priority real-time push notifications that are delivered directly to clients' system trays and lockscreeens, even if their web browsers or tabs are completely closed.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Template quick fill side-panel */}
              <div className="lg:col-span-4 bg-slate-50 border border-slate-200 p-5 rounded-2xl space-y-4 h-full flex flex-col justify-between">
                <div className="space-y-3">
                  <h5 className="text-[10px] font-black uppercase tracking-widest text-indigo-700 font-mono flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                    Interactive templates
                  </h5>
                  <p className="text-[10px] text-slate-500 leading-relaxed">
                    Click on a template below to pre-populate the push broadcast composer with industry standard dispatch notifications.
                  </p>

                  <div className="space-y-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => handleApplyNotificationTemplate(
                        'Compliance Inspection Scheduled',
                        'A dynamic grease trap hygiene audit has been scheduled for your establishment tomorrow. Ensure access to the pit area.'
                      )}
                      className="w-full text-left p-3 bg-white hover:bg-indigo-50/50 border border-slate-200 hover:border-indigo-200 rounded-xl transition cursor-pointer text-xs"
                    >
                      <span className="block font-bold text-slate-800 text-[11px] mb-0.5">🗓️ Inspection Scheduled</span>
                      <span className="block text-[10px] text-slate-400 line-clamp-2">Alert client of upcoming compliance inspection and specialised technical team cleaning.</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleApplyNotificationTemplate(
                        'Logistics Team Dispatched',
                        'Your Al Ain grease waste service specialised technical team is on its way. Tracker active. Driver: +971 50 234 5678.'
                      )}
                      className="w-full text-left p-3 bg-white hover:bg-indigo-50/50 border border-slate-200 hover:border-indigo-200 rounded-xl transition cursor-pointer text-xs"
                    >
                      <span className="block font-bold text-slate-800 text-[11px] mb-0.5">🚚 Specialised Team En-Route</span>
                      <span className="block text-[10px] text-slate-400 line-clamp-2">Notify clients that a specialised technical team is currently traveling to site.</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleApplyNotificationTemplate(
                        'Outstanding Invoice Overdue',
                        'Your waste disposal utility invoice remains pending clearance. Please pay via client portal to avoid gate lock.'
                      )}
                      className="w-full text-left p-3 bg-white hover:bg-indigo-50/50 border border-slate-200 hover:border-indigo-200 rounded-xl transition cursor-pointer text-xs"
                    >
                      <span className="block font-bold text-slate-800 text-[11px] mb-0.5">💸 Payment Overdue Alert</span>
                      <span className="block text-[10px] text-slate-400 line-clamp-2">Request immediate settlement of unsettled commercial service balances.</span>
                    </button>
                  </div>
                </div>

                <div className="text-[9px] text-slate-400 font-mono leading-relaxed pt-4 border-t border-slate-200 flex items-start gap-1">
                  💡
                  <span>Devices will only receive notifications if they have authorized browser push permissions on their Client Portal dashboard.</span>
                </div>
              </div>

              {/* Compose and dispatch form */}
              <form onSubmit={handleSendPushBroadcast} className="lg:col-span-8 bg-slate-50/40 border border-slate-200 p-6 rounded-2xl space-y-5">
                <h5 className="text-[10px] font-black uppercase tracking-widest text-slate-400 font-mono flex items-center gap-1.5">
                  <Bell className="w-3.5 h-3.5 text-slate-400" />
                  Broadcast Composer
                </h5>

                {/* Target Audience selection dropdown */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                    Target Establishment / Recipient
                  </label>
                  <SearchableClientSelect
                    clients={clients}
                    value={broadcastClientId}
                    onChange={(cid) => setBroadcastClientId(cid)}
                    placeholder="Search or type target client for broadcast..."
                    customOptions={[{ id: '', name: '📢 Broadcast to All clients (Universal)' }]}
                  />
                </div>

                {/* Notification Title */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                    Notification Alert Title
                  </label>
                  <input
                    type="text"
                    required
                    value={broadcastTitle}
                    onChange={(e) => setBroadcastTitle(e.target.value)}
                    placeholder="e.g. Compliance Update"
                    className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-xs font-semibold focus:border-indigo-500 focus:outline-none transition text-slate-800"
                  />
                </div>

                {/* Notification Body */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                    Push message description text
                  </label>
                  <textarea
                    required
                    rows={3}
                    value={broadcastBody}
                    onChange={(e) => setBroadcastBody(e.target.value)}
                    placeholder="Provide a clear, brief instruction or status update of up to 150 characters..."
                    className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl text-xs font-semibold focus:border-indigo-500 focus:outline-none transition text-slate-800"
                  />
                </div>

                {/* Feedbacks */}
                {broadcastError && (
                  <div className="bg-rose-50 border border-rose-100 p-3.5 rounded-xl text-[11px] text-rose-600 font-medium leading-relaxed flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
                    <span>Error: {broadcastError}</span>
                  </div>
                )}

                {broadcastSuccess && (
                  <div className="bg-emerald-50 border border-emerald-200 p-3.5 rounded-xl text-[11px] text-emerald-600 font-medium leading-relaxed flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-500" />
                    <span>{broadcastSuccess}</span>
                  </div>
                )}

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={broadcastSending}
                    className="w-full py-3.5 bg-rose-600 hover:bg-rose-500 border border-rose-500 text-white font-extrabold text-xs uppercase tracking-widest rounded-xl transition cursor-pointer disabled:opacity-50 select-none text-center shadow-md hover:shadow-rose-600/15 flex items-center justify-center gap-1.5"
                  >
                    {broadcastSending ? (
                      <>
                        <WingiInlineLoader className="w-5 h-5" />
                        <span>Broadcasting to lockscreens...</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-3.5 h-3.5" />
                        <span>Transmit Live Push Alert</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>

            {/* Diagnostic VAPID Handshake & Background Notification Testing Deck */}
            <div className="mt-8 border-t border-slate-200 dark:border-slate-800 pt-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="p-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/80 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800">
                      <Terminal className="w-4 h-4" />
                    </span>
                    <h5 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-200 font-mono">
                      VAPID Handshake & Service Worker Push Diagnostics
                    </h5>
                  </div>
                  <p className="text-[11px] text-slate-500 max-w-2xl">
                    Perform a real-time cryptographic VAPID handshake with the browser's <code className="font-mono text-indigo-600 dark:text-indigo-400 font-bold">PushManager</code>, inspect the active Service Worker registration, and transmit immediate and lock-screen background tests.
                  </p>
                </div>

                {/* Primary Action Buttons */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleTriggerVapidDiagnostic}
                    disabled={diagnosticRunning}
                    className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-extrabold rounded-xl transition cursor-pointer flex items-center gap-2 shadow-md shadow-indigo-600/15"
                  >
                    {diagnosticRunning ? (
                      <>
                        <WingiInlineLoader className="w-5 h-5" />
                        <span>Running Handshake...</span>
                      </>
                    ) : (
                      <>
                        <Cpu className="w-3.5 h-3.5" />
                        <span>Run VAPID Handshake Diagnostic</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSendTestPush(0)}
                    disabled={testPushSending}
                    className="px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-extrabold rounded-xl transition cursor-pointer flex items-center gap-1.5 shadow-sm"
                    title="Send immediate native notification to all registered devices"
                  >
                    {testPushSending ? (
                      <WingiInlineLoader className="w-5 h-5" />
                    ) : (
                      <Bell className="w-3.5 h-3.5" />
                    )}
                    <span>Send Test Notification</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSendTestPush(5)}
                    disabled={testPushSending}
                    className="px-3 py-2.5 bg-slate-900 hover:bg-slate-800 text-amber-400 border border-slate-700 disabled:opacity-50 text-xs font-extrabold rounded-xl transition cursor-pointer flex items-center gap-1.5 shadow-sm"
                    title="Triggers in 5 seconds allowing you to lock device screen or close app to test background push"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>Test Background (5s delay)</span>
                  </button>
                </div>
              </div>

              {/* Status Banner */}
              {testPushMessage && (
                <div className={`p-3.5 rounded-xl text-xs font-medium flex items-center gap-2.5 animate-fade-in ${
                  testPushMessage.type === 'success'
                    ? 'bg-emerald-50 border border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300'
                    : 'bg-rose-50 border border-rose-200 text-rose-800 dark:bg-rose-950/40 dark:border-rose-800 dark:text-rose-300'
                }`}>
                  {testPushMessage.type === 'success' ? (
                    <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  )}
                  <span>{testPushMessage.text}</span>
                </div>
              )}

              {/* Diagnostic Visual Results Deck */}
              {diagnosticResult && (
                <div className="bg-slate-950 text-slate-100 rounded-2xl p-5 border border-slate-800 space-y-4 font-mono text-xs animate-fade-in shadow-xl">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3">
                    <div className="flex items-center gap-2">
                      <span className={`w-2.5 h-2.5 rounded-full ${diagnosticResult.success ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                      <span className="font-black tracking-wider uppercase text-[11px] text-slate-300">
                        Handshake Status: {diagnosticResult.success ? 'READY & REGISTERED (200 OK)' : 'DIAGNOSTIC WARNING / FAILED'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (diagnosticResult.subscriptionJSON) {
                            navigator.clipboard.writeText(JSON.stringify(diagnosticResult.subscriptionJSON, null, 2));
                            setCopiedObject(true);
                            setTimeout(() => setCopiedObject(false), 2000);
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-300 flex items-center gap-1.5 transition cursor-pointer border border-slate-700"
                      >
                        <Copy className="w-3 h-3" />
                        <span>{copiedObject ? 'Copied to Clipboard!' : 'Copy Subscription JSON'}</span>
                      </button>
                      <span className="text-[10px] text-slate-500">{new Date(diagnosticResult.timestamp).toLocaleTimeString()}</span>
                    </div>
                  </div>

                  {/* Metadata Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-[11px]">
                    <div className="bg-slate-900/90 p-3 rounded-xl border border-slate-800/80">
                      <span className="text-[10px] uppercase text-slate-500 block">Service Worker Scope</span>
                      <span className="text-emerald-400 font-bold truncate block" title={diagnosticResult.swScope || 'None'}>
                        {diagnosticResult.swScope || 'Not Registered'}
                      </span>
                    </div>

                    <div className="bg-slate-900/90 p-3 rounded-xl border border-slate-800/80">
                      <span className="text-[10px] uppercase text-slate-500 block">Worker Active State</span>
                      <span className="text-indigo-400 font-bold uppercase block">
                        {diagnosticResult.swState || 'N/A'}
                      </span>
                    </div>

                    <div className="bg-slate-900/90 p-3 rounded-xl border border-slate-800/80">
                      <span className="text-[10px] uppercase text-slate-500 block">Notification Permission</span>
                      <span className={`font-bold uppercase block ${diagnosticResult.permission === 'granted' ? 'text-emerald-400' : 'text-amber-400'}`}>
                        {diagnosticResult.permission || 'default'}
                      </span>
                    </div>

                    <div className="bg-slate-900/90 p-3 rounded-xl border border-slate-800/80">
                      <span className="text-[10px] uppercase text-slate-500 block">W3C Push Endpoint</span>
                      <span className="text-slate-300 truncate block" title={diagnosticResult.endpoint || 'N/A'}>
                        {diagnosticResult.endpoint ? `${diagnosticResult.endpoint.slice(0, 30)}...` : 'Not connected'}
                      </span>
                    </div>
                  </div>

                  {/* Cryptographic Key Tokens */}
                  {diagnosticResult.success && (
                    <div className="bg-slate-900/80 p-3.5 rounded-xl border border-slate-800/80 space-y-2 text-[11px]">
                      <div className="text-[10px] uppercase tracking-wider text-indigo-400 font-bold">
                        VAPID & Elliptic Curve Crypto Keys (ECDH P-256)
                      </div>
                      <div className="space-y-1 text-slate-400">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                          <span className="text-slate-500">VAPID Public Key:</span>
                          <span className="font-mono text-slate-200 text-[10px] truncate max-w-md">{diagnosticResult.vapidPublicKey || 'N/A'}</span>
                        </div>
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                          <span className="text-slate-500">Subscription Auth Token:</span>
                          <span className="font-mono text-emerald-400 text-[10px] truncate max-w-md">{diagnosticResult.authKey || 'N/A'}</span>
                        </div>
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                          <span className="text-slate-500">Subscription P256DH Key:</span>
                          <span className="font-mono text-indigo-300 text-[10px] truncate max-w-md">{diagnosticResult.p256dhKey || 'N/A'}</span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Execution Log Stream */}
                  <div className="space-y-1.5">
                    <span className="text-[10px] uppercase tracking-wider text-slate-500 block">Handshake Diagnostic Execution Log</span>
                    <div className="bg-slate-900 p-3 rounded-xl border border-slate-800/80 max-h-44 overflow-y-auto space-y-1 font-mono text-[10px]">
                      {diagnosticResult.logs.map((logLine, idx) => (
                        <div key={idx} className={`${logLine.includes('failed') || logLine.includes('Error') ? 'text-rose-400 font-bold' : logLine.includes('COMPLETE') || logLine.includes('Success') ? 'text-emerald-400 font-bold' : 'text-slate-400'}`}>
                          {logLine}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Error if failed */}
                  {diagnosticResult.error && (
                    <div className="p-3 bg-rose-950/60 border border-rose-800/80 text-rose-300 rounded-xl text-xs flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                      <span>{diagnosticResult.error}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Dynamic Non-Blocking Security Portal Modal */}
      {dialog?.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-xs transition-opacity duration-300 animate-fade-in text-left">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 overflow-hidden transform scale-100 transition-all duration-300 animate-scale-in">
            <div className="flex items-start gap-4">
              <div className={`p-3 rounded-xl shrink-0 ${
                dialog.type === 'confirm' 
                  ? dialog.confirmColor === 'rose' ? 'bg-rose-50 text-rose-600 border border-rose-100' : 'bg-indigo-50 text-indigo-600 border border-indigo-100'
                  : 'bg-emerald-50 text-emerald-600 border border-emerald-100'
              }`}>
                {dialog.type === 'confirm' ? (
                  <Shield className="w-6 h-6" />
                ) : (
                  <Check className="w-6 h-6" />
                )}
              </div>
              <div className="space-y-2 flex-1">
                <h4 className="text-sm font-black uppercase tracking-wider text-slate-800">{dialog.title}</h4>
                <p className="text-xs text-slate-500 font-semibold leading-relaxed whitespace-pre-line">{dialog.message}</p>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
              {dialog.type === 'confirm' ? (
                <>
                  <button
                    type="button"
                    onClick={() => setDialog(null)}
                    className="px-4.5 py-2.5 bg-white hover:bg-slate-50 text-slate-600 hover:text-slate-800 border border-slate-200 hover:border-slate-300 rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer select-none"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (dialog.onConfirm) dialog.onConfirm();
                      setDialog(null);
                    }}
                    className={`px-5 py-2.5 text-white border rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer shadow-sm select-none ${
                      dialog.confirmColor === 'rose'
                        ? 'bg-rose-600 hover:bg-rose-700 border-rose-500 hover:border-rose-600'
                        : dialog.confirmColor === 'emerald'
                        ? 'bg-emerald-600 hover:bg-emerald-700 border-emerald-500'
                        : 'bg-indigo-600 hover:bg-indigo-700 border-indigo-500 hover:border-indigo-600'
                    }`}
                  >
                    Proceed Action
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setDialog(null)}
                  className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 border border-indigo-500 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer shadow-sm select-none"
                >
                  Close & Acknowledge
                </button>
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

// Inline fallback component representing CheckCircle2 if not directly exported
const CheckCircle2 = ({ className = "w-5 h-5 mx-auto" }) => {
  return (
    <div className={`${className} bg-emerald-100 text-emerald-700 flex items-center justify-center rounded-full p-1`}>
      <Check className="w-full h-full font-black" />
    </div>
  );
};
