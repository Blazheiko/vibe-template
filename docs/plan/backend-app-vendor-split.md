# Бекенд: системна логіка з `app/` у `vendor/`, групування `app/`

**Статус:** завершено 2026-12-12: feat-429 (PR 1, #1256), feat-430 (B, #1258), feat-431 (C, #1259), feat-432 (browser-language, #1257), feat-433 (D, #1260), feat-434…436 (E1–E3, #1261–#1263), feat-437 (F, #1264), feat-438 (G, #1265); порядок робіт і критерії — [task list](./backend-app-vendor-split-tasks.md). Редакція 2 — після рев'ю плану (перевірка
межі першою, звужений крок C, політика автентифікації й `AppError` лишаються в `app/`). Редакція 3 —
після другого рев'ю (другий непрямий шлях, правила списку для тестів і перейменувань, явні
призначення для E, точний склад кроку B, профілі з коміту PR, рішення щодо CSP). Редакція 4 —
після третього рев'ю (тимчасові винятки спек з конкретними залежностями, маніфести без дублювання
шляхів, стартова перевірка `wsUpgradeShared`, наскрізні сценарії складання в B і C, місце слоту
`error-reporters`). Редакція 5 — після четвертого рев'ю (друга залежність `scrub-error.pg.test.ts`,
місце `user-online-repository`, обидві таблиці маршрутів у F). Редакція 6 — документація: README
бекенду, глосарій і всі ADR у правилі шляхів, автоматична перевірка посилань на код (крок 0),
крок G (документація архітектури), ризик посилань на `blob/main`. Редакція 7 — skills (`description`, правила розміщення),
`AGENTS.md` (межа в кроці 0, структура в G), власні ESLint-правила (`no-brand-cast` в E). Редакція 8 — перевірка посилань: лише GitHub-посилання,
звірка з деревом шаблону (пропуск у згенерованому проєкті), шляхи в backticks не перевіряються. Кроки
нижче —
кандидати в рядки `feature_list.json`, кожен крок — одна фіча й один PR (крок E — кілька).

## Проблема

`packages/backend/src/app/` має містити лише код застосунку (фічі, модулі, доменні правила, політику
доступу), а `vendor/` — ядро (сервер, складання маршрутів, валідація, виконання middleware, сесії,
rate limit, логер, рушій scheduler). Зараз межа порушена в обидва боки.

**1. `vendor/` залежить від `app/`.**

Прямі імпорти з 8 продакшн-файлів — 10 пар файлів (`http-request-handlers.ts` імпортує три
різні checkers):

| Файл vendor                                                | Імпорт з `app/`                                   |
| ---------------------------------------------------------- | ------------------------------------------------- |
| `vendor/start/server.ts`                                   | `app/state/state`                                 |
| `vendor/utils/logger.ts`                                   | `app/services/observability/error-reporter`       |
| `vendor/utils/validation/validate-response.ts`             | `app/services/observability/error-reporter`       |
| `vendor/utils/network/http-request-handlers.ts`            | `app/validate/checkers/{cookie,header,parameter}` |
| `vendor/utils/network/ws-handlers.ts`                      | `app/validate/errors/validation-error`            |
| `vendor/utils/validation/flatten-query.ts`                 | `app/validate/errors/validation-error`            |
| `vendor/utils/validation/validate-route-payload.ts`        | `app/validate/errors/validation-error`            |
| `vendor/utils/middlewares/core/execute-httpMiddlewares.ts` | `app/middlewares/kernel`                          |

Непрямі шляхи через `config/`, які пряма перевірка пропускає (за `collectImports()` за правилом
кроку 0):

| Шлях                                                                                                                                      | Що ядру треба насправді                          | Хто прибирає |
| ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ------------ |
| `vendor/utils/network/http-response-handlers.ts` → `config/csp.ts` → `app/services/communication/get-ws-url-service.ts`                   | URL WebSocket для `connect-src`                  | крок C       |
| `vendor/utils/rate-limit/upgrade-rate-limit.ts` → `config/throttle-policies.ts` → `config/auth.ts` → `app/services/auth/sms-providers.ts` | лише політика `throttlePolicies.wsUpgradeShared` | крок C       |

Через `database/` шляхів у `app/` немає.

29 тестових файлів `vendor/` згадують `#app/*` (16 у `vendor/start/`, решта в
`vendor/utils/{routing,network,validation,session,errors}` і `logger.spec.ts`): транспортні й
серверні спеки збирають застосунок, щоб перевірити ядро на реальних маршрутах. З них 22 мають
резолвлені ребра за чинним `extractImports()`; ще 7 посилаються на `app/` лише через
`vi.mock('#app/…')`, які екстрактор не збирає (найчастіше `#app/routes/http-routes.js` і
`#app/routes/ws-routes.js`).

**2. В `app/` лежить системний код:** `validate/` (адаптер валідатора, checkers,
`ValidationError`), складання маршрутів у `routing/`, рушій `scheduler/`, `state/`, загальні
утиліти в `services/shared/` (Redis-лізинг, checkpoint).

**3. В `app/` дві структури одночасно.** Фічі (`features/<name>/`) містять усі шари свого домену,
а поруч лишились шарові папки `services/`, `repositories/`, `transformers/`, `controllers/` з кодом,
яким користуються кілька фіч.

## Принципи

1. **Межа перевіряється з першого PR.** `vendor/` не імпортує `app/` (резолвлені шляхи, включно з
   реекспортами й імпортами типів). Наявні порушення зафіксовані точними парами файлів, і кожен PR
   скорочує список; новий запис у нього — помилка.
2. **У `vendor/` іде механізм, у `app/` — політика.** Ядро складає маршрути, валідує і виконує
   middleware; які middleware існують, у якому порядку стоять `auth_guard` і `can:*`
   (`authenticatedGroup`), які коди й HTTP-статуси має `AppError` — рішення застосунку, вони
   лишаються в `app/`.
3. **Залежності передаються там, де ядро вже отримує їх від застосунку**, а не новими глобальними
   `register*()`: `initServer` уже отримує маршрути з `index.ts`, тож мапи HTTP- і WS-middleware
   передаються туди ж. Нова точка реєстрації — лише якщо ядро не має вхідного виклику (порт
   error-reporter для логера).
4. **Переносити те, що має споживача в ядрі.** Утиліта йде у `vendor/`, коли її імпортує код ядра
   (сервер, логер, рушій scheduler), а не тому, що вона «загальна».
5. **Власник — за доменом і профілем.** Код, який профіль `base` вилучає разом з модулем
   (`modules/*/module.json`), лишається у власності модуля. Код однієї фічі — у фічі. Код кількох
   фіч — в `app/shared/`.
6. **Шлях змінюється разом з усім, що його називає**, в одному PR: маніфести модулів
   (`modules/*/module.json`: файли й слоти), точки складання (`index.ts`, `app/start/`,
   `http-routes.ts`, `jobs/index.ts`), правила `architecture/layering.spec.ts`, ESLint
   (`eslint.config.ts` і власні правила `scripts/eslint-rules/*.mjs` — напр. `no-brand-cast.mjs`
   дозволяє приведення до бренду лише за regex `app/domain/`), генератор `scripts/gen-resource.mjs`,
   документація й skills. Документація — це:
    - `documentation/**` (uk + en): зараз 78 сторінок (39 на локаль) і 642 згадки шляхів, що
      переїжджають, — не лише сторінки, названі в кроках; серед них `guide/*`
      (getting-started, first-endpoint, how-backend-works, project-structure, csrf,
      http-request/response), `backend/*` і `reference/glossary.md`;
    - `packages/backend/README.md` (53 згадки: розділи Architecture / Layer Responsibilities,
      Project Structure, Adding a New HTTP Endpoint, Path Aliases, HTTP Routes);
    - **кожен** ADR, що називає змінений шлях (зараз 0001, 0002, 0003, 0005, 0006, 0007);
    - skills `.claude/skills/{backend-feature,scheduled-job}`: шляхи, `description` у frontmatter
      і правила, що спираються на структуру (напр. `scheduled-job` кладе сервіс job в
      `app/services/<domain>/`, якої після E немає);
    - `AGENTS.md`: межа `vendor → app` (крок 0) і структура бекенду (крок G).

    Застарілі GitHub-посилання на код ловить перевірка з кроку 0 (п. 6); шляхи в backticks (повні й короткі) — ручний grep у кожному PR.

7. Кожен крок — переміщення без зміни поведінки; `make check` зелений після кожного.

## Інвентаризація `app/`

| Папка                            | Вміст                                                                    | Рішення                                                                                                                                                                                                         |
| -------------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `features/`                      | 12 фіч                                                                   | лишається                                                                                                                                                                                                       |
| `modules/`                       | ai, oauth, push, sentry, support                                         | лишається; `services/observability/sentry-service` → `modules/sentry/` (C)                                                                                                                                      |
| `validate/`                      | adapters (ArkType), checkers, errors, `ws-message-validator`             | → `vendor/validation/` (A)                                                                                                                                                                                      |
| `state/`                         | `{ listenSocket }`, читає лише `vendor/start/server.ts`                  | → `vendor/start/` (A)                                                                                                                                                                                           |
| `routing/`                       | `define*Route`, `route-response`, `contract-types`, `contract-route`     | складання й валідація → `vendor/routing/`; `defineRoute`/`authenticatedGroup` лишаються (B)                                                                                                                     |
| `middlewares/`                   | kernel, csrf-guard, permission-guard, ws-permission-guard                | kernel — мапи, що передаються в `initServer` (B); усе → `app/http/` (F)                                                                                                                                         |
| `controllers/shared/`            | controller-error, require-user-id, audit-actor                           | лишаються в `app/` → `app/shared/http/` (E): мапінг `AppError` і політика                                                                                                                                       |
| `services/shared/`               | errors, redis-lease, checkpoint, purge-counts, secret-box, upload-limits | redis-lease, checkpoint, purge-counts → vendor (C); errors → `app/shared/errors/`, secret-box → з MFA, upload-limits → `app/shared/http/`, transaction-result → `app/shared/db/` (E); browser-language видалити |
| `services/observability/`        | error-reporter (порт + слот модулів), sentry-service                     | порт → vendor, список репортерів (слот `error-reporters`) → `app/start/error-reporters.ts`, sentry-service → `app/modules/sentry/` (C)                                                                          |
| `scheduler/`                     | рушій + `app-scheduler.ts` + `jobs/`                                     | рушій → `vendor/scheduler/` (D); конфігурація й jobs лишаються                                                                                                                                                  |
| `services/ai`, `repositories/ai` | AI-провайдер, адаптери, usage                                            | власність модуля AI (маніфест `base` їх вилучає) → `modules/ai/` (E)                                                                                                                                            |
| `services/*` (решта)             | auth, audit, communication, notifications, user, admin, actions          | → `app/shared/` (E), communication/admin → `app/realtime/` (F)                                                                                                                                                  |
| `repositories/` (решта)          | user, auth, audit, communication, oauth + barrel `index.ts`              | → `app/shared/` або власник (E)                                                                                                                                                                                 |
| `transformers/`                  | `user-transformer` + barrel                                              | → `app/shared/user/` (E)                                                                                                                                                                                        |
| `domain/`                        | ids, secrets, email, wire                                                | → `app/shared/domain/` (E)                                                                                                                                                                                      |
| `routes/`                        | `http-routes.ts`, `ws-routes.ts`, спеки маршрутів                        | → `app/http/` (F)                                                                                                                                                                                               |
| `websocket/`                     | coordinator, registry, session-auth, role-sync                           | → `app/realtime/` (F); `ws-connection-registry` теж: закриття за токеном сесії, застарілі ролі                                                                                                                  |
| `ports/`                         | порти модулів                                                            | лишається; перенос у `modules/` відкладено                                                                                                                                                                      |
| `start/`                         | реєстрація хуків ядра, `validate-runtime-config`                         | лишається                                                                                                                                                                                                       |

### Хто користується спільним кодом (продакшн-імпорти)

| Модуль                             | Споживачі                                                                |
| ---------------------------------- | ------------------------------------------------------------------------ |
| `services/shared/errors`           | 13 фіч, guards, `contract-route`, services admin/auth/notifications/user |
| `services/auth`                    | 7 фіч, guards, websocket, start, `config/auth.ts`, seed                  |
| `services/audit`                   | 6 фіч, `ports/types`, `controllers/shared`, scheduler/jobs, seed         |
| `services/communication`           | 5 фіч, websocket, services admin/auth/user, `config/csp.ts`, `index.ts`  |
| `services/notifications`           | auth, mfa, oauth, services/auth                                          |
| `services/user`                    | account, admin, permission-guard, websocket                              |
| `services/admin`                   | admin, services/communication, websocket                                 |
| `services/ai`                      | `modules/ai`, scheduler/jobs, `scripts/purge-llm-prompts-cli.ts`         |
| `services/shared/secret-box`       | лише `services/auth` (MFA); вже приймає список ключів                    |
| `services/shared/redis-lease`      | рушій scheduler, `features/support`                                      |
| `repositories/index`               | 8 фіч, services ai/audit/auth/communication/user, user-transformer       |
| `services/shared/browser-language` | **немає** (лише власна спека)                                            |

## Цільова структура

```
packages/backend/src/
├── vendor/
│   ├── start/            # server, router, static-server, state.ts (з app/state)
│   ├── routing/          # defineRawRoute, defineRawWsRoute, route-response, складання
│   │                     # контрактного маршруту, hasLocalSchemas + utils/routing
│   ├── validation/       # з app/validate + vendor/utils/validation
│   ├── scheduler/        # scheduler, schedule, job, job-lease, scheduler-state
│   └── utils/
│       ├── observability/# порт error-reporter
│       ├── redis/        # redis-ttl, redis-lease
│       ├── db/           # checkpoint, purge-counts (типи рушія scheduler)
│       └── middlewares/  # виконавець HTTP/WS-middleware (мапи приходять з initServer)
└── app/
    ├── features/         # без змін
    ├── modules/          # + sentry-service; ai/ + services/ai, repositories/ai, actions/types
    ├── shared/
    │   ├── domain/       # ids, secrets, email, wire
    │   ├── errors/       # AppError, мапінг (payload, status, report), controller-error
    │   ├── http/         # audit-actor, require-user-id, upload-limits
    │   ├── db/           # transaction-result
    │   ├── communication/# user-online-repository
    │   ├── auth/         # services/auth + repositories/auth; mfa/ + secret-box
    │   ├── audit/        # services/audit + repositories/audit
    │   ├── user/         # services/user + repositories/user + user-transformer
    │   └── notifications/# email-service, email-templates
    ├── realtime/         # websocket/ + services/communication + services/admin (ws-канал)
    ├── http/             # routes/ + kernel + guards + defineRoute/authenticatedGroup
    ├── scheduler/        # app-scheduler.ts + jobs/
    ├── ports/            # порти модулів (перенос відкладено)
    └── start/            # реєстрація хуків ядра, error-reporters.ts (слот модулів)
```

## Кроки

Кожен крок містить у тому ж PR: оновлені маніфести модулів, точки складання, правила
`layering.spec.ts`, генератор, документацію (обидві мови) і skills — для всього, що називає змінені
шляхи. Крок, що чіпає файли або слоти з маніфестів, додатково перевіряється на згенерованих
профілях: `make new-project NAME=… PROFILE=base` і `PROFILE=full`, у кожному `make check` і запуск
бекенду (golden path вручну). `make new-project` архівує `HEAD` (`git archive HEAD`), тож профілі
генеруються **після коміту** змін PR; в evidence записується хеш коміту, з якого їх згенеровано.
Незакомічені зміни профіль не бачить, і перевірка тоді проходить на попередній версії шаблону.

### PR 1 = крок 0 + крок A

#### Крок 0: перевірка межі `vendor → app`

1. У `architecture/layering.spec.ts` правило: файл `vendor/` не імпортує файл `app/`. Беруться
   резолвлені шляхи з `import-graph.ts` (аліаси й відносні шляхи вже резолвляться), включно з
   реекспортами й `import type`.
2. **Що перевіряє граф.** Продакшн-код `vendor/` — ребра чинного `extractImports()` (static
   `import`/`export … from`, `import()` з літералом). Спеки `vendor/` — окремий набір ребер:
   ті самі форми **плюс** `vi.mock(<літерал>)` і `vi.importActual(<літерал>)` (окрема перевірка
   тестів; для продакшн-коду цих форм немає). Без `vi.mock` 7 із 29 тестових файлів випадають з
   перевірки.
3. **Список наявних порушень продакшн-коду** (`VENDOR_TO_APP_BASELINE`) — точні пари
   `файл vendor → файл app` (для непрямих — увесь шлях). Правила:
    - пара поза списком — помилка; запис списку, якого вже немає в графі, — помилка (список
      актуальний);
    - кількість записів не зростає між PR;
    - **перейменування:** PR, що переміщує файл на одному з кінців пари (`git mv`), оновлює шлях у
      тому самому записі; кількість записів лишається тією ж. Це не нова пара. Нова пара — лише
      зв'язок, якого не було між тими самими файлами до переміщення.
4. **Спеки `vendor/`** — точкові винятки **за файлом і його конкретними залежностями**
   (`VENDOR_SPECS_APP_DEPS`: `спека → [файли app/, які вона імпортує або мокає]`). Запис не
   дозволяє спеці довільний імпорт з `app/`: нова залежність наявної спеки — помилка, як і нова
   спека. Кожен запис має коментар і клас:
    - **постійний** — спека справді збирає застосунок (транспортні `*.transport.spec.ts`,
      `server*.spec.ts`, спеки, що мокають `http-routes`/`ws-routes`);
    - **тимчасовий** — спека мокає `app/`, не збираючи застосунку, бо файл ще не переїхав; запис
      називає крок, що його прибирає. Зараз це спеки, що мокають
      `#app/services/observability/error-reporter.js`: `vendor/utils/logger.spec.ts`,
      `vendor/utils/validation/validate-response.spec.ts`,
      `vendor/utils/errors/scrub-error.pg.test.ts` — прибирає крок C (мок переходить на ядровий
      порт). Повний перелік тимчасових записів складається в PR 1 з графа.

    Запис спеки перелічує **кожну** її залежність окремо: у `scrub-error.pg.test.ts` їх дві — мок
    `#app/services/observability/error-reporter.js` і `import type { NormalizedEmail }` з
    `#app/domain/email.js`; C прибирає лише першу (див. крок C п. 3).

    Перейменування — так само, як у п. 3.

5. **Непрямі залежності через `config/` і `database/`:** перевіряються транзитивно для продакшн-коду
   `vendor/` — шлях `vendor → config|database → … → app` теж порушення і теж іде в список. Зараз їх
   два (таблиця в розділі «Проблема»), обидва прибирає крок C. Транзитивно через сам `vendor/` не
   рахується (там прямого ребра достатньо).
6. **Перевірка посилань на код у документації.** `docs:verify` перевіряє h1, сайдбар і пари
   локалей, але не GitHub-посилання на код, тож застаріле посилання проходить зелений `docs:build`.
   Додати тест у `documentation/scripts/verify/` (`node --test`, входить у `pnpm -r test`, тобто в
   `make check`). Джерела: `documentation/**/*.md` (без `.vitepress/dist`),
   `packages/backend/README.md`, `docs/adr/*.md`, `.claude/skills/*/SKILL.md`.
    - **Що перевіряється автоматично — лише GitHub-посилання на репозиторій шаблону**
      (`TEMPLATE_REPOSITORY` з `scripts/new-project.mjs`: `…/vibe-template/blob/main/<шлях>` і
      `…/tree/main/<шлях>`; якір `#…` відкидається): шлях існує в робочому дереві. Посилання на
      інші репозиторії (api-playground тощо) не перевіряються.
    - **Звіряється з деревом шаблону, а не згенерованого проєкту.** Посилання ведуть у
      репозиторій шаблону, а `base` вилучає файли модулів, лишаючи сторінки з посиланнями на них
      (статично — 74 унікальні цілі, напр. `architecture.md` посилається на код Support, AI,
      OAuth). У згенерованому проєкті (є `.template.json`) тест пропускається з причиною
      («посилання ведуть у шаблон; перевіряються в шаблоні»), а не падає. Пропуск оформлюється до імпорту `TEMPLATE_REPOSITORY`, а сам імпорт —
      динамічний: генератор вилучає `scripts/new-project.mjs` (`TEMPLATE_ONLY`), і статичний імпорт
      зламав би завантаження тесту в згенерованому проєкті.
    - **Шляхи в backticks (`` `packages/backend/src/…` ``, `` `app/…` ``) не перевіряються:** це
      можуть бути приклади й майбутні файли — плейсхолдери (`<name>`, `<timestamp>`,
      `packages/backend/src/**` в ADR 0004) і файли туторіалів, яких у дереві немає
      (`features/notes/*` в `adding-a-feature.md`, `features/hello/*` у
      `guide/first-endpoint.md`). Наявний файл документація називає GitHub-посиланням (правило
      AGENTS.md «Pages are written from the code with GitHub links»); застарілі згадки в
      backticks ловить ручний grep із загальних правил.

    На сьогодні з 675 унікальних посилань `blob/main` битих 2 — обидва в
    `documentation/{,en/}backend/repositories.md` на `app/repositories/auth/oauth-*-repository.ts`
    (файли лежать в `app/repositories/oauth/`), кожне в обох локалях. PR 1 їх виправляє, щоб
    перевірка стартувала зеленою.

7. Негативні контролі на фікстурах (як наявні `offendersOf`): прямий імпорт, `import type`,
   реекспорт, шлях через `config/`, `vi.mock` у спеці поза винятками.
8. `AGENTS.md`: рядок про межу — `vendor/` (ядро) не імпортує `app/`, навіть типи; її перевіряє
   `architecture/layering.spec.ts`, список наявних порушень лише скорочується.

**Приймання:** список порушень і винятків у репозиторії відповідає графу; штучний імпорт `#app/*` у
продакшн-файлі `vendor/`, шлях через `config/`, `vi.mock('#app/…')` у спеці поза винятками і нова
залежність `app/` у спеці, що вже має запис, валять перевірку. Перевірка посилань зелена (у згенерованому `base` — пропущена з причиною); штучне посилання
`blob/main/packages/backend/src/app/nope.ts` у сторінці документації валить `pnpm -r test`.

#### Крок A: `validate/` і `state/` → `vendor/`

1. `git mv app/validate vendor/validation`, злити з `vendor/utils/validation/`.
   `ws-message-validator.ts` лишається реєстрацією в `app/start/`, якщо імпортує щось з `app/`,
   інакше йде разом.
2. `git mv app/state/state.ts vendor/start/state.ts`.
3. Оновити імпорти, ADR 0001 (шляхи), `documentation/backend/architecture.md` (обидві мови).
4. Вилучити зі списку порушень пари `#app/validate` і `#app/state`.

**Приймання:** список порушень коротший на ці пари; `make check` зелений.

### Крок B: складання маршрутів і виконання middleware → ядро

Незалежний від C: `AppError` і мапінг не переїжджають.

Що переходить у ядро і що лишається, по функціях:

| Код                                                                                                                                                                                       | Куди                                                                                                                        |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `define-raw-route.ts` (`defineRawRoute`, схеми без контракту)                                                                                                                             | `vendor/routing/`                                                                                                           |
| `define-ws-route.ts` (експортує `defineRawWsRoute`, WS без контракту)                                                                                                                     | `vendor/routing/`                                                                                                           |
| `route-response.ts`                                                                                                                                                                       | `vendor/routing/`                                                                                                           |
| з `contract-route.ts`: складання HTTP- і WS-маршруту з контракту й схем (`RouteItem`), облік `routesWithLocalSchemas` / `hasLocalSchemas`                                                 | `vendor/routing/` (назва middleware — generic-параметр)                                                                     |
| `contract-types.ts`                                                                                                                                                                       | `vendor/routing/`, якщо назви middleware стають generic-параметром; інакше лишається                                        |
| з `contract-route.ts`: `defineRoute`, `defineWsRoute` (контрактний WS), `defineAuthenticatedRoute`, `signedInRoute`, `authenticatedGroup`, `fromResult`, `RouteContext`, `WsRouteContext` | `app/routing/` (у F → `app/http/`): тонка обгортка над ядровим складанням, типізована назвами kernel, `UserId` і `AppError` |

1. Перенести файли й частину `contract-route.ts` з таблиці; `contract-route.ts` в `app/` імпортує
   ядрове складання.
2. Виконавець middleware (`execute-httpMiddlewares.ts`) отримує мапи HTTP- і WS-middleware, які
   застосунок передає в `initServer` разом з маршрутами (`index.ts`), замість імпорту
   `#app/middlewares/kernel`.
3. В `app/` лишаються політика й мапінг: порядок `auth_guard` → `can:*` в `authenticatedGroup`,
   `require-user-id` (бренд `UserId`), мапінг `AppError` у відповідь (`controller-error`).
4. `csrf-guard` лишається в `app/middlewares/` (назва в kernel — політика групи; per-group
   `session_web`/`csrf_guard` не змінюється).
5. **ESLint** (`eslint.config.ts`): `no-restricted-imports` для `#app/routing/define-raw-route.js` і
   `#app/routing/define-ws-route.js` (з повідомленнями про `defineRoute`/`defineWsRoute`, ADR 0005/0006)
   і списки файлів-винятків, що називають ці шляхи, — на нові шляхи `#vendor/routing/*` у тому ж PR.
   Перевірка: штучний імпорт `defineRawRoute` у фічі валить `make lint`.
6. Генератор: шаблони імпортів; документація `routing.md`, `architecture.md`; skill
   `backend-feature`; ADR 0005/0006 (шляхи).
7. Вилучити зі списку пари `#app/routing`, `#app/middlewares`.

**Приймання:**

- згенерована `make gen-resource ARGS=<name>` фіча проходить `make check` (покриває лише HTTP);
- **ланцюжки middleware** перевірені спеками для обох транспортів: HTTP — порядок
  `session_web` → `csrf_guard` → `auth_guard` → `can:*` у групі й маршруті; WS — `ws_can:*` на
  WS-маршруті (наявні `route-permissions.spec.ts`, `ws-routes.spec.ts`, `route-access.spec.ts`
  зелені без змін очікувань);
- **нове складання залежностей** перевірене наскрізно: наявні спеки перевіряють порядок або
  викликають виконавець / WS-диспетчер напряму, тож додаються два сценарії через `initServer` з
  переданими мапами — HTTP-запит на маршрут з `auth_guard` і `can:*` (401 без сесії, 403 без права,
  200 з правом) і WS-повідомлення на маршрут з `ws_can:*` (відмова без права, відповідь з правом).
  Сценарій падає, якщо `initServer` не передав мапу виконавцю;
- у ядрі немає імпортів `#app/routing` і `#app/middlewares`.

### Крок C (звужений): залежності межі й рушія scheduler

Лише те, що імпортує код ядра або рушій scheduler:

1. **Порт error-reporter:** інтерфейс і функція реєстрації → `vendor/utils/observability/`; логер і
   `validate-response` імпортують його з ядра. **Список репортерів зі слотом `error-reporters`
   лишається в `app/`, остаточне місце — `app/start/error-reporters.ts`** (точка складання
   застосунку; `services/observability/` після C порожня, що потрібно критерію E). Файл
   реєструє список у ядрі з `app/start/`. Маніфест Sentry: слот `imports`/`error-reporters`
   переводиться на новий файл. Ранній bootstrap Sentry
   (`import '#app/modules/sentry/bootstrap.js'` до завантаження сервера) зберігається на тому самому
   місці.
2. `services/observability/sentry-service.ts` і спека → `app/modules/sentry/`. Маніфест Sentry вже
   охоплює всю папку `app/modules/sentry/`, тож **пофайлові записи `sentry-service.ts` і
   `sentry-service.spec.ts` з маніфесту видаляються**, нових не додається (`make verify-modules`
   забороняє перетин шляхів власників).
3. Тимчасові винятки кроку 0 для спек, що мокають error-reporter (`logger.spec.ts`,
   `validate-response.spec.ts`, `scrub-error.pg.test.ts`), видаляються: моки переходять на ядровий
   порт. У `scrub-error.pg.test.ts` лишається друга залежність — `import type { NormalizedEmail }`
   з `#app/domain/email.js`. Ядровій спеці бренд застосунку не потрібен: у тому ж PR вона будує
   значення без нього (рядок тестових даних із приведенням до типу аргументу функції, що вставляє
   рядок). Якщо так не вийде — запис стає постійним із конкретною залежністю
   `app/domain/email.ts` (у кроці E шлях оновлюється як перейменування).
4. `redis-lease` → `vendor/utils/redis/` (поруч з `redis-ttl.ts`; `redis-ttl.redis.test.ts` з
   `services/shared/` — туди ж).
5. `checkpoint`, `purge-counts` (типи, яких потребує рушій) → `vendor/utils/db/`.
6. **Непрямий шлях CSP:** обчислення URL WebSocket стає спільною чистою функцією в `config/`
   (від `appConfig`), її імпортують і `config/csp.ts`, і `services/communication/get-ws-url-service.ts`.
   Заголовки CSP обчислюються під час імпорту (`CSP_HEADERS` у `http-response-handlers.ts`), тож
   передача значення з `app/start/` вимагала б ще й переносу моменту обчислення — цей варіант
   відкинуто. Вилучити шлях зі списку.
7. **Непрямий шлях WS upgrade:** ядро (`upgrade-rate-limit.ts`) читає з `config/throttle-policies.ts`
   лише `wsUpgradeShared`. Виділити цю політику в окремий файл конфігурації без імпорту
   `config/auth.ts`; ядро імпортує його. Перевірка конфігурації на старті зберігається:
    - **одна дефініція** політики — у новому файлі; `config/throttle-policies.ts` включає її в
      чинний реєстр `throttlePolicies` (не копію), тож реєстрова перевірка унікальності `scope` і
      валідності лімітів/вікон охоплює й її;
    - помилки читання `WS_UPGRADE_SHARED_RATE_LIMIT_MAX` / `_WINDOW_MS` у новому reader
      експортуються з нового файлу й потрапляють у `throttlePolicyConfigError` (або окрему помилку,
      яку `app/start/validate-runtime-config.ts` перевіряє поруч), тож бекенд, як і зараз,
      відмовляється стартувати з невалідним значенням.

    Вилучити шлях зі списку. Залежність `config/auth.ts` → `app/services/auth/sms-providers.ts` сама
    по собі не порушує межу `vendor → app` і лишається.

8. Не входить у C (призначення — у кроці E): `AppError` і мапінг, `secret-box`, `upload-limits`,
   `transaction-result`.

**Приймання:**

- у списку порушень немає непрямих шляхів, тимчасових винятків error-reporter немає;
  `services/observability/` порожня; `make check`;
- **старт з невалідною політикою:** спека (`config/throttle-policies.spec.ts` або
  `validate-runtime-config.spec.ts`) з `WS_UPGRADE_SHARED_RATE_LIMIT_MAX=abc` і з дубльованим
  `scope` дає помилку стартової перевірки; вручну бекенд з невалідним значенням не стартує;
- профілі з коміту PR: `PROFILE=base` (без Sentry) збирається й стартує; у `PROFILE=full` спека
  проходить шлях **логер → зареєстрований ядровий порт → Sentry-репортер → мокнутий
  `@sentry/node`** (`captureException` викликано з очищеною помилкою).

**Окрема зміна:** видалити `services/shared/browser-language.ts` і спеку — немає споживачів.
Незалежна від кроків, але має бути змержена до закриття кроку E (критерій E: `services/shared/`
порожня).

### Крок D: рушій scheduler → `vendor/scheduler/`

1. `scheduler.ts`, `schedule.ts`, `job.ts`, `job-lease.ts`, `scheduler-state.ts` (+ спеки,
   `.redis.test.ts`, `.pg.test.ts`) → `vendor/scheduler/`. Залежності вже у vendor після C.
2. В `app/scheduler/` лишаються `app-scheduler.ts` і `jobs/` (слот `jobs` маніфестів не змінюється).
3. Правила `layering.spec.ts`: «the scheduler does not import repositories» і «readiness does not
   depend on the scheduler» охоплюють і `vendor/scheduler/`.
4. `documentation/backend/scheduler.md` (обидві мови, «Adding a job»), skill `scheduled-job`
   (`description` у frontmatter; критерій «сервіс не імпортує `app/scheduler`» охоплює й
   `vendor/scheduler/`).

**Приймання:** `make test-redis`, `make test-pg` з кількістю виконаних/пропущених; job додається за
оновленим skill.

### Крок E: `app/shared/` замість шарових папок

Кілька PR за доменами (auth+mfa, audit+user, notifications+ai+oauth).

1. `domain/` → `app/shared/domain/` (споживачі також у `database/schema.ts`, `database/ids.ts`,
   `database/modules/oauth.ts`).
2. `services/shared/errors` + `app-error-payload`, `apply-service-status`, `report-app-error`,
   `controller-error` → `app/shared/errors/`: закритий union `AppError` і його мапінг на коди,
   статуси й деталі лишаються цілими.
3. `services/auth` + `repositories/auth` → `app/shared/auth/`; `mfa/` разом із `secret-box` (його
   єдиний продакшн-споживач — MFA); частина, яку використовує лише `features/mfa`, — у фічу.
4. `services/audit` + `repositories/audit` → `app/shared/audit/`.
5. `services/user` + `repositories/user` + `transformers/user-transformer` → `app/shared/user/`.
6. `services/notifications` (email) → `app/shared/notifications/`.
7. `services/ai`, `repositories/ai` → `app/modules/ai/`: профіль `base` вилучає їх разом з модулем
   (`modules/ai/module.json`). У маніфесті видалити їх окремі записи (папку модуля він уже охоплює)
   і перенести слот `repositories` (п. 13).
8. `services/actions/types.ts` (`ToolDefinition`, `ToolCallHandler`) → `app/modules/ai/` разом з
   єдиним споживачем `services/ai/types.ts`. Маніфест AI вже охоплює всю папку `app/modules/ai/`,
   тож файл належить модулю автоматично; **окремий шлях у маніфест не додається** (перетин шляхів
   власників валить `make verify-modules`). Зараз `base` цей файл лишає, після переносу вилучає —
   перевірити збірку `base`. Так само для `services/ai/` і `repositories/ai/`: після переносу в
   `app/modules/ai/` їх записи з маніфесту видаляються.
9. `repositories/oauth` → за маніфестом oauth (модуль або фіча).
10. `repositories/communication/user-online-repository.ts` (єдиний файл папки) →
    `app/shared/communication/user-online-repository.ts`. Споживачі — сервіс обліку присутності
    (`services/communication/user-online-service.ts`) і адмінська історія
    (`features/admin/admin-online-history-service.ts`), тобто кілька доменів. Перенос у E дає
    видалити `repositories/` разом з barrel, не чекаючи F; у F сервіс присутності переїжджає в
    `app/realtime/` і імпортує репозиторій з `app/shared/communication/`.
11. `controllers/shared/{audit-actor,require-user-id}` → `app/shared/http/`.
12. Решта `services/shared/` з явними призначеннями:
    - `upload-limits.ts` → `app/shared/http/upload-limits.ts` (ліміти тіла запиту застосунку:
      аватар, скриншоти KB, промпти; споживачі `features/avatar`, `features/prompts`,
      `features/support`; спеки vendor, що її імпортують, — у винятках кроку 0 п. 4);
    - `transaction-result.ts` → `app/shared/db/transaction-result.ts` (споживачі `services/user`,
      `features/auth`);
    - `browser-language.ts` — видалено окремою зміною (див. крок C).
13. Barrel-и `repositories/index.ts`, `transformers/index.ts` прибрати. У barrel репозиторіїв пишуть
    **два** маніфести слотом `repositories`: `modules/ai/module.json` і `modules/oauth/module.json`;
    обидва слоти переносяться на нову точку складання (або прибираються, якщо споживачі імпортують
    репозиторій модуля напряму), разом з `make verify-modules`.
14. `layering.spec.ts`: шари всередині `app/shared/<домен>/` за суфіксом файлу, як у фічах.
15. ESLint-правило `scripts/eslint-rules/no-brand-cast.mjs`: regex і повідомлення `app/domain` →
    `app/shared/domain` (у тому ж PR, що й перенос `domain/`), тест правила.
16. Skills: `backend-feature` (шляхи `app/domain`, `services/shared/errors`, `services/auth`);
    `scheduled-job` крок 1 — нове правило розміщення сервісу job (фіча, `app/shared/<домен>/` або
    модуль) замість `app/services/<domain>/`.

**Приймання:** у `app/` немає `repositories/`, `transformers/`, `controllers/`, `domain/`;
`services/shared/` і `services/actions/` порожні; у `services/` лишаються лише `communication/` і
`admin/` (їх переносить F); `make verify-modules` і обидва профілі (з коміту PR) зелені.

### Крок F: транспорт — `app/http/`, `app/realtime/`

1. `routes/` + `middlewares/*` + обгортка `defineRoute`/`authenticatedGroup` → `app/http/`. У тому
   ж PR — усе, що називає **обидві** таблиці маршрутів:
    - `http-routes.ts`: слоти маніфестів модулів, що в неї пишуть (`imports`, `routes`), і генератор
      (`gen-resource.mjs`: фіксований шлях `app/routes/http-routes.ts`);
    - `ws-routes.ts`: два слоти маніфесту Support (`imports` з `supportModuleWsRoutes` і
      `ws-routes`) та слоти інших маніфестів, якщо з'являться;
    - спеки й `vi.mock` у винятках кроку 0, що називають `#app/routes/http-routes.js` і
      `#app/routes/ws-routes.js` (оновлення шляху як перейменування).

    Перевірка: `make verify-modules`, профілі `base` і `full` з коміту PR (у `full` WS-маршрути
    Support зареєстровані).

2. `websocket/` (включно з `ws-connection-registry`) + `services/communication/` +
   `services/admin/` → `app/realtime/`.

**Приймання:** корінь `app/` — `features`, `modules`, `shared`, `http`, `realtime`, `scheduler`,
`ports`, `start`; список порушень продакшн-коду (`VENDOR_TO_APP_BASELINE`) порожній, лишаються лише
точкові винятки спек, що збирають застосунок (крок 0 п. 4).

### Крок G: документація архітектури

Кроки A–F оновлюють шляхи в документації механічно; розділи, що описують саму модель, після F
треба переписати, а не замінити в них шляхи.

1. `documentation/backend/architecture.md` (uk + en): таблиця «vendor/ and app/ split» і опис шарів
   — під нову структуру (ядро: start, routing, validation, scheduler, utils; застосунок: features,
   modules, shared, http, realtime, scheduler/jobs, ports, start); межа `vendor → app` і як її
   перевіряє `layering.spec.ts`.
2. `packages/backend/README.md`: розділи Architecture / Layer Responsibilities і Project Structure —
   нове дерево й межа; Adding a New HTTP Endpoint — за новими шляхами (або посилання на
   `adding-a-feature.md`).
3. `documentation/guide/project-structure.md`, `guide/how-backend-works.md` (uk + en) — те саме на
   рівні гайду.
4. `AGENTS.md`: рядок про структуру бекенду (`vendor/` — ядро; `app/` — features, modules,
   shared, http, realtime, scheduler/jobs, start) з посиланням на `architecture.md`; skills
   прочитати цілком проти нової структури.
5. Терміни «ядро» (`vendor/`), `app/shared/`, `app/realtime/`, «точка складання» — у `GLOSSARY.md`
   і `documentation/reference/glossary.md` (uk + en), якщо їх там немає.

**Приймання:** перевірка посилань (крок 0 п. 6) зелена; опис структури в `architecture.md`, README
і `project-structure.md` збігається з деревом `packages/backend/src` (перевірка вручну за `ls`);
`pnpm docs:build && pnpm docs:verify`.

## Порядок і залежності

```
0+A ──► B
  │
  └───► C ──► D
        │
        └───► E ──► F ──► G
```

0 і A — перший PR. B і C незалежні один від одного (AppError не переїжджає). D після C. E після C
(порт error-reporter і sentry-service уже на місцях); F після E і B. G після F (і після D, щоб
описати рушій scheduler на його місці).

## Ризики

- **Великі дифи переміщень:** `git mv` окремим комітом від правок імпортів, щоб `git log --follow`
  і рев'ю лишались читабельними.
- **Холодний старт `/login` і bundle graph (ADR 0005):** barrel-и ядра (`vendor/validation/index.ts`)
  не мають тягнути ArkType туди, де його зараз немає.
- **Порядок ініціалізації:** реєстрація error-reporter і передача мап middleware в `initServer`
  міняють момент, коли ядро отримує залежності; перевірити, що логер до реєстрації працює (лише
  логування) і що ранній bootstrap Sentry лишився першим.
- **Посилання на `blob/main`:** документація посилається на код у гілці `main`, яка оновлюється
  лише релізом (`dev` → `main`). Між мержем PR у `dev` і релізом нові шляхи на GitHub дають 404,
  а старі ще працюють. Рішення: прийняти тимчасові 404 (продакшну немає, сайт документації
  будується з `main`); release PR після G закриває розрив. Release після кожного PR не робимо.
  Перевірка посилань (крок 0 п. 6) звіряє з робочим деревом, а не з `main`, тож у `dev` вона
  зелена.
- **Профілі:** переміщений в `app/shared/` код не імпортує модулі. Файл, що переїжджає в
  `app/modules/<name>/`, покривається записом папки модуля — його пофайловий запис видаляється, а не
  дублюється (`make verify-modules` забороняє перетин шляхів власників).

## Відкриті питання

1. Спеки `vendor/`, що збирають застосунок: лишити точковими винятками (крок 0 п. 4) назавжди чи
   згодом перенести в інтеграційні тести поза `vendor/`? До рішення — винятки.
2. `ports/` переносити в `modules/` (відкладено, вирішити після F).

Вирішено в редакції 3: CSP `connect-src` — спільна чиста функція в `config/` (крок C п. 4).
