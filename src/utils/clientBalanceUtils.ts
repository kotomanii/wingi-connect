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
