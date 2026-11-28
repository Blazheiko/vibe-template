import { expect, test } from '@playwright/test'

import { collectEnvelopes } from './envelopes.js'

// feat-280 (T16): the SDK is a dynamic import now, and the app awaits it before it installs the
// router (main.ts), so the Vue router instrumentation sees the first navigation: its pageload
// span goes out named by the route (`About`), not by the address. Without that order the span
// is the browser's own (`auto.pageload.browser`, named by the URL).

// A segment span of Sentry 11: `{"name":…,"span_id":…, …,"attributes":{"sentry.origin":…`.
const VUE_PAGELOAD =
    /\{"name":"About","span_id":"[0-9a-f]+"[^{}]*"attributes":\{"sentry\.origin":\{"value":"auto\.pageload\.vue"/

test('the first navigation is traced as a pageload named by its route', async ({ page }) => {
    const bodies = await collectEnvelopes(page)

    await page.goto('/about?utm_source=e2e')
    await expect(page.getByRole('heading', { level: 1, name: 'About' })).toBeVisible()

    await expect
        .poll(() => bodies.some((body) => VUE_PAGELOAD.test(body)), { timeout: 20_000 })
        .toBe(true)
})
