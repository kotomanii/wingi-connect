import React, { useState, useEffect, Suspense } from 'react';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import { 
  db, 
  handleFirestoreError, 
  OperationType, 
  collection, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  doc, 
  onSnapshot, 
  query, 
  where 
} from '../firebase';
import { Lead, LeadActivity, SalesSetting, Client, LeadActionHistoryEntry, UserProfile } from '../types';
import { useLanguage } from '../utils/LanguageContext';
import { motion, AnimatePresence } from 'motion/react';
import { requestPasswordDeletion } from '../utils/passwordConfirmService';
import WingiLoader from './WingiLoader';
import SaveActionButton from './SaveActionButton';
import OriginAwareMenu, { OriginAwareMenuItem } from './OriginAwareMenu';
import LiquidGlassSearch from './LiquidGlassSearch';
import { showAppToast, markSaveActionFailure } from '../utils/appToast';

const SalesCallCopilot = lazyWithRetry(() => import('./SalesCallCopilot'));
import { 
  Briefcase, 
  TrendingUp, 
  UserCheck, 
  DollarSign, 
  Target, 
  Calendar, 
  Activity as ActivityIcon, 
  FileText, 
  Calculator, 
  AlertCircle, 
  Filter, 
  Search, 
  Plus, 
  Trash2, 
  Edit3, 
  Layers, 
  Settings, 
  Phone, 
  PhoneCall,
  MapPin, 
  User, 
  Users, 
  CheckCircle2, 
  Clock, 
  ArrowRight, 
  ChevronRight, 
  PieChart, 
  Building, 
  Check, 
  X, 
  FileSignature, 
  Percent, 
  Eye, 
  Sparkles, 
  Printer,
  Download 
} from 'lucide-react';

// Pipeline Stages in Order
const PIPELINE_STAGES = [
  { id: 'new', label: 'NEW LEADS', labelAr: 'المهتمين الجدد', color: 'bg-blue-50 dark:bg-blue-950/20 text-blue-700 dark:text-blue-400 border-blue-100 dark:border-blue-900/50' },
  { id: 'contacted', label: 'CONTACTED', labelAr: 'تم التواصل', color: 'bg-amber-50 dark:bg-amber-950/20 text-amber-700 dark:text-amber-400 border-amber-100 dark:border-amber-900/50' },
  { id: 'meeting_scheduled', label: 'MEETING SCHEDULED', labelAr: 'تم تحديد موعد', color: 'bg-indigo-50 dark:bg-indigo-950/20 text-indigo-700 dark:text-indigo-400 border-indigo-100 dark:border-indigo-900/50' },
  { id: 'quotation_sent', label: 'QUOTATION SENT', labelAr: 'تم إرسال العرض', color: 'bg-purple-50 dark:bg-purple-950/20 text-purple-700 dark:text-purple-400 border-purple-100 dark:border-purple-900/50' },
  { id: 'negotiation', label: 'NEGOTIATION', labelAr: 'المفاوضات', color: 'bg-orange-50 dark:bg-orange-950/20 text-orange-700 dark:text-orange-400 border-orange-100 dark:border-orange-900/50' },
  { id: 'won', label: 'WON CLIENT', labelAr: 'عميل رابح', color: 'bg-emerald-50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-400 border-emerald-100 dark:border-emerald-900/50' },
  { id: 'lost', label: 'LOST', labelAr: 'خسارة', color: 'bg-rose-50 dark:bg-rose-950/20 text-rose-700 dark:text-rose-400 border-rose-100 dark:border-rose-900/50' }
] as const;

interface SalesManagerProps {
  currentUser?: UserProfile | any;
  clients?: Client[];
  canExportReports?: boolean;
}

export default function SalesManager({ currentUser, clients: propClients, canExportReports = false }: SalesManagerProps = {}) {
  const { language } = useLanguage();
  const isAr = language === 'ar';

  const actorName = currentUser?.name || 'Staff Member';
  const actorId = currentUser?.id || '';
  const actorRole = currentUser?.role || 'sales';

  const [salesNotice, setSalesNotice] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);
  const [showLostReasonModal, setShowLostReasonModal] = useState(false);
  const [lostReasonInput, setLostReasonInput] = useState('');
  const [activeSalesTask, setActiveSalesTask] = useState<'add_lead' | 'activity' | 'quotation' | 'lost' | null>(null);

  const showSalesNotice = (text: string, type: 'success' | 'error' | 'info' = 'info') => {
    setSalesNotice({ text, type });
    showAppToast(text, type);
    setTimeout(() => {
      setSalesNotice(prev => (prev?.text === text ? null : prev));
    }, 4500);
  };

  // State Management
  const [activeTab, setActiveTab] = useState<'dashboard' | 'kanban' | 'database' | 'activities' | 'profitability' | 'calculator' | 'call_copilot'>('dashboard');
  const [leads, setLeads] = useState<Lead[]>([]);
  const [activities, setActivities] = useState<LeadActivity[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [settings, setSettings] = useState<SalesSetting>({
    monthlyTarget: 50000,
    averageContractValue: 800
  });

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [locationFilter, setLocationFilter] = useState<string>('all');
  const [salespersonFilter, setSalespersonFilter] = useState<string>('all');

  // Profitability Tab Search/Filter/Sort States
  const [profSearchQuery, setProfSearchQuery] = useState('');
  const [profSortBy, setProfSortBy] = useState<'profit_desc' | 'profit_asc' | 'revenue_desc' | 'margin_desc' | 'name_asc'>('profit_desc');
  const [profMarginFilter, setProfMarginFilter] = useState<'all' | 'high' | 'medium' | 'low'>('all');
  const [profLocationFilter, setProfLocationFilter] = useState<string>('all');

  // Modals / Actions
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  const [showAddLeadModal, setShowAddLeadModal] = useState(false);
  const [showActivityModal, setShowActivityModal] = useState(false);
  const [showQuotationModal, setShowQuotationModal] = useState(false);
  const [showLeadDetailsModal, setShowLeadDetailsModal] = useState(false);

  // Form states
  const [leadForm, setLeadForm] = useState<Omit<Lead, 'id'>>({
    companyName: '',
    contactPerson: '',
    phone: '',
    location: '',
    numBranches: 1,
    estimatedValue: 0,
    source: 'Google',
    status: 'new',
    lastContact: '',
    nextAction: '',
    salesPerson: '',
    notes: '',
    lostReason: ''
  });

  const [activityForm, setActivityForm] = useState({
    type: 'Call' as const,
    notes: '',
    nextFollowUp: '',
    date: new Date().toISOString().split('T')[0]
  });

  const [quoteForm, setQuoteForm] = useState({
    branches: 1,
    serviceFrequency: '4', // times per month
    price: 0,
    vat: 0,
    terms: 'Payment: Net 30 days. Service includes GTC cleaning and grease trap certifications matching Al Ain Municipality specs.',
    contractDuration: '12 months'
  });

  // Load Data
  useEffect(() => {
    // 1. Leads Listener
    const unsubscribeLeads = onSnapshot(
      collection(db, 'leads'),
      (snapshot) => {
        const list: Lead[] = [];
        snapshot.forEach((doc) => {
          list.push({ id: doc.id, ...doc.data() } as Lead);
        });
        // Sort by createdAt desc
        list.sort((a, b) => {
          const tA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
          const tB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
          return tB - tA;
        });
        setLeads(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'leads')
    );

    // 2. Activities Listener
    const unsubscribeActivities = onSnapshot(
      collection(db, 'activities'),
      (snapshot) => {
        const list: LeadActivity[] = [];
        snapshot.forEach((doc) => {
          list.push({ id: doc.id, ...doc.data() } as LeadActivity);
        });
        // Sort by date desc
        list.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        setActivities(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'activities')
    );

    // 3. Settings Listener
    const unsubscribeSettings = onSnapshot(
      collection(db, 'sales_settings'),
      (snapshot) => {
        snapshot.forEach((doc) => {
          if (doc.id === 'sales_metrics') {
            setSettings({ id: doc.id, ...doc.data() } as SalesSetting);
          }
        });
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'sales_settings')
    );

    // 4. Clients Listener (For Profitability Analysis)
    const unsubscribeClients = onSnapshot(
      collection(db, 'clients'),
      (snapshot) => {
        const list: Client[] = [];
        snapshot.forEach((doc) => {
          list.push({ id: doc.id, ...doc.data() } as Client);
        });
        setClients(list);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'clients')
    );

    return () => {
      unsubscribeLeads();
      unsubscribeActivities();
      unsubscribeSettings();
      unsubscribeClients();
    };
  }, []);

  // Handlers
  const handleAddLead = async (e?: any) => {
    if (e && typeof e.preventDefault === 'function') {
      e.preventDefault();
    }
    if (!leadForm.companyName || leadForm.estimatedValue <= 0) {
      showSalesNotice(
        isAr ? 'الرجاء ملء اسم المطعم والقيمة المتوقعة بشكل صحيح' : 'Please fill restaurant name and estimated value correctly',
        'error'
      );
      markSaveActionFailure();
      return;
    }

    const nowIso = new Date().toISOString();
    const nowDate = nowIso.split('T')[0];
    const assignedSalesPerson = leadForm.salesPerson?.trim() || actorName;
    const registeredEntry: LeadActionHistoryEntry = {
      action: 'Lead Registered',
      actionAr: 'تسجيل فرصة بيع جديدة',
      performedByName: actorName,
      performedById: actorId,
      performedByRole: actorRole,
      timestamp: nowIso,
      details: `Registered by ${actorName}${assignedSalesPerson !== actorName ? ` (Assigned: ${assignedSalesPerson})` : ''}`
    };

    const payload = {
      ...leadForm,
      salesPerson: assignedSalesPerson,
      registeredByName: actorName,
      registeredById: actorId,
      registeredByRole: actorRole,
      actionHistory: [registeredEntry],
      createdAt: nowIso,
      lastContact: leadForm.lastContact || nowDate
    };

    setActiveSalesTask('add_lead');
    try {
      const docRef = await addDoc(collection(db, 'leads'), payload);
      await addDoc(collection(db, 'activities'), {
        leadId: docRef.id,
        companyName: payload.companyName,
        date: nowDate,
        type: 'Lead Registered',
        notes: isAr
          ? `تم تسجيل العميل المحتمل بواسطة ${actorName} (${payload.source})`
          : `Lead registered by ${actorName} (Source: ${payload.source})`,
        createdAt: nowIso,
        createdBy: actorName,
        performedByName: actorName,
        performedById: actorId,
        performedByRole: actorRole
      });
      showSalesNotice(
        isAr ? `تم تسجيل فرصة البيع بنجاح باسم الموظف: ${actorName}` : `Sales lead registered under employee: ${actorName}`,
        'success'
      );
      setActiveSalesTask(null);
      await new Promise((resolve) => setTimeout(resolve, 600));
      setShowAddLeadModal(false);
      resetLeadForm();
    } catch (err) {
      markSaveActionFailure();
      setActiveSalesTask(null);
      handleFirestoreError(err, OperationType.CREATE, 'leads');
    }
  };

  const handleUpdateLead = async (
    id: string,
    updatedFields: Partial<Lead>,
    actionNote?: { action: string; actionAr?: string; details?: string; skipActivityLog?: boolean }
  ) => {
    try {
      const existingLead = leads.find(l => l.id === id) || (selectedLead?.id === id ? selectedLead : undefined);
      const nowIso = new Date().toISOString();
      const nowDate = nowIso.split('T')[0];
      const stageChanged = Boolean(updatedFields.status && existingLead && updatedFields.status !== existingLead.status);

      const inferredAction =
        actionNote?.action ||
        (stageChanged ? `Stage moved: ${existingLead?.status} -> ${updatedFields.status}` : 'Lead Updated');
      const inferredActionAr =
        actionNote?.actionAr ||
        (stageChanged ? `تغيير المرحلة: ${existingLead?.status} -> ${updatedFields.status}` : 'تحديث بيانات الفرصة');
      const inferredDetails =
        actionNote?.details ||
        (updatedFields.lostReason ? `Lost reason: ${updatedFields.lostReason}` : `Action by ${actorName}`);

      const historyEntry: LeadActionHistoryEntry = {
        action: inferredAction,
        actionAr: inferredActionAr,
        performedByName: actorName,
        performedById: actorId,
        performedByRole: actorRole,
        timestamp: nowIso,
        details: inferredDetails
      };

      const mergedHistory = [...(existingLead?.actionHistory || []), historyEntry];
      const finalUpdates: Partial<Lead> = {
        ...updatedFields,
        actionHistory:
          updatedFields.actionHistory && updatedFields.actionHistory !== existingLead?.actionHistory
            ? updatedFields.actionHistory
            : mergedHistory
      };

      await updateDoc(doc(db, 'leads', id), finalUpdates);

      if (!actionNote?.skipActivityLog && stageChanged && existingLead) {
        await addDoc(collection(db, 'activities'), {
          leadId: id,
          companyName: existingLead.companyName,
          date: nowDate,
          type: 'Stage Change',
          notes: `${inferredAction}${updatedFields.lostReason ? ` — Reason: ${updatedFields.lostReason}` : ''}`,
          createdAt: nowIso,
          createdBy: actorName,
          performedByName: actorName,
          performedById: actorId,
          performedByRole: actorRole
        });
      }

      // Update selectedLead locally if matching
      if (selectedLead && selectedLead.id === id) {
        setSelectedLead(prev => prev ? { ...prev, ...finalUpdates } : null);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `leads/${id}`);
    }
  };

  const handleDeleteLead = async (id: string) => {
    const targetLead = leads.find(l => l.id === id) || (selectedLead?.id === id ? selectedLead : undefined);
    const confirmed = await requestPasswordDeletion({
      currentUser,
      actionType: 'LEAD_DELETE',
      entityType: 'lead',
      entityId: id,
      entityLabel: targetLead?.companyName || id,
      changeSummary: `Permanently deleted sales lead "${targetLead?.companyName || id}" (Registered by: ${targetLead?.registeredByName || targetLead?.salesPerson || 'N/A'}, Value: ${targetLead?.estimatedValue || 0} AED)`,
      beforeSnapshot: targetLead || { id }
    });
    if (!confirmed) {
      markSaveActionFailure();
      return false;
    }

    try {
      await deleteDoc(doc(db, 'leads', id));
      showSalesNotice(isAr ? 'تم حذف العميل المحتمل وتسجيل العملية في سجل الإجراءات' : 'Lead deleted and logged in Actions History', 'success');
      if (showLeadDetailsModal) {
        await new Promise((resolve) => setTimeout(resolve, 600));
        setShowLeadDetailsModal(false);
        setSelectedLead(null);
      }
      return true;
    } catch (err) {
      markSaveActionFailure();
      handleFirestoreError(err, OperationType.DELETE, `leads/${id}`);
      return false;
    }
  };

  const handleAddActivity = async (e?: any, customPayload?: Omit<LeadActivity, 'id'>) => {
    if (e && typeof e.preventDefault === 'function') {
      e.preventDefault();
    }

    // Check if e was passed directly as an activity payload object
    const directActivity = (e && typeof e === 'object' && !('preventDefault' in e)) ? (e as Omit<LeadActivity, 'id'>) : customPayload;

    if (directActivity) {
      const effectiveName = directActivity.performedByName || directActivity.createdBy || actorName;
      const effectiveId = directActivity.performedById || actorId;
      const effectiveRole = directActivity.performedByRole || actorRole;
      try {
        await addDoc(collection(db, 'activities'), {
          ...directActivity,
          createdAt: new Date().toISOString(),
          createdBy: directActivity.createdBy || effectiveName,
          performedByName: effectiveName,
          performedById: effectiveId,
          performedByRole: effectiveRole
        });
        if (directActivity.leadId && directActivity.date) {
          await handleUpdateLead(
            directActivity.leadId,
            {
              lastContact: directActivity.date,
              nextAction: directActivity.nextFollowUp || 'Follow up logged'
            },
            {
              action: `Logged ${directActivity.type} Follow-Up`,
              actionAr: `تسجيل متابعة ${directActivity.type}`,
              details: directActivity.notes?.slice(0, 140) || '',
              skipActivityLog: true
            }
          );
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'activities');
      }
      return;
    }

    if (!selectedLead || !selectedLead.id) {
      markSaveActionFailure();
      return;
    }

    setActiveSalesTask('activity');
    try {
      const payload: Omit<LeadActivity, 'id'> = {
        leadId: selectedLead.id,
        companyName: selectedLead.companyName,
        date: activityForm.date,
        type: activityForm.type,
        notes: activityForm.notes,
        nextFollowUp: activityForm.nextFollowUp || undefined,
        createdAt: new Date().toISOString(),
        createdBy: actorName,
        performedByName: actorName,
        performedById: actorId,
        performedByRole: actorRole
      };

      await addDoc(collection(db, 'activities'), payload);

      // Automatically update lead's lastContact and nextAction
      const leadUpdates: Partial<Lead> = {
        lastContact: activityForm.date,
        nextAction: activityForm.nextFollowUp 
          ? `${isAr ? 'متابعة في ' : 'Follow up on '} ${activityForm.nextFollowUp}: ${activityForm.notes.substring(0, 30)}...`
          : selectedLead.nextAction
      };
      await handleUpdateLead(selectedLead.id, leadUpdates, {
        action: `Follow-Up (${activityForm.type})`,
        actionAr: `متابعة (${activityForm.type})`,
        details: activityForm.notes,
        skipActivityLog: true
      });

      showSalesNotice(isAr ? `تم تسجيل المتابعة باسم ${actorName}` : `Follow-up recorded under ${actorName}`, 'success');
      setActiveSalesTask(null);
      await new Promise((resolve) => setTimeout(resolve, 600));
      setShowActivityModal(false);
      setActivityForm({
        type: 'Call',
        notes: '',
        nextFollowUp: '',
        date: new Date().toISOString().split('T')[0]
      });
    } catch (err) {
      markSaveActionFailure();
      setActiveSalesTask(null);
      handleFirestoreError(err, OperationType.CREATE, 'activities');
    }
  };

  const handleSaveSettings = async (targetVal: number, avgVal: number) => {
    try {
      await updateDoc(doc(db, 'sales_settings', 'sales_metrics'), {
        monthlyTarget: targetVal,
        averageContractValue: avgVal,
        updatedAt: new Date().toISOString()
      });
    } catch (err) {
      // If setting document doesn't exist, we can use setDoc or standard setup.
      // But we can update locally since it's just a fallback if it fails.
      setSettings({ monthlyTarget: targetVal, averageContractValue: avgVal });
    }
  };

  // Profitability updates for actual clients
  const handleUpdateClientProfitability = async (
    clientId: string, 
    tech: number, 
    fuel: number, 
    materials: number, 
    time: number
  ) => {
    const client = clients.find(c => c.id === clientId);
    if (!client) return;
    
    // Revenue is defined by pricePerClean * monthly frequency
    const monthlyFrequency = parseInt(client.frequency) || 1;
    const revenue = (client.pricePerClean || 0) * monthlyFrequency;
    const profit = revenue - (tech + fuel + materials + time);

    try {
      await updateDoc(doc(db, 'clients', clientId), {
        technicianCost: tech,
        fuelCost: fuel,
        materialCost: materials,
        timeCost: time,
        profit: profit
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `clients/${clientId}`);
    }
  };

  // Quotation trigger & auto status advancement
  const handleGenerateQuotation = async (e?: any) => {
    if (e && typeof e.preventDefault === 'function') {
      e.preventDefault();
    }
    if (!selectedLead || !selectedLead.id) {
      markSaveActionFailure();
      return;
    }

    setActiveSalesTask('quotation');
    try {
      const calculatedVat = quoteForm.price * 0.05;
      const quotationDetails = {
        branches: quoteForm.branches,
        serviceFrequency: quoteForm.serviceFrequency,
        price: quoteForm.price,
        vat: calculatedVat,
        terms: quoteForm.terms,
        contractDuration: quoteForm.contractDuration,
        sentAt: new Date().toISOString(),
        sentBy: actorName
      };

      // Update lead to 'quotation_sent' and store quote details
      await handleUpdateLead(
        selectedLead.id,
        {
          status: 'quotation_sent',
          estimatedValue: quoteForm.price,
          numBranches: quoteForm.branches,
          quotationDetails,
          nextAction: isAr ? 'متابعة عرض السعر المرسل' : 'Follow up on sent quotation'
        },
        {
          action: 'SLA Quotation Issued',
          actionAr: 'إصدار وإرسال عرض سعر SLA',
          details: `${quoteForm.price} AED/month for ${quoteForm.branches} branches (${quoteForm.contractDuration})`,
          skipActivityLog: true
        }
      );

      // Log activity
      const activityPayload: Omit<LeadActivity, 'id'> = {
        leadId: selectedLead.id,
        companyName: selectedLead.companyName,
        date: new Date().toISOString().split('T')[0],
        type: 'Quotation',
        notes: `Generated and sent quotation: ${quoteForm.price} AED/month for ${quoteForm.branches} branches.`,
        createdAt: new Date().toISOString(),
        createdBy: actorName,
        performedByName: actorName,
        performedById: actorId,
        performedByRole: actorRole
      };
      await addDoc(collection(db, 'activities'), activityPayload);

      showSalesNotice(
        isAr
          ? `تم إنشاء عرض السعر بواسطة ${actorName} وتحديث الحالة إلى "تم إرسال العرض"`
          : `Quotation generated by ${actorName} and lead status updated to "Quotation Sent"`,
        'success'
      );
      setActiveSalesTask(null);
      await new Promise((resolve) => setTimeout(resolve, 600));
      setShowQuotationModal(false);
    } catch (err) {
      markSaveActionFailure();
      setActiveSalesTask(null);
      showSalesNotice(`Error generating quotation: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  };

  const resetLeadForm = () => {
    setLeadForm({
      companyName: '',
      contactPerson: '',
      phone: '',
      location: '',
      numBranches: 1,
      estimatedValue: 0,
      source: 'Google',
      status: 'new',
      lastContact: '',
      nextAction: '',
      salesPerson: currentUser?.name || '',
      notes: '',
      lostReason: ''
    });
  };

  // Helper selectors and formulas
  const uniqueLocations = Array.from(new Set(leads.map(l => l.location).filter(Boolean)));
  const uniqueSalespersons = Array.from(new Set(leads.map(l => l.salesPerson).filter(Boolean)));

  const filteredLeads = leads.filter(lead => {
    const matchesSearch = 
      lead.companyName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      lead.contactPerson.toLowerCase().includes(searchQuery.toLowerCase()) ||
      lead.phone.includes(searchQuery);
    
    const matchesStatus = statusFilter === 'all' || lead.status === statusFilter;
    const matchesLocation = locationFilter === 'all' || lead.location === locationFilter;
    const matchesSalesperson = salespersonFilter === 'all' || lead.salesPerson === salespersonFilter;

    return matchesSearch && matchesStatus && matchesLocation && matchesSalesperson;
  });

  // Metrics calculation
  const totalLeadsCount = leads.length;
  const contactedCount = leads.filter(l => ['contacted', 'meeting_scheduled', 'quotation_sent', 'negotiation', 'won', 'lost'].includes(l.status)).length;
  const meetingsCount = leads.filter(l => ['meeting_scheduled', 'quotation_sent', 'negotiation', 'won'].includes(l.status)).length;
  const quotationsCount = leads.filter(l => ['quotation_sent', 'negotiation', 'won'].includes(l.status)).length;
  const wonCount = leads.filter(l => l.status === 'won').length;

  const conversionRate = totalLeadsCount > 0 ? (wonCount / totalLeadsCount) * 100 : 0;
  const pipelineValue = leads
    .filter(l => l.status !== 'lost' && l.status !== 'won')
    .reduce((sum, l) => sum + (l.estimatedValue || 0), 0);

  const wonMonthlyRevenueValue = leads
    .filter(l => l.status === 'won')
    .reduce((sum, l) => sum + (l.estimatedValue || 0), 0);

  // Overdue follow-up check (Today is July 20, 2026 as per metadata)
  const currentDateStr = '2026-07-20';
  const getOverdueActivities = () => {
    return activities.filter(act => {
      if (!act.nextFollowUp) return false;
      // If there is a next follow-up and it's <= today, and no newer activity exists for this lead
      const followDate = new Date(act.nextFollowUp);
      const today = new Date(currentDateStr);
      return followDate <= today;
    });
  };

  // Profitability Stats
  const profitableClients = clients
    .map(c => {
      const monthlyFrequency = parseInt(c.frequency) || 1;
      const revenue = (c.pricePerClean || 0) * monthlyFrequency;
      const t = c.technicianCost || 0;
      const f = c.fuelCost || 0;
      const m = c.materialCost || 0;
      const tm = c.timeCost || 0;
      const profit = c.profit !== undefined ? c.profit : (revenue - (t + f + m + tm));
      const margin = revenue > 0 ? (profit / revenue) * 100 : 0;
      return { ...c, revenue, profit, margin, t, f, m, tm };
    })
    .sort((a, b) => b.profit - a.profit);

  // Profitability Portfolio Dashboard Metrics (computed over ALL active contracts)
  const profTotalRevenue = profitableClients.reduce((sum, c) => sum + c.revenue, 0);
  const profTotalNetProfit = profitableClients.reduce((sum, c) => sum + c.profit, 0);
  const profOverallMargin = profTotalRevenue > 0 ? (profTotalNetProfit / profTotalRevenue) * 100 : 0;

  const profTotalTechCost = profitableClients.reduce((sum, c) => sum + c.t, 0);
  const profTotalFuelCost = profitableClients.reduce((sum, c) => sum + c.f, 0);
  const profTotalMaterialCost = profitableClients.reduce((sum, c) => sum + c.m, 0);
  const profTotalOverheadCost = profitableClients.reduce((sum, c) => sum + c.tm, 0);
  const profTotalCost = profTotalTechCost + profTotalFuelCost + profTotalMaterialCost + profTotalOverheadCost;

  const profHighMarginCount = profitableClients.filter(c => c.margin >= 50).length;
  const profMediumMarginCount = profitableClients.filter(c => c.margin >= 30 && c.margin < 50).length;
  const profLowMarginCount = profitableClients.filter(c => c.margin < 30).length;

  // Filtered and Sorted list for display in the table/cards
  const filteredProfitableClients = profitableClients.filter(c => {
    const term = profSearchQuery.toLowerCase();
    const matchesSearch = c.name.toLowerCase().includes(term) || 
                          (c.nameAr && c.nameAr.toLowerCase().includes(term)) ||
                          (c.location && c.location.toLowerCase().includes(term));
    
    const matchesMargin = profMarginFilter === 'all' || 
                          (profMarginFilter === 'high' && c.margin >= 50) ||
                          (profMarginFilter === 'medium' && c.margin >= 30 && c.margin < 50) ||
                          (profMarginFilter === 'low' && c.margin < 30);
                          
    const matchesLocation = profLocationFilter === 'all' || c.location === profLocationFilter;
    
    return matchesSearch && matchesMargin && matchesLocation;
  }).sort((a, b) => {
    if (profSortBy === 'profit_desc') return b.profit - a.profit;
    if (profSortBy === 'profit_asc') return a.profit - b.profit;
    if (profSortBy === 'revenue_desc') return b.revenue - a.revenue;
    if (profSortBy === 'margin_desc') return b.margin - a.margin;
    if (profSortBy === 'name_asc') return a.name.localeCompare(b.name);
    return 0;
  });

  const profUniqueLocations = Array.from(new Set(clients.map(c => c.location).filter(Boolean)));

  return (
    <div className="w-full space-y-6">
      {/* Title block */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-5 rounded-2xl shadow-sm">
        <div>
          <h2 className="text-xl md:text-2xl font-black text-slate-900 dark:text-emerald-400 tracking-tight flex items-center gap-2">
            <Briefcase className="w-6 h-6 text-indigo-600 dark:text-emerald-400" />
            {isAr ? 'مركز قيادة المبيعات والعقود' : 'Sales Leads & Pipelines'}
            <span className="text-[10px] bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 px-2.5 py-0.5 rounded-full font-bold uppercase tracking-wider">
              {isAr ? 'مستكشف الصفقات' : 'Leads Engine'}
            </span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
            {isAr 
              ? 'تتبع فرص المبيعات، ومطابقة عروض الأسعار، وتدقيق ربحية العملاء والجدولة.'
              : 'Track restaurant leads, generate instant PDF SLA quotes, schedule automated follow-ups, and audit client profitability.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canExportReports && (
            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(new CustomEvent('wingi-open-export-center', { detail: { tab: 'leads' } }));
              }}
              className="flex items-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-black uppercase tracking-wider transition shadow-sm cursor-pointer border border-slate-700"
              title={isAr ? 'تصدير دليل العملاء المحتملين (Excel / PDF)' : 'Export Leads Directory (Excel / PDF)'}
            >
              <Download className="w-4 h-4 text-amber-400" />
              <span>{isAr ? 'تصدير الفرص (Excel / PDF)' : 'Export Leads'}</span>
            </button>
          )}
          <button
            onClick={() => {
              resetLeadForm();
              setShowAddLeadModal(true);
            }}
            className="flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition shadow-sm cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{isAr ? 'إضافة عميل محتمل' : 'New Sales Lead'}</span>
          </button>
        </div>
      </div>

      {salesNotice && (
        <div className={`px-4 py-3 rounded-xl border text-xs font-bold flex items-center justify-between gap-3 ${
          salesNotice.type === 'success'
            ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
            : salesNotice.type === 'error'
            ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
            : 'bg-indigo-50 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800 text-indigo-800 dark:text-indigo-300'
        }`}>
          <span>{salesNotice.text}</span>
          <button type="button" onClick={() => setSalesNotice(null)} className="opacity-60 hover:opacity-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Origin-Aware Sub-Tab Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <OriginAwareMenu
          items={[
            {
              id: 'dashboard',
              label: isAr ? 'نظرة عامة' : 'Overview',
              description: isAr ? 'مؤشرات الأداء والأهداف' : 'KPIs & sales summary',
              icon: TrendingUp,
              iconColorClass: 'text-[#0d949b] dark:text-[#4ad6dc]',
              group: isAr ? 'المبيعات والفرص' : 'Pipeline',
            },
            {
              id: 'kanban',
              label: isAr ? 'لوحة الصفقات' : 'Deals Board',
              description: isAr ? 'مراحل البيع بالسحب والإفلات' : 'Visual pipeline stages',
              icon: Layers,
              iconColorClass: 'text-sky-600 dark:text-sky-400',
              group: isAr ? 'المبيعات والفرص' : 'Pipeline',
            },
            {
              id: 'database',
              label: isAr ? 'جميع الفرص' : 'All Leads',
              description: isAr ? 'البحث وجهات الاتصال' : 'Searchable leads list',
              icon: Users,
              iconColorClass: 'text-emerald-600 dark:text-emerald-400',
              group: isAr ? 'المبيعات والفرص' : 'Pipeline',
            },
            {
              id: 'activities',
              label: isAr ? 'المتابعات' : 'Follow-ups',
              description: isAr ? 'المكالمات والمهام القادمة' : 'Tasks & call timeline',
              icon: ActivityIcon,
              iconColorClass: 'text-amber-600 dark:text-amber-400',
              group: isAr ? 'التواصل' : 'Outreach',
            },
            {
              id: 'call_copilot',
              label: isAr ? 'استوديو الاتصال الذكي' : 'AI Call Studio',
              description: isAr ? 'نصوص ومساعد المكالمات' : 'Scripts & live copilot',
              icon: PhoneCall,
              iconColorClass: 'text-indigo-600 dark:text-indigo-400',
              group: isAr ? 'التواصل' : 'Outreach',
            },
            {
              id: 'profitability',
              label: isAr ? 'الربحية' : 'Profitability',
              description: isAr ? 'الهوامش وعائد العملاء' : 'Margins & account ROI',
              icon: PieChart,
              iconColorClass: 'text-purple-600 dark:text-purple-400',
              group: isAr ? 'الأرقام والتخطيط' : 'Numbers',
            },
            {
              id: 'calculator',
              label: isAr ? 'حاسبة الأهداف' : 'Goal Calculator',
              description: isAr ? 'تخطيط الإيرادات المستهدفة' : 'Revenue target planner',
              icon: Calculator,
              iconColorClass: 'text-slate-600 dark:text-slate-300',
              group: isAr ? 'الأرقام والتخطيط' : 'Numbers',
            },
          ] as OriginAwareMenuItem[]}
          activeId={activeTab}
          onSelect={(id) => setActiveTab(id as any)}
          language={isAr ? 'ar' : 'en'}
          menuTitle={isAr ? 'أقسام المبيعات' : 'Sales Sections'}
          menuWidth={295}
          ariaLabel={isAr ? 'قائمة أقسام المبيعات' : 'Sales Sub-Tabs'}
        />
      </div>

      {/* Main Container */}
      <div className="w-full">
        <AnimatePresence mode="wait">
          {/* 1. DASHBOARD TAB */}
          {activeTab === 'dashboard' && (
            <motion.div 
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="space-y-6"
            >
              {/* Highlight alerts */}
              {getOverdueActivities().length > 0 && (
                <div className="p-4 bg-rose-50 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-900/40 rounded-xl flex items-start gap-3 text-rose-800 dark:text-rose-400">
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="text-xs font-black uppercase tracking-wider">{isAr ? 'متابعات مبيعات مستحقة اليوم!' : 'Action Required: Due Follow-ups Today'}</h4>
                    <p className="text-[11px] mt-1 font-medium">
                      {isAr 
                        ? `لديك ${getOverdueActivities().length} متابعة مبيعات تحتاج إلى إجراء فوري لتجنب خسارة العميل المحتمل.`
                        : `You have ${getOverdueActivities().length} sales follow-ups overdue or due today. Reach out to restaurant leads to keep negotiations warm.`}
                    </p>
                  </div>
                </div>
              )}

              {/* Stats Widgets */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-5 rounded-2xl flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">{isAr ? 'إجمالي الفرص' : 'Total Pipeline Leads'}</span>
                    <span className="text-2xl font-black text-slate-900 dark:text-white mt-1 block">{totalLeadsCount}</span>
                  </div>
                  <div className="p-3.5 bg-blue-50 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400 rounded-xl">
                    <Building className="w-5 h-5" />
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-5 rounded-2xl flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">{isAr ? 'قيمة الفرص المعلقة' : 'Pending Pipeline Value'}</span>
                    <span className="text-2xl font-black text-slate-900 dark:text-white mt-1 block">
                      {pipelineValue.toLocaleString()} <span className="text-xs font-medium">AED</span>
                    </span>
                  </div>
                  <div className="p-3.5 bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400 rounded-xl">
                    <DollarSign className="w-5 h-5" />
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-5 rounded-2xl flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">{isAr ? 'الإيرادات المحققة المضافة' : 'Won Monthly Revenue'}</span>
                    <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1 block">
                      {wonMonthlyRevenueValue.toLocaleString()} <span className="text-xs font-medium">AED/mo</span>
                    </span>
                  </div>
                  <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 rounded-xl">
                    <TrendingUp className="w-5 h-5" />
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-5 rounded-2xl flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">{isAr ? 'نسبة إغلاق الصفقات' : 'Lead Conversion Rate'}</span>
                    <span className="text-2xl font-black text-indigo-600 dark:text-indigo-400 mt-1 block">
                      {conversionRate.toFixed(1)}%
                    </span>
                  </div>
                  <div className="p-3.5 bg-indigo-50 dark:bg-indigo-950/30 text-indigo-600 dark:text-indigo-400 rounded-xl">
                    <Percent className="w-5 h-5" />
                  </div>
                </div>
              </div>

              {/* Conversion Funnel & Target Tracker */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* 1. Target Progress */}
                <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-5 rounded-2xl flex flex-col justify-between">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center gap-1.5">
                      <Target className="w-4 h-4 text-indigo-600" />
                      {isAr ? 'مؤشر تحقيق مستهدفات المبيعات' : 'Sales Target Tracker'}
                    </h3>
                    <div className="mt-5 space-y-4">
                      <div>
                        <div className="flex justify-between text-xs font-medium text-slate-500 mb-1.5">
                          <span>{isAr ? 'الإيرادات المحققة الجديدة' : 'Won Revenue This Month'}</span>
                          <span className="font-bold text-slate-800 dark:text-slate-200">{wonMonthlyRevenueValue} / {settings.monthlyTarget} AED</span>
                        </div>
                        <div className="w-full bg-slate-100 dark:bg-slate-800 h-3 rounded-full overflow-hidden">
                          <div 
                            className="bg-emerald-500 h-full transition-all duration-500"
                            style={{ width: `${Math.min(100, (wonMonthlyRevenueValue / (settings.monthlyTarget || 1)) * 100)}%` }}
                          />
                        </div>
                        <span className="text-[10px] text-slate-400 mt-1 block">
                          {((wonMonthlyRevenueValue / (settings.monthlyTarget || 1)) * 100).toFixed(1)}% {isAr ? 'من المستهدف الإجمالي' : 'of monthly sales target reached'}
                        </span>
                      </div>

                      <div className="bg-slate-50 dark:bg-slate-800 p-4 rounded-xl space-y-1.5">
                        <span className="text-[10px] font-bold text-slate-400 block uppercase tracking-wide">{isAr ? 'معايير حساب الصفقات' : 'Sales Benchmarks'}</span>
                        <div className="flex justify-between text-xs">
                          <span className="text-slate-500">{isAr ? 'مستهدف الشهر الحالي:' : 'Monthly Target:'}</span>
                          <span className="font-mono font-bold">{settings.monthlyTarget} AED</span>
                        </div>
                        <div className="flex justify-between text-xs">
                          <span className="text-slate-500">{isAr ? 'متوسط قيمة العقد:' : 'Average Contract:'}</span>
                          <span className="font-mono font-bold">{settings.averageContractValue} AED/mo</span>
                        </div>
                      </div>
                    </div>
                  </div>
                  <button 
                    onClick={() => setActiveTab('calculator')}
                    className="w-full mt-4 text-center py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-[11px] font-bold uppercase tracking-wider transition cursor-pointer"
                  >
                    {isAr ? 'فتح حاسبة المستهدفات بالتفصيل' : 'Launch Customer Calculator'}
                  </button>
                </div>

                {/* 2. Funnel Analysis */}
                <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-5 rounded-2xl">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center gap-1.5">
                    <ActivityIcon className="w-4 h-4 text-emerald-500" />
                    {isAr ? 'قمع مبيعات المطاعم' : 'Restaurant Sales Conversion Funnel'}
                  </h3>
                  <div className="mt-5 space-y-3.5">
                    {[
                      { label: 'Leads Created (Total opportunities)', labelAr: 'الفرص المدخلة في النظام', count: totalLeadsCount, pct: 100, color: 'bg-blue-500' },
                      { label: 'Contacted (Warm outreach)', labelAr: 'تم التواصل معهم', count: contactedCount, pct: totalLeadsCount > 0 ? (contactedCount / totalLeadsCount) * 100 : 0, color: 'bg-amber-500' },
                      { label: 'Meetings Scheduled (Site visit/inspection)', labelAr: 'تم تحديد موعد ومقابلة', count: meetingsCount, pct: totalLeadsCount > 0 ? (meetingsCount / totalLeadsCount) * 100 : 0, color: 'bg-indigo-500' },
                      { label: 'Quotations Sent (SLA offers out)', labelAr: 'عروض أسعار معلقة مرسلة', count: quotationsCount, pct: totalLeadsCount > 0 ? (quotationsCount / totalLeadsCount) * 100 : 0, color: 'bg-purple-500' },
                      { label: 'Won Client (Contract signed)', labelAr: 'عقود تم ربحها وتوقيعها', count: wonCount, pct: totalLeadsCount > 0 ? (wonCount / totalLeadsCount) * 100 : 0, color: 'bg-emerald-500' }
                    ].map((step, idx) => (
                      <div key={idx} className="space-y-1">
                        <div className="flex justify-between items-center text-xs text-slate-500">
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {isAr ? step.labelAr : step.label}
                          </span>
                          <span className="font-mono text-[11px] font-bold bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded text-slate-700 dark:text-slate-300">
                            {step.count} {isAr ? 'فرص' : 'leads'} ({step.pct.toFixed(0)}%)
                          </span>
                        </div>
                        <div className="w-full bg-slate-100 dark:bg-slate-800 h-4 rounded overflow-hidden flex">
                          <div 
                            className={`${step.color} h-full text-[9px] text-white flex items-center justify-end pr-2 font-black`}
                            style={{ width: `${step.pct}%`, minWidth: step.count > 0 ? '5%' : '0%' }}
                          >
                            {step.pct > 15 && `${step.pct.toFixed(0)}%`}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Best prospects / Immediate Actions */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Due Follow ups */}
                <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-5 rounded-2xl">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-rose-500" />
                      {isAr ? 'متابعات مستحقة فورا' : 'Urgent Follow-Ups List'}
                    </span>
                    <span className="text-[10px] px-2 py-0.5 bg-rose-50 text-rose-700 rounded-full font-bold">
                      {getOverdueActivities().length}
                    </span>
                  </h3>
                  <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800 max-h-[300px] overflow-y-auto pr-1">
                    {getOverdueActivities().length === 0 ? (
                      <div className="text-center py-8 text-slate-400 text-xs">
                        {isAr ? 'لا توجد متابعات مستحقة اليوم. رائع!' : 'No pending followups. Great job!'}
                      </div>
                    ) : (
                      getOverdueActivities().map((act) => {
                        const leadObj = leads.find(l => l.id === act.leadId);
                        return (
                          <div key={act.id} className="py-3 flex justify-between items-start gap-3">
                            <div>
                              <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">{act.companyName}</h4>
                              <p className="text-[11px] text-slate-500 mt-1">
                                <span className="font-bold text-indigo-600">{act.type}</span>: {act.notes}
                              </p>
                              <div className="flex flex-wrap items-center gap-2 mt-1">
                                <span className="text-[10px] text-rose-500 font-mono">
                                  {isAr ? 'تاريخ الاستحقاق:' : 'Due:'} {act.nextFollowUp}
                                </span>
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 font-bold">
                                  {isAr ? 'بواسطة:' : 'By:'} {act.performedByName || act.createdBy || '—'}
                                </span>
                              </div>
                            </div>
                            <button
                              onClick={() => {
                                if (leadObj) {
                                  setSelectedLead(leadObj);
                                  setShowLeadDetailsModal(true);
                                }
                              }}
                              className="px-2.5 py-1 text-[10px] font-bold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition"
                            >
                              {isAr ? 'تحديث' : 'Action'}
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Performance by source */}
                <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-5 rounded-2xl">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center gap-1.5">
                    <PieChart className="w-4 h-4 text-indigo-500" />
                    {isAr ? 'تحليل مصادر العملاء' : 'Lead Sources Breakdown'}
                  </h3>
                  <div className="mt-4 space-y-4">
                    {['Walk-in', 'Google', 'Referral', 'WhatsApp', 'Direct outreach'].map((src) => {
                      const totalSrc = leads.filter(l => l.source === src).length;
                      const wonSrc = leads.filter(l => l.source === src && l.status === 'won').length;
                      const pct = totalLeadsCount > 0 ? (totalSrc / totalLeadsCount) * 100 : 0;
                      return (
                        <div key={src} className="flex items-center justify-between text-xs">
                          <div className="flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full bg-indigo-600" />
                            <span className="font-medium text-slate-700 dark:text-slate-300">{src}</span>
                          </div>
                          <div className="flex items-center gap-3 font-mono">
                            <span className="text-slate-400">({totalSrc} leads, {wonSrc} won)</span>
                            <span className="font-bold text-slate-800 dark:text-slate-200">{pct.toFixed(0)}%</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {/* 2. PIPELINE KANBAN BOARD TAB */}
          {activeTab === 'kanban' && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="space-y-4"
            >
              <div className="p-4 bg-indigo-50/50 dark:bg-slate-900 border border-indigo-100/50 dark:border-slate-800 rounded-xl flex items-center justify-between text-xs font-medium">
                <span className="text-indigo-800 dark:text-indigo-400 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" />
                  {isAr ? 'نظام السحب والإفلات البصري للمبيعات' : 'Visual Drag-and-Drop Pipeline Planner'}
                </span>
                <span className="font-bold text-indigo-900 dark:text-indigo-300">
                  {isAr ? 'مجموع الفرص المعلقة: ' : 'Active Pipeline Potential: '} {pipelineValue} AED
                </span>
              </div>

              {/* Kanban Columns */}
              <div className="flex gap-4 overflow-x-auto pb-4 scrollbar-thin">
                {PIPELINE_STAGES.map((col) => {
                  const stageLeads = leads.filter(l => l.status === col.id);
                  const stageValueSum = stageLeads.reduce((sum, l) => sum + (l.estimatedValue || 0), 0);

                  return (
                    <div 
                      key={col.id} 
                      className="w-72 shrink-0 bg-slate-50 dark:bg-slate-900/60 p-3 rounded-2xl border border-slate-100 dark:border-slate-800 flex flex-col max-h-[600px]"
                    >
                      {/* Column Header */}
                      <div className="flex justify-between items-center pb-3 border-b border-slate-200/50 dark:border-slate-800/80 mb-3">
                        <div>
                          <h4 className="text-[11px] font-black tracking-widest text-slate-700 dark:text-slate-200 uppercase">
                            {isAr ? col.labelAr : col.label}
                          </h4>
                          <span className="text-[10px] text-slate-400 font-mono">
                            {stageLeads.length} {isAr ? 'فرصة' : 'leads'}
                          </span>
                        </div>
                        <span className="text-[10px] px-2 py-0.5 font-bold font-mono bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 rounded-md">
                          {stageValueSum} AED
                        </span>
                      </div>

                      {/* Column Cards */}
                      <div className="space-y-3 overflow-y-auto flex-1 pr-1 pb-1">
                        {stageLeads.length === 0 ? (
                          <div className="text-center py-10 text-[10px] text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                            {isAr ? 'لا توجد صفقات هنا' : 'Drop a card here'}
                          </div>
                        ) : (
                          stageLeads.map((lead) => (
                            <div
                              key={lead.id}
                              onClick={() => {
                                setSelectedLead(lead);
                                setShowLeadDetailsModal(true);
                              }}
                              className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800/80 p-3.5 rounded-xl hover:shadow-sm hover:border-indigo-200 dark:hover:border-slate-700 transition cursor-pointer space-y-2 group"
                            >
                              <div className="flex justify-between items-start gap-2">
                                <h5 className="text-xs font-bold text-slate-900 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-emerald-400 transition">
                                  {lead.companyName}
                                </h5>
                                <span className="text-[10px] font-mono font-bold text-indigo-600 dark:text-emerald-400 shrink-0">
                                  {lead.estimatedValue} AED
                                </span>
                              </div>

                              <div className="space-y-1 text-[10px] text-slate-500">
                                <div className="flex items-center gap-1">
                                  <MapPin className="w-3 h-3 text-slate-400" />
                                  <span>{lead.location}</span>
                                </div>
                                <div className="flex items-center gap-1">
                                  <User className="w-3 h-3 text-slate-400" />
                                  <span>{lead.contactPerson}</span>
                                </div>
                                <div className="flex items-center gap-1 text-indigo-600 dark:text-indigo-400 font-bold">
                                  <UserCheck className="w-3 h-3 shrink-0" />
                                  <span>
                                    {isAr ? 'مسجل باسم:' : 'Reg:'} {lead.registeredByName || lead.salesPerson || '—'}
                                  </span>
                                </div>
                                {lead.nextAction && (
                                  <div className="mt-1.5 p-1.5 bg-slate-50 dark:bg-slate-800 rounded border border-slate-100 dark:border-slate-800 text-[9px] text-slate-600 dark:text-slate-400">
                                    <span className="font-semibold block">{isAr ? 'الإجراء التالي:' : 'Next Action:'}</span>
                                    <span>{lead.nextAction}</span>
                                  </div>
                                )}
                              </div>

                              {/* Quick Move Tools */}
                              <div className="flex justify-end gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800 mt-1.5 opacity-0 group-hover:opacity-100 transition duration-200">
                                {PIPELINE_STAGES.filter(p => p.id !== col.id).slice(0, 3).map((stg) => (
                                  <button
                                    key={stg.id}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (lead.id) handleUpdateLead(lead.id, { status: stg.id });
                                    }}
                                    className="px-1.5 py-0.5 text-[8px] font-black uppercase tracking-wider rounded bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-200 text-slate-500 hover:text-indigo-700 dark:bg-slate-800 dark:border-slate-700 transition"
                                  >
                                    → {isAr ? stg.labelAr.substring(0, 8) : stg.label.substring(0, 8)}
                                  </button>
                                ))}
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </motion.div>
          )}

          {/* 3. LEADS DATABASE TAB */}
          {activeTab === 'database' && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="space-y-4"
            >
              {/* Search & filters */}
              <div className="p-4 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl flex flex-wrap items-center justify-between gap-3">
                <LiquidGlassSearch
                  value={searchQuery}
                  onChange={setSearchQuery}
                  language={isAr ? 'ar' : 'en'}
                  align="start"
                  ariaLabel={isAr ? 'البحث باسم المطعم أو جهة الاتصال أو الهاتف' : 'Search restaurant, contact person, phone'}
                  expandedWidthClass="w-[min(320px,calc(100vw-4rem))] sm:w-[290px]"
                />

                <div className="flex flex-wrap gap-2">
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold"
                  >
                    <option value="all">{isAr ? "كل الحالات" : "All Statuses"}</option>
                    {PIPELINE_STAGES.map(s => (
                      <option key={s.id} value={s.id}>{isAr ? s.labelAr : s.label}</option>
                    ))}
                  </select>

                  <select
                    value={locationFilter}
                    onChange={(e) => setLocationFilter(e.target.value)}
                    className="px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold"
                  >
                    <option value="all">{isAr ? "كل المواقع" : "All Locations"}</option>
                    {uniqueLocations.map(l => (
                      <option key={l} value={l}>{l}</option>
                    ))}
                  </select>

                  <select
                    value={salespersonFilter}
                    onChange={(e) => setSalespersonFilter(e.target.value)}
                    className="px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold"
                  >
                    <option value="all">{isAr ? "كل البائعين" : "All Salespersons"}</option>
                    {uniqueSalespersons.map(s => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Table list + Mobile cards */}
              <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
                {/* Mobile Stacked Cards (<768px) */}
                <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800/80">
                  {filteredLeads.length === 0 ? (
                    <div className="text-center py-10 text-slate-400 text-xs">
                      {isAr ? 'لا توجد فرص مطابقة للبحث' : 'No matching leads found.'}
                    </div>
                  ) : (
                    filteredLeads.map((lead) => {
                      const stage = PIPELINE_STAGES.find(s => s.id === lead.status);
                      return (
                        <div key={`mob-${lead.id}`} className="p-4 space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 dark:text-white text-sm truncate">{lead.companyName}</div>
                              <div className="text-[11px] text-slate-500 mt-0.5">{lead.location}</div>
                            </div>
                            <span className={`text-[9px] px-2.5 py-1 rounded-full font-black uppercase tracking-wider border shrink-0 whitespace-nowrap ${stage?.color}`}>
                              {isAr ? stage?.labelAr : stage?.label}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-2 bg-slate-50 dark:bg-slate-800/40 rounded-xl p-2.5 text-[11px] tabular-nums">
                            <div>
                              <span className="text-[9px] uppercase font-bold text-slate-400 block">{isAr ? 'جهة الاتصال' : 'Contact'}</span>
                              <span className="font-semibold text-slate-800 dark:text-slate-200 block truncate">{lead.contactPerson}</span>
                              <span className="text-[10px] text-slate-400 font-mono">{lead.phone}</span>
                            </div>
                            <div className={isAr ? 'text-left' : 'text-right'}>
                              <span className="text-[9px] uppercase font-bold text-slate-400 block">{isAr ? 'القيمة / الفروع' : 'Est Value / Branches'}</span>
                              <span className="font-bold font-mono text-indigo-600 dark:text-emerald-400 block">{lead.estimatedValue} AED</span>
                              <span className="text-[10px] text-slate-500 font-mono">{lead.numBranches} {isAr ? 'فروع' : 'branches'}</span>
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-0.5 text-[10px]">
                            <div className="text-slate-500 truncate">
                              <span className="font-bold text-indigo-700 dark:text-indigo-300">{lead.registeredByName || lead.salesPerson || '—'}</span>
                              {lead.createdAt && (
                                <span className="font-mono text-slate-400 ml-2">{new Date(lead.createdAt).toLocaleDateString()}</span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                onClick={() => {
                                  setSelectedLead(lead);
                                  setShowLeadDetailsModal(true);
                                }}
                                className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg transition cursor-pointer"
                                title={isAr ? 'عرض التفاصيل' : 'View details'}
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                              <SaveActionButton
                                compact
                                onClick={() => handleDeleteLead(lead.id!)}
                                className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                                title={isAr ? 'حذف' : 'Delete'}
                              >
                                <Trash2 className="w-4 h-4" />
                              </SaveActionButton>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse tabular-nums">
                    <thead>
                      <tr className="bg-slate-500 dark:bg-slate-800/50 border-b border-slate-100 dark:border-slate-800 text-slate-400 dark:text-slate-400 uppercase text-[9px] font-black tracking-widest">
                        <th className="p-4">{isAr ? 'المطعم' : 'Restaurant Name'}</th>
                        <th className="p-4">{isAr ? 'الموقع' : 'Location'}</th>
                        <th className="p-4">{isAr ? 'جهة الاتصال' : 'Contact'}</th>
                        <th className="p-4">{isAr ? 'مسجل باسم الموظف' : 'Registered By'}</th>
                        <th className="p-4">{isAr ? 'الفروع' : 'Branches'}</th>
                        <th className="p-4">{isAr ? 'القيمة المتوقعة' : 'Est Value'}</th>
                        <th className="p-4">{isAr ? 'الحالة' : 'Status'}</th>
                        <th className="p-4">{isAr ? 'تاريخ الإضافة' : 'Created'}</th>
                        <th className="p-4 text-center">{isAr ? 'إجراءات' : 'Actions'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {filteredLeads.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="text-center py-12 text-slate-400">
                            {isAr ? 'لا توجد فرص مطابقة للبحث' : 'No matching leads found.'}
                          </td>
                        </tr>
                      ) : (
                        filteredLeads.map((lead) => {
                          const stage = PIPELINE_STAGES.find(s => s.id === lead.status);
                          return (
                            <tr key={lead.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40 transition">
                              <td className="p-4 font-bold text-slate-900 dark:text-white">
                                {lead.companyName}
                              </td>
                              <td className="p-4 text-slate-500">
                                {lead.location}
                              </td>
                              <td className="p-4">
                                <div className="font-medium text-slate-800 dark:text-slate-200">{lead.contactPerson}</div>
                                <div className="text-[10px] text-slate-400 font-mono mt-0.5">{lead.phone}</div>
                              </td>
                              <td className="p-4">
                                <div className="font-bold text-indigo-700 dark:text-indigo-300">
                                  {lead.registeredByName || lead.salesPerson || '—'}
                                </div>
                                {lead.registeredByRole && (
                                  <div className="text-[9px] text-slate-400 uppercase font-mono">{lead.registeredByRole}</div>
                                )}
                              </td>
                              <td className="p-4 font-mono font-bold text-slate-600 dark:text-slate-400">
                                {lead.numBranches}
                              </td>
                              <td className="p-4 font-bold font-mono text-indigo-600 dark:text-emerald-400 whitespace-nowrap">
                                {lead.estimatedValue} AED
                              </td>
                              <td className="p-4">
                                <span className={`text-[9px] px-2.5 py-1 rounded-full font-black uppercase tracking-wider border whitespace-nowrap ${stage?.color}`}>
                                  {isAr ? stage?.labelAr : stage?.label}
                                </span>
                              </td>
                              <td className="p-4 text-slate-400 font-mono text-[10px] whitespace-nowrap">
                                {lead.createdAt ? new Date(lead.createdAt).toLocaleDateString() : '-'}
                              </td>
                              <td className="p-4 text-center">
                                <div className="flex justify-center gap-2">
                                  <button
                                    onClick={() => {
                                      setSelectedLead(lead);
                                      setShowLeadDetailsModal(true);
                                    }}
                                    className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg transition"
                                    title={isAr ? 'عرض التفاصيل' : 'View details'}
                                  >
                                    <Eye className="w-4 h-4" />
                                  </button>
                                  <SaveActionButton
                                    compact
                                    onClick={() => handleDeleteLead(lead.id!)}
                                    className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                                    title={isAr ? 'حذف' : 'Delete'}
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
              </div>
            </motion.div>
          )}

          {/* 4. ACTIVITIES LOG TAB */}
          {activeTab === 'activities' && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="space-y-4"
            >
              <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-5 rounded-2xl">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-3">
                  {isAr ? 'سجل الأنشطة والاتصالات الأخير' : 'Master Sales Activity Log'}
                </h3>
                <div className="mt-4 space-y-4 max-h-[500px] overflow-y-auto pr-1">
                  {activities.length === 0 ? (
                    <div className="text-center py-12 text-slate-400">
                      {isAr ? 'لا توجد أنشطة مسجلة بعد' : 'No sales activities logged yet.'}
                    </div>
                  ) : (
                    activities.map((act) => (
                      <div key={act.id} className="flex gap-4 items-start p-3 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-100 dark:border-slate-800">
                        <div className="p-2 bg-indigo-50 dark:bg-indigo-950 text-indigo-600 rounded-lg shrink-0">
                          <ActivityIcon className="w-4.5 h-4.5" />
                        </div>
                        <div className="flex-1 space-y-1">
                          <div className="flex justify-between items-start">
                            <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                              {act.companyName}
                            </h4>
                            <span className="text-[10px] font-mono text-slate-400">
                              {act.date}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300">
                            <span className="font-bold text-indigo-600 uppercase tracking-wider text-[10px]">{act.type}</span>: {act.notes}
                          </p>
                          {act.nextFollowUp && (
                            <span className="text-[10px] font-bold text-rose-500 font-mono block">
                              {isAr ? 'المتابعة القادمة:' : 'Next Follow-up:'} {act.nextFollowUp}
                            </span>
                          )}
                          <span className="text-[10px] text-indigo-700 dark:text-indigo-300 font-bold inline-flex items-center gap-1 mt-0.5">
                            <UserCheck className="w-3 h-3" />
                            {isAr ? 'تم التنفيذ بواسطة:' : 'Action by:'} {act.performedByName || act.createdBy || '—'}
                            {act.performedByRole ? ` (${act.performedByRole})` : ''}
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </motion.div>
          )}

          {/* 5. PROFITABILITY TAB */}
          {activeTab === 'profitability' && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="space-y-6"
            >
              {/* Portfolio Dashboard */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {/* Main KPIs */}
                <div className="md:col-span-2 bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-6 rounded-2xl shadow-sm space-y-4">
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-200 border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center gap-2">
                    <PieChart className="w-4.5 h-4.5 text-indigo-600 dark:text-emerald-400" />
                    {isAr ? 'لوحة أداء أرباح عقود الخدمات (SLA)' : 'SLA Contract Profitability Dashboard'}
                  </h3>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
                    <div className="p-4 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-100 dark:border-slate-800">
                      <span className="text-[9px] font-bold text-slate-455 dark:text-slate-400 block uppercase tracking-wider">{isAr ? 'إيرادات العقود الشهرية' : 'Portfolio Monthly Revenue'}</span>
                      <span className="text-xl font-black text-slate-950 dark:text-white mt-1 block font-mono">
                        {profTotalRevenue.toLocaleString()} <span className="text-xs font-medium">AED</span>
                      </span>
                      <span className="text-[10px] text-slate-400 mt-1 block font-medium">
                        {profitableClients.length} {isAr ? 'عقود نشطة' : 'Active contracts'}
                      </span>
                    </div>

                    <div className="p-4 bg-emerald-50/40 dark:bg-emerald-950/20 rounded-xl border border-emerald-100/50 dark:border-emerald-900/30">
                      <span className="text-[9px] font-bold text-emerald-600 dark:text-emerald-400 block uppercase tracking-wider">{isAr ? 'صافي الأرباح المقدرة' : 'Portfolio Net Profit'}</span>
                      <span className="text-xl font-black text-emerald-600 dark:text-emerald-400 mt-1 block font-mono">
                        {profTotalNetProfit.toLocaleString()} <span className="text-xs font-medium">AED</span>
                      </span>
                      <span className="text-[10px] text-emerald-500 mt-1 block font-medium">
                        {isAr ? 'عائد أرباح إيجابي' : 'Positive contract yield'}
                      </span>
                    </div>

                    <div className="p-4 bg-indigo-50/40 dark:bg-indigo-950/20 rounded-xl border border-indigo-100/50 dark:border-indigo-900/30">
                      <span className="text-[9px] font-bold text-indigo-600 dark:text-indigo-400 block uppercase tracking-wider">{isAr ? 'متوسط هامش الربح' : 'Average Margin Rate'}</span>
                      <span className="text-xl font-black text-indigo-600 dark:text-indigo-400 mt-1 block font-mono">
                        {profOverallMargin.toFixed(1)}%
                      </span>
                      <div className="w-full bg-slate-100 dark:bg-slate-800 h-1 rounded-full overflow-hidden mt-2">
                        <div 
                          className="bg-indigo-500 h-full" 
                          style={{ width: `${Math.min(100, profOverallMargin)}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Stacked Cost distribution bar */}
                  {profTotalCost > 0 && (
                    <div className="pt-2">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-2">{isAr ? 'توزيع إجمالي التكاليف للمحفظة (%)' : 'Overall Portfolio Cost Distribution (%)'}</span>
                      <div className="w-full h-4 rounded-lg overflow-hidden flex font-mono text-[9px] text-white font-black">
                        {profTotalTechCost > 0 && (
                          <div 
                            className="bg-indigo-600 dark:bg-indigo-500 flex items-center justify-center transition-all" 
                            style={{ width: `${(profTotalTechCost / profTotalCost) * 100}%` }}
                            title={`Technician wages: ${profTotalTechCost} AED`}
                          >
                            {((profTotalTechCost / profTotalCost) * 100) > 10 && `${((profTotalTechCost / profTotalCost) * 100).toFixed(0)}%`}
                          </div>
                        )}
                        {profTotalFuelCost > 0 && (
                          <div 
                            className="bg-amber-500 flex items-center justify-center transition-all" 
                            style={{ width: `${(profTotalFuelCost / profTotalCost) * 100}%` }}
                            title={`Fuel / Transport: ${profTotalFuelCost} AED`}
                          >
                            {((profTotalFuelCost / profTotalCost) * 100) > 10 && `${((profTotalFuelCost / profTotalCost) * 100).toFixed(0)}%`}
                          </div>
                        )}
                        {profTotalMaterialCost > 0 && (
                          <div 
                            className="bg-purple-500 flex items-center justify-center transition-all" 
                            style={{ width: `${(profTotalMaterialCost / profTotalCost) * 100}%` }}
                            title={`Chemical materials: ${profTotalMaterialCost} AED`}
                          >
                            {((profTotalMaterialCost / profTotalCost) * 100) > 10 && `${((profTotalMaterialCost / profTotalCost) * 100).toFixed(0)}%`}
                          </div>
                        )}
                        {profTotalOverheadCost > 0 && (
                          <div 
                            className="bg-slate-500 dark:bg-slate-400 flex items-center justify-center transition-all" 
                            style={{ width: `${(profTotalOverheadCost / profTotalCost) * 100}%` }}
                            title={`Office & Overhead: ${profTotalOverheadCost} AED`}
                          >
                            {((profTotalOverheadCost / profTotalCost) * 100) > 10 && `${((profTotalOverheadCost / profTotalCost) * 100).toFixed(0)}%`}
                          </div>
                        )}
                      </div>
                      {/* Legend */}
                      <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-2 text-[10px] text-slate-500">
                        <div className="flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded bg-indigo-600 dark:bg-indigo-500" />
                          <span>{isAr ? 'أجور فنيين' : 'Wages'}: {profTotalTechCost.toLocaleString()} AED</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded bg-amber-500" />
                          <span>{isAr ? 'محروقات ونقل' : 'Fuel/Transport'}: {profTotalFuelCost.toLocaleString()} AED</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded bg-purple-500" />
                          <span>{isAr ? 'مواد مستهلكة' : 'Materials'}: {profTotalMaterialCost.toLocaleString()} AED</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded bg-slate-500 dark:bg-slate-400" />
                          <span>{isAr ? 'تكاليف إدارية' : 'Overhead'}: {profTotalOverheadCost.toLocaleString()} AED</span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Contract Health Breakdown */}
                <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-6 rounded-2xl shadow-sm flex flex-col justify-between">
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-200 border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center gap-2">
                    <Target className="w-4.5 h-4.5 text-indigo-600 dark:text-indigo-400" />
                    {isAr ? 'توزيع صحة عقود المحفظة' : 'Contract Portfolio Health'}
                  </h3>

                  <div className="space-y-3 mt-4">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500 flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                        {isAr ? 'ربحية مرتفعة (>= 50%)' : 'High Margin (>= 50%)'}
                      </span>
                      <span className="font-bold text-slate-800 dark:text-slate-200 bg-emerald-50 dark:bg-emerald-950/30 px-2 py-0.5 rounded border border-emerald-100 dark:border-emerald-900/40">
                        {profHighMarginCount} {isAr ? 'عقود' : 'contracts'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500 flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                        {isAr ? 'ربحية متوسطة (30%-50%)' : 'Healthy Margin (30%-50%)'}
                      </span>
                      <span className="font-bold text-slate-800 dark:text-slate-200 bg-amber-50 dark:bg-amber-950/30 px-2 py-0.5 rounded border border-amber-100 dark:border-amber-900/40">
                        {profMediumMarginCount} {isAr ? 'عقود' : 'contracts'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500 flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                        {isAr ? 'ربحية حرجة / منخفضة (< 30%)' : 'Low/Critical (< 30%)'}
                      </span>
                      <span className="font-bold text-slate-800 dark:text-slate-200 bg-rose-50 dark:bg-rose-950/30 px-2 py-0.5 rounded border border-rose-100 dark:border-rose-900/40">
                        {profLowMarginCount} {isAr ? 'عقود' : 'contracts'}
                      </span>
                    </div>
                  </div>

                  <div className="mt-4 p-3 bg-slate-50 dark:bg-slate-800 rounded-xl text-[10px] text-slate-500 flex items-start gap-1.5">
                    <AlertCircle className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                    <span>
                      {isAr 
                        ? 'استخدم أدوات التعديل التفاعلية أدناه لتخفيض التكاليف ورفع الهوامش.'
                        : 'Adjust the cost allocation sliders on individual contracts to identify cost leaks and improve margins.'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Search, Filter, and Sort Bar */}
              <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-4 rounded-2xl shadow-sm flex flex-wrap items-center justify-between gap-3">
                {/* Search Bar */}
                <LiquidGlassSearch
                  value={profSearchQuery}
                  onChange={setProfSearchQuery}
                  language={isAr ? 'ar' : 'en'}
                  align="start"
                  ariaLabel={isAr ? 'البحث باسم العميل أو المنطقة' : 'Search client name or area'}
                  expandedWidthClass="w-[min(320px,calc(100vw-4rem))] sm:w-[290px]"
                />

                {/* Filter Controls */}
                <div className="flex flex-wrap gap-2.5">
                  {/* Margin Range Filter */}
                  <div className="flex items-center gap-1.5">
                    <Filter className="w-3.5 h-3.5 text-slate-400" />
                    <select
                      value={profMarginFilter}
                      onChange={(e) => setProfMarginFilter(e.target.value as any)}
                      className="px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      <option value="all">{isAr ? "كل هوامش الربح" : "All Profit Margins"}</option>
                      <option value="high">{isAr ? "مرتفع (>= 50%)" : "High (>= 50%)"}</option>
                      <option value="medium">{isAr ? "متوسط (30% - 50%)" : "Healthy (30% - 50%)"}</option>
                      <option value="low">{isAr ? "منخفض (< 30%)" : "Low (< 30%)"}</option>
                    </select>
                  </div>

                  {/* Location Filter */}
                  <select
                    value={profLocationFilter}
                    onChange={(e) => setProfLocationFilter(e.target.value)}
                    className="px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
                  >
                    <option value="all">{isAr ? "كل المناطق" : "All Locations"}</option>
                    {profUniqueLocations.map(loc => (
                      <option key={loc} value={loc}>{loc}</option>
                    ))}
                  </select>

                  {/* Sort By Dropdown */}
                  <select
                    value={profSortBy}
                    onChange={(e) => setProfSortBy(e.target.value as any)}
                    className="px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
                  >
                    <option value="profit_desc">{isAr ? "صافي الربح (الأعلى للأقل)" : "Profit (High to Low)"}</option>
                    <option value="profit_asc">{isAr ? "صافي الربح (الأقل للأعلى)" : "Profit (Low to High)"}</option>
                    <option value="revenue_desc">{isAr ? "الإيراد شهرياً (الأعلى)" : "Revenue (High to Low)"}</option>
                    <option value="margin_desc">{isAr ? "هامش الربح % (الأعلى)" : "Margin % (High to Low)"}</option>
                    <option value="name_asc">{isAr ? "اسم العميل (أبجدي)" : "Client Name (A-Z)"}</option>
                  </select>
                </div>
              </div>

              {/* Client List */}
              <div className="space-y-4">
                {filteredProfitableClients.length === 0 ? (
                  <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-12 text-center text-slate-400 rounded-2xl shadow-xs">
                    <p className="text-xs font-medium">{isAr ? 'لا يوجد عملاء يطابقون خيارات البحث أو التصفية الحالية' : 'No clients match your filter criteria.'}</p>
                  </div>
                ) : (
                  filteredProfitableClients.map((client) => {
                    const clientTotalCost = client.t + client.f + client.m + client.tm;
                    return (
                      <div key={client.id} className="p-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-xs hover:shadow-md hover:border-slate-200 dark:hover:border-slate-800 transition duration-205 space-y-4">
                        {/* Header details */}
                        <div className="flex flex-col md:flex-row justify-between md:items-center gap-3 border-b border-slate-100 dark:border-slate-800/80 pb-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <h4 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-tight">{client.name}</h4>
                              {client.location && (
                                <span className="text-[9px] bg-slate-100 dark:bg-slate-800 text-slate-500 px-2 py-0.5 rounded font-bold uppercase font-mono">
                                  {client.location}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-400 mt-1 font-medium">
                              {isAr ? 'تكرار الخدمة:' : 'Schedule:'} {client.frequency} / {isAr ? 'شهرياً' : 'month'} @ {client.pricePerClean} AED per clean
                            </p>
                          </div>

                          <div className="flex items-center gap-6 text-xs shrink-0 font-medium">
                            <div className="text-right font-mono">
                              <span className="text-[9px] text-slate-400 block uppercase font-mono">{isAr ? 'الإيراد شهرياً' : 'Revenues'}</span>
                              <span className="font-bold text-slate-800 dark:text-slate-200 text-xs">{client.revenue} AED</span>
                            </div>

                            <div className="text-right font-mono">
                              <span className="text-[9px] text-slate-400 block uppercase font-mono">{isAr ? 'إجمالي التكاليف' : 'Total Costs'}</span>
                              <span className="font-bold text-slate-500 dark:text-slate-400 text-xs">{clientTotalCost} AED</span>
                            </div>

                            <div className="text-right font-mono">
                              <span className="text-[9px] text-slate-400 block uppercase font-mono">{isAr ? 'صافي الربح' : 'Net Profit'}</span>
                              <span className={`font-extrabold text-xs ${client.profit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}`}>
                                {client.profit} AED
                              </span>
                            </div>

                            <div className="text-right font-mono">
                              <span className="text-[9px] text-slate-400 block uppercase font-mono">{isAr ? 'هامش الربح %' : 'Margin %'}</span>
                              <span className={`font-black text-xs px-2.5 py-1 rounded-lg ${
                                client.margin >= 50 
                                  ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400' 
                                  : client.margin >= 30 
                                    ? 'bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400' 
                                    : 'bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400'
                              }`}>
                                {client.margin.toFixed(1)}%
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Cost Bar for this client */}
                        {clientTotalCost > 0 && (
                          <div className="space-y-1.5">
                            <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
                              <div className="bg-indigo-600 dark:bg-indigo-500 h-full" style={{ width: `${(client.t / clientTotalCost) * 100}%` }} title="Wages" />
                              <div className="bg-amber-500 h-full" style={{ width: `${(client.f / clientTotalCost) * 100}%` }} title="Fuel" />
                              <div className="bg-purple-500 h-full" style={{ width: `${(client.m / clientTotalCost) * 100}%` }} title="Materials" />
                              <div className="bg-slate-500 dark:bg-slate-400 h-full" style={{ width: `${(client.tm / clientTotalCost) * 100}%` }} title="Overhead" />
                            </div>
                          </div>
                        )}

                        {/* Interactive Sliders Grid */}
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-5 text-xs font-medium pt-1">
                          <div className="space-y-1.5">
                            <label className="text-[10px] text-slate-400 dark:text-slate-400 uppercase tracking-wide flex justify-between">
                              <span>{isAr ? 'أجور الفنيين:' : 'Technician Wages:'}</span>
                              <span className="font-bold text-slate-800 dark:text-slate-200 font-mono">{client.t} AED</span>
                            </label>
                            <input
                              type="range"
                              min="0"
                              max={Math.ceil(client.revenue * 0.7)}
                              value={client.t}
                              onChange={(e) => handleUpdateClientProfitability(client.id!, Number(e.target.value), client.f, client.m, client.tm)}
                              className="w-full accent-indigo-600 dark:accent-emerald-400 bg-slate-200 dark:bg-slate-800 h-1.5 rounded-lg appearance-none cursor-pointer"
                            />
                          </div>

                          <div className="space-y-1.5">
                            <label className="text-[10px] text-slate-400 dark:text-slate-400 uppercase tracking-wide flex justify-between">
                              <span>{isAr ? 'تكلفة المحروقات:' : 'Fuel & Transport:'}</span>
                              <span className="font-bold text-slate-800 dark:text-slate-200 font-mono">{client.f} AED</span>
                            </label>
                            <input
                              type="range"
                              min="0"
                              max="500"
                              value={client.f}
                              onChange={(e) => handleUpdateClientProfitability(client.id!, client.t, Number(e.target.value), client.m, client.tm)}
                              className="w-full accent-indigo-600 dark:accent-emerald-400 bg-slate-200 dark:bg-slate-800 h-1.5 rounded-lg appearance-none cursor-pointer"
                            />
                          </div>

                          <div className="space-y-1.5">
                            <label className="text-[10px] text-slate-400 dark:text-slate-400 uppercase tracking-wide flex justify-between">
                              <span>{isAr ? 'الكيماويات والمواد:' : 'Chemicals & Tools:'}</span>
                              <span className="font-bold text-slate-800 dark:text-slate-200 font-mono">{client.m} AED</span>
                            </label>
                            <input
                              type="range"
                              min="0"
                              max="300"
                              value={client.m}
                              onChange={(e) => handleUpdateClientProfitability(client.id!, client.t, client.f, Number(e.target.value), client.tm)}
                              className="w-full accent-indigo-600 dark:accent-emerald-400 bg-slate-200 dark:bg-slate-800 h-1.5 rounded-lg appearance-none cursor-pointer"
                            />
                          </div>

                          <div className="space-y-1.5">
                            <label className="text-[10px] text-slate-400 dark:text-slate-400 uppercase tracking-wide flex justify-between">
                              <span>{isAr ? 'المكتب والمصاريف الإدارية:' : 'Overhead Allocation:'}</span>
                              <span className="font-bold text-slate-800 dark:text-slate-200 font-mono">{client.tm} AED</span>
                            </label>
                            <input
                              type="range"
                              min="0"
                              max="400"
                              value={client.tm}
                              onChange={(e) => handleUpdateClientProfitability(client.id!, client.t, client.f, client.m, Number(e.target.value))}
                              className="w-full accent-indigo-600 dark:accent-emerald-400 bg-slate-200 dark:bg-slate-800 h-1.5 rounded-lg appearance-none cursor-pointer"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </motion.div>
          )}

          {/* 6. CALCULATOR TAB */}
          {activeTab === 'calculator' && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="space-y-4"
            >
              <div className="bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-5 rounded-2xl">
                <h3 className="text-xs font-bold uppercase tracking-widest text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-3 flex items-center gap-1.5">
                  <Calculator className="w-4.5 h-4.5 text-indigo-600" />
                  {isAr ? 'حاسبة استقطاب العملاء والمستهدف المالي' : 'Customer Acquisition Target Calculator'}
                </h3>
                <p className="text-[11px] text-slate-400 mt-2 font-medium">
                  {isAr
                    ? 'حدد المستهدف المالي الشهري، وسيقوم النظام بحساب عدد الفروع والعملاء الجدد المطلوب التعاقد معهم لتحقيق الهدف.'
                    : 'Analyze how many new client locations you must close to transition from your current revenue rate to your target milestone.'}
                </p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-6">
                  {/* Inputs */}
                  <div className="space-y-4 font-medium text-xs">
                    <div>
                      <label className="text-[10px] uppercase tracking-wider text-slate-400 block mb-1.5">
                        {isAr ? 'المستهدف الإجمالي الشهري (AED):' : 'Target Monthly Revenue (AED):'}
                      </label>
                      <input
                        type="number"
                        value={settings.monthlyTarget}
                        onChange={(e) => handleSaveSettings(Number(e.target.value), settings.averageContractValue)}
                        className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl"
                      />
                    </div>

                    <div>
                      <label className="text-[10px] uppercase tracking-wider text-slate-400 block mb-1.5">
                        {isAr ? 'متوسط قيمة العقد للفرع الواحد (AED/month):' : 'Average SLA Value (AED/month):'}
                      </label>
                      <input
                        type="number"
                        value={settings.averageContractValue}
                        onChange={(e) => handleSaveSettings(settings.monthlyTarget, Number(e.target.value))}
                        className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl"
                      />
                    </div>

                    <div className="p-4 bg-slate-50 dark:bg-slate-800 rounded-xl space-y-1.5">
                      <span className="text-[10px] text-slate-400 block uppercase font-bold">{isAr ? 'الواقع المالي الحالي' : 'Current Financial Reality'}</span>
                      <div className="flex justify-between">
                        <span>{isAr ? 'الإيراد المحقق من مبيعات won:' : 'Won Sales Monthly Revenue:'}</span>
                        <span className="font-mono font-bold">{wonMonthlyRevenueValue} AED</span>
                      </div>
                    </div>
                  </div>

                  {/* Calculations Result Output */}
                  <div className="p-5 bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-900/50 rounded-2xl flex flex-col justify-between">
                    <div>
                      <span className="text-[10px] font-extrabold uppercase tracking-widest text-indigo-600 block">{isAr ? 'التحليل المالي والمستهدف' : 'Acquisition Forecast Output'}</span>
                      
                      <div className="mt-4 space-y-3 text-xs text-slate-600 dark:text-slate-300">
                        <div className="flex justify-between border-b border-indigo-100/50 pb-2">
                          <span>{isAr ? 'العجز المالي للهدف:' : 'Revenue Deficit Needed:'}</span>
                          <span className="font-black text-slate-900 dark:text-white font-mono">
                            {Math.max(0, settings.monthlyTarget - wonMonthlyRevenueValue)} AED
                          </span>
                        </div>
                        <div className="flex justify-between text-base font-bold text-slate-800 dark:text-slate-100 pt-1">
                          <span>{isAr ? 'العملاء الجدد المطلوب إغلاقهم:' : 'Required New SLA Clients:'}</span>
                          <span className="font-black font-mono text-indigo-700 dark:text-indigo-400">
                            {Math.max(0, Math.ceil((settings.monthlyTarget - wonMonthlyRevenueValue) / (settings.averageContractValue || 1)))} {isAr ? 'عملاء' : 'new clients'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-6 p-3 bg-white dark:bg-slate-900 rounded-xl border border-indigo-100 dark:border-indigo-900 text-[10px] text-indigo-800 dark:text-indigo-300">
                      <strong>💡 {isAr ? 'تحليل ذكي:' : 'Acquisition Smart Tip:'}</strong>{' '}
                      {isAr 
                        ? `بناءً على نسبة التحويل الحالية الخاصة بك (${conversionRate.toFixed(1)}%)، لتأمين هذا العدد من العملاء الجدد، تحتاج إلى إدخال ما يقرب من ${Math.max(0, Math.ceil((Math.ceil((settings.monthlyTarget - wonMonthlyRevenueValue) / (settings.averageContractValue || 1))) / ((conversionRate || 10) / 100)))} فرصة بيع في قمع المبيعات.`
                        : `Based on your current conversion rate of ${conversionRate.toFixed(1)}%, to secure this client target, you should source approximately ${Math.max(0, Math.ceil((Math.ceil((settings.monthlyTarget - wonMonthlyRevenueValue) / (settings.averageContractValue || 1))) / ((conversionRate || 10) / 100)))} new restaurant leads into your engine.`}
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {/* 7. AI CALL COPILOT TAB */}
          {activeTab === 'call_copilot' && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
            >
              <Suspense fallback={<div className="min-h-[240px] flex items-center justify-center"><WingiLoader fullScreen={false} size="sm" /></div>}>
                <SalesCallCopilot
                  leads={leads}
                  clients={clients}
                  currentUser={currentUser}
                  onUpdateLead={(updatedLead) => handleUpdateLead(updatedLead.id!, updatedLead, {
                    action: 'AI Call Copilot Sync',
                    actionAr: 'مزامنة مكالمة المساعد الذكي',
                    details: `Stage: ${updatedLead.status}, Est: ${updatedLead.estimatedValue} AED`,
                    skipActivityLog: true
                  })}
                  onAddActivity={handleAddActivity}
                />
              </Suspense>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* ==================== MODALS ==================== */}

      {/* 1. ADD LEAD MODAL */}
      {showAddLeadModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto no-print">
          <motion.div 
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-2xl overflow-hidden shadow-xl"
          >
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
              <h3 className="text-xs font-black uppercase tracking-widest text-slate-900 dark:text-white">{isAr ? 'إدخال عميل محتمل جديد' : 'Add New Restaurant Lead'}</h3>
              <button onClick={() => setShowAddLeadModal(false)} className="text-slate-400 hover:text-rose-500 cursor-pointer"><X className="w-5 h-5" /></button>
            </div>

            <form onSubmit={handleAddLead} className="p-5 space-y-4 text-xs font-medium">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="col-span-2">
                  <label className="text-[10px] text-slate-400 uppercase tracking-wider block mb-1">{isAr ? 'اسم المطعم / المقهى:' : 'Restaurant / Cafe Name'}</label>
                  <input
                    type="text"
                    required
                    value={leadForm.companyName}
                    onChange={(e) => setLeadForm({...leadForm, companyName: e.target.value})}
                    placeholder="e.g. Al Ain Gourmet"
                    className="w-full p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl"
                  />
                </div>

                <div>
                  <label className="text-[10px] text-slate-400 uppercase tracking-wider block mb-1">{isAr ? 'الشخص المسؤول:' : 'Contact Person'}</label>
                  <input
                    type="text"
                    required
                    value={leadForm.contactPerson}
                    onChange={(e) => setLeadForm({...leadForm, contactPerson: e.target.value})}
                    placeholder="Ahmed"
                    className="w-full p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl"
                  />
                </div>

                <div>
                  <label className="text-[10px] text-slate-400 uppercase tracking-wider block mb-1">{isAr ? 'رقم الهاتف:' : 'Phone'}</label>
                  <input
                    type="text"
                    required
                    value={leadForm.phone}
                    onChange={(e) => setLeadForm({...leadForm, phone: e.target.value})}
                    placeholder="05xxxxxxxx"
                    className="w-full p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl font-mono"
                  />
                </div>

                <div>
                  <label className="text-[10px] text-slate-400 uppercase tracking-wider block mb-1">{isAr ? 'الموقع / المنطقة:' : 'Location Area'}</label>
                  <select
                    value={leadForm.location}
                    onChange={(e) => setLeadForm({...leadForm, location: e.target.value})}
                    className="w-full p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl"
                  >
                    <option value="">-- {isAr ? 'اختر' : 'Select'} --</option>
                    <option value="Al Ain">Al Ain</option>
                    <option value="Dubai">Dubai</option>
                    <option value="Abu Dhabi">Abu Dhabi</option>
                    <option value="Sharjah">Sharjah</option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] text-slate-400 uppercase tracking-wider block mb-1">{isAr ? 'عدد الفروع:' : 'Number of Branches'}</label>
                  <input
                    type="number"
                    min="1"
                    value={leadForm.numBranches}
                    onChange={(e) => setLeadForm({...leadForm, numBranches: Number(e.target.value)})}
                    className="w-full p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl font-mono"
                  />
                </div>

                <div>
                  <label className="text-[10px] text-slate-400 uppercase tracking-wider block mb-1">{isAr ? 'القيمة المتوقعة شهرياً (AED):' : 'Estimated Monthly Value'}</label>
                  <input
                    type="number"
                    required
                    value={leadForm.estimatedValue}
                    onChange={(e) => setLeadForm({...leadForm, estimatedValue: Number(e.target.value)})}
                    className="w-full p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl font-mono"
                  />
                </div>

                <div>
                  <label className="text-[10px] text-slate-400 uppercase tracking-wider block mb-1">{isAr ? 'المصدر:' : 'Source'}</label>
                  <select
                    value={leadForm.source}
                    onChange={(e) => setLeadForm({...leadForm, source: e.target.value})}
                    className="w-full p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl"
                  >
                    <option value="Walk-in">Walk-in</option>
                    <option value="Google">Google</option>
                    <option value="Referral">Referral</option>
                    <option value="WhatsApp">WhatsApp</option>
                    <option value="Direct outreach">Direct outreach</option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] text-slate-400 uppercase tracking-wider block mb-1">{isAr ? 'بائع المبيعات المسؤول:' : 'Assigned Salesperson'}</label>
                  <input
                    type="text"
                    value={leadForm.salesPerson}
                    onChange={(e) => setLeadForm({...leadForm, salesPerson: e.target.value})}
                    placeholder={actorName}
                    className="w-full p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl"
                  />
                  <span className="text-[9px] text-indigo-600 dark:text-indigo-400 font-bold mt-1 block">
                    {isAr ? `سيتم تسجيل هذه الفرصة باسم الموظف: ${actorName}` : `Lead registration will be logged under: ${actorName}`}
                  </span>
                </div>

                <div className="col-span-2">
                  <label className="text-[10px] text-slate-400 uppercase tracking-wider block mb-1">{isAr ? 'ملاحظات:' : 'Lead Notes'}</label>
                  <textarea
                    value={leadForm.notes}
                    onChange={(e) => setLeadForm({...leadForm, notes: e.target.value})}
                    rows={3}
                    placeholder="GTC grease trap cleaning requirements etc."
                    className="w-full p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-4 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowAddLeadModal(false)}
                  className="px-4 py-2 text-slate-600 dark:text-slate-400 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <SaveActionButton
                  type="submit"
                  isLoading={activeSalesTask === 'add_lead'}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold cursor-pointer"
                >
                  {isAr ? 'حفظ العميل' : 'Add Lead'}
                </SaveActionButton>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* 2. LEAD DETAILS & TIMELINE MODAL */}
      {showLeadDetailsModal && selectedLead && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto print:absolute print:bg-white print:p-0">
          <motion.div 
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="bg-white dark:bg-slate-900 w-full max-w-2xl rounded-2xl overflow-hidden shadow-xl print:shadow-none print:border-none"
          >
            {/* Header */}
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center no-print">
              <h3 className="text-xs font-black uppercase tracking-widest text-slate-900 dark:text-white">
                {isAr ? 'تفاصيل فرصة مبيعات المطاعم' : 'Restaurant Lead Profile & SLA Quote Engine'}
              </h3>
              <button 
                onClick={() => {
                  setShowLeadDetailsModal(false);
                  setSelectedLead(null);
                }} 
                className="text-slate-400 hover:text-rose-500 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-6">
              {/* Profile Block */}
              <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4 bg-slate-50 dark:bg-slate-800 p-4 rounded-xl border border-slate-100 dark:border-slate-800">
                <div>
                  <span className="text-[9px] bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded font-bold uppercase font-mono mb-1 inline-block">
                    {selectedLead.status}
                  </span>
                  <h4 className="text-base font-black text-slate-900 dark:text-white">{selectedLead.companyName}</h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    📍 {selectedLead.location} | 👤 {selectedLead.contactPerson} | 📞 {selectedLead.phone}
                  </p>
                </div>

                <div className="flex gap-2 text-xs no-print">
                  <button
                    onClick={() => {
                      setQuoteForm({
                        branches: selectedLead.numBranches || 1,
                        serviceFrequency: '4',
                        price: selectedLead.estimatedValue || 0,
                        vat: (selectedLead.estimatedValue || 0) * 0.05,
                        terms: quoteForm.terms,
                        contractDuration: '12 months'
                      });
                      setShowQuotationModal(true);
                    }}
                    className="flex items-center gap-1.5 px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg transition text-[11px] uppercase tracking-wider"
                  >
                    <FileSignature className="w-4 h-4" />
                    <span>{isAr ? 'عقد وسعر SLA' : 'SLA Quote'}</span>
                  </button>

                  <button
                    onClick={() => {
                      setShowActivityModal(true);
                    }}
                    className="flex items-center gap-1.5 px-3 py-2 bg-emerald-500 hover:bg-emerald-600 text-white font-bold rounded-lg transition text-[11px] uppercase tracking-wider"
                  >
                    <ActivityIcon className="w-4 h-4" />
                    <span>{isAr ? 'تسجيل اتصال' : 'Log Touch'}</span>
                  </button>
                </div>
              </div>

              {/* Status and SLA Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-medium">
                <div className="space-y-1.5">
                  <span className="text-[10px] text-slate-400 block uppercase font-mono">{isAr ? 'تفاصيل المبيعات' : 'Sales Details'}</span>
                  <div className="flex justify-between border-b pb-1">
                    <span className="text-slate-500">{isAr ? 'القيمة المتوقعة:' : 'Est. Revenue:'}</span>
                    <span className="font-bold text-slate-800 dark:text-slate-100 font-mono">{selectedLead.estimatedValue} AED</span>
                  </div>
                  <div className="flex justify-between border-b pb-1">
                    <span className="text-slate-500">{isAr ? 'عدد الفروع:' : 'Branches:'}</span>
                    <span className="font-bold text-slate-800 dark:text-slate-100 font-mono">{selectedLead.numBranches}</span>
                  </div>
                  <div className="flex justify-between border-b pb-1">
                    <span className="text-slate-500">{isAr ? 'تم التسجيل بواسطة الموظف:' : 'Registered By:'}</span>
                    <span className="font-bold text-indigo-700 dark:text-indigo-300">
                      {selectedLead.registeredByName || selectedLead.salesPerson || '—'}
                      {selectedLead.registeredByRole ? ` (${selectedLead.registeredByRole})` : ''}
                    </span>
                  </div>
                  <div className="flex justify-between border-b pb-1">
                    <span className="text-slate-500">{isAr ? 'مندوب المبيعات المسؤول:' : 'Assigned Salesperson:'}</span>
                    <span className="font-bold text-slate-800 dark:text-slate-100">{selectedLead.salesPerson || '—'}</span>
                  </div>
                  <div className="flex justify-between border-b pb-1">
                    <span className="text-slate-500">{isAr ? 'المصدر:' : 'Source:'}</span>
                    <span className="font-bold text-slate-800 dark:text-slate-100">{selectedLead.source}</span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[10px] text-slate-400 block uppercase font-mono">{isAr ? 'أخر تواصل وإجراء تالي' : 'Actions & Flow'}</span>
                  <div className="flex justify-between border-b pb-1">
                    <span className="text-slate-500">{isAr ? 'تاريخ أخر تواصل:' : 'Last contact date:'}</span>
                    <span className="font-bold text-slate-800 dark:text-slate-100 font-mono">{selectedLead.lastContact || '-'}</span>
                  </div>
                  <div className="flex justify-between border-b pb-1">
                    <span className="text-slate-500">{isAr ? 'الإجراء التالي والمنبه:' : 'Next scheduled action:'}</span>
                    <span className="font-bold text-slate-800 dark:text-slate-100 text-right">{selectedLead.nextAction || '-'}</span>
                  </div>
                </div>
              </div>

              {/* Quotation Preview If Exists */}
              {selectedLead.quotationDetails && (
                <div className="p-4 bg-purple-50/50 dark:bg-purple-950/10 border border-purple-100 dark:border-purple-900/50 rounded-xl space-y-3 print:bg-white print:p-0 print:border-none">
                  <div className="flex justify-between items-center border-b border-purple-100 dark:border-purple-900/30 pb-2 no-print">
                    <h5 className="text-xs font-black text-purple-900 dark:text-purple-300 uppercase flex items-center gap-1.5">
                      <FileText className="w-4 h-4 text-purple-600" />
                      {isAr ? 'عرض سعر الخدمة الصادر (SLA)' : 'Active SLA Service Quotation'}
                    </h5>
                    <button 
                      onClick={() => window.print()}
                      className="flex items-center gap-1 px-2.5 py-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-[10px] font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
                    >
                      <Printer className="w-3 h-3" />
                      <span>{isAr ? 'طباعة' : 'Print'}</span>
                    </button>
                  </div>

                  <div className="space-y-2 text-xs">
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <span className="text-[9px] text-slate-400 block uppercase font-mono">{isAr ? 'قيمة الخدمة شهريا' : 'Monthly SLA Price'}</span>
                        <span className="text-sm font-black font-mono text-purple-900 dark:text-purple-300">
                          {selectedLead.quotationDetails.price} AED
                        </span>
                      </div>
                      <div>
                        <span className="text-[9px] text-slate-400 block uppercase font-mono">{isAr ? 'ضريبة القيمة المضافة (5%)' : 'VAT (5%)'}</span>
                        <span className="text-sm font-black font-mono text-slate-600 dark:text-slate-400">
                          {selectedLead.quotationDetails.vat} AED
                        </span>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-purple-100 dark:border-purple-900/20 text-[11px] space-y-1 text-slate-600 dark:text-slate-300">
                      <div><strong>{isAr ? 'فترات العمل:' : 'Contract Duration:'}</strong> {selectedLead.quotationDetails.contractDuration}</div>
                      <div><strong>{isAr ? 'عدد الفروع المشمولة:' : 'Branches Included:'}</strong> {selectedLead.quotationDetails.branches}</div>
                      <div><strong>{isAr ? 'شروط وأحكام SLA:' : 'SLA Terms & Conditions:'}</strong> {selectedLead.quotationDetails.terms}</div>
                      <div className="text-[9px] text-slate-400 font-mono mt-1 flex flex-wrap gap-3">
                        <span>{isAr ? 'أُرسل في:' : 'Sent At:'} {selectedLead.quotationDetails.sentAt}</span>
                        {selectedLead.quotationDetails.sentBy && (
                          <span className="text-purple-700 dark:text-purple-300 font-bold">
                            {isAr ? 'بواسطة:' : 'Prepared By:'} {selectedLead.quotationDetails.sentBy}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Timeline Activities for this lead */}
              <div className="space-y-3">
                <h5 className="text-[10px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-400 block border-b border-slate-100 dark:border-slate-800 pb-1.5 font-mono">
                  {isAr ? 'سجل تواصل ومتابعات هذا العميل' : 'Touchpoints History Timeline'}
                </h5>
                <div className="space-y-2 max-h-[200px] overflow-y-auto pr-1">
                  {activities.filter(a => a.leadId === selectedLead.id).length === 0 ? (
                    <div className="text-center py-6 text-slate-400 text-xs">
                      {isAr ? 'لا توجد أنشطة مسجلة بعد لهذا العميل المحتمل' : 'No touchpoints recorded for this prospect.'}
                    </div>
                  ) : (
                    activities.filter(a => a.leadId === selectedLead.id).map((act) => (
                      <div key={act.id} className="p-2.5 bg-slate-50 dark:bg-slate-800 rounded-lg border border-slate-100 dark:border-slate-800 text-xs flex justify-between items-start gap-3">
                        <div className="space-y-1">
                          <div>
                            <span className="font-bold text-indigo-600 uppercase tracking-wider text-[9px] mr-1.5 bg-indigo-50 dark:bg-indigo-950/50 px-1.5 py-0.5 rounded">
                              {act.type}
                            </span>
                            <span className="text-slate-700 dark:text-slate-300">{act.notes}</span>
                          </div>
                          <div className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300 flex items-center gap-1">
                            <UserCheck className="w-3 h-3" />
                            <span>
                              {isAr ? 'بواسطة الموظف:' : 'Action by:'} {act.performedByName || act.createdBy || '—'}
                              {act.performedByRole ? ` (${act.performedByRole})` : ''}
                            </span>
                          </div>
                        </div>
                        <span className="text-[10px] font-mono text-slate-400 shrink-0">{act.date}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Employee Action Audit Trail */}
              {selectedLead.actionHistory && selectedLead.actionHistory.length > 0 && (
                <div className="space-y-2.5">
                  <h5 className="text-[10px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-400 block border-b border-slate-100 dark:border-slate-800 pb-1.5 font-mono">
                    {isAr ? 'سجل الإجراءات والتعديلات التفصيلي (منفذ الإجراء)' : 'Employee Action & Stage Audit Trail'}
                  </h5>
                  <div className="space-y-1.5 max-h-[160px] overflow-y-auto pr-1">
                    {[...selectedLead.actionHistory].reverse().map((entry, idx) => (
                      <div
                        key={idx}
                        className="p-2 bg-indigo-50/40 dark:bg-slate-800 rounded-lg border border-indigo-100/70 dark:border-slate-800 text-[11px] flex justify-between items-start gap-3"
                      >
                        <div>
                          <span className="font-bold text-slate-800 dark:text-slate-200">
                            {isAr && entry.actionAr ? entry.actionAr : entry.action}
                          </span>
                          {entry.details && (
                            <span className="text-slate-500 dark:text-slate-400 block text-[10px]">{entry.details}</span>
                          )}
                          <span className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300 block mt-0.5">
                            {isAr ? 'الموظف:' : 'Employee:'} {entry.performedByName}
                            {entry.performedByRole ? ` (${entry.performedByRole})` : ''}
                          </span>
                        </div>
                        <span className="text-[9px] font-mono text-slate-400 shrink-0">
                          {new Date(entry.timestamp).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="p-5 border-t border-slate-100 dark:border-slate-800 flex justify-between items-center no-print">
              <SaveActionButton
                onClick={() => handleDeleteLead(selectedLead.id!)}
                className="px-4 py-2 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg font-bold text-xs cursor-pointer"
              >
                {isAr ? 'حذف العميل المحتمل' : 'Delete Lead'}
              </SaveActionButton>

              <div className="flex gap-2">
                {selectedLead.status !== 'won' && (
                  <SaveActionButton
                    onClick={async () => {
                      await handleUpdateLead(selectedLead.id!, { status: 'won' }, {
                        action: 'Deal Marked as Won',
                        actionAr: 'تم إغلاق وكسب الصفقة (WON)',
                        details: `Closed by ${actorName}`
                      });
                      showSalesNotice(
                        isAr
                          ? `مبارك! تم كسب هذا العميل بواسطة ${actorName} وتحويله لعميل SLA مفعل`
                          : `Lead marked as WON by ${actorName}.`,
                        'success'
                      );
                    }}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-xs cursor-pointer"
                  >
                    {isAr ? 'كسب العميل (WON)' : 'Mark as Won'}
                  </SaveActionButton>
                )}

                {selectedLead.status !== 'lost' && (
                  <button
                    type="button"
                    onClick={() => {
                      setLostReasonInput('');
                      setShowLostReasonModal(true);
                    }}
                    className="px-4 py-2 bg-rose-500 hover:bg-rose-600 text-white rounded-lg font-bold text-xs cursor-pointer"
                  >
                    {isAr ? 'خسارة الصفقة (LOST)' : 'Mark as Lost'}
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        </div>
      )}

      {/* 3. LOG ACTIVITY MODAL */}
      {showActivityModal && selectedLead && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <motion.div 
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="bg-white dark:bg-slate-900 w-full max-w-md rounded-2xl overflow-hidden shadow-xl"
          >
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
              <h3 className="text-xs font-black uppercase tracking-widest text-slate-900 dark:text-white">
                {isAr ? 'تسجيل تواصل مع العميل' : 'Log New Touchpoint'}
              </h3>
              <button onClick={() => setShowActivityModal(false)} className="text-slate-400 hover:text-rose-500 cursor-pointer"><X className="w-5 h-5" /></button>
            </div>

            <form onSubmit={handleAddActivity} className="p-5 space-y-4 text-xs font-medium">
              <div>
                <label className="text-[10px] text-slate-400 uppercase tracking-wider block mb-1">{isAr ? 'نوع التواصل:' : 'Interaction Type'}</label>
                <select
                  value={activityForm.type}
                  onChange={(e) => setActivityForm({...activityForm, type: e.target.value as any})}
                  className="w-full p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl"
                >
                  <option value="Call">Call</option>
                  <option value="Visit">Visit</option>
                  <option value="WhatsApp">WhatsApp</option>
                  <option value="Email">Email</option>
                  <option value="Meeting">Meeting</option>
                </select>
              </div>

              <div>
                <label className="text-[10px] text-slate-400 uppercase tracking-wider block mb-1">{isAr ? 'التاريخ:' : 'Interaction Date'}</label>
                <input
                  type="date"
                  required
                  value={activityForm.date}
                  onChange={(e) => setActivityForm({...activityForm, date: e.target.value})}
                  className="w-full p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl font-mono"
                />
              </div>

              <div>
                <label className="text-[10px] text-slate-400 uppercase tracking-wider block mb-1">{isAr ? 'ملاحظات التواصل والنتائج:' : 'Summary Notes'}</label>
                <textarea
                  required
                  value={activityForm.notes}
                  onChange={(e) => setActivityForm({...activityForm, notes: e.target.value})}
                  rows={3}
                  placeholder={isAr ? "اكتب تفاصيل المكالمة والاتفاق..." : "e.g. Sent pricing guidelines, owner is reviewing."}
                  className="w-full p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl"
                />
              </div>

              <div className="p-3 bg-amber-50/50 dark:bg-amber-950/10 border border-amber-100 dark:border-amber-900/30 rounded-xl">
                <label className="text-[10px] text-amber-800 dark:text-amber-400 uppercase tracking-wider font-bold block mb-1">
                  ⏰ {isAr ? 'تحديد موعد المتابعة القادمة والمنبه:' : 'Set Next Follow-Up Reminder (SLA Automation):'}
                </label>
                <input
                  type="date"
                  value={activityForm.nextFollowUp}
                  onChange={(e) => setActivityForm({...activityForm, nextFollowUp: e.target.value})}
                  className="w-full p-2 bg-white dark:bg-slate-800 border border-amber-200 dark:border-amber-900 rounded-xl font-mono text-slate-800 dark:text-slate-100"
                />
                <span className="text-[9px] text-slate-400 mt-1 block">
                  {isAr 
                    ? 'سيقوم النظام بإنشاء منبه لك في هذا اليوم لإجراء المتابعة مع العميل.'
                    : 'System will sound warning status in dashboard if you overlook follow up with client.'}
                </span>
              </div>

              <div className="flex justify-end gap-2 pt-4 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowActivityModal(false)}
                  className="px-4 py-2 text-slate-600 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <SaveActionButton
                  type="submit"
                  isLoading={activeSalesTask === 'activity'}
                  className="px-4 py-2 bg-indigo-600 text-white rounded-lg font-bold cursor-pointer"
                >
                  {isAr ? 'تسجيل النشاط' : 'Log Activity'}
                </SaveActionButton>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* 4. SLA QUOTATION GENERATOR MODAL */}
      {showQuotationModal && selectedLead && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 overflow-y-auto">
          <motion.div 
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-2xl overflow-hidden shadow-xl"
          >
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
              <h3 className="text-xs font-black uppercase tracking-widest text-slate-900 dark:text-white">
                {isAr ? 'منشئ عروض أسعار SLA والتعاقدات' : 'SLA Professional Quote Generator'}
              </h3>
              <button onClick={() => setShowQuotationModal(false)} className="text-slate-400 hover:text-rose-500 cursor-pointer"><X className="w-5 h-5" /></button>
            </div>

            <form onSubmit={handleGenerateQuotation} className="p-5 space-y-4 text-xs font-medium">
              <div className="p-3 bg-slate-50 dark:bg-slate-800 rounded-xl text-[11px] text-slate-500">
                <strong>{isAr ? 'العميل:' : 'Client:'}</strong> {selectedLead.companyName} | 👤 {selectedLead.contactPerson}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-[10px] text-slate-400 uppercase tracking-wider block mb-1">{isAr ? 'عدد الفروع المشمولة:' : 'Branches Included'}</label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={quoteForm.branches}
                    onChange={(e) => setQuoteForm({...quoteForm, branches: Number(e.target.value)})}
                    className="w-full p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl font-mono"
                  />
                </div>

                <div>
                  <label className="text-[10px] text-slate-400 uppercase tracking-wider block mb-1">{isAr ? 'تكرار زيارات الخدمة/الشهر:' : 'Monthly Service Visits'}</label>
                  <select
                    value={quoteForm.serviceFrequency}
                    onChange={(e) => setQuoteForm({...quoteForm, serviceFrequency: e.target.value})}
                    className="w-full p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl"
                  >
                    <option value="1">1 time/month</option>
                    <option value="2">2 times/month</option>
                    <option value="4">4 times/month (Weekly)</option>
                    <option value="8">8 times/month (Bi-weekly)</option>
                    <option value="12">12 times/month</option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] text-slate-400 uppercase tracking-wider block mb-1">{isAr ? 'سعر الخدمة الإجمالي شهريا (AED):' : 'Monthly SLA Price (AED)'}</label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={quoteForm.price}
                    onChange={(e) => setQuoteForm({...quoteForm, price: Number(e.target.value)})}
                    className="w-full p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl font-mono"
                  />
                </div>

                <div>
                  <label className="text-[10px] text-slate-400 uppercase tracking-wider block mb-1">{isAr ? 'مدة العقد:' : 'Contract Duration'}</label>
                  <select
                    value={quoteForm.contractDuration}
                    onChange={(e) => setQuoteForm({...quoteForm, contractDuration: e.target.value})}
                    className="w-full p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl"
                  >
                    <option value="3 months">3 months</option>
                    <option value="6 months">6 months</option>
                    <option value="12 months">12 months (Annual)</option>
                    <option value="24 months">24 months</option>
                  </select>
                </div>

                <div className="col-span-2">
                  <label className="text-[10px] text-slate-400 uppercase tracking-wider block mb-1">{isAr ? 'شروط وأحكام SLA المطابقة:' : 'SLA Terms & Specifications'}</label>
                  <textarea
                    required
                    value={quoteForm.terms}
                    onChange={(e) => setQuoteForm({...quoteForm, terms: e.target.value})}
                    rows={4}
                    className="w-full p-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-4 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowQuotationModal(false)}
                  className="px-4 py-2 text-slate-600 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <SaveActionButton
                  type="submit"
                  isLoading={activeSalesTask === 'quotation'}
                  className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg font-bold cursor-pointer"
                >
                  {isAr ? 'إرسال عرض السعر وتغيير الحالة' : 'Send SLA Quotation'}
                </SaveActionButton>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* 5. MARK AS LOST REASON MODAL */}
      {showLostReasonModal && selectedLead && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="bg-white dark:bg-slate-900 w-full max-w-md rounded-2xl overflow-hidden shadow-xl border border-slate-200 dark:border-slate-800"
          >
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
              <h3 className="text-xs font-black uppercase tracking-widest text-rose-600 dark:text-rose-400">
                {isAr ? 'تحديد سبب خسارة الصفقة' : 'Record Deal Lost Reason'}
              </h3>
              <button type="button" onClick={() => setShowLostReasonModal(false)} className="text-slate-400 hover:text-rose-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!selectedLead.id) {
                  markSaveActionFailure();
                  return;
                }
                setActiveSalesTask('lost');
                try {
                  await handleUpdateLead(
                    selectedLead.id,
                    { status: 'lost', lostReason: lostReasonInput.trim() || 'Not specified' },
                    {
                      action: 'Deal Marked as Lost',
                      actionAr: 'تحديث الصفقة كخسارة (LOST)',
                      details: `Reason: ${lostReasonInput.trim() || 'Not specified'} (By ${actorName})`
                    }
                  );
                  showSalesNotice(isAr ? `تم تحديث حالة الصفقة إلى خسارة بواسطة ${actorName}` : `Lead marked as Lost by ${actorName}.`, 'info');
                  setActiveSalesTask(null);
                  await new Promise((resolve) => setTimeout(resolve, 600));
                  setShowLostReasonModal(false);
                } catch {
                  markSaveActionFailure();
                  setActiveSalesTask(null);
                }
              }}
              className="p-5 space-y-4 text-xs"
            >
              <div>
                <label className="text-[10px] text-slate-500 uppercase tracking-wider block mb-1.5 font-bold">
                  {isAr ? 'سبب الخسارة (مثل السعر المنافس، شروط العقد):' : 'Lost reason (e.g. competitor pricing, contract terms):'}
                </label>
                <textarea
                  rows={3}
                  value={lostReasonInput}
                  onChange={(e) => setLostReasonInput(e.target.value)}
                  placeholder={isAr ? 'اكتب سبب عدم إغلاق الصفقة...' : 'Enter reason for losing this opportunity...'}
                  className="w-full p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowLostReasonModal(false)}
                  className="px-4 py-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg font-bold cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <SaveActionButton
                  type="submit"
                  isLoading={activeSalesTask === 'lost'}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-bold cursor-pointer"
                >
                  {isAr ? 'تأكيد الخسارة' : 'Confirm Lost'}
                </SaveActionButton>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </div>
  );
}
