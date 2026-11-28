import { fileURLToPath } from 'node:url'
import { mergeConfig, defineConfig, configDefaults } from 'vitest/config'
import viteConfig from './vite.config'

export default mergeConfig(
    viteConfig,
    defineConfig({
        test: {
            environment: 'jsdom',
            exclude: [
                ...configDefaults.exclude,
                'e2e/**',
                'e2e-csp/**',
                'e2e-security/**',
                'e2e-stale-build/**',
                'e2e-visual/**',
                'e2e-live/**',
            ],
            root: fileURLToPath(new URL('./', import.meta.url)),
        },
    }),
)
