import type { Page } from '@playwright/test'

import { accountLoaded, serveAccount } from './account-fakes.js'
import { scrollTo, scrollY, wheel } from './scroll-helpers.js'
import { expect, openLogin, registerModal, sessionUser, test } from './support.js'

// An open modal keeps the page behind it still. The overlay is teleported to
// <body> (no page container under the wheel) and <html> gets `overflow: hidden` while a dialog is
// open; the position is the same after it closes. Runs in mock, mock-firefox and mock-webkit.

const USER = sessionUser({ id: '1', name: 'Jane', email: 'jane@example.com', role: 'user' })
const ADMIN = sessionUser({ id: '1', name: 'Admin', email: 'admin@example.test', role: 'admin' })

// A 1×1 PNG: the avatar editor opens on any image.
const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
)

const user = (id: number) => ({
    id: String(id),
    name: `User ${String(id)}`,
    email: `user-${String(id)}@example.test`,
    registeredAt: '2026-11-10T10:00:00.000Z',
    role: 'user',
    emailVerified: true,
})

/** The AI disclosure banner sits over the bottom of the page; accepted, it is not shown. */
const acceptAiDisclosure = (page: Page) =>
    page.addInitScript((id) => {
        localStorage.setItem(`ai_disclosure_accepted:${id}`, 'true')
    }, USER.id)

/** The inline `overflow` of <html>. */
const rootOverflow = (page: Page): Promise<string> =>
    page.evaluate<string>('document.documentElement.style.overflow')

/**
 * Lets a wheel play out: Firefox scrolls smoothly, so "nothing moved" is read after ~20 frames,
 * not right after the event.
 */
async function settle(page: Page): Promise<void> {
    await page.evaluate(
        'new Promise((resolve) => { let left = 20; const step = () => ' +
            '(--left > 0 ? requestAnimationFrame(step) : resolve()); requestAnimationFrame(step) })',
    )
}

/** Wheels down three times with the mouse at (x, y), then lets the scroll settle. */
async function wheelAt(page: Page, x: number, y: number): Promise<void> {
    await page.mouse.move(x, y)
    for (let event = 0; event < 3; event++) await wheel(page, 600)
    await settle(page)
}

/** Counts the changes of the style of <html> from now on (a lock that blinks is two). */
async function countRootStyleChanges(page: Page): Promise<void> {
    await page.evaluate(
        '(() => { window.__rootStyleChanges = 0; new MutationObserver((records) => { ' +
            'window.__rootStyleChanges += records.length }).observe(document.documentElement, ' +
            "{ attributes: true, attributeFilter: ['style'] }) })()",
    )
}
const rootStyleChanges = (page: Page): Promise<number> =>
    page.evaluate<number>('window.__rootStyleChanges')

test.describe('a modal keeps the page behind it still', () => {
    test.use({ locale: 'en-GB' })

    test('a page scrolled down: the wheel over the overlay does not move it, nor does closing', async ({
        page,
        api,
    }) => {
        await page.setViewportSize({ width: 1280, height: 800 })
        await acceptAiDisclosure(page)
        api.ignoreOtherRequests()
        api.setSession(USER)
        await serveAccount(api)
        await page.goto('/account')
        await accountLoaded(page)

        await scrollTo(page, 600)
        await expect.poll(() => scrollY(page)).toBeGreaterThan(0)
        const before = await scrollY(page)

        await page.locator('input[type="file"]').setInputFiles({
            name: 'avatar.png',
            mimeType: 'image/png',
            buffer: PNG,
        })
        const dialog = page.getByRole('dialog', { name: 'Edit Avatar' })
        await expect(dialog).toBeVisible()
        expect(await rootOverflow(page)).toBe('hidden')

        // Left of the panel: the overlay itself.
        await wheelAt(page, 20, 400)
        expect(await scrollY(page)).toBe(before)

        await page.keyboard.press('Escape')
        await expect(dialog).toHaveCount(0)
        expect(await rootOverflow(page)).toBe('')
        await settle(page)
        expect(await scrollY(page)).toBe(before)
    })

    test('sign-in replaced by registration: the lock holds through the switch', async ({
        page,
    }) => {
        await page.setViewportSize({ width: 375, height: 667 })
        const login = await openLogin(page)
        expect(await rootOverflow(page)).toBe('hidden')
        await countRootStyleChanges(page)

        await login.getByRole('link', { name: 'Register' }).click()
        const register = registerModal(page)
        await expect(register.locator('#register-identifier')).toBeVisible()
        await expect(login).toBeHidden()

        expect(await rootStyleChanges(page)).toBe(0)
        expect(await rootOverflow(page)).toBe('hidden')
        await wheelAt(page, 187, 20)
        expect(await scrollY(page)).toBe(0)

        await page.keyboard.press('Escape')
        await expect(register).toBeHidden()
        await expect.poll(() => rootOverflow(page)).toBe('')
    })

    test('/admin/users: the wheel over the user dialog does not scroll .admin-content', async ({
        page,
        api,
    }) => {
        // Short enough that .admin-content scrolls (the table card is at its minimum height).
        await page.setViewportSize({ width: 1280, height: 420 })
        api.setSession(ADMIN)
        api.ignoreOtherRequests()
        await api.answer('admin/users?*', 200, {
            status: 'success',
            items: Array.from({ length: 40 }, (_, index) => user(index + 1)),
            total: 40,
            nextCursor: null,
            hasMore: false,
        })
        await api.answer('admin/users-online/*', 200, {
            status: 'success',
            user: {
                ...user(1),
                phone: null,
                createdAt: '2026-11-10T10:00:00.000Z',
                appType: 'web',
                userAgent: null,
                isOnline: false,
                connections: [],
            },
        })
        await page.goto('/admin/users')
        const content = page.locator('.admin-content')
        const cell = page.getByRole('cell', { name: 'user-1@example.test', exact: true })
        await expect(cell).toBeVisible()
        const scrollTop = () => content.evaluate((element) => element.scrollTop)

        await cell.click()
        const dialog = page.getByRole('dialog', { name: 'User Details' })
        await expect(dialog).toBeVisible()
        // Midway (the click may have scrolled the row into view), so a wheel down could move it.
        const range = await content.evaluate(
            (element) => element.scrollHeight - element.clientHeight,
        )
        expect(range).toBeGreaterThan(40)
        const before = Math.round(range / 2)
        await content.evaluate((element, top) => {
            element.scrollTop = top
        }, before)
        expect(await scrollTop()).toBe(before)

        // Left of the panel: the overlay, over .admin-content.
        await wheelAt(page, 20, 300)
        expect(await scrollTop()).toBe(before)
        expect(await scrollY(page)).toBe(0)

        await page.keyboard.press('Escape')
        await expect(dialog).toHaveCount(0)
        expect(await scrollTop()).toBe(before)
    })
})
