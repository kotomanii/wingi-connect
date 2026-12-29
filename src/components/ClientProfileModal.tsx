import React, { useState, useEffect, useMemo } from 'react';
import { Client, ServiceLog, BillingRecord, UserProfile, ServiceType, CleaningFrequency, ContractStatus, BillingStatus, ServiceLogStatus, ExtraService, VisitMediaMeta } from '../types';
import { db, doc, updateDoc, deleteDoc, addDoc, collection, getDocs, onSnapshot, strictAddDocToCloud, strictUpdateDocToCloud } from '../firebase';
import { useLanguage } from '../utils/LanguageContext';
import { WingiInlineLoader } from './WingiLoader';
import SaveActionButton, { AnimatedCheckmark } from './SaveActionButton';
import { showAppToast, markSaveActionFailure } from '../utils/appToast';
import { generateSecurePortalUrl } from '../utils/portalAuth';
import { WINGI_COMPANY_INFO } from '../utils/companyInfo';
import { formatInvoiceRef } from '../utils/invoiceUtils';
import { getClientTrapCount, getTrapDisplayLabel, resolveMediaTrapInfo, getTrapShortBadge } from '../utils/trapUtils';
import { 
  X, Check, AlertCircle, Trash2, Edit3, Plus, CreditCard, ClipboardList, 
  Sparkles, Calendar, Clock, Phone, MapPin, Building, ShieldCheck, ShieldAlert, 
  Copy, ExternalLink, MessageSquare, DollarSign, CheckCircle2, RefreshCw, 
  ArrowRight, FileText, ChevronRight, AlertTriangle, Printer, Layers, Info,
  Camera, Image, User, CheckSquare, Maximize2, Minimize2, Minus, ChevronUp,
  Receipt, Share2, Tag, Calculator, CheckCircle
} from 'lucide-react';
import ClientBalanceBar from './ClientBalanceBar';
import RecordUpfrontPaymentModal from './RecordUpfrontPaymentModal';
import { calculateClientBalance, shouldSkipMonthlyInvoiceForClient } from '../utils/clientBalanceUtils';
import { getClientPaymentPeriodNumbers } from '../utils/paymentScheduleUtils';
import { requestPasswordDeletion } from '../utils/passwordConfirmService';
import { encodeCanvasOptimized } from '../utils/imageUtils';
import {
  isSavedAndLoggedVisit,
  getEffectiveServiceLogDate,
  compareServiceLogsByDateDesc,
  normalizeServiceDateISO,
} from '../utils/serviceLogUtils';
import { getLocalDateStr } from '../utils/locationUtils';
import { formatDateDDMMYYYY } from '../utils/dateFormat';
import { canViewFinancials } from '../utils/roleUtils';
import { fetchAllServiceLogsPaginated } from '../utils/serviceLogsSync';
import { saveAllFastServiceLogs } from '../utils/portalFastStorage';
import {
  checkClientDailyLogDuplicate,
  DUPLICATE_CHECK_TIMEOUT_MS,
  FIRESTORE_WRITE_TIMEOUT_MS,
  withSaveTimeout,
} from '../utils/serviceLogGuards';

interface ClientProfileModalProps {
  client: Client;
  serviceLogs: ServiceLog[];
  billingRecords: BillingRecord[];
  currentUser: UserProfile;
  isOpen: boolean;
  onClose: () => void;
  onClientUpdated?: (updatedClient: Client) => void;
  onClientDeleted?: (clientId: string) => void;
  onSendWhatsApp?: (client: Client, template?: any) => void;
}

export default function ClientProfileModal({
  client,
  serviceLogs,
  billingRecords,
  currentUser,
  isOpen,
  onClose,
  onClientUpdated,
  onClientDeleted,
  onSendWhatsApp
}: ClientProfileModalProps) {
  const { language, isRtl } = useLanguage();
  const isAr = language === 'ar';

  // Authorization check: Only IT, Owner, and Manager (plus admin) have management clearance
  const userRole = (currentUser.role || '').toLowerCase();
  const isAuthorizedRole = ['owner', 'manager', 'it', 'admin'].includes(userRole);
  const canSeeFinancials = canViewFinancials(currentUser?.role);

  const [activeTab, setActiveTab] = useState<'overview' | 'extra_services' | 'billing' | 'services' | 'edit_profile'>('overview');

  useEffect(() => {
    if (!canSeeFinancials && (activeTab === 'extra_services' || activeTab === 'billing')) {
      setActiveTab('overview');
    }
  }, [canSeeFinancials, activeTab]);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [activeSaveTarget, setActiveSaveTarget] = useState<string | null>(null);

  // Custom in-app Confirmation & Dialog states (Bypasses iframe window.confirm & prompt suppression)
  const [logToDelete, setLogToDelete] = useState<ServiceLog | null>(null);
  const [invoiceToDelete, setInvoiceToDelete] = useState<BillingRecord | null>(null);
  const [showDeleteClientConfirm, setShowDeleteClientConfirm] = useState(false);
  const [rescheduleModalData, setRescheduleModalData] = useState<{ log: ServiceLog; newDate: string; reason: string } | null>(null);
  const [hasDeletedLog, setHasDeletedLog] = useState<boolean>(() => {
    try {
      return Boolean(localStorage.getItem('wingi_last_deleted_log'));
    } catch (e) {
      return false;
    }
  });

  const handleUndoDeleteLog = async () => {
    try {
      const stored = localStorage.getItem('wingi_last_deleted_log');
      if (!stored) return;
      const logObj = JSON.parse(stored);
      setIsProcessing(true);
      const logsColl = collection(db, 'service_logs');
      const { id, ...payload } = logObj;
      await addDoc(logsColl, {
        ...payload,
        updatedAt: new Date().toISOString()
      });
      localStorage.removeItem('wingi_last_deleted_log');
      setHasDeletedLog(false);
      showNotice(isAr ? 'تمت استعادة الزيارة المحذوفة بنجاح!' : 'Deleted visit log restored successfully!', 'success');
      window.dispatchEvent(new Event('wingi_force_refresh'));
    } catch (err: any) {
      console.error('Failed to undo delete:', err);
      showNotice(err.message || 'Undo failed', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const handleSyncCloudDatabase = async () => {
    setIsSyncingCloud(true);
    try {
      const { logs: fetchedLogs } = await fetchAllServiceLogsPaginated();
      
      const billsSnap = await getDocs(collection(db, 'billing_records'));
      const fetchedBills: BillingRecord[] = [];
      billsSnap.forEach(d => fetchedBills.push({ id: d.id, ...(d.data() as any) } as BillingRecord));

      if (fetchedLogs.length > 0) {
        void saveAllFastServiceLogs(fetchedLogs);
      }
      try {
        localStorage.setItem('wingi_cached_billing_records', JSON.stringify(fetchedBills));
      } catch (_) {}

      window.dispatchEvent(new Event('wingi_force_refresh'));
      showNotice(
        isAr ? 'تمت مزامنة السجلات والبيانات من السحاب وقاعدة البيانات بنجاح!' : 'Successfully synced all logs and records from cloud database!',
        'success'
      );
    } catch (err: any) {
      console.error('Cloud sync failed:', err);
      showNotice(err.message || 'Cloud sync failed', 'error');
    } finally {
      setIsSyncingCloud(false);
    }
  };

  // Client specific filtered data (only saved & logged service visits)
  const clientLogs = useMemo(() => {
    return serviceLogs
      .filter(log => {
        if (!isSavedAndLoggedVisit(log)) return false;
        const logCid = (log.clientId || '').trim().toUpperCase();
        const clientCid = (client.id || '').trim().toUpperCase();
        if (logCid && clientCid) {
          if (logCid === clientCid) return true;
          const lRaw = logCid.replace(/^CL[-_\s]*/i, '').replace(/[-_\s]/g, '');
          const cRaw = clientCid.replace(/^CL[-_\s]*/i, '').replace(/[-_\s]/g, '');
          if (lRaw && cRaw && lRaw === cRaw) return true;
        }
        const logName = (log.clientName || '').trim().toLowerCase();
        const clientName = (client.name || '').trim().toLowerCase();
        const branchName = (client.branchName || '').trim().toLowerCase();
        if (logName && clientName && (logName === clientName || logName.includes(clientName) || clientName.includes(logName))) return true;
        if (logName && branchName && (logName === branchName || logName.includes(branchName) || branchName.includes(logName))) return true;
        return false;
      })
      .sort(compareServiceLogsByDateDesc);
  }, [serviceLogs, client.id, client.name, client.branchName]);

  const clientBilling = useMemo(() => {
    return billingRecords
      .filter(rec => {
        if (!rec) return false;
        const recCid = (rec.clientId || '').trim().toUpperCase();
        const clientCid = (client.id || '').trim().toUpperCase();
        if (recCid && clientCid) {
          if (recCid === clientCid) return true;
          const rRaw = recCid.replace(/^CL[-_\s]*/i, '').replace(/[-_\s]/g, '');
          const cRaw = clientCid.replace(/^CL[-_\s]*/i, '').replace(/[-_\s]/g, '');
          if (rRaw && cRaw && rRaw === cRaw) return true;
        }
        const recName = (rec.clientName || '').trim().toLowerCase();
        const clientName = (client.name || '').trim().toLowerCase();
        if (recName && clientName && (recName === clientName || recName.includes(clientName) || clientName.includes(recName))) return true;
        return false;
      })
      .sort((a, b) => new Date(b.dueDate || b.createdAt || '').getTime() - new Date(a.dueDate || a.createdAt || '').getTime());
  }, [billingRecords, client.id, client.name]);

  // Financial KPIs
  const financialSummary = useMemo(() => {
    const totalInvoiced = clientBilling.reduce((sum, r) => sum + (Number(r.amountDue) || 0), 0);
    const totalPaid = clientBilling.reduce((sum, r) => sum + (Number(r.amountPaid) || 0), 0);
    const outstanding = Math.max(0, totalInvoiced - totalPaid);
    const unpaidCount = clientBilling.filter(r => r.status !== 'paid').length;
    return { totalInvoiced, totalPaid, outstanding, unpaidCount };
  }, [clientBilling]);

  // Service KPIs
  const serviceSummary = useMemo(() => {
    const totalVisits = clientLogs.length;
    const completedVisits = clientLogs.filter(l => l.status === 'done').length;
    const rescheduledVisits = clientLogs.filter(l => l.status === 'rescheduled').length;
    const cancelledVisits = clientLogs.filter(l => l.status === 'cancelled').length;
    const lastDone = clientLogs.find(l => l.status === 'done');
    const lastVisit = (lastDone ? getEffectiveServiceLogDate(lastDone) : '') || client.mostRecentVisit || 'None';
    return { totalVisits, completedVisits, rescheduledVisits, cancelledVisits, lastVisit };
  }, [clientLogs, client.mostRecentVisit]);

  // Billing Quick Actions & Forms
  const [showAddInvoiceForm, setShowAddInvoiceForm] = useState(false);
  const [newInvoicePeriod, setNewInvoicePeriod] = useState(() => {
    return new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  });
  const [newInvoiceAmount, setNewInvoiceAmount] = useState<number>(() => {
    const freq = parseInt(client.frequency, 10) || 1;
    return (client.pricePerClean || 150) * freq;
  });
  const [newInvoiceDueDate, setNewInvoiceDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().split('T')[0];
  });
  const [newInvoiceStatus, setNewInvoiceStatus] = useState<BillingStatus>('unpaid');
  const [newInvoiceTiming, setNewInvoiceTiming] = useState<'prepaid' | 'postpaid'>(client.paymentTiming || 'postpaid');
  const [newInvoiceNotes, setNewInvoiceNotes] = useState('');
  const [showUpfrontModal, setShowUpfrontModal] = useState(false);

  // Service Log Quick Actions & Forms
  const [showAddLogForm, setShowAddLogForm] = useState(false);
  const [newLogDate, setNewLogDate] = useState(() => getLocalDateStr());
  const [newLogStatus, setNewLogStatus] = useState<ServiceLogStatus>('done');
  const [newLogRescheduledDate, setNewLogRescheduledDate] = useState('');
  const [newLogTimeIn, setNewLogTimeIn] = useState('09:00');
  const [newLogTimeOut, setNewLogTimeOut] = useState('10:00');
  const [newLogComments, setNewLogComments] = useState('');
  const [newLogSignee, setNewLogSignee] = useState('');
  const [newLogBeforeImg, setNewLogBeforeImg] = useState('');
  const [newLogAfterImg, setNewLogAfterImg] = useState('');
  const [newLogBeforeMedia, setNewLogBeforeMedia] = useState<string[]>([]);
  const [newLogAfterMedia, setNewLogAfterMedia] = useState<string[]>([]);
  const [newLogBeforeMeta, setNewLogBeforeMeta] = useState<VisitMediaMeta[]>([]);
  const [newLogAfterMeta, setNewLogAfterMeta] = useState<VisitMediaMeta[]>([]);
  const [newLogActiveBeforeTrap, setNewLogActiveBeforeTrap] = useState<number>(1);
  const [newLogActiveAfterTrap, setNewLogActiveAfterTrap] = useState<number>(1);

  // Edit Client Profile Form State
  const initialMonthlyBase = client.monthlyAmountExclTax || Math.round((client.pricePerClean || 150) * (parseInt(String(client.frequency), 10) || 1) * 100) / 100;
  const initialMonthlyTyped = client.monthlyAmountTyped ?? (client.monthlyAmountTaxType === 'tax_included' ? (client.monthlyAmountInclTax || Math.round(initialMonthlyBase * 1.05 * 100) / 100) : initialMonthlyBase);
  const [editFormData, setEditFormData] = useState<Client>({
    ...client,
    monthlyAmountExclTax: initialMonthlyBase,
    monthlyAmountTyped: initialMonthlyTyped,
    monthlyAmountTaxType: client.monthlyAmountTaxType || 'tax_excluded'
  });
  useEffect(() => {
    const mBase = client.monthlyAmountExclTax || Math.round((client.pricePerClean || 150) * (parseInt(String(client.frequency), 10) || 1) * 100) / 100;
    const mTyped = client.monthlyAmountTyped ?? (client.monthlyAmountTaxType === 'tax_included' ? (client.monthlyAmountInclTax || Math.round(mBase * 1.05 * 100) / 100) : mBase);
    setEditFormData({
      ...client,
      monthlyAmountExclTax: mBase,
      monthlyAmountTyped: mTyped,
      monthlyAmountTaxType: client.monthlyAmountTaxType || 'tax_excluded'
    });
  }, [client]);

  // Extra Services & Ad-hoc Invoicing State
  const [extraServices, setExtraServices] = useState<ExtraService[]>([]);
  const [showAddExtraModal, setShowAddExtraModal] = useState(false);
  const [extraServiceName, setExtraServiceName] = useState('Emergency Grease Trap Suction');
  const [extraServiceCustomName, setExtraServiceCustomName] = useState('');
  const [extraServiceDate, setExtraServiceDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [extraServiceTime, setExtraServiceTime] = useState('10:00');
  const [extraServicePriceExclTax, setExtraServicePriceExclTax] = useState<number>(350);
  const [extraServiceNotes, setExtraServiceNotes] = useState('');
  const [issueInvoiceImmediately, setIssueInvoiceImmediately] = useState(false);
  const [extraToDelete, setExtraToDelete] = useState<ExtraService | null>(null);
  const [selectedExtraInvoiceToPrint, setSelectedExtraInvoiceToPrint] = useState<{ extra: ExtraService; invoice?: BillingRecord } | null>(null);

  useEffect(() => {
    if (!client.id) return;
    try {
      const unsub = onSnapshot(collection(db, 'extra_services'), (snap: any) => {
        const list: ExtraService[] = [];
        snap.forEach((docItem: any) => {
          const data = docItem.data();
          if (data.clientId === client.id) {
            list.push({ id: docItem.id, ...data });
          }
        });
        list.sort((a, b) => new Date(b.date || b.createdAt || '').getTime() - new Date(a.date || a.createdAt || '').getTime());
        setExtraServices(list);
      });
      return () => unsub();
    } catch (e) {
      console.warn('Could not subscribe to extra_services:', e);
    }
  }, [client.id]);

  // Helper notice display
  const showNotice = (text: string, type: 'success' | 'error' | 'info' = 'success') => {
    setActionNotice({ text, type });
    showAppToast(text, type === 'error' ? 'error' : type === 'success' ? 'success' : 'info');
    setTimeout(() => {
      setActionNotice(null);
    }, 4500);
  };

  const handleCopyLink = (text: string, idKey: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(idKey);
    setTimeout(() => setCopiedId(null), 2500);
  };

  // 1-CLICK ACTION: Mark Current Month's Invoice as Paid
  const handleMarkCurrentMonthPaid = async () => {
    if (!isAuthorizedRole) {
      showNotice(isAr ? 'عفواً، هذه الصلاحية محصورة في مسؤول تقنية المعلومات والمالك والمدير' : 'Unauthorized. Restricted to IT, Owner, and Manager.', 'error');
      return;
    }
    if (!client.id) return;
    setActiveSaveTarget('mark_paid');
    setIsProcessing(true);

    try {
      const currentMonthYear = new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
      const todayIso = new Date().toISOString().split('T')[0];

      // Check if an invoice for current month already exists
      const existingInvoice = clientBilling.find(
        r => (r.billingPeriod || '').toLowerCase().includes(currentMonthYear.toLowerCase())
      );

      if (existingInvoice && existingInvoice.id) {
        // Update existing invoice to paid
        const docRef = doc(db, 'billing_records', existingInvoice.id);
        await updateDoc(docRef, {
          status: 'paid',
          amountPaid: existingInvoice.amountDue || (client.pricePerClean * (parseInt(client.frequency, 10) || 1)),
          paidDate: todayIso,
          notes: `${existingInvoice.notes ? existingInvoice.notes + ' | ' : ''}Marked Paid by ${currentUser.name} (${currentUser.role}) via Client Profile on ${todayIso}`
        });
        showNotice(isAr ? `تم تحديث فاتورة شهر ${currentMonthYear} كمدفوعة بنجاح!` : `Successfully marked ${currentMonthYear} invoice as PAID!`, 'success');
      } else {
        // Create new paid invoice for current month
        const freq = parseInt(client.frequency, 10) || 1;
        const totalMonth = (client.pricePerClean || 150) * freq;
        const billingColl = collection(db, 'billing_records');
        await addDoc(billingColl, {
          clientId: client.id,
          clientName: client.name,
          billingPeriod: currentMonthYear,
          amountDue: totalMonth,
          amountPaid: totalMonth,
          dueDate: todayIso,
          paidDate: todayIso,
          status: 'paid',
          paymentType: client.paymentTiming || 'postpaid',
          notes: `Auto-recorded Paid by ${currentUser.name} (${currentUser.role}) via Client Profile Manager`,
          createdAt: new Date().toISOString()
        });
        showNotice(isAr ? `تم إنشاء وتسجيل سداد فاتورة ${currentMonthYear} بمبلغ ${totalMonth} د.إ بنجاح!` : `Created and recorded payment for ${currentMonthYear} (${totalMonth} AED)!`, 'success');
      }
    } catch (err: any) {
      console.error('Failed to mark month paid:', err);
      showNotice(err.message || 'Operation failed', 'error');
    } finally {
      setIsProcessing(false);
      setActiveSaveTarget(null);
    }
  };

  // Generate consolidated monthly invoice for completed services (Postpaid)
  const handleGeneratePostpaidConsolidatedBill = async () => {
    if (!isAuthorizedRole || !client.id) return;
    setIsProcessing(true);
    try {
      const currentMonthYear = new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
      const completedDoneLogs = clientLogs.filter(l => l.status === 'done');
      const serviceCount = completedDoneLogs.length;
      const rate = client.pricePerClean || 150;
      const totalAmount = serviceCount > 0 ? serviceCount * rate : rate * (parseInt(client.frequency, 10) || 1);

      // Due date from client paymentDuePeriod
      const { end: dueDay } = getClientPaymentPeriodNumbers(client);
      const safeDueDay = Math.min(Math.max(1, dueDay >= 99 ? 15 : dueDay), 28);
      const now = new Date();
      const clientDueDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(safeDueDay).padStart(2, '0')}`;

      const datesList = completedDoneLogs.slice(-4).map(l => l.originalDate).join(', ');
      const noteText = `Consolidated Monthly Invoice (${serviceCount} completed services). Executed on: ${datesList || 'Current month'}. Rate: ${rate} AED.`;

      const billingColl = collection(db, 'billing_records');
      await addDoc(billingColl, {
        clientId: client.id,
        clientName: client.name,
        billingPeriod: currentMonthYear,
        amountDue: totalAmount,
        amountPaid: 0,
        dueDate: clientDueDate,
        status: 'unpaid' as BillingStatus,
        paymentType: 'postpaid',
        notes: noteText,
        createdAt: new Date().toISOString()
      });

      showNotice(
        isAr 
          ? `تم إصدار فاتورة شهرية مجمعة للخدمات المنفذة (${totalAmount} د.إ) تستحق في ${clientDueDate} بنجاح!` 
          : `Generated consolidated invoice (${totalAmount} AED) due ${clientDueDate} for ${serviceCount} completed services!`,
        'success'
      );
    } catch (err: any) {
      console.error('Error creating consolidated bill:', err);
      showNotice(err.message || 'Failed to generate bill', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  // ADD NEW INVOICE
  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthorizedRole || !client.id) return;
    setActiveSaveTarget('create_invoice');
    setIsProcessing(true);
    try {
      const todayIso = new Date().toISOString().split('T')[0];
      const isPaid = newInvoiceStatus === 'paid';
      const billingColl = collection(db, 'billing_records');
      await addDoc(billingColl, {
        clientId: client.id,
        clientName: client.name,
        billingPeriod: newInvoicePeriod,
        amountDue: Number(newInvoiceAmount),
        amountPaid: isPaid ? Number(newInvoiceAmount) : 0,
        dueDate: newInvoiceDueDate,
        paidDate: isPaid ? todayIso : undefined,
        status: newInvoiceStatus,
        paymentType: newInvoiceTiming,
        paysVat: Boolean(client.vatNumber && client.vatNumber.trim() && client.paysVat !== false),
        notes: newInvoiceNotes,
        createdAt: new Date().toISOString()
      });
      showNotice(isAr ? 'تم إضافة الفاتورة بنجاح!' : 'Invoice record created successfully!', 'success');
      setIsProcessing(false);
      setActiveSaveTarget(null);
      await new Promise((r) => setTimeout(r, 700));
      setShowAddInvoiceForm(false);
      setNewInvoiceNotes('');
    } catch (err: any) {
      console.error('Failed to create invoice:', err);
      showNotice(err.message || 'Failed to create invoice', 'error');
    } finally {
      setIsProcessing(false);
      setActiveSaveTarget(null);
    }
  };

  // TOGGLE INVOICE STATUS (PAID / UNPAID)
  const handleToggleInvoiceStatus = async (record: BillingRecord) => {
    if (!isAuthorizedRole || !record.id) return;
    setIsProcessing(true);
    try {
      const todayIso = new Date().toISOString().split('T')[0];
      const newStatus: BillingStatus = record.status === 'paid' ? 'unpaid' : 'paid';
      const newAmountPaid = newStatus === 'paid' ? record.amountDue : 0;
      const docRef = doc(db, 'billing_records', record.id);
      await updateDoc(docRef, {
        status: newStatus,
        amountPaid: newAmountPaid,
        paidDate: newStatus === 'paid' ? todayIso : null
      });
      showNotice(
        isAr 
          ? `تم تحويل الفاتورة إلى: ${newStatus === 'paid' ? 'مدفوعة' : 'غير مدفوعة'}`
          : `Invoice status updated to: ${newStatus.toUpperCase()}`,
        'success'
      );
    } catch (err: any) {
      console.error('Failed to toggle invoice status:', err);
      showNotice(err.message || 'Update failed', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  // EXECUTE DELETE INVOICE
  const handleExecuteDeleteInvoice = async () => {
    if (!isAuthorizedRole || !invoiceToDelete?.id) return;
    const targetInv = invoiceToDelete;
    const targetInvId = invoiceToDelete.id;

    const confirmed = await requestPasswordDeletion({
      currentUser,
      actionType: 'BILLING_DELETE',
      entityType: 'billing_record',
      entityId: targetInvId,
      entityLabel: `${formatInvoiceRef(targetInv)} — ${client.name}`,
      changeSummary: `Deleted billing invoice ${formatInvoiceRef(targetInv)} for ${client.name} (${targetInv.amountDue} AED)`,
      beforeSnapshot: targetInv
    });
    if (!confirmed) {
      markSaveActionFailure();
      return;
    }

    setActiveSaveTarget('delete_invoice');
    setIsProcessing(true);
    try {
      const docRef = doc(db, 'billing_records', targetInvId);
      await deleteDoc(docRef);
      showNotice(isAr ? 'تم حذف الفاتورة بنجاح' : 'Invoice deleted successfully', 'success');
      setIsProcessing(false);
      setActiveSaveTarget(null);
      await new Promise((r) => setTimeout(r, 620));
      setInvoiceToDelete(null);
    } catch (err: any) {
      console.error('Failed to delete invoice:', err);
      showNotice(err.message || 'Delete failed', 'error');
    } finally {
      setIsProcessing(false);
      setActiveSaveTarget(null);
    }
  };

  const compressProfilePhoto = (base64Str: string, maxDim = 800, quality = 0.6): Promise<string> => {
    return new Promise((resolve) => {
      if (!base64Str || !base64Str.startsWith('data:image/')) {
        resolve(base64Str);
        return;
      }
      const img = document.createElement('img');
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w > h) {
            h = Math.round((h * maxDim) / w);
            w = maxDim;
          } else {
            w = Math.round((w * maxDim) / h);
            h = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, w, h);
          resolve(encodeCanvasOptimized(canvas, quality));
        } else {
          resolve(base64Str);
        }
      };
      img.onerror = () => resolve(base64Str);
      img.src = base64Str;
    });
  };

  const handleNewLogMediaUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    side: 'before' | 'after',
    explicitTrap?: number
  ) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const trapNum = explicitTrap || (side === 'before' ? newLogActiveBeforeTrap : newLogActiveAfterTrap) || 1;
    const customLabel = client.trapLabels?.[trapNum - 1]?.trim();

    const addedUrls: string[] = [];
    const addedMeta: VisitMediaMeta[] = [];

    const results = await Promise.all(
      Array.from(files).map(async (file) => {
        const rawUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve((reader.result as string) || '');
          reader.readAsDataURL(file);
        });
        if (!rawUrl) return null;

        const compressed = file.type.startsWith('image/')
          ? await compressProfilePhoto(rawUrl, 800, 0.6)
          : rawUrl;
        const d = new Date(file.lastModified || Date.now());
        const hh = d.getHours();
        const mm = d.getMinutes();
        const time24 = `${hh.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')}`;
        const period = hh >= 12 ? 'PM' : 'AM';
        const h12 = hh % 12 === 0 ? 12 : hh % 12;
        const time12 = `${h12.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')} ${period}`;

        return {
          url: compressed,
          meta: {
            time24,
            time12,
            fullDateTime: d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
            fileName: file.name,
            trapNumber: trapNum,
            ...(customLabel ? { trapLabel: customLabel } : {}),
          } as VisitMediaMeta,
        };
      })
    );

    for (const item of results) {
      if (!item) continue;
      addedUrls.push(item.url);
      addedMeta.push(item.meta);
    }

    if (addedUrls.length === 0) {
      e.target.value = '';
      return;
    }

    if (side === 'before') {
      setNewLogBeforeMedia((prev) => [...prev, ...addedUrls]);
      setNewLogBeforeMeta((prev) => [...prev, ...addedMeta]);
      if (!newLogBeforeImg && addedUrls[0]) setNewLogBeforeImg(addedUrls[0]);
    } else {
      setNewLogAfterMedia((prev) => [...prev, ...addedUrls]);
      setNewLogAfterMeta((prev) => [...prev, ...addedMeta]);
      if (!newLogAfterImg && addedUrls[0]) setNewLogAfterImg(addedUrls[0]);
    }
    e.target.value = '';
  };

  // ADD NEW SERVICE LOG
  const handleCreateServiceLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthorizedRole || !client.id) return;
    setActiveSaveTarget('create_log');
    setIsProcessing(true);
    try {
      const logsColl = collection(db, 'service_logs');
      const finalBeforeList = (newLogBeforeMedia.length > 0 ? newLogBeforeMedia : (newLogBeforeImg ? [newLogBeforeImg] : []))
        .filter((m) => typeof m === 'string' && m.length <= 900000)
        .slice(0, 30);
      const finalAfterList = (newLogAfterMedia.length > 0 ? newLogAfterMedia : (newLogAfterImg ? [newLogAfterImg] : []))
        .filter((m) => typeof m === 'string' && m.length <= 900000)
        .slice(0, 30);
      const normalizedServiceDate = normalizeServiceDateISO(newLogDate) || newLogDate || getLocalDateStr();
      const normalizedReschedDate =
        newLogStatus === 'rescheduled'
          ? normalizeServiceDateISO(newLogRescheduledDate) || newLogRescheduledDate || ''
          : '';
      const effectiveExecutedDate = normalizedReschedDate || normalizedServiceDate;

      // Enforce at most ONE saved service log per day per client
      if (newLogStatus === 'done' || newLogStatus === 'cancelled') {
        const dupCheck = await checkClientDailyLogDuplicate({
          clientId: client.id,
          clientName: client.name,
          targetDate: effectiveExecutedDate,
          inMemoryLogs: serviceLogs,
          timeoutMs: DUPLICATE_CHECK_TIMEOUT_MS,
        });
        if (dupCheck.isDuplicate) {
          showNotice(isAr ? dupCheck.messageAr : dupCheck.messageEn, 'error');
          setIsProcessing(false);
          setActiveSaveTarget(null);
          return;
        }
      }

      const trimmedSignee = newLogSignee.trim().slice(0, 200);
      const pickImageCover = (arr: string[]) =>
        arr.find((m) => (m.startsWith('data:image/') || /^https?:\/\//i.test(m)) && m.length <= 900000) || '';

      const newLogPayload: Record<string, any> = {
        clientId: client.id.slice(0, 150),
        clientName: (client.name || 'Client').trim().slice(0, 300) || 'Client',
        locationName: (client.location || '').trim().slice(0, 600),
        originalDate: normalizedServiceDate.slice(0, 40),
        status: newLogStatus,
        rescheduledDate: normalizedReschedDate.slice(0, 40),
        timeIn: newLogTimeIn.slice(0, 40),
        timeOut: newLogTimeOut.slice(0, 40),
        comments: newLogComments.trim().slice(0, 10000),
        isSigned: Boolean(trimmedSignee),
        clientSigneeName: trimmedSignee,
        signedAt: '',
        beforePicture: pickImageCover(finalBeforeList),
        afterPicture: pickImageCover(finalAfterList),
        isSynthesized: false,
        ...(finalBeforeList.length > 0 ? { beforeMedia: finalBeforeList, beforeMediaMeta: newLogBeforeMeta.slice(0, 30) } : {}),
        ...(finalAfterList.length > 0 ? { afterMedia: finalAfterList, afterMediaMeta: newLogAfterMeta.slice(0, 30) } : {}),
        updatedAt: new Date().toISOString().slice(0, 64)
      };

      const utf8Bytes = (obj: any) => {
        const str = JSON.stringify(obj);
        return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(str).length : str.length;
      };
      if (utf8Bytes(newLogPayload) > 840 * 1024) {
        if (finalBeforeList.length > 0) newLogPayload.beforePicture = '';
        if (finalAfterList.length > 0) newLogPayload.afterPicture = '';
      }
      if (utf8Bytes(newLogPayload) > 880 * 1024) {
        throw new Error(isAr ? 'حجم الصور يتجاوز الحد الأقصى المسموح في السحابة (1 ميجابايت).' : 'Combined photos exceed cloud 1 MB limit. Please upload fewer photos.');
      }

      await withSaveTimeout(
        strictAddDocToCloud(logsColl, newLogPayload),
        FIRESTORE_WRITE_TIMEOUT_MS,
        isAr
          ? 'استغرق حفظ التقرير وقتاً أطول من 10 ثوانٍ. يرجى التحقق من اتصال الإنترنت والمحاولة مجدداً.'
          : 'Saving took too long (exceeded 10 seconds). Please check your connection and try again.'
      );

      // Update client.mostRecentVisit asynchronously so UI finishes immediately
      if (newLogStatus === 'done' && effectiveExecutedDate) {
        const currentMostRecent = client.mostRecentVisit || '';
        if (!currentMostRecent || effectiveExecutedDate > currentMostRecent) {
          void strictUpdateDocToCloud(doc(db, 'clients', client.id), {
            mostRecentVisit: effectiveExecutedDate
          }).catch(() => {});
        }
      }

      showNotice(isAr ? 'تم تسجيل تقرير الخدمة بنجاح!' : 'Service log recorded successfully!', 'success');
      setIsProcessing(false);
      setActiveSaveTarget(null);
      setShowAddLogForm(false);
      setNewLogDate(getLocalDateStr());
      setNewLogRescheduledDate('');
      setNewLogComments('');
      setNewLogSignee('');
      setNewLogBeforeImg('');
      setNewLogAfterImg('');
      setNewLogBeforeMedia([]);
      setNewLogAfterMedia([]);
      setNewLogBeforeMeta([]);
      setNewLogAfterMeta([]);
    } catch (err: any) {
      console.error('Failed to create service log:', err);
      showNotice(err.message || 'Failed to save service log', 'error');
    } finally {
      setIsProcessing(false);
      setActiveSaveTarget(null);
    }
  };

  // EXECUTE RESCHEDULE SERVICE LOG (via dedicated UI modal)
  const handleExecuteReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthorizedRole || !rescheduleModalData?.log.id) return;
    setActiveSaveTarget('reschedule');
    setIsProcessing(true);
    try {
      const docRef = doc(db, 'service_logs', rescheduleModalData.log.id);
      const nextResched = (normalizeServiceDateISO(rescheduleModalData.newDate) || rescheduleModalData.newDate || '').slice(0, 40);
      await strictUpdateDocToCloud(docRef, {
        status: 'rescheduled',
        rescheduledDate: nextResched,
        comments: `${rescheduleModalData.log.comments ? rescheduleModalData.log.comments + ' | ' : ''}Rescheduled to ${nextResched}${rescheduleModalData.reason ? ' (' + rescheduleModalData.reason + ')' : ''} by ${currentUser.name}`.slice(0, 10000),
        updatedAt: new Date().toISOString().slice(0, 64)
      });
      showNotice(isAr ? `تمت إعادة جدولة الزيارة إلى تاريخ ${rescheduleModalData.newDate} بنجاح` : `Visit rescheduled to ${rescheduleModalData.newDate} successfully!`, 'success');
      setIsProcessing(false);
      setActiveSaveTarget(null);
      await new Promise((r) => setTimeout(r, 700));
      setRescheduleModalData(null);
    } catch (err: any) {
      console.error('Failed to reschedule log:', err);
      showNotice(err.message || 'Reschedule failed', 'error');
    } finally {
      setIsProcessing(false);
      setActiveSaveTarget(null);
    }
  };

  // EXECUTE DELETE SERVICE LOG (Password Confirmed + Actions History Logged)
  const handleExecuteDeleteServiceLog = async () => {
    if (!isAuthorizedRole || !logToDelete?.id) return;
    const targetLog = logToDelete;
    const targetLogId = logToDelete.id;

    const confirmed = await requestPasswordDeletion({
      currentUser,
      actionType: 'SERVICE_LOG_DELETE',
      entityType: 'service_log',
      entityId: targetLogId,
      entityLabel: `${client.name} — ${targetLog.rescheduledDate || targetLog.originalDate || 'Service Log'}`,
      changeSummary: `Deleted service log (${targetLog.status}) for ${client.name} dated ${targetLog.rescheduledDate || targetLog.originalDate || 'N/A'}`,
      beforeSnapshot: targetLog
    });
    if (!confirmed) {
      markSaveActionFailure();
      return;
    }

    setActiveSaveTarget('delete_log');
    setIsProcessing(true);
    try {
      // Save for undo
      try {
        localStorage.setItem('wingi_last_deleted_log', JSON.stringify(targetLog));
      } catch (e) {}

      const docRef = doc(db, 'service_logs', targetLogId);
      await deleteDoc(docRef);
      showNotice(
        isAr 
          ? 'تم حذف تقرير الخدمة بنجاح. يمكنك التراجع عن الحذف في أي وقت.' 
          : 'Service log deleted successfully. You can undo this deletion.', 
        'success'
      );
      setIsProcessing(false);
      setActiveSaveTarget(null);
      await new Promise((r) => setTimeout(r, 620));
      setLogToDelete(null);
    } catch (err: any) {
      console.error('Failed to delete service log:', err);
      showNotice(err.message || 'Delete failed', 'error');
    } finally {
      setIsProcessing(false);
      setActiveSaveTarget(null);
    }
  };

  // SAVE CLIENT PROFILE EDITS
  const handleSaveProfileChanges = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthorizedRole || !client.id) return;
    setActiveSaveTarget('edit_profile');
    setIsProcessing(true);
    try {
      const isTaxIncluded = editFormData.monthlyAmountTaxType === 'tax_included';
      const fTimes = parseInt(String(editFormData.frequency), 10) || 1;
      const typedVal = Number(editFormData.monthlyAmountTyped) || 0;
      
      let computedBase = 0;
      let computedTotal = 0;
      if (isTaxIncluded) {
        computedTotal = typedVal;
        computedBase = Math.round((typedVal / 1.05) * 100) / 100;
      } else {
        computedBase = typedVal;
        computedTotal = Math.round((typedVal * 1.05) * 100) / 100;
      }
      const computedCleanPrice = fTimes > 0 ? Math.round((computedBase / fTimes) * 100) / 100 : 0;

      const docRef = doc(db, 'clients', client.id);
      const updatePayload: any = {
        name: editFormData.name,
        nameAr: editFormData.nameAr || '',
        phone: editFormData.phone,
        location: editFormData.location,
        serviceType: editFormData.serviceType,
        frequency: editFormData.frequency,
        trapCapacity: Number(editFormData.trapCapacity) || 0,
        numberOfTraps: Math.max(1, Number(editFormData.numberOfTraps) || 1),
        trapLabels: (editFormData.trapLabels || []).slice(0, Math.max(1, Number(editFormData.numberOfTraps) || 1)).map(l => (l || '').trim()),
        startDate: editFormData.startDate,
        endDate: editFormData.endDate,
        duration: editFormData.duration,
        pricePerClean: computedCleanPrice,
        monthlyAmountTaxType: editFormData.monthlyAmountTaxType || 'tax_excluded',
        monthlyAmountTyped: typedVal,
        monthlyAmountExclTax: computedBase,
        monthlyAmountInclTax: computedTotal,
        status: editFormData.status,
        paymentTiming: editFormData.paymentTiming || 'postpaid',
        paymentType: editFormData.paymentType || 'monthly',
        paymentDuePeriod: editFormData.paymentDuePeriod || client.paymentDuePeriod || '1-5',
        notes: editFormData.notes || '',
        passcode: editFormData.passcode || '',
        tradeLicense: editFormData.tradeLicense || '',
        branchName: editFormData.branchName || '',
        franchiseName: editFormData.franchiseName || '',
        isFranchise: editFormData.isFranchise || false,
        preferredLanguage: editFormData.preferredLanguage === 'ar' ? 'ar' : 'en'
      };

      await updateDoc(docRef, updatePayload);
      if (onClientUpdated) {
        onClientUpdated({ ...client, ...updatePayload });
      }
      showNotice(isAr ? 'تم حفظ التعديلات على ملف العميل بنجاح!' : 'Client profile updated successfully!', 'success');
      setIsProcessing(false);
      setActiveSaveTarget(null);
      await new Promise((r) => setTimeout(r, 700));
      setActiveTab('overview');
    } catch (err: any) {
      console.error('Failed to update client profile:', err);
      showNotice(err.message || 'Failed to update profile', 'error');
    } finally {
      setIsProcessing(false);
      setActiveSaveTarget(null);
    }
  };

  // ADD EXTRA SERVICE & ISSUE EXTRA TAX INVOICE
  const handleCreateExtraService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthorizedRole || !client.id) return;
    setActiveSaveTarget('extra_service');
    setIsProcessing(true);
    try {
      const finalServiceName = extraServiceName === 'Custom' 
        ? (extraServiceCustomName.trim() || 'Extra Service') 
        : extraServiceName;
      const netPrice = Number(extraServicePriceExclTax) || 0;
      const vat = Math.round(netPrice * 0.05 * 100) / 100;
      const total = Math.round((netPrice + vat) * 100) / 100;

      const extraData: any = {
        clientId: client.id,
        clientName: client.name,
        serviceName: finalServiceName,
        date: extraServiceDate,
        time: extraServiceTime,
        priceExclTax: netPrice,
        vatRate: 0.05,
        vatAmount: vat,
        totalPrice: total,
        notes: extraServiceNotes,
        status: issueInvoiceImmediately ? 'invoiced' : 'pending',
        invoiceIssued: issueInvoiceImmediately,
        createdAt: new Date().toISOString(),
        createdBy: currentUser.name
      };

      const extraRef = await addDoc(collection(db, 'extra_services'), extraData);

      if (issueInvoiceImmediately) {
        const billingColl = collection(db, 'billing_records');
        const invoiceRef = await addDoc(billingColl, {
          clientId: client.id,
          clientName: client.name,
          billingPeriod: `Extra: ${finalServiceName} (${extraServiceDate})`,
          netAmountExclTax: netPrice,
          vatAmount: vat,
          amountDue: total,
          amountPaid: 0,
          dueDate: extraServiceDate,
          status: 'unpaid' as BillingStatus,
          paymentType: client.paymentTiming || 'postpaid',
          paysVat: true,
          isExtraServiceInvoice: true,
          extraServiceName: finalServiceName,
          extraServiceDate: extraServiceDate,
          extraServiceTime: extraServiceTime,
          extraServiceId: extraRef.id,
          notes: `Extra Service Tax Invoice: ${finalServiceName} on ${extraServiceDate} ${extraServiceTime}. Base: ${netPrice} AED + 5% VAT (${vat} AED) = ${total} AED.${extraServiceNotes ? ' ' + extraServiceNotes : ''}`,
          createdAt: new Date().toISOString()
        });

        await updateDoc(doc(db, 'extra_services', extraRef.id), {
          invoiceId: invoiceRef.id
        });
      }

      showNotice(
        issueInvoiceImmediately
          ? isAr
            ? `تم حفظ الخدمة الإضافية (${finalServiceName}) وإصدار الفاتورة الضريبية الرسمية بنجاح!`
            : `Extra service "${finalServiceName}" recorded and UAE VAT Tax Invoice issued!`
          : isAr
            ? `تم حفظ (${finalServiceName}) وسيتم إضافتها تلقائياً مع السبب والضريبة إلى الفاتورة القادمة للعميل.`
            : `"${finalServiceName}" queued — it will be automatically itemized (with reason & 5% VAT) on the client's next invoice.`,
        'success'
      );
      setIsProcessing(false);
      setActiveSaveTarget(null);
      await new Promise((r) => setTimeout(r, 700));
      setShowAddExtraModal(false);
      setExtraServiceNotes('');
      setExtraServiceCustomName('');
    } catch (err: any) {
      console.error('Failed to create extra service:', err);
      showNotice(err.message || 'Failed to save extra service', 'error');
    } finally {
      setIsProcessing(false);
      setActiveSaveTarget(null);
    }
  };

  // ISSUE INVOICE FOR EXISTING EXTRA SERVICE
  const handleIssueInvoiceForExistingExtra = async (extra: ExtraService) => {
    if (!isAuthorizedRole || !client.id || !extra.id) return;
    setIsProcessing(true);
    try {
      const netPrice = Number(extra.priceExclTax) || 0;
      const vat = Number(extra.vatAmount) || Math.round(netPrice * 0.05 * 100) / 100;
      const total = Number(extra.totalPrice) || Math.round((netPrice + vat) * 100) / 100;

      const billingColl = collection(db, 'billing_records');
      const invoiceRef = await addDoc(billingColl, {
        clientId: client.id,
        clientName: client.name,
        billingPeriod: `Extra: ${extra.serviceName} (${extra.date})`,
        netAmountExclTax: netPrice,
        vatAmount: vat,
        amountDue: total,
        amountPaid: 0,
        dueDate: extra.date,
        status: 'unpaid' as BillingStatus,
        paymentType: client.paymentTiming || 'postpaid',
        paysVat: true,
        isExtraServiceInvoice: true,
        extraServiceName: extra.serviceName,
        extraServiceDate: extra.date,
        extraServiceTime: extra.time,
        extraServiceId: extra.id,
        notes: `Extra Service Tax Invoice: ${extra.serviceName} on ${extra.date} ${extra.time || ''}. Base: ${netPrice} AED + 5% VAT (${vat} AED) = ${total} AED.${extra.notes ? ' ' + extra.notes : ''}`,
        createdAt: new Date().toISOString()
      });

      await updateDoc(doc(db, 'extra_services', extra.id), {
        invoiceId: invoiceRef.id,
        invoiceIssued: true,
        status: 'invoiced'
      });

      showNotice(
        isAr ? 'تم إصدار الفاتورة الضريبية للخدمة الإضافية بنجاح!' : 'Tax invoice generated successfully for extra service!',
        'success'
      );
    } catch (err: any) {
      console.error('Failed to issue invoice for extra service:', err);
      showNotice(err.message || 'Failed to issue invoice', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  // DELETE EXTRA SERVICE
  const handleDeleteExtraService = async (extra: ExtraService) => {
    if (!isAuthorizedRole || !extra.id) return;

    const confirmed = await requestPasswordDeletion({
      currentUser,
      actionType: 'EXTRA_SERVICE_DELETE',
      entityType: 'extra_service',
      entityId: extra.id,
      entityLabel: `${extra.serviceName} — ${client.name}`,
      changeSummary: `Deleted extra service "${extra.serviceName}" (${extra.totalPrice} AED) for ${client.name}`,
      beforeSnapshot: extra
    });
    if (!confirmed) {
      markSaveActionFailure();
      return;
    }

    setActiveSaveTarget('delete_extra');
    setIsProcessing(true);
    try {
      await deleteDoc(doc(db, 'extra_services', extra.id));
      if (extra.invoiceId) {
        try {
          await deleteDoc(doc(db, 'billing_records', extra.invoiceId));
        } catch (_) {}
      }
      showNotice(isAr ? 'تم حذف الخدمة الإضافية وفاتورتها بنجاح' : 'Extra service and its invoice deleted', 'success');
      setIsProcessing(false);
      setActiveSaveTarget(null);
      await new Promise((r) => setTimeout(r, 620));
      setExtraToDelete(null);
    } catch (err: any) {
      console.error('Failed to delete extra service:', err);
      showNotice(err.message || 'Delete failed', 'error');
    } finally {
      setIsProcessing(false);
      setActiveSaveTarget(null);
    }
  };

  // WHATSAPP SHARE EXTRA TAX INVOICE
  const handleShareExtraInvoiceWhatsApp = (extra: ExtraService, invoice?: BillingRecord) => {
    const refCode = formatInvoiceRef(invoice || { createdAt: extra.date, id: extra.id });
    const cleanPhone = (client.phone || '').replace(/[^0-9]/g, '');
    const phoneToUse = cleanPhone.startsWith('0') ? '971' + cleanPhone.slice(1) : (cleanPhone.startsWith('971') ? cleanPhone : '971' + cleanPhone);
    const msg = `*${WINGI_COMPANY_INFO.nameEn}*\n` +
      `TRN: ${WINGI_COMPANY_INFO.trn}\n` +
      `---------------------------------\n` +
      `*TAX INVOICE / فاتورة ضريبية*\n` +
      `*Invoice No:* ${refCode}\n` +
      `*Client:* ${client.name}\n` +
      `*Extra Service:* ${extra.serviceName}\n` +
      `*Date & Time:* ${extra.date} ${extra.time || ''}\n` +
      `---------------------------------\n` +
      `*Base Amount (Excl. Tax):* ${extra.priceExclTax} AED\n` +
      `*UAE 5% VAT:* ${extra.vatAmount} AED\n` +
      `*Total Due (Incl. VAT):* ${extra.totalPrice} AED\n` +
      `*Status:* ${(invoice?.status || extra.status || 'unpaid').toUpperCase()}\n` +
      `---------------------------------\n` +
      `View your client portal & compliance documents:\n${portalDirectUrl}`;
    const url = `https://wa.me/${phoneToUse}?text=${encodeURIComponent(msg)}`;
    window.open(url, '_blank');
  };

  // EXECUTE DELETE ENTIRE CLIENT PROFILE
  const handleExecuteDeleteClientAccount = async () => {
    if (!isAuthorizedRole || !client.id) return;

    const confirmed = await requestPasswordDeletion({
      currentUser,
      actionType: 'CLIENT_DELETE',
      entityType: 'client',
      entityId: client.id,
      entityLabel: client.name,
      changeSummary: `Permanently deleted client account "${client.name}" from 360° Profile Modal`,
      beforeSnapshot: client
    });
    if (!confirmed) {
      markSaveActionFailure();
      return;
    }

    setActiveSaveTarget('delete_client');
    setIsProcessing(true);
    try {
      const docRef = doc(db, 'clients', client.id);
      await deleteDoc(docRef);
      showNotice(isAr ? 'تم حذف ملف العميل بنجاح' : 'Client account deleted', 'success');
      setIsProcessing(false);
      setActiveSaveTarget(null);
      await new Promise((r) => setTimeout(r, 620));
      setShowDeleteClientConfirm(false);
      if (onClientDeleted) {
        onClientDeleted(client.id);
      }
      onClose();
    } catch (err: any) {
      console.error('Failed to delete client:', err);
      showNotice(err.message || 'Delete failed', 'error');
    } finally {
      setIsProcessing(false);
      setActiveSaveTarget(null);
    }
  };

  const portalDirectUrl = generateSecurePortalUrl(client) || (typeof window !== 'undefined'
    ? `${window.location.origin}/?portal=1&client=${encodeURIComponent(client.id || '')}`
    : `https://wingiconnect.com/?portal=1&client=${encodeURIComponent(client.id || '')}`);

  if (!isOpen) return null;

  // MINIMIZED DOCKED WIDGET
  if (isMinimized) {
    return (
      <div className="fixed bottom-5 right-5 z-50 animate-bounce-in font-sans shadow-2xl" dir={isRtl ? 'rtl' : 'ltr'}>
        <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-3.5 px-5 rounded-2xl border border-indigo-500/50 flex items-center gap-3.5 shadow-2xl backdrop-blur-md">
          <div className="w-9 h-9 rounded-xl bg-indigo-600 border border-indigo-400/50 flex items-center justify-center font-black text-white text-sm shadow-inner shrink-0">
            {client.name.charAt(0).toUpperCase()}
          </div>
          <div className="text-left space-y-0.5">
            <div className="font-extrabold text-white text-xs truncate max-w-[180px]">{client.name}</div>
            <div className="text-[10px] text-indigo-300 font-mono flex items-center gap-1.5">
              {isAr ? 'ملف العميل 360° (مصغّر)' : '360° Client File (Minimized)'}
            </div>
          </div>
          <div className="flex items-center gap-1.5 ml-2">
            <button
              type="button"
              onClick={() => setIsMinimized(false)}
              className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl transition text-xs font-bold flex items-center gap-1 cursor-pointer shadow-sm"
              title={isAr ? 'استعادة وتكبير ملف العميل' : 'Restore Client File'}
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>{isAr ? 'استعادة' : 'Restore'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 bg-white/10 hover:bg-rose-600 text-slate-300 hover:text-white rounded-xl transition cursor-pointer"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`fixed inset-0 z-50 font-sans transition-all duration-200 ${
      isFullScreen 
        ? 'bg-slate-950 p-0 flex flex-col' 
        : 'bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto'
    }`} dir={isRtl ? 'rtl' : 'ltr'}>
      
      <div className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col transition-all duration-200 ${
        isFullScreen 
          ? 'w-full h-full rounded-none border-none max-w-none max-h-none' 
          : 'w-full max-w-5xl rounded-3xl max-h-[94vh]'
      }`}>
        
        {/* TOP MODAL HEADER */}
        <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-4 sm:p-6 relative shrink-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-indigo-600/30 border border-indigo-400/40 flex items-center justify-center text-indigo-300 font-black text-xl shrink-0 shadow-inner">
                {client.name.charAt(0).toUpperCase()}
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight">
                    {client.name}
                  </h2>
                  <span className={`text-[10px] uppercase font-black px-2.5 py-0.5 rounded-full border ${
                    client.status === 'active' 
                      ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300' 
                      : 'bg-rose-500/20 border-rose-400/40 text-rose-300'
                  }`}>
                    {client.status}
                  </span>
                  {isAuthorizedRole ? (
                    <span className="text-[9px] font-mono bg-indigo-500/30 border border-indigo-400/30 text-indigo-200 px-2 py-0.5 rounded-full flex items-center gap-1">
                      <ShieldCheck className="w-3 h-3 text-indigo-300" />
                      360° Management Clearance
                    </span>
                  ) : (
                    <span className="text-[9px] font-mono bg-slate-800 border border-slate-700 text-slate-400 px-2 py-0.5 rounded-full flex items-center gap-1">
                      <ShieldAlert className="w-3 h-3 text-amber-400" />
                      Read-Only View
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300">
                  {client.nameAr && (
                    <span className="font-bold text-emerald-400 bg-emerald-950/60 border border-emerald-800/60 px-2 py-0.5 rounded">
                      {client.nameAr}
                    </span>
                  )}
                  <span className="font-mono text-indigo-300">ID: {client.id}</span>
                  <span className="font-mono text-indigo-200 bg-indigo-900/60 border border-indigo-700/60 px-2 py-0.5 rounded font-bold">
                    PIN: {client.passcode || (isAr ? 'غير محدد' : 'Not Set')}
                  </span>
                  {client.isFranchise && (
                    <span className="bg-purple-900/60 border border-purple-700/60 text-purple-100 px-2.5 py-0.5 rounded font-bold inline-flex items-center gap-1.5 flex-wrap">
                      <span>{isAr ? 'الشركة الأم:' : 'Parent Company:'} {client.franchiseName || client.name}</span>
                      <span className="text-purple-400">·</span>
                      <span className="text-purple-200">{isAr ? 'الفرع:' : 'Branch:'} {client.branchName || (isAr ? 'الرئيسي' : 'Main')}</span>
                    </span>
                  )}
                  <span>📍 {client.location}</span>
                </div>
              </div>
            </div>

            {/* Quick Link, Fullscreen, Minimize, and Close Buttons */}
            <div className="flex items-center gap-1.5 self-end sm:self-center">
              <button
                type="button"
                onClick={() => handleCopyLink(portalDirectUrl, 'portal_link')}
                className="px-3 py-1.5 bg-white/10 hover:bg-white/20 border border-white/15 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                title="Copy Direct Portal URL"
              >
                {copiedId === 'portal_link' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-300">{isAr ? 'تم النسخ!' : 'Copied!'}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>{isAr ? 'رابط البوابة' : 'Portal Link'}</span>
                  </>
                )}
              </button>

              <a
                href={portalDirectUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="p-2 bg-white/10 hover:bg-white/20 border border-white/15 text-white rounded-xl text-xs font-bold transition flex items-center justify-center cursor-pointer"
                title="Open Client Portal"
              >
                <ExternalLink className="w-4 h-4" />
              </a>

              {/* Minimize Button */}
              <button
                type="button"
                onClick={() => setIsMinimized(true)}
                className="p-2 bg-white/10 hover:bg-white/20 border border-white/15 text-slate-200 hover:text-white rounded-xl text-xs transition flex items-center justify-center cursor-pointer"
                title={isAr ? 'تصغير إلى أسفل الشاشة' : 'Minimize Window'}
              >
                <Minus className="w-4 h-4" />
              </button>

              {/* Fullscreen / Restore Toggle Button */}
              <button
                type="button"
                onClick={() => setIsFullScreen(!isFullScreen)}
                className="p-2 bg-white/10 hover:bg-white/20 border border-white/15 text-slate-200 hover:text-white rounded-xl text-xs transition flex items-center justify-center cursor-pointer"
                title={isFullScreen ? (isAr ? 'تصغير الحجم' : 'Exit Fullscreen') : (isAr ? 'شاشة كاملة' : 'Full Screen')}
              >
                {isFullScreen ? <Minimize2 className="w-4 h-4 text-amber-300" /> : <Maximize2 className="w-4 h-4" />}
              </button>

              {/* Close Button */}
              <button
                type="button"
                onClick={onClose}
                className="p-2 bg-white/10 hover:bg-rose-600/90 border border-white/15 text-white rounded-xl text-xs transition flex items-center justify-center cursor-pointer"
                title="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* QUICK 1-CLICK ACTIONS BAR */}
          {isAuthorizedRole && (
            <div className="mt-4 pt-4 border-t border-white/10 flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-black uppercase tracking-widest text-indigo-300 font-mono mr-1">
                {isAr ? 'إجراءات سريعة:' : 'Quick 1-Click Ops:'}
              </span>

              {/* 1-Click Pay Current Month */}
              <SaveActionButton
                type="button"
                isLoading={isProcessing && activeSaveTarget === 'mark_paid'}
                hasError={actionNotice?.type === 'error'}
                isAr={isAr}
                savingText={isAr ? 'جاري التسجيل...' : 'Recording...'}
                savedText={isAr ? 'تم السداد' : 'Paid'}
                disabled={isProcessing}
                onClick={handleMarkCurrentMonthPaid}
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-extrabold transition flex items-center gap-1.5 cursor-pointer shadow-md disabled:opacity-50"
              >
                <DollarSign className="w-3.5 h-3.5" />
                <span>{isAr ? 'دفع فاتورة هذا الشهر فوراً' : "Mark This Month's Invoice Paid"}</span>
              </SaveActionButton>

              {/* Quick Add Extra Service */}
              <button
                type="button"
                onClick={() => { setActiveTab('extra_services'); setShowAddExtraModal(true); }}
                className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl text-xs font-black transition flex items-center gap-1.5 cursor-pointer shadow-md"
              >
                <Sparkles className="w-3.5 h-3.5 text-slate-950" />
                <span>{isAr ? '+ إضافة خدمة وفاتورة إضافية' : '+ Add Extra Service & Invoice'}</span>
              </button>

              {/* Quick Add Service Log */}
              <button
                type="button"
                onClick={() => { setActiveTab('services'); setShowAddLogForm(true); }}
                className="px-3 py-1.5 bg-indigo-600/80 hover:bg-indigo-600 text-white rounded-xl text-xs font-extrabold transition flex items-center gap-1.5 cursor-pointer shadow-sm"
              >
                <ClipboardList className="w-3.5 h-3.5" />
                <span>{isAr ? 'تسجيل / إضافة تقرير خدمة' : 'Add Service Log'}</span>
              </button>

              {/* Quick Edit Profile */}
              <button
                type="button"
                onClick={() => setActiveTab('edit_profile')}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-sm"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>{isAr ? 'تعديل بيانات العقد' : 'Edit Profile & Contract'}</span>
              </button>

              {/* Send WhatsApp */}
              {onSendWhatsApp && (
                <button
                  type="button"
                  onClick={() => onSendWhatsApp(client, 'service_completed')}
                  className="px-3 py-1.5 bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 text-emerald-300 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5 text-emerald-400" />
                  <span>{isAr ? 'إرسال واتساب' : 'WhatsApp Client'}</span>
                </button>
              )}

              {/* Sync & Refresh from Cloud DB */}
              <SaveActionButton
                type="button"
                isLoading={isSyncingCloud}
                hasError={actionNotice?.type === 'error'}
                isAr={isAr}
                savingText={isAr ? 'جاري المزامنة...' : 'Syncing...'}
                savedText={isAr ? 'تم التحديث' : 'Synced'}
                disabled={isSyncingCloud}
                onClick={handleSyncCloudDatabase}
                className="px-3 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl text-xs font-extrabold transition flex items-center gap-1.5 cursor-pointer shadow-md disabled:opacity-50 ml-auto"
                title="Sync & Refresh from Cloud Database"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{isAr ? 'مزامنة وتحديث من السحاب' : 'Sync & Refresh Cloud'}</span>
              </SaveActionButton>
            </div>
          )}
        </div>

        {/* UNDO DELETED LOG BANNER */}
        {hasDeletedLog && (
          <div className="bg-amber-500 text-slate-950 px-6 py-2.5 text-xs font-black flex items-center justify-between shrink-0 shadow-md">
            <span className="flex items-center gap-2">
              <WingiInlineLoader className="w-5 h-5" />
              {isAr ? 'يوجد سجل زيارة محذوف مؤخراً. هل تريد التراجع عن الحذف؟' : 'A visit log was recently deleted. Want to restore it?'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleUndoDeleteLog}
                className="px-3 py-1 bg-slate-950 text-white rounded-lg text-xs font-black uppercase tracking-wider hover:bg-slate-900 cursor-pointer"
              >
                {isAr ? 'تراجع واستعادة (Undo)' : 'Undo & Restore'}
              </button>
              <button
                type="button"
                onClick={() => {
                  localStorage.removeItem('wingi_last_deleted_log');
                  setHasDeletedLog(false);
                }}
                className="p-1 hover:bg-black/10 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* FEEDBACK NOTICE */}
        {actionNotice && (
          <div className={`px-6 py-2.5 text-xs font-bold flex items-center justify-between transition-all shrink-0 ${
            actionNotice.type === 'success' 
              ? 'bg-emerald-500 text-white' 
              : actionNotice.type === 'error'
                ? 'bg-rose-600 text-white'
                : 'bg-indigo-600 text-white'
          }`}>
            <div className="flex items-center gap-2">
              {actionNotice.type === 'success' && (
                <AnimatedCheckmark size={18} strokeWidth={2.7} strokeColor="#ffffff" circleColor="#ffffff" />
              )}
              <span>{actionNotice.text}</span>
            </div>
            <button onClick={() => setActionNotice(null)} className="p-0.5 hover:bg-black/20 rounded">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* NAVIGATION TABS */}
        <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 pt-3 bg-slate-50 dark:bg-slate-900/50 shrink-0 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`px-4 py-2.5 font-bold text-xs sm:text-sm rounded-t-xl transition-all cursor-pointer flex items-center gap-2 border-b-2 whitespace-nowrap ${
              activeTab === 'overview'
                ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 bg-white dark:bg-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>{isAr ? 'الملف التعريفي والعقد' : 'Profile & Contract'}</span>
          </button>

          {canSeeFinancials && (
            <>
              <button
                type="button"
                onClick={() => setActiveTab('extra_services')}
                className={`px-4 py-2.5 font-bold text-xs sm:text-sm rounded-t-xl transition-all cursor-pointer flex items-center gap-2 border-b-2 whitespace-nowrap ${
                  activeTab === 'extra_services'
                    ? 'border-amber-500 text-amber-600 dark:text-amber-400 bg-white dark:bg-slate-900'
                    : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <Sparkles className="w-4 h-4 text-amber-500" />
                <span>{isAr ? 'الخدمات الإضافية وفواتيرها' : 'Extra Services & Invoices'}</span>
                <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 font-mono font-black">
                  {extraServices.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('billing')}
                className={`px-4 py-2.5 font-bold text-xs sm:text-sm rounded-t-xl transition-all cursor-pointer flex items-center gap-2 border-b-2 whitespace-nowrap ${
                  activeTab === 'billing'
                    ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 bg-white dark:bg-slate-900'
                    : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <CreditCard className="w-4 h-4" />
                <span>{isAr ? 'الفواتير والمحاسبة' : 'Invoices & Billing'}</span>
                <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-mono font-black">
                  {clientBilling.length}
                </span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setActiveTab('services')}
            className={`px-4 py-2.5 font-bold text-xs sm:text-sm rounded-t-xl transition-all cursor-pointer flex items-center gap-2 border-b-2 whitespace-nowrap ${
              activeTab === 'services'
                ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 bg-white dark:bg-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <ClipboardList className="w-4 h-4" />
            <span>{isAr ? 'سجلات الخدمات والزيارات' : 'Service Logs & Visits'}</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-mono font-black">
              {clientLogs.length}
            </span>
          </button>

          {isAuthorizedRole && (
            <button
              type="button"
              onClick={() => setActiveTab('edit_profile')}
              className={`px-4 py-2.5 font-bold text-xs sm:text-sm rounded-t-xl transition-all cursor-pointer flex items-center gap-2 border-b-2 whitespace-nowrap ${
                activeTab === 'edit_profile'
                  ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400 bg-white dark:bg-slate-900'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Edit3 className="w-4 h-4" />
              <span>{isAr ? 'تعديل البيانات' : 'Edit Profile Form'}</span>
            </button>
          )}
        </div>

        {/* TAB CONTENTS - SCROLLABLE CONTAINER */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 bg-slate-50/50 dark:bg-slate-950/50 space-y-6">
          
          {/* TAB 1: OVERVIEW & CONTRACT DETAILS */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              {/* Client Pending Balance Bar (Prepaid Deductions & Postpaid Accruals) */}
              {canSeeFinancials && (
                <ClientBalanceBar
                  client={client}
                  serviceLogs={clientLogs}
                  billingRecords={billingRecords}
                  variant="expanded"
                  showActions={isAuthorizedRole}
                  onOpenUpfrontModal={() => setShowUpfrontModal(true)}
                  onGenerateInvoice={handleGeneratePostpaidConsolidatedBill}
                  onSettlePayment={handleMarkCurrentMonthPaid}
                />
              )}

              {/* Financial & Service Quick Stats */}
              <div className={`grid gap-3 ${canSeeFinancials ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-1 sm:grid-cols-2'}`}>
                {canSeeFinancials && (
                  <>
                    <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block font-mono">
                        {isAr ? 'إجمالي الفواتير' : 'Total Invoiced'}
                      </span>
                      <span className="text-lg font-black text-slate-900 dark:text-white mt-1 block">
                        {financialSummary.totalInvoiced.toLocaleString()} <span className="text-xs font-normal text-slate-500">AED</span>
                      </span>
                    </div>

                    <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
                      <span className="text-[10px] font-black uppercase tracking-wider text-emerald-500 block font-mono">
                        {isAr ? 'المحصل / المدفوع' : 'Total Paid'}
                      </span>
                      <span className="text-lg font-black text-emerald-600 dark:text-emerald-400 mt-1 block">
                        {financialSummary.totalPaid.toLocaleString()} <span className="text-xs font-normal text-emerald-500">AED</span>
                      </span>
                    </div>

                    <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
                      <span className="text-[10px] font-black uppercase tracking-wider text-rose-500 block font-mono">
                        {isAr ? 'المتبقي / غير مسدد' : 'Outstanding Balance'}
                      </span>
                      <span className="text-lg font-black text-rose-600 dark:text-rose-400 mt-1 block">
                        {financialSummary.outstanding.toLocaleString()} <span className="text-xs font-normal text-rose-500">AED</span>
                      </span>
                    </div>
                  </>
                )}

                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
                  <span className="text-[10px] font-black uppercase tracking-wider text-indigo-500 block font-mono">
                    {isAr ? 'الزيارات المنفذة' : 'Completed Visits'}
                  </span>
                  <span className="text-lg font-black text-indigo-600 dark:text-indigo-400 mt-1 block">
                    {serviceSummary.completedVisits} <span className="text-xs font-normal text-slate-400">/ {serviceSummary.totalVisits}</span>
                  </span>
                </div>
              </div>

              {/* Client Core Information Grid */}
              <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                  <h3 className="text-sm font-black uppercase tracking-wider text-slate-800 dark:text-slate-200 flex items-center gap-2">
                    <FileText className="w-4 h-4 text-indigo-600" />
                    {isAr ? 'بيانات العقد والتشغيل' : 'Contract & Operations Specification'}
                  </h3>
                  {isAuthorizedRole && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('edit_profile')}
                      className="text-xs font-bold text-indigo-600 hover:text-indigo-700 flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      {isAr ? 'تعديل البيانات' : 'Edit Specs'}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                  <div>
                    <span className="text-slate-400 font-bold block">{isAr ? 'نوع الخدمة' : 'Service Type'}</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200 mt-0.5 block">{client.serviceType}</span>
                  </div>

                  <div>
                    <span className="text-slate-400 font-bold block">{isAr ? 'معدل التكرار المتفق عليه' : 'Agreed Frequency'}</span>
                    <span className="font-bold text-indigo-600 dark:text-indigo-400 mt-0.5 block font-mono">
                      {parseInt(String(client.frequency), 10) || 1}/month
                    </span>
                  </div>

                  {canSeeFinancials && (
                    <div>
                      <span className="text-slate-400 font-bold block">{isAr ? 'معالجة الضريبة' : 'Tax Treatment'}</span>
                      <span className="mt-0.5 inline-block">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase font-mono ${
                          client.monthlyAmountTaxType === 'tax_included'
                            ? 'bg-amber-100 text-amber-800 border border-amber-300'
                            : 'bg-blue-100 text-blue-800 border border-blue-300'
                        }`}>
                          {client.monthlyAmountTaxType === 'tax_included' ? (isAr ? 'شامل الضريبة 5%' : 'TAX INCLUDED 5%') : (isAr ? 'غير شامل الضريبة' : 'TAX EXCLUDED')}
                        </span>
                      </span>
                    </div>
                  )}

                  <div>
                    <span className="text-slate-400 font-bold block">{isAr ? 'سعة المصيدة' : 'Trap Capacity'}</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200 mt-0.5 block">{client.trapCapacity || 0} {isAr ? 'لتر' : 'Litres'}</span>
                  </div>

                  <div>
                    <span className="text-slate-400 font-bold block">{isAr ? 'عدد مصائد الدهون' : 'Number of Grease Traps'}</span>
                    <span className="font-black text-amber-700 dark:text-amber-300 mt-0.5 inline-flex items-center gap-1.5 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-0.5 rounded-lg border border-amber-200 dark:border-amber-800 font-mono">
                      🛢️ {getClientTrapCount(client)} {isAr ? (getClientTrapCount(client) === 1 ? 'مصيدة' : 'مصائد') : (getClientTrapCount(client) === 1 ? 'Trap' : 'Traps')}
                    </span>
                    {client.trapLabels && client.trapLabels.some(l => l && l.trim()) && (
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {Array.from({ length: getClientTrapCount(client) }, (_, i) => (
                          <span key={i} className="text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-1.5 py-0.5 rounded font-mono">
                            #{i + 1}{client.trapLabels?.[i] ? `: ${client.trapLabels[i]}` : ''}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {canSeeFinancials && (
                    <>
                      <div>
                        <span className="text-slate-400 font-bold block">{isAr ? 'سعر التنظيف الواحد' : 'Price Per Clean'}</span>
                        <span className="font-bold text-emerald-600 dark:text-emerald-400 mt-0.5 block font-mono">
                          {client.pricePerClean} AED <span className="text-[10px] text-slate-400 font-normal">({isAr ? 'بدون ضريبة' : 'Excl. Tax'})</span>
                        </span>
                      </div>

                      <div className="bg-indigo-50/70 dark:bg-indigo-950/40 p-2.5 rounded-xl border border-indigo-100 dark:border-indigo-900/50">
                        <span className="text-indigo-900 dark:text-indigo-300 font-bold block text-[11px]">{isAr ? 'المبلغ الشهري الأساسي (بدون ضريبة)' : 'Full Monthly Base (Tax Excl.)'}</span>
                        <span className="font-black text-indigo-700 dark:text-indigo-300 text-sm mt-0.5 block font-mono">
                          {(client.monthlyAmountExclTax ? Number(client.monthlyAmountExclTax) : ((client.pricePerClean || 0) * (parseInt(String(client.frequency), 10) || 1))).toLocaleString()} AED
                        </span>
                      </div>

                      <div className="bg-amber-50/70 dark:bg-amber-950/40 p-2.5 rounded-xl border border-amber-100 dark:border-amber-900/50">
                        <span className="text-amber-900 dark:text-amber-300 font-bold block text-[11px]">{isAr ? 'ضريبة القيمة المضافة الإماراتية 5%' : 'UAE 5% VAT'}</span>
                        <span className="font-black text-amber-700 dark:text-amber-400 text-sm mt-0.5 block font-mono">
                          +{Math.round((client.monthlyAmountExclTax ? Number(client.monthlyAmountExclTax) : ((client.pricePerClean || 0) * (parseInt(String(client.frequency), 10) || 1))) * 0.05 * 100) / 100} AED
                        </span>
                      </div>

                      <div className="bg-emerald-50/70 dark:bg-emerald-950/40 p-2.5 rounded-xl border border-emerald-100 dark:border-emerald-900/50">
                        <span className="text-emerald-900 dark:text-emerald-300 font-black block text-[11px]">{isAr ? 'إجمالي السعر الشهري (شامل الضريبة)' : 'Total Monthly Price (Incl. VAT)'}</span>
                        <span className="font-black text-emerald-600 dark:text-emerald-400 text-sm mt-0.5 block font-mono">
                          {(client.monthlyAmountInclTax ?? (Math.round((client.monthlyAmountExclTax ? Number(client.monthlyAmountExclTax) : ((client.pricePerClean || 0) * (parseInt(String(client.frequency), 10) || 1))) * 1.05 * 100) / 100)).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
                        </span>
                      </div>
                    </>
                  )}

                  <div>
                    <span className="text-slate-400 font-bold block">{isAr ? 'توقيت الدفع' : 'Payment Timing'}</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200 mt-0.5 block capitalize">{client.paymentTiming || 'postpaid'}</span>
                  </div>

                  <div>
                    <span className="text-slate-400 font-bold block">{isAr ? 'طريقة السداد' : 'Payment Mode'}</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200 mt-0.5 block capitalize">{client.paymentType || 'monthly'}</span>
                  </div>

                  <div>
                    <span className="text-slate-400 font-bold block">{isAr ? 'بداية العقد' : 'Start Date'}</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200 mt-0.5 block">{client.startDate || 'N/A'}</span>
                  </div>

                  <div>
                    <span className="text-slate-400 font-bold block">{isAr ? 'نهاية العقد' : 'End Date'}</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200 mt-0.5 block">{client.endDate || 'N/A'}</span>
                  </div>

                  <div>
                    <span className="text-slate-400 font-bold block">{isAr ? 'مدة العقد' : 'Duration'}</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200 mt-0.5 block">{client.duration || 'N/A'}</span>
                  </div>

                  <div>
                    <span className="text-slate-400 font-bold block">{isAr ? 'رقم الهاتف الأساسي' : 'Primary Phone'}</span>
                    <a href={`tel:${client.phone}`} className="font-bold text-indigo-600 hover:underline mt-0.5 block">{client.phone}</a>
                  </div>

                  <div>
                    <span className="text-slate-400 font-bold block">{isAr ? 'رمز الدخول للبوابة' : 'Portal Passcode'}</span>
                    <span className="font-mono font-bold text-slate-800 dark:text-slate-200 mt-0.5 block">{client.passcode || 'Not Set'}</span>
                  </div>

                  <div>
                    <span className="text-slate-400 font-bold block">{isAr ? 'الرخصة التجارية' : 'Trade License'}</span>
                    <span className="font-mono font-bold text-slate-800 dark:text-slate-200 mt-0.5 block">{client.tradeLicense || 'N/A'}</span>
                  </div>

                  <div>
                    <span className="text-slate-400 font-bold block">{isAr ? 'لغة بوابة العميل المفضلة' : 'Preferred Portal Language'}</span>
                    <span className="font-bold text-indigo-600 dark:text-indigo-400 mt-0.5 block">
                      {client.preferredLanguage === 'ar' ? 'العربية (Arabic)' : 'English (EN)'}
                    </span>
                  </div>
                </div>

                {/* Price & Frequency Calculation Formula Banner */}
                {canSeeFinancials && (
                  <div className="p-3 bg-slate-100 dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700 text-[11px] font-mono flex items-center justify-between flex-wrap gap-2 text-slate-600 dark:text-slate-300">
                    <span>
                      Formula: (Price Per Clean {client.pricePerClean} AED × {parseInt(String(client.frequency), 10) || 1} times/month) + 5% UAE VAT = <strong className="text-emerald-600 dark:text-emerald-400">{(Math.round((client.monthlyAmountExclTax ? Number(client.monthlyAmountExclTax) : ((client.pricePerClean || 0) * (parseInt(String(client.frequency), 10) || 1))) * 1.05 * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED / Month</strong>
                    </span>
                    <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400">
                      {WINGI_COMPANY_INFO.nameEn}
                    </span>
                  </div>
                )}

                {client.notes && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                    <span className="text-slate-400 font-bold block mb-1">{isAr ? 'ملاحظات العقد:' : 'Contract Notes:'}</span>
                    <p className="p-3 bg-slate-50 dark:bg-slate-800 rounded-xl text-slate-700 dark:text-slate-300 italic">
                      &ldquo;{client.notes}&rdquo;
                    </p>
                  </div>
                )}

                {client.contractTerms && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                    <span className="text-slate-400 font-bold block mb-1">{isAr ? 'ملخص الشروط (AI Analyzed):' : 'Contract Terms Summary:'}</span>
                    <p className="p-3 bg-indigo-50/50 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900 rounded-xl text-slate-700 dark:text-slate-300 whitespace-pre-line leading-relaxed">
                      {client.contractTerms}
                    </p>
                  </div>
                )}
              </div>

              {/* OUT-OF-CONTRACT EXTRA SERVICES CALLOUT CARD */}
              {canSeeFinancials && (
                <div className="p-5 bg-gradient-to-r from-amber-500/10 via-slate-900 to-indigo-950 text-white rounded-2xl border border-amber-500/30 shadow-md">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Sparkles className="w-5 h-5 text-amber-400" />
                        <h4 className="text-sm font-black uppercase tracking-wider text-amber-300">
                          {isAr ? 'نظام الخدمات الإضافية والفوترة المستقلة (خارج العقد)' : 'Extra Out-of-Contract Services & Invoicing'}
                        </h4>
                        <span className="bg-amber-400 text-slate-950 text-[10px] font-black px-2 py-0.5 rounded-full font-mono">
                          {extraServices.length} {isAr ? 'خدمات مسجلة' : 'Recorded'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
                        {isAr
                          ? 'إذا رغب العميل في طلب تنظيف إضافي، شفط طارئ، تسليك خطوط، أو صيانة خارج التكرار والمبلغ المتفق عليه في العقد، يمكنك تسجيل بيانات الخدمة (التاريخ، الوقت، السعر، واسم الخدمة) وإصدار فاتورة ضريبية رسمية مستقلة فوراً.'
                          : 'If the client requests extra services outside the agreed frequency and contract amount, record service details (Date, Time, Price, Service Name) and issue a dedicated UAE VAT Tax Invoice instantly.'}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {isAuthorizedRole && (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveTab('extra_services');
                            setShowAddExtraModal(true);
                          }}
                          className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-lg"
                        >
                          <Plus className="w-4 h-4" />
                          <span>{isAr ? '+ إضافة خدمة وفاتورة' : '+ Add Extra Service'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setActiveTab('extra_services')}
                        className="px-3.5 py-2 bg-white/10 hover:bg-white/20 text-white text-xs font-bold rounded-xl transition cursor-pointer"
                      >
                        {isAr ? 'عرض الكل' : 'View All'} ({extraServices.length})
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 1.5: EXTRA SERVICES & AD-HOC TAX INVOICING */}
          {activeTab === 'extra_services' && canSeeFinancials && (
            <div className="space-y-6">
              {/* Header & Quick Add */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
                <div>
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-5 h-5 text-amber-500" />
                    <h3 className="text-sm font-black uppercase tracking-wider text-slate-800 dark:text-slate-200">
                      {isAr ? 'سجل الخدمات الإضافية والفواتير الضريبية المستقلة' : 'Extra Services & Ad-Hoc Tax Invoices'}
                    </h3>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {isAr
                      ? 'خدمات خارج نطاق العقد الدوري (شفط طارئ، تسليك بالضغط العالي، تنظيف إضافي). تحتسب بمبلغ مستقل مع 5% ضريبة وتصدر لها فاتورة ضريبية فورية.'
                      : 'Out-of-contract extra services (emergency suction, line jetting, descaling). Billed separately with 5% UAE VAT and instant tax invoices.'}
                  </p>
                </div>

                {isAuthorizedRole && (
                  <button
                    type="button"
                    onClick={() => setShowAddExtraModal(true)}
                    className="px-4 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl text-xs font-black transition flex items-center gap-1.5 cursor-pointer shadow-md self-start sm:self-auto"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{isAr ? 'إضافة خدمة إضافية جديدة' : 'Add New Extra Service'}</span>
                  </button>
                )}
              </div>

              {/* Extra Services Financial Summary Chips */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block font-mono">
                    {isAr ? 'عدد الخدمات الإضافية' : 'Extra Services Count'}
                  </span>
                  <span className="text-lg font-black text-slate-900 dark:text-white mt-1 block">
                    {extraServices.length}
                  </span>
                </div>

                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] font-black uppercase tracking-wider text-indigo-500 block font-mono">
                    {isAr ? 'المبلغ الأساسي (بدون ضريبة)' : 'Net Amount (Excl. Tax)'}
                  </span>
                  <span className="text-lg font-black text-indigo-600 dark:text-indigo-400 mt-1 block font-mono">
                    {extraServices.reduce((sum, x) => sum + (Number(x.priceExclTax) || 0), 0).toLocaleString()} <span className="text-xs font-normal text-slate-400">AED</span>
                  </span>
                </div>

                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] font-black uppercase tracking-wider text-amber-500 block font-mono">
                    {isAr ? 'ضريبة القيمة المضافة (5%)' : 'UAE 5% VAT Total'}
                  </span>
                  <span className="text-lg font-black text-amber-600 dark:text-amber-400 mt-1 block font-mono">
                    +{extraServices.reduce((sum, x) => sum + (Number(x.vatAmount) || 0), 0).toFixed(2)} <span className="text-xs font-normal text-slate-400">AED</span>
                  </span>
                </div>

                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] font-black uppercase tracking-wider text-emerald-500 block font-mono">
                    {isAr ? 'إجمالي الفواتير الصادرة' : 'Total Gross Invoiced'}
                  </span>
                  <span className="text-lg font-black text-emerald-600 dark:text-emerald-400 mt-1 block font-mono">
                    {extraServices.reduce((sum, x) => sum + (Number(x.totalPrice) || 0), 0).toLocaleString()} <span className="text-xs font-normal text-slate-400">AED</span>
                  </span>
                </div>
              </div>

              {/* Extra Services List */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
                {extraServices.length === 0 ? (
                  <div className="p-12 text-center text-slate-400 space-y-3">
                    <Sparkles className="w-12 h-12 mx-auto text-amber-400/60" />
                    <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
                      {isAr ? 'لا توجد خدمات إضافية مسجلة لهذا العميل حتى الآن' : 'No extra services recorded for this client yet.'}
                    </p>
                    <p className="text-xs text-slate-400 max-w-md mx-auto">
                      {isAr
                        ? 'عندما يطلب العميل خدمة إضافية خارج العقد (شفط طوارئ، تسليك مجاري، تنظيف خارج التكرار)، انقر على الزر أدناه لإدخال التاريخ والوقت والسعر وإصدار الفاتورة فوراً.'
                        : 'When the client requests an extra visit or emergency cleaning outside their contract, click below to record date, time, price and generate a tax invoice.'}
                    </p>
                    {isAuthorizedRole && (
                      <button
                        type="button"
                        onClick={() => setShowAddExtraModal(true)}
                        className="mt-2 px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl text-xs font-black transition cursor-pointer shadow-sm inline-flex items-center gap-1.5"
                      >
                        <Plus className="w-4 h-4" />
                        <span>{isAr ? 'إضافة خدمة إضافية الآن' : 'Add Extra Service Now'}</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[10px] font-black uppercase tracking-wider text-slate-400 font-mono">
                          <th className="py-3.5 px-4">{isAr ? 'اسم الخدمة' : 'Service Name'}</th>
                          <th className="py-3.5 px-4">{isAr ? 'التاريخ والوقت' : 'Date & Time'}</th>
                          <th className="py-3.5 px-4">{isAr ? 'السعر (بدون ضريبة)' : 'Price (Excl. Tax)'}</th>
                          <th className="py-3.5 px-4">{isAr ? 'الضريبة 5%' : '5% VAT'}</th>
                          <th className="py-3.5 px-4">{isAr ? 'الإجمالي (AED)' : 'Total (AED)'}</th>
                          <th className="py-3.5 px-4">{isAr ? 'حالة الفاتورة' : 'Invoice Status'}</th>
                          <th className="py-3.5 px-4 text-right">{isAr ? 'الإجراءات والفاتورة' : 'Actions & Invoice'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {extraServices.map((extra) => {
                          const linkedInvoice = clientBilling.find(b => b.id === extra.invoiceId || b.extraServiceId === extra.id);
                          const isPaid = linkedInvoice?.status === 'paid' || extra.status === 'paid';
                          return (
                            <tr key={extra.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition">
                              <td className="py-3 px-4 font-bold text-slate-800 dark:text-slate-200">
                                <div className="flex items-center gap-2">
                                  <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                                  <span className="font-extrabold">{extra.serviceName}</span>
                                </div>
                                {extra.notes && (
                                  <p className="text-[11px] text-slate-400 font-normal italic mt-0.5 line-clamp-1">
                                    &ldquo;{extra.notes}&rdquo;
                                  </p>
                                )}
                              </td>

                              <td className="py-3 px-4 text-slate-600 dark:text-slate-300 font-mono text-[11px]">
                                <div className="font-bold flex items-center gap-1">
                                  <Calendar className="w-3 h-3 text-slate-400" />
                                  <span>{extra.date}</span>
                                </div>
                                {extra.time && (
                                  <div className="text-slate-400 flex items-center gap-1 mt-0.5">
                                    <Clock className="w-3 h-3" />
                                    <span>{extra.time}</span>
                                  </div>
                                )}
                              </td>

                              <td className="py-3 px-4 font-black font-mono text-indigo-600 dark:text-indigo-400">
                                {extra.priceExclTax} AED
                              </td>

                              <td className="py-3 px-4 font-bold font-mono text-amber-600 dark:text-amber-400">
                                +{extra.vatAmount} AED
                              </td>

                              <td className="py-3 px-4 font-black font-mono text-emerald-600 dark:text-emerald-400 text-sm">
                                {extra.totalPrice} AED
                              </td>

                              <td className="py-3 px-4">
                                {extra.invoiceIssued || linkedInvoice ? (
                                  <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${
                                    isPaid
                                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                      : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                                  }`}>
                                    {isPaid ? (isAr ? 'مدفوعة' : 'PAID') : (isAr ? 'مفوترة - بانتظار السداد' : 'INVOICED')}
                                  </span>
                                ) : (
                                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-500 border border-slate-200 dark:border-slate-700">
                                    {isAr ? 'غير مفوترة' : 'NOT INVOICED'}
                                  </span>
                                )}
                              </td>

                              <td className="py-3 px-4 text-right">
                                <div className="flex items-center justify-end gap-1.5 flex-wrap">
                                  {/* Print / View Official UAE Tax Invoice */}
                                  <button
                                    type="button"
                                    onClick={() => setSelectedExtraInvoiceToPrint({ extra, invoice: linkedInvoice })}
                                    className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 rounded-lg text-[11px] font-bold transition flex items-center gap-1 cursor-pointer border border-indigo-200 dark:border-indigo-800"
                                    title="View & Print Official UAE Tax Invoice"
                                  >
                                    <Printer className="w-3.5 h-3.5" />
                                    <span>{isAr ? 'الفاتورة الضريبية' : 'Tax Invoice'}</span>
                                  </button>

                                  {/* Share via WhatsApp */}
                                  <button
                                    type="button"
                                    onClick={() => handleShareExtraInvoiceWhatsApp(extra, linkedInvoice)}
                                    className="p-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-lg transition cursor-pointer border border-emerald-200"
                                    title="Send WhatsApp Tax Invoice"
                                  >
                                    <MessageSquare className="w-3.5 h-3.5" />
                                  </button>

                                  {/* Issue invoice if not yet issued */}
                                  {!extra.invoiceIssued && !linkedInvoice && isAuthorizedRole && (
                                    <button
                                      type="button"
                                      onClick={() => handleIssueInvoiceForExistingExtra(extra)}
                                      className="px-2 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg text-[11px] font-black transition cursor-pointer shadow-xs"
                                      title="Issue UAE Tax Invoice"
                                    >
                                      {isAr ? 'إصدار فاتورة' : 'Issue Invoice'}
                                    </button>
                                  )}

                                  {/* Toggle Paid / Unpaid */}
                                  {linkedInvoice && isAuthorizedRole && (
                                    <button
                                      type="button"
                                      onClick={() => handleToggleInvoiceStatus(linkedInvoice)}
                                      className={`p-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer border ${
                                        isPaid
                                          ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200'
                                          : 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-600'
                                      }`}
                                      title={isPaid ? 'Mark as Unpaid' : 'Mark as Paid'}
                                    >
                                      <CheckCircle className="w-3.5 h-3.5" />
                                    </button>
                                  )}

                                  {/* Delete */}
                                  {isAuthorizedRole && (
                                    <button
                                      type="button"
                                      onClick={() => setExtraToDelete(extra)}
                                      className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950 rounded-lg transition cursor-pointer"
                                      title="Delete Extra Service"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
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
                )}
              </div>
            </div>
          )}

          {/* TAB 2: INVOICES & BILLING 360° */}
          {activeTab === 'billing' && canSeeFinancials && (
            <div className="space-y-6">
              {/* Dynamic Client Pending Balance Bar */}
              <ClientBalanceBar
                client={client}
                serviceLogs={clientLogs}
                billingRecords={billingRecords}
                variant="expanded"
                showActions={isAuthorizedRole}
                onOpenUpfrontModal={() => setShowUpfrontModal(true)}
                onGenerateInvoice={handleGeneratePostpaidConsolidatedBill}
                onSettlePayment={handleMarkCurrentMonthPaid}
              />

              {/* Invoices Header & Add Button */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
                <div>
                  <h3 className="text-sm font-black uppercase tracking-wider text-slate-800 dark:text-slate-200">
                    {isAr ? 'سجل الفواتير والمدفوعات' : 'Client Invoices & Collections'}
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {isAr ? 'يمكنك تسجيل السداد، أو إضافة وتعديل وحذف أي فاتورة مباشرة من هنا' : 'Record payments, add invoices, edit, or delete billing records directly.'}
                  </p>
                </div>

                {isAuthorizedRole && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAddInvoiceForm(!showAddInvoiceForm)}
                      className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-sm"
                    >
                      <Plus className="w-4 h-4" />
                      <span>{showAddInvoiceForm ? (isAr ? 'إلغاء' : 'Cancel') : (isAr ? 'إضافة فاتورة' : 'Add Invoice')}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* ADD INVOICE INLINE FORM */}
              {showAddInvoiceForm && isAuthorizedRole && (
                <form onSubmit={handleCreateInvoice} className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-indigo-200 dark:border-indigo-800 shadow-md space-y-4 animate-fade-in">
                  <h4 className="text-xs font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5">
                    <Plus className="w-4 h-4" />
                    {isAr ? 'إنشاء فاتورة جديدة للعميل' : 'Create New Invoice Record'}
                  </h4>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                    <div>
                      <label className="font-bold text-slate-600 dark:text-slate-300 block mb-1">{isAr ? 'فترة الفاتورة' : 'Billing Period'}</label>
                      <input
                        type="text"
                        value={newInvoicePeriod}
                        onChange={(e) => setNewInvoicePeriod(e.target.value)}
                        placeholder="e.g. August 2026"
                        required
                        className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-medium"
                      />
                    </div>

                    <div>
                      <label className="font-bold text-slate-600 dark:text-slate-300 block mb-1">{isAr ? 'المبلغ المستحق (AED)' : 'Amount Due (AED)'}</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={newInvoiceAmount}
                        onChange={(e) => setNewInvoiceAmount(Number(e.target.value))}
                        required
                        className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-indigo-600"
                      />
                    </div>

                    <div>
                      <label className="font-bold text-slate-600 dark:text-slate-300 block mb-1">{isAr ? 'تاريخ الاستحقاق' : 'Due Date'}</label>
                      <input
                        type="date"
                        value={newInvoiceDueDate}
                        onChange={(e) => setNewInvoiceDueDate(e.target.value)}
                        required
                        className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-medium"
                      />
                    </div>

                    <div>
                      <label className="font-bold text-slate-600 dark:text-slate-300 block mb-1">{isAr ? 'حالة الفاتورة' : 'Payment Status'}</label>
                      <select
                        value={newInvoiceStatus}
                        onChange={(e) => setNewInvoiceStatus(e.target.value as BillingStatus)}
                        className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold"
                      >
                        <option value="unpaid">{isAr ? 'غير مدفوعة (Unpaid)' : 'Unpaid'}</option>
                        <option value="paid">{isAr ? 'مدفوعة بالكامل (Paid)' : 'Paid'}</option>
                        <option value="late">{isAr ? 'متأخرة (Late / Overdue)' : 'Late / Overdue'}</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="font-bold text-slate-600 dark:text-slate-300 block mb-1 text-xs">{isAr ? 'ملاحظات إضافية' : 'Notes / Payment Method'}</label>
                    <input
                      type="text"
                      value={newInvoiceNotes}
                      onChange={(e) => setNewInvoiceNotes(e.target.value)}
                      placeholder={isAr ? 'مثال: تم التحويل عبر الحساب البنكي / نقداً' : 'e.g. Paid via Bank Transfer / Cash receipt #102'}
                      className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                    />
                  </div>

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowAddInvoiceForm(false)}
                      className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold cursor-pointer"
                    >
                      {isAr ? 'إلغاء' : 'Cancel'}
                    </button>
                    <SaveActionButton
                      type="submit"
                      isLoading={isProcessing && activeSaveTarget === 'create_invoice'}
                      hasError={actionNotice?.type === 'error'}
                      isAr={isAr}
                      savingText={isAr ? 'جاري حفظ الفاتورة...' : 'Saving Invoice...'}
                      savedText={isAr ? 'تم الحفظ' : 'Saved'}
                      disabled={isProcessing}
                      className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-extrabold cursor-pointer shadow-md disabled:opacity-50"
                    >
                      {isAr ? 'حفظ الفاتورة' : 'Save Invoice Record'}
                    </SaveActionButton>
                  </div>
                </form>
              )}

              {/* INVOICE LIST TABLE */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
                {clientBilling.length === 0 ? (
                  <div className="p-12 text-center text-slate-400 space-y-2">
                    <CreditCard className="w-10 h-10 mx-auto text-slate-300 opacity-60" />
                    <p className="text-sm font-bold">{isAr ? 'لا توجد فواتير مسجلة لهذا العميل بعد.' : 'No invoices recorded for this client yet.'}</p>
                    {isAuthorizedRole && (
                      <p className="text-xs">{isAr ? 'انقر على "إضافة فاتورة" أو "دفع فاتورة هذا الشهر فوراً" أعلاه.' : 'Click "Add Invoice" or "Mark This Month\'s Invoice Paid" to generate one.'}</p>
                    )}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[10px] font-black uppercase tracking-wider text-slate-400 font-mono">
                          <th className="py-3.5 px-4">{isAr ? 'الفترة' : 'Billing Period'}</th>
                          <th className="py-3.5 px-4">{isAr ? 'المستحق' : 'Amount Due'}</th>
                          <th className="py-3.5 px-4">{isAr ? 'المدفوع' : 'Amount Paid'}</th>
                          <th className="py-3.5 px-4">{isAr ? 'الاستحقاق / السداد' : 'Due / Paid Date'}</th>
                          <th className="py-3.5 px-4">{isAr ? 'الحالة' : 'Status'}</th>
                          {isAuthorizedRole && <th className="py-3.5 px-4 text-right">{isAr ? 'الإجراءات' : 'Actions'}</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {clientBilling.map((record) => (
                          <tr key={record.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition">
                            <td className="py-3 px-4 font-bold text-slate-800 dark:text-slate-200">
                              {record.billingPeriod || 'N/A'}
                            </td>
                            <td className="py-3 px-4 font-black font-mono text-slate-900 dark:text-white">
                              {record.amountDue} AED
                            </td>
                            <td className="py-3 px-4 font-black font-mono text-emerald-600 dark:text-emerald-400">
                              {record.amountPaid || 0} AED
                            </td>
                            <td className="py-3 px-4 text-slate-500 font-mono text-[11px]">
                              <div>Due: {record.dueDate || 'N/A'}</div>
                              {record.paidDate && (
                                <div className="text-emerald-600 font-semibold">Paid: {record.paidDate}</div>
                              )}
                            </td>
                            <td className="py-3 px-4">
                              <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${
                                record.status === 'paid'
                                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                  : record.status === 'late'
                                    ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                                    : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                              }`}>
                                {record.status}
                              </span>
                            </td>
                            {isAuthorizedRole && (
                              <td className="py-3 px-4 text-right">
                                <div className="flex items-center justify-end gap-1.5">
                                  {/* Toggle Paid / Unpaid */}
                                  <button
                                    type="button"
                                    onClick={() => handleToggleInvoiceStatus(record)}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition flex items-center gap-1 cursor-pointer border ${
                                      record.status === 'paid'
                                        ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200'
                                        : 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-600 shadow-xs'
                                    }`}
                                    title={record.status === 'paid' ? 'Mark as Unpaid' : 'Mark as Paid'}
                                  >
                                    <CheckSquare className="w-3.5 h-3.5" />
                                    <span>{record.status === 'paid' ? (isAr ? 'إلغاء الدفع' : 'Set Unpaid') : (isAr ? 'تسجيل السداد' : 'Mark Paid')}</span>
                                  </button>

                                  {/* Delete Invoice */}
                                  <button
                                    type="button"
                                    onClick={() => setInvoiceToDelete(record)}
                                    className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950 rounded-lg transition cursor-pointer"
                                    title="Delete invoice record"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: SERVICE LOGS & VISITS 360° */}
          {activeTab === 'services' && (
            <div className="space-y-6">
              {/* Service Logs Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
                <div>
                  <h3 className="text-sm font-black uppercase tracking-wider text-slate-800 dark:text-slate-200">
                    {isAr ? 'تقارير وزيارات الخدمة' : 'Service Reports & Visit Logs'}
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {isAr ? 'يمكنك إضافة زيارة جديدة، أو إعادة جدولة أي موعد، أو حذف وتعديل السجلات مباشرة' : 'Add new visit logs, reschedule visits, or delete/modify service records directly.'}
                  </p>
                </div>

                {isAuthorizedRole && (
                  <button
                    type="button"
                    onClick={() => setShowAddLogForm(!showAddLogForm)}
                    className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-sm self-start sm:self-auto"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{showAddLogForm ? (isAr ? 'إلغاء' : 'Cancel') : (isAr ? 'إضافة تقرير خدمة' : 'Add Service Log')}</span>
                  </button>
                )}
              </div>

              {/* ADD SERVICE LOG INLINE FORM */}
              {showAddLogForm && isAuthorizedRole && (
                <form onSubmit={handleCreateServiceLog} className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-indigo-200 dark:border-indigo-800 shadow-md space-y-4 animate-fade-in">
                  <h4 className="text-xs font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5">
                    <Plus className="w-4 h-4" />
                    {isAr ? 'تسجيل تقرير خدمة جديد' : 'Record New Service Report'}
                  </h4>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                    <div>
                      <label className="font-bold text-slate-600 dark:text-slate-300 block mb-1">{isAr ? 'تاريخ الخدمة' : 'Service Date'}</label>
                      <input
                        type="date"
                        value={newLogDate}
                        onChange={(e) => setNewLogDate(e.target.value)}
                        required
                        className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-medium"
                      />
                    </div>

                    <div>
                      <label className="font-bold text-slate-600 dark:text-slate-300 block mb-1">{isAr ? 'حالة الزيارة' : 'Visit Status'}</label>
                      <select
                        value={newLogStatus}
                        onChange={(e) => setNewLogStatus(e.target.value as ServiceLogStatus)}
                        className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold"
                      >
                        <option value="done">{isAr ? 'منفذة بنجاح (Done)' : 'Done / Completed'}</option>
                        <option value="rescheduled">{isAr ? 'معاد جدولتها (Rescheduled)' : 'Rescheduled'}</option>
                        <option value="cancelled">{isAr ? 'ملغية (Cancelled)' : 'Cancelled'}</option>
                      </select>
                    </div>

                    {newLogStatus === 'rescheduled' && (
                      <div>
                        <label className="font-bold text-slate-600 dark:text-slate-300 block mb-1">{isAr ? 'الموعد الجديد' : 'Rescheduled Date'}</label>
                        <input
                          type="date"
                          value={newLogRescheduledDate}
                          onChange={(e) => setNewLogRescheduledDate(e.target.value)}
                          required
                          className="w-full p-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 rounded-xl font-medium"
                        />
                      </div>
                    )}

                    <div>
                      <label className="font-bold text-slate-600 dark:text-slate-300 block mb-1">{isAr ? 'وقت البدء - الانتهاء' : 'Time In - Out'}</label>
                      <div className="flex gap-2">
                        <input
                          type="time"
                          value={newLogTimeIn}
                          onChange={(e) => setNewLogTimeIn(e.target.value)}
                          className="w-1/2 p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
                        />
                        <input
                          type="time"
                          value={newLogTimeOut}
                          onChange={(e) => setNewLogTimeOut(e.target.value)}
                          className="w-1/2 p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="font-bold text-slate-600 dark:text-slate-300 block mb-1">{isAr ? 'اسم المستلم / الموقع' : 'Signee / Receiver Name'}</label>
                      <input
                        type="text"
                        value={newLogSignee}
                        onChange={(e) => setNewLogSignee(e.target.value)}
                        placeholder="e.g. Branch Manager"
                        className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="font-bold text-slate-600 dark:text-slate-300 block mb-1 text-xs">{isAr ? 'ملاحظات وتفاصيل التقرير' : 'Service Notes / Comments'}</label>
                    <textarea
                      rows={2}
                      value={newLogComments}
                      onChange={(e) => setNewLogComments(e.target.value)}
                      placeholder={isAr ? 'تم تنظيف وتفريغ مصيدة الشحوم بالكامل والتحقق من سلامة الأنابيب' : 'Completed full grease trap extraction and maintenance check.'}
                      className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                    />
                  </div>

                  {/* Trap-Tagged Visit Photos Upload */}
                  {newLogStatus === 'done' && (() => {
                    const trapCount = getClientTrapCount(client);
                    return (
                      <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[10.5px] font-black uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                            <Camera className="w-3.5 h-3.5 text-indigo-600" />
                            {isAr ? 'استيراد صور الزيارة (مصنفة برقم المصيدة)' : 'Import Visit Photos (Tagged by Grease Trap #)'}
                          </span>
                          <span className="text-[10px] font-mono font-bold bg-amber-100 text-amber-900 px-2 py-0.5 rounded-md border border-amber-200">
                            {trapCount} {isAr ? 'مصائد مسجلة' : (trapCount === 1 ? 'Trap Registered' : 'Traps Registered')}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {/* Before Photos */}
                          <div className="space-y-2 bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <span className="text-[10px] font-black uppercase text-amber-700">
                                {isAr ? `صور قبل التنظيف (${newLogBeforeMedia.length})` : `Before Photos (${newLogBeforeMedia.length})`}
                              </span>
                              {trapCount > 1 && (
                                <select
                                  value={newLogActiveBeforeTrap}
                                  onChange={(e) => setNewLogActiveBeforeTrap(Number(e.target.value) || 1)}
                                  className="text-[10px] font-bold bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-2 py-0.5"
                                >
                                  {Array.from({ length: trapCount }, (_, idx) => (
                                    <option key={idx + 1} value={idx + 1}>
                                      {getTrapDisplayLabel(client, idx + 1, isAr)}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {newLogBeforeMedia.map((url, idx) => (
                                <div key={idx} className="relative w-20 h-16 rounded-lg overflow-hidden border border-slate-200 bg-slate-950">
                                  <img src={url} alt={`Before ${idx + 1}`} className="w-full h-full object-cover" />
                                  <span className="absolute top-0.5 left-0.5 bg-indigo-600 text-white text-[8px] font-black font-mono px-1 rounded">
                                    T#{newLogBeforeMeta[idx]?.trapNumber || 1}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setNewLogBeforeMedia(prev => prev.filter((_, i) => i !== idx));
                                      setNewLogBeforeMeta(prev => prev.filter((_, i) => i !== idx));
                                    }}
                                    className="absolute top-0.5 right-0.5 bg-black/70 text-white rounded-full p-0.5 hover:bg-rose-600 cursor-pointer"
                                  >
                                    <X className="w-2.5 h-2.5" />
                                  </button>
                                </div>
                              ))}
                              <label className="w-24 h-16 border-2 border-dashed border-amber-300 hover:border-indigo-500 rounded-lg flex flex-col items-center justify-center text-center cursor-pointer text-[9px] font-bold text-slate-600 hover:text-indigo-600 bg-amber-50/30">
                                <Plus className="w-3.5 h-3.5 mb-0.5" />
                                <span>{trapCount > 1 ? (isAr ? `مصيدة #${newLogActiveBeforeTrap}` : `Trap #${newLogActiveBeforeTrap}`) : (isAr ? 'إضافة صورة' : 'Add Photo')}</span>
                                <input
                                  type="file"
                                  accept="image/*"
                                  multiple
                                  onChange={(e) => handleNewLogMediaUpload(e, 'before')}
                                  className="hidden"
                                />
                              </label>
                            </div>
                          </div>

                          {/* After Photos */}
                          <div className="space-y-2 bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <span className="text-[10px] font-black uppercase text-emerald-700">
                                {isAr ? `صور بعد التنظيف (${newLogAfterMedia.length})` : `After Photos (${newLogAfterMedia.length})`}
                              </span>
                              {trapCount > 1 && (
                                <select
                                  value={newLogActiveAfterTrap}
                                  onChange={(e) => setNewLogActiveAfterTrap(Number(e.target.value) || 1)}
                                  className="text-[10px] font-bold bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg px-2 py-0.5"
                                >
                                  {Array.from({ length: trapCount }, (_, idx) => (
                                    <option key={idx + 1} value={idx + 1}>
                                      {getTrapDisplayLabel(client, idx + 1, isAr)}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {newLogAfterMedia.map((url, idx) => (
                                <div key={idx} className="relative w-20 h-16 rounded-lg overflow-hidden border border-slate-200 bg-slate-950">
                                  <img src={url} alt={`After ${idx + 1}`} className="w-full h-full object-cover" />
                                  <span className="absolute top-0.5 left-0.5 bg-indigo-600 text-white text-[8px] font-black font-mono px-1 rounded">
                                    T#{newLogAfterMeta[idx]?.trapNumber || 1}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setNewLogAfterMedia(prev => prev.filter((_, i) => i !== idx));
                                      setNewLogAfterMeta(prev => prev.filter((_, i) => i !== idx));
                                    }}
                                    className="absolute top-0.5 right-0.5 bg-black/70 text-white rounded-full p-0.5 hover:bg-rose-600 cursor-pointer"
                                  >
                                    <X className="w-2.5 h-2.5" />
                                  </button>
                                </div>
                              ))}
                              <label className="w-24 h-16 border-2 border-dashed border-emerald-300 hover:border-indigo-500 rounded-lg flex flex-col items-center justify-center text-center cursor-pointer text-[9px] font-bold text-slate-600 hover:text-indigo-600 bg-emerald-50/30">
                                <Plus className="w-3.5 h-3.5 mb-0.5" />
                                <span>{trapCount > 1 ? (isAr ? `مصيدة #${newLogActiveAfterTrap}` : `Trap #${newLogActiveAfterTrap}`) : (isAr ? 'إضافة صورة' : 'Add Photo')}</span>
                                <input
                                  type="file"
                                  accept="image/*"
                                  multiple
                                  onChange={(e) => handleNewLogMediaUpload(e, 'after')}
                                  className="hidden"
                                />
                              </label>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowAddLogForm(false)}
                      className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold cursor-pointer"
                    >
                      {isAr ? 'إلغاء' : 'Cancel'}
                    </button>
                    <SaveActionButton
                      type="submit"
                      isLoading={isProcessing && activeSaveTarget === 'create_log'}
                      hasError={actionNotice?.type === 'error'}
                      isAr={isAr}
                      savingText={isAr ? 'جاري حفظ التقرير...' : 'Saving Log...'}
                      savedText={isAr ? 'تم الحفظ' : 'Saved'}
                      disabled={isProcessing}
                      className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-extrabold cursor-pointer shadow-md disabled:opacity-50"
                    >
                      {isAr ? 'حفظ تقرير الخدمة' : 'Save Service Log'}
                    </SaveActionButton>
                  </div>
                </form>
              )}

              {/* SERVICE LOGS FEED */}
              {clientLogs.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-12 text-center text-slate-400 space-y-2">
                  <ClipboardList className="w-10 h-10 mx-auto text-slate-300 opacity-60" />
                  <p className="text-sm font-bold">{isAr ? 'لا توجد تقارير خدمة مسجلة لهذا العميل بعد.' : 'No service logs recorded for this client yet.'}</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {clientLogs.map((log) => (
                    <div
                      key={log.id}
                      className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs hover:border-indigo-300 transition space-y-3"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                        <div className="flex items-center gap-2.5">
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${
                            log.status === 'done'
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200'
                              : log.status === 'rescheduled'
                                ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200'
                                : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200'
                          }`}>
                            {log.status}
                          </span>
                          <span className="font-bold text-xs text-slate-800 dark:text-slate-200 font-mono">
                            📅 {formatDateDDMMYYYY(getEffectiveServiceLogDate(log) || log.originalDate)}
                          </span>
                          {log.rescheduledDate && log.originalDate && log.rescheduledDate !== log.originalDate && (
                            <span className="text-xs text-amber-600 font-bold">
                              (Scheduled: {formatDateDDMMYYYY(log.originalDate)})
                            </span>
                          )}
                          {(log.timeIn || log.timeOut) && (
                            <span className="text-[11px] text-slate-400 font-mono">
                              ({log.timeIn || '??'} - {log.timeOut || '??'})
                            </span>
                          )}
                        </div>

                        {/* Action Buttons for Log */}
                        {isAuthorizedRole && (
                          <div className="flex items-center gap-1.5">
                            {/* Reschedule Button */}
                            <button
                              type="button"
                              onClick={() => setRescheduleModalData({ log, newDate: getEffectiveServiceLogDate(log) || getLocalDateStr(), reason: '' })}
                              className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-lg text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                              title="Reschedule this visit"
                            >
                              <Calendar className="w-3.5 h-3.5" />
                              <span>{isAr ? 'إعادة جدولة' : 'Reschedule'}</span>
                            </button>

                            {/* Delete Log Button */}
                            <button
                              type="button"
                              onClick={() => setLogToDelete(log)}
                              className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950 rounded-lg transition cursor-pointer"
                              title="Delete service log"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </div>

                      {log.comments && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed font-medium">
                          {log.comments}
                        </p>
                      )}

                      {(() => {
                        const bList = Array.from(new Set([log.beforePicture, ...(log.beforeMedia || [])].filter(Boolean))) as string[];
                        const aList = Array.from(new Set([log.afterPicture, ...(log.afterMedia || [])].filter(Boolean))) as string[];
                        if (bList.length === 0 && aList.length === 0) return null;
                        return (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {bList.map((url, idx) => {
                              const info = resolveMediaTrapInfo(log, 'before', url, idx);
                              return (
                                <div key={`b-${idx}`} className="relative w-16 h-12 rounded-lg overflow-hidden border border-amber-200 bg-slate-950">
                                  <img src={url} alt={`Before ${idx + 1}`} className="w-full h-full object-cover" />
                                  <span className="absolute bottom-0 inset-x-0 bg-amber-600/90 text-white text-[7px] font-black text-center">
                                    {info.trapNumber ? getTrapShortBadge(info.trapNumber, isAr) : (isAr ? 'قبل' : 'BEFORE')}
                                  </span>
                                </div>
                              );
                            })}
                            {aList.map((url, idx) => {
                              const info = resolveMediaTrapInfo(log, 'after', url, idx);
                              return (
                                <div key={`a-${idx}`} className="relative w-16 h-12 rounded-lg overflow-hidden border border-emerald-200 bg-slate-950">
                                  <img src={url} alt={`After ${idx + 1}`} className="w-full h-full object-cover" />
                                  <span className="absolute bottom-0 inset-x-0 bg-emerald-600/90 text-white text-[7px] font-black text-center">
                                    {info.trapNumber ? getTrapShortBadge(info.trapNumber, isAr) : (isAr ? 'بعد' : 'AFTER')}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })()}

                      <div className="flex flex-wrap items-center justify-between text-[11px] text-slate-400 pt-1">
                        {log.clientSigneeName && (
                          <span className="font-medium">Signee: <strong className="text-slate-700 dark:text-slate-300">{log.clientSigneeName}</strong></span>
                        )}
                        {log.updatedAt && (
                          <span className="font-mono text-[10px]">Updated: {new Date(log.updatedAt).toLocaleDateString()}</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: EDIT PROFILE SPECIFICATION (LIVE EDIT FORM) */}
          {activeTab === 'edit_profile' && isAuthorizedRole && (
            <form onSubmit={handleSaveProfileChanges} className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-6">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-white flex items-center gap-2">
                    <Edit3 className="w-4 h-4 text-indigo-600" />
                    {isAr ? 'تعديل بيانات العميل والعقد' : 'Edit Client Profile & Contract'}
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {isAr ? 'التعديلات تحفظ مباشرة في قاعدة البيانات المركزية' : 'Changes are updated directly in cloud Firestore.'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                {/* Client Name EN */}
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">{isAr ? 'اسم العميل (إنجليزي)' : 'Client Name (EN)'}</label>
                  <input
                    type="text"
                    value={editFormData.name}
                    onChange={(e) => setEditFormData({ ...editFormData, name: e.target.value })}
                    required
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold"
                  />
                </div>

                {/* Client Name AR */}
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">{isAr ? 'اسم العميل (عربي)' : 'Client Name (AR)'}</label>
                  <input
                    type="text"
                    value={editFormData.nameAr || ''}
                    onChange={(e) => setEditFormData({ ...editFormData, nameAr: e.target.value })}
                    placeholder="اسم المطعم أو المنشأة"
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-right"
                  />
                </div>

                {/* Phone */}
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">{isAr ? 'رقم الهاتف' : 'Phone Number'}</label>
                  <input
                    type="text"
                    value={editFormData.phone}
                    onChange={(e) => setEditFormData({ ...editFormData, phone: e.target.value })}
                    required
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-medium font-mono"
                  />
                </div>

                {/* Location */}
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">{isAr ? 'العنوان / الموقع' : 'Location / Address'}</label>
                  <input
                    type="text"
                    value={editFormData.location}
                    onChange={(e) => setEditFormData({ ...editFormData, location: e.target.value })}
                    required
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-medium"
                  />
                </div>

                {/* Service Type */}
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">{isAr ? 'نوع الخدمة' : 'Service Type'}</label>
                  <select
                    value={editFormData.serviceType}
                    onChange={(e) => setEditFormData({ ...editFormData, serviceType: e.target.value as ServiceType })}
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold"
                  >
                    <option value="GTC">GTC</option>
                    <option value="GTC & MAINTENANCE">GTC & Maintenance</option>
                    <option value="GTC & DRAINAIGE MAINTENANCE">GTC & Drainage Maintenance</option>
                    <option value="DRAINAIGE MAINTENANCE">Drainage Maintenance</option>
                    <option value="MAINTENANCE">Maintenance</option>
                  </select>
                </div>

                {/* Agreed Frequency in Times */}
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    {isAr ? 'معدل التكرار (مرات / شهر)' : 'Agreed Frequency (Times / Month)'}
                  </label>
                  <select
                    value={editFormData.frequency}
                    onChange={(e) => {
                      const newFreq = e.target.value;
                      const fTimes = parseInt(String(newFreq), 10) || 1;
                      const currentMonthly = Number(editFormData.monthlyAmountExclTax) || 0;
                      if (currentMonthly > 0) {
                        setEditFormData({
                          ...editFormData,
                          frequency: newFreq,
                          pricePerClean: Math.round((currentMonthly / fTimes) * 100) / 100
                        });
                      } else {
                        const ppc = Number(editFormData.pricePerClean) || 150;
                        setEditFormData({
                          ...editFormData,
                          frequency: newFreq,
                          monthlyAmountExclTax: Math.round(ppc * fTimes * 100) / 100
                        });
                      }
                    }}
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold"
                  >
                    <option value="1">1 {isAr ? 'مرة واحدة / شهر' : 'time/month (1 Time)'}</option>
                    <option value="2">2 {isAr ? 'مرتان / شهر' : 'times/month (2 Times)'}</option>
                    <option value="3">3 {isAr ? '٣ مرات / شهر' : 'times/month (3 Times)'}</option>
                    <option value="4">4 {isAr ? '٤ مرات / شهر' : 'times/month (4 Times)'}</option>
                    <option value="5">5 {isAr ? '٥ مرات / شهر' : 'times/month (5 Times)'}</option>
                    <option value="6">6 {isAr ? '٦ مرات / شهر' : 'times/month (6 Times)'}</option>
                    <option value="8">8 {isAr ? '٨ مرات / شهر' : 'times/month (8 Times)'}</option>
                    <option value="10">10 {isAr ? '١٠ مرات / شهر' : 'times/month (10 Times)'}</option>
                    <option value="14">14 {isAr ? '١٤ مرة / شهر' : 'times/month (14 Times)'}</option>
                    <option value="30">30 {isAr ? '٣٠ مرة / شهر (يومياً)' : 'times/month (Daily)'}</option>
                  </select>
                </div>

                {/* Full Monthly Amount & Tax Included Toggle */}
                <div className="sm:col-span-2 bg-indigo-50/50 dark:bg-indigo-950/30 p-3.5 rounded-2xl border border-indigo-100 dark:border-indigo-900/60 space-y-2">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <label className="font-bold text-indigo-950 dark:text-indigo-200 block text-xs">
                      {isAr ? 'المبلغ الشهري الإجمالي المكتوب' : 'Full Monthly Amount Typed'}
                    </label>
                    <div className="flex items-center gap-1 bg-white dark:bg-slate-900 p-1 rounded-xl border border-indigo-200 dark:border-indigo-800 text-[11px] font-bold">
                      <button
                        type="button"
                        onClick={() => setEditFormData({ ...editFormData, monthlyAmountTaxType: 'tax_excluded' })}
                        className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                          editFormData.monthlyAmountTaxType !== 'tax_included'
                            ? 'bg-indigo-600 text-white font-black shadow-xs'
                            : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                        }`}
                      >
                        {isAr ? 'غير شامل الضريبة (Excl. Tax)' : 'Not Including Tax'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditFormData({ ...editFormData, monthlyAmountTaxType: 'tax_included' })}
                        className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                          editFormData.monthlyAmountTaxType === 'tax_included'
                            ? 'bg-amber-500 text-slate-950 font-black shadow-xs'
                            : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                        }`}
                      >
                        {isAr ? 'شامل الضريبة 5% (Incl. Tax)' : 'Including Tax 5%'}
                      </button>
                    </div>
                  </div>

                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-indigo-600 font-black text-xs select-none">
                      AED
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={editFormData.monthlyAmountTyped ?? editFormData.monthlyAmountExclTax ?? 0}
                      onChange={(e) => {
                        const val = Number(e.target.value) || 0;
                        setEditFormData({
                          ...editFormData,
                          monthlyAmountTyped: val
                        });
                      }}
                      required
                      className="w-full pl-12 pr-3 py-2.5 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 rounded-xl font-mono font-black text-indigo-950 dark:text-indigo-200 text-base"
                    />
                  </div>
                  <p className="text-[10.5px] text-slate-500 dark:text-slate-400 font-medium">
                    {editFormData.monthlyAmountTaxType === 'tax_included' 
                      ? (isAr ? 'المبلغ المكتوب يتضمن ضريبة القيمة المضافة 5%. سيتم خصم الضريبة بحساب الصافي للمواصفات والتقارير.' : 'The typed amount INCLUDES 5% VAT. Reports and tax filings will automatically compute base net.')
                      : (isAr ? 'المبلغ المكتوب هو الصافي بدون ضريبة. سيتم إضافة 5% ضريبة فوق المبلغ في التقارير والفواتير.' : 'The typed amount EXCLUDES 5% VAT. 5% VAT will be calculated on top for reports and tax invoices.')}
                  </p>
                </div>

                {/* Price Per Clean (Auto-calculated) */}
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    {isAr ? 'سعر التنظيف الواحد' : 'Price Per Clean'}
                  </label>
                  <input
                    type="number"
                    readOnly
                    value={(() => {
                      const fTimes = parseInt(String(editFormData.frequency), 10) || 1;
                      const isTaxIncl = editFormData.monthlyAmountTaxType === 'tax_included';
                      const typedVal = Number(editFormData.monthlyAmountTyped) || 0;
                      const base = isTaxIncl ? Math.round((typedVal / 1.05) * 100) / 100 : typedVal;
                      return fTimes > 0 ? Math.round((base / fTimes) * 100) / 100 : 0;
                    })()}
                    className="w-full p-2.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-emerald-600 font-mono"
                  />
                </div>

                {/* Status */}
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">{isAr ? 'حالة العقد' : 'Contract Status'}</label>
                  <select
                    value={editFormData.status}
                    onChange={(e) => setEditFormData({ ...editFormData, status: e.target.value as ContractStatus })}
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold"
                  >
                    <option value="active">Active</option>
                    <option value="suspended">Suspended</option>
                    <option value="expired">Expired</option>
                    <option value="completed">Completed</option>
                  </select>
                </div>

                {/* Billing Timing (Prepaid vs Postpaid) */}
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    {isAr ? 'نظام الفوترة والتوقيت' : 'Billing Timing'}
                  </label>
                  <select
                    value={editFormData.paymentTiming || 'prepaid'}
                    onChange={(e) => setEditFormData({ ...editFormData, paymentTiming: e.target.value as 'prepaid' | 'postpaid' })}
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-indigo-600"
                  >
                    <option value="prepaid">{isAr ? 'دفع مسبق (خصم بعد كل خدمة)' : 'Prepaid (Deductions per Clean)'}</option>
                    <option value="postpaid">{isAr ? 'دفع آجل (مديونية تتراكم بالسالب)' : 'Postpaid (Accrues Negative Debt)'}</option>
                  </select>
                </div>

                {/* Payment Due Period */}
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    {isAr ? 'فترة استحقاق الفاتورة' : 'Payment Due Window'}
                  </label>
                  <select
                    value={editFormData.paymentDuePeriod || '1-5'}
                    onChange={(e) => setEditFormData({ ...editFormData, paymentDuePeriod: e.target.value })}
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-semibold"
                  >
                    <option value="1-5">1 - 5 of month (١ - ٥ من الشهر)</option>
                    <option value="5-10">5 - 10 of month (٥ - ١٠ من الشهر)</option>
                    <option value="10-15">10 - 15 of month (١٠ - ١٥ من الشهر)</option>
                    <option value="15-20">15 - 20 of month (١٥ - ٢٠ من الشهر)</option>
                    <option value="20-25">20 - 25 of month (٢٠ - ٢٥ من الشهر)</option>
                    <option value="25-31">25 - 31 of month (٢٥ - ٣١ من الشهر)</option>
                  </select>
                </div>

                {/* Trap Capacity */}
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">{isAr ? 'سعة المصيدة (لتر)' : 'Trap Capacity (Litres)'}</label>
                  <input
                    type="number"
                    min="0"
                    value={editFormData.trapCapacity || 0}
                    onChange={(e) => setEditFormData({ ...editFormData, trapCapacity: Number(e.target.value) })}
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
                  />
                </div>

                {/* Number of Grease Traps */}
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">{isAr ? 'عدد مصائد الدهون' : 'Number of Grease Traps'}</label>
                  <input
                    type="number"
                    min="1"
                    max="30"
                    value={editFormData.numberOfTraps || 1}
                    onChange={(e) => {
                      const val = Math.max(1, Math.min(30, parseInt(e.target.value, 10) || 1));
                      setEditFormData({ ...editFormData, numberOfTraps: val });
                    }}
                    className="w-full p-2.5 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl font-mono font-bold"
                  />
                </div>

                {(editFormData.numberOfTraps || 1) > 1 && (
                  <div className="sm:col-span-2 lg:col-span-3 p-3 bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800 rounded-xl space-y-2">
                    <label className="font-bold text-amber-900 dark:text-amber-200 block text-[11px]">
                      {isAr ? 'مسميات / مواقع مصائد الدهون (اختياري):' : 'Grease Trap Labels / Locations (Optional):'}
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {Array.from({ length: Math.max(1, editFormData.numberOfTraps || 1) }, (_, idx) => (
                        <div key={idx} className="flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 rounded-lg px-2 py-1">
                          <span className="text-[10px] font-black font-mono bg-amber-600 text-white px-1.5 py-0.5 rounded">#{idx + 1}</span>
                          <input
                            type="text"
                            value={editFormData.trapLabels?.[idx] || ''}
                            onChange={(e) => {
                              const nextLabels = [...(editFormData.trapLabels || [])];
                              while (nextLabels.length < (editFormData.numberOfTraps || 1)) nextLabels.push('');
                              nextLabels[idx] = e.target.value;
                              setEditFormData({ ...editFormData, trapLabels: nextLabels });
                            }}
                            placeholder={isAr ? `مصيدة #${idx + 1}` : `Trap #${idx + 1} location`}
                            className="w-full text-xs bg-transparent focus:outline-none"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Contract Start Date */}
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">{isAr ? 'تاريخ البدء' : 'Start Date'}</label>
                  <input
                    type="date"
                    value={editFormData.startDate || ''}
                    onChange={(e) => setEditFormData({ ...editFormData, startDate: e.target.value })}
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
                  />
                </div>

                {/* Contract End Date */}
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">{isAr ? 'تاريخ الانتهاء' : 'End Date'}</label>
                  <input
                    type="date"
                    value={editFormData.endDate || ''}
                    onChange={(e) => setEditFormData({ ...editFormData, endDate: e.target.value })}
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
                  />
                </div>

                {/* Passcode */}
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">{isAr ? 'رمز مرور البوابة' : 'Portal Passcode (4 Digits)'}</label>
                  <input
                    type="text"
                    maxLength={6}
                    value={editFormData.passcode || ''}
                    onChange={(e) => setEditFormData({ ...editFormData, passcode: e.target.value })}
                    placeholder="••••"
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-mono"
                  />
                </div>

                {/* Preferred App Language */}
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">{isAr ? 'لغة بوابة العميل المفضلة' : 'Preferred Portal Language'}</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setEditFormData({ ...editFormData, preferredLanguage: 'en' })}
                      className={`p-2.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        (editFormData.preferredLanguage || 'en') === 'en'
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      English (EN)
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditFormData({ ...editFormData, preferredLanguage: 'ar' })}
                      className={`p-2.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        editFormData.preferredLanguage === 'ar'
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      العربية (Arabic)
                    </button>
                  </div>
                </div>
              </div>

              {/* Live UAE 5% VAT Calculation Breakdown in Edit Form */}
              {(() => {
                const fTimes = parseInt(String(editFormData.frequency), 10) || 1;
                const isTaxIncl = editFormData.monthlyAmountTaxType === 'tax_included';
                const typedVal = Number(editFormData.monthlyAmountTyped) || 0;
                let mBase = 0;
                let vat = 0;
                let total = 0;

                if (isTaxIncl) {
                  total = typedVal;
                  mBase = Math.round((typedVal / 1.05) * 100) / 100;
                  vat = Math.round((total - mBase) * 100) / 100;
                } else {
                  mBase = typedVal;
                  vat = Math.round(mBase * 0.05 * 100) / 100;
                  total = Math.round((mBase + vat) * 100) / 100;
                }
                const cleanPrice = fTimes > 0 ? Math.round((mBase / fTimes) * 100) / 100 : 0;

                return (
                  <div className="p-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white rounded-2xl border border-indigo-500/30 shadow-md">
                    <div className="flex items-center justify-between border-b border-white/10 pb-2.5 mb-3 flex-wrap gap-2">
                      <span className="text-[10.5px] font-mono font-bold uppercase tracking-wider text-indigo-300">
                        {isAr ? '⚡ احتساب ضريبة القيمة المضافة الإماراتية 5% (UAE FTA VAT)' : '⚡ Official UAE 5% VAT System Calculation'}
                      </span>
                      <span className="text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 px-2 py-0.5 rounded-full font-mono font-bold">
                        {fTimes}/month
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      <div>
                        <span className="text-[10px] text-slate-400 block">{isAr ? 'المبلغ الشهري الأساسي' : 'Monthly Base (Excl. Tax)'}</span>
                        <span className="text-sm font-bold font-mono text-white">{mBase.toLocaleString()} AED</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-amber-400 block">{isAr ? 'ضريبة القيمة المضافة (5%)' : 'UAE 5% VAT Amount'}</span>
                        <span className="text-sm font-bold font-mono text-amber-300">+{vat.toFixed(2)} AED</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-emerald-400 block">{isAr ? 'إجمالي السعر الشهري' : 'Total Price (Incl. VAT)'}</span>
                        <span className="text-sm font-black font-mono text-emerald-400">{total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-indigo-300 block">{isAr ? 'سعر التنظيف الواحد' : 'Price Per Clean'}</span>
                        <span className="text-sm font-bold font-mono text-indigo-200">{cleanPrice.toLocaleString()} AED</span>
                      </div>
                    </div>
                    <p className="text-[10px] text-slate-400 mt-2.5 pt-2 border-t border-white/10 font-mono">
                      Tax Treatment: <strong className="text-amber-300">{isTaxIncl ? 'TAX INCLUDED (شامل الضريبة)' : 'TAX EXCLUDED (غير شامل الضريبة)'}</strong> • Formula: ({cleanPrice} AED × {fTimes}/month) + 5% VAT ({vat} AED) = <strong className="text-emerald-300">{total} AED / month</strong>
                    </p>
                  </div>
                );
              })()}

              {/* Notes */}
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1 text-xs">{isAr ? 'ملاحظات إضافية' : 'Internal Notes'}</label>
                <textarea
                  rows={3}
                  value={editFormData.notes || ''}
                  onChange={(e) => setEditFormData({ ...editFormData, notes: e.target.value })}
                  placeholder="Special instructions, contact preferences, or billing agreements..."
                  className="w-full p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                />
              </div>

              {/* Form Buttons */}
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowDeleteClientConfirm(true)}
                  className="px-4 py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>{isAr ? 'حذف ملف العميل نهائياً' : 'Delete Client Account'}</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab('overview')}
                    className="px-4 py-2.5 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    {isAr ? 'إلغاء' : 'Cancel'}
                  </button>
                  <SaveActionButton
                    type="submit"
                    isLoading={isProcessing && activeSaveTarget === 'edit_profile'}
                    hasError={actionNotice?.type === 'error'}
                    isAr={isAr}
                    savingText={isAr ? 'جاري الحفظ...' : 'Saving Changes...'}
                    savedText={isAr ? 'تم الحفظ' : 'Saved'}
                    disabled={isProcessing}
                    className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer shadow-md disabled:opacity-50"
                  >
                    {isAr ? 'حفظ كافة التغييرات' : 'Save All Changes'}
                  </SaveActionButton>
                </div>
              </div>
            </form>
          )}

        </div>
      </div>

      {/* CUSTOM CONFIRMATION MODAL: DELETE SERVICE LOG */}
      {logToDelete && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-fade-in">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-extrabold text-slate-900 dark:text-white text-base">
                  {isAr ? 'حذف تقرير الخدمة؟' : 'Delete Service Report?'}
                </h3>
                <p className="text-xs text-slate-400">
                  {isAr ? 'تأكيد حذف تقرير الزيارة المؤرخ في:' : 'Confirm deleting log dated:'} <span className="font-mono font-bold text-slate-700 dark:text-slate-200">{formatDateDDMMYYYY(logToDelete.originalDate)}</span>
                </p>
              </div>
            </div>

            <div className="bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl text-xs text-slate-600 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700">
              <div className="font-bold text-slate-700 dark:text-slate-200 mb-0.5">Status: <span className="uppercase text-indigo-600 font-black">{logToDelete.status}</span></div>
              {logToDelete.comments && <p className="italic">&ldquo;{logToDelete.comments}&rdquo;</p>}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setLogToDelete(null)}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <SaveActionButton
                type="button"
                isLoading={isProcessing && activeSaveTarget === 'delete_log'}
                hasError={actionNotice?.type === 'error'}
                isAr={isAr}
                savingText={isAr ? 'جارٍ الحذف...' : 'Deleting...'}
                savedText={isAr ? 'تم الحذف' : 'Deleted'}
                disabled={isProcessing}
                onClick={handleExecuteDeleteServiceLog}
                className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black transition cursor-pointer shadow-md disabled:opacity-50 flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isAr ? 'تأكيد الحذف' : 'Yes, Delete Log'}</span>
              </SaveActionButton>
            </div>
          </div>
        </div>
      )}

      {/* CUSTOM MODAL: RESCHEDULE SERVICE LOG */}
      {rescheduleModalData && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-fade-in">
          <form onSubmit={handleExecuteReschedule} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 flex items-center justify-center shrink-0">
                <Calendar className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-extrabold text-slate-900 dark:text-white text-base">
                  {isAr ? 'إعادة جدولة الزيارة' : 'Reschedule Service Visit'}
                </h3>
                <p className="text-xs text-slate-400">
                  {isAr ? 'الموعد الأصلي:' : 'Original date:'} <span className="font-mono font-bold text-slate-700 dark:text-slate-200">{formatDateDDMMYYYY(rescheduleModalData.log.originalDate)}</span>
                </p>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">{isAr ? 'الموعد الجديد (YYYY-MM-DD)' : 'New Service Date'}</label>
                <input
                  type="date"
                  value={rescheduleModalData.newDate}
                  onChange={(e) => setRescheduleModalData({ ...rescheduleModalData, newDate: e.target.value })}
                  required
                  className="w-full p-2.5 bg-amber-50/50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700 rounded-xl font-bold font-mono"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">{isAr ? 'سبب إعادة الجدولة / ملاحظات' : 'Reason / Reschedule Notes'}</label>
                <input
                  type="text"
                  value={rescheduleModalData.reason}
                  onChange={(e) => setRescheduleModalData({ ...rescheduleModalData, reason: e.target.value })}
                  placeholder={isAr ? 'طلب العميل التأجيل / إغلاق الفرن' : 'e.g. Client requested deferral / Kitchen closed'}
                  className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRescheduleModalData(null)}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <SaveActionButton
                type="submit"
                isLoading={isProcessing && activeSaveTarget === 'reschedule'}
                hasError={actionNotice?.type === 'error'}
                isAr={isAr}
                savingText={isAr ? 'جارٍ الحفظ...' : 'Saving...'}
                savedText={isAr ? 'تمت الجدولة' : 'Saved'}
                disabled={isProcessing}
                className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-black transition cursor-pointer shadow-md disabled:opacity-50 flex items-center gap-1.5"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{isAr ? 'تأكيد الجدولة' : 'Save Reschedule'}</span>
              </SaveActionButton>
            </div>
          </form>
        </div>
      )}

      {/* CUSTOM CONFIRMATION MODAL: DELETE INVOICE */}
      {invoiceToDelete && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-fade-in">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-extrabold text-slate-900 dark:text-white text-base">
                  {isAr ? 'حذف سجل الفاتورة؟' : 'Delete Invoice Record?'}
                </h3>
                <p className="text-xs text-slate-400">
                  {isAr ? 'تأكيد حذف فاتورة فترة:' : 'Period:'} <strong className="text-slate-800 dark:text-slate-200">{invoiceToDelete.billingPeriod}</strong> ({invoiceToDelete.amountDue} AED)
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setInvoiceToDelete(null)}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <SaveActionButton
                type="button"
                isLoading={isProcessing && activeSaveTarget === 'delete_invoice'}
                hasError={actionNotice?.type === 'error'}
                isAr={isAr}
                savingText={isAr ? 'جارٍ الحذف...' : 'Deleting...'}
                savedText={isAr ? 'تم الحذف' : 'Deleted'}
                disabled={isProcessing}
                onClick={handleExecuteDeleteInvoice}
                className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black transition cursor-pointer shadow-md disabled:opacity-50 flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isAr ? 'تأكيد الحذف' : 'Yes, Delete Invoice'}</span>
              </SaveActionButton>
            </div>
          </div>
        </div>
      )}

      {/* CUSTOM CONFIRMATION MODAL: DELETE CLIENT ACCOUNT */}
      {showDeleteClientConfirm && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-fade-in">
          <div className="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900 rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-black text-rose-600 text-base">
                  {isAr ? 'تحذير: حذف ملف العميل نهائياً' : 'CRITICAL: Delete Client Profile'}
                </h3>
                <p className="text-xs text-slate-400">
                  {isAr ? `هل أنت متأكد تماماً من حذف العميل (${client.name})؟` : `Are you sure you want to permanently delete (${client.name})?`}
                </p>
              </div>
            </div>

            <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 p-3 rounded-xl border border-rose-200 dark:border-rose-900">
              {isAr ? 'سيتم حذف جميع البيانات التشغيلية وسجلات الفواتير الخاصة بهذا العميل ولا يمكن التراجع عن هذه العملية.' : 'This will remove the client profile and cannot be undone.'}
            </p>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowDeleteClientConfirm(false)}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <SaveActionButton
                type="button"
                isLoading={isProcessing && activeSaveTarget === 'delete_client'}
                hasError={actionNotice?.type === 'error'}
                isAr={isAr}
                savingText={isAr ? 'جارٍ الحذف...' : 'Deleting...'}
                savedText={isAr ? 'تم الحذف' : 'Deleted'}
                disabled={isProcessing}
                onClick={handleExecuteDeleteClientAccount}
                className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black transition cursor-pointer shadow-md disabled:opacity-50 flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isAr ? 'نعم، حذف الحساب نهائياً' : 'Confirm Permanent Delete'}</span>
              </SaveActionButton>
            </div>
          </div>
        </div>
      )}

      {/* Advance Upfront / Prepaid Multi-Month Payment Modal */}
      {showUpfrontModal && (
        <RecordUpfrontPaymentModal
          isOpen={showUpfrontModal}
          onClose={() => setShowUpfrontModal(false)}
          clients={[client]}
          initialClient={client}
          currentUser={currentUser}
          onSuccess={() => {
            showNotice(isAr ? 'تم تسجيل الدفعة المقدمة بنجاح!' : 'Advance payment recorded successfully!', 'success');
          }}
        />
      )}

      {/* MODAL 1: ADD EXTRA SERVICE & ISSUE EXTRA TAX INVOICE */}
      {showAddExtraModal && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-xs animate-fade-in font-sans overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 max-w-xl w-full shadow-2xl space-y-4 my-8">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-amber-500/20 text-amber-500 flex items-center justify-center">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-900 dark:text-white text-base">
                    {isAr ? 'إضافة خدمة إضافية خارج العقد' : 'Add Out-of-Contract Extra Service'}
                  </h3>
                  <p className="text-xs text-slate-400">
                    {isAr ? 'العميل:' : 'Client:'} <strong className="text-slate-700 dark:text-slate-200">{client.name}</strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAddExtraModal(false)}
                className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl text-slate-400 hover:text-slate-600 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* PRESET CHIPS */}
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                {isAr ? 'اختر خدمة سريعة أو حدد مخصص:' : 'Quick Service Presets:'}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { name: 'Emergency Grease Trap Suction', nameAr: 'شفط طوارئ لمصيدة الشحوم', price: 350 },
                  { name: 'Drainage Line High-Pressure Jetting', nameAr: 'تسليك خطوط الصرف بالضغط العالي', price: 450 },
                  { name: 'Chemical Descaling & Pipe Degreasing', nameAr: 'إزالة التكلسات والشحوم الكيميائية', price: 400 },
                  { name: 'Manhole & Gully Trap Cleaning', nameAr: 'تنظيف المناهل ومصائد المياه الخارجية', price: 300 },
                  { name: 'Extra Out-of-Contract Visit', nameAr: 'زيارة وتنظيف إضافي خارج العقد', price: client.pricePerClean || 250 },
                  { name: 'Custom', nameAr: 'خدمة مخصصة أخرى', price: 300 }
                ].map((preset) => {
                  const isSelected = extraServiceName === preset.name;
                  return (
                    <button
                      key={preset.name}
                      type="button"
                      onClick={() => {
                        setExtraServiceName(preset.name);
                        setExtraServicePriceExclTax(preset.price);
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition border cursor-pointer ${
                        isSelected
                          ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-xs'
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {isAr ? preset.nameAr : preset.name} ({preset.price} AED)
                    </button>
                  );
                })}
              </div>
            </div>

            <form onSubmit={handleCreateExtraService} className="space-y-4">
              {extraServiceName === 'Custom' && (
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1 text-xs">
                    {isAr ? 'اسم الخدمة المخصصة' : 'Custom Service Name'} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder={isAr ? 'مثال: شفط مصيدة إضافية في الطابق السفلي' : 'e.g. Basement Sub-Trap Emergency Pumping'}
                    value={extraServiceCustomName}
                    onChange={(e) => setExtraServiceCustomName(e.target.value)}
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                {/* Date */}
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    {isAr ? 'تاريخ الخدمة' : 'Service Date'} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={extraServiceDate}
                    onChange={(e) => setExtraServiceDate(e.target.value)}
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-medium"
                  />
                </div>

                {/* Time */}
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    {isAr ? 'وقت الخدمة' : 'Service Time'}
                  </label>
                  <input
                    type="time"
                    value={extraServiceTime}
                    onChange={(e) => setExtraServiceTime(e.target.value)}
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-medium"
                  />
                </div>

                {/* Price Excl Tax */}
                <div>
                  <label className="font-bold text-indigo-700 dark:text-indigo-400 block mb-1">
                    {isAr ? 'السعر (بدون ضريبة)' : 'Price (Excl. Tax)'} <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-indigo-600 font-bold text-xs select-none">
                      AED
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      required
                      value={extraServicePriceExclTax}
                      onChange={(e) => setExtraServicePriceExclTax(Number(e.target.value) || 0)}
                      className="w-full pl-11 pr-2.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-indigo-200 dark:border-indigo-800 rounded-xl font-mono font-black text-indigo-600 dark:text-indigo-400"
                    />
                  </div>
                </div>
              </div>

              {/* UAE 5% VAT Calculation Live Card */}
              {(() => {
                const net = Number(extraServicePriceExclTax) || 0;
                const vat = Math.round(net * 0.05 * 100) / 100;
                const total = Math.round((net + vat) * 100) / 100;
                return (
                  <div className="p-3.5 bg-slate-900 text-white rounded-2xl border border-amber-500/40 shadow-sm">
                    <div className="text-[10px] font-mono text-amber-300 font-bold uppercase tracking-wider mb-2 flex items-center justify-between">
                      <span>{isAr ? 'احتساب الفاتورة الضريبية الرسمية (UAE FTA VAT)' : 'Official UAE VAT Tax Invoice Calculation'}</span>
                      <span className="text-emerald-400 font-black">{WINGI_COMPANY_INFO.trn}</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs text-center">
                      <div className="bg-white/5 p-2 rounded-xl">
                        <span className="text-[10px] text-slate-400 block">{isAr ? 'الصافي' : 'Base Net'}</span>
                        <span className="font-bold font-mono text-white">{net} AED</span>
                      </div>
                      <div className="bg-amber-500/10 p-2 rounded-xl border border-amber-500/20">
                        <span className="text-[10px] text-amber-300 block">{isAr ? 'الضريبة (5%)' : '5% VAT'}</span>
                        <span className="font-bold font-mono text-amber-300">+{vat.toFixed(2)} AED</span>
                      </div>
                      <div className="bg-emerald-500/15 p-2 rounded-xl border border-emerald-500/25">
                        <span className="text-[10px] text-emerald-300 block">{isAr ? 'الإجمالي المطلوب' : 'Total Payable'}</span>
                        <span className="font-black font-mono text-emerald-400 text-sm">{total.toFixed(2)} AED</span>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Notes / Reason */}
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1 text-xs">
                  {isAr ? 'سبب الزيارة الإضافية / الطارئة (يظهر في الفاتورة)' : 'Reason for Extra / Emergency Visit (Shown on Invoice)'}
                </label>
                <textarea
                  rows={2}
                  value={extraServiceNotes}
                  onChange={(e) => setExtraServiceNotes(e.target.value)}
                  placeholder={isAr ? 'مثال: امتلاء مفاجئ لمصيدة الدهون وانسداد المطبخ — تم إرسال صهريج طارئ...' : 'e.g. Emergency grease trap overflow outside scheduled cycle — extra suction dispatched...'}
                  className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs"
                />
              </div>

              {/* Billing Option: Add to Next Invoice vs Issue Immediately */}
              <div className="space-y-2">
                <label className="flex items-start gap-2.5 p-3 bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 rounded-xl cursor-pointer">
                  <input
                    type="checkbox"
                    checked={issueInvoiceImmediately}
                    onChange={(e) => setIssueInvoiceImmediately(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 accent-indigo-600 cursor-pointer"
                  />
                  <div className="text-xs">
                    <span className="font-bold text-indigo-950 dark:text-indigo-200 block">
                      {isAr ? 'إصدار فاتورة منفصلة فوراً (بدلاً من إضافتها للفاتورة القادمة)' : 'Issue separate Tax Invoice immediately (instead of adding to next invoice)'}
                    </span>
                    <span className="text-[11px] text-indigo-700 dark:text-indigo-300 font-medium">
                      {issueInvoiceImmediately
                        ? isAr ? 'سيتم إصدار فاتورة مستقلة الآن لهذه الخدمة فقط.' : 'A standalone invoice will be created right now for this visit only.'
                        : isAr ? 'مُوصى به: تبقى الخدمة "معلقة" وتُضاف تلقائياً مع السبب والضريبة إلى الفاتورة القادمة للعميل.' : 'Recommended: Stays pending and is automatically itemized with its reason & VAT on the client’s next invoice.'}
                    </span>
                  </div>
                </label>
              </div>

              {/* Action buttons */}
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowAddExtraModal(false)}
                  className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <SaveActionButton
                  type="submit"
                  isLoading={isProcessing && activeSaveTarget === 'extra_service'}
                  hasError={actionNotice?.type === 'error'}
                  isAr={isAr}
                  savingText={isAr ? 'جارٍ الحفظ...' : 'Saving...'}
                  savedText={isAr ? 'تم الحفظ' : 'Saved'}
                  disabled={isProcessing}
                  className="px-5 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer shadow-md disabled:opacity-50 flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>{isAr ? 'حفظ الخدمة وإصدار الفاتورة' : 'Save & Issue Invoice'}</span>
                </SaveActionButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: PRINTABLE & SHAREABLE OFFICIAL UAE VAT TAX INVOICE */}
      {selectedExtraInvoiceToPrint && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-xs animate-fade-in font-sans overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-2xl w-full shadow-2xl overflow-hidden my-6">
            
            {/* Top Toolbar */}
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between border-b border-white/10">
              <div className="flex items-center gap-2">
                <Receipt className="w-5 h-5 text-amber-400" />
                <span className="font-extrabold text-sm">{isAr ? 'معاينة الفاتورة الضريبية الرسمية' : 'Official UAE VAT Tax Invoice'}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleShareExtraInvoiceWhatsApp(selectedExtraInvoiceToPrint.extra, selectedExtraInvoiceToPrint.invoice)}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                  title="WhatsApp"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>WhatsApp</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                  title="Print"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{isAr ? 'طباعة / PDF' : 'Print / PDF'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedExtraInvoiceToPrint(null)}
                  className="p-1.5 hover:bg-white/20 rounded-xl transition cursor-pointer text-slate-300 hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Printable Document Body */}
            <div id="extra-tax-invoice-printable" className="p-6 sm:p-8 space-y-6 text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900 text-xs">
              
              {/* Header */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
                <div>
                  <h1 className="text-base sm:text-lg font-black text-slate-900 dark:text-white uppercase tracking-tight">
                    {WINGI_COMPANY_INFO.nameEn}
                  </h1>
                  <h2 className="text-xs font-bold text-emerald-600 dark:text-emerald-400 mt-0.5" dir="rtl">
                    {WINGI_COMPANY_INFO.nameAr}
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {WINGI_COMPANY_INFO.addressEn} • {WINGI_COMPANY_INFO.phone}
                  </p>
                  <p className="text-[11px] font-mono font-black text-indigo-700 dark:text-indigo-400 mt-1">
                    TRN: {WINGI_COMPANY_INFO.trn}
                  </p>
                </div>

                <div className="text-right sm:text-right space-y-1">
                  <span className="inline-block px-3 py-1 bg-amber-500 text-slate-950 font-black rounded-lg text-xs uppercase tracking-wider">
                    TAX INVOICE / فاتورة ضريبية
                  </span>
                  <div className="font-mono text-slate-500 text-[11px] pt-1">
                    Invoice Ref: <strong className="text-slate-900 dark:text-white">{formatInvoiceRef(selectedExtraInvoiceToPrint.invoice || { createdAt: selectedExtraInvoiceToPrint.extra.date, id: selectedExtraInvoiceToPrint.extra.id })}</strong>
                  </div>
                  <div className="font-mono text-slate-500 text-[11px]">
                    Supply Date: <strong className="text-slate-900 dark:text-white">{selectedExtraInvoiceToPrint.extra.date} {selectedExtraInvoiceToPrint.extra.time || ''}</strong>
                  </div>
                </div>
              </div>

              {/* Bill To */}
              <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-800">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block font-mono mb-1">
                  {isAr ? 'بيانات العميل (المستلم):' : 'Billed To (Customer Details):'}
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-slate-400 block text-[10px]">{isAr ? 'الاسم التجاري' : 'Client Name'}</span>
                    <strong className="text-slate-900 dark:text-white text-sm">{client.name}</strong>
                    {client.nameAr && <span className="block text-emerald-600 font-bold">{client.nameAr}</span>}
                    {client.branchName && <span className="block text-slate-500 text-[11px]">Branch: {client.branchName}</span>}
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">{isAr ? 'العنوان ورقم الهاتف' : 'Location & Phone'}</span>
                    <span className="text-slate-700 dark:text-slate-300 block">{client.location}</span>
                    <span className="text-indigo-600 font-mono font-bold block">{client.phone}</span>
                    <span className="text-slate-500 text-[10px] block font-mono">
                      Client TRN: {client.vatNumber || (isAr ? 'غير مسجل ضريبياً (مستهلك)' : 'Non-VAT Consumer')}
                    </span>
                  </div>
                </div>
              </div>

              {/* Items Table */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-800 text-[10px] font-black uppercase text-slate-500 font-mono">
                      <th className="py-3 px-3.5">#</th>
                      <th className="py-3 px-3.5">{isAr ? 'بيان الخدمة' : 'Service Description'}</th>
                      <th className="py-3 px-3.5 text-right">{isAr ? 'المبلغ بدون ضريبة' : 'Price (Excl. VAT)'}</th>
                      <th className="py-3 px-3.5 text-right">{isAr ? 'الضريبة 5%' : '5% VAT'}</th>
                      <th className="py-3 px-3.5 text-right">{isAr ? 'الإجمالي (AED)' : 'Gross (AED)'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    <tr>
                      <td className="py-3 px-3.5 font-mono text-slate-400">1</td>
                      <td className="py-3 px-3.5">
                        <strong className="text-slate-900 dark:text-white block">{selectedExtraInvoiceToPrint.extra.serviceName}</strong>
                        {selectedExtraInvoiceToPrint.extra.notes && (
                          <span className="text-slate-500 text-[11px] block mt-0.5 italic">
                            {selectedExtraInvoiceToPrint.extra.notes}
                          </span>
                        )}
                        <span className="text-[10px] text-amber-600 dark:text-amber-400 font-bold block mt-0.5">
                          {isAr ? 'خدمة إضافية خارج العقد الدوري المعتمد' : 'Out-of-contract extra service request'}
                        </span>
                      </td>
                      <td className="py-3 px-3.5 text-right font-mono font-bold text-slate-800 dark:text-slate-200">
                        {selectedExtraInvoiceToPrint.extra.priceExclTax.toFixed(2)} AED
                      </td>
                      <td className="py-3 px-3.5 text-right font-mono font-bold text-amber-600">
                        +{selectedExtraInvoiceToPrint.extra.vatAmount.toFixed(2)} AED
                      </td>
                      <td className="py-3 px-3.5 text-right font-mono font-black text-emerald-600 text-sm">
                        {selectedExtraInvoiceToPrint.extra.totalPrice.toFixed(2)} AED
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Totals Summary */}
              <div className="flex justify-end">
                <div className="w-full sm:w-72 bg-slate-50 dark:bg-slate-800/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                  <div className="flex justify-between text-slate-600 dark:text-slate-400">
                    <span>{isAr ? 'المجموع الخاضع للضريبة:' : 'Subtotal (Excl. VAT):'}</span>
                    <span className="font-mono font-bold text-slate-900 dark:text-white">{selectedExtraInvoiceToPrint.extra.priceExclTax.toFixed(2)} AED</span>
                  </div>
                  <div className="flex justify-between text-amber-600 font-bold">
                    <span>{isAr ? 'ضريبة القيمة المضافة 5%:' : 'UAE 5% VAT:'}</span>
                    <span className="font-mono">+{selectedExtraInvoiceToPrint.extra.vatAmount.toFixed(2)} AED</span>
                  </div>
                  <div className="flex justify-between text-emerald-600 font-black text-sm pt-2 border-t border-slate-200 dark:border-slate-700">
                    <span>{isAr ? 'صافي المبلغ المستحق:' : 'Total Payable (Gross):'}</span>
                    <span className="font-mono">{selectedExtraInvoiceToPrint.extra.totalPrice.toFixed(2)} AED</span>
                  </div>
                </div>
              </div>

              {/* FTA Compliance Declaration */}
              <div className="p-3 bg-slate-100 dark:bg-slate-800 rounded-xl text-[10px] text-slate-500 space-y-1 border border-slate-200 dark:border-slate-700">
                <p>
                  <strong>UAE VAT Compliance:</strong> This Tax Invoice is issued pursuant to UAE Federal Decree-Law No. (8) of 2017 on Value Added Tax and cabinet decisions.
                </p>
                <p>
                  <strong>{WINGI_COMPANY_INFO.nameEn}</strong> • TRN: {WINGI_COMPANY_INFO.trn}
                </p>
              </div>

            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: CONFIRM DELETE EXTRA SERVICE */}
      {extraToDelete && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-fade-in font-sans">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-extrabold text-slate-900 dark:text-white text-base">
                  {isAr ? 'حذف الخدمة الإضافية؟' : 'Delete Extra Service?'}
                </h3>
                <p className="text-xs text-slate-400">
                  {isAr ? 'تأكيد حذف الخدمة الإضافية وفاتورتها المرتبطة:' : 'Confirm deleting extra service:'} <strong className="text-slate-800 dark:text-slate-200">{extraToDelete.serviceName}</strong> ({extraToDelete.totalPrice} AED)
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-500 bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl border border-slate-200/60 dark:border-slate-700">
              {isAr ? 'سيتم حذف سجل الخدمة الإضافية وإلغاء الفاتورة الضريبية المرتبطة بها تلقائياً.' : 'This will remove the extra service record and its linked tax invoice.'}
            </p>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setExtraToDelete(null)}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <SaveActionButton
                type="button"
                isLoading={isProcessing && activeSaveTarget === 'delete_extra'}
                hasError={actionNotice?.type === 'error'}
                isAr={isAr}
                savingText={isAr ? 'جارٍ الحذف...' : 'Deleting...'}
                savedText={isAr ? 'تم الحذف' : 'Deleted'}
                disabled={isProcessing}
                onClick={() => handleDeleteExtraService(extraToDelete)}
                className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black transition cursor-pointer shadow-md disabled:opacity-50 flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isAr ? 'تأكيد الحذف' : 'Yes, Delete'}</span>
              </SaveActionButton>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
