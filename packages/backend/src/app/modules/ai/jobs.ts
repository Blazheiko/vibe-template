import type { Job } from '#vendor/scheduler/job.js'
import { llmPromptRetentionJob } from '#app/scheduler/jobs/llm-prompt-retention.js'

// The scheduled jobs of the `ai` module: the entry of the `jobs` slot of
// app/scheduler/jobs/index.ts.
export const aiModuleJobs: readonly Job[] = [llmPromptRetentionJob]
