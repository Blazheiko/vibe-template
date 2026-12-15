import queueConfig, { type QueueConfig } from '#config/queue.js'
import { createQueueWorker, type QueueWorker, type QueueWorkerDeps } from '#vendor/queue/worker.js'

import type { QueueExecutor } from './queue-repository.js'
import { pgQueueStore } from './queue-repository.js'
import { queueSecretBox } from './queue-keys.js'
import { queueJobs } from './jobs/index.js'

// The queue worker of the app process, built from the registry, the PostgreSQL store and the
// config. Started after the server listens when QUEUE_ENABLED; stopped after the HTTP drain and
// before the database pool closes (src/index.ts).
export function createAppQueueWorker(
    config: QueueConfig = queueConfig,
    overrides: Partial<QueueWorkerDeps<QueueExecutor>> = {},
): QueueWorker {
    return createQueueWorker<QueueExecutor>({
        store: pgQueueStore,
        jobs: queueJobs,
        concurrency: config.concurrency,
        pollMs: config.pollMs,
        secretBox: queueSecretBox(),
        ...overrides,
    })
}
