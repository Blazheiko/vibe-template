# Бекенд: `app/` → `vendor/` — task list

**Статус:** завершено 2026-12-12: PR 1 → feat-429 (#1256), 2 → feat-430 (#1258), 3 → feat-431 (#1259), 3a → feat-432 (#1257), 4 → feat-433 (#1260), 5 → feat-434 (#1261), 6 → feat-435 (#1262), 7 → feat-436 (#1263), 8 → feat-437 (#1264), 9 → feat-438 (#1265); реєстрація — #1255; виправлення за рев'ю — feat-439 (#1266), feat-440 (#1267), feat-441 (#1269), feat-442 (#1268), feat-443 (#1270), feat-444 (#1271). План і обґрунтування —
[`backend-app-vendor-split.md`](./backend-app-vendor-split.md) (редакція 8); тут лише порядок робіт і
критерії готовності. Шляхи й кількості — на момент написання, шукати за змістом. Номери кроків
(0, A–G) і пунктів — як у плані.

Кожен PR — одна фіча (solo mode, [`docs/agents/workflow.md`](../agents/workflow.md)): гілка від
`origin/dev`, `./init.sh` перед кодом, `feature-state/<feat-id>/progress.md`, PR у `dev` з merge
commit, останній коміт переносить рядок в архів.

## Загальні правила для кожного PR

- [ ] `git mv` окремим комітом від правок імпортів (`git log --follow` лишається читабельним).
- [ ] Усе, що називає змінений шлях, — у тому ж PR: імпорти (`#app/*`, `#vendor/*`, відносні),
      маніфести `modules/*/module.json` (файли й слоти; файл у папці модуля не дублюється
      пофайловим записом), точки складання (`index.ts`, `app/start/`, `http-routes.ts`,
      `ws-routes.ts`, `jobs/index.ts`), `architecture/layering.spec.ts`, `eslint.config.ts`
      (`no-restricted-imports`, списки файлів за шляхами, напр. рядки ~268–275 і ~300–317),
      **власні ESLint-правила `scripts/eslint-rules/*.mjs`** (шляхи в regex і повідомленнях, напр.
      `no-brand-cast.mjs` → `app/domain`) з їх тестами, `scripts/gen-resource.mjs` і документація
      (див. наступний пункт).
- [ ] Документація, що називає змінений шлях, — у тому ж PR:
    - `documentation/**` (uk + en) — **усі** сторінки, не лише названі в PR (зараз 78 сторінок,
      642 згадки шляхів, що переїжджають; серед них `guide/*`, `backend/*`,
      `reference/glossary.md`);
    - `packages/backend/README.md` — розділи Architecture / Layer Responsibilities, Project
      Structure, Adding a New HTTP Endpoint, Path Aliases, HTTP Routes (53 згадки);
    - **кожен** ADR, що називає змінений шлях (зараз 0001, 0002, 0003, 0005, 0006, 0007);
    - skills `.claude/skills/{backend-feature,scheduled-job}`: шляхи, **`description` у
      frontmatter** (за ним skill вибирається) і **правила**, що спираються на структуру (куди
      класти файл, що не можна імпортувати) — не лише заміна шляху; `evals/evals.json`, якщо
      називає шлях;
    - `AGENTS.md` і `docs/agents/*`, якщо називають змінений шлях або правило структури;
    - розділи, що описують модель (таблиця «vendor/ and app/ split», Project Structure), у
      проміжних PR оновлюються лише шляхами; переписуються в PR 9.
- [ ] Застарілі GitHub-посилання на код (`blob/main/…`, `tree/main/…`) ловить перевірка посилань
      із PR 1 (`pnpm -r test`). Шляхи в backticks (повні `packages/backend/src/…` і короткі
      `app/…`) вона не перевіряє — ручний пошук:
      `git grep -n '<старий шлях>' -- packages scripts modules documentation docs/adr docs/agents .claude/skills AGENTS.md GLOSSARY.md eslint.config.ts ':!documentation/.vitepress/dist'`.
      Skills перевіряються лише так: усі згадки в них короткі (`app/…`, `#app/…`), перевірка
      посилань їх не бачить.
      — порожньо (крім історії в `docs/history/` і планів).
- [ ] Список межі (`VENDOR_TO_APP_BASELINE`, `VENDOR_SPECS_APP_DEPS`) лише скорочується; перенесений
      файл на кінці пари — оновлення шляху в тому ж записі.
- [ ] Маніфести: крім `files` і `slots`, розділ **`inBase`** (базові файли, що містять щось
      модуля) — переміщений файл оновлюється і там. Зараз `inBase` називають шляхи, які
      переїжджають: Sentry — `app/services/observability/error-reporter.ts` (PR 3); OAuth —
      `app/services/auth/oauth-provider-titles.ts` (PR 5); Support —
      `app/services/shared/upload-limits.ts` (PR 6). `config/csp.ts` (Sentry),
      `config/throttle-policies.ts` (Support), `vendor/utils/logger.ts` (Sentry) — `inBase`, які
      змінюються вмістом у PR 3.
- [ ] Якщо PR чіпає файли, слоти або `inBase` маніфестів: **закомітити**, потім
      `make new-project NAME=… PROFILE=base` і `PROFILE=full` (архівує `HEAD`); у **кожному**
      профілі `make check`, старт бекенду й **golden path вручну** (логін, сторінка з даними,
      WS-з'єднання; у `full` — ще функції модулів, яких торкнувся PR); хеш коміту — в evidence.
- [ ] Поведінка не змінюється: наявні спеки зелені без зміни очікувань (крім шляхів імпорту).

**Готово (для кожного PR):** `make check` чистий; за scope `make test-pg` / `make test-redis`
(виконано / пропущено); перевірка посилань на код зелена (у `make check`); за зміни документації
`pnpm docs:build && pnpm docs:verify`; golden path
вручну (логін, сторінка з даними, WS-з'єднання); evidence у `progress.md` і описі PR.

## Перед стартом

- [x] Закомітити план (`backend-app-vendor-split.md`) і цей task list у `dev` окремим PR.
- [x] Завести рядки в `feature_list.json` (по одному на PR нижче, залежності — як у розділах).
- [x] Оновити рядок «Статус» плану: посилання на task list і feat-id.

## PR 1. Крок 0 + крок A: перевірка межі, `validate/` і `state/` → `vendor/` — готово (feat-429, #1256)

Залежності: —.

### Крок 0: перевірка межі

- [x] `architecture/import-graph.ts`: окремий збирач ребер для спек `vendor/` — static
      `import` / `export … from` / `import()` з літералом **плюс** `vi.mock(<літерал>)` і
      `vi.importActual(<літерал>)`; продакшн-граф не змінюється.
- [x] Тести збирача (`import-graph.spec.ts`): `vi.mock('#app/x.js', …)`, `vi.importActual`,
      шаблонний рядок без підстановок, не-літерал (ігнорується або в `nonLiteralImports`).
- [x] Транзитивний обхід для продакшн-коду `vendor/`: шлях `vendor → config|database → … → app`;
      обхід не заходить у `vendor/` (там достатньо прямого ребра).
- [x] `layering.spec.ts`: правило «`vendor/` не імпортує `app/`» на резолвлених шляхах, включно з
      реекспортами й `import type`.
- [x] `VENDOR_TO_APP_BASELINE` з графа, **до кроку A**: 10 прямих пар із 8 продакшн-файлів
      (`http-request-handlers.ts` імпортує три різні checkers — три пари) + 2 непрямі шляхи (CSP,
      WS upgrade) — точні пари / ланцюжки файлів. Перевірити кількість прогоном `collectImports()`.
- [x] `VENDOR_SPECS_APP_DEPS` з графа: для кожної з 29 спек — перелік конкретних файлів `app/`;
      клас **постійний** (збирає застосунок) або **тимчасовий** (з кроком, що прибирає);
      коментар на кожен запис. `scrub-error.pg.test.ts` — дві залежності окремо
      (`error-reporter` — тимчасова, C; `domain/email` — тимчасова, C).
- [x] Перевірка актуальності: запис, якого немає в графі, — помилка; пара / залежність поза
      списком — помилка.
- [x] Негативні контролі на фікстурах: прямий імпорт, `import type`, реекспорт, шлях через
      `config/`, `vi.mock` у спеці поза списком, нова залежність у спеці, що вже має запис.

### Крок 0: перевірка посилань на код у документації

- [x] Тест у `documentation/scripts/verify/` (`node --test`, входить у `pnpm -r test`, тобто в
      `make check`). Джерела: `documentation/**/*.md` без `.vitepress/dist`,
      `packages/backend/README.md`, `docs/adr/*.md`, `.claude/skills/*/SKILL.md`.
- [x] Перевіряються **лише GitHub-посилання на репозиторій шаблону** (`TEMPLATE_REPOSITORY` з
      `scripts/new-project.mjs`): `…/blob/main/<шлях>` і `…/tree/main/<шлях>`, якір `#…`
      відкидається — шлях існує в робочому дереві. Посилання на інші репозиторії — ні.
- [x] Шляхи в backticks (`` `packages/backend/src/…` ``, `` `app/…` ``) **не перевіряються**:
      плейсхолдери (`<name>`, `<timestamp>`, `**`) і майбутні файли туторіалів
      (`features/notes/*`, `features/hello/*`) законно відсутні в дереві.
- [x] У згенерованому проєкті (є `.template.json`) тест **пропускається з причиною**: посилання
      ведуть у шаблон, а `base` вилучає файли модулів (статично 74 цілі, на які лишаються
      посилання, напр. з `architecture.md` на код Support, AI, OAuth).
- [x] **Порядок завантаження тесту:** спершу перевірити `.template.json` у корені й оформити
      пропуск, і лише потім **динамічно** імпортувати `TEMPLATE_REPOSITORY`
      (`await import('../../../scripts/new-project.mjs')` або еквівалент). Статичний імпорт
      заборонено: генератор вилучає `scripts/new-project.mjs` зі згенерованих проєктів
      (`TEMPLATE_ONLY`), і статичний імпорт зламав би завантаження тесту ще до пропуску. Фікстура:
      з `.template.json` і без `scripts/new-project.mjs` — пропуск, не помилка завантаження.
- [x] Виправити 2 наявні биті посилання (кожне в обох локалях) у
      `documentation/backend/repositories.md` і `documentation/en/backend/repositories.md`:
      `app/repositories/auth/oauth-account-repository.ts` і
      `app/repositories/auth/oauth-link-verification-repository.ts` → `app/repositories/oauth/…`.
- [x] Тести самої перевірки (фікстури): битий `blob/main` — помилка; битий `tree/main` — помилка;
      якір відкидається; посилання на інший репозиторій ігнорується; **майбутній файл у backticks**
      (`` `packages/backend/src/app/features/notes/note-service.ts` ``) і плейсхолдер
      (`` `…/migrations/<timestamp>_create_notes/` ``) — не помилка; файл у `.vitepress/dist`
      ігнорується; з `.template.json` у корені фікстури — пропуск.
- [x] Профіль `base` з коміту PR: `make check` зелений, тест посилань звітує «пропущено».

### Крок 0: `AGENTS.md`

- [x] Рядок у розділі про бекенд або «Style, tests, commits»: `vendor/` (ядро) не імпортує
      `app/`, навіть типи; межу перевіряє `architecture/layering.spec.ts`, список наявних
      порушень лише скорочується.

### Крок A: `validate/`, `state/`

- [x] `git mv packages/backend/src/app/validate packages/backend/src/vendor/validation`; злити з
      `vendor/utils/validation/` в одну папку (`ws-message-validator.ts` іде разом — імпортує лише
      `validate` і `vendor/types`).
- [x] `git mv app/state/state.ts vendor/start/state.ts`.
- [x] Імпорти: `#app/validate/*` (13 файлів у `src`), `#app/state/*` (1).
- [x] `layering.spec.ts`: правила, що називали `app/validate`.
- [x] ADR 0001 (шляхи валідатора); `documentation/backend/architecture.md` (таблиця «vendor/ and
      app/ split», uk + en); інші сторінки зі згадками `app/validate` (~26 файлів у документації,
      ADR, skills).
- [x] ADR 0005 / bundle graph: barrel `vendor/validation/index.ts` не тягне ArkType туди, де його
      не було (`make check` → `check-bundle-graph`, `check-cold-start`).
- [x] Вилучити зі списків межі пари `#app/validate`, `#app/state`: з продакшн-списку — 7 прямих
      пар (`server.ts` → `state`; `http-request-handlers.ts` → 3 checkers; `ws-handlers.ts`,
      `flatten-query.ts`, `validate-route-payload.ts` → `validation-error`). Лишаються 3 прямі
      (`logger.ts` і `validate-response.ts` → error-reporter, `execute-httpMiddlewares.ts` →
      kernel) і 2 непрямі. Зі спек — відповідні залежності.

**Готово:** список межі відповідає графу й коротший на пари A; штучні порушення (4 види) валять
`layering.spec.ts`; перевірка посилань зелена (у `base` — пропущена з причиною), штучне посилання
`blob/main/packages/backend/src/app/nope.ts` валить `pnpm -r test`; `make check`;
`pnpm docs:build && pnpm docs:verify`.

## PR 2. Крок B: складання маршрутів і виконання middleware → ядро — готово (feat-430, #1258)

Залежності: PR 1. Незалежний від PR 3.

- [x] Розділити `app/routing/contract-route.ts`: складання HTTP- і WS-маршруту з контракту й схем
      (`RouteItem`), облік `routesWithLocalSchemas` / `hasLocalSchemas` → `vendor/routing/`
      (назва middleware — generic-параметр).
- [x] `git mv` у `vendor/routing/`: `define-raw-route.ts` (`defineRawRoute`), `define-ws-route.ts`
      (`defineRawWsRoute`), `route-response.ts`; злити з `vendor/utils/routing/`.
- [x] `contract-types.ts`: у ядро, якщо назви middleware стають generic-параметром; інакше
      лишається в `app/routing/` (рішення записати в `progress.md`).
- [x] В `app/routing/contract-route.ts` лишаються `defineRoute`, `defineWsRoute`,
      `defineAuthenticatedRoute`, `signedInRoute`, `authenticatedGroup`, `fromResult`,
      `RouteContext`, `WsRouteContext` — тонка обгортка над ядровим складанням.
- [x] `initServer` приймає мапи HTTP- і WS-middleware разом з маршрутами; `index.ts` передає
      `httpMiddlewares` / `wsMiddlewares` з `app/middlewares/kernel.ts`.
- [x] `vendor/utils/middlewares/core/execute-httpMiddlewares.ts` і WS-диспетчер беруть мапи з
      `initServer`, не з `#app/middlewares/kernel`.
- [x] `csrf-guard` лишається в `app/middlewares/`; per-group `session_web` / `csrf_guard` без змін.
- [x] `eslint.config.ts`: `no-restricted-imports` для `define-raw-route` / `define-ws-route` і
      списки файлів-винятків (рядки ~24–31, ~300–317) — на `#vendor/routing/*`.
- [x] Спеки складання через `initServer` з переданими мапами:
    - [x] HTTP: маршрут з `auth_guard` + `can:*` — 401 без сесії, 403 без права, 200 з правом;
    - [x] WS: маршрут з `ws_can:*` — відмова без права, відповідь з правом;
    - [x] обидві падають, якщо `initServer` не передав мапу виконавцю (перевірити тимчасовим
          зламом).
- [x] `scripts/gen-resource.mjs`: шаблони імпортів; `gen-resource.test.mjs`.
- [x] Документація: `routing.md`, `architecture.md`, `adding-a-feature.md` (uk + en); skill
      `backend-feature`; ADR 0005 / 0006 (шляхи).
- [x] Вилучити зі списків межі пари `#app/routing`, `#app/middlewares`.

**Готово:** `make gen-resource ARGS=<tmp>` → `make check` зелений → `make gen-resource ARGS="--remove <tmp>"`;
штучний `defineRawRoute` у фічі валить `make lint`; `route-permissions.spec.ts`,
`ws-routes.spec.ts`, `route-access.spec.ts` зелені без зміни очікувань; нові спеки `initServer`
зелені; `pnpm docs:build && pnpm docs:verify`.

## PR 3. Крок C: залежності межі й рушія scheduler — готово (feat-431, #1259)

Залежності: PR 1. Незалежний від PR 2.

### Порт error-reporter і Sentry

- [x] `git mv app/services/observability/error-reporter{,.spec}.ts vendor/utils/observability/`:
      інтерфейс, `createErrorReporter` і функція реєстрації. Спека переїжджає разом (імпортує
      `createErrorReporter` відносним шляхом) і зберігає всі перевірки, зокрема ізоляцію збою
      одного репортера від інших і `flush`.
- [x] На новий порт перепід'єднати **всіх** споживачів у цьому PR: `vendor/utils/logger.ts`,
      `vendor/utils/validation/validate-response.ts`, `src/index.ts` і
      `app/scheduler/scheduler.ts` (крок D може йти пізніше, тож рушій до нього імпортує порт з
      `#vendor/utils/observability/`).
- [x] Список репортерів зі слотом `error-reporters` → `app/start/error-reporters.ts`; реєстрація в
      ядрі з `app/start/`. До реєстрації логер лише логує (спека).
- [x] Ранній bootstrap Sentry (`import '#app/modules/sentry/bootstrap.js'` до завантаження
      сервера) лишається першим (спека або ручна перевірка порядку імпортів в `index.ts`).
- [x] `git mv app/services/observability/sentry-service{,.spec}.ts app/modules/sentry/`.
- [x] `modules/sentry/module.json`: видалити пофайлові записи `sentry-service*`; слоти `imports` /
      `error-reporters` → `app/start/error-reporters.ts`; **`inBase`**: запис
      `app/services/observability/error-reporter.ts` → новий порт
      `vendor/utils/observability/error-reporter.ts` і/або `app/start/error-reporters.ts` (за тим,
      де лишається згадка репортера); `make verify-modules`.
- [x] Спеки `logger.spec.ts`, `validate-response.spec.ts`, `scrub-error.pg.test.ts` мокають
      ядровий порт; тимчасові записи `error-reporter` з `VENDOR_SPECS_APP_DEPS` видалити.
- [x] `scrub-error.pg.test.ts`: прибрати `import type { NormalizedEmail }` (значення без бренду
      застосунку); якщо не вийде — запис стає постійним з залежністю `app/domain/email.ts`.
- [x] Спека в `full`: логер → зареєстрований порт → Sentry-репортер → мокнутий `@sentry/node`
      (`captureException` з очищеною помилкою).

### Утиліти рушія

- [x] `git mv` `services/shared/redis-lease{,.spec,.redis.test}.ts` і
      `services/shared/redis-ttl.redis.test.ts` → `vendor/utils/redis/`.
- [x] `git mv` `services/shared/{checkpoint,purge-counts}.ts` → `vendor/utils/db/`.
- [x] Імпорти (redis-lease ~15, checkpoint ~9, purge-counts ~11 файлів, включно з
      `scripts/purge-llm-prompts-cli.ts`).

### Непрямі шляхи

- [x] CSP: чиста функція URL WebSocket від `appConfig` у `config/`; її імпортують `config/csp.ts`
      і `services/communication/get-ws-url-service.ts`; `CSP_HEADERS` лишаються обчисленими під
      час імпорту. `config/csp.ts` — в `inBase` маніфесту Sentry (`CSP_SENTRY_ORIGIN`); origin
      Sentry у `connect-src` з'являється лише за явного `CSP_SENTRY_ORIGIN`, сама наявність
      модуля заголовок не змінює. Перевірка: `connect-src` містить URL WebSocket (як до зміни) в
      обох профілях; у `full` з заданим `CSP_SENTRY_ORIGIN` — і Sentry-origin; без змінної — ні
      (`server-csp.spec.ts` або ручна перевірка заголовка).
- [x] WS upgrade: `wsUpgradeShared` → окремий файл конфігурації без імпорту `config/auth.ts`;
      `vendor/utils/rate-limit/upgrade-rate-limit.ts` імпортує його.
    - [x] одна дефініція; `config/throttle-policies.ts` включає її в реєстр `throttlePolicies`;
    - [x] помилки reader `WS_UPGRADE_SHARED_RATE_LIMIT_MAX` / `_WINDOW_MS` потрапляють у
          `throttlePolicyConfigError` (або в окрему помилку, яку перевіряє
          `app/start/validate-runtime-config.ts`);
    - [x] `config/throttle-policies.ts` — в `inBase` маніфесту Support: маніфест не видаляє
          `supportChatUser` і `supportOpenChatUser`, тож у **обох** профілях вони лишаються в
          реєстрі з дефолтними значеннями. Перевірка: реєстр валідний (унікальні `scope`,
          `wsUpgradeShared` у ньому) і `base` стартує без модуля Support.
- [x] Спеки: `WS_UPGRADE_SHARED_RATE_LIMIT_MAX=abc` і дубльований `scope` → помилка стартової
      перевірки.
- [x] Вилучити обидва непрямі шляхи з `VENDOR_TO_APP_BASELINE`.

### Документація

- [x] `architecture.md`, `configuration.md` (CSP, throttle-політики), `modules.md` (слот
      `error-reporters`), сторінка Sentry — uk + en.

**Готово:** у списку межі немає непрямих шляхів і записів `error-reporter`;
`app/services/observability/` порожня; `make check`; `make test-redis`, `make test-pg` (виконано /
пропущено); бекенд з `WS_UPGRADE_SHARED_RATE_LIMIT_MAX=abc` не стартує (вручну); профілі з коміту
PR: `base` збирається й стартує без Sentry і Support, реєстр політик валідний в обох; `full` —
спека шляху до Sentry зелена, `error-reporter.spec.ts` зелена в `vendor/utils/observability/`;
`pnpm docs:build && pnpm docs:verify`.

## PR 3a. Окрема зміна: видалити `browser-language` — готово (feat-432, #1257)

Залежності: —. Має бути змержена до закриття E.

- [x] Видалити `app/services/shared/browser-language{,.spec}.ts` (продакшн-споживачів немає).
- [x] Згадки в документації, якщо є.

**Готово:** `make check`.

## PR 4. Крок D: рушій scheduler → `vendor/scheduler/` — готово (feat-433, #1260)

Залежності: PR 3.

- [x] `git mv` `app/scheduler/{scheduler,schedule,job,job-lease,scheduler-state}.ts` з їх
      `.spec.ts`, `.redis.test.ts`, `scheduler-shutdown.pg.test.ts` → `vendor/scheduler/`.
- [x] В `app/scheduler/` лишаються `app-scheduler.ts` і `jobs/`; слот `jobs` маніфестів не
      змінюється.
- [x] Імпорти: `config/scheduler.ts`, `config/auth-token-cleanup.ts`,
      `config/notifications-retention.ts`, `features/*/jobs.ts`, `modules/ai/jobs.ts`, `index.ts`
      (~18 файлів).
- [x] `layering.spec.ts`: «the scheduler does not import repositories» і «readiness does not
      depend on the scheduler» охоплюють `vendor/scheduler/`; правило межі — рушій не імпортує
      `app/`.
- [x] `documentation/backend/scheduler.md` (uk + en, «Adding a job»).
- [x] Skill `scheduled-job`: `description` у frontmatter («(app/scheduler)», «app/scheduler/jobs»)
      — рушій у `vendor/scheduler/`, jobs у `app/scheduler/jobs/`; крок 1, критерій «the service
      imports no `app/scheduler`» → не імпортує ні `app/scheduler`, ні `vendor/scheduler`; згадки
      `PurgeCounts` / `checkpoint` — з `vendor/utils/db/` (PR 3).

**Готово:** `make check`; `make test-redis`, `make test-pg` (виконано / пропущено); тестова job за
оновленим skill додається й проходить `make check` (потім прибирається); профілі з коміту PR
(`ai` реєструє job у `full`); `pnpm docs:build && pnpm docs:verify`.

## PR 5. Крок E1: `app/shared/` — domain, errors, http, auth + MFA — готово (feat-434, #1261)

Залежності: PR 2, PR 3.

- [x] `layering.spec.ts`: шари всередині `app/shared/<домен>/` за суфіксом файлу (як у фічах);
      `app/shared/` не імпортує **опційні модулі** (`app/modules/*`). Заборону імпорту фіч не
      додавати: `services/auth/{new-sign-in-notice,sign-in-method-notice}.ts` імпортують
      `features/notifications/index.ts` і переїжджають у `app/shared/auth/` у цьому PR. Імпорт фічі
      з `app/shared/` — лише через публічний вхід фічі (`index.ts`), як зараз.
- [x] `git mv app/domain app/shared/domain` (споживачі також `database/schema.ts`,
      `database/ids.ts`, `database/modules/oauth.ts`); `domain/*-call-sites.spec.ts` — разом.
- [x] `services/shared/{errors,app-error-payload,apply-service-status,report-app-error}.ts` +
      `controllers/shared/controller-error.ts` → `app/shared/errors/`; union `AppError` цілий.
- [x] `controllers/shared/{audit-actor,require-user-id}.ts` → `app/shared/http/`.
- [x] `services/auth` + `repositories/auth` → `app/shared/auth/`; `mfa/` + `services/shared/secret-box`
      → `app/shared/auth/mfa/`; код, який використовує лише `features/mfa`, — у фічу.
- [x] `config/auth.ts` → `sms-providers` за новим шляхом.
- [x] `modules/oauth/module.json` `inBase`: `app/services/auth/oauth-provider-titles.ts` → новий
      шлях у `app/shared/auth/`.
- [x] Експорти barrel `repositories/index.ts` для auth — на нові шляхи (barrel поки лишається).
- [x] `ports/types.ts` — імпорти за новими шляхами.
- [x] Генератор: шаблони імпортів `errors`, `require-user-id`, `audit-actor`.
- [x] `scripts/eslint-rules/no-brand-cast.mjs`: regex дозволених модулів
      `/packages/backend/src/app/domain/` (рядки ~24, ~53) → `app/shared/domain/`; повідомлення
      (рядки ~96, ~98) і коментар; тест правила (`no-brand-cast.test.mjs`) — приведення в
      `app/shared/domain/` дозволене, у фічі — помилка. Без цього `make lint` падає на всіх
      конструкторах брендів.
- [x] `eslint.config.ts`: списки файлів за шляхами `app/{services,middlewares,routes,websocket}/…`
      (рядки ~268–275) — для файлів, що переїжджають у цьому PR.
- [x] Skill `backend-feature`: рядок про `local/no-brand-cast` поза `app/domain` →
      `app/shared/domain`; `#app/services/shared/errors.js` → `app/shared/errors/`;
      `#app/services/auth/session-guard.js` → `app/shared/auth/`.
- [x] Skill `scheduled-job`, крок 1: сервіс job більше не в `app/services/<domain>/` (папки немає
      після E) — нове правило: у фічі (`app/features/<name>/<job>-service.ts`), у спільному домені
      (`app/shared/<домен>/<job>-service.ts`) або в модулі (`app/modules/<name>/`). Перевірити за
      «Adding a job» у `scheduler.md` (uk + en), оновити разом.
- [x] Документація: `architecture.md`, `adding-a-feature.md`, `errors`/`auth`/`mfa` сторінки
      (uk + en); skill `backend-feature`.

**Готово:** у `app/` немає `domain/`, `controllers/`; `make check`; `make test-pg` /
`make test-redis`; профілі з коміту PR; згенерована фіча проходить `make check`;
`pnpm docs:build && pnpm docs:verify`.

## PR 6. Крок E2: audit, user, notifications, communication, решта `services/shared/` — готово (feat-435, #1262)

Залежності: PR 5, PR 3a (критерій «`services/shared/` порожня»).

- [x] `services/audit` + `repositories/audit` → `app/shared/audit/` (споживачі також
      `scripts/seed/*`, `scheduler/jobs/`).
- [x] `services/user` + `repositories/user` + `transformers/user-transformer` → `app/shared/user/`;
      `transformers/index.ts` прибрати, імпорт напряму.
- [x] `services/notifications` → `app/shared/notifications/` (снапшоти email — разом).
- [x] `repositories/communication/user-online-repository.ts` →
      `app/shared/communication/user-online-repository.ts`.
- [x] `services/shared/upload-limits.ts` → `app/shared/http/upload-limits.ts`; записи спек vendor,
      що її імпортують, — оновлення шляху; `modules/support/module.json` `inBase`
      (`KB_ARTICLE_MAX_BODY_BYTES`, `KB_SCREENSHOT_MAX_FILE_BYTES`) — новий шлях.
- [x] `services/shared/transaction-result.ts` → `app/shared/db/transaction-result.ts`.
- [x] `app/services/storage-object-replacement.pg.test.ts` (у корені `services/`) — до
      власника коду, який тестує.
- [x] Експорти barrel `repositories/index.ts` — на нові шляхи.

**Готово:** у `app/` немає `transformers/`; `app/services/shared/` порожня (з PR 3a);
`make check`; `make test-pg` / `make test-redis`; `pnpm docs:build && pnpm docs:verify`.

## PR 7. Крок E3: AI, OAuth, barrel репозиторіїв — готово (feat-436, #1263)

Залежності: PR 6.

- [x] `services/ai` + `repositories/ai` → `app/modules/ai/`; `services/actions/types.ts` → туди ж
      (разом з єдиним споживачем `services/ai/types.ts`).
- [x] `modules/ai/module.json`: видалити записи `services/ai/`, `repositories/ai/` (папку модуля
      маніфест уже охоплює); окремих записів для перенесених файлів не додавати.
- [x] Імпорти: `features/llm-usage`, `features/prompts`, `features/support`,
      `scheduler/jobs/llm-prompt-retention.ts`, `scripts/purge-llm-prompts-cli.ts`.
- [x] `repositories/oauth` → за маніфестом oauth (`app/modules/oauth/` або `features/oauth/`);
      маніфест — без дублювання шляхів.
- [x] Прибрати `repositories/index.ts`: споживачі імпортують з папки власника; слоти
      `repositories` маніфестів **AI і OAuth** — на нову точку складання або прибрати, якщо
      споживачі імпортують репозиторій модуля напряму.
- [x] `layering.spec.ts`: правила, що називали `app/repositories`, `app/services/ai`.
- [x] Документація: `modules.md`, сторінки AI / OAuth (uk + en).

**Готово:** у `app/` немає `repositories/`; у `services/` лишаються лише `communication/` і
`admin/`; `make verify-modules`; профілі з коміту PR: `base` збирається й стартує без AI (файли
`actions/types` вилучено), `full` — AI-маршрути й job працюють; `make check`; `make test-pg`;
`pnpm docs:build && pnpm docs:verify`.

## PR 8. Крок F: `app/http/`, `app/realtime/` — готово (feat-437, #1264)

Залежності: PR 2, PR 7.

- [x] `app/routes/` + `app/middlewares/*` + `app/routing/` (обгортка `defineRoute` /
      `authenticatedGroup`) → `app/http/`.
- [x] `http-routes.ts`: слоти маніфестів (`imports`, `routes`); `scripts/gen-resource.mjs`
      (фіксований шлях `app/routes/http-routes.ts`) і `gen-resource.test.mjs`.
- [x] `ws-routes.ts`: два слоти маніфесту Support (`imports` з `supportModuleWsRoutes`,
      `ws-routes`).
- [x] Записи `VENDOR_SPECS_APP_DEPS` і `vi.mock`, що називають `#app/routes/{http,ws}-routes.js`,
      — оновлення шляху.
- [x] `app/websocket/` (з `ws-connection-registry`) + `services/communication/` +
      `services/admin/` → `app/realtime/`; імпорт `user-online-repository` з
      `app/shared/communication/`.
- [x] `config/csp.ts`, `index.ts` — імпорти за новими шляхами.
- [x] `eslint.config.ts`: шляхи `app/routing` у повідомленнях.
- [x] `layering.spec.ts`: правила для `app/http/`, `app/realtime/`; прибрати правила старих папок.
- [x] Документація: `architecture.md`, `routing.md`, `websocket`-сторінки, `adding-a-feature.md`
      (uk + en); skill `backend-feature`.

**Готово:** корінь `app/` — `features`, `modules`, `shared`, `http`, `realtime`, `scheduler`,
`ports`, `start`; `VENDOR_TO_APP_BASELINE` порожній, у `VENDOR_SPECS_APP_DEPS` лише постійні
записи; `make verify-modules`; профілі з коміту PR (у `full` WS-маршрути Support зареєстровані);
`make gen-resource` → `make check`; `make test-pg` / `make test-redis`; golden path вручну (HTTP і
WS); `pnpm docs:build && pnpm docs:verify`.

## PR 9. Крок G: документація архітектури — готово (feat-438, #1265)

Залежності: PR 4, PR 8 (описує кінцеву структуру, включно з рушієм scheduler у `vendor/`).

- [x] `documentation/backend/architecture.md` (uk + en): таблиця «vendor/ and app/ split» і опис
      шарів — нова структура (ядро: `start`, `routing`, `validation`, `scheduler`, `utils`;
      застосунок: `features`, `modules`, `shared`, `http`, `realtime`, `scheduler/jobs`, `ports`,
      `start`); межа `vendor → app` і як її перевіряє `layering.spec.ts`.
- [x] `packages/backend/README.md`: Architecture / Layer Responsibilities і Project Structure —
      нове дерево й межа; Adding a New HTTP Endpoint — за новими шляхами або посилання на
      `adding-a-feature.md`.
- [x] `documentation/guide/project-structure.md`, `guide/how-backend-works.md` (uk + en).
- [x] Терміни «ядро» (`vendor/`), `app/shared/`, `app/realtime/`, «точка складання» —
      `GLOSSARY.md` і `documentation/reference/glossary.md` (uk + en), якщо їх немає.
- [x] `AGENTS.md`: рядок про структуру бекенду — `vendor/` (ядро) і `app/` (`features`, `modules`,
      `shared`, `http`, `realtime`, `scheduler/jobs`, `start`), з посиланням на
      `documentation/backend/architecture.md`.
- [x] Skills `backend-feature`, `scheduled-job`: прочитати цілком проти нової структури (не лише
      grep шляхів): правила розміщення файлів і заборони імпортів відповідають `layering.spec.ts`.

**Готово:** перевірка посилань зелена; опис структури в `architecture.md`, README і
`project-structure.md` збігається з деревом `packages/backend/src` (вручну за `ls`);
`pnpm docs:build && pnpm docs:verify`.

## Закриття

Реалізація завершена, коли прийнято **всі** заплановані PR: 1, 2, 3, 3a, 4, 5, 6, 7, 8, 9. Гілки
робіт незалежні: PR 4 (scheduler) іде паралельно з E і може змержитися після PR 8, а PR 8 — до
PR 4. PR 9 чекає обох, тож критерій — приймання PR 9 (після PR 4 і PR 8).

- [x] Приймання PR 4, PR 8 і PR 9 виконано (разом з усіма попередніми).
- [x] Статус плану й цього task list — «завершено» з feat-id і номерами PR.

### Подальші роботи (не умова закриття)

- Відкриті питання плану: спеки `vendor/`, що збирають застосунок (лишити постійними винятками чи
  перенести в інтеграційні тести поза `vendor/`); `ports/` → `modules/`. Рішення — окремими
  рядками в `feature_list.json` або ADR.
- Release PR `dev` → `main` з повним CI — за звичайним циклом релізу (AGENTS.md), не частина
  цього плану. Рекомендовано одразу після PR 9: документація посилається на `blob/main`, і до
  релізу нові шляхи на GitHub дають 404 (ризик плану, прийнятий).
- Доменні поняття в `vendor/types/types.d.ts`: `UserConnection` (`isAdminChannelSubscribed`,
  `staffAccessDeadline`, `mfaStale`) і `Auth` (`getMfaTicketCookie`, `planLogin` / `activateLogin`)
  описують адмінський канал, MFA і вхід застосунку — винести в типи `app/` за портом ядра.
- Транзитивна перевірка спек `vendor/`: зараз рахуються лише прямі імпорти й `vi.mock` спеки;
  ланцюг спека → `test-support/` → `app/` не перевіряється.
- Три інтеграційні спеки в `VENDOR_SPECS_APP_DEPS` (`upload-limits.transport.spec.ts`,
  `logout-all.redis.test.ts`, `session-store.redis.test.ts`): перенести в інтеграційні тести
  поза `vendor/` або залишити постійними винятками (див. відкриті питання вище).
- `app/ports` → `app/modules`: порти модулів як вхід модуля, без окремої папки.
- Скоротити `SHARED_UNSUFFIXED_SERVICES` (13 файлів `app/shared`, що працюють як сервіси без
  суфікса): перейменувати на `*-service.ts` або розділити на сервіс і хелпер (feat-441 залишив
  список без змін).

## Порядок

```
PR 1 (0+A) ─┬─► PR 2 (B) ──────────────────────────────────────────────┐
            │                                                          ▼
            └─► PR 3 (C) ─┬─► PR 5 (E1) ─► PR 6 (E2) ─► PR 7 (E3) ─► PR 8 (F) ─┐
                          │                                                     ▼
                          └─► PR 4 (D) ─────────────────────────────────────► PR 9 (G)
PR 3a (browser-language) — будь-коли, до PR 6 (залежність PR 6)
PR 5 також чекає PR 2; закриття — після PR 9 (чекає PR 4 і PR 8)
```

PR 2 і PR 3 незалежні; PR 5 чекає обох (`contract-route` в `app/` імпортує `errors`, що
переїжджають в E1). PR 4 можна робити паралельно з E.
