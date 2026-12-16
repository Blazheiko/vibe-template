import { moduleInstalled, notInstalled } from './modules.js'
import type { Page } from '@playwright/test'
import { expect, NO_PREFERENCES, sessionUser, test } from './support.js'

// Ocean until somebody picks a palette; the colours a browser reads before
// any CSS come from that palette of styles.css. No colour is written here: the expected values
// are the custom properties the page's own stylesheet gives <html> (the file-level check against
// styles.css is src/__tests__/vite-product.spec.ts).

const USER = sessionUser({ id: '1', name: 'Jane', email: 'jane@example.com', role: 'user' })
const NO_SIGN_IN_METHODS = { status: 'success', hasPassword: true, methods: [] }

/** A custom property of <html> as the browser resolves it, lower case. */
const htmlToken = (page: Page, name: string): Promise<string> =>
    page.evaluate<string>(
        `getComputedStyle(document.documentElement).getPropertyValue('${name}').trim().toLowerCase()`,
    )

const rgb = (hex: string): string =>
    `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`

test.describe('the default palette', () => {
    test.use({ locale: 'en-GB' })

    test('an anonymous visitor without saved preferences sees ocean', async ({ page, api }) => {
        api.ignoreOtherRequests()
        await page.goto('/')

        await expect(page.locator('html')).toHaveAttribute('data-theme', 'ocean')
        const accent = await htmlToken(page, '--accent-color')
        const background = await htmlToken(page, '--bg-primary')
        expect(accent).toMatch(/^#[0-9a-f]{6}$/)
        await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute(
            'content',
            accent,
        )
        await expect(page.locator('meta[name="msapplication-TileColor"]')).toHaveAttribute(
            'content',
            accent,
        )
        await expect(page.locator('body')).toHaveCSS('background-color', rgb(background))

        const response = await page.request.get('/manifest.json')
        const manifest = (await response.json()) as Record<string, string>
        expect(manifest.theme_color).toBe(accent)
        expect(manifest.background_color).toBe(background)
    })

    test('an account with no palette (color_theme = NULL) sees ocean', async ({ page, api }) => {
        api.ignoreOtherRequests()
        api.setSession(USER)
        await api.answer('auth/sign-in-methods', 200, NO_SIGN_IN_METHODS)

        await page.goto('/account')

        await expect(page.locator('[data-testid="account-profile"] h1')).toHaveText('Jane')
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'ocean')
    })

    test('in dark mode a swatch shows the dark accent on the surface of the page', async ({
        page,
        api,
    }) => {
        test.skip(
            !moduleInstalled('themes'),
            notInstalled('themes', 'the palettes are the themes module'),
        )
        api.ignoreOtherRequests()
        api.setSession({ ...USER, preferences: { ...NO_PREFERENCES, theme: 'dark' } })
        await api.answer('auth/sign-in-methods', 200, NO_SIGN_IN_METHODS)

        await page.goto('/account')
        const html = page.locator('html')
        await expect(html).toHaveClass(/dark-theme/)
        const surface = await htmlToken(page, '--bg-primary')

        // What a whole page in dark mint and in light mint gives <html>; then back to dark ocean.
        await page.evaluate(`document.documentElement.setAttribute('data-theme', 'mint')`)
        const darkMint = await htmlToken(page, '--accent-color')
        await page.evaluate(`document.documentElement.classList.remove('dark-theme')`)
        const lightMint = await htmlToken(page, '--accent-color')
        await page.evaluate(`document.documentElement.setAttribute('data-theme', 'ocean')`)
        await page.evaluate(`document.documentElement.classList.add('dark-theme')`)
        expect(darkMint).not.toBe(lightMint)

        const mint = page.getByTestId('preferences').locator('[data-color-theme="mint"]')
        await expect(mint).toHaveText('Mint')
        await expect(mint.locator('.theme-swatch')).toHaveCSS('background-color', rgb(darkMint))
        await expect(mint).toHaveCSS('background-color', rgb(surface))
    })
})
