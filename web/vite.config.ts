import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { mockApi } from './dev/mock-api';

const mock = process.env.VITE_MOCK === 'true';

export default defineConfig({
  server: {
    fs: { allow: ['..'] },
    // With emulators running, /api goes to the functions emulator (Hosting does this in production).
    proxy: mock ? undefined : { '/api': { target: 'http://127.0.0.1:5001', rewrite: (p) => `/read-man/us-west1/api${p}` } },
  },
  plugins: [
    react(),
    mock && mockApi(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'icons/icon.svg', 'icons/favicon-32.png', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'Reelist — movie watchlist',
        short_name: 'Reelist',
        description: 'A personal watchlist for Indian and English movies, sorted by genre with IMDb and Rotten Tomatoes scores.',
        id: '/',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        categories: ['entertainment', 'lifestyle'],
        background_color: '#0B0B10',
        theme_color: '#0B0B10',
        shortcuts: [{ name: 'Search movies', url: '/discover', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] }],
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon.svg', sizes: 'any', type: 'image/svg+xml' },
          { src: '/icons/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png}'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
      },
    }),
  ],
});
