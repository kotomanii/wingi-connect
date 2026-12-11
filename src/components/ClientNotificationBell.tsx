import React, { useState, useEffect, useRef } from 'react';
import { db, collection, onSnapshot, query, where, limit } from '../firebase';
import { Bell, Truck, FileCheck, CreditCard, Radio, AlertTriangle, CheckCircle2, ChevronRight, Check, MessageSquare, X } from 'lucide-react';
import { Client, ServiceLog, BillingRecord } from '../types';
import { compareServiceLogsByDateDesc, getEffectiveServiceLogDate } from '../utils/serviceLogUtils';
import { formatDateDDMMYYYY } from '../utils/dateFormat';

interface ClientNotificationBellProps {
  client: Client;
  language: 'en' | 'ar';
  onNavigateTab: (tab: any) => void;
  onOpenDevicePushModal?: () => void;
  serviceLogs?: ServiceLog[];
  billingRecords?: BillingRecord[];
}

export interface NotificationItem {
  id: string;
  type: 'dispatch' | 'certificate' | 'billing' | 'broadcast' | 'reschedule' | 'report' | 'message';
  title: string;
  titleAr: string;
  message: string;
  messageAr: string;
  timestamp: string;
  targetTab: 'services' | 'billing' | 'report' | 'request' | 'messages' | 'overview';
  severity?: 'normal' | 'urgent' | 'success';
}

export default function ClientNotificationBell({
  client,
  language,
  onNavigateTab,
  onOpenDevicePushModal,
  serviceLogs,
  billingRecords,
}: ClientNotificationBellProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [reqNotifs, setReqNotifs] = useState<NotificationItem[]>([]);
  const [logNotifs, setLogNotifs] = useState<NotificationItem[]>([]);
  const [billNotifs, setBillNotifs] = useState<NotificationItem[]>([]);
  const [broadNotifs, setBroadNotifs] = useState<NotificationItem[]>([]);
  const [chatChannelNotifs, setChatChannelNotifs] = useState<NotificationItem[]>([]);
  const [chatDirectNotifs, setChatDirectNotifs] = useState<NotificationItem[]>([]);
  const [readIds, setReadIds] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem(`wingi_client_read_notifs_${client.id}`);
      return saved ? new Set(JSON.parse(saved)) : new Set();
    } catch (e) {
      return new Set();
    }
  });

  const dropdownRef = useRef<HTMLDivElement>(null);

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

  // Build service log & certificate notifications directly from scoped prop when provided
  useEffect(() => {
    if (!client?.id || serviceLogs === undefined) return;
    const list: NotificationItem[] = [];
    const sorted = [...serviceLogs].sort(compareServiceLogsByDateDesc);
    sorted.slice(0, 40).forEach((data) => {
      if (!data?.id) return;
      const rawServiceDate = getEffectiveServiceLogDate(data) || data.originalDate || '';
      const formattedServiceDate = formatDateDDMMYYYY(rawServiceDate, '');
      list.push({
        id: `log_${data.id}`,
        type: 'certificate',
        title: 'Compliance Certificate & Service Completed',
        titleAr: 'شهادة المطابقة واكتمال الخدمة جاهزة',
        message: `Service report signed for ${formattedServiceDate || 'recent visit'}. Official municipality certificate ready for download.`,
        messageAr: `تم اعتماد تقرير الخدمة وتوفير شهادة المطابقة الرسمية المعتمدة للتحميل.`,
        timestamp: formattedServiceDate || (data.signedAt || 'Recent'),
        targetTab: 'services',
        severity: 'success',
      });
    });
    setLogNotifs(list);
  }, [client?.id, serviceLogs]);

  // Build billing notifications directly from scoped prop when provided
  useEffect(() => {
    if (!client?.id || billingRecords === undefined) return;
    const list: NotificationItem[] = [];
    billingRecords.forEach((data) => {
      if (!data?.id) return;
      if (data.status === 'unpaid' || data.status === 'late' || (data as any).status === 'overdue') {
        list.push({
          id: `bill_${data.id}_${data.status}`,
          type: 'billing',
          title: 'Invoice Due Alert',
          titleAr: 'تنبيه استحقاق فاتورة',
          message: `Invoice #${(data as any).invoiceNumber || data.id.substring(0, 6)} for AED ${data.amountDue || 0} requires settlement.`,
          messageAr: `الفاتورة رقم #${(data as any).invoiceNumber || data.id.substring(0, 6)} بمبلغ ${data.amountDue || 0} د.إ بانتظار السداد.`,
          timestamp: data.dueDate || 'Pending',
          targetTab: 'billing',
          severity: 'urgent',
        });
      }
    });
    setBillNotifs(list);
  }, [client?.id, billingRecords]);

  // Sync real-time client notifications strictly scoped to this client (no full-collection scans)
  useEffect(() => {
    if (!client || !client.id) return;

    // 1. Service Requests & Dispatches scoped by clientId
    const reqQuery = query(
      collection(db, 'service_requests'),
      where('clientId', '==', client.id),
      limit(50)
    );
    const unsubRequests = onSnapshot(reqQuery, (snapshot) => {
      const list: NotificationItem[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as any;
        const id = `req_${docSnap.id}_${data.status}`;
        if (data.quotedPrice && Number(data.quotedPrice) > 0 && data.status !== 'completed' && data.status !== 'cancelled') {
          const formattedFee = Number(data.quotedPrice).toLocaleString();
          list.push({
            id: `req_price_${docSnap.id}_${data.quotedPrice}`,
            type: 'billing',
            title: 'Service Fee Quote — Paid Service (Not Free)',
            titleAr: 'إشعار رسوم الخدمة — خدمة غير مجانية',
            message: `Please note: Your requested service (${data.serviceType || 'Maintenance'}) is not free. Service fee: AED ${formattedFee}.${data.pricingNote ? ` ${data.pricingNote}` : ''}`,
            messageAr: `يرجى العلم أن الخدمة المطلوبة (${data.serviceType || 'الصيانة'}) غير مجانية وتبلغ رسومها ${formattedFee} د.إ.${data.pricingNote ? ` ${data.pricingNote}` : ''}`,
            timestamp: data.priceNotificationSentAt || data.pricedAt || data.updatedAt || 'Just now',
            targetTab: 'request',
            severity: 'urgent',
          });
        }
        if (data.status === 'in-progress' || data.status === 'en-route') {
          list.push({
            id,
            type: 'dispatch',
            title: 'Specialised Technical Team En-Route',
            titleAr: 'فريق الخدمة المتخصص في الطريق إليك',
            message: `Specialised Technical Team assigned for ${data.serviceType || 'maintenance'} is en-route to ${client.name}.`,
            messageAr: `فريق الخدمة المتخصص لخدمة ${data.serviceType || 'الصيانة'} في الطريق حالياً إلى الموقع.`,
            timestamp: data.updatedAt || data.createdAt || 'Just now',
            targetTab: 'request',
            severity: 'urgent',
          });
        } else if (data.status === 'scheduled') {
          const feeSuffixEn = data.quotedPrice && Number(data.quotedPrice) > 0 ? ` (Service fee: AED ${Number(data.quotedPrice).toLocaleString()})` : '';
          const feeSuffixAr = data.quotedPrice && Number(data.quotedPrice) > 0 ? ` (الرسوم: ${Number(data.quotedPrice).toLocaleString()} د.إ)` : '';
          list.push({
            id,
            type: 'dispatch',
            title: 'Service Request Scheduled',
            titleAr: 'تمت جدولة طلب الخدمة',
            message: `Your request (${data.serviceType || 'Maintenance'}) is scheduled for ${formatDateDDMMYYYY(data.preferredDate, data.preferredDate || 'upcoming date')}${feeSuffixEn}.`,
            messageAr: `تمت جدولة طلبك (${data.serviceType || 'الصيانة'}) بتاريخ ${formatDateDDMMYYYY(data.preferredDate, data.preferredDate || 'الموعد المحدد')}${feeSuffixAr}.`,
            timestamp: data.updatedAt || data.createdAt || 'Recently',
            targetTab: 'request',
            severity: 'success',
          });
        } else if (data.status === 'rescheduled') {
          list.push({
            id,
            type: 'reschedule',
            title: 'Visit Rescheduled',
            titleAr: 'تم تحديث موعد الزيارة',
            message: `Service visit for ${data.serviceType || 'Grease Trap'} has been rescheduled to ${formatDateDDMMYYYY(data.preferredDate, data.preferredDate || 'next slot')}.`,
            messageAr: `تم إعادة جدولة زيارة ${data.serviceType || 'مصيدة الدهون'} إلى تاريخ ${formatDateDDMMYYYY(data.preferredDate, data.preferredDate || 'الموعد الجديد')}.`,
            timestamp: data.updatedAt || 'Recently',
            targetTab: 'request',
            severity: 'normal',
          });
        }
      });
      setReqNotifs(list);
    }, (err) => console.warn('Scoped service_requests bell error:', err));

    // 2. Service Logs fallback listener ONLY if parent didn't supply serviceLogs
    let unsubLogs = () => {};
    if (serviceLogs === undefined) {
      const logsQuery = query(
        collection(db, 'service_logs'),
        where('clientId', '==', client.id),
        limit(40)
      );
      unsubLogs = onSnapshot(logsQuery, (snapshot) => {
        const rawLogs = snapshot.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as ServiceLog));
        rawLogs.sort(compareServiceLogsByDateDesc);
        const list: NotificationItem[] = rawLogs.map((data) => {
          const rawServiceDate = getEffectiveServiceLogDate(data) || data.originalDate || '';
          const formattedServiceDate = formatDateDDMMYYYY(rawServiceDate, '');
          return {
            id: `log_${data.id}`,
            type: 'certificate',
            title: 'Compliance Certificate & Service Completed',
            titleAr: 'شهادة المطابقة واكتمال الخدمة جاهزة',
            message: `Service report signed for ${formattedServiceDate || 'recent visit'}. Official municipality certificate ready for download.`,
            messageAr: `تم اعتماد تقرير الخدمة وتوفير شهادة المطابقة الرسمية المعتمدة للتحميل.`,
            timestamp: formattedServiceDate || (data.signedAt || 'Recent'),
            targetTab: 'services',
            severity: 'success',
          };
        });
        setLogNotifs(list);
      }, (err) => console.warn('Scoped service_logs bell error:', err));
    }

    // 3. Billing fallback listener ONLY if parent didn't supply billingRecords
    let unsubBills = () => {};
    if (billingRecords === undefined) {
      const billsQuery = query(
        collection(db, 'billing_records'),
        where('clientId', '==', client.id),
        limit(50)
      );
      unsubBills = onSnapshot(billsQuery, (snapshot) => {
        const list: NotificationItem[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as any;
          if (data.status === 'unpaid' || data.status === 'late' || data.status === 'overdue') {
            list.push({
              id: `bill_${docSnap.id}_${data.status}`,
              type: 'billing',
              title: 'Invoice Due Alert',
              titleAr: 'تنبيه استحقاق فاتورة',
              message: `Invoice #${data.invoiceNumber || docSnap.id.substring(0, 6)} for AED ${data.amountDue || 0} requires settlement.`,
              messageAr: `الفاتورة رقم #${data.invoiceNumber || docSnap.id.substring(0, 6)} بمبلغ ${data.amountDue || 0} د.إ بانتظار السداد.`,
              timestamp: data.dueDate || 'Pending',
              targetTab: 'billing',
              severity: 'urgent',
            });
          }
        });
        setBillNotifs(list);
      }, (err) => console.warn('Scoped billing_records bell error:', err));
    }

    // 4. Operational Broadcasts (bounded to latest 30)
    const unsubBroadcasts = onSnapshot(query(collection(db, 'broadcasts'), limit(30)), (snapshot) => {
      const list: NotificationItem[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as any;
        if (data.audienceType === 'all_employees') return;

        if (data.audienceType === 'selected_contacts') {
          const ids = data.recipientIds || [];
          const names = data.recipientNames || [];
          const isTargeted =
            ids.includes(client.id) ||
            ids.includes(client.email) ||
            names.includes(client.name);
          if (!isTargeted) return;
        }

        list.push({
          id: `broad_${docSnap.id}`,
          type: 'broadcast',
          title: data.title || 'Operational Notice',
          titleAr: data.titleAr || data.title || 'تنبيه تشغيلي عام',
          message: data.message || 'System update from Wingi Connect operations.',
          messageAr: data.messageAr || data.message || 'تنويه مهم من مركز عمليات وينجي كونيكت.',
          timestamp: data.timestamp || 'Active',
          targetTab: 'messages',
          severity: data.priority === 'urgent' ? 'urgent' : 'normal',
        });
      });
      setBroadNotifs(list);
    }, (err) => console.warn('Scoped broadcasts bell error:', err));

    // 5. Real-Time Chat Messages scoped to client channelId & recipientId
    const mapChatSnap = (snapshot: any) => {
      const list: NotificationItem[] = [];
      snapshot.forEach((docSnap: any) => {
        const data = docSnap.data() as any;
        if (data.senderId === client.id || data.senderId === client.email) return;
        list.push({
          id: `chat_${docSnap.id}`,
          type: 'message',
          title: `Message from ${data.senderName || 'Operations Support'}`,
          titleAr: `رسالة من ${data.senderName || 'فريق الدعم والعمليات'}`,
          message: data.content || (data.mediaUrl ? 'Photo attachment' : 'New message received.'),
          messageAr: data.content || (data.mediaUrl ? 'صورة مرفقة' : 'تم استلام رسالة جديدة.'),
          timestamp: data.timestamp || 'Just now',
          targetTab: 'messages',
          severity: data.tag === 'urgent' ? 'urgent' : 'normal',
        });
      });
      return list;
    };

    const unsubChatChannel = onSnapshot(
      query(collection(db, 'chat_messages'), where('channelId', '==', client.id), limit(50)),
      (snapshot) => setChatChannelNotifs(mapChatSnap(snapshot)),
      (err) => console.warn('Scoped chat channel bell error:', err)
    );

    const unsubChatDirect = onSnapshot(
      query(collection(db, 'chat_messages'), where('recipientId', '==', client.id), limit(50)),
      (snapshot) => setChatDirectNotifs(mapChatSnap(snapshot)),
      (err) => console.warn('Scoped chat recipient bell error:', err)
    );

    return () => {
      unsubRequests();
      unsubLogs();
      unsubBills();
      unsubBroadcasts();
      unsubChatChannel();
      unsubChatDirect();
    };
  }, [client?.id, serviceLogs === undefined, billingRecords === undefined]);

  const notifications = React.useMemo(() => {
    const map = new Map<string, NotificationItem>();
    [...reqNotifs, ...logNotifs, ...billNotifs, ...broadNotifs, ...chatChannelNotifs, ...chatDirectNotifs].forEach((n) => {
      map.set(n.id, n);
    });
    const arr = Array.from(map.values());
    arr.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    return arr;
  }, [reqNotifs, logNotifs, billNotifs, broadNotifs, chatChannelNotifs, chatDirectNotifs]);

  const unreadCount = notifications.filter(n => !readIds.has(n.id)).length;

  const markAllAsRead = () => {
    const allIds = new Set(notifications.map(n => n.id));
    setReadIds(allIds);
    try {
      localStorage.setItem(`wingi_client_read_notifs_${client.id}`, JSON.stringify(Array.from(allIds)));
    } catch (e) {}
  };

  const handleNotifClick = (item: NotificationItem) => {
    const nextRead = new Set(readIds);
    nextRead.add(item.id);
    setReadIds(nextRead);
    try {
      localStorage.setItem(`wingi_client_read_notifs_${client.id}`, JSON.stringify(Array.from(nextRead)));
    } catch (e) {}
    setIsOpen(false);
    onNavigateTab(item.targetTab);
  };

  return (
    <div className="relative inline-block" ref={dropdownRef}>
      {/* Bell Button */}
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className={`relative p-2.5 rounded-2xl transition cursor-pointer flex items-center justify-center border shadow-sm ${
          isOpen
            ? 'bg-indigo-50 dark:bg-indigo-950/70 border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300'
            : unreadCount > 0
            ? 'bg-indigo-50/80 dark:bg-indigo-950/40 border-indigo-300 dark:border-indigo-800 text-indigo-800 dark:text-indigo-300'
            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
        }`}
        title={language === 'ar' ? 'التنبيهات والإشعارات المباشرة' : 'Live Client Notifications'}
      >
        <Bell className={`w-4.5 h-4.5 ${unreadCount > 0 ? 'text-indigo-600 dark:text-indigo-400' : ''}`} />

        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 bg-rose-600 text-white text-[9.5px] font-black font-mono tabular-nums w-5 h-5 rounded-full flex items-center justify-center border-2 border-white dark:border-slate-900 shadow-sm">
            {unreadCount > 9 ? '9+' : unreadCount}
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

          <div className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 top-16 sm:top-full mt-2.5 w-auto sm:w-96 max-w-[calc(100vw-1.5rem)] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl z-[150] overflow-hidden animate-fade-in text-left">
            
            {/* Header */}
            <div className="bg-slate-900 dark:bg-slate-950 p-4 text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-2 bg-indigo-600 text-white rounded-xl font-bold shrink-0">
                  <Bell className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h4 className="text-xs font-black uppercase tracking-wider text-white truncate">
                    {language === 'ar' ? 'التنبيهات والإشعارات' : 'Notifications & Alerts'}
                  </h4>
                  <span className="text-[10px] font-mono text-indigo-300 font-bold block truncate">
                    {unreadCount} {language === 'ar' ? 'إشعارات غير مقروءة' : 'Unread notifications'}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={markAllAsRead}
                    className="px-2.5 py-1 bg-white/10 hover:bg-white/20 text-white text-[9.5px] font-extrabold uppercase tracking-wider rounded-lg transition flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3 h-3 text-emerald-400" />
                    <span>{language === 'ar' ? 'تحديد الكل كمقروء' : 'Mark Read'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label={language === 'ar' ? 'إغلاق الإشعارات' : 'Close notifications'}
                  title={language === 'ar' ? 'إغلاق' : 'Close'}
                  className="w-8 h-8 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 hover:text-white flex items-center justify-center transition cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Device Background Push Notifications Setup Banner */}
            {onOpenDevicePushModal && (
              <div className="bg-indigo-600 dark:bg-indigo-700 px-3.5 py-2 text-white flex items-center justify-between gap-2 border-b border-indigo-700 shadow-inner">
                <div className="flex items-center gap-2 truncate">
                  <Bell className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                  <span className="text-[10.5px] font-bold truncate">
                    {language === 'ar' ? 'إشعارات الجهاز عند إغلاق المتصفح' : 'Device alerts when browser is closed'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    onOpenDevicePushModal();
                  }}
                  className="px-2.5 py-1 bg-white text-indigo-700 hover:bg-indigo-50 rounded-lg text-[9px] font-black uppercase tracking-wider shrink-0 transition shadow-xs cursor-pointer active:scale-95"
                >
                  {language === 'ar' ? 'تفعيل / فحص' : 'Enable / Test'}
                </button>
              </div>
            )}

            {/* List of Notifications */}
            <div className="max-h-[55vh] sm:max-h-84 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {notifications.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  {language === 'ar' ? 'لا يوجد إشعارات حالياً' : 'No active notifications at present.'}
                </div>
              ) : (
                notifications.map((item) => {
                  const isRead = readIds.has(item.id);

                  return (
                    <div
                      key={item.id}
                      onClick={() => handleNotifClick(item)}
                      className={`p-3.5 sm:p-4 transition cursor-pointer flex items-start gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-xs ${
                        !isRead ? 'bg-indigo-50/40 dark:bg-indigo-950/20' : 'opacity-85'
                      }`}
                    >
                      <div className={`p-2 rounded-xl shrink-0 text-white font-bold mt-0.5 ${
                        item.type === 'dispatch' ? 'bg-amber-500' :
                        item.type === 'certificate' ? 'bg-emerald-600' :
                        item.type === 'billing' ? 'bg-rose-600' : 'bg-indigo-600'
                      }`}>
                        {item.type === 'dispatch' && <Truck className="w-4 h-4" />}
                        {item.type === 'certificate' && <FileCheck className="w-4 h-4" />}
                        {item.type === 'billing' && <CreditCard className="w-4 h-4" />}
                        {item.type === 'broadcast' && <Radio className="w-4 h-4" />}
                        {item.type === 'reschedule' && <AlertTriangle className="w-4 h-4" />}
                        {item.type === 'message' && <MessageSquare className="w-4 h-4" />}
                      </div>

                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center justify-between">
                          <h5 className="font-extrabold text-slate-900 dark:text-white truncate text-[11.5px]">
                            {language === 'ar' ? item.titleAr : item.title}
                          </h5>
                          {!isRead && (
                            <span className="w-2 h-2 bg-indigo-600 rounded-full shrink-0"></span>
                          )}
                        </div>

                        <p className="text-[11px] text-slate-600 dark:text-slate-300 font-medium leading-relaxed">
                          {language === 'ar' ? item.messageAr : item.message}
                        </p>

                        <div className="flex items-center justify-between text-[9.5px] font-mono text-slate-400 pt-1">
                          <span>{item.timestamp}</span>
                          <span className="text-indigo-600 dark:text-indigo-400 font-bold flex items-center gap-0.5">
                            <span>{language === 'ar' ? 'عرض التفاصيل' : 'View'}</span>
                            <ChevronRight className="w-3 h-3" />
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Footer */}
            <div className="p-3 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 text-center text-[10px] text-slate-400 font-mono">
              Wingi Connect Notification Hub • Live Sync
            </div>
          </div>
        </>
      )}
    </div>
  );
}
