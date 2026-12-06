import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { Role } from 'shared/access'
import { createI18n } from 'vue-i18n'
import en from '@/locales/en'

import { useUserStore } from '@/stores/user'
import { asEntityId, testUser } from '../../../__tests__/brands'

// feat-162 (review 2026-11-10): a failed list request came back as an empty list, so the view
// said "No articles yet" and offered to initialise a knowledge base that was already there;
// a failed delete, reindex or screenshot action changed nothing and said nothing.

const api = vi.hoisted(() => ({
    getAll: vi.fn(),
    getInitStatus: vi.fn(),
    delete: vi.fn(),
    reindex: vi.fn(),
    reindexAll: vi.fn(),
    deleteScreenshot: vi.fn(),
    uploadScreenshot: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    startInit: vi.fn(),
}))
vi.mock('@/utils/api', () => ({ adminKnowledgeBaseApi: api }))

const article = {
    id: '7',
    title: 'Billing',
    content: 'text',
    category: null,
    isActive: true,
    embeddingIndexed: true,
    hasScreenshot: true,
}

const mountView = async () => {
    const { default: View } = await import('../AdminKnowledgeBaseView.vue')
    // feat-283: the delete confirmation is ConfirmDialog, with texts from i18n.
    const i18n = createI18n({ legacy: false, locale: 'en', messages: { en } })
    // feat-347: the view is mounted without a router; the History link is a RouterLinkStub.
    const wrapper = mount(View, {
        // feat-350 (Р6): the modal overlay is teleported to <body>; kept in the wrapper here.
        global: { plugins: [i18n], stubs: { RouterLink: RouterLinkStub, teleport: true } },
    })
    await flushPromises()
    return wrapper
}

const button = (wrapper: Awaited<ReturnType<typeof mountView>>, label: string) => {
    const found = wrapper.findAll('button').find((item) => item.text() === label)
    if (found === undefined) throw new Error(`no button "${label}"`)
    return found
}

const signIn = (role: Role) => {
    setActivePinia(createPinia())
    useUserStore().setUser(testUser({ id: asEntityId('1'), role }))
}

describe('AdminKnowledgeBaseView', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        signIn('admin')
        api.getInitStatus.mockResolvedValue(null)
        api.getAll.mockResolvedValue({ items: [article], total: 1 })
    })

    it('shows the error of a failed list and does not offer to initialise', async () => {
        api.getAll.mockRejectedValue(new Error('Internal server error'))

        const wrapper = await mountView()

        expect(wrapper.find('[role="alert"]').text()).toBe('Internal server error')
        expect(wrapper.text()).not.toContain('No articles yet')
        expect(wrapper.findAll('button').map((item) => item.text())).not.toContain('Init')
    })

    it('offers to initialise an empty knowledge base', async () => {
        api.getAll.mockResolvedValue({ items: [], total: 0 })

        const wrapper = await mountView()

        expect(wrapper.text()).toContain('No articles yet')
        expect(wrapper.findAll('button').map((item) => item.text())).toContain('Init')
    })

    it.each([
        ['Delete', 'delete', false, 'Failed to delete "Billing"'],
        ['Reindex', 'reindex', false, 'Failed to reindex "Billing"'],
        [
            'Del Screenshot',
            'deleteScreenshot',
            null,
            'Failed to delete the screenshot of "Billing"',
        ],
    ] as const)('says that "%s" failed', async (label, method, failure, message) => {
        api[method].mockResolvedValue(failure)
        const wrapper = await mountView()

        await button(wrapper, label).trigger('click')
        await flushPromises()
        // feat-283: a delete asks first, in the app's own dialog.
        if (label === 'Delete') {
            await wrapper.get('[data-testid="confirm-accept"]').trigger('click')
            await flushPromises()
        }

        expect(wrapper.find('[role="alert"]').text()).toBe(message)
    })

    it('clears the message of a failed action when the next one succeeds', async () => {
        api.reindex.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
        const wrapper = await mountView()

        await button(wrapper, 'Reindex').trigger('click')
        await flushPromises()
        expect(wrapper.find('[role="alert"]').exists()).toBe(true)

        await button(wrapper, 'Reindex').trigger('click')
        await flushPromises()
        expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    })

    it('reports a failed reindex of everything and the articles it could not embed', async () => {
        api.reindexAll.mockResolvedValueOnce(null)
        const wrapper = await mountView()

        await button(wrapper, 'Reindex All').trigger('click')
        await flushPromises()
        expect(wrapper.find('[role="alert"]').text()).toBe('Failed to reindex the knowledge base')

        api.reindexAll.mockResolvedValueOnce({ indexed: 3, failed: ['4', '9'] })
        await button(wrapper, 'Reindex All').trigger('click')
        await flushPromises()
        expect(wrapper.text()).toContain('Indexed 3 article(s), 2 failed (ids: 4, 9)')
    })

    it('says that the screenshot of a saved article was not uploaded', async () => {
        api.update.mockResolvedValue(article)
        api.uploadScreenshot.mockResolvedValue(null)
        const wrapper = await mountView()
        await button(wrapper, 'Edit').trigger('click')
        const input = wrapper.find('input[type="file"]')
        Object.defineProperty(input.element, 'files', { value: [new File(['x'], 'shot.png')] })
        await input.trigger('change')

        await button(wrapper, 'Save').trigger('click')
        await flushPromises()

        expect(wrapper.find('[role="alert"]').text()).toBe(
            'The article was saved, but its screenshot was not uploaded',
        )
    })

    // feat-240 (Р10): what each role may do decides what the page offers.
    describe('by role (feat-240)', () => {
        const labels = (wrapper: Awaited<ReturnType<typeof mountView>>) =>
            wrapper.findAll('button').map((item) => item.text())

        it('a support_operator only reads: no edit, delete, reindex or bulk action', async () => {
            signIn('support_operator')
            const wrapper = await mountView()

            expect(wrapper.text()).toContain('Billing')
            const shown = labels(wrapper)
            for (const label of ['Edit', 'Reindex', 'Delete', 'Del Screenshot', 'Reindex All']) {
                expect(shown).not.toContain(label)
            }
            expect(shown.some((label) => label.includes('New Article'))).toBe(false)
            // The history needs audit.read.
            expect(wrapper.text()).not.toContain('History')
        })

        it('a kb_editor edits articles but runs no bulk provider call', async () => {
            signIn('kb_editor')
            api.getAll.mockResolvedValue({ items: [], total: 0 })
            const wrapper = await mountView()

            const shown = labels(wrapper)
            expect(shown.some((label) => label.includes('New Article'))).toBe(true)
            expect(shown).not.toContain('Reindex All')
            expect(shown).not.toContain('Init')
        })
    })

    // feat-290 (review): Cancel while saving would take the form away, and the page would miss
    // the article saved after all.
    it('offers no Cancel while the article is saved', async () => {
        const wrapper = await mountView()
        await button(wrapper, '+ New Article').trigger('click')
        await wrapper.get('input[placeholder="Article title"]').setValue('Refunds')
        await wrapper.get('textarea').setValue('How to ask for a refund')
        let answer: (value: unknown) => void = () => undefined
        api.create.mockReturnValueOnce(
            new Promise((resolve) => {
                answer = resolve
            }),
        )
        await button(wrapper, 'Save').trigger('click')

        expect(button(wrapper, 'Cancel').attributes('disabled')).toBeDefined()
        answer({ ...article, id: '8', title: 'Refunds' })
        await flushPromises()
        expect(api.getAll).toHaveBeenCalledTimes(2)
        expect(wrapper.find('input[placeholder="Article title"]').exists()).toBe(false)
    })

    // feat-290 (review): a running initialisation reported after the page is gone starts no
    // polling.
    it('starts no init polling once the page is gone', async () => {
        vi.useFakeTimers()
        try {
            let answer: (value: unknown) => void = () => undefined
            api.getInitStatus.mockReturnValueOnce(
                new Promise((resolve) => {
                    answer = resolve
                }),
            )
            const wrapper = await mountView()
            wrapper.unmount()
            answer({ state: 'running', progressPercent: 10 })
            await flushPromises()
            await vi.advanceTimersByTimeAsync(3000)

            expect(api.getInitStatus).toHaveBeenCalledTimes(1)
        } finally {
            vi.useRealTimers()
        }
    })

    // feat-291: an init started just before the page went changes nothing afterwards.
    it('ignores the answer of an init started before the page went', async () => {
        vi.useFakeTimers()
        try {
            api.getAll.mockResolvedValue({ items: [], total: 0 })
            let answer: (value: unknown) => void = () => undefined
            api.startInit.mockReturnValueOnce(
                new Promise((resolve) => {
                    answer = resolve
                }),
            )
            const wrapper = await mountView()
            await button(wrapper, 'Init').trigger('click')
            wrapper.unmount()
            answer({ ok: true, status: { state: 'running', progressPercent: 0 } })
            await flushPromises()
            await vi.advanceTimersByTimeAsync(3000)

            // Only the status read on mount: no refresh after the start, no polling.
            expect(api.getInitStatus).toHaveBeenCalledTimes(1)
        } finally {
            vi.useRealTimers()
        }
    })
})
