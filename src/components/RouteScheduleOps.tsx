import React, { useState, useEffect, useMemo, Suspense } from 'react';
import { db, collection, doc, onSnapshot, strictAddDocToCloud } from '../firebase';
import { Client, OffDay, ServiceLog, ServiceLogStatus, ServiceRequest, ServiceRequestStatus, UserProfile } from '../types';
import {
  Route,
  Calendar as CalendarIcon,
  Wrench,
  Plus,
  CheckCircle2,
  CheckCircle,
  MapPin,
  Phone,
  User,
  MessageSquare,
  CalendarOff,
  Download,
  Clock,
  XCircle,
  AlertTriangle,
  DollarSign,
  Copy,
  Check,
  Send,
  ClipboardCheck,
  Images,
  X,
  CalendarCheck2,
} from 'lucide-react';
import { showAppToast, markSaveActionFailure } from '../utils/appToast';
import { canViewClientVisitTracker, canViewFinancials } from '../utils/roleUtils';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import WingiLoader from './WingiLoader';
import OriginAwareMenu, { OriginAwareMenuItem } from './OriginAwareMenu';
import SaveActionButton from './SaveActionButton';
import QuickVisitLogModal from './QuickVisitLogModal';
import { getLocalDateStr } from '../utils/locationUtils';
import { batchCommitOperations, computeScheduledVisits, parseLocalDate } from '../utils/scheduleEngine';
import { normalizeServiceDateISO } from '../utils/serviceLogUtils';
import { formatDateDDMMYYYY } from '../utils/dateFormat';

const CalendarView = lazyWithRetry(() => import('./CalendarView'));
const TripView = lazyWithRetry(() => import('./TripView'));
const LogisticsManager = lazyWithRetry(() => import('./LogisticsManager'));
const BatchPhotoLogModal = lazyWithRetry(() => import('./BatchPhotoLogModal'));
const ClientVisitTracker = lazyWithRetry(() => import('./ClientVisitTracker'));

export type RouteOpsSubTab = 'requests' | 'schedule' | 'routes' | 'off-days' | 'visit_tracker';

interface RouteScheduleOpsProps {
  clients: Client[];
  offDays: OffDay[];
  serviceLogs: ServiceLog[];
  currentUser: UserProfile;
  language: 'en' | 'ar';
  onOpenServiceRequestModal: () => void;
  onSendWhatsApp?: (
    client: Client,
    template?:
      | 'service_completed'
      | 'service_scheduled'
      | 'onboarding'
      | 'payment_reminder'
      | 'portal_instructions'
      | 'feedback_request'
      | 'compliance_alert'
      | 'custom'
  ) => void;
  defaultSubTab?: RouteOpsSubTab;
  onSubTabChange?: (subTab: RouteOpsSubTab) => void;
  allowedSubTabs?: {
    requests: boolean;
    schedule: boolean;
    routes: boolean;
    offDays: boolean;
    visitTracker?: boolean;
  };
  canExportReports?: boolean;
}

export default function RouteScheduleOps({
  clients,
  offDays,
  serviceLogs,
  currentUser,
  language,
  onOpenServiceRequestModal,
  onSendWhatsApp,
  defaultSubTab = 'schedule',
  onSubTabChange,
  allowedSubTabs = { requests: true, schedule: true, routes: true, offDays: true, visitTracker: true },
  canExportReports = false,
}: RouteScheduleOpsProps) {
  const isAr = language === 'ar';
  const normalizedRole = (currentUser?.role || '').toLowerCase().trim();
  const isReadOnlyAccountant = normalizedRole === 'accountant';
  const canSeeMoney = canViewFinancials(currentUser?.role);
  const canPriceRequests = canSeeMoney && !isReadOnlyAccountant;
  const canViewFleetOffDays =
    allowedSubTabs.offDays && ['manager', 'accountant', 'owner', 'hr'].includes(normalizedRole);
  const canViewVisitTracker =
    allowedSubTabs.visitTracker !== false &&
    canViewClientVisitTracker(currentUser?.role, currentUser?.email);

  const [activeSubTab, setActiveSubTab] = useState<RouteOpsSubTab>(defaultSubTab);
  const [quickModalOpen, setQuickModalOpen] = useState<boolean>(false);
  const [quickModalDate, setQuickModalDate] = useState<string | undefined>(undefined);
  const [quickModalStatus, setQuickModalStatus] = useState<ServiceLogStatus>('done');
  const [quickModalClientId, setQuickModalClientId] = useState<string | undefined>(undefined);
  const [quickModalServiceRequestId, setQuickModalServiceRequestId] = useState<string | undefined>(undefined);
  const [quickModalLinkedLogId, setQuickModalLinkedLogId] = useState<string | undefined>(undefined);
  const [quickModalComments, setQuickModalComments] = useState<string | undefined>(undefined);
  const [batchPhotoModalOpen, setBatchPhotoModalOpen] = useState<boolean>(false);

  useEffect(() => {
    setActiveSubTab(defaultSubTab);
  }, [defaultSubTab]);

  useEffect(() => {
    const isAllowed =
      (activeSubTab === 'schedule' && allowedSubTabs.schedule) ||
      (activeSubTab === 'routes' && allowedSubTabs.routes) ||
      (activeSubTab === 'requests' && allowedSubTabs.requests) ||
      (activeSubTab === 'visit_tracker' && canViewVisitTracker) ||
      (activeSubTab === 'off-days' && canViewFleetOffDays);

    if (!isAllowed) {
      const next: RouteOpsSubTab | null = allowedSubTabs.schedule
        ? 'schedule'
        : allowedSubTabs.routes
        ? 'routes'
        : allowedSubTabs.requests
        ? 'requests'
        : canViewVisitTracker
        ? 'visit_tracker'
        : canViewFleetOffDays
        ? 'off-days'
        : null;
      if (next) {
        setActiveSubTab(next);
        onSubTabChange?.(next);
      }
    }
  }, [activeSubTab, allowedSubTabs.requests, allowedSubTabs.schedule, allowedSubTabs.routes, canViewVisitTracker, canViewFleetOffDays]);

  const handleSelectSubTab = (sub: RouteOpsSubTab) => {
    setActiveSubTab(sub);
    onSubTabChange?.(sub);
  };

  const openQuickVisitModal = (opts?: {
    date?: string;
    status?: ServiceLogStatus;
    clientId?: string;
    serviceRequestId?: string;
    linkedLogId?: string;
    comments?: string;
  }) => {
    setQuickModalDate(opts?.date || getLocalDateStr());
    setQuickModalStatus(opts?.status || 'done');
    setQuickModalClientId(opts?.clientId);
    setQuickModalServiceRequestId(opts?.serviceRequestId);
    setQuickModalLinkedLogId(opts?.linkedLogId);
    setQuickModalComments(opts?.comments);
    setQuickModalOpen(true);
  };

  // Real-time Service Requests list
  const [serviceRequests, setServiceRequests] = useState<ServiceRequest[]>([]);
  const [reqFilter, setReqFilter] = useState<'all' | 'pending' | 'scheduled' | 'completed' | 'cancelled'>('all');
  const [updatingReqId, setUpdatingReqId] = useState<string | null>(null);
  const [updatingAction, setUpdatingAction] = useState<'price' | 'schedule' | 'completed' | 'cancelled' | null>(null);
  const [adminNotesInput, setAdminNotesInput] = useState<{ [id: string]: string }>({});
  const [scheduleDateInput, setScheduleDateInput] = useState<Record<string, string>>({});
  const [priceInput, setPriceInput] = useState<Record<string, string>>({});
  const [pricingNoteInput, setPricingNoteInput] = useState<Record<string, string>>({});
  const [preparedFeeNotice, setPreparedFeeNotice] = useState<{
    req: ServiceRequest;
    clientName: string;
    phone: string;
    amount: number;
    note: string;
    chosenDate: string;
  } | null>(null);
  const [copiedFeeMsg, setCopiedFeeMsg] = useState<'en' | 'ar' | 'both' | null>(null);

  useEffect(() => {
    try {
      const unsub = onSnapshot(
        collection(db, 'service_requests'),
        (snapshot) => {
          const list: ServiceRequest[] = [];
          snapshot.forEach((docSnap) => {
            list.push({ id: docSnap.id, ...docSnap.data() } as ServiceRequest);
          });
          list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
          setServiceRequests(list);
        },
        (err) => {
          console.warn('service_requests listener error in RouteScheduleOps:', err);
        }
      );
      return () => unsub();
    } catch (e) {
      console.error('Error listening to service_requests:', e);
    }
  }, []);

  // Today's live progress summary for the clean top bar
  const todayStats = useMemo(() => {
    const todayStr = getLocalDateStr();
    const todayDate = parseLocalDate(todayStr);
    const visits = computeScheduledVisits({
      clients,
      serviceLogs,
      offDays,
      rangeStart: todayDate,
      rangeEnd: todayDate,
      includeCancelled: false,
      includeInactiveManualLogs: true,
    }).filter((v) => v.currentDateStr === todayStr);
    const done = visits.filter((v) => v.status === 'done').length;
    const activeSites = clients.filter((c) => c.status === 'active').length;
    return { totalToday: visits.length, doneToday: done, activeSites };
  }, [clients, serviceLogs, offDays]);

  const resolveRequestClient = (req: ServiceRequest) => {
    const rawCid = (req.clientId || '').trim();
    const matchedClient =
      (rawCid && clients.find((c) => c.id === rawCid)) ||
      clients.find((c) => c.name.toLowerCase().trim() === (req.clientName || '').toLowerCase().trim());
    return {
      matchedClient,
      resolvedClientId: (matchedClient?.id || rawCid || `sr_client_${req.id || Date.now()}`).slice(0, 145),
      resolvedClientName: ((matchedClient?.name || req.clientName || '').trim() || 'Service Request Client').slice(0, 290),
      resolvedPhone: (req.contactPhone || matchedClient?.phone || '').trim(),
    };
  };

  const buildPreparedFeeMessage = (opts: {
    clientName: string;
    serviceType: string;
    dateStr: string;
    amount: number;
    note?: string;
    mode: 'en' | 'ar' | 'both';
  }) => {
    const formattedDate = formatDateDDMMYYYY(opts.dateStr, opts.dateStr || 'TBA');
    const feeFormatted = opts.amount.toLocaleString();
    const enMsg = `Dear ${opts.clientName},\n\nRegarding your requested service (${opts.serviceType}) for ${formattedDate}:\nPlease note that this service is NOT free and its service fee is AED ${feeFormatted}.${opts.note ? `\nNote: ${opts.note}` : ''}\n\nThank you — Wingi Commercial Services`;
    const arMsg = `عزيزي العميل ${opts.clientName}،\n\nبخصوص طلب الخدمة (${opts.serviceType}) بتاريخ ${formattedDate}:\nيرجى العلم أن هذه الخدمة غير مجانية وتبلغ رسومها ${feeFormatted} درهم إماراتي.${opts.note ? `\nملاحظة: ${opts.note}` : ''}\n\nشكراً لتعاونكم — مؤسسة وينجي للخدمات التجارية`;
    if (opts.mode === 'en') return enMsg;
    if (opts.mode === 'ar') return arMsg;
    return `${enMsg}\n\n────────────\n\n${arMsg}`;
  };

  const dispatchPortalFeeNotice = async (opts: {
    clientId: string;
    clientName: string;
    serviceType: string;
    dateStr: string;
    amount: number;
    note?: string;
    nowIso: string;
  }) => {
    try {
      const content = buildPreparedFeeMessage({
        clientName: opts.clientName,
        serviceType: opts.serviceType,
        dateStr: opts.dateStr,
        amount: opts.amount,
        note: opts.note,
        mode: 'both',
      });
      await strictAddDocToCloud(collection(db, 'chat_messages'), {
        channelId: opts.clientId.slice(0, 190),
        senderId: (currentUser?.id || currentUser?.email || 'operations_team').slice(0, 190),
        senderName: (currentUser?.name || 'Operations Manager').slice(0, 190),
        senderRole: normalizedRole || 'manager',
        recipientId: opts.clientId.slice(0, 190),
        recipientName: opts.clientName.slice(0, 190),
        content: content.slice(0, 19500),
        timestamp: opts.nowIso.slice(0, 64),
        tag: 'info',
        isRead: false,
      });
    } catch (msgErr) {
      console.warn('Could not write portal fee notice chat message:', msgErr);
    }
  };

  const getLinkedDoneLog = (req?: ServiceRequest | null) => {
    if (!req?.id) return undefined;
    return serviceLogs.find(
      (l) =>
        ((req.linkedServiceLogId && l.id === req.linkedServiceLogId) || l.serviceRequestId === req.id) &&
        l.status === 'done'
    );
  };

  const handlePriceAndNotifyClient = async (req: ServiceRequest) => {
    if (!canPriceRequests) {
      showAppToast(isAr ? 'صلاحية تسعير الطلبات غير متاحة لدورك.' : 'Only Operations Manager or authorized staff can price requests.', 'warning');
      markSaveActionFailure();
      return false;
    }
    const reqId = req.id || '';
    if (!reqId) {
      markSaveActionFailure();
      return false;
    }

    const rawPriceStr = priceInput[reqId] ?? (req.quotedPrice ? String(req.quotedPrice) : '');
    const parsedPrice = Number(rawPriceStr);
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      showAppToast(
        isAr ? 'يرجى إدخال سعر صحيح أكبر من 0 درهم أولاً.' : 'Please enter a valid service fee greater than 0 AED first.',
        'warning'
      );
      markSaveActionFailure();
      return false;
    }

    const noteVal = (pricingNoteInput[reqId] ?? req.pricingNote ?? '').trim().slice(0, 1900);
    const chosenDate = normalizeServiceDateISO(scheduleDateInput[reqId] || req.preferredDate) || getLocalDateStr();
    const nowIso = new Date().toISOString();
    const { resolvedClientId, resolvedClientName, resolvedPhone } = resolveRequestClient(req);
    const resolvedServiceType = ((req.serviceType || '').trim() || 'Grease Trap Cleaning & Pumping').slice(0, 190);

    try {
      setUpdatingReqId(reqId);
      setUpdatingAction('price');
      await batchCommitOperations([
        {
          type: 'set',
          merge: true,
          ref: doc(db, 'service_requests', reqId),
          data: {
            clientId: resolvedClientId,
            clientName: resolvedClientName,
            serviceType: resolvedServiceType,
            status: req.status || 'pending',
            quotedPrice: Math.round(parsedPrice * 100) / 100,
            isPaidService: true,
            pricedAt: nowIso,
            pricedBy: (currentUser?.name || currentUser?.email || 'Operations').slice(0, 190),
            priceNotificationSentAt: nowIso,
            ...(noteVal ? { pricingNote: noteVal } : {}),
            updatedAt: nowIso,
          },
        },
      ]);

      await dispatchPortalFeeNotice({
        clientId: resolvedClientId,
        clientName: resolvedClientName,
        serviceType: resolvedServiceType,
        dateStr: chosenDate,
        amount: Math.round(parsedPrice * 100) / 100,
        note: noteVal,
        nowIso,
      });

      setServiceRequests((prev) =>
        prev.map((r) =>
          r.id === reqId
            ? {
                ...r,
                quotedPrice: Math.round(parsedPrice * 100) / 100,
                isPaidService: true,
                pricedAt: nowIso,
                pricedBy: currentUser?.name || currentUser?.email || 'Operations',
                priceNotificationSentAt: nowIso,
                ...(noteVal ? { pricingNote: noteVal } : {}),
                updatedAt: nowIso,
              }
            : r
        )
      );

      setCopiedFeeMsg(null);
      setPreparedFeeNotice({
        req,
        clientName: resolvedClientName,
        phone: resolvedPhone,
        amount: Math.round(parsedPrice * 100) / 100,
        note: noteVal,
        chosenDate,
      });

      showAppToast(
        isAr
          ? `تم حفظ السعر (${parsedPrice} د.إ) وإرسال إشعار الرسوم للعميل وتجهيز الرسالة.`
          : `Fee saved (AED ${parsedPrice}) & client notified. Prepared message ready below.`,
        'success'
      );
      return true;
    } catch (err: any) {
      console.error('Error pricing service request:', err);
      showAppToast(err?.message || 'Failed to save service price.', 'error');
      markSaveActionFailure();
      return false;
    } finally {
      setUpdatingReqId(null);
      setUpdatingAction(null);
    }
  };

  const handleUpdateRequestStatus = async (reqId: string, newStatus: ServiceRequestStatus) => {
    if (!reqId) {
      markSaveActionFailure();
      return false;
    }
    const targetReq = serviceRequests.find((r) => r.id === reqId);

    // Completion Gate: require a saved 'done' visit log before marking request completed
    if (newStatus === 'completed') {
      const linkedDoneLog = getLinkedDoneLog(targetReq);
      if (!linkedDoneLog) {
        const { resolvedClientId } = targetReq ? resolveRequestClient(targetReq) : { resolvedClientId: '' };
        const fallbackDate = normalizeServiceDateISO(targetReq?.preferredDate) || getLocalDateStr();
        showAppToast(
          isAr
            ? 'يجب تسجيل الزيارة وحفظها كمكتملة أولاً قبل إتمام الطلب.'
            : 'Please log and save the completed visit before marking this service request done.',
          'warning'
        );
        openQuickVisitModal({
          date: fallbackDate,
          status: 'done',
          clientId: resolvedClientId || undefined,
          serviceRequestId: reqId,
          linkedLogId: targetReq?.linkedServiceLogId,
          comments: targetReq?.serviceType
            ? `[Service Request ${reqId}] ${targetReq.serviceType}${targetReq.notes ? ` — ${targetReq.notes}` : ''}`
            : '',
        });
        markSaveActionFailure();
        return false;
      }
    }

    try {
      setUpdatingReqId(reqId);
      setUpdatingAction(newStatus === 'cancelled' ? 'cancelled' : 'completed');
      const nowIso = new Date().toISOString();
      const note = (adminNotesInput[reqId] || '').trim();
      const safeClientId = (targetReq?.clientId || '').trim() || `sr_client_${reqId}`;
      const safeClientName = (targetReq?.clientName || '').trim() || 'Service Request Client';
      const safeServiceType = (targetReq?.serviceType || '').trim() || 'Grease Trap Cleaning & Pumping';
      const linkedDoneLog = newStatus === 'completed' ? getLinkedDoneLog(targetReq) : undefined;

      const ops: Array<{ type: 'set' | 'update'; ref: any; data: any; merge?: boolean }> = [
        {
          type: 'set',
          merge: true,
          ref: doc(db, 'service_requests', reqId),
          data: {
            clientId: safeClientId,
            clientName: safeClientName,
            serviceType: safeServiceType,
            status: newStatus,
            updatedAt: nowIso,
            ...(newStatus === 'completed'
              ? {
                  completedAt: nowIso,
                  ...(linkedDoneLog?.id ? { linkedServiceLogId: linkedDoneLog.id } : {}),
                }
              : {}),
            ...(note ? { adminNotes: note } : {}),
          },
        },
      ];

      const linkedLog = serviceLogs.find(
        (l) => (targetReq?.linkedServiceLogId && l.id === targetReq.linkedServiceLogId) || l.serviceRequestId === reqId
      );
      if (linkedLog?.id && newStatus === 'cancelled' && linkedLog.status !== 'cancelled') {
        ops.push({
          type: 'update',
          ref: doc(db, 'service_logs', linkedLog.id),
          data: {
            status: 'cancelled',
            comments: `[Service Request Cancelled] ${note || linkedLog.comments || ''}`.trim().slice(0, 9500),
            updatedAt: nowIso,
          },
        });
      }

      await batchCommitOperations(ops);
      setServiceRequests((prev) =>
        prev.map((r) =>
          r.id === reqId
            ? {
                ...r,
                status: newStatus,
                updatedAt: nowIso,
                ...(newStatus === 'completed' ? { completedAt: nowIso } : {}),
                ...(note ? { adminNotes: note } : {}),
              }
            : r
        )
      );
      showAppToast(
        isAr ? 'تم تحديث حالة الطلب والمزامنة.' : `Request updated to ${newStatus}.`,
        'success'
      );
    } catch (err: any) {
      console.error('Error updating service request:', err);
      showAppToast(err?.message || 'Failed to update request status.', 'error');
      markSaveActionFailure();
      return false;
    } finally {
      setUpdatingReqId(null);
      setUpdatingAction(null);
    }
  };

  const handleApproveAndSchedule = async (req: ServiceRequest) => {
    const reqId = req.id || '';
    if (!reqId) {
      showAppToast('Missing service request ID.', 'error');
      markSaveActionFailure();
      return false;
    }
    if (!canPriceRequests) {
      showAppToast(
        isAr ? 'يجب تسعير الطلب من مدير العمليات أو الموظف المختص قبل قبوله وجدولته.' : 'Operations Manager or authorized staff must price this service before accepting.',
        'warning'
      );
      markSaveActionFailure();
      return false;
    }

    const existingDispatch =
      Boolean(req.linkedServiceLogId) ||
      req.status === 'scheduled' ||
      serviceLogs.some((l) => l.serviceRequestId === reqId);
    if (existingDispatch) {
      showAppToast(
        isAr
          ? 'هذا الطلب مجدول مسبقاً في سجل الزيارات.'
          : 'This service request is already scheduled and linked to a visit log.',
        'warning'
      );
      markSaveActionFailure();
      return false;
    }

    const rawPriceStr = priceInput[reqId] ?? (req.quotedPrice ? String(req.quotedPrice) : '');
    const parsedPrice = Number(rawPriceStr);
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      showAppToast(
        isAr
          ? 'يجب تسعير الخدمة (أكبر من 0 د.إ) قبل قبول الطلب وجدولته.'
          : 'Please enter the service price (greater than 0 AED) before accepting & scheduling this request.',
        'warning'
      );
      markSaveActionFailure();
      return false;
    }

    const rawDate = scheduleDateInput[reqId] || req.preferredDate || getLocalDateStr();
    const chosenDate = normalizeServiceDateISO(rawDate) || getLocalDateStr();
    const note = (adminNotesInput[reqId] || '').trim();
    const pricingNote = (pricingNoteInput[reqId] ?? req.pricingNote ?? '').trim().slice(0, 1900);
    const nowIso = new Date().toISOString();
    const finalPrice = Math.round(parsedPrice * 100) / 100;

    const { matchedClient, resolvedClientId, resolvedClientName, resolvedPhone } = resolveRequestClient(req);
    const resolvedServiceType = ((req.serviceType || '').trim() || 'Grease Trap Cleaning & Pumping').slice(0, 190);
    const resolvedLocation = (req.location || matchedClient?.location || 'Al Ain, UAE').trim().slice(0, 380);
    const logComments = (
      note
        ? `[Service Request ${reqId}] ${note}`
        : `[Service Request ${reqId}] ${resolvedServiceType}${req.notes ? ` — ${req.notes}` : ''}`
    ).slice(0, 9500);

    try {
      setUpdatingReqId(reqId);
      setUpdatingAction('schedule');
      const newLogRef = doc(collection(db, 'service_logs'));

      await batchCommitOperations([
        {
          type: 'set',
          ref: newLogRef,
          data: {
            clientId: resolvedClientId,
            clientName: resolvedClientName,
            ...(resolvedLocation ? { locationName: resolvedLocation } : {}),
            originalDate: chosenDate,
            status: 'rescheduled',
            rescheduledDate: chosenDate,
            serviceRequestId: reqId.slice(0, 145),
            comments: logComments,
            updatedAt: nowIso,
          },
        },
        {
          type: 'set',
          merge: true,
          ref: doc(db, 'service_requests', reqId),
          data: {
            clientId: resolvedClientId,
            clientName: resolvedClientName,
            serviceType: resolvedServiceType,
            status: 'scheduled',
            preferredDate: chosenDate,
            linkedServiceLogId: newLogRef.id,
            quotedPrice: finalPrice,
            isPaidService: true,
            pricedAt: req.pricedAt || nowIso,
            pricedBy: req.pricedBy || (currentUser?.name || currentUser?.email || 'Operations').slice(0, 190),
            priceNotificationSentAt: nowIso,
            ...(pricingNote ? { pricingNote } : {}),
            updatedAt: nowIso,
            ...(note ? { adminNotes: note.slice(0, 9500) } : {}),
          },
        },
      ]);

      await dispatchPortalFeeNotice({
        clientId: resolvedClientId,
        clientName: resolvedClientName,
        serviceType: resolvedServiceType,
        dateStr: chosenDate,
        amount: finalPrice,
        note: pricingNote,
        nowIso,
      });

      setServiceRequests((prev) =>
        prev.map((r) =>
          r.id === reqId
            ? {
                ...r,
                clientId: resolvedClientId,
                clientName: resolvedClientName,
                serviceType: resolvedServiceType,
                status: 'scheduled',
                preferredDate: chosenDate,
                linkedServiceLogId: newLogRef.id,
                quotedPrice: finalPrice,
                isPaidService: true,
                pricedAt: r.pricedAt || nowIso,
                pricedBy: r.pricedBy || currentUser?.name || currentUser?.email || 'Operations',
                priceNotificationSentAt: nowIso,
                ...(pricingNote ? { pricingNote } : {}),
                updatedAt: nowIso,
                ...(note ? { adminNotes: note } : {}),
              }
            : r
        )
      );

      setCopiedFeeMsg(null);
      setPreparedFeeNotice({
        req,
        clientName: resolvedClientName,
        phone: resolvedPhone,
        amount: finalPrice,
        note: pricingNote,
        chosenDate,
      });

      try {
        sessionStorage.setItem('wingi_trip_target_date', chosenDate);
      } catch {
        // ignore storage restrictions
      }

      showAppToast(
        isAr
          ? `تم تسعير وجدولة الطلب (${finalPrice} د.إ) للعميل ${resolvedClientName} وإرسال إشعار الرسوم.`
          : `Priced (AED ${finalPrice}), notified client & scheduled ${resolvedClientName} for ${formatDateDDMMYYYY(chosenDate)}.`,
        'success'
      );
      return true;
    } catch (err: any) {
      console.error('Error dispatching service request:', err);
      showAppToast(err?.message || 'Failed to schedule service request. Check permissions or network.', 'error');
      markSaveActionFailure();
      return false;
    } finally {
      setUpdatingReqId(null);
      setUpdatingAction(null);
    }
  };

  const handleViewOnTrip = (dateStr?: string) => {
    const targetDate = normalizeServiceDateISO(dateStr) || getLocalDateStr();
    try {
      sessionStorage.setItem('wingi_trip_target_date', targetDate);
    } catch {
      // ignore
    }
    window.dispatchEvent(new CustomEvent('wingi-trip-select-date', { detail: { dateStr: targetDate } }));
    handleSelectSubTab('routes');
  };

  const pendingRequests = serviceRequests.filter((r) => r.status === 'pending');
  const pendingCount = pendingRequests.length;
  const filteredRequests = serviceRequests.filter((r) => reqFilter === 'all' || r.status === reqFilter);

  return (
    <div id="route-schedule-operations-window" className="space-y-4 text-slate-800 dark:text-slate-100 animate-fade-in">
      {/* Unified Clean Field Ops Header & 4-Tab Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
              {isAr ? 'العمليات الميدانية والجدول' : 'Field Ops & Schedule'}
            </h2>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
              <span>
                {isAr ? 'اليوم:' : 'Today:'}{' '}
                <strong className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                  {todayStats.doneToday}/{todayStats.totalToday}
                </strong>{' '}
                {isAr ? 'منجز' : 'done'}
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
              <span>
                <strong className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                  {todayStats.activeSites}
                </strong>{' '}
                {isAr ? 'موقع نشط' : 'active sites'}
              </span>
              {pendingCount > 0 && (
                <>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                  <button
                    type="button"
                    onClick={() => handleSelectSubTab('requests')}
                    className="font-semibold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                  >
                    <span className="font-mono tabular-nums">{pendingCount}</span>{' '}
                    {isAr ? 'طلب جديد' : 'new request'}
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Primary + Secondary Header Actions */}
          <div className="grid grid-cols-2 w-full sm:w-auto sm:flex sm:flex-wrap sm:items-center gap-2 sm:shrink-0">
            {!isReadOnlyAccountant && (
              <>
                <button
                  type="button"
                  onClick={() => openQuickVisitModal()}
                  className="w-full sm:w-auto min-w-0 min-h-[42px] px-2.5 sm:px-4 py-2 bg-[#0d949b] hover:bg-[#0b7f85] text-white rounded-xl text-xs sm:text-[13px] font-semibold transition cursor-pointer flex items-center justify-center gap-1.5 sm:gap-2 active:scale-[0.98] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#23bcc3]/60"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span className="truncate">{isAr ? 'تسجيل زيارة' : 'Log Visit'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setBatchPhotoModalOpen(true)}
                  className="w-full sm:w-auto min-w-0 min-h-[42px] px-2.5 sm:px-3.5 py-2 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold transition cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#23bcc3]/60"
                  title={isAr ? 'رفع جميع صور اليوم وتجميعها تلقائياً حسب العميل والوقت' : 'Upload all day’s photos and auto-group visits by client & time'}
                >
                  <Images className="w-3.5 h-3.5 shrink-0 text-[#0d949b] dark:text-[#4ad6dc]" />
                  <span className="truncate">{isAr ? 'دفعة صور' : 'Batch Photos'}</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={onOpenServiceRequestModal}
              className={`${!canExportReports ? 'col-span-2 sm:col-span-1' : ''} w-full sm:w-auto min-w-0 min-h-[42px] px-2.5 sm:px-3.5 py-2 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold transition cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#23bcc3]/60`}
            >
              <Wrench className="w-3.5 h-3.5 shrink-0 text-amber-500" />
              <span className="truncate">{isAr ? 'طلب خدمة' : 'New Request'}</span>
            </button>

            {canExportReports && (
              <button
                type="button"
                onClick={() => {
                  window.dispatchEvent(new CustomEvent('wingi-open-export-center', { detail: { tab: 'schedule' } }));
                }}
                className="w-full sm:w-auto min-w-0 min-h-[42px] px-2.5 sm:px-3.5 py-2 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold transition cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#23bcc3]/60"
                title={isAr ? 'تصدير الجدول الشهري بالكامل (Excel / PDF)' : 'Export Full Monthly Schedule (Excel / PDF)'}
              >
                <Download className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span className="truncate">{isAr ? 'تصدير' : 'Export'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Origin-Aware Sub-Tab Navigation Menu */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <OriginAwareMenu
            items={(
              [
                allowedSubTabs.schedule
                  ? {
                      id: 'schedule',
                      label: isAr ? 'الجدول والزيارات' : 'Schedule & Visits',
                      description: isAr ? 'المواعيد اليومية والشهرية' : 'Daily & monthly visits',
                      icon: CalendarIcon,
                      iconColorClass: 'text-[#0d949b] dark:text-[#4ad6dc]',
                      group: isAr ? 'الميدان اليوم' : 'Today',
                    }
                  : null,
                allowedSubTabs.routes
                  ? {
                      id: 'routes',
                      label: isAr ? 'مسارات السائق' : 'Driver Routes',
                      description: isAr ? 'خرائط وخطوط السير' : 'Daily dispatch & GPS map',
                      icon: Route,
                      iconColorClass: 'text-emerald-600 dark:text-emerald-400',
                      group: isAr ? 'الميدان اليوم' : 'Today',
                    }
                  : null,
                allowedSubTabs.requests
                  ? {
                      id: 'requests',
                      label: isAr ? 'طلبات الخدمة' : 'Service Requests',
                      description: isAr ? 'الطلبات الواردة من العملاء' : 'Incoming client requests',
                      icon: Wrench,
                      iconColorClass: 'text-amber-600 dark:text-amber-400',
                      badge: pendingCount > 0 ? pendingCount : serviceRequests.length,
                      badgeTone: pendingCount > 0 ? 'amber' : 'default',
                      group: isAr ? 'الطلبات والفريق' : 'Queue & Team',
                    }
                  : null,
                canViewVisitTracker
                  ? {
                      id: 'visit_tracker',
                      label: isAr ? 'متابعة الزيارات' : 'Client Visits',
                      description: isAr ? 'المسجّل والمتبقي والأشهر السابقة' : 'Logged, left & past months',
                      icon: CalendarCheck2,
                      iconColorClass: 'text-teal-600 dark:text-teal-400',
                      badge: todayStats.activeSites,
                      badgeTone: 'cyan',
                      group: isAr ? 'الطلبات والفريق' : 'Queue & Team',
                    }
                  : null,
                canViewFleetOffDays
                  ? {
                      id: 'off-days',
                      label: isAr ? 'الفريق والإجازات' : 'Team & Off-Days',
                      description: isAr ? 'الأسطول وأيام العطلات' : 'Fleet & staff off-days',
                      icon: CalendarOff,
                      iconColorClass: 'text-sky-600 dark:text-sky-400',
                      badge: offDays.length,
                      badgeTone: 'default',
                      group: isAr ? 'الطلبات والفريق' : 'Queue & Team',
                    }
                  : null,
              ] as (OriginAwareMenuItem | null)[]
            ).filter((item): item is OriginAwareMenuItem => item !== null)}
            activeId={activeSubTab}
            onSelect={(id) => handleSelectSubTab(id as RouteOpsSubTab)}
            language={isAr ? 'ar' : 'en'}
            menuTitle={isAr ? 'الجدول والميدان' : 'Schedule & Field Ops'}
            menuWidth={295}
            ariaLabel={isAr ? 'قائمة أقسام الجدول والميدان' : 'Schedule & Field Ops Sub-Tabs'}
          />
        </div>
      </div>

      {/* TAB CONTENT 1: CLIENT SERVICE REQUESTS DISPATCH */}
      {activeSubTab === 'requests' && allowedSubTabs.requests && (
        <div className="space-y-4">
          {/* Clean Filter Bar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 rounded-2xl flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'all', label: isAr ? 'الكل' : 'All', count: serviceRequests.length },
                { id: 'pending', label: isAr ? 'جديد' : 'Pending', count: pendingCount },
                { id: 'scheduled', label: isAr ? 'مجدول' : 'Scheduled', count: serviceRequests.filter((r) => r.status === 'scheduled').length },
                { id: 'completed', label: isAr ? 'مكتمل' : 'Done', count: serviceRequests.filter((r) => r.status === 'completed').length },
                { id: 'cancelled', label: isAr ? 'ملغي' : 'Cancelled', count: serviceRequests.filter((r) => r.status === 'cancelled').length },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setReqFilter(f.id as any)}
                  className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                    reqFilter === f.id
                      ? 'bg-slate-900 dark:bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span>{f.label}</span>
                  <span className={`font-mono tabular-nums text-[11px] ${reqFilter === f.id ? 'text-slate-300' : 'text-slate-400'}`}>
                    {f.count}
                  </span>
                </button>
              ))}
            </div>

            {!isReadOnlyAccountant && (
              <button
                type="button"
                onClick={onOpenServiceRequestModal}
                className="min-h-[40px] px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isAr ? 'إضافة طلب' : 'Create Request'}</span>
              </button>
            )}
          </div>

          {/* Requests List */}
          <div className="space-y-3">
            {filteredRequests.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-12 rounded-2xl text-center space-y-3">
                <Wrench className="w-10 h-10 text-slate-300 dark:text-slate-700 mx-auto" />
                <div>
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                    {isAr ? 'لا توجد طلبات خدمة هنا.' : `No ${reqFilter === 'all' ? '' : `${reqFilter} `}requests right now.`}
                  </p>
                  <p className="text-xs text-slate-400 mt-1">
                    {isAr ? 'ستظهر طلبات العملاء الجديدة هنا للموافقة والجدولة بنقرة واحدة.' : 'New client requests will show up here for 1-tap scheduling.'}
                  </p>
                </div>
              </div>
            ) : (
              filteredRequests.map((req) => {
                const isUpdating = updatingReqId === req.id;
                const chosenDispatchDate = scheduleDateInput[req.id || ''] || normalizeServiceDateISO(req.preferredDate) || getLocalDateStr();
                const StatusIcon =
                  req.status === 'completed'
                    ? CheckCircle2
                    : req.status === 'scheduled' || req.status === 'in-progress'
                      ? CalendarIcon
                      : req.status === 'cancelled'
                        ? XCircle
                        : Clock;
                const statusColor =
                  req.status === 'completed'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : req.status === 'scheduled' || req.status === 'in-progress'
                      ? 'text-indigo-600 dark:text-indigo-400'
                      : req.status === 'cancelled'
                        ? 'text-slate-400'
                        : 'text-amber-600 dark:text-amber-400';

                return (
                  <div
                    key={req.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3.5 text-left"
                  >
                    {/* Header: Client, Location & Clear Status */}
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <h4 className="text-base font-bold text-slate-900 dark:text-white">{req.clientName}</h4>
                          {req.branchName && (
                            <span className="text-xs text-slate-500 dark:text-slate-400">· {req.branchName}</span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>{req.location || 'Al Ain Site'}</span>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{req.serviceType}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {formatDateDDMMYYYY(req.preferredDate)}
                            {req.preferredTimeSlot ? ` (${req.preferredTimeSlot})` : ''}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 text-xs font-semibold shrink-0">
                        {req.priority && req.priority !== 'regular' && (
                          <span className={`inline-flex items-center gap-1 ${req.priority === 'emergency' ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'}`}>
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span className="capitalize">{req.priority}</span>
                          </span>
                        )}
                        <span className={`inline-flex items-center gap-1.5 capitalize ${statusColor}`}>
                          <StatusIcon className="w-4 h-4 shrink-0" />
                          <span>{req.status}</span>
                        </span>
                      </div>
                    </div>

                    {/* Contact + Client Notes */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                      <span className="inline-flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-slate-400" />
                        <span>{req.contactPerson || 'Site Contact'}</span>
                      </span>
                      {req.contactPhone && (
                        <a
                          href={`tel:${req.contactPhone}`}
                          className="text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-1 font-mono tabular-nums font-semibold"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          <span>{req.contactPhone}</span>
                        </a>
                      )}
                      {req.notes && (
                        <span className="text-slate-500 dark:text-slate-400 italic">
                          "{req.notes}"
                        </span>
                      )}
                    </div>

                      {/* Pricing & Action Section (Prices strictly hidden when !canSeeMoney e.g. Technician) */}
                      {canSeeMoney && (req.quotedPrice && Number(req.quotedPrice) > 0) && (
                        <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="space-y-0.5">
                            <span className="font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                              <DollarSign className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                              <span>
                                {isAr ? 'رسوم الخدمة المعتمدة (غير مجانية):' : 'Quoted Service Fee (Not Free):'}{' '}
                                <span className="font-mono tabular-nums font-extrabold">{Number(req.quotedPrice).toLocaleString()} AED</span>
                              </span>
                            </span>
                            {req.pricingNote && (
                              <p className="text-[11px] text-amber-800 dark:text-amber-300">{req.pricingNote}</p>
                            )}
                          </div>
                          {canPriceRequests && (
                            <button
                              type="button"
                              onClick={() => {
                                const resolved = resolveRequestClient(req);
                                setCopiedFeeMsg(null);
                                setPreparedFeeNotice({
                                  req,
                                  clientName: resolved.resolvedClientName,
                                  phone: resolved.resolvedPhone,
                                  amount: Number(req.quotedPrice) || 0,
                                  note: req.pricingNote || '',
                                  chosenDate: chosenDispatchDate,
                                });
                              }}
                              className="min-h-[36px] px-3 py-1.5 bg-white dark:bg-slate-900 hover:bg-amber-100 dark:hover:bg-slate-800 border border-amber-300 dark:border-amber-700 rounded-lg text-xs font-semibold text-amber-900 dark:text-amber-200 cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                              <span>{isAr ? 'الرسالة الجاهزة للعميل' : 'Prepared Fee Message'}</span>
                            </button>
                          )}
                        </div>
                      )}

                    {/* Simple 1-Tap Action Row */}
                    {!isReadOnlyAccountant && (() => {
                      const reqId = req.id || '';
                      const linkedDoneLog = getLinkedDoneLog(req);
                      const { resolvedClientId } = resolveRequestClient(req);
                      const enteredPrice = priceInput[reqId] ?? (req.quotedPrice ? String(req.quotedPrice) : '');
                      const enteredPricingNote = pricingNoteInput[reqId] ?? (req.pricingNote || '');

                      return (
                        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                          {/* Mandatory Pricing Bar for Pending / Booked Requests (Managers & Authorized Staff Only — Hidden from Technicians) */}
                          {canPriceRequests && (req.status === 'pending' || req.status === 'booked') && (
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700">
                              <div className="sm:col-span-3">
                                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                  {isAr ? 'سعر الخدمة (د.إ) *' : 'Service Price (AED) *'}
                                </label>
                                <input
                                  type="number"
                                  min="1"
                                  step="any"
                                  placeholder="e.g. 350"
                                  value={enteredPrice}
                                  onChange={(e) => setPriceInput((prev) => ({ ...prev, [reqId]: e.target.value }))}
                                  className="w-full min-h-[44px] px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                                />
                              </div>
                              <div className="sm:col-span-5">
                                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                  {isAr ? 'تفاصيل التسعير للعميل (اختياري)' : 'Fee Note for Client (Optional)'}
                                </label>
                                <input
                                  type="text"
                                  placeholder={isAr ? 'مثال: تنظيف خارج العقد + ضخ' : 'e.g. Out-of-contract pumping callout'}
                                  value={enteredPricingNote}
                                  onChange={(e) => setPricingNoteInput((prev) => ({ ...prev, [reqId]: e.target.value }))}
                                  className="w-full min-h-[44px] px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                                />
                              </div>
                              <div className="sm:col-span-4 flex items-end pt-0 sm:pt-5">
                                <SaveActionButton
                                  disabled={isUpdating}
                                  isLoading={isUpdating && updatingAction === 'price'}
                                  onClick={() => handlePriceAndNotifyClient(req)}
                                  className="w-full min-h-[44px] px-3.5 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl text-xs font-bold transition cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                                >
                                  <Send className="w-3.5 h-3.5 shrink-0" />
                                  <span>{isAr ? 'تسعير وإشعار العميل' : 'Price & Notify Client'}</span>
                                </SaveActionButton>
                              </div>
                            </div>
                          )}

                          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                            <input
                              type="text"
                              placeholder={isAr ? 'ملاحظة اختيارية للفريق...' : 'Optional note for driver...'}
                              value={adminNotesInput[reqId] || ''}
                              onChange={(e) => setAdminNotesInput({ ...adminNotesInput, [reqId]: e.target.value })}
                              className="w-full lg:flex-1 min-h-[44px] px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {(req.status === 'pending' || req.status === 'booked') && (
                                canPriceRequests ? (
                                  <>
                                    <input
                                      type="date"
                                      value={chosenDispatchDate}
                                      onChange={(e) => setScheduleDateInput((prev) => ({ ...prev, [reqId]: e.target.value }))}
                                      className="min-h-[44px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-semibold text-slate-800 dark:text-slate-100"
                                      aria-label={isAr ? 'تاريخ الزيارة' : 'Visit Date'}
                                    />
                                    <SaveActionButton
                                      disabled={isUpdating}
                                      isLoading={isUpdating && updatingAction === 'schedule'}
                                      onClick={() => handleApproveAndSchedule(req)}
                                      className="flex-1 sm:flex-initial min-h-[44px] px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                                    >
                                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                                      <span>
                                        {isAr
                                          ? `اعتماد وجدولة (${formatDateDDMMYYYY(chosenDispatchDate)})`
                                          : `Price & Schedule (${formatDateDDMMYYYY(chosenDispatchDate)})`}
                                      </span>
                                    </SaveActionButton>
                                  </>
                                ) : (
                                  <span className="text-xs font-semibold text-amber-700 dark:text-amber-400 px-2">
                                    {isAr ? 'بانتظار التسعير والموافقة من الإدارة' : 'Awaiting pricing & approval'}
                                  </span>
                                )
                              )}

                              {req.status === 'scheduled' && (
                                <>
                                  {linkedDoneLog ? (
                                    <SaveActionButton
                                      disabled={isUpdating}
                                      isLoading={isUpdating && updatingAction === 'completed'}
                                      onClick={() => handleUpdateRequestStatus(reqId, 'completed')}
                                      className="flex-1 sm:flex-initial min-h-[44px] px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                                    >
                                      <CheckCircle className="w-4 h-4 shrink-0" />
                                      <span>{isAr ? 'تأكيد الإتمام' : 'Mark Completed'}</span>
                                    </SaveActionButton>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={isUpdating}
                                      onClick={() =>
                                        openQuickVisitModal({
                                          date: chosenDispatchDate,
                                          status: 'done',
                                          clientId: resolvedClientId,
                                          serviceRequestId: reqId,
                                          linkedLogId: req.linkedServiceLogId,
                                          comments: req.serviceType
                                            ? `[Service Request ${reqId}] ${req.serviceType}${req.notes ? ` — ${req.notes}` : ''}`
                                            : '',
                                        })
                                      }
                                      className="flex-1 sm:flex-initial min-h-[44px] px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                                    >
                                      <ClipboardCheck className="w-4 h-4 shrink-0" />
                                      <span>{isAr ? 'تسجيل الزيارة لإتمام الطلب' : 'Log Visit to Complete'}</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleViewOnTrip(req.preferredDate)}
                                    className="min-h-[44px] px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                                  >
                                    <Route className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                    <span>{isAr ? 'فتح في المسار' : 'Open Route'}</span>
                                  </button>
                                </>
                              )}

                              {req.contactPhone && (
                                <a
                                  href={`https://wa.me/${req.contactPhone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                                    canSeeMoney && req.quotedPrice && Number(req.quotedPrice) > 0
                                      ? buildPreparedFeeMessage({
                                          clientName: req.clientName,
                                          serviceType: req.serviceType,
                                          dateStr: req.preferredDate,
                                          amount: Number(req.quotedPrice),
                                          note: req.pricingNote,
                                          mode: isAr ? 'ar' : 'en',
                                        })
                                      : `Hello ${req.clientName}, regarding your service request for ${req.serviceType} on ${formatDateDDMMYYYY(req.preferredDate)}: Status is ${req.status}. Thank you!`
                                  )}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="min-h-[44px] px-3.5 py-2 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 text-emerald-800 dark:text-emerald-300 rounded-xl text-xs font-semibold transition cursor-pointer border border-emerald-200 dark:border-emerald-800 flex items-center gap-1.5 whitespace-nowrap"
                                >
                                  <MessageSquare className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                  <span>WhatsApp</span>
                                </a>
                              )}

                              {req.status !== 'cancelled' && req.status !== 'completed' && canPriceRequests && (
                                <SaveActionButton
                                  disabled={isUpdating}
                                  isLoading={isUpdating && updatingAction === 'cancelled'}
                                  onClick={() => handleUpdateRequestStatus(reqId, 'cancelled')}
                                  className="min-h-[44px] px-3.5 py-2 bg-slate-50 dark:bg-slate-800 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/50 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-semibold transition cursor-pointer border border-slate-200 dark:border-slate-700 whitespace-nowrap"
                                >
                                  {isAr ? 'إلغاء' : 'Cancel'}
                                </SaveActionButton>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB CONTENT 2: SCHEDULE & VISIT LOGS */}
      {activeSubTab === 'schedule' && allowedSubTabs.schedule && (
        <Suspense
          fallback={
            <div className="min-h-[260px] flex items-center justify-center">
              <WingiLoader fullScreen={false} size="sm" />
            </div>
          }
        >
          <CalendarView
            clients={clients}
            offDays={offDays}
            serviceLogs={serviceLogs}
            userRole={currentUser.role}
            currentUser={currentUser}
            onOpenQuickVisitLog={openQuickVisitModal}
          />
        </Suspense>
      )}

      {/* TAB CONTENT 3: ROUTE ARRANGER & GPS */}
      {activeSubTab === 'routes' && allowedSubTabs.routes && (
        <Suspense
          fallback={
            <div className="min-h-[260px] flex items-center justify-center">
              <WingiLoader fullScreen={false} size="sm" />
            </div>
          }
        >
          <TripView
            clients={clients}
            serviceLogs={serviceLogs}
            offDays={offDays}
            currentUser={currentUser}
            language={language}
          />
        </Suspense>
      )}

      {/* TAB CONTENT 4: LOGISTICS & COMPANY OFF-DAYS */}
      {activeSubTab === 'off-days' && canViewFleetOffDays && (
        <Suspense
          fallback={
            <div className="min-h-[260px] flex items-center justify-center">
              <WingiLoader fullScreen={false} size="sm" />
            </div>
          }
        >
          <LogisticsManager
            offDays={offDays}
            serviceLogs={serviceLogs}
            clients={clients}
            userRole={currentUser.role}
            currentUser={currentUser}
            onSendWhatsApp={onSendWhatsApp}
          />
        </Suspense>
      )}

      {/* TAB CONTENT 5: CLIENT VISIT TRACKER (Operations Manager, Manager & Owner Only) */}
      {activeSubTab === 'visit_tracker' && canViewVisitTracker && (
        <Suspense
          fallback={
            <div className="min-h-[260px] flex items-center justify-center">
              <WingiLoader fullScreen={false} size="sm" />
            </div>
          }
        >
          <ClientVisitTracker
            clients={clients}
            serviceLogs={serviceLogs}
            offDays={offDays}
            language={language}
            canLogVisit={!isReadOnlyAccountant}
            canExportReports={canExportReports}
            onLogVisitForClient={(clientId) => {
              openQuickVisitModal({
                clientId,
                status: 'done',
                date: getLocalDateStr(),
              });
            }}
          />
        </Suspense>
      )}

      {/* Prepared Paid-Service Fee Notice Modal (Shown only for pricing-authorized staff) */}
      {canPriceRequests && preparedFeeNotice && (() => {
        const enText = buildPreparedFeeMessage({
          clientName: preparedFeeNotice.clientName,
          serviceType: preparedFeeNotice.req.serviceType,
          dateStr: preparedFeeNotice.chosenDate,
          amount: preparedFeeNotice.amount,
          note: preparedFeeNotice.note,
          mode: 'en',
        });
        const arText = buildPreparedFeeMessage({
          clientName: preparedFeeNotice.clientName,
          serviceType: preparedFeeNotice.req.serviceType,
          dateStr: preparedFeeNotice.chosenDate,
          amount: preparedFeeNotice.amount,
          note: preparedFeeNotice.note,
          mode: 'ar',
        });
        const bothText = `${enText}\n\n────────────\n\n${arText}`;
        const cleanPhone = (preparedFeeNotice.phone || '').replace(/[^0-9]/g, '');

        const handleCopyMsg = async (mode: 'en' | 'ar' | 'both', text: string) => {
          try {
            await navigator.clipboard.writeText(text);
            setCopiedFeeMsg(mode);
            showAppToast(isAr ? 'تم نسخ الرسالة الجاهزة' : 'Prepared message copied!', 'success');
          } catch {
            showAppToast('Could not copy automatically.', 'warning');
          }
        };

        return (
          <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 animate-fade-in">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl max-w-lg w-full p-5 space-y-4 text-start">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {isAr ? 'تم إشعار العميل + رسالة واتساب جاهزة' : 'Client Notified & Prepared Fee Message'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {preparedFeeNotice.clientName} ·{' '}
                    <span className="font-mono font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                      {preparedFeeNotice.amount.toLocaleString()} AED
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPreparedFeeNotice(null)}
                  className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-600 dark:text-slate-300">English Message</span>
                    <button
                      type="button"
                      onClick={() => handleCopyMsg('en', enText)}
                      className="text-indigo-600 dark:text-indigo-400 font-semibold inline-flex items-center gap-1 cursor-pointer hover:underline"
                    >
                      {copiedFeeMsg === 'en' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedFeeMsg === 'en' ? 'Copied' : 'Copy EN'}</span>
                    </button>
                  </div>
                  <p className="whitespace-pre-line text-slate-700 dark:text-slate-300 leading-relaxed">{enText}</p>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5" dir="rtl">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-600 dark:text-slate-300">الرسالة بالعربية</span>
                    <button
                      type="button"
                      onClick={() => handleCopyMsg('ar', arText)}
                      className="text-indigo-600 dark:text-indigo-400 font-semibold inline-flex items-center gap-1 cursor-pointer hover:underline"
                    >
                      {copiedFeeMsg === 'ar' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedFeeMsg === 'ar' ? 'تم النسخ' : 'نسخ العربية'}</span>
                    </button>
                  </div>
                  <p className="whitespace-pre-line text-slate-700 dark:text-slate-300 leading-relaxed">{arText}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => handleCopyMsg('both', bothText)}
                  className="min-h-[44px] px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 rounded-xl text-xs font-bold cursor-pointer flex items-center gap-1.5"
                >
                  {copiedFeeMsg === 'both' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{isAr ? 'نسخ اللغتين' : 'Copy Both'}</span>
                </button>

                {cleanPhone && (
                  <a
                    href={`https://wa.me/${cleanPhone}?text=${encodeURIComponent(bothText)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <MessageSquare className="w-4 h-4 shrink-0" />
                    <span>{isAr ? 'إرسال عبر واتساب' : 'Send via WhatsApp'}</span>
                  </a>
                )}

                <button
                  type="button"
                  onClick={() => setPreparedFeeNotice(null)}
                  className="min-h-[44px] px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  {isAr ? 'إغلاق' : 'Done'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Minimal-Step Quick Visit Log Modal */}
      <QuickVisitLogModal
        isOpen={quickModalOpen}
        onClose={() => {
          setQuickModalOpen(false);
          setQuickModalClientId(undefined);
          setQuickModalServiceRequestId(undefined);
          setQuickModalLinkedLogId(undefined);
          setQuickModalComments(undefined);
        }}
        clients={clients}
        serviceLogs={serviceLogs}
        offDays={offDays}
        currentUser={currentUser}
        userRole={currentUser.role}
        language={language}
        defaultDate={quickModalDate}
        defaultStatus={quickModalStatus}
        defaultClientId={quickModalClientId}
        defaultServiceRequestId={quickModalServiceRequestId}
        defaultLinkedLogId={quickModalLinkedLogId}
        defaultComments={quickModalComments}
        onOpenAdvanced={(target) => {
          const reqId = quickModalServiceRequestId;
          handleSelectSubTab('schedule');
          setTimeout(() => {
            window.dispatchEvent(
              new CustomEvent('wingi-open-advanced-visit-modal', {
                detail: reqId ? { ...target, serviceRequestId: reqId } : target,
              })
            );
          }, 80);
        }}
        onSaveSuccess={(info) => {
          if (info?.serviceRequestId && info.status === 'done') {
            setServiceRequests((prev) =>
              prev.map((r) =>
                r.id === info.serviceRequestId
                  ? { ...r, status: 'completed', completedAt: new Date().toISOString() }
                  : r
              )
            );
          }
          window.dispatchEvent(new Event('wingi_queue_updated'));
        }}
      />

      {/* Batch Photo Auto-Group Visit Modal (Option 5) */}
      {batchPhotoModalOpen && (
        <Suspense fallback={null}>
          <BatchPhotoLogModal
            isOpen={batchPhotoModalOpen}
            onClose={() => setBatchPhotoModalOpen(false)}
            clients={clients}
            serviceLogs={serviceLogs}
            currentUser={currentUser}
            language={language}
          />
        </Suspense>
      )}
    </div>
  );
}
