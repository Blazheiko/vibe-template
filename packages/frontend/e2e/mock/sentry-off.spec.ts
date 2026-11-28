import { expect, test } from './support.js'

// feat-280: with Sentry off (this build has VITE_SENTRY_ENABLED=false) the SDK, a dynamic import
// behind utils/sentry-service.ts, is never loaded. The SDK leaves `__SENTRY__` on the global
// object once loaded; the cold-start budget (check-cold-start-budget.mjs) separately keeps it
// out of the static graph.

test('the Sentry SDK is not loaded when Sentry is off', async ({ page, api }) => {
    api.ignoreOtherRequests()
    api.setSession(null)
    await page.goto('/')
    await expect(page.getByRole('button', { name: 'Sign In' }).first()).toBeVisible()
    await page.locator('a.manifesto-link:visible').click()
    await expect(page.getByRole('heading', { level: 1, name: 'About' })).toBeVisible()

    expect(await page.evaluate("'__SENTRY__' in globalThis")).toBe(false)
})
