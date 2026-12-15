import { Result } from 'better-result'
import type { CursorPage } from 'shared/responses'
import { asCursor } from '#app/shared/domain/wire.js'
import { type SessionToken, newSessionToken, sessionIdOf } from '#app/shared/domain/secrets.js'
import { CURRENT_SESSION_REASON } from 'shared/errors'
import type { SessionView } from 'shared'

import { userRepository } from '#app/shared/user/user-repository.js'
import { withTransaction } from '#database/transaction.js'
import { withRole, type UserAuditActor } from '#app/shared/audit/audit-actor.js'
import { auditService } from '#app/shared/audit/audit-service.js'
import { sessionTransformer } from './session-transformer.js'
import { retirePendingResets } from '#app/features/auth/index.js'
import { wsSessionRevocation } from '#app/shared/auth/ws-session-revocation.js'
import { userNotificationService } from '#app/features/notifications/index.js'
import {
    badRequest,
    conflict,
    notFound,
    sessionRevoked,
    type AppResult,
} from '#app/shared/errors/errors.js'
import { wsConnectionRegistry } from '#app/realtime/ws-connection-registry.js'
import type { SessionInfo } from '#vendor/types/types.js'
import logger from '#vendor/utils/logger.js'
import {
    destroyAllSessions,
    destroySession,
    findSessionByPublicId,
    listSessions,
} from '#vendor/utils/session/redis-session-storage.js'
import {
    SESSION_CURSOR_VERSION,
    sessionPositionOf,
    sessionPositionParts,
} from '#vendor/utils/session/session-page-cursor.js'
import { decodeCursor, encodeCursor } from '#vendor/utils/db/keyset.js'
import { sessionListChanged } from '#vendor/utils/session/session-list-events.js'
import { UserId } from '#app/shared/domain/ids.js'

// The account page's list of active sessions, ending one of them and ending
// all but the current one. The list lives in Redis next to the records; `online`
// comes from the WebSocket registry of this instance.

/**
 * Runs `work` (the deletion of a session record) in a transaction that holds the user's row
 * lock, the lock a role change or an MFA reset of another account reads its session record under
 * (privileged-actor). Ending one session here, a plain logout and a sign-in replacing a signed-in
 * session (registered for the session layer in app/start) all use it.
 */
export async function underUserRowLock<T>(userId: UserId, work: () => Promise<T>): Promise<T> {
    return withTransaction(async (tx) => {
        await userRepository.lockById(userId, tx)
        return work()
    })
}

/**
 * The deletion lock of the session layer (registered in app/start): the layer hands over the
 * user id of a record as text. It is read by its brand constructor; a record
 * whose id is not a row id belongs to no user whose row could be locked, so it is deleted
 * without the lock instead of throwing.
 */
export const sessionDeletionLock = (
    userId: string,
    work: () => Promise<boolean>,
): Promise<boolean> => {
    const id = UserId.parse(userId)
    return id === null ? work() : underUserRowLock(id, work)
}

/** `current` on the first page only (no cursor); it is never among `items`. */
export interface SessionListPage extends CursorPage<SessionView> {
    current: SessionView | null
}

/** Whether the session that asks still has its record: checked before a change. */
type SessionStillStored = () => Promise<boolean>

const onlineSessionIds = (userId: string): Set<string> =>
    new Set(wsConnectionRegistry.listUserConnections(userId).map((c) => c.sessionId))

export const sessionListService = {
    /**
     * The current session apart (first page only) and a page of the others after `cursor`, newest
     * first. `current` is the session that asks, as the request read it.
     */
    async list(input: {
        userId: string
        current: SessionInfo
        cursor: string | undefined
    }): Promise<AppResult<SessionListPage>> {
        const { userId, current } = input
        const userToken = current.data.userToken
        if (typeof userToken !== 'string') return Result.err(sessionRevoked())
        const after =
            input.cursor === undefined
                ? null
                : decodeCursor(input.cursor, SESSION_CURSOR_VERSION, sessionPositionOf)
        if (input.cursor !== undefined && after === null) {
            return Result.err(badRequest('Invalid cursor', 'invalid_cursor'))
        }

        const currentDevice = current.data.device
        const online = onlineSessionIds(userId)
        const page = await listSessions(userToken, {
            after,
            excludePublicId: currentDevice?.publicId,
        })

        let currentView: SessionView | null = null
        if (after === null && currentDevice !== undefined) {
            const meta = await findSessionByPublicId(userToken, currentDevice.publicId)
            currentView = sessionTransformer.serialize({
                device: currentDevice,
                lastSeenAtMs: meta?.seen ?? null,
                current: true,
                online: online.has(current.id),
            })
        }

        const items: SessionView[] = []
        for (const session of page.sessions) {
            const device = session.info.data.device
            if (device === undefined) continue
            items.push(
                sessionTransformer.serialize({
                    device,
                    lastSeenAtMs: session.lastSeenAtMs,
                    current: false,
                    online: online.has(session.sessionId),
                }),
            )
        }

        return Result.ok({
            current: currentView,
            items,
            nextCursor:
                page.next === null
                    ? null
                    : asCursor(
                          encodeCursor(SESSION_CURSOR_VERSION, sessionPositionParts(page.next)),
                      ),
        })
    },

    /**
     * Ends one other session, as a logout of it would: its record goes, its sockets on this
     * instance close at once, those on other instances at the next re-check. No token rotation,
     * so the record is deleted under the user's row lock (see privileged-actor).
     * An unknown id, an id of another user and an already ended session are all 404.
     */
    async revoke(input: {
        userId: UserId
        current: SessionInfo
        publicId: string
        sessionStored: SessionStillStored
    }): Promise<AppResult<void>> {
        const { current, publicId } = input
        const owner = input.userId
        const userId = String(owner)
        const userToken = current.data.userToken
        if (typeof userToken !== 'string') return Result.err(sessionRevoked())
        if (current.data.device?.publicId === publicId) {
            return Result.err(
                conflict('The current session ends with a logout', CURRENT_SESSION_REASON),
            )
        }
        if (!(await input.sessionStored())) return Result.err(sessionRevoked())

        // The record goes under the user's row lock: a role change or an MFA reset of another
        // account by this user reads its session record under the same lock (privileged-actor),
        // so either this revocation is seen there or it waits for that write to commit.
        const target = await underUserRowLock(owner, async () => {
            const found = await findSessionByPublicId(userToken, publicId)
            if (found === null) return null
            const removed = await destroySession(found.sid, userToken, publicId)
            return removed ? found : null
        })
        if (target === null) return Result.err(notFound('Session', 'Session not found'))

        wsSessionRevocation.closeUserConnections(owner, { sessionId: sessionIdOf(target.sid) })
        userNotificationService.security(owner, 'session_revoked')
        sessionListChanged(userId)
        logger.info({ userId, sessionId: target.sid }, 'Session ended from the session list')
        return Result.ok(undefined)
    },

    /**
     * Ends every session but the one that asks: the path of a password change, without the
     * password. The rotation of users.session_token is the revocation (ADR 0002) and happens only
     * while the presented token is current; the pending resets go in its transaction.
     * Answers the rotated token: the controller renews the session under it.
     */
    async revokeOthers(input: {
        userId: UserId
        presentedSessionToken: SessionToken | undefined
        requestingSessionId: string | undefined
        sessionStored: SessionStillStored
        /** Who ends them: the signed-in user of the request. */
        actor: UserAuditActor
    }): Promise<AppResult<{ sessionToken: SessionToken }>> {
        const { userId, presentedSessionToken: presented } = input
        const { actor } = input
        if (presented === undefined) return Result.err(sessionRevoked())
        if (!(await input.sessionStored())) return Result.err(sessionRevoked())

        const rotatedSessionToken = newSessionToken()
        const rotated = await withTransaction(async (tx) => {
            const done = await userRepository.updateIfSessionToken(
                userId,
                presented,
                { sessionToken: rotatedSessionToken },
                tx,
            )
            if (done === undefined) return undefined
            await retirePendingResets(done, tx)
            // The event commits with the rotation; a failed insert leaves the previous
            // token valid.
            const stamp = await auditService.stamp(tx)
            return auditService.record(tx, stamp, withRole(actor, done.role), [
                {
                    action: 'auth.sessions.revoked_others',
                    targetId: String(userId),
                    targetUserId: userId,
                    input: {},
                },
            ])
        })
        if (rotated === undefined) {
            const currentToken = await userRepository.findSessionToken(userId)
            return Result.err(
                currentToken === undefined ? notFound('User', 'User not found') : sessionRevoked(),
            )
        }
        auditService.logCommitted(actor.logger, rotated)

        // The sockets of the session that asks stay; the controller renews it and the
        // client replaces its socket. Without a renewal the controller closes them.
        wsSessionRevocation.closeUserConnections(
            userId,
            input.requestingSessionId === undefined
                ? {}
                : { exceptSessionId: sessionIdOf(input.requestingSessionId) },
        )

        // Memory cleanup, not the revocation: every record left is already rejected.
        try {
            const cleanup = await destroyAllSessions(presented)
            if (!cleanup.complete) {
                logger.warn(
                    { userId: String(userId), deleted: cleanup.deleted },
                    'End other sessions: not every session record was deleted; they are revoked',
                )
            }
        } catch (err: unknown) {
            logger.warn(
                { err, userId: String(userId) },
                'End other sessions: the session records were not deleted',
            )
        }

        userNotificationService.security(userId, 'logout_all')
        sessionListChanged(String(userId))
        return Result.ok({ sessionToken: rotatedSessionToken })
    },
}
