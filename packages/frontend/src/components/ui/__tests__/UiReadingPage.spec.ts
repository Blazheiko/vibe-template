import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import UiReadingPage from '../UiReadingPage.vue'

// feat-301 (story 63): the frame of a legal or service page.

describe('UiReadingPage', () => {
    it('is the main landmark with the page title as its one h1, then the text and the actions', () => {
        const wrapper = mount(UiReadingPage, {
            props: { title: 'Terms and Conditions', subtitle: 'Updated today' },
            slots: { default: '<p>Use the app lawfully.</p>', actions: '<button>Back</button>' },
        })
        expect(wrapper.element.tagName).toBe('MAIN')
        expect(wrapper.findAll('h1')).toHaveLength(1)
        expect(wrapper.get('h1').text()).toBe('Terms and Conditions')
        expect(wrapper.text()).toContain('Updated today')
        expect(wrapper.get('.ui-reading-page__body p').text()).toBe('Use the app lawfully.')
        expect(wrapper.get('.ui-reading-page__actions button').text()).toBe('Back')
    })

    it('without a title (a loading state) has no heading and no empty actions row', () => {
        const wrapper = mount(UiReadingPage, { slots: { default: '<p>Loading…</p>' } })
        expect(wrapper.find('h1').exists()).toBe(false)
        expect(wrapper.find('.ui-reading-page__actions').exists()).toBe(false)
    })
})
