import { moduleInstalled } from './modules.js'
import { expect, type Api } from './support.js'
import type { Page } from '@playwright/test'

// Realistic answers for every data section of `/account`. The lenient fakes
// (`api.ignoreOtherRequests()`, `{ status: 'success' }` for anything) are not valid answers of
// these contracts: the security, sessions, sign-in methods and notification sections throw while
// rendering and end at a height of their own, which then shifts the sections below and races with
// the scroll the test checks. A test that needs another answer for one path registers it after
// `serveAccount`: Playwright runs the handler registered last first.

/**
 * How late the answers come when a test needs them after the router has scrolled: a fragment is
 * landed on at once, and the sections above it grow later. The router holds the target while they
 * do (Р5, 2026-12-06); answers that came in the frame of the landing were not always compensated
 * by Firefox's scroll anchoring before that (feature-state/feat-350/progress.md).
 */
export const ACCOUNT_DATA_DELAY_MS = 600

/**
 * A fragment landing on `/account` with the answers at once (0 ms: in the frame of the router's
 * scroll, where Firefox's scroll anchoring does not always compensate the sections growing above
 * the target) and late (`ACCOUNT_DATA_DELAY_MS`). The router holds the target either way.
 */
export const LANDINGS = [
    { when: 'data at once', delayMs: 0 },
    { when: `data ${String(ACCOUNT_DATA_DELAY_MS)} ms late`, delayMs: ACCOUNT_DATA_DELAY_MS },
]

/** One row of `GET /api/account/sessions`. */
export const sessionView = (id: string, current: boolean) => ({
    id,
    current,
    browser: 'Chrome',
    os: 'macOS',
    deviceType: 'desktop',
    userAgent: 'Mozilla/5.0',
    ip: '127.0.0.1',
    method: 'password',
    provider: null,
    signedInAt: '2026-12-03T13:35:00.000Z',
    lastSeenAt: '2026-12-03T13:35:00.000Z',
    online: true,
})

/**
 * The account sections' data: TOTP and a passkey, three sessions, a linked Google account, the
 * notification preference matrix. `delayMs`: how late every answer comes, on every visit.
 */
export const serveAccount = async (api: Api, options: { delayMs?: number } = {}): Promise<void> => {
    const late = options.delayMs === undefined ? {} : { delayMs: options.delayMs }
    await api.answer(
        'account/mfa',
        200,
        {
            status: 'success',
            totp: { enabled: true, createdAt: '2026-11-01T10:00:00.000Z' },
            passkeys: 1,
            recoveryCodesRemaining: 8,
            recoveryContact: true,
            stepUpProofs: ['totp'],
            recovery: null,
            staffFactor: null,
        },
        late,
    )
    await api.answer(
        'account/passkeys',
        200,
        {
            status: 'success',
            passkeys: [
                {
                    id: '1',
                    name: 'Laptop',
                    deviceType: 'multiDevice',
                    createdAt: '2026-11-01T10:00:00.000Z',
                    lastUsedAt: null,
                    backedUp: true,
                },
            ],
        },
        late,
    )
    await api.answer(
        'account/sessions',
        200,
        {
            status: 'success',
            current: sessionView('aaaaaaaaaaaaaaaaaaaaaa', true),
            items: [
                sessionView('bbbbbbbbbbbbbbbbbbbbbb', false),
                sessionView('cccccccccccccccccccccc', false),
            ],
            nextCursor: null,
        },
        late,
    )
    await api.answer(
        'auth/sign-in-methods',
        200,
        {
            status: 'success',
            hasPassword: true,
            methods: [
                {
                    id: '1',
                    provider: 'google',
                    name: 'jane@gmail.com',
                    linkedAt: '2026-11-01T10:00:00.000Z',
                },
            ],
        },
        late,
    )
    await api.answer(
        'notifications/preferences',
        200,
        {
            status: 'success',
            preferences: [
                { category: 'security', channel: 'push', enabled: true, locked: false },
                { category: 'security', channel: 'email', enabled: true, locked: true },
                { category: 'support', channel: 'push', enabled: true, locked: false },
            ],
        },
        late,
    )
}

/** Every section of `/account` shows the data of `serveAccount`. */
export const accountLoaded = async (page: Page): Promise<void> => {
    await expect(page.getByTestId('mfa-totp-state')).toBeVisible()
    await expect(page.locator('#security .passkey-list li')).toHaveCount(1)
    await expect(page.getByTestId('session-other')).toHaveCount(2)
    // The OAuth sign-in methods are a section of the `oauth` module.
    if (moduleInstalled('oauth')) await expect(page.locator('.sign-in-method')).toHaveCount(1)
    await expect(page.locator('#notifications .matrix')).toBeVisible()
}
