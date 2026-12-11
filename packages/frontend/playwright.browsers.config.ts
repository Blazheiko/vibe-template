import { defineConfig, devices } from '@playwright/test'

import {
    APP_SERVER,
    BASE_CONFIG,
    FIREFOX_ONLY_SPECS,
    MOCK_PROJECT,
    MOCK_SERVER,
    OWN_BUILD_SPECS,
    SCROLL_SPECS,
    WEBKIT_ONLY_SPECS,
} from './playwright.shared'

/**
 * `test:e2e:browsers`: the specs of e2e/ in Firefox and WebKit (desktop and iPhone), the scroll
 * specs of e2e/mock/ in both engines and the install item of the PWA as each engine offers it.
 * Nightly in .github/workflows/e2e-extra.yml; `test:e2e` (playwright.config.ts) is Chromium only.
 */
export default defineConfig({
    ...BASE_CONFIG,
    reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report/browsers' }]],
    outputDir: 'test-results/browsers',

    projects: [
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

        // The mock specs where the engine matters, against the faked-API build.
        {
            name: 'mock-firefox',
            testMatch: [...SCROLL_SPECS, ...FIREFOX_ONLY_SPECS],
            timeout: MOCK_PROJECT.timeout,
            use: { ...devices['Desktop Firefox'], ...MOCK_PROJECT.use },
        },
        // No service worker in WebKit. Its registration fails on http://localhost
        // (SecurityError), and after that a second page.goto in the same test can leave the lazy
        // route chunk, CSS and service-worker.js without an answer: the page never renders (Linux
        // image, admin-tables x10: 15 of 50 failed with the worker, none without). No spec of
        // this project uses the worker.
        {
            name: 'mock-webkit',
            testMatch: [...SCROLL_SPECS, ...WEBKIT_ONLY_SPECS],
            timeout: MOCK_PROJECT.timeout,
            use: { ...devices['Desktop Safari'], ...MOCK_PROJECT.use, serviceWorkers: 'block' },
        },
    ],

    webServer: [APP_SERVER, MOCK_SERVER],
})
