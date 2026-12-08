import React, { useState, useEffect, useMemo, Suspense } from 'react';
import { db, collection, doc, onSnapshot } from '../firebase';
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
} from 'lucide-react';
import { showAppToast } from '../utils/appToast';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import WingiLoader from './WingiLoader';
import QuickVisitLogModal from './QuickVisitLogModal';
import { getLocalDateStr } from '../utils/locationUtils';
import { batchCommitOperations, computeScheduledVisits, parseLocalDate } from '../utils/scheduleEngine';
import { normalizeServiceDateISO } from '../utils/serviceLogUtils';

const CalendarView = lazyWithRetry(() => import('./CalendarView'));
const TripView = lazyWithRetry(() => import('./TripView'));
const LogisticsManager = lazyWithRetry(() => import('./LogisticsManager'));

export type RouteOpsSubTab = 'requests' | 'schedule' | 'routes' | 'off-days';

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
  allowedSubTabs = { requests: true, schedule: true, routes: true, offDays: true },
  canExportReports = false,
}: RouteScheduleOpsProps) {
  const isAr = language === 'ar';
  const normalizedRole = (currentUser?.role || '').toLowerCase().trim();
  const isReadOnlyAccountant = normalizedRole === 'accountant';
  const canViewFleetOffDays =
    allowedSubTabs.offDays && ['manager', 'accountant', 'owner', 'hr'].includes(normalizedRole);

  const [activeSubTab, setActiveSubTab] = useState<RouteOpsSubTab>(defaultSubTab);
  const [quickModalOpen, setQuickModalOpen] = useState<boolean>(false);
  const [quickModalDate, setQuickModalDate] = useState<string | undefined>(undefined);
  const [quickModalStatus, setQuickModalStatus] = useState<ServiceLogStatus>('done');

  useEffect(() => {
    setActiveSubTab(defaultSubTab);
  }, [defaultSubTab]);

  useEffect(() => {
    const isAllowed =
      (activeSubTab === 'schedule' && allowedSubTabs.schedule) ||
      (activeSubTab === 'routes' && allowedSubTabs.routes) ||
      (activeSubTab === 'requests' && allowedSubTabs.requests) ||
      (activeSubTab === 'off-days' && canViewFleetOffDays);

    if (!isAllowed) {
      const next: RouteOpsSubTab | null = allowedSubTabs.schedule
        ? 'schedule'
        : allowedSubTabs.routes
        ? 'routes'
        : allowedSubTabs.requests
        ? 'requests'
        : canViewFleetOffDays
        ? 'off-days'
        : null;
      if (next) {
        setActiveSubTab(next);
        onSubTabChange?.(next);
      }
    }
  }, [activeSubTab, allowedSubTabs.requests, allowedSubTabs.schedule, allowedSubTabs.routes, canViewFleetOffDays]);

  const handleSelectSubTab = (sub: RouteOpsSubTab) => {
    setActiveSubTab(sub);
    onSubTabChange?.(sub);
  };

  const openQuickVisitModal = (opts?: { date?: string; status?: ServiceLogStatus }) => {
    setQuickModalDate(opts?.date || getLocalDateStr());
    setQuickModalStatus(opts?.status || 'done');
    setQuickModalOpen(true);
  };

  // Real-time Service Requests list
  const [serviceRequests, setServiceRequests] = useState<ServiceRequest[]>([]);
  const [reqFilter, setReqFilter] = useState<'all' | 'pending' | 'scheduled' | 'completed' | 'cancelled'>('all');
  const [updatingReqId, setUpdatingReqId] = useState<string | null>(null);
  const [adminNotesInput, setAdminNotesInput] = useState<{ [id: string]: string }>({});
  const [scheduleDateInput, setScheduleDateInput] = useState<Record<string, string>>({});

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

  const handleUpdateRequestStatus = async (reqId: string, newStatus: ServiceRequestStatus) => {
    if (!reqId) return;
    try {
      setUpdatingReqId(reqId);
      const nowIso = new Date().toISOString();
      const note = (adminNotesInput[reqId] || '').trim();
      const targetReq = serviceRequests.find((r) => r.id === reqId);
      const safeClientId = (targetReq?.clientId || '').trim() || `sr_client_${reqId}`;
      const safeClientName = (targetReq?.clientName || '').trim() || 'Service Request Client';
      const safeServiceType = (targetReq?.serviceType || '').trim() || 'Grease Trap Cleaning & Pumping';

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
            ...(newStatus === 'completed' ? { completedAt: nowIso } : {}),
            ...(note ? { adminNotes: note } : {}),
          },
        },
      ];

      const linkedLog = serviceLogs.find(
        (l) => (targetReq?.linkedServiceLogId && l.id === targetReq.linkedServiceLogId) || l.serviceRequestId === reqId
      );
      if (linkedLog?.id) {
        if (newStatus === 'cancelled' && linkedLog.status !== 'cancelled') {
          ops.push({
            type: 'update',
            ref: doc(db, 'service_logs', linkedLog.id),
            data: {
              status: 'cancelled',
              comments: `[Service Request Cancelled] ${note || linkedLog.comments || ''}`.trim().slice(0, 9500),
              updatedAt: nowIso,
            },
          });
        } else if (newStatus === 'completed' && linkedLog.status !== 'done') {
          ops.push({
            type: 'update',
            ref: doc(db, 'service_logs', linkedLog.id),
            data: {
              status: 'done',
              updatedAt: nowIso,
            },
          });
        }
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
    } finally {
      setUpdatingReqId(null);
    }
  };

  const handleApproveAndSchedule = async (req: ServiceRequest) => {
    const reqId = req.id || '';
    if (!reqId) {
      showAppToast('Missing service request ID.', 'error');
      return;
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
      return;
    }

    const rawDate = scheduleDateInput[reqId] || req.preferredDate || getLocalDateStr();
    const chosenDate = normalizeServiceDateISO(rawDate) || getLocalDateStr();
    const note = (adminNotesInput[reqId] || '').trim();
    const nowIso = new Date().toISOString();

    const rawCid = (req.clientId || '').trim();
    const matchedClient =
      (rawCid && clients.find((c) => c.id === rawCid)) ||
      clients.find((c) => c.name.toLowerCase().trim() === (req.clientName || '').toLowerCase().trim());

    const resolvedClientId = (matchedClient?.id || rawCid || `sr_client_${reqId}`).slice(0, 145);
    const resolvedClientName = ((matchedClient?.name || req.clientName || '').trim() || 'Service Request Client').slice(0, 290);
    const resolvedServiceType = ((req.serviceType || '').trim() || 'Grease Trap Cleaning & Pumping').slice(0, 190);
    const resolvedLocation = (req.location || matchedClient?.location || 'Al Ain, UAE').trim().slice(0, 380);
    const logComments = (
      note
        ? `[Service Request ${reqId}] ${note}`
        : `[Service Request ${reqId}] ${resolvedServiceType}${req.notes ? ` — ${req.notes}` : ''}`
    ).slice(0, 9500);

    try {
      setUpdatingReqId(reqId);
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
            updatedAt: nowIso,
            ...(note ? { adminNotes: note.slice(0, 9500) } : {}),
          },
        },
      ]);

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
                updatedAt: nowIso,
                ...(note ? { adminNotes: note } : {}),
              }
            : r
        )
      );

      try {
        sessionStorage.setItem('wingi_trip_target_date', chosenDate);
      } catch {
        // ignore storage restrictions
      }

      showAppToast(
        isAr
          ? `تمت جدولة الطلب للعميل ${resolvedClientName} بتاريخ ${chosenDate}`
          : `Dispatched ${resolvedClientName} onto Schedule & GPS Trip for ${chosenDate}`,
        'success'
      );
    } catch (err: any) {
      console.error('Error dispatching service request:', err);
      showAppToast(err?.message || 'Failed to schedule service request. Check permissions or network.', 'error');
    } finally {
      setUpdatingReqId(null);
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
    <div id="route-schedule-operations-window" className="space-y-5 text-slate-800 dark:text-slate-100 animate-fade-in">
      {/* Unified Clean Field Ops Header & Navigation */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
              {isAr ? 'العمليات الميدانية والجدول' : 'Field Ops & Schedule'}
            </h2>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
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
                    {isAr ? 'طلب جديد بانتظار المراجعة' : 'pending requests'}
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Primary + Secondary Header Actions */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!isReadOnlyAccountant && (
              <button
                type="button"
                onClick={() => openQuickVisitModal()}
                className="min-h-[44px] px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer flex items-center gap-2 shadow-xs active:scale-[0.99] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>{isAr ? 'تسجيل زيارة جديدة' : 'New Visit Log'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenServiceRequestModal}
              className="min-h-[44px] px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <Wrench className="w-3.5 h-3.5 text-amber-500" />
              <span>{isAr ? 'طلب خدمة' : 'Request Service'}</span>
            </button>

            {canExportReports && (
              <button
                type="button"
                onClick={() => {
                  window.dispatchEvent(new CustomEvent('wingi-open-export-center', { detail: { tab: 'schedule' } }));
                }}
                className="min-h-[44px] px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                title={isAr ? 'تصدير الجدول الشهري بالكامل (Excel / PDF)' : 'Export Full Monthly Schedule (Excel / PDF)'}
              >
                <Download className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>{isAr ? 'تصدير' : 'Export'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Clean Segmented Sub-Tab Switcher */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-1.5">
          {allowedSubTabs.schedule && (
            <button
              type="button"
              onClick={() => handleSelectSubTab('schedule')}
              className={`min-h-[40px] px-3.5 py-2 text-xs font-semibold transition rounded-xl cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeSubTab === 'schedule'
                  ? 'bg-slate-900 dark:bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <CalendarIcon className={`w-4 h-4 ${activeSubTab === 'schedule' ? 'text-indigo-300 dark:text-indigo-100' : 'text-slate-400'}`} />
              <span>{isAr ? 'الجدول وسجل الزيارات' : 'Schedule & Visits'}</span>
            </button>
          )}

          {allowedSubTabs.routes && (
            <button
              type="button"
              onClick={() => handleSelectSubTab('routes')}
              className={`min-h-[40px] px-3.5 py-2 text-xs font-semibold transition rounded-xl cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeSubTab === 'routes'
                  ? 'bg-slate-900 dark:bg-emerald-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Route className={`w-4 h-4 ${activeSubTab === 'routes' ? 'text-emerald-300 dark:text-white' : 'text-slate-400'}`} />
              <span>{isAr ? 'مسارات GPS والرحلة' : 'GPS Routes'}</span>
            </button>
          )}

          {allowedSubTabs.requests && (
            <button
              type="button"
              onClick={() => handleSelectSubTab('requests')}
              className={`min-h-[40px] px-3.5 py-2 text-xs font-semibold transition rounded-xl cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeSubTab === 'requests'
                  ? 'bg-slate-900 dark:bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Wrench className={`w-4 h-4 ${activeSubTab === 'requests' ? 'text-amber-300' : 'text-slate-400'}`} />
              <span>{isAr ? 'طلبات الخدمة' : 'Service Requests'}</span>
              <span
                className={`font-mono tabular-nums text-[11px] ${
                  activeSubTab === 'requests'
                    ? 'text-slate-300'
                    : pendingCount > 0
                      ? 'text-amber-600 dark:text-amber-400 font-bold'
                      : 'text-slate-400'
                }`}
              >
                {pendingCount > 0 ? pendingCount : serviceRequests.length}
              </span>
            </button>
          )}

          {canViewFleetOffDays && (
            <button
              type="button"
              onClick={() => handleSelectSubTab('off-days')}
              className={`min-h-[40px] px-3.5 py-2 text-xs font-semibold transition rounded-xl cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeSubTab === 'off-days'
                  ? 'bg-slate-900 dark:bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <CalendarOff className={`w-4 h-4 ${activeSubTab === 'off-days' ? 'text-amber-300' : 'text-slate-400'}`} />
              <span>{isAr ? 'العطلات والأسطول' : 'Fleet & Off-Days'}</span>
              <span
                className={`font-mono tabular-nums text-[11px] ${
                  activeSubTab === 'off-days' ? 'text-slate-300' : 'text-slate-400'
                }`}
              >
                {offDays.length}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* TAB CONTENT 1: CLIENT SERVICE REQUESTS DISPATCH */}
      {activeSubTab === 'requests' && allowedSubTabs.requests && (
        <div className="space-y-4">
          {/* Clean Filter Bar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 rounded-xl flex flex-wrap items-center gap-1.5">
            {[
              { id: 'all', label: isAr ? 'الكل' : 'All', count: serviceRequests.length },
              { id: 'pending', label: isAr ? 'قيد الانتظار' : 'Pending', count: pendingCount },
              { id: 'scheduled', label: isAr ? 'مجدول' : 'Scheduled', count: serviceRequests.filter((r) => r.status === 'scheduled').length },
              { id: 'completed', label: isAr ? 'مكتمل' : 'Completed', count: serviceRequests.filter((r) => r.status === 'completed').length },
              { id: 'cancelled', label: isAr ? 'ملغي' : 'Cancelled', count: serviceRequests.filter((r) => r.status === 'cancelled').length },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setReqFilter(f.id as any)}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 ${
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

          {/* Requests List */}
          <div className="space-y-3">
            {filteredRequests.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-12 rounded-2xl text-center space-y-2">
                <Wrench className="w-10 h-10 text-slate-300 dark:text-slate-700 mx-auto" />
                <p className="text-sm font-semibold text-slate-600 dark:text-slate-400">
                  {isAr ? 'لا توجد طلبات خدمة ضمن هذا التصنيف.' : `No service requests for "${reqFilter}".`}
                </p>
              </div>
            ) : (
              filteredRequests.map((req) => {
                const isUpdating = updatingReqId === req.id;
                const statusDotColor =
                  req.status === 'completed'
                    ? 'bg-emerald-500'
                    : req.status === 'scheduled' || req.status === 'in-progress'
                      ? 'bg-indigo-500'
                      : req.status === 'cancelled'
                        ? 'bg-slate-400'
                        : 'bg-amber-500';

                return (
                  <div
                    key={req.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 text-left"
                  >
                    {/* Header */}
                    <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-bold text-slate-900 dark:text-white">{req.clientName}</h4>
                          {req.branchName && (
                            <span className="text-xs text-slate-500 dark:text-slate-400">· {req.branchName}</span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-slate-400" />
                            {req.location || 'Al Ain Site'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-[11px]">{req.id}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 text-xs font-semibold shrink-0">
                        {req.priority && req.priority !== 'regular' && (
                          <span className={req.priority === 'emergency' ? 'text-rose-600 dark:text-rose-400 uppercase' : 'text-amber-600 dark:text-amber-400 uppercase'}>
                            {req.priority}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200 capitalize">
                          <span className={`w-2 h-2 rounded-full ${statusDotColor}`} />
                          {req.status}
                        </span>
                      </div>
                    </div>

                    {/* Details Strip */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                      <div>
                        <span className="text-[11px] text-slate-400 block">{isAr ? 'نوع الخدمة' : 'Service'}</span>
                        <span className="font-semibold text-slate-900 dark:text-white mt-0.5 block">{req.serviceType}</span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-400 block">{isAr ? 'التاريخ المفضل' : 'Preferred Date'}</span>
                        <span className="font-semibold text-slate-800 dark:text-slate-200 font-mono tabular-nums mt-0.5 block">
                          {req.preferredDate}
                          {req.preferredTimeSlot ? ` (${req.preferredTimeSlot})` : ''}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-400 block">{isAr ? 'جهة الاتصال' : 'Contact'}</span>
                        <span className="font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5 mt-0.5">
                          <User className="w-3.5 h-3.5 text-slate-400" />
                          <span>{req.contactPerson || 'Site Manager'}</span>
                          {req.contactPhone && (
                            <a
                              href={`tel:${req.contactPhone}`}
                              className="text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center gap-0.5 font-mono"
                            >
                              <Phone className="w-3 h-3" />
                              <span>{req.contactPhone}</span>
                            </a>
                          )}
                        </span>
                      </div>
                    </div>

                    {req.notes && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 px-3.5 py-2.5 rounded-xl">
                        "{req.notes}"
                      </p>
                    )}

                    {/* Action Bar */}
                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
                      <input
                        type="text"
                        placeholder={isAr ? 'إضافة ملاحظة تشغيلية...' : 'Add operations note...'}
                        value={adminNotesInput[req.id || ''] || ''}
                        onChange={(e) => setAdminNotesInput({ ...adminNotesInput, [req.id || '']: e.target.value })}
                        className="flex-1 min-w-[200px] min-h-[40px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {(req.status === 'pending' || req.status === 'booked') && (
                          <>
                            <input
                              type="date"
                              value={scheduleDateInput[req.id || ''] || normalizeServiceDateISO(req.preferredDate) || getLocalDateStr()}
                              onChange={(e) => setScheduleDateInput((prev) => ({ ...prev, [req.id || '']: e.target.value }))}
                              className="min-h-[40px] px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-semibold text-slate-800 dark:text-slate-100"
                              title={isAr ? 'تاريخ الجدولة' : 'Dispatch Date'}
                            />
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => handleApproveAndSchedule(req)}
                              className="min-h-[40px] px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                            >
                              <CheckCircle2 className="w-4 h-4" />
                              <span>{isUpdating ? (isAr ? 'جاري الجدولة...' : 'Scheduling...') : isAr ? 'اعتماد وجدولة' : 'Approve & Schedule'}</span>
                            </button>
                          </>
                        )}

                        {req.status === 'scheduled' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleViewOnTrip(req.preferredDate)}
                              className="min-h-[40px] px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                            >
                              <Route className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                              <span>{isAr ? 'عرض في الرحلة' : 'View on Trip'}</span>
                            </button>
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => handleUpdateRequestStatus(req.id || '', 'completed')}
                              className="min-h-[40px] px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                            >
                              <CheckCircle className="w-4 h-4" />
                              <span>{isAr ? 'تم التنفيذ' : 'Mark Completed'}</span>
                            </button>
                          </>
                        )}

                        {req.status !== 'cancelled' && (
                          <button
                            type="button"
                            disabled={isUpdating}
                            onClick={() => handleUpdateRequestStatus(req.id || '', 'cancelled')}
                            className="min-h-[40px] px-3 py-2 bg-slate-50 dark:bg-slate-800 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/50 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-semibold transition cursor-pointer border border-slate-200 dark:border-slate-700"
                          >
                            {isAr ? 'إلغاء' : 'Cancel'}
                          </button>
                        )}

                        {req.contactPhone && (
                          <a
                            href={`https://wa.me/${req.contactPhone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                              `Hello ${req.clientName}, regarding your service request (${req.id}) for ${req.serviceType} on ${req.preferredDate}: Status is currently [${req.status.toUpperCase()}]. Thank you!`
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[40px] px-3 py-2 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 text-emerald-800 dark:text-emerald-300 rounded-xl text-xs font-semibold transition cursor-pointer border border-emerald-200 dark:border-emerald-800 flex items-center gap-1.5"
                          >
                            <MessageSquare className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span>WhatsApp</span>
                          </a>
                        )}
                      </div>
                    </div>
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

      {/* Minimal-Step Quick Visit Log Modal */}
      <QuickVisitLogModal
        isOpen={quickModalOpen}
        onClose={() => setQuickModalOpen(false)}
        clients={clients}
        serviceLogs={serviceLogs}
        offDays={offDays}
        currentUser={currentUser}
        userRole={currentUser.role}
        language={language}
        defaultDate={quickModalDate}
        defaultStatus={quickModalStatus}
        onOpenAdvanced={(target) => {
          handleSelectSubTab('schedule');
          setTimeout(() => {
            window.dispatchEvent(new CustomEvent('wingi-open-advanced-visit-modal', { detail: target }));
          }, 80);
        }}
        onSaveSuccess={() => {
          window.dispatchEvent(new Event('wingi_queue_updated'));
        }}
      />
    </div>
  );
}
