import React, { createContext, useContext, useState, useEffect } from 'react';

export type Language = 'en' | 'ar';

export const translations = {
  en: {
    // Shared / Common
    appName: 'Wingi Connect',
    crmOperations: 'CRM Operations',
    tagline: 'Professional Flow & Client Relationship Manager',
    ownerAuth: 'Owner Authorization',
    adminGateway: 'Wingi Connect Administration Gateway',
    gatewayReturn: 'Return to Login Gateway',
    cloudSync: 'Cloud Sync',
    connecting: 'Connecting...',
    offline: 'Offline',
    back: 'Back',
    cancel: 'Cancel',
    save: 'Save',
    loading: 'Loading...',
    success: 'Success',
    error: 'Error',
    searchPlaceholder: 'Search clients, trade licenses or contacts...',
    allRightsReserved: 'All Rights Reserved. Wingi Connect, Al Ain.',

    // Notification Consent Prompt
    mandatoryTitle: 'Live Broadcast Sync',
    mandatorySub: 'Al Ain Municipality Protocol',
    mandatoryDesc1: 'In compliance with wastewater standards, Wingi Connect utilizes live broadcast notifications to dispatch suction fleets, notify emergency alerts, and deliver municipal hygiene certifications.',
    mandatoryDesc2: 'Under UAE public health covenants, all active business supervisors, compliance officers, and operators are required to maintain active real-time notification streams.',
    mandatoryAccept: 'Allow & Enable Broadcasts',
    mandatoryClose: 'Close Application',
    terminatedTitle: 'Application Terminated',
    terminatedSub: 'Access Suspended',
    terminatedDesc1: 'You have chosen to close the application.',
    terminatedDesc2: 'Under Al Ain Municipality operational mandate 2026, all active accounts must authorize broadcast compliance notifications to prevent grease trap blockages or solid food-waste spill hazards.',
    terminatedDesc3: 'To restore connection, please reload the browser and select \'Allow & Enable Broadcasts\' on the initial prompt.',
    terminatedReload: 'Reload and Grant Access',

    // SignInGate
    signInTitle: 'Wingi Secure Ledger',
    signInSubtitle: 'Al Ain Wastewater Compliance',
    chooseProfile: 'Select Your Professional Profile',
    enterPasscode: 'Enter 4-Digit Passcode',
    passcodePlaceholder: '••••',
    signInBtn: 'Authenticate Session',
    wrongPasscode: 'Incorrect passcode. Access denied.',
    accessClientPortal: 'Looking for Client Portal?',
    clientPortalSub: 'Enter Client ID to self-serve billing and compliance certs.',
    clientGatewayTitle: 'Self-Service Status Gateway',
    clientGatewayDesc: 'Securely inspect your business contracts, grease trap disposal compliance certifications, and pay pending service ledger invoices directly.',
    clientId: 'Client ID',
    portalPasscode: 'Portal Passcode',
    enterPasscodePlaceholder: 'Enter 4-digit passcode',
    logIn: 'Log In',
    areYouTeamMember: 'Are you a Wingi team member?',
    employeeQuestion: 'Employee?',
    loginNote: '* Note: Client ID and Passcode credentials are provided on service agreements or dispatch receipts. Operated in accordance with Al Ain environmental safety codes.',
    exitPortal: 'Exit Portal',
    employeeLogin: 'Employee?',

    // Main Portal Tabs
    tabContracts: 'SLA Contracts',
    tabSchedules: 'Operational Schedules',
    tabLogistics: 'Fleet Logistics',
    tabAccounting: 'Ledger & Accounting',
    tabIncomeSplit: 'Income Split & Bills',
    tabClientExpenses: 'Expenses Taken from Clients',
    tabITDesk: 'IT Desk & Logs',
    tabProfileSettings: 'Profile Settings',
    tabConsumables: 'Consumables & Expenses',
    addExpenseBtn: 'Log Consumable / Purchase',
    productNameLabel: 'Product Detail / Name',
    quantityLabel: 'Quantity',
    priceLabel: 'Price (AED)',
    vendorLabel: 'Vendor / Supplier',
    categoryLabel: 'Category',
    dateLabel: 'Invoice / Purchase Date',
    invoiceLabel: 'Invoice Attachment (Mandatory)',
    notesLabel: 'Operational Remarks',
    totalCostLabel: 'Total Spent',
    expenseSaved: 'Purchase logged successfully!',
    invoiceRequired: 'An invoice image, photo, or PDF attachment is mandatory.',
    allExpensesLedger: 'Consumables Ledger',
    filterByMonth: 'Group by Month',
    noExpensesFound: 'No consumable purchases found.',
    allMonths: 'All Months',
    viewInvoice: 'View Invoice',
    takePhoto: 'Take Invoice Photo',
    uploadFile: 'Upload Image / PDF',
    logout: 'Logout',

    // Dashboard Stats
    activeClients: 'Active Clients',
    averageCompliance: 'Avg Compliance',
    monthlyInvoiced: 'Monthly Ledger',
    fleetStatus: 'Suction Fleet',
    activeContractsLabel: 'Registered active SLA covenants',
    greaseTrapCovenantLabel: 'Grease trap capacity covenants',
    unpaidInvoicesLabel: 'Unpaid operational invoices',
    trucksOperational: 'High-vacuum service teams online',

    // Client Form / SLA Controls
    newClientBtn: 'Register New SLA Client',
    editClientTitle: 'Modify SLA Compliance Covenant',
    newClientTitle: 'Register Wastewater SLA Client',
    businessDetails: 'Business Profile Details',
    businessName: 'Business / Establishment Name',
    tradeLicense: 'DED Trade License Number',
    establishmentCategory: 'Establishment Category / Activity',
    contactDetails: 'Contact & Authority Profile',
    authorizedSignatory: 'Authorized Person Name',
    signatoryMobile: 'Mobile Number (+971)',
    signatoryEmail: 'Compliance Notification Email',
    slaSpecs: 'SLA & Specialised Technical Team Specs',
    complianceStatus: 'Compliance Status',
    covenantTerms: 'SLA Agreement Covenant Terms',
    capacityLiters: 'Grease Trap Capacity (Liters)',
    weeklyVisits: 'Contracted Weekly Suction Visits',
    monthlyPrice: 'Agreed Monthly SLA Price (AED)',
    contractFile: 'Signed SLA Contract Document (PDF/Image)',
    uploadDragDrop: 'Drag and drop SLA file, or click to browse',
    uploadSuccess: 'File securely uploaded to compliance registry',
    aiExtractionTitle: 'AI Smart SLA Parser',
    aiExtractionDesc: 'The system automatically extracts core compliance clauses, covenants, and legal SLA obligations using Gemini models.',
    aiExtractedTerms: 'AI Extracted Contract Terms',
    submittingClient: 'Registering compliance covenants in Firestore...',
    savingChanges: 'Saving modifications...',
    clientSavedSuccess: 'Compliance SLA successfully registered!',

    // Client Details view & Client Portal
    welcomePortal: 'Compliance Portal',
    clientPortalWelcome: 'Establishment SLA Portal',
    portalSubtext: 'Real-time Al Ain Municipality compliance ledger, suction logs, and invoices.',
    signedContractDoc: 'Signed SLA Contract',
    livePreview: 'Live Document Preview',
    aiSmartSummary: 'AI Smart Summary',
    downloadPdf: 'Download PDF',
    openNewTab: 'Open in New Tab',
    reassemblingChunks: 'Reassembling Secure Contract Chunks...',
    previewRestrictionTitle: 'Browser Security Preview Restriction',
    previewRestrictionBody: 'Websites cannot reliably embed PDFs inside sandboxed frames. If the viewer below is blank, use the buttons on the right or click "Open App in New Tab" on the top-right of your screen.',
    backToLivePreview: 'Back to Live Preview',
    complianceSlaTerms: 'AI-Extracted Compliance SLA Terms',
    covenantAnalysis: 'Legally binding covenant analysis',
    serviceHistory: 'Verified Suction & Service Logs',
    dispatchFeedback: 'Technician Dispatch Feedback',
    noServiceHistory: 'No suction logs found. The first fleet service has been dispatched for this weekly cycle.',
    invoicesRecords: 'Billing Ledger & Municipal Invoices',
    invoiceNumber: 'Invoice ID',
    invoicePeriod: 'Billing Period',
    amountAed: 'Amount (AED)',
    statusLabel: 'Status',
    actionLabel: 'Actions',
    invoiceUnpaid: 'Unpaid',
    invoicePaid: 'Paid',
    invoiceOverdue: 'Overdue',
    payInvoice: 'Pay Securely',
    invoicePaidSuccess: 'Invoice Paid Successfully! Municipal clearance certificate issued.',
    unsupportedFileEmbed: 'This file type is not natively embeddable. Please use the Download button.',
    slaledgerStored: 'The SLA document is securely archived on the compliance ledger.',

    // Logistics & Operations
    activeDispatches: 'Active Dispatch Logs',
    operationalVehicles: 'Operational Technical Teams',
    dispatchJob: 'Dispatch Job',
    dispatchedFleet: 'Specialised technical team dispatched successfully.',
    routeCoordinates: 'Coordinates',
    tankerCapacity: 'Pumping Capacity',
    fleetDriver: 'Operator',
    completedSuctions: 'Completed Suctions',

    // Calendar & Scheduler
    calendarTitle: 'Weekly Operation Map',
    noVisitsPlanned: 'No visits planned for this day.',
    weeklyTarget: 'Weekly target achieved',

    // IT Desk
    systemDiagnostics: 'System Security & Diagnostics',
    activeSessions: 'Active Online Sessions',
    auditLogs: 'Audit Trial Logs',
    sandboxAlert: 'Sandbox Warning: Dynamic downloads inside iframe are constrained by the browser. If export fails, open the app in a new tab.',

    // Language Toggle
    changeLanguage: 'Language / اللغة',
    enLabel: 'English',
    arLabel: 'العربية'
  },
  ar: {
    // Shared / Common
    appName: 'وينجي كونكت',
    crmOperations: 'عمليات إدارة العملاء',
    tagline: 'نظام إدارة التدفق المهني وعلاقات العملاء',
    ownerAuth: 'تفويض المالك',
    adminGateway: 'بوابة إدارة وينجي كونكت الأمنية',
    gatewayReturn: 'العودة إلى بوابة تسجيل الدخول',
    cloudSync: 'مزامنة السحابة',
    connecting: 'جاري الاتصال...',
    offline: 'غير متصل بالإنترنت',
    back: 'رجوع',
    cancel: 'إلغاء',
    save: 'حفظ',
    loading: 'جاري التحميل...',
    success: 'تم بنجاح',
    error: 'خطأ',
    searchPlaceholder: 'ابحث عن العملاء، الرخص التجارية أو جهات الاتصال...',
    allRightsReserved: 'جميع الحقوق محفوظة. وينجي كونكت، العين.',

    // Notification Consent Prompt
    mandatoryTitle: 'مزامنة البث المباشر',
    mandatorySub: 'بروتوكول بلدية العين',
    mandatoryDesc1: 'التزاماً بمعايير مياه الصرف الصحي والبيئة، يستخدم وينجي كونكت إشعارات البث المباشر لتوجيه أساطيل صهاريج الشفط وتنبيه حالات الطوارئ وتقديم شهادات الصحة البلدية.',
    mandatoryDesc2: 'بموجب قوانين الصحة العامة في دولة الإمارات العربية المتحدة، يُطلب من جميع مشرفي الأعمال ومسؤولي الامتثال والمشغلين الحفاظ على تنشيط إشعارات البث في الوقت الفعلي.',
    mandatoryAccept: 'السماح وتفعيل البث المباشر',
    mandatoryClose: 'إغلاق التطبيق',
    terminatedTitle: 'تم إنهاء التطبيق',
    terminatedSub: 'تم تعليق الوصول',
    terminatedDesc1: 'لقد اخترت إغلاق التطبيق وتعليق الاتصال.',
    terminatedDesc2: 'بموجب تفويض بلدية العين لعام 2026، يجب على جميع الحسابات النشطة السماح بإشعارات البث لمنع انسداد مصائد الشحوم أو مخاطر تسرب النفايات الغذائية الصلبة.',
    terminatedDesc3: 'لاستعادة الاتصال، يرجى إعادة تحميل المتصفح واختيار "السماح وتفعيل البث المباشر" في المطالبة الأولية.',
    terminatedReload: 'إعادة التحميل ومنح الإذن',

    // SignInGate
    signInTitle: 'سجل وينجي الآمن',
    signInSubtitle: 'امتثال الصرف الصحي ببلدية العين',
    chooseProfile: 'اختر ملفك المهني للدخول',
    enterPasscode: 'أدخل رمز المرور المكون من 4 أرقام',
    passcodePlaceholder: '••••',
    signInBtn: 'توثيق الجلسة',
    wrongPasscode: 'رمز المرور غير صحيح. تم رفض الوصول.',
    accessClientPortal: 'هل تبحث عن بوابة العميل؟',
    clientPortalSub: 'أدخل رقم العميل للوصول إلى الفواتير وشهادات الامتثال بيسر وسهولة.',
    clientGatewayTitle: 'بوابة الخدمة الذاتية لحالة العميل',
    clientGatewayDesc: 'راجع عقودك، وشهادات امتثال التخلص من الشحوم لمصيدتك، وسدد الفواتير المستحقة مباشرة دون عناء.',
    clientId: 'رقم العميل',
    portalPasscode: 'رمز مرور البوابة',
    enterPasscodePlaceholder: 'أدخل رمز المرور المكون من 4 أرقام',
    logIn: 'تسجيل الدخول',
    areYouTeamMember: 'هل أنت عضو في فريق عمل وينجي؟',
    employeeQuestion: 'موظف؟',
    loginNote: '* ملاحظة: يتم توفير رقم العميل ورمز المرور في اتفاقيات الخدمة أو إيصالات الشحن. يُدار النظام وفقاً للرموز البيئية لبلدية العين.',
    exitPortal: 'الخروج من البوابة',
    employeeLogin: 'موظف؟',

    // Main Portal Tabs
    tabContracts: 'عقود SLA والامتثال',
    tabSchedules: 'الجدول التشغيلي',
    tabLogistics: 'أسطول الخدمات اللوجستية',
    tabAccounting: 'الحسابات والفواتير',
    tabIncomeSplit: 'تقسيم الدخل والمصروفات',
    tabClientExpenses: 'المصروفات المأخوذة من العملاء',
    tabITDesk: 'مكتب تكنولوجيا المعلومات',
    tabProfileSettings: 'إعدادات الملف الشخصي',
    tabConsumables: 'المشتريات والمستهلكات',
    addExpenseBtn: 'تسجيل شراء مستهلكات',
    productNameLabel: 'اسم المنتج / التفاصيل',
    quantityLabel: 'الكمية',
    priceLabel: 'سعر الوحدة (درهم)',
    vendorLabel: 'المورد / البائع',
    categoryLabel: 'الفئة',
    dateLabel: 'تاريخ الفاتورة / الشراء',
    invoiceLabel: 'إرفاق الفاتورة (إلزامي)',
    notesLabel: 'ملاحظات تشغيلية',
    totalCostLabel: 'إجمالي التكلفة',
    expenseSaved: 'تم تسجيل الشراء بنجاح!',
    invoiceRequired: 'إرفاق صورة الفاتورة أو ملف PDF أمر إلزامي.',
    allExpensesLedger: 'دفتر المستهلكات والمشتريات',
    filterByMonth: 'تصفية حسب الشهر',
    noExpensesFound: 'لم يتم العثور على أي مشتريات.',
    allMonths: 'كل الشهور',
    viewInvoice: 'عرض الفاتورة',
    takePhoto: 'التقاط صورة الفاتورة',
    uploadFile: 'تحميل صورة / ملف PDF',
    logout: 'تسجيل الخروج',

    // Dashboard Stats
    activeClients: 'العملاء النشطون',
    averageCompliance: 'متوسط الامتثال',
    monthlyInvoiced: 'سجل الحسابات الشهري',
    fleetStatus: 'أسطول صهاريج الشفط',
    activeContractsLabel: 'عقود SLA المسجلة والنشطة',
    greaseTrapCovenantLabel: 'التزامات سعة مصائد الشحوم',
    unpaidInvoicesLabel: 'الفواتير التشغيلية غير المدفوعة',
    trucksOperational: 'صهاريج تفريغ الضغط العالي المتصلة',

    // Client Form / SLA Controls
    newClientBtn: 'تسجيل عميل SLA جديد',
    editClientTitle: 'تعديل التزامات امتثال عقد SLA',
    newClientTitle: 'تسجيل عميل مياه عادمة SLA جديد',
    businessDetails: 'تفاصيل ملف المنشأة',
    businessName: 'اسم المنشأة / الاسم التجاري',
    tradeLicense: 'رقم الرخصة التجارية (دائرة التنمية الاقتصادية)',
    establishmentCategory: 'فئة المنشأة / نوع النشاط',
    contactDetails: 'بيانات الاتصال والشخص المسؤول',
    authorizedSignatory: 'اسم الشخص المصرح له بالتوقيع',
    signatoryMobile: 'رقم الهاتف المتحرك (+971)',
    signatoryEmail: 'البريد الإلكتروني لإشعارات الامتثال',
    slaSpecs: 'مواصفات عقد SLA والفرق الفنية المتخصصة',
    complianceStatus: 'حالة الامتثال والمطابقة',
    covenantTerms: 'بنود وشروط اتفاقية عقد SLA',
    capacityLiters: 'سعة مصيدة الشحوم (باللتر)',
    weeklyVisits: 'عدد زيارات الشفط الأسبوعية المتعاقد عليها',
    monthlyPrice: 'سعر عقد SLA الشهري المتفق عليه (درهم)',
    contractFile: 'مستند عقد SLA الموقع (PDF / صورة)',
    uploadDragDrop: 'اسحب ملف العقد وأفلته هنا، أو انقر للتصفح',
    uploadSuccess: 'تم تحميل الملف بأمان إلى سجل الامتثال',
    aiExtractionTitle: 'محلل العقود الذكي بالذكاء الاصطناعي',
    aiExtractionDesc: 'يقوم النظام تلقائياً باستخراج البنود الأساسية والالتزامات القانونية لعقد SLA باستخدام نماذج جيمي.',
    aiExtractedTerms: 'الشروط المستخرجة بالذكاء الاصطناعي',
    submittingClient: 'جاري تسجيل التزامات الامتثال في قاعدة البيانات...',
    savingChanges: 'جاري حفظ التعديلات والمطابقة...',
    clientSavedSuccess: 'تم تسجيل عقد SLA للامتثال بنجاح!',

    // Client Details view & Client Portal
    welcomePortal: 'بوابة الامتثال',
    clientPortalWelcome: 'بوابة عقود SLA للمنشأة',
    portalSubtext: 'السجل الفوري لامتثال بلدية العين، سجلات عمليات الشفط، والفواتير.',
    signedContractDoc: 'عقد SLA المعتمد والموقع',
    livePreview: 'معاينة حية للمستند',
    aiSmartSummary: 'ملخص الذكاء الاصطناعي',
    downloadPdf: 'تحميل مستند PDF',
    openNewTab: 'فتح في علامة تبويب جديدة',
    reassemblingChunks: 'جاري إعادة تجميع أجزاء المستند المؤمنة...',
    previewRestrictionTitle: 'قيود المعاينة الأمنية للمتصفح',
    previewRestrictionBody: 'لا تسمح بعض المتصفحات بعرض مستندات PDF بشكل آمن داخل الإطارات المعزولة. إذا كانت المعاينة أدناه فارغة، استخدم الأزرار على اليمين أو انقر على "فتح التطبيق في علامة تبويب جديدة" أعلى الشاشة.',
    backToLivePreview: 'العودة للمعاينة الحية',
    complianceSlaTerms: 'شروط الامتثال لعقود SLA المستخرجة ذكياً',
    covenantAnalysis: 'تحليل البنود والالتزامات القانونية الملزمة',
    serviceHistory: 'سجلات زيارات الشفط المعتمدة',
    dispatchFeedback: 'ملاحظات الفنيين الميدانيين',
    noServiceHistory: 'لم يتم العثور على سجلات شفط سابقة. تم جدولة أول زيارة للأسطول في هذه الدورة الأسبوعية.',
    invoicesRecords: 'سجل الحسابات والفواتير البلدية',
    invoiceNumber: 'رقم الفاتورة',
    invoicePeriod: 'فترة الفوترة',
    amountAed: 'المبلغ (درهم إماراتي)',
    statusLabel: 'الحالة',
    actionLabel: 'الإجراءات',
    invoiceUnpaid: 'غير مدفوعة',
    invoicePaid: 'مدفوعة',
    invoiceOverdue: 'متأخرة',
    payInvoice: 'دفع الفاتورة بأمان',
    invoicePaidSuccess: 'تم دفع الفاتورة بنجاح! تم إصدار شهادة براءة الذمة البلدية.',
    unsupportedFileEmbed: 'نوع هذا الملف لا يدعم المعاينة المباشرة. يرجى استخدام زر التحميل.',
    slaledgerStored: 'مستند عقد SLA محفوظ بشكل آمن في سجل الامتثال للبلدية.',

    // Logistics & Operations
    activeDispatches: 'سجل المهام والمهندسين النشطة',
    operationalVehicles: 'الفرق الفنية المتخصصة العاملة والمجهزة',
    dispatchJob: 'توجيه الفريق الفني المتخصص الميداني',
    dispatchedFleet: 'تم توجيه الفريق الفني المتخصص الميداني بنجاح.',
    routeCoordinates: 'الإحداثيات الجغرافية',
    tankerCapacity: 'سعة المضخة والمعدات',
    fleetDriver: 'السائق والمشغل',
    completedSuctions: 'عمليات الشفط المكتملة',

    // Calendar & Scheduler
    calendarTitle: 'مخطط العمليات الأسبوعي الميداني',
    noVisitsPlanned: 'لا توجد زيارات شفط مجدولة اليوم.',
    weeklyTarget: 'تم تحقيق الهدف الأسبوعي بنجاح',

    // IT Desk
    systemDiagnostics: 'تشخيص وأمن النظام الفوري',
    activeSessions: 'الجلسات النشطة عبر الإنترنت',
    auditLogs: 'سجلات تدقيق أمن العمليات',
    sandboxAlert: 'تنبيه: يتم تقييد التنزيلات الديناميكية داخل إطار التطبيق بواسطة إعدادات المتصفح. إذا لم تنجح، يرجى فتح التطبيق في علامة تبويب جديدة.',
    themeSettings: 'مظهر واجهة المستخدم',
    lightMode: 'الوضع المضيء',
    darkMode: 'الوضع الداكن',
  }
};

interface LanguageContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: (key: keyof typeof translations['en']) => string;
  isRtl: boolean;
  theme: 'light' | 'dark';
  setTheme: (theme: 'light' | 'dark') => void;
  toggleTheme: () => void;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<Language>(() => {
    return (localStorage.getItem('wingi_language') as Language) || 'en';
  });

  const [theme, setThemeState] = useState<'light' | 'dark'>(() => {
    return (localStorage.getItem('wingi_theme') as 'light' | 'dark') || 'light';
  });

  const setLanguage = (lang: Language) => {
    setLanguageState(lang);
    localStorage.setItem('wingi_language', lang);
  };

  const setTheme = (t: 'light' | 'dark') => {
    setThemeState(t);
    localStorage.setItem('wingi_theme', t);
  };

  const toggleTheme = () => {
    const nextTheme = theme === 'light' ? 'dark' : 'light';
    setTheme(nextTheme);
  };

  const t = (key: keyof typeof translations['en']): string => {
    const currentTranslation = translations[language];
    return currentTranslation[key] || translations['en'][key] || String(key);
  };

  const isRtl = language === 'ar';

  useEffect(() => {
    // Dynamically apply text direction attributes to facilitate elegant RTL layout transitions
    document.documentElement.dir = isRtl ? 'rtl' : 'ltr';
    document.documentElement.lang = language;
  }, [language, isRtl]);

  useEffect(() => {
    // Dynamically apply theme class to body/html
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [theme]);

  return (
    <LanguageContext.Provider value={{ language, setLanguage, t, isRtl, theme, setTheme, toggleTheme }}>
      <div dir={isRtl ? 'rtl' : 'ltr'} className={`w-full h-full min-h-screen ${isRtl ? 'font-sans' : ''} ${theme === 'dark' ? 'dark bg-slate-950 text-white' : 'bg-white text-slate-800'}`}>
        {children}
      </div>
    </LanguageContext.Provider>
  );
};

export const useLanguage = () => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
};
