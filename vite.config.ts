/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { readFileSync } from 'node:fs'

// The app is served from https://<github-username>.github.io/d2d-trainer/
// If the GitHub repository is ever renamed, change this to match.
const BASE = '/d2d-trainer/'

// Voice-engine files live in public/ort/<this version>/ (see scripts/copy-ort.mjs).
const ORT_DIR: string = JSON.parse(
  readFileSync(new URL('./node_modules/@huggingface/transformers/package.json', import.meta.url), 'utf8'),
).version

export default defineConfig({
  base: BASE,
  plugins: [
    react(),
    VitePWA({
      // We show our own "New version ready" bar instead of reloading on our own,
      // so an update never interrupts a practice session or audio.
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        name: 'D2D Trainer',
        short_name: 'D2D Trainer',
        description: 'Daily check-ins, pre-knocking practice and audio for door-to-door sales.',
        start_url: BASE,
        scope: BASE,
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#000000',
        theme_color: '#000000',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Everything the app needs is saved on the phone at install time, so it works offline.
        globPatterns: ['**/*.{js,css,html,png,svg,webmanifest,mp3}'],
        // The voice engine's runtime (~22 MB) and voice files are saved the first time they're used instead.
        globIgnores: ['ort/**', 'voices/**'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: /\/ort\/[^/]+\/[^/]+\.(?:wasm|mjs)$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'voice-engine-runtime',
              cacheableResponse: { statuses: [200] },
              // Old versions' files (from earlier app updates) are removed.
              expiration: { maxEntries: 4 },
            },
          },
        ],
      },
    }),
  ],
  define: {
    __BUILD_ID__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC'),
    __ORT_DIR__: JSON.stringify(ORT_DIR),
  },
  worker: {
    format: 'es',
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
