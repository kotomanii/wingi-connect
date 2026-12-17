import React, { useState, useEffect } from 'react';
import WingiLoader from './WingiLoader';
import { 
  QrCode, 
  Smartphone, 
  Laptop, 
  Tablet, 
  MapPin, 
  Clock, 
  Search, 
  Filter, 
  ShieldCheck, 
  RefreshCw, 
  Info, 
  ExternalLink, 
  Calendar, 
  Globe, 
  CheckCircle2, 
  User, 
  Building2,
  SlidersHorizontal,
  ChevronRight,
  Eye,
  Hash,
  Activity,
  Layers,
  Check
} from 'lucide-react';
import { db, collection, onSnapshot, query } from '../firebase';
import { QrScanLog } from '../types';

export const ITQrScanTelemetry: React.FC = () => {
  const [scanLogs, setScanLogs] = useState<QrScanLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [platformFilter, setPlatformFilter] = useState<'all' | 'mobile' | 'tablet' | 'desktop'>('all');
  const [deviceBrandFilter, setDeviceBrandFilter] = useState<'all' | 'iphone' | 'android' | 'desktop'>('all');
  const [timeframeFilter, setTimeframeFilter] = useState<'all' | 'today' | '7days' | '30days'>('all');
  const [selectedScanDetail, setSelectedScanDetail] = useState<QrScanLog | null>(null);

  // Subscribe to real-time QR Scan Logs from Firestore
  useEffect(() => {
    setLoading(true);
    const q = query(collection(db, 'qr_scan_logs'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: QrScanLog[] = [];
      snapshot.forEach((doc) => {
        list.push({ id: doc.id, ...(doc.data() as Omit<QrScanLog, 'id'>) });
      });

      // Sort newest scans first
      list.sort((a, b) => new Date(b.scannedAt).getTime() - new Date(a.scannedAt).getTime());
      setScanLogs(list);
      setLoading(false);
    }, (err) => {
      console.error('Error fetching QR scan telemetry:', err);
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  // Filter scans based on search and filters
  const filteredLogs = scanLogs.filter((log) => {
    // Search match
    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase();
      const matchClient = (log.clientName || '').toLowerCase().includes(q);
      const matchLocation = (log.clientLocation || '').toLowerCase().includes(q) || (log.locationInfo?.approxLocation || '').toLowerCase().includes(q);
      const matchDevice = (log.deviceModel || '').toLowerCase().includes(q) || (log.deviceType || '').toLowerCase().includes(q) || (log.browser || '').toLowerCase().includes(q);
      const matchCert = (log.certificateId || '').toLowerCase().includes(q);
      if (!matchClient && !matchLocation && !matchDevice && !matchCert) {
        return false;
      }
    }

    // Platform filter
    if (platformFilter !== 'all' && log.platform !== platformFilter) {
      return false;
    }

    // Device brand filter
    if (deviceBrandFilter === 'iphone' && !/iPhone|Apple/i.test(log.deviceModel || log.deviceType)) {
      return false;
    }
    if (deviceBrandFilter === 'android' && !/Android|Samsung|Pixel|Xiaomi/i.test(log.deviceModel || log.deviceType)) {
      return false;
    }
    if (deviceBrandFilter === 'desktop' && log.platform !== 'desktop') {
      return false;
    }

    // Timeframe filter
    if (timeframeFilter !== 'all') {
      const scanDate = new Date(log.scannedAt).getTime();
      const now = Date.now();
      const dayMs = 24 * 60 * 60 * 1000;
      if (timeframeFilter === 'today' && now - scanDate > dayMs) return false;
      if (timeframeFilter === '7days' && now - scanDate > 7 * dayMs) return false;
      if (timeframeFilter === '30days' && now - scanDate > 30 * dayMs) return false;
    }

    return true;
  });

  // Calculate high-level stats
  const totalScans = scanLogs.length;
  const todayScans = scanLogs.filter(s => {
    const scanDate = new Date(s.scannedAt);
    const today = new Date();
    return scanDate.toDateString() === today.toDateString();
  }).length;

  const mobileCount = scanLogs.filter(s => s.platform === 'mobile' || s.platform === 'tablet').length;
  const uniqueFacilities = new Set(scanLogs.map(s => s.clientId)).size;

  const getDeviceIcon = (platform?: string, deviceType?: string) => {
    if (/iPad|Tablet/i.test(deviceType || '') || platform === 'tablet') {
      return <Tablet className="w-4 h-4 text-purple-500" />;
    }
    if (/iPhone|Android|Mobile/i.test(deviceType || '') || platform === 'mobile') {
      return <Smartphone className="w-4 h-4 text-emerald-500" />;
    }
    return <Laptop className="w-4 h-4 text-indigo-500" />;
  };

  return (
    <div className="space-y-6 animate-fade-in text-left">
      
      {/* Telemetry Metrics Ribbon */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest font-mono">Total QR Scans Logged</span>
            <h3 className="text-2xl font-black text-slate-800">{totalScans}</h3>
            <span className="text-[10px] text-emerald-600 font-bold flex items-center gap-1">
              <Activity className="w-3 h-3" />
              Live Telemetry Stream
            </span>
          </div>
          <div className="p-3 bg-indigo-50 text-indigo-600 rounded-2xl">
            <QrCode className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest font-mono">Scanned Today</span>
            <h3 className="text-2xl font-black text-slate-800">{todayScans}</h3>
            <span className="text-[10px] text-indigo-600 font-bold">Past 24 Hours Activity</span>
          </div>
          <div className="p-3 bg-emerald-50 text-emerald-600 rounded-2xl">
            <Clock className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest font-mono">Mobile / Field Devices</span>
            <h3 className="text-2xl font-black text-slate-800">
              {totalScans > 0 ? `${Math.round((mobileCount / totalScans) * 100)}%` : '100%'}
            </h3>
            <span className="text-[10px] text-slate-500 font-medium">{mobileCount} Inspectors on Mobile</span>
          </div>
          <div className="p-3 bg-purple-50 text-purple-600 rounded-2xl">
            <Smartphone className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest font-mono">Audited Facilities</span>
            <h3 className="text-2xl font-black text-slate-800">{uniqueFacilities}</h3>
            <span className="text-[10px] text-slate-500 font-medium">Distinct Establishment Sites</span>
          </div>
          <div className="p-3 bg-amber-50 text-amber-600 rounded-2xl">
            <Building2 className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* Main Telemetry Explorer Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        
        {/* Controls & Search Header */}
        <div className="p-5 bg-slate-50/70 border-b border-slate-200 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h4 className="text-xs font-black uppercase tracking-widest text-slate-800 flex items-center gap-2 font-mono">
                <QrCode className="w-4 h-4 text-indigo-600" />
                Real-Time QR Inspection & Device Telemetry Logs
              </h4>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Detailed audit trail capturing exact device model, browser, scan timestamp, approximate/GPS location, and target compliance certificates.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200 font-mono">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping"></span>
                IT Desk Active Listener
              </span>
            </div>
          </div>

          {/* Search and Filters Bar */}
          <div className="flex flex-wrap items-center gap-3">
            {/* Search Input */}
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search by facility name, device model, certificate ID, or location..."
                className="w-full pl-9 pr-4 py-2 bg-white border border-slate-200 focus:border-indigo-500 rounded-xl text-xs font-semibold text-slate-800 transition outline-none"
              />
            </div>

            {/* Device Brand Filter */}
            <div className="flex bg-slate-200/60 p-0.5 rounded-xl border border-slate-300 text-[10px] font-bold select-none">
              <button
                type="button"
                onClick={() => setDeviceBrandFilter('all')}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                  deviceBrandFilter === 'all' ? 'bg-white text-slate-800 shadow-xs font-black' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                All Devices
              </button>
              <button
                type="button"
                onClick={() => setDeviceBrandFilter('iphone')}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer flex items-center gap-1 ${
                  deviceBrandFilter === 'iphone' ? 'bg-white text-slate-800 shadow-xs font-black' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Smartphone className="w-3 h-3 text-emerald-500" />
                iPhone / iOS
              </button>
              <button
                type="button"
                onClick={() => setDeviceBrandFilter('android')}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer flex items-center gap-1 ${
                  deviceBrandFilter === 'android' ? 'bg-white text-slate-800 shadow-xs font-black' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Smartphone className="w-3 h-3 text-indigo-500" />
                Android
              </button>
              <button
                type="button"
                onClick={() => setDeviceBrandFilter('desktop')}
                className={`px-3 py-1.5 rounded-lg transition cursor-pointer flex items-center gap-1 ${
                  deviceBrandFilter === 'desktop' ? 'bg-white text-slate-800 shadow-xs font-black' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Laptop className="w-3 h-3 text-purple-500" />
                Desktop
              </button>
            </div>

            {/* Timeframe Filter */}
            <div className="flex bg-slate-200/60 p-0.5 rounded-xl border border-slate-300 text-[10px] font-bold select-none">
              {(['all', 'today', '7days'] as const).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setTimeframeFilter(tf)}
                  className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                    timeframeFilter === tf ? 'bg-white text-slate-800 shadow-xs font-black' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {tf === 'all' ? 'All Time' : tf === 'today' ? 'Today' : 'Past 7 Days'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Scan Log Feed & Table */}
        {loading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-2">
            <WingiLoader fullScreen={false} size="sm" />
            <span className="text-xs font-bold text-slate-400 font-mono uppercase tracking-widest">
              Connecting to Firestore QR Telemetry Stream...
            </span>
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3 bg-slate-50/20 text-center px-4">
            <div className="p-3.5 bg-slate-100 text-slate-400 rounded-2xl border border-slate-200">
              <QrCode className="w-8 h-8" />
            </div>
            <div className="space-y-1">
              <h5 className="text-xs font-bold text-slate-800 uppercase tracking-wider">No QR Scan Logs Match Current Filters</h5>
              <p className="text-[11px] text-slate-400 max-w-sm">
                When a municipality health inspector or client scans a grease trap compliance QR code, all device model, location, and timestamp metrics will stream here in real time.
              </p>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredLogs.map((log) => {
              const scanDate = new Date(log.scannedAt);
              const timeString = scanDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
              const dateString = scanDate.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
              
              const timeDiffSeconds = (Date.now() - scanDate.getTime()) / 1000;
              const relativeTime = (() => {
                if (timeDiffSeconds < 60) return 'Just now';
                const mins = Math.floor(timeDiffSeconds / 60);
                if (mins < 60) return `${mins}m ago`;
                const hours = Math.floor(mins / 60);
                if (hours < 24) return `${hours}h ago`;
                const days = Math.floor(hours / 24);
                return `${days}d ago`;
              })();

              return (
                <div 
                  key={log.id || Math.random().toString()} 
                  className="p-5 hover:bg-slate-50/80 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  {/* Left Column: Facility & Target Context */}
                  <div className="flex items-start gap-3.5 min-w-[280px]">
                    <div className="w-10 h-10 rounded-2xl bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center shrink-0 mt-0.5">
                      <QrCode className="w-5 h-5" />
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <h5 className="text-xs font-black text-slate-900 tracking-tight">{log.clientName}</h5>
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded text-[9px] font-bold uppercase">
                          <Check className="w-2.5 h-2.5" />
                          Verified Doc
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 font-medium">
                        <span className="flex items-center gap-1">
                          <Building2 className="w-3 h-3 text-slate-400" />
                          {log.branchName || log.clientLocation || 'Al Ain Facility'}
                        </span>
                        <span>•</span>
                        <span className="font-mono text-[10px] text-indigo-600 bg-indigo-50 px-1.5 py-0.2 rounded border border-indigo-100">
                          Cert #{log.certificateId?.substring(0, 8) || 'LATEST'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Middle Column: Device & Hardware Details */}
                  <div className="flex-1 min-w-[260px] bg-slate-50/80 border border-slate-200/80 rounded-xl p-3 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        {getDeviceIcon(log.platform, log.deviceType)}
                        <span className="text-xs font-bold text-slate-800">{log.deviceModel || log.deviceType || 'Smartphone'}</span>
                      </div>
                      <span className="text-[9px] font-mono text-slate-400 bg-white px-1.5 py-0.5 rounded border border-slate-200">
                        {log.screenResolution || 'Mobile Screen'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-500">
                      <span className="font-semibold text-slate-700">{log.browser || 'Safari / Chrome'}</span>
                      <span>•</span>
                      <span className="flex items-center gap-1">
                        <Globe className="w-3 h-3 text-slate-400" />
                        {log.locationInfo?.timezone || 'Asia/Dubai'} ({log.locationInfo?.locale || 'en-AE'})
                      </span>
                    </div>
                  </div>

                  {/* Right Column: Location & Timestamp */}
                  <div className="flex flex-col sm:flex-row lg:flex-col sm:items-center lg:items-end justify-between gap-2 min-w-[220px] text-right">
                    <div className="space-y-0.5">
                      <div className="flex items-center lg:justify-end gap-1.5 text-xs font-bold text-slate-800">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        <span>{timeString}</span>
                        <span className="text-[10px] text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded font-mono">
                          {relativeTime}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 font-mono">
                        {dateString}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-medium text-slate-500 flex items-center gap-1 bg-white px-2 py-1 rounded-lg border border-slate-200">
                        <MapPin className="w-3 h-3 text-rose-500" />
                        <span className="truncate max-w-[180px]" title={log.locationInfo?.approxLocation || log.clientLocation || 'Al Ain, UAE'}>
                          {log.locationInfo?.approxLocation || log.clientLocation || 'Al Ain, UAE'}
                        </span>
                      </span>

                      <button
                        type="button"
                        onClick={() => setSelectedScanDetail(log)}
                        className="p-1.5 bg-slate-100 hover:bg-indigo-50 hover:text-indigo-600 text-slate-500 rounded-lg border border-slate-200 transition cursor-pointer"
                        title="View Full Technical Telemetry"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

      </div>

      {/* Technical Telemetry Inspector Modal */}
      {selectedScanDetail && (
        <div 
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setSelectedScanDetail(null)}
        >
          <div 
            className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-xl w-full p-6 space-y-5 animate-scale-in text-left"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-indigo-50 text-indigo-600 rounded-xl">
                  <QrCode className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-black text-slate-900 uppercase tracking-tight">
                    Technical Scan Telemetry Inspector
                  </h4>
                  <p className="text-[10px] text-slate-400 font-mono">
                    ID: {selectedScanDetail.id || 'N/A'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedScanDetail(null)}
                className="p-2 text-slate-400 hover:text-slate-600 rounded-lg"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200">
                <div>
                  <span className="text-[9px] font-bold uppercase text-slate-400 block font-mono">Target Client</span>
                  <span className="font-bold text-slate-800">{selectedScanDetail.clientName}</span>
                </div>
                <div>
                  <span className="text-[9px] font-bold uppercase text-slate-400 block font-mono">Certificate ID</span>
                  <span className="font-mono font-bold text-indigo-600">{selectedScanDetail.certificateId || 'LATEST'}</span>
                </div>
                <div>
                  <span className="text-[9px] font-bold uppercase text-slate-400 block font-mono">Device Model</span>
                  <span className="font-bold text-slate-800">{selectedScanDetail.deviceModel}</span>
                </div>
                <div>
                  <span className="text-[9px] font-bold uppercase text-slate-400 block font-mono">Browser & Engine</span>
                  <span className="font-bold text-slate-800">{selectedScanDetail.browser}</span>
                </div>
                <div>
                  <span className="text-[9px] font-bold uppercase text-slate-400 block font-mono">Screen Specs</span>
                  <span className="font-mono text-slate-700">{selectedScanDetail.screenResolution}</span>
                </div>
                <div>
                  <span className="text-[9px] font-bold uppercase text-slate-400 block font-mono">Timezone / Locale</span>
                  <span className="font-mono text-slate-700">{selectedScanDetail.locationInfo?.timezone} ({selectedScanDetail.locationInfo?.locale})</span>
                </div>
              </div>

              {/* Raw User Agent Box */}
              <div className="space-y-1">
                <span className="text-[9px] font-bold uppercase text-slate-400 font-mono">Raw User-Agent Header</span>
                <div className="bg-slate-900 text-emerald-400 p-3 rounded-xl font-mono text-[10px] break-all leading-relaxed max-h-24 overflow-y-auto">
                  {selectedScanDetail.userAgent || 'No raw UA captured'}
                </div>
              </div>

              {/* Exact Location & Timestamp */}
              <div className="space-y-1">
                <span className="text-[9px] font-bold uppercase text-slate-400 font-mono">Location & Coordinates</span>
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-[11px] text-slate-700">
                  📍 {selectedScanDetail.locationInfo?.approxLocation || selectedScanDetail.clientLocation || 'Al Ain, UAE'}
                  {selectedScanDetail.locationInfo?.latitude && (
                    <span className="block font-mono text-[10px] text-indigo-600 mt-1">
                      Latitude: {selectedScanDetail.locationInfo.latitude}, Longitude: {selectedScanDetail.locationInfo.longitude} (Accuracy: ±{selectedScanDetail.locationInfo.accuracy || 10}m)
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedScanDetail(null)}
                className="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold uppercase tracking-wider"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default ITQrScanTelemetry;
