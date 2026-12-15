// The order in which the server process stops (src/index.ts supplies the steps).
//
// A graceful stop (a signal): pause the queue worker (no new claims while the requests drain),
// stop the listening socket and the background work, let the HTTP requests in flight finish
// (bounded) so they still enqueue and answer, then let the queue worker write the state of its
// jobs, then close the connections. An uncaught exception may have left the
// process in a broken state: no HTTP drain, the queue worker is stopped without waiting (the reap
// returns its jobs), and the process exits with 1.

export interface ShutdownLogger {
    warn(obj: object, msg?: string): void
}

export interface ShutdownSteps {
    /** The queue worker takes no new job from now on (its running jobs go on). */
    pauseQueue: () => void
    /** The background work and the server: the syncs, the scheduler, the listening socket, the WS. */
    stopHandler: (type: string) => Promise<void>
    /** Waits for the HTTP requests in flight, at most `timeoutMs`. */
    drainHttp: (timeoutMs: number) => Promise<boolean>
    /** SHUTDOWN_HTTP_DRAIN_MS. */
    httpDrainMs: number
    /** The queue worker: `abort` stops without waiting for its jobs. */
    stopQueue: (options: { abort: boolean }) => Promise<void>
    /** What finishes before the connections close: WS disconnect writes, the error reporter. */
    beforeClose: () => Promise<void>
    /** The error reporter alone (the uncaught-exception path). */
    flushErrors: () => Promise<void>
    /** The database pools and the Redis clients. */
    closeConnections: () => Promise<void>
    /** A failed step: reported, the stop goes on to exit. */
    onError: (error: unknown) => void
    exit: (code: 0 | 1) => void
    logger: ShutdownLogger
}

export interface Shutdown {
    stopGracefully(type: string): Promise<void>
    stopOnUncaughtException(): Promise<void>
}

export function createShutdown(steps: ShutdownSteps): Shutdown {
    let stopping = false
    return {
        async stopGracefully(type): Promise<void> {
            if (stopping) {
                steps.logger.warn({ type }, 'Shutdown already in progress')
                return
            }
            stopping = true
            try {
                steps.pauseQueue()
                await steps.stopHandler(type)
                await steps.drainHttp(steps.httpDrainMs)
                await steps.stopQueue({ abort: false })
                await steps.beforeClose()
                await steps.closeConnections()
            } catch (error: unknown) {
                steps.onError(error)
            } finally {
                steps.exit(0)
            }
        },

        async stopOnUncaughtException(): Promise<void> {
            try {
                steps.pauseQueue()
                await steps.stopHandler('uncaughtException')
                await steps.stopQueue({ abort: true })
                await steps.flushErrors()
            } catch (error: unknown) {
                steps.onError(error)
            } finally {
                steps.exit(1)
            }
        },
    }
}
