# Посилення TypeScript-перевірок, етап 2 — специфікація

**Статус: чернетка, на погодження власником** (2026-12-02). Зріз коду: `main` @ `449833b2`.
Джерело: зовнішнє рев'ю використання TypeScript (2026-12-02), перевірене за кодом; продовження
[`typescript-hardening-spec.md`](typescript-hardening-spec.md) (feat-313…320). Фічі
пропонуються як `feat-321`…`feat-330` (див. «Подальші нотатки»).

## Проблема

**Живий баг.** Каталог сповіщень (`shared/notifications/catalog.ts`), CHECK у міграціях і
сервіс сповіщень знають 16 видів, а схема відповіді `NotificationItemSchema`
(`shared/responses/notifications-controller.ts`) — лише 9: усі 7 видів MFA/passkey
(`security.mfa_enabled`, `mfa_disabled`, `recovery_codes_regenerated`, `recovery_code_used`,
`passkey_added`, `passkey_removed`, `mfa_reset`) у ній відсутні. Сервіс їх створює, а
невідповідність гілці union — це помилка валідації відповіді, яка дає 500 **в обох** режимах
`RESPONSE_VALIDATION_CONTRACT` (`validate-response.ts`, п. 2). Отже, список сповіщень
ламається для кожного користувача, який увімкнув MFA або додав passkey. Компілятор промовчав,
бо трансформер закінчується `as NotificationItem`, а тест повноти перевіряє три жорстко
прописані приклади.

**Той самий клас помилки є і в інших місцях.** Паралельні переліки («каталог ↔ схема ↔
локаль») подекуди звірені runtime-тестом (тексти сповіщень у локалях), а подекуди не звірені
ніяк: ключі `AuditChangesSchema` / `AuditMetadataSchema` проти `AUDIT_ACTIONS`, секції
`auditLog.actions / groups / targetTypes / proofs` у локалях. У Drizzle-схемі доменні колонки
(`theme`, `kind`, `category`, `channel`, `provider`, `action`, `targetType`, `deviceType`)
мають тип `string`, а JSON-колонки аудиту — `unknown`, тож union губиться вже на рівні рядка БД.

**Дірки в реєстрі маршрутів.** `middlewares` — це `string[]` (опечатку чи WS-middleware в
HTTP-маршруті ловить лише старт сервера), `queryArrays` — `readonly string[]` без зв'язку з
ключами query контракту, а обробник у `defineRoute` / `defineWsRoute` має біваріантний тип
(`TypedHandler` через `bivarianceHack`), хоча біваріантність потрібна лише стертому `RouteItem`.

**Межі JSON.** `JSON.parse(raw) as { ... }` з деструктуризацією падає з `TypeError` на
валідному JSON `null` (`ws-session-auth.ts`, `post-sign-in-target.ts`,
`vite.build-timestamp.ts`, `logger.ts`, `api-settings.ts`). Нічого не змушує перевіряти
значення з Redis, `localStorage` чи файлів.

**Лінтер не гарантує інваріанти архітектури.** Проігнорований `AppResult` (ADR 0004)
компілюється мовчки. `no-brand-cast` обходиться через самописний type predicate
`x is UserId` поза модулями-конструкторами (ADR 0007) і не підключений у `landing` та
`api-playground`. `as unknown as` (14 у backend, 1 в api-playground) не вимагає пояснення.
`layering.spec.ts` шукає імпорти регулярним виразом `from '…'`, тож пропускає `import()`,
`export … from` і подвійні лапки, і не перевіряє циклів.

**Гігієна збірки й конфігів.** `packages/backend/tsconfig.json` компілює `src/**/*` разом із
тестами: у `dist` 3 261 файл (22 МБ), із них 382 `*.spec.js`/`*.test.js` плюс
`test-support`, і Dockerfile копіює весь `dist` в образ. У кореневому `eslint.config.ts`
блоки для `eslint.config.ts`, `vitest*.config.ts`, `drizzle.config.ts` ніколи не діють (ці
файли глобально ігноруються, тож не проходять ні lint, ні typecheck), а блок для
`controllers/types/index.d.ts` посилається на видалений файл. `landing/e2e/tsconfig.json` не
має суворих прапорців. У Vue-пакетах немає `switch-exhaustiveness-check` і
`consistent-type-imports/exports`, які є в корені.

## Рішення

Малі незалежні PR, кожен зелений у `make check` і без зміни поведінки, крім виправлення бага
(feat-321) і fail-closed на зламаному JSON (feat-325):

1. Виправити схему сповіщень і закріпити повноту всіх паралельних переліків перевіркою
   компіляції.
2. Гігієна збірки й конфігів: окремий build-конфіг бекенду без тестів, мертві блоки ESLint,
   конфіги інструментів під lint і typecheck, однакові type-aware правила у Vue-пакетах.
3. Доменні типи колонок Drizzle.
4. Реєстр маршрутів: контраваріантний обробник, типізовані імена middleware і `queryArrays`.
5. Межа JSON: один розбір у `unknown`, заборона `JSON.parse(...) as T`.
6. Правило `local/no-floating-result`.
7. `no-brand-cast`: brand predicates, обов'язкове пояснення для `as unknown as`, усі пакети.
8. Інваріанти бекенду в ESLint: `process.env` і `Date.now()` у `app/**`.
9. `layering.spec.ts` на TypeScript Compiler API з перевіркою циклів.
10. Дрібний борг типізації (frontend і vendor).

## User stories

1. Як користувач з увімкненою MFA, я хочу бачити свої сповіщення, щоб центр сповіщень не
   падав із 500 через сповіщення про passkey чи MFA.
2. Як розробник, я хочу, щоб новий вид сповіщення без гілки в схемі відповіді не
   компілювався, щоб розсинхрон каталогу і схеми не доходив до користувача.
3. Як розробник, я хочу, щоб трансформер сповіщення не мав касту до `NotificationItem`, щоб
   компілятор перевіряв відповідність рядка БД і відповіді.
4. Як розробник, я хочу, щоб ключ `changes`/`metadata` нової дії аудиту без поля в схемі
   відповіді аудиту не компілювався, щоб журнал аудиту не падав на новій дії.
5. Як розробник фронтенду, я хочу, щоб пропущений переклад дії, групи, типу цілі чи доказу
   аудиту, виду сповіщення або колірної теми був помилкою компіляції в `en.ts`, щоб UI не
   показував сирий ключ.
6. Як розробник, я хочу, щоб перевірка рівності типів у `shared` не приймала `any`, щоб
   втрачений тип не проходив перевірку мовчки.
7. Як оператор, я хочу, щоб Docker-образ не містив скомпільованих тестів і допоміжних
   модулів тестів, щоб образ був меншим і код тестів не міг потрапити в рантайм.
8. Як розробник, я хочу, щоб `drizzle.config.ts` і `vitest*.config.ts` проходили lint і
   typecheck, щоб помилка в конфігу інструмента не губилася до запуску.
9. Як розробник, я хочу, щоб у конфігурації ESLint не було блоків, які ніколи не діють, щоб
   конфіг відповідав тому, що реально перевіряється.
10. Як розробник лендингу й `api-playground`, я хочу ті самі type-aware правила й суворі
    прапорці e2e, що й у frontend, щоб жоден пакет не був слабшою ланкою.
11. Як розробник бекенду, я хочу, щоб рядок БД мав доменний union для колонок із CHECK, щоб
    трансформери й сервіси не кастили `string` до union.
12. Як автор маршруту, я хочу, щоб опечатка в імені middleware або WS-middleware у
    HTTP-маршруті була помилкою компіляції, а не падінням старту.
13. Як автор маршруту, я хочу, щоб `queryArrays` приймав лише ключі query контракту.
14. Як автор маршруту, я хочу, щоб обробник, який вимагає від контексту більше, ніж гарантує
    контракт, не компілювався.
15. Як користувач, я хочу, щоб зламаний запис у `localStorage` чи Redis (зокрема `null`)
    вважався відсутнім, щоб сторінка чи WS-з'єднання не падали з `TypeError`.
16. Як розробник, я хочу, щоб кожен зовнішній JSON розбирався в `unknown` і перевірявся до
    використання, щоб каст не підміняв валідацію.
17. Як розробник бекенду, я хочу, щоб проігнорований `AppResult` був помилкою лінтера, щоб
    очікувана бізнес-помилка не губилася тихо (ADR 0004).
18. Як розробник, я хочу, щоб функція `x is <брендований тип>` поза модулями-конструкторами
    була помилкою, щоб ADR 0007 не обходився через неперевірений predicate.
19. Як рецензент, я хочу, щоб кожен `as unknown as` мав коментар із причиною, щоб подвійний
    каст був свідомим винятком.
20. Як розробник бекенду, я хочу, щоб `process.env` читався лише в `config/`, а поточний час
    брався з `nowUnixMs()`, щоб env-контракт і брендований час не обходилися.
21. Як супровідник архітектури, я хочу, щоб перевірка шарів бачила всі види імпорту й
    забороняла runtime-цикли, щоб порушення шарів не проходили повз регулярний вираз.
22. Як розробник фронтенду, я хочу, щоб параметри сповіщення читалися через звуження за
    `kind`, а фільтри аудиту — через перевірку значення, щоб прибрати касти в UI.
23. Як агент, я хочу, щоб кожен етап мав окремий запис у `feature_list.json` із
    залежностями, щоб брати їх по одному.

## Рішення щодо реалізації

### feat-321 — схема сповіщень і повнота переліків

- **Схема.** У `NotificationItemSchema` додаються 7 гілок MFA/passkey з параметрами з
  `NotificationParamsSchemas`. Гілки бажано будувати з каталогу (map по `NOTIFICATION_KINDS`),
  а не переписувати вручну. Якщо arktype цього не дозволяє без втрати виведення типу, гілки
  лишаються ручними, а повноту гарантує перевірка нижче.
- **Перевірка компіляції.** У `notifications-controller.ts` додається експортований
  `AssertEqual<NotificationItem['kind'], NotificationKind>`, а також рівність `category` і
  `params` для кожного виду, як у `params.ts`. Локальний `Same` у `params.ts` замінюється
  спільним хелпером рівності із захистом від `any`. Цей хелпер переїздить у
  `shared/src/type-checks` (або наявне місце для type-checks) за зразком
  `contract-registry.ts:35-52`, і ним користуються всі перевірки цієї специфікації.
- **Трансформер.** `notificationTransformer.serialize` повертає значення без `as`. Для цього
  `NotificationRow` має бути discriminated union за `kind`: тип рядка з колонками
  `$type<NotificationKind>()` / `$type<NotificationCategory>()` і `params` за каталогом. Якщо
  Drizzle не дає такого типу рядка без касту, каст переноситься в одну функцію в репозиторії,
  а результат проходить через схему в тесті (див. «Тестування»).
- **Аудит.** У `admin-audit-events-controller.ts` додається перевірка компіляції: об'єднання
  ключів `AUDIT_ACTIONS[A]['changes']` по всіх `A` дорівнює ключам `AuditChangesSchema.infer`,
  те саме для `metadata`. Якщо ключі не збігаються, `typecheck` падає. Зайвий ключ у схемі —
  теж помилка: вона має описувати каталог, а не більше.
- **Локалі.** `en.ts` отримує `satisfies` для секцій, що віддзеркалюють shared-переліки:
  `notifications.kinds` (`Record<ReplaceDots<NotificationKind>, …>`),
  `auditLog.actions` (`ReplaceDots<AuditAction>`), `auditLog.groups`, `auditLog.targetTypes`,
  `auditLog.proofs`, колірні теми (`ColorTheme`). Точний вигляд ключів (крапки → `_`, дефіси →
  `_`) визначає наявний код рендерингу. `uk` і `pl` уже типізовані як `typeof en`, тож
  перевірка поширюється на них автоматично. Наявні runtime-тести повноти лишаються: вони
  перевіряють непорожність тексту, чого типи не роблять.
- **Документація.** Поведінка API не змінюється, тож сторінки `documentation/` не
  оновлюються.

### feat-322 — гігієна збірки й конфігів

- **Build-конфіг бекенду.** Новий `packages/backend/tsconfig.build.json` розширює
  `tsconfig.json` і виключає `**/*.spec.ts`, `**/*.test.ts`, `**/test-support/**`. Скрипт
  `build` бекенду і Dockerfile використовують його. `tsconfig.json` лишається для `typecheck`
  та IDE й охоплює все. Прапорець `declaration` / `composite` лишається: на `.d.ts` бекенду
  можуть посилатися `references` інших пакетів. Під час реалізації треба перевірити, чи
  хтось споживає `.d.ts` бекенду. Якщо ні, `declaration: false` у build-конфігу. Перевірка:
  у `dist` немає жодного `*.spec.js` / `*.test.js` / `test-support`, `pnpm start` і образ
  запускаються.
- **Захист від імпорту test-support.** ESLint `no-restricted-imports` забороняє імпорт
  `**/test-support/**` з не-тестових файлів бекенду.
- **ESLint-корінь.** Мертві блоки прибираються. `drizzle.config.ts` і `vitest*.config.ts`
  бекенду виходять із глобального ignore й отримують tsconfig для інструментів (за зразком
  `tsconfig.node.json` у Vue-пакетах), який входить у `typecheck` бекенду. Блок для
  неіснуючого `controllers/types/index.d.ts` видаляється. `eslint.config.ts` у корені
  лишається в ignore: це окрема задача з окремим tsconfig, поза рамками, якщо не виходить
  дешево.
- **Vue-пакети.** У `frontend`, `landing`, `api-playground` вмикаються
  `@typescript-eslint/switch-exhaustiveness-check`, `consistent-type-imports` і
  `consistent-type-exports` з тими самими опціями, що в корені. Знайдені порушення
  виправляються (autofix для type imports). У `frontend` глоби `src/**/__tests__/*`
  (`eslint.config.ts`, `tsconfig.vitest.json`) замінюються на `src/**/__tests__/**`.
  Вкладених тек зараз немає, це запобіжник.
- **landing e2e.** `packages/landing/e2e/tsconfig.json` отримує `noUncheckedIndexedAccess`,
  `noImplicitReturns`, `noFallthroughCasesInSwitch`, `noUnusedLocals`, `noUnusedParameters`.
- **Відхилено: `landing` і `documentation` у `references` кореневого `tsconfig.json`.** Обидва
  вже перевіряються через `pnpm -r typecheck`, а `references` вимагає `composite`, якого
  лендинг не має. Вигоди немає.

### feat-323 — доменні типи колонок Drizzle

- `.$type<…>()` додається до колонок: `userPreferences.theme` / `colorTheme` (`Theme` /
  `ColorTheme`), `notifications.kind` / `category`, `notificationPreferences.category` /
  `channel`, `oauthAccounts.provider`, `oauthLinkVerifications.provider` (`OAuthProvider`),
  `auditEvents.action` / `targetType` (`AuditAction` / `AuditTargetType`), `auditEvents.changes` /
  `metadata` (тип JSON-об'єкта аудиту або `null`), `webauthnCredentials.deviceType`
  (`'singleDevice' | 'multiDevice'`), `userOnline.connectionDurationMs` (`Milliseconds`).
  Колонку `sessions…deviceType` (L234) треба окремо перевірити: якщо CHECK немає, вона
  лишається `string`.
- Union береться з `shared`. Новий union у схемі не вигадується: якщо в `shared` його
  немає, він додається туди поруч із каталогом, і CHECK у міграції будується з того ж масиву
  (якщо вже не так).
- `$type` не змінює SQL: `drizzle-kit generate` не має давати нової міграції. Це критерій
  приймання.
- Каст `string → union`, який став зайвим у репозиторіях, сервісах і трансформерах,
  прибирається. Новий каст на запис (insert) свідчить, що union вже звужено вище. Якщо ні, це
  знахідка, і її треба виправляти перевіркою, а не кастом.
- Наскрізні тести не потрібні: це лише типи. Доказ — `typecheck`, `make test-pg` (без змін у
  поведінці) і відсутність нової міграції.

### feat-324 — реєстр маршрутів

- **Обробник.** У `ContractRouteInput` і `WsContractRouteInput` (`contract-registry.ts`)
  `TypedHandler` замінюється звичайним функціональним типом
  `(context: TContext) => TOut | Promise<TOut>` (з наявним `NoInfer`). `TypedHandler` /
  `BivariantHandler` лишаються лише там, де маршрут стирається до `RouteItem`.
- **Спершу тест.** Перед зміною додаються `@ts-expect-error` у `define-route.spec.ts` (і
  WS-аналог): обробник з обов'язковим полем контексту, якого контракт не дає; обробник, що
  читає типізований `payload` на маршруті без тіла. Якщо поточний код уже відхиляє якийсь
  випадок (directive «unused»), для нього зміна не потрібна, і це фіксується в описі PR.
- **Імена middleware.** У `kernel.ts` з'являються типи
  `HttpMiddlewareName = 'session_web' | 'csrf_guard' | 'auth_guard' | \`can:${Permission}\``і`WsMiddlewareName = \`ws_can:${Permission}\``. Карти middleware типізуються як
`Record<HttpMiddlewareName, Middleware>`. Тип `middlewares` у маршрутах і групах
(`vendor/types/types.d.ts`) стає `readonly HttpMiddlewareName[]`для HTTP і`readonly WsMiddlewareName[]`для WS. Оскільки`vendor/`не має залежати від`app/`, тип
параметризується (generic `TMiddleware extends string = string`) і звужується в
`app/routing`. Runtime-перевірка на старті лишається.
- **`queryArrays`** стає `readonly (keyof QueryOf<C> & string)[]`.
- **Негативні перевірки:** невідоме ім'я middleware, WS-middleware в HTTP-маршруті, ключ
  `queryArrays`, якого немає в query контракту.
- **Туторіал і скіл.** Публічний API (`defineRoute` / `defineWsRoute`) не змінюється, але
  змінюються типи `middlewares`. За `AGENTS.md` треба перевірити й за потреби оновити
  `documentation/en/backend/adding-a-feature.md` (+ uk) і скіл `backend-feature`.

### feat-325 — межа JSON

- **Хелпер.** У `shared` з'являється `parseJson(raw: string): unknown | undefined`
  (`undefined` для невалідного JSON, без винятку). Альтернатива з `Result` відхилена: місця
  виклику однаково трактують зламаний і відсутній запис однаково.
- **Правило.** ESLint `no-restricted-syntax` у всіх пакетах забороняє
  `TSAsExpression[expression.callee.object.name='JSON'][expression.callee.property.name='parse']`,
  крім `as unknown`. Повідомлення відсилає до `parseJson` і декодера. Прямий `JSON.parse` без
  касту дозволено: він і так дає `any`, який ловлять `no-unsafe-*`. Глобальне перевизначення
  `JSON.parse` у `.d.ts` (ts-reset) відхилено як неявне.
- **Виправлення місць:** `ws-session-auth.ts` (не-об'єкт → та сама гілка, що й невалідні
  поля: `warn` і fail-closed замість `TypeError` → `logger.error`), `post-sign-in-target.ts`,
  `vite.build-timestamp.ts`, `logger.ts`, `api-playground/stores/api-settings.ts` (×2). Кожне
  місце звужує `unknown` перевіркою `typeof … === 'object' && … !== null` або наявним
  декодером.
- **Тести:** для кожного місця з runtime-поведінкою — випадок із `"null"`, `"42"` і
  зламаним рядком. Очікування: «немає значення», без винятку.

### feat-326 — `local/no-floating-result`

- Type-aware правило в `scripts/eslint-rules/`, за зразком `no-brand-cast`. Повідомляє, коли
  вираз типу `Result` з `better-result` (або `Promise<Result>`, після `await`) стоїть як
  `ExpressionStatement` або під `void`. Тип розпізнається за символом із модуля
  `better-result`, а не за іменем `AppResult`, щоб псевдоніми не обходили правило.
- Свідомо проігнорований результат позначається `eslint-disable-next-line` з причиною.
- Підключається в кореневому конфігу для `packages/backend/src/**` (і `shared`, якщо там є
  `Result`). Знайдені спрацювання розбираються: справжній пропуск помилки виправляється й
  описується в PR як знахідка.
- Тести правила за зразком `no-brand-cast`: проігнорований `AppResult`, `void result`,
  `await` проігнорованого `Promise<AppResult>` — помилка; присвоєння, `return`,
  `.match(...)`, `if (result.isErr())` — ні.
- ADR 0004 доповнюється одним реченням про правило.

### feat-327 — `no-brand-cast`, етап 2

- **Brand predicates.** Нове повідомлення: функція або метод із типом повернення
  `x is T`, де `T` брендований (або містить бренд у полях, тим самим обходом), поза
  дозволеними модулями-конструкторами: `shared/src/brand/**`, `shared/src/brands/**`,
  `backend/src/app/domain/**`, WS payload guards. Точний список береться з наявних
  конструкторів, кожен його пункт документується в правилі.
- **`as unknown as`.** Правило (або `no-restricted-syntax`) вимагає
  `eslint-disable-next-line` з причиною для `TSAsExpression > TSAsExpression[typeAnnotation.type='TSUnknownKeyword']`
  у не-тестових файлах. 15 наявних місць або отримують коментар, або переписуються.
  Ревізія кожного місця — частина фічі.
- **Касти з `Record<string, unknown>` / `object`.** Розширення `isOpaque` на ці джерела
  спершу міряється на поточному коді. Якщо хибних спрацювань понад 0–3, розширення
  відкладається й записується в «Подальші нотатки» з цифрами. Подвійний каст через
  `as unknown` з конкретного типу лишається дозволеним, як зараз: його покриває пункт вище.
- **Пакети.** Правило підключається в `landing` і `api-playground`.
- Тести правила: predicate у дозволеному й недозволеному модулі; predicate на небрендований
  тип — ні.

### feat-328 — інваріанти бекенду

- `no-restricted-properties` / `no-restricted-syntax` для `packages/backend/src/app/**`
  (без тестів): `process.env` заборонено (зараз 0 місць; запобіжник), `Date.now()`
  заборонено на користь `nowUnixMs()` з `shared/brand` (11 місць переводяться).
- Типізована обгортка `setTimeout` / `setInterval` під `Milliseconds` — поза рамками (окрема
  фіча, якщо знадобиться).

### feat-329 — `layering.spec.ts` на Compiler API

- Тест будує `ts.createProgram` з `packages/backend/tsconfig.json` і для кожного файла
  `src/app/**` збирає імпорти з AST: `import`, `import type`, `export … from`, динамічний
  `import()`. Шляхи резолвляться через `ts.resolveModuleName` з тими ж `paths`, тож
  `#app/...`, `#database/...` і відносні шляхи зводяться до одного файла.
- Правила шарів переносяться без змін, а `import type` розрізняється від runtime-імпорту
  (там, де правила дозволяють лише типи).
- Нова перевірка: у графі runtime-імпортів бекенду немає циклів (`import type` не
  враховується). Наявні цикли, якщо знайдуться, або розриваються в цій фічі (якщо їх 1–3),
  або фіксуються списком-виключенням з датою та посиланням на нову фічу.
- Альтернатива `dependency-cruiser` відхилена: нова залежність і другий резолвер аліасів, а
  правила шарів уже живуть у тесті. Перевірку циклів для `shared` і `frontend` можна
  додати тим самим хелпером, але поза рамками.
- Тест повинен падати на навмисному порушенні кожного виду імпорту (ручна перевірка в PR).

### feat-330 — дрібний борг типізації

- `NotificationItem.vue`: прибрати `as { device?: string; provider?: string }`, звужувати
  `params` за `item.kind` (union з feat-321).
- `useAuditLogQuery.ts`: замість `as AuditAction[]` / `as AuditGroup` / `as AuditTargetType`
  — перевірка належності до переліку з `shared/audit` (наявні guard-и або нові поруч із
  переліком); невідоме значення з URL відкидається.
- Мертві декларації `SpeechRecognition` у `frontend/src/env.d.ts` видаляються, якщо їх ніде
  не використано.
- `isValidEntityId` стає type predicate `value is EntityId`, якщо це не порушує ADR 0007
  (модуль — конструктор бренду в `shared/brand`, тож дозволений за feat-327).
- `Cookie.sameSite` у `vendor` → `'Strict' | 'Lax' | 'None' | undefined`. `UserConnection` —
  без `extends Record<string, unknown>`, а `timeStart` / `sessionTouchedAt` як `UnixMs`.

## Рішення щодо тестування

- **Що таке хороший тест.** Він перевіряє зовнішню поведінку через найвищий наявний шов і
  не тестує внутрішні допоміжні типи окремо.
- **Шов 1 — `typecheck` з `@ts-expect-error` (наявний).** Повнота переліків (feat-321),
  реєстр маршрутів (feat-324), predicates (через тести правила). Для кожної перевірки
  повноти в PR робиться ручна мутація: прибрати одну гілку чи ключ, і `typecheck` має впасти.
- **Шов 2 — тест маршруту або сервісу (наявний).** feat-321: регресійний тест, який
  створює сповіщення кожного виду каталогу (`it.each(NOTIFICATION_KIND_NAMES)`) і отримує
  список через контролер або перевірку відповіді. Очікування: усі проходять схему
  відповіді. Тест пишеться першим і падає на поточному `main` на 7 видах. Так само для
  аудиту: подія кожної дії з повними `changes`/`metadata` проходить `AdminAuditEventsSchema`.
- **Шов 3 — тести правил ESLint (наявний):** `no-floating-result`, `no-brand-cast`
  (predicates, `as unknown as`), за зразком наявних фікстур.
- **Шов 4 — юніт-тести місць розбору JSON (наявні файли):** `"null"`, `"42"`, зламаний
  рядок.
- **Збірка (feat-322):** перевірка вмісту `dist` (скрипт або ручний вивід у доказах) і
  запуск образу (`make prod-local` або аналог).
- **БД (feat-323):** `make test-pg` з кількістю виконаних і пропущених тестів у доказах;
  `drizzle-kit generate` не створює міграції.

## Поза рамками

- `knip`, `publint`, переведення тестів `shared/test/*.test.js` на TS.
- Перевірка Drizzle-схеми через Compiler API (PK/FK без бренду, CHECK без `$type`). feat-323
  закриває поточні колонки, а автоматичний запобіжник — окрема фіча.
- `strictTemplates` / `checkUnknownProps` / `checkUnknownEvents`, типізована карта маршрутів
  Vue Router, перевірка плейсхолдерів i18n і мертвих ключів.
- `exactOptionalPropertyTypes` у Vue-пакетах; discriminated union для `ApiResponse<T>` і
  `MfaTicket` (залишки з етапу 1).
- Обгортка таймерів під `Milliseconds`; перевірка циклів у `shared` / `frontend`.
- Lint і typecheck кореневого `eslint.config.ts`.

## Подальші нотатки

Пропоновані записи в `feature_list.json` (створюються PR до `main` на запит власника):

| id       | Назва                                                                                         | Залежності         |
| -------- | --------------------------------------------------------------------------------------------- | ------------------ |
| feat-321 | Сповіщення: 7 гілок MFA/passkey у схемі відповіді + повнота переліків (shared, аудит, локалі) | —                  |
| feat-322 | Гігієна збірки: build-tsconfig бекенду без тестів, ESLint-конфіги, правила Vue-пакетів        | —                  |
| feat-323 | Drizzle: доменні `$type` для колонок з CHECK і JSON аудиту                                    | feat-321           |
| feat-324 | Реєстр маршрутів: контраваріантний обробник, типізовані middleware і `queryArrays`            | —                  |
| feat-325 | Межа JSON: `parseJson(): unknown`, заборона `JSON.parse(...) as T`, fail-closed на `null`     | —                  |
| feat-326 | ESLint: `local/no-floating-result` (ADR 0004)                                                 | —                  |
| feat-327 | `no-brand-cast` етап 2: brand predicates, `as unknown as` з причиною, landing/api-playground  | feat-322           |
| feat-328 | Бекенд: заборона `process.env` і `Date.now()` у `app/**`                                      | —                  |
| feat-329 | `layering.spec.ts` на TS Compiler API + заборона runtime-циклів                               | —                  |
| feat-330 | Дрібний борг типізації (NotificationItem.vue, useAuditLogQuery, env.d.ts, vendor)             | feat-321, feat-323 |

- **feat-321 — перший і найтерміновіший:** це виправлення бага, а не посилення.
- Решта, крім залежностей у таблиці, незалежні й можуть іти паралельно. feat-322 і feat-327
  обидва чіпають ESLint-конфіги Vue-пакетів, тож feat-327 іде після feat-322, щоб не
  конфліктувати.
- feat-326 може знайти реальні проігноровані помилки. Кожна знахідка — окремий пункт в описі
  PR. Якщо знахідок багато (понад ~5) або вони змінюють поведінку, виправлення виноситься в
  окрему фічу, а правило вмикається з тимчасовими `eslint-disable` і посиланням на неї.
- feat-324 торкається патернів маршрутів: туторіал `adding-a-feature` (обидві локалі) і скіл
  `backend-feature` оновлюються в тому ж PR, якщо змінюються приклади з `middlewares`.
