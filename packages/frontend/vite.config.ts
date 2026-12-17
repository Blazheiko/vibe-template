import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueDevTools from 'vite-plugin-vue-devtools'

import { buildMeta } from './vite.build-meta.ts'
import { buildTimestamp } from './vite.build-timestamp.ts'
import { productBranding } from './vite.product.ts'
import { themeBoot } from './vite.theme-boot.ts'
import { stripConsoleLogs } from './vite.console.ts'
import { sharedSource } from './vite.shared-source.ts'
import { pinApiPrefix, readDevBackend } from './vite.backend.ts'
import { BROWSER_TARGETS } from './vite.targets.ts'

// One source for the backend address and the API prefix: PORT, HOST and API_PATH_PREFIX of
// packages/backend/.env (or the shell). The proxy follows them, and the prefix is compiled into
// the bundle as VITE_API_PATH_PREFIX. An object config (vitest.config.ts merges it).
const backend = readDevBackend()
pinApiPrefix(backend.prefix)

// https://vite.dev/config/
export default defineConfig({
    plugins: [
        vue(),
        vueDevTools(),
        // Before buildMeta, which writes the mark it defines to build-meta.json.
        buildTimestamp(),
        buildMeta(),
        productBranding(),
        themeBoot(),
        sharedSource(),
    ],
    build: {
        target: BROWSER_TARGETS,
        rolldownOptions: { treeshake: stripConsoleLogs },
    },
    resolve: {
        alias: {
            '@': fileURLToPath(new URL('./src', import.meta.url)),
        },
        conditions: ['import', 'module', 'browser', 'default'],
    },
    server: {
        port: 5173,
        proxy: {
            // Covers HTTP and the WS endpoint `/<prefix>/websocket`.
            [`/${backend.prefix}`]: {
                target: backend.origin,
                changeOrigin: true,
                ws: true,
            },
        },
    },
    define: {
        __INTLIFY_JIT_COMPILATION__: true,
        __INTLIFY_DROP_MESSAGE_COMPILER__: false,
    },
})
