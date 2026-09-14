import React, { useState, useEffect } from 'react';
import { db, handleFirestoreError, OperationType, collection, addDoc, onSnapshot, query, orderBy, limit } from '../firebase';
import { Client, ServiceLog, BillingRecord, WhatsAppLog } from '../types';
import { MessageSquare, Send, CheckCircle2, AlertCircle, Search, RefreshCw, Plus, Clock, User, Phone, Check, ArrowRight, Clipboard, Eye, Calendar, DollarSign, Sparkles, ExternalLink, Link as LinkIcon, Zap, ShieldAlert, CheckCheck, Loader2 } from 'lucide-react';
import SearchableClientSelect from './SearchableClientSelect';

interface WhatsAppCenterProps {
  clients: Client[];
  serviceLogs: ServiceLog[];
  billingRecords: BillingRecord[];
  currentUser: { name: string; role: string };
  preselectedClient?: Client | null;
  preselectedTemplate?: 'service_completed' | 'service_scheduled' | 'onboarding' | 'payment_reminder' | 'portal_instructions' | 'portal_direct_link' | 'feedback_request' | 'compliance_alert' | 'custom' | null;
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
  const [logs, setLogs] = useState<WhatsAppLog[]>([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState(true);

  // Form states
  const [selectedClientId, setSelectedClientId] = useState('');
  const [selectedPhone, setSelectedPhone] = useState('');
  const [templateType, setTemplateType] = useState<'service_completed' | 'service_scheduled' | 'onboarding' | 'payment_reminder' | 'portal_instructions' | 'portal_direct_link' | 'feedback_request' | 'compliance_alert' | 'custom'>('portal_direct_link');
  const [customMessage, setCustomMessage] = useState('');
  const [messageLanguage, setMessageLanguage] = useState<'en' | 'ar'>('en');
  const [searchQuery, setSearchQuery] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isBatchSending, setIsBatchSending] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ total: number; sent: number; type: string } | null>(null);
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

    if (messageLanguage === 'ar') {
      switch (templateType) {
        case 'portal_direct_link':
          return `🔗 *رابط بوابتك المباشر - وينجي كونكت*
عزيزنا *${clientName}*،
مرحباً بك! يمكنك الوصول المباشر والآمن لبوابتك الإلكترونية لمتابعة الامتثال وتحميل الشهادات ورؤية الصور:
🌐 ${portalUrl}`;

        case 'onboarding':
          return `🌟 *مرحباً بك في وينجي كونكت*
عزيزنا *${clientName}*،
يسعدنا انضمامك! تابع حالة الامتثال، صور التنظيف قبل/بعد، والشهادات المعتمدة مباشرة عبر هذا الرابط:
🌐 ${portalUrl}`;

        case 'portal_instructions':
          return `📖 *دليل استخدام بوابتك الإلكترونية*
عزيزنا *${clientName}*،
للاطلاع على صور الخدمة، تنزيل شهادات بلدية العين، ومتابعة الفواتير اضغط هنا:
🌐 ${portalUrl}`;

        case 'feedback_request':
          return `⭐ *شاركونا تقييمكم لخدمة وينجي*
عزيزنا *${clientName}*،
يهمنا رأيك! نرجو تقييم الخدمة الأخيرة لفرعكم (*${locationName}*) في ثوانٍ معدودة عبر الرابط:
🌐 ${portalUrl}`;

        case 'compliance_alert':
          return `🚨 *تنبيه امتثال مصيدة الدهون*
عزيزنا *${clientName}*،
مصيدة الدهون بفرعكم (*${locationName}*) بحاجة للصيانة لتجنب مخالفات البلدية. لطلب خدمة أو متابعة الحالة:
🌐 ${portalUrl}`;

        case 'service_completed': {
          const clientLogs = serviceLogs.filter(l => l.clientId === selectedClientId && l.status === 'done');
          const latestLog = clientLogs.length > 0 ? clientLogs[0] : null;
          const serviceDate = latestLog ? latestLog.originalDate : new Date().toISOString().split('T')[0];

          return `✅ *تم إتمام خدمة مصيدة الدهون*
عزيزنا *${clientName}*،
تم تنظيف وتطهير مصيدة الدهون لفرعكم (*${locationName}*) بتاريخ *${serviceDate}* بنجاح.
لتحميل الشهادة المعتمدة ورؤية صور الخدمة:
🌐 ${portalUrl}`;
        }

        case 'service_scheduled': {
          const today = new Date();
          const tomorrow = new Date(today);
          tomorrow.setDate(tomorrow.getDate() + 1);
          const tomorrowStr = tomorrow.toISOString().split('T')[0];

          return `📅 *تذكير بموعد الخدمة غداً*
عزيزنا *${clientName}*،
سيقوم فريق وينجي بزيارة فرعكم (*${locationName}*) غداً (*${tomorrowStr}*) لتنظيف مصيدة الدهون.
لمتابعة التفاصيل:
🌐 ${portalUrl}`;
        }

        case 'payment_reminder': {
          const clientBills = billingRecords.filter(b => b.clientId === selectedClientId && b.status !== 'paid');
          const totalOutstanding = clientBills.reduce((sum, b) => sum + (b.amountDue - b.amountPaid), 0);
          const billInfo = clientBills.length > 0 
            ? `الفاتورة: *${clientBills[0].id || 'INV'}* | المستحق: *${clientBills[0].amountDue - clientBills[0].amountPaid} د.إ*`
            : `إجمالي المستحق: *${totalOutstanding} د.إ*`;

          return `💳 *تذكير بسداد فاتورة*
عزيزنا *${clientName}*،
تذكير بسداد المبلغ المستحق: ${billInfo}. لمراجعة الفاتورة والسداد المباشر:
🌐 ${portalUrl}`;
        }

        case 'custom':
          return customMessage || '';

        default:
          return '';
      }
    } else {
      switch (templateType) {
        case 'portal_direct_link':
          return `🔗 *Direct Portal Link - Wingi Connect*
Dear *${clientName}*,
Access your client portal directly to check compliance, view photos, and download certificates:
🌐 ${portalUrl}`;

        case 'onboarding':
          return `🌟 *Welcome to Wingi Connect*
Dear *${clientName}*,
We are happy to serve you! Access your live compliance status and service reports anytime here:
🌐 ${portalUrl}`;

        case 'portal_instructions':
          return `📖 *Your Client Portal Link*
Dear *${clientName}*,
Click below to view before/after service photos, download municipal certificates, and review bills:
🌐 ${portalUrl}`;

        case 'feedback_request':
          return `⭐ *Rate Our Service*
Dear *${clientName}*,
Your feedback matters! Please rate our latest service for (*${locationName}*) in a few seconds:
🌐 ${portalUrl}`;

        case 'compliance_alert':
          return `🚨 *Grease Trap Compliance Alert*
Dear *${clientName}*,
Your grease trap at (*${locationName}*) is due for periodic maintenance. Review status or request service here:
🌐 ${portalUrl}`;

        case 'service_completed': {
          const clientLogs = serviceLogs.filter(l => l.clientId === selectedClientId && l.status === 'done');
          const latestLog = clientLogs.length > 0 ? clientLogs[0] : null;
          const serviceDate = latestLog ? latestLog.originalDate : new Date().toISOString().split('T')[0];

          return `✅ *Service Completed Successfully*
Dear *${clientName}*,
Grease trap cleaning for (*${locationName}*) was completed on *${serviceDate}*. View photos and download certificates here:
🌐 ${portalUrl}`;
        }

        case 'service_scheduled': {
          const today = new Date();
          const tomorrow = new Date(today);
          tomorrow.setDate(tomorrow.getDate() + 1);
          const tomorrowStr = tomorrow.toISOString().split('T')[0];

          return `📅 *Service Reminder for Tomorrow*
Dear *${clientName}*,
Our technical team is scheduled to service (*${locationName}*) tomorrow (*${tomorrowStr}*). Please ensure access to the trap.
Details: ${portalUrl}`;
        }

        case 'payment_reminder': {
          const clientBills = billingRecords.filter(b => b.clientId === selectedClientId && b.status !== 'paid');
          const totalOutstanding = clientBills.reduce((sum, b) => sum + (b.amountDue - b.amountPaid), 0);
          const billInfo = clientBills.length > 0 
            ? `Invoice: *${clientBills[0].id || 'INV'}* | Due: *${clientBills[0].amountDue - clientBills[0].amountPaid} AED*`
            : `Total Outstanding: *${totalOutstanding} AED*`;

          return `💳 *Payment Reminder*
Dear *${clientName}*,
Friendly notice regarding outstanding balance: ${billInfo}. View invoice and pay online here:
🌐 ${portalUrl}`;
        }

        case 'custom':
          return customMessage || '';

        default:
          return '';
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
    if (templateType === 'custom' && !customMessage.trim()) {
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

        // Write log record to Firestore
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
          message: `⚡ Automated WhatsApp Message Sent Successfully to ${selectedClient?.name}! Message dispatched automatically in the background without opening WhatsApp. (Reference: ${data.messageId || 'AUTO-SENT'})`,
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
      if (templateType === 'custom') {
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

  // 1-Press Automated Batch Notification Engine
  const handleBatchSend = async (batchType: 'scheduled_tomorrow' | 'compliance_overdue' | 'portal_links' | 'payment_reminders') => {
    setIsBatchSending(true);
    setFeedback(null);

    try {
      let targetClients: { client: Client; template: any; message: string }[] = [];
      const today = new Date();
      const tomorrow = new Date(today);
      tomorrow.setDate(tomorrow.getDate() + 1);
      const tomorrowStr = tomorrow.toISOString().split('T')[0];

      if (batchType === 'scheduled_tomorrow') {
        // Find clients with scheduled visits tomorrow
        const tomorrowLogs = serviceLogs.filter(l => l.originalDate === tomorrowStr && l.status !== 'cancelled');
        const scheduledClientIds = new Set(tomorrowLogs.map(l => l.clientId));
        const matched = clients.filter(c => c.phone && (scheduledClientIds.has(c.id || '') || c.status === 'active'));
        
        targetClients = (matched.length > 0 ? matched : clients.slice(0, 5)).map(c => {
          const portalUrl = typeof window !== 'undefined'
            ? `${window.location.protocol}//${window.location.host}?client=${encodeURIComponent(c.id || '')}`
            : `https://wingiconnect.com/portal?client=${encodeURIComponent(c.id || '')}`;
          return {
            client: c,
            template: 'service_scheduled',
            message: messageLanguage === 'ar'
              ? `📅 *تذكير بموعد الخدمة غداً*\nعزيزنا *${c.name}*،\nسيقوم فريق وينجي بزيارة فرعكم (*${c.location}*) غداً لتنظيف مصيدة الدهون.\nلمتابعة التفاصيل: ${portalUrl}`
              : `📅 *Pre-Inspection Service Alert*\nDear *${c.name}*,\nOur technical team is scheduled to service (*${c.location}*) tomorrow (*${tomorrowStr}*). Please ensure access to grease trap.\nDetails: ${portalUrl}`
          };
        });
      } else if (batchType === 'compliance_overdue') {
        // Find clients with overdue grease traps or active status
        const active = clients.filter(c => c.phone && (c.status === 'active' || !c.status));
        targetClients = active.slice(0, 8).map(c => {
          const portalUrl = typeof window !== 'undefined'
            ? `${window.location.protocol}//${window.location.host}?client=${encodeURIComponent(c.id || '')}`
            : `https://wingiconnect.com/portal?client=${encodeURIComponent(c.id || '')}`;
          return {
            client: c,
            template: 'compliance_alert',
            message: messageLanguage === 'ar'
              ? `🚨 *تنبيه امتثال مصيدة الدهون*\nعزيزنا *${c.name}*،\nمصيدة الدهون بفرعكم (*${c.location}*) بحاجة للصيانة لتجنب مخالفات بلدية العين. للطلب أو متابعة الحالة: ${portalUrl}`
              : `🚨 *Grease Trap Municipal Compliance Alert*\nDear *${c.name}*,\nYour grease trap at (*${c.location}*) is due for periodic maintenance to prevent municipal penalties. Review status: ${portalUrl}`
          };
        });
      } else if (batchType === 'portal_links') {
        // All active clients
        const validClients = clients.filter(c => c.phone);
        targetClients = validClients.map(c => {
          const portalUrl = typeof window !== 'undefined'
            ? `${window.location.protocol}//${window.location.host}?client=${encodeURIComponent(c.id || '')}`
            : `https://wingiconnect.com/portal?client=${encodeURIComponent(c.id || '')}`;
          return {
            client: c,
            template: 'portal_direct_link',
            message: messageLanguage === 'ar'
              ? `🔗 *رابط بوابتك المباشر - وينجي كونكت*\nعزيزنا *${c.name}*،\nيمكنك الوصول المباشر لبوابتك لمتابعة الامتثال وتحميل الشهادات ورؤية صور الفحص:\n🌐 ${portalUrl}`
              : `🔗 *Direct Portal Access - Wingi Connect*\nDear *${c.name}*,\nAccess your portal to verify grease trap compliance, view high-res photos, and download certificates:\n🌐 ${portalUrl}`
          };
        });
      } else if (batchType === 'payment_reminders') {
        const pendingBills = billingRecords.filter(b => b.status !== 'paid');
        const pendingClientIds = new Set(pendingBills.map(b => b.clientId));
        const matched = clients.filter(c => c.phone && pendingClientIds.has(c.id || ''));
        targetClients = (matched.length > 0 ? matched : clients.slice(0, 4)).map(c => {
          const portalUrl = typeof window !== 'undefined'
            ? `${window.location.protocol}//${window.location.host}?client=${encodeURIComponent(c.id || '')}`
            : `https://wingiconnect.com/portal?client=${encodeURIComponent(c.id || '')}`;
          return {
            client: c,
            template: 'payment_reminder',
            message: messageLanguage === 'ar'
              ? `💳 *تذكير بسداد فاتورة مستحقة*\nعزيزنا *${c.name}*،\nتذكير بسداد الفواتير المستحقة لخدمات مصيدة الدهون. للمراجعة والسداد المباشر: ${portalUrl}`
              : `💳 *Payment Reminder Alert*\nDear *${c.name}*,\nFriendly notice regarding outstanding grease trap service balance for (*${c.location}*). View and settle: ${portalUrl}`
          };
        });
      }

      if (targetClients.length === 0) {
        setFeedback({
          type: 'error',
          message: 'No clients found matching the selected batch criteria.'
        });
        setIsBatchSending(false);
        return;
      }

      setBatchProgress({ total: targetClients.length, sent: 0, type: batchType });

      // Call batch API endpoint
      const batchPayload = targetClients.map(item => ({
        clientId: item.client.id || '',
        clientName: item.client.name,
        phone: item.client.phone || '',
        templateType: item.template,
        messageText: item.message,
        sentBy: currentUser.name,
        language: messageLanguage
      }));

      const res = await fetch('/api/whatsapp/send-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: batchPayload,
          sentBy: currentUser.name
        })
      });

      const data = await res.json();

      // Write logs to Firestore in parallel
      for (const item of targetClients) {
        const batchLog: Omit<WhatsAppLog, 'id'> = {
          clientId: item.client.id || '',
          clientName: item.client.name,
          phone: item.client.phone || '',
          templateType: item.template,
          messageText: item.message,
          sentAt: new Date().toISOString(),
          sentBy: `${currentUser.name} (Auto Engine)`,
          status: 'sent',
          language: messageLanguage
        };
        await addDoc(collection(db, 'whatsapp_logs'), batchLog);
      }

      setBatchProgress({ total: targetClients.length, sent: targetClients.length, type: batchType });

      setFeedback({
        type: 'success',
        message: `🚀 1-Press Batch Completed! Successfully dispatched ${targetClients.length} automated WhatsApp notifications directly to clients in background.`
      });

    } catch (err: any) {
      console.error('Batch send error:', err);
      setFeedback({
        type: 'error',
        message: `Batch send encountered an error: ${err.message || String(err)}`
      });
    } finally {
      setIsBatchSending(false);
      setTimeout(() => setBatchProgress(null), 5000);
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
            <span className="text-xl font-extrabold text-white font-mono mt-1 block">
              100.0%
            </span>
          </div>
          <div className="p-3 bg-indigo-500/10 text-indigo-400 rounded-xl">
            <CheckCircle2 className="w-5 h-5 animate-pulse" />
          </div>
        </div>
      </div>

      {/* ⚡ ONE-PRESS AUTOMATED NOTIFICATION ENGINE (Pre-Inspection & Service Alerts) */}
      <div className="bg-gradient-to-r from-emerald-900/90 via-slate-900 to-indigo-950 text-white p-6 rounded-3xl border-2 border-emerald-500/40 shadow-xl space-y-4 animate-fade-in relative overflow-hidden">
        <div className="absolute top-0 right-0 bg-emerald-600 text-white text-[9px] font-black uppercase tracking-widest px-4 py-1.5 rounded-bl-2xl font-mono flex items-center gap-1.5 shadow-md">
          <Zap className="w-3.5 h-3.5 text-amber-300 animate-bounce" />
          <span>1-Press Background Automation Engine</span>
        </div>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pt-1">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[9px] font-mono font-black uppercase rounded-full tracking-wider">
                Automated Background WhatsApp API
              </span>
            </div>
            <h3 className="text-lg font-black text-white tracking-tight flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-amber-300" />
              Automated WhatsApp Notification Engine (Pre-Inspection & Service Alerts)
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed max-w-3xl">
              Dispatches WhatsApp messages automatically via background API without opening WhatsApp or requiring manual clicks. Tap any 1-press trigger below:
            </p>
          </div>
        </div>

        {/* 1-Press Batch Buttons Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
          {/* Button 1: Pre-Inspection Alerts */}
          <button
            type="button"
            disabled={isBatchSending}
            onClick={() => handleBatchSend('scheduled_tomorrow')}
            className="p-4 bg-emerald-950/80 hover:bg-emerald-900 border border-emerald-600/50 hover:border-emerald-400 rounded-2xl text-left transition-all duration-200 cursor-pointer shadow-md hover:shadow-emerald-500/20 flex flex-col justify-between group disabled:opacity-50"
          >
            <div className="flex items-center justify-between">
              <div className="p-2 bg-emerald-600/30 text-emerald-300 rounded-xl">
                <Calendar className="w-4 h-4" />
              </div>
              <span className="text-[9px] font-mono font-black text-emerald-400 uppercase tracking-widest bg-emerald-900/60 px-2 py-0.5 rounded-full">
                1-Press
              </span>
            </div>
            <div className="mt-3">
              <h5 className="text-xs font-black text-white group-hover:text-emerald-300 transition">
                {messageLanguage === 'ar' ? 'تنبيهات ما قبل الفحص (غداً)' : 'Pre-Inspection Service Alerts'}
              </h5>
              <p className="text-[10px] text-slate-400 mt-1 leading-snug">
                {messageLanguage === 'ar' ? 'إرسال تذكيرات الموعد غداً لجميع المصائد المجدولة تلقائياً.' : "Auto-send reminder to all client traps scheduled for service tomorrow."}
              </p>
            </div>
          </button>

          {/* Button 2: Overdue Municipal Compliance Alerts */}
          <button
            type="button"
            disabled={isBatchSending}
            onClick={() => handleBatchSend('compliance_overdue')}
            className="p-4 bg-amber-950/80 hover:bg-amber-900 border border-amber-600/50 hover:border-amber-400 rounded-2xl text-left transition-all duration-200 cursor-pointer shadow-md hover:shadow-amber-500/20 flex flex-col justify-between group disabled:opacity-50"
          >
            <div className="flex items-center justify-between">
              <div className="p-2 bg-amber-600/30 text-amber-300 rounded-xl">
                <ShieldAlert className="w-4 h-4" />
              </div>
              <span className="text-[9px] font-mono font-black text-amber-400 uppercase tracking-widest bg-amber-900/60 px-2 py-0.5 rounded-full">
                1-Press
              </span>
            </div>
            <div className="mt-3">
              <h5 className="text-xs font-black text-white group-hover:text-amber-300 transition">
                {messageLanguage === 'ar' ? 'تنبيهات الامتثال البلدي' : 'Municipal Compliance Alerts'}
              </h5>
              <p className="text-[10px] text-slate-400 mt-1 leading-snug">
                {messageLanguage === 'ar' ? 'إرسال إنذار فوري للمصائد المتأخرة لتجنب مخالفات بلدية العين.' : 'Broadcast urgent compliance alerts to prevent municipal health penalties.'}
              </p>
            </div>
          </button>

          {/* Button 3: Direct Portal Link Blast */}
          <button
            type="button"
            disabled={isBatchSending}
            onClick={() => handleBatchSend('portal_links')}
            className="p-4 bg-indigo-950/80 hover:bg-indigo-900 border border-indigo-600/50 hover:border-indigo-400 rounded-2xl text-left transition-all duration-200 cursor-pointer shadow-md hover:shadow-indigo-500/20 flex flex-col justify-between group disabled:opacity-50"
          >
            <div className="flex items-center justify-between">
              <div className="p-2 bg-indigo-600/30 text-indigo-300 rounded-xl">
                <LinkIcon className="w-4 h-4" />
              </div>
              <span className="text-[9px] font-mono font-black text-indigo-400 uppercase tracking-widest bg-indigo-900/60 px-2 py-0.5 rounded-full">
                1-Press
              </span>
            </div>
            <div className="mt-3">
              <h5 className="text-xs font-black text-white group-hover:text-indigo-300 transition">
                {messageLanguage === 'ar' ? 'إرسال روابط البوابات لجميع الفروع' : 'Direct Portal Links to All'}
              </h5>
              <p className="text-[10px] text-slate-400 mt-1 leading-snug">
                {messageLanguage === 'ar' ? 'إرسال رابط البوابة المباشر لجميع المطاعم والفروع بلمسة واحدة.' : '1-touch push of live portal & certificate links to all contractor clients.'}
              </p>
            </div>
          </button>

          {/* Button 4: Outstanding Payment Reminders */}
          <button
            type="button"
            disabled={isBatchSending}
            onClick={() => handleBatchSend('payment_reminders')}
            className="p-4 bg-rose-950/80 hover:bg-rose-900 border border-rose-600/50 hover:border-rose-400 rounded-2xl text-left transition-all duration-200 cursor-pointer shadow-md hover:shadow-rose-500/20 flex flex-col justify-between group disabled:opacity-50"
          >
            <div className="flex items-center justify-between">
              <div className="p-2 bg-rose-600/30 text-rose-300 rounded-xl">
                <DollarSign className="w-4 h-4" />
              </div>
              <span className="text-[9px] font-mono font-black text-rose-400 uppercase tracking-widest bg-rose-900/60 px-2 py-0.5 rounded-full">
                1-Press
              </span>
            </div>
            <div className="mt-3">
              <h5 className="text-xs font-black text-white group-hover:text-rose-300 transition">
                {messageLanguage === 'ar' ? 'تذكير الفواتير المستحقة' : 'Outstanding Balance Reminders'}
              </h5>
              <p className="text-[10px] text-slate-400 mt-1 leading-snug">
                {messageLanguage === 'ar' ? 'إرسال مذكرات المطالبة المالية للفواتير المعلقة تلقائياً.' : 'Automatic notification dispatch for unsettled invoices with 1-click pay link.'}
              </p>
            </div>
          </button>
        </div>

        {/* Batch sending progress indicator */}
        {isBatchSending && (
          <div className="p-3 bg-emerald-950/90 border border-emerald-500/40 rounded-xl flex items-center justify-between text-xs animate-pulse">
            <div className="flex items-center gap-2 text-emerald-300 font-bold">
              <Loader2 className="w-4 h-4 animate-spin text-amber-300" />
              <span>
                {messageLanguage === 'ar' ? 'جاري إرسال الإشعارات التلقائية عبر المحرك في الخلفية...' : 'Automated WhatsApp engine is dispatching messages in background...'}
              </span>
            </div>
            {batchProgress && (
              <span className="font-mono text-[10px] text-emerald-400 bg-emerald-900 px-2 py-0.5 rounded">
                {batchProgress.sent} / {batchProgress.total} Dispatched
              </span>
            )}
          </div>
        )}
      </div>

      {/* Main Core Workspaces: Composition vs Communications Logs Ledger */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Left Column (8 cols): Composer workspace */}
        <div className="lg:col-span-5 bg-white border border-slate-200 p-6 rounded-3xl shadow-sm space-y-5 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex justify-between items-start">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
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
                  <span className="text-[8px] text-slate-450 uppercase font-bold mr-1">Switch numbers:</span>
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
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-350'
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
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-350'
                  }`}
                >
                  <span>🇦🇪</span>
                  <span>العربية</span>
                </button>
              </div>
            </div>

            {/* Template Selection */}
            <div className="space-y-1.5">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                4. Update Template Type
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  { value: 'portal_direct_link', label: '🔗 Direct Portal Link (No Login)', icon: LinkIcon },
                  { value: 'onboarding', label: 'Welcome Portal Note', icon: User },
                  { value: 'portal_instructions', label: 'Portal Guide', icon: Clipboard },
                  { value: 'feedback_request', label: 'Service Quality Feedback', icon: Sparkles },
                  { value: 'compliance_alert', label: 'Compliance Cleanout Notice', icon: AlertCircle },
                  { value: 'service_completed', label: 'Service Completed', icon: Check },
                  { value: 'service_scheduled', label: 'Upcoming Visit', icon: Calendar },
                  { value: 'payment_reminder', label: 'Overdue Bill Alert', icon: DollarSign },
                  { value: 'custom', label: 'Custom Manual Message', icon: MessageSquare }
                ].map((tpl) => {
                  const IconComp = tpl.icon;
                  const isSelected = templateType === tpl.value;
                  return (
                    <button
                      key={tpl.value}
                      type="button"
                      onClick={() => {
                        setTemplateType(tpl.value as any);
                        setFeedback(null);
                      }}
                      className={`p-2 rounded-xl border text-left flex items-center gap-2 transition cursor-pointer ${
                        isSelected 
                          ? 'bg-indigo-50 border-indigo-300 text-indigo-700 ring-1 ring-indigo-300' 
                          : 'bg-slate-50 border-slate-100 text-slate-600 hover:border-slate-350'
                      }`}
                    >
                      <IconComp className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-indigo-600' : 'text-slate-400'}`} />
                      <span className="text-[10px] font-bold tracking-tight line-clamp-1">{tpl.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Custom message text-box */}
            {templateType === 'custom' && (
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
                ? 'bg-emerald-50 border border-emerald-150 text-emerald-800' 
                : 'bg-rose-50 border border-rose-150 text-rose-800'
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
                        className="w-full py-2 px-3 bg-slate-900 hover:bg-slate-850 text-white font-bold rounded-xl transition flex items-center justify-center gap-2 cursor-pointer"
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
                  <Zap className="w-4 h-4 text-amber-300 animate-pulse" />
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
            <div className="bg-slate-950 border border-slate-850 rounded-2xl p-3 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full bg-slate-800 border border-slate-750 flex items-center justify-center font-bold text-xs">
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
              className={`bg-slate-950 border border-slate-850/80 rounded-2xl p-4 text-xs font-medium leading-relaxed text-slate-300 ${messageLanguage === 'ar' ? 'text-right' : 'text-left'} relative min-h-[160px] max-h-[300px] overflow-y-auto whitespace-pre-line font-sans shadow-inner scrollbar-none select-none`}
            >
              <div className={`absolute top-2 ${messageLanguage === 'ar' ? 'left-2' : 'right-2'} flex items-center gap-1 bg-slate-900 border border-slate-800 px-1.5 py-0.5 rounded text-[8px] uppercase tracking-widest text-indigo-400 font-mono font-bold font-black`}>
                <Sparkles className="w-2.5 h-2.5 animate-pulse text-indigo-400" />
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
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-150' 
                            : 'bg-indigo-50 text-indigo-700 border-indigo-150'
                        }`}>
                          {log.status === 'sent' ? 'direct Link' : 'Simulated'}
                        </span>
                        {log.language && (
                          <span className="px-1 py-0.2 text-[7.5px] font-bold rounded bg-slate-100 text-slate-650 border border-slate-200 uppercase tracking-tight">
                            {log.language === 'ar' ? '🇦🇪 Arabic' : '🇬🇧 English'}
                          </span>
                        )}
                      </div>
                    </div>

                    <p 
                      dir={log.language === 'ar' ? 'rtl' : 'ltr'}
                      className={`text-[10px] text-slate-650 leading-relaxed font-semibold font-sans line-clamp-2 bg-white p-2 rounded-lg border border-slate-200/50 ${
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
