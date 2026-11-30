import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import UiEmptyState from '../UiEmptyState.vue'

// feat-300 (story 61): what a list or a page shows when there is nothing in it yet.

describe('UiEmptyState', () => {
    it('names the state with a level-2 heading and explains it', () => {
        const wrapper = mount(UiEmptyState, {
            props: { title: 'No notifications yet', description: 'They will appear here.' },
        })
        expect(wrapper.get('h2').text()).toBe('No notifications yet')
        expect(wrapper.get('.ui-empty-state__description').text()).toBe('They will appear here.')
        expect(wrapper.find('.ui-empty-state__icon').exists()).toBe(false)
        expect(wrapper.find('.ui-empty-state__actions').exists()).toBe(false)
    })

    it('takes a heading level, a decorative icon and actions', () => {
        const wrapper = mount(UiEmptyState, {
            props: { title: 'Nothing here', headingLevel: 3 },
            slots: { icon: '<svg class="i" />', actions: '<button>Start</button>' },
        })
        expect(wrapper.get('h3').text()).toBe('Nothing here')
        expect(wrapper.get('.ui-empty-state__icon').attributes('aria-hidden')).toBe('true')
        expect(wrapper.get('.ui-empty-state__actions button').text()).toBe('Start')
        expect(wrapper.find('.ui-empty-state__description').exists()).toBe(false)
    })
})
