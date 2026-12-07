// The playground talks to a backend whose routes live under API_PATH_PREFIX.
// vite.config.ts compiles it in as VITE_API_PATH_PREFIX (default "api"), so the route list, the health
// check and the dev proxy do not assume /api.
import { normalizeApiPrefix } from 'shared/api-prefix'

export { normalizeApiPrefix }

export const API_PATH_PREFIX = normalizeApiPrefix(import.meta.env.VITE_API_PATH_PREFIX)

/** `<baseUrl>/<prefix>/<path>`; an empty baseUrl gives a same-origin path (dev proxy). */
export const apiUrl = (baseUrl: string, path: string, prefix: string = API_PATH_PREFIX): string =>
    `${baseUrl.trim().replace(/\/+$/, '')}/${prefix}/${path.replace(/^\/+/, '')}`

/** http → ws, https → wss (never https → ws://). */
export const toWsUrl = (httpUrl: string): string =>
    httpUrl
        .trim()
        .replace(/^https:\/\//i, 'wss://')
        .replace(/^http:\/\//i, 'ws://')
