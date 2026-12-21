---
sidebar:
    group: backend
    order: 120
---

# Маршрутизація

Маршрути бекенду описуються декларативно: HTTP — у `routes.ts` кожної фічі (`src/app/features/<name>/`), які збирає [`src/app/http/http-routes.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/http-routes.ts), WebSocket — у `ws-routes.ts` фіч, які збирає [`src/app/http/ws-routes.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/ws-routes.ts). Під час старту роутер ([`src/vendor/start/router.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/router.ts)) розгортає групи, склеює префікси та списки middleware і реєструє маршрути в uWebSockets.js. Загальний шлях запиту описано на сторінці [Життєвий цикл запиту](/backend/request-lifecycle), ланцюжок перевірок перед обробником — на сторінці [Middleware](/backend/middlewares).

## Маршрут — єдине джерело істини

Усе, що бекенд знає про ендпоінт, записано у трьох місцях, які звіряє компілятор: **контракт** у `shared` (метод, шлях, типи тіла, query й відповіді), **схеми** в бекенді (ArkType-схеми тіла, query й відповіді цього контракту) і **об'єкт маршруту** (обробник, middleware, ліміти). Маршрут називає схеми в самому об'єкті маршруту, у `routes.ts` своєї фічі. Окремого файлу з правами доступу чи окремого опису API немає: з цих трьох місць усе виводиться автоматично.

| Що                             | Звідки береться                                                                                                               |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| URL і HTTP-метод               | `method` і `path` контракту + `API_PATH_PREFIX`; префікс групи має бути початком `path`                                       |
| Хто має доступ                 | `middlewares` маршруту і всіх його груп                                                                                       |
| Перевірка тіла і query         | схеми `body` і `query` маршруту, його `queryAllowExtra`, `queryArrays` — під час виконання                                    |
| Типи `payload` і `query`       | TypeScript виводить їх з тих самих схем у сигнатуру `handler` — під час компіляції                                            |
| Параметри шляху (`:id`)        | роутер читає їх з `path` контракту                                                                                            |
| Які `Content-Type` приймаються | `allowedContentTypes` (за замовчуванням лише JSON; для multipart-контракту — лише `multipart`)                                |
| Ліміт частоти запитів          | `rateLimit` маршруту або групи                                                                                                |
| Документація API               | `GET /<prefix>/doc/routes` і [API Playground](/playground/) серіалізують ті самі об'єкти: URL, метод, middleware, схеми, опис |

Тому правило просте: **щоб змінити поведінку ендпоінту, змініть його маршрут, контракт або схеми.** Додали `auth_guard` — маршрут закрито і це одразу видно в playground. Змінили схему тіла маршруту — змінилися і перевірка на сервері, і тип `payload` у контролері, і опис у `/doc/routes`, а якщо вхід схеми розійшовся з типом тіла контракту, `pnpm typecheck` назве це місце. Розбіжності між «що написано в документації» і «що робить сервер» тут неможливі, бо документацію серіалізовано з тих самих об'єктів.

Схеми самі живуть у пакеті `shared`, тож вони — єдине джерело істини для форми даних між фронтендом і бекендом, а маршрут — для того, як контракт підключено до сервера. Детальніше — [Звідки беруться типи](/guide/how-backend-works#звідки-беруться-типи-єдине-джерело-істини).

## HTTP-маршрути: `defineRoute`

Кожен HTTP-маршрут застосунку оголошено через **контракт**, зі схемами поруч ([ADR 0005](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0005-route-contracts.md)). Інших способів оголосити маршрут у таблиці немає, і реєстру схем немає. Контракт — це метод, шлях під API-префіксом і три типи (тіло, query, відповідь); під час виконання він лише `{ method, path }` (і `kind` для не-JSON), тож фронтенд імпортує його без схем і без ArkType.

Маршрут складається з трьох частин, плюс виклик на клієнті. Найменший — `ping`, liveness-проба фічі [`app/features/health/`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/health/routes.ts):

```ts
// 1. packages/shared/src/contracts/main.ts — контракт
export const mainContracts = {
    ping: contract<undefined, undefined, PingResponse>()('get', '/ping'),
    // …
}

// 2. packages/backend/src/app/features/health/routes.ts — схеми й маршрут
import { defineRoute } from '#app/http/contract-route.js'

export const healthRoutes: HttpRouteList = [
    defineRoute({
        contract: mainContracts.ping,
        schemas: { response: PingResponseSchema },
        handler: HealthController.ping,
        description: 'Ping',
    }),
    // …
]

// 3. packages/backend/src/app/http/http-routes.ts — таблиця маршрутів (поза групами)
export default [...healthRoutes /* , маршрути інших фіч */] satisfies HttpRouteList

// 4. клієнт: виклик
callApi(mainContracts.ping)
```

- **Контракт** оголошують у [`packages/shared/src/contracts/`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/contracts/core.ts), по файлу на групу: `contract<Тіло, Query, Відповідь>()(метод, шлях)`. Шлях повний, від API-префікса (`/push-subscriptions/:subscriptionId`), а не відносно групи. Типи схем імпортуються через `import type`, тому в JS контракту немає жодної схеми. Група експортується з [`contracts/index.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/contracts/index.ts) (subpath `shared/contracts`). Так влаштовано наявні фічі шаблону; нова фіча (і та, яку пише `pnpm gen:resource`) оголошує контракт у `packages/shared/src/features/<name>/contract.ts`, схеми — у `schemas.ts` поруч, і імпортує їх як `shared/features/<name>/contract` і `shared/features/<name>/schemas`, без правки index ([Як додати фічу](/backend/adding-a-feature)).
- **Схеми** маршруту названо поруч із ним: [`defineRoute({ contract, schemas: { body?, query?, response }, handler })`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/contract-route.ts) звіряє їх з типами контракту в цьому виклику (`EntryCheck` з [contract-types.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/contract-types.ts)): вхід схеми `body` дорівнює типу тіла, тип query контракту — [`QueryInputOf`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/schemas/query/types.ts) схеми `query` (ті самі ключі й необов'язковість, значення так, як їх надсилає клієнт: розібране число — числом або рядком, дата — рядком), успішні гілки схеми `response` — типу відповіді. Структурно рівні типи вважаються однаковими (перетин і плаский об'єкт, `readonly` і звичайна властивість), а `any` з будь-якого боку — ні, тож схема чи контракт, що втратили тип, не проходять мовчки. Схема тіла іншого маршруту, пропущена чи зайва схема, інша схема відповіді — помилка `pnpm typecheck` з причиною в `__contractMismatch`; так само WS-контракт, переданий у `defineRoute` (під час старту — `Route contract <ключ> is a WS contract: declare it with defineWsRoute`). Маршрути лежать у бекенді, тож схеми не потрапляють у бандл фронтенду.
- **`defineRoute`** бере `method` і `url` з контракту, а `validator`, `queryValidator` і `ResponseSchema` — зі `schemas`: схему тіла загортає в `defaultValidator`, до схеми query застосовує політику зайвих ключів. У маршруті ці поля не пишуться. Тип `payload` і `query` обробника — вихід (`infer`) схем, а `httpData.params` — параметри шляху контракту (`PathParams`). Метод контролера, оголошений окремо, бере їх з контракту: `HttpContext<Payload, Query, ParamsOf<typeof contracts.get>>` ([`ParamsOf`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/contract-types.ts)); перейменований у контракті сегмент `:name` — помилка компіляції в контролері. Тип результату — `RouteItem` з [`vendor/types/types.d.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/types/types.d.ts).
- Маршрути фічі — її `routes.ts` у [`app/features/<name>/`](/backend/architecture#фічі-app-features); [`http-routes.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/http-routes.ts) лише збирає їх у таблицю маршрутів і є єдиним модулем поза фічею, якому можна імпортувати `routes.ts` (`layering.spec.ts`). Два контракти з одним `<метод> <шлях>`, а також контракт без маршруту чи з двома, не пройдуть `route-contracts.spec.ts`.
- Middleware, ліміти, `allowedContentTypes`, `maxBodySize` і група маршруту лишаються конфігурацією бекенду: контракт про них нічого не каже. Маршрут стоїть у групі, префікс якої є початком шляху контракту; інакше сервер не стартує (`Route contract /… is declared in the route group "/…"`).
- На фронтенді [`callApi(contract, { params, query, body }, options)`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/api-client.ts) викликає маршрут контракту поверх наявного транспорту (CSRF, шлюз сесії, `options` — `signal`, `csrfRecovery`, `sessionAfter`). Неправильне тіло, параметр шляху чи ключ query, а також пропущений query з обов'язковим ключем — помилка компіляції. Правила ESLint у [`packages/frontend/eslint.config.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/eslint.config.ts) не дають обійти клієнт: default-імпорт `base-api` під будь-яким ім'ям, з розширенням чи без (`./base-api.ts`), і `import()` модуля дозволено лише `utils/api-client.ts`, `fetch` (також `window.`/`globalThis.`/`self.fetch`) — лише транспорту `base-api.ts` і service worker'у. Сам транспорт викликає `main/init` напряму (на це оновлення сесії чекає `callApi`), але шлях і метод бере з `mainContracts.init`. Правила перевіряє [`api-bypass-lint.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/__tests__/api-bypass-lint.spec.ts).
- `pnpm check:bundle-graph` (частина `make check`) перевіряє на графі модулів production-збірки, що у бандл фронтенду не потрапили схеми й ArkType.

### Multipart і маршрути-переходи

- `multipartContract<Поля, Відповідь>()('post', шлях, ['імʼя-файлу'])` — тіло з текстових полів і файлів. Список полів файлів — єдине джерело: з нього виводиться тип тіла, і його показують `/doc/routes` і OpenAPI (`files`). Файл обов'язковий, якщо його не названо як `{ name: 'імʼя', optional: true }`. Схема `body` маршруту описує **поля**, файли читаються з `httpData.files`. `defineRoute` сам ставить `allowedContentTypes: ['multipart']`, `maxBodySize` лишається налаштуванням маршруту. На фронтенді `callApi(avatarContracts.upload, { body: { fields: {}, files: { avatar: blob } } })` збирає `FormData` і надсилає через `baseApi.upload` з тим самим CSRF-токеном і шлюзом сесії. Приклад з [`features/avatar/routes.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/avatar/routes.ts):

<!-- snippet: packages/backend/src/app/features/avatar/routes.ts -->

```ts
defineAuthenticatedRoute({
    contract: avatarContracts.upload,
    schemas: { body: EmptyFormInputSchema, response: UploadAvatarResponseSchema },
    handler: AvatarController.uploadAvatar,
    maxBodySize: multipartBodyLimit(AVATAR_MAX_FILE_BYTES),
    signedInBeforeBody: true,
    description: 'Upload user avatar',
}),
```

- `navigationContract<Query, Відповідь>()(шлях)` — GET, який браузер не завантажує через `fetch`, а відкриває: редірект OAuth (`/auth/oauth/:provider/redirect`, `callback`) чи файл (`/support/screenshot/:articleId` для `<img>`). `callApi` такий контракт не приймає; [`contractUrl(contract, { params, query })`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/api-client.ts) будує його адресу.

### Маршрут без контракту: лише в тестах

Хелпер, що будує маршрут зі схем без контракту, називається `defineRawRoute` і лежить у [`src/vendor/routing/define-raw-route.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/define-raw-route.ts). Він приймає `url`, `method`, `validator`, `queryValidator` і `ResponseSchema` напряму і потрібен лише тестам HTTP-машинерії (методи з тілом, ліміти, валідація, кеш у `src/vendor/start/*.spec.ts`), які будують власні маршрути.

- Правило ESLint `no-restricted-imports` у кореневому [`eslint.config.ts`](https://github.com/Blazheiko/vibe-template/blob/main/eslint.config.ts) забороняє імпорт `#vendor/routing/define-raw-route.js` у `packages/backend/src` поза `*.spec.ts`/`*.test.ts`.
- Тест [`route-contracts.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/route-contracts.spec.ts) проходить усю таблицю `http-routes.ts` і падає, якщо маршрут не має контракту, схеми відповіді або, для `post`/`put`/`patch`, схеми тіла; якщо маршрут не називає схем поруч із собою; якщо контракт `shared/contracts` чи `shared/src/features/*/contract.ts` не має рівно одного маршруту; якщо два маршрути мають однакові метод і шлях. Те саме — для таблиці `ws-routes.ts` (кожен WS-контракт має рівно один WS-маршрут, жодні дві події не збігаються).

### Схеми біля маршруту й захищена група

Цю форму має кожен HTTP-маршрут застосунку: маршрути всіх фіч з `app/features/`, група `auth`, яку `http-routes.ts` збирає з маршрутів `auth` і `mfa`, і `ping` та `ready` з `features/health` ([ADR 0005, доповнення 2026-12-07 і 2026-12-08](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0005-route-contracts.md)). WS-маршрути ([ADR 0006, доповнення 2026-12-08](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0006-websocket-contracts.md)) оголошено так само, `defineWsRoute({ contract, schemas, handler })`. Глобального реєстру схем немає ні для HTTP, ні для WS.

[`app/http/contract-route.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/contract-route.ts) оголошує маршрут контракту зі схемами в тому самому виклику (саме складання маршруту з контракту й схем — у ядрі, [`vendor/routing/assemble-route.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/assemble-route.ts); в `app/` лишаються назви middleware, порядок `auth_guard` → `can:*` і мапінг `AppError`); маршрут для користувача, що увійшов, оголошено так:

<!-- snippet: packages/backend/src/app/features/notifications/routes.ts -->

```ts
// packages/backend/src/app/features/notifications/routes.ts
export const notificationRoutes = authenticatedGroup({
    group: [
        defineAuthenticatedRoute({
            contract: notificationContracts.readAll,
            schemas: {
                body: ReadAllNotificationsInputSchema,
                response: ReadAllNotificationsResponseSchema,
            },
            handler: fromResult(NotificationController.readAll),
        }),
    ],
    middlewares: ['session_web', 'csrf_guard'],
    prefix: 'notifications',
})
```

- `schemas` звіряються з типами контракту (`EntryCheck`, ту саму перевірку робить `defineWsRoute`): розбіжність — помилка `pnpm typecheck`.
- Хендлер повертає те, що приймає схема відповіді, для будь-якого контракту (`ok | unavailable`, редірект).
- `fromResult(handler)` — адаптер для маршрутів, чия успішна відповідь має `status: 'success'`: хендлер повертає `AppResult` значення без `status`, помилка стає канонічною відповіддю (`mapControllerError`), значення — тілом, а `status: 'success'` ставиться після полів значення. Контролер оголошує результат як `AppResult<SuccessValue<SomeResponse>>`.
- `defineAuthenticatedRoute` передає хендлеру другим аргументом `userId: UserId`. Такий маршрут розміщується лише в `authenticatedGroup`. Порядок middleware: групи (`session_web` і `csrf_guard`, явно; інших до автентифікації немає), `auth_guard`, дозволи групи (`permissions: ['kb.read']` → `can:kb.read`), middleware маршруту. Анонімний запит отримує 401, а не 403. Обгортка хендлера сама відповідає 401 без користувача, навіть коли `auth_guard` прибрано з ланцюжка. Поза `authenticatedGroup` такий маршрут не компілюється, хіба що через `signedInRoute`.
- `signedInRoute(defineAuthenticatedRoute({ … }))` ставить такий маршрут у групу, де є й анонімні маршрути (маршрути step-up з `features/mfa` і маршрути для користувача, що увійшов, з `features/auth` у групі `auth`): `auth_guard` стає першим власним middleware маршруту, тож ланцюжок — middleware групи, `auth_guard`, решта middleware маршруту, як в `authenticatedGroup`, і хендлер так само отримує `userId`. `signedInRoute` не бачить своєї групи, тож не може відмовити групі, де до автентифікації працює щось, крім `session_web` / `csrf_guard`; замість цього [`route-access.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/route-access.spec.ts) перевіряє всю таблицю: на кожному маршруті з `auth_guard` перед ним працюють лише `session_web` і `csrf_guard` ([ADR 0005, доповнення 2026-12-08](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0005-route-contracts.md)). Нова фіча й надалі кладе захищені маршрути в `authenticatedGroup`.
- `defineRoute` з того самого модуля — те саме для маршруту без автентифікації.
- Хендлери — стрілкові функції контролера, без `.bind`.
- Схеми маршруту беруться з одного джерела: `route-contracts.spec.ts` називає маршрут контракту, зібраний вручну, без схем поруч (HTTP чи WS).

## Усі поля маршруту

Поля, які приймає `defineRoute`. Тип — `RouteConfig` у [`vendor/types/types.d.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/types/types.d.ts) без полів, що їх дають контракт і схеми.

### Обов'язкові

| Поле       | Тип                                                                 | Що робить                                                                                                                                                                                                                                 |
| ---------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contract` | контракт з `shared/contracts` або `shared/features/<name>/contract` | Дає метод і шлях маршруту й типи, з якими звіряються його `schemas`. Сегменти `:name` шляху стають параметрами: роутер збирає їх у `parametersKey`, а значення приходять у `httpData.params` (`/:provider/callback` → `params.provider`). |
| `schemas`  | `{ body?, query?, response }`                                       | Runtime-схеми контракту, звірені з його типами; `body` і `query` — рівно тоді, коли вони є в контракті.                                                                                                                                   |
| `handler`  | `(context) => Payload \| Promise<Payload>`                          | Метод контролера: стрілкова властивість контролера фічі. Тип `context.httpData.payload` виводиться зі схеми `body` маршруту, тип `context.httpData.query` — зі схеми `query`. Повернене значення стає тілом відповіді.                    |

### Що дають контракт і схеми

Ці поля є в `RouteConfig`, але в `defineRoute` їх **не пишуть**: `defineRoute` заповнює їх сам, а TypeScript не прийме їх у маршруті.

| Поле             | Звідки                    | Що робить                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `url`            | `path` контракту          | Повний шлях під API-префіксом; префікс групи має бути його початком. Скісні риски на краях нормалізуються.                                                                                                                                                                                                                                                                                                                                  |
| `method`         | `method` контракту        | `'get' \| 'post' \| 'put' \| 'patch' \| 'delete'`. `delete` всередині перетворюється на `del` (так його називає uWebSockets.js). Чи читається тіло, залежить від методу — див. [нижче](#методи-і-тіло-запиту).                                                                                                                                                                                                                              |
| `validator`      | схема `body` маршруту     | Схема тіла з `shared/schemas`, загорнута в `defaultValidator`. Лише для `post`/`put`/`patch`: контракти `get`/`delete` оголошують тіло `undefined`, а маршрут `get`/`delete` зі схемою тіла зупиняє старт. Невалідне тіло → `422`.                                                                                                                                                                                                          |
| `queryValidator` | схема `query` маршруту    | Схема query-рядка з політикою зайвих ключів (див. `queryAllowExtra`). Якщо в контракту немає query, `httpData.query === null`, і читати будь-яке поле — помилка TypeScript. Query перевіряється до читання тіла.                                                                                                                                                                                                                            |
| `ResponseSchema` | схема `response` маршруту | Схема відповіді з `shared/responses`. Потрапляє в `/doc/routes` (`outputSchema`) і в playground, а під час виконання вона працює як allow-list: невідповідність — `500`, зайві поля — `500` у `strict` і вирізаються в `log` (`RESPONSE_VALIDATION_CONTRACT`, див. [Перевірка відповідей](/backend/response-validation)). Тип результату хендлера TypeScript звіряє з цією схемою — див. [Тип відповіді хендлера](#тип-відповіді-хендлера). |
| `contractPath`   | `path` контракту          | Службове: за ним роутер перевіряє префікс групи, а `route-contracts.spec.ts` зіставляє маршрути з контрактами.                                                                                                                                                                                                                                                                                                                              |
| `multipartFiles` | файли multipart-контракту | Імена полів з файлами і чи обов'язкове кожне; їх читає лише `/doc/routes` і OpenAPI, а самі файли хендлер бере з `httpData.files`.                                                                                                                                                                                                                                                                                                          |

### Запит

| Поле                  | Тип                             | За замовчуванням | Що робить                                                                                                                                                                                                                                                                                                                                            |
| --------------------- | ------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `queryAllowExtra`     | `boolean`                       | `false`          | `false` — суворо: незадекларований ключ → `422` (`onUndeclaredKey('reject')`). `true` — зайві ключі пропускаються, але **видаляються** і до контролера не доходять. Потрібно, коли query формує стороння система (OAuth-callback).                                                                                                                   |
| `queryArrays`         | `readonly (keyof QueryOf<C>)[]` | `[]`             | Ключі query контракту, які можуть повторюватися (`?tag=a&tag=b`). Вони збираються в `string[]` через `getAll`. Будь-який інший ключ, що трапився двічі, → `422`. Ключ, якого немає в query контракту, — помилка `tsc`.                                                                                                                               |
| `allowedContentTypes` | `BodyKind[]`                    | `['json']`       | Які типи тіла приймає маршрут: `json`, `multipart`, `urlencoded`, `text`, `octet`, `other`. Інший `Content-Type` → `415`. Від типу залежить і ліміт розміру тіла (`MAX_JSON_BODY_SIZE`, `MAX_MULTIPART_BODY_SIZE` тощо, див. [Життєвий цикл запиту](/backend/request-lifecycle)). Для multipart-контракту `defineRoute` ставить `['multipart']` сам. |
| `maxBodySize`         | `number`                        | ліміт типу тіла  | Власний ліміт розміру тіла маршруту в байтах. Завантаження аватара і скриншотів бази знань задають його через `multipartBodyLimit(...)` з [`upload-limits.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/http/upload-limits.ts).                                                                          |

### Доступ і обмеження

| Поле          | Тип                                         | Що робить                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `middlewares` | `readonly HttpMiddlewareName[]`             | Імена middleware з `kernel.ts`, які виконуються перед handler. Додаються **після** middleware груп. Тип — ключі HTTP-мапи (`session_web`, `csrf_guard`, `auth_guard`, `can:<permission>`), у WS-маршруті — `WsMiddlewareName` (`ws_can:<permission>`): описка, дозвіл поза каталогом чи middleware іншого транспорту — помилка `tsc`. Під час виконання невідоме ім'я лишається помилкою `No middleware <name>`. Див. [Middleware](/backend/middlewares). |
| `rateLimit`   | `{ windowMs: number, maxRequests: number }` | Ліміт запитів з одного IP на цей маршрут за вікно `windowMs` мс. Перевищення → `429`. Якщо не задано, діє `rateLimit` найближчої групи. Перевіряється до читання тіла.                                                                                                                                                                                                                                                                                    |

### Сесія

| Поле                 | Тип       | Що робить                                                                                                                                                                                                                                                                                                                         |
| -------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `allowInRecovery`    | `boolean` | Маршрут доступний [сесії відновлення](/backend/mfa) (вхід кодом відновлення). На будь-якому іншому маршруті за `session_web` така сесія отримує 403 `recovery_session` (`recoveryGate` у [session-web.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/middlewares/ws/session-web.ts)). |
| `sessionBootstrap`   | `boolean` | Маршрут, з якого клієнт дізнається свою сесію і CSRF-токен (`main/init`). Запит зі збереженою сесією, що більше не відкривається, отримує анонімну cookie лише з такого маршруту ([Автентифікація](/backend/auth)).                                                                                                               |
| `signedInBeforeBody` | `boolean` | Тіло читається, лише коли запит несе cookie сесії, що увійшла; інакше 401 до читання тіла. Для великих завантажень за `auth_guard` (аватар), див. [Життєвий цикл запиту](/backend/request-lifecycle#тіло-запиту-типи-і-ліміти).                                                                                                   |

### Документація

| Поле            | Тип                 | Що робить                                                                                                                                                                         |
| --------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `description`   | `string`            | Короткий опис для `/doc/routes` і playground.                                                                                                                                     |
| `successStatus` | `201 \| 202 \| 302` | Статус успіху, коли хендлер ставить не 200 (`responseData.status`); `/doc/routes` і OpenAPI показують його замість 200, `302` — із заголовком `Location`. Рецепт — нижче таблиці. |

**Статус успіху, відмінний від 200** (`201` створено, `202` прийнято, `302` редирект) — два кроки:

1. хендлер ставить його сам: `context.responseData.status = 201` (для `302` ще й `context.responseData.setHeader('Location', url)`);
2. маршрут оголошує той самий `successStatus: 201`, і `/doc/routes` та OpenAPI показують його замість 200.

Окремої таблиці немає: [`success-status.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/success-status.spec.ts) записує кожен маршрут таблиці разом з його хендлером і падає, коли хендлер ставить статус, якого маршрут не оголосив, коли оголошений статус хендлер не ставить, або коли операція OpenAPI не показує його замість 200. Спека бачить лише статус, який хендлер присвоює літералом у власному тілі (`responseData.status = 201`): статус, поставлений через helper (як `redirectToError` в OAuth-контролері), змінну чи константу, вона не перевіряє, тож ставте його в хендлері. Хендлер, що повертає `null`, відповідає `204 No Content` ([Відповідь без даних](/backend/request-lifecycle#відповідь-без-даних)); `successStatus` для цього немає, і OpenAPI такий маршрут описує з `200`.

### Службові поля

Ці поля є в типі `RouteConfig`, але **вручну їх не задають**:

| Поле             | Хто заповнює                                                 |
| ---------------- | ------------------------------------------------------------ |
| `parametersKey`  | роутер — список імен `:param` зі шляху                       |
| `groupRateLimit` | роутер — ліміт групи, успадкований маршрутом                 |
| `requestBody`    | ніхто: поле лишилося в типі, роутер і сервер його не читають |

## Тип відповіді хендлера

[`defineRoute`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/contract-route.ts) і [`defineWsRoute`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/contract-route.ts) вимагають, щоб хендлер повертав **вхідний** тип схеми відповіді (`inferIn`) або `Promise` від нього ([route-response.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/route-response.ts)). Це схема `response` зі `schemas` маршруту, HTTP чи WS. Це те саме значення, яке [перевірка відповідей](/backend/response-validation) подає у схему під час виконання. Розбіжність — помилка `tsc` на рядку `handler:` маршруту, на всіх маршрутах, а не лише на викликаних, і також для відповідей без перевірки під час виконання (3xx, 204, 205).

Без схеми відповіді (можливо лише в `defineRawRoute` / `defineRawWsRoute` у тестах) хендлер повертає будь-який `Payload`.

Межі:

- **Анотацію результату контролера лишаємо** (`Promise<XxxResponse>` або `as const`). Без неї `return { status: 'success' }` виводиться як `{ status: string }` і перевірку не проходить. Це стосується й інлайн-хендлера прямо в `defineRoute`: TypeScript розширює літерал, коли контекстний тип узагальнений.
- Схема має бути точного типу `Type`. Для `Type | undefined` (наприклад, з умовного виразу) перевірки немає.
- Зайві поля TypeScript дозволяє (структурна типізація). Їх відсікає перевірка під час виконання: `500` у `strict`, вирізання в `log` ([Перевірка відповідей](/backend/response-validation)).
- Схема, вхід якої не є `Payload` (наприклад, масив верхнього рівня), не приймає жодного результату.
- Схеми редиректів (`{ status: 'redirect' }`, OAuth `redirect`/`callback`) перевіряє лише TypeScript: під час виконання 3xx не перевіряються.
- Параметр handler перевіряється контраваріантно: контролер, якому потрібно більше, ніж дає маршрут (поле тіла, якого немає в схемі, типізований `payload` на маршруті без тіла), — помилка `tsc` на рядку `handler:`.

Так виглядає помилка, якщо тип контролера ширший за схему (скорочено):

```text
src/app/http/http-routes.ts(290,17): error TS2322: Type '(context: HttpContext<...>) =>
  Promise<{ status: string; message: string; sent?: number; failed?: number; }>' is not
  assignable to type '(context: HttpContext<...>) => { status: "error"; code: ...; } | { ...; }
  | Promise<...>'.
  ...
          Types of property 'status' are incompatible.
            Type 'string' is not assignable to type '"success"'.
```

Читати варто з кінця: останні рядки називають поле, що не збіглося. Union з `CanonicalErrorResponseSchema` у середині повідомлення розгортається повністю.

## Методи і тіло запиту

| Метод                         | Тіло читається | Схема тіла (`body` у `schemas`, `validator`)                              |
| ----------------------------- | -------------- | ------------------------------------------------------------------------- |
| `post`, `put`, `patch`        | так            | дозволено; для маршруту з таблиці обов'язкова (`route-contracts.spec.ts`) |
| `get`, `delete` (`del`)       | ні             | заборонено: помилка на старті (і помилка типів у `defineRawRoute`)        |
| WS-маршрути (`defineWsRoute`) | —              | дозволено (payload повідомлення)                                          |

- Для часткового оновлення використовуйте `patch`.
- `DELETE` тіло не читає: за [RFC 9110 §9.3.5](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.3.5) вміст `DELETE` не має загальновизначеної семантики, і частина проксі його відкидає. Ідентифікатор передавайте через `:param` у шляху контракту (`'/notes/:id'`), додаткові дані — через query контракту і схему `query` маршруту.
- Перевірку на старті робить `routesHandler` ([router.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/router.ts)): маршрут `get`/`delete` з `validator`, оголошений в обхід типів, зупиняє запуск з помилкою `Route DELETE … declares a body validator…`. Множини методів — у [body-methods.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/body-methods.ts).
- Як обробляється запит без `Content-Type`, див. [Життєвий цикл запиту](/backend/request-lifecycle#запит-без-content-type).

## Групи та префікси

Маршрути об'єднуються в групи `{ group, prefix, middlewares, rateLimit, description }` (тип `groupRouteItem`):

| Поле          | Обов'язкове | Що робить                                                                                        |
| ------------- | ----------- | ------------------------------------------------------------------------------------------------ |
| `group`       | так         | масив маршрутів **або вкладених груп**                                                           |
| `prefix`      | так         | сегмент шляху, з якого мають починатися шляхи контрактів усіх маршрутів групи                    |
| `middlewares` | ні          | middleware для всіх маршрутів групи; виконуються перед middleware самого маршруту                |
| `rateLimit`   | ні          | ліміт для кожного маршруту групи, якщо в маршруту немає власного; передається і вкладеним групам |
| `description` | ні          | опис групи                                                                                       |

Елемент списку може бути групою: `{ group: [...], prefix, middlewares, rateLimit, description }`.

Групу для користувача, що увійшов, будує `authenticatedGroup` ([contract-route.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/contract-route.ts)). Вона приймає ті самі поля, крім того, що `middlewares` — лише `session_web` і `csrf_guard`, і ще одне поле `permissions`: список дозволів, які перевіряються для кожного маршруту групи. `authenticatedGroup` сама додає до `middlewares` `auth_guard`, а за ним `can:<дозвіл>` для кожного дозволу. Приклад — перша група фічі `admin` ([features/admin/routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/admin/routes.ts)):

```ts
<!--@include: ../../packages/backend/src/app/features/admin/routes.ts#users-read-group-->
```

Ланцюжок middleware цих маршрутів — `session_web → csrf_guard → auth_guard → can:users.read`. Адмінські маршрути з різними дозволами — окремі групи з тим самим `prefix`: `can:<дозвіл>` стоїть на групі ([Ролі та можливості](/reference/roles-capabilities#як-додати-роль-або-дозвіл)).

Правила злиття (див. `router.ts`):

- шлях маршруту — це `path` його контракту, вже з префіксом групи: роутер не додає префікс, а перевіряє, що `path` з нього починається (`/account/profile` у групі `account`). До всього додається глобальний префікс `appConfig.pathPrefix` з env `API_PATH_PREFIX` (за замовчуванням `api`, [`src/config/app.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/app.ts)). Отже контракт `/auth/logout` у групі `auth` стає `/api/auth/logout`;
- middleware групи йдуть **перед** middleware маршруту (`middlewares.concat(route.middlewares)`);
- `rateLimit` маршруту має пріоритет над `rateLimit` групи (`route.rateLimit ?? groupRateLimit`). Лічильник ведеться окремо для кожного маршруту (ключ IP + метод + URL, тож `GET` і `POST` одного URL рахуються окремо), тож ліміт групи діє на кожен її маршрут окремо, а не на групу в сумі. Поверх цього всі API-запити з IP обмежує глобальний L1, див. [Обмеження частоти запитів](/backend/security#обмеження-частоти-запитів).

Набір middleware групи визначає, для кого її маршрути: група з `session_web` і `csrf_guard` обслуговує SPA, група без них — зовнішніх клієнтів API. Маршрут не може вимкнути middleware своєї групи, тому маршрут API не кладуть у веб-групу. Див. [Веб-маршрути і публічний API](/backend/web-and-api-routes).

У репозиторії, наприклад, група `auth` має ліміт `{ windowMs: 60_000, maxRequests: 10 }`, а окремі маршрути всередині — суворіший `maxRequests: 3`. Ліміт перевіряється до читання тіла запиту ([`src/vendor/start/server.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/server.ts)).

## WebSocket-маршрути: `defineWsRoute`

WS-маршрути оголошено через **WS-контракти** ([ADR 0006](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0006-websocket-contracts.md)) — той самий механізм, що й для HTTP: контракт `wsContract<Payload, Відповідь>()(подія)` у [`shared/src/contracts/ws.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/contracts/ws.ts), і `defineWsRoute({ contract, schemas: { body?, response }, handler, … })` з [`#app/http/contract-route.js`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/contract-route.ts) у `ws-routes.ts` фічі (наприклад, [features/support/ws-routes.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/support/ws-routes.ts)). Схеми звіряються з контрактом тим самим `EntryCheck`, що й для HTTP; WS-контракт не має query. [`app/http/ws-routes.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/ws-routes.ts) лише реєструє маршрути фіч. Шлях контракту — подія під API-префіксом (`/support/support_chat` → подія `api/support/support_chat`), групи дають `prefix`, middleware і `rateLimit`. Сокет-ендпоінт один: `/${pathPrefix}/websocket`. Диспетчер подій — [`src/vendor/routing/ws-api-dispatcher.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/ws-api-dispatcher.ts).

<!-- snippet: packages/backend/src/app/features/support/ws-routes.ts -->

```ts
{
    group: [
        // …
        defineWsRoute({
            contract: supportWsContracts.chat,
            schemas: { body: SupportChatInputSchema, response: SupportChatResponseSchema },
            handler: SupportWsController.chat,
            description: 'Send a message to the support agent',
        }),
    ],
    prefix: 'support',
    description: 'Support agent routes',
    rateLimit: { windowMs: 60_000, maxRequests: 60 },
},
```

Фронтенд надсилає запит через `callWs(contract, payload)` ([`utils/ws-client.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/ws-client.ts)). Покроково — [Як додати WS-маршрут](/backend/websocket#як-додати-ws-маршрут).

## Інтроспекція маршрутів і API Playground

`GET /<prefix>/doc/routes` віддає карту маршрутів ядра: HTTP- і WS-маршрути з URL, методом, middleware, лімітами й схемами. Його читає [API Playground](/playground/). Маршрут вмикається лише явно і лише локально або на dev-стенді.

### Коли маршрут є

Правило одне — [`docRoutesPolicy`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/doc-routes-policy.ts); за ним і реєструється маршрут, і перевіряється конфігурація на старті ([`validate-runtime-config.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/start/validate-runtime-config.ts)):

| `DOC_PAGE`            | Середовище                                                                                                                                 | Результат                                                                                 |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| не задано або `false` | будь-яке                                                                                                                                   | маршруту немає (`404`), старт звичайний                                                   |
| `true`                | `APP_ENV` явно `local`, `development` або `dev` (без урахування регістру й пробілів), не production-like                                   | маршрут є; на старті в лозі попередження `/doc/routes is enabled … served at HOST:PORT/…` |
| `true`                | усе інше: `APP_ENV` відсутній чи порожній (навіть з `NODE_ENV=development`), `staging`, `test`, `production`, або `APP_IS_PRODUCTION=true` | бекенд **не стартує** з помилкою `DOC_PAGE=true is not allowed in …`                      |

`SERVE_STATIC` на правило не впливає. За замовчуванням `DOC_PAGE=false` і в коді, і в [`.env.example`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/.env.example): `make dev` з `HOST=0.0.0.0` карту маршрутів не відкриває. `make dev-doc-routes` передає `DOC_PAGE=true` сам. Щоб ще й не залежати від `APP_ENV` у `.env` і пропустити `POST` з [API Playground](/playground/) крізь CSRF, бекенд запускають так (змінні оболонки перемагають `.env`):

```bash
APP_ENV=local DOC_PAGE=true CSRF_ALLOWED_ORIGINS=http://localhost:5173,http://localhost:5174 make dev-backend
```

Маршрут витрачає той самий L1-бюджет запитів, що й інші API-шляхи, і відповідає з тими самими security headers. CORS-заголовків він не ставить: playground ходить до нього через same-origin проксі (Vite dev server).

::: warning Dev-стенд, доступний з інтернету
Карта маршрутів розкриває весь API: URL, middleware, схеми, ліміти. Токена в ядрі немає: на публічному dev-стенді доступ до `/<prefix>/doc/routes` обмежує реверс-проксі (basic auth або allowlist IP у Caddy / Dokploy).
:::

### Формат відповіді (версія 1)

[`serialize-routes.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/serialize-routes.ts) будує кожен вузол з переліку полів нижче; інші властивості маршруту (хендлер, валідатори, `allowedContentTypes`, `maxBodySize`) у відповідь не потрапляють.

```ts
interface RoutesDoc {
    version: 1
    pathPrefix: string // API_PATH_PREFIX ядра
    httpRoutes: RouteDocNode[]
    wsRoutes: RouteDocNode[]
}
type RouteDocNode = RouteDocGroup | RouteDocRoute // група має поле `group`
interface RouteDocGroup {
    prefix: string
    description?: string
    middlewares: string[]
    rateLimit?: { windowMs: number; maxRequests: number }
    group: RouteDocNode[] // маршрути й вкладені групи в порядку оголошення
}
interface RouteDocRoute {
    url: string // як оголошено; без contractPath — відносно груп
    method: string // get, post, put, patch, del…; `ws` для WS-маршруту
    description?: string
    contractPath?: string // маршрут з контракту: увесь шлях під префіксом API, префікс групи вже в ньому
    middlewares: string[]
    rateLimit?: { windowMs: number; maxRequests: number }
    groupRateLimit?: { windowMs: number; maxRequests: number }
    inputSchema?: Schema // тіло: validator.describe()
    querySchema?: Schema // query string: queryValidator.describe()
    outputSchema?: Schema // ResponseSchema
    bodyLimits?: { kind: string; maxBytes: number }[] // json, multipart…; лише маршрути з тілом
    // лише HTTP-маршрути:
    pathParams?: string[] // сегменти `:name` повного шляху, з префіксами груп
    files?: { name: string; required: boolean }[] // multipart-контракт: поля його файлів
    successStatus?: number // 201, 202 чи 302, коли оголошено; немає — 200
    responses?: { status: number; description: string }[] // за зростанням; див. нижче
    security?: ('sessionCookie' | 'csrfToken')[] // усі схеми, потрібні запиту; немає — жодна
}
interface Schema {
    expression: string
    fields: { name: string; type: string; required: boolean }[] // поля верхнього рівня
    jsonSchema?: unknown // JSON Schema 2020-12; морф описано його входом, гілку `undefined` — як `{ not: {} }`
}
```

**Статуси й безпеку** HTTP-маршруту виведено, а не оголошено:

- Успіх — `200` або оголошений маршрутом `successStatus` (`201`, `202` чи `302` для редіректу) замість нього. Ядро додає те, що перевіряє до хендлера: `400` для маршруту з path-параметрами (недопустиме значення) і для маршруту, що читає тіло (зламане тіло), `413` і `415` для тіла, `422` для схеми тіла або query, `401` для `signedInBeforeBody` і `429` для кожного маршруту (глобальний бюджет на IP).
- Middleware додає те, що описує про себе через `describeMiddleware` ([`middleware-doc.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/middleware-doc.ts)): `auth_guard` — `401` і `sessionCookie`, `csrf_guard` — `403` і `sessionCookie` + `csrfToken` лише для небезпечних методів, `can:<permission>` — `403`, `session_web` — `403` для сесії відновлення (крім маршрутів з `allowInRecovery`) і `503`, коли сховище сесій не відповідає. Кожен middleware ядра має опис (інакше падає `kernel-middleware-docs.spec.ts`; той, що нічого не відповідає, має порожній). Рахуються всі middleware, які виконує маршрут, разом із middleware його груп, тож маршрут в `authenticatedGroup` має їх і з порожнім власним `middlewares`.
- Помилку, яку відповідає сам хендлер (`404`, `409`…), не перелічено: в OpenAPI-документі її покриває `default`.

`/doc/routes` і [OpenAPI-документ](/backend/openapi) читають ті самі поля.

**Повний шлях маршруту** клієнт будує так:

- є `contractPath` → `/<pathPrefix>/<contractPath>`. Префікси груп **не додаються**: контракт називає весь шлях, і `url` такого маршруту теж уже містить префікс групи;
- немає `contractPath` → `/<pathPrefix>/<prefix групи>/…/<prefix вкладеної групи>/<url>`.

Приклад: група `orders` з маршрутом контракту і вкладеною групою `files` з маршрутом без контракту:

```json
{
    "prefix": "orders",
    "middlewares": [],
    "group": [
        {
            "url": "/orders/cancel",
            "contractPath": "/orders/cancel",
            "method": "del",
            "middlewares": []
        },
        {
            "prefix": "files",
            "middlewares": [],
            "group": [{ "url": "upload", "method": "put", "middlewares": [] }]
        }
    ]
}
```

Повні шляхи: `/api/orders/cancel` (не `/api/orders/orders/cancel`) і `/api/orders/files/upload`.

Еталонна відповідь — [`__fixtures__/routes-doc.v1.json`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/__fixtures__/routes-doc.v1.json): її дає серіалізатор для набору типових маршрутів (тіло, query, middleware, вкладена група, контракт, WS), і [`routes-doc-contract.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/routes-doc-contract.spec.ts) перевіряє, що відповідь збігається з нею. Зовнішній клієнт тримає копію того самого файлу.

**Версія.** `version` підвищується лише при несумісній зміні: поле прибрано, перейменовано або змінило тип. Нове необов'язкове поле версію не змінює. Зміна формату — це зміна фікстури (`UPDATE_ROUTES_DOC_FIXTURE=1 pnpm --filter backend exec vitest run routes-doc-contract`) і її копії в клієнті.

### Робочий процес

1. З кореня виконайте `make dev-doc-routes` (`pnpm dev:doc-routes`): лише backend з `DOC_PAGE=true`. `APP_ENV` береться з `packages/backend/.env` (`local` у шаблоні).
2. Запустіть [API Playground](/playground/) з його репозиторію ([Blazheiko/api-playground](https://github.com/Blazheiko/api-playground)): він проксіює `/<prefix>` на бекенд через свій Vite dev server, завантажує `/<prefix>/doc/routes` і дозволяє вручну викликати HTTP- та WS-маршрути. Для `POST` з playground додайте його origin `http://localhost:5174` у `CSRF_ALLOWED_ORIGINS` (команда — на сторінці [API Playground](/playground/#запуск-ядра-для-playground)).

::: tip Оновлення наявної копії
`make env` наявних значень у `packages/backend/.env` не змінює (лише додає ключі черги, яких бракує), а старий шаблон містив `DOC_PAGE=true`. Поставте там `DOC_PAGE=false` (або приберіть рядок), інакше звичайний `make dev` теж відкриє карту маршрутів — про це попередить лог на старті.
:::

**OpenAPI.** `make openapi` (`pnpm --filter backend openapi`) пише документ OpenAPI 3.1, побудований з тієї самої карти маршрутів: див. [OpenAPI](/backend/openapi). Він не замінює `/doc/routes`: OpenAPI не описує WS-маршрути.
