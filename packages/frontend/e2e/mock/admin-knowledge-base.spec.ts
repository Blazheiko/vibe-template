import { knowledgeBaseContracts } from 'shared/contracts'
import type { Locator, Page } from '@playwright/test'
import { mockContract, mockContractError } from './mock-contract.js'
import { expectRequests, requestOf } from './network.js'
import { expect, sessionUser, test } from './support.js'

// The knowledge base page asks with the app's ConfirmDialog, not window.confirm().
// Until now no spec covered this page beyond opening it (admin-roles, admin-staff-mfa).

const ADMIN = sessionUser({ id: '1', name: 'Admin', email: 'admin@example.test', role: 'admin' })
const ARTICLE = {
    id: 'kb1',
    title: 'Resetting a password',
    content: 'Open the sign-in page…',
    category: 'account',
    isActive: true,
    hasScreenshot: false,
    screenshotKey: null,
    embeddingIndexed: true,
    createdAt: '2026-11-20T10:00:00.000Z',
    updatedAt: '2026-11-20T10:00:00.000Z',
}

test.describe('knowledge base: delete an article', () => {
    test.use({ locale: 'en-GB' })

    test.beforeEach(async ({ api, page }) => {
        api.ignoreOtherRequests()
        api.setSession(ADMIN)
        // Registered first, so the more specific answers below take their paths.
        await mockContract(
            api,
            knowledgeBaseContracts.list,
            { status: 'ok', data: [ARTICLE], total: 1 },
            { query: 'optional' },
        )
        await mockContract(api, knowledgeBaseContracts.initStatus, { status: 'ok' })
        await page.goto('/admin/knowledge-base')
        await expect(page.getByText(ARTICLE.title)).toBeVisible()
    })

    test('Escape cancels, and the safe action has the focus', async ({ page, api }) => {
        await page.getByRole('button', { name: 'Delete', exact: true }).click()
        const dialog = page.getByRole('alertdialog', { name: 'Delete the article?' })
        await expect(dialog).toContainText(`"${ARTICLE.title}" will be deleted`)
        await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()

        await page.keyboard.press('Escape')
        await expect(dialog).toHaveCount(0)
        expect(api.callsTo('admin/knowledge-base/kb1')).toHaveLength(0)
    })

    test('confirming deletes once; the dialog waits while the request runs', async ({
        page,
        api,
    }) => {
        await mockContract(
            api,
            knowledgeBaseContracts.remove,
            { status: 'ok' },
            { params: { id: 'kb1' }, delayMs: 800 },
        )
        await page.getByRole('button', { name: 'Delete', exact: true }).click()
        const dialog = page.getByRole('alertdialog', { name: 'Delete the article?' })
        await dialog.getByRole('button', { name: 'Delete' }).click()

        await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeDisabled()
        await page.keyboard.press('Escape')
        await expect(dialog).toBeVisible()

        await expect(dialog).toHaveCount(0)
        const deletes = api
            .callsTo('admin/knowledge-base/kb1')
            .filter((call) => call.method === 'DELETE')
        expect(deletes).toHaveLength(1)
    })

    // The list, a new article and an edit, pinned before the page's logic moves into
    // composables and subcomponents.
    test('the list shows the article with its category', async ({ page }) => {
        const row = page.locator('tr', { hasText: ARTICLE.title })
        await expect(row).toContainText('account')
    })

    test('a new article is created with what the form says', async ({ page, api }) => {
        await mockContract(api, knowledgeBaseContracts.create, {
            status: 'ok',
            data: { ...ARTICLE, id: 'kb2', title: 'Two-step sign-in' },
        })
        await page.getByRole('button', { name: '+ New Article' }).click()
        await page.getByPlaceholder('Article title').fill('Two-step sign-in')
        await page.getByPlaceholder('e.g. billing, setup').fill('security')
        await page.getByPlaceholder('Article content (Markdown supported)').fill('Open the app…')
        await page.getByRole('button', { name: 'Save', exact: true }).click()

        await expect(page.getByPlaceholder('Article title')).toHaveCount(0)
        const created = api.callsTo('admin/knowledge-base').filter((call) => call.method === 'POST')
        expect(created).toHaveLength(1)
        expect(created[0]?.body).toMatchObject({
            title: 'Two-step sign-in',
            category: 'security',
            content: 'Open the app…',
        })
    })

    test('an edit sends the changed article', async ({ page, api }) => {
        await mockContract(
            api,
            knowledgeBaseContracts.update,
            { status: 'ok', data: { ...ARTICLE, title: 'Resetting a forgotten password' } },
            { params: { id: 'kb1' } },
        )
        await page.getByRole('button', { name: 'Edit', exact: true }).click()
        const title = page.getByPlaceholder('Article title')
        await expect(title).toHaveValue(ARTICLE.title)
        await title.fill('Resetting a forgotten password')
        await page.getByRole('button', { name: 'Save', exact: true }).click()

        await expect(title).toHaveCount(0)
        const updated = api
            .callsTo('admin/knowledge-base/kb1')
            .filter((call) => call.method === 'PUT')
        expect(updated).toHaveLength(1)
        expect(updated[0]?.body).toMatchObject({ title: 'Resetting a forgotten password' })
    })

    // The article form against the network: one request per save, a refusal keeps the form.
    const newArticleForm = async (page: Page): Promise<Locator> => {
        await page.getByRole('button', { name: '+ New Article' }).click()
        const form = page.getByTestId('kb-article-form')
        await form.getByPlaceholder('Article title').fill('Two-step sign-in')
        await form.getByPlaceholder('Article content (Markdown supported)').fill('Open the app…')
        return form
    }

    test('a double click on Save creates the article once; the form is busy meanwhile', async ({
        page,
        api,
    }) => {
        await mockContract(
            api,
            knowledgeBaseContracts.create,
            { status: 'ok', data: { ...ARTICLE, id: 'kb2', title: 'Two-step sign-in' } },
            { delayMs: 400 },
        )
        const form = await newArticleForm(page)

        await expectRequests(
            page,
            [{ ...requestOf(knowledgeBaseContracts.create), status: 200 }],
            async () => {
                await form.getByRole('button', { name: 'Save', exact: true }).dblclick()
                await expect(form.getByRole('button', { name: 'Saving...' })).toBeDisabled()
                await expect(form).toHaveCount(0)
            },
        )
    })

    test('a refused save keeps the form and its input, and says the article was not saved', async ({
        page,
        api,
    }) => {
        await mockContractError(api, knowledgeBaseContracts.create, 500, {
            status: 'error',
            code: 'internal_error',
            message: 'Embedding failed',
        })
        const form = await newArticleForm(page)

        await expectRequests(
            page,
            [{ ...requestOf(knowledgeBaseContracts.create), status: 500 }],
            async () => {
                await form.getByRole('button', { name: 'Save', exact: true }).click()
                await expect(form.getByText('Failed to save article')).toBeVisible()
            },
        )
        await expect(form.getByPlaceholder('Article title')).toHaveValue('Two-step sign-in')
        await expect(form.getByRole('button', { name: 'Save', exact: true })).toBeEnabled()
        // Nothing new in the list behind the form.
        await expect(page.getByRole('cell', { name: 'Two-step sign-in' })).toHaveCount(0)
    })
})
