import { expect, sessionUser, test } from './support.js'
import type { Locator, Page } from '@playwright/test'

import { accountLoaded, LANDINGS, serveAccount } from './account-fakes.js'
import { accountSection } from './locators.js'
import { anchorTop, topOf, userScrollTo } from './scroll-helpers.js'

// feat-298 (stories 56–57): from 1024px the page is two columns (section navigation |
// sections); on a phone one column, no navigation. Inside a section the title and
// description sit above the card on every width.

const USER = sessionUser({ id: '1', name: 'Jane', email: 'jane@example.com', role: 'user' })
const LONG_USER_AGENT =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) ' +
    'Chrome/158.0.0.0 Safari/537.36'

const box = async (locator: Locator) => {
    const value = await locator.boundingBox()
    expect(value).not.toBeNull()
    return value!
}
/** The window scrolls, so the page fits when the document does not overflow it. */
/** Polls until the top of `locator` is within 2px of `top`. */
const expectTopAt = async (locator: Locator, top: number): Promise<void> => {
    await expect.poll(async () => Math.abs((await topOf(locator)) - top)).toBeLessThanOrEqual(2)
}
const fitsWidth = (page: Page): Promise<boolean> =>
    page.evaluate<boolean>(
        'document.documentElement.scrollWidth <= document.documentElement.clientWidth',
    )

test.describe('/account layout', () => {
    test.use({ locale: 'en-GB' })

    test.beforeEach(async ({ page, api }) => {
        await page.addInitScript((id) => {
            localStorage.setItem(`ai_disclosure_accepted:${id}`, 'true')
        }, USER.id)
        api.ignoreOtherRequests()
        api.setSession(USER)
        await serveAccount(api)
    })

    for (const width of [1024, 1280]) {
        test(`a section navigation and the description above the card at ${String(width)}px`, async ({
            page,
        }) => {
            await page.setViewportSize({ width, height: 800 })
            await page.goto('/account')
            const nav = page.getByRole('navigation', { name: 'Account sections' })
            await expect(nav).toBeVisible()

            const section = accountSection(page, 'Security')
            const intro = await box(section.locator('.account-section__intro'))
            const card = await box(section.locator('.account-section__card'))
            expect(card.y).toBeGreaterThanOrEqual(intro.y + intro.height)
            expect(Math.abs(card.x - intro.x)).toBeLessThan(2)
            const navBox = await box(nav)
            expect(navBox.x + navBox.width).toBeLessThanOrEqual(card.x)
            expect(await fitsWidth(page)).toBe(true)
        })
    }

    test('one column without the navigation on a phone', async ({ page }) => {
        await page.setViewportSize({ width: 375, height: 667 })
        await page.goto('/account')
        const section = accountSection(page, 'Security')
        await expect(section).toBeAttached()
        await expect(page.getByRole('navigation', { name: 'Account sections' })).toBeHidden()

        const intro = await box(section.locator('.account-section__intro'))
        const card = await box(section.locator('.account-section__card'))
        expect(card.y).toBeGreaterThanOrEqual(intro.y + intro.height)
        expect(Math.abs(card.x - intro.x)).toBeLessThan(2)
        expect(await fitsWidth(page)).toBe(true)
    })

    // The user-agent line does not wrap; a long one stretched the sessions list past
    // its card below ~820px. It is cut with an ellipsis instead.
    for (const width of [375, 800]) {
        test(`a long user agent stays inside the sessions card at ${String(width)}px`, async ({
            page,
            api,
        }) => {
            const session = (id: string, current: boolean) => ({
                id,
                current,
                browser: 'Chrome',
                os: 'macOS',
                deviceType: 'desktop',
                userAgent: LONG_USER_AGENT,
                ip: '127.0.0.1',
                method: 'password',
                provider: null,
                signedInAt: '2026-12-03T13:35:00.000Z',
                lastSeenAt: '2026-12-03T13:35:00.000Z',
                online: true,
            })
            await api.answer('account/sessions', 200, {
                status: 'success',
                current: session('aaaaaaaaaaaaaaaaaaaaaa', true),
                items: [session('bbbbbbbbbbbbbbbbbbbbbb', false)],
                nextCursor: null,
            })
            await page.setViewportSize({ width, height: 900 })
            await page.goto('/account')

            const section = accountSection(page, 'Active sessions')
            const cards = section.locator('.session-card')
            await expect(cards).toHaveCount(2)
            const container = await box(section.locator('.account-section__card'))
            for (const card of await cards.all()) {
                const value = await box(card)
                expect(value.x + value.width).toBeLessThanOrEqual(container.x + container.width)
            }
            expect(await fitsWidth(page)).toBe(true)
        })
    }

    test('a navigation link scrolls to its section and keeps the fragment', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 800 })
        await page.goto('/account')
        await accountLoaded(page)
        const nav = page.getByRole('navigation', { name: 'Account sections' })
        await nav.getByRole('link', { name: 'Notification settings' }).click()

        await expect(page).toHaveURL(/\/account#notifications$/)
        const section = accountSection(page, 'Notification settings')
        await expect(section).toBeInViewport()
        await expect(nav.getByRole('link', { name: 'Notification settings' })).toHaveAttribute(
            'aria-current',
            'location',
        )
        // The navigation stays in the window while the page scrolls, pinned under the header
        // (feat-350, Р5: `--app-header-offset + --space-4`).
        await expect(nav).toBeInViewport()
        await expectTopAt(
            page.getByRole('navigation', { name: 'Account sections' }),
            await anchorTop(page),
        )
    })

    // Review fix: the link of the fragment already in the address scrolls to it again (a push of
    // the same address is a duplicated navigation, which scrolls nothing). It lands
    // where the address itself lands, the section's top under the header, and stays there while
    // the sections above grow with their data: at once (the frame of the landing) or late.
    for (const { when, delayMs } of LANDINGS) {
        test(`the link of the current section scrolls to it again (${when})`, async ({
            page,
            api,
        }) => {
            await page.setViewportSize({ width: 1280, height: 800 })
            await serveAccount(api, { delayMs })
            await page.goto('/account#sessions')
            const nav = page.getByRole('navigation', { name: 'Account sections' })
            const link = nav.getByRole('link', { name: 'Active sessions' })
            const section = accountSection(page, 'Active sessions')
            await expect(section).toBeInViewport()
            const top = await anchorTop(page)
            await expectTopAt(section, top)
            await accountLoaded(page)
            await expectTopAt(section, top)

            // The user's scroll: it ends the hold of the landing.
            await userScrollTo(page, 0)
            await expect(section).not.toBeInViewport()
            await link.click()
            await expect(section).toBeInViewport()
            await expectTopAt(section, top)
            await expect(page).toHaveURL(/\/account#sessions$/)
        })
    }
})
