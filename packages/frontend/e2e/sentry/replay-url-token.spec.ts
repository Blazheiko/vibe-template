import { expect, test, type Page } from '@playwright/test'

import { collectEnvelopes } from './envelopes.js'

// feat-205 (security review 2026-11-12, L-17): what Sentry Session Replay sends about a page
// opened from a mailed link. The replay records the address of the page in events of the DOM
// recorder, which no hook of the SDK lets the application rewrite, so masking alone
// does not keep a `?token=` out of it. The token is taken out of the address before Sentry
// starts (utils/one-time-url-token.ts); this reads the real envelopes of the real SDK.
//
// The build has replay on and a DSN on the page's own origin (playwright.config.ts, project
// `sentry`); the envelopes are answered here.

const TOKEN = 'canary-reset-token-9d2e'

/** The envelopes sent once the first replay segment is out. */
const replaySent = async (page: Page, bodies: string[]): Promise<string> => {
    // A segment goes out after the minimum replay duration; leaving the page flushes it.
    // A fixed wait on purpose: the SDK holds a segment back for its minimum duration (5 s),
    // and nothing on the page says when that has passed.
    // eslint-disable-next-line playwright/no-wait-for-timeout -- the SDK holds a segment for 5 s with no signal
    await page.waitForTimeout(6000)
    // As a string: the e2e TypeScript project has no DOM types.
    await page.evaluate(
        "document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('blur'))",
    )
    await expect
        .poll(() => bodies.some((body) => body.includes('replay_event')), { timeout: 20_000 })
        .toBe(true)
    return bodies.join('\n')
}

test('a replay of a page opened from a mailed link carries no token', async ({ page }) => {
    const bodies = await collectEnvelopes(page)

    await page.goto(`/reset-password?token=${TOKEN}&lang=uk`)

    // The token left the address at once; the other parameters stay.
    await expect(page).toHaveURL(/\/reset-password\?lang=uk$/)
    const sent = await replaySent(page, bodies)
    // The replay is about this page and has nothing of the token, in any envelope.
    expect(sent).toContain('reset-password')
    expect(sent).not.toContain(TOKEN)
    // The page still has its token: the form is shown, not "invalid link".
    await expect(page.locator('#reset-password')).toBeVisible()
})

// Vue Router opens the page for these spellings of its path too. The token was taken
// out only for the exact spelling, so for these it stayed in the address, the form worked (the
// page read the query), and the token was in the replay.
for (const [name, path] of [
    ['a trailing slash', '/reset-password/'],
    ['another case', '/Reset-Password'],
    ['another case and a trailing slash', '/RESET-PASSWORD/'],
] as const) {
    test(`a replay of the page opened with ${name} in its path carries no token`, async ({
        page,
    }) => {
        const bodies = await collectEnvelopes(page)

        await page.goto(`${path}?token=${TOKEN}&lang=uk`)

        await expect(page.locator('#reset-password')).toBeVisible()
        expect(page.url()).not.toContain(TOKEN)
        expect(page.url()).toContain('lang=uk')
        const sent = await replaySent(page, bodies)
        expect(sent).toContain('replay_event')
        expect(sent).not.toContain(TOKEN)
    })
}

// The router does not open the page for a percent-encoded spelling of the path (the visitor
// gets "not found"), but the address is still that of a mailed link, and its token leaves it.
test('a percent-encoded spelling of the path keeps no token in the address or the replay', async ({
    page,
}) => {
    const bodies = await collectEnvelopes(page)

    await page.goto(`/reset%2Dpassword?token=${TOKEN}&lang=uk`)

    await expect.poll(() => page.url()).not.toContain(TOKEN)
    const sent = await replaySent(page, bodies)
    expect(sent).toContain('replay_event')
    expect(sent).not.toContain(TOKEN)
})

test('the page keeps the token over a reload', async ({ page }) => {
    await collectEnvelopes(page)
    await page.goto(`/reset-password?token=${TOKEN}`)
    await expect(page.locator('#reset-password')).toBeVisible()

    await page.reload()

    await expect(page).toHaveURL(/\/reset-password$/)
    await expect(page.locator('#reset-password')).toBeVisible()
})

// The control for the first test: a token left in the address is in the replay, masking hooks
// or not. If this stops being true, the SDK changed and the first test proves less.
test('control: a token left in the address of another page reaches the replay', async ({
    page,
}) => {
    const bodies = await collectEnvelopes(page)

    await page.goto(`/privacy-policy?token=${TOKEN}`)

    const sent = await replaySent(page, bodies)
    expect(sent).toContain(TOKEN)
})
