import configApp from '#config/app.js'

/** What the WebSocket address is made of: a slice of the app config. */
export interface WsUrlConfig {
    readonly env: string | undefined
    readonly domain: string
    readonly pathPrefix: string
}

/**
 * The WebSocket address the API hands to clients (`wss` in production). One function for the
 * address and for the CSP `connect-src` that must allow it (config/csp.ts), so the two cannot
 * diverge.
 */
export function wsUrlOf(config: WsUrlConfig): string {
    const protocol = config.env === 'production' || config.env === 'prod' ? 'wss' : 'ws'
    return `${protocol}://${config.domain}/${config.pathPrefix}/websocket`
}

/** The WebSocket address of this process's config. */
export const appWsUrl = (): string => wsUrlOf(configApp)
