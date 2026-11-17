import React, { useState, useEffect } from 'react';
import { db, collection, addDoc, deleteDoc, doc, updateDoc, onSnapshot } from '../firebase';
import { Client, OffDay, ServiceLog, ServiceRequest, ServiceRequestStatus, UserProfile } from '../types';
import { Calendar, Trash2, Edit2, Plus, Clock, FileText, Image as ImageIcon, CalendarOff, CheckCircle, XCircle, RefreshCw, MessageSquare, MapPin, Navigation, Search, Info, Sparkles, Route, Shuffle, Check, Truck, ChevronRight, Compass, Wrench, User, Phone, Send, AlertCircle, CheckCircle2 } from 'lucide-react';
import { APIProvider, Map, Marker, InfoWindow, useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import MapRecenterControl from './MapRecenterControl';
import { requestPasswordDeletion } from '../utils/passwordConfirmService';
import { showAppToast } from '../utils/appToast';

interface PolylineProps {
  path: google.maps.LatLngLiteral[];
  strokeColor?: string;
  strokeOpacity?: number;
  strokeWeight?: number;
}

function CustomPolyline({ path, strokeColor = '#4f46e5', strokeOpacity = 0.8, strokeWeight = 5 }: PolylineProps) {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');
  const coreLib = useMapsLibrary('core');
  const polylineRef = React.useRef<any>(null);

  React.useEffect(() => {
    if (!map) return;

    try {
      if (mapsLib && typeof mapsLib.Polyline === 'function') {
        const polyline = new mapsLib.Polyline({
          path,
          geodesic: true,
          strokeColor,
          strokeOpacity,
          strokeWeight,
        });

        polyline.setMap(map);
        polylineRef.current = polyline;
      }

      if (path.length > 0 && coreLib && typeof coreLib.LatLngBounds === 'function') {
        const bounds = new coreLib.LatLngBounds();
        path.forEach(coord => bounds.extend(coord));
        map.fitBounds(bounds, { top: 60, bottom: 60, left: 60, right: 60 });
      }
    } catch (e) {
      console.warn('Could not instantiate Polyline or LatLngBounds:', e);
    }

    return () => {
      if (polylineRef.current) {
        try {
          polylineRef.current.setMap(null);
        } catch (e) {}
      }
    };
  }, [map, mapsLib, coreLib, path, strokeColor, strokeOpacity, strokeWeight]);

  return null;
}

// Key mappings for major Al Ain commercial areas to exact coordinates
const AREA_COORDINATES: Record<string, { lat: number; lng: number }> = {
  'al jimi': { lat: 24.2467, lng: 55.7369 },
  'jimi': { lat: 24.2467, lng: 55.7369 },
  'al maqam': { lat: 24.2255, lng: 55.6578 },
  'maqam': { lat: 24.2255, lng: 55.6578 },
  'al khabisi': { lat: 24.2325, lng: 55.7270 },
  'khabisi': { lat: 24.2325, lng: 55.7270 },
  'al mutaredh': { lat: 24.2183, lng: 55.7431 },
  'mutaredh': { lat: 24.2183, lng: 55.7431 },
  'zakher': { lat: 24.1350, lng: 55.7111 },
  'al muwaiji': { lat: 24.2148, lng: 55.7140 },
  'muwaiji': { lat: 24.2148, lng: 55.7140 },
  'al foah': { lat: 24.3412, lng: 55.7895 },
  'foah': { lat: 24.3412, lng: 55.7895 },
  'sanaiya': { lat: 24.1705, lng: 55.7601 },
  'industrial area': { lat: 24.1681, lng: 55.7472 },
  'hili': { lat: 24.2753, lng: 55.7781 },
  'towayya': { lat: 24.2628, lng: 55.7136 },
  'al towayya': { lat: 24.2628, lng: 55.7136 },
  'falaj hazzaa': { lat: 24.1884, lng: 55.7161 },
  'falaj': { lat: 24.1884, lng: 55.7161 },
  'mezyad': { lat: 24.0322, lng: 55.8398 }
};

export function getClientCoordinates(client: Client) {
  if (client.latitude !== undefined && client.longitude !== undefined) {
    return { lat: client.latitude, lng: client.longitude };
  }
  const locLower = (client.location || '').toLowerCase().trim();
  for (const [key, coords] of Object.entries(AREA_COORDINATES)) {
    if (locLower.includes(key)) {
      return coords;
    }
  }
  // Deterministic fallback based on ID hash to scatter them beautifully near Al Ain Central
  const hash = client.id ? client.id.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0) : 0;
  const scatterLat = 24.1950 + ((hash % 100) - 50) * 0.0008;
  const scatterLng = 55.7550 + ((hash % 80) - 40) * 0.0008;
  return { lat: scatterLat, lng: scatterLng };
}

const API_KEY =
  process.env.GOOGLE_MAPS_PLATFORM_KEY ||
  (import.meta as any).env?.VITE_GOOGLE_MAPS_PLATFORM_KEY ||
  (globalThis as any).GOOGLE_MAPS_PLATFORM_KEY ||
  (typeof window !== 'undefined' ? (window as any).GOOGLE_MAPS_PLATFORM_KEY : '') ||
  '';
const hasValidKey = true;

import { canViewFinancials } from '../utils/roleUtils';

interface LogisticsManagerProps {
  offDays: OffDay[];
  serviceLogs: ServiceLog[];
  clients: Client[];
  userRole?: string;
  currentUser?: UserProfile;
  onSendWhatsApp?: (client: Client, template: 'service_completed' | 'service_scheduled' | 'onboarding' | 'payment_reminder' | 'portal_instructions' | 'feedback_request' | 'compliance_alert' | 'custom') => void;
}

export default function LogisticsManager({ offDays, serviceLogs, clients, userRole, currentUser, onSendWhatsApp }: LogisticsManagerProps) {
  const isVideoUrl = (url?: string | null) => {
    if (!url) return false;
    return url.startsWith('data:video/') || url.endsWith('.mp4') || url.endsWith('.mov') || url.endsWith('.webm') || url.endsWith('.ogg');
  };

  const [newOffDate, setNewOffDate] = useState('');
  const [newReason, setNewReason] = useState('');
  const [isSubmittingOff, setIsSubmittingOff] = useState(false);
  const [activeSubTab, setActiveSubTab] = useState<'requests' | 'off-days' | 'logs' | 'locator' | 'routing'>('requests');
  const [selectedPhoto, setSelectedPhoto] = useState<string | null>(null);
  const [editingOffDay, setEditingOffDay] = useState<OffDay | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // Client Service Requests state (Employee Portal)
  const [serviceRequests, setServiceRequests] = useState<ServiceRequest[]>([]);
  const [reqFilter, setReqFilter] = useState<'all' | 'pending' | 'scheduled' | 'completed' | 'cancelled'>('all');
  const [updatingReqId, setUpdatingReqId] = useState<string | null>(null);
  const [adminNoteInput, setAdminNoteInput] = useState<{ [id: string]: string }>({});

  // Real-time listener for client service requests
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
        console.warn('Firestore service_requests listener error:', err);
      });
      return () => unsub();
    } catch (e) {
      console.error('Error listening to service_requests in LogisticsManager:', e);
    }
  }, []);

  const handleUpdateRequestStatus = async (reqId: string, newStatus: ServiceRequestStatus) => {
    try {
      setUpdatingReqId(reqId);
      const note = adminNoteInput[reqId] || '';
      const reqRef = doc(db, 'service_requests', reqId);
      await updateDoc(reqRef, {
        status: newStatus,
        updatedAt: new Date().toISOString(),
        ...(note ? { adminNotes: note } : {})
      });
    } catch (err) {
      console.error('Error updating service request status:', err);
    } finally {
      setUpdatingReqId(null);
    }
  };

  const pendingReqCount = serviceRequests.filter((r) => r.status === 'pending').length;

  // Map locator state
  const [mapSearch, setMapSearch] = useState('');
  const [selectedMapClient, setSelectedMapClient] = useState<Client | null>(null);
  const [mapCenter, setMapCenter] = useState({ lat: 24.1950, lng: 55.7550 }); // Centered near Al Ain Central
  const [mapZoom, setMapZoom] = useState(11);
  const [showRoute, setShowRoute] = useState(false);
  const [routeInfo, setRouteInfo] = useState<{ distance: string; duration: string } | null>(null);

  // Routing Optimizer state
  const [selectedRoutingClients, setSelectedRoutingClients] = useState<string[]>([]);
  const [routingRoundTrip, setRoutingRoundTrip] = useState<boolean>(true);
  const [isOptimizing, setIsOptimizing] = useState<boolean>(false);
  const [optimizationError, setOptimizationError] = useState<string | null>(null);
  const [optimizedData, setOptimizedData] = useState<{
    stats: {
      originalDistanceKm: number;
      optimizedDistanceKm: number;
      savingsDistanceKm: number;
      savingsPercentage: number;
      originalDurationMins: number;
      optimizedDurationMins: number;
      savingsCostAED: number;
      optimizedCostAED: number;
      originalCostAED: number;
    };
    optimizedRoute: Array<{
      id: string;
      name: string;
      location: string;
      latitude: number;
      longitude: number;
    }>;
    coordinates: Array<{ lat: number; lng: number; name: string }>;
  } | null>(null);

  // Starting Depot point state (Syncs to daily route planning too)
  const [depotPreset, setDepotPreset] = useState<'sanaiya' | 'central' | 'jimi' | 'custom'>(() => {
    return (localStorage.getItem('wingi_depot_preset') as any) || 'sanaiya';
  });
  const [depot, setDepot] = useState(() => {
    const saved = localStorage.getItem('wingi_depot_coords');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        // ignore
      }
    }
    return {
      name: "Al Ain Sanaiya Depot (HQ)",
      latitude: 24.1705,
      longitude: 55.7601,
      location: "Al Ain Industrial Area, Sanaiya"
    };
  });

  React.useEffect(() => {
    localStorage.setItem('wingi_depot_preset', depotPreset);
    localStorage.setItem('wingi_depot_coords', JSON.stringify(depot));
  }, [depot, depotPreset]);

  const handleMapClick = (e: any) => {
    const latVal = typeof e.detail?.latLng?.lat === 'function' ? e.detail.latLng.lat() : e.detail?.latLng?.lat;
    const lngVal = typeof e.detail?.latLng?.lng === 'function' ? e.detail.latLng.lng() : e.detail?.latLng?.lng;
    if (latVal && lngVal) {
      setDepotPreset('custom');
      setDepot({
        name: "Custom Depot Point",
        latitude: latVal,
        longitude: lngVal,
        location: `Geocoded Point (${latVal.toFixed(4)}, ${lngVal.toFixed(4)})`
      });
    }
  };

  const handleOptimizeRoute = async () => {
    if (selectedRoutingClients.length === 0) {
      setOptimizationError('Please select at least one client to include in the driver run.');
      return;
    }

    setIsOptimizing(true);
    setOptimizationError(null);

    // Prepare stops with resolved coordinates
    const stops = selectedRoutingClients.map(id => {
      const client = clients.find(c => c.id === id);
      if (!client) return null;
      const coords = getClientCoordinates(client);
      return {
        id: client.id,
        name: client.name,
        location: client.location,
        latitude: coords.lat,
        longitude: coords.lng
      };
    }).filter(Boolean);

    try {
      const response = await fetch('/api/route/optimize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          startLocation: {
            name: depot.name,
            latitude: depot.latitude,
            longitude: depot.longitude,
            location: depot.location
          },
          stops,
          roundTrip: routingRoundTrip
        })
      });

      const data = await response.json();
      if (!data.success) {
        throw new Error(data.error || 'Failed to calculate optimized route.');
      }

      setOptimizedData(data);
    } catch (err: any) {
      console.error(err);
      setOptimizationError(err.message || 'An error occurred while calling the route optimization API.');
    } finally {
      setIsOptimizing(false);
    }
  };

  // Gemini Smart Audit state
  const [auditLog, setAuditLog] = useState<ServiceLog | null>(null);
  const [auditedMedia, setAuditedMedia] = useState<string | null>(null);
  const [auditedStage, setAuditedStage] = useState<'before' | 'after'>('after');
  const [auditResult, setAuditResult] = useState<{ status: string; rating: number; feedback: string } | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditLoadingMessage, setAuditLoadingMessage] = useState('Initializing Smart Waste Audit...');

  const LOADING_MESSAGES = [
    'Initializing Smart Waste Audit...',
    'Scanning grease trap concrete borders...',
    'Analyzing fluid density & grease levels...',
    'Evaluating blockage factors...',
    'Generating predictive maintenance report...'
  ];

  const runGeminiAudit = async () => {
    if (!auditedMedia) return;
    setAuditLoading(true);
    setAuditError(null);
    setAuditResult(null);

    // Rotate messages for amazing UI feedback
    let msgIdx = 0;
    setAuditLoadingMessage(LOADING_MESSAGES[0]);
    const interval = setInterval(() => {
      msgIdx = (msgIdx + 1) % LOADING_MESSAGES.length;
      setAuditLoadingMessage(LOADING_MESSAGES[msgIdx]);
    }, 2200);

    try {
      const response = await fetch('/api/gemini/analyze-proof', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          image: auditedMedia,
          stage: auditedStage
        })
      });

      const data = await response.json();
      if (data.success && data.audit) {
        setAuditResult(data.audit);
      } else {
        setAuditError(data.error || 'Failed to complete digital audit.');
      }
    } catch (err: any) {
      console.error('Audit API call error:', err);
      setAuditError(err.message || 'Server connection error during audit.');
    } finally {
      clearInterval(interval);
      setAuditLoading(false);
    }
  };

  // Trigger edit mode for an off day
  const handleEditClick = (day: OffDay) => {
    setEditingOffDay(day);
    setNewOffDate(day.date);
    setNewReason(day.reason);
  };

  // Exit edit mode and clear inputs
  const handleCancelEdit = () => {
    setEditingOffDay(null);
    setNewOffDate('');
    setNewReason('');
  };

  // Add or edit a business off day
  const handleAddOffDay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOffDate || !newReason.trim()) return;

    setIsSubmittingOff(true);
    try {
      if (editingOffDay && editingOffDay.id) {
        // Update existing off day
        const offDayRef = doc(db, 'off_days', editingOffDay.id);
        await updateDoc(offDayRef, {
          date: newOffDate,
          reason: newReason.trim(),
          updatedAt: new Date().toISOString()
        });
        setEditingOffDay(null);
      } else {
        // Add new off day
        const offDaysCollection = collection(db, 'off_days');
        await addDoc(offDaysCollection, {
          date: newOffDate,
          reason: newReason.trim(),
          createdAt: new Date().toISOString()
        });
      }
      setNewOffDate('');
      setNewReason('');
    } catch (err) {
      console.error('Error saving off-day:', err);
      showAppToast('Failed to save off-day change.', 'error');
    } finally {
      setIsSubmittingOff(false);
    }
  };

  // Delete an off day
  const handleDeleteOffDay = async (id: string) => {
    const offDay = offDays.find(o => o.id === id);
    const actor: UserProfile = currentUser || {
      id: 'logistics_usr',
      name: 'Logistics Operations',
      email: '',
      role: (userRole as any) || 'owner',
      avatarColor: 'bg-indigo-600'
    };

    const confirmed = await requestPasswordDeletion({
      currentUser: actor,
      actionType: 'OFF_DAY_DELETE',
      entityType: 'off_day',
      entityId: id,
      entityLabel: offDay ? `${offDay.date}${offDay.reason ? ` — ${offDay.reason}` : ''}` : id,
      changeSummary: `Deleted scheduled off-day / exemption (${offDay?.date || id}: ${offDay?.reason || 'Off day'})`,
      beforeSnapshot: offDay || { id }
    });
    if (!confirmed) return;

    try {
      const offDayRef = doc(db, 'off_days', id);
      await deleteDoc(offDayRef);
      // Reset delete status
      if (deleteConfirmId === id) {
        setDeleteConfirmId(null);
      }
      // If we were currently editing this item, clear editing state
      if (editingOffDay?.id === id) {
        handleCancelEdit();
      }
    } catch (err) {
      console.error('Error deleting off-day:', err);
    }
  };

  // Helper to map Client ID to Client Name
  const getClientName = (clientId: string) => {
    const client = clients.find(c => c.id === clientId);
    return client ? client.name : 'Unknown Client';
  };

  return (
    <div id="logistics-manager-container" className="space-y-6">
      {/* Tab Switcher */}
      <div className="flex flex-wrap border-b border-slate-200 gap-y-1">
        <button
          id="employee-portal-client-requests-tab"
          onClick={() => setActiveSubTab('requests')}
          className={`px-5 py-3 text-xs font-bold uppercase tracking-wider transition-all duration-150 border-b-2 cursor-pointer flex items-center gap-2 ${
            activeSubTab === 'requests'
              ? 'border-indigo-600 text-indigo-600 font-bold bg-indigo-50/50'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <Wrench className="w-4 h-4 text-amber-500" />
          <span>Client Service Requests</span>
          {pendingReqCount > 0 ? (
            <span className="bg-amber-500 text-white text-[9px] px-2 py-0.5 rounded-full font-mono font-black animate-pulse">
              {pendingReqCount} NEW
            </span>
          ) : (
            <span className="bg-slate-100 text-slate-600 text-[9px] px-2 py-0.5 rounded-full font-mono font-bold">
              {serviceRequests.length}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveSubTab('off-days')}
          className={`px-5 py-3 text-xs font-bold uppercase tracking-wider transition-all duration-150 border-b-2 cursor-pointer flex items-center gap-2 ${
            activeSubTab === 'off-days'
              ? 'border-indigo-600 text-indigo-600 font-bold'
              : 'border-transparent text-slate-400 hover:text-slate-600'
          }`}
        >
          <CalendarOff className="w-4 h-4" />
          Company Off-Days ({offDays.length})
        </button>
        <button
          onClick={() => setActiveSubTab('logs')}
          className={`px-5 py-3 text-xs font-bold uppercase tracking-wider transition-all duration-150 border-b-2 cursor-pointer flex items-center gap-2 ${
            activeSubTab === 'logs'
              ? 'border-indigo-600 text-indigo-600 font-bold'
              : 'border-transparent text-slate-400 hover:text-slate-600'
          }`}
        >
          <Clock className="w-4 h-4" />
          Service Logs Archive ({serviceLogs.length})
        </button>
        <button
          onClick={() => {
            setActiveSubTab('locator');
            setSelectedMapClient(null);
            setShowRoute(false);
          }}
          className={`px-5 py-3 text-xs font-bold uppercase tracking-wider transition-all duration-150 border-b-2 cursor-pointer flex items-center gap-2 ${
            activeSubTab === 'locator'
              ? 'border-indigo-600 text-indigo-600 font-bold'
              : 'border-transparent text-slate-400 hover:text-slate-600'
          }`}
        >
          <MapPin className="w-4 h-4" />
          Interactive Site Locator
        </button>
        <button
          onClick={() => {
            setActiveSubTab('routing');
            if (selectedRoutingClients.length === 0 && clients.length > 0) {
              // Pre-select active clients by default
              setSelectedRoutingClients(clients.filter(c => c.status === 'active').map(c => c.id || '').filter(Boolean));
            }
          }}
          className={`px-5 py-3 text-xs font-bold uppercase tracking-wider transition-all duration-150 border-b-2 cursor-pointer flex items-center gap-2 ${
            activeSubTab === 'routing'
              ? 'border-indigo-600 text-indigo-600 font-bold'
              : 'border-transparent text-slate-400 hover:text-slate-600'
          }`}
        >
          <Route className="w-4 h-4 text-indigo-600 animate-pulse" />
          Fuel & Routing Optimizer
          <span className="text-[8px] bg-indigo-50 text-indigo-700 px-1.5 py-0.5 rounded font-mono font-bold uppercase border border-indigo-100">
            API Optimized
          </span>
        </button>
      </div>

      {/* CLIENT SERVICE REQUESTS VIEW (EMPLOYEE PORTAL) */}
      {activeSubTab === 'requests' && (
        <div className="space-y-6 text-slate-800">
          
          {/* Header Banner */}
          <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-6 rounded-3xl text-white flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-md">
            <div className="space-y-1 text-left">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-amber-500 text-slate-950 rounded-xl font-bold">
                  <Wrench className="w-5 h-5" />
                </div>
                <h3 className="text-lg font-black uppercase tracking-tight font-sans">
                  Client Service Dispatch Requests
                </h3>
              </div>
              <p className="text-xs text-slate-300 font-medium max-w-xl">
                Review, approve, and assign client-submitted service requests directly to daily dispatch schedules or field team operations.
              </p>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <div className="bg-white/10 backdrop-blur-md px-4 py-2 rounded-2xl border border-white/10 text-center">
                <span className="text-[9px] uppercase tracking-wider text-slate-300 font-mono font-bold block">Pending Dispatch</span>
                <span className="text-lg font-black text-amber-400 font-mono">{pendingReqCount}</span>
              </div>
              <div className="bg-white/10 backdrop-blur-md px-4 py-2 rounded-2xl border border-white/10 text-center">
                <span className="text-[9px] uppercase tracking-wider text-slate-300 font-mono font-bold block">Total Requests</span>
                <span className="text-lg font-black text-white font-mono">{serviceRequests.length}</span>
              </div>
            </div>
          </div>

          {/* Filter Pills */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-2xl border border-slate-200 shadow-xs">
            <div className="flex flex-wrap items-center gap-2">
              {[
                { id: 'all', label: 'All Requests', count: serviceRequests.length },
                { id: 'pending', label: 'Pending Review', count: serviceRequests.filter(r => r.status === 'pending').length, alert: true },
                { id: 'scheduled', label: 'Scheduled', count: serviceRequests.filter(r => r.status === 'scheduled').length },
                { id: 'completed', label: 'Completed', count: serviceRequests.filter(r => r.status === 'completed').length },
                { id: 'cancelled', label: 'Cancelled', count: serviceRequests.filter(r => r.status === 'cancelled').length },
              ].map((f) => (
                <button
                  key={f.id}
                  onClick={() => setReqFilter(f.id as any)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-black transition cursor-pointer flex items-center gap-1.5 ${
                    reqFilter === f.id
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'bg-slate-50 text-slate-600 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  <span>{f.label}</span>
                  <span className={`text-[9px] px-1.5 py-0.2 rounded-full font-mono ${
                    reqFilter === f.id ? 'bg-indigo-700 text-white' : 'bg-slate-200 text-slate-700'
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
              <div className="bg-white border border-slate-200 p-12 rounded-3xl text-center space-y-3">
                <Wrench className="w-12 h-12 text-slate-300 mx-auto" />
                <p className="text-xs font-extrabold text-slate-500">
                  No service requests found matching filter "{reqFilter}".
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
                      className={`bg-white border rounded-3xl p-6 space-y-4 transition shadow-xs text-left ${
                        req.status === 'pending'
                          ? 'border-amber-300 bg-amber-50/10'
                          : req.status === 'scheduled'
                          ? 'border-indigo-200 bg-indigo-50/10'
                          : req.status === 'completed'
                          ? 'border-emerald-200 bg-emerald-50/10'
                          : 'border-slate-200'
                      }`}
                    >
                      {/* Top Bar */}
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-150 pb-3">
                        <div className="flex items-center gap-3">
                          <span className="text-xs font-mono font-black bg-slate-900 text-white px-2.5 py-1 rounded-lg">
                            {req.id}
                          </span>
                          <div>
                            <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                              <span>{req.clientName}</span>
                              {req.branchName && (
                                <span className="text-xs font-normal text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md">
                                  Branch: {req.branchName}
                                </span>
                              )}
                            </h4>
                            <span className="text-[10.5px] text-slate-500 flex items-center gap-1 font-medium mt-0.5">
                              <MapPin className="w-3 h-3 text-slate-400" />
                              <span>{req.location || 'Al Ain Site'}</span>
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          {/* Priority Badge */}
                          <span className={`text-[10px] font-black uppercase tracking-wider px-3 py-1 rounded-full border ${
                            req.priority === 'emergency'
                              ? 'bg-rose-100 text-rose-800 border-rose-300 animate-pulse'
                              : req.priority === 'urgent'
                              ? 'bg-amber-100 text-amber-800 border-amber-300'
                              : 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}>
                            {req.priority === 'emergency' ? '🚨 EMERGENCY' : req.priority === 'urgent' ? '⚡ URGENT' : '📅 REGULAR'}
                          </span>

                          {/* Status Badge */}
                          <span className={`text-[10px] font-black uppercase tracking-wider px-3 py-1 rounded-full border ${
                            req.status === 'completed'
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                              : req.status === 'scheduled' || req.status === 'in-progress'
                              ? 'bg-indigo-100 text-indigo-800 border-indigo-300'
                              : req.status === 'cancelled'
                              ? 'bg-slate-100 text-slate-600 border-slate-300'
                              : 'bg-amber-100 text-amber-800 border-amber-300'
                          }`}>
                            {req.status}
                          </span>
                        </div>
                      </div>

                      {/* Request Details Grid */}
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-slate-50 p-4 rounded-2xl border border-slate-200/80 text-xs">
                        <div className="space-y-1">
                          <span className="text-[9px] font-mono uppercase tracking-wider text-slate-400 font-bold block">Service Category</span>
                          <span className="font-extrabold text-slate-900 block">{req.serviceType}</span>
                        </div>

                        <div className="space-y-1">
                          <span className="text-[9px] font-mono uppercase tracking-wider text-slate-400 font-bold block">Requested Date & Time</span>
                          <span className="font-bold text-slate-800 flex items-center gap-1">
                            <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                            <span>{req.preferredDate}</span>
                            {req.preferredTimeSlot && <span className="font-mono text-slate-500">({req.preferredTimeSlot})</span>}
                          </span>
                        </div>

                        <div className="space-y-1">
                          <span className="text-[9px] font-mono uppercase tracking-wider text-slate-400 font-bold block">Site Contact Person</span>
                          <span className="font-bold text-slate-800 flex items-center gap-1">
                            <User className="w-3.5 h-3.5 text-slate-500" />
                            <span>{req.contactPerson || 'Site Manager'}</span>
                            {req.contactPhone && (
                              <a
                                href={`tel:${req.contactPhone}`}
                                className="ml-1 text-indigo-600 hover:underline flex items-center gap-0.5 font-mono"
                              >
                                <Phone className="w-3 h-3" />
                                <span>{req.contactPhone}</span>
                              </a>
                            )}
                          </span>
                        </div>
                      </div>

                      {/* Notes */}
                      {req.notes && (
                        <div className="text-xs bg-amber-50/60 border border-amber-200/60 p-3 rounded-xl font-medium text-amber-900">
                          <span className="font-bold uppercase tracking-wider text-[9px] block text-amber-700 font-mono">Client Notes:</span>
                          <p className="mt-0.5">"{req.notes}"</p>
                        </div>
                      )}

                      {req.adminNotes && (
                        <div className="text-xs bg-indigo-50/60 border border-indigo-200/60 p-3 rounded-xl font-medium text-indigo-950">
                          <span className="font-bold uppercase tracking-wider text-[9px] block text-indigo-700 font-mono">Operations Notes:</span>
                          <p className="mt-0.5">{req.adminNotes}</p>
                        </div>
                      )}

                      {/* Admin Response Actions */}
                      <div className="pt-2 border-t border-slate-150 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex-1 min-w-[240px]">
                          <input
                            type="text"
                            placeholder="Add operations note / assignment details..."
                            value={adminNoteInput[req.id || ''] || ''}
                            onChange={(e) => setAdminNoteInput({ ...adminNoteInput, [req.id || '']: e.target.value })}
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-indigo-500"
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
                              className="px-3 py-2 bg-slate-100 hover:bg-rose-50 hover:text-rose-700 text-slate-600 rounded-xl text-xs font-bold transition cursor-pointer border border-slate-200"
                            >
                              Cancel Request
                            </button>
                          )}

                          {/* WhatsApp Client Notification */}
                          <a
                            href={`https://wa.me/${(req.contactPhone || '').replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                              `Hello ${req.clientName}, regarding your service request (${req.id}) for ${req.serviceType} on ${req.preferredDate}: Status is currently updated to [${req.status.toUpperCase()}]. Thank you for choosing Wingi Connect!`
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 rounded-xl text-xs font-bold transition cursor-pointer border border-emerald-200 flex items-center gap-1.5"
                          >
                            <MessageSquare className="w-3.5 h-3.5 text-emerald-600" />
                            <span>WhatsApp Client</span>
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

      {activeSubTab === 'off-days' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Calendar Block form */}
          <div className="bg-white border border-slate-200 p-6 rounded-2xl shadow-sm space-y-4">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                {editingOffDay ? 'Edit Off-Day / Holiday' : 'Register Off-Day / Holiday'}
              </h4>
              <p className="text-[10px] text-slate-400 mt-0.5 leading-relaxed">
                {editingOffDay
                  ? 'Modify registered company holiday settings or date constraints.'
                  : 'Add dates when cleaning services are closed. Cleanings scheduled on these dates will automatically reflect the holiday status.'}
              </p>
            </div>

            <form onSubmit={handleAddOffDay} className="space-y-4 pt-2">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Holiday Date</label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                    <Calendar className="w-4 h-4" />
                  </span>
                  <input
                    type="date"
                    required
                    value={newOffDate}
                    onChange={(e) => setNewOffDate(e.target.value)}
                    className="w-full pl-9 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 text-xs text-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">Reason / Description</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Eid Al Fitr, National Day, Staff Training"
                  value={newReason}
                  onChange={(e) => setNewReason(e.target.value)}
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 text-xs text-slate-800"
                />
              </div>

              <div className="flex gap-2">
                {editingOffDay && (
                  <button
                    type="button"
                    onClick={handleCancelEdit}
                    className="flex-1 border border-slate-200 hover:bg-slate-50 text-slate-500 rounded-xl text-[10px] font-bold uppercase tracking-widest py-3 transition cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="submit"
                  disabled={isSubmittingOff}
                  className={`flex-1 text-white text-[10px] font-bold uppercase tracking-widest py-3 rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                    editingOffDay ? 'bg-indigo-600 hover:bg-indigo-505' : 'bg-slate-900 hover:bg-slate-800'
                  }`}
                >
                  {editingOffDay ? (
                    <>
                      <Edit2 className="w-4 h-4" />
                      {isSubmittingOff ? 'Saving...' : 'Save Changes'}
                    </>
                  ) : (
                    <>
                      <Plus className="w-4 h-4" />
                      {isSubmittingOff ? 'Adding...' : 'Register Off-Day'}
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>

          {/* Off-days listing */}
          <div className="lg:col-span-2 bg-white border border-slate-200 p-6 rounded-2xl shadow-sm space-y-4">
            <h4 className="text-xs font-bold uppercase tracking-widest text-[#2563eb]">Registered Non-Service Dates</h4>

            {offDays.length === 0 ? (
              <div className="text-center py-12 text-slate-400 border border-dashed border-slate-200 rounded-xl">
                <Calendar className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                <p className="text-[10px] font-bold uppercase tracking-wider">No Company Off-Days Registered</p>
                <p className="text-[11px] mt-0.5 text-slate-400">All scheduled services will follow regular calendars.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[350px] overflow-y-auto pr-1">
                {offDays.map((day) => (
                  <div key={day.id} className="p-3 bg-slate-50 border border-slate-100 rounded-xl flex items-center justify-between gap-3 group hover:border-slate-350 transition">
                    <div className="flex items-center gap-3">
                      <div className="p-2.5 bg-rose-50 text-rose-600 rounded-lg">
                        <CalendarOff className="w-4 h-4" />
                      </div>
                      <div>
                        <h5 className="text-xs font-semibold text-slate-800">{day.reason}</h5>
                        <p className="text-[10px] text-slate-400 font-medium font-mono mt-0.5">{day.date}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => handleEditClick(day)}
                        className={`p-1.5 rounded-lg transition cursor-pointer ${
                          editingOffDay?.id === day.id
                            ? 'bg-indigo-50 text-indigo-600 font-bold'
                            : 'text-slate-400 hover:text-indigo-600 hover:bg-indigo-50'
                        }`}
                        title="Edit Holiday"
                        disabled={deleteConfirmId === day.id}
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      
                      {deleteConfirmId === day.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => day.id && handleDeleteOffDay(day.id)}
                            className="px-2 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[9px] font-bold uppercase tracking-wider cursor-pointer"
                          >
                            Confirm
                          </button>
                          <button
                            onClick={() => setDeleteConfirmId(null)}
                            className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-500 rounded-lg text-[9px] font-bold uppercase tracking-wider cursor-pointer"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => day.id && setDeleteConfirmId(day.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                          title="Remove Holiday"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeSubTab === 'logs' && (
        <div className="bg-white border border-slate-200 p-6 rounded-2xl shadow-sm space-y-4">
          <div className="flex justify-between items-center">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-widest text-[#2563eb]">Operations Log ledger</h4>
              <p className="text-[10px] text-slate-400 mt-0.5">Proof of service, timing snapshots, client remarks, and history ledger.</p>
            </div>
            <span className="px-2.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200 uppercase tracking-wider">
              {serviceLogs.length} entries
            </span>
          </div>

          {serviceLogs.length === 0 ? (
            <div className="text-center py-16 text-slate-400 border border-dashed border-slate-200 rounded-xl">
              <FileText className="w-10 h-10 text-slate-300 mx-auto mb-2" />
              <p className="text-xs font-bold uppercase tracking-wider">No service events logged yet</p>
              <p className="text-[11px] mt-0.5 text-slate-400">Click a service in the calendar side forecast to mark it as Done, Cancel, or Reschedule immediately.</p>
            </div>
          ) : (
            <div className="space-y-4 max-h-[500px] overflow-y-auto pr-1">
              {serviceLogs.map((log) => (
                <div key={log.id} className="p-4 border border-slate-200 rounded-xl space-y-3.5 hover:bg-slate-50/50 transition">
                  {/* Log Header */}
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-100 pb-2">
                    <div className="flex items-start gap-2.5">
                      {log.status === 'done' ? (
                        <div className="p-1.5 bg-green-50 text-green-600 rounded-lg border border-green-100 mt-0.5">
                          <CheckCircle className="w-4 h-4" />
                        </div>
                      ) : log.status === 'cancelled' ? (
                        <div className="p-1.5 bg-rose-50 text-rose-600 rounded-lg border border-rose-100 mt-0.5">
                          <XCircle className="w-4 h-4" />
                        </div>
                      ) : (
                        <div className="p-1.5 bg-indigo-50 text-indigo-600 rounded-lg border border-indigo-100 mt-0.5">
                          <RefreshCw className="w-4 h-4" />
                        </div>
                      )}
                      <div>
                        <h5 className="text-xs font-bold text-slate-800 uppercase tracking-wider">{getClientName(log.clientId)}</h5>
                        <p className="text-[10px] text-slate-400 mt-0.5 font-medium">
                          Original scheduled: <span className="font-mono text-slate-600 font-bold">{log.originalDate}</span>
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`px-2 py-0.5 font-bold uppercase tracking-widest text-[9px] rounded-md border ${
                        log.status === 'done' ? 'bg-green-50 text-green-700 border-green-200' :
                        log.status === 'cancelled' ? 'bg-rose-50 text-rose-700 border-rose-200' :
                        'bg-indigo-50 text-indigo-700 border-indigo-200'
                      }`}>
                        {log.status}
                      </span>
                      {log.status === 'rescheduled' && log.rescheduledDate && (
                        <span className="px-2 py-0.5 font-bold text-[9px] bg-indigo-100 text-indigo-800 rounded-md border border-indigo-200 font-mono">
                          &rarr; {log.rescheduledDate}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Log Metrics: Time, Comments, Photos */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                    {/* Column 1: Timings */}
                    <div className="space-y-1 bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                      <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        Timing Metrics
                      </p>
                      {log.status === 'done' ? (
                        <div className="space-y-0.5 pt-1 text-[11px] font-semibold text-slate-600">
                          <div>Time In: <span className="font-mono text-indigo-600">{log.timeIn || 'Not set'}</span></div>
                          <div>Time Out: <span className="font-mono text-indigo-600">{log.timeOut || 'Not set'}</span></div>
                        </div>
                      ) : (
                        <p className="text-[10px] text-slate-400 select-none italic pt-1">
                          No transit tracking for {log.status} events.
                        </p>
                      )}
                    </div>

                    {/* Column 2: Feedback & Comments */}
                    <div className="space-y-1 bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                      <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                        <MessageSquare className="w-3.5 h-3.5 text-slate-400" />
                        Operational Remarks
                      </p>
                      <p className="text-[11px] text-slate-600 leading-relaxed font-medium line-clamp-2 pt-0.5">
                        {log.comments || 'No feedback or notes added.'}
                      </p>
                    </div>

                    {/* Column 3: Pictures/Videos proof */}
                    <div className="space-y-1 bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                      <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5 border-b border-slate-200/50 pb-1 mb-1">
                        <ImageIcon className="w-3.5 h-3.5 text-slate-400" />
                        Proof of Service Media
                      </p>
                      {log.status === 'done' && (
                        (log.beforeMedia && log.beforeMedia.length > 0) ||
                        (log.afterMedia && log.afterMedia.length > 0) ||
                        log.beforePicture || log.afterPicture
                      ) ? (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {/* Before items */}
                          {log.beforeMedia && log.beforeMedia.length > 0 ? (
                            log.beforeMedia.map((media, mIdx) => (
                              <button
                                key={`before-${mIdx}`}
                                onClick={() => setSelectedPhoto(media)}
                                className="text-[9px] font-bold text-indigo-600 hover:bg-indigo-50 hover:border-indigo-300 transition flex items-center gap-1 shrink-0 border border-slate-200 px-1.5 py-0.5 rounded bg-white cursor-pointer"
                              >
                                Before {isVideoUrl(media) ? '🎥' : '🖼️'} #{mIdx + 1}
                              </button>
                            ))
                          ) : (
                            log.beforePicture && (
                              <button
                                onClick={() => setSelectedPhoto(log.beforePicture || null)}
                                className="text-[9px] font-bold text-indigo-600 hover:bg-indigo-50 hover:border-indigo-300 transition flex items-center gap-1 shrink-0 border border-slate-200 px-1.5 py-0.5 rounded bg-white cursor-pointer"
                              >
                                Before 🖼️
                              </button>
                            )
                          )}

                          {/* After items */}
                          {log.afterMedia && log.afterMedia.length > 0 ? (
                            log.afterMedia.map((media, mIdx) => (
                              <button
                                key={`after-${mIdx}`}
                                onClick={() => setSelectedPhoto(media)}
                                className="text-[9px] font-bold text-indigo-600 hover:bg-indigo-50 hover:border-indigo-300 transition flex items-center gap-1 shrink-0 border border-slate-200 px-1.5 py-0.5 rounded bg-white cursor-pointer"
                              >
                                After {isVideoUrl(media) ? '🎥' : '🖼️'} #{mIdx + 1}
                              </button>
                            ))
                          ) : (
                            log.afterPicture && (
                              <button
                                onClick={() => setSelectedPhoto(log.afterPicture || null)}
                                className="text-[9px] font-bold text-indigo-600 hover:bg-indigo-50 hover:border-indigo-300 transition flex items-center gap-1 shrink-0 border border-slate-200 px-1.5 py-0.5 rounded bg-white cursor-pointer"
                              >
                                After 🖼️
                              </button>
                            )
                          )}
                        </div>
                      ) : (
                        <p className="text-[10px] text-slate-400 select-none italic pt-1">
                          No service images attached.
                        </p>
                      )}

                      {/* WhatsApp and Gemini Smart Audit Action Block */}
                      {log.status === 'done' && (
                        <div className="pt-2 border-t border-slate-200/50 mt-2 flex justify-end gap-2">
                          {onSendWhatsApp && (
                            <button
                              onClick={() => {
                                const client = clients.find(c => c.id === log.clientId);
                                if (client) {
                                  onSendWhatsApp(client, 'service_completed');
                                }
                              }}
                              className="text-[9px] font-bold uppercase tracking-widest text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer transition shadow-sm hover:shadow"
                            >
                              <MessageSquare className="w-3 h-3 text-emerald-500 animate-pulse" />
                              Send WhatsApp Report
                            </button>
                          )}

                          {((log.beforeMedia && log.beforeMedia.length > 0) ||
                            (log.afterMedia && log.afterMedia.length > 0) ||
                            log.beforePicture || log.afterPicture) && (
                            <button
                              onClick={() => {
                                // Prioritize 'after' picture, then 'before' picture
                                const firstPic = (log.afterMedia && log.afterMedia[0]) || log.afterPicture || (log.beforeMedia && log.beforeMedia[0]) || log.beforePicture || null;
                                const stage = (log.afterMedia && log.afterMedia.length > 0) || log.afterPicture ? 'after' : 'before';
                                setAuditLog(log);
                                setAuditedMedia(firstPic);
                                setAuditedStage(stage);
                                setAuditResult(null);
                                setAuditError(null);
                              }}
                              className="text-[9px] font-bold uppercase tracking-widest text-indigo-600 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer transition shadow-sm hover:shadow"
                            >
                              <Sparkles className="w-3 h-3 text-indigo-500 animate-pulse" />
                              Run Smart Audit
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeSubTab === 'locator' && (
        <div id="interactive-site-locator-tab" className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Panel: Clients list and details */}
          <div className="lg:col-span-4 flex flex-col gap-4">
            <div className="bg-white border border-slate-200 p-5 rounded-2xl shadow-sm flex flex-col gap-3">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-indigo-600" />
                  Site Locator List
                </h4>
                <p className="text-[10px] text-slate-400 mt-0.5 leading-relaxed">
                  Search through commercial contract locations and inspect geocoded waste asset sites.
                </p>
              </div>

              {/* Search Bar */}
              <div className="relative">
                <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
                  <Search className="w-3.5 h-3.5" />
                </span>
                <input
                  type="text"
                  placeholder="Search client name or area..."
                  value={mapSearch}
                  onChange={(e) => setMapSearch(e.target.value)}
                  className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/15 focus:border-indigo-600 text-xs text-slate-800"
                />
              </div>

              {/* Client List */}
              <div className="max-h-[320px] overflow-y-auto space-y-2 pr-1">
                {clients
                  .filter(c => 
                    c.name.toLowerCase().includes(mapSearch.toLowerCase()) || 
                    c.location.toLowerCase().includes(mapSearch.toLowerCase())
                  )
                  .map((client) => {
                    const coords = getClientCoordinates(client);
                    const isSelected = selectedMapClient?.id === client.id;
                    return (
                      <div
                        key={client.id}
                        onClick={() => {
                          setSelectedMapClient(client);
                          setMapCenter(coords);
                          setMapZoom(14);
                          // Calculate mock driving route details
                          const distanceKm = (Math.abs(coords.lat - 24.1705) * 111 + Math.abs(coords.lng - 55.7601) * 101).toFixed(1);
                          const minutes = Math.round(parseFloat(distanceKm) * 1.5 + 5);
                          setRouteInfo({
                            distance: `${distanceKm} km`,
                            duration: `${minutes} mins`
                          });
                          setShowRoute(true);
                        }}
                        className={`p-3 rounded-xl border text-left cursor-pointer transition ${
                          isSelected
                            ? 'bg-indigo-50 border-indigo-300 ring-1 ring-indigo-300'
                            : 'bg-slate-50 border-slate-100 hover:border-slate-300'
                        }`}
                      >
                        <div className="flex justify-between items-start">
                          <h5 className="text-xs font-bold text-slate-800">{client.name}</h5>
                          <span className={`text-[8px] px-1.5 py-0.5 rounded-full font-bold uppercase ${
                            client.status === 'active' ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-100 text-slate-500'
                          }`}>
                            {client.status}
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-500 mt-1 flex items-center gap-1 font-medium">
                          <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                          {client.location}
                        </p>
                        <div className="mt-2 flex justify-between items-center text-[9px] text-slate-400 font-mono">
                          <span>{client.serviceType}</span>
                          <span>Lat: {coords.lat.toFixed(4)}, Lng: {coords.lng.toFixed(4)}</span>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>

            {/* Selected Client Operational Card */}
            {selectedMapClient && (
              <div className="bg-white border border-slate-200 p-5 rounded-2xl shadow-sm space-y-3 animate-fade-in">
                <div className="flex justify-between items-start">
                  <div>
                    <h5 className="text-xs font-bold uppercase tracking-wider text-slate-400 font-mono">Selected Site</h5>
                    <h4 className="text-sm font-bold text-slate-900">{selectedMapClient.name}</h4>
                  </div>
                  <button 
                    onClick={() => {
                      setSelectedMapClient(null);
                      setShowRoute(false);
                    }}
                    className="p-1 hover:bg-slate-100 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <XCircle className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex justify-between border-b border-slate-50 pb-1.5">
                    <span className="text-slate-400 font-medium">Phone</span>
                    <span className="font-semibold text-slate-800 font-mono">
                      {selectedMapClient.phone} {selectedMapClient.phoneTitle ? `(${selectedMapClient.phoneTitle})` : ''}
                    </span>
                  </div>
                  <div className="flex justify-between border-b border-slate-50 pb-1.5">
                    <span className="text-slate-400 font-medium">Service Frequency</span>
                    <span className="font-semibold text-slate-800">{selectedMapClient.frequency} Cleanings / Mo</span>
                  </div>
                  {canViewFinancials(userRole) && (
                    <div className="flex justify-between border-b border-slate-50 pb-1.5">
                      <span className="text-slate-400 font-medium">Price Per Clean</span>
                      <span className="font-semibold text-indigo-600 font-mono">{selectedMapClient.pricePerClean} AED</span>
                    </div>
                  )}
                  {routeInfo && showRoute && (
                    <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 space-y-1 mt-2">
                      <h6 className="text-[10px] font-bold uppercase tracking-widest text-indigo-600 flex items-center gap-1 font-mono">
                        <Navigation className="w-3 h-3" />
                        Truck Dispatch Route (from HQ Depot)
                      </h6>
                      <div className="grid grid-cols-2 gap-2 text-[11px] pt-1 font-mono">
                        <div>
                          <p className="text-[9px] text-slate-400 font-sans uppercase">Est. Distance</p>
                          <p className="font-bold text-slate-800">{routeInfo.distance}</p>
                        </div>
                        <div>
                          <p className="text-[9px] text-slate-400 font-sans uppercase">Est. Driving Time</p>
                          <p className="font-bold text-slate-800">{routeInfo.duration}</p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Right Panel: Map display */}
          <div className="lg:col-span-8 bg-slate-50 border border-slate-200 rounded-2xl shadow-sm overflow-hidden min-h-[500px] flex flex-col relative">
            
            {/* Map Header Status bar */}
            <div className="bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-white border-b border-slate-200 dark:border-slate-800 px-5 py-3 flex items-center justify-between z-10">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                <span className="text-xs font-bold uppercase tracking-wider font-mono">Operations Dispatch Locator</span>
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 font-medium font-mono">
                {clients.length} Commercial Grease Traps Registered
              </div>
            </div>

            {hasValidKey ? (
              <div className="w-full flex-1 min-h-[450px]">
                <APIProvider apiKey={API_KEY} version="weekly">
                  <Map
                    center={mapCenter}
                    zoom={mapZoom}
                    mapId="DEMO_MAP_ID"
                    onCenterChanged={(ev) => setMapCenter(ev.detail.center)}
                    onZoomChanged={(ev) => setMapZoom(ev.detail.zoom)}
                    internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                    style={{ width: '100%', height: '100%' }}
                  >
                    {/* Al Ain Depot Marker */}
                    <Marker position={{ lat: 24.1705, lng: 55.7601 }} title="Al Ain Sanaiya Operations Depot" />

                    {/* Client Markers */}
                    {clients.map((client) => {
                      const coords = getClientCoordinates(client);
                      return (
                        <Marker
                          key={client.id}
                          position={coords}
                          title={client.name}
                          onClick={() => {
                            setSelectedMapClient(client);
                            setMapZoom(14);
                            const distanceKm = (Math.abs(coords.lat - 24.1705) * 111 + Math.abs(coords.lng - 55.7601) * 101).toFixed(1);
                            const minutes = Math.round(parseFloat(distanceKm) * 1.5 + 5);
                            setRouteInfo({
                              distance: `${distanceKm} km`,
                              duration: `${minutes} mins`
                            });
                            setShowRoute(true);
                          }}
                        />
                      );
                    })}

                    {/* InfoWindow for selected client */}
                    {selectedMapClient && (
                      <InfoWindow 
                        position={getClientCoordinates(selectedMapClient)}
                        onCloseClick={() => {
                          setSelectedMapClient(null);
                          setShowRoute(false);
                        }}
                      >
                        <div className="p-1 min-w-[150px]">
                          <p className="font-bold text-xs text-slate-800">{selectedMapClient.name}</p>
                          <p className="text-[10px] text-slate-500 mt-0.5">{selectedMapClient.location}</p>
                          <div className="mt-1.5 pt-1.5 border-t border-slate-100 flex justify-between items-center text-[9px] font-medium font-mono text-indigo-600">
                            <span>{selectedMapClient.serviceType}</span>
                          </div>
                        </div>
                      </InfoWindow>
                    )}
                    <MapRecenterControl />
                  </Map>
                </APIProvider>
              </div>
            ) : (
              // Map Placeholder Setup Instructions screen
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 min-h-[450px]">
                <div className="max-w-md space-y-6">
                  <div className="p-4 bg-indigo-500/10 border border-indigo-500/20 rounded-full w-16 h-16 flex items-center justify-center mx-auto">
                    <MapPin className="w-8 h-8 text-indigo-600 dark:text-indigo-400" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold uppercase tracking-widest text-slate-800 dark:text-white font-mono">Google Maps API Key Required</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 leading-relaxed">
                      To unlock the active geolocator, satellite maps overlays, and actual path routing, configure your Google Maps API Key in AI Studio secrets.
                    </p>
                  </div>

                  <div className="p-4 bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-left text-[11px] space-y-2">
                    <p className="font-bold text-slate-800 dark:text-slate-200">How to activate Google Maps:</p>
                    <ol className="list-decimal pl-4 space-y-1 text-slate-500 dark:text-slate-400">
                      <li>
                        Get an API key: <a href="https://console.cloud.google.com/google/maps-apis/start?utm_campaign=gmp-code-assist-ais" target="_blank" rel="noopener" className="text-indigo-600 dark:text-indigo-400 hover:underline">Google Cloud Console</a>
                      </li>
                      <li>
                        Open <strong>Settings</strong> (⚙️ gear icon, top-right corner) → <strong>Secrets</strong>
                      </li>
                      <li>
                        Add <code>GOOGLE_MAPS_PLATFORM_KEY</code> as secret name and paste your key as the value
                      </li>
                    </ol>
                  </div>

                  {/* Fallback Simulated Client Map Canvas (Shows beautiful coordinates grid) */}
                  <div className="pt-2 text-xs">
                    <div className="p-4 bg-indigo-50/50 dark:bg-indigo-500/5 border border-indigo-100 dark:border-indigo-500/10 rounded-xl space-y-3">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 font-mono">Simulated Site Grid (Active Fallback)</p>
                      <div className="grid grid-cols-2 gap-2 text-[10px]">
                        {clients.slice(0, 6).map(client => {
                          const coords = getClientCoordinates(client);
                          return (
                            <button
                              key={client.id}
                              onClick={() => {
                                setSelectedMapClient(client);
                                setMapCenter(coords);
                                const distanceKm = (Math.abs(coords.lat - 24.1705) * 111 + Math.abs(coords.lng - 55.7601) * 101).toFixed(1);
                                const minutes = Math.round(parseFloat(distanceKm) * 1.5 + 5);
                                setRouteInfo({
                                  distance: `${distanceKm} km`,
                                  duration: `${minutes} mins`
                                });
                                setShowRoute(true);
                              }}
                              className="p-2 bg-white dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 rounded-lg transition text-slate-700 dark:text-slate-300 truncate text-left font-semibold cursor-pointer"
                            >
                              📍 {client.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {activeSubTab === 'routing' && (
        <div id="routing-optimizer-tab" className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-fade-in">
          {/* Left Panel: Settings & Client Selection */}
          <div className="lg:col-span-4 flex flex-col gap-4">
            <div className="bg-white border border-slate-200 p-5 rounded-2xl shadow-sm space-y-4">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-2">
                  <Route className="w-4 h-4 text-indigo-600" />
                  Dispatch Parameters
                </h4>
                <p className="text-[10px] text-slate-400 mt-0.5 leading-relaxed">
                  Configure driver run constraints and select grease trap locations to build the optimal journey.
                </p>
              </div>

              {/* Start Depot Configuration */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Starting Dispatch Hub (Depot)</span>
                  <span className="text-[9px] bg-indigo-50 text-indigo-700 px-1.5 py-0.5 rounded font-mono font-bold uppercase border border-indigo-100">
                    Interactive
                  </span>
                </div>
                
                {/* Predefined Hub Selector */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => {
                      setDepotPreset('sanaiya');
                      setDepot({
                        name: "Al Ain Sanaiya Depot (HQ)",
                        latitude: 24.1705,
                        longitude: 55.7601,
                        location: "Al Ain Industrial Area, Sanaiya"
                      });
                    }}
                    className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                      depotPreset === 'sanaiya'
                        ? 'bg-indigo-50 border-indigo-300 ring-1 ring-indigo-300 text-indigo-700'
                        : 'bg-slate-50 border-slate-100 text-slate-600 hover:border-slate-200 hover:bg-slate-100/50'
                    }`}
                  >
                    <span className="text-[10px] font-bold block">Sanaiya (HQ)</span>
                    <span className="text-[8px] opacity-70 font-mono">24.1705, 55.7601</span>
                  </button>

                  <button
                    onClick={() => {
                      setDepotPreset('central');
                      setDepot({
                        name: "Al Ain Central Hub",
                        latitude: 24.1950,
                        longitude: 55.7550,
                        location: "Al Ain Central Logistics Area"
                      });
                    }}
                    className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                      depotPreset === 'central'
                        ? 'bg-indigo-50 border-indigo-300 ring-1 ring-indigo-300 text-indigo-700'
                        : 'bg-slate-50 border-slate-100 text-slate-600 hover:border-slate-200 hover:bg-slate-100/50'
                    }`}
                  >
                    <span className="text-[10px] font-bold block">Central Hub</span>
                    <span className="text-[8px] opacity-70 font-mono">24.1950, 55.7550</span>
                  </button>

                  <button
                    onClick={() => {
                      setDepotPreset('jimi');
                      setDepot({
                        name: "Al Jimi Dispatch Post",
                        latitude: 24.2467,
                        longitude: 55.7369,
                        location: "Al Jimi Commercial Zone"
                      });
                    }}
                    className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                      depotPreset === 'jimi'
                        ? 'bg-indigo-50 border-indigo-300 ring-1 ring-indigo-300 text-indigo-700'
                        : 'bg-slate-50 border-slate-100 text-slate-600 hover:border-slate-200 hover:bg-slate-100/50'
                    }`}
                  >
                    <span className="text-[10px] font-bold block">Al Jimi Post</span>
                    <span className="text-[8px] opacity-70 font-mono">24.2467, 55.7369</span>
                  </button>

                  <button
                    onClick={() => {
                      setDepotPreset('custom');
                    }}
                    className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                      depotPreset === 'custom'
                        ? 'bg-indigo-50 border-indigo-300 ring-1 ring-indigo-300 text-indigo-700'
                        : 'bg-slate-50 border-slate-100 text-slate-600 hover:border-slate-200 hover:bg-slate-100/50'
                    }`}
                  >
                    <span className="text-[10px] font-bold block">Custom Map Point</span>
                    <span className="text-[8px] opacity-70 font-mono">Click map to set</span>
                  </button>
                </div>

                {/* Display Current Depot Details */}
                <div className="p-3 bg-indigo-50/50 border border-indigo-100 rounded-xl flex items-center gap-2.5">
                  <div className="p-1.5 bg-indigo-100 text-indigo-800 rounded-lg">
                    <Truck className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className="text-[8px] font-bold text-indigo-500 uppercase block font-mono">Active Depot Location</span>
                    <p className="text-[11px] font-bold text-slate-800 truncate">{depot.name}</p>
                    <p className="text-[9px] text-slate-400 truncate">{depot.location}</p>
                  </div>
                </div>

                {/* Custom Depot Inputs */}
                {depotPreset === 'custom' && (
                  <div className="space-y-2 p-3 bg-slate-50 border border-slate-200 rounded-xl animate-fade-in">
                    <div>
                      <label className="block text-[8px] font-bold text-slate-400 uppercase tracking-wider mb-1">Depot Name / Alias</label>
                      <input
                        type="text"
                        value={depot.name}
                        onChange={(e) => setDepot({ ...depot, name: e.target.value })}
                        placeholder="e.g. Western Depot"
                        className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600/10 focus:border-indigo-600"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[8px] font-bold text-slate-400 uppercase tracking-wider mb-1">Latitude</label>
                        <input
                          type="number"
                          step="0.0001"
                          value={depot.latitude}
                          onChange={(e) => setDepot({ ...depot, latitude: Number(e.target.value) })}
                          className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-mono bg-white focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[8px] font-bold text-slate-400 uppercase tracking-wider mb-1">Longitude</label>
                        <input
                          type="number"
                          step="0.0001"
                          value={depot.longitude}
                          onChange={(e) => setDepot({ ...depot, longitude: Number(e.target.value) })}
                          className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs font-mono bg-white focus:outline-none"
                        />
                      </div>
                    </div>
                    <p className="text-[9px] text-indigo-600 leading-relaxed font-medium">
                      💡 <strong>Tip:</strong> You can click anywhere on the Map on the right side to set these coordinates automatically!
                    </p>
                  </div>
                )}
              </div>

              {/* Checkbox Options */}
              <div className="space-y-3 pt-1">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Route Behavior</span>
                <label className="flex items-start gap-3 cursor-pointer p-2.5 bg-slate-50/50 hover:bg-slate-50 border border-slate-100 rounded-xl transition">
                  <input
                    type="checkbox"
                    checked={routingRoundTrip}
                    onChange={(e) => setRoutingRoundTrip(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-600/20"
                  />
                  <div>
                    <span className="text-xs font-bold text-slate-800 block">Round-Trip Optimization</span>
                    <span className="text-[10px] text-slate-400 leading-relaxed block">
                      Driver completes all grease trap jobs, then returns to HQ Depot. (Minimizes total loop distance)
                    </span>
                  </div>
                </label>
              </div>

              {/* Client Selection List */}
              <div className="space-y-2">
                <div className="flex justify-between items-center">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    Select Clients ({selectedRoutingClients.length} included)
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      onClick={() => setSelectedRoutingClients(clients.map(c => c.id || ''))}
                      className="text-[9px] text-indigo-600 hover:text-indigo-800 font-bold transition font-semibold"
                    >
                      All
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      onClick={() => setSelectedRoutingClients([])}
                      className="text-[9px] text-indigo-600 hover:text-indigo-800 font-bold transition font-semibold"
                    >
                      None
                    </button>
                  </div>
                </div>

                <div className="max-h-[250px] overflow-y-auto space-y-1.5 pr-1 border-t border-slate-100 pt-2">
                  {clients.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-400">No registered clients found.</div>
                  ) : (
                    clients.map((client) => {
                      const isChecked = selectedRoutingClients.includes(client.id || '');
                      const coords = getClientCoordinates(client);
                      return (
                        <div
                          key={client.id}
                          onClick={() => {
                            if (isChecked) {
                              setSelectedRoutingClients(selectedRoutingClients.filter(id => id !== client.id));
                            } else {
                              setSelectedRoutingClients([...selectedRoutingClients, client.id || '']);
                            }
                          }}
                          className={`p-2.5 rounded-xl border text-left cursor-pointer transition flex items-center justify-between ${
                            isChecked
                              ? 'bg-indigo-50/40 border-indigo-200'
                              : 'bg-white border-slate-100 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center gap-3 truncate">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              readOnly
                              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-600/20 pointer-events-none"
                            />
                            <div className="truncate">
                              <h5 className="text-xs font-bold text-slate-800 truncate">{client.name}</h5>
                              <p className="text-[9px] text-slate-400 truncate flex items-center gap-1">
                                <MapPin className="w-2.5 h-2.5 shrink-0" /> {client.location}
                              </p>
                            </div>
                          </div>
                          <span className="text-[8px] font-mono font-bold text-slate-400 bg-slate-50 px-1 py-0.5 rounded shrink-0">
                            {coords.lat.toFixed(2)}, {coords.lng.toFixed(2)}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Optimization Action Button */}
              {optimizationError && (
                <p className="text-xs text-rose-500 font-medium bg-rose-50 border border-rose-100 p-3 rounded-xl">
                  ⚠️ {optimizationError}
                </p>
              )}

              <button
                onClick={handleOptimizeRoute}
                disabled={isOptimizing || selectedRoutingClients.length === 0}
                className={`w-full py-3 px-4 rounded-xl font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition cursor-pointer shadow-sm ${
                  selectedRoutingClients.length === 0
                    ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                    : isOptimizing
                    ? 'bg-indigo-50 text-indigo-500 border border-indigo-200'
                    : 'bg-indigo-600 hover:bg-indigo-700 text-white hover:shadow-md'
                }`}
              >
                {isOptimizing ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    Calculating Best Path...
                  </>
                ) : (
                  <>
                    <Shuffle className="w-4 h-4" />
                    Calculate Best Route Sequence
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Right Panel: Analytics, Comparison & Map */}
          <div className="lg:col-span-8 space-y-6">
            {optimizedData ? (
              <div className="space-y-6">
                {/* Stats Grid Dashboard */}
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 animate-fade-in">
                  {/* Cost Savings Badge */}
                  <div className="bg-emerald-500/10 border border-emerald-500/20 p-4 rounded-2xl flex flex-col justify-between relative overflow-hidden">
                    <span className="absolute top-2 right-2 p-1.5 bg-emerald-500/20 text-emerald-800 rounded-full">
                      <Sparkles className="w-3.5 h-3.5 animate-pulse" />
                    </span>
                    <div>
                      <span className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider">Petrol Costs Saved</span>
                      <p className="text-2xl font-black text-emerald-600 font-mono mt-1">
                        {optimizedData.stats.savingsPercentage}%
                      </p>
                    </div>
                    <p className="text-[11px] text-emerald-800 font-semibold mt-1">
                      {canViewFinancials(userRole)
                        ? `Reduced by ${optimizedData.stats.savingsCostAED} AED`
                        : `Distance saved: ${optimizedData.stats.savingsDistanceKm} km`}
                    </p>
                  </div>

                  {/* Estimated Distance comparison */}
                  <div className="bg-white border border-slate-200 p-4 rounded-2xl flex flex-col justify-between">
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Total Travel Distance</span>
                      <p className="text-xl font-black text-slate-800 font-mono mt-1">
                        {optimizedData.stats.optimizedDistanceKm} km
                      </p>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-2">
                      Original distance: <span className="line-through font-mono">{optimizedData.stats.originalDistanceKm} km</span>
                    </p>
                  </div>

                  {/* Duration comparison */}
                  <div className="bg-white border border-slate-200 p-4 rounded-2xl flex flex-col justify-between">
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Estimated Run Time</span>
                      <p className="text-xl font-black text-slate-800 font-mono mt-1">
                        {Math.floor(optimizedData.stats.optimizedDurationMins / 60)}h {optimizedData.stats.optimizedDurationMins % 60}m
                      </p>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-2">
                      Incl. 15m grease trap service per stop
                    </p>
                  </div>

                  {/* Fuel consumption */}
                  <div className="bg-white border border-slate-200 p-4 rounded-2xl flex flex-col justify-between">
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Fuel Consumption</span>
                      <p className="text-xl font-black text-slate-800 font-mono mt-1">
                        {((optimizedData.stats.optimizedDistanceKm * 8) / 100).toFixed(1)} Liters
                      </p>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-2">
                      Saved {((optimizedData.stats.savingsDistanceKm * 8) / 100).toFixed(1)} Liters petrol
                    </p>
                  </div>
                </div>

                {/* Map & Itinerary Row */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  {/* Left Itinerary Column */}
                  <div className="lg:col-span-5 bg-white border border-slate-200 p-5 rounded-2xl shadow-sm flex flex-col gap-4">
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-2">
                        <Compass className="w-4 h-4 text-indigo-600" />
                        Optimal Job Sequence
                      </h4>
                      <p className="text-[10px] text-slate-400 mt-0.5 leading-relaxed">
                        Follow this precise stop order to save time, reduce mileage, and maximize team efficiency.
                      </p>
                    </div>

                    {/* Step Timeline */}
                    <div className="space-y-4 max-h-[350px] overflow-y-auto pr-1">
                      {optimizedData.coordinates.map((coord, idx) => {
                        const isDepot = coord.name.includes("Depot");
                        return (
                          <div key={idx} className="relative flex gap-3 group">
                            {/* Connecting Line */}
                            {idx < optimizedData.coordinates.length - 1 && (
                              <span className="absolute left-[11px] top-[24px] bottom-[-20px] w-0.5 bg-slate-100 group-hover:bg-indigo-100 transition"></span>
                            )}
                            
                            {/* Bullet indicator */}
                            <span className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 z-10 ${
                              isDepot
                                ? 'bg-indigo-600 text-white'
                                : 'bg-slate-100 text-slate-600 group-hover:bg-indigo-50 group-hover:text-indigo-600 transition border border-slate-200'
                            }`}>
                              {idx + 1}
                            </span>

                            {/* Node Info */}
                            <div className="flex-1 min-w-0">
                              <h5 className="text-xs font-bold text-slate-800 truncate">{coord.name}</h5>
                              <p className="text-[10px] text-slate-500 truncate font-medium">
                                {isDepot ? "Operations Logistics Hub" : "Commercial Grease Trap Client"}
                              </p>
                              {/* Extra visual metadata */}
                              <div className="flex gap-2 items-center text-[9px] text-slate-400 font-mono mt-1">
                                <span>Lat: {coord.lat.toFixed(4)}</span>
                                <span>Lng: {coord.lng.toFixed(4)}</span>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Right Map Visualizer */}
                  <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden flex flex-col min-h-[420px] relative">
                    <div className="bg-slate-900 text-white px-4 py-2.5 flex items-center justify-between z-10 text-xs font-bold uppercase tracking-wider font-mono">
                      <span className="flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-pulse"></span>
                        Optimized Route Map Layer
                      </span>
                      <span className="text-[9px] text-slate-400">
                        Click map to change depot
                      </span>
                    </div>

                    {hasValidKey ? (
                      <div className="w-full flex-1 min-h-[350px]">
                        <APIProvider apiKey={API_KEY} version="weekly">
                          <Map
                            center={{ lat: depot.latitude, lng: depot.longitude }}
                            defaultZoom={11}
                            mapId="DEMO_MAP_ID"
                            gestureHandling="cooperative"
                            onClick={handleMapClick}
                            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                            style={{ width: '100%', height: '100%' }}
                          >
                            {/* Selected Depot Marker */}
                            <Marker position={{ lat: depot.latitude, lng: depot.longitude }} title={depot.name} />

                            {/* Client Markers */}
                            {optimizedData.optimizedRoute.map((stop, idx) => (
                              <Marker
                                key={stop.id}
                                position={{ lat: stop.latitude, lng: stop.longitude }}
                                title={`${idx + 1}. ${stop.name}`}
                              />
                            ))}

                            {/* Route Polyline Path */}
                            <CustomPolyline 
                              path={optimizedData.coordinates.map(c => ({ lat: c.lat, lng: c.lng }))} 
                              strokeColor="#4f46e5"
                              strokeWeight={5}
                              strokeOpacity={0.8}
                            />
                            <MapRecenterControl />
                          </Map>
                        </APIProvider>
                      </div>
                    ) : (
                      // Fallback Map visual grid
                      <div className="flex-1 flex flex-col justify-center items-center p-8 bg-slate-950 text-slate-100 text-center space-y-6">
                        <div className="p-3 bg-indigo-500/10 border border-indigo-500/20 rounded-full w-12 h-12 flex items-center justify-center">
                          <Compass className="w-6 h-6 text-indigo-400 animate-spin" style={{ animationDuration: '6s' }} />
                        </div>
                        <div>
                          <h5 className="text-xs font-bold uppercase tracking-widest text-indigo-400 font-mono">Simulated Route Visualization Grid</h5>
                          <p className="text-[11px] text-slate-400 mt-2 max-w-sm leading-relaxed">
                            To unlock live interactive maps rendering with the optimized travel path lines and interactive markers, provide your GOOGLE_MAPS_PLATFORM_KEY in AI Studio secrets.
                          </p>
                        </div>

                        {/* Beautiful schematic coordinate grid fallback */}
                        <div className="w-full max-w-xs border border-slate-800 p-4 rounded-xl bg-slate-900/50 space-y-2 text-left font-mono text-[9px] text-slate-300 font-semibold">
                          <div className="flex justify-between font-bold text-indigo-400 border-b border-slate-800 pb-1.5 uppercase">
                            <span>Step Sequence</span>
                            <span>Coordinates</span>
                          </div>
                          {optimizedData.coordinates.map((coord, idx) => (
                            <div key={idx} className="flex justify-between items-center py-1">
                              <span className="truncate max-w-[150px]">{idx + 1}. {coord.name}</span>
                              <span className="text-slate-400 shrink-0">{coord.lat.toFixed(4)}, {coord.lng.toFixed(4)}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              // Empty/Onboarding State: Beautiful Interactive Depot Picker Map Workspace!
              <div className="grid grid-cols-1 gap-6 animate-fade-in">
                {/* Onboarding Guide banner */}
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-3">
                  <div className="flex items-start gap-4">
                    <div className="p-3 bg-indigo-50 text-indigo-600 rounded-full shrink-0 border border-indigo-100">
                      <Route className="w-6 h-6 animate-pulse" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold uppercase tracking-wider text-slate-800 font-sans">
                        Interactive Logistics Workspace
                      </h3>
                      <p className="text-xs text-slate-500 leading-relaxed mt-1">
                        Select commercial client sites on the left panel to plan a run. Click anywhere on the map below to instantly reposition the starting depot/HQ point.
                      </p>
                    </div>
                  </div>

                  <div className="bg-indigo-50/50 border border-indigo-100/40 p-3.5 rounded-xl text-xs text-indigo-700/90 leading-relaxed font-semibold flex items-center gap-2">
                    <Info className="w-4 h-4 text-indigo-600 shrink-0 animate-bounce" />
                    <span>
                      📍 <strong>Map Interaction:</strong> Click anywhere on the map to set a <strong>Custom Starting Depot Point</strong>. It will dynamically recalibrate route calculations!
                    </span>
                  </div>
                </div>

                {/* Depot Picker Map panel */}
                <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col min-h-[450px] shadow-sm relative">
                  <div className="bg-slate-900 text-white px-5 py-3 flex items-center justify-between z-10 text-xs font-bold uppercase tracking-wider font-mono">
                    <span className="flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                      Starting Point & Site Workspace
                    </span>
                    <span className="text-[9px] text-slate-400 font-mono">
                      HQ Depot: {depot.name}
                    </span>
                  </div>

                  {hasValidKey ? (
                    <div className="w-full flex-1 min-h-[380px]">
                      <APIProvider apiKey={API_KEY} version="weekly">
                        <Map
                          center={{ lat: depot.latitude, lng: depot.longitude }}
                          defaultZoom={11}
                          mapId="DEMO_MAP_ID"
                          gestureHandling="cooperative"
                          onClick={handleMapClick}
                          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                          style={{ width: '100%', height: '100%' }}
                        >
                          {/* Selected Depot Marker */}
                          <Marker position={{ lat: depot.latitude, lng: depot.longitude }} title={depot.name} />

                          {/* Client Markers shown as reference */}
                          {clients.map((client) => {
                            const coords = getClientCoordinates(client);
                            return (
                              <Marker
                                key={client.id}
                                position={coords}
                                title={client.name}
                              />
                            );
                          })}
                          <MapRecenterControl />
                        </Map>
                      </APIProvider>
                    </div>
                  ) : (
                    // Fallback interactive guide
                    <div className="flex-1 flex flex-col justify-center items-center p-8 bg-slate-950 text-slate-100 text-center space-y-6">
                      <div className="p-3 bg-indigo-500/10 border border-indigo-500/20 rounded-full w-12 h-12 flex items-center justify-center">
                        <Compass className="w-6 h-6 text-indigo-400 animate-pulse" />
                      </div>
                      <div>
                        <h5 className="text-xs font-bold uppercase tracking-widest text-indigo-400 font-mono">Workspace Map Reference</h5>
                        <p className="text-[11px] text-slate-400 mt-2 max-w-sm leading-relaxed">
                          To render interactive live maps showing the selected starting depot alongside grease trap locations, provide your Google Maps API Key in secrets.
                        </p>
                      </div>

                      <div className="bg-slate-900/50 border border-slate-800 p-4 rounded-xl text-left font-mono text-[9px] text-slate-300 max-w-sm space-y-2.5">
                        <p className="text-indigo-400 font-bold uppercase text-[10px] tracking-wider">Current Depot Coordinates:</p>
                        <div className="flex justify-between items-center border-b border-slate-800/50 pb-1.5">
                          <span className="text-slate-400">Depot Name</span>
                          <span className="font-bold text-slate-200">{depot.name}</span>
                        </div>
                        <div className="flex justify-between items-center border-b border-slate-800/50 pb-1.5">
                          <span className="text-slate-400">Latitude</span>
                          <span className="font-bold text-slate-200">{depot.latitude.toFixed(4)}</span>
                        </div>
                        <div className="flex justify-between items-center">
                          <span className="text-slate-400">Longitude</span>
                          <span className="font-bold text-slate-200">{depot.longitude.toFixed(4)}</span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Photo lightbox modal */}
      {selectedPhoto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 animate-fade-in">
          <div className="relative max-w-2xl max-h-[90vh] bg-slate-950 p-2 rounded-2xl overflow-hidden shadow-2xl flex flex-col">
            <button
              onClick={() => setSelectedPhoto(null)}
              className="absolute top-4 right-4 p-2 bg-black/60 hover:bg-black/80 rounded-full text-white cursor-pointer transition"
            >
              <XCircle className="w-5 h-5" />
            </button>
            {isVideoUrl(selectedPhoto) ? (
              <video
                src={selectedPhoto}
                controls
                autoPlay
                className="object-contain max-h-[80vh] rounded-xl bg-black"
              />
            ) : (
              <img
                src={selectedPhoto}
                alt="Proof of Service Full"
                className="object-contain max-h-[80vh] rounded-xl"
                referrerPolicy="no-referrer"
              />
            )}
            <div className="p-3 text-center text-slate-400 text-[10px] font-bold uppercase tracking-widest">
              Digital Service Receipt Attachment
            </div>
          </div>
        </div>
      )}
      {/* Gemini Smart Audit Modal */}
      {auditLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 animate-fade-in">
          <div className="bg-white rounded-3xl overflow-hidden shadow-2xl max-w-3xl w-full max-h-[90vh] flex flex-col md:flex-row border border-slate-100">
            {/* Left side: Photo being audited */}
            <div className="md:w-1/2 bg-slate-950 p-4 flex flex-col justify-center items-center relative min-h-[300px]">
              <button
                onClick={() => setAuditLog(null)}
                className="absolute top-4 left-4 z-10 p-2 bg-black/60 hover:bg-black/80 rounded-full text-white cursor-pointer transition md:hidden"
              >
                <XCircle className="w-5 h-5" />
              </button>
              {auditedMedia ? (
                <img
                  src={auditedMedia}
                  alt="Audit target asset"
                  className="max-h-[50vh] md:max-h-[70vh] object-contain rounded-2xl"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="text-slate-400 text-xs">No media available for audit.</div>
              )}
              <div className="absolute bottom-4 left-4 right-4 bg-black/60 backdrop-blur-md px-3 py-1.5 rounded-xl border border-white/10 flex justify-between items-center">
                <span className="text-[10px] font-bold text-slate-200 uppercase tracking-widest font-mono">
                  Stage: {auditedStage} Picture
                </span>
                {/* Switch stage toggle button if other picture is available */}
                <div className="flex gap-1">
                  {((auditLog.beforeMedia && auditLog.beforeMedia.length > 0) || auditLog.beforePicture) && (
                    <button
                      onClick={() => {
                        const beforePic = (auditLog.beforeMedia && auditLog.beforeMedia[0]) || auditLog.beforePicture || null;
                        setAuditedMedia(beforePic);
                        setAuditedStage('before');
                        setAuditResult(null);
                        setAuditError(null);
                      }}
                      className={`text-[9px] px-2 py-1 rounded font-bold uppercase transition ${
                        auditedStage === 'before' ? 'bg-indigo-600 text-white animate-pulse' : 'bg-white/10 text-slate-300 hover:bg-white/20'
                      }`}
                    >
                      Before
                    </button>
                  )}
                  {((auditLog.afterMedia && auditLog.afterMedia.length > 0) || auditLog.afterPicture) && (
                    <button
                      onClick={() => {
                        const afterPic = (auditLog.afterMedia && auditLog.afterMedia[0]) || auditLog.afterPicture || null;
                        setAuditedMedia(afterPic);
                        setAuditedStage('after');
                        setAuditResult(null);
                        setAuditError(null);
                      }}
                      className={`text-[9px] px-2 py-1 rounded font-bold uppercase transition ${
                        auditedStage === 'after' ? 'bg-indigo-600 text-white animate-pulse' : 'bg-white/10 text-slate-300 hover:bg-white/20'
                      }`}
                    >
                      After
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Right side: Audit Control & Result Panel */}
            <div className="md:w-1/2 p-6 flex flex-col justify-between max-h-[90vh] md:max-h-[unset] overflow-y-auto">
              <div className="space-y-4">
                <div className="flex justify-between items-start">
                  <div>
                    <h4 className="text-[10px] font-bold uppercase tracking-widest text-indigo-600 font-mono flex items-center gap-1">
                      <Sparkles className="w-3.5 h-3.5" />
                      Gemini Waste AI
                    </h4>
                    <h3 className="text-sm font-bold text-slate-900 mt-1">Smart Asset Audit</h3>
                    <p className="text-[10px] text-slate-500 font-medium">{getClientName(auditLog.clientId)}</p>
                  </div>
                  <button
                    onClick={() => setAuditLog(null)}
                    className="p-1 hover:bg-slate-100 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer hidden md:block"
                  >
                    <XCircle className="w-5 h-5" />
                  </button>
                </div>

                <div className="border-t border-slate-100 pt-4 space-y-4">
                  {/* Audit trigger section */}
                  {!auditResult && !auditLoading && (
                    <div className="space-y-3">
                      <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100 space-y-2">
                        <p className="text-[11px] text-slate-600 font-medium leading-relaxed">
                          Gemini will analyze the grease trap fluid status, blockage metrics, border alignments, and structural sanitation levels based on this digital image proof.
                        </p>
                        <div className="flex items-start gap-1.5 text-[9px] text-amber-600 bg-amber-50/60 p-2 rounded-lg border border-amber-100/50">
                          <Info className="w-3.5 h-3.5 shrink-0" />
                          <span>Requires Gemini API Key in secrets. Analysis usually takes 2-4 seconds.</span>
                        </div>
                      </div>

                      <button
                        onClick={runGeminiAudit}
                        disabled={!auditedMedia}
                        className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white font-bold text-xs uppercase tracking-wider rounded-xl cursor-pointer transition shadow-md flex items-center justify-center gap-1.5"
                      >
                        <Sparkles className="w-4 h-4" />
                        Analyze Asset Image
                      </button>
                    </div>
                  )}

                  {/* Loading State */}
                  {auditLoading && (
                    <div className="py-12 flex flex-col items-center justify-center space-y-4">
                      <div className="relative">
                        <div className="w-12 h-12 rounded-full border-4 border-indigo-100 border-t-indigo-600 animate-spin"></div>
                        <Sparkles className="w-5 h-5 text-indigo-500 absolute inset-0 m-auto animate-pulse" />
                      </div>
                      <div className="text-center space-y-1">
                        <p className="text-xs font-bold text-slate-800 animate-pulse">{auditLoadingMessage}</p>
                        <p className="text-[10px] text-slate-400 font-medium font-mono">Digital Twin Scanning Active...</p>
                      </div>
                    </div>
                  )}

                  {/* Error State */}
                  {auditError && (
                    <div className="bg-rose-50 border border-rose-100 p-4 rounded-2xl space-y-3">
                      <p className="text-xs font-bold text-rose-700 flex items-center gap-1.5">
                        <XCircle className="w-4 h-4" />
                        Audit Analysis Failed
                      </p>
                      <p className="text-[11px] text-rose-600 leading-relaxed">
                        {auditError}
                      </p>
                      <button
                        onClick={runGeminiAudit}
                        className="text-[10px] font-bold text-rose-700 underline hover:text-rose-800 block cursor-pointer"
                      >
                        Retry analysis
                      </button>
                    </div>
                  )}

                  {/* Audit Results Report Display */}
                  {auditResult && (
                    <div className="space-y-4 animate-fade-in">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Report Summary</span>
                        <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase border ${
                          auditResult.status === 'cleared' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                          auditResult.status === 'warning' ? 'bg-amber-50 text-amber-700 border-amber-200' :
                          'bg-rose-50 text-rose-700 border-rose-200'
                        }`}>
                          {auditResult.status}
                        </span>
                      </div>

                      {/* Cleanliness Rating Card */}
                      <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100 space-y-2.5">
                        <div className="flex justify-between items-center">
                          <span className="text-xs font-bold text-slate-700">Cleanliness Rating Score</span>
                          <span className="text-xs font-bold font-mono text-indigo-600">{auditResult.rating} / 10</span>
                        </div>
                        {/* Dynamic Rating Progress Bar */}
                        <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                          <div 
                            className={`h-full transition-all duration-500 rounded-full ${
                              auditResult.rating >= 8 ? 'bg-emerald-500' :
                              auditResult.rating >= 5 ? 'bg-amber-500' :
                              'bg-rose-500'
                            }`}
                            style={{ width: `${auditResult.rating * 10}%` }}
                          />
                        </div>
                      </div>

                      {/* AI Evaluation feedback findings */}
                      <div className="space-y-1.5">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400 font-mono">Audit Findings</span>
                        <p className="text-[11px] text-slate-700 leading-relaxed font-medium bg-indigo-50/40 p-3.5 rounded-2xl border border-indigo-100/50">
                          {auditResult.feedback}
                        </p>
                      </div>

                      {/* Action trigger to re-run */}
                      <button
                        onClick={runGeminiAudit}
                        className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer transition font-mono"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Re-run image analysis
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Modal Footer */}
              <div className="border-t border-slate-100 pt-4 mt-6 flex justify-between items-center text-[9px] text-slate-400 font-mono">
                <span>Model: gemini-3.5-flash</span>
                <span>Audit ID: WT-{auditLog.id?.substring(0,6).toUpperCase()}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
