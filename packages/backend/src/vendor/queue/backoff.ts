// The delay before the next attempt of a job that failed: `baseMs` doubled per attempt
// already made, capped at `maxMs`, spread by ±20 % so jobs that failed together do not
// come back together. Only `retry` of one job uses it; the reap returns rows after a fixed delay.

const JITTER = 0.2

export function retryDelayMs(
    attempt: number,
    backoff: { baseMs: number; maxMs: number },
    random: () => number = Math.random,
): number {
    const exponent = Math.max(0, Math.min(attempt - 1, 30))
    const plain = Math.min(backoff.maxMs, backoff.baseMs * 2 ** exponent)
    const spread = plain * JITTER * (2 * random() - 1)
    return Math.max(0, Math.round(Math.min(backoff.maxMs, plain + spread)))
}
