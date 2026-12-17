import React, { useState, useEffect } from 'react';
import WingiLoader from './WingiLoader';
import { 
  User, 
  Clock, 
  Activity, 
  MapPin, 
  Smartphone, 
  Laptop, 
  Tablet, 
  CheckCircle2, 
  AlertCircle, 
  History, 
  Search, 
  Filter, 
  QrCode, 
  Building2, 
  Phone, 
  Calendar, 
  FileText, 
  Eye, 
  RefreshCw, 
  SlidersHorizontal,
  ChevronRight,
  ExternalLink,
  Shield,
  Layers
} from 'lucide-react';
import { db, collection, onSnapshot, query } from '../firebase';
import { ClientActivityLog, ClientSessionPresence, QrScanLog } from '../types';

export const ITClientActivityDesk: React.FC = () => {
  const [clients, setClients] = useState<any[]>([]);
  const [presenceList, setPresenceList] = useState<ClientSessionPresence[]>([]);
  const [activityLogs, setActivityLogs] = useState<ClientActivityLog[]>([]);
  const [qrScans, setQrScans] = useState<QrScanLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'online' | 'today' | 'offline'>('all');
  const [selectedClientForModal, setSelectedClientForModal] = useState<any | null>(null);

  // Subscribe to Clients collection
  useEffect(() => {
    const q = query(collection(db, 'clients'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: any[] = [];
      snapshot.forEach((doc) => {
        list.push({ id: doc.id, ...doc.data() });
      });
      setClients(list);
    }, (err) => {
      console.error('Error fetching clients:', err);
    });
    return () => unsubscribe();
  }, []);

  // Subscribe to Online Presence & Telemetry
  useEffect(() => {
    const q = query(collection(db, 'online_presence'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: ClientSessionPresence[] = [];
      snapshot.forEach((doc) => {
        list.push({ id: doc.id, ...(doc.data() as Omit<ClientSessionPresence, 'id'>) });
      });
      setPresenceList(list);
    }, (err) => {
      console.error('Error fetching presence:', err);
    });
    return () => unsubscribe();
  }, []);

  // Subscribe to IT Activity Logs
  useEffect(() => {
    const q = query(collection(db, 'it_activity_logs'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: ClientActivityLog[] = [];
      snapshot.forEach((doc) => {
        list.push({ id: doc.id, ...(doc.data() as Omit<ClientActivityLog, 'id'>) });
      });
      list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
      setActivityLogs(list);
      setLoading(false);
    }, (err) => {
      console.error('Error fetching activity logs:', err);
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  // Subscribe to QR Scans
  useEffect(() => {
    const q = query(collection(db, 'qr_scan_logs'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: QrScanLog[] = [];
      snapshot.forEach((doc) => {
        list.push({ id: doc.id, ...(doc.data() as Omit<QrScanLog, 'id'>) });
      });
      setQrScans(list);
    }, (err) => {
      console.error('Error fetching qr scans:', err);
    });
    return () => unsubscribe();
  }, []);

  // Build unified client audit cards with presence, login time, offline time, qr scans, and recent actions
  const clientAuditProfiles = clients.map((client) => {
    const presence = presenceList.find(p => p.clientId === client.id || p.id === client.id);
    const clientLogs = activityLogs.filter(l => l.clientId === client.id);
    const clientQrScans = qrScans.filter(q => q.clientId === client.id);

    // Derive login & offline times from presence or activity logs
    let loginTime = presence?.loginTime || presence?.loginAt;
    let offlineTime = presence?.offlineTime || presence?.logoutAt;
    let lastActive = presence?.lastActive || (clientLogs.length > 0 ? clientLogs[0].timestamp : undefined);
    let deviceModel = presence?.deviceModel || (clientQrScans.length > 0 ? clientQrScans[0].deviceModel : undefined) || 'Unknown Device';
    let location = presence?.location || client.location || 'Al Ain, UAE';
    let status = presence?.status || 'offline';

    // If client had recent activity in last 10 minutes, consider active
    if (!loginTime && clientLogs.length > 0) {
      const firstLoginAction = clientLogs.find(l => l.action === 'login') || clientLogs[clientLogs.length - 1];
      loginTime = firstLoginAction.timestamp;
    }

    if (!offlineTime && status === 'offline' && lastActive) {
      offlineTime = lastActive;
    }

    return {
      ...client,
      status,
      loginTime,
      offlineTime,
      lastActive,
      deviceModel,
      location,
      totalQrScans: clientQrScans.length,
      activityLogs: clientLogs,
      qrScans: clientQrScans,
      latestAction: clientLogs.length > 0 ? clientLogs[0] : null
    };
  });

  // Filter clients
  const filteredClients = clientAuditProfiles.filter((client) => {
    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase();
      const matchName = (client.name || '').toLowerCase().includes(q);
      const matchBranch = (client.branchName || '').toLowerCase().includes(q);
      const matchLocation = (client.location || '').toLowerCase().includes(q);
      const matchId = (client.id || '').toLowerCase().includes(q);
      const matchPhone = (client.phone || '').toLowerCase().includes(q);
      if (!matchName && !matchBranch && !matchLocation && !matchId && !matchPhone) {
        return false;
      }
    }

    if (statusFilter === 'online' && client.status !== 'online') {
      return false;
    }
    if (statusFilter === 'offline' && client.status !== 'offline') {
      return false;
    }
    if (statusFilter === 'today') {
      if (!client.lastActive) return false;
      const actDate = new Date(client.lastActive).toDateString();
      const today = new Date().toDateString();
      if (actDate !== today) return false;
    }

    return true;
  });

  const onlineClientsCount = clientAuditProfiles.filter(c => c.status === 'online').length;
  const totalScansAcrossAll = qrScans.length;
  const activeTodayCount = clientAuditProfiles.filter(c => {
    if (!c.lastActive) return false;
    return new Date(c.lastActive).toDateString() === new Date().toDateString();
  }).length;

  const formatTimestamp = (ts?: string) => {
    if (!ts) return 'Not recorded';
    try {
      const d = new Date(ts);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' (' + d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ')';
    } catch {
      return ts;
    }
  };

  return (
    <div className="space-y-6 animate-fade-in text-left">
      
      {/* High-Level IT Status Overview Ribbon */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest font-mono">Registered Client Accounts</span>
            <h3 className="text-2xl font-black text-slate-800">{clients.length}</h3>
            <span className="text-[10px] text-indigo-600 font-bold">Tracked Facilities</span>
          </div>
          <div className="p-3 bg-indigo-50 text-indigo-600 rounded-2xl">
            <Building2 className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest font-mono">Live Online Sessions</span>
            <h3 className="text-2xl font-black text-emerald-600">{onlineClientsCount}</h3>
            <span className="text-[10px] text-emerald-600 font-bold flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping"></span>
              Active In Portals Now
            </span>
          </div>
          <div className="p-3 bg-emerald-50 text-emerald-600 rounded-2xl">
            <Activity className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest font-mono">Active Today</span>
            <h3 className="text-2xl font-black text-slate-800">{activeTodayCount}</h3>
            <span className="text-[10px] text-slate-500 font-medium">Logged in / Scanned</span>
          </div>
          <div className="p-3 bg-amber-50 text-amber-600 rounded-2xl">
            <Clock className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest font-mono">Total QR Inspections</span>
            <h3 className="text-2xl font-black text-slate-800">{totalScansAcrossAll}</h3>
            <span className="text-[10px] text-purple-600 font-bold">Audited by IT Desk</span>
          </div>
          <div className="p-3 bg-purple-50 text-purple-600 rounded-2xl">
            <QrCode className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* Main Client Audit Explorer */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        
        {/* Search & Filter Header */}
        <div className="p-5 bg-slate-50/70 border-b border-slate-200 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h4 className="text-xs font-black uppercase tracking-widest text-slate-800 flex items-center gap-2 font-mono">
                <User className="w-4 h-4 text-indigo-600" />
                Client Session & Activity Audit Desk
              </h4>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Monitor client login timestamps, offline timestamps, device hardware, location coordinates, QR inspections, and live action trails.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-200 font-mono">
                Real-Time Auditing
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Search Input */}
            <div className="relative flex-1 min-w-[240px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search by client name, branch, ID, location, or phone..."
                className="w-full pl-9 pr-4 py-2 bg-white border border-slate-200 focus:border-indigo-500 rounded-xl text-xs font-semibold text-slate-800 transition outline-none"
              />
            </div>

            {/* Status Filter */}
            <div className="flex bg-slate-200/60 p-0.5 rounded-xl border border-slate-300 text-[10px] font-bold select-none">
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                  statusFilter === 'all' ? 'bg-white text-slate-800 shadow-xs font-black' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                All Clients ({clients.length})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('online')}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer flex items-center gap-1 ${
                  statusFilter === 'online' ? 'bg-white text-slate-800 shadow-xs font-black' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                Online ({onlineClientsCount})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('today')}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                  statusFilter === 'today' ? 'bg-white text-slate-800 shadow-xs font-black' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Active Today ({activeTodayCount})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('offline')}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                  statusFilter === 'offline' ? 'bg-white text-slate-800 shadow-xs font-black' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Offline
              </button>
            </div>
          </div>
        </div>

        {/* Client Cards List */}
        {loading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-2">
            <WingiLoader fullScreen={false} size="sm" />
            <span className="text-xs font-bold text-slate-400 font-mono uppercase tracking-widest">
              Compiling Client Presence & Audit Records...
            </span>
          </div>
        ) : filteredClients.length === 0 ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3 bg-slate-50/20 text-center px-4">
            <div className="p-3.5 bg-slate-100 text-slate-400 rounded-2xl border border-slate-200">
              <User className="w-8 h-8" />
            </div>
            <div className="space-y-1">
              <h5 className="text-xs font-bold text-slate-800 uppercase tracking-wider">No Clients Match Search Filter</h5>
              <p className="text-[11px] text-slate-400 max-w-sm">
                Try modifying your search term or selecting "All Clients" to view all accounts.
              </p>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredClients.map((client) => {
              const isOnline = client.status === 'online';

              return (
                <div 
                  key={client.id}
                  className="p-5 hover:bg-slate-50/80 transition flex flex-col xl:flex-row xl:items-center justify-between gap-5"
                >
                  {/* Left Column: Client Identity & Presence */}
                  <div className="flex items-start gap-3.5 min-w-[280px]">
                    <div className="relative">
                      <div className="w-11 h-11 rounded-2xl bg-slate-900 text-white font-black text-sm flex items-center justify-center shadow-xs">
                        {client.name ? client.name.substring(0, 2).toUpperCase() : 'CL'}
                      </div>
                      <span 
                        className={`absolute -bottom-1 -right-1 w-3.5 h-3.5 rounded-full border-2 border-white ${
                          isOnline ? 'bg-emerald-500' : 'bg-slate-300'
                        }`}
                        title={isOnline ? 'Online Now' : 'Offline'}
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <h5 className="text-sm font-black text-slate-900">{client.name}</h5>
                        <span className={`px-2 py-0.5 rounded-md text-[9px] font-extrabold uppercase tracking-wider whitespace-nowrap ${
                          isOnline 
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' 
                            : 'bg-slate-100 text-slate-500 border border-slate-200'
                        }`}>
                          {isOnline ? 'Online Now' : 'Offline'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-medium">
                        <span className="flex items-center gap-1">
                          <Building2 className="w-3.5 h-3.5 text-slate-400" />
                          {client.branchName || client.location || 'Al Ain'}
                        </span>
                        <span>•</span>
                        <span className="font-mono text-[10px] text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-100">
                          ID: {client.id}
                        </span>
                        {client.phone && (
                          <>
                            <span>•</span>
                            <span className="font-mono text-[10px] text-slate-600">{client.phone}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Middle Column: Timestamps & Device Info */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1 min-w-[320px] bg-slate-50/80 border border-slate-200/80 rounded-2xl p-3.5">
                    {/* Login & Offline Times */}
                    <div className="space-y-1.5 text-xs">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-400 font-medium flex items-center gap-1 font-mono">
                          <Clock className="w-3 h-3 text-emerald-500" />
                          Login Time:
                        </span>
                        <span className="font-bold text-slate-800 font-mono">
                          {formatTimestamp(client.loginTime)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-400 font-medium flex items-center gap-1 font-mono">
                          <Clock className="w-3 h-3 text-slate-400" />
                          Became Offline:
                        </span>
                        <span className="font-bold text-slate-600 font-mono">
                          {isOnline ? (
                            <span className="text-emerald-600 font-extrabold">Active Session</span>
                          ) : (
                            formatTimestamp(client.offlineTime)
                          )}
                        </span>
                      </div>
                    </div>

                    {/* Device & Location */}
                    <div className="space-y-1.5 text-xs border-t sm:border-t-0 sm:border-l border-slate-200 sm:pl-3 pt-2 sm:pt-0">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-400 font-medium flex items-center gap-1 font-mono">
                          <Smartphone className="w-3 h-3 text-indigo-500" />
                          Device:
                        </span>
                        <span className="font-bold text-slate-800 truncate max-w-[140px]" title={client.deviceModel}>
                          {client.deviceModel}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-400 font-medium flex items-center gap-1 font-mono">
                          <MapPin className="w-3 h-3 text-rose-500" />
                          Location:
                        </span>
                        <span className="font-bold text-slate-700 truncate max-w-[140px]" title={client.location}>
                          {client.location}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Right Column: Actions Trail & Detail Button */}
                  <div className="flex flex-col sm:flex-row xl:flex-col items-start sm:items-center xl:items-end justify-between gap-3 min-w-[200px]">
                    <div className="flex items-center gap-2">
                      <div className="bg-purple-50 border border-purple-200 text-purple-700 px-2.5 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1">
                        <QrCode className="w-3 h-3" />
                        <span>{client.totalQrScans} QR Scans</span>
                      </div>

                      <div className="bg-slate-100 border border-slate-200 text-slate-700 px-2.5 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1">
                        <Layers className="w-3 h-3" />
                        <span>{client.activityLogs.length} Actions</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSelectedClientForModal(client)}
                      className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition flex items-center gap-1.5 cursor-pointer shadow-xs"
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>Full Audit Trail</span>
                    </button>
                  </div>

                </div>
              );
            })}
          </div>
        )}

      </div>

      {/* Client Full History & Chronological Action Trail Modal */}
      {selectedClientForModal && (
        <div 
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setSelectedClientForModal(null)}
        >
          <div 
            className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-2xl w-full p-6 space-y-5 animate-scale-in text-left max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-100 pb-4 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center font-black">
                  {selectedClientForModal.name ? selectedClientForModal.name.substring(0, 2).toUpperCase() : 'CL'}
                </div>
                <div>
                  <h4 className="text-sm font-black text-slate-900">
                    {selectedClientForModal.name} — Full Action Audit
                  </h4>
                  <p className="text-[11px] text-slate-400 font-mono">
                    Client ID: {selectedClientForModal.id} • {selectedClientForModal.branchName || selectedClientForModal.location}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedClientForModal(null)}
                className="p-2 text-slate-400 hover:text-slate-600 rounded-lg"
              >
                ✕
              </button>
            </div>

            {/* Quick Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-slate-50 p-3.5 rounded-2xl border border-slate-200 shrink-0 text-xs">
              <div>
                <span className="text-[9px] font-bold uppercase text-slate-400 font-mono block">Current Status</span>
                <span className={`font-bold ${selectedClientForModal.status === 'online' ? 'text-emerald-600' : 'text-slate-600'}`}>
                  {selectedClientForModal.status === 'online' ? '● Online Now' : '○ Offline'}
                </span>
              </div>
              <div>
                <span className="text-[9px] font-bold uppercase text-slate-400 font-mono block">Login Time</span>
                <span className="font-bold text-slate-800 font-mono text-[11px]">
                  {formatTimestamp(selectedClientForModal.loginTime)}
                </span>
              </div>
              <div>
                <span className="text-[9px] font-bold uppercase text-slate-400 font-mono block">Offline Time</span>
                <span className="font-bold text-slate-800 font-mono text-[11px]">
                  {selectedClientForModal.status === 'online' ? 'Active Session' : formatTimestamp(selectedClientForModal.offlineTime)}
                </span>
              </div>
              <div>
                <span className="text-[9px] font-bold uppercase text-slate-400 font-mono block">Last Device</span>
                <span className="font-bold text-slate-800 text-[11px] truncate block" title={selectedClientForModal.deviceModel}>
                  {selectedClientForModal.deviceModel}
                </span>
              </div>
            </div>

            {/* Chronological Action Timeline */}
            <div className="flex-1 overflow-y-auto space-y-3 pr-1">
              <h5 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-indigo-600" />
                Chronological Activity Trail ({selectedClientForModal.activityLogs.length + selectedClientForModal.qrScans.length} events)
              </h5>

              {selectedClientForModal.activityLogs.length === 0 && selectedClientForModal.qrScans.length === 0 ? (
                <div className="py-12 text-center text-slate-400 text-xs">
                  No recorded actions yet for this client account.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {/* Merge QR Scans into Timeline */}
                  {[
                    ...selectedClientForModal.activityLogs.map((a: any) => ({ ...a, type: 'action' })),
                    ...selectedClientForModal.qrScans.map((q: any) => ({
                      id: q.id,
                      timestamp: q.scannedAt,
                      actionTitle: 'Grease Trap QR Code Scanned',
                      actionDetails: `Scanned certificate #${q.certificateId || 'LATEST'} from ${q.deviceModel || 'Mobile'}`,
                      deviceModel: q.deviceModel,
                      location: q.locationInfo?.approxLocation || q.clientLocation,
                      type: 'qr_scan'
                    }))
                  ]
                    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
                    .map((item: any, idx: number) => {
                      const isQr = item.type === 'qr_scan';
                      return (
                        <div 
                          key={item.id || idx}
                          className={`p-3.5 rounded-2xl border text-xs flex items-start gap-3 ${
                            isQr 
                              ? 'bg-purple-50/50 border-purple-200' 
                              : 'bg-white border-slate-200'
                          }`}
                        >
                          <div className={`p-2 rounded-xl shrink-0 mt-0.5 ${
                            isQr ? 'bg-purple-100 text-purple-700' : 'bg-indigo-50 text-indigo-600'
                          }`}>
                            {isQr ? <QrCode className="w-4 h-4" /> : <Activity className="w-4 h-4" />}
                          </div>

                          <div className="flex-1 space-y-1">
                            <div className="flex items-center justify-between">
                              <h6 className="font-bold text-slate-900">{item.actionTitle || 'Activity Event'}</h6>
                              <span className="text-[10px] text-slate-400 font-mono">
                                {formatTimestamp(item.timestamp)}
                              </span>
                            </div>

                            <p className="text-[11px] text-slate-600 font-medium">
                              {item.actionDetails || 'Action performed on portal'}
                            </p>

                            <div className="flex flex-wrap items-center gap-3 text-[10px] text-slate-400 font-mono pt-1">
                              {item.deviceModel && (
                                <span className="flex items-center gap-1">
                                  <Smartphone className="w-3 h-3 text-slate-400" />
                                  {item.deviceModel}
                                </span>
                              )}
                              {item.location && (
                                <span className="flex items-center gap-1">
                                  <MapPin className="w-3 h-3 text-rose-400" />
                                  {item.location}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="pt-3 border-t border-slate-100 flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setSelectedClientForModal(null)}
                className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-black uppercase tracking-wider transition cursor-pointer"
              >
                Close Audit View
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default ITClientActivityDesk;
