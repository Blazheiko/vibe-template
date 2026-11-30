import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import UiBadge from '../UiBadge.vue'

// feat-298 (Р9, story 59): a short status label.

describe('UiBadge', () => {
    it('is a neutral label by default', () => {
        const wrapper = mount(UiBadge, { slots: { default: 'Draft' } })
        expect(wrapper.element.tagName).toBe('SPAN')
        expect(wrapper.classes()).toEqual(['ui-badge', 'ui-badge--neutral'])
        expect(wrapper.text()).toBe('Draft')
    })

    it.each(['accent', 'success', 'warning', 'danger'] as const)('has the %s tone', (tone) => {
        const wrapper = mount(UiBadge, { props: { tone }, slots: { default: 'x' } })
        expect(wrapper.classes()).toContain(`ui-badge--${tone}`)
    })

    it('passes attributes through', () => {
        const wrapper = mount(UiBadge, { attrs: { 'data-testid': 'b' } })
        expect(wrapper.attributes('data-testid')).toBe('b')
    })
})
