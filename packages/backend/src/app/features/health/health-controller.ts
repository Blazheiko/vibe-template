import type { PingResponse, ReadyResponse } from 'shared/responses'

import type { HttpContext } from '#vendor/types/types.js'
import { readinessService } from './readiness-service.js'

export default {
    /** Liveness: the process answers. Nothing else is checked. */
    ping: (): PingResponse => ({ status: 'ok' }),

    /** Readiness: 200 when PostgreSQL and Redis answer, 503 otherwise (no dependency named). */
    ready: async (context: HttpContext): Promise<ReadyResponse> => {
        const { ready } = await readinessService.check()
        if (!ready) {
            context.responseData.status = 503
            return { status: 'unavailable' }
        }
        return { status: 'ok' }
    },
}
