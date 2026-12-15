import type { AnyAppQueueJob } from '../define-queue-job.js'
// @module-imports

// The registry of queue job types. A job type is defined with defineAppQueueJob
// (documentation/backend/queue.md) and added here; a module adds its types at the `queue-jobs`
// slot, through its queue-jobs.ts. Names are unique; createQueueWorker checks it. A type that is not
// here is never claimed: its pending rows wait (a module turned off, a rolling deploy).
export const queueJobs: readonly AnyAppQueueJob[] = [
    // @module-slot queue-jobs
]
