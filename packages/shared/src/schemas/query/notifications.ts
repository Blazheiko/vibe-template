import { type } from '@arktype/type'
import { NOTIFICATIONS_PAGE_DEFAULT, NOTIFICATIONS_PAGE_MAX } from '../../notifications/catalog.js'
import { cursorPageQueryFields } from './common.js'
import type { QueryInputOf } from './types.js'

// GET /notifications. A cursor page, newest first: `cursor` is the `nextCursor` of the previous
// page. `unread=1` lists only the unread ones.
export const ListNotificationsQuerySchema = type({
    'unread?': "'1'",
    ...cursorPageQueryFields({
        defaultLimit: NOTIFICATIONS_PAGE_DEFAULT,
        maxLimit: NOTIFICATIONS_PAGE_MAX,
    }),
    '+': 'reject',
})

export type ListNotificationsQuery = typeof ListNotificationsQuerySchema.infer
export type ListNotificationsQueryInput = QueryInputOf<typeof ListNotificationsQuerySchema>
