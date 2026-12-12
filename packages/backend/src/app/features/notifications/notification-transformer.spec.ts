import { describe, expect, it } from 'vitest'
import { NotificationItemSchema } from 'shared/responses'
import { NOTIFICATION_KINDS, NOTIFICATION_KIND_NAMES } from 'shared/notifications'
import type { NotificationKind, NotificationParamsMap } from 'shared/notifications'
import type { NotificationId } from '#app/shared/domain/ids.js'
import type { NotificationRow } from './notification-repository.js'
import { uid } from '../../../test-support/ids.js'

import { notificationTransformer } from './notification-transformer.js'

// Valid params of the kinds that carry any; every other kind carries none.
const PARAMS: Partial<{ [K in NotificationKind]: NotificationParamsMap[K] }> = {
    'security.new_sign_in': { device: 'Firefox on Linux' },
    'security.method_added': { provider: 'github' },
    'security.method_removed': { provider: 'gitlab' },
    'security.session_revoked': { device: 'Safari on iOS' },
}

const rowOf = (kind: NotificationKind): NotificationRow => ({
    id: 5n as NotificationId,
    userId: uid(7),
    kind,
    category: NOTIFICATION_KINDS[kind].category,
    params: PARAMS[kind] ?? {},
    link: NOTIFICATION_KINDS[kind].link,
    createdAt: new Date('2026-11-20T10:00:00.000Z'),
    readAt: null,
})

describe('notificationTransformer', () => {
    // GET /notifications answered 500 for a stored kind the response schema had no
    // branch for (the 7 MFA/passkey kinds). Every kind the catalog lets the service write must
    // serialize into an item the response schema accepts.
    it.each(NOTIFICATION_KIND_NAMES)('serializes %s into a valid item', (kind) => {
        const item = notificationTransformer.serialize(rowOf(kind))
        const checked = NotificationItemSchema(item)
        expect(checked).toEqual(item)
    })

    it('sends the id as a string and the dates as ISO strings, without the user id', () => {
        const row = { ...rowOf('security.new_sign_in'), readAt: new Date('2026-11-21T08:00:00Z') }
        expect(notificationTransformer.serialize(row)).toEqual({
            id: '5',
            kind: 'security.new_sign_in',
            category: 'security',
            params: { device: 'Firefox on Linux' },
            link: '/account#sessions',
            createdAt: '2026-11-20T10:00:00.000Z',
            readAt: '2026-11-21T08:00:00.000Z',
        })
    })

    // The transformer names each field of the answer: a column added to the table reaches no
    // client until it is added here on purpose (the response check is the last line, not the first).
    it('leaves out a column the transformer does not name', () => {
        const row = { ...rowOf('security.new_sign_in'), internalNote: 'not for the client' }
        const item = notificationTransformer.serialize(row)

        expect(Object.keys(item).sort()).toEqual(
            ['category', 'createdAt', 'id', 'kind', 'link', 'params', 'readAt'].sort(),
        )
        expect(JSON.stringify(item)).not.toContain('not for the client')
    })
})
