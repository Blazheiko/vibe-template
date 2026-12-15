import 'dotenv/config'
// @module-slot bootstrap
import '#app/modules/sentry/bootstrap.js'
import process from 'node:process'
// The reporters of the error-reporter port, registered before anything can report.
import '#app/start/error-reporters.js'
import logger from '#vendor/utils/logger.js'
import { toSafeError } from '#vendor/utils/errors/scrub-error.js'
import { drainHttp, initServer, stopServer } from '#vendor/start/server.js'
import { createShutdown } from '#vendor/start/shutdown.js'
import configApp from '#config/app.js'
import { createWsRoutesByUrl, routesHandler } from '#vendor/start/router.js'
import httpRoutes from '#app/http/http-routes.js'
import wsRoutes from '#app/http/ws-routes.js'
import { appMiddlewares } from '#app/http/kernel.js'
import { getDummyPasswordHash } from '#app/features/auth/index.js'
import '#app/start/index.js'
import { validateRuntimeConfig } from '#app/start/validate-runtime-config.js'
import { errorReporter } from '#vendor/utils/observability/error-reporter.js'
import { pool } from '#database/db.js'
import { wsRoleSync } from '#app/realtime/ws-role-sync.js'
import { wsSessionAuthSync } from '#app/realtime/ws-session-auth-sync.js'
import { wsSessionRevocation } from '#app/shared/auth/ws-session-revocation.js'
import { userEventBus } from '#app/realtime/user-event-bus.js'
import { announceSessionListChanged } from '#app/realtime/session-list-announcer.js'
import { onSessionListChanged } from '#vendor/utils/session/session-list-events.js'
import { onSessionAuthRaised } from '#vendor/utils/session/session-auth-events.js'
import { announceSessionAuthChanged } from '#app/realtime/session-auth-announcer.js'
import { websocketCoordinator } from '#app/realtime/ws-coordinator.js'
import { sessionCheckPool } from '#database/session-check-db.js'
import readinessProbe from '#database/readiness-probe.js'
import redis, { connectMainRedis, redisHealth } from '#database/redis.js'
import rateLimitRedis, { connectRateLimitRedis } from '#database/redis-rate-limit.js'
import schedulerConfig from '#config/scheduler.js'
import { createAppScheduler } from '#app/scheduler/app-scheduler.js'
import type { Scheduler } from '#vendor/scheduler/scheduler.js'
import shutdownConfig from '#config/shutdown.js'
import { createAppQueueWorker, startAppQueueWorker } from '#app/queue/app-queue-worker.js'
import { queueJobs } from '#app/queue/jobs/index.js'
import type { QueueWorker } from '#vendor/queue/worker.js'
// @module-imports
import { aiModuleStartup } from '#app/modules/ai/startup.js'

// The main Redis client is lazy (database/redis.ts): the server opens it before anything else.
connectMainRedis()

// Built at startup (a SCHEDULER_DISABLED_JOBS typo stops it before the server listens),
// started after initServer when SCHEDULER_ENABLED, stopped before the pools and Redis close.
let scheduler: Scheduler | null = null
// Built at startup with the scheduler, started after initServer when QUEUE_ENABLED; stopped after
// the HTTP drain (requests in flight still enqueue) and before the pools close.
let queueWorker: QueueWorker | null = null

const start = async (): Promise<void> => {
    try {
        validateRuntimeConfig({ queueJobs })

        process.title = configApp.appName
        logger.info(`Starting application on port ${String(configApp.port)}`)
        logger.info(
            'use module: uws_' +
                process.platform +
                '_' +
                process.arch +
                '_' +
                process.versions.modules +
                '.node',
        )

        scheduler = createAppScheduler()
        queueWorker = createAppQueueWorker()
        connectRateLimitRedis()
        // What each module prepares before the server listens.
        // @module-slot startup
        await aiModuleStartup()
        // The first login without a password to check would otherwise pay two scrypt calls
        // (making the dummy hash, then checking it) and stand out by its time. Not fatal:
        // getDummyPasswordHash forgets a failure and the login makes the hash itself.
        await getDummyPasswordHash().catch((err: unknown) => {
            logger.warn({ err }, 'Dummy password hash not prepared at startup')
        })
        const processedHttpRoutes = routesHandler(httpRoutes)
        const processedWsRoutes = routesHandler(wsRoutes)

        await initServer({
            httpRoutes: processedHttpRoutes,
            wsRoutesByUrl: createWsRoutesByUrl(processedWsRoutes),
            sourceHttpRoutes: httpRoutes,
            sourceWsRoutes: wsRoutes,
            middlewares: appMiddlewares,
        })

        wsRoleSync.start()
        wsSessionRevocation.start()
        // A role changed anywhere makes this instance re-read the role of the
        // user's open connections here.
        // A step-up on another instance makes this one read the session again for
        // its connections of it.
        userEventBus.handleServerEvents((event, userId, payload) => {
            if (event === 'user_role_changed') void wsRoleSync.onRoleChanged(userId)
            else if (payload !== undefined)
                void wsSessionAuthSync.refresh(userId, payload.sessionId)
        })
        // Events to a user's connections on every instance. Not awaited: SUBSCRIBE
        // waits for Redis, and until it answers events still reach this process's connections.
        void userEventBus.start().catch((err: unknown) => {
            logger.warn({ err }, 'User event bus not subscribed at startup')
        })
        // A sign-in or a logout changes the user's session list on every device.
        onSessionListChanged(announceSessionListChanged)
        // A step-up gives the session's sockets their new auth state everywhere.
        onSessionAuthRaised(announceSessionAuthChanged)
        if (schedulerConfig.enabled) scheduler.start()
        else logger.info('Scheduler: off on this process (SCHEDULER_ENABLED=false)')
        startAppQueueWorker(queueWorker)

        process.on('SIGINT', stopSIGINT)
        process.on('SIGHUP', stopSIGHUP)
        process.on('SIGTERM', stopSIGTERM)
        // There is deliberately no 'unhandledRejection' listener: without one, Node
        // (--unhandled-rejections=throw, the default) raises an unhandled rejection as an
        // uncaught exception with origin 'unhandledRejection', so it is logged, sent to
        // Sentry and stops the server gracefully here like any other uncaught error.
        process.on('uncaughtException', stopUncaughtException)
    } catch (err: unknown) {
        logger.error({ err }, 'Failed to start application')
        // The same scrubbed copy the logger writes (no query params on stderr).
        console.error('Failed to start application:', toSafeError(err))
        process.exit(1)
    }
}

const removeListeners = (): void => {
    process.removeListener('SIGINT', stopSIGINT)
    process.removeListener('SIGHUP', stopSIGHUP)
    process.removeListener('SIGTERM', stopSIGTERM)
    process.removeListener('uncaughtException', stopUncaughtException)
}

const stopHandler = async (type: string): Promise<void> => {
    wsRoleSync.stop()
    userEventBus.handleServerEvents(null)
    wsSessionRevocation.stop()
    await userEventBus.stop()
    // Aborts the job in flight and waits for it up to the drain; never throws.
    await scheduler?.stop()
    await stopServer(type)
}

const SHUTDOWN_DRAIN_MS = 3000

// The order of the stop is vendor/start/shutdown.ts: the server, the HTTP drain (not on an
// uncaught exception), the queue worker, then the pools.
const shutdown = createShutdown({
    pauseQueue: () => {
        queueWorker?.pause()
    },
    stopHandler,
    drainHttp,
    httpDrainMs: shutdownConfig.httpDrainMs,
    stopQueue: async (options) => {
        await queueWorker?.stop(options)
    },
    beforeClose: async () => {
        // The sockets closeAllWs ended start their user_online
        // disconnect UPDATEs; they finish before the pool ends (bounded), or their rows stay open.
        await new Promise((resolve) => setImmediate(resolve))
        const drained = await websocketCoordinator.drainDisconnects(SHUTDOWN_DRAIN_MS)
        if (!drained) logger.warn('Shutdown: some user_online disconnects did not finish in time')
        await errorReporter.flush(2000)
    },
    flushErrors: () => errorReporter.flush(2000).then(() => undefined),
    closeConnections: async () => {
        // Before quit: the closing connection is not an incident.
        redisHealth.stop()
        await Promise.allSettled([
            pool.end(),
            sessionCheckPool.end(),
            readinessProbe.end(),
            redis.quit(),
            rateLimitRedis.quit(),
        ])
    },
    onError: (error) => {
        console.error(toSafeError(error))
    },
    exit: (code) => {
        removeListeners()
        process.exit(code)
    },
    logger,
})

const stopSIGINT = (): void => {
    logger.info('stop SIGINT')
    void shutdown.stopGracefully('SIGINT')
}
const stopSIGHUP = (): void => {
    logger.info('stop SIGHUP')
    void shutdown.stopGracefully('SIGHUP')
}
const stopSIGTERM = (): void => {
    logger.info('stop SIGTERM')
    void shutdown.stopGracefully('SIGTERM')
}
const handleUncaughtException = async (err: unknown, origin: unknown): Promise<void> => {
    logger.error({ err, origin, sentrySkip: true }, 'event uncaughtException')
    errorReporter.captureException(err, {
        extra: { origin: String(origin) },
    })
    await shutdown.stopOnUncaughtException()
}
// process.on() ignores the returned promise; handleUncaughtException catches its own errors.
const stopUncaughtException = (err: unknown, origin: unknown): void => {
    void handleUncaughtException(err, origin)
}

start()
    .then(() => {
        logger.info('start success')
    })
    .catch((err: unknown) => {
        logger.error({ err: err as Error }, 'Unhandled error during startup')
        console.error('Unhandled error during startup:', toSafeError(err))
        process.exit(1)
    })
