import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// ВАЖНО: имя папки, в которой сайт лежит на GitHub Pages.
// Со слэшем в начале и в конце — иначе пути снова сломаются.
const BASE = '/engineering_office/';

export default defineConfig({
  // Эта строка говорит сборке: "все файлы ищи внутри /engineering_office/"
  base: BASE,

  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'script',
      includeAssets: ['icons/icon-192.png', 'icons/icon-512.png'],
      manifest: {
        name: 'Инженерный офис PRO',
        short_name: 'ИнжОфис PRO',
        description: 'Инженерные расчёты и документы',
        lang: 'ru',
        start_url: BASE,   // ярлык на iPhone откроет именно эту папку
        scope: BASE,
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#f6f7f9',
        theme_color: '#f6f7f9',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,webmanifest,png,svg,woff2}'],
        navigateFallback: BASE + 'index.html',
      },
    }),
  ],

  build: {
    rollupOptions: {
      output: {
        manualChunks: { vendor: ['react', 'react-dom'] },
      },
    },
  },
});
