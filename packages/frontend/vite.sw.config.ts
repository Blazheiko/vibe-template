import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'

import { workerBuildTimestamp } from './vite.build-timestamp'
import { stripConsoleLogs } from './vite.console'
import { pinApiPrefix, readDevBackend } from './vite.backend'
import { BROWSER_TARGETS } from './vite.targets'

// The worker bypasses the API by its prefix (utils/api-path.ts): the same API_PATH_PREFIX as the
// app bundle, from packages/backend/.env or the shell (feat-192).
pinApiPrefix(readDevBackend().prefix)

const OUT_DIR = fileURLToPath(new URL('./dist', import.meta.url))

// Конфигурация для сборки Service Worker
export default defineConfig({
    // The release mark of the app build in dist/build-meta.json (vite.build-timestamp.ts).
    plugins: [workerBuildTimestamp({ outDir: OUT_DIR })],
    esbuild: stripConsoleLogs,
    build: {
        target: BROWSER_TARGETS,
        lib: {
            entry: fileURLToPath(new URL('./src/service-worker.ts', import.meta.url)),
            name: 'ServiceWorker',
            fileName: () => 'service-worker.js',
            formats: ['iife'],
        },
        outDir: OUT_DIR,
        emptyOutDir: false, // Не очищаем папку dist
        rollupOptions: {
            output: {
                entryFileNames: 'service-worker.js',
                format: 'iife',
            },
        },
    },
})
