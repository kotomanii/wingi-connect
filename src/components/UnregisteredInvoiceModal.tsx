import React, { useState } from 'react';
import { 
  X, 
  Receipt, 
  Check, 
  DollarSign, 
  Calendar, 
  MapPin, 
  Phone, 
  User, 
  FileText, 
  ShieldCheck, 
  Sparkles, 
  Truck, 
  Printer,
  Hash,
  Info
} from 'lucide-react';
import { db, collection, addDoc } from '../firebase';
import { BillingRecord, BillingStatus } from '../types';
import { useLanguage } from '../utils/LanguageContext';
import { logInvoiceCreated, logInvoicePayment } from '../utils/invoiceHistoryLogger';
import SaveActionButton from './SaveActionButton';
import { showAppToast } from '../utils/appToast';

interface UnregisteredInvoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (newRecord: BillingRecord, printAsPaid?: boolean) => void;
}

const COMMON_SERVICES = [
  {
    nameEn: 'Grease Trap Cleaning & Waste Removal',
    nameAr: 'سحب وتفريغ ونظافة مصائد الدهون',
    defaultDescEn: 'Comprehensive on-demand suction, evacuation and high-pressure descaling of commercial grease trap with official municipal wastewater disposal.',
    defaultDescAr: 'عملية سحب وتفريغ ونظافة شاملة بمضخات الضغط العالي لمصيدة الدهون التجارية وترحيل المخلفات للمحطات المعتمدة.'
  },
  {
    nameEn: 'Emergency Grease Trap Suction',
    nameAr: 'سحب طارئ لمصيدة الدهون الفائضة',
    defaultDescEn: 'Emergency call-out response, immediate suction and blockage clearing to prevent grease backflow and health violations.',
    defaultDescAr: 'استجابة طارئة وفورية لسحب وتفريغ المصيدة الفائضة وفتح الانسدادات لمنع الارتداد والروائح ومخالفات البلدية.'
  },
  {
    nameEn: 'Drainage Line Jetting & Descaling',
    nameAr: 'تسليك ونفث خطوط وشبكات الصرف',
    defaultDescEn: 'Hydro-jetting and rotary clearing of internal and external kitchen drainage pipes and grease lines.',
    defaultDescAr: 'تسليك خطوط الصرف الداخلية والخارجية للمطبخ بنفث المياه عالي الضغط وإزالة التكلسات والشحوم المتراكمة.'
  },
  {
    nameEn: 'Odor Neutralization & Bio-Enzyme Treatment',
    nameAr: 'معالجة الروائح الكريهة وحقن الإنزيمات الحيوية',
    defaultDescEn: 'Deep odor treatment, sanitary disinfection and biological bacterial enzyme dosing for grease digestion.',
    defaultDescAr: 'تعقيم وتطهير شامل لمنطقة مصيدة الدهون ومعالجة الروائح المنبعثة وحقن البكتيريا الحيوية المحللة للشحوم.'
  },
  {
    nameEn: 'Grease Trap Cover & Strainer Basket Repair',
    nameAr: 'صيانة وتعديل أغطية وسلال المصائد',
    defaultDescEn: 'Repairing or fabricating airtight heavy-duty stainless steel cover and stainless mesh strainer basket.',
    defaultDescAr: 'تصنيع وصيانة وتركيب أغطية محكمة الإغلاق مانعة لتسرب الغازات وسلال تصفية من الستانلس ستيل المقاوم للصدأ.'
  }
];

export default function UnregisteredInvoiceModal({
  isOpen,
  onClose,
  onCreated
}: UnregisteredInvoiceModalProps) {
  const { language } = useLanguage();
  const isAr = language === 'ar';

  const todayStr = new Date().toISOString().split('T')[0];
  const currentMonthStr = new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  // Client Details Form State
  const [clientName, setClientName] = useState('');
  const [clientLocation, setClientLocation] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [clientTrn, setClientTrn] = useState('');

  // Service Details Form State
  const [serviceName, setServiceName] = useState(COMMON_SERVICES[0].nameEn);
  const [serviceDescription, setServiceDescription] = useState(COMMON_SERVICES[0].defaultDescEn);
  const [serviceDate, setServiceDate] = useState(todayStr);
  const [invoiceDate, setInvoiceDate] = useState(todayStr);
  const [dueDate, setDueDate] = useState(todayStr);
  const [billingPeriod, setBillingPeriod] = useState(currentMonthStr);

  // Financials & Tax Configuration
  const [price, setPrice] = useState<number | ''>('');
  const [isTaxIncluded, setIsTaxIncluded] = useState<boolean>(true); // true = 5% VAT included (show TRN); false = tax excluded (hide TRN)

  // Payment Status
  const [initialStatus, setInitialStatus] = useState<'unpaid' | 'paid'>('unpaid');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'card' | 'bank_transfer' | 'cheque'>('cash');
  const [collectorName, setCollectorName] = useState(() => localStorage.getItem('wingi_default_collector_name') || 'Cashier / Collector');
  const [notes, setNotes] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitMode, setSubmitMode] = useState<'paid' | 'standard' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  // Real-time Financial Calculations
  const numericPrice = typeof price === 'number' ? price : 0;
  
  // Tax Included calculation (Total = Price, Net = Price / 1.05, VAT = Price - Net)
  // Tax Excluded calculation (Total = Price, Net = Price, VAT = 0)
  const netAmount = isTaxIncluded && numericPrice > 0 
    ? Math.round((numericPrice / 1.05) * 100) / 100 
    : numericPrice;
  const vatAmount = isTaxIncluded && numericPrice > 0 
    ? Math.round((numericPrice - netAmount) * 100) / 100 
    : 0;
  const totalPayable = numericPrice;

  // Handle Preset Service Selection
  const handleSelectPresetService = (preset: typeof COMMON_SERVICES[0]) => {
    setServiceName(isAr ? preset.nameAr : preset.nameEn);
    setServiceDescription(isAr ? preset.defaultDescAr : preset.defaultDescEn);
  };

  const handleSubmit = async (printAsPaidImmediately: boolean = false) => {
    setErrorMsg(null);

    if (!clientName.trim()) {
      setErrorMsg(isAr ? 'يرجى إدخال اسم العميل أو المنشأة' : 'Please enter the client / establishment name.');
      return;
    }
    if (!clientLocation.trim()) {
      setErrorMsg(isAr ? 'يرجى إدخال موقع / عنوان العميل' : 'Please enter the client location / address.');
      return;
    }
    if (!serviceName.trim()) {
      setErrorMsg(isAr ? 'يرجى إدخال اسم أو نوع الخدمة' : 'Please enter the service name.');
      return;
    }
    if (!serviceDescription.trim()) {
      setErrorMsg(isAr ? 'يرجى إدخال تفاصيل ووصف الخدمة' : 'Please enter the service description.');
      return;
    }
    if (!price || numericPrice <= 0) {
      setErrorMsg(isAr ? 'يرجى إدخال سعر الخدمة بشكل صحيح' : 'Please enter a valid service price.');
      return;
    }

    setSubmitMode(printAsPaidImmediately ? 'paid' : 'standard');
    setIsSubmitting(true);
    try {
      const recordsCol = collection(db, 'billing_records');
      const shouldBePaid = printAsPaidImmediately || initialStatus === 'paid';
      const finalStatus: BillingStatus = shouldBePaid ? 'paid' : (dueDate < todayStr ? 'late' : 'unpaid');
      const nowIso = new Date().toISOString();

      // Generated identifier for ad-hoc client
      const adhocClientId = `adhoc_${Date.now()}`;

      const newRecordData: Omit<BillingRecord, 'id'> = {
        clientId: adhocClientId,
        clientName: clientName.trim(),
        isUnregisteredClient: true,
        clientLocation: clientLocation.trim(),
        clientPhone: clientPhone.trim() || undefined,
        clientTrn: clientTrn.trim() || undefined,
        
        serviceName: serviceName.trim(),
        serviceDescription: serviceDescription.trim(),
        serviceDate: serviceDate || todayStr,
        invoiceDate: invoiceDate || todayStr,
        
        amountDue: totalPayable,
        amountPaid: shouldBePaid ? totalPayable : 0,
        dueDate: dueDate || invoiceDate || todayStr,
        paidDate: shouldBePaid ? (invoiceDate || todayStr) : undefined,
        status: finalStatus,
        paymentType: 'postpaid',
        billingPeriod: billingPeriod.trim() || currentMonthStr,
        
        // Critical Tax & TRN Rule:
        // If price tax included: paysVat = true, showCompanyTrn = true
        // If price tax excluded: paysVat = false, showCompanyTrn = false (NEVER SHOW OUR TRN)
        isTaxIncluded: isTaxIncluded,
        paysVat: isTaxIncluded,
        showCompanyTrn: isTaxIncluded,
        unitPrice: netAmount,
        totalAmountExclVat: netAmount,
        vatAmount: vatAmount,
        
        // Field Collection Tracking
        collectionMethod: shouldBePaid ? paymentMethod : undefined,
        collectionSettledAt: shouldBePaid ? nowIso : undefined,
        dispatchedToCollector: shouldBePaid ? (collectorName.trim() || 'Treasury') : undefined,
        issuerSignerName: shouldBePaid ? (collectorName.trim() || 'Treasury Officer') : undefined,
        
        notes: `[Non-Registered / Ad-hoc Client Invoice]
Service: ${serviceName.trim()}
Location: ${clientLocation.trim()}
Service Date: ${serviceDate}
Tax Treatment: ${isTaxIncluded ? '5% VAT Included (TRN Visible)' : 'Tax Excluded (TRN Hidden)'}
Status: ${shouldBePaid ? `Settled on-site via ${paymentMethod}` : 'Ready for Field Collection'}${notes.trim() ? `\nRemarks: ${notes.trim()}` : ''}`,
        createdAt: nowIso,
        history: [{
          invoiceId: 'pending',
          invoiceRef: 'WNG-INV-PENDING',
          clientName: clientName.trim(),
          clientId: adhocClientId,
          isUnregisteredClient: true,
          action: 'created',
          actionTitle: 'Ad-hoc Invoice Generated',
          actionTitleAr: 'إنشاء فاتورة عميل غير مسجل (مباشرة)',
          details: `Generated new on-demand invoice. Service: ${serviceName.trim()} (${clientLocation.trim()}). Amount: AED ${totalPayable.toLocaleString()} (${isTaxIncluded ? '5% VAT Included' : 'Tax Excluded'}).`,
          detailsAr: `تم إنشاء فاتورة فورية للعميل (${clientName.trim()}). الخدمة: ${serviceName.trim()}. القيمة: ${totalPayable.toLocaleString()} درهم (${isTaxIncluded ? 'شاملة الضريبة' : 'غير خاضعة للضريبة'}).`,
          amountDue: totalPayable,
          amountPaid: shouldBePaid ? totalPayable : 0,
          paymentMethod: shouldBePaid ? paymentMethod : undefined,
          billingPeriod: billingPeriod.trim() || currentMonthStr,
          serviceName: serviceName.trim(),
          performedBy: collectorName.trim() || 'Accounting Officer',
          timestamp: nowIso
        }]
      };

      const docRef = await addDoc(recordsCol, newRecordData);
      const generatedRef = `WNG-INV-${docRef.id.substring(0, 8).toUpperCase()}`;
      const createdRecord: BillingRecord = {
        ...newRecordData,
        id: docRef.id,
        history: [{
          ...newRecordData.history![0],
          invoiceId: docRef.id,
          invoiceRef: generatedRef
        }]
      };

      // Persist to persistent global invoice_history collection
      await logInvoiceCreated(createdRecord, collectorName.trim() || 'Accounting Officer');

      if (shouldBePaid) {
        await logInvoicePayment(
          createdRecord, 
          totalPayable, 
          paymentMethod, 
          collectorName.trim() || 'Treasury / Cashier', 
          'Settled on the spot upon creation'
        );
      }

      showAppToast(
        isAr ? 'تم إصدار الفاتورة بنجاح' : 'Ad-hoc invoice issued successfully!',
        'success'
      );
      setIsSubmitting(false);
      await new Promise((r) => setTimeout(r, 700));
      setSubmitMode(null);
      onCreated(createdRecord, printAsPaidImmediately || shouldBePaid);
      onClose();
    } catch (err: any) {
      console.error('Error generating unregistered client invoice:', err);
      const errText = isAr ? 'فشل حفظ وتوليد الفاتورة في النظام' : 'Failed to generate invoice record in database.';
      setErrorMsg(errText);
      showAppToast(errText, 'error');
      setIsSubmitting(false);
      setSubmitMode(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-900/75 backdrop-blur-sm p-4 overflow-y-auto animate-fade-in no-print">
      <div className="bg-white rounded-3xl w-full max-w-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col my-auto max-h-[94vh]">
        {/* Modal Top Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-600/30 text-emerald-400 flex items-center justify-center border border-emerald-500/40">
              <Receipt className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-black uppercase tracking-wider text-white">
                  {isAr ? 'فاتورة عميل غير مسجل / جديد (بدون عقد)' : 'Invoice Generator (Unregistered / New Client)'}
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                  {isAr ? 'خدمة عند الطلب' : 'On-Demand SLA'}
                </span>
              </div>
              <p className="text-[10px] text-slate-400 font-medium">
                {isAr 
                  ? 'إنشاء وتفويض فاتورة رسمية شاملة كافة بيانات العميل والخدمة والضريبة وتصديرها للتحصيل الميداني والطباعة كـ مسددة' 
                  : 'Structure official billing for clients without contracts: client details, service info, tax options, collector export & paid voucher print.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer transition hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <div className="p-6 overflow-y-auto space-y-5 text-xs">
          {errorMsg && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-bold flex items-center gap-2 animate-fade-in">
              <span className="text-base">⚠️</span>
              <span>{errorMsg}</span>
            </div>
          )}

          {/* 1. Client Information Section */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3.5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div className="flex items-center gap-2">
                <User className="w-4 h-4 text-indigo-600" />
                <h4 className="text-[11px] font-black text-slate-900 uppercase tracking-wider">
                  {isAr ? '١. بيانات ومعلومات العميل' : '1. Client Profile Information'}
                </h4>
              </div>
              <span className="text-[9px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full border border-amber-200">
                {isAr ? 'عميل غير مسجل في السجل الدائم' : 'New Client (Not Registered)'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                  {isAr ? 'اسم العميل / المنشأة التجارية *' : 'Client / Commercial Name *'}
                </label>
                <div className="relative">
                  <User className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    placeholder={isAr ? 'مثال: مطعم الفنار للمأكولات البحرية' : 'e.g. Al Fanar Seafood Restaurant'}
                    className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl font-bold text-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                  {isAr ? 'موقع / عنوان العميل بالكامل *' : 'Client Location / Address *'}
                </label>
                <div className="relative">
                  <MapPin className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    value={clientLocation}
                    onChange={(e) => setClientLocation(e.target.value)}
                    placeholder={isAr ? 'مثال: العين، الصناعية - شارع ١٦، قرب بريد الإمارات' : 'e.g. Al Ain, Industrial Area - St 16, Near Emirates Post'}
                    className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl font-bold text-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                  {isAr ? 'رقم الهاتف / واتساب للتواصل والتحصيل' : 'Phone / WhatsApp Contact'}
                </label>
                <div className="relative">
                  <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="tel"
                    value={clientPhone}
                    onChange={(e) => setClientPhone(e.target.value)}
                    placeholder="e.g. +971 50 123 4567"
                    className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl font-mono text-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                  {isAr ? 'الرقم الضريبي للعميل (TRN) - إن وجد' : 'Client Tax Registration No. (TRN) - Optional'}
                </label>
                <div className="relative">
                  <Hash className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="text"
                    value={clientTrn}
                    onChange={(e) => setClientTrn(e.target.value)}
                    placeholder="e.g. 100483928100003"
                    className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl font-mono text-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* 2. Service Information Section */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3.5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-emerald-600" />
                <h4 className="text-[11px] font-black text-slate-900 uppercase tracking-wider">
                  {isAr ? '٢. تفاصيل ووصف الخدمة والتواريخ' : '2. Service Details & Dates'}
                </h4>
              </div>
              <span className="text-[9px] font-bold text-slate-500">
                {isAr ? 'حدد الخدمة أو اختر من النماذج الشائعة' : 'Select quick preset or enter custom'}
              </span>
            </div>

            {/* Quick Service Presets */}
            <div>
              <span className="block text-[9.5px] font-bold uppercase text-slate-500 mb-1.5">
                {isAr ? 'نماذج الخدمات الشائعة:' : 'Common Service Presets:'}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {COMMON_SERVICES.map((p, idx) => {
                  const isCurrent = serviceName === (isAr ? p.nameAr : p.nameEn);
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleSelectPresetService(p)}
                      className={`px-2.5 py-1 rounded-lg text-[9.5px] font-bold transition cursor-pointer border ${
                        isCurrent 
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs' 
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100 hover:border-slate-300'
                      }`}
                    >
                      {isAr ? p.nameAr : p.nameEn}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                  {isAr ? 'اسم / نوع الخدمة *' : 'Service Name *'}
                </label>
                <input
                  type="text"
                  value={serviceName}
                  onChange={(e) => setServiceName(e.target.value)}
                  placeholder={isAr ? 'مثال: سحب وتفريغ ونظافة مصائد الدهون' : 'e.g. Grease Trap Cleaning & Waste Removal'}
                  className="w-full px-3.5 py-2 bg-white border border-slate-200 rounded-xl font-bold text-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  required
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                  {isAr ? 'دورة / شهر الفاتورة *' : 'Billing Period / Month *'}
                </label>
                <input
                  type="text"
                  value={billingPeriod}
                  onChange={(e) => setBillingPeriod(e.target.value)}
                  placeholder="e.g. November 2026"
                  className="w-full px-3.5 py-2 bg-white border border-slate-200 rounded-xl font-bold text-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                {isAr ? 'تفاصيل ووصف الخدمة المنفذة *' : 'Service Information / Description *'}
              </label>
              <textarea
                value={serviceDescription}
                onChange={(e) => setServiceDescription(e.target.value)}
                placeholder={isAr ? 'اكتب تفاصيل الخدمة المنفذة، سعة المصيدة، المواد المستخدمة، والملاحظات التشغيلية...' : 'Describe service performed, trap capacity, materials used, municipal discharge remarks...'}
                className="w-full px-3.5 py-2 bg-white border border-slate-200 rounded-xl font-medium text-slate-800 text-xs h-20 resize-none focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                required
              />
            </div>

            {/* Date Fields: Date of Invoice, Date of Service, Due Date */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                  {isAr ? 'تاريخ الفاتورة (Invoice Date) *' : 'Date of Invoice *'}
                </label>
                <div className="relative">
                  <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="date"
                    value={invoiceDate}
                    onChange={(e) => setInvoiceDate(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl font-mono font-bold text-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                  {isAr ? 'تاريخ تنفيذ الخدمة (Service Date) *' : 'Date of Service *'}
                </label>
                <div className="relative">
                  <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="date"
                    value={serviceDate}
                    onChange={(e) => setServiceDate(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl font-mono font-bold text-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                  {isAr ? 'تاريخ استحقاق السداد (Due Date) *' : 'Payment Due Date *'}
                </label>
                <div className="relative">
                  <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl font-mono font-bold text-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                    required
                  />
                </div>
              </div>
            </div>
          </div>

          {/* 3. Financials & Tax Treatment (Tax Included vs Excluded) */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div className="flex items-center gap-2">
                <DollarSign className="w-4 h-4 text-emerald-600" />
                <h4 className="text-[11px] font-black text-slate-900 uppercase tracking-wider">
                  {isAr ? '٣. السعر وتحديد وضع الضريبة ورقم الـ TRN' : '3. Price & Tax Configuration (TRN Visibility)'}
                </h4>
              </div>
              <span className="text-[9px] font-bold text-slate-500 font-mono">
                UAE FTA VAT Standards
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                  {isAr ? 'سعر الخدمة (درهم إماراتي) *' : 'Service Price (AED) *'}
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 font-bold text-slate-400 font-mono text-xs">AED</span>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    value={price}
                    onChange={(e) => setPrice(e.target.value === '' ? '' : parseFloat(e.target.value))}
                    placeholder="e.g. 1500"
                    className="w-full pl-12 pr-3 py-2.5 bg-white border border-slate-200 rounded-xl font-mono font-black text-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                    required
                  />
                </div>
              </div>

              {/* Tax Included vs Excluded Selector */}
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                  {isAr ? 'هل السعر شامل الضريبة أم بدون ضريبة؟ *' : 'Is Price Tax Included or Excluded? *'}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setIsTaxIncluded(true)}
                    className={`p-2.5 rounded-xl border text-left transition cursor-pointer flex flex-col justify-between ${
                      isTaxIncluded
                        ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs ring-2 ring-emerald-300'
                        : 'bg-white border-slate-200 text-slate-700 hover:border-emerald-300 hover:bg-emerald-50/20'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-black text-xs">
                        {isAr ? 'شامل الضريبة (5%)' : 'Tax Included'}
                      </span>
                      {isTaxIncluded && <Check className="w-3.5 h-3.5 text-white" />}
                    </div>
                    <span className={`text-[9px] mt-1 ${isTaxIncluded ? 'text-emerald-100' : 'text-slate-400'}`}>
                      {isAr ? 'يتم إظهار رقم TRN وينجي' : 'Shows company TRN'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsTaxIncluded(false)}
                    className={`p-2.5 rounded-xl border text-left transition cursor-pointer flex flex-col justify-between ${
                      !isTaxIncluded
                        ? 'bg-slate-900 border-slate-900 text-white shadow-xs ring-2 ring-slate-400'
                        : 'bg-white border-slate-200 text-slate-700 hover:border-slate-400 hover:bg-slate-100/50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-black text-xs">
                        {isAr ? 'بدون ضريبة' : 'Tax Excluded'}
                      </span>
                      {!isTaxIncluded && <Check className="w-3.5 h-3.5 text-white" />}
                    </div>
                    <span className={`text-[9px] mt-1 ${!isTaxIncluded ? 'text-slate-300' : 'text-slate-400'}`}>
                      {isAr ? 'يتم إخفاء رقم TRN بالكامل' : 'Company TRN is hidden'}
                    </span>
                  </button>
                </div>
              </div>
            </div>

            {/* Tax Rule Notification Banner */}
            <div className={`p-3 rounded-xl border flex items-start gap-2.5 text-xs ${
              isTaxIncluded 
                ? 'bg-emerald-50/80 border-emerald-200 text-emerald-900' 
                : 'bg-amber-50/80 border-amber-200 text-amber-900'
            }`}>
              <Info className="w-4 h-4 mt-0.5 shrink-0" />
              <div className="text-[11px] leading-relaxed">
                {isTaxIncluded ? (
                  <>
                    <strong className="block font-black text-emerald-950">
                      {isAr ? '✓ السعر شامل ضريبة القيمة المضافة 5% (سيتم إظهار الرقم الضريبي TRN):' : '✓ 5% UAE VAT Included (Company TRN will be displayed):'}
                    </strong>
                    <span>
                      {isAr 
                        ? 'سيتم احتساب وتوزيع قيمة الضريبة 5% تلقائياً، وإظهار الرقم الضريبي لشركة وينجي (100483928100003) على الفاتورة المطبوعة.' 
                        : 'System calculates the 5% VAT portion and displays Wingi FTA TRN (100483928100003) on the official invoice & receipt.'}
                    </span>
                  </>
                ) : (
                  <>
                    <strong className="block font-black text-amber-950">
                      {isAr ? '🔒 السعر غير خاضع للضريبة (سيتم إخفاء الرقم الضريبي TRN لشركتنا بالكامل):' : '🔒 Tax Excluded / Exempt (Our company TRN will be completely hidden):'}
                    </strong>
                    <span>
                      {isAr 
                        ? 'التزاماً بطلبكم: الفاتورة ستكون تجارية بدون ضريبة، ولن يظهر الرقم الضريبي (TRN) لشركة وينجي في أي مكان على الفاتورة المطبوعة أو المصدرة.' 
                        : 'Strict compliance: As requested, our company TRN number will NOT be shown on this invoice or exported vouchers.'}
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Financial Breakdown Summary Cards */}
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="bg-white p-2.5 rounded-xl border border-slate-200 shadow-2xs">
                <span className="block text-[8.5px] font-bold text-slate-400 uppercase">
                  {isAr ? 'المبلغ الصافي (قبل الضريبة)' : 'Net Amount (Excl. VAT)'}
                </span>
                <span className="text-xs sm:text-sm font-black font-mono text-slate-800">
                  {netAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
                </span>
              </div>

              <div className="bg-white p-2.5 rounded-xl border border-slate-200 shadow-2xs">
                <span className="block text-[8.5px] font-bold text-indigo-600 uppercase">
                  {isTaxIncluded ? (isAr ? 'ضريبة القيمة المضافة (5%)' : '5% VAT Portion') : (isAr ? 'الضريبة (غير خاضع)' : 'VAT (Exempt / 0%)')}
                </span>
                <span className="text-xs sm:text-sm font-black font-mono text-indigo-700">
                  {isTaxIncluded ? `+ ${vatAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED` : '0.00 AED'}
                </span>
              </div>

              <div className="bg-emerald-50 p-2.5 rounded-xl border border-emerald-200 shadow-2xs">
                <span className="block text-[8.5px] font-black text-emerald-800 uppercase">
                  {isAr ? 'المبلغ الإجمالي المستحق' : 'Total Gross Payable'}
                </span>
                <span className="text-xs sm:text-sm font-black font-mono text-emerald-700">
                  {totalPayable.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
                </span>
              </div>
            </div>
          </div>

          {/* 4. Collection Mode & Payment Status */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3.5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <div className="flex items-center gap-2">
                <Truck className="w-4 h-4 text-indigo-600" />
                <h4 className="text-[11px] font-black text-slate-900 uppercase tracking-wider">
                  {isAr ? '٤. وضع الفاتورة وخيارات التحصيل والطباعة' : '4. Status & Collection Handover Mode'}
                </h4>
              </div>
              <span className="text-[9px] font-bold text-slate-500">
                {isAr ? 'تصدير للتحصيل أو طباعة كـ مسددة فوراً' : 'Export for collection or print as paid'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setInitialStatus('unpaid')}
                className={`p-3 rounded-xl border text-left transition cursor-pointer flex flex-col justify-between ${
                  initialStatus === 'unpaid'
                    ? 'bg-indigo-600 border-indigo-600 text-white shadow-xs ring-2 ring-indigo-300'
                    : 'bg-white border-slate-200 text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/20'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Truck className="w-4 h-4" />
                    <span className="font-black text-xs">
                      {isAr ? 'غير مدفوعة (جاهزة للتحصيل الميداني)' : 'Unpaid (For Field Collection)'}
                    </span>
                  </div>
                  {initialStatus === 'unpaid' && <Check className="w-3.5 h-3.5 text-white" />}
                </div>
                <span className={`text-[9px] mt-1.5 ${initialStatus === 'unpaid' ? 'text-indigo-100' : 'text-slate-400'}`}>
                  {isAr ? 'تظهر في سجل الفواتير ويمكن إحالتها وتصديرها للمناديب فورا' : 'Appears in outstanding ledger & can be dispatched to collectors'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setInitialStatus('paid')}
                className={`p-3 rounded-xl border text-left transition cursor-pointer flex flex-col justify-between ${
                  initialStatus === 'paid'
                    ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs ring-2 ring-emerald-300'
                    : 'bg-white border-slate-200 text-slate-700 hover:border-emerald-300 hover:bg-emerald-50/20'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Check className="w-4 h-4" />
                    <span className="font-black text-xs">
                      {isAr ? 'مسددة فوراً (إيصال سداد معتمد)' : 'Paid on the Spot (Paid Receipt)'}
                    </span>
                  </div>
                  {initialStatus === 'paid' && <Check className="w-3.5 h-3.5 text-white" />}
                </div>
                <span className={`text-[9px] mt-1.5 ${initialStatus === 'paid' ? 'text-emerald-100' : 'text-slate-400'}`}>
                  {isAr ? 'تسجل كمدفوعة وتطبع بختم وإشعار السداد الكامل المعتمد' : 'Marked as settled with official PAID stamp voucher for client'}
                </span>
              </button>
            </div>

            {/* If paid status is chosen, show payment method & cashier input */}
            {initialStatus === 'paid' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 animate-scale-in">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    {isAr ? 'طريقة السداد المستلمة' : 'Payment Method Received'}
                  </label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as any)}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                  >
                    <option value="cash">{isAr ? 'نقداً (Cash)' : 'Cash'}</option>
                    <option value="card">{isAr ? 'بطاقة مصرفية / جهاز دفع (Card)' : 'Credit / Debit Card'}</option>
                    <option value="bank_transfer">{isAr ? 'تحويل بنكي مباشر (Bank Transfer)' : 'Bank Transfer'}</option>
                    <option value="cheque">{isAr ? 'شيك مصرفي (Cheque)' : 'Cheque'}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    {isAr ? 'المستلم المفوض / المحصل' : 'Authorized Receiver / Cashier'}
                  </label>
                  <input
                    type="text"
                    value={collectorName}
                    onChange={(e) => setCollectorName(e.target.value)}
                    placeholder="e.g. Captain Tariq / Treasury"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                {isAr ? 'ملاحظات إضافية على الفاتورة (اختياري)' : 'Additional Notes / Remarks (Optional)'}
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={isAr ? 'مثال: تم إنجاز الخدمة في الموقع بوجود المشرف المالي' : 'e.g. Service verified on site with store supervisor'}
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-300"
              />
            </div>
          </div>
        </div>

        {/* Modal Bottom Action Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 transition cursor-pointer"
          >
            {isAr ? 'إلغاء' : 'Cancel'}
          </button>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Direct button: Create & Print as Paid */}
            <SaveActionButton
              type="button"
              isLoading={isSubmitting && submitMode === 'paid'}
              disabled={isSubmitting && submitMode !== 'paid'}
              isAr={isAr}
              savingText={isAr ? 'جاري الإصدار...' : 'Issuing...'}
              savedText={isAr ? 'تم الإصدار' : 'Issued'}
              onClick={() => handleSubmit(true)}
              className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer shadow-sm flex items-center gap-1.5 active:scale-95"
              title={isAr ? 'توليد الفاتورة وفتحها مباشرة كـ مسددة بالكامل مع ختم السداد المعتمد' : 'Create and immediately open with certified PAID stamp voucher'}
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{isAr ? 'إنشاء وطباعة كـ مسددة ✓' : 'Create & Print as Paid ✓'}</span>
            </SaveActionButton>

            {/* Standard button: Create / Issue Invoice */}
            <SaveActionButton
              type="button"
              isLoading={isSubmitting && submitMode !== 'paid'}
              disabled={isSubmitting && submitMode === 'paid'}
              isAr={isAr}
              savingText={isAr ? 'جاري الإصدار...' : 'Issuing...'}
              savedText={isAr ? 'تم الإصدار' : 'Issued'}
              onClick={() => handleSubmit(false)}
              className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer shadow-md flex items-center gap-1.5 active:scale-95"
            >
              <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
              <span>
                {initialStatus === 'paid'
                  ? (isAr ? 'إصدار الفاتورة المسددة' : 'Issue Paid Invoice')
                  : (isAr ? 'إصدار الفاتورة (للتحصيل)' : 'Issue for Collection')}
              </span>
            </SaveActionButton>
          </div>
        </div>
      </div>
    </div>
  );
}
