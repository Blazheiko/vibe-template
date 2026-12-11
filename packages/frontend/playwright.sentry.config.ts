import { defineConfig, devices } from '@playwright/test'

import { BASE_CONFIG } from './playwright.shared'

// Sentry Session Replay only records in a real browser, and it is off in every other
// build. The specs in e2e/sentry/ get a build with replay on and a DSN on the page's own
// origin; they answer the envelopes themselves (page.route) and read what the SDK sends.
const SENTRY_PORT = 4175
const SENTRY_ORIGIN = `http://localhost:${String(SENTRY_PORT)}`

/**
 * `test:e2e:sentry`: what Sentry Session Replay sends, against a build of its own. One browser:
 * the point is the SDK. Nightly in .github/workflows/e2e-extra.yml; part of the sentry module.
 */
export default defineConfig({
    ...BASE_CONFIG,
    testMatch: 'sentry/**/*.spec.ts',
    timeout: 60 * 1000,
    reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report/sentry' }]],
    outputDir: 'test-results/sentry',
    use: {
        ...BASE_CONFIG.use,
        ...devices['Desktop Chrome'],
        baseURL: SENTRY_ORIGIN,
    },
    webServer: {
        command:
            'pnpm exec vite build --outDir dist-e2e-sentry --emptyOutDir && ' +
            `pnpm exec vite preview --outDir dist-e2e-sentry --port ${String(SENTRY_PORT)} --strictPort`,
        port: SENTRY_PORT,
        env: {
            VITE_BASE_URL: SENTRY_ORIGIN,
            VITE_SENTRY_ENABLED: 'true',
            // No such project: the spec answers the envelope requests itself.
            VITE_SENTRY_DSN: `http://public@localhost:${String(SENTRY_PORT)}/1`,
            VITE_SENTRY_REPLAYS_SESSION_SAMPLE_RATE: '1',
            VITE_SENTRY_REPLAYS_ON_ERROR_SAMPLE_RATE: '0',
            VITE_SENTRY_TRACES_SAMPLE_RATE: '1',
            // `?e2e-mount-error` throws once during the first mount.
            VITE_E2E_SENTRY_MOUNT_ERROR: 'true',
        },
        reuseExistingServer: false,
        timeout: 180 * 1000,
    },
})
