import type { HttpContext, WsContext } from '#vendor/types/types.js'

/**
 * Returns the typed payload of the context.
 * The payload type is inferred from the context's generic parameter.
 * Assumes validation has already run in server.ts
 */
export function getTypedPayload<TPayload>(
    context: HttpContext<TPayload> | WsContext<TPayload>,
): TPayload {
    const payload = 'httpData' in context ? context.httpData.payload : context.wsData.payload

    if (payload === null) {
        throw new Error('Payload is missing')
    }

    // Runtime validation happens before this helper is called.
    return payload as TPayload
}
