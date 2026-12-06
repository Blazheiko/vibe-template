import type { Locator, Page, Route } from '@playwright/test'

import { serveAccount } from './account-fakes.js'
import { scrollY } from './scroll-helpers.js'
import { CSRF_TOKEN, expect, NO_PREFERENCES, test } from './support.js'

// feat-295 (Р4, Р6, Р10, Р11): one header on every page but the sign-in page, its height the
// --header-height token, and where its Back button goes.

const USER = { id: '1', name: 'Jane', email: 'jane@example.com', role: 'user' }
const ADMIN = { ...USER, name: 'Staff', role: 'admin' }

const VIEWPORTS = [
    { width: 1280, height: 800, token: 56 },
    { width: 375, height: 667, token: 52 },
] as const

const header = (page: Page): Locator => page.getByTestId('app-header')
const main = (page: Page): Locator => page.getByTestId('app-main')

/** The token as the page computes it, in px. */
const headerToken = (page: Page): Promise<number> =>
    page.evaluate(`parseFloat(getComputedStyle(document.documentElement)
        .getPropertyValue('--header-height'))`)

/** The AI disclosure banner sits over the bottom of the page; accepted, it is not shown. */
const acceptAiDisclosure = (page: Page) =>
    page.addInitScript((id) => {
        localStorage.setItem(`ai_disclosure_accepted:${id}`, 'true')
    }, USER.id)

const json = (route: Route, body: unknown) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })

const PAGES = [
    { path: '/dashboard', who: 'user', session: USER, variant: 'app' },
    { path: '/account', who: 'user', session: USER, variant: 'app' },
    { path: '/support', who: 'user', session: USER, variant: 'app' },
    { path: '/notifications', who: 'user', session: USER, variant: 'app' },
    { path: '/admin/users', who: 'admin', session: ADMIN, variant: 'admin' },
    { path: '/terms', who: 'user', session: USER, variant: 'app' },
    { path: '/terms', who: 'anonymous', session: null, variant: 'public' },
    { path: '/verify-email', who: 'anonymous', session: null, variant: 'public' },
    { path: '/no-such-page', who: 'anonymous', session: null, variant: 'public' },
] as const

test.describe('the header height is the token', () => {
    test.use({ locale: 'en-GB' })

    for (const viewport of VIEWPORTS) {
        for (const { path, who, session, variant } of PAGES) {
            test(`${path} (${who}, ${String(viewport.width)}px): ${String(viewport.token)}px`, async ({
                page,
                api,
            }) => {
                await acceptAiDisclosure(page)
                await page.setViewportSize(viewport)
                api.ignoreOtherRequests()
                api.setSession(session)
                await serveAccount(api)
                await page.goto(path)

                await expect(header(page)).toBeVisible()
                await expect(header(page)).toHaveClass(new RegExp(`app-header--${variant}`))
                expect(await headerToken(page)).toBe(viewport.token)
                const box = await header(page).boundingBox()
                expect(box?.y).toBe(0)
                expect(box?.height).toBe(viewport.token)
            })
        }
    }

    for (const path of ['/', '/login']) {
        test(`${path}: no header`, async ({ page }) => {
            await page.goto(path)
            await expect(main(page)).toBeVisible()
            await expect(header(page)).toHaveCount(0)
        })
    }
})

test.describe('header variants', () => {
    test.use({ locale: 'en-GB' })

    test('admin: the title and the way out to the dashboard, no admin header of its own', async ({
        page,
        api,
    }) => {
        api.ignoreOtherRequests()
        api.setSession(ADMIN)
        await page.goto('/admin/users')
        await expect(header(page)).toContainText('Admin Panel')
        await expect(page.locator('.admin-header')).toHaveCount(0)
        await expect(page.getByTestId('header-back')).toHaveCount(0)

        await page.getByTestId('admin-exit').click()
        await page.waitForURL((url) => url.pathname === '/dashboard')
        await expect(header(page)).toHaveClass(/app-header--app/)
    })

    test('public: Home, without the menu, the bell and the connection status', async ({ page }) => {
        await page.goto('/terms')
        await expect(header(page)).toHaveClass(/app-header--public/)
        await expect(page.getByRole('button', { name: 'Open menu' })).toHaveCount(0)
        await expect(page.getByTestId('notification-bell')).toHaveCount(0)
        await expect(page.getByTestId('connection-status')).toHaveCount(0)

        await page.getByRole('button', { name: 'Home', exact: true }).click()
        await page.waitForURL((url) => url.pathname === '/')
    })

    test('a signed-in user: no connection status before the socket has opened (Р10)', async ({
        page,
        api,
    }) => {
        api.ignoreOtherRequests()
        api.setSession(USER)
        await serveAccount(api)
        await page.goto('/account')
        await expect(page.getByTestId('notification-bell')).toBeVisible()
        // The faked socket address refuses every connection: it never opened.
        await expect(header(page)).toHaveAttribute('data-socket', /connecting|closed/)
        await expect(page.getByTestId('connection-status')).toHaveCount(0)
    })

    test('a recovery session: no bell, no navigation, no connection status', async ({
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
        await serveAccount(api)
        await api.answer('account/passkeys', 200, { status: 'success', passkeys: [] })
        // The account page reads the recovery state again from the MFA status.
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
        await page.goto('/account')
        await expect(page.getByTestId('mfa-recovery')).toBeVisible()
        await expect(header(page)).toHaveClass(/app-header--app/)
        await expect(page.getByRole('button', { name: 'Open menu' })).toBeVisible()
        await expect(page.getByTestId('notification-bell')).toHaveCount(0)
        await expect(header(page).locator('.main-nav')).toHaveCount(0)
        await expect(page.getByTestId('connection-status')).toHaveCount(0)
        // feat-306: the account page is the only one it may open: no Back, the logo leads there.
        await expect(page.getByTestId('header-back')).toHaveCount(0)
        await expect(header(page).locator('.brand')).toHaveAttribute('href', '/account')
    })
})

test.describe('Back (Р6)', () => {
    test.use({ locale: 'en-GB', viewport: { width: 1280, height: 800 } })

    test.beforeEach(async ({ page, api }) => {
        await acceptAiDisclosure(page)
        api.ignoreOtherRequests()
        api.setSession(USER)
        await serveAccount(api)
    })

    test('opened straight from outside, /support goes to /dashboard by replace', async ({
        page,
    }) => {
        await page.goto('/support')
        const length = await page.evaluate('history.length')
        await page.getByTestId('header-back').click()
        await page.waitForURL((url) => url.pathname === '/dashboard')
        // Replaced, not pushed: the tab has as many entries as before.
        expect(await page.evaluate('history.length')).toBe(length)
    })

    test('the previous /login is skipped for whoever is signed in', async ({ page }) => {
        await page.goto('/login?redirect=%2Fsupport')
        // The sign-in page of a signed-in user goes on to its ?redirect= (App.vue).
        await page.waitForURL((url) => url.pathname === '/support')
        await expect(header(page)).toBeVisible()

        await page.getByTestId('header-back').click()
        await page.waitForURL((url) => url.pathname === '/dashboard')
        await expect(header(page)).toBeVisible()
    })

    test('/support → Back → the page it came from', async ({ page }) => {
        await page.goto('/account')
        await header(page).getByRole('link', { name: 'Support' }).click()
        await page.waitForURL((url) => url.pathname === '/support')
        await page.getByTestId('header-back').click()
        await expect(page).toHaveURL(/\/account$/)
    })

    test('/dashboard → /notifications → a notification → Back restores the position', async ({
        page,
        api,
    }) => {
        await page.setViewportSize({ width: 375, height: 667 })
        const item = (id: number) => ({
            id: String(id),
            kind: 'security.new_sign_in',
            category: 'security',
            params: { device: 'Firefox on Linux' },
            link: '/account#sessions',
            createdAt: new Date(Date.now() - 60_000).toISOString(),
            readAt: null,
        })
        const items = Array.from({ length: 20 }, (_, index) => item(100 - index))
        await page.route('**/api/notifications?**', (route) =>
            json(route, { status: 'success', items, next: null, unreadCount: 3 }),
        )
        await api.answer('notifications/unread-count', 200, { status: 'success', unreadCount: 3 })
        await api.answer('notifications/*/read', 200, {
            status: 'success',
            link: '/account#sessions',
            unreadCount: 2,
        })

        await page.goto('/dashboard')
        await page.getByTestId('dashboard-card-notifications').click()
        await page.waitForURL((url) => url.pathname === '/notifications')
        const target = page.getByTestId('notification-90')
        await target.evaluate((element) => {
            element.scrollIntoView({ block: 'center' })
        })
        const saved = await scrollY(page)
        expect(saved).toBeGreaterThan(100)

        await target.click()
        await page.waitForURL((url) => url.pathname === '/account' && url.hash === '#sessions')
        await page.getByTestId('header-back').click()
        await page.waitForURL((url) => url.pathname === '/notifications')
        await expect
            .poll(async () => Math.abs((await scrollY(page)) - saved))
            .toBeLessThanOrEqual(10)
    })
})
