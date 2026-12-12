# ADR 0006: контракти WebSocket — запити, відповіді, broadcast-події, кореляція

- **Статус:** прийнято 2026-11-11 (feat-171, C6 плану code review 2026-11-10): власник обрав рекомендовані варіанти Д-WS1…Д-WS3. Реалізовано 2026-11-12: `feat-180` (#548), `feat-181` (#550), `feat-182` (#552). Схеми біля маршруту замість реєстру — feat-387 (доповнення 2026-12-08). Під час W2 знайдено й виправлено помилку з часів пілоту ADR 0005: playground подвоював префікс групи в адресі маршруту з контрактом (`/api/admin/admin/…`).
- **Продовжує:** [ADR 0005](./0005-route-contracts.md) (контракти HTTP-маршрутів, цільовий стан досягнуто в feat-170).
- **Task list:** [`docs/plan/archive/ws-contracts-tasks.md`](https://github.com/Blazheiko/vibe-template/blob/history-2026-12/docs/plan/archive/ws-contracts-tasks.md).

## Контекст

HTTP-маршрути після ADR 0005 оголошено лише через контракти: метод, шлях і типи — у `shared/contracts`, схеми — у серверному реєстрі, фронтенд викликає `callApi`. WebSocket лишився в стані «до контрактів». Стан на `main` після feat-170:

**Запити.** Чотири WS-маршрути в [`ws-routes.ts`](../../packages/backend/src/app/http/ws-routes.ts) (`admin/subscribe_online_users`, `admin/unsubscribe_online_users`, `support/support_open_chat`, `support/support_chat`) оголошено через `defineWsRoute({ url, validator, ResponseSchema, handler })` — схеми в маршруті, як колись у HTTP. Фронтенд викликає їх рядком: `websocketApi('support/support_chat', { … })` у `SupportView.vue` і `AdminLayout.vue`. Тип payload не перевіряється, відповідь — `WebsocketMessage` з `payload: unknown`. Перейменування маршруту на бекенді компілятор не помітить.

**Кореляція.** Клієнт ([`useWebSocketConnection.ts`](../../packages/frontend/src/composables/useWebSocketConnection.ts), `websocketApi`) тримає очікування відповіді за **назвою події**: `apiResolve[event]`. Відповідь повторює `event` і `timestamp` запиту ([протокол](../../documentation/backend/websocket.md#протокол-повідомлень)). Наслідки:

- одночасно може бути лише **один** запит на подію — другий відхиляється з `Request already in progress`;
- `timestamp` повертається, але для зіставлення не використовується; два запити з однаковою подією й мілісекундою не розрізнити;
- чат підтримки обходить це власним `clientMessageId` у payload і в broadcast-подіях.

**Broadcast-події.** Тут контракт уже є наполовину. `BroadcastEventSchemas` ([`broadcast-events.ts`](../../packages/shared/src/schemas/ws/broadcast-events.ts)) — реєстр подія → схема payload; бекенд перевіряє кожну подію перед надсиланням, а `BroadcastMessage` не дає `tsc` пропустити чужий payload. На фронтенді — ручні guard'и ([`ws-payload-guards.ts`](../../packages/frontend/src/utils/ws-payload-guards.ts), без ArkType у бандлі) і тест паритету guard ↔ схема. Але:

- [`useBroadcastHandler.ts`](../../packages/frontend/src/composables/useBroadcastHandler.ts) — мапа `Partial<Record<string, handler>>`: подію без обробника компілятор не покаже, назва події — рядок;
- кожен обробник вручну перекладає payload в подію event bus ([`event-bus.ts`](../../packages/frontend/src/utils/event-bus.ts)), тобто тип описано вдруге;
- тип payload на клієнті береться з guard'а, а не з контракту.

**Службові повідомлення.** Сервер надсилає дві службові події: `service:connection_established` і `service:error` ([`ws-handlers.ts`](../../packages/backend/src/vendor/utils/network/ws-handlers.ts)). Heartbeat — не подія, а сирий текст `ping` → `pong`. Клієнт розпізнає `service:*` через `classifyWsMessage` у `shared/ws-client`, але має ще обробники `pong` і `connection_closed`, яких сервер не надсилає (мертвий код).

**Playground** (`api-playground`, `src/composables/useWebSocketConnection.ts`) має власний WS-клієнт з тим самим протоколом і тією самою кореляцією за подією.

> Примітка (2026-12-11, feat-425): playground винесено в окремий репозиторій [Blazheiko/api-playground](https://github.com/Blazheiko/api-playground); він тримає копію `shared/ws-client`, а зміну протоколу туди переносять вручну. Рішення цього ADR не змінюються.

## Рішення

### 1. Контракт WS-запиту — той самий тип, інший `kind`

```ts
// packages/shared/src/contracts/ws/support.ts
import type { SupportChatInputSchema } from '../../schemas/support/support-chat.js'
import type { SupportChatResponse } from '../../responses/support-controller.js'
import { wsContract } from '../core.js'

export const supportWsContracts = {
    chat: wsContract<typeof SupportChatInputSchema.inferIn, SupportChatResponse>()(
        'support/support_chat',
    ),
} as const
```

- `wsContract<Payload, Response>()(event)` — `RouteContract` з `kind: 'ws'`, методом `ws` і шляхом-подією (без `API_PATH_PREFIX`, як HTTP-шлях). Під час виконання — `{ kind, method, path }`, схем у бандлі немає (перевіряє `check:bundle-graph`).
- Схеми — у тому самому серверному реєстрі `app/http/contract-schemas/` (`contractSchemas(supportWsContracts, { chat: { body, response } })`): ключ `ws <event>` не перетинається з HTTP. Перевірки запису (вхід схеми = тип payload, успішні гілки відповіді = тип відповіді) — ті самі.
- Бекенд: `defineWsRoute({ contract, handler, middlewares?, rateLimit? })`. Маршрут без контракту в `ws-routes.ts` ловить розширений `route-contracts.spec.ts`; `defineRawWsRoute` лишається тестам, як `defineRawRoute`.
- Фронтенд: `callWs(contract, payload, options?)` у `utils/ws-client.ts` повертає `Promise<WsReply<ResponseOf<C>>>`; рядковий `websocketApi(route, …)` поза клієнтом забороняє ESLint (як `baseApi.http`).

### 2. Кореляція — `id` запиту, а не назва події (Д-WS1)

Конверт запиту отримує поле `id` (рядок, ≤ 64 символи), відповідь його повторює:

```json
{ "event": "api/support/support_chat", "id": "k3f9…", "timestamp": 1760000000000, "payload": { … } }
{ "event": "api/support/support_chat", "id": "k3f9…", "timestamp": 1760000000000, "status": "200", "error": null, "data": { … } }
```

- Клієнт тримає очікування за `id` (генератор як `newClientMessageId` у `utils/support-send.ts`: `crypto.randomUUID()` з запасним варіантом), тож кілька запитів однієї події можуть летіти одночасно; `Request already in progress` зникає.
- Сервер `id` не тлумачить, лише повертає; `WsMessageSchema` ([`ws-message-validator.ts`](../../packages/backend/src/vendor/validation/ws-message-validator.ts)) приймає його як необов'язковий рядок з обмеженням довжини. Без `id` відповідь будується як зараз — для ручних повідомлень у playground.
- Таймаут і `WsDeliveryUnknownError` («доставка невідома») лишаються: таймаут означає, що результат невідомий, а не що запит не виконано.
- `clientMessageId` чату підтримки лишається: він зв'язує **broadcast-події** з повідомленням, а не відповідь із запитом. Об'єднувати їх не пропоную — це різні життєві цикли (відповідь на запит одна, токенів відповіді багато).
- Зворотна сумісність не потрібна (шаблон без production): обидва клієнти й сервер міняються в одному PR.

### 3. Broadcast-події — контракт типів, guard'и лишаються (Д-WS2)

```ts
// packages/shared/src/contracts/ws/broadcast.ts — лише типи
export type BroadcastContracts = {
    readonly [E in BroadcastEventName]: BroadcastPayload<E>
}
```

- Реєстр `BroadcastEventSchemas` лишається джерелом істини на бекенді (перевірка перед надсиланням не змінюється).
- Фронтенд отримує `onBroadcast(event, handler)` з типом payload із контракту і реєстр guard'ів `satisfies { [E in BroadcastEventName]: Guard<BroadcastPayload<E>> }`: нова подія без guard'а — помилка `tsc`, а не мовчазне ігнорування. Тест паритету guard ↔ схема лишається (він ловить розбіжність, яку типи не бачать: межі, формати).
- `useBroadcastHandler` перестає вручну копіювати поля в event bus: подія event bus з тим самим ім'ям отримує payload контракту як є; тип події event bus виводиться з `BroadcastContracts`.
- Перевірка на клієнті під час виконання лишається guard'ами без ArkType: payload приходить від сервера, але без перевірки фронтенд упав би на першій розбіжності версій вкладки й бекенду після деплою.

### 4. Відповідь і помилки

- Тип відповіді `callWs` — розмічений union: `{ ok: true; data: Success }` | `{ ok: false; error: WsErrorEnvelope }` (транспортна помилка: `status: 'error'`, `data: null`) | бізнес-помилка в `data` (`status: 'error'` у `CanonicalErrorResponse`). Розгалуження за `status`, як після `isSuccessfulResponse` у HTTP.
- Перевірка відповіді на сервері (`responseCheck`) не змінюється: перевіряється пряма відповідь маршруту, broadcast — окремо (рішення 3).

### 5. Службові повідомлення — поза контрактами (Д-WS3)

`service:*` — протокол транспорту з фіксованим набором (`connection_established`, `error`), а не маршрути. Їх описує тип `WsServiceMessage` у `shared/ws-client` поруч із `classifyWsMessage`; реєстру й схем не потрібно. Мертві обробники клієнта `pong` і `connection_closed` прибирає W3. Heartbeat лишається сирим текстом `ping`/`pong`: він не проходить JSON-розбір, а оновлення токена після нього має окремий бюджет (feat-149), і так має лишатися.

## Розглянуті альтернативи

- **JSON-RPC 2.0 замість власного конверта.** Дає `id` і стандартні помилки, але міняє весь протокол обох клієнтів, документацію й `ws-error-envelope` заради поля `id`. Відхилено: рішення 2 бере з нього лише кореляцію.
- **AsyncAPI-специфікація + генерація.** Як OpenAPI в ADR 0005: другий формат поруч з ArkType і крок генерації. Має сенс лише за зовнішніх споживачів WS.
- **Кореляція за `timestamp`.** Уже повертається, але мілісекунда не унікальна в межах події й не підходить як ключ; `id` прямо це виражає.
- **Схеми broadcast-подій у бандлі фронтенду.** Відхилено з тієї самої причини, що в ADR 0005: ArkType у бандлі. Guard'и + тест паритету вже працюють.
- **Окремий реєстр для WS-схем.** Відхилено: ключ `ws <event>` у спільному реєстрі достатньо відокремлює, а машинерія (`contractSchemas`, перевірки) та сама.

## Наслідки

- Перейменування WS-маршруту, інший payload чи інша відповідь — помилка `pnpm typecheck` на обох сторонах, як для HTTP.
- Кілька одночасних запитів однієї події стають можливими; поведінка чату підтримки (свій `clientMessageId`) не змінюється.
- Новий broadcast без guard'а на фронтенді не компілюється.
- Протокол змінюється (поле `id`): playground, документація `backend/websocket.md` і приклад у playground оновлюються разом.
- `baseApi.ws` у `frontend/src/utils/base-api.ts` не має викликів і зникає разом із рядковими викликами.

## Оцінка

| Фіча | Що                                                                                                                                            | Розмір |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| W1   | Кореляція за `id`: конверт, сервер повторює `id`, обидва клієнти тримають очікування за `id`, документація протоколу                          | S      |
| W2   | Контракти WS-запитів: `wsContract`, записи реєстру, `defineWsRoute({ contract })`, `callWs`, 4 маршрути, ESLint, тест покриття `ws-routes.ts` | M      |
| W3   | Broadcast: `BroadcastContracts`, вичерпний реєстр guard'ів, `onBroadcast`, event bus з типів контракту                                        | S      |

Порядок: W1 → W2 (типізований клієнт будується одразу на `id`) → W3 (незалежна від W2, але після неї, бо `useWebSocketConnection` змінюють обидві). Разом — приблизно як C7 + одна група C4.

## Рішення власника (2026-11-11)

Усі три — рекомендовані варіанти:

- **Д-WS1.** Кореляція за `id` запиту (рекомендую) чи лишити «один запит на подію» й типізувати лише payload і відповідь.
- **Д-WS2.** Broadcast: контракт типів + вичерпний реєстр guard'ів (рекомендую) чи лишити як є (схеми + тест паритету вже ловлять розбіжність payload).
- **Д-WS3.** Службові `service:*` — тип у `shared/ws-client` без реєстру (рекомендую) чи окремі контракти.

## Доповнення 2026-12-08 (feat-387): схеми біля WS-маршруту, реєстру схем більше немає

Крок 4 Ф2 [плану спрощення шаблону](../plan/template-simplification-plan.md): WS-маршрути перейшли на
ту саму модель, що й HTTP ([ADR 0005, доповнення 2026-12-07 і 2026-12-08](./0005-route-contracts.md)).
Рішення 1 вище («схеми — у тому самому серверному реєстрі») цим замінено; решта рішень без змін.

- **Форма маршруту.** `defineWsRoute({ contract, schemas: { body?, response }, handler, … })` з
  [`app/http/contract-route.ts`](../../packages/backend/src/app/http/contract-route.ts), поруч із
  `defineRoute`. Подія — з контракту, валідатор payload і схема відповіді — зі `schemas`; middleware
  (`ws_can:<дозвіл>`) і ліміти — налаштування маршруту та групи, як і раніше. `schemas` звіряє з
  контрактом той самий `EntryCheck` ([`contract-types.ts`](../../packages/backend/src/vendor/routing/contract-types.ts)):
  вхід `body` = тип payload, успішні гілки `response` = тип відповіді, `query` для WS-контракту
  заборонено, `any` з будь-якого боку не проходить. Хендлер отримує payload як вихід схеми після
  розбору і відповідає тим, що приймає схема відповіді (`NoInfer`, контраваріантно). HTTP-контракт у
  `defineWsRoute` — помилка типів і помилка на старті (`Route contract <ключ> is not a WS contract`).
- **Де живуть маршрути.** WS-маршрути фічі — у її `ws-routes.ts` з контролером поруч:
  [`features/admin/ws-routes.ts`](../../packages/backend/src/app/features/admin/ws-routes.ts) +
  `admin-ws-controller.ts` (канал `admin`), [`features/support/ws-routes.ts`](../../packages/backend/src/app/features/support/ws-routes.ts) +
  `support-ws-controller.ts` (чат підтримки; викликає `./support-service.js` напряму, а не через
  `index.ts`). [`app/http/ws-routes.ts`](../../packages/backend/src/app/http/ws-routes.ts) лише
  реєструє їх, як `http-routes.ts`. Контролери — об'єкти стрілкових функцій, без `.bind`.
- **Що лишилося на місці.** WS-інфраструктура, якою користуються кілька частин застосунку:
  `app/realtime/*` (координатор, реєстр з'єднань, автентифікація сесії, синхронізація ролей),
  `services/admin/admin-ws-channel-service.ts` (підписники каналу `admin`, відкликання, пауза — його
  викликають координатор, синхронізація ролей і presence), `services/communication/*` (presence,
  broadcast), `middlewares/ws-permission-guard.ts`, vendor-диспетчер. `app/controllers/` тепер містить
  лише `shared/`.
- **Примітка (2026-12-12).** Пункти вище описують стан на час доповнення. Після розділу backend на
  app і vendor ([план](../plan/backend-app-vendor-split.md)) `app/controllers/` і `app/services/` немає:
  контролери лежать у фічах, [`ws-permission-guard.ts`](../../packages/backend/src/app/http/ws-permission-guard.ts) —
  у `app/http/`, сервіс адмінського каналу, presence і broadcast — у
  [`app/realtime/`](../../packages/backend/src/app/realtime).
- **Прибрано:** `app/http/contract-schemas/` (`index.ts`, `ws.ts`), `contractSchemas`,
  `mergeContractSchemas`, `contractWsRouteDefiner`, `ContractKey`, `GroupSchemas` і
  `app/controllers/ws/`. `app/http/contract-registry.ts` перейменовано на `contract-types.ts`: у ньому
  лишилися тільки типи (`EntryCheck`, `SchemaEntry`, `ContractMismatch`, `SuccessOf`, `PayloadOf`,
  `QueryOutputOf`, `ParamsOf`, `HttpRouteList` / `WsRouteList`, `RouteSettings`).
- **Гарантії `route-contracts.spec.ts`:** кожен маршрут (HTTP і WS) має контракт, схеми поруч
  (`hasLocalSchemas`) і схему відповіді; кожен контракт `shared/contracts` — рівно один маршрут, і
  окремо кожен WS-контракт — рівно один WS-маршрут; жодні два маршрути не мають однакових методу й
  шляху. Негативні тести: WS-маршрут, зібраний вручну з контрактним шляхом, без схем поруч;
  WS-маршрут без схеми відповіді; WS-контракт без маршруту і з двома маршрутами (дубль події);
  маршрут `defineRawWsRoute` без контракту. Перевірки «немає запису реєстру без маршруту» і «HTTP-маршрут
  із записом у реєстрі» зникли разом із реєстром: схемам більше нема звідки взятися, крім маршруту.
- **Типові перевірки** WS у `define-route.spec.ts` перенесено на нову форму без послаблення (схема
  іншої події, пропущена чи зайва `body`, інша `response`, `query`, `any`, HTTP-контракт, відповідь
  хендлера, форма payload, контраваріантність, імена middleware) і додано: тип payload у хендлері =
  вихід схеми після розбору (`expectTypeOf`), тип відповіді, який бачить `callWs`, = тип схеми
  відповіді для реальних контрактів.
- **Шари:** `layering.spec.ts` вважає `ws-routes.ts` фічі шаром `routes` (імпортує лише контролер і
  хелпери, не репозиторії й модулі БД); `app/http/ws-routes.ts` може імпортувати з фічі лише
  `ws-routes.ts`, `http-routes.ts` — лише `routes.ts` (негативні тести для обох напрямків).
- **Приймання.** Дамп таблиці WS-маршрутів (`routesHandler(wsRoutes)`: подія, middleware, ліміти,
  схеми валідатора й відповіді, `responseCheck`) на `dev` і на гілці відрізняється лише іменами
  хендлерів (`bound chat` → `chat`). Новий `app/http/ws-routes.spec.ts` проганяє реальну таблицю
  через диспетчер: без `users.read` чи з призупиненим каналом підписка — 403 до хендлера; повідомлення
  чату без користувача — 401, нічого не допущено; payload, який схема відхиляє, — `validation_failed`
  до хендлера; зайве поле відповіді — `internal_error` у `strict` і вирізане в `log`. Межа бандла
  (`check:bundle-graph`) не змінилася: WS-контракти в `shared` ті самі, схеми лишаються в бекенді.
