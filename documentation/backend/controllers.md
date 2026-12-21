---
sidebar:
    group: backend
    order: 60
---

# Контролери

Контролер — це **вхідний адаптер** бекенду: він стоїть між транспортом (HTTP через uWebSockets.js або WebSocket-подія) і бізнес-логікою. Маршрутизатор і middleware вже розібрали запит, перевірили сесію, CSRF і провалідували payload схемою з `shared`; контролер отримує готовий `HttpContext` / `WsContext` і має лише «перекласти» запит мовою сервісу, а результат сервісу — мовою протоколу.

## Навіщо потрібен цей шар

- **Ізоляція транспорту.** Лише контролер знає про `context.responseData`, статус-коди, cookies, заголовки, сесію і WS-сокет. Сервіси про HTTP нічого не знають, тому одну й ту саму логіку можна викликати з HTTP-маршруту, WS-події, скрипта чи тесту.
- **Єдина точка входу для маршруту.** Кожен маршрут у `routes.ts` / `ws-routes.ts` фічі (їх реєструють [http-routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/http-routes.ts) / [ws-routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/ws-routes.ts)) вказує на конкретний метод контролера — за маршрутом легко знайти код, що його обслуговує.
- **Передбачуваний формат відповіді.** Контролер збирає відповідь `{ status: 'success', ... }` за типом із `shared/responses`, а помилки сервісу перетворює на канонічне тіло й правильний статус однією функцією `mapControllerError`. Клієнт завжди бачить однакову форму помилок.
- **Тонкість як правило.** Контролер не містить бізнес-правил, не звертається до БД і зовнішніх API. Завдяки цьому його майже не треба тестувати окремо, а вся логіка, що варта тестів, зосереджена в сервісах. Межу перевіряє [`layering.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/architecture/layering.spec.ts).

Типова робота методу контролера: дістати `userId` і payload з контексту → викликати один метод сервісу → повернути `respond(context, result, toBody)`, який на помилці дає канонічне тіло й статус (`mapControllerError`), а на успіху — тіло з `toBody` → за потреби виставити статус, cookie чи заголовок. Явний `Result.isError` лишається там, де після помилки чи успіху є ще логіка (статус `201`, редирект, друга дія).

```mermaid
flowchart LR
    R[Router + middleware] --> C[Controller]
    C --> S[Service]
    S --> Repo[Repository]
    Repo --> DB[(PostgreSQL)]
    S --> T[Transformer]
    T --> DTO[DTO]
    S -->|AppResult| C
    C --> Resp[HTTP / WS response]
```

## Структура

HTTP-контролер лежить у папці своєї фічі, `app/features/<name>/<name>-controller.ts`, поруч з `routes.ts` фічі, WS-контролер — там само, `<name>-ws-controller.ts` поруч з `ws-routes.ts` ([admin-ws-controller.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/admin/admin-ws-controller.ts), [support-ws-controller.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/support-ws-controller.ts)) (див. [Фічі](/backend/architecture#фічі-app-features)); перевірки живучості й готовності теж ([`features/health/health-controller.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/health/health-controller.ts)). Те, що ділять усі контролери, лежить у [`app/shared/errors`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/shared/errors) і [`app/shared/http`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/shared/http):

- `app/shared/errors` — `respond` / `respondWs` і `mapControllerError` / `mapWsControllerError` ([controller-error.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/errors/controller-error.ts));
- `app/shared/http` — `requireUserId` ([require-user-id.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/http/require-user-id.ts)): id користувача сесії як `UserId` (брендований `bigint`, ADR 0007) або `null`, і тоді контролер відповідає `mapControllerError(context, unauthorized())`.

Окремої теки `static/` у контролерах немає: роздача статики живе у vendor-шарі.

Контролер — це об'єкт за замовчуванням (`export default { ... }`) з async-методами. Контролер фічі має стрілкові властивості, які передаються в маршрут без `.bind` (`handler: CredentialsController.forgotPassword` у [features/auth/routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/auth/routes.ts)); WS-контролер так само, `handler: SupportWsController.chat` ([features/support/ws-routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/ws-routes.ts)).

::: tip Числові id у шляху й query
Id з параметра шляху чи query (`:id`, `:subscriptionId`, `:articleId`, `userId`) читає конструктор його бренду з [`app/shared/domain/ids.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/domain/ids.ts) (`UserId.parse`, `PushSubscriptionId.parse`, `SupportArticleId.parse`…; ADR 0007), і він приймає лише канонічний id рядка, тобто десяткові цифри без провідного нуля, від `1` до `9223372036854775807` (межа `bigint` PostgreSQL). Перевірку робить спільна функція [`isValidEntityId`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/brand/index.ts); тією самою функцією користуються схеми і фронтенд. Значення поза цим (`0`, `007`, `' 1'`, 30 цифр, `0x10`, `-5`) контролер відхиляє так само, як нечисловий id (`400` або `404`), а не доводить до запиту, де воно дало б `500`. Поле id у схемі запиту ([`EntityIdStringSchema`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/brands/ids.ts)) відхиляє такі значення ще до контролера, і це дає `422` `validation_failed`.
:::

## Контекст обробника

Коротка шпаргалка нижче; кожне поле розібрано в розділах [HttpContext докладно](#httpcontext-докладно) і [WsContext докладно](#wscontext-докладно).

Типи визначені у [vendor/types/types.d.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/types/types.d.ts):

<!-- snippet: packages/backend/src/vendor/types/types.d.ts -->

```ts
export interface HttpContext<TPayload = unknown, TQuery = null, TParams = Params> {
    requestId: string
    logger: Logger
    httpData: HttpData<TPayload, TQuery, TParams>
    responseData: ResponseData
    session: Session
    auth: Auth
    signal: AbortSignal
}
export interface WsContext<TPayload = unknown> {
    requestId: string
    ws: MyWebSocket
    wsData: WsData<TPayload>
    responseData: WsResponseData
    userData: UserConnection | null
    logger: Logger
    signal: AbortSignal
}
```

| Що потрібно         | HTTP                                                               | WS                                       |
| ------------------- | ------------------------------------------------------------------ | ---------------------------------------- |
| Провалідоване тіло  | `getTypedPayload(context)`                                         | `getTypedPayload(context)`               |
| Параметри шляху     | `context.httpData.params.id` (рядки, типи з контракту)             | —                                        |
| Query               | `context.httpData.query` (типізований, якщо є `queryValidator`)    | —                                        |
| Поточний користувач | `context.auth.getUserId()` (`string \| null`)                      | `UserId.parse(context.userData?.userId)` |
| Сесія               | `context.session.sessionInfo`, `updateSessionData(...)`            | немає (перевіряється до обробника)       |
| Статус / заголовки  | `context.responseData.status = 201`, `responseData.setHeader(...)` | `context.responseData.status` (рядок)    |

[`getTypedPayload`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/validation/get-typed-payload.ts) працює з обома контекстами й повертає payload, який уже пройшов валідатор маршруту (див. [Валідація](/backend/validation)). Параметри шляху беруться напряму, наприклад у [oauth-controller.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/oauth/oauth-controller.ts): `context.httpData.params.provider`.

## HttpContext докладно

Контекст створюється для кожного запиту в [http-context.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/context/http-context.ts). Спочатку `session` і `auth` — заглушки (`getUserId()` → `null`, `login()` → `null`); реальні реалізації підставляє session-middleware: [session-handler.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/session/session-handler.ts) відновлює сесію запиту (`RequestSession`, [request-session.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/session/request-session.ts)) і прив'язує її методи до контексту. Тому на маршруті без session-middleware `auth.getUserId()` завжди повертає `null`.

Крім полів нижче, є `requestId` (UUID запиту) і `signal` — `AbortSignal`, який спрацьовує, коли клієнт розірвав з'єднання до відповіді. Його варто передавати в довгі операції (`fetch`, LLM-виклики).

### `logger: Logger`

Дочірній [pino](https://getpino.io/)-логер, у який уже додано `requestId`, тож усі записи одного запиту легко зв'язати. Першим аргументом передавайте об'єкт контексту, другим — повідомлення; помилку кладіть у поле `err`, щоб pino її серіалізував:

```ts
context.logger.info({ userId }, 'Avatar uploaded')
context.logger.error({ err: result.error }, 'Failed to load history')
```

Не логуйте паролі, токени та повні тіла запитів.

### `httpData: HttpData<TPayload, TQuery>`

Усе, що прийшло від клієнта. Об'єкт тільки для читання.

| Поле          | Тип                                                   | Опис                                                                                                                                                                                                                  |
| ------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `method`      | `Method`                                              | HTTP-метод маршруту (`'get'`, `'post'`, …).                                                                                                                                                                           |
| `ip`          | `string \| null \| undefined`                         | IP клієнта (з урахуванням довірених проксі).                                                                                                                                                                          |
| `params`      | `TParams` (за замовчуванням `Record<string, string>`) | Параметри шляху (`:id` → `params.id`) — третій параметр `HttpContext`: `ParamsOf<typeof contracts.get>` з контракту маршруту. Завжди рядки: id проходить через конструктор свого бренду (`NoteId.parse`…, див. вище). |
| `payload`     | `TPayload \| null`                                    | Тіло запиту після валідатора маршруту. Читайте через `getTypedPayload(context)`, а не напряму.                                                                                                                        |
| `query`       | `TQuery`                                              | Провалідований об'єкт query, **не** `URLSearchParams`. Без `queryValidator` — `null` (звертання до полів — помилка TS). Див. [Валідація](/backend/validation).                                                        |
| `headers`     | `Map<string, string>`                                 | Заголовки запиту, імена в нижньому регістрі: `headers.get('user-agent')`.                                                                                                                                             |
| `contentType` | `string \| undefined`                                 | `Content-Type` запиту.                                                                                                                                                                                                |
| `cookies`     | `Map<string, string>`                                 | Cookies запиту: `cookies.get('name')`.                                                                                                                                                                                |
| `isJson`      | `boolean`                                             | Чи тіло прийшло як JSON.                                                                                                                                                                                              |
| `files`       | `Map<string, UploadedFile> \| null`                   | Файли з `multipart/form-data`: `{ name, filename, type, data: ArrayBuffer }`. `null`, якщо файлів немає.                                                                                                              |
| `hasFile`     | `(name: string) => boolean`                           | Чи є файл з таким іменем поля.                                                                                                                                                                                        |

```ts
async getItem(context: HttpContext<unknown, ListQuery, ParamsOf<typeof itemContracts.get>>) {
    const id = context.httpData.params.id // `:id` of the contract; renamed there, this stops compiling
    const { page, limit } = context.httpData.query
    const lang = context.httpData.headers.get('accept-language')
    if (!context.httpData.hasFile('avatar')) { /* ... */ }
    const file = context.httpData.files?.get('avatar')
}
```

### `responseData: ResponseData`

Те, що піде клієнтові, крім тіла (тілом стає значення, яке повертає метод).

| Поле / метод                       | Опис                                                                                                                                                                                                                                  |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `status: number`                   | HTTP-статус, за замовчуванням `200`. `200` з порожнім тілом (`null`) стає `204`; `3xx`, `204`, `205` відправляються без тіла.                                                                                                         |
| `setHeader(name, value)`           | Ставить заголовок відповіді (наприклад `Location` для `302`, `Cache-Control`). Повторний виклик з тим самим ім'ям (без урахування регістру) замінює значення. Cookie — через `setCookie`.                                             |
| `setCookie(name, value, options?)` | Ставить cookie. Не вказані опції беруться з `cookiesConfig.default` ([config/cookies.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/cookies.ts)). Є перевантаження `setCookie(cookie: Cookie)`. |
| `deleteCookie(name, options?)`     | Відправляє `Set-Cookie` з `Max-Age=0`. `path` має збігатися з `Path` оригінальної cookie, інакше браузер її не видалить.                                                                                                              |
| `headers`, `cookies`               | Накопичені заголовки / cookies. Змінюйте через методи вище.                                                                                                                                                                           |
| `payload`                          | Сюди фреймворк сам кладе результат обробника — у контролері не чіпайте.                                                                                                                                                               |
| `middlewareData`                   | Довільні дані, які middleware передають далі по ланцюжку.                                                                                                                                                                             |
| `aborted`                          | Службовий прапорець; для скасування використовуйте `context.signal`.                                                                                                                                                                  |

```ts
context.responseData.status = 302
context.responseData.setHeader('Location', redirectUrl)
context.responseData.setCookie('oauth_state', state, { maxAge: 600, httpOnly: true })
context.responseData.deleteCookie('oauth_state', { path: '/' })
return null
```

### `session: Session`

Серверна сесія в Redis ([redis-session-storage.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/session/redis-session-storage.ts)). Сесія існує завжди, навіть для анонімного користувача; cookie з її id ставить middleware. Анонімна сесія тримається в підписаній cookie і потрапляє в Redis при першому `updateSessionData`/`changeSessionData` ([Анонімна сесія](/backend/auth#анонімна-сесія)).

| Член                      | Опис                                                                                                                                                                       |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sessionInfo`             | `{ id, data, createdAt, updatedAt? }` або `null`. `data: SessionData` містить `userId`, `userToken`, `wsToken`, `csrfToken` та ваші ключі.                                 |
| `updateSessionData(data)` | **Зливає** `data` з поточними даними сесії (`{ ...old, ...data }`) і повертає оновлений `SessionInfo` (або `null`, якщо сесії вже немає).                                  |
| `isStored()`              | Чи запис сесії ще є в Redis (вихід в іншій вкладці його видаляє). Сервіс питає це перед незворотним кроком: листом, SMS, записом у БД.                                     |
| `destroySession()`        | Видаляє поточну сесію з Redis (для анонімної сесії в cookie нічого не робить). Для виходу користувача використовуйте `auth.logout()` — він ще й видає нову анонімну сесію. |

Інші члени — `changeSessionData` (замінює дані повністю, тож може стерти `userId`/`csrfToken`), `consumeSessionData` (атомарно забирає одноразове значення), `updateSessionAuth` (єдиний спосіб змінити стан MFA `data.auth`) — описано коментарями в інтерфейсі `Session` у [types.d.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/types/types.d.ts).

```ts
const wsToken = context.session.sessionInfo?.data.wsToken
await context.session.updateSessionData({ locale: 'uk' })
```

`sessionInfo` — знімок на момент початку запиту: після `updateSessionData` беріть дані з результату, який він повертає.

### `auth: Auth`

Автентифікація поверх сесії.

| Метод                                     | Опис                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getUserId()`                             | `userId` поточного користувача як **рядок** або `null`. Контролер бере id як `UserId` через `requireUserId(context)`.                                                                                                                                                                                                                                                                                                                                                                                                       |
| `check()`                                 | `true`, якщо користувач залогінений.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `login(userId, userToken, origin, auth?)` | Знищує стару сесію, створює нову з `userId`/`userToken` і пристроєм `origin` (`{ method: 'password' \| 'register' \| 'passkey' }`, `{ method: 'oauth', provider }` або `{ inherit: device }`) і ставить нову cookie (захист від session fixation). Повертає `Promise<SessionDevice \| null>`: пристрій нової сесії або `null`, якщо `userId` чи `userToken` `undefined`. Викликає його сервіс, а не контролер: облікові дані, ліміти й другий фактор перевіряються до нього ([Автентифікація](/backend/auth#context-auth)). |
| `logout()`                                | Видаляє поточну сесію і видає нову анонімну. Повертає `true`.                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `logoutAll()`                             | Видаляє записи всіх сесій користувача і завжди видає нову анонімну; повертає `{ deleted, complete }` (`complete: false` — Redis недоступний або вичерпано дедлайн). Відкликання — ротація `users.session_token`, яку маршрут `logout-all` робить у `authService.logoutAll` до цього виклику.                                                                                                                                                                                                                                |

Контролер вхід не робить: він передає `context.auth` і `context.session` у сервіс, а `auth.login` викликає сервіс, коли пароль, ліміти й другий фактор уже перевірено ([`sign-in-controller.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/auth/sign-in-controller.ts)):

<!-- snippet: packages/backend/src/app/features/auth/sign-in-controller.ts -->

```ts
login: async (context: HttpContext<LoginInput>): Promise<LoginResponse> => {
    const payload = getTypedPayload(context)
    const result = await authService.login(payload, context.auth, context.session, {
        ipAddress: context.httpData.ip ?? '',
    })
    return respond(context, result)
},
```

Перевірку «чи залогінений» на рівні маршруту зазвичай робить auth-middleware (див. [Маршрутизація](/backend/routing) і [Middleware](/backend/middlewares)); у контролері `getUserId()` потрібен, щоб передати id у сервіс.

## WsContext докладно

Контекст ([ws-context.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/context/ws-context.ts)) створює диспетчер [ws-api-dispatcher.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/ws-api-dispatcher.ts) для повідомлення відомого маршруту з сесією `ok`: після ліміту маршруту (`checkRateLimitWs`) і валідації payload (`validateRoutePayload`), перед middleware. Полів `session` і `auth` у `WsContext` немає: користувач береться з `userData`, тобто з даних з'єднання (`ws.getUserData()`). Сесію перевіряють при підключенні (upgrade) і на повідомлення відомого маршруту: в `onMessage` після перевірки формату конверта і пошуку маршруту, але до ліміту маршруту і валідації payload; heartbeat і невідомі події обробляються раніше, без читання сесії ([ws-handlers.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/network/ws-handlers.ts)). Перевірка дає лише вердикт: немає сесії — з'єднання закривається з кодом `4001`, недоступні Redis чи БД — помилка `service_unavailable`, і обробник не викликається. Авторизація (роль, стан MFA) читає `userData`. Є також `requestId`, `logger` (з `requestId` і `userId`) і `signal`, який спрацьовує при закритті з'єднання.

### `ws: MyWebSocket`

Сокет uWebSockets.js поточного з'єднання (`WebSocket<UserConnection>` + `id`). Потрібен, коли треба діяти з самим з'єднанням, а не просто відповісти:

- `ws.subscribe(topic)` / `ws.unsubscribe(topic)` — підписка на pub/sub-канал (так робить [admin-ws-channel-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/realtime/admin-ws-channel-service.ts));
- `ws.getUserData()` — дані з'єднання (`UserConnection`); `context.userData` — посилання на той самий об'єкт. На закритому сокеті `ws.getUserData()` кидає `Invalid access of closed uWS.WebSocket`, тому в обробнику, особливо після `await`, читайте `context.userData`, отриманий ще до закриття; про закриття з'єднання сигналізує `context.signal`.

Відповідь на поточне повідомлення **не** відправляйте через `ws.send` — просто поверніть значення з методу. Розсилки іншим клієнтам робіть через `broadcastService` з [app/realtime/broadcast-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/realtime/broadcast-service.ts): він перевіряє подію за її схемою і доставляє користувачу, його вкладкам чи каналу.

### `wsData: WsData<TPayload>`

| Поле             | Опис                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------- |
| `payload`        | Провалідований і заморожений (`Object.freeze`) payload події. Читайте через `getTypedPayload(context)`. |
| `ws`             | Те саме, що `context.ws`.                                                                               |
| `middlewareData` | Дані, які передають WS-middleware.                                                                      |
| `status`         | Службове поле (`'200'`); статус відповіді задається через `responseData.status`.                        |

### `responseData: WsResponseData`

Конверт відповіді, який диспетчер відправляє клієнту: `{ event, timestamp, status, data, error }`.

| Поле                 | Опис                                                                                                                            |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `event`, `timestamp` | Копіюються з вхідного повідомлення, щоб клієнт зіставив відповідь із запитом. Не змінюйте.                                      |
| `status`             | `WsReplyStatus` (`shared/ws-client`). За замовчуванням `'200'`. Виставляйте рядок, наприклад `'403'`, коли повертаєте помилку.  |
| `data`               | Сюди диспетчер кладе значення, яке повернув метод.                                                                              |
| `error`              | Заповнює диспетчер для системних помилок (`not_found`, `validation_failed`, `internal_error`, rate limit) зі `status: 'error'`. |

Помилку сервісу повертайте як дані через `respondWs` (або `mapWsControllerError`, коли після помилки є ще логіка): він виставляє `status` за `_tag` помилки (`'403'` для `Forbidden`), логує 5xx і повертає канонічне тіло:

<!-- snippet: packages/backend/src/app/features/admin/admin-ws-controller.ts -->

```ts
subscribeOnlineUsers: (context: WsContext): AdminOnlineUsersWsResponse => {
    const result = adminWsChannelService.subscribeCurrentAdminConnection(context.ws)
    return respondWs(context, result, () => ({ status: 'success' }))
},
```

Необроблений виняток з контролера диспетчер перехопить і відповість `internal_error`, але для очікуваних помилок `throw` не використовуйте.

### `userData: UserConnection | null`

Дані з'єднання (те саме, що `ws.getUserData()`), зібрані під час upgrade ([types.d.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/types/types.d.ts)):

| Поле                       | Опис                                                                                                                                                                                                                                                 |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `userId`                   | `string \| undefined` — id користувача; для сервісів розбирайте його через `UserId.parse(userId)` (`UserId` або `null`).                                                                                                                             |
| `sessionId`, `userToken`   | Сесія, з якою відкрито з'єднання. Не логуйте їх і не віддавайте клієнту.                                                                                                                                                                             |
| `auth`                     | `SessionAuthState \| undefined` — стан MFA сесії; його читає `ws_can:` для правила MFA персоналу, оновлює [ws-session-auth-sync.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/realtime/ws-session-auth-sync.ts). |
| `uuid`                     | Унікальний id з'єднання (один користувач може мати кілька вкладок).                                                                                                                                                                                  |
| `role`                     | Роль із каталогу `shared/access` (`user`, `support_operator`, `kb_editor`, `user_admin`, `admin`); її оновлює [синхронізація ролі](/backend/websocket#синхронізація-ролі).                                                                           |
| `appType`                  | `'web' \| 'pwa'`.                                                                                                                                                                                                                                    |
| `ip`, `ip2`, `userAgent`   | Дані клієнта.                                                                                                                                                                                                                                        |
| `isAdminChannelSubscribed` | Чи підписане з'єднання на адмін-канал.                                                                                                                                                                                                               |
| `adminChannelPaused`       | Адмін-канал призупинено після невдалого читання ролі; `ws_can:` відмовляє, доки наступне читання не вдасться.                                                                                                                                        |
| `timeStart`                | Час підключення (ms).                                                                                                                                                                                                                                |

Тип допускає `null` і `userId: undefined`, тому перевіряйте перед використанням (як у [support-ws-controller.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/support-ws-controller.ts)):

<!-- snippet: packages/backend/src/app/features/support/support-ws-controller.ts -->

```ts
const { userData } = context
// The connection's user id, read by its brand constructor.
const userId = UserId.parse(userData?.userId)
if (userData === null || userId === null) {
    return appErrorToPayload(unauthorized())
}

const payload = getTypedPayload(context)

const admission = await supportService.admitChat(userId, payload.message)
if (Result.isError(admission)) return mapWsControllerError(context, admission.error)

void supportService.runChat(
    admission.value,
    userId,
    payload.message,
    userData.uuid,
    context.signal,
    payload.language,
    payload.clientMessageId,
)

return { status: 'ok' }
```

## Повернення даних і статус

Значення, яке повертає метод, стає тілом відповіді; статус за замовчуванням — успішний, інший задається через `context.responseData.status` (наприклад `201` у [admin-knowledge-base-controller.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/admin-knowledge-base-controller.ts), `302` для редиректів в OAuth). Типи відповідей беруться з `shared` (`shared/responses`).

## Мапінг помилок

Помилки сервісу (`AppError`) перетворюються на канонічну відповідь однією функцією:

```ts
<!--@include: ../../packages/backend/src/app/shared/errors/controller-error.ts#map-controller-error-->
```

Код — у [controller-error.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/errors/controller-error.ts).

`respond(context, result, toBody?)` — звичайний кінець методу поверх `mapControllerError`: помилка стає канонічним тілом, значення — тілом відповіді як є або через `toBody`. `respondWs` робить те саме для WS.

[`applyAppErrorStatus`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/errors/apply-service-status.ts) виставляє HTTP-статус за `_tag` (`BadRequest`→400, `Unauthorized`→401, `Forbidden`→403, `NotFound`→404, `Conflict`→409, `RateLimited`→429 + `Retry-After`, `Internal`→500, `ServiceUnavailable`→503 + `Retry-After`, `UpstreamError`→502, `UpstreamTimeout`→504 — таблиця в [errors.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/errors/errors.ts)), а тіло має форму `{ status: 'error', message, code, reason?, details? }` (`reason` — лише з каталогу, див. [Помилки й відповіді](/backend/errors)). Те саме тіло будує [`appErrorToPayload`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/errors/app-error-payload.ts) і для WS. WS-варіант `mapWsControllerError` з того ж [controller-error.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/errors/controller-error.ts) пише статус рядком у відповідь (`'500'`), бо HTTP-статусу в WS немає.

**Логування 5xx.** Обидві функції викликають [`reportAppError`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/errors/report-app-error.ts) через `context.logger`, тож запис має `requestId` і `userId`. Помилка зі статусом 500 і вище (`Internal`, `ServiceUnavailable`, `UpstreamError`, `UpstreamTimeout`) пишеться один раз як `error` з першопричиною (`cause`, якщо помилку створено з винятком) і потрапляє в Sentry. 4xx не логуються: це очікувані відповіді. Якщо клієнт уже відключився (`context.signal.aborted`), запис не пишеться, бо відповідь ніхто не читає. Сервісу не треба логувати помилку, яку він повертає контролеру: інакше в Sentry буде дві події. Контролер, який відповідає на помилку без `mapControllerError` (редирект OAuth callback), викликає `reportControllerError` з того ж модуля. Окремий `logger.info('<method> handler')` на початку методу не потрібен: маршрут і `requestId` уже є в контексті логера.

Типовий метод контролера наведено в [Кроці 7](/backend/adding-a-feature#крок-7-controller).

## Групи HTTP-контролерів

Кожен HTTP-контролер належить фічі: `app/features/<name>/`, поруч з її `routes.ts` (див. [Фічі](/backend/architecture#фічі-app-features) і [Схеми біля маршруту](/backend/routing#схеми-біля-маршруту-и-захищена-група)). Найменший — [`features/health/health-controller.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/health/health-controller.ts) з `ping` і `ready`.

Префікси груп — у `routes.ts` кожної фічі; деталі — у [Маршрутизації](/backend/routing).

Контролери не звертаються до репозиторіїв і зовнішніх API напряму: це перевіряє [`layering.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/architecture/layering.spec.ts).

## Чек-лист контролера

**Контролер:**

- [ ] дістати `userId` (`context.auth` / `context.userData`), payload (`getTypedPayload`), `params`, `query`;
- [ ] викликати один метод сервісу;
- [ ] повернути `respond(context, result, toBody)` (HTTP) або `respondWs` (WS); `toBody` збирає відповідь `{ status: 'success', ... }` за типом із `shared`;
- [ ] за потреби — статус (`201`, `302`), cookies, заголовки, сесія.

**Ніколи в контролері:** прямі імпорти репозиторіїв, `fetch` до зовнішніх API, `throw` для очікуваних помилок.

## Суміжні шари

- [Контролери](/backend/controllers) — HTTP/WS-адаптери: приймають запит і віддають відповідь.
- [Сервіси](/backend/services) — бізнес-логіка, повертають `AppResult<T>`.
- [Репозиторії](/backend/repositories) — єдине місце, де пишеться SQL.
- [Трансформери](/backend/transformers) — перетворення рядків БД на публічні DTO.

Загальна схема — [Архітектура](/backend/architecture), покроковий приклад — [Додавання фічі](/backend/adding-a-feature).
