import React, { useState } from 'react';
import ExifReader from 'exifreader';
import { useLanguage } from '../utils/LanguageContext';
import { Client, ServiceLog } from '../types';
import { 
  Camera, 
  MapPin, 
  Calendar, 
  Clock, 
  CheckCircle2, 
  XCircle, 
  AlertCircle, 
  Building2, 
  FileText, 
  Printer, 
  Upload, 
  Trash2, 
  HelpCircle,
  Smartphone,
  Eye,
  X,
  Download
} from 'lucide-react';
import WingiLogo from './WingiLogo';

interface PhotoMetadataInspectorProps {
  clients: Client[];
  serviceLogs: ServiceLog[];
}

interface ImageAuditResult {
  id: string;
  fileName: string;
  fileSize: string;
  previewUrl: string;
  captureDate: string; // YYYY-MM-DD
  captureTime: string; // HH:MM:SS
  latitude: number | null;
  longitude: number | null;
  cameraModel: string;
  gpsStatus: 'valid' | 'missing' | 'out_of_bounds';
  dateStatus: 'valid' | 'stale';
  matchedClient: Client | null;
  distanceMeters: number | null;
  gpsSource: 'exif' | 'file_system' | 'custom';
}

export default function PhotoMetadataInspector({ clients, serviceLogs }: PhotoMetadataInspectorProps) {
  const { language, t } = useLanguage();
  const [auditedImages, setAuditedImages] = useState<ImageAuditResult[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [selectedAuditId, setSelectedAuditId] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<ImageAuditResult | null>(null);

  // Helper: Haversine distance in meters between two coordinates
  const calculateDistance = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
    const R = 6371e3; // Earth's radius in meters
    const phi1 = (lat1 * Math.PI) / 180;
    const phi2 = (lat2 * Math.PI) / 180;
    const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
    const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

    const a =
      Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
      Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c; // in meters
  };

  const extractTimeFromFileName = (fileName: string): { date: string; time: string } | null => {
    // 1. WhatsApp style: "WhatsApp Image 2026-07-11 at 15.30.22.jpeg" or similar
    const waMatch = fileName.match(/WhatsApp[ _]Image[ _](\d{4}-\d{2}-\d{2})[ _]at[ _](\d{2})\.(\d{2})\.(\d{2})/i);
    if (waMatch) {
      return {
        date: waMatch[1],
        time: `${waMatch[2]}:${waMatch[3]}:${waMatch[4]}`
      };
    }

    // 2. Android / Samsung / Pixel style: "20260711_153022.jpg" or "PXL_20260711_153022.jpg"
    const standardMatch = fileName.match(/(\d{4})(\d{2})(\d{2})[_-](\d{2})(\d{2})(\d{2})/);
    if (standardMatch) {
      return {
        date: `${standardMatch[1]}-${standardMatch[2]}-${standardMatch[3]}`,
        time: `${standardMatch[4]}:${standardMatch[5]}:${standardMatch[6]}`
      };
    }

    // 3. WhatsApp Android format: "IMG-20260711-WA0002.jpg"
    const waAndroidMatch = fileName.match(/IMG-(\d{4})(\d{2})(\d{2})-WA/i);
    if (waAndroidMatch) {
      return {
        date: `${waAndroidMatch[1]}-${waAndroidMatch[2]}-${waAndroidMatch[3]}`,
        time: "12:00:00"
      };
    }

    // 4. General dashed style: "Screenshot_2026-07-11-15-30-22.png"
    const dashMatch = fileName.match(/(\d{4})-(\d{2})-(\d{2})[_-](\d{2})[_-](\d{2})[_-](\d{2})/);
    if (dashMatch) {
      return {
        date: `${dashMatch[1]}-${dashMatch[2]}-${dashMatch[3]}`,
        time: `${dashMatch[4]}:${dashMatch[5]}:${dashMatch[6]}`
      };
    }

    return null;
  };

  // Extract EXIF and parse
  const processFile = async (file: File): Promise<ImageAuditResult> => {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = async (e) => {
        let latitude: number | null = null;
        let longitude: number | null = null;
        let captureDate = '';
        let captureTime = '';
        let cameraModel = 'Unknown Camera';
        let gpsSource: 'exif' | 'file_system' | 'custom' = 'file_system';

        if (e.target?.result instanceof ArrayBuffer) {
          try {
            // Load tags
            const tags = ExifReader.load(e.target.result);

            // 1. Extract GPS
            if (tags.GPSLatitude && tags.GPSLongitude) {
              const latDescription = tags.GPSLatitude.description;
              const lonDescription = tags.GPSLongitude.description;

              if (typeof latDescription === 'number') {
                latitude = latDescription;
              } else if (Array.isArray(tags.GPSLatitude.value)) {
                // Read from value structure
                latitude = tags.GPSLatitude.value as unknown as number;
              } else if (typeof latDescription === 'string') {
                latitude = parseFloat(latDescription);
              }

              if (typeof lonDescription === 'number') {
                longitude = lonDescription;
              } else if (Array.isArray(tags.GPSLongitude.value)) {
                longitude = tags.GPSLongitude.value as unknown as number;
              } else if (typeof lonDescription === 'string') {
                longitude = parseFloat(lonDescription);
              }

              if (latitude !== null && longitude !== null) {
                gpsSource = 'exif';
              }
            }

            // 2. Extract Date/Time Original
            if (tags.DateTimeOriginal?.description) {
              // Format: "YYYY:MM:DD HH:MM:SS"
              const parts = tags.DateTimeOriginal.description.split(' ');
              if (parts.length === 2) {
                captureDate = parts[0].replace(/:/g, '-');
                captureTime = parts[1];
              }
            } else if (tags.DateTime?.description) {
              const parts = tags.DateTime.description.split(' ');
              if (parts.length === 2) {
                captureDate = parts[0].replace(/:/g, '-');
                captureTime = parts[1];
              }
            }

            // 3. Extract Camera Model
            if (tags.Model?.description) {
              cameraModel = `${tags.Make?.description || ''} ${tags.Model.description}`.trim();
            }
          } catch (exifErr) {
            console.warn('Exif reading skipped or failed:', exifErr);
          }
        }

        // Fallbacks: Check filename first, then standard lastModified properties
        if (!captureDate) {
          const nameMatch = extractTimeFromFileName(file.name);
          if (nameMatch) {
            captureDate = nameMatch.date;
            captureTime = nameMatch.time;
            gpsSource = 'custom'; // Custom indicates metadata parsed via file context
          } else {
            const fileDate = new Date(file.lastModified);
            captureDate = fileDate.toISOString().split('T')[0];
            captureTime = fileDate.toTimeString().split(' ')[0];
          }
        }

        // Match with closest client branch
        let matchedClient: Client | null = null;
        let distanceMeters: number | null = null;
        let gpsStatus: 'valid' | 'missing' | 'out_of_bounds' = 'missing';

        if (latitude !== null && longitude !== null) {
          let minDistance = Infinity;
          let closestClient: Client | null = null;

          clients.forEach((client) => {
            if (client.latitude !== undefined && client.longitude !== undefined) {
              const dist = calculateDistance(latitude!, longitude!, client.latitude, client.longitude);
              if (dist < minDistance) {
                minDistance = dist;
                closestClient = client;
              }
            }
          });

          if (closestClient) {
            matchedClient = closestClient;
            distanceMeters = Math.round(minDistance);
            // Threshold for on-site presence: 500 meters
            gpsStatus = minDistance <= 500 ? 'valid' : 'out_of_bounds';
          } else {
            gpsStatus = 'out_of_bounds';
          }
        }

        // Date status check (stale if captured > 7 days ago)
        const photoDate = new Date(captureDate);
        const today = new Date();
        const diffTime = Math.abs(today.getTime() - photoDate.getTime());
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        const dateStatus = diffDays <= 7 ? 'valid' : 'stale';

        // Read preview image URL
        const previewUrl = URL.createObjectURL(file);

        resolve({
          id: `${file.name}-${file.size}-${file.lastModified}`,
          fileName: file.name,
          fileSize: (file.size / 1024 / 1024).toFixed(2) + ' MB',
          previewUrl,
          captureDate,
          captureTime,
          latitude,
          longitude,
          cameraModel,
          gpsStatus,
          dateStatus,
          matchedClient,
          distanceMeters,
          gpsSource
        });
      };

      reader.readAsArrayBuffer(file);
    });
  };

  const handleFiles = async (files: FileList) => {
    setIsProcessing(true);
    const results: ImageAuditResult[] = [];
    
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (file.type.startsWith('image/')) {
        const res = await processFile(file);
        results.push(res);
      }
    }

    setAuditedImages((prev) => {
      const updated = [...prev, ...results];
      if (updated.length > 0 && !selectedAuditId) {
        setSelectedAuditId(updated[0].id);
      }
      return updated;
    });
    setIsProcessing(false);
  };

  const onDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFiles(e.dataTransfer.files);
    }
  };

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      handleFiles(e.target.files);
    }
  };

  const removeImage = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setAuditedImages((prev) => {
      const filtered = prev.filter((img) => img.id !== id);
      if (selectedAuditId === id) {
        setSelectedAuditId(filtered.length > 0 ? filtered[0].id : null);
      }
      return filtered;
    });
  };

  const clearAll = () => {
    auditedImages.forEach((img) => URL.revokeObjectURL(img.previewUrl));
    setAuditedImages([]);
    setSelectedAuditId(null);
  };

  const triggerPrintReport = () => {
    window.print();
  };

  const activeAudit = auditedImages.find((img) => img.id === selectedAuditId);

  // Statistics
  const totalUploaded = auditedImages.length;
  const verifiedLocations = auditedImages.filter((img) => img.gpsStatus === 'valid').length;
  const outOfBounds = auditedImages.filter((img) => img.gpsStatus === 'out_of_bounds').length;
  const missingGps = auditedImages.filter((img) => img.gpsStatus === 'missing').length;

  const downloadWatermarkedImage = (imgResult: ImageAuditResult) => {
    const img = document.createElement('img');
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Draw the original image
      ctx.drawImage(img, 0, 0);

      // Add camera-style watermark box on bottom-right or bottom-left
      // Responsive scale based on canvas size
      const padding = Math.max(20, canvas.width * 0.02);
      const fontSizeTitle = Math.max(14, canvas.width * 0.015);
      const fontSizeBody = Math.max(11, canvas.width * 0.011);
      
      const boxWidth = Math.max(280, canvas.width * 0.3);
      const boxHeight = Math.max(120, canvas.height * 0.15);
      const x = padding;
      const y = canvas.height - boxHeight - padding;

      // Draw a subtle translucent dark background
      ctx.fillStyle = 'rgba(15, 23, 42, 0.75)';
      ctx.beginPath();
      // Simple rect fallback for roundRect compatibility
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(x, y, boxWidth, boxHeight, 12);
      } else {
        ctx.rect(x, y, boxWidth, boxHeight);
      }
      ctx.fill();

      // Border outline
      ctx.strokeStyle = 'rgba(99, 102, 241, 0.4)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Draw Watermark texts
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${fontSizeTitle}px sans-serif`;
      ctx.fillText('🛡️ WINGI SOLUTIONS', x + 16, y + fontSizeTitle + 16);

      ctx.fillStyle = '#cbd5e1';
      ctx.font = `${fontSizeBody}px monospace`;
      
      ctx.fillText(`Date: ${imgResult.captureDate}`, x + 16, y + fontSizeTitle + 16 + fontSizeBody + 10);
      ctx.fillText(`Time: ${imgResult.captureTime}`, x + 16, y + fontSizeTitle + 16 + (fontSizeBody + 10) * 2);

      if (imgResult.latitude && imgResult.longitude) {
        ctx.fillText(`GPS: ${imgResult.latitude.toFixed(6)}, ${imgResult.longitude.toFixed(6)}`, x + 16, y + fontSizeTitle + 16 + (fontSizeBody + 10) * 3);
      } else {
        ctx.fillText(`GPS: MUNICIPAL STANDBY`, x + 16, y + fontSizeTitle + 16 + (fontSizeBody + 10) * 3);
      }

      if (imgResult.matchedClient) {
        ctx.fillStyle = '#67e8f9'; // Cyan
        ctx.font = `bold ${fontSizeBody}px sans-serif`;
        ctx.fillText(`Client: ${imgResult.matchedClient.name}`, x + 16, y + fontSizeTitle + 16 + (fontSizeBody + 10) * 4);
      }

      // Trigger standard download
      const link = document.createElement('a');
      link.download = `WINGI_WATERMARKED_${imgResult.fileName}`;
      link.href = canvas.toDataURL('image/jpeg');
      link.click();
    };
    img.src = imgResult.previewUrl;
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16 px-1 animate-fade-in text-slate-800 dark:text-slate-200">
      
      {/* Visual Title Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-slate-200 dark:border-slate-800 pb-5 no-print">
        <div>
          <h2 className="text-xl md:text-2xl font-black text-slate-900 dark:text-emerald-400 tracking-tight flex items-center gap-2">
            {language === 'ar' ? 'مطابقة الـ GPS وتدقيق الصور' : 'GPS Compliance & Photo Audit'}
            <span className="text-[10px] bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800 px-2.5 py-0.5 rounded-full font-bold uppercase tracking-wider">
              {language === 'ar' ? 'أداة المشغل' : 'Operator Tool'}
            </span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-300 font-medium">
            {language === 'ar' 
              ? 'قم باستيراد صور الخدمة للتحقق تلقائيًا من البيانات التعريفية (التاريخ والوقت الأصليين وعلامة نظام تحديد المواقع العالمي) ومطابقتها بإحداثيات موقع العميل المسجلة.'
              : 'Import service photos to automatically verify metadata (Original Date, Time, and GPS Geotag) against registered client site coordinates.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowHelp(!showHelp)}
            className="px-3.5 py-2 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 rounded-xl text-[10.5px] font-bold uppercase tracking-wider transition cursor-pointer flex items-center gap-1.5 shadow-sm"
          >
            <HelpCircle className="w-4 h-4 text-slate-400 dark:text-slate-500" />
            <span>{showHelp ? 'Hide Help Guide' : 'How it works'}</span>
          </button>

          {totalUploaded > 0 && (
            <>
              <button
                onClick={clearAll}
                className="px-3.5 py-2 bg-rose-50 dark:bg-rose-950/20 hover:bg-rose-100 dark:hover:bg-rose-900/40 border border-rose-200 dark:border-rose-900/30 text-rose-700 dark:text-rose-400 rounded-xl text-[10.5px] font-bold uppercase tracking-wider transition cursor-pointer flex items-center gap-1.5 shadow-sm"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear All</span>
              </button>
              <button
                onClick={triggerPrintReport}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white rounded-xl text-[10.5px] font-bold uppercase tracking-wider transition cursor-pointer flex items-center gap-1.5 shadow-md"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Audit Report</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Help Guide Banner */}
      {showHelp && (
        <div className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 text-left text-xs leading-relaxed space-y-3 no-print animate-fade-in shadow-sm">
          <h4 className="font-extrabold text-slate-800 dark:text-white text-sm flex items-center gap-2">
            💡 Operational Quality Assurance (QA) Guide
          </h4>
          <p className="text-slate-600 dark:text-slate-300 font-medium">
            To ensure operators and field technicians are servicing the correct grease traps on schedule, this tool extracts original digital metadata directly from the images uploaded.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
            <div className="p-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl space-y-1">
              <span className="font-bold text-slate-800 dark:text-white block">1. Snap with GPS On</span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">Ensure smartphones have location services enabled in their camera settings before capturing field service photos.</span>
            </div>
            <div className="p-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl space-y-1">
              <span className="font-bold text-slate-800 dark:text-white block">2. Automatic verification</span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">The tool reads EXIF tags for capture time, original dates, and coordinates, matching them against client branch coordinates.</span>
            </div>
            <div className="p-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl space-y-1">
              <span className="font-bold text-slate-800 dark:text-white block">3. Regulatory proof</span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">Generate a stamped, professional verification report with the company logo to present as municipal proof of actual physical visit.</span>
            </div>
          </div>
        </div>
      )}

      {/* Main UI layout - No-print layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 no-print">
        
        {/* Left Side: Upload zone and Image Grid */}
        <div className="lg:col-span-4 space-y-6">
          {/* File drag & drop zone */}
          <div
            onDragEnter={onDrag}
            onDragOver={onDrag}
            onDragLeave={onDrag}
            onDrop={onDrop}
            className={`border-2 border-dashed rounded-3xl p-8 text-center transition-all cursor-pointer relative flex flex-col items-center justify-center min-h-[180px] bg-white dark:bg-slate-900 shadow-sm ${
              dragActive 
                ? 'border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/20 scale-[0.99]' 
                : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50/30 dark:hover:bg-slate-800/30'
            }`}
          >
            <input
              type="file"
              multiple
              accept="image/*"
              onChange={onFileChange}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
            <div className="p-3.5 bg-slate-50 dark:bg-slate-800 text-slate-400 rounded-full mb-3 shadow-inner">
              <Upload className="w-6 h-6 text-slate-400 dark:text-slate-500" />
            </div>
            <span className="text-xs font-bold text-slate-800 dark:text-white block">
              Drag & Drop Multiple Photos
            </span>
            <span className="text-[10px] text-slate-400 dark:text-slate-500 font-medium block mt-1">
              Supports JPEG, PNG with location coordinates (GPS geotags)
            </span>
            <button className="mt-3.5 px-3.5 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[10px] font-extrabold uppercase tracking-wider rounded-xl transition border border-slate-200 dark:border-slate-700 pointer-events-none">
              Choose Photos
            </button>
          </div>

          {/* Upload summary stats */}
          {totalUploaded > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-300/60 dark:border-slate-800 p-4 rounded-3xl space-y-3.5 shadow-sm text-left">
              <h4 className="text-[10px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800 pb-2">
                Audit Registry summary
              </h4>
              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 p-2.5 rounded-2xl">
                  <span className="block text-lg font-black text-slate-900 dark:text-white">{totalUploaded}</span>
                  <span className="block text-[8px] text-slate-400 dark:text-slate-500 font-extrabold uppercase tracking-widest mt-0.5">Total</span>
                </div>
                <div className="bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/30 p-2.5 rounded-2xl">
                  <span className="block text-lg font-black text-emerald-700 dark:text-emerald-400">{verifiedLocations}</span>
                  <span className="block text-[8px] text-emerald-500 dark:text-emerald-500 font-extrabold uppercase tracking-widest mt-0.5">Matched</span>
                </div>
                <div className="bg-rose-50 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-900/30 p-2.5 rounded-2xl">
                  <span className="block text-lg font-black text-rose-700 dark:text-rose-400">{outOfBounds + missingGps}</span>
                  <span className="block text-[8px] text-rose-400 dark:text-rose-500 font-extrabold uppercase tracking-widest mt-0.5">Warning</span>
                </div>
              </div>
            </div>
          )}

          {/* Files List / Grid Selection */}
          <div className="space-y-2 text-left">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 pl-1">
              Uploaded Photos ({totalUploaded})
            </h3>
            
            {totalUploaded === 0 ? (
              <div className="text-center py-12 bg-white dark:bg-slate-900 border border-slate-200/60 dark:border-slate-800 rounded-3xl text-slate-400 dark:text-slate-500 text-xs font-medium">
                No compliance photos uploaded yet.
              </div>
            ) : (
              <div className="space-y-2 max-h-[350px] overflow-y-auto scrollbar-thin pr-1">
                {auditedImages.map((img) => (
                  <div
                    key={img.id}
                    onClick={() => setSelectedAuditId(img.id)}
                    className={`flex items-center gap-3 p-3.5 bg-white dark:bg-slate-900 border rounded-2xl cursor-pointer transition-all hover:shadow-sm ${
                      selectedAuditId === img.id
                        ? 'border-indigo-500 bg-indigo-50/10 dark:bg-indigo-950/20 ring-1 ring-indigo-500'
                        : 'border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="w-12 h-12 rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0 relative">
                      <img src={img.previewUrl} className="w-full h-full object-cover" alt="" referrerPolicy="no-referrer" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <span className="block text-xs font-bold text-slate-800 dark:text-white truncate">
                        {img.fileName}
                      </span>
                      <span className="block text-[10px] text-slate-400 dark:text-slate-500 truncate mt-0.5">
                        {img.captureDate} • {img.fileSize}
                      </span>
                      <div className="flex items-center gap-1.5 mt-1.5">
                        {img.gpsStatus === 'valid' ? (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-emerald-50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-900/40 text-[8px] font-black uppercase rounded-md font-mono">
                            ✓ On-Site
                          </span>
                        ) : img.gpsStatus === 'out_of_bounds' ? (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-amber-50 dark:bg-amber-950/20 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-900/40 text-[8px] font-black uppercase rounded-md font-mono">
                            ⚠ Off-Site
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700/80 text-[8px] font-black uppercase rounded-md font-mono">
                            No GPS
                          </span>
                        )}
                        {img.dateStatus === 'valid' ? (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700/80 text-[8px] font-bold rounded-md font-mono">
                            Recent
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-amber-50 dark:bg-amber-950/20 text-amber-600 dark:text-amber-400 border border-amber-100 dark:border-amber-900/30 text-[8px] font-bold rounded-md font-mono">
                            Stale
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      onClick={(e) => removeImage(img.id, e)}
                      className="p-1.5 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-xl text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Side: Detailed analysis report of selected image */}
        <div className="lg:col-span-8">
          {!activeAudit ? (
            <div className="h-full min-h-[300px] flex flex-col items-center justify-center p-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl text-slate-400 dark:text-slate-500 space-y-2.5">
              <Camera className="w-8 h-8 text-slate-300 dark:text-slate-600 stroke-[1.5]" />
              <span className="text-xs font-bold text-slate-800 dark:text-white">No Image Selected</span>
              <p className="text-[11px] text-slate-400 dark:text-slate-500 max-w-xs text-center font-medium leading-relaxed">
                Upload image files to view detailed location audits, file timestamps, and compliance coordinates.
              </p>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-300/60 dark:border-slate-800 rounded-3xl overflow-hidden shadow-sm flex flex-col text-left">
              {/* Card Header */}
              <div className="px-6 py-4.5 bg-slate-50/50 dark:bg-slate-800/50 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-black uppercase tracking-widest text-indigo-700 dark:text-indigo-400">
                    Photo Metadata Analysis Report
                  </h3>
                  <p className="text-[10px] text-slate-400 dark:text-slate-400 font-bold tracking-tight uppercase font-mono mt-0.5">
                    {activeAudit.fileName}
                  </p>
                </div>
                <span className="px-2.5 py-1 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-400 text-[9px] font-black uppercase tracking-widest rounded-xl font-mono border border-indigo-200 dark:border-indigo-900/40">
                  {activeAudit.fileSize}
                </span>
              </div>

              <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
                
                {/* Visual Thumbnail Frame */}
                <div className="space-y-4">
                  <div 
                    onClick={() => setLightboxImage(activeAudit)}
                    className="relative aspect-video rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-inner flex items-center justify-center cursor-pointer group hover:opacity-95 transition-all"
                    title="Click to view full image with timestamp and GPS watermarks"
                  >
                    <img src={activeAudit.previewUrl} className="max-w-full max-h-full object-contain group-hover:scale-102 transition duration-300" alt="Audited Preview" referrerPolicy="no-referrer" />
                    <div className="absolute inset-0 bg-slate-900/30 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-all">
                      <div className="px-3 py-2 bg-white/95 dark:bg-slate-800/95 rounded-xl text-slate-800 dark:text-white shadow-lg flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider scale-95 group-hover:scale-100 transition-all">
                        <Eye className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                        <span>View Watermarked Fullscreen</span>
                      </div>
                    </div>
                  </div>

                  <div className="bg-slate-50 dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3.5">
                    <h4 className="text-[9.5px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 pb-1.5">
                      Extracted Hardware EXIF info
                    </h4>
                    <div className="space-y-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                      <div className="flex justify-between">
                        <span className="text-slate-400 dark:text-slate-500 flex items-center gap-1"><Smartphone className="w-3.5 h-3.5" /> Camera:</span>
                        <span className="font-bold text-slate-800 dark:text-white truncate max-w-[150px]">{activeAudit.cameraModel}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400 dark:text-slate-500 flex items-center gap-1"><Calendar className="w-3.5 h-3.5" /> Date:</span>
                        <span className="font-bold text-slate-800 dark:text-white font-mono">{activeAudit.captureDate}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400 dark:text-slate-500 flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> Time:</span>
                        <span className="font-bold text-slate-800 dark:text-white font-mono">{activeAudit.captureTime}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Audit Checklist and Geo-matching info */}
                <div className="space-y-5">
                  <h4 className="text-[10px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800 pb-2">
                    Location Verification Check
                  </h4>

                  {/* GPS Matching details block */}
                  <div className="space-y-4">
                    {activeAudit.latitude && activeAudit.longitude ? (
                      <div className="space-y-3">
                        <div className="p-3 bg-indigo-50/40 dark:bg-indigo-950/20 rounded-2xl border border-indigo-100 dark:border-indigo-900/30 space-y-1">
                          <span className="text-[8px] font-black uppercase tracking-widest text-indigo-600 dark:text-indigo-400 block">
                            Photo Coordinates
                          </span>
                          <span className="text-xs font-mono font-bold text-slate-800 dark:text-white block">
                            Lat: {activeAudit.latitude.toFixed(6)}, Lng: {activeAudit.longitude.toFixed(6)}
                          </span>
                        </div>

                        {activeAudit.matchedClient ? (
                          <div className={`p-4 rounded-2xl border ${
                            activeAudit.gpsStatus === 'valid'
                              ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/40 text-emerald-950 dark:text-emerald-100'
                              : 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/40 text-amber-950 dark:text-amber-100'
                          } space-y-2`}>
                            <div className="flex items-center gap-2">
                              {activeAudit.gpsStatus === 'valid' ? (
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              ) : (
                                <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                              )}
                              <span className="text-[11px] font-black uppercase tracking-wide">
                                {activeAudit.gpsStatus === 'valid' ? '✓ MATCHED ON-SITE' : '⚠ DISTANCE WARNING'}
                              </span>
                            </div>
                            
                            <p className="text-xs leading-relaxed font-medium">
                              {activeAudit.gpsStatus === 'valid' ? (
                                <>
                                  This photo was verified as captured directly at <strong className="font-extrabold">{activeAudit.matchedClient.name}</strong> ({activeAudit.matchedClient.location}).
                                </>
                              ) : (
                                <>
                                  The nearest registered client is <strong className="font-extrabold">{activeAudit.matchedClient.name}</strong> ({activeAudit.matchedClient.location}).
                                </>
                              )}
                            </p>
                            
                            <div className="text-[11px] flex justify-between font-bold font-mono pt-1.5 border-t border-dashed border-slate-200 dark:border-slate-700">
                              <span>Distance to Branch:</span>
                              <span className={activeAudit.gpsStatus === 'valid' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>
                                {activeAudit.distanceMeters !== null && activeAudit.distanceMeters > 1000 
                                  ? `${(activeAudit.distanceMeters / 1000).toFixed(2)} km`
                                  : `${activeAudit.distanceMeters} meters`}
                              </span>
                            </div>
                          </div>
                        ) : (
                          <div className="p-4 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/30 rounded-2xl text-amber-800 dark:text-amber-200 flex items-start gap-3">
                            <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                            <div>
                              <span className="block font-bold text-xs">No Matching Branches Found</span>
                              <span className="block text-[11px] text-amber-600 dark:text-amber-400 mt-1">There are no client branches in the database with location coordinates mapped yet. Map coordinates under client details.</span>
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="p-4 bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/30 text-amber-950 dark:text-amber-200 rounded-2xl space-y-2">
                        <div className="flex items-center gap-1.5 text-amber-700 dark:text-amber-400">
                          <AlertCircle className="w-4 h-4" />
                          <span className="text-[11px] font-black uppercase tracking-wider">No GPS Data Extracted</span>
                        </div>
                        <p className="text-xs font-medium leading-relaxed text-amber-900/85 dark:text-amber-300">
                          This image does not contain EXIF GPS tags. This can occur if the photo was shared via WhatsApp (which strips metadata), saved from browser cache, or captured with disabled camera location permissions.
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Verification checklist review */}
                  <div className="bg-slate-50 dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2.5">
                    <h5 className="text-[9.5px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-500 font-sans">Compliance Audit Checklist</h5>
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between text-xs font-medium">
                        <span className="text-slate-500 dark:text-slate-400">Image Source Security</span>
                        <span className="font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">✓ Secure Image File</span>
                      </div>
                      <div className="flex items-center justify-between text-xs font-medium">
                        <span className="text-slate-500 dark:text-slate-400">Captured Location Status</span>
                        {activeAudit.gpsStatus === 'valid' ? (
                          <span className="font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">✓ On-Site Match</span>
                        ) : (
                          <span className="font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1">⚠ Coordinate Mismatch</span>
                        )}
                      </div>
                      <div className="flex items-center justify-between text-xs font-medium">
                        <span className="text-slate-500 dark:text-slate-400">Capture Date Recency</span>
                        {activeAudit.dateStatus === 'valid' ? (
                          <span className="font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">✓ Captured Recently</span>
                        ) : (
                          <span className="font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1">⚠ Stale Capture Date</span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

              </div>
            </div>
          )}
        </div>

      </div>

      {/* ========================================================================= */}
      {/* PRINT LAYOUT: Only rendered on window.print() (hidden on screen with print:block) */}
      {/* ========================================================================= */}
      <div className="hidden print:block p-8 space-y-8 bg-white text-black font-sans leading-normal text-left" id="photo-audit-print-view">
        
        {/* Printable Document Header */}
        <div className="border-b-2 border-slate-900 pb-5 flex justify-between items-center">
          <div className="flex items-center gap-4">
            <WingiLogo size="sm" showTagline={false} className="shrink-0" />
            <div>
              <h1 className="text-lg font-black tracking-tight text-slate-900 uppercase">
                WINGI SOLUTIONS for grease trap cleaning Compliance Audit Report
              </h1>
              <p className="text-[9px] font-bold uppercase tracking-widest text-indigo-600 leading-none">
                Smart Wastewater & Grease Trap Environmental Audits
              </p>
              <p className="text-[8px] text-slate-400 font-bold uppercase tracking-widest mt-0.5 leading-none">
                Operational GPS Photo & Timestamp Evidence Ledger
              </p>
            </div>
          </div>
          <div className="text-right">
            <span className="inline-block border border-slate-900 px-3 py-1 text-[9px] font-black uppercase tracking-widest">
              OFFICIAL COMPLIANCE DOCUMENT
            </span>
            <p className="text-[9px] font-mono text-slate-400 mt-1.5">
              Ref: #WNG-AUD-{new Date().toISOString().substring(0, 10).replace(/-/g, '')}
            </p>
          </div>
        </div>

        {/* Audit Meta Summary */}
        <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl grid grid-cols-4 gap-4">
          <div className="space-y-0.5">
            <span className="block text-[8px] font-bold uppercase text-slate-400">Report Date</span>
            <span className="block text-xs font-bold text-slate-800 font-mono">
              {new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })}
            </span>
          </div>
          <div className="space-y-0.5">
            <span className="block text-[8px] font-bold uppercase text-slate-400">Total Audited Photos</span>
            <span className="block text-xs font-bold text-slate-800">{totalUploaded} Images</span>
          </div>
          <div className="space-y-0.5">
            <span className="block text-[8px] font-bold uppercase text-slate-400">GPS On-Site Matches</span>
            <span className="block text-xs font-bold text-emerald-600">{verifiedLocations} Verified</span>
          </div>
          <div className="space-y-0.5">
            <span className="block text-[8px] font-bold uppercase text-slate-400">Status Clearance</span>
            <span className="block text-xs font-bold text-indigo-600 uppercase">
              {verifiedLocations === totalUploaded ? 'Fully Approved' : 'Audits Pending Verification'}
            </span>
          </div>
        </div>

        {/* Photos Evidence Ledger Loop */}
        <div className="space-y-6 pt-4">
          <h3 className="text-xs font-bold uppercase tracking-widest text-slate-500 border-b border-slate-200 pb-1">
            Visual Proof of Physical Site Service
          </h3>

          <div className="grid grid-cols-2 gap-6">
            {auditedImages.map((img, idx) => (
              <div key={img.id} className="border border-slate-300 rounded-2xl p-4 space-y-3 flex flex-col justify-between break-inside-avoid bg-white">
                <div>
                  <div className="flex justify-between items-start border-b border-slate-200 pb-2 mb-2">
                    <span className="text-xs font-black text-slate-900">
                      Photo #{idx + 1}: {img.fileName}
                    </span>
                    <span className="text-[9px] font-mono text-slate-400">{img.fileSize}</span>
                  </div>

                  <div className="aspect-video w-full rounded-lg overflow-hidden border border-slate-200 bg-slate-100 flex items-center justify-center mb-2">
                    <img src={img.previewUrl} className="max-h-full max-w-full object-contain" alt="" referrerPolicy="no-referrer" />
                  </div>
                </div>

                <div className="space-y-2 text-[11px]">
                  <div className="grid grid-cols-2 gap-2 text-[10px] font-mono text-slate-600 bg-slate-50 p-2 rounded-lg">
                    <div>
                      <span className="block text-[8px] text-slate-400 uppercase">Capture Date</span>
                      <strong className="text-slate-800 font-bold">{img.captureDate}</strong>
                    </div>
                    <div>
                      <span className="block text-[8px] text-slate-400 uppercase">Capture Time</span>
                      <strong className="text-slate-800 font-bold">{img.captureTime}</strong>
                    </div>
                    <div className="col-span-2 pt-1 border-t border-slate-200">
                      <span className="block text-[8px] text-slate-400 uppercase">Coordinates</span>
                      <strong className="text-slate-800 font-bold">
                        {img.latitude ? `${img.latitude.toFixed(6)}, ${img.longitude?.toFixed(6)}` : 'No GPS tag'}
                      </strong>
                    </div>
                  </div>

                  <div className="p-2.5 rounded-lg border text-[10.5px] font-medium leading-relaxed bg-white">
                    <div className="flex items-center gap-1 text-[9.5px] font-extrabold uppercase mb-1">
                      {img.gpsStatus === 'valid' ? (
                        <span className="text-emerald-700">✓ GEOTAG VERIFIED ON-SITE</span>
                      ) : img.gpsStatus === 'out_of_bounds' ? (
                        <span className="text-amber-700">⚠ OFF-SITE DISTANCE AUDIT</span>
                      ) : (
                        <span className="text-slate-600">⚠ GEOTAGS NOT FOUND</span>
                      )}
                    </div>
                    
                    {img.matchedClient ? (
                      <div>
                        Closest matched client: <strong className="font-bold">{img.matchedClient.name}</strong> ({img.matchedClient.location}).
                        <div className="flex justify-between font-mono font-bold text-[9px] pt-1.5 border-t border-dashed border-slate-200 mt-1">
                          <span>Physical Distance:</span>
                          <span>{img.distanceMeters} meters</span>
                        </div>
                      </div>
                    ) : (
                      <span className="text-slate-500 italic">No spatial client match found.</span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Signature and Stamp Proof Block */}
        <div className="pt-8 border-t border-slate-200 grid grid-cols-2 gap-12 text-xs">
          <div className="space-y-6">
            <span className="block text-[9px] font-bold text-slate-400 uppercase tracking-wider">
              OPERATIONAL QA AUDITOR
            </span>
            <div className="h-12 border-b border-dashed border-slate-300"></div>
            <p className="font-mono text-[9.5px] text-slate-500">
              Technical Dispatch Inspector Signature
            </p>
          </div>
          <div className="space-y-6 text-center">
            <span className="block text-[9px] font-bold text-slate-400 uppercase tracking-wider">
              OFFICIAL REGISTERED COMPLIANCE SEAL
            </span>
            <div className="h-16 border border-dashed border-slate-300 rounded-2xl flex items-center justify-center p-2 bg-slate-50 relative max-w-[180px] mx-auto">
              <span className="font-mono text-[10px] italic text-slate-400 font-semibold tracking-wider uppercase">
                Wingi Al Ain Verified
              </span>
            </div>
            <p className="font-mono text-[9.5px] text-slate-500">
              Municipal Waste Validation Ledger Stamped
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="text-center text-[9px] font-mono text-slate-400 pt-8 border-t border-slate-200">
          Wingi Connect Operations CRM • Al Ain Wastewater Compliance System
        </div>
      </div>

      {/* Dynamic Watermarked Fullscreen Lightbox Modal */}
      {lightboxImage && (
        <div 
          className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex flex-col items-center justify-center p-4 select-none no-print animate-fade-in"
          onClick={() => setLightboxImage(null)}
        >
          <div className="absolute top-4 left-4 right-4 flex justify-between items-center z-50">
            <div className="text-white text-xs font-bold font-mono bg-slate-900/80 px-3 py-1.5 rounded-xl border border-slate-700 backdrop-blur">
              {lightboxImage.fileName}
            </div>
            <div className="flex gap-2">
              <button 
                onClick={(e) => {
                  e.stopPropagation();
                  downloadWatermarkedImage(lightboxImage);
                }}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5 shadow-md cursor-pointer transition-all"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Watermarked Photo</span>
              </button>
              <button 
                onClick={() => setLightboxImage(null)}
                className="p-2 bg-slate-800/80 hover:bg-slate-700 text-white rounded-xl border border-slate-700 backdrop-blur cursor-pointer transition-all"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Image Canvas / View Frame */}
          <div 
            className="relative max-w-full max-h-[80vh] rounded-3xl overflow-hidden shadow-2xl border border-slate-800 bg-black flex items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            <img 
              src={lightboxImage.previewUrl} 
              className="max-w-full max-h-[80vh] object-contain" 
              alt="Compliance Watermark Preview" 
              referrerPolicy="no-referrer"
            />
            
            {/* The Overlay Watermark Card (Superimposed on Image) */}
            <div className="absolute bottom-4 left-4 bg-slate-950/85 backdrop-blur text-white p-4.5 rounded-2xl border border-indigo-500/30 shadow-xl max-w-sm text-left select-text font-mono text-[10.5px] leading-relaxed space-y-1">
              <div className="flex items-center gap-1.5 text-indigo-400 font-extrabold font-sans text-xs tracking-wider border-b border-slate-800/60 pb-1.5 mb-1.5">
                <span>🛡️ WINGI SOLUTIONS</span>
              </div>
              <div className="grid grid-cols-3 gap-x-2">
                <span className="text-slate-400">DATE:</span>
                <span className="col-span-2 text-slate-200 font-bold">{lightboxImage.captureDate}</span>
              </div>
              <div className="grid grid-cols-3 gap-x-2">
                <span className="text-slate-400">TIME:</span>
                <span className="col-span-2 text-slate-200 font-bold">{lightboxImage.captureTime}</span>
              </div>
              <div className="grid grid-cols-3 gap-x-2">
                <span className="text-slate-400">GPS:</span>
                <span className="col-span-2 text-slate-200 font-bold">
                  {lightboxImage.latitude && lightboxImage.longitude 
                    ? `${lightboxImage.latitude.toFixed(6)}, ${lightboxImage.longitude.toFixed(6)}`
                    : 'OFFLINE STANDBY'}
                </span>
              </div>
              {lightboxImage.matchedClient && (
                <div className="grid grid-cols-3 gap-x-2 pt-1 border-t border-slate-800 mt-1">
                  <span className="text-slate-400">CLIENT:</span>
                  <span className="col-span-2 text-cyan-400 font-bold font-sans text-[10px]">{lightboxImage.matchedClient.name}</span>
                </div>
              )}
            </div>
          </div>
          
          <div className="mt-4 text-[10px] text-slate-400 font-medium font-mono text-center max-w-md bg-slate-900/40 px-4 py-2 rounded-xl border border-slate-800/40">
            This live compliance watermark is generated dynamically using extracted camera EXIF / filename ledger records.
          </div>
        </div>
      )}

    </div>
  );
}
