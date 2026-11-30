import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import UiCard from '../UiCard.vue'

// feat-296 (Р5): a card. feat-306: the head is drawn for any of its slots, and its heading only
// when there is a title (no empty `h2` next to an icon or an aside).

describe('UiCard', () => {
    it('has a head with a heading for a title', () => {
        const wrapper = mount(UiCard, { props: { title: 'Security' } })
        expect(wrapper.find('.ui-card__head').exists()).toBe(true)
        expect(wrapper.find('h2.ui-card__title').text()).toBe('Security')
    })

    it('has no head without a title, an icon or an aside', () => {
        const wrapper = mount(UiCard, { slots: { default: 'Body' } })
        expect(wrapper.find('.ui-card__head').exists()).toBe(false)
    })

    it('draws the head for an aside alone, without an empty heading', () => {
        const wrapper = mount(UiCard, { slots: { aside: '<button>More</button>' } })
        expect(wrapper.find('.ui-card__head button').text()).toBe('More')
        expect(wrapper.find('.ui-card__title').exists()).toBe(false)
    })

    it('draws an icon alone without an empty heading', () => {
        const wrapper = mount(UiCard, { slots: { icon: '<svg></svg>' } })
        expect(wrapper.find('.ui-card__icon').exists()).toBe(true)
        expect(wrapper.find('.ui-card__title').exists()).toBe(false)
    })
})
