import type { Component } from 'vue'
// @module-imports
import AccountSignInMethods from './AccountSignInMethods.vue'
import AccountPushSettings from './AccountPushSettings.vue'

// The sections of the account page, in the order of the page. The id is the
// section's anchor (`/account#sessions`); `security` is also where the staff MFA refusal leads
// (`/account?reason=…#security`).
// Each section component draws itself with AccountSection and the same id. A module adds its
// sections at a slot, each with its component (UserAccount.vue draws them at that place).

/** A section a module adds to the account page. */
export interface ModuleAccountSection {
    readonly id: string
    readonly title: string
    readonly component: Component
}

/** After the sessions: the sign-in methods a module links (OAuth). */
export const SIGN_IN_MODULE_SECTIONS: readonly ModuleAccountSection[] = [
    // @module-slot account-sign-in
    {
        id: 'sign-in-methods',
        title: 'account.signInMethods.title',
        component: AccountSignInMethods,
    },
]

/** After the appearance settings: a module's own settings (push). */
export const SETTINGS_MODULE_SECTIONS: readonly ModuleAccountSection[] = [
    // @module-slot account-settings
    { id: 'push', title: 'account.settings.pushNotifications', component: AccountPushSettings },
]

export const ACCOUNT_SECTIONS: readonly { readonly id: string; readonly title: string }[] = [
    { id: 'profile', title: 'account.profile.title' },
    { id: 'password', title: 'account.security.title' },
    { id: 'security', title: 'account.mfa.title' },
    { id: 'sessions', title: 'account.sessions.title' },
    ...SIGN_IN_MODULE_SECTIONS,
    { id: 'contacts', title: 'account.contactMethods.title' },
    { id: 'appearance', title: 'account.settings.title' },
    ...SETTINGS_MODULE_SECTIONS,
    { id: 'notifications', title: 'notifications.preferences.title' },
]

/** A section's anchor: a base section's, or a module's. */
export type AccountSectionId = string
