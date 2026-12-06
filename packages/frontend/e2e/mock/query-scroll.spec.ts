import type { Page } from '@playwright/test'

import { expect, test } from './support.js'

import { anchorTop, scrollTo, scrollY, settle, topOf, userScrollTo } from './scroll-helpers.js'

// feat-350 (Р4, Р5): a change of the query alone keeps the window where it is; Back and Forward
// bring each entry's position back; a fragment lands below the sticky header. The page is the e2e
// fixture `/__e2e/scroll` (views/e2e/ScrollFixtureView.vue), built only into the mock build
// (VITE_E2E_SCROLL_FIXTURE). Its buttons sit in a fixed bar, so a click never scrolls the window.

const FIXTURE = '/__e2e/scroll'

/**
 * Opens the fixture and waits for the sticky header. The header is its own chunk (App.vue,
 * `defineAsyncComponent`) and can come after the page: inserted above a scrolled window, it moves
 * the content down by its height and scroll anchoring moves the window with it (Firefox read 456
 * for a window scrolled to 400, the 56 px header).
 */
const open = async (page: Page, url: string): Promise<void> => {
    await page.goto(url)
    await expect(page.getByTestId('scroll-fixture')).toBeVisible()
    await expect(page.getByTestId('app-header')).toBeVisible()
}

test.describe('query and fragment scrolling', () => {
    test.use({ locale: 'en-GB', viewport: { width: 1280, height: 720 } })

    test.beforeEach(async ({ page, api }) => {
        api.ignoreOtherRequests()
        await open(page, `${FIXTURE}?page=1`)
    })

    test('push ?page=2 keeps the position; Back and Forward bring each entry back', async ({
        page,
    }) => {
        await scrollTo(page, 400)
        await expect.poll(() => scrollY(page)).toBe(400)

        await page.getByTestId('push-page-2').click()
        await page.waitForURL(/\?page=2$/)
        await settle(page)
        expect(Math.abs((await scrollY(page)) - 400)).toBeLessThanOrEqual(10)

        await scrollTo(page, 900)
        await expect.poll(() => scrollY(page)).toBe(900)

        await page.goBack()
        await page.waitForURL(/\?page=1$/)
        await expect.poll(async () => Math.abs((await scrollY(page)) - 400)).toBeLessThanOrEqual(10)

        await page.goForward()
        await page.waitForURL(/\?page=2$/)
        await expect.poll(async () => Math.abs((await scrollY(page)) - 900)).toBeLessThanOrEqual(10)
    })

    test('replace ?page=3 keeps the position', async ({ page }) => {
        await scrollTo(page, 700)
        await expect.poll(() => scrollY(page)).toBe(700)

        await page.getByTestId('replace-page-3').click()
        await page.waitForURL(/\?page=3$/)
        await settle(page)
        expect(await scrollY(page)).toBe(700)
    })

    test('push #filters lands the section below the header', async ({ page }) => {
        await page.getByTestId('push-filters').click()
        await page.waitForURL(/#filters$/)
        const top = await anchorTop(page)
        await expect
            .poll(async () => Math.abs((await topOf(page, '#filters')) - top))
            .toBeLessThanOrEqual(2)
    })
})

test.describe('a fragment in the address', () => {
    test.use({ locale: 'en-GB', viewport: { width: 1280, height: 720 } })

    test.beforeEach(({ api }) => {
        api.ignoreOtherRequests()
    })

    // The query changes, the fragment stays: the router does not jump back to the fragment.
    test('only the query changes, the fragment stays: the position stays', async ({ page }) => {
        await open(page, `${FIXTURE}?sort=name#results`)
        const top = await anchorTop(page)
        await expect
            .poll(async () => Math.abs((await topOf(page, '#results')) - top))
            .toBeLessThanOrEqual(2)

        // The user's scroll: it ends the hold of the fragment landing (Р5).
        await userScrollTo(page, (await scrollY(page)) + 600)
        const scrolled = await scrollY(page)

        await page.getByTestId('push-sort-date').click()
        await page.waitForURL(/\?sort=date#results$/)
        await settle(page)
        expect(Math.abs((await scrollY(page)) - scrolled)).toBeLessThanOrEqual(2)
    })

    // Р5: `1abc` is an id, not a selector (`#1abc` is not a valid one).
    test('opening #1abc directly lands the section below the header', async ({ page }) => {
        await open(page, `${FIXTURE}#1abc`)
        await expect(page.getByTestId('section-1abc')).toBeInViewport()
        const top = await anchorTop(page)
        await expect
            .poll(async () => Math.abs((await topOf(page, '[id="1abc"]')) - top))
            .toBeLessThanOrEqual(2)
        expect(await scrollY(page)).toBeGreaterThan(0)
    })
})
