import { randomUUID } from 'node:crypto'
import * as uWS from 'uWebSockets.js'
import type { HttpRequest, HttpResponse, WebSocket, TemplatedApp } from 'uWebSockets.js'
import appConfig from '#config/app.js'
import corsConfig from '#config/cors.js'
import sessionConfig from '#config/session.js'
import state from '#vendor/start/state.js'
import { createResponseData } from '#vendor/utils/network/response-data.js'
import { hasResponseBody, isEmptyPayload } from '#vendor/utils/network/response-body.js'
import {
    onMessage,
    onOpen,
    onClose,
    handleUpgrade,
    closeAllWs,
} from '#vendor/utils/network/ws-handlers.js'
import {
    getHeaders,
    getData,
    extractParameters,
    parseCookies,
    detectBodyKind,
    resolveMaxBodySize,
    type BodyKind,
    type RequestAbortSignal,
} from '#vendor/utils/network/http-request-handlers.js'
import { normalizePath } from '#vendor/utils/helpers/normalize-path.js'
import { PayloadTooLargeError } from '#vendor/utils/network/errors/payload-too-large-error.js'
import { SignInRequiredBeforeBodyError } from '#vendor/utils/network/errors/sign-in-required-before-body-error.js'
import { isSignedInSessionCookie } from '#vendor/utils/session/signed-in-cookie.js'
import { UnsupportedMediaTypeError } from '#vendor/utils/network/errors/unsupported-media-type-error.js'
import {
    classifiedErrorBody,
    classifyError,
    logClassifiedError,
} from '#vendor/utils/network/errors/classify-error.js'
import logger from '#vendor/utils/logger.js'
import { isWsChannel, type WsChannel } from 'shared/guards'
import {
    buildStatusErrorBody,
    setHeaders,
    setCookies,
    setSecurityHeaders,
    setApiCacheHeader,
    writeHttpStatus,
} from '#vendor/utils/network/http-response-handlers.js'
import executeMiddlewares from '#vendor/utils/middlewares/core/execute-httpMiddlewares.js'
import checkRateLimit, { checkGlobalRateLimit } from '#vendor/utils/rate-limit/http-rate-limit.js'
import { clientKey } from '#vendor/utils/rate-limit/rate-limit-store.js'
import type {
    Cookie,
    HttpContext,
    HttpData,
    HttpMiddlewareMap,
    MiddlewareMaps,
    MyWebSocket,
    NormalizedRouteItem,
    ResponseData,
    RouteItem,
    Payload,
    UploadedFile,
    UserConnection,
    routeList,
    WsRoutes,
    WsMiddlewareMap,
} from '#vendor/types/types.js'
import contextHandler from '#vendor/utils/context/http-context.js'
import {
    cacheStaticSource,
    staticHandler,
    staticCacheHandler,
} from '#vendor/start/static-server.js'
import getIP from '#vendor/utils/network/get-ip.js'
import { serializeRoutesDoc } from '#vendor/routing/serialize-routes.js'
import { docRoutesPolicy } from '#vendor/routing/doc-routes-policy.js'
import { isBodyMethod } from '#vendor/routing/body-methods.js'
import { makeJson } from '#vendor/utils/helpers/json-handlers.js'
import { validateRoutePayload } from '#vendor/validation/validate-route-payload.js'
import { flattenQuery } from '#vendor/validation/flatten-query.js'
import { guardErrorReasonAtExit, isErrorBody } from '#vendor/utils/errors/error-reason-guard.js'

export type {
    HttpRequest,
    HttpResponse,
    us_socket_context_t,
    us_listen_socket,
    WebSocket,
    TemplatedApp,
    CompressOptions,
} from 'uWebSockets.js'

const server: TemplatedApp = uWS.App()

interface ServerRoutes {
    httpRoutes: NormalizedRouteItem[]
    wsRoutesByUrl: Readonly<WsRoutes>
    sourceHttpRoutes: routeList
    sourceWsRoutes: routeList
    /** The middlewares the routes name, by name, per transport: the application's kernel. */
    middlewares: MiddlewareMaps
}

// The type limits callers at compile time; the runtime check covers values that
// bypass it (casts, untyped data), so nothing is published to an arbitrary topic.
// Returns true when the channel is allowed and publish was called; it does not
// confirm delivery (the uWS publish result is ignored). `message` is the serialized
// broadcast JSON, built by broadcastService after the event schema check.
const broadcastToChannel = (channel: WsChannel, event: string, message: string): boolean => {
    if (!isWsChannel(channel)) {
        logger.warn(
            { channel: String(channel).slice(0, 64), event },
            'broadcastToChannel: unknown channel, message dropped',
        )
        return false
    }
    server.publish(channel, message)
    return true
}

const configureWebsockets = (
    server: TemplatedApp,
    wsRoutesByUrl: Readonly<WsRoutes>,
    wsMiddlewares: WsMiddlewareMap,
): TemplatedApp => {
    // The behaviour is typed by the connection data, so a socket is a
    // WebSocket<UserConnection> and only the `id` of MyWebSocket is asserted.
    return server.ws<UserConnection>(`/${appConfig.pathPrefix}/websocket`, {
        compression: 0,
        idleTimeout: 120, // According to protocol
        maxPayloadLength: 1 * 1024 * 1024,
        maxBackpressure: 64 * 1024,
        open: (ws: WebSocket<UserConnection>): void => {
            onOpen(ws as MyWebSocket)
        },
        message: (ws: WebSocket<UserConnection>, message: ArrayBuffer, isBinary: boolean) =>
            onMessage(ws as MyWebSocket, message, isBinary, wsRoutesByUrl, wsMiddlewares),
        upgrade: handleUpgrade,
        close: (ws: WebSocket<UserConnection>, code: number, message: ArrayBuffer): void => {
            onClose(ws as MyWebSocket, code, message).catch((error: unknown) => {
                logger.error({ err: error }, 'WebSocket close handler failed')
            })
        },
    })
}

interface RequestMetadata {
    ip: string
    cookies: Map<string, string>
    query: URLSearchParams
    headers: Map<string, string>
    params: Record<string, string>
    contentType: string | undefined
    bodyKind: BodyKind
    hasBody: boolean
}

// uWS `req` is only valid until the first `await`. Collect everything
// synchronously here so rate-limit (and any other pre-body checks) can run
// against a detached snapshot.
const collectRequestMetadata = (
    req: HttpRequest,
    res: HttpResponse,
    route: RouteItem,
): RequestMetadata => {
    const cookies: Map<string, string> = parseCookies(req.getHeader('cookie'))
    const query = new URLSearchParams(req.getQuery())
    const headers = getHeaders(req)
    const params: Record<string, string> =
        route.parametersKey !== undefined && route.parametersKey.length > 0
            ? extractParameters(route.parametersKey, req)
            : {}
    const contentType = headers.get('content-type')
    const ip = getIP(req, res)
    const hasBody = isBodyMethod(route.method)
    const bodyKind: BodyKind = contentType !== undefined ? detectBodyKind(contentType) : 'other'

    return {
        ip,
        cookies,
        query,
        headers,
        params,
        contentType,
        bodyKind,
        hasBody,
    }
}

/**
 * Validates the query string when the route declares a `queryValidator`.
 * Runs after rate-limit and before body parsing — so middleware and the
 * handler always see either a typed object (validator present) or `null`
 * (validator absent), never a raw `URLSearchParams`.
 */
export const validateQuery = (meta: RequestMetadata, route: RouteItem): unknown => {
    if (route.queryValidator === undefined) {
        return null
    }
    const arrayKeys = new Set<string>(route.queryArrays ?? [])
    const flattened = flattenQuery(meta.query, arrayKeys)
    return validateRoutePayload(route.queryValidator, flattened)
}

const hasBodyFraming = (headers: Map<string, string>): boolean => {
    if (headers.has('transfer-encoding')) return true
    const contentLength = headers.get('content-length')
    // "0", "00", … all mean zero bytes (RFC 9110 §8.6); anything else,
    // including malformed values, is treated as a body.
    return contentLength !== undefined && !/^0+$/.test(contentLength.trim())
}

export const readAndParseBody = async (
    res: HttpResponse,
    meta: RequestMetadata,
    route: RouteItem,
    abortSignal: RequestAbortSignal,
): Promise<{
    payload: Payload | null
    files: Map<string, UploadedFile> | null
}> => {
    if (!meta.hasBody) {
        return { payload: null, files: null }
    }

    // A route that takes its body only from a signed-in user refuses an
    // anonymous request here, before a byte is buffered. One HMAC over the cookie, no I/O; the
    // session middleware still decides whether that session exists.
    if (
        route.signedInBeforeBody === true &&
        !isSignedInSessionCookie(meta.cookies.get(sessionConfig.cookieName))
    ) {
        throw new SignInRequiredBeforeBodyError()
    }

    const allowed: BodyKind[] = route.allowedContentTypes ?? ['json']

    if (meta.contentType === undefined) {
        if (route.validator === undefined) {
            return { payload: null, files: null }
        }
        // API contract (RFC 9110 §8.3 does not require 415 here): body framing
        // without Content-Type is rejected before reading; no framing means an
        // empty body, validated like empty JSON. Transfer-Encoding counts as
        // framing even if the chunked body turns out empty (RFC 9112 §6.3).
        if (hasBodyFraming(meta.headers)) {
            logger.warn(
                { routeUrl: route.url, routeMethod: route.method, allowed },
                'Request body without Content-Type rejected',
            )
            throw new UnsupportedMediaTypeError(null, allowed)
        }
        return {
            payload: validateRoutePayload(route.validator, {}) as Payload,
            files: null,
        }
    }

    if (!allowed.includes(meta.bodyKind)) {
        logger.warn(
            {
                routeUrl: route.url,
                routeMethod: route.method,
                receivedContentType: meta.contentType,
                allowed,
            },
            'Content-type rejected — add allowedContentTypes to this route if multipart is intentional',
        )
        throw new UnsupportedMediaTypeError(meta.contentType, allowed)
    }

    const limit = resolveMaxBodySize(meta.bodyKind, route.maxBodySize)
    const rawContentLength = meta.headers.get('content-length')
    const declared =
        rawContentLength !== undefined && /^\d+$/.test(rawContentLength)
            ? Number(rawContentLength)
            : null
    if (declared !== null && declared > limit) {
        throw new PayloadTooLargeError(limit, meta.contentType)
    }

    const result = await getData(
        res,
        meta.contentType,
        meta.headers,
        limit,
        abortSignal,
        clientKey(meta.ip),
    )

    if (route.validator !== undefined && result.payload !== null) {
        return {
            payload: validateRoutePayload(route.validator, result.payload) as Payload,
            files: result.files,
        }
    }

    return { payload: null, files: result.files }
}

const NO_BODY_SKIPPED_HEADERS = ['content-type', 'content-length'] as const

/**
 * Runtime ResponseSchema check of what the handler returned. Only a response that will carry
 * the handler payload is checked: whatever the status (a /ready 503 included), but not 3xx/204/205 or an empty
 * payload. The check returns what to send; a rejected payload becomes a canonical 500: the handler headers
 * may describe the rejected payload (ETag, Content-Disposition, ...) and are
 * dropped, the cookies stay because the session has already changed.
 */
const checkHandlerResponse = (
    route: NormalizedRouteItem,
    responseData: ResponseData,
    requestId: string,
): void => {
    if (route.responseCheck === null) return
    const { status, payload } = responseData
    if (isEmptyPayload(payload) || !hasResponseBody(status, payload)) return
    const result = route.responseCheck(payload, { route: route.url, transport: 'http', requestId })
    if (result.ok) {
        // The original object, or its copy without keys undeclared in the schema (log mode).
        responseData.payload = result.payload as Payload
        return
    }
    responseData.status = 500
    responseData.headers.length = 0
    responseData.payload = { ...buildStatusErrorBody(500) }
}

const sendResponse = (
    res: HttpResponse,
    responseData: ResponseData,
    requestOrigin: string | undefined,
    route: string,
): void => {
    // Every error body leaves through here or sendErrorResponse: middleware refusals, routes
    // without a ResponseSchema and controller errors alike.
    if (isErrorBody(responseData.payload)) {
        responseData.payload = guardErrorReasonAtExit(
            responseData.payload,
            { route, transport: 'http' },
            () => {
                // Like a rejected ResponseSchema: the handler headers describe the dropped body.
                responseData.status = 500
                responseData.headers.length = 0
                return { ...buildStatusErrorBody(500) }
            },
        )
    }
    const { status } = responseData
    // Only null and undefined are "no payload"; false, 0 and "" are JSON data.
    // undefined is outside the Payload type but a handler cast can still yield it.
    const payload = responseData.payload as Payload | undefined
    const emptyPayload = isEmptyPayload(payload)
    const noBody = !hasResponseBody(status, payload)
    // 200 with nothing to send becomes 204; another 2xx (201, 202, …) keeps its meaning.
    const sentStatus = status === 200 && emptyPayload ? 204 : status
    writeHttpStatus(res, sentStatus)
    if (!noBody) res.writeHeader('content-type', 'application/json')
    setSecurityHeaders(res, responseData.headers)
    setApiCacheHeader(res, responseData.headers)
    // A response without a body has no controller-set Content-Type or
    // Content-Length: uWS frames it itself (res.end writes Content-Length: 0,
    // endWithoutBody writes none, as 204 requires).
    if (responseData.headers.length > 0)
        setHeaders(res, responseData.headers, noBody ? NO_BODY_SKIPPED_HEADERS : undefined)
    if (responseData.cookies.size > 0) setCookies(res, responseData.cookies)
    if (corsConfig.enabled) setCorsHeader(res, requestOrigin)
    // While the server stops, the keep-alive connection closes with this answer (uWS adds
    // `Connection: close`), so it brings no further request.
    const close = stopping
    if (sentStatus === 204 || sentStatus === 304) {
        // res.end() would add Content-Length: 0, which 204 must not carry
        // (RFC 9110 §8.6) and which would misstate the representation in a 304.
        res.endWithoutBody(undefined, close)
    } else if (noBody) {
        res.end(undefined, close)
    } else if (emptyPayload) {
        res.end(makeJson(buildStatusErrorBody(status)), close)
    } else res.end(makeJson(payload), close)
}

interface CanonicalErrorBody {
    status: 'error'
    code: string
    message: string
    details?: unknown
    reason?: string
}

/** What the request already decided about the response before it failed. */
interface ErrorResponseExtras {
    /** Set by the session layer or the handler; the session may already have changed. */
    cookies?: ReadonlyMap<string, Cookie> | undefined
    /** Request Origin, for the CORS headers a browser needs to read the error. */
    origin?: string | undefined
    /** Close the connection with the answer: the rest of the request body is not read. */
    closeConnection?: boolean | undefined
    /** The route, for the log record of a reason outside the catalog. */
    route?: string | undefined
}

const sendErrorResponse = (
    res: HttpResponse,
    status: number,
    body: CanonicalErrorBody,
    headers: Readonly<Record<string, string>> = {},
    extras: ErrorResponseExtras = {},
): void => {
    let sentStatus = status
    let sentHeaders = headers
    const sent = guardErrorReasonAtExit(
        body,
        { route: extras.route, transport: 'http' },
        (): CanonicalErrorBody => {
            sentStatus = 500
            sentHeaders = {}
            return { ...buildStatusErrorBody(500) }
        },
    )
    res.cork(() => {
        writeHttpStatus(res, sentStatus)
        setSecurityHeaders(res)
        setApiCacheHeader(res)
        for (const [name, value] of Object.entries(sentHeaders)) {
            res.writeHeader(name, value)
        }
        if (extras.cookies !== undefined && extras.cookies.size > 0) {
            setCookies(res, extras.cookies)
        }
        if (corsConfig.enabled) setCorsHeader(res, extras.origin)
        res.writeHeader('content-type', 'application/json')
        // uWS adds `Connection: close` itself and closes the socket once the answer is out.
        res.end(makeJson(sent), extras.closeConnection === true || stopping)
    })
}

interface HttpSentryContext {
    requestId?: string | undefined
    userId?: string | undefined
    route?: string | undefined
    method?: string | undefined
}

const definedFields = (context: HttpSentryContext): Record<string, string> =>
    Object.fromEntries(
        Object.entries(context).filter(
            (entry): entry is [string, string] => entry[1] !== undefined,
        ),
    )

export const handleError = (
    res: HttpResponse,
    error: unknown,
    sentryContext?: HttpSentryContext,
    extras?: ErrorResponseExtras,
): void => {
    // The request's own logger: every record carries requestId (and userId when
    // known), including 413/415/422 thrown before the handler context exists.
    const classified = classifyError(error, {
        exposeInternalMessage: appConfig.env === 'local' && !appConfig.isProductionLike,
    })
    logClassifiedError(logger.child(definedFields(sentryContext ?? {})), classified)
    sendErrorResponse(
        res,
        classified.status,
        { status: 'error', ...classifiedErrorBody(classified) },
        classified.headers,
        {
            ...extras,
            route: extras?.route ?? sentryContext?.route,
            ...(classified.closeConnection === true ? { closeConnection: true } : {}),
        },
    )
}

const docRoutesEnabled = (): boolean => docRoutesPolicy(appConfig.env, appConfig) === 'enabled'

const docRoutesHandler = (res: HttpResponse, req: HttpRequest, routes: ServerRoutes): void => {
    if (state['listenSocket'] !== undefined && docRoutesEnabled()) {
        try {
            const doc = serializeRoutesDoc(
                routes.sourceHttpRoutes,
                routes.sourceWsRoutes,
                appConfig.pathPrefix,
                routes.middlewares,
            )

            res.cork(() => {
                writeHttpStatus(res, 200)
                setSecurityHeaders(res)
                res.writeHeader('content-type', 'application/json')
                res.end(makeJson(doc))
            })
        } catch (err: unknown) {
            res.cork(() => {
                handleError(res, err, {
                    route: req.getUrl(),
                    method: req.getMethod(),
                })
            })
        }
    } else {
        sendErrorResponse(res, 404, {
            status: 'error',
            code: 'not_found',
            message: 'Not found',
        })
    }
}

// The graceful stop. stopServer() sets `stopping`: a request that arrives afterwards (on a
// keep-alive connection the closed listening socket does not end) is answered 503 and its
// connection closed; a request already running finishes and closes its connection with its answer.
// drainHttp() waits for the requests in flight, bounded in time.
let stopping = false
let requestsInFlight = 0
const idleWaiters = new Set<() => void>()

const requestEnded = (): void => {
    requestsInFlight -= 1
    if (requestsInFlight > 0) return
    for (const resolve of idleWaiters) resolve()
    idleWaiters.clear()
}

/** The HTTP requests whose handlers are running. */
const httpRequestsInFlight = (): number => requestsInFlight

/**
 * Waits until no HTTP request is in flight, at most `timeoutMs`. True when they all finished;
 * false (one warning with the count) when some were still running at the bound.
 */
const drainHttp = async (timeoutMs: number): Promise<boolean> => {
    if (requestsInFlight === 0) return true
    let timer: NodeJS.Timeout | undefined
    let onIdle: (() => void) | undefined
    const idle = await Promise.race([
        new Promise<true>((resolve) => {
            onIdle = (): void => {
                resolve(true)
            }
            idleWaiters.add(onIdle)
        }),
        new Promise<false>((resolve) => {
            timer = setTimeout(() => {
                resolve(false)
            }, timeoutMs)
        }),
    ])
    clearTimeout(timer)
    if (onIdle !== undefined) idleWaiters.delete(onIdle)
    if (!idle) {
        logger.warn(
            { requestsInFlight, drainMs: timeoutMs },
            'Shutdown: HTTP requests still running after the drain',
        )
    }
    return idle
}

const setHttpHandler = async (
    res: HttpResponse,
    req: HttpRequest,
    route: NormalizedRouteItem,
    httpMiddlewares: HttpMiddlewareMap,
): Promise<void> => {
    if (stopping || state['listenSocket'] === undefined) {
        sendErrorResponse(
            res,
            503,
            { status: 'error', code: 'service_unavailable', message: 'The server is stopping' },
            {},
            { origin: req.getHeader('origin'), closeConnection: true, route: route.url },
        )
        return
    }
    requestsInFlight += 1
    try {
        await handleHttpRequest(res, req, route, httpMiddlewares)
    } finally {
        requestEnded()
    }
}

const handleHttpRequest = async (
    res: HttpResponse,
    req: HttpRequest,
    route: NormalizedRouteItem,
    httpMiddlewares: HttpMiddlewareMap,
): Promise<void> => {
    // Single onAborted registration — uWS res.onAborted() is a single slot,
    // re-registering replaces the previous handler. We wire readData via
    // RequestAbortSignal instead of calling res.onAborted() a second time.
    const abortSignal: RequestAbortSignal = { aborted: false }
    // Standard signal for handlers (e.g. to cancel an AI call when the client leaves).
    const requestAbort = new AbortController()
    res.onAborted(() => {
        abortSignal.aborted = true
        abortSignal.onAbort?.()
        requestAbort.abort()
    })
    const responseData = createResponseData()
    // From the first step, so errors before the handler (413/415/422) are traceable.
    const requestId = randomUUID()
    // Read when the error happens: the session middleware sets the user later.
    let context: HttpContext | undefined

    // Before the metadata: collecting it validates the path parameters and can throw, and
    // that 400 still needs the CORS headers for a cross-origin client to read it.
    // An empty value (no header) is the same as no origin for the CORS check.
    const origin = req.getHeader('origin')

    try {
        // Step 1: snapshot req synchronously — it is only valid until the first await.
        const meta = collectRequestMetadata(req, res, route)

        // Step 2: rate-limit BEFORE reading body. Otherwise an attacker can make
        // the server buffer and parse up to maxOctetStreamBodySize even on blocked
        // routes, which is a DoS vector.
        //
        // Sync by design: with an `await` here, uWS can deliver the body of a small
        // POST before readData registers res.onData(), and the handler would hang
        // pending forever.
        // L1 (per IP, all API requests) first, then the stricter per-route limit.
        const rateLimitPassed =
            checkGlobalRateLimit(meta.ip, responseData) &&
            checkRateLimit(meta.ip, responseData, route, route.groupRateLimit)

        if (!rateLimitPassed) {
            if (abortSignal.aborted) return
            res.cork(() => {
                sendResponse(res, responseData, origin, route.url)
            })
            return
        }

        // Step 3: validate query. Done before body so we don't waste IO/parse
        // budget on an already-invalid query, and so middleware sees a typed
        // object on routes with a queryValidator. When the route has no
        // queryValidator, this returns null — handlers must opt in to query
        // by declaring a schema.
        const validatedQuery = validateQuery(meta, route)

        // Step 4: now that the client is not rate-limited and the query is
        // validated, read and parse the body.
        const { payload, files } = await readAndParseBody(res, meta, route, abortSignal)

        // Step 5: middleware chain + handler.
        const httpData: HttpData = {
            method: route.method,
            allowInRecovery: route.allowInRecovery === true,
            sessionBootstrap: route.sessionBootstrap === true,
            ip: meta.ip,
            params: meta.params,
            payload,
            query: validatedQuery as HttpData['query'],
            headers: meta.headers,
            contentType: meta.contentType,
            cookies: meta.cookies,
            isJson: meta.hasBody && meta.bodyKind === 'json',
            files,
            hasFile: (name: string): boolean => files?.has(name) ?? false,
        }
        context = contextHandler(httpData, responseData, requestAbort.signal, requestId)

        if (
            (route.middlewares?.length === 0 ||
                (await executeMiddlewares(route.middlewares, context, httpMiddlewares))) &&
            responseData.status >= 200 &&
            responseData.status < 300
        ) {
            responseData.payload = await route.handler(context)
            checkHandlerResponse(route, responseData, requestId)
        }

        // After the handler, right before sending: a slow request must not restore
        // the cookie of a session that another request replaced meanwhile.
        await context.session.beforeSend?.()

        if (abortSignal.aborted) return

        res.cork(() => {
            sendResponse(res, responseData, origin, route.url)
        })
    } catch (err: unknown) {
        // A thrown error answers like a returned one: the cookies the session layer set
        // (a login that swapped the session) still reach the client, after the same
        // beforeSend check, so the client is not left with a deleted session's cookie.
        await runBeforeSendQuietly(context, requestId)
        if (abortSignal.aborted) return
        res.cork(() => {
            handleError(
                res,
                err,
                {
                    requestId,
                    userId: context?.auth.getUserId() ?? undefined,
                    route: route.url,
                    method: route.method,
                },
                { cookies: sessionCookieOnly(responseData.cookies), origin },
            )
        })
    }
}

/**
 * The cookies a thrown error still sends: the session cookie only. The session may already
 * have changed in this request (a login, a logout), and the client must get its current
 * cookie. Any other cookie a handler set before the throw belongs to a result that did not
 * happen and is dropped, like the handler's headers.
 */
const sessionCookieOnly = (cookies: ReadonlyMap<string, Cookie>): ReadonlyMap<string, Cookie> => {
    const session = cookies.get(sessionConfig.cookieName)
    return session === undefined ? new Map() : new Map([[sessionConfig.cookieName, session]])
}

// beforeSend may itself fail (Redis down); the error answer must still go out, so its
// failure is logged and the cookie it could not confirm is held back.
const runBeforeSendQuietly = async (
    context: HttpContext | undefined,
    requestId: string,
): Promise<void> => {
    const beforeSend = context?.session.beforeSend
    if (beforeSend === undefined) return
    try {
        await beforeSend()
    } catch (err: unknown) {
        context?.responseData.cookies.clear()
        logger.warn({ err, requestId }, 'beforeSend failed on the error path; cookies dropped')
    }
}

const configureHttp = async (server: TemplatedApp, routes: ServerRoutes): Promise<void> => {
    if (appConfig.serveStatic) {
        const staticCache = await cacheStaticSource()
        if (staticCache !== null) {
            staticCache.forEach((value, key) => {
                // Like the fallback route below, a throw must not become an unhandled
                // rejection (which stops the server) and must still answer the request.
                server.get(key, (res, req) => {
                    staticCacheHandler(res, req, value).catch((err: unknown) => {
                        logger.error({ err, url: key }, 'Unhandled static cache handler error')
                        try {
                            sendErrorResponse(res, 500, {
                                status: 'error',
                                code: 'internal_error',
                                message: 'Internal error',
                            })
                        } catch {
                            // Aborted or already answered: nothing left to send.
                        }
                    })
                })
            })
        }
    }

    routes.httpRoutes.forEach((route: NormalizedRouteItem) => {
        registerHttpRoute(server, route, routes.middlewares.http)
    })
    if (docRoutesEnabled()) {
        server.get(`/${appConfig.pathPrefix}/doc/routes`, (res, req) => {
            // An API path like any other: it spends the same L1 budget.
            const responseData = createResponseData()
            if (!checkGlobalRateLimit(getIP(req, res), responseData)) {
                const origin = req.getHeader('origin')
                res.cork(() => {
                    sendResponse(res, responseData, origin, `${appConfig.pathPrefix}/doc/routes`)
                })
                return
            }
            docRoutesHandler(res, req, routes)
        })
    }

    server.any('/*', (res: HttpResponse, req: HttpRequest): void => {
        const url = req.getUrl()
        const method = req.getMethod()
        const origin = req.getHeader('origin')
        const isApiPath = url.startsWith(`/${appConfig.pathPrefix}/`)
        // Unmatched API requests (404, preflight, plain HTTP on the WebSocket path) share
        // the L1 budget. Real upgrades never get here: handleUpgrade has its own budget.
        if (isApiPath) {
            const responseData = createResponseData()
            if (!checkGlobalRateLimit(getIP(req, res), responseData)) {
                res.cork(() => {
                    sendResponse(res, responseData, origin, url.slice(1))
                })
                return
            }
        }
        if (corsConfig.enabled && method === 'options') {
            res.cork(() => {
                writeHttpStatus(res, 200)
                setSecurityHeaders(res)
                setCorsHeader(res, origin)
                res.end()
            })
        } else if (isApiPath && method !== 'options') {
            // With the request's origin: a cross-origin SPA has to be able to read the 404
            // , like every other error answer.
            sendErrorResponse(
                res,
                404,
                { status: 'error', code: 'not_found', message: 'Route not found' },
                {},
                { origin },
            )
        } else if (appConfig.serveStatic && method === 'get') {
            void staticHandler(res, req).catch((err: unknown) => {
                const error = err instanceof Error ? err : new Error(String(err))
                logger.error({ err: error, url }, 'Unhandled static handler error')
            })
        } else {
            sendErrorResponse(
                res,
                404,
                { status: 'error', code: 'not_found', message: 'Not found' },
                {},
                { origin },
            )
        }
    })
}

const registerHttpRoute = (
    server: TemplatedApp,
    route: NormalizedRouteItem,
    httpMiddlewares: HttpMiddlewareMap,
): void => {
    const path = `/${normalizePath(route.url)}`
    const handler = async (res: HttpResponse, req: HttpRequest): Promise<void> => {
        await setHttpHandler(res, req, route, httpMiddlewares)
    }

    switch (route.method) {
        case 'get':
            server.get(path, handler)
            return
        case 'post':
            server.post(path, handler)
            return
        case 'put':
            server.put(path, handler)
            return
        case 'patch':
            server.patch(path, handler)
            return
        case 'del':
            server.del(path, handler)
            return
        case 'delete':
        case 'options':
        case 'ws':
            throw new Error(`Unsupported HTTP route method: ${route.method}`)
    }
}

const resolveAllowedOrigin = (requestOrigin: string | undefined): string | null => {
    if (requestOrigin === undefined || requestOrigin === '') return null
    return corsConfig.allowedOrigins.includes(requestOrigin) ? requestOrigin : null
}

const setCorsHeader = (res: HttpResponse, requestOrigin: string | undefined): void => {
    // Vary: Origin prevents intermediate caches from serving a CORS response
    // to an origin other than the one it was computed for.
    res.writeHeader('Vary', 'Origin')
    const allowed = resolveAllowedOrigin(requestOrigin)
    if (allowed === null) return
    res.writeHeader('Access-Control-Allow-Origin', allowed)
    res.writeHeader('Access-Control-Allow-Methods', corsConfig.methods)
    res.writeHeader('Access-Control-Max-Age', String(corsConfig.maxAge))
    res.writeHeader('Access-Control-Expose-Headers', corsConfig.exposeHeaders)
    res.writeHeader('Access-Control-Allow-Headers', corsConfig.allowHeaders)
    if (corsConfig.credentials) {
        res.writeHeader('Access-Control-Allow-Credentials', 'true')
    }
}
// One start per process: a second start would register a second set of handlers on the same app.
// `starting` is taken synchronously, before any route is registered, so a call that overlaps a start
// in progress is refused as surely as one after it. A start that did not listen is final (`failed`):
// its handlers stay registered on the app, so no later start may serve beside them; the process
// exits on it (src/index.ts).
let startState: 'idle' | 'starting' | 'started' | 'failed' = 'idle'

/**
 * Registers the routes and listens; the caller holds the `starting` state. Each handler receives
 * the middleware map of its transport from `routes`, so it only ever runs this start's middlewares.
 */
const listenWith = async (routes: ServerRoutes): Promise<uWS.us_listen_socket> => {
    configureWebsockets(server, routes.wsRoutesByUrl, routes.middlewares.ws)
    await configureHttp(server, routes)
    // A failed listen (port taken, a socket path the OS refuses, one over its length
    // limit) gives `false`. It used to be logged as success (unix) or only logged (TCP), leaving a
    // process that serves nothing. Now it rejects, and startup exits with the reason.
    const unixPath = appConfig.unixPath
    const where =
        unixPath !== undefined
            ? `unix socket ${unixPath}`
            : `http://${appConfig.host}:${String(appConfig.port)}`
    const token = await new Promise<uWS.us_listen_socket | false>((resolve) => {
        if (unixPath !== undefined) {
            server.listen_unix(resolve, unixPath)
        } else {
            server.listen(appConfig.host, appConfig.port, resolve)
        }
    })
    if (token === false) {
        throw new Error(`Failed to listen on ${where}`)
    }
    logger.info(`Listening ${where}`)
    return token
}

const initServer = async (routes: ServerRoutes): Promise<void> => {
    // Another start, in progress, done or failed, is refused before anything is registered.
    if (startState === 'failed') {
        throw new Error('initServer: a failed start ends the process; it is not started again')
    }
    if (startState !== 'idle') {
        throw new Error('initServer: the server is already started; a process starts it once')
    }
    startState = 'starting'
    let token: uWS.us_listen_socket
    try {
        token = await listenWith(routes)
    } catch (error) {
        startState = 'failed'
        throw error
    }
    startState = 'started'
    state['listenSocket'] = token
}

const stopServer = async (type = 'handle'): Promise<void> => {
    logger.info(`server stop type: ${type}`)
    stopping = true
    try {
        // Stop accepting first, so no connection arrives while the open ones close.
        if (state['listenSocket'] !== undefined) {
            uWS.us_listen_socket_close(state['listenSocket'] as uWS.us_listen_socket)
        }
        state['listenSocket'] = undefined
        await closeAllWs()
    } catch (error) {
        logger.error({ err: error }, 'Server stop failed')
    }
}

export { initServer, stopServer, drainHttp, httpRequestsInFlight, broadcastToChannel }
