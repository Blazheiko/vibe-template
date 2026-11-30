import { expect, test } from './support.js'
import type { Locator, Page } from '@playwright/test'

// feat-298 (stories 56–57): from 1024px the account sections are two columns (title and
// description | controls) next to a section navigation; on a phone one column, no navigation.

const USER = { id: '1', name: 'Jane', email: 'jane@example.com', role: 'user' }

const main = (page: Page): Locator => page.getByTestId('app-main')
const box = async (locator: Locator) => {
    const value = await locator.boundingBox()
    expect(value).not.toBeNull()
    return value!
}
const fitsWidth = (locator: Locator): Promise<boolean> =>
    locator.evaluate((element) => element.scrollWidth <= element.clientWidth)

test.describe('/account layout', () => {
    test.use({ locale: 'en-GB' })

    test.beforeEach(async ({ page, api }) => {
        await page.addInitScript((id) => {
            localStorage.setItem(`ai_disclosure_accepted:${id}`, 'true')
        }, USER.id)
        api.ignoreOtherRequests()
        api.setSession(USER)
    })

    for (const width of [1024, 1280]) {
        test(`two columns and a section navigation at ${String(width)}px`, async ({ page }) => {
            await page.setViewportSize({ width, height: 800 })
            await page.goto('/account')
            const nav = page.getByRole('navigation', { name: 'Account sections' })
            await expect(nav).toBeVisible()

            const section = page.locator('#password')
            const intro = await box(section.locator('.account-section__intro'))
            const card = await box(section.locator('.account-section__card'))
            expect(card.x).toBeGreaterThanOrEqual(intro.x + intro.width)
            expect(Math.abs(card.y - intro.y)).toBeLessThan(2)
            expect((await box(nav)).x + (await box(nav)).width).toBeLessThanOrEqual(intro.x)
            expect(await fitsWidth(main(page))).toBe(true)
        })
    }

    test('one column without the navigation on a phone', async ({ page }) => {
        await page.setViewportSize({ width: 375, height: 667 })
        await page.goto('/account')
        const section = page.locator('#password')
        await expect(section).toBeAttached()
        await expect(page.getByRole('navigation', { name: 'Account sections' })).toBeHidden()

        const intro = await box(section.locator('.account-section__intro'))
        const card = await box(section.locator('.account-section__card'))
        expect(card.y).toBeGreaterThanOrEqual(intro.y + intro.height)
        expect(Math.abs(card.x - intro.x)).toBeLessThan(2)
        expect(await fitsWidth(main(page))).toBe(true)
    })

    test('a navigation link scrolls to its section and keeps the fragment', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 800 })
        await page.goto('/account')
        const nav = page.getByRole('navigation', { name: 'Account sections' })
        await nav.getByRole('link', { name: 'Notification settings' }).click()

        await expect(page).toHaveURL(/\/account#notifications$/)
        const section = page.locator('#notifications')
        await expect(section).toBeInViewport()
        await expect(nav.getByRole('link', { name: 'Notification settings' })).toHaveAttribute(
            'aria-current',
            'location',
        )
        // The navigation stays in the window while the page scrolls.
        await expect(nav).toBeInViewport()
    })

    // Review fix: the link of the fragment already in the address scrolls to it again (a push of
    // the same address is a duplicated navigation, which scrolls nothing).
    test('the link of the current section scrolls to it again', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 800 })
        await page.goto('/account')
        const nav = page.getByRole('navigation', { name: 'Account sections' })
        const link = nav.getByRole('link', { name: 'Notification settings' })
        const section = page.locator('#notifications')
        await link.click()
        await expect(section).toBeInViewport()

        await main(page).evaluate((element) => {
            element.scrollTop = 0
        })
        await expect(section).not.toBeInViewport()
        await link.click()
        await expect(section).toBeInViewport()
        await expect(page).toHaveURL(/\/account#notifications$/)
    })
})
