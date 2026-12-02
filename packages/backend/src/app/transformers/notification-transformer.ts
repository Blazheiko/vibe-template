import type { NotificationItem } from 'shared/responses'
import { toIsoDateTime, toIsoDateTimeOrNull } from 'shared/brand'
import { toEntityId } from '#app/domain/ids.js'

import type { NotificationRow } from '#app/repositories/index.js'

// The kind-dependent part of an item: one member per kind, with its category and params.
type NotificationContent = NotificationItem extends infer I
    ? I extends NotificationItem
        ? Pick<I, 'kind' | 'category' | 'params'>
        : never
    : never

// feat-236 (Р1): the wire shape of a notification. Ids as strings, dates as ISO strings. The
// row's kind, category and params were checked against the catalog when it was written; the
// response schema checks them again on the way out.
export const notificationTransformer = {
    serialize(row: NotificationRow): NotificationItem {
        // feat-321: the cast only ties `params` to its `kind` (a jsonb column cannot say which);
        // the kinds and categories are typed by the table, and the rest of the item is checked.
        // A kind the response schema lacks fails to compile in shared (NotificationItemCatalogChecks).
        const content = {
            kind: row.kind,
            category: row.category,
            params: row.params,
        } as NotificationContent
        return {
            id: toEntityId(row.id),
            ...content,
            link: row.link,
            createdAt: toIsoDateTime(row.createdAt),
            readAt: toIsoDateTimeOrNull(row.readAt),
        }
    },
}
