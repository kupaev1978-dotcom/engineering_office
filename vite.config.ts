import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [react(), VitePWA({
    registerType: 'autoUpdate',
    includeAssets: ['icons/*.svg', 'fonts/*'],
    manifest: {
      id: '/', name: 'Инженерный офис PRO', short_name: 'Инженер PRO',
      description: 'Офлайн-платформа инженера-конструктора и инженера ПТО',
      lang: 'ru', start_url: '/', scope: '/', display: 'standalone',
      background_color: '#101b2b', theme_color: '#101b2b',
      icons: [{ src: '/icons/app.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }]
    },
    workbox: { navigateFallback: '/index.html', globPatterns: ['**/*.{js,css,html,svg,ttf,txt,webmanifest}'] }
  })],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'dexie', 'dexie-react-hooks', 'lucide-react', 'zod']
        }
      }
    }
  }
});
