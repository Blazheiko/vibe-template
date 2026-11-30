/**
 * feat-295 (Р4): the one header of the application and its variants.
 * - `admin`: `/admin/*` — the "Admin Panel" title and the way out of the admin area;
 * - `app`: whoever is signed in, on every other page, public ones included;
 * - `public`: an anonymous visitor — the logo and Back (or Home), nothing else.
 * A recovery session gets `app` without the navigation, the bell and the connection status; its
 * logo leads to the account page, the only one it may open, and it has no Back (feat-306).
 */
import { resolveSignedInTarget, SIGNED_IN_HOME } from '@/utils/navigation-target'

export type HeaderVariant = 'admin' | 'app' | 'public'

export interface HeaderModel {
    readonly variant: HeaderVariant
    /** Where the logo leads. */
    readonly home: string
    readonly back: boolean
    /** The Support link: a recovery session may open only its account page. */
    readonly nav: boolean
    readonly bell: boolean
    readonly connection: boolean
    readonly menu: boolean
    /** feat-296 (Р13): the menu's Dashboard item, not for a recovery session. */
    readonly dashboardItem: boolean
}

export interface HeaderInput {
    /** `meta.hideHeader`: only `/` and `/login` (the sign-in page). */
    readonly hideHeader: boolean
    /** The route is in the admin area. */
    readonly admin: boolean
    /** feat-296 (Р6): the route is `/dashboard`, where the logo replaces Back. */
    readonly dashboard: boolean
    readonly signedIn: boolean
    readonly recovery: boolean
}

export function headerModel({
    hideHeader,
    admin,
    dashboard,
    signedIn,
    recovery,
}: HeaderInput): HeaderModel | null {
    if (hideHeader) return null
    if (!signedIn) {
        return {
            variant: 'public',
            home: '/',
            back: true,
            nav: false,
            bell: false,
            connection: false,
            menu: false,
            dashboardItem: false,
        }
    }
    const live = !recovery
    return {
        variant: admin ? 'admin' : 'app',
        home: recovery
            ? resolveSignedInTarget({
                  redirectQuery: undefined,
                  storedOAuthTarget: null,
                  recovery: true,
                  kind: 'start',
              })
            : SIGNED_IN_HOME,
        back: live && !admin && !dashboard,
        nav: live,
        bell: live,
        connection: live,
        menu: true,
        dashboardItem: live,
    }
}

export type SocketStatus = 'OPEN' | 'CONNECTING' | 'CLOSED'

/**
 * Р10: the connection status shows only a problem. The first CONNECTING is not one; after the
 * socket has opened once, CONNECTING means reconnecting and CLOSED offline.
 */
export function connectionIndicator(
    status: SocketStatus,
    everOpened: boolean,
): 'reconnecting' | 'offline' | null {
    if (!everOpened || status === 'OPEN') return null
    return status === 'CONNECTING' ? 'reconnecting' : 'offline'
}
