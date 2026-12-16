import { callApi } from '@/utils/api-client'
import type { UpdateNotificationPreferenceInput } from 'shared/schemas'
import { notificationContracts } from 'shared/contracts'

// The notification center.
export const notificationsApi = {
    // `cursor` is the `nextCursor` of the page before; absent for the first page.
    list: (query: { unread?: boolean; cursor?: string; limit?: number } = {}) =>
        callApi(notificationContracts.list, {
            query: {
                ...(query.unread === true ? { unread: '1' as const } : {}),
                ...(query.cursor !== undefined ? { cursor: query.cursor } : {}),
                ...(query.limit !== undefined ? { limit: query.limit } : {}),
            },
        }),
    unreadCount: () => callApi(notificationContracts.unreadCount),
    markRead: (id: string) => callApi(notificationContracts.markRead, { params: { id }, body: {} }),
    readAll: (upTo: string) => callApi(notificationContracts.readAll, { body: { upTo } }),
    getPreferences: () => callApi(notificationContracts.getPreferences),
    updatePreference: (body: UpdateNotificationPreferenceInput) =>
        callApi(notificationContracts.updatePreference, { body }),
}
