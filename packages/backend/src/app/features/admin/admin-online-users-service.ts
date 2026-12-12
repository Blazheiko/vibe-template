import type { Role } from 'shared/access'
import { toIsoDateTime, type EntityId, type IsoDateTime } from 'shared/brand'
import { userRepository } from '#app/shared/user/user-repository.js'
import { wsConnectionRegistry } from '#app/websocket/ws-connection-registry.js'
import { toEntityId, UserId } from '#app/shared/domain/ids.js'

export interface AdminOnlineUserItem {
    id: EntityId
    name: string
    email: string
    appType: 'web' | 'pwa'
    userAgent: string
    connectionsCount: number
}

export interface AdminOnlineUserDetail {
    id: EntityId
    name: string
    email: string
    phone: string | null
    role: Role
    createdAt: IsoDateTime
    isOnline: boolean
    appType: 'web' | 'pwa' | null
    userAgent: string | null
    connections: {
        uuid: string
        ip: string
        userAgent: string
        appType: 'web' | 'pwa'
    }[]
}

export const adminOnlineUsersService = {
    async listOnlineUsers(): Promise<AdminOnlineUserItem[]> {
        const onlineUsers = wsConnectionRegistry.getOnlineUsers()
        if (onlineUsers.length === 0) return []

        const users = await userRepository.findAdminOnlineUsersByIds(
            onlineUsers.map((entry) => UserId.of(entry.userId)),
        )
        const metaById = new Map(onlineUsers.map((entry) => [entry.userId, entry]))

        return users
            .map((user) => {
                const meta = metaById.get(String(user.id))
                if (meta === undefined) return null
                return {
                    id: toEntityId(user.id),
                    name: user.name,
                    email: user.email ?? '',
                    appType: meta.appType,
                    userAgent: meta.userAgent,
                    connectionsCount: meta.connectionsCount,
                }
            })
            .filter((item): item is AdminOnlineUserItem => item !== null)
    },

    async getOnlineUserDetail(userId: UserId): Promise<AdminOnlineUserDetail | undefined> {
        const user = await userRepository.findAdminUserDetailById(userId)
        if (user === undefined) return undefined

        const meta = wsConnectionRegistry.getOnlineUserMeta(String(userId))

        return {
            id: toEntityId(user.id),
            name: user.name,
            email: user.email ?? '',
            phone: user.phone,
            role: user.role,
            createdAt: toIsoDateTime(user.createdAt),
            isOnline: meta !== undefined,
            appType: meta?.appType ?? null,
            userAgent: meta?.userAgent ?? null,
            connections: meta?.connections ?? [],
        }
    },

    async getOnlineUserSnapshot(userId: string): Promise<AdminOnlineUserItem | null> {
        const meta = wsConnectionRegistry.getOnlineUserMeta(userId)
        if (meta === undefined) return null

        const users = await userRepository.findAdminOnlineUsersByIds([UserId.of(userId)])
        const user = users.at(0)
        if (user === undefined) return null

        return {
            id: toEntityId(user.id),
            name: user.name,
            email: user.email ?? '',
            appType: meta.appType,
            userAgent: meta.userAgent,
            connectionsCount: meta.connectionsCount,
        }
    },
}
