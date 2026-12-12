import { Result } from 'better-result'
import { vi } from 'vitest'

import { notFound, type AppResult } from '#app/shared/errors/errors.js'
import { UserId } from '#app/shared/domain/ids.js'

// The fake request of the feat-262 contract table (app/routes/entity-id-inputs.spec.ts and the
// module tables next to their controllers): a controller is called with its services mocked, so a
// test sees what reaches the service, or the status the controller answers.

/** 2^63: one past the largest id a bigint column holds. */
export const TOO_BIG = '9223372036854775808'

export const notFoundResult = (): AppResult<never> => Result.err(notFound('Thing', 'Not found'))

export interface ControllerInput {
    params?: Record<string, string>
    query?: Record<string, unknown>
    payload?: unknown
}

/** A signed-in request (user 7) with the parts a controller reads. */
function contextOf(input: ControllerInput) {
    return {
        auth: {
            check: () => true,
            getUserId: () => '7',
            getPresentedUserToken: () => 'token',
        },
        session: { sessionInfo: undefined, isStored: () => Promise.resolve(true) },
        httpData: {
            params: input.params ?? {},
            query: input.query ?? {},
            payload: input.payload ?? null,
        },
        responseData: { status: 200, payload: null, headers: [], cookies: [] },
        requestId: 'req-1',
        logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
        signal: new AbortController().signal,
    }
}

/** Runs a handler on a fake context (typed `never`: each handler wants its own context type). */
export const call = async (
    handler: (context: never) => Promise<unknown>,
    input: ControllerInput,
): Promise<number> => {
    const context = contextOf(input)
    await handler(context as never)
    return context.responseData.status
}

/** User 7 of `contextOf`, as an authenticated group hands it to its handlers. */
export const USER_7 = UserId.parse('7')!

/** The id the mocked service got as the first field of interest, or `undefined` if not called. */
export const firstArg = (
    fn: ReturnType<typeof vi.fn>,
    pick: (args: unknown[]) => unknown,
): unknown => (fn.mock.calls.length === 0 ? undefined : pick(fn.mock.calls[0] as unknown[]))

/** The raw ids every id input refuses before its service. */
export const REFUSED_IDS = ['0', '007', TOO_BIG, ' 1'] as const
