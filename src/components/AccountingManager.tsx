import React, { useState, useEffect, useMemo } from 'react';
import { db, collection, addDoc, updateDoc, doc, deleteDoc, onSnapshot, query, limit, isValidSignatureDataUrl } from '../firebase';
import { Client, BillingRecord, BillingStatus, ExtraService, InvoiceHistoryEntry, FranchiseInvoiceBranchItem, ServiceLog, ServiceRequest, UserProfile } from '../types';
import { DollarSign, Search, Calendar, Plus, Trash2, CheckCircle2, AlertTriangle, Clock, CreditCard, Sparkles, Receipt, RefreshCw, FileText, Download, X, Check, MessageSquare, MessageCircle, Upload, Folder, FolderArchive, Edit3, ArrowLeft, BarChart3, Filter, CheckSquare, Layers, PieChart, ExternalLink, ArrowRight, CornerUpLeft, ShieldCheck, ChevronRight, Printer, Truck, Users, PenTool, Eraser, Save, ChevronDown, ArrowUp, ArrowDown, ArrowUpDown, Share2, UserPlus, History, Building2 } from 'lucide-react';
import WingiLogo from './WingiLogo';
import { WingiInlineLoader } from './WingiLoader';
import SaveActionButton, { AnimatedCheckmark } from './SaveActionButton';
import LiquidGlassSearch from './LiquidGlassSearch';
import OriginAwareMenu, { OriginAwareMenuItem } from './OriginAwareMenu';
import { showAppToast, markSaveActionFailure } from '../utils/appToast';
import OfficialInvoiceSheet from './OfficialInvoiceSheet';
import SearchableClientSelect from './SearchableClientSelect';
import ClientStatementReport from './ClientStatementReport';
import CollectingTeamExporter from './CollectingTeamExporter';
import SignaturePad from './SignaturePad';
import { MunicipalLogBookModal } from './MunicipalLogBookModal';
import DocumentShareModal from './DocumentShareModal';
import UnregisteredInvoiceModal from './UnregisteredInvoiceModal';
import FranchiseConsolidatedInvoiceModal from './FranchiseConsolidatedInvoiceModal';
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
  getBillingPeriodForDay,
  getClientInvoiceScheduleForMonth,
  getExpectedMonthlyCashRevenue
} from '../utils/paymentScheduleUtils';
import RecordUpfrontPaymentModal from './RecordUpfrontPaymentModal';
import { calculateClientBalance, shouldSkipMonthlyInvoiceForClient, calculateAgedReceivables, generateWhatsAppDebtDemandNotice } from '../utils/clientBalanceUtils';
import {
  buildDetailedInvoiceBreakdown,
  getPendingCarryForwardInvoices,
  getPendingExtraVisitsForClient,
} from '../utils/invoiceRolloverUtils';
import { formatFrequencyLabel } from '../utils/scheduleEngine';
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
  const [showFranchiseInvoiceModal, setShowFranchiseInvoiceModal] = useState(false);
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
  const [billUnderParentCompany, setBillUnderParentCompany] = useState<boolean>(true);
  const [isSubmittingInvoice, setIsSubmittingInvoice] = useState(false);

  // Create state for Record Payment Modal
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showUpfrontPaymentModal, setShowUpfrontPaymentModal] = useState(false);
  const [upfrontModalClient, setUpfrontModalClient] = useState<Client | null>(null);
  const [activeRecord, setActiveRecord] = useState<BillingRecord | null>(null);
  const [paidDate, setPaidDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [amountPaid, setAmountPaid] = useState<number>(0);
  const [partialPaymentReason, setPartialPaymentReason] = useState<string>('');
  const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);

  // Extra visits & emergency service requests synced for automatic invoice rollover
  const [extraServices, setExtraServices] = useState<ExtraService[]>([]);
  const [serviceRequests, setServiceRequests] = useState<ServiceRequest[]>([]);
  const [selectedCarryForwardIds, setSelectedCarryForwardIds] = useState<string[]>([]);
  const [selectedExtraVisitIds, setSelectedExtraVisitIds] = useState<string[]>([]);

  useEffect(() => {
    const unsubExtra = onSnapshot(
      query(collection(db, 'extra_services'), limit(300)),
      (snap: any) => {
        const list: ExtraService[] = snap.docs.map((d: any) => ({
          id: d.id,
          ...(d.data() as Omit<ExtraService, 'id'>),
        }));
        setExtraServices(list);
      },
      (err: any) => console.warn('extra_services listener error in AccountingManager:', err)
    );

    const unsubReq = onSnapshot(
      query(collection(db, 'service_requests'), limit(300)),
      (snap: any) => {
        const list: ServiceRequest[] = snap.docs.map((d: any) => ({
          id: d.id,
          ...(d.data() as Omit<ServiceRequest, 'id'>),
        }));
        setServiceRequests(list);
      },
      (err: any) => console.warn('service_requests listener error in AccountingManager:', err)
    );

    return () => {
      unsubExtra();
      unsubReq();
    };
  }, []);

  const pendingCarryForwards = useMemo(() => {
    if (!selectedClientId) return [];
    return getPendingCarryForwardInvoices(selectedClientId, billingRecords);
  }, [selectedClientId, billingRecords]);

  const pendingExtraVisits = useMemo(() => {
    if (!selectedClientId) return [];
    return getPendingExtraVisitsForClient(selectedClientId, extraServices, serviceRequests, invoicePaysVat);
  }, [selectedClientId, extraServices, serviceRequests, invoicePaysVat]);

  const createModalBreakdown = useMemo(() => {
    const pickedClient = clients.find((c) => c.id === selectedClientId) || null;
    const chosenCarry = pendingCarryForwards.filter((cf) => selectedCarryForwardIds.includes(cf.invoiceId));
    const chosenExtras = pendingExtraVisits.filter((ex) => selectedExtraVisitIds.includes(`${ex.source}_${ex.id}`));
    const baseDesc = pickedClient
      ? `${pickedClient.serviceType || 'Grease Trap Cleaning'} (${formatFrequencyLabel(pickedClient.frequency, isAr ? 'ar' : 'en')}) — ${billingPeriod}`
      : `Service — ${billingPeriod}`;
    return buildDetailedInvoiceBreakdown({
      client: pickedClient,
      baseAmountInclVat: Number(amountDue) || 0,
      baseDescription: baseDesc,
      baseDescriptionAr: pickedClient
        ? `خدمة ${pickedClient.serviceType || 'تنظيف مصائد الدهون'} (${formatFrequencyLabel(pickedClient.frequency, 'ar')}) — ${billingPeriod}`
        : `الخدمة — ${billingPeriod}`,
      baseReason: `Scheduled contract billing (${billingPeriod})`,
      billingPeriod,
      paysVat: invoicePaysVat,
      carryForwardItems: chosenCarry,
      extraVisitItems: chosenExtras,
    });
  }, [selectedClientId, clients, amountDue, billingPeriod, invoicePaysVat, pendingCarryForwards, pendingExtraVisits, selectedCarryForwardIds, selectedExtraVisitIds, isAr]);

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
    const validClientSig = isValidSignatureDataUrl(record.clientSignature) ? record.clientSignature : undefined;
    const validIssuerSig = isValidSignatureDataUrl(record.issuerSignature) ? record.issuerSignature : undefined;
    setInvoiceClientSig(validClientSig);
    setInvoiceClientSigner(record.clientSignerName || matchedClient?.nameAr || matchedClient?.name || record.clientName || '');
    setInvoiceIssuerSig(validIssuerSig);
    setInvoiceIssuerSigner(record.issuerSignerName || record.dispatchedToCollector || (isAr ? 'مندوب العمليات والتحصيل المعتمد' : 'Authorized Treasury / Operations Officer'));
    setSignatureMode(record.signatureType || (validClientSig || validIssuerSig ? 'digital' : 'physical'));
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
    showAppToast(text, type);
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

      setIsSavingEdit(false);
      triggerAlert('Invoice document updated successfully in cloud ledger.', 'success');
      await new Promise((r) => setTimeout(r, 700));
      setShowEditModal(false);
      setEditingRecord(null);
    } catch (err) {
      console.error('Error updating invoice:', err);
      triggerAlert('Failed to save invoice updates.', 'error');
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
    const recordsToDelete = billingRecords.filter(r => Boolean(r.id && ids.includes(r.id)));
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

      const schedule = getClientInvoiceScheduleForMonth(client, new Date());
      if (!isClientPrepaid && schedule.cycleMonths <= 1) {
        // For monthly / per-service Postpaid: Gather completed services done for this client
        const clientDoneLogs = (serviceLogs || []).filter(
          s => (s.clientId === client.id || (client.name && s.clientName && s.clientName.toLowerCase().includes(client.name.toLowerCase()))) && s.status === 'done'
        );
        if (clientDoneLogs.length > 0) {
          const totalServiceAmt = clientDoneLogs.length * (client.pricePerClean || 150);
          setAmountDue(totalServiceAmt);
          const datesList = clientDoneLogs.slice(-4).map(l => l.originalDate).join(', ');
          setInvoiceNotes(`Consolidated Monthly Invoice (${clientDoneLogs.length} completed services). Executed on: ${datesList}. Rate: ${client.pricePerClean || 150} AED/visit.`);
        } else {
          setAmountDue(schedule.cycleAmount);
          setInvoiceNotes('Monthly Consolidated Maintenance Services.');
        }
      } else {
        // For Prepaid or Multi-Month Payment Plans (Quarterly / 6-Month / Yearly):
        setAmountDue(schedule.cycleAmount);
        setInvoiceNotes(
          client.paidThroughDate && schedule.isCoveredPrepaid
            ? `Prepaid client covered through ${client.paidThroughDate}. Top-up / advance renewal invoice (${schedule.cycleLabelEn}).`
            : schedule.cycleMonths > 1
              ? `${schedule.cycleLabelEn} Invoice — Cycle: ${schedule.periodRangeLabel}. (${schedule.monthlyBaseAmount.toLocaleString()} AED/mo × ${schedule.cycleMonths} mo)`
              : 'Advance Prepaid Invoice / Credit Deposit.'
        );
      }

      const isClientTaxable = Boolean(client.vatNumber && client.vatNumber.trim() && client.paysVat !== false);
      setInvoicePaysVat(isClientTaxable);
      setBillUnderParentCompany(Boolean(client.isFranchise && client.franchiseName && client.billingResponsible === 'franchise_level'));

      // Auto-select partially paid previous invoices & all pending extra/emergency visits
      const cfList = getPendingCarryForwardInvoices(clientId, billingRecords);
      setSelectedCarryForwardIds(cfList.filter((cf) => cf.isPartiallyPaid).map((cf) => cf.invoiceId));
      const exList = getPendingExtraVisitsForClient(clientId, extraServices, serviceRequests, isClientTaxable);
      setSelectedExtraVisitIds(exList.map((ex) => `${ex.source}_${ex.id}`));
    } else {
      setSelectedCarryForwardIds([]);
      setSelectedExtraVisitIds([]);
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
      
      const todayStr = new Date().toISOString().split('T')[0];
      const initialStatus: BillingStatus = dueDate < todayStr ? 'late' : 'unpaid';

      const breakdown = createModalBreakdown;
      const totalDueNum = breakdown.grandTotalDue > 0 ? breakdown.grandTotalDue : Number(amountDue);
      const origDueNum = breakdown.currentNetExclVat;
      const vatDueNum = breakdown.currentVatAmount;
      const useParentBilling = Boolean(client.isFranchise && client.franchiseName?.trim() && billUnderParentCompany);
      const parentName = (client.franchiseName || '').trim();
      const parentId = (client.franchiseId || `FRN-${parentName.replace(/[^a-zA-Z0-9]/g, '').substring(0, 6).toUpperCase() || 'GRP'}`).trim();

      const branchLineItem: FranchiseInvoiceBranchItem | undefined = useParentBilling
        ? {
            clientId: client.id || selectedClientId,
            branchName: client.branchName || client.name,
            clientName: client.name,
            nameAr: client.nameAr || '',
            location: client.location || '',
            phone: client.phone || '',
            vatNumber: client.vatNumber || '',
            serviceType: client.serviceType || 'GTC',
            frequency: formatFrequencyLabel(client.frequency, isAr ? 'ar' : 'en'),
            billingPeriod,
            netAmountExclVat: origDueNum,
            vatAmount: vatDueNum,
            totalAmountInclVat: breakdown.currentTotalInclVat,
            serviceDescription: `${client.serviceType || 'GTC'} (${formatFrequencyLabel(client.frequency, isAr ? 'ar' : 'en')})`,
          }
        : undefined;

      const autoDetailLines: string[] = [];
      if (breakdown.carriedForwardAmount > 0) {
        autoDetailLines.push(`Carried-forward balance: AED ${breakdown.carriedForwardAmount.toFixed(2)} (no VAT re-charged).`);
      }
      if (breakdown.extraChargesTotal > 0) {
        autoDetailLines.push(`Extra/emergency visits added: AED ${breakdown.extraChargesTotal.toFixed(2)} (incl. VAT).`);
      }
      const combinedNotes = [invoiceNotes.trim(), ...autoDetailLines].filter(Boolean).join('\n');

      const recordPayload = useParentBilling && branchLineItem
        ? {
            clientId: parentId,
            clientName: parentName,
            amountDue: totalDueNum,
            amountPaid: 0,
            dueDate,
            invoiceDate: todayStr,
            status: initialStatus,
            paymentType,
            billingPeriod,
            paysVat: invoicePaysVat,
            isTaxIncluded: invoicePaysVat,
            showCompanyTrn: invoicePaysVat,
            vatAmount: vatDueNum,
            netAmountExclTax: origDueNum,
            totalAmountExclVat: origDueNum,
            clientTrn: (client.vatNumber || '').trim(),
            clientPhone: (client.phone || '').trim(),
            serviceName: isAr ? 'فاتورة ضريبية' : 'Tax Invoice',
            serviceDescription: `${branchLineItem.branchName}: ${branchLineItem.serviceType}`,
            isFranchiseInvoice: true,
            franchiseId: parentId,
            franchiseName: parentName,
            franchiseBranches: [branchLineItem],
            lineItems: breakdown.lineItems,
            carriedForwardAmount: breakdown.carriedForwardAmount,
            carriedForwardFromInvoiceIds: breakdown.carriedForwardFromInvoiceIds,
            extraChargesTotal: breakdown.extraChargesTotal,
            includedExtraServiceIds: breakdown.includedExtraServiceIds,
            includedServiceRequestIds: breakdown.includedServiceRequestIds,
            ...(combinedNotes ? { notes: combinedNotes } : {}),
            createdAt: new Date().toISOString()
          }
        : {
            clientId: selectedClientId,
            clientName: client.name,
            amountDue: totalDueNum,
            amountPaid: 0,
            dueDate,
            invoiceDate: todayStr,
            status: initialStatus,
            paymentType,
            billingPeriod,
            paysVat: invoicePaysVat,
            isTaxIncluded: invoicePaysVat,
            showCompanyTrn: invoicePaysVat,
            vatAmount: vatDueNum,
            netAmountExclTax: origDueNum,
            totalAmountExclVat: origDueNum,
            serviceName: `${client.serviceType || 'Grease Trap Cleaning'} (${billingPeriod})`,
            lineItems: breakdown.lineItems,
            carriedForwardAmount: breakdown.carriedForwardAmount,
            carriedForwardFromInvoiceIds: breakdown.carriedForwardFromInvoiceIds,
            extraChargesTotal: breakdown.extraChargesTotal,
            includedExtraServiceIds: breakdown.includedExtraServiceIds,
            includedServiceRequestIds: breakdown.includedServiceRequestIds,
            notes: combinedNotes,
            createdAt: new Date().toISOString()
          };

      const docRef = await addDoc(recordsCol, recordPayload);
      const createdRecord: BillingRecord = {
        id: docRef.id,
        ...recordPayload
      };
      const newInvoiceRef = formatInvoiceRef(createdRecord);
      const nowIso = new Date().toISOString();

      // Mark rolled-over source invoices so they are never carried forward twice
      for (const oldInvId of breakdown.carriedForwardFromInvoiceIds) {
        try {
          const oldRec = billingRecords.find((r) => r.id === oldInvId);
          await updateDoc(doc(db, 'billing_records', oldInvId), {
            carriedForwardToInvoiceId: docRef.id,
            carriedForwardToInvoiceRef: newInvoiceRef,
            carriedForwardAt: nowIso,
            notes: `${oldRec?.notes || ''}\nOutstanding balance carried forward to Invoice #${newInvoiceRef} (${billingPeriod}).`.trim(),
          });
        } catch (linkErr) {
          console.warn('Could not link carried-forward source invoice:', linkErr);
        }
      }

      // Mark included extra_services as invoiced on this invoice
      for (const extraId of breakdown.includedExtraServiceIds) {
        try {
          await updateDoc(doc(db, 'extra_services', extraId), {
            status: 'invoiced',
            invoiceIssued: true,
            invoiceId: docRef.id,
            invoiceRef: newInvoiceRef,
          });
        } catch (linkErr) {
          console.warn('Could not link extra_service to invoice:', linkErr);
        }
      }

      // Mark included emergency/extra service_requests as billed on this invoice
      for (const reqId of breakdown.includedServiceRequestIds) {
        try {
          await updateDoc(doc(db, 'service_requests', reqId), {
            addedToInvoiceId: docRef.id,
            addedToInvoiceRef: newInvoiceRef,
            billedOnNextInvoiceAt: nowIso,
          });
        } catch (linkErr) {
          console.warn('Could not link service_request to invoice:', linkErr);
        }
      }

      // Save initial creation event to persistent invoice history
      logInvoiceCreated(
        createdRecord,
        'Admin / Accounting',
        `Created detailed invoice for ${recordPayload.clientName} (Due: ${dueDate}, Total: ${totalDueNum} AED, Carry-forward: ${breakdown.carriedForwardAmount} AED, Extra/Emergency: ${breakdown.extraChargesTotal} AED)`
      ).catch(err => console.warn('History log create error:', err));

      setIsSubmittingInvoice(false);
      triggerAlert('Detailed client invoice generated successfully.', 'success');
      await new Promise((r) => setTimeout(r, 700));
      setShowCreateModal(false);
      setSelectedClientId('');
      setSelectedCarryForwardIds([]);
      setSelectedExtraVisitIds([]);
      setInvoiceNotes('');
    } catch (err) {
      console.error('Error creating invoice:', err);
      triggerAlert('Failed to generate client billing invoice.', 'error');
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
      let skippedNotDueCount = 0;
      let skippedExistingCount = 0;

      // Parse target month/year from targetPeriod (e.g. "May 2026")
      const parsedDate = new Date(targetPeriod);
      const targetYear = !isNaN(parsedDate.getTime()) ? parsedDate.getFullYear() : new Date().getFullYear();
      const targetMonthStr = !isNaN(parsedDate.getTime()) 
        ? String(parsedDate.getMonth() + 1).padStart(2, '0') 
        : String(new Date().getMonth() + 1).padStart(2, '0');

      const getBranchDueDate = (client: Client) => {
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
        return `${targetYear}-${targetMonthStr}-${String(safeDueDay).padStart(2, '0')}`;
      };

      const computeClientAmount = (client: Client) => {
        const isPostpaid = client.paymentTiming === 'postpaid';
        const schedule = getClientInvoiceScheduleForMonth(client, parsedDate);
        const clientDoneLogs = (serviceLogs || []).filter(
          s => (s.clientId === client.id || (client.name && s.clientName && s.clientName.toLowerCase().includes(client.name.toLowerCase()))) && s.status === 'done'
        );
        let calculatedMonthlyAmount = schedule.cycleAmount;
        let notes =
          schedule.cycleMonths > 1
            ? `${schedule.cycleLabelEn} Invoice — Cycle: ${schedule.periodRangeLabel} (${schedule.monthlyBaseAmount.toLocaleString()} AED/mo × ${schedule.cycleMonths} mo).`
            : `Period: ${targetPeriod}.`;
        if (isPostpaid && schedule.cycleMonths <= 1 && clientDoneLogs.length > 0) {
          calculatedMonthlyAmount = clientDoneLogs.length * (client.pricePerClean || 150);
          const datesList = clientDoneLogs.slice(-4).map(l => l.originalDate).join(', ');
          notes = `Monthly Invoice (${clientDoneLogs.length} completed services). Executed visits: ${datesList}. Rate: ${client.pricePerClean || 150} AED.`;
        }
        return { isPostpaid, calculatedMonthlyAmount, notes, clientDoneLogs, schedule };
      };

      // Partition into Parent-Company unified billing groups vs individual clients
      const unifiedFranchiseMap = new Map<string, { franchiseId: string; franchiseName: string; branches: Client[] }>();
      const individualClients: Client[] = [];

      for (const client of filteredClients) {
        if (client.isFranchise && client.billingResponsible === 'franchise_level' && (client.franchiseName || client.franchiseId)) {
          const fId = (client.franchiseId || '').trim();
          const fName = (client.franchiseName || client.name || '').trim();
          const gKey = fId ? `id:${fId.toLowerCase()}` : `name:${fName.toLowerCase()}`;
          const existingGroup = unifiedFranchiseMap.get(gKey);
          if (existingGroup) {
            existingGroup.branches.push(client);
            if (client.franchiseName?.trim()) existingGroup.franchiseName = client.franchiseName.trim();
          } else {
            unifiedFranchiseMap.set(gKey, {
              franchiseId: fId || `FRN-${fName.replace(/[^a-zA-Z0-9]/g, '').substring(0, 6).toUpperCase() || 'GRP'}`,
              franchiseName: fName,
              branches: [client],
            });
          }
        } else {
          individualClients.push(client);
        }
      }

      // A. Consolidated Parent Company Invoices (franchise_level)
      for (const group of unifiedFranchiseMap.values()) {
        const activeBranchesToBill: Client[] = [];
        for (const br of group.branches) {
          const sched = getClientInvoiceScheduleForMonth(br, parsedDate);
          if (sched.isCoveredPrepaid) {
            skippedPrepaidCount++;
          } else if (!sched.isDue) {
            skippedNotDueCount++;
          } else {
            activeBranchesToBill.push(br);
          }
        }
        if (activeBranchesToBill.length === 0) continue;

        const fIdLower = group.franchiseId.toLowerCase();
        const fNameLower = group.franchiseName.toLowerCase();
        const alreadyConsolidated = billingRecords.find(
          r =>
            r.isFranchiseInvoice &&
            r.billingPeriod?.trim().toLowerCase() === targetPeriod.trim().toLowerCase() &&
            ((r.franchiseId || '').trim().toLowerCase() === fIdLower ||
              (r.franchiseName || '').trim().toLowerCase() === fNameLower ||
              (r.clientId || '').trim().toLowerCase() === fIdLower)
        );
        if (alreadyConsolidated) {
          skippedExistingCount++;
          continue;
        }

        const primary = activeBranchesToBill[0];
        const paysVatGroup = activeBranchesToBill.some(b => b.paysVat !== false);
        const firstTrn = activeBranchesToBill.find(b => Boolean(b.vatNumber?.trim()))?.vatNumber?.trim() || '';
        const groupDueDate = getBranchDueDate(primary);
        const pType: 'prepaid' | 'postpaid' = primary.paymentTiming === 'postpaid' ? 'postpaid' : 'prepaid';

        const itemizedBranches: FranchiseInvoiceBranchItem[] = activeBranchesToBill.map((br) => {
          const { calculatedMonthlyAmount } = computeClientAmount(br);
          const brNet = paysVatGroup ? Math.round((calculatedMonthlyAmount / 1.05) * 100) / 100 : calculatedMonthlyAmount;
          const brVat = paysVatGroup ? Math.round((calculatedMonthlyAmount - brNet) * 100) / 100 : 0;
          const freqText = formatFrequencyLabel(br.frequency, isAr ? 'ar' : 'en');
          return {
            clientId: br.id || '',
            branchName: br.branchName || br.name,
            clientName: br.name,
            nameAr: br.nameAr || '',
            location: br.location || '',
            phone: br.phone || '',
            vatNumber: (br.vatNumber || firstTrn || '').trim(),
            serviceType: br.serviceType || 'GTC',
            frequency: freqText,
            billingPeriod: targetPeriod,
            unitPrice: Number(br.pricePerClean) || 0,
            netAmountExclVat: brNet,
            vatAmount: brVat,
            totalAmountInclVat: calculatedMonthlyAmount,
            serviceDescription: `${br.serviceType || 'GTC'} (${freqText})`,
          };
        });

        const totalGross = itemizedBranches.reduce((s, b) => s + (Number(b.totalAmountInclVat) || 0), 0);
        const totalNet = paysVatGroup ? Math.round((totalGross / 1.05) * 100) / 100 : totalGross;
        const totalVat = paysVatGroup ? Math.round((totalGross - totalNet) * 100) / 100 : 0;

        await addDoc(recordsCol, {
          clientId: group.franchiseId,
          clientName: group.franchiseName,
          amountDue: totalGross,
          amountPaid: 0,
          dueDate: groupDueDate,
          invoiceDate: new Date().toISOString().split('T')[0],
          status: 'unpaid' as BillingStatus,
          paymentType: pType,
          billingPeriod: targetPeriod,
          paysVat: paysVatGroup,
          isTaxIncluded: paysVatGroup,
          showCompanyTrn: paysVatGroup,
          vatAmount: totalVat,
          netAmountExclTax: totalNet,
          totalAmountExclVat: totalNet,
          clientTrn: firstTrn,
          clientPhone: primary.phone || '',
          serviceName: isAr ? 'فاتورة ضريبية' : 'Tax Invoice',
          serviceDescription: itemizedBranches.map(b => `${b.branchName}: ${b.serviceType}`).join(' | '),
          isFranchiseInvoice: true,
          franchiseId: group.franchiseId,
          franchiseName: group.franchiseName,
          franchiseBranches: itemizedBranches,
          createdAt: new Date().toISOString(),
        });
        createdCount++;
      }

      // B. Individual branch / non-franchise clients
      for (const client of individualClients) {
        // 1. PREPAID MULTI-MONTH & PAYMENT-PLAN CYCLE CHECK:
        const schedCheck = getClientInvoiceScheduleForMonth(client, parsedDate);
        if (schedCheck.isCoveredPrepaid) {
          skippedPrepaidCount++;
          continue;
        }
        if (!schedCheck.isDue) {
          skippedNotDueCount++;
          continue;
        }

        // Check if invoice already exists for this client for this period
        const existingForClient = billingRecords.find(
          r => !r.isFranchiseInvoice && r.clientId === client.id && r.billingPeriod?.trim().toLowerCase() === targetPeriod.trim().toLowerCase()
        );

        const { isPostpaid, calculatedMonthlyAmount, notes: invoiceNotes } = computeClientAmount(client);
        const pType: 'prepaid' | 'postpaid' = isPostpaid ? 'postpaid' : 'prepaid';
        const effectiveDueDate = getBranchDueDate(client);

        if (existingForClient) {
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
            skippedExistingCount++;
            continue;
          }
        } else {
          const clientPaysVat = Boolean(client.vatNumber && client.vatNumber.trim() && client.paysVat !== false);
          const pendingPartialCarry = getPendingCarryForwardInvoices(client.id || '', billingRecords).filter(
            (cf) => cf.isPartiallyPaid
          );
          const pendingExtras = getPendingExtraVisitsForClient(
            client.id || '',
            extraServices,
            serviceRequests,
            clientPaysVat
          );
          const breakdown = buildDetailedInvoiceBreakdown({
            client,
            baseAmountInclVat: calculatedMonthlyAmount,
            baseDescription: `${client.serviceType || 'Grease Trap Cleaning'} (${formatFrequencyLabel(client.frequency, isAr ? 'ar' : 'en')}) — ${targetPeriod}`,
            baseDescriptionAr: `خدمة ${client.serviceType || 'تنظيف مصائد الدهون'} (${formatFrequencyLabel(client.frequency, 'ar')}) — ${targetPeriod}`,
            baseReason: invoiceNotes,
            billingPeriod: targetPeriod,
            paysVat: clientPaysVat,
            carryForwardItems: pendingPartialCarry,
            extraVisitItems: pendingExtras,
          });

          const extraLines: string[] = [];
          if (breakdown.carriedForwardAmount > 0) {
            extraLines.push(
              `Carried-forward partial payment balance: AED ${breakdown.carriedForwardAmount.toFixed(2)} (no double VAT).`
            );
          }
          if (breakdown.extraChargesTotal > 0) {
            extraLines.push(
              `Included ${pendingExtras.length} extra/emergency visit(s): AED ${breakdown.extraChargesTotal.toFixed(2)}.`
            );
          }
          const finalNotes = [invoiceNotes, ...extraLines].filter(Boolean).join('\n');
          const nowIso = new Date().toISOString();

          const newDocPayload = {
            clientId: client.id || '',
            clientName: client.name,
            amountDue: breakdown.grandTotalDue,
            amountPaid: 0,
            dueDate: effectiveDueDate,
            invoiceDate: nowIso.slice(0, 10),
            status: 'unpaid' as BillingStatus,
            paymentType: pType,
            billingPeriod: targetPeriod,
            paysVat: clientPaysVat,
            isTaxIncluded: clientPaysVat,
            showCompanyTrn: clientPaysVat,
            vatAmount: breakdown.currentVatAmount,
            netAmountExclTax: breakdown.currentNetExclVat,
            totalAmountExclVat: breakdown.currentNetExclVat,
            serviceName: `${client.serviceType || 'Grease Trap Cleaning'} (${targetPeriod})`,
            lineItems: breakdown.lineItems,
            carriedForwardAmount: breakdown.carriedForwardAmount,
            carriedForwardFromInvoiceIds: breakdown.carriedForwardFromInvoiceIds,
            extraChargesTotal: breakdown.extraChargesTotal,
            includedExtraServiceIds: breakdown.includedExtraServiceIds,
            includedServiceRequestIds: breakdown.includedServiceRequestIds,
            notes: finalNotes,
            createdAt: nowIso
          };

          const createdDocRef = await addDoc(recordsCol, newDocPayload);
          const createdRefLabel = formatInvoiceRef({ id: createdDocRef.id, ...newDocPayload });

          for (const oldInvId of breakdown.carriedForwardFromInvoiceIds) {
            try {
              const oldRec = billingRecords.find((r) => r.id === oldInvId);
              await updateDoc(doc(db, 'billing_records', oldInvId), {
                carriedForwardToInvoiceId: createdDocRef.id,
                carriedForwardToInvoiceRef: createdRefLabel,
                carriedForwardAt: nowIso,
                notes: `${oldRec?.notes || ''}\nOutstanding balance carried forward to Invoice #${createdRefLabel} (${targetPeriod}).`.trim(),
              });
            } catch (linkErr) {
              console.warn('Bulk carry-forward link error:', linkErr);
            }
          }
          for (const extraId of breakdown.includedExtraServiceIds) {
            try {
              await updateDoc(doc(db, 'extra_services', extraId), {
                status: 'invoiced',
                invoiceIssued: true,
                invoiceId: createdDocRef.id,
                invoiceRef: createdRefLabel,
              });
            } catch (linkErr) {
              console.warn('Bulk extra_service link error:', linkErr);
            }
          }
          for (const reqId of breakdown.includedServiceRequestIds) {
            try {
              await updateDoc(doc(db, 'service_requests', reqId), {
                addedToInvoiceId: createdDocRef.id,
                addedToInvoiceRef: createdRefLabel,
                billedOnNextInvoiceAt: nowIso,
              });
            } catch (linkErr) {
              console.warn('Bulk service_request link error:', linkErr);
            }
          }
          createdCount++;
        }
      }

      let summaryMsg = isAr
        ? `تم إنشاء ${createdCount} فاتورة بنجاح (${updatedCount} تم تحديثها).`
        : `Success! Generated ${createdCount} invoices (${updatedCount} updated).`;
      if (skippedNotDueCount > 0) {
        summaryMsg += isAr
          ? ` تم تخطي ${skippedNotDueCount} عميل لأن دفعتهم غير مستحقة هذا الشهر (خطة ربع/نصف/سنوية).`
          : ` Skipped ${skippedNotDueCount} clients not due this month (non-monthly payment plan).`;
      }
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
      setIsAutoGenerating(false);
      triggerAlert(summaryMsg, 'success');
      await new Promise((r) => setTimeout(r, 700));
      setShowAutoGenModal(false);
    } catch (err) {
      console.error('Error bulk billing with bracket:', err);
      triggerAlert(isAr ? 'فشل إنشاء الفواتير التلقائية' : 'Failed generating bulk monthly bill sheets.', 'error');
      setIsAutoGenerating(false);
    }
  };

  // Record a payment action (supports full or partial payment with carry-forward reason)
  const handleOpenPayment = (record: BillingRecord) => {
    setActiveRecord(record);
    const alreadyPaid = Number(record.amountPaid) || 0;
    const remaining = Math.max(0, Math.round(((Number(record.amountDue) || 0) - alreadyPaid) * 100) / 100);
    setAmountPaid(remaining > 0 ? remaining : Number(record.amountDue) || 0);
    setPartialPaymentReason(record.partialPaymentReason || '');
    setShowPaymentModal(true);
  };

  const handleRecordPaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRecord || !activeRecord.id) return;

    const paymentDelta = Math.round((Number(amountPaid) || 0) * 100) / 100;
    if (paymentDelta <= 0) {
      triggerAlert('Paid amount must be positive.', 'error');
      return;
    }

    setIsSubmittingPayment(true);
    try {
      const recordDocRef = doc(db, 'billing_records', activeRecord.id);
      const prevPaid = Math.round((Number(activeRecord.amountPaid) || 0) * 100) / 100;
      const newTotalPaid = Math.round((prevPaid + paymentDelta) * 100) / 100;
      const invoiceTotal = Math.round((Number(activeRecord.amountDue) || 0) * 100) / 100;
      const remainingAfter = Math.max(0, Math.round((invoiceTotal - newTotalPaid) * 100) / 100);

      // If paid is less than due, keep unpaid/late so outstanding remainder carries forward to next invoice
      const hasFullyPaid = newTotalPaid >= invoiceTotal - 0.01;
      const finalStatus: BillingStatus = hasFullyPaid ? 'paid' : (activeRecord.dueDate < paidDate ? 'late' : 'unpaid');

      const currentPeriodName = new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
      const isPastMonth = activeRecord.billingPeriod && activeRecord.billingPeriod.trim() !== currentPeriodName;
      const shouldArchive = isPastMonth && hasFullyPaid;
      const cleanReason = partialPaymentReason.trim();
      const paymentNoteLine = hasFullyPaid
        ? `Full payment recorded on ${paidDate}: AED ${paymentDelta.toFixed(2)} (Total paid: AED ${newTotalPaid.toFixed(2)}).`
        : `Partial payment on ${paidDate}: AED ${paymentDelta.toFixed(2)} (Total paid: AED ${newTotalPaid.toFixed(2)}, Outstanding AED ${remainingAfter.toFixed(2)} will carry forward to next invoice).${cleanReason ? ` Reason: ${cleanReason}` : ''}`;

      await updateDoc(recordDocRef, {
        amountPaid: newTotalPaid,
        paidDate,
        status: finalStatus,
        isArchived: shouldArchive ? true : (activeRecord.isArchived || false),
        archivedAt: shouldArchive ? new Date().toISOString() : (activeRecord.archivedAt || null),
        ...(!hasFullyPaid && cleanReason ? { partialPaymentReason: cleanReason } : {}),
        notes: `${activeRecord.notes || ''}\n${paymentNoteLine}`.trim()
      });

      // Save payment event to persistent invoice history
      const updatedPaymentRec: BillingRecord = {
        ...activeRecord,
        amountPaid: newTotalPaid,
        paidDate,
        status: finalStatus,
        partialPaymentReason: !hasFullyPaid && cleanReason ? cleanReason : activeRecord.partialPaymentReason,
      };
      logInvoicePayment(
        updatedPaymentRec,
        paymentDelta,
        'cash',
        'Finance / Cashier',
        hasFullyPaid
          ? `Settled in full (AED ${newTotalPaid.toFixed(2)})`
          : `Partial payment recorded (AED ${paymentDelta.toFixed(2)}; remaining AED ${remainingAfter.toFixed(2)} queued for next invoice).${cleanReason ? ` Reason: ${cleanReason}` : ''}`
      ).catch(err => console.warn('History log payment error:', err));

      setIsSubmittingPayment(false);
      triggerAlert(
        hasFullyPaid
          ? isAr ? 'تم تسجيل السداد الكامل بنجاح!' : 'Full payment recorded and invoice marked Paid.'
          : isAr
            ? `تم تسجيل دفعة جزئية (${paymentDelta.toFixed(2)} د.إ). سيتم إضافة المتبقي (${remainingAfter.toFixed(2)} د.إ) مع السبب تلقائياً إلى الفاتورة القادمة.`
            : `Partial payment recorded. Remaining AED ${remainingAfter.toFixed(2)} will automatically be itemized on the next invoice.`,
        'success'
      );
      await new Promise((r) => setTimeout(r, 700));
      setShowPaymentModal(false);
      setActiveRecord(null);
      setPartialPaymentReason('');
    } catch (err) {
      console.error('Error saving payment metrics:', err);
      triggerAlert('Failed recording client payment transaction.', 'error');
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

    const confirmed = await requestPasswordDeletion({
      currentUser: actorUser,
      actionType: 'BILLING_DELETE',
      entityType: 'billing_record',
      entityId: id,
      entityLabel: recToDelete ? `${formatInvoiceRef(recToDelete)} — ${recToDelete.clientName}` : id,
      changeSummary: `Deleted billing invoice ${recToDelete ? formatInvoiceRef(recToDelete) : id} (${recToDelete?.amountDue || 0} AED)`,
      beforeSnapshot: recToDelete || { id }
    });
    if (!confirmed) {
      setDeleteRecordId(null);
      markSaveActionFailure();
      return false;
    }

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
      if (deleteRecordId === id) {
        await new Promise((resolve) => setTimeout(resolve, 600));
      }
      setDeleteRecordId(null);
      return true;
    } catch (err) {
      console.error('Error removing invoice:', err);
      triggerAlert('Failed to delete billing entry.', 'error');
      markSaveActionFailure();
      setDeleteRecordId(null);
      return false;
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

  // Payment-plan-aware expected revenue strictly from clients due to pay THIS month
  const expectedThisMonth = React.useMemo(
    () => getExpectedMonthlyCashRevenue(clients, new Date()),
    [clients]
  );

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
      <div className="bg-white dark:bg-slate-900 p-3 sm:p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Grouped Origin-Aware Sub-Sub-Tab Menu */}
          <OriginAwareMenu
            items={[
              {
                id: 'ledger',
                label: isAr ? 'الفواتير النشطة' : 'Active Bills',
                description: isAr ? 'الشهر الحالي وغير المدفوعة' : 'Current month & unpaid bills',
                icon: Receipt,
                iconColorClass: 'text-[#0d949b] dark:text-[#4ad6dc]',
                badge: activeLedgerRecords.length,
                badgeTone: 'cyan',
                group: isAr ? 'التحصيل اليومي' : 'Daily Billing',
              },
              {
                id: 'collector_field_invoices',
                label: isAr ? 'التحصيل الميداني' : 'Field Collection',
                description: isAr ? 'تجهيز فواتير المندوب' : 'Bills for field collector',
                icon: Truck,
                iconColorClass: 'text-emerald-600 dark:text-emerald-400',
                badge: billingRecords.filter(r => r.status !== 'paid' && ((r.amountPaid || 0) < (r.amountDue || 0))).length,
                badgeTone: 'emerald',
                group: isAr ? 'التحصيل اليومي' : 'Daily Billing',
              },
              {
                id: 'aged_receivables',
                label: isAr ? 'الفواتير المتأخرة' : 'Overdue Bills',
                description: isAr ? 'تأخير 30 / 60 / 90+ يوم' : '30 / 60 / 90+ days overdue',
                icon: Clock,
                iconColorClass: 'text-rose-500',
                badge: agedReceivablesData.totalOutstanding > 0 ? agedReceivablesData.totalOutstanding.toLocaleString() : undefined,
                badgeTone: 'rose',
                group: isAr ? 'التحصيل اليومي' : 'Daily Billing',
              },
              {
                id: 'monthly_folders',
                label: isAr ? 'مجلدات الشهور' : 'Month Folders',
                description: isAr ? 'الأرشيف مقسم بالشهر' : 'Bills organized by month',
                icon: FolderArchive,
                iconColorClass: 'text-amber-500',
                badge: monthFolderKeys.length,
                badgeTone: 'amber',
                group: isAr ? 'السجلات والأرشيف' : 'Records',
              },
              {
                id: 'invoice_history',
                label: isAr ? 'كل الفواتير والسجل' : 'All History',
                description: isAr ? 'بحث شامل وسجل التعديلات' : 'Full ledger & change log',
                icon: History,
                iconColorClass: 'text-purple-500',
                badge: billingRecords.length,
                badgeTone: 'indigo',
                group: isAr ? 'السجلات والأرشيف' : 'Records',
              },
              {
                id: 'client_statement_report',
                label: isAr ? 'كشوفات العملاء' : 'Statements',
                description: isAr ? 'كشف حساب قابل للطباعة' : 'Printable client statements',
                icon: FileText,
                iconColorClass: 'text-cyan-600 dark:text-cyan-400',
                group: isAr ? 'التقارير' : 'Reports',
              },
              {
                id: 'analytics',
                label: isAr ? 'ملخص الشهور' : 'Monthly Summary',
                description: isAr ? 'إحصائيات التحصيل والإيراد' : 'Collection & revenue trends',
                icon: BarChart3,
                iconColorClass: 'text-emerald-500',
                group: isAr ? 'التقارير' : 'Reports',
              },
            ] as OriginAwareMenuItem[]}
            activeId={selectedMonthFolder ? 'monthly_folders' : accountingViewMode}
            onSelect={(id) => {
              setAccountingViewMode(id as any);
              setSelectedMonthFolder(null);
            }}
            language={isAr ? 'ar' : 'en'}
            menuTitle={isAr ? 'أقسام الفواتير' : 'Billing Views'}
            menuWidth={305}
            ariaLabel={isAr ? 'قائمة أقسام الفواتير' : 'Billing View Switcher'}
          />
        </div>
      </div>

      {/* KPI Financial Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 rounded-xl flex items-center justify-between gap-2">
          <div>
            <span className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isAr ? 'إجمالي المفوتر' : 'Total Invoiced'}
            </span>
            <span className="text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 block mt-0.5">
              AED {totalInvoiced.toLocaleString()}
            </span>
            <span className="block text-[11px] text-slate-400 mt-0.5">
              {isAr ? 'جميع الفترات' : 'All periods'}
            </span>
          </div>
          <div className="p-2.5 bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 rounded-xl shrink-0">
            <Receipt className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 rounded-xl flex items-center justify-between gap-2">
          <div>
            <span className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isAr ? 'المحصل' : 'Collected'}
            </span>
            <span className="text-lg sm:text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 block mt-0.5">
              AED {totalCollected.toLocaleString()}
            </span>
            <span className="block text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold mt-0.5 tabular-nums">
              {totalInvoiced > 0 ? Math.round((totalCollected / totalInvoiced) * 100) : 0}% {isAr ? 'نسبة التحصيل' : 'collected'}
            </span>
          </div>
          <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 rounded-xl shrink-0">
            <DollarSign className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 rounded-xl flex items-center justify-between gap-2">
          <div>
            <span className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isAr ? 'غير المدفوع' : 'Unpaid'}
            </span>
            <span className="text-lg sm:text-xl font-bold font-mono tabular-nums text-indigo-700 dark:text-indigo-400 block mt-0.5">
              AED {totalOutstanding.toLocaleString()}
            </span>
            <span className="block text-[11px] text-slate-400 mt-0.5">
              {isAr ? 'بانتظار التحصيل' : 'Awaiting payment'}
            </span>
          </div>
          <div className="p-2.5 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 rounded-xl shrink-0">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 rounded-xl flex items-center justify-between gap-2">
          <div>
            <span className="block text-xs font-semibold text-slate-500 dark:text-slate-400">
              {isAr ? 'المتأخرات' : 'Overdue'}
            </span>
            <span className="text-lg sm:text-xl font-bold font-mono tabular-nums text-rose-700 dark:text-rose-400 block mt-0.5">
              AED {totalLate.toLocaleString()}
            </span>
            <span className="block text-[11px] text-rose-600 dark:text-rose-400 font-semibold mt-0.5 tabular-nums">
              {billingRecords.filter(r => r.status === 'late').length} {isAr ? 'فواتير متأخرة' : 'overdue bills'}
            </span>
          </div>
          <div className="p-2.5 bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 rounded-xl shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Payment-Plan-Aware Monthly Revenue Strip */}
      <div className="bg-slate-900 text-white rounded-2xl px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 border border-slate-800">
        <div>
          <span className="block text-[11px] font-semibold text-teal-300">
            {isAr ? `الإيراد المتوقع لشهر ${currentPeriodName} (حسب خطط الدفع المستحقة)` : `Expected Revenue — ${currentPeriodName} (Due Payment Plans Only)`}
          </span>
          <div className="flex flex-wrap items-baseline gap-2.5 mt-0.5">
            <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums">
              AED {expectedThisMonth.totalExpectedCash.toLocaleString(undefined, { maximumFractionDigits: 2 })}
            </span>
            <span className="text-[11px] text-slate-400 tabular-nums">
              {isAr
                ? `${expectedThisMonth.dueClients.length} عميل مستحق هذا الشهر • ${expectedThisMonth.skippedClients.length} عميل مستثنى (غير مستحق/مقدم)`
                : `${expectedThisMonth.dueClients.length} due this month · ${expectedThisMonth.skippedClients.length} skipped (non-monthly / prepaid)`}
            </span>
          </div>
        </div>
        <div className="text-right">
          <span className="block text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
            {isAr ? 'قيمة العقود الشهرية (مرجعي)' : 'Contracted Monthly Base'}
          </span>
          <span className="font-mono font-semibold text-sm text-slate-200 tabular-nums">
            AED {expectedThisMonth.totalContractedMrr.toLocaleString(undefined, { maximumFractionDigits: 0 })} / mo
          </span>
        </div>
      </div>

      {/* VIEW MODE 1: MONTHLY ARCHIVED FOLDERS HUB */}
      {accountingViewMode === 'monthly_folders' && selectedMonthFolder === null && (
        <div className="space-y-5 animate-fade-in">
          {/* Monthly Folders Header */}
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                {isAr ? 'مجلدات الفواتير الشهرية' : 'Monthly Invoice Folders'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isAr
                  ? 'افتح أي شهر لمراجعة الفواتير، تسجيل دفعات، أو طباعة تقرير الشهر.'
                  : 'Open any month folder to review bills, edit invoices, or export a monthly report.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setUpfrontModalClient(null);
                  setShowUpfrontPaymentModal(true);
                }}
                className="min-h-[38px] px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-xl text-xs transition flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <CreditCard className="w-4 h-4" />
                <span>{isAr ? 'تسجيل دفعة مقدمة' : 'Upfront Payment'}</span>
              </button>
              {showNewFolderInput ? (
                <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl p-1 animate-fade-in">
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
                    className="px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-slate-100 outline-none w-40"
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
                    className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg text-xs cursor-pointer"
                  >
                    {isAr ? 'إنشاء' : 'Create'}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setShowNewFolderInput(false); setNewFolderName(''); }}
                    className="p-1.5 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                    aria-label="Cancel folder creation"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowNewFolderInput(true)}
                  className="min-h-[38px] px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold rounded-xl text-xs transition flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Plus className="w-4 h-4" />
                  <span>{isAr ? 'مجلد شهر جديد' : 'New Month Folder'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Monthly Folders Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {monthFolderKeys.length === 0 ? (
              <div className="col-span-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 rounded-2xl text-center space-y-2">
                <FolderArchive className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
                <h4 className="text-sm font-bold text-slate-700 dark:text-slate-200">{isAr ? 'لا توجد مجلدات شهرية' : 'No Month Folders Yet'}</h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  {isAr ? 'أنشئ فاتورة لشهر جديد أو استخدم أرشفة الأشهر المنتهية.' : 'Create an invoice for a billing month or archive finished months.'}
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
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-400 dark:hover:border-indigo-500 rounded-2xl p-5 shadow-xs hover:shadow-md transition-all cursor-pointer group flex flex-col justify-between space-y-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3">
                          <div className="p-2.5 bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 rounded-xl border border-amber-200/70 dark:border-amber-800/50">
                            <Folder className="w-5 h-5" />
                          </div>
                          <div>
                            <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition">
                              {folder.folderName}
                            </h4>
                            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                              {folder.records.length} {folder.records.length === 1 ? (isAr ? 'فاتورة' : 'bill') : (isAr ? 'فواتير' : 'bills')}
                            </span>
                          </div>
                        </div>

                        <span className={`px-2 py-0.5 rounded-md text-xs font-semibold ${
                          isCurrentMonth
                            ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                        }`}>
                          {isCurrentMonth ? (isAr ? 'الحالي' : 'Current') : (isAr ? 'مؤرشف' : 'Archived')}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2 bg-slate-50 dark:bg-slate-800/70 p-3 rounded-xl border border-slate-200 dark:border-slate-700 text-center tabular-nums">
                        <div>
                          <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">{isAr ? 'المفوتر' : 'Billed'}</span>
                          <span className="text-xs font-bold font-mono text-slate-800 dark:text-slate-100">AED {folder.totalBilled.toLocaleString()}</span>
                        </div>
                        <div>
                          <span className="block text-[11px] font-medium text-emerald-600 dark:text-emerald-400">{isAr ? 'المحصل' : 'Collected'}</span>
                          <span className="text-xs font-bold font-mono text-emerald-600 dark:text-emerald-400">AED {folder.totalCollected.toLocaleString()}</span>
                        </div>
                        <div>
                          <span className="block text-[11px] font-medium text-rose-600 dark:text-rose-400">{isAr ? 'المتبقي' : 'Unpaid'}</span>
                          <span className="text-xs font-bold font-mono text-rose-600 dark:text-rose-400">AED {folder.totalOutstanding.toLocaleString()}</span>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-500 dark:text-slate-400">{isAr ? 'نسبة التحصيل' : 'Collection Rate'}</span>
                          <span className="font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">{folder.collectionRate}%</span>
                        </div>
                        <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                            style={{ width: `${folder.collectionRate}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Card Footer */}
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs font-semibold text-indigo-600 dark:text-indigo-400 group-hover:text-indigo-700 dark:group-hover:text-indigo-300">
                      <span className="flex items-center gap-1.5">
                        <FolderArchive className="w-3.5 h-3.5" />
                        {isAr ? 'فتح المجلد' : 'Open Folder'}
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
        <div className="space-y-5 animate-fade-in">
          {/* Breadcrumb & Top Bar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setSelectedMonthFolder(null)}
                className="min-h-[38px] flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>{isAr ? 'رجوع' : 'Back'}</span>
              </button>
              <div className="h-4 w-px bg-slate-200 dark:bg-slate-700 hidden sm:block" />
              <div className="flex items-center gap-2">
                <Folder className="w-5 h-5 text-amber-500" />
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {selectedMonthFolder}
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
                className="min-h-[38px] px-4 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white rounded-xl text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <FileText className="w-4 h-4 text-indigo-300" />
                <span>{isAr ? 'تقرير الشهر' : 'Monthly Report'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setBillingPeriod(selectedMonthFolder);
                  setShowCreateModal(true);
                }}
                className="min-h-[38px] px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <Plus className="w-4 h-4" />
                <span>{isAr ? 'إضافة فاتورة' : 'Add Invoice'}</span>
              </button>
            </div>
          </div>

          {/* Monthly Executive Summary Header */}
          {monthlyFoldersMap[selectedMonthFolder] && (
            <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl shadow-xs border border-slate-200 dark:border-slate-800 grid grid-cols-2 md:grid-cols-5 gap-4 tabular-nums">
              <div>
                <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">{isAr ? 'إجمالي الشهر' : 'Total Billed'}</span>
                <span className="text-lg font-bold font-mono text-slate-900 dark:text-slate-100 mt-0.5 block">
                  AED {monthlyFoldersMap[selectedMonthFolder].totalBilled.toLocaleString()}
                </span>
              </div>
              <div>
                <span className="block text-xs font-medium text-emerald-700 dark:text-emerald-400">{isAr ? 'المحصل' : 'Collected'}</span>
                <span className="text-lg font-bold font-mono text-emerald-700 dark:text-emerald-400 mt-0.5 block">
                  AED {monthlyFoldersMap[selectedMonthFolder].totalCollected.toLocaleString()}
                </span>
              </div>
              <div>
                <span className="block text-xs font-medium text-rose-700 dark:text-rose-400">{isAr ? 'المتبقي' : 'Unpaid Balance'}</span>
                <span className="text-lg font-bold font-mono text-rose-700 dark:text-rose-400 mt-0.5 block">
                  AED {monthlyFoldersMap[selectedMonthFolder].totalOutstanding.toLocaleString()}
                </span>
              </div>
              <div>
                <span className="block text-xs font-medium text-indigo-700 dark:text-indigo-400">{isAr ? 'نسبة التحصيل' : 'Collection Rate'}</span>
                <span className="text-lg font-bold font-mono text-indigo-700 dark:text-indigo-400 mt-0.5 block">
                  {monthlyFoldersMap[selectedMonthFolder].collectionRate}%
                </span>
              </div>
              <div className="col-span-2 md:col-span-1">
                <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">{isAr ? 'الحالات' : 'Summary'}</span>
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 mt-1 block">
                  {monthlyFoldersMap[selectedMonthFolder].paidCount} {isAr ? 'مدفوعة' : 'Paid'} · {monthlyFoldersMap[selectedMonthFolder].unpaidCount} {isAr ? 'معلقة' : 'Pending'} · {monthlyFoldersMap[selectedMonthFolder].lateCount} {isAr ? 'متأخرة' : 'Late'}
                </span>
              </div>
            </div>
          )}

          {/* Table Toolbar & Search inside folder */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 rounded-2xl shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <LiquidGlassSearch
                value={selectedFolderSearch}
                onChange={setSelectedFolderSearch}
                language={isAr ? 'ar' : 'en'}
                align="start"
                ariaLabel={isAr ? 'ابحث باسم العميل' : 'Search client'}
                expandedWidthClass="w-[min(320px,calc(100vw-4rem))] sm:w-[290px]"
              />

              <div className="flex gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700 w-fit">
                {[
                  { id: 'all', label: isAr ? 'الكل' : 'All', active: 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100' },
                  { id: 'paid', label: isAr ? 'مدفوعة' : 'Paid', active: 'bg-emerald-600 text-white' },
                  { id: 'unpaid', label: isAr ? 'غير مدفوعة' : 'Unpaid', active: 'bg-indigo-600 text-white' },
                  { id: 'late', label: isAr ? 'متأخرة' : 'Late', active: 'bg-rose-600 text-white' }
                ].map(st => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setSelectedFolderStatus(st.id as any)}
                    className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer transition ${
                      selectedFolderStatus === st.id ? `${st.active} shadow-xs` : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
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
                        const matchedClient = record.isFranchiseInvoice ? undefined : clients.find(c => c.id === record.clientId);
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
                                    {record.isFranchiseInvoice
                                      ? (record.franchiseName || record.clientName)
                                      : (isAr && matchedClient?.nameAr ? matchedClient.nameAr : record.clientName)}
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
                              <SaveActionButton compact onClick={() => record.id && handleDeleteRecord(record.id)} className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer" title="Delete Invoice">
                                <Trash2 className="w-4 h-4" />
                              </SaveActionButton>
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
                            const matchedClient = record.isFranchiseInvoice ? undefined : clients.find(c => c.id === record.clientId);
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
                                      {record.isFranchiseInvoice
                                        ? (record.franchiseName || record.clientName)
                                        : (isAr && matchedClient?.nameAr ? matchedClient.nameAr : record.clientName)}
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
                                    <SaveActionButton
                                      compact
                                      onClick={() => record.id && handleDeleteRecord(record.id)}
                                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                                      title="Delete Invoice"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </SaveActionButton>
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
        <div className="space-y-5 animate-fade-in">
          {/* Header & KPI Strip */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-xs space-y-5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                  {isAr ? 'سجل تاريخ الفواتير' : 'Invoice History & Activity Log'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isAr
                    ? 'عرض جميع الفواتير الصادرة وسجل التعديلات والمدفوعات.'
                    : 'Browse all issued invoices and view a chronological log of payments, edits, and prints.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={loadGlobalHistory}
                  disabled={isLoadingGlobalHistory}
                  className="min-h-[38px] px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isLoadingGlobalHistory ? <WingiInlineLoader className="w-5 h-5" /> : <RefreshCw className="w-3.5 h-3.5" />}
                  <span>{isAr ? 'تحديث' : 'Refresh'}</span>
                </button>

                {/* Sub-tab Switcher */}
                <div className="bg-slate-100 dark:bg-slate-800 p-1 rounded-xl flex items-center border border-slate-200 dark:border-slate-700 gap-1">
                  <button
                    type="button"
                    onClick={() => setHistorySubTab('invoices')}
                    className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer ${
                      historySubTab === 'invoices'
                        ? 'bg-white dark:bg-slate-900 text-purple-700 dark:text-purple-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{isAr ? 'جميع الفواتير' : 'All Invoices'}</span>
                    <span className="px-1.5 py-0.5 rounded text-[11px] bg-slate-200/80 dark:bg-slate-800 font-mono tabular-nums">
                      {billingRecords.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistorySubTab('timeline')}
                    className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer ${
                      historySubTab === 'timeline'
                        ? 'bg-white dark:bg-slate-900 text-purple-700 dark:text-purple-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>{isAr ? 'سجل العمليات' : 'Activity Log'}</span>
                    <span className="px-1.5 py-0.5 rounded text-[11px] bg-slate-200/80 dark:bg-slate-800 font-mono tabular-nums">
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
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-4 border-t border-slate-100 dark:border-slate-800 tabular-nums">
                  <div className="bg-slate-50 dark:bg-slate-800/70 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700">
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
                      {isAr ? 'إجمالي الفواتير' : 'Total Invoices'}
                    </span>
                    <span className="text-xl font-bold text-slate-900 dark:text-slate-100 font-mono mt-0.5 block">
                      {billingRecords.length}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block mt-0.5">
                      {billingRecords.filter(r => r.status === 'paid').length} {isAr ? 'مدفوعة' : 'paid'}
                    </span>
                  </div>

                  <div className="bg-slate-50 dark:bg-slate-800/70 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700">
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
                      {isAr ? 'إجمالي المفوتر' : 'Total Invoiced'}
                    </span>
                    <span className="text-xl font-bold text-purple-700 dark:text-purple-400 font-mono mt-0.5 block">
                      AED {totalBilledAllTime.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block mt-0.5">
                      {isAr ? 'شامل الضريبة' : 'VAT inclusive'}
                    </span>
                  </div>

                  <div className="bg-slate-50 dark:bg-slate-800/70 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700">
                    <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 block">
                      {isAr ? 'إجمالي المحصل' : 'Total Collected'}
                    </span>
                    <span className="text-xl font-bold text-emerald-700 dark:text-emerald-400 font-mono mt-0.5 block">
                      AED {totalCollectedAllTime.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block mt-0.5">
                      {totalBilledAllTime > 0 ? `${Math.round((totalCollectedAllTime / totalBilledAllTime) * 100)}% ${isAr ? 'تحصيل' : 'collected'}` : '0%'}
                    </span>
                  </div>

                  <div className="bg-slate-50 dark:bg-slate-800/70 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700">
                    <span className="text-xs font-medium text-amber-700 dark:text-amber-400 block">
                      {isAr ? 'فواتير فورية (بدون عقد)' : 'Ad-hoc (No Contract)'}
                    </span>
                    <span className="text-xl font-bold text-amber-700 dark:text-amber-400 font-mono mt-0.5 block">
                      {adHocRecords.length}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block mt-0.5">
                      AED {adHocTotal.toLocaleString()} {isAr ? 'إجمالي القيمة' : 'total'}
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
              <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
                  {/* Search Input */}
                  <LiquidGlassSearch
                    value={historySearchTerm}
                    onChange={setHistorySearchTerm}
                    language={isAr ? 'ar' : 'en'}
                    align="start"
                    ariaLabel={isAr ? 'بحث برقم الفاتورة أو العميل أو الهاتف' : 'Search invoice #, client, phone'}
                    expandedWidthClass="w-[min(320px,calc(100vw-4rem))] sm:w-[290px]"
                  />

                  {/* Client Type Filter */}
                  <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
                    <button
                      type="button"
                      onClick={() => setHistoryClientTypeFilter('all')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                        historyClientTypeFilter === 'all'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {isAr ? 'الكل' : 'All'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistoryClientTypeFilter('contracted')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                        historyClientTypeFilter === 'contracted'
                          ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {isAr ? 'عقود' : 'Contracts'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistoryClientTypeFilter('unregistered')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                        historyClientTypeFilter === 'unregistered'
                          ? 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-300 shadow-xs'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {isAr ? 'فوري' : 'Ad-hoc'}
                    </button>
                  </div>

                  {/* Status Filter */}
                  <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
                    <button
                      type="button"
                      onClick={() => setHistoryStatusFilter('all')}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                        historyStatusFilter === 'all' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {isAr ? 'الكل' : 'All'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistoryStatusFilter('paid')}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                        historyStatusFilter === 'paid' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {isAr ? 'مدفوعة' : 'Paid'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistoryStatusFilter('unpaid')}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                        historyStatusFilter === 'unpaid' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {isAr ? 'غير مدفوعة' : 'Unpaid'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistoryStatusFilter('late')}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                        historyStatusFilter === 'late' ? 'bg-rose-600 text-white shadow-xs' : 'text-slate-500 dark:text-slate-400'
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
                        className="min-h-[38px] py-1.5 px-3 border border-slate-200 dark:border-slate-700 rounded-xl text-xs bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold focus:outline-none"
                      >
                        <option value="all">{isAr ? 'جميع الشهور' : 'All Months'}</option>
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
        <div className="space-y-5 animate-fade-in">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 rounded-2xl shadow-xs space-y-4">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {isAr ? 'ملخصات الأداء الشهري' : 'Monthly Financial Summary'}
              </h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 tabular-nums">
              {monthFolderKeys.map(key => {
                const folder = monthlyFoldersMap[key];
                return (
                  <div key={key} className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900 dark:text-slate-100 text-sm">{key}</span>
                      <span className="text-xs font-mono bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 px-2 py-0.5 rounded-md font-semibold">
                        {folder.records.length} {isAr ? 'فاتورة' : 'bills'}
                      </span>
                    </div>

                    <div className="space-y-1.5 text-xs">
                      <div className="flex justify-between text-slate-600 dark:text-slate-300">
                        <span>{isAr ? 'المفوتر:' : 'Invoiced:'}</span>
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100">AED {folder.totalBilled.toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-medium">
                        <span>{isAr ? 'المحصل:' : 'Collected:'}</span>
                        <span className="font-mono font-bold">AED {folder.totalCollected.toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between text-rose-700 dark:text-rose-400 font-medium">
                        <span>{isAr ? 'المتبقي:' : 'Unpaid:'}</span>
                        <span className="font-mono font-bold">AED {folder.totalOutstanding.toLocaleString()}</span>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{isAr ? 'نسبة التحصيل' : 'Collection Rate'}</span>
                      <span className="text-xs font-bold font-mono text-emerald-600 dark:text-emerald-400">{folder.collectionRate}%</span>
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
        <div className="space-y-5 animate-fade-in">
          {/* Header */}
          <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl shadow-xs border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                {isAr ? 'المتأخرات وأعمار الديون (30 / 60 / 90+ يوماً)' : 'Overdue Bills by Age (30 / 60 / 90+ Days)'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isAr
                  ? 'تابع الأرصدة المتأخرة وأرسل تذكير دفع رسمي عبر الواتساب بنقرة واحدة.'
                  : 'Track unpaid balances by days overdue and send a WhatsApp payment notice in one tap.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canExportReports && (
                <button
                  type="button"
                  onClick={() => {
                    window.dispatchEvent(new CustomEvent('wingi-open-export-center', { detail: { tab: 'aged_receivables' } }));
                  }}
                  className="min-h-[38px] px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-semibold rounded-xl text-xs transition flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Download className="w-4 h-4" />
                  <span>{isAr ? 'تصدير Excel / PDF' : 'Export Report'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setAccountingViewMode('ledger')}
                className="min-h-[38px] px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold rounded-xl text-xs transition flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>{isAr ? 'العودة للفواتير' : 'Back to Bills'}</span>
              </button>
            </div>
          </div>

          {/* 4 Aging KPI Metric Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 tabular-nums">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 rounded-xl flex items-center justify-between gap-2">
              <div>
                <span className="block text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  {isAr ? 'أقل من 30 يوماً' : '< 30 Days'}
                </span>
                <span className="text-lg font-bold font-mono text-slate-900 dark:text-slate-100 block mt-0.5">
                  AED {agedReceivablesData.totalCurrent.toLocaleString()}
                </span>
                <span className="block text-[11px] text-slate-400 mt-0.5">
                  {agedReceivablesData.items.filter(i => i.current > 0).length} {isAr ? 'عميل' : 'clients'}
                </span>
              </div>
              <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 rounded-xl shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 rounded-xl flex items-center justify-between gap-2">
              <div>
                <span className="block text-xs font-semibold text-amber-700 dark:text-amber-400">
                  {isAr ? '31 - 60 يوماً' : '31 - 60 Days'}
                </span>
                <span className="text-lg font-bold font-mono text-amber-700 dark:text-amber-400 block mt-0.5">
                  AED {agedReceivablesData.total31to60.toLocaleString()}
                </span>
                <span className="block text-[11px] text-slate-400 mt-0.5">
                  {agedReceivablesData.items.filter(i => i.days31to60 > 0).length} {isAr ? 'عميل' : 'clients'}
                </span>
              </div>
              <div className="p-2.5 bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 rounded-xl shrink-0">
                <Clock className="w-5 h-5" />
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 rounded-xl flex items-center justify-between gap-2">
              <div>
                <span className="block text-xs font-semibold text-orange-700 dark:text-orange-400">
                  {isAr ? '61 - 90 يوماً' : '61 - 90 Days'}
                </span>
                <span className="text-lg font-bold font-mono text-orange-700 dark:text-orange-400 block mt-0.5">
                  AED {agedReceivablesData.total61to90.toLocaleString()}
                </span>
                <span className="block text-[11px] text-slate-400 mt-0.5">
                  {agedReceivablesData.items.filter(i => i.days61to90 > 0).length} {isAr ? 'عميل' : 'clients'}
                </span>
              </div>
              <div className="p-2.5 bg-orange-50 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400 rounded-xl shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800/60 p-4 rounded-xl flex items-center justify-between gap-2">
              <div>
                <span className="block text-xs font-semibold text-rose-700 dark:text-rose-400">
                  {isAr ? 'أكثر من 90 يوماً' : '90+ Days'}
                </span>
                <span className="text-lg font-bold font-mono text-rose-700 dark:text-rose-400 block mt-0.5">
                  AED {agedReceivablesData.total90Plus.toLocaleString()}
                </span>
                <span className="block text-[11px] text-rose-600 dark:text-rose-400 font-semibold mt-0.5">
                  {agedReceivablesData.items.filter(i => i.days90Plus > 0).length} {isAr ? 'حساب حرج' : 'critical'}
                </span>
              </div>
              <div className="p-2.5 bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 rounded-xl shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
            </div>
          </div>

          {/* Aging Filter Controls & Table Card */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 rounded-2xl shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Search Bar */}
              <LiquidGlassSearch
                value={billingAgedSearch}
                onChange={setBillingAgedSearch}
                language={isAr ? 'ar' : 'en'}
                align="start"
                ariaLabel={isAr ? 'بحث بالعميل أو الهاتف أو الموقع' : 'Search client, phone, site'}
                expandedWidthClass="w-[min(320px,calc(100vw-4rem))] sm:w-[290px]"
              />

              {/* Risk Tier Toggle */}
              <div className="flex gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700 flex-wrap">
                {[
                  { id: 'all', label: `${isAr ? 'الكل' : 'All'} (${agedReceivablesData.items.length})`, active: 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100' },
                  { id: 'current', label: '<30d', active: 'bg-emerald-600 text-white' },
                  { id: '31-60', label: '31-60d', active: 'bg-amber-600 text-white' },
                  { id: '61-90', label: '61-90d', active: 'bg-orange-600 text-white' },
                  { id: '90+', label: '90+d', active: 'bg-rose-600 text-white' }
                ].map(tier => (
                  <button
                    key={tier.id}
                    type="button"
                    onClick={() => setBillingAgedFilter(tier.id as any)}
                    className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer transition ${
                      billingAgedFilter === tier.id ? `${tier.active} shadow-xs` : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {tier.label}
                  </button>
                ))}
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
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 rounded-2xl shadow-xs space-y-4 animate-fade-in">
          {/* Compact Auto-Archive Bar */}
          <div className="bg-slate-50 dark:bg-slate-800/70 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <p className="text-xs text-slate-600 dark:text-slate-300">
              <strong className="text-slate-900 dark:text-slate-100">{isAr ? 'أرشفة تلقائية:' : 'Monthly Archiving:'}</strong>{' '}
              {isAr
                ? 'نقل الفواتير المدفوعة للأشهر المنتهية إلى المجلدات وإبقاء غير المدفوعة هنا.'
                : 'Moves paid bills from past months into Month Folders so only active bills stay here.'}
            </p>
            <button
              type="button"
              onClick={handleAutoArchiveFinishedMonths}
              className="min-h-[36px] px-3.5 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs rounded-xl transition flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <FolderArchive className="w-3.5 h-3.5" />
              <span>{isAr ? 'أرشفة الأشهر المنتهية' : 'Archive Past Months'}</span>
            </button>
          </div>

          {/* Row 1: Search, Status Filter, Sort */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <LiquidGlassSearch
                value={searchTerm}
                onChange={setSearchTerm}
                language={isAr ? 'ar' : 'en'}
                align="start"
                ariaLabel={isAr ? 'ابحث بالعميل أو الشهر' : 'Search client or month'}
                expandedWidthClass="w-[min(320px,calc(100vw-4rem))] sm:w-[290px]"
              />

              <div className="flex gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700 w-fit">
                {[
                  { id: 'all', label: isAr ? 'الكل' : 'All', active: 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100' },
                  { id: 'paid', label: isAr ? 'مدفوعة' : 'Paid', active: 'bg-emerald-600 text-white' },
                  { id: 'unpaid', label: isAr ? 'غير مدفوعة' : 'Unpaid', active: 'bg-indigo-600 text-white' },
                  { id: 'late', label: isAr ? 'متأخرة' : 'Overdue', active: 'bg-rose-600 text-white' }
                ].map(st => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setStatusFilter(st.id as any)}
                    className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer transition ${
                      statusFilter === st.id ? `${st.active} shadow-xs` : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>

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
                className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer border transition w-fit ${
                  sortField === 'dueDate'
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300'
                    : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>
                  {sortField === 'dueDate'
                    ? (sortOrder === 'asc' ? (isAr ? 'الاستحقاق: الأقرب' : 'Due: Earliest') : (isAr ? 'الاستحقاق: الأحدث' : 'Due: Latest'))
                    : (isAr ? 'ترتيب بالاستحقاق' : 'Sort Due Date')}
                </span>
                {sortField === 'dueDate' ? (
                  sortOrder === 'asc' ? <ArrowUp className="w-3.5 h-3.5" /> : <ArrowDown className="w-3.5 h-3.5" />
                ) : (
                  <ArrowUpDown className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            {/* Primary & Quick Actions */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowCreateModal(true);
                  if (clients.length > 0) handleClientSelect(clients[0].id || '');
                }}
                className="min-h-[38px] px-4 py-2 bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <Plus className="w-4 h-4" />
                <span>{isAr ? 'فاتورة جديدة' : 'New Invoice'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowFranchiseInvoiceModal(true)}
                className="min-h-[38px] px-3.5 py-2 bg-cyan-700 hover:bg-cyan-800 text-white rounded-xl text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer shadow-xs whitespace-nowrap"
              >
                <Building2 className="w-4 h-4 shrink-0" />
                <span>{isAr ? 'فاتورة فرنشايز موحدة' : 'Franchise Invoice'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowUnregisteredInvoiceModal(true)}
                className="min-h-[38px] px-3.5 py-2 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer border border-indigo-200 dark:border-indigo-800"
              >
                <UserPlus className="w-4 h-4" />
                <span>{isAr ? 'فاتورة فورية (بدون عقد)' : 'Ad-hoc Bill'}</span>
              </button>

              <button
                type="button"
                onClick={handleBulkGenerate}
                className="min-h-[38px] px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer border border-slate-200 dark:border-slate-700"
              >
                <Sparkles className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>{isAr ? 'توليد تلقائي' : 'Auto-Generate'}</span>
              </button>

              <button
                type="button"
                onClick={handleScanOverdue}
                className="min-h-[38px] px-3 py-2 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{isAr ? 'فحص المتأخرات' : 'Check Overdue'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCollectorExportSelectedIds([]);
                  setShowCollectorExportModal(true);
                }}
                className="min-h-[38px] px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <Truck className="w-3.5 h-3.5" />
                <span>{isAr ? 'للمندوب' : 'For Collector'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setStatementInitialStatus(statusFilter);
                  setAccountingViewMode('client_statement_report');
                }}
                className="min-h-[38px] px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer border border-slate-200 dark:border-slate-700"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{isAr ? 'كشوفات' : 'Statements'}</span>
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
                const matchedClient = record.isFranchiseInvoice ? undefined : clients.find(c => c.id === record.clientId);

                return (
                  <div key={`mob-led-${record.id}`} className="p-4 space-y-2.5 bg-white">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-slate-900 uppercase tracking-wide text-xs">
                            {record.isFranchiseInvoice
                              ? (record.franchiseName || record.clientName)
                              : (isAr && matchedClient?.nameAr ? matchedClient.nameAr : record.clientName)}
                          </span>
                          {record.isFranchiseInvoice ? (
                            <span className="text-[10px] font-bold text-cyan-800">
                              · {isAr ? `الشركة الأم (${record.franchiseBranches?.length || 0} فروع)` : `Parent Company (${record.franchiseBranches?.length || 0} Branches)`}
                            </span>
                          ) : matchedClient?.isFranchise && matchedClient?.franchiseName ? (
                            <span className="text-[10px] font-bold text-cyan-800">
                              · {isAr ? 'الشركة الأم:' : 'Parent:'} {matchedClient.franchiseName} ({matchedClient.branchName || (isAr ? 'فرع' : 'Branch')})
                            </span>
                          ) : null}
                          {record.isUnregisteredClient && (
                            <span className="inline-flex items-center gap-1 text-[8px] font-black uppercase text-violet-800 bg-violet-100 border border-violet-200 px-1.5 py-0.5 rounded whitespace-nowrap">
                              <span>✨</span>
                              <span>{isAr ? 'فوري' : 'Ad-hoc'}</span>
                            </span>
                          )}
                        </div>
                        {record.serviceName && (
                          <span className="text-[10px] font-bold text-violet-900 block mt-0.5 truncate">{record.serviceName}</span>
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
                            const client = clients.find(c => c.id === record.clientId)
                              || (record.isFranchiseInvoice ? clients.find(c => (record.franchiseId && c.franchiseId === record.franchiseId) || (record.franchiseName && c.franchiseName === record.franchiseName)) : undefined);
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
                          <SaveActionButton onClick={() => record.id && handleDeleteRecord(record.id)} className="px-2 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[10px] font-bold uppercase cursor-pointer whitespace-nowrap">
                            Confirm
                          </SaveActionButton>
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
                    const matchedClient = record.isFranchiseInvoice ? undefined : clients.find(c => c.id === record.clientId);

                    return (
                      <tr key={record.id} className="hover:bg-slate-50/50 transition">
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-slate-800 uppercase tracking-wide">
                              {record.isFranchiseInvoice
                                ? (record.franchiseName || record.clientName)
                                : (isAr && matchedClient?.nameAr ? matchedClient.nameAr : record.clientName)}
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
                          {record.isFranchiseInvoice ? (
                            <div className="mt-1 space-y-0.5">
                              <div className="text-[10.5px] font-bold text-cyan-800">
                                {isAr ? 'الشركة الأم (فاتورة مجمّعة):' : 'Parent Company (Consolidated):'}{' '}
                                {record.franchiseName || record.clientName}
                                {' · '}
                                {record.franchiseBranches?.length || 0} {isAr ? 'فروع مرتبطة' : 'Connected Branches'}
                              </div>
                              {record.clientTrn && (
                                <div className="text-[9.5px] font-mono text-slate-600">
                                  TRN: {record.clientTrn}
                                </div>
                              )}
                            </div>
                          ) : matchedClient?.isFranchise ? (
                            <div className="mt-1 space-y-0.5 text-[10px]">
                              {matchedClient.franchiseName && (
                                <div className="font-bold text-cyan-800">
                                  {isAr ? 'الشركة الأم:' : 'Parent Company:'} {matchedClient.franchiseName}
                                </div>
                              )}
                              <div className="font-semibold text-slate-600">
                                {isAr ? 'الفرع:' : 'Branch:'} {matchedClient.branchName || (isAr ? 'الفرع الرئيسي' : 'Main Branch')}
                              </div>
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
                                <SaveActionButton
                                  onClick={() => record.id && handleDeleteRecord(record.id)}
                                  className="px-2 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[9px] font-bold uppercase tracking-wider cursor-pointer whitespace-nowrap"
                                >
                                  Confirm
                                </SaveActionButton>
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

            {/* Quick Switches: Whole Franchise or Ad-hoc */}
            <div className="bg-slate-50 border-b border-slate-200 px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  setShowCreateModal(false);
                  setShowFranchiseInvoiceModal(true);
                }}
                className="text-cyan-700 font-bold hover:text-cyan-900 underline text-[11px] cursor-pointer flex items-center gap-1 transition"
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>{isAr ? 'فاتورة موحدة للفرنشايز بالكامل' : 'Whole-Franchise Invoice'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowCreateModal(false);
                  setShowUnregisteredInvoiceModal(true);
                }}
                className="text-violet-700 font-bold hover:text-violet-950 underline text-[11px] cursor-pointer flex items-center gap-1 transition"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{isAr ? 'فاتورة عميل غير مسجل' : 'Ad-hoc Invoice'}</span>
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

              {(() => {
                const pickedClient = clients.find(c => c.id === selectedClientId);
                if (!pickedClient?.isFranchise || !pickedClient?.franchiseName) return null;
                return (
                  <div className="p-3 bg-cyan-50 border border-cyan-200 rounded-xl space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="font-extrabold text-cyan-950 block">
                          {isAr ? `الشركة الأم: ${pickedClient.franchiseName}` : `Parent Company: ${pickedClient.franchiseName}`}
                        </span>
                        <span className="text-[10.5px] text-cyan-800">
                          {isAr ? `الفرع المختار: ${pickedClient.branchName || pickedClient.name}` : `Selected branch: ${pickedClient.branchName || pickedClient.name}`}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setShowCreateModal(false);
                          setShowFranchiseInvoiceModal(true);
                        }}
                        className="px-2.5 py-1.5 bg-cyan-700 hover:bg-cyan-800 text-white rounded-lg text-[10px] font-bold cursor-pointer shrink-0 whitespace-nowrap"
                      >
                        {isAr ? 'فاتورة الفرنشايز بالكامل' : 'Whole Franchise Invoice'}
                      </button>
                    </div>
                    <label className="flex items-center gap-2 cursor-pointer select-none pt-1 border-t border-cyan-200/70">
                      <input
                        type="checkbox"
                        checked={billUnderParentCompany}
                        onChange={(e) => setBillUnderParentCompany(e.target.checked)}
                        className="rounded border-cyan-400 text-cyan-700 focus:ring-cyan-600"
                      />
                      <span className="text-[11px] font-bold text-slate-800">
                        {isAr
                          ? `إصدار الفاتورة باسم الشركة الأم (${pickedClient.franchiseName})`
                          : `Issue invoice under Parent Company Name (${pickedClient.franchiseName})`}
                      </span>
                    </label>
                  </div>
                );
              })()}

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

              {/* Auto-Included Outstanding Balances & Extra/Emergency Visits */}
              {selectedClientId && (pendingCarryForwards.length > 0 || pendingExtraVisits.length > 0) && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 space-y-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-black uppercase tracking-wider text-[10px] text-indigo-900">
                      {isAr ? 'بنود إضافية وأرصدة مرحلة تُضاف للفاتورة' : 'Rollover Balances & Extra / Emergency Visits'}
                    </span>
                    <span className="text-[10px] font-bold font-mono text-indigo-700">
                      {pendingCarryForwards.length + pendingExtraVisits.length} {isAr ? 'بند' : 'available'}
                    </span>
                  </div>

                  {pendingCarryForwards.length > 0 && (
                    <div className="space-y-1.5">
                      <span className="block text-[10px] font-bold text-rose-700 uppercase tracking-wide">
                        {isAr ? 'أرصدة متبقية من فواتير سابقة (بدون تكرار الضريبة)' : 'Previous Outstanding Balances (No double VAT)'}
                      </span>
                      {pendingCarryForwards.map((cf) => {
                        const checked = selectedCarryForwardIds.includes(cf.invoiceId);
                        return (
                          <label
                            key={cf.invoiceId}
                            className={`flex items-start gap-2 p-2.5 rounded-lg border cursor-pointer transition ${
                              checked ? 'bg-white border-rose-300 shadow-xs' : 'bg-white/60 border-slate-200 opacity-75'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedCarryForwardIds((prev) =>
                                  prev.includes(cf.invoiceId) ? prev.filter((id) => id !== cf.invoiceId) : [...prev, cf.invoiceId]
                                )
                              }
                              className="mt-0.5 accent-rose-600 cursor-pointer"
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-slate-900 truncate">
                                  {cf.isPartiallyPaid
                                    ? isAr ? `متبقي دفع جزئي #${cf.invoiceRef}` : `Partial Payment Balance #${cf.invoiceRef}`
                                    : isAr ? `فاتورة غير مدفوعة #${cf.invoiceRef}` : `Unpaid Balance #${cf.invoiceRef}`}
                                </span>
                                <span className="font-mono font-bold text-rose-700 shrink-0">
                                  +AED {cf.outstandingAmount.toFixed(2)}
                                </span>
                              </div>
                              <p className="text-[10px] text-slate-600 mt-0.5 leading-snug">
                                {isAr ? cf.reasonAr : cf.reasonEn}
                              </p>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}

                  {pendingExtraVisits.length > 0 && (
                    <div className="space-y-1.5">
                      <span className="block text-[10px] font-bold text-amber-800 uppercase tracking-wide">
                        {isAr ? 'زيارات إضافية وطارئة (غير مفوترة بعد)' : 'Pending Extra & Emergency Visits'}
                      </span>
                      {pendingExtraVisits.map((ex) => {
                        const key = `${ex.source}_${ex.id}`;
                        const checked = selectedExtraVisitIds.includes(key);
                        return (
                          <label
                            key={key}
                            className={`flex items-start gap-2 p-2.5 rounded-lg border cursor-pointer transition ${
                              checked ? 'bg-white border-amber-300 shadow-xs' : 'bg-white/60 border-slate-200 opacity-75'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedExtraVisitIds((prev) =>
                                  prev.includes(key) ? prev.filter((id) => id !== key) : [...prev, key]
                                )
                              }
                              className="mt-0.5 accent-amber-600 cursor-pointer"
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-slate-900 truncate">
                                  {isAr ? ex.titleAr : ex.title}
                                </span>
                                <span className="font-mono font-bold text-amber-800 shrink-0">
                                  +AED {ex.totalAmountInclVat.toFixed(2)}
                                </span>
                              </div>
                              <p className="text-[10px] text-slate-600 mt-0.5 leading-snug">
                                {ex.date ? `${ex.date} · ` : ''}
                                {isAr ? ex.reasonAr : ex.reason}
                                {invoicePaysVat ? ` (Net ${ex.netAmountExclVat.toFixed(2)} + VAT ${ex.vatAmount.toFixed(2)})` : ''}
                              </p>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}

                  {/* Live Detailed Invoice Total Preview */}
                  <div className="bg-slate-900 text-white rounded-lg p-3 space-y-1 text-[11px] font-mono tabular-nums">
                    <div className="flex justify-between text-slate-300">
                      <span>{isAr ? 'الخدمات الحالية (قبل الضريبة)' : 'Current Services (Net)'}</span>
                      <span>AED {createModalBreakdown.currentNetExclVat.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between text-slate-300">
                      <span>{isAr ? 'ضريبة القيمة المضافة (5%)' : 'VAT (5% on current)'}</span>
                      <span>AED {createModalBreakdown.currentVatAmount.toFixed(2)}</span>
                    </div>
                    {createModalBreakdown.carriedForwardAmount > 0 && (
                      <div className="flex justify-between text-rose-300">
                        <span>{isAr ? 'رصيد سابق مرحّل' : 'Carried-Forward Balance'}</span>
                        <span>+AED {createModalBreakdown.carriedForwardAmount.toFixed(2)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-sm font-black text-emerald-400 border-t border-slate-700 pt-1.5 mt-1">
                      <span>{isAr ? 'الإجمالي الكلي المطلوب' : 'Grand Total Due'}</span>
                      <span>AED {createModalBreakdown.grandTotalDue.toFixed(2)}</span>
                    </div>
                  </div>
                </div>
              )}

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
                <SaveActionButton
                  type="submit"
                  isLoading={isSubmittingInvoice}
                  isAr={isAr}
                  savingText={isAr ? 'جاري الإنشاء...' : 'Generating...'}
                  savedText={isAr ? 'تم الإصدار' : 'Issued'}
                  className="flex-1 py-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-[10px] font-bold uppercase tracking-widest transition flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {isAr ? 'إصدار الفاتورة' : 'Issue Invoice'}
                </SaveActionButton>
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
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
                <span className="block text-[9px] font-bold text-slate-400 uppercase tracking-widest">Selected Client</span>
                <span className="text-sm font-bold text-slate-800 block uppercase tracking-wide">{activeRecord.clientName}</span>
                <div className="grid grid-cols-3 gap-2 pt-2 mt-1 border-t border-slate-200/70 text-[10px] tabular-nums">
                  <div>
                    <span className="block text-slate-400 font-semibold">{isAr ? 'الإجمالي' : 'Total Due'}</span>
                    <span className="font-mono font-bold text-slate-800">AED {(Number(activeRecord.amountDue) || 0).toFixed(2)}</span>
                  </div>
                  <div>
                    <span className="block text-slate-400 font-semibold">{isAr ? 'مدفوع سابقاً' : 'Already Paid'}</span>
                    <span className="font-mono font-bold text-emerald-700">AED {(Number(activeRecord.amountPaid) || 0).toFixed(2)}</span>
                  </div>
                  <div>
                    <span className="block text-slate-400 font-semibold">{isAr ? 'المتبقي' : 'Remaining'}</span>
                    <span className="font-mono font-bold text-rose-700">
                      AED {Math.max(0, (Number(activeRecord.amountDue) || 0) - (Number(activeRecord.amountPaid) || 0)).toFixed(2)}
                    </span>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                  {isAr ? 'مبلغ الدفعة المستلمة الآن (د.إ)' : 'Payment Amount Received Now (AED)'}
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={amountPaid || ''}
                  onChange={(e) => setAmountPaid(Number(e.target.value))}
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 text-xs font-mono font-bold text-slate-800"
                  required
                />
                {(() => {
                  const prevPaid = Number(activeRecord.amountPaid) || 0;
                  const totalDue = Number(activeRecord.amountDue) || 0;
                  const remainingAfter = Math.max(0, Math.round((totalDue - (prevPaid + (Number(amountPaid) || 0))) * 100) / 100);
                  if (remainingAfter > 0.01 && (Number(amountPaid) || 0) > 0) {
                    return (
                      <div className="mt-2 p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[10.5px] font-semibold text-amber-900">
                        {isAr
                          ? `دفعة جزئية: سيتم ترحيل المبلغ المتبقي (AED ${remainingAfter.toFixed(2)}) مع السبب تلقائياً إلى الفاتورة القادمة.`
                          : `Partial payment: Remaining AED ${remainingAfter.toFixed(2)} will automatically carry forward onto the next invoice with its reason.`}
                      </div>
                    );
                  }
                  return null;
                })()}
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                  {isAr ? 'سبب الدفع الجزئي / ملاحظات (يظهر في الفاتورة القادمة)' : 'Partial Payment Reason / Note (Shown on Next Invoice)'}
                </label>
                <input
                  type="text"
                  value={partialPaymentReason}
                  onChange={(e) => setPartialPaymentReason(e.target.value)}
                  placeholder={isAr ? 'مثال: دفع نقدي جزئي والباقي يرحل مع فاتورة الشهر القادم' : 'e.g. Paid half in cash; balance to be settled on next invoice'}
                  className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 text-xs text-slate-800"
                />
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
                <SaveActionButton
                  type="submit"
                  isLoading={isSubmittingPayment}
                  isAr={isAr}
                  savingText={isAr ? 'جاري التسجيل...' : 'Recording...'}
                  savedText={isAr ? 'تم تسجيل السداد' : 'Payment Saved'}
                  className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[10px] font-bold uppercase tracking-widest transition flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {isAr ? 'تسجيل الدفعة' : 'Register Paid Sum'}
                </SaveActionButton>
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
                <SaveActionButton
                  type="submit"
                  isLoading={isSavingEdit}
                  isAr={isAr}
                  savingText={isAr ? 'جاري الحفظ...' : 'Saving...'}
                  savedText={isAr ? 'تم الحفظ' : 'Saved'}
                  className="flex-1 py-3 bg-amber-500 hover:bg-amber-600 text-slate-950 font-black rounded-xl text-[10px] uppercase tracking-widest transition flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {isAr ? 'حفظ التعديلات' : 'Save Changes'}
                </SaveActionButton>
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
                <SaveActionButton
                  onClick={async () => {
                    await showConfirmModal.onConfirm();
                    await new Promise((resolve) => setTimeout(resolve, 600));
                    setShowConfirmModal(null);
                  }}
                  className="flex-1 py-2.5 rounded-xl text-[10px] font-bold uppercase tracking-widest text-white bg-slate-900 hover:bg-slate-800 cursor-pointer transition text-center"
                >
                  Yes, Proceed
                </SaveActionButton>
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

          <div className="flex flex-col max-h-[95vh] w-full max-w-4xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden print:shadow-none print:border-none print:max-h-none">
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
            <div className="bg-slate-100 border-b border-slate-200 px-5 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3 no-print shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-600">
                  {invoiceLang === 'ar' ? 'التصميم:' : 'Layout:'}
                </span>
                <div className="flex flex-wrap bg-slate-200/80 p-1 rounded-xl gap-1">
                  <button
                    type="button"
                    onClick={() => setInvoiceViewMode('client')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                      invoiceViewMode === 'client'
                        ? 'bg-white text-indigo-600 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {invoiceLang === 'ar' ? 'للعميل' : 'Client'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setInvoiceViewMode('accountant')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                      invoiceViewMode === 'accountant'
                        ? 'bg-white text-indigo-600 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {invoiceLang === 'ar' ? 'مفصل (للمحاسب)' : 'Accountant'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setInvoiceViewMode('collection_receipt')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1 ${
                      invoiceViewMode === 'collection_receipt'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Truck className="w-3.5 h-3.5" />
                    <span>{invoiceLang === 'ar' ? 'إيصال تحصيل (PAID)' : 'Field Receipt (PAID)'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setInvoiceViewMode('template')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                      invoiceViewMode === 'template'
                        ? 'bg-white text-indigo-600 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {invoiceLang === 'ar' ? 'قالب مخصص' : 'Custom'}
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-600">
                  {invoiceLang === 'ar' ? 'اللغة:' : 'Language:'}
                </span>
                <div className="flex bg-slate-200/80 p-1 rounded-xl gap-1">
                  <button
                    type="button"
                    onClick={() => setInvoiceLang('en')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                      invoiceLang === 'en'
                        ? 'bg-white text-indigo-600 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    English
                  </button>
                  <button
                    type="button"
                    onClick={() => setInvoiceLang('ar')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                      invoiceLang === 'ar'
                        ? 'bg-white text-indigo-600 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    عربي
                  </button>
                </div>
              </div>
            </div>

            {/* Signature Mode Control Bar (no-print) */}
            <div className="bg-slate-50 border-b border-slate-200 px-5 py-2.5 flex flex-col md:flex-row md:items-center justify-between gap-3 no-print shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                  <PenTool className="w-3.5 h-3.5 text-indigo-600" />
                  <span>{invoiceLang === 'ar' ? 'التوقيع:' : 'Signature:'}</span>
                </div>
                <div className="flex bg-slate-200/70 p-0.5 rounded-lg text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setSignatureMode('physical')}
                    className={`px-3 py-1.5 rounded-md transition cursor-pointer ${
                      signatureMode === 'physical'
                        ? 'bg-white text-indigo-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {invoiceLang === 'ar' ? 'يدوي (للختم)' : 'Physical Stamp'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSignatureMode('digital')}
                    className={`px-3 py-1.5 rounded-md transition cursor-pointer ${
                      signatureMode === 'digital'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {invoiceLang === 'ar' ? 'توقيع إلكتروني' : 'Digital Sign'}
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
                    <SaveActionButton
                      type="button"
                      onClick={handleSaveSignatureToRecord}
                      isLoading={isSavingSignature}
                      isAr={invoiceLang === 'ar'}
                      savingText={invoiceLang === 'ar' ? 'جاري الحفظ...' : 'Saving...'}
                      savedText={invoiceLang === 'ar' ? 'تم الحفظ' : 'Saved'}
                      className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[10px] font-black uppercase tracking-wider transition flex items-center gap-1 cursor-pointer"
                      title="Save these digital signatures permanently to the billing record"
                    >
                      <Save className="w-3 h-3" />
                      <span>{invoiceLang === 'ar' ? 'حفظ بالسجل' : 'Save to Record'}</span>
                    </SaveActionButton>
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
                <OfficialInvoiceSheet
                  record={activePrintRecord}
                  clients={clients}
                  viewMode={invoiceViewMode}
                  lang={invoiceLang}
                  signatureMode={signatureMode}
                  issuerSignature={invoiceIssuerSig}
                  issuerSignerName={invoiceIssuerSigner}
                  clientSignature={invoiceClientSig}
                  clientSignerName={invoiceClientSigner}
                />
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
                              <!-- Share Button & Dropdown -->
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

                        <!-- Floating Sticky Close Button -->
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
          {alertMessage.type === 'success' && (
            <AnimatedCheckmark size={18} strokeWidth={2.6} strokeColor="#059669" circleColor="#10b981" />
          )}
          <span>{alertMessage.text}</span>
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
        let notDueCount = 0;
        let alreadyInvoicedCount = 0;
        let readyToBillCount = 0;
        let estimatedTotal = 0;

        const unifiedFranchiseMap = new Map<string, { franchiseId: string; franchiseName: string; branches: Client[] }>();
        const individualClients: Client[] = [];

        matchedClients.forEach(c => {
          if (c.isFranchise && c.billingResponsible === 'franchise_level' && (c.franchiseName || c.franchiseId)) {
            const fId = (c.franchiseId || '').trim();
            const fName = (c.franchiseName || c.name || '').trim();
            const gKey = fId ? `id:${fId.toLowerCase()}` : `name:${fName.toLowerCase()}`;
            const existing = unifiedFranchiseMap.get(gKey);
            if (existing) {
              existing.branches.push(c);
              if (c.franchiseName?.trim()) existing.franchiseName = c.franchiseName.trim();
            } else {
              unifiedFranchiseMap.set(gKey, {
                franchiseId: fId || `FRN-${fName.replace(/[^a-zA-Z0-9]/g, '').substring(0, 6).toUpperCase() || 'GRP'}`,
                franchiseName: fName,
                branches: [c],
              });
            }
          } else {
            individualClients.push(c);
          }
        });

        type AutoGenPreviewRow = {
          key: string;
          title: string;
          subtitle: string;
          amount: number;
          status: 'prepaid' | 'not_due' | 'invoiced' | 'ready';
          statusNote?: string;
          isConsolidated?: boolean;
        };
        const previewRows: AutoGenPreviewRow[] = [];

        unifiedFranchiseMap.forEach((group, gKey) => {
          const activeBranchesToBill: Client[] = [];
          let groupPrepaid = 0;
          let groupNotDue = 0;
          group.branches.forEach(br => {
            const sched = getClientInvoiceScheduleForMonth(br, parsedTargetDate);
            if (sched.isCoveredPrepaid) {
              coveredCount++;
              groupPrepaid++;
            } else if (!sched.isDue) {
              notDueCount++;
              groupNotDue++;
            } else {
              activeBranchesToBill.push(br);
            }
          });

          const fIdLower = group.franchiseId.toLowerCase();
          const fNameLower = group.franchiseName.toLowerCase();
          const alreadyConsolidated = billingRecords.some(
            r =>
              r.isFranchiseInvoice &&
              r.billingPeriod?.trim().toLowerCase() === autoGenPeriod.trim().toLowerCase() &&
              ((r.franchiseId || '').trim().toLowerCase() === fIdLower ||
                (r.franchiseName || '').trim().toLowerCase() === fNameLower ||
                (r.clientId || '').trim().toLowerCase() === fIdLower)
          );

          const groupTotal = (activeBranchesToBill.length > 0 ? activeBranchesToBill : group.branches).reduce((sum, br) => {
            const sched = getClientInvoiceScheduleForMonth(br, parsedTargetDate);
            return sum + sched.cycleAmount;
          }, 0);

          if (activeBranchesToBill.length === 0) {
            previewRows.push({
              key: `frn_${gKey}`,
              title: `${isAr ? 'الشركة الأم:' : 'Parent Company:'} ${group.franchiseName}`,
              subtitle: isAr
                ? `فاتورة مجمعة (${group.branches.length} فروع)`
                : `Consolidated (${group.branches.length} branches)`,
              amount: groupTotal,
              status: groupNotDue >= groupPrepaid ? 'not_due' : 'prepaid',
              statusNote: groupNotDue >= groupPrepaid ? (isAr ? 'غير مستحق هذا الشهر' : 'Not Due') : undefined,
              isConsolidated: true,
            });
            return;
          }

          if (alreadyConsolidated) {
            alreadyInvoicedCount++;
            previewRows.push({
              key: `frn_${gKey}`,
              title: `${isAr ? 'الشركة الأم:' : 'Parent Company:'} ${group.franchiseName}`,
              subtitle: isAr
                ? `فاتورة مجمعة (${activeBranchesToBill.length} فروع)`
                : `Consolidated (${activeBranchesToBill.length} branches)`,
              amount: groupTotal,
              status: 'invoiced',
              isConsolidated: true,
            });
            return;
          }

          readyToBillCount++;
          estimatedTotal += groupTotal;
          previewRows.push({
            key: `frn_${gKey}`,
            title: `${isAr ? 'الشركة الأم:' : 'Parent Company:'} ${group.franchiseName}`,
            subtitle: isAr
              ? `فاتورة مجمعة (${activeBranchesToBill.length} فروع)`
              : `Consolidated (${activeBranchesToBill.length} branches)`,
            amount: groupTotal,
            status: 'ready',
            isConsolidated: true,
          });
        });

        individualClients.forEach(c => {
          const sched = getClientInvoiceScheduleForMonth(c, parsedTargetDate);
          const price = sched.cycleAmount;
          const basePeriodLabel = c.paymentDuePeriod ? `Period: ${c.paymentDuePeriod}` : (c.paymentDueDayEnd ? `Day ${c.paymentDueDayEnd}` : 'Standard 10th');
          const periodLabel = `${basePeriodLabel} · ${isAr ? sched.cycleLabelAr : sched.cycleLabelEn}`;
          const displayTitle = c.isFranchise && c.branchName ? `${c.name} (${c.branchName})` : c.name;

          const rowKey = c.id || `${c.name}_${displayTitle}`;
          if (sched.isCoveredPrepaid) {
            coveredCount++;
            previewRows.push({ key: rowKey, title: displayTitle, subtitle: periodLabel, amount: price, status: 'prepaid' });
            return;
          }
          if (!sched.isDue) {
            notDueCount++;
            previewRows.push({
              key: rowKey,
              title: displayTitle,
              subtitle: `${periodLabel} · ${isAr ? 'القادم:' : 'Next:'} ${sched.nextDueLabel}`,
              amount: price,
              status: 'not_due',
              statusNote: isAr ? `القادم ${sched.nextDueLabel}` : `Next ${sched.nextDueLabel}`,
            });
            return;
          }
          const alreadyExists = billingRecords.some(r => r.clientId === c.id && r.billingPeriod?.trim().toLowerCase() === autoGenPeriod.trim().toLowerCase());
          if (alreadyExists) {
            alreadyInvoicedCount++;
            previewRows.push({ key: rowKey, title: displayTitle, subtitle: periodLabel, amount: price, status: 'invoiced' });
            return;
          }
          readyToBillCount++;
          estimatedTotal += price;
          previewRows.push({
            key: rowKey,
            title: displayTitle,
            subtitle: sched.cycleMonths > 1 ? `${periodLabel} · ${sched.periodRangeLabel}` : periodLabel,
            amount: price,
            status: 'ready',
          });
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
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 bg-slate-50 p-3.5 rounded-2xl border border-slate-200 text-center">
                  <div className="bg-white p-2 rounded-xl border border-slate-200 shadow-2xs">
                    <span className="block text-[8.5px] font-bold text-slate-400 uppercase">
                      {isAr ? 'العملاء بالفترة' : 'Matched'}
                    </span>
                    <span className="text-sm font-black font-mono text-slate-800">
                      {matchedClients.length}
                    </span>
                  </div>

                  <div className="bg-white p-2 rounded-xl border border-slate-200 shadow-2xs">
                    <span className="block text-[8.5px] font-bold text-emerald-600 uppercase">
                      {isAr ? 'مفوترة مسبقاً' : 'Already Billed'}
                    </span>
                    <span className="text-sm font-black font-mono text-emerald-600">
                      {alreadyInvoicedCount}
                    </span>
                  </div>

                  <div className="bg-white p-2 rounded-xl border border-sky-200 shadow-2xs bg-sky-50/40">
                    <span className="block text-[8.5px] font-bold text-sky-700 uppercase">
                      {isAr ? 'خطة غير مستحقة' : 'Not Due (Cycle)'}
                    </span>
                    <span className="text-sm font-black font-mono text-sky-700">
                      {notDueCount}
                    </span>
                  </div>

                  <div className="bg-white p-2 rounded-xl border border-slate-200 shadow-2xs">
                    <span className="block text-[8.5px] font-bold text-amber-600 uppercase">
                      {isAr ? 'مستثناة (مقدم)' : 'Prepaid Skip'}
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
                    {isAr ? 'قائمة الفواتير المشمولة في هذا النطاق:' : 'Preview of Invoices to Generate in Selected Bracket:'}
                  </span>
                  <div className="max-h-44 overflow-y-auto space-y-1 bg-slate-50 p-2 rounded-xl border border-slate-200">
                    {previewRows.length === 0 ? (
                      <p className="text-center text-slate-400 py-3 text-xs italic">
                        {isAr ? 'لا يوجد عملاء يطابقون هذه الفترة' : 'No clients match this interval'}
                      </p>
                    ) : (
                      previewRows.map(row => (
                        <div
                          key={row.key}
                          className={`flex items-center justify-between p-2 rounded-lg border text-xs ${
                            row.isConsolidated ? 'bg-indigo-50/40 border-indigo-200' : 'bg-white border-slate-200'
                          }`}
                        >
                          <div>
                            <span className="font-bold text-slate-900 block truncate max-w-[260px]">
                              {row.title}
                            </span>
                            <span className="text-[9px] font-mono text-slate-500">
                              {row.subtitle}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-slate-800 text-[11px]">
                              {row.amount.toLocaleString()} AED
                            </span>
                            {row.status === 'prepaid' ? (
                              <span className="px-2 py-0.5 rounded-full text-[8.5px] font-bold bg-amber-100 text-amber-800 border border-amber-200 whitespace-nowrap">
                                {isAr ? 'دفعة مقدمة' : 'Prepaid Skip'}
                              </span>
                            ) : row.status === 'not_due' ? (
                              <span className="px-2 py-0.5 rounded-full text-[8.5px] font-bold bg-sky-100 text-sky-800 border border-sky-200 whitespace-nowrap">
                                {row.statusNote || (isAr ? 'غير مستحق' : 'Not Due')}
                              </span>
                            ) : row.status === 'invoiced' ? (
                              <span className="px-2 py-0.5 rounded-full text-[8.5px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 whitespace-nowrap">
                                {isAr ? 'مفوتر مسبقاً' : 'Invoiced ✓'}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-[8.5px] font-bold bg-indigo-100 text-indigo-800 border border-indigo-200 whitespace-nowrap">
                                {isAr ? 'جاهز للفوترة' : 'Ready'}
                              </span>
                            )}
                          </div>
                        </div>
                      ))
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

                <SaveActionButton
                  type="button"
                  isLoading={isAutoGenerating}
                  disabled={readyToBillCount === 0}
                  isAr={isAr}
                  savingText={isAr ? 'جاري إنشاء الفواتير...' : 'Generating Invoices...'}
                  savedText={isAr ? 'تم الإصدار' : 'Generated'}
                  onClick={() => executeBulkGenerateWithBracket(autoGenPeriod, autoGenBracket)}
                  className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer shadow-md flex items-center gap-2"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>
                    {isAr ? `تأكيد وإنشاء (${readyToBillCount} فاتورة)` : `Generate ${readyToBillCount} Invoices`}
                  </span>
                </SaveActionButton>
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

      {/* CONSOLIDATED FRANCHISE TAX INVOICE MODAL */}
      {showFranchiseInvoiceModal && (
        <FranchiseConsolidatedInvoiceModal
          clients={clients}
          serviceLogs={serviceLogs}
          actorName={currentUser?.name || 'Admin / Accounting'}
          onClose={() => setShowFranchiseInvoiceModal(false)}
          onSuccess={(msg, createdRecord) => {
            triggerAlert(msg, 'success');
            handleOpenInvoice(createdRecord);
          }}
          onError={(msg) => triggerAlert(msg, 'error')}
        />
      )}

    </div>
  );
}
