// Constructors of the branded row ids (ADR 0007). Each row id is declared once in
// database/ids.ts (`defineRowId`) and re-exported here with its constructors: `UserId.parse(raw)`
// for text from outside (a path, a query, a session), `UserId.of(raw)` for an id the app or the
// database wrote itself. A row read from the database is branded by its column type already.
//
// No # imports in app/shared/domain: database/schema.ts may import these modules with a
// relative path, and drizzle-kit loads the schema without the aliases.

import { nanoid } from 'nanoid'
import type { EntityId } from 'shared/brand'

import type { RowId, SmsChallengeId } from '../../../database/ids.js'

export * from '../../../database/ids.js'

/**
 * A new SMS challenge id, the default of sms_auth_challenges.id (a nanoid of 21
 * characters, within the varchar(24) parseSmsChallengeId accepts).
 */
export const newSmsChallengeId = (): SmsChallengeId => nanoid<SmsChallengeId>()

/**
 * The id of an SMS challenge as a client sends it back, or null. The ids are nanoids of up to 24
 * characters (sms_auth_challenges.id is varchar(24)): any other text names no challenge.
 */
export const parseSmsChallengeId = (raw: string | null | undefined): SmsChallengeId | null =>
    typeof raw === 'string' && /^[\w-]{1,24}$/.test(raw) ? (raw as SmsChallengeId) : null

/** The decimal text of a row id, as it goes into a response, a session or a WS payload. */
export const toEntityId = (id: RowId): EntityId => String(id) as EntityId
