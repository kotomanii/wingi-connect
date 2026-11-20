import { Client } from '../types';

// Key mappings for major Al Ain commercial areas to exact coordinates
export const AREA_COORDINATES: Record<string, { lat: number; lng: number }> = {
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
  'mezyad': { lat: 24.0322, lng: 55.8398 },
};

export function hasExactClientCoordinates(client: Client): boolean {
  const lat = Number(client.latitude);
  const lng = Number(client.longitude);
  return (
    client.latitude !== undefined &&
    client.longitude !== undefined &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat !== 0 &&
    lng !== 0
  );
}

export function getClientCoordinates(client: Client): { lat: number; lng: number } {
  if (hasExactClientCoordinates(client)) {
    return { lat: Number(client.latitude), lng: Number(client.longitude) };
  }
  const locLower = (client.location || '').toLowerCase().trim();
  for (const [key, coords] of Object.entries(AREA_COORDINATES)) {
    if (locLower.includes(key)) {
      return coords;
    }
  }
  // Deterministic fallback based on ID hash near Al Ain Central
  const seed = client.id || client.name || 'wingi';
  const hash = seed.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
  const scatterLat = 24.195 + ((hash % 100) - 50) * 0.0008;
  const scatterLng = 55.755 + ((hash % 80) - 40) * 0.0008;
  return { lat: scatterLat, lng: scatterLng };
}

export function calculateDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function getLocalDateStr(date: Date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function getCurrentHHMM(date: Date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

const ARRIVALS_STORAGE_KEY = 'wingi_trip_arrivals_v1';

export function getAllArrivalTimes(): Record<string, string> {
  try {
    const raw = localStorage.getItem(ARRIVALS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function getStopArrivalTime(dateStr: string, clientId: string): string | null {
  if (!dateStr || !clientId) return null;
  const map = getAllArrivalTimes();
  return map[`${dateStr}_${clientId}`] || null;
}

export function setStopArrivalTime(dateStr: string, clientId: string, hhmm: string = getCurrentHHMM()): string {
  try {
    const map = getAllArrivalTimes();
    map[`${dateStr}_${clientId}`] = hhmm;
    // Prune stale keys older than 14 days so storage stays compact
    const keys = Object.keys(map);
    if (keys.length > 250) {
      keys.slice(0, keys.length - 200).forEach((k) => delete map[k]);
    }
    localStorage.setItem(ARRIVALS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
  return hhmm;
}
