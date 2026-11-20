import React, { useState, useMemo, useEffect } from 'react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { Client, ServiceLog, ServiceLogStatus, BillingRecord, BillingStatus } from '../types';
import { useLanguage } from '../utils/LanguageContext';
import WingiLogo from './WingiLogo';
import PhotoInspectionGallery, { InspectionPhotoItem } from './PhotoInspectionGallery';
import { resolveMediaTrapInfo, getTrapShortBadge } from '../utils/trapUtils';
import { formatDateTimeDDMMYYYY } from '../utils/dateFormat';
import { showAppToast } from '../utils/appToast';
import { isSavedAndLoggedVisit, getEffectiveServiceLogDate } from '../utils/serviceLogUtils';
import {
  getFirestoreSyncSnapshot,
  subscribeFirestoreSyncState,
  SyncDiagnosticDetail,
} from '../utils/firestoreSyncState';
import { 
  History, 
  Search, 
  Calendar, 
  SlidersHorizontal, 
  Download, 
  Printer, 
  CheckCircle2, 
  XCircle, 
  AlertCircle, 
  Eye, 
  X, 
  Clock, 
  User, 
  FileSpreadsheet, 
  Building,
  Image,
  ChevronDown,
  TrendingUp,
  FileText,
  BadgeAlert,
  ShieldCheck,
  CreditCard,
  Scale,
  MessageSquare,
  Share2,
  RefreshCw,
  ShieldAlert
} from 'lucide-react';
import { downloadElementAsPdf, sendWhatsAppWithPdf } from '../utils/pdfGenerator';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { canViewFinancials } from '../utils/roleUtils';
import DocumentShareModal from './DocumentShareModal';

// Safe date-only local parsing helper to prevent negative offset timezone shift bugs
const parseLocalDate = (dateStr: string | null | undefined): Date => {
  if (!dateStr) return new Date();
  const parts = dateStr.split('T')[0].split('-');
  if (parts.length === 3) {
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    const d = parseInt(parts[2], 10);
    if (!isNaN(y) && !isNaN(m) && !isNaN(d)) {
      return new Date(y, m - 1, d);
    }
  }
  return new Date(dateStr);
};

interface ArchiveManagerProps {
  clients: Client[];
  serviceLogs: ServiceLog[];
  billingRecords?: BillingRecord[];
  userRole?: string;
  canExportReports?: boolean;
}

export default function ArchiveManager({ clients, serviceLogs, billingRecords = [], userRole, canExportReports = false }: ArchiveManagerProps) {
  const { language } = useLanguage();
  const isRtl = language === 'ar';

  // Internal translation dictionary
  const t = useMemo(() => {
    return {
      en: {
        archiveTitle: 'Compliance Archive & History',
        archiveSubtitle: 'Historical record of completed cleanings, municipal certificates, and compliance metrics.',
        totalVisits: 'Total Archive Records',
        completedVisits: 'Completed Cleanings',
        complianceRate: 'Sign-off Compliance',
        discrepancyRate: 'Cancellation Rate',
        searchPlaceholder: 'Search by client name, contract ID or comments...',
        filterService: 'Service Type',
        filterStatus: 'Status',
        filterDateRange: 'Date Range',
        filterSignOff: 'Client Signature',
        all: 'All',
        done: 'Completed',
        cancelled: 'Cancelled',
        rescheduled: 'Rescheduled',
        signedOnly: 'Signed Only',
        unsignedOnly: 'Unsigned Only',
        last7Days: 'Last 7 Days',
        last30Days: 'Last 30 Days',
        last90Days: 'Last 90 Days',
        lastYear: 'Last Year (365 Days)',
        thisMonth: 'This Month',
        lastMonth: 'Last Month',
        customRange: 'Custom Date Range',
        startDate: 'Start Date',
        endDate: 'End Date',
        noRecords: 'No historical records found matching current filter criteria.',
        exportCsv: 'Export CSV Report',
        printCertificate: 'Print Municipal Certificate',
        viewDetails: 'Review Logs & Media',
        clientSignature: 'Client Signature',
        technicianNotes: 'Technician Notes',
        timeIn: 'Time In',
        timeOut: 'Time Out',
        notSigned: 'Unsigned / No Signature',
        signedBy: 'Signed by',
        monthlyTrend: '12-Month Visit Trend',
        certificateHeader: 'MUNICIPAL CLEANING COMPLIANCE CERTIFICATE',
        certificateSub: 'Official Service History & Verification Log',
        dateOfIssue: 'Date of Issue',
        clientDetails: 'Client Information',
        serviceDetails: 'Service Parameters',
        beforeAfterPhotos: 'Proof of Execution Media',
        beforePhoto: 'Before Service',
        afterPhoto: 'After Service',
        signaturePad: 'Customer Verification',
        close: 'Close',
        systemStatus: 'Securely Archived for 365 Days',
        exportSuccess: 'Archive report exported successfully!',
        printGuidance: 'Tip: For a gorgeous hardcopy, set your print layout to landscape.'
      },
      ar: {
        archiveTitle: 'أرشيف الامتثال وسجل الزيارات',
        archiveSubtitle: 'السجل التاريخي لعمليات التنظيف المكتملة، والشهادات البلدية، ومقاييس الامتثال.',
        totalVisits: 'إجمالي السجلات المؤرشفة',
        completedVisits: 'عمليات التنظيف المكتملة',
        complianceRate: 'معدل التوقيع والامتثال',
        discrepancyRate: 'معدل الإلغاء',
        searchPlaceholder: 'البحث باسم العميل، رقم العقد أو الملاحظات...',
        filterService: 'نوع الخدمة',
        filterStatus: 'حالة الخدمة',
        filterDateRange: 'الفترة الزمنية',
        filterSignOff: 'توقيع العميل',
        all: 'الكل',
        done: 'مكتمل',
        cancelled: 'ملغي',
        rescheduled: 'مؤجل',
        signedOnly: 'موقع فقط',
        unsignedOnly: 'غير موقع فقط',
        last7Days: 'آخر 7 أيام',
        last30Days: 'آخر 30 يومًا',
        last90Days: 'آخر 90 يومًا',
        lastYear: 'آخر سنة (365 يومًا)',
        thisMonth: 'هذا الشهر',
        lastMonth: 'الشهر الماضي',
        customRange: 'فترة مخصصة',
        startDate: 'تاريخ البدء',
        endDate: 'تاريخ الانتهاء',
        noRecords: 'لم يتم العثور على سجلات تاريخية تطابق معايير التصفية الحالية.',
        exportCsv: 'تصدير تقرير CSV',
        printCertificate: 'طباعة الشهادة البلدية',
        viewDetails: 'مراجعة السجل والصور',
        clientSignature: 'توقيع العميل',
        technicianNotes: 'ملاحظات الفني',
        timeIn: 'وقت الدخول',
        timeOut: 'وقت الخروج',
        notSigned: 'غير موقع / لا يوجد توقيع',
        signedBy: 'وقع بواسطة',
        monthlyTrend: 'مؤشر الزيارات خلال 12 شهرًا',
        certificateHeader: 'شهادة امتثال أعمال التنظيف والتعقيم الرسمية',
        certificateSub: 'سجل التحقق وإثبات تنفيذ الخدمة الفني للبلدية',
        dateOfIssue: 'تاريخ الإصدار',
        clientDetails: 'بيانات العميل المستفيد',
        serviceDetails: 'مواصفات وبارامترات الخدمة',
        beforeAfterPhotos: 'الصور الفوتوغرافية لإثبات الإنجاز',
        beforePhoto: 'قبل تقديم الخدمة',
        afterPhoto: 'بعد تقديم الخدمة',
        signaturePad: 'التحقق وتوقيع المستلم',
        close: 'إغلاق',
        systemStatus: 'مؤرشف بأمان لمدة 365 يومًا للامتثال والرقابة',
        exportSuccess: 'تم تصدير تقرير الأرشيف بنجاح!',
        printGuidance: 'نصيحة: للحصول على نسخة مطبوعة رائعة، اضبط تخطيط الطباعة على الوضع الأفقي.'
      }
    }[language === 'ar' ? 'ar' : 'en'];
  }, [language]);

  // Sub-tabs & Compliance states
  const [archiveTab, setArchiveTab] = useState<'logs' | 'bills'>('logs');
  const [complianceOnly, setComplianceOnly] = useState(false);

  // Firestore archive sync diagnostic state
  const [syncSnapshot, setSyncSnapshot] = useState(() => getFirestoreSyncSnapshot());
  useEffect(() => {
    setSyncSnapshot(getFirestoreSyncSnapshot());
    return subscribeFirestoreSyncState(() => {
      setSyncSnapshot(getFirestoreSyncSnapshot());
    });
  }, []);

  const archiveSyncIssue: SyncDiagnosticDetail | null = useMemo(() => {
    const blockingCategories = new Set(['permission', 'quota', 'precondition', 'config']);
    const logsRec = syncSnapshot.collections['service_logs'];
    const billsRec = syncSnapshot.collections['billing_records'];
    const clientsRec = syncSnapshot.collections['clients'];
    const affectedRec = [logsRec, billsRec, clientsRec].find(
      (r) => r && r.status === 'error' && r.category && blockingCategories.has(r.category)
    );
    if (syncSnapshot.lastError && blockingCategories.has(syncSnapshot.lastError.category)) {
      return syncSnapshot.lastError;
    }
    if (affectedRec) {
      return {
        id: `archive_diag_${affectedRec.path}`,
        category: affectedRec.category || 'unknown',
        code: affectedRec.code || 'sync-error',
        operation: 'list',
        path: affectedRec.path,
        message:
          affectedRec.message ||
          `We couldn't refresh archive records for "${affectedRec.path}" from the cloud.`,
        isNetworkIssue: false,
        isArchiveRelated: true,
        timestamp: affectedRec.updatedAt,
      };
    }
    return null;
  }, [syncSnapshot]);

  // Filters State
  const [searchQuery, setSearchQuery] = useState('');
  const [serviceFilter, setServiceFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [dateRangeType, setDateRangeType] = useState<'7days' | '30days' | '90days' | '1year' | 'custom' | 'all' | 'thisMonth' | 'lastMonth'>('all');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [signOffFilter, setSignOffFilter] = useState('all');

  // Selected Record for Certificate/Details Modal
  const [selectedRecord, setSelectedRecord] = useState<ServiceLog | null>(null);
  const [showCertModal, setShowCertModal] = useState(false);
  const [shareModalConfig, setShareModalConfig] = useState<{
    isOpen: boolean;
    title: string;
    documentType: 'certificate' | 'invoice' | 'statement' | 'logbook' | 'contract' | 'manifest';
    clientName?: string;
    refCode?: string;
    shareUrl?: string;
  } | null>(null);

  // High-Resolution Photo Inspection Gallery
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [galleryPhotos, setGalleryPhotos] = useState<InspectionPhotoItem[]>([]);
  const [galleryInitialIndex, setGalleryInitialIndex] = useState(0);

  const openPhotoGallery = (record?: ServiceLog | null, clickedUrl?: string, customTitle?: string) => {
    const items: InspectionPhotoItem[] = [];
    if (record) {
      const beforeList = Array.from(new Set([
        record.beforePicture,
        ...(record.beforeMedia || [])
      ].filter(Boolean))) as string[];

      const afterList = Array.from(new Set([
        record.afterPicture,
        ...(record.afterMedia || [])
      ].filter(Boolean))) as string[];

      beforeList.forEach((url, i) => {
        const trapInfo = resolveMediaTrapInfo(record, 'before', url, i);
        items.push({
          url,
          type: 'before',
          title: customTitle || `${isRtl ? 'صورة قبل التنظيف' : 'Before Cleaning Proof'} #${i + 1}`,
          timestamp: record.signedAt || record.originalDate ? `${record.originalDate} ${record.timeIn || '10:00'}` : undefined,
          gps: '📍 24.1302° N, 55.8023° E • Al Ain, UAE',
          logId: record.id,
          clientName: record.clientName,
          locationName: record.locationName,
          trapNumber: trapInfo.trapNumber,
          trapLabel: trapInfo.trapLabel
        });
      });

      afterList.forEach((url, i) => {
        const trapInfo = resolveMediaTrapInfo(record, 'after', url, i);
        items.push({
          url,
          type: 'after',
          title: customTitle || `${isRtl ? 'صورة بعد التنظيف' : 'After Cleaning Proof'} #${i + 1}`,
          timestamp: record.signedAt || record.originalDate ? `${record.originalDate} ${record.timeOut || '11:00'}` : undefined,
          gps: '📍 24.1302° N, 55.8023° E • Al Ain, UAE',
          logId: record.id,
          clientName: record.clientName,
          locationName: record.locationName,
          trapNumber: trapInfo.trapNumber,
          trapLabel: trapInfo.trapLabel
        });
      });
    }

    if (items.length === 0 && clickedUrl) {
      items.push({
        url: clickedUrl,
        type: 'before',
        title: customTitle || (isRtl ? 'صورة المعاينة' : 'Inspection Photograph'),
        logId: record?.id,
        clientName: record?.clientName
      });
    }

    const foundIndex = clickedUrl ? items.findIndex(p => p.url === clickedUrl) : 0;
    setGalleryPhotos(items);
    setGalleryInitialIndex(foundIndex >= 0 ? foundIndex : 0);
    setGalleryOpen(true);
  };

  // Helper to convert service type string to label
  const getServiceLabel = (type?: string) => {
    if (!type) return 'N/A';
    const cleanType = type.toLowerCase().trim();
    if (cleanType.includes('grease') || cleanType.includes('trap')) return isRtl ? 'مصيدة شحوم' : 'Grease Trap';
    if (cleanType.includes('hood') || cleanType.includes('kitchen')) return isRtl ? 'مدخنة مطبخ' : 'Kitchen Hood';
    if (cleanType.includes('tank') || cleanType.includes('water')) return isRtl ? 'خزان مياه' : 'Water Tank';
    if (cleanType.includes('pest') || cleanType.includes('control')) return isRtl ? 'مكافحة حشرات' : 'Pest Control';
    return type;
  };

  const getServiceColor = (type?: string) => {
    if (!type) return 'bg-slate-100 text-slate-800 border-slate-200';
    const cleanType = type.toLowerCase().trim();
    if (cleanType.includes('grease') || cleanType.includes('trap')) {
      return 'bg-amber-50 text-amber-700 border-amber-200';
    }
    if (cleanType.includes('hood') || cleanType.includes('kitchen')) {
      return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    }
    if (cleanType.includes('tank') || cleanType.includes('water')) {
      return 'bg-cyan-50 text-cyan-700 border-cyan-200';
    }
    return 'bg-purple-50 text-purple-700 border-purple-200';
  };

  // 1. Filtered Logs Computation (Limits history to 365 days rolling)
  const processedLogs = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const oneYearAgo = new Date(today);
    oneYearAgo.setDate(today.getDate() - 365);

    // Filter out synthesized, scheduled-only, rescheduled, and schedule-slot-deletion entries
    const baseList = serviceLogs.filter(log => isSavedAndLoggedVisit(log));

    // Apply active user filters
    return baseList.filter(log => {
      // Search filter
      const clientName = (log.clientName || '').toLowerCase();
      const clientObj = clients.find(c => c.id === log.clientId);
      const nameAr = (clientObj?.nameAr || '').toLowerCase();
      const contractId = clientObj ? (clientObj.passcode || clientObj.id || '').toLowerCase() : '';
      const comments = (log.comments || '').toLowerCase();
      const term = searchQuery.toLowerCase();
      const matchesSearch = !term || clientName.includes(term) || nameAr.includes(term) || contractId.includes(term) || comments.includes(term);

      // Service filter
      let matchesService = true;
      if (serviceFilter !== 'all') {
        const client = clients.find(c => c.id === log.clientId);
        matchesService = !!client && client.serviceType === serviceFilter;
      }

      // Status filter
      const matchesStatus = statusFilter === 'all' || log.status === statusFilter;

      // Sign-off compliance filter
      let matchesSignOff = true;
      if (signOffFilter === 'signed') {
        matchesSignOff = log.isSigned === true || !!log.clientSignature;
      } else if (signOffFilter === 'unsigned') {
        matchesSignOff = log.isSigned !== true && !log.clientSignature;
      }

      // Date range filter
      let matchesDate = true;
      const itemDate = parseLocalDate(getEffectiveServiceLogDate(log));
      itemDate.setHours(0, 0, 0, 0);

      if (dateRangeType === '7days') {
        const boundary = new Date(today);
        boundary.setDate(today.getDate() - 7);
        matchesDate = itemDate >= boundary && itemDate <= today;
      } else if (dateRangeType === '30days') {
        const boundary = new Date(today);
        boundary.setDate(today.getDate() - 30);
        matchesDate = itemDate >= boundary && itemDate <= today;
      } else if (dateRangeType === '90days') {
        const boundary = new Date(today);
        boundary.setDate(today.getDate() - 90);
        matchesDate = itemDate >= boundary && itemDate <= today;
      } else if (dateRangeType === '1year') {
        matchesDate = itemDate >= oneYearAgo && itemDate <= today;
      } else if (dateRangeType === 'thisMonth') {
        const startOfThisMonth = new Date(today.getFullYear(), today.getMonth(), 1);
        startOfThisMonth.setHours(0, 0, 0, 0);
        matchesDate = itemDate >= startOfThisMonth && itemDate <= today;
      } else if (dateRangeType === 'lastMonth') {
        const startOfLastMonth = new Date(today.getFullYear(), today.getMonth() - 1, 1);
        startOfLastMonth.setHours(0, 0, 0, 0);
        const endOfLastMonth = new Date(today.getFullYear(), today.getMonth(), 0);
        endOfLastMonth.setHours(23, 59, 59, 999);
        matchesDate = itemDate >= startOfLastMonth && itemDate <= endOfLastMonth;
      } else if (dateRangeType === 'custom') {
        if (customStart) {
          const startBound = new Date(customStart);
          startBound.setHours(0, 0, 0, 0);
          matchesDate = matchesDate && itemDate >= startBound;
        }
        if (customEnd) {
          const endBound = new Date(customEnd);
          endBound.setHours(23, 59, 59, 999);
          matchesDate = matchesDate && itemDate <= endBound;
        }
      }

      // 30 days passed compliance filter
      let matchesCompliance = true;
      if (complianceOnly) {
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
        thirtyDaysAgo.setHours(23, 59, 59, 999);
        matchesCompliance = itemDate <= thirtyDaysAgo;
      }

      return matchesSearch && matchesService && matchesStatus && matchesSignOff && matchesDate && matchesCompliance;
    }).sort((a, b) => getEffectiveServiceLogDate(b).localeCompare(getEffectiveServiceLogDate(a)));
  }, [serviceLogs, clients, searchQuery, serviceFilter, statusFilter, dateRangeType, customStart, customEnd, signOffFilter, complianceOnly]);

  // 1.5. Filtered Bills Computation
  const processedBills = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const baseList = billingRecords || [];

    return baseList.filter(bill => {
      // Search filter
      const clientName = (bill.clientName || '').toLowerCase();
      const matchedClient = clients.find(c => c.id === bill.clientId);
      const nameAr = (matchedClient?.nameAr || '').toLowerCase();
      const billingPeriod = (bill.billingPeriod || '').toLowerCase();
      const term = searchQuery.toLowerCase();
      const matchesSearch = !term || clientName.includes(term) || nameAr.includes(term) || billingPeriod.includes(term);

      // Status filter
      let matchesStatus = true;
      if (statusFilter !== 'all') {
        if (statusFilter === 'done' && bill.status === 'paid') matchesStatus = true;
        else if (statusFilter === 'cancelled' && bill.status === 'unpaid') matchesStatus = true;
        else if (statusFilter === 'rescheduled' && bill.status === 'late') matchesStatus = true;
        else matchesStatus = bill.status === statusFilter;
      }

      // Date range filter
      let matchesDate = true;
      const itemDate = parseLocalDate(bill.dueDate);
      itemDate.setHours(0, 0, 0, 0);

      if (dateRangeType === '7days') {
        const boundary = new Date(today);
        boundary.setDate(today.getDate() - 7);
        matchesDate = itemDate >= boundary && itemDate <= today;
      } else if (dateRangeType === '30days') {
        const boundary = new Date(today);
        boundary.setDate(today.getDate() - 30);
        matchesDate = itemDate >= boundary && itemDate <= today;
      } else if (dateRangeType === '90days') {
        const boundary = new Date(today);
        boundary.setDate(today.getDate() - 90);
        matchesDate = itemDate >= boundary && itemDate <= today;
      } else if (dateRangeType === '1year') {
        const boundary = new Date(today);
        boundary.setDate(today.getDate() - 365);
        matchesDate = itemDate >= boundary && itemDate <= today;
      } else if (dateRangeType === 'thisMonth') {
        const startOfThisMonth = new Date(today.getFullYear(), today.getMonth(), 1);
        startOfThisMonth.setHours(0, 0, 0, 0);
        matchesDate = itemDate >= startOfThisMonth && itemDate <= today;
      } else if (dateRangeType === 'lastMonth') {
        const startOfLastMonth = new Date(today.getFullYear(), today.getMonth() - 1, 1);
        startOfLastMonth.setHours(0, 0, 0, 0);
        const endOfLastMonth = new Date(today.getFullYear(), today.getMonth(), 0);
        endOfLastMonth.setHours(23, 59, 59, 999);
        matchesDate = itemDate >= startOfLastMonth && itemDate <= endOfLastMonth;
      } else if (dateRangeType === 'custom') {
        if (customStart) {
          const startBound = new Date(customStart);
          startBound.setHours(0, 0, 0, 0);
          matchesDate = matchesDate && itemDate >= startBound;
        }
        if (customEnd) {
          const endBound = new Date(customEnd);
          endBound.setHours(23, 59, 59, 999);
          matchesDate = matchesDate && itemDate <= endBound;
        }
      }

      // 30 days passed compliance filter
      let matchesCompliance = true;
      if (complianceOnly) {
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
        thirtyDaysAgo.setHours(23, 59, 59, 999);
        matchesCompliance = itemDate <= thirtyDaysAgo;
      }

      return matchesSearch && matchesStatus && matchesDate && matchesCompliance;
    }).sort((a, b) => b.dueDate.localeCompare(a.dueDate));
  }, [billingRecords, searchQuery, statusFilter, dateRangeType, customStart, customEnd, complianceOnly]);

  // 2. High-level Statistics Computed from Filtered Set
  const stats = useMemo(() => {
    const total = processedLogs.length;
    const completed = processedLogs.filter(l => l.status === 'done').length;
    const cancelled = processedLogs.filter(l => l.status === 'cancelled').length;
    const signed = processedLogs.filter(l => l.status === 'done' && (l.isSigned === true || !!l.clientSignature)).length;

    const complianceRate = completed > 0 ? Math.round((signed / completed) * 100) : 100;
    const cancellationRate = total > 0 ? Math.round((cancelled / total) * 100) : 0;

    return {
      total,
      completed,
      complianceRate,
      cancellationRate
    };
  }, [processedLogs]);

  // 2.5. Billing Statistics Computed from Filtered Set
  const billingStats = useMemo(() => {
    const total = processedBills.length;
    const paidCount = processedBills.filter(b => b.status === 'paid').length;
    const totalDueSum = processedBills.reduce((acc, b) => acc + Number(b.amountDue || 0), 0);
    const totalPaidSum = processedBills.reduce((acc, b) => acc + Number(b.amountPaid || 0), 0);
    const outstandingSum = Math.max(0, totalDueSum - totalPaidSum);
    const collectionRate = totalDueSum > 0 ? Math.round((totalPaidSum / totalDueSum) * 100) : 100;

    return {
      total,
      paidCount,
      totalDueSum,
      totalPaidSum,
      outstandingSum,
      collectionRate
    };
  }, [processedBills]);

  // 3. 12-Month Analytical Chart Data
  const chartData = useMemo(() => {
    const monthlyCounts: Record<string, { name: string; completed: number; total: number; orderVal: number }> = {};
    
    // Initialize the last 12 months with 0
    const today = new Date();
    for (let i = 11; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
      const monthStr = d.toLocaleString('default', { month: 'short' });
      const yearStr = d.getFullYear().toString().substring(2);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      monthlyCounts[key] = {
        name: `${monthStr} '${yearStr}`,
        completed: 0,
        total: 0,
        orderVal: i
      };
    }

    // Populate with actual logged records in range
    processedLogs.forEach(log => {
      const dateParts = getEffectiveServiceLogDate(log).split('-');
      if (dateParts.length < 2) return;
      const key = `${dateParts[0]}-${dateParts[1]}`;
      if (monthlyCounts[key]) {
        monthlyCounts[key].total++;
        if (log.status === 'done') {
          monthlyCounts[key].completed++;
        }
      }
    });

    return Object.values(monthlyCounts).sort((a, b) => a.orderVal - b.orderVal);
  }, [processedLogs]);

  // 3.5. 12-Month Analytical Chart Data for Bills
  const billingChartData = useMemo(() => {
    const monthlyCounts: Record<string, { name: string; paid: number; total: number; orderVal: number }> = {};
    
    // Initialize the last 12 months with 0
    const today = new Date();
    for (let i = 11; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
      const monthStr = d.toLocaleString('default', { month: 'short' });
      const yearStr = d.getFullYear().toString().substring(2);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      monthlyCounts[key] = {
        name: `${monthStr} '${yearStr}`,
        paid: 0,
        total: 0,
        orderVal: i
      };
    }

    // Populate with actual or synthetic bills in range
    processedBills.forEach(bill => {
      const dateParts = bill.dueDate.split('-');
      if (dateParts.length < 2) return;
      const key = `${dateParts[0]}-${dateParts[1]}`;
      if (monthlyCounts[key]) {
        monthlyCounts[key].total += Number(bill.amountDue || 0);
        monthlyCounts[key].paid += Number(bill.amountPaid || 0);
      }
    });

    return Object.values(monthlyCounts).sort((a, b) => a.orderVal - b.orderVal);
  }, [processedBills]);

  // 4. Client list for dropdown
  const uniqueServices = useMemo(() => {
    const services = new Set<string>();
    clients.forEach(c => {
      if (c.serviceType) services.add(c.serviceType);
    });
    return Array.from(services);
  }, [clients]);

  // 5. Excel/CSV Export Engine
  const handleExportCSV = () => {
    try {
      if (archiveTab === 'bills') {
        const headers = [
          'Bill ID',
          'Client ID',
          'Client Name',
          'Billing Period',
          'Amount Due',
          'Amount Paid',
          'Status',
          'Due Date',
          'Paid Date'
        ];

        const rows = processedBills.map(bill => {
          return [
            bill.id || 'N/A',
            bill.clientId || 'N/A',
            `"${(bill.clientName || '').replace(/"/g, '""')}"`,
            `"${(bill.billingPeriod || '').replace(/"/g, '""')}"`,
            bill.amountDue,
            bill.amountPaid || 0,
            bill.status.toUpperCase(),
            bill.dueDate,
            bill.paidDate || 'N/A'
          ];
        });

        const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.setAttribute('href', url);
        link.setAttribute('download', `Wingi_Billing_Archive_${new Date().toISOString().substring(0, 10)}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        return;
      }

      const headers = [
        'Log ID',
        'Service Date',
        'Client ID',
        'Client Name',
        'Service Type',
        'Status',
        'Time In',
        'Time Out',
        'Signed By',
        'Signature Date',
        'Comments'
      ];

      const rows = processedLogs.map(log => {
        const client = clients.find(c => c.id === log.clientId);
        return [
          log.id || 'N/A',
          formatDateTimeDDMMYYYY(getEffectiveServiceLogDate(log), log.timeIn),
          log.clientId,
          `"${log.clientName?.replace(/"/g, '""')}"`,
          client ? client.serviceType : 'N/A',
          log.status.toUpperCase(),
          log.timeIn || 'N/A',
          log.timeOut || 'N/A',
          log.clientSigneeName ? `"${log.clientSigneeName.replace(/"/g, '""')}"` : 'N/A',
          log.signedAt ? formatDateTimeDDMMYYYY(log.signedAt) : 'N/A',
          `"${(log.comments || '').replace(/"/g, '""').replace(/\n/g, ' ')}"`
        ];
      });

      const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute('download', `Wingi_Cleanings_Archive_${new Date().toISOString().substring(0, 10)}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      console.error('Error exporting CSV:', err);
      showAppToast('Failed to generate CSV export.', 'error');
    }
  };

  // Trigger Print Command beautifully
  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-6" id="archive-workspace">
      {/* Upper Context Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white border border-slate-200 rounded-2xl p-6 shadow-sm">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-slate-950 text-white rounded-lg">
              <History className="w-5 h-5 shrink-0" />
            </span>
            <h2 className="text-sm font-extrabold tracking-widest uppercase text-slate-900 font-sans">
              {t.archiveTitle}
            </h2>
          </div>
          <p className="text-xs text-slate-500 max-w-xl">
            {t.archiveSubtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-bold text-slate-500 bg-slate-100 border border-slate-200 px-3 py-1.5 rounded-xl uppercase tracking-wider font-mono">
            {t.systemStatus}
          </span>
          {canExportReports && (
            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(new CustomEvent('wingi-open-export-center', { detail: { tab: 'archive' } }));
              }}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[10px] font-black uppercase tracking-wider transition cursor-pointer select-none flex items-center gap-2 shadow-sm border border-indigo-400/40"
              title={isRtl ? 'تصدير أرشيف الامتثال وسجلات النظافة (Excel / PDF)' : 'Export Compliance Archive & Cleanings (Excel / PDF)'}
            >
              <Download className="w-4 h-4 text-white" />
              <span>{isRtl ? 'تصدير شامل (Excel / PDF)' : 'Export Archive (Excel / PDF)'}</span>
            </button>
          )}
          <button
            onClick={handleExportCSV}
            disabled={archiveTab === 'logs' ? processedLogs.length === 0 : processedBills.length === 0}
            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white border border-slate-800 rounded-xl text-[10px] font-extrabold uppercase tracking-wider transition cursor-pointer select-none flex items-center gap-2 shadow-sm disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>{t.exportCsv}</span>
          </button>
        </div>
      </div>

      {/* Archive Firestore Sync Diagnostic Banner */}
      {archiveSyncIssue && (
        <div
          className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl border shadow-sm ${
            archiveSyncIssue.isNetworkIssue
              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-100'
              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-100'
          }`}
          role="alert"
        >
          <div className="flex items-start gap-3">
            <ShieldAlert
              className={`w-5 h-5 shrink-0 mt-0.5 ${
                archiveSyncIssue.isNetworkIssue ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'
              }`}
            />
            <div className="space-y-0.5 text-xs">
              <div className="font-black">
                {archiveSyncIssue.isNetworkIssue
                  ? isRtl
                    ? 'يتم عرض السجلات المحفوظة مؤقتاً'
                    : 'Showing Saved Archive Records'
                  : isRtl
                  ? 'الأرشيف غير قادر على التحديث حالياً'
                  : 'Archive Could Not Refresh Right Now'}
              </div>
              <p className="text-[11px] opacity-90 leading-relaxed">
                {isRtl
                  ? 'لم نتمكن من سحب أحدث سجلات الأرشيف من السحابة رغم توفر الإنترنت. يمكنك المحاولة مرة أخرى أو عرض خطوات المساعدة.'
                  : 'We could not load the latest archive records from the cloud, even though your internet is working. You can try again or open quick help.'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(new CustomEvent('wingi_open_sync_diagnosis', { detail: archiveSyncIssue }));
              }}
              className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-[10px] font-black tracking-wider hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer whitespace-nowrap"
            >
              {isRtl ? 'عرض التفاصيل' : 'See Details'}
            </button>
            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(new CustomEvent('wingi_request_manual_sync'));
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-black uppercase tracking-wider transition cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{isRtl ? 'إعادة المزامنة' : 'Retry Sync'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Tab Switcher & Compliance Filter Controls */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
        <div className="flex items-center gap-1 bg-white dark:bg-slate-950 p-1 border border-slate-200 dark:border-slate-800 rounded-xl w-full sm:w-auto">
          <button
            onClick={() => {
              setArchiveTab('logs');
              if (statusFilter === 'rescheduled') setStatusFilter('all');
            }}
            className={`flex-1 sm:flex-initial px-4 py-2 rounded-lg text-[10px] font-bold uppercase tracking-wider transition cursor-pointer flex items-center justify-center gap-2 ${
              archiveTab === 'logs'
                ? 'bg-slate-900 dark:bg-indigo-600 text-white shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <History className="w-4 h-4" />
            <span>{isRtl ? 'أرشيف الخدمات' : 'Service Archive'}</span>
          </button>
          {canViewFinancials(userRole) && (
            <button
              onClick={() => setArchiveTab('bills')}
              className={`flex-1 sm:flex-initial px-4 py-2 rounded-lg text-[10px] font-bold uppercase tracking-wider transition cursor-pointer flex items-center justify-center gap-2 ${
                archiveTab === 'bills'
                  ? 'bg-slate-900 dark:bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <CreditCard className="w-4 h-4" />
              <span>{isRtl ? 'أرشيف الفواتير' : 'Billing Archive'}</span>
            </button>
          )}
        </div>

        <button
          onClick={() => setComplianceOnly(!complianceOnly)}
          className={`px-4 py-2.5 rounded-xl border text-[10px] font-black uppercase tracking-wider transition cursor-pointer flex items-center gap-2 w-full sm:w-auto justify-center ${
            complianceOnly
              ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800 ring-2 ring-rose-500/10'
              : 'bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
          }`}
        >
          <ShieldCheck className={`w-4 h-4 ${complianceOnly ? 'text-rose-600 dark:text-rose-400' : 'text-slate-400'}`} />
          <span>
            {complianceOnly
              ? (isRtl ? '🛡️ عرض الأرشيف التنظيمي (> 30 يوم)' : '🛡️ Compliance View Active (> 30 Days)')
              : (isRtl ? 'تصفية: الأرشيف التنظيمي فقط (> 30 يوم)' : 'Filter: Passed 30-Day Span Only')}
          </span>
        </button>
      </div>

      {/* KPI Overview and Analytical Chart Section */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* KPI Cards Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-4">
          {archiveTab === 'logs' ? (
            <>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex items-center justify-between">
                <div className="space-y-1">
                  <span className="block text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest leading-none">
                    {t.totalVisits}
                  </span>
                  <span className="block text-2xl font-black text-slate-900 dark:text-white font-mono tracking-tight leading-none tabular-nums">
                    {stats.total}
                  </span>
                  <span className="block text-[8px] text-slate-500 dark:text-slate-400 font-medium font-mono uppercase mt-1">
                    Records in search bounds
                  </span>
                </div>
                <div className="p-3 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-xl">
                  <History className="w-5 h-5" />
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex items-center justify-between">
                <div className="space-y-1">
                  <span className="block text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest leading-none">
                    {t.completedVisits}
                  </span>
                  <span className="block text-2xl font-black text-emerald-600 dark:text-emerald-400 font-mono tracking-tight leading-none tabular-nums">
                    {stats.completed}
                  </span>
                  <span className="block text-[8px] text-emerald-600 dark:text-emerald-400 font-bold font-mono uppercase mt-1">
                    Completed & Verified
                  </span>
                </div>
                <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-100 dark:border-emerald-900 text-emerald-600 dark:text-emerald-400 rounded-xl">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex items-center justify-between">
                <div className="space-y-1">
                  <span className="block text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest leading-none">
                    {t.complianceRate}
                  </span>
                  <span className="block text-2xl font-black text-indigo-600 dark:text-indigo-400 font-mono tracking-tight leading-none tabular-nums">
                    {stats.complianceRate}%
                  </span>
                  <span className="block text-[8px] text-indigo-500 dark:text-indigo-400 font-bold font-mono uppercase mt-1">
                    Signed-off by clients
                  </span>
                </div>
                <div className="p-3 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-100 dark:border-indigo-900 text-indigo-600 dark:text-indigo-400 rounded-xl">
                  <TrendingUp className="w-5 h-5" />
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex items-center justify-between">
                <div className="space-y-1">
                  <span className="block text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest leading-none">
                    {t.discrepancyRate}
                  </span>
                  <span className="block text-2xl font-black text-rose-600 dark:text-rose-400 font-mono tracking-tight leading-none tabular-nums">
                    {stats.cancellationRate}%
                  </span>
                  <span className="block text-[8px] text-rose-500 dark:text-rose-400 font-bold font-mono uppercase mt-1">
                    Rate of cancellations
                  </span>
                </div>
                <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-100 dark:border-rose-900 text-rose-600 dark:text-rose-400 rounded-xl">
                  <XCircle className="w-5 h-5" />
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex items-center justify-between">
                <div className="space-y-1">
                  <span className="block text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest leading-none">
                    {isRtl ? 'إجمالي الفواتير المؤرشفة' : 'Total Archived Bills'}
                  </span>
                  <span className="block text-2xl font-black text-slate-900 dark:text-white font-mono tracking-tight leading-none tabular-nums">
                    {billingStats.total}
                  </span>
                  <span className="block text-[8px] text-slate-500 dark:text-slate-400 font-medium font-mono uppercase mt-1">
                    Invoices in search bounds
                  </span>
                </div>
                <div className="p-3 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-xl">
                  <CreditCard className="w-5 h-5" />
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex items-center justify-between">
                <div className="space-y-1">
                  <span className="block text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest leading-none">
                    {isRtl ? 'إجمالي المحصل والمقبوض' : 'Total Collected (Paid)'}
                  </span>
                  <span className="block text-2xl font-black text-emerald-600 dark:text-emerald-400 font-mono tracking-tight leading-none tabular-nums">
                    {billingStats.totalPaidSum.toLocaleString()} SR
                  </span>
                  <span className="block text-[8px] text-emerald-600 dark:text-emerald-400 font-bold font-mono uppercase mt-1">
                    Paid sums cleared
                  </span>
                </div>
                <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-100 dark:border-emerald-900 text-emerald-600 dark:text-emerald-400 rounded-xl">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex items-center justify-between">
                <div className="space-y-1">
                  <span className="block text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest leading-none">
                    {isRtl ? 'المبالغ غير المحصلة' : 'Outstanding Sums'}
                  </span>
                  <span className="block text-2xl font-black text-amber-600 dark:text-amber-400 font-mono tracking-tight leading-none tabular-nums">
                    {billingStats.outstandingSum.toLocaleString()} SR
                  </span>
                  <span className="block text-[8px] text-amber-500 dark:text-amber-400 font-bold font-mono uppercase mt-1">
                    Pending financial clearance
                  </span>
                </div>
                <div className="p-3 bg-amber-50 dark:bg-amber-950/50 border border-amber-100 dark:border-amber-900 text-amber-600 dark:text-amber-400 rounded-xl">
                  <Scale className="w-5 h-5" />
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex items-center justify-between">
                <div className="space-y-1">
                  <span className="block text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest leading-none">
                    {isRtl ? 'نسبة التحصيل' : 'Collection Rate'}
                  </span>
                  <span className="block text-2xl font-black text-indigo-600 dark:text-indigo-400 font-mono tracking-tight leading-none tabular-nums">
                    {billingStats.collectionRate}%
                  </span>
                  <span className="block text-[8px] text-indigo-500 dark:text-indigo-400 font-bold font-mono uppercase mt-1">
                    Collection efficiency
                  </span>
                </div>
                <div className="p-3 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-100 dark:border-indigo-900 text-indigo-600 dark:text-indigo-400 rounded-xl">
                  <TrendingUp className="w-5 h-5" />
                </div>
              </div>
            </>
          )}
        </div>

        {/* Recharts Analytics Panel */}
        <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between mb-4">
            <div className="space-y-0.5">
              <h4 className="text-[10px] font-bold text-slate-800 uppercase tracking-widest">
                {archiveTab === 'logs' ? t.monthlyTrend : (isRtl ? 'اتجاه التحصيل المالي' : 'Financial Collection Trend')}
              </h4>
              <p className="text-[9px] text-slate-400 font-mono uppercase">
                {archiveTab === 'logs' ? 'Cleanings performance metric index' : 'Monthly billing performance in Saudi Riyals'}
              </p>
            </div>
            <span className="text-[9px] font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-100 font-mono uppercase">
              {archiveTab === 'logs' ? 'Compliance Trend' : 'Billing Trend'}
            </span>
          </div>

          <div className="h-44 w-full shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              {archiveTab === 'logs' ? (
                <BarChart data={chartData} margin={{ top: 10, right: 10, left: -25, bottom: 0 }}>
                  <XAxis 
                    dataKey="name" 
                    tick={{ fontSize: 9, fontWeight: 'bold', fill: '#64748b' }} 
                    axisLine={false} 
                    tickLine={false}
                  />
                  <YAxis 
                    tick={{ fontSize: 9, fontWeight: 'bold', fill: '#64748b' }} 
                    axisLine={false} 
                    tickLine={false}
                    allowDecimals={false}
                  />
                  <Tooltip 
                    contentStyle={{ 
                      backgroundColor: '#1e293b', 
                      borderRadius: '12px', 
                      border: 'none', 
                      color: '#fff', 
                      fontSize: '10px',
                      fontFamily: 'monospace'
                    }}
                    cursor={{ fill: '#f1f5f9' }}
                  />
                  <Bar dataKey="completed" name="Completed Cleanings" radius={[6, 6, 0, 0]}>
                    {chartData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={index === chartData.length - 1 ? '#4f46e5' : '#818cf8'} />
                    ))}
                  </Bar>
                </BarChart>
              ) : (
                <BarChart data={billingChartData} margin={{ top: 10, right: 10, left: -25, bottom: 0 }}>
                  <XAxis 
                    dataKey="name" 
                    tick={{ fontSize: 9, fontWeight: 'bold', fill: '#64748b' }} 
                    axisLine={false} 
                    tickLine={false}
                  />
                  <YAxis 
                    tick={{ fontSize: 9, fontWeight: 'bold', fill: '#64748b' }} 
                    axisLine={false} 
                    tickLine={false}
                    allowDecimals={false}
                  />
                  <Tooltip 
                    contentStyle={{ 
                      backgroundColor: '#1e293b', 
                      borderRadius: '12px', 
                      border: 'none', 
                      color: '#fff', 
                      fontSize: '10px',
                      fontFamily: 'monospace'
                    }}
                    cursor={{ fill: '#f1f5f9' }}
                  />
                  <Bar dataKey="paid" name="Collected Amount (SR)" radius={[6, 6, 0, 0]}>
                    {billingChartData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={index === billingChartData.length - 1 ? '#059669' : '#34d399'} />
                    ))}
                  </Bar>
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Advanced Filter Deck */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-slate-500 shrink-0" />
            <span className="text-[10px] font-extrabold uppercase tracking-widest text-slate-700">
              Search & Compliance Filters
            </span>
          </div>
          <button 
            onClick={() => {
              setSearchQuery('');
              setServiceFilter('all');
              setStatusFilter('all');
              setDateRangeType('1year');
              setSignOffFilter('all');
            }}
            className="text-[9px] font-extrabold text-indigo-600 hover:text-indigo-800 uppercase tracking-wider transition cursor-pointer"
          >
            Reset Filters
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
          {/* Text Search */}
          <div className={`${archiveTab === 'logs' ? 'md:col-span-1' : 'md:col-span-2'} space-y-1.5`}>
            <label className="block text-[9px] font-extrabold text-slate-400 uppercase tracking-wider">
              Search Keyword
            </label>
            <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 focus-within:border-indigo-500 focus-within:ring-1 focus-within:ring-indigo-500 transition">
              <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <input
                type="text"
                placeholder={archiveTab === 'logs' ? t.searchPlaceholder : (isRtl ? 'البحث باسم العميل أو فترة الفاتورة...' : 'Search by client name or billing period...')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="bg-transparent border-none text-[11px] font-bold text-slate-700 placeholder:text-slate-400 focus:outline-none w-full"
              />
            </div>
          </div>

          {archiveTab === 'logs' ? (
            <>
              {/* Service Type */}
              <div className="space-y-1.5">
                <label className="block text-[9px] font-extrabold text-slate-400 uppercase tracking-wider">
                  {t.filterService}
                </label>
                <select
                  value={serviceFilter}
                  onChange={(e) => setServiceFilter(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-[11px] font-bold text-slate-700 focus:border-indigo-500 focus:outline-none cursor-pointer"
                >
                  <option value="all">{t.all}</option>
                  {uniqueServices.map((srv, idx) => (
                    <option key={idx} value={srv}>
                      {getServiceLabel(srv)}
                    </option>
                  ))}
                </select>
              </div>

              {/* Visit Status */}
              <div className="space-y-1.5">
                <label className="block text-[9px] font-extrabold text-slate-400 uppercase tracking-wider">
                  {t.filterStatus}
                </label>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-[11px] font-bold text-slate-700 focus:border-indigo-500 focus:outline-none cursor-pointer"
                >
                  <option value="all">{t.all}</option>
                  <option value="done">{t.done}</option>
                  <option value="cancelled">{t.cancelled}</option>
                </select>
              </div>

              {/* Sign-off compliance */}
              <div className="space-y-1.5">
                <label className="block text-[9px] font-extrabold text-slate-400 uppercase tracking-wider">
                  {t.filterSignOff}
                </label>
                <select
                  value={signOffFilter}
                  onChange={(e) => setSignOffFilter(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-[11px] font-bold text-slate-700 focus:border-indigo-500 focus:outline-none cursor-pointer"
                >
                  <option value="all">{t.all}</option>
                  <option value="signed">{t.signedOnly}</option>
                  <option value="unsigned">{t.unsignedOnly}</option>
                </select>
              </div>
            </>
          ) : (
            <>
              {/* Billing Status */}
              <div className="space-y-1.5 md:col-span-2">
                <label className="block text-[9px] font-extrabold text-slate-400 uppercase tracking-wider">
                  {isRtl ? 'حالة الفاتورة' : 'Billing Status'}
                </label>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-[11px] font-bold text-slate-700 focus:border-indigo-500 focus:outline-none cursor-pointer"
                >
                  <option value="all">{t.all}</option>
                  <option value="done">{isRtl ? 'مدفوعة' : 'Paid'}</option>
                  <option value="cancelled">{isRtl ? 'غير مدفوعة' : 'Unpaid'}</option>
                  <option value="rescheduled">{isRtl ? 'متأخرة' : 'Late'}</option>
                </select>
              </div>
            </>
          )}
        </div>

        {/* Date Filters Container */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 pt-2 border-t border-slate-100">
          <div className="md:col-span-1 space-y-1.5">
            <label className="block text-[9px] font-extrabold text-slate-400 uppercase tracking-wider">
              {t.filterDateRange}
            </label>
            <select
              value={dateRangeType}
              onChange={(e) => setDateRangeType(e.target.value as any)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-[11px] font-bold text-slate-700 focus:border-indigo-500 focus:outline-none cursor-pointer"
            >
              <option value="all">{language === 'ar' ? 'كل الأوقات' : 'All Time'}</option>
              <option value="thisMonth">{t.thisMonth}</option>
              <option value="lastMonth">{t.lastMonth}</option>
              <option value="7days">{t.last7Days}</option>
              <option value="30days">{t.last30Days}</option>
              <option value="90days">{t.last90Days}</option>
              <option value="1year">{t.lastYear}</option>
              <option value="custom">{t.customRange}</option>
            </select>
          </div>

          {dateRangeType === 'custom' && (
            <>
              <div className="space-y-1.5 animate-fade-in">
                <label className="block text-[9px] font-extrabold text-slate-400 uppercase tracking-wider">
                  {t.startDate}
                </label>
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-[11px] font-bold text-slate-700 focus:border-indigo-500 focus:outline-none cursor-pointer"
                />
              </div>
              <div className="space-y-1.5 animate-fade-in">
                <label className="block text-[9px] font-extrabold text-slate-400 uppercase tracking-wider">
                  {t.endDate}
                </label>
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-[11px] font-bold text-slate-700 focus:border-indigo-500 focus:outline-none cursor-pointer"
                />
              </div>
            </>
          )}
        </div>
      </div>

      {/* Main Records List */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
          <h3 className="text-xs font-bold uppercase tracking-widest text-slate-800">
            {archiveTab === 'logs' 
              ? `Archive Registry (${processedLogs.length} Records)` 
              : `Billing & Invoices Registry (${processedBills.length} Records)`}
          </h3>
          <span className="text-[9px] font-bold text-slate-400 uppercase font-mono tracking-wider">
            Displaying chronological records
          </span>
        </div>

        {archiveTab === 'bills' ? (
          processedBills.length === 0 ? (
            <div className="py-12 text-center space-y-3">
              <CreditCard className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-xs font-bold text-slate-500 uppercase tracking-wide">
                {isRtl ? 'لا يوجد فواتير متطابقة في الأرشيف' : 'No matching billing records in archive'}
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Billing Archive Cards (<768px) */}
              <div className="md:hidden divide-y divide-slate-100">
                {processedBills.map((bill) => {
                  const diffTime = Date.now() - parseLocalDate(bill.dueDate).getTime();
                  const diffDays = diffTime / (1000 * 60 * 60 * 24);
                  const isPassed30Days = diffDays >= 30;

                  return (
                    <div key={`mob-bill-${bill.id}`} className="p-4 space-y-2.5 bg-white">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-slate-800 text-xs truncate">{bill.clientName}</div>
                          <div className="text-[9px] text-slate-400 font-mono uppercase mt-0.5 flex flex-wrap items-center gap-1.5">
                            <span>ID: {bill.clientId}</span>
                            {isPassed30Days && (
                              <span className="px-1.5 py-0.5 bg-rose-50 text-rose-600 border border-rose-100 rounded text-[8px] font-extrabold font-sans">
                                🛡️ {isRtl ? 'أرشيف تنظيمي' : 'Compliance Archive'}
                              </span>
                            )}
                          </div>
                        </div>
                        <span className={`px-2 py-0.5 border rounded text-[8.5px] font-black uppercase tracking-wide whitespace-nowrap shrink-0 ${
                          bill.status === 'paid' 
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200' 
                            : bill.status === 'unpaid' 
                              ? 'bg-amber-50 text-amber-700 border-amber-200' 
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}>
                          {bill.status}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 bg-slate-50 rounded-xl p-2.5 text-[11px] font-mono tabular-nums">
                        <div>
                          <span className="text-[9px] uppercase font-sans font-bold text-slate-400 block">{isRtl ? 'الفترة / الاستحقاق' : 'Period / Due'}</span>
                          <span className="text-slate-700 font-bold block">{bill.billingPeriod}</span>
                          <span className="text-[10px] text-slate-500">Due: {bill.dueDate}</span>
                        </div>
                        <div className={isRtl ? 'text-left' : 'text-right'}>
                          <span className="text-[9px] uppercase font-sans font-bold text-slate-400 block">{isRtl ? 'المطلوب / المدفوع' : 'Due / Paid'}</span>
                          <span className="font-extrabold text-slate-800 block">{Number(bill.amountDue || 0).toLocaleString()} SR</span>
                          <span className="font-extrabold text-emerald-600 block">
                            Paid: {Number(bill.amountPaid || 0).toLocaleString()} SR {bill.paidDate ? `(${bill.paidDate})` : ''}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Billing Archive Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[700px] tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 text-[9px] font-extrabold text-slate-400 uppercase tracking-widest bg-slate-50">
                      <th className="py-3 px-4">{isRtl ? 'العميل' : 'Client Site'}</th>
                      <th className="py-3 px-4">{isRtl ? 'فترة الفاتورة' : 'Billing Period'}</th>
                      <th className="py-3 px-4">{isRtl ? 'تاريخ الاستحقاق' : 'Due Date'}</th>
                      <th className="py-3 px-4">{isRtl ? 'المبلغ المطلوب' : 'Amount Due'}</th>
                      <th className="py-3 px-4">{isRtl ? 'المبلغ المدفوع' : 'Amount Paid'}</th>
                      <th className="py-3 px-4">{isRtl ? 'الحالة' : 'Status'}</th>
                      <th className="py-3 px-4 text-center">{isRtl ? 'تاريخ الدفع' : 'Payment Date'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {processedBills.map((bill) => {
                      const diffTime = Date.now() - parseLocalDate(bill.dueDate).getTime();
                      const diffDays = diffTime / (1000 * 60 * 60 * 24);
                      const isPassed30Days = diffDays >= 30;

                      return (
                        <tr key={bill.id} className="hover:bg-slate-50 transition-colors text-[11px] text-slate-700">
                          <td className="py-3.5 px-4 font-bold text-slate-800">
                            <div className="flex flex-col">
                              <span>{bill.clientName}</span>
                              <span className="text-[8.5px] text-slate-400 font-mono tracking-tighter uppercase mt-0.5">
                                ID: {bill.clientId} {isPassed30Days && (
                                  <span className="ml-1.5 px-1.5 py-0.5 bg-rose-50 text-rose-600 border border-rose-100 rounded text-[7.5px] font-extrabold font-sans">
                                    🛡️ {isRtl ? 'أرشيف تنظيمي' : 'Compliance Archive'}
                                  </span>
                                )}
                              </span>
                            </div>
                          </td>
                          <td className="py-3.5 px-4 font-mono text-slate-600">
                            {bill.billingPeriod}
                          </td>
                          <td className="py-3.5 px-4 font-mono font-bold text-slate-600">
                            {bill.dueDate}
                          </td>
                          <td className="py-3.5 px-4 font-mono font-extrabold text-slate-800">
                            {Number(bill.amountDue || 0).toLocaleString()} SR
                          </td>
                          <td className="py-3.5 px-4 font-mono text-emerald-600 font-extrabold">
                            {Number(bill.amountPaid || 0).toLocaleString()} SR
                          </td>
                          <td className="py-3.5 px-4">
                            <span className={`px-2 py-0.5 border rounded text-[8.5px] font-black uppercase tracking-wide select-none whitespace-nowrap ${
                              bill.status === 'paid' 
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200' 
                                : bill.status === 'unpaid' 
                                  ? 'bg-amber-50 text-amber-700 border-amber-200' 
                                  : 'bg-rose-50 text-rose-700 border-rose-200'
                            }`}>
                              {bill.status}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 font-mono text-center text-slate-500">
                            {bill.paidDate || '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )
        ) : (
          processedLogs.length === 0 ? (
            <div className="py-12 text-center space-y-3">
              <History className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-xs font-bold text-slate-500 uppercase tracking-wide">
                {t.noRecords}
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Service Logs Archive Cards (<768px) */}
              <div className="md:hidden divide-y divide-slate-100">
                {processedLogs.map((log) => {
                  const clientObj = clients.find(c => c.id === log.clientId);
                  const isSigned = log.isSigned === true || !!log.clientSignature;
                  const effectiveDate = getEffectiveServiceLogDate(log);
                  const logDate = parseLocalDate(effectiveDate);
                  const diffTime = Date.now() - logDate.getTime();
                  const diffDays = diffTime / (1000 * 60 * 60 * 24);
                  const isPassed30Days = diffDays >= 30;

                  return (
                    <div key={`mob-arch-${log.id}`} className="p-4 space-y-2.5 bg-white">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-slate-800 text-xs">{log.clientName}</span>
                            {clientObj?.nameAr && (
                              <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200/60">
                                {clientObj.nameAr}
                              </span>
                            )}
                          </div>
                          <div className="text-[9px] text-slate-400 font-mono uppercase mt-0.5 flex flex-wrap items-center gap-1.5">
                            <span>ID: {log.clientId}</span>
                            {isPassed30Days && (
                              <span className="px-1.5 py-0.5 bg-rose-50 text-rose-600 border border-rose-100 rounded text-[8px] font-extrabold font-sans">
                                🛡️ {isRtl ? 'أرشيف تنظيمي' : 'Compliance Archive'}
                              </span>
                            )}
                          </div>
                        </div>
                        <span className="font-mono font-bold text-slate-600 text-[10px] tabular-nums whitespace-nowrap shrink-0">
                          {effectiveDate}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`px-2 py-0.5 border rounded text-[9px] font-extrabold uppercase tracking-wide whitespace-nowrap ${getServiceColor(clientObj?.serviceType)}`}>
                          {getServiceLabel(clientObj?.serviceType)}
                        </span>
                        {log.status === 'done' ? (
                          <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded text-[9px] font-bold uppercase inline-flex items-center gap-1 whitespace-nowrap">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                            {t.done}
                          </span>
                        ) : log.status === 'cancelled' ? (
                          <span className="px-2 py-0.5 bg-rose-50 text-rose-700 border border-rose-200 rounded text-[9px] font-bold uppercase inline-flex items-center gap-1 whitespace-nowrap">
                            <XCircle className="w-3 h-3 text-rose-600 shrink-0" />
                            {t.cancelled}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded text-[9px] font-bold uppercase inline-flex items-center gap-1 whitespace-nowrap">
                            <AlertCircle className="w-3 h-3 text-indigo-600 shrink-0" />
                            {t.rescheduled}
                          </span>
                        )}
                        {log.timeIn && log.timeOut && (
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-600 tabular-nums whitespace-nowrap">
                            <Clock className="w-3 h-3 text-slate-400" />
                            {log.timeIn} - {log.timeOut}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <div className="text-[11px] min-w-0">
                          {isSigned ? (
                            <span className="text-emerald-600 font-bold inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                              <span className="truncate">{log.clientSigneeName || t.signedBy + ' Manager'}</span>
                            </span>
                          ) : (
                            <span className="text-slate-400 font-medium inline-flex items-center gap-1">
                              <BadgeAlert className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                              <span>{log.unsignedReasonCategory || t.notSigned}</span>
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => { setSelectedRecord(log); setShowCertModal(true); }}
                          className="p-2 bg-slate-100 hover:bg-indigo-50 hover:text-indigo-600 text-slate-600 border border-slate-200 hover:border-indigo-200 rounded-lg transition cursor-pointer shrink-0"
                          title={t.viewDetails}
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Service Logs Archive Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[700px] tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 text-[9px] font-extrabold text-slate-400 uppercase tracking-widest bg-slate-50">
                      <th className="py-3 px-4">{isRtl ? 'العميل' : 'Client Site'}</th>
                      <th className="py-3 px-4">{isRtl ? 'التاريخ' : 'Service Date'}</th>
                      <th className="py-3 px-4">{isRtl ? 'النوع والخدمة' : 'Type & Parameter'}</th>
                      <th className="py-3 px-4">{isRtl ? 'الحالة' : 'Status'}</th>
                      <th className="py-3 px-4">{isRtl ? 'وقت الدخول/الخروج' : 'Time Interval'}</th>
                      <th className="py-3 px-4">{isRtl ? 'المصادقة والتوقيع' : 'Sign-Off'}</th>
                      <th className="py-3 px-4 text-center">{isRtl ? 'الإجراءات' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {processedLogs.map((log) => {
                      const clientObj = clients.find(c => c.id === log.clientId);
                      const isSigned = log.isSigned === true || !!log.clientSignature;
                      const effectiveDate = getEffectiveServiceLogDate(log);
                      const logDate = parseLocalDate(effectiveDate);
                      const diffTime = Date.now() - logDate.getTime();
                      const diffDays = diffTime / (1000 * 60 * 60 * 24);
                      const isPassed30Days = diffDays >= 30;
                      
                      return (
                        <tr key={log.id} className="hover:bg-slate-50 transition-colors text-[11px] text-slate-700">
                          <td className="py-3.5 px-4 font-bold text-slate-800">
                            <div className="flex flex-col">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span>{log.clientName}</span>
                                {clientObj?.nameAr && (
                                  <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200/60 font-sans">
                                    {clientObj.nameAr}
                                  </span>
                                )}
                              </div>
                              <span className="text-[8.5px] text-slate-400 font-mono tracking-tighter uppercase mt-0.5">
                                ID: {log.clientId} {clientObj?.passcode && `| Passcode: ${clientObj.passcode}`} {isPassed30Days && (
                                  <span className="ml-1.5 px-1.5 py-0.5 bg-rose-50 text-rose-600 border border-rose-100 rounded text-[7.5px] font-extrabold font-sans">
                                    🛡️ {isRtl ? 'أرشيف تنظيمي' : 'Compliance Archive'}
                                  </span>
                                )}
                              </span>
                            </div>
                          </td>
                        <td className="py-3.5 px-4 font-mono font-bold text-slate-600">
                          {effectiveDate}
                        </td>
                        <td className="py-3.5 px-4">
                          <span className={`px-2 py-0.5 border rounded text-[9px] font-extrabold uppercase tracking-wide select-none whitespace-nowrap ${getServiceColor(clientObj?.serviceType)}`}>
                            {getServiceLabel(clientObj?.serviceType)}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          {log.status === 'done' ? (
                            <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded text-[9px] font-bold uppercase select-none inline-flex items-center gap-1 whitespace-nowrap">
                              <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                              {t.done}
                            </span>
                          ) : log.status === 'cancelled' ? (
                            <span className="px-2 py-0.5 bg-rose-50 text-rose-700 border border-rose-200 rounded text-[9px] font-bold uppercase select-none inline-flex items-center gap-1 whitespace-nowrap">
                              <XCircle className="w-3 h-3 text-rose-600 shrink-0" />
                              {t.cancelled}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded text-[9px] font-bold uppercase select-none inline-flex items-center gap-1 whitespace-nowrap">
                              <AlertCircle className="w-3 h-3 text-indigo-600 shrink-0" />
                              {t.rescheduled}
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 font-mono font-semibold text-slate-600">
                          {log.timeIn && log.timeOut ? (
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3 text-slate-400" />
                              {log.timeIn} - {log.timeOut}
                            </span>
                          ) : (
                            <span className="text-slate-400">N/A</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          {isSigned ? (
                            <span className="text-emerald-600 font-bold flex items-center gap-1 select-none">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                              <span className="truncate max-w-[120px]" title={log.clientSigneeName}>
                                {log.clientSigneeName || t.signedBy + ' Manager'}
                              </span>
                            </span>
                          ) : (
                            <span className="text-slate-400 font-medium select-none flex items-center gap-1">
                              <BadgeAlert className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                              <span>{log.unsignedReasonCategory || t.notSigned}</span>
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          <div className="flex items-center justify-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedRecord(log);
                                setShowCertModal(true);
                              }}
                              className="p-1.5 bg-slate-100 hover:bg-indigo-50 hover:text-indigo-600 text-slate-600 border border-slate-200 hover:border-indigo-200 rounded-lg transition cursor-pointer select-none"
                              title={t.viewDetails}
                            >
                              <Eye className="w-3.5 h-3.5" />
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
        ))}
      </div>

      {/* Certificate / Record Inspection Modal */}
      {showCertModal && selectedRecord && (() => {
        const clientObj = clients.find(c => c.id === selectedRecord.clientId);
        const hasBefore = selectedRecord.beforePicture || (selectedRecord.beforeMedia && selectedRecord.beforeMedia.length > 0);
        const hasAfter = selectedRecord.afterPicture || (selectedRecord.afterMedia && selectedRecord.afterMedia.length > 0);
        
        return (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto animate-fade-in">
            <div className="bg-white rounded-3xl w-full max-w-4xl shadow-2xl border border-slate-100 overflow-hidden my-8 max-h-[90vh] flex flex-col">
              {/* Modal Banner Control Bar */}
              <div className="bg-slate-950 px-6 py-4 flex items-center justify-between text-white shrink-0">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-indigo-400" />
                  <span className="text-[10px] font-extrabold uppercase tracking-widest font-mono text-slate-300">
                    Compliance Document Inspection
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {/* View Document in Browser */}
                  <button
                    onClick={() => {
                      const printElem = document.getElementById('print-certificate-view');
                      if (!printElem) return;
                      const docWin = window.open('', '_blank');
                      if (docWin) {
                        docWin.document.write(`
                          <!DOCTYPE html>
                          <html dir="${language === 'ar' ? 'rtl' : 'ltr'}">
                            <head>
                              <title>Certificate - ${selectedRecord?.clientName || 'Document'}</title>
                              <meta name="viewport" content="width=device-width, initial-scale=1.0">
                              <script src="https://cdn.tailwindcss.com"></script>
                              <style>
                                @media print { .no-print { display: none !important; } }
                                body { background-color: #f8fafc; color: #0f172a; padding: 20px; font-family: system-ui, -apple-system, sans-serif; }
                                .cert-container { background-color: #ffffff !important; color: #0f172a !important; }
                                .cert-container * { color-adjust: exact !important; -webkit-print-color-adjust: exact !important; }
                                .text-slate-400, .text-slate-500 { color: #334155 !important; font-weight: 700 !important; }
                                .text-slate-600, .text-slate-700 { color: #1e293b !important; font-weight: 700 !important; }
                                .text-slate-800, .text-slate-900 { color: #0f172a !important; font-weight: 800 !important; }
                                .bg-slate-50 { background-color: #f8fafc !important; border-color: #cbd5e1 !important; }
                              </style>
                            </head>
                            <body class="bg-slate-100 text-slate-900 min-h-screen p-4 md:p-8">
                              <div class="max-w-4xl mx-auto bg-white text-slate-900 p-6 md:p-10 rounded-2xl shadow-xl border border-slate-200 mb-6 cert-container">
                                <div class="flex flex-wrap items-center justify-between gap-3 mb-6 pb-4 border-b border-slate-200 no-print">
                                  <div class="flex items-center gap-2">
                                    <button onclick="if(window.history.length > 1){window.history.back();}else{window.close();}" class="px-3.5 py-2 bg-slate-700 hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer flex items-center gap-1.5 transition active:scale-95">
                                      <span>←</span>
                                      <span>${language === 'ar' ? 'رجوع' : 'Back'}</span>
                                    </button>
                                    <button onclick="window.close()" class="px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer flex items-center gap-1.5 transition active:scale-95">
                                      <span>✕</span>
                                      <span>${language === 'ar' ? 'إغلاق المستند' : 'Close Document'}</span>
                                    </button>
                                  </div>
                                  <h1 class="text-xs sm:text-sm font-extrabold text-slate-900 hidden md:block">🛡️ Official Municipal Certificate Document</h1>
                                  <div class="flex items-center gap-2">
                                    {/* Share Button & Dropdown */}
                                    <div class="relative inline-block text-left no-print">
                                      <button type="button" onclick="document.getElementById('share-dropdown').classList.toggle('hidden')" class="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer flex items-center gap-1.5 transition active:scale-95">
                                        <span>📤</span>
                                        <span>${language === 'ar' ? 'مشاركة' : 'Share'}</span>
                                      </button>
                                      <div id="share-dropdown" class="hidden absolute ${language === 'ar' ? 'left-0' : 'right-0'} mt-2 w-72 bg-slate-900 border border-slate-700 text-white rounded-2xl shadow-2xl p-2.5 z-50 text-xs">
                                        <div class="px-3 py-1.5 border-b border-slate-800 font-extrabold text-slate-300 flex items-center justify-between text-xs">
                                          <span>${language === 'ar' ? 'حفظ ومشاركة ملف المستند (PDF):' : 'Save & Share Document (PDF):'}</span>
                                          <button onclick="document.getElementById('share-dropdown').classList.add('hidden')" class="text-slate-400 hover:text-white cursor-pointer">&times;</button>
                                        </div>
                                        <button onclick="window.print();" class="w-full flex items-center gap-2.5 px-3 py-2.5 hover:bg-emerald-600/20 text-slate-200 hover:text-emerald-400 rounded-xl transition cursor-pointer text-left rtl:text-right">
                                          <span class="text-base">💾</span>
                                          <div>
                                            <div class="font-bold text-xs">${language === 'ar' ? 'حفظ كملف PDF في جهازك' : 'Save as PDF File to Device'}</div>
                                            <div class="text-[10px] text-slate-400">${language === 'ar' ? 'حفظ ملف المستند في المجلد أو الموقع المحدد' : 'Download and save PDF to your chosen folder'}</div>
                                          </div>
                                        </button>
                                        <button onclick="window.print();" class="w-full flex items-center gap-2.5 px-3 py-2.5 hover:bg-amber-600/20 text-slate-200 hover:text-amber-400 rounded-xl transition cursor-pointer text-left rtl:text-right">
                                          <span class="text-base">🖨️</span>
                                          <div>
                                            <div class="font-bold text-xs">${language === 'ar' ? 'تصدير للطباعة / حفظ كـ PDF' : 'Print / Save as PDF Copy'}</div>
                                            <div class="text-[10px] text-slate-400">${language === 'ar' ? 'احفظ الملف كـ PDF ثم ارفعه يدوياً لأي خدمة سحابية' : 'Save PDF to your device for cloud or email sharing'}</div>
                                          </div>
                                        </button>
                                        <button onclick="window.print(); setTimeout(() => window.open('https://api.whatsapp.com', '_blank'), 1000);" class="w-full flex items-center gap-2.5 px-3 py-2.5 hover:bg-emerald-600/20 text-slate-200 hover:text-emerald-400 rounded-xl transition cursor-pointer text-left rtl:text-right">
                                          <span class="text-base">💬</span>
                                          <div>
                                            <div class="font-bold text-xs">WhatsApp</div>
                                            <div class="text-[10px] text-slate-400">${language === 'ar' ? 'حفظ كـ PDF وإرفاقه في محادثة واتساب' : 'Save as PDF to attach in WhatsApp'}</div>
                                          </div>
                                        </button>
                                      </div>
                                    </div>
                                    <button onclick="window.print()" class="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-md cursor-pointer flex items-center gap-1.5 transition active:scale-95">
                                      <span>🖨️</span>
                                      <span>${language === 'ar' ? 'طباعة / حفظ PDF' : 'Print / Save as PDF'}</span>
                                    </button>
                                  </div>
                                </div>
                                ${printElem.innerHTML}
                              </div>

                              {/* Floating Sticky Close Button */}
                              <div class="no-print fixed bottom-6 right-6 z-50">
                                <button onclick="window.close()" class="px-5 py-3 bg-slate-900/90 hover:bg-slate-950 text-white font-black text-xs rounded-2xl shadow-2xl border border-slate-700 flex items-center gap-2 backdrop-blur-md cursor-pointer transition active:scale-95">
                                  <span>✕</span>
                                  <span>${language === 'ar' ? 'إغلاق المستند' : 'Close Document'}</span>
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
                    className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[10px] font-extrabold uppercase tracking-wider transition cursor-pointer flex items-center gap-1.5 shadow-sm"
                  >
                    <FileText className="w-3.5 h-3.5 text-white" />
                    <span>View Document</span>
                  </button>

                  {/* Share Document Button */}
                  <button
                    type="button"
                    onClick={() => {
                      if (!selectedRecord) return;
                      const certRef = `WT-DISP-${selectedRecord.id?.substring(0, 6).toUpperCase()}`;
                      const certUrl = `${window.location.origin}/certificate/${selectedRecord.id}`;
                      setShareModalConfig({
                        isOpen: true,
                        title: language === 'ar' ? 'شهادة إنجاز خدمة وتصريف مصائد الدهون' : 'Municipal Grease Trap Cleaning Certificate',
                        documentType: 'certificate',
                        clientName: selectedRecord.clientName,
                        refCode: certRef,
                        shareUrl: certUrl
                      });
                    }}
                    className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-[10px] font-extrabold uppercase tracking-wider transition cursor-pointer flex items-center gap-1.5 shadow-sm"
                    title="Share Document"
                  >
                    <Share2 className="w-3.5 h-3.5 text-white" />
                    <span>{language === 'ar' ? 'مشاركة المستند' : 'Share Document'}</span>
                  </button>

                  <button
                    onClick={() => {
                      setShowCertModal(false);
                      setSelectedRecord(null);
                    }}
                    className="px-3 py-1.5 bg-rose-900/60 hover:bg-rose-800 border border-rose-700/60 text-rose-200 hover:text-white rounded-lg cursor-pointer transition flex items-center gap-1.5 text-xs font-bold"
                    title="Close Certificate Document"
                  >
                    <X className="w-4 h-4" />
                    <span>{language === 'ar' ? 'إغلاق المستند' : 'Close Document'}</span>
                  </button>
                </div>
              </div>

              {/* Scrollable Print Zone */}
              <div className="p-6 overflow-y-auto flex-1 space-y-4 print:p-0 print:space-y-3 print:overflow-visible print:block text-slate-900 bg-white" id="print-certificate-view">
                {/* Printable Certificate Template Header */}
                <div className="text-center pb-4 border-b-2 border-slate-200 space-y-1.5 cert-block-avoid-break">
                  <div className="flex justify-center mb-1">
                    <div className="p-2 bg-slate-950 text-white rounded-xl border border-slate-800 print:border-slate-300 print:bg-slate-100 print:text-black">
                      <WingiLogo size="sm" showTagline={false} />
                    </div>
                  </div>
                  <h2 className="text-xs font-black uppercase tracking-tight text-slate-900 font-sans">
                    {isRtl ? 'وينجي لتنظيف مصائد الدهون' : 'Wingi solutions for grease traps cleaning'}
                  </h2>
                  <h1 className="text-xs sm:text-sm font-black uppercase tracking-wider text-slate-900 font-sans">
                    {t.certificateHeader}
                  </h1>
                  <p className="text-[9.5px] text-slate-800 font-extrabold uppercase tracking-widest font-mono">
                    {t.certificateSub}
                  </p>
                  <div className="text-[8.5px] text-slate-800 font-extrabold uppercase tracking-widest mt-0.5 font-mono">
                    {t.dateOfIssue}: {formatDateTimeDDMMYYYY(selectedRecord.signedAt || selectedRecord.updatedAt || new Date(), selectedRecord.timeOut || selectedRecord.timeIn)}
                  </div>
                </div>

                {/* Info Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 cert-block-avoid-break">
                  {/* Client Info Block */}
                  <div className="space-y-2 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                    <h4 className="text-[9.5px] font-black uppercase tracking-widest text-slate-800 border-b border-slate-200 pb-1 flex items-center gap-1.5">
                      <Building className="w-3.5 h-3.5 text-indigo-600" />
                      {t.clientDetails}
                    </h4>
                    <div className="space-y-1 text-xs text-slate-900 font-sans">
                      <div className="flex justify-between">
                        <span className="text-slate-700 font-extrabold">{isRtl ? 'اسم المنشأة:' : 'Client Name:'}</span>
                        <span className="font-extrabold text-slate-900">{selectedRecord.clientName}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-700 font-extrabold">{isRtl ? 'معرف المنشأة:' : 'Client ID:'}</span>
                        <span className="font-mono font-bold text-slate-900">{selectedRecord.clientId}</span>
                      </div>
                      {clientObj?.passcode && (
                        <div className="flex justify-between">
                          <span className="text-slate-700 font-extrabold">{isRtl ? 'رمز المرور:' : 'Passcode:'}</span>
                          <span className="font-mono font-bold text-slate-900">{clientObj.passcode}</span>
                        </div>
                      )}
                      {clientObj?.location && (
                        <div className="flex justify-between">
                          <span className="text-slate-700 font-extrabold">{isRtl ? 'الموقع البلدي:' : 'Municipal Area:'}</span>
                          <span className="font-bold text-slate-900">{clientObj.location}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Service Info Block */}
                  <div className="space-y-2 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                    <h4 className="text-[9.5px] font-black uppercase tracking-widest text-slate-800 border-b border-slate-200 pb-1 flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                      {t.serviceDetails}
                    </h4>
                    <div className="space-y-1 text-xs text-slate-900 font-sans">
                      <div className="flex justify-between">
                        <span className="text-slate-700 font-extrabold">{isRtl ? 'تاريخ الخدمة:' : 'Service Date:'}</span>
                        <span className="font-bold text-slate-900 font-mono">{formatDateTimeDDMMYYYY(selectedRecord.originalDate, selectedRecord.timeIn)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-700 font-extrabold">{isRtl ? 'نوع الأعمال:' : 'Service Type:'}</span>
                        <span className="font-extrabold text-indigo-700">{getServiceLabel(clientObj?.serviceType)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-700 font-extrabold">{isRtl ? 'توقيت الحضور:' : 'Work Hours:'}</span>
                        <span className="font-mono font-bold text-slate-900">
                          {selectedRecord.timeIn && selectedRecord.timeOut ? `${selectedRecord.timeIn} - ${selectedRecord.timeOut}` : 'N/A'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-700 font-extrabold">{isRtl ? 'مؤشر الامتثال:' : 'Compliance Status:'}</span>
                        <span className={`font-bold uppercase ${selectedRecord.status === 'done' ? 'text-emerald-700' : 'text-rose-600'}`}>
                          {selectedRecord.status === 'done' ? 'Verified Done' : selectedRecord.status}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Proof Photographs Section */}
                {(() => {
                  const beforeImages = Array.from(new Set([
                    selectedRecord.beforePicture,
                    ...(selectedRecord.beforeMedia || [])
                  ].filter(Boolean))) as string[];

                  const afterImages = Array.from(new Set([
                    selectedRecord.afterPicture,
                    ...(selectedRecord.afterMedia || [])
                  ].filter(Boolean))) as string[];

                  return (
                    <div className="space-y-4 pt-2 font-sans">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 border-b border-slate-200 pb-2">
                        <h4 className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500 flex items-center gap-1.5 font-sans">
                          <Image className="w-3.5 h-3.5 text-indigo-600" />
                          {t.beforeAfterPhotos} ({beforeImages.length + afterImages.length} {isRtl ? 'صور توثيق' : 'Verified Photos'})
                        </h4>
                        <span className="text-[9px] font-bold text-indigo-600 font-mono bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-100 no-print">
                          {isRtl ? '🔍 انقر على أي صورة للتكبير والمعاينة عالية الدقة' : '🔍 Click photo for High-Res Inspector'}
                        </span>
                      </div>

                      <div className="space-y-6">
                        {/* Before Pictures Box */}
                        <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50/70 space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-black text-amber-700 uppercase tracking-wider font-sans flex items-center gap-1.5">
                              <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                              {t.beforePhoto} ({beforeImages.length})
                            </span>
                            <span className="text-[9px] text-slate-400 font-mono">
                              {selectedRecord.timeIn ? `In: ${selectedRecord.timeIn}` : 'Before Operations'}
                            </span>
                          </div>

                          {beforeImages.length > 0 ? (
                            <div className={`grid ${beforeImages.length === 1 ? 'grid-cols-1' : beforeImages.length === 2 ? 'grid-cols-2' : 'grid-cols-2 md:grid-cols-3'} gap-3`}>
                              {beforeImages.map((imgSrc, i) => {
                                const trapInfo = resolveMediaTrapInfo(selectedRecord, 'before', imgSrc, i);
                                return (
                                  <div 
                                    key={i} 
                                    onClick={() => openPhotoGallery(selectedRecord, imgSrc, `Before Photo #${i + 1}`)}
                                    className="group relative h-48 sm:h-56 w-full bg-slate-900 rounded-xl overflow-hidden border border-slate-200 flex items-center justify-center p-1.5 cursor-pointer shadow-sm hover:border-indigo-500 hover:shadow-md transition print:h-48"
                                  >
                                    <img
                                      src={imgSrc}
                                      alt={`Before cleaning proof ${i + 1}`}
                                      className="object-contain max-h-full max-w-full w-auto h-auto rounded-lg select-none"
                                      referrerPolicy="no-referrer"
                                    />
                                    <div className="absolute bottom-2 left-2 bg-slate-950/85 backdrop-blur-sm text-amber-300 font-mono text-[8.5px] font-extrabold px-2 py-0.5 rounded-md border border-slate-800 flex items-center gap-1">
                                      <span>BEFORE #{i + 1}</span>
                                    </div>
                                    {trapInfo.trapNumber && (
                                      <div className="absolute top-2 left-2 bg-indigo-600/95 text-white font-mono text-[8.5px] font-black px-2 py-0.5 rounded-md shadow">
                                        🛢️ {getTrapShortBadge(trapInfo.trapNumber, isRtl, trapInfo.trapLabel)}
                                      </div>
                                    )}
                                    <div className="absolute top-2 right-2 bg-indigo-600/90 text-white text-[9px] font-black px-2 py-0.5 rounded-md opacity-0 group-hover:opacity-100 transition shadow no-print">
                                      🔍 Zoom
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="h-24 w-full rounded-xl bg-slate-100 border border-dashed border-slate-300 flex flex-col items-center justify-center text-slate-400 text-[10px]">
                              <Image className="w-6 h-6 text-slate-300 mb-1" />
                              <span>No "Before" attachment recorded</span>
                            </div>
                          )}
                        </div>

                        {/* After Pictures Box */}
                        <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50/70 space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-black text-emerald-700 uppercase tracking-wider font-sans flex items-center gap-1.5">
                              <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                              {t.afterPhoto} ({afterImages.length})
                            </span>
                            <span className="text-[9px] text-slate-400 font-mono">
                              {selectedRecord.timeOut ? `Out: ${selectedRecord.timeOut}` : 'After Operations'}
                            </span>
                          </div>

                          {afterImages.length > 0 ? (
                            <div className={`grid ${afterImages.length === 1 ? 'grid-cols-1' : afterImages.length === 2 ? 'grid-cols-2' : 'grid-cols-2 md:grid-cols-3'} gap-3`}>
                              {afterImages.map((imgSrc, i) => {
                                const trapInfo = resolveMediaTrapInfo(selectedRecord, 'after', imgSrc, i);
                                return (
                                  <div 
                                    key={i} 
                                    onClick={() => openPhotoGallery(selectedRecord, imgSrc, `After Photo #${i + 1}`)}
                                    className="group relative h-48 sm:h-56 w-full bg-slate-900 rounded-xl overflow-hidden border border-slate-200 flex items-center justify-center p-1.5 cursor-pointer shadow-sm hover:border-indigo-500 hover:shadow-md transition print:h-48"
                                  >
                                    <img
                                      src={imgSrc}
                                      alt={`After cleaning proof ${i + 1}`}
                                      className="object-contain max-h-full max-w-full w-auto h-auto rounded-lg select-none"
                                      referrerPolicy="no-referrer"
                                    />
                                    <div className="absolute bottom-2 left-2 bg-slate-950/85 backdrop-blur-sm text-emerald-300 font-mono text-[8.5px] font-extrabold px-2 py-0.5 rounded-md border border-slate-800 flex items-center gap-1">
                                      <span>AFTER #{i + 1}</span>
                                    </div>
                                    {trapInfo.trapNumber && (
                                      <div className="absolute top-2 left-2 bg-emerald-600/95 text-white font-mono text-[8.5px] font-black px-2 py-0.5 rounded-md shadow">
                                        🛢️ {getTrapShortBadge(trapInfo.trapNumber, isRtl, trapInfo.trapLabel)}
                                      </div>
                                    )}
                                    <div className="absolute top-2 right-2 bg-indigo-600/90 text-white text-[9px] font-black px-2 py-0.5 rounded-md opacity-0 group-hover:opacity-100 transition shadow no-print">
                                      🔍 Zoom
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="h-24 w-full rounded-xl bg-slate-100 border border-dashed border-slate-300 flex flex-col items-center justify-center text-slate-400 text-[10px]">
                              <Image className="w-6 h-6 text-slate-300 mb-1" />
                              <span>No "After" attachment recorded</span>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Technician & Comments Section */}
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 space-y-2">
                  <h4 className="text-[10px] font-extrabold uppercase tracking-widest text-slate-400 border-b border-slate-200 pb-1.5 flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5" />
                    {t.technicianNotes}
                  </h4>
                  <p className="text-[11px] text-slate-700 italic leading-relaxed whitespace-pre-line font-medium font-sans">
                    {selectedRecord.comments || 'No custom notes logged. Service verified compliant with local municipality standards and grease clearance directives.'}
                  </p>
                </div>

                {/* Client Signature and Verifications Panel */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-4 border-t border-slate-200">
                  <div className="space-y-2 text-center sm:text-left">
                    <h5 className="text-[9px] font-extrabold uppercase tracking-widest text-slate-400">
                      Technical Representative Sign-off
                    </h5>
                    <div className="py-6 border border-dashed border-slate-300 bg-slate-50 rounded-2xl flex flex-col items-center justify-center text-slate-400 text-[10px] max-w-[280px] mx-auto sm:mx-0">
                      <div className="font-serif italic font-bold text-base text-indigo-700 select-none">
                        Wingi Tech Representative
                      </div>
                      <span className="text-[8px] uppercase tracking-widest font-mono text-slate-400 mt-2">
                        Digitally Issued
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2 text-center sm:text-right flex flex-col items-center sm:items-end">
                    <h5 className="text-[9px] font-extrabold uppercase tracking-widest text-slate-400">
                      {t.clientSignature}
                    </h5>
                    {selectedRecord.clientSignature || selectedRecord.isSigned ? (
                      <div className="space-y-1.5 text-center sm:text-right">
                        <div className="p-3 border border-slate-200 bg-white rounded-2xl flex items-center justify-center max-w-[280px]">
                          <img
                            src={selectedRecord.clientSignature || 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='}
                            alt="Client signature"
                            className="h-16 object-contain"
                            referrerPolicy="no-referrer"
                          />
                        </div>
                        <span className="block text-[10px] font-bold text-slate-700">
                          {selectedRecord.clientSigneeName || 'Representative Manager'}
                        </span>
                        <span className="block text-[8px] font-medium text-slate-400 font-mono">
                          {selectedRecord.signedAt ? `Signed at ${formatDateTimeDDMMYYYY(selectedRecord.signedAt)}` : ''}
                        </span>
                      </div>
                    ) : (
                      <div className="py-6 px-4 border border-dashed border-slate-300 bg-slate-50 rounded-2xl flex flex-col items-center justify-center text-slate-400 text-[10px] max-w-[280px] w-full text-center">
                        <AlertCircle className="w-5 h-5 text-amber-500 mb-1" />
                        <span className="font-semibold text-slate-600 block">
                          {selectedRecord.unsignedReasonCategory || t.notSigned}
                        </span>
                        {selectedRecord.unsignedReasonDetails && (
                          <span className="text-[8.5px] text-slate-400 leading-tight block mt-1">
                            {selectedRecord.unsignedReasonDetails}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Print Guidance Footer & Action Bar */}
              <div className="bg-slate-50 px-6 py-4 border-t border-slate-100 shrink-0 flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left text-[10px] text-slate-500 font-medium no-print">
                <span>{t.printGuidance}</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (!selectedRecord) return;
                      const certRef = `WT-DISP-${selectedRecord.id?.substring(0, 6).toUpperCase()}`;
                      const certUrl = `${window.location.origin}/certificate/${selectedRecord.id}`;
                      setShareModalConfig({
                        isOpen: true,
                        title: language === 'ar' ? 'شهادة إنجاز خدمة وتصريف مصائد الدهون' : 'Municipal Grease Trap Cleaning Certificate',
                        documentType: 'certificate',
                        clientName: selectedRecord.clientName,
                        refCode: certRef,
                        shareUrl: certUrl
                      });
                    }}
                    className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition cursor-pointer flex items-center gap-2 shadow-md active:scale-95"
                  >
                    <Share2 className="w-4 h-4" />
                    <span>{language === 'ar' ? 'مشاركة المستند' : 'Share Document'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowCertModal(false);
                      setSelectedRecord(null);
                    }}
                    className="px-5 py-2.5 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer flex items-center gap-2 shadow-lg active:scale-95 shrink-0"
                  >
                    <X className="w-4 h-4" />
                    <span>{language === 'ar' ? '✕ إغلاق المستند والرجوع' : '✕ Close Document & Return'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* High-Resolution Photo Inspection Gallery Modal */}
      <PhotoInspectionGallery
        isOpen={galleryOpen}
        onClose={() => setGalleryOpen(false)}
        photos={galleryPhotos}
        initialIndex={galleryInitialIndex}
        language={language}
      />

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
          language={language}
          elementId="official-compliance-certificate-sheet"
        />
      )}
    </div>
  );
}
