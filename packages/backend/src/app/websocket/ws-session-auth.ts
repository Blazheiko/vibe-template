import { parseJson } from 'shared/utils'

import redis, { withRedis } from '#database/redis.js'
import logger from '#logger'
import { maskTokenForLogs } from '#vendor/utils/helpers/mask-sensitive.js'
import type { SessionData } from '#vendor/types/types.js'
import type { UpgradeTokenResult } from '#vendor/utils/network/ws-handlers.js'
import { RedisUnavailableError } from '#vendor/utils/network/errors/redis-unavailable-error.js'
import { checkSessionToken } from '#app/services/auth/session-token-check.js'
import { parseUserId } from '#app/domain/ids.js'
import { sessionTokenOf } from '#app/domain/secrets.js'
import { isPastMaxAge } from '#vendor/utils/session/session-age.js'
import { decodeSessionRecordAt } from '#vendor/utils/session/session-record.js'
import { destroySessionIfUnchanged } from '#vendor/utils/session/redis-session-storage.js'

const MISSING: UpgradeTokenResult = { kind: 'missing' }

/**
 * The token is consumed whatever the answer: a refused upgrade asks for a new one.
 * `unavailable` when Redis is down: the first failed command stops the check,
 * the session lookup is not attempted, and the upgrade is answered with 503. The same
 * answer when the sessionToken lookup (database) fails: no access on the Redis
 * record alone.
 */
const verifyUpgradeToken = async (token: string): Promise<UpgradeTokenResult> => {
    if (token === '') return MISSING
    try {
        // feat-196: read and deleted in one command, so a token opens one connection. Whoever
        // saw it (it travels in Sec-WebSocket-Protocol) cannot open another with it, and of two
        // upgrades racing with one token exactly one gets the record.
        const tokenData = await withRedis(() => redis.getdel(`auth:ws:${token}`))
        if (tokenData === null) {
            logger.warn(
                { token: maskTokenForLogs(token) },
                'verifyUpgradeToken: token not found in Redis',
            )
            return MISSING
        }

        // feat-325: a record that is not a JSON object (broken, `null`, `42`) is the same as one
        // with invalid fields below: a warning and no socket, not a TypeError logged as an error.
        const parsed = parseJson(tokenData)
        if (typeof parsed !== 'object' || parsed === null) {
            logger.warn({}, 'verifyUpgradeToken: invalid token data')
            return MISSING
        }
        const sessionId = 'sessionId' in parsed ? parsed.sessionId : undefined
        const userId = 'userId' in parsed ? parsed.userId : undefined
        const userToken = 'userToken' in parsed ? parsed.userToken : undefined

        // feat-270 (plan Р13, T15): the user id is read by its brand constructor, so a record
        // whose id is not a row id (a number, '0', '007', text) opens nothing and costs no
        // session lookup.
        if (
            typeof sessionId !== 'string' ||
            typeof userId !== 'string' ||
            typeof userToken !== 'string' ||
            sessionId === '' ||
            userToken === ''
        ) {
            logger.warn({ sessionId, userId }, 'verifyUpgradeToken: invalid token data')
            return MISSING
        }
        const ownerId = parseUserId(userId)
        if (ownerId === null) {
            logger.warn({ sessionId, userId }, 'verifyUpgradeToken: invalid token data')
            return MISSING
        }

        const sessionKey = `session:${userToken}:${sessionId}`
        const sessionData = await withRedis(() => redis.get(sessionKey))
        if (sessionData === null) {
            logger.warn(
                { sessionId, userToken: maskTokenForLogs(userToken) },
                'verifyUpgradeToken: session not found in Redis',
            )
            return MISSING
        }

        // feat-315: the decoder of the HTTP session storage; a record of another shape is gone
        // (the decoder logs it) and, as there (feat-318), deleted. feat-320: so is a record of
        // another session or token under this key, and only while the key still holds it.
        const sessionInfo = decodeSessionRecordAt(sessionData, { sessionId, userToken })
        if (sessionInfo === null) {
            try {
                await destroySessionIfUnchanged(sessionId, userToken, sessionData)
            } catch (err: unknown) {
                logger.warn({ err }, 'verifyUpgradeToken: could not delete an unreadable session')
            }
            return MISSING
        }
        // feat-119 (F1): the same lifetime as an HTTP request: a session past
        // SESSION_MAX_AGE_DAYS opens no WebSocket, and its record is deleted.
        if (isPastMaxAge(sessionInfo.createdAt)) {
            logger.warn(
                { sessionId, userToken: maskTokenForLogs(userToken) },
                'verifyUpgradeToken: session past its maximum age',
            )
            try {
                await destroySessionIfUnchanged(
                    sessionId,
                    userToken,
                    sessionData,
                    sessionInfo.data.device?.publicId,
                )
            } catch (err: unknown) {
                logger.warn({ err }, 'verifyUpgradeToken: could not delete an expired session')
            }
            return MISSING
        }
        const data: SessionData = sessionInfo.data
        // feat-245 (Р4): a pending record is a sign-in not confirmed yet: it opens no socket.
        if (data.pending === true) return MISSING
        // feat-245 (Р8): nor does a recovery session (no token is issued to it either).
        if (data.auth?.recovery !== undefined) return MISSING
        if ('userId' in data && data.userId === userId) {
            // ADR 0002: a rotated sessionToken revokes the session even though its
            // Redis record is still there.
            const tokenStatus = await checkSessionToken(ownerId, sessionTokenOf(userToken))
            if (tokenStatus === 'unavailable') return { kind: 'unavailable' }
            if (tokenStatus === 'mismatch') {
                logger.warn(
                    { sessionId, userToken: maskTokenForLogs(userToken) },
                    'verifyUpgradeToken: session revoked (sessionToken rotated)',
                )
                return MISSING
            }
            // feat-247 (Р11): the connection carries the auth state of its session.
            return {
                kind: 'ok',
                sessionId,
                userId,
                userToken,
                ...(data.auth !== undefined ? { auth: data.auth } : {}),
            }
        }

        logger.warn(
            { sessionUserId: data.userId, tokenUserId: userId },
            'verifyUpgradeToken: userId mismatch between session and token',
        )
        return MISSING
    } catch (error) {
        if (error instanceof RedisUnavailableError) return { kind: 'unavailable' }
        logger.error({ err: error }, 'verifyUpgradeToken error')
        return MISSING
    }
}

export const wsSessionAuth = {
    verifyUpgradeToken,
}
