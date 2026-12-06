// feat-298 (story 56): the sections of the account page, in the order of the page. The id is the
// section's anchor (`/account#sessions`); `security` is also where the staff MFA refusal leads
// (`/account?reason=…#security`).
// Each section component draws itself with AccountSection and the same id.
export const ACCOUNT_SECTIONS = [
    { id: 'profile', title: 'account.profile.title' },
    { id: 'password', title: 'account.security.title' },
    { id: 'security', title: 'account.mfa.title' },
    { id: 'sessions', title: 'account.sessions.title' },
    { id: 'sign-in-methods', title: 'account.signInMethods.title' },
    { id: 'contacts', title: 'account.contactMethods.title' },
    { id: 'appearance', title: 'account.settings.title' },
    { id: 'push', title: 'account.settings.pushNotifications' },
    { id: 'notifications', title: 'notifications.preferences.title' },
] as const

export type AccountSectionId = (typeof ACCOUNT_SECTIONS)[number]['id']
