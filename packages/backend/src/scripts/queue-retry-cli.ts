import { QueueJobRowId } from '../app/shared/domain/ids.js'
import { retryDeadJob, type RetryDeadJobResult } from '../app/queue/queue-service.js'

// What `queue:retry <id>` does, apart from the process (queue-retry.ts).

export const QUEUE_RETRY_USAGE = 'Usage: pnpm --filter backend queue:retry <job id>'

export interface QueueRetryOutput {
    print(line: string): void
    printError(line: string): void
}

export async function runQueueRetry(
    args: readonly string[],
    output: QueueRetryOutput,
    retry: (id: QueueJobRowId) => Promise<RetryDeadJobResult> = retryDeadJob,
): Promise<0 | 1> {
    const [raw, ...rest] = args
    const id = rest.length === 0 ? QueueJobRowId.parse(raw) : null
    if (id === null) {
        output.printError(QUEUE_RETRY_USAGE)
        return 1
    }
    const result = await retry(id)
    switch (result.status) {
        case 'requeued':
            output.print(
                `Job ${String(id)} (${result.name}) is pending again, its attempts from zero.`,
            )
            return 0
        case 'not_found':
            output.printError(`No queue job ${String(id)}.`)
            return 1
        case 'not_dead':
            output.printError(`Job ${String(id)} is ${result.current}, not dead: nothing to retry.`)
            return 1
        case 'payload_cleared':
            output.printError(
                `Job ${String(id)} (${result.name}) is sensitive: its payload was cleared when it died. ` +
                    'Repeat the action that created the job instead.',
            )
            return 1
    }
}
