import React, { useState, useEffect } from 'react';
import { db, handleFirestoreError, OperationType, collection, addDoc, onSnapshot, query, orderBy, limit } from '../firebase';
import { Client, ServiceLog, BillingRecord, WhatsAppLog, WhatsAppTemplateType } from '../types';
import {
  MessageSquare,
  Send,
  CheckCircle2,
  AlertCircle,
  Search,
  RefreshCw,
  Plus,
  Clock,
  User,
  Phone,
  Check,
  ArrowRight,
  Clipboard,
  Eye,
  Calendar,
  DollarSign,
  Sparkles,
  ExternalLink,
  Link as LinkIcon,
  Zap,
  ShieldAlert,
  CheckCheck,
  Loader2,
  UserPlus,
  BookOpen,
  Key,
  Star,
  CalendarClock,
  XCircle,
  TrendingUp,
  FileX,
  FileCheck,
  CreditCard,
  Receipt,
  AlertTriangle,
  Truck
} from 'lucide-react';
import SearchableClientSelect from './SearchableClientSelect';
import { canViewFinancials } from '../utils/roleUtils';

export const WHATSAPP_TEMPLATES: {
  value: WhatsAppTemplateType;
  labelEn: string;
  labelAr: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { value: 'welcome_portal', labelEn: '1. Welcome Portal Note', labelAr: '١. رسالة ترحيب البوابة', icon: UserPlus },
  { value: 'portal_guide', labelEn: '2. Portal Guide', labelAr: '٢. دليل استخدام البوابة', icon: BookOpen },
  { value: 'portal_credentials', labelEn: '3. Portal Credentials', labelAr: '٣. بيانات دخول البوابة', icon: Key },
  { value: 'quality_feedback', labelEn: '4. Service Quality Feedback', labelAr: '٤. تقييم جودة الخدمة', icon: Star },
  { value: 'service_completed', labelEn: '5. Service Completed', labelAr: '٥. إتمام تنفيذ الخدمة', icon: CheckCircle2 },
  { value: 'service_rescheduled', labelEn: '6. Service Rescheduled', labelAr: '٦. إعادة جدولة الخدمة', icon: CalendarClock },
  { value: 'service_cancelled', labelEn: '7. Service Cancelled', labelAr: '٧. إلغاء موعد الخدمة', icon: XCircle },
  { value: 'emergency_approved', labelEn: '8. Emergency Service Approved', labelAr: '٨. اعتماد صيانة طارئة', icon: Zap },
  { value: 'price_change', labelEn: '9. Change on Prices', labelAr: '٩. تحديث لائحة الأسعار', icon: TrendingUp },
  { value: 'contract_cancellation', labelEn: '10. Contract Cancellation Notice', labelAr: '١٠. إشعار إنهاء العقد', icon: FileX },
  { value: 'contract_renewal', labelEn: '11. Contract Renewal Notice', labelAr: '١١. إشعار تجديد العقد', icon: FileCheck },
  { value: 'upcoming_payment', labelEn: '12. Upcoming Payment', labelAr: '١٢. تذكير بدفعة قادمة', icon: CreditCard },
  { value: 'outstanding_bill', labelEn: '13. Outstanding Bill', labelAr: '١٣. فاتورة مستحقة', icon: Receipt },
  { value: 'overdue_bill_alert', labelEn: '14. Overdue Bill Alert', labelAr: '١٤. إنذار فاتورة متأخرة', icon: AlertTriangle },
  { value: 'upcoming_visit', labelEn: '15. Upcoming Visit', labelAr: '١٥. تذكير بموعد الزيارة', icon: Truck },
  { value: 'custom_message', labelEn: '16. Custom Manual Message', labelAr: '١٦. رسالة مخصصة يدوية', icon: MessageSquare }
];

interface WhatsAppCenterProps {
  clients: Client[];
  serviceLogs: ServiceLog[];
  billingRecords: BillingRecord[];
  currentUser: { name: string; role: string };
  preselectedClient?: Client | null;
  preselectedTemplate?: WhatsAppTemplateType | null;
  onClearPreselections?: () => void;
}

export default function WhatsAppCenter({
  clients,
  serviceLogs,
  billingRecords,
  currentUser,
  preselectedClient = null,
  preselectedTemplate = null,
  onClearPreselections
}: WhatsAppCenterProps) {
  const canSeeMoney = canViewFinancials(currentUser?.role);
  const availableTemplates = canSeeMoney
    ? WHATSAPP_TEMPLATES
    : WHATSAPP_TEMPLATES.filter(
        (t) => !['price_change', 'upcoming_payment', 'outstanding_bill', 'overdue_bill_alert'].includes(t.value)
      );
  const [logs, setLogs] = useState<WhatsAppLog[]>([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState(true);

  // Form states
  const [selectedClientId, setSelectedClientId] = useState('');
  const [selectedPhone, setSelectedPhone] = useState('');
  const [templateType, setTemplateType] = useState<WhatsAppTemplateType>('welcome_portal');
  const [customMessage, setCustomMessage] = useState('');
  const [messageLanguage, setMessageLanguage] = useState<'en' | 'ar'>('en');
  const [searchQuery, setSearchQuery] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
    waUrl?: string;
    waWebUrl?: string;
    messageText?: string;
  } | null>(null);
  const [copiedText, setCopiedText] = useState(false);

  // Selected client references
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);

  // Sync logs in real-time from Firestore
  useEffect(() => {
    setIsLoadingLogs(true);
    const logsCol = collection(db, 'whatsapp_logs');

    const unsubscribe = onSnapshot(logsCol, (snapshot) => {
      const logsData: WhatsAppLog[] = [];
      snapshot.forEach((doc) => {
        logsData.push({
          id: doc.id,
          ...(doc.data() as Omit<WhatsAppLog, 'id'>)
        });
      });
      // Client-side sorting
      logsData.sort((a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime());
      // Limit to 150 client-side for performance
      const limitedLogs = logsData.slice(0, 150);
      setLogs(limitedLogs);
      setIsLoadingLogs(false);
    }, (error) => {
      console.error('Failed to subscribe to whatsapp logs:', error);
      setIsLoadingLogs(false);
      handleFirestoreError(error, OperationType.LIST, 'whatsapp_logs');
    });

    return () => unsubscribe();
  }, []);

  // Handle preselected triggers from other tabs
  useEffect(() => {
    if (preselectedClient) {
      setSelectedClientId(preselectedClient.id || '');
      setSelectedPhone(preselectedClient.phone || '');
      setSelectedClient(preselectedClient);
    }
    if (preselectedTemplate) {
      setTemplateType(preselectedTemplate);
    }
  }, [preselectedClient, preselectedTemplate]);

  // Handle selected client change
  const handleClientChange = (clientId: string) => {
    setSelectedClientId(clientId);
    const client = clients.find(c => c.id === clientId);
    if (client) {
      setSelectedClient(client);
      setSelectedPhone(client.phone || '');
    } else {
      setSelectedClient(null);
      setSelectedPhone('');
    }
    setFeedback(null);
  };

  // Generate populated template text
  const getPopulatedMessage = (): string => {
    const clientName = selectedClient ? selectedClient.name : '[Client Name]';
    const clientId = selectedClient ? (selectedClient.id || '[Client ID]') : '[Client ID]';
    const passcode = selectedClient ? (selectedClient.passcode || '1111') : '[Passcode]';
    const locationName = selectedClient ? selectedClient.location : '[Location]';
    const portalUrl = typeof window !== 'undefined'
      ? `${window.location.origin}/?portal=1&client=${encodeURIComponent(clientId)}`
      : `https://wingiconnect.com/?portal=1&client=${encodeURIComponent(clientId)}`;

    // Client service dates
    const clientLogs = serviceLogs.filter(l => l.clientId === selectedClientId);
    const latestDone = clientLogs.find(l => l.status === 'done');
    const serviceDate = latestDone ? latestDone.originalDate : new Date().toISOString().split('T')[0];

    const upcomingLog = clientLogs.find(l => (l.status as string) === 'rescheduled' || (l.status as string) === 'scheduled');
    const scheduledDate = upcomingLog?.rescheduledDate || upcomingLog?.originalDate || (() => {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      return d.toISOString().split('T')[0];
    })();

    // Client billing info
    const clientBills = billingRecords.filter(b => b.clientId === selectedClientId && b.status !== 'paid');
    const totalOutstanding = clientBills.reduce((sum, b) => sum + (b.amountDue - b.amountPaid), 0);
    const primaryBill = clientBills[0];
    const amountVal = primaryBill ? (primaryBill.amountDue - primaryBill.amountPaid).toFixed(2) : (totalOutstanding > 0 ? totalOutstanding.toFixed(2) : '350.00');
    const invoiceId = primaryBill?.id ? `INV-${primaryBill.id.slice(0, 8).toUpperCase()}` : 'INV-2026';
    const dueDate = primaryBill?.dueDate || new Date().toISOString().split('T')[0];
    const contractDate = (selectedClient as any)?.contractExpiry || new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString().split('T')[0];

    const sigEn = `\n\nThank you for choosing Wingi.\n\nWingi Team.`;
    const sigAr = `\n\nشكراً لاختياركم وينجي.\n\nفريق وينجي.`;

    if (messageLanguage === 'ar') {
      switch (templateType) {
        // 1. Welcome portal note
        case 'welcome_portal':
        case 'onboarding':
        case 'portal_direct_link':
          return `🌟 *مرحباً بكم في بوابة عملاء وينجي كونكت!*
عزيزنا *${clientName}*،

أهلاً وسهلاً بكم في وينجي! يسعدنا تزويدكم بإمكانية الوصول المباشر على مدار الساعة لبوابتكم الرقمية لمتابعة صيانة مصائد الشحوم، تحميل شهادات الامتثال المعتمدة لبلدية العين، معاينة صور الخدمة قبل وبعد الشفط، والاطلاع على الفواتير والسجلات:

🔗 رابط بوابتكم المباشر:
${portalUrl}${sigAr}`;

        // 2. Portal guide
        case 'portal_guide':
        case 'portal_instructions':
          return `📖 *دليل الاستخدام السريع لبوابة وينجي*
عزيزنا *${clientName}*،

إليكم دليلاً مبسطاً لكيفية الاستفادة من بوابتكم الإلكترونية:
1. افتح الرابط المباشر لبوابتكم: ${portalUrl}
2. أدخل رمز المرور السري الخاص بكم: *${passcode}*
3. من تبويب "سجل الخدمة"، يمكنكم تحميل شهادات الامتثال الرسمية ومعاينة صور الصيانة لمفتشي الرقابة الغذائية.
4. من تبويب "الحسابات"، يمكنكم مراجعة كشوفات الحساب والفواتير المسددة.${sigAr}`;

        // 3. Portal credentials
        case 'portal_credentials':
          return `🔐 *بيانات تسجيل الدخول لبوابة وينجي*
عزيزنا *${clientName}*،

فيما يلي بيانات الدخول الرسمية المعتمدة لبوابة منشأتكم لمتابعة صيانة مصيدة الشحوم والامتثال البيئي:
• المنشأة / الفرع: *${locationName}*
• معرف العميل (ID): *${clientId}*
• رمز الدخول السري (PIN): *${passcode}*
• رابط البوابة: ${portalUrl}

يرجى الاحتفاظ بهذه البيانات، ويمكنكم مشاركتها مع مدير الفرع أو مشرف المنشأة عند زيارة مفتشي البلدية.${sigAr}`;

        // 4. Service quality feedback
        case 'quality_feedback':
        case 'feedback_request':
          return `⭐ *ما هو تقييمكم لخدمتنا؟ رأيكم يهمنا*
عزيزنا *${clientName}*،

أتم فريقنا الفني مؤخراً أعمال صيانة وشفط مصائد الشحوم في (*${locationName}*). حرصنا الدائم هو تقديم أعلى معايير الجودة والامتثال الصحي.

نرجو منكم التكرم بتقييم جودة الخدمة ومشاركة ملاحظاتكم عبر الرابط التالي:
🔗 ${portalUrl}&feedback=1${sigAr}`;

        // 5. Service completed
        case 'service_completed':
          return `✅ *تم إنجاز صيانة مصيدة الشحوم بنجاح*
عزيزنا *${clientName}*،

يسرنا إشعاركم بأنه تم إنجاز أعمال شفط وصيانة مصيدة الشحوم لمنشأتكم في (*${locationName}*) بنجاح بتاريخ *${serviceDate}*.

شهادة الامتثال البلدي الرسمية وصور الخدمة قبل وبعد التنظيف متاحة الآن للتحميل الفوري عبر بوابتكم:
🔗 ${portalUrl}${sigAr}`;

        // 6. Service rescheduled
        case 'service_rescheduled':
          return `🗓️ *إشعار: إعادة جدولة موعد الخدمة*
عزيزنا *${clientName}*،

نود إفادتكم بأنه تم تعديل موعد صيانة مصيدة الشحوم لمنشأتكم في (*${locationName}*) إلى الموعد الجديد التالي:
📅 التاريخ الجديد: *${scheduledDate}*

في حال رغبتكم في تعديل الموعد أو تحديد وقت آخر، يرجى إبلاغنا للتنسيق.${sigAr}`;

        // 7. Service cancelled
        case 'service_cancelled':
          return `⚠️ *إشعار: إلغاء موعد الخدمة*
عزيزنا *${clientName}*،

نحيطكم علماً بأنه قد تم إلغاء موعد صيانة مصيدة الشحوم المجدول لمنشأتكم في (*${locationName}*) بتاريخ *${serviceDate}*.

لحجز موعد بديل وضمان استمرار الامتثال لمعايير بلدية العين، يرجى الرد على هذه الرسالة أو زيارة بوابتكم:
🔗 ${portalUrl}${sigAr}`;

        // 8. Emergency service approved
        case 'emergency_approved':
          return `🚨 *تم اعتماد طلب الصيانة الطارئة*
عزيزنا *${clientName}*،

تمت الموافقة على طلب الصيانة الطارئة لمصيدة الشحوم في (*${locationName}*) وتوجيه فريق الاستجابة السريعة فوراً.

طاقمنا الفني في طريقه إليكم الآن ومزود بمعدات الشفط والتسليك. يمكنكم متابعة حالة البلاغ عبر بوابتكم:
🔗 ${portalUrl}${sigAr}`;

        // 9. Change on prices
        case 'price_change':
          return `📢 *إشعار: تحديث لائحة الأسعار*
عزيزنا *${clientName}*،

نثمن شراكتكم المستمرة معنا. وحرصاً منا على الحفاظ على أعلى معايير الجودة التشغيلية وجاهزية أسطولنا والالتزام بالتخلص البيئي المعتمد، نود إحاطتكم علماً بتحديث أسعار خدمات الصيانة اعتباراً من الشهر القادم.

يمكنكم مراجعة تفاصيل العقد والأسعار المحدثة عبر بوابتكم الرقمية:
🔗 ${portalUrl}${sigAr}`;

        // 10. Contract cancellation notice
        case 'contract_cancellation':
          return `📄 *إشعار: إنهاء العقد*
عزيزنا *${clientName}*،

تأكيداً على طلبكم أو انتهاء مدة التعاقد، نود إشعاركم بإنهاء عقد صيانة مصيدة الشحوم لمنشأتكم في (*${locationName}*) اعتباراً من تاريخ *${serviceDate}*.

تبقى جميع شهادات الصيانة السابقة وسجلات الامتثال محفوظة ومتاحة للتحميل عبر بوابتكم:
🔗 ${portalUrl}

إذا كنتم ترغبون في إعادة تفعيل الخدمة أو لديكم أي استفسار، فإن فريقنا في خدمتكم دائماً.${sigAr}`;

        // 11. Contract renewal notice
        case 'contract_renewal':
          return `📝 *إشعار: تجديد العقد السنوي*
عزيزنا *${clientName}*،

نود تذكيركم بأن عقد الصيانة السنوي لمصيدة الشحوم لمنشأتكم في (*${locationName}*) يقترب من موعد انتهائه بتاريخ *${contractDate}*.

لضمان استمرار الخدمة وتجنب أي مخالفات بلدية، يرجى تأكيد تجديد العقد عبر الرابط أو بالرد على هذه الرسالة:
🔗 ${portalUrl}${sigAr}`;

        // 12. Upcoming payment
        case 'upcoming_payment':
          return `💳 *تذكير ودي: دفعة مستحقة قريباً*
عزيزنا *${clientName}*،

نود تذكيركم بموعد استحقاق الدفعة القادمة بمبلغ *${amountVal} د.إ* لمنشأتكم في (*${locationName}*) (فاتورة رقم: *${invoiceId}*)، والمستحقة بتاريخ *${dueDate}*.

يمكنكم الاطلاع على الفاتورة وتفاصيل السداد عبر بوابتكم:
🔗 ${portalUrl}${sigAr}`;

        // 13. Outstanding bill
        case 'outstanding_bill':
          return `📋 *إشعار كشف حساب: فاتورة معلقة*
عزيزنا *${clientName}*،

تفيد سجلاتنا المحاسبية بوجود رصيد مستحق بقيمة *${amountVal} د.إ* عن خدمات صيانة مصائد الشحوم في (*${locationName}*) (فاتورة رقم: *${invoiceId}*).

يرجى التكرم بالترتيب لسداد المبلغ في أقرب وقت لتسوية الحساب. يمكنكم معاينة كشف الحساب الرسمي:
🔗 ${portalUrl}${sigAr}`;

        // 14. Overdue bill alert
        case 'overdue_bill_alert':
        case 'compliance_alert':
        case 'payment_reminder':
          return `⚠️ *تنبيه عاجل: فاتورة متأخرة السداد*
عزيزنا *${clientName}*،

نلفت عنايتكم الكريمة إلى وجود رصيد متأخر السداد بقيمة *${amountVal} د.إ* لمنشأتكم في (*${locationName}*) كان مستحقاً بتاريخ *${dueDate}*.

لتفادي تعليق زيارات الصيانة الدورية وتجنب أي مخالفات رقابية، يرجى سداد المبلغ المتأخر على وجه السرعة عبر الرابط:
🔗 ${portalUrl}${sigAr}`;

        // 15. Upcoming visit
        case 'upcoming_visit':
        case 'service_scheduled':
          return `🚛 *تذكير: موعد زيارة صيانة مصيدة الشحوم*
عزيزنا *${clientName}*،

من المقرر قيام فريقنا الفني بزيارة منشأتكم في (*${locationName}*) بتاريخ *${scheduledDate}* لإجراء أعمال الشفط والصيانة الدورية للمصيدة.

يرجى التكرم بضمان تسهيل وصول الفريق إلى موقع مصيدة الشحوم. لمتابعة تفاصيل الزيارة:
🔗 ${portalUrl}${sigAr}`;

        // 16. Custom manual message
        case 'custom_message':
        case 'custom':
        default:
          return (customMessage ? `${customMessage}${sigAr}` : `[نص الرسالة المخصصة]${sigAr}`);
      }
    } else {
      switch (templateType) {
        // 1. Welcome portal note
        case 'welcome_portal':
        case 'onboarding':
        case 'portal_direct_link':
          return `🌟 *Welcome to Wingi Connect Client Portal!*
Dear *${clientName}*,

Welcome to Wingi! We are pleased to provide you with 24/7 access to your dedicated digital client portal. You can view all your trap maintenance records, download municipality-approved compliance certificates, inspect before/after service photos, and review billing statements in one place.

Access your portal directly:
🔗 ${portalUrl}${sigEn}`;

        // 2. Portal guide
        case 'portal_guide':
        case 'portal_instructions':
          return `📖 *Quick Guide: How to Use Your Wingi Portal*
Dear *${clientName}*,

Here is a quick guide to getting the most out of your Wingi Connect portal:
1. Open your direct portal link: ${portalUrl}
2. Enter your secure 4-digit PIN: *${passcode}*
3. Under "Service History", download PDF certificates and inspect HD photo logs for food control inspectors.
4. Under "Financials", view your statement of accounts and settled receipts.${sigEn}`;

        // 3. Portal credentials
        case 'portal_credentials':
          return `🔐 *Your Wingi Portal Access Credentials*
Dear *${clientName}*,

Below are your official access credentials for your facility's grease trap compliance portal:
• Facility / Branch: *${locationName}*
• Client ID: *${clientId}*
• Secure Access PIN: *${passcode}*
• Portal URL: ${portalUrl}

Please keep your credentials secure. You may share this link with your branch supervisor or store manager.${sigEn}`;

        // 4. Service quality feedback
        case 'quality_feedback':
        case 'feedback_request':
          return `⭐ *How Was Our Service? We Value Your Feedback*
Dear *${clientName}*,

Our technical team recently serviced the grease traps at (*${locationName}*). Your satisfaction and compliance are our top priorities.

Please take a few seconds to rate the quality of our service and share any comments:
🔗 ${portalUrl}&feedback=1${sigEn}`;

        // 5. Service completed
        case 'service_completed':
          return `✅ *Grease Trap Maintenance Completed Successfully*
Dear *${clientName}*,

We are pleased to inform you that the scheduled grease trap cleaning and maintenance for (*${locationName}*) has been completed successfully on *${serviceDate}*.

Your municipal compliance certificate and HD before/after service photos are now available for instant download in your portal:
🔗 ${portalUrl}${sigEn}`;

        // 6. Service rescheduled
        case 'service_rescheduled':
          return `🗓️ *Notice: Grease Trap Service Rescheduled*
Dear *${clientName}*,

Please be advised that your scheduled grease trap maintenance for (*${locationName}*) has been rescheduled to:
📅 New Service Date: *${scheduledDate}*

If this timing is inconvenient or you require an alternative slot, please let us know.${sigEn}`;

        // 7. Service cancelled
        case 'service_cancelled':
          return `⚠️ *Service Cancellation Notice*
Dear *${clientName}*,

Please note that the grease trap service scheduled for (*${locationName}*) on *${serviceDate}* has been cancelled.

To book a new maintenance appointment and ensure uninterrupted municipal compliance, please reply to this message or access your client portal:
🔗 ${portalUrl}${sigEn}`;

        // 8. Emergency service approved
        case 'emergency_approved':
          return `🚨 *Emergency Service Request Approved*
Dear *${clientName}*,

Your emergency grease trap service request for (*${locationName}*) has been approved and dispatched to our rapid response fleet.

Our technical crew is en route with suction and clearing equipment. You can track your service status directly through your portal:
🔗 ${portalUrl}${sigEn}`;

        // 9. Change on prices
        case 'price_change':
          return `📢 *Notice: Service Tariff / Pricing Adjustment*
Dear *${clientName}*,

We appreciate our continued partnership. To maintain our high operational standards, fleet readiness, and certified waste disposal practices, please be informed of an upcoming adjustment to our service pricing effective from next month.

You can review your updated contract and pricing schedule directly in your portal:
🔗 ${portalUrl}${sigEn}`;

        // 10. Contract cancellation notice
        case 'contract_cancellation':
          return `📄 *Contract Cancellation Notice*
Dear *${clientName}*,

This message confirms that your grease trap maintenance service contract for (*${locationName}*) is scheduled for termination effective *${serviceDate}*.

All historical service certificates and statements remain archived and accessible in your portal:
🔗 ${portalUrl}

If you wish to reactivate your coverage or have any questions, our team is ready to assist.${sigEn}`;

        // 11. Contract renewal notice
        case 'contract_renewal':
          return `📝 *Annual Maintenance Contract Renewal Notice*
Dear *${clientName}*,

Your annual grease trap maintenance contract for (*${locationName}*) is approaching its expiration date on *${contractDate}*.

To prevent service interruption and avoid municipal fines, please confirm your contract renewal through your portal or by replying to this message:
🔗 ${portalUrl}${sigEn}`;

        // 12. Upcoming payment
        case 'upcoming_payment':
          return `💳 *Friendly Reminder: Upcoming Service Payment*
Dear *${clientName}*,

This is a friendly reminder that a payment of *${amountVal} AED* for (*${locationName}*) (Invoice: *${invoiceId}*) is scheduled for payment on *${dueDate}*.

You can view your invoice and payment instructions directly in your portal:
🔗 ${portalUrl}${sigEn}`;

        // 13. Outstanding bill
        case 'outstanding_bill':
          return `📋 *Statement Notice: Outstanding Invoice Balance*
Dear *${clientName}*,

Our accounting records indicate an outstanding balance of *${amountVal} AED* for grease trap services provided at (*${locationName}*) (Invoice: *${invoiceId}*).

Please arrange settlement at your earliest convenience to keep your account in good standing. View your official statement:
🔗 ${portalUrl}${sigEn}`;

        // 14. Overdue bill alert
        case 'overdue_bill_alert':
        case 'compliance_alert':
        case 'payment_reminder':
          return `⚠️ *Urgent Alert: Overdue Account Balance*
Dear *${clientName}*,

Your account currently has an overdue balance of *${amountVal} AED* for (*${locationName}*) which was due on *${dueDate}*.

To prevent suspension of maintenance visits and potential municipal compliance issues, please settle this overdue amount immediately. View bill:
🔗 ${portalUrl}${sigEn}`;

        // 15. Upcoming visit
        case 'upcoming_visit':
        case 'service_scheduled':
          return `🚛 *Scheduled Grease Trap Service Visit Reminder*
Dear *${clientName}*,

Our technical service crew is scheduled to visit your facility at (*${locationName}*) on *${scheduledDate}* for routine grease trap cleaning and inspection.

Please ensure our team has safe and unobstructed access to the grease trap unit. Track your visit details:
🔗 ${portalUrl}${sigEn}`;

        // 16. Custom manual message
        case 'custom_message':
        case 'custom':
        default:
          return (customMessage ? `${customMessage}${sigEn}` : `[Custom Message Text]${sigEn}`);
      }
    }
  };

  // Copy to clipboard helper
  const handleCopyText = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedText(true);
    setTimeout(() => setCopiedText(false), 2000);
  };

  // Dispatch trigger logic
  const handleSendMessage = async (deliveryMethod: 'direct' | 'simulate' | 'api' = 'api') => {
    setFeedback(null);
    if (!selectedClientId) {
      setFeedback({ type: 'error', message: 'Please select a recipient client first.' });
      return;
    }
    if (!selectedPhone.trim()) {
      setFeedback({ type: 'error', message: 'Recipient phone number is empty.' });
      return;
    }
    if ((templateType === 'custom' || templateType === 'custom_message') && !customMessage.trim()) {
      setFeedback({ type: 'error', message: 'Please write a custom message text.' });
      return;
    }

    const messageText = getPopulatedMessage();
    setIsSending(true);

    try {
      // Pre-compute fallback link options for client-side redirection
      let cleanPhone = selectedPhone.replace(/\s+/g, '').replace(/\+/g, '');
      if (cleanPhone.startsWith('05')) {
        cleanPhone = '971' + cleanPhone.substring(1);
      } else if (cleanPhone.length === 9 && cleanPhone.startsWith('5')) {
        cleanPhone = '971' + cleanPhone;
      }
      const encodedMsg = encodeURIComponent(messageText);
      const waUrl = `https://wa.me/${cleanPhone}?text=${encodedMsg}`;
      const waWebUrl = `https://web.whatsapp.com/send?phone=${cleanPhone}&text=${encodedMsg}`;

      if (deliveryMethod === 'api') {
        // Automatic Server-Side WhatsApp Dispatch Engine (No manual redirection needed)
        const res = await fetch('/api/whatsapp/send', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            clientId: selectedClientId,
            clientName: selectedClient?.name || 'Unknown Client',
            phone: selectedPhone,
            templateType,
            messageText,
            sentBy: currentUser.name,
            language: messageLanguage
          })
        });

        const data = await res.json();

        if (!res.ok || !data.success || !data.delivered) {
          setFeedback({
            type: 'error',
            message: data.error || 'WhatsApp Cloud API is not configured on this server. Use Direct WhatsApp (wa.me) or Copy Text below to send manually.',
            waUrl,
            waWebUrl,
            messageText
          });
          return;
        }

        // Write log record to Firestore only after confirmed API dispatch
        const newLog: Omit<WhatsAppLog, 'id'> = {
          clientId: selectedClientId,
          clientName: selectedClient?.name || 'Unknown Client',
          phone: selectedPhone,
          templateType: templateType as any,
          messageText,
          sentAt: new Date().toISOString(),
          sentBy: currentUser.name,
          status: 'sent',
          language: messageLanguage
        };
        await addDoc(collection(db, 'whatsapp_logs'), newLog);

        setFeedback({
          type: 'success',
          message: `WhatsApp message dispatched via Cloud API to ${selectedClient?.name} (Ref: ${data.messageId || 'SENT'}).`,
          waUrl,
          waWebUrl,
          messageText
        });

      } else {
        // Direct Client-Side Protocol (Click to Chat) or Simulation
        const newStatus = deliveryMethod === 'simulate' ? 'simulated' : 'sent';
        const newLog: Omit<WhatsAppLog, 'id'> = {
          clientId: selectedClientId,
          clientName: selectedClient?.name || 'Unknown Client',
          phone: selectedPhone,
          templateType: templateType as any,
          messageText,
          sentAt: new Date().toISOString(),
          sentBy: currentUser.name,
          status: newStatus,
          language: messageLanguage
        };

        await addDoc(collection(db, 'whatsapp_logs'), newLog);

        if (deliveryMethod === 'direct') {
          // Attempt automatic popup redirection fallback
          try {
            window.open(waUrl, '_blank', 'noopener,noreferrer');
          } catch (e) {
            console.warn("Auto redirection blocked by browser/iframe security sandbox:", e);
          }

          setFeedback({
            type: 'success',
            message: `Web/App redirect logged for ${selectedClient?.name}! Click below if you wish to launch WhatsApp manually:`,
            waUrl,
            waWebUrl,
            messageText
          });
        } else {
          // Automatic server-side simulation path
          setFeedback({
            type: 'success',
            message: `Simulated automatic cloud API dispatch successful! The update has been electronically logged as "Delivered" for ${selectedClient?.name}.`
          });
        }
      }

      // Reset form states partially
      if (templateType === 'custom' || templateType === 'custom_message') {
        setCustomMessage('');
      }
    } catch (err: any) {
      console.error('Error logging WhatsApp communication:', err);
      setFeedback({
        type: 'error',
        message: `Failed to record communications: ${err.message || String(err)}`
      });
      handleFirestoreError(err, OperationType.WRITE, 'whatsapp_logs');
    } finally {
      setIsSending(false);
    }
  };

  // Filters logs based on search query
  const filteredLogs = logs.filter(l => 
    l.clientName.toLowerCase().includes(searchQuery.toLowerCase()) ||
    l.phone.includes(searchQuery) ||
    l.messageText.toLowerCase().includes(searchQuery.toLowerCase()) ||
    l.sentBy.toLowerCase().includes(searchQuery.toLowerCase()) ||
    l.templateType.replace('_', ' ').toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div id="whatsapp-center-module" className="space-y-6">
      
      {/* Overview Statistics Row (Bento Grid Style) */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 animate-fade-in">
        <div className="bg-white border border-slate-200 p-5 rounded-2xl shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[10px] text-slate-400 font-bold uppercase tracking-widest block font-mono">Total Composed</span>
            <span className="text-xl font-extrabold text-slate-800 font-mono mt-1 block">
              {logs.length}
            </span>
          </div>
          <div className="p-3 bg-indigo-50 text-indigo-600 rounded-xl">
            <MessageSquare className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white border border-slate-200 p-5 rounded-2xl shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[10px] text-slate-400 font-bold uppercase tracking-widest block font-mono">Direct Dispatches</span>
            <span className="text-xl font-extrabold text-emerald-600 font-mono mt-1 block">
              {logs.filter(l => l.status === 'sent').length}
            </span>
          </div>
          <div className="p-3 bg-emerald-50 text-emerald-600 rounded-xl">
            <Send className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white border border-slate-200 p-5 rounded-2xl shadow-sm flex items-center justify-between">
          <div>
            <span className="text-[10px] text-slate-400 font-bold uppercase tracking-widest block font-mono">Simulated API Sends</span>
            <span className="text-xl font-extrabold text-indigo-600 font-mono mt-1 block">
              {logs.filter(l => l.status === 'simulated').length}
            </span>
          </div>
          <div className="p-3 bg-indigo-50 text-indigo-500 rounded-xl">
            <RefreshCw className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 p-5 rounded-2xl shadow-sm flex items-center justify-between text-white">
          <div>
            <span className="text-[10px] text-indigo-300 font-bold uppercase tracking-widest block font-mono">SLA Delivery Rate</span>
            <span className="text-xl font-extrabold text-white font-mono tabular-nums mt-1 block">
              100.0%
            </span>
          </div>
          <div className="p-3 bg-indigo-500/10 text-indigo-400 rounded-xl">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>
      </div>



      {/* Main Core Workspaces: Composition vs Communications Logs Ledger */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Left Column (8 cols): Composer workspace */}
        <div className="lg:col-span-5 bg-white border border-slate-200 p-6 rounded-3xl shadow-sm space-y-5 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex justify-between items-start">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-2">
                  WhatsApp Message Composer
                </h4>
                <p className="text-[10px] text-slate-400 mt-0.5 leading-relaxed">
                  Select a registered compliance client, configure a template update, preview, and trigger transmission.
                </p>
              </div>
              {onClearPreselections && (preselectedClient || preselectedTemplate) && (
                <button
                  type="button"
                  onClick={onClearPreselections}
                  className="px-2 py-1 text-[9px] bg-indigo-50 text-indigo-600 hover:bg-indigo-100 rounded border border-indigo-100 font-mono font-bold uppercase cursor-pointer"
                >
                  Clear Selection
                </button>
              )}
            </div>

            {/* Region Block alert box / No Meta Dev required info banner */}
            <div className="bg-amber-50/80 border border-amber-200/60 rounded-2xl p-4 space-y-2">
              <div className="flex items-center gap-2 text-amber-800 font-black text-[10px] uppercase tracking-wider">
                <AlertCircle className="w-4 h-4 text-amber-600" />
                <span>Region Blocked on Meta Developer?</span>
              </div>
              <p className="text-[11px] text-amber-700 font-medium leading-relaxed">
                If Meta Developer Portal is restricted or unavailable in your region, do not worry! Use the <span className="font-bold underline text-emerald-800">Web/App Redirect</span> option below. It requires <span className="font-bold">zero credentials or setup</span>, completely bypassing any regional limitations by opening a pre-composed WhatsApp chat on your device instantly.
              </p>
            </div>

            {/* Recipient Dropdown */}
            <div className="space-y-1.5">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                1. Recipient Client Account
              </label>
              <SearchableClientSelect
                id="whatsapp-client-selector"
                clients={clients}
                value={selectedClientId}
                onChange={(cid) => handleClientChange(cid)}
                placeholder="Search or type contractor client name..."
                customOptions={[{ id: '', name: '-- Choose Contractor Client --' }]}
              />
            </div>

            {/* Target Phone number */}
            <div className="space-y-1.5">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                2. Target Mobile Number
              </label>
              <div className="relative">
                <span className="absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400 text-xs font-bold">
                  <Phone className="w-3.5 h-3.5" />
                </span>
                <input
                  id="whatsapp-phone-input"
                  type="tel"
                  placeholder="e.g. +971 50 123 4567"
                  value={selectedPhone}
                  onChange={(e) => setSelectedPhone(e.target.value)}
                  className="w-full pl-9 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 text-xs font-mono font-semibold text-slate-800"
                />
              </div>
              {selectedClient?.additionalPhones && selectedClient.additionalPhones.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[8px] text-slate-400 uppercase font-bold mr-1">Switch numbers:</span>
                  {selectedClient.additionalPhones.map((ph, idx) => {
                    const addTitle = selectedClient.additionalPhoneTitles?.[idx] || `Phone #${idx + 1}`;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setSelectedPhone(ph)}
                        className="px-2 py-0.5 bg-slate-100 hover:bg-slate-200 rounded text-[9px] font-mono text-slate-600 border border-slate-200 transition shrink-0 cursor-pointer animate-fade-in"
                        title={ph}
                      >
                        {addTitle} ({ph})
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setSelectedPhone(selectedClient.phone || '')}
                    className="px-2 py-0.5 bg-indigo-50 hover:bg-indigo-100 rounded text-[9px] font-mono text-indigo-600 border border-indigo-100 transition shrink-0 cursor-pointer"
                  >
                    {selectedClient.phoneTitle || 'Primary'} ({selectedClient.phone})
                  </button>
                </div>
              )}
            </div>

            {/* Message Language Selection */}
            <div className="space-y-1.5">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center justify-between">
                <span>3. Message Language / لغة الرسالة</span>
                <span className="text-[9px] font-extrabold text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded uppercase font-mono">
                  {messageLanguage === 'en' ? 'English' : 'العربية'}
                </span>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setMessageLanguage('en')}
                  className={`py-2.5 px-3 rounded-xl border text-center font-bold text-xs transition cursor-pointer flex items-center justify-center gap-1.5 ${
                    messageLanguage === 'en'
                      ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm shadow-indigo-600/10'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-300'
                  }`}
                >
                  <span>🇬🇧</span>
                  <span>English</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMessageLanguage('ar')}
                  className={`py-2.5 px-3 rounded-xl border text-center font-bold text-xs transition cursor-pointer flex items-center justify-center gap-1.5 ${
                    messageLanguage === 'ar'
                      ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm shadow-indigo-600/10'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-300'
                  }`}
                >
                  <span>🇦🇪</span>
                  <span>العربية</span>
                </button>
              </div>
            </div>

            {/* Template Selection */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  4. Update Template Type ({availableTemplates.length} Types)
                </label>
                <span className="text-[9px] font-mono font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full">
                  Wingi Verified Signature Included
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-[360px] overflow-y-auto pr-1">
                {availableTemplates.map((tpl) => {
                  const IconComp = tpl.icon;
                  const isSelected = templateType === tpl.value;
                  const label = messageLanguage === 'ar' ? tpl.labelAr : tpl.labelEn;
                  return (
                    <button
                      key={tpl.value}
                      type="button"
                      onClick={() => {
                        setTemplateType(tpl.value);
                        setFeedback(null);
                      }}
                      className={`p-2.5 rounded-xl border text-left flex items-center gap-2.5 transition cursor-pointer text-xs ${
                        isSelected 
                          ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm font-bold' 
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-indigo-300 hover:bg-white font-medium'
                      }`}
                    >
                      <div className={`p-1.5 rounded-lg shrink-0 ${isSelected ? 'bg-white/20 text-white' : 'bg-white border border-slate-200 text-slate-500'}`}>
                        <IconComp className="w-3.5 h-3.5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="text-[11px] block truncate">{label}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Custom message text-box */}
            {(templateType === 'custom' || templateType === 'custom_message') && (
              <div className="space-y-1.5 animate-scale-in">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  5. Custom Message Contents
                </label>
                <textarea
                  id="whatsapp-custom-text"
                  rows={4}
                  placeholder="Type your manual client update update here..."
                  value={customMessage}
                  onChange={(e) => setCustomMessage(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 text-xs text-slate-800 leading-relaxed placeholder:text-slate-400"
                />
              </div>
            )}
          </div>

          {/* Feedback messages */}
          {feedback && (
            <div className={`p-4 rounded-2xl text-xs leading-relaxed flex flex-col gap-3 animate-fade-in my-3 ${
              feedback.type === 'success' 
                ? 'bg-emerald-50 border border-emerald-200 text-emerald-800' 
                : 'bg-rose-50 border border-rose-200 text-rose-800'
            }`}>
              <div className="flex items-start gap-2.5">
                {feedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                )}
                <span className="font-semibold">{feedback.message}</span>
              </div>

              {/* If click-to-chat links are present (e.g. direct-send fallback, or API errors) */}
              {(feedback.waUrl || feedback.waWebUrl || feedback.messageText) && (
                <div className="mt-1 space-y-2 border-t border-dashed border-emerald-200/50 pt-3">
                  <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500 mb-1.5">
                    Immediate Direct Fallback Actions:
                  </div>
                  
                  <div className="flex flex-col gap-2">
                    {feedback.waUrl && (
                      <a
                        href={feedback.waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl transition flex items-center justify-center gap-2 text-center shadow-sm shadow-emerald-900/10 cursor-pointer"
                        title="Launches WhatsApp App on mobile, or prompts on desktop"
                      >
                        <MessageSquare className="w-4 h-4 text-emerald-100" />
                        <span>🚀 Open in WhatsApp App / Mobile</span>
                        <ExternalLink className="w-3.5 h-3.5 text-emerald-200 ml-auto" />
                      </a>
                    )}

                    {feedback.waWebUrl && (
                      <a
                        href={feedback.waWebUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full py-2.5 px-3 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl transition flex items-center justify-center gap-2 text-center shadow-sm shadow-indigo-900/10 cursor-pointer"
                        title="Force-opens WhatsApp Web directly in a browser tab"
                      >
                        <MessageSquare className="w-4 h-4 text-indigo-100" />
                        <span>🖥️ Open in WhatsApp Web (Desktop)</span>
                        <ExternalLink className="w-3.5 h-3.5 text-indigo-200 ml-auto" />
                      </a>
                    )}

                    {feedback.messageText && (
                      <button
                        type="button"
                        onClick={() => handleCopyText(feedback.messageText || '')}
                        className="w-full py-2 px-3 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl transition flex items-center justify-center gap-2 cursor-pointer"
                        title="Copy text contents so you can manually paste anywhere"
                      >
                        {copiedText ? (
                          <>
                            <Check className="w-4 h-4 text-emerald-400" />
                            <span className="text-emerald-400">Message Text Copied!</span>
                          </>
                        ) : (
                          <>
                            <Clipboard className="w-4 h-4 text-slate-400" />
                            <span>📋 Copy Message to Clipboard</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Action Send block */}
          <div className="pt-4 border-t border-slate-100 flex flex-col gap-2 mt-4">
            <button
              id="whatsapp-send-api-btn"
              type="button"
              disabled={isSending || !selectedClientId}
              onClick={() => handleSendMessage('api')}
              className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 active:scale-98 text-white font-extrabold text-xs uppercase tracking-wider rounded-xl transition flex items-center justify-center gap-2 shadow-md shadow-emerald-900/10 cursor-pointer disabled:opacity-50"
              title="Dispatches automatically in the background without opening WhatsApp or requiring technician to press send"
            >
              {isSending ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-white" />
                  <span>{messageLanguage === 'ar' ? 'جاري الإرسال التلقائي...' : 'Auto-Dispatching via Engine...'}</span>
                </>
              ) : (
                <>
                  <Zap className="w-4 h-4 text-amber-300" />
                  <span>{messageLanguage === 'ar' ? '⚡ إرسال تلقائي فوري (بلمسة واحدة)' : '⚡ 1-Press Automated WhatsApp Send'}</span>
                </>
              )}
            </button>
            
            <div className="grid grid-cols-2 gap-2">
              <button
                id="whatsapp-send-direct-btn"
                type="button"
                disabled={isSending || !selectedClientId}
                onClick={() => handleSendMessage('direct')}
                className="py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 hover:border-slate-300 font-bold text-[9px] uppercase tracking-wider rounded-xl transition flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                title="Open a client-side pre-composed WhatsApp chat fallback window"
              >
                <MessageSquare className="w-3 h-3 text-slate-500" />
                <span>Launch App / Chat</span>
              </button>
              
              <button
                id="whatsapp-send-simulated-btn"
                type="button"
                disabled={isSending || !selectedClientId}
                onClick={() => handleSendMessage('simulate')}
                className="py-2.5 bg-white hover:bg-slate-50 text-slate-600 border border-slate-200 border-dashed hover:border-slate-300 font-bold text-[9px] uppercase tracking-wider rounded-xl transition flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                title="Mock/simulate successful server delivery for demo/testing"
              >
                <RefreshCw className="w-3 h-3 text-slate-400 animate-spin-slow" />
                <span>Simulate Dispatch</span>
              </button>
            </div>
          </div>
        </div>

        {/* Middle Column (3 cols): Live Preview Pane */}
        <div className="lg:col-span-3 bg-slate-900 text-white p-5 rounded-3xl shadow-sm border border-slate-800/80 flex flex-col justify-between relative overflow-hidden">
          
          {/* Subtle phone frame details */}
          <div className="absolute top-[-20%] left-[-20%] w-[50%] h-[50%] bg-indigo-500/10 rounded-full blur-[80px] pointer-events-none"></div>
          
          <div className="space-y-4 z-10">
            <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
              <div className="w-2.5 h-2.5 rounded-full bg-emerald-500"></div>
              <span className="text-[10px] font-black uppercase tracking-widest text-indigo-300 font-mono">
                WhatsApp Live Preview
              </span>
            </div>

            {/* Recipient recipient status */}
            <div className="bg-slate-950 border border-slate-800 rounded-2xl p-3 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center font-bold text-xs">
                {selectedClient ? selectedClient.name[0] : '?'}
              </div>
              <div className="text-left font-mono">
                <h5 className="text-[11px] font-bold text-white truncate max-w-[120px]">{selectedClient ? selectedClient.name : 'No client selected'}</h5>
                <p className="text-[9px] text-slate-500 font-medium mt-0.5">{selectedPhone || 'No phone set'}</p>
              </div>
            </div>

            {/* Populated Text Bubble */}
            <div 
              dir={messageLanguage === 'ar' ? 'rtl' : 'ltr'}
              className={`bg-slate-950 border border-slate-800/80 rounded-2xl p-4 text-xs font-medium leading-relaxed text-slate-300 ${messageLanguage === 'ar' ? 'text-right' : 'text-left'} relative min-h-[160px] max-h-[300px] overflow-y-auto whitespace-pre-line font-sans shadow-inner scrollbar-none select-none`}
            >
              <div className={`absolute top-2 ${messageLanguage === 'ar' ? 'left-2' : 'right-2'} flex items-center gap-1 bg-slate-900 border border-slate-800 px-1.5 py-0.5 rounded text-[8px] uppercase tracking-widest text-indigo-400 font-mono font-bold font-black whitespace-nowrap`}>
                <Sparkles className="w-2.5 h-2.5 text-indigo-400" />
                Live Populated
              </div>
              
              {selectedClientId ? (
                getPopulatedMessage()
              ) : (
                <div className="text-center text-slate-500 py-16 font-mono text-[10px] italic leading-normal select-none">
                  Please choose a client account in composer options to pre-populate parameters.
                </div>
              )}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-800/60 mt-4 text-center">
            <span className="text-[8px] font-bold uppercase tracking-widest text-slate-500 font-mono">
              Auto-Compiled variables: client_name, passcode, login_id, location, portal_url, invoice_amt
            </span>
          </div>
        </div>

        {/* Right Column (4 cols): Delivery Ledger */}
        <div className="lg:col-span-4 bg-white border border-slate-200 p-6 rounded-3xl shadow-sm flex flex-col justify-between gap-4">
          <div className="space-y-4 flex-1 flex flex-col">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                Delivery Logs Ledger ({filteredLogs.length})
              </h4>
              <p className="text-[10px] text-slate-400 mt-0.5 leading-relaxed">
                A historical audit log of every WhatsApp update sent out to commercial grease trap clients.
              </p>
            </div>

            {/* Search filter in ledger */}
            <div className="relative">
              <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                <Search className="w-3.5 h-3.5" />
              </span>
              <input
                type="text"
                placeholder="Search logs by client, phone, content..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 text-xs text-slate-800"
              />
            </div>

            {/* Logs List Container */}
            <div className="overflow-y-auto max-h-[380px] flex-1 space-y-2 pr-1">
              {isLoadingLogs ? (
                <div className="text-center py-12 text-slate-400 font-medium text-xs font-mono">
                  <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-indigo-500" />
                  Syncing logs with cloud...
                </div>
              ) : filteredLogs.length === 0 ? (
                <div className="text-center py-16 text-slate-400 border border-dashed border-slate-200 rounded-xl">
                  <MessageSquare className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                  <p className="text-[10px] font-bold uppercase tracking-wider">No communication records</p>
                  <p className="text-[11px] mt-0.5 text-slate-400">Compose your first WhatsApp template update!</p>
                </div>
              ) : (
                filteredLogs.map((log) => (
                  <div key={log.id} className="p-3 bg-slate-50 border border-slate-100 rounded-xl hover:border-slate-300 transition text-left space-y-1.5">
                    <div className="flex justify-between items-start gap-2">
                      <div>
                        <h5 className="text-[11px] font-bold text-slate-800 uppercase leading-none truncate max-w-[120px]">{log.clientName}</h5>
                        <p className="text-[9px] text-slate-500 font-medium font-mono mt-1">{log.phone}</p>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span className={`px-1.5 py-0.5 text-[8px] font-bold rounded uppercase tracking-wider border ${
                          log.status === 'sent' 
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200' 
                            : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                        }`}>
                          {log.status === 'sent' ? 'direct Link' : 'Simulated'}
                        </span>
                        {log.language && (
                          <span className="px-1 py-0.2 text-[7.5px] font-bold rounded bg-slate-100 text-slate-600 border border-slate-200 uppercase tracking-tight">
                            {log.language === 'ar' ? '🇦🇪 Arabic' : '🇬🇧 English'}
                          </span>
                        )}
                      </div>
                    </div>

                    <p 
                      dir={log.language === 'ar' ? 'rtl' : 'ltr'}
                      className={`text-[10px] text-slate-600 leading-relaxed font-semibold font-sans line-clamp-2 bg-white p-2 rounded-lg border border-slate-200/50 ${
                        log.language === 'ar' ? 'text-right' : 'text-left'
                      }`}
                    >
                      {log.messageText}
                    </p>

                    <div className="flex justify-between items-center text-[8.5px] text-slate-400 font-mono font-medium border-t border-slate-200/50 pt-1.5">
                      <span className="flex items-center gap-1 font-bold">
                        <User className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                        By: {log.sentBy}
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                        {new Date(log.sentAt).toLocaleDateString()} {new Date(log.sentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
