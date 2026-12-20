import { expect } from '@playwright/test'
import type { Page, Request } from '@playwright/test'
import type { AnyContract } from 'shared/contracts'
import { mockPathOf } from './mock-contract.js'
import { MOCK_API_PREFIX } from '../../playwright.shared.js'

// The requests one action of a test sends, checked by what was expected of that action: which
// request (method and path), how many times, and the status the mock answered it with. The action
// ends with what the UI shows after the answer (an error, a closed dialog), so it is over when the
// helper counts; nothing here waits a fixed time or watches the page for "an error after N ms".
//
//     await expectRequests(page, [{ method: 'PATCH', path: 'account/profile', status: 500 }], async () => {
//         await save.dblclick()
//         await expect(form.getByRole('alert')).toHaveText('Server error')
//     })

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export interface ExpectedRequest {
    method: HttpMethod
    /** The path under the API prefix (`auth/login`, `admin/users/7/role`); the query is not part. */
    path: string
    /** How many such requests the action sends; 1 when absent. */
    times?: number
    /** The status each of them was answered with: the branch the test means is the one it drove. */
    status?: number
}

export interface ExpectRequestsOptions {
    /**
     * No other API request during the action: the request budget of a scenario. Without it the
     * action may send other requests, and only the expected ones are counted.
     */
    exclusive?: boolean
}

/** The method and the path of a contract for these parameters, to spread into an expectation. */
export function requestOf(
    contract: AnyContract,
    params: Readonly<Record<string, string>> = {},
): { method: HttpMethod; path: string } {
    return {
        method: contract.method.toUpperCase() as HttpMethod,
        path: mockPathOf(contract.path, params),
    }
}

const apiPathOf = (path: string): string => `/${MOCK_API_PREFIX}/${path.replace(/^\/+/, '')}`
const describe = (request: Request): string =>
    `${request.method()} ${new URL(request.url()).pathname}`

/**
 * Runs `action` and checks the API requests the page sent while it ran against `expected`:
 * every expectation matches exactly `times` requests, each answered with `status`. Returns the
 * requests of the expectations, in the order they were sent, for checks of their bodies.
 */
export async function expectRequests(
    page: Page,
    expected: readonly ExpectedRequest[],
    action: () => Promise<void>,
    options: ExpectRequestsOptions = {},
): Promise<Request[]> {
    const sent: Request[] = []
    const onRequest = (request: Request): void => {
        if (new URL(request.url()).pathname.startsWith(`/${MOCK_API_PREFIX}/`)) sent.push(request)
    }
    page.on('request', onRequest)
    try {
        await action()
    } finally {
        page.off('request', onRequest)
    }

    const matches = (request: Request, expectation: ExpectedRequest): boolean =>
        request.method() === expectation.method &&
        new URL(request.url()).pathname === apiPathOf(expectation.path)
    const matched: Request[] = []
    for (const expectation of expected) {
        const own = sent.filter((request) => matches(request, expectation))
        const name = `${expectation.method} ${apiPathOf(expectation.path)}`
        expect(own.map(describe), `requests ${name} of the action`).toHaveLength(
            expectation.times ?? 1,
        )
        if (expectation.status !== undefined) {
            const statuses = await Promise.all(
                own.map(async (request) => (await request.response())?.status() ?? null),
            )
            expect(statuses, `the answers to ${name}`).toEqual(own.map(() => expectation.status))
        }
        matched.push(...own)
    }
    if (options.exclusive === true) {
        const other = sent.filter((request) => !expected.some((e) => matches(request, e)))
        expect(other.map(describe), 'API requests the action was not expected to send').toEqual([])
    }
    return sent.filter((request) => matched.includes(request))
}
