import { isSessionPublicId } from '#vendor/utils/session/session-public-id.js'

/**
 * A place in the session index, ordered by (createdAt desc, publicId desc): Redis
 * orders equal scores of ZREVRANGEBYSCORE in reverse lexicographic order of the members.
 */
export interface IndexPosition {
    createdAtMs: number
    publicId: string
}

/** The cursor format of the session list (vendor/utils/db/keyset): its tag and version. */
export const SESSION_CURSOR_FORMAT = 'sessions.v1'

/** The key parts of a position, for encodeCursor: `createdAt` in decimal, the public id. */
export const sessionPositionParts = (position: IndexPosition): string[] => [
    String(position.createdAtMs),
    position.publicId,
]

const CREATED_AT_TEXT = /^(0|[1-9]\d{0,15})$/

/** The position the parts of a cursor name, or null when they are not one this server gives out. */
export const sessionPositionOf = (parts: readonly string[]): IndexPosition | null => {
    const [createdAt, publicId, ...rest] = parts
    if (rest.length > 0 || createdAt === undefined || publicId === undefined) return null
    if (!CREATED_AT_TEXT.test(createdAt)) return null
    const createdAtMs = Number(createdAt)
    if (!Number.isSafeInteger(createdAtMs) || !isSessionPublicId(publicId)) return null
    return { createdAtMs, publicId }
}

/** Whether `a` comes after `b` in the index order (createdAt desc, publicId desc). */
export const isAfter = (a: IndexPosition, b: IndexPosition): boolean =>
    a.createdAtMs < b.createdAtMs || (a.createdAtMs === b.createdAtMs && a.publicId < b.publicId)
