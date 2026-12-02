// Fixture of no-floating-result.test.mjs: a stand-in for the better-result package, declared as an
// ambient module so the tested code imports it without resolving a package (see the note on
// imports in no-brand-cast.test.mjs). Only the shape the rule looks at: the Ok and Err classes and
// the Result union of better-result@3.
declare module 'better-result' {
    export class Ok<A, E = never> {
        readonly status: 'ok'
        readonly value: A
        isOk(): this is Ok<A, E>
        isErr(): this is Err<A, E>
        match<R>(handlers: { ok: (value: A) => R; err: (error: E) => R }): R
    }
    export class Err<T, E> {
        readonly status: 'error'
        readonly error: E
        isOk(): this is Ok<T, E>
        isErr(): this is Err<T, E>
        match<R>(handlers: { ok: (value: T) => R; err: (error: E) => R }): R
    }
    export type Result<T, E> = Ok<T, E> | Err<T, E>
}
