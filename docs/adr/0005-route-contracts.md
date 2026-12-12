# ADR 0005: контракти маршрутів у `shared` — один опис для бекенду й фронтенду

- **Статус:** прийнято 2026-11-11 (рішення власника Д6 плану code review 2026-11-10); пілот — feat-168.
- **Дата запису:** 2026-11-11.
- **Джерело:** [`docs/plan/archive/code-review-2026-11-10-report.md`](https://github.com/Blazheiko/vibe-template/blob/history-2026-12/docs/plan/archive/code-review-2026-11-10-report.md), розділ «Рекомендація: автоматична перевірка відповідності API»; план — [`code-review-2026-11-10-plan.md`](https://github.com/Blazheiko/vibe-template/blob/history-2026-12/docs/plan/archive/code-review-2026-11-10-plan.md), фічі C0–C6.

## Контекст

Бекенд зв'язаний зі схемами: `defineRoute` бере `validator` і `ResponseSchema` із `shared`, відповідь перевіряється під час виконання. Фронтенд бере з `shared` лише типи, а шлях, метод і тип відповіді з'єднує вручну:

```ts
baseApi.http<PushSubscriptionResponse[]>('GET', apiPath('push-subscriptions'))
```

Ніщо не перевіряє, що цей тип належить цьому маршруту. Наслідок уже був: локальний `PushSubscriptionResponse` у `frontend/src/utils/api.ts` не відповідав реальній відповіді, і стор працював лише через приведення до `Record<string, unknown>`.

Перша редакція рекомендації пропонувала передавати фронтенду об'єкт контракту разом зі схемами. Це суперечило вимозі не тягнути схеми в бандл: runtime-імпорт такого об'єкта приводить у збірку `shared/schemas`, `shared/responses` і ArkType.

## Рішення

### 1. Межа пакетів: у браузері — метод, шлях і типи

Контракт під час виконання — це `{ method, path }`. Типи тіла, query й відповіді — параметри типу; схеми, з яких вони беруться, імпортуються через `import type`, тож у згенерованому JS контракту немає жодного імпорту схеми.

```ts
// packages/shared/src/contracts/push-subscriptions.ts
import type { CreateSubscriptionInputSchema } from '../schemas/push-subscription/create-subscription.js'
import type { CreateSubscriptionResponse } from '../responses/push-subscription-controller.js'
import { contract } from './core.js'

export const pushSubscriptionContracts = {
    create: contract<
        typeof CreateSubscriptionInputSchema.inferIn,
        undefined,
        CreateSubscriptionResponse
    >()('post', '/push-subscriptions'),
    remove: contract<undefined, undefined, DeleteSubscriptionResponse>()(
        'delete',
        '/push-subscriptions/:subscriptionId',
    ),
}
```

Сервер прив'язує схеми до контракту сам, у таблиці маршрутів (рішення 4). Контракти — окремий subpath `shared/contracts`.

**Як це перевіряється.** На графі модулів production-збірки фронтенду, а не за розміром бандла чи пошуком назв у мінімізованому коді:

```sh
pnpm --filter shared build
pnpm --filter frontend check:bundle-graph
# check-bundle-graph: 492 modules, no schema and no validator library.
```

[`packages/frontend/scripts/check-bundle-graph.mjs`](../../packages/frontend/scripts/check-bundle-graph.mjs) збирає застосунок через Vite без запису на диск, бере список модулів, які Rollup справді включив (`getModuleIds`), і падає, якщо серед них є `@arktype/*`, `arktype`, `shared/dist/schemas/` або `shared/dist/responses/`. Негативний контроль (2026-11-11): один рядок `import { LoginInputSchema } from 'shared/schemas'` у `utils/api.ts` — перевірка завершується з кодом 1 і називає модулі ArkType. Команда входить у пілот (C1.7) і в CI.

### 2. Вхідний і вихідний тип схеми

Схема може розбирати й доповнювати дані (`string.integer.parse`, `.default()`), тому те, що надсилає клієнт, і те, що отримує обробник, — різні типи.

- **Тіло.** Тип контракту — `typeof Schema.inferIn` (вхід схеми). Обробник отримує `Schema.infer` (вихід), як і раніше.
- **Query.** Вхід query-схеми — рядки (`limit?: string`), а клієнтові зручно передати число. Тому query контракту описано явним типом того, що клієнт може надіслати (`*QueryInput` у `shared/schemas/query`: число або числовий рядок, дата рядком). Серіалізація перетворює значення на рядки; сервер перевіряє, що **ключі** схеми й контракту збігаються. _Оновлено 2026-11-12 (feat-183):_ `*QueryInput` виводяться зі схеми типом `QueryInputOf`, і реєстр порівнює весь тип, а не лише ключі.
- **Відповідь.** Тип контракту — тип відповіді з `shared/responses` (`typeof Schema.infer`, для частини маршрутів з `WithCanonicalError`). Порівнюються лише успішні гілки: гілка помилки в усіх маршрутів спільна, а клієнтський тип навмисно звужує її `details`.

### 3. Форма виклику: поверх наявного транспорту

```ts
// packages/frontend/src/utils/api-client.ts
callApi(pushSubscriptionContracts.remove, { params: { subscriptionId } })
callApi(adminContracts.users, { query: { limit: 100, cursor } })
callApi(authContracts.login, { body }, { csrfRecovery: 'public' })
callApi(pushSubscriptionContracts.list)
```

- Перший аргумент — контракт; другий — `{ params, query, body }` лише з тими частинами, які контракт має (обов'язковий, якщо обов'язкова хоч одна); третій — опції транспорту (`HttpOptions`: `signal`, `csrfRecovery`, `sessionAfter`), які передаються без змін.
- `callApi` викликає `baseApi.http` з [`base-api.ts`](../../packages/frontend/src/utils/base-api.ts). CSRF-токен, шлюз сесії, перевірка зміни акаунта й один повтор після `token_mismatch` лишаються там, де були. Клієнт їх не дублює і не обходить; його тести викликають саме `callApi` на справжньому транспорті, бо тести транспорту лишилися б зеленими, якби обгортка загубила опцію.
- **Multipart і переходи — види контракту (feat-177).** `kind` контракту: `json` (типовий), `multipart` (тіло — `{ fields, files }`, `callApi` збирає `FormData` і шле через `baseApi.upload` з тими самими CSRF і шлюзом сесії; сервер звіряє схему полів і приймає лише multipart) або `navigation` (GET, який браузер відкриває сам: редірект чи файл; `callApi` його не приймає, адресу будує `contractUrl`). Під час виконання `kind` — ще одне поле контракту поруч із `method` і `path`; схем у бандлі, як і раніше, немає. `shared` не оголошує DOM, тож файл у контракті — структурний `FileLike` (`size`, `type`), яким є `Blob` і `File`.

### 4. Серверні політики — поза контрактом

```ts
// packages/backend/src/app/routes/http-routes.ts
defineRoute({
    contract: pushSubscriptionContracts.create,
    handler: PushSubscriptionController.createSubscription.bind(PushSubscriptionController),
    middlewares: ['auth_guard'],
})
```

Схеми — у реєстрі (рішення 6).

- `defineRoute` (з `app/routes/contract-schemas/index.ts`) — єдиний спосіб оголосити маршрут застосунку (feat-170). Метод і шлях беруться з контракту; `url` і `method` у маршруті не повторюються. Під час міграції це була окрема функція `defineContractRoute`, бо перевантаження старого `defineRoute` ламало виведення типів; старий хелпер без контракту тепер `defineRawRoute` (`vendor/routing/define-raw-route.ts`) і лишився лише для тестів HTTP-машинерії: ESLint забороняє його імпорт поза тестами, а `route-contracts.spec.ts` падає, якщо маршрут таблиці не має контракту, запису реєстру чи схеми тіла для post/put/patch.
- Схеми записано в реєстрі (рішення 6) і звіряються з типами контракту компілятором: вхід схеми тіла дорівнює типу тіла; `QueryInputOf` query-схеми дорівнює query контракту (до feat-183 — лише ключі); успішні гілки схеми відповіді дорівнюють типу відповіді. Схема іншого маршруту, пропущена схема або зайва схема — помилка `pnpm typecheck` з назвою причини (`__contractMismatch`).
- Middleware, guards, ліміти запитів, `allowedContentTypes`, `maxBodySize`, групи маршрутів лишаються конфігурацією бекенду. Контракт про них нічого не каже, і клієнт про них не знає.
- Маршрут лишається у своїй групі (вона дає middleware і ліміти). Роутер на старті перевіряє, що шлях контракту починається з префікса групи: контракт `/admin/users` у групі `auth` зупиняє запуск.

### 5. Побудова URL

Крім типів потрібне фактичне кодування, тому в `shared/contracts` є `buildPath`, `buildQuery`, `buildUrl`:

- кожен `:name` замінюється на `encodeURIComponent(value)`: значення зі `/` чи `?` лишається одним сегментом; відсутнє значення — виняток (помилка програміста, а не запит на інший маршрут);
- query: `undefined`, `null` і порожній рядок пропускаються, масив повторює ключ, порядок ключів зберігається, значення кодуються;
- імена параметрів шляху виводяться з рядка шляху типом (`PathParams<'/x/:id'>` → `{ id: string }`), тож `params` з іншою назвою не компілюється.

### 6. Реєстр схем (feat-172, 2026-11-11)

```ts
// packages/backend/src/app/routes/contract-schemas/push-subscriptions.ts
export const pushSubscriptionSchemas = contractSchemas(pushSubscriptionContracts, {
    create: {
        body: CreateSubscriptionInputSchema,
        response: ResponseSchemas.CreateSubscriptionResponseSchema,
    },
    // …кожен контракт групи
})
```

- **Де живе — у бекенді** (`app/routes/contract-schemas/`, машинерія — `app/routing/contract-registry.ts`), а не в серверному subpath `shared`. Причини: (1) прив'язка схем до маршруту — справа сервера (обгортка `defaultValidator`, політика зайвих ключів query) і нікому, крім бекенду, не потрібна; (2) playground отримує схеми з серіалізованих маршрутів `/doc/routes`, а не з `shared`; (3) поза `shared` реєстр неможливо випадково імпортувати у фронтенд.
- **Ключ — `<метод> <шлях>` контракту.** Маршрут вказує лише `contract`; і тип, і запис під час виконання знаходяться за цим ключем. Два контракти з однаковим методом і шляхом були б помилкою й без реєстру.
- **Повнота групи — у компіляторі.** `contractSchemas(group, entries)` вимагає запис для кожного контракту групи; перевірки запису ті самі, що в пілоті були на полях маршруту. Контракт без запису в маршруті — помилка компіляції, а на старті сервер не запускається.
- Серіалізація маршрутів для playground не змінилася (порівняно побайтно на 12 маршрутах пілота).

## Перевірка прототипом (2026-11-11)

Три маршрути пілота: група `push-subscriptions` (10 маршрутів, є тіло й параметри шляху), `GET /admin/users` (query з розбором і значеннями за замовчуванням), `POST /auth/login` (публічний маршрут з `csrfRecovery: 'public'`).

- `pnpm typecheck` чистий; бекенд після переведення 12 маршрутів: unit 2612, PG 288 — без змін у поведінці.
- Перевірка звірки знайшла справжню розбіжність: `AdminUserListResponse` звужує гілку помилки (`WithCanonicalError`), тому порівняння відповіді зведено до успішних гілок (рішення 2).
- Негативні перевірки типів (`@ts-expect-error`, компілюються разом зі специфікаціями):
    - клієнт: пропущене тіло; зайве поле; поле не того типу; пропущений або інакше названий параметр шляху; тіло для маршруту без тіла; невідомий ключ query; поле, якого немає у відповіді;
    - сервер: схема тіла іншого маршруту; пропущена схема тіла або query; схема тіла для маршруту без тіла; схема відповіді іншого маршруту; інші ключі query чи інший тип значення query; обробник, що повертає не той тип.
- Клієнт на справжньому транспорті (12 тестів): `signal` доходить до `fetch` і скасування завершує виклик; `csrfRecovery: 'public'` і типове `'protected'`; один повтор після `token_mismatch`; зміна акаунта — без повтору, перезавантаження; `sessionAfter: 'anonymous'`.

## Розглянуті альтернативи

- **Об'єкт контракту зі схемами у фронтенді.** Відхилено: тягне ArkType і всі схеми в бандл; видалення збирачем не гарантоване.
- **OpenAPI + генерація клієнта.** Другий формат поруч з ArkType і крок генерації, який треба тримати свіжим. Має сенс лише за появи зовнішніх споживачів API.
- **Перевірка відповідей на фронтенді під час виконання.** Дублює те, що бекенд уже робить, і потребує схем у бандлі. Максимум — в e2e.
- **Лише e2e-тести.** Ловлять розбіжність тільки на покритих сценаріях і пізно.
- **Перевантаження `defineRoute({ contract })`.** Відхилено на прототипі: `Parameters<typeof defineRoute>` у наявних тестах почав виводитися з іншої сигнатури. Окрема функція простіша в типах, і маршрути з контрактом легко знайти.

## Цільовий стан (рішення C1.R, 2026-11-11; досягнуто в feat-170)

Власник прийняв пілот і перенесення решти маршрутів (C4) з такою кінцевою точкою. Усі три пункти
виконано: C7 (#522), C4.1–C4.5 (#524–#532), C8 (#534), C5b (feat-170).

1. **Контракт — єдиний спосіб оголосити маршрут.** Коли старих маршрутів не лишиться (C5b),
   `defineRoute` без контракту видаляється, а `defineContractRoute` стає `defineRoute`.
   Співіснування двох функцій — тимчасовий стан міграції.
2. **Схеми — в одному реєстрі за контрактом.** Замість того щоб вказувати `validator`,
   `queryValidator` і `ResponseSchema` поруч із контрактом у таблиці маршрутів, сервер бере їх із
   реєстру `контракт → схеми` (C7, до перенесення груп, щоб не переписувати маршрути двічі).
   Звірка зі типами контракту переходить на записи реєстру. Схеми, як і раніше, лишаються поза
   бандлом фронтенду.
3. **Multipart і не-JSON — у контракті.** Контракт описує тіло multipart і відповіді-редірект та
   файл (C8); виняток «multipart поза контрактом» з рішення 3 знімається, і поза клієнтом не
   лишається прямих викликів транспорту.

Порядок фіч і розбиття на групи — у плані, розділ «C7, C4, C8, C5b, C6».

## Наслідки

- Розбіжність між клієнтом і сервером у методі, шляху, тілі, параметрах чи формі відповіді стає помилкою `pnpm typecheck`.
- Типи гарантують форму даних, а не поведінку: логічні дефекти (наприклад, загублений `?redirect=`) вони не ловлять.
- Нова фіча бекенду додає контракт у `shared/contracts`; сторінки `documentation/backend/` про маршрути й додавання фічі оновлюються в пілоті.
- Усі HTTP-маршрути оголошено через контракти, усі виклики фронтенду йдуть через `callApi` / `contractUrl`. Прямий `baseApi.http` / `baseApi.upload` поза `utils/api-client.ts` — помилка `pnpm lint`, маршрут без контракту — падіння `route-contracts.spec.ts`. Перший прогін цього тесту знайшов `POST /auth/oauth/email/resend` без схеми тіла: тепер у нього схема порожньої форми, як в інших POST без даних.
- WebSocket (запити, відповіді, broadcast-події, кореляція) — окремий дизайн (C6).

## Доповнення 2026-11-12 (feat-186)

Рев'ю `main` 4b65696 знайшло п'ять прогалин у захисті від дрейфу. Їх закрито так:

1. Оновлення сесії в `base-api.ts` бере шлях і метод з `mainContracts.init`, а не з рядка. Прямий `fetch` лишається, бо на це оновлення чекає `callApi`.
2. `callApi` і `contractUrl` вимагають query, коли в ньому є обов'язковий ключ.
3. На сервері параметри шляху типізовано з контракту: `HttpContext<Payload, Query, ParamsOf<C>>`, `defineRoute` передає `PathParams` контракту.
4. Реєстр відмовляє дублікату `<метод> <шлях>` всередині групи (`contractSchemas`) і між групами (`mergeContractSchemas`). Тест повноти звіряє списки, а не `Set`.
5. ESLint не дає взяти default-експорт `base-api` під іншим ім'ям, через `import()` чи `import *`, а також викликати `fetch` поза транспортом і service worker'ом.

## Доповнення 2026-12-07 (feat-365): схеми біля маршруту, пілот

План `docs/plan/template-simplification-plan.md`, Ф2, кроки 1–2, на групі `notifications`
(6 маршрутів: query, тіло, параметр шляху).

```ts
// packages/backend/src/app/features/notifications/routes.ts (feat-368; у пілоті — app/routes/http/)
export const notificationRoutes = authenticatedGroup({
    group: [
        defineAuthenticatedRoute({
            contract: notificationContracts.readAll,
            schemas: {
                body: ReadAllNotificationsInputSchema,
                response: ReadAllNotificationsResponseSchema,
            },
            handler: fromResult(NotificationController.readAll), // (context, userId) => AppResult<…>
        }),
        // …
    ],
    middlewares: ['session_web', 'csrf_guard'], // auth_guard група додає сама
    prefix: 'notifications',
})
```

- **Схеми — у виклику маршруту** (`app/routing/contract-route.ts`: `defineRoute`,
  `defineAuthenticatedRoute`). Звірка з типами контракту та сама, що для запису реєстру
  (`EntryCheck`); тип `body`/`query` у хендлері — вихід схеми. Окремий `bindContract` і
  server-only subpath `shared` не знадобилися: зв'язаний контракт ніде не використовується
  повторно (відкрите рішення 1 плану — на користь локального зв'язування).
- **Зв'язування універсальне.** Хендлер повертає те, що приймає схема відповіді, для будь-якого
  контракту (`/ready` з `ok | unavailable`, редірект OAuth), тож групи переносяться без змін
  клієнтських контрактів.
- **`AppResult` — окремим адаптером.** `fromResult(handler)` для маршрутів, чия успішна
  відповідь має `status: 'success'`: помилка стає канонічною відповіддю (`mapControllerError`),
  значення — тілом, і `status` ставиться **після** полів значення, тож поле `status` у значенні
  його не перезапише. Для контракту без `status: 'success'` адаптер не компілюється.
- **`userId` — лише в `authenticatedGroup`.** Порядок: middleware групи (лише `session_web` /
  `csrf_guard`, явно), `auth_guard`, дозволи групи (`permissions` → `can:<дозвіл>`), middleware
  маршруту. `can:*` до автентифікації не потрапляє ні типом, ні під час виконання: анонімний
  запит отримує 401, а не 403. Обгортка хендлера сама перевіряє користувача: без нього — 401,
  хендлер не викликається, навіть коли `auth_guard` прибрано з ланцюжка (тест на справжньому
  HTTP-шляху). Маршрут такої групи — не `RouteItem`: поза `authenticatedGroup` він не
  компілюється.
- **Реєстр лишається для решти маршрутів.** `route-contracts.spec.ts`: кожен контракт
  `shared/contracts` має рівно один маршрут; маршрут має схему відповіді (і тіла для
  POST/PUT/PATCH); схеми маршруту — з одного джерела. Джерело визначає сам маршрут
  (`hasLocalSchemas`), а не порівняння об'єктів схем: маршрут, що імпортує ті самі схеми, які
  ще лежать у записі реєстру, теж названо. Немає запису без маршруту й двох маршрутів з одним
  методом і шляхом.
- **Розміщення:** група маршрутів — окремий файл, `http-routes.ts` лише збирає групи. З feat-368
  це `routes.ts` фічі в `app/features/<name>/`; решта груп переходить туди разом із фічею, по
  одній на PR, уже в новому вигляді (крок 3 Ф2 об'єднано з міграцією Ф3).
- **Хендлери без `.bind`:** контролер — об'єкт стрілкових функцій.

Що змінилося для нового маршруту:

|                                                 | реєстр                                                                                        | схеми біля маршруту                                           |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Оголошень на маршрут                            | 3: контракт, запис `contract-schemas/<група>.ts`, `defineRoute` у `http-routes.ts`            | 2: контракт, `defineRoute({ contract, schemas, handler })`    |
| Файлів бекенду на нову групу маршрутів          | 3: новий `contract-schemas/<група>.ts`, правки `contract-schemas/index.ts` і `http-routes.ts` | 2: новий `features/<name>/routes.ts`, правка `http-routes.ts` |
| `requireUserId` + `unauthorized()` у контролері | на кожен метод (6 у `notifications`)                                                          | 0                                                             |

Гарантії ті самі: межа бандла (`check-bundle-graph` червоніє на навмисному імпорті схеми у
фронтенд), звірка схем із контрактом, перевірка відповіді (`strict` — 500 на зайве поле, `log` —
поле вирізано; тест на HTTP-шляху пілоту), `layering.spec.ts` (контролери, маршрути й routing не
імпортують `database/schema`, `relations`, `db`; трансформери не імпортують сервіси й репозиторії
під час виконання).

Решта HTTP-маршрутів переходить на цей спосіб по групі на PR (Ф2, крок 3); туторіал і skill
`backend-feature` перемикаються тоді ж. WS (ADR 0006) — окремою фічею (крок 4).

## Доповнення 2026-12-08 (feat-380): `signedInRoute`

Правило «`userId` — лише в `authenticatedGroup`» має один виняток. Шість маршрутів фічі `mfa`
лишаються в групі `auth`, бо перенесення в окрему групу змінило б порядок таблиці маршрутів: другий
крок входу (публічний) і step-up (`auth/reauth*`). Маршрути step-up стоять між `logout` і
`recoveryFinish`, тож жодна окрема група на одному місці їх не вмістить. Їхні хендлери
отримують `(context, userId)` через `signedInRoute(defineAuthenticatedRoute({ … }))`
(`app/routing/contract-route.ts`).

- **Гарантії.** `auth_guard` стає першим власним middleware маршруту: ланцюжок — middleware групи,
  `auth_guard`, решта middleware маршруту, як в `authenticatedGroup`. Обгортка хендлера та сама:
  без користувача — 401, хендлер не викликається (`contract-route.spec.ts`).
- **Межа.** `signedInRoute` не бачить своєї групи, тож не може, як `authenticatedGroup` на
  старті, відмовити групі, у якої перед `auth_guard` стоїть щось, крім `session_web` /
  `csrf_guard`. Це правило перевіряє тест на всій таблиці `http-routes.ts`
  (`route-access.spec.ts`, «authentication runs first»): на будь-якому маршруті з `auth_guard`
  перед ним можуть бути лише `session_web` і `csrf_guard`. Негативний тест показує, що
  `signedInRoute` у групі з `can:*` перед автентифікацією названо.
- Нова фіча й надалі кладе захищені маршрути в `authenticatedGroup`. `signedInRoute` — лише для
  маршруту, що мусить лишитися в змішаній групі.

## Доповнення 2026-12-08 (feat-385): HTTP-реєстру схем більше немає

Крок 3 Ф2 закінчено: останні два маршрути реєстру, `ping` і `ready`, переїхали у фічу
`app/features/health/` (`routes.ts` зі схемами біля маршруту, `health-controller.ts`,
`readiness-service.ts`, `health-repository.ts`). Кожен HTTP-маршрут застосунку тепер оголошено
одним способом: `defineRoute` / `defineAuthenticatedRoute` з `app/routing/contract-route.ts`,
схеми — у `schemas` маршруту.

- **Прибрано для HTTP:** `app/routes/contract-schemas/main.ts`, `defineRoute` з
  `app/routes/contract-schemas/index.ts` і `contractRouteDefiner` з
  `app/routing/contract-registry.ts`. Маршрут HTTP-контракту з реєстру зібрати більше нічим.
  `toContractRoute` (контракт + схеми → `RouteItem`) переїхав у `contract-route.ts`, його єдиного
  користувача.
- **Лишилося для WS (до кроку 4):** `contractSchemas`, `mergeContractSchemas` і
  `contractWsRouteDefiner` у `contract-registry.ts`; `contractSchemaRegistry` і `defineWsRoute` у
  `contract-schemas/index.ts`, записи — у `contract-schemas/ws.ts`. Там само лишаються спільні типи
  (`EntryCheck`, `SchemaEntry`, `ParamsOf`, `HttpRouteList` / `WsRouteList`): `EntryCheck` звіряє
  схеми з контрактом і в `defineRoute`, і в WS-реєстрі.
- **Гарантії `route-contracts.spec.ts` ті самі:** кожен контракт `shared/contracts` має рівно один
  маршрут, жодні два маршрути (HTTP і WS) не мають однакових методу й шляху, кожен маршрут має схему
  відповіді (а з тілом — схему тіла), маршрут без контракту названо. Перевірка «схеми з одного
  джерела» тепер звучить так: кожен HTTP-маршрут називає схеми поруч із собою, і жоден HTTP-маршрут
  не має запису в реєстрі; реєстр містить лише ключі `ws <подія>` і жодного запису без маршруту;
  WS-маршрут без запису названо. Негативні тести: HTTP-маршрут, для якого в реєстр повернули запис
  з тими самими об'єктами схем; маршрут контракту без схем поруч; WS-маршрут без запису; маршрут
  без схеми відповіді.
- **Типові перевірки** `define-route.spec.ts`, які йшли через реєстровий `defineRoute`, перенесено
  на `defineRoute({ contract, schemas, handler })` без послаблення (схеми іншого маршруту, пропущена
  чи зайва схема, `any`, структурна рівність, параметри шляху, контраваріантність хендлера, імена
  middleware, `queryArrays`, multipart).
- **Туторіал** ([`adding-a-feature.md`](../../documentation/en/backend/adding-a-feature.md), обидві
  локалі) і [`first-endpoint.md`](../../documentation/en/guide/first-endpoint.md) навчають форми
  фічі. Приклад `notes` — 17 файлів (9 нових, 7 правок і згенерована міграція) замість 21 за
  планом (20 рядків у таблиці туторіалу до зміни): зникли правки barrel репозиторіїв і
  трансформерів та два файли реєстру, додався `routes.ts` фічі. Ціль Ф3 (≤ 12) лишається за
  генератором і розкладкою `shared` по фічах.
- **Таблиця маршрутів** не змінилася, крім імен хендлерів `ping` і `ready` (`bound ping` → `ping`):
  дамп `routesHandler(httpRoutes)` до й після порівняно.

## Доповнення 2026-12-08 (feat-387): реєстру схем немає й для WS

Крок 4 Ф2: WS-маршрути теж називають схеми поруч із собою, `defineWsRoute({ contract, schemas,
handler })` з `app/routing/contract-route.ts` у `ws-routes.ts` фічі ([ADR 0006, доповнення
2026-12-08](./0006-websocket-contracts.md)). Глобального реєстру схем у застосунку більше немає:
`app/routes/contract-schemas/` і реєстрові частини `contract-registry.ts` (`contractSchemas`,
`mergeContractSchemas`, `contractWsRouteDefiner`) видалено, а сам файл перейменовано на
[`vendor/routing/contract-types.ts`](../../packages/backend/src/vendor/routing/contract-types.ts): там лишилися
спільні типи (`EntryCheck`, `SchemaEntry`, `ParamsOf`, `HttpRouteList` / `WsRouteList`, `RouteSettings`).
`route-contracts.spec.ts` перевіряє схеми поруч для HTTP і WS однаково.

## Доповнення 2026-12-08 (feat-388): папка фічі в `shared`, туторіал ≤ 12 файлів

Ціль Ф3 «приклад `notes` — ≤ 12 файлів» не досягалася формулюванням: 17 файлів туторіалу після
feat-385 включали три правки index у `shared`, три окремі файли схем і контракту та правку
`frontend/src/utils/api.ts`. Рішення — розкладка `shared` по фічах, яку план Ф3 і передбачав
(«клієнтський дескриптор і wire-типи фічі лежать у `shared/src/features/<name>/`»).

- **Розкладка.** Нова фіча тримає в `packages/shared/src/features/<name>/` два файли:
  `contract.ts` — клієнтський дескриптор (рішення 1: під час виконання `{ method, path }`; єдиний
  імпорт значення — `contract` з `../../contracts/core.js`, схеми — `import type` з `./schemas.js`)
  і `schemas.ts` — схеми запитів і відповідей з їхніми типами. Імпорт — за шляхом,
  `shared/features/<name>/contract` і `shared/features/<name>/schemas`, через два шаблони `exports`
  у [`packages/shared/package.json`](../../packages/shared/package.json) (`./features/*/contract`,
  `./features/*/schemas`, з умовою `shared-source`). Index, куди треба дописати рядок, немає.
- **Чому два файли, а не один.** Контракт браузер імпортує як значення. Модуль зі схемами на
  верхньому рівні викликає ArkType, і граф модулів production-збірки містить ArkType, навіть коли
  схема не використовується: тож схеми й дескриптор в одному модулі порушили б рішення 1.
- **Чому не схеми на бекенді** (варіант плану «runtime-схеми біля маршрутів фічі»): wire-типи
  виводяться зі схем (`typeof X.infer`, `inferIn`), а `shared` не імпортує бекенд, тож тип тіла й
  відповіді довелося б писати вдруге й звіряти з схемою. Server-only subpath теж не знадобився: межу
  тримає поділ на два файли, а перевіряє — граф бандла.
- **Перевірки.** `check-bundle-graph` має правило для `shared/dist/features/*/schemas.js`.
  Негативний контроль (2026-12-08, у тимчасовій копії з фічею `notes`): імпорт значення
  `CreateNoteInputSchema` у `utils/api.ts` → код 1, названо `features/notes/schemas.js`, 113
  модулів ArkType і `responses/error-response.js`; без нього — зелено (851 модуль), хоча
  `utils/api.ts` імпортує `noteContracts`. `route-contracts.spec.ts` знаходить
  `shared/src/features/*/contract.ts` сам (index контрактів немає) і так само вимагає рівно один
  маршрут на контракт; негативний контроль: `notes` без рядка в `http-routes.ts` → `unrouted:
get /notes, post /notes`; саме виявлення папок перевірено на тимчасовій фікстурі, бо в
  закоміченому дереві папок фіч у `shared` ще немає. Тести `shared`
  ([`test/feature-folders.js`](../../packages/shared/test/feature-folders.js)): функція перевірки
  контракту на рядкових прикладах відхиляє будь-яке завантаження під час виконання, крім
  `../../contracts/core.js` (`import … from`, `export … from`, `export *`, голий `import '…'`;
  `import type` / `export type` не рахуються), і її ж застосовано до кожного зібраного
  `dist/features/*/contract.js` (поки їх немає, ця частина нічого не перевіряє — межу на реальній
  збірці тримає граф бандла); шаблонів `exports` рівно два; папку без `contract.ts` названо
  (фікстура).
- **Генератор** (`scripts/gen-resource.mjs`) пише ту саму розкладку: 13 нових файлів і міграція,
  правки лише `schema.ts`, `ids.ts`, `http-routes.ts` (було 14 файлів і 6 правок, зокрема три index
  `shared`); `--remove` видаляє обидві папки фічі. Відповідь з одним записом — одна схема
  `<One>ResponseSchema` для get, create і update замість трьох псевдонімів. Перевірку зайнятих імен
  виправлено: назва в коментарі (приклад `NoteId` у `database/ids.ts`) більше не блокує
  `pnpm gen:resource notes` (коментарі відкидає сканер, що зберігає рядки: `'a//b'` — текст).
  `--remove` прибирає й порожню `shared/src/features/`.
- **Туторіал** ([`adding-a-feature.md`](../../documentation/en/backend/adding-a-feature.md), обидві
  локалі) відкривається швидким шляхом `pnpm gen:resource notes`; його код — вихід генератора для
  `notes`, скорочений до list і create (ті самі імена файлів, ідентифікатори й wire-форма:
  `items`/`item`, `createdAt`, `updatedAt`). `first-endpoint` (`hello`) переведено на ту саму
  розкладку.
- **Кількість.** `notes` руками — **12 файлів**: 8 нових (`shared/src/features/notes/schemas.ts`,
  `contract.ts`; `app/features/notes/note-repository.ts`, `note-transformer.ts`, `note-service.ts`,
  `note-controller.ts`, `routes.ts`, `note-service.spec.ts`), 3 правки (`database/schema.ts`,
  `database/ids.ts`, `app/routes/http-routes.ts`) і згенерована міграція. Було 17: −3 правки index
  `shared`, −1 файл (вхідні й вихідні схеми в одному `schemas.ts`), −1 правка
  `frontend/src/utils/api.ts`, яку туторіал більше не рахує: це код інтерфейсу, генератор його не
  пише, і сторінка так і каже. Разом із ним — 13. Рішення власника (2026-12-08): лік — 12, виклик
  фронтенду не рахується, **ціль Ф3 «≤ 12» досягнуто**.
- **Наявні фічі** (`notifications`, `push-subscriptions`, …) лишаються в `shared/src/contracts/`,
  `schemas/`, `responses/`: масової міграції немає, обидві розкладки перевіряються тими самими
  тестами.

## Примітка 2026-12-11 (feat-425): playground — окремий репозиторій

`packages/api-playground` винесено в [Blazheiko/api-playground](https://github.com/Blazheiko/api-playground). Він, як і
раніше, бере схеми з `/doc/routes` (тепер — версіонований формат v1, `documentation/backend/routing.md`), а не з
`shared`. Рішення цього ADR не змінюються.
