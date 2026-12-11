// The WebSocket message kinds and envelope of the app's client, with no Vue and no library behind
// it; the connection itself (heartbeat, token refresh, handshake back-off) is not here. The
// external API playground (github.com/Blazheiko/api-playground) keeps a copy: a protocol change is
// copied there by hand.

export type WsMessageKind = 'service-error' | 'broadcast' | 'service' | 'api' | 'unknown'

/**
 * The service events the server sends (backend vendor/utils/network/ws-handlers.ts): a fixed set
 * of the transport, not routes (ADR 0006, decision 5). The heartbeat is not one of them: it is
 * the plain text `ping` → `pong`, outside JSON.
 */
export type WsServiceEvent =
    | 'service:connection_established'
    /**
     * The server registered this socket, so events to its user reach it from now on.
     * `connection_established` comes earlier, before the session and role checks; state pushed by
     * events (the profile) is read again after this one, not after the browser's `open`.
     */
    | 'service:connection_ready'
    | 'service:error'

/** The name after `service:` of a service event the client handles, e.g. `connection_established`. */
export type WsServiceHandlerName =
    Exclude<WsServiceEvent, 'service:error'> extends `service:${infer N}` ? N : never

/**
 * Routes an incoming WS message. An API response echoes the request event, which carries
 * the configured prefix (`api/...`, `v1/...`), so it is recognised by its pending request,
 * not by a hard-coded `api` prefix.
 */
export const classifyWsMessage = (event: string, isPending: boolean): WsMessageKind => {
    if (event === 'service:error') return 'service-error'
    if (event.startsWith('broadcast:')) return 'broadcast'
    if (event.startsWith('service:')) return 'service'
    return isPending ? 'api' : 'unknown'
}

export {
    isWsBroadcast,
    type WsBroadcastEnvelope,
    type WsConnectionEstablishedData,
    type WsErrorBody,
    type WsIncomingMessage,
    type WsReplyEnvelope,
    type WsReplyStatus,
    type WsRequestEnvelope,
} from './envelope.js'
