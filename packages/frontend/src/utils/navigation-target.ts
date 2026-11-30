import { normalizeRoutePath } from '@/utils/route-path'
import { safeRedirectTarget } from '@/utils/safe-redirect'

/**
 * feat-295, feat-296 (Р6, Р13): where the navigation of a signed-in user starts: the sign-in, the
 * logo, the menu, the way out of the admin area and Back with nowhere to go back to.
 */
export const SIGNED_IN_HOME = '/dashboard'

/**
 * Р13: the account page, where only the actions about the account lead: a recovery session (its
 * recovery wizard), the staff MFA refusal, the verified email, "My account" and the backend's
 * emails. Anything else starts at `SIGNED_IN_HOME`; `navigation-whitelist.spec.ts` keeps it so.
 */
const ACCOUNT_PAGE = '/account'

/**
 * feat-306: the home of a session, where the header's logo leads and where a recovery session
 * starts whatever the address: the account page for a recovery session (the only page it may
 * open), `SIGNED_IN_HOME` otherwise.
 */
export const signedInHome = (recovery: boolean): string =>
    recovery ? ACCOUNT_PAGE : SIGNED_IN_HOME

/**
 * How the session came to be: a form sign-in (`form`), a start with a valid session on a sign-in
 * page, the return of an OAuth sign-in (`/?oauth=success`) included (`start`), or the
 * confirmation of an OAuth link (`link`).
 */
export type SignInKind = 'form' | 'start' | 'link'

export interface SignedInInput {
    /** `route.query.redirect`: whoever builds the link controls it. */
    readonly redirectQuery: unknown
    /** The target kept in the tab across an OAuth round trip (`takePostSignInTarget`). */
    readonly storedOAuthTarget: unknown
    readonly recovery: boolean
    readonly kind: SignInKind
}

/**
 * Р13: where a sign-in ends. A recovery session opens its account page. A form sign-in goes to a
 * safe `?redirect=` (the OAuth target of an unfinished sign-in is not its own); a start (an
 * OAuth return included) to a safe `?redirect=`, then the kept OAuth target; an OAuth link
 * confirmation to the kept target. Otherwise the dashboard.
 */
export function resolveSignedInTarget({
    redirectQuery,
    storedOAuthTarget,
    recovery,
    kind,
}: SignedInInput): string {
    if (recovery) return signedInHome(true)
    const redirect = kind === 'link' ? null : safeRedirectTarget(redirectQuery)
    const stored = kind === 'form' ? null : safeRedirectTarget(storedOAuthTarget)
    return redirect ?? stored ?? SIGNED_IN_HOME
}

export interface GuardInput {
    readonly path: string
    readonly requiresAuth: boolean
    readonly recovery: boolean
}

/**
 * Р13 (feat-245 Р8): a recovery session may open only its account page among the protected
 * routes; every other one answers 403 `recovery_session`. Returns where to go instead, or null.
 */
export function recoveryGuardTarget({ path, requiresAuth, recovery }: GuardInput): string | null {
    if (!requiresAuth || !recovery) return null
    return normalizeRoutePath(path) === ACCOUNT_PAGE ? null : ACCOUNT_PAGE
}

/** The pages a signed-in user never goes back to: they only lead on to the application. */
const SIGN_IN_PAGES: readonly string[] = ['/', '/login', '/register']

/**
 * Whether a path is a sign-in page, in every spelling the router opens it for (feat-306:
 * `/Login`, `/login/`): a start with a valid session there goes on, Back never returns there.
 */
export const isSignInPage = (path: string): boolean =>
    SIGN_IN_PAGES.includes(normalizeRoutePath(path))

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
    const usable = previous !== null && !(signedIn && isSignInPage(pathOf(previous)))
    if (usable) return { kind: 'back' }
    return { kind: 'replace', to: signedIn ? SIGNED_IN_HOME : '/' }
}
