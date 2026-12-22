import React, { useState, useEffect, useRef } from 'react';
import { db, collection, onSnapshot, query, orderBy, limit } from '../firebase';
import { ServiceRequest, ClientReport, BillingRecord, UserProfile, PendingSignup } from '../types';
import { Bell, Wrench, Calendar, MapPin, ChevronRight, Plus, AlertOctagon, Radio, CreditCard, ShieldAlert, MessageSquare, UserPlus } from 'lucide-react';
import { isOwnerOrIT, maskEmailForViewer } from '../utils/userPrivacy';
import { formatDateDDMMYYYY } from '../utils/dateFormat';
import { canViewFinancials } from '../utils/roleUtils';
import { showBackgroundNotification } from '../utils/pushNotifications';

interface ServiceNotificationBellProps {
  onOpenRequestsTab: () => void;
  onOpenServiceRequestModal: () => void;
  onOpenMessages?: () => void;
  onNavigateTab?: (tab: string) => void;
  onOpenDevicePushModal?: () => void;
  language: 'en' | 'ar';
  currentUser?: UserProfile;
  billingRecords?: BillingRecord[];
}

export interface EmployeeNotificationItem {
  id: string;
  category: 'request' | 'incident' | 'broadcast' | 'billing' | 'message' | 'clearance';
  title: string;
  titleAr: string;
  subtitle: string;
  subtitleAr: string;
  timestamp: string;
  priority?: 'emergency' | 'urgent' | 'normal';
  targetTab?: string;
  targetItSubTab?: string;
  isUnread?: boolean;
}

export default function ServiceNotificationBell({
  onOpenRequestsTab,
  onOpenServiceRequestModal,
  onOpenMessages,
  onNavigateTab,
  onOpenDevicePushModal,
  language,
  currentUser,
  billingRecords
}: ServiceNotificationBellProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState<'all' | 'clearance' | 'request' | 'incident' | 'broadcast' | 'billing' | 'message'>('all');
  const canReviewClearances = isOwnerOrIT(currentUser);
  const canSeeMoney = canViewFinancials(currentUser?.role);
  
  const [requests, setRequests] = useState<ServiceRequest[]>([]);
  const [reports, setReports] = useState<ClientReport[]>([]);
  const [broadcasts, setBroadcasts] = useState<any[]>([]);
  const [localBillingAlerts, setLocalBillingAlerts] = useState<BillingRecord[]>([]);
  const [chatMessages, setChatMessages] = useState<any[]>([]);
  const [pendingSignups, setPendingSignups] = useState<PendingSignup[]>([]);
  const billingAlerts = billingRecords ?? localBillingAlerts;

  const dropdownRef = useRef<HTMLDivElement>(null);
  const seenAlertIdsRef = useRef<Set<string>>(new Set());
  const initializedSourcesRef = useRef<Set<string>>(new Set());

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Real-time bounded listeners across notification collections (reusing App billingRecords when passed)
  useEffect(() => {
    const notifyNewItems = (
      source: string,
      entries: Array<{ id: string; title: string; body: string; url: string }>
    ) => {
      if (!initializedSourcesRef.current.has(source)) {
        entries.forEach((e) => seenAlertIdsRef.current.add(e.id));
        initializedSourcesRef.current.add(source);
        return;
      }
      entries.forEach((e) => {
        if (seenAlertIdsRef.current.has(e.id)) return;
        seenAlertIdsRef.current.add(e.id);
        void showBackgroundNotification({
          title: e.title,
          body: e.body,
          tag: e.id,
          url: e.url,
        });
      });
    };

    // 1. Service Requests (bounded latest 100)
    const unsubReq = onSnapshot(query(collection(db, 'service_requests'), limit(100)), (snapshot) => {
      const list: ServiceRequest[] = [];
      snapshot.forEach((docSnap) => {
        list.push({ id: docSnap.id, ...docSnap.data() } as ServiceRequest);
      });
      list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setRequests(list);
      notifyNewItems(
        'requests',
        list
          .filter((r) => r.status === 'pending' && r.id)
          .map((r) => ({
            id: `req_${r.id}`,
            title: language === 'ar' ? `طلب خدمة جديد: ${r.clientName}` : `New Service Request: ${r.clientName}`,
            body: r.serviceType || (language === 'ar' ? 'طلب جديد بانتظار الجدولة' : 'Pending scheduling'),
            url: '/?tab=route_schedule_ops',
          }))
      );
    }, (err) => console.warn('service_requests notification error:', err));

    // 2. Incident Reports (bounded latest 100)
    const unsubRep = onSnapshot(query(collection(db, 'client_reports'), limit(100)), (snapshot) => {
      const list: ClientReport[] = [];
      snapshot.forEach((docSnap) => {
        list.push({ id: docSnap.id, ...docSnap.data() } as ClientReport);
      });
      list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setReports(list);
      notifyNewItems(
        'reports',
        list
          .filter((rep) => rep.status === 'open' && rep.id)
          .map((rep) => ({
            id: `rep_${rep.id}`,
            title: language === 'ar' ? `بلاغ طوارئ: ${rep.clientName}` : `Incident: ${rep.clientName}`,
            body: ((rep as any).details || rep.description || 'New incident report').slice(0, 140),
            url: '/?tab=contracts',
          }))
      );
    }, (err) => console.warn('client_reports notification error:', err));

    // 3. Broadcasts (bounded latest 50)
    const unsubBroad = onSnapshot(query(collection(db, 'broadcasts'), limit(50)), (snapshot) => {
      const list: any[] = [];
      snapshot.forEach((docSnap) => {
        list.push({ id: docSnap.id, ...docSnap.data() });
      });
      list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      setBroadcasts(list);
      notifyNewItems(
        'broadcasts',
        list
          .filter((b) => b.id)
          .map((b) => ({
            id: `broad_${b.id}`,
            title: (language === 'ar' ? b.titleAr || b.title : b.title) || 'Wingi Connect Announcement',
            body: ((language === 'ar' ? b.messageAr || b.message : b.message) || 'New operational broadcast').slice(0, 140),
            url: '/?tab=messages',
          }))
      );
    }, (err) => console.warn('broadcasts notification error:', err));

    // 4. Billing Records (skip duplicate subscription when App passes billingRecords or when user cannot view financials)
    let unsubBill = () => {};
    if (billingRecords === undefined && canSeeMoney) {
      unsubBill = onSnapshot(query(collection(db, 'billing_records'), limit(500)), (snapshot) => {
        const list: BillingRecord[] = [];
        snapshot.forEach((docSnap) => {
          list.push({ id: docSnap.id, ...docSnap.data() } as BillingRecord);
        });
        setLocalBillingAlerts(list);
        notifyNewItems(
          'billing',
          list
            .filter((b) => b.id && ((b.status as string) === 'overdue' || (b.status === 'unpaid' && b.amountDue > 5000)))
            .map((b) => ({
              id: `bill_${b.id}`,
              title: language === 'ar' ? 'تنبيه فاتورة متأخرة' : 'Overdue Invoice Alert',
              body: `AED ${b.amountDue} due`,
              url: '/?tab=accounting',
            }))
        );
      }, (err) => console.warn('billing_records notification error:', err));
    } else if (!canSeeMoney) {
      setLocalBillingAlerts([]);
    }

    // 5. Chat Messages (bounded latest 150 messages instead of full history)
    const viewerId = currentUser?.id || currentUser?.email || '';
    const unsubMsg = onSnapshot(query(collection(db, 'chat_messages'), orderBy('timestamp', 'desc'), limit(150)), (snapshot) => {
      const list: any[] = [];
      snapshot.forEach((docSnap) => {
        list.push({ id: docSnap.id, ...docSnap.data() });
      });
      list.sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
      setChatMessages(list);
      notifyNewItems(
        'messages',
        list
          .filter((m) => {
            if (!m.id) return false;
            if (m.senderId === viewerId || (currentUser?.email && m.senderId === currentUser.email)) return false;
            if (m.recipientId && m.recipientId !== viewerId && m.recipientId !== currentUser?.email) return false;
            return true;
          })
          .map((m) => ({
            id: `msg_${m.id}`,
            title: m.senderName || (language === 'ar' ? 'رسالة جديدة' : 'New Message'),
            body: (m.content || (m.mediaUrl ? 'Photo attachment' : 'New message')).slice(0, 140),
            url: '/?tab=messages',
          }))
      );
    }, (err) => console.warn('chat_messages notification error:', err));

    // 6. Pending Account Clearance Registrations (Owner & IT only)
    let unsubSignups = () => {};
    if (canReviewClearances) {
      unsubSignups = onSnapshot(query(collection(db, 'pending_signups'), limit(100)), (snapshot) => {
        const list: PendingSignup[] = [];
        snapshot.forEach((docSnap) => {
          list.push({ id: docSnap.id, ...docSnap.data() } as PendingSignup);
        });
        list.sort((a, b) => (b.requestedAt || '').localeCompare(a.requestedAt || ''));
        setPendingSignups(list);
        notifyNewItems(
          'clearances',
          list
            .filter((s) => s.id && (!s.status || s.status === 'pending'))
            .map((s) => ({
              id: `clearance_${s.id}`,
              title: language === 'ar' ? `طلب تصريح حساب جديد: ${s.name}` : `New Account Clearance: ${s.name}`,
              body: `Role: ${(s.role || 'Staff').toUpperCase()}`,
              url: '/?tab=it_desk',
            }))
        );
      }, (err) => console.warn('pending_signups notification error:', err));
    } else {
      setPendingSignups([]);
    }

    return () => {
      unsubReq();
      unsubRep();
      unsubBroad();
      unsubBill();
      unsubMsg();
      unsubSignups();
    };
  }, [canReviewClearances, canSeeMoney, billingRecords !== undefined, currentUser?.id, currentUser?.email, language]);

  // Reset billing filter if user cannot view financials
  useEffect(() => {
    if (!canSeeMoney && activeCategory === 'billing') {
      setActiveCategory('all');
    }
  }, [canSeeMoney, activeCategory]);

  // Filter items
  const pendingClearances = canReviewClearances
    ? pendingSignups.filter(s => !s.status || s.status === 'pending')
    : [];
  const pendingRequests = requests.filter(r => r.status === 'pending');
  const openReports = reports.filter(r => r.status === 'open');
  const overdueBills = canSeeMoney
    ? billingAlerts.filter(b => (b.status as string) === 'overdue' || (b.status === 'unpaid' && b.amountDue > 5000))
    : [];

  // Compute unread messages
  const lastReadChat = typeof window !== 'undefined' ? (localStorage.getItem('wingi_last_read_messages') || '') : '';
  const currentUserId = currentUser?.id || currentUser?.email || '';
  const relevantMessages = chatMessages.filter(m => {
    // Exclude own messages
    if (m.senderId === currentUserId || (currentUser?.email && m.senderId === currentUser.email)) return false;
    // Direct message check
    if (m.recipientId && m.recipientId !== currentUserId && m.recipientId !== currentUser?.email) return false;
    return true;
  });

  const unreadMessages = relevantMessages.filter(m => {
    if (!lastReadChat) return true;
    return (m.timestamp || '') > lastReadChat;
  });

  const totalUrgentCount =
    pendingClearances.length +
    pendingRequests.length +
    openReports.length +
    overdueBills.length +
    unreadMessages.length;

  // Build combined notification items list
  const combinedItems: EmployeeNotificationItem[] = [
    // New Account Clearance Registrations (Owner & IT)
    ...pendingClearances.map(s => ({
      id: `clearance_${s.id}`,
      category: 'clearance' as const,
      title: `New Account Clearance: ${s.name}`,
      titleAr: `طلب تصريح حساب جديد: ${s.name}`,
      subtitle: `Role: ${(s.role || 'Staff').toUpperCase()} • ${maskEmailForViewer(s.email, s.role, currentUser)}`,
      subtitleAr: `الدور المطلوب: ${(s.role || 'Staff').toUpperCase()} • ${maskEmailForViewer(s.email, s.role, currentUser, true)}`,
      timestamp: s.requestedAt
        ? new Date(s.requestedAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
        : 'Pending',
      priority: 'urgent' as const,
      targetTab: 'it_desk',
      targetItSubTab: 'pending',
      isUnread: true
    })),
    // Unread and recent team messages
    ...relevantMessages.slice(0, 10).map(m => ({
      id: `msg_${m.id}`,
      category: 'message' as const,
      title: `${m.senderName || 'Team Member'}${m.channelId ? ` (#${m.channelId.replace('dm_', 'DM: ')})` : ''}`,
      titleAr: `${m.senderName || 'عضو الفريق'}${m.channelId ? ` (#${m.channelId.replace('dm_', 'خاص: ')})` : ''}`,
      subtitle: m.content || (m.mediaUrl ? 'Photo attachment' : 'New message'),
      subtitleAr: m.content || (m.mediaUrl ? 'صورة مرفقة' : 'رسالة جديدة'),
      timestamp: m.timestamp ? new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Recent',
      priority: m.tag === 'urgent' ? ('emergency' as const) : ('normal' as const),
      targetTab: 'messages',
      isUnread: !lastReadChat || (m.timestamp || '') > lastReadChat
    })),
    ...pendingRequests.map(r => ({
      id: `req_${r.id}`,
      category: 'request' as const,
      title: `${r.clientName} - ${r.serviceType}`,
      titleAr: `${r.clientName} - ${r.serviceType}`,
      subtitle: `Preferred: ${formatDateDDMMYYYY(r.preferredDate, r.preferredDate || 'Flexible')} • Priority: ${r.priority}`,
      subtitleAr: `الموعد المطلوب: ${formatDateDDMMYYYY(r.preferredDate, r.preferredDate || 'مرن')} • الأولوية: ${r.priority}`,
      timestamp: r.createdAt || 'Recent',
      priority: r.priority as any,
      targetTab: 'route_schedule_ops'
    })),
    ...openReports.map(rep => ({
      id: `rep_${rep.id}`,
      category: 'incident' as const,
      title: `Incident: ${rep.clientName}`,
      titleAr: `بلاغ طوارئ: ${rep.clientName}`,
      subtitle: `${(rep as any).category || (rep as any).issueType || 'Issue'} - ${((rep as any).details || rep.description || '').substring(0, 40)}...`,
      subtitleAr: `${(rep as any).category || (rep as any).issueType || 'مشكلة'} - ${((rep as any).details || rep.description || '').substring(0, 40)}...`,
      timestamp: rep.createdAt || 'Open',
      priority: rep.severity === 'critical' ? ('emergency' as const) : ('urgent' as const),
      targetTab: 'contracts'
    })),
    ...broadcasts.map(b => ({
      id: `broad_${b.id}`,
      category: 'broadcast' as const,
      title: b.title || 'System Broadcast',
      titleAr: b.titleAr || b.title || 'تنبيه نظام عام',
      subtitle: b.message || 'Operational broadcast',
      subtitleAr: b.messageAr || b.message || 'إعلان تشغيلي',
      timestamp: b.timestamp || 'Active',
      priority: 'normal' as const,
      targetTab: 'messages'
    })),
    ...overdueBills.map(b => ({
      id: `bill_${b.id}`,
      category: 'billing' as const,
      title: `Overdue Invoice #${(b as any).invoiceNumber || (b as any).invoiceNo || (b.id || '').substring(0, 6)}`,
      titleAr: `فاتورة متأخرة #${(b as any).invoiceNumber || (b as any).invoiceNo || (b.id || '').substring(0, 6)}`,
      subtitle: `AED ${b.amountDue} due from client`,
      subtitleAr: `مبلغ ${b.amountDue} د.إ مستحق من العميل`,
      timestamp: b.dueDate || 'Overdue',
      priority: 'urgent' as const,
      targetTab: 'accounting'
    }))
  ];

  const filteredItems = combinedItems.filter(item => {
    if (activeCategory === 'all') return true;
    return item.category === activeCategory;
  });

  return (
    <div className="relative inline-block" ref={dropdownRef}>
      {/* Bell Button */}
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className={`relative min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 p-2 rounded-xl transition cursor-pointer flex items-center justify-center border shadow-xs active:scale-95 ${
          isOpen
            ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300'
            : totalUrgentCount > 0
            ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300'
            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
        }`}
        title={language === 'ar' ? 'مركز التنبيهات والإشعارات الشامل' : 'Comprehensive Operations Notification Hub'}
      >
        <Bell className={`w-4 h-4 ${totalUrgentCount > 0 ? 'text-amber-600 dark:text-amber-400' : ''}`} />
        
        {totalUrgentCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 bg-rose-600 text-white text-[9px] font-black font-mono tabular-nums w-4.5 h-4.5 rounded-full flex items-center justify-center border-2 border-white dark:border-slate-900 shadow-sm">
            {totalUrgentCount > 9 ? '9+' : totalUrgentCount}
          </span>
        )}
      </button>

      {/* Floating Dropdown */}
      {isOpen && (
        <>
          {/* Mobile Backdrop Overlay */}
          <div
            className="fixed inset-0 z-[140] bg-slate-950/40 backdrop-blur-[1px] sm:hidden"
            onClick={() => setIsOpen(false)}
          />

          <div className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 top-16 sm:top-full mt-2 w-auto sm:w-96 max-w-[calc(100vw-1.5rem)] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl z-[150] overflow-hidden animate-fade-in text-left">
            
            {/* Header */}
            <div className="bg-slate-900 dark:bg-slate-950 p-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-amber-500 text-slate-950 rounded-xl font-bold">
                  <Bell className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs font-black uppercase tracking-wider text-white">
                    {language === 'ar' ? 'إشعارات العمليات المباشرة' : 'Operations Notification Hub'}
                  </h4>
                  <span className="text-[9.5px] font-mono text-amber-300 font-bold">
                    {totalUrgentCount} {language === 'ar' ? 'تنبيهات طارئة تتطلب إجراء' : 'Urgent alerts requiring action'}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  onOpenServiceRequestModal();
                }}
                className="p-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1 transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{language === 'ar' ? 'طلب' : 'New'}</span>
              </button>
            </div>

            {/* Category Filter Pills */}
            <div className="p-2 bg-slate-100 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center gap-1 overflow-x-auto scrollbar-none">
              {[
                { id: 'all', labelEn: 'All Alerts', labelAr: 'الكل', count: combinedItems.length },
                ...(canReviewClearances
                  ? [{ id: 'clearance', labelEn: 'Clearance', labelAr: 'تصاريح الحسابات', count: pendingClearances.length }]
                  : []),
                { id: 'message', labelEn: 'Messages', labelAr: 'الرسائل', count: unreadMessages.length },
                { id: 'request', labelEn: 'Requests', labelAr: 'الطلبات', count: pendingRequests.length },
                { id: 'incident', labelEn: 'Incidents', labelAr: 'البلاغات', count: openReports.length },
                ...(canSeeMoney
                  ? [{ id: 'billing', labelEn: 'Billing', labelAr: 'الفوترة', count: overdueBills.length }]
                  : []),
                { id: 'broadcast', labelEn: 'Broadcasts', labelAr: 'الإعلانات', count: broadcasts.length }
              ].map(cat => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveCategory(cat.id as any)}
                  className={`px-2.5 py-1 rounded-xl text-[10px] font-bold whitespace-nowrap cursor-pointer transition flex items-center gap-1 ${
                    activeCategory === cat.id
                      ? 'bg-amber-500 text-slate-950 font-black shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                  }`}
                >
                  <span>{language === 'ar' ? cat.labelAr : cat.labelEn}</span>
                  {cat.count > 0 && (
                    <span className={`text-[8.5px] px-1.5 py-0.2 rounded-full font-mono ${
                      activeCategory === cat.id ? 'bg-slate-950 text-white' : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}>
                      {cat.count}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {/* List of Notification Items */}
            <div className="max-h-[45vh] sm:max-h-84 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {filteredItems.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  {language === 'ar' ? 'لا يوجد إشعارات في هذا التصنيف' : 'No notifications in this category.'}
                </div>
              ) : (
                filteredItems.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => {
                      setIsOpen(false);
                      if (item.category === 'message') {
                        if (onOpenMessages) {
                          onOpenMessages();
                        } else if (onNavigateTab) {
                          onNavigateTab('messages');
                        }
                      } else if (onNavigateTab && item.targetTab) {
                        onNavigateTab(item.targetTab);
                        if (item.targetItSubTab) {
                          setTimeout(() => {
                            window.dispatchEvent(
                              new CustomEvent('wingi_open_it_subtab', { detail: item.targetItSubTab })
                            );
                          }, 50);
                        }
                      } else {
                        onOpenRequestsTab();
                      }
                    }}
                    className={`p-3.5 transition hover:bg-slate-50 dark:hover:bg-slate-800/60 text-xs space-y-1.5 cursor-pointer ${
                      item.priority === 'emergency' ? 'bg-rose-50/50 dark:bg-rose-950/20' :
                      item.priority === 'urgent' ? 'bg-amber-50/40 dark:bg-amber-950/20' : 
                      item.isUnread ? 'bg-indigo-50/40 dark:bg-indigo-950/20 font-semibold' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 truncate max-w-[210px]">
                        {item.category === 'clearance' && <UserPlus className="w-3.5 h-3.5 text-purple-600 shrink-0" />}
                        {item.category === 'message' && <MessageSquare className="w-3.5 h-3.5 text-indigo-600 shrink-0" />}
                        {item.category === 'request' && <Wrench className="w-3.5 h-3.5 text-amber-600 shrink-0" />}
                        {item.category === 'incident' && <AlertOctagon className="w-3.5 h-3.5 text-rose-600 shrink-0" />}
                        {item.category === 'billing' && <CreditCard className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                        {item.category === 'broadcast' && <Radio className="w-3.5 h-3.5 text-indigo-600 shrink-0" />}
                        
                        <span className="font-extrabold text-slate-900 dark:text-white truncate">
                          {language === 'ar' ? item.titleAr : item.title}
                        </span>
                      </div>

                      <span className={`text-[8.5px] font-mono font-black uppercase px-2 py-0.5 rounded-full border ${
                        item.priority === 'emergency'
                          ? 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950 dark:text-rose-300'
                          : item.priority === 'urgent'
                          ? 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950 dark:text-amber-300'
                          : item.category === 'message'
                          ? 'bg-indigo-100 text-indigo-800 border-indigo-300 dark:bg-indigo-950 dark:text-indigo-300'
                          : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400'
                      }`}>
                        {item.category === 'clearance'
                          ? (language === 'ar' ? 'تصريح' : 'clearance')
                          : item.category === 'message'
                          ? (language === 'ar' ? 'رسالة' : 'message')
                          : item.category}
                      </span>
                    </div>

                    <p className="text-[11px] text-slate-600 dark:text-slate-300 font-medium truncate">
                      {language === 'ar' ? item.subtitleAr : item.subtitle}
                    </p>

                    <div className="flex items-center justify-between text-[9.5px] font-mono text-slate-400">
                      <span>{item.timestamp}</span>
                      <span className="text-indigo-600 dark:text-indigo-400 font-bold flex items-center gap-0.5">
                        <span>{language === 'ar' ? 'فتح' : 'View'}</span>
                        <ChevronRight className="w-3 h-3" />
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Footer Link */}
            <div className="p-3 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 text-center">
              {activeCategory === 'message' ? (
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    if (onOpenMessages) onOpenMessages();
                    else if (onNavigateTab) onNavigateTab('messages');
                  }}
                  className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer flex items-center justify-center gap-1.5 shadow-xs"
                >
                  <MessageSquare className="w-4 h-4 text-white" />
                  <span>{language === 'ar' ? 'فتح نافذة الرسائل' : 'Open Messages Window'}</span>
                  <ChevronRight className="w-4 h-4 text-amber-300" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    onOpenRequestsTab();
                  }}
                  className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer flex items-center justify-center gap-1.5 shadow-xs"
                >
                  <span>{language === 'ar' ? 'فتح نافذة الجدولة والطلبات' : 'Open Route & Schedule Operations'}</span>
                  <ChevronRight className="w-4 h-4 text-amber-300" />
                </button>
              )}
            </div>

          </div>
        </>
      )}
    </div>
  );
}
