import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import { beforeEach, describe, expect, it } from 'vitest'

import { asEntityId, testUser } from '@/__tests__/brands'
import en from '@/locales/en'
import { useUserStore } from '@/stores/user'
import { SIGNED_IN_HOME } from '@/utils/navigation-target'
import NotFoundView from '../NotFoundView.vue'

// Review fix (feat-296): the home link of the 404 page leads a signed-in user to the signed-in
// home, not to the sign-in page at `/`.

const RouterLink = { props: ['to'], template: '<a :href="to"><slot /></a>' }

const mountPage = () =>
    mount(NotFoundView, {
        global: {
            plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })],
            stubs: { RouterLink },
        },
    })

beforeEach(() => {
    setActivePinia(createPinia())
})

describe('NotFoundView', () => {
    it('leads an anonymous visitor to /', () => {
        expect(mountPage().get('.home-link').attributes('href')).toBe('/')
    })

    it('leads a signed-in user to the signed-in home', () => {
        useUserStore().setUser(testUser({ id: asEntityId(7) }))
        expect(mountPage().get('.home-link').attributes('href')).toBe(SIGNED_IN_HOME)
    })
})
