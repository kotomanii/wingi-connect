import React, { useEffect, useState, useRef } from 'react';
import { Search, MapPin, X, Loader2 } from 'lucide-react';
import { Map, Marker, useMapsLibrary } from '@vis.gl/react-google-maps';
import MapRecenterControl from './MapRecenterControl';
import { WingiInlineLoader } from './WingiLoader';

interface GoogleMiniMapProps {
  latitude?: number;
  longitude?: number;
  onChange: (lat: number, lng: number, address: string) => void;
}

export default function GoogleMiniMap({ latitude, longitude, onChange }: GoogleMiniMapProps) {
  const [mapCenter, setMapCenter] = useState({ lat: latitude || 24.1705, lng: longitude || 55.7601 });
  const [mapZoom, setMapZoom] = useState(latitude !== undefined ? 15 : 11);
  const [isGeocoding, setIsGeocoding] = useState(false);

  // Search box state
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [suggestions, setSuggestions] = useState<any[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);

  // Load places and geocoding libraries using useMapsLibrary hook
  const placesLib = useMapsLibrary('places');
  const geocodingLib = useMapsLibrary('geocoding');

  const autocompleteServiceRef = useRef<any>(null);
  const geocoderRef = useRef<any>(null);

  // Initialize Services
  useEffect(() => {
    if (placesLib) {
      try {
        if (typeof placesLib.AutocompleteService === 'function') {
          autocompleteServiceRef.current = new placesLib.AutocompleteService();
        }
      } catch (e) {
        console.warn('Could not instantiate AutocompleteService:', e);
      }
    }
  }, [placesLib]);

  useEffect(() => {
    if (geocodingLib) {
      try {
        if (typeof geocodingLib.Geocoder === 'function') {
          geocoderRef.current = new geocodingLib.Geocoder();
        }
      } catch (e) {
        console.warn('Could not instantiate Geocoder:', e);
      }
    }
  }, [geocodingLib]);

  // Sync external coordinate changes (e.g. from zone presets)
  useEffect(() => {
    if (latitude !== undefined && longitude !== undefined) {
      setMapCenter({ lat: latitude, lng: longitude });
      setMapZoom(15);
    }
  }, [latitude, longitude]);

  const handleGoogleLocationSelect = async (lat: number, lng: number) => {
    if (!geocoderRef.current) {
      // Fallback if geocoder library hasn't loaded yet
      onChange(lat, lng, `${lat.toFixed(6)}, ${lng.toFixed(6)}`);
      return;
    }

    setIsGeocoding(true);
    try {
      geocoderRef.current.geocode({ location: { lat, lng } }, (results: any[] | null, status: any) => {
        setIsGeocoding(false);
        let address = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
        if (status === 'OK' && results && results[0]) {
          address = results[0].formatted_address;
        }
        onChange(lat, lng, address);
      });
    } catch (err) {
      console.error('Error reverse geocoding Google coords:', err);
      setIsGeocoding(false);
      onChange(lat, lng, `${lat.toFixed(6)}, ${lng.toFixed(6)}`);
    }
  };

  const triggerSearch = async (query: string) => {
    if (!query.trim()) return;
    setIsSearching(true);
    setShowSuggestions(true);

    if (autocompleteServiceRef.current) {
      try {
        autocompleteServiceRef.current.getPlacePredictions({
          input: query,
          componentRestrictions: { country: 'ae' },
          locationBias: { lat: 24.1705, lng: 55.7601, radius: 15000 } // Bias around Al Ain region
        }, (predictions: any[] | null, status: any) => {
          if (status === 'OK' && predictions) {
            const formattedSuggestions = predictions.map(p => ({
              placeId: p.place_id,
              name: p.structured_formatting?.main_text || p.description.split(',')[0],
              display_name: p.description
            }));
            setSuggestions(formattedSuggestions);
          } else {
            setSuggestions([]);
          }
          setIsSearching(false);
        });
      } catch (err) {
        console.error('Google Autocomplete Service error:', err);
        setIsSearching(false);
      }
    } else {
      // If Autocomplete is not loaded, log warning and set searching false
      console.warn('Autocomplete service is not initialized yet');
      setIsSearching(false);
    }
  };

  const handleSuggestionSelect = async (item: any) => {
    setShowSuggestions(false);
    setSuggestions([]);

    if (item.placeId && geocoderRef.current) {
      setIsGeocoding(true);
      try {
        geocoderRef.current.geocode({ placeId: item.placeId }, (results: any[] | null, status: any) => {
          setIsGeocoding(false);
          if (status === 'OK' && results && results[0]) {
            const result = results[0];
            const lat = result.geometry.location.lat();
            const lng = result.geometry.location.lng();
            const address = result.formatted_address;

            setSearchQuery(item.name);
            setMapCenter({ lat, lng });
            setMapZoom(16);
            onChange(lat, lng, address);
          }
        });
      } catch (err) {
        console.error('Error geocoding place ID:', err);
        setIsGeocoding(false);
      }
    }
  };

  return (
    <div className="relative w-full h-full rounded-xl overflow-hidden border border-slate-200 shadow-inner">
      {/* Reverse Geocoding spinner */}
      {isGeocoding && (
        <div className="absolute top-2 left-2 z-[1000] bg-white/95 backdrop-blur border border-indigo-200 px-2.5 py-1.5 rounded-xl text-[10px] font-bold text-indigo-700 flex items-center gap-1.5 shadow-sm animate-pulse">
          <span className="w-1.5 h-1.5 rounded-full bg-indigo-600 animate-ping"></span>
          Resolving Address...
        </div>
      )}

      {/* Floating search card wrapper */}
      <div className="absolute top-2 right-2 z-[1000] w-64 md:w-80 shadow-md rounded-xl bg-white/95 backdrop-blur border border-slate-200">
        <div className="relative flex items-center p-1.5 gap-1">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search landmarks, restaurants, shops..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (e.target.value === '') {
                  setSuggestions([]);
                  setShowSuggestions(false);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  triggerSearch(searchQuery);
                }
              }}
              className="w-full pl-8 pr-7 py-1.5 text-xs font-semibold bg-slate-50 border border-slate-200 focus:bg-white focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 rounded-lg text-slate-800 placeholder:text-slate-400 font-medium"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSuggestions([]);
                  setShowSuggestions(false);
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 hover:bg-slate-200 rounded-full text-slate-400 transition"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => triggerSearch(searchQuery)}
            disabled={isSearching}
            className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white rounded-lg text-[10px] font-bold transition flex items-center gap-1 shrink-0 shadow-sm"
          >
            {isSearching ? (
              <WingiInlineLoader className="w-4 h-4" />
            ) : (
              'Find'
            )}
          </button>
        </div>

        {/* Suggestions list drop-down */}
        {showSuggestions && (suggestions.length > 0 || isSearching) && (
          <div className="max-h-48 overflow-y-auto border-t border-slate-200 divide-y divide-slate-100 bg-white rounded-b-xl shadow-lg">
            {isSearching ? (
              <div className="p-3 text-center text-slate-400 text-[10px] font-medium flex items-center justify-center gap-1.5">
                <WingiInlineLoader className="w-5 h-5" />
                Searching Google Places...
              </div>
            ) : (
              suggestions.map((item, index) => (
                <button
                  key={index}
                  type="button"
                  onClick={() => handleSuggestionSelect(item)}
                  className="w-full p-2.5 text-left hover:bg-indigo-50/50 flex gap-2 items-start transition"
                >
                  <MapPin className="w-3.5 h-3.5 text-indigo-600 shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <p className="text-[11px] font-bold text-slate-800 truncate">
                      {item.name}
                    </p>
                    <p className="text-[9px] text-slate-400 truncate mt-0.5 font-medium">
                      {item.display_name}
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>
        )}
        
        {showSuggestions && searchQuery && !isSearching && suggestions.length === 0 && (
          <div className="p-3 text-center text-slate-500 text-[10px] font-medium border-t border-slate-200 bg-slate-50 rounded-b-xl">
            No locations found. Try adding "Al Ain" to query.
          </div>
        )}
      </div>

      {/* Google Map */}
      <Map
        center={mapCenter}
        zoom={mapZoom}
        mapId="DEMO_MAP_ID"
        onCenterChanged={(ev) => setMapCenter(ev.detail.center)}
        onZoomChanged={(ev) => setMapZoom(ev.detail.zoom)}
        onClick={(ev) => {
          if (ev.detail.latLng) {
            const lat = ev.detail.latLng.lat;
            const lng = ev.detail.latLng.lng;
            handleGoogleLocationSelect(lat, lng);
          }
        }}
        style={{ width: '100%', height: '100%' }}
        gestureHandling="cooperative"
        disableDefaultUI={false}
      >
        {latitude !== undefined && longitude !== undefined && (
          <Marker
            position={{ lat: latitude, lng: longitude }}
            draggable={true}
            onDragEnd={(ev) => {
              if (ev.latLng) {
                const lat = Number(typeof ev.latLng.lat === 'function' ? ev.latLng.lat() : ev.latLng.lat);
                const lng = Number(typeof ev.latLng.lng === 'function' ? ev.latLng.lng() : ev.latLng.lng);
                handleGoogleLocationSelect(lat, lng);
              }
            }}
          />
        )}
        <MapRecenterControl onLocationFound={(lat, lng) => handleGoogleLocationSelect(lat, lng)} />
      </Map>
    </div>
  );
}
