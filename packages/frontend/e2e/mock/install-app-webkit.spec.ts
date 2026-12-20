import { devices } from '@playwright/test'

import { installDialog, installItem, menuButton, signedInOnNotifications } from './install-app.js'
import { expect, test } from './support.js'

// Safari has no install prompt; the "Install App" item opens our own dialog with the
// steps for the platform. It opens only from the item, never by itself.

test.use({ ...devices['Desktop Safari'], browserName: 'webkit', locale: 'en-GB' })

test.describe('Safari on macOS', () => {
    test('the item is there as soon as the menu opens; it opens the Dock steps', async ({
        page,
        api,
    }) => {
        await signedInOnNotifications(page, api)
        await menuButton(page).click()
        await expect(installItem(page)).toBeVisible()
        await installItem(page).click()

        const dialog = installDialog(page)
        await expect(dialog).toBeVisible()
        await expect(dialog.locator('ol li')).toHaveCount(3)
        await expect(dialog).toContainText('“Add to Dock”')
        await expect(dialog).toContainText('macOS Sonoma 14')

        await dialog.getByRole('button', { name: 'Got it' }).click()
        await expect(dialog).toHaveCount(0)

        // The menu still answers.
        await menuButton(page).click()
        await expect(page.getByRole('button', { name: 'Navigation' })).toBeVisible()
    })

    test('the dialog never opens by itself', async ({ page, api }) => {
        await signedInOnNotifications(page, api)
        await expect(menuButton(page)).toBeVisible()
        // A short look: there is no timer behind the dialog (the long watch is the T6 series).
        // eslint-disable-next-line playwright/no-wait-for-timeout -- a deliberate look, plan T5
        await page.waitForTimeout(1000)
        await expect(page.getByRole('dialog')).toHaveCount(0)
    })

    test('by keyboard: Enter opens the menu on the item, Enter opens the dialog, Escape returns to the hamburger', async ({
        page,
        api,
    }) => {
        await signedInOnNotifications(page, api)
        await menuButton(page).focus()
        await page.keyboard.press('Enter')
        // The item is the first one of the menu, and the opened menu focuses its first item.
        await expect(installItem(page)).toBeFocused()
        await page.keyboard.press('Enter')
        await expect(installDialog(page)).toBeVisible()

        await page.keyboard.press('Escape')
        await expect(installDialog(page)).toHaveCount(0)
        await expect(menuButton(page)).toBeFocused()
    })

    test.describe('in the dark theme', () => {
        test.use({ colorScheme: 'dark' })

        test('the overlay covers the viewport and the panel is centred, outside the header', async ({
            page,
            api,
        }) => {
            await signedInOnNotifications(page, api)
            await expect(page.locator('html')).toHaveClass(/dark-theme/)
            await menuButton(page).click()
            await installItem(page).click()
            await expect(installDialog(page)).toBeVisible()

            const { width, height } = devices['Desktop Safari'].viewport
            const none = { x: NaN, y: NaN, width: NaN, height: NaN }
            const overlay = (await page.locator('.ui-modal-overlay').boundingBox()) ?? none
            expect(overlay).toEqual({ x: 0, y: 0, width, height })
            const panel = (await installDialog(page).boundingBox()) ?? none
            expect(Math.abs(panel.x + panel.width / 2 - width / 2)).toBeLessThan(2)
            expect(Math.abs(panel.y + panel.height / 2 - height / 2)).toBeLessThan(2)
        })
    })

    test.describe('running as the installed app', () => {
        test.beforeEach(async ({ page }) => {
            // Wrap matchMedia, do not replace it: the state store also listens to display-mode
            // changes and reads prefers-color-scheme.
            await page.addInitScript(() => {
                // The e2e tsconfig has no DOM types: the shape this needs, written out.
                interface MediaQuery {
                    matches: boolean
                    media: string
                }
                const page = globalThis as unknown as {
                    matchMedia: (query: string) => MediaQuery
                    navigator: object
                }
                const native = page.matchMedia.bind(globalThis)
                page.matchMedia = (query) => {
                    if (query !== '(display-mode: standalone)') return native(query)
                    return {
                        matches: true,
                        media: query,
                        onchange: null,
                        addEventListener: () => undefined,
                        removeEventListener: () => undefined,
                        addListener: () => undefined,
                        removeListener: () => undefined,
                        dispatchEvent: () => false,
                    } as MediaQuery
                }
                Object.defineProperty(page.navigator, 'standalone', { value: true })
            })
        })

        test('there is no item', async ({ page, api }) => {
            await signedInOnNotifications(page, api)
            await menuButton(page).click()
            await expect(page.getByRole('button', { name: 'Navigation' })).toBeVisible()
            await expect(installItem(page)).toHaveCount(0)
        })
    })
})

test.describe('Safari on iPhone', () => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- test.use cannot set defaultBrowserType in a describe
    const { defaultBrowserType, ...iphone } = devices['iPhone 12']
    test.use(iphone)

    test('a tap opens the menu with the item at once; it opens the Home Screen steps', async ({
        page,
        api,
    }) => {
        await signedInOnNotifications(page, api)
        await menuButton(page).tap()
        await expect(installItem(page)).toBeVisible()
        await installItem(page).tap()

        const dialog = installDialog(page)
        await expect(dialog).toBeVisible()
        await expect(dialog.locator('ol li')).toHaveCount(4)
        await expect(dialog).toContainText('“Add to Home Screen”')
        await expect(dialog).toContainText('“Open as Web App”')
    })
})
