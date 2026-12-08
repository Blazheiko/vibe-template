---
sidebar:
    group: backend
    order: 30
    label: Архітектура
---

# Архітектура бекенду

Бекенд (`packages/backend`) — це TypeScript-сервер на uWebSockets.js без стороннього веб-фреймворку. Код розділений на дві частини: `src/vendor/` — власне «ядро фреймворку» (HTTP/WS-сервер, роутер, читання тіла запиту, rate limit, сесії, логер), і `src/app/` — прикладний код (маршрути, контролери, сервіси, репозиторії, трансформери, middleware). Контракти між бекендом і фронтендом (схеми валідації, типи відповідей, enum-и) живуть у workspace-пакеті `shared`.

## Розподіл vendor/ та app/

| Каталог                                                   | Призначення                                                                                                                                                     | Приклади                                                                                                                                                                                                                                                                                                 |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vendor/start/`                                           | Запуск uWS-сервера, реєстрація маршрутів                                                                                                                        | [server.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/server.ts), [router.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/router.ts)                                                                             |
| `vendor/utils/network/`                                   | Читання заголовків/тіла, WS-обробники                                                                                                                           | [http-request-handlers.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/network/http-request-handlers.ts), [ws-handlers.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/network/ws-handlers.ts)                     |
| `vendor/utils/routing/`                                   | Диспетчер WS-подій                                                                                                                                              | [ws-api-dispatcher.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/routing/ws-api-dispatcher.ts)                                                                                                                                                              |
| `vendor/utils/middlewares/`                               | Виконання ланцюжка middleware, базові guard-и                                                                                                                   | [execute-httpMiddlewares.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/middlewares/core/execute-httpMiddlewares.ts), [auth-guard.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/middlewares/core/auth-guard.ts) |
| `vendor/utils/validation/`                                | Валідація payload і query маршруту, `getTypedPayload`                                                                                                           | [validation/](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/vendor/utils/validation)                                                                                                                                                                                         |
| `vendor/utils/rate-limit/`                                | HTTP-, WS- і upgrade-ліміти (у пам'яті та Redis)                                                                                                                | [rate-limit/](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/vendor/utils/rate-limit)                                                                                                                                                                                         |
| `vendor/utils/session/`                                   | Сесії в Redis, підпис cookie, CSRF-токен                                                                                                                        | [session/](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/vendor/utils/session)                                                                                                                                                                                               |
| `vendor/utils/storage/`                                   | Файлове сховище (S3)                                                                                                                                            | [storage/](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/vendor/utils/storage)                                                                                                                                                                                               |
| `vendor/utils/` (інше)                                    | `context`, `env`, `helpers`, `tooling` (серіалізація схем для doc), логер                                                                                       | [utils/](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/vendor/utils)                                                                                                                                                                                                         |
| `vendor/contracts/`, `vendor/types/`, `vendor/constants/` | Контракт `Validator<T>` ([ADR 0001](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0001-validator-abstraction.md)), спільні типи ядра, константи | [contracts/](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/vendor/contracts), [types/](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/vendor/types)                                                                                               |
| `app/routes/`                                             | Декларації HTTP- і WS-маршрутів                                                                                                                                 | [http-routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/routes/http-routes.ts), [ws-routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/routes/ws-routes.ts)                                                                 |
| `app/middlewares/`                                        | Реєстр middleware за іменем                                                                                                                                     | [kernel.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/middlewares/kernel.ts)                                                                                                                                                                                         |
| `app/controllers/`                                        | Спільні хелпери контролерів (HTTP- і WS-контролери лежать у своїй фічі)                                                                                         | [controller-error.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/controllers/shared/controller-error.ts)                                                                                                                                                              |
| `app/services/`                                           | Бізнес-логіка, повертає `Result` з `better-result`                                                                                                              | [audit-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/services/audit/audit-service.ts)                                                                                                                                                                        |
| `app/repositories/`                                       | Доступ до БД через Drizzle                                                                                                                                      | [user-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/repositories/user/user-repository.ts)                                                                                                                                                                 |
| `app/transformers/`                                       | Серіалізація рядків БД у публічні DTO                                                                                                                           | [user-transformer.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/transformers/user-transformer.ts)                                                                                                                                                                    |
| `app/state/`                                              | In-memory стан процесу (зокрема `listenSocket`)                                                                                                                 | [state.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/state/state.ts)                                                                                                                                                                                                 |
| `app/websocket/`                                          | Прикладна логіка WS: автентифікація, реєстр з'єднань, presence                                                                                                  | [ws-coordinator.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/websocket/ws-coordinator.ts), [ws-session-auth.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/websocket/ws-session-auth.ts)                                         |
| `app/start/`                                              | Ініціалізація при старті: реєстрація WS-хуків і валідатора                                                                                                      | [index.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/start/index.ts)                                                                                                                                                                                                 |

Ядро не імпортує прикладну бізнес-логіку напряму для WS: `app/start/index.ts` реєструє хуки через `registerWsAppHooks` і `registerWsMessageValidator` з `ws-handlers.ts`. Для HTTP ядро звертається до `app/middlewares/kernel.ts` (реєстр middleware за рядковим ім'ям) і до валідаторів з `app/validate/`.

::: info
Окремого каталогу `events/` у `packages/backend/src/app` немає. Реалтайм-події реалізовано через WebSocket-маршрути (`ws-routes.ts` фіч) і `broadcastToChannel` у [server.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/server.ts).
:::

## Шари

```mermaid
flowchart LR
  R["Route (app/features/*/routes.ts)"] --> M["Middleware (kernel.ts)"]
  M --> C["Controller"]
  C --> S["Service"]
  S --> Repo["Repository"]
  Repo --> DB[("PostgreSQL / Drizzle")]
  S --> T["Transformer"]
  Sh["shared: schemas, responses"] -.-> R
  Sh -.-> C
```

- **Route** — об'єкт `defineRoute({ contract, schemas, handler, middlewares, rateLimit, description })` ([contract-route.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/routing/contract-route.ts)) у `routes.ts` фічі. Метод і шлях дає контракт з `shared/contracts`, схеми тіла, query й відповіді названо поруч із маршрутом (див. [Маршрутизація](/backend/routing#http-маршрути-defineroute)). Групи задають `prefix`, спільні `middlewares` і `rateLimit`; [`http-routes.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/routes/http-routes.ts) збирає маршрути фіч; `routesHandler` у [router.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/router.ts) розгортає їх у плоский список і додає `appConfig.pathPrefix` (за замовчуванням `api`, змінна `API_PATH_PREFIX`).
- **Middleware** — функція `(context, next)`; якщо вона не викликала `next()`, обробник не запускається (див. [Middleware](/backend/middlewares)).
- **Controller** — отримує `HttpContext`, викликає сервіс, повертає `respond(context, result, toBody)`, який мапить помилку `Result` у HTTP-відповідь через `mapControllerError`.
- **Service** — бізнес-логіка, повертає `Result.ok(...)` / `Result.err(...)`.
- **Repository** — запити Drizzle (див. [/backend/database](/backend/database)).
- **Transformer** — прибирає чутливі поля (`password`, `sessionToken`) і нормалізує дати.

Правила імпорту між шарами перевіряє [`layering.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/layering.spec.ts) (статичний аналіз без завантаження модулів, лише коду, що потрапляє в збірку: тести й `src/test-support/**` не враховуються; одна `ts.Program` за `tsconfig.json` бекенду, імпорти з AST — `import`, `import type`, `export … from` і динамічний `import()` — резолвляться через `ts.resolveModuleName`, тож аліас `#app/...` і відносний шлях до того самого файла перевіряються однаково):

- контролери, middleware (зокрема `can:<дозвіл>`) і `app/websocket` не імпортують репозиторії, навіть як типи: дані — через сервіси (`adminUserService`, `userRoleService` тощо), типи — з сервісу або `shared`;
- поза `app/repositories` репозиторії імпортуються лише через barrel `#app/repositories/index.js`, і barrel експортує кожен модуль `*-repository.ts` runtime-експортом (рядок `export type … from` не експортує значення й не враховується; єдиний виняток — `auth/token-repository.ts`, фабрика репозиторіїв токенів, з якої експортується лише інтерфейс);
- репозиторії не логують: рішення «це варто залогувати» приймає сервіс;
- сервіси не імпортують `#database/db.js` і `#database/schema.js` — лише репозиторії;
- у графі runtime-імпортів бекенду (`src/**`, без тестів і `src/test-support/**`, як у `tsconfig.build.json`) немає циклів; імпорти лише типів (`import type`, `export type … from`) у графі не враховуються, бо стираються при компіляції; `import { type A }` враховується, бо під `verbatimModuleSyntax` лишається порожній `import {}`, який завантажує модуль. Відомий цикл можна тимчасово занести до `KNOWN_CYCLES` у тесті з датою і фічею, що його розірве.

## Фічі (app/features/)

Домен, перенесений у [`app/features/<name>/`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/notifications/index.ts) (план спрощення шаблону, Ф3), тримає всі свої шари в одній папці; кожен HTTP-маршрут застосунку живе у фічі, від `health` (`ping` і `ready`) до `auth`. Шар файлу визначає його назва: `*-repository.ts`, `*-service.ts`, `*-controller.ts`, `*-transformer.ts`, `routes.ts` (HTTP), `ws-routes.ts` (WS), `jobs.ts` (задачі планувальника); тести лежать поруч. Те, що ділять кілька фіч (repository користувачів, хелпери сесії автентифікації, журнал аудиту), лишається в `app/services`, `app/repositories` і `app/transformers` і доступне через їхні barrel; так само WS-інфраструктура (`app/websocket`, канал `admin` у `services/admin`, presence і broadcast у `services/communication`). WS-маршрути фіч `admin` і `support` із контролерами живуть у фічах; `app/routes/ws-routes.ts` лише реєструє їхні `ws-routes.ts`.

- **Вхід у фічу — `index.ts`.** Код поза папкою фічі імпортує лише його; `index.ts` експортує сервіси і їхні типи, але не репозиторії, контролер, трансформер чи маршрути. `routes.ts` імпортує лише [`http-routes.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/routes/http-routes.ts), `ws-routes.ts` фічі — лише [`ws-routes.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/routes/ws-routes.ts), `jobs.ts` — лише реєстр задач [`scheduler/jobs/index.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/scheduler/jobs/index.ts). `index.ts` лишається легким: споживач завантажує все, що він реекспортує, а тест із `vi.resetModules()` — щоразу заново (у feat-368 реекспорт одного хелпера з `shared/responses` уповільнив `support-service.spec.ts` з 2 до 11 с). Хелпер, потрібний лише одному споживачу, живе в нього.
- **Ті самі правила шарів:** контролер, `routes.ts`, `ws-routes.ts` і `jobs.ts` фічі не імпортують репозиторії й модулі БД, репозиторії не логують, сервіси не звертаються до `#database/*`, трансформер не імпортує сервіси й репозиторії під час виконання. Репозиторії фічі не входять у barrel `#app/repositories/index.js`: сервіси фічі імпортують їх напряму.
- **Порядок шарів усередині фічі:** шари імпортують лише вниз. Хелпер імпортує хелпери; репозиторій — хелпери й репозиторії; трансформер — ще й тип рядка репозиторію; сервіс — репозиторії, трансформери, сервіси; контролер — сервіси; `routes.ts` і `ws-routes.ts` — контролер; `jobs.ts` і `index.ts` — сервіси. Сервіс, що імпортує контролер (навіть як тип), — помилка.
- **Файл без ролі в назві — хелпер** (тексти, політика, чиста функція): він не звертається до модулів БД і репозиторіїв. Репозиторій, названий не за правилом (`notes-store.ts`), не оминає правил, а падає тут.
- Усе це перевіряє `layering.spec.ts`, з негативними контролями для імпорту в обхід `index.ts`.
- Тести (`*.spec.ts`, `*.test.ts`) у графі не враховуються: вони можуть мокати й імпортувати внутрішні модулі фічі (`vi.mock` модуля діє й через реекспорт в `index.ts`).

## Контракти в packages/shared

Пакет `shared` ([index.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/index.ts)) експортує `schemas` (вхідні схеми, напр. `VerifyEmailInputSchema`), `responses` (схеми відповідей, напр. `InitResponseSchema`), `enums`, `errors`, `brands`, `utils`. Окремий subpath `shared/contracts` містить контракти маршрутів (метод, шлях і типи; без схем під час виконання), які імпортують і бекенд, і фронтенд. `routes.ts` фіч бекенду імпортують схеми як `shared/schemas` і `shared/responses`, а контролери — типи відповідей (`InitResponse`, `PingResponse`) з `shared`. Нова фіча (і та, яку пише `pnpm gen:resource`) тримає контракт і схеми у своїй папці `shared/src/features/<name>/`: `contract.ts` імпортують як `shared/features/<name>/contract`, `schemas.ts` — як `shared/features/<name>/schemas`, без правки index ([Пакет shared](/shared/), [Як додати фічу](/backend/adding-a-feature)).

## Наскрізний приклад: GET /api/main/init

1. **Маршрут.** Фіча `main` оголошує свою групу в [features/main/routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/main/routes.ts), а [http-routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/routes/http-routes.ts) лише включає `mainRoutes`:

```ts
export const mainRoutes = authenticatedGroup({
    group: [
        defineAuthenticatedRoute({
            contract: contracts.init,
            schemas: { response: InitResponseSchema },
            handler: MainController.init,
            description: 'Initialize app state',
            allowInRecovery: true,
            sessionBootstrap: true,
        }),
        // ...
    ],
    description: 'Main routes',
    middlewares: ['session_web', 'csrf_guard'],
    prefix: 'main',
})
```

Контракт `mainContracts.init` — це `GET /main/init`; схему відповіді `InitResponseSchema` маршрут називає сам ([Схеми біля маршруту](/backend/routing#схеми-біля-маршруту-и-захищена-група)). `authenticatedGroup` додає `auth_guard` після middleware групи, тож після `routesHandler` URL стає `api/main/init`, а ланцюжок middleware — `session_web → csrf_guard → auth_guard`.

2. **Middleware.** `executeMiddlewares` бере функції з [kernel.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/middlewares/kernel.ts). `auth_guard` ([auth-guard.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/middlewares/core/auth-guard.ts)) за відсутності автентифікації ставить `responseData.status = 401` і не викликає `next()`.
3. **Controller.** `MainController.init` ([main-controller.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/main/main-controller.ts)) отримує `(context, userId)`: id користувача, якого автентифікувала група, і викликає `mainService.init(session.sessionInfo ?? null, userId)`; `respond` при помилці дає `mapControllerError`, інакше повертає `{ status: "ok", ...result.value }`.
4. **Service.** `mainService.init` ([main-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/main/main-service.ts)) перевіряє сесію, завантажує користувача через `userRepository.findById(userId)`, читає профіль через `accountService` (з `features/account/index.ts`), генерує WS-токен (`generateWsToken`) і повертає CSRF-токен, дані користувача, `wsUrl`, `wsToken` і конфіг сховища.
5. **Repository.** `userRepository.findById` ([user-repository.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/repositories/user/user-repository.ts)) читає рядок `users`. Цей ендпоінт формує DTO користувача вручну в сервісі; трансформер `userTransformer.serialize` використовується, наприклад, в [auth-service.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/auth/auth-service.ts) (див. [Репозиторії](/backend/repositories)).
6. **Відповідь.** Повернуте значення handler-а записується в `responseData.payload` і серіалізується в JSON у `sendResponse` ([server.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/server.ts)). Деталі — на сторінці [«Життєвий цикл запиту»](/backend/request-lifecycle).

Найпростіший маршрут — `GET /api/ping` (`HealthController.ping` з [features/health/health-controller.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/health/health-controller.ts) → `{ status: "ok" }`) — проходить той самий шлях, але без middleware, сервісу і БД. Як додати власний ресурс за цими шарами — див. [/backend/adding-a-feature](/backend/adding-a-feature).
