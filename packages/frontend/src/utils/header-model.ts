/**
 * feat-295 (Р4): the one header of the application and its variants.
 * - `admin`: `/admin/*` — the "Admin Panel" title and the way out of the admin area;
 * - `app`: whoever is signed in, on every other page, public ones included;
 * - `public`: an anonymous visitor — the logo and Back (or Home), nothing else.
 * A recovery session gets `app` without the navigation, the bell and the connection status.
 */
export type HeaderVariant = 'admin' | 'app' | 'public'

export interface HeaderModel {
    readonly variant: HeaderVariant
    readonly back: boolean
    /** The Support link: a recovery session may open only its account page. */
    readonly nav: boolean
    readonly bell: boolean
    readonly connection: boolean
    readonly menu: boolean
}

export interface HeaderInput {
    /** `meta.hideHeader`: only `/` and `/login` (the sign-in page). */
    readonly hideHeader: boolean
    /** The route is in the admin area. */
    readonly admin: boolean
    readonly signedIn: boolean
    readonly recovery: boolean
}

export function headerModel({
    hideHeader,
    admin,
    signedIn,
    recovery,
}: HeaderInput): HeaderModel | null {
    if (hideHeader) return null
    if (!signedIn) {
        return {
            variant: 'public',
            back: true,
            nav: false,
            bell: false,
            connection: false,
            menu: false,
        }
    }
    const live = !recovery
    return {
        variant: admin ? 'admin' : 'app',
        back: !admin,
        nav: live,
        bell: live,
        connection: live,
        menu: true,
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
