import React, { useState } from 'react';
import { useMap } from '@vis.gl/react-google-maps';
import { Compass } from 'lucide-react';

interface MapRecenterControlProps {
  onLocationFound?: (lat: number, lng: number) => void;
  className?: string;
}

export default function MapRecenterControl({ onLocationFound, className = '' }: MapRecenterControlProps) {
  const map = useMap();
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleRecenter = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setErrorMsg(null);

    if (!navigator.geolocation) {
      setErrorMsg("Geolocation is not supported by your browser");
      return;
    }

    setLoading(true);

    const tryLowAccuracy = () => {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          setLoading(false);
          const { latitude, longitude } = position.coords;
          if (map) {
            map.panTo({ lat: latitude, lng: longitude });
            map.setZoom(15);
          }
          if (onLocationFound) {
            onLocationFound(latitude, longitude);
          }
        },
        (error) => {
          setLoading(false);
          console.warn("Geolocation fallback failed:", error.message);
          setErrorMsg(`Unable to get location: ${error.message}`);
          setTimeout(() => setErrorMsg(null), 5000);
        },
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
      );
    };

    // First attempt with high accuracy
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLoading(false);
        const { latitude, longitude } = position.coords;
        if (map) {
          map.panTo({ lat: latitude, lng: longitude });
          map.setZoom(15);
        }
        if (onLocationFound) {
          onLocationFound(latitude, longitude);
        }
      },
      (error) => {
        // If high accuracy failed (e.g. timeout or provider error), try with low accuracy fallback
        if (error.code !== error.PERMISSION_DENIED) {
          console.warn("High-accuracy geolocation failed, trying standard fallback...", error.message);
          tryLowAccuracy();
        } else {
          setLoading(false);
          setErrorMsg("Location access denied. Please enable location permissions.");
          setTimeout(() => setErrorMsg(null), 5000);
        }
      },
      { enableHighAccuracy: true, timeout: 4000, maximumAge: 0 }
    );
  };

  return (
    <div className={`absolute bottom-20 right-3 z-50 ${className} flex flex-col items-end`}>
      {errorMsg && (
        <div className="mb-2 px-3 py-1.5 bg-slate-900/95 text-white text-[10px] font-semibold rounded-lg shadow-lg border border-slate-800 max-w-[200px] text-center backdrop-blur-sm transition-all duration-300">
          {errorMsg}
        </div>
      )}
      <button
        type="button"
        onClick={handleRecenter}
        disabled={loading}
        title="Recenter to current location"
        className="w-10 h-10 bg-white hover:bg-slate-50 text-slate-700 hover:text-slate-900 border border-slate-200 rounded-xl shadow-md transition-all flex items-center justify-center cursor-pointer disabled:opacity-50 group"
      >
        {loading ? (
          <span className="w-4 h-4 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin"></span>
        ) : (
          <Compass className="w-5 h-5 text-indigo-600 group-hover:rotate-12 transition-transform duration-200" />
        )}
      </button>
    </div>
  );
}
