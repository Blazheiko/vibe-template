import { appWsUrl } from '#config/ws-url.js'

/** The WebSocket address the API hands to clients (config/ws-url.ts). */
export function getWsUrl(): string {
    return appWsUrl()
}
