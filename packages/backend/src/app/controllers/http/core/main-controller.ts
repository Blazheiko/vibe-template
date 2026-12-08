import type { HttpContext } from '#vendor/types/types.js'
import { readinessService } from '#app/services/core/readiness-service.js'
import { mainService } from '#app/services/core/main-service.js'
import type {
    PingResponse,
    ReadyResponse,
    SetHeaderAndCookieResponse,
    TestMiddlewareResponse,
} from 'shared'

export default {
    ping(): PingResponse {
        return mainService.ping()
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
        return mainService.setHeaderAndCookie(responseData)
    },

    testMiddleware({ responseData }: HttpContext): TestMiddlewareResponse {
        return mainService.testMiddleware(responseData)
    },

    testMiddleware2({ responseData }: HttpContext): TestMiddlewareResponse {
        return mainService.testMiddleware(responseData)
    },

    testMiddleware3({ responseData }: HttpContext): TestMiddlewareResponse {
        return mainService.testMiddleware(responseData)
    },
}
