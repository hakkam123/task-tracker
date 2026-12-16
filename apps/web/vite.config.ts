import path from 'node:path';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const root = path.resolve(import.meta.dirname, '../..');
// Keep in sync with API_CACHE in src/lib/api.ts (cleared on logout).
const API_CACHE = 'tt-api';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'script-defer',
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'Azrael · Task Tracker',
        short_name: 'Azrael',
        description: 'Task tracker pribadi: catat dari Telegram, kelola di sini.',
        lang: 'id',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#fff6e5',
        theme_color: '#ffc93c',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'Tasks', url: '/tasks' },
          { name: 'Kalender', url: '/calendar' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            // Offline = read-only: GETs fall back to the last response; writes are blocked in lib/api.ts.
            urlPattern: ({ url, request }) => url.pathname.startsWith('/api/v1/') && request.method === 'GET',
            handler: 'NetworkFirst',
            options: {
              cacheName: API_CACHE,
              networkTimeoutSeconds: 5,
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 200, maxAgeSeconds: 7 * 24 * 3600 },
            },
          },
        ],
      },
    }),
  ],
  // Shared root .env; only VITE_* variables reach the browser bundle.
  envDir: root,
  // ~245 kB gzip in one chunk (mostly react-dom, router, zod, luxon) is fine for a single-user
  // dashboard: the service worker precaches it, so it is downloaded once per release.
  build: { chunkSizeWarningLimit: 900 },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
      '@mascot': path.resolve(root, 'assets/mascot'),
    },
  },
  server: {
    port: 5173,
    fs: { allow: [root] },
    // The API sets a same-site cookie, so in dev everything goes through Vite.
    proxy: { '/api': process.env.API_PROXY_TARGET ?? 'http://localhost:3000' },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
  },
});
