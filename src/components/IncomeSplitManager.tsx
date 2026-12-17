import React, { useState, useEffect, useMemo } from 'react';
import { WingiInlineLoader } from './WingiLoader';
import SaveActionButton, { AnimatedCheckmark } from './SaveActionButton';
import { 
  Split, 
  DollarSign, 
  Plus, 
  Trash2, 
  Edit3, 
  CheckCircle2, 
  Clock, 
  AlertTriangle, 
  Building2, 
  Wifi, 
  Zap, 
  Truck, 
  Wrench, 
  ShieldCheck, 
  Search, 
  Filter, 
  TrendingUp, 
  TrendingDown, 
  PieChart, 
  Layers, 
  Calendar, 
  FileText, 
  ArrowRight, 
  Check, 
  X, 
  RefreshCw, 
  Sparkles, 
  Receipt,
  Eye,
  EyeOff,
  UserCheck,
  ChevronDown,
  Download,
  Printer,
  Lock,
  Unlock,
  CreditCard,
  Tag,
  ArrowUpRight,
  ExternalLink
} from 'lucide-react';
import { db, collection, onSnapshot, addDoc, doc, deleteDoc, updateDoc } from '../firebase';
import { Client, ClientAllocation, ExpenseCategory, UserProfile, BillingRecord } from '../types';
import { useLanguage } from '../utils/LanguageContext';
import { canViewFinancials, formatMoney } from '../utils/roleUtils';
import { compareClientsByPaymentPeriod, formatPaymentPeriodDisplay, isClientPaidUpfrontForCurrentPeriod } from '../utils/paymentScheduleUtils';
import { requestPasswordDeletion } from '../utils/passwordConfirmService';
import { showAppToast } from '../utils/appToast';

interface IncomeSplitManagerProps {
  clients: Client[];
  billingRecords?: BillingRecord[];
  currentUser: UserProfile;
}

const DEFAULT_CATEGORIES: { id: ExpenseCategory; nameEn: string; nameAr: string; icon: any; color: string; bgBadge: string }[] = [
  { id: 'wifi_telecom', nameEn: 'WiFi & Telecommunications', nameAr: 'فواتير الإنترنت والاتصالات', icon: Wifi, color: 'text-sky-500 bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800', bgBadge: 'bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-200 dark:border-sky-800' },
  { id: 'utilities', nameEn: 'DEWA / Utilities & Water', nameAr: 'الكهرباء والماء والخدمات', icon: Zap, color: 'text-amber-500 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800', bgBadge: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800' },
  { id: 'fleet_fuel', nameEn: 'Fleet Fuel & Diesel', nameAr: 'وقود وديزل أسطول الصهاريج', icon: Truck, color: 'text-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800', bgBadge: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800' },
  { id: 'equipment_tools', nameEn: 'Suction Equipment & Tools', nameAr: 'معدات الشفط والصيانة', icon: Wrench, color: 'text-indigo-500 bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800', bgBadge: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-200 dark:border-indigo-800' },
  { id: 'cleaning_chemicals', nameEn: 'Chemicals & Bio-Degreasers', nameAr: 'المواد الكيميائية ومذيبات الشحوم', icon: ShieldCheck, color: 'text-cyan-500 bg-cyan-50 dark:bg-cyan-950/40 border-cyan-200 dark:border-cyan-800', bgBadge: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-cyan-200 dark:border-cyan-800' },
  { id: 'maintenance_repairs', nameEn: 'Tanker & Pump Repairs & Spares', nameAr: 'صيانة الصهاريج وقطع الغيار', icon: Wrench, color: 'text-rose-500 bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800', bgBadge: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-800' },
  { id: 'staff_payroll', nameEn: 'Driver & Crew Allowances', nameAr: 'بدلات ورواتب السائقين والعمال', icon: UserCheck, color: 'text-purple-500 bg-purple-50 dark:bg-purple-950/40 border-purple-200 dark:border-purple-800', bgBadge: 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-200 dark:border-purple-800' },
  { id: 'government_permits', nameEn: 'Municipality & Waste Disposal Permits', nameAr: 'تصاريح وتفريغ النفايات والبلدية', icon: FileText, color: 'text-teal-500 bg-teal-50 dark:bg-teal-950/40 border-teal-200 dark:border-teal-800', bgBadge: 'bg-teal-500/10 text-teal-600 dark:text-teal-400 border-teal-200 dark:border-teal-800' },
  { id: 'office_rent', nameEn: 'Office & Facility Rent', nameAr: 'إيجار المكتب والمنشأة', icon: Building2, color: 'text-blue-500 bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800', bgBadge: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-200 dark:border-blue-800' },
  { id: 'miscellaneous', nameEn: 'General Administrative & Misc', nameAr: 'مصروفات إدارية وتشغيلية عامة', icon: Layers, color: 'text-slate-500 bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800', bgBadge: 'bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800' },
];

const PRESET_EXPENSE_TEMPLATES = [
  { targetPurpose: 'Etisalat High-Speed WiFi & Telecom Bill', category: 'wifi_telecom' as ExpenseCategory, defaultAmount: 389 },
  { targetPurpose: 'Fleet Diesel Pool (Suction Tankers)', category: 'fleet_fuel' as ExpenseCategory, defaultAmount: 450 },
  { targetPurpose: 'DEWA Office & Workshop Utilities', category: 'utilities' as ExpenseCategory, defaultAmount: 520 },
  { targetPurpose: 'Enzymatic Bio-Degreaser Chemical Drum Batch', category: 'cleaning_chemicals' as ExpenseCategory, defaultAmount: 320 },
  { targetPurpose: 'Suction Vacuum Hose Replacement & Clamps', category: 'equipment_tools' as ExpenseCategory, defaultAmount: 280 },
  { targetPurpose: 'Quarterly Municipality Hazardous Waste Disposal Permit', category: 'government_permits' as ExpenseCategory, defaultAmount: 600 },
];

export function IncomeSplitManager({ clients, billingRecords = [], currentUser }: IncomeSplitManagerProps) {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const isRtl = isAr;

  // Main Page Tabs: Tab 1 = Income Split, Tab 2 = Expenses Taken from Clients
  const [activeMainPageTab, setActiveMainPageTab] = useState<'income_split' | 'client_expenses'>('income_split');

  // Client availability filter inside Income Split tab
  // 'available': clients who haven't paid their bill yet (money not used, available for allocation)
  // 'paid_used': clients whose bill was paid in accounting (funds used)
  // 'all': all clients
  const [clientAvailabilityFilter, setClientAvailabilityFilter] = useState<'available' | 'paid_used' | 'all'>('available');

  // Expense Taken View Sub-mode
  const [expensesViewMode, setExpensesViewMode] = useState<'grouped_by_client' | 'detailed_ledger'>('grouped_by_client');

  // Firestore & Allocations State
  const [allocations, setAllocations] = useState<ClientAllocation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasPermissionError, setHasPermissionError] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  // Filters for Allocations / Expenses
  const [selectedClientId, setSelectedClientId] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBillingMonth, setSelectedBillingMonth] = useState<string>('all');

  // Privacy: Reveal or Hide numerical figures
  const [revealRevenues, setRevealRevenues] = useState(true);

  // Modal State for Add / Edit
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingAllocation, setEditingAllocation] = useState<ClientAllocation | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Form Fields
  const [formClientId, setFormClientId] = useState('');
  const [formCategory, setFormCategory] = useState<ExpenseCategory>('wifi_telecom');
  const [formTargetPurpose, setFormTargetPurpose] = useState('');
  const [formAllocatedAmount, setFormAllocatedAmount] = useState('');
  const [formActualExpenseAmount, setFormActualExpenseAmount] = useState('');
  const [formBillingMonth, setFormBillingMonth] = useState('');
  const [formStatus, setFormStatus] = useState<ClientAllocation['status']>('planned');
  const [formDueDate, setFormDueDate] = useState('');
  const [formPaidDate, setFormPaidDate] = useState('');
  const [formReceiptNumber, setFormReceiptNumber] = useState('');
  const [formNotes, setFormNotes] = useState('');

  // 1. Sync Allocations from Firestore with LocalStorage cache fallback
  useEffect(() => {
    setIsLoading(true);

    try {
      const cached = localStorage.getItem('grease_trap_financial_allocations');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) {
          setAllocations(parsed);
        }
      }
    } catch (e) {
      // ignore
    }

    const collRef = collection(db, 'financial_allocations');
    const unsubscribe = onSnapshot(
      collRef,
      (snapshot) => {
        const list: ClientAllocation[] = [];
        snapshot.forEach((d) => {
          list.push({ id: d.id, ...(d.data() as Omit<ClientAllocation, 'id'>) });
        });
        setAllocations(list);
        setHasPermissionError(false);
        setIsLoading(false);
        try {
          localStorage.setItem('grease_trap_financial_allocations', JSON.stringify(list));
        } catch (e) {
          // ignore
        }
      },
      (error) => {
        console.warn('Allocations sync notice:', error.message || error);
        setHasPermissionError(true);
        setIsLoading(false);
      }
    );

    return () => unsubscribe();
  }, []);

  // Client Display Name Helper
  const getClientDisplayName = (clientId: string) => {
    const found = clients.find(c => c.id === clientId);
    if (!found) return isAr ? 'عميل غير معروف' : 'Unknown Client';
    const code = found.clientUniqueCode || found.id;
    const name = (isAr && found.nameAr) ? found.nameAr : found.name;
    return `#${code} - ${name}`;
  };

  const getClientMonthlyRevenue = (client: Client): number => {
    const price = Number(client.pricePerClean || 0);
    const freq = Number(client.frequency || 1);
    return price * freq;
  };

  // Helper to determine whether a client has paid their bill in Accounting
  // When a client pays their bill in Accounting, money has been used,
  // so they are marked as 'isPaidAndUsed = true' and excluded from available splits.
  const getClientAccountingStatus = (clientId?: string) => {
    const clientObj = clients.find(c => c.id === clientId);
    const upfrontStatus = clientObj 
      ? isClientPaidUpfrontForCurrentPeriod(clientObj) 
      : { isPrepaid: false, monthsPaid: 0, paidThroughDate: undefined as string | undefined, remainingDays: 0, labelEn: '', labelAr: '', monthlyRevenue: 0 };

    // If client paid upfront for multiple months covering the current date:
    if (upfrontStatus.isPrepaid) {
      return {
        isPaidAndUsed: true,
        isUpfrontPrepaid: true,
        upfrontDetails: upfrontStatus,
        paidInvoicesCount: 1,
        unpaidInvoicesCount: 0,
        totalPaid: clientObj?.lastPaymentAmount || 0,
        totalDue: 0,
      };
    }

    if (!clientId || !billingRecords || billingRecords.length === 0) {
      return {
        isPaidAndUsed: false,
        isUpfrontPrepaid: false,
        upfrontDetails: upfrontStatus,
        paidInvoicesCount: 0,
        unpaidInvoicesCount: 0,
        totalPaid: 0,
        totalDue: 0,
      };
    }

    const clientRecords = billingRecords.filter(r => r.clientId === clientId);
    if (clientRecords.length === 0) {
      return {
        isPaidAndUsed: false,
        isUpfrontPrepaid: false,
        upfrontDetails: upfrontStatus,
        paidInvoicesCount: 0,
        unpaidInvoicesCount: 0,
        totalPaid: 0,
        totalDue: 0,
      };
    }

    const paidRecords = clientRecords.filter(
      r => r.status === 'paid' || (Number(r.amountPaid) > 0 && Number(r.amountPaid) >= Number(r.amountDue))
    );
    const unpaidRecords = clientRecords.filter(
      r => r.status === 'unpaid' || r.status === 'late' || (Number(r.amountDue) > Number(r.amountPaid))
    );

    const totalPaid = clientRecords.reduce((sum, r) => sum + (Number(r.amountPaid) || 0), 0);
    const totalDue = clientRecords.reduce((sum, r) => sum + (Number(r.amountDue) || 0), 0);

    // If client has paid invoices and no outstanding unpaid invoices, OR total paid covers total due:
    const isPaidAndUsed = paidRecords.length > 0 && (unpaidRecords.length === 0 || totalPaid >= totalDue);

    return {
      isPaidAndUsed,
      isUpfrontPrepaid: false,
      upfrontDetails: upfrontStatus,
      paidInvoicesCount: paidRecords.length,
      unpaidInvoicesCount: unpaidRecords.length,
      totalPaid,
      totalDue,
    };
  };

  // Filter clients into Available vs Paid & Used, sorted by Payment Period (1st of month first)
  const availableClients = useMemo(() => {
    return [...clients]
      .filter(c => !getClientAccountingStatus(c.id).isPaidAndUsed)
      .sort(compareClientsByPaymentPeriod);
  }, [clients, billingRecords]);

  const paidAndUsedClients = useMemo(() => {
    return [...clients]
      .filter(c => getClientAccountingStatus(c.id).isPaidAndUsed)
      .sort(compareClientsByPaymentPeriod);
  }, [clients, billingRecords]);

  // Clients to show in Client Revenue Designation cards based on filter, sorted by Payment Period
  const displayedClientsForSplit = useMemo(() => {
    if (clientAvailabilityFilter === 'available') return availableClients;
    if (clientAvailabilityFilter === 'paid_used') return paidAndUsedClients;
    return [...clients].sort(compareClientsByPaymentPeriod);
  }, [clientAvailabilityFilter, availableClients, paidAndUsedClients, clients]);

  // Pre-seed sample allocations for intuitive first experience
  const handleSeedDefaults = async () => {
    if (clients.length === 0) return;
    setIsSubmitting(true);
    try {
      // Pick available client first if possible
      const candidateList = availableClients.length > 0 ? availableClients : clients;
      const client118 = candidateList.find(c => (c.clientUniqueCode && c.clientUniqueCode.includes('118')) || (c.id && c.id.includes('118'))) || candidateList[0];
      const clientOther = candidateList.length > 1 ? candidateList[1] : candidateList[0];

      const currentMonth = new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

      const sampleAllocations: Omit<ClientAllocation, 'id'>[] = [
        {
          clientId: client118.id || 'client_1',
          clientName: (isAr && client118.nameAr) ? client118.nameAr : client118.name,
          clientCode: client118.clientUniqueCode || '118',
          category: 'wifi_telecom',
          targetPurpose: isAr ? 'فاتورة إنترنت واتصالات اتصالات (مكتب العمليات)' : 'Etisalat WiFi & Telecom Bill (Operations HQ)',
          allocatedAmount: 389,
          actualExpenseAmount: 389,
          billingMonth: currentMonth,
          status: 'paid',
          dueDate: new Date().toISOString().split('T')[0],
          paidDate: new Date().toISOString().split('T')[0],
          receiptNumber: 'ETISALAT-INV-99201',
          notes: isAr ? 'تم تخصيص دفعة هذا العميل لسداد باقة ألياف اتصالات فائقة السرعة' : "Designated from Client 118's monthly fee for high-speed fiber internet.",
          assignedBy: currentUser.name,
          createdAt: new Date().toISOString(),
        },
        {
          clientId: client118.id || 'client_1',
          clientName: (isAr && client118.nameAr) ? client118.nameAr : client118.name,
          clientCode: client118.clientUniqueCode || '118',
          category: 'fleet_fuel',
          targetPurpose: isAr ? 'مخصص ديزل صهريج الشفط رقم 3' : 'Suction Tanker #3 Diesel Fuel Allocation',
          allocatedAmount: 450,
          actualExpenseAmount: 420,
          billingMonth: currentMonth,
          status: 'paid',
          dueDate: new Date().toISOString().split('T')[0],
          paidDate: new Date().toISOString().split('T')[0],
          receiptNumber: 'ADNOC-DIESEL-4481',
          notes: isAr ? 'مخصص وقود المسار الميداني لصهاريج الخدمة' : 'Covering dispatch operations route fuel for this site cluster.',
          assignedBy: currentUser.name,
          createdAt: new Date().toISOString(),
        },
        {
          clientId: clientOther.id || 'client_2',
          clientName: (isAr && clientOther.nameAr) ? clientOther.nameAr : clientOther.name,
          clientCode: clientOther.clientUniqueCode || '102',
          category: 'utilities',
          targetPurpose: isAr ? 'فاتورة الكهرباء والمياه لمستودع تخزين المعدات' : 'DEWA Warehouse Power & Water Bill',
          allocatedAmount: 520,
          actualExpenseAmount: 0,
          billingMonth: currentMonth,
          status: 'pending',
          dueDate: new Date(Date.now() + 86400000 * 7).toISOString().split('T')[0],
          notes: isAr ? 'مستحقة في نهاية الأسبوع' : 'Scheduled for payment end of week.',
          assignedBy: currentUser.name,
          createdAt: new Date().toISOString(),
        }
      ];

      for (const item of sampleAllocations) {
        await addDoc(collection(db, 'financial_allocations'), item);
      }
      const seedMsg = isAr ? 'تم إنشاء أمثلة تخصيص النفقات بنجاح!' : 'Sample expense allocations generated successfully!';
      setFeedbackMessage({ text: seedMsg, type: 'success' });
      showAppToast(seedMsg, 'success');
      setTimeout(() => setFeedbackMessage(null), 4000);
    } catch (e) {
      console.error('Error seeding allocations:', e);
      showAppToast(isAr ? 'حدث خطأ أثناء تحميل الأمثلة.' : 'Failed to load sample allocations.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenAddModal = (clientId?: string) => {
    setEditingAllocation(null);
    // Prefer passed clientId if available, else first available client, else first client
    const targetClient = clientId || (availableClients[0]?.id || clients[0]?.id || '');
    setFormClientId(targetClient);
    setFormCategory('wifi_telecom');
    setFormTargetPurpose('WiFi / Internet Bill (Etisalat)');
    setFormAllocatedAmount('350');
    setFormActualExpenseAmount('');
    setFormBillingMonth(new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' }));
    setFormStatus('planned');
    const d = new Date();
    d.setDate(d.getDate() + 15);
    setFormDueDate(d.toISOString().split('T')[0]);
    setFormPaidDate('');
    setFormReceiptNumber('');
    setFormNotes('');
    setShowAddModal(true);
  };

  const handleOpenEditModal = (alloc: ClientAllocation) => {
    setEditingAllocation(alloc);
    setFormClientId(alloc.clientId);
    setFormCategory((alloc.category as ExpenseCategory) || 'wifi_telecom');
    setFormTargetPurpose(alloc.targetPurpose);
    setFormAllocatedAmount(String(alloc.allocatedAmount || 0));
    setFormActualExpenseAmount(alloc.actualExpenseAmount !== undefined ? String(alloc.actualExpenseAmount) : '');
    setFormBillingMonth(alloc.billingMonth || new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' }));
    setFormStatus(alloc.status);
    setFormDueDate(alloc.dueDate || '');
    setFormPaidDate(alloc.paidDate || '');
    setFormReceiptNumber(alloc.receiptNumber || '');
    setFormNotes(alloc.notes || '');
    setShowAddModal(true);
  };

  const handleApplyPreset = (preset: typeof PRESET_EXPENSE_TEMPLATES[0]) => {
    setFormCategory(preset.category);
    setFormTargetPurpose(preset.targetPurpose);
    setFormAllocatedAmount(String(preset.defaultAmount));
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formClientId) {
      showAppToast(isAr ? 'يرجى تحديد العميل' : 'Please select a client', 'warning');
      return;
    }
    if (!formTargetPurpose.trim()) {
      showAppToast(isAr ? 'يرجى تحديد الغرض من المصروف' : 'Please enter the target expense purpose', 'warning');
      return;
    }
    const allocated = parseFloat(formAllocatedAmount) || 0;
    if (allocated <= 0) {
      showAppToast(isAr ? 'يرجى إدخال مبلغ صحيح' : 'Please enter a valid allocated amount', 'warning');
      return;
    }

    const matchedClient = clients.find(c => c.id === formClientId);
    const actual = formActualExpenseAmount ? parseFloat(formActualExpenseAmount) : undefined;

    setIsSubmitting(true);
    try {
      const payload: Omit<ClientAllocation, 'id'> = {
        clientId: formClientId,
        clientName: matchedClient ? ((isAr && matchedClient.nameAr) ? matchedClient.nameAr : matchedClient.name) : 'Unknown',
        clientCode: matchedClient?.clientUniqueCode || matchedClient?.id || '',
        category: formCategory,
        targetPurpose: formTargetPurpose.trim(),
        allocatedAmount: allocated,
        actualExpenseAmount: actual,
        billingMonth: formBillingMonth.trim(),
        status: formStatus,
        dueDate: formDueDate || undefined,
        paidDate: formStatus === 'paid' ? (formPaidDate || new Date().toISOString().split('T')[0]) : (formPaidDate || undefined),
        receiptNumber: formReceiptNumber.trim() || undefined,
        notes: formNotes.trim() || undefined,
        assignedBy: currentUser.name,
        createdAt: editingAllocation?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      if (editingAllocation?.id) {
        await updateDoc(doc(db, 'financial_allocations', editingAllocation.id), payload);
        const msg = isAr ? 'تم تحديث مخصص المصروف بنجاح!' : 'Expense allocation updated successfully!';
        setFeedbackMessage({ text: msg, type: 'success' });
        showAppToast(msg, 'success');
      } else {
        await addDoc(collection(db, 'financial_allocations'), payload);
        const msg = isAr ? 'تم ربط مخصص دخل العميل بالمصروف بنجاح!' : "Client income split & expense allocation created successfully!";
        setFeedbackMessage({ text: msg, type: 'success' });
        showAppToast(msg, 'success');
      }

      setIsSubmitting(false);
      await new Promise((r) => setTimeout(r, 700));
      setShowAddModal(false);
      setEditingAllocation(null);
      setTimeout(() => setFeedbackMessage(null), 4000);
    } catch (err) {
      console.error('Failed to save allocation:', err);
      const errMsg = isAr ? 'حدث خطأ أثناء الحفظ، يرجى المحاولة لاحقاً.' : 'Failed to save allocation record.';
      setFeedbackMessage({ text: errMsg, type: 'error' });
      showAppToast(errMsg, 'error');
      setIsSubmitting(false);
      setTimeout(() => setFeedbackMessage(null), 4000);
    }
  };

  const handleDeleteAllocation = async (allocId: string) => {
    const alloc = allocations.find(a => a.id === allocId);
    const confirmed = await requestPasswordDeletion({
      currentUser,
      actionType: 'ALLOCATION_DELETE',
      entityType: 'financial_allocation',
      entityId: allocId,
      entityLabel: alloc ? `${alloc.targetPurpose || alloc.category} — ${alloc.clientName || ''}` : allocId,
      changeSummary: `Deleted financial allocation "${alloc?.targetPurpose || allocId}" (${alloc?.actualExpenseAmount ?? alloc?.allocatedAmount ?? 0} AED)`,
      beforeSnapshot: alloc || { id: allocId }
    });
    if (!confirmed) return;

    try {
      await deleteDoc(doc(db, 'financial_allocations', allocId));
      setFeedbackMessage({
        text: isAr ? 'تم حذف بند المصروف بنجاح وتوثيقه في سجل الإجراءات' : 'Expense allocation deleted and recorded in Actions History',
        type: 'success'
      });
      setTimeout(() => setFeedbackMessage(null), 4000);
    } catch (err) {
      console.error('Failed to delete allocation:', err);
    }
  };

  const handleTogglePaidStatus = async (alloc: ClientAllocation) => {
    if (!alloc.id) return;
    const nextStatus = alloc.status === 'paid' ? 'pending' : 'paid';
    const nowStr = new Date().toISOString().split('T')[0];
    try {
      await updateDoc(doc(db, 'financial_allocations', alloc.id), {
        status: nextStatus,
        paidDate: nextStatus === 'paid' ? nowStr : '',
        updatedAt: new Date().toISOString()
      });
    } catch (e) {
      console.error('Toggle status error:', e);
    }
  };

  // Financial Map of Clients and their Allocations
  const clientFinancialMap = useMemo(() => {
    const map = new Map<string, {
      client: Client;
      monthlyRevenue: number;
      allocatedTotal: number;
      actualPaidTotal: number;
      netRetained: number;
      allocations: ClientAllocation[];
      isPaidAndUsed: boolean;
    }>();

    clients.forEach(c => {
      const clientId = c.id || '';
      if (!clientId) return;
      const rev = getClientMonthlyRevenue(c);
      const accStatus = getClientAccountingStatus(clientId);
      map.set(clientId, {
        client: c,
        monthlyRevenue: rev,
        allocatedTotal: 0,
        actualPaidTotal: 0,
        netRetained: rev,
        allocations: [],
        isPaidAndUsed: accStatus.isPaidAndUsed,
      });
    });

    allocations.forEach(alloc => {
      const entry = map.get(alloc.clientId);
      if (entry) {
        entry.allocatedTotal += (alloc.allocatedAmount || 0);
        if (alloc.status === 'paid') {
          entry.actualPaidTotal += (alloc.actualExpenseAmount !== undefined ? alloc.actualExpenseAmount : alloc.allocatedAmount || 0);
        }
        entry.netRetained = entry.monthlyRevenue - entry.allocatedTotal;
        entry.allocations.push(alloc);
      }
    });

    return map;
  }, [clients, allocations, billingRecords]);

  // Overall Totals
  const totalMonthlyIncome = useMemo(() => {
    return clients.reduce((acc, c) => acc + getClientMonthlyRevenue(c), 0);
  }, [clients]);

  const totalAllocatedExpenses = useMemo(() => {
    return allocations.reduce((acc, a) => acc + (a.allocatedAmount || 0), 0);
  }, [allocations]);

  const totalPaidExpenses = useMemo(() => {
    return allocations
      .filter(a => a.status === 'paid')
      .reduce((acc, a) => acc + (a.actualExpenseAmount !== undefined ? a.actualExpenseAmount : a.allocatedAmount || 0), 0);
  }, [allocations]);

  const totalPendingExpenses = totalAllocatedExpenses - totalPaidExpenses;
  const totalNetRetainedProfit = totalMonthlyIncome - totalAllocatedExpenses;

  // Filtered Allocations for Tables & Reports
  const filteredAllocations = useMemo(() => {
    return allocations.filter(a => {
      if (selectedClientId !== 'all' && a.clientId !== selectedClientId) return false;
      if (categoryFilter !== 'all' && a.category !== categoryFilter) return false;
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (selectedBillingMonth !== 'all' && a.billingMonth !== selectedBillingMonth) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const clientNameMatch = (a.clientName || '').toLowerCase().includes(q);
        const codeMatch = (a.clientCode || '').toLowerCase().includes(q);
        const purposeMatch = (a.targetPurpose || '').toLowerCase().includes(q);
        const receiptMatch = (a.receiptNumber || '').toLowerCase().includes(q);
        const notesMatch = (a.notes || '').toLowerCase().includes(q);
        if (!clientNameMatch && !codeMatch && !purposeMatch && !receiptMatch && !notesMatch) return false;
      }
      return true;
    });
  }, [allocations, selectedClientId, categoryFilter, statusFilter, selectedBillingMonth, searchQuery]);

  // Distinct list of billing months for filter
  const distinctBillingMonths = useMemo(() => {
    const set = new Set<string>();
    allocations.forEach(a => {
      if (a.billingMonth) set.add(a.billingMonth);
    });
    return Array.from(set);
  }, [allocations]);

  // Clients who actually have funded expenses
  const clientsWithExpenses = useMemo(() => {
    const list: {
      client: Client;
      monthlyRevenue: number;
      allocatedTotal: number;
      netRetained: number;
      allocations: ClientAllocation[];
    }[] = [];

    clientFinancialMap.forEach((data) => {
      if (data.allocations.length > 0) {
        list.push(data);
      }
    });
    return list;
  }, [clientFinancialMap]);

  // Export Expenses with Client Attribution to CSV
  const handleExportCSV = () => {
    const headers = [
      'Receipt #',
      'Expense Purpose',
      'Category',
      'Source Client Code',
      'Source Client Name',
      'Billing Month',
      'Allocated Amount (AED)',
      'Actual Paid (AED)',
      'Status',
      'Due Date',
      'Paid Date',
      'Notes'
    ];

    const rows = filteredAllocations.map(a => [
      `"${a.receiptNumber || ''}"`,
      `"${a.targetPurpose.replace(/"/g, '""')}"`,
      `"${a.category}"`,
      `"${a.clientCode || ''}"`,
      `"${a.clientName.replace(/"/g, '""')}"`,
      `"${a.billingMonth || ''}"`,
      a.allocatedAmount || 0,
      a.actualExpenseAmount !== undefined ? a.actualExpenseAmount : '',
      `"${a.status}"`,
      `"${a.dueDate || ''}"`,
      `"${a.paidDate || ''}"`,
      `"${(a.notes || '').replace(/"/g, '""')}"`,
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Expenses_Taken_From_Clients_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handlePrintReport = () => {
    window.print();
  };

  return (
    <div className="space-y-6 animate-fade-in font-sans" dir={isRtl ? 'rtl' : 'ltr'}>
      {/* Top Banner Alert Feedback */}
      {feedbackMessage && (
        <div className={`p-4 rounded-2xl flex items-center gap-3 border shadow-sm ${
          feedbackMessage.type === 'success' 
            ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
            : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
        }`}>
          {feedbackMessage.type === 'success' ? (
            <AnimatedCheckmark size={20} strokeWidth={2.5} strokeColor="#10b981" circleColor="#10b981" />
          ) : (
            <AlertTriangle className="w-5 h-5 text-rose-500" />
          )}
          <span className="text-xs font-bold">{feedbackMessage.text}</span>
        </div>
      )}

      {/* Clean Header & Summary Strip */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Split className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span>{isAr ? 'تقسيم دخل العملاء والمصروفات' : 'Income Split & Client Bills'}</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isAr
                ? 'اربط دخل كل عميل شهري بمصروفات وفواتير الشركة لتتبع الصافي المتبقي بوضوح.'
                : 'Assign client monthly fees to cover company bills and track remaining cash.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setRevealRevenues(!revealRevenues)}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700"
            >
              {revealRevenues ? <EyeOff className="w-4 h-4 text-slate-500" /> : <Eye className="w-4 h-4 text-slate-500" />}
              <span>{revealRevenues ? (isAr ? 'إخفاء الأرقام' : 'Hide Figures') : (isAr ? 'إظهار الأرقام' : 'Show Figures')}</span>
            </button>

            {allocations.length === 0 && (
              <SaveActionButton
                type="button"
                onClick={handleSeedDefaults}
                isLoading={isSubmitting && !showAddModal}
                isAr={isAr}
                savingText={isAr ? 'جاري التحميل...' : 'Loading...'}
                savedText={isAr ? 'تم التحميل' : 'Loaded'}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 transition cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>{isAr ? 'تحميل أمثلة' : 'Load Examples'}</span>
              </SaveActionButton>
            )}

            <button
              type="button"
              onClick={() => handleOpenAddModal()}
              className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold transition cursor-pointer shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>{isAr ? 'تخصيص مصروف لعميل' : 'Assign Bill to Client'}</span>
            </button>
          </div>
        </div>

        {/* Compact 4-Column Summary Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1 tabular-nums">
          <div className="bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
              {isAr ? 'إجمالي دخل العقود' : 'Monthly Contracts'}
            </span>
            <span className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white block mt-0.5">
              {revealRevenues ? `${totalMonthlyIncome.toLocaleString()} AED` : '•••• AED'}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {availableClients.length} {isAr ? 'متاح' : 'open'} · {paidAndUsedClients.length} {isAr ? 'مسدد' : 'paid'}
            </span>
          </div>

          <div className="bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-800/50 rounded-xl p-3.5">
            <span className="text-xs font-medium text-amber-700 dark:text-amber-400 block">
              {isAr ? 'المخصص للفواتير' : 'Allocated to Bills'}
            </span>
            <span className="text-lg sm:text-xl font-bold text-amber-700 dark:text-amber-400 block mt-0.5">
              {revealRevenues ? `${totalAllocatedExpenses.toLocaleString()} AED` : '•••• AED'}
            </span>
            <span className="text-[11px] text-amber-700/80 dark:text-amber-400/80">
              {allocations.length} {isAr ? 'بند مصروف' : 'bills assigned'}
            </span>
          </div>

          <div className="bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-800/50 rounded-xl p-3.5">
            <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 block">
              {isAr ? 'المسدد فعلياً' : 'Paid Bills'}
            </span>
            <span className="text-lg sm:text-xl font-bold text-emerald-700 dark:text-emerald-400 block mt-0.5">
              {revealRevenues ? `${totalPaidExpenses.toLocaleString()} AED` : '•••• AED'}
            </span>
            <span className="text-[11px] text-emerald-700/80 dark:text-emerald-400/80">
              {allocations.filter(a => a.status === 'paid').length} {isAr ? 'تم سداده' : 'settled'}
            </span>
          </div>

          <div className="bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-200/70 dark:border-indigo-800/50 rounded-xl p-3.5">
            <span className="text-xs font-medium text-indigo-700 dark:text-indigo-400 block">
              {isAr ? 'الفائض المتبقي' : 'Net Surplus'}
            </span>
            <span className="text-lg sm:text-xl font-bold text-indigo-700 dark:text-indigo-400 block mt-0.5">
              {revealRevenues ? `${totalNetRetainedProfit.toLocaleString()} AED` : '•••• AED'}
            </span>
            <span className="text-[11px] text-indigo-700/80 dark:text-indigo-400/80">
              {totalMonthlyIncome > 0
                ? `${Math.round((totalNetRetainedProfit / totalMonthlyIncome) * 100)}% ${isAr ? 'صافي متبقي' : 'retained'}`
                : '100%'}
            </span>
          </div>
        </div>

        {/* Simple Two-View Switcher */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setActiveMainPageTab('income_split')}
              className={`flex-1 sm:flex-initial min-h-[38px] inline-flex items-center justify-center gap-2 px-4 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                activeMainPageTab === 'income_split'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Split className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>{isAr ? 'العملاء وتقسيم الدخل' : 'By Client'}</span>
              <span className="text-[11px] text-slate-400 tabular-nums">({availableClients.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveMainPageTab('client_expenses')}
              className={`flex-1 sm:flex-initial min-h-[38px] inline-flex items-center justify-center gap-2 px-4 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                activeMainPageTab === 'client_expenses'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Receipt className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>{isAr ? 'تقرير المصروفات المأخوذة' : 'Assigned Bills Report'}</span>
              <span className="text-[11px] text-slate-400 tabular-nums">({allocations.length})</span>
            </button>
          </div>

          {activeMainPageTab === 'client_expenses' && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportCSV}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold transition cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{isAr ? 'تصدير CSV' : 'Export CSV'}</span>
              </button>
              <button
                type="button"
                onClick={handlePrintReport}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold transition cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{isAr ? 'طباعة' : 'Print'}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* VIEW 1: CLIENT INCOME SPLIT & AVAILABLE CLIENTS                           */}
      {/* ========================================================================= */}
      {activeMainPageTab === 'income_split' && (
        <div className="space-y-4 animate-fade-in">
          {/* Simple Filter Strip */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {clientAvailabilityFilter === 'available'
                ? (isAr
                    ? `عرض ${availableClients.length} عميل غير مسدد ومتاح لتخصيص فواتير عليه.`
                    : `Showing ${availableClients.length} unpaid clients open for bill assignment.`)
                : clientAvailabilityFilter === 'paid_used'
                  ? (isAr
                      ? `عرض ${paidAndUsedClients.length} عميل سددوا فواتيرهم بالفعل في المحاسبة.`
                      : `Showing ${paidAndUsedClients.length} clients whose payments are already settled.`)
                  : (isAr ? `عرض جميع العملاء (${clients.length}).` : `Showing all ${clients.length} clients.`)}
            </p>

            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 shrink-0 tabular-nums">
              <button
                type="button"
                onClick={() => setClientAvailabilityFilter('available')}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  clientAvailabilityFilter === 'available'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {isAr ? `متاح (${availableClients.length})` : `Available (${availableClients.length})`}
              </button>

              <button
                type="button"
                onClick={() => setClientAvailabilityFilter('paid_used')}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  clientAvailabilityFilter === 'paid_used'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {isAr ? `مسدد (${paidAndUsedClients.length})` : `Paid (${paidAndUsedClients.length})`}
              </button>

              <button
                type="button"
                onClick={() => setClientAvailabilityFilter('all')}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  clientAvailabilityFilter === 'all'
                    ? 'bg-slate-900 dark:bg-slate-700 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {isAr ? `الكل (${clients.length})` : `All (${clients.length})`}
              </button>
            </div>
          </div>

          {/* Client Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 tabular-nums">
            {displayedClientsForSplit.length === 0 ? (
              <div className="col-span-full p-10 text-center bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-800 rounded-2xl space-y-2">
                <Building2 className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto" />
                <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  {clientAvailabilityFilter === 'available'
                    ? (isAr ? 'لا يوجد عملاء متاحون حالياً' : 'No open clients right now')
                    : (isAr ? 'لا يوجد عملاء في هذا التصنيف' : 'No clients in this filter')}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isAr ? 'بدّل بين الفلاتر أعلاه لعرض باقي العملاء.' : 'Switch filters above to see other clients.'}
                </p>
              </div>
            ) : (
              displayedClientsForSplit.map(client => {
                const safeClientId = client.id || '';
                const finData = clientFinancialMap.get(safeClientId) || {
                  client,
                  monthlyRevenue: getClientMonthlyRevenue(client),
                  allocatedTotal: 0,
                  actualPaidTotal: 0,
                  netRetained: getClientMonthlyRevenue(client),
                  allocations: [],
                  isPaidAndUsed: false
                };

                const { monthlyRevenue, allocatedTotal, netRetained, allocations: clientAllocs, isPaidAndUsed } = finData;
                const clientCode = client.clientUniqueCode || safeClientId.replace('client_', '');
                const allocPercentage = monthlyRevenue > 0 ? Math.min(100, Math.round((allocatedTotal / monthlyRevenue) * 100)) : 0;
                const isOverAllocated = allocatedTotal > monthlyRevenue;
                const accountingStatus = getClientAccountingStatus(safeClientId);

                return (
                  <div
                    key={client.id}
                    className={`bg-white dark:bg-slate-900 border rounded-2xl p-4 space-y-3.5 transition ${
                      isPaidAndUsed
                        ? 'border-emerald-200 dark:border-emerald-900/50'
                        : isOverAllocated
                          ? 'border-rose-300 dark:border-rose-800'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    {/* Card Header */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                            #{clientCode}
                          </span>
                          <span className="text-slate-300 dark:text-slate-700">·</span>
                          <span className={`font-medium ${
                            accountingStatus.isUpfrontPrepaid || isPaidAndUsed
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}>
                            {accountingStatus.isUpfrontPrepaid
                              ? (isAr ? `مدفوع مقدماً (${accountingStatus.upfrontDetails?.monthsPaid} ش)` : `Prepaid ${accountingStatus.upfrontDetails?.monthsPaid} mo`)
                              : isPaidAndUsed
                                ? (isAr ? 'مسدد' : 'Paid')
                                : (isAr ? 'متاح' : 'Available')}
                          </span>
                        </div>
                        <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate" title={client.name}>
                          {(isAr && client.nameAr) ? client.nameAr : client.name}
                        </h4>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {formatPaymentPeriodDisplay(client, isAr ? 'ar' : 'en').label}
                          {accountingStatus.isUpfrontPrepaid && accountingStatus.upfrontDetails?.paidThroughDate
                            ? ` · ${isAr ? 'حتى' : 'until'} ${accountingStatus.upfrontDetails.paidThroughDate}`
                            : ''}
                        </p>
                      </div>

                      {!isPaidAndUsed ? (
                        <button
                          type="button"
                          onClick={() => handleOpenAddModal(client.id)}
                          className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 text-xs font-semibold flex items-center gap-1 transition cursor-pointer shrink-0"
                          title={isAr ? `تخصيص مصروف لـ ${client.name}` : `Assign bill to ${client.name}`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{isAr ? 'إضافة' : 'Add Bill'}</span>
                        </button>
                      ) : (
                        <span
                          className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-400 shrink-0"
                          title={isAr ? 'تم سداد الفاتورة واستخدام الأموال' : 'Paid in accounting'}
                        >
                          <Lock className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </div>

                    {/* Revenue Split Progress */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-500 dark:text-slate-400">
                          {isAr ? 'نسبة التخصيص' : 'Used for bills'}
                        </span>
                        <span className={`font-semibold ${isOverAllocated ? 'text-rose-600 dark:text-rose-400' : 'text-slate-700 dark:text-slate-200'}`}>
                          {allocPercentage}%
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full transition-all duration-300 ${
                            isPaidAndUsed
                              ? 'bg-emerald-500'
                              : isOverAllocated
                                ? 'bg-rose-500'
                                : allocPercentage > 80
                                  ? 'bg-amber-500'
                                  : 'bg-indigo-600'
                          }`}
                          style={{ width: `${Math.min(100, allocPercentage)}%` }}
                        />
                      </div>
                    </div>

                    {/* Clean 3-Column Numbers */}
                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                      <div>
                        <span className="text-slate-400 block text-[11px]">{isAr ? 'الدخل' : 'Income'}</span>
                        <span className="font-bold text-slate-900 dark:text-white">
                          {revealRevenues ? `${monthlyRevenue.toLocaleString()}` : '••••'}
                        </span>
                      </div>
                      <div>
                        <span className="text-amber-600 dark:text-amber-400 block text-[11px]">{isAr ? 'الفواتير' : 'Bills'}</span>
                        <span className="font-bold text-amber-700 dark:text-amber-300">
                          {revealRevenues ? `${allocatedTotal.toLocaleString()}` : '••••'}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className={`block text-[11px] ${netRetained >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          {isAr ? 'المتبقي' : 'Left'}
                        </span>
                        <span className={`font-bold ${netRetained >= 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'}`}>
                          {revealRevenues ? `${netRetained.toLocaleString()}` : '••••'}
                        </span>
                      </div>
                    </div>

                    {/* Assigned Bills List */}
                    {clientAllocs.length > 0 && (
                      <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800 max-h-36 overflow-y-auto">
                        {clientAllocs.map(alloc => (
                          <div
                            key={alloc.id}
                            className="flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 text-xs"
                          >
                            <div className="min-w-0">
                              <span className="block font-semibold text-slate-800 dark:text-slate-200 truncate">
                                {alloc.targetPurpose}
                              </span>
                              <span className="block text-[11px] text-slate-400">
                                {alloc.billingMonth}
                              </span>
                            </div>
                            <div className="shrink-0 flex items-center gap-2">
                              <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                                {revealRevenues ? `${alloc.allocatedAmount} AED` : '••••'}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleTogglePaidStatus(alloc)}
                                className={`min-h-[28px] px-2 rounded-md text-[11px] font-semibold transition cursor-pointer flex items-center gap-1 ${
                                  alloc.status === 'paid'
                                    ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300'
                                }`}
                                title={alloc.status === 'paid' ? 'Paid' : 'Mark as Paid'}
                              >
                                {alloc.status === 'paid' ? <Check className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* VIEW 2: EXPENSES TAKEN FROM CLIENTS                                       */}
      {/* ========================================================================= */}
      {activeMainPageTab === 'client_expenses' && (
        <div className="space-y-4 animate-fade-in">
          {/* Clean Filter Bar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span className="text-sm font-bold text-slate-900 dark:text-white">
                {isAr ? 'المصروفات والفواتير المخصصة' : 'Bills Assigned to Client Income'}
              </span>

              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 shrink-0">
                <button
                  type="button"
                  onClick={() => setExpensesViewMode('grouped_by_client')}
                  className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 ${
                    expensesViewMode === 'grouped_by_client'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Building2 className="w-3.5 h-3.5" />
                  <span>{isAr ? 'حسب العميل' : 'Grouped by Client'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setExpensesViewMode('detailed_ledger')}
                  className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 ${
                    expensesViewMode === 'detailed_ledger'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>{isAr ? 'كل الفواتير' : 'All Bills Table'}</span>
                </button>
              </div>
            </div>

            {/* Filter Bar */}
            <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              {/* Search */}
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={isAr ? 'بحث في المصروفات أو العميل أو رقم الإيصال...' : 'Search expense, client name, code, receipt #...'}
                  className="w-full pl-8 pr-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              {/* Client Filter */}
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-mono font-bold text-slate-400 uppercase hidden sm:inline">
                  {isAr ? 'العميل:' : 'Client:'}
                </span>
                <select
                  value={selectedClientId}
                  onChange={(e) => setSelectedClientId(e.target.value)}
                  className="px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-300 focus:outline-hidden"
                >
                  <option value="all">{isAr ? 'جميع العملاء' : 'All Clients'}</option>
                  {clients.map(c => (
                    <option key={c.id} value={c.id}>
                      #{c.clientUniqueCode || c.id} - {c.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Category Filter */}
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-300 focus:outline-hidden"
              >
                <option value="all">{isAr ? 'جميع التصنيفات' : 'All Categories'}</option>
                {DEFAULT_CATEGORIES.map(cat => (
                  <option key={cat.id} value={cat.id}>
                    {isAr ? cat.nameAr : cat.nameEn}
                  </option>
                ))}
              </select>

              {/* Status Filter */}
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-300 focus:outline-hidden"
              >
                <option value="all">{isAr ? 'جميع الحالات' : 'All Statuses'}</option>
                <option value="planned">{isAr ? 'مخطط له' : 'Planned'}</option>
                <option value="pending">{isAr ? 'مستحق السداد' : 'Pending'}</option>
                <option value="paid">{isAr ? 'مسدد' : 'Paid'}</option>
                <option value="over_budget">{isAr ? 'تجاوز الميزانية' : 'Over Budget'}</option>
              </select>

              {/* Billing Month Filter */}
              {distinctBillingMonths.length > 0 && (
                <select
                  value={selectedBillingMonth}
                  onChange={(e) => setSelectedBillingMonth(e.target.value)}
                  className="px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-300 focus:outline-hidden"
                >
                  <option value="all">{isAr ? 'جميع الأشهر' : 'All Billing Months'}</option>
                  {distinctBillingMonths.map(m => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {/* MODE A: GROUPED BY CLIENT CARDS */}
          {expensesViewMode === 'grouped_by_client' && (
            <div className="space-y-4">
              {clientsWithExpenses.length === 0 ? (
                <div className="p-12 text-center bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-800 rounded-3xl space-y-3">
                  <Receipt className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
                  <h4 className="text-sm font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    {isAr ? 'لم يتم تسجيل مصروفات مأخوذة من العملاء بعد' : 'No Expenses Taken from Clients Yet'}
                  </h4>
                  <p className="text-xs text-slate-400 max-w-md mx-auto">
                    {isAr ? 'اضغط على زر "تخصيص مصروف لعميل" لربط نفقات تشغيلية بعائدات العميل.' : 'Click "Split Revenue to Bill" above to assign an operating expense to a specific client.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => handleOpenAddModal()}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white rounded-xl text-xs font-black uppercase"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{isAr ? 'تخصيص أول مصروف' : 'Split First Expense'}</span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  {clientsWithExpenses
                    .filter(entry => selectedClientId === 'all' || entry.client.id === selectedClientId)
                    .map(({ client, monthlyRevenue, allocatedTotal, netRetained, allocations: clientExpenses }) => {
                      const clientCode = client.clientUniqueCode || (client.id || '').replace('client_', '');
                      const clientName = (isAr && client.nameAr) ? client.nameAr : client.name;
                      const isOver = allocatedTotal > monthlyRevenue;

                      return (
                        <div 
                          key={client.id}
                          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-5"
                        >
                          {/* Client Header */}
                          <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="px-2.5 py-1 rounded-lg font-mono text-xs font-black uppercase bg-indigo-600 text-white shadow-xs">
                                  #{clientCode}
                                </span>
                                <span className="text-[10px] font-mono text-slate-400 font-bold uppercase">
                                  {client.location || client.serviceType || 'Client Site'}
                                </span>
                              </div>
                              <h4 className="text-base font-black text-slate-900 dark:text-white">
                                {clientName}
                              </h4>
                              {client.phone && (
                                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                  {client.phone}
                                </span>
                              )}
                            </div>

                            {/* Aggregated Numbers */}
                            <div className="text-right space-y-1">
                              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block font-mono">
                                {isAr ? 'إجمالي المأخوذ منه:' : 'Total Taken:'}
                              </span>
                              <span className="text-lg font-black font-mono text-amber-600 dark:text-amber-400 block">
                                {revealRevenues ? `${allocatedTotal.toLocaleString()} AED` : '••••••••'}
                              </span>
                              <span className="text-[10px] font-mono font-medium text-slate-400 block">
                                {clientExpenses.length} {isAr ? 'مصروفات مربوطة' : 'expenses funded'}
                              </span>
                            </div>
                          </div>

                          {/* Financial Utilization Strip */}
                          <div className="p-3 bg-slate-50 dark:bg-slate-950/60 rounded-2xl flex items-center justify-between text-xs font-mono">
                            <div>
                              <span className="text-slate-400 text-[9px] uppercase tracking-wider block font-sans">
                                {isAr ? 'دخل العميل الشهري' : 'Contract Revenue'}
                              </span>
                              <span className="font-bold text-slate-800 dark:text-slate-200">
                                {revealRevenues ? `${monthlyRevenue.toLocaleString()} AED` : '••••'}
                              </span>
                            </div>
                            <div className="text-center">
                              <span className="text-slate-400 text-[9px] uppercase tracking-wider block font-sans">
                                {isAr ? 'المصروفات المأخوذة' : 'Deducted'}
                              </span>
                              <span className="font-bold text-amber-600 dark:text-amber-400">
                                {revealRevenues ? `${allocatedTotal.toLocaleString()} AED` : '••••'}
                              </span>
                            </div>
                            <div className="text-right">
                              <span className="text-slate-400 text-[9px] uppercase tracking-wider block font-sans">
                                {isAr ? 'المتبقي للخزينة' : 'Retained Net'}
                              </span>
                              <span className={`font-bold ${netRetained >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                                {revealRevenues ? `${netRetained.toLocaleString()} AED` : '••••'}
                              </span>
                            </div>
                          </div>

                          {/* List of expenses taken from this client */}
                          <div className="space-y-2.5">
                            <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 block font-mono">
                              {isAr ? 'المصروفات التي سددت من حساب هذا العميل:' : 'Expenses Funded By This Client:'}
                            </span>
                            <div className="space-y-2">
                              {clientExpenses.map(exp => {
                                const catInfo = DEFAULT_CATEGORIES.find(c => c.id === exp.category) || DEFAULT_CATEGORIES[0];
                                const Icon = catInfo.icon;

                                return (
                                  <div 
                                    key={exp.id}
                                    className="p-3 rounded-2xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 shadow-2xs space-y-2"
                                  >
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="flex items-center gap-2">
                                        <div className={`p-1.5 rounded-lg border ${catInfo.bgBadge}`}>
                                          <Icon className="w-3.5 h-3.5" />
                                        </div>
                                        <div>
                                          <h5 className="font-black text-xs text-slate-800 dark:text-slate-200">
                                            {exp.targetPurpose}
                                          </h5>
                                          <div className="flex items-center gap-2 text-[10px] text-slate-400 font-mono">
                                            <span>{isAr ? catInfo.nameAr : catInfo.nameEn}</span>
                                            {exp.receiptNumber && (
                                              <>
                                                <span>•</span>
                                                <span>Ref: {exp.receiptNumber}</span>
                                              </>
                                            )}
                                          </div>
                                        </div>
                                      </div>

                                      <div className="text-right shrink-0">
                                        <span className="block font-black font-mono text-sm text-indigo-600 dark:text-indigo-400">
                                          {revealRevenues ? `${exp.allocatedAmount.toLocaleString()} AED` : '••••'}
                                        </span>
                                        <span className={`inline-block text-[9px] font-mono font-bold uppercase px-2 py-0.5 rounded-md ${
                                          exp.status === 'paid' 
                                            ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300' 
                                            : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                                        }`}>
                                          {exp.status}
                                        </span>
                                      </div>
                                    </div>

                                    {exp.notes && (
                                      <p className="text-[10px] text-slate-500 dark:text-slate-400 font-medium bg-slate-50 dark:bg-slate-900/50 p-2 rounded-xl">
                                        {exp.notes}
                                      </p>
                                    )}

                                    {/* Action Bar for this expense */}
                                    <div className="flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800/80 text-[10px] text-slate-400">
                                      <span className="font-mono">
                                        {isAr ? 'الدورة:' : 'Cycle:'} {exp.billingMonth}
                                      </span>
                                      <div className="flex items-center gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => handleTogglePaidStatus(exp)}
                                          className="px-2 py-1 rounded-lg text-[10px] font-bold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-300 transition cursor-pointer"
                                        >
                                          {exp.status === 'paid' ? (isAr ? 'تحديد كـ معلق' : 'Set Pending') : (isAr ? 'تحديد كـ مسدد' : 'Set Paid')}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleOpenEditModal(exp)}
                                          className="p-1 rounded-lg text-slate-400 hover:text-indigo-600 transition"
                                          title="Edit"
                                        >
                                          <Edit3 className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => exp.id && handleDeleteAllocation(exp.id)}
                                          className="p-1 rounded-lg text-slate-400 hover:text-rose-600 transition"
                                          title="Delete"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          )}

          {/* MODE B: COMPREHENSIVE ALL-EXPENSES LEDGER WITH CLIENT LABELS */}
          {expensesViewMode === 'detailed_ledger' && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300 font-mono">
                  {filteredAllocations.length} {isAr ? 'سجلات مصروفات مربوطة بعملاء' : 'expenses entries'}
                </span>
                <span className="text-xs font-mono font-bold text-indigo-600 dark:text-indigo-400">
                  {isAr ? 'الإجمالي: ' : 'Total: '} 
                  {revealRevenues 
                    ? `${filteredAllocations.reduce((acc, a) => acc + (a.allocatedAmount || 0), 0).toLocaleString()} AED` 
                    : '••••••••'}
                </span>
              </div>

              {/* Mobile Stacked Cards (<768px) */}
              <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                {filteredAllocations.length === 0 ? (
                  <div className="py-10 text-center text-slate-400 text-xs">
                    {isAr ? 'لا توجد مصروفات تطابق شروط التصفية الحالية' : 'No expenses found matching the filter criteria.'}
                  </div>
                ) : (
                  filteredAllocations.map(alloc => {
                    const catInfo = DEFAULT_CATEGORIES.find(c => c.id === alloc.category) || DEFAULT_CATEGORIES[0];
                    const Icon = catInfo.icon;
                    const clientObj = clients.find(c => c.id === alloc.clientId);

                    return (
                      <div key={`mob-${alloc.id}`} className="p-4 space-y-2.5 bg-white dark:bg-slate-900">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 space-y-0.5">
                            <span className="font-black text-slate-900 dark:text-slate-100 text-xs block">{alloc.targetPurpose}</span>
                            {alloc.receiptNumber && (
                              <span className="text-[10px] font-mono text-indigo-600 dark:text-indigo-400 block">Ref: {alloc.receiptNumber}</span>
                            )}
                            {alloc.notes && (
                              <span className="text-[10px] text-slate-400 line-clamp-1 block">{alloc.notes}</span>
                            )}
                          </div>
                          <span className="font-mono font-black text-xs text-indigo-600 dark:text-indigo-400 tabular-nums whitespace-nowrap shrink-0">
                            {revealRevenues ? `${alloc.allocatedAmount.toLocaleString()} AED` : '••••'}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-indigo-50/80 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/80 text-[10px] font-bold text-slate-800 dark:text-slate-100">
                            <span className="px-1 py-0.5 rounded font-mono text-[9px] font-black bg-indigo-600 text-white">#{alloc.clientCode || '---'}</span>
                            <span className="truncate max-w-[180px]">{alloc.clientName}{clientObj?.location ? ` · ${clientObj.location}` : ''}</span>
                          </span>
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border whitespace-nowrap ${catInfo.color}`}>
                            <Icon className="w-3 h-3 shrink-0" />
                            <span>{isAr ? catInfo.nameAr : catInfo.nameEn}</span>
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">{alloc.billingMonth}</span>
                            <button
                              type="button"
                              onClick={() => handleTogglePaidStatus(alloc)}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition cursor-pointer border whitespace-nowrap ${
                                alloc.status === 'paid' 
                                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                  : alloc.status === 'pending'
                                    ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              {alloc.status === 'paid' ? <CheckCircle2 className="w-3 h-3 text-emerald-500" /> : <Clock className="w-3 h-3 text-amber-500" />}
                              <span>{alloc.status.toUpperCase()}</span>
                            </button>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenEditModal(alloc)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                              title={isAr ? 'تعديل' : 'Edit'}
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => alloc.id && handleDeleteAllocation(alloc.id)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
                              title={isAr ? 'حذف' : 'Delete'}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left text-xs border-collapse tabular-nums">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-950 text-slate-400 font-mono uppercase text-[9px] tracking-wider border-b border-slate-200 dark:border-slate-800">
                      <th className="py-3.5 px-4">{isAr ? 'المصروف والغرض' : 'Expense & Purpose'}</th>
                      <th className="py-3.5 px-4">{isAr ? 'مأخوذ من العميل (المصدر)' : 'Taken From Client (Source)'}</th>
                      <th className="py-3.5 px-4">{isAr ? 'التصنيف' : 'Category'}</th>
                      <th className="py-3.5 px-4">{isAr ? 'الشهر المالي' : 'Billing Cycle'}</th>
                      <th className="py-3.5 px-4 text-right">{isAr ? 'المبلغ المخصوم (AED)' : 'Amount Taken (AED)'}</th>
                      <th className="py-3.5 px-4">{isAr ? 'الحالة' : 'Status'}</th>
                      <th className="py-3.5 px-4 text-center">{isAr ? 'الإجراءات' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-medium">
                    {filteredAllocations.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-12 text-center text-slate-400 font-sans text-xs">
                          {isAr ? 'لا توجد مصروفات تطابق شروط التصفية الحالية' : 'No expenses found matching the filter criteria.'}
                        </td>
                      </tr>
                    ) : (
                      filteredAllocations.map(alloc => {
                        const catInfo = DEFAULT_CATEGORIES.find(c => c.id === alloc.category) || DEFAULT_CATEGORIES[0];
                        const Icon = catInfo.icon;
                        const clientObj = clients.find(c => c.id === alloc.clientId);

                        return (
                          <tr key={alloc.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition">
                            {/* Expense & Purpose */}
                            <td className="py-3.5 px-4">
                              <div className="space-y-0.5">
                                <span className="font-black text-slate-900 dark:text-slate-100 block">
                                  {alloc.targetPurpose}
                                </span>
                                {alloc.receiptNumber && (
                                  <span className="text-[10px] font-mono text-indigo-600 dark:text-indigo-400 block">
                                    Ref: {alloc.receiptNumber}
                                  </span>
                                )}
                                {alloc.notes && (
                                  <span className="text-[10px] text-slate-400 line-clamp-1">
                                    {alloc.notes}
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* TAKEN FROM CLIENT (THE CORE REQUESTED FIELD) */}
                            <td className="py-3.5 px-4">
                              <div className="inline-flex items-center gap-2 p-1.5 rounded-xl bg-indigo-50/80 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/80">
                                <span className="px-1.5 py-0.5 rounded font-mono text-[9px] font-black bg-indigo-600 text-white shrink-0">
                                  #{alloc.clientCode || '---'}
                                </span>
                                <div className="min-w-0 pr-1">
                                  <span className="font-black text-slate-800 dark:text-slate-100 block truncate max-w-[170px]" title={alloc.clientName}>
                                    {alloc.clientName}
                                  </span>
                                  {clientObj?.location && (
                                    <span className="text-[9px] text-slate-400 block truncate max-w-[170px]">
                                      {clientObj.location}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </td>

                            {/* Category */}
                            <td className="py-3.5 px-4">
                              <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[10px] font-bold border whitespace-nowrap ${catInfo.color}`}>
                                <Icon className="w-3 h-3 shrink-0" />
                                <span>{isAr ? catInfo.nameAr : catInfo.nameEn}</span>
                              </span>
                            </td>

                            {/* Billing Cycle */}
                            <td className="py-3.5 px-4 font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                              {alloc.billingMonth}
                            </td>

                            {/* Amount */}
                            <td className="py-3.5 px-4 text-right font-mono font-black text-xs text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                              {revealRevenues ? `${alloc.allocatedAmount.toLocaleString()} AED` : '••••'}
                            </td>

                            {/* Status */}
                            <td className="py-3.5 px-4">
                              <button
                                type="button"
                                onClick={() => handleTogglePaidStatus(alloc)}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider transition cursor-pointer border whitespace-nowrap ${
                                  alloc.status === 'paid' 
                                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                    : alloc.status === 'pending'
                                      ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                                }`}
                                title="Click to toggle paid / pending"
                              >
                                {alloc.status === 'paid' ? <CheckCircle2 className="w-3 h-3 text-emerald-500" /> : <Clock className="w-3 h-3 text-amber-500" />}
                                <span>{alloc.status.toUpperCase()}</span>
                              </button>
                            </td>

                            {/* Actions */}
                            <td className="py-3.5 px-4 text-center">
                              <div className="flex items-center justify-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditModal(alloc)}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                                  title={isAr ? 'تعديل' : 'Edit'}
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => alloc.id && handleDeleteAllocation(alloc.id)}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
                                  title={isAr ? 'حذف' : 'Delete'}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: CREATE OR EDIT INCOME SPLIT ALLOCATION                            */}
      {/* ========================================================================= */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-fade-in overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl max-w-lg w-full p-6 space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-bold">
                  <Split className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-white uppercase tracking-tight">
                    {editingAllocation ? (isAr ? 'تعديل تخصيص المصروف' : 'Edit Income Split Allocation') : (isAr ? 'تخصيص دخل العميل لمصروف أو فاتورة' : 'Designate Client Income to Bill')}
                  </h3>
                  <p className="text-[10px] text-slate-400 font-mono">
                    {isAr ? 'ربط عائد العميل الشهري بفاتورة تشغيلية' : 'Link client monthly contract fee to corporate expense'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Quick Preset Selector Buttons */}
            {!editingAllocation && (
              <div className="space-y-1.5">
                <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 block font-mono">
                  {isAr ? 'قوالب فواتير سريعة جاهزة:' : 'Quick Common Bill Presets:'}
                </span>
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pr-1">
                  {PRESET_EXPENSE_TEMPLATES.map((p, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleApplyPreset(p)}
                      className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 text-slate-700 dark:text-slate-300 hover:text-indigo-600 transition cursor-pointer border border-slate-200 dark:border-slate-700"
                    >
                      {p.targetPurpose} ({p.defaultAmount} AED)
                    </button>
                  ))}
                </div>
              </div>
            )}

            <form onSubmit={handleSubmitForm} className="space-y-4">
              {/* Client Selection: Prioritize Available Clients, clearly mark Paid clients */}
              <div className="space-y-1.5">
                <label className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center justify-between">
                  <span>{isAr ? 'العميل المصدر (الممول للفاتورة) *' : 'Funding Source Client *'}</span>
                  <span className="text-[10px] font-normal text-indigo-600 dark:text-indigo-400">
                    {availableClients.length} {isAr ? 'متاح للتقسيم' : 'available'}
                  </span>
                </label>
                <select
                  value={formClientId}
                  onChange={(e) => setFormClientId(e.target.value)}
                  required
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                >
                  <option value="">{isAr ? '-- اختر العميل --' : '-- Select Client --'}</option>
                  
                  {/* Optgroup for Available Clients */}
                  <optgroup label={isAr ? 'العملاء المتاحون للتقسيم (لم تسدد فواتيرهم بعد)' : 'Available Clients (Bills Unpaid / Ready for Allocation)'}>
                    {availableClients.map(c => (
                      <option key={c.id} value={c.id}>
                        #{c.clientUniqueCode || c.id} - {c.name} ({getClientMonthlyRevenue(c)} AED/mo)
                      </option>
                    ))}
                  </optgroup>

                  {/* Optgroup for Paid clients */}
                  {paidAndUsedClients.length > 0 && (
                    <optgroup label={isAr ? 'عملاء سددوا في المحاسبة (تم استخدام الأموال)' : 'Paid in Accounting (Funds Already Utilized)'}>
                      {paidAndUsedClients.map(c => {
                        const isUpfront = c.lastPaymentCoveredMonths && Number(c.lastPaymentCoveredMonths) > 0 && c.paidThroughDate;
                        const label = isUpfront 
                          ? (isAr ? `مدفوع مقدماً (${c.lastPaymentCoveredMonths} أشهر حتى ${c.paidThroughDate}) - معفى من الفواتير` : `Prepaid Upfront (${c.lastPaymentCoveredMonths} mo until ${c.paidThroughDate}) - Exempt`)
                          : (isAr ? 'مسدد في المحاسبة' : 'Paid & Used');
                        return (
                          <option key={c.id} value={c.id} disabled={!editingAllocation || editingAllocation.clientId !== c.id}>
                            🔒 #{c.clientUniqueCode || c.id} - {c.name} [{label}]
                          </option>
                        );
                      })}
                    </optgroup>
                  )}
                </select>

                <p className="text-[10px] text-slate-400 font-medium">
                  {isAr 
                    ? '* ملاحظة: العملاء المسددين في المحاسبة تظهر عليهم علامة القفل لأن أموالهم استخدمت بالفعل.'
                    : '* Note: Clients who already paid their bill in Accounting have their funds locked as they are already used.'}
                </p>
              </div>

              {/* Category & Month in 2 cols */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    {isAr ? 'تصنيف المصروف *' : 'Expense Category *'}
                  </label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value as any)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                  >
                    {DEFAULT_CATEGORIES.map(cat => (
                      <option key={cat.id} value={cat.id}>
                        {isAr ? cat.nameAr : cat.nameEn}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    {isAr ? 'الشهر المالي المستهدف *' : 'Billing Cycle / Month *'}
                  </label>
                  <input
                    type="text"
                    value={formBillingMonth}
                    onChange={(e) => setFormBillingMonth(e.target.value)}
                    placeholder="e.g. September 2026"
                    required
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-medium text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                  />
                </div>
              </div>

              {/* Target Purpose */}
              <div className="space-y-1.5">
                <label className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  {isAr ? 'اسم الفاتورة / الغرض من المصروف *' : 'Bill / Expense Target Purpose *'}
                </label>
                <input
                  type="text"
                  value={formTargetPurpose}
                  onChange={(e) => setFormTargetPurpose(e.target.value)}
                  placeholder={isAr ? 'مثال: فاتورة الإنترنت والواي فاي (اتصالات)' : 'e.g. WiFi Bill (Client 118 Designated), Diesel Pool, DEWA...'}
                  required
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-medium text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                />
              </div>

              {/* Allocated Amount and Actual Amount in 2 cols */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    {isAr ? 'المبلغ المخصص (AED) *' : 'Allocated Amount (AED) *'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    value={formAllocatedAmount}
                    onChange={(e) => setFormAllocatedAmount(e.target.value)}
                    placeholder="350.00"
                    required
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-mono font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    {isAr ? 'المبلغ المسدد فعلياً (إن وجد)' : 'Actual Paid Amount (AED)'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={formActualExpenseAmount}
                    onChange={(e) => setFormActualExpenseAmount(e.target.value)}
                    placeholder="Optional actual amount"
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-mono font-medium text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                  />
                </div>
              </div>

              {/* Status and Due Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    {isAr ? 'حالة السداد' : 'Payment Status'}
                  </label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as any)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                  >
                    <option value="planned">{isAr ? 'مخطط له (Planned)' : 'Planned'}</option>
                    <option value="pending">{isAr ? 'مستحق السداد (Pending)' : 'Pending Due'}</option>
                    <option value="paid">{isAr ? 'تم السداد (Paid)' : 'Paid'}</option>
                    <option value="over_budget">{isAr ? 'تجاوز الميزانية (Over Budget)' : 'Over Budget'}</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    {isAr ? 'تاريخ الاستحقاق' : 'Due Date'}
                  </label>
                  <input
                    type="date"
                    value={formDueDate}
                    onChange={(e) => setFormDueDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-medium text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                  />
                </div>
              </div>

              {/* Receipt Ref and Notes */}
              <div className="space-y-1.5">
                <label className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  {isAr ? 'رقم الإيصال / السند المالي' : 'Bill Receipt / Reference #'}
                </label>
                <input
                  type="text"
                  value={formReceiptNumber}
                  onChange={(e) => setFormReceiptNumber(e.target.value)}
                  placeholder="e.g. INV-ETISALAT-10294"
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-mono text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  {isAr ? 'ملاحظات وتفاصيل إضافية' : 'Notes & Audit Details'}
                </label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder={isAr ? 'ملاحظات إضافية حول التخصيص...' : 'Notes regarding this bill coverage...'}
                  className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-medium text-slate-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:outline-hidden"
                />
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <SaveActionButton
                  type="submit"
                  isLoading={isSubmitting}
                  isAr={isAr}
                  savingText={isAr ? 'جاري الحفظ...' : 'Saving...'}
                  savedText={isAr ? 'تم الحفظ' : 'Saved'}
                  className="px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider bg-indigo-600 hover:bg-indigo-700 text-white shadow-md shadow-indigo-600/20 cursor-pointer flex items-center gap-2"
                >
                  <Check className="w-4 h-4" />
                  <span>{editingAllocation ? (isAr ? 'حفظ التعديلات' : 'Update Allocation') : (isAr ? 'تأكيد التخصيص' : 'Confirm Split')}</span>
                </SaveActionButton>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default IncomeSplitManager;
