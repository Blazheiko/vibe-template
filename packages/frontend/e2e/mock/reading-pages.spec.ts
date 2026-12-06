import { expect, test } from './support.js'

/** The e2e tsconfig has no DOM lib: the browser global, typed. */
interface StyleReader {
    getComputedStyle: (element: unknown) => { fontSize: string; lineHeight: string }
}

// feat-301 (story 63): legal and service pages read as one narrow column (at most 720px wide,
// centred) under a page header, with body text sized and spaced for long reading.

const PAGES = [
    { path: '/terms', title: 'Terms and Conditions' },
    { path: '/privacy-policy', title: 'Privacy Policy' },
    { path: '/cookies', title: 'Cookies Policy' },
    { path: '/ai-policy', title: 'AI and Content Policy' },
    { path: '/about', title: 'About' },
    { path: '/verify-email', title: 'Verification failed' },
    { path: '/reset-password', title: 'Reset password' },
    { path: '/no-such-page', title: 'Page not found' },
]

test.describe('legal and service pages', () => {
    test.use({ locale: 'en-GB' })

    for (const { path, title } of PAGES) {
        test(`${path}: a centred column of at most 720px with reading text`, async ({
            page,
            api,
        }) => {
            api.ignoreOtherRequests()
            await page.setViewportSize({ width: 1280, height: 800 })
            await page.goto(path)

            const heading = page.getByRole('heading', { level: 1, name: title })
            await expect(heading).toBeVisible()
            const box = await heading.boundingBox()
            expect(box).not.toBeNull()
            expect(box!.width).toBeLessThanOrEqual(720)
            expect(box!.width).toBeGreaterThan(600)
            // Centred in the layout width, the body's: html keeps the room of a classic scrollbar
            // (scrollbar-gutter: stable, feat-350) even when the page does not scroll, 10px on
            // the Linux runner; html's own clientWidth still says 1280 then.
            const layoutWidth = await page.evaluate<number>('document.body.clientWidth')
            expect(Math.abs(box!.x + box!.width / 2 - layoutWidth / 2)).toBeLessThanOrEqual(1)

            const text = page.locator('main p').first()
            const style = await text.evaluate((element) => {
                const computed = (globalThis as unknown as StyleReader).getComputedStyle(element)
                return {
                    fontSize: parseFloat(computed.fontSize),
                    lineHeight: parseFloat(computed.lineHeight),
                }
            })
            expect(style.fontSize).toBeGreaterThanOrEqual(16)
            expect(style.lineHeight / style.fontSize).toBeGreaterThanOrEqual(1.6)
        })
    }

    test('/terms on a phone keeps a 16px gutter', async ({ page, api }) => {
        api.ignoreOtherRequests()
        await page.setViewportSize({ width: 390, height: 844 })
        await page.goto('/terms')
        const box = await page.getByRole('heading', { level: 1 }).boundingBox()
        expect(box).not.toBeNull()
        expect(box!.x).toBeGreaterThanOrEqual(16)
        expect(box!.x + box!.width).toBeLessThanOrEqual(390 - 16)
    })
})
