import React, { useState, useEffect, Suspense } from 'react';
import { db, collection, doc, onSnapshot } from '../firebase';
import { Client, OffDay, ServiceLog, ServiceRequest, ServiceRequestStatus, UserProfile } from '../types';
import { Route, Calendar as CalendarIcon, Wrench, Plus, CheckCircle2, CheckCircle, MapPin, Phone, User, MessageSquare, Sparkles, CalendarOff, Download } from 'lucide-react';
import { showAppToast } from '../utils/appToast';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import WingiLoader from './WingiLoader';
import { getLocalDateStr } from '../utils/locationUtils';
import { batchCommitOperations } from '../utils/scheduleEngine';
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
  onSendWhatsApp?: (client: Client, template?: 'service_completed' | 'service_scheduled' | 'onboarding' | 'payment_reminder' | 'portal_instructions' | 'feedback_request' | 'compliance_alert' | 'custom') => void;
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
  canExportReports = false
}: RouteScheduleOpsProps) {
  const normalizedRole = (currentUser?.role || '').toLowerCase().trim();
  const canViewFleetOffDays =
    allowedSubTabs.offDays && ['manager', 'accountant', 'owner', 'hr'].includes(normalizedRole);

  const [activeSubTab, setActiveSubTab] = useState<RouteOpsSubTab>(defaultSubTab);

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
  
  // Real-time Service Requests list
  const [serviceRequests, setServiceRequests] = useState<ServiceRequest[]>([]);
  const [reqFilter, setReqFilter] = useState<'all' | 'pending' | 'scheduled' | 'completed' | 'cancelled'>('all');
  const [updatingReqId, setUpdatingReqId] = useState<string | null>(null);
  const [adminNotesInput, setAdminNotesInput] = useState<{ [id: string]: string }>({});
  const [scheduleDateInput, setScheduleDateInput] = useState<Record<string, string>>({});

  useEffect(() => {
    try {
      const unsub = onSnapshot(collection(db, 'service_requests'), (snapshot) => {
        const list: ServiceRequest[] = [];
        snapshot.forEach((docSnap) => {
          list.push({ id: docSnap.id, ...docSnap.data() } as ServiceRequest);
        });
        list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        setServiceRequests(list);
      }, (err) => {
        console.warn('service_requests listener error in RouteScheduleOps:', err);
      });
      return () => unsub();
    } catch (e) {
      console.error('Error listening to service_requests:', e);
    }
  }, []);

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

      // Two-way sync linked service log when completing or cancelling a dispatched request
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
        language === 'ar' ? 'تم تحديث حالة الطلب والمزامنة.' : `Request updated to ${newStatus}.`,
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

    // Duplicate dispatch guard
    const existingDispatch =
      Boolean(req.linkedServiceLogId) ||
      req.status === 'scheduled' ||
      serviceLogs.some((l) => l.serviceRequestId === reqId);
    if (existingDispatch) {
      showAppToast(
        language === 'ar' ? 'هذا الطلب مجدول مسبقاً في سجل الزيارات.' : 'This service request is already scheduled and linked to a visit log.',
        'warning'
      );
      return;
    }

    const rawDate = scheduleDateInput[reqId] || req.preferredDate || getLocalDateStr();
    const chosenDate = normalizeServiceDateISO(rawDate) || getLocalDateStr();
    const note = (adminNotesInput[reqId] || '').trim();
    const nowIso = new Date().toISOString();

    // Match client directory if request came from public/unlisted flow with matching name
    const rawCid = (req.clientId || '').trim();
    const matchedClient =
      (rawCid && clients.find((c) => c.id === rawCid)) ||
      clients.find((c) => c.name.toLowerCase().trim() === (req.clientName || '').toLowerCase().trim());

    const resolvedClientId = (matchedClient?.id || rawCid || `sr_client_${reqId}`).slice(0, 145);
    const resolvedClientName = ((matchedClient?.name || req.clientName || '').trim() || 'Service Request Client').slice(0, 290);
    const resolvedServiceType = ((req.serviceType || '').trim() || 'Grease Trap Cleaning & Pumping').slice(0, 190);
    const resolvedLocation = ((req.location || matchedClient?.location || 'Al Ain, UAE').trim()).slice(0, 380);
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
        language === 'ar'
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

  return (
    <div id="route-schedule-operations-window" className="space-y-6 text-slate-800 dark:text-slate-100 animate-fade-in">
      {/* Main Tab Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between border border-slate-200 dark:border-slate-800 gap-2 bg-white dark:bg-slate-900 p-2 rounded-2xl shadow-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Tab 1: Monthly Schedule */}
          {allowedSubTabs.schedule && (
            <button
              type="button"
              onClick={() => handleSelectSubTab('schedule')}
              className={`px-4 py-2.5 text-xs font-black uppercase tracking-wider transition-all duration-150 rounded-xl cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeSubTab === 'schedule'
                  ? 'bg-slate-900 dark:bg-indigo-600 text-white shadow-md'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <CalendarIcon className={`w-4 h-4 ${activeSubTab === 'schedule' ? 'text-indigo-300' : 'text-indigo-600 dark:text-indigo-400'}`} />
              <span>{language === 'ar' ? 'الجدول الشهري' : 'Monthly Schedule'}</span>
            </button>
          )}

          {/* Tab 2: GPS Routes & Trip */}
          {allowedSubTabs.routes && (
            <button
              type="button"
              onClick={() => handleSelectSubTab('routes')}
              className={`px-4 py-2.5 text-xs font-black uppercase tracking-wider transition-all duration-150 rounded-xl cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeSubTab === 'routes'
                  ? 'bg-emerald-600 text-white shadow-md'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Route className={`w-4 h-4 ${activeSubTab === 'routes' ? 'text-white' : 'text-emerald-600 dark:text-emerald-400'}`} />
              <span>{language === 'ar' ? 'ترتيب المسارات' : 'GPS Routes & Trip'}</span>
            </button>
          )}

          {/* Tab 3: Service Request */}
          {allowedSubTabs.requests && (
            <button
              type="button"
              onClick={() => handleSelectSubTab('requests')}
              className={`px-4 py-2.5 text-xs font-black uppercase tracking-wider transition-all duration-150 rounded-xl cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeSubTab === 'requests'
                  ? 'bg-slate-900 dark:bg-indigo-600 text-white shadow-md'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Wrench className={`w-4 h-4 ${activeSubTab === 'requests' ? 'text-amber-400' : 'text-amber-500'}`} />
              <span>{language === 'ar' ? 'طلبات الخدمة' : 'Service Request'}</span>
              {pendingCount > 0 ? (
                <span className="bg-amber-500 text-slate-950 text-[9px] px-2 py-0.5 rounded-full font-mono tabular-nums font-black">
                  {pendingCount} NEW
                </span>
              ) : (
                <span className="bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[9px] px-2 py-0.5 rounded-full font-mono tabular-nums font-bold">
                  {serviceRequests.length}
                </span>
              )}
            </button>
          )}

          {/* Tab 4: Fleet & Off-Days (manager, accountant, owner, hr only) */}
          {canViewFleetOffDays && (
            <button
              type="button"
              onClick={() => handleSelectSubTab('off-days')}
              className={`px-4 py-2.5 text-xs font-black uppercase tracking-wider transition-all duration-150 rounded-xl cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                activeSubTab === 'off-days'
                  ? 'bg-slate-900 dark:bg-indigo-600 text-white shadow-md'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <CalendarOff className="w-4 h-4 text-amber-500" />
              <span>{language === 'ar' ? 'اللوجستيات والعطلات' : 'Fleet & Off-Days'}</span>
              <span className="bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[9px] px-2 py-0.5 rounded-full font-mono tabular-nums font-bold">
                {offDays.length}
              </span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">

          {canExportReports && (
            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(new CustomEvent('wingi-open-export-center', { detail: { tab: 'schedule' } }));
              }}
              className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer flex items-center gap-1.5 shadow-xs active:scale-95 whitespace-nowrap shrink-0"
              title={language === 'ar' ? 'تصدير الجدول الشهري بالكامل (Excel / PDF)' : 'Export Full Monthly Schedule (Excel / PDF)'}
            >
              <Download className="w-3.5 h-3.5" />
              <span>{language === 'ar' ? 'تصدير الجدول' : 'Export Schedule'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenServiceRequestModal}
            className="px-3.5 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer flex items-center gap-1.5 shadow-xs active:scale-95 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4 font-bold" />
            <span>{language === 'ar' ? 'طلب خدمة جديد' : 'Request a Service'}</span>
          </button>
        </div>
      </div>

      {/* TAB CONTENT: 1. CLIENT SERVICE REQUESTS DISPATCH */}
      {activeSubTab === 'requests' && allowedSubTabs.requests && (
        <div className="space-y-6">
          
          {/* Filter Pills */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
            <div className="flex flex-wrap items-center gap-2">
              {[
                { id: 'all', label: 'All Requests', count: serviceRequests.length },
                { id: 'pending', label: 'Pending Review', count: pendingCount, alert: true },
                { id: 'scheduled', label: 'Scheduled & Assigned', count: serviceRequests.filter(r => r.status === 'scheduled').length },
                { id: 'completed', label: 'Completed', count: serviceRequests.filter(r => r.status === 'completed').length },
                { id: 'cancelled', label: 'Cancelled', count: serviceRequests.filter(r => r.status === 'cancelled').length },
              ].map((f) => (
                <button
                  key={f.id}
                  onClick={() => setReqFilter(f.id as any)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-black transition cursor-pointer flex items-center gap-1.5 ${
                    reqFilter === f.id
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <span>{f.label}</span>
                  <span className={`text-[9px] px-1.5 py-0.2 rounded-full font-mono ${
                    reqFilter === f.id ? 'bg-indigo-700 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                  }`}>
                    {f.count}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Requests List */}
          <div className="space-y-4">
            {serviceRequests.filter(r => reqFilter === 'all' || r.status === reqFilter).length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-12 rounded-3xl text-center space-y-3">
                <Wrench className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-xs font-extrabold text-slate-500 dark:text-slate-400">
                  No service requests found for filter "{reqFilter}".
                </p>
              </div>
            ) : (
              serviceRequests
                .filter(r => reqFilter === 'all' || r.status === reqFilter)
                .map((req) => {
                  const isUpdating = updatingReqId === req.id;

                  return (
                    <div
                      key={req.id}
                      className={`bg-white dark:bg-slate-900 border rounded-3xl p-6 space-y-4 transition shadow-xs text-left ${
                        req.status === 'pending' || req.status === 'booked'
                          ? 'border-amber-300 bg-amber-50/20 dark:bg-amber-950/20 dark:border-amber-700'
                          : req.status === 'scheduled'
                          ? 'border-indigo-200 bg-indigo-50/20 dark:bg-indigo-950/20 dark:border-indigo-800'
                          : req.status === 'completed'
                          ? 'border-emerald-200 bg-emerald-50/20 dark:bg-emerald-950/20 dark:border-emerald-800'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      {/* Top Bar */}
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                        <div className="flex items-center gap-3">
                          <span className="text-xs font-mono font-black bg-slate-900 dark:bg-slate-800 text-white px-2.5 py-1 rounded-lg">
                            {req.id}
                          </span>
                          <div>
                            <h4 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                              <span>{req.clientName}</span>
                              {req.branchName && (
                                <span className="text-xs font-normal text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                                  Branch: {req.branchName}
                                </span>
                              )}
                            </h4>
                            <span className="text-[10.5px] text-slate-500 dark:text-slate-400 flex items-center gap-1 font-medium mt-0.5">
                              <MapPin className="w-3 h-3 text-indigo-500" />
                              <span>{req.location || 'Al Ain Site'}</span>
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <span className={`text-[10px] font-black uppercase tracking-wider px-3 py-1 rounded-full border whitespace-nowrap ${
                            req.priority === 'emergency'
                              ? 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950 dark:text-rose-300 dark:border-rose-800'
                              : req.priority === 'urgent'
                              ? 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-800'
                              : 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                          }`}>
                            {req.priority === 'emergency' ? '🚨 EMERGENCY' : req.priority === 'urgent' ? '⚡ URGENT' : '📅 REGULAR'}
                          </span>

                          <span className={`text-[10px] font-black uppercase tracking-wider px-3 py-1 rounded-full border ${
                            req.status === 'completed'
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-800'
                              : req.status === 'scheduled' || req.status === 'in-progress'
                              ? 'bg-indigo-100 text-indigo-800 border-indigo-300 dark:bg-indigo-950 dark:text-indigo-300 dark:border-indigo-800'
                              : req.status === 'cancelled'
                              ? 'bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
                              : 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-800'
                          }`}>
                            {req.status}
                          </span>
                        </div>
                      </div>

                      {/* Info grid */}
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-slate-50 dark:bg-slate-800/60 p-4 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 text-xs">
                        <div className="space-y-1">
                          <span className="text-[9px] font-mono uppercase tracking-wider text-slate-400 dark:text-slate-500 font-bold block">Service Category</span>
                          <span className="font-extrabold text-slate-900 dark:text-white block">{req.serviceType}</span>
                        </div>

                        <div className="space-y-1">
                          <span className="text-[9px] font-mono uppercase tracking-wider text-slate-400 dark:text-slate-500 font-bold block">Preferred Schedule</span>
                          <span className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1">
                            <CalendarIcon className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                            <span>{req.preferredDate}</span>
                            {req.preferredTimeSlot && <span className="font-mono text-slate-500 dark:text-slate-400">({req.preferredTimeSlot})</span>}
                          </span>
                        </div>

                        <div className="space-y-1">
                          <span className="text-[9px] font-mono uppercase tracking-wider text-slate-400 dark:text-slate-500 font-bold block">Site Contact</span>
                          <span className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1">
                            <User className="w-3.5 h-3.5 text-slate-500" />
                            <span>{req.contactPerson || 'Site Manager'}</span>
                            {req.contactPhone && (
                              <a
                                href={`tel:${req.contactPhone}`}
                                className="ml-1 text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-0.5 font-mono"
                              >
                                <Phone className="w-3 h-3" />
                                <span>{req.contactPhone}</span>
                              </a>
                            )}
                          </span>
                        </div>
                      </div>

                      {req.notes && (
                        <div className="text-xs bg-amber-50/60 dark:bg-amber-950/40 border border-amber-200/60 dark:border-amber-800/60 p-3 rounded-xl font-medium text-amber-900 dark:text-amber-200">
                          <span className="font-bold uppercase tracking-wider text-[9px] block text-amber-700 dark:text-amber-400 font-mono">Request Notes:</span>
                          <p className="mt-0.5">"{req.notes}"</p>
                        </div>
                      )}

                      {/* Action Bar */}
                      <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex-1 min-w-[240px]">
                          <input
                            type="text"
                            placeholder="Add operations note or team dispatch assignment..."
                            value={adminNotesInput[req.id || ''] || ''}
                            onChange={(e) => setAdminNotesInput({ ...adminNotesInput, [req.id || '']: e.target.value })}
                            className="w-full px-3.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {(req.status === 'pending' || req.status === 'booked') && (
                            <>
                              <input
                                type="date"
                                value={scheduleDateInput[req.id || ''] || normalizeServiceDateISO(req.preferredDate) || getLocalDateStr()}
                                onChange={(e) => setScheduleDateInput(prev => ({ ...prev, [req.id || '']: e.target.value }))}
                                className="px-2.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-indigo-500"
                                title={language === 'ar' ? 'تاريخ الجدولة' : 'Dispatch Date'}
                              />
                              <button
                                type="button"
                                disabled={isUpdating}
                                onClick={() => handleApproveAndSchedule(req)}
                                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer flex items-center gap-1.5 shadow-xs disabled:opacity-50 whitespace-nowrap shrink-0"
                              >
                                <CheckCircle2 className="w-4 h-4 text-amber-300" />
                                <span>
                                  {isUpdating
                                    ? (language === 'ar' ? 'جاري الجدولة...' : 'Scheduling...')
                                    : (language === 'ar' ? 'اعتماد وجدولة' : 'Approve & Schedule')}
                                </span>
                              </button>
                            </>
                          )}

                          {req.status === 'scheduled' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleSelectSubTab('schedule')}
                                className="px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
                              >
                                <CalendarIcon className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                                <span>{language === 'ar' ? 'الجدول الشهري' : 'Schedule'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleViewOnTrip(req.preferredDate)}
                                className="px-3.5 py-2 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
                              >
                                <Route className="w-3.5 h-3.5" />
                                <span>{language === 'ar' ? 'عرض في الرحلة' : 'View on Trip'}</span>
                              </button>
                              <button
                                type="button"
                                disabled={isUpdating}
                                onClick={() => handleUpdateRequestStatus(req.id || '', 'completed')}
                                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer flex items-center gap-1.5 shadow-xs disabled:opacity-50 whitespace-nowrap shrink-0"
                              >
                                <CheckCircle className="w-4 h-4" />
                                <span>{language === 'ar' ? 'تم التنفيذ' : 'Mark Completed'}</span>
                              </button>
                            </>
                          )}

                          {req.status !== 'cancelled' && (
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => handleUpdateRequestStatus(req.id || '', 'cancelled')}
                              className="px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold transition cursor-pointer border border-slate-200 dark:border-slate-700"
                            >
                              Cancel Request
                            </button>
                          )}

                          <a
                            href={`https://wa.me/${(req.contactPhone || '').replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                              `Hello ${req.clientName}, regarding your service request (${req.id}) for ${req.serviceType} on ${req.preferredDate}: Status is currently [${req.status.toUpperCase()}]. Thank you!`
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-2 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 text-emerald-800 dark:text-emerald-300 rounded-xl text-xs font-bold transition cursor-pointer border border-emerald-200 dark:border-emerald-800 flex items-center gap-1.5"
                          >
                            <MessageSquare className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                            <span>WhatsApp</span>
                          </a>
                        </div>
                      </div>
                    </div>
                  );
                })
            )}
          </div>
        </div>
      )}

      {/* TAB CONTENT: 2. MONTHLY SCHEDULE PLANNER */}
      {activeSubTab === 'schedule' && allowedSubTabs.schedule && (
        <div className="space-y-4">
          {normalizedRole !== 'technician' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
              <div className="lg:col-span-8 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 p-4 rounded-2xl flex items-center justify-between text-xs text-indigo-900 dark:text-indigo-200">
                <div className="flex items-center gap-2.5">
                  <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <span>
                    <strong>Monthly Schedule Editor:</strong> Arrange, reschedule, or override visit logs across active contracts. Company off-days automatically skip pending visits.
                  </span>
                </div>
              </div>

              <div className="lg:col-span-4 grid grid-cols-2 gap-3">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-4 py-3 flex flex-col justify-center">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Est. Monthly Visits</span>
                  <span className="text-lg font-black font-mono tabular-nums text-indigo-600 dark:text-indigo-400">
                    {clients.filter(c => c.status === 'active').reduce((sum, c) => sum + (parseInt(c.frequency, 10) || 0), 0)} / mo
                  </span>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-4 py-3 flex flex-col justify-center">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Active Sites</span>
                  <span className="text-lg font-black font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                    {clients.filter(c => c.status === 'active').length}
                  </span>
                </div>
              </div>
            </div>
          )}
          
          <Suspense fallback={<div className="min-h-[260px] flex items-center justify-center"><WingiLoader fullScreen={false} size="sm" /></div>}>
            <CalendarView
              clients={clients}
              offDays={offDays}
              serviceLogs={serviceLogs}
              userRole={currentUser.role}
              currentUser={currentUser}
            />
          </Suspense>
        </div>
      )}

      {/* TAB CONTENT: 3. ROUTE ARRANGER & GPS */}
      {activeSubTab === 'routes' && allowedSubTabs.routes && (
        <div className="space-y-4">
          <Suspense fallback={<div className="min-h-[260px] flex items-center justify-center"><WingiLoader fullScreen={false} size="sm" /></div>}>
            <TripView
              clients={clients}
              serviceLogs={serviceLogs}
              offDays={offDays}
              currentUser={currentUser}
              language={language}
            />
          </Suspense>
        </div>
      )}

      {/* TAB CONTENT: 4. LOGISTICS & COMPANY OFF-DAYS */}
      {activeSubTab === 'off-days' && canViewFleetOffDays && (
        <Suspense fallback={<div className="min-h-[260px] flex items-center justify-center"><WingiLoader fullScreen={false} size="sm" /></div>}>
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

    </div>
  );
}
