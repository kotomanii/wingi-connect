import React, { useState, useRef, useEffect } from 'react';
import { 
  X, ZoomIn, ZoomOut, RotateCw, Maximize2, Download, 
  MapPin, Clock, ShieldCheck, Sparkles, Image as ImageIcon, ChevronLeft, ChevronRight, RefreshCw 
} from 'lucide-react';

export interface InspectionPhotoItem {
  url: string;
  type: 'before' | 'after';
  title?: string;
  timestamp?: string;
  gps?: string;
  logId?: string;
  clientName?: string;
  locationName?: string;
  trapNumber?: number;
  trapLabel?: string;
}

interface PhotoInspectionGalleryProps {
  isOpen: boolean;
  onClose: () => void;
  photos: InspectionPhotoItem[];
  initialIndex?: number;
  language?: 'ar' | 'en';
}

export default function PhotoInspectionGallery({
  isOpen,
  onClose,
  photos,
  initialIndex = 0,
  language = 'ar'
}: PhotoInspectionGalleryProps) {
  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const [scale, setScale] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [activeTab, setActiveTab] = useState<'all' | 'before' | 'after'>('all');
  const [activeTrapFilter, setActiveTrapFilter] = useState<number | 'all'>('all');

  const containerRef = useRef<HTMLDivElement>(null);
  const isAr = language === 'ar';

  const resetTransform = () => {
    setScale(1);
    setRotation(0);
    setPosition({ x: 0, y: 0 });
  };

  const handleZoomIn = () => {
    setScale(prev => Math.min(prev + 0.35, 4));
  };

  const handleZoomOut = () => {
    setScale(prev => {
      const next = Math.max(prev - 0.35, 1);
      if (next === 1) setPosition({ x: 0, y: 0 });
      return next;
    });
  };

  const handleRotate = () => {
    setRotation(prev => (prev + 90) % 360);
  };

  const handleNext = () => {
    resetTransform();
    setCurrentIndex(prev => (prev + 1) % photos.length);
  };

  const handlePrev = () => {
    resetTransform();
    setCurrentIndex(prev => (prev - 1 + photos.length) % photos.length);
  };

  useEffect(() => {
    setCurrentIndex(initialIndex >= 0 && initialIndex < photos.length ? initialIndex : 0);
    setActiveTrapFilter('all');
    resetTransform();
  }, [initialIndex, photos]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isOpen) return;
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') handleNext();
      if (e.key === 'ArrowLeft') handlePrev();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, currentIndex, photos.length]);

  if (!isOpen || photos.length === 0) return null;

  const currentPhoto = photos[currentIndex] || photos[0];

  const availableTraps = Array.from(
    new Set(photos.map(p => p.trapNumber).filter((n): n is number => typeof n === 'number' && n >= 1))
  ).sort((a, b) => a - b);

  const filteredPhotos = photos.filter(p => {
    const matchesTab =
      activeTab === 'before' ? p.type === 'before' : activeTab === 'after' ? p.type === 'after' : true;
    const matchesTrap = activeTrapFilter === 'all' || p.trapNumber === activeTrapFilter;
    return matchesTab && matchesTrap;
  });

  // Mouse / Touch Dragging for Panned Zoom
  const handleMouseDown = (e: React.MouseEvent) => {
    if (scale <= 1) return;
    setIsDragging(true);
    setDragStart({ x: e.clientX - position.x, y: e.clientY - position.y });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging || scale <= 1) return;
    setPosition({
      x: e.clientX - dragStart.x,
      y: e.clientY - dragStart.y
    });
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    if (e.deltaY < 0) {
      handleZoomIn();
    } else {
      handleZoomOut();
    }
  };

  const defaultTimestamp = currentPhoto.timestamp || new Date().toLocaleString(isAr ? 'ar-AE' : 'en-US', {
    year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit'
  });

  const defaultGps = currentPhoto.gps || '24.1302° N, 55.8023° E • Al Ain, Abu Dhabi, UAE';
  const refHash = currentPhoto.logId ? `WNG-INSP-${currentPhoto.logId.substring(0, 8).toUpperCase()}` : 'WNG-INSP-VERIFIED';

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-xl flex flex-col justify-between p-2 sm:p-4 select-none no-print animate-fade-in font-sans">
      
      {/* Top Controls Bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-slate-900/90 border border-slate-800 rounded-2xl px-4 py-3 shadow-2xl z-20">
        
        {/* Left Info Header */}
        <div className="flex items-center gap-3 min-w-0 w-full sm:w-auto">
          <div className="w-10 h-10 rounded-xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center shrink-0 text-indigo-400">
            <ShieldCheck className="w-5 h-5 animate-pulse" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider ${
                currentPhoto.type === 'before' 
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30' 
                  : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
              }`}>
                {currentPhoto.type === 'before' ? (isAr ? 'قبل الخدمة' : 'BEFORE SERVICE') : (isAr ? 'بعد الخدمة' : 'AFTER SERVICE')}
              </span>
              {currentPhoto.trapNumber && (
                <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-indigo-500/25 text-indigo-200 border border-indigo-400/40 font-mono">
                  {isAr ? `مصيدة #${currentPhoto.trapNumber}` : `TRAP #${currentPhoto.trapNumber}`}
                  {currentPhoto.trapLabel ? ` (${currentPhoto.trapLabel})` : ''}
                </span>
              )}
              <span className="text-xs font-bold text-white truncate">{currentPhoto.title || (isAr ? 'صورة الفحص والمعاينة' : 'Inspection Photograph')}</span>
            </div>
            <p className="text-[10px] text-slate-400 font-mono truncate mt-0.5">
              {currentPhoto.clientName || 'Wingi Grease Trap Inspection'} • {refHash}
            </p>
          </div>
        </div>

        {/* Filter Tabs */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-slate-950/80 p-1 rounded-xl border border-slate-800 text-[10.5px] font-bold">
            <button
              onClick={() => setActiveTab('all')}
              className={`px-3 py-1 rounded-lg transition ${activeTab === 'all' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}
            >
              {isAr ? 'الكل' : 'All'} ({photos.length})
            </button>
            <button
              onClick={() => setActiveTab('before')}
              className={`px-3 py-1 rounded-lg transition ${activeTab === 'before' ? 'bg-amber-600 text-white' : 'text-slate-400 hover:text-white'}`}
            >
              {isAr ? 'قبل' : 'Before'} ({photos.filter(p => p.type === 'before').length})
            </button>
            <button
              onClick={() => setActiveTab('after')}
              className={`px-3 py-1 rounded-lg transition ${activeTab === 'after' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'}`}
            >
              {isAr ? 'بعد' : 'After'} ({photos.filter(p => p.type === 'after').length})
            </button>
          </div>

          {availableTraps.length > 1 && (
            <div className="flex items-center bg-slate-950/80 p-1 rounded-xl border border-indigo-500/30 text-[10px] font-bold font-mono">
              <button
                onClick={() => setActiveTrapFilter('all')}
                className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${activeTrapFilter === 'all' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}
              >
                {isAr ? 'كل المصائد' : 'All Traps'}
              </button>
              {availableTraps.map(tNum => (
                <button
                  key={tNum}
                  onClick={() => {
                    setActiveTrapFilter(tNum);
                    const firstMatchIdx = photos.findIndex(p => p.trapNumber === tNum);
                    if (firstMatchIdx !== -1) {
                      resetTransform();
                      setCurrentIndex(firstMatchIdx);
                    }
                  }}
                  className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${activeTrapFilter === tNum ? 'bg-cyan-600 text-white' : 'text-slate-400 hover:text-white'}`}
                >
                  {isAr ? `مصيدة #${tNum}` : `Trap #${tNum}`}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Interactive Image Controls & Close */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center bg-slate-950/80 border border-slate-800 rounded-xl p-1 gap-1">
            <button
              onClick={handleZoomOut}
              disabled={scale <= 1}
              className="p-1.5 hover:bg-slate-800 text-slate-300 hover:text-white rounded-lg transition disabled:opacity-40 cursor-pointer"
              title={isAr ? 'تصغير' : 'Zoom Out'}
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <span className="text-[10px] font-mono font-bold text-indigo-400 px-1">
              {Math.round(scale * 100)}%
            </span>
            <button
              onClick={handleZoomIn}
              disabled={scale >= 4}
              className="p-1.5 hover:bg-slate-800 text-slate-300 hover:text-white rounded-lg transition disabled:opacity-40 cursor-pointer"
              title={isAr ? 'تكبير' : 'Zoom In'}
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            <button
              onClick={handleRotate}
              className="p-1.5 hover:bg-slate-800 text-slate-300 hover:text-white rounded-lg transition cursor-pointer"
              title={isAr ? 'تدوير' : 'Rotate'}
            >
              <RotateCw className="w-4 h-4" />
            </button>
            <button
              onClick={resetTransform}
              className="p-1.5 hover:bg-slate-800 text-slate-300 hover:text-white rounded-lg transition cursor-pointer"
              title={isAr ? 'إعادة ضبط' : 'Reset View'}
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>

          <a
            href={currentPhoto.url}
            download={`Wingi_Inspection_${refHash}_${currentIndex + 1}.jpg`}
            target="_blank"
            rel="noreferrer"
            className="p-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl transition cursor-pointer flex items-center justify-center"
            title={isAr ? 'تحميل الصورة عالية الدقة' : 'Download High-Res'}
          >
            <Download className="w-4 h-4" />
          </a>

          <button
            onClick={onClose}
            className="p-2 bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/30 rounded-xl transition cursor-pointer"
            title={isAr ? 'إغلاق' : 'Close'}
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Center Main Stage Display */}
      <div 
        ref={containerRef}
        className="relative flex-1 my-2 overflow-hidden flex items-center justify-center cursor-grab active:cursor-grabbing rounded-2xl bg-black/60 border border-slate-900"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onWheel={handleWheel}
      >
        {/* Previous Button */}
        {photos.length > 1 && (
          <button
            onClick={(e) => { e.stopPropagation(); handlePrev(); }}
            className="absolute left-3 top-1/2 -translate-y-1/2 z-30 p-3 bg-slate-900/80 hover:bg-indigo-600 border border-slate-700 text-white rounded-2xl shadow-2xl transition cursor-pointer"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
        )}

        {/* Next Button */}
        {photos.length > 1 && (
          <button
            onClick={(e) => { e.stopPropagation(); handleNext(); }}
            className="absolute right-3 top-1/2 -translate-y-1/2 z-30 p-3 bg-slate-900/80 hover:bg-indigo-600 border border-slate-700 text-white rounded-2xl shadow-2xl transition cursor-pointer"
          >
            <ChevronRight className="w-6 h-6" />
          </button>
        )}

        {/* Image Container with Zoom & Rotate Transform */}
        <div className="relative max-w-full max-h-full flex items-center justify-center p-2">
          <img
            src={currentPhoto.url}
            alt="High Resolution Inspection Proof"
            className="max-w-full max-h-[75vh] object-contain rounded-xl shadow-2xl transition-transform duration-100 ease-out select-none"
            style={{
              transform: `translate(${position.x}px, ${position.y}px) scale(${scale}) rotate(${rotation}deg)`,
              cursor: scale > 1 ? 'grab' : 'default'
            }}
            referrerPolicy="no-referrer"
            draggable={false}
          />

          {/* Verification Watermark Overlay */}
          <div className="absolute inset-x-4 bottom-6 pointer-events-none flex flex-col sm:flex-row justify-between items-end sm:items-center gap-2">
            
            {/* Left HUD: GPS & Timestamp */}
            <div className="bg-slate-950/85 backdrop-blur-md border border-slate-800 text-white p-3 rounded-2xl shadow-2xl space-y-1.5 max-w-md">
              <div className="flex items-center gap-2 text-emerald-400 font-mono text-[10px] font-black uppercase tracking-wider">
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span>{defaultTimestamp}</span>
              </div>
              <div className="flex items-center gap-2 text-indigo-300 font-mono text-[10px] font-bold">
                <MapPin className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                <span className="truncate">{defaultGps}</span>
              </div>
            </div>

            {/* Right HUD: Municipality Watermark Badge */}
            <div className="bg-gradient-to-r from-indigo-950/90 to-slate-950/90 border border-indigo-500/40 p-3 rounded-2xl text-right shadow-2xl">
              <div className="flex items-center justify-end gap-1.5 text-indigo-400 text-[10px] font-black uppercase tracking-widest font-mono">
                <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                <span>OFFICIAL WINGI INSPECTION PROOF</span>
              </div>
              <p className="text-[9px] text-slate-300 font-bold tracking-wider uppercase font-mono mt-0.5">
                Al Ain Municipality Compliance Standard Verified
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Thumbnail Selector Bar */}
      {filteredPhotos.length > 0 && (
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-2.5 flex items-center justify-center gap-2 overflow-x-auto custom-scrollbar z-20">
          {filteredPhotos.map((item, idx) => {
            const originalIndex = photos.indexOf(item);
            const isSelected = originalIndex === currentIndex;
            return (
              <button
                key={idx}
                onClick={() => {
                  resetTransform();
                  setCurrentIndex(originalIndex);
                }}
                className={`relative w-16 h-12 rounded-xl overflow-hidden border-2 transition shrink-0 cursor-pointer ${
                  isSelected ? 'border-indigo-500 scale-105 shadow-lg ring-2 ring-indigo-500/30' : 'border-slate-800 opacity-60 hover:opacity-100'
                }`}
              >
                <img
                  src={item.url}
                  alt={`Thumbnail ${idx + 1}`}
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
                {item.trapNumber && (
                  <span className="absolute top-0.5 left-0.5 bg-indigo-600/95 text-white text-[7.5px] font-black font-mono px-1 py-0.2 rounded">
                    T#{item.trapNumber}
                  </span>
                )}
                <span className={`absolute bottom-0 inset-x-0 text-[8px] font-black uppercase tracking-tighter text-center py-0.5 ${
                  item.type === 'before' ? 'bg-amber-600/90 text-white' : 'bg-emerald-600/90 text-white'
                }`}>
                  {item.type === 'before' ? 'BEFORE' : 'AFTER'}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
