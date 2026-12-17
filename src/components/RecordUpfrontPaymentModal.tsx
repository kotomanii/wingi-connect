import React, { useState, useEffect } from 'react';
import { 
  CreditCard, 
  Calendar, 
  DollarSign, 
  CheckCircle2, 
  X, 
  ShieldCheck, 
  AlertCircle, 
  Building2, 
  Calculator, 
  Layers,
  ArrowRight
} from 'lucide-react';
import { db, doc, updateDoc, addDoc, collection } from '../firebase';
import { Client, UserProfile } from '../types';
import { useLanguage } from '../utils/LanguageContext';
import { calculateUpfrontPaidThroughDate } from '../utils/paymentScheduleUtils';
import { showAppToast } from '../utils/appToast';
import SaveActionButton from './SaveActionButton';

interface RecordUpfrontPaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  clients: Client[];
  initialClient?: Client | null;
  currentUser?: UserProfile;
  onSuccess?: () => void;
}

export default function RecordUpfrontPaymentModal({
  isOpen,
  onClose,
  clients,
  initialClient,
  currentUser = { 
    id: 'admin', 
    name: 'Accounting Admin', 
    role: 'accountant',
    email: 'accountant@wingi.ae',
    avatarColor: 'bg-indigo-600'
  },
  onSuccess
}: RecordUpfrontPaymentModalProps) {
  const { language, isRtl } = useLanguage();
  const isAr = language === 'ar';

  const [selectedClientId, setSelectedClientId] = useState<string>('');
  const [paymentDate, setPaymentDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [amount, setAmount] = useState<number>(3000);
  const [coveredMonths, setCoveredMonths] = useState<number>(3);
  const [paymentMethod, setPaymentMethod] = useState<'bank_transfer' | 'cheque' | 'cash' | 'card'>('bank_transfer');
  const [reference, setReference] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (initialClient) {
      setSelectedClientId(initialClient.id || '');
      const monthlyRate = (initialClient.pricePerClean || 0) * (parseInt(String(initialClient.frequency || '1'), 10) || 1);
      const defaultMonths = initialClient.lastPaymentCoveredMonths || 3;
      setCoveredMonths(defaultMonths);
      setAmount(initialClient.lastPaymentAmount || (monthlyRate * defaultMonths) || 3000);
      if (initialClient.lastPaymentDate) {
        setPaymentDate(initialClient.lastPaymentDate);
      }
      if (initialClient.lastPaymentReference) {
        setReference(initialClient.lastPaymentReference);
      }
    } else if (clients.length > 0 && !selectedClientId) {
      setSelectedClientId(clients[0].id || '');
    }
  }, [initialClient, clients]);

  if (!isOpen) return null;

  const currentClient = clients.find(c => c.id === selectedClientId) || initialClient;

  // Auto-calculated fields
  const calculatedPaidThrough = calculateUpfrontPaidThroughDate(paymentDate, coveredMonths);
  const monthlyShare = coveredMonths > 0 ? Math.round(amount / coveredMonths) : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentClient || !currentClient.id) return;
    if (amount <= 0 || coveredMonths <= 0) return;

    setIsSubmitting(true);
    try {
      // 1. Update Client document with Upfront Multi-Month Record
      const clientRef = doc(db, 'clients', currentClient.id);
      await updateDoc(clientRef, {
        lastPaymentDate: paymentDate,
        lastPaymentAmount: Number(amount),
        lastPaymentCoveredMonths: Number(coveredMonths),
        paidThroughDate: calculatedPaidThrough,
        lastPaymentMethod: paymentMethod,
        lastPaymentReference: reference.trim(),
        isPrepaidUpfront: true,
        paymentTiming: 'prepaid', // Ensures client is explicitly configured as prepaid
        paymentType: 'prepaid',
      });

      // 2. Add ONE consolidated invoice in billing_records reflecting the advance lump sum payment
      try {
        await addDoc(collection(db, 'billing_records'), {
          clientId: currentClient.id,
          clientName: currentClient.name,
          amountDue: Number(amount),
          amountPaid: Number(amount),
          dueDate: paymentDate,
          paidDate: paymentDate,
          status: 'paid',
          paymentType: 'prepaid',
          coveredMonths: Number(coveredMonths),
          paidThroughDate: calculatedPaidThrough,
          billingPeriod: `Advance ${coveredMonths} Months (${paymentDate} to ${calculatedPaidThrough})`,
          notes: `Consolidated Advance Invoice for ${coveredMonths} months. Monthly invoices for this covered period are skipped automatically. Ref: ${reference || 'N/A'}. ${notes}`,
          createdAt: new Date().toISOString(),
          isArchived: false,
        });
      } catch (billingErr) {
        console.warn('Optional billing record write warning:', billingErr);
      }

      showAppToast(
        isAr ? 'تم تسجيل الدفعة المقدّمة بنجاح!' : 'Upfront payment recorded successfully!',
        'success'
      );
      setIsSubmitting(false);
      await new Promise((r) => setTimeout(r, 700));
      if (onSuccess) onSuccess();
      onClose();
    } catch (err) {
      console.error('Failed to save upfront payment:', err);
      showAppToast(isAr ? 'حدث خطأ أثناء تسجيل الدفعة المقدمة' : 'Error saving upfront payment.', 'error');
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-xl overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-6 py-5 bg-gradient-to-r from-emerald-600 to-teal-600 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-white/20 backdrop-blur-md">
              <ShieldCheck className="w-6 h-6 text-white" />
            </div>
            <div>
              <h3 className="text-base font-black tracking-tight">
                {isAr ? 'تسجيل دفعة مقدماً لعدة أشهر' : 'Record Upfront / Multi-Month Payment'}
              </h3>
              <p className="text-xs text-emerald-100 font-medium">
                {isAr ? 'إعفاء العميل من الفواتير الشهرية وتوزيع الإيراد شهرياً' : 'Exempt client from bills during period & recognize monthly MRR'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {/* Client Selector */}
          <div className="space-y-1.5">
            <label className="block text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
              {isAr ? 'اختر العميل *' : 'Select Client *'}
            </label>
            <select
              value={selectedClientId}
              onChange={(e) => setSelectedClientId(e.target.value)}
              required
              disabled={!!initialClient}
              className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
            >
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.clientUniqueCode || c.id} — {c.name} {c.nameAr ? `(${c.nameAr})` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Amount & Covered Months Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Total Amount Paid */}
            <div className="space-y-1.5">
              <label className="block text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                {isAr ? 'إجمالي المبلغ المسدد (د.إ) *' : 'Total Amount Paid (AED) *'}
              </label>
              <div className="relative">
                <DollarSign className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={amount}
                  onChange={(e) => setAmount(Number(e.target.value))}
                  required
                  className="w-full pl-9 pr-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold font-mono text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
                />
              </div>
            </div>

            {/* Covered Months */}
            <div className="space-y-1.5">
              <label className="block text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                {isAr ? 'عدد الأشهر المدفوعة مقدماً *' : 'Months Paid Upfront *'}
              </label>
              <div className="grid grid-cols-4 gap-1.5">
                {[2, 3, 6, 12].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setCoveredMonths(m)}
                    className={`py-2 text-xs font-mono font-black rounded-xl border transition cursor-pointer ${
                      coveredMonths === m
                        ? 'bg-emerald-600 text-white border-emerald-700 shadow-sm'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {m} {isAr ? 'أشهر' : 'mo'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Payment Date & Method */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                {isAr ? 'تاريخ السداد *' : 'Payment Date *'}
              </label>
              <input
                type="date"
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                required
                className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold font-mono text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
                {isAr ? 'طريقة الدفع' : 'Payment Method'}
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as any)}
                className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
              >
                <option value="bank_transfer">{isAr ? 'تحويل بنكي (Bank Transfer)' : 'Bank Transfer'}</option>
                <option value="cheque">{isAr ? 'شيك مؤجل / مصدق (Cheque)' : 'Cheque'}</option>
                <option value="cash">{isAr ? 'نقداً (Cash)' : 'Cash'}</option>
                <option value="card">{isAr ? 'بطاقة ائتمان (Card)' : 'Card'}</option>
              </select>
            </div>
          </div>

          {/* Reference / Cheque No */}
          <div className="space-y-1.5">
            <label className="block text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
              {isAr ? 'رقم الشيك أو المرجع البنكي' : 'Cheque No. or Bank Reference'}
            </label>
            <input
              type="text"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder={isAr ? 'مثال: CHQ-99201 أو Ref-8849102' : 'e.g. CHQ-99201 or Ref-8849102'}
              className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold text-slate-900 dark:text-white focus:ring-2 focus:ring-emerald-500 focus:outline-hidden"
            />
          </div>

          {/* Automatic Calculation & Exemption Summary Box */}
          <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 space-y-3">
            <div className="flex items-center gap-2">
              <Calculator className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <h5 className="text-xs font-black uppercase tracking-wider text-emerald-900 dark:text-emerald-200">
                {isAr ? 'حسابات الإيراد وفترة الإعفاء من الفواتير' : 'Revenue Recognition & Billing Exemption'}
              </h5>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/80">
                <span className="text-[10px] text-slate-400 font-bold block uppercase">
                  {isAr ? 'الإيراد الشهري المحسوب' : 'Calculated Monthly MRR'}
                </span>
                <span className="text-base font-black font-mono text-emerald-600 dark:text-emerald-400">
                  {monthlyShare.toLocaleString()} AED/mo
                </span>
              </div>

              <div className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/80">
                <span className="text-[10px] text-slate-400 font-bold block uppercase">
                  {isAr ? 'معفى من الفواتير حتى' : 'Exempt from Bills Until'}
                </span>
                <span className="text-base font-black font-mono text-slate-900 dark:text-white">
                  {calculatedPaidThrough || '—'}
                </span>
              </div>
            </div>

            <p className="text-[11px] text-emerald-800 dark:text-emerald-300 font-medium">
              {isAr 
                ? `✓ سيتم استبعاد العميل تلقائياً من قوائم استحقاق الفواتير حتى تاريخ ${calculatedPaidThrough}، مع احتساب ${monthlyShare} د.إ شهرياً في تقارير الإيرادات.`
                : `✓ The client will be automatically excluded from monthly billing records until ${calculatedPaidThrough}, and ${monthlyShare} AED/mo will be recognized in monthly revenue calculations.`}
            </p>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold hover:bg-slate-200 transition cursor-pointer"
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <SaveActionButton
              type="submit"
              isLoading={isSubmitting}
              isAr={isAr}
              savingText={isAr ? 'جاري الحفظ...' : 'Saving...'}
              savedText={isAr ? 'تم الحفظ' : 'Payment Saved'}
              className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black transition shadow-lg shadow-emerald-600/30 cursor-pointer flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{isAr ? 'حفظ الدفعة المقدّمة' : 'Save Upfront Payment'}</span>
            </SaveActionButton>
          </div>
        </form>
      </div>
    </div>
  );
}
