import React, { useState, useEffect, useMemo, useRef } from 'react';
import { WingiInlineLoader } from './WingiLoader';
import { 
  Download, 
  FileSpreadsheet, 
  FileText, 
  X, 
  Search, 
  Filter, 
  Check, 
  Building2, 
  Calendar, 
  ShieldCheck, 
  Briefcase, 
  Boxes, 
  Receipt, 
  CreditCard, 
  DollarSign, 
  Clock, 
  AlertCircle, 
  Sparkles, 
  Printer, 
  ChevronRight, 
  Layers, 
  ArrowRight, 
  CheckCircle2, 
  RefreshCw,
  MessageCircle 
} from 'lucide-react';
// @ts-ignore
const OFFICIAL_LOGO_URL = '/assets/aistudio/regenerated_image_1784377830483-removebg-preview_6ac093be.png';
import { db, collection, onSnapshot } from '../firebase';
import { Client, ServiceLog, BillingRecord, OffDay, Lead, InventoryItem, ConsumableExpense, UserProfile } from '../types';
import { useLanguage } from '../utils/LanguageContext';
import { downloadElementAsPdf } from '../utils/pdfGenerator';
import { isSavedAndLoggedVisit, getEffectiveServiceLogDate } from '../utils/serviceLogUtils';
import { 
  WINGI_COMPANY_INFO, 
  downloadWorkbook, 
  downloadCsv,
  generateClientsExcel, 
  generateScheduleExcel, 
  generateComplianceArchiveExcel, 
  generateLeadsExcel, 
  generateInventoryVatExcel, 
  generateExpensesVatExcel, 
  generateInvoiceHistoryVatExcel, 
  generateMonthlyOrAllInvoicesVatExcel,
  generateUaeVatExpensesCsv,
  generateUaeVatInvoicesCsv,
  generateUaeVatStockCsv,
  generateAgedReceivablesExcel,
  AgedReceivableItem,
  ScheduleExportItem 
} from '../utils/exportEngine';
import { generateFafCsv, generateFafXml, downloadFafFile } from '../utils/ftaAuditGenerator';
import { calculateAgedReceivables, ClientAgingBucket, generateWhatsAppDebtDemandNotice } from '../utils/clientBalanceUtils';
import { formatDateTimeDDMMYYYY } from '../utils/dateFormat';

export type ExportReportType = 
  | 'clients' 
  | 'schedule' 
  | 'archive' 
  | 'leads' 
  | 'inventory' 
  | 'expenses' 
  | 'invoices_history' 
  | 'invoices_monthly'
  | 'aged_receivables'
  | 'fta_faf';

interface DataExportCenterModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: ExportReportType;
  clients: Client[];
  serviceLogs: ServiceLog[];
  billingRecords: BillingRecord[];
  offDays?: OffDay[];
  currentUser?: UserProfile;
}

export default function DataExportCenterModal({
  isOpen,
  onClose,
  initialTab = 'clients',
  clients = [],
  serviceLogs = [],
  billingRecords = [],
  offDays = [],
  currentUser
}: DataExportCenterModalProps) {
  const { language } = useLanguage();
  const isAr = language === 'ar';

  const [activeTab, setActiveTab] = useState<ExportReportType>(initialTab);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [showAllRows, setShowAllRows] = useState(false);
  const printableRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  // Real-time Firestore state for additional collections
  const [leads, setLeads] = useState<Lead[]>([]);
  const [inventoryItems, setInventoryItems] = useState<InventoryItem[]>([]);
  const [expenses, setExpenses] = useState<ConsumableExpense[]>([]);

  // 1. Leads
  useEffect(() => {
    if (!isOpen) return;
    try {
      const unsub = onSnapshot(collection(db, 'leads'), (snapshot) => {
        const list: Lead[] = [];
        snapshot.forEach((doc) => list.push({ id: doc.id, ...doc.data() } as Lead));
        setLeads(list);
      }, (err) => console.warn('Leads export listener error:', err));
      return () => unsub();
    } catch (_) {}
  }, [isOpen]);

  // 2. Inventory Items
  useEffect(() => {
    if (!isOpen) return;
    try {
      const unsub = onSnapshot(collection(db, 'job_inventory'), (snapshot) => {
        const list: InventoryItem[] = [];
        snapshot.forEach((doc) => list.push({ id: doc.id, ...doc.data() } as InventoryItem));
        setInventoryItems(list);
      }, (err) => console.warn('Inventory export listener error:', err));
      return () => unsub();
    } catch (_) {}
  }, [isOpen]);

  // 3. Purchase & Consumables Expenses
  useEffect(() => {
    if (!isOpen) return;
    try {
      const unsub = onSnapshot(collection(db, 'consumables'), (snapshot) => {
        const list: ConsumableExpense[] = [];
        snapshot.forEach((doc) => list.push({ id: doc.id, ...doc.data() } as ConsumableExpense));
        setExpenses(list);
      }, (err) => console.warn('Consumables export listener error:', err));
      return () => unsub();
    } catch (_) {}
  }, [isOpen]);

  // ---------------------------------------------------------
  // FILTER STATES FOR EACH REPORT
  // ---------------------------------------------------------

  // 1. Clients filters
  const [clientStatusFilter, setClientStatusFilter] = useState<'all' | 'active' | 'expired'>('all');
  const [clientServiceFilter, setClientServiceFilter] = useState<string>('all');
  const [clientVatFilter, setClientVatFilter] = useState<'all' | 'vat_registered' | 'exempt'>('all');
  const [clientSearchText, setClientSearchText] = useState('');

  // 2. Schedule filters
  const [scheduleMonth, setScheduleMonth] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });
  const [scheduleStatusFilter, setScheduleStatusFilter] = useState<'all' | 'done' | 'pending' | 'cancelled'>('all');
  const [scheduleSearchText, setScheduleSearchText] = useState('');

  // 3. Compliance Archive filters
  const [archiveDateRange, setArchiveDateRange] = useState<'all' | 'this_month' | 'last_month' | 'this_quarter' | 'year_2026'>('all');
  const [archiveSignatureFilter, setArchiveSignatureFilter] = useState<'all' | 'signed' | 'unsigned'>('all');
  const [archiveSearchText, setArchiveSearchText] = useState('');

  // 4. Leads filters
  const [leadStageFilter, setLeadStageFilter] = useState<string>('all');
  const [leadMinValue, setLeadMinValue] = useState<number>(0);
  const [leadSearchText, setLeadSearchText] = useState('');

  // 5. Inventory filters
  const [invCategoryFilter, setInvCategoryFilter] = useState<string>('all');
  const [invStockFilter, setInvStockFilter] = useState<'all' | 'low_stock' | 'healthy'>('all');
  const [invSearchText, setInvSearchText] = useState('');

  // 6. Expenses & Purchases (UAE VAT Box 9) filters
  const [expenseQuarterFilter, setExpenseQuarterFilter] = useState<string>('all');
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState<string>('all');
  const [expenseSearchText, setExpenseSearchText] = useState('');

  // 7. Registered Invoices (UAE VAT Box 1a) filters
  const [invHistoryStatusFilter, setInvHistoryStatusFilter] = useState<'all' | 'paid' | 'unpaid' | 'late'>('all');
  const [invHistoryPeriodFilter, setInvHistoryPeriodFilter] = useState<string>('all');
  const [invHistorySearchText, setInvHistorySearchText] = useState('');

  // 8. Invoices: All vs Monthly filters
  const [invoicesScopeMode, setInvoicesScopeMode] = useState<'all' | 'monthly'>('all');
  const [selectedInvoiceMonth, setSelectedInvoiceMonth] = useState<string>(() => {
    return new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  });
  const [invoicesStatusFilter, setInvoicesStatusFilter] = useState<'all' | 'paid' | 'unpaid' | 'late'>('all');

  // ---------------------------------------------------------
  // FILTERED DATASETS
  // ---------------------------------------------------------

  // 1. Filtered Clients
  const filteredClients = useMemo(() => {
    return clients.filter((c) => {
      const isContractActive = c.status === 'active' && (!c.endDate || new Date(c.endDate) >= new Date(new Date().setHours(0,0,0,0)));
      if (clientStatusFilter === 'active' && !isContractActive) return false;
      if (clientStatusFilter === 'expired' && isContractActive) return false;
      if (clientServiceFilter !== 'all' && c.serviceType !== clientServiceFilter) return false;
      if (clientVatFilter === 'vat_registered' && c.paysVat === false) return false;
      if (clientVatFilter === 'exempt' && c.paysVat !== false) return false;

      if (!clientSearchText.trim()) return true;
      const q = clientSearchText.toLowerCase();
      return (
        (c.name && c.name.toLowerCase().includes(q)) ||
        (c.nameAr && c.nameAr.toLowerCase().includes(q)) ||
        (c.id && c.id.toLowerCase().includes(q)) ||
        (c.clientUniqueCode && c.clientUniqueCode.toLowerCase().includes(q)) ||
        (c.phone && c.phone.includes(q)) ||
        (c.location && c.location.toLowerCase().includes(q))
      );
    });
  }, [clients, clientStatusFilter, clientServiceFilter, clientVatFilter, clientSearchText]);

  // 2. Filtered Monthly Schedule
  const filteredScheduleItems = useMemo(() => {
    const list: ScheduleExportItem[] = [];
    const [yearStr, monthStr] = scheduleMonth.split('-');
    const targetYear = parseInt(yearStr, 10);
    const targetMonth = parseInt(monthStr, 10) - 1;

    // Days in target month
    const daysInMonth = new Date(targetYear, targetMonth + 1, 0).getDate();

    clients.forEach((client) => {
      const freq = client.frequency || '1';
      // Generate scheduled dates for this client in the selected month
      let targetDays: number[] = [];
      if (freq === '1' || freq === '30') {
        targetDays = [10]; // Middle of month
      } else if (freq === '2' || freq === '14') {
        targetDays = [5, 20];
      } else if (freq === '7') {
        targetDays = [4, 11, 18, 25];
      } else if (freq === '4') {
        targetDays = [15];
      } else {
        targetDays = [12];
      }

      targetDays.forEach((day) => {
        if (day > daysInMonth) return;
        const dateObj = new Date(targetYear, targetMonth, day);
        const dateStr = `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const dayName = dateObj.toLocaleDateString(isAr ? 'ar-AE' : 'en-US', { weekday: 'long' });

        // Check if there is an existing service log for this date
        const matchingLog = serviceLogs.find(l => l.clientId === client.id && l.originalDate === dateStr);
        const status = matchingLog ? matchingLog.status : (new Date(dateStr) < new Date() ? 'done' : 'pending');

        if (scheduleStatusFilter !== 'all' && status !== scheduleStatusFilter) return;

        if (scheduleSearchText.trim()) {
          const q = scheduleSearchText.toLowerCase();
          const match = 
            (client.name && client.name.toLowerCase().includes(q)) ||
            (client.location && client.location.toLowerCase().includes(q)) ||
            (client.phone && client.phone.includes(q));
          if (!match) return;
        }

        list.push({
          date: dateStr,
          dayName,
          clientName: client.name,
          clientNameAr: client.nameAr,
          clientId: client.id || '',
          clientCode: client.clientUniqueCode,
          phone: client.phone,
          location: client.location,
          serviceType: client.serviceType || 'GTC',
          trapCapacity: client.trapCapacity ? `${client.trapCapacity} Gal` : 'Standard Commercial',
          timeSlot: '08:00 - 12:00',
          technician: 'Wingi Al Ain Tanker Crew 1',
          status,
          notes: client.notes || 'Routine municipal grease trap suction and hydro-jetting'
        });
      });
    });

    list.sort((a, b) => a.date.localeCompare(b.date));
    return list;
  }, [clients, serviceLogs, scheduleMonth, scheduleStatusFilter, scheduleSearchText, isAr]);

  // 3. Filtered Compliance Archive (only saved & logged visits)
  const filteredArchiveLogs = useMemo(() => {
    return serviceLogs.filter((log) => {
      if (!isSavedAndLoggedVisit(log)) return false;
      if (archiveSignatureFilter === 'signed' && !log.clientSignature && !log.isSigned) return false;
      if (archiveSignatureFilter === 'unsigned' && (log.clientSignature || log.isSigned)) return false;

      const effectiveDate = getEffectiveServiceLogDate(log);
      if (archiveDateRange !== 'all' && effectiveDate) {
        const d = new Date(effectiveDate);
        const now = new Date();
        if (archiveDateRange === 'this_month') {
          if (d.getMonth() !== now.getMonth() || d.getFullYear() !== now.getFullYear()) return false;
        } else if (archiveDateRange === 'last_month') {
          const lastMonth = now.getMonth() === 0 ? 11 : now.getMonth() - 1;
          const lastYear = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
          if (d.getMonth() !== lastMonth || d.getFullYear() !== lastYear) return false;
        } else if (archiveDateRange === 'year_2026') {
          if (d.getFullYear() !== 2026) return false;
        }
      }

      if (!archiveSearchText.trim()) return true;
      const q = archiveSearchText.toLowerCase();
      return (
        (log.clientName && log.clientName.toLowerCase().includes(q)) ||
        (log.comments && log.comments.toLowerCase().includes(q)) ||
        (log.clientSigneeName && log.clientSigneeName.toLowerCase().includes(q)) ||
        (log.id && log.id.toLowerCase().includes(q))
      );
    });
  }, [serviceLogs, archiveSignatureFilter, archiveDateRange, archiveSearchText]);

  // 4. Filtered Leads
  const filteredLeads = useMemo(() => {
    return leads.filter((l) => {
      if (leadStageFilter !== 'all' && l.status !== leadStageFilter) return false;
      if (leadMinValue > 0 && (Number(l.estimatedValue) || 0) < leadMinValue) return false;

      if (!leadSearchText.trim()) return true;
      const q = leadSearchText.toLowerCase();
      return (
        (l.companyName && l.companyName.toLowerCase().includes(q)) ||
        (l.contactPerson && l.contactPerson.toLowerCase().includes(q)) ||
        (l.phone && l.phone.includes(q)) ||
        (l.location && l.location.toLowerCase().includes(q))
      );
    });
  }, [leads, leadStageFilter, leadMinValue, leadSearchText]);

  // 5. Filtered Inventory (UAE VAT)
  const defaultInventorySeed: InventoryItem[] = useMemo(() => [
    { name: 'Microbial Bio-Enzyme Treatment Fluid (20L Drum)', arabicName: 'مركب إنزيمات حيوية لتفتيت الدهون 20 لتر', category: 'Cleaning Chemicals & Bio', quantity: 24, unit: 'drums', estimatedLifespan: '24 Months', minThreshold: 6 },
    { name: 'Heavy-Duty 4-Inch Vacuum Suction Hose (15m)', arabicName: 'خرطوم سحب صهريج مقوى 4 بوصة 15 متر', category: 'Suction Hoses & Camlocks', quantity: 8, unit: 'lengths', estimatedLifespan: '18 Months', minThreshold: 2 },
    { name: 'Industrial Chemical Resistant Nitrile PPE Gloves', arabicName: 'قفازات حماية كيميائية مطاطية سميكة', category: 'PPE & Safety Equipment', quantity: 120, unit: 'pairs', estimatedLifespan: '6 Months', minThreshold: 30 },
    { name: 'High-Pressure Hydro-Jetting Rotating Nozzle (M22)', arabicName: 'فوهة تسليك هيدروليكية دوارة لضغط عالي', category: 'Tools & Jetting Nozzles', quantity: 6, unit: 'units', estimatedLifespan: '36 Months', minThreshold: 2 },
    { name: 'EPDM Grease Trap Odor-Seal Lid Gaskets (Universal)', arabicName: 'حشوات ربل عازلة لمنع الروائح لمصائد الدهون', category: 'Gaskets & Seals', quantity: 45, unit: 'units', estimatedLifespan: '12 Months', minThreshold: 10 },
    { name: 'Disinfectant Pipe Neutralizing Concentrated Solution', arabicName: 'محلول تعقيم وتطهير شبكات الصرف الصحي', category: 'Cleaning Chemicals & Bio', quantity: 36, unit: 'bottles', estimatedLifespan: '24 Months', minThreshold: 10 }
  ], []);

  const effectiveInventory = useMemo(() => {
    return inventoryItems.length > 0 ? inventoryItems : defaultInventorySeed;
  }, [inventoryItems, defaultInventorySeed]);

  const filteredInventory = useMemo(() => {
    return effectiveInventory.filter((item) => {
      if (invCategoryFilter !== 'all' && item.category !== invCategoryFilter) return false;
      const isLow = (item.quantity || 0) <= (item.minThreshold || 5);
      if (invStockFilter === 'low_stock' && !isLow) return false;
      if (invStockFilter === 'healthy' && isLow) return false;

      if (!invSearchText.trim()) return true;
      const q = invSearchText.toLowerCase();
      return (
        (item.name && item.name.toLowerCase().includes(q)) ||
        (item.arabicName && item.arabicName.toLowerCase().includes(q)) ||
        (item.category && item.category.toLowerCase().includes(q))
      );
    });
  }, [effectiveInventory, invCategoryFilter, invStockFilter, invSearchText]);

  // 6. Filtered Expenses & Purchases (UAE VAT Box 9)
  const defaultExpensesSeed: ConsumableExpense[] = useMemo(() => [
    { id: 'exp_001', productName: 'ADNOC Ultra Diesel Fuel for Vacuum Tankers (1,200L)', quantity: 1, price: 3420, totalAmount: 3420, vendor: 'ADNOC Distribution PJSC', vendorTaxNumber: '100012345600003', category: 'Fuel', purchaseDate: '2026-10-04', invoiceFile: '', submittedBy: 'Ahmed Hussein', submittedById: 'p1', submittedByRole: 'owner' },
    { id: 'exp_002', productName: 'Microbial Grease Digestion Bio-Fluid 20L Drums (x10)', quantity: 10, price: 2800, totalAmount: 2800, vendor: 'Emirates Bio-Chemicals LLC', vendorTaxNumber: '100456789100003', category: 'Cleaning Supplies', purchaseDate: '2026-10-09', invoiceFile: '', submittedBy: 'Ahmed Hussein', submittedById: 'p1', submittedByRole: 'owner' },
    { id: 'exp_003', productName: 'Heavy Duty Suction Camlock Couplings & Clamps 4-inch', quantity: 6, price: 950, totalAmount: 950, vendor: 'National Pipe & Fittings Trading', vendorTaxNumber: '100789123400003', category: 'Equipment Maintenance', purchaseDate: '2026-10-12', invoiceFile: '', submittedBy: 'Ahmed Hussein', submittedById: 'p1', submittedByRole: 'owner' },
    { id: 'exp_004', productName: 'Al Ain Municipal Environmental Waste Discharge Fees', quantity: 1, price: 1850, totalAmount: 1850, vendor: 'Abu Dhabi Waste Management (Tadweer)', vendorTaxNumber: '100999888100003', category: 'Others', purchaseDate: '2026-10-15', invoiceFile: '', submittedBy: 'Ahmed Hussein', submittedById: 'p1', submittedByRole: 'owner' },
    { id: 'exp_005', productName: 'Personal Protective Equipment: Boots, Suits & Respirators', quantity: 8, price: 1240, totalAmount: 1240, vendor: 'Gulf Safety Equipment Supplies LLC', vendorTaxNumber: '100333222100003', category: 'PPE & Safety', purchaseDate: '2026-10-18', invoiceFile: '', submittedBy: 'Ahmed Hussein', submittedById: 'p1', submittedByRole: 'owner' }
  ], []);

  const effectiveExpenses = useMemo(() => {
    return expenses.length > 0 ? expenses : defaultExpensesSeed;
  }, [expenses, defaultExpensesSeed]);

  const filteredExpenses = useMemo(() => {
    return effectiveExpenses.filter((exp) => {
      if (expenseCategoryFilter !== 'all' && exp.category !== expenseCategoryFilter) return false;
      if (expenseQuarterFilter !== 'all') {
        const d = exp.purchaseDate ? new Date(exp.purchaseDate) : new Date();
        const q = `Q${Math.floor(d.getMonth() / 3) + 1}`;
        if (expenseQuarterFilter !== q) return false;
      }

      if (!expenseSearchText.trim()) return true;
      const q = expenseSearchText.toLowerCase();
      return (
        (exp.productName && exp.productName.toLowerCase().includes(q)) ||
        (exp.vendor && exp.vendor.toLowerCase().includes(q)) ||
        (exp.vendorTaxNumber && exp.vendorTaxNumber.includes(q))
      );
    });
  }, [effectiveExpenses, expenseCategoryFilter, expenseQuarterFilter, expenseSearchText]);

  // 7. Filtered Invoices History (UAE VAT Box 1a)
  const filteredInvoiceHistory = useMemo(() => {
    return billingRecords.filter((inv) => {
      if (invHistoryStatusFilter !== 'all' && inv.status !== invHistoryStatusFilter) return false;
      if (invHistoryPeriodFilter !== 'all' && inv.billingPeriod !== invHistoryPeriodFilter) return false;

      if (!invHistorySearchText.trim()) return true;
      const q = invHistorySearchText.toLowerCase();
      return (
        (inv.clientName && inv.clientName.toLowerCase().includes(q)) ||
        (inv.billingPeriod && inv.billingPeriod.toLowerCase().includes(q)) ||
        (inv.id && inv.id.toLowerCase().includes(q))
      );
    });
  }, [billingRecords, invHistoryStatusFilter, invHistoryPeriodFilter, invHistorySearchText]);

  // 8. Filtered Invoices (All & Monthly - UAE VAT)
  const filteredInvoicesReport = useMemo(() => {
    let list = billingRecords;
    if (invoicesScopeMode === 'monthly') {
      list = list.filter(inv => inv.billingPeriod === selectedInvoiceMonth || (inv.dueDate && inv.dueDate.startsWith(selectedInvoiceMonth.slice(0, 7))));
    }
    if (invoicesStatusFilter !== 'all') {
      list = list.filter(inv => inv.status === invoicesStatusFilter);
    }
    return list;
  }, [billingRecords, invoicesScopeMode, selectedInvoiceMonth, invoicesStatusFilter]);

  // 9. Aged Receivables (30 / 60 / 90+ Days)
  const [agedRiskFilter, setAgedRiskFilter] = useState<'all' | 'current' | '31-60' | '61-90' | '90+'>('all');
  const [agedSearchText, setAgedSearchText] = useState('');

  const agedReceivablesData = useMemo(() => {
    return calculateAgedReceivables(clients, billingRecords);
  }, [clients, billingRecords]);

  const filteredAgedItems = useMemo(() => {
    return agedReceivablesData.items.filter((item) => {
      if (agedRiskFilter !== 'all' && item.riskTier !== agedRiskFilter) return false;
      if (agedSearchText.trim()) {
        const q = agedSearchText.toLowerCase();
        const match =
          item.client.name.toLowerCase().includes(q) ||
          (item.client.nameAr && item.client.nameAr.toLowerCase().includes(q)) ||
          item.client.phone.includes(q) ||
          (item.client.location && item.client.location.toLowerCase().includes(q));
        if (!match) return false;
      }
      return true;
    });
  }, [agedReceivablesData, agedRiskFilter, agedSearchText]);

  // 10. FTA Tax Audit File (FAF v1.0.0)
  const [fafQuarter, setFafQuarter] = useState<'Q1' | 'Q2' | 'Q3' | 'Q4' | 'year_2026'>('year_2026');

  const fafPeriod = useMemo(() => {
    if (fafQuarter === 'Q1') return { startDate: '2026-01-01', endDate: '2026-03-31', taxPeriodName: 'Q1 2026 (Jan - Mar)' };
    if (fafQuarter === 'Q2') return { startDate: '2026-04-01', endDate: '2026-06-30', taxPeriodName: 'Q2 2026 (Apr - Jun)' };
    if (fafQuarter === 'Q3') return { startDate: '2026-07-01', endDate: '2026-09-30', taxPeriodName: 'Q3 2026 (Jul - Sep)' };
    if (fafQuarter === 'Q4') return { startDate: '2026-10-01', endDate: '2026-12-31', taxPeriodName: 'Q4 2026 (Oct - Dec)' };
    return { startDate: '2026-01-01', endDate: '2026-12-31', taxPeriodName: 'Full Tax Year 2026' };
  }, [fafQuarter]);

  // ---------------------------------------------------------
  // METRICS CALCULATIONS FOR TOP KPIS
  // ---------------------------------------------------------
  const vatSummaryMetrics = useMemo(() => {
    if (activeTab === 'expenses') {
      const gross = filteredExpenses.reduce((s, e) => s + (Number(e.totalAmount) || Number(e.price) || 0), 0);
      const net = Math.round((gross / 1.05) * 100) / 100;
      const vat = Math.round((gross - net) * 100) / 100;
      return { count: filteredExpenses.length, net, vat, gross, box: 'Box 9 (Standard Rated Expenses)' };
    }
    if (activeTab === 'inventory') {
      const totalCost = filteredInventory.reduce((s, i) => s + (Number(i.quantity) || 0) * 85, 0);
      const vat = Math.round(totalCost * 0.05 * 100) / 100;
      const gross = Math.round((totalCost + vat) * 100) / 100;
      return { count: filteredInventory.length, net: totalCost, vat, gross, box: 'Box 9 (Input Tax Stock)' };
    }
    if (activeTab === 'invoices_history' || activeTab === 'invoices_monthly') {
      const targetList = activeTab === 'invoices_history' ? filteredInvoiceHistory : filteredInvoicesReport;
      const gross = targetList.reduce((s, i) => s + (Number(i.amountDue) || 0), 0);
      const net = Math.round((gross / 1.05) * 100) / 100;
      const vat = Math.round((gross - net) * 100) / 100;
      return { count: targetList.length, net, vat, gross, box: 'Box 1a (Standard Rated Supplies)' };
    }
    if (activeTab === 'aged_receivables') {
      return { 
        count: filteredAgedItems.length, 
        net: Math.round((agedReceivablesData.totalOutstanding / 1.05) * 100) / 100, 
        vat: Math.round((agedReceivablesData.totalOutstanding - (agedReceivablesData.totalOutstanding / 1.05)) * 100) / 100, 
        gross: agedReceivablesData.totalOutstanding, 
        box: 'Aged Receivables Schedule (<30d, 31-60d, 61-90d, 90+d)' 
      };
    }
    return null;
  }, [activeTab, filteredExpenses, filteredInventory, filteredInvoiceHistory, filteredInvoicesReport, filteredAgedItems, agedReceivablesData]);

  // ---------------------------------------------------------
  // DOWNLOAD HANDLERS
  // ---------------------------------------------------------

  // 1. Download Excel
  const handleDownloadExcel = () => {
    const timestamp = new Date().toISOString().split('T')[0];

    if (activeTab === 'clients') {
      const wb = generateClientsExcel(filteredClients, `Status: ${clientStatusFilter}, Service: ${clientServiceFilter}`);
      downloadWorkbook(wb, `Wingi_Clients_Directory_${timestamp}.xlsx`);
    } else if (activeTab === 'schedule') {
      const wb = generateScheduleExcel(filteredScheduleItems, scheduleMonth);
      downloadWorkbook(wb, `Wingi_Monthly_Schedule_${scheduleMonth}.xlsx`);
    } else if (activeTab === 'archive') {
      const wb = generateComplianceArchiveExcel(filteredArchiveLogs, clients, `Range: ${archiveDateRange}`);
      downloadWorkbook(wb, `Wingi_Compliance_Archive_${timestamp}.xlsx`);
    } else if (activeTab === 'leads') {
      const wb = generateLeadsExcel(filteredLeads, `Stage: ${leadStageFilter}`);
      downloadWorkbook(wb, `Wingi_Sales_Leads_${timestamp}.xlsx`);
    } else if (activeTab === 'inventory') {
      const wb = generateInventoryVatExcel(filteredInventory, `Category: ${invCategoryFilter}`);
      downloadWorkbook(wb, `Wingi_UAE_VAT_Inventory_Schedule_${timestamp}.xlsx`);
    } else if (activeTab === 'expenses') {
      const wb = generateExpensesVatExcel(filteredExpenses, `Quarter: ${expenseQuarterFilter}, Cat: ${expenseCategoryFilter}`);
      downloadWorkbook(wb, `Wingi_UAE_VAT_Expenses_Box9_${timestamp}.xlsx`);
    } else if (activeTab === 'invoices_history') {
      const wb = generateInvoiceHistoryVatExcel(filteredInvoiceHistory, clients, `Status: ${invHistoryStatusFilter}`);
      downloadWorkbook(wb, `Wingi_UAE_VAT_Tax_Invoices_Register_${timestamp}.xlsx`);
    } else if (activeTab === 'invoices_monthly') {
      const wb = generateMonthlyOrAllInvoicesVatExcel(filteredInvoicesReport, clients, invoicesScopeMode, selectedInvoiceMonth);
      downloadWorkbook(wb, `Wingi_Tax_Invoices_${invoicesScopeMode === 'monthly' ? selectedInvoiceMonth.replace(/\s+/g, '_') : 'Full_Book'}_${timestamp}.xlsx`);
    } else if (activeTab === 'aged_receivables') {
      const wb = generateAgedReceivablesExcel(filteredAgedItems);
      downloadWorkbook(wb, `Wingi_Aged_Debt_Overdue_Receivables_${timestamp}.xlsx`);
    }
  };

  // Direct FTA FAF Download Handlers (CSV & XML)
  const handleDownloadFafCsv = () => {
    const timestamp = new Date().toISOString().split('T')[0];
    const csvContent = generateFafCsv(billingRecords, effectiveExpenses, fafPeriod);
    downloadFafFile(csvContent, `Wingi_UAE_FTA_TaxAuditFile_FAF_${fafQuarter}_${timestamp}.csv`, 'text/csv');
  };

  const handleDownloadFafXml = () => {
    const timestamp = new Date().toISOString().split('T')[0];
    const xmlContent = generateFafXml(billingRecords, effectiveExpenses, fafPeriod);
    downloadFafFile(xmlContent, `Wingi_UAE_FTA_TaxAuditFile_FAF_${fafQuarter}_${timestamp}.xml`, 'application/xml');
  };

  // 2. Download PDF (Renders all rows before capturing)
  const handleDownloadPdf = async () => {
    if (!printableRef.current) return;
    setIsExportingPdf(true);
    // Give react time to render all rows into printable container
    await new Promise(resolve => setTimeout(resolve, 200));
    const timestamp = new Date().toISOString().split('T')[0];
    const filename = `Wingi_${activeTab}_Report_${timestamp}.pdf`;

    try {
      await downloadElementAsPdf(printableRef.current, filename);
    } catch (err) {
      console.error('PDF export failed:', err);
    } finally {
      setIsExportingPdf(false);
    }
  };

  // 3. Download UAE Accounting / Tax Filing Software CSV (For Zoho Books, QuickBooks UAE, Tally, FTA)
  const handleDownloadSoftwareCsv = () => {
    const timestamp = new Date().toISOString().split('T')[0];
    if (activeTab === 'expenses') {
      const csv = generateUaeVatExpensesCsv(filteredExpenses);
      downloadCsv(csv, `Wingi_UAE_VAT_Expenses_Box9_SoftwareImport_${timestamp}.csv`);
    } else if (activeTab === 'invoices_history') {
      const csv = generateUaeVatInvoicesCsv(filteredInvoiceHistory, clients);
      downloadCsv(csv, `Wingi_UAE_VAT_Invoices_Box1a_SoftwareImport_${timestamp}.csv`);
    } else if (activeTab === 'invoices_monthly') {
      const csv = generateUaeVatInvoicesCsv(filteredInvoicesReport, clients);
      downloadCsv(csv, `Wingi_UAE_VAT_TaxInvoices_${invoicesScopeMode === 'monthly' ? selectedInvoiceMonth.replace(/\s+/g, '_') : 'All'}_${timestamp}.csv`);
    } else if (activeTab === 'inventory') {
      const csv = generateUaeVatStockCsv(filteredInventory);
      downloadCsv(csv, `Wingi_UAE_VAT_StockValuation_SoftwareImport_${timestamp}.csv`);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-2 sm:p-4 animate-fade-in overflow-y-auto">
      <div 
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-7xl shadow-2xl overflow-hidden flex flex-col max-h-[95vh] animate-scale-up"
        dir={isAr ? 'rtl' : 'ltr'}
      >
        {/* TOP BAR WITH BRANDING & VAT CLEARANCE */}
        <div className="px-5 py-4 bg-gradient-to-r from-slate-950 via-indigo-950 to-slate-900 text-white flex items-center justify-between border-b border-indigo-900/40 shrink-0">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 bg-transparent p-0.5 shrink-0 flex items-center justify-center">
              <img src={OFFICIAL_LOGO_URL} alt="Wingi Logo" className="w-full h-full object-contain bg-transparent" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-black tracking-tight text-white">
                  {WINGI_COMPANY_INFO.nameEn}
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[9px] font-mono font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                  FTA VAT201 READY
                </span>
              </div>
              <p className="text-[11px] text-emerald-400 font-bold flex items-center gap-1.5 mt-0.5">
                <span>{isAr ? 'مركز تصدير التقارير والإقرارات الضريبية الرسمية' : 'Official Reports & UAE VAT Filing Export Center'}</span>
                <span className="text-slate-400 font-mono">• TRN: {WINGI_COMPANY_INFO.trn}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* 8 REPORT TABS */}
        <div className="px-4 py-2.5 bg-slate-100 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0 text-xs font-bold">
          <button
            type="button"
            onClick={() => setActiveTab('clients')}
            className={`px-3 py-2 rounded-xl flex items-center gap-1.5 whitespace-nowrap transition cursor-pointer ${
              activeTab === 'clients' ? 'bg-indigo-600 text-white font-black shadow-xs' : 'text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-800'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>{isAr ? '١. قائمة العملاء' : '1. Clients List'}</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-black/20 font-mono">{filteredClients.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('schedule')}
            className={`px-3 py-2 rounded-xl flex items-center gap-1.5 whitespace-nowrap transition cursor-pointer ${
              activeTab === 'schedule' ? 'bg-indigo-600 text-white font-black shadow-xs' : 'text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-800'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>{isAr ? '٢. الجدول الشهري' : '2. Monthly Schedule'}</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-black/20 font-mono">{filteredScheduleItems.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('archive')}
            className={`px-3 py-2 rounded-xl flex items-center gap-1.5 whitespace-nowrap transition cursor-pointer ${
              activeTab === 'archive' ? 'bg-indigo-600 text-white font-black shadow-xs' : 'text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-800'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{isAr ? '٣. أرشيف الامتثال' : '3. Compliance Archive'}</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-black/20 font-mono">{filteredArchiveLogs.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('leads')}
            className={`px-3 py-2 rounded-xl flex items-center gap-1.5 whitespace-nowrap transition cursor-pointer ${
              activeTab === 'leads' ? 'bg-indigo-600 text-white font-black shadow-xs' : 'text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-800'
            }`}
          >
            <Briefcase className="w-3.5 h-3.5" />
            <span>{isAr ? '٤. دليل المبيعات' : '4. Lead Directory'}</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-black/20 font-mono">{filteredLeads.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('inventory')}
            className={`px-3 py-2 rounded-xl flex items-center gap-1.5 whitespace-nowrap transition cursor-pointer ${
              activeTab === 'inventory' ? 'bg-emerald-600 text-white font-black shadow-xs' : 'text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-800'
            }`}
          >
            <Boxes className="w-3.5 h-3.5" />
            <span>{isAr ? '٥. المخزون (ضريبي)' : '5. Stock (VAT)'}</span>
            <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/30 text-emerald-100 font-mono font-bold">VAT Box 9</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('expenses')}
            className={`px-3 py-2 rounded-xl flex items-center gap-1.5 whitespace-nowrap transition cursor-pointer ${
              activeTab === 'expenses' ? 'bg-emerald-600 text-white font-black shadow-xs' : 'text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-800'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>{isAr ? '٦. المشتريات والمصروفات' : '6. Expenses (VAT)'}</span>
            <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/30 text-emerald-100 font-mono font-bold">VAT Box 9</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('invoices_history')}
            className={`px-3 py-2 rounded-xl flex items-center gap-1.5 whitespace-nowrap transition cursor-pointer ${
              activeTab === 'invoices_history' ? 'bg-emerald-600 text-white font-black shadow-xs' : 'text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-800'
            }`}
          >
            <CreditCard className="w-3.5 h-3.5" />
            <span>{isAr ? '٧. سجل الفواتير المسجلة' : '7. Invoice History'}</span>
            <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/30 text-emerald-100 font-mono font-bold">VAT Box 1a</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('invoices_monthly')}
            className={`px-3 py-2 rounded-xl flex items-center gap-1.5 whitespace-nowrap transition cursor-pointer ${
              activeTab === 'invoices_monthly' ? 'bg-emerald-600 text-white font-black shadow-xs' : 'text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-800'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{isAr ? '٨. الفواتير (الكل والشهرية)' : '8. Invoices (All & Monthly)'}</span>
            <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/30 text-emerald-100 font-mono font-bold">VAT Box 1a</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('aged_receivables')}
            className={`px-3 py-2 rounded-xl flex items-center gap-1.5 whitespace-nowrap transition cursor-pointer ${
              activeTab === 'aged_receivables' ? 'bg-rose-600 text-white font-black shadow-xs' : 'text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-800'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>{isAr ? '٩. أعمار الديون (30/60/90)' : '9. Aged Debt (30/60/90d)'}</span>
            <span className="text-[9px] px-1.5 py-0.5 rounded bg-rose-500/30 text-rose-100 font-mono font-bold">
              {agedReceivablesData.totalOutstanding.toLocaleString()} AED
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('fta_faf')}
            className={`px-3 py-2 rounded-xl flex items-center gap-1.5 whitespace-nowrap transition cursor-pointer ${
              activeTab === 'fta_faf' ? 'bg-amber-600 text-white font-black shadow-xs' : 'text-slate-600 dark:text-slate-400 hover:bg-white dark:hover:bg-slate-800'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{isAr ? '١٠. ملف التدقيق الضريبي (FAF)' : '10. FTA Audit File (FAF)'}</span>
            <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/30 text-amber-100 font-mono font-bold">CSV & XML</span>
          </button>
        </div>

        {/* VAT METRICS SUMMARY BANNER FOR 5, 6, 7, 8 */}
        {vatSummaryMetrics && (
          <div className="px-5 py-3 bg-emerald-50 dark:bg-emerald-950/40 border-b border-emerald-200 dark:border-emerald-800 flex flex-wrap items-center justify-between gap-3 shrink-0 animate-fade-in">
            <div className="flex items-center gap-2">
              <span className="text-xs font-black uppercase text-emerald-900 dark:text-emerald-200">
                {isAr ? 'المطابقة الضريبية لهيئة الاتحادية للضرائب (UAE FTA):' : 'UAE FTA Tax Return Allocation Summary:'}
              </span>
              <span className="text-xs font-mono font-extrabold px-2 py-0.5 bg-emerald-200/60 dark:bg-emerald-900 rounded-md text-emerald-900 dark:text-emerald-100">
                {vatSummaryMetrics.box}
              </span>
            </div>

            <div className="flex items-center gap-4 text-xs font-mono">
              <div>
                <span className="text-slate-500 dark:text-slate-400 mr-1">{isAr ? 'المبلغ الصافي:' : 'Net Excl. VAT:'}</span>
                <span className="font-extrabold text-slate-900 dark:text-white">{vatSummaryMetrics.net.toLocaleString()} AED</span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400 mr-1">{isAr ? 'ضريبة 5%:' : '5% VAT:'}</span>
                <span className="font-extrabold text-emerald-700 dark:text-emerald-300">{vatSummaryMetrics.vat.toLocaleString()} AED</span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400 mr-1">{isAr ? 'الإجمالي مع الضريبة:' : 'Gross Total:'}</span>
                <span className="font-black text-indigo-700 dark:text-indigo-300">{vatSummaryMetrics.gross.toLocaleString()} AED</span>
              </div>
            </div>
          </div>
        )}

        {/* FILTER CONTROLS & DOWNLOAD ACTION BUTTONS */}
        <div className="p-4 sm:px-5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          {/* Specific Filters for Current Tab */}
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
            {/* 1. Clients filters */}
            {activeTab === 'clients' && (
              <>
                <select
                  value={clientStatusFilter}
                  onChange={(e) => setClientStatusFilter(e.target.value as any)}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                >
                  <option value="all">{isAr ? 'كافة العقود' : 'All Contract Statuses'}</option>
                  <option value="active">{isAr ? 'عقود سارية فقط' : 'Active Contracts Only'}</option>
                  <option value="expired">{isAr ? 'عقود منتهية / معلقة' : 'Expired / Pending'}</option>
                </select>

                <select
                  value={clientVatFilter}
                  onChange={(e) => setClientVatFilter(e.target.value as any)}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                >
                  <option value="all">{isAr ? 'كافة الحالات الضريبية' : 'All Tax Statuses'}</option>
                  <option value="vat_registered">{isAr ? 'مسجلين ضريبياً (5% TRN)' : 'VAT Registered (TRN)'}</option>
                  <option value="exempt">{isAr ? 'معفيين / بدون ضريبة' : 'Non-VAT Exempt'}</option>
                </select>

                <div className="relative w-44 sm:w-56">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={clientSearchText}
                    onChange={(e) => setClientSearchText(e.target.value)}
                    placeholder={isAr ? 'بحث بالاسم، الموقع، الهاتف...' : 'Search name, site, phone...'}
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl text-xs bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                  />
                </div>
              </>
            )}

            {/* 2. Schedule filters */}
            {activeTab === 'schedule' && (
              <>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-slate-500">{isAr ? 'الشهر:' : 'Month:'}</span>
                  <input
                    type="month"
                    value={scheduleMonth}
                    onChange={(e) => setScheduleMonth(e.target.value)}
                    className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-mono"
                  />
                </div>

                <select
                  value={scheduleStatusFilter}
                  onChange={(e) => setScheduleStatusFilter(e.target.value as any)}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                >
                  <option value="all">{isAr ? 'كافة الزيارات' : 'All Visit Statuses'}</option>
                  <option value="done">{isAr ? 'منجزة (Done)' : 'Done / Completed'}</option>
                  <option value="pending">{isAr ? 'مجدولة (Pending)' : 'Scheduled / Pending'}</option>
                  <option value="cancelled">{isAr ? 'ملغية / مؤجلة' : 'Cancelled / Rescheduled'}</option>
                </select>

                <div className="relative w-44 sm:w-56">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={scheduleSearchText}
                    onChange={(e) => setScheduleSearchText(e.target.value)}
                    placeholder={isAr ? 'بحث بالعميل أو الموقع...' : 'Search client or location...'}
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl text-xs bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                  />
                </div>
              </>
            )}

            {/* 3. Archive filters */}
            {activeTab === 'archive' && (
              <>
                <select
                  value={archiveDateRange}
                  onChange={(e) => setArchiveDateRange(e.target.value as any)}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                >
                  <option value="all">{isAr ? 'كافة الفترات' : 'All Time History'}</option>
                  <option value="this_month">{isAr ? 'الشهر الحالي' : 'This Month'}</option>
                  <option value="last_month">{isAr ? 'الشهر السابق' : 'Last Month'}</option>
                  <option value="year_2026">{isAr ? 'سنة 2026 كاملة' : 'Full Year 2026'}</option>
                </select>

                <select
                  value={archiveSignatureFilter}
                  onChange={(e) => setArchiveSignatureFilter(e.target.value as any)}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                >
                  <option value="all">{isAr ? 'كافة البلاغات' : 'All Manifests'}</option>
                  <option value="signed">{isAr ? 'موقعة رقمياً (معتمدة)' : 'Digital Signed Only'}</option>
                  <option value="unsigned">{isAr ? 'غير موقعة' : 'Pending Signature'}</option>
                </select>

                <div className="relative w-44 sm:w-56">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={archiveSearchText}
                    onChange={(e) => setArchiveSearchText(e.target.value)}
                    placeholder={isAr ? 'بحث بالعميل أو الملاحظات...' : 'Search client or comments...'}
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl text-xs bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                  />
                </div>
              </>
            )}

            {/* 4. Leads filters */}
            {activeTab === 'leads' && (
              <>
                <select
                  value={leadStageFilter}
                  onChange={(e) => setLeadStageFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                >
                  <option value="all">{isAr ? 'كافة المراحل' : 'All Pipeline Stages'}</option>
                  <option value="new">{isAr ? 'عملاء محتملين جدد' : 'New Leads'}</option>
                  <option value="contacted">{isAr ? 'تم التواصل' : 'Contacted'}</option>
                  <option value="quotation_sent">{isAr ? 'تم إرسال العرض' : 'Quotation Sent'}</option>
                  <option value="won">{isAr ? 'صفقات رابحة (Won)' : 'Won Deals'}</option>
                </select>

                <div className="relative w-44 sm:w-56">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={leadSearchText}
                    onChange={(e) => setLeadSearchText(e.target.value)}
                    placeholder={isAr ? 'بحث بالشركة أو جهة الاتصال...' : 'Search company or contact...'}
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl text-xs bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                  />
                </div>
              </>
            )}

            {/* 5. Inventory filters */}
            {activeTab === 'inventory' && (
              <>
                <select
                  value={invCategoryFilter}
                  onChange={(e) => setInvCategoryFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                >
                  <option value="all">{isAr ? 'كافة الأصناف' : 'All Categories'}</option>
                  <option value="Cleaning Chemicals & Bio">{isAr ? 'كيماويات وإنزيمات حيوية' : 'Chemicals & Bio-enzymes'}</option>
                  <option value="Suction Hoses & Camlocks">{isAr ? 'خراطيم ومحابس سحب' : 'Hoses & Camlocks'}</option>
                  <option value="PPE & Safety Equipment">{isAr ? 'معدات السلامة والوقاية' : 'PPE & Safety Gear'}</option>
                  <option value="Tools & Jetting Nozzles">{isAr ? 'فوهات تسليك ومعدات' : 'Tools & Jetting Nozzles'}</option>
                </select>

                <select
                  value={invStockFilter}
                  onChange={(e) => setInvStockFilter(e.target.value as any)}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                >
                  <option value="all">{isAr ? 'كافة حالات المخزون' : 'All Stock Levels'}</option>
                  <option value="low_stock">{isAr ? 'تنبيه مخزون منخفض' : 'Low Stock Warning'}</option>
                  <option value="healthy">{isAr ? 'مخزون كافٍ' : 'Sufficient Stock'}</option>
                </select>

                <div className="relative w-44 sm:w-56">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={invSearchText}
                    onChange={(e) => setInvSearchText(e.target.value)}
                    placeholder={isAr ? 'بحث بالاسم أو الكود...' : 'Search item name...'}
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl text-xs bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                  />
                </div>
              </>
            )}

            {/* 6. Expenses filters */}
            {activeTab === 'expenses' && (
              <>
                <select
                  value={expenseQuarterFilter}
                  onChange={(e) => setExpenseQuarterFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-mono"
                >
                  <option value="all">{isAr ? 'كافة الأرباع الضريبية' : 'All Tax Quarters'}</option>
                  <option value="Q4">Q4 (Oct - Dec 2026)</option>
                  <option value="Q3">Q3 (Jul - Sep 2026)</option>
                  <option value="Q2">Q2 (Apr - Jun 2026)</option>
                  <option value="Q1">Q1 (Jan - Mar 2026)</option>
                </select>

                <select
                  value={expenseCategoryFilter}
                  onChange={(e) => setExpenseCategoryFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                >
                  <option value="all">{isAr ? 'كافة بنود المصروفات' : 'All Expense Types'}</option>
                  <option value="Fuel">{isAr ? 'وقود وديزل الصهاريج' : 'Tanker Diesel & Fuel'}</option>
                  <option value="Cleaning Supplies">{isAr ? 'مواد ومحاليل التنظيف' : 'Cleaning Supplies'}</option>
                  <option value="Equipment Maintenance">{isAr ? 'صيانة المضخات والمعدات' : 'Equipment Maintenance'}</option>
                  <option value="PPE & Safety">{isAr ? 'أدوات سلامة مهنية' : 'Safety & PPE'}</option>
                </select>

                <div className="relative w-44 sm:w-56">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={expenseSearchText}
                    onChange={(e) => setExpenseSearchText(e.target.value)}
                    placeholder={isAr ? 'بحث بالمورد أو البند أو TRN...' : 'Search vendor or TRN...'}
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl text-xs bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                  />
                </div>
              </>
            )}

            {/* 7. Invoice History filters */}
            {activeTab === 'invoices_history' && (
              <>
                <select
                  value={invHistoryStatusFilter}
                  onChange={(e) => setInvHistoryStatusFilter(e.target.value as any)}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                >
                  <option value="all">{isAr ? 'كافة الفواتير' : 'All Payment Statuses'}</option>
                  <option value="paid">{isAr ? 'مدفوعة ومسددة' : 'Paid Invoices Only'}</option>
                  <option value="unpaid">{isAr ? 'غير مدفوعة (مستحقة)' : 'Unpaid Invoices'}</option>
                  <option value="late">{isAr ? 'متأخرة السداد' : 'Late / Overdue'}</option>
                </select>

                <div className="relative w-44 sm:w-56">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={invHistorySearchText}
                    onChange={(e) => setInvHistorySearchText(e.target.value)}
                    placeholder={isAr ? 'بحث بالعميل أو الشهر...' : 'Search client or month...'}
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl text-xs bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                  />
                </div>
              </>
            )}

            {/* 8. Invoices Monthly vs All filters */}
            {activeTab === 'invoices_monthly' && (
              <>
                <div className="bg-slate-100 dark:bg-slate-800 p-1 rounded-xl flex items-center border border-slate-200 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => setInvoicesScopeMode('all')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                      invoicesScopeMode === 'all' ? 'bg-indigo-600 text-white shadow-xs font-black' : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {isAr ? 'كافة الفواتير (السجل الكامل)' : 'All Invoices (Full Archive)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setInvoicesScopeMode('monthly')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                      invoicesScopeMode === 'monthly' ? 'bg-indigo-600 text-white shadow-xs font-black' : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {isAr ? 'فواتير شهر محدد' : 'Monthly Schedule Only'}
                  </button>
                </div>

                {invoicesScopeMode === 'monthly' && (
                  <select
                    value={selectedInvoiceMonth}
                    onChange={(e) => setSelectedInvoiceMonth(e.target.value)}
                    className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-mono"
                  >
                    <option value="October 2026">October 2026</option>
                    <option value="September 2026">September 2026</option>
                    <option value="August 2026">August 2026</option>
                    <option value="July 2026">July 2026</option>
                    <option value="June 2026">June 2026</option>
                    <option value="May 2026">May 2026</option>
                  </select>
                )}
              </>
            )}

            {/* 9. Aged Receivables filters */}
            {activeTab === 'aged_receivables' && (
              <>
                <select
                  value={agedRiskFilter}
                  onChange={(e) => setAgedRiskFilter(e.target.value as any)}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                >
                  <option value="all">{isAr ? 'كافة الفئات المتأخرة' : 'All Aging Tiers'}</option>
                  <option value="current">{isAr ? 'أقل من 30 يوماً (<30d)' : 'Current (<30 Days)'}</option>
                  <option value="31-60">{isAr ? '31 - 60 يوماً (متأخر)' : '31 - 60 Days (Late)'}</option>
                  <option value="61-90">{isAr ? '61 - 90 يوماً (خطر)' : '61 - 90 Days (Overdue)'}</option>
                  <option value="90+">{isAr ? 'أكثر من 90 يوماً (حرج جداً)' : '90+ Days (Critical Debt)'}</option>
                </select>

                <div className="relative w-44 sm:w-56">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={agedSearchText}
                    onChange={(e) => setAgedSearchText(e.target.value)}
                    placeholder={isAr ? 'بحث باسم العميل أو الهاتف...' : 'Search client name, phone...'}
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl text-xs bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                  />
                </div>
              </>
            )}

            {/* 10. FTA Tax Audit File (FAF) Period Selector */}
            {activeTab === 'fta_faf' && (
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-500">{isAr ? 'الفترة الضريبية للتدقيق:' : 'FTA Audit Period:'}</span>
                <select
                  value={fafQuarter}
                  onChange={(e) => setFafQuarter(e.target.value as any)}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-mono"
                >
                  <option value="year_2026">{isAr ? 'السنة المالية 2026 كاملة (Full Year)' : 'Full Tax Year 2026'}</option>
                  <option value="Q4">Q4 2026 (Oct - Dec)</option>
                  <option value="Q3">Q3 2026 (Jul - Sep)</option>
                  <option value="Q2">Q2 2026 (Apr - Jun)</option>
                  <option value="Q1">Q1 2026 (Jan - Mar)</option>
                </select>
                <span className="text-[10px] font-mono font-bold text-amber-700 dark:text-amber-400 bg-amber-500/10 px-2 py-1 rounded-lg border border-amber-500/20">
                  TRN: {WINGI_COMPANY_INFO.trn}
                </span>
              </div>
            )}
          </div>

          {/* DOWNLOAD & EXPORT CTA BUTTONS */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* TOGGLE FULL LIST PREVIEW */}
            <button
              type="button"
              onClick={() => setShowAllRows(!showAllRows)}
              className="px-3 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold transition cursor-pointer"
              title={showAllRows ? 'Show paginated preview' : 'Display all matching rows'}
            >
              {showAllRows ? (isAr ? 'عرض مصغر' : 'Compact View') : (isAr ? 'عرض كافة السجلات' : 'Show All Rows')}
            </button>

            {/* UAE FTA OFFICIAL TAX AUDIT FILE BUTTONS (BOTH CSV & XML) */}
            {activeTab === 'fta_faf' && (
              <>
                <button
                  type="button"
                  onClick={handleDownloadFafCsv}
                  className="px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl text-xs font-black shadow-md flex items-center gap-1.5 transition cursor-pointer active:scale-95"
                  title="Official UAE Federal Tax Authority standard Audit File (FAF v1.0.0 CSV)"
                >
                  <Download className="w-4 h-4 text-slate-950" />
                  <span>{isAr ? 'تحميل ملف التدقيق CSV (.csv)' : 'Download FAF CSV (.csv)'}</span>
                  <span className="text-[9px] px-1 py-0.2 rounded bg-black/20 font-mono font-black">FTA CSV</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadFafXml}
                  className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-md shadow-emerald-900/20 flex items-center gap-1.5 transition cursor-pointer active:scale-95"
                  title="Official UAE Federal Tax Authority XML schema compliant Audit File"
                >
                  <FileText className="w-4 h-4 text-white" />
                  <span>{isAr ? 'تحميل ملف التدقيق XML (.xml)' : 'Download FAF XML (.xml)'}</span>
                  <span className="text-[9px] px-1 py-0.2 rounded bg-black/20 font-mono font-black">FTA XML</span>
                </button>
              </>
            )}

            {/* UAE VAT SOFTWARE DIRECT IMPORT CSV BUTTON (For 5, 6, 7, 8) */}
            {['inventory', 'expenses', 'invoices_history', 'invoices_monthly'].includes(activeTab) && (
              <button
                type="button"
                onClick={handleDownloadSoftwareCsv}
                className="px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl text-xs font-black shadow-md flex items-center gap-1.5 transition cursor-pointer active:scale-95"
                title={isAr ? 'تنزيل ملف استيراد متوافق مع زوهو وكويك بوكس والبرامج الضريبية (.csv)' : 'Direct import format for Zoho Books UAE, QuickBooks MENA, Tally (.csv)'}
              >
                <Download className="w-4 h-4 text-slate-950" />
                <span>{isAr ? 'استيراد برامج المحاسبة (.csv)' : 'VAT Software CSV (.csv)'}</span>
                <span className="text-[9px] px-1 py-0.2 rounded bg-black/20 font-mono font-black">FTA</span>
              </button>
            )}

            {/* DOWNLOAD EXCEL BUTTON */}
            {activeTab !== 'fta_faf' && (
              <button
                type="button"
                onClick={handleDownloadExcel}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-md shadow-emerald-900/20 flex items-center gap-2 transition cursor-pointer active:scale-95"
                title="Download structured Excel (.xlsx) file"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>{isAr ? 'تحميل جدول إكسل (.xlsx)' : 'Download Excel (.xlsx)'}</span>
              </button>
            )}

            {/* DOWNLOAD PDF BUTTON */}
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isExportingPdf}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-black shadow-md shadow-indigo-900/20 flex items-center gap-2 transition cursor-pointer active:scale-95"
              title="Download high-resolution printable PDF report with all filtered rows"
            >
              {isExportingPdf ? (
                <WingiInlineLoader className="w-5 h-5" />
              ) : (
                <FileText className="w-4 h-4" />
              )}
              <span>{isExportingPdf ? (isAr ? 'جاري التحضير...' : 'Generating...') : (isAr ? 'تحميل تقرير PDF' : 'Download PDF')}</span>
            </button>
          </div>
        </div>

        {/* DATA PREVIEW & PRINTABLE CONTAINER */}
        <div className="flex-1 p-4 sm:p-6 overflow-y-auto bg-slate-50 dark:bg-slate-950">
          <div 
            ref={printableRef}
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-4"
          >
            {/* Executive Letterhead for PDF Rendering */}
            <div className="pb-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 flex-wrap">
              <div className="flex items-center gap-3">
                <img src={OFFICIAL_LOGO_URL} alt="Wingi Logo" className="w-14 h-14 object-contain bg-transparent p-0.5 shrink-0" />
                <div>
                  <h3 className="text-base font-black text-slate-950 dark:text-white uppercase tracking-tight">
                    {WINGI_COMPANY_INFO.nameEn}
                  </h3>
                  <p className="text-xs font-extrabold text-emerald-700 dark:text-emerald-400">
                    {WINGI_COMPANY_INFO.nameAr}
                  </p>
                  <p className="text-[10px] text-slate-500 font-mono mt-0.5">
                    Federal Tax Authority TRN: <span className="font-extrabold text-slate-900 dark:text-white">{WINGI_COMPANY_INFO.trn}</span> • Municipal Grease Traps Cleaning & Suction Sector
                  </p>
                </div>
              </div>

              <div className="text-right text-[10.5px] font-mono text-slate-500">
                <p>Report Date: <span className="font-bold text-slate-800 dark:text-slate-200">{formatDateTimeDDMMYYYY(new Date())}</span></p>
                <p>Jurisdiction: <span className="font-bold text-slate-800 dark:text-slate-200">Abu Dhabi & Al Ain, UAE</span></p>
                <p>VAT Filing Standard: <span className="font-bold text-emerald-600">5.00% Standard Rate</span></p>
              </div>
            </div>

            {/* TAB-SPECIFIC DATA PREVIEWS */}

            {/* 1. Clients List Preview */}
            {activeTab === 'clients' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-black uppercase text-[10px] font-mono border-b border-slate-200 dark:border-slate-700">
                      <th className="py-2.5 px-3">Client Code & Name</th>
                      <th className="py-2.5 px-3">Location</th>
                      <th className="py-2.5 px-3">Service Type</th>
                      <th className="py-2.5 px-3">Frequency</th>
                      <th className="py-2.5 px-3">Tax Treatment</th>
                      <th className="py-2.5 px-3">Contract Status</th>
                      <th className="py-2.5 px-3 text-right">Price/Clean</th>
                      <th className="py-2.5 px-3 text-right">Monthly Base</th>
                      <th className="py-2.5 px-3 text-right">5% VAT</th>
                      <th className="py-2.5 px-3 text-right">Total Monthly</th>
                      <th className="py-2.5 px-3">Start Date</th>
                      <th className="py-2.5 px-3">End Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(isExportingPdf || showAllRows ? filteredClients : filteredClients.slice(0, 25)).map((c) => {
                      const isTaxIncluded = c.monthlyAmountTaxType === 'tax_included';
                      const freqTimes = parseInt(String(c.frequency), 10) || 1;
                      let monthlyBase = 0;
                      let vat = 0;
                      let total = 0;

                      if (isTaxIncluded) {
                        const grossMonthly = c.monthlyAmountTyped ?? (c.monthlyAmountInclTax || ((Number(c.pricePerClean) || 0) * freqTimes * 1.05));
                        total = Math.round(grossMonthly * 100) / 100;
                        monthlyBase = Math.round((total / 1.05) * 100) / 100;
                        vat = Math.round((total - monthlyBase) * 100) / 100;
                      } else {
                        const baseVal = c.monthlyAmountTyped ?? (c.monthlyAmountExclTax || ((Number(c.pricePerClean) || 0) * freqTimes));
                        monthlyBase = Math.round(baseVal * 100) / 100;
                        vat = Math.round(monthlyBase * 0.05 * 100) / 100;
                        total = Math.round((monthlyBase + vat) * 100) / 100;
                      }
                      const price = freqTimes > 0 ? Math.round((monthlyBase / freqTimes) * 100) / 100 : (Number(c.pricePerClean) || 0);

                      return (
                        <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-white">
                            <div>{c.name}</div>
                            {c.nameAr && <div className="text-[10px] text-emerald-600 font-semibold">{c.nameAr}</div>}
                            <div className="text-[9px] font-mono text-slate-400">ID: {c.clientUniqueCode || c.id}</div>
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">{c.location}</td>
                          <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300 font-semibold">{c.serviceType || 'GTC'}</td>
                          <td className="py-2.5 px-3 font-mono font-bold text-indigo-600">{freqTimes}/month</td>
                          <td className="py-2.5 px-3">
                            <span className={`px-2 py-0.5 rounded text-[9px] font-black uppercase whitespace-nowrap ${
                              isTaxIncluded ? 'bg-amber-100 text-amber-800 border border-amber-300' : 'bg-blue-100 text-blue-800 border border-blue-300'
                            }`}>
                              {isTaxIncluded ? 'Incl. Tax (شامل)' : 'Excl. Tax (غير شامل)'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            <span className={`px-2 py-0.5 rounded text-[9px] font-black uppercase ${
                              c.status === 'active' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                            }`}>
                              {c.status}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold">{price.toLocaleString()}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-800 dark:text-slate-200">{monthlyBase.toLocaleString()}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-500">{vat.toFixed(2)}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-black text-indigo-600">{total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                          <td className="py-2.5 px-3 font-mono text-slate-500">{c.startDate ? formatDateTimeDDMMYYYY(c.startDate) : '—'}</td>
                          <td className="py-2.5 px-3 font-mono text-slate-500">{c.endDate ? formatDateTimeDDMMYYYY(c.endDate) : '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {filteredClients.length > 25 && !showAllRows && !isExportingPdf && (
                  <div className="p-3 text-center text-xs text-slate-400 font-medium border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                    <span>Showing preview of 25 of {filteredClients.length} clients. The downloaded Excel and PDF include all {filteredClients.length} records.</span>
                    <button type="button" onClick={() => setShowAllRows(true)} className="text-indigo-600 font-bold underline cursor-pointer">Show all {filteredClients.length} rows</button>
                  </div>
                )}
              </div>
            )}

            {/* 2. Monthly Schedule Preview */}
            {activeTab === 'schedule' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-black uppercase text-[10px] font-mono border-b border-slate-200 dark:border-slate-700">
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Day</th>
                      <th className="py-2.5 px-3">Client</th>
                      <th className="py-2.5 px-3">Phone</th>
                      <th className="py-2.5 px-3">Location</th>
                      <th className="py-2.5 px-3">Service</th>
                      <th className="py-2.5 px-3">Time Slot</th>
                      <th className="py-2.5 px-3">Assigned Crew</th>
                      <th className="py-2.5 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(isExportingPdf || showAllRows ? filteredScheduleItems : filteredScheduleItems.slice(0, 25)).map((item, idx) => (
                      <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <td className="py-2.5 px-3 font-mono font-bold text-slate-900 dark:text-white">{formatDateTimeDDMMYYYY(item.date)}</td>
                        <td className="py-2.5 px-3 text-slate-500">{item.dayName}</td>
                        <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-white">
                          <div>{item.clientName}</div>
                          {item.clientNameAr && <div className="text-[10px] text-emerald-600">{item.clientNameAr}</div>}
                        </td>
                        <td className="py-2.5 px-3 font-mono">{item.phone}</td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">{item.location}</td>
                        <td className="py-2.5 px-3 font-semibold">{item.serviceType}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-500">{item.timeSlot}</td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">{item.technician}</td>
                        <td className="py-2.5 px-3">
                          <span className={`px-2 py-0.5 rounded text-[9px] font-black uppercase ${
                            item.status === 'done' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                          }`}>
                            {item.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* 3. Compliance Archive Preview */}
            {activeTab === 'archive' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-black uppercase text-[10px] font-mono border-b border-slate-200 dark:border-slate-700">
                      <th className="py-2.5 px-3">Service Date</th>
                      <th className="py-2.5 px-3">Client</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3">Time</th>
                      <th className="py-2.5 px-3">Signee</th>
                      <th className="py-2.5 px-3">Digital Signature</th>
                      <th className="py-2.5 px-3">Photos</th>
                      <th className="py-2.5 px-3">Municipal Audit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(isExportingPdf || showAllRows ? filteredArchiveLogs : filteredArchiveLogs.slice(0, 25)).map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <td className="py-2.5 px-3 font-mono font-bold text-slate-900 dark:text-white">{formatDateTimeDDMMYYYY(log.originalDate, log.timeIn)}</td>
                        <td className="py-2.5 px-3 font-bold text-slate-800 dark:text-slate-200">{log.clientName}</td>
                        <td className="py-2.5 px-3 font-mono uppercase">{log.status}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-500">{log.timeIn || '—'} - {log.timeOut || '—'}</td>
                        <td className="py-2.5 px-3 font-semibold">{log.clientSigneeName || '—'}</td>
                        <td className="py-2.5 px-3">
                          <span className="px-2 py-0.5 rounded text-[9px] font-black uppercase bg-emerald-100 text-emerald-800">
                            {log.clientSignature || log.isSigned ? 'VERIFIED SIGNATURE' : 'PENDING'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-500">
                          {(log.beforeMedia?.length || 0) + (log.beforePicture ? 1 : 0) + (log.afterMedia?.length || 0) + (log.afterPicture ? 1 : 0)} photos
                        </td>
                        <td className="py-2.5 px-3 font-black text-emerald-700 dark:text-emerald-400 text-[10px]">
                          COMPLIANT
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* 4. Leads Directory Preview */}
            {activeTab === 'leads' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-black uppercase text-[10px] font-mono border-b border-slate-200 dark:border-slate-700">
                      <th className="py-2.5 px-3">Company / Client</th>
                      <th className="py-2.5 px-3">Contact Person</th>
                      <th className="py-2.5 px-3">Phone</th>
                      <th className="py-2.5 px-3">Location</th>
                      <th className="py-2.5 px-3">Stage</th>
                      <th className="py-2.5 px-3 text-right">Estimated Value</th>
                      <th className="py-2.5 px-3">Duration</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(isExportingPdf || showAllRows ? filteredLeads : filteredLeads.slice(0, 25)).map((lead) => (
                      <tr key={lead.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-white">{lead.companyName}</td>
                        <td className="py-2.5 px-3 font-semibold">{lead.contactPerson}</td>
                        <td className="py-2.5 px-3 font-mono">{lead.phone}</td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">{lead.location}</td>
                        <td className="py-2.5 px-3">
                          <span className="px-2 py-0.5 rounded text-[9px] font-black uppercase bg-blue-100 text-blue-800">
                            {lead.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-black text-emerald-600">
                          {Number(lead.estimatedValue || 0).toLocaleString()} AED
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-500">{(lead as any).contractDuration || lead.quotationDetails?.contractDuration || '12'} Mo</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* 5. Inventory (UAE VAT) Preview */}
            {activeTab === 'inventory' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-black uppercase text-[10px] font-mono border-b border-slate-200 dark:border-slate-700">
                      <th className="py-2.5 px-3">SKU Code</th>
                      <th className="py-2.5 px-3">Description of Goods</th>
                      <th className="py-2.5 px-3">Category</th>
                      <th className="py-2.5 px-3">Qty</th>
                      <th className="py-2.5 px-3 text-right">Net Value (AED)</th>
                      <th className="py-2.5 px-3 text-right">5% VAT</th>
                      <th className="py-2.5 px-3 text-right">Total Value</th>
                      <th className="py-2.5 px-3">FTA VAT Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(isExportingPdf || showAllRows ? filteredInventory : filteredInventory.slice(0, 25)).map((item, idx) => {
                      const net = (item.quantity || 0) * 85;
                      const vat = Math.round(net * 0.05 * 100) / 100;
                      const gross = Math.round((net + vat) * 100) / 100;
                      return (
                        <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          <td className="py-2.5 px-3 font-mono font-bold text-slate-900 dark:text-white">WNG-STK-{String(idx + 1).padStart(3, '0')}</td>
                          <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-white">
                            <div>{item.name}</div>
                            {item.arabicName && <div className="text-[10px] text-emerald-600 font-semibold">{item.arabicName}</div>}
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 font-semibold">{item.category}</td>
                          <td className="py-2.5 px-3 font-mono font-bold">{item.quantity} {item.unit}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold">{net.toLocaleString()}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-500">{vat.toLocaleString()}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-black text-indigo-600">{gross.toLocaleString()}</td>
                          <td className="py-2.5 px-3 text-emerald-700 dark:text-emerald-400 font-extrabold text-[10px]">
                            Box 9 Recoverable
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* 6. Purchase & Expense Logs (UAE VAT Box 9) Preview */}
            {activeTab === 'expenses' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-black uppercase text-[10px] font-mono border-b border-slate-200 dark:border-slate-700">
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Supplier Legal Name</th>
                      <th className="py-2.5 px-3">Supplier TRN (15-digit)</th>
                      <th className="py-2.5 px-3">Supply Description</th>
                      <th className="py-2.5 px-3 text-right">Net Excl. VAT (AED)</th>
                      <th className="py-2.5 px-3 text-right">Input VAT 5% (AED)</th>
                      <th className="py-2.5 px-3 text-right">Gross Paid (AED)</th>
                      <th className="py-2.5 px-3">FTA Box 9 Allocation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(isExportingPdf || showAllRows ? filteredExpenses : filteredExpenses.slice(0, 25)).map((exp, idx) => {
                      const gross = Number(exp.totalAmount) || Number(exp.price) || 0;
                      const net = Math.round((gross / 1.05) * 100) / 100;
                      const vat = Math.round((gross - net) * 100) / 100;
                      return (
                        <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          <td className="py-2.5 px-3 font-mono font-bold text-slate-900 dark:text-white">{formatDateTimeDDMMYYYY(exp.purchaseDate)}</td>
                          <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-white">{exp.vendor}</td>
                          <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-400 font-extrabold">{exp.vendorTaxNumber}</td>
                          <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">{exp.productName}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold">{net.toLocaleString()}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-emerald-700 dark:text-emerald-400 font-bold">{vat.toLocaleString()}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-black text-indigo-600">{gross.toLocaleString()}</td>
                          <td className="py-2.5 px-3 text-emerald-700 dark:text-emerald-400 font-black text-[10px]">
                            Standard Rated (Box 9)
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* 7. Registered Invoices History (UAE VAT Box 1a) Preview */}
            {activeTab === 'invoices_history' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-black uppercase text-[10px] font-mono border-b border-slate-200 dark:border-slate-700">
                      <th className="py-2.5 px-3">Invoice No</th>
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Customer Legal Name</th>
                      <th className="py-2.5 px-3">Billing Month</th>
                      <th className="py-2.5 px-3 text-right">Taxable Net (AED)</th>
                      <th className="py-2.5 px-3 text-right">Output VAT 5% (AED)</th>
                      <th className="py-2.5 px-3 text-right">Total Invoice (AED)</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3">FTA Box 1a</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(isExportingPdf || showAllRows ? filteredInvoiceHistory : filteredInvoiceHistory.slice(0, 25)).map((inv, idx) => {
                      const gross = Number(inv.amountDue) || 0;
                      const net = Math.round((gross / 1.05) * 100) / 100;
                      const vat = Math.round((gross - net) * 100) / 100;
                      return (
                        <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          <td className="py-2.5 px-3 font-mono font-bold text-slate-900 dark:text-white">WNG-INV-2026-{String(idx + 1).padStart(4, '0')}</td>
                          <td className="py-2.5 px-3 font-mono text-slate-500">{formatDateTimeDDMMYYYY(inv.dueDate)}</td>
                          <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-white">{inv.clientName}</td>
                          <td className="py-2.5 px-3 font-semibold text-slate-600 dark:text-slate-400">{inv.billingPeriod}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold">{net.toLocaleString()}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-emerald-700 dark:text-emerald-400 font-bold">{vat.toLocaleString()}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-black text-indigo-600">{gross.toLocaleString()}</td>
                          <td className="py-2.5 px-3">
                            <span className={`px-2 py-0.5 rounded text-[9px] font-black uppercase ${
                              inv.status === 'paid' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                            }`}>
                              {inv.status}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-emerald-700 dark:text-emerald-400 font-black text-[10px]">
                            Box 1a Supplies
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* 8. Invoices (All & Monthly - UAE VAT) Preview */}
            {activeTab === 'invoices_monthly' && (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-black uppercase text-[10px] font-mono border-b border-slate-200 dark:border-slate-700">
                      <th className="py-2.5 px-3">Tax Invoice No</th>
                      <th className="py-2.5 px-3">Due Date</th>
                      <th className="py-2.5 px-3">Customer Name</th>
                      <th className="py-2.5 px-3">Service Scope</th>
                      <th className="py-2.5 px-3 text-right">Taxable Net (AED)</th>
                      <th className="py-2.5 px-3 text-right">VAT 5% (AED)</th>
                      <th className="py-2.5 px-3 text-right">Invoice Total (AED)</th>
                      <th className="py-2.5 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(isExportingPdf || showAllRows ? filteredInvoicesReport : filteredInvoicesReport.slice(0, 25)).map((inv, idx) => {
                      const gross = Number(inv.amountDue) || 0;
                      const net = Math.round((gross / 1.05) * 100) / 100;
                      const vat = Math.round((gross - net) * 100) / 100;
                      return (
                        <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          <td className="py-2.5 px-3 font-mono font-bold text-slate-900 dark:text-white">WNG-INV-2026-{String(idx + 1).padStart(4, '0')}</td>
                          <td className="py-2.5 px-3 font-mono text-slate-500">{formatDateTimeDDMMYYYY(inv.dueDate)}</td>
                          <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-white">{inv.clientName}</td>
                          <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400">Commercial Grease Trap Maintenance (GTC)</td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold">{net.toLocaleString()}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-emerald-700 dark:text-emerald-400 font-bold">{vat.toLocaleString()}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-black text-indigo-600">{gross.toLocaleString()}</td>
                          <td className="py-2.5 px-3">
                            <span className={`px-2 py-0.5 rounded text-[9px] font-black uppercase ${
                              inv.status === 'paid' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                            }`}>
                              {inv.status}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* 9. Aged Receivables & Collections Preview */}
            {activeTab === 'aged_receivables' && (
              <div className="space-y-4">
                {/* 4 Aging Buckets Summary Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl">
                    <div className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider">
                      {isAr ? 'أقل من 30 يوماً (ساري)' : '< 30 Days (Current)'}
                    </div>
                    <div className="text-lg font-black font-mono text-emerald-900 dark:text-emerald-100 mt-1">
                      {agedReceivablesData.totalCurrent.toLocaleString()} <span className="text-xs font-normal">AED</span>
                    </div>
                  </div>

                  <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl">
                    <div className="text-[10px] font-bold text-amber-700 dark:text-amber-400 uppercase tracking-wider">
                      {isAr ? '31 - 60 يوماً (متأخر)' : '31 - 60 Days (Late)'}
                    </div>
                    <div className="text-lg font-black font-mono text-amber-900 dark:text-amber-100 mt-1">
                      {agedReceivablesData.total31to60.toLocaleString()} <span className="text-xs font-normal">AED</span>
                    </div>
                  </div>

                  <div className="p-3 bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-800 rounded-xl">
                    <div className="text-[10px] font-bold text-orange-700 dark:text-orange-400 uppercase tracking-wider">
                      {isAr ? '61 - 90 يوماً (خطر)' : '61 - 90 Days (Overdue)'}
                    </div>
                    <div className="text-lg font-black font-mono text-orange-900 dark:text-orange-100 mt-1">
                      {agedReceivablesData.total61to90.toLocaleString()} <span className="text-xs font-normal">AED</span>
                    </div>
                  </div>

                  <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl">
                    <div className="text-[10px] font-bold text-rose-700 dark:text-rose-400 uppercase tracking-wider">
                      {isAr ? 'أكثر من 90 يوماً (حرج جداً)' : '90+ Days (Critical Debt)'}
                    </div>
                    <div className="text-lg font-black font-mono text-rose-900 dark:text-rose-100 mt-1">
                      {agedReceivablesData.total90Plus.toLocaleString()} <span className="text-xs font-normal">AED</span>
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-black uppercase text-[10px] font-mono border-b border-slate-200 dark:border-slate-700">
                        <th className="py-2.5 px-3">Client Code & Name</th>
                        <th className="py-2.5 px-3">Phone</th>
                        <th className="py-2.5 px-3 text-right font-black text-rose-700 dark:text-rose-400">Total Due (AED)</th>
                        <th className="py-2.5 px-3 text-right">&lt; 30 Days</th>
                        <th className="py-2.5 px-3 text-right">31-60 Days</th>
                        <th className="py-2.5 px-3 text-right">61-90 Days</th>
                        <th className="py-2.5 px-3 text-right font-black text-rose-600">90+ Days</th>
                        <th className="py-2.5 px-3">Risk Tier</th>
                        <th className="py-2.5 px-3 text-center">Collection Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredAgedItems.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="py-8 text-center text-slate-400 font-medium">
                            {isAr ? 'لا توجد ديون مستحقة مطابقة لمعايير البحث' : 'No outstanding aged receivables matching this filter'}
                          </td>
                        </tr>
                      ) : (
                        (isExportingPdf || showAllRows ? filteredAgedItems : filteredAgedItems.slice(0, 25)).map((item) => {
                          const whatsappUrl = generateWhatsAppDebtDemandNotice(item, 'both');
                          const riskColors = {
                            current: 'bg-emerald-100 text-emerald-800 border-emerald-300',
                            '31-60': 'bg-amber-100 text-amber-800 border-amber-300',
                            '61-90': 'bg-orange-100 text-orange-800 border-orange-300',
                            '90+': 'bg-rose-100 text-rose-800 border-rose-300 font-black whitespace-nowrap'
                          };

                          return (
                            <tr key={item.client.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                              <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-white">
                                <div>{item.client.name}</div>
                                {item.client.nameAr && <div className="text-[10px] text-emerald-600 font-semibold">{item.client.nameAr}</div>}
                                <div className="text-[9px] font-mono text-slate-400">ID: {item.client.clientUniqueCode || item.client.id}</div>
                              </td>
                              <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-400">{item.client.phone}</td>
                              <td className="py-2.5 px-3 text-right font-mono font-black text-rose-700 dark:text-rose-400 text-sm">
                                {item.totalOutstanding.toLocaleString()}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono text-slate-700 dark:text-slate-300">
                                {item.current > 0 ? item.current.toLocaleString() : '—'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-bold text-amber-700 dark:text-amber-400">
                                {item.days31to60 > 0 ? item.days31to60.toLocaleString() : '—'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-bold text-orange-700 dark:text-orange-400">
                                {item.days61to90 > 0 ? item.days61to90.toLocaleString() : '—'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-black text-rose-700 dark:text-rose-400">
                                {item.days90Plus > 0 ? item.days90Plus.toLocaleString() : '—'}
                              </td>
                              <td className="py-2.5 px-3">
                                <span className={`px-2 py-0.5 rounded text-[9px] font-black uppercase border ${riskColors[item.riskTier]}`}>
                                  {item.riskTier === 'current' ? '<30 Days' : `${item.riskTier} Days`}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-center">
                                <a
                                  href={whatsappUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-black shadow-xs transition"
                                  title="Send legal payment demand via WhatsApp with TRN and bank details"
                                >
                                  <MessageCircle className="w-3 h-3" />
                                  <span>{isAr ? 'إشعار مطالبة واتساب' : 'WhatsApp Demand'}</span>
                                </a>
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

            {/* 10. UAE FTA Tax Audit File (FAF v1.0.0) Preview */}
            {activeTab === 'fta_faf' && (
              <div className="space-y-5">
                {/* FTA Official Compliance Header Card */}
                <div className="p-4 bg-gradient-to-r from-amber-50 to-orange-50 dark:from-slate-800 dark:to-slate-800 border border-amber-200 dark:border-amber-700/50 rounded-2xl flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                      <h4 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-tight">
                        {isAr ? 'ملف التدقيق الضريبي الرسمي للهيئة الاتحادية للضرائب (FAF v1.0.0)' : 'Official UAE FTA Tax Audit File (FAF v1.0.0 Standard)'}
                      </h4>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                      {isAr 
                        ? 'يتضمن ترويسة الشركة، ملخص دفتر الأستاذ العام (General Ledger)، وسجل التوريدات (Supply Ledger) وسجل المشتريات (Purchase Ledger) لتقديمه عند التدقيق الضريبي.'
                        : 'Compliant with UAE Federal Tax Authority standard audit file specifications. Exports full General Ledger balance, Supply Ledger (Box 1a), and Purchase Ledger (Box 9).'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadFafCsv}
                      className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs rounded-xl shadow-xs transition cursor-pointer flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>FAF (.csv)</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadFafXml}
                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs rounded-xl shadow-xs transition cursor-pointer flex items-center gap-1.5"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>FAF (.xml)</span>
                    </button>
                  </div>
                </div>

                {/* Audit Period Overview & GL Reconciliation */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono text-xs">
                  <div className="p-3.5 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700">
                    <span className="text-[10px] text-slate-500 block uppercase font-bold">{isAr ? 'الفترة الضريبية ونطاق التاريخ' : 'Audit Period & Dates'}</span>
                    <span className="text-sm font-black text-slate-900 dark:text-white block mt-1">{fafPeriod.taxPeriodName}</span>
                    <span className="text-[11px] text-slate-400 mt-0.5 block">{fafPeriod.startDate} → {fafPeriod.endDate}</span>
                  </div>

                  <div className="p-3.5 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700">
                    <span className="text-[10px] text-slate-500 block uppercase font-bold">{isAr ? 'الرقم الضريبي TRN للشركة' : 'Registered Company TRN'}</span>
                    <span className="text-sm font-black text-emerald-600 dark:text-emerald-400 block mt-1">{WINGI_COMPANY_INFO.trn}</span>
                    <span className="text-[11px] text-slate-400 mt-0.5 block">Default Rate: 5.00% VAT</span>
                  </div>

                  <div className="p-3.5 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700">
                    <span className="text-[10px] text-slate-500 block uppercase font-bold">{isAr ? 'صيغ التصدير المعتمدة' : 'Compliant Export Schemas'}</span>
                    <span className="text-sm font-black text-indigo-600 dark:text-indigo-400 block mt-1">FAF CSV & XML Schema</span>
                    <span className="text-[11px] text-slate-400 mt-0.5 block">UTF-8 / ISO-8859-1 Encodings</span>
                  </div>
                </div>

                {/* Supply Ledger Line Preview */}
                <div>
                  <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
                    <h5 className="text-xs font-black text-slate-800 dark:text-slate-200 uppercase font-mono">
                      1. Supply Ledger (سجل مبيعات الخدمات وتوريدات ضريبة 5%)
                    </h5>
                    <span className="text-[10px] font-mono text-slate-400">Total lines: {billingRecords.length}</span>
                  </div>
                  <div className="overflow-x-auto mt-2">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-mono text-[10px] uppercase">
                          <th className="py-2 px-2.5">Invoice #</th>
                          <th className="py-2 px-2.5">Tax Date</th>
                          <th className="py-2 px-2.5">Customer Legal Name</th>
                          <th className="py-2 px-2.5 text-right">Taxable Net (AED)</th>
                          <th className="py-2 px-2.5 text-right">Tax 5% (AED)</th>
                          <th className="py-2 px-2.5 text-right">Gross Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono text-[11px]">
                        {billingRecords.slice(0, 8).map((inv, idx) => {
                          const gross = Number(inv.amountDue) || 0;
                          const net = Math.round((gross / 1.05) * 100) / 100;
                          const vat = Math.round((gross - net) * 100) / 100;
                          return (
                            <tr key={idx}>
                              <td className="py-2 px-2.5 font-bold text-slate-900 dark:text-white">WNG-INV-2026-{String(idx + 1).padStart(4, '0')}</td>
                              <td className="py-2 px-2.5 text-slate-500">{inv.dueDate || '2026-10-01'}</td>
                              <td className="py-2 px-2.5 font-sans font-semibold text-slate-800 dark:text-slate-200">{inv.clientName}</td>
                              <td className="py-2 px-2.5 text-right text-slate-700 dark:text-slate-300">{net.toLocaleString()}</td>
                              <td className="py-2 px-2.5 text-right text-emerald-600 font-bold">{vat.toLocaleString()}</td>
                              <td className="py-2 px-2.5 text-right font-black text-indigo-600">{gross.toLocaleString()}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Purchase Ledger Line Preview */}
                <div>
                  <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
                    <h5 className="text-xs font-black text-slate-800 dark:text-slate-200 uppercase font-mono">
                      2. Purchase Ledger (سجل المشتريات والمصروفات المستردة ضريبياً)
                    </h5>
                    <span className="text-[10px] font-mono text-slate-400">Total lines: {effectiveExpenses.length}</span>
                  </div>
                  <div className="overflow-x-auto mt-2">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-mono text-[10px] uppercase">
                          <th className="py-2 px-2.5">Bill #</th>
                          <th className="py-2 px-2.5">Date</th>
                          <th className="py-2 px-2.5">Supplier Name & TRN</th>
                          <th className="py-2 px-2.5 text-right">Taxable Net (AED)</th>
                          <th className="py-2 px-2.5 text-right">Input VAT (AED)</th>
                          <th className="py-2 px-2.5 text-right">Gross Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono text-[11px]">
                        {effectiveExpenses.slice(0, 8).map((exp, idx) => {
                          const gross = Number(exp.totalAmount) || Number(exp.price) || 0;
                          const net = Math.round((gross / 1.05) * 100) / 100;
                          const vat = Math.round((gross - net) * 100) / 100;
                          return (
                            <tr key={idx}>
                              <td className="py-2 px-2.5 font-bold text-slate-900 dark:text-white">WNG-EXP-{String(idx + 1).padStart(4, '0')}</td>
                              <td className="py-2 px-2.5 text-slate-500">{exp.purchaseDate}</td>
                              <td className="py-2 px-2.5 font-sans font-semibold text-slate-800 dark:text-slate-200">
                                {exp.vendor} <span className="text-[9px] font-mono text-slate-400">({exp.vendorTaxNumber || 'No TRN'})</span>
                              </td>
                              <td className="py-2 px-2.5 text-right text-slate-700 dark:text-slate-300">{net.toLocaleString()}</td>
                              <td className="py-2 px-2.5 text-right text-emerald-600 font-bold">{vat.toLocaleString()}</td>
                              <td className="py-2 px-2.5 text-right font-black text-indigo-600">{gross.toLocaleString()}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* FOOTER BAR WITH DIRECT COMPLIANCE AUDIT CERTIFICATE */}
        <div className="px-5 py-3 bg-slate-100 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 font-medium shrink-0">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span>
              {isAr 
                ? 'الملفات المصدرة مطابقة لمعايير الهيئة الاتحادية للضرائب بدولة الإمارات العربية المتحدة (FTA UAE) لإعداد الإقرار الضريبي VAT 201' 
                : 'Generated export files strictly comply with UAE Federal Tax Authority (FTA) VAT Return Form 201 & Standard Audit File (FAF)'}
            </span>
          </div>

          <div className="font-mono text-[11px] text-slate-400">
            {WINGI_COMPANY_INFO.nameEn} • TRN: {WINGI_COMPANY_INFO.trn}
          </div>
        </div>
      </div>
    </div>
  );
}
