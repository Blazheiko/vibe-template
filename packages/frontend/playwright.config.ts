import process from 'node:process'
import { defineConfig, devices } from '@playwright/test'

import {
    APP_SERVER,
    BASE_CONFIG,
    FIREFOX_ONLY_SPECS,
    MOCK_PROJECT,
    MOCK_SERVER,
    OWN_BUILD_SPECS,
    WEBKIT_ONLY_SPECS,
} from './playwright.shared'

/**
 * `test:e2e`: the specs of e2e/ in Chromium, the evidence of a UI change and the `e2e` job of
 * ci.yml. The other engines (`test:e2e:browsers`, playwright.browsers.config.ts) and Sentry
 * (`test:e2e:sentry`) run nightly in .github/workflows/e2e-extra.yml.
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
    ...BASE_CONFIG,
    reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'html',

    projects: [
        {
            name: 'chromium',
            testIgnore: OWN_BUILD_SPECS,
            use: {
                ...devices['Desktop Chrome'],
            },
        },
        // Auth UI states against faked API answers. Chromium: the point is what the modals do,
        // not how three engines render them. The specs that pick another engine themselves
        // (`test.use({ browserName })`) run in playwright.browsers.config.ts.
        {
            name: 'mock',
            testMatch: 'mock/**/*.spec.ts',
            testIgnore: [...FIREFOX_ONLY_SPECS, ...WEBKIT_ONLY_SPECS],
            timeout: MOCK_PROJECT.timeout,
            use: { ...devices['Desktop Chrome'], ...MOCK_PROJECT.use },
        },
    ],

    webServer: [APP_SERVER, MOCK_SERVER],
})
