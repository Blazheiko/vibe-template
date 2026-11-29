import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { h } from 'vue'

import UiField from '../UiField.vue'

// feat-286: the labelled field; the control in the slot is tied to the error.

const control = ({ describedBy, invalid }: { describedBy: string; invalid: boolean }) =>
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
})
