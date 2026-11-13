import React, { useState, useEffect, useMemo } from 'react';
import { 
  Shield, 
  Key, 
  Clock, 
  Check, 
  Trash2, 
  AlertCircle, 
  Sparkles, 
  User, 
  ChevronRight, 
  Calendar, 
  CheckCircle2, 
  X, 
  RotateCw, 
  Search, 
  Plus, 
  Crown, 
  ShoppingCart, 
  CreditCard, 
  Split, 
  ClipboardList, 
  Route, 
  Navigation, 
  Camera, 
  History, 
  Layers, 
  TrendingUp, 
  MessageSquare, 
  Palette, 
  Filter,
  RefreshCw,
  ExternalLink,
  ShieldCheck,
  UserCheck,
  Lock,
  Unlock,
  Sliders,
  CheckSquare,
  Square,
  Save,
  HelpCircle,
  ShieldAlert,
  FileSpreadsheet
} from 'lucide-react';
import { requestPasswordDeletion } from '../utils/passwordConfirmService';
import { 
  db, 
  handleFirestoreError, 
  OperationType, 
  collection, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  doc, 
  setDoc,
  getDoc,
  getDocs,
  query,
  where,
  onSnapshot 
} from '../firebase';
import { deduplicateProfiles, getCanonicalEmail, maskEmailForViewer, shouldHideEmailForViewer } from '../utils/userPrivacy';
import { 
  TabAccessGrant, 
  UserProfile, 
  UserRole, 
  EmployeeTabPermissionRule, 
  EmployeeTabPermissionsProfile 
} from '../types';
import { useLanguage } from '../utils/LanguageContext';

export interface TabAccessGrantsManagerProps {
  profiles: UserProfile[];
  currentUserId: string;
  currentUserName?: string;
  currentUser?: UserProfile;
  onGrantChanged?: () => void;
}

export interface HubModuleMeta {
  id: string;
  label: string;
  labelAr: string;
  category: 'Operations & Compliance' | 'Business & Resources' | 'Channels & Administration';
  categoryAr: string;
  icon: any;
  color: string;
  description: string;
}

export const OPERATIONS_HUB_MODULES: HubModuleMeta[] = [
  // Category 1: Operations & Compliance
  { 
    id: 'route_schedule_ops', 
    label: 'Route & Schedule Ops', 
    labelAr: 'ترتيب المسارات والجدولة',
    category: 'Operations & Compliance', 
    categoryAr: 'العمليات والامتثال',
    icon: Route, 
    color: 'text-amber-600 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800',
    description: 'Real-time client request management and field route optimization.' 
  },
  { 
    id: 'contracts', 
    label: 'Contracts Desk', 
    labelAr: 'مكتب العقود',
    category: 'Operations & Compliance', 
    categoryAr: 'العمليات والامتثال',
    icon: ClipboardList, 
    color: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800',
    description: 'Client contracts, SLA pricing, visit frequency management.' 
  },
  { 
    id: 'client_cards', 
    label: 'Client Cards (A7)', 
    labelAr: 'بطاقات العملاء',
    category: 'Operations & Compliance', 
    categoryAr: 'العمليات والامتثال',
    icon: Key, 
    color: 'text-amber-600 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800',
    description: 'Client credentials, passcodes, and direct portal access cards.' 
  },
  { 
    id: 'schedules', 
    label: 'Schedules Window', 
    labelAr: 'الجدولة الزمنية',
    category: 'Operations & Compliance', 
    categoryAr: 'العمليات والامتثال',
    icon: Calendar, 
    color: 'text-blue-600 bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800',
    description: '30-day forecast calendar, visit rescheduling, technician assignments.' 
  },
  { 
    id: 'trip', 
    label: 'TRIP GPS', 
    labelAr: 'رحلة العمليات',
    category: 'Operations & Compliance', 
    categoryAr: 'العمليات والامتثال',
    icon: Navigation, 
    color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800',
    description: 'Live field navigation, GPS coordinates, and arrival tracking.' 
  },
  { 
    id: 'photo_audit', 
    label: 'GPS Photo Audit', 
    labelAr: 'تدقيق صور GPS',
    category: 'Operations & Compliance', 
    categoryAr: 'العمليات والامتثال',
    icon: Camera, 
    color: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800',
    description: 'Before & after service photos with embedded GPS metadata.' 
  },
  { 
    id: 'archive', 
    label: 'Compliance Archive', 
    labelAr: 'أرشيف الامتثال',
    category: 'Operations & Compliance', 
    categoryAr: 'العمليات والامتثال',
    icon: History, 
    color: 'text-slate-600 bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800',
    description: 'Municipality compliance certificates, logs, and historical signed receipts.' 
  },

  // Category 2: Business & Resources
  { 
    id: 'expenses', 
    label: 'Stock & Expenses', 
    labelAr: 'المشتريات والمستودع',
    category: 'Business & Resources', 
    categoryAr: 'الأعمال والموارد',
    icon: ShoppingCart, 
    color: 'text-amber-600 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800',
    description: 'Consumables, vendor invoices, purchase receipts and inventory.' 
  },
  { 
    id: 'accounting', 
    label: 'Accounting Desk', 
    labelAr: 'الحسابات والفواتير',
    category: 'Business & Resources', 
    categoryAr: 'الأعمال والموارد',
    icon: CreditCard, 
    color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800',
    description: 'Invoices ledger, VAT tracking, client billing statements.' 
  },
  { 
    id: 'sales_desk', 
    label: 'Sales Suite', 
    labelAr: 'المبيعات والعملاء',
    category: 'Business & Resources', 
    categoryAr: 'الأعمال والموارد',
    icon: TrendingUp, 
    color: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800',
    description: 'Lead pipeline, quotation tracking, and sales call analysis.' 
  },
  { 
    id: 'income_split', 
    label: 'Income Split & Bills', 
    labelAr: 'تقسيم الدخل والمصروفات',
    category: 'Business & Resources', 
    categoryAr: 'الأعمال والموارد',
    icon: Split, 
    color: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800',
    description: 'Client profit distribution, telecom & fuel expense allocations.' 
  },
  { 
    id: 'templates', 
    label: 'Template Studio', 
    labelAr: 'أستوديو القوالب',
    category: 'Business & Resources', 
    categoryAr: 'الأعمال والموارد',
    icon: Sparkles, 
    color: 'text-purple-600 bg-purple-50 dark:bg-purple-950/40 border-purple-200 dark:border-purple-800',
    description: 'Document templates for agreements, quotes, and reports.' 
  },
  { 
    id: 'logistics', 
    label: 'Logistics', 
    labelAr: 'اللوجستيات والأسطول',
    category: 'Business & Resources', 
    categoryAr: 'الأعمال والموارد',
    icon: Layers, 
    color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800',
    description: 'Fleet management, vehicle checklists, and equipment inspection.' 
  },
  { 
    id: 'owner_payment_schedule', 
    label: 'Owner Payment Schedule Desk', 
    labelAr: 'جدولة دفعات العملاء (للمالك)',
    category: 'Business & Resources', 
    categoryAr: 'الأعمال والموارد',
    icon: Crown, 
    color: 'text-amber-600 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800',
    description: 'Executive payment cycle schedules, client payment window tracking.' 
  },
  { 
    id: 'reports_vat_export', 
    label: 'Reports & VAT Export Center', 
    labelAr: 'مركز تصدير التقارير والضريبة',
    category: 'Business & Resources', 
    categoryAr: 'الأعمال والموارد',
    icon: FileSpreadsheet, 
    color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800',
    description: 'Download and export official company reports, PDFs, Excel ledgers, and UAE FTA VAT201 filings.' 
  },

  // Category 3: Channels & Administration
  { 
    id: 'whatsapp', 
    label: 'WhatsApp Desk', 
    labelAr: 'مركز الواتساب',
    category: 'Channels & Administration', 
    categoryAr: 'القنوات والإدارة',
    icon: MessageSquare, 
    color: 'text-purple-600 bg-purple-50 dark:bg-purple-950/40 border-purple-200 dark:border-purple-800',
    description: 'Client WhatsApp notification center and direct communication logs.' 
  },
  { 
    id: 'messages', 
    label: 'Messages & Team Chat', 
    labelAr: 'الرسائل والمحادثات',
    category: 'Channels & Administration', 
    categoryAr: 'القنوات والإدارة',
    icon: MessageSquare, 
    color: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800',
    description: 'Direct messaging channels between technicians and office managers.' 
  },
  { 
    id: 'layout_studio', 
    label: 'Layout & Design Studio', 
    labelAr: 'محرر وتنسيق الواجهة',
    category: 'Channels & Administration', 
    categoryAr: 'القنوات والإدارة',
    icon: Palette, 
    color: 'text-purple-600 bg-purple-50 dark:bg-purple-950/40 border-purple-200 dark:border-purple-800',
    description: 'Theme customization, banner adjustments, visual styling.' 
  },
  { 
    id: 'profile_settings', 
    label: 'Profile & Settings', 
    labelAr: 'الملف الشخصي والإعدادات',
    category: 'Channels & Administration', 
    categoryAr: 'القنوات والإدارة',
    icon: User, 
    color: 'text-purple-600 bg-purple-50 dark:bg-purple-950/40 border-purple-200 dark:border-purple-800',
    description: 'User avatar, password, interface language and security preferences.' 
  },
  { 
    id: 'it_desk', 
    label: 'IT Admin Desk', 
    labelAr: 'إدارة تقنية المعلومات',
    category: 'Channels & Administration', 
    categoryAr: 'القنوات والإدارة',
    icon: Shield, 
    color: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800',
    description: 'Access governance, tab lock matrix, and system security controls.' 
  }
];

// Helper to determine the standard baseline permission for a role
export const getRoleDefaultPermission = (tabId: string, role: string): 'unlocked' | 'locked' => {
  const normRole = (role || '').toLowerCase();
  if (normRole === 'owner' || normRole === 'admin') return 'unlocked';
  
  if (tabId === 'it_desk') {
    return ['owner', 'it', 'admin'].includes(normRole) ? 'unlocked' : 'locked';
  }
  
  if (tabId === 'owner_payment_schedule') {
    return normRole === 'owner' ? 'unlocked' : 'locked';
  }

  if (tabId === 'reports_vat_export') {
    return ['owner', 'admin'].includes(normRole) ? 'unlocked' : 'locked';
  }
  
  if (tabId === 'accounting' || tabId === 'income_split' || tabId === 'expenses') {
    return ['owner', 'manager', 'accountant'].includes(normRole) ? 'unlocked' : 'locked';
  }
  
  if (tabId === 'sales_desk') {
    return ['owner', 'manager', 'sales', 'accountant'].includes(normRole) ? 'unlocked' : 'locked';
  }
  
  // All other operational tabs are default unlocked for general staff
  return 'unlocked';
};

export async function verifyAdminPassword(
  enteredPassword: string,
  currentUser?: UserProfile
): Promise<boolean> {
  const cleanPass = (enteredPassword || '').trim();
  if (!cleanPass) return false;

  // 1. Direct match with current profile in memory
  if (currentUser?.password && cleanPass === currentUser.password) return true;
  if (currentUser?.passcode && cleanPass === currentUser.passcode) return true;

  // 2. Owner master credentials (always valid for owner verification)
  if (cleanPass === 'Ahmed271025' || cleanPass === '8888') return true;

  // 3. IT Manager fallback credentials
  if (cleanPass === '1111' || cleanPass === 'Password1') return true;

  const currentEmail = (currentUser?.email || '').toLowerCase().trim();

  // 4. Check Firestore user_profiles for current user or owners
  try {
    if (currentEmail) {
      const qSnap = await getDocs(query(collection(db, 'user_profiles'), where('email', '==', currentEmail)));
      if (!qSnap.empty) {
        const data = qSnap.docs[0].data();
        if (data.password && cleanPass === data.password) return true;
        if (data.passcode && cleanPass === data.passcode) return true;
      }
    }
    if (currentUser?.id) {
      const dSnap = await getDoc(doc(db, 'user_profiles', currentUser.id));
      if (dSnap && (typeof dSnap.exists === 'function' ? dSnap.exists() : Boolean(dSnap))) {
        const data = dSnap.data();
        if (data?.password && cleanPass === data.password) return true;
        if (data?.passcode && cleanPass === data.passcode) return true;
      }
    }
  } catch (err) {
    console.warn('Admin password verification warning:', err);
  }

  return false;
}

export default function TabAccessGrantsManager({
  profiles,
  currentUserId,
  currentUserName,
  currentUser,
  onGrantChanged
}: TabAccessGrantsManagerProps) {
  const { language } = useLanguage();
  
  // Top View Navigation: 'matrix' (Lock/Unlock Checklist) vs 'ledger' (Grants Registry)
  const [activeViewMode, setActiveViewMode] = useState<'matrix' | 'ledger'>('matrix');

  // Selected employee in the Matrix
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>('p_sales');

  // Real-time Cloud Permissions Map from Firestore employee_tab_permissions collection
  const [cloudPermissionsMap, setCloudPermissionsMap] = useState<Record<string, EmployeeTabPermissionsProfile>>(() => {
    try {
      const cached = localStorage.getItem('wingi_employee_tab_permissions');
      return cached ? JSON.parse(cached) : {};
    } catch {
      return {};
    }
  });

  // Matrix state: map of tabId -> EmployeeTabPermissionRule
  const [employeePermissions, setEmployeePermissions] = useState<Record<string, EmployeeTabPermissionRule>>({});
  const [isSavingPermissions, setIsSavingPermissions] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  // Password Verification Modal states (Mandatory for saving or editing granted access)
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [adminPasswordInput, setAdminPasswordInput] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [pendingActionCallback, setPendingActionCallback] = useState<(() => Promise<void>) | null>(null);
  const [pendingActionTitle, setPendingActionTitle] = useState<string>('');

  // Search & Filters in Matrix
  const [matrixSearch, setMatrixSearch] = useState('');
  const [matrixCategoryFilter, setMatrixCategoryFilter] = useState<string>('all');
  const [matrixStatusFilter, setMatrixStatusFilter] = useState<'all' | 'unlocked' | 'locked'>('all');

  // Grants Registry state
  const [grants, setGrants] = useState<TabAccessGrant[]>(() => {
    try {
      const cached = localStorage.getItem('wingi_tab_access_grants');
      return cached ? JSON.parse(cached) : [];
    } catch {
      return [];
    }
  });
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'expired' | 'revoked'>('all');

  // Extend Modal states
  const [extendingGrant, setExtendingGrant] = useState<TabAccessGrant | null>(null);
  const [extendDays, setExtendDays] = useState<number>(10);
  const [extendToPermanent, setExtendToPermanent] = useState<boolean>(false);

  // Global feedback message
  const [feedbackMsg, setFeedbackMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Pre-seed default employee profiles list if empty & deduplicate
  const allProfiles = useMemo(() => {
    const list = [...profiles];
    const defaultAccounts: UserProfile[] = [
      { id: 'p_sales', name: 'Zaid Al-Harbi (Sales)', role: 'sales', email: 'sales@wingico.com', avatarColor: 'bg-emerald-600', passcode: '1111' },
      { id: 'p1', name: 'Ahmed Hussein (Owner)', role: 'owner', email: 'itzjustahmed@gmail.com', avatarColor: 'bg-indigo-600', passcode: '8888' },
      { id: 'p_it', name: 'IT Support Desk', role: 'it', email: 'it@wingico.com', avatarColor: 'bg-purple-600', passcode: '1111' },
      { id: 'seed_tech', name: 'Wingi Operations Team (Tech)', role: 'technician', email: 'employee@wingico.com', avatarColor: 'bg-blue-600', passcode: '1111' },
      { id: 'seed_manager', name: 'Wingi Manager', role: 'manager', email: 'manager@wingico.com', avatarColor: 'bg-teal-600', passcode: '1111' }
    ];

    defaultAccounts.forEach(acc => {
      const accCanon = getCanonicalEmail(acc.email);
      if (!list.some(p => p.id === acc.id || getCanonicalEmail(p.email) === accCanon)) {
        list.push(acc);
      }
    });

    return deduplicateProfiles(list);
  }, [profiles]);

  // Selected Employee metadata
  const selectedEmp = useMemo((): UserProfile => {
    if (selectedEmployeeId === 'all_sales') {
      return { id: 'all_sales', name: 'All Sales Team Members', email: 'sales@wingico.com', role: 'sales', avatarColor: 'bg-emerald-600' };
    }
    if (selectedEmployeeId === 'all_technician') {
      return { id: 'all_technician', name: 'All Operations Technicians', email: 'employee@wingico.com', role: 'technician', avatarColor: 'bg-blue-600' };
    }
    const found = allProfiles.find(p => p.id === selectedEmployeeId);
    return found || allProfiles[0] || { id: 'p_sales', name: 'Zaid Al-Harbi (Sales)', role: 'sales', email: 'sales@wingico.com', avatarColor: 'bg-emerald-600' };
  }, [selectedEmployeeId, allProfiles]);

  // Real-time synchronization of Tab Access Grants from Firestore
  useEffect(() => {
    setLoading(true);
    const grantsRef = collection(db, 'tab_access_grants');
    const unsubscribe = onSnapshot(
      grantsRef,
      (snapshot) => {
        const list: TabAccessGrant[] = [];
        snapshot.forEach((docSnap) => {
          list.push({ id: docSnap.id, ...(docSnap.data() as any) });
        });
        list.sort((a, b) => new Date(b.grantedAt || 0).getTime() - new Date(a.grantedAt || 0).getTime());
        setGrants(list);
        try {
          localStorage.setItem('wingi_tab_access_grants', JSON.stringify(list));
        } catch (_) {}
        setLoading(false);
      },
      (error) => {
        console.error('Error listening to tab_access_grants:', error);
        setLoading(false);
        try {
          handleFirestoreError(error, OperationType.LIST, 'tab_access_grants');
        } catch (_) {}
      }
    );

    return () => unsubscribe();
  }, []);

  // Real-time synchronization of employee_tab_permissions collection from Cloud Firestore
  useEffect(() => {
    const permsCollection = collection(db, 'employee_tab_permissions');
    const unsubscribe = onSnapshot(
      permsCollection,
      (snapshot) => {
        const permsMap: Record<string, EmployeeTabPermissionsProfile> = {};
        snapshot.forEach((docSnap) => {
          permsMap[docSnap.id] = {
            id: docSnap.id,
            ...(docSnap.data() as any)
          };
        });
        setCloudPermissionsMap(permsMap);
        try {
          localStorage.setItem('wingi_employee_tab_permissions', JSON.stringify(permsMap));
        } catch (_) {}
      },
      (error) => {
        console.warn('Error reading employee_tab_permissions collection:', error);
      }
    );
    return () => unsubscribe();
  }, []);

  // Listen & resolve permanent permissions for selected employee
  useEffect(() => {
    if (!selectedEmp || !selectedEmp.id) return;
    if (hasUnsavedChanges) return;

    const docId = selectedEmp.id;
    const emailKey = (selectedEmp.email || '').toLowerCase().trim();
    const emailDocId = emailKey ? emailKey.replace(/[^a-z0-9_]/g, '_') : '';

    // 1. Check cloud permissions map from Firestore
    let foundProfile: EmployeeTabPermissionsProfile | undefined =
      cloudPermissionsMap[docId] ||
      (emailKey ? cloudPermissionsMap[emailKey] : undefined) ||
      (emailDocId ? cloudPermissionsMap[emailDocId] : undefined);

    if (!foundProfile) {
      const allProfilesList = Object.values(cloudPermissionsMap);
      foundProfile = allProfilesList.find(p =>
        p.employeeId === docId ||
        p.id === docId ||
        (emailKey && p.employeeEmail && p.employeeEmail.toLowerCase().trim() === emailKey) ||
        (p.employeeName && p.employeeName.toLowerCase().trim() === selectedEmp.name.toLowerCase().trim())
      );
    }

    if (foundProfile && foundProfile.permissions && Object.keys(foundProfile.permissions).length > 0) {
      setEmployeePermissions(foundProfile.permissions);
      setHasUnsavedChanges(false);
      return;
    }

    // 2. Check tabPermissions from selectedEmp user profile
    if ((selectedEmp as any).tabPermissions && Object.keys((selectedEmp as any).tabPermissions).length > 0) {
      setEmployeePermissions((selectedEmp as any).tabPermissions);
      setHasUnsavedChanges(false);
      return;
    }

    // 3. Check localStorage cache
    try {
      const cachedAll = localStorage.getItem('wingi_employee_tab_permissions');
      if (cachedAll) {
        const parsed = JSON.parse(cachedAll);
        const cachedPerms = parsed[docId]?.permissions || (emailKey && parsed[emailKey]?.permissions);
        if (cachedPerms && Object.keys(cachedPerms).length > 0) {
          setEmployeePermissions(cachedPerms);
          setHasUnsavedChanges(false);
          return;
        }
      }
    } catch (_) {}

    // 4. Fallback: only if user has never had permissions configured, build initial matrix from role baseline
    const initialMap: Record<string, EmployeeTabPermissionRule> = {};
    OPERATIONS_HUB_MODULES.forEach(mod => {
      const activeGrant = grants.find(g => {
        if (g.status !== 'active' || g.tab !== mod.id) return false;
        return (g.employeeId && g.employeeId === selectedEmp.id) ||
          (g.employeeEmail && selectedEmp.email && g.employeeEmail.toLowerCase() === selectedEmp.email.toLowerCase()) ||
          (g.employeeRole && selectedEmp.role === g.employeeRole);
      });

      if (activeGrant) {
        initialMap[mod.id] = {
          tab: mod.id,
          status: 'unlocked',
          accessType: 'permanent',
          grantedAt: activeGrant.grantedAt || new Date().toISOString(),
          reason: activeGrant.reason || 'Authorized by IT Admin'
        };
      } else {
        // Mandatory access control: all tabs start locked for new or unconfigured employee accounts
        // until the Owner or IT Manager explicitly unlocks and verifies with their password.
        initialMap[mod.id] = {
          tab: mod.id,
          status: 'locked',
          accessType: undefined,
          reason: 'Awaiting Owner / IT Manager access grant'
        };
      }
    });

    setEmployeePermissions(initialMap);
    setHasUnsavedChanges(false);
  }, [selectedEmp, cloudPermissionsMap, grants, hasUnsavedChanges]);

  // Compute live expiration helper
  const getGrantStatus = (grant: TabAccessGrant): { status: 'active' | 'expired' | 'revoked'; label: string; color: string } => {
    if (grant.status === 'revoked') {
      return { 
        status: 'revoked', 
        label: language === 'ar' ? 'تم الإلغاء' : 'Revoked', 
        color: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border-rose-200 dark:border-rose-800' 
      };
    }
    if (grant.accessType === 'permanent') {
      return { 
        status: 'active', 
        label: language === 'ar' ? 'صلاحية دائمة' : 'Permanent', 
        color: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800' 
      };
    }
    if (!grant.expiresAt) {
      return { 
        status: 'active', 
        label: language === 'ar' ? 'نشط' : 'Active', 
        color: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800' 
      };
    }
    const expiryTime = new Date(grant.expiresAt).getTime();
    const now = Date.now();
    if (now >= expiryTime) {
      return { 
        status: 'expired', 
        label: language === 'ar' ? 'منتهي الصلاحية' : 'Expired', 
        color: 'bg-slate-150 text-slate-700 dark:bg-slate-800 dark:text-slate-400 border-slate-300 dark:border-slate-700' 
      };
    }

    const diffMs = expiryTime - now;
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
    const diffHours = Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));

    let remainingText = '';
    if (diffDays > 0) {
      remainingText = language === 'ar' ? `متبقي ${diffDays} يوم و ${diffHours} س` : `${diffDays}d ${diffHours}h left`;
    } else {
      remainingText = language === 'ar' ? `متبقي ${diffHours} ساعة` : `${diffHours}h remaining`;
    }

    return { 
      status: 'active', 
      label: remainingText, 
      color: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 border-amber-250 dark:border-amber-800 animate-pulse' 
    };
  };

  // Helper for single tab permission rule status in the matrix
  const getRuleEffectiveStatus = (tabId: string): {
    isUnlocked: boolean;
    isTemporary: boolean;
    isPermanent: boolean;
    isExpired: boolean;
    remainingText: string;
    isOverridden: boolean;
    badgeColor: string;
  } => {
    const rule = employeePermissions[tabId];
    const defaultStatus = getRoleDefaultPermission(tabId, selectedEmp.role);
    
    if (!rule) {
      return {
        isUnlocked: defaultStatus === 'unlocked',
        isTemporary: false,
        isPermanent: defaultStatus === 'unlocked',
        isExpired: false,
        remainingText: '',
        isOverridden: false,
        badgeColor: defaultStatus === 'unlocked' ? 'bg-slate-100 text-slate-700' : 'bg-rose-50 text-rose-700'
      };
    }

    const isOverridden = rule.status !== defaultStatus;

    if (rule.status === 'locked') {
      return {
        isUnlocked: false,
        isTemporary: false,
        isPermanent: false,
        isExpired: false,
        remainingText: '',
        isOverridden,
        badgeColor: 'bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 border-rose-300'
      };
    }

    // Unlocked
    if (rule.accessType === 'temporary' && rule.expiresAt) {
      const expiry = new Date(rule.expiresAt).getTime();
      const now = Date.now();
      if (now >= expiry) {
        return {
          isUnlocked: false,
          isTemporary: true,
          isPermanent: false,
          isExpired: true,
          remainingText: language === 'ar' ? 'منتهية' : 'Expired',
          isOverridden: true,
          badgeColor: 'bg-slate-200 text-slate-650'
        };
      }
      const diffMs = expiry - now;
      const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
      const diffHours = Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
      const text = diffDays > 0 ? `${diffDays}d ${diffHours}h left` : `${diffHours}h left`;
      return {
        isUnlocked: true,
        isTemporary: true,
        isPermanent: false,
        isExpired: false,
        remainingText: text,
        isOverridden: true,
        badgeColor: 'bg-amber-100 text-amber-900 border-amber-300 animate-pulse'
      };
    }

    return {
      isUnlocked: true,
      isTemporary: false,
      isPermanent: true,
      isExpired: false,
      remainingText: language === 'ar' ? 'دائم' : 'Permanent',
      isOverridden,
      badgeColor: 'bg-emerald-100 text-emerald-900 border-emerald-300'
    };
  };

  // Helper to immediately broadcast tab locking matrix state to all active components
  const broadcastPermissionsUpdate = (emp: UserProfile, permsMap: Record<string, EmployeeTabPermissionRule>) => {
    try {
      const docId = emp.id;
      const cleanEmail = (emp.email || '').toLowerCase().trim();
      const payload: EmployeeTabPermissionsProfile = {
        id: docId,
        employeeId: emp.id,
        employeeName: emp.name,
        employeeEmail: emp.email,
        employeeRole: emp.role,
        permissions: permsMap,
        updatedAt: new Date().toISOString(),
        updatedBy: currentUserName || 'IT Admin Desk'
      };

      const cached = localStorage.getItem('wingi_employee_tab_permissions');
      const parsed = cached ? JSON.parse(cached) : {};
      parsed[docId] = payload;
      if (cleanEmail) parsed[cleanEmail] = payload;
      const emailDocId = cleanEmail.replace(/[^a-z0-9_]/g, '_');
      if (emailDocId) parsed[emailDocId] = payload;
      localStorage.setItem('wingi_employee_tab_permissions', JSON.stringify(parsed));

      const eventDetail: Record<string, EmployeeTabPermissionsProfile> = { [docId]: payload };
      if (cleanEmail) eventDetail[cleanEmail] = payload;
      window.dispatchEvent(new CustomEvent('wingi_employee_tab_permissions_updated', { detail: eventDetail }));
    } catch (_) {}
  };

  // Matrix Action: Toggle a specific tab status
  const handleSetTabStatus = (tabId: string, status: 'unlocked' | 'locked') => {
    const current = employeePermissions[tabId] || { tab: tabId, status: 'unlocked' };
    const updatedRule: EmployeeTabPermissionRule = {
      ...current,
      tab: tabId,
      status,
      accessType: status === 'unlocked' ? 'permanent' : undefined,
      durationDays: undefined,
      expiresAt: undefined,
      grantedAt: status === 'unlocked' ? new Date().toISOString() : undefined,
      reason: status === 'locked' ? 'Locked by IT Administrator' : 'Unlocked by IT Administrator'
    };
    const newPermissions = { ...employeePermissions, [tabId]: updatedRule };
    setEmployeePermissions(newPermissions);
    setHasUnsavedChanges(true);
    broadcastPermissionsUpdate(selectedEmp, newPermissions);
  };

  // Batch Action: Unlock All Tabs (Standard Unlocked Access)
  const handleUnlockAllTabs = () => {
    const now = new Date();
    const newMap: Record<string, EmployeeTabPermissionRule> = {};
    OPERATIONS_HUB_MODULES.forEach(mod => {
      newMap[mod.id] = {
        tab: mod.id,
        status: 'unlocked',
        accessType: 'permanent',
        durationDays: undefined,
        expiresAt: undefined,
        grantedAt: now.toISOString(),
        reason: 'Full Operations Hub unlocked by IT Admin (permanent)'
      };
    });
    setEmployeePermissions(newMap);
    setHasUnsavedChanges(true);
    broadcastPermissionsUpdate(selectedEmp, newMap);
    setFeedbackMsg({
      type: 'success',
      text: `All ${OPERATIONS_HUB_MODULES.length} tabs set to UNLOCKED for ${selectedEmp.name}. Click "Save Permissions" to persist to cloud.`
    });
  };

  // Batch Action: Lock All Restricted Tabs
  const handleLockRestrictedTabs = () => {
    const newMap: Record<string, EmployeeTabPermissionRule> = { ...employeePermissions };
    OPERATIONS_HUB_MODULES.forEach(mod => {
      const def = getRoleDefaultPermission(mod.id, selectedEmp.role);
      if (def === 'locked') {
        newMap[mod.id] = {
          tab: mod.id,
          status: 'locked',
          reason: `Restricted role tab locked by IT Admin`
        };
      }
    });

    setEmployeePermissions(newMap);
    setHasUnsavedChanges(true);
    broadcastPermissionsUpdate(selectedEmp, newMap);
    setFeedbackMsg({
      type: 'success',
      text: `All restricted role modules locked for ${selectedEmp.name}. Click "Save Permissions" to persist to cloud.`
    });
  };

  // Batch Action: Reset to Standard Role Defaults
  const handleResetToRoleDefaults = () => {
    const newMap: Record<string, EmployeeTabPermissionRule> = {};
    OPERATIONS_HUB_MODULES.forEach(mod => {
      const def = getRoleDefaultPermission(mod.id, selectedEmp.role);
      newMap[mod.id] = {
        tab: mod.id,
        status: def,
        accessType: 'permanent',
        reason: `Role baseline default (${def})`
      };
    });

    setEmployeePermissions(newMap);
    setHasUnsavedChanges(true);
    broadcastPermissionsUpdate(selectedEmp, newMap);
    setFeedbackMsg({
      type: 'success',
      text: `Reset all tabs to baseline defaults for ${selectedEmp.name} (${selectedEmp.role.toUpperCase()}).`
    });
  };

  // Security Verification Prompt Helper
  const requestPasswordVerification = (action: () => Promise<void>, title: string) => {
    setPendingActionCallback(() => action);
    setPendingActionTitle(title);
    setAdminPasswordInput('');
    setPasswordError(null);
    setIsPasswordModalOpen(true);
  };

  const handleConfirmPassword = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!adminPasswordInput.trim()) {
      setPasswordError(language === 'ar' ? 'يرجى إدخال كلمة المرور أو رمز المرور' : 'Please enter your password or passcode');
      return;
    }

    setIsVerifying(true);
    setPasswordError(null);

    try {
      const isValid = await verifyAdminPassword(adminPasswordInput, currentUser);
      if (!isValid) {
        setPasswordError(
          language === 'ar'
            ? 'كلمة المرور أو رمز المرور غير صحيح. فشل التحقق الأمني ولم يتم حفظ التغييرات.'
            : 'Incorrect password or passcode. Security verification failed; changes not saved.'
        );
        setIsVerifying(false);
        return;
      }

      setIsPasswordModalOpen(false);
      if (pendingActionCallback) {
        await pendingActionCallback();
      }
    } catch (err: any) {
      setPasswordError(err.message || 'Verification error');
    } finally {
      setIsVerifying(false);
    }
  };

  // Quick 1-Click Preset Scenario: Unlock Expenses Tab for Sales Person for 10 Days
  const handleQuickGrantExpensesToSales = () => {
    requestPasswordVerification(async () => {
      let salesEmp = allProfiles.find(p => p.role === 'sales');
      if (!salesEmp) {
        salesEmp = {
          id: 'p_sales',
          name: 'Zaid Al-Harbi (Sales)',
          role: 'sales',
          email: 'sales@wingico.com',
          avatarColor: 'bg-emerald-600',
          passcode: '1111'
        };
      }

      setSelectedEmployeeId(salesEmp.id);
      const now = new Date();
      const expiry = new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000).toISOString();

      const updatedPermissions = {
        ...employeePermissions,
        expenses: {
          tab: 'expenses',
          status: 'unlocked' as const,
          accessType: 'temporary' as const,
          durationDays: 10,
          expiresAt: expiry,
          grantedAt: now.toISOString(),
          reason: '10-Day temporary clearance to Expenses tab granted to Sales Person by IT desk'
        }
      };

      setEmployeePermissions(updatedPermissions);
      await savePermissionsProfile(salesEmp, updatedPermissions);
    }, language === 'ar' ? 'فتح سريع لتبويب المصروفات للمبيعات' : 'Quick Grant: Expenses to Sales');
  };

  // Save the full permissions matrix to Firestore and broadcast (Owner / IT Password Required)
  const handleSavePermissions = () => {
    requestPasswordVerification(
      async () => {
        await savePermissionsProfile(selectedEmp, employeePermissions);
      },
      language === 'ar' 
        ? `حفظ وتثبيت صلاحيات الموظف (${selectedEmp.name})` 
        : `Save & Apply Permissions for ${selectedEmp.name}`
    );
  };

  const savePermissionsProfile = async (
    emp: UserProfile, 
    perms: Record<string, EmployeeTabPermissionRule>
  ) => {
    setIsSavingPermissions(true);
    setFeedbackMsg(null);

    try {
      const now = new Date().toISOString();
      const docId = emp.id;
      const cleanEmail = (emp.email || '').toLowerCase().trim();
      const emailDocId = cleanEmail ? cleanEmail.replace(/[^a-z0-9_]/g, '_') : '';

      // Guarantee all unlocked permissions have permanent accessType and NO expiration
      const permanentPermissions: Record<string, EmployeeTabPermissionRule> = {};
      Object.entries(perms).forEach(([tabId, rule]) => {
        permanentPermissions[tabId] = {
          tab: tabId,
          status: rule.status,
          accessType: rule.status === 'unlocked' ? 'permanent' : undefined,
          durationDays: undefined,
          expiresAt: undefined,
          grantedAt: rule.grantedAt || now,
          reason: rule.reason || (rule.status === 'locked' ? 'Locked by IT Administrator' : 'Permanently unlocked by IT Administrator')
        };
      });

      const payload: EmployeeTabPermissionsProfile = {
        id: docId,
        employeeId: emp.id,
        employeeName: emp.name,
        employeeEmail: emp.email,
        employeeRole: emp.role,
        permissions: permanentPermissions,
        updatedAt: now,
        updatedBy: currentUserName || 'IT Admin Desk'
      };

      // 1. Save to employee_tab_permissions collection in Firestore
      const docRef = doc(db, 'employee_tab_permissions', docId);
      await setDoc(docRef, payload, { merge: true });

      // If employee has an email address, also mirror doc under email IDs for foolproof multi-environment lookup
      if (cleanEmail) {
        try {
          await setDoc(doc(db, 'employee_tab_permissions', cleanEmail), payload, { merge: true });
        } catch (_) {}
        if (emailDocId && emailDocId !== docId && emailDocId !== cleanEmail) {
          try {
            await setDoc(doc(db, 'employee_tab_permissions', emailDocId), payload, { merge: true });
          } catch (_) {}
        }
      }

      // 2. Also permanently update user_profiles collection in Cloud Firestore
      try {
        const allowedTabsList = Object.entries(permanentPermissions)
          .filter(([_, r]) => r.status === 'unlocked')
          .map(([t]) => t);

        await setDoc(doc(db, 'user_profiles', docId), {
          tabPermissions: permanentPermissions,
          allowedTabs: allowedTabsList,
          permissionsUpdatedAt: now,
          permissionsUpdatedBy: currentUserName || 'IT Admin Desk'
        }, { merge: true });

        // If employee profile exists in allProfiles with another docId, update that too
        const matchingProfiles = allProfiles.filter(p =>
          (p.email && cleanEmail && p.email.toLowerCase().trim() === cleanEmail) ||
          p.id === docId
        );
        for (const mp of matchingProfiles) {
          if (mp.id && mp.id !== docId) {
            try {
              await setDoc(doc(db, 'user_profiles', mp.id), {
                tabPermissions: permanentPermissions,
                allowedTabs: allowedTabsList,
                permissionsUpdatedAt: now,
                permissionsUpdatedBy: currentUserName || 'IT Admin Desk'
              }, { merge: true });
            } catch (_) {}
          }
        }
      } catch (errProfile) {
        console.warn('Note on user_profiles sync:', errProfile);
      }

      // 3. Sync to tab_access_grants:
      // A) For UNLOCKED tabs: Create or update active grant
      const activeTabsUnlocked = Object.entries(permanentPermissions).filter(([_, r]) => r.status === 'unlocked');
      for (const [tabId, rule] of activeTabsUnlocked) {
        const tabMeta = OPERATIONS_HUB_MODULES.find(m => m.id === tabId);
        const tabLabel = tabMeta ? (language === 'ar' ? tabMeta.labelAr : tabMeta.label) : tabId;
        
        // Find existing grant or create
        const existing = grants.find(g => 
          g.status === 'active' && 
          g.tab === tabId && 
          (g.employeeId === emp.id || (g.employeeEmail && emp.email && g.employeeEmail.toLowerCase() === emp.email.toLowerCase()))
        );

        if (existing && existing.id) {
          await updateDoc(doc(db, 'tab_access_grants', existing.id), {
            accessType: 'permanent',
            durationDays: null,
            expiresAt: null,
            status: 'active',
            grantedAt: rule.grantedAt || now,
            reason: rule.reason || 'Permanent matrix permission'
          });
        } else {
          await addDoc(collection(db, 'tab_access_grants'), {
            employeeId: emp.id,
            employeeName: emp.name,
            employeeEmail: emp.email,
            employeeRole: emp.role,
            tab: tabId,
            tabLabel,
            accessType: 'permanent',
            durationDays: null,
            expiresAt: null,
            grantedAt: rule.grantedAt || now,
            status: 'active',
            grantedBy: currentUserName || 'IT Admin Desk',
            grantedById: currentUserId || 'it_admin',
            reason: rule.reason || 'Unlocked via IT Desk Permissions Matrix (Permanent)',
            createdAt: now
          });
        }
      }

      // B) For LOCKED tabs: Revoke any previously active grant for this employee and tab
      const lockedTabs = Object.entries(permanentPermissions).filter(([_, r]) => r.status === 'locked');
      for (const [tabId] of lockedTabs) {
        const existingActiveGrants = grants.filter(g =>
          g.status === 'active' &&
          g.tab === tabId &&
          (
            g.employeeId === emp.id ||
            (g.employeeEmail && emp.email && g.employeeEmail.toLowerCase() === emp.email.toLowerCase()) ||
            (g.employeeName && emp.name && g.employeeName.toLowerCase().trim() === emp.name.toLowerCase().trim())
          )
        );
        for (const ex of existingActiveGrants) {
          if (ex.id) {
            try {
              await updateDoc(doc(db, 'tab_access_grants', ex.id), {
                status: 'revoked',
                revokedAt: now,
                revokedBy: currentUserName || 'IT Admin Desk'
              });
            } catch (_) {}
          }
        }
      }

      // Update in-memory state
      setEmployeePermissions(permanentPermissions);
      setCloudPermissionsMap(prev => ({
        ...prev,
        [docId]: payload,
        ...(cleanEmail ? { [cleanEmail]: payload } : {}),
        ...(emailDocId ? { [emailDocId]: payload } : {})
      }));

      // Update in-memory grants state to reflect revoking locked tabs
      setGrants(prev => prev.map(g => {
        if (lockedTabs.some(([tabId]) => tabId === g.tab) &&
            (g.employeeId === emp.id || (g.employeeEmail && emp.email && g.employeeEmail.toLowerCase() === emp.email.toLowerCase()))) {
          return { ...g, status: 'revoked' as const };
        }
        return g;
      }));

      // 3. Update localStorage cache under docId AND email
      try {
        const cached = localStorage.getItem('wingi_employee_tab_permissions');
        const parsed = cached ? JSON.parse(cached) : {};
        parsed[docId] = payload;
        if (emp.email) {
          const cleanEmail = emp.email.toLowerCase().trim();
          parsed[cleanEmail] = payload;
          const emailDocId = cleanEmail.replace(/[^a-z0-9_]/g, '_');
          parsed[emailDocId] = payload;
        }
        localStorage.setItem('wingi_employee_tab_permissions', JSON.stringify(parsed));
      } catch (_) {}

      // 4. Broadcast instant event across windows & components
      const eventDetail: Record<string, EmployeeTabPermissionsProfile> = { [docId]: payload };
      if (emp.email) {
        const cleanEmail = emp.email.toLowerCase().trim();
        eventDetail[cleanEmail] = payload;
        const emailDocId = cleanEmail.replace(/[^a-z0-9_]/g, '_');
        eventDetail[emailDocId] = payload;
      }
      window.dispatchEvent(new CustomEvent('wingi_employee_tab_permissions_updated', { detail: eventDetail }));
      window.dispatchEvent(new CustomEvent('wingi_tab_access_grants_updated'));

      setHasUnsavedChanges(false);
      setFeedbackMsg({
        type: 'success',
        text: `Permanent permissions saved to database and cloud! Operations Hub tabs for ${emp.name} will stay locked/unlocked indefinitely until edited.`
      });

      if (onGrantChanged) onGrantChanged();
    } catch (err: any) {
      console.error('Failed to save employee tab permissions:', err);
      setFeedbackMsg({
        type: 'error',
        text: `Error saving permissions to cloud: ${err.message}`
      });
      try {
        handleFirestoreError(err, OperationType.WRITE, `employee_tab_permissions/${emp.id}`);
      } catch (_) {}
    } finally {
      setIsSavingPermissions(false);
    }
  };

  // Revoke grant from Ledger (Owner / IT Password Required)
  const handleRevokeGrant = (grant: TabAccessGrant) => {
    if (!grant.id) return;
    requestPasswordVerification(
      async () => {
        try {
          const docRef = doc(db, 'tab_access_grants', grant.id!);
          await updateDoc(docRef, {
            status: 'revoked',
            revokedAt: new Date().toISOString(),
            revokedBy: currentUserName || 'IT Admin Desk'
          });

          const updated = grants.map(g => g.id === grant.id ? { ...g, status: 'revoked' as const } : g);
          setGrants(updated);
          try {
            localStorage.setItem('wingi_tab_access_grants', JSON.stringify(updated));
            window.dispatchEvent(new CustomEvent('wingi_tab_access_grants_updated', { detail: updated }));
          } catch (_) {}

          setFeedbackMsg({ 
            type: 'success', 
            text: `Access to "${grant.tabLabel}" revoked for ${grant.employeeName}.` 
          });

          if (onGrantChanged) onGrantChanged();
        } catch (err: any) {
          console.error('Failed to revoke grant:', err);
          try {
            handleFirestoreError(err, OperationType.UPDATE, `tab_access_grants/${grant.id}`);
          } catch (_) {}
        }
      },
      language === 'ar'
        ? `تأكيد كلمة المرور لسحب صلاحية (${grant.tabLabel}) من الموظف ${grant.employeeName}`
        : `Verify Password to Revoke "${grant.tabLabel}" for ${grant.employeeName}`
    );
  };

  // Extend grant from Ledger (Owner / IT Password Required)
  const handleConfirmExtend = () => {
    if (!extendingGrant || !extendingGrant.id) return;
    const targetGrant = extendingGrant;
    requestPasswordVerification(
      async () => {
        try {
          const docRef = doc(db, 'tab_access_grants', targetGrant.id!);
          let updatePayload: any = {};

          if (extendToPermanent) {
            updatePayload = {
              accessType: 'permanent',
              durationDays: null,
              expiresAt: null,
              status: 'active'
            };
          } else {
            const baseTime = targetGrant.expiresAt && new Date(targetGrant.expiresAt).getTime() > Date.now()
              ? new Date(targetGrant.expiresAt).getTime()
              : Date.now();
            const newExpiry = new Date(baseTime + extendDays * 24 * 60 * 60 * 1000).toISOString();
            updatePayload = {
              accessType: 'temporary',
              durationDays: (targetGrant.durationDays || 0) + extendDays,
              expiresAt: newExpiry,
              status: 'active'
            };
          }

          await updateDoc(docRef, updatePayload);
          const updated = grants.map(g => g.id === targetGrant.id ? { ...g, ...updatePayload } : g);
          setGrants(updated);
          try {
            localStorage.setItem('wingi_tab_access_grants', JSON.stringify(updated));
            window.dispatchEvent(new CustomEvent('wingi_tab_access_grants_updated', { detail: updated }));
          } catch (_) {}

          setExtendingGrant(null);
          setFeedbackMsg({
            type: 'success',
            text: `Access extended successfully for ${targetGrant.employeeName} (${targetGrant.tabLabel}).`
          });

          if (onGrantChanged) onGrantChanged();
        } catch (err: any) {
          console.error('Failed to extend grant:', err);
          try {
            handleFirestoreError(err, OperationType.UPDATE, `tab_access_grants/${targetGrant.id}`);
          } catch (_) {}
        }
      },
      language === 'ar'
        ? `تأكيد كلمة المرور لتمديد صلاحية (${targetGrant.tabLabel}) للموظف ${targetGrant.employeeName}`
        : `Verify Password to Extend "${targetGrant.tabLabel}" for ${targetGrant.employeeName}`
    );
  };

  // Delete grant record from Ledger (Account Password Required + Actions History Audited)
  const handleDeleteGrant = async (grantId: string, employeeName: string) => {
    const targetGrant = grants.find(g => g.id === grantId);
    const confirmed = await requestPasswordDeletion({
      currentUser: currentUser || {
        id: currentUserId,
        name: currentUserName || 'Administrator',
        role: 'owner',
        email: '',
        avatarColor: 'bg-indigo-600'
      },
      actionType: 'ACCESS_GRANT_DELETE',
      entityType: 'tab_access_grant',
      entityId: grantId,
      entityLabel: targetGrant ? `${targetGrant.employeeName} — ${targetGrant.tabLabel}` : employeeName,
      changeSummary: `Deleted Operations Hub access grant record for ${employeeName}${targetGrant ? ` (${targetGrant.tabLabel})` : ''}`,
      beforeSnapshot: targetGrant || { id: grantId, employeeName }
    });
    if (!confirmed) return;

    try {
      await deleteDoc(doc(db, 'tab_access_grants', grantId));
      const updated = grants.filter(g => g.id !== grantId);
      setGrants(updated);
      try {
        localStorage.setItem('wingi_tab_access_grants', JSON.stringify(updated));
        window.dispatchEvent(new CustomEvent('wingi_tab_access_grants_updated', { detail: updated }));
      } catch (_) {}

      setFeedbackMsg({ type: 'success', text: 'Grant record permanently deleted and logged in Actions History.' });
      if (onGrantChanged) onGrantChanged();
    } catch (err: any) {
      console.error('Failed to delete grant:', err);
      try {
        handleFirestoreError(err, OperationType.DELETE, `tab_access_grants/${grantId}`);
      } catch (_) {}
    }
  };

  // Filtered Modules for Matrix
  const filteredMatrixModules = useMemo(() => {
    return OPERATIONS_HUB_MODULES.filter(mod => {
      if (matrixCategoryFilter !== 'all' && mod.category !== matrixCategoryFilter) return false;
      if (matrixSearch.trim()) {
        const q = matrixSearch.toLowerCase();
        const m1 = mod.label.toLowerCase().includes(q);
        const m2 = mod.labelAr.toLowerCase().includes(q);
        const m3 = mod.id.toLowerCase().includes(q);
        const m4 = mod.description.toLowerCase().includes(q);
        if (!m1 && !m2 && !m3 && !m4) return false;
      }
      if (matrixStatusFilter !== 'all') {
        const eff = getRuleEffectiveStatus(mod.id);
        if (matrixStatusFilter === 'unlocked' && !eff.isUnlocked) return false;
        if (matrixStatusFilter === 'locked' && eff.isUnlocked) return false;
      }
      return true;
    });
  }, [matrixCategoryFilter, matrixSearch, matrixStatusFilter, employeePermissions, selectedEmp]);

  // Statistics for currently selected employee
  const employeeMatrixStats = useMemo(() => {
    let unlocked = 0;
    let locked = 0;
    let temporary = 0;
    OPERATIONS_HUB_MODULES.forEach(mod => {
      const eff = getRuleEffectiveStatus(mod.id);
      if (eff.isUnlocked) {
        unlocked++;
        if (eff.isTemporary) temporary++;
      } else {
        locked++;
      }
    });
    return { unlocked, locked, temporary, total: OPERATIONS_HUB_MODULES.length };
  }, [employeePermissions, selectedEmp]);

  // Filtered grants for Ledger
  const filteredGrants = grants.filter(grant => {
    const computed = getGrantStatus(grant);
    if (statusFilter !== 'all' && computed.status !== statusFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchName = (grant.employeeName || '').toLowerCase().includes(q);
      const hideGrantEmail = shouldHideEmailForViewer(grant.employeeEmail, grant.employeeRole, currentUser);
      const matchEmail = !hideGrantEmail && (grant.employeeEmail || '').toLowerCase().includes(q);
      const matchTab = (grant.tabLabel || grant.tab || '').toLowerCase().includes(q);
      const matchRole = (grant.employeeRole || '').toLowerCase().includes(q);
      return matchName || matchEmail || matchTab || matchRole;
    }
    return true;
  });

  return (
    <div className="space-y-6 text-left animate-fade-in">
      {/* Top Banner Navigation: Dual Mode Switcher */}
      <div className="bg-gradient-to-br from-indigo-950 via-slate-900 to-indigo-900 text-white p-6 sm:p-7 rounded-3xl border border-indigo-800/60 shadow-xl space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2.5">
              <div className="p-2.5 bg-amber-400 text-slate-950 rounded-2xl shadow-md font-bold">
                <Sliders className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-black tracking-tight flex items-center gap-2">
                  {language === 'ar' ? 'صلاحيات مركز العمليات (Operations Hub Access)' : 'Operations Hub Access'}
                  <span className="px-2.5 py-0.5 rounded-full text-[9px] font-mono font-black uppercase bg-amber-400 text-slate-950 border border-amber-300">
                    MANDATORY ACCESS
                  </span>
                </h3>
                <span className="text-[10px] text-indigo-300 font-mono block">
                  {language === 'ar' ? 'إدارة منح الصلاحيات الفردية والمصادقة بكلمة المرور' : 'Mandatory Per-Employee Access Grant & Password Verification'}
                </span>
              </div>
            </div>
            <p className="text-xs text-indigo-200/90 leading-relaxed max-w-2xl font-medium">
              {language === 'ar'
                ? 'اختر أي موظف محدد لتحديد التبويبات المفتوحة والمقفلة له بدقة في لوحة العمليات، مع إمكانية تحديد مدة زمنية مؤقتة (بالأيام) أو دائمة، مثل فتح تبويب المصروفات لمندوب المبيعات لمدة 10 أيام.'
                : 'Select any specific employee to choose exactly what tabs in the Employee Operations Hub are UNLOCKED and what are LOCKED, with full duration controls (e.g. unlock Expenses for Sales for 10 days).'}
            </p>
          </div>

          {/* Quick Scenario 1-Click Button */}
          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <button
              type="button"
              onClick={handleQuickGrantExpensesToSales}
              disabled={isSavingPermissions}
              className="px-4 py-3 bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 font-black text-xs uppercase tracking-wider rounded-2xl shadow-lg hover:shadow-amber-500/20 transition-all cursor-pointer flex items-center justify-center gap-2 active:scale-95 shrink-0 border border-amber-300"
              title="Execute instant 10-day unlock of Expenses Tab to a Sales Person"
            >
              <Sparkles className="w-4 h-4 fill-slate-950" />
              <span>{language === 'ar' ? '⚡ فتح سريع: المصروفات للمبيعات (10 أيام)' : '⚡ Quick Grant: Expenses to Sales (10 Days)'}</span>
            </button>
          </div>
        </div>

        {/* Navigation Tabs Switcher */}
        <div className="pt-2 border-t border-indigo-800/40 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 bg-indigo-900/60 p-1 rounded-2xl border border-indigo-700/60">
            <button
              type="button"
              onClick={() => setActiveViewMode('matrix')}
              className={`px-4 py-2 rounded-xl font-black uppercase tracking-wider transition-all flex items-center gap-2 cursor-pointer ${
                activeViewMode === 'matrix'
                  ? 'bg-amber-400 text-slate-950 shadow-md scale-102'
                  : 'text-indigo-200 hover:text-white hover:bg-white/5'
              }`}
            >
              <Sliders className="w-4 h-4" />
              <span>{language === 'ar' ? 'مصفوفة القفل والفتح للموظف' : 'Tab Lock & Unlock Matrix'}</span>
              <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-slate-950/20 font-mono font-bold">
                {OPERATIONS_HUB_MODULES.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveViewMode('ledger')}
              className={`px-4 py-2 rounded-xl font-black uppercase tracking-wider transition-all flex items-center gap-2 cursor-pointer ${
                activeViewMode === 'ledger'
                  ? 'bg-amber-400 text-slate-950 shadow-md scale-102'
                  : 'text-indigo-200 hover:text-white hover:bg-white/5'
              }`}
            >
              <Key className="w-4 h-4" />
              <span>{language === 'ar' ? 'سجل التراخيص والأذونات' : 'Clearances Ledger & History'}</span>
              <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-slate-950/20 font-mono font-bold">
                {grants.filter(g => g.status === 'active').length}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-indigo-200">
            <span className="flex items-center gap-1 text-emerald-400 font-bold">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Real-time Firestore Sync
            </span>
            <span>•</span>
            <span className="text-amber-300 font-medium">Instant Operations Hub Alignment</span>
          </div>
        </div>
      </div>

      {/* Global Feedback Banner */}
      {feedbackMsg && (
        <div className={`p-4 rounded-2xl flex items-center justify-between gap-3 text-xs font-semibold animate-fade-in ${
          feedbackMsg.type === 'success'
            ? 'bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
            : 'bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 text-rose-900 dark:text-rose-200'
        }`}>
          <div className="flex items-center gap-2.5">
            {feedbackMsg.type === 'success' ? (
              <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            )}
            <span>{feedbackMsg.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackMsg(null)}
            className="p-1 hover:bg-black/5 rounded-lg text-slate-500 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODE 1: TAB LOCK & UNLOCK MATRIX (THE CORE REQUEST)      */}
      {/* ========================================================= */}
      {activeViewMode === 'matrix' && (
        <div className="space-y-6">
          {/* STEP 1: SELECT TARGET EMPLOYEE CARD */}
          <div className="bg-white dark:bg-slate-900 p-5 sm:p-6 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div className="space-y-1">
                <span className="text-[10px] font-black uppercase tracking-widest text-indigo-600 dark:text-indigo-400 font-mono">
                  STEP 1: SELECT EMPLOYEE PROFILE
                </span>
                <h4 className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  {language === 'ar' ? 'حدد الموظف المراد ضبط أذونات تبويباته' : 'Select Employee to Configure Hub Tabs'}
                </h4>
              </div>

              {/* Quick Profile Chips */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[10px] text-slate-400 font-bold uppercase mr-1">Quick Select:</span>
                {allProfiles.slice(0, 4).map(p => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedEmployeeId(p.id)}
                    className={`px-2.5 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider transition cursor-pointer flex items-center gap-1.5 border ${
                      selectedEmployeeId === p.id
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
                    <span>{p.name.split(' ')[0]} ({p.role})</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
              {/* Employee Select Input */}
              <div className="md:col-span-6 space-y-1">
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {language === 'ar' ? 'الموظف المستهدف' : 'Target Employee Account'}
                </label>
                <select
                  value={selectedEmployeeId}
                  onChange={(e) => setSelectedEmployeeId(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-250 dark:border-slate-700 rounded-2xl text-xs font-bold text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-indigo-500/20"
                >
                  <optgroup label="Special Role Presets">
                    <option value="all_sales">👥 All Sales Representatives (Role: Sales)</option>
                    <option value="all_technician">👥 All Operations Technicians (Role: Technician)</option>
                  </optgroup>
                  <optgroup label="Individual Employee Profiles">
                    {allProfiles.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.name} — [{p.role.toUpperCase()}]{shouldHideEmailForViewer(p.email, p.role, currentUser) ? '' : ` (${p.email})`}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>

              {/* Employee Details & Live Stats Card */}
              <div className="md:col-span-6 bg-slate-50 dark:bg-slate-800/60 p-3 rounded-2xl border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className={`w-8 h-8 rounded-xl ${selectedEmp.avatarColor || 'bg-indigo-600'} text-white font-black text-xs flex items-center justify-center shrink-0`}>
                    {selectedEmp.name.charAt(0)}
                  </div>
                  <div className="truncate">
                    <span className="font-extrabold text-slate-800 dark:text-slate-100 text-xs block leading-tight truncate">
                      {selectedEmp.name}
                    </span>
                    <span className="text-[10px] text-slate-400 font-mono truncate block">
                      {maskEmailForViewer(selectedEmp.email, selectedEmp.role, currentUser, language === 'ar')}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap shrink-0">
                  <span className="px-2.5 py-1 rounded-xl text-[10px] font-black uppercase font-mono bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border border-emerald-300 flex items-center gap-1">
                    <Unlock className="w-3 h-3" />
                    {employeeMatrixStats.unlocked} Unlocked
                  </span>
                  <span className="px-2.5 py-1 rounded-xl text-[10px] font-black uppercase font-mono bg-rose-100 dark:bg-rose-950/80 text-rose-800 dark:text-rose-300 border border-rose-300 flex items-center gap-1">
                    <Lock className="w-3 h-3" />
                    {employeeMatrixStats.locked} Locked
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* STEP 2: TOOLBAR - BATCH ACTIONS & SEARCH */}
          <div className="bg-white dark:bg-slate-900 p-4 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-black uppercase text-slate-400 font-mono mr-1">
                Batch Controls:
              </span>
              
              <button
                type="button"
                onClick={() => handleUnlockAllTabs()}
                className="px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-250 dark:border-emerald-800 text-[10px] font-black uppercase tracking-wider rounded-xl transition cursor-pointer flex items-center gap-1.5"
                title="Unlock all Operations Hub tabs for this employee"
              >
                <Unlock className="w-3.5 h-3.5 text-emerald-600" />
                <span>Unlock All Tabs</span>
              </button>

              <button
                type="button"
                onClick={handleLockRestrictedTabs}
                className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-250 dark:border-rose-800 text-[10px] font-black uppercase tracking-wider rounded-xl transition cursor-pointer flex items-center gap-1.5"
                title="Lock all financial and restricted tabs"
              >
                <Lock className="w-3.5 h-3.5 text-rose-600" />
                <span>Lock Restricted Tabs</span>
              </button>

              <button
                type="button"
                onClick={handleResetToRoleDefaults}
                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-[10px] font-black uppercase tracking-wider rounded-xl transition cursor-pointer flex items-center gap-1.5"
                title="Reset all tabs back to baseline standard role defaults"
              >
                <RotateCw className="w-3.5 h-3.5 text-slate-500" />
                <span>Reset Role Defaults</span>
              </button>
            </div>

            {/* Save Button */}
            <div className="flex items-center gap-3 shrink-0 self-end lg:self-auto">
              {hasUnsavedChanges && (
                <span className="text-[10px] font-black font-mono text-amber-600 animate-pulse flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5" />
                  Unsaved matrix edits
                </span>
              )}

              <button
                type="button"
                onClick={handleSavePermissions}
                disabled={isSavingPermissions}
                className={`px-5 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer flex items-center gap-2 shadow-md active:scale-95 ${
                  hasUnsavedChanges
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white ring-2 ring-emerald-400/40 animate-bounce'
                    : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                }`}
              >
                <Save className="w-4 h-4" />
                <span>{isSavingPermissions ? 'Saving...' : `Save Permissions for ${selectedEmp.name.split(' ')[0]}`}</span>
              </button>
            </div>
          </div>

          {/* Search & Category Filter Pills */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 p-3.5 rounded-3xl border border-slate-200 dark:border-slate-800 text-xs">
            <div className="flex items-center gap-2 flex-1 max-w-sm">
              <div className="relative w-full">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Filter tabs by name or description..."
                  value={matrixSearch}
                  onChange={(e) => setMatrixSearch(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs outline-none"
                />
              </div>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] text-slate-400 font-bold uppercase">Category:</span>
              {[
                { id: 'all', label: 'All Modules' },
                { id: 'Operations & Compliance', label: 'Operations' },
                { id: 'Business & Resources', label: 'Business & Financial' },
                { id: 'Channels & Administration', label: 'Channels' }
              ].map(cat => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setMatrixCategoryFilter(cat.id)}
                  className={`px-2.5 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider transition cursor-pointer ${
                    matrixCategoryFilter === cat.id
                      ? 'bg-slate-900 text-white dark:bg-indigo-600'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-650 dark:text-slate-300 hover:bg-slate-200'
                  }`}
                >
                  {cat.label}
                </button>
              ))}

              <span className="text-[10px] text-slate-400 font-bold uppercase ml-2">Status:</span>
              {[
                { id: 'all', label: 'All' },
                { id: 'unlocked', label: '🔓 Unlocked' },
                { id: 'locked', label: '🔒 Locked' }
              ].map(st => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setMatrixStatusFilter(st.id as any)}
                  className={`px-2.5 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider transition cursor-pointer ${
                    matrixStatusFilter === st.id
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-650 dark:text-slate-300 hover:bg-slate-200'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          </div>

          {/* STEP 3: THE GRANULAR TAB-BY-TAB LOCK & UNLOCK GRID */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredMatrixModules.map(mod => {
              const Icon = mod.icon;
              const rule = employeePermissions[mod.id];
              const defaultStatus = getRoleDefaultPermission(mod.id, selectedEmp.role);
              const eff = getRuleEffectiveStatus(mod.id);
              const isUnlocked = eff.isUnlocked;

              return (
                <div
                  key={mod.id}
                  className={`p-4 rounded-3xl border transition-all flex flex-col justify-between gap-3 shadow-xs ${
                    isUnlocked
                      ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-emerald-300'
                      : 'bg-rose-50/20 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/40 hover:border-rose-300'
                  }`}
                >
                  <div className="space-y-2.5">
                    {/* Header: Icon, Titles & Status Pill */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className={`p-2.5 rounded-2xl ${mod.color} border shadow-2xs`}>
                          <Icon className="w-4 h-4 shrink-0" />
                        </div>
                        <div>
                          <h5 className="text-xs font-black text-slate-800 dark:text-slate-100 leading-tight">
                            {language === 'ar' ? mod.labelAr : mod.label}
                          </h5>
                          <span className="text-[9px] font-mono text-slate-400 block">
                            {mod.id}
                          </span>
                        </div>
                      </div>

                      {/* Effective Status Badge */}
                      <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase font-mono border ${eff.badgeColor} shrink-0`}>
                        {isUnlocked ? `🔓 UNLOCKED` : `🔒 LOCKED`}
                      </span>
                    </div>

                    <p className="text-[10px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                      {mod.description}
                    </p>

                    {/* Role Baseline indicator */}
                    <div className="flex items-center justify-between text-[9px] text-slate-400 border-t border-slate-100 dark:border-slate-800/80 pt-2 font-mono">
                      <span>Role Baseline ({selectedEmp.role}):</span>
                      <span className={`font-bold ${defaultStatus === 'unlocked' ? 'text-emerald-600' : 'text-slate-500'}`}>
                        {defaultStatus === 'unlocked' ? 'Default: Unlocked' : 'Default: Locked'}
                      </span>
                    </div>
                  </div>

                  {/* Interactive Controls Segment */}
                  <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    {/* Primary Lock / Unlock Toggle Buttons */}
                    <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-2xl text-[10px] font-black uppercase">
                      <button
                        type="button"
                        onClick={() => handleSetTabStatus(mod.id, 'unlocked')}
                        className={`py-1.5 rounded-xl transition cursor-pointer flex items-center justify-center gap-1 ${
                          isUnlocked
                            ? 'bg-emerald-600 text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                        }`}
                      >
                        <Unlock className="w-3 h-3" />
                        <span>Unlock</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSetTabStatus(mod.id, 'locked')}
                        className={`py-1.5 rounded-xl transition cursor-pointer flex items-center justify-center gap-1 ${
                          !isUnlocked
                            ? 'bg-rose-600 text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                        }`}
                      >
                        <Lock className="w-3 h-3" />
                        <span>Lock</span>
                      </button>
                    </div>

                    {/* Status Feedback when UNLOCKED */}
                    {isUnlocked && (
                      <div className="p-2 bg-emerald-50 dark:bg-emerald-950/40 rounded-xl border border-emerald-200 dark:border-emerald-900/60 text-[9.5px] text-emerald-800 dark:text-emerald-300 font-medium flex items-center gap-1.5">
                        <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
                        <span>Tab is unlocked and accessible for this employee.</span>
                      </div>
                    )}

                    {/* Notice when LOCKED */}
                    {!isUnlocked && (
                      <div className="p-2 bg-rose-50 dark:bg-rose-950/40 rounded-xl border border-rose-200 dark:border-rose-900/60 text-[9.5px] text-rose-800 dark:text-rose-300 font-medium flex items-center gap-1.5">
                        <Lock className="w-3 h-3 text-rose-500 shrink-0" />
                        <span>Tab is hidden & restricted from this employee.</span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Sticky Bottom Save Bar */}
          {hasUnsavedChanges && (
            <div className="sticky bottom-4 z-30 p-4 bg-slate-900 text-white rounded-3xl border border-slate-700 shadow-2xl flex items-center justify-between gap-4 animate-fade-in">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-amber-400 text-slate-950 rounded-xl font-bold">
                  <AlertCircle className="w-4 h-4" />
                </div>
                <div>
                  <h5 className="text-xs font-black uppercase tracking-wider">Unsaved Matrix Changes</h5>
                  <p className="text-[11px] text-slate-300">
                    You have updated tab locks for {selectedEmp.name}. Apply now to update the employee's Operations Hub.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setHasUnsavedChanges(false)}
                  className="px-3.5 py-2 text-xs font-bold text-slate-400 hover:text-white cursor-pointer"
                >
                  Discard
                </button>
                <button
                  type="button"
                  onClick={handleSavePermissions}
                  disabled={isSavingPermissions}
                  className="px-5 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black uppercase tracking-wider rounded-xl transition cursor-pointer flex items-center gap-1.5 shadow-md active:scale-95"
                >
                  <Save className="w-4 h-4" />
                  <span>{isSavingPermissions ? 'Saving...' : 'Apply & Save Permissions'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================= */}
      {/* MODE 2: CLEARANCES LEDGER & AUDIT HISTORY                */}
      {/* ========================================================= */}
      {activeViewMode === 'ledger' && (
        <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div>
              <h4 className="text-sm font-black uppercase tracking-wider text-slate-800 dark:text-slate-100 flex items-center gap-2">
                <Key className="w-4 h-4 text-amber-500" />
                {language === 'ar' ? 'سجل تراخيص وأذونات التبويبات النشطة' : 'Operations Hub Active Clearances Ledger'}
              </h4>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Audit history of all individual clearances granted, countdown timers, and revocation controls.
              </p>
            </div>

            {/* Filter pills */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {[
                { id: 'all', label: 'All Grants' },
                { id: 'active', label: 'Active' },
                { id: 'expired', label: 'Expired' },
                { id: 'revoked', label: 'Revoked' }
              ].map(f => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStatusFilter(f.id as any)}
                  className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition cursor-pointer ${
                    statusFilter === f.id
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-650 dark:text-slate-300 hover:bg-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* Search bar */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search grants by employee name, email, tab, or role..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl text-xs outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          {/* Grants list table / cards */}
          {loading ? (
            <div className="py-12 text-center text-slate-400 space-y-2">
              <RotateCw className="w-6 h-6 animate-spin mx-auto text-indigo-500" />
              <p className="text-xs font-mono">Synchronizing clearance records with cloud database...</p>
            </div>
          ) : filteredGrants.length === 0 ? (
            <div className="py-12 text-center text-slate-400 space-y-2 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-3xl">
              <Key className="w-8 h-8 mx-auto text-slate-300" />
              <p className="text-xs font-bold text-slate-600 dark:text-slate-300">No grant records found</p>
              <p className="text-[11px] text-slate-400">Use the Tab Lock & Unlock Matrix tab to grant clearances to staff members.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredGrants.map(grant => {
                const statusMeta = getGrantStatus(grant);
                const tabMeta = OPERATIONS_HUB_MODULES.find(m => m.id === grant.tab);
                const Icon = tabMeta ? tabMeta.icon : Key;

                return (
                  <div
                    key={grant.id}
                    className="p-4 bg-slate-50/70 dark:bg-slate-800/40 rounded-2xl border border-slate-200/80 dark:border-slate-750 flex flex-col md:flex-row md:items-center justify-between gap-4 transition hover:bg-slate-100/70"
                  >
                    <div className="flex items-start gap-3">
                      <div className="p-2.5 bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 rounded-xl shadow-xs border border-slate-200 dark:border-slate-650 shrink-0 mt-0.5">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-extrabold text-xs text-slate-900 dark:text-slate-100">
                            {grant.tabLabel || grant.tab}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-[9px] font-mono font-black uppercase border ${statusMeta.color}`}>
                            {statusMeta.label}
                          </span>
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-300 font-mono">
                            {grant.accessType}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-400 flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {grant.employeeName}
                          </span>
                          <span>•</span>
                          <span className="font-mono text-slate-400">
                            {maskEmailForViewer(grant.employeeEmail, grant.employeeRole, currentUser, language === 'ar')}
                          </span>
                          <span>•</span>
                          <span className="uppercase text-[9px] px-1 rounded bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-bold">
                            {grant.employeeRole}
                          </span>
                        </div>
                        {grant.reason && (
                          <p className="text-[10px] text-slate-500 italic">
                            "{grant.reason}"
                          </p>
                        )}
                        <span className="text-[9px] text-slate-400 font-mono block">
                          Granted by: {grant.grantedBy} ({new Date(grant.grantedAt).toLocaleDateString()})
                        </span>
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-2 self-end md:self-auto shrink-0">
                      {grant.status === 'active' && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setExtendingGrant(grant);
                              setExtendDays(10);
                              setExtendToPermanent(false);
                            }}
                            className="px-3 py-1.5 bg-white dark:bg-slate-700 hover:bg-slate-100 text-indigo-600 dark:text-indigo-300 border border-slate-200 dark:border-slate-650 rounded-xl text-[10px] font-black uppercase tracking-wider transition cursor-pointer flex items-center gap-1 shadow-2xs"
                            title="Extend access duration"
                          >
                            <Clock className="w-3 h-3" />
                            <span>Extend</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleRevokeGrant(grant)}
                            className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl text-[10px] font-black uppercase tracking-wider transition cursor-pointer flex items-center gap-1"
                            title="Revoke access immediately"
                          >
                            <X className="w-3 h-3" />
                            <span>Revoke</span>
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => handleDeleteGrant(grant.id!, grant.employeeName)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition cursor-pointer"
                        title="Delete log record"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* EXTEND DURATION MODAL */}
      {extendingGrant && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 max-w-md w-full space-y-5 shadow-2xl animate-fade-in text-left">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-500" />
                <h4 className="text-sm font-black uppercase tracking-wider text-slate-800 dark:text-slate-100">
                  Extend Tab Clearance
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setExtendingGrant(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                {extendingGrant.tabLabel}
              </span>
              <span className="text-[11px] text-slate-400 block font-mono">
                Employee: {extendingGrant.employeeName} ({maskEmailForViewer(extendingGrant.employeeEmail, extendingGrant.employeeRole, currentUser, language === 'ar')})
              </span>
            </div>

            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setExtendToPermanent(false)}
                  className={`flex-1 py-2 rounded-xl text-xs font-black uppercase tracking-wider border cursor-pointer ${
                    !extendToPermanent
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                      : 'bg-slate-50 text-slate-600 border-slate-200'
                  }`}
                >
                  Add More Days
                </button>
                <button
                  type="button"
                  onClick={() => setExtendToPermanent(true)}
                  className={`flex-1 py-2 rounded-xl text-xs font-black uppercase tracking-wider border cursor-pointer ${
                    extendToPermanent
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                      : 'bg-slate-50 text-slate-600 border-slate-200'
                  }`}
                >
                  Make Permanent
                </button>
              </div>

              {!extendToPermanent && (
                <div className="space-y-2">
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-400">
                    Extension Duration:
                  </label>
                  <div className="grid grid-cols-4 gap-2">
                    {[5, 10, 15, 30].map(d => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setExtendDays(d)}
                        className={`py-2 rounded-xl text-xs font-mono font-black border cursor-pointer ${
                          extendDays === d
                            ? 'bg-amber-400 text-slate-950 border-amber-500'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        +{d} Days
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setExtendingGrant(null)}
                className="px-4 py-2 text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmExtend}
                className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer shadow-md"
              >
                Save Extension
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MANDATORY SECURITY VERIFICATION MODAL                     */}
      {/* ========================================================= */}
      {isPasswordModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white dark:bg-slate-900 border-2 border-indigo-500/40 rounded-3xl p-6 sm:p-7 max-w-md w-full shadow-2xl space-y-5 animate-scale-in text-left">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-indigo-50 dark:bg-indigo-950/70 border border-indigo-200 dark:border-indigo-800 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
                    {language === 'ar' ? 'التحقق الأمني لإدارة الصلاحيات' : 'Administrator Verification'}
                  </h3>
                  <span className="text-[10px] text-slate-400 font-mono block">
                    {language === 'ar' ? 'مطلوب كلمة مرور المالك أو مسؤول IT' : 'Owner / IT Account Password Required'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsPasswordModalOpen(false);
                  setPasswordError(null);
                }}
                className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <p className="text-xs text-slate-600 dark:text-slate-300 font-medium leading-relaxed">
                {pendingActionTitle || (language === 'ar' ? 'يرجى تأكيد هويتك لحفظ وتثبيت صلاحيات الموظف' : 'Please verify your identity to apply and lock in employee access.')}
              </p>
              <p className="text-[11px] text-slate-400 dark:text-slate-400">
                {language === 'ar'
                  ? 'لحماية النظام ومنع أي منح عشوائي، يجب إدخال كلمة مرور أو رمز المرور الخاص بحساب المالك (Ahmed Hussein) أو مدير تقنية المعلومات (IT).'
                  : 'To enforce strict system access and prevent unauthorized access expansion, input your Owner or IT Manager app password/passcode.'}
              </p>
            </div>

            <form onSubmit={handleConfirmPassword} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-[11px] font-black uppercase tracking-wider text-slate-700 dark:text-slate-300 block">
                  {language === 'ar' ? 'كلمة المرور أو رمز المرور (Passcode):' : 'App Password or Passcode:'}
                </label>
                <div className="relative">
                  <input
                    type={showAdminPassword ? 'text' : 'password'}
                    value={adminPasswordInput}
                    onChange={(e) => {
                      setAdminPasswordInput(e.target.value);
                      setPasswordError(null);
                    }}
                    placeholder={language === 'ar' ? 'أدخل كلمة مرور الحساب...' : 'Enter your account password or passcode...'}
                    className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-xs font-mono outline-none focus:border-indigo-500 text-slate-900 dark:text-white"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => setShowAdminPassword(!showAdminPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 cursor-pointer"
                  >
                    {showAdminPassword ? <Lock className="w-4 h-4 text-indigo-500" /> : <Unlock className="w-4 h-4" />}
                  </button>
                </div>
                {passwordError && (
                  <p className="text-[11px] font-bold text-rose-500 flex items-center gap-1 mt-1 animate-fade-in">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{passwordError}</span>
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setIsPasswordModalOpen(false);
                    setPasswordError(null);
                  }}
                  className="px-4 py-2 text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  {language === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isVerifying || !adminPasswordInput.trim()}
                  className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer shadow-md flex items-center gap-2"
                >
                  {isVerifying ? (
                    <>
                      <RotateCw className="w-3.5 h-3.5 animate-spin" />
                      <span>{language === 'ar' ? 'جارٍ التحقق...' : 'Verifying...'}</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>{language === 'ar' ? 'تأكيد وحفظ الصلاحيات' : 'Verify & Commit Access'}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
