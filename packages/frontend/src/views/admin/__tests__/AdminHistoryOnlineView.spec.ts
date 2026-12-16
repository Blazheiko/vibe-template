import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AdminOnlineHistoryListItem } from 'shared/responses'

import { i18nEn } from '../../../__tests__/i18n'
import { asEntityId, asIsoDateTime } from '../../../__tests__/brands'

// The online history reads through usePagedList: the first page, "Load more" appends the next
// one, the filters of the form apply on "Search", a cursor the server no longer reads starts over.

const api = vi.hoisted(() => ({ list: vi.fn() }))
vi.mock('@/utils/api-client', () => ({
    callApi: (_contract: unknown, input?: { query?: unknown }) => api.list(input?.query),
}))
vi.mock('@/endpoints', () => ({ adminOnlineUsersApi: { getById: vi.fn() } }))
vi.mock('@/stores/state', () => ({ useStateStore: () => ({ timeZone: 'UTC' }) }))

const { default: AdminHistoryOnlineView } = await import('../AdminHistoryOnlineView.vue')

const record = (id: string): AdminOnlineHistoryListItem => ({
    id: asEntityId(id),
    userId: asEntityId('7'),
    name: `User ${id}`,
    email: `u${id}@example.test`,
    appType: 'web',
    connectedAt: asIsoDateTime('2026-11-20T10:00:00.000Z'),
    disconnectedAt: null,
    connectionDurationMs: null,
    closeCode: null,
    isFirstConnection: false,
    isLastConnection: null,
    userAgent: null,
    ipAddress: null,
})
const page = (items: AdminOnlineHistoryListItem[], total: number, nextCursor: string | null) => ({
    data: { status: 'success', items, total, nextCursor },
    error: null,
})
const mountView = async () => {
    const wrapper = mount(AdminHistoryOnlineView, {
        global: { plugins: [i18nEn()], stubs: { AdminUserDetailModal: true } },
    })
    await flushPromises()
    return wrapper
}

describe('AdminHistoryOnlineView', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        api.list.mockReset()
    })

    it('reads the first page and shows the total', async () => {
        api.list.mockResolvedValueOnce(page([record('1'), record('2')], 3, 'c1'))
        const wrapper = await mountView()
        expect(wrapper.text()).toContain('Loaded: 2 / 3')
        expect(api.list).toHaveBeenCalledWith({ limit: 100 })
    })

    it('"Load more" appends the next page after the cursor', async () => {
        api.list.mockResolvedValueOnce(page([record('1')], 2, 'c1'))
        const wrapper = await mountView()
        api.list.mockResolvedValueOnce(page([record('2')], 2, null))
        await wrapper.find('[data-testid="history-load-more"]').trigger('click')
        await flushPromises()
        expect(api.list).toHaveBeenLastCalledWith({ limit: 100, cursor: 'c1' })
        expect(wrapper.text()).toContain('Loaded: 2 / 2')
        expect(wrapper.find('[data-testid="history-load-more"]').exists()).toBe(false)
    })

    it('shows the error of a failed first page and no rows', async () => {
        api.list.mockResolvedValueOnce({
            data: { status: 'error', code: 'internal', message: 'Down' },
            error: { code: 'internal', transportCode: 500, message: 'Down' },
        })
        const wrapper = await mountView()
        expect(wrapper.text()).toContain('Down')
        expect(wrapper.text()).toContain('Loaded: 0 / 0')
    })

    it('starts over from the first page when the cursor is no longer read', async () => {
        api.list.mockResolvedValueOnce(page([record('1')], 2, 'stale'))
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
        api.list.mockResolvedValueOnce(page([record('3'), record('1')], 2, null))
        await wrapper.find('[data-testid="history-load-more"]').trigger('click')
        await flushPromises()
        expect(api.list).toHaveBeenLastCalledWith({ limit: 100 })
        expect(wrapper.text()).toContain('Loaded: 2 / 2')
    })

    it('reads again on "Search" with the same filters', async () => {
        api.list.mockResolvedValue(page([record('1')], 1, null))
        const wrapper = await mountView()
        await wrapper.find('form').trigger('submit')
        await flushPromises()
        expect(api.list).toHaveBeenCalledTimes(2)
    })
})
