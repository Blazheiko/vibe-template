import { type, type Type } from '@arktype/type'

import { defaultValidator } from '#vendor/validation/index.js'
import type { WsMessage } from '#vendor/types/types.js'

// eslint-disable-next-line local/no-brand-cast -- ArkType infers payload differently from WsMessage
const WsMessageSchema = type({
    payload: 'Record<string, unknown> | null',
    event: 'string',
    // The request id the reply echoes (ADR 0006): the client's, opaque to the server.
    'id?': '0 < string <= 64',
    timestamp: 'number',
    // ArkType validates this expression correctly, but its inferred TS payload type
    // does not line up with WsMessage without an explicit bridge.
}) as unknown as Type<WsMessage>

export const wsMessageValidator = defaultValidator(WsMessageSchema)
