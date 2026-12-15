import { sql, type SQL } from 'drizzle-orm'

import { db } from '#database/db.js'
import type { DbExecutor } from '#database/transaction.js'
import { jobs } from '#database/schema.js'
import { QueueJobRowId } from '#app/shared/domain/ids.js'
import type { PreparedJobRow } from '#vendor/queue/payload.js'
import type { AttemptRef, ClaimedJob, QueueStore } from '#vendor/queue/store.js'

// The `jobs` table under the queue engine (vendor/queue). Every time comes from the database clock
// in the statement, (clock_timestamp() AT TIME ZONE 'UTC'), never now(): now() is fixed at the start
// of the transaction, and an enqueue or a completion inside a long transaction would be stamped in
// the past. Every transition out of `running` names the attempt (id + claim_token) and changes 0 rows
// once the attempt is no longer the caller's.

/**
 * What enqueue and completeIn run on: the database or the caller's transaction, the same
 * `DbExecutor` the repositories take (query builders only).
 */
export type QueueExecutor = DbExecutor

const NOW = sql.raw(`(clock_timestamp() AT TIME ZONE 'UTC')`)
const after = (ms: SQL): SQL =>
    sql`${NOW} + make_interval(secs => (${ms})::double precision / 1000.0)`

/** Job names as one text[] parameter (a name has no comma: isQueueJobName). */
const nameList = (names: readonly string[]): SQL => sql`string_to_array(${names.join(',')}, ',')`

interface ClaimedRow extends Record<string, unknown> {
    id: string
    name: string
    payload: unknown
    payload_key_id: string | null
    claim_token: string
    attempts: number
    max_attempts: number
    timeout_ms: number
}

const isAttemptOf = (attempt: AttemptRef): SQL =>
    sql`${jobs.id} = ${attempt.id}::bigint AND ${jobs.status} = 'running' AND ${jobs.claimToken} = ${attempt.claimToken}::uuid`

/** The columns a finished job (done or dead) keeps: no lock, no claim, no key, no sealed payload. */
const FINISHED = sql`
    finished_at    = ${NOW},
    claim_token    = NULL,
    locked_until   = NULL,
    dedupe_key     = NULL,
    payload        = CASE WHEN sensitive THEN NULL ELSE payload END,
    payload_key_id = CASE WHEN sensitive THEN NULL ELSE payload_key_id END`

const changedOne = async (statement: SQL): Promise<boolean> => {
    const result = await db.execute<{ id: string }>(statement)
    return result.rows.length === 1
}

export const pgQueueStore: QueueStore<QueueExecutor> = {
    async reap({ limit, reapDelayMs }): Promise<number> {
        const result = await db.execute<{ id: string }>(sql`
            UPDATE jobs SET
                status         = CASE WHEN attempts >= max_attempts THEN 'dead' ELSE 'pending' END,
                last_error     = 'abandoned',
                run_at         = CASE WHEN attempts >= max_attempts THEN run_at
                                      ELSE ${after(sql`${reapDelayMs}`)} END,
                finished_at    = CASE WHEN attempts >= max_attempts THEN ${NOW} END,
                payload        = CASE WHEN attempts >= max_attempts AND sensitive THEN NULL
                                      ELSE payload END,
                payload_key_id = CASE WHEN attempts >= max_attempts AND sensitive THEN NULL
                                      ELSE payload_key_id END,
                dedupe_key     = CASE WHEN attempts >= max_attempts THEN NULL ELSE dedupe_key END,
                claim_token    = NULL,
                locked_until   = NULL
            WHERE id IN (
                SELECT id FROM jobs
                WHERE status = 'running' AND locked_until < ${NOW}
                FOR UPDATE SKIP LOCKED
                LIMIT ${limit}
            )
            RETURNING id`)
        return result.rows.length
    },

    async claim({ names, limit, marginMs }): Promise<ClaimedJob[]> {
        if (names.length === 0 || limit <= 0) return []
        const result = await db.execute<ClaimedRow>(sql`
            UPDATE jobs SET
                status       = 'running',
                claim_token  = gen_random_uuid(),
                attempts     = attempts + 1,
                locked_until = ${after(sql`timeout_ms + ${marginMs}`)}
            WHERE id IN (
                SELECT id FROM jobs
                WHERE status = 'pending' AND run_at <= ${NOW}
                    AND name = ANY(${nameList(names)})
                ORDER BY run_at
                FOR UPDATE SKIP LOCKED
                LIMIT ${limit}
            )
            RETURNING id::text AS id, name, payload, payload_key_id, claim_token::text AS claim_token,
                attempts, max_attempts, timeout_ms`)
        return result.rows.map((row) => ({
            id: row.id,
            name: row.name,
            payload: row.payload,
            payloadKeyId: row.payload_key_id,
            claimToken: row.claim_token,
            attempts: row.attempts,
            maxAttempts: row.max_attempts,
            timeoutMs: row.timeout_ms,
        }))
    },

    // Through the query builder, so a caller's DbExecutor (a transaction) can run it.
    async complete(attempt, executor = db): Promise<boolean> {
        const rows = await executor
            .update(jobs)
            .set({
                status: 'done',
                lastError: null,
                finishedAt: NOW,
                claimToken: null,
                lockedUntil: null,
                dedupeKey: null,
                payload: sql`CASE WHEN ${jobs.sensitive} THEN NULL ELSE ${jobs.payload} END`,
                payloadKeyId: sql`CASE WHEN ${jobs.sensitive} THEN NULL ELSE ${jobs.payloadKeyId} END`,
            })
            .where(isAttemptOf(attempt))
            .returning({ id: jobs.id })
        return rows.length === 1
    },

    retry(attempt, { delayMs, error }): Promise<boolean> {
        return changedOne(
            sql`UPDATE ${jobs} SET status = 'pending', last_error = ${error},
                    run_at = ${after(sql`${delayMs}`)}, claim_token = NULL, locked_until = NULL
                WHERE ${isAttemptOf(attempt)} RETURNING id`,
        )
    },

    release(attempt, { delayMs, error }): Promise<boolean> {
        return changedOne(
            sql`UPDATE ${jobs} SET status = 'pending', last_error = ${error},
                    attempts = GREATEST(attempts - 1, 0),
                    run_at = ${after(sql`${delayMs}`)}, claim_token = NULL, locked_until = NULL
                WHERE ${isAttemptOf(attempt)} RETURNING id`,
        )
    },

    kill(attempt, { error }): Promise<boolean> {
        return changedOne(
            sql`UPDATE ${jobs} SET status = 'dead', last_error = ${error}, ${FINISHED}
                WHERE ${isAttemptOf(attempt)} RETURNING id`,
        )
    },

    extend(attempt, { lockForMs }): Promise<boolean> {
        return changedOne(
            sql`UPDATE ${jobs} SET locked_until = ${after(sql`${lockForMs}`)}
                WHERE ${isAttemptOf(attempt)} RETURNING id`,
        )
    },

    async countPendingOutside(names): Promise<number> {
        const result = await db.execute<{ n: number }>(sql`
            SELECT count(*)::int AS n FROM jobs
            WHERE status = 'pending' AND NOT (name = ANY(${nameList(names)}))`)
        return result.rows[0]?.n ?? 0
    },
}

/**
 * Inserts a prepared row, `pending` and due at `runAt` (now when null). A row with the dedupe key of
 * an open job of the same type is not inserted, without an error: `null` then.
 */
export async function insertJob(
    row: PreparedJobRow,
    runAt: Date | null,
    executor: QueueExecutor = db,
): Promise<QueueJobRowId | null> {
    const due = runAt === null ? NOW : sql`${runAt.toISOString()}::timestamptz AT TIME ZONE 'UTC'`
    const inserted = await executor
        .insert(jobs)
        .values({
            name: row.name,
            payload: row.payload ?? null,
            sensitive: row.sensitive,
            payloadKeyId: row.payloadKeyId,
            status: 'pending',
            maxAttempts: row.maxAttempts,
            timeoutMs: row.timeoutMs,
            runAt: due,
            dedupeKey: row.dedupeKey,
            createdAt: NOW,
        })
        .onConflictDoNothing({
            target: [jobs.name, jobs.dedupeKey],
            where: sql`dedupe_key IS NOT NULL AND status IN ('pending', 'running')`,
        })
        .returning({ id: jobs.id })
    return inserted[0]?.id ?? null
}

/** Deletes up to `limit` jobs of `status` finished before `before`; returns how many. */
export async function purgeFinishedBatch(
    status: 'done' | 'dead',
    before: Date,
    limit: number,
): Promise<number> {
    const result = await db.execute<{ id: string }>(sql`
        DELETE FROM jobs WHERE id IN (
            SELECT id FROM jobs
            WHERE status = ${status} AND finished_at < ${before.toISOString()}::timestamptz AT TIME ZONE 'UTC'
            ORDER BY finished_at
            LIMIT ${limit}
            FOR UPDATE SKIP LOCKED
        )
        RETURNING id`)
    return result.rows.length
}

/** The jobs of `status` a purge with this cutoff would delete. */
export async function countPurgeable(status: 'done' | 'dead', before: Date): Promise<number> {
    const result = await db.execute<{ n: number }>(sql`
        SELECT count(*)::int AS n FROM jobs
        WHERE status = ${status} AND finished_at < ${before.toISOString()}::timestamptz AT TIME ZONE 'UTC'`)
    return result.rows[0]?.n ?? 0
}

export interface DeadJobRow {
    id: QueueJobRowId
    name: string
    status: string
    sensitive: boolean
    hasPayload: boolean
}

export async function findJobForRetry(id: QueueJobRowId): Promise<DeadJobRow | null> {
    const result = await db.execute<{
        id: string
        name: string
        status: string
        sensitive: boolean
        has_payload: boolean
    }>(sql`
        SELECT id::text AS id, name, status, sensitive, payload IS NOT NULL AS has_payload
        FROM jobs WHERE id = ${id}::bigint`)
    const row = result.rows[0]
    if (row === undefined) return null
    return {
        id: QueueJobRowId.of(row.id),
        name: row.name,
        status: row.status,
        sensitive: row.sensitive,
        hasPayload: row.has_payload,
    }
}

/**
 * A dead job of a plain (not sensitive) type back to `pending`, due now, with its attempts counted
 * again from zero. False when the row is not such a job any more.
 */
export async function requeueDeadJob(id: QueueJobRowId): Promise<boolean> {
    return changedOne(
        sql`UPDATE ${jobs} SET status = 'pending', attempts = 0, run_at = ${NOW},
                finished_at = NULL
            WHERE ${jobs.id} = ${id}::bigint AND ${jobs.status} = 'dead'
                AND NOT ${jobs.sensitive} AND ${jobs.payload} IS NOT NULL
            RETURNING id`,
    )
}
