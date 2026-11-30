import { readPalettes, hexToRgb } from '../../vite.palette'
import { expect, NO_PREFERENCES, test } from './support.js'

// feat-294 (Р2, Р3): ocean until somebody picks a palette; the colours a browser reads before
// any CSS come from that palette of styles.css. Expected values are read from styles.css.

const { light, dark } = readPalettes()
const OCEAN = light.ocean
const rgb = (hex: string | undefined): string => `rgb(${hexToRgb(hex ?? '').join(', ')})`

const USER = { id: '1', name: 'Jane', email: 'jane@example.com', role: 'user' }

test.describe('the default palette', () => {
    test.use({ locale: 'en-GB' })

    test('an anonymous visitor without saved preferences sees ocean', async ({ page, api }) => {
        api.ignoreOtherRequests()
        await page.goto('/')

        await expect(page.locator('html')).toHaveAttribute('data-theme', 'ocean')
        await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute(
            'content',
            OCEAN['--accent-color'],
        )
        await expect(page.locator('meta[name="msapplication-TileColor"]')).toHaveAttribute(
            'content',
            OCEAN['--accent-color'],
        )
        const body = await page.evaluate(() =>
            getComputedStyle(document.body).getPropertyValue('background-color'),
        )
        expect(body).toBe(rgb(OCEAN['--bg-primary']))

        const manifest = (await (await page.request.get('/manifest.json')).json()) as Record<
            string,
            string
        >
        expect(manifest.theme_color).toBe(OCEAN['--accent-color'])
        expect(manifest.background_color).toBe(OCEAN['--bg-primary'])
    })

    test('an account with no palette (color_theme = NULL) sees ocean', async ({ page, api }) => {
        api.ignoreOtherRequests()
        api.setSession(USER)
        await api.answer('auth/sign-in-methods', 200, {
            status: 'success',
            hasPassword: true,
            methods: [],
        })

        await page.goto('/account')

        await expect(page.locator('.profile-copy h1')).toHaveText('Jane')
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'ocean')
    })

    test('in dark mode a swatch shows the dark accent on the surface of the page', async ({
        page,
        api,
    }) => {
        api.ignoreOtherRequests()
        api.setSession({ ...USER, preferences: { ...NO_PREFERENCES, theme: 'dark' } })
        await api.answer('auth/sign-in-methods', 200, {
            status: 'success',
            hasPassword: true,
            methods: [],
        })

        await page.goto('/account')
        await expect(page.locator('html')).toHaveClass(/dark-theme/)

        const mint = page.getByTestId('preferences').locator('[data-color-theme="mint"]')
        await expect(mint).toHaveText('Mint')
        await expect(mint.locator('.theme-swatch')).toHaveCSS(
            'background-color',
            rgb(dark.mint['--accent-color']),
        )
        await expect(mint).toHaveCSS('background-color', rgb(dark.ocean['--bg-primary']))
    })
})
