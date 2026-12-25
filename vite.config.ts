import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// ВАЖНО: база сборки. По умолчанию "/" — так сайт работает в предпросмотре
// и на отдельном домене. Для GitHub Pages деплой задаёт VITE_BASE=/engineering_office/.
const envBase = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.VITE_BASE;
const BASE = envBase || '/';

export default defineConfig({
  // Эта строка говорит сборке: "все файлы ищи внутри /engineering_office/"
  base: BASE,

  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'script',
      includeAssets: ['icons/app.svg', 'favicon.png', 'apple-touch-icon.png'],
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
          { src: 'favicon.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'apple-touch-icon.png', sizes: '180x180', type: 'image/png', purpose: 'any' },
          { src: 'icons/app.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
      workbox: {
        // Шрифты в public/fonts кэшируются отдельно, чтобы интерфейс работал офлайн (в т.ч. в самолёте)
        globPatterns: ['**/*.{js,css,html,webmanifest,png,svg,woff2}', 'fonts/*.ttf'],
        // Новый service worker сразу берёт управление — обновления не «застревают» в старом кэше
        skipWaiting: true,
        clientsClaim: true,
        navigateFallback: BASE + 'index.html',
        // Обработчик Web Push и клика по уведомлению добавляется к сгенерированному sw.js
        importScripts: ['push-sw.js'],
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
