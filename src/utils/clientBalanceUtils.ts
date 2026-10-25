import { Client, ServiceLog, BillingRecord } from '../types';
import { calculateUpfrontPaidThroughDate, getClientPaymentPeriodNumbers } from './paymentScheduleUtils';

export interface ClientBalanceMetrics {
  clientId: string;
  clientName: string;
  paymentModel: 'prepaid' | 'postpaid';
  isPrepaid: boolean;
  isPostpaid: boolean;
  
  // Service activity
  completedServicesCount: number;
  completedLogs: ServiceLog[];
  pricePerClean: number;
  totalServiceCost: number; // completedServicesCount * pricePerClean

  // Prepaid specifics
  prepaidDeposit: number; // Total upfront payments made
  prepaidBalance: number; // Balance remaining: deposit - totalServiceCost
  prepaidDeductions: number; // Total deducted from deposit so far
  prepaidRemainingVisits: number; // How many more cleans can be covered
  prepaidPercent: number; // 0 to 100% remaining
  isPrepaidCovered: boolean; // If covered through date is active
  paidThroughDate?: string;
  coveredMonths?: number;

  // Postpaid specifics
  postpaidBalance: number; // 0 when fully paid, or negative (-debt) when services done
  postpaidAccruedDebt: number; // Absolute value of unpaid service debt
  isPostpaidSettled: boolean; // True when balance is 0
  postpaidDebtPercent: number; // Meter fill based on expected monthly bill
  monthlyExpectedCost: number;

  // Universal display
  displayBalance: number; // Positive for prepaid remaining, negative for postpaid debt, 0 for settled
  statusLevel: 'healthy' | 'warning' | 'deficit' | 'settled';
  statusLabelEn: string;
  statusLabelAr: string;

  // Invoice tracking
  totalInvoiced: number;
  totalPaid: number;
  unpaidInvoicesCount: number;
  calculatedDueDate: string; // Next or standard due date based on client settings
}

/**
 * Normalizes client ID / name matching between records
 */
function isRecordForClient(recordClientId?: string, recordClientName?: string, client?: Client): boolean {
  if (!client) return false;
  const targetId = (client.id || '').trim().toLowerCase();
  const targetCode = (client.clientUniqueCode || '').trim().toLowerCase();
  const targetName = (client.name || '').trim().toLowerCase();

  if (recordClientId) {
    const rId = recordClientId.trim().toLowerCase();
    if (rId === targetId) return true;
    if (targetCode && rId === targetCode) return true;
    const cleanRId = rId.replace(/^cl[-_\s]*/i, '').replace(/[-_\s]/g, '');
    const cleanTargetId = targetId.replace(/^cl[-_\s]*/i, '').replace(/[-_\s]/g, '');
    if (cleanRId && cleanTargetId && cleanRId === cleanTargetId) return true;
  }

  if (recordClientName && targetName) {
    const rName = recordClientName.trim().toLowerCase();
    if (rName === targetName || rName.includes(targetName) || targetName.includes(rName)) return true;
  }

  return false;
}

/**
 * Calculates accurate pending balance and bar metrics for any client
 */
export function calculateClientBalance(
  client: Client,
  serviceLogs: ServiceLog[] = [],
  billingRecords: BillingRecord[] = []
): ClientBalanceMetrics {
  const isPrepaid = client.paymentTiming === 'prepaid' || (client.paymentTiming !== 'postpaid' && Boolean(client.isPrepaidUpfront));
  const paymentModel: 'prepaid' | 'postpaid' = isPrepaid ? 'prepaid' : 'postpaid';
  const pricePerClean = Number(client.pricePerClean) || 150;
  const frequencyMultiplier = parseInt(String(client.frequency || '1'), 10) || 1;
  const monthlyExpectedCost = pricePerClean * frequencyMultiplier;

  // 1. Gather all completed services for this client
  const clientLogs = serviceLogs.filter(log => isRecordForClient(log.clientId, log.clientName, client));
  const completedLogs = clientLogs.filter(log => log.status === 'done');
  const completedServicesCount = completedLogs.length;
  const totalServiceCost = completedServicesCount * pricePerClean;

  // 2. Gather all billing records for this client
  const clientBills = billingRecords.filter(bill => isRecordForClient(bill.clientId, bill.clientName, client));
  const totalInvoiced = clientBills.reduce((sum, b) => sum + (Number(b.amountDue) || 0), 0);
  const totalPaid = clientBills.reduce((sum, b) => sum + (Number(b.amountPaid) || 0), 0);
  const unpaidInvoices = clientBills.filter(b => b.status !== 'paid' && (Number(b.amountPaid) || 0) < (Number(b.amountDue) || 0));
  const unpaidInvoicesCount = unpaidInvoices.length;

  // 3. Due Date calculation based on client paymentDuePeriod or paymentDueDayStart/End
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth();
  const { end: dueDay } = getClientPaymentPeriodNumbers(client);
  const clampedDay = Math.min(Math.max(1, dueDay >= 99 ? 15 : dueDay), 28);
  const calculatedDueDate = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;

  if (isPrepaid) {
    // PREPAID BALANCE SYSTEM:
    // Client pays upfront -> After each completed service, service fee is deducted from balance
    // Initial deposit comes from lastPaymentAmount, or total paid billing records, or sum of prepaid records
    let prepaidDeposit = Number(client.lastPaymentAmount) || 0;
    if (prepaidDeposit === 0) {
      // Sum payments recorded as prepaid
      const prepaidPaidBills = clientBills
        .filter(b => b.paymentType === 'prepaid' || b.status === 'paid')
        .reduce((sum, b) => sum + (Number(b.amountPaid) || 0), 0);
      prepaidDeposit = prepaidPaidBills > 0 ? prepaidPaidBills : (client.isPrepaidUpfront ? monthlyExpectedCost * 3 : 0);
    }

    // Deduction after each completed service
    const prepaidDeductions = totalServiceCost;
    const prepaidBalance = prepaidDeposit - prepaidDeductions;
    const prepaidRemainingVisits = pricePerClean > 0 ? Math.max(0, Math.floor(prepaidBalance / pricePerClean)) : 0;
    const prepaidPercent = prepaidDeposit > 0 ? Math.max(0, Math.min(100, Math.round((prepaidBalance / prepaidDeposit) * 100))) : 0;

    const isPrepaidCovered = Boolean(
      client.paidThroughDate && new Date(client.paidThroughDate).getTime() >= new Date().setHours(0, 0, 0, 0)
    );

    let statusLevel: 'healthy' | 'warning' | 'deficit' | 'settled' = 'healthy';
    let statusLabelEn = `Prepaid Balance: ${prepaidBalance.toLocaleString()} AED`;
    let statusLabelAr = `رصيد مسبق الدفع: ${prepaidBalance.toLocaleString()} د.إ`;

    if (prepaidBalance < 0) {
      statusLevel = 'deficit';
      statusLabelEn = `Deficit: ${Math.abs(prepaidBalance).toLocaleString()} AED (Depleted)`;
      statusLabelAr = `عجز بالرصيد: ${Math.abs(prepaidBalance).toLocaleString()} د.إ (منتهي)`;
    } else if (prepaidBalance === 0) {
      statusLevel = 'warning';
      statusLabelEn = 'Prepaid Balance Depleted (0 AED)';
      statusLabelAr = 'الرصيد المسبق مستنفد (0 د.إ)';
    } else if (prepaidPercent < 30 || prepaidRemainingVisits <= 1) {
      statusLevel = 'warning';
      statusLabelEn = `Low Balance: ${prepaidBalance.toLocaleString()} AED (${prepaidRemainingVisits} clean left)`;
      statusLabelAr = `رصيد منخفض: ${prepaidBalance.toLocaleString()} د.إ (متبقي ${prepaidRemainingVisits} زيارة)`;
    }

    return {
      clientId: client.id || '',
      clientName: client.name,
      paymentModel: 'prepaid',
      isPrepaid: true,
      isPostpaid: false,
      completedServicesCount,
      completedLogs,
      pricePerClean,
      totalServiceCost,
      prepaidDeposit,
      prepaidBalance,
      prepaidDeductions,
      prepaidRemainingVisits,
      prepaidPercent,
      isPrepaidCovered,
      paidThroughDate: client.paidThroughDate,
      coveredMonths: client.lastPaymentCoveredMonths,
      postpaidBalance: 0,
      postpaidAccruedDebt: 0,
      isPostpaidSettled: true,
      postpaidDebtPercent: 0,
      monthlyExpectedCost,
      displayBalance: prepaidBalance,
      statusLevel,
      statusLabelEn,
      statusLabelAr,
      totalInvoiced,
      totalPaid,
      unpaidInvoicesCount,
      calculatedDueDate,
    };
  } else {
    // POSTPAID BALANCE SYSTEM:
    // Client pays postpaid -> balance starts at 0 -> after each completed service,
    // balance is on NEGATIVE, and increases on negative after each completed service,
    // until he pays the outstanding balance and then the balance turns into ZERO (0)!
    
    // Total cost of all completed services done:
    const accruedCost = totalServiceCost;
    // Total payments made by client toward these services:
    const totalPaymentsReceived = totalPaid;
    
    // Net debt remaining:
    const unpaidServiceDebt = Math.max(0, accruedCost - totalPaymentsReceived);

    // If there is unpaid service debt, the balance is NEGATIVE!
    // If client paid everything, balance is exactly 0.
    const postpaidBalance = unpaidServiceDebt > 0 ? -unpaidServiceDebt : 0;
    const isPostpaidSettled = postpaidBalance === 0;

    // Debt meter percentage against monthly expected capacity or total debt
    const capacity = monthlyExpectedCost > 0 ? monthlyExpectedCost : 1000;
    const postpaidDebtPercent = Math.min(100, Math.round((unpaidServiceDebt / capacity) * 100));

    let statusLevel: 'healthy' | 'warning' | 'deficit' | 'settled' = 'settled';
    let statusLabelEn = 'Settled • 0 AED (No Pending Debt)';
    let statusLabelAr = 'مسدد بالكامل • 0 د.إ (لا توجد مديونية)';

    if (!isPostpaidSettled) {
      statusLevel = unpaidServiceDebt > monthlyExpectedCost ? 'deficit' : 'warning';
      statusLabelEn = `Accrued Balance: -${unpaidServiceDebt.toLocaleString()} AED (${completedServicesCount} services)`;
      statusLabelAr = `رصيد معلق: -${unpaidServiceDebt.toLocaleString()} د.إ (${completedServicesCount} خدمات)`;
    }

    return {
      clientId: client.id || '',
      clientName: client.name,
      paymentModel: 'postpaid',
      isPrepaid: false,
      isPostpaid: true,
      completedServicesCount,
      completedLogs,
      pricePerClean,
      totalServiceCost,
      prepaidDeposit: 0,
      prepaidBalance: 0,
      prepaidDeductions: 0,
      prepaidRemainingVisits: 0,
      prepaidPercent: 0,
      isPrepaidCovered: false,
      postpaidBalance, // negative number e.g. -1500 or 0
      postpaidAccruedDebt: unpaidServiceDebt,
      isPostpaidSettled,
      postpaidDebtPercent,
      monthlyExpectedCost,
      displayBalance: postpaidBalance, // negative or 0
      statusLevel,
      statusLabelEn,
      statusLabelAr,
      totalInvoiced,
      totalPaid,
      unpaidInvoicesCount,
      calculatedDueDate,
    };
  }
}

/**
 * Checks if a monthly invoice should be skipped for a client because they paid upfront for multi-months
 */
export function shouldSkipMonthlyInvoiceForClient(
  client: Client,
  targetDate: Date = new Date()
): { shouldSkip: boolean; reasonEn: string; reasonAr: string } {
  const isPrepaid = client.paymentTiming === 'prepaid' || (client.paymentTiming !== 'postpaid' && Boolean(client.isPrepaidUpfront));
  
  if (!isPrepaid) {
    return { shouldSkip: false, reasonEn: 'Client is postpaid; monthly invoice required.', reasonAr: 'عميل آجل؛ مطلوب فاتورة شهرية.' };
  }

  const paidThrough = client.paidThroughDate;
  const coveredMonths = Number(client.lastPaymentCoveredMonths) || 0;

  if (paidThrough && coveredMonths > 0) {
    const end = new Date(paidThrough);
    end.setHours(23, 59, 59, 999);
    
    // Check if target billing month is within the paid through range
    if (end >= targetDate) {
      return {
        shouldSkip: true,
        reasonEn: `Prepaid upfront (${coveredMonths} months) covered through ${paidThrough}. No monthly invoice generated.`,
        reasonAr: `مدفوع مقدماً (${coveredMonths} أشهر) مغطى حتى ${paidThrough}. لن يتم إصدار فاتورة شهرية.`,
      };
    }
  }

  return { shouldSkip: false, reasonEn: 'Prepaid coverage expired or not set.', reasonAr: 'التغطية المسبقة منتهية أو غير محددة.' };
}

export interface ClientAgingBucket {
  client: Client;
  totalBalanceDue: number;
  totalOutstanding: number; // alias
  unpaidInvoicesCount: number;
  current0to30: number;
  current: number; // alias
  overdue31to60: number;
  days31to60: number; // alias
  overdue61to90: number;
  days61to90: number; // alias
  overdue90Plus: number;
  days90Plus: number; // alias
  oldestDueDate: string;
  maxDaysOverdue: number;
  riskTier: 'current' | '31-60' | '61-90' | '90+';
  unpaidInvoiceRefs: string[];
  unpaidInvoices: BillingRecord[];
}

export interface AgedReceivablesSummary {
  items: ClientAgingBucket[];
  totalOutstanding: number;
  totalCurrent0to30: number;
  totalCurrent: number; // alias
  totalOverdue31to60: number;
  total31to60: number; // alias
  totalOverdue61to90: number;
  total61to90: number; // alias
  totalOverdue90Plus: number;
  total90Plus: number; // alias
  highRiskCount: number;
}

export function calculateAgedReceivables(
  clients: Client[],
  billingRecords: BillingRecord[],
  asOfDate: Date = new Date()
): AgedReceivablesSummary {
  const todayTime = asOfDate.getTime();
  const todayIso = asOfDate.toISOString().split('T')[0];

  let totalOutstanding = 0;
  let totalCurrent0to30 = 0;
  let totalOverdue31to60 = 0;
  let totalOverdue61to90 = 0;
  let totalOverdue90Plus = 0;
  let highRiskCount = 0;

  const items: ClientAgingBucket[] = [];

  clients.forEach((client) => {
    // Find matching unpaid or partially paid billing records
    const clientUnpaid = billingRecords.filter((b) => {
      if (!isRecordForClient(b.clientId, b.clientName, client)) return false;
      const status = (b.status || '').toLowerCase();
      if (status === 'paid') return false;
      const due = Number(b.amountDue) || 0;
      const paid = Number(b.amountPaid) || 0;
      return due - paid > 0.01;
    });

    if (clientUnpaid.length === 0) return;

    let clientTotal = 0;
    let b0to30 = 0;
    let b31to60 = 0;
    let b61to90 = 0;
    let b90Plus = 0;
    let maxDays = 0;
    let oldestDate = '';
    const refs: string[] = [];

    clientUnpaid.forEach((inv) => {
      const netDue = (Number(inv.amountDue) || 0) - (Number(inv.amountPaid) || 0);
      clientTotal += netDue;
      const invDueDate = inv.dueDate || inv.createdAt?.split('T')[0] || todayIso;

      if (!oldestDate || invDueDate < oldestDate) {
        oldestDate = invDueDate;
      }

      const invTime = new Date(invDueDate).getTime();
      const diffMs = todayTime - invTime;
      const daysOverdue = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
      if (daysOverdue > maxDays) maxDays = daysOverdue;

      if (daysOverdue <= 30) {
        b0to30 += netDue;
      } else if (daysOverdue <= 60) {
        b31to60 += netDue;
      } else if (daysOverdue <= 90) {
        b61to90 += netDue;
      } else {
        b90Plus += netDue;
      }

      const refLabel = inv.billingPeriod ? `Inv: ${inv.billingPeriod}` : `Invoice #${inv.id?.slice(-4) || 'Due'}`;
      refs.push(refLabel);
    });

    clientTotal = Math.round(clientTotal * 100) / 100;
    b0to30 = Math.round(b0to30 * 100) / 100;
    b31to60 = Math.round(b31to60 * 100) / 100;
    b61to90 = Math.round(b61to90 * 100) / 100;
    b90Plus = Math.round(b90Plus * 100) / 100;

    let riskTier: 'current' | '31-60' | '61-90' | '90+' = 'current';
    if (b90Plus > 0) riskTier = '90+';
    else if (b61to90 > 0) riskTier = '61-90';
    else if (b31to60 > 0) riskTier = '31-60';

    if (riskTier === '90+' || riskTier === '61-90') {
      highRiskCount++;
    }

    totalOutstanding += clientTotal;
    totalCurrent0to30 += b0to30;
    totalOverdue31to60 += b31to60;
    totalOverdue61to90 += b61to90;
    totalOverdue90Plus += b90Plus;

    items.push({
      client,
      totalBalanceDue: clientTotal,
      totalOutstanding: clientTotal,
      unpaidInvoicesCount: clientUnpaid.length,
      current0to30: b0to30,
      current: b0to30,
      overdue31to60: b31to60,
      days31to60: b31to60,
      overdue61to90: b61to90,
      days61to90: b61to90,
      overdue90Plus: b90Plus,
      days90Plus: b90Plus,
      oldestDueDate: oldestDate,
      maxDaysOverdue: maxDays,
      riskTier,
      unpaidInvoiceRefs: refs,
      unpaidInvoices: clientUnpaid
    });
  });

  // Sort by highest overdue amount descending
  items.sort((a, b) => b.totalBalanceDue - a.totalBalanceDue);

  return {
    items,
    totalOutstanding: Math.round(totalOutstanding * 100) / 100,
    totalCurrent0to30: Math.round(totalCurrent0to30 * 100) / 100,
    totalCurrent: Math.round(totalCurrent0to30 * 100) / 100,
    totalOverdue31to60: Math.round(totalOverdue31to60 * 100) / 100,
    total31to60: Math.round(totalOverdue31to60 * 100) / 100,
    totalOverdue61to90: Math.round(totalOverdue61to90 * 100) / 100,
    total61to90: Math.round(totalOverdue61to90 * 100) / 100,
    totalOverdue90Plus: Math.round(totalOverdue90Plus * 100) / 100,
    total90Plus: Math.round(totalOverdue90Plus * 100) / 100,
    highRiskCount
  };
}

/**
 * Generates an official, polite UAE WhatsApp debt collection demand letter
 */
export function generateWhatsAppDebtDemandNotice(
  item: ClientAgingBucket,
  lang: 'ar' | 'en' | 'both' = 'both'
): string {
  const c = item.client;
  const clientName = (lang === 'ar' && c.nameAr) ? c.nameAr : c.name;
  const invList = item.unpaidInvoiceRefs.slice(0, 5).join(', ');
  const moreText = item.unpaidInvoiceRefs.length > 5 ? ` (+${item.unpaidInvoiceRefs.length - 5} more)` : '';
  const phone = (c.phone || '').replace(/[^0-9]/g, '');

  let text = '';
  if (lang === 'ar') {
    text = `تحية طيبة إدارة *${clientName}* المحترمين،\nمن: *شركة وينجي لتنظيف مصائد الدهون ومخلفات الصرف الصحي ذ.م.م - ش.ش.و*\nالرقم الضريبي TRN: \`104505164800003\`\n\nنود تذكيركم بوجود مستحقات مالية متأخرة على خدمات تفريغ وتنظيف مصيدة الشحوم المعتمدة:\n💰 *إجمالي الرصيد المستحق:* ${item.totalBalanceDue.toLocaleString()} د.إ\n⏳ *فترة التأخير:* ${item.maxDaysOverdue} يوم\n📄 *الفواتير المعلقة:* ${invList}${moreText}\n🏢 *نافذة السداد المتفق عليها:* ${c.paymentDuePeriod || '1-5 من الشهر'}\n\nنرجو التكرم بتحويل المبلغ المستحق أو تسليم شيك السداد لضمان استمرار جدول الزيارات الدورية وشهادات الامتثال البلدية.\nشاكرين ومقدرين حسن تعاونكم الدائم.\n_قسم المحاسبة والتحصيل - وينجي_`;
  } else if (lang === 'en') {
    text = `Dear Management of *${clientName}*,\nFrom: *WINGI FOR GREASE TRAPS CLEANING & WATES REMOVAL L.L.C - S.P.C*\nTRN: \`104505164800003\`\n\nThis is an official courtesy reminder regarding your overdue payment balance for certified grease trap maintenance & suction services:\n💰 *Total Outstanding Balance:* ${item.totalBalanceDue.toLocaleString()} AED\n⏳ *Days Past Due:* ${item.maxDaysOverdue} Days\n📄 *Pending Invoices:* ${invList}${moreText}\n🏢 *Agreed Payment Window:* ${c.paymentDuePeriod || '1-5 of month'}\n\nPlease arrange settlement via bank transfer or cheque deposit to maintain uninterrupted scheduled services and municipal compliance certification.\nThank you for your valued partnership.\n_Accounts & Billing Department - Wingi Connect_`;
  } else {
    text = `*إشعار مطالبة مالية رسمي / OFFICIAL PAYMENT DEMAND NOTICE*\nمن / From: *WINGI FOR GREASE TRAPS CLEANING & WATES REMOVAL L.L.C - S.P.C*\nشركة وينجي لتنظيف مصائد الدهون ومخلفات الصرف الصحي ذ.م.م - ش.ش.و\nالرقم الضريبي / Tax Registration No (TRN): \`104505164800003\`\n\nإلى / To: *${clientName}*\n💰 الرصيد المستحق / Total Due: *${item.totalBalanceDue.toLocaleString()} AED*\n⏳ أيام التأخير / Days Overdue: *${item.maxDaysOverdue} Days*\n📄 الفواتير / Pending Bills: ${invList}${moreText}\n\nيرجى تحويل الدفعة أو تسليم الشيك المعتمد لضمان استمرار جدول الصيانة المعتمد لبلدية العين.\nPlease arrange settlement to maintain uninterrupted municipality certified maintenance.\n_إدارة الشؤون المالية والتحصيل - شركة وينجي_`;
  }

  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}
