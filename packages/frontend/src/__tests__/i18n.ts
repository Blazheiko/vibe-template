import { createI18n } from 'vue-i18n'

import en from '@/locales/en'

/** The English interface, for a component test that mounts a screen with `useI18n()`. */
export const i18nEn = (): ReturnType<typeof createI18n> =>
    createI18n({ legacy: false, locale: 'en', messages: { en } })
