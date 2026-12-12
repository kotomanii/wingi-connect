import React, { useState, useMemo } from 'react';
import {
  Building2,
  MapPin,
  Clock,
  ArrowRight,
  Search,
  X,
  FileCheck,
  Calendar,
  CreditCard,
  MessageSquare,
  AlertTriangle,
  Link as LinkIcon,
  Copy,
  Check,
  ExternalLink,
  ShieldCheck,
  Eye,
  CheckCircle2,
  Filter,
  QrCode,
  Printer,
  PlusCircle,
  AlertOctagon,
} from 'lucide-react';
import { Client, ServiceLog, BillingRecord, ServiceRequest, ClientReport, OffDay } from '../types';
import {
  isSavedAndLoggedVisit,
  getEffectiveServiceLogDate,
  compareServiceLogsByDateDesc,
  normalizeServiceDateISO,
} from '../utils/serviceLogUtils';
import { computeScheduledVisits, getFrequencyIntervalDays } from '../utils/scheduleEngine';
import { generateSecureFranchiseUrl, generateSecurePortalUrl } from '../utils/portalAuth';
import { formatDateDDMMYYYY } from '../utils/dateFormat';

interface FranchiseOverviewDashboardProps {
  franchiseName: string;
  franchiseId: string;
  branches: Client[];
  serviceLogs: ServiceLog[];
  billingRecords: BillingRecord[];
  serviceRequests?: ServiceRequest[];
  clientReports?: ClientReport[];
  offDays?: OffDay[];
  language: 'en' | 'ar';
  seniorMode?: boolean;
  onSelectBranch: (branch: Client) => void;
  onOpenCertificate: (log: ServiceLog, branch: Client) => void;
  onShowBranchQr?: (branch: Client, latestLog: ServiceLog | null) => void;
  onPayInvoice?: (bill: BillingRecord) => void;
  onViewInvoice?: (bill: BillingRecord) => void;
  onRequestServiceForBranch?: (branch: Client) => void;
  onExitFranchise?: () => void;
}

const normalizeIdStrict = (id?: string) => (id || '').trim().toUpperCase();
const normalizeIdDigits = (id?: string) => normalizeIdStrict(id).replace(/^CL[-_\s]*/i, '').replace(/[-_\s]/g, '');

const doesRecordMatchBranch = (
  recordClientId: string | undefined,
  recordClientName: string | undefined,
  branch: Client
): boolean => {
  const bId = normalizeIdStrict(branch.id);
  const bDigits = normalizeIdDigits(branch.id);
  const rId = normalizeIdStrict(recordClientId);
  const rDigits = normalizeIdDigits(recordClientId);

  if (rId && bId) {
    if (rId === bId) return true;
    if (bDigits && rDigits && rDigits === bDigits) return true;
    return false;
  }

  const rName = (recordClientName || '').trim().toLowerCase();
  if (!rName) return false;
  const bBranchName = (branch.branchName || '').trim().toLowerCase();
  const bFullName = (branch.name || '').trim().toLowerCase();
  const bNameAr = (branch.nameAr || '').trim().toLowerCase();

  if (bBranchName && rName === bBranchName) return true;
  if (bFullName && rName === bFullName) return true;
  if (bNameAr && rName === bNameAr) return true;
  return false;
};

export const FranchiseOverviewDashboard: React.FC<FranchiseOverviewDashboardProps> = ({
  franchiseName,
  franchiseId,
  branches,
  serviceLogs,
  billingRecords,
  serviceRequests = [],
  clientReports = [],
  offDays = [],
  language,
  seniorMode = false,
  onSelectBranch,
  onOpenCertificate,
  onShowBranchQr,
  onPayInvoice,
  onViewInvoice,
  onRequestServiceForBranch,
  onExitFranchise,
}) => {
  const isAr = language === 'ar';
  const [activeSubTab, setActiveSubTab] = useState<'branches' | 'logs' | 'schedules' | 'billing' | 'requests'>('branches');

  // Directory filters
  const [searchTerm, setSearchTerm] = useState('');

  // Logs filters
  const [selectedBranchFilter, setSelectedBranchFilter] = useState<string>('all');
  const [logSearchQuery, setLogSearchQuery] = useState('');
  const [logDateFrom, setLogDateFrom] = useState('');
  const [logDateTo, setLogDateTo] = useState('');
  const [logsIssuesOnly, setLogsIssuesOnly] = useState(false);

  // Schedule filters
  const [scheduleBranchFilter, setScheduleBranchFilter] = useState<string>('all');
  const [scheduleStatusFilter, setScheduleStatusFilter] = useState<'all' | 'pending' | 'rescheduled' | 'done'>('all');

  // Billing filters
  const [billBranchFilter, setBillBranchFilter] = useState<string>('all');
  const [billStatusFilter, setBillStatusFilter] = useState<'all' | 'unpaid' | 'paid'>('all');

  // Requests & issues filters
  const [reqBranchFilter, setReqBranchFilter] = useState<string>('all');

  // Copy toast feedback
  const [copiedLink, setCopiedLink] = useState<string | null>(null);

  const franchiseUrl = useMemo(() => {
    const rep = branches[0];
    return generateSecureFranchiseUrl({
      franchiseId: franchiseId || rep?.franchiseId,
      franchiseName: franchiseName || rep?.franchiseName,
      passcode: rep?.passcode,
      id: rep?.id,
    });
  }, [branches, franchiseId, franchiseName]);

  const handleCopyLink = (url: string, key: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard && url) {
      navigator.clipboard.writeText(url).catch(() => {});
      setCopiedLink(key);
      setTimeout(() => setCopiedLink(null), 2500);
    }
  };

  const resolveBranchForRecord = (clientId?: string, clientName?: string): Client | undefined => {
    if (clientId) {
      const strictMatch = branches.find((b) => normalizeIdStrict(b.id) === normalizeIdStrict(clientId));
      if (strictMatch) return strictMatch;
      const digitMatch = branches.find((b) => {
        const d1 = normalizeIdDigits(b.id);
        const d2 = normalizeIdDigits(clientId);
        return Boolean(d1 && d2 && d1 === d2);
      });
      if (digitMatch) return digitMatch;
    }
    if (clientName) {
      const q = clientName.trim().toLowerCase();
      return branches.find(
        (b) =>
          (b.branchName || '').trim().toLowerCase() === q ||
          (b.name || '').trim().toLowerCase() === q ||
          (b.nameAr || '').trim().toLowerCase() === q
      );
    }
    return undefined;
  };

  // All saved & logged visits attributed to branches in this franchise
  const franchiseLogs = useMemo(() => {
    const fIdUpper = normalizeIdStrict(franchiseId);
    const seenIds = new Set<string>();
    const list: ServiceLog[] = [];

    for (const log of serviceLogs) {
      if (!isSavedAndLoggedVisit(log)) continue;
      if (log.id && seenIds.has(log.id)) continue;

      const matchedBranch = branches.find((b) => doesRecordMatchBranch(log.clientId, log.clientName, b));
      const directFranchiseMatch = Boolean(fIdUpper && normalizeIdStrict(log.clientId) === fIdUpper);

      if (matchedBranch || directFranchiseMatch) {
        if (log.id) seenIds.add(log.id);
        list.push(log);
      }
    }

    return list.sort(compareServiceLogsByDateDesc);
  }, [serviceLogs, branches, franchiseId]);

  // 30-Day computed schedule across all franchise branches using unified scheduleEngine
  const networkScheduleItems = useMemo(() => {
    if (branches.length === 0) return [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const rangeEnd = new Date(today);
    rangeEnd.setDate(today.getDate() + 30);
    rangeEnd.setHours(23, 59, 59, 999);

    return computeScheduledVisits({
      clients: branches,
      serviceLogs,
      offDays,
      rangeStart: today,
      rangeEnd,
      includeCancelled: false,
    }).sort((a, b) => a.currentDateStr.localeCompare(b.currentDateStr));
  }, [branches, serviceLogs, offDays]);

  // Consolidated billing across all branches & parent-company franchise invoices
  const franchiseBills = useMemo(() => {
    const seen = new Set<string>();
    const rows: BillingRecord[] = [];
    const fIdLower = (franchiseId || '').trim().toLowerCase();
    const fNameLower = (franchiseName || '').trim().toLowerCase();

    for (const bill of billingRecords) {
      if (bill.id && seen.has(bill.id)) continue;
      const matchesBranch = branches.some((b) => doesRecordMatchBranch(bill.clientId, bill.clientName, b));
      const matchesParent = Boolean(
        bill.isFranchiseInvoice &&
        (
          (fIdLower && ((bill.franchiseId || '').trim().toLowerCase() === fIdLower || (bill.clientId || '').trim().toLowerCase() === fIdLower)) ||
          (fNameLower && ((bill.franchiseName || '').trim().toLowerCase() === fNameLower || (bill.clientName || '').trim().toLowerCase() === fNameLower)) ||
          (Array.isArray(bill.franchiseBranches) && bill.franchiseBranches.some((fb) => branches.some((b) => b.id === fb.clientId)))
        )
      );
      if (matchesBranch || matchesParent) {
        if (bill.id) seen.add(bill.id);
        rows.push(bill);
      }
    }
    return rows.sort((a, b) => (b.dueDate || b.createdAt || '').localeCompare(a.dueDate || a.createdAt || ''));
  }, [billingRecords, branches, franchiseId, franchiseName]);

  // Requests & Reports across all branches
  const franchiseRequests = useMemo(() => {
    return serviceRequests
      .filter((r) => branches.some((b) => doesRecordMatchBranch(r.clientId, r.clientName, b)))
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [serviceRequests, branches]);

  const franchiseReports = useMemo(() => {
    return clientReports
      .filter((r) => branches.some((b) => doesRecordMatchBranch(r.clientId, r.clientName, b)))
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [clientReports, branches]);

  const franchiseIssueLogs = useMemo(() => {
    return franchiseLogs.filter((l) => Boolean(l.hasIssue));
  }, [franchiseLogs]);

  const openAttentionCount = useMemo(() => {
    const pendingReq = franchiseRequests.filter((r) => r.status === 'pending' || r.status === 'booked' || r.status === 'scheduled').length;
    const openReports = franchiseReports.filter((r) => r.status !== 'resolved').length;
    return pendingReq + openReports + franchiseIssueLogs.length;
  }, [franchiseRequests, franchiseReports, franchiseIssueLogs]);

  // Per-branch operational telemetry map (Last Visit, Next Visit, Unpaid Balance, Compliance Status)
  const branchSummaryMap = useMemo(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    const todayMs = new Date(todayStr).getTime();
    const map = new Map<
      string,
      {
        completedCount: number;
        lastCleanedDate: string | null;
        latestLog: ServiceLog | null;
        nextVisitDate: string | null;
        unpaidAmount: number;
        unpaidCount: number;
        issueLogsCount: number;
        isOnTrack: boolean;
        complianceLabel: string;
      }
    >();

    branches.forEach((b) => {
      const bid = b.id || '';
      const bLogs = franchiseLogs.filter((l) => doesRecordMatchBranch(l.clientId, l.clientName, b));
      const latestLog = bLogs[0] || null;
      const lastCleanedDate = latestLog ? normalizeServiceDateISO(getEffectiveServiceLogDate(latestLog)) || latestLog.originalDate : (b.mostRecentVisit || null);

      const nextUpcoming = networkScheduleItems.find(
        (item) => normalizeIdStrict(item.client.id) === normalizeIdStrict(bid) && item.status !== 'done'
      );
      const nextVisitDate = nextUpcoming?.currentDateStr || null;

      const bDirectBills = franchiseBills.filter((bill) => !bill.isFranchiseInvoice && doesRecordMatchBranch(bill.clientId, bill.clientName, b));
      const unpaidDirectBills = bDirectBills.filter((bill) => bill.status !== 'paid' && (bill.amountDue || 0) > (bill.amountPaid || 0));
      let unpaidAmount = unpaidDirectBills.reduce((s, bill) => s + Math.max(0, (bill.amountDue || 0) - (bill.amountPaid || 0)), 0);
      let unpaidCount = unpaidDirectBills.length;

      franchiseBills.forEach((bill) => {
        if (!bill.isFranchiseInvoice || !Array.isArray(bill.franchiseBranches) || bill.status === 'paid') return;
        const matchItem = bill.franchiseBranches.find((fb) =>
          doesRecordMatchBranch(fb.clientId, fb.clientName || fb.branchName, b)
        );
        if (!matchItem) return;
        const paidBranchIds: string[] = Array.isArray((bill as any).paidBranchIds) ? (bill as any).paidBranchIds : [];
        if (bid && paidBranchIds.includes(bid)) return;
        const brDue = Math.max(0, Number(matchItem.totalAmountInclVat) || 0);
        const masterDue = Number(bill.amountDue) || 0;
        const masterPaid = Number(bill.amountPaid) || 0;
        if (masterDue > 0 && masterPaid >= masterDue - 0.01) return;

        let brPaid = 0;
        if (masterPaid > 0 && masterDue > 0) {
          const allocated = bill.franchiseBranches
            .filter((fb) => paidBranchIds.includes(fb.clientId))
            .reduce((s, fb) => s + (Number(fb.totalAmountInclVat) || 0), 0);
          const unattributed = Math.max(0, masterPaid - allocated);
          const unpaidPool = bill.franchiseBranches
            .filter((fb) => !paidBranchIds.includes(fb.clientId))
            .reduce((s, fb) => s + (Number(fb.totalAmountInclVat) || 0), 0);
          if (unpaidPool > 0 && unattributed > 0.01) {
            brPaid = Math.min(brDue, unattributed * (brDue / unpaidPool));
          }
        }
        const brRemaining = Math.max(0, Math.round((brDue - brPaid) * 100) / 100);
        if (brRemaining > 0.01) {
          unpaidAmount += brRemaining;
          unpaidCount += 1;
        }
      });

      const issueLogsCount = bLogs.filter((l) => Boolean(l.hasIssue)).length;

      const intervalDays = getFrequencyIntervalDays(b.frequency);
      const maxAllowedGapDays = Math.max(intervalDays + 7, 14);
      let isOnTrack = false;

      if (b.status === 'suspended' || b.status === 'expired') {
        isOnTrack = false;
      } else if (lastCleanedDate) {
        const lastMs = new Date(lastCleanedDate).getTime();
        const diffDays = Number.isNaN(lastMs) ? 999 : Math.floor((todayMs - lastMs) / (1000 * 60 * 60 * 24));
        isOnTrack = diffDays <= maxAllowedGapDays;
      } else if (nextVisitDate) {
        isOnTrack = true;
      }

      const complianceLabel =
        b.status === 'suspended' || b.status === 'expired'
          ? isAr
            ? 'عقد متوقف / منتهي'
            : 'Contract Inactive'
          : isOnTrack
            ? isAr
              ? 'مطابق على المسار'
              : 'On Track'
            : lastCleanedDate
              ? isAr
                ? 'متأخر عن الجدول'
                : 'Service Overdue'
              : isAr
                ? 'بانتظار أول زيارة'
                : 'Awaiting Visit';

      map.set(bid, {
        completedCount: bLogs.length,
        lastCleanedDate,
        latestLog,
        nextVisitDate,
        unpaidAmount,
        unpaidCount,
        issueLogsCount,
        isOnTrack,
        complianceLabel,
      });
    });

    return map;
  }, [branches, franchiseLogs, networkScheduleItems, franchiseBills, isAr]);

  const onTrackCount = useMemo(() => {
    let count = 0;
    branches.forEach((b) => {
      if (b.id && branchSummaryMap.get(b.id)?.isOnTrack) count++;
    });
    return count;
  }, [branches, branchSummaryMap]);

  const compliancePercentage = useMemo(() => {
    if (branches.length === 0) return 0;
    return Math.round((onTrackCount / branches.length) * 100);
  }, [onTrackCount, branches.length]);

  const totalBilled = useMemo(() => franchiseBills.reduce((acc, b) => acc + (b.amountDue || 0), 0), [franchiseBills]);
  const totalPaid = useMemo(() => franchiseBills.reduce((acc, b) => acc + (b.amountPaid || 0), 0), [franchiseBills]);
  const totalOutstanding = Math.max(0, totalBilled - totalPaid);
  const unpaidBillCount = useMemo(() => franchiseBills.filter((b) => b.status !== 'paid').length, [franchiseBills]);

  const filteredBranches = useMemo(() => {
    if (!searchTerm.trim()) return branches;
    const term = searchTerm.toLowerCase().trim();
    return branches.filter(
      (b) =>
        (b.branchName && b.branchName.toLowerCase().includes(term)) ||
        (b.name && b.name.toLowerCase().includes(term)) ||
        (b.nameAr && b.nameAr.includes(term)) ||
        (b.id && b.id.toLowerCase().includes(term)) ||
        (b.location && b.location.toLowerCase().includes(term))
    );
  }, [branches, searchTerm]);

  const filteredLogs = useMemo(() => {
    return franchiseLogs.filter((log) => {
      if (selectedBranchFilter !== 'all') {
        const target = branches.find((b) => b.id === selectedBranchFilter);
        if (target && !doesRecordMatchBranch(log.clientId, log.clientName, target)) return false;
      }
      if (logsIssuesOnly && !log.hasIssue) return false;
      const effDate = normalizeServiceDateISO(getEffectiveServiceLogDate(log)) || log.originalDate || '';
      if (logDateFrom && effDate < logDateFrom) return false;
      if (logDateTo && effDate > logDateTo) return false;
      if (logSearchQuery.trim()) {
        const q = logSearchQuery.toLowerCase().trim();
        const clientMatch = (log.clientName || '').toLowerCase().includes(q);
        const techMatch = ((log as any).technicianName || log.clientSigneeName || log.assignedDriverName || '').toLowerCase().includes(q);
        const dateMatch = effDate.includes(q);
        const notesMatch = (log.comments || log.issueDetails || '').toLowerCase().includes(q);
        if (!clientMatch && !techMatch && !dateMatch && !notesMatch) return false;
      }
      return true;
    });
  }, [franchiseLogs, selectedBranchFilter, logsIssuesOnly, logDateFrom, logDateTo, logSearchQuery, branches]);

  const filteredScheduleItems = useMemo(() => {
    return networkScheduleItems.filter((item) => {
      if (scheduleBranchFilter !== 'all' && normalizeIdStrict(item.client.id) !== normalizeIdStrict(scheduleBranchFilter)) {
        return false;
      }
      if (scheduleStatusFilter !== 'all' && item.status !== scheduleStatusFilter) {
        return false;
      }
      return true;
    });
  }, [networkScheduleItems, scheduleBranchFilter, scheduleStatusFilter]);

  const filteredBills = useMemo(() => {
    return franchiseBills.filter((bill) => {
      if (billBranchFilter !== 'all') {
        const target = branches.find((b) => b.id === billBranchFilter);
        if (target) {
          const directMatch = !bill.isFranchiseInvoice && doesRecordMatchBranch(bill.clientId, bill.clientName, target);
          const consolidatedMatch =
            Boolean(bill.isFranchiseInvoice) &&
            Array.isArray(bill.franchiseBranches) &&
            bill.franchiseBranches.some((fb) => doesRecordMatchBranch(fb.clientId, fb.clientName || fb.branchName, target));
          if (!directMatch && !consolidatedMatch) return false;
        }
      }
      const isPaid = bill.status === 'paid' || bill.amountPaid >= bill.amountDue;
      if (billStatusFilter === 'paid' && !isPaid) return false;
      if (billStatusFilter === 'unpaid' && isPaid) return false;
      return true;
    });
  }, [franchiseBills, billBranchFilter, billStatusFilter, branches]);

  const filteredRequests = useMemo(() => {
    if (reqBranchFilter === 'all') return franchiseRequests;
    const target = branches.find((b) => b.id === reqBranchFilter);
    return target ? franchiseRequests.filter((r) => doesRecordMatchBranch(r.clientId, r.clientName, target)) : franchiseRequests;
  }, [franchiseRequests, reqBranchFilter, branches]);

  const filteredReports = useMemo(() => {
    if (reqBranchFilter === 'all') return franchiseReports;
    const target = branches.find((b) => b.id === reqBranchFilter);
    return target ? franchiseReports.filter((r) => doesRecordMatchBranch(r.clientId, r.clientName, target)) : franchiseReports;
  }, [franchiseReports, reqBranchFilter, branches]);

  const filteredIssueLogs = useMemo(() => {
    if (reqBranchFilter === 'all') return franchiseIssueLogs;
    const target = branches.find((b) => b.id === reqBranchFilter);
    return target ? franchiseIssueLogs.filter((l) => doesRecordMatchBranch(l.clientId, l.clientName, target)) : franchiseIssueLogs;
  }, [franchiseIssueLogs, reqBranchFilter, branches]);

  const getServiceLabel = (type?: string) => {
    if (!type) return isAr ? 'صيانة مصيدة الدهون' : 'Grease Trap Maintenance';
    if (isAr) {
      if (type.includes('DRAINAIGE')) return 'تنظيف مصائد الدهون وتسليك المجاري';
      if (type.includes('MAINTENANCE')) return 'صيانة وتنظيف شامل';
      if (type.includes('GTC')) return 'صيانة وتنظيف مصيدة الدهون';
      return type;
    }
    return type;
  };

  const getFrequencyLabel = (freq?: string) => {
    const clean = String(freq || '').trim();
    if (clean === '1') return isAr ? 'شهرياً (١×)' : 'Monthly (1x)';
    if (clean === '2') return isAr ? 'نصف شهري (٢×)' : 'Bi-Weekly (2x)';
    if (clean === '4') return isAr ? 'أسبوعياً (٤×)' : 'Weekly (4x)';
    if (clean === '7') return isAr ? 'كل ٧ أيام' : 'Every 7 Days';
    if (clean === '14') return isAr ? 'كل ١٤ يوماً' : 'Every 14 Days';
    if (clean === '30') return isAr ? 'كل ٣٠ يوماً' : 'Every 30 Days';
    return clean || (isAr ? 'دوري' : 'Periodic');
  };

  // Printable Consolidated Statement (valid HTML comments only)
  const handlePrintConsolidatedStatement = (singleBill?: BillingRecord) => {
    if (typeof window === 'undefined') return;
    const targetBills = singleBill ? [singleBill] : filteredBills;
    if (targetBills.length === 0) return;

    const win = window.open('', '_blank');
    if (!win) return;

    const sumDue = targetBills.reduce((s, b) => s + (b.amountDue || 0), 0);
    const sumPaid = targetBills.reduce((s, b) => s + (b.amountPaid || 0), 0);
    const sumOutstanding = Math.max(0, sumDue - sumPaid);
    const sumBase = Math.round((sumDue / 1.05) * 100) / 100;
    const sumVat = Math.round((sumDue - sumBase) * 100) / 100;
    const todayStr = new Date().toISOString().split('T')[0];

    const rowsHtml = targetBills
      .map((bill) => {
        const branch = resolveBranchForRecord(bill.clientId, bill.clientName);
        const branchLabel = bill.isFranchiseInvoice
          ? `${isAr ? 'الشركة الأم:' : 'Parent Company:'} ${bill.franchiseName || franchiseName} (${bill.franchiseBranches?.length || branches.length} ${isAr ? 'فروع' : 'Branches'})`
          : branch
          ? `${isAr && branch.nameAr ? branch.nameAr : branch.branchName || branch.name} (${bill.clientId})`
          : `${bill.clientName || bill.clientId} (${bill.clientId})`;
        const baseAmt = Math.round(((bill.amountDue || 0) / 1.05) * 100) / 100;
        const vatAmt = Math.round(((bill.amountDue || 0) - baseAmt) * 100) / 100;
        const isPaid = bill.status === 'paid' || bill.amountPaid >= bill.amountDue;
        return `
          <tr>
            <td style="padding:10px;border-bottom:1px solid #e2e8f0;font-family:monospace;font-weight:700;">WN-INV-${(bill.id || '').substring(0, 6).toUpperCase()}</td>
            <td style="padding:10px;border-bottom:1px solid #e2e8f0;font-weight:600;">${branchLabel}</td>
            <td style="padding:10px;border-bottom:1px solid #e2e8f0;">${bill.billingPeriod || '-'}</td>
            <td style="padding:10px;border-bottom:1px solid #e2e8f0;font-family:monospace;">${bill.dueDate || '-'}</td>
            <td style="padding:10px;border-bottom:1px solid #e2e8f0;font-family:monospace;text-align:right;">${baseAmt.toFixed(2)} AED</td>
            <td style="padding:10px;border-bottom:1px solid #e2e8f0;font-family:monospace;text-align:right;">${vatAmt.toFixed(2)} AED</td>
            <td style="padding:10px;border-bottom:1px solid #e2e8f0;font-family:monospace;font-weight:800;text-align:right;">${(bill.amountDue || 0).toFixed(2)} AED</td>
            <td style="padding:10px;border-bottom:1px solid #e2e8f0;font-weight:700;color:${isPaid ? '#047857' : '#b45309'};">${isPaid ? (isAr ? 'مسددة' : 'PAID') : (isAr ? 'مستحقة' : 'UNPAID')}</td>
          </tr>
        `;
      })
      .join('');

    win.document.write(`
      <!DOCTYPE html>
      <html dir="${isAr ? 'rtl' : 'ltr'}">
        <head>
          <title>${singleBill ? `Invoice WN-INV-${(singleBill.id || '').substring(0, 6).toUpperCase()}` : `Consolidated Franchise Statement - ${franchiseName}`}</title>
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <style>
            @media print { .no-print { display: none !important; } }
            body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; background: #f8fafc; margin: 0; padding: 24px; }
            .sheet { max-width: 920px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 28px; }
            table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 16px; }
            th { background: #f1f5f9; padding: 10px; text-align: ${isAr ? 'right' : 'left'}; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; border-bottom: 2px solid #cbd5e1; }
          </style>
        </head>
        <body>
          <!-- Print Toolbar -->
          <div class="no-print" style="max-width:920px;margin:0 auto 16px;display:flex;justify-content:space-between;align-items:center;gap:12px;">
            <button onclick="window.close()" style="padding:8px 16px;background:#334155;color:#fff;border:none;border-radius:8px;font-weight:700;cursor:pointer;">${isAr ? 'إغلاق' : 'Close'}</button>
            <button onclick="window.print()" style="padding:8px 18px;background:#4f46e5;color:#fff;border:none;border-radius:8px;font-weight:700;cursor:pointer;">${isAr ? 'طباعة / حفظ PDF' : 'Print / Save PDF'}</button>
          </div>
          <div class="sheet">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #0f172a;padding-bottom:16px;">
              <div>
                <div style="font-size:11px;font-weight:800;color:#4f46e5;letter-spacing:0.08em;text-transform:uppercase;">WINGI ENVIRONMENTAL SERVICES L.L.C.</div>
                <h1 style="margin:6px 0 4px;font-size:22px;font-weight:900;">${singleBill ? (isAr ? 'فاتورة ضريبية' : 'Tax Invoice Summary') : (isAr ? 'كشف حساب الفواتير المجمّع للامتياز' : 'Consolidated Franchise Billing Statement')}</h1>
                <div style="font-size:13px;color:#475569;font-weight:600;">${franchiseName} · ${isAr ? 'كود الامتياز:' : 'Franchise ID:'} ${franchiseId}</div>
              </div>
              <div style="text-align:${isAr ? 'left' : 'right'};font-size:12px;color:#475569;">
                <div><strong>${isAr ? 'التاريخ:' : 'Statement Date:'}</strong> ${todayStr}</div>
                <div><strong>${isAr ? 'عدد الفروع:' : 'Branches Covered:'}</strong> ${branches.length}</div>
                <div><strong>TRN:</strong> 100000000000003</div>
              </div>
            </div>

            <table>
              <thead>
                <tr>
                  <th>${isAr ? 'رقم الفاتورة' : 'Invoice #'}</th>
                  <th>${isAr ? 'الفرع' : 'Branch'}</th>
                  <th>${isAr ? 'الفترة' : 'Period'}</th>
                  <th>${isAr ? 'تاريخ الاستحقاق' : 'Due Date'}</th>
                  <th style="text-align:right;">${isAr ? 'المبلغ الأساسي' : 'Base'}</th>
                  <th style="text-align:right;">${isAr ? 'ضريبة ٥٪' : 'VAT 5%'}</th>
                  <th style="text-align:right;">${isAr ? 'الإجمالي' : 'Total Due'}</th>
                  <th>${isAr ? 'الحالة' : 'Status'}</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>

            <div style="margin-top:20px;display:flex;justify-content:flex-end;">
              <div style="width:320px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:14px;font-size:12px;">
                <div style="display:flex;justify-content:space-between;margin-bottom:6px;"><span>${isAr ? 'الإجمالي قبل الضريبة:' : 'Subtotal (Excl. VAT):'}</span><strong>${sumBase.toFixed(2)} AED</strong></div>
                <div style="display:flex;justify-content:space-between;margin-bottom:6px;"><span>${isAr ? 'ضريبة القيمة المضافة ٥٪:' : 'UAE VAT (5%):'}</span><strong>${sumVat.toFixed(2)} AED</strong></div>
                <div style="display:flex;justify-content:space-between;margin-bottom:6px;border-top:1px solid #cbd5e1;padding-top:6px;"><span>${isAr ? 'إجمالي الفواتير:' : 'Total Billed:'}</span><strong>${sumDue.toFixed(2)} AED</strong></div>
                <div style="display:flex;justify-content:space-between;margin-bottom:6px;color:#047857;"><span>${isAr ? 'المبلغ المسدد:' : 'Total Paid:'}</span><strong>${sumPaid.toFixed(2)} AED</strong></div>
                <div style="display:flex;justify-content:space-between;font-size:14px;font-weight:900;color:#b45309;border-top:1px solid #cbd5e1;padding-top:6px;"><span>${isAr ? 'الرصيد المستحق:' : 'Outstanding Balance:'}</span><span>${sumOutstanding.toFixed(2)} AED</span></div>
              </div>
            </div>
          </div>
        </body>
      </html>
    `);
    win.document.close();
  };

  // Surface helpers tailored for light / dark / seniorMode
  const surfaceCard = seniorMode
    ? 'bg-[#FCF8F2] dark:bg-[#1E1B18] border-2 border-amber-300 dark:border-amber-900 rounded-2xl'
    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl';
  const inputSurface = seniorMode
    ? 'bg-white dark:bg-[#151311] border-2 border-amber-300 dark:border-amber-800 text-slate-950 dark:text-[#EFEAE2]'
    : 'bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100';

  return (
    <div id="franchise-overview-dashboard" className="w-full space-y-4 animate-fade-in pb-12">
      {/* 1. COMPACT FRANCHISE HQ HEADER CARD */}
      <div className={`${seniorMode ? 'bg-amber-950 border-2 border-amber-700' : 'bg-slate-900 border border-slate-800'} text-white rounded-2xl px-4 py-3 sm:px-5 sm:py-3.5`}>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-indigo-300">
              <Building2 className="w-3.5 h-3.5 shrink-0" />
              <span>{isAr ? 'الشركة الأم / مقر الفرنشايز' : 'Parent Company HQ'}</span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="font-mono text-slate-300 tabular-nums">{franchiseId}</span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="text-slate-300 tabular-nums">
                {isAr ? `${branches.length} فروع متصلة` : `${branches.length} Connected Branches`}
              </span>
            </div>
            <h1 className="text-lg sm:text-xl font-extrabold text-white tracking-tight truncate">
              {franchiseName}
            </h1>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 lg:max-w-lg w-full lg:w-auto">
            {/* Compact HQ Share Bar */}
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl px-2.5 py-1.5 flex items-center justify-between gap-2.5 flex-1 min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <LinkIcon className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                <p className="text-[11px] font-mono text-slate-300 truncate">{franchiseUrl}</p>
              </div>
              <button
                type="button"
                onClick={() => handleCopyLink(franchiseUrl, 'franchise_link')}
                className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-[11px] font-bold transition flex items-center gap-1 shrink-0 cursor-pointer"
              >
                {copiedLink === 'franchise_link' ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-300" />
                    <span>{isAr ? 'تم النسخ' : 'Copied'}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>{isAr ? 'نسخ الرابط' : 'Copy Link'}</span>
                  </>
                )}
              </button>
            </div>

            {onExitFranchise && (
              <button
                type="button"
                onClick={onExitFranchise}
                className="text-xs font-bold text-slate-200 hover:text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 px-3 py-1.5 rounded-xl transition cursor-pointer shrink-0"
              >
                {isAr ? 'خروج' : 'Sign Out'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 2. SUB-NAVIGATION TABS (Directly under the HQ header card) */}
      <div className={`${surfaceCard} p-1.5 flex flex-wrap gap-1.5`}>
        {[
          {
            id: 'branches' as const,
            label: isAr ? 'الفروع' : 'Branches',
            icon: Building2,
            count: branches.length,
          },
          {
            id: 'logs' as const,
            label: isAr ? 'السجلات' : 'Logs',
            icon: FileCheck,
            count: franchiseLogs.length,
          },
          {
            id: 'schedules' as const,
            label: isAr ? 'الجداول' : 'Schedules',
            icon: Calendar,
            count: networkScheduleItems.length,
          },
          {
            id: 'billing' as const,
            label: isAr ? 'الفواتير' : 'Invoices',
            icon: CreditCard,
            count: franchiseBills.length,
          },
          {
            id: 'requests' as const,
            label: isAr ? 'الطلبات والبلاغات' : 'Requests & Issues',
            icon: MessageSquare,
            count: openAttentionCount,
            alertStyle: openAttentionCount > 0,
          },
        ].map((tab) => {
          const TIcon = tab.icon;
          const active = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSubTab(tab.id)}
              className={`flex-1 min-w-[120px] py-2 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
                active
                  ? seniorMode
                    ? 'bg-amber-600 text-white'
                    : 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <TIcon className="w-4 h-4 shrink-0" />
              <span className="truncate">{tab.label}</span>
              <span
                className={`text-[11px] font-mono tabular-nums ${
                  active
                    ? 'text-white/90'
                    : tab.alertStyle
                      ? 'text-rose-600 dark:text-rose-400 font-extrabold'
                      : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                ({tab.count})
              </span>
            </button>
          );
        })}
      </div>

      {/* 3. EXECUTIVE KPI STRIP (Real telemetry, tabular-nums, single-elevation hairline borders) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* KPI 1: Network Branches */}
        <div className={`${surfaceCard} p-4 sm:p-5 flex items-center justify-between gap-3`}>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {isAr ? 'إجمالي الفروع' : 'Network Branches'}
            </p>
            <div className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
              {branches.length}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {isAr ? `${branches.filter((b) => b.status === 'active').length} عقد نشط` : `${branches.filter((b) => b.status === 'active').length} Active Contracts`}
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 shrink-0">
            <Building2 className="w-5 h-5" />
          </div>
        </div>

        {/* KPI 2: Real Compliance Health */}
        <div className={`${surfaceCard} p-4 sm:p-5 flex items-center justify-between gap-3`}>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {isAr ? 'جاهزية الامتثال' : 'Compliance Health'}
            </p>
            <div
              className={`text-2xl font-extrabold mt-1 tabular-nums ${
                compliancePercentage >= 80
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : compliancePercentage >= 50
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {compliancePercentage}%
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {isAr
                ? `${onTrackCount} / ${branches.length} على المسار`
                : `${onTrackCount} / ${branches.length} Branches On Track`}
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
        </div>

        {/* KPI 3: Executed Cleanings */}
        <div className={`${surfaceCard} p-4 sm:p-5 flex items-center justify-between gap-3`}>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {isAr ? 'الزيارات المنجزة' : 'Executed Cleanings'}
            </p>
            <div className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
              {franchiseLogs.length}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {franchiseIssueLogs.length > 0
                ? isAr
                  ? `${franchiseIssueLogs.length} ملاحظات فنية`
                  : `${franchiseIssueLogs.length} Field Alerts`
                : isAr
                  ? 'بدون أعطال فنية'
                  : '0 Open Field Alerts'}
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-sky-600 dark:text-sky-400 shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        {/* KPI 4: Outstanding Balance */}
        <div className={`${surfaceCard} p-4 sm:p-5 flex items-center justify-between gap-3`}>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {isAr ? 'الرصيد المستحق' : 'Outstanding Balance'}
            </p>
            <div className={`text-2xl font-extrabold mt-1 tabular-nums ${totalOutstanding > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
              {totalOutstanding.toLocaleString()} <span className="text-xs font-bold">AED</span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {unpaidBillCount > 0
                ? isAr
                  ? `${unpaidBillCount} فاتورة غير مسددة`
                  : `${unpaidBillCount} Unpaid Invoices`
                : isAr
                  ? 'جميع الفواتير مسددة'
                  : 'All Invoices Settled'}
            </p>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-amber-600 dark:text-amber-400 shrink-0">
            <CreditCard className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* TAB 1: BRANCHES DIRECTORY */}
      {activeSubTab === 'branches' && (
        <div className="space-y-4">
          <div className={`${surfaceCard} p-4 sm:p-5 space-y-3`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {isAr ? 'دليل فروع الامتياز' : 'Branches Directory'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isAr
                    ? 'نظرة شاملة على حالة الامتثال، آخر زيارة، الزيارة القادمة، والرصيد لكل فرع.'
                    : 'Live compliance status, last service, upcoming visit, and direct portal access per location.'}
                </p>
              </div>
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 font-mono tabular-nums shrink-0">
                {isAr ? `عرض ${filteredBranches.length} من ${branches.length} فرع` : `Showing ${filteredBranches.length} of ${branches.length} Branches`}
              </div>
            </div>

            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 rtl:left-auto rtl:right-3.5" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={isAr ? 'ابحث باسم الفرع، كود العميل، أو المنطقة...' : 'Search branch name, ID, or location...'}
                className={`w-full ${inputSurface} text-xs font-semibold pl-10 rtl:pl-3 rtl:pr-10 pr-9 py-2.5 rounded-xl focus:outline-none focus:border-indigo-600 transition`}
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-3 rtl:right-auto rtl:left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {filteredBranches.length === 0 ? (
            <div className={`${surfaceCard} p-12 text-center space-y-3`}>
              <Building2 className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
              <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
                {isAr ? 'لم يتم العثور على فروع تطابق بحثك' : 'No branches match your search'}
              </p>
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                {isAr ? 'إعادة ضبط البحث' : 'Reset Search'}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredBranches.map((branch) => {
                const branchUrl = generateSecurePortalUrl(branch);
                const relativeBranchUrl = branchUrl.replace(/^https?:\/\/[^/]+/, '') || `/?portal=1&client=${encodeURIComponent(branch.id || '')}`;
                const summary = branch.id ? branchSummaryMap.get(branch.id) : undefined;

                return (
                  <div
                    key={branch.id}
                    className={`${surfaceCard} hover:border-indigo-500 dark:hover:border-indigo-500 p-5 transition-colors flex flex-col justify-between space-y-4`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            <span>{branch.id}</span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={`font-bold ${
                                summary?.isOnTrack
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {summary?.complianceLabel}
                            </span>
                          </div>
                          <h3 className="text-base font-extrabold text-slate-900 dark:text-white mt-0.5 truncate">
                            {isAr && branch.nameAr ? branch.nameAr : branch.branchName || branch.name}
                          </h3>
                          {!isAr && branch.nameAr && (
                            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 truncate">
                              {branch.nameAr}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <div className="flex items-center gap-2">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">{branch.location || 'Al Ain'}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">{getServiceLabel(branch.serviceType)} · {getFrequencyLabel(branch.frequency)}</span>
                        </div>
                      </div>

                      {/* Branch Telemetry Strip */}
                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                        <div>
                          <span className="block text-[10px] text-slate-400 uppercase font-semibold">
                            {isAr ? 'آخر تنظيف' : 'Last Cleaned'}
                          </span>
                          <span className="font-mono font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                            {formatDateDDMMYYYY(summary?.lastCleanedDate, '--')}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] text-slate-400 uppercase font-semibold">
                            {isAr ? 'الزيارة القادمة' : 'Next Visit'}
                          </span>
                          <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
                            {formatDateDDMMYYYY(summary?.nextVisitDate, '--')}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] text-slate-400 uppercase font-semibold">
                            {isAr ? 'المستحق' : 'Balance'}
                          </span>
                          <span
                            className={`font-mono font-bold tabular-nums ${
                              (summary?.unpaidAmount || 0) > 0
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {(summary?.unpaidAmount || 0).toLocaleString()} AED
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectBranch(branch)}
                          className="flex-1 py-2 px-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <span>{isAr ? 'ملف الفرع' : 'Open Branch'}</span>
                          <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
                        </button>

                        {summary?.latestLog && (
                          <button
                            type="button"
                            onClick={() => onOpenCertificate(summary.latestLog!, branch)}
                            className="py-2 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl transition flex items-center justify-center gap-1 cursor-pointer shrink-0"
                            title={isAr ? 'أحدث شهادة بلدية' : 'Latest Municipal Certificate'}
                          >
                            <FileCheck className="w-3.5 h-3.5" />
                            <span>{isAr ? 'الشهادة' : 'Cert'}</span>
                          </button>
                        )}

                        {onShowBranchQr && (
                          <button
                            type="button"
                            onClick={() => onShowBranchQr(branch, summary?.latestLog || null)}
                            className="p-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl transition cursor-pointer shrink-0"
                            title={isAr ? 'رمز QR للمفتش' : 'Show Inspector QR'}
                          >
                            <QrCode className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleCopyLink(branchUrl, `branch_${branch.id}`)}
                          className="flex-1 py-1.5 px-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-semibold text-[11px] rounded-lg transition flex items-center justify-center gap-1.5 cursor-pointer font-mono"
                        >
                          {copiedLink === `branch_${branch.id}` ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-600" />
                              <span>{isAr ? 'تم نسخ رابط الفرع' : 'Secure Link Copied'}</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3 text-slate-500" />
                              <span>{isAr ? 'نسخ رابط الفرع الآمن' : 'Copy Secure Branch Link'}</span>
                            </>
                          )}
                        </button>
                        <a
                          href={relativeBranchUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-lg transition flex items-center justify-center shrink-0"
                          title={isAr ? 'فتح في تبويب جديد' : 'Open Branch in New Tab'}
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: ALL-BRANCHES CLEANING LOGS & COMPLIANCE CERTIFICATES */}
      {activeSubTab === 'logs' && (
        <div className="space-y-4">
          <div className={`${surfaceCard} p-4 sm:p-5 space-y-3`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {isAr ? 'سجلات التنظيف والشهادات لكافة الفروع' : 'All-Branches Cleaning Logs & Certificates'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isAr
                    ? 'سجل موحّد لكافة عمليات التنظيف المعتمدة وشهادات البلدية مع البحث والتصفية بالتاريخ.'
                    : 'Verified service logs, field photos, and printable municipal compliance certificates across all branches.'}
                </p>
              </div>
              <div className="text-xs font-mono font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                {isAr ? `${filteredLogs.length} سجل` : `${filteredLogs.length} Records`}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-2 min-w-[200px] flex-1 sm:flex-initial">
                <Filter className="w-4 h-4 text-slate-400 shrink-0" />
                <select
                  value={selectedBranchFilter}
                  onChange={(e) => setSelectedBranchFilter(e.target.value)}
                  className={`w-full ${inputSurface} text-xs font-semibold px-3 py-2 rounded-xl focus:outline-none focus:border-indigo-600`}
                >
                  <option value="all">{isAr ? 'كافة الفروع (الكل)' : 'All Franchise Branches'}</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {isAr && b.nameAr ? b.nameAr : b.branchName || b.name} ({b.id})
                    </option>
                  ))}
                </select>
              </div>

              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 rtl:left-auto rtl:right-3" />
                <input
                  type="text"
                  value={logSearchQuery}
                  onChange={(e) => setLogSearchQuery(e.target.value)}
                  placeholder={isAr ? 'بحث بالتاريخ، الفني، أو الملاحظات...' : 'Search date, technician, notes...'}
                  className={`w-full ${inputSurface} text-xs font-semibold pl-9 rtl:pl-3 rtl:pr-9 pr-3 py-2 rounded-xl focus:outline-none focus:border-indigo-600`}
                />
              </div>

              <input
                type="date"
                value={logDateFrom}
                onChange={(e) => setLogDateFrom(e.target.value)}
                aria-label={isAr ? 'من تاريخ' : 'From date'}
                className={`${inputSurface} text-xs font-mono px-2.5 py-2 rounded-xl focus:outline-none focus:border-indigo-600`}
              />
              <input
                type="date"
                value={logDateTo}
                onChange={(e) => setLogDateTo(e.target.value)}
                aria-label={isAr ? 'إلى تاريخ' : 'To date'}
                className={`${inputSurface} text-xs font-mono px-2.5 py-2 rounded-xl focus:outline-none focus:border-indigo-600`}
              />

              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer px-2">
                <input
                  type="checkbox"
                  checked={logsIssuesOnly}
                  onChange={(e) => setLogsIssuesOnly(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>{isAr ? 'ملاحظات فنية فقط' : 'Issues Only'}</span>
              </label>

              {(selectedBranchFilter !== 'all' || logSearchQuery || logDateFrom || logDateTo || logsIssuesOnly) && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedBranchFilter('all');
                    setLogSearchQuery('');
                    setLogDateFrom('');
                    setLogDateTo('');
                    setLogsIssuesOnly(false);
                  }}
                  className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer px-2"
                >
                  {isAr ? 'مسح الفلاتر' : 'Reset'}
                </button>
              )}
            </div>
          </div>

          {filteredLogs.length === 0 ? (
            <div className={`${surfaceCard} p-12 text-center space-y-3`}>
              <FileCheck className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
              <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
                {isAr ? 'لا توجد سجلات تنظيف مطابقة للفلتر المحدد' : 'No service cleaning logs match this filter'}
              </p>
            </div>
          ) : (
            <div className={`${surfaceCard} overflow-hidden`}>
              <div className="overflow-x-auto">
                <table className="w-full text-left rtl:text-right border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-bold uppercase tracking-wider text-[10.5px]">
                      <th className="p-3.5">{isAr ? 'الفرع' : 'Branch'}</th>
                      <th className="p-3.5">{isAr ? 'تاريخ الخدمة' : 'Service Date'}</th>
                      <th className="p-3.5">{isAr ? 'الفني والوقت' : 'Technician & Time'}</th>
                      <th className="p-3.5">{isAr ? 'الحالة' : 'Compliance'}</th>
                      <th className="p-3.5">{isAr ? 'الإثبات' : 'Media'}</th>
                      <th className="p-3.5 text-center">{isAr ? 'شهادة البلدية' : 'Certificate'}</th>
                      <th className="p-3.5 text-center">{isAr ? 'الفرع' : 'Branch'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredLogs.map((log) => {
                      const branch = resolveBranchForRecord(log.clientId, log.clientName);
                      const hasPhotos = Boolean(
                        log.beforePicture ||
                          log.afterPicture ||
                          (log.beforeMedia && log.beforeMedia.length > 0) ||
                          (log.afterMedia && log.afterMedia.length > 0)
                      );

                      return (
                        <tr key={log.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition">
                          <td className="p-3.5 font-bold text-slate-900 dark:text-white">
                            <div>{branch ? (isAr && branch.nameAr ? branch.nameAr : branch.branchName || branch.name) : log.clientName || log.clientId}</div>
                            <span className="block text-[10px] font-mono text-slate-400 font-normal">
                              {branch?.id || log.clientId}
                            </span>
                          </td>

                          <td className="p-3.5 font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums whitespace-nowrap">
                            {formatDateDDMMYYYY(normalizeServiceDateISO(getEffectiveServiceLogDate(log)) || log.originalDate)}
                          </td>

                          <td className="p-3.5 text-slate-600 dark:text-slate-400">
                            <div>{(log as any).technicianName || log.assignedDriverName || log.clientSigneeName || 'Wingi Service Team'}</div>
                            {(log.timeIn || log.timeOut) && (
                              <div className="text-[10.5px] font-mono text-slate-400 tabular-nums">
                                {log.timeIn || '--:--'} - {log.timeOut || '--:--'}
                              </div>
                            )}
                          </td>

                          <td className="p-3.5">
                            {log.hasIssue ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                                <AlertTriangle className="w-3 h-3" />
                                <span>{isAr ? 'ملاحظة فنية' : 'Issue Reported'}</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                <ShieldCheck className="w-3 h-3" />
                                <span>{isAr ? 'مطابق ومعتمد' : 'Certified'}</span>
                              </span>
                            )}
                          </td>

                          <td className="p-3.5">
                            {hasPhotos ? (
                              <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1">
                                <Eye className="w-3.5 h-3.5" />
                                <span>{isAr ? 'مرفق صور' : 'Photos'}</span>
                              </span>
                            ) : (
                              <span className="text-slate-400 text-[11px]">{isAr ? 'بدون صور' : 'None'}</span>
                            )}
                          </td>

                          <td className="p-3.5 text-center">
                            {branch ? (
                              <button
                                type="button"
                                onClick={() => onOpenCertificate(log, branch)}
                                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition inline-flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <FileCheck className="w-3.5 h-3.5" />
                                <span>{isAr ? 'معاينة' : 'View Cert'}</span>
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400">--</span>
                            )}
                          </td>

                          <td className="p-3.5 text-center">
                            {branch && (
                              <button
                                type="button"
                                onClick={() => onSelectBranch(branch)}
                                className="px-2.5 py-1 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950 rounded-lg text-xs font-bold transition cursor-pointer"
                              >
                                {isAr ? 'فتح' : 'Open'}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: REAL 30-DAY NETWORK SCHEDULE (Powered by computeScheduledVisits + offDays) */}
      {activeSubTab === 'schedules' && (
        <div className="space-y-4">
          <div className={`${surfaceCard} p-4 sm:p-5 space-y-4`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {isAr ? 'جدول صيانة شبكة الفروع (٣٠ يوماً)' : 'Network Schedule — Next 30 Days'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isAr
                    ? 'محسوب تلقائياً من عقود الفروع مع مراعاة الإجازات الرسمية وتواريخ إعادة الجدولة.'
                    : 'Synchronized directly with branch schedules, reschedules, completed visits, and official off-days.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={scheduleBranchFilter}
                  onChange={(e) => setScheduleBranchFilter(e.target.value)}
                  className={`${inputSurface} text-xs font-semibold px-3 py-2 rounded-xl focus:outline-none focus:border-indigo-600`}
                >
                  <option value="all">{isAr ? 'كل الفروع' : 'All Branches'}</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {isAr && b.nameAr ? b.nameAr : b.branchName || b.name}
                    </option>
                  ))}
                </select>
                <select
                  value={scheduleStatusFilter}
                  onChange={(e) => setScheduleStatusFilter(e.target.value as any)}
                  className={`${inputSurface} text-xs font-semibold px-3 py-2 rounded-xl focus:outline-none focus:border-indigo-600`}
                >
                  <option value="all">{isAr ? 'جميع الحالات' : 'All Statuses'}</option>
                  <option value="pending">{isAr ? 'مجدول / بانتظار التنفيذ' : 'Scheduled / Pending'}</option>
                  <option value="rescheduled">{isAr ? 'معاد جدولته' : 'Rescheduled'}</option>
                  <option value="done">{isAr ? 'مكتمل' : 'Completed'}</option>
                </select>
              </div>
            </div>

            {filteredScheduleItems.length === 0 ? (
              <div className="py-12 text-center space-y-2 border border-dashed border-slate-200 dark:border-slate-700 rounded-xl">
                <Calendar className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-xs font-bold text-slate-600 dark:text-slate-400">
                  {isAr ? 'لا توجد زيارات مجدولة خلال الـ ٣٠ يوماً القادمة لهذا الاختيار' : 'No scheduled visits found in the next 30 days for this filter'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left rtl:text-right border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-bold uppercase text-[10.5px]">
                      <th className="p-3">{isAr ? 'التاريخ' : 'Visit Date'}</th>
                      <th className="p-3">{isAr ? 'الفرع' : 'Branch'}</th>
                      <th className="p-3">{isAr ? 'نوع الخدمة والدورية' : 'Service & Frequency'}</th>
                      <th className="p-3">{isAr ? 'الحالة' : 'Status'}</th>
                      <th className="p-3 text-end">{isAr ? 'إجراء' : 'Action'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredScheduleItems.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition">
                        <td className="p-3 font-mono font-bold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                          {formatDateDDMMYYYY(item.currentDateStr)}
                          {item.isOffDayShifted && (
                            <span className="block text-[10px] font-sans font-normal text-amber-600 dark:text-amber-400">
                              {isAr ? 'تم ترحيل الموعد من يوم إجازة' : 'Shifted from off-day'}
                            </span>
                          )}
                        </td>
                        <td className="p-3 font-bold text-slate-800 dark:text-slate-200">
                          <div>{isAr && item.client.nameAr ? item.client.nameAr : item.client.branchName || item.client.name}</div>
                          <span className="text-[10px] font-mono font-normal text-slate-400">{item.client.id}</span>
                        </td>
                        <td className="p-3 text-slate-600 dark:text-slate-400">
                          <div>{getServiceLabel(item.client.serviceType)}</div>
                          <span className="text-[10px] text-slate-400">{getFrequencyLabel(item.client.frequency)}</span>
                        </td>
                        <td className="p-3">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold font-mono uppercase ${
                              item.status === 'done'
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                                : item.status === 'rescheduled'
                                  ? 'bg-sky-50 text-sky-700 dark:bg-sky-950 dark:text-sky-300 border border-sky-200 dark:border-sky-800'
                                  : 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                            }`}
                          >
                            {item.status === 'done'
                              ? isAr
                                ? 'مكتمل'
                                : 'DONE'
                              : item.status === 'rescheduled'
                                ? isAr
                                  ? 'مؤجل'
                                  : 'RESCHEDULED'
                                : isAr
                                  ? 'مجدول'
                                  : 'SCHEDULED'}
                          </span>
                        </td>
                        <td className="p-3 text-end">
                          <button
                            type="button"
                            onClick={() => onSelectBranch(item.client)}
                            className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                          >
                            {isAr ? 'ملف الفرع' : 'Branch Portal'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: CONSOLIDATED BILLING (VAT Breakdown, Pay Action, Print/Export Statement) */}
      {activeSubTab === 'billing' && (
        <div className="space-y-4">
          <div className={`${surfaceCard} p-5 space-y-4`}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {isAr ? 'الفواتير المجمّعة وحسابات الامتياز' : 'Consolidated Invoices & Franchise Billing'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isAr
                    ? 'تفاصيل الضريبة (٥٪ VAT)، الدفع الإلكتروني المباشر، وتصدير كشف الحساب المجمّع.'
                    : 'Includes 5% UAE VAT breakdown, direct online invoice settlement, and printable consolidated statements.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                <div className="bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-3 py-1.5 rounded-xl text-end">
                  <span className="text-[10px] uppercase text-emerald-700 dark:text-emerald-400 font-bold block">
                    {isAr ? 'المسدد' : 'Paid'}
                  </span>
                  <span className="text-sm font-extrabold text-emerald-700 dark:text-emerald-300">
                    {totalPaid.toLocaleString()} AED
                  </span>
                </div>
                <div className="bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 px-3 py-1.5 rounded-xl text-end">
                  <span className="text-[10px] uppercase text-amber-700 dark:text-amber-400 font-bold block">
                    {isAr ? 'المستحق' : 'Outstanding'}
                  </span>
                  <span className="text-sm font-extrabold text-amber-700 dark:text-amber-300">
                    {totalOutstanding.toLocaleString()} AED
                  </span>
                </div>
                {filteredBills.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handlePrintConsolidatedStatement()}
                    className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-sans font-bold transition flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>{isAr ? 'طباعة كشف مجمّع' : 'Print Statement'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Filters */}
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={billBranchFilter}
                onChange={(e) => setBillBranchFilter(e.target.value)}
                className={`${inputSurface} text-xs font-semibold px-3 py-2 rounded-xl focus:outline-none focus:border-indigo-600`}
              >
                <option value="all">{isAr ? 'كافة الفروع' : 'All Branches'}</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {isAr && b.nameAr ? b.nameAr : b.branchName || b.name} ({b.id})
                  </option>
                ))}
              </select>

              <select
                value={billStatusFilter}
                onChange={(e) => setBillStatusFilter(e.target.value as any)}
                className={`${inputSurface} text-xs font-semibold px-3 py-2 rounded-xl focus:outline-none focus:border-indigo-600`}
              >
                <option value="all">{isAr ? 'كل الحالات' : 'All Statuses'}</option>
                <option value="unpaid">{isAr ? 'مستحقة الدفع' : 'Unpaid / Pending'}</option>
                <option value="paid">{isAr ? 'مسددة' : 'Paid'}</option>
              </select>
            </div>

            {filteredBills.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <CreditCard className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-xs font-bold text-slate-600 dark:text-slate-400">
                  {isAr ? 'لا توجد فواتير مطابقة للاختيار' : 'No invoices match this filter'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left rtl:text-right border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-bold uppercase text-[10.5px]">
                      <th className="p-3">{isAr ? 'رقم الفاتورة' : 'Invoice #'}</th>
                      <th className="p-3">{isAr ? 'الشركة الأم / الفرع' : 'Parent Company / Branch'}</th>
                      <th className="p-3">{isAr ? 'الفترة والاستحقاق' : 'Period & Due Date'}</th>
                      <th className="p-3">{isAr ? 'المبلغ (شامل الضريبة)' : 'Amount & VAT'}</th>
                      <th className="p-3">{isAr ? 'الحالة' : 'Status'}</th>
                      <th className="p-3 text-end">{isAr ? 'إجراءات' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium">
                    {filteredBills.map((bill) => {
                      const branch = resolveBranchForRecord(bill.clientId, bill.clientName);
                      const isPaid = bill.status === 'paid' || bill.amountPaid >= bill.amountDue;
                      const baseAmt = Math.round(((bill.amountDue || 0) / 1.05) * 100) / 100;
                      const vatAmt = Math.round(((bill.amountDue || 0) - baseAmt) * 100) / 100;

                      return (
                        <tr key={bill.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition">
                          <td className="p-3 font-mono font-bold text-indigo-600 dark:text-indigo-400">
                            WN-INV-{(bill.id || '').substring(0, 6).toUpperCase()}
                          </td>
                          <td className="p-3 font-bold text-slate-800 dark:text-slate-200">
                            {bill.isFranchiseInvoice ? (
                              <div>
                                <div className="text-indigo-700 dark:text-indigo-300 font-extrabold">
                                  {isAr ? 'الشركة الأم:' : 'Parent Company:'} {bill.franchiseName || franchiseName}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-semibold">
                                  {isAr
                                    ? `فاتورة ضريبية موحدة · ${bill.franchiseBranches?.length || branches.length} فروع متصلة`
                                    : `Consolidated Tax Invoice · ${bill.franchiseBranches?.length || branches.length} Connected Branches`}
                                </div>
                              </div>
                            ) : (
                              <div>
                                {branch ? (isAr && branch.nameAr ? branch.nameAr : branch.branchName || branch.name) : bill.clientName || bill.clientId}
                              </div>
                            )}
                          </td>
                          <td className="p-3 font-mono text-slate-600 dark:text-slate-400 tabular-nums">
                            <div className="font-sans font-semibold text-slate-800 dark:text-slate-200">{bill.billingPeriod || '--'}</div>
                            <span className="text-[11px]">{bill.dueDate || (bill.createdAt ? bill.createdAt.split('T')[0] : '--')}</span>
                          </td>
                          <td className="p-3 font-mono tabular-nums">
                            <div className="font-extrabold text-slate-900 dark:text-white">{(bill.amountDue || 0).toLocaleString()} AED</div>
                            <div className="text-[10px] text-slate-400">
                              {baseAmt.toFixed(2)} + {vatAmt.toFixed(2)} VAT
                            </div>
                          </td>
                          <td className="p-3">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold font-mono uppercase ${
                                isPaid
                                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                                  : 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                              }`}
                            >
                              {isPaid ? (isAr ? 'مسددة' : 'PAID') : (isAr ? 'مستحقة' : 'UNPAID')}
                            </span>
                          </td>
                          <td className="p-3 text-end">
                            <div className="inline-flex items-center gap-1.5">
                              {onViewInvoice && (
                                <button
                                  type="button"
                                  onClick={() => onViewInvoice(bill)}
                                  className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] font-bold transition cursor-pointer inline-flex items-center gap-1 whitespace-nowrap"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>{isAr ? 'عرض الفاتورة' : 'Tax Invoice'}</span>
                                </button>
                              )}
                              {!isPaid && onPayInvoice && (
                                <button
                                  type="button"
                                  onClick={() => onPayInvoice(bill)}
                                  className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold transition cursor-pointer whitespace-nowrap"
                                >
                                  {isAr ? 'سداد الآن' : 'Pay Now'}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handlePrintConsolidatedStatement(bill)}
                                className="p-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg transition cursor-pointer"
                                title={isAr ? 'طباعة الكشف' : 'Print Statement'}
                              >
                                <Printer className="w-3.5 h-3.5" />
                              </button>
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

      {/* TAB 5: NETWORK REQUESTS, INCIDENT REPORTS & FIELD ISSUES */}
      {activeSubTab === 'requests' && (
        <div className="space-y-4">
          <div className={`${surfaceCard} p-4 flex flex-wrap items-center justify-between gap-3`}>
            <div className="flex flex-wrap items-center gap-2.5">
              <Filter className="w-4 h-4 text-slate-400 shrink-0" />
              <select
                value={reqBranchFilter}
                onChange={(e) => setReqBranchFilter(e.target.value)}
                className={`${inputSurface} text-xs font-semibold px-3 py-2 rounded-xl focus:outline-none focus:border-indigo-600`}
              >
                <option value="all">{isAr ? 'كافة الفروع' : 'All Franchise Branches'}</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {isAr && b.nameAr ? b.nameAr : b.branchName || b.name} ({b.id})
                  </option>
                ))}
              </select>
            </div>

            {onRequestServiceForBranch && branches.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const chosen = (reqBranchFilter !== 'all' && branches.find((b) => b.id === reqBranchFilter)) || branches[0];
                  onRequestServiceForBranch(chosen);
                }}
                className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
              >
                <PlusCircle className="w-4 h-4" />
                <span>{isAr ? 'طلب خدمة طارئة لفرع' : 'Request Service for Branch'}</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Field Technical Alerts (ServiceLog hasIssue === true) & Incident Reports */}
            <div className={`${surfaceCard} p-5 space-y-3`}>
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <AlertOctagon className="w-4 h-4 text-amber-500" />
                  <span>{isAr ? 'البلاغات والملاحظات الفنية للفروع' : 'Incident Reports & Field Technical Alerts'}</span>
                </h4>
                <span className="text-xs font-mono text-slate-500 tabular-nums">
                  {filteredIssueLogs.length + filteredReports.length}
                </span>
              </div>

              {filteredIssueLogs.length === 0 && filteredReports.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  {isAr ? 'لا توجد بلاغات أو ملاحظات فنية مفتوحة على الفروع.' : 'No field issues or incident reports across these branches.'}
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[420px] overflow-y-auto">
                  {filteredReports.map((rep) => {
                    const branch = resolveBranchForRecord(rep.clientId, rep.clientName);
                    return (
                      <div key={rep.id} className="p-3.5 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20 space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-slate-900 dark:text-white">
                            {branch ? (isAr && branch.nameAr ? branch.nameAr : branch.branchName || branch.name) : rep.clientName}
                          </span>
                          <span className="font-mono text-[10px] font-bold uppercase text-rose-700 dark:text-rose-300">
                            {rep.severity} · {rep.status}
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">{rep.issueCategory}</p>
                        <p className="text-xs text-slate-600 dark:text-slate-400">{rep.description}</p>
                      </div>
                    );
                  })}

                  {filteredIssueLogs.map((log) => {
                    const branch = resolveBranchForRecord(log.clientId, log.clientName);
                    return (
                      <div key={log.id} className="p-3.5 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20 space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-slate-900 dark:text-white">
                            {branch ? (isAr && branch.nameAr ? branch.nameAr : branch.branchName || branch.name) : log.clientName}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                            {formatDateDDMMYYYY(normalizeServiceDateISO(getEffectiveServiceLogDate(log)) || log.originalDate)}
                          </span>
                        </div>
                        {log.issueTypes && log.issueTypes.length > 0 && (
                          <p className="text-xs font-bold text-amber-800 dark:text-amber-300">
                            {log.issueTypes.join(' · ')}
                          </p>
                        )}
                        {log.issueDetails && (
                          <p className="text-xs text-slate-600 dark:text-slate-400">{log.issueDetails}</p>
                        )}
                        {branch && (
                          <button
                            type="button"
                            onClick={() => onOpenCertificate(log, branch)}
                            className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                          >
                            {isAr ? 'مراجعة الشهادة والصور' : 'Inspect Log & Photos'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Service Requests Across All Branches */}
            <div className={`${surfaceCard} p-5 space-y-3`}>
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-indigo-500" />
                  <span>{isAr ? 'طلبات الخدمة الإضافية والطوارئ' : 'Branch Service Requests'}</span>
                </h4>
                <span className="text-xs font-mono text-slate-500 tabular-nums">{filteredRequests.length}</span>
              </div>

              {filteredRequests.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  {isAr ? 'لا توجد طلبات خدمة مسجلة حتى الآن.' : 'No service requests submitted across these branches yet.'}
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[420px] overflow-y-auto">
                  {filteredRequests.map((req) => {
                    const branch = resolveBranchForRecord(req.clientId, req.clientName);
                    return (
                      <div key={req.id} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-slate-900 dark:text-white">
                            {branch ? (isAr && branch.nameAr ? branch.nameAr : branch.branchName || branch.name) : req.branchName || req.clientName}
                          </span>
                          <span className="font-mono text-[10px] font-bold uppercase text-indigo-600 dark:text-indigo-400">
                            {req.priority} · {req.status}
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          {req.serviceType}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatDateDDMMYYYY(req.preferredDate)} {req.preferredTimeSlot ? `· ${req.preferredTimeSlot}` : ''}
                        </div>
                        {req.notes && (
                          <p className="text-xs text-slate-600 dark:text-slate-400">{req.notes}</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
