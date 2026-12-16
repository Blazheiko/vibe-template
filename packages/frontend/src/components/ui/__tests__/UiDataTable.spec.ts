import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import UiDataTable from '../UiDataTable.vue'

// feat-467: the table card of the admin lists: columns, rows, skeleton, empty state, "Load more".

interface Row {
    id: string
    name: string
    note: string | null
}
const rows: Row[] = [
    { id: '1', name: 'Ann', note: null },
    { id: '2', name: 'Bob', note: 'late' },
]
const columns = [
    { key: 'id', label: 'ID', class: 'cell-id' },
    { key: 'name', label: 'Name' },
    { key: 'note', label: 'Note' },
]
const rowKey = (row: Row): string => row.id

const make = (props: Record<string, unknown> = {}, slots: Record<string, string> = {}) =>
    mount(UiDataTable<Row>, { props: { columns, rows, rowKey, ...props }, slots })

describe('UiDataTable', () => {
    it('shows the column headers and the field of every row in its cell', () => {
        const wrapper = make()
        expect(wrapper.findAll('th').map((th) => th.text())).toEqual(['ID', 'Name', 'Note'])
        expect(wrapper.findAll('th').every((th) => th.attributes('scope') === 'col')).toBe(true)
        const cells = wrapper
            .findAll('tbody tr')
            .map((tr) => tr.findAll('td').map((td) => td.text()))
        expect(cells).toEqual([
            ['1', 'Ann', ''],
            ['2', 'Bob', 'late'],
        ])
        expect(wrapper.get('td').classes()).toContain('cell-id')
        expect(wrapper.get('th').classes()).not.toContain('cell-id')
    })

    it('hides the label of a column of buttons from the eye but not from a screen reader', () => {
        const wrapper = make({ columns: [{ key: 'id', label: 'Actions', hideLabel: true }] })
        expect(wrapper.get('th .visually-hidden').text()).toBe('Actions')
    })

    it('replaces a cell with the slot cell-<key>', () => {
        const wrapper = make(
            {},
            { 'cell-name': '<template #cell-name="{ row }"><b>{{ row.name }}!</b></template>' },
        )
        expect(wrapper.findAll('tbody tr')[0]?.findAll('td')[1]?.html()).toContain('<b>Ann!</b>')
    })

    it('takes a whole row from the slot row, for rows with details', () => {
        const wrapper = make(
            {},
            {
                row: `<template #row="{ row }">
                    <tr class="own"><td colspan="3">{{ row.name }}</td></tr>
                    <tr class="detail"><td colspan="3">more</td></tr>
                </template>`,
            },
        )
        expect(wrapper.findAll('tr.own')).toHaveLength(2)
        expect(wrapper.findAll('tr.detail')).toHaveLength(2)
    })

    it('shows skeleton rows and says "loading" while the rows load, not the old rows', () => {
        const wrapper = make({ loading: true, loadingLabel: 'Loading users', testId: 'users' })
        expect(wrapper.attributes('aria-busy')).toBe('true')
        expect(wrapper.findAll('.ui-skeleton').length).toBe(6 * columns.length)
        expect(wrapper.get('[data-testid="users-loading"]').attributes('role')).toBe('status')
        expect(wrapper.text()).toContain('Loading users')
        expect(wrapper.text()).not.toContain('Ann')
        expect(wrapper.find('.ui-data-table__more').exists()).toBe(false)
    })

    it('shows the empty state, or the slot empty, when there are no rows', () => {
        const state = make({ rows: [], emptyTitle: 'No users found', testId: 'users' })
        expect(state.get('[data-testid="users-empty"] h2').text()).toBe('No users found')
        expect(state.attributes('aria-busy')).toBeUndefined()
        const own = make({ rows: [] }, { empty: '<p class="mine">Nothing yet</p>' })
        expect(own.get('.mine').text()).toBe('Nothing yet')
    })

    it('emits row-click, with the focus and Enter, only for a clickable table', async () => {
        const plain = make()
        await plain.get('tbody tr').trigger('click')
        expect(plain.emitted('rowClick')).toBeUndefined()
        expect(plain.get('tbody tr').attributes('tabindex')).toBeUndefined()

        const wrapper = make({ clickable: true })
        const first = wrapper.get('tbody tr')
        expect(first.attributes('tabindex')).toBe('0')
        await first.trigger('click')
        await first.trigger('keydown', { key: 'Enter' })
        expect(wrapper.emitted('rowClick')).toEqual([[rows[0]], [rows[0]]])
    })

    it('shows "Load more" while there are more rows, busy while one loads', async () => {
        const wrapper = make({ hasMore: true, testId: 'users', moreLabel: 'More' })
        const button = wrapper.get('[data-testid="users-load-more"]')
        expect(button.text()).toBe('More')
        await button.trigger('click')
        expect(wrapper.emitted('loadMore')).toHaveLength(1)

        await wrapper.setProps({ loadingMore: true })
        expect(wrapper.attributes('aria-busy')).toBe('true')
        expect(wrapper.get('[data-testid="users-load-more"]').text()).toBe('Loading...')
        expect(wrapper.get('[data-testid="users-load-more"]').attributes('aria-busy')).toBe('true')

        await wrapper.setProps({ hasMore: false })
        expect(wrapper.find('.ui-data-table__more').exists()).toBe(false)
    })

    it('puts the footer slot between the rows and "Load more"', () => {
        const wrapper = make({ hasMore: true }, { footer: '<p class="note">failed</p>' })
        const html = wrapper.html()
        expect(html.indexOf('</table>')).toBeLessThan(html.indexOf('class="note"'))
        expect(html.indexOf('class="note"')).toBeLessThan(html.indexOf('ui-data-table__more'))
    })
})
