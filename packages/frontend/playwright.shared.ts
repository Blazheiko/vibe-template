import process from 'node:process'
import { normalizeApiPrefix } from 'shared/api-prefix'
import type { PlaywrightTestConfig } from '@playwright/test'

/**
 * What the e2e configs share: playwright.config.ts (`test:e2e`, Chromium) and
 * playwright.browsers.config.ts (`test:e2e:browsers`, Firefox and WebKit, nightly) run the same
 * specs of e2e/ against the same two servers.
 */

// The auth specs in e2e/mock/ answer every request themselves (page.route) and need the phone
// steps of the auth modals, whatever packages/frontend/.env says. They get their own build of the
// SPA, with the flag forced and the API base pointing at the page's own origin (a cross-origin
// base from a developer's .env would make the browser enforce CORS on the faked answers).
// Its own port, its own output directory: the dev/preview server of the other projects is not
// touched.
export const MOCK_API_PREFIX = normalizeApiPrefix(process.env['API_PATH_PREFIX'])
export const MOCK_PORT = 4174
export const MOCK_ORIGIN = `http://localhost:${String(MOCK_PORT)}`

/**
 * Specs that run against a build of their own, not the dev/preview server: e2e/mock/ here,
 * e2e/sentry/ in playwright.sentry.config.ts. A directory that does not exist matches nothing.
 */
export const OWN_BUILD_SPECS = ['mock/**', 'sentry/**']

/**
 * The page scrolls in the window. What scrolls, what the header does and where a
 * history entry lands differ between engines, so these mock specs also run in Firefox and WebKit
 * (projects `mock-firefox`, `mock-webkit`). A file that does not exist yet matches nothing.
 */
export const SCROLL_SPECS = [
    'mock/page-scroll.spec.ts',
    'mock/app-header.spec.ts',
    'mock/account-layout.spec.ts',
    'mock/admin-tables.spec.ts',
    'mock/admin-staff-mfa.spec.ts',
    'mock/modal-scroll-lock.spec.ts',
    'mock/query-scroll.spec.ts',
    'mock/print.spec.ts',
]

/**
 * The install item of the PWA in the other two engines (their own browser through `test.use`):
 * out of the Chromium `mock` project, in `mock-firefox` / `mock-webkit`. Without the pwa module
 * the files are not there and match nothing.
 */
export const FIREFOX_ONLY_SPECS = ['mock/install-app-firefox.spec.ts']
export const WEBKIT_ONLY_SPECS = ['mock/install-app-webkit.spec.ts']

/** What the mock projects share: the faked-API build on its own port. */
export const MOCK_PROJECT = {
    // Everything is faked and local: a step that takes seconds is stuck, not slow.
    timeout: 15 * 1000,
    use: {
        baseURL: MOCK_ORIGIN,
        actionTimeout: 5 * 1000,
    },
}

/** The options both configs share; each adds its projects, reporter and output folders. */
export const BASE_CONFIG = {
    testDir: './e2e',
    timeout: 30 * 1000,
    expect: { timeout: 5000 },
    // Fail the build on CI if a test.only is left in the source code.
    forbidOnly: !!process.env['CI'],
    retries: process.env['CI'] ? 2 : 0,
    // One worker on CI; locally Playwright picks the count (the key stays unset).
    ...(process.env['CI'] ? { workers: 1 } : {}),
    use: {
        actionTimeout: 0,
        baseURL: process.env['CI'] ? 'http://localhost:4173' : 'http://localhost:5173',
        // Collect a trace when a failed test is retried.
        trace: 'on-first-retry',
        // Headless everywhere, so local runs open no windows; watch a run with `--headed` or `--ui`.
        headless: true,
    },
} satisfies PlaywrightTestConfig

/**
 * The app: the dev server locally (reused when one is running), the production build served by
 * `vite preview` on CI. The CI server builds the app itself, so a workflow needs only `shared`
 * built before the suite.
 */
export const APP_SERVER = {
    command: process.env['CI'] ? 'pnpm run build && pnpm run preview' : 'pnpm run dev',
    port: process.env['CI'] ? 4173 : 5173,
    reuseExistingServer: !process.env['CI'],
    timeout: 300 * 1000,
}

/**
 * The faked-API build of the mock projects. It is a second instance of this project beside
 * APP_SERVER (on CI both run `vite build` and `vite preview` at once), with its own outDir and
 * port, so it passes `--bypass-lock`: Vite refuses a second build or preview of the same root,
 * config and mode otherwise. APP_SERVER keeps the lock.
 */
export const MOCK_SERVER = {
    command:
        'pnpm exec vite build --bypass-lock --outDir dist-e2e-mock --emptyOutDir && ' +
        `pnpm exec vite preview --bypass-lock --outDir dist-e2e-mock --port ${String(MOCK_PORT)} --strictPort`,
    port: MOCK_PORT,
    env: {
        API_PATH_PREFIX: MOCK_API_PREFIX,
        VITE_BASE_URL: MOCK_ORIGIN,
        VITE_SENTRY_ENABLED: 'false',
        // The scroll fixture page `/__e2e/scroll` (e2e/mock/query-scroll.spec.ts).
        VITE_E2E_SCROLL_FIXTURE: 'true',
    },
    reuseExistingServer: false,
    timeout: 180 * 1000,
}
