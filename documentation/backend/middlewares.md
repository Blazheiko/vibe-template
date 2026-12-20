---
sidebar:
    group: backend
    order: 130
---

# Middleware

Middleware — це функції, які виконуються **перед** обробником маршруту і можуть його не пустити: перевірити сесію, CSRF-токен, дозвіл ролі. Які middleware спрацюють для запиту, визначає поле `middlewares` у маршруті та його групах — див. [Маршрутизація](/backend/routing#маршрут-—-єдине-джерело-істини).

## Коротко на прикладі: закрити маршрут для незалогінених

Middleware задаються списком назв на групі маршрутів (або на окремому маршруті) і виконуються по черзі до обробника.

```ts
import { authenticatedGroup } from '#app/http/contract-route.js'

export const noteRoutes = authenticatedGroup({
    group: [/* defineAuthenticatedRoute({ contract, schemas, handler }) */],
    prefix: 'notes',
    // auth_guard група додає сама, після цих двох
    middlewares: ['session_web', 'csrf_guard'],
})
```

Ланцюжок цих маршрутів — `session_web → csrf_guard → auth_guard` ([Групи та префікси](/backend/routing#групи-та-префікси)).

| Набір middleware                                            | Хто пройде                         | Інші отримають                              |
| ----------------------------------------------------------- | ---------------------------------- | ------------------------------------------- |
| немає                                                       | усі (як `GET /api/ping`)           | —                                           |
| `session_web`, `csrf_guard`, `auth_guard`                   | лише залогінені                    | `401 unauthorized`                          |
| `session_web`, `csrf_guard`, `auth_guard`, `can:users.read` | лише роль із дозволом `users.read` | `401` без входу, `403` для ролі без дозволу |

Відповіді `GET /api/admin/users` (`can:users.read`):

```text
без cookie            → 401 {"status":"error","code":"unauthorized","message":"Session expired or not found",...}
роль без users.read   → 403 {"status":"error","code":"forbidden","message":"Access denied",...}
```

`session_web` має стояти першим: решта читає сесію, яку він піднімає. Повний список middleware і як додати свій — нижче.

::: tip Веб-маршрут чи публічний API
`session_web` і `csrf_guard` потрібні маршрутам, які викликає наш фронтенд у браузері. Маршрути для зовнішніх клієнтів (інший сервер, мобільний застосунок) кладіть в окрему групу без них. Чому і як: [Веб-маршрути і публічний API](/backend/web-and-api-routes).
:::

## Kernel middleware

Усі middleware реєструються за іменем у [`src/app/http/kernel.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/kernel.ts). Там дві мапи, по одній на транспорт: `httpMiddlewares` (тип `Middleware`, контекст `HttpContext`) і `wsMiddlewares` (`Middleware<WsContext>`). Так кожен middleware отримує той контекст, для якого написаний. Ключі мап — типи `HttpMiddlewareName` і `WsMiddlewareName`: ними типізовано `middlewares` маршрутів (`defineRoute`, `defineWsRoute`) і груп (`satisfies HttpRouteList` / `WsRouteList` у таблицях маршрутів), тож невідоме ім'я чи middleware іншого транспорту — помилка `tsc`. Під час виконання таке ім'я — помилка `No middleware <name>`.

| Ім'я              | Файл                                                                                                                                                                   | Що робить                                                                                                                                                                                                                                                                                                                                                           |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `session_web`     | [`vendor/utils/middlewares/ws/session-web.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/middlewares/ws/session-web.ts)   | сесія на cookie (використовується в HTTP-групах)                                                                                                                                                                                                                                                                                                                    |
| `csrf_guard`      | [`app/http/csrf-guard.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/csrf-guard.ts)                                           | для `post/put/patch/delete` по черзі перевіряє заголовок `Sec-Fetch-Site` (відхиляє `cross-site` і невідоме значення; без заголовка — далі), Origin/Referer і CSRF-токен із заголовка `csrfConfig.headerName` (порівняння `timingSafeEqual`); при `enforce = false` лише логує порушення                                                                            |
| `auth_guard`      | [`vendor/utils/middlewares/core/auth-guard.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/middlewares/core/auth-guard.ts) | `401` з `code: "unauthorized"`, якщо `auth.check()` хибне                                                                                                                                                                                                                                                                                                           |
| `can:<дозвіл>`    | [`app/http/permission-guard.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/permission-guard.ts)                               | читає роль з БД на кожному запиті; `403` з `forbidden` і `Access denied`, якщо роль не має дозволу. При `MFA_REQUIRED_FOR_STAFF=true` (типово) роль з дозволом без другого фактора отримує `403` з `reason: "mfa_required"`, а сесія, що давно не підтверджувала фактор, — `mfa_session_required` ([Персонал](/backend/mfa#персонал)). Ставиться після `auth_guard` |
| `ws_can:<дозвіл>` | [`app/http/ws-permission-guard.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/ws-permission-guard.ts)                         | для WS-маршрутів: роль з'єднання (`userData.role`); без дозволу або поки адмін-канал з'єднання призупинено ([синхронізація ролі](/backend/websocket#синхронізація-ролі)) — `status "403"` з `forbidden` без виклику handler. HTTP-`auth_guard`/`can:` на WS не працюють: WS-контекст не має `auth` і HTTP-`responseData`                                            |

`can:<дозвіл>` і `ws_can:<дозвіл>` `kernel.ts` генерує для кожного дозволу каталогу [`shared/src/access`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/access/index.ts) (`can:kb.read`, `can:users.read`, …); який дозвіл потрібен якому маршруту — [Ролі та можливості](/reference/roles-capabilities).

Деталі сесій і CSRF — на сторінці [Автентифікація](/backend/auth) і [Безпека](/backend/security#csrf).

## Як виконується ланцюжок

[`execute-httpMiddlewares.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/middlewares/core/execute-httpMiddlewares.ts) реалізує класичний `next()`-ланцюжок: `executeMiddlewares` для HTTP і `executeWsMiddlewares` для WS-диспетчера беруть middleware з мапи свого транспорту за іменем (невідоме ім'я — помилка `No middleware <name>`) і повертають `true`, лише якщо **кожен** middleware викликав `next()`. Мапи `httpMiddlewares` / `wsMiddlewares` з `kernel.ts` застосунок передає в `initServer` разом із маршрутами, а той — аргументом обробникам свого транспорту: `configureHttp` → `executeMiddlewares(names, context, httpMiddlewares)`, `configureWebsockets` → `onMessage` → `wsApiDispatcher` → `executeWsMiddlewares(names, context, wsMiddlewares)`. Handler запускається тоді, коли ланцюжок пройдено і `responseData.status` лишився у діапазоні 2xx.

```mermaid
flowchart LR
  A[Запит] --> L1[L1 per-IP]
  L1 --> B[rate limit маршруту]
  B --> C[query validator]
  C --> D[читання тіла]
  D --> E[middleware 1..N]
  E -->|усі викликали next| F[handler]
  E -->|status/payload без next| G[відповідь]
  F --> G
```

## Власний middleware

Шаблон — як у `permission-guard.ts`: функція типу `Middleware`, що або встановлює `status`/`payload` і повертається, або викликає `await next()`.

```ts
import type { HttpContext, Middleware } from '#vendor/types/types.js'
import { forbidden } from '#app/shared/errors/errors.js'
import { appErrorToPayload } from '#app/shared/errors/app-error-payload.js'
import { applyAppErrorStatus } from '#app/shared/errors/apply-service-status.js'
import { describeMiddleware } from '#vendor/routing/middleware-doc.js'

const myGuard: Middleware = async (
    context: HttpContext,
    next: () => Promise<void>,
): Promise<void> => {
    if (context.auth.getUserId() === null) {
        const error = forbidden('Forbidden')
        applyAppErrorStatus(context.responseData, error) // 403
        context.responseData.payload = appErrorToPayload(error) // { status: 'error', code: 'forbidden', ... }
        return
    }
    await next()
}

// Що він відповідає замість маршруту: /doc/routes і OpenAPI перелічують це в його маршрутах.
export default describeMiddleware(myGuard, {
    responses: [{ status: 403, description: 'Forbidden' }],
})
```

Далі три кроки, і всі обов'язкові:

1. **Опис.** HTTP-middleware з `kernel.ts` експортується через [`describeMiddleware`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/middleware-doc.ts), як вище: [`kernel-middleware-docs.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/kernel-middleware-docs.spec.ts) падає на кожен middleware з `httpMiddlewares` без опису, бо інакше його відповіді мовчки зникли б із `/doc/routes` і [OpenAPI-документа](/backend/openapi). Middleware, що сам нічого не відповідає, описується порожнім `{}`. Поля `MiddlewareDoc`: `responses` (кожен `{ status, description, unlessRoute? }`), `security` (`sessionCookie` / `csrfToken`, коли він перевіряє сесійну cookie чи CSRF-токен) і `methods` (лише ці методи маршруту, наприклад небезпечні для CSRF). `unlessRoute` називає булеве поле маршруту, яке знімає цю відповідь: `session_web` описує `403` з `unlessRoute: 'allowInRecovery'`, тож маршрут з `allowInRecovery: true` цього статусу не перелічує.
2. **Ім'я в типі.** Додайте ім'я в union `HttpMiddlewareName` у [`kernel.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/kernel.ts) (наприклад `'my_guard'`), а сам middleware — ключем у `httpMiddlewares` (`my_guard: myGuard`). Мапа має тип `Record<HttpMiddlewareName, Middleware>`, тож ключ без імені в union — помилка `tsc`, а маршрут, що називає ім'я поза union, теж не компілюється. WS-middleware — у `WsMiddlewareName` і `wsMiddlewares`, з типом `Middleware<WsContext>`, як `ws-permission-guard.ts`.
3. **Маршрут чи група.** Вкажіть ім'я в `middlewares` маршруту чи групи. Порядок має значення: `auth_guard`/`can:<дозвіл>` повинні стояти після `session_web`.

Повний приклад фічі — у [Додаванні фічі](/backend/adding-a-feature).
