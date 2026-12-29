import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

function resolveVapidPublicKey(): string {
  if (process.env.VAPID_PUBLIC_KEY) {
    return process.env.VAPID_PUBLIC_KEY.trim();
  }
  if (process.env.VITE_VAPID_PUBLIC_KEY) {
    return process.env.VITE_VAPID_PUBLIC_KEY.trim();
  }
  try {
    const keysFile = path.resolve(__dirname, 'vapid-keys.json');
    if (fs.existsSync(keysFile)) {
      const parsed = JSON.parse(fs.readFileSync(keysFile, 'utf-8'));
      if (parsed && typeof parsed.publicKey === 'string') {
        return parsed.publicKey.trim();
      }
    }
  } catch {
    // Ignore file read errors and rely on runtime endpoint
  }
  return '';
}

export default defineConfig(() => {
  const vapidPublicKey = resolveVapidPublicKey();
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'icon.svg',
          'push-sw.js',
        ],
        manifest: {
          id: '/',
          name: 'Wingi Connect',
          short_name: 'Wingi',
          description:
            'Grease trap maintenance, municipal compliance, route operations, and accounting CRM platform.',
          theme_color: '#0f172a',
          background_color: '#0f172a',
          display: 'standalone',
          orientation: 'any',
          scope: '/',
          start_url: '/',
          icons: [
            {
              src: '/icon-192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          importScripts: ['/push-sw.js'],
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//, /^\/__\//],
          maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
          runtimeCaching: [
            {
              urlPattern: ({ url }) => url.pathname.startsWith('/api/'),
              handler: 'NetworkOnly',
            },
          ],
        },
        devOptions: {
          enabled: false,
          type: 'classic',
        },
      }),
    ],
    define: {
      'process.env.GOOGLE_MAPS_PLATFORM_KEY': JSON.stringify(process.env.GOOGLE_MAPS_PLATFORM_KEY || ''),
      'process.env.WINGI_VAPID_PUBLIC_KEY': JSON.stringify(vapidPublicKey),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
      dedupe: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'lucide-react',
        'firebase/app',
        'firebase/auth',
        'firebase/firestore',
        'motion/react',
        'recharts',
        'qrcode',
        'xlsx',
        'jspdf',
        'html2canvas',
        '@vis.gl/react-google-maps',
        'exifreader',
      ],
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('firebase') || id.includes('@firebase')) return 'firebase-vendor';
            if (id.includes('recharts') || id.includes('d3-')) return 'charts-vendor';
            if (id.includes('@vis.gl/react-google-maps')) return 'maps-vendor';
            if (id.includes('xlsx')) return 'xlsx-vendor';
            if (
              id.includes('html2canvas') ||
              id.includes('jspdf') ||
              id.includes('dompurify') ||
              id.includes('canvg')
            ) {
              return 'pdf-vendor';
            }
            if (
              id.includes('framer-motion') ||
              id.includes('motion') ||
              id.includes('gsap') ||
              id.includes('lucide-react')
            ) {
              return 'motion-ui-vendor';
            }
            if (
              id.includes('/react/') ||
              id.includes('/react-dom/') ||
              id.includes('/scheduler/')
            ) {
              return 'react-vendor';
            }
            return undefined;
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
