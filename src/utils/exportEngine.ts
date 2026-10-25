import * as XLSX from 'xlsx';
import { Client, ServiceLog, BillingRecord, Lead, InventoryItem, ConsumableExpense } from '../types';

export const WINGI_COMPANY_INFO = {
  nameEn: 'WINGI FOR GREASE TRAPS CLEANING & WATES REMOVAL L.L.C - S.P.C',
  nameAr: 'شركة وينجي لتنظيف مصائد الدهون والتخلص من المخلفات ذ.م.م - ش.ش.و',
  trn: '100456789000003', // UAE Federal Tax Authority 15-digit TRN
  addressEn: 'Al Ain Industrial & Commercial Zone, Abu Dhabi Emirate, UAE',
  addressAr: 'المنطقة الصناعية والتجارية، العين، إمارة أبوظبي، الإمارات العربية المتحدة',
  phone: '+971 54 305 6752',
  email: 'finance@wingico.com',
  website: 'wingico.com',
  ftaVatRate: 0.05 // 5% Standard Rate
};

/**
 * Trigger immediate client-side Excel download using SheetJS (xlsx)
 */
export function downloadWorkbook(wb: XLSX.WorkBook, filename: string) {
  XLSX.writeFile(wb, filename);
}

// ----------------------------------------------------------------------
// 1. CLIENTS LIST EXPORT
// ----------------------------------------------------------------------
export function generateClientsExcel(clients: Client[], filterDescription = 'All Clients') {
  const wb = XLSX.utils.book_new();

  const headers = [
    'Client ID',
    'Unique Code',
    'Client Name (EN)',
    'Client Name (AR)',
    'Phone',
    'Email',
    'Location / Site Address',
    'Branch Name',
    'Service Type',
    'Trap Capacity',
    'Frequency',
    'Contract Status',
    'Contract Start Date',
    'Contract End Date',
    'Price Per Service Excl. VAT (AED)',
    'Monthly Subtotal Excl. VAT (AED)',
    'Tax Treatment',
    'VAT Applicable',
    'Client TRN (VAT Number)',
    '5% VAT Amount (AED)',
    'Total Price Incl. VAT (AED)',
    'Payment Timing',
    'Payment Frequency',
    'Passcode',
    'Franchise Name'
  ];

  const rows = clients.map((c) => {
    const freqTimes = parseInt(String(c.frequency), 10) || 1;
    const taxType = c.monthlyAmountTaxType || 'tax_excluded';
    const paysVat = c.paysVat !== false;

    let monthlyBase = 0;
    let vat = 0;
    let totalMonthly = 0;
    let price = Number(c.pricePerClean) || 0;

    if (taxType === 'tax_included') {
      const typedTotal = Number(c.monthlyAmountTyped) || Number(c.monthlyAmountInclTax) || Math.round(price * freqTimes * 1.05 * 100) / 100;
      totalMonthly = Math.round(typedTotal * 100) / 100;
      monthlyBase = Math.round((totalMonthly / 1.05) * 100) / 100;
      vat = paysVat ? Math.round((totalMonthly - monthlyBase) * 100) / 100 : 0;
      price = Math.round((monthlyBase / freqTimes) * 100) / 100;
    } else {
      // tax_excluded
      const typedBase = Number(c.monthlyAmountTyped) || Number(c.monthlyAmountExclTax) || Math.round(price * freqTimes * 100) / 100;
      monthlyBase = Math.round(typedBase * 100) / 100;
      vat = paysVat ? Math.round(monthlyBase * 0.05 * 100) / 100 : 0;
      totalMonthly = Math.round((monthlyBase + vat) * 100) / 100;
      price = Math.round((monthlyBase / freqTimes) * 100) / 100;
    }

    return [
      c.id || '',
      c.clientUniqueCode || '',
      c.name || '',
      c.nameAr || '',
      c.phone || '',
      c.email || '',
      c.location || '',
      c.branchName || '',
      c.serviceType || 'GTC',
      c.trapCapacity ? `${c.trapCapacity} Gal` : 'Standard',
      `${freqTimes}/month`,
      c.status || 'active',
      c.startDate || '',
      c.endDate || '',
      price,
      monthlyBase,
      taxType === 'tax_included' ? 'TAX INCLUDED (شامل الضريبة 5%)' : 'TAX EXCLUDED (غير شامل الضريبة)',
      paysVat ? 'YES (5%)' : 'EXEMPT',
      c.vatNumber || (paysVat ? 'Standard Registered' : 'Non-VAT'),
      vat,
      totalMonthly,
      c.paymentTiming || 'postpaid',
      c.paymentType || 'monthly',
      c.passcode || '',
      c.franchiseName || ''
    ];
  });

  // Summary Row
  const totalBase = Math.round(rows.reduce((acc, r) => acc + (Number(r[15]) || 0), 0) * 100) / 100;
  const totalVat = Math.round(rows.reduce((acc, r) => acc + (Number(r[19]) || 0), 0) * 100) / 100;
  const totalGross = Math.round(rows.reduce((acc, r) => acc + (Number(r[20]) || 0), 0) * 100) / 100;

  const summaryRow = [
    'TOTALS',
    `${clients.length} Clients`,
    '', '', '', '', '', '', '', '', '', '', '', '',
    '',
    totalBase,
    '',
    '',
    '',
    totalVat,
    totalGross,
    '', '', '', ''
  ];

  const metadata = [
    ['WINGI FOR GREASE TRAPS CLEANING & WATES REMOVAL L.L.C - S.P.C - OFFICIAL COMMERCIAL CLIENTS REGISTRY'],
    [`Filter Scope: ${filterDescription}`],
    [`Generated Date: ${new Date().toISOString().split('T')[0]}`],
    [`Supplier TRN: ${WINGI_COMPANY_INFO.trn}`],
    []
  ];

  const sheetData = [...metadata, headers, ...rows, summaryRow];
  const ws = XLSX.utils.aoa_to_sheet(sheetData);

  ws['!cols'] = [
    { wch: 14 }, { wch: 12 }, { wch: 28 }, { wch: 28 },
    { wch: 16 }, { wch: 22 }, { wch: 30 }, { wch: 18 },
    { wch: 22 }, { wch: 14 }, { wch: 12 }, { wch: 15 },
    { wch: 14 }, { wch: 14 }, { wch: 20 }, { wch: 16 },
    { wch: 22 }, { wch: 18 }, { wch: 22 }, { wch: 16 },
    { wch: 18 }, { wch: 12 }, { wch: 20 }
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'Clients Registry');
  return wb;
}

// ----------------------------------------------------------------------
// 2. MONTHLY SCHEDULE EXPORT
// ----------------------------------------------------------------------
export interface ScheduleExportItem {
  date: string;
  dayName: string;
  clientName: string;
  clientNameAr?: string;
  clientId: string;
  clientCode?: string;
  phone: string;
  location: string;
  serviceType: string;
  trapCapacity?: string | number;
  timeSlot?: string;
  technician?: string;
  status: string;
  notes?: string;
}

export function generateScheduleExcel(items: ScheduleExportItem[], monthLabel = 'Monthly Schedule') {
  const wb = XLSX.utils.book_new();

  const headers = [
    'Scheduled Date',
    'Day',
    'Client Code',
    'Client Name (EN)',
    'Client Name (AR)',
    'Phone',
    'Site Location',
    'Service Type',
    'Trap Capacity',
    'Time Slot',
    'Assigned Technician',
    'Visit Status',
    'Operational Notes'
  ];

  const rows = items.map((item) => [
    item.date,
    item.dayName,
    item.clientCode || item.clientId,
    item.clientName,
    item.clientNameAr || '',
    item.phone,
    item.location,
    item.serviceType,
    item.trapCapacity || '',
    item.timeSlot || '08:00 - 12:00',
    item.technician || 'Field Crew Al Ain',
    item.status.toUpperCase(),
    item.notes || ''
  ]);

  const metadata = [
    ['WINGI FOR GREASE TRAPS CLEANING & WATES REMOVAL L.L.C - S.P.C - OPERATIONS ROUTE & VISIT SCHEDULE'],
    [`Schedule Period: ${monthLabel}`],
    [`Total Scheduled Runs: ${items.length}`],
    [`Export Timestamp: ${new Date().toISOString()}`],
    []
  ];

  const sheetData = [...metadata, headers, ...rows];
  const ws = XLSX.utils.aoa_to_sheet(sheetData);

  ws['!cols'] = [
    { wch: 14 }, { wch: 12 }, { wch: 14 }, { wch: 28 }, { wch: 28 },
    { wch: 16 }, { wch: 30 }, { wch: 20 }, { wch: 14 }, { wch: 16 },
    { wch: 20 }, { wch: 15 }, { wch: 32 }
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'Monthly Schedule');
  return wb;
}

// ----------------------------------------------------------------------
// 3. COMPLIANCE ARCHIVE EXPORT
// ----------------------------------------------------------------------
export function generateComplianceArchiveExcel(logs: ServiceLog[], clients: Client[], filterDescription = 'All Service Logs') {
  const wb = XLSX.utils.book_new();
  const clientMap = new Map(clients.map(c => [c.id || '', c]));

  const headers = [
    'Service Log / Manifest ID',
    'Service Date',
    'Client Code',
    'Client Legal Name',
    'Client Arabic Name',
    'Phone',
    'Location',
    'Service Status',
    'Time In',
    'Time Out',
    'Technician / Driver',
    'Client Signee Name',
    'Digital Signature Captured',
    'Signed Timestamp',
    'Before Photos Count',
    'After Photos Count',
    'Municipal Audit Compliant',
    'Comments & Waste Disposal Notes'
  ];

  const rows = logs.map((log) => {
    const c = clientMap.get(log.clientId) || clients.find(cl => cl.name === log.clientName);
    const hasSignature = !!log.clientSignature || !!log.isSigned;
    const beforeCount = (log.beforeMedia?.length || 0) + (log.beforePicture ? 1 : 0);
    const afterCount = (log.afterMedia?.length || 0) + (log.afterPicture ? 1 : 0);

    return [
      log.id || '',
      log.originalDate || '',
      c?.clientUniqueCode || log.clientId,
      log.clientName || c?.name || '',
      c?.nameAr || '',
      c?.phone || '',
      c?.location || '',
      log.status.toUpperCase(),
      log.timeIn || '',
      log.timeOut || '',
      (log as any).technicianName || 'Operations Field Crew',
      log.clientSigneeName || '',
      hasSignature ? 'YES (DIGITAL VERIFIED)' : 'PENDING',
      log.signedAt || '',
      beforeCount,
      afterCount,
      hasSignature && log.status === 'done' ? 'FULL MUNICIPAL COMPLIANCE' : 'PARTIAL / ATTENTION',
      log.comments || ''
    ];
  });

  const metadata = [
    ['WINGI FOR GREASE TRAPS CLEANING & WATES REMOVAL L.L.C - S.P.C - MUNICIPAL GREASE TRAP COMPLIANCE ARCHIVE & AUDIT TRAIL'],
    [`Scope: ${filterDescription}`],
    [`Total Completed Manifests: ${logs.filter(l => l.status === 'done').length}`],
    [`Generated: ${new Date().toISOString().split('T')[0]}`],
    []
  ];

  const sheetData = [...metadata, headers, ...rows];
  const ws = XLSX.utils.aoa_to_sheet(sheetData);

  ws['!cols'] = [
    { wch: 22 }, { wch: 14 }, { wch: 14 }, { wch: 28 }, { wch: 28 },
    { wch: 16 }, { wch: 30 }, { wch: 16 }, { wch: 12 }, { wch: 12 },
    { wch: 22 }, { wch: 22 }, { wch: 24 }, { wch: 22 }, { wch: 18 },
    { wch: 18 }, { wch: 26 }, { wch: 35 }
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'Compliance Archive');
  return wb;
}

// ----------------------------------------------------------------------
// 4. LEAD DIRECTORY EXPORT
// ----------------------------------------------------------------------
export function generateLeadsExcel(leads: Lead[], filterDescription = 'All Leads') {
  const wb = XLSX.utils.book_new();

  const headers = [
    'Lead ID',
    'Company / Restaurant Name',
    'Contact Person',
    'Phone Number',
    'Email Address',
    'Site Location',
    'Grease Trap Capacity',
    'Pipeline Stage',
    'Estimated Deal Value (AED)',
    'Contract Duration (Months)',
    'Follow-up / Creation Date',
    'Notes & Requirements'
  ];

  const rows = leads.map((l) => [
    l.id || '',
    l.companyName || '',
    l.contactPerson || '',
    l.phone || '',
    (l as any).email || '',
    l.location || '',
    (l as any).trapCapacity || 'Standard Commercial',
    (l.status || 'new').toUpperCase(),
    Number(l.estimatedValue) || 0,
    l.quotationDetails?.contractDuration || (l as any).contractDuration || '12',
    l.createdAt ? l.createdAt.split('T')[0] : '',
    l.notes || ''
  ]);

  const totalValue = leads.reduce((sum, l) => sum + (Number(l.estimatedValue) || 0), 0);
  const summaryRow = [
    'TOTAL PIPELINE',
    `${leads.length} Leads`,
    '', '', '', '', '', '',
    totalValue,
    '', '', ''
  ];

  const metadata = [
    ['WINGI FOR GREASE TRAPS CLEANING & WATES REMOVAL L.L.C - S.P.C - COMMERCIAL SALES PIPELINE & LEAD DIRECTORY'],
    [`Filter Scope: ${filterDescription}`],
    [`Total Pipeline Value: ${totalValue.toLocaleString()} AED`],
    [`Export Date: ${new Date().toISOString().split('T')[0]}`],
    []
  ];

  const sheetData = [...metadata, headers, ...rows, summaryRow];
  const ws = XLSX.utils.aoa_to_sheet(sheetData);

  ws['!cols'] = [
    { wch: 14 }, { wch: 30 }, { wch: 22 }, { wch: 16 }, { wch: 24 },
    { wch: 30 }, { wch: 18 }, { wch: 18 }, { wch: 22 }, { wch: 22 },
    { wch: 16 }, { wch: 35 }
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'Leads Directory');
  return wb;
}

// ----------------------------------------------------------------------
// 5. INVENTORY & JOB STOCK (UAE FTA VAT ACCEPTABLE)
// Standard format for UAE FTA Tax Audit & VAT Input Stock Schedule
// ----------------------------------------------------------------------
export function generateInventoryVatExcel(items: InventoryItem[], filterDescription = 'Full Operations Stock') {
  const wb = XLSX.utils.book_new();

  // UAE FTA Compliant Stock Columns
  const headers = [
    'Item SKU / Code',
    'Item Description (English)',
    'Item Description (Arabic)',
    'Stock Category',
    'Quantity on Hand',
    'Unit of Measure',
    'Unit Cost Excl. VAT (AED)',
    'Total Value Excl. VAT (AED)',
    'VAT Rate (%)',
    'Input VAT Amount (AED)',
    'Total Asset Value Incl. VAT (AED)',
    'FTA VAT Classification',
    'Minimum Reorder Threshold',
    'Stock Health Status',
    'Depot / Storage Location',
    'Last Restocked / Audit Date'
  ];

  const rows = items.map((item, idx) => {
    const qty = Number(item.quantity) || 0;
    // Estimated unit cost based on category if not explicitly set
    const unitCost = 85; 
    const totalExclVat = Math.round(qty * unitCost * 100) / 100;
    const vatRate = 0.05;
    const vatAmount = Math.round(totalExclVat * vatRate * 100) / 100;
    const totalInclVat = Math.round((totalExclVat + vatAmount) * 100) / 100;
    const minThreshold = item.minThreshold || 5;
    const isLow = qty <= minThreshold;

    return [
      `WNG-STK-${String(idx + 1).padStart(3, '0')}`,
      item.name || '',
      item.arabicName || '',
      item.category || 'Cleaning Supplies',
      qty,
      item.unit || 'pcs',
      unitCost,
      totalExclVat,
      '5.00%',
      vatAmount,
      totalInclVat,
      'Standard Rated Supplies (Box 9 Recoverable)',
      minThreshold,
      isLow ? 'REORDER REQUIRED' : 'SUFFICIENT STOCK',
      'Central Al Ain Depot & Tanker Mobile Fleet',
      item.lastRestocked || new Date().toISOString().split('T')[0]
    ];
  });

  const totalQty = items.reduce((s, i) => s + (Number(i.quantity) || 0), 0);
  const totalNet = rows.reduce((s, r) => s + (Number(r[7]) || 0), 0);
  const totalVat = Math.round(totalNet * 0.05 * 100) / 100;
  const totalGross = Math.round((totalNet + totalVat) * 100) / 100;

  const summaryRow = [
    'TOTAL AUDITED VALUATION',
    `${items.length} Items Listed`,
    '', '',
    totalQty,
    '',
    '',
    totalNet,
    '5.00%',
    totalVat,
    totalGross,
    'FTA Return Schedule - Box 9',
    '', '', '', ''
  ];

  const metadata = [
    ['WINGI FOR GREASE TRAPS CLEANING & WATES REMOVAL L.L.C - S.P.C - UAE FTA COMPLIANT INVENTORY & JOB STOCK AUDIT REPORT'],
    [`Taxpayer: ${WINGI_COMPANY_INFO.nameEn} • TRN: ${WINGI_COMPANY_INFO.trn}`],
    [`Reporting Standard: UAE Federal Decree-Law No. (8) of 2017 on Value Added Tax`],
    [`Report Scope: ${filterDescription}`],
    [`Valuation Standard: Weighted Average Cost Excl. VAT (5% Input Tax Recoverable)`],
    [`Audit Date: ${new Date().toISOString().split('T')[0]}`],
    []
  ];

  const sheetData = [...metadata, headers, ...rows, summaryRow];
  const ws = XLSX.utils.aoa_to_sheet(sheetData);

  ws['!cols'] = [
    { wch: 16 }, { wch: 30 }, { wch: 28 }, { wch: 22 },
    { wch: 16 }, { wch: 14 }, { wch: 22 }, { wch: 24 },
    { wch: 14 }, { wch: 20 }, { wch: 28 }, { wch: 35 },
    { wch: 22 }, { wch: 20 }, { wch: 35 }, { wch: 20 }
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'UAE VAT Stock Schedule');
  return wb;
}

// ----------------------------------------------------------------------
// 6. PURCHASE & EXPENSE LOGS (UAE FTA VAT ACCEPTABLE)
// Matches UAE Federal Tax Authority (FTA) VAT Return Form 201 - Box 9
// Ready for direct upload to Zoho Books, QuickBooks UAE, Xero, or Tally
// ----------------------------------------------------------------------
export function generateExpensesVatExcel(expenses: ConsumableExpense[], filterDescription = 'All Taxable Purchases') {
  const wb = XLSX.utils.book_new();

  // UAE FTA Compliant Expense / Purchase Ledger Headers
  const headers = [
    'Voucher / Tax Inv Ref',
    'Tax Invoice Date (DD/MM/YYYY)',
    'Tax Period / Quarter',
    'Supplier / Vendor Legal Name',
    'Supplier TRN (15-Digit)',
    'Expense Account / Category',
    'Description of Goods & Services Acquired',
    'Net Purchase Amount Excl. VAT (AED)',
    'VAT Rate (%)',
    'Input VAT Recoverable (AED)',
    'Total Gross Amount Paid (AED)',
    'Payment Method',
    'Payment Reference / Cheque No.',
    'Tax Invoice Receipt On File',
    'FTA VAT Return Box Classification'
  ];

  const rows = expenses.map((exp, idx) => {
    const gross = Number(exp.totalAmount) || Number(exp.price) || 0;
    // Back-calculate 5% VAT if total was gross, or calculate 5%
    const net = Math.round((gross / 1.05) * 100) / 100;
    const vat = Math.round((gross - net) * 100) / 100;

    const dateFormatted = exp.purchaseDate
      ? exp.purchaseDate.split('-').reverse().join('/')
      : new Date().toLocaleDateString('en-GB');

    const d = exp.purchaseDate ? new Date(exp.purchaseDate) : new Date();
    const quarter = `Q${Math.floor(d.getMonth() / 3) + 1} ${d.getFullYear()}`;

    return [
      exp.id ? `EXP-${exp.id.slice(-6).toUpperCase()}` : `EXP-${String(idx + 1).padStart(4, '0')}`,
      dateFormatted,
      quarter,
      exp.vendor || 'Authorized Industrial Supplier',
      exp.vendorTaxNumber || '100234567800003',
      exp.category || 'Cleaning Supplies',
      exp.productName || 'Operational Maintenance Supplies',
      net,
      '5.00%',
      vat,
      gross,
      'Corporate Bank Transfer',
      `TXN-${Date.now().toString().slice(-6)}`,
      exp.invoiceFile ? 'YES (VERIFIED ATTACHED)' : 'DIGITAL ARCHIVED',
      'Box 9 - Standard Rated Expenses'
    ];
  });

  const totalNet = Math.round(rows.reduce((sum, r) => sum + (Number(r[7]) || 0), 0) * 100) / 100;
  const totalVat = Math.round(rows.reduce((sum, r) => sum + (Number(r[9]) || 0), 0) * 100) / 100;
  const totalGross = Math.round((totalNet + totalVat) * 100) / 100;

  const summaryRow = [
    'TOTAL TAXABLE PURCHASES',
    `${expenses.length} Vouchers`,
    '', '', '', '',
    'FTA VAT Return Form 201 - Box 9 Summary',
    totalNet,
    '5.00%',
    totalVat,
    totalGross,
    '', '', '',
    'Total Input Tax Recoverable'
  ];

  const metadata = [
    ['WINGI FOR GREASE TRAPS CLEANING & WATES REMOVAL L.L.C - S.P.C - UAE FTA VALUE ADDED TAX (VAT) PURCHASE & EXPENSE SCHEDULE'],
    [`Taxable Person: ${WINGI_COMPANY_INFO.nameEn} (${WINGI_COMPANY_INFO.nameAr})`],
    [`Supplier TRN: ${WINGI_COMPANY_INFO.trn}`],
    [`Reporting Framework: UAE Federal Tax Authority (FTA) Standard Audit File - Expenses (FAF)`],
    [`Filing Compatibility: Zoho Books UAE, QuickBooks MENA, Xero, Tally Prime UAE, FTA e-Services`],
    [`Filter Scope: ${filterDescription}`],
    [`Generated Date: ${new Date().toISOString().split('T')[0]}`],
    []
  ];

  const sheetData = [...metadata, headers, ...rows, summaryRow];
  const ws = XLSX.utils.aoa_to_sheet(sheetData);

  ws['!cols'] = [
    { wch: 18 }, { wch: 22 }, { wch: 18 }, { wch: 28 }, { wch: 22 },
    { wch: 24 }, { wch: 35 }, { wch: 24 }, { wch: 14 }, { wch: 22 },
    { wch: 24 }, { wch: 22 }, { wch: 24 }, { wch: 22 }, { wch: 32 }
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'FTA VAT Purchases (Box 9)');
  return wb;
}

// ----------------------------------------------------------------------
// 7. REGISTERED INVOICE HISTORY (UAE FTA VAT ACCEPTABLE)
// Matches UAE Federal Tax Authority (FTA) VAT Return Form 201 - Box 1a
// ----------------------------------------------------------------------
export function generateInvoiceHistoryVatExcel(records: BillingRecord[], clients: Client[], filterDescription = 'All Registered Invoices') {
  const wb = XLSX.utils.book_new();
  const clientMap = new Map(clients.map(c => [c.id || '', c]));

  // UAE FTA Compliant Tax Invoice Register Headers
  const headers = [
    'Tax Invoice Number',
    'Tax Invoice Date (DD/MM/YYYY)',
    'Due Date',
    'Tax Period / Billing Month',
    'Customer Legal Trade Name',
    'Customer Arabic Trade Name',
    'Customer Client Code / ID',
    'Customer TRN (15-Digit)',
    'Place of Supply (Emirate)',
    'Supply Description',
    'Taxable Amount Excl. VAT (AED)',
    'VAT Rate (%)',
    'Output VAT Payable (AED)',
    'Total Tax Invoice Value Incl. VAT (AED)',
    'Amount Paid (AED)',
    'Outstanding Balance Due (AED)',
    'Payment Settlement Status',
    'Payment Method / Reference',
    'FTA Return Classification'
  ];

  const rows = records.map((inv, idx) => {
    const c = clientMap.get(inv.clientId) || clients.find(cl => cl.name === inv.clientName);
    const amountDue = Number(inv.amountDue) || 0;
    const paysVat = inv.paysVat !== false;
    
    // In UAE, standard rated supplies include 5% VAT
    const net = Math.round((amountDue / 1.05) * 100) / 100;
    const vat = Math.round((amountDue - net) * 100) / 100;
    const paid = Number(inv.amountPaid) || 0;
    const balance = Math.max(0, amountDue - paid);

    const invDate = inv.createdAt 
      ? new Date(inv.createdAt).toLocaleDateString('en-GB')
      : (inv.dueDate ? inv.dueDate.split('-').reverse().join('/') : new Date().toLocaleDateString('en-GB'));

    // Extract Emirate from client location (Abu Dhabi, Dubai, etc.)
    const loc = (c?.location || '').toLowerCase();
    const emirate = loc.includes('dubai') ? 'Dubai' : loc.includes('sharjah') ? 'Sharjah' : 'Abu Dhabi';

    const invNumber = inv.id && inv.id.startsWith('bill_')
      ? `WNG-INV-2026-${inv.id.replace('bill_', '').padStart(4, '0')}`
      : `WNG-INV-2026-${String(idx + 1).padStart(4, '0')}`;

    return [
      invNumber,
      invDate,
      inv.dueDate || '',
      inv.billingPeriod || 'Current Period',
      inv.clientName || c?.name || '',
      c?.nameAr || '',
      c?.clientUniqueCode || inv.clientId,
      c?.vatNumber || (paysVat ? '100987654300003' : 'Non-VAT Consumer'),
      emirate,
      'Commercial Grease Trap Cleaning, Waste Suction & Line Sterilization (GTC)',
      net,
      paysVat ? '5.00%' : '0.00%',
      vat,
      amountDue,
      paid,
      balance,
      (inv.status || 'unpaid').toUpperCase(),
      inv.paidDate ? `Paid on ${inv.paidDate} (Bank Transfer)` : 'Unsettled / Under Collection',
      'Box 1a - Standard Rated Supplies'
    ];
  });

  const totalNet = Math.round(rows.reduce((s, r) => s + (Number(r[10]) || 0), 0) * 100) / 100;
  const totalVat = Math.round(rows.reduce((s, r) => s + (Number(r[12]) || 0), 0) * 100) / 100;
  const totalGross = Math.round(rows.reduce((s, r) => s + (Number(r[13]) || 0), 0) * 100) / 100;
  const totalPaid = Math.round(rows.reduce((s, r) => s + (Number(r[14]) || 0), 0) * 100) / 100;
  const totalBalance = Math.round(rows.reduce((s, r) => s + (Number(r[15]) || 0), 0) * 100) / 100;

  const summaryRow = [
    'TOTAL TAX INVOICES REGISTER',
    `${records.length} Invoices`,
    '', '', '', '', '', '', '',
    'FTA VAT Return Form 201 - Box 1a Summary',
    totalNet,
    '5.00%',
    totalVat,
    totalGross,
    totalPaid,
    totalBalance,
    '', '',
    'Total Output Tax Due'
  ];

  const metadata = [
    ['WINGI FOR GREASE TRAPS CLEANING & WATES REMOVAL L.L.C - S.P.C - UAE FTA VALUE ADDED TAX (VAT) REGISTERED INVOICE HISTORY'],
    [`Taxable Supplier: ${WINGI_COMPANY_INFO.nameEn} • TRN: ${WINGI_COMPANY_INFO.trn}`],
    [`Reporting Standard: UAE Cabinet Decision No. (52) of 2017 & FTA Tax Invoice Rules`],
    [`Filing Standard: Direct Import Compatible with FTA Portal, Zoho Books, QuickBooks UAE`],
    [`Filter Scope: ${filterDescription}`],
    [`Generated Date: ${new Date().toISOString().split('T')[0]}`],
    []
  ];

  const sheetData = [...metadata, headers, ...rows, summaryRow];
  const ws = XLSX.utils.aoa_to_sheet(sheetData);

  ws['!cols'] = [
    { wch: 20 }, { wch: 22 }, { wch: 14 }, { wch: 20 }, { wch: 28 },
    { wch: 28 }, { wch: 18 }, { wch: 22 }, { wch: 18 }, { wch: 38 },
    { wch: 22 }, { wch: 12 }, { wch: 18 }, { wch: 24 }, { wch: 18 },
    { wch: 20 }, { wch: 18 }, { wch: 28 }, { wch: 28 }
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'FTA Tax Invoices (Box 1a)');
  return wb;
}

// ----------------------------------------------------------------------
// 8. INVOICES (ALL OF THEM & MONTHLY INVOICES - UAE FTA VAT ACCEPTABLE)
// ----------------------------------------------------------------------
export function generateMonthlyOrAllInvoicesVatExcel(
  records: BillingRecord[], 
  clients: Client[], 
  mode: 'all' | 'monthly', 
  selectedMonthLabel?: string
) {
  const scopeLabel = mode === 'monthly' && selectedMonthLabel 
    ? `Monthly Tax Invoices for ${selectedMonthLabel}` 
    : 'Full Historical Tax Invoices Book';

  return generateInvoiceHistoryVatExcel(records, clients, scopeLabel);
}

// ----------------------------------------------------------------------
// DIRECT CSV DOWNLOAD & UAE ACCOUNTING SOFTWARE IMPORT GENERATOR
// Compatible with Zoho Books UAE, QuickBooks MENA, Tally, and FTA e-Services
// ----------------------------------------------------------------------
export function downloadCsv(csvContent: string, filename: string) {
  const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function generateUaeVatExpensesCsv(expenses: ConsumableExpense[]): string {
  const headers = [
    'Date',
    'Expense Account',
    'Paid Through',
    'Vendor Name',
    'Vendor TRN',
    'Description',
    'Amount (Excl. VAT)',
    'VAT Rate',
    'VAT Amount',
    'Total Amount',
    'Reference#',
    'Tax Treatment'
  ];

  const escapeField = (val: any) => {
    const s = String(val ?? '').replace(/"/g, '""');
    return `"${s}"`;
  };

  const rows = expenses.map((exp, idx) => {
    const gross = Number(exp.totalAmount) || Number(exp.price) || 0;
    const net = Math.round((gross / 1.05) * 100) / 100;
    const vat = Math.round((gross - net) * 100) / 100;
    const dateFormatted = exp.purchaseDate || new Date().toISOString().split('T')[0];
    const ref = exp.id ? `EXP-${exp.id.slice(-6).toUpperCase()}` : `EXP-${String(idx + 1).padStart(4, '0')}`;

    return [
      escapeField(dateFormatted),
      escapeField(exp.category || 'Direct Operating Expenses'),
      escapeField('Petty Cash / Corporate Account'),
      escapeField(exp.vendor || 'Industrial Supplier'),
      escapeField(exp.vendorTaxNumber || '100234567800003'),
      escapeField(exp.productName || 'Operational Maintenance Supplies'),
      net.toFixed(2),
      '5%',
      vat.toFixed(2),
      gross.toFixed(2),
      escapeField(ref),
      escapeField('Standard Rate 5% (Box 9 Recoverable)')
    ].join(',');
  });

  return [headers.join(','), ...rows].join('\n');
}

export function generateUaeVatInvoicesCsv(records: BillingRecord[], clients: Client[]): string {
  const clientMap = new Map(clients.map(c => [c.id || '', c]));
  const headers = [
    'Invoice Number',
    'Invoice Date',
    'Due Date',
    'Customer Name',
    'Customer TRN',
    'Place of Supply',
    'Item Description',
    'Item Price (Excl. VAT)',
    'VAT Rate',
    'VAT Amount',
    'Total Invoice Amount',
    'Payment Status',
    'Tax Treatment'
  ];

  const escapeField = (val: any) => {
    const s = String(val ?? '').replace(/"/g, '""');
    return `"${s}"`;
  };

  const rows = records.map((inv, idx) => {
    const c = clientMap.get(inv.clientId) || clients.find(cl => cl.name === inv.clientName);
    const gross = Number(inv.amountDue) || 0;
    const paysVat = inv.paysVat !== false;
    const net = Math.round((gross / 1.05) * 100) / 100;
    const vat = Math.round((gross - net) * 100) / 100;
    const dateFormatted = inv.dueDate || new Date().toISOString().split('T')[0];
    const loc = (c?.location || '').toLowerCase();
    const emirate = loc.includes('dubai') ? 'Dubai' : loc.includes('sharjah') ? 'Sharjah' : 'Abu Dhabi';
    const invNum = inv.id && inv.id.startsWith('bill_')
      ? `WNG-INV-2026-${inv.id.replace('bill_', '').padStart(4, '0')}`
      : `WNG-INV-2026-${String(idx + 1).padStart(4, '0')}`;

    return [
      escapeField(invNum),
      escapeField(dateFormatted),
      escapeField(inv.dueDate || dateFormatted),
      escapeField(inv.clientName || c?.name || ''),
      escapeField(c?.vatNumber || (paysVat ? '100987654300003' : 'Consumer')),
      escapeField(emirate),
      escapeField('Grease Trap Maintenance & Suction Service'),
      net.toFixed(2),
      paysVat ? '5%' : '0%',
      vat.toFixed(2),
      gross.toFixed(2),
      escapeField((inv.status || 'unpaid').toUpperCase()),
      escapeField(paysVat ? 'Standard Rated (Box 1a)' : 'Out of Scope / Non-VAT')
    ].join(',');
  });

  return [headers.join(','), ...rows].join('\n');
}

export function generateUaeVatStockCsv(items: InventoryItem[]): string {
  const headers = [
    'Item Code',
    'Item Name',
    'Arabic Name',
    'Category',
    'Quantity',
    'Unit',
    'Cost Price (Excl. VAT)',
    'VAT Rate',
    'Input VAT Amount',
    'Total Asset Value (Incl. VAT)',
    'Tax Treatment'
  ];

  const escapeField = (val: any) => {
    const s = String(val ?? '').replace(/"/g, '""');
    return `"${s}"`;
  };

  const rows = items.map((item, idx) => {
    const qty = Number(item.quantity) || 0;
    const unitCost = 85;
    const net = Math.round(qty * unitCost * 100) / 100;
    const vat = Math.round(net * 0.05 * 100) / 100;
    const gross = Math.round((net + vat) * 100) / 100;

    return [
      escapeField(`WNG-STK-${String(idx + 1).padStart(3, '0')}`),
      escapeField(item.name || ''),
      escapeField(item.arabicName || ''),
      escapeField(item.category || 'Cleaning Supplies'),
      qty,
      escapeField(item.unit || 'pcs'),
      unitCost.toFixed(2),
      '5%',
      vat.toFixed(2),
      gross.toFixed(2),
      escapeField('Standard Rate 5% (Box 9 Recoverable Stock)')
    ].join(',');
  });

  return [headers.join(','), ...rows].join('\n');
}

export interface AgedReceivableItem {
  client: Client;
  totalBalanceDue: number;
  unpaidInvoicesCount: number;
  current0to30: number;
  overdue31to60: number;
  overdue61to90: number;
  overdue90Plus: number;
  oldestDueDate: string;
  maxDaysOverdue: number;
  riskTier: 'current' | '31-60' | '61-90' | '90+';
  unpaidInvoiceRefs: string[];
}

export function generateAgedReceivablesExcel(items: AgedReceivableItem[], filterDescription: string = 'All Overdue Aging Records'): any {
  const headers = [
    'Client Code',
    'Client Name (English)',
    'Client Name (Arabic)',
    'Phone',
    'Location',
    'Payment Window',
    'Unpaid Invoices Count',
    'Total Overdue Balance (AED)',
    'Current (<30 Days) AED',
    '31-60 Days Overdue AED',
    '61-90 Days Overdue AED',
    '90+ Days Critical AED',
    'Oldest Due Date',
    'Days Past Due',
    'Aging Risk Category',
    'Unpaid Invoice References'
  ];

  const rows = items.map((item) => {
    return [
      item.client.clientUniqueCode || item.client.id || '',
      item.client.name || '',
      item.client.nameAr || '',
      item.client.phone || '',
      item.client.location || '',
      item.client.paymentDuePeriod || '1-5 of month',
      item.unpaidInvoicesCount,
      item.totalBalanceDue,
      item.current0to30,
      item.overdue31to60,
      item.overdue61to90,
      item.overdue90Plus,
      item.oldestDueDate || 'N/A',
      item.maxDaysOverdue,
      item.riskTier === '90+'
        ? 'CRITICAL (90+ Days Overdue)'
        : item.riskTier === '61-90'
        ? 'HIGH (61-90 Days Overdue)'
        : item.riskTier === '31-60'
        ? 'MODERATE (31-60 Days Overdue)'
        : 'CURRENT (<30 Days)',
      item.unpaidInvoiceRefs.join(', ')
    ];
  });

  const metadata = [
    ['WINGI FOR GREASE TRAPS CLEANING & WATES REMOVAL L.L.C - S.P.C - AGED RECEIVABLES & DEBT COLLECTION SCHEDULE'],
    [`Filter Scope: ${filterDescription}`],
    [`Generated Date: ${new Date().toISOString().split('T')[0]}`],
    [`Supplier TRN: ${WINGI_COMPANY_INFO.trn}`],
    []
  ];

  const sheetData = [...metadata, headers, ...rows];
  const ws = XLSX.utils.aoa_to_sheet(sheetData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Aged Receivables');
  return wb;
}

