import type { Page } from '@playwright/test'
import { expect, openLogin, openRegister, test } from './support.js'

// feat-305 (Р15): the auth modal takes its text colours from the contrast tokens. The primary
// button has --on-accent (white in light mode, dark in dark mode), the outline button and the
// links have --accent-text, also on hover. The ratios themselves are src/__tests__/contrast.spec.ts.

/** A custom property of <html> as the browser resolves it (var() substituted), lower case. */
const htmlToken = (page: Page, name: string): Promise<string> =>
    page.evaluate<string>(
        `getComputedStyle(document.documentElement).getPropertyValue('${name}').trim().toLowerCase()`,
    )

const rgb = (hex: string): string =>
    `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`

/** The class list of <html> in each mode: `.dark-theme` only in dark mode. */
const MODE_CLASS = { light: /^(?!.*\bdark-theme\b)/, dark: /\bdark-theme\b/ } as const

for (const mode of ['light', 'dark'] as const) {
    test.describe(`auth modal contrast, ${mode} mode`, () => {
        test.use({ locale: 'en-GB', colorScheme: mode })

        test('primary takes --on-accent, the outline button --accent-text', async ({
            page,
            api,
        }) => {
            api.ignoreOtherRequests()
            const modal = await openRegister(page)
            await expect(page.locator('html')).toHaveClass(MODE_CLASS[mode])

            const onAccent = await htmlToken(page, '--on-accent')
            const accentText = await htmlToken(page, '--accent-text')
            expect(onAccent).toBe(mode === 'dark' ? '#0d1620' : '#ffffff')
            // feat-306: which colour --accent-text is (dark: --accent-hover; light ocean: a darker
            // one of its own) is src/__tests__/contrast.spec.ts.

            const primary = modal.getByRole('button', { name: 'Create Account', exact: true })
            await expect(primary).toHaveCSS('color', rgb(onAccent))

            // feat-352: the outlined button of the register modal is "Send a new code" on the
            // code step (the email/phone choice is gone); the resend time has passed here.
            await api.answer('auth/register/phone/start', 200, {
                status: 'success',
                challengeId: 'ch-1',
                expiresAt: '2099-01-01T00:10:00.000Z',
                resendAvailableAt: '2000-01-01T00:00:00.000Z',
            })
            await modal.locator('#register-identifier').fill('+15551234567')
            await modal.locator('#register-name').fill('Jane')
            await modal.locator('#register-password').fill('correct-horse')
            await modal.locator('#register-password-confirm').fill('correct-horse')
            await modal.locator('.checkbox-container').click()
            await modal.getByRole('button', { name: 'Send verification code' }).click()
            const secondary = modal.getByRole('button', { name: 'Send a new code' })
            await expect(secondary).toBeEnabled()
            await expect(secondary).toHaveCSS('color', rgb(accentText))
            await secondary.hover()
            await expect(secondary).toHaveCSS('color', rgb(accentText))
        })

        test('links keep --accent-text on hover and show it by an underline', async ({
            page,
            api,
        }) => {
            api.ignoreOtherRequests()
            const modal = await openLogin(page)
            const accentText = await htmlToken(page, '--accent-text')

            const forgot = modal.locator('.forgot-password')
            await expect(forgot).toHaveCSS('color', rgb(accentText))
            await forgot.hover()
            await expect(forgot).toHaveCSS('color', rgb(accentText))
            await expect(forgot).toHaveCSS('text-decoration-line', 'underline')
        })
    })
}
