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
            // feat-347: an unexpected console.error fails the test, in jsdom and in node specs.
            setupFiles: ['./src/__tests__/console-error-guard.ts'],
            // Applies only with --coverage (`test:coverage`, `make coverage`, CI quality job);
            // reporters stay in the CLI script. `include` puts every source file in the report,
            // loaded by a test or not (Vitest 4+ has no `coverage.all`).
            coverage: {
                provider: 'v8',
                include: ['src/**/*.{ts,vue}'],
                exclude: [
                    '**/*.{spec,test}.ts',
                    '**/__tests__/**',
                    'src/test-support/**',
                    '**/*.d.ts',
                ],
                // A ratchet 2–3 points below the 2026-12-03 baseline (feat-342). Enforced only by
                // the coverage run (CI on the release PR dev → main), not by `make check`.
                thresholds: { statements: 71, branches: 66, functions: 68, lines: 72 },
            },
        },
    }),
)
