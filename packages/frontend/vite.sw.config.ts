import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'

import { stripConsoleLogs } from './vite.console'
import { pinApiPrefix, readDevBackend } from './vite.backend'

// The worker bypasses the API by its prefix (utils/api-path.ts): the same API_PATH_PREFIX as the
// app bundle, from packages/backend/.env or the shell (feat-192).
pinApiPrefix(readDevBackend().prefix)

// Конфигурация для сборки Service Worker
export default defineConfig({
    esbuild: stripConsoleLogs,
    build: {
        // Same browser floor as the app bundle (see vite.config.ts).
        target: ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14'],
        lib: {
            entry: fileURLToPath(new URL('./src/service-worker.ts', import.meta.url)),
            name: 'ServiceWorker',
            fileName: () => 'service-worker.js',
            formats: ['iife'],
        },
        outDir: 'dist',
        emptyOutDir: false, // Не очищаем папку dist
        rollupOptions: {
            output: {
                entryFileNames: 'service-worker.js',
                format: 'iife',
            },
        },
    },
    define: {
        // A string, as `env.d.ts` declares it: the worker names its cache with it and compares
        // that name with `caches.keys()`, which are strings. A number here made `activate` delete
        // the cache `install` had just filled, so nothing was precached (found by feat-302).
        BUILD_TIMESTAMP: JSON.stringify(String(Date.now())),
    },
})
