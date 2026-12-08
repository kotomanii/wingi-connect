import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { APIProvider } from '@vis.gl/react-google-maps';
import { LanguageProvider } from './utils/LanguageContext.tsx';
import ErrorBoundary from './components/ErrorBoundary.tsx';
import { registerSW } from 'virtual:pwa-register';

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

if (import.meta.env.PROD) {
  registerSW({
    immediate: true,
    onRegisterError(error) {
      console.warn('[PWA] Service Worker registration failed:', error);
    },
  });
} else if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((regs) => {
    regs.forEach((reg) => {
      if (reg.active?.scriptURL?.endsWith('/sw.js') || reg.installing?.scriptURL?.endsWith('/sw.js')) {
        reg.unregister().catch(() => {});
      }
    });
  }).catch(() => {});
}
