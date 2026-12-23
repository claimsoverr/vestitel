import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA, type ManifestOptions } from 'vite-plugin-pwa';

type LocalizedManifestOptions = Partial<ManifestOptions> & {
  name_localized?: Record<string, string>;
  short_name_localized?: Record<string, string>;
  description_localized?: Record<string, string>;
};

const ISOLATION_HEADERS = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

const manifest: LocalizedManifestOptions = {
  id: './',
  name: 'Vestitel',
  short_name: 'Vestitel',
  description: 'Local Bulgarian text-to-speech in the browser',
  name_localized: { bg: 'Вестител' },
  short_name_localized: { bg: 'Вестител' },
  description_localized: {
    bg: 'Локален български синтезатор на реч в браузъра',
  },
  lang: 'en',
  start_url: './',
  scope: './',
  display: 'standalone',
  theme_color: '#faf8f4',
  background_color: '#faf8f4',
  icons: [
    {
      src: 'icons/pwa-192x192.png',
      sizes: '192x192',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: 'icons/pwa-512x512.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: 'icons/pwa-maskable-512x512.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'maskable',
    },
  ],
};

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeManifestIcons: false,
      manifest: manifest as Partial<ManifestOptions>,
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png}'],
        globIgnores: ['bgmtts/**', '**/*.wasm'],
        cleanupOutdatedCaches: true,
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/\/bgmtts\//, /\/assets\//],
        runtimeCaching: [
          {
            urlPattern: ({ sameOrigin, url }) =>
              sameOrigin && /\/ort-wasm-.*\.wasm$/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'vestitel-wasm-v1',
              cacheableResponse: {
                statuses: [0, 200],
              },
              expiration: {
                maxEntries: 4,
              },
            },
          },
          {
            urlPattern: ({ sameOrigin, url }) =>
              sameOrigin && /\/bgmtts\//.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'vestitel-bgmtts-v1',
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    cssTarget: 'esnext',
  },
  optimizeDeps: {
    exclude: ['onnxruntime-web/wasm'],
  },
  worker: {
    format: 'es',
  },
  server: {
    headers: ISOLATION_HEADERS,
  },
  preview: {
    headers: ISOLATION_HEADERS,
  },
});
