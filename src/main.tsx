import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { APIProvider } from '@vis.gl/react-google-maps';
import { LanguageProvider } from './utils/LanguageContext.tsx';
import ErrorBoundary from './components/ErrorBoundary.tsx';

const API_KEY =
  process.env.GOOGLE_MAPS_PLATFORM_KEY ||
  (import.meta as any).env?.VITE_GOOGLE_MAPS_PLATFORM_KEY ||
  (globalThis as any).GOOGLE_MAPS_PLATFORM_KEY ||
  (typeof window !== 'undefined' ? (window as any).GOOGLE_MAPS_PLATFORM_KEY : '') ||
  '';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <APIProvider apiKey={API_KEY} version="weekly">
        <LanguageProvider>
          <App />
        </LanguageProvider>
      </APIProvider>
    </ErrorBoundary>
  </StrictMode>,
);

// Register Service Worker for offline capability & background notifications
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' })
      .then((reg) => {
        console.log('[PWA] Service Worker registered for offline use:', reg.scope);
      })
      .catch((err) => {
        console.warn('[PWA] Service Worker registration failed:', err);
      });
  });
}


