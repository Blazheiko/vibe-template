// feat-292 T6 probe (WebKit), on the final code: T0's probe with the dialog state read through
// role="dialog" (there is no <pwa-install> any more) and scenario S2. Usage as T0:
// PROBE=<this file> ../feat-292-t0/t0-series.sh <variant> <platform> <grep> <repeat>.
// Copied into packages/frontend/e2e/mock/ to run; kept as .mjs so the
// repository's `eslint .` checks it without type information. Every run appends one outcome line
// to PROBE_OUT and never fails, so a series counts categories instead of passing or failing.
//
// Hang signals are kept apart (plan T0):
//   response-timeout      page.evaluate did not answer in 5 s, but answered the retry in 15 s
//   thread-block          no answer in 5 s nor in 15 s, while a new page of the same context answers
//   browser-unresponsive  no answer, and the new page does not answer either (browser / Docker link)
//   timer-stop            page.evaluate answers, but the 100 ms heartbeat did not move in 3 s
// thread-block is a confirmed hang; timer-stop is a column of its own (timer throttling under
// load), and the two timeouts are unconfirmed.
import { appendFileSync } from 'node:fs'
import { devices } from '@playwright/test'
import { expect, openLogin, SIGNED_IN, test } from './support.js'

const OUT = process.env.PROBE_OUT ?? '/dev/null'
const VARIANT = process.env.PROBE_VARIANT ?? '?'
const PLATFORM = process.env.PROBE_PLATFORM ?? '?'

// Headless on both platforms, as in CI: a headed window in the background throttles timers.
test.use({ ...devices['Desktop Safari'], browserName: 'webkit', locale: 'en-GB', headless: true })
test.setTimeout(90_000)

const record = (outcome) =>
    appendFileSync(OUT, JSON.stringify({ variant: VARIANT, platform: PLATFORM, ...outcome }) + '\n')

const within = (promise, ms) =>
    Promise.race([
        promise.then((value) => ({ value })),
        new Promise((resolve) => setTimeout(() => resolve('timeout'), ms)),
    ])

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const beat = (page, ms) => within(page.evaluate('globalThis.__probeBeat ?? -1'), ms)

/** One health check; `null` when the page is healthy, otherwise the category. */
async function health(page) {
    const first = await beat(page, 5_000)
    if (first === 'timeout') {
        const retry = await beat(page, 15_000)
        if (retry !== 'timeout') return 'response-timeout'
        const probe = await within(
            page
                .context()
                .newPage()
                .then(async (other) => {
                    const answer = await other.evaluate('1 + 1')
                    await other.close()
                    return answer
                }),
            10_000,
        )
        return probe === 'timeout' ? 'browser-unresponsive' : 'thread-block'
    }
    await sleep(3_000)
    const second = await beat(page, 5_000)
    if (second === 'timeout') return 'response-timeout'
    return second.value > first.value ? null : 'timer-stop'
}

/** Ten seconds of observation: three checks of about 3.5 s each. */
async function observe(page) {
    for (let i = 0; i < 3; i += 1) {
        const problem = await health(page)
        if (problem !== null) return problem
    }
    return null
}

const selfOpen = (page) =>
    within(page.evaluate('document.querySelector(\'[role="dialog"]\') !== null'), 5_000).then(
        (answer) => answer !== 'timeout' && answer.value === true,
    )

async function heartbeat(page) {
    await page.addInitScript(() => {
        globalThis.__probeBeat = 0
        setInterval(() => {
            globalThis.__probeBeat += 1
        }, 100)
    })
}

async function menuShown(page) {
    return page
        .getByRole('button', { name: 'Open menu' })
        .waitFor({ state: 'visible', timeout: 10_000 })
        .then(
            () => true,
            () => false,
        )
}

async function finish(page, scenario) {
    const shown = await menuShown(page)
    const problem = await observe(page)
    if (problem !== null) return record({ scenario, category: problem })
    if (!shown) return record({ scenario, category: 'menu-timeout' })
    if (await selfOpen(page)) return record({ scenario, category: 'self-open' })
    record({ scenario, category: 'ok' })
}

const answerNotifications = async (api) => {
    await api.answer('notifications**', 200, {
        status: 'success',
        items: [],
        next: null,
        unreadCount: 0,
    })
    await api.answer('notifications/unread-count', 200, { status: 'success', unreadCount: 0 })
}

test('S1: /notifications with a ready session, no menu interaction', async ({ page, api }) => {
    api.ignoreOtherRequests()
    api.setSession(SIGNED_IN.user)
    await answerNotifications(api)
    await heartbeat(page)
    await page.goto('/notifications')
    await finish(page, 'S1')
})

test('S3: sign in through the form, then the client route to /notifications', async ({
    page,
    api,
}) => {
    api.ignoreOtherRequests()
    await api.answer('auth/login', 200, SIGNED_IN, {
        onRequest: () => {
            api.setSession(SIGNED_IN.user)
        },
    })
    await answerNotifications(api)
    await heartbeat(page)
    try {
        const modal = await openLogin(page)
        await modal.locator('#login-identifier').fill('jane@example.com')
        await modal.locator('#login-password').fill('correct-horse')
        await modal.getByRole('button', { name: 'Sign In' }).click()
        await expect(page).toHaveURL(/\/account$/, { timeout: 15_000 })
        await page.getByRole('button', { name: 'Notifications' }).first().click({ timeout: 10_000 })
        await page.getByTestId('notifications-all').click({ timeout: 10_000 })
        await expect(page).toHaveURL(/\/notifications$/, { timeout: 10_000 })
    } catch (error) {
        const problem = await health(page)
        if (problem !== null) return record({ scenario: 'S3', category: problem })
        return record({
            scenario: 'S3',
            category: 'flow-fail',
            detail: String(error).split('\n')[0].slice(0, 160),
        })
    }
    await finish(page, 'S3')
})

test('S2: menu, Install App, the dialog, close it, the menu again', async ({ page, api }) => {
    api.ignoreOtherRequests()
    api.setSession(SIGNED_IN.user)
    await answerNotifications(api)
    await heartbeat(page)
    await page.goto('/notifications')
    const step = { name: 'menu' }
    try {
        const menu = page.getByRole('button', { name: 'Open menu' })
        await menu.click({ timeout: 10_000 })
        step.name = 'item'
        await page.getByRole('button', { name: 'Install App' }).click({ timeout: 5_000 })
        step.name = 'dialog'
        const dialog = page.getByRole('dialog', { name: /^Install / })
        await expect(dialog).toBeVisible({ timeout: 5_000 })
        step.name = 'close'
        // Every other run closes by Escape, the rest by the button.
        if (test.info().repeatEachIndex % 2 === 0) {
            await dialog.getByRole('button', { name: 'Got it' }).click({ timeout: 5_000 })
        } else {
            await page.keyboard.press('Escape')
        }
        await expect(dialog).toHaveCount(0, { timeout: 5_000 })
        step.name = 'menu-again'
        await page.getByRole('button', { name: 'Open menu' }).click({ timeout: 5_000 })
        await expect(page.getByRole('button', { name: 'Navigation' })).toBeVisible({
            timeout: 5_000,
        })
    } catch (error) {
        const problem = await health(page)
        return record({
            scenario: 'S2',
            category: problem ?? 's2-fail',
            detail: `${step.name}: ${String(error).split('\n')[0].slice(0, 140)}`,
        })
    }
    const problem = await observe(page)
    record({ scenario: 'S2', category: problem ?? 'ok' })
})
