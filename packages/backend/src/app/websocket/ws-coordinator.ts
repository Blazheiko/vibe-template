import { ms, nowUnixMs } from 'shared/brand'
import type { MyWebSocket, UserConnection } from '#vendor/types/types.js'
import { parseUserId } from '#app/domain/ids.js'
import { presentedSessionTokenOf, sessionIdOf } from '#app/domain/secrets.js'
import { wsConnectionRegistry } from '#app/websocket/ws-connection-registry.js'
import { announceSessionListChanged } from '#app/services/communication/session-list-announcer.js'
import { touchSessionFromWs } from '#vendor/utils/session/ws-session-touch.js'
import { adminWsChannelService } from '#app/services/admin/admin-ws-channel-service.js'
import { userOnlineService } from '#app/services/communication/user-online-service.js'
import { wsPresenceService } from '#app/services/communication/ws-presence-service.js'
import { userRoleService } from '#app/services/user/user-role-service.js'
import { wsSessionRevocation } from '#app/services/auth/ws-session-revocation.js'
import logger from '#vendor/utils/logger.js'
import { endSessionExpired } from '#vendor/utils/network/ws-session-expired.js'
import { sendConnectionReady } from '#vendor/utils/network/ws-service-events.js'

// feat-124: the connect INSERT of each open connection's user_online row, by socket uuid. It is
// not awaited; a disconnect that came first would UPDATE nothing and leave the row open for ever,
// so the disconnect waits for it to settle. feat-128: a failed INSERT may still have committed
// (a timeout or a reset connection after the COMMIT reached the server), so the disconnect UPDATE
// runs whatever the INSERT answered; when there really is no row it finds none and only warns.
const onlineRows = new Map<string, Promise<void>>()

// feat-138 (sixth review L12): the disconnect UPDATEs still running. The shutdown closes every
// socket (closeAllWs) and then ends the pool; it drains these first, or pool.end() cuts them and
// the rows stay open.
const pendingDisconnects = new Set<Promise<void>>()

/**
 * Waits for the user_online disconnects still running, at most `timeoutMs`. True when all of
 * them settled, false at the deadline (the shutdown goes on; those rows stay open).
 */
const drainDisconnects = async (timeoutMs: number): Promise<boolean> => {
    if (pendingDisconnects.size === 0) return true
    let timer: ReturnType<typeof setTimeout> | undefined
    const deadline = new Promise<false>((resolve) => {
        timer = setTimeout(() => {
            resolve(false)
        }, timeoutMs)
    })
    try {
        return await Promise.race([
            Promise.allSettled([...pendingDisconnects]).then(() => true as const),
            deadline,
        ])
    } finally {
        clearTimeout(timer)
    }
}

/**
 * Guards below narrow `userId`/`sessionId` from `string | undefined`
 * (as declared in `UserConnection`) to `string`. The transport layer
 * (`onOpen` in ws-handlers.ts) already rejects connections without auth
 * data, so these branches should never fire — they exist solely for
 * TypeScript type narrowing.
 */
const handleConnected = async (ws: MyWebSocket, userData: UserConnection): Promise<void> => {
    const { userId } = userData
    if (userId === undefined || userData.sessionId === undefined) return
    // feat-273: the session id as the registry keeps it.
    const sessionId = sessionIdOf(userData.sessionId)
    // feat-271 (Р13): the id the upgrade checked, read by its brand constructor once. feat-272:
    // one that is not a row id is logged and its socket closed, as a revoked session is; a bare
    // return would leave an unregistered socket open.
    const ownerId = parseUserId(userId)
    if (ownerId === null) {
        logger.warn(
            { socketUuid: userData.uuid },
            'WS connection closed at connect: its user id is not a row id',
        )
        try {
            endSessionExpired(ws)
        } catch (err) {
            logger.error(
                { err, socketUuid: userData.uuid },
                'Error closing a WS with a bad user id',
            )
        }
        return
    }
    const connectedAt = new Date()

    // feat-210: until the reads below answer, the connection is in no list a revocation closes.
    // It is noted as "being opened" first, so a logout or a rotation that runs meanwhile marks
    // it; one that ran before this line is seen by the reads themselves.
    // The vendor connection keeps the token as text; the app reads it as a SessionToken (Р13).
    const userToken = presentedSessionTokenOf(userData.userToken)
    const settle = wsConnectionRegistry.beginConnecting(userId, userData.uuid, sessionId, userToken)
    let access: Awaited<ReturnType<typeof userRoleService.findAccess>>
    let sessionStored: boolean
    let revokedMeanwhile: boolean
    try {
        ;[access, sessionStored] = await Promise.all([
            userRoleService.findAccess(ownerId),
            // A logout of one session deletes its stored record and rotates nothing.
            userToken === undefined
                ? Promise.resolve(false)
                : wsSessionRevocation.isSessionStored(sessionId, userToken),
        ])
        // feat-243 (review 2026-11-21): a role change signalled while the role was read is not
        // seen by wsRoleSync (this connection is not registered yet); it marked the connection,
        // which reads its role again. Still in the connecting list, so a revocation meanwhile
        // marks it too; from the last read to the registration nothing is awaited.
        while (
            access !== undefined &&
            wsConnectionRegistry.takeConnectingRoleStale(userData.uuid)
        ) {
            access = await userRoleService.findAccess(ownerId)
        }
    } finally {
        revokedMeanwhile = settle()
    }
    // feat-107: the socket may have closed while the role was read. A closed socket must not
    // enter the registry; its close handler has already run and will not take it out again.
    if (userData.closed === true) return
    // feat-209: the session may have been revoked after the upgrade was let in and before this
    // read. The flow that revoked it closed the connections in the registry, and this one was
    // not there yet: registered now, it would stay open until the periodic re-check. From here
    // to the registration nothing is awaited, so a revocation committed after this read finds
    // the connection in the registry. feat-210: the same for a logout of one session, which
    // rotates nothing: its stored session is gone, or the logout marked this connection.
    if (
        revokedMeanwhile ||
        !sessionStored ||
        access === undefined ||
        access.sessionToken !== userToken
    ) {
        logger.info(
            { userId, socketUuid: userData.uuid },
            'WS connection closed at connect: its session was revoked meanwhile',
        )
        try {
            endSessionExpired(ws)
        } catch (err) {
            logger.error({ err, userId, socketUuid: userData.uuid }, 'Error closing a revoked WS')
        }
        return
    }
    userData.role = access.role

    const sessionWasOnline = wsConnectionRegistry.hasSessionConnection(userId, sessionId)
    const isFirstConnection = wsConnectionRegistry.registerConnection(userId, userData.uuid, ws, {
        ip: userData.ip,
        userAgent: userData.userAgent,
        appType: userData.appType,
        sessionId,
        userToken,
    })
    // feat-232: registered, so events to this user reach the socket from now on; the client reads
    // the state those events keep (the profile) after this signal (review 2026-11-19).
    sendConnectionReady(ws, userData)
    // feat-233: the first socket of a session turns its "online" badge on (Р12), and opening the
    // socket counts as activity of the session (Р4).
    if (!sessionWasOnline) announceSessionListChanged(userId)
    void touchSessionFromWs(userData)
    const connectSettled = userOnlineService
        .trackConnected({
            userId: ownerId,
            sessionId,
            socketUuid: userData.uuid,
            role: userData.role,
            typeApp: userData.appType,
            ipAddress: userData.ip,
            userAgent: userData.userAgent,
            connectedAt,
            isFirstConnection,
        })
        .catch((error: unknown) => {
            logger.error(
                { err: error, userId, socketUuid: userData.uuid },
                'user_online: failed to track connect',
            )
        })
    onlineRows.set(userData.uuid, connectSettled)

    if (isFirstConnection) {
        await wsPresenceService.onUserConnected({
            userId,
            sessionId,
            uuid: userData.uuid,
            ip: userData.ip,
            userAgent: userData.userAgent,
            timestamp: connectedAt.getTime(),
            ws,
        })
    }
}

const handleDisconnected = async (
    _ws: MyWebSocket,
    userData: UserConnection,
    code: number,
): Promise<void> => {
    const { userId } = userData
    if (userId === undefined || userData.sessionId === undefined) return
    const sessionId = sessionIdOf(userData.sessionId)
    const disconnectedAt = new Date()

    // Remove the closed socket from the in-memory registry FIRST, synchronously.
    // uWS already invalidated the socket by the time onClose fires; if we await
    // anything before unregistering, broadcast loops can still pick up the dead
    // socket and crash on `.send()` with "Invalid access of closed uWS.WebSocket".
    const isLastConnection = wsConnectionRegistry.unregisterConnection(userId, userData.uuid)
    // feat-233: the last socket of a session turns its "online" badge off.
    if (!wsConnectionRegistry.hasSessionConnection(userId, sessionId)) {
        announceSessionListChanged(userId)
    }

    adminWsChannelService.handleConnectionClosed(_ws)

    const connectSettled = onlineRows.get(userData.uuid)
    onlineRows.delete(userData.uuid)
    const connectionDurationMs = ms(Math.max(0, nowUnixMs() - userData.timeStart))
    // A connection that closed before its row was tracked (while its role was read) has none.
    if (connectSettled !== undefined) {
        const disconnect: Promise<void> = connectSettled
            .then(async () => {
                await userOnlineService.trackDisconnected({
                    socketUuid: userData.uuid,
                    disconnectedAt,
                    closeCode: code,
                    connectionDurationMs,
                    isLastConnection,
                })
            })
            .catch((error: unknown) => {
                logger.error(
                    { err: error, userId, socketUuid: userData.uuid },
                    'user_online: failed to track disconnect',
                )
            })
        pendingDisconnects.add(disconnect)
        void disconnect.finally(() => {
            pendingDisconnects.delete(disconnect)
        })
    }

    if (isLastConnection) {
        await wsPresenceService.onUserDisconnected({
            userId,
            sessionId,
            uuid: userData.uuid,
            code,
            timestamp: disconnectedAt.getTime(),
        })
    }
}

export const websocketCoordinator = {
    handleConnected,
    handleDisconnected,
    drainDisconnects,
}

/** For tests: the user_online rows still tracked. */
export const __onlineRowsForTests = onlineRows
