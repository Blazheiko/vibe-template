import process from 'node:process'
import { defineConfig, devices } from '@playwright/test'

/**
 * CSP checks against the production build served by the backend (SERVE_STATIC=true),
 * not the Vite dev/preview server: only then are the response headers the real ones.
 * Run via `pnpm --filter frontend test:e2e:csp`, which builds once and then runs this
 * config twice, CSP_E2E_MODE=enforce and CSP_E2E_MODE=report-only. Both modes use the
 * same port because the bundle has its API origin (VITE_BASE_URL) baked in.
 * Requires PostgreSQL and Redis from packages/backend/.env.
 */
const PORT = 3000
// The CDN stub plays CDN_URL, the only media origin allowed by img-src.
const CDN_PORT = 3901
export const CDN_URL = `http://127.0.0.1:${CDN_PORT}/cdn`
const MODE = process.env['CSP_E2E_MODE'] === 'report-only' ? 'report-only' : 'enforce'

export default defineConfig({
    testDir: './e2e-csp',
    timeout: 30 * 1000,
    forbidOnly: !!process.env['CI'],
    workers: 1,
    // CI keeps an HTML report per mode for the artifact of a failed run (e2e-extra.yml).
    reporter: process.env['CI']
        ? [['list'], ['html', { open: 'never', outputFolder: `playwright-report/csp-${MODE}` }]]
        : 'list',
    outputDir: `test-results/csp-${MODE}`,
    use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://localhost:${PORT}`,
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
    },
    projects: [{ name: MODE }],
    webServer: [
        {
            command: 'node e2e-csp/cdn-stub.mjs',
            env: { CDN_STUB_PORT: String(CDN_PORT) },
            url: `${CDN_URL}/health.png`,
            reuseExistingServer: false,
        },
        {
            command: '../../scripts/prod-local.sh',
            env: {
                PROD_LOCAL_SKIP_BUILD: 'true',
                PORT: String(PORT),
                CSP_REPORT_ONLY: String(MODE === 'report-only'),
                CDN_URL,
            },
            url: `http://localhost:${PORT}/`,
            // Never reuse: a server started in the other mode would send the wrong header.
            reuseExistingServer: false,
            timeout: 60 * 1000,
        },
    ],
})
