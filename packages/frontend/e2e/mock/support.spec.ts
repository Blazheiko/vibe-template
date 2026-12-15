import { expect, sessionUser, test } from './support.js'

// The support page against faked answers, written before its logic moved into
// useSupportChat so that the move is checked against it. The chat itself runs over the
// WebSocket (SupportView.spec.ts covers sending and the streamed answer); here: the history,
// its earlier pages, clearing it, and a failed load.

const USER = sessionUser({ id: '1', name: 'Jane', email: 'jane@example.com', role: 'user' })

const message = (id: string, role: 'user' | 'assistant', content: string) => ({
    id,
    role,
    content,
    screenshots: null,
    createdAt: '2026-11-20T10:00:00.000Z',
})

test.describe('support page', () => {
    test.use({ locale: 'en-GB' })

    test.beforeEach(({ api }) => {
        api.ignoreOtherRequests()
        api.setSession(USER)
    })

    // The card the module adds to the dashboard (dashboard-cards slot).
    test('the dashboard card leads to the support page', async ({ page, api }) => {
        await api.answer('support/chat/history**', 200, {
            status: 'success',
            items: [],
            nextCursor: null,
        })
        await page.goto('/dashboard')
        await page.getByTestId('dashboard-card-support').click()
        await page.waitForURL((url) => url.pathname === '/support')
        await expect(page.getByRole('heading', { name: 'How can we help?' })).toBeVisible()
    })

    test('an empty history invites to start a conversation', async ({ page, api }) => {
        await api.answer('support/chat/history**', 200, {
            status: 'success',
            items: [],
            nextCursor: null,
        })
        await page.goto('/support')
        await expect(page.getByRole('heading', { name: 'How can we help?' })).toBeVisible()
        await expect(page.getByRole('button', { name: 'Start support chat' })).toBeVisible()
    })

    // feat-300 (story 61): skeleton messages while the history loads, never a blank page.
    test('skeleton messages stand in while the history loads', async ({ page, api }) => {
        await api.answer(
            'support/chat/history**',
            200,
            {
                status: 'success',
                items: [message('11', 'assistant', 'Welcome back.')],
                nextCursor: null,
            },
            { delayMs: 1500 },
        )
        await page.goto('/support')
        await expect(page.getByRole('heading', { level: 1, name: 'Support' })).toBeVisible()
        await expect(page.getByTestId('support-loading')).toBeVisible()
        await expect(page.getByText('Welcome back.')).toBeVisible()
        await expect(page.getByTestId('support-loading')).toHaveCount(0)
    })

    test('the history is shown, and earlier messages come in front of it', async ({
        page,
        api,
    }) => {
        await api.answer('support/chat/history**', 200, {
            status: 'success',
            items: [
                message('11', 'user', 'How do I reset it?'),
                message('12', 'assistant', 'Open the sign-in page.'),
            ],
            nextCursor: 'cursor-11',
        })
        await page.goto('/support')
        await expect(page.getByText('Open the sign-in page.')).toBeVisible()

        await api.answer('support/chat/history?cursor=cursor-11', 200, {
            status: 'success',
            items: [
                message('9', 'user', 'Hello'),
                message('10', 'assistant', 'Hi, how can I help?'),
            ],
            nextCursor: null,
        })
        await page.getByRole('button', { name: 'Show earlier messages' }).click()

        const texts = page.locator('.message-text')
        await expect(texts).toHaveText([
            'Hello',
            'Hi, how can I help?',
            'How do I reset it?',
            'Open the sign-in page.',
        ])
        await expect(page.getByRole('button', { name: 'Show earlier messages' })).toHaveCount(0)
    })

    test('clearing the history empties the page', async ({ page, api }) => {
        await api.answer('support/chat/history**', 200, {
            status: 'success',
            items: [message('11', 'user', 'Old question')],
            nextCursor: null,
        })
        await page.goto('/support')
        await expect(page.getByText('Old question')).toBeVisible()

        await api.answer('support/chat/history', 200, { status: 'ok' })
        await page.getByTitle('Clear history').click()

        await expect(page.getByText('Old question')).toHaveCount(0)
        await expect(page.getByRole('heading', { name: 'How can we help?' })).toBeVisible()
        expect(
            api.callsTo('support/chat/history').filter((call) => call.method === 'DELETE'),
        ).toHaveLength(1)
    })

    test('a history that fails to load says so', async ({ page, api }) => {
        await api.answer('support/chat/history**', 500, {
            status: 'error',
            code: 'internal_error',
            message: 'Internal server error',
        })
        await page.goto('/support')
        await expect(page.locator('.support-error')).not.toBeEmpty()
    })
})
