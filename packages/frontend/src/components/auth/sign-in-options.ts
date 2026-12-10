import type { Component } from 'vue'
// @module-imports
import SocialAuthButtons from '@/components/SocialAuthButtons.vue'

/**
 * The other ways in that the modules offer under the sign-in and registration forms (the OAuth
 * providers), in this order. Each component takes `interceptClick` (a click is handed to the form,
 * which asks for the terms first, instead of navigating) and then emits `select` with the address
 * it would open. Nothing is drawn without a module.
 */
export const SIGN_IN_OPTIONS: readonly Component[] = [
    // @module-slot sign-in-options
    SocialAuthButtons,
]
