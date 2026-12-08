import type { HttpContext } from '#vendor/types/types.js'
import { readinessService } from '#app/services/core/readiness-service.js'
import { healthService } from '#app/services/core/health-service.js'
import type {
    PingResponse,
    ReadyResponse,
    SetHeaderAndCookieResponse,
    TestMiddlewareResponse,
} from 'shared'

export default {
    ping(): PingResponse {
        return healthService.ping()
    },

    async ready(context: HttpContext): Promise<ReadyResponse> {
        const { ready } = await readinessService.check()
        if (!ready) {
            context.responseData.status = 503
            return { status: 'unavailable' }
        }
        return { status: 'ok' }
    },

    setHeaderAndCookie({ responseData }: HttpContext): SetHeaderAndCookieResponse {
        return healthService.setHeaderAndCookie(responseData)
    },

    testMiddleware({ responseData }: HttpContext): TestMiddlewareResponse {
        return healthService.testMiddleware(responseData)
    },

    testMiddleware2({ responseData }: HttpContext): TestMiddlewareResponse {
        return healthService.testMiddleware(responseData)
    },

    testMiddleware3({ responseData }: HttpContext): TestMiddlewareResponse {
        return healthService.testMiddleware(responseData)
    },
}
