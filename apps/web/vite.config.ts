import path from 'node:path';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const root = path.resolve(import.meta.dirname, '../..');

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Shared root .env; only VITE_* variables reach the browser bundle.
  envDir: root,
  // ~170 kB gzip in one chunk is fine for a single-user dashboard; PWA caching comes in M5.
  build: { chunkSizeWarningLimit: 700 },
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
