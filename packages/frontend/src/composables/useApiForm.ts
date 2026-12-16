import { getCurrentScope, onScopeDispose, shallowRef } from 'vue'
import type { ShallowRef } from 'vue'
import type { AnyContract, ResponseOf } from 'shared/contracts'

import type { CallInput } from '@/utils/api-client'
import type { ApiResponse } from '@/utils/api-error'
import { getValidationIssues } from '@/utils/response-normalizer'
import {
    callContract,
    createRequestSlot,
    isSuccessAnswer,
    toQueryError,
    type HttpContract,
    type QueryError,
    type SuccessOf,
} from './useApiQuery'

/**
 * The submit of a form (docs/adr/0010-frontend-data-layer.md): `busy`, the error of the form, the
 * errors of its fields, and one `submit(input)` that returns what the server answered. It sends the
 * request and sorts the answer; what a success does, and every step around the request
 * (a step-up dialog, a queue of saves, a redirect), stays with the component.
 *
 *     const form = useApiForm(adminContracts.setUserRole)
 *     const result = await form.submit({ params: { id }, body: { role } })
 *     if (result.status === 'success') emit('changed', result.data.user.role)
 *
 * The errors of the server come from `details.issues` (a dotted `path` and a `message`):
 * an issue with a path of a field goes to `fieldErrors[path]`; one with `''` or with a path the
 * form does not have (`fields`) goes to `formError`; an answer without issues has its message as
 * `formError`. A business `reason` (`last_admin`) is not a field: it is in `error.reason`, and
 * `errorText` turns it into the text of the form.
 */

export type FormResult<R> =
    | { status: 'success'; data: SuccessOf<R>; response: ApiResponse<R> }
    | { status: 'error'; error: QueryError; response: ApiResponse<R> }
    /** Nothing was sent or the answer was dropped: a submit while one runs, or the form went away. */
    | { status: 'ignored' }

export interface UseApiFormOptions {
    /** The names of the fields the form has; an issue for any other path is the form's own. */
    fields?: readonly string[]
    /** The text of a failed submit, from its status and reason; `undefined` keeps the server's message. */
    errorText?: (error: QueryError) => string | undefined
    fallbackMessage?: string
}

export interface SubmitOptions<R> {
    /**
     * Wraps the request: it gets the call and returns the answer to sort. `busy` stays true until it
     * returns, so a step-up dialog in the middle keeps the form busy.
     */
    around?: (run: () => Promise<ApiResponse<R>>) => Promise<ApiResponse<R>>
}

export interface UseApiFormReturn<C extends AnyContract> {
    busy: ShallowRef<boolean>
    /** The error of the whole form; `null` when there is none. */
    formError: ShallowRef<string | null>
    /** The first message of every field the server refused, by the field's name. */
    fieldErrors: ShallowRef<Readonly<Record<string, string>>>
    submit: (
        input: CallInput<C>,
        options?: SubmitOptions<ResponseOf<C>>,
    ) => Promise<FormResult<ResponseOf<C>>>
    /** Clears the errors and drops the request in flight. */
    reset: () => void
}

export function useApiForm<C extends HttpContract>(
    contract: C,
    options: UseApiFormOptions = {},
): UseApiFormReturn<C> {
    const busy = shallowRef(false)
    const formError = shallowRef<string | null>(null)
    const fieldErrors = shallowRef<Readonly<Record<string, string>>>({})
    const slot = createRequestSlot()
    const known: ReadonlySet<string> | null =
        options.fields === undefined ? null : new Set(options.fields)

    const clearErrors = (): void => {
        formError.value = null
        fieldErrors.value = {}
    }

    const showFailure = (response: ApiResponse<ResponseOf<C>>, error: QueryError): void => {
        const fields: Record<string, string> = {}
        const own: string[] = []
        for (const issue of getValidationIssues(response.data)) {
            if (issue.path === '' || (known !== null && !known.has(issue.path))) {
                own.push(issue.message)
            } else {
                fields[issue.path] ??= issue.message
            }
        }
        fieldErrors.value = fields
        const hasFieldIssues = Object.keys(fields).length > 0
        formError.value =
            options.errorText?.(error) ??
            (own.length > 0 ? own.join(' ') : hasFieldIssues ? null : error.message)
    }

    const submit = async (
        input: CallInput<C>,
        submitOptions: SubmitOptions<ResponseOf<C>> = {},
    ): Promise<FormResult<ResponseOf<C>>> => {
        if (busy.value) return { status: 'ignored' }
        const request = slot.begin()
        busy.value = true
        clearErrors()
        const run = (): Promise<ApiResponse<ResponseOf<C>>> =>
            callContract(contract, input, request.signal)
        let response: ApiResponse<ResponseOf<C>>
        try {
            response = await (submitOptions.around?.(run) ?? run())
        } finally {
            if (request.isCurrent()) busy.value = false
        }
        if (!request.isCurrent()) return { status: 'ignored' }
        if (isSuccessAnswer(response)) {
            return { status: 'success', data: response.data as SuccessOf<ResponseOf<C>>, response }
        }
        const error = toQueryError(response, options.fallbackMessage)
        showFailure(response, error)
        return { status: 'error', error, response }
    }

    const reset = (): void => {
        slot.cancel()
        busy.value = false
        clearErrors()
    }

    if (getCurrentScope() !== undefined)
        onScopeDispose(() => {
            slot.cancel()
        })

    return { busy, formError, fieldErrors, submit, reset }
}
