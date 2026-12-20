import { accountContracts, authContracts } from 'shared/contracts'
import { mockContract, mockContractError } from './mock-contract.js'
import { expectRequests, requestOf } from './network.js'
import { expect, NO_PREFERENCES, sessionUser, test } from './support.js'

// feat-232 T13: the profile form of the account page against faked answers. The real backend
// runs the same flows in e2e-live/account-profile.spec.ts.

const USER = sessionUser({ id: '1', name: 'Jane', email: 'jane@example.com', role: 'user' })

const profile = (fields: Record<string, unknown>, revision: string) => ({
    status: 'success',
    profile: {
        name: 'Jane',
        preferences: { ...NO_PREFERENCES },
        revision,
        ...fields,
    },
})

test.describe('account profile form', () => {
    test.use({ locale: 'en-GB' })

    test.beforeEach(async ({ api }) => {
        api.ignoreOtherRequests()
        api.setSession(USER)
        // The account page lists the linked sign-in methods; none here.
        await api.answer('auth/sign-in-methods', 200, {
            status: 'success',
            hasPassword: true,
            methods: [],
        })
    })

    test('changes the name and the language; the page switches to the new language', async ({
        page,
        api,
    }) => {
        await api.answer(
            'account/profile',
            200,
            profile({ name: 'Ann', preferences: { ...NO_PREFERENCES, locale: 'uk' } }, '1'),
        )

        await page.goto('/account')
        const form = page.getByTestId('profile-form')
        await expect(form.locator('input[name="profile-name"]')).toHaveValue('Jane')

        await form.locator('input[name="profile-name"]').fill('  Ann ')
        await form.locator('select[name="profile-locale"]').selectOption('uk')
        await form.getByRole('button', { name: 'Save profile' }).click()

        await expect(page.getByRole('heading', { name: 'Профіль' })).toBeVisible()
        await expect(page.locator('[data-testid="account-profile"] h1')).toHaveText('Ann')
        await expect(page.locator('html')).toHaveAttribute('lang', 'uk')
        const patches = api.callsTo('account/profile')
        expect(patches).toHaveLength(1)
        expect(patches[0]).toMatchObject({ method: 'PATCH', body: { name: 'Ann', locale: 'uk' } })
    })

    test('shows the validation error of the name next to the field', async ({ page, api }) => {
        await api.answer('account/profile', 422, {
            status: 'error',
            code: 'validation_failed',
            message: 'Validation failed',
            details: {
                kind: 'validation',
                messages: ['name must be at most 100 characters'],
            },
        })

        await page.goto('/account')
        const form = page.getByTestId('profile-form')
        await form.locator('input[name="profile-name"]').fill('Somebody else')
        await form.getByRole('button', { name: 'Save profile' }).click()

        await expect(form.getByTestId('profile-name-error')).toHaveText(
            'name must be at most 100 characters',
        )
        await expect(page.locator('[data-testid="account-profile"] h1')).toHaveText('Jane')
    })

    test('a theme choice is saved through the profile and "Same as the system" sends null', async ({
        page,
        api,
    }) => {
        // Each save is answered with the state after it, as the server does: an answer with the
        // previous theme would put the radio back before the click is checked.
        const answer = profile({ preferences: { ...NO_PREFERENCES, theme: 'dark' } }, '1')
        await api.answer('account/profile', 200, answer, {
            onRequest: () => {
                const saves = api.callsTo('account/profile').filter((c) => c.method === 'PATCH')
                if (saves.length < 2) return
                answer.profile = {
                    ...answer.profile,
                    preferences: { ...NO_PREFERENCES, theme: null },
                    revision: '2',
                }
            },
        })

        await page.goto('/account')
        const panel = page.getByTestId('preferences')
        await panel.getByLabel('Dark').check()
        await expect(page.locator('html')).toHaveClass(/dark-theme/)
        await expect.poll(() => api.callsTo('account/profile').length).toBe(1)

        await panel.getByLabel('Same as the system').check()
        await expect.poll(() => api.callsTo('account/profile').length).toBe(2)
        expect(api.callsTo('account/profile').map((call) => call.body)).toEqual([
            { theme: 'dark' },
            { theme: null },
        ])
    })

    // A rejected file is explained next to the avatar, not in a blocking alert.
    test('a file that is not an image, or too big, is explained under the avatar', async ({
        page,
    }) => {
        await page.goto('/account')
        const input = page.locator('input[type="file"]')
        await input.setInputFiles({
            name: 'notes.txt',
            mimeType: 'text/plain',
            buffer: Buffer.from('not an image'),
        })
        const error = page.getByTestId('avatar-error')
        await expect(error).toHaveAttribute('role', 'alert')
        await expect(error).not.toBeEmpty()
        const typeMessage = await error.textContent()

        await input.setInputFiles({
            name: 'huge.png',
            mimeType: 'image/png',
            buffer: Buffer.alloc(10 * 1024 * 1024 + 1),
        })
        await expect(error).not.toHaveText(typeMessage ?? '')
        await expect(page.getByRole('dialog')).toHaveCount(0)
    })
})

// The two forms of the account page that write: one request per submit, whatever the user does
// meanwhile, and a refusal that reads as one, never as a success.
test.describe('account forms against the network', () => {
    test.use({ locale: 'en-GB' })

    const changePassword = requestOf(authContracts.changePassword)
    const saveProfile = requestOf(accountContracts.updateProfile)
    const saved = (name: string) => ({
        status: 'success' as const,
        profile: { name, preferences: { ...NO_PREFERENCES }, revision: '1' },
    })

    test.beforeEach(async ({ api }) => {
        api.ignoreOtherRequests()
        api.setSession(USER)
        await api.answer('auth/sign-in-methods', 200, {
            status: 'success',
            hasPassword: true,
            methods: [],
        })
    })

    test('the profile: a double click, then Enter twice, send one save each', async ({
        page,
        api,
    }) => {
        await mockContract(api, accountContracts.updateProfile, saved('Ann'), { delayMs: 400 })
        await page.goto('/account')
        const form = page.getByTestId('profile-form')
        const name = form.getByLabel('Name')
        const save = form.getByRole('button', { name: 'Save profile' })

        await name.fill('Ann')
        await expectRequests(page, [{ ...saveProfile, status: 200 }], async () => {
            await save.dblclick()
            await expect(save).toHaveAttribute('aria-busy', 'true')
            await expect(form.getByRole('status')).toHaveText('Profile saved')
        })

        await name.fill('Bob')
        await expectRequests(page, [{ ...saveProfile, status: 200 }], async () => {
            await name.press('Enter')
            await name.press('Enter')
            await expect(save).toHaveAttribute('aria-busy', 'true')
            await expect(save).not.toHaveAttribute('aria-busy')
            await expect(form.getByRole('status')).toHaveText('Profile saved')
        })
    })

    test('the profile: a failed save says so, keeps the input and the name shown', async ({
        page,
        api,
    }) => {
        await mockContractError(api, accountContracts.updateProfile, 503, {
            status: 'error',
            code: 'service_unavailable',
            message: 'Service temporarily unavailable. Try again later.',
        })
        await page.goto('/account')
        const form = page.getByTestId('profile-form')
        await form.getByLabel('Name').fill('Ann')

        await expectRequests(page, [{ ...saveProfile, status: 503 }], async () => {
            await form.getByRole('button', { name: 'Save profile' }).click()
            await expect(form.getByRole('status')).toHaveText(
                'Service temporarily unavailable. Try again later.',
            )
        })
        await expect(form.getByRole('status')).not.toHaveText('Profile saved')
        await expect(form.getByLabel('Name')).toHaveValue('Ann')
        await expect(
            page.getByTestId('account-profile').getByRole('heading', { level: 1 }),
        ).toHaveText('Jane')
    })

    test('the password: a double click changes it once; the button is busy meanwhile', async ({
        page,
        api,
    }) => {
        await mockContract(
            api,
            authContracts.changePassword,
            { status: 'success', sessionRenewed: true },
            { delayMs: 400 },
        )
        await page.goto('/account')
        const section = page.getByRole('region', { name: 'Security' })
        await section.getByLabel('New password', { exact: true }).fill('new-pass-word-1')
        await section.getByLabel('Confirm new password').fill('new-pass-word-1')
        const update = section.getByRole('button', { name: 'Update password' })

        await expectRequests(page, [{ ...changePassword, status: 200 }], async () => {
            await update.dblclick()
            await expect(update).toHaveAttribute('aria-busy', 'true')
            await expect(section.getByText('Password updated', { exact: true })).toBeVisible()
        })
        // A success empties the fields.
        await expect(section.getByLabel('New password', { exact: true })).toHaveValue('')
    })

    test('the password: a refusal shows the server message, not the success, and keeps the input', async ({
        page,
        api,
    }) => {
        await mockContract(api, authContracts.changePassword, {
            status: 'success',
            sessionRenewed: true,
        })
        await mockContractError(
            api,
            authContracts.changePassword,
            422,
            {
                status: 'error',
                code: 'validation_failed',
                message: 'The password is too common',
            },
            { times: 1 },
        )
        await page.goto('/account')
        const section = page.getByRole('region', { name: 'Security' })
        const password = section.getByLabel('New password', { exact: true })
        await password.fill('password-123')
        await section.getByLabel('Confirm new password').fill('password-123')
        const update = section.getByRole('button', { name: 'Update password' })

        await expectRequests(page, [{ ...changePassword, status: 422 }], async () => {
            await update.click()
            await expect(section.getByText('The password is too common')).toBeVisible()
        })
        await expect(section.getByText('Password updated', { exact: true })).toHaveCount(0)
        await expect(password).toHaveValue('password-123')

        // Sent again, the answer is a success now: the message is replaced by the success.
        await expectRequests(page, [{ ...changePassword, status: 200 }], async () => {
            await update.click()
            await expect(section.getByText('Password updated', { exact: true })).toBeVisible()
        })
        await expect(section.getByText('The password is too common')).toHaveCount(0)
    })
})
