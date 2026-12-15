import type { WebSocket } from 'uWebSockets.js'
import type { Logger } from 'pino'
import type { BaseType } from '@arktype/type'
import type { Seconds, UnixMs } from 'shared/brand'
import type { InferPayload, Validator } from '#vendor/contracts/validator.js'
import type { BodyKind } from '#vendor/utils/network/http-request-handlers.js'
import type { ResponseCheck } from '#vendor/validation/validate-response.js'
import type { WsMessageBudgetState } from '#vendor/utils/rate-limit/ws-message-budget.js'
import type { WsErrorBody, WsReplyEnvelope, WsRequestEnvelope } from 'shared/ws-client'
import type { Role } from 'shared/access'
import type { SessionAuthState } from 'shared/mfa'

export type Payload = Record<string, unknown> | string | Buffer | number | boolean | bigint | null

export type Params = Record<string, string>

export interface UserConnection {
    ip: string
    userAgent: string
    ip2: string
    user: unknown
    role?: Role
    appType: 'web' | 'pwa'
    isAdminChannelSubscribed?: boolean
    /**
     * Set when the role read of this connection failed; the admin channel is left
     * and `ws_can:` refuses until the next successful read clears it.
     */
    adminChannelPaused?: boolean
    /**
     * The auth state of the session the connection was opened from, copied at
     * upgrade and refreshed after a step-up; none: as AAL1.
     */
    auth?: SessionAuthState
    /**
     * When this connection stops meeting the staff MFA rule; set while it is
     * subscribed to the admin channel. Always a finite instant; absent while the rule
     * is off (the admin channel names that state 'none').
     */
    staffAccessDeadline?: UnixMs
    /** The admin channel was left because the staff MFA proof went stale. */
    mfaStale?: boolean
    uuid: string
    sessionId: string | undefined
    userId: string | undefined
    userToken: string | undefined
    timeStart: UnixMs
    /**
     * Set synchronously when uWS runs the close handler: from then on the socket is dead and
     * every access to it throws. Work that awaited before touching the socket checks it.
     */
    closed?: boolean
    /** The place among the connections of its user and address; freed on close. */
    connectionSlot?: { userId: string; ipKey: string } | undefined
    /** When this connection last wrote lastSeenAt of its session. */
    sessionTouchedAt?: UnixMs
    /** A touch of this connection is in flight (one at a time). */
    sessionTouchInFlight?: boolean
    /** When a failed touch was last logged (at most once a minute). */
    sessionTouchWarnedAt?: number
    /** What the connection sent this minute; created with its first message. */
    messageBudget?: WsMessageBudgetState
}

export interface MyWebSocket extends WebSocket<UserConnection> {
    // sendJson: (data: any) => void;
    // timeout: NodeJS.Timeout,
    // UUID: string,
    id: string
}
export interface Header {
    name: string
    value: string
}
/** The values of the SameSite cookie attribute. */
export type CookieSameSite = 'Strict' | 'Lax' | 'None'

export interface Cookie {
    name: string
    value: string
    path: string | undefined
    httpOnly: boolean | undefined
    secure: boolean | undefined
    expires: Date | undefined
    maxAge: number | undefined
    sameSite: CookieSameSite | undefined
}

/**
 * The context of an HTTP handler. `TParams` are the path parameters: `defineRoute` passes those of
 * the route's contract (`:name` segments), so a handler that names another parameter does not
 * compile.
 */
export interface HttpContext<TPayload = unknown, TQuery = null, TParams = Params> {
    requestId: string
    logger: Logger
    httpData: HttpData<TPayload, TQuery, TParams>
    responseData: ResponseData
    session: Session
    auth: Auth
    /** Aborted when the client disconnects before the response (res.onAborted). */
    signal: AbortSignal
}
export interface WsContext<TPayload = unknown> {
    requestId: string
    ws: MyWebSocket
    wsData: WsData<TPayload>
    responseData: WsResponseData
    /**
     * The connection's data, the same object as `ws.getUserData()` (no session or auth
     * on WsContext; the session is checked before dispatch, the user comes from here).
     */
    userData: UserConnection | null
    logger: Logger
    /** Aborted when this WebSocket connection closes. */
    signal: AbortSignal
}

export type Middleware<TContext = HttpContext> = (
    context: TContext,
    next: () => Promise<void>,
) => Promise<void>

/** The HTTP middlewares a route may name, by name. */
export type HttpMiddlewareMap = Readonly<Record<string, Middleware>>
/** The WS middlewares a route may name, by name. */
export type WsMiddlewareMap = Readonly<Record<string, Middleware<WsContext>>>

/**
 * The middlewares a route may name, by name, one map per transport: a middleware gets the context
 * type it was written for. The application builds them (its kernel) and hands them to the core
 * with its routes, through `initServer`, which passes each map to the handlers of its transport.
 */
export interface MiddlewareMaps {
    readonly http: HttpMiddlewareMap
    readonly ws: WsMiddlewareMap
}

export interface Auth {
    getUserId: () => string | null
    /**
     * The user token of the session cookie this request came with, once the session was
     * verified as current (ADR 0002), or undefined for an anonymous or revoked one. Fixed for
     * the whole request: a login, logout or renewal inside the request does not change it.
     * A change of credentials compares it with users.session_token in the same statement.
     */
    getPresentedUserToken: () => string | undefined
    check: () => boolean
    /**
     * Replaces the session with a new signed-in one (with its device). Answers the
     * device of the new session, or null when nothing was signed in.
     */
    login: (
        userId: string | undefined,
        userToken: string | undefined,
        origin: LoginOrigin,
        /**
         * How the new session was authenticated. Left out: a level-1 sign-in by the
         * origin's method, proven now; for a renewal (`inherit`) the caller passes the state of
         * the session it replaces.
         */
        auth?: SessionAuthState,
    ) => Promise<SessionDevice | null>
    logout: () => Promise<boolean>
    logoutAll: () => Promise<DestroyAllSessionsResult>
    /** The second-step ticket id of the request's cookie. */
    getMfaTicketCookie: () => string | undefined
    /** The value of the cookie the second-step ticket is bound to. */
    getMfaBindCookie: () => string | undefined
    /**
     * Sets (or with null clears) the second-step ticket cookie. A ticket
     * comes with the value of its binding cookie (`bind`), set and cleared with it.
     */
    setMfaTicketCookie: (ticketId: string | null, maxAgeSeconds: Seconds, bind?: string) => void
    /**
     * What a second-step sign-in will create, fixed once so a repeat creates the same
     * session (same id, device, auth state and recovery expiry). Pure: nothing is written.
     */
    planLogin: (
        userId: string,
        origin: LoginOrigin,
        auth: SessionAuthState,
        expectedUserToken: string,
    ) => LoginPlan
    /**
     * Writes the planned session as pending (not in the index, refused by restore),
     * before the transaction of the second step commits. Idempotent per completion.
     */
    prepareLogin: (
        plan: LoginPlan,
        completionId: string,
        ttlSeconds: Seconds,
    ) => Promise<'created' | 'exists' | 'conflict'>
    /**
     * After the commit, makes the planned session active in one Redis transition
     * with the ticket. `activated`: this request did it; `already`: an earlier request did, and the
     * cookie of that same session is issued again while its record exists; `gone`: nothing to
     * activate. After the transition, in this order: the cleanup hook, the effects' claim (and,
     * when claimed, the effects), the deletion of the previous session (a signed-in one's under its
     * user's row lock: SessionDeletionDeferredError when the lock is not taken, nothing
     * deleted), then the cookie. Anything that throws leaves the activation done, issues no cookie
     * and, except a deletion that failed half-way, keeps the browser's previous session: the
     * caller answers 503 and the repeat, with the cookie the browser holds, finds it `already`.
     */
    activateLogin: (
        plan: LoginPlan,
        ticketKey: string,
        completionId: string,
        hooks?: ActivationHooks,
    ) => Promise<'activated' | 'already' | 'gone'>
}

/** What the caller of `activateLogin` runs before the previous session goes. */
export interface ActivationHooks {
    /**
     * Run by every request that gets past the transition (`activated` and `already`), before the
     * effects are claimed and the previous session is deleted; it must be harmless to repeat. It
     * gets the id of the request's own session, which it must leave alone (the activation deletes
     * it under the lock). A throw ends the request without the cookie, the effects unclaimed and
     * the previous session intact.
     */
    cleanup?: (currentSessionId: string) => Promise<void>
    /**
     * Run in the one request that claims the sign-in's effects, before the previous session is
     * deleted and the cookie issued: the caller sends its notices there, never twice. It must not
     * throw (the notices are fire-and-forget). A claim that fails (Redis) throws instead.
     */
    onEffects?: () => void
}

/** A second-step sign-in planned once, stored in the ticket. */
export interface LoginPlan {
    sessionId: string
    userId: string
    /** The session_token the sign-in was confirmed under; the session exists only under it. */
    expectedUserToken: string
    device: SessionDevice
    auth: SessionAuthState
    createdAtMs: number
}

/** Outcome of deleting all sessions of a user (destroyAllSessions, auth.logoutAll). */
export interface DestroyAllSessionsResult {
    /**
     * Deletions Redis confirmed. A command still in flight when the deadline hit may delete
     * more after the answer was given up on, so the real count can be higher.
     */
    deleted: number
    /**
     * The SCAN reached cursor 0 without an error. Not a promise that no record is left: a
     * concurrent request can write one behind the scan. Such a record is already revoked
     * by the rotated session token, so it opens nothing.
     */
    complete: boolean
}

export interface Session {
    sessionInfo: SessionInfo | null
    updateSessionData: (newData: SessionData) => Promise<SessionInfo | null>
    changeSessionData: (newData: SessionData) => Promise<SessionInfo | null>
    /**
     * Removes `keys` only while every `expected` value is still stored, atomically: of
     * two requests consuming the same single-use value one gets `consumed`, and a value replaced
     * meanwhile gives `mismatch` and stays.
     */
    consumeSessionData: (
        expected: Record<string, string>,
        keys: readonly string[],
    ) => Promise<'consumed' | 'mismatch' | 'gone'>
    /**
     * Whether the session's record is still stored: a logout in another tab deletes
     * it without rotating users.session_token, so an operation that does not write to the session
     * asks right before its irreversible step (a mail, an SMS, a link). A cookie-held anonymous
     * session has no record: false.
     */
    isStored: () => Promise<boolean>
    /**
     * The one way to change `data.auth`. Applies `apply` to the stored state (a
     * compare-and-set that reads again on a conflict) and merges: every freshness mark keeps the
     * later time, the level and the sign-in methods never change, a removed recovery state is not
     * brought back. Null when the record is gone.
     */
    updateSessionAuth: (
        apply: (current: SessionAuthState) => SessionAuthState,
        /** Data keys removed in the same write (a consumed TOTP setup). */
        options?: { removeKeys?: readonly string[] },
    ) => Promise<SessionInfo | null>
    /** Deletes the current session's record; it does not issue a new session. */
    destroySession: () => Promise<void>
    /**
     * The request presented a stored session that no longer opens, and its new
     * anonymous session gets no cookie in this response: its CSRF token is not handed out.
     */
    isCookieWithheld?: () => boolean
    /** Run by the server after the handler, right before the response is sent. */
    beforeSend?: () => Promise<void>
}

/** How a session was signed in; see shared `SIGN_IN_METHODS`. */
export type SessionSignInMethod = 'password' | 'oauth' | 'register' | 'passkey'

/**
 * The device of a signed-in session, written when it is created. A renewal
 * (password change, "end all other sessions") keeps every field but `publicId`.
 */
export interface SessionDevice {
    /** HMAC of the session id, computed once at creation; the id the API shows. */
    publicId: string
    ip: string
    /** At most USER_AGENT_MAX_LENGTH characters. */
    userAgent: string
    method: SessionSignInMethod
    provider?: string
    /** ISO time of the sign-in this session (or the one it renews) came from. */
    signedInAt: string
}

/** What `auth.login` records as the device of the new session. */
export type LoginOrigin =
    | { method: 'password' | 'register' | 'passkey' }
    | { method: 'oauth'; provider: string }
    /** A renewal: the device of the session it replaces, the public id aside. */
    | { inherit: SessionDevice }

export interface SessionData extends Record<string, unknown> {
    userId?: string
    userToken?: string
    wsToken?: string
    csrfToken?: string
    device?: SessionDevice
    /** A planned sign-in written before its commit; restore refuses it. */
    pending?: boolean
    /** The second-step completion that created this session. */
    completionId?: string
    /**
     * How the session was authenticated. Written at sign-in and by
     * updateSessionAuth only: updateSessionData and changeSessionData keep the stored one.
     */
    auth?: SessionAuthState
}

export interface SessionInfo {
    id: string
    data: SessionData
    createdAt: string
    updatedAt?: string
    // expiresAt: string;
}

export interface UploadedFile {
    name: string
    filename: string
    type: string
    data: ArrayBuffer
}

export interface HttpData<TPayload = unknown, TQuery = null, TParams = Params> {
    method: Method
    /** The route lets a recovery session in (RouteConfig.allowInRecovery). */
    allowInRecovery?: boolean
    /** The route hands the browser its session (RouteConfig.sessionBootstrap). */
    sessionBootstrap?: boolean
    ip: string | null | undefined
    params: TParams
    payload: TPayload | null
    /**
     * Validated, typed query object. NOT a raw URLSearchParams.
     * - When the route has no `queryValidator`, `TQuery` is inferred as `null`
     *   and reading any field is a TypeScript error (use `InferQuery` to infer).
     * - When the route has a `queryValidator`, `TQuery` is the schema's output
     *   type (after morphs and defaults applied).
     *
     * Duplicate keys are rejected (422) unless the route declares them in
     * `queryArrays`. Unknown keys are rejected (422) unless the route opts in
     * with `queryAllowExtra: true` (loose+strip — extras pass validation but
     * are stripped from this object).
     */
    query: TQuery
    headers: Map<string, string>
    contentType: string | undefined
    cookies: Map<string, string>
    isJson: boolean
    files: Map<string, UploadedFile> | null
    hasFile: (name: string) => boolean
}

/** The error envelope of a refused request (shared/ws-client). */
export type ErrorResponse = WsErrorBody

/** A WS request as the server receives it: the envelope of shared/ws-client. */
export type WsMessage = WsRequestEnvelope

/** A WS reply as the server sends it: the envelope of shared/ws-client. */
export type WsResponseData = WsReplyEnvelope<Payload>

export interface WsData<TPayload = unknown> {
    ws: MyWebSocket
    middlewareData: Record<string, unknown>
    status: string
    payload: TPayload | Payload
}

export interface CookieOptions {
    path: string | undefined
    httpOnly: boolean | undefined
    secure: boolean | undefined
    maxAge: number | undefined
    sameSite: CookieSameSite | undefined
    expires: Date | undefined
}

export interface ResponseData {
    aborted: boolean
    payload: Payload | null
    middlewareData: Record<string, unknown>
    headers: Header[]
    cookies: Map<string, Cookie>
    status: number
    deleteCookie: (
        name: string,
        options?: {
            path?: string
            secure?: boolean
            sameSite?: CookieSameSite
        },
    ) => void
    setCookie: {
        (name: string, value: string, options?: CookieOptions): void
        (cookie: Cookie): void
    }
    /**
     * Sets a response header. A second call with the same name (case-insensitive) replaces the
     * value. Cookies go through `setCookie`.
     */
    setHeader: (name: string, value: string) => void
}

/** A file field of a multipart route, for the routes doc. */
export interface MultipartFileDoc {
    readonly name: string
    readonly required: boolean
}

/** A success status other than the default 200 (RouteConfig.successStatus). */
export type SuccessStatus = 201 | 202 | 302

export type Method = 'get' | 'post' | 'del' | 'put' | 'patch' | 'ws' | 'delete' | 'options'
export type WsRoutes = Record<string, NormalizedRouteItem>
export interface RateLimit {
    windowMs: number
    maxRequests: number
}

// Handler types for routes
type HandlerReturn = Promise<Payload> | Payload
type BivariantHandler<TContext> = {
    bivarianceHack(context: TContext): HandlerReturn
}['bivarianceHack']

export type RouteHandler<TPayload = unknown, TQuery = null> = BivariantHandler<
    HttpContext<TPayload, TQuery> | WsContext<TPayload>
>
// Same bivariance trick as BivariantHandler, with a typed result, for the routes from schemas
// (defineRawRoute / defineRawWsRoute), which are erased to RouteItem. The routes of a contract
// (defineRoute / defineWsRoute) take a plain function of their context instead.
export type TypedHandler<TContext, TOut> = {
    bivarianceHack(context: TContext): TOut | Promise<TOut>
}['bivarianceHack']

/**
 * Base route configuration without handler (for defineRoute and defineRawRoute). `TMiddleware`
 * is the set of middleware names: the vendor layer knows none of them (`string`), the
 * application narrows it to the names of its kernel (app/http).
 */
export interface RouteConfig<
    TValidator extends Validator<unknown> | undefined = undefined,
    TQueryValidator extends Validator<unknown> | undefined = undefined,
    TMiddleware extends string = string,
> {
    url: string
    method: Method
    /**
     * Set by `defineRawRoute({ contract })`: the route's whole path under the API prefix, as the
     * contract says it. The router checks that the group the route is in has that prefix, and
     * takes the URL from here (docs/adr/0005-route-contracts.md).
     */
    contractPath?: string | undefined
    middlewares?: readonly TMiddleware[] | undefined
    validator?: TValidator | undefined
    /**
     * Validator for the query string. When set, `httpData.query` becomes the
     * validated, typed object (not a raw URLSearchParams). When omitted,
     * `httpData.query === null` and reading any field is a TypeScript error.
     */
    queryValidator?: TQueryValidator | undefined
    /**
     * Loose+strip opt-out from default strict mode. When `true`, undeclared
     * query keys are accepted but stripped from `httpData.query` (they never
     * reach the controller). Default: undefined → strict (extras → 422).
     */
    queryAllowExtra?: boolean | undefined
    /**
     * Keys that may appear multiple times in the query. Listed keys are
     * collected via `URLSearchParams.getAll` into a `string[]`. Other keys
     * appearing more than once result in a 422 (duplicate key error).
     */
    queryArrays?: readonly string[] | undefined
    description?: string | undefined
    rateLimit?: RateLimit | undefined
    groupRateLimit?: RateLimit | undefined
    parametersKey?: string[]
    requestBody?: RequestSchema
    ResponseSchema?: BaseType | undefined
    /**
     * The status the handler answers on success when it is not 200: 201 (created), 202
     * (accepted) or 302 (a redirect, with `Location`). For the routes doc and OpenAPI only; the
     * handler still sets `responseData.status` itself (`success-status.spec.ts` checks both agree).
     */
    successStatus?: SuccessStatus | undefined
    /**
     * Set from a multipart contract: the field names its files travel under. Read by the routes
     * doc only; the handler reads the files from `httpData.files`.
     */
    multipartFiles?: readonly MultipartFileDoc[] | undefined
    /** Allowed request body Content-Type kinds. Defaults to ['json'] for POST/PUT routes. */
    allowedContentTypes?: BodyKind[] | undefined
    /**
     * Largest request body this route accepts, in bytes. The smaller of this and the
     * global limit of the body's kind applies (APP_MAX_*_BODY_SIZE), so a route can only
     * tighten it. For a multipart upload it is the whole body: the file plus its framing.
     */
    maxBodySize?: number | undefined
    /**
     * The body is read only when the request carries the cookie of a signed-in session
     * ; otherwise 401 before a byte is buffered. For routes behind `auth_guard`
     * that take a large body: the body is read before the middlewares run, so without this
     * an anonymous client makes the server buffer the whole upload to answer 401.
     */
    signedInBeforeBody?: boolean | undefined
    /**
     * A recovery session may use this route. Every other route behind
     * `session_web` answers 403 `recovery_session` to such a session.
     */
    allowInRecovery?: boolean | undefined
    /**
     * The route is how the client learns its session and CSRF token (main/init). A
     * request that presents a stored session that no longer opens gets an anonymous cookie only
     * from such a route (or when it stores anonymous state): elsewhere that cookie could overwrite
     * the one a password change or sign-in of the same browser has just issued.
     */
    sessionBootstrap?: boolean | undefined
}

// RouteItem with handler - uses function overload pattern for type erasure
export interface RouteItem<
    TValidator extends Validator<unknown> | undefined = Validator<unknown> | undefined,
    TQueryValidator extends Validator<unknown> | undefined = Validator<unknown> | undefined,
> extends RouteConfig<TValidator, TQueryValidator> {
    handler: TValidator extends Validator<unknown>
        ? TQueryValidator extends Validator<unknown>
            ? RouteHandler<InferPayload<TValidator>, InferPayload<TQueryValidator>>
            : RouteHandler<InferPayload<TValidator>>
        : TQueryValidator extends Validator<unknown>
          ? RouteHandler<unknown, InferPayload<TQueryValidator>>
          : RouteHandler
}

/**
 * A route after routesHandler: responseCheck is always set, to the runtime
 * ResponseSchema check or to null for a route without a schema, so the request path
 * only compares it with null.
 */
export interface NormalizedRouteItem extends RouteItem {
    responseCheck: ResponseCheck | null
}

export interface ResponseSchema {
    type: string // Name of the response type
    description?: string
    example?: Record<string, unknown>
    schema?: Record<string, SchemaField>
}

export interface RequestSchema {
    description?: string
    example?: Record<string, unknown>
    schema?: Record<string, SchemaField>
}

export interface SchemaField {
    type: 'string' | 'number' | 'boolean' | 'object' | 'array'
    description?: string
    required?: boolean
    example?: Record<string, unknown>
    items?: SchemaField // For arrays
    properties?: Record<string, SchemaField> // For objects
}
/** A group of routes; `TMiddleware` as in RouteConfig. */
export interface groupRouteItem<TMiddleware extends string = string> {
    group: routeList<TMiddleware>
    middlewares?: readonly TMiddleware[]
    rateLimit?: RateLimit
    description?: string
    prefix: string
}

export interface WebSocketConnectionEvent {
    userId: string
    sessionId: string
    uuid: string
    ip: string
    userAgent: string
    timestamp: number
    ws: MyWebSocket
}

export interface WebSocketDisconnectionEvent {
    userId: string
    sessionId: string
    uuid: string
    code: number
    timestamp: number
}
/**
 * The route table. A route is erased to RouteItem by its definer, which checked its middleware
 * names; the groups keep `TMiddleware`, so `satisfies routeList<Names>` checks theirs.
 */
export type routeList<TMiddleware extends string = string> = (
    RouteItem | groupRouteItem<TMiddleware>
)[]
