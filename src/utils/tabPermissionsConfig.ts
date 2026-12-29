import {
  BarChart3,
  Camera,
  CalendarCheck2,
  CheckSquare,
  ClipboardList,
  CreditCard,
  Crown,
  FileSpreadsheet,
  History,
  Key,
  Layers,
  Mail,
  MessageSquare,
  Navigation,
  Route,
  Calendar,
  Shield,
  ShoppingCart,
  Sparkles,
  Split,
  TrendingUp,
  User,
  Wallet,
} from 'lucide-react';
import { canViewClientVisitTracker } from './roleUtils';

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
    id: 'monthly_summary',
    label: 'Owner Dashboard',
    labelAr: 'لوحة المالك',
    category: 'Operations & Compliance',
    categoryAr: 'العمليات والامتثال',
    icon: BarChart3,
    color: 'text-teal-600 bg-teal-50 dark:bg-teal-950/40 border-teal-200 dark:border-teal-800',
    description: 'Administrator monthly summary dashboard for the owner only.',
  },
  {
    id: 'daily_tasks',
    label: 'Daily Tasks',
    labelAr: 'المهام اليومية',
    category: 'Operations & Compliance',
    categoryAr: 'العمليات والامتثال',
    icon: CheckSquare,
    color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800',
    description: 'In-app daily task manager with reminders and off-app push alerts.',
  },
  {
    id: 'route_schedule_ops',
    label: 'Route & Schedule Ops',
    labelAr: 'ترتيب المسارات والجدولة',
    category: 'Operations & Compliance',
    categoryAr: 'العمليات والامتثال',
    icon: Route,
    color: 'text-amber-600 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800',
    description: 'Real-time client request management and field route optimization.',
  },
  {
    id: 'contracts',
    label: 'Contracts Desk',
    labelAr: 'مكتب العقود',
    category: 'Operations & Compliance',
    categoryAr: 'العمليات والامتثال',
    icon: ClipboardList,
    color: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800',
    description: 'Client contracts, SLA pricing, visit frequency management.',
  },
  {
    id: 'client_cards',
    label: 'Client Cards (A7)',
    labelAr: 'بطاقات العملاء',
    category: 'Operations & Compliance',
    categoryAr: 'العمليات والامتثال',
    icon: Key,
    color: 'text-amber-600 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800',
    description: 'Client credentials, passcodes, and direct portal access cards.',
  },
  {
    id: 'schedules',
    label: 'Schedules Window',
    labelAr: 'الجدولة الزمنية',
    category: 'Operations & Compliance',
    categoryAr: 'العمليات والامتثال',
    icon: Calendar,
    color: 'text-blue-600 bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800',
    description: '30-day forecast calendar, visit rescheduling, technician assignments.',
  },
  {
    id: 'visit_tracker',
    label: 'Client Visit Tracker',
    labelAr: 'متابعة زيارات العملاء',
    category: 'Operations & Compliance',
    categoryAr: 'العمليات والامتثال',
    icon: CalendarCheck2,
    color: 'text-teal-600 bg-teal-50 dark:bg-teal-950/40 border-teal-200 dark:border-teal-800',
    description: 'Operations Manager, Manager & Owner tracker of logged vs remaining visits per client and previous months.',
  },
  {
    id: 'trip',
    label: 'TRIP GPS',
    labelAr: 'رحلة العمليات',
    category: 'Operations & Compliance',
    categoryAr: 'العمليات والامتثال',
    icon: Navigation,
    color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800',
    description: 'Live field navigation, GPS coordinates, and arrival tracking.',
  },
  {
    id: 'photo_audit',
    label: 'GPS Photo Audit',
    labelAr: 'تدقيق صور GPS',
    category: 'Operations & Compliance',
    categoryAr: 'العمليات والامتثال',
    icon: Camera,
    color: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800',
    description: 'Before & after service photos with embedded GPS metadata.',
  },
  {
    id: 'archive',
    label: 'Compliance Archive',
    labelAr: 'أرشيف الامتثال',
    category: 'Operations & Compliance',
    categoryAr: 'العمليات والامتثال',
    icon: History,
    color: 'text-slate-600 bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800',
    description: 'Municipality compliance certificates, logs, and historical signed receipts.',
  },
  {
    id: 'email_backup',
    label: 'Email Backup & Recovery',
    labelAr: 'النسخ الاحتياطي للبريد والاستعادة',
    category: 'Operations & Compliance',
    categoryAr: 'العمليات والامتثال',
    icon: Mail,
    color: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800',
    description: 'Archive PDF invoices, compliance certificates, photos, and full DB JSON recovery snapshots to personal email.',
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
    description: 'Consumables, vendor invoices, purchase receipts and inventory.',
  },
  {
    id: 'accounting',
    label: 'Accounting Desk',
    labelAr: 'الحسابات والفواتير',
    category: 'Business & Resources',
    categoryAr: 'الأعمال والموارد',
    icon: CreditCard,
    color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800',
    description: 'Invoices ledger, VAT tracking, client billing statements.',
  },
  {
    id: 'sales_desk',
    label: 'Sales Suite',
    labelAr: 'المبيعات والعملاء',
    category: 'Business & Resources',
    categoryAr: 'الأعمال والموارد',
    icon: TrendingUp,
    color: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800',
    description: 'Lead pipeline, quotation tracking, and sales call analysis.',
  },
  {
    id: 'income_split',
    label: 'Income Split & Bills',
    labelAr: 'تقسيم الدخل والمصروفات',
    category: 'Business & Resources',
    categoryAr: 'الأعمال والموارد',
    icon: Split,
    color: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800',
    description: 'Client profit distribution, telecom & fuel expense allocations.',
  },
  {
    id: 'financial_obligations',
    label: 'Obligations, Profit & Payroll',
    labelAr: 'الالتزامات والأرباح والرواتب',
    category: 'Business & Resources',
    categoryAr: 'الأعمال والموارد',
    icon: Wallet,
    color: 'text-teal-600 bg-teal-50 dark:bg-teal-950/40 border-teal-200 dark:border-teal-800',
    description: 'Owner & Manager planner for future financial obligations, profit summary, and employee salaries.',
  },
  {
    id: 'templates',
    label: 'Template Studio',
    labelAr: 'أستوديو القوالب',
    category: 'Business & Resources',
    categoryAr: 'الأعمال والموارد',
    icon: Sparkles,
    color: 'text-purple-600 bg-purple-50 dark:bg-purple-950/40 border-purple-200 dark:border-purple-800',
    description: 'Document templates for agreements, quotes, and reports.',
  },
  {
    id: 'logistics',
    label: 'Logistics',
    labelAr: 'اللوجستيات والأسطول',
    category: 'Business & Resources',
    categoryAr: 'الأعمال والموارد',
    icon: Layers,
    color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800',
    description: 'Fleet management, vehicle checklists, and equipment inspection.',
  },
  {
    id: 'owner_payment_schedule',
    label: 'Owner Payment Schedule Desk',
    labelAr: 'جدولة دفعات العملاء (للمالك)',
    category: 'Business & Resources',
    categoryAr: 'الأعمال والموارد',
    icon: Crown,
    color: 'text-amber-600 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800',
    description: 'Executive payment cycle schedules, client payment window tracking.',
  },
  {
    id: 'reports_vat_export',
    label: 'Reports & VAT Export Center',
    labelAr: 'مركز تصدير التقارير والضريبة',
    category: 'Business & Resources',
    categoryAr: 'الأعمال والموارد',
    icon: FileSpreadsheet,
    color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800',
    description: 'Download and export official company reports, PDFs, Excel ledgers, and UAE FTA VAT201 filings.',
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
    description: 'Client WhatsApp notification center and direct communication logs.',
  },
  {
    id: 'messages',
    label: 'Messages & Team Chat',
    labelAr: 'الرسائل والمحادثات',
    category: 'Channels & Administration',
    categoryAr: 'القنوات والإدارة',
    icon: MessageSquare,
    color: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800',
    description: 'Direct messaging channels between technicians and office managers.',
  },
  {
    id: 'profile_settings',
    label: 'Profile & Settings',
    labelAr: 'الملف الشخصي والإعدادات',
    category: 'Channels & Administration',
    categoryAr: 'القنوات والإدارة',
    icon: User,
    color: 'text-purple-600 bg-purple-50 dark:bg-purple-950/40 border-purple-200 dark:border-purple-800',
    description: 'User avatar, password, interface language and security preferences.',
  },
  {
    id: 'it_desk',
    label: 'IT Admin Desk',
    labelAr: 'إدارة تقنية المعلومات',
    category: 'Channels & Administration',
    categoryAr: 'القنوات والإدارة',
    icon: Shield,
    color: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800',
    description: 'Access governance, tab lock matrix, and system security controls.',
  },
];

export const getRoleDefaultPermission = (tabId: string, role: string): 'unlocked' | 'locked' => {
  const normRole = (role || '').toLowerCase();

  // Strictly owner-only administrator dashboard
  if (tabId === 'monthly_summary' || tabId === 'owner_payment_schedule') {
    return normRole === 'owner' ? 'unlocked' : 'locked';
  }

  // Strictly owner & manager financial obligations, profit summary, and salaries desk
  if (tabId === 'financial_obligations') {
    return ['owner', 'manager'].includes(normRole) ? 'unlocked' : 'locked';
  }

  // Strictly operations manager, manager & owner client visit tracker
  if (tabId === 'visit_tracker') {
    return canViewClientVisitTracker(normRole) ? 'unlocked' : 'locked';
  }

  if (normRole === 'owner' || normRole === 'admin') return 'unlocked';

  if (tabId === 'it_desk') {
    return ['owner', 'it', 'admin'].includes(normRole) ? 'unlocked' : 'locked';
  }

  if (tabId === 'reports_vat_export' || tabId === 'email_backup') {
    return ['owner', 'admin'].includes(normRole) ? 'unlocked' : 'locked';
  }

  if (tabId === 'accounting' || tabId === 'income_split' || tabId === 'expenses') {
    return ['owner', 'manager', 'accountant'].includes(normRole) ? 'unlocked' : 'locked';
  }

  if (tabId === 'sales_desk') {
    return ['owner', 'manager', 'sales', 'accountant'].includes(normRole) ? 'unlocked' : 'locked';
  }

  return 'unlocked';
};
