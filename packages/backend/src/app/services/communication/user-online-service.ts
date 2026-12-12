import { userOnlineRepository } from '#app/shared/communication/user-online-repository.js'
import type { UserOnlineInsert } from '#app/shared/communication/user-online-repository.js'
import logger from '#vendor/utils/logger.js'
import type { UserId } from '#app/shared/domain/ids.js'
import type { Milliseconds } from 'shared/brand'

interface TrackConnectedInput {
    userId: UserId
    sessionId: string
    socketUuid: string
    role: UserOnlineInsert['role']
    typeApp: UserOnlineInsert['typeApp']
    ipAddress: string
    userAgent: string
    connectedAt: Date
    isFirstConnection: boolean
}

interface TrackDisconnectedInput {
    socketUuid: string
    disconnectedAt: Date
    closeCode: number
    connectionDurationMs: Milliseconds
    isLastConnection: boolean
}

export const userOnlineService = {
    async trackConnected(input: TrackConnectedInput): Promise<void> {
        await userOnlineRepository.create({
            userId: input.userId,
            sessionId: input.sessionId,
            socketUuid: input.socketUuid,
            role: input.role,
            typeApp: input.typeApp,
            ipAddress: input.ipAddress,
            userAgent: input.userAgent,
            connectedAt: input.connectedAt,
            isFirstConnection: input.isFirstConnection,
        })
    },

    async trackDisconnected(input: TrackDisconnectedInput): Promise<void> {
        const found = await userOnlineRepository.completeBySocketUuid(input.socketUuid, {
            disconnectedAt: input.disconnectedAt,
            closeCode: input.closeCode,
            connectionDurationMs: input.connectionDurationMs,
            isLastConnection: input.isLastConnection,
        })
        if (!found) {
            logger.warn(
                { socketUuid: input.socketUuid },
                'user_online: no record found on disconnect',
            )
        }
    },
}
