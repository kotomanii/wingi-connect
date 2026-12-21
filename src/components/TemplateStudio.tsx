import React, { useState, useEffect } from 'react';
import LiquidGlassSearch from './LiquidGlassSearch';
import { db, collection, addDoc, updateDoc, doc, deleteDoc, getDocs, onSnapshot } from '../firebase';
import { DocumentTemplate, TemplateType, Client, UserProfile } from '../types';
import { 
  FileText, Sparkles, Plus, Trash2, Edit3, Save, Copy, Download, 
  Eye, Check, RefreshCw, Upload, Maximize2, Minimize2, X, Wand2, 
  HelpCircle, Languages, FileCheck, DollarSign, Shield, FileSpreadsheet, ArrowRight,
  User, Building, CheckCircle2, Share2, FileCode
} from 'lucide-react';
import { useLanguage } from '../utils/LanguageContext';
import WingiLogo from './WingiLogo';
import { WingiInlineLoader } from './WingiLoader';
import { downloadElementAsPdf } from '../utils/pdfGenerator';
import { requestPasswordDeletion } from '../utils/passwordConfirmService';
import { showAppToast, markSaveActionFailure } from '../utils/appToast';
import SaveActionButton, { AnimatedCheckmark } from './SaveActionButton';

interface TemplateStudioProps {
  isOpenInWindow?: boolean;
  onCloseWindow?: () => void;
  currentUser?: UserProfile;
}

const DEFAULT_TEMPLATES: DocumentTemplate[] = [
  {
    id: 'default-contract-1',
    title: 'Annual Grease Trap SLA Agreement (Bilingual)',
    type: 'contract',
    category: 'Commercial SLA',
    description: 'Standard 12-month commercial grease trap cleaning agreement compliant with municipal environmental standards.',
    language: 'both',
    variables: ['clientName', 'tradeLicense', 'location', 'capacity', 'weeklyVisits', 'monthlyPrice', 'contractDate', 'paymentTerms'],
    paymentTerms: 'Net 15 Days from Invoice Date',
    notes: 'Approved by Environmental Health & Municipal Safety Division.',
    isDefault: true,
    content: `===============================================================
          SERVICE LEVEL AGREEMENT (SLA)
          اتفاقية مستوى الخدمة لمصائد الدهون
===============================================================
Contract Reference / مرجع العقد: SLA-{{tradeLicense}}
Effective Date / تاريخ النفاذ: {{contractDate}}

BETWEEN / بين كل من:
1. WINGI ENVIRONMENTAL SOLUTIONS LLC (Service Provider / مزود الخدمة)
   Al Ain, United Arab Emirates, TRN / الرقم الضريبي: 100254854500003

AND / وبين:
2. {{clientName}} (Client / العميل)
   Trade License No / الرخصة التجارية: {{tradeLicense}}
   Branch & Location / الموقع والفرع: {{location}}

1. SCOPE OF WORK / نطاق العمل
1.1 The Service Provider agrees to perform regular grease trap suction, cleaning, and waste disposal services for the Client's establishment.
1.2 Scheduled Operational Shift Window: 00:00 - 08:00 (Night/Early Morning Dispatch).
1.3 Service Frequency: {{weeklyVisits}} visit(s) per week for {{capacity}} Liters grease trap capacity.

2. MUNICIPAL COMPLIANCE / الالتزام بالمعايير البلدية
2.1 All disposal operations strictly comply with municipal environmental health and sanitation codes.
2.2 Digital clearance certificates and before/after photo audits will be issued after every service cycle.

3. FINANCIAL COVENANTS / الشروط المالية
3.1 Agreed Monthly SLA Rate: {{monthlyPrice}} AED (Excluding 5% UAE VAT).
3.2 Invoice Schedule: Invoices issued monthly under terms {{paymentTerms}}.
3.3 Payments shall be remitted to WINGI For Grease Traps Cleaning & Wastes Removal L.L.C -S.P.C official bank ledger.

4. DURATION & TERMINATION / المدة والإنهاء
4.1 This contract is binding for 12 consecutive months starting {{contractDate}}.
4.2 Either party may terminate with 30 days written notice to compliance management.

IN WITNESS WHEREOF / وبناءً عليه تحرر هذا العقد:

For Service Provider / مزود الخدمة:           For Client / العميل:
WINGI For Grease Traps Cleaning & Wastes Removal L.L.C -S.P.C   {{clientName}}
Signature: ______________________             Signature: ______________________`
  },
  {
    id: 'default-invoice-1',
    title: 'Municipal Compliance Tax Invoice (VAT 5%)',
    type: 'invoice',
    category: 'Billing Ledger',
    description: 'Official tax invoice template with UAE TRN, line item breakdown, and VAT 5% calculation.',
    language: 'both',
    variables: ['invoiceNumber', 'clientName', 'tradeLicense', 'location', 'serviceType', 'contractDate', 'subtotalAmount', 'vatAmount', 'totalAmount', 'paymentTerms'],
    paymentTerms: 'Net 7 Days',
    notes: 'VAT Tax Invoice issued under UAE Federal Tax Authority rules.',
    isDefault: true,
    content: `===============================================================
                   TAX INVOICE / فاتورة ضريبية
     WINGI For Grease Traps Cleaning & Wastes Removal L.L.C -S.P.C
===============================================================
TRN / الرقم الضريبي: 100254854500003
Invoice ID / رقم الفاتورة: INV-{{invoiceNumber}}
Invoice Date / التاريخ: {{contractDate}}
Payment Due / الاستحقاق: {{paymentTerms}}

CLIENT DETAILS / بيانات العميل:
---------------------------------------------------------------
Business / المنشأة: {{clientName}}
Trade License / الرخصة: {{tradeLicense}}
Site Location / الموقع: {{location}}

SERVICE DETAILS / تفاصيل الخدمة:
---------------------------------------------------------------
Service Rendered / الخدمة: {{serviceType}}
Dispatch Shift Window / توقيت الورديات: 00:00 - 08:00
Grease Trap Capacity / السعة: {{capacity}} Liters

BILLING BREAKDOWN / تفاصيل المبالغ (درهم):
---------------------------------------------------------------
Subtotal Excl. VAT / المبلغ غير شامل الضريبة: {{subtotalAmount}} AED
UAE VAT (5%) / ضريبة القيمة المضافة 5%:        {{vatAmount}} AED
---------------------------------------------------------------
TOTAL AMOUNT DUE / الإجمالي المستحق:          {{totalAmount}} AED
---------------------------------------------------------------

REMITTANCE INSTRUCTIONS / معلومات الدفع:
• Bank: First Abu Dhabi Bank (FAB)
• Account Name: WINGI For Grease Traps Cleaning & Wastes Removal L.L.C -S.P.C
• IBAN: AE030330000000123456789
• Beneficiary Ref: INV-{{invoiceNumber}}

Thank you for your business and commitment to Al Ain environmental compliance!`
  },
  {
    id: 'default-contract-2',
    title: 'Emergency Service & Callout Contract',
    type: 'contract',
    category: 'Emergency Dispatch',
    description: 'Short-term or emergency high-vacuum suction agreement for rapid response operations.',
    language: 'en',
    variables: ['clientName', 'tradeLicense', 'location', 'serviceType', 'totalAmount', 'contractDate'],
    paymentTerms: 'Prepaid / Immediate upon arrival',
    notes: 'Used for non-contracted emergency blockage clearances.',
    isDefault: true,
    content: `EMERGENCY DISPATCH SERVICE AGREEMENT
---------------------------------------------------------------
Contract Ref: EMG-{{tradeLicense}}
Date: {{contractDate}}

CLIENT: {{clientName}} (Trade License: {{tradeLicense}})
LOCATION: {{location}}

1. EMERGENCY SERVICE
1.1 Wingi Environmental Solutions agrees to dispatch an emergency suction tanker within 2 hours of confirmation.
1.2 Scope: Emergency blockage removal and grease trap evacuation ({{serviceType}}).

2. FEES & PAYMENT
2.1 Total Emergency Callout Fee: {{totalAmount}} AED (Inclusive of emergency response surcharge).
2.2 Payment is due immediately prior to or upon completion of emergency suction.

Authorized Representative: ______________________
Date: {{contractDate}}`
  }
];

export default function TemplateStudio({ isOpenInWindow, onCloseWindow, currentUser }: TemplateStudioProps) {
  const { language } = useLanguage();
  const isAr = language === 'ar';

  // Templates State
  const [templates, setTemplates] = useState<DocumentTemplate[]>(DEFAULT_TEMPLATES);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(DEFAULT_TEMPLATES[0].id!);
  const [filterType, setFilterType] = useState<'all' | 'invoice' | 'contract'>('all');
  const [searchTerm, setSearchTerm] = useState('');

  // Active Template Workstation State
  const [activeTitle, setActiveTitle] = useState('');
  const [activeType, setActiveType] = useState<TemplateType>('contract');
  const [activeCategory, setActiveCategory] = useState('Commercial Services');
  const [activeDescription, setActiveDescription] = useState('');
  const [activeContent, setActiveContent] = useState('');
  const [activePaymentTerms, setActivePaymentTerms] = useState('Net 15 Days');
  const [activeNotes, setActiveNotes] = useState('');
  const [activeLanguage, setActiveLanguage] = useState<'en' | 'ar' | 'both'>('both');

  // View & Window Mode State
  const [isStandaloneWindow, setIsStandaloneWindow] = useState(!!isOpenInWindow);
  const [editorTab, setEditorTab] = useState<'edit' | 'preview' | 'ai_edit' | 'ai_generate'>('edit');
  const [isSaving, setIsSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  // Variable Sample Tester Values for Live Preview
  const [sampleVars, setSampleVars] = useState<Record<string, string>>({
    clientName: 'Al Ain Royal Oasis Restaurant',
    tradeLicense: 'CN-1094821',
    location: 'Central District, Al Ain',
    capacity: '1,500',
    weeklyVisits: '2',
    monthlyPrice: '1,200',
    contractDate: new Date().toISOString().split('T')[0],
    invoiceNumber: '8842',
    serviceType: 'GTC & DRAINAIGE MAINTENANCE',
    subtotalAmount: '1,200.00',
    vatAmount: '60.00',
    totalAmount: '1,260.00',
    paymentTerms: 'Net 15 Days'
  });

  // AI Edit Assistant State
  const [aiInstruction, setAiInstruction] = useState('');
  const [isAiEditing, setIsAiEditing] = useState(false);
  const [aiEditSummary, setAiEditSummary] = useState<string | null>(null);

  // AI Generator Modal / Tab State
  const [generatorType, setGeneratorType] = useState<TemplateType>('contract');
  const [generatorPrompt, setGeneratorPrompt] = useState('');
  const [generatorLang, setGeneratorLang] = useState<'en' | 'ar' | 'both'>('both');
  const [generatorCategory, setGeneratorCategory] = useState('Commercial SLA');
  const [isGenerating, setIsGenerating] = useState(false);

  // Document Upload State
  const [isUploading, setIsUploading] = useState(false);

  // Real Clients & Preview Mode State
  const [clientsList, setClientsList] = useState<Client[]>([]);
  const [selectedClientId, setSelectedClientId] = useState<string>('');
  const [previewLayoutMode, setPreviewLayoutMode] = useState<'formatted' | 'raw'>('formatted');

  // Sync with Firestore Templates on Mount
  useEffect(() => {
    try {
      const colRef = collection(db, 'document_templates');
      const unsubscribe = onSnapshot(colRef, (snapshot) => {
        const fetchedDocs: DocumentTemplate[] = snapshot.docs.map(docSnap => ({
          id: docSnap.id,
          ...docSnap.data()
        } as DocumentTemplate));

        if (fetchedDocs.length > 0) {
          // Merge defaults with custom saved templates
          const customIds = new Set(fetchedDocs.map(d => d.id));
          const filteredDefaults = DEFAULT_TEMPLATES.filter(d => !customIds.has(d.id));
          setTemplates([...fetchedDocs, ...filteredDefaults]);
        } else {
          setTemplates(DEFAULT_TEMPLATES);
        }
      }, (error) => {
        console.warn("[Template Studio] Firestore listen warning, using defaults:", error);
      });
      return () => unsubscribe();
    } catch (err) {
      console.warn("[Template Studio] Firebase setup error:", err);
    }
  }, []);

  // Fetch Real Clients from Firestore
  useEffect(() => {
    try {
      const clientsRef = collection(db, 'clients');
      const unsubscribeClients = onSnapshot(clientsRef, (snapshot) => {
        const docs: Client[] = snapshot.docs.map(docSnap => ({
          id: docSnap.id,
          ...docSnap.data()
        } as Client));
        setClientsList(docs);
      }, (err) => {
        console.warn("[Template Studio] Error fetching clients:", err);
      });
      return () => unsubscribeClients();
    } catch (err) {
      console.warn("[Template Studio] Firebase client setup error:", err);
    }
  }, []);

  // Preset Sample Clients for quick 1-click preview testing
  const SAMPLE_PRESETS = [
    {
      id: 'sample_rest',
      label: isAr ? '🍽️ مطعم عينة (تجريبي)' : '🍽️ Sample Restaurant',
      vars: {
        clientName: 'Al Ain Oasis Restaurant (Main Kitchen)',
        tradeLicense: 'CN-2048210',
        location: 'Central Market Street, Al Ain, UAE',
        capacity: '2,000 L',
        weeklyVisits: '2',
        monthlyPrice: '2,400',
        contractDate: new Date().toISOString().split('T')[0],
        invoiceNumber: 'INV-8821',
        serviceType: 'GREASE TRAP CLEANING & BACTERIAL TREATMENT',
        subtotalAmount: '2,400.00',
        vatAmount: '120.00',
        totalAmount: '2,520.00',
        paymentTerms: 'Net 30 Days'
      }
    },
    {
      id: 'sample_hotel',
      label: isAr ? '🏨 فندق عينة (تجريبي)' : '🏨 Sample Hotel',
      vars: {
        clientName: 'Emirates Grand Hotel & Resort (Commercial Kitchen)',
        tradeLicense: 'CN-1093847',
        location: 'Hotel District, Al Ain, UAE',
        capacity: '5,000 L',
        weeklyVisits: '4',
        monthlyPrice: '6,000',
        contractDate: new Date().toISOString().split('T')[0],
        invoiceNumber: 'INV-9012',
        serviceType: 'HEAVY GTC & DRAINAGE SANITATION',
        subtotalAmount: '6,000.00',
        vatAmount: '300.00',
        totalAmount: '6,300.00',
        paymentTerms: 'Net 15 Days'
      }
    },
    {
      id: 'sample_fastfood',
      label: isAr ? '🍔 وجبات سريعة عينة' : '🍔 Sample Fast Food',
      vars: {
        clientName: 'Falcon Fast Food (Sanaiya Branch)',
        tradeLicense: 'CN-3849102',
        location: 'Sanaiya Industrial Area, Al Ain, UAE',
        capacity: '1,000 L',
        weeklyVisits: '1',
        monthlyPrice: '1,200',
        contractDate: new Date().toISOString().split('T')[0],
        invoiceNumber: 'INV-7734',
        serviceType: 'STANDARD GREASE TRAP SERVICE',
        subtotalAmount: '1,200.00',
        vatAmount: '60.00',
        totalAmount: '1,260.00',
        paymentTerms: 'Prepaid Monthly'
      }
    }
  ];

  const handleApplyPreset = (presetVars: Record<string, string>) => {
    setSelectedClientId('');
    setSampleVars(presetVars);
    setSaveMessage(isAr ? 'تم تطبيق نموذج العميل التجريبي للمعاينة!' : 'Loaded sample client data into preview!');
    setTimeout(() => setSaveMessage(null), 3000);
  };

  // Handle Selecting a Real Client from Database
  const handleSelectRealClient = (clientId: string) => {
    setSelectedClientId(clientId);
    if (!clientId) return;

    const client = clientsList.find(c => c.id === clientId);
    if (!client) return;

    const monthlyVal = (client.pricePerClean || 300) * Number(client.frequency || 1) * 4;

    setSampleVars({
      clientName: client.name + (client.branchName ? ` (${client.branchName})` : ''),
      tradeLicense: client.id ? `CN-${client.id.slice(0, 7).toUpperCase()}` : 'CN-1094821',
      location: client.location || 'Al Ain, United Arab Emirates',
      capacity: '1,500 L',
      weeklyVisits: String(client.frequency || '1'),
      monthlyPrice: monthlyVal > 0 ? monthlyVal.toLocaleString('en-US') : '1,200',
      contractDate: client.startDate || new Date().toISOString().split('T')[0],
      invoiceNumber: `${Math.floor(8000 + Math.random() * 1000)}`,
      serviceType: client.serviceType || 'GTC & MAINTENANCE',
      subtotalAmount: monthlyVal > 0 ? monthlyVal.toLocaleString('en-US') : '1,200.00',
      vatAmount: monthlyVal > 0 ? (monthlyVal * 0.05).toFixed(2) : '60.00',
      totalAmount: monthlyVal > 0 ? (monthlyVal * 1.05).toFixed(2) : '1,260.00',
      paymentTerms: client.paymentType ? `Payment Terms: ${client.paymentType}` : 'Net 15 Days'
    });

    setSaveMessage(isAr ? `تم تحميل كافة بيانات العميل الحقيقي: ${client.name}` : `Loaded real client record: ${client.name}`);
    setTimeout(() => setSaveMessage(null), 4000);
  };

  // Set active fields when selected template changes
  const activeTemplate = templates.find(t => t.id === selectedTemplateId) || templates[0];

  useEffect(() => {
    if (activeTemplate) {
      setActiveTitle(activeTemplate.title);
      setActiveType(activeTemplate.type);
      setActiveCategory(activeTemplate.category || 'General');
      setActiveDescription(activeTemplate.description || '');
      setActiveContent(activeTemplate.content || '');
      setActivePaymentTerms(activeTemplate.paymentTerms || 'Net 15 Days');
      setActiveNotes(activeTemplate.notes || '');
      setActiveLanguage(activeTemplate.language || 'en');
      setAiEditSummary(null);
    }
  }, [selectedTemplateId]);

  // Extract variables dynamically from template text
  const extractedVariables: string[] = Array.from(new Set(
    (activeContent.match(/\{\{([a-zA-Z0-9_]+)\}\}/g) || []).map(v => v.replace(/[\{\}]/g, ''))
  ));

  // Handle Inserting Variable into Editor
  const handleInsertVariable = (varName: string) => {
    const varTag = `{{${varName}}}`;
    setActiveContent(prev => prev + ' ' + varTag);
  };

  // Render Sample Preview Content
  const renderResolvedPreview = () => {
    let resolved = activeContent;
    Object.entries(sampleVars).forEach(([key, val]) => {
      const regex = new RegExp(`\\{\\{${key}\\}\\}`, 'g');
      resolved = resolved.replace(regex, val || `[${key}]`);
    });
    // Replace remaining unfulfilled variables
    resolved = resolved.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_, p1) => `[${p1.toUpperCase()}]`);
    return resolved;
  };

  // Render Formatted Executive Document Layout
  const renderFormattedDocument = (resolvedText: string) => {
    if (previewLayoutMode === 'raw') {
      return (
        <div className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-slate-800 bg-slate-50/80 p-5 rounded-xl border border-slate-200">
          {resolvedText}
        </div>
      );
    }

    const lines = resolvedText.split('\n');

    return (
      <div className="flex flex-col gap-2 font-sans text-xs text-slate-900 leading-relaxed">
        {lines.map((line, idx) => {
          const trimmed = line.trim();

          // Divider lines (=== or ---)
          if (/^[=]{3,}$/.test(trimmed) || /^[-]{3,}$/.test(trimmed)) {
            return <hr key={idx} className="my-2.5 border-slate-300/80" />;
          }

          // Document Title Headers
          if (
            trimmed.startsWith('TAX INVOICE') || 
            trimmed.startsWith('SERVICE LEVEL AGREEMENT') || 
            trimmed.startsWith('EMERGENCY DISPATCH') ||
            (trimmed.toUpperCase() === trimmed && trimmed.length > 5 && trimmed.length < 50 && !trimmed.includes(':') && !trimmed.startsWith('1.') && !trimmed.startsWith('2.'))
          ) {
            return (
              <div key={idx} className="text-center py-2.5 bg-gradient-to-r from-cyan-950 via-slate-900 to-indigo-950 text-white rounded-xl shadow-sm my-3 border border-cyan-500/20">
                <h1 className="text-sm md:text-base font-black tracking-wider uppercase px-4">{trimmed}</h1>
              </div>
            );
          }

          // Section Headers (e.g. 1. SCOPE OF WORK, CLIENT DETAILS)
          if (/^([0-9]+\.|[A-Z\s]{4,}:)/.test(trimmed) || (trimmed.toUpperCase() === trimmed && trimmed.length > 4 && trimmed.length < 60 && trimmed.includes('/'))) {
            return (
              <div key={idx} className="font-bold text-xs md:text-sm text-cyan-950 border-b-2 border-cyan-600/30 pb-1 mt-4 mb-2 flex items-center justify-between tracking-wide">
                <span>{trimmed}</span>
                <span className="w-2 h-2 rounded-full bg-cyan-600"></span>
              </div>
            );
          }

          // Key-Value Rows (contains colon, e.g. "Trade License / الرخصة: CN-10293")
          if (trimmed.includes(':') && !trimmed.startsWith('http') && !trimmed.startsWith('1.') && !trimmed.startsWith('2.') && !trimmed.startsWith('3.')) {
            const parts = trimmed.split(':');
            const label = parts[0];
            const val = parts.slice(1).join(':');

            return (
              <div key={idx} className="flex flex-wrap items-baseline justify-between py-1 px-3 bg-slate-50/90 hover:bg-slate-100/90 rounded-lg border border-slate-200/80 my-0.5">
                <span className="font-semibold text-slate-700 text-[11px]">{label}:</span>
                <span className="font-mono font-bold text-cyan-950 text-xs px-1.5 py-0.5 bg-cyan-50/80 rounded border border-cyan-200/50">{val}</span>
              </div>
            );
          }

          // Bullet items (starts with • or - or 1.1)
          if (trimmed.startsWith('•') || trimmed.startsWith('-') || /^[0-9]+\.[0-9]+/.test(trimmed)) {
            return (
              <div key={idx} className="flex items-start gap-2 pl-2 my-1 text-slate-800">
                <span className="text-cyan-600 font-bold text-sm leading-none select-none mt-0.5">•</span>
                <span className="flex-1 text-xs">{trimmed.replace(/^[•\-]\s*/, '')}</span>
              </div>
            );
          }

          // Empty line spacer
          if (!trimmed) {
            return <div key={idx} className="h-1.5"></div>;
          }

          // Standard Text Line
          return (
            <p key={idx} className="text-slate-800 leading-relaxed my-0.5">
              {trimmed}
            </p>
          );
        })}
      </div>
    );
  };

  // Save Template to Firestore / State
  const handleSaveTemplate = async () => {
    setIsSaving(true);
    setSaveMessage(null);

    const updatedTemplateData: Omit<DocumentTemplate, 'id'> = {
      title: activeTitle.trim() || 'Untitled Template',
      type: activeType,
      category: activeCategory,
      description: activeDescription,
      content: activeContent,
      paymentTerms: activePaymentTerms,
      notes: activeNotes,
      language: activeLanguage,
      variables: extractedVariables,
      updatedAt: new Date().toISOString(),
      createdAt: activeTemplate?.createdAt || new Date().toISOString(),
      createdBy: 'Wingi Admin'
    };

    try {
      if (selectedTemplateId && !selectedTemplateId.startsWith('default-')) {
        const docRef = doc(db, 'document_templates', selectedTemplateId);
        await updateDoc(docRef, updatedTemplateData);
      } else {
        const docRef = await addDoc(collection(db, 'document_templates'), updatedTemplateData);
        setSelectedTemplateId(docRef.id);
      }
      const okMsg = isAr ? 'تم حفظ القالب بنجاح في السجل!' : 'Template saved successfully to registry!';
      setSaveMessage(okMsg);
      showAppToast(okMsg, 'success');
    } catch (err: any) {
      console.error("Save Template Error:", err);
      // Fallback local update
      setTemplates(prev => prev.map(t => t.id === selectedTemplateId ? { ...t, ...updatedTemplateData } : t));
      const localMsg = isAr ? 'تم الحفظ محلياً' : 'Saved locally';
      setSaveMessage(localMsg);
      showAppToast(localMsg, 'info');
    } finally {
      setIsSaving(false);
      setTimeout(() => setSaveMessage(null), 3000);
    }
  };

  // Delete Template
  const handleDeleteTemplate = async (templateId: string) => {
    if (templateId.startsWith('default-')) {
      setSaveMessage(isAr ? 'لا يمكن حذف القوالب الافتراضية للنظام.' : 'System default templates cannot be deleted.');
      setTimeout(() => setSaveMessage(null), 3000);
      markSaveActionFailure();
      return false;
    }

    const templateToDelete = templates.find(t => t.id === templateId);
    const actor: UserProfile = currentUser || {
      id: 'template_usr',
      name: 'Staff Member',
      email: '',
      role: 'manager',
      avatarColor: 'bg-indigo-600'
    };

    const confirmed = await requestPasswordDeletion({
      currentUser: actor,
      actionType: 'TEMPLATE_DELETE',
      entityType: 'document_template',
      entityId: templateId,
      entityLabel: templateToDelete?.title || templateId,
      changeSummary: `Deleted custom document template "${templateToDelete?.title || templateId}"`,
      beforeSnapshot: templateToDelete || { id: templateId }
    });
    if (!confirmed) {
      markSaveActionFailure();
      return false;
    }

    try {
      await deleteDoc(doc(db, 'document_templates', templateId));
      const remaining = templates.filter(t => t.id !== templateId);
      setTemplates(remaining);
      if (remaining.length > 0) {
        setSelectedTemplateId(remaining[0].id!);
      }
      setSaveMessage(isAr ? 'تم حذف القالب وتوثيق العملية.' : 'Template deleted and logged in Actions History.');
      showAppToast(isAr ? 'تم حذف القالب بنجاح.' : 'Template deleted.', 'success');
      setTimeout(() => setSaveMessage(null), 3000);
      return true;
    } catch (err) {
      console.error("Delete Error:", err);
      markSaveActionFailure();
      showAppToast(isAr ? 'تعذر حذف القالب.' : 'Failed to delete template.', 'error');
      return false;
    }
  };

  // Create New Blank Template
  const handleCreateNewBlank = (type: TemplateType = 'contract') => {
    const newId = `custom-${Date.now()}`;
    const newTemp: DocumentTemplate = {
      id: newId,
      title: type === 'invoice' ? 'New Invoice Template' : 'New Contract Template',
      type: type,
      category: 'Custom',
      description: 'Custom created document template',
      content: type === 'invoice' 
        ? `TAX INVOICE\nWingi Environmental Solutions\nInvoice Date: {{contractDate}}\nClient: {{clientName}}\n\nTotal Due: {{totalAmount}} AED`
        : `SERVICE AGREEMENT\nBetween Wingi Solutions and {{clientName}}\n\nEffective Date: {{contractDate}}\nMonthly Fee: {{monthlyPrice}} AED`,
      variables: ['clientName', 'contractDate', 'totalAmount'],
      paymentTerms: 'Net 15 Days',
      language: 'en'
    };
    setTemplates(prev => [newTemp, ...prev]);
    setSelectedTemplateId(newId);
    setEditorTab('edit');
  };

  // Handle AI Template Edit Call
  const handleAiEdit = async () => {
    if (!aiInstruction.trim()) return;

    setIsAiEditing(true);
    setAiEditSummary(null);

    try {
      const response = await fetch('/api/gemini/edit-template', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentContent: activeContent,
          instruction: aiInstruction,
          type: activeType
        })
      });

      const data = await response.json();
      if (data.success && data.updatedContent) {
        setActiveContent(data.updatedContent);
        setAiEditSummary(data.summaryOfChanges || (isAr ? 'تم تطبيق التعديلات بنجاح بواسطة الذكاء الاصطناعي.' : 'AI modification applied successfully.'));
        setAiInstruction('');
      } else {
        throw new Error(data.error || 'Failed to edit with AI');
      }
    } catch (err: any) {
      console.error("AI Edit Error:", err);
      showAppToast((isAr ? 'حدث خطأ أثناء تعديل القالب: ' : 'AI Edit failed: ') + (err.message || 'Unknown error'), 'error');
    } finally {
      setIsAiEditing(false);
    }
  };

  // Handle AI Template Generation Call
  const handleAiGenerate = async () => {
    if (!generatorPrompt.trim()) return;

    setIsGenerating(true);

    try {
      const response = await fetch('/api/gemini/generate-template', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: generatorType,
          prompt: generatorPrompt,
          language: generatorLang,
          category: generatorCategory
        })
      });

      const data = await response.json();
      if (data.success && data.template) {
        const generated = data.template;
        const newId = `ai-gen-${Date.now()}`;
        const newTemp: DocumentTemplate = {
          id: newId,
          title: generated.title || 'AI Generated Template',
          type: generated.type || generatorType,
          category: generated.category || generatorCategory,
          description: generated.description || `Generated from prompt: ${generatorPrompt}`,
          content: generated.content || '',
          variables: generated.variables || [],
          paymentTerms: generated.paymentTerms || 'Net 15 Days',
          notes: generated.notes || '',
          language: generatorLang
        };

        setTemplates(prev => [newTemp, ...prev]);
        setSelectedTemplateId(newId);
        setGeneratorPrompt('');
        setEditorTab('edit');
      } else {
        throw new Error(data.error || 'Generation failed');
      }
    } catch (err: any) {
      console.error("AI Generation Error:", err);
      showAppToast((isAr ? 'حدث خطأ أثناء التوليد: ' : 'Template generation failed: ') + (err.message || 'Unknown error'), 'error');
    } finally {
      setIsGenerating(false);
    }
  };

  // Handle File Upload to Extract Text / Contract Template
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    setSaveMessage(isAr ? 'جاري قراءة واستخراج نص المستند...' : 'Reading & extracting document template...');

    const reader = new FileReader();

    if (file.type.includes('text') || file.name.toLowerCase().endsWith('.txt')) {
      reader.onload = (event) => {
        try {
          const text = event.target?.result as string;
          if (text) {
            setActiveContent(text);
            setActiveTitle(file.name.replace(/\.[^/.]+$/, ""));
            setEditorTab('edit');
            setSaveMessage(isAr ? 'تم استخراج نص الملف بنجاح إلى المحرر!' : 'File content imported into template editor!');
            setTimeout(() => setSaveMessage(null), 4000);
          }
        } catch (err: any) {
          console.error("Text file import error:", err);
          showAppToast((isAr ? 'فشل قراءة الملف النصي: ' : 'Failed to read text file: ') + err.message, 'error');
        } finally {
          setIsUploading(false);
          e.target.value = '';
        }
      };
      reader.onerror = () => {
        showAppToast(isAr ? 'فشل قراءة الملف من الجهاز.' : 'Failed to read file from device.', 'error');
        setIsUploading(false);
        e.target.value = '';
      };
      reader.readAsText(file);
    } else {
      // For PDF, Images, or Office Docs
      reader.onload = async (event) => {
        try {
          const dataUrl = event.target?.result as string;
          const base64 = dataUrl ? dataUrl.split(',')[1] : null;

          if (!base64) {
            throw new Error("Could not read file data.");
          }

          // Determine exact mimeType
          let inferredMimeType = file.type;
          const lowerName = file.name.toLowerCase();
          if (!inferredMimeType || inferredMimeType === 'application/octet-stream') {
            if (lowerName.endsWith('.pdf')) {
              inferredMimeType = 'application/pdf';
            } else if (lowerName.endsWith('.png')) {
              inferredMimeType = 'image/png';
            } else if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) {
              inferredMimeType = 'image/jpeg';
            } else if (lowerName.endsWith('.doc') || lowerName.endsWith('.docx')) {
              inferredMimeType = 'application/msword';
            } else {
              inferredMimeType = 'application/pdf';
            }
          }

          const resp = await fetch('/api/analyze-contract', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              fileData: base64,
              mimeType: inferredMimeType,
              fileName: file.name
            })
          });

          const data = await resp.json();
          if (data.success && data.terms) {
            setActiveContent(data.terms);
            setActiveTitle(file.name.replace(/\.[^/.]+$/, ""));
            setEditorTab('edit'); // Automatically jump to manual editor tab to show results
            setSaveMessage(isAr ? 'تم تحويل المستند المرفوع إلى قالب قابل للتعديل!' : 'Document converted to editable template!');
            setTimeout(() => setSaveMessage(null), 5000);
          } else {
            throw new Error(data.error || 'Failed to analyze document.');
          }
        } catch (err: any) {
          console.error("File OCR import error:", err);
          showAppToast((isAr ? 'حدث خطأ أثناء معالجة المستند: ' : 'Error processing document: ') + (err.message || 'Unknown error'), 'error');
        } finally {
          setIsUploading(false);
          e.target.value = '';
        }
      };

      reader.onerror = () => {
        showAppToast(isAr ? 'فشل قراءة ملف PDF من الجهاز.' : 'Failed to read PDF file from device.', 'error');
        setIsUploading(false);
        e.target.value = '';
      };

      reader.readAsDataURL(file);
    }
  };

  // Download PDF preview
  const handleDownloadPdf = () => {
    downloadElementAsPdf('template-studio-preview-document', `${activeTitle.replace(/\s+/g, '_')}.pdf`);
  };

  // Filter templates list
  const filteredTemplates = templates.filter(t => {
    const matchesType = filterType === 'all' || t.type === filterType;
    const matchesSearch = t.title.toLowerCase().includes(searchTerm.toLowerCase()) || 
                          t.category.toLowerCase().includes(searchTerm.toLowerCase()) ||
                          t.description.toLowerCase().includes(searchTerm.toLowerCase());
    return matchesType && matchesSearch;
  });

  return (
    <div className={`flex flex-col bg-slate-900 text-slate-100 ${isStandaloneWindow ? 'fixed inset-0 z-[100] p-4 sm:p-6 overflow-y-auto bg-slate-950/95 backdrop-blur-xl' : 'w-full min-h-[85vh] rounded-2xl border border-slate-800 bg-slate-900/90 shadow-2xl overflow-hidden'}`}>
      
      {/* HEADER BAR */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 p-5 border-b border-slate-800 bg-slate-900/90">
        <div className="flex items-center gap-3">
          <div className="p-3 rounded-xl bg-gradient-to-tr from-cyan-500/20 to-blue-600/20 border border-cyan-500/30 text-cyan-400">
            <FileText className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold bg-gradient-to-r from-white via-slate-200 to-slate-400 bg-clip-text text-transparent">
                {isAr ? 'أستوديو محرر القوالب والعقود الذكي' : 'Invoices & Contracts Template Studio'}
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 flex items-center gap-1">
                <Sparkles className="w-3 h-3" /> Gemini AI Powered
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              {isAr ? 'إنشاء وتعديل وتصمِم جميع فواتير وعقود SLA الخاصة بشركة وينجي وتحديثها بالذكاء الاصطناعي' : 'Input, manually edit, refine with AI, and generate new invoice & contract templates'}
            </p>
          </div>
        </div>

        {/* HEADER ACTIONS */}
        <div className="flex items-center gap-2 flex-wrap w-full md:w-auto justify-end">
          <button
            onClick={() => setEditorTab('ai_generate')}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white shadow-lg shadow-purple-600/20 flex items-center gap-2 transition-all active:scale-95"
          >
            <Wand2 className="w-4 h-4" />
            {isAr ? 'توليد قالب جديد بالذكاء الاصطناعي' : 'Generate with AI'}
          </button>

          <SaveActionButton
            type="button"
            onClick={handleSaveTemplate}
            isLoading={isSaving}
            isAr={isAr}
            savingText={isAr ? 'جاري الحفظ...' : 'Saving...'}
            savedText={isAr ? 'تم الحفظ' : 'Saved'}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 text-white shadow-lg shadow-cyan-600/20 flex items-center gap-2 transition-all active:scale-95"
          >
            <Save className="w-4 h-4" />
            <span>{isAr ? 'حفظ القالب' : 'Save Template'}</span>
          </SaveActionButton>

          <button
            onClick={() => setIsStandaloneWindow(!isStandaloneWindow)}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors"
            title={isStandaloneWindow ? "Embed View" : "Pop-out Window View"}
          >
            {isStandaloneWindow ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          {isStandaloneWindow && onCloseWindow && (
            <button
              onClick={onCloseWindow}
              className="p-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-400 border border-rose-500/30 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* SAVE FEEDBACK BANNER */}
      {saveMessage && (
        <div className="bg-emerald-500/20 border-b border-emerald-500/30 px-6 py-2 text-xs font-medium text-emerald-300 flex items-center justify-between">
          <span className="flex items-center gap-2">
            <AnimatedCheckmark size={18} strokeWidth={2.5} strokeColor="#34d399" circleColor="#34d399" />
            <span>{saveMessage}</span>
          </span>
          <button onClick={() => setSaveMessage(null)} className="text-emerald-400 hover:text-white">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* MAIN CONTENT WORKSPACE */}
      <div className="grid grid-cols-1 lg:grid-cols-12 flex-1 divide-y lg:divide-y-0 lg:divide-x divide-slate-800 overflow-hidden">
        
        {/* SIDEBAR: TEMPLATES REGISTRY & SELECTOR (3 COLS) */}
        <div className="lg:col-span-3 p-4 flex flex-col gap-4 bg-slate-900/60 overflow-y-auto max-h-[75vh]">
          {/* FILTER & SEARCH */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
              {(['all', 'invoice', 'contract'] as const).map((type) => (
                <button
                  key={type}
                  onClick={() => setFilterType(type)}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-lg capitalize transition-all ${
                    filterType === type 
                      ? 'bg-slate-800 text-cyan-400 shadow-sm border border-slate-700' 
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {type === 'all' ? (isAr ? 'الكل' : 'All') : type === 'invoice' ? (isAr ? 'فواتير' : 'Invoices') : (isAr ? 'عقود' : 'Contracts')}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-start">
              <LiquidGlassSearch
                value={searchTerm}
                onChange={setSearchTerm}
                language={isAr ? 'ar' : 'en'}
                align="start"
                size="sm"
                expandedWidthClass="w-[min(260px,calc(100vw-4rem))] sm:w-[240px]"
              />
            </div>
          </div>

          {/* CREATE & IMPORT BUTTONS */}
          <div className="flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => handleCreateNewBlank('contract')}
                className="px-2.5 py-2 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 flex items-center justify-center gap-1.5 transition-all cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-cyan-400" />
                {isAr ? 'عقد جديد' : '+ Contract'}
              </button>
              <button
                onClick={() => handleCreateNewBlank('invoice')}
                className="px-2.5 py-2 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 flex items-center justify-center gap-1.5 transition-all cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-emerald-400" />
                {isAr ? 'فاتورة جديدة' : '+ Invoice'}
              </button>
            </div>

            <label className="w-full py-2 px-3 rounded-xl text-xs font-semibold bg-gradient-to-r from-cyan-950/60 via-slate-800 to-indigo-950/60 hover:from-cyan-900/70 hover:to-indigo-900/70 text-cyan-300 border border-cyan-500/30 flex items-center justify-center gap-2 transition-all cursor-pointer shadow-sm">
              <Upload className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span>{isUploading ? (isAr ? 'جاري رفع واستخراج الملف...' : 'Extracting Document...') : (isAr ? 'تحميل مستند PDF / وورد' : 'Upload PDF / Doc')}</span>
              <input 
                type="file" 
                accept=".txt,.pdf,.png,.jpg,.jpeg,.doc,.docx" 
                onChange={handleFileUpload} 
                className="hidden" 
              />
            </label>
          </div>

          {/* TEMPLATE CARDS LIST */}
          <div className="flex flex-col gap-2.5 flex-1">
            <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider px-1">
              {isAr ? 'المكتبة المتاحة' : 'Templates Registry'} ({filteredTemplates.length})
            </div>

            {filteredTemplates.map((tpl) => {
              const isSelected = tpl.id === selectedTemplateId;
              const isInvoice = tpl.type === 'invoice';

              return (
                <div
                  key={tpl.id}
                  onClick={() => {
                    setSelectedTemplateId(tpl.id!);
                    setEditorTab('edit');
                  }}
                  className={`p-3 rounded-xl border text-left cursor-pointer transition-all relative group ${
                    isSelected 
                      ? 'bg-cyan-950/40 border-cyan-500/50 shadow-lg shadow-cyan-950/20' 
                      : 'bg-slate-950/60 border-slate-800 hover:border-slate-700 hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                        isInvoice ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-purple-500/10 text-purple-400 border border-purple-500/20'
                      }`}>
                        {tpl.type}
                      </span>
                      {tpl.isDefault && (
                        <span className="text-[10px] text-slate-500 font-medium">System Default</span>
                      )}
                    </div>

                    {!tpl.isDefault && (
                      <SaveActionButton
                        compact
                        onClick={(e) => {
                          e.stopPropagation();
                          return handleDeleteTemplate(tpl.id!);
                        }}
                        className="opacity-0 group-hover:opacity-100 p-1 text-slate-500 hover:text-rose-400 transition-opacity cursor-pointer"
                        title="Delete template"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </SaveActionButton>
                    )}
                  </div>

                  <h3 className="text-xs font-semibold text-slate-200 mt-2 line-clamp-1">
                    {tpl.title}
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-1 line-clamp-2">
                    {tpl.description || tpl.category}
                  </p>

                  <div className="flex items-center gap-2 mt-2 text-[10px] text-slate-500">
                    <span>{tpl.variables?.length || 0} variables</span>
                    <span>•</span>
                    <span className="capitalize">{tpl.language || 'both'}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* EDITOR & WORKSPACE PANEL (9 COLS) */}
        <div className="lg:col-span-9 p-4 md:p-6 flex flex-col gap-5 bg-slate-950/40 overflow-y-auto max-h-[85vh]">
          
          {/* TAB NAVIGATION: EDIT / LIVE PREVIEW / AI EDIT / AI GENERATE */}
          <div className="flex items-center justify-between border-b border-slate-800 pb-3 flex-wrap gap-2">
            <div className="flex items-center gap-2 bg-slate-900 p-1 rounded-xl border border-slate-800">
              <button
                onClick={() => setEditorTab('edit')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-all ${
                  editorTab === 'edit' 
                    ? 'bg-slate-800 text-cyan-400 border border-slate-700 shadow-sm' 
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" />
                {isAr ? 'المحرر والبيانات' : 'Manual Editor'}
              </button>

              <button
                onClick={() => setEditorTab('preview')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-all ${
                  editorTab === 'preview' 
                    ? 'bg-slate-800 text-cyan-400 border border-slate-700 shadow-sm' 
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                {isAr ? 'المعاينة الحية والسيارات' : 'Live Preview & Tester'}
              </button>

              <button
                onClick={() => setEditorTab('ai_edit')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-all ${
                  editorTab === 'ai_edit' 
                    ? 'bg-purple-900/40 text-purple-300 border border-purple-700/50 shadow-sm' 
                    : 'text-slate-400 hover:text-purple-300'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                {isAr ? 'تعديل بالذكاء الاصطناعي' : 'Edit with AI'}
              </button>

              <button
                onClick={() => setEditorTab('ai_generate')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-all ${
                  editorTab === 'ai_generate' 
                    ? 'bg-indigo-900/40 text-indigo-300 border border-indigo-700/50 shadow-sm' 
                    : 'text-slate-400 hover:text-indigo-300'
                }`}
              >
                <Wand2 className="w-3.5 h-3.5 text-indigo-400" />
                {isAr ? 'مولد القوالب' : 'AI Generator'}
              </button>
            </div>

            {/* IMPORT DOCUMENT BUTTON */}
            <label className="px-3 py-1.5 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 cursor-pointer flex items-center gap-1.5 transition-all">
              <Upload className="w-3.5 h-3.5 text-cyan-400" />
              {isUploading ? (isAr ? 'جاري التحليل...' : 'Parsing File...') : (isAr ? 'استيراد مستند / PDF' : 'Import Document')}
              <input type="file" accept=".txt,.pdf,image/*" onChange={handleFileUpload} className="hidden" />
            </label>
          </div>

          {/* TAB 1: MANUAL EDITOR */}
          {editorTab === 'edit' && (
            <div className="flex flex-col gap-4">
              
              {/* METADATA FIELDS GRID */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    {isAr ? 'عنوان القالب' : 'Template Title'}
                  </label>
                  <input
                    type="text"
                    value={activeTitle}
                    onChange={(e) => setActiveTitle(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded-xl text-slate-100 focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    {isAr ? 'نوع المستند' : 'Document Type'}
                  </label>
                  <select
                    value={activeType}
                    onChange={(e) => setActiveType(e.target.value as TemplateType)}
                    className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded-xl text-slate-100 focus:outline-none focus:border-cyan-500"
                  >
                    <option value="contract">Contract / SLA Agreement</option>
                    <option value="invoice">Tax Invoice / Billing Document</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    {isAr ? 'الفئة' : 'Category'}
                  </label>
                  <input
                    type="text"
                    value={activeCategory}
                    onChange={(e) => setActiveCategory(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded-xl text-slate-100 focus:outline-none focus:border-cyan-500"
                  />
                </div>
              </div>

              {/* DYNAMIC VARIABLES CHIPS */}
              <div className="p-3 bg-slate-900/80 rounded-xl border border-slate-800/80">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
                    <Wand2 className="w-3.5 h-3.5 text-cyan-400" />
                    {isAr ? 'المتغيرات الديناميكية (انقر للإدراج):' : 'Click variable chip to insert placeholder:'}
                  </span>
                  <span className="text-[10px] text-slate-500">
                    {extractedVariables.length} variable tags active
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {['clientName', 'tradeLicense', 'location', 'capacity', 'weeklyVisits', 'monthlyPrice', 'contractDate', 'invoiceNumber', 'serviceType', 'subtotalAmount', 'vatAmount', 'totalAmount', 'paymentTerms'].map((vName) => (
                    <button
                      key={vName}
                      onClick={() => handleInsertVariable(vName)}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-mono bg-slate-950 hover:bg-cyan-950 text-cyan-300 border border-slate-800 hover:border-cyan-700/50 transition-all"
                    >
                      +{`{{${vName}}}`}
                    </button>
                  ))}
                </div>
              </div>

              {/* MAIN CONTENT TEXTAREA */}
              <div>
                <div className="flex items-center justify-between mb-1.5 flex-wrap gap-2">
                  <label className="text-[11px] font-medium text-slate-400">
                    {isAr ? 'محتوى نص القالب (صيغة المستند):' : 'Template Document Body Text:'}
                  </label>
                  
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setEditorTab('preview')}
                      className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 text-white flex items-center gap-1.5 transition-all shadow-md cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {isAr ? 'معاينة القالب بنماذج العملاء 👁️' : 'Preview Document with Client Samples 👁️'}
                    </button>

                    <SaveActionButton
                      type="button"
                      onClick={handleSaveTemplate}
                      isLoading={isSaving}
                      isAr={isAr}
                      savingText={isAr ? 'جاري الحفظ...' : 'Saving...'}
                      savedText={isAr ? 'تم الحفظ' : 'Saved'}
                      className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1.5 transition-all shadow-md cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{isAr ? 'حفظ القالب' : 'Save Template'}</span>
                    </SaveActionButton>
                  </div>
                </div>

                <textarea
                  value={activeContent}
                  onChange={(e) => setActiveContent(e.target.value)}
                  rows={16}
                  className="w-full p-4 text-xs font-mono bg-slate-950 border border-slate-800 rounded-xl text-slate-200 focus:outline-none focus:border-cyan-500 leading-relaxed tracking-wide"
                />
              </div>

              {/* PAYMENT TERMS & REMARKS */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    {isAr ? 'شروط الدفع الافتراضية' : 'Default Payment Terms'}
                  </label>
                  <input
                    type="text"
                    value={activePaymentTerms}
                    onChange={(e) => setActivePaymentTerms(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded-xl text-slate-100 focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    {isAr ? 'ملاحظات تشغيلية' : 'Operational Notes'}
                  </label>
                  <input
                    type="text"
                    value={activeNotes}
                    onChange={(e) => setActiveNotes(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-900 border border-slate-800 rounded-xl text-slate-100 focus:outline-none focus:border-cyan-500"
                  />
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: LIVE PREVIEW & SAMPLE VARIABLE TESTER */}
          {editorTab === 'preview' && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
              
              {/* VARIABLE SAMPLE TESTER & REAL CLIENT PICKER (4 COLS) */}
              <div className="xl:col-span-4 p-4 bg-slate-900/80 rounded-2xl border border-slate-800 flex flex-col gap-3">
                
                {/* REAL CLIENT PICKER & SAMPLE PRESETS CARD */}
                <div className="p-3 bg-gradient-to-r from-indigo-950/80 via-slate-900 to-purple-950/80 border border-indigo-500/40 rounded-xl flex flex-col gap-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-indigo-200 flex items-center gap-1.5">
                      <User className="w-4 h-4 text-indigo-400" />
                      {isAr ? 'اختبار وتعبئة ببيانات عميل:' : 'Test with Client Examples/Samples:'}
                    </span>
                    <span className="text-[10px] bg-indigo-900/60 text-indigo-300 px-2 py-0.5 rounded-full border border-indigo-700/50 font-mono">
                      {clientsList.length} {isAr ? 'عميل حقيقي' : 'real clients'}
                    </span>
                  </div>

                  {/* REAL CLIENT SELECT DROPDOWN */}
                  <select
                    value={selectedClientId}
                    onChange={(e) => handleSelectRealClient(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-indigo-500/40 rounded-xl text-indigo-100 font-medium focus:outline-none focus:border-indigo-400 cursor-pointer"
                  >
                    <option value="">{isAr ? '-- اختر عميلاً حقيقياً من قاعدة البيانات --' : '-- Choose Real Client from Database --'}</option>
                    {clientsList.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.branchName ? `(${c.branchName})` : ''} - {c.location || 'Al Ain'}
                      </option>
                    ))}
                  </select>

                  {/* QUICK SAMPLE PRESETS */}
                  <div className="flex flex-col gap-1 pt-1 border-t border-indigo-900/50">
                    <span className="text-[10px] text-slate-400 font-medium">
                      {isAr ? 'أو حمل نموذج تجريبي جاهز كعينة:' : 'Or load a sample client profile:'}
                    </span>
                    <div className="grid grid-cols-1 gap-1">
                      {SAMPLE_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          onClick={() => handleApplyPreset(preset.vars)}
                          className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-slate-950/80 hover:bg-indigo-900/50 text-indigo-200 border border-indigo-800/40 flex items-center justify-between transition-all cursor-pointer hover:border-indigo-500/50"
                        >
                          <span>{preset.label}</span>
                          <span className="text-[9px] font-mono text-cyan-400">{preset.vars.capacity}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {selectedClientId && (
                    <div className="text-[10px] text-emerald-400 flex items-center gap-1 font-mono pt-1 border-t border-indigo-900/40">
                      <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                      <span>{isAr ? 'تم تطبيق متغيرات العميل الحقيقي' : 'Real client data mapped successfully'}</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-1">
                  <h3 className="text-xs font-semibold text-slate-200 flex items-center gap-2">
                    <RefreshCw className="w-3.5 h-3.5 text-cyan-400" />
                    {isAr ? 'قيم المتغيرات' : 'Variable Values'}
                  </h3>
                  <span className="text-[10px] text-slate-400">
                    {Object.keys(sampleVars).length} fields
                  </span>
                </div>

                <div className="flex flex-col gap-2 flex-1 overflow-y-auto max-h-[420px] pr-1">
                  {Object.entries(sampleVars).map(([key, val]) => (
                    <div key={key}>
                      <label className="block text-[10px] font-mono text-cyan-400 mb-0.5">
                        {`{{${key}}}`}
                      </label>
                      <input
                        type="text"
                        value={val}
                        onChange={(e) => setSampleVars(prev => ({ ...prev, [key]: e.target.value }))}
                        className="w-full px-2.5 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-cyan-500"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* RENDERED PREVIEW DOCUMENT (8 COLS) */}
              <div className="xl:col-span-8 flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  
                  {/* LAYOUT VIEW TOGGLE */}
                  <div className="flex items-center gap-1.5 bg-slate-900 p-1 rounded-xl border border-slate-800">
                    <button
                      onClick={() => setPreviewLayoutMode('formatted')}
                      className={`px-3 py-1 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 ${
                        previewLayoutMode === 'formatted'
                          ? 'bg-cyan-600 text-white shadow-sm'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {isAr ? 'عرض العقد المنسق' : 'Formatted Executive View'}
                    </button>
                    <button
                      onClick={() => setPreviewLayoutMode('raw')}
                      className={`px-3 py-1 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 ${
                        previewLayoutMode === 'raw'
                          ? 'bg-cyan-600 text-white shadow-sm'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <FileCode className="w-3.5 h-3.5" />
                      {isAr ? 'النص الخام' : 'Plain Text Code'}
                    </button>
                  </div>

                  {/* ACTION BUTTONS */}
                  <div className="flex items-center gap-2">
                    {sampleVars.clientName && (
                      <button
                        onClick={() => {
                          const text = `📄 *Official Document - ${activeTitle}*\n\nDear *${sampleVars.clientName}*,\n\nPlease find your official ${activeType} document details from Wingi Solutions:\n\n• Document Ref: ${sampleVars.tradeLicense || 'SLA'}\n• Effective Date: ${sampleVars.contractDate || 'Today'}\n• Total Amount: ${sampleVars.totalAmount || sampleVars.monthlyPrice || 'As agreed'} AED\n\nThank you for choosing Wingi Environmental Solutions!`;
                          window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
                        }}
                        className="px-3 py-1.5 rounded-xl text-xs font-medium bg-emerald-700 hover:bg-emerald-600 text-white flex items-center gap-1.5 transition-all shadow-sm"
                        title="Share summary via WhatsApp"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        {isAr ? 'مشاركة WhatsApp' : 'Share WhatsApp'}
                      </button>
                    )}

                    <button
                      onClick={handleDownloadPdf}
                      className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-cyan-600 hover:bg-cyan-500 text-white flex items-center gap-1.5 transition-all shadow-md"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {isAr ? 'تصدير PDF رسميا' : 'Export Official PDF'}
                    </button>
                  </div>
                </div>

                {/* OFFICIAL DOCUMENT CANVAS */}
                <div 
                  id="template-studio-preview-document"
                  className="p-8 bg-white text-slate-900 rounded-2xl shadow-2xl border border-slate-200 font-sans min-h-[600px] flex flex-col justify-between"
                >
                  <div>
                    {/* WINGI OFFICIAL HEADER */}
                    <div className="flex items-start justify-between border-b-2 border-cyan-600 pb-4 mb-6">
                      <div className="flex items-center gap-3">
                        <WingiLogo className="w-10 h-10 text-cyan-700" />
                        <div>
                          <h2 className="text-base sm:text-lg font-black tracking-tight text-slate-900 uppercase">
                            WINGI For Grease Traps Cleaning & Wastes Removal L.L.C -S.P.C
                          </h2>
                          <p className="text-xs text-slate-600 font-medium">
                            Al Ain Municipal Waste & Compliance Operations • TRN: 100254854500003
                          </p>
                        </div>
                      </div>

                      <div className="text-right">
                        <span className="px-3 py-1 rounded-full text-xs font-bold bg-cyan-100 text-cyan-800 uppercase tracking-wider">
                          {activeType}
                        </span>
                        <p className="text-[10px] text-slate-500 mt-1 font-mono">
                          Date: {sampleVars.contractDate || new Date().toLocaleDateString()}
                        </p>
                      </div>
                    </div>

                    {/* RESOLVED BODY CONTENT WITH FORMATTED EXECUTIVE STYLING */}
                    {renderFormattedDocument(renderResolvedPreview())}
                  </div>

                  {/* OFFICIAL FOOTER */}
                  <div className="border-t border-slate-200 pt-4 mt-8 flex items-center justify-between text-[10px] text-slate-500 font-mono">
                    <div>
                      Official Digital Document • Wingi Connect Infrastructure
                    </div>
                    <div>
                      Page 1 of 1 • Official Environmental Service Record
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: EDIT WITH AI ASSISTANT */}
          {editorTab === 'ai_edit' && (
            <div className="p-6 bg-purple-950/20 border border-purple-500/30 rounded-2xl flex flex-col gap-5">
              <div className="flex items-center gap-3">
                <div className="p-3 rounded-xl bg-purple-500/20 border border-purple-500/30 text-purple-300">
                  <Sparkles className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-purple-200">
                    {isAr ? 'تعديل وتطوير القالب بالذكاء الاصطناعي (Gemini)' : 'Edit & Refine Template with Gemini AI'}
                  </h3>
                  <p className="text-xs text-purple-300/70">
                    {isAr ? 'اطلب من الذكاء الاصطناعي إضافة بنود قانونية، أو ترجمته للعربية، أو تعديل شروط الدفع والضرائب.' : 'Describe how you want to modify this template (e.g. translate to Arabic, add legal penalty clauses, or format VAT breakdown).'}
                  </p>
                </div>
              </div>

              {/* QUICK SUGGESTIONS BUTTONS */}
              <div className="flex flex-wrap gap-2">
                {[
                  { label: isAr ? 'ترجمة ثنائية اللغة (En/Ar)' : 'Make Bilingual (En/Ar)', prompt: 'Format this entire template as bilingual side-by-side English and Arabic.' },
                  { label: isAr ? 'إضافة ضريبة 5% والتفاصيل' : 'Add 5% VAT & Tax Table', prompt: 'Include standard UAE 5% VAT calculation table and official TRN disclaimer.' },
                  { label: isAr ? 'إضافة بنود السلامة والبيئة' : 'Add Environmental Safety Terms', prompt: 'Add municipal environmental safety and health inspection clauses.' },
                  { label: isAr ? 'تشديد شروط الدفع' : 'Stricter Payment Terms', prompt: 'Add strict late payment penalties (2% per month) and net 7-day payment window.' }
                ].map((sug, idx) => (
                  <button
                    key={idx}
                    onClick={() => setAiInstruction(sug.prompt)}
                    className="px-3 py-1.5 rounded-xl text-xs bg-purple-900/40 hover:bg-purple-800/60 text-purple-200 border border-purple-700/50 transition-all"
                  >
                    ✨ {sug.label}
                  </button>
                ))}
              </div>

              {/* INSTRUCTION INPUT */}
              <div>
                <label className="block text-xs font-medium text-purple-300 mb-2">
                  {isAr ? 'توجيهات الذكاء الاصطناعي للتعديل:' : 'AI Edit Instructions:'}
                </label>
                <textarea
                  value={aiInstruction}
                  onChange={(e) => setAiInstruction(e.target.value)}
                  rows={4}
                  placeholder={isAr ? 'مثال: أضف بنداً ينص على خصم 10% عند الدفع المسبق لـ 12 شهراً وترجمة هذا البند للغة العربية...' : 'Example: Add a clause specifying 10% discount for annual upfront payments and translate the clause into Arabic...'}
                  className="w-full p-3 text-xs bg-slate-950 border border-purple-800/60 rounded-xl text-slate-100 placeholder-purple-400/40 focus:outline-none focus:border-purple-400"
                />
              </div>

              <div className="flex items-center justify-between">
                <button
                  onClick={handleAiEdit}
                  disabled={isAiEditing || !aiInstruction.trim()}
                  className="px-5 py-2.5 rounded-xl text-xs font-semibold bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white shadow-lg shadow-purple-600/30 flex items-center gap-2 transition-all active:scale-95 disabled:opacity-50"
                >
                  {isAiEditing ? <WingiInlineLoader className="w-5 h-5" /> : <Sparkles className="w-4 h-4" />}
                  {isAiEditing ? (isAr ? 'جاري معالجة التعديلات...' : 'Gemini is modifying...') : (isAr ? 'تطبيق التعديلات بالذكاء الاصطناعي' : 'Apply AI Edit')}
                </button>

                {aiEditSummary && (
                  <span className="text-xs font-medium text-emerald-400 flex items-center gap-1.5">
                    <Check className="w-4 h-4" /> {aiEditSummary}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: GENERATE NEW TEMPLATE WITH AI */}
          {editorTab === 'ai_generate' && (
            <div className="p-6 bg-indigo-950/20 border border-indigo-500/30 rounded-2xl flex flex-col gap-5">
              <div className="flex items-center gap-3">
                <div className="p-3 rounded-xl bg-indigo-500/20 border border-indigo-500/30 text-indigo-300">
                  <Wand2 className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-indigo-200">
                    {isAr ? 'إنشاء وتوليد قالب جديد بالكامل بالذكاء الاصطناعي' : 'Generate Brand New Template with Gemini AI'}
                  </h3>
                  <p className="text-xs text-indigo-300/70">
                    {isAr ? 'أدخل وصف الفاتورة أو العقد الجديد وسيقوم نظام جيمي بصياغة القالب ومتغيراته بالكامل.' : 'Provide a description of the document or agreement you need, and Gemini will generate a custom structured template.'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-indigo-300 mb-1">
                    {isAr ? 'نوع القالب' : 'Document Type'}
                  </label>
                  <select
                    value={generatorType}
                    onChange={(e) => setGeneratorType(e.target.value as TemplateType)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-indigo-800/60 rounded-xl text-slate-100 focus:outline-none focus:border-indigo-400"
                  >
                    <option value="contract">Contract / SLA Agreement</option>
                    <option value="invoice">Tax Invoice / Billing Document</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-indigo-300 mb-1">
                    {isAr ? 'اللغة' : 'Language'}
                  </label>
                  <select
                    value={generatorLang}
                    onChange={(e) => setGeneratorLang(e.target.value as any)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-indigo-800/60 rounded-xl text-slate-100 focus:outline-none focus:border-indigo-400"
                  >
                    <option value="both">Bilingual (English & Arabic)</option>
                    <option value="en">English Only</option>
                    <option value="ar">Arabic Only</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-indigo-300 mb-1">
                    {isAr ? 'الفئة' : 'Category'}
                  </label>
                  <input
                    type="text"
                    value={generatorCategory}
                    onChange={(e) => setGeneratorCategory(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-950 border border-indigo-800/60 rounded-xl text-slate-100 focus:outline-none focus:border-indigo-400"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-indigo-300 mb-2">
                  {isAr ? 'وصف القالب والتفاصيل المطلوبة:' : 'Template Requirements Prompt:'}
                </label>
                <textarea
                  value={generatorPrompt}
                  onChange={(e) => setGeneratorPrompt(e.target.value)}
                  rows={5}
                  placeholder={isAr ? 'مثال: قم بإنشاء عقد اتفاقية صيانة مصائد الشحوم لسلسلة مطاعم متعددة الفروع مع زيارات أسبوعية، وشروط دفع شهري مسبق، وبند طوارئ 24 ساعة باللغتين العربية والإنجليزية...' : 'Example: Generate a multi-branch franchise grease trap maintenance covenant with weekly visits, 5% annual escalation clause, and emergency callout terms in both English and Arabic...'}
                  className="w-full p-3 text-xs bg-slate-950 border border-indigo-800/60 rounded-xl text-slate-100 placeholder-indigo-400/40 focus:outline-none focus:border-indigo-400"
                />
              </div>

              <button
                onClick={handleAiGenerate}
                disabled={isGenerating || !generatorPrompt.trim()}
                className="px-5 py-2.5 rounded-xl text-xs font-semibold bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white shadow-lg shadow-indigo-600/30 flex items-center justify-center gap-2 transition-all active:scale-95 disabled:opacity-50"
              >
                {isGenerating ? <WingiInlineLoader className="w-5 h-5" /> : <Wand2 className="w-4 h-4" />}
                {isGenerating ? (isAr ? 'جاري إنشاء القالب بالذكاء الاصطناعي...' : 'Generating Template...') : (isAr ? 'إنشاء القالب بالذكاء الاصطناعي' : 'Generate Template')}
              </button>
            </div>
          )}

        </div>
      </div>
    </div>
  );
}
