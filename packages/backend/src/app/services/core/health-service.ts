import type { ResponseData } from '#vendor/types/types.js'

// The liveness answer of `GET /ping`. setHeaderAndCookie and testMiddleware are demo handlers
// that no route serves.
export const healthService = {
    ping(): { status: 'ok' } {
        return { status: 'ok' }
    },

    setHeaderAndCookie(responseData: ResponseData): { status: 'ok' } {
        responseData.setHeader('test-header', 'test')
        responseData.setCookie({
            name: 'cookieTest1',
            value: 'test',
            path: '/',
            httpOnly: true,
            secure: false,
            maxAge: 3600,
            expires: undefined,
            sameSite: undefined,
        })
        responseData.setCookie('cookieTest2', 'test')
        return { status: 'ok' }
    },

    testMiddleware(responseData: ResponseData): {
        middlewares: string[]
        status: 'ok'
    } {
        return {
            middlewares: Object.keys(responseData.middlewareData),
            status: 'ok',
        }
    },
}
