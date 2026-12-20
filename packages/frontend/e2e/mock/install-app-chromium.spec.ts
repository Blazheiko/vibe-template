import { devices } from '@playwright/test'
import type { Page } from '@playwright/test'

import { installDialog, installItem, menuButton, signedInOnNotifications } from './install-app.js'
import { expect, test } from './support.js'

// Chromium installs through its own prompt; the item is there only while the browser
// has handed over `beforeinstallprompt`, and our Apple dialog never shows.

/** A fake `beforeinstallprompt`; its `prompt()` is counted in `__prompted`. */
async function offerInstall(page: Page): Promise<void> {
    await page.evaluate(() => {
        const state = globalThis as unknown as { __prompted: number }
        state.__prompted = 0
        const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
            platforms: ['web'],
            prompt: () => {
                state.__prompted += 1
                return Promise.resolve()
            },
            userChoice: Promise.resolve({ outcome: 'accepted', platform: 'web' }),
        })
        const target = globalThis as unknown as EventTarget
        target.dispatchEvent(event)
    })
}

test.describe('Chromium on the desktop', () => {
    test.use({ locale: 'en-GB' })

    test('no item before the browser offers the install; the native prompt after', async ({
        page,
        api,
    }) => {
        await signedInOnNotifications(page, api)
        await menuButton(page).click()
        await expect(page.getByRole('button', { name: 'Navigation' })).toBeVisible()
        await expect(installItem(page)).toHaveCount(0)

        await offerInstall(page)
        await expect(installItem(page)).toBeVisible()
        await installItem(page).click()

        await expect
            .poll(() =>
                page.evaluate(() => (globalThis as unknown as { __prompted: number }).__prompted),
            )
            .toBe(1)
        await expect(installDialog(page)).toHaveCount(0)
        await expect(page.getByRole('dialog')).toHaveCount(0)
    })
})

test.describe('Chromium on an Android phone, no install offered', () => {
    // The nearest to a non-Chromium Android browser that Playwright runs.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- test.use cannot set defaultBrowserType in a describe
    const { defaultBrowserType, ...pixel } = devices['Pixel 7']
    test.use({ ...pixel, locale: 'en-GB' })

    test('there is no item', async ({ page, api }) => {
        await signedInOnNotifications(page, api)
        await menuButton(page).tap()
        await expect(page.getByRole('button', { name: 'Navigation' })).toBeVisible()
        await expect(installItem(page)).toHaveCount(0)
    })
})
