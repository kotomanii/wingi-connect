import React, { useState } from 'react';
import { db, collection, addDoc, updateDoc, doc, deleteDoc } from '../firebase';
import { Client, BillingRecord, BillingStatus, InvoiceHistoryEntry } from '../types';
import { DollarSign, Search, Calendar, Plus, Trash2, CheckCircle2, AlertTriangle, Clock, CreditCard, Sparkles, Receipt, RefreshCw, FileText, Download, X, Check, MessageSquare, MessageCircle, Upload, Folder, FolderArchive, Edit3, ArrowLeft, BarChart3, Filter, CheckSquare, Layers, PieChart, ExternalLink, ArrowRight, CornerUpLeft, ShieldCheck, ChevronRight, Printer, Truck, Users, PenTool, Eraser, Save, ChevronDown, ArrowUp, ArrowDown, ArrowUpDown, Share2, UserPlus, History } from 'lucide-react';
import WingiLogo from './WingiLogo';
import SearchableClientSelect from './SearchableClientSelect';
import ClientStatementReport from './ClientStatementReport';
import CollectingTeamExporter from './CollectingTeamExporter';
import SignaturePad from './SignaturePad';
import { MunicipalLogBookModal } from './MunicipalLogBookModal';
import DocumentShareModal from './DocumentShareModal';
import UnregisteredInvoiceModal from './UnregisteredInvoiceModal';
import InvoiceHistoryModal from './InvoiceHistoryModal';
import { 
  logInvoiceCreated, 
  logInvoicePayment, 
  logInvoiceUpdated, 
  logInvoicePrinted, 
  logInvoiceShared, 
  logInvoiceDeleted,
  fetchAllInvoiceHistory 
} from '../utils/invoiceHistoryLogger';
import { formatInvoiceRef } from '../utils/invoiceUtils';
import { downloadElementAsPdf, sendWhatsAppWithPdf } from '../utils/pdfGenerator';
import { useLanguage } from '../utils/LanguageContext';
import { 
  compareClientsByPaymentPeriod, 
  formatPaymentPeriodDisplay, 
  getClientPaymentPeriodNumbers,
  DEFAULT_PAYMENT_PERIODS,
  matchesBillingPeriodBracket,
  getBillingPeriodForDay
} from '../utils/paymentScheduleUtils';
import RecordUpfrontPaymentModal from './RecordUpfrontPaymentModal';
import { calculateClientBalance, shouldSkipMonthlyInvoiceForClient, calculateAgedReceivables, generateWhatsAppDebtDemandNotice } from '../utils/clientBalanceUtils';
import { ServiceLog, UserProfile } from '../types';
import { requestPasswordDeletion } from '../utils/passwordConfirmService';

interface AccountingManagerProps {
  clients: Client[];
  billingRecords: BillingRecord[];
  serviceLogs?: ServiceLog[];
  currentUser?: UserProfile;
  canExportReports?: boolean;
  onSendWhatsApp?: (client: Client, template: 'service_completed' | 'service_scheduled' | 'onboarding' | 'payment_reminder' | 'portal_instructions' | 'feedback_request' | 'compliance_alert' | 'custom') => void;
}

export default function AccountingManager({ clients, billingRecords, serviceLogs = [], currentUser, canExportReports = false, onSendWhatsApp }: AccountingManagerProps) {
  const { language, isRtl } = useLanguage();
  const isAr = language === 'ar';
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | BillingStatus>('all');
  
  // Sorting state for invoices (defaults to dueDate ascending: earliest due date first)
  const [sortField, setSortField] = useState<'dueDate' | 'clientName' | 'amountDue' | 'status'>('dueDate');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  // Comparator function for sorting invoices
  const compareInvoices = (
    a: BillingRecord,
    b: BillingRecord,
    field: 'dueDate' | 'clientName' | 'amountDue' | 'status' = sortField,
    order: 'asc' | 'desc' = sortOrder
  ): number => {
    if (field === 'dueDate') {
      const dateStrA = (a.dueDate || '').trim();
      const dateStrB = (b.dueDate || '').trim();
      if (!dateStrA && dateStrB) return 1;
      if (dateStrA && !dateStrB) return -1;
      if (!dateStrA && !dateStrB) return (a.clientName || '').localeCompare(b.clientName || '');

      const timeA = new Date(dateStrA).getTime();
      const timeB = new Date(dateStrB).getTime();
      let diff = 0;
      if (!isNaN(timeA) && !isNaN(timeB)) {
        diff = timeA - timeB;
      } else {
        diff = dateStrA.localeCompare(dateStrB);
      }
      if (diff !== 0) return order === 'asc' ? diff : -diff;
      return (a.clientName || '').localeCompare(b.clientName || '');
    }

    if (field === 'amountDue') {
      const diff = (a.amountDue || 0) - (b.amountDue || 0);
      return order === 'asc' ? diff : -diff;
    }

    if (field === 'clientName') {
      const diff = (a.clientName || '').localeCompare(b.clientName || '');
      return order === 'asc' ? diff : -diff;
    }

    if (field === 'status') {
      const diff = (a.status || '').localeCompare(b.status || '');
      return order === 'asc' ? diff : -diff;
    }

    return 0;
  };

  const handleToggleSort = (field: 'dueDate' | 'clientName' | 'amountDue' | 'status') => {
    if (sortField === field) {
      setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
  };
  
  // Create state for Invoice Modal
  const [showNewFolderInput, setShowNewFolderInput] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showUnregisteredInvoiceModal, setShowUnregisteredInvoiceModal] = useState(false);
  const [selectedClientId, setSelectedClientId] = useState('');
  const [billingPeriod, setBillingPeriod] = useState(() => {
    const d = new Date();
    return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  });
  const [amountDue, setAmountDue] = useState<number>(0);
  const [dueDate, setDueDate] = useState(() => {
    // Current date in YYYY-MM-DD
    const d = new Date();
    d.setDate(d.getDate() + 7); // Default due is 7 days from now
    return d.toISOString().split('T')[0];
  });
  const [invoiceNotes, setInvoiceNotes] = useState('');
  const [paymentType, setPaymentType] = useState<'prepaid' | 'postpaid'>('postpaid');
  const [invoicePaysVat, setInvoicePaysVat] = useState<boolean>(true);
  const [isSubmittingInvoice, setIsSubmittingInvoice] = useState(false);

  // Create state for Record Payment Modal
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showUpfrontPaymentModal, setShowUpfrontPaymentModal] = useState(false);
  const [upfrontModalClient, setUpfrontModalClient] = useState<Client | null>(null);
  const [activeRecord, setActiveRecord] = useState<BillingRecord | null>(null);
  const [paidDate, setPaidDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [amountPaid, setAmountPaid] = useState<number>(0);
  const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);

  // Custom dialogs & action states
  const [showInvoicePrintModal, setShowInvoicePrintModal] = useState(false);
  const [activePrintRecord, setActivePrintRecord] = useState<BillingRecord | null>(null);
  const [invoiceViewMode, setInvoiceViewMode] = useState<'client' | 'accountant' | 'template' | 'collection_receipt'>('client');
  const [invoiceLang, setInvoiceLang] = useState<'en' | 'ar'>('en');
  const [shareModalConfig, setShareModalConfig] = useState<{
    isOpen: boolean;
    title: string;
    documentType: 'certificate' | 'invoice' | 'statement' | 'logbook' | 'contract' | 'manifest';
    clientName?: string;
    refCode?: string;
    shareUrl?: string;
  } | null>(null);

  // Optional Invoice Signature Feature state (digital vs empty physical line)
  const [signatureMode, setSignatureMode] = useState<'physical' | 'digital'>('physical');
  const [invoiceClientSig, setInvoiceClientSig] = useState<string | undefined>(undefined);
  const [invoiceClientSigner, setInvoiceClientSigner] = useState<string>('');
  const [invoiceIssuerSig, setInvoiceIssuerSig] = useState<string | undefined>(undefined);
  const [invoiceIssuerSigner, setInvoiceIssuerSigner] = useState<string>('');
  const [showSignDialog, setShowSignDialog] = useState<boolean>(false);
  const [signDialogParty, setSignDialogParty] = useState<'client' | 'issuer'>('client');
  const [tempSignature, setTempSignature] = useState<string | undefined>(undefined);
  const [tempSignerName, setTempSignerName] = useState<string>('');
  const [isSavingSignature, setIsSavingSignature] = useState<boolean>(false);
  const [showMunicipalLogBookModal, setShowMunicipalLogBookModal] = useState<boolean>(false);
  const [logBookInitialClientId, setLogBookInitialClientId] = useState<string | undefined>(undefined);

  // Auto-generate invoices modal state by billing interval bracket (1-4, 5-10, 11-15, 16-20, 21-25, 26-31, or all)
  const [showAutoGenModal, setShowAutoGenModal] = useState<boolean>(false);
  const [autoGenPeriod, setAutoGenPeriod] = useState<string>(() => new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' }));
  const [autoGenBracket, setAutoGenBracket] = useState<string>('all');
  const [isAutoGenerating, setIsAutoGenerating] = useState<boolean>(false);

  const handleOpenInvoice = (record: BillingRecord) => {
    setActivePrintRecord(record);
    const matchedClient = clients.find(c => c.id === record.clientId);
    setInvoiceClientSig(record.clientSignature || undefined);
    setInvoiceClientSigner(record.clientSignerName || matchedClient?.nameAr || matchedClient?.name || record.clientName || '');
    setInvoiceIssuerSig(record.issuerSignature || undefined);
    setInvoiceIssuerSigner(record.issuerSignerName || record.dispatchedToCollector || (isAr ? 'مندوب العمليات والتحصيل المعتمد' : 'Authorized Treasury / Operations Officer'));
    setSignatureMode(record.signatureType || (record.clientSignature || record.issuerSignature ? 'digital' : 'physical'));
    setShowInvoicePrintModal(true);
  };

  const handleSaveSignatureToRecord = async () => {
    if (!activePrintRecord?.id) return;
    setIsSavingSignature(true);
    try {
      const docRef = doc(db, 'billing_records', activePrintRecord.id);
      const updates: Partial<BillingRecord> = {
        signatureType: signatureMode,
        clientSignature: signatureMode === 'digital' ? (invoiceClientSig || '') : '',
        clientSignerName: signatureMode === 'digital' ? (invoiceClientSigner || '') : '',
        clientSignedAt: signatureMode === 'digital' && invoiceClientSig ? new Date().toISOString() : '',
        issuerSignature: signatureMode === 'digital' ? (invoiceIssuerSig || '') : '',
        issuerSignerName: signatureMode === 'digital' ? (invoiceIssuerSigner || '') : '',
        issuerSignedAt: signatureMode === 'digital' && invoiceIssuerSig ? new Date().toISOString() : '',
      };
      await updateDoc(docRef, updates);
      triggerAlert(
        isAr ? 'تم حفظ التوقيعات في سجل الفاتورة بنجاح!' : 'Signatures successfully saved to invoice record!',
        'success'
      );
    } catch (err: any) {
      console.error('Error saving signatures:', err);
      triggerAlert(
        isAr ? 'تعذر حفظ التوقيعات في السجل' : 'Failed to save signatures to invoice record',
        'error'
      );
    } finally {
      setIsSavingSignature(false);
    }
  };

  // Field Collection Export Suite state
  const [showCollectorExportModal, setShowCollectorExportModal] = useState(false);
  const [collectorExportSelectedIds, setCollectorExportSelectedIds] = useState<string[]>([]);

  // Custom Invoice Template
  const [customTemplateUrl, setCustomTemplateUrl] = useState<string | null>(() => localStorage.getItem('wingi_invoice_template_url'));
  
  // Custom Invoice Field Coordinates (percentages)
  const [templateLogoX, setTemplateLogoX] = useState<number>(() => Number(localStorage.getItem('wingi_ti_logo_x') || '10'));
  const [templateLogoY, setTemplateLogoY] = useState<number>(() => Number(localStorage.getItem('wingi_ti_logo_y') || '5'));
  
  const [templateRefX, setTemplateRefX] = useState<number>(() => Number(localStorage.getItem('wingi_ti_ref_x') || '68'));
  const [templateRefY, setTemplateRefY] = useState<number>(() => Number(localStorage.getItem('wingi_ti_ref_y') || '10'));
  
  const [templateClientX, setTemplateClientX] = useState<number>(() => Number(localStorage.getItem('wingi_ti_client_x') || '10'));
  const [templateClientY, setTemplateClientY] = useState<number>(() => Number(localStorage.getItem('wingi_ti_client_y') || '25'));
  
  const [templateDescX, setTemplateDescX] = useState<number>(() => Number(localStorage.getItem('wingi_ti_desc_x') || '10'));
  const [templateDescY, setTemplateDescY] = useState<number>(() => Number(localStorage.getItem('wingi_ti_desc_y') || '45'));
  
  const [templateAmountX, setTemplateAmountX] = useState<number>(() => Number(localStorage.getItem('wingi_ti_amount_x') || '72'));
  const [templateAmountY, setTemplateAmountY] = useState<number>(() => Number(localStorage.getItem('wingi_ti_amount_y') || '45'));
  
  const [templateDateX, setTemplateDateX] = useState<number>(() => Number(localStorage.getItem('wingi_ti_date_x') || '68'));
  const [templateDateY, setTemplateDateY] = useState<number>(() => Number(localStorage.getItem('wingi_ti_date_y') || '25'));

  const saveCoordinates = (name: string, x: number, y: number) => {
    localStorage.setItem(`wingi_ti_${name}_x`, String(x));
    localStorage.setItem(`wingi_ti_${name}_y`, String(y));
  };
  const [deleteRecordId, setDeleteRecordId] = useState<string | null>(null);
  const [alertMessage, setAlertMessage] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);
  const [showConfirmModal, setShowConfirmModal] = useState<{
    title: string;
    message: string;
    onConfirm: () => void;
  } | null>(null);

  // View mode & Monthly Folder Archives state
  const [accountingViewMode, setAccountingViewMode] = useState<'ledger' | 'monthly_folders' | 'invoice_history' | 'analytics' | 'client_statement_report' | 'collector_field_invoices' | 'aged_receivables'>('ledger');
  const [statementInitialStatus, setStatementInitialStatus] = useState<'all' | 'paid' | 'unpaid' | 'late' | 'partial'>('all');
  const [selectedMonthFolder, setSelectedMonthFolder] = useState<string | null>(null);
  const [selectedFolderSearch, setSelectedFolderSearch] = useState('');
  const [selectedFolderStatus, setSelectedFolderStatus] = useState<'all' | BillingStatus>('all');
  const [selectedRecordIds, setSelectedRecordIds] = useState<string[]>([]);

  // Invoice History Audit states
  const [showInvoiceHistoryModal, setShowInvoiceHistoryModal] = useState(false);
  const [historyModalRecord, setHistoryModalRecord] = useState<BillingRecord | null>(null);
  const [globalInvoiceHistory, setGlobalInvoiceHistory] = useState<InvoiceHistoryEntry[]>([]);
  const [isLoadingGlobalHistory, setIsLoadingGlobalHistory] = useState(false);
  const [historySearchTerm, setHistorySearchTerm] = useState('');
  const [historyActionFilter, setHistoryActionFilter] = useState<'all' | string>('all');
  const [historyClientTypeFilter, setHistoryClientTypeFilter] = useState<'all' | 'contracted' | 'unregistered'>('all');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'all' | 'paid' | 'unpaid' | 'late'>('all');
  const [historyPeriodFilter, setHistoryPeriodFilter] = useState<'all' | string>('all');
  const [historySubTab, setHistorySubTab] = useState<'invoices' | 'timeline'>('invoices');

  // Load global audit history from Firestore
  const loadGlobalHistory = React.useCallback(async () => {
    setIsLoadingGlobalHistory(true);
    try {
      const records = await fetchAllInvoiceHistory();
      setGlobalInvoiceHistory(records);
    } catch (err) {
      console.error('Failed to load global invoice history:', err);
    } finally {
      setIsLoadingGlobalHistory(false);
    }
  }, []);

  React.useEffect(() => {
    if (accountingViewMode === 'invoice_history') {
      loadGlobalHistory();
    }
  }, [accountingViewMode, loadGlobalHistory]);

  // Aged Receivables & Collections (30 / 60 / 90+ Days) state
  const [billingAgedFilter, setBillingAgedFilter] = useState<'all' | 'current' | '31-60' | '61-90' | '90+'>('all');
  const [billingAgedSearch, setBillingAgedSearch] = useState('');

  // Edit Invoice modal state
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingRecord, setEditingRecord] = useState<BillingRecord | null>(null);
  const [editClientId, setEditClientId] = useState('');
  const [editAmountDue, setEditAmountDue] = useState<number>(0);
  const [editAmountPaid, setEditAmountPaid] = useState<number>(0);
  const [editDueDate, setEditDueDate] = useState('');
  const [editPaidDate, setEditPaidDate] = useState('');
  const [editBillingPeriod, setEditBillingPeriod] = useState('');
  const [editStatus, setEditStatus] = useState<BillingStatus>('unpaid');
  const [editPaymentType, setEditPaymentType] = useState<'prepaid' | 'postpaid'>('postpaid');
  const [editPaysVat, setEditPaysVat] = useState<boolean>(true);
  const [editNotes, setEditNotes] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Printable Monthly Folder Financial Report Modal
  const [showMonthlyReportModal, setShowMonthlyReportModal] = useState(false);
  const [monthlyReportFolder, setMonthlyReportFolder] = useState<string | null>(null);

  // Move Invoice to Folder state
  const [showMoveModal, setShowMoveModal] = useState(false);
  const [targetMoveFolder, setTargetMoveFolder] = useState('');
  const [recordsToMove, setRecordsToMove] = useState<string[]>([]);

  const triggerAlert = (text: string, type: 'success' | 'error' | 'info' = 'info') => {
    setAlertMessage({ text, type });
    setTimeout(() => {
      setAlertMessage(null);
    }, 4500);
  };

  const handleOpenEditModal = (record: BillingRecord) => {
    setEditingRecord(record);
    setEditClientId(record.clientId);
    setEditAmountDue(record.amountDue);
    setEditAmountPaid(record.amountPaid || 0);
    setEditDueDate(record.dueDate);
    setEditPaidDate(record.paidDate || '');
    setEditBillingPeriod(record.billingPeriod);
    setEditStatus(record.status);
    setEditPaymentType(record.paymentType || 'postpaid');
    const matchedClient = clients.find(c => c.id === record.clientId);
    const clientDefaultTaxable = Boolean(matchedClient?.vatNumber && matchedClient.vatNumber.trim() && matchedClient?.paysVat !== false);
    setEditPaysVat(record.paysVat !== undefined ? record.paysVat : clientDefaultTaxable);
    setEditNotes(record.notes || '');
    setShowEditModal(true);
  };

  const handleSaveEditInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRecord || !editingRecord.id) return;

    if (editAmountDue < 0) {
      triggerAlert('Amount due cannot be negative.', 'error');
      return;
    }

    setIsSavingEdit(true);
    try {
      const docRef = doc(db, 'billing_records', editingRecord.id);
      const client = clients.find(c => c.id === editClientId);

      let finalStatus = editStatus;
      if (editAmountPaid >= editAmountDue && editAmountDue > 0) {
        finalStatus = 'paid';
      }

      const currentPeriodName = new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
      const isPastMonth = editBillingPeriod.trim() !== currentPeriodName;
      const isPaid = finalStatus === 'paid';
      const shouldArchive = isPastMonth && isPaid;

      const totalDueNum = Number(editAmountDue);
      const origDueNum = Math.round((totalDueNum / 1.05) * 100) / 100;
      const vatDueNum = Math.round((totalDueNum - origDueNum) * 100) / 100;

      await updateDoc(docRef, {
        clientId: editClientId,
        clientName: client ? client.name : editingRecord.clientName,
        amountDue: totalDueNum,
        amountPaid: Number(editAmountPaid),
        dueDate: editDueDate,
        paidDate: editPaidDate || (finalStatus === 'paid' ? new Date().toISOString().split('T')[0] : ''),
        billingPeriod: editBillingPeriod.trim(),
        status: finalStatus,
        paymentType: editPaymentType,
        paysVat: true,
        vatAmount: vatDueNum,
        notes: editNotes.trim(),
        isArchived: shouldArchive ? true : (editingRecord.isArchived || false),
        archivedAt: shouldArchive ? new Date().toISOString() : (editingRecord.archivedAt || null),
        updatedAt: new Date().toISOString()
      });

      // Save audit history event
      const updatedForHistory: BillingRecord = {
        ...editingRecord,
        clientId: editClientId,
        clientName: client ? client.name : editingRecord.clientName,
        amountDue: totalDueNum,
        amountPaid: Number(editAmountPaid),
        dueDate: editDueDate,
        paidDate: editPaidDate || (finalStatus === 'paid' ? new Date().toISOString().split('T')[0] : ''),
        billingPeriod: editBillingPeriod.trim(),
        status: finalStatus,
        paymentType: editPaymentType,
        paysVat: true,
        vatAmount: vatDueNum,
        notes: editNotes.trim()
      };
      logInvoiceUpdated(
        editingRecord,
        updatedForHistory,
        'Admin / Finance',
        `Due ${totalDueNum} AED (VAT: ${vatDueNum} AED), Status: ${finalStatus}`
      ).catch(err => console.warn('History log edit error:', err));

      setShowEditModal(false);
      setEditingRecord(null);
      triggerAlert('Invoice document updated successfully in cloud ledger.', 'success');
    } catch (err) {
      console.error('Error updating invoice:', err);
      triggerAlert('Failed to save invoice updates.', 'error');
    } finally {
      setIsSavingEdit(false);
    }
  };

  // Grouping billing records by month/period folder
  const monthlyFoldersMap = React.useMemo(() => {
    const map: Record<string, {
      folderName: string;
      records: BillingRecord[];
      totalBilled: number;
      totalCollected: number;
      totalOutstanding: number;
      paidCount: number;
      unpaidCount: number;
      lateCount: number;
      collectionRate: number;
    }> = {};

    billingRecords.forEach(record => {
      const folder = (record.billingPeriod && record.billingPeriod.trim()) || 'Unspecified Period';
      
      if (!map[folder]) {
        map[folder] = {
          folderName: folder,
          records: [],
          totalBilled: 0,
          totalCollected: 0,
          totalOutstanding: 0,
          paidCount: 0,
          unpaidCount: 0,
          lateCount: 0,
          collectionRate: 0
        };
      }

      map[folder].records.push(record);
      const due = Number(record.amountDue || 0);
      const paid = Number(record.amountPaid || 0);
      map[folder].totalBilled += due;
      map[folder].totalCollected += paid;
      map[folder].totalOutstanding += Math.max(0, due - paid);

      if (record.status === 'paid') map[folder].paidCount++;
      else if (record.status === 'late') map[folder].lateCount++;
      else map[folder].unpaidCount++;
    });

    Object.keys(map).forEach(key => {
      const item = map[key];
      item.collectionRate = item.totalBilled > 0 ? Math.round((item.totalCollected / item.totalBilled) * 100) : 0;
      // Sort records depending on due date: earliest due date first
      item.records.sort((a, b) => compareInvoices(a, b, 'dueDate', 'asc'));
    });

    return map;
  }, [billingRecords, clients]);

  const monthFolderKeys = Object.keys(monthlyFoldersMap).sort((a, b) => {
    const dateA = new Date(a).getTime();
    const dateB = new Date(b).getTime();
    if (!isNaN(dateA) && !isNaN(dateB)) {
      return dateB - dateA;
    }
    return b.localeCompare(a);
  });

  // Calculate Aged Receivables (30 / 60 / 90+ Days)
  const agedReceivablesData = React.useMemo(() => {
    return calculateAgedReceivables(clients, billingRecords);
  }, [clients, billingRecords]);

  const filteredBillingAgedItems = React.useMemo(() => {
    return agedReceivablesData.items.filter((item) => {
      if (billingAgedFilter !== 'all' && item.riskTier !== billingAgedFilter) return false;
      if (billingAgedSearch.trim()) {
        const q = billingAgedSearch.toLowerCase();
        return (
          item.client.name.toLowerCase().includes(q) ||
          (item.client.nameAr && item.client.nameAr.toLowerCase().includes(q)) ||
          item.client.phone.includes(q) ||
          (item.client.location && item.client.location.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [agedReceivablesData, billingAgedFilter, billingAgedSearch]);

  // Automated background archiving engine: Runs automatically when billing records change
  // Archives paid invoices from ended/past months, leaving unpaid bills active for collection.
  React.useEffect(() => {
    if (!billingRecords || billingRecords.length === 0) return;

    const currentPeriodName = new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

    // Identify paid invoices from finished (past) months that are not yet marked as archived in Firestore
    const unarchivedPaidFinishedInvoices = billingRecords.filter(r => {
      const isPastMonth = r.billingPeriod && r.billingPeriod.trim() !== currentPeriodName;
      const isPaid = r.status === 'paid' || (r.amountPaid || 0) >= r.amountDue;
      return isPastMonth && isPaid && !r.isArchived;
    });

    if (unarchivedPaidFinishedInvoices.length > 0) {
      const archiveBatch = async () => {
        try {
          for (const rec of unarchivedPaidFinishedInvoices) {
            if (rec.id) {
              const docRef = doc(db, 'billing_records', rec.id);
              await updateDoc(docRef, {
                isArchived: true,
                archivedAt: new Date().toISOString()
              });
            }
          }
        } catch (err) {
          console.error('Error during automated background invoice archiving:', err);
        }
      };
      archiveBatch();
    }
  }, [billingRecords]);

  // Fetch global invoice history when entering history mode
  React.useEffect(() => {
    if (accountingViewMode === 'invoice_history') {
      setIsLoadingGlobalHistory(true);
      fetchAllInvoiceHistory()
        .then(entries => {
          setGlobalInvoiceHistory(entries);
        })
        .catch(err => {
          console.warn('Error fetching global invoice history:', err);
        })
        .finally(() => {
          setIsLoadingGlobalHistory(false);
        });
    }
  }, [accountingViewMode]);

  // Auto-Archive Finished Months handler
  const handleAutoArchiveFinishedMonths = async () => {
    const currentPeriodName = new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    const pastRecords = billingRecords.filter(r => r.billingPeriod && r.billingPeriod.trim() !== currentPeriodName);

    if (pastRecords.length === 0) {
      triggerAlert(
        isAr ? 'جميع الفواتير تنتمي للشهر الحالي. لا توجد فواتير أشهر سابقة لأرشفتها.' : 'All invoices belong to the active month. No finished months to archive.',
        'info'
      );
      setAccountingViewMode('monthly_folders');
      return;
    }

    const paidToArchive = pastRecords.filter(r => (r.status === 'paid' || (r.amountPaid || 0) >= r.amountDue) && !r.isArchived);
    const unpaidRetained = pastRecords.filter(r => r.status !== 'paid' && (r.amountPaid || 0) < r.amountDue);

    if (paidToArchive.length > 0) {
      try {
        for (const rec of paidToArchive) {
          if (rec.id) {
            const docRef = doc(db, 'billing_records', rec.id);
            await updateDoc(docRef, {
              isArchived: true,
              archivedAt: new Date().toISOString()
            });
          }
        }
      } catch (err) {
        console.error('Error executing manual invoice archive:', err);
      }
    }

    triggerAlert(
      isAr
        ? `تم أرشفة ${paidToArchive.length} فاتورة مدفوعة من الأشهر المنتهية تلقائياً. تم الإبقاء على ${unpaidRetained.length} فاتورة غير مدفوعة في الدفتر النشط للتحصيل.`
        : `Archived ${paidToArchive.length} paid invoice(s) from ended months. Retained ${unpaidRetained.length} unpaid bill(s) in active ledger for collection.`,
      'success'
    );
    setAccountingViewMode('monthly_folders');
  };

  // Move records to target month folder
  const handleMoveRecordsToFolder = async (folderName?: string) => {
    const targetFolder = (folderName || targetMoveFolder).trim();
    if (!targetFolder || recordsToMove.length === 0) return;
    try {
      for (const id of recordsToMove) {
        const docRef = doc(db, 'billing_records', id);
        await updateDoc(docRef, { billingPeriod: targetFolder });
      }
      triggerAlert(`Moved ${recordsToMove.length} invoice(s) to folder "${targetFolder}".`, 'success');
      setShowMoveModal(false);
      setRecordsToMove([]);
      setSelectedRecordIds([]);
    } catch (err) {
      console.error('Error moving invoices:', err);
      triggerAlert('Failed to move selected invoices.', 'error');
    }
  };

  // Bulk delete selected records (Password Confirmed + Actions History Logged)
  const handleBulkDeleteRecords = async (ids: string[]) => {
    if (ids.length === 0) return;
    const recordsToDelete = billingRecords.filter(r => ids.includes(r.id));
    const actorUser: UserProfile = currentUser || {
      id: 'accounting_usr',
      name: 'Accounting Desk',
      email: '',
      role: 'accountant',
      avatarColor: 'bg-indigo-600'
    };

    const confirmed = await requestPasswordDeletion({
      currentUser: actorUser,
      actionType: 'BILLING_DELETE',
      entityType: 'billing_record',
      entityId: ids.join(','),
      entityLabel: `${ids.length} Billing Invoice(s)`,
      changeSummary: `Bulk permanent deletion of ${ids.length} invoice(s): ${recordsToDelete.map(r => formatInvoiceRef(r)).slice(0, 5).join(', ')}`,
      beforeSnapshot: recordsToDelete.map(r => ({
        id: r.id,
        invoiceRef: formatInvoiceRef(r),
        clientName: r.clientName,
        amountDue: r.amountDue,
        status: r.status
      }))
    });
    if (!confirmed) return;

    try {
      for (const id of ids) {
        const rec = billingRecords.find(r => r.id === id);
        if (rec) {
          await logInvoiceDeleted(
            rec,
            actorUser.name || 'Admin / Accounting',
            `Bulk delete: Invoice ${formatInvoiceRef(rec)} removed from active ledger.`
          );
        }
        await deleteDoc(doc(db, 'billing_records', id));
      }
      triggerAlert(`Successfully deleted ${ids.length} invoice(s) and recorded in Actions History.`, 'success');
      setSelectedRecordIds([]);
    } catch (err) {
      console.error('Error deleting invoices:', err);
      triggerAlert('Failed to bulk delete invoices.', 'error');
    }
  };

  // Bulk mark paid selected records
  const handleBulkMarkPaid = async (ids: string[]) => {
    if (ids.length === 0) return;
    setShowConfirmModal({
      title: 'Bulk Mark as Paid',
      message: `Mark ${ids.length} selected invoice(s) as Fully Paid?`,
      onConfirm: async () => {
        try {
          const today = new Date().toISOString().split('T')[0];
          for (const id of ids) {
            const rec = billingRecords.find(r => r.id === id);
            if (rec) {
              const docRef = doc(db, 'billing_records', id);
              await updateDoc(docRef, {
                status: 'paid',
                amountPaid: rec.amountDue,
                paidDate: today
              });
            }
          }
          triggerAlert(`Updated ${ids.length} invoice(s) as Paid.`, 'success');
          setSelectedRecordIds([]);
        } catch (err) {
          console.error('Error bulk updating paid:', err);
          triggerAlert('Failed to mark invoices as paid.', 'error');
        }
      }
    });
  };

  // Auto pre-fill bill rate & services when client is selected
  const handleClientSelect = (clientId: string) => {
    setSelectedClientId(clientId);
    const client = clients.find(c => c.id === clientId);
    if (client) {
      const isClientPrepaid = client.paymentTiming === 'prepaid' || (client.paymentTiming !== 'postpaid' && Boolean(client.isPrepaidUpfront));
      setPaymentType(isClientPrepaid ? 'prepaid' : 'postpaid');

      // Calculate proper due date based on client's due date settings
      const { end: dueDay } = getClientPaymentPeriodNumbers(client);
      const safeDueDay = Math.min(Math.max(1, dueDay >= 99 ? 15 : dueDay), 28);
      const now = new Date();
      const calculatedDueStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(safeDueDay).padStart(2, '0')}`;
      if (client.paymentDuePeriod) {
        setDueDate(calculatedDueStr);
      }

      if (!isClientPrepaid) {
        // For Postpaid: Gather all completed services done for this client
        const clientDoneLogs = (serviceLogs || []).filter(
          s => (s.clientId === client.id || (client.name && s.clientName && s.clientName.toLowerCase().includes(client.name.toLowerCase()))) && s.status === 'done'
        );
        if (clientDoneLogs.length > 0) {
          const totalServiceAmt = clientDoneLogs.length * (client.pricePerClean || 150);
          setAmountDue(totalServiceAmt);
          const datesList = clientDoneLogs.slice(-4).map(l => l.originalDate).join(', ');
          setInvoiceNotes(`Consolidated Monthly Invoice (${clientDoneLogs.length} completed services). Executed on: ${datesList}. Rate: ${client.pricePerClean || 150} AED/visit.`);
        } else {
          const freq = parseInt(client.frequency, 10) || 1;
          setAmountDue((client.pricePerClean || 0) * freq);
          setInvoiceNotes('Monthly Consolidated Maintenance Services.');
        }
      } else {
        // For Prepaid: Default to upfront deposit or contracted value
        const freq = parseInt(client.frequency, 10) || 1;
        const monthlyAmt = (client.pricePerClean || 0) * freq;
        setAmountDue(monthlyAmt);
        setInvoiceNotes(
          client.paidThroughDate 
            ? `Prepaid client covered through ${client.paidThroughDate}. Top-up / advance renewal invoice.`
            : 'Advance Prepaid Invoice / Credit Deposit.'
        );
      }

      const isClientTaxable = Boolean(client.vatNumber && client.vatNumber.trim() && client.paysVat !== false);
      setInvoicePaysVat(isClientTaxable);
    }
  };

  // Create single invoice action
  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClientId || amountDue <= 0 || !dueDate) {
      triggerAlert('Please fill in client, amount and due date.', 'error');
      return;
    }

    const client = clients.find(c => c.id === selectedClientId);
    if (!client) return;

    setIsSubmittingInvoice(true);
    try {
      const recordsCol = collection(db, 'billing_records');
      
      // Determine if already late
      const todayStr = new Date().toISOString().split('T')[0];
      const initialStatus: BillingStatus = dueDate < todayStr ? 'late' : 'unpaid';

      const totalDueNum = Number(amountDue);
      const origDueNum = Math.round((totalDueNum / 1.05) * 100) / 100;
      const vatDueNum = Math.round((totalDueNum - origDueNum) * 100) / 100;

      const docRef = await addDoc(recordsCol, {
        clientId: selectedClientId,
        clientName: client.name,
        amountDue: totalDueNum,
        amountPaid: 0,
        dueDate,
        status: initialStatus,
        paymentType,
        billingPeriod,
        paysVat: true,
        vatAmount: vatDueNum,
        notes: invoiceNotes.trim(),
        createdAt: new Date().toISOString()
      });

      // Save initial creation event to persistent invoice history
      const createdRecord: BillingRecord = {
        id: docRef.id,
        clientId: selectedClientId,
        clientName: client.name,
        amountDue: totalDueNum,
        amountPaid: 0,
        dueDate,
        status: initialStatus,
        paymentType,
        billingPeriod,
        paysVat: true,
        vatAmount: vatDueNum,
        notes: invoiceNotes.trim(),
        createdAt: new Date().toISOString()
      };
      logInvoiceCreated(
        createdRecord,
        'Admin / Accounting',
        `Created invoice for ${client.name} (Due: ${dueDate}, Amount: ${totalDueNum} AED)`
      ).catch(err => console.warn('History log create error:', err));

      setShowCreateModal(false);
      setSelectedClientId('');
      setInvoiceNotes('');
      triggerAlert('Client invoice generated successfully.', 'success');
    } catch (err) {
      console.error('Error creating invoice:', err);
      triggerAlert('Failed to generate client billing invoice.', 'error');
    } finally {
      setIsSubmittingInvoice(false);
    }
  };

  // Bulk auto-generate invoices for active clients by billing period interval (1-4, 5-10, 11-15, 16-20, 21-25, 26-31, or all)
  const handleBulkGenerate = () => {
    const activeClients = clients.filter(c => c.status === 'active');
    if (activeClients.length === 0) {
      triggerAlert(isAr ? 'لا يوجد اشتراكات عملاء نشطة للفوترة!' : 'No active client subscriptions to bill!', 'error');
      return;
    }
    setShowAutoGenModal(true);
  };

  const executeBulkGenerateWithBracket = async (
    targetPeriod: string,
    targetBracket: string
  ) => {
    setIsAutoGenerating(true);
    try {
      const activeClients = clients.filter(c => c.status === 'active');
      const filteredClients = activeClients.filter(c => {
        if (targetBracket === 'all') return true;
        return matchesBillingPeriodBracket(targetBracket, {
          paymentDuePeriod: c.paymentDuePeriod,
          paymentDueDayStart: c.paymentDueDayStart,
          paymentDueDayEnd: c.paymentDueDayEnd
        });
      });

      if (filteredClients.length === 0) {
        triggerAlert(
          isAr
            ? 'لا يوجد عملاء نشطين يطابقون فترة الفوترة المحددة!'
            : 'No active clients match the selected billing interval!',
          'error'
        );
        return;
      }

      const recordsCol = collection(db, 'billing_records');
      let createdCount = 0;
      let updatedCount = 0;
      let skippedPrepaidCount = 0;
      let skippedExistingCount = 0;

      // Parse target month/year from targetPeriod (e.g. "May 2026")
      const parsedDate = new Date(targetPeriod);
      const targetYear = !isNaN(parsedDate.getTime()) ? parsedDate.getFullYear() : new Date().getFullYear();
      const targetMonthStr = !isNaN(parsedDate.getTime()) 
        ? String(parsedDate.getMonth() + 1).padStart(2, '0') 
        : String(new Date().getMonth() + 1).padStart(2, '0');

      for (const client of filteredClients) {
        // 1. PREPAID MULTI-MONTH CHECK:
        // If client paid upfront (e.g. 3 months in advance), DO NOT generate monthly invoices during the covered months!
        const skipCheck = shouldSkipMonthlyInvoiceForClient(client, parsedDate);
        if (skipCheck.shouldSkip) {
          skippedPrepaidCount++;
          continue; // Skip generating monthly invoice for paid months
        }

        // Check if invoice already exists for this client for this period
        const existingForClient = billingRecords.find(
          r => r.clientId === client.id && r.billingPeriod?.trim().toLowerCase() === targetPeriod.trim().toLowerCase()
        );

        const isPostpaid = client.paymentTiming === 'postpaid';
        const pType: 'prepaid' | 'postpaid' = isPostpaid ? 'postpaid' : 'prepaid';

        // 2. Client Due Date calculation depending on chosen bracket or client rule
        let safeDueDay = 10;
        if (client.paymentDueDayEnd && client.paymentDueDayEnd > 0) {
          safeDueDay = Math.min(client.paymentDueDayEnd, 28);
        } else if (targetBracket === '1-4') {
          safeDueDay = 4;
        } else if (targetBracket === '5-10') {
          safeDueDay = 10;
        } else if (targetBracket === '11-15') {
          safeDueDay = 15;
        } else if (targetBracket === '16-20') {
          safeDueDay = 20;
        } else if (targetBracket === '21-25') {
          safeDueDay = 25;
        } else if (targetBracket === '26-31') {
          safeDueDay = 28;
        } else {
          const { end: dueDay } = getClientPaymentPeriodNumbers(client);
          safeDueDay = Math.min(Math.max(1, dueDay >= 99 ? 15 : dueDay), 28);
        }

        const effectiveDueDate = `${targetYear}-${targetMonthStr}-${String(safeDueDay).padStart(2, '0')}`;

        // 3. For Postpaid: Gather all completed services done for the client
        const clientDoneLogs = (serviceLogs || []).filter(
          s => (s.clientId === client.id || (client.name && s.clientName && s.clientName.toLowerCase().includes(client.name.toLowerCase()))) && s.status === 'done'
        );

        const frequencyMultiplier = parseInt(client.frequency, 10) || 1;
        let calculatedMonthlyAmount = (client.pricePerClean || 0) * frequencyMultiplier;
        let invoiceNotes = `Official Consolidated Settlement Voucher & Proof of Payment (Auto-Generated - Period: ${targetPeriod}).`;

        if (isPostpaid && clientDoneLogs.length > 0) {
          calculatedMonthlyAmount = clientDoneLogs.length * (client.pricePerClean || 150);
          const datesList = clientDoneLogs.slice(-4).map(l => l.originalDate).join(', ');
          invoiceNotes = `Consolidated Monthly Invoice (${clientDoneLogs.length} completed services). Executed visits: ${datesList}. Rate: ${client.pricePerClean || 150} AED.`;
        }

        if (existingForClient) {
          // Check if there is a new job done
          const hasNewJob = (client as any).lastCleanDate && new Date((client as any).lastCleanDate).getTime() > new Date(existingForClient.createdAt || 0).getTime();
          if (hasNewJob && existingForClient.id) {
            const newTotalAmt = existingForClient.amountDue + calculatedMonthlyAmount;
            const newOrigAmt = Math.round((newTotalAmt / 1.05) * 100) / 100;
            const newVatAmt = Math.round((newTotalAmt - newOrigAmt) * 100) / 100;
            await updateDoc(doc(db, 'billing_records', existingForClient.id), {
              notes: `${existingForClient.notes || ''} + New maintenance job executed & billed.`,
              amountDue: newTotalAmt,
              paysVat: true,
              vatAmount: newVatAmt
            });
            updatedCount++;
          } else {
            // Skip duplication
            skippedExistingCount++;
            continue;
          }
        } else {
          // 5-step UAE VAT breakdown: (totalPrice / 1.05) & vat = totalPrice - orig
          const origAmt = Math.round((calculatedMonthlyAmount / 1.05) * 100) / 100;
          const vatAmt = Math.round((calculatedMonthlyAmount - origAmt) * 100) / 100;
          await addDoc(recordsCol, {
            clientId: client.id,
            clientName: client.name,
            amountDue: calculatedMonthlyAmount,
            amountPaid: 0,
            dueDate: effectiveDueDate,
            status: 'unpaid' as BillingStatus,
            paymentType: pType,
            billingPeriod: targetPeriod,
            paysVat: true,
            vatAmount: vatAmt,
            notes: invoiceNotes,
            createdAt: new Date().toISOString()
          });
          createdCount++;
        }
      }

      setShowAutoGenModal(false);
      let summaryMsg = isAr
        ? `تم إنشاء ${createdCount} فاتورة بنجاح (${updatedCount} تم تحديثها).`
        : `Success! Generated ${createdCount} invoices (${updatedCount} updated).`;
      if (skippedPrepaidCount > 0) {
        summaryMsg += isAr
          ? ` تم استثناء ${skippedPrepaidCount} عميل لديهم دفعات مسبقة مغطاة.`
          : ` Skipped ${skippedPrepaidCount} prepaid clients covered by advance multi-month payments.`;
      }
      if (skippedExistingCount > 0) {
        summaryMsg += isAr
          ? ` (${skippedExistingCount} فاتورة موجودة مسبقاً لم تتغير).`
          : ` (${skippedExistingCount} existing invoices left intact).`;
      }
      triggerAlert(summaryMsg, 'success');
    } catch (err) {
      console.error('Error bulk billing with bracket:', err);
      triggerAlert(isAr ? 'فشل إنشاء الفواتير التلقائية' : 'Failed generating bulk monthly bill sheets.', 'error');
    } finally {
      setIsAutoGenerating(false);
    }
  };

  // Record a payment action
  const handleOpenPayment = (record: BillingRecord) => {
    setActiveRecord(record);
    setAmountPaid(record.amountDue); // default fill full
    setShowPaymentModal(true);
  };

  const handleRecordPaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRecord || !activeRecord.id) return;

    if (amountPaid <= 0) {
      triggerAlert('Paid amount must be positive.', 'error');
      return;
    }

    setIsSubmittingPayment(true);
    try {
      const recordDocRef = doc(db, 'billing_records', activeRecord.id);
      
      // If paid is less than due, mark unpaid still, otherwise mark paid
      const hasFullyPaid = amountPaid >= activeRecord.amountDue;
      const finalStatus: BillingStatus = hasFullyPaid ? 'paid' : (activeRecord.dueDate < paidDate ? 'late' : 'unpaid');

      const currentPeriodName = new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
      const isPastMonth = activeRecord.billingPeriod && activeRecord.billingPeriod.trim() !== currentPeriodName;
      const shouldArchive = isPastMonth && hasFullyPaid;

      await updateDoc(recordDocRef, {
        amountPaid: Number(amountPaid),
        paidDate,
        status: finalStatus,
        isArchived: shouldArchive ? true : (activeRecord.isArchived || false),
        archivedAt: shouldArchive ? new Date().toISOString() : (activeRecord.archivedAt || null),
        notes: `${activeRecord.notes || ''}\nPayment recorded on ${paidDate}`.trim()
      });

      // Save payment event to persistent invoice history
      const updatedPaymentRec: BillingRecord = {
        ...activeRecord,
        amountPaid: Number(amountPaid),
        paidDate,
        status: finalStatus
      };
      logInvoicePayment(
        updatedPaymentRec,
        Number(amountPaid),
        'cash',
        'Finance / Cashier',
        hasFullyPaid 
          ? `Settled in full (${Number(amountPaid)} AED)` 
          : `Partial payment recorded (${Number(amountPaid)} AED of ${activeRecord.amountDue} AED)`
      ).catch(err => console.warn('History log payment error:', err));

      setShowPaymentModal(false);
      setActiveRecord(null);
      triggerAlert('Receipt recorded and ledger statuses synchronized.', 'success');
    } catch (err) {
      console.error('Error saving payment metrics:', err);
      triggerAlert('Failed recording client payment transaction.', 'error');
    } finally {
      setIsSubmittingPayment(false);
    }
  };

  // Delete invoice (Password Confirmed + Actions History Logged)
  const handleDeleteRecord = async (id: string) => {
    const recToDelete = billingRecords.find(r => r.id === id);
    const actorUser: UserProfile = currentUser || {
      id: 'accounting_usr',
      name: 'Accounting Desk',
      email: '',
      role: 'accountant',
      avatarColor: 'bg-indigo-600'
    };

    setDeleteRecordId(null);

    const confirmed = await requestPasswordDeletion({
      currentUser: actorUser,
      actionType: 'BILLING_DELETE',
      entityType: 'billing_record',
      entityId: id,
      entityLabel: recToDelete ? `${formatInvoiceRef(recToDelete)} — ${recToDelete.clientName}` : id,
      changeSummary: `Deleted billing invoice ${recToDelete ? formatInvoiceRef(recToDelete) : id} (${recToDelete?.amountDue || 0} AED)`,
      beforeSnapshot: recToDelete || { id }
    });
    if (!confirmed) return;

    try {
      if (recToDelete) {
        await logInvoiceDeleted(
          recToDelete,
          actorUser.name || 'Admin / Accounting',
          `Invoice ${formatInvoiceRef(recToDelete)} removed from active ledger.`
        );
      }
      await deleteDoc(doc(db, 'billing_records', id));
      triggerAlert('Billing invoice deleted successfully and logged in Actions History.', 'success');
    } catch (err) {
      console.error('Error removing invoice:', err);
      triggerAlert('Failed to delete billing entry.', 'error');
    }
  };

  // Quick mark unpaid invoices as overdue
  const handleScanOverdue = async () => {
    const todayStr = new Date().toISOString().split('T')[0];
    const unpaidButLate = billingRecords.filter(r => r.status === 'unpaid' && r.dueDate < todayStr);

    if (unpaidButLate.length === 0) {
      triggerAlert('All unpaid invoices are currently within their due dates!', 'info');
      return;
    }

    setShowConfirmModal({
      title: 'Scan Overdue Invoices',
      message: `Found ${unpaidButLate.length} unpaid invoices past their due date. Mark them as Late / Overdue?`,
      onConfirm: () => executeScanOverdue(unpaidButLate)
    });
  };

  const executeScanOverdue = async (items: BillingRecord[]) => {
    try {
      for (const record of items) {
        if (record.id) {
          const docRef = doc(db, 'billing_records', record.id);
          await updateDoc(docRef, { status: 'late' });
        }
      }
      triggerAlert('Overdue invoices marked as Late.', 'success');
    } catch (err) {
      console.error('Error updating overdue items:', err);
      triggerAlert('Failed to update overdue items.', 'error');
    }
  };

  // KPI calculations
  const totalInvoiced = billingRecords.reduce((sum, r) => sum + (r.amountDue || 0), 0);
  const totalCollected = billingRecords.filter(r => r.status === 'paid').reduce((sum, r) => sum + (r.amountPaid || 0), 0);
  const totalOutstanding = billingRecords.filter(r => r.status !== 'paid').reduce((sum, r) => sum + (r.amountDue - r.amountPaid), 0);
  const totalLate = billingRecords.filter(r => r.status === 'late').reduce((sum, r) => sum + (r.amountDue - r.amountPaid), 0);

  // Active Invoices Ledger Records:
  // Shows all invoices for the current active month + any unpaid/late bills from past months.
  // Paid invoices from ended months are automatically archived into monthly folders.
  const currentPeriodName = React.useMemo(() => {
    return new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  }, []);

  const activeLedgerRecords = React.useMemo(() => {
    return billingRecords.filter(record => {
      // Archived paid records belong in monthly archive folders
      if (record.isArchived) return false;

      const isCurrentMonth = record.billingPeriod === currentPeriodName;
      const isUnpaidOrLate = record.status !== 'paid' && (record.amountPaid || 0) < record.amountDue;

      // Retain if current month OR if it's an unpaid bill from a previous month
      return isCurrentMonth || isUnpaidOrLate;
    });
  }, [billingRecords, currentPeriodName]);

  // Filter & Search active ledger, sorted depending on due date (default) or active sort preference
  const filteredRecords = React.useMemo(() => {
    const list = activeLedgerRecords.filter(record => {
      const matchedClient = clients.find(c => c.id === record.clientId);
      const term = searchTerm.toLowerCase();
      const matchesSearch = record.clientName.toLowerCase().includes(term) ||
                            (matchedClient?.nameAr && matchedClient.nameAr.toLowerCase().includes(term)) ||
                            (record.billingPeriod && record.billingPeriod.toLowerCase().includes(term));
      const matchesFilter = statusFilter === 'all' || record.status === statusFilter;
      return matchesSearch && matchesFilter;
    });

    return list.sort((a, b) => compareInvoices(a, b, sortField, sortOrder));
  }, [activeLedgerRecords, clients, searchTerm, statusFilter, sortField, sortOrder]);

  return (
    <div id="accounting-manager-container" className="space-y-6">
      
      {/* Workspace Top Navigation Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-3 rounded-2xl border border-slate-200 shadow-sm">
        <div className="flex items-center gap-1.5 overflow-x-auto p-1">
          <button
            type="button"
            onClick={() => {
              setAccountingViewMode('ledger');
              setSelectedMonthFolder(null);
            }}
            className={`px-4 py-2 rounded-xl text-xs font-extrabold uppercase tracking-wider transition flex items-center gap-2 cursor-pointer ${
              accountingViewMode === 'ledger' && !selectedMonthFolder
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <Receipt className="w-4 h-4 text-indigo-400" />
            <span>{isAr ? 'دفتر الفواتير النشطة' : 'Active Invoices Ledger'}</span>
            <span className="ml-1 px-2 py-0.5 rounded-full text-[9px] bg-indigo-500/20 text-indigo-600 font-mono font-bold">
              {activeLedgerRecords.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAccountingViewMode('monthly_folders');
              setSelectedMonthFolder(null);
            }}
            className={`px-4 py-2 rounded-xl text-xs font-extrabold uppercase tracking-wider transition flex items-center gap-2 cursor-pointer ${
              accountingViewMode === 'monthly_folders' || selectedMonthFolder
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <FolderArchive className="w-4 h-4 text-amber-400" />
            <span>{isAr ? 'مجلدات الفواتير المكتملة والشهرية' : 'Monthly Archived Folders'}</span>
            <span className="ml-1 px-2 py-0.5 rounded-full text-[9px] bg-amber-500/20 text-amber-600 font-mono font-bold">
              {monthFolderKeys.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAccountingViewMode('invoice_history');
              setSelectedMonthFolder(null);
            }}
            className={`px-4 py-2 rounded-xl text-xs font-extrabold uppercase tracking-wider transition flex items-center gap-2 cursor-pointer ${
              accountingViewMode === 'invoice_history'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <History className="w-4 h-4 text-purple-400" />
            <span>{isAr ? 'سجل تاريخ الفواتير الشامل' : 'Invoice History & Audit'}</span>
            <span className="ml-1 px-2 py-0.5 rounded-full text-[9px] bg-purple-500/20 text-purple-600 font-mono font-bold">
              {billingRecords.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAccountingViewMode('analytics');
              setSelectedMonthFolder(null);
            }}
            className={`px-4 py-2 rounded-xl text-xs font-extrabold uppercase tracking-wider transition flex items-center gap-2 cursor-pointer ${
              accountingViewMode === 'analytics'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <BarChart3 className="w-4 h-4 text-emerald-400" />
            <span>{isAr ? 'ملخص ومقارنة الإيرادات' : 'Monthly Financial Summaries'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAccountingViewMode('client_statement_report');
              setSelectedMonthFolder(null);
            }}
            className={`px-4 py-2 rounded-xl text-xs font-extrabold uppercase tracking-wider transition flex items-center gap-2 cursor-pointer ${
              accountingViewMode === 'client_statement_report'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <FileText className="w-4 h-4 text-cyan-400" />
            <span>{isAr ? 'كشف حسابات وتقارير العملاء والطباعة' : 'Client Statements & Reports'}</span>
            <span className="ml-1 px-2 py-0.5 rounded-full text-[9px] bg-cyan-500/20 text-cyan-600 font-mono font-bold">
              {billingRecords.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAccountingViewMode('collector_field_invoices');
              setSelectedMonthFolder(null);
            }}
            className={`px-4 py-2 rounded-xl text-xs font-extrabold uppercase tracking-wider transition flex items-center gap-2 cursor-pointer ${
              accountingViewMode === 'collector_field_invoices'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <Truck className="w-4 h-4 text-emerald-400" />
            <span>{isAr ? 'فواتير وإيصالات التحصيل الميداني' : 'Collector Field Invoices & Handover'}</span>
            <span className="ml-1 px-2 py-0.5 rounded-full text-[9px] bg-emerald-500/20 text-emerald-600 font-mono font-bold">
              {billingRecords.filter(r => r.status !== 'paid' && ((r.amountPaid || 0) < (r.amountDue || 0))).length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAccountingViewMode('aged_receivables');
              setSelectedMonthFolder(null);
            }}
            className={`px-4 py-2 rounded-xl text-xs font-extrabold uppercase tracking-wider transition flex items-center gap-2 cursor-pointer ${
              accountingViewMode === 'aged_receivables'
                ? 'bg-rose-900 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <Clock className="w-4 h-4 text-rose-400" />
            <span>{isAr ? 'أعمار الديون والتحصيل (30/60/90+)' : 'Aged Debt & Collections'}</span>
            <span className="ml-1 px-2 py-0.5 rounded-full text-[9px] bg-rose-500/20 text-rose-600 font-mono font-bold">
              {agedReceivablesData.totalOutstanding.toLocaleString()} AED
            </span>
          </button>
        </div>

        {/* Action Buttons Dropdown Menu */}
        <div className="relative shrink-0 flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setLogBookInitialClientId(undefined);
              setShowMunicipalLogBookModal(true);
            }}
            className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-xl text-[10px] uppercase tracking-wider transition flex items-center justify-center gap-1.5 shadow-sm cursor-pointer border border-emerald-500"
            title={isAr ? 'طباعة وتصدير سجل متابعة وصيانة مصائد الدهون المعتمد لدى بلدية العين' : 'Official Al Ain Municipality Printable Client Grease Trap Log Book'}
          >
            <FileText className="w-3.5 h-3.5 text-emerald-200" />
            <span>{isAr ? 'سجل بلدية العين (Log Book)' : 'Municipal Log Book'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerAlert(isAr ? 'تم مزامنة وتحديث البيانات من قاعدة بيانات فايرستور بنجاح!' : 'Data synced and refreshed from Firestore database successfully!', 'success');
            }}
            className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl text-[10px] uppercase tracking-wider transition flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
            title={isAr ? 'تحديث ومزامنة البيانات من فايرستور' : 'Sync and refresh data from Firestore'}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{isAr ? 'مزامنة / تحديث' : 'Sync / Refresh'}</span>
          </button>

          {/* Official UAE VAT 201 & Tax Invoices Export Button */}
          {canExportReports && (
            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(new CustomEvent('wingi-open-export-center', { detail: { tab: 'invoices_monthly' } }));
              }}
              className="px-3.5 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-black rounded-xl text-[10px] uppercase tracking-wider transition flex items-center justify-center gap-1.5 shadow-sm cursor-pointer border border-emerald-400/30"
              title={isAr ? 'تصدير إقرارات وفواتير ضريبة القيمة المضافة UAE VAT 201' : 'Official UAE VAT 201 Tax Invoices & Reports Export'}
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isAr ? 'تصدير ضريبي معتمد (UAE VAT Export)' : 'UAE VAT 201 Export'}</span>
              <span className="text-[8px] px-1 py-0.2 rounded bg-black/25 font-mono font-black">FTA</span>
            </button>
          )}

          {/* Quick Actions Dropdown Toggle */}
          <div className="relative">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const dropdown = document.getElementById('accounting-actions-dropdown');
                if (dropdown) {
                  dropdown.classList.toggle('hidden');
                }
              }}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-black rounded-xl text-[10px] uppercase tracking-wider transition flex items-center gap-2 shadow-sm cursor-pointer"
            >
              <span>{isAr ? '⚡ إجراءات العمليات المالية' : '⚡ Financial Operations'}</span>
              <ChevronDown className="w-3.5 h-3.5" />
            </button>

            {/* Dropdown Menu List */}
            <div id="accounting-actions-dropdown" className="hidden absolute right-0 mt-2 w-64 bg-white border border-slate-200 rounded-2xl shadow-xl z-50 p-2 space-y-1 animate-fade-in">
              {canExportReports && (
                <button
                  type="button"
                  onClick={() => {
                    window.dispatchEvent(new CustomEvent('wingi-open-export-center', { detail: { tab: 'invoices_history' } }));
                    document.getElementById('accounting-actions-dropdown')?.classList.add('hidden');
                  }}
                  className="w-full text-start px-3 py-2.5 hover:bg-emerald-50 rounded-xl text-xs font-bold text-slate-700 flex items-center gap-2.5 transition cursor-pointer border-b border-slate-100"
                >
                  <div className="p-1.5 bg-emerald-100 text-emerald-800 rounded-lg">
                    <Download className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="block text-[11px] font-black text-emerald-900">{isAr ? 'تصدير ضريبة القيمة المضافة UAE VAT 201' : 'UAE VAT 201 Tax Invoices Export'}</span>
                    <span className="block text-[9px] text-slate-500 font-normal">{isAr ? 'تنزيل Excel / PDF / CSV جاهز لبرامج المحاسبة' : 'Download Excel / PDF / Accounting CSV'}</span>
                  </div>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setShowMunicipalLogBookModal(true);
                  document.getElementById('accounting-actions-dropdown')?.classList.add('hidden');
                }}
                className="w-full text-start px-3 py-2.5 hover:bg-slate-50 rounded-xl text-xs font-bold text-slate-700 flex items-center gap-2.5 transition cursor-pointer"
              >
                <div className="p-1.5 bg-emerald-50 text-emerald-600 rounded-lg">
                  <FileText className="w-4 h-4" />
                </div>
                <div>
                  <span className="block text-[11px] font-black">{isAr ? 'سجل بلدية العين المعتمد' : 'Municipal Client Log Book'}</span>
                  <span className="block text-[9px] text-slate-400 font-normal">{isAr ? 'طباعة سجل يدوي لمفتشي البلدية' : 'Print manual log book for municipality'}</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCollectorExportSelectedIds([]);
                  setShowCollectorExportModal(true);
                  document.getElementById('accounting-actions-dropdown')?.classList.add('hidden');
                }}
                className="w-full text-start px-3 py-2.5 hover:bg-slate-50 rounded-xl text-xs font-bold text-slate-700 flex items-center gap-2.5 transition cursor-pointer"
              >
                <div className="p-1.5 bg-emerald-50 text-emerald-600 rounded-lg">
                  <Truck className="w-4 h-4" />
                </div>
                <div>
                  <span className="block text-[11px] font-black">{isAr ? 'تصدير للتحصيل (PAID)' : 'Export for Collectors'}</span>
                  <span className="block text-[9px] text-slate-400 font-normal">{isAr ? 'إيصالات مسددة لمندوبي التحصيل الميداني' : 'Mark PAID receipts for field agents'}</span>
                </div>
              </button>

                <button
                  type="button"
                  onClick={() => {
                    setAccountingViewMode('client_statement_report');
                    setSelectedMonthFolder(null);
                    document.getElementById('accounting-actions-dropdown')?.classList.add('hidden');
                  }}
                  className="w-full text-start px-3 py-2.5 hover:bg-slate-50 rounded-xl text-xs font-bold text-slate-700 flex items-center gap-2.5 transition cursor-pointer"
                >
                  <div className="p-1.5 bg-indigo-50 text-indigo-600 rounded-lg">
                    <Printer className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="block text-[11px] font-black">{isAr ? 'طباعة كشف الحسابات' : 'Statements & Print'}</span>
                    <span className="block text-[9px] text-slate-400 font-normal">{isAr ? 'عرض وطباعة كشوفات العملاء الرسمية' : 'Official statements & batch print'}</span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    handleAutoArchiveFinishedMonths();
                    document.getElementById('accounting-actions-dropdown')?.classList.add('hidden');
                  }}
                  className="w-full text-start px-3 py-2.5 hover:bg-slate-50 rounded-xl text-xs font-bold text-slate-700 flex items-center gap-2.5 transition cursor-pointer"
                >
                  <div className="p-1.5 bg-amber-50 text-amber-600 rounded-lg">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="block text-[11px] font-black">{isAr ? 'أرشفة الأشهر المنتهية' : 'Archive Finished Months'}</span>
                    <span className="block text-[9px] text-slate-400 font-normal">{isAr ? 'نقل الفواتير المسددة لمجلدات الأرشيف' : 'Move paid invoices to archive folders'}</span>
                  </div>
                </button>
              </div>
            </div>
          </div>
        </div>

      {/* KPI Financial Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        {/* KPI: Total Invoiced */}
        <div className="bg-white border border-slate-200 p-5 rounded-2xl shadow-sm flex items-center justify-between">
          <div className="space-y-1">
            <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest">
              {isAr ? 'إجمالي المبالغ المفوترة' : 'Total Invoiced'}
            </span>
            <span className="text-xl font-bold font-mono text-slate-800"> د.إ {totalInvoiced.toLocaleString()} </span>
            <span className="block text-[9px] text-slate-400 font-medium">
              {isAr ? 'إجمالي كشوفات جميع الفترات' : 'All periods statement total'}
            </span>
          </div>
          <div className="p-3 bg-blue-50 text-blue-600 rounded-xl border border-blue-100">
            <Receipt className="w-5 h-5" />
          </div>
        </div>

        {/* KPI: Collected sum */}
        <div className="bg-white border border-slate-200 p-5 rounded-2xl shadow-sm flex items-center justify-between">
          <div className="space-y-1">
            <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest">
              {isAr ? 'الإيرادات المحصلة' : 'Revenue Collected'}
            </span>
            <span className="text-xl font-bold font-mono text-emerald-600"> د.إ {totalCollected.toLocaleString()} </span>
            <span className="block text-[9px] text-emerald-600 font-bold block bg-emerald-50 w-fit px-1.5 rounded uppercase text-[8px] tracking-wider">
              {totalInvoiced > 0 ? Math.round((totalCollected / totalInvoiced) * 100) : 0}% {isAr ? 'نسبة التحصيل' : 'recovery rate'}
            </span>
          </div>
          <div className="p-3 bg-emerald-50 text-emerald-600 rounded-xl border border-emerald-100">
            <DollarSign className="w-5 h-5" />
          </div>
        </div>

        {/* KPI: Pending Collected */}
        <div className="bg-white border border-slate-200 p-5 rounded-2xl shadow-sm flex items-center justify-between">
          <div className="space-y-1">
            <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest">
              {isAr ? 'إجمالي المبالغ غير المدفوعة' : 'Total Unpaid'}
            </span>
            <span className="text-xl font-bold font-mono text-indigo-600"> د.إ {totalOutstanding.toLocaleString()} </span>
            <span className="block text-[9px] text-slate-400 font-medium font-semibold">
              {isAr ? 'في انتظار التحقق من الدفع' : 'Awaiting payment verification'}
            </span>
          </div>
          <div className="p-3 bg-indigo-50 text-indigo-600 rounded-xl border border-indigo-100">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        {/* KPI: Overdue sum */}
        <div className="bg-white border border-slate-200 p-5 rounded-2xl shadow-sm flex items-center justify-between">
          <div className="space-y-1">
            <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest">
              {isAr ? 'المتأخرات / الفواتير المستحقة' : 'Overdue / Late'}
            </span>
            <span className="text-xl font-bold font-mono text-rose-600"> د.إ {totalLate.toLocaleString()} </span>
            <span className="block text-[9px] text-rose-500 font-bold uppercase tracking-wider">
              {billingRecords.filter(r => r.status === 'late').length} {isAr ? 'حسابات متأخرة' : 'late accounts'}
            </span>
          </div>
          <div className="p-3 bg-rose-50 text-rose-600 rounded-xl border border-rose-100">
            <AlertTriangle className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* VIEW MODE 1: MONTHLY ARCHIVED FOLDERS HUB */}
      {accountingViewMode === 'monthly_folders' && selectedMonthFolder === null && (
        <div className="space-y-6 animate-fade-in">
          {/* Monthly Folders Hub Banner */}
          <div className="bg-slate-900 text-white p-6 rounded-2xl shadow-md border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <FolderArchive className="w-6 h-6 text-amber-400" />
                <h3 className="text-base font-black uppercase tracking-wider">
                  {isAr ? 'مجلدات الفواتير الشهرية والأرشيف المالي' : 'Monthly Invoice Archives & Summaries'}
                </h3>
              </div>
              <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
                {isAr
                  ? 'تتم أرشفة الفواتير تلقائياً لكل شهر بملف منفصل. يمكنك التعديل والحذف وتوليد التقرير المالي الموحد لكل شهر.'
                  : 'Invoices are organized into dedicated monthly archive folders. Open any folder to edit, delete, review summaries, or export official monthly financial statements.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setUpfrontModalClient(null);
                  setShowUpfrontPaymentModal(true);
                }}
                className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs uppercase tracking-wider transition flex items-center gap-1.5 cursor-pointer shadow-sm"
              >
                <CreditCard className="w-4 h-4" />
                {isAr ? 'تسجيل دفعة مقدمة (عدة أشهر)' : 'Record Upfront Payment'}
              </button>
              {showNewFolderInput ? (
                <div className="flex items-center gap-2 bg-slate-800 border border-amber-400/50 rounded-xl p-1.5 shadow-md animate-fade-in">
                  <input
                    type="text"
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newFolderName.trim()) {
                        setBillingPeriod(newFolderName.trim());
                        setShowCreateModal(true);
                        setShowNewFolderInput(false);
                        setNewFolderName('');
                      } else if (e.key === 'Escape') {
                        setShowNewFolderInput(false);
                      }
                    }}
                    placeholder={isAr ? 'مثال: September 2026' : 'e.g. September 2026'}
                    autoFocus
                    className="px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white placeholder-slate-400 outline-none focus:border-amber-400 w-40"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (newFolderName.trim()) {
                        setBillingPeriod(newFolderName.trim());
                        setShowCreateModal(true);
                        setShowNewFolderInput(false);
                        setNewFolderName('');
                      }
                    }}
                    className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-lg text-[10px] uppercase tracking-wider cursor-pointer"
                  >
                    {isAr ? 'إنشاء' : 'Create'}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setShowNewFolderInput(false); setNewFolderName(''); }}
                    className="p-1.5 text-slate-400 hover:text-white cursor-pointer"
                    aria-label="Cancel folder creation"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowNewFolderInput(true)}
                  className="px-4 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl text-xs uppercase tracking-wider transition flex items-center gap-1.5 cursor-pointer shadow-sm"
                >
                  <Plus className="w-4 h-4" />
                  {isAr ? 'إنشاء مجلد شهر جديد' : 'New Month Folder'}
                </button>
              )}
            </div>
          </div>

          {/* Monthly Folders Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {monthFolderKeys.length === 0 ? (
              <div className="col-span-full bg-white border border-slate-200 p-12 rounded-2xl text-center space-y-3">
                <FolderArchive className="w-12 h-12 text-slate-300 mx-auto" />
                <h4 className="text-sm font-bold text-slate-700 uppercase tracking-wider">No Month Folders Available</h4>
                <p className="text-xs text-slate-400 max-w-md mx-auto">
                  Create invoices with a specified billing period or click "Archive Finished Months" to group existing invoices automatically.
                </p>
              </div>
            ) : (
              monthFolderKeys.map((key) => {
                const folder = monthlyFoldersMap[key];
                const currentPeriodName = new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
                const isCurrentMonth = key === currentPeriodName;

                return (
                  <div
                    key={key}
                    onClick={() => setSelectedMonthFolder(key)}
                    className="bg-white border border-slate-200 hover:border-indigo-400 rounded-2xl p-6 shadow-sm hover:shadow-md transition-all cursor-pointer group flex flex-col justify-between space-y-4 relative overflow-hidden"
                  >
                    <div className="absolute top-0 right-0 w-24 h-24 bg-gradient-to-bl from-indigo-50 to-transparent rounded-bl-full pointer-events-none" />

                    <div className="space-y-3">
                      {/* Folder Top Bar */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3">
                          <div className="p-3 bg-amber-50 group-hover:bg-amber-100 text-amber-600 rounded-xl transition border border-amber-200/60">
                            <Folder className="w-6 h-6" />
                          </div>
                          <div>
                            <h4 className="text-sm font-extrabold text-slate-900 group-hover:text-indigo-600 transition flex items-center gap-1.5">
                              {folder.folderName}
                            </h4>
                            <span className="text-[10px] text-slate-400 font-medium font-mono">
                              {folder.records.length} {folder.records.length === 1 ? 'Invoice' : 'Invoices'}
                            </span>
                          </div>
                        </div>

                        <span className={`px-2.5 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider ${
                          isCurrentMonth 
                            ? 'bg-indigo-50 text-indigo-700 border border-indigo-200' 
                            : 'bg-slate-100 text-slate-600 border border-slate-200'
                        }`}>
                          {isCurrentMonth ? (isAr ? 'الدورة الحالية' : 'Active Cycle') : (isAr ? 'شهر مكتمل ومؤرشف' : 'Completed & Archived')}
                        </span>
                      </div>

                      {/* Financial Summary Breakdown */}
                      <div className="grid grid-cols-3 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200 text-center">
                        <div>
                          <span className="block text-[8px] font-bold text-slate-400 uppercase tracking-widest">Billed</span>
                          <span className="text-xs font-bold font-mono text-slate-800">د.إ {folder.totalBilled.toLocaleString()}</span>
                        </div>
                        <div>
                          <span className="block text-[8px] font-bold text-emerald-500 uppercase tracking-widest">Collected</span>
                          <span className="text-xs font-bold font-mono text-emerald-600">د.إ {folder.totalCollected.toLocaleString()}</span>
                        </div>
                        <div>
                          <span className="block text-[8px] font-bold text-rose-400 uppercase tracking-widest">Unpaid</span>
                          <span className="text-xs font-bold font-mono text-rose-600">د.إ {folder.totalOutstanding.toLocaleString()}</span>
                        </div>
                      </div>

                      {/* Recovery Progress Bar */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[10px]">
                          <span className="font-bold text-slate-500 uppercase tracking-wider">Collection Efficiency</span>
                          <span className="font-bold font-mono text-emerald-600">{folder.collectionRate}%</span>
                        </div>
                        <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden border border-slate-200/60">
                          <div
                            className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                            style={{ width: `${folder.collectionRate}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Card Footer */}
                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs font-bold text-indigo-600 group-hover:text-indigo-700">
                      <span className="flex items-center gap-1">
                        <FolderArchive className="w-3.5 h-3.5" />
                        {isAr ? 'فتح المجلد والملخص المالي' : 'Open Folder & Summary'}
                      </span>
                      <ChevronRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* VIEW MODE 1.B: SINGLE MONTH FOLDER DIRECTORY VIEW */}
      {(accountingViewMode === 'monthly_folders' || selectedMonthFolder !== null) && selectedMonthFolder !== null && (
        <div className="space-y-6 animate-fade-in">
          {/* Breadcrumb & Top Bar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setSelectedMonthFolder(null)}
                className="flex items-center gap-1.5 px-3 py-2 text-xs font-extrabold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-xl transition cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>{isAr ? 'الرجوع للمجلدات' : 'Back to Month Folders'}</span>
              </button>
              <div className="h-4 w-px bg-slate-200 hidden sm:block" />
              <div className="flex items-center gap-2">
                <Folder className="w-5 h-5 text-amber-500" />
                <h3 className="text-sm font-extrabold text-slate-900 uppercase tracking-wider">
                  {selectedMonthFolder} {isAr ? 'مجلد فواتير شهر' : 'Archived Invoices Folder'}
                </h3>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setMonthlyReportFolder(selectedMonthFolder);
                  setShowMonthlyReportModal(true);
                }}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition flex items-center gap-1.5 cursor-pointer shadow-sm"
              >
                <FileText className="w-4 h-4 text-indigo-400" />
                <span>{isAr ? 'طباعة / تصدير التقرير المالي الموحد' : 'Export Monthly Summary Report'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setBillingPeriod(selectedMonthFolder);
                  setShowCreateModal(true);
                }}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition flex items-center gap-1.5 cursor-pointer shadow-sm"
              >
                <Plus className="w-4 h-4" />
                <span>{isAr ? 'إضافة فاتورة لهذا الشهر' : 'Add Invoice to Folder'}</span>
              </button>
            </div>
          </div>

          {/* Monthly Executive Summary Header */}
          {monthlyFoldersMap[selectedMonthFolder] && (
            <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 text-white p-6 rounded-2xl shadow-lg border border-slate-800 grid grid-cols-2 md:grid-cols-5 gap-4">
              <div>
                <span className="block text-[9px] font-bold text-slate-400 uppercase tracking-widest">Folder Total Billed</span>
                <span className="text-lg font-bold font-mono text-white mt-0.5 block">
                  د.إ {monthlyFoldersMap[selectedMonthFolder].totalBilled.toLocaleString()}
                </span>
              </div>
              <div>
                <span className="block text-[9px] font-bold text-emerald-400 uppercase tracking-widest">Collected Revenue</span>
                <span className="text-lg font-bold font-mono text-emerald-400 mt-0.5 block">
                  د.إ {monthlyFoldersMap[selectedMonthFolder].totalCollected.toLocaleString()}
                </span>
              </div>
              <div>
                <span className="block text-[9px] font-bold text-rose-400 uppercase tracking-widest">Unpaid Balance</span>
                <span className="text-lg font-bold font-mono text-rose-400 mt-0.5 block">
                  د.إ {monthlyFoldersMap[selectedMonthFolder].totalOutstanding.toLocaleString()}
                </span>
              </div>
              <div>
                <span className="block text-[9px] font-bold text-indigo-300 uppercase tracking-widest">Collection Rate</span>
                <span className="text-lg font-bold font-mono text-indigo-300 mt-0.5 block">
                  {monthlyFoldersMap[selectedMonthFolder].collectionRate}%
                </span>
              </div>
              <div className="col-span-2 md:col-span-1">
                <span className="block text-[9px] font-bold text-amber-400 uppercase tracking-widest">Accounts & Status</span>
                <span className="text-xs font-semibold text-slate-300 mt-1 block">
                  {monthlyFoldersMap[selectedMonthFolder].paidCount} Paid • {monthlyFoldersMap[selectedMonthFolder].unpaidCount} Pending • {monthlyFoldersMap[selectedMonthFolder].lateCount} Late
                </span>
              </div>
            </div>
          )}

          {/* Table Toolbar & Search inside folder */}
          <div className="bg-white border border-slate-200 p-5 rounded-2xl shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <span className={`absolute inset-y-0 ${isRtl ? 'right-0 pr-3' : 'left-0 pl-3'} flex items-center text-slate-400`}>
                  <Search className="w-4 h-4" />
                </span>
                <input
                  type="text"
                  placeholder={isAr ? 'البحث داخل مجلد هذا الشهر...' : 'Search invoices in this month folder...'}
                  value={selectedFolderSearch}
                  onChange={(e) => setSelectedFolderSearch(e.target.value)}
                  className={`w-full ${isRtl ? 'pr-9 pl-4' : 'pl-9 pr-4'} py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600`}
                />
              </div>

              <div className="flex gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 w-fit">
                <button
                  type="button"
                  onClick={() => setSelectedFolderStatus('all')}
                  className={`px-3 py-1.5 rounded-lg text-[9px] font-bold uppercase tracking-widest cursor-pointer ${
                    selectedFolderStatus === 'all' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedFolderStatus('paid')}
                  className={`px-3 py-1.5 rounded-lg text-[9px] font-bold uppercase tracking-widest cursor-pointer ${
                    selectedFolderStatus === 'paid' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-500'
                  }`}
                >
                  Paid
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedFolderStatus('unpaid')}
                  className={`px-3 py-1.5 rounded-lg text-[9px] font-bold uppercase tracking-widest cursor-pointer ${
                    selectedFolderStatus === 'unpaid' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-500'
                  }`}
                >
                  Unpaid
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedFolderStatus('late')}
                  className={`px-3 py-1.5 rounded-lg text-[9px] font-bold uppercase tracking-widest cursor-pointer ${
                    selectedFolderStatus === 'late' ? 'bg-rose-600 text-white shadow-sm' : 'text-slate-500'
                  }`}
                >
                  Late
                </button>
              </div>
            </div>

            {/* Batch Selection Action Bar */}
            {selectedRecordIds.length > 0 && (
              <div className="bg-indigo-50 border border-indigo-200 p-3 rounded-xl flex items-center justify-between gap-3 text-xs animate-fade-in">
                <span className="font-bold text-indigo-900">
                  {selectedRecordIds.length} invoice(s) selected in {selectedMonthFolder}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCollectorExportSelectedIds(selectedRecordIds);
                      setShowCollectorExportModal(true);
                    }}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-[10px] uppercase tracking-wider cursor-pointer flex items-center gap-1"
                    title="Export selected records for collecting team with marked PAID receipts"
                  >
                    <Truck className="w-3 h-3" />
                    <span>Export for Collectors ({selectedRecordIds.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBulkMarkPaid(selectedRecordIds)}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-[10px] uppercase tracking-wider cursor-pointer"
                  >
                    Mark Paid
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRecordsToMove(selectedRecordIds);
                      setShowMoveModal(true);
                    }}
                    className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold rounded-lg text-[10px] uppercase tracking-wider cursor-pointer"
                  >
                    Move Folder
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBulkDeleteRecords(selectedRecordIds)}
                    className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-lg text-[10px] uppercase tracking-wider cursor-pointer"
                  >
                    Delete Selected
                  </button>
                </div>
              </div>
            )}

            {/* Folder Table + Mobile Cards */}
            {(() => {
              const folderRecs = (monthlyFoldersMap[selectedMonthFolder]?.records || [])
                .filter(r => {
                  const client = clients.find(c => c.id === r.clientId);
                  const term = selectedFolderSearch.toLowerCase();
                  const matchSearch = r.clientName.toLowerCase().includes(term) || (client?.nameAr && client.nameAr.toLowerCase().includes(term));
                  const matchStatus = selectedFolderStatus === 'all' || r.status === selectedFolderStatus;
                  return matchSearch && matchStatus;
                })
                .sort((a, b) => compareInvoices(a, b, sortField, sortOrder));

              return (
                <>
                  {/* Mobile Stacked Cards (<768px) */}
                  <div className="md:hidden border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden">
                    {folderRecs.length === 0 ? (
                      <div className="text-center py-10 text-slate-400">
                        <Folder className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                        <p className="text-[10px] font-bold uppercase tracking-widest">No invoices found in this month folder</p>
                      </div>
                    ) : (
                      folderRecs.map((record) => {
                        const todayStr = new Date().toISOString().split('T')[0];
                        const isLate = record.status === 'unpaid' && record.dueDate < todayStr;
                        const currentStatus = isLate ? 'late' : record.status;
                        const matchedClient = clients.find(c => c.id === record.clientId);
                        const isSelected = selectedRecordIds.includes(record.id || '');

                        return (
                          <div key={`mob-folder-${record.id}`} className={`p-3.5 space-y-2.5 ${isSelected ? 'bg-indigo-50/40' : 'bg-white'}`}>
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-start gap-2.5 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      setSelectedRecordIds(prev => [...prev, record.id!]);
                                    } else {
                                      setSelectedRecordIds(prev => prev.filter(id => id !== record.id));
                                    }
                                  }}
                                  className="mt-1 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 shrink-0"
                                />
                                <div className="min-w-0">
                                  <div className="font-bold text-slate-800 uppercase tracking-wide text-xs truncate">
                                    {isAr && matchedClient?.nameAr ? matchedClient.nameAr : record.clientName}
                                  </div>
                                  {matchedClient?.location && (
                                    <span className="text-[10px] text-slate-500 block truncate">📍 {matchedClient.location}</span>
                                  )}
                                  {matchedClient && (
                                    <span className="inline-flex items-center gap-1 text-[9px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200/70 px-1.5 py-0.5 rounded mt-1">
                                      🗓️ {formatPaymentPeriodDisplay(matchedClient, isAr ? 'ar' : 'en').label}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <span className={`inline-block px-2 py-0.5 font-extrabold uppercase tracking-wider text-[8px] rounded border whitespace-nowrap shrink-0 ${
                                currentStatus === 'paid' ? 'bg-green-50 text-green-700 border-green-200' :
                                currentStatus === 'late' ? 'bg-rose-50 text-rose-700 border-rose-300' :
                                'bg-indigo-50 text-indigo-700 border-indigo-200'
                              }`}>
                                {currentStatus}
                              </span>
                            </div>

                            <div className="grid grid-cols-2 gap-2 bg-slate-50 rounded-xl p-2.5 text-[11px] tabular-nums">
                              <div>
                                <span className="text-[9px] font-bold uppercase text-slate-400 block">{isAr ? 'المبلغ المفوتر' : 'Invoiced'}</span>
                                <span className="font-mono font-bold text-slate-800 block">د.إ {Number(record.amountDue).toLocaleString()}</span>
                                <span className="text-[9px] text-slate-400 block">
                                  {isAr ? 'الأصل:' : 'Base:'} {(Math.round((record.amountDue / 1.05) * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} + {isAr ? 'ضريبة:' : 'VAT:'} {(Math.round((record.amountDue - (record.amountDue / 1.05)) * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                              </div>
                              <div className={isAr ? 'text-left' : 'text-right'}>
                                <span className="text-[9px] font-bold uppercase text-slate-400 block">{isAr ? 'المدفوع / الاستحقاق' : 'Paid / Deadlines'}</span>
                                <span className="font-mono font-bold text-emerald-600 block">
                                  {record.amountPaid > 0 ? `د.إ ${Number(record.amountPaid).toLocaleString()}` : '—'}
                                </span>
                                <span className="text-[10px] font-mono text-slate-600 block">Due: {record.dueDate}</span>
                                {record.paidDate && <span className="text-[10px] font-mono text-emerald-600 block">Paid: {record.paidDate}</span>}
                              </div>
                            </div>

                            <div className="flex items-center justify-end gap-1.5 flex-wrap pt-0.5">
                              <button type="button" onClick={() => handleOpenEditModal(record)} className="p-1.5 text-slate-500 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition cursor-pointer" title="Edit Invoice Details">
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button type="button" onClick={() => handleOpenInvoice(record)} className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition cursor-pointer" title="Print / View Invoice">
                                <FileText className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => { setHistoryModalRecord(record); setShowInvoiceHistoryModal(true); }}
                                className="p-1.5 text-slate-500 hover:text-purple-600 hover:bg-purple-50 rounded-lg transition cursor-pointer"
                                title={isAr ? 'عرض سجل وتاريخ الفاتورة' : 'View Invoice Audit History'}
                              >
                                <History className="w-4 h-4 text-purple-600" />
                              </button>
                              {currentStatus !== 'paid' && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenPayment(record)}
                                  className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-bold uppercase tracking-wider transition cursor-pointer whitespace-nowrap"
                                >
                                  Pay
                                </button>
                              )}
                              <button type="button" onClick={() => record.id && handleDeleteRecord(record.id)} className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer" title="Delete Invoice">
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Desktop Folder Table */}
                  <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-xl">
                    <table className={`w-full ${isAr ? 'text-right' : 'text-left'} border-collapse tabular-nums`}>
                      <thead>
                        <tr className="bg-slate-50/75 border-b border-slate-200 text-slate-400 text-[9px] font-bold uppercase tracking-wider">
                          <th className="px-4 py-3 w-10 text-center">
                            <input
                              type="checkbox"
                              onChange={(e) => {
                                const allRecs = (monthlyFoldersMap[selectedMonthFolder]?.records || []);
                                if (e.target.checked) {
                                  setSelectedRecordIds(allRecs.map(r => r.id!).filter(Boolean));
                                } else {
                                  setSelectedRecordIds([]);
                                }
                              }}
                              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                            />
                          </th>
                          <th onClick={() => handleToggleSort('clientName')} className="px-5 py-3 cursor-pointer hover:bg-slate-100 transition select-none group">
                            <div className="flex items-center gap-1.5">
                              <span>{isAr ? 'تفاصيل العميل' : 'Client details'}</span>
                              {sortField === 'clientName' ? (
                                sortOrder === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-indigo-600" /> : <ArrowDown className="w-3.5 h-3.5 text-indigo-600" />
                              ) : (
                                <ArrowUpDown className="w-3 h-3 text-slate-300 opacity-0 group-hover:opacity-100 transition" />
                              )}
                            </div>
                          </th>
                          <th onClick={() => handleToggleSort('amountDue')} className={`px-5 py-3 cursor-pointer hover:bg-slate-100 transition select-none group ${isAr ? 'text-left' : 'text-right'}`}>
                            <div className={`flex items-center gap-1.5 ${isAr ? 'justify-start' : 'justify-end'}`}>
                              <span>{isAr ? 'المبلغ المفوتر' : 'Invoiced sum'}</span>
                              {sortField === 'amountDue' ? (
                                sortOrder === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-indigo-600" /> : <ArrowDown className="w-3.5 h-3.5 text-indigo-600" />
                              ) : (
                                <ArrowUpDown className="w-3 h-3 text-slate-300 opacity-0 group-hover:opacity-100 transition" />
                              )}
                            </div>
                          </th>
                          <th className={`px-5 py-3 ${isAr ? 'text-left' : 'text-right'}`}>{isAr ? 'المبلغ المدفوع' : 'Paid sum'}</th>
                          <th onClick={() => handleToggleSort('dueDate')} className="px-5 py-3 cursor-pointer hover:bg-slate-100 transition select-none group">
                            <div className="flex items-center gap-1.5">
                              <span>{isAr ? 'مواعيد الاستحقاق' : 'Billing deadlines'}</span>
                              {sortField === 'dueDate' ? (
                                sortOrder === 'asc' ? (
                                  <ArrowUp className="w-3.5 h-3.5 text-indigo-600 font-bold" />
                                ) : (
                                  <ArrowDown className="w-3.5 h-3.5 text-indigo-600 font-bold" />
                                )
                              ) : (
                                <ArrowUpDown className="w-3 h-3 text-slate-300 opacity-0 group-hover:opacity-100 transition" />
                              )}
                              <span className="text-[8px] px-1.5 py-0.5 bg-indigo-50 text-indigo-600 font-semibold rounded border border-indigo-200/50">
                                {sortField === 'dueDate' ? (sortOrder === 'asc' ? (isAr ? 'الأقرب' : 'Earliest') : (isAr ? 'الأحدث' : 'Latest')) : (isAr ? 'استحقاق' : 'Due')}
                              </span>
                            </div>
                          </th>
                          <th onClick={() => handleToggleSort('status')} className="px-5 py-3 text-center cursor-pointer hover:bg-slate-100 transition select-none group">
                            <div className="flex items-center justify-center gap-1.5">
                              <span>{isAr ? 'حالة الدفع' : 'Payment status'}</span>
                              {sortField === 'status' ? (
                                sortOrder === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-indigo-600" /> : <ArrowDown className="w-3.5 h-3.5 text-indigo-600" />
                              ) : (
                                <ArrowUpDown className="w-3 h-3 text-slate-300 opacity-0 group-hover:opacity-100 transition" />
                              )}
                            </div>
                          </th>
                          <th className="px-5 py-3 text-center">{isAr ? 'إجراءات السجل' : 'Actions'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-xs">
                        {folderRecs.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="text-center py-12 text-slate-400">
                              <Folder className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                              <p className="text-[10px] font-bold uppercase tracking-widest">No invoices found in this month folder</p>
                            </td>
                          </tr>
                        ) : (
                          folderRecs.map((record) => {
                            const todayStr = new Date().toISOString().split('T')[0];
                            const isLate = record.status === 'unpaid' && record.dueDate < todayStr;
                            const currentStatus = isLate ? 'late' : record.status;
                            const matchedClient = clients.find(c => c.id === record.clientId);
                            const isSelected = selectedRecordIds.includes(record.id || '');

                            return (
                              <tr key={record.id} className={`hover:bg-slate-50/50 transition ${isSelected ? 'bg-indigo-50/40' : ''}`}>
                                <td className="px-4 py-4 text-center">
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={(e) => {
                                      if (e.target.checked) {
                                        setSelectedRecordIds(prev => [...prev, record.id!]);
                                      } else {
                                        setSelectedRecordIds(prev => prev.filter(id => id !== record.id));
                                      }
                                    }}
                                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                  />
                                </td>
                                <td className="px-5 py-4">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-bold text-slate-800 uppercase tracking-wide">
                                      {isAr && matchedClient?.nameAr ? matchedClient.nameAr : record.clientName}
                                    </span>
                                  </div>
                                  {matchedClient?.location && (
                                    <span className="text-[9px] text-slate-500 block">📍 {matchedClient.location}</span>
                                  )}
                                  {matchedClient && (
                                    <span className="inline-flex items-center gap-1 text-[9px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200/70 px-1.5 py-0.5 rounded mt-0.5" title="فترة استحقاق السداد الشهري">
                                      <span>🗓️ {formatPaymentPeriodDisplay(matchedClient, isAr ? 'ar' : 'en').label}</span>
                                    </span>
                                  )}
                                </td>
                                <td className={`px-5 py-4 ${isAr ? 'text-left' : 'text-right'} font-mono`}>
                                  <span className="font-bold text-slate-800 block text-xs">
                                    د.إ {Number(record.amountDue).toLocaleString()}
                                  </span>
                                  <span className="text-[9px] text-slate-400 block font-sans font-medium mt-0.5">
                                    {isAr ? 'الأصل:' : 'Base:'} {(Math.round((record.amountDue / 1.05) * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} + {isAr ? 'ضريبة:' : 'VAT:'} {(Math.round((record.amountDue - (record.amountDue / 1.05)) * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  </span>
                                </td>
                                <td className={`px-5 py-4 ${isAr ? 'text-left' : 'text-right'} font-bold font-mono text-emerald-600`}>
                                  {record.amountPaid > 0 ? `د.إ ${Number(record.amountPaid).toLocaleString()}` : '—'}
                                </td>
                                <td className="px-5 py-4 space-y-1 font-mono text-[10px]">
                                  <div><span className="text-slate-400">Due:</span> <span className="font-semibold text-slate-700">{record.dueDate}</span></div>
                                  {record.paidDate && <div><span className="text-emerald-500">Paid:</span> <span className="font-semibold text-emerald-600">{record.paidDate}</span></div>}
                                </td>
                                <td className="px-5 py-4 text-center">
                                  <span className={`inline-block px-2 py-0.5 font-extrabold uppercase tracking-wider text-[8px] rounded border whitespace-nowrap ${
                                    currentStatus === 'paid' ? 'bg-green-50 text-green-700 border-green-200' :
                                    currentStatus === 'late' ? 'bg-rose-50 text-rose-700 border-rose-300' :
                                    'bg-indigo-50 text-indigo-700 border-indigo-200'
                                  }`}>
                                    {currentStatus}
                                  </span>
                                </td>
                                <td className="px-5 py-4">
                                  <div className="flex items-center justify-center gap-1.5">
                                    {/* Edit Invoice Button */}
                                    <button
                                      type="button"
                                      onClick={() => handleOpenEditModal(record)}
                                      className="p-1.5 text-slate-500 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition cursor-pointer"
                                      title="Edit Invoice Details"
                                    >
                                      <Edit3 className="w-4 h-4" />
                                    </button>

                                    {/* Print Invoice Button */}
                                    <button
                                      type="button"
                                      onClick={() => handleOpenInvoice(record)}
                                      className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition cursor-pointer"
                                      title="Print / View Invoice"
                                    >
                                      <FileText className="w-4 h-4" />
                                    </button>

                                    {/* View Invoice Audit History Button */}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setHistoryModalRecord(record);
                                        setShowInvoiceHistoryModal(true);
                                      }}
                                      className="p-1.5 text-slate-500 hover:text-purple-600 hover:bg-purple-50 rounded-lg transition cursor-pointer"
                                      title={isAr ? 'عرض سجل وتاريخ الفاتورة' : 'View Invoice Audit History'}
                                    >
                                      <History className="w-4 h-4 text-purple-600" />
                                    </button>

                                    {/* Record Payment Button */}
                                    {currentStatus !== 'paid' && (
                                      <button
                                        type="button"
                                        onClick={() => handleOpenPayment(record)}
                                        className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[9px] font-bold uppercase tracking-wider transition cursor-pointer whitespace-nowrap"
                                      >
                                        Pay
                                      </button>
                                    )}

                                    {/* Delete Button */}
                                    <button
                                      type="button"
                                      onClick={() => record.id && handleDeleteRecord(record.id)}
                                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                                      title="Delete Invoice"
                                    >
                                      <Trash2 className="w-4 h-4" />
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
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* VIEW MODE: COMPREHENSIVE INVOICE HISTORY & FULL AUDIT TRAIL */}
      {accountingViewMode === 'invoice_history' && (
        <div className="space-y-6 animate-fade-in">
          {/* Header Banner */}
          <div className="bg-gradient-to-r from-slate-900 via-purple-950 to-slate-900 rounded-3xl p-6 text-white shadow-xl border border-purple-900/40 relative overflow-hidden">
            <div className="absolute top-0 right-0 w-96 h-96 bg-purple-500/10 rounded-full blur-3xl pointer-events-none"></div>
            
            <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="space-y-2">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-purple-500/20 border border-purple-400/30 text-purple-300 text-xs font-black uppercase tracking-wider">
                  <ShieldCheck className="w-3.5 h-3.5 text-purple-400" />
                  <span>{isAr ? 'الأرشيف المحاسبي والرقابي الدائم' : 'Immutable Financial Audit Trail'}</span>
                </div>
                <h2 className="text-xl md:text-2xl font-black tracking-tight text-white flex items-center gap-2.5">
                  <History className="w-6 h-6 text-purple-400" />
                  <span>{isAr ? 'سجل تاريخ الفواتير الشامل والرقابة المحاسبية' : 'Invoice History & Full Audit Trail'}</span>
                </h2>
                <p className="text-xs text-purple-200/80 max-w-2xl leading-relaxed">
                  {isAr
                    ? 'أرشيف رقمي موحد ومحفوظ سحابياً لجميع فواتير واشتراكات العملاء (المسجلين والفوريين بدون عقد)، مع توثيق زمني دقيق لكل عملية إنشاء، تعديل، تسوية دفع، إحالة للمناديب، وطباعة كشوفات.'
                    : 'Unified cloud-persisted audit record of all client invoices (contracted & ad-hoc new clients), with complete chronological logging of creations, updates, settlements, collector dispatches, and print events.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={loadGlobalHistory}
                  disabled={isLoadingGlobalHistory}
                  className="px-4 py-2.5 bg-purple-900/60 hover:bg-purple-800 border border-purple-700/60 text-white rounded-xl text-xs font-bold transition flex items-center gap-2 cursor-pointer shadow-sm disabled:opacity-50"
                  title="Refresh Audit Records"
                >
                  <RefreshCw className={`w-4 h-4 text-purple-300 ${isLoadingGlobalHistory ? 'animate-spin' : ''}`} />
                  <span>{isAr ? 'تحديث السجل' : 'Refresh Audit'}</span>
                </button>

                {/* Sub-tab Switcher */}
                <div className="bg-slate-800/80 p-1 rounded-xl flex items-center border border-purple-500/30">
                  <button
                    type="button"
                    onClick={() => setHistorySubTab('invoices')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                      historySubTab === 'invoices'
                        ? 'bg-purple-600 text-white shadow-md'
                        : 'text-purple-200 hover:text-white'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{isAr ? 'جميع الفواتير والمستندات' : 'All Historical Invoices'}</span>
                    <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-black/30 font-mono">
                      {billingRecords.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistorySubTab('timeline')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                      historySubTab === 'timeline'
                        ? 'bg-purple-600 text-white shadow-md'
                        : 'text-purple-200 hover:text-white'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>{isAr ? 'سجل العمليات الزمني المباشر' : 'Live Audit Stream'}</span>
                    <span className="px-1.5 py-0.2 rounded-full text-[9px] bg-black/30 font-mono">
                      {globalInvoiceHistory.length}
                    </span>
                  </button>
                </div>
              </div>
            </div>

            {/* KPI Cards Strip */}
            {(() => {
              const totalBilledAllTime = billingRecords.reduce((acc, r) => acc + (Number(r.amountDue) || 0), 0);
              const totalCollectedAllTime = billingRecords.reduce((acc, r) => acc + (Number(r.amountPaid) || 0), 0);
              const adHocRecords = billingRecords.filter(r => r.isUnregisteredClient);
              const adHocTotal = adHocRecords.reduce((acc, r) => acc + (Number(r.amountDue) || 0), 0);

              return (
                <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-4 gap-3 mt-6 pt-5 border-t border-purple-800/40">
                  <div className="bg-slate-900/60 backdrop-blur-sm p-3.5 rounded-2xl border border-purple-500/20">
                    <span className="text-[10px] text-purple-300 font-bold uppercase tracking-wider block">
                      {isAr ? 'إجمالي الفواتير المسجلة' : 'Total Invoices Recorded'}
                    </span>
                    <span className="text-xl font-black text-white font-mono mt-0.5 block">
                      {billingRecords.length}
                    </span>
                    <span className="text-[9px] text-purple-300/70 block mt-0.5">
                      {billingRecords.filter(r => r.status === 'paid').length} {isAr ? 'مدفوعة بالكامل' : 'fully paid'}
                    </span>
                  </div>

                  <div className="bg-slate-900/60 backdrop-blur-sm p-3.5 rounded-2xl border border-purple-500/20">
                    <span className="text-[10px] text-purple-300 font-bold uppercase tracking-wider block">
                      {isAr ? 'إجمالي المبالغ المفوترة' : 'Total Invoiced (All-Time)'}
                    </span>
                    <span className="text-xl font-black text-purple-300 font-mono mt-0.5 block">
                      د.إ {totalBilledAllTime.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                    <span className="text-[9px] text-purple-300/70 block mt-0.5">
                      {isAr ? 'شامل ضريبة القيمة المضافة' : 'VAT inclusive'}
                    </span>
                  </div>

                  <div className="bg-slate-900/60 backdrop-blur-sm p-3.5 rounded-2xl border border-purple-500/20">
                    <span className="text-[10px] text-emerald-400 font-bold uppercase tracking-wider block">
                      {isAr ? 'إجمالي التحصيلات الفعلية' : 'Total Collected (All-Time)'}
                    </span>
                    <span className="text-xl font-black text-emerald-400 font-mono mt-0.5 block">
                      د.إ {totalCollectedAllTime.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                    <span className="text-[9px] text-emerald-400/70 block mt-0.5">
                      {totalBilledAllTime > 0 ? `${Math.round((totalCollectedAllTime / totalBilledAllTime) * 100)}% ${isAr ? 'نسبة التحصيل' : 'recovery rate'}` : '0%'}
                    </span>
                  </div>

                  <div className="bg-slate-900/60 backdrop-blur-sm p-3.5 rounded-2xl border border-purple-500/20">
                    <span className="text-[10px] text-amber-300 font-bold uppercase tracking-wider block flex items-center gap-1">
                      <Sparkles className="w-3 h-3 text-amber-400" />
                      <span>{isAr ? 'فواتير عملاء بدون عقد (فورية)' : 'Ad-hoc (No Contract)'}</span>
                    </span>
                    <span className="text-xl font-black text-amber-300 font-mono mt-0.5 block">
                      {adHocRecords.length}
                    </span>
                    <span className="text-[9px] text-amber-300/70 block mt-0.5">
                      د.إ {adHocTotal.toLocaleString()} {isAr ? 'إجمالي القيمة' : 'total value'}
                    </span>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* SUB-TAB 1: ALL HISTORICAL INVOICES LEDGER & AUDIT */}
          {historySubTab === 'invoices' && (
            <div className="space-y-4">
              {/* Search & Filter Toolbar */}
              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
                  {/* Search Input */}
                  <div className="relative flex-1 min-w-[220px]">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder={isAr ? 'بحث برقم الفاتورة، اسم العميل، الموقع، الخدمة أو الهاتف...' : 'Search by Invoice #, client name, location, service, phone...'}
                      value={historySearchTerm}
                      onChange={(e) => setHistorySearchTerm(e.target.value)}
                      className="w-full pl-9 pr-4 py-2 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-purple-500 focus:outline-none"
                    />
                    {historySearchTerm && (
                      <button
                        onClick={() => setHistorySearchTerm('')}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs"
                      >
                        ✕
                      </button>
                    )}
                  </div>

                  {/* Client Type Filter */}
                  <div className="flex bg-slate-100 p-1 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setHistoryClientTypeFilter('all')}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                        historyClientTypeFilter === 'all'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      {isAr ? 'الكل' : 'All'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistoryClientTypeFilter('contracted')}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                        historyClientTypeFilter === 'contracted'
                          ? 'bg-white text-indigo-700 shadow-sm'
                          : 'text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      {isAr ? 'اشتراكات وعقود' : 'Contracts'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistoryClientTypeFilter('unregistered')}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1 ${
                        historyClientTypeFilter === 'unregistered'
                          ? 'bg-white text-amber-700 shadow-sm'
                          : 'text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      <Sparkles className="w-3 h-3 text-amber-500" />
                      <span>{isAr ? 'بدون عقد' : 'Ad-hoc'}</span>
                    </button>
                  </div>

                  {/* Status Filter */}
                  <div className="flex bg-slate-100 p-1 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setHistoryStatusFilter('all')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                        historyStatusFilter === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'
                      }`}
                    >
                      {isAr ? 'الكل' : 'All'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistoryStatusFilter('paid')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                        historyStatusFilter === 'paid' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-500'
                      }`}
                    >
                      {isAr ? 'مدفوعة' : 'Paid'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistoryStatusFilter('unpaid')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                        historyStatusFilter === 'unpaid' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-500'
                      }`}
                    >
                      {isAr ? 'غير مدفوعة' : 'Unpaid'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistoryStatusFilter('late')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                        historyStatusFilter === 'late' ? 'bg-rose-600 text-white shadow-sm' : 'text-slate-500'
                      }`}
                    >
                      {isAr ? 'متأخرة' : 'Late'}
                    </button>
                  </div>

                  {/* Billing Period Dropdown */}
                  {(() => {
                    const uniquePeriods = Array.from(new Set(billingRecords.map(r => r.billingPeriod).filter(Boolean)));
                    return (
                      <select
                        value={historyPeriodFilter}
                        onChange={(e) => setHistoryPeriodFilter(e.target.value)}
                        className="py-1.5 px-3 border border-slate-200 rounded-xl text-xs bg-white text-slate-700 font-bold focus:outline-none focus:ring-2 focus:ring-purple-500"
                      >
                        <option value="all">{isAr ? 'جميع الفترات الشهرية' : 'All Billing Periods'}</option>
                        {uniquePeriods.map(p => (
                          <option key={p} value={p}>{p}</option>
                        ))}
                      </select>
                    );
                  })()}
                </div>
              </div>

              {/* Invoices Table */}
              {(() => {
                const filtered = billingRecords.filter(rec => {
                  // Search filter
                  if (historySearchTerm.trim()) {
                    const term = historySearchTerm.toLowerCase();
                    const invoiceRef = formatInvoiceRef(rec).toLowerCase();
                    const clientName = (rec.clientName || '').toLowerCase();
                    const loc = (rec.clientLocation || '').toLowerCase();
                    const sName = (rec.serviceName || '').toLowerCase();
                    const phone = (rec.clientPhone || '').toLowerCase();
                    const id = (rec.id || '').toLowerCase();
                    if (!invoiceRef.includes(term) && !clientName.includes(term) && !loc.includes(term) && !sName.includes(term) && !phone.includes(term) && !id.includes(term)) {
                      return false;
                    }
                  }

                  // Client Type filter
                  if (historyClientTypeFilter === 'contracted' && rec.isUnregisteredClient) return false;
                  if (historyClientTypeFilter === 'unregistered' && !rec.isUnregisteredClient) return false;

                  // Status filter
                  if (historyStatusFilter !== 'all') {
                    if (rec.status !== historyStatusFilter) return false;
                  }

                  // Period filter
                  if (historyPeriodFilter !== 'all') {
                    if (rec.billingPeriod !== historyPeriodFilter) return false;
                  }

                  return true;
                });

                if (filtered.length === 0) {
                  return (
                    <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center space-y-3">
                      <div className="w-12 h-12 bg-purple-50 text-purple-600 rounded-2xl flex items-center justify-center mx-auto">
                        <History className="w-6 h-6" />
                      </div>
                      <h4 className="text-sm font-black text-slate-800">
                        {isAr ? 'لا توجد فواتير تطابق معايير البحث المحددة' : 'No Invoices Match the Selected Filter'}
                      </h4>
                      <p className="text-xs text-slate-500 max-w-sm mx-auto">
                        {isAr ? 'جرّب تغيير كلمات البحث أو إعادة ضبط خيارات التصفية لعرض السجلات.' : 'Try adjusting your search query or reset the filters to see records.'}
                      </p>
                    </div>
                  );
                }

                return (
                  <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                    {/* Mobile Stacked Cards (<768px) */}
                    <div className="md:hidden divide-y divide-slate-100">
                      {filtered.map(record => {
                        const isPaid = record.status === 'paid';
                        const isLate = record.status === 'late';
                        const invRef = formatInvoiceRef(record);
                        const netBase = record.amountDue - (record.vatAmount || 0);

                        return (
                          <div key={`mob-hist-${record.id || invRef}`} className="p-4 space-y-2.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-mono font-extrabold text-slate-900 bg-slate-100 px-2 py-0.5 rounded text-[11px] border border-slate-200 whitespace-nowrap">
                                    {invRef}
                                  </span>
                                  {record.isUnregisteredClient ? (
                                    <span className="inline-flex items-center gap-1 text-[9px] font-bold text-amber-700 bg-amber-50 border border-amber-200/70 px-1.5 py-0.5 rounded whitespace-nowrap">
                                      <Sparkles className="w-2.5 h-2.5 text-amber-500" />
                                      <span>{isAr ? 'فوري' : 'Ad-hoc'}</span>
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-[9px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200/70 px-1.5 py-0.5 rounded whitespace-nowrap">
                                      <span>{isAr ? 'عقد' : 'Contract'}</span>
                                    </span>
                                  )}
                                </div>
                                <div className="font-bold text-slate-900 text-xs mt-1 truncate">{record.clientName}</div>
                                {record.clientPhone && (
                                  <span className="text-[10px] text-slate-500 block font-mono">📞 {record.clientPhone}</span>
                                )}
                              </div>
                              <span className={`inline-block px-2.5 py-1 rounded-full text-[9px] font-black uppercase tracking-wider whitespace-nowrap shrink-0 ${
                                isPaid ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                : isLate ? 'bg-rose-100 text-rose-800 border border-rose-300'
                                : 'bg-indigo-100 text-indigo-800 border border-indigo-300'
                              }`}>
                                {isPaid ? (isAr ? 'مدفوعة' : 'Paid') : isLate ? (isAr ? 'متأخرة' : 'Late') : (isAr ? 'غير مدفوعة' : 'Unpaid')}
                              </span>
                            </div>

                            <div className="grid grid-cols-2 gap-2 bg-slate-50 rounded-xl p-2.5 text-[11px] tabular-nums">
                              <div>
                                <span className="text-[9px] uppercase font-bold text-slate-400 block">{isAr ? 'الفترة / الاستحقاق' : 'Period & Due'}</span>
                                <span className="font-mono font-bold text-slate-700 block">{record.billingPeriod || 'N/A'}</span>
                                <span className="font-mono text-[10px] text-slate-500">Due: {record.dueDate}</span>
                              </div>
                              <div className={isAr ? 'text-left' : 'text-right'}>
                                <span className="text-[9px] uppercase font-bold text-slate-400 block">{isAr ? 'الإجمالي / المدفوع' : 'Total & Paid'}</span>
                                <span className="font-mono font-black text-slate-900 block">
                                  د.إ {Number(record.amountDue).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                                <span className="text-[9px] font-mono text-slate-500 block">
                                  Net {netBase.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · {record.paysVat === false ? '0%' : `VAT ${(record.vatAmount || 0).toFixed(2)}`}
                                </span>
                                {Number(record.amountPaid) > 0 && (
                                  <span className="text-[10px] font-mono text-emerald-600 font-bold block">Paid: د.إ {Number(record.amountPaid).toLocaleString()}</span>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center justify-end gap-1.5 pt-0.5">
                              <button
                                type="button"
                                onClick={() => { setHistoryModalRecord(record); setShowInvoiceHistoryModal(true); }}
                                className="p-1.5 bg-purple-50 hover:bg-purple-100 text-purple-700 rounded-lg transition cursor-pointer border border-purple-200"
                                title={isAr ? 'عرض سجل وتاريخ وتفاصيل الفاتورة الشامل' : 'View Full Invoice Audit Timeline'}
                              >
                                <History className="w-4 h-4 text-purple-700" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setActivePrintRecord(record);
                                  setInvoiceViewMode('client');
                                  setShowInvoicePrintModal(true);
                                  logInvoicePrinted(record, 'client_invoice', 'User / Accountant').catch(console.warn);
                                }}
                                className="p-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg transition cursor-pointer border border-indigo-200"
                                title={isAr ? 'طباعة / تصدير فاتورة الحساب' : 'Print / View Official Invoice'}
                              >
                                <FileText className="w-4 h-4 text-indigo-700" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setActivePrintRecord(record);
                                  setInvoiceViewMode('collection_receipt');
                                  setShowInvoicePrintModal(true);
                                  logInvoicePrinted(record, 'collection_receipt', 'User / Accountant').catch(console.warn);
                                }}
                                className="p-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-lg transition cursor-pointer border border-emerald-200"
                                title={isAr ? 'طباعة سند قبض مدفوع بالكامل' : 'Print Official Settled Paid Voucher'}
                              >
                                <Receipt className="w-4 h-4 text-emerald-700" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const refCode = record.id ? record.id.substring(0, 8).toUpperCase() : 'TEMP';
                                  setShareModalConfig({
                                    isOpen: true,
                                    title: `${invoiceLang === 'ar' ? 'فاتورة حساب' : 'Official Invoice'} #${refCode}`,
                                    documentType: 'invoice',
                                    clientName: record.clientName,
                                    refCode: refCode,
                                    shareUrl: `${window.location.origin}/invoice/${record.id || ''}`
                                  });
                                  logInvoiceShared(record, 'direct_link', 'User / Accountant').catch(console.warn);
                                }}
                                className="p-1.5 bg-teal-50 hover:bg-teal-100 text-teal-700 rounded-lg transition cursor-pointer border border-teal-200"
                                title={isAr ? 'مشاركة مستند الفاتورة' : 'Share Invoice'}
                              >
                                <Share2 className="w-4 h-4 text-teal-700" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Desktop Table */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left text-xs text-slate-600 tabular-nums">
                        <thead className="bg-slate-50/80 border-b border-slate-200 text-slate-700 uppercase font-black tracking-wider text-[10px]">
                          <tr>
                            <th className="px-5 py-3.5">{isAr ? 'رقم الفاتورة والتاريخ' : 'Invoice Ref & Date'}</th>
                            <th className="px-5 py-3.5">{isAr ? 'العميل والخدمة' : 'Client & Service'}</th>
                            <th className="px-5 py-3.5">{isAr ? 'الفترة والاستحقاق' : 'Period & Due'}</th>
                            <th className={`px-5 py-3.5 ${isAr ? 'text-left' : 'text-right'}`}>{isAr ? 'المبلغ الأساسي' : 'Net (Excl. VAT)'}</th>
                            <th className={`px-5 py-3.5 ${isAr ? 'text-left' : 'text-right'}`}>{isAr ? 'الضريبة' : 'VAT (5%)'}</th>
                            <th className={`px-5 py-3.5 ${isAr ? 'text-left' : 'text-right'}`}>{isAr ? 'الإجمالي والمدفوع' : 'Total & Paid'}</th>
                            <th className="px-5 py-3.5 text-center">{isAr ? 'حالة الدفع' : 'Status'}</th>
                            <th className="px-5 py-3.5 text-center">{isAr ? 'العمليات والتدقيق' : 'Actions & Audit'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filtered.map(record => {
                            const isPaid = record.status === 'paid';
                            const isLate = record.status === 'late';
                            const invRef = formatInvoiceRef(record);
                            const netBase = record.amountDue - (record.vatAmount || 0);

                            return (
                              <tr key={record.id || Math.random()} className="hover:bg-purple-50/30 transition">
                                <td className="px-5 py-4 font-mono">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-extrabold text-slate-900 bg-slate-100 px-2 py-0.5 rounded text-[11px] border border-slate-200">
                                      {invRef}
                                    </span>
                                    {record.isUnregisteredClient ? (
                                      <span className="inline-flex items-center gap-1 text-[9px] font-bold text-amber-700 bg-amber-50 border border-amber-200/70 px-1.5 py-0.5 rounded">
                                        <Sparkles className="w-2.5 h-2.5 text-amber-500" />
                                        <span>{isAr ? 'فوري / بدون عقد' : 'Ad-hoc'}</span>
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 text-[9px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200/70 px-1.5 py-0.5 rounded">
                                        <span>{isAr ? 'عقد دوري' : 'Contract'}</span>
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-[10px] text-slate-400 block mt-1">
                                    {record.invoiceDate || (record.createdAt ? record.createdAt.split('T')[0] : 'N/A')}
                                  </span>
                                </td>

                                <td className="px-5 py-4">
                                  <div className="font-bold text-slate-900 text-xs">
                                    {record.clientName}
                                  </div>
                                  {record.clientPhone && (
                                    <span className="text-[10px] text-slate-500 block font-mono">
                                      📞 {record.clientPhone}
                                    </span>
                                  )}
                                  {(record.serviceName || record.clientLocation) && (
                                    <span className="text-[10px] text-purple-700 block mt-0.5 font-medium truncate max-w-xs">
                                      📍 {record.clientLocation || ''} {record.serviceName ? `• ${record.serviceName}` : ''}
                                    </span>
                                  )}
                                </td>

                                <td className="px-5 py-4 text-xs font-mono">
                                  <div className="font-bold text-slate-700">{record.billingPeriod || 'N/A'}</div>
                                  <span className="text-[10px] text-slate-400 block mt-0.5">
                                    Due: {record.dueDate}
                                  </span>
                                </td>

                                <td className={`px-5 py-4 font-mono ${isAr ? 'text-left' : 'text-right'}`}>
                                  <span className="font-semibold text-slate-700">
                                    د.إ {netBase.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  </span>
                                </td>

                                <td className={`px-5 py-4 font-mono ${isAr ? 'text-left' : 'text-right'}`}>
                                  {record.paysVat === false ? (
                                    <span className="text-[10px] text-slate-400 font-sans font-bold">{isAr ? 'معفى' : '0%'}</span>
                                  ) : (
                                    <span className="text-purple-700 font-bold">
                                      د.إ {(record.vatAmount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </span>
                                  )}
                                </td>

                                <td className={`px-5 py-4 font-mono ${isAr ? 'text-left' : 'text-right'}`}>
                                  <div className="font-black text-slate-900 text-xs">
                                    د.إ {Number(record.amountDue).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  </div>
                                  {Number(record.amountPaid) > 0 ? (
                                    <span className="text-[10px] text-emerald-600 font-bold block mt-0.5">
                                      Paid: د.إ {Number(record.amountPaid).toLocaleString()}
                                    </span>
                                  ) : (
                                    <span className="text-[10px] text-slate-400 block mt-0.5">Unpaid</span>
                                  )}
                                </td>

                                <td className="px-5 py-4 text-center">
                                  <span className={`inline-block px-2.5 py-1 rounded-full text-[9px] font-black uppercase tracking-wider whitespace-nowrap ${
                                    isPaid
                                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                      : isLate
                                      ? 'bg-rose-100 text-rose-800 border border-rose-300'
                                      : 'bg-indigo-100 text-indigo-800 border border-indigo-300'
                                  }`}>
                                    {isPaid ? (isAr ? 'مدفوعة' : 'Paid') : isLate ? (isAr ? 'متأخرة' : 'Late') : (isAr ? 'غير مدفوعة' : 'Unpaid')}
                                  </span>
                                </td>

                                <td className="px-5 py-4 text-center">
                                  <div className="flex items-center justify-center gap-1.5">
                                    {/* Open Full History Timeline Modal */}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setHistoryModalRecord(record);
                                        setShowInvoiceHistoryModal(true);
                                      }}
                                      className="p-1.5 bg-purple-50 hover:bg-purple-100 text-purple-700 rounded-lg transition cursor-pointer border border-purple-200 shadow-xs"
                                      title={isAr ? 'عرض سجل وتاريخ وتفاصيل الفاتورة الشامل' : 'View Full Invoice Audit Timeline'}
                                    >
                                      <History className="w-4 h-4 text-purple-700" />
                                    </button>

                                    {/* Print Invoice */}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActivePrintRecord(record);
                                        setInvoiceViewMode('client');
                                        setShowInvoicePrintModal(true);
                                        logInvoicePrinted(record, 'client_invoice', 'User / Accountant').catch(console.warn);
                                      }}
                                      className="p-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg transition cursor-pointer border border-indigo-200"
                                      title={isAr ? 'طباعة / تصدير فاتورة الحساب' : 'Print / View Official Invoice'}
                                    >
                                      <FileText className="w-4 h-4 text-indigo-700" />
                                    </button>

                                    {/* Print as Paid Voucher */}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActivePrintRecord(record);
                                        setInvoiceViewMode('collection_receipt');
                                        setShowInvoicePrintModal(true);
                                        logInvoicePrinted(record, 'collection_receipt', 'User / Accountant').catch(console.warn);
                                      }}
                                      className="p-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-lg transition cursor-pointer border border-emerald-200"
                                      title={isAr ? 'طباعة سند قبض مدفوع بالكامل' : 'Print Official Settled Paid Voucher'}
                                    >
                                      <Receipt className="w-4 h-4 text-emerald-700" />
                                    </button>

                                    {/* Share Button */}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const refCode = record.id ? record.id.substring(0, 8).toUpperCase() : 'TEMP';
                                        setShareModalConfig({
                                          isOpen: true,
                                          title: `${invoiceLang === 'ar' ? 'فاتورة حساب' : 'Official Invoice'} #${refCode}`,
                                          documentType: 'invoice',
                                          clientName: record.clientName,
                                          refCode: refCode,
                                          shareUrl: `${window.location.origin}/invoice/${record.id || ''}`
                                        });
                                        logInvoiceShared(record, 'direct_link', 'User / Accountant').catch(console.warn);
                                      }}
                                      className="p-1.5 bg-teal-50 hover:bg-teal-100 text-teal-700 rounded-lg transition cursor-pointer border border-teal-200"
                                      title={isAr ? 'مشاركة مستند الفاتورة' : 'Share Invoice'}
                                    >
                                      <Share2 className="w-4 h-4 text-teal-700" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* SUB-TAB 2: LIVE CHRONOLOGICAL TIMELINE / AUDIT STREAM */}
          {historySubTab === 'timeline' && (
            <div className="space-y-4">
              {/* Timeline Actions Filter */}
              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-black text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                    <Filter className="w-3.5 h-3.5 text-purple-600" />
                    <span>{isAr ? 'تصفية حسب نوع العملية:' : 'Filter Action:'}</span>
                  </span>

                  {[
                    { id: 'all', label: isAr ? 'جميع العمليات' : 'All Events' },
                    { id: 'created', label: isAr ? 'إنشاء الفاتورة' : 'Created' },
                    { id: 'payment_received', label: isAr ? 'تسوية ودفعات' : 'Paid & Settled' },
                    { id: 'updated', label: isAr ? 'تعديل البيانات' : 'Updated' },
                    { id: 'dispatched_to_collector', label: isAr ? 'إحالة للمناديب' : 'Dispatched' },
                    { id: 'printed', label: isAr ? 'طباعة وحفظ' : 'Printed' },
                    { id: 'shared', label: isAr ? 'مشاركة' : 'Shared' },
                    { id: 'deleted', label: isAr ? 'حذف' : 'Deleted' }
                  ].map(action => (
                    <button
                      key={action.id}
                      type="button"
                      onClick={() => setHistoryActionFilter(action.id)}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                        historyActionFilter === action.id
                          ? 'bg-purple-600 text-white shadow-sm'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {action.label}
                    </button>
                  ))}
                </div>

                <span className="text-xs text-slate-500 font-mono">
                  {globalInvoiceHistory.length} {isAr ? 'حدث مسجل' : 'events logged'}
                </span>
              </div>

              {/* Event Stream List */}
              {(() => {
                const filteredEvents = globalInvoiceHistory.filter(e => {
                  if (historyActionFilter !== 'all' && e.action !== historyActionFilter) return false;
                  if (historySearchTerm.trim()) {
                    const term = historySearchTerm.toLowerCase();
                    const ref = (e.invoiceRef || '').toLowerCase();
                    const client = (e.clientName || '').toLowerCase();
                    const details = (e.details || '').toLowerCase();
                    const actor = (e.performedBy || '').toLowerCase();
                    if (!ref.includes(term) && !client.includes(term) && !details.includes(term) && !actor.includes(term)) {
                      return false;
                    }
                  }
                  return true;
                });

                if (filteredEvents.length === 0) {
                  return (
                    <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center space-y-3">
                      <div className="w-12 h-12 bg-purple-50 text-purple-600 rounded-2xl flex items-center justify-center mx-auto">
                        <Clock className="w-6 h-6" />
                      </div>
                      <h4 className="text-sm font-black text-slate-800">
                        {isAr ? 'لا توجد عمليات مسجلة تطابق التصفية' : 'No Audit Events Found'}
                      </h4>
                      <p className="text-xs text-slate-500 max-w-sm mx-auto">
                        {isAr ? 'يتم توثيق كل عملية إنشاء، تعديل، سداد، أو طباعة فواتير تلقائياً فور حدوثها.' : 'Any invoice creation, payment, update, dispatch, or print action is automatically logged here.'}
                      </p>
                    </div>
                  );
                }

                return (
                  <div className="space-y-3">
                    {filteredEvents.map((entry, idx) => {
                      const isCreation = entry.action === 'created';
                      const isPayment = entry.action === 'payment_recorded' || entry.action === 'settled';
                      const isDispatch = entry.action === 'dispatched';
                      const isPrint = entry.action === 'printed';
                      const isUpdate = entry.action === 'updated';
                      const isDelete = entry.action === 'deleted';
                      const isShare = entry.action === 'shared';

                      const badgeBg = isPayment
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : isCreation
                        ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                        : isDispatch
                        ? 'bg-purple-50 text-purple-800 border-purple-200'
                        : isPrint
                        ? 'bg-sky-50 text-sky-800 border-sky-200'
                        : isDelete
                        ? 'bg-rose-50 text-rose-800 border-rose-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200';

                      return (
                        <div
                          key={entry.id || `${entry.invoiceId}_${entry.timestamp}_${idx}`}
                          className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm hover:shadow-md transition flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                        >
                          <div className="flex items-start gap-3.5">
                            <div className={`p-2.5 rounded-xl border shrink-0 ${badgeBg}`}>
                              {isPayment && <CheckCircle2 className="w-5 h-5 text-emerald-600" />}
                              {isCreation && <FileText className="w-5 h-5 text-indigo-600" />}
                              {isDispatch && <Truck className="w-5 h-5 text-purple-600" />}
                              {isPrint && <Printer className="w-5 h-5 text-sky-600" />}
                              {isUpdate && <Edit3 className="w-5 h-5 text-amber-600" />}
                              {isDelete && <Trash2 className="w-5 h-5 text-rose-600" />}
                              {isShare && <Share2 className="w-5 h-5 text-teal-600" />}
                            </div>

                            <div className="space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-extrabold text-slate-900 text-xs font-mono bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                                  {entry.invoiceRef}
                                </span>
                                <span className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full border ${badgeBg}`}>
                                  {entry.action.replace(/_/g, ' ')}
                                </span>
                                <span className="font-bold text-slate-800 text-xs">
                                  {entry.clientName}
                                </span>
                              </div>

                              <p className="text-xs text-slate-600 leading-relaxed font-medium">
                                {isAr && entry.detailsAr ? entry.detailsAr : entry.details}
                              </p>

                              <div className="flex items-center gap-3 text-[10px] text-slate-400 font-mono pt-0.5">
                                <span className="flex items-center gap-1">
                                  <Clock className="w-3 h-3" />
                                  <span>{new Date(entry.timestamp).toLocaleString(isAr ? 'ar-AE' : 'en-US')}</span>
                                </span>
                                {entry.performedBy && (
                                  <span className="flex items-center gap-1">
                                    <span>👤 {entry.performedBy}</span>
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Quick Action Button */}
                          <div className="shrink-0 flex items-center gap-2 sm:self-center">
                            {(() => {
                              const matchedInvoice = billingRecords.find(r => r.id === entry.invoiceId);
                              return (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (matchedInvoice) {
                                      setHistoryModalRecord(matchedInvoice);
                                      setShowInvoiceHistoryModal(true);
                                    } else {
                                      // If invoice deleted or archived, show modal with this history entry
                                      setHistoryModalRecord(null);
                                      setShowInvoiceHistoryModal(true);
                                    }
                                  }}
                                  className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-sm"
                                >
                                  <History className="w-3.5 h-3.5 text-purple-300" />
                                  <span>{isAr ? 'عرض السجل' : 'Timeline'}</span>
                                </button>
                              );
                            })()}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          )}
        </div>
      )}

      {/* VIEW MODE 2: FINANCIAL ANALYTICS & SUMMARY */}
      {accountingViewMode === 'analytics' && selectedMonthFolder === null && (
        <div className="space-y-6 animate-fade-in">
          <div className="bg-white border border-slate-200 p-6 rounded-2xl shadow-sm space-y-4">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-emerald-600" />
              <h3 className="text-sm font-extrabold text-slate-900 uppercase tracking-wider">
                {isAr ? 'ملخصات الأداء المالي لكل شهر' : 'Monthly Financial Performance Summaries'}
              </h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
              {monthFolderKeys.map(key => {
                const folder = monthlyFoldersMap[key];
                return (
                  <div key={key} className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-slate-800 text-xs">{key}</span>
                      <span className="text-[10px] font-mono bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-full font-bold">
                        {folder.records.length} Bills
                      </span>
                    </div>

                    <div className="space-y-1 text-xs">
                      <div className="flex justify-between text-slate-600">
                        <span>Total Invoiced:</span>
                        <span className="font-mono font-bold">د.إ {folder.totalBilled.toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between text-emerald-600 font-medium">
                        <span>Total Collected:</span>
                        <span className="font-mono font-bold">د.إ {folder.totalCollected.toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between text-rose-600 font-medium">
                        <span>Outstanding Unpaid:</span>
                        <span className="font-mono font-bold">د.إ {folder.totalOutstanding.toLocaleString()}</span>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                      <span className="text-[10px] font-bold text-slate-400 uppercase">Collection Rate</span>
                      <span className="text-xs font-bold font-mono text-emerald-600">{folder.collectionRate}%</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* VIEW MODE 3: CLIENT STATEMENT REPORT & PRINTABLE AUDIT SHEETS */}
      {accountingViewMode === 'client_statement_report' && (
        <ClientStatementReport
          clients={clients}
          billingRecords={billingRecords}
          initialFilter={statementInitialStatus}
          onClose={() => setAccountingViewMode('ledger')}
        />
      )}

      {/* VIEW MODE 4: COLLECTOR FIELD INVOICES & HANDOVER SUITE TAB */}
      {accountingViewMode === 'collector_field_invoices' && (
        <CollectingTeamExporter
          clients={clients}
          billingRecords={billingRecords}
          isEmbeddedTab={true}
          onClose={() => setAccountingViewMode('ledger')}
        />
      )}

      {/* VIEW MODE 5: AGED RECEIVABLES & OVERDUE DEBT COLLECTION (30 / 60 / 90+ DAYS) */}
      {accountingViewMode === 'aged_receivables' && (
        <div className="space-y-6 animate-fade-in">
          {/* Header Banner */}
          <div className="bg-gradient-to-r from-slate-950 via-rose-950 to-slate-900 text-white p-6 rounded-2xl shadow-md border border-rose-900/50 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Clock className="w-6 h-6 text-rose-400" />
                <h3 className="text-base font-black uppercase tracking-wider">
                  {isAr ? 'أعمار الديون وتحصيل المتأخرات (30 / 60 / 90+ يوماً)' : 'Aged Receivables & Overdue Debt Collection (30 / 60 / 90+ Days)'}
                </h3>
              </div>
              <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
                {isAr
                  ? 'جدولة المستحقات المالية بحسب فترات التأخير مع إمكانية إرسال إشعار مطالبة رسمي عبر الواتساب متضمناً الرقم الضريبي للشركة وتفاصيل السداد البنكي بنقرة واحدة.'
                  : 'Track unpaid balances classified by days overdue (<30d, 31-60d, 61-90d, 90+d). Launch official bilingual WhatsApp payment demand notices with TRN 104505164800003 in 1 click.'}
              </p>
            </div>

            <div className="flex items-center gap-3">
              {canExportReports && (
                <button
                  type="button"
                  onClick={() => {
                    window.dispatchEvent(new CustomEvent('wingi-open-export-center', { detail: { tab: 'aged_receivables' } }));
                  }}
                  className="px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-black rounded-xl text-xs uppercase tracking-wider transition flex items-center gap-1.5 cursor-pointer shadow-sm"
                >
                  <Download className="w-4 h-4" />
                  {isAr ? 'تصدير إكسل و PDF في مركز التقارير' : 'Export Excel/PDF in Center'}
                </button>
              )}

              <button
                type="button"
                onClick={() => setAccountingViewMode('ledger')}
                className="px-4 py-2.5 bg-white/10 hover:bg-white/20 text-white font-bold rounded-xl text-xs uppercase tracking-wider transition flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                {isAr ? 'العودة للدفتر' : 'Back to Ledger'}
              </button>
            </div>
          </div>

          {/* 4 Aging KPI Metric Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 p-5 rounded-2xl shadow-sm flex items-center justify-between">
              <div className="space-y-1">
                <span className="block text-[10px] font-bold text-emerald-600 uppercase tracking-widest">
                  {isAr ? 'أقل من 30 يوماً (ساري)' : '< 30 Days (Current)'}
                </span>
                <span className="text-xl font-bold font-mono text-emerald-800">
                  د.إ {agedReceivablesData.totalCurrent.toLocaleString()}
                </span>
                <span className="block text-[9px] text-slate-400 font-medium">
                  {agedReceivablesData.items.filter(i => i.current > 0).length} {isAr ? 'حساب' : 'accounts'}
                </span>
              </div>
              <div className="p-3 bg-emerald-50 text-emerald-600 rounded-xl border border-emerald-100">
                <CheckCircle2 className="w-5 h-5" />
              </div>
            </div>

            <div className="bg-white border border-slate-200 p-5 rounded-2xl shadow-sm flex items-center justify-between">
              <div className="space-y-1">
                <span className="block text-[10px] font-bold text-amber-600 uppercase tracking-widest">
                  {isAr ? '31 - 60 يوماً (متأخر)' : '31 - 60 Days (Late)'}
                </span>
                <span className="text-xl font-bold font-mono text-amber-800">
                  د.إ {agedReceivablesData.total31to60.toLocaleString()}
                </span>
                <span className="block text-[9px] text-slate-400 font-medium">
                  {agedReceivablesData.items.filter(i => i.days31to60 > 0).length} {isAr ? 'حساب' : 'accounts'}
                </span>
              </div>
              <div className="p-3 bg-amber-50 text-amber-600 rounded-xl border border-amber-100">
                <Clock className="w-5 h-5" />
              </div>
            </div>

            <div className="bg-white border border-slate-200 p-5 rounded-2xl shadow-sm flex items-center justify-between">
              <div className="space-y-1">
                <span className="block text-[10px] font-bold text-orange-600 uppercase tracking-widest">
                  {isAr ? '61 - 90 يوماً (خطر)' : '61 - 90 Days (Overdue)'}
                </span>
                <span className="text-xl font-bold font-mono text-orange-800">
                  د.إ {agedReceivablesData.total61to90.toLocaleString()}
                </span>
                <span className="block text-[9px] text-slate-400 font-medium">
                  {agedReceivablesData.items.filter(i => i.days61to90 > 0).length} {isAr ? 'حساب' : 'accounts'}
                </span>
              </div>
              <div className="p-3 bg-orange-50 text-orange-600 rounded-xl border border-orange-100">
                <AlertTriangle className="w-5 h-5" />
              </div>
            </div>

            <div className="bg-white border border-rose-200 p-5 rounded-2xl shadow-sm flex items-center justify-between bg-rose-50/20">
              <div className="space-y-1">
                <span className="block text-[10px] font-bold text-rose-600 uppercase tracking-widest">
                  {isAr ? 'أكثر من 90 يوماً (حرج جداً)' : '90+ Days (Critical Debt)'}
                </span>
                <span className="text-xl font-black font-mono text-rose-700">
                  د.إ {agedReceivablesData.total90Plus.toLocaleString()}
                </span>
                <span className="block text-[9px] text-rose-600 font-bold uppercase">
                  {agedReceivablesData.items.filter(i => i.days90Plus > 0).length} {isAr ? 'حساب في مرحلة الإشعار القانوني' : 'accounts in critical risk'}
                </span>
              </div>
              <div className="p-3 bg-rose-100 text-rose-600 rounded-xl border border-rose-200">
                <AlertTriangle className="w-5 h-5" />
              </div>
            </div>
          </div>

          {/* Aging Filter Controls & Table Card */}
          <div className="bg-white border border-slate-200 p-6 rounded-2xl shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              {/* Search Bar */}
              <div className="relative flex-1 max-w-sm">
                <span className={`absolute inset-y-0 ${isRtl ? 'right-0 pr-3' : 'left-0 pl-3'} flex items-center text-slate-400`}>
                  <Search className="w-4 h-4" />
                </span>
                <input
                  type="text"
                  placeholder={isAr ? 'البحث بالعميل، الهاتف، الموقع...' : 'Search client name, phone, site...'}
                  value={billingAgedSearch}
                  onChange={(e) => setBillingAgedSearch(e.target.value)}
                  className={`w-full ${isRtl ? 'pr-9 pl-4' : 'pl-9 pr-4'} py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-600/15 focus:border-rose-600`}
                />
              </div>

              {/* Risk Tier Toggle */}
              <div className="flex gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 flex-wrap">
                <button
                  type="button"
                  onClick={() => setBillingAgedFilter('all')}
                  className={`px-3 py-1.5 rounded-lg text-[9px] font-bold uppercase tracking-widest cursor-pointer ${
                    billingAgedFilter === 'all' ? 'bg-white text-slate-800 shadow-sm font-black' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {isAr ? 'الكل' : 'All Accounts'} ({agedReceivablesData.items.length})
                </button>
                <button
                  type="button"
                  onClick={() => setBillingAgedFilter('current')}
                  className={`px-3 py-1.5 rounded-lg text-[9px] font-bold uppercase tracking-widest cursor-pointer ${
                    billingAgedFilter === 'current' ? 'bg-emerald-600 text-white shadow-sm font-black' : 'text-slate-500 hover:text-emerald-700'
                  }`}
                >
                  &lt;30d
                </button>
                <button
                  type="button"
                  onClick={() => setBillingAgedFilter('31-60')}
                  className={`px-3 py-1.5 rounded-lg text-[9px] font-bold uppercase tracking-widest cursor-pointer ${
                    billingAgedFilter === '31-60' ? 'bg-amber-600 text-white shadow-sm font-black' : 'text-slate-500 hover:text-amber-700'
                  }`}
                >
                  31-60d
                </button>
                <button
                  type="button"
                  onClick={() => setBillingAgedFilter('61-90')}
                  className={`px-3 py-1.5 rounded-lg text-[9px] font-bold uppercase tracking-widest cursor-pointer ${
                    billingAgedFilter === '61-90' ? 'bg-orange-600 text-white shadow-sm font-black' : 'text-slate-500 hover:text-orange-700'
                  }`}
                >
                  61-90d
                </button>
                <button
                  type="button"
                  onClick={() => setBillingAgedFilter('90+')}
                  className={`px-3 py-1.5 rounded-lg text-[9px] font-bold uppercase tracking-widest cursor-pointer ${
                    billingAgedFilter === '90+' ? 'bg-rose-600 text-white shadow-sm font-black' : 'text-slate-500 hover:text-rose-700'
                  }`}
                >
                  90+d Critical
                </button>
              </div>
            </div>

            {/* Mobile Aged Receivables Cards (<768px) */}
            <div className="md:hidden border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden">
              {filteredBillingAgedItems.length === 0 ? (
                <div className="py-10 text-center text-slate-400">
                  <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto mb-2" />
                  <p className="text-[10px] font-bold uppercase tracking-widest">
                    {isAr ? 'لا توجد ديون متأخرة مطابقة للفلاتر المحددة' : 'No overdue receivables matching filters'}
                  </p>
                </div>
              ) : (
                filteredBillingAgedItems.map((item) => {
                  const whatsappUrl = generateWhatsAppDebtDemandNotice(item, 'both');
                  const riskBadges = {
                    current: 'bg-emerald-50 text-emerald-700 border-emerald-200',
                    '31-60': 'bg-amber-50 text-amber-700 border-amber-200',
                    '61-90': 'bg-orange-50 text-orange-700 border-orange-200',
                    '90+': 'bg-rose-50 text-rose-700 border-rose-300 font-black whitespace-nowrap'
                  };

                  return (
                    <div key={`mob-aged-${item.client.id}`} className="p-4 space-y-3 bg-white">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 text-sm truncate">
                            {isAr && item.client.nameAr ? item.client.nameAr : item.client.name}
                          </div>
                          {item.client.nameAr && !isAr && (
                            <div className="text-[10px] text-emerald-700 font-semibold">{item.client.nameAr}</div>
                          )}
                          <div className="text-[10px] text-slate-400 font-mono mt-0.5 truncate">
                            📞 {item.client.phone} • ID: {item.client.clientUniqueCode || item.client.id}
                          </div>
                        </div>
                        <span className={`inline-block px-2 py-0.5 font-extrabold uppercase tracking-wider text-[8px] rounded border whitespace-nowrap shrink-0 ${riskBadges[item.riskTier]}`}>
                          {item.riskTier === 'current' ? '<30 Days' : `${item.riskTier} Days`}
                        </span>
                      </div>

                      <div className="flex items-center justify-between bg-rose-50/60 border border-rose-100 rounded-xl px-3 py-2 tabular-nums">
                        <span className="text-[10px] font-black uppercase tracking-wider text-rose-700">{isAr ? 'إجمالي المتأخرات' : 'Total Due'}</span>
                        <span className="font-mono font-black text-rose-700 text-sm">د.إ {item.totalOutstanding.toLocaleString()}</span>
                      </div>

                      <div className="grid grid-cols-4 gap-1.5 text-center text-[10px] tabular-nums font-mono">
                        <div className="bg-slate-50 rounded-lg p-1.5 border border-slate-100">
                          <span className="text-[8px] text-slate-400 block font-sans">&lt;30d</span>
                          <span className="font-bold text-slate-700">{item.current > 0 ? item.current.toLocaleString() : '—'}</span>
                        </div>
                        <div className="bg-amber-50/50 rounded-lg p-1.5 border border-amber-100">
                          <span className="text-[8px] text-amber-600 block font-sans">31-60d</span>
                          <span className="font-bold text-amber-700">{item.days31to60 > 0 ? item.days31to60.toLocaleString() : '—'}</span>
                        </div>
                        <div className="bg-orange-50/50 rounded-lg p-1.5 border border-orange-100">
                          <span className="text-[8px] text-orange-600 block font-sans">61-90d</span>
                          <span className="font-bold text-orange-700">{item.days61to90 > 0 ? item.days61to90.toLocaleString() : '—'}</span>
                        </div>
                        <div className="bg-rose-50/60 rounded-lg p-1.5 border border-rose-100">
                          <span className="text-[8px] text-rose-600 block font-sans">90+d</span>
                          <span className="font-black text-rose-700">{item.days90Plus > 0 ? item.days90Plus.toLocaleString() : '—'}</span>
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-2">
                        <a
                          href={whatsappUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-black shadow-xs transition cursor-pointer whitespace-nowrap"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>{isAr ? 'إشعار واتساب' : 'WhatsApp Notice'}</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => {
                            const matchingRec = billingRecords.find(r => r.clientId === item.client.id && r.status !== 'paid');
                            if (matchingRec) {
                              handleOpenPayment(matchingRec);
                            } else {
                              triggerAlert(isAr ? 'يرجى اختيار الفاتورة المستحقة من الدفتر لتسجيل الدفع' : 'Please select invoice from ledger to record payment', 'info');
                            }
                          }}
                          className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[10px] font-bold uppercase transition cursor-pointer whitespace-nowrap"
                        >
                          {isAr ? 'تسجيل سداد' : 'Pay'}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-xl">
              <table className={`w-full ${isAr ? 'text-right' : 'text-left'} border-collapse tabular-nums`}>
                <thead>
                  <tr className="bg-slate-50/75 border-b border-slate-200 text-slate-400 text-[9px] font-bold uppercase tracking-wider">
                    <th className="px-5 py-3">{isAr ? 'العميل وبيانات الاتصال' : 'Client Profile'}</th>
                    <th className={`px-5 py-3 ${isAr ? 'text-left' : 'text-right'} font-black text-rose-700`}>
                      {isAr ? 'إجمالي الدين المتأخر' : 'Total Due (AED)'}
                    </th>
                    <th className={`px-5 py-3 ${isAr ? 'text-left' : 'text-right'}`}>&lt; 30 Days</th>
                    <th className={`px-5 py-3 ${isAr ? 'text-left' : 'text-right'}`}>31 - 60 Days</th>
                    <th className={`px-5 py-3 ${isAr ? 'text-left' : 'text-right'}`}>61 - 90 Days</th>
                    <th className={`px-5 py-3 ${isAr ? 'text-left' : 'text-right'} font-black text-rose-700`}>90+ Days</th>
                    <th className="px-5 py-3 text-center">{isAr ? 'تصنيف المخاطر' : 'Risk Tier'}</th>
                    <th className="px-5 py-3 text-center">{isAr ? 'إجراء التحصيل' : 'Collection Action'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {filteredBillingAgedItems.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-slate-400">
                        <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto mb-2" />
                        <p className="text-[10px] font-bold uppercase tracking-widest">
                          {isAr ? 'لا توجد ديون متأخرة مطابقة للفلاتر المحددة' : 'No overdue receivables matching filters'}
                        </p>
                      </td>
                    </tr>
                  ) : (
                    filteredBillingAgedItems.map((item) => {
                      const whatsappUrl = generateWhatsAppDebtDemandNotice(item, 'both');
                      const riskBadges = {
                        current: 'bg-emerald-50 text-emerald-700 border-emerald-200',
                        '31-60': 'bg-amber-50 text-amber-700 border-amber-200',
                        '61-90': 'bg-orange-50 text-orange-700 border-orange-200',
                        '90+': 'bg-rose-50 text-rose-700 border-rose-300 font-black whitespace-nowrap'
                      };

                      return (
                        <tr key={item.client.id} className="hover:bg-slate-50/50 transition">
                          <td className="px-5 py-4">
                            <div className="font-bold text-slate-900">
                              {isAr && item.client.nameAr ? item.client.nameAr : item.client.name}
                            </div>
                            {item.client.nameAr && !isAr && (
                              <div className="text-[10px] text-emerald-700 font-semibold">{item.client.nameAr}</div>
                            )}
                            <div className="flex items-center gap-2 mt-0.5 text-[10px] text-slate-400 font-mono">
                              <span>📞 {item.client.phone}</span>
                              {item.client.location && <span>• 📍 {item.client.location}</span>}
                              <span>• ID: {item.client.clientUniqueCode || item.client.id}</span>
                            </div>
                          </td>

                          <td className={`px-5 py-4 ${isAr ? 'text-left' : 'text-right'} font-mono font-black text-rose-700 text-sm whitespace-nowrap`}>
                            د.إ {item.totalOutstanding.toLocaleString()}
                          </td>

                          <td className={`px-5 py-4 ${isAr ? 'text-left' : 'text-right'} font-mono text-slate-700 whitespace-nowrap`}>
                            {item.current > 0 ? `د.إ ${item.current.toLocaleString()}` : '—'}
                          </td>

                          <td className={`px-5 py-4 ${isAr ? 'text-left' : 'text-right'} font-mono font-bold text-amber-700 whitespace-nowrap`}>
                            {item.days31to60 > 0 ? `د.إ ${item.days31to60.toLocaleString()}` : '—'}
                          </td>

                          <td className={`px-5 py-4 ${isAr ? 'text-left' : 'text-right'} font-mono font-bold text-orange-700 whitespace-nowrap`}>
                            {item.days61to90 > 0 ? `د.إ ${item.days61to90.toLocaleString()}` : '—'}
                          </td>

                          <td className={`px-5 py-4 ${isAr ? 'text-left' : 'text-right'} font-mono font-black text-rose-700 whitespace-nowrap`}>
                            {item.days90Plus > 0 ? `د.إ ${item.days90Plus.toLocaleString()}` : '—'}
                          </td>

                          <td className="px-5 py-4 text-center">
                            <span className={`inline-block px-2.5 py-0.5 font-extrabold uppercase tracking-wider text-[8px] rounded border whitespace-nowrap ${riskBadges[item.riskTier]}`}>
                              {item.riskTier === 'current' ? '<30 Days' : `${item.riskTier} Days`}
                            </span>
                          </td>

                          <td className="px-5 py-4 text-center">
                            <div className="flex items-center justify-center gap-2">
                              <a
                                href={whatsappUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-black shadow-xs transition cursor-pointer whitespace-nowrap"
                                title="Send official legal collection notice via WhatsApp with TRN and bank details"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                <span>{isAr ? 'إشعار واتساب' : 'WhatsApp Notice'}</span>
                              </a>

                              <button
                                type="button"
                                onClick={() => {
                                  const matchingRec = billingRecords.find(r => r.clientId === item.client.id && r.status !== 'paid');
                                  if (matchingRec) {
                                    handleOpenPayment(matchingRec);
                                  } else {
                                    triggerAlert(isAr ? 'يرجى اختيار الفاتورة المستحقة من الدفتر لتسجيل الدفع' : 'Please select invoice from ledger to record payment', 'info');
                                  }
                                }}
                                className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-[9px] font-bold uppercase transition cursor-pointer whitespace-nowrap"
                                title="Record payment for this client"
                              >
                                {isAr ? 'تسجيل سداد' : 'Pay'}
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
        </div>
      )}

      {/* VIEW MODE 0: ACTIVE INVOICES LEDGER (DEFAULT) */}
      {accountingViewMode === 'ledger' && selectedMonthFolder === null && (
        <div className="bg-white border border-slate-200 p-6 rounded-2xl shadow-sm space-y-4 animate-fade-in">
          
          {/* Automated Archiving Info Banner */}
          <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-4 rounded-2xl border border-indigo-900 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-amber-500/20 text-amber-400 rounded-xl border border-amber-500/30 shrink-0">
                <Sparkles className="w-5 h-5" />
              </div>
              <div className="space-y-0.5">
                <h4 className="text-xs font-black uppercase tracking-wider text-amber-300 flex items-center gap-2">
                  <span>{isAr ? 'نظام الأرشفة الشهرية التلقائي مفعل' : 'Automated Monthly Archiving Enabled'}</span>
                  <span className="px-2 py-0.5 rounded-full text-[8px] bg-emerald-500/20 text-emerald-300 font-mono font-bold uppercase">
                    {isAr ? 'نشط' : 'Active'}
                  </span>
                </h4>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  {isAr
                    ? 'عند انتهاء الشهر، تُأرشف جميع الفواتير المدفوعة لهذا الشهر تلقائياً في مجلد خاص. تظل الفواتير غير المدفوعة فقط متواجدة هنا في الدفتر النشط لتسهيل المتابعة والتحصيل.'
                    : 'When a month ends, all paid invoices for that month are automatically archived into monthly folders. Only unpaid bills remain in this active ledger for ongoing collection.'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleAutoArchiveFinishedMonths}
              className="px-3.5 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-[10px] uppercase tracking-wider rounded-xl transition flex items-center gap-1.5 shrink-0 shadow-sm cursor-pointer"
            >
              <FolderArchive className="w-3.5 h-3.5" />
              <span>{isAr ? 'أرشفة الأشهر المنتهية الآن' : 'Run Auto-Archive'}</span>
            </button>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            
            {/* Left search filters */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1">
              <div className="relative flex-1 max-w-sm">
                <span className={`absolute inset-y-0 ${isRtl ? 'right-0 pr-3' : 'left-0 pl-3'} flex items-center text-slate-400`}>
                  <Search className="w-4 h-4" />
                </span>
                <input
                  type="text"
                  placeholder={isAr ? 'البحث بحسب العميل أو الفترة...' : 'Search by client or period...'}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className={`w-full ${isRtl ? 'pr-9 pl-4' : 'pl-9 pr-4'} py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600`}
                />
              </div>

              <div className="flex gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 w-fit">
                <button
                  onClick={() => setStatusFilter('all')}
                  className={`px-3 py-1.5 rounded-lg text-[9px] font-bold uppercase tracking-widest cursor-pointer ${
                    statusFilter === 'all' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {isAr ? 'جميع الفواتير' : 'All Bills'}
                </button>
                <button
                  onClick={() => setStatusFilter('paid')}
                  className={`px-3 py-1.5 rounded-lg text-[9px] font-bold uppercase tracking-widest cursor-pointer ${
                    statusFilter === 'paid' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-500 hover:text-emerald-600'
                  }`}
                >
                  {isAr ? 'مدفوعة' : 'Paid'}
                </button>
                <button
                  onClick={() => setStatusFilter('unpaid')}
                  className={`px-3 py-1.5 rounded-lg text-[9px] font-bold uppercase tracking-widest cursor-pointer ${
                    statusFilter === 'unpaid' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-500 hover:text-indigo-600'
                  }`}
                >
                  {isAr ? 'غير مدفوعة' : 'Unpaid'}
                </button>
                <button
                  onClick={() => setStatusFilter('late')}
                  className={`px-3 py-1.5 rounded-lg text-[9px] font-bold uppercase tracking-widest cursor-pointer ${
                    statusFilter === 'late' ? 'bg-rose-600 text-white shadow-sm' : 'text-slate-500 hover:text-rose-600'
                  }`}
                >
                  {isAr ? 'متأخرة' : 'Late / Overdue'}
                </button>
              </div>

              {/* Due Date Sort Selector Control */}
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200">
                <span className="text-[9px] font-bold text-slate-500 uppercase px-1.5 flex items-center gap-1">
                  <Calendar className="w-3 h-3 text-indigo-500" />
                  {isAr ? 'ترتيب الفواتير:' : 'Sort Invoices:'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (sortField === 'dueDate') {
                      setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
                    } else {
                      setSortField('dueDate');
                      setSortOrder('asc');
                    }
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition ${
                    sortField === 'dueDate'
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 bg-white/70'
                  }`}
                  title={isAr ? 'ترتيب الفواتير حسب تاريخ الاستحقاق' : 'Sort invoices by due date'}
                >
                  <span>
                    {sortField === 'dueDate'
                      ? (sortOrder === 'asc' ? (isAr ? 'تاريخ الاستحقاق (الأقرب أولاً)' : 'Due Date (Earliest First)') : (isAr ? 'تاريخ الاستحقاق (الأحدث)' : 'Due Date (Latest First)'))
                      : (isAr ? 'تاريخ الاستحقاق' : 'Due Date')}
                  </span>
                  {sortField === 'dueDate' ? (
                    sortOrder === 'asc' ? <ArrowUp className="w-3 h-3 text-white" /> : <ArrowDown className="w-3 h-3 text-white" />
                  ) : (
                    <ArrowUpDown className="w-3 h-3 text-slate-400" />
                  )}
                </button>
              </div>
            </div>

            {/* Right structural tools */}
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                onClick={() => {
                  setLogBookInitialClientId(undefined);
                  setShowMunicipalLogBookModal(true);
                }}
                className="px-4 py-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 rounded-xl text-[10px] font-black uppercase tracking-widest transition flex items-center gap-1.5 cursor-pointer border border-emerald-300 shadow-xs"
                title={isAr ? 'طباعة سجل صيانة ومتابعة مصائد الدهون المعتمد لدى بلدية مدينة العين' : 'Print official Al Ain Municipality Grease Trap Log Book for client sites'}
              >
                <FileText className="w-3.5 h-3.5 text-emerald-600" />
                {isAr ? 'سجل بلدية العين (Log Book)' : 'Municipal Log Book'}
              </button>

              <button
                onClick={() => {
                  setCollectorExportSelectedIds([]);
                  setShowCollectorExportModal(true);
                }}
                className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[10px] font-black uppercase tracking-widest transition flex items-center gap-1.5 cursor-pointer shadow-sm"
                title={isAr ? 'تصدير وطباعة فواتير المستحقات والمتأخرات كإيصالات مسددة لفريق التحصيل' : 'Export and print unpaid/late invoices as marked PAID receipts for collecting team'}
              >
                <Truck className="w-3.5 h-3.5" />
                {isAr ? 'تصدير للتحصيل (PAID)' : 'Export for Collectors'}
              </button>

              <button
                onClick={() => {
                  setStatementInitialStatus(statusFilter);
                  setAccountingViewMode('client_statement_report');
                }}
                className="px-4 py-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl text-[10px] font-black uppercase tracking-widest transition flex items-center gap-1.5 cursor-pointer border border-indigo-200 shadow-xs"
                title={isAr ? 'عرض كشف حسابات مفصل وطباعته أو حفظه PDF' : 'View detailed client statement report, print or download PDF'}
              >
                <Printer className="w-3.5 h-3.5" />
                {isAr ? 'كشف الحساب والطباعة' : 'Statements & Print'}
              </button>

              <button
                onClick={handleScanOverdue}
                className="px-4 py-2.5 border border-slate-200 hover:bg-slate-50 text-slate-600 rounded-xl text-[10px] font-bold uppercase tracking-widest transition flex items-center gap-1.5 cursor-pointer"
                title={isAr ? 'فحص جميع الفواتير المستحقة وتحديد المتأخرة منها' : 'Check all outstanding invoices to mark old ones overdue'}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {isAr ? 'فحص المتأخرات' : 'Scan Overdue'}
              </button>

              <button
                onClick={handleBulkGenerate}
                className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-[10px] font-bold uppercase tracking-widest transition flex items-center gap-1.5 cursor-pointer border border-slate-200"
              >
                <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                {isAr ? 'إنشاء فواتير تلقائية' : 'Auto-generate Invoices'}
              </button>

              <button
                type="button"
                onClick={() => setShowUnregisteredInvoiceModal(true)}
                className="px-4 py-2.5 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white rounded-xl text-[10px] font-black uppercase tracking-widest transition flex items-center gap-1.5 cursor-pointer shadow-sm active:scale-95"
                title={isAr ? 'إنشاء فاتورة فورية لعميل جديد غير مسجل أو بدون عقد' : 'Generate on-demand invoice for a new/unregistered client'}
              >
                <UserPlus className="w-4 h-4 text-violet-200" />
                <span>{isAr ? 'فاتورة عميل غير مسجل (جديد) ✨' : 'Ad-hoc Invoice (Unregistered) ✨'}</span>
              </button>

              <button
                onClick={() => {
                  setShowCreateModal(true);
                  if (clients.length > 0) handleClientSelect(clients[0].id || '');
                }}
                className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-[10px] font-bold uppercase tracking-widest transition flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {isAr ? 'فاتورة عميل جديدة' : 'New client invoice'}
              </button>
            </div>

          </div>

          {/* Mobile Active Ledger Cards (<768px) */}
          <div className="md:hidden border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden">
            {filteredRecords.length === 0 ? (
              <div className="text-center py-12 text-slate-400">
                <FileText className="w-9 h-9 text-slate-300 mx-auto mb-2" />
                <p className="text-[10px] font-bold uppercase tracking-widest">
                  {isAr ? 'لم يتم العثور على معاملة محاسبية' : 'No accounting transactions found'}
                </p>
                <p className="text-[11px] mt-0.5 text-slate-400 px-4">
                  {isAr ? 'أضف فواتير عملاء مخصصة أو قم ببدء الإنشاء التلقائي للعقود النشطة.' : 'Add custom client invoices or trigger Auto-Generation for active contracts.'}
                </p>
              </div>
            ) : (
              filteredRecords.map((record) => {
                const todayStr = new Date().toISOString().split('T')[0];
                const isLate = record.status === 'unpaid' && record.dueDate < todayStr;
                const currentStatus = isLate ? 'late' : record.status;
                const matchedClient = clients.find(c => c.id === record.clientId);

                return (
                  <div key={`mob-led-${record.id}`} className="p-4 space-y-2.5 bg-white">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-slate-800 uppercase tracking-wide text-xs">
                            {isAr && matchedClient?.nameAr ? matchedClient.nameAr : record.clientName}
                          </span>
                          {record.isUnregisteredClient && (
                            <span className="inline-flex items-center gap-1 text-[8px] font-black uppercase text-violet-800 bg-violet-100 border border-violet-200 px-1.5 py-0.5 rounded whitespace-nowrap">
                              <span>✨</span>
                              <span>{isAr ? 'فوري' : 'Ad-hoc'}</span>
                            </span>
                          )}
                        </div>
                        {record.serviceName && (
                          <span className="text-[10px] font-bold text-violet-900 block mt-0.5 truncate">🔧 {record.serviceName}</span>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[9px] font-mono text-slate-500">
                          <span className="font-bold">#{formatInvoiceRef(record)}</span>
                          <span>•</span>
                          <span className="inline-flex items-center gap-1 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200 font-semibold text-slate-700">
                            <Folder className="w-2.5 h-2.5 text-amber-500" />
                            {record.billingPeriod || 'N/A'}
                          </span>
                        </div>
                      </div>
                      <span className={`inline-block px-2.5 py-0.5 font-extrabold uppercase tracking-wider text-[8px] rounded border whitespace-nowrap shrink-0 ${
                        currentStatus === 'paid' ? 'bg-green-50 text-green-700 border-green-200' :
                        currentStatus === 'late' ? 'bg-rose-50 text-rose-700 border-rose-300' :
                        'bg-indigo-50 text-indigo-700 border-indigo-200'
                      }`}>
                        {currentStatus === 'paid' ? (isAr ? 'مدفوعة' : 'Paid') : currentStatus === 'late' ? (isAr ? 'متأخرة' : 'Late') : (isAr ? 'غير مدفوعة' : "Didn't Pay")}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 bg-slate-50 rounded-xl p-2.5 text-[11px] tabular-nums">
                      <div>
                        <span className="text-[9px] uppercase font-bold text-slate-400 block">{isAr ? 'المبلغ المفوتر' : 'Invoiced'}</span>
                        <span className="font-mono font-bold text-slate-800 block">د.إ {Number(record.amountDue).toLocaleString()}</span>
                        <span className="text-[9px] text-slate-500 block">
                          {record.showCompanyTrn === false || record.isTaxIncluded === false
                            ? (isAr ? 'بدون ضريبة' : 'Non-VAT')
                            : `Base ${(Math.round((record.amountDue / 1.05) * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} + VAT`}
                        </span>
                      </div>
                      <div className={isAr ? 'text-left' : 'text-right'}>
                        <span className="text-[9px] uppercase font-bold text-slate-400 block">{isAr ? 'المدفوع / الاستحقاق' : 'Paid / Deadlines'}</span>
                        <span className="font-mono font-bold text-emerald-600 block">
                          {record.amountPaid > 0 ? `د.إ ${Number(record.amountPaid).toLocaleString()}` : '—'}
                        </span>
                        <span className={`font-mono text-[10px] block ${currentStatus === 'late' ? 'text-rose-600 font-bold' : 'text-slate-600'}`}>
                          Due: {record.dueDate}
                        </span>
                        {record.paidDate && <span className="font-mono text-[10px] text-emerald-600 block">Paid: {record.paidDate}</span>}
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-1.5 flex-wrap pt-0.5">
                      <button type="button" onClick={() => handleOpenEditModal(record)} className="p-1.5 text-slate-500 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition cursor-pointer" title="Edit Invoice Details">
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button type="button" onClick={() => handleOpenInvoice(record)} className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition cursor-pointer" title="Print / Export Statement Invoice">
                        <FileText className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => { setHistoryModalRecord(record); setShowInvoiceHistoryModal(true); }}
                        className="p-1.5 text-slate-500 hover:text-purple-600 hover:bg-purple-50 rounded-lg transition cursor-pointer"
                        title={isAr ? 'عرض سجل وتاريخ الفاتورة' : 'View Invoice Audit History'}
                      >
                        <History className="w-4 h-4 text-purple-600" />
                      </button>
                      {currentStatus !== 'paid' && onSendWhatsApp && (
                        <button
                          type="button"
                          onClick={() => {
                            const client = clients.find(c => c.id === record.clientId);
                            if (client) onSendWhatsApp(client, 'payment_reminder');
                          }}
                          className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg border border-emerald-100 transition cursor-pointer"
                          title="Send WhatsApp Payment Reminder Update"
                        >
                          <MessageSquare className="w-4 h-4 text-emerald-500" />
                        </button>
                      )}
                      {currentStatus !== 'paid' && (
                        <button
                          onClick={() => handleOpenPayment(record)}
                          className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                        >
                          <CreditCard className="w-3.5 h-3.5" />
                          Pay
                        </button>
                      )}
                      {deleteRecordId === record.id ? (
                        <div className="flex items-center gap-1.5">
                          <button onClick={() => record.id && handleDeleteRecord(record.id)} className="px-2 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[10px] font-bold uppercase cursor-pointer whitespace-nowrap">
                            Confirm
                          </button>
                          <button onClick={() => setDeleteRecordId(null)} className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-500 rounded-lg text-[10px] font-bold uppercase cursor-pointer whitespace-nowrap">
                            No
                          </button>
                        </div>
                      ) : (
                        <button onClick={() => record.id && setDeleteRecordId(record.id)} className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer" title="Remove Statement Invoice">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Ledger Table */}
          <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-xl">
            <table className={`w-full ${isAr ? 'text-right' : 'text-left'} border-collapse tabular-nums`}>
              <thead>
                <tr className="bg-slate-50/75 border-b border-slate-200 text-slate-400 text-[9px] font-bold uppercase tracking-wider">
                  <th 
                    onClick={() => handleToggleSort('clientName')}
                    className="px-5 py-3 cursor-pointer hover:bg-slate-100 transition select-none group"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>{isAr ? 'تفاصيل العميل' : 'Client details'}</span>
                      {sortField === 'clientName' ? (
                        sortOrder === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-indigo-600" /> : <ArrowDown className="w-3.5 h-3.5 text-indigo-600" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-slate-300 opacity-0 group-hover:opacity-100 transition" />
                      )}
                    </div>
                  </th>
                  <th className="px-5 py-3">{isAr ? 'شهر / فترة الفوترة' : 'Billing month/period'}</th>
                  <th 
                    onClick={() => handleToggleSort('amountDue')}
                    className={`px-5 py-3 cursor-pointer hover:bg-slate-100 transition select-none group ${isAr ? 'text-left' : 'text-right'}`}
                  >
                    <div className={`flex items-center gap-1.5 ${isAr ? 'justify-start' : 'justify-end'}`}>
                      <span>{isAr ? 'المبلغ المفوتر' : 'Invoiced sum'}</span>
                      {sortField === 'amountDue' ? (
                        sortOrder === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-indigo-600" /> : <ArrowDown className="w-3.5 h-3.5 text-indigo-600" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-slate-300 opacity-0 group-hover:opacity-100 transition" />
                      )}
                    </div>
                  </th>
                  <th className={`px-5 py-3 ${isAr ? 'text-left' : 'text-right'}`}>{isAr ? 'المبلغ المدفوع' : 'Paid sum'}</th>
                  <th 
                    onClick={() => handleToggleSort('dueDate')}
                    className="px-5 py-3 cursor-pointer hover:bg-slate-100 transition select-none group"
                  >
                    <div className="flex items-center gap-1.5">
                      <span>{isAr ? 'مواعيد الاستحقاق' : 'Billing deadlines'}</span>
                      {sortField === 'dueDate' ? (
                        sortOrder === 'asc' ? (
                          <ArrowUp className="w-3.5 h-3.5 text-indigo-600 font-bold" />
                        ) : (
                          <ArrowDown className="w-3.5 h-3.5 text-indigo-600 font-bold" />
                        )
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-slate-300 opacity-0 group-hover:opacity-100 transition" />
                      )}
                      <span className="text-[8px] px-1.5 py-0.5 bg-indigo-50 text-indigo-600 font-semibold rounded border border-indigo-200/50">
                        {sortField === 'dueDate' 
                          ? (sortOrder === 'asc' ? (isAr ? 'الأقرب استحقاقاً' : 'Earliest Due') : (isAr ? 'الأحدث تاريخاً' : 'Latest Due')) 
                          : (isAr ? 'تاريخ الاستحقاق' : 'Due Date')}
                      </span>
                    </div>
                  </th>
                  <th 
                    onClick={() => handleToggleSort('status')}
                    className="px-5 py-3 text-center cursor-pointer hover:bg-slate-100 transition select-none group"
                  >
                    <div className="flex items-center justify-center gap-1.5">
                      <span>{isAr ? 'حالة الدفع' : 'Payment status'}</span>
                      {sortField === 'status' ? (
                        sortOrder === 'asc' ? <ArrowUp className="w-3.5 h-3.5 text-indigo-600" /> : <ArrowDown className="w-3.5 h-3.5 text-indigo-600" />
                      ) : (
                        <ArrowUpDown className="w-3 h-3 text-slate-300 opacity-0 group-hover:opacity-100 transition" />
                      )}
                    </div>
                  </th>
                  <th className="px-5 py-3 text-center">{isAr ? 'إجراءات السجل' : 'Ledger actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {filteredRecords.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-center py-16 text-slate-400">
                      <FileText className="w-9 h-9 text-slate-300 mx-auto mb-2" />
                      <p className="text-[10px] font-bold uppercase tracking-widest">
                        {isAr ? 'لم يتم العثور على معاملة محاسبية' : 'No accounting transactions found'}
                      </p>
                      <p className="text-[11px] mt-0.5 text-slate-400">
                        {isAr ? 'أضف فواتير عملاء مخصصة أو قم ببدء الإنشاء التلقائي للعقود النشطة.' : 'Add custom client invoices or trigger Auto-Generation for active contracts.'}
                      </p>
                    </td>
                  </tr>
                ) : (
                  filteredRecords.map((record) => {
                    const todayStr = new Date().toISOString().split('T')[0];
                    const isLate = record.status === 'unpaid' && record.dueDate < todayStr;
                    const currentStatus = isLate ? 'late' : record.status;
                    const matchedClient = clients.find(c => c.id === record.clientId);

                    return (
                      <tr key={record.id} className="hover:bg-slate-50/50 transition">
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-slate-800 uppercase tracking-wide">
                              {isAr && matchedClient?.nameAr ? matchedClient.nameAr : record.clientName}
                            </span>
                            {record.isUnregisteredClient && (
                              <span className="inline-flex items-center gap-1 text-[8px] font-black uppercase text-violet-800 bg-violet-100 border border-violet-200 px-1.5 py-0.5 rounded">
                                <span>✨</span>
                                <span>{isAr ? 'عميل غير مسجل' : 'Ad-hoc'}</span>
                              </span>
                            )}
                            {matchedClient?.nameAr && !isAr && (
                              <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200/60 font-sans">
                                {matchedClient.nameAr}
                              </span>
                            )}
                          </div>
                          {record.serviceName && (
                            <span className="text-[9.5px] font-bold text-violet-900 block mt-0.5 truncate max-w-xs">
                              🔧 {record.serviceName}
                            </span>
                          )}
                          {matchedClient?.isFranchise ? (
                            <div className="flex flex-wrap items-center gap-1.5 mt-1">
                              <span className="inline-flex items-center gap-1 text-[9px] font-black text-cyan-800 bg-cyan-50 px-2 py-0.5 rounded-md border border-cyan-200 uppercase tracking-wider">
                                🏢 {isAr ? 'الفرع:' : 'Branch:'} {matchedClient.branchName || (isAr ? 'الفرع الرئيسي' : 'Main Branch')}
                              </span>
                              {matchedClient.franchiseName && (
                                <span className="text-[9px] font-semibold text-slate-500">
                                  ({matchedClient.franchiseName})
                                </span>
                              )}
                            </div>
                          ) : (
                            (record.clientLocation || matchedClient?.location) && (
                              <span className="text-[9px] text-slate-500 block truncate max-w-xs">📍 {record.clientLocation || matchedClient?.location}</span>
                            )
                          )}
                          {record.clientPhone && (
                            <span className="text-[9px] font-mono text-slate-500 block">📞 {record.clientPhone}</span>
                          )}
                          <span className="text-[9px] font-mono font-bold text-slate-500 block mt-0.5">
                            REF: #{formatInvoiceRef(record)}
                          </span>
                          {matchedClient && (
                            <span className="inline-flex items-center gap-1 text-[9px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200/70 px-1.5 py-0.5 rounded mt-0.5" title="فترة استحقاق السداد الشهري">
                              <span>🗓️ {formatPaymentPeriodDisplay(matchedClient, isAr ? 'ar' : 'en').label}</span>
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-4 text-slate-600 font-medium">
                          <span className="inline-flex items-center gap-1 text-slate-700 font-semibold bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200 whitespace-nowrap">
                            <Folder className="w-3 h-3 text-amber-500" />
                            {record.billingPeriod || 'N/A'}
                          </span>
                        </td>
                        <td className={`px-5 py-4 ${isAr ? 'text-left' : 'text-right'} font-mono`}>
                          <span className="font-bold text-slate-800 block text-xs">
                            د.إ {Number(record.amountDue).toLocaleString()}
                          </span>
                          <span className="text-[9px] text-slate-400 block font-sans font-medium mt-0.5">
                            {record.showCompanyTrn === false || record.isTaxIncluded === false
                              ? (isAr ? 'بدون ضريبة / غير خاضع' : 'Tax Excluded (Non-VAT)')
                              : `${isAr ? 'الأصل:' : 'Base:'} ${(Math.round((record.amountDue / 1.05) * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} + ${isAr ? 'ضريبة:' : 'VAT:'} ${(Math.round((record.amountDue - (record.amountDue / 1.05)) * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                          </span>
                        </td>
                        <td className={`px-5 py-4 ${isAr ? 'text-left' : 'text-right'} font-bold font-mono text-emerald-600`}>
                          {record.amountPaid > 0 ? `د.إ ${Number(record.amountPaid).toLocaleString()}` : '—'}
                        </td>
                        <td className="px-5 py-4 space-y-1 font-mono">
                          <div className="flex items-center gap-1.5 text-[10px]">
                            <span className="text-[9px] text-slate-400 uppercase font-sans font-bold">
                              {isAr ? 'تاريخ الاستحقاق:' : 'Due:'}
                            </span>
                            <span className={`font-semibold ${currentStatus === 'late' ? 'text-rose-600 font-bold' : 'text-slate-600'}`}>
                              {record.dueDate}
                            </span>
                          </div>
                          {record.paidDate && (
                            <div className="flex items-center gap-1.5 text-[10px]">
                              <span className="text-[9px] text-emerald-500 uppercase font-sans font-bold">
                                {isAr ? 'تاريخ الدفع:' : 'Paid:'}
                              </span>
                              <span className="text-emerald-600 font-semibold">{record.paidDate}</span>
                            </div>
                          )}
                        </td>
                        <td className="px-5 py-4 text-center">
                          <span className={`inline-block px-2.5 py-0.5 font-extrabold uppercase tracking-wider text-[8px] rounded border whitespace-nowrap ${
                            currentStatus === 'paid' ? 'bg-green-50 text-green-700 border-green-200' :
                            currentStatus === 'late' ? 'bg-rose-50 text-rose-700 border-rose-300' :
                            'bg-indigo-50 text-indigo-700 border-indigo-200'
                          }`}>
                            {currentStatus === 'paid' 
                              ? (isAr ? 'مدفوعة' : 'Paid') 
                              : currentStatus === 'late' 
                                ? (isAr ? 'متأخرة / مستحقة' : 'Late / Overdue') 
                                : (isAr ? 'غير مدفوعة' : "Didn't Pay")}
                          </span>
                        </td>
                        <td className="px-5 py-4">
                          <div className="flex items-center justify-center gap-2">
                            {/* Edit Invoice Button */}
                            <button
                              type="button"
                              onClick={() => handleOpenEditModal(record)}
                              className="p-1.5 text-slate-500 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition cursor-pointer"
                              title="Edit Invoice Details"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>

                            <button
                              type="button"
                              onClick={() => handleOpenInvoice(record)}
                              className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition cursor-pointer"
                              title="Print / Export Statement Invoice"
                            >
                              <FileText className="w-4 h-4" />
                            </button>

                            {/* View Invoice Audit History Button */}
                            <button
                              type="button"
                              onClick={() => {
                                setHistoryModalRecord(record);
                                setShowInvoiceHistoryModal(true);
                              }}
                              className="p-1.5 text-slate-500 hover:text-purple-600 hover:bg-purple-50 rounded-lg transition cursor-pointer"
                              title={isAr ? 'عرض سجل وتاريخ الفاتورة' : 'View Invoice Audit History'}
                            >
                              <History className="w-4 h-4 text-purple-600" />
                            </button>

                            {currentStatus !== 'paid' && onSendWhatsApp && (
                              <button
                                type="button"
                                onClick={() => {
                                  const client = clients.find(c => c.id === record.clientId);
                                  if (client) {
                                    onSendWhatsApp(client, 'payment_reminder');
                                  }
                                }}
                                className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg border border-emerald-100 hover:border-emerald-300 transition cursor-pointer flex items-center justify-center"
                                title="Send WhatsApp Payment Reminder Update"
                              >
                                <MessageSquare className="w-4 h-4 text-emerald-500" />
                              </button>
                            )}

                            {currentStatus !== 'paid' && (
                              <button
                                onClick={() => handleOpenPayment(record)}
                                className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[9px] font-bold uppercase tracking-wider flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                                title="Record full or partial Payment receipt"
                              >
                                <CreditCard className="w-3.5 h-3.5" />
                                Pay
                              </button>
                            )}
                            {deleteRecordId === record.id ? (
                              <div className="flex items-center gap-1.5 animate-fade-in">
                                <button
                                  onClick={() => record.id && handleDeleteRecord(record.id)}
                                  className="px-2 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[9px] font-bold uppercase tracking-wider cursor-pointer whitespace-nowrap"
                                >
                                  Confirm
                                </button>
                                <button
                                  onClick={() => setDeleteRecordId(null)}
                                  className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-500 rounded-lg text-[9px] font-bold uppercase tracking-wider cursor-pointer whitespace-nowrap"
                                >
                                  No
                                </button>
                              </div>
                            ) : (
                              <button
                                onClick={() => record.id && setDeleteRecordId(record.id)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                                title="Remove Statement Invoice"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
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

      {/* MODAL: CREATE CUSTOM INVOICE */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 animate-fade-in">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl overflow-hidden border border-slate-200 flex flex-col">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Receipt className="w-5 h-5 text-indigo-400" />
                <h4 className="text-xs font-bold uppercase tracking-wider">Generate Client Invoice</h4>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-slate-400 hover:text-white transition p-1 cursor-pointer rounded"
              >
                &times;
              </button>
            </div>

            {/* Quick Switch to Unregistered / Ad-hoc Generator */}
            <div className="bg-gradient-to-r from-violet-50 to-indigo-50 border-b border-violet-100 px-6 py-2.5 flex items-center justify-between text-xs">
              <span className="text-violet-900 font-semibold text-[11px]">
                {isAr ? 'عميل جديد غير مسجل أو بدون عقد؟' : 'Client not registered or has no contract?'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setShowCreateModal(false);
                  setShowUnregisteredInvoiceModal(true);
                }}
                className="text-violet-700 font-bold hover:text-violet-950 underline text-[11px] cursor-pointer flex items-center gap-1 transition"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{isAr ? 'فاتورة عميل غير مسجل ✨' : 'Ad-hoc Invoice ✨'}</span>
              </button>
            </div>

            <form onSubmit={handleCreateInvoice} className="p-6 space-y-4">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Select Client Profile</label>
                <SearchableClientSelect
                  clients={clients}
                  value={selectedClientId}
                  onChange={(cid) => handleClientSelect(cid)}
                  placeholder="Search or type client profile..."
                  customOptions={[{ id: '', name: '-- Choose billing target client --' }]}
                  displayPrice={true}
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Billing Period / Month</label>
                  <input
                    type="text"
                    placeholder="e.g. June 2026"
                    value={billingPeriod}
                    onChange={(e) => setBillingPeriod(e.target.value)}
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 text-xs text-slate-800"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Invoice Amount (AED)</label>
                  <input
                    type="number"
                    min="1"
                    placeholder="e.g. 1500"
                    value={amountDue || ''}
                    onChange={(e) => setAmountDue(Number(e.target.value))}
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 text-xs font-mono text-slate-800"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Payment Due Date</label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 text-xs text-slate-800"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Payment Term (Pre/Post)</label>
                  <select
                    value={paymentType}
                    onChange={(e) => setPaymentType(e.target.value as 'prepaid' | 'postpaid')}
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 text-xs text-slate-800 font-semibold"
                    required
                  >
                    <option value="postpaid">Postpaid Invoice</option>
                    <option value="prepaid">Prepaid Invoice</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between p-3.5 bg-slate-50 border border-slate-200 rounded-xl">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-700 block">
                    {isAr ? 'ضريبة القيمة المضافة (5% VAT)' : '5% VAT Tax Status'}
                  </span>
                  <span className="text-[9px] text-slate-500 font-medium">
                    {invoicePaysVat 
                      ? (isAr ? 'يتم إظهار الرقم الضريبي واحتساب الضريبة' : 'Customer pays VAT • TRN visible on bill')
                      : (isAr ? 'فاتورة تجارية بدون ضريبة • الرقم الضريبي مخفي' : 'Non-VAT invoice • TRN hidden on bill')}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setInvoicePaysVat(!invoicePaysVat)}
                  className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition border cursor-pointer ${
                    invoicePaysVat 
                      ? 'bg-emerald-600 text-white border-emerald-700 shadow-xs' 
                      : 'bg-slate-200 text-slate-700 border-slate-300'
                  }`}
                >
                  {invoicePaysVat ? (isAr ? 'خاضع للضريبة ✓' : 'PAYS VAT ✓') : (isAr ? 'بدون ضريبة ✕' : 'NO VAT ✕')}
                </button>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Remarks / Ledger Notes</label>
                <textarea
                  value={invoiceNotes}
                  onChange={(e) => setInvoiceNotes(e.target.value)}
                  placeholder="Cycle billing remarks, early discount metrics, etc."
                  className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 text-xs text-slate-800 h-16 resize-none"
                />
              </div>

              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="flex-1 py-3 border border-slate-200 hover:bg-slate-50 text-slate-500 rounded-xl text-[10px] font-bold uppercase tracking-widest transition cursor-pointer"
                >
                  Discard
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingInvoice}
                  className="flex-1 py-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-[10px] font-bold uppercase tracking-widest transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isSubmittingInvoice ? 'Generating...' : 'Issue Invoice'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: RECORD PAYMENT */}
      {showPaymentModal && activeRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 animate-fade-in">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl overflow-hidden border border-slate-200 flex flex-col">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-emerald-400" />
                <h4 className="text-xs font-bold uppercase tracking-wider">Record Client Payment</h4>
              </div>
              <button
                type="button"
                onClick={() => setShowPaymentModal(false)}
                className="text-slate-400 hover:text-white transition p-1 cursor-pointer rounded"
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleRecordPaymentSubmit} className="p-6 space-y-4">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                <span className="block text-[9px] font-bold text-slate-400 uppercase tracking-widest">Selected Client</span>
                <span className="text-sm font-bold text-slate-800 block uppercase tracking-wide mt-0.5">{activeRecord.clientName}</span>
                <span className="text-[10px] text-slate-500 font-medium block mt-1">
                  Billing cycle: {activeRecord.billingPeriod} • Total Due: <span className="font-bold text-slate-700 font-mono">د.إ {activeRecord.amountDue}</span>
                </span>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Actual Payment Amount (AED)</label>
                <input
                  type="number"
                  min="1"
                  max={activeRecord.amountDue * 1.5}
                  value={amountPaid || ''}
                  onChange={(e) => setAmountPaid(Number(e.target.value))}
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 text-xs font-mono font-bold text-slate-800"
                  required
                />
                <span className="text-[9px] text-slate-400 block mt-1 leading-normal">Allows overpayments or partial contributions. Full settlement automatically clears due ledger status.</span>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Payment Date Received</label>
                <input
                  type="date"
                  value={paidDate}
                  onChange={(e) => setPaidDate(e.target.value)}
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 text-xs text-slate-800"
                  required
                />
              </div>

              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowPaymentModal(false)}
                  className="flex-1 py-3 border border-slate-200 hover:bg-slate-50 text-slate-500 rounded-xl text-[10px] font-bold uppercase tracking-widest transition cursor-pointer"
                >
                  Discard
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingPayment}
                  className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[10px] font-bold uppercase tracking-widest transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isSubmittingPayment ? 'Recording...' : 'Register Paid Sum'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT INVOICE */}
      {showEditModal && editingRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 animate-fade-in">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl overflow-hidden border border-slate-200 flex flex-col">
            <div className="px-6 py-4 bg-amber-500 text-slate-950 flex items-center justify-between shrink-0 font-bold">
              <div className="flex items-center gap-2">
                <Edit3 className="w-5 h-5" />
                <h4 className="text-xs font-black uppercase tracking-wider">
                  {isAr ? 'تعديل بيانات الفاتورة المحددة' : 'Edit Invoice Record'}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowEditModal(false);
                  setEditingRecord(null);
                }}
                className="text-slate-950/70 hover:text-slate-950 transition p-1 cursor-pointer rounded"
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleSaveEditInvoice} className="p-6 space-y-4">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
                <span className="block text-[9px] font-bold text-slate-400 uppercase tracking-widest">Client Profile</span>
                <span className="text-xs font-bold text-slate-900 block uppercase tracking-wide">{editingRecord.clientName}</span>
                <span className="text-[10px] text-slate-400 font-mono">Invoice ID: {editingRecord.id}</span>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Amount Due (AED)</label>
                  <input
                    type="number"
                    min="1"
                    value={editAmountDue}
                    onChange={(e) => setEditAmountDue(Number(e.target.value))}
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 text-xs font-mono font-bold text-slate-800"
                    required
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Amount Paid (AED)</label>
                  <input
                    type="number"
                    min="0"
                    value={editAmountPaid}
                    onChange={(e) => setEditAmountPaid(Number(e.target.value))}
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 text-xs font-mono font-bold text-emerald-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Month / Folder</label>
                  <input
                    type="text"
                    value={editBillingPeriod}
                    onChange={(e) => setEditBillingPeriod(e.target.value)}
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 text-xs font-bold text-slate-800"
                    placeholder="e.g. June 2026"
                    required
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Due Date</label>
                  <input
                    type="date"
                    value={editDueDate}
                    onChange={(e) => setEditDueDate(e.target.value)}
                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 text-xs text-slate-800"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Payment Status</label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as 'paid' | 'unpaid' | 'late')}
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 text-xs font-bold text-slate-800"
                >
                  <option value="unpaid">Unpaid</option>
                  <option value="paid">Paid</option>
                  <option value="late">Late / Overdue</option>
                </select>
              </div>

              <div className="flex items-center justify-between p-3.5 bg-slate-50 border border-slate-200 rounded-xl">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-700 block">
                    {isAr ? 'ضريبة القيمة المضافة (5% VAT)' : '5% VAT Tax Status'}
                  </span>
                  <span className="text-[9px] text-slate-500 font-medium">
                    {editPaysVat 
                      ? (isAr ? 'يتم إظهار الرقم الضريبي واحتساب الضريبة' : 'Customer pays VAT • TRN visible on bill')
                      : (isAr ? 'فاتورة تجارية بدون ضريبة • الرقم الضريبي مخفي' : 'Non-VAT invoice • TRN hidden on bill')}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setEditPaysVat(!editPaysVat)}
                  className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition border cursor-pointer ${
                    editPaysVat 
                      ? 'bg-emerald-600 text-white border-emerald-700 shadow-xs' 
                      : 'bg-slate-200 text-slate-700 border-slate-300'
                  }`}
                >
                  {editPaysVat ? (isAr ? 'خاضع للضريبة ✓' : 'PAYS VAT ✓') : (isAr ? 'بدون ضريبة ✕' : 'NO VAT ✕')}
                </button>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Invoice Notes / Remarks</label>
                <textarea
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 text-xs text-slate-800 h-16 resize-none"
                  placeholder="Special instructions or cycle remarks..."
                />
              </div>

              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowEditModal(false);
                    setEditingRecord(null);
                  }}
                  className="flex-1 py-3 border border-slate-200 hover:bg-slate-50 text-slate-500 rounded-xl text-[10px] font-bold uppercase tracking-widest transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingInvoice}
                  className="flex-1 py-3 bg-amber-500 hover:bg-amber-600 text-slate-950 font-black rounded-xl text-[10px] uppercase tracking-widest transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isSubmittingInvoice ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: MOVE INVOICES TO FOLDER */}
      {showMoveModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 animate-fade-in">
          <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl overflow-hidden border border-slate-200 flex flex-col">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FolderArchive className="w-4 h-4 text-amber-400" />
                <span className="text-xs font-bold uppercase tracking-wider">Move Invoices to Month Folder</span>
              </div>
              <button onClick={() => setShowMoveModal(false)} className="text-slate-400 hover:text-white cursor-pointer">&times;</button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-xs text-slate-600">
                Moving <strong>{recordsToMove.length}</strong> selected invoice(s) to a target month folder.
              </p>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Target Folder / Period Name</label>
                <input
                  type="text"
                  placeholder="e.g. August 2026"
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                  id="target-folder-input"
                />
              </div>
              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowMoveModal(false)}
                  className="flex-1 py-2.5 border border-slate-200 rounded-xl text-[10px] font-bold uppercase text-slate-500"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const input = document.getElementById('target-folder-input') as HTMLInputElement;
                    if (input && input.value.trim()) {
                      handleMoveRecordsToFolder(input.value.trim());
                    }
                  }}
                  className="flex-1 py-2.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold rounded-xl text-[10px] uppercase"
                >
                  Move Selected
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: MONTHLY FINANCIAL SUMMARY REPORT */}
      {showMonthlyReportModal && monthlyReportFolder && monthlyFoldersMap[monthlyReportFolder] && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/80 backdrop-blur-md p-4 overflow-y-auto animate-fade-in">
          <div className="bg-white rounded-2xl w-full max-w-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col my-8">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-amber-400" />
                <h4 className="text-xs font-extrabold uppercase tracking-widest">
                  {monthlyReportFolder} — Official Monthly Financial Summary Report
                </h4>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowMonthlyReportModal(false);
                  setMonthlyReportFolder(null);
                }}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                &times;
              </button>
            </div>

            <div className="p-8 space-y-6 overflow-y-auto max-h-[80vh]" id="monthly-summary-report-print">
              {/* Header */}
              <div className="flex flex-col sm:flex-row justify-between items-start gap-4 border-b border-slate-200 pb-6">
                <div>
                  <h2 className="text-lg font-black text-slate-900 uppercase tracking-tight">
                    WINGI For Grease Traps Cleaning & Wastes Removal L.L.C -S.P.C
                  </h2>
                  <p className="text-xs font-bold text-indigo-600 uppercase tracking-wider mt-0.5">
                    {isAr ? 'كشف الحساب المالي والأرشيف الشهري المعتمد' : 'MONTHLY FINANCIAL STATEMENT & ARCHIVE SUMMARY'}
                  </p>
                  <p className="text-[10px] text-slate-400 mt-1">Al Ain Wastewater & Environmental SLA Operations</p>
                </div>
                <div className="text-right sm:text-right">
                  <span className="inline-block px-3 py-1 bg-amber-100 text-amber-900 font-extrabold rounded-full text-xs uppercase tracking-wider border border-amber-200">
                    Folder: {monthlyReportFolder}
                  </span>
                  <p className="text-[10px] text-slate-400 font-mono mt-1">Report Date: {new Date().toLocaleDateString()}</p>
                </div>
              </div>

              {/* Financial Summary Metrics Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 bg-slate-50 p-5 rounded-2xl border border-slate-200 text-center">
                <div>
                  <span className="block text-[9px] font-bold text-slate-400 uppercase tracking-widest">Total Invoiced</span>
                  <span className="text-lg font-black font-mono text-slate-900">
                    د.إ {monthlyFoldersMap[monthlyReportFolder].totalBilled.toLocaleString()}
                  </span>
                </div>
                <div>
                  <span className="block text-[9px] font-bold text-emerald-600 uppercase tracking-widest">Revenue Collected</span>
                  <span className="text-lg font-black font-mono text-emerald-600">
                    د.إ {monthlyFoldersMap[monthlyReportFolder].totalCollected.toLocaleString()}
                  </span>
                </div>
                <div>
                  <span className="block text-[9px] font-bold text-rose-500 uppercase tracking-widest">Outstanding Unpaid</span>
                  <span className="text-lg font-black font-mono text-rose-600">
                    د.إ {monthlyFoldersMap[monthlyReportFolder].totalOutstanding.toLocaleString()}
                  </span>
                </div>
                <div>
                  <span className="block text-[9px] font-bold text-indigo-600 uppercase tracking-widest">Recovery Efficiency</span>
                  <span className="text-lg font-black font-mono text-indigo-600">
                    {monthlyFoldersMap[monthlyReportFolder].collectionRate}%
                  </span>
                </div>
              </div>

              {/* Invoices List Breakdown */}
              <div className="space-y-3">
                <h3 className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">
                  Complete Invoices Ledger Breakdown ({monthlyFoldersMap[monthlyReportFolder].records.length} items)
                </h3>

                {/* Mobile Stacked Breakdown Rows (<768px) */}
                <div className="md:hidden border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden tabular-nums">
                  {monthlyFoldersMap[monthlyReportFolder].records.map((rec, idx) => (
                    <div key={`mob-rep-${rec.id || idx}`} className="p-3 space-y-1.5 bg-white">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-800 text-xs truncate">
                          <span className="font-mono text-slate-400 mr-1.5">#{idx + 1}</span>
                          {rec.clientName}
                        </span>
                        <span className={`px-2 py-0.5 rounded text-[8px] font-extrabold uppercase whitespace-nowrap shrink-0 ${
                          rec.status === 'paid' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                        }`}>
                          {rec.status}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-mono">
                        <span className="text-slate-500">Due: {rec.dueDate}</span>
                        <div className="flex items-center gap-3">
                          <span className="font-bold text-slate-800">د.إ {rec.amountDue.toLocaleString()}</span>
                          <span className="font-bold text-emerald-600">Paid: د.إ {rec.amountPaid.toLocaleString()}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Report Table */}
                <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs tabular-nums">
                    <thead>
                      <tr className="bg-slate-100 border-b border-slate-200 text-[9px] font-bold text-slate-500 uppercase tracking-wider">
                        <th className="px-4 py-2.5">#</th>
                        <th className="px-4 py-2.5">Client Name</th>
                        <th className="px-4 py-2.5 text-right">Invoiced (AED)</th>
                        <th className="px-4 py-2.5 text-right">Paid (AED)</th>
                        <th className="px-4 py-2.5">Due Date</th>
                        <th className="px-4 py-2.5 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {monthlyFoldersMap[monthlyReportFolder].records.map((rec, idx) => (
                        <tr key={rec.id || idx} className="hover:bg-slate-50">
                          <td className="px-4 py-3 font-mono text-slate-400 text-[10px]">{idx + 1}</td>
                          <td className="px-4 py-3 font-bold text-slate-800">{rec.clientName}</td>
                          <td className="px-4 py-3 text-right font-mono font-bold text-slate-800">د.إ {rec.amountDue.toLocaleString()}</td>
                          <td className="px-4 py-3 text-right font-mono font-bold text-emerald-600">د.إ {rec.amountPaid.toLocaleString()}</td>
                          <td className="px-4 py-3 font-mono text-[10px] text-slate-500">{rec.dueDate}</td>
                          <td className="px-4 py-3 text-center">
                            <span className={`px-2 py-0.5 rounded text-[8px] font-extrabold uppercase whitespace-nowrap ${
                              rec.status === 'paid' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                            }`}>
                              {rec.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Signatures */}
              <div className="grid grid-cols-2 gap-6 pt-6 border-t border-slate-200 text-center">
                <div>
                  <div className="h-12 border-b border-slate-300 w-3/4 mx-auto mb-1"></div>
                  <span className="text-[9px] font-bold text-slate-400 uppercase">Head of Accounting</span>
                </div>
                <div>
                  <div className="h-12 border-b border-slate-300 w-3/4 mx-auto mb-1"></div>
                  <span className="text-[9px] font-bold text-slate-400 uppercase">Operations Director Stamp</span>
                </div>
              </div>
            </div>

            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex justify-end gap-3 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setShowMonthlyReportModal(false);
                  setMonthlyReportFolder(null);
                }}
                className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold uppercase tracking-wider flex items-center gap-1.5"
              >
                <Printer className="w-4 h-4" />
                <span>Print Report</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CUSTOM CONFIRM ACTION */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 animate-fade-in">
          <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl overflow-hidden border border-slate-200 flex flex-col">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider">{showConfirmModal.title}</span>
              <button
                onClick={() => setShowConfirmModal(null)}
                className="text-slate-400 hover:text-white transition cursor-pointer font-bold text-lg"
              >
                &times;
              </button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed text-left">{showConfirmModal.message}</p>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowConfirmModal(null)}
                  className="flex-1 py-2.5 rounded-xl text-[10px] font-bold uppercase tracking-widest text-slate-500 border border-slate-200 hover:bg-slate-50 cursor-pointer transition text-center"
                >
                  No, Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    showConfirmModal.onConfirm();
                    setShowConfirmModal(null);
                  }}
                  className="flex-1 py-2.5 rounded-xl text-[10px] font-bold uppercase tracking-widest text-white bg-slate-900 hover:bg-slate-800 cursor-pointer transition text-center"
                >
                  Yes, Proceed
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Invoice Document Certificate Preview Modal */}
      {showInvoicePrintModal && activePrintRecord && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/80 backdrop-blur-md p-4 overflow-y-auto animate-fade-in print:p-0 print:bg-white print:backdrop-blur-none">
          {/* Custom Print Style Element */}
          <style>{`
            @media print {
              body * {
                visibility: hidden;
              }
              #invoice-print-area, #invoice-print-area * {
                visibility: visible;
              }
              #invoice-print-area {
                position: absolute;
                left: 0;
                top: 0;
                width: 100%;
                max-width: 100% !important;
                margin: 0 !important;
                padding: 1.5rem !important;
                border: none !important;
                box-shadow: none !important;
                background: white !important;
              }
              .no-print {
                display: none !important;
              }
            }
          `}</style>

          <div className="flex flex-col max-h-[95vh] w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden print:shadow-none print:border-none print:max-h-none">
            {/* Modal top bar */}
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between no-print shrink-0">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-indigo-400" />
                <span className="text-xs font-bold uppercase tracking-widest">Official Invoice & Ledger Statement</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (!activePrintRecord) return;
                    const refCode = activePrintRecord.id ? activePrintRecord.id.substring(0, 8).toUpperCase() : 'TEMP';
                    setShareModalConfig({
                      isOpen: true,
                      title: `${invoiceLang === 'ar' ? 'فاتورة حساب' : 'Official Invoice'} #${refCode}`,
                      documentType: 'invoice',
                      clientName: activePrintRecord.clientName,
                      refCode: refCode,
                      shareUrl: `${window.location.origin}/invoice/${activePrintRecord.id || ''}`
                    });
                  }}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg cursor-pointer transition flex items-center gap-1.5 text-xs font-bold shadow-sm"
                  title="Share Invoice Document"
                >
                  <Share2 className="w-4 h-4" />
                  <span>{invoiceLang === 'ar' ? 'مشاركة المستند' : 'Share'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!activePrintRecord) return;
                    setHistoryModalRecord(activePrintRecord);
                    setShowInvoiceHistoryModal(true);
                  }}
                  className="px-3 py-1.5 bg-purple-700 hover:bg-purple-600 text-white rounded-lg cursor-pointer transition flex items-center gap-1.5 text-xs font-bold shadow-sm"
                  title="View Invoice Audit History"
                >
                  <History className="w-4 h-4" />
                  <span>{invoiceLang === 'ar' ? 'سجل الفاتورة' : 'History'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowInvoicePrintModal(false);
                    setActivePrintRecord(null);
                  }}
                  className="px-3 py-1.5 bg-rose-900/60 hover:bg-rose-800 border border-rose-700/60 text-rose-200 hover:text-white rounded-lg cursor-pointer transition flex items-center gap-1.5 text-xs font-bold"
                  title="Close Invoice Document"
                >
                  <X className="w-4 h-4" />
                  <span>{invoiceLang === 'ar' ? 'إغلاق المستند' : 'Close Document'}</span>
                </button>
              </div>
            </div>

            {/* View Mode Toggle (no-print) */}
            <div className="bg-slate-100 border-b border-slate-200 px-6 py-3 flex flex-col md:flex-row md:items-center justify-between gap-4 no-print shrink-0">
              <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">Invoice Layout:</span>
                </div>
                <div className="flex bg-slate-200/80 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setInvoiceViewMode('client')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-all uppercase tracking-wider cursor-pointer ${
                      invoiceViewMode === 'client'
                        ? 'bg-white text-indigo-600 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-300/50'
                    }`}
                  >
                    Client-Friendly
                  </button>
                  <button
                    type="button"
                    onClick={() => setInvoiceViewMode('accountant')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-all uppercase tracking-wider cursor-pointer ${
                      invoiceViewMode === 'accountant'
                        ? 'bg-white text-indigo-600 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-300/50'
                    }`}
                  >
                    Accountant-Friendly
                  </button>
                  <button
                    type="button"
                    onClick={() => setInvoiceViewMode('collection_receipt')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-all uppercase tracking-wider cursor-pointer flex items-center gap-1 ${
                      invoiceViewMode === 'collection_receipt'
                        ? 'bg-emerald-600 text-white shadow-sm font-black'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-300/50'
                    }`}
                    title="Pre-marked PAID receipt for field collection handover. System record remains unpaid until confirmed."
                  >
                    <Truck className="w-3 h-3" />
                    <span>Field Receipt (PAID)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setInvoiceViewMode('template')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-all uppercase tracking-wider cursor-pointer ${
                      invoiceViewMode === 'template'
                        ? 'bg-white text-indigo-600 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-300/50'
                    }`}
                  >
                    Custom Template
                  </button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">Language:</span>
                </div>
                <div className="flex bg-slate-200/80 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setInvoiceLang('en')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-all uppercase tracking-wider cursor-pointer ${
                      invoiceLang === 'en'
                        ? 'bg-white text-indigo-600 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-300/50'
                    }`}
                  >
                    English
                  </button>
                  <button
                    type="button"
                    onClick={() => setInvoiceLang('ar')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-all uppercase tracking-wider cursor-pointer ${
                      invoiceLang === 'ar'
                        ? 'bg-white text-indigo-600 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-300/50'
                    }`}
                  >
                    العربية (Arabic)
                  </button>
                </div>
              </div>
            </div>

            {/* Signature Mode Control Bar (no-print) */}
            <div className="bg-slate-50 border-b border-slate-200 px-6 py-2.5 flex flex-col md:flex-row md:items-center justify-between gap-3 no-print shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                  <PenTool className="w-3.5 h-3.5 text-indigo-600" />
                  <span className="uppercase text-[10px] tracking-wider text-slate-500 font-black">
                    {invoiceLang === 'ar' ? 'نمط التوقيع على الفاتورة:' : 'Invoice Signature Mode:'}
                  </span>
                </div>
                <div className="flex bg-slate-200/70 p-0.5 rounded-lg text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setSignatureMode('physical')}
                    className={`px-3 py-1 rounded-md text-[11px] font-bold transition uppercase tracking-wider cursor-pointer flex items-center gap-1 ${
                      signatureMode === 'physical'
                        ? 'bg-white text-indigo-700 shadow-xs font-black'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                    title={invoiceLang === 'ar' ? 'ترك خانة التوقيع فارغة للتوقيع اليدوي والختم الفعلي بالقلم' : 'Keep signature space empty with lines for physical pen signature and official stamp'}
                  >
                    <span>📄 {invoiceLang === 'ar' ? 'توقيع يدوي (فارغ للختم)' : 'Physical (Blank for Stamp)'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSignatureMode('digital')}
                    className={`px-3 py-1 rounded-md text-[11px] font-bold transition uppercase tracking-wider cursor-pointer flex items-center gap-1 ${
                      signatureMode === 'digital'
                        ? 'bg-indigo-600 text-white shadow-xs font-black'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                    title={invoiceLang === 'ar' ? 'رسم وتضمين التوقيع الإلكتروني على الفاتورة مباشرة' : 'Draw and embed digital e-signature on the invoice'}
                  >
                    <span>✍️ {invoiceLang === 'ar' ? 'توقيع إلكتروني رقمي' : 'Digital E-Signature'}</span>
                  </button>
                </div>
              </div>

              {/* Action Buttons when Digital Mode is Selected */}
              {signatureMode === 'digital' ? (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSignDialogParty('issuer');
                      setTempSignature(invoiceIssuerSig);
                      setTempSignerName(invoiceIssuerSigner);
                      setShowSignDialog(true);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition flex items-center gap-1 cursor-pointer border ${
                      invoiceIssuerSig 
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100' 
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <PenTool className="w-3 h-3 text-indigo-600" />
                    <span>{invoiceIssuerSig ? (invoiceLang === 'ar' ? 'تعديل توقيع الإدارة ✓' : 'Edit Issuer Sig ✓') : (invoiceLang === 'ar' ? '+ توقيع الإدارة/المندوب' : '+ Sign as Issuer/Collector')}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSignDialogParty('client');
                      setTempSignature(invoiceClientSig);
                      setTempSignerName(invoiceClientSigner);
                      setShowSignDialog(true);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition flex items-center gap-1 cursor-pointer border ${
                      invoiceClientSig 
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100' 
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <PenTool className="w-3 h-3 text-emerald-600" />
                    <span>{invoiceClientSig ? (invoiceLang === 'ar' ? 'تعديل توقيع العميل ✓' : 'Edit Client Sig ✓') : (invoiceLang === 'ar' ? '+ توقيع العميل' : '+ Sign as Client')}</span>
                  </button>

                  {activePrintRecord?.id && (invoiceIssuerSig || invoiceClientSig) && (
                    <button
                      type="button"
                      onClick={handleSaveSignatureToRecord}
                      disabled={isSavingSignature}
                      className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[10px] font-black uppercase tracking-wider transition flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      title="Save these digital signatures permanently to the billing record"
                    >
                      <Save className="w-3 h-3" />
                      <span>{isSavingSignature ? 'Saving...' : (invoiceLang === 'ar' ? 'حفظ بالسجل' : 'Save to Record')}</span>
                    </button>
                  )}

                  {(invoiceIssuerSig || invoiceClientSig) && (
                    <button
                      type="button"
                      onClick={() => {
                        setInvoiceIssuerSig(undefined);
                        setInvoiceClientSig(undefined);
                        setSignatureMode('physical');
                      }}
                      className="p-1 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition cursor-pointer"
                      title={invoiceLang === 'ar' ? 'مسح التوقيعات والرجوع للنمط اليدوي الفارغ' : 'Clear signatures and revert to blank physical line'}
                    >
                      <Eraser className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ) : (
                <div className="text-[10px] text-slate-500 font-medium italic flex items-center gap-1">
                  <span>ℹ️ {invoiceLang === 'ar' ? 'خانة التوقيع والختم ستبقى فارغة ومجهزة للتوقيع اليدوي بالقلم والختم الحي' : 'Signature area will remain clean and empty for physical signing & rubber stamping'}</span>
                </div>
              )}
            </div>

            {/* Custom Template Position Adjuster Panel (no-print) */}
            {invoiceViewMode === 'template' && customTemplateUrl && (
              <div className="no-print bg-slate-50 border-b border-slate-200 px-6 py-4 space-y-3.5 shrink-0 text-left">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h4 className="text-[10px] font-black uppercase tracking-widest text-slate-700 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                      Visual Layout Position Adjuster
                    </h4>
                    <p className="text-[9px] text-slate-500 mt-0.5">
                      Use the sliders below to shift the invoice text blocks and align them perfectly with the blanks on your uploaded template image.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      localStorage.removeItem('wingi_invoice_template_url');
                      setCustomTemplateUrl(null);
                      triggerAlert(
                        invoiceLang === 'ar' 
                          ? 'تم مسح القالب المخصص بنجاح!' 
                          : 'Custom template removed. You can now upload a different layout.', 
                        'info'
                      );
                    }}
                    className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 rounded-lg text-[9px] font-bold uppercase tracking-wider transition cursor-pointer self-start sm:self-auto"
                  >
                    {invoiceLang === 'ar' ? 'إزالة القالب الحالي' : 'Clear Template'}
                  </button>
                </div>
                
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3 pt-1">
                  {/* Logo slider group */}
                  <div className="space-y-1.5 bg-white p-2.5 rounded-xl border border-slate-200 shadow-xs">
                    <span className="block text-[8.5px] font-black text-slate-500 uppercase tracking-wider">1. Logo / Header</span>
                    <div className="space-y-1">
                      <label className="flex justify-between text-[8px] text-slate-400"><span>Horizontal (X): {templateLogoX}%</span></label>
                      <input type="range" min="0" max="100" value={templateLogoX} onChange={(e) => { setTemplateLogoX(Number(e.target.value)); saveCoordinates('logo', Number(e.target.value), templateLogoY); }} className="w-full h-1 bg-slate-100 rounded-lg appearance-none cursor-pointer accent-indigo-600" />
                      <label className="flex justify-between text-[8px] text-slate-400"><span>Vertical (Y): {templateLogoY}%</span></label>
                      <input type="range" min="0" max="100" value={templateLogoY} onChange={(e) => { setTemplateLogoY(Number(e.target.value)); saveCoordinates('logo', templateLogoX, Number(e.target.value)); }} className="w-full h-1 bg-slate-100 rounded-lg appearance-none cursor-pointer accent-indigo-600" />
                    </div>
                  </div>

                  {/* Ref slider group */}
                  <div className="space-y-1.5 bg-white p-2.5 rounded-xl border border-slate-200 shadow-xs">
                    <span className="block text-[8.5px] font-black text-slate-500 uppercase tracking-wider">2. Invoice Ref</span>
                    <div className="space-y-1">
                      <label className="flex justify-between text-[8px] text-slate-400"><span>Horizontal (X): {templateRefX}%</span></label>
                      <input type="range" min="0" max="100" value={templateRefX} onChange={(e) => { setTemplateRefX(Number(e.target.value)); saveCoordinates('ref', Number(e.target.value), templateRefY); }} className="w-full h-1 bg-slate-100 rounded-lg appearance-none cursor-pointer accent-indigo-600" />
                      <label className="flex justify-between text-[8px] text-slate-400"><span>Vertical (Y): {templateRefY}%</span></label>
                      <input type="range" min="0" max="100" value={templateRefY} onChange={(e) => { setTemplateRefY(Number(e.target.value)); saveCoordinates('ref', templateRefX, Number(e.target.value)); }} className="w-full h-1 bg-slate-100 rounded-lg appearance-none cursor-pointer accent-indigo-600" />
                    </div>
                  </div>

                  {/* Client slider group */}
                  <div className="space-y-1.5 bg-white p-2.5 rounded-xl border border-slate-200 shadow-xs">
                    <span className="block text-[8.5px] font-black text-slate-500 uppercase tracking-wider">3. Client Block</span>
                    <div className="space-y-1">
                      <label className="flex justify-between text-[8px] text-slate-400"><span>Horizontal (X): {templateClientX}%</span></label>
                      <input type="range" min="0" max="100" value={templateClientX} onChange={(e) => { setTemplateClientX(Number(e.target.value)); saveCoordinates('client', Number(e.target.value), templateClientY); }} className="w-full h-1 bg-slate-100 rounded-lg appearance-none cursor-pointer accent-indigo-600" />
                      <label className="flex justify-between text-[8px] text-slate-400"><span>Vertical (Y): {templateClientY}%</span></label>
                      <input type="range" min="0" max="100" value={templateClientY} onChange={(e) => { setTemplateClientY(Number(e.target.value)); saveCoordinates('client', templateClientX, Number(e.target.value)); }} className="w-full h-1 bg-slate-100 rounded-lg appearance-none cursor-pointer accent-indigo-600" />
                    </div>
                  </div>

                  {/* Dates slider group */}
                  <div className="space-y-1.5 bg-white p-2.5 rounded-xl border border-slate-200 shadow-xs">
                    <span className="block text-[8.5px] font-black text-slate-500 uppercase tracking-wider">4. Date & Period</span>
                    <div className="space-y-1">
                      <label className="flex justify-between text-[8px] text-slate-400"><span>Horizontal (X): {templateDateX}%</span></label>
                      <input type="range" min="0" max="100" value={templateDateX} onChange={(e) => { setTemplateDateX(Number(e.target.value)); saveCoordinates('date', Number(e.target.value), templateDateY); }} className="w-full h-1 bg-slate-100 rounded-lg appearance-none cursor-pointer accent-indigo-600" />
                      <label className="flex justify-between text-[8px] text-slate-400"><span>Vertical (Y): {templateDateY}%</span></label>
                      <input type="range" min="0" max="100" value={templateDateY} onChange={(e) => { setTemplateDateY(Number(e.target.value)); saveCoordinates('date', templateDateX, Number(e.target.value)); }} className="w-full h-1 bg-slate-100 rounded-lg appearance-none cursor-pointer accent-indigo-600" />
                    </div>
                  </div>

                  {/* Description slider group */}
                  <div className="space-y-1.5 bg-white p-2.5 rounded-xl border border-slate-200 shadow-xs">
                    <span className="block text-[8.5px] font-black text-slate-500 uppercase tracking-wider">5. Service Desc</span>
                    <div className="space-y-1">
                      <label className="flex justify-between text-[8px] text-slate-400"><span>Horizontal (X): {templateDescX}%</span></label>
                      <input type="range" min="0" max="100" value={templateDescX} onChange={(e) => { setTemplateDescX(Number(e.target.value)); saveCoordinates('desc', Number(e.target.value), templateDescY); }} className="w-full h-1 bg-slate-100 rounded-lg appearance-none cursor-pointer accent-indigo-600" />
                      <label className="flex justify-between text-[8px] text-slate-400"><span>Vertical (Y): {templateDescY}%</span></label>
                      <input type="range" min="0" max="100" value={templateDescY} onChange={(e) => { setTemplateDescY(Number(e.target.value)); saveCoordinates('desc', templateDescX, Number(e.target.value)); }} className="w-full h-1 bg-slate-100 rounded-lg appearance-none cursor-pointer accent-indigo-600" />
                    </div>
                  </div>

                  {/* Amount slider group */}
                  <div className="space-y-1.5 bg-white p-2.5 rounded-xl border border-slate-200 shadow-xs">
                    <span className="block text-[8.5px] font-black text-slate-500 uppercase tracking-wider">6. Amount Due</span>
                    <div className="space-y-1">
                      <label className="flex justify-between text-[8px] text-slate-400"><span>Horizontal (X): {templateAmountX}%</span></label>
                      <input type="range" min="0" max="100" value={templateAmountX} onChange={(e) => { setTemplateAmountX(Number(e.target.value)); saveCoordinates('amount', Number(e.target.value), templateAmountY); }} className="w-full h-1 bg-slate-100 rounded-lg appearance-none cursor-pointer accent-indigo-600" />
                      <label className="flex justify-between text-[8px] text-slate-400"><span>Vertical (Y): {templateAmountY}%</span></label>
                      <input type="range" min="0" max="100" value={templateAmountY} onChange={(e) => { setTemplateAmountY(Number(e.target.value)); saveCoordinates('amount', templateAmountX, Number(e.target.value)); }} className="w-full h-1 bg-slate-100 rounded-lg appearance-none cursor-pointer accent-indigo-600" />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Printable Document Area */}
            <div id="invoice-print-area" className="flex-1 overflow-y-auto p-8 space-y-6 print:overflow-visible text-slate-800" dir={invoiceLang === 'ar' ? 'rtl' : 'ltr'}>
              {invoiceViewMode !== 'template' ? (
                <>
              {/* Document Header */}
              <div className="border-b-2 border-slate-900 pb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <WingiLogo size="sm" showTagline={false} className="shrink-0 animate-fade-in" />
                  <div className="space-y-0.5">
                    <h1 className="text-base sm:text-lg font-black text-slate-900 tracking-tight leading-tight uppercase">
                      {invoiceLang === 'ar' ? 'وينجي لتنظيف مصائد الدهون وإزالة النفايات ذ.م.م - ش.ش.و' : 'WINGI For Grease Traps Cleaning & Wastes Removal L.L.C -S.P.C'}
                    </h1>
                    <p className="text-[9px] font-bold uppercase tracking-widest text-indigo-600 leading-normal">
                      {invoiceLang === 'ar' ? 'الحلول الذكية للبيئة وإدارة النفايات والمصارف' : 'Smart Environmental & Waste Solutions'}
                    </p>
                    <p className="text-[8px] text-slate-400 font-bold uppercase tracking-widest leading-none mt-0.5">
                      {invoiceLang === 'ar' ? 'حساب الفوترة وتفريغ مصائد الدهون التشغيلي' : 'Operational Dispatch Billing & Ledger Account'}
                    </p>
                    {(() => {
                      const matchedClient = clients.find(c => c.id === activePrintRecord.clientId);
                      const shouldShowCompanyTrn = activePrintRecord.showCompanyTrn !== false && (activePrintRecord.isTaxIncluded !== false || activePrintRecord.paysVat === true);
                      const isVatClient = shouldShowCompanyTrn && (activePrintRecord.paysVat !== undefined 
                        ? activePrintRecord.paysVat 
                        : Boolean(matchedClient?.vatNumber && matchedClient.vatNumber.trim() && matchedClient?.paysVat !== false));
                      
                      const trnNumber = localStorage.getItem('wingi_setting_company_trn') || '100483928100003';
                      
                      if (isVatClient && shouldShowCompanyTrn) {
                        return (
                          <div className="mt-1 pb-1">
                            <p className="text-[9px] font-mono font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 inline-block">
                              {invoiceLang === 'ar' 
                                ? `الرقم الضريبي الموحد للهيئة (TRN): ${trnNumber}` 
                                : `UAE FTA Tax Registration No (TRN): ${trnNumber}`}
                            </p>
                            {(activePrintRecord.clientTrn || matchedClient?.vatNumber) && (
                              <p className="text-[8.5px] font-mono text-slate-500 mt-0.5">
                                {invoiceLang === 'ar' ? 'الرقم الضريبي للعميل' : 'Customer TRN'}: {activePrintRecord.clientTrn || matchedClient?.vatNumber}
                              </p>
                            )}
                          </div>
                        );
                      }
                      
                      return (
                        <div className="mt-1 pb-1">
                          <span className="text-[8.5px] font-bold uppercase tracking-wider text-slate-500 bg-slate-100 px-2 py-0.5 rounded border border-slate-200 inline-block">
                            {invoiceLang === 'ar' ? 'فاتورة تجارية (غير خاضعة لضريبة القيمة المضافة)' : 'Commercial Non-VAT Invoice'}
                          </span>
                        </div>
                      );
                    })()}
                    {/* Official Contact Row */}
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[9px] font-mono text-slate-500 mt-1">
                      <span className="font-semibold text-indigo-700">✉ info@wingico.com</span>
                      <span className="text-slate-300">•</span>
                      <span className="font-semibold text-emerald-700">🌐 wingico.com</span>
                      <span className="text-slate-300">•</span>
                      <span>📞 +971 54 305 6752</span>
                    </div>
                  </div>
                </div>
                <div className={invoiceLang === 'ar' ? 'text-right sm:text-left' : 'text-left sm:text-right'}>
                  <span className={`inline-flex items-center gap-1.5 px-3 py-1 text-[9px] font-extrabold uppercase tracking-widest rounded-full select-none border whitespace-nowrap ${
                    invoiceViewMode === 'collection_receipt' || activePrintRecord.status === 'paid' 
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800' 
                      : activePrintRecord.status === 'late' 
                        ? 'bg-rose-50 border-rose-200 text-rose-800' 
                        : 'bg-indigo-50 border-indigo-200 text-indigo-800'
                  }`}>
                    {(invoiceViewMode === 'collection_receipt' || activePrintRecord.status === 'paid') && <Check className="w-3.5 h-3.5 stroke-[3px]" />}
                    {invoiceViewMode !== 'collection_receipt' && activePrintRecord.status === 'late' && <AlertTriangle className="w-3.5 h-3.5" />}
                    {invoiceViewMode !== 'collection_receipt' && activePrintRecord.status === 'unpaid' && <Clock className="w-3.5 h-3.5" />}
                    <span>
                      {invoiceViewMode === 'collection_receipt' 
                        ? (invoiceLang === 'ar' ? '✓ تم السداد والتحصيل الميداني' : '✓ PAID & COLLECTED (RECEIPT)')
                        : activePrintRecord.status === 'paid' 
                          ? (invoiceLang === 'ar' ? 'تم السداد بالكامل' : 'Ledger Paid') 
                          : activePrintRecord.status === 'late' 
                            ? (invoiceLang === 'ar' ? 'متأخرة السداد' : 'Overdue') 
                            : (invoiceLang === 'ar' ? 'مستحقة السداد' : 'Outstanding')}
                    </span>
                  </span>
                  <p className="text-[10px] font-mono font-bold text-slate-500 mt-1.5">
                    {invoiceViewMode === 'accountant'
                      ? `${invoiceLang === 'ar' ? 'الرقم التعريفي للمستند' : 'Doc Ref'}: #${formatInvoiceRef(activePrintRecord)}`
                      : invoiceViewMode === 'collection_receipt'
                        ? `${invoiceLang === 'ar' ? 'رقم إيصال التحصيل المعتمد' : 'Receipt Ref'}: #${formatInvoiceRef(activePrintRecord)}`
                        : `${invoiceLang === 'ar' ? 'مرجع الفاتورة الرسمية' : 'Official Invoice Ref'}: #${formatInvoiceRef(activePrintRecord)}`}
                  </p>
                </div>
              </div>

              {/* Collector notice banner if in collection mode */}
              {invoiceViewMode === 'collection_receipt' && (
                <div className="bg-emerald-500/10 border border-emerald-300/40 rounded-xl p-3.5 flex items-start gap-3 no-print">
                  <Truck className="w-4 h-4 text-emerald-700 mt-0.5 shrink-0" />
                  <div className="text-[11px] text-emerald-900 leading-relaxed font-medium">
                    <span className="font-black uppercase tracking-wider block text-emerald-800 text-[10px]">
                      {invoiceLang === 'ar' ? 'إشعار وضع تسليم التحصيل الميداني:' : 'Field Collection Handover Voucher Mode:'}
                    </span>
                    {invoiceLang === 'ar'
                      ? 'تتم طباعة هذه الفاتورة كـ "مسددة بالكامل" لتسليمها للعميل فور استلام المبلغ نقداً أو شيكاً. حالة السجل في النظام تبقى (غير مسددة) حتى يتم الاعتماد المالي في مكتب التحصيل.'
                      : 'This document is formatted as PAID for immediate customer hand-off upon cash/cheque collection. The system record remains unpaid until officially settled.'}
                  </div>
                </div>
              )}

              {/* Status Ribbon banner - Official Collection Document & Settlement Voucher */}
              <div className="bg-slate-100 border-2 border-slate-900 p-5 rounded-xl flex items-center gap-4 print:border-black print:bg-white">
                <div className={`w-12 h-12 rounded-xl text-white flex items-center justify-center font-black text-lg shadow-md shrink-0 select-none ${
                  invoiceViewMode === 'collection_receipt' || activePrintRecord.status === 'paid' ? 'bg-emerald-700' :
                  activePrintRecord.status === 'late' ? 'bg-rose-700' : 'bg-slate-900'
                }`}>
                  {invoiceViewMode === 'collection_receipt' || activePrintRecord.status === 'paid' ? '✓' : '$'}
                </div>
                <div className="space-y-0.5">
                  <h3 className="text-sm sm:text-base font-black text-slate-950 uppercase tracking-wider print:text-black">
                    {invoiceLang === 'ar' 
                      ? 'مستند تحصيل رسمي • سند تسوية وإثبات سداد معتمد' 
                      : 'OFFICIAL COLLECTION DOCUMENT • SETTLEMENT VOUCHER & PROOF OF PAYMENT'}
                  </h3>
                  <p className="text-[11px] font-bold text-slate-700 leading-normal print:text-black">
                    {invoiceViewMode === 'collection_receipt'
                      ? (invoiceLang === 'ar'
                          ? 'إيصال رسمي معتمد لسداد وتخليص قيمة خدمات سحب مصائد الدهون والصرف الصحي الميداني.'
                          : 'Certified official settlement voucher and proof of payment for commercial wastewater and grease trap maintenance services.')
                      : activePrintRecord.status === 'paid' 
                        ? (invoiceLang === 'ar' 
                            ? 'إيصال سداد مالي معتمد • تم استلام وتوثيق القيمة بالكامل.' 
                            : 'Official Payment Receipt & Statement of Settled Account.') 
                        : (invoiceLang === 'ar' 
                            ? 'فاتورة مطالبة رسمية • سند استحقاق مالي لخدمات سحب مصائد الدهون.' 
                            : 'Official Billing Invoice & Settlement Statement. Please remit payment on or before due date.')}
                  </p>
                </div>
              </div>

              {/* Information Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 border-b border-slate-200 pb-6">
                {/* Client Information */}
                <div className="space-y-2">
                  <h4 className="text-[9px] font-bold uppercase tracking-widest text-indigo-600 border-b border-indigo-100 pb-1">
                    {invoiceLang === 'ar' 
                      ? (invoiceViewMode === 'accountant' ? 'تفاصيل ومعلومات الجهة المدينة (العميل)' : 'الجهة المفوترة (العميل)') 
                      : (invoiceViewMode === 'accountant' ? 'Client & Debtor Information' : 'Billed To (Client)')}
                  </h4>
                  <div className="space-y-1 text-xs">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-extrabold text-slate-800 uppercase tracking-wide">{activePrintRecord.clientName}</p>
                      {activePrintRecord.isUnregisteredClient && (
                        <span className="text-[9px] font-black uppercase text-violet-800 bg-violet-100 px-2 py-0.5 rounded border border-violet-300">
                          {invoiceLang === 'ar' ? 'عميل جديد (غير مسجل)' : 'New / Unregistered Client'}
                        </span>
                      )}
                      {(() => {
                        const matchedClient = clients.find(c => c.id === activePrintRecord.clientId);
                        return matchedClient?.nameAr ? (
                          <span className="text-[11px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                            {matchedClient.nameAr}
                          </span>
                        ) : null;
                      })()}
                    </div>
                    {(() => {
                      const matchedClient = clients.find(c => c.id === activePrintRecord.clientId);
                      if (matchedClient?.isFranchise) {
                        return (
                          <div className="bg-cyan-50/80 border border-cyan-200 p-2.5 rounded-xl text-[10.5px] space-y-0.5 mt-1">
                            <p className="font-black text-cyan-950 uppercase">
                              🏢 {invoiceLang === 'ar' ? 'اسم الفرع المفوتر' : 'Branch Name'}: {matchedClient.branchName || 'Main Branch'}
                            </p>
                            {matchedClient.franchiseName && (
                              <p className="text-cyan-900 font-bold">
                                {invoiceLang === 'ar' ? 'المجموعة التجارية' : 'Franchise Group'}: {matchedClient.franchiseName}
                              </p>
                            )}
                            <p className="text-[9.5px] text-cyan-800 font-semibold">
                              {invoiceLang === 'ar' ? 'مستوى الفوترة' : 'Billing Level'}: {matchedClient.billingResponsible === 'franchise_level' ? (invoiceLang === 'ar' ? 'فوترة مركزية على مستوى الفرنشايز' : 'Consolidated Franchise Billing') : (invoiceLang === 'ar' ? 'فوترة خاصة بالفرع' : 'Branch Level Independent Billing')}
                            </p>
                          </div>
                        );
                      }
                      return null;
                    })()}
                    {invoiceViewMode === 'accountant' && (
                      <p className="text-[10px] font-mono font-semibold text-slate-400">
                        {invoiceLang === 'ar' ? 'الرقم التعريفي للعميل' : 'Client ID'}: {activePrintRecord.clientId}
                      </p>
                    )}
                    <p className="text-slate-500 font-medium mt-1">
                      {activePrintRecord.clientLocation || clients.find(c => c.id === activePrintRecord.clientId)?.location || (invoiceLang === 'ar' ? 'العنوان الرسمي المعتمد في السجلات والملف المحاسبي.' : 'Official Address registered on billing ledger profiles.')}
                    </p>
                    {activePrintRecord.clientPhone && (
                      <p className="text-slate-500 font-mono text-[10.5px]">
                        📞 {activePrintRecord.clientPhone}
                      </p>
                    )}


                  </div>
                </div>

                {/* Billing Details */}
                <div className="space-y-2">
                  <h4 className="text-[9px] font-bold uppercase tracking-widest text-indigo-600 border-b border-indigo-100 pb-1">
                    {invoiceLang === 'ar' 
                      ? (invoiceViewMode === 'accountant' ? 'معلومات دفتر الأستاذ والتسويات' : 'تفاصيل ومعلومات الفاتورة') 
                      : (invoiceViewMode === 'accountant' ? 'Ledger Meta Information' : 'Invoice Details')}
                  </h4>
                  <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 text-[11px] text-slate-600">
                    <div>
                      <span className="block text-[8px] font-bold uppercase text-slate-400">
                        {invoiceLang === 'ar' ? 'دورة وفترة الفاتورة' : 'Billing Period'}
                      </span>
                      <span className="font-bold text-slate-800 uppercase">{activePrintRecord.billingPeriod}</span>
                    </div>
                    <div>
                      <span className="block text-[8px] font-bold uppercase text-slate-400">
                        {invoiceLang === 'ar' ? 'تاريخ الفاتورة' : 'Invoice Date'}
                      </span>
                      <span className="font-mono font-bold text-slate-800">
                        {activePrintRecord.invoiceDate || (activePrintRecord.createdAt ? activePrintRecord.createdAt.substring(0, 10) : new Date().toISOString().substring(0, 10))}
                      </span>
                    </div>
                    {activePrintRecord.serviceDate && (
                      <div>
                        <span className="block text-[8px] font-bold uppercase text-violet-600">
                          {invoiceLang === 'ar' ? 'تاريخ الخدمة الميدانية' : 'Service Date'}
                        </span>
                        <span className="font-mono font-bold text-violet-900">{activePrintRecord.serviceDate}</span>
                      </div>
                    )}
                    <div>
                      <span className="block text-[8px] font-bold uppercase text-slate-400">
                        {invoiceLang === 'ar' ? 'تاريخ استحقاق السداد' : 'Payment Due Date'}
                      </span>
                      <span className="font-mono font-semibold text-slate-800">{activePrintRecord.dueDate}</span>
                    </div>
                    <div>
                      <span className="block text-[8px] font-bold uppercase text-slate-400">
                        {invoiceLang === 'ar' ? 'تاريخ معالجة السداد' : 'Payment Processed'}
                      </span>
                      <span className="font-mono font-semibold text-slate-800">{activePrintRecord.paidDate || '—'}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Ledger Summary Tables */}
              {(() => {
                const isTaxIncl = activePrintRecord.showCompanyTrn !== false && (activePrintRecord.isTaxIncluded !== false || activePrintRecord.paysVat === true);
                const totalAmount = Number(activePrintRecord.amountDue) || 0;
                // Tax included: Base = Total / 1.05, VAT = Total - Base. If tax excluded: Base = Total, VAT = 0
                const netAmount = isTaxIncl ? Math.round((totalAmount / 1.05) * 100) / 100 : totalAmount;
                const vatAmount = isTaxIncl ? Math.round((totalAmount - netAmount) * 100) / 100 : 0;
                const paidAmount = invoiceViewMode === 'collection_receipt' ? totalAmount : (Number(activePrintRecord.amountPaid) || 0);
                const balanceRemaining = invoiceViewMode === 'collection_receipt' ? 0 : Math.max(0, totalAmount - paidAmount);
                
                return (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between border-b border-indigo-100 pb-1">
                      <h4 className="text-[9px] font-bold uppercase tracking-widest text-indigo-600">
                        {invoiceLang === 'ar' 
                          ? (invoiceViewMode === 'accountant' ? 'تفصيل خطوط المطالبة والمطابقة المحاسبية والضريبية' : 'ملخص تفاصيل الفوترة والخدمة المنجزة') 
                          : (invoiceViewMode === 'accountant' ? 'Accounting & Tax Line Item Breakdown' : 'Service & Billing Summary')}
                      </h4>
                      <span className={`text-[9px] font-bold font-mono px-2 py-0.5 rounded border ${
                        isTaxIncl ? 'text-emerald-700 bg-emerald-50 border-emerald-200' : 'text-slate-600 bg-slate-100 border-slate-300'
                      }`}>
                        {isTaxIncl 
                          ? (invoiceLang === 'ar' ? 'جميع المبالغ والأسعار شاملة ضريبة 5%' : 'All Amounts & Prices Include 5% VAT')
                          : (invoiceLang === 'ar' ? 'السعر غير خاضع للضريبة / معفي' : 'Tax Excluded / Non-VAT Service')}
                      </span>
                    </div>
                    
                    <table className="w-full text-left text-xs border border-slate-200 rounded-lg overflow-hidden">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[9px] font-bold uppercase tracking-wider text-slate-400">
                          <th className="px-3.5 py-2.5 text-start">{invoiceLang === 'ar' ? 'البند والوصف' : 'Description'}</th>
                          <th className="px-3 py-2.5 text-right">{invoiceLang === 'ar' ? 'المبلغ الأصلي' : 'Original Amount'}</th>
                          <th className="px-3 py-2.5 text-right text-indigo-600">{invoiceLang === 'ar' ? 'الضريبة (5%)' : 'Tax (5% VAT)'}</th>
                          <th className="px-3.5 py-2.5 text-right font-black text-slate-800">{invoiceLang === 'ar' ? 'المبلغ الإجمالي' : 'Total Amount'}</th>
                          <th className="px-3.5 py-2.5 text-right text-emerald-600">{invoiceLang === 'ar' ? 'المبلغ المسدد' : 'Amount Paid'}</th>
                          <th className="px-3.5 py-2.5 text-right text-rose-600">{invoiceLang === 'ar' ? 'الرصيد المتبقي' : 'Balance Outstanding'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        <tr className="font-medium text-slate-800">
                          <td className="px-3.5 py-3 text-start">
                            <span className="font-bold block uppercase tracking-wide">
                              {activePrintRecord.serviceName || (invoiceLang === 'ar' 
                                ? (invoiceViewMode === 'accountant' 
                                  ? 'عقد خدمات سحب النفايات وتنظيف مصائد الدهون الدوري' 
                                  : 'خدمات سحب وتنظيف مصائد الدهون والشبكات والتعقيم') 
                                : (invoiceViewMode === 'accountant' 
                                  ? 'Grease Trap & Drainage Cleaning Contract Subscription' 
                                  : 'Grease Trap Maintenance & Cleaning Service'))}
                            </span>
                            {activePrintRecord.serviceDescription && (
                              <p className="text-[10px] text-slate-600 font-normal mt-0.5 leading-relaxed">
                                {activePrintRecord.serviceDescription}
                              </p>
                            )}
                            <span className="text-[9px] text-slate-400 block mt-0.5 font-mono">
                              {activePrintRecord.serviceDate ? `${invoiceLang === 'ar' ? 'تاريخ الخدمة: ' : 'Service Date: '}${activePrintRecord.serviceDate} • ` : ''}
                              {invoiceLang === 'ar' ? 'دورة الفوترة والعمليات المجدولة: ' : 'Recurring operations billing cycle: '} {activePrintRecord.billingPeriod}
                            </span>
                          </td>
                          <td className="px-3 py-3 text-right font-mono font-bold text-slate-700">
                            د.إ {netAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td className="px-3 py-3 text-right font-mono font-bold text-indigo-600">
                            د.إ {vatAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td className="px-3.5 py-3 text-right font-mono font-black text-slate-900">
                            د.إ {totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td className="px-3.5 py-3 text-right font-mono font-bold text-emerald-600">
                            د.إ {paidAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td className="px-3.5 py-3 text-right font-mono font-bold text-rose-600">
                            د.إ {balanceRemaining.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                        </tr>
                      </tbody>
                    </table>

                    {/* Tax & Total Calculation Summary Box */}
                    <div className="flex justify-end pt-1">
                      <div className="w-full sm:w-80 bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2 text-xs">
                        <div className="flex justify-between items-center text-slate-600 font-medium">
                          <span>{invoiceLang === 'ar' ? 'المبلغ الأصلي (قبل الضريبة):' : 'Original Amount (Excl. Tax):'}</span>
                          <span className="font-mono font-bold text-slate-800">
                            د.إ {netAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        </div>
                        <div className="flex justify-between items-center text-indigo-700 font-medium">
                          <span>{invoiceLang === 'ar' ? 'ضريبة القيمة المضافة (5% VAT):' : 'Federal Tax Authority (5% VAT):'}</span>
                          <span className="font-mono font-bold">
                            + د.إ {vatAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        </div>
                        <div className="border-t-2 border-slate-300 pt-2 flex justify-between items-center text-sm font-black text-slate-900">
                          <span>{invoiceLang === 'ar' ? 'المبلغ الإجمالي (شامل الضريبة):' : 'Total Amount (Tax Included):'}</span>
                          <span className="font-mono text-base font-black text-indigo-600">
                            د.إ {totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        </div>
                        {paidAmount > 0 && (
                          <div className="flex justify-between items-center text-emerald-700 text-xs font-semibold pt-1 border-t border-slate-200">
                            <span>{invoiceLang === 'ar' ? 'المبلغ المسدد:' : 'Amount Paid:'}</span>
                            <span className="font-mono font-bold">
                              د.إ {paidAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between items-center text-slate-700 text-xs font-semibold">
                          <span>{invoiceLang === 'ar' ? 'الرصيد المتبقي:' : 'Balance Due:'}</span>
                          <span className={`font-mono font-black ${balanceRemaining > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                            د.إ {balanceRemaining.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Special Notes Remarks */}
              {activePrintRecord.notes && (
                <div className="space-y-1.5 bg-slate-50/50 border border-slate-200 p-4 rounded-xl">
                  <h4 className="text-[9px] font-bold uppercase tracking-widest text-indigo-600">
                    {invoiceLang === 'ar' ? 'ملاحظات وتوجيهات الإدارة المالية والحسابات' : 'Accounts Notes & Invoice Remarks'}
                  </h4>
                  <p className="text-[11px] text-slate-600 leading-relaxed font-medium">
                    {activePrintRecord.notes}
                  </p>
                </div>
              )}

              {/* Signatures & Stamps Section */}
              <div className="grid grid-cols-2 gap-6 pt-6">
                {/* Issuer / Collector Box */}
                <div className="border border-slate-200 rounded-xl p-4.5 bg-slate-50/50 flex flex-col justify-between min-h-[170px]">
                  <div>
                    <div className="flex items-center justify-between border-b border-slate-200 pb-1">
                      <h5 className="text-[9px] font-bold uppercase tracking-widest text-slate-500">
                        {invoiceLang === 'ar' 
                          ? (invoiceViewMode === 'collection_receipt' ? 'اعتماد ومصادقة مندوب التحصيل الميداني' : invoiceViewMode === 'accountant' ? 'الختم الرسمي والاعتماد للخزانة' : 'حالة سداد الرصيد والاعتماد') 
                          : (invoiceViewMode === 'collection_receipt' ? 'AUTHORIZED FIELD COLLECTOR SEAL' : invoiceViewMode === 'accountant' ? 'AUTHORIZED TREASURY SEAL' : 'OFFICIAL PAYMENT STATUS')}
                      </h5>
                      {signatureMode === 'digital' && invoiceIssuerSig && (
                        <span className="text-[7.5px] font-mono text-emerald-600 font-bold bg-emerald-50 px-1 py-0.2 rounded border border-emerald-200 uppercase">
                          ✓ {invoiceLang === 'ar' ? 'توقيع إلكتروني' : 'Digital Signature'}
                        </span>
                      )}
                    </div>
                    <p className={`text-[9px] font-black uppercase mt-2 tracking-wide border px-2 py-0.5 rounded-md text-center ${
                      invoiceViewMode === 'collection_receipt' || activePrintRecord.status === 'paid' 
                        ? 'text-emerald-700 bg-emerald-50 border-emerald-100' 
                        : 'text-amber-700 bg-amber-50 border-amber-100'
                    }`}>
                      {invoiceViewMode === 'collection_receipt'
                        ? (invoiceLang === 'ar' ? '✓ تم الاستلام والتحصيل الميداني نقداً / شيك' : '✓ PAID IN FULL (COLLECTION RECEIPT)')
                        : activePrintRecord.status === 'paid' 
                          ? (invoiceLang === 'ar' ? '✓ تم السداد والاعتماد بنجاح' : '✓ PAID & CONFIRMED') 
                          : (invoiceLang === 'ar' ? '⚠ رصيد معلق مستحق السداد' : '⚠ OUTSTANDING BALANCE')}
                    </p>
                  </div>

                  {/* Center Signature Area: Either digital drawn signature OR empty physical line */}
                  <div className="my-1.5 min-h-[50px] flex flex-col items-center justify-center">
                    {signatureMode === 'digital' && invoiceIssuerSig ? (
                      <div className="text-center w-full">
                        <img 
                          src={invoiceIssuerSig} 
                          alt="Issuer Signature" 
                          className="h-11 max-w-[200px] object-contain mx-auto mix-blend-multiply" 
                        />
                        <div className="text-[8px] font-mono text-indigo-800 font-bold mt-0.5 truncate">
                          ✓ {invoiceIssuerSigner || (invoiceLang === 'ar' ? 'المندوب / المسؤول المالي' : 'Authorized Signatory')}
                        </div>
                      </div>
                    ) : (
                      <div className="w-full text-center py-1">
                        <div className="border-b border-slate-300 w-3/4 mx-auto mb-1"></div>
                        <span className="text-[7.5px] font-mono text-slate-400 block">
                          {invoiceLang === 'ar' ? '[ مكان التوقيع والختم الفعلي بالقلم ]' : '[ Physical Signature & Stamp Area ]'}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="border-t border-slate-100 pt-1 flex justify-between items-end">
                    <div>
                      <span className="block text-[8px] font-bold uppercase text-slate-400">
                        {invoiceLang === 'ar' 
                          ? (invoiceViewMode === 'collection_receipt' ? 'مندوب التحصيل المعتمد لشركة وينجي' : invoiceViewMode === 'accountant' ? 'مركز وينجي الموحد لدفاتر الحسابات' : 'إدارة عمليات وينجي') 
                          : (invoiceViewMode === 'collection_receipt' ? 'Wingi Field Representative / Collector' : invoiceViewMode === 'accountant' ? 'Wingi Ledger Hub' : 'Wingi Operations')}
                      </span>
                      <span className="text-[8.5px] font-mono text-slate-500 truncate max-w-[140px] block">
                        {invoiceLang === 'ar' 
                          ? (invoiceViewMode === 'collection_receipt' ? `المندوب: ${activePrintRecord.dispatchedToCollector || invoiceIssuerSigner || 'الممثل الميداني'}` : invoiceViewMode === 'accountant' ? 'سجل محاسبي رقمي معتمد وتلقائي' : 'فاتورة معتمدة وسجل رسمي') 
                          : (invoiceViewMode === 'collection_receipt' ? `Collector: ${activePrintRecord.dispatchedToCollector || invoiceIssuerSigner || 'Authorized Agent'}` : invoiceViewMode === 'accountant' ? 'AUTOMATIC ELECTRONIC RECORD' : 'OFFICIAL INVOICE RECORD')}
                      </span>
                    </div>
                    <div className="text-right text-[8px] font-mono text-slate-400 shrink-0">
                      {signatureMode === 'digital' && invoiceIssuerSig ? (
                        <span className="text-emerald-700 font-semibold">{invoiceLang === 'ar' ? 'موقع ومعتمد رقمياً' : 'Digitally Certified'}</span>
                      ) : (
                        <span>{invoiceLang === 'ar' ? 'التاريخ: ____/____/2026' : 'Date: ____/____/2026'}</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Client / Payer Receiver Acknowledgement Box */}
                <div className="border border-slate-200 rounded-xl p-4.5 bg-slate-50/50 flex flex-col justify-between min-h-[170px] text-center">
                  <div>
                    <div className="flex items-center justify-between border-b border-slate-200 pb-1">
                      <h5 className="text-[9px] font-bold uppercase tracking-widest text-slate-500">
                        {invoiceLang === 'ar' ? 'إقرار واستلام العميل المفوض' : 'CLIENT / PAYER ACKNOWLEDGEMENT'}
                      </h5>
                      {signatureMode === 'digital' && invoiceClientSig && (
                        <span className="text-[7.5px] font-mono text-emerald-600 font-bold bg-emerald-50 px-1 py-0.2 rounded border border-emerald-200 uppercase">
                          ✓ {invoiceLang === 'ar' ? 'توقيع إلكتروني' : 'Digital Signature'}
                        </span>
                      )}
                    </div>
                    <p className="text-[8px] text-slate-400 mt-1 italic">
                      {invoiceLang === 'ar' ? 'إقرار باستلام الفاتورة وخدمات الصرف المنجزة' : 'Invoice receipt & SLA service confirmation'}
                    </p>
                  </div>

                  {/* Center Signature Area: Either digital drawn signature OR empty physical line */}
                  <div className="my-1.5 min-h-[50px] flex flex-col items-center justify-center">
                    {signatureMode === 'digital' && invoiceClientSig ? (
                      <div className="text-center w-full">
                        <img 
                          src={invoiceClientSig} 
                          alt="Client Signature" 
                          className="h-11 max-w-[200px] object-contain mx-auto mix-blend-multiply" 
                        />
                        <div className="text-[8px] font-mono text-slate-800 font-bold mt-0.5 truncate">
                          ✓ {invoiceClientSigner || activePrintRecord.clientName}
                        </div>
                      </div>
                    ) : (
                      <div className="w-full text-center py-1">
                        <div className="border-b border-slate-300 w-3/4 mx-auto mb-1"></div>
                        <span className="text-[7.5px] font-mono text-slate-400 block">
                          {invoiceLang === 'ar' ? '[ توقيع وختم العميل الفعلي باليد ]' : '[ Physical Signature & Rubber Stamp Here ]'}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="border-t border-slate-100 pt-1 flex justify-between items-end">
                    <div className="text-start">
                      <span className="block text-[8px] font-bold uppercase text-slate-400">
                        {invoiceLang === 'ar' ? 'التوقيع والختم المفوض للعميل' : 'Authorized Signature & Stamp'}
                      </span>
                      <span className="text-[8.5px] font-mono text-slate-500 font-semibold truncate max-w-[130px] block">
                        {invoiceClientSigner || activePrintRecord.clientName}
                      </span>
                    </div>
                    <div className="text-right text-[8px] font-mono text-slate-400 shrink-0">
                      {signatureMode === 'digital' && invoiceClientSig ? (
                        <span className="text-emerald-700 font-semibold">{invoiceLang === 'ar' ? 'معتمد وموقع' : 'Signed'}</span>
                      ) : (
                        <span>{invoiceLang === 'ar' ? 'التاريخ: ____/____/2026' : 'Date: ____/____/2026'}</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Legal Footer Note */}
              <div className="border-t border-slate-200 pt-5 text-center space-y-1">
                <p className="text-[8px] font-bold uppercase tracking-widest text-slate-400 leading-normal">
                  {invoiceLang === 'ar' 
                    ? 'وينجي لتنظيف مصائد الدهون وإزالة النفايات ذ.م.م - ش.ش.و • حلول ذكية ومتكاملة لإدارة النفايات والبيئة والمصارف' 
                    : 'WINGI For Grease Traps Cleaning & Wastes Removal L.L.C -S.P.C • Waste Management & Smart Drainage Systems'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3 text-[8.5px] font-mono font-bold text-slate-500">
                  <span className="text-indigo-600">✉ info@wingico.com</span>
                  <span>•</span>
                  <span className="text-emerald-700">🌐 wingico.com</span>
                  <span>•</span>
                  <span>📞 +971 54 305 6752</span>
                </div>
                <p className="text-[8px] font-medium text-slate-400 mt-0.5">
                  {invoiceLang === 'ar' 
                    ? 'تم إنشاء الفاتورة من دفاتر الحسابات الرسمية المعتمدة. خاضعة للوائح واللوائح البيئية لمياه الصرف الصحي التجاري في العين، الإمارات العربية المتحدة.' 
                    : 'Generated on official ledger. Subject to commercial wastewater guidelines in Al Ain, UAE.'}
                </p>
              </div>
            </>
          ) : (
            <div className="max-w-4xl mx-auto">
              {!customTemplateUrl ? (
                /* Upload Area */
                <div className="bg-slate-50 border border-slate-200 rounded-3xl p-8 text-center space-y-4 max-w-xl mx-auto my-6 no-print">
                  <div className="w-14 h-14 bg-indigo-50 text-indigo-600 rounded-full flex items-center justify-center mx-auto shadow-sm">
                    <FileText className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-slate-800 uppercase tracking-wider">
                      {invoiceLang === 'ar' ? 'استيراد قالب الفاتورة الخاص بك' : 'Import Your Custom Invoice Template'}
                    </h3>
                    <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto leading-relaxed">
                      {invoiceLang === 'ar' 
                        ? 'قم بتحميل صورة قالب فاتورتك الرسمية الفارغة (صيغة PNG أو JPG بمقاس A4). سيقوم النظام بتعبئة الحقول تلقائياً في الأماكن المناسبة!'
                        : 'Upload a blank A4 template image (JPG or PNG) of your official bill format or letterhead. Wingi will automatically overlay and fill the values!'}
                    </p>
                  </div>
                  
                  <label className="inline-flex items-center gap-2 px-5 py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition cursor-pointer shadow-md">
                    <Upload className="w-4 h-4" />
                    <span>{invoiceLang === 'ar' ? 'اختر صورة القالب' : 'Select Template Image'}</span>
                    <input 
                      type="file" 
                      accept="image/*" 
                      className="hidden" 
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          const reader = new FileReader();
                          reader.onload = (event) => {
                            const base64 = event.target?.result as string;
                            localStorage.setItem('wingi_invoice_template_url', base64);
                            setCustomTemplateUrl(base64);
                            triggerAlert(
                              invoiceLang === 'ar' 
                                ? 'تم استيراد قالب الفاتورة الخاص بك بنجاح!' 
                                : 'Custom invoice template imported successfully!', 
                              'success'
                            );
                          };
                          reader.readAsDataURL(file);
                        }
                      }} 
                    />
                  </label>
                </div>
              ) : (
                /* Overlaid A4 Sheet Frame */
                <div className="relative w-full aspect-[1/1.414] bg-white border border-slate-300 shadow-2xl rounded-xl overflow-hidden print:border-none print:shadow-none" style={{ backgroundImage: `url(${customTemplateUrl})`, backgroundSize: '100% 100%', backgroundPosition: 'center', backgroundRepeat: 'no-repeat' }}>
                  {/* Logo / Header Field */}
                  <div className="absolute font-black uppercase text-slate-950 bg-white/80 px-2.5 py-1 rounded backdrop-blur-xs border border-slate-200/50 shadow-xs leading-none select-none" style={{ left: `${templateLogoX}%`, top: `${templateLogoY}%`, fontSize: '11px' }}>
                    {invoiceLang === 'ar' ? 'وينجي لتنظيف مصائد الدهون' : 'WINGI SOLUTIONS'}
                  </div>
                  
                  {/* Invoice Reference Code */}
                  <div className="absolute font-mono font-black text-indigo-800 bg-white/80 px-2.5 py-1 rounded backdrop-blur-xs border border-slate-200/50 shadow-xs leading-none select-none" style={{ left: `${templateRefX}%`, top: `${templateRefY}%`, fontSize: '11px' }}>
                    {invoiceLang === 'ar' ? 'الرقم المرجعي: ' : 'REF: '} #WNG-INV-{activePrintRecord.id ? activePrintRecord.id.substring(0, 8).toUpperCase() : 'TEMP'}
                  </div>
                  
                  {/* Billed To Client Details */}
                  <div className="absolute bg-white/90 p-4 rounded-xl border border-slate-200/50 backdrop-blur-xs shadow-xs text-left space-y-1 select-none" style={{ left: `${templateClientX}%`, top: `${templateClientY}%`, width: '220px' }} dir="ltr">
                    <p className="text-[10px] uppercase font-bold text-indigo-600 tracking-wider font-mono leading-none mb-1">Billed To (Client):</p>
                    <p className="text-xs font-black text-slate-900 uppercase tracking-wide truncate">{activePrintRecord.clientName}</p>
                    <p className="text-[10px] text-slate-500 font-medium leading-none">ClientID: {activePrintRecord.clientId}</p>
                    <p className="text-[9px] text-slate-400 font-semibold uppercase font-mono tracking-widest leading-none pt-1 border-t border-slate-100 mt-1">Al Ain Municipality Active SLA</p>
                  </div>
                  
                  {/* Invoice Metadata (Date, Period) */}
                  <div className="absolute bg-white/90 p-3 rounded-xl border border-slate-200/50 backdrop-blur-xs shadow-xs text-left space-y-1 select-none" style={{ left: `${templateDateX}%`, top: `${templateDateY}%`, width: '180px' }} dir="ltr">
                    <p className="text-[9px] uppercase font-bold text-slate-400 font-mono leading-none mb-1">Ledger Information:</p>
                    <p className="text-[10px] text-slate-700 font-medium leading-none"><strong>Date:</strong> {activePrintRecord.dueDate}</p>
                    <p className="text-[10px] text-slate-700 font-medium leading-none mt-1"><strong>Billing Cycle:</strong> {activePrintRecord.billingPeriod}</p>
                  </div>
                  
                  {/* Service Description line item */}
                  <div className="absolute bg-white/95 p-4 rounded-xl border border-slate-200 backdrop-blur-xs shadow-sm text-left select-none space-y-1.5" style={{ left: `${templateDescX}%`, top: `${templateDescY}%`, width: '260px' }} dir="ltr">
                    <p className="text-[10px] uppercase font-bold text-emerald-600 tracking-wider font-mono leading-none">Operations Log Entry:</p>
                    <p className="text-xs font-black text-slate-900 leading-normal">
                      {invoiceLang === 'ar' ? 'تفويض صيانة وتفريغ مصائد الدهون الدوري' : 'Scheduled Grease Trap Cleaning & Suction SLA Service'}
                    </p>
                    <p className="text-[10px] font-mono text-slate-500 leading-none">{activePrintRecord.billingPeriod} Cycle Dispatch</p>
                  </div>
                  
                  {/* Total Amount Due field */}
                  <div className="absolute bg-indigo-900 text-white px-5 py-3 rounded-xl shadow-lg font-mono text-center select-none" style={{ left: `${templateAmountX}%`, top: `${templateAmountY}%`, width: '180px' }}>
                    <p className="text-[9px] uppercase font-bold text-indigo-300 tracking-widest leading-none mb-1">Total Due</p>
                    <p className="text-sm font-black tracking-tight leading-none">{activePrintRecord.amountDue.toLocaleString('en-US', { minimumFractionDigits: 2 })} AED</p>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Document Action Footer bar */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex flex-col gap-3.5 no-print shrink-0">
          {window.self !== window.top && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-[10px] text-amber-900 leading-relaxed font-semibold">
              ⚠️ <strong className="font-bold">Iframe Sandbox Restriction:</strong> Due to browser security inside the AI Studio preview window, direct PDF printing/exporting is restricted by default. Please 
              <a 
                href={window.location.href} 
                target="_blank" 
                rel="noopener noreferrer" 
                className="mx-1 px-2 py-0.5 bg-amber-200 hover:bg-amber-300 rounded text-amber-950 font-bold underline transition inline-flex items-center gap-1 cursor-pointer select-none"
              >
                Open the App in a New Tab
              </a>
              to print or export your PDF successfully!
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-3.5 w-full">
            <button
              type="button"
              onClick={() => {
                setShowInvoicePrintModal(false);
                setActivePrintRecord(null);
              }}
              className="px-5 py-2.5 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-[10px] font-black uppercase tracking-widest transition cursor-pointer flex items-center gap-1.5 shadow-sm active:scale-95"
            >
              <X className="w-3.5 h-3.5" />
              <span>{invoiceLang === 'ar' ? '✕ إغلاق المستند والرجوع' : '✕ Close Document & Return'}</span>
            </button>
            
            {/* Open Document in Mobile Browser / Printable View */}
            <button
              type="button"
              onClick={() => {
                if (!activePrintRecord) return;
                const refCode = activePrintRecord.id ? activePrintRecord.id.substring(0, 8).toUpperCase() : 'TEMP';
                const printElem = document.getElementById('invoice-print-area');
                if (!printElem) return;
                const docWin = window.open('', '_blank');
                if (docWin) {
                  docWin.document.write(`
                    <!DOCTYPE html>
                    <html dir="${invoiceLang === 'ar' ? 'rtl' : 'ltr'}">
                      <head>
                        <title>Invoice #${refCode} - ${activePrintRecord.clientName}</title>
                        <meta name="viewport" content="width=device-width, initial-scale=1.0">
                        <script src="https://cdn.tailwindcss.com"></script>
                        <style>
                          @media print { .no-print { display: none !important; } }
                          body { background-color: #f8fafc; color: #0f172a; padding: 20px; font-family: system-ui, -apple-system, sans-serif; }
                        </style>
                      </head>
                      <body class="bg-slate-50 min-h-screen p-4 md:p-8">
                        <div class="max-w-4xl mx-auto bg-white p-6 md:p-10 rounded-2xl shadow-xl border border-slate-200 mb-6">
                          <div class="flex flex-wrap items-center justify-between gap-3 mb-6 pb-4 border-b border-slate-200 no-print">
                            <div class="flex items-center gap-2">
                              <button onclick="if(window.history.length > 1){window.history.back();}else{window.close();}" class="px-3.5 py-2 bg-slate-700 hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer flex items-center gap-1.5 transition active:scale-95">
                                <span>←</span>
                                <span>${invoiceLang === 'ar' ? 'رجوع' : 'Back'}</span>
                              </button>
                              <button onclick="window.close()" class="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer flex items-center gap-1.5 transition active:scale-95">
                                <span>✕</span>
                                <span>${invoiceLang === 'ar' ? 'إغلاق المستند' : 'Close Document'}</span>
                              </button>
                            </div>
                            <h1 class="text-xs sm:text-sm font-extrabold text-slate-900 hidden md:block">📄 Official Invoice Document</h1>
                            <div class="flex items-center gap-2">
                              {/* Share Button & Dropdown */}
                              <div class="relative inline-block text-left no-print">
                                <button type="button" onclick="document.getElementById('share-dropdown').classList.toggle('hidden')" class="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer flex items-center gap-1.5 transition active:scale-95">
                                  <span>📤</span>
                                  <span>${invoiceLang === 'ar' ? 'مشاركة' : 'Share'}</span>
                                </button>
                                <div id="share-dropdown" class="hidden absolute ${invoiceLang === 'ar' ? 'left-0' : 'right-0'} mt-2 w-72 bg-slate-900 border border-slate-700 text-white rounded-2xl shadow-2xl p-2.5 z-50 text-xs">
                                  <div class="px-3 py-1.5 border-b border-slate-800 font-extrabold text-slate-300 flex items-center justify-between text-xs">
                                    <span>${invoiceLang === 'ar' ? 'حفظ ومشاركة ملف المستند (PDF):' : 'Save & Share Document (PDF):'}</span>
                                    <button onclick="document.getElementById('share-dropdown').classList.add('hidden')" class="text-slate-400 hover:text-white cursor-pointer">&times;</button>
                                  </div>
                                  <button onclick="window.print();" class="w-full flex items-center gap-2.5 px-3 py-2.5 hover:bg-emerald-600/20 text-slate-200 hover:text-emerald-400 rounded-xl transition cursor-pointer text-left rtl:text-right">
                                    <span class="text-base">💾</span>
                                    <div>
                                      <div class="font-bold text-xs">${invoiceLang === 'ar' ? 'حفظ كملف PDF في جهازك' : 'Save as PDF File to Device'}</div>
                                      <div class="text-[10px] text-slate-400">${invoiceLang === 'ar' ? 'حفظ ملف المستند في المجلد أو الموقع المحدد' : 'Download and save PDF to your chosen folder'}</div>
                                    </div>
                                  </button>
                                  <button onclick="window.print();" class="w-full flex items-center gap-2.5 px-3 py-2.5 hover:bg-amber-600/20 text-slate-200 hover:text-amber-400 rounded-xl transition cursor-pointer text-left rtl:text-right">
                                    <span class="text-base">🖨️</span>
                                    <div>
                                      <div class="font-bold text-xs">${invoiceLang === 'ar' ? 'تصدير للطباعة / حفظ كـ PDF' : 'Print / Save as PDF Copy'}</div>
                                      <div class="text-[10px] text-slate-400">${invoiceLang === 'ar' ? 'احفظ الملف كـ PDF ثم ارفعه يدوياً لأي خدمة سحابية' : 'Save PDF to your device for cloud or email sharing'}</div>
                                    </div>
                                  </button>
                                  <button onclick="window.print(); setTimeout(() => window.open('https://api.whatsapp.com', '_blank'), 1000);" class="w-full flex items-center gap-2.5 px-3 py-2.5 hover:bg-emerald-600/20 text-slate-200 hover:text-emerald-400 rounded-xl transition cursor-pointer text-left rtl:text-right">
                                    <span class="text-base">💬</span>
                                    <div>
                                      <div class="font-bold text-xs">WhatsApp</div>
                                      <div class="text-[10px] text-slate-400">${invoiceLang === 'ar' ? 'حفظ كـ PDF وإرفاقه في محادثة واتساب' : 'Save as PDF to attach in WhatsApp'}</div>
                                    </div>
                                  </button>
                                </div>
                              </div>
                              <button onclick="window.print()" class="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer flex items-center gap-1.5 transition active:scale-95">
                                <span>🖨️</span>
                                <span>${invoiceLang === 'ar' ? 'طباعة / حفظ PDF' : 'Print / Save as PDF'}</span>
                              </button>
                            </div>
                          </div>
                          ${printElem.innerHTML}
                        </div>

                        {/* Floating Sticky Close Button */}
                        <div class="no-print fixed bottom-6 right-6 z-50">
                          <button onclick="window.close()" class="px-5 py-3 bg-slate-900/90 hover:bg-slate-950 text-white font-black text-xs rounded-2xl shadow-2xl border border-slate-700 flex items-center gap-2 backdrop-blur-md cursor-pointer transition active:scale-95">
                            <span>✕</span>
                            <span>${invoiceLang === 'ar' ? 'إغلاق المستند' : 'Close Document'}</span>
                          </button>
                        </div>

                        <script>
                          window.addEventListener('keydown', function(e) {
                            if (e.key === 'Escape') {
                              window.close();
                            }
                          });
                        </script>
                      </body>
                    </html>
                  `);
                  docWin.document.close();
                }
              }}
              className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[10px] font-bold uppercase tracking-widest transition flex items-center gap-1.5 cursor-pointer shadow-md"
            >
              <FileText className="w-3.5 h-3.5 text-white" />
              <span>View Document</span>
            </button>

            {/* Share Document Button */}
            <button
              type="button"
              onClick={() => {
                if (!activePrintRecord) return;
                const refCode = activePrintRecord.id ? activePrintRecord.id.substring(0, 8).toUpperCase() : 'TEMP';
                setShareModalConfig({
                  isOpen: true,
                  title: `${invoiceLang === 'ar' ? 'فاتورة حساب' : 'Official Invoice'} #${refCode}`,
                  documentType: 'invoice',
                  clientName: activePrintRecord.clientName,
                  refCode: refCode,
                  shareUrl: `${window.location.origin}/invoice/${activePrintRecord.id || ''}`
                });
              }}
              className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-[10px] font-bold uppercase tracking-widest transition flex items-center gap-1.5 cursor-pointer shadow-md active:scale-95"
            >
              <Share2 className="w-3.5 h-3.5 text-white" />
              <span>{invoiceLang === 'ar' ? 'مشاركة المستند' : 'Share Document'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  )}

      {/* DIGITAL SIGNATURE DRAWING MODAL */}
      {showSignDialog && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-[90] animate-fade-in no-print">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 flex items-center justify-center">
                  <PenTool className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 uppercase tracking-tight">
                    {signDialogParty === 'issuer'
                      ? (isAr ? 'توقيع واعتماد مندوب / إدارة وينجي' : 'Wingi Operations / Collector Signature')
                      : (isAr ? 'توقيع واعتماد العميل / المستلم' : 'Client / Payer Authorized Signature')}
                  </h3>
                  <p className="text-[10px] text-slate-400 font-medium">
                    {isAr ? 'ارسم التوقيع أدناه لتضمينه تلقائياً على الفاتورة' : 'Draw signature below using finger or mouse to embed on invoice'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSignDialog(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <SignaturePad
              value={tempSignature}
              onChange={(sig) => setTempSignature(sig)}
              signeeName={tempSignerName}
              onSigneeNameChange={(name) => setTempSignerName(name)}
              placeholder={
                signDialogParty === 'issuer'
                  ? (isAr ? 'ارسم توقيع المندوب / الإدارة هنا' : 'Draw Issuer / Collector signature here')
                  : (isAr ? 'ارسم توقيع ممثل العميل هنا' : 'Draw Client Signatory signature here')
              }
              signeePlaceholder={
                signDialogParty === 'issuer'
                  ? (isAr ? 'اسم الموقع (مثال: أحمد المنصوري - العمليات)' : 'Signer Name (e.g. Tariq Al Mansoori - Operations)')
                  : (isAr ? 'اسم المستلم المفوض (مثال: مدير المطعم / المحاسب)' : 'Client Signer Name (e.g. Branch General Manager)')
              }
            />

            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  if (signDialogParty === 'issuer') {
                    setInvoiceIssuerSig(undefined);
                  } else {
                    setInvoiceClientSig(undefined);
                  }
                  setShowSignDialog(false);
                }}
                className="w-full sm:w-auto px-4 py-2 bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-700 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1 cursor-pointer"
              >
                <Eraser className="w-3.5 h-3.5" />
                <span>{isAr ? 'مسح التوقيع وإبقاؤه فارغاً' : 'Clear & Keep Empty'}</span>
              </button>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setShowSignDialog(false)}
                  className="flex-1 sm:flex-none px-4 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold transition hover:bg-slate-50 cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (signDialogParty === 'issuer') {
                      setInvoiceIssuerSig(tempSignature);
                      setInvoiceIssuerSigner(tempSignerName);
                    } else {
                      setInvoiceClientSig(tempSignature);
                      setInvoiceClientSigner(tempSignerName);
                    }
                    setSignatureMode('digital');
                    setShowSignDialog(false);
                  }}
                  className="flex-1 sm:flex-none px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-md cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{isAr ? 'تطبيق التوقيع على الفاتورة' : 'Apply to Invoice'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* FLOATING IN-APP ALERTS */}
      {alertMessage && (
        <div className={`fixed bottom-5 right-5 z-[70] flex items-center gap-2.5 px-4 py-3 rounded-xl border shadow-lg animate-fade-in text-xs font-semibold ${
          alertMessage.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 
          alertMessage.type === 'error' ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-slate-900 border-slate-800 text-white'
        }`}>
          {alertMessage.text}
        </div>
      )}

      {/* AUTO-GENERATE INVOICES MODAL BY BILLING PERIOD INTERVAL */}
      {showAutoGenModal && (() => {
        const activeClients = clients.filter(c => c.status === 'active');
        const matchedClients = activeClients.filter(c => {
          if (autoGenBracket === 'all') return true;
          return matchesBillingPeriodBracket(autoGenBracket, {
            paymentDuePeriod: c.paymentDuePeriod,
            paymentDueDayStart: c.paymentDueDayStart,
            paymentDueDayEnd: c.paymentDueDayEnd
          });
        });

        const parsedTargetDate = new Date(autoGenPeriod);
        let coveredCount = 0;
        let alreadyInvoicedCount = 0;
        let readyToBillCount = 0;
        let estimatedTotal = 0;

        matchedClients.forEach(c => {
          const skipCheck = shouldSkipMonthlyInvoiceForClient(c, parsedTargetDate);
          if (skipCheck.shouldSkip) {
            coveredCount++;
            return;
          }
          const alreadyExists = billingRecords.some(r => r.clientId === c.id && r.billingPeriod?.trim().toLowerCase() === autoGenPeriod.trim().toLowerCase());
          if (alreadyExists) {
            alreadyInvoicedCount++;
            return;
          }
          readyToBillCount++;
          const freq = parseInt(c.frequency, 10) || 1;
          estimatedTotal += (c.pricePerClean || 0) * freq;
        });

        const currMonthName = new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
        const nextMonthDate = new Date();
        nextMonthDate.setMonth(nextMonthDate.getMonth() + 1);
        const nextMonthName = nextMonthDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
        const prevMonthDate = new Date();
        prevMonthDate.setMonth(prevMonthDate.getMonth() - 1);
        const prevMonthName = prevMonthDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

        return (
          <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4 overflow-y-auto animate-fade-in no-print">
            <div className="bg-white rounded-3xl w-full max-w-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col my-auto max-h-[92vh]">
              {/* Header */}
              <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-indigo-600/30 text-indigo-400 flex items-center justify-center border border-indigo-500/40">
                    <Sparkles className="w-4 h-4 text-indigo-400" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black uppercase tracking-wide">
                      {isAr ? 'إنشاء الفواتير التلقائية حسب فترة الفوترة' : 'Auto-Generate Invoices by Billing Interval'}
                    </h3>
                    <p className="text-[10px] text-slate-400 font-medium">
                      {isAr ? 'اختر شهر الفوترة وفترة الأيام المطلوبة لتوليد فواتير العملاء' : 'Select target billing month and interval (1-4, 5-10, 11-15, 16-20, 21-25, 26-31)'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAutoGenModal(false)}
                  className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Body */}
              <div className="p-6 overflow-y-auto space-y-4 text-xs">
                {/* 1. Target Billing Month */}
                <div>
                  <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1.5">
                    {isAr ? '📅 شهر الفوترة المستهدف:' : '📅 Target Billing Month:'}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={autoGenPeriod}
                      onChange={(e) => setAutoGenPeriod(e.target.value)}
                      placeholder="e.g. May 2026"
                      className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 font-bold text-slate-800 text-xs focus:outline-none focus:bg-white focus:ring-1 focus:ring-indigo-600"
                    />
                    <div className="flex items-center gap-1">
                      {[prevMonthName, currMonthName, nextMonthName].map(pName => (
                        <button
                          key={pName}
                          type="button"
                          onClick={() => setAutoGenPeriod(pName)}
                          className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold transition cursor-pointer border ${
                            autoGenPeriod === pName
                              ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {pName}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* 2. Billing Period Interval Selector (1-4, 5-10, 11-15, 16-20, 21-25, 26-31, all) */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-[10px] font-black text-indigo-950 uppercase tracking-wider">
                      {isAr ? '⏱️ فترة الفوترة المحددة (أيام الشهر):' : '⏱️ Billing Period Interval (Days of Month):'}
                    </label>
                    <span className="text-[9px] font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-200">
                      {matchedClients.length} {isAr ? 'عميل نشط بالفترة' : 'Active Subscriptions'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {/* All Periods Option */}
                    <button
                      type="button"
                      onClick={() => setAutoGenBracket('all')}
                      className={`p-2.5 rounded-xl border text-left transition cursor-pointer flex flex-col justify-between ${
                        autoGenBracket === 'all'
                          ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm ring-2 ring-indigo-300'
                          : 'bg-white border-slate-200 text-slate-800 hover:border-indigo-300 hover:bg-indigo-50/20'
                      }`}
                    >
                      <span className="font-extrabold text-xs block truncate">
                        {isAr ? 'جميع الفترات' : 'All Intervals'}
                      </span>
                      <div className="flex items-center justify-between mt-1 text-[9px] font-mono">
                        <span className={autoGenBracket === 'all' ? 'text-indigo-100' : 'text-slate-400'}>
                          {isAr ? 'الأيام ١ - ٣١' : 'Days 1-31'}
                        </span>
                        <span className={`px-1.5 py-0.5 rounded-full font-bold ${
                          autoGenBracket === 'all' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                        }`}>
                          {activeClients.length}
                        </span>
                      </div>
                    </button>

                    {/* The 6 Standard Intervals */}
                    {DEFAULT_PAYMENT_PERIODS.map(bracket => {
                      const isSelected = autoGenBracket === bracket.id;
                      const countInBracket = activeClients.filter(c => matchesBillingPeriodBracket(bracket.id, {
                        paymentDuePeriod: c.paymentDuePeriod,
                        paymentDueDayStart: c.paymentDueDayStart,
                        paymentDueDayEnd: c.paymentDueDayEnd
                      })).length;

                      return (
                        <button
                          key={bracket.id}
                          type="button"
                          onClick={() => setAutoGenBracket(bracket.id)}
                          className={`p-2.5 rounded-xl border text-left transition cursor-pointer flex flex-col justify-between ${
                            isSelected
                              ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm ring-2 ring-indigo-300'
                              : 'bg-white border-slate-200 text-slate-800 hover:border-indigo-300 hover:bg-indigo-50/20'
                          }`}
                        >
                          <span className="font-extrabold text-xs block truncate">
                            {isAr ? bracket.nameAr : bracket.nameEn}
                          </span>
                          <div className="flex items-center justify-between mt-1 text-[9px] font-mono">
                            <span className={isSelected ? 'text-indigo-100' : 'text-slate-400'}>
                              {isAr ? `أيام ${bracket.dayStart}-${bracket.dayEnd}` : `Days ${bracket.dayStart}-${bracket.dayEnd}`}
                            </span>
                            <span className={`px-1.5 py-0.5 rounded-full font-bold ${
                              isSelected ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                            }`}>
                              {countInBracket}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Live Metrics Summary Banner */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-slate-50 p-3.5 rounded-2xl border border-slate-200 text-center">
                  <div className="bg-white p-2 rounded-xl border border-slate-200 shadow-2xs">
                    <span className="block text-[8.5px] font-bold text-slate-400 uppercase">
                      {isAr ? 'العملاء بالفترة' : 'Matched In Interval'}
                    </span>
                    <span className="text-sm font-black font-mono text-slate-800">
                      {matchedClients.length}
                    </span>
                  </div>

                  <div className="bg-white p-2 rounded-xl border border-slate-200 shadow-2xs">
                    <span className="block text-[8.5px] font-bold text-emerald-600 uppercase">
                      {isAr ? 'مفوترة مسبقاً' : 'Already Invoiced'}
                    </span>
                    <span className="text-sm font-black font-mono text-emerald-600">
                      {alreadyInvoicedCount}
                    </span>
                  </div>

                  <div className="bg-white p-2 rounded-xl border border-slate-200 shadow-2xs">
                    <span className="block text-[8.5px] font-bold text-amber-600 uppercase">
                      {isAr ? 'مستثناة (مقدم)' : 'Prepaid (Skipped)'}
                    </span>
                    <span className="text-sm font-black font-mono text-amber-600">
                      {coveredCount}
                    </span>
                  </div>

                  <div className="bg-white p-2 rounded-xl border border-indigo-200 shadow-2xs bg-indigo-50/30">
                    <span className="block text-[8.5px] font-bold text-indigo-700 uppercase">
                      {isAr ? 'جاهزة للتوليد' : 'Ready to Bill'}
                    </span>
                    <span className="text-sm font-black font-mono text-indigo-700">
                      {readyToBillCount}
                    </span>
                  </div>
                </div>

                {/* Total Face Value Banner */}
                <div className="flex items-center justify-between bg-indigo-900 text-white px-4 py-2.5 rounded-xl shadow-xs">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-200 block">
                      {isAr ? 'إجمالي قيمة الفواتير المتوقعة (شامل الضريبة 5%):' : 'Estimated Batch Gross Revenue (5% VAT Included):'}
                    </span>
                    <span className="text-[9px] text-indigo-300">
                      {isAr ? 'يتم احتساب وتوزيع ضريبة القيمة المضافة آلياً على كل فاتورة' : 'Automatic 5% UAE VAT breakdown applied to all generated records'}
                    </span>
                  </div>
                  <div className="text-right font-mono font-black text-sm">
                    {estimatedTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
                  </div>
                </div>

                {/* 4. Client Preview Scrollable List */}
                <div className="space-y-1.5">
                  <span className="block text-[10px] font-black text-slate-500 uppercase tracking-wider">
                    {isAr ? 'قائمة العملاء المشمولين في هذا النطاق:' : 'Preview of Included Clients in Selected Bracket:'}
                  </span>
                  <div className="max-h-44 overflow-y-auto space-y-1 bg-slate-50 p-2 rounded-xl border border-slate-200">
                    {matchedClients.length === 0 ? (
                      <p className="text-center text-slate-400 py-3 text-xs italic">
                        {isAr ? 'لا يوجد عملاء يطابقون هذه الفترة' : 'No clients match this interval'}
                      </p>
                    ) : (
                      matchedClients.map(c => {
                        const isPrepaidCovered = shouldSkipMonthlyInvoiceForClient(c, parsedTargetDate).shouldSkip;
                        const isAlreadyBilled = billingRecords.some(r => r.clientId === c.id && r.billingPeriod?.trim().toLowerCase() === autoGenPeriod.trim().toLowerCase());
                        const freq = parseInt(c.frequency, 10) || 1;
                        const price = (c.pricePerClean || 0) * freq;

                        return (
                          <div
                            key={c.id}
                            className="flex items-center justify-between p-2 bg-white rounded-lg border border-slate-200 text-xs"
                          >
                            <div>
                              <span className="font-bold text-slate-900 block truncate max-w-[240px]">
                                {c.name}
                              </span>
                              <span className="text-[9px] font-mono text-slate-400">
                                {c.paymentDuePeriod ? `Period: ${c.paymentDuePeriod}` : (c.paymentDueDayEnd ? `Day ${c.paymentDueDayEnd}` : 'Standard 10th')}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold text-slate-800 text-[11px]">
                                {price} AED
                              </span>
                              {isPrepaidCovered ? (
                                <span className="px-2 py-0.5 rounded-full text-[8.5px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                                  {isAr ? 'دفعة مقدمة' : 'Prepaid Skip'}
                                </span>
                              ) : isAlreadyBilled ? (
                                <span className="px-2 py-0.5 rounded-full text-[8.5px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                  {isAr ? 'مفوتر مسبقاً' : 'Invoiced ✓'}
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full text-[8.5px] font-bold bg-indigo-100 text-indigo-800 border border-indigo-200">
                                  {isAr ? 'جاهز للفوترة' : 'Ready'}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowAutoGenModal(false)}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 transition cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>

                <button
                  type="button"
                  disabled={isAutoGenerating || readyToBillCount === 0}
                  onClick={() => executeBulkGenerateWithBracket(autoGenPeriod, autoGenBracket)}
                  className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer shadow-md disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>
                    {isAutoGenerating
                      ? (isAr ? 'جاري إنشاء الفواتير...' : 'Generating Invoices...')
                      : (isAr ? `تأكيد وإنشاء (${readyToBillCount} فاتورة)` : `Generate ${readyToBillCount} Invoices`)}
                  </span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* COLLECTING TEAM EXPORT & SETTLEMENT SUITE MODAL */}
      {showCollectorExportModal && (
        <CollectingTeamExporter
          clients={clients}
          billingRecords={billingRecords}
          onClose={() => {
            setShowCollectorExportModal(false);
            setCollectorExportSelectedIds([]);
          }}
          initialSelectedIds={collectorExportSelectedIds}
          onRefreshRecords={() => {
            // Triggered on settlement or status updates
          }}
        />
      )}

      {/* AL AIN MUNICIPALITY PRINTABLE CLIENT LOG BOOK MODAL */}
      {showMunicipalLogBookModal && (
        <MunicipalLogBookModal
          clients={clients}
          initialClientId={logBookInitialClientId}
          onClose={() => {
            setShowMunicipalLogBookModal(false);
            setLogBookInitialClientId(undefined);
          }}
          language={language as 'ar' | 'en'}
        />
      )}

      {/* Upfront Payment Recording Modal */}
      {showUpfrontPaymentModal && (
        <RecordUpfrontPaymentModal
          isOpen={showUpfrontPaymentModal}
          onClose={() => {
            setShowUpfrontPaymentModal(false);
            setUpfrontModalClient(null);
          }}
          clients={clients}
          initialClient={upfrontModalClient}
        />
      )}

      {/* Document Share Modal */}
      {shareModalConfig && (
        <DocumentShareModal
          isOpen={shareModalConfig.isOpen}
          onClose={() => setShareModalConfig(null)}
          title={shareModalConfig.title}
          documentType={shareModalConfig.documentType}
          clientName={shareModalConfig.clientName}
          refCode={shareModalConfig.refCode}
          shareUrl={shareModalConfig.shareUrl}
          language={invoiceLang}
          elementId="invoice-print-area"
        />
      )}

      {/* UNREGISTERED / AD-HOC CLIENT INVOICE GENERATOR MODAL */}
      {showUnregisteredInvoiceModal && (
        <UnregisteredInvoiceModal
          isOpen={showUnregisteredInvoiceModal}
          onClose={() => setShowUnregisteredInvoiceModal(false)}
          onCreated={(createdRecord, printAsPaid) => {
            setActivePrintRecord(createdRecord);
            setInvoiceViewMode(printAsPaid ? 'collection_receipt' : 'client');
            setShowInvoicePrintModal(true);
          }}
        />
      )}

      {/* INVOICE HISTORY & AUDIT MODAL */}
      {showInvoiceHistoryModal && (
        <InvoiceHistoryModal
          isOpen={showInvoiceHistoryModal}
          onClose={() => {
            setShowInvoiceHistoryModal(false);
            setHistoryModalRecord(null);
          }}
          record={historyModalRecord}
          onOpenInvoicePreview={(rec) => {
            setActivePrintRecord(rec);
            setInvoiceViewMode('client');
            setShowInvoicePrintModal(true);
          }}
        />
      )}

    </div>
  );
}
