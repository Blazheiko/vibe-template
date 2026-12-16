import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminUserListItem } from 'shared/responses'

import { useUserStore } from '@/stores/user'
import { asEntityId, asIsoDateTime, testUser } from '../../../__tests__/brands'
import { i18nEn } from '../../../__tests__/i18n'

// feat-242 (review 2026-11-21): the users list keeps the answer of the current filters only, and a
// role change refreshes the selection of the role filter.

const api = vi.hoisted(() => ({ list: vi.fn() }))
// The list reads through usePagedList, so `callApi` is the seam: `api.list` receives the query.
vi.mock('@/utils/api-client', () => ({
    callApi: (_contract: unknown, input?: { query?: unknown }) => api.list(input?.query),
}))
vi.mock('@/utils/api', () => ({ adminOnlineUsersApi: { getById: vi.fn() } }))
vi.mock('@/stores/state', () => ({ useStateStore: () => ({ timeZone: 'UTC' }) }))

const { default: AdminUsersView } = await import('../AdminUsersView.vue')

const user = (id: string, over: Partial<AdminUserListItem> = {}): AdminUserListItem => ({
    id: asEntityId(id),
    name: `User ${id}`,
    email: `u${id}@example.test`,
    registeredAt: asIsoDateTime('2026-11-20T10:00:00.000Z'),
    role: 'user',
    emailVerified: true,
    ...over,
})
const page = (
    items: AdminUserListItem[],
    total = items.length,
    nextCursor: string | null = null,
) => ({
    data: { status: 'success', items, total, nextCursor },
    error: null,
})
const held = () => {
    let answer: (value: unknown) => void = () => undefined
    api.list.mockReturnValueOnce(
        new Promise((resolve) => {
            answer = resolve
        }),
    )
    return (value: unknown) => {
        answer(value)
    }
}

const mountView = async () => {
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/:any(.*)*', component: { template: '<div />' } }],
    })
    const wrapper = mount(AdminUsersView, {
        global: {
            plugins: [router, i18nEn()],
            stubs: { RoleChangeDialog: true, AdminUserDetailModal: true },
        },
    })
    await flushPromises()
    return wrapper
}

const ids = (wrapper: Awaited<ReturnType<typeof mountView>>) =>
    wrapper.findAll('.cell-id').map((cell) => cell.text())

describe('AdminUsersView', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        useUserStore().setUser(testUser({ id: asEntityId('1'), role: 'admin' }))
        api.list.mockReset()
    })

    it('drops the answer of the filters before the role filter changed', async () => {
        api.list.mockResolvedValueOnce(page([user('2'), user('3', { role: 'kb_editor' })]))
        const wrapper = await mountView()

        let answerOld: (value: unknown) => void = () => undefined
        api.list.mockReturnValueOnce(
            new Promise((resolve) => {
                answerOld = resolve
            }),
        )
        await wrapper.find('form').trigger('submit')
        api.list.mockResolvedValueOnce(page([user('3', { role: 'kb_editor' })], 1))
        await wrapper.find('select[name="role"]').setValue('kb_editor')
        await flushPromises()

        answerOld(page([user('2'), user('3'), user('4')], 3))
        await flushPromises()

        expect(ids(wrapper)).toEqual(['3'])
        expect(wrapper.text()).toContain('Loaded: 1 / 1')
    })

    it('a row whose new role no longer matches the role filter leaves the list at once and the selection is read again', async () => {
        api.list.mockResolvedValueOnce(page([user('2')]))
        const wrapper = await mountView()
        api.list.mockResolvedValueOnce(
            page([user('3', { role: 'kb_editor' }), user('4', { role: 'kb_editor' })], 2),
        )
        await wrapper.find('select[name="role"]').setValue('kb_editor')
        await flushPromises()

        const reread = held()
        await wrapper.findAll('.role-btn')[0]?.trigger('click')
        wrapper.findComponent({ name: 'RoleChangeDialog' }).vm.$emit('changed', 'support_operator')
        await flushPromises()

        expect(ids(wrapper)).toEqual(['4'])
        expect(wrapper.text()).toContain('Loaded: 1 / 1')
        expect(api.list).toHaveBeenLastCalledWith(expect.objectContaining({ role: 'kb_editor' }))

        reread(page([user('4', { role: 'kb_editor' }), user('5', { role: 'kb_editor' })], 2))
        await flushPromises()
        expect(ids(wrapper)).toEqual(['4', '5'])
    })

    // feat-243 (second review): a page asked for before the role change answers after it.
    it('a first page asked for before the role change does not bring the row back', async () => {
        api.list.mockResolvedValueOnce(page([user('3', { role: 'kb_editor' })], 1))
        const wrapper = await mountView()
        api.list.mockResolvedValueOnce(page([user('3', { role: 'kb_editor' })], 1))
        await wrapper.find('select[name="role"]').setValue('kb_editor')
        await flushPromises()

        // The dialog is open while the list is read again.
        await wrapper.find('.role-btn').trigger('click')
        const old = held()
        await wrapper.find('form').trigger('submit')
        const reread = held()
        wrapper.findComponent({ name: 'RoleChangeDialog' }).vm.$emit('changed', 'user')
        await flushPromises()

        old(page([user('3', { role: 'kb_editor' })], 1))
        reread(page([], 0))
        await flushPromises()

        expect(ids(wrapper)).toEqual([])
        expect(wrapper.text()).toContain('Loaded: 0 / 0')
    })

    it('a next page asked for before the role change does not bring an old total back', async () => {
        api.list.mockResolvedValueOnce(page([user('2')], 1))
        const wrapper = await mountView()
        api.list.mockResolvedValueOnce(
            page([user('4', { role: 'kb_editor' }), user('3', { role: 'kb_editor' })], 3, '3'),
        )
        await wrapper.find('select[name="role"]').setValue('kb_editor')
        await flushPromises()

        const old = held()
        await wrapper.find('[data-testid="users-load-more"]').trigger('click')
        const reread = held()
        await wrapper.findAll('.role-btn')[0]?.trigger('click')
        wrapper.findComponent({ name: 'RoleChangeDialog' }).vm.$emit('changed', 'user')
        await flushPromises()

        reread(page([user('3', { role: 'kb_editor' }), user('1', { role: 'kb_editor' })], 2))
        await flushPromises()
        old(page([user('1', { role: 'kb_editor' })], 3))
        await flushPromises()

        expect(ids(wrapper)).toEqual(['3', '1'])
        expect(wrapper.text()).toContain('Loaded: 2 / 2')
    })

    it('a cursor the server no longer reads starts the list over from the first page', async () => {
        api.list.mockResolvedValueOnce(page([user('3')], 2, 'stale'))
        const wrapper = await mountView()

        api.list.mockResolvedValueOnce({
            data: {
                status: 'error',
                code: 'bad_request',
                message: 'Invalid cursor',
                reason: 'invalid_cursor',
            },
            error: { code: 'bad_request', transportCode: 400, message: 'Invalid cursor' },
        })
        api.list.mockResolvedValueOnce(page([user('3'), user('2')], 2))
        await wrapper.find('[data-testid="users-load-more"]').trigger('click')
        await flushPromises()

        expect(api.list).toHaveBeenLastCalledWith(expect.not.objectContaining({ cursor: 'stale' }))
        expect(ids(wrapper)).toEqual(['3', '2'])
        expect(wrapper.find('[data-testid="users-load-more"]').exists()).toBe(false)
    })

    it('without a role filter the row shows its new role', async () => {
        api.list.mockResolvedValueOnce(page([user('2')]))
        const wrapper = await mountView()

        api.list.mockResolvedValueOnce(page([user('2', { role: 'kb_editor' })]))
        await wrapper.find('.role-btn').trigger('click')
        wrapper.findComponent({ name: 'RoleChangeDialog' }).vm.$emit('changed', 'kb_editor')
        await flushPromises()

        expect(ids(wrapper)).toEqual(['2'])
        expect(wrapper.find('.cell-role').text()).toBe('Knowledge base editor')
    })

    // The notice was after the table, inside the card that scrolls its rows: out of
    // sight with a long list. It sits above the card now.
    it('shows the MFA reset notice above the table card, not inside it', async () => {
        api.list.mockResolvedValueOnce(page([user('2')]))
        const wrapper = await mountView()
        // feat-306 review: the live region is there before the notice, empty; only its text
        // changes (a region added with its text is often not announced).
        const region = wrapper.get('[data-testid="mfa-reset-notice"]')
        expect(region.attributes('role')).toBe('status')
        expect(region.text()).toBe('')
        wrapper.findComponent({ name: 'MfaResetDialog' }).vm.$emit('done', 'Second factors reset')
        await flushPromises()

        const notice = wrapper.get('[data-testid="mfa-reset-notice"]')
        expect(notice.element).toBe(region.element)
        expect(notice.text()).toBe('Second factors reset')
        expect(wrapper.find('.ui-data-table [data-testid="mfa-reset-notice"]').exists()).toBe(false)
        const card = wrapper.get('.ui-data-table').element
        expect(
            notice.element.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy()
    })
})
