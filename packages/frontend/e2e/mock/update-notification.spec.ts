import type { Page } from '@playwright/test'

import { expect, test } from './support.js'

// feat-307: the "Update available" toast on UiButton. On a phone its two buttons take the whole
// width and a finger-sized height (44 px), as the removed .btn-* rules of shared-components.css
// gave them; on a desktop they are the small buttons at the end of the toast.

/**
 * A service worker that already controls the page and later says a newer release is out: the
 * page's own listeners (sw-manager.ts) take its message and announce the update.
 */
const fakeUpdatingWorker = async (page: Page): Promise<void> => {
    await page.addInitScript(() => {
        const listeners: ((event: MessageEvent) => void)[] = []
        const worker = {
            controller: { postMessage: () => undefined },
            ready: new Promise(() => undefined),
            addEventListener: (type: string, listener: (event: MessageEvent) => void) => {
                if (type === 'message') listeners.push(listener)
            },
            removeEventListener: () => undefined,
            register: () => Promise.reject(new Error('no worker in this test')),
            getRegistrations: () => Promise.resolve([]),
        }
        Object.defineProperty(navigator, 'serviceWorker', { value: worker, configurable: true })
        Object.defineProperty(globalThis, '__announceNewRelease', {
            value: () => {
                const data = { type: 'NEW_VERSION', buildTimestamp: String(Date.now() + 3_600_000) }
                for (const listener of listeners) listener(new MessageEvent('message', { data }))
            },
        })
    })
}

const showToast = async (page: Page) => {
    await page.goto('/login')
    await expect(page.locator('#login-identifier')).toBeVisible()
    await page.evaluate(() => {
        ;(globalThis as unknown as { __announceNewRelease: () => void }).__announceNewRelease()
    })
    const toast = page.locator('.update-notification')
    await expect(toast).toContainText('Update available')
    return toast
}

test.describe('the update toast', () => {
    test.use({ locale: 'en-GB' })

    test.beforeEach(async ({ page, api }) => {
        api.setSession(null)
        api.ignoreOtherRequests()
        await fakeUpdatingWorker(page)
    })

    test('on a phone, Later and Refresh are full-width, finger-sized buttons', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 })
        const toast = await showToast(page)
        const actions = (await toast.locator('.actions').boundingBox())!

        for (const name of ['Later', 'Refresh']) {
            const box = await toast.getByRole('button', { name }).boundingBox()
            expect(box?.width).toBeCloseTo(actions.width, 0)
            expect(box?.height).toBeGreaterThanOrEqual(44)
        }
    })

    test('on a desktop, they are the small buttons at the end of the toast', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 800 })
        const toast = await showToast(page)
        const refresh = await toast.getByRole('button', { name: 'Refresh' }).boundingBox()
        expect(refresh?.height).toBeLessThan(40)
    })
})
