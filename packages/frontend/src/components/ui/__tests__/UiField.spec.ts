import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { h } from 'vue'

import UiField from '../UiField.vue'

// feat-286: the labelled field; the control in the slot is tied to the error.

const control = ({ describedBy, invalid }: { describedBy: string | undefined; invalid: boolean }) =>
    h('input', { 'aria-describedby': describedBy, 'aria-invalid': invalid })

describe('UiField', () => {
    it('labels the control and shows no error by default', () => {
        const wrapper = mount(UiField, { props: { label: 'Name' }, slots: { default: control } })
        expect(wrapper.element.tagName).toBe('LABEL')
        expect(wrapper.text()).toContain('Name')
        expect(wrapper.find('[role="alert"]').exists()).toBe(false)
        expect(wrapper.get('input').attributes('aria-invalid')).toBe('false')
    })

    it('an error is an alert the control points to, under a given id', () => {
        const wrapper = mount(UiField, {
            props: { label: 'Name', error: 'Required', errorId: 'name-error', errorTestid: 'e' },
            slots: { default: control },
        })
        const error = wrapper.get('[role="alert"]')
        expect(error.text()).toBe('Required')
        expect(error.attributes('id')).toBe('name-error')
        expect(error.attributes('data-testid')).toBe('e')
        const input = wrapper.get('input')
        expect(input.attributes('aria-describedby')).toBe('name-error')
        expect(input.attributes('aria-invalid')).toBe('true')
    })

    it('generates the error id when none is given', () => {
        const wrapper = mount(UiField, {
            props: { label: 'Name', error: 'Bad' },
            slots: { default: control },
        })
        const id = wrapper.get('[role="alert"]').attributes('id') ?? ''
        expect(id).not.toBe('')
        expect(wrapper.get('input').attributes('aria-describedby')).toBe(id)
    })

    // feat-290 (review): no aria-describedby pointing at an error that is not in the DOM.
    it('points the control at no error while there is none', () => {
        const wrapper = mount(UiField, {
            props: { label: 'Name', errorId: 'name-error' },
            slots: { default: control },
        })
        expect(wrapper.get('input').attributes('aria-describedby')).toBeUndefined()
    })

    it('points the control at its error once the error comes', async () => {
        const wrapper = mount(UiField, {
            props: { label: 'Name', errorId: 'name-error' },
            slots: { default: control },
        })
        await wrapper.setProps({ error: 'Required' })
        expect(wrapper.get('input').attributes('aria-describedby')).toBe('name-error')
        await wrapper.setProps({ error: '' })
        expect(wrapper.get('input').attributes('aria-describedby')).toBeUndefined()
    })

    it('with controlId, names that one control through <label for>', () => {
        const wrapper = mount(UiField, {
            props: { label: 'Time zone', controlId: 'tz' },
            slots: {
                default: () => [
                    h('input', { type: 'search', 'aria-label': 'Search' }),
                    h('select', { id: 'tz' }),
                ],
            },
        })
        expect(wrapper.element.tagName).toBe('DIV')
        const label = wrapper.get('label')
        expect(label.text()).toBe('Time zone')
        expect(label.attributes('for')).toBe('tz')
    })
})
