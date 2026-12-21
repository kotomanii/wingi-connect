import React, { useState } from 'react';
import LiquidGlassSearch from './LiquidGlassSearch';
import { Client, CleaningFrequency, ServiceType, ContractStatus, ServiceLog, BillingRecord, UserProfile } from '../types';
import { Search, Phone, MapPin, Calendar, Clock, Edit3, Trash2, Filter, AlertCircle, Sparkles, Check, Info, FileText, MessageSquare, LayoutGrid, Grid, List, Building, Link as LinkIcon, Copy, ExternalLink, ShieldCheck, FolderOpen, Lock, Key, FileSpreadsheet } from 'lucide-react';
import { getActualMostRecentVisit } from '../utils/visitHistory';
import { formatDateDDMMYYYY } from '../utils/dateFormat';
import { useLanguage } from '../utils/LanguageContext';
import { canViewFinancials } from '../utils/roleUtils';
import { generateSecurePortalUrl, generateSecureFranchiseUrl } from '../utils/portalAuth';
import WingiLoader from './WingiLoader';
import ClientProfileModal from './ClientProfileModal';
import WingiLogo from './WingiLogo';
import ClientBalanceBar from './ClientBalanceBar';
import RecordUpfrontPaymentModal from './RecordUpfrontPaymentModal';
import { requestPasswordDeletion } from '../utils/passwordConfirmService';
import SaveActionButton from './SaveActionButton';
import { showAppToast, markSaveActionFailure } from '../utils/appToast';

interface ClientListProps {
  clients: Client[];
  serviceLogs?: ServiceLog[];
  billingRecords?: BillingRecord[];
  currentUser?: UserProfile;
  onEdit: (client: Client) => void;
  onDelete: (clientId: string) => Promise<void>;
  isLoading: boolean;
  userRole?: string;
  onSendWhatsApp?: (client: Client, preselectedTemplate?: 'service_completed' | 'service_scheduled' | 'onboarding' | 'payment_reminder' | 'portal_instructions' | 'portal_direct_link' | 'feedback_request' | 'compliance_alert' | 'custom') => void;
  initialViewMode?: 'detailed' | 'grid' | 'list' | 'a7_cards';
  canExportReports?: boolean;
}

export default function ClientList({ clients, serviceLogs = [], billingRecords = [], currentUser, onEdit, onDelete, isLoading, userRole = 'owner', onSendWhatsApp, initialViewMode = 'list', canExportReports = false }: ClientListProps) {
  const { language } = useLanguage();
  const isAr = language === 'ar';

  const [searchTerm, setSearchTerm] = useState('');
  const [filterService, setFilterService] = useState<string>('all');
  const [filterFrequency, setFilterFrequency] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [filterTiming, setFilterTiming] = useState<string>('all');
  const [sortBy, setSortBy] = useState<string>('name-asc');
  const [viewMode, setViewMode] = useState<'detailed' | 'grid' | 'list' | 'a7_cards'>(initialViewMode);
  const [upfrontModalClient, setUpfrontModalClient] = useState<Client | null>(null);

  React.useEffect(() => {
    if (initialViewMode) {
      setViewMode(initialViewMode);
    }
  }, [initialViewMode]);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [clientToDelete, setClientToDelete] = useState<{ id: string; name: string } | null>(null);
  const [copiedClientId, setCopiedClientId] = useState<string | null>(null);
  const [selectedProfileClient, setSelectedProfileClient] = useState<Client | null>(null);

  const handleCopySecureLink = (clientId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const client = clients.find(c => c.id === clientId);
    if (!client) return;
    const url = generateSecurePortalUrl(client);
    navigator.clipboard.writeText(url).then(() => {
      setCopiedClientId(clientId);
      setTimeout(() => setCopiedClientId(null), 2500);
    }).catch(() => {});
  };

  const handlePrintA7Sheet = () => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      window.print();
      return;
    }
    const cardsHtml = sortedClients.map(client => {
      const qrTargetUrl = 'https://wingico.com';
      const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=120x120&data=${encodeURIComponent(qrTargetUrl)}`;
      return `
        <div class="a7-card">
          <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1.5px solid #0f172a; padding-bottom:6px; margin-bottom:8px;">
            <div style="display:flex; align-items:center; gap:6px;">
              <img src="/assets/aistudio/regenerated_image_1784377830483-removebg-preview_6ac093be.png" alt="Wingi Logo" style="width:26px; height:26px; object-fit:contain; background:transparent;" />
              <div>
                <h4 style="font-size:11px; font-weight:900; color:#0f172a; margin:0; text-transform:uppercase;">WINGI L.L.C</h4>
                <p style="font-size:7px; color:#4f46e5; font-weight:800; margin:0; text-transform:uppercase;">Grease Traps Cleaning Sector (GTC)</p>
              </div>
            </div>
            <div style="font-size:9px; font-mono; background:#e0e7ff; color:#3730a3; padding:2px 6px; border-radius:4px; font-weight:900;">ID: ${client.id}</div>
          </div>
          <div style="display:flex; gap:10px; align-items:center;">
            <div style="flex:1;">
              <h3 style="font-size:12px; font-weight:900; color:#1e293b; margin:0 0 2px 0; line-height:1.2;">${client.name}</h3>
              ${client.nameAr ? `<p style="font-size:10px; color:#047857; font-weight:800; margin:0 0 4px 0;">${client.nameAr}</p>` : ''}
              <div style="font-size:9px; color:#334155; margin-bottom:3px;"><strong>Sector:</strong> ${client.serviceType || 'GTC Sector'}</div>
              <div style="font-size:10px; font-mono; background:#f1f5f9; color:#0f172a; padding:3px 8px; border-radius:6px; display:inline-block; border:1px solid #cbd5e1; font-weight:bold;">
                Passcode: <strong>${client.passcode || '1111'}</strong>
              </div>
            </div>
            <div style="text-align:center;">
              <img src="${qrUrl}" alt="QR Code" style="width:70px; height:70px; border-radius:6px; border:1px solid #cbd5e1;" />
              <div style="font-size:7px; color:#4338ca; font-weight:bold; margin-top:2px;">wingico.com</div>
            </div>
          </div>
          <div style="border-top:1px dashed #cbd5e1; padding-top:4px; margin-top:6px; text-align:center; font-size:7px; color:#475569; font-weight:600; display:flex; justify-content:space-between; align-items:center;">
            <span>🌐 wingico.com</span>
            <span>Official Client Access Card • GTC Sector</span>
            <span>📞 +971 54 305 6752</span>
          </div>
        </div>
      `;
    }).join('');

    printWindow.document.write(`
      <!DOCTYPE html>
      <html lang="${language}">
        <head>
          <meta charset="utf-8" />
          <title>Wingi Client Credential A7 Cards A4 Sheet</title>
          <style>
            @page { size: A4 portrait; margin: 10mm; }
            body { font-family: system-ui, sans-serif; background: white; color: #1e293b; margin: 0; padding: 0; }
            .a4-grid { display: grid; grid-template-columns: repeat(2, 1fr); grid-auto-rows: 64mm; gap: 6mm; }
            .a7-card { border: 1.5px dashed #475569; border-radius: 10px; padding: 10px; background: #ffffff; display: flex; flex-direction: column; justify-content: space-between; box-sizing: border-box; page-break-inside: avoid; break-inside: avoid; }
            @media print {
              .no-print { display: none !important; }
            }
          </style>
        </head>
        <body>
          <div class="no-print" style="padding:15px; background:#0f172a; color:white; border-bottom:1px solid #1e293b; display:flex; justify-content:space-between; align-items:center; margin-bottom:15px; border-radius:12px; gap:10px; flex-wrap:wrap;">
            <div style="display:flex; align-items:center; gap:8px;">
              <button onclick="if(window.history.length > 1){window.history.back();}else{window.close();}" style="padding:7px 14px; background:#334155; color:white; border:none; border-radius:8px; font-weight:bold; font-size:12px; cursor:pointer;">
                ← Back / رجوع
              </button>
              <button onclick="window.close()" style="padding:7px 14px; background:#e11d48; color:white; border:none; border-radius:8px; font-weight:bold; font-size:12px; cursor:pointer;">
                ✕ Close Document / إغلاق المستند
              </button>
            </div>
            <span style="font-weight:bold; font-size:13px;">Wingi A7 Credential Cards A4 Printable Sheet (${sortedClients.length} Cards)</span>
            <button onclick="window.print()" style="padding:8px 18px; background:#10b981; color:#022c22; border:none; border-radius:8px; font-weight:900; font-size:12px; cursor:pointer;">🖨️ Print A4 Sheet Now</button>
          </div>
          <div class="a4-grid">
            ${cardsHtml}
          </div>
          <!-- Floating Sticky Close Button -->
          <div class="no-print" style="position:fixed; bottom:24px; right:24px; z-index:9999;">
            <button onclick="window.close()" style="background:rgba(15,23,42,0.92); color:white; border:1px solid #475569; padding:12px 20px; border-radius:16px; font-weight:900; font-size:12px; cursor:pointer; box-shadow:0 10px 25px -5px rgba(0,0,0,0.5);">
              ✕ Close Document / إغلاق المستند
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
    printWindow.document.close();
    printWindow.focus();
  };

  // Helper to color statuses
  const getStatusBadge = (status: ContractStatus) => {
    switch (status) {
      case 'active':
        return 'bg-emerald-50 text-emerald-700 border-emerald-100';
      case 'suspended':
        return 'bg-amber-50 text-amber-700 border-amber-100';
      case 'expired':
        return 'bg-rose-50 text-rose-700 border-rose-100';
      case 'completed':
        return 'bg-slate-50 text-slate-700 border-slate-100';
      default:
        return 'bg-slate-50 text-slate-700 border-slate-100';
    }
  };

  const getServiceLabel = (srv: ServiceType) => {
    switch (srv) {
      case 'GTC': return isAr ? 'تصفية مصيدة الشحوم (GTC)' : 'GTC';
      case 'GTC & MAINTENANCE': return isAr ? 'GTC والصيانة العامة' : 'GTC & Maintenance';
      case 'GTC & DRAINAIGE MAINTENANCE': return isAr ? 'GTC وصيانة الصرف الصحي' : 'GTC & Drainage Maintenance';
      case 'DRAINAIGE MAINTENANCE': return isAr ? 'صيانة شبكات الصرف الصحي' : 'Drainage Maintenance';
      case 'MAINTENANCE': return isAr ? 'صيانة وقائية' : 'Maintenance';
      default: return srv;
    }
  };

  const getFrequencyLabel = (freq: CleaningFrequency | string) => {
    const num = parseInt(String(freq), 10);
    if (!isNaN(num)) {
      return `${num}/month`;
    }
    return freq;
  };

  // Helper to calculate contract status alerts
  const getContractHealth = (endDateStr: string, status: ContractStatus) => {
    if (status !== 'active') return null;

    const today = new Date();
    today.setHours(0,0,0,0);
    const end = new Date(endDateStr);
    end.setHours(0,0,0,0);

    const diffTime = end.getTime() - today.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays < 0) {
      return { label: isAr ? 'منتهي / يتطلب تجديد' : 'Overdue / Expired', color: 'text-rose-600 bg-rose-50 border-rose-100 font-semibold' };
    } else if (diffDays === 0) {
      return { label: isAr ? 'ينتهي اليوم' : 'Ends Today', color: 'text-amber-600 bg-amber-50 border-amber-100 font-semibold whitespace-nowrap' };
    } else if (diffDays <= 14) {
      return { label: isAr ? `التجديد خلال ${diffDays} أيام` : `Renew in ${diffDays}d`, color: 'text-amber-600 bg-amber-50 border-amber-100 font-medium' };
    }
    return null;
  };

  // Filter and sort clients with memoization for fast mobile rendering
  const sortedClients = React.useMemo(() => {
    const term = searchTerm.toLowerCase();
    const filtered = clients.filter((client) => {
      const matchesSearch =
        client.name.toLowerCase().includes(term) ||
        (client.nameAr && client.nameAr.toLowerCase().includes(term)) ||
        client.phone.includes(searchTerm) ||
        (client.additionalPhones && client.additionalPhones.some(p => p.includes(searchTerm))) ||
        client.location.toLowerCase().includes(term) ||
        (client.branchName && client.branchName.toLowerCase().includes(term)) ||
        (client.franchiseName && client.franchiseName.toLowerCase().includes(term));

      const matchesService = filterService === 'all' || client.serviceType === filterService;
      const matchesFrequency = filterFrequency === 'all' || client.frequency === filterFrequency;
      const matchesStatus = filterStatus === 'all' || client.status === filterStatus;
      const matchesTiming = 
        filterTiming === 'all' ||
        (filterTiming === 'prepaid' && (client.paymentTiming === 'prepaid' || Boolean(client.isPrepaidUpfront))) ||
        (filterTiming === 'postpaid' && client.paymentTiming === 'postpaid');

      return matchesSearch && matchesService && matchesFrequency && matchesStatus && matchesTiming;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'name-asc') {
        return a.name.localeCompare(b.name);
      } else if (sortBy === 'name-desc') {
        return b.name.localeCompare(a.name);
      } else if (sortBy === 'start-newest') {
        const timeB = b.startDate ? new Date(b.startDate).getTime() : 0;
        const timeA = a.startDate ? new Date(a.startDate).getTime() : 0;
        return timeB - timeA;
      } else if (sortBy === 'end-soonest') {
        const timeA = a.endDate ? new Date(a.endDate).getTime() : Infinity;
        const timeB = b.endDate ? new Date(b.endDate).getTime() : Infinity;
        return timeA - timeB;
      } else if (sortBy === 'price-desc') {
        return b.pricePerClean - a.pricePerClean;
      }
      return 0;
    });
  }, [clients, searchTerm, filterService, filterFrequency, filterStatus, filterTiming, sortBy]);

  const canEditOrDelete = ['owner', 'manager', 'sales', 'it', 'admin'].includes((userRole || '').toLowerCase());

  const handleDeleteConfirm = async (id: string, name?: string) => {
    const clientObj = clients.find(c => c.id === id);
    const label = name || clientObj?.name || 'this client';
    const actor: UserProfile = currentUser || {
      id: 'auth_usr',
      name: 'Staff Member',
      email: '',
      avatarColor: 'bg-indigo-600',
      role: (userRole as any) || 'owner'
    };

    const confirmed = await requestPasswordDeletion({
      currentUser: actor,
      actionType: 'CLIENT_DELETE',
      entityType: 'client',
      entityId: id,
      entityLabel: label,
      changeSummary: `Permanently deleted client account "${label}" (ID: ${id})`,
      beforeSnapshot: clientObj || { id, name: label }
    });
    if (!confirmed) {
      markSaveActionFailure();
      return false;
    }

    setDeletingId(id);
    try {
      await onDelete(id);
      showAppToast(isAr ? 'تم حذف العميل بنجاح.' : 'Client deleted successfully.', 'success');
      setDeletingId(null);
      await new Promise((r) => setTimeout(r, 600));
      setClientToDelete(null);
      return true;
    } catch (err) {
      console.error('Delete error:', err);
      markSaveActionFailure();
      return false;
    } finally {
      setDeletingId(null);
    }
  };

  const handleExecuteDelete = async () => {
    if (!clientToDelete) return;
    const target = clientToDelete;
    await handleDeleteConfirm(target.id, target.name);
  };

  return (
    <div id="client-list-section" className="space-y-6">
      {/* Search & Filter bar holding layout (Bento Controller Block) */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-800 p-3.5 sm:p-5 space-y-3.5 sm:space-y-4 overflow-hidden">
        {/* Top bar: Client Count + View Mode Switcher + Expandable Search */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          {/* Client count badge */}
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-500 font-mono">CLIENTS</span>
            <span className="text-xs font-mono font-bold bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 px-2.5 py-0.5 rounded-lg border border-indigo-100 dark:border-indigo-900/50 whitespace-nowrap tabular-nums">
              {sortedClients.length} {sortedClients.length === 1 ? 'Record' : 'Records'}
            </span>
          </div>

          <div className="flex items-center gap-2 ml-auto max-w-full">
            {/* View Mode Toggle Switch */}
            <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200/80 dark:border-slate-700 shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('detailed')}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer select-none ${
                  viewMode === 'detailed'
                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs border border-slate-200 dark:border-slate-700'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
                title="Detailed Cards View"
                aria-label="Detailed Cards View"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Detailed</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer select-none ${
                  viewMode === 'grid'
                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs border border-slate-200 dark:border-slate-700'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
                title="Compact Grid View"
                aria-label="Compact Grid View"
              >
                <Grid className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Grid</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer select-none ${
                  viewMode === 'list'
                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs border border-slate-200 dark:border-slate-700'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
                title="Structured List Table View"
                aria-label="Structured List Table View"
              >
                <List className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">List Table</span>
              </button>
            </div>

            {/* Expandable Liquid Glass Search */}
            <div className="flex items-center justify-end shrink-0 max-w-full">
              <LiquidGlassSearch
                inputId="list-search-input"
                value={searchTerm}
                onChange={setSearchTerm}
                language={isAr ? 'ar' : 'en'}
                expandedWidthClass="w-[min(320px,calc(100vw-3.5rem))] sm:w-[300px] md:w-[360px]"
                align="end"
                ariaLabel="Search clients"
              />
            </div>
          </div>
        </div>

        {/* Grid of Dropdown filters (mobile-first, zero horizontal overflow) */}
        <div className="grid grid-cols-1 min-[380px]:grid-cols-2 lg:grid-cols-5 gap-2 sm:gap-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800">
          {/* Filter Service Type */}
          <div className="flex items-center min-w-0 w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 sm:px-3 py-2 focus-within:ring-2 focus-within:ring-indigo-600/15 focus-within:border-indigo-600 transition">
            <span className="text-[10px] text-slate-400 dark:text-slate-500 font-bold uppercase tracking-wider mr-1.5 whitespace-nowrap hidden xl:inline shrink-0">Service:</span>
            <select
              id="filter-service-select"
              className="w-full min-w-0 bg-transparent text-xs font-semibold text-slate-700 dark:text-slate-100 outline-none cursor-pointer truncate"
              value={filterService}
              onChange={(e) => setFilterService(e.target.value)}
            >
              <option value="all" className="text-slate-900">All Services</option>
              <option value="GTC" className="text-slate-900">GTC</option>
              <option value="GTC & MAINTENANCE" className="text-slate-900">GTC & Maintenance</option>
              <option value="GTC & DRAINAIGE MAINTENANCE" className="text-slate-900">GTC & Drainage Maintenance</option>
              <option value="DRAINAIGE MAINTENANCE" className="text-slate-900">Drainage Maintenance</option>
              <option value="MAINTENANCE" className="text-slate-900">Maintenance</option>
            </select>
          </div>

          {/* Filter Frequency */}
          <div className="flex items-center min-w-0 w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 sm:px-3 py-2 focus-within:ring-2 focus-within:ring-indigo-600/15 focus-within:border-indigo-600 transition">
            <span className="text-[10px] text-slate-400 dark:text-slate-500 font-bold uppercase tracking-wider mr-1.5 whitespace-nowrap hidden xl:inline shrink-0">Freq:</span>
            <select
              id="filter-frequency-select"
              className="w-full min-w-0 bg-transparent text-xs font-semibold text-slate-700 dark:text-slate-100 outline-none cursor-pointer truncate"
              value={filterFrequency}
              onChange={(e) => setFilterFrequency(e.target.value)}
            >
              <option value="all" className="text-slate-900">All Frequencies</option>
              <option value="1" className="text-slate-900">1 Clean/Month</option>
              <option value="2" className="text-slate-900">2 Cleans/Month</option>
              <option value="3" className="text-slate-900">3 Cleans/Month</option>
              <option value="4" className="text-slate-900">4 Cleans/Month</option>
              <option value="5" className="text-slate-900">5 Cleans/Month</option>
              <option value="6" className="text-slate-900">6 Cleans/Month</option>
              <option value="7" className="text-slate-900">7 Cleans/Month</option>
              <option value="8" className="text-slate-900">8 Cleans/Month</option>
              <option value="9" className="text-slate-900">9 Cleans/Month</option>
              <option value="10" className="text-slate-900">10 Cleans/Month</option>
            </select>
          </div>

          {/* Filter Status */}
          <div className="flex items-center min-w-0 w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 sm:px-3 py-2 focus-within:ring-2 focus-within:ring-indigo-600/15 focus-within:border-indigo-600 transition">
            <span className="text-[10px] text-slate-400 dark:text-slate-500 font-bold uppercase tracking-wider mr-1.5 whitespace-nowrap hidden xl:inline shrink-0">Status:</span>
            <select
              id="filter-status-select"
              className="w-full min-w-0 bg-transparent text-xs font-semibold text-slate-700 dark:text-slate-100 outline-none cursor-pointer truncate"
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
            >
              <option value="all" className="text-slate-900">All Statuses</option>
              <option value="active" className="text-slate-900">Active</option>
              <option value="suspended" className="text-slate-900">Suspended</option>
              <option value="expired" className="text-slate-900">Expired</option>
              <option value="completed" className="text-slate-900">Completed</option>
            </select>
          </div>

          {/* Filter Payment Timing (Prepaid vs Postpaid) */}
          <div className="flex items-center min-w-0 w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 sm:px-3 py-2 focus-within:ring-2 focus-within:ring-indigo-600/15 focus-within:border-indigo-600 transition">
            <span className="text-[10px] text-slate-400 dark:text-slate-500 font-bold uppercase tracking-wider mr-1.5 whitespace-nowrap hidden xl:inline shrink-0">Mode:</span>
            <select
              id="filter-timing-select"
              className="w-full min-w-0 bg-transparent text-xs font-semibold text-slate-700 dark:text-slate-100 outline-none cursor-pointer truncate"
              value={filterTiming}
              onChange={(e) => setFilterTiming(e.target.value)}
            >
              <option value="all" className="text-slate-900">All Modes (مسبق + آجل)</option>
              <option value="prepaid" className="text-slate-900">Prepaid Only (دفع مسبق)</option>
              <option value="postpaid" className="text-slate-900">Postpaid Only (دفع آجل)</option>
            </select>
          </div>

          {/* Sort Order */}
          <div className="flex items-center min-w-0 w-full min-[380px]:col-span-2 lg:col-span-1 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 sm:px-3 py-2 focus-within:ring-2 focus-within:ring-indigo-600/15 focus-within:border-indigo-600 transition">
            <span className="text-[10px] text-slate-400 dark:text-slate-500 font-bold uppercase tracking-wider mr-1.5 whitespace-nowrap hidden xl:inline shrink-0">Sort:</span>
            <select
              id="sort-by-select"
              className="w-full min-w-0 bg-transparent text-xs font-semibold text-slate-700 dark:text-slate-100 outline-none cursor-pointer truncate"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
            >
              <option value="name-asc" className="text-slate-900">Name (A-Z)</option>
              <option value="name-desc" className="text-slate-900">Name (Z-A)</option>
              <option value="start-newest" className="text-slate-900">Start Date (Newest)</option>
              <option value="end-soonest" className="text-slate-900">Contract Expiry (Soonest)</option>
              {canViewFinancials(userRole) && <option value="price-desc" className="text-slate-900">Value (Highest)</option>}
            </select>
          </div>
        </div>
      </div>

      {/* Main clients list display */}
      {isLoading ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 shadow-sm">
          <WingiLoader fullScreen={false} size="md" />
        </div>
      ) : sortedClients.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-16 text-center shadow-sm">
          <div className="bg-slate-50 text-slate-400 rounded-2xl p-4 w-16 h-16 flex items-center justify-center mx-auto mb-4 border border-slate-200">
            <Filter className="w-8 h-8" />
          </div>
          <h3 className="text-sm font-bold uppercase tracking-widest text-slate-800">No matching clients found</h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto mt-2 leading-relaxed">
            {clients.length === 0
              ? "Your client database is currently empty. Click 'Add New Client' to register your first contract client details!"
              : "Try adjusting or clearing your filters, edit search term, or modify sort orders to locate client records."}
          </p>
        </div>
      ) : viewMode === 'a7_cards' ? (
        /* A7 CREDENTIAL CARDS A4 SHEET VIEW */
        <div className="space-y-6">
          <div className="bg-indigo-900 text-white p-6 rounded-2xl flex flex-col sm:flex-row justify-between items-center gap-4 shadow-xl">
            <div>
              <h3 className="text-lg font-black uppercase tracking-wider">
                {isAr ? 'لوحة طباعة بطاقات A7 لبيانات دخول العملاء (ورقة A4)' : 'A7 Client Credential Cards Printable A4 Sheet'}
              </h3>
              <p className="text-xs text-indigo-200 mt-1">
                {isAr 
                  ? 'كل بطاقة A7 تحتوي على اسم الشركة، اسم العميل، قطاع مصائد الدهون (GTC)، بيانات الدخول (رقم العميل ورمز المرور)، ورمز الاستجابة السريعة (QR) لموقع wingico.com.'
                  : 'Each A7 card contains company info, client name, GTC sector, login credentials (ID & Passcode), and direct wingico.com QR code.'}
              </p>
            </div>
            <button
              type="button"
              onClick={handlePrintA7Sheet}
              className="px-6 py-3 bg-white hover:bg-indigo-50 text-indigo-900 rounded-xl font-black text-xs uppercase tracking-wider shadow-lg transition flex items-center gap-2 cursor-pointer shrink-0"
            >
              <Key className="w-4 h-4 text-indigo-600" />
              <span>{isAr ? 'طباعة ورقة A4 للبطاقات' : 'Print A4 Card Sheet'}</span>
            </button>
          </div>

          <div id="a7-cards-print-area" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 gap-4">
            {sortedClients.map(client => {
              const qrTargetUrl = 'https://wingico.com';
              const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=120x120&data=${encodeURIComponent(qrTargetUrl)}`;
              return (
                <div key={client.id} className="bg-white border-2 border-dashed border-slate-300 rounded-2xl p-5 shadow-sm flex flex-col justify-between space-y-4 hover:border-indigo-400 transition">
                  <div className="flex justify-between items-center border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2.5">
                      <WingiLogo size="xs" showTagline={false} isLink={false} className="shrink-0" />
                      <div>
                        <h4 className="text-[11px] font-black text-slate-900 uppercase tracking-tight">WINGI L.L.C</h4>
                        <p className="text-[9px] font-bold text-indigo-600 uppercase">Grease Traps Cleaning Sector (GTC)</p>
                      </div>
                    </div>
                    <span className="text-[10px] font-mono font-bold bg-slate-100 px-2 py-1 rounded-lg text-slate-700">#{client.id}</span>
                  </div>

                  <div className="flex items-center gap-4">
                    <div className="flex-1 space-y-1.5">
                      <div>
                        <h3 className="text-sm font-extrabold text-slate-900 leading-tight">{client.name}</h3>
                        {client.nameAr && (
                          <p className="text-xs font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 inline-block mt-0.5">
                            {client.nameAr}
                          </p>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-600">
                        <span className="font-semibold">{isAr ? 'القطاع:' : 'Service:'}</span> {client.serviceType || 'GTC Sector'}
                      </div>
                      <div className="inline-flex items-center gap-2 px-2.5 py-1 bg-indigo-50 border border-indigo-200 rounded-lg text-[11px] font-mono text-indigo-900 font-bold">
                        <span>PIN: {client.passcode || '1111'}</span>
                      </div>
                    </div>
                    <div className="shrink-0 text-center">
                      <img src={qrUrl} alt="QR Code" className="w-20 h-20 rounded-xl border border-slate-200 shadow-xs" />
                      <span className="text-[8px] font-mono font-bold text-indigo-600 block mt-1">wingico.com</span>
                    </div>
                  </div>

                  <div className="border-t border-slate-100 pt-2 text-[9px] text-slate-500 flex justify-between items-center font-mono">
                    <span className="text-emerald-700 font-bold">🌐 https://wingico.com</span>
                    <span>📞 +971 54 305 6752</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : viewMode === 'detailed' ? (
        /* 1. DETAILED CARDS VIEW (Original Expanded) */
        <div id="clients-detailed-container" className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {sortedClients.map((client) => {
            const health = client.endDate ? getContractHealth(client.endDate, client.status) : null;
            return (
              <div
                key={client.id}
                id={`client-card-${client.id}`}
                className="bg-white rounded-2xl border border-slate-200 hover:border-indigo-300/80 shadow-sm hover:shadow-xl hover:-translate-y-1.5 transform transition-all duration-300 p-6 flex flex-col justify-between group"
              >
                {/* Card Header information */}
                <div className="space-y-4">
                  <div className="flex justify-between items-start">
                    <div>
                      <h3 className="text-md font-bold text-slate-900 tracking-tight leading-snug">
                        {client.name}
                      </h3>
                      {client.nameAr && (
                        <p className="text-xs font-bold text-emerald-800 bg-emerald-50/80 px-2 py-0.5 rounded-md border border-emerald-200/60 inline-block mt-1">
                          {client.nameAr}
                        </p>
                      )}
                      {health && (
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border mt-2 ${health.color}`}>
                          <AlertCircle className="w-3 h-3" />
                          {health.label}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-col items-end gap-1.5">
                      <span className={`px-2.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border ${getStatusBadge(client.status)}`}>
                        {client.status}
                      </span>
                      {client.contractIsAlreadySigned === false && !client.contractClientSignature && (
                        <span className="px-2 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wider border bg-amber-50 text-amber-800 border-amber-200 whitespace-nowrap">
                          {isAr ? 'بانتظار توقيع البوابة' : 'Needs E-Sign'}
                        </span>
                      )}
                      <span className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">
                        {client.duration} Term
                      </span>
                    </div>
                  </div>

                  {/* Direct Secure Portal Access Link for Employees */}
                  <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-3 space-y-2 w-full">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 text-indigo-950 font-bold text-[10.5px] uppercase tracking-wider font-mono">
                        <LinkIcon className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                        <span>{client.isFranchise ? 'Branch Direct Link (Branch Manager):' : 'Client Secure Portal Link (Zero Login):'}</span>
                      </div>
                      <span className="text-[9.5px] font-bold text-emerald-700 bg-emerald-100/90 px-2 py-0.5 rounded-full border border-emerald-200 shrink-0">
                        Direct Access
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        readOnly
                        value={generateSecurePortalUrl(client) || (typeof window !== 'undefined' ? `${window.location.origin}/?portal=1&client=${encodeURIComponent(client.id || '')}` : `https://wingico.com/?portal=1&client=${encodeURIComponent(client.id || '')}`)}
                        className="flex-1 bg-white border border-indigo-200 rounded-lg px-2.5 py-1 text-[11px] font-mono text-slate-700 font-medium select-all truncate outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={(e) => handleCopySecureLink(client.id!, e)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1 shrink-0 cursor-pointer shadow-xs ${
                          copiedClientId === client.id
                            ? 'bg-emerald-600 text-white'
                            : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                        }`}
                        title="Copy Secure Client Link"
                      >
                        {copiedClientId === client.id ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Copied!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy Link</span>
                          </>
                        )}
                      </button>
                      <a
                        href={generateSecurePortalUrl(client) || `/?portal=1&client=${encodeURIComponent(client.id || '')}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-1.5 bg-white text-indigo-600 hover:bg-indigo-50 border border-indigo-200 rounded-lg text-xs font-bold transition flex items-center justify-center shrink-0"
                        title="Open Client Portal in New Tab"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                      {onSendWhatsApp && (
                        <button
                          type="button"
                          onClick={() => onSendWhatsApp(client, 'portal_direct_link')}
                          className="px-2 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition flex items-center gap-1 shrink-0 cursor-pointer shadow-xs"
                          title="Send Direct Link to Client via WhatsApp"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">WhatsApp</span>
                        </button>
                      )}
                    </div>

                    {/* For franchise clients, also provide Franchise Owner HQ Link */}
                    {client.isFranchise && (() => {
                      const franchiseHqUrl = generateSecureFranchiseUrl(client);
                      const relativeFranchiseHqUrl = franchiseHqUrl.replace(/^https?:\/\/[^/]+/, '') || `/?portal=1&franchise=${encodeURIComponent(client.franchiseId || client.franchiseName || '')}`;
                      return (
                      <div className="pt-1 border-t border-indigo-100 mt-2 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-purple-900 font-mono flex items-center gap-1">
                            <Sparkles className="w-3 h-3 text-purple-600" />
                            <span>Franchise Owner HQ Link (All Branches):</span>
                          </span>
                          <span className="text-[9px] font-bold text-purple-700 bg-purple-100 px-1.5 py-0.5 rounded border border-purple-200">
                            Owner Portal
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            readOnly
                            value={franchiseHqUrl}
                            className="flex-1 bg-white border border-purple-200 rounded-lg px-2.5 py-1 text-[11px] font-mono text-slate-700 font-medium select-all truncate outline-none focus:ring-1 focus:ring-purple-500"
                          />
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              navigator.clipboard.writeText(franchiseHqUrl);
                              setCopiedClientId(`f_${client.id}`);
                              setTimeout(() => setCopiedClientId(null), 2500);
                            }}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1 shrink-0 cursor-pointer shadow-xs ${
                              copiedClientId === `f_${client.id}`
                                ? 'bg-emerald-600 text-white'
                                : 'bg-purple-700 hover:bg-purple-800 text-white'
                            }`}
                            title="Copy Franchise Owner HQ Link"
                          >
                            {copiedClientId === `f_${client.id}` ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>Copied!</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy HQ Link</span>
                              </>
                            )}
                          </button>
                          <a
                            href={relativeFranchiseHqUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1.5 bg-white text-purple-600 hover:bg-purple-50 border border-purple-200 rounded-lg text-xs font-bold transition flex items-center justify-center shrink-0"
                            title="Open Franchise HQ Portal in New Tab"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </div>
                      );
                    })()}
                  </div>

                  {/* Portal ID & Passcode Reference */}
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs bg-indigo-50/40 border border-indigo-200 rounded-xl px-3 py-1.5 w-full">
                    <span className="text-[9.5px] font-bold text-slate-400 uppercase tracking-widest font-mono shrink-0">Client ID:</span>
                    <span className="font-mono text-slate-900 font-extrabold bg-white px-2 py-0.5 border border-slate-200 rounded text-[11px] shrink-0">{client.id}</span>
                    <span className="text-slate-300 select-none hidden sm:inline">•</span>
                    <span className="text-[9.5px] font-black text-indigo-700 uppercase tracking-widest font-mono shrink-0 flex items-center gap-1">
                      <Lock className="w-3 h-3 text-indigo-500" />
                      <span>Portal Passcode:</span>
                    </span>
                    <span className="font-mono text-indigo-950 font-black bg-indigo-100/90 px-2.5 py-0.5 border border-indigo-300 rounded text-[11.5px] shrink-0 tracking-wider shadow-2xs">
                      {client.passcode || '1111'}
                    </span>
                  </div>

                  {/* Core Service details pills */}
                  <div className="flex flex-wrap gap-1.5 pt-1 border-t border-b border-slate-100 py-3">
                    <span className="inline-flex items-center text-xs font-semibold bg-indigo-50 text-indigo-700 px-2.5 py-1 rounded-lg">
                      <Sparkles className="w-3.5 h-3.5 mr-1.5 text-indigo-500" />
                      {getServiceLabel(client.serviceType)}
                    </span>
                    <span className="inline-flex items-center text-xs font-semibold bg-sky-50 text-sky-700 px-2.5 py-1 rounded-lg">
                      <Clock className="w-3.5 h-3.5 mr-1.5 text-sky-500" />
                      {getFrequencyLabel(client.frequency)}
                    </span>
                    {(client.numberOfTraps || 1) > 1 && (
                      <span className="inline-flex items-center text-xs font-black bg-amber-50 text-amber-800 border border-amber-200 px-2.5 py-1 rounded-lg font-mono">
                        🛢️ {client.numberOfTraps} {isAr ? 'مصائد دهون' : 'Grease Traps'}
                      </span>
                    )}
                    {canViewFinancials(userRole) && (() => {
                      const isTaxIncluded = client.monthlyAmountTaxType === 'tax_included';
                      const fTimes = parseInt(String(client.frequency), 10) || 1;
                      let mBase = 0;
                      let mTax = 0;
                      let mTotal = 0;

                      if (isTaxIncluded) {
                        const grossMonthly = client.monthlyAmountTyped ?? (client.monthlyAmountInclTax || ((Number(client.pricePerClean) || 0) * fTimes * 1.05));
                        mTotal = Math.round(grossMonthly * 100) / 100;
                        mBase = Math.round((mTotal / 1.05) * 100) / 100;
                        mTax = Math.round((mTotal - mBase) * 100) / 100;
                      } else {
                        const baseVal = client.monthlyAmountTyped ?? (client.monthlyAmountExclTax || ((Number(client.pricePerClean) || 0) * fTimes));
                        mBase = Math.round(baseVal * 100) / 100;
                        mTax = Math.round(mBase * 0.05 * 100) / 100;
                        mTotal = Math.round((mBase + mTax) * 100) / 100;
                      }
                      const pClean = fTimes > 0 ? Math.round((mBase / fTimes) * 100) / 100 : (Number(client.pricePerClean) || 0);

                      return (
                        <div className="flex flex-col items-end ml-auto">
                          <span className="inline-flex items-center text-xs font-black bg-indigo-50 text-indigo-700 px-2.5 py-1 rounded-lg border border-indigo-100 font-mono">
                            <span className="text-[10px] font-bold text-indigo-500 mr-1 select-none">{isAr ? 'الإجمالي:' : 'Total:'}</span>
                            {mTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
                            <span className="text-[9px] text-indigo-400 font-normal ml-1">({isAr ? 'شامل الضريبة 5%' : 'incl. 5% VAT'})</span>
                          </span>
                          <span className="text-[10px] text-slate-500 font-mono mt-0.5 flex items-center gap-1">
                            <span>{pClean} AED × {fTimes}/month = {mBase} AED</span>
                            <span className={`px-1 rounded text-[8px] font-extrabold uppercase ${isTaxIncluded ? 'bg-amber-100 text-amber-800' : 'bg-blue-100 text-blue-800'}`}>
                              {isTaxIncluded ? 'Incl. Tax' : 'Excl. Tax'}
                            </span>
                          </span>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Dynamic Pending Balance Bar (Prepaid Deductions & Postpaid Accruals) */}
                  {canViewFinancials(userRole) && (
                    <ClientBalanceBar
                      client={client}
                      serviceLogs={serviceLogs}
                      billingRecords={billingRecords}
                      showActions={canViewFinancials(userRole)}
                      onOpenUpfrontModal={(c) => setUpfrontModalClient(c)}
                    />
                  )}

                  {/* Contact & Location Items */}
                  <div className="space-y-2.5 text-xs text-slate-600 font-medium">
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center gap-3">
                        <Phone className="w-4 h-4 text-slate-400 shrink-0" />
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <div className="flex items-center gap-1">
                            <a href={`tel:${client.phone}`} className="hover:text-indigo-600 hover:underline transition font-bold text-slate-700">
                              {client.phone}
                            </a>
                            {client.phoneTitle && (
                              <span className="text-[10px] text-indigo-600 bg-indigo-50/70 px-1.5 py-0.5 rounded font-bold">
                                {client.phoneTitle}
                              </span>
                            )}
                          </div>
                          {onSendWhatsApp && (
                            <button
                              type="button"
                              onClick={() => onSendWhatsApp(client, 'onboarding')}
                              className="p-1 bg-emerald-50 text-emerald-600 hover:bg-emerald-100 border border-emerald-100 rounded transition flex items-center justify-center shrink-0 cursor-pointer"
                              title="Send WhatsApp Welcome Onboarding Note"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {client.additionalPhones && client.additionalPhones.map((addPhone, addIdx) => {
                            const addTitle = client.additionalPhoneTitles?.[addIdx];
                            return (
                              <span key={addIdx} className="flex items-center gap-1.5 text-slate-500 font-normal">
                                <span className="text-slate-300 select-none">|</span>
                                <a href={`tel:${addPhone}`} className="hover:text-indigo-600 hover:underline transition text-xs">
                                  {addPhone}
                                </a>
                                {addTitle && (
                                  <span className="text-[9px] text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded font-medium">
                                    {addTitle}
                                  </span>
                                )}
                                {onSendWhatsApp && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const customClient = { ...client, phone: addPhone };
                                      onSendWhatsApp(customClient, 'onboarding');
                                    }}
                                    className="p-0.5 bg-emerald-50 text-emerald-600 hover:bg-emerald-100 border border-emerald-100 rounded transition flex items-center justify-center shrink-0 cursor-pointer"
                                    title={`Send WhatsApp Welcome to alternate number ${addPhone}`}
                                  >
                                    <MessageSquare className="w-3 h-3" />
                                  </button>
                                )}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-start gap-3">
                      <MapPin className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                      <span className="line-clamp-2" title={client.location}>
                        {client.location}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-slate-400">
                      <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
                      <span className="text-[11px]">
                        {client.duration === 'No Contract' ? (
                          <span className="font-semibold text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-100">No Contract (Open-Ended)</span>
                        ) : (
                          <>
                            Contract: <span className="font-semibold text-slate-600">{client.startDate || 'N/A'}</span> to <span className="font-semibold text-slate-600">{client.endDate || 'N/A'}</span>
                          </>
                        )}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-slate-400">
                      <Clock className="w-4 h-4 text-slate-400 shrink-0" />
                      <span className="text-[11px]">
                        Most Recent Visit: <span className="font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded">{formatDateDDMMYYYY(getActualMostRecentVisit(client), 'None')}</span>
                      </span>
                    </div>
                  </div>

                  {/* Franchise Parent Company Info */}
                  {client.isFranchise && (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs bg-cyan-50/70 border border-cyan-100 rounded-xl px-3 py-2 w-full">
                      <span className="text-[10px] font-bold text-cyan-700 uppercase tracking-wider">
                        {isAr ? 'الشركة الأم:' : 'Parent Company:'}
                      </span>
                      <span className="font-extrabold text-cyan-950">{client.franchiseName || client.name}</span>
                      <span className="text-cyan-400">·</span>
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                        {isAr ? 'الفرع:' : 'Branch:'}
                      </span>
                      <span className="font-bold text-slate-700">{client.branchName || 'Main'}</span>
                    </div>
                  )}

                  {/* Contract Terms summary (AI Analyzed) */}
                  {client.contractTerms && (
                    <div className="bg-indigo-50/40 rounded-xl p-3.5 text-xs border border-indigo-100/50 space-y-1.5">
                      <div className="flex items-center gap-1.5 font-bold text-indigo-800 uppercase tracking-wider text-[9.5px] font-mono">
                        <FileText className="w-3.5 h-3.5 text-indigo-500" />
                        Contract Terms Summary (AI Analyzed)
                      </div>
                      <p className="text-slate-600 leading-relaxed font-medium whitespace-pre-line max-h-24 overflow-y-auto pr-1">
                        {client.contractTerms}
                      </p>
                    </div>
                  )}

                  {/* Optional Custom notes */}
                  {client.notes && (
                    <div className="bg-slate-50 rounded-xl p-3 text-xs text-slate-600 flex items-start gap-2 border border-slate-100">
                      <Info className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />
                      <p className="italic leading-relaxed break-words line-clamp-2">
                        &ldquo;{client.notes}&rdquo;
                      </p>
                    </div>
                  )}
                </div>

                {/* Edit & Delete CTA Actions */}
                <div className="flex items-center justify-between gap-2 mt-6 pt-4 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setSelectedProfileClient(client)}
                    className="px-3 py-1.5 bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-500 hover:to-indigo-600 text-white rounded-lg transition text-xs font-black shadow-xs flex items-center gap-1.5 cursor-pointer"
                    title={isAr ? 'فتح وإدارة ملف العميل الشامل (فواتير، خدمات، تعديل)' : 'Open & Manage 360° Client Profile (Billing, Services, Edit)'}
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>{isAr ? 'ملف العميل 360°' : 'Client File 360°'}</span>
                  </button>

                  <div className="flex items-center gap-2">
                    {!canEditOrDelete ? (
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1.5 bg-slate-100 px-2.5 py-1 rounded-md border border-slate-200">
                        <span className="w-1.5 h-1.5 rounded-full bg-slate-400"></span>
                        Read-only Access
                      </span>
                    ) : (
                      <>
                        <button
                          id={`client-edit-btn-${client.id}`}
                          type="button"
                          onClick={() => onEdit(client)}
                          className="p-2 py-1.5 text-slate-600 hover:text-indigo-600 hover:bg-neutral-50 border border-slate-200 rounded-lg transition text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5 text-slate-400" />
                          Edit Details
                        </button>
                        <SaveActionButton
                          id={`client-delete-btn-${client.id}`}
                          type="button"
                          isLoading={deletingId === client.id}
                          isAr={isAr}
                          savingText={isAr ? 'جاري الحذف...' : 'Deleting...'}
                          savedText={isAr ? 'تم الحذف' : 'Deleted'}
                          disabled={deletingId === client.id}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (client.id) return handleDeleteConfirm(client.id, client.name);
                          }}
                          className="p-2 py-1.5 text-rose-600 hover:text-rose-700 bg-rose-50/60 hover:bg-rose-100/80 border border-rose-200/80 rounded-lg transition text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          title="Delete client account"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                          <span>Delete</span>
                        </SaveActionButton>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : viewMode === 'grid' ? (
        /* 2. COMPACT GRID VIEW (Sleek multi-column cards) */
        <div id="clients-grid-container" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {sortedClients.map((client) => {
            const health = client.endDate ? getContractHealth(client.endDate, client.status) : null;
            return (
              <div
                key={client.id}
                id={`client-grid-card-${client.id}`}
                className="bg-white rounded-2xl border border-slate-200 hover:border-indigo-300 shadow-xs hover:shadow-xl hover:-translate-y-1.5 transform transition-all duration-300 p-4 flex flex-col justify-between group"
              >
                <div className="space-y-3">
                  {/* Top bar: Client Name & Status */}
                  <div>
                    <div className="flex justify-between items-start gap-2">
                      <h4 className="font-bold text-slate-900 text-sm tracking-tight line-clamp-1" title={client.name}>
                        {client.name}
                      </h4>
                      <div className="flex items-center gap-1 shrink-0">
                        {client.contractIsAlreadySigned === false && !client.contractClientSignature && (
                          <span className="px-1.5 py-0.5 rounded text-[8.5px] font-extrabold uppercase tracking-wider border bg-amber-50 text-amber-800 border-amber-200 whitespace-nowrap">
                            {isAr ? 'يتطلب توقيع' : 'E-Sign'}
                          </span>
                        )}
                        <span className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider border shrink-0 ${getStatusBadge(client.status)}`}>
                          {client.status}
                        </span>
                      </div>
                    </div>
                    {client.nameAr && (
                      <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50/80 px-1.5 py-0.5 rounded border border-emerald-200/60 inline-block mt-0.5">
                        {client.nameAr}
                      </span>
                    )}
                  </div>

                  {/* ID & Passcode & Secure Link Badge */}
                  <div className="flex items-center justify-between text-[10px] bg-indigo-50/50 border border-indigo-100 rounded-lg px-2.5 py-1">
                    <div className="flex items-center gap-1.5 font-mono">
                      <span className="text-slate-500 font-bold">ID: <span className="text-slate-800 font-extrabold">{client.id}</span></span>
                      <span className="text-slate-300">•</span>
                      <span className="text-indigo-800 font-bold bg-white px-1.5 py-0.5 rounded border border-indigo-200">
                        PIN: {client.passcode || '1111'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => handleCopySecureLink(client.id!, e)}
                      className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold transition flex items-center gap-1 shrink-0 cursor-pointer ${
                        copiedClientId === client.id
                          ? 'bg-emerald-600 text-white'
                          : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                      }`}
                      title="Copy Direct Secure Portal Link"
                    >
                      {copiedClientId === client.id ? (
                        <>
                          <Check className="w-3 h-3" />
                          <span>Copied!</span>
                        </>
                      ) : (
                        <>
                          <LinkIcon className="w-3 h-3" />
                          <span>Copy Link</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Service & Price */}
                  <div className="space-y-1.5 pt-1 border-t border-slate-100">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded text-[11px]">
                        {getServiceLabel(client.serviceType)}
                      </span>
                      {canViewFinancials(userRole) && (() => {
                        const fTimes = parseInt(String(client.frequency), 10) || 1;
                        const pClean = Number(client.pricePerClean) || 0;
                        const mBase = pClean * fTimes;
                        const mTax = Math.round(mBase * 0.05 * 100) / 100;
                        const mTotal = Math.round((mBase + mTax) * 100) / 100;
                        return (
                          <div className="text-right">
                            <span className="font-black text-indigo-700 text-xs">
                              {mTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
                            </span>
                            <span className="block text-[8.5px] text-slate-400 font-mono">
                              ({pClean} × {fTimes} + 5% VAT)
                            </span>
                          </div>
                        );
                      })()}
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-slate-500 font-medium gap-1.5 flex-wrap">
                      <span className="font-bold text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded">{getFrequencyLabel(client.frequency)}</span>
                      {(client.numberOfTraps || 1) > 1 && (
                        <span className="font-black text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded font-mono">
                          🛢️ {client.numberOfTraps} {isAr ? 'مصائد' : 'Traps'}
                        </span>
                      )}
                      <span className="capitalize text-slate-400">{client.paymentTiming || 'prepaid'}</span>
                    </div>
                    {/* Grid view compact balance bar */}
                    {canViewFinancials(userRole) && (
                      <div className="pt-1 border-t border-slate-100/80">
                        <ClientBalanceBar
                          client={client}
                          serviceLogs={serviceLogs}
                          billingRecords={billingRecords}
                          variant="compact"
                        />
                      </div>
                    )}
                  </div>

                  {/* Location & Contact */}
                  <div className="space-y-1 text-xs text-slate-600 font-medium pt-1 border-t border-slate-100">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 truncate">
                        <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <a href={`tel:${client.phone}`} className="hover:text-indigo-600 hover:underline font-bold text-slate-700 text-xs truncate">
                          {client.phone}
                        </a>
                      </div>
                      {onSendWhatsApp && (
                        <button
                          type="button"
                          onClick={() => onSendWhatsApp(client, 'onboarding')}
                          className="p-1 bg-emerald-50 text-emerald-600 hover:bg-emerald-100 border border-emerald-100 rounded transition shrink-0 cursor-pointer"
                          title="WhatsApp Welcome Note"
                        >
                          <MessageSquare className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-slate-500 text-[11px]">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate" title={client.location}>{client.location}</span>
                    </div>
                  </div>

                  {/* Health alert if applicable */}
                  {health && (
                    <div className={`flex items-center gap-1 px-2 py-1 rounded text-[9.5px] font-bold border ${health.color}`}>
                      <AlertCircle className="w-3 h-3 shrink-0" />
                      <span className="truncate">{health.label}</span>
                    </div>
                  )}
                </div>

                {/* Actions Footer */}
                <div className="flex items-center justify-between gap-1.5 mt-4 pt-2.5 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setSelectedProfileClient(client)}
                    className="px-2 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg transition text-[11px] font-black flex items-center gap-1 cursor-pointer"
                    title={isAr ? 'فتح ملف العميل' : 'Open Client File'}
                  >
                    <FolderOpen className="w-3 h-3" />
                    <span>{isAr ? 'الملف' : 'File'}</span>
                  </button>

                  <div className="flex items-center gap-1.5">
                    {canEditOrDelete ? (
                      <>
                        <button
                          type="button"
                          onClick={() => onEdit(client)}
                          className="px-2 py-1 text-slate-600 hover:text-indigo-600 hover:bg-slate-50 border border-slate-200 rounded-lg transition text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3" />
                          Edit
                        </button>
                        <SaveActionButton
                          type="button"
                          compact
                          isLoading={deletingId === client.id}
                          isAr={isAr}
                          disabled={deletingId === client.id}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (client.id) return handleDeleteConfirm(client.id, client.name);
                          }}
                          className="p-1 text-rose-600 hover:text-rose-700 bg-rose-50/60 hover:bg-rose-100 border border-rose-200/80 rounded-lg transition cursor-pointer disabled:opacity-50"
                          title="Delete client"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                        </SaveActionButton>
                      </>
                    ) : (
                      <span className="text-[9px] font-bold text-slate-400 uppercase">Read-only</span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* 3. STRUCTURED LIST TABLE VIEW (High-density tabular layout + Mobile card list) */
        <div id="clients-list-table-container" className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          {/* Mobile Stacked Cards (<768px) */}
          <div className="md:hidden divide-y divide-slate-100">
            {sortedClients.map((client) => {
              const health = client.endDate ? getContractHealth(client.endDate, client.status) : null;
              const price = Number(client.pricePerClean) || 0;
              const freqTimes = parseInt(String(client.frequency), 10) || 1;
              const monthlyBase = Math.round(price * freqTimes * 100) / 100;
              const tax = Math.round(monthlyBase * 0.05 * 100) / 100;
              const totalPrice = Math.round((monthlyBase + tax) * 100) / 100;
              const isContractActive = client.status === 'active' && (!client.endDate || new Date(client.endDate) >= new Date(new Date().setHours(0,0,0,0)));

              return (
                <div key={`mob-${client.id}`} className="p-4 space-y-3 hover:bg-slate-50/70 transition-colors">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-extrabold text-slate-900 text-sm leading-snug">{client.name}</div>
                      {client.nameAr && (
                        <div className="text-[11px] font-bold text-emerald-800 mt-0.5">{client.nameAr}</div>
                      )}
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5 font-mono text-[10px]">
                        <span className="bg-slate-100 text-slate-700 font-bold px-1.5 py-0.5 rounded border border-slate-200 whitespace-nowrap">
                          ID: {client.id}
                        </span>
                        <span className="bg-indigo-50 text-indigo-700 font-bold px-1.5 py-0.5 rounded border border-indigo-100 whitespace-nowrap">
                          PIN: {client.passcode || '1111'}
                        </span>
                        {(client.numberOfTraps || 1) > 1 && (
                          <span className="bg-amber-50 text-amber-800 font-black px-1.5 py-0.5 rounded border border-amber-200 whitespace-nowrap">
                            🛢️ {client.numberOfTraps} {isAr ? 'مصائد' : 'Traps'}
                          </span>
                        )}
                        {client.isFranchise && (
                          <span className="text-cyan-800 dark:text-cyan-300 font-bold inline-flex items-center gap-1">
                            <Building className="w-3 h-3 shrink-0" />
                            <span>
                              {isAr ? 'الشركة الأم:' : 'Parent Company:'} {client.franchiseName || client.name} · {isAr ? 'الفرع:' : 'Branch:'} {client.branchName || 'Main'}
                            </span>
                          </span>
                        )}
                      </div>
                    </div>
                    <span className={`px-2 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider border shrink-0 whitespace-nowrap ${
                      isContractActive 
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950 dark:text-emerald-300' 
                        : client.status === 'expired' || (client.endDate && new Date(client.endDate) < new Date())
                        ? 'bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950 dark:text-rose-300'
                        : 'bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950 dark:text-amber-300'
                    }`}>
                      {isContractActive 
                        ? (isAr ? 'نشط' : 'Active') 
                        : client.status === 'expired' || (client.endDate && new Date(client.endDate) < new Date())
                        ? (isAr ? 'منتهي' : 'Expired')
                        : (client.status || 'Pending')}
                    </span>
                  </div>

                  {health && (
                    <div>
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[9.5px] font-bold border ${health.color}`}>
                        <AlertCircle className="w-3 h-3 shrink-0" />
                        {health.label}
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 bg-slate-50 rounded-xl p-2.5 border border-slate-100 text-[11px] tabular-nums">
                    {canViewFinancials(userRole) && (
                      <>
                        <div>
                          <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 block">
                            {isAr ? 'السعر / التكرار' : 'Clean / Freq'}
                          </span>
                          <span className="font-bold text-slate-800">
                            {price.toLocaleString()} AED × {freqTimes}/mo
                          </span>
                        </div>
                        <div className={isAr ? 'text-left' : 'text-right'}>
                          <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 block">
                            {isAr ? 'الإجمالي شامل الضريبة' : 'Total (incl. 5% VAT)'}
                          </span>
                          <span className="font-black text-emerald-700">
                            {totalPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
                          </span>
                        </div>
                      </>
                    )}
                    <div>
                      <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 block">
                        {isAr ? 'البداية' : 'Start'}
                      </span>
                      <span className="font-mono font-semibold text-slate-700">{client.startDate || '—'}</span>
                    </div>
                    <div className={isAr ? 'text-left' : 'text-right'}>
                      <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 block">
                        {isAr ? 'النهاية' : 'End'}
                      </span>
                      <span className={`font-mono font-semibold ${client.endDate && new Date(client.endDate) < new Date() ? 'text-rose-600 font-bold' : 'text-slate-700'}`}>
                        {client.endDate || 'Open-Ended'}
                      </span>
                    </div>
                  </div>

                  {canViewFinancials(userRole) && (
                    <div>
                      <ClientBalanceBar
                        client={client}
                        serviceLogs={serviceLogs}
                        billingRecords={billingRecords}
                        variant="compact"
                      />
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setSelectedProfileClient(client)}
                      className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg transition text-xs font-extrabold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>{isAr ? 'الملف' : 'Profile'}</span>
                    </button>
                    {canEditOrDelete ? (
                      <>
                        <button
                          type="button"
                          onClick={() => onEdit(client)}
                          className="px-3 py-1.5 text-slate-700 hover:text-indigo-600 hover:bg-slate-100 border border-slate-200 rounded-lg transition text-xs font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>{isAr ? 'تعديل' : 'Edit'}</span>
                        </button>
                        <SaveActionButton
                          type="button"
                          compact
                          isLoading={deletingId === client.id}
                          isAr={isAr}
                          disabled={deletingId === client.id}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (client.id) return handleDeleteConfirm(client.id, client.name);
                          }}
                          className="p-2 text-rose-600 hover:text-rose-700 bg-rose-50/60 hover:bg-rose-100 border border-rose-200/80 rounded-lg transition cursor-pointer disabled:opacity-50"
                          title="Delete Client"
                        >
                          <Trash2 className="w-4 h-4 text-rose-600" />
                        </SaveActionButton>
                      </>
                    ) : (
                      <span className="text-[10px] font-bold text-slate-400 uppercase whitespace-nowrap">Read-only</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Tabular View */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse tabular-nums">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500 font-mono">
                  <th className="py-3 px-4">Client & ID</th>
                  <th className="py-3 px-4">Contract Status</th>
                  {canViewFinancials(userRole) && (
                    <th className="py-3 px-4 text-right">{isAr ? 'سعر التنظيف' : 'Price/Clean'}</th>
                  )}
                  <th className="py-3 px-4">{isAr ? 'التكرار' : 'Frequency'}</th>
                  {canViewFinancials(userRole) && (
                    <>
                      <th className="py-3 px-4 text-right">{isAr ? 'المجموع الشهري' : 'Monthly Base'}</th>
                      <th className="py-3 px-4 text-right">{isAr ? 'ضريبة (5%)' : 'Tax (5% VAT)'}</th>
                      <th className="py-3 px-4 text-right">{isAr ? 'السعر الإجمالي' : 'Total Price'}</th>
                    </>
                  )}
                  <th className="py-3 px-4">Start Date</th>
                  <th className="py-3 px-4">End Date</th>
                  {canViewFinancials(userRole) && (
                    <th className="py-3 px-4 min-w-[170px]">{isAr ? 'شريط الرصيد' : 'Balance'}</th>
                  )}
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {sortedClients.map((client) => {
                  const health = client.endDate ? getContractHealth(client.endDate, client.status) : null;
                  const price = Number(client.pricePerClean) || 0;
                  const freqTimes = parseInt(String(client.frequency), 10) || 1;
                  // The total price is price multiplied by frequency plus 5% VAT
                  const monthlyBase = Math.round(price * freqTimes * 100) / 100;
                  const tax = Math.round(monthlyBase * 0.05 * 100) / 100;
                  const totalPrice = Math.round((monthlyBase + tax) * 100) / 100;
                  const isContractActive = client.status === 'active' && (!client.endDate || new Date(client.endDate) >= new Date(new Date().setHours(0,0,0,0)));

                  return (
                    <tr key={client.id} className="hover:bg-slate-50/80 transition-colors">
                      {/* Client Name & ID */}
                      <td className="py-3.5 px-4">
                        <div className="flex flex-col">
                          <span className="font-extrabold text-slate-800 text-sm">{client.name}</span>
                          {client.nameAr && (
                            <span className="text-[11px] font-bold text-emerald-800">
                              {client.nameAr}
                            </span>
                          )}
                          <div className="flex items-center gap-1.5 mt-0.5 font-mono text-[10px]">
                            <span className="bg-slate-100 text-slate-700 font-bold px-1.5 py-0.5 rounded border border-slate-200">
                              ID: {client.id}
                            </span>
                            <span className="bg-indigo-50 text-indigo-700 font-bold px-1.5 py-0.5 rounded border border-indigo-100">
                              PIN: {client.passcode || '1111'}
                            </span>
                            {(client.numberOfTraps || 1) > 1 && (
                              <span className="bg-amber-50 text-amber-800 font-black px-1.5 py-0.5 rounded border border-amber-200">
                                🛢️ {client.numberOfTraps} {isAr ? 'مصائد' : 'Traps'}
                              </span>
                            )}
                            {client.isFranchise && (
                              <span className="bg-cyan-50 text-cyan-900 font-bold px-2 py-0.5 rounded border border-cyan-200 inline-flex items-center gap-1.5 flex-wrap">
                                <Building className="w-3 h-3 shrink-0 text-cyan-700" />
                                <span>
                                  {isAr ? 'الشركة الأم:' : 'Parent Company:'} {client.franchiseName || client.name}
                                </span>
                                <span className="text-cyan-400">·</span>
                                <span className="font-semibold text-cyan-800">
                                  {isAr ? 'الفرع:' : 'Branch:'} {client.branchName || (isAr ? 'الرئيسي' : 'Main')}
                                </span>
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Contract Status (Active or Not) */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex flex-col gap-1">
                          <span className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider border w-fit inline-flex items-center gap-1 shadow-2xs whitespace-nowrap ${
                            isContractActive 
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950 dark:text-emerald-300' 
                              : client.status === 'expired' || (client.endDate && new Date(client.endDate) < new Date())
                              ? 'bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950 dark:text-rose-300'
                              : 'bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950 dark:text-amber-300'
                          }`}>
                            <span>
                              {isContractActive 
                                ? (isAr ? 'عقد ساري (نشط)' : 'Contract Active') 
                                : client.status === 'expired' || (client.endDate && new Date(client.endDate) < new Date())
                                ? (isAr ? 'عقد منتهي' : 'Contract Expired')
                                : (isAr ? 'معلق / قيد المراجعة' : client.status || 'Pending')}
                            </span>
                          </span>
                          {health && (
                            <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-bold border w-fit ${health.color}`}>
                              <AlertCircle className="w-3 h-3 shrink-0" />
                              {health.label}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Price Per Clean (AED) */}
                      {canViewFinancials(userRole) && (
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <span className="font-extrabold text-slate-900 text-xs">
                            {price.toLocaleString()} <span className="text-[10px] font-normal text-slate-400">AED</span>
                          </span>
                        </td>
                      )}

                      {/* Frequency in times/month */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className="font-bold text-indigo-700 bg-indigo-50 border border-indigo-100 px-2.5 py-1 rounded-md text-[11px] font-mono">
                          {freqTimes} {isAr ? 'مرات / شهر' : freqTimes === 1 ? 'time/month' : 'times/month'}
                        </span>
                      </td>

                      {/* Monthly Subtotal, VAT, Total */}
                      {canViewFinancials(userRole) && (
                        <>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <span className="font-bold text-slate-800 text-xs">
                              {monthlyBase.toLocaleString()} <span className="text-[9px] text-slate-400">AED</span>
                            </span>
                          </td>

                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <span className="font-mono text-xs text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                              {tax.toFixed(2)} <span className="text-[9px] text-slate-400">AED</span>
                            </span>
                          </td>

                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <span className="font-black text-emerald-700 text-xs bg-emerald-50 px-2.5 py-1 rounded-md border border-emerald-200 shadow-2xs">
                              {totalPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
                            </span>
                          </td>
                        </>
                      )}

                      {/* Contract Start Date */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className="font-mono text-xs font-semibold text-slate-700">
                          {client.startDate || <span className="text-slate-300 italic">—</span>}
                        </span>
                      </td>

                      {/* Contract End Date */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className={`font-mono text-xs font-semibold ${
                          client.endDate && new Date(client.endDate) < new Date() ? 'text-rose-600 font-bold' : 'text-slate-700'
                        }`}>
                          {client.endDate || <span className="text-slate-300 italic">Open-Ended</span>}
                        </span>
                      </td>

                      {/* Balance Bar */}
                      {canViewFinancials(userRole) && (
                        <td className="py-3.5 px-4 min-w-[170px]">
                          <ClientBalanceBar
                            client={client}
                            serviceLogs={serviceLogs}
                            billingRecords={billingRecords}
                            variant="compact"
                          />
                        </td>
                      )}

                      {/* Actions */}
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedProfileClient(client)}
                            className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg transition text-xs font-extrabold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                            title={isAr ? 'فتح ملف العميل الشامل' : 'Open 360° Client Profile'}
                          >
                            <FolderOpen className="w-3 h-3" />
                            <span>{isAr ? 'الملف' : 'Profile'}</span>
                          </button>

                          {canEditOrDelete ? (
                            <>
                              <button
                                type="button"
                                onClick={() => onEdit(client)}
                                className="px-2.5 py-1 text-slate-600 hover:text-indigo-600 hover:bg-slate-100 border border-slate-200 rounded-lg transition text-xs font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                              >
                                <Edit3 className="w-3 h-3" />
                                Edit
                              </button>
                              <SaveActionButton
                                type="button"
                                compact
                                isLoading={deletingId === client.id}
                                isAr={isAr}
                                disabled={deletingId === client.id}
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  if (client.id) return handleDeleteConfirm(client.id, client.name);
                                }}
                                className="p-1.5 text-rose-600 hover:text-rose-700 bg-rose-50/60 hover:bg-rose-100 border border-rose-200/80 rounded-lg transition cursor-pointer disabled:opacity-50"
                                title="Delete Client"
                              >
                                <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                              </SaveActionButton>
                            </>
                          ) : (
                            <span className="text-[10px] font-bold text-slate-400 uppercase">Read-only</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Custom Delete Confirmation Modal */}
      {clientToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 max-w-md w-full p-6 space-y-5 relative">
            <div className="flex items-start gap-4">
              <div className="p-3 bg-rose-100 dark:bg-rose-950/60 text-rose-600 rounded-xl shrink-0">
                <AlertCircle className="w-6 h-6 stroke-[2.5]" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Delete Client Account?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Are you sure you want to delete <strong className="text-slate-800 dark:text-slate-200">{clientToDelete.name}</strong>? All account details, contracts, and metrics will be permanently removed.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setClientToDelete(null)}
                disabled={!!deletingId}
                className="px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl transition cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <SaveActionButton
                type="button"
                isLoading={Boolean(deletingId && clientToDelete?.id === deletingId)}
                isAr={isAr}
                savingText={isAr ? 'جاري الحذف...' : 'Deleting Account...'}
                savedText={isAr ? 'تم الحذف' : 'Deleted'}
                onClick={handleExecuteDelete}
                disabled={!!deletingId}
                className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 active:bg-rose-800 rounded-xl shadow-md transition flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4" />
                <span>Yes, Delete Account</span>
              </SaveActionButton>
            </div>
          </div>
        </div>
      )}

      {/* 360° Client Profile Management Modal */}
      {selectedProfileClient && (
        <ClientProfileModal
          client={selectedProfileClient}
          serviceLogs={serviceLogs}
          billingRecords={billingRecords}
          currentUser={currentUser || { id: 'auth_usr', name: 'Authorized User', email: 'admin@wingiconnect.com', avatarColor: 'bg-indigo-600', role: (userRole as any) || 'owner' }}
          isOpen={!!selectedProfileClient}
          onClose={() => setSelectedProfileClient(null)}
          onClientUpdated={(updated) => {
            setSelectedProfileClient(updated);
          }}
          onClientDeleted={(deletedId) => {
            setSelectedProfileClient(null);
            onDelete(deletedId);
          }}
          onSendWhatsApp={onSendWhatsApp}
        />
      )}

      {/* Advance Upfront / Prepaid Multi-Month Payment Modal */}
      {upfrontModalClient && (
        <RecordUpfrontPaymentModal
          isOpen={!!upfrontModalClient}
          onClose={() => setUpfrontModalClient(null)}
          clients={clients}
          initialClient={upfrontModalClient}
          currentUser={currentUser}
        />
      )}
    </div>
  );
}
