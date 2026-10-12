import React, { useState, useEffect, useMemo } from 'react';
import { Client, ServiceLog, BillingRecord, UserProfile, ServiceType, CleaningFrequency, ContractStatus, BillingStatus, ServiceLogStatus } from '../types';
import { db, doc, updateDoc, deleteDoc, addDoc, collection, getDocs } from '../firebase';
import { useLanguage } from '../utils/LanguageContext';
import { generateSecurePortalUrl } from '../utils/portalAuth';
import { 
  X, Check, AlertCircle, Trash2, Edit3, Plus, CreditCard, ClipboardList, 
  Sparkles, Calendar, Clock, Phone, MapPin, Building, ShieldCheck, ShieldAlert, 
  Copy, ExternalLink, MessageSquare, DollarSign, CheckCircle2, RefreshCw, 
  ArrowRight, FileText, ChevronRight, AlertTriangle, Printer, Layers, Info,
  Camera, Image, User, CheckSquare, Maximize2, Minimize2, Minus, ChevronUp
} from 'lucide-react';
import ClientBalanceBar from './ClientBalanceBar';
import RecordUpfrontPaymentModal from './RecordUpfrontPaymentModal';
import { calculateClientBalance, shouldSkipMonthlyInvoiceForClient } from '../utils/clientBalanceUtils';
import { getClientPaymentPeriodNumbers } from '../utils/paymentScheduleUtils';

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

  const [activeTab, setActiveTab] = useState<'overview' | 'billing' | 'services' | 'edit_profile'>('overview');
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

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
      const logsSnap = await getDocs(collection(db, 'service_logs'));
      const fetchedLogs: ServiceLog[] = [];
      logsSnap.forEach(d => fetchedLogs.push({ id: d.id, ...(d.data() as any) } as ServiceLog));
      
      const billsSnap = await getDocs(collection(db, 'billing_records'));
      const fetchedBills: BillingRecord[] = [];
      billsSnap.forEach(d => fetchedBills.push({ id: d.id, ...(d.data() as any) } as BillingRecord));

      localStorage.setItem('wingi_cached_service_logs', JSON.stringify(fetchedLogs));
      localStorage.setItem('wingi_backup_service_logs', JSON.stringify(fetchedLogs));
      localStorage.setItem('wingi_cached_billing_records', JSON.stringify(fetchedBills));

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

  // Client specific filtered data
  const clientLogs = useMemo(() => {
    return serviceLogs
      .filter(log => {
        if (!log) return false;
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
      .sort((a, b) => new Date(b.originalDate).getTime() - new Date(a.originalDate).getTime());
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
    const lastVisit = clientLogs.find(l => l.status === 'done')?.originalDate || client.mostRecentVisit || 'None';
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
  const [newLogDate, setNewLogDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [newLogStatus, setNewLogStatus] = useState<ServiceLogStatus>('done');
  const [newLogRescheduledDate, setNewLogRescheduledDate] = useState('');
  const [newLogTimeIn, setNewLogTimeIn] = useState('09:00');
  const [newLogTimeOut, setNewLogTimeOut] = useState('10:00');
  const [newLogComments, setNewLogComments] = useState('');
  const [newLogSignee, setNewLogSignee] = useState('');
  const [newLogBeforeImg, setNewLogBeforeImg] = useState('');
  const [newLogAfterImg, setNewLogAfterImg] = useState('');

  // Edit Client Profile Form State
  const [editFormData, setEditFormData] = useState<Client>({ ...client });
  useEffect(() => {
    setEditFormData({ ...client });
  }, [client]);

  // Helper notice display
  const showNotice = (text: string, type: 'success' | 'error' | 'info' = 'success') => {
    setActionNotice({ text, type });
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
      setShowAddInvoiceForm(false);
      setNewInvoiceNotes('');
    } catch (err: any) {
      console.error('Failed to create invoice:', err);
      showNotice(err.message || 'Failed to create invoice', 'error');
    } finally {
      setIsProcessing(false);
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
    setIsProcessing(true);
    try {
      const docRef = doc(db, 'billing_records', invoiceToDelete.id);
      await deleteDoc(docRef);
      showNotice(isAr ? 'تم حذف الفاتورة بنجاح' : 'Invoice deleted successfully', 'success');
      setInvoiceToDelete(null);
    } catch (err: any) {
      console.error('Failed to delete invoice:', err);
      showNotice(err.message || 'Delete failed', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  // ADD NEW SERVICE LOG
  const handleCreateServiceLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthorizedRole || !client.id) return;
    setIsProcessing(true);
    try {
      const logsColl = collection(db, 'service_logs');
      await addDoc(logsColl, {
        clientId: client.id,
        clientName: client.name,
        locationName: client.location,
        originalDate: newLogDate,
        status: newLogStatus,
        rescheduledDate: newLogStatus === 'rescheduled' ? newLogRescheduledDate : undefined,
        timeIn: newLogTimeIn,
        timeOut: newLogTimeOut,
        comments: newLogComments,
        clientSigneeName: newLogSignee || undefined,
        beforePicture: newLogBeforeImg || undefined,
        afterPicture: newLogAfterImg || undefined,
        updatedAt: new Date().toISOString()
      });
      showNotice(isAr ? 'تم تسجيل تقرير الخدمة بنجاح!' : 'Service log recorded successfully!', 'success');
      setShowAddLogForm(false);
      setNewLogComments('');
      setNewLogSignee('');
      setNewLogBeforeImg('');
      setNewLogAfterImg('');
    } catch (err: any) {
      console.error('Failed to create service log:', err);
      showNotice(err.message || 'Failed to save service log', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  // EXECUTE RESCHEDULE SERVICE LOG (via dedicated UI modal)
  const handleExecuteReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthorizedRole || !rescheduleModalData?.log.id) return;
    setIsProcessing(true);
    try {
      const docRef = doc(db, 'service_logs', rescheduleModalData.log.id);
      await updateDoc(docRef, {
        status: 'rescheduled',
        rescheduledDate: rescheduleModalData.newDate,
        comments: `${rescheduleModalData.log.comments ? rescheduleModalData.log.comments + ' | ' : ''}Rescheduled to ${rescheduleModalData.newDate}${rescheduleModalData.reason ? ' (' + rescheduleModalData.reason + ')' : ''} by ${currentUser.name}`,
        updatedAt: new Date().toISOString()
      });
      showNotice(isAr ? `تمت إعادة جدولة الزيارة إلى تاريخ ${rescheduleModalData.newDate} بنجاح` : `Visit rescheduled to ${rescheduleModalData.newDate} successfully!`, 'success');
      setRescheduleModalData(null);
    } catch (err: any) {
      console.error('Failed to reschedule log:', err);
      showNotice(err.message || 'Reschedule failed', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  // EXECUTE DELETE SERVICE LOG (Direct Firestore Delete without window.confirm)
  const handleExecuteDeleteServiceLog = async () => {
    if (!isAuthorizedRole || !logToDelete?.id) return;
    setIsProcessing(true);
    try {
      // Save for undo
      try {
        localStorage.setItem('wingi_last_deleted_log', JSON.stringify(logToDelete));
      } catch (e) {}

      const docRef = doc(db, 'service_logs', logToDelete.id);
      await deleteDoc(docRef);
      showNotice(
        isAr 
          ? 'تم حذف تقرير الخدمة بنجاح. يمكنك التراجع عن الحذف في أي وقت.' 
          : 'Service log deleted successfully. You can undo this deletion.', 
        'success'
      );
      setLogToDelete(null);
    } catch (err: any) {
      console.error('Failed to delete service log:', err);
      showNotice(err.message || 'Delete failed', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  // SAVE CLIENT PROFILE EDITS
  const handleSaveProfileChanges = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthorizedRole || !client.id) return;
    setIsProcessing(true);
    try {
      const docRef = doc(db, 'clients', client.id);
      const updatePayload: any = {
        name: editFormData.name,
        nameAr: editFormData.nameAr || '',
        phone: editFormData.phone,
        location: editFormData.location,
        serviceType: editFormData.serviceType,
        frequency: editFormData.frequency,
        trapCapacity: Number(editFormData.trapCapacity) || 0,
        startDate: editFormData.startDate,
        endDate: editFormData.endDate,
        duration: editFormData.duration,
        pricePerClean: Number(editFormData.pricePerClean) || 0,
        status: editFormData.status,
        paymentTiming: editFormData.paymentTiming || 'postpaid',
        paymentType: editFormData.paymentType || 'monthly',
        paymentDuePeriod: editFormData.paymentDuePeriod || client.paymentDuePeriod || '1-5',
        notes: editFormData.notes || '',
        passcode: editFormData.passcode || '',
        tradeLicense: editFormData.tradeLicense || '',
        branchName: editFormData.branchName || '',
        franchiseName: editFormData.franchiseName || '',
        isFranchise: editFormData.isFranchise || false
      };

      await updateDoc(docRef, updatePayload);
      if (onClientUpdated) {
        onClientUpdated({ ...client, ...updatePayload });
      }
      showNotice(isAr ? 'تم حفظ التعديلات على ملف العميل بنجاح!' : 'Client profile updated successfully!', 'success');
      setActiveTab('overview');
    } catch (err: any) {
      console.error('Failed to update client profile:', err);
      showNotice(err.message || 'Failed to update profile', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  // EXECUTE DELETE ENTIRE CLIENT PROFILE
  const handleExecuteDeleteClientAccount = async () => {
    if (!isAuthorizedRole || !client.id) return;
    setIsProcessing(true);
    try {
      const docRef = doc(db, 'clients', client.id);
      await deleteDoc(docRef);
      if (onClientDeleted) {
        onClientDeleted(client.id);
      }
      setShowDeleteClientConfirm(false);
      onClose();
    } catch (err: any) {
      console.error('Failed to delete client:', err);
      showNotice(err.message || 'Delete failed', 'error');
    } finally {
      setIsProcessing(false);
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
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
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
                    PIN: {client.passcode || '1111'}
                  </span>
                  {client.isFranchise && (
                    <span className="bg-purple-900/60 border border-purple-700/60 text-purple-200 px-2 py-0.5 rounded font-bold">
                      {client.franchiseName} ({client.branchName || 'Main'})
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
              <button
                type="button"
                disabled={isProcessing}
                onClick={handleMarkCurrentMonthPaid}
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-extrabold transition flex items-center gap-1.5 cursor-pointer shadow-md disabled:opacity-50"
              >
                <DollarSign className="w-3.5 h-3.5" />
                <span>{isAr ? 'دفع فاتورة هذا الشهر فوراً' : "Mark This Month's Invoice Paid"}</span>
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
              <button
                type="button"
                disabled={isSyncingCloud}
                onClick={handleSyncCloudDatabase}
                className="px-3 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl text-xs font-extrabold transition flex items-center gap-1.5 cursor-pointer shadow-md disabled:opacity-50 ml-auto"
                title="Sync & Refresh from Cloud Database"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncingCloud ? 'animate-spin' : ''}`} />
                <span>{isAr ? 'مزامنة وتحديث من السحاب' : 'Sync & Refresh Cloud'}</span>
              </button>
            </div>
          )}
        </div>

        {/* UNDO DELETED LOG BANNER */}
        {hasDeletedLog && (
          <div className="bg-amber-500 text-slate-950 px-6 py-2.5 text-xs font-black flex items-center justify-between shrink-0 shadow-md">
            <span className="flex items-center gap-2">
              <Clock className="w-4 h-4 animate-spin" />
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
            <span>{actionNotice.text}</span>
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

              {/* Financial & Service Quick Stats */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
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
                    <span className="text-slate-400 font-bold block">{isAr ? 'معدل التكرار' : 'Frequency'}</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200 mt-0.5 block">{client.frequency} {isAr ? 'تنظيف / شهر' : 'cleans/month'}</span>
                  </div>

                  <div>
                    <span className="text-slate-400 font-bold block">{isAr ? 'سعة المصيدة' : 'Trap Capacity'}</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200 mt-0.5 block">{client.trapCapacity || 0} {isAr ? 'لتر' : 'Litres'}</span>
                  </div>

                  <div>
                    <span className="text-slate-400 font-bold block">{isAr ? 'سعر التنظيف الواحد' : 'Price Per Clean'}</span>
                    <span className="font-bold text-emerald-600 dark:text-emerald-400 mt-0.5 block">{client.pricePerClean} AED</span>
                  </div>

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
                </div>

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
            </div>
          )}

          {/* TAB 2: INVOICES & BILLING 360° */}
          {activeTab === 'billing' && (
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
                    <button
                      type="submit"
                      disabled={isProcessing}
                      className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-extrabold cursor-pointer shadow-md disabled:opacity-50"
                    >
                      {isAr ? 'حفظ الفاتورة' : 'Save Invoice Record'}
                    </button>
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

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowAddLogForm(false)}
                      className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold cursor-pointer"
                    >
                      {isAr ? 'إلغاء' : 'Cancel'}
                    </button>
                    <button
                      type="submit"
                      disabled={isProcessing}
                      className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-extrabold cursor-pointer shadow-md disabled:opacity-50"
                    >
                      {isAr ? 'حفظ تقرير الخدمة' : 'Save Service Log'}
                    </button>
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
                            📅 {log.originalDate}
                          </span>
                          {log.rescheduledDate && (
                            <span className="text-xs text-amber-600 font-bold">
                              ➡️ Rescheduled to: {log.rescheduledDate}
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
                              onClick={() => setRescheduleModalData({ log, newDate: new Date().toISOString().split('T')[0], reason: '' })}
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

                {/* Frequency */}
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">{isAr ? 'معدل التكرار' : 'Cleaning Frequency'}</label>
                  <select
                    value={editFormData.frequency}
                    onChange={(e) => setEditFormData({ ...editFormData, frequency: e.target.value })}
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold"
                  >
                    <option value="1">1 {isAr ? 'تنظيف / شهر' : 'clean/month'}</option>
                    <option value="2">2 {isAr ? 'تنظيف / شهر' : 'cleans/month'}</option>
                    <option value="3">3 {isAr ? 'تنظيف / شهر' : 'cleans/month'}</option>
                    <option value="4">4 {isAr ? 'تنظيف / شهر' : 'cleans/month'}</option>
                    <option value="5">5 {isAr ? 'تنظيف / شهر' : 'cleans/month'}</option>
                    <option value="6">6 {isAr ? 'تنظيف / شهر' : 'cleans/month'}</option>
                    <option value="8">8 {isAr ? 'تنظيف / شهر' : 'cleans/month'}</option>
                    <option value="10">10 {isAr ? 'تنظيف / شهر' : 'cleans/month'}</option>
                  </select>
                </div>

                {/* Price Per Clean */}
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">{isAr ? 'سعر التنظيف (AED)' : 'Price Per Clean (AED)'}</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={editFormData.pricePerClean}
                    onChange={(e) => setEditFormData({ ...editFormData, pricePerClean: Number(e.target.value) })}
                    required
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-emerald-600"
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
                    placeholder="8888"
                    className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-mono"
                  />
                </div>
              </div>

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
                  <button
                    type="submit"
                    disabled={isProcessing}
                    className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer shadow-md disabled:opacity-50"
                  >
                    {isAr ? 'حفظ كافة التغييرات' : 'Save All Changes'}
                  </button>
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
                  {isAr ? 'تأكيد حذف تقرير الزيارة المؤرخ في:' : 'Confirm deleting log dated:'} <span className="font-mono font-bold text-slate-700 dark:text-slate-200">{logToDelete.originalDate}</span>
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
              <button
                type="button"
                disabled={isProcessing}
                onClick={handleExecuteDeleteServiceLog}
                className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black transition cursor-pointer shadow-md disabled:opacity-50 flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isProcessing ? (isAr ? 'جارٍ الحذف...' : 'Deleting...') : (isAr ? 'تأكيد الحذف' : 'Yes, Delete Log')}</span>
              </button>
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
                  {isAr ? 'الموعد الأصلي:' : 'Original date:'} <span className="font-mono font-bold text-slate-700 dark:text-slate-200">{rescheduleModalData.log.originalDate}</span>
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
              <button
                type="submit"
                disabled={isProcessing}
                className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-black transition cursor-pointer shadow-md disabled:opacity-50 flex items-center gap-1.5"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{isProcessing ? (isAr ? 'جارٍ الحفظ...' : 'Saving...') : (isAr ? 'تأكيد الجدولة' : 'Save Reschedule')}</span>
              </button>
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
              <button
                type="button"
                disabled={isProcessing}
                onClick={handleExecuteDeleteInvoice}
                className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black transition cursor-pointer shadow-md disabled:opacity-50 flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isProcessing ? (isAr ? 'جارٍ الحذف...' : 'Deleting...') : (isAr ? 'تأكيد الحذف' : 'Yes, Delete Invoice')}</span>
              </button>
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
              <button
                type="button"
                disabled={isProcessing}
                onClick={handleExecuteDeleteClientAccount}
                className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black transition cursor-pointer shadow-md disabled:opacity-50 flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isProcessing ? (isAr ? 'جارٍ الحذف...' : 'Deleting...') : (isAr ? 'نعم، حذف الحساب نهائياً' : 'Confirm Permanent Delete')}</span>
              </button>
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

    </div>
  );
}
