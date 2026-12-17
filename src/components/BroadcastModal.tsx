import React, { useState, useEffect, useMemo, useRef } from 'react';
import WingiLoader, { WingiInlineLoader } from './WingiLoader';
import { 
  Radio, 
  X, 
  Send, 
  Users, 
  Building2, 
  UserCheck, 
  AlertTriangle, 
  Megaphone, 
  CheckCircle2, 
  Clock, 
  Search, 
  Filter, 
  Image as ImageIcon, 
  Paperclip, 
  Sparkles, 
  ShieldCheck, 
  ChevronRight, 
  Check, 
  Trash2, 
  Eye, 
  RefreshCw,
  BellRing,
  HelpCircle
} from 'lucide-react';
import { db, collection, addDoc, getDocs, onSnapshot, query, orderBy, limit, deleteDoc, doc } from '../firebase';
import { UserProfile, Client, BroadcastRecord, EmployeeChatMessage } from '../types';
import { useLanguage } from '../utils/LanguageContext';
import { deduplicateProfiles, shouldHideEmailForViewer } from '../utils/userPrivacy';
import { compressImage } from '../utils/imageUtils';
import { dispatchPushForBroadcast } from '../utils/pushNotifications';
import { requestPasswordDeletion } from '../utils/passwordConfirmService';
import { showAppToast, markSaveActionFailure } from '../utils/appToast';
import SaveActionButton from './SaveActionButton';

interface BroadcastModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserProfile;
  userProfiles: UserProfile[];
  clients: Client[];
  onBroadcastSent?: (broadcast: BroadcastRecord) => void;
}

type AudienceType = 'all_employees' | 'all_clients' | 'selected_contacts';
type BroadcastPriority = 'normal' | 'urgent' | 'announcement';

interface ContactItem {
  id: string;
  name: string;
  nameAr?: string;
  email?: string;
  phone?: string;
  category: 'employee' | 'client';
  roleOrBranch?: string;
  avatarColor?: string;
}

export default function BroadcastModal({
  isOpen,
  onClose,
  currentUser,
  userProfiles,
  clients,
  onBroadcastSent
}: BroadcastModalProps) {
  const { language, isRtl } = useLanguage();
  const isAr = language === 'ar';

  const [activeTab, setActiveTab] = useState<'compose' | 'history'>('compose');
  const [audienceType, setAudienceType] = useState<AudienceType>('all_employees');
  const [priority, setPriority] = useState<BroadcastPriority>('announcement');
  
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [attachedImage, setAttachedImage] = useState<string | null>(null);
  
  // Custom contact selection state
  const [contactSearchQuery, setContactSearchQuery] = useState('');
  const [contactCategoryFilter, setContactCategoryFilter] = useState<'all' | 'employees' | 'clients'>('all');
  const [selectedContactIds, setSelectedContactIds] = useState<Set<string>>(new Set());

  // Past broadcast records
  const [broadcastHistory, setBroadcastHistory] = useState<BroadcastRecord[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [sendSuccess, setSendSuccess] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Check if current user has permission to broadcast
  const canBroadcast = useMemo(() => {
    if (!currentUser) return false;
    const role = (currentUser.role || '').toLowerCase();
    const email = (currentUser.email || '').toLowerCase();
    return (
      role === 'owner' ||
      role === 'manager' ||
      role === 'it' ||
      role === 'it_manager' ||
      role === 'admin' ||
      email.includes('itzjustahmed@gmail.com') ||
      email.includes('itsjustahmed@gmail.com') ||
      email === 'it@wingico.com'
    );
  }, [currentUser]);

  // Unified list of all contacts (Employees + Clients)
  const allContacts: ContactItem[] = useMemo(() => {
    const list: ContactItem[] = [];

    // 1. Employees (deduplicated)
    deduplicateProfiles(userProfiles).forEach((emp) => {
      const id = emp.id || emp.email || emp.name;
      list.push({
        id: `emp_${id}`,
        name: emp.name || 'Team Member',
        email: shouldHideEmailForViewer(emp.email, emp.role, currentUser) ? undefined : emp.email,
        phone: (emp as any).phone,
        category: 'employee',
        roleOrBranch: emp.role?.toUpperCase() || 'STAFF',
        avatarColor: emp.avatarColor || 'bg-indigo-600'
      });
    });

    // 2. Clients
    clients.forEach((c) => {
      const id = c.id || c.clientUniqueCode || c.name;
      list.push({
        id: `client_${id}`,
        name: c.name,
        nameAr: c.nameAr,
        email: c.email,
        phone: c.phone,
        category: 'client',
        roleOrBranch: c.location || (isAr ? 'عميل' : 'Client'),
        avatarColor: 'bg-emerald-600'
      });
    });

    return list;
  }, [userProfiles, clients, isAr, currentUser]);

  // Filtered contacts based on search query and category
  const filteredContacts = useMemo(() => {
    return allContacts.filter((contact) => {
      if (contactCategoryFilter === 'employees' && contact.category !== 'employee') return false;
      if (contactCategoryFilter === 'clients' && contact.category !== 'client') return false;

      if (!contactSearchQuery.trim()) return true;
      const q = contactSearchQuery.toLowerCase();
      return (
        contact.name.toLowerCase().includes(q) ||
        (contact.nameAr && contact.nameAr.toLowerCase().includes(q)) ||
        (contact.email && contact.email.toLowerCase().includes(q)) ||
        (contact.phone && contact.phone.includes(q)) ||
        (contact.roleOrBranch && contact.roleOrBranch.toLowerCase().includes(q))
      );
    });
  }, [allContacts, contactCategoryFilter, contactSearchQuery]);

  // Pre-designed templates for quick broadcasting
  const TEMPLATES = [
    {
      id: 'urgent_weather',
      labelEn: '🌧️ Heavy Rain / Weather Warning',
      labelAr: '🌧️ تنبيه طقس وأمطار غزيرة',
      audience: 'all_employees' as AudienceType,
      priority: 'urgent' as BroadcastPriority,
      titleEn: 'Inclement Weather & Route Safety Alert',
      titleAr: 'تنبيه طقس ماطر وإجراءات السلامة في الميدان',
      messageEn: 'Due to ongoing heavy rain and adverse weather conditions, please prioritize safety. Drive at reduced speeds, check vehicle clearance, and report blocked access points immediately to Dispatch.',
      messageAr: 'نظراً لسوء الأحوال الجوية وهطول الأمطار، يرجى من جميع السائقين والفرق الميدانية توخي أقصى درجات الحيطة والالتزام بتعليمات السلامة والإبلاغ الفوري عن أي عوائق في الطرق.',
    },
    {
      id: 'client_holiday',
      labelEn: '🌙 Holiday Operating Hours Notice',
      labelAr: '🌙 مواعيد الخدمة خلال العطلات الرسمية',
      audience: 'all_clients' as AudienceType,
      priority: 'announcement' as BroadcastPriority,
      titleEn: 'Wingi Connect Holiday Working Hours Notice',
      titleAr: 'تنويه مواعيد العمل والزيارات خلال العطلة الرسمية',
      messageEn: 'Dear Valued Clients, our emergency grease trap dispatch units remain operational 24/7. Routine maintenance visits scheduled during the holiday period will proceed according to confirmation.',
      messageAr: 'عملاءنا الكرام، نحيطكم علماً بأن فرق الطوارئ لصيانة مصائد الدهون تعمل على مدار الساعة 24/7 طيلة أيام العطلة، وسيتم الالتزام بالمواعيد المعتمدة مسبقاً.',
    },
    {
      id: 'emergency_audit',
      labelEn: '🚨 Emergency Municipality Inspection Alert',
      labelAr: '🚨 حملة تفتيش بلدي وتدقيق فوري',
      audience: 'all_employees' as AudienceType,
      priority: 'urgent' as BroadcastPriority,
      titleEn: 'Urgent: Municipality Inspection Compliance',
      titleAr: 'عاجل: التزام تام بمعايير التفتيش والرقابة البلدية',
      messageEn: 'All field technicians: Ensure immediate physical digital signature on every service manifest and upload before/after photos with timestamp for municipal compliance.',
      messageAr: 'إلى كافة الفرق الميدانية: التأكيد على توثيق التواقيع الرقمية للعملاء ورفع صور ما قبل وبعد الخدمة فوراً لضمان المطابقة البلدية الكاملة.',
    },
    {
      id: 'invoice_reminder',
      labelEn: '💳 Billing & Statements Update',
      labelAr: '💳 تذكير تسوية الفواتير والمستحقات',
      audience: 'all_clients' as AudienceType,
      priority: 'normal' as BroadcastPriority,
      titleEn: 'Monthly Grease Trap Maintenance Statements Issued',
      titleAr: 'إصدار كشوفات وفواتير الصيانة الدورية للشهر الحالي',
      messageEn: 'Your periodic grease trap maintenance invoices have been uploaded to your client portal. You may review statements, download receipts, or settle online directly.',
      messageAr: 'تم تحديث فواتير وسندات صيانة مصائد الدهون عبر بوابة العميل الخاصة بكم. يمكنكم مراجعة الفواتير وتحميل تقارير المطابقة مباشرة.',
    },
    {
      id: 'general_briefing',
      labelEn: '📢 Management Briefing',
      labelAr: '📢 إحاطة إدارية عامة',
      audience: 'all_employees' as AudienceType,
      priority: 'announcement' as BroadcastPriority,
      titleEn: 'Operational Update from Management',
      titleAr: 'إحاطة وتوجيهات تشغيلية من إدارة العمليات',
      messageEn: 'Please review your assigned routes and customer feedback logs for today. Outstanding trap cleaning records must be closed before 18:00.',
      messageAr: 'يرجى من جميع مسؤولي المسارات متابعة ملاحظات العملاء وإغلاق كافة تقارير الخدمة الميدانية المنفذة اليوم قبل الساعة 18:00.',
    }
  ];

  // Listen to broadcast history
  useEffect(() => {
    if (!isOpen) return;

    setIsLoadingHistory(true);
    const q = query(collection(db, 'broadcasts'), orderBy('timestamp', 'desc'), limit(50));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: BroadcastRecord[] = [];
        snapshot.forEach((doc) => {
          list.push({ id: doc.id, ...(doc.data() as BroadcastRecord) });
        });
        setBroadcastHistory(list);
        setIsLoadingHistory(false);
      },
      (err) => {
        console.warn('Broadcasts history fetch error:', err);
        setIsLoadingHistory(false);
      }
    );

    return () => unsubscribe();
  }, [isOpen]);

  // Photo compression handler
  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 12 * 1024 * 1024) {
      showAppToast(isAr ? 'حجم الصورة كبير جداً، يرجى اختيار صورة أقل من 12MB' : 'Image too large. Please select under 12MB', 'warning');
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const compressed = await compressImage(reader.result as string, 1000, 0.7);
        setAttachedImage(compressed);
      } catch (err) {
        setAttachedImage(reader.result as string);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSelectTemplate = (tpl: typeof TEMPLATES[0]) => {
    setAudienceType(tpl.audience);
    setPriority(tpl.priority);
    setTitle(isAr ? tpl.titleAr : tpl.titleEn);
    setMessage(isAr ? tpl.messageAr : tpl.messageEn);
  };

  const toggleSelectContact = (id: string) => {
    setSelectedContactIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleSelectAllFiltered = () => {
    setSelectedContactIds((prev) => {
      const next = new Set(prev);
      filteredContacts.forEach((c) => next.add(c.id));
      return next;
    });
  };

  const handleDeselectAll = () => {
    setSelectedContactIds(new Set());
  };

  // Play audio chime
  const playBroadcastChime = () => {
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(523.25, ctx.currentTime); // C5
      osc.frequency.exponentialRampToValueAtTime(783.99, ctx.currentTime + 0.15); // G5
      osc.frequency.exponentialRampToValueAtTime(1046.50, ctx.currentTime + 0.3); // C6
      gain.gain.setValueAtTime(0.18, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.45);
    } catch (e) {}
  };

  // Submit Broadcast
  const handleSendBroadcast = async () => {
    setFormError(null);
    if (!title.trim() || !message.trim()) {
      setFormError(isAr ? 'يرجى كتابة عنوان ونص الرسالة للبث' : 'Please provide both a broadcast title and message body.');
      return;
    }

    if (audienceType === 'selected_contacts' && selectedContactIds.size === 0) {
      setFormError(isAr ? 'يرجى اختيار جهة اتصال واحدة على الأقل للبث' : 'Please select at least one contact to broadcast to.');
      return;
    }

    setIsSending(true);

    try {
      const selectedContactsList = allContacts.filter((c) => selectedContactIds.has(c.id));
      const recipientIds = audienceType === 'selected_contacts'
        ? selectedContactsList.map((c) => c.id.replace(/^(emp_|client_)/, ''))
        : [];
      const recipientNames = audienceType === 'selected_contacts'
        ? selectedContactsList.map((c) => c.name)
        : [];

      const recipientTarget =
        audienceType === 'all_employees' ? 'employees' :
        audienceType === 'all_clients' ? 'clients' : 'custom';

      const rawBroadcastRecord: BroadcastRecord = {
        title: title.trim(),
        titleAr: title.trim(),
        message: message.trim(),
        messageAr: message.trim(),
        senderId: currentUser.id || currentUser.email || 'management',
        senderName: currentUser.name || 'Management',
        senderRole: currentUser.role || 'manager',
        audienceType,
        recipientTarget,
        recipientIds,
        recipientNames,
        priority,
        timestamp: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        mediaUrl: attachedImage || undefined,
        status: 'delivered'
      };

      // Prune undefined properties so Firestore addDoc never fails
      const broadcastRecord: BroadcastRecord = JSON.parse(JSON.stringify(rawBroadcastRecord));

      // 1. Save to broadcasts collection
      let savedRecord: BroadcastRecord = { ...broadcastRecord, id: `broad_${Date.now()}` };
      try {
        const docRef = await addDoc(collection(db, 'broadcasts'), broadcastRecord);
        savedRecord = { ...broadcastRecord, id: docRef.id };
      } catch (err) {
        console.warn('Firestore broadcasts save error (using local storage):', err);
      }

      // Update local storage history
      try {
        const cached = localStorage.getItem('wingi_cached_broadcasts');
        const list = cached ? JSON.parse(cached) : [];
        const updated = [savedRecord, ...list.filter((b: any) => b.id !== savedRecord.id)];
        localStorage.setItem('wingi_cached_broadcasts', JSON.stringify(updated));
      } catch (e) {}

      // Dispatch global window event so EmployeeChat & ClientPortal instantly update
      try {
        window.dispatchEvent(new CustomEvent('wingi-new-broadcast', { detail: savedRecord }));
      } catch (e) {}

      // 2. Also inject into chat_messages collection so it appears live in chats immediately
      const rawChatBroadcastMsg: EmployeeChatMessage = {
        channelId: audienceType === 'all_clients' ? 'all_clients' : 'general',
        senderId: currentUser.id || currentUser.email || 'management',
        senderName: `📢 ${currentUser.name} (${currentUser.role?.toUpperCase() || 'MANAGEMENT'})`,
        senderRole: currentUser.role || 'manager',
        senderAvatarColor: 'bg-rose-600',
        content: `**[BROADCAST / إعلان بث رسمي] ${title.trim()}**\n\n${message.trim()}`,
        timestamp: new Date().toISOString(),
        mediaUrl: attachedImage || undefined,
        mediaType: attachedImage ? 'image' : undefined,
        tag: priority === 'urgent' ? 'urgent' : 'info',
        isBroadcast: true,
        broadcastAudience: audienceType,
        broadcastPriority: priority,
        broadcastTitle: title.trim(),
        recipientIds
      };
      const chatBroadcastMsg: EmployeeChatMessage = JSON.parse(JSON.stringify(rawChatBroadcastMsg));

      try {
        await addDoc(collection(db, 'chat_messages'), chatBroadcastMsg);
      } catch (err) {
        console.warn('Firestore chat_messages broadcast save error (stored locally):', err);
        try {
          const cachedMsgs = localStorage.getItem('wingi_cached_chat_messages');
          const msgs = cachedMsgs ? JSON.parse(cachedMsgs) : [];
          localStorage.setItem('wingi_cached_chat_messages', JSON.stringify([...msgs, chatBroadcastMsg]));
        } catch (e) {}
      }

      // 3. Dispatch Background OS-level Device Push Notification (wakes offline devices)
      try {
        await dispatchPushForBroadcast({
          title: title.trim(),
          message: message.trim(),
          priority,
          audienceType,
          recipientIds
        });
      } catch (pushErr) {
        console.warn('Background push dispatch error:', pushErr);
      }

      // Play chime
      playBroadcastChime();

      setIsSending(false);
      setSendSuccess(true);
      showAppToast(isAr ? 'تم إرسال البث بنجاح!' : 'Broadcast transmitted successfully!', 'success');
      setBroadcastHistory((prev) => [savedRecord, ...prev.filter(b => b.id !== savedRecord.id)]);

      if (onBroadcastSent) {
        onBroadcastSent(savedRecord);
      }

      setTimeout(() => {
        setSendSuccess(false);
        setTitle('');
        setMessage('');
        setAttachedImage(null);
        setSelectedContactIds(new Set());
        setActiveTab('history');
      }, 1050);

    } catch (err) {
      console.error('Failed to send broadcast:', err);
      const errMsg = isAr ? 'حدث خطأ أثناء إرسال البث، تم حفظه محلياً' : 'Failed to send broadcast to cloud. Saved locally.';
      setFormError(errMsg);
      showAppToast(errMsg, 'error');
      setIsSending(false);
    }
  };

  // Delete broadcast record (Password Confirmed + Actions History Logged)
  const handleDeleteBroadcast = async (broadcastId?: string) => {
    if (!broadcastId) {
      markSaveActionFailure();
      return false;
    }
    const targetBroadcast = broadcastHistory.find((b) => b.id === broadcastId);
    const confirmed = await requestPasswordDeletion({
      currentUser,
      actionType: 'BROADCAST_DELETE',
      entityType: 'broadcast',
      entityId: broadcastId,
      entityLabel: targetBroadcast?.title || 'Broadcast Announcement',
      changeSummary: `Deleted broadcast announcement "${targetBroadcast?.title || broadcastId}"`,
      beforeSnapshot: targetBroadcast || { id: broadcastId }
    });
    if (!confirmed) {
      markSaveActionFailure();
      return false;
    }

    try {
      await deleteDoc(doc(db, 'broadcasts', broadcastId));
      setBroadcastHistory((prev) => prev.filter((b) => b.id !== broadcastId));
      try {
        const cached = localStorage.getItem('wingi_cached_broadcasts');
        if (cached) {
          const parsed = JSON.parse(cached);
          const filtered = parsed.filter((b: any) => b.id !== broadcastId);
          localStorage.setItem('wingi_cached_broadcasts', JSON.stringify(filtered));
        }
      } catch (_) {}
      window.dispatchEvent(new CustomEvent('wingi-new-broadcast'));
      showAppToast(isAr ? 'تم حذف الإشعار بنجاح.' : 'Broadcast deleted.', 'success');
      return true;
    } catch (err) {
      console.error('Delete broadcast error:', err);
      markSaveActionFailure();
      showAppToast(isAr ? 'تعذر حذف الإشعار.' : 'Failed to delete broadcast.', 'error');
      return false;
    }
  };

  if (!isOpen) return null;

  // Selected contacts breakdown
  const selectedEmployeesCount = Array.from(selectedContactIds).filter(id => id.startsWith('emp_')).length;
  const selectedClientsCount = Array.from(selectedContactIds).filter(id => id.startsWith('client_')).length;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 animate-fade-in overflow-y-auto">
      <div 
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-4xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh] animate-scale-up"
        dir={isRtl ? 'rtl' : 'ltr'}
      >
        {/* Header Bar */}
        <div className="px-5 py-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex items-center justify-between border-b border-indigo-900/40 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-gradient-to-br from-amber-500 to-rose-600 text-slate-950 shadow-lg shadow-rose-900/40">
              <Radio className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-black tracking-tight text-white">
                  {isAr ? 'مركز البث والإرسال الجماعي' : 'Broadcast Transmission Hub'}
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[9px] font-mono font-black uppercase tracking-wider bg-rose-500/20 text-rose-300 border border-rose-500/40">
                  {currentUser.role?.toUpperCase()} VERIFIED
                </span>
              </div>
              <p className="text-[11px] text-slate-400 font-medium">
                {isAr 
                  ? 'بث فوري لجميع الموظفين، أو العملاء، أو جهات اتصال محددة بضغطة زر واحدة'
                  : 'Transmit instant alerts to all staff, clients, or hand-picked contacts'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Tab switch between Compose and History */}
            <div className="bg-slate-800/80 p-1 rounded-xl flex items-center border border-slate-700">
              <button
                type="button"
                onClick={() => setActiveTab('compose')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                  activeTab === 'compose'
                    ? 'bg-indigo-600 text-white shadow-xs font-black'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Megaphone className="w-3.5 h-3.5" />
                <span>{isAr ? 'إنشاء بث' : 'Compose'}</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('history')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                  activeTab === 'history'
                    ? 'bg-indigo-600 text-white shadow-xs font-black'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span>{isAr ? 'السجل' : 'History'}</span>
                {broadcastHistory.length > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full text-[9px] font-mono font-black bg-slate-700 text-indigo-300">
                    {broadcastHistory.length}
                  </span>
                )}
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:text-white bg-slate-800/80 hover:bg-rose-900/40 border border-slate-700 hover:border-rose-700 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
          {!canBroadcast ? (
            <div className="p-8 text-center space-y-3">
              <div className="w-14 h-14 mx-auto rounded-full bg-rose-500/10 flex items-center justify-center text-rose-500">
                <AlertTriangle className="w-7 h-7" />
              </div>
              <h3 className="text-base font-black text-slate-900 dark:text-white">
                {isAr ? 'خاصية البث مقصورة على المالك، المدير ومدير تقنية المعلومات' : 'Broadcast Restricted to Owner, Manager, & IT Manager'}
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                {isAr 
                  ? 'هذه الميزة مخصصة للمديرين والمالك ومدير تقنية المعلومات لإرسال تنبيهات جماعية لكافة الموظفين والعملاء.'
                  : 'Broadcasting company-wide or to all clients requires elevated privileges.'}
              </p>
            </div>
          ) : activeTab === 'history' ? (
            /* Broadcast History View */
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <Clock className="w-4 h-4 text-indigo-500" />
                    <span>{isAr ? 'سجل الرسائل المبثوثة سابقاً' : 'Transmission History & Archive'}</span>
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {isAr ? 'عرض كافة الإعلانات والبلاغات المرسلة وحالة وصولها' : 'Review past alerts, target audiences, and timestamps'}
                  </p>
                </div>
                <span className="text-xs font-mono font-bold text-slate-400">
                  {broadcastHistory.length} {isAr ? 'بث مسجل' : 'Broadcasts'}
                </span>
              </div>

              {isLoadingHistory ? (
                <div className="p-8 text-center text-slate-400 flex flex-col items-center justify-center gap-2">
                  <WingiLoader fullScreen={false} size="xs" />
                  <span className="text-xs">{isAr ? 'جاري تحميل السجل...' : 'Loading history...'}</span>
                </div>
              ) : broadcastHistory.length === 0 ? (
                <div className="p-12 text-center border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
                  <Radio className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-700 mb-2" />
                  <p className="text-xs font-bold text-slate-500">
                    {isAr ? 'لا توجد رسائل مبثوثة بعد' : 'No broadcasts sent yet'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('compose')}
                    className="mt-3 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-black cursor-pointer shadow-md"
                  >
                    {isAr ? 'إرسال أول بث الآن' : 'Create First Broadcast'}
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {broadcastHistory.map((item) => (
                    <div
                      key={item.id}
                      className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 hover:border-indigo-300 dark:hover:border-indigo-800 transition"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1.5 flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider ${
                              item.priority === 'urgent'
                                ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300 border border-rose-300 dark:border-rose-800'
                                : 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-800'
                            }`}>
                              {item.priority === 'urgent' ? '🚨 URGENT' : '📢 ANNOUNCEMENT'}
                            </span>

                            <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center gap-1">
                              {item.audienceType === 'all_employees' && <Users className="w-3 h-3 text-indigo-500" />}
                              {item.audienceType === 'all_clients' && <Building2 className="w-3 h-3 text-emerald-500" />}
                              {item.audienceType === 'selected_contacts' && <UserCheck className="w-3 h-3 text-amber-500" />}
                              <span>
                                {item.audienceType === 'all_employees'
                                  ? (isAr ? 'جميع الموظفين' : 'All Staff')
                                  : item.audienceType === 'all_clients'
                                  ? (isAr ? 'جميع العملاء' : 'All Clients')
                                  : (isAr ? `جهات محددة (${item.recipientNames?.length || item.recipientIds?.length || 0})` : `Selected (${item.recipientNames?.length || 0})`)}
                              </span>
                            </span>

                            <span className="text-[10px] text-slate-400 font-mono">
                              {new Date(item.timestamp).toLocaleString(isAr ? 'ar-AE' : 'en-US')}
                            </span>
                          </div>

                          <h4 className="text-sm font-black text-slate-900 dark:text-white">
                            {item.title}
                          </h4>

                          <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                            {item.message}
                          </p>

                          {item.mediaUrl && (
                            <div className="pt-1">
                              <img 
                                src={item.mediaUrl} 
                                alt="Attachment" 
                                className="w-24 h-16 object-cover rounded-lg border border-slate-300 dark:border-slate-700"
                              />
                            </div>
                          )}

                          <div className="flex items-center gap-2 pt-1 text-[10px] text-slate-400">
                            <span>{isAr ? 'المرسل:' : 'Sender:'}</span>
                            <span className="font-bold text-slate-600 dark:text-slate-300">{item.senderName}</span>
                            <span>•</span>
                            <span className="uppercase font-mono text-[9px] bg-slate-200 dark:bg-slate-700 px-1.5 py-0.2 rounded text-slate-700 dark:text-slate-300 font-bold">
                              {item.senderRole}
                            </span>
                          </div>
                        </div>

                        <SaveActionButton
                          compact
                          onClick={() => handleDeleteBroadcast(item.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl transition cursor-pointer"
                          title={isAr ? 'حذف من السجل' : 'Delete'}
                        >
                          <Trash2 className="w-4 h-4" />
                        </SaveActionButton>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            /* Compose Broadcast Form */
            <div className="space-y-6">
              {formError && (
                <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center gap-2 animate-fade-in">
                  <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}
              {/* Step 1: Target Audience Selection */}
              <div className="space-y-2.5">
                <label className="text-xs font-black uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-indigo-500" />
                    {isAr ? '١. حدد الجمهور المستهدف للبث:' : '1. Target Audience:'}
                  </span>
                  <span className="text-[10px] font-mono text-indigo-600 dark:text-indigo-400 font-bold">
                    {audienceType === 'all_employees' && `${userProfiles.length} ${isAr ? 'موظف' : 'Employees'}`}
                    {audienceType === 'all_clients' && `${clients.length} ${isAr ? 'عميل' : 'Clients'}`}
                    {audienceType === 'selected_contacts' && `${selectedContactIds.size} ${isAr ? 'جهة محددة' : 'Selected'}`}
                  </span>
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {/* Option A: All Employees */}
                  <div
                    onClick={() => setAudienceType('all_employees')}
                    className={`p-3.5 rounded-2xl border-2 transition cursor-pointer relative overflow-hidden flex flex-col justify-between ${
                      audienceType === 'all_employees'
                        ? 'border-indigo-600 bg-indigo-50/80 dark:bg-indigo-950/50 shadow-md ring-2 ring-indigo-500/20'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800/40 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between mb-2">
                      <div className="p-2 rounded-xl bg-indigo-600 text-white shadow-xs">
                        <Users className="w-4 h-4" />
                      </div>
                      {audienceType === 'all_employees' && (
                        <div className="w-5 h-5 rounded-full bg-indigo-600 text-white flex items-center justify-center">
                          <Check className="w-3.5 h-3.5" />
                        </div>
                      )}
                    </div>
                    <div>
                      <h4 className="text-xs font-black text-slate-900 dark:text-white">
                        {isAr ? 'جميع الموظفين' : 'All Employees'}
                      </h4>
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        {isAr ? `بث لكافة طاقم العمل (${userProfiles.length} موظف)` : `Staff company-wide (${userProfiles.length})`}
                      </p>
                    </div>
                  </div>

                  {/* Option B: All Clients */}
                  <div
                    onClick={() => setAudienceType('all_clients')}
                    className={`p-3.5 rounded-2xl border-2 transition cursor-pointer relative overflow-hidden flex flex-col justify-between ${
                      audienceType === 'all_clients'
                        ? 'border-emerald-600 bg-emerald-50/80 dark:bg-emerald-950/50 shadow-md ring-2 ring-emerald-500/20'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800/40 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between mb-2">
                      <div className="p-2 rounded-xl bg-emerald-600 text-white shadow-xs">
                        <Building2 className="w-4 h-4" />
                      </div>
                      {audienceType === 'all_clients' && (
                        <div className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center">
                          <Check className="w-3.5 h-3.5" />
                        </div>
                      )}
                    </div>
                    <div>
                      <h4 className="text-xs font-black text-slate-900 dark:text-white">
                        {isAr ? 'جميع العملاء' : 'All Clients'}
                      </h4>
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        {isAr ? `إرسال لبوابة كافة العملاء (${clients.length} عميل)` : `To client portals (${clients.length})`}
                      </p>
                    </div>
                  </div>

                  {/* Option C: Selected Contacts / Persons */}
                  <div
                    onClick={() => setAudienceType('selected_contacts')}
                    className={`p-3.5 rounded-2xl border-2 transition cursor-pointer relative overflow-hidden flex flex-col justify-between ${
                      audienceType === 'selected_contacts'
                        ? 'border-amber-600 bg-amber-50/80 dark:bg-amber-950/50 shadow-md ring-2 ring-amber-500/20'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800/40 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between mb-2">
                      <div className="p-2 rounded-xl bg-amber-500 text-slate-950 shadow-xs font-black">
                        <UserCheck className="w-4 h-4" />
                      </div>
                      {audienceType === 'selected_contacts' && (
                        <div className="w-5 h-5 rounded-full bg-amber-500 text-slate-950 flex items-center justify-center font-bold">
                          <Check className="w-3.5 h-3.5" />
                        </div>
                      )}
                    </div>
                    <div>
                      <h4 className="text-xs font-black text-slate-900 dark:text-white">
                        {isAr ? 'جهات محددة / مخصصة' : 'Selected Contacts'}
                      </h4>
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        {isAr 
                          ? `تحديد موظفين و/أو عملاء معينين (${selectedContactIds.size} مختار)`
                          : `Hand-pick staff & clients (${selectedContactIds.size} picked)`}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Granular Contact Selection Drawer when 'selected_contacts' is chosen */}
                {audienceType === 'selected_contacts' && (
                  <div className="mt-3 p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-2xl space-y-3 animate-fade-in">
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      {/* Search Bar */}
                      <div className="relative flex-1 min-w-[200px]">
                        <Search className="w-4 h-4 absolute left-3 rtl:right-3 rtl:left-auto top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          value={contactSearchQuery}
                          onChange={(e) => setContactSearchQuery(e.target.value)}
                          placeholder={isAr ? 'بحث بالاسم، الفرع، الدور أو البريد...' : 'Search contacts by name, role, email...'}
                          className="w-full pl-9 rtl:pr-9 pr-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                        />
                      </div>

                      {/* Filter by Category */}
                      <div className="flex items-center gap-1 bg-white dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-700 text-[11px] font-bold">
                        <button
                          type="button"
                          onClick={() => setContactCategoryFilter('all')}
                          className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                            contactCategoryFilter === 'all'
                              ? 'bg-indigo-600 text-white font-black'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                          }`}
                        >
                          {isAr ? 'الكل' : 'All'} ({allContacts.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setContactCategoryFilter('employees')}
                          className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                            contactCategoryFilter === 'employees'
                              ? 'bg-indigo-600 text-white font-black'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                          }`}
                        >
                          {isAr ? 'الموظفين' : 'Employees'} ({userProfiles.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setContactCategoryFilter('clients')}
                          className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                            contactCategoryFilter === 'clients'
                              ? 'bg-emerald-600 text-white font-black'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                          }`}
                        >
                          {isAr ? 'العملاء' : 'Clients'} ({clients.length})
                        </button>
                      </div>

                      {/* Select All / Deselect All */}
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleSelectAllFiltered}
                          className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                        >
                          {isAr ? 'تحديد الكل في البحث' : 'Select All Filtered'}
                        </button>
                        <span className="text-slate-300">|</span>
                        <button
                          type="button"
                          onClick={handleDeselectAll}
                          className="text-[10px] font-bold text-slate-500 hover:text-rose-500 cursor-pointer"
                        >
                          {isAr ? 'إلغاء التحديد' : 'Clear'}
                        </button>
                      </div>
                    </div>

                    {/* Contacts Pick-list Grid */}
                    <div className="max-h-52 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 pr-1">
                      {filteredContacts.map((contact) => {
                        const isSelected = selectedContactIds.has(contact.id);
                        return (
                          <div
                            key={contact.id}
                            onClick={() => toggleSelectContact(contact.id)}
                            className={`p-2 rounded-xl border text-left cursor-pointer transition flex items-center justify-between gap-2 ${
                              isSelected
                                ? 'bg-indigo-50/80 dark:bg-indigo-950/80 border-indigo-400 dark:border-indigo-600 shadow-xs'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <div className={`w-7 h-7 rounded-lg text-white font-black text-[10px] flex items-center justify-center shrink-0 ${contact.avatarColor}`}>
                                {contact.name.charAt(0).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                  {isAr && contact.nameAr ? contact.nameAr : contact.name}
                                </p>
                                <span className={`text-[9px] px-1 py-0.2 rounded font-mono font-bold uppercase ${
                                  contact.category === 'employee' 
                                    ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300' 
                                    : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                                }`}>
                                  {contact.roleOrBranch || contact.category}
                                </span>
                              </div>
                            </div>

                            <div className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 ${
                              isSelected
                                ? 'bg-indigo-600 border-indigo-600 text-white'
                                : 'border-slate-300 dark:border-slate-700'
                            }`}>
                              {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Summary Badge */}
                    <div className="pt-1 flex items-center justify-between text-[11px] text-slate-500">
                      <span>
                        {isAr ? 'الإجمالي المحدد:' : 'Total Selected:'}{' '}
                        <strong className="text-slate-900 dark:text-white">{selectedContactIds.size}</strong>{' '}
                        ({selectedEmployeesCount} {isAr ? 'موظفين' : 'staff'}, {selectedClientsCount} {isAr ? 'عملاء' : 'clients'})
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Step 2: Priority & Category */}
              <div className="space-y-2">
                <label className="text-xs font-black uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                  {isAr ? '٢. درجة الأهمية والتصنيف:' : '2. Priority & Category:'}
                </label>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPriority('announcement')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 border ${
                      priority === 'announcement'
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm font-black'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <Megaphone className="w-3.5 h-3.5 text-amber-300" />
                    <span>{isAr ? '📢 إعلان عام وتوجيه' : '📢 General Announcement'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPriority('urgent')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 border whitespace-nowrap ${
                      priority === 'urgent'
                        ? 'bg-rose-600 text-white border-rose-600 shadow-sm font-black'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-300" />
                    <span>{isAr ? '🚨 تنبيه تشغيلي عاجل' : '🚨 Urgent Operational Alert'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPriority('normal')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 border ${
                      priority === 'normal'
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm font-black'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-200" />
                    <span>{isAr ? 'ℹ️ تحديث دوري عادي' : 'ℹ️ Standard Routine Update'}</span>
                  </button>
                </div>
              </div>

              {/* Step 3: Quick Template Selector */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-black uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    {isAr ? '٣. قوالب جاهزة وسريعة:' : '3. Quick Ready Templates:'}
                  </label>
                  <span className="text-[10px] text-slate-400 font-medium">
                    {isAr ? 'انقر لتعبئة النص فوراً' : 'Click to autofill'}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => handleSelectTemplate(tpl)}
                      className="px-2.5 py-1 rounded-xl text-[11px] font-bold bg-slate-100 hover:bg-indigo-50 dark:bg-slate-800 dark:hover:bg-indigo-950 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 transition cursor-pointer active:scale-95 flex items-center gap-1"
                    >
                      <span>{isAr ? tpl.labelAr : tpl.labelEn}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Step 4: Title & Message Inputs */}
              <div className="space-y-3">
                <label className="text-xs font-black uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                  <Megaphone className="w-3.5 h-3.5 text-indigo-500" />
                  {isAr ? '٤. تفاصيل رسالة البث:' : '4. Broadcast Content:'}
                </label>

                {/* Broadcast Title */}
                <div>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={isAr ? 'عنوان البث (مثال: تنبيه عاجل بشأن تقلبات الطقس وتعديل المسارات)' : 'Broadcast Headline / Subject (e.g. Weather Alert & Route Changes)'}
                    className="w-full px-4 py-2.5 text-sm font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-indigo-500 focus:outline-none placeholder:text-slate-400"
                  />
                </div>

                {/* Broadcast Body */}
                <div className="relative">
                  <textarea
                    rows={4}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder={isAr ? 'اكتب نص الرسالة الجماعية هنا بالتفصيل... سيصل فوراً لجميع المعنيين.' : 'Type your broadcast message here. It will instantly deliver to all targeted recipients.'}
                    className="w-full p-4 text-xs sm:text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-indigo-500 focus:outline-none placeholder:text-slate-400 leading-relaxed resize-none"
                  />
                  <div className="absolute bottom-2.5 right-3 rtl:left-3 rtl:right-auto text-[10px] font-mono text-slate-400">
                    {message.length} {isAr ? 'حرف' : 'chars'}
                  </div>
                </div>

                {/* Optional Photo Attachment */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handlePhotoSelect}
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:border-indigo-500 text-xs font-bold text-slate-700 dark:text-slate-300 transition cursor-pointer flex items-center gap-1.5"
                    >
                      <ImageIcon className="w-3.5 h-3.5 text-indigo-500" />
                      <span>{isAr ? 'إرفاق صورة توضيحية' : 'Attach Photo'}</span>
                    </button>

                    {attachedImage && (
                      <div className="flex items-center gap-1.5 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 px-2 py-1 rounded-xl">
                        <img src={attachedImage} alt="Attachment" className="w-6 h-6 object-cover rounded-md" />
                        <span className="text-[10px] text-indigo-700 dark:text-indigo-300 font-bold">{isAr ? 'مرفق جاهز' : 'Image ready'}</span>
                        <button
                          type="button"
                          onClick={() => setAttachedImage(null)}
                          className="text-slate-400 hover:text-rose-500 ml-1 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>

                  <span className="text-[10px] text-slate-400">
                    {isAr ? 'يتم حفظ البث في سجل النظام وإرساله عبر الإشعارات الفورية' : 'Saved to system log and triggered via push notifications'}
                  </span>
                </div>
              </div>

              {/* Step 5: Broadcast Preview Banner */}
              {title.trim() && message.trim() && (
                <div className="p-4 bg-gradient-to-r from-indigo-950 to-slate-900 text-white rounded-2xl border border-indigo-800/60 shadow-lg space-y-2 animate-fade-in">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Radio className="w-4 h-4 text-amber-400" />
                      <span className="text-[10px] font-black uppercase tracking-wider text-amber-300 font-mono">
                        {isAr ? 'معاينة البث المباشر كما سيظهر للمستلمين:' : 'Live Broadcast Preview (Recipient View):'}
                      </span>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[9px] font-mono font-black uppercase bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                      {priority.toUpperCase()}
                    </span>
                  </div>

                  <div>
                    <h4 className="text-sm font-black text-white">{title}</h4>
                    <p className="text-xs text-slate-300 mt-1 leading-relaxed">{message}</p>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-800 text-[10px] text-slate-400">
                    <span>
                      {isAr ? 'المرسل:' : 'From:'} <strong>{currentUser.name}</strong> ({currentUser.role?.toUpperCase()})
                    </span>
                    <span>
                      {audienceType === 'all_employees' && (isAr ? 'إلى: جميع موظفي الشركة' : 'To: All Employees')}
                      {audienceType === 'all_clients' && (isAr ? 'إلى: جميع عملاء البوابة' : 'To: All Portal Clients')}
                      {audienceType === 'selected_contacts' && (isAr ? `إلى: ${selectedContactIds.size} جهات اتصال محددة` : `To: ${selectedContactIds.size} Selected Contacts`)}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        {canBroadcast && activeTab === 'compose' && (
          <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-950/80 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
            <div className="text-[11px] text-slate-500">
              {audienceType === 'selected_contacts' ? (
                <span>
                  {isAr ? 'المستلمون:' : 'Target:'}{' '}
                  <strong className="text-slate-900 dark:text-white">{selectedContactIds.size}</strong>{' '}
                  {isAr ? 'جهات اتصال' : 'contacts'}
                </span>
              ) : audienceType === 'all_employees' ? (
                <span>
                  {isAr ? 'المستلمون:' : 'Target:'}{' '}
                  <strong className="text-slate-900 dark:text-white">{userProfiles.length}</strong>{' '}
                  {isAr ? 'موظفاً' : 'employees'}
                </span>
              ) : (
                <span>
                  {isAr ? 'المستلمون:' : 'Target:'}{' '}
                  <strong className="text-slate-900 dark:text-white">{clients.length}</strong>{' '}
                  {isAr ? 'عميلاً' : 'clients'}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>

              <SaveActionButton
                type="button"
                isLoading={isSending}
                hasError={Boolean(formError)}
                disabled={sendSuccess || !title.trim() || !message.trim()}
                isAr={isAr}
                savingText={isAr ? 'جاري البث الفوري...' : 'Transmitting Broadcast...'}
                savedText={isAr ? 'تم البث بنجاح!' : 'Broadcast Sent'}
                onClick={handleSendBroadcast}
                className="px-5 py-2.5 rounded-2xl text-xs font-black uppercase tracking-wider shadow-lg flex items-center gap-2 cursor-pointer transition active:scale-95 bg-gradient-to-r from-amber-500 via-rose-600 to-indigo-600 hover:from-amber-400 hover:to-indigo-500 text-white shadow-indigo-600/30"
              >
                <Radio className="w-4 h-4 text-amber-200" />
                <span>{isAr ? 'إرسال البث الآن' : 'Broadcast Now'}</span>
              </SaveActionButton>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
