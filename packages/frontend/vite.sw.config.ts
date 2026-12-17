import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'

import { workerBuildTimestamp } from './vite.build-timestamp.ts'
import { stripConsoleLogs } from './vite.console.ts'
import { pinApiPrefix, readDevBackend } from './vite.backend.ts'
import { BROWSER_TARGETS } from './vite.targets.ts'

// The worker bypasses the API by its prefix (utils/api-path.ts): the same API_PATH_PREFIX as the
// app bundle, from packages/backend/.env or the shell.
pinApiPrefix(readDevBackend().prefix)

const OUT_DIR = fileURLToPath(new URL('./dist', import.meta.url))

// Build config of the service worker
export default defineConfig({
    // The release mark of the app build in dist/build-meta.json (vite.build-timestamp.ts).
    plugins: [workerBuildTimestamp({ outDir: OUT_DIR })],
    build: {
        target: BROWSER_TARGETS,
        lib: {
            entry: fileURLToPath(new URL('./src/service-worker.ts', import.meta.url)),
            name: 'ServiceWorker',
            fileName: () => 'service-worker.js',
            formats: ['iife'],
        },
        outDir: OUT_DIR,
        emptyOutDir: false, // keep the rest of dist
        rolldownOptions: {
            treeshake: stripConsoleLogs,
            output: {
                entryFileNames: 'service-worker.js',
                format: 'iife',
            },
        },
    },
})
