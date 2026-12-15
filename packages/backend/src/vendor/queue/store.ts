// What the queue engine needs from the storage of the jobs. The engine knows no SQL and no
// database clock: an adapter (app/queue/queue-repository.ts) implements it over the `jobs` table,
// with every time taken from the database clock in the statement itself.
//
// Every transition out of `running` names the attempt (`AttemptRef`): it changes the row only while
// the row is still `running` with that claim token, and answers false otherwise (the attempt was
// reaped and maybe claimed again), so a late result never changes the state of the job.

export interface AttemptRef {
    id: string
    claimToken: string
}

/** A row taken by `claim`: `running`, its attempt counted, locked until its timeout plus a margin. */
export interface ClaimedJob {
    id: string
    name: string
    /** As stored: the payload itself, or `{ v: 1, ct }` for a sensitive job. */
    payload: unknown
    payloadKeyId: string | null
    claimToken: string
    /** The attempt just started, counted by the claim: 1 ≤ attempts ≤ maxAttempts. */
    attempts: number
    maxAttempts: number
    timeoutMs: number
}

export interface QueueStore<TExecutor> {
    /**
     * Rows `running` past their lock, of any name: back to `pending` after `reapDelayMs`, or `dead`
     * (`abandoned`) when no attempt is left. Returns how many rows it changed.
     */
    reap(options: { limit: number; reapDelayMs: number }): Promise<number>
    /** Up to `limit` due `pending` rows of these names, oldest `run_at` first, skipping locked rows. */
    claim(options: {
        names: readonly string[]
        limit: number
        marginMs: number
    }): Promise<ClaimedJob[]>
    /** `done`; through `executor` when given (the handler's transaction). */
    complete(attempt: AttemptRef, executor?: TExecutor): Promise<boolean>
    /** Back to `pending`, due after `delayMs`, with the error of this attempt. */
    retry(attempt: AttemptRef, options: { delayMs: number; error: string }): Promise<boolean>
    /**
     * Back to `pending`, due after `delayMs`, without counting this attempt (`attempts` − 1): the
     * process could not start it (a payload key it does not hold), so no attempt was spent.
     */
    release(attempt: AttemptRef, options: { delayMs: number; error: string }): Promise<boolean>
    /** `dead` with the error of this attempt. */
    kill(attempt: AttemptRef, options: { error: string }): Promise<boolean>
    /** The lock of the attempt moved to `lockForMs` from now. */
    extend(attempt: AttemptRef, options: { lockForMs: number }): Promise<boolean>
    /** `pending` rows whose name is not one of these (a module turned off, a rolling deploy). */
    countPendingOutside(names: readonly string[]): Promise<number>
}
