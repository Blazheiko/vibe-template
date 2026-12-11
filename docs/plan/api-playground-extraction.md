# Винесення `api-playground` в окремий репозиторій

**Статус:** план (2026-12-11); крок A — feat-423 (PR #1247); крок B — feat-424 (PR #1248, зовнішній PR Blazheiko/api-playground#1, перевірений `main` `3f166135634481e9fce9363e909c612da0d181de`, мінімальна версія ядра `c0e6078c`); крок C — feat-425 (пакет видалено з монорепо). Аналіз на `dev` @ `4bbd2a03`; уточнено після рев'ю
плану того ж дня. Номери рядків — на момент написання, шукати за змістом.

## Мета

1. `packages/api-playground` переїжджає в наявний репозиторій `/Users/aleksandrblazheiko/Vue/api-playground`
   (далі — **зовнішній репозиторій**) і зникає з монорепо разом з усіма посиланнями.
2. У ядрі лишається `GET /<prefix>/doc/routes` — **публічний маршрут ядра** з описаним і версіонованим JSON-контрактом,
   який вмикається лише явно (opt-in), працює **тільки локально або на dev** і ніколи не реєструється в production.

Заміщує пункт «`api-playground` перенести в `tools/`» у Ф7 [плану спрощення](./template-simplification-plan.md).

## Стан зараз

### Що playground бере з ядра

| Залежність                                                                                             | Де                                                                                                                                                                                                                 | Після виносу                                                                                  |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| `GET /<prefix>/doc/routes` → `{ httpRoutes, wsRoutes, pathPrefix }`                                    | `backend/src/vendor/start/server.ts` (`docRoutesHandler`, реєстрація біля `server.get(.../doc/routes)`), серіалізація — `vendor/utils/routing/serialize-routes.ts`, `vendor/utils/tooling/serialize-ark-schema.ts` | лишається в ядрі, стає публічним контрактом                                                   |
| `GET /<prefix>/ping`                                                                                   | `api-playground/src/utils/base-api.ts`                                                                                                                                                                             | без змін                                                                                      |
| WebSocket `/<prefix>/websocket` і його протокол                                                        | `api-playground/src/composables/useWebSocketConnection.ts`                                                                                                                                                         | без змін (контракти WS — ADR 0006)                                                            |
| `shared/utils` (`parseJson`), `shared/api-prefix` (`normalizeApiPrefix`)                               | `stores/api-settings.ts`, `utils/api-path.ts`                                                                                                                                                                      | копія в зовнішньому репозиторії                                                               |
| `shared/ws-client` (`classifyWsMessage`, `isWsBroadcast`, типи конверта WS)                            | `composables/useWebSocketConnection.ts`                                                                                                                                                                            | копія в зовнішньому репозиторії разом з `shared/test/ws-client.test.js`                       |
| `eslint`, `@vitest/eslint-plugin` з кореневого `package.json`                                          | `api-playground/eslint.config.ts` (власних записів у `devDependencies` пакета немає)                                                                                                                               | власні `devDependencies` зовнішнього репозиторію                                              |
| `shared/src/dev-backend` (`resolveDevBackend`, `assertSameApiPrefix`), читання `packages/backend/.env` | `api-playground/vite.config.ts`                                                                                                                                                                                    | замінюється власними `VITE_*` змінними                                                        |
| `scripts/eslint-rules/no-brand-cast.mjs` і `no-json-parse-cast.mjs`                                    | `api-playground/eslint.config.ts`                                                                                                                                                                                  | `no-brand-cast` прибрати (branded types немає); `no-json-parse-cast` скопіювати в репозиторій |
| `@vue/tsconfig` + `references: ../shared`                                                              | `tsconfig.app.json`                                                                                                                                                                                                | reference прибрати                                                                            |

### Умова ввімкнення `/doc/routes`

```ts
appConfig.env === 'manual-test' && appConfig.docPage && appConfig.serveStatic
```

- `serveStatic` — залишок часів, коли playground роздавався статикою бекенду з `public-test/`. Зараз
  `packages/backend/public-test/index.html` посилається на `assets/index-*.js`, яких у каталозі немає: сторінка
  непрацездатна, а `APP_ENV=manual-test` потрібен лише заради `/doc/routes` і цього каталогу.
- `public-test/` водночас є фікстурою static-тестів: `static-server.spec.ts`, `static-server-caching.spec.ts`,
  `static-server-csp.spec.ts`, `static-server-security.spec.ts`.
- Тести: заборона — `vendor/start/security-regressions.spec.ts` («L-2: the routes doc page exists only in manual-test»);
  ліміт — `server-rate-limit.spec.ts` («counts the doc routes page (manual-test) in L1», вмикає `env: 'manual-test'`).
- `.env.example` зараз містить `APP_ENV=local`, `HOST=0.0.0.0`, `DOC_PAGE=true`. Сьогодні це безпечно лише тому, що
  умова вимагає `manual-test`; після переходу на allowlist такий запуск відкрив би карту маршрутів на всіх інтерфейсах.
- `config.runtimeEnvName` = `APP_ENV ?? NODE_ENV` (`config/app.ts`): за відсутнього `APP_ENV` підставляється `NODE_ENV`.
- Контракту немає: `serializeRoutes(): unknown[]` розгортає внутрішні об'єкти маршруту через `...obj`, тож у JSON
  потрапляє все, що є в об'єкті. Клієнт підміняє відсутні масиви порожніми (`data.httpRoutes || []` у
  `stores/api-doc.ts`): зламана відповідь виглядає як порожній каталог.

### Зовнішній репозиторій

- Стара версія playground (жовтень 2025): npm + `package-lock.json`, Node 20/22, Vue Router 4, Pinia 3, TS 5.9.
- Версія в монорепо новіша: тести (`__tests__`), `ApiTestModal`, `useLoadTest`, `api-testing`, `useWebSocketConnection`,
  `json-schema-guards`, `api-path`. Майже всі спільні файли відрізняються.
- Робоче дерево **брудне**: незакомічена зміна `src/components/api/TestForm.vue` (+16/−14). Її перенесення
  узгоджується з власником окремо; план її не чіпає.

## Рішення

### Умова ввімкнення `/doc/routes`: явний opt-in

```ts
docRoutesEnabled =
    appConfig.docPage && !appConfig.isProductionLike && DOC_ROUTES_ENVS.has(normalize(env.APP_ENV)) // 'local' | 'development' | 'dev'; тільки явний APP_ENV
```

- **Opt-in:** `DOC_PAGE=false` за замовчуванням у коді **і** в `.env.example`. `DOC_PAGE=true` задається явно під час
  запуску playground (`make dev-playground` / `pnpm dev:playground` передає його сам), тож звичайний `make dev` з
  `HOST=0.0.0.0` карту маршрутів не відкриває.
- **Allowlist на явно заданому `APP_ENV`**, а не на `runtimeEnvName`: відсутній `APP_ENV` не вмикає маршрут, навіть
  якщо `NODE_ENV=development`. Невідоме значення (`staging`, `qa`, `test`, порожнє) теж не вмикає. `test` до allowlist
  не додається.
- `isProductionLike` (`APP_IS_PRODUCTION`) перемагає назву середовища: `APP_ENV=dev` + `APP_IS_PRODUCTION=true` →
  вимкнено.
- `serveStatic` і `manual-test` з умови прибираються.
- **Fail fast:** `DOC_PAGE=true` там, де маршрут не дозволений (production-like, `APP_ENV` поза allowlist, відсутній
  або порожній), зупиняє старт з помилкою в `app/start/validate-runtime-config.ts`. Правило старту й правило
  реєстрації — одна функція `docRoutesPolicy(env, config)` → `enabled` (прапорець і середовище дозволяють) | `disabled`
  (`DOC_PAGE` не задано або `false`) | `refuse` (прапорець є, середовище не дозволяє). Тож «прапорець увімкнено, а
  маршруту немає» не буває, і правила не розходяться.
- Rate limit, security headers і 404 у вимкненому стані — без змін.

**Dev-стенд, доступний з інтернету.** `/doc/routes` віддає повну карту API (URL, middleware, схеми, ліміти). На
публічному dev-стенді доступ обмежується на рівні проксі (basic auth або allowlist IP у Caddy / Dokploy); токена в
ядрі немає. Документація описує обраний механізм, а крок B перевіряє через нього і HTTP, і WS.

### JSON-контракт відповіді

```ts
interface RoutesDoc {
    version: 1
    pathPrefix: string
    httpRoutes: RouteDocNode[]
    wsRoutes: RouteDocNode[]
}

// Рекурсивна структура: група містить маршрути й вкладені групи.
type RouteDocNode = RouteDocGroup | RouteDocRoute
interface RouteDocGroup {
    prefix: string
    middlewares: string[]
    group: RouteDocNode[]
}
interface RouteDocRoute {
    url: string
    method: string
    middlewares: string[]
    // ...поля схем і лімітів — перелічити явно під час виконання з поточного виходу серіалізатора
}
```

- **Поля формуються явно.** Серіалізатор будує кожен вузол із переліку полів замість `...obj`: типізація результату
  сама не обмежує те, що потрапляє в JSON, а внутрішнє поле маршруту не має стати частиною контракту випадково.
  Точний перелік полів `RouteDocRoute` фіксується на кроці A з поточного виходу (те, що playground реально читає).
- Типи експортуються з `serialize-routes.ts`; `serializeRoutes` повертає `RouteDocNode[]` замість `unknown[]`.
- `version` підвищується лише при несумісній зміні (поле прибрано, перейменовано чи змінило тип). Нове необов'язкове
  поле версію не змінює.
- **Еталонна відповідь:** крок A додає фікстуру `routes-doc.v1.json` (серіалізація набору типових маршрутів: HTTP із
  body-схемою, з query, з middleware, вкладена група; WS) і тест, що серіалізатор дає саме її. Та сама фікстура
  копіюється в зовнішній репозиторій (крок B) і там проходить валідацію клієнта. Зміна формату видна в diff обох
  сторін.
- Опис формату з прикладом — у `documentation/backend/routing.md` (обидві локалі).

**Клієнт** перевіряє всю структуру до оновлення стану (рекурсивний guard на базі `json-schema-guards.ts`) і розрізняє
помилки:

| Ситуація                                             | Повідомлення                                                                                                                                                                                                                                                        |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 404                                                  | «маршрут не знайдено: неправильний префікс API або `/doc/routes` вимкнений у ядрі (`DOC_PAGE`, `APP_ENV`)» — обидві причини, бо при неправильному префіксі 404 приходить ще до читання `pathPrefix`                                                                 |
| 200 з `content-type` не JSON (HTML)                  | «замість JSON прийшла HTML-сторінка: запит оминув правило проксі (префікс у `VITE_API_PATH_PREFIX` не збігається з правилом проксі чи `API_PATH_PREFIX` ядра) і відповів SPA fallback» — перевіряється за `content-type` і першим символом тіла **до** `JSON.parse` |
| `version` ≠ 1                                        | «непідтримувана версія формату N; playground підтримує 1»                                                                                                                                                                                                           |
| структура не проходить guard                         | «некоректна відповідь `/doc/routes`» з шляхом до першого поля, що не пройшло                                                                                                                                                                                        |
| відповідь коректна, але `pathPrefix` ≠ налаштованого | попередження про розбіжність префікса                                                                                                                                                                                                                               |

Відсутні масиви більше не підміняються порожніми.

### Підключення зовнішнього playground до ядра

Змінні з різним призначенням:

```dotenv
# Куди Vite dev server проксіює /<prefix> (HTTP і WS). Працює лише у `vite` (dev) і `vite preview`.
VITE_BACKEND_ORIGIN=http://localhost:3000
# Наявний режим прямих запитів (без проксі). Для /doc/routes у межах цього плану не підтримується, див. нижче.
VITE_API_BASE_URL=
# Має збігатися з API_PATH_PREFIX ядра; входить у URL запиту /doc/routes.
VITE_API_PATH_PREFIX=api
```

- **Єдиний задокументований спосіб — same-origin проксі.** Локально це Vite dev server; CORS не потрібен.
- **Прямі запити до `/doc/routes` не підтримуються.** `docRoutesHandler` відповідає власним шляхом (status, security
  headers, `content-type`) і не ставить CORS-заголовків, які стандартна відповідь додає через `setCorsHeader`. Тож
  `VITE_API_BASE_URL` + `CORS_ALLOWED_ORIGINS` з іншого origin карту маршрутів не завантажить. Якщо прямий режим стане
  потрібним — окрема фіча: у A — CORS для `/doc/routes` тим самим шляхом, що й стандартна відповідь (з тестом на
  дозволений і недозволений origin), у B — браузерна перевірка з дозволеного origin.
- **`vite build`:** у статичній збірці проксі немає. Розгортання — лише за реверс-проксі, що віддає статику й проксіює
  `/<prefix>` (HTTP і WS) на ядро з того самого origin. За замовчуванням playground — інструмент локального запуску.

## Кроки

Порядок суворий: **A → B → C**. A фіксує контракт у ядрі (playground ще в монорепо й перевіряє, що нова умова не
зламала його запуск), B перевіряє зовнішній клієнт проти ядра з A, C видаляє пакет.

### A. Ядро: `/doc/routes` як публічний маршрут (монорепо, одна фіча)

1. `docRoutesPolicy` — одне місце для правила, використовується при реєстрації, в обробнику і в
   `validate-runtime-config.ts`.
2. `.env.example`: `DOC_PAGE=false`; `dev:manual_test` перейменувати на `dev:playground`, який задає `DOC_PAGE=true`
   явно (без `APP_ENV=manual-test`); ціль `dev-playground` у Makefile лишається.
3. **Наявні `.env`.** `make env` (`scripts/env-init.mjs`) створює `.env` лише якщо його немає, тож у вже ініціалізованих
   копіях лишається `APP_ENV=local` + `DOC_PAGE=true` зі старого шаблону, і після A звичайний `make dev` відкрив би
   маршрут (`HOST=0.0.0.0`). Тому:
    - примітка для оновлення в PR, `documentation/backend/configuration.md` (обидві локалі) і `README.md`: у наявному
      `packages/backend/.env` поставити `DOC_PAGE=false` (або прибрати рядок);
    - `make dev` / `pnpm dev:backend` при `enabled` пише в лог помітне попередження «`/doc/routes` увімкнено: карта
      маршрутів доступна на HOST:PORT», щоб старий конфіг не лишився непоміченим.
4. Серіалізатор з явними полями, типи `RoutesDoc` / `RouteDocNode` з `version: 1`, фікстура `routes-doc.v1.json` і
   тест на неї.
5. Тести правила замість «L-2» у `security-regressions.spec.ts` (реєстрація і старт з однієї таблиці випадків):
    - `enabled`: `APP_ENV` = `local`, `development`, `dev` з `DOC_PAGE=true`, незалежно від `SERVE_STATIC`;
    - `disabled` (маршруту немає, старт нормальний): `DOC_PAGE=false` і відсутній `DOC_PAGE` у будь-якому середовищі;
    - `refuse` (старт падає, маршрут не реєструється) при `DOC_PAGE=true`: `APP_ENV` відсутній (зокрема з
      `NODE_ENV=development`); `APP_ENV` порожній; `staging`; `test`; `production`; `production` +
      `APP_IS_PRODUCTION=false`; `dev` + `APP_IS_PRODUCTION=true`.
6. `server-rate-limit.spec.ts`: тест «counts the doc routes page in L1» вмикає маршрут новим правилом (`APP_ENV=local`,
   `DOC_PAGE=true`) замість `manual-test`.
7. Прибрати `manual-test`:
    - перенести фікстури static-тестів із `public-test/` у тестовий каталог (наприклад,
      `vendor/start/__fixtures__/static/`) і передавати шлях у static-server явно, а не через `APP_ENV`;
    - видалити `packages/backend/public-test/` і гілку `STATIC_PATH` у `vendor/start/static-server.ts`;
    - коментар у `Dockerfile` про `public-test`.
8. Документація (обидві локалі): `backend/routing.md` (правило, формат, версія, захист dev-стенду),
   `backend/configuration.md` (`DOC_PAGE`), `backend/security.md`, `backend/caching-etag.md` (`public-test`),
   `playground/index.md` (запуск без `manual-test`), `reference/glossary.md` (рядок «Manual-test mode» прибрати),
   `reference/scripts.md`, `reference/make.md`; `packages/api-playground/README.md`.

**Приймання:** `make check` чистий; `make test-pg` з кількостями executed / skipped; `pnpm docs:build &&
pnpm docs:verify`; вручну:

- `.env` з `.env.example`: `make dev` → `/api/doc/routes` дає 404;
- **старий `.env`** (`APP_ENV=local`, `DOC_PAGE=true`): `make dev` → маршрут увімкнено і в лозі є попередження;
  після `DOC_PAGE=false` → 404;
- `make dev-playground` → playground завантажує маршрути і виконує запит;
- `APP_ENV=local DOC_PAGE=true make dev-backend` (змінні оболонки перемагають `.env`: `dotenv/config` їх не
  перезаписує) → маршрут увімкнено — це команда з README зовнішнього репозиторію;
- `APP_ENV=production DOC_PAGE=true` → бекенд не стартує з зрозумілою помилкою.

### B. Зовнішній репозиторій: перенести версію з монорепо

Робота у `/Users/aleksandrblazheiko/Vue/api-playground`, на окремій гілці від `origin/main`, в окремому `git worktree`
(вихідне дерево з незакоміченою зміною не чіпаємо).

1. Один імпорт-коміт: вміст `packages/api-playground` з коміту кроку A; у повідомленні — «import from vibe-template
   @ <повний SHA>».
2. Відв'язати від монорепо:
    - скопіювати `parseJson` і `normalizeApiPrefix` у `src/utils/` разом з їхніми тестами з `shared`;
    - скопіювати `shared/src/ws-client/` (функції класифікації повідомлень і типи конверта) у `src/utils/ws-client/`
      разом з `shared/test/ws-client.test.js` (переписати на Vitest); імпорт у `useWebSocketConnection.ts` — на
      локальний модуль. Після цього жодного імпорту `shared/*` у `src/` (перевірка: `grep -rn "from 'shared" src`);
    - `vite.config.ts`: проксі на `VITE_BACKEND_ORIGIN`, префікс з `VITE_API_PATH_PREFIX`, без `resolveDevBackend`,
      читання `../backend/.env` і `shared-source` condition; `VITE_API_BASE_URL` лишається для прямих запитів до
      інших маршрутів, README не обіцяє з ним роботу `/doc/routes`;
    - `tsconfig.app.json`: прибрати `references: ../shared`;
    - `eslint.config.ts`: прибрати `no-brand-cast`; `no-json-parse-cast` скопіювати в `eslint-rules/` репозиторію
      разом з тестом; жодного шляху `../../`;
    - `package.json`: прибрати `shared: workspace:*`; додати в `devDependencies` усе, що зараз приходить з кореня
      монорепо: `eslint`, `@vitest/eslint-plugin` (зараз лише вони; перелік перевірити ще раз скриптом, що звіряє імпорти
      `src/`, конфігів і `eslint-rules/` з `package.json`); `.env.example` з трьома змінними;
    - **адреса WebSocket у проксі-режимі.** Зараз діалог підключення бере `wsUrl` з відповіді бекенду і відкриває як є,
      а ядро будує його з `DOMAIN` (абсолютна адреса), тож з'єднання може піти повз Vite / реверс-проксі. Режим
      визначає **ефективний `settings.baseUrl`** (override з UI або `VITE_API_BASE_URL`), той самий, що й для HTTP, а не
      сама змінна збірки: інакше за порожнього `VITE_API_BASE_URL` і override в UI HTTP піде напряму, а WS — через
      проксі. Порожній `baseUrl` або `baseUrl` з origin самої сторінки (збережений `http://localhost:5174`) — проксі → адреса за замовчуванням
      `ws(s)://<location.host>/<VITE_API_PATH_PREFIX>/websocket` (схема з `location.protocol`); заданий `baseUrl`
      (прямий режим) → адреса з нього (`http` → `ws`, `https` → `wss`) або `wsUrl` ядра. Токен в адресу не входить:
      він береться з окремого поля `wsToken` відповіді й передається як зараз (поле токена в діалозі). Тест на побудову
      адреси для обох режимів, override в UI за порожнього `VITE_API_BASE_URL` і нестандартного префікса.
3. Контракт: копія типів `RoutesDoc`, рекурсивний guard, повідомлення з таблиці «Клієнт»; повний шлях маршруту —
   `/<pathPrefix>/<contractPath>` для маршруту з `contractPath` (префікси груп не додаються: `url` такого маршруту вже
   містить шлях контракту), інакше префікси груп + `url` (`documentation/backend/routing.md`, «Формат відповіді»); тест, що фікстура
   `routes-doc.v1.json` з кроку A проходить guard, а зіпсовані варіанти (без масиву, інша `version`, вузол без `url`, HTML-сторінка зі статусом 200)
   дають відповідну помилку.
4. Тулчейн: pnpm, Node 24 (`.nvmrc`), версії залежностей і потрібні `pnpm.overrides` як у монорепо; `package-lock.json`
   прибрати. Скрипти `typecheck`, `lint`, `test`, `build`.
5. README:
    - основна інструкція — `APP_ENV=local DOC_PAGE=true make dev-backend` у корені ядра: ця ціль є і до, і після кроку
      C, тож README не залежить від долі `dev-playground` / `dev-doc-routes`; інші префікси —
      `API_PATH_PREFIX=<prefix>` у тому ж рядку і `VITE_API_PATH_PREFIX=<prefix>` у playground;
    - запити з body (`POST`/`PUT`/`PATCH`/`DELETE`): перенести з `documentation/playground/index.md` інструкцію з CSRF.
      Same-origin проксі знімає CORS, але не CSRF: ядро перевіряє `Origin` (браузер надсилає origin playground,
      `http://localhost:5174`; `changeOrigin` проксі його не змінює) і `x-csrf-token` (значення `csrfToken` з
      `GET /<prefix>/main/init`). Тому команда запуску ядра в README містить і
      `CSRF_ALLOWED_ORIGINS=http://localhost:5173,http://localhost:5174`; разом з нею переноситься рядок таблиці
      діагностики про `403 csrf_invalid` (`origin_mismatch` / `token_mismatch`);
    - dev-стенд — через обраний механізм доступу проксі;
    - `vite build` — лише за same-origin реверс-проксі; прямий режим для `/doc/routes` не підтримується.
6. CI (необов'язково): typecheck + lint + test на PR.

**Приймання:**

- **після чистої інсталяції** (`rm -rf node_modules && pnpm install --frozen-lockfile`) `typecheck`, `lint`, `test`,
  `build` чисті;
- вручну проти ядра з кроку A, запущеного командою з README: маршрути завантажуються; захищений `POST` з body за
  інструкцією CSRF з README (токен з `main/init`, origin у `CSRF_ALLOWED_ORIGINS`) проходить, а без токена дає
  `403 csrf_invalid` з `reason`; WS-підключення й повідомлення; load test; неправильний префікс і вимкнений
  `/doc/routes` дають повідомлення з обома причинами;
- **запит оминув проксі:** правило проксі на один префікс, `VITE_API_PATH_PREFIX` — на інший, так що SPA fallback
  повертає `index.html` зі статусом 200 → повідомлення про префікс / проксі, а не помилка парсингу JSON;
- **прогін із нестандартним префіксом** (`API_PATH_PREFIX=internal/v1` у ядрі, `VITE_API_PATH_PREFIX=internal/v1` у
  playground): карта маршрутів, HTTP-запит і WS проходять через проксі — перевірка всього шляху, а не лише діагностики 404. Для WS записується **фактична адреса з'єднання** (DevTools → Network → WS або лог проксі Vite): вона має бути
  `ws://localhost:5174/internal/v1/websocket`, а не адреса з `DOMAIN` ядра — успішне підключення саме по собі не
  доводить, що воно пройшло через проксі;
- dev-стенд (якщо є): HTTP і WS проходять через фактичний механізм доступу проксі;
- записано SHA перевіреного `main` зовнішнього репозиторію і мінімальну версію ядра (SHA коміту A на `dev`), з якою
  він працює.

### C. Монорепо: видалити пакет (одна фіча)

Передумова: у PR кроку C записані SHA перевіреного `main` зовнішнього репозиторію і мінімальна версія ядра з кроку B.

1. Видалити `packages/api-playground`; `pnpm install` оновлює `pnpm-lock.yaml`.
2. Прибрати посилання:
    - `tsconfig.json` (reference), коментар у `eslint.config.ts`;
    - `scripts/check-fast.mjs` (`SHARED_DEPENDENTS`) і `scripts/check-fast.test.mjs`;
    - `package.json` (`dev:playground`) і Makefile (`dev-playground`, рядок у `.PHONY`) — або лишити ціль, що запускає
      лише бекенд з `DOC_PAGE=true` для зовнішнього playground (вирішити при виконанні; схиляюся лишити як
      `dev-doc-routes`);
    - коментар у `.github/workflows/ci.yml` (зміна лише коментаря; переконатися, що інших змін у workflow немає);
    - `packages/frontend/src/__tests__/console-error-guard-copies.spec.ts` (копії guard'а більше немає);
    - `shared/src/dev-backend`: лишити, якщо його використовує frontend (`vite.backend.ts`), інакше прибрати.
3. Документація (обидві локалі):
    - `playground/index.md` → коротка сторінка: посилання на зовнішній репозиторій, як увімкнути `/doc/routes`, формат
      і версія (посилання на `backend/routing.md`); група сайдбару в `.vitepress/config.ts` лишається або сторінка
      переїжджає в `backend/` — вирішити при виконанні, перевірити `TWINS` у `verify-dist.mjs`;
    - згадки `packages/api-playground` у `guide/*`, `backend/*`, `reference/*`, `shared/index.md`, `index.md`
      (повний перелік — `grep -rli playground documentation`, ~45 файлів);
    - `README.md`, `AGENTS.md` (перелік пакетів у першому абзаці), `GLOSSARY.md`, ADR 0005/0006/0007 — у ADR рішення не
      переписувати, лише примітка, що playground тепер зовнішній.
4. Модулі Ф4: жоден `modules/*/module.json` і `scripts/new-project*` не посилаються на пакет.

**Приймання:**

- `make check` чистий; `pnpm docs:build && pnpm docs:verify`;
- `grep -rn "api-playground" --exclude-dir=node_modules --exclude-dir=dist .` знаходить лише посилання на зовнішній
  репозиторій і історію;
- `make new-project` з `PROFILE=base` і `full` — **із закоміченого стану кроку C**: `new-project` бере дерево через
  `git archive HEAD`, тож перевірка незакоміченого видалення перевіряє старе дерево (або ручний прогін `profiles.yml`
  на гілці C);
- вручну: зовнішній playground із записаного SHA працює проти коміту C, запущеного **командою з README**
  (`APP_ENV=local DOC_PAGE=true make dev-backend`).

## Ризики

- **Розходження формату.** Зміна серіалізатора без підвищення `version` ламає зовнішній клієнт. Зменшують явні поля,
  фікстура з тестом в обох репозиторіях і правило в `documentation/backend/routing.md`; синхронізація фікстури між
  репозиторіями — ручна.
- **Публічний dev-стенд.** Карта API доступна будь-кому, хто знає адресу, якщо проксі не обмежує доступ.
- **Незакомічена зміна** в зовнішньому репозиторії — робота лише в окремому worktree.
- **Старі `.env`** зберігають `DOC_PAGE=true`: зменшують примітка для оновлення й попередження в лозі; автоматично
  наявний `.env` не змінюємо.

## Рішення, прийняті після рев'ю (2026-12-11)

1. Менеджер пакетів зовнішнього репозиторію — **pnpm**.
2. Історія — **один імпорт-коміт** з повним SHA джерела; повна історія лишається в монорепо.
3. Dev-стенд — **обмеження на проксі**, без токена в ядрі. Розгортання playground — лише same-origin проксі; CORS для
   `/doc/routes` — окрема фіча, якщо знадобиться прямий режим.
4. Allowlist — `local`, `development`, `dev`, лише явний `APP_ENV`; **`test` не додається**.
5. Зовнішній репозиторій — в **окремому worktree**; перенесення незакоміченої зміни `TestForm.vue` узгоджується з
   власником окремо, до кроку B.

## Наслідок для Ф7 і Ф5

Ф7 передбачав замінити HTTP-частину playground на OpenAPI UI (Ф5), а винесення переносить playground цілком. У плані
спрощення:

- Ф7: пункт про `api-playground` замінити посиланням на цей план;
- Ф5: OpenAPI лишається як окремий вихід ядра (`openapi.json` + UI в dev), а не заміна playground. Джерело для обох —
  той самий серіалізатор маршрутів; `/doc/routes` покриває ще й WS, яких OpenAPI не описує.
