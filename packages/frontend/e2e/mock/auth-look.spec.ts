import { moduleInstalled, notInstalled } from './modules.js'
import type { Page } from '@playwright/test'
import { expect, openLogin, openRegister, test } from './support.js'

// feat-299 (stories 18–20, 60): the sign-in page follows the landing (page on --surface-0, the
// card on --surface-1, a filled main button and a neutral second one), and the auth modals have
// one hierarchy: the main button filled, the second outlined in the palette, the social ones
// neutral. Fields are UiInput, and the title has no divider line under it. The colours of text
// are e2e/mock/auth-contrast.spec.ts.

/** A custom property of <html> as the browser resolves it, as `rgb(…)`. */
async function tokenRgb(page: Page, name: string): Promise<string> {
    const hex = await page.evaluate<string>(
        `getComputedStyle(document.documentElement).getPropertyValue('${name}').trim()`,
    )
    expect(hex, name).toMatch(/^#[0-9a-f]{6}$/i)
    return `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`
}

for (const mode of ['light', 'dark'] as const) {
    test.describe(`auth look, ${mode} mode`, () => {
        test.use({ locale: 'en-GB', colorScheme: mode, viewport: { width: 1280, height: 800 } })

        test('the sign-in page: surfaces and buttons as on the landing', async ({ page, api }) => {
            api.ignoreOtherRequests()
            await page.goto('/')
            const card = page.getByTestId('login-card')
            await expect(card).toBeVisible()

            await expect(page.getByTestId('login-page')).toHaveCSS(
                'background-color',
                await tokenRgb(page, '--surface-0'),
            )
            await expect(card).toHaveCSS('background-color', await tokenRgb(page, '--surface-1'))

            const signIn = card.getByRole('button', { name: 'Sign In' })
            const create = card.getByRole('button', { name: 'Create Account' })
            await expect(signIn).toHaveCSS(
                'background-color',
                await tokenRgb(page, '--accent-color'),
            )
            await expect(signIn).toHaveCSS('color', await tokenRgb(page, '--on-accent'))
            await expect(create).toHaveCSS('background-color', await tokenRgb(page, '--surface-1'))
            await expect(create).toHaveCSS('color', await tokenRgb(page, '--text-primary'))
            await expect(create).toHaveCSS(
                'border-top-color',
                await tokenRgb(page, '--border-color'),
            )
        })

        test('the sign-in modal: no divider, UiInput fields, main → outlined → social', async ({
            page,
            api,
        }) => {
            test.skip(
                !moduleInstalled('oauth'),
                notInstalled('oauth', 'the social buttons are the oauth module'),
            )
            api.ignoreOtherRequests()
            await api.answer('auth/oauth/providers', 200, {
                status: 'success',
                providers: ['google', 'github'],
            })
            const modal = await openLogin(page)
            // The pointer stays where "Sign In" was clicked; a button under it would be hovered.
            await page.mouse.move(0, 0)

            await expect(modal.locator('.modal-header')).toHaveCSS('border-bottom-width', '0px')
            await expect(modal).toHaveCSS('background-color', await tokenRgb(page, '--surface-1'))

            for (const id of ['login-identifier', 'login-password']) {
                await expect(modal.locator(`#${id}`)).toHaveClass(/\bui-input\b/)
            }

            const main = modal.getByRole('button', { name: 'Sign In', exact: true })
            const outlined = modal.getByTestId('passkey-sign-in')
            const social = modal.locator('[data-provider="google"]')
            await expect(social).toBeVisible()

            await expect(main).toHaveCSS('background-color', await tokenRgb(page, '--accent-color'))
            await expect(outlined).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
            await expect(outlined).toHaveCSS(
                'border-top-color',
                await tokenRgb(page, '--accent-color'),
            )
            await expect(social).toHaveCSS('background-color', await tokenRgb(page, '--surface-1'))
            await expect(social).toHaveCSS(
                'border-top-color',
                await tokenRgb(page, '--border-color'),
            )
            await expect(social).toHaveCSS('color', await tokenRgb(page, '--text-primary'))

            // In that order, top to bottom, and the main button is the tallest of the three.
            const boxOf = async (button: typeof main) => {
                const box = await button.boundingBox()
                expect(box).not.toBeNull()
                return box ?? { x: 0, y: 0, width: 0, height: 0 }
            }
            const [mainBox, outlinedBox, socialBox] = await Promise.all([
                boxOf(main),
                boxOf(outlined),
                boxOf(social),
            ])
            expect(outlinedBox.y).toBeGreaterThanOrEqual(mainBox.y + mainBox.height + 8)
            expect(socialBox.y).toBeGreaterThan(outlinedBox.y + outlinedBox.height)
            expect(mainBox.height).toBeGreaterThanOrEqual(socialBox.height)
        })

        test('the register modal: UiInput fields in every step it shows', async ({ page, api }) => {
            api.ignoreOtherRequests()
            const modal = await openRegister(page)
            await expect(modal.locator('.modal-header')).toHaveCSS('border-bottom-width', '0px')
            for (const id of [
                'register-identifier',
                'register-name',
                'register-password',
                'register-password-confirm',
            ]) {
                await expect(modal.locator(`#${id}`)).toHaveClass(/\bui-input\b/)
            }
        })
    })
}

// feat-306 (review item 5): the old global .modal and .form-group input rules are gone. They
// added 30px of padding round the panel's own header and content and drew the terms checkbox
// as a full-width text field.
test.describe('auth modal, no stale global styles', () => {
    test.use({ locale: 'en-GB', viewport: { width: 1280, height: 800 } })

    test('the panel has no padding of its own; the terms checkbox stays a checkbox', async ({
        page,
        api,
    }) => {
        api.ignoreOtherRequests()
        const modal = await openRegister(page)
        await expect(modal).toHaveCSS('padding-top', '0px')
        await expect(modal).toHaveCSS('padding-left', '0px')
        const checkbox = modal.locator('.terms-agreement input[type="checkbox"]')
        await expect(checkbox).toBeVisible()
        await expect(checkbox).toHaveCSS('border-top-width', '0px')
        const box = await checkbox.boundingBox()
        expect(box?.width ?? 0).toBeLessThan(40)
    })
})

// The sign-in card has no logo text above the product name.
test.describe('sign-in page, no logo text', () => {
    test.use({ locale: 'en-GB', viewport: { width: 1280, height: 800 } })

    test('the card starts with the product name', async ({ page, api }) => {
        api.ignoreOtherRequests()
        await page.goto('/')
        const card = page.getByTestId('login-card')
        await expect(card.getByRole('heading', { level: 1 })).toHaveText('Vibe Template')
        await expect(card.locator('.logo')).toHaveCount(0)
        await expect(card.getByText('VIBE', { exact: true })).toHaveCount(0)
    })
})

// A pressed button "squeezes" only when the system does not ask for less motion. The
// cascade is what counts here: a `transform: none` that a later rule overrides would pass a
// test of styles.css alone.
for (const reducedMotion of ['reduce', 'no-preference'] as const) {
    test.describe(`a pressed button, reduced motion: ${reducedMotion}`, () => {
        test.use({ locale: 'en-GB', viewport: { width: 1280, height: 800 }, reducedMotion })

        test('squeezes only without reduced motion', async ({ page, api }) => {
            api.ignoreOtherRequests()
            await page.goto('/')
            const button = page.getByTestId('login-card').getByRole('button', {
                name: 'Create Account',
            })
            await button.hover()
            await page.mouse.down()
            // Retried: past the 0.1 s transition when there is one.
            await expect(button).toHaveCSS(
                'transform',
                reducedMotion === 'reduce' ? 'none' : /^matrix\(0\.97, 0, 0, 0\.97/,
            )
            await page.mouse.up()
        })
    })
}
