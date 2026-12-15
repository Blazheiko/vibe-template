import type { AnyAppQueueJob } from '#app/queue/define-queue-job.js'
import { oauthVerifyLinkEmailJob } from '#app/features/oauth/index.js'

// The queue job types of the `oauth` module: the entry of the `queue-jobs` slot of
// app/queue/jobs/index.ts. The mail that links a provider to an existing account.
export const oauthModuleQueueJobs: readonly AnyAppQueueJob[] = [oauthVerifyLinkEmailJob]
