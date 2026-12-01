import type { Page, Route } from '@playwright/test'

import { CSRF_TOKEN, expect, NO_PREFERENCES, openLogin, SIGNED_IN, test } from './support.js'

// feat-296 (Р6, Р13): the dashboard, where a sign-in ends, and the way the menu, the logo and
// Back lead to it.

const USER = { id: '1', name: 'Jane', email: 'jane@example.com', role: 'user' }
const ADMIN = { ...USER, name: 'Staff', role: 'admin' }

const header = (page: Page) => page.getByTestId('app-header')

const json = (route: Route, body: unknown) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })

/** The AI disclosure banner sits over the bottom of the page; accepted, it is not shown. */
const acceptAiDisclosure = (page: Page) =>
    page.addInitScript((id) => {
        localStorage.setItem(`ai_disclosure_accepted:${id}`, 'true')
    }, USER.id)

/**
 * Every change of the address the application makes with push or replace, in order
 * (`window.__navigations`). The router also rewrites the state of the current entry: that keeps
 * the address and is not counted. A string: the e2e tsconfig has no DOM lib.
 */
const recordNavigations = (page: Page) =>
    page.addInitScript(`
        const seen = []
        window.__navigations = seen
        for (const method of ['pushState', 'replaceState']) {
            const original = history[method].bind(history)
            history[method] = (state, unused, url) => {
                const next = url === undefined || url === null ? null : new URL(url, location.href)
                if (next !== null && next.href !== location.href) {
                    seen.push(next.pathname + next.search)
                }
                original(state, unused, url)
            }
        }
    `)
const navigations = (page: Page): Promise<string[]> => page.evaluate('window.__navigations')

test.describe('the dashboard', () => {
    test.use({ locale: 'en-GB', viewport: { width: 1280, height: 800 } })

    test.beforeEach(async ({ page }) => {
        await acceptAiDisclosure(page)
    })

    test('a form sign-in ends on the dashboard; Back from the account returns to it', async ({
        page,
        api,
    }) => {
        await api.answer('auth/login', 200, SIGNED_IN, {
            onRequest: () => {
                api.setSession(SIGNED_IN.user)
            },
        })
        api.ignoreOtherRequests()

        const modal = await openLogin(page)
        await modal.locator('#login-identifier').fill('jane@example.com')
        await modal.locator('#login-password').fill('correct-horse')
        await modal.getByRole('button', { name: 'Sign In' }).click()

        await page.waitForURL((url) => url.pathname === '/dashboard')
        await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dashboard')
        // The logo leads here: no Back on the dashboard.
        await expect(page.getByTestId('header-back')).toHaveCount(0)

        await page.getByTestId('dashboard-card-account').getByRole('link').click()
        await page.waitForURL((url) => url.pathname === '/account')
        await page.getByTestId('header-back').click()
        await page.waitForURL((url) => url.pathname === '/dashboard')
    })

    test('a form sign-in with a safe ?redirect= ends there, an unsafe one on the dashboard', async ({
        page,
        api,
    }) => {
        await api.answer('auth/login', 200, SIGNED_IN, {
            onRequest: () => {
                api.setSession(SIGNED_IN.user)
            },
        })
        api.ignoreOtherRequests()

        for (const [redirect, landing] of [
            ['/notifications', '/notifications'],
            ['//evil.example', '/dashboard'],
        ] as const) {
            api.setSession(null)
            await page.goto(`/login?redirect=${encodeURIComponent(redirect)}`)
            const modal = page.getByRole('dialog')
            await modal.locator('#login-identifier').fill('jane@example.com')
            await modal.locator('#login-password').fill('correct-horse')
            await modal.getByRole('button', { name: 'Sign In' }).click()
            await expect(page).toHaveURL((url) => url.pathname === landing)
        }
    })

    test('opened straight from outside, /account goes Back to the dashboard by replace', async ({
        page,
        api,
    }) => {
        api.ignoreOtherRequests()
        api.setSession(USER)
        await page.goto('/account')
        const length = await page.evaluate('history.length')
        await page.getByTestId('header-back').click()
        await page.waitForURL((url) => url.pathname === '/dashboard')
        expect(await page.evaluate('history.length')).toBe(length)
    })

    test('a valid session on /login goes on to the dashboard', async ({ page, api }) => {
        api.ignoreOtherRequests()
        api.setSession(USER)
        await page.goto('/login')
        await expect(page).toHaveURL(/\/dashboard$/)
    })

    // feat-306: the router opens the sign-in page for any spelling of it; so does this rule.
    for (const spelling of ['/login/', '/Login', '/REGISTER/']) {
        test(`a valid session on ${spelling} goes on to the dashboard`, async ({ page, api }) => {
            api.ignoreOtherRequests()
            api.setSession(USER)
            await page.goto(spelling)
            await expect(page).toHaveURL(/\/dashboard$/)
        })
    }

    test('the return of an OAuth sign-in opens the kept page in one navigation', async ({
        page,
        api,
    }) => {
        api.ignoreOtherRequests()
        api.setSession(USER)
        await recordNavigations(page)
        await page.addInitScript(() => {
            sessionStorage.setItem(
                'post-sign-in-target',
                JSON.stringify({ target: '/support', at: Date.now() }),
            )
        })

        await page.goto('/?oauth=success')

        await page.waitForURL((url) => url.pathname === '/support')
        await expect(page.getByText('How can we help?')).toBeVisible()
        // No stop on the dashboard or the account on the way, and nothing navigates after it.
        expect(await navigations(page)).toEqual(['/support'])
    })

    test('the return of an OAuth sign-in without a kept page opens the dashboard', async ({
        page,
        api,
    }) => {
        api.ignoreOtherRequests()
        api.setSession(USER)
        await recordNavigations(page)

        await page.goto('/?oauth=success')

        await page.waitForURL((url) => url.pathname === '/dashboard')
        await expect(page.getByTestId('dashboard')).toBeVisible()
        expect(await navigations(page)).toEqual(['/dashboard'])
    })

    test('the cards: the unread count, no admin card for a user, the email reminder', async ({
        page,
        api,
    }) => {
        await api.answer('notifications/unread-count', 200, { status: 'success', unreadCount: 3 })
        api.ignoreOtherRequests()
        api.setSession({ ...USER, emailVerified: false })
        await page.goto('/dashboard')

        await expect(page.getByTestId('dashboard-card-notifications')).toContainText('3 unread')
        await expect(page.getByTestId('dashboard-card-admin')).toHaveCount(0)
        await expect(page.getByTestId('dashboard-email-reminder')).toContainText(USER.email)

        await page.getByTestId('dashboard-card-support').click()
        await page.waitForURL((url) => url.pathname === '/support')
    })

    test('staff get the admin card with the pages of the role', async ({ page, api }) => {
        api.ignoreOtherRequests()
        api.setSession({ ...ADMIN, emailVerified: true })
        await page.goto('/dashboard')

        const admin = page.getByTestId('dashboard-card-admin')
        await expect(admin.getByRole('link')).toHaveText([
            'Knowledge Base',
            'Users',
            'User Online',
            'History Online',
            'Audit Log',
        ])
        await expect(page.getByTestId('dashboard-email-reminder')).toHaveCount(0)
    })

    test('the menu: Dashboard first, current on /dashboard, a click closes the menu', async ({
        page,
        api,
    }) => {
        api.ignoreOtherRequests()
        api.setSession(USER)
        await page.goto('/support')

        await page.getByRole('button', { name: 'Open menu' }).click()
        const dashboard = page.getByRole('button', { name: 'Dashboard' })
        await expect(dashboard).not.toHaveAttribute('aria-current', 'page')
        await dashboard.click()
        await page.waitForURL((url) => url.pathname === '/dashboard')
        await expect(page.getByRole('button', { name: 'Close menu' })).toHaveCount(0)

        await page.getByRole('button', { name: 'Open menu' }).click()
        await expect(page.getByRole('button', { name: 'Dashboard' })).toHaveAttribute(
            'aria-current',
            'page',
        )
    })

    test('the logo leads to the dashboard, from the admin area too', async ({ page, api }) => {
        api.ignoreOtherRequests()
        api.setSession(ADMIN)
        for (const path of ['/support', '/admin/users']) {
            await page.goto(path)
            await header(page).getByRole('link', { name: 'Home' }).click()
            await expect(page).toHaveURL(/\/dashboard$/)
        }
    })

    test('a recovery session opening the dashboard goes to the account page', async ({
        page,
        api,
    }) => {
        await page.route('**/api/main/init', (route) =>
            json(route, {
                status: 'ok',
                user: { ...USER, preferences: NO_PREFERENCES, revision: '0' },
                csrfToken: CSRF_TOKEN,
                recovery: { expiresAt: '2026-11-22T12:15:00.000Z', replaced: false },
            }),
        )
        await api.answer('account/mfa', 200, {
            status: 'success',
            totp: { enabled: true, createdAt: '2026-11-01T10:00:00.000Z' },
            passkeys: 0,
            recoveryCodesRemaining: 8,
            recoveryContact: true,
            stepUpProofs: [],
            recovery: { expiresAt: '2026-11-22T12:15:00.000Z', replaced: false },
            staffFactor: null,
        })
        api.ignoreOtherRequests()

        await page.goto('/dashboard')
        await page.waitForURL((url) => url.pathname === '/account')
        await expect(page.getByTestId('mfa-recovery')).toBeVisible()

        // No Dashboard item in the menu of a recovery session.
        await page.getByRole('button', { name: 'Open menu' }).click()
        await expect(page.getByRole('button', { name: 'My Account' })).toBeAttached()
        await expect(page.getByRole('button', { name: 'Dashboard' })).toHaveCount(0)
    })
})

// feat-303: the security card — the sessions, the authenticator app and the passkeys, read from
// the account API with a state of their own, and the links to the sections of the account page.

const sessionView = (id: string, current: boolean) => ({
    id,
    current,
    browser: 'Firefox',
    os: 'Linux',
    deviceType: 'desktop',
    userAgent: 'Mozilla/5.0',
    ip: '203.0.113.7',
    method: 'password',
    provider: null,
    signedInAt: '2026-11-20T10:00:00.000Z',
    lastSeenAt: '2026-11-29T10:00:00.000Z',
    online: false,
})

const SESSIONS = {
    status: 'success',
    current: sessionView('aaaaaaaaaaaaaaaaaaaaaa', true),
    others: [sessionView('bbbbbbbbbbbbbbbbbbbbbb', false)],
    nextCursor: null,
}

const MFA_STATUS = {
    status: 'success',
    totp: { enabled: true, createdAt: '2026-11-01T10:00:00.000Z' },
    passkeys: 1,
    recoveryCodesRemaining: 8,
    recoveryContact: true,
    stepUpProofs: ['totp'],
    recovery: null,
    staffFactor: null,
}

// feat-309: the card reads the passkeys from their own list, not from the MFA status.
const PASSKEYS = {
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
}

test.describe('the security card of the dashboard', () => {
    test.use({ locale: 'en-GB', viewport: { width: 1280, height: 800 } })

    test.beforeEach(async ({ page }) => {
        await acceptAiDisclosure(page)
    })

    test('shows the sessions and the factors; the sessions row opens /account#sessions', async ({
        page,
        api,
    }) => {
        await api.answer('account/sessions', 200, SESSIONS, { delayMs: 500 })
        await api.answer('account/mfa', 200, MFA_STATUS)
        await api.answer('account/passkeys', 200, PASSKEYS)
        api.ignoreOtherRequests()
        api.setSession(USER)
        await page.goto('/dashboard')

        const card = page.getByTestId('dashboard-card-security')
        await expect(card.getByRole('heading', { level: 2 })).toHaveText('Security')
        // Skeletons in a busy region until the sessions come; one status for the card (feat-306).
        await expect(card.locator('[aria-busy="true"]')).toHaveCount(1)
        await expect(card.getByRole('status')).toHaveCount(1)
        await expect(card.getByTestId('dashboard-security-sessions')).toContainText('2')
        await expect(card.locator('[aria-busy="true"]')).toHaveCount(0)
        // The region stays for the next announcement; only its text goes.
        await expect(card.getByRole('status')).toHaveText('')
        await expect(card.getByTestId('dashboard-security-totp')).toContainText('On')
        await expect(card.getByTestId('dashboard-security-passkeys')).toContainText('1')

        await card.getByTestId('dashboard-security-sessions').click()
        await page.waitForURL((url) => url.pathname === '/account' && url.hash === '#sessions')
        await expect(page.getByTestId('session-current')).toBeVisible()
        await expect(page.locator('#sessions')).toBeInViewport()
    })

    test('a failed request stays in the card, and a retry reads it again', async ({
        page,
        api,
    }) => {
        let failing = true
        await page.route('**/api/account/sessions', (route) =>
            failing
                ? route.fulfill({
                      status: 500,
                      contentType: 'application/json',
                      body: JSON.stringify({ status: 'error', message: 'Internal error' }),
                  })
                : json(route, SESSIONS),
        )
        await api.answer('account/mfa', 200, {
            ...MFA_STATUS,
            totp: { enabled: false, createdAt: null },
            passkeys: 0,
        })
        await api.answer('account/passkeys', 200, { status: 'success', passkeys: [] })
        api.ignoreOtherRequests()
        api.setSession(USER)
        await page.goto('/dashboard')

        const card = page.getByTestId('dashboard-card-security')
        const error = card.getByTestId('dashboard-security-sessions-error')
        await expect(error).toContainText('Could not load the sessions.')
        // The rest of the page and of the card is there.
        await expect(page.getByTestId('dashboard-card-account')).toBeVisible()
        await expect(card.getByTestId('dashboard-security-empty')).toContainText(
            'No second factor yet',
        )

        failing = false
        await error.getByRole('button', { name: 'Retry' }).click()
        await expect(card.getByTestId('dashboard-security-sessions')).toContainText('2')
        await expect(error).toHaveCount(0)
    })
})
