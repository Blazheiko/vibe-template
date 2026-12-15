import type { HttpContext, Middleware } from '#vendor/types/types.js'
import { describeMiddleware } from '#vendor/routing/middleware-doc.js'

const authGuard: Middleware = async (
    context: HttpContext,
    next: () => Promise<void>,
): Promise<void> => {
    const { auth } = context
    if (!auth.check()) {
        context.responseData.status = 401
        context.responseData.payload = {
            status: 'error',
            code: 'unauthorized',
            message: 'Session expired or not found',
        }
        return
    }

    await next()
}

// For the routes doc: no signed-in session cookie, a 401 before the route.
export default describeMiddleware(authGuard, {
    responses: [{ status: 401, description: 'No signed-in session' }],
    security: ['sessionCookie'],
})
