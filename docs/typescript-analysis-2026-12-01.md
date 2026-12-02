# Аналіз використання TypeScript та додаткових детермінованих перевірок

- **Дата:** 2026-12-01
- **Зріз репозиторію:** `main` @ `7c56380e`
- **Ревізія:** 2026-12-02 — висновки перевірено повторними цільовими прогонами `tsc` / `vue-tsc`; виправлення зведено в розділі «Перевірка висновків», рекомендовану послідовність (розділ 3) переписано.

## Перевірка висновків (2026-12-02)

| Твердження першої версії                                    | Результат повторного прогону                                                                                                                                                                                                                                                                                  | Рішення                                                                                                                                                                                               |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `isolatedDeclarations` у `shared` — 0 помилок               | **322** (205 × TS9010, 117 × TS9013). Перший прогін ішов із `--noEmit`, де ці діагностики не видаються; з `--emitDeclarationOnly` вони з'являються. Майже всі — виведені типи схем ArkType і контрактів.                                                                                                      | Відкласти. Прапорець сам по собі не пришвидшує поточний `tsc --build` ([TS 5.5 release notes](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-5.html#isolated-declarations)). |
| 5 суворих прапорців у Vue-пакетах                           | landing **0**, api-playground **4**, frontend **23** — підтверджено. Частина діагностик frontend — межі аналізу компілятора, а не дефекти: у [`useModalDialog.ts`](../packages/frontend/src/composables/useModalDialog.ts) перед `items[0]` / `items[items.length - 1]` уже є перевірка `items.length === 0`. | Впроваджувати поетапно: landing → api-playground → frontend; почати з `noUncheckedIndexedAccess` і `noImplicitReturns`.                                                                               |
| `exactOptionalPropertyTypes` у frontend                     | **25**                                                                                                                                                                                                                                                                                                        | Окремий PR: для кожного поля вирішити, чи його треба пропускати, чи `undefined` — допустиме значення.                                                                                                 |
| `strictTemplates` у frontend                                | **243**. Окремо: `checkUnknownComponents`, `checkUnknownDirectives`, `checkUnknownEvents` — **0**; `checkUnknownProps` — **166** (зокрема `data-*` атрибути).                                                                                                                                                 | Три `checkUnknown*` з нулем — увімкнути одразу; `checkUnknownProps` / `strictTemplates` — пізніше.                                                                                                    |
| `Same` у `contract-registry.ts` замінити на `AssertEqual`   | Слабкість `Same` (`any` проходить) підтверджено. Але `AssertEqual` порівнює ідентичність, а не структуру: `{a} & {b}` ≠ `{a; b}`, різниця в `readonly` теж дає `false`, тож пряма заміна може зламати валідні маршрути.                                                                                       | Залишити структурне `Same` і явно відсікати `any` (`IsAny`); на `AssertEqual` переходити лише якщо пробний прогін по всіх маршрутах дає 0 помилок. Див. 1.3.1.                                        |
| Сумісність валідації Redis-записів з уже збереженими даними | Шаблон не має продакшену й не тримає зворотну сумісність.                                                                                                                                                                                                                                                     | Невалідний запис трактується як відсутній (fail-closed: немає сесії → 401, немає тикета → MFA спочатку). Окрема міграція не потрібна.                                                                 |

## Загальна оцінка

У проєкті вже вибудована **сильна TypeScript-інженерія**:

- **TypeScript `6.0.3`** синхронно зафіксовано між пакетами, увімкнено `strictTypeChecked` + `stylisticTypeChecked` (`typescript-eslint@^8.72.1`).
- У ~783 production-файлах (`.ts`/`.vue`) — **0 `@ts-ignore`**, **0 `@ts-nocheck`**, **0 `as any`** і лише **13 `eslint-disable`**.
- Розвинена доменна типізація: бренди [`Brand<T, Id>`](../packages/shared/src/brand/index.ts), потабличні ID у Drizzle (`$type<...>()` у [`database/ids.ts`](../packages/backend/src/database/ids.ts)), власне type-aware ESLint-правило [`local/no-brand-cast`](../scripts/eslint-rules/no-brand-cast.mjs), контракти HTTP/WS без рантайм-валідатора в браузері (ADR 0005–0007), compile-time перевірки через `AssertEqual` ([`brands/type-checks.ts`](../packages/shared/src/brands/type-checks.ts), [`query/type-checks.ts`](../packages/shared/src/schemas/query/type-checks.ts)), типізовані `RouteMeta`, `strictImportMetaEnv` та `vue-i18n`.
- **0 циклічних runtime-імпортів** у `shared`, `backend` і `frontend` на поточний момент.

### Зріз метрик у production-коді (без тестів)

| Пакет            | Prod-файлів | `@ts-ignore` / `@ts-nocheck` | `as any` | `as unknown as` | `eslint-disable` | `JSON.parse` |
| ---------------- | ----------: | ---------------------------: | -------: | --------------: | ---------------: | -----------: |
| `shared`         |         127 |                        0 / 0 |        0 |               0 |                3 |            0 |
| `backend`        |         399 |                        0 / 0 |        0 |              14 |                6 |           20 |
| `frontend`       |         187 |                        0 / 0 |        0 |               0 |                4 |            5 |
| `landing`        |          28 |                        0 / 0 |        0 |               0 |                1 |            0 |
| `api-playground` |          42 |                        0 / 0 |        0 |               1 |                2 |            4 |

---

## 1. Що можна покращити у використанні TypeScript

### 1.1. Вирівняти суворість `tsconfig` між `backend`/`shared` і Vue-пакетами (`frontend`, `landing`, `api-playground`) + `e2e`

[`tsconfig.base.json`](../tsconfig.base.json) вмикає `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noPropertyAccessFromIndexSignature`, `noImplicitReturns`, `noUnusedLocals`, `noUnusedParameters`. Натомість [`packages/frontend/tsconfig.app.json`](../packages/frontend/tsconfig.app.json), [`packages/landing/tsconfig.app.json`](../packages/landing/tsconfig.app.json) і [`packages/api-playground/tsconfig.app.json`](../packages/api-playground/tsconfig.app.json) наслідують лише `@vue/tsconfig/tsconfig.dom.json`, де цих прапорців немає (те саме стосується 6 конфігів `e2e*/tsconfig.json` у `frontend`).

Емпіричний прогін `vue-tsc --noEmit` із цими прапорцями показав низький поріг входу й реальні потенційні runtime-дефекти:

| Пакет            | Прапорці                                                                                                              | Помилок | Що виявило                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------- | --------------------------------------------------------------------------------------------------------------------- | ------: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `landing`        | `noUncheckedIndexedAccess`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, `noUnusedLocals`, `noUnusedParameters` |   **0** | Готово до ввімкнення одразу                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `api-playground` | ті самі 5                                                                                                             |   **4** | Прибирає вимушений `eslint-disable` у [`OnThisPage.vue`](../packages/api-playground/src/components/navigation/OnThisPage.vue), де `no-unnecessary-condition` помилково вважав `groups[groupKey]` завжди визначеним                                                                                                                                                                                                                                                                                                                                                                            |
| `frontend`       | ті самі 5                                                                                                             |  **23** | Потенційні `undefined` при індексації у [`useModalDialog.ts`](../packages/frontend/src/composables/useModalDialog.ts), [`notifications.ts`](../packages/frontend/src/stores/notifications.ts), [`push-device.ts`](../packages/frontend/src/utils/push-device.ts), [`useAuditLogQuery.ts`](../packages/frontend/src/composables/useAuditLogQuery.ts), `route.params.id` у [`NotificationOpenView.vue`](../packages/frontend/src/views/NotificationOpenView.vue), `TS7030` у [`App.vue`](../packages/frontend/src/App.vue) та [`service-worker.ts`](../packages/frontend/src/service-worker.ts) |
| `frontend`       | `exactOptionalPropertyTypes`                                                                                          |  **25** | Розходження `prop?: T` vs `T \| undefined`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

> **Уточнення (2026-12-02):** не всі 23 діагностики frontend — дефекти. Частина відображає межі аналізу компілятора (див. `useModalDialog.ts` у розділі «Перевірка висновків»); такі місця закривати явною гілкою, а не `!`. Першими розібрати відсутні параметри URL (`route.params.id`) і ключі query. Шість `e2e*/tsconfig.json` у `frontend` дотягнути разом із `tsconfig.app.json`.

### 1.2. Додати сучасні прапорці TS 5.5–6.0 та `vueCompilerOptions`

- **У [`tsconfig.base.json`](../tsconfig.base.json):**
    - `noFallthroughCasesInSwitch: true`, `noUncheckedSideEffectImports: true` (TS 5.6+), `allowUnreachableCode: false`, `allowUnusedLabels: false` — **0 помилок** у `shared` і `backend` уже зараз.
    - `noImplicitOverride: true` — **0 помилок** у `shared`, лише **8** у `backend` (усі — відсутній `override` на `readonly name` у підкласах `HttpError`). Дешево, можна включити в перший PR.
    - `erasableSyntaxOnly: true` (TS 5.8+, сумісність із нативним type-stripping у Node 24) — **0 помилок** у `shared`, лише **18** у `backend` (усі — parameter properties у конструкторах 7 prod- і 5 test-файлів; `enum` та runtime `namespace` уже відсутні). _Відкладено:_ backend запускається скомпільованим, практичної вигоди зараз немає.
    - ~~`isolatedDeclarations: true` у `packages/shared/tsconfig.json` — 0 помилок~~ **Виправлено:** **322 помилки** при реальній генерації декларацій (див. «Перевірка висновків»). Відкладено.
    - Прибрати надлишкові прапорці в `tsconfig.base.json`, що дублюють `strict: true` (`strictNullChecks`, `noImplicitAny`, `strictFunctionTypes`, `strictBindCallApply`, `strictPropertyInitialization`, `noImplicitThis`), і розглянути підняття `target`/`lib` для `backend` з `ES2022` до `ES2024` (проєкт вимагає Node `^24.22.2`).
- **У Vue-пакетах (`frontend`, `landing`, `api-playground`) увімкнути `vueCompilerOptions`:**
    - Встановлений `vue-tsc@3.3.14` підтримує `strictTemplates: true`, `fallthroughAttributes`, `checkUnknownProps`, `checkUnknownEvents`, `checkUnknownDirectives`, `checkUnknownComponents`. Зараз `vueCompilerOptions` не задано в жодному `tsconfig`.
    - Вмикати не одним `strictTemplates`, а поопційно: у frontend `checkUnknownComponents` / `checkUnknownDirectives` / `checkUnknownEvents` дають **0**, `checkUnknownProps` — **166**, повний `strictTemplates` — **243**.
- **Ізолювати `service-worker.ts` від `DOM`:**
    - [`service-worker.ts`](../packages/frontend/src/service-worker.ts) містить `/// <reference lib="webworker" />` усередині `tsconfig.app.json`. Через це SPA бачить глобали воркера, а SW компілюється з доступом до `window`/`document`, яких у Service Worker немає. Варто виділити `tsconfig.sw.json` (`lib: ["ES2022", "WebWorker"]`), виключити SW з `tsconfig.app.json` і підключити новий конфіг до штатного `typecheck`, щоб SW перевірявся у своєму середовищі.
- **Кореневий [`tsconfig.json`](../tsconfig.json):** у `references` відсутні `packages/landing` і `documentation`.

### 1.3. Усунути слабкі місця в доменних типах і контрактах

1. **Потенційний `any`-обхід у [`contract-registry.ts`](../packages/backend/src/app/routing/contract-registry.ts):**
    - `type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false` (рядок 34) повертає `true`, якщо будь-яка зі сторін стала `any`, і ігнорує `readonly`. ~~Варто використати [`AssertEqual`](../packages/shared/src/schemas/query/types.ts).~~ **Уточнення:** `AssertEqual` перевіряє ідентичність типів і відкидає структурно рівні (`{a} & {b}` vs `{a; b}`, `readonly`), тож пряма заміна ризикована. Рекомендовано: залишити структурне `Same` і додати явну відсічку `any` (`IsAny<A> | IsAny<B>` → `false`); перехід на `AssertEqual` — лише після пробного прогону по всіх маршрутах.
    - У `WsContractRouteInput` (рядок 253) пропущено `NoInfer<...>` на `handler` (у HTTP `ContractRouteInput` на рядку 185 він є), а HTTP `ContractRouteInput` не забороняє передати `wsContract` — потрібне явне обмеження `KindOf<C>` (не `'ws'`).
    - Закріпити все це негативними перевірками компіляції (`@ts-expect-error` у type-check-файлі): `any` у схемі, WS-контракт у HTTP-реєстрації, несумісний обробник для HTTP і WS.
2. **Неможливі стани у flat-інтерфейсах (замінити на discriminated unions):**
    - [`ApiResponse<T>`](../packages/frontend/src/utils/api-error.ts) (`{ data: T | null; error: HttpApiError | null }`) допускає 2 неможливі стани (`data: null, error: null` та `data: T, error: HttpApiError`), що змушує клієнтів перевіряти обидва поля. Перехід на discriminated union (`{ ok: true; data: T; error: null } | { ok: false; data: null; error: HttpApiError }`) і поділ `HttpApiError` (`server | local | network`) спростить усі виклики `callApi`.
    - [`MfaTicket`](../packages/backend/src/app/services/auth/mfa/mfa-ticket.ts) зберігає поля різних фаз життєвого циклу (`completionId?`, `xid?`, `plan?`, `sessionId?`, `effects?`) в одному плоскому інтерфейсі замість discriminated union за `state: 'open' | 'completing' | 'activated'`.
3. **Обхід `no-brand-cast` через `JSON.parse(...) as T`:**
    - У бекенді знайдено **14** невалідованих `JSON.parse` (прямий `any` або каст `as Foo`), зокрема [`mfa-ticket.ts`](../packages/backend/src/app/services/auth/mfa/mfa-ticket.ts) (`JSON.parse(raw) as MfaTicket`), [`redis-session-storage.ts`](../packages/backend/src/vendor/utils/session/redis-session-storage.ts) (`as SessionInfo` ×6), [`ws-session-auth.ts`](../packages/backend/src/app/websocket/ws-session-auth.ts).
    - Оскільки `MfaTicket.binding` має брендований тип `MfaBinding`, а `local/no-brand-cast` не перевіряє поля об'єктів, `JSON.parse(raw) as MfaTicket` тихо обходить ADR 0007.
    - **Рекомендація (2026-12-02):** почати з `MfaTicket` і `SessionInfo`. Розбирати JSON у `unknown`, перевіряти форму запису й повертати типізоване значення; один спільний декодер сесії для [`redis-session-storage.ts`](../packages/backend/src/vendor/utils/session/redis-session-storage.ts) і [`ws-session-auth.ts`](../packages/backend/src/app/websocket/ws-session-auth.ts). Зразок уже є в [`session-index.ts`](../packages/backend/src/vendor/utils/session/session-index.ts) (`JSON.parse(raw) as unknown`). Сам `unknown` не заважає написати `as T`, тому основну користь дає саме перевірка під час виконання. Невалідний запис трактувати як відсутній (fail-closed); зворотна сумісність із наявними записами не потрібна — шаблон без продакшену.
4. **Локальні неточності типів та гігієна:**
    - [`isValidEntityId`](../packages/shared/src/brand/index.ts) повертає `boolean` замість type predicate `value is EntityId`.
    - [`packages/frontend/src/env.d.ts`](../packages/frontend/src/env.d.ts) містить 57 рядків мертвих декларацій `SpeechRecognition` (не використовуються ніде й типізовані як обов'язкові на `Window`).
    - [`UserConnection`](../packages/backend/src/vendor/types/types.d.ts) наслідує `Record<string, unknown>` (відкриває довільні поля) і змішує `UnixMs` (`staffAccessDeadline`) з голими `number` (`timeStart`, `sessionTouchedAt`, `sessionTouchWarnedAt`); у `Cookie` поле `sameSite` типізоване як `string | undefined` замість `'Strict' | 'Lax' | 'None' | undefined`.
    - ~~У `catalog.ts` коментар `eslint-disable-next-line @typescript-eslint/no-generated-empty-object-type` вказує на неіснуюче правило.~~ **Виправлено (feat-313):** правило існує у встановленому typescript-eslint і спрацьовує на цьому рядку; директива потрібна. `linterOptions.reportUnusedDisableDirectives: 'error'` увімкнено — невикористаних директив не знайдено.
    - Тести у [`packages/shared/test/`](../packages/shared/test/) написані на plain `.js` і виключені з type-checked ESLint (`disableTypeChecked`), хоча Node 24 нативно виконує `.ts` або можна підключити `checkJs` у `tsconfig.test.json`.

### 1.4. Вирівняти type-aware ESLint-правила між пакетами

Кореневий [`eslint.config.ts`](../eslint.config.ts) вимагає `switch-exhaustiveness-check`, `consistent-type-imports`, `consistent-type-exports`, `strict-boolean-expressions`, `explicit-module-boundary-types`. У [`packages/frontend/eslint.config.ts`](../packages/frontend/eslint.config.ts), [`packages/landing/eslint.config.ts`](../packages/landing/eslint.config.ts) та [`packages/api-playground/eslint.config.ts`](../packages/api-playground/eslint.config.ts) відсутні щонайменше:

- `@typescript-eslint/switch-exhaustiveness-check` (важливо для UI-обробки `ErrorCode`, `NotificationKind`, `Role`, відповідей контрактів);
- `@typescript-eslint/consistent-type-imports` / `consistent-type-exports`;
- `local/no-brand-cast` у `landing` та `api-playground`.

---

## 2. Додаткові детерміновані перевірки на основі TypeScript

### Високий пріоритет

1. **`local/no-floating-result` (type-aware ESLint-правило для `AppResult` / `better-result`)**
    - Аналог `@typescript-eslint/no-floating-promises`, але для `Result<T, E>` (ADR 0004): забороняє `ExpressionStatement` (крім присвоєнь) і `void expr`, якщо тип виразу — `Result<_, _>` або `AppResult<_>`.
    - _Фактичний стан:_ прогін через TS TypeChecker показав **0 порушень** у `backend/src` — правило можна вмикати без рефакторингу, назавжди закривши клас тихих втрат бізнес-помилок.

2. **Розширення [`local/no-brand-cast`](../scripts/eslint-rules/no-brand-cast.mjs) на глибокі касти з `any`/`unknown`**
    - Якщо вихідний тип `expr` — `any` або `unknown`, рекурсивно перевіряти властивості цільового типу `T` на наявність `' brand'`. Легальні касти на кшталт `row as Row` залишаться дозволеними.
    - _Фактичний стан:_ прогін по всьому `backend/src` дав рівно **2 спрацювання** ([`mfa-ticket.ts:304`](../packages/backend/src/app/services/auth/mfa/mfa-ticket.ts) і [`one-time-token.ts:74`](../packages/backend/src/app/services/auth/one-time-token.ts)) — без false positives.

3. **Безпечний `JSON.parse` (`unknown` замість `any`)**
    - Глобальне звуження `JSON.parse(...): unknown` через `.d.ts` (підхід `@total-typescript/ts-reset`) або заборона прямого `JSON.parse` поза типізованим хелпером `parseJson(raw): unknown`. У парі з `no-unsafe-*` і розширеним `no-brand-cast` це детерміновано примушує валідувати кожен десеріалізований JSON із Redis/WS/localStorage.

4. **Переведення [`layering.spec.ts`](../packages/backend/src/app/layering.spec.ts) з regex на TypeScript Compiler API + перевірка відсутності циклів**
    - Зараз `layering.spec.ts` парсить `from '([^']+)'` регуляркою: не бачить динамічних `import(...)` (у [`notification-service.ts`](../packages/backend/src/app/services/notifications/notification-service.ts) він вже є), подвійних лапок, і для `controllers`/`middlewares`/`websocket` перевіряє лише `#app/repositories`, пропускаючи відносні шляхи `../../repositories/...` (аналогічно для `services -> #database/db.js`).
    - Граф модулів через `ts.createProgram` + `ts.resolveModuleName` нормалізує всі аліаси й відносні імпорти, розрізняє `import type` vs runtime-імпорти та дозволяє зафіксувати **відсутність циклічних runtime-імпортів** (`shared`, `backend`, `frontend` зараз мають **0 циклів**).

5. **TS-перевірка повноти брендування Drizzle-схеми та `RowId` (ADR 0007)**
    - Тест на базі TS Compiler API перевіряє всі `pgTable(...)` у [`packages/backend/src/database/schema.ts`](../packages/backend/src/database/schema.ts): жодна PK- або FK-колонка (`.primaryKey()` / `.references(...)`) не має базового типу `bigint` без `Brand<bigint, ...>`. (Зараз усі ID-колонки вже брендовані; голими `bigint` лишаються лише 5 числових полів — `revision`, `connectionDurationMs`, `lastUsedStep`, `signCount`).
    - Окрема перевірка, що кожен `Brand<bigint, ...>` із [`database/ids.ts`](../packages/backend/src/database/ids.ts) входить у `RowId` в [`app/domain/ids.ts`](../packages/backend/src/app/domain/ids.ts).

### Середній пріоритет

6. **Заборона подвійних кастів `as unknown as T` у prod-коді**
    - `no-restricted-syntax` (`TSAsExpression > TSAsExpression`) для `src/` без тестів. Зараз у prod-коді лише **14** місць у `backend` і **1** в `api-playground` (**0** у `frontend`/`shared`/`landing`). Кожен новий подвійний каст вимагатиме явного `eslint-disable` із поясненням.

7. **Обмеження `process.env` лише шаром конфігурації**
    - Зараз у prod-коді `backend/src` `process.env` використовується лише в **5 файлах** (`config/auth.ts`, `config/database-pool.ts`, `config/push.ts`, `scripts/mfa-keys.ts`, `vendor/utils/env/env-reader.ts`).
    - `no-restricted-properties` на `process.env` у `packages/backend/src/app/**` гарантує, що жоден сервіс/контролер не читає змінні оточення в обхід `config/` та [`env-contract.spec.ts`](../packages/backend/src/vendor/utils/env/env-contract.spec.ts).

8. **Охорона часових одиниць за межами Redis (розвиток плану Р7)**
    - Зараз `no-restricted-syntax` контролює лише TTL в `ioredis`, але в `backend/src` є 27 викликів `Date.now()` і 15 `setTimeout`/`setInterval` із голими `number`.
    - Заборона `Date.now()` у `app/` (на користь [`nowUnixMs()`](../packages/shared/src/brand/index.ts)) і type-aware перевірка аргументу затримки в `setTimeout`/`setInterval` (або типізована обгортка під `Milliseconds`) прибере плутанину `Seconds` vs `Milliseconds` vs `UnixMs`.

9. **Детермінований пошук dead code / unused exports / unused dependencies (`knip` у `make check`)**
    - `noUnusedLocals` не виявляє мертві експорти між модулями, невикористані файли, зайві залежності в `package.json` та мертві глобальні типи. `knip` підтримує pnpm workspaces, Vite, Vitest, Playwright, Vue, VitePress і Drizzle.

10. **Типізовані маршрути Vue Router + `strictTemplates` у `vue-tsc`**
    - Поєднання `vueCompilerOptions.strictTemplates: true` із типізованими маршрутами (`unplugin-vue-router` або строго типізована карта імен/параметрів на базі [`router/index.ts`](../packages/frontend/src/router/index.ts)) дасть compile-time перевірку всіх `router.push`, `<RouterLink :to="...">`, `route.params.*`, а також пропсів/подій/компонентів у `.vue`-шаблонах.

---

## 3. Рекомендована послідовність впровадження

_Переглянуто 2026-12-02 з урахуванням повторних прогонів (див. «Перевірка висновків»)._ Пріоритет: суворіша індексація у Vue і перевірка контрактів HTTP/WS дають швидкий зворотний зв'язок під час розробки; валідація Redis-записів захищає сесії та MFA під час виконання.

1. **PR 1 — базові прапорці (0–8 правок):**
    - `noFallthroughCasesInSwitch`, `noUncheckedSideEffectImports`, `allowUnreachableCode: false`, `allowUnusedLabels: false` у `tsconfig.base.json` (`shared`, `backend` — 0 помилок);
    - 5 суворих прапорців у `packages/landing/tsconfig.app.json` (0 помилок);
    - `noImplicitOverride` у `backend` (8 однотипних правок у підкласах `HttpError`);
    - `linterOptions.reportUnusedDisableDirectives: 'error'` (налаштування, а не нове правило; одразу знаходить мертвий disable у `catalog.ts`).
2. **PR 2 — реєстр HTTP/WS-контрактів:** відсічка `any` у `Same`, обмеження `KindOf<C>` для HTTP, `NoInfer` на WS-обробнику, негативні перевірки компіляції (1.3.1).
3. **PR 3 — валідація Redis-записів:** декодери `MfaTicket` і `SessionInfo` через `unknown` + перевірку форми, спільний декодер сесії для Redis-сховища та WS-автентифікації (1.3.3); разом — розширення `local/no-brand-cast` на касти з `any`/`unknown` (2 місця), щоб обхід не повертався.
4. **PR 4 — Vue, індексація:** `noUncheckedIndexedAccess` + `noImplicitReturns` спершу в `api-playground` (4), потім у `frontend` (23) разом з `e2e*/tsconfig.json`; виділення `tsconfig.sw.json` і підключення його до `typecheck`.
5. **PR 5 — шаблони Vue:** `checkUnknownComponents`, `checkUnknownDirectives`, `checkUnknownEvents` (0 помилок).
6. **Далі, окремими змінами з власною метою:**
    - `exactOptionalPropertyTypes` у `frontend` (25);
    - `local/no-floating-result` (0 порушень);
    - `checkUnknownProps` / `strictTemplates` (166 / 243) і типізовані маршрути;
    - discriminated union для `ApiResponse<T>` і `MfaTicket`;
    - `layering.spec.ts` на TS Compiler API, перевірка циклів і брендування Drizzle-схеми;
    - нові ESLint-обмеження (`as unknown as`, `process.env`, часові одиниці), `knip`.
7. **Відкладено:** `isolatedDeclarations` у `shared` (322 помилки, без вигоди для поточного `tsc --build`), `erasableSyntaxOnly` (backend запускається скомпільованим), прибирання дубльованих `strict*`-прапорців (косметика).
