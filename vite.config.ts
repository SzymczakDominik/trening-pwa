import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// BASE_PATH = '/trening-pwa/' na GitHub Pages, '/' lokalnie
const base = process.env.BASE_PATH ?? '/';

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/apple-touch-icon.png', 'icons/favicon.svg'],
      manifest: {
        name: 'FORMA – dziennik treningowy',
        short_name: 'FORMA',
        description: 'Plany, logowanie serii, timer przerw i statystyki progresu.',
        lang: 'pl',
        start_url: base,
        scope: base,
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#0e0f12',
        theme_color: '#0e0f12',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: 'index.html',
        runtimeCaching: [{ urlPattern: /\/img\/exf?\/.*\.webp$/, handler: 'CacheFirst', options: { cacheName: 'ex-img', expiration: { maxEntries: 400, maxAgeSeconds: 60*60*24*180 } } }],
      },
    }),
  ],
  test: { environment: 'node' },
} as any);
