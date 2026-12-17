import React, { useMemo, useState, useEffect } from 'react';
import { WingiInlineLoader } from './WingiLoader';
import {
  Building2,
  Check,
  FileText,
  Loader2,
  Receipt,
  Sparkles,
  X,
} from 'lucide-react';
import { addDoc, collection, db } from '../firebase';
import {
  BillingRecord,
  BillingStatus,
  Client,
  FranchiseInvoiceBranchItem,
  ServiceLog,
} from '../types';
import { formatFrequencyLabel } from '../utils/scheduleEngine';
import { getClientPaymentPeriodNumbers, formatPaymentPeriodDisplay } from '../utils/paymentScheduleUtils';
import { logInvoiceCreated } from '../utils/invoiceHistoryLogger';
import { useLanguage } from '../utils/LanguageContext';
import SaveActionButton from './SaveActionButton';
import { showAppToast } from '../utils/appToast';

interface FranchiseConsolidatedInvoiceModalProps {
  clients: Client[];
  serviceLogs: ServiceLog[];
  actorName?: string;
  initialFranchiseKey?: string;
  onClose: () => void;
  onSuccess: (message: string, createdRecord: BillingRecord) => void;
  onError: (message: string) => void;
}

interface EditableBranchRow extends FranchiseInvoiceBranchItem {
  included: boolean;
  contractMonthlyAmount: number;
  completedLogsAmount: number;
  completedVisitsCount: number;
  schedulePeriodLabel: string;
}

interface FranchiseGroupInfo {
  key: string;
  franchiseId: string;
  franchiseName: string;
  branches: Client[];
  primaryBranch: Client;
}

export default function FranchiseConsolidatedInvoiceModal({
  clients,
  serviceLogs,
  actorName = 'Admin / Accounting',
  initialFranchiseKey,
  onClose,
  onSuccess,
  onError,
}: FranchiseConsolidatedInvoiceModalProps) {
  const { language } = useLanguage();
  const isAr = language === 'ar';

  // Group all franchise clients by franchiseId or normalized franchiseName
  const franchiseGroups = useMemo<FranchiseGroupInfo[]>(() => {
    const map = new Map<string, FranchiseGroupInfo>();

    clients.forEach((c) => {
      const fName = (c.franchiseName || '').trim();
      const fId = (c.franchiseId || '').trim();
      if (!c.isFranchise && !fName && !fId) return;

      const resolvedName = fName || c.name;
      const key = fId
        ? `id:${fId.toLowerCase()}`
        : `name:${resolvedName.toLowerCase()}`;

      const existing = map.get(key);
      if (existing) {
        existing.branches.push(c);
        if (fName && existing.franchiseName === existing.branches[0]?.name && existing.branches[0]?.franchiseName?.trim() === '') {
          existing.franchiseName = fName;
        }
        if (
          c.billingResponsible === 'franchise_level' &&
          existing.primaryBranch.billingResponsible !== 'franchise_level'
        ) {
          existing.primaryBranch = c;
        }
      } else {
        map.set(key, {
          key,
          franchiseId: fId || `FRN-${resolvedName.replace(/[^a-zA-Z0-9]/g, '').substring(0, 6).toUpperCase() || 'GRP'}`,
          franchiseName: resolvedName,
          branches: [c],
          primaryBranch: c,
        });
      }
    });

    return Array.from(map.values()).sort((a, b) =>
      a.franchiseName.localeCompare(b.franchiseName)
    );
  }, [clients]);

  const [selectedGroupKey, setSelectedGroupKey] = useState<string>(() => {
    if (initialFranchiseKey && franchiseGroups.some((g) => g.key === initialFranchiseKey)) {
      return initialFranchiseKey;
    }
    return franchiseGroups[0]?.key || '';
  });

  const selectedGroup = useMemo(
    () => franchiseGroups.find((g) => g.key === selectedGroupKey) || franchiseGroups[0] || null,
    [franchiseGroups, selectedGroupKey]
  );

  // Invoice header metadata (Parent Company level)
  const [parentCompanyName, setParentCompanyName] = useState('');
  const [parentTrn, setParentTrn] = useState('');
  const [parentLocation, setParentLocation] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [billingPeriod, setBillingPeriod] = useState(() =>
    new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
  );
  const [invoiceDate, setInvoiceDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().split('T')[0];
  });
  const [paymentType, setPaymentType] = useState<'postpaid' | 'prepaid'>('postpaid');
  const [paysVat, setPaysVat] = useState<boolean>(true);
  const [calcBasis, setCalcBasis] = useState<'contract' | 'completed_logs'>('contract');
  const [invoiceNotes, setInvoiceNotes] = useState('');
  const [branchRows, setBranchRows] = useState<EditableBranchRow[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Populate parent & branch line items whenever selected franchise or billingPeriod changes
  useEffect(() => {
    if (!selectedGroup) {
      setBranchRows([]);
      return;
    }

    const primary = selectedGroup.primaryBranch;
    setParentCompanyName(selectedGroup.franchiseName);

    const firstTrn =
      selectedGroup.branches.find((b) => Boolean(b.vatNumber && b.vatNumber.trim()))?.vatNumber?.trim() || '';
    setParentTrn(firstTrn);
    setParentLocation('');
    setParentPhone(primary.phone || '');

    const hasVatBranches = selectedGroup.branches.some(
      (b) => b.paysVat !== false && Boolean(b.vatNumber?.trim())
    );
    setPaysVat(hasVatBranches || selectedGroup.branches.every((b) => b.paysVat !== false));

    const isPrepaid =
      primary.paymentTiming === 'prepaid' ||
      (primary.paymentTiming !== 'postpaid' && Boolean(primary.isPrepaidUpfront));
    setPaymentType(isPrepaid ? 'prepaid' : 'postpaid');

    const { end: dueDay } = getClientPaymentPeriodNumbers(primary);
    const safeDueDay = Math.min(Math.max(1, dueDay >= 99 ? 15 : dueDay), 28);
    const now = new Date();
    const computedDue = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(safeDueDay).padStart(2, '0')}`;
    if (primary.paymentDuePeriod) {
      setDueDate(computedDue);
    }

    // Build itemized branch rows
    const rows: EditableBranchRow[] = selectedGroup.branches.map((branch) => {
      const freqNum = parseInt(String(branch.frequency || '1'), 10) || 1;
      const unitPrice = Number(branch.pricePerClean) || 0;
      const contractAmt =
        Number(branch.monthlyAmountInclTax) > 0
          ? Number(branch.monthlyAmountInclTax)
          : unitPrice * freqNum;

      const doneLogs = (serviceLogs || []).filter(
        (s) =>
          s.status === 'done' &&
          (s.clientId === branch.id ||
            (branch.name && s.clientName && s.clientName.toLowerCase() === branch.name.toLowerCase()))
      );
      const completedAmt = doneLogs.length > 0 ? doneLogs.length * (unitPrice || 150) : contractAmt;
      const schedulePeriodLabel = formatPaymentPeriodDisplay(branch, isAr ? 'ar' : 'en').label;
      const freqText = formatFrequencyLabel(branch.frequency, isAr ? 'ar' : 'en');
      const activeTotal = calcBasis === 'completed_logs' ? completedAmt : contractAmt;
      const net = paysVat ? Math.round((activeTotal / 1.05) * 100) / 100 : activeTotal;
      const vat = paysVat ? Math.round((activeTotal - net) * 100) / 100 : 0;

      const desc =
        calcBasis === 'completed_logs' && doneLogs.length > 0
          ? `${branch.serviceType || 'GTC'} (${doneLogs.length} ${isAr ? 'زيارات منجزة' : 'completed visits'} @ ${unitPrice || 150} AED)`
          : `${branch.serviceType || 'GTC'} (${freqText})`;

      return {
        included: true,
        clientId: branch.id || '',
        branchName: branch.branchName || branch.name,
        clientName: branch.name,
        nameAr: branch.nameAr || '',
        location: branch.location || '',
        phone: branch.phone || '',
        vatNumber: branch.vatNumber || firstTrn,
        serviceType: branch.serviceType || 'GTC',
        frequency: freqText,
        billingPeriod: `${billingPeriod}${schedulePeriodLabel ? ` (${schedulePeriodLabel})` : ''}`,
        visitsCount: calcBasis === 'completed_logs' && doneLogs.length > 0 ? doneLogs.length : freqNum,
        unitPrice,
        netAmountExclVat: net,
        vatAmount: vat,
        totalAmountInclVat: activeTotal,
        serviceDescription: desc,
        contractMonthlyAmount: contractAmt,
        completedLogsAmount: completedAmt,
        completedVisitsCount: doneLogs.length,
        schedulePeriodLabel,
      };
    });

    setBranchRows(rows);
  }, [selectedGroup?.key]);

  // Recompute row amounts when VAT toggle or calculation basis changes
  const handleBasisChange = (basis: 'contract' | 'completed_logs') => {
    setCalcBasis(basis);
    setBranchRows((prev) =>
      prev.map((row) => {
        const total = basis === 'completed_logs' ? row.completedLogsAmount : row.contractMonthlyAmount;
        const net = paysVat ? Math.round((total / 1.05) * 100) / 100 : total;
        const vat = paysVat ? Math.round((total - net) * 100) / 100 : 0;
        const visits =
          basis === 'completed_logs' && row.completedVisitsCount > 0
            ? row.completedVisitsCount
            : parseInt(String(selectedGroup?.branches.find((b) => b.id === row.clientId)?.frequency || '1'), 10) || 1;
        const desc =
          basis === 'completed_logs' && row.completedVisitsCount > 0
            ? `${row.serviceType} (${row.completedVisitsCount} ${isAr ? 'زيارات منجزة' : 'completed visits'} @ ${row.unitPrice || 150} AED)`
            : `${row.serviceType} (${row.frequency})`;
        return {
          ...row,
          visitsCount: visits,
          totalAmountInclVat: total,
          netAmountExclVat: net,
          vatAmount: vat,
          serviceDescription: desc,
        };
      })
    );
  };

  const handleToggleVat = () => {
    const nextVat = !paysVat;
    setPaysVat(nextVat);
    setBranchRows((prev) =>
      prev.map((row) => {
        const total = Number(row.totalAmountInclVat) || 0;
        const net = nextVat ? Math.round((total / 1.05) * 100) / 100 : total;
        const vat = nextVat ? Math.round((total - net) * 100) / 100 : 0;
        return {
          ...row,
          netAmountExclVat: net,
          vatAmount: vat,
        };
      })
    );
  };

  const updateRowField = (
    idx: number,
    patch: Partial<EditableBranchRow>
  ) => {
    setBranchRows((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const nextRow = { ...row, ...patch };
        if (patch.totalAmountInclVat !== undefined) {
          const total = Math.max(0, Number(patch.totalAmountInclVat) || 0);
          const net = paysVat ? Math.round((total / 1.05) * 100) / 100 : total;
          const vat = paysVat ? Math.round((total - net) * 100) / 100 : 0;
          nextRow.totalAmountInclVat = total;
          nextRow.netAmountExclVat = net;
          nextRow.vatAmount = vat;
        }
        return nextRow;
      })
    );
  };

  const includedRows = useMemo(
    () => branchRows.filter((r) => r.included),
    [branchRows]
  );

  const totals = useMemo(() => {
    const grandTotal = includedRows.reduce((s, r) => s + (Number(r.totalAmountInclVat) || 0), 0);
    const totalNet = paysVat ? Math.round((grandTotal / 1.05) * 100) / 100 : grandTotal;
    const totalVat = paysVat ? Math.round((grandTotal - totalNet) * 100) / 100 : 0;
    return { grandTotal, totalNet, totalVat };
  }, [includedRows, paysVat]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGroup) {
      onError(isAr ? 'لا توجد مجموعات فرنشايز مسجلة.' : 'No franchise groups registered.');
      return;
    }
    if (!parentCompanyName.trim()) {
      onError(isAr ? 'يرجى إدخال اسم الشركة الأم للفرنشايز.' : 'Please enter the parent franchise company name.');
      return;
    }
    if (includedRows.length === 0) {
      onError(isAr ? 'يرجى تحديد فرع واحد على الأقل في الفاتورة.' : 'Please select at least one connected branch to include.');
      return;
    }
    if (totals.grandTotal <= 0) {
      onError(isAr ? 'إجمالي مبلغ الفاتورة يجب أن يكون أكبر من 0.' : 'Invoice total must be greater than 0.');
      return;
    }

    setIsSubmitting(true);
    try {
      const todayStr = new Date().toISOString().split('T')[0];
      const initialStatus: BillingStatus = dueDate < todayStr ? 'late' : 'unpaid';
      const primary = selectedGroup.primaryBranch;

      const cleanBranches: FranchiseInvoiceBranchItem[] = includedRows.map((r) => {
        const total = Number(r.totalAmountInclVat) || 0;
        const net = paysVat ? Math.round((total / 1.05) * 100) / 100 : total;
        const vat = paysVat ? Math.round((total - net) * 100) / 100 : 0;
        return {
          clientId: String(r.clientId || ''),
          branchName: String(r.branchName || r.clientName || 'Main Branch'),
          clientName: String(r.clientName || r.branchName || ''),
          nameAr: String(r.nameAr || ''),
          location: String(r.location || ''),
          phone: String(r.phone || ''),
          vatNumber: String((r.vatNumber || parentTrn || '').trim()),
          serviceType: String(r.serviceType || 'GTC'),
          frequency: String(r.frequency || '1x / month'),
          billingPeriod: String(r.billingPeriod || billingPeriod).trim(),
          visitsCount: Number(r.visitsCount) || 1,
          unitPrice: Number(r.unitPrice) || 0,
          netAmountExclVat: net,
          vatAmount: vat,
          totalAmountInclVat: total,
          serviceDescription: String(r.serviceDescription || r.serviceType || 'Maintenance Service'),
        };
      });

      const payload = {
        clientId: selectedGroup.franchiseId,
        clientName: parentCompanyName.trim(),
        amountDue: totals.grandTotal,
        amountPaid: 0,
        dueDate,
        invoiceDate,
        status: initialStatus,
        paymentType,
        billingPeriod: billingPeriod.trim(),
        paysVat,
        isTaxIncluded: paysVat,
        showCompanyTrn: paysVat,
        vatAmount: totals.totalVat,
        netAmountExclTax: totals.totalNet,
        totalAmountExclVat: totals.totalNet,
        clientTrn: parentTrn.trim(),
        clientLocation: parentLocation.trim(),
        clientPhone: parentPhone.trim(),
        serviceName: isAr
          ? 'فاتورة ضريبية'
          : 'Tax Invoice',
        serviceDescription: cleanBranches
          .map((b) => `${b.branchName}: ${b.serviceType} (${b.frequency})`)
          .join(' | '),
        isFranchiseInvoice: true,
        franchiseId: selectedGroup.franchiseId,
        franchiseName: parentCompanyName.trim(),
        franchiseBranches: cleanBranches,
        ...(invoiceNotes.trim() ? { notes: invoiceNotes.trim() } : {}),
        createdAt: new Date().toISOString(),
      };

      const docRef = await addDoc(collection(db, 'billing_records'), payload);
      const createdRecord: BillingRecord = { id: docRef.id, ...payload };

      logInvoiceCreated(
        createdRecord,
        actorName,
        `Issued Consolidated Franchise Tax Invoice for ${parentCompanyName.trim()} (${cleanBranches.length} branches, Total: ${totals.grandTotal.toFixed(2)} AED)`
      ).catch((err) => console.warn('History log create error:', err));

      const successMsg = isAr
        ? `تم إصدار الفاتورة الضريبية المجمّعة لشركة ${parentCompanyName.trim()} (${cleanBranches.length} فروع) بنجاح.`
        : `Consolidated Franchise Tax Invoice issued for ${parentCompanyName.trim()} (${cleanBranches.length} branches).`;
      showAppToast(successMsg, 'success');
      setIsSubmitting(false);
      await new Promise((r) => setTimeout(r, 700));
      onSuccess(successMsg, createdRecord);
      onClose();
    } catch (err) {
      console.error('Failed to issue franchise invoice:', err);
      const errMsg = isAr
        ? 'تعذر إصدار فاتورة الفرنشايز المجمّعة.'
        : 'Failed to issue consolidated franchise invoice.';
      showAppToast(errMsg, 'error');
      onError(errMsg);
      setIsSubmitting(false);
    }
  };

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-3 sm:p-5 overflow-y-auto animate-fade-in"
    >
      <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-5xl max-h-[94vh] shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 bg-slate-950 text-white flex items-center justify-between gap-3 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-400/30 text-cyan-300 flex items-center justify-center shrink-0">
              <Building2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-extrabold text-white truncate">
                {isAr
                  ? 'إصدار فاتورة ضريبية مجمّعة للفرنشايز بالكامل'
                  : 'Issue Consolidated Franchise Tax Invoice'}
              </h3>
              <p className="text-xs text-slate-400 truncate">
                {isAr
                  ? 'فاتورة باسم الشركة الأم تتضمن تفاصيل جميع الفروع المتصلة والضريبة والخدمة والتكرار'
                  : 'Billed to Parent Company with itemized branches, tax numbers, service types, frequencies & VAT'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white transition cursor-pointer flex items-center justify-center shrink-0"
            aria-label={isAr ? 'إغلاق' : 'Close'}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {franchiseGroups.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <Building2 className="w-10 h-10 text-slate-300 mx-auto" />
            <h4 className="text-sm font-bold text-slate-800 dark:text-white">
              {isAr ? 'لا توجد مجموعات فرنشايز مسجلة بعد' : 'No Franchise Groups Found'}
            </h4>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {isAr
                ? 'قم بتفعيل خيار "عميل فرع فرنشايز" وإدخال اسم مجموعة الفرنشايز في ملفات الفروع لتظهر هنا تلقائياً.'
                : 'Enable "Is Franchise Branch?" and assign a Franchise Group / Parent Name on client profiles to combine them into a single franchise tax invoice.'}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-2 min-h-[40px] px-5 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold cursor-pointer"
            >
              {isAr ? 'إغلاق' : 'Close'}
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex-1 flex flex-col overflow-hidden">
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
              {/* Step 1: Select Franchise Parent Company */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-5">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    {isAr ? 'اختر الشركة الأم (مجموعة الفرنشايز)' : 'Select Parent Franchise Company'}
                  </label>
                  <select
                    value={selectedGroup?.key || ''}
                    onChange={(e) => setSelectedGroupKey(e.target.value)}
                    className="w-full min-h-[42px] px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-indigo-600"
                  >
                    {franchiseGroups.map((g) => (
                      <option key={g.key} value={g.key}>
                        {g.franchiseName} ({g.branches.length} {isAr ? 'فروع' : 'branches'}) · {g.franchiseId}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="lg:col-span-4">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    {isAr ? 'اسم الشركة الأم في الفاتورة (Billed To)' : 'Parent Company Name on Invoice'}
                  </label>
                  <input
                    type="text"
                    required
                    value={parentCompanyName}
                    onChange={(e) => setParentCompanyName(e.target.value)}
                    placeholder="e.g. Seashell Refreshments LLC"
                    className="w-full min-h-[42px] px-3.5 py-2 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:border-indigo-600"
                  />
                </div>

                <div className="lg:col-span-3">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                    {isAr ? 'الرقم الضريبي للشركة الأم (TRN)' : 'Parent Company Tax No (TRN)'}
                  </label>
                  <input
                    type="text"
                    value={parentTrn}
                    onChange={(e) => setParentTrn(e.target.value)}
                    placeholder="e.g. 100XXXXXXXXXXXX"
                    className="w-full min-h-[42px] px-3.5 py-2 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:border-indigo-600"
                  />
                </div>
              </div>

              {/* Parent Contact & Billing Period Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="lg:col-span-2">
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">
                    {isAr ? 'عنوان الشركة الأم / المقر الرئيسي' : 'Parent Company Address / HQ'}
                  </label>
                  <input
                    type="text"
                    value={parentLocation}
                    onChange={(e) => setParentLocation(e.target.value)}
                    placeholder={isAr ? 'مثال: المقر الرئيسي، العين، الإمارات' : 'Optional HQ Address (e.g. Al Ain, UAE)'}
                    className="w-full min-h-[40px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">
                    {isAr ? 'هاتف الشركة الأم' : 'Parent Phone'}
                  </label>
                  <input
                    type="text"
                    value={parentPhone}
                    onChange={(e) => setParentPhone(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-800 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">
                    {isAr ? 'فترة الفاتورة (Billing Period)' : 'Billing Period'}
                  </label>
                  <input
                    type="text"
                    required
                    value={billingPeriod}
                    onChange={(e) => {
                      const val = e.target.value;
                      setBillingPeriod(val);
                      setBranchRows((prev) =>
                        prev.map((r) => ({
                          ...r,
                          billingPeriod: `${val}${r.schedulePeriodLabel ? ` (${r.schedulePeriodLabel})` : ''}`,
                        }))
                      );
                    }}
                    className="w-full min-h-[40px] px-3 py-2 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1">
                    {isAr ? 'تاريخ الاستحقاق' : 'Payment Due Date'}
                  </label>
                  <input
                    type="date"
                    required
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-2 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-800 dark:text-white"
                  />
                </div>
              </div>

              {/* Calculation Basis & Tax Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3 py-3 border-y border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-slate-600 dark:text-slate-400">
                    {isAr ? 'احتساب الرسوم حسب:' : 'Charge Basis:'}
                  </span>
                  <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                    <button
                      type="button"
                      onClick={() => handleBasisChange('contract')}
                      className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                        calcBasis === 'contract'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {isAr ? 'العقد الشهري (السعر × التكرار)' : 'Contract Rate (Price × Freq)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleBasisChange('completed_logs')}
                      className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                        calcBasis === 'completed_logs'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {isAr ? 'الزيارات المنجزة فعلياً' : 'Completed Visits'}
                    </button>
                  </div>

                  <select
                    value={paymentType}
                    onChange={(e) => setPaymentType(e.target.value as 'postpaid' | 'prepaid')}
                    className="min-h-[40px] px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100"
                  >
                    <option value="postpaid">{isAr ? 'دفع آجل (Postpaid)' : 'Postpaid Invoice'}</option>
                    <option value="prepaid">{isAr ? 'دفع مسبق (Prepaid)' : 'Prepaid Invoice'}</option>
                  </select>
                </div>

                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-slate-500 font-semibold">{isAr ? 'تاريخ الإصدار:' : 'Issue Date:'}</span>
                    <input
                      type="date"
                      value={invoiceDate}
                      onChange={(e) => setInvoiceDate(e.target.value)}
                      className="min-h-[38px] px-2.5 py-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-mono text-slate-800 dark:text-white"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleVat}
                    className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-bold transition border cursor-pointer whitespace-nowrap ${
                      paysVat
                        ? 'bg-emerald-600 text-white border-emerald-700'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {paysVat
                      ? isAr ? 'ضريبة 5% VAT مفعلة ✓' : '5% UAE VAT Included ✓'
                      : isAr ? 'بدون ضريبة ✕' : 'Non-VAT (No TRN) ✕'}
                  </button>
                </div>
              </div>

              {/* Step 3: Connected Branches Itemized Table */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                    {isAr
                      ? `الفروع المرتبطة بشركة ${parentCompanyName || '...'} (${includedRows.length}/${branchRows.length})`
                      : `Connected Branches for ${parentCompanyName || '...'} (${includedRows.length}/${branchRows.length} included)`}
                  </h4>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {isAr ? 'يمكنك تعديل الوصف، الرقم الضريبي، أو المبلغ لأي فرع' : 'Edit description, TRN, or amount for any branch before issuing'}
                  </span>
                </div>

                <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-x-auto">
                  <table className="w-full text-start border-collapse text-xs tabular-nums min-w-[820px]">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300 font-bold text-[11px]">
                        <th className="p-3 w-10 text-center">✓</th>
                        <th className="p-3">{isAr ? 'الفرع والموقع' : 'Branch & Location'}</th>
                        <th className="p-3">{isAr ? 'نوع الخدمة والتكرار' : 'Service Type & Frequency'}</th>
                        <th className="p-3">{isAr ? 'الرقم الضريبي للفرع' : 'Branch TRN'}</th>
                        <th className="p-3">{isAr ? 'تفاصيل الرسوم / الفوترة' : 'Charged For / Billing Period'}</th>
                        <th className="p-3 text-end">{isAr ? 'الإجمالي (د.إ)' : 'Total (AED)'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {branchRows.map((row, idx) => (
                        <tr
                          key={row.clientId || idx}
                          className={`transition ${
                            row.included
                              ? 'bg-white dark:bg-slate-900'
                              : 'bg-slate-50/70 dark:bg-slate-950/50 opacity-55'
                          }`}
                        >
                          <td className="p-3 text-center align-top pt-4">
                            <button
                              type="button"
                              onClick={() => updateRowField(idx, { included: !row.included })}
                              className={`w-6 h-6 rounded-md border flex items-center justify-center mx-auto cursor-pointer transition ${
                                row.included
                                  ? 'bg-indigo-600 border-indigo-600 text-white'
                                  : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-600 text-transparent'
                              }`}
                              aria-label="Include branch"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          </td>
                          <td className="p-3 align-top space-y-0.5">
                            {row.clientName && (
                              <div className="text-[10.5px] font-bold text-slate-700 dark:text-slate-300 leading-tight">
                                {isAr && row.nameAr ? row.nameAr : row.clientName}
                              </div>
                            )}
                            <div className="leading-snug">
                              <span className="font-bold text-slate-900 dark:text-white">{row.branchName}</span>
                              {row.location && !row.branchName.toLowerCase().includes(row.location.toLowerCase()) && (
                                <span className="font-normal text-slate-600 dark:text-slate-400"> ({row.location})</span>
                              )}
                            </div>
                          </td>
                          <td className="p-3 align-top space-y-1.5">
                            <input
                              type="text"
                              value={row.serviceType}
                              onChange={(e) => updateRowField(idx, { serviceType: e.target.value })}
                              className="w-full min-h-[34px] px-2.5 py-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-bold text-slate-800 dark:text-slate-100"
                              placeholder="Service Type"
                            />
                            <input
                              type="text"
                              value={row.frequency}
                              onChange={(e) => updateRowField(idx, { frequency: e.target.value })}
                              className="w-full min-h-[32px] px-2.5 py-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-[11px] text-slate-700 dark:text-slate-300"
                              placeholder="Frequency"
                            />
                          </td>
                          <td className="p-3 align-top">
                            <input
                              type="text"
                              value={row.vatNumber || ''}
                              onChange={(e) => updateRowField(idx, { vatNumber: e.target.value })}
                              placeholder={parentTrn || 'Optional TRN'}
                              className="w-36 min-h-[34px] px-2.5 py-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-mono text-slate-800 dark:text-slate-100"
                            />
                          </td>
                          <td className="p-3 align-top space-y-1.5">
                            <input
                              type="text"
                              value={row.serviceDescription || ''}
                              onChange={(e) => updateRowField(idx, { serviceDescription: e.target.value })}
                              className="w-full min-h-[34px] px-2.5 py-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-800 dark:text-slate-100"
                              placeholder="What this branch is charged for"
                            />
                            <input
                              type="text"
                              value={row.billingPeriod || ''}
                              onChange={(e) => updateRowField(idx, { billingPeriod: e.target.value })}
                              className="w-full min-h-[32px] px-2.5 py-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-[11px] text-slate-600 dark:text-slate-300"
                              placeholder="Branch billing period"
                            />
                          </td>
                          <td className="p-3 align-top text-end space-y-1">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={row.totalAmountInclVat}
                              onChange={(e) =>
                                updateRowField(idx, { totalAmountInclVat: Number(e.target.value) })
                              }
                              className="w-28 min-h-[36px] px-2.5 py-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-mono font-extrabold text-end text-slate-900 dark:text-white"
                            />
                            {paysVat && (
                              <div className="text-[10px] font-mono text-slate-500">
                                {row.netAmountExclVat.toFixed(2)} + {row.vatAmount.toFixed(2)} VAT
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Notes & Tax Totals Summary */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                <div className="md:col-span-7">
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-400 mb-1.5">
                    {isAr ? 'ملاحظات الفاتورة الضريبية' : 'Tax Invoice Remarks / Ledger Notes'}
                  </label>
                  <textarea
                    value={invoiceNotes}
                    onChange={(e) => setInvoiceNotes(e.target.value)}
                    placeholder={
                      isAr
                        ? 'ملاحظات إضافية تظهر أسفل الفاتورة الضريبية...'
                        : 'Optional remarks printed on the consolidated franchise tax invoice...'
                    }
                    className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-slate-100 h-24 resize-none"
                  />
                </div>

                <div className="md:col-span-5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 space-y-2 text-xs tabular-nums">
                  <div className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span>{isAr ? 'المبلغ قبل الضريبة (Subtotal):' : 'Subtotal (Excl. VAT):'}</span>
                    <span className="font-mono font-bold">
                      {totals.totalNet.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
                    </span>
                  </div>
                  <div className="flex justify-between text-indigo-700 dark:text-indigo-400">
                    <span>{isAr ? 'ضريبة القيمة المضافة (5% VAT):' : 'UAE VAT (5%):'}</span>
                    <span className="font-mono font-bold">
                      {totals.totalVat.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
                    </span>
                  </div>
                  <div className="border-t border-slate-200 dark:border-slate-700 pt-2 flex justify-between items-center text-sm font-black text-slate-900 dark:text-white">
                    <span>{isAr ? 'الإجمالي المستحق:' : 'Grand Total Due:'}</span>
                    <span className="font-mono text-base text-indigo-600 dark:text-indigo-400">
                      {totals.grandTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Footer Actions */}
            <div className="px-5 sm:px-6 py-4 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-end gap-3 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] px-5 py-2 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <SaveActionButton
                type="submit"
                isLoading={isSubmitting}
                disabled={includedRows.length === 0}
                isAr={isAr}
                savingText={isAr ? 'جاري الإصدار...' : 'Issuing Tax Invoice...'}
                savedText={isAr ? 'تم الإصدار' : 'Invoice Issued'}
                className="min-h-[42px] px-6 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-2 cursor-pointer shadow-sm"
              >
                <Receipt className="w-4 h-4" />
                <span>
                  {isAr
                    ? `إصدار فاتورة الفرنشايز (${includedRows.length} فروع)`
                    : `Issue Franchise Tax Invoice (${includedRows.length} Branches)`}
                </span>
              </SaveActionButton>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
