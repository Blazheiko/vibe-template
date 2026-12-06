import process from 'node:process'
import { defineConfig, devices } from '@playwright/test'

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
// require('dotenv').config();

/**
 * See https://playwright.dev/docs/test-configuration.
 */
// The auth specs in e2e/mock/ answer every request themselves (page.route) and need the phone
// steps of the auth modals, whatever packages/frontend/.env says. They get their own build of the
// SPA, with the flag forced and the API base pointing at the page's own origin (a cross-origin
// base from a developer's .env would make the browser enforce CORS on the faked answers).
// Its own port, its own output directory: the dev/preview server of the other projects is not
// touched.
const MOCK_PORT = 4174
const MOCK_ORIGIN = `http://localhost:${String(MOCK_PORT)}`

// feat-205: Sentry Session Replay only records in a real browser, and it is off in every other
// build. The specs in e2e/sentry/ get a build with replay on and a DSN on the page's own
// origin; they answer the envelopes themselves (page.route) and read what the SDK sends.
const SENTRY_PORT = 4175
const SENTRY_ORIGIN = `http://localhost:${String(SENTRY_PORT)}`

/** Specs that run against a build of their own, not the dev/preview server. */
const OWN_BUILD_SPECS = ['mock/**', 'sentry/**']

/**
 * feat-350: the page scrolls in the window. What scrolls, what the header does and where a
 * history entry lands differ between engines, so these mock specs also run in Firefox and WebKit
 * (projects `mock-firefox`, `mock-webkit`). A file that does not exist yet matches nothing.
 */
const SCROLL_SPECS = [
    'mock/page-scroll.spec.ts',
    'mock/app-header.spec.ts',
    'mock/account-layout.spec.ts',
    'mock/admin-tables.spec.ts',
    'mock/admin-staff-mfa.spec.ts',
    'mock/modal-scroll-lock.spec.ts',
    'mock/query-scroll.spec.ts',
    'mock/print.spec.ts',
]

/** What the three mock projects share: the faked-API build on its own port. */
const MOCK_PROJECT = {
    // Everything is faked and local: a step that takes seconds is stuck, not slow.
    timeout: 15 * 1000,
    use: {
        baseURL: MOCK_ORIGIN,
        actionTimeout: 5 * 1000,
    },
}

export default defineConfig({
    testDir: './e2e',
    /* Maximum time one test can run for. */
    timeout: 30 * 1000,
    expect: {
        /**
         * Maximum time expect() should wait for the condition to be met.
         * For example in `await expect(locator).toHaveText();`
         */
        timeout: 5000,
    },
    /* Fail the build on CI if you accidentally left test.only in the source code. */
    forbidOnly: !!process.env.CI,
    /* Retry on CI only */
    retries: process.env.CI ? 2 : 0,
    /* Opt out of parallel tests on CI. */
    workers: process.env.CI ? 1 : undefined,
    /* Reporter to use. See https://playwright.dev/docs/test-reporters */
    reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'html',
    /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
    use: {
        /* Maximum time each action such as `click()` can take. Defaults to 0 (no limit). */
        actionTimeout: 0,
        /* Base URL to use in actions like `await page.goto('/')`. */
        baseURL: process.env.CI ? 'http://localhost:4173' : 'http://localhost:5173',

        /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
        trace: 'on-first-retry',

        /* Headless everywhere, so local runs open no windows; watch a run with `--headed` or `--ui`. */
        headless: true,
    },

    /* Configure projects for major browsers */
    projects: [
        {
            name: 'chromium',
            testIgnore: OWN_BUILD_SPECS,
            use: {
                ...devices['Desktop Chrome'],
            },
        },
        {
            name: 'firefox',
            testIgnore: OWN_BUILD_SPECS,
            use: {
                ...devices['Desktop Firefox'],
            },
        },
        {
            name: 'webkit',
            testIgnore: OWN_BUILD_SPECS,
            use: {
                ...devices['Desktop Safari'],
            },
        },

        {
            name: 'Mobile Safari',
            testIgnore: OWN_BUILD_SPECS,
            use: {
                ...devices['iPhone 12'],
            },
        },

        // Auth UI states against faked API answers (feat-069, G2). Chromium: the point is what
        // the modals do, not how three engines render them. The scroll specs are the exception.
        {
            name: 'mock',
            testMatch: 'mock/**/*.spec.ts',
            timeout: MOCK_PROJECT.timeout,
            use: { ...devices['Desktop Chrome'], ...MOCK_PROJECT.use },
        },
        // The scroll specs in the other two engines (feat-350), against the same build and port.
        {
            name: 'mock-firefox',
            testMatch: SCROLL_SPECS,
            timeout: MOCK_PROJECT.timeout,
            use: { ...devices['Desktop Firefox'], ...MOCK_PROJECT.use },
        },
        // feat-356: no service worker in WebKit. Its registration fails on http://localhost
        // (SecurityError), and after that a second page.goto in the same test can leave the lazy
        // route chunk, CSS and service-worker.js without an answer: the page never renders (Linux
        // image, admin-tables x10: 15 of 50 failed with the worker, none without). No scroll spec
        // uses the worker.
        {
            name: 'mock-webkit',
            testMatch: SCROLL_SPECS,
            timeout: MOCK_PROJECT.timeout,
            use: { ...devices['Desktop Safari'], ...MOCK_PROJECT.use, serviceWorkers: 'block' },
        },

        // What Sentry Session Replay sends (feat-205). One browser: the point is the SDK.
        {
            name: 'sentry',
            testMatch: 'sentry/**/*.spec.ts',
            timeout: 60 * 1000,
            use: {
                ...devices['Desktop Chrome'],
                baseURL: SENTRY_ORIGIN,
            },
        },

        /* Test against branded browsers. */
        // {
        //   name: 'Microsoft Edge',
        //   use: {
        //     channel: 'msedge',
        //   },
        // },
        // {
        //   name: 'Google Chrome',
        //   use: {
        //     channel: 'chrome',
        //   },
        // },
    ],

    /* Folder for test artifacts such as screenshots, videos, traces, etc. */
    // outputDir: 'test-results/',

    /* Run your local dev server before starting the tests */
    webServer: [
        {
            /**
             * Use the dev server by default for faster feedback loop.
             * Use the preview server on CI for more realistic testing.
             * Playwright will re-use the local server if there is already a dev-server running.
             */
            command: process.env.CI ? 'pnpm run preview' : 'pnpm run dev',
            port: process.env.CI ? 4173 : 5173,
            reuseExistingServer: !process.env.CI,
        },
        {
            command:
                'pnpm exec vite build --outDir dist-e2e-mock --emptyOutDir && ' +
                `pnpm exec vite preview --outDir dist-e2e-mock --port ${String(MOCK_PORT)} --strictPort`,
            port: MOCK_PORT,
            env: {
                VITE_BASE_URL: MOCK_ORIGIN,
                VITE_SENTRY_ENABLED: 'false',
                // feat-350: the scroll fixture page `/__e2e/scroll` (e2e/mock/query-scroll.spec.ts).
                VITE_E2E_SCROLL_FIXTURE: 'true',
            },
            reuseExistingServer: false,
            timeout: 180 * 1000,
        },
        {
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
                // feat-280: `?e2e-mount-error` throws once during the first mount.
                VITE_E2E_SENTRY_MOUNT_ERROR: 'true',
            },
            reuseExistingServer: false,
            timeout: 180 * 1000,
        },
    ],
})
