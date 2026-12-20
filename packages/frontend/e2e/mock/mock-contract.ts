import type {
    AnyContract,
    PathOf,
    PathParamNames,
    PathParams,
    QueryOf,
    ResponseOf,
} from 'shared/contracts'
import type { CanonicalErrorResponse } from 'shared/responses'
import type { Api } from './support.js'

// A fake answer of the API by its contract (docs/adr/0005-route-contracts.md): the method and the
// path come from `shared/contracts`, and the answer is typed by the contract's response, so a spec
// cannot fake a field the contract lacks or leave out one it has. This module imports no
// Playwright runtime and only types from `shared`, like fixtures.ts, so a Vitest spec
// (src/__tests__/mock-contract.spec.ts) tests it; the contract is `{ method, path }` at run time
// and carries no schema, so that the fixtures still match the schemas is checked by
// src/__tests__/e2e-fixtures.spec.ts, not here.
//
//     await mockContract(api, adminContracts.users, { status: 'success', items, total: 1, nextCursor: null })
//     await mockContract(api, adminContracts.setUserRole, answer, { params: { id: '7' } })

/** The brand of a branded type (shared/src/brand): ' brand': [primitive, id]. */
interface Branded {
    readonly ' brand': [unknown, unknown]
}

/**
 * The response as it travels: a branded id or date is its plain primitive (a spec writes `'7'`,
 * not `asEntityId('7')`), the rest of the shape is the contract's.
 */
export type Wire<T> = T extends Branded
    ? T extends string
        ? string
        : T extends number
          ? number
          : T
    : T extends readonly (infer U)[]
      ? Wire<U>[]
      : T extends object
        ? { [K in keyof T]: Wire<T[K]> }
        : T

interface BaseOptions {
    /** The HTTP status; 200 when absent. */
    status?: number
    /** The answer waits this long first. */
    delayMs?: number
    /** Runs when the request arrives (`api.calls` has it already). */
    onRequest?: () => void
    /** Answers only this many requests, then the answer registered before takes the route again. */
    times?: number
}

type PathOptions<C> = [PathParamNames<PathOf<C>>] extends [never]
    ? { params?: undefined }
    : { params: PathParams<PathOf<C>> }

type QueryOptions<C> = [QueryOf<C>] extends [undefined]
    ? { query?: undefined }
    : {
          /**
           * The route has a query: `true` answers a request that has one, whatever it is;
           * `'optional'` also one that has none (all its fields are optional); another text names
           * the query that is expected (`'cursor=c1'`).
           */
          query?: boolean | string
      }

export type MockContractOptions<C> = BaseOptions & PathOptions<C> & QueryOptions<C>

/**
 * The path under the configured API prefix a contract names for these parameters and query: `/admin/users/:id/role`
 * with `{ id: '7' }` is `admin/users/7/role`; a parameter is encoded as the client encodes it.
 */
export function mockPathOf(
    contractPath: string,
    params: Readonly<Record<string, string>> = {},
): string {
    return contractPath
        .replace(/^\//, '')
        .split('/')
        .map((segment) => {
            if (!segment.startsWith(':')) return segment
            const value = params[segment.slice(1)]
            if (value === undefined) throw new Error(`mockContract: no value for ${segment}`)
            return encodeURIComponent(value)
        })
        .join('/')
}

/** A query may vary, but a sibling route such as users-online must never match users. */
export function matchesContractUrl(url: URL, path: string, query: boolean | string): boolean {
    if (url.pathname !== path) {
        // A spec may answer any id with '*', never a second path segment.
        if (!path.includes('*')) return false
        const actual = url.pathname.split('/')
        const expected = path.split('/')
        if (actual.length !== expected.length) return false
        if (!expected.every((part, i) => (part === '*' ? actual[i] !== '' : part === actual[i])))
            return false
    }
    if (query === 'optional') return true
    if (typeof query === 'boolean') return (url.search !== '') === query
    return url.search === `?${query}`
}

/** The options are required when the path has a `:param`, otherwise they may be left out. */
type OptionsArgs<C> = [PathParamNames<PathOf<C>>] extends [never]
    ? [options?: MockContractOptions<C>]
    : [options: MockContractOptions<C>]

/**
 * Answers the route of `contract` with `data`. The request is recorded in `api.calls` as by
 * `api.answer`; only the method of the contract is answered, any other method on the path falls
 * through to the handlers registered before.
 */
export function mockContract<C extends AnyContract>(
    api: Api,
    contract: C,
    data: Wire<ResponseOf<C>>,
    ...[options]: OptionsArgs<C>
): Promise<void> {
    return answerContract(api, contract, undefined, data, options)
}

/** The error answer of any route, as the backend writes it (`code`, `message`, `reason`, `details`). */
export type ErrorAnswer = Wire<CanonicalErrorResponse>

/**
 * Answers the route of `contract` with an error: a status of 4xx or 5xx and the canonical error
 * body, whatever the contract's success looks like. With `times: 1` over a `mockContract` of the
 * same route, one call fails and the next one succeeds.
 *
 *     await mockContractError(api, adminContracts.setUserRole, 409,
 *         { status: 'error', code: 'conflict', message: 'Last admin', reason: 'last_admin' },
 *         { params: { id: '7' }, times: 1 })
 */
export function mockContractError<C extends AnyContract>(
    api: Api,
    contract: C,
    status: number,
    error: ErrorAnswer,
    ...[options]: OptionsArgs<C>
): Promise<void> {
    if (status < 400) throw new Error(`mockContractError: ${String(status)} is not an error status`)
    return answerContract(api, contract, status, error, options)
}

function answerContract(
    api: Api,
    contract: AnyContract,
    errorStatus: number | undefined,
    body: unknown,
    options: object | undefined,
): Promise<void> {
    const {
        status = 200,
        params,
        query,
        delayMs,
        onRequest,
        times,
    } = (options ?? {}) as BaseOptions & {
        params?: Record<string, string>
        query?: boolean | string
    }
    return api.answer(mockPathOf(contract.path, params), errorStatus ?? status, body, {
        method: contract.method.toUpperCase(),
        ...(delayMs !== undefined ? { delayMs } : {}),
        ...(onRequest !== undefined ? { onRequest } : {}),
        ...(times !== undefined ? { times } : {}),
        queryMatch: query ?? false,
    })
}
