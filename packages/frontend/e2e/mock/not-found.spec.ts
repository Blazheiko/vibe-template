import { expect, SIGNED_IN, test } from './support.js'

// feat-284: the catch-all route and meta.public. App.vue sends an anonymous visitor to /login
// only from a page the route table marks private; an unknown address is the public 404 page.

test.describe('an unknown address', () => {
    test.use({ locale: 'en-GB' })

    test('shows the 404 page to an anonymous visitor, not the sign-in page', async ({
        page,
        api,
    }) => {
        api.setSession(null)
        api.ignoreOtherRequests()
        await page.goto('/no-such-page')
        await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible()
        await expect(page).toHaveURL(/\/no-such-page$/)
        await page.getByRole('link', { name: 'Go to the home page' }).click()
        await expect(page).toHaveURL(/\/$/)
    })

    test('shows the 404 page to a signed-in user', async ({ page, api }) => {
        api.setSession(SIGNED_IN.user)
        api.ignoreOtherRequests()
        await page.goto('/no-such/page')
        await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible()
    })

    test('a private page still sends an anonymous visitor to sign in', async ({ page, api }) => {
        api.setSession(null)
        api.ignoreOtherRequests()
        await page.goto('/account')
        await expect(page).toHaveURL(/\/login\?redirect=(%2F|\/)account$/)
    })

    test('the reset page opened as /Reset-Password/ stays public (feat-211)', async ({
        page,
        api,
    }) => {
        api.setSession(null)
        api.ignoreOtherRequests()
        await page.goto('/Reset-Password/?token=mailed-token')
        await expect(page.locator('#reset-password')).toBeVisible()
        await expect(page).not.toHaveURL(/\/login/)
    })
})
