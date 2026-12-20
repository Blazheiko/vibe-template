import { type, type Type } from '@arktype/type'

import type { ValidationIssue, ValidationResult, Validator } from '#vendor/contracts/validator.js'

export function arkValidator<T>(schema: Type<T>): Validator<T> {
    return {
        validate(input: unknown): ValidationResult<T> {
            const result: unknown = schema(input)
            if (result instanceof type.errors) {
                const issues: ValidationIssue[] = [...result].map((error) => ({
                    path: error.propString,
                    message: error.message,
                }))
                const messages =
                    issues.length > 0 ? issues.map((issue) => issue.message) : [result.summary]

                return { ok: false, messages, issues }
            }

            // The schema has just accepted `input`; for a generic T, ArkType types its output as
            // T's output distillation, which TypeScript cannot relate back to T.
            // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- validated by `schema` above
            return { ok: true, value: result as T }
        },
        describe: () => schema,
    }
}
