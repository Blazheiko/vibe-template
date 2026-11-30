import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import UiSkeleton from '../UiSkeleton.vue'

// feat-300 (story 61): the placeholder of content that is still loading.

describe('UiSkeleton', () => {
    it('is a decorative line by default, hidden from assistive technology', () => {
        const wrapper = mount(UiSkeleton)
        expect(wrapper.attributes('aria-hidden')).toBe('true')
        expect(wrapper.classes()).toEqual(['ui-skeleton', 'ui-skeleton--line'])
        expect(wrapper.text()).toBe('')
    })

    it('takes a width, a height and a shape', () => {
        const wrapper = mount(UiSkeleton, {
            props: { width: '60%', height: '2.5rem', shape: 'circle' },
        })
        expect(wrapper.classes()).toContain('ui-skeleton--circle')
        expect(wrapper.attributes('style')).toContain('width: 60%')
        expect(wrapper.attributes('style')).toContain('height: 2.5rem')
    })
})
