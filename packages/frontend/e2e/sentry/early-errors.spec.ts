import { expect, test } from '@playwright/test'

import { collectEnvelopes } from './envelopes.js'

// feat-280 (T16): the SDK is a dynamic import now, and the app awaits it before mounting. An
// error thrown during the first mount must still reach Sentry. The build throws one in the
// root component when the page has `?e2e-mount-error` (utils/e2e-mount-error.ts).

const MESSAGE = 'feat-280 e2e: an error during the first mount'

test('an error of the first mount reaches Sentry', async ({ page }) => {
    const bodies = await collectEnvelopes(page)

    await page.goto('/?e2e-mount-error')

    await expect
        .poll(() => bodies.find((body) => body.includes(MESSAGE)), { timeout: 20_000 })
        .toBeDefined()
    const event = bodies.find((body) => body.includes(MESSAGE)) ?? ''
    expect(event).toContain('"type":"event"')
    // The app mounted anyway.
    await expect(page.getByRole('button', { name: 'Sign In' }).first()).toBeVisible()
})
