import type { Locator, Page } from '@playwright/test'

import { accountLoaded, serveAccount } from './account-fakes.js'
import { expect, sessionUser, test, type Api } from './support.js'
import { accountSection, appHeader } from './locators.js'

// A long page prints to its end. The header and the floating banners are not
// printed; nothing between the page's last part and the document clips it to a window-high box,
// so the printed document holds it. The admin area (an ownScroll page) prints its whole table.

const USER = sessionUser({ id: '1', name: 'Jane', email: 'jane@example.com', role: 'user' })
const ADMIN = sessionUser({ id: '1', name: 'Admin', email: 'admin@example.test', role: 'admin' })

const user = (id: number) => ({
    id: String(id),
    name: `User ${String(id)}`,
    email: `user-${String(id)}@example.test`,
    registeredAt: '2026-11-10T10:00:00.000Z',
    role: 'user',
    emailVerified: true,
})

async function serveUsers(api: Api): Promise<void> {
    api.setSession(ADMIN)
    api.ignoreOtherRequests()
    await api.answer('admin/users?*', 200, {
        status: 'success',
        items: Array.from({ length: 40 }, (_, index) => user(index + 1)),
        total: 40,
        nextCursor: null,
    })
}

/**
 * The ancestors of the element (itself included, up to `<html>`) whose `overflow` is not
 * `visible` and which are shorter than their content, i.e. clip it: none may be left in print.
 */
const clippingAncestors = (target: Locator): Promise<string[]> =>
    target.evaluate((element) => {
        const view = globalThis as unknown as {
            getComputedStyle: (node: unknown) => { overflowX: string; overflowY: string }
        }
        const clipping: string[] = []
        for (let node = element.parentElement; node !== null; node = node.parentElement) {
            const style = view.getComputedStyle(node)
            const visible = style.overflowY === 'visible' && style.overflowX === 'visible'
            if (!visible && node.scrollHeight - node.clientHeight > 1) {
                clipping.push(`${node.tagName.toLowerCase()}.${node.className}`)
            }
        }
        return clipping
    })

/** The size of the element and whether it lies within the document's height. */
const placeInDocument = (target: Locator) =>
    target.evaluate((element) => {
        const doc = (
            globalThis as unknown as {
                document: { scrollingElement: { scrollHeight: number; scrollTop: number } }
            }
        ).document
        const rect = element.getBoundingClientRect() as {
            width: number
            height: number
            bottom: number
        }
        const scroller = doc.scrollingElement
        return {
            width: rect.width,
            height: rect.height,
            inDocument: scroller.scrollTop + rect.bottom <= scroller.scrollHeight + 1,
        }
    })

async function expectPrintedToTheEnd(page: Page, last: Locator): Promise<void> {
    await expect(last).toBeAttached()
    await page.emulateMedia({ media: 'print' })

    await expect(appHeader(page)).toBeHidden()
    expect(await clippingAncestors(last)).toEqual([])
    const place = await placeInDocument(last)
    expect(place.width).toBeGreaterThan(0)
    expect(place.height).toBeGreaterThan(0)
    expect(place.inDocument).toBe(true)
}

test.describe('print', () => {
    test.use({ locale: 'en-GB', viewport: { width: 1280, height: 800 } })

    test('/account prints to its last section, without the header and the banners', async ({
        page,
        api,
    }) => {
        api.setSession(USER)
        api.ignoreOtherRequests()
        await serveAccount(api)
        await page.goto('/account')
        await accountLoaded(page)
        // Not accepted: the AI disclosure banner is on screen, and must not be printed.
        const banner = page.locator('.ai-disclosure-banner')
        await expect(banner).toBeVisible()

        await expectPrintedToTheEnd(page, accountSection(page, 'Notification settings'))
        await expect(banner).toBeHidden()
    })

    test('/admin/users prints its whole table, without the side navigation', async ({
        page,
        api,
    }) => {
        await serveUsers(api)
        await page.goto('/admin/users')
        const lastRow = page.getByRole('row').filter({ hasText: 'user-40@example.test' })

        await expectPrintedToTheEnd(page, lastRow)
        await expect(page.locator('.admin-sidebar')).toBeHidden()
    })
})
