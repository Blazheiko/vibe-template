import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'

import { buildTimestamp } from './vite.build-timestamp'
import { stripConsoleLogs } from './vite.console'
import { pinApiPrefix, readDevBackend } from './vite.backend'
import { BROWSER_TARGETS } from './vite.targets'

// The worker bypasses the API by its prefix (utils/api-path.ts): the same API_PATH_PREFIX as the
// app bundle, from packages/backend/.env or the shell (feat-192).
pinApiPrefix(readDevBackend().prefix)

// Конфигурация для сборки Service Worker
export default defineConfig({
    esbuild: stripConsoleLogs,
    build: {
        target: BROWSER_TARGETS,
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
        // The same release mark as the app bundle (vite.build-timestamp.ts).
        BUILD_TIMESTAMP: buildTimestamp(),
    },
})
