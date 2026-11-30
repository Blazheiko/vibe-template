import { safeRedirectTarget } from '@/utils/safe-redirect'

/**
 * feat-295 (Р6, Р13): where the navigation of a signed-in user starts. `/account` until the
 * dashboard exists; feat-296 moves it to `/dashboard`.
 */
export const SIGNED_IN_HOME = '/account'

/** The pages a signed-in user never goes back to: they only lead on to the application. */
const SIGN_IN_PAGES: readonly string[] = ['/', '/login', '/register']

export type BackTarget =
    { readonly kind: 'back' } | { readonly kind: 'replace'; readonly to: string }

export interface BackInput {
    /** `history.state.back`: vue-router's record of the previous entry, null when there is none. */
    readonly back: unknown
    readonly signedIn: boolean
}

const pathOf = (address: string): string => address.replace(/[?#].*$/, '')

/**
 * The header's Back button: the previous entry when it is a page of the application (for whoever
 * is signed in, not a sign-in page); otherwise the visitor's home, replacing the current entry.
 */
export function resolveBackTarget({ back, signedIn }: BackInput): BackTarget {
    const previous = safeRedirectTarget(back)
    const usable = previous !== null && !(signedIn && SIGN_IN_PAGES.includes(pathOf(previous)))
    if (usable) return { kind: 'back' }
    return { kind: 'replace', to: signedIn ? SIGNED_IN_HOME : '/' }
}
