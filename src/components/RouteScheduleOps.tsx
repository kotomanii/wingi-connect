import React, { useState, useEffect, lazy, Suspense } from 'react';
import { db, collection, doc, updateDoc, onSnapshot } from '../firebase';
import { Client, OffDay, ServiceLog, ServiceRequest, ServiceRequestStatus, UserProfile } from '../types';
import { Route, Calendar as CalendarIcon, Wrench, Layers, Plus, CheckCircle2, CheckCircle, MapPin, Phone, User, MessageSquare, AlertCircle, Sparkles, Filter, RefreshCw, CalendarOff, Download } from 'lucide-react';
import { showAppToast } from '../utils/appToast';
import WingiLoader from './WingiLoader';

const CalendarView = lazy(() => import('./CalendarView'));
const TripView = lazy(() => import('./TripView'));
const LogisticsManager = lazy(() => import('./LogisticsManager'));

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
  defaultSubTab = 'requests',
  onSubTabChange,
  allowedSubTabs = { requests: true, schedule: true, routes: true, offDays: true },
  canExportReports = false
}: RouteScheduleOpsProps) {
  const [activeSubTab, setActiveSubTab] = useState<RouteOpsSubTab>(defaultSubTab);

  useEffect(() => {
    setActiveSubTab(defaultSubTab);
  }, [defaultSubTab]);

  useEffect(() => {
    const isAllowed =
      (activeSubTab === 'requests' && allowedSubTabs.requests) ||
      (activeSubTab === 'schedule' && allowedSubTabs.schedule) ||
      (activeSubTab === 'routes' && allowedSubTabs.routes) ||
      (activeSubTab === 'off-days' && allowedSubTabs.offDays);

    if (!isAllowed) {
      const next: RouteOpsSubTab | null = allowedSubTabs.requests
        ? 'requests'
        : allowedSubTabs.schedule
        ? 'schedule'
        : allowedSubTabs.routes
        ? 'routes'
        : allowedSubTabs.offDays
        ? 'off-days'
        : null;
      if (next) {
        setActiveSubTab(next);
        onSubTabChange?.(next);
      }
    }
  }, [activeSubTab, allowedSubTabs.requests, allowedSubTabs.schedule, allowedSubTabs.routes, allowedSubTabs.offDays]);

  const handleSelectSubTab = (sub: RouteOpsSubTab) => {
    setActiveSubTab(sub);
    onSubTabChange?.(sub);
  };
  
  // Real-time Service Requests list
  const [serviceRequests, setServiceRequests] = useState<ServiceRequest[]>([]);
  const [reqFilter, setReqFilter] = useState<'all' | 'pending' | 'scheduled' | 'completed' | 'cancelled'>('all');
  const [updatingReqId, setUpdatingReqId] = useState<string | null>(null);
  const [adminNotesInput, setAdminNotesInput] = useState<{ [id: string]: string }>({});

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
    try {
      setUpdatingReqId(reqId);
      const note = adminNotesInput[reqId] || '';
      const reqRef = doc(db, 'service_requests', reqId);
      await updateDoc(reqRef, {
        status: newStatus,
        updatedAt: new Date().toISOString(),
        ...(note ? { adminNotes: note } : {})
      });
    } catch (err) {
      console.error('Error updating service request:', err);
      showAppToast('Failed to update request status.', 'error');
    } finally {
      setUpdatingReqId(null);
    }
  };

  const pendingRequests = serviceRequests.filter((r) => r.status === 'pending');
  const pendingCount = pendingRequests.length;

  return (
    <div id="route-schedule-operations-window" className="space-y-6 text-slate-800 dark:text-slate-100 animate-fade-in">
      
      {/* Top Banner Header */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-3xl p-6 text-white shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="space-y-2 text-left">
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 bg-indigo-600 text-white rounded-2xl font-bold shadow-md">
              <Route className="w-6 h-6" />
            </div>
            <div>
              <span className="text-[10px] font-mono font-bold tracking-widest text-indigo-300 uppercase block">
                {language === 'ar' ? 'مركز عمليات المسارات والجدول الشهرية' : 'Operations & Dispatch Control Center'}
              </span>
              <h2 className="text-xl md:text-2xl font-black uppercase tracking-tight text-white font-sans">
                {language === 'ar' ? 'نافذة ترتيب المسارات والجدولة' : 'Route & Monthly Schedule Operations'}
              </h2>
            </div>
          </div>
          <p className="text-xs text-slate-300 font-medium max-w-2xl leading-relaxed">
            Manage, arrange, and optimize monthly client schedules, GPS field routes, company off-days, and incoming service dispatch requests in one unified operations workspace.
          </p>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {canExportReports && (
            <button
              type="button"
              onClick={() => {
                window.dispatchEvent(new CustomEvent('wingi-open-export-center', { detail: { tab: 'schedule' } }));
              }}
              className="px-4 py-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-2xl text-xs font-black uppercase tracking-wider transition cursor-pointer flex items-center gap-2 shadow-lg active:scale-95 border border-indigo-400/40"
              title={language === 'ar' ? 'تصدير الجدول الشهري بالكامل (Excel / PDF)' : 'Export Full Monthly Schedule (Excel / PDF)'}
            >
              <Download className="w-4 h-4" />
              <span>{language === 'ar' ? 'تصدير الجدول (Excel / PDF)' : 'Export Schedule'}</span>
            </button>
          )}

          <button
            onClick={onOpenServiceRequestModal}
            className="px-5 py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-2xl text-xs font-black uppercase tracking-wider transition cursor-pointer flex items-center gap-2 shadow-lg active:scale-95"
          >
            <Plus className="w-4.5 h-4.5 font-bold" />
            <span>{language === 'ar' ? 'طلب خدمة جديد' : 'Request a Service'}</span>
          </button>

          <div className="bg-white/10 backdrop-blur-md px-4 py-2.5 rounded-2xl border border-white/10 text-center min-w-[100px]">
            <span className="text-[9px] uppercase tracking-wider text-indigo-200 font-mono font-bold block">
              New Requests
            </span>
            <span className="text-lg font-black text-amber-400 font-mono">
              {pendingCount}
            </span>
          </div>
        </div>
      </div>

      {/* Main Tab Switcher Bar */}
      <div className="flex flex-wrap border border-slate-200 dark:border-slate-800 gap-1.5 bg-white dark:bg-slate-900 p-2 rounded-2xl shadow-xs">
        
        {/* 1. Service Requests Tab */}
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
            <span>{language === 'ar' ? 'طلبات الخدمة' : 'Service Requests'}</span>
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

        {/* 2. Monthly Schedule Tab */}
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

        {/* 3. Route Arranger Tab */}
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

        {/* 4. Logistics & Company Off-Days Tab */}
        {allowedSubTabs.offDays && (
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

            <button
              onClick={onOpenServiceRequestModal}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer flex items-center gap-1.5 shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>Create Request</span>
            </button>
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
                        req.status === 'pending'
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
                          {req.status === 'pending' && (
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => handleUpdateRequestStatus(req.id || '', 'scheduled')}
                              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer flex items-center gap-1.5 shadow-xs"
                            >
                              <CheckCircle2 className="w-4 h-4 text-amber-300" />
                              <span>Approve & Schedule</span>
                            </button>
                          )}

                          {req.status === 'scheduled' && (
                            <button
                              type="button"
                              disabled={isUpdating}
                              onClick={() => handleUpdateRequestStatus(req.id || '', 'completed')}
                              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer flex items-center gap-1.5 shadow-xs"
                            >
                              <CheckCircle className="w-4 h-4" />
                              <span>Mark Completed</span>
                            </button>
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
          <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 p-4 rounded-2xl flex items-center justify-between text-xs text-emerald-900 dark:text-emerald-200">
            <div className="flex items-center gap-2">
              <Route className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>
                <strong>GPS Route Arranger & Optimizer:</strong> Re-order daily site visits, optimize transit distances, and navigate teams using real-time Google Maps.
              </span>
            </div>
          </div>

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
      {activeSubTab === 'off-days' && allowedSubTabs.offDays && (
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
