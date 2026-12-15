import { describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
    process.env['APP_KEY'] ??= 'k'.repeat(16) + '3f9a1c7e5b2d4f60'
})

const { SESSION_CURSOR_VERSION, isAfter, sessionPositionOf, sessionPositionParts } =
    await import('./session-page-cursor.js')
const { decodeCursor, encodeCursor } = await import('#vendor/utils/db/keyset.js')
const { sessionPublicId, isSessionPublicId } = await import('./session-public-id.js')

const ID = 'AbCdEfGhIjKlMnOpQrSt_-'
const decode = (cursor: string) => decodeCursor(cursor, SESSION_CURSOR_VERSION, sessionPositionOf)

describe('session page cursor (feat-233, Р7)', () => {
    it('round-trips a position as an opaque keyset cursor', () => {
        const position = { createdAtMs: 1_763_500_000_123, publicId: ID }
        const cursor = encodeCursor(SESSION_CURSOR_VERSION, sessionPositionParts(position))
        expect(cursor).toMatch(/^v1\.[\w-]+$/)
        expect(decode(cursor)).toEqual(position)
    })

    it.each([
        ['the format before the keyset cursor', Buffer.from(`1:${ID}`).toString('base64url')],
        ['one part', [`1763500000000`]],
        ['short public id', ['1763500000000', 'abc']],
        ['negative time', ['-1', ID]],
        ['leading zero', ['0123', ID]],
        ['too large', ['99999999999999999', ID]],
        ['extra part', ['1', ID, 'x']],
    ])('refuses a cursor it never gave out: %s', (_, value) => {
        const cursor =
            typeof value === 'string' ? value : encodeCursor(SESSION_CURSOR_VERSION, value)
        expect(decode(cursor)).toBeNull()
    })

    it('orders by createdAt desc, then publicId desc', () => {
        const at = (createdAtMs: number, publicId: string) => ({ createdAtMs, publicId })
        expect(isAfter(at(1, 'b'.repeat(22)), at(2, 'a'.repeat(22)))).toBe(true)
        expect(isAfter(at(2, 'a'.repeat(22)), at(2, 'b'.repeat(22)))).toBe(true)
        expect(isAfter(at(2, 'b'.repeat(22)), at(2, 'b'.repeat(22)))).toBe(false)
        expect(isAfter(at(3, 'a'.repeat(22)), at(2, 'z'.repeat(22)))).toBe(false)
    })
})

describe('session public id (feat-233, Р5)', () => {
    it('is 22 base64url characters, stable per session id and not the id itself', () => {
        const id = crypto.randomUUID()
        const publicId = sessionPublicId(id)
        expect(isSessionPublicId(publicId)).toBe(true)
        expect(sessionPublicId(id)).toBe(publicId)
        expect(sessionPublicId(crypto.randomUUID())).not.toBe(publicId)
        expect(publicId).not.toContain(id.slice(0, 8))
    })
})
