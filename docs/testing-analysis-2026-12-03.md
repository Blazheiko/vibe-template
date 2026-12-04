# Аналіз тестування проєкту та рекомендації щодо покращення

- **Дата:** 2026-12-03
- **Зріз репозиторію:** `dev` @ `2b6ab582`
- **Ревізія:** доповнено двома рецензіями того ж дня; результати перевірки тверджень у коді — у розділі 6.

## Загальна оцінка

У проєкті вибудувана нетипово зріла тестова інфраструктура: інтеграційні тести на реальних PostgreSQL (`pgvector`) і Redis, live E2E зі справжнім бекендом і SMTP-приймачем, детерміновані тести на гонки та обрив TCP після `COMMIT`, а також виконувані архітектурні, безпекові та продуктові інваріанти (CSP, CSRF, Service Worker, stale-build деплой, контрасти WCAG, cold-start бюджет). Сильні сторони описано в розділі 2. Кількість тестів (розділ 1) дає уявлення про масштаб, але сама по собі не допомагає визначати пріоритети.

Головні можливості для покращення лежать не в «написати хоч якісь тести», а в **тестах, які проходять хибнопозитивно, діагностованості live E2E, узгодженості схеми БД із міграціями, вимірюваному coverage та лінтингу тестів**.

Принцип упорядкування рекомендацій: PR у `dev` проходять без GitHub Actions і мерджаться на локальних доказах (Definition of Done). Основний CI (`ci.yml`) запускається на PR до `main`, на push до `main` і вручну (`workflow_dispatch`). Тому першими йдуть виправлення, які прямо приховують дефекти, далі — посилення локального `make check`, і лише потім — поліпшення CI.

---

## 1. Карта поточного стану тестування

| Пакет / рівень                                   | Інструмент                 | Обсяг                                        | Що перевіряє та ключові особливості                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------ | -------------------------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Backend unit / transport / arch**              | Vitest (`node`)            | 275 файлів, **4 130 тестів**                 | Сервіси, middleware, конфіги, валідація, live uWS-транспорт (11 live-socket specs), AST-перевірка шарів і циклів ([`layering.spec.ts`](../packages/backend/src/app/layering.spec.ts)), 100% покриття маршрутів контрактами ([`route-contracts.spec.ts`](../packages/backend/src/app/routes/route-contracts.spec.ts)). |
| **Backend PostgreSQL**                           | Vitest (`*.pg.test.ts`)    | 72 файли, **~659 тестів**                    | Тимчасова БД на кожен прогін із реальними Drizzle-міграціями ([`pg-global-setup.ts`](../packages/backend/src/test-support/pg-global-setup.ts)); 22 файли додатково використовують Redis.                                                                                                                              |
| **Backend Redis**                                | Vitest (`*.redis.test.ts`) | 22 файли, **~225 тестів**                    | Lua-скрипти rate-limit, leases планувальника, сценарії `CLIENT PAUSE`, MFA-тікети, event bus.                                                                                                                                                                                                                         |
| **Frontend unit / component / a11y**             | Vitest (`jsdom`)           | 131 файл, **1 871 тест**                     | Історичний замір: 78.2% Statements / 72.7% Branches / 75.5% Functions / 78.9% Lines — **для файлів, завантажених тестами** (у Vitest 5 опції `coverage.all` немає). Придатний для порівняння за тією самою методикою; для оцінки всього `src/` потрібен окремий базовий замір із `coverage.include` (див. 3.4).       |
| **Frontend E2E (mock + sentry + cross-browser)** | Playwright                 | 43 файли, **~209 тестів**                    | 38 файлів `e2e/mock`, 3 файли `e2e/sentry` (справжній Sentry SDK), 2 cross-browser файли (`vue.spec.ts`, `mobile-layout.spec.ts`).                                                                                                                                                                                    |
| **Frontend E2E Live**                            | Playwright + реальний стек | 16 файлів, **~52 тести**                     | 3 конфіги: базовий, [`playwright.live-passkey.config.ts`](../packages/frontend/playwright.live-passkey.config.ts) (`MFA_STAFF_FACTOR=passkey`, 30s step-up), [`playwright.live-prefix.config.ts`](../packages/frontend/playwright.live-prefix.config.ts) (`API_PATH_PREFIX=v2/api`, окрема збірка).                   |
| **Frontend E2E Extra**                           | Playwright + prod-build    | 5 файлів, **~20 тестів**                     | CSRF і Service Worker cache isolation, CSP (`enforce` + `report-only` + `cdn-stub`), деплой A → B під відкритою вкладкою (`e2e-stale-build`).                                                                                                                                                                         |
| **Frontend Visual**                              | Playwright screenshots     | 1 файл (**64 скріншоти**)                    | 16 екранів × light/dark × desktop/phone ([`visual.spec.ts`](../packages/frontend/e2e-visual/visual.spec.ts)), наразі лише локально.                                                                                                                                                                                   |
| **Shared**                                       | `node:test`                | 17 файлів, **168 тестів**                    | Контракти, RBAC-делегування, audit-проєкції, branded primitives, ws-client.                                                                                                                                                                                                                                           |
| **Landing**                                      | Vitest + Playwright        | 6 unit (**103 тести**) + 1 E2E (6×3 проєкти) | Prerender, `no-javascript` проєкт, перевірка `dist/` та `verify-landing-deploy`.                                                                                                                                                                                                                                      |
| **API Playground**                               | Vitest                     | 11 файлів, **122 тести**                     | Stores, composables, load-test утиліти, редагування чутливих заголовків.                                                                                                                                                                                                                                              |
| **Scripts / ESLint rules / Docs**                | `node:test` + scripts      | 6 файлів, **133+ тести**                     | Тести на кастомні ESLint-правила (`no-brand-cast`, `no-floating-result`, `no-json-parse-cast`), `verify-compose-prod`, `docs:verify`, `check:bundle-graph`, `check:cold-start`, [`scripts/prod-smoke.sh`](../scripts/prod-smoke.sh).                                                                                  |

---

## 2. Сильні сторони поточної тестової архітектури

1. **Реальні chaos- і concurrency-перевірки замість поверхневих моків.**
    - [`pg-commit-drop-proxy.ts`](../packages/backend/src/test-support/pg-commit-drop-proxy.ts) перехоплює wire-протокол PostgreSQL і обриває TCP-з’єднання після реального `COMMIT`, перевіряючи узгодження стану.
    - [`race-barrier.ts`](../packages/backend/src/test-support/race-barrier.ts) детерміновано відтворює гонки (`bothReadBeforeEitherWrites`, `waitForLockWaiters`).
    - [`soft-authenticator.ts`](../packages/backend/src/test-support/soft-authenticator.ts) виконує реальні WebAuthn/Passkey-церемонії.
2. **Виконувані архітектурні та безпекові інваріанти.**
    - Контроль шарів та відсутності циклів через TypeScript AST ([`layering.spec.ts`](../packages/backend/src/app/layering.spec.ts)).
    - Повна відповідність маршрутів контрактам, схемам і правам ([`route-contracts.spec.ts`](../packages/backend/src/app/routes/route-contracts.spec.ts), [`route-access.spec.ts`](../packages/backend/src/app/routes/route-access.spec.ts), [`route-permissions.spec.ts`](../packages/backend/src/app/routes/route-permissions.spec.ts)).
    - Автоматичний контроль WCAG 2 контрастності 6 палітр × 2 теми ([`contrast.spec.ts`](../packages/frontend/src/__tests__/contrast.spec.ts)).
    - Жорсткий бюджет холодного старту `/login` ≤ 137 KB gzip ([`check-cold-start-budget.mjs`](../packages/frontend/scripts/check-cold-start-budget.mjs)) і заборона валідаційних схем у фронтенд-бандлі (ADR 0005).
    - Тести на самі статичні аналізатори ([`scripts/eslint-rules/`](../scripts/eslint-rules)).
3. **Надійна ізоляція середовища.**
    - Тимчасова БД на кожен запуск `test:pg`, унікальний `REDIS_PREFIX` і per-context `X-Forwarded-For` у `e2e-live`, окремі Vite-збірки для `mock` і `sentry`, щоб локальний `.env` не впливав на детермінованість.

---

## 3. Що можна покращити (за пріоритетами)

Кожна рекомендація P1 має **критерій перевірки**: як переконатися, що зміна справді закриває проблему, а не лише виглядає виправленою.

### P1 — Дефекти, які приховують помилки

#### 3.1. Виправити хибнопозитивний тест `api-doc`

- **Проблема:** [`packages/api-playground/src/stores/__tests__/api-doc.spec.ts`](../packages/api-playground/src/stores/__tests__/api-doc.spec.ts) проходить зеленим, хоча в `stderr` падає `TypeError: apiSettingsStore.setPathPrefix is not a function`. Мок `useApiSettingsStore` не містить `setPathPrefix`. У `fetchRoutes()` ([`api-doc.ts`](../packages/api-playground/src/stores/api-doc.ts)) списки маршрутів заповнюються **до** виклику відсутнього методу, виняток перехоплює `catch` і записує в `error.value`, а тест перевіряє лише вже заповнені списки.
- **Рекомендація:** додати `setPathPrefix: vi.fn()` у мок; перевіряти, що його викликано з очікуваним префіксом і що `store.error` після `fetchRoutes()` дорівнює `null`.
- **Критерій перевірки:** якщо прибрати `setPathPrefix` із мока, тест падає.

#### 3.2. Зробити всі три live E2E прогони діагностованими

- **Проблема:**
    - Скрипт `test:e2e:live` у [`packages/frontend/package.json`](../packages/frontend/package.json) з’єднує три прогони через `&&`. Якщо падає базовий набір, `live-passkey` і `live-prefix` **узагалі не запускаються**, тож одне падіння приховує стан двох інших наборів.
    - `reporter` задано лише в `playwright.live.config.ts`, тож усі три конфіги пишуть HTML-звіт у спільний `playwright-report/`.
    - Крок `upload-artifact` у job `e2e-live` ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)) вивантажує лише `test-results/live/`.
- **Рекомендація:**
    - Залишити три послідовні кроки в одному job. Кожен набір прив’язати **лише до успішної збірки, яка йому потрібна** (`if: ${{ !cancelled() && steps.<build>.outcome == 'success' }}`), і дати йому незалежно спробувати запустити свій сервер. `live-prefix` потребує окремої збірки з `API_PATH_PREFIX=v2/api` — це окремий крок зі своєю умовою.
    - Враховувати, що `steps.<build>.outcome` бачить лише результат збірки (`prod-local.sh --build-only`). Створення, міграція й засів БД і старт сервера відбуваються всередині Playwright `webServer` ([`playwright.live.config.ts`](../packages/frontend/playwright.live.config.ts)), тож для CI збій старту сервера не відрізняється від падіння тестів. Якщо потрібно реагувати на нього окремо, для нього знадобиться окремий сигнал (наприклад, винести підготовку БД і старт сервера в окремий крок).
    - Не використовувати `continue-on-error` на кроках наборів: job має залишатися червоним, якщо впав будь-який набір.
    - Дати кожному конфігу власний `reporter` з окремим `outputFolder` (`playwright-report/live`, `playwright-report/live-passkey`, `playwright-report/live-prefix`), за аналогією з [`.github/workflows/e2e-extra.yml`](../.github/workflows/e2e-extra.yml), і вивантажувати всі `test-results/live*` і `playwright-report/live*`.
    - Локальний скрипт `test:e2e:live` змінити так само: прогнати всі набори й повернути ненульовий код, якщо впав хоча б один.
- **Критерій перевірки:** контрольоване падіння одного тесту першого набору — два інші набори все одно виконуються, в артефактах є три окремі звіти, а job залишається червоним.

#### 3.3. Перевірка узгодженості Drizzle-схеми зі знімками міграцій

- **Проблема:** є лише скрипт `db:generate` (`drizzle-kit generate`), і жодна перевірка не порівнює [`src/database/schema.ts`](../packages/backend/src/database/schema.ts) з історією міграцій. PG-тести накочують міграції і ловлять розбіжність у колонках, які використовують запити. Окремі асерти на схему теж є, але вони точкові: індекс `support_chat_history_user_created_idx` ([`schema-feat-081.pg.test.ts`](../packages/backend/src/database/schema-feat-081.pg.test.ts)) і відсутність дефолтів у лічильниках токенів ([`llm-usage.pg.test.ts`](../packages/backend/src/app/repositories/ai/usage/llm-usage.pg.test.ts)). Перевірка знімків доповнить їх систематичним порівнянням усієї декларативної схеми.
- **Рекомендація:**
    - Скрипт копіює чинну історію міграцій (кожна тека містить `migration.sql` і `snapshot.json`) у тимчасову теку, запускає `drizzle-kit generate` з тимчасовим конфігом, у якому `out` вказує на цю копію, і падає, якщо з’явилася нова міграція. Запускати `generate` прямо в робочій теці не можна: [`drizzle.config.ts`](../packages/backend/drizzle.config.ts) має `out: './src/drizzle/migrations'`, тож перевірка змінювала б робоче дерево.
    - Додати скрипт у `make check`, **якщо чистий прогін стабільний** (повторні запуски на чистому checkout не дають хибних розбіжностей).
    - Обмеження: перевірка бачить лише декларативну схему. Ручні SQL-інваріанти в міграціях — наприклад, тригери в `20261120113018_audit_events` — `generate` не порівнює, їх і далі має покривати PG-набір.
- **Критерій перевірки:** чистий checkout проходить; зміна схеми без відповідної міграції провалює перевірку; обидва контрольні прогони залишають робочу теку міграцій (`src/drizzle/migrations`) без змін. Готовність до включення в `make check` визначає пробний прогін на чистому checkout.

### P2 — Посилення `make check` і вимірювання

#### 3.4. Спочатку переміряти coverage, потім вводити пороги

- **Проблема:**
    - У [`packages/backend/vitest.config.ts`](../packages/backend/vitest.config.ts) і [`packages/frontend/vitest.config.ts`](../packages/frontend/vitest.config.ts) немає блоку `test.coverage`. Звіт рахує лише файли, **завантажені тестами**: новий непокритий модуль не впливає на метрику. У Vitest 4+ (у проєкті Vitest 5) опцію `coverage.all` прибрано — непокриті файли потрапляють у звіт, лише коли задано `coverage.include`.
    - Coverage збирається лише через `make coverage` і в CI; `make check` запускає звичайні тести. Оскільки PR у `dev` проходять без CI, пороги в нинішньому вигляді спрацювали б лише на релізному PR.
    - Backend-прогін з coverage виключає `*.pg.test.ts` і `*.redis.test.ts`. Модулі на кшталт `rate-limit`, `mfa` чи leases планувальника тестуються переважно саме цими наборами, тож у звіті вони виглядатимуть гірше покритими, ніж є.
    - `packages/shared` (128 вихідних файлів із контрактами й RBAC) не має coverage-скрипту.
- **Рекомендація:**
    1. Явно визначити `include` та `exclude` (виключити `test-support/**`, `*.d.ts`, міграції, barrel-файли), переміряти й опублікувати нові базові значення **окремо для кожного пакета**; оновити застарілу примітку про `~51%` у [`documentation/backend/testing.md`](../documentation/backend/testing.md) та [`documentation/en/backend/testing.md`](../documentation/en/backend/testing.md).
    2. Зафіксувати, **яка команда реально застосовує пороги**: або додати coverage-прогін у `make check` (повільніше), або свідомо прийняти, що пороги діють лише на релізному PR. Без цього рішення пороги мало що захищають.
    3. Для критичних модулів почати з покриття **гілок** і спершу перевірити, які важливі сценарії вже покривають PG- і Redis-набори. Лише після цього вирішувати, чи потрібні пороги на теки.
    4. Глобальний поріг на 2–3 пункти нижче бази допускає падіння в межах цього запасу — це властивість ratchet, а не вада; базу варто піднімати після кожного помітного зростання.
    5. Додати coverage для `packages/shared` (`node --test --experimental-test-coverage` або `c8`).

#### 3.5. Заборона `.only` і лінтинг тестів

- **Проблема:**
    - Vitest за замовчуванням дозволяє `.only`, якщо не задано змінну `CI` (`allowOnly`), тож у локальному `make check` забутий `.only` тихо звужує прогін. Playwright так само: `forbidOnly: !!process.env.CI` у всіх конфігах. Саме локальний прогін зараз — головний запобіжник для PR у `dev`.
    - [`packages/frontend/eslint.config.ts`](../packages/frontend/eslint.config.ts) використовує `@vitest/eslint-plugin`, а кореневий [`eslint.config.ts`](../eslint.config.ts) (backend), `landing` і `api-playground` — ні.
- **Рекомендація:**
    - **Основний запобіжник для unit-наборів — `--allowOnly=false` у скрипті `test` (`vitest run`)** кожного пакета, який викликає `make check`. Не задавати `allowOnly: false` у `vitest.config.ts`: тоді він діятиме й у watch-режимі (`test:unit`, `test:watch`), де `.only` потрібен для налагодження.
    - **ESLint-правило `no-focused-tests` — не лише ранній сигнал у редакторі.** `allowOnly` діє тільки на тести, які справді запускаються, а `make check` не запускає `*.pg.test.ts`, `*.redis.test.ts` і Playwright-набори (там `forbidOnly` спрацьовує лише в CI). Для цих файлів лінт — **єдиний локальний запобіжник**, тож правило має охоплювати backend PG/Redis-тести та всі e2e-теки (для Playwright — відповідне правило `eslint-plugin-playwright`).
    - Підключати плагін не одразу з `recommended`, а з кількох правил. Політику щодо `skip` узгодити з інтеграційними наборами: backend штатно використовує `describe.skipIf` для PG і Redis (99 файлів), і правило не повинне з цим конфліктувати. Решту правил (`expect-expect`, дублікати назв, умовні `expect`) вмикати поступово, після оцінки кількості спрацювань.
    - `unhandledRejection` окремого guard не потребує: Vitest за типовою конфігурацією вже звітує про необроблені помилки й завершує прогін із помилкою.
    - Guard для **неочікуваного `console.error`** (спільний `setupFiles`) спершу випробувати в `api-playground` і лише потім поширювати на `frontend`. Випадок `api-doc` (3.1) він не ловить: виняток там перехоплюється, і його ловить асерт на `store.error`.

#### 3.6. Прискорити unit-тести фронтенду

- **Проблема:** замір `packages/frontend` показав тривалість прогону **72s** і **266s** сумарного часу налаштування `jsdom` у паралельних воркерах (131 файл). Сума по воркерах не показує, скільки секунд можна зекономити у звичайному прогоні, тож прогноз прискорення не дається.
- **Рекомендація:**
    - Переносити в середовище `node` **лише підтверджено чисті спеки, по файлу**. Механізм — анотація `// @vitest-environment node` у кожному перенесеному файлі (конфіг не змінюється, обрано в task list) або, як альтернатива, два Vitest `projects` (`node` і `jsdom`) у [`packages/frontend/vitest.config.ts`](../packages/frontend/vitest.config.ts). Переносити цілі `stores/` чи `utils/` ризиковано: 11 тест-файлів у цих теках звертаються до `document`, `window` або Web Storage.
    - Ефект вимірювати як медіану тривалості кількох прогонів до і після, разом із перевіркою, що кількість зібраних тестів не змінилася.
    - `vmThreads` не розглядати як основний шлях (відомі проблеми з пам’яттю); `happy-dom` поводиться інакше, ніж `jsdom`, у тестах a11y і фокусу.

#### 3.7. `prod-smoke.sh` на релізному PR і нічний прогін `dev`

- **Що реально перевіряє [`scripts/prod-smoke.sh`](../scripts/prod-smoke.sh):** піднімає production Compose (`APP_IS_PRODUCTION=true`, образи як у Dokploy), ходить по HTTPS через `curl --insecure` і перевіряє лендінг (`verify-landing-deploy.sh`), `/ready`, cookie `__Host-` + `Secure`, реєстрацію, лист у Mailpit, підтвердження email, вхід і `main/init`. **Явного асерту на CSP / `upgrade-insecure-requests` немає, як і сценарію запису й читання об’єкта в S3** — S3 лише присутній у конфігурації. Скрипт запускається лише вручну.
- **Рекомендація:**
    - Перш ніж додавати job на релізний PR `dev` → `main`, визначити, які гарантії він має давати, і за потреби доповнити скрипт асертами на CSP і S3. Нічний прогін важкого стеку для шаблону без продакшну (розгортання на Hetzner + Dokploy лише заплановане) не виправданий.
    - Нічний прогін інтеграційних наборів (`pg-tests`, `redis-tests`, `e2e-live`) по `dev` має сенс, **лише якщо інтеграційні регресії справді регулярно доходять до релізного PR** попри локальні перевірки за Definition of Done. Якщо так: `schedule` виконується на гілці за замовчуванням, тож потрібен `actions/checkout` з `ref: dev`, а виняток треба явно записати в AGENTS.md («Branches and CI»).

#### 3.8. Малий cross-browser smoke і axe на ключових екранах

- **Cross-browser:** проєкти `firefox`, `webkit` і `Mobile Safari` у [`playwright.config.ts`](../packages/frontend/playwright.config.ts) виконують лише 2 файли / 3 тести (`vue.spec.ts`, `mobile-layout.spec.ts`). У проєкті `mock` типовим рушієм є Chromium, але PWA-спеки явно перемикають рушій через `test.use({ browserName })`: [`install-app-webkit.spec.ts`](../packages/frontend/e2e/mock/install-app-webkit.spec.ts) має 6 тестів для WebKit, [`install-app-firefox.spec.ts`](../packages/frontend/e2e/mock/install-app-firefox.spec.ts) — 1 для Firefox. У WebKit уже перевіряються клавіатура й повернення фокусу (Enter → меню → діалог → Escape повертає фокус на кнопку меню). CI на `dev` не запускається, тож витрати на Firefox/WebKit рідкісні — переносити їх у nightly не потрібно. Наступними варто додати кілька сценаріїв саме для **модалок входу** в WebKit і Firefox.
- **a11y:** автоматичного WCAG 2.1 AA сканування DOM (landmarks, ARIA, `label`↔`input`, заголовки, дублікати `id`) немає. Підключити `@axe-core/playwright` і почати з малого: сторінка входу, одна модалка, один авторизований екран і лендінг ([`packages/landing/e2e/landing.spec.ts`](../packages/landing/e2e/landing.spec.ts)). Розширювати на 16 екранів із [`visual.spec.ts`](../packages/frontend/e2e-visual/visual.spec.ts) — після оцінки кількості знахідок.

#### 3.9. Прогалини покриття: обирати за відсутніми сценаріями

Відсутність окремого `*.spec.ts` сама по собі не показує прогалину. Нові тести варто обирати за **неперевіреними сценаріями**: переходами стану, помилками зовнішніх провайдерів, гілками доступу.

- **Кандидати для аналізу сценаріїв** (не «додати спек заради спеку»):
    - [`packages/frontend/src/router/index.ts`](../packages/frontend/src/router/index.ts) — навігаційні гарди (ролі, staff-MFA, безпечні редіректи): які гілки зараз перевіряються лише повільними E2E або не перевіряються взагалі.
    - [`packages/frontend/src/stores/user.ts`](../packages/frontend/src/stores/user.ts) — єдиний Pinia store без власного спеку; перевірити, які переходи стану вже покриті через інші тести.
    - WS-контролери (`admin-ws-controller.ts`, `support-controller.ts`) і адмінські екрани (`AdminHistoryOnlineView.vue`, `AdminUserOnlineView.vue`, `AdminLayout.vue`).
- **Live E2E:** сценарії зі stub-провайдерами для потоку S3 (аватар / скриншот бази знань), AI-чату підтримки (stub LLM) та повного OAuth callback — саме тут сценарії помилок зовнішніх провайдерів зараз не перевіряються.
- **Мертвий код:** видалити [`packages/backend/src/openapi/`](../packages/backend/src/openapi/schemas.ts) (`schemas.ts` — один закоментований рядок, `spec.ts` порожній, імпортів немає). Генерацію OpenAPI з `contractSchemaRegistry` оформити окремою фічею, лише якщо вона потрібна.

### P3 — Оцінювати окремо, після P1 і P2

#### 3.10. Visual Regression у CI (Linux-еталони)

- У [`e2e-visual/visual.spec.ts`](../packages/frontend/e2e-visual/visual.spec.ts) вже вирішено найскладніше: self-hosted шрифт Inter, 64 стани екранів, вимкнені анімації. Запуск на стабільному Linux-образі (Docker або `ubuntu-24.04` у `e2e-extra.yml` / за PR-лейблом) перетворить локальний інструмент на постійний захист від UI-регресій. Вартість підтримки Linux-еталонів варто оцінити окремо.

#### 3.11. Замінити залишкові `waitForTimeout` на детерміновані очікування / `page.clock`

- У E2E є 12 викликів `waitForTimeout`. Частина виправдана (вимірювання частоти подій у часі, як у `mobile-layout.spec.ts`), але в `e2e-security/stale-chunk.spec.ts`, `e2e/mock/login.spec.ts`, `e2e/mock/notifications.spec.ts` та `e2e-live/sign-in-redirect.spec.ts` їх варто замінити на `page.clock` або очікування конкретних запитів/станів.

#### 3.12. Property-based і Mutation testing для критичного ядра безпеки

- Для модулів високої критичності (`shared/access`, `shared/audit`, `csrf-guard`, `rate-limit-store`, `mfa` state machine, `safe-redirect`) можна періодично запускати `fast-check` (фазинг граничних входів) та Stryker (mutation testing) для перевірки сили асертів. Для модулів, що тестуються переважно PG/Redis-наборами, Stryker має запускати саме ці набори.

---

## 4. Організація тестових файлів бекенду: поруч із кодом чи `__tests__/`

### Оцінка поточної практики

Зберігання тестів поруч із кодом (`foo.ts` + `foo.spec.ts` — **co-location**) у `packages/backend` є **цілком нормальною та рекомендованою практикою** для TypeScript / Node.js / Vitest:

- [`packages/backend/tsconfig.build.json`](../packages/backend/tsconfig.build.json) виключає `*.spec.ts`, `*.test.ts` і `test-support/**` зі збірки `dist/` та Docker-образу.
- [`eslint.config.ts`](../eslint.config.ts) і [`layering.spec.ts`](../packages/backend/src/app/layering.spec.ts) чисто відокремлюють тестові файли за суфіксом.
- Конвенція закріплена в документації ([`documentation/backend/testing.md`](../documentation/backend/testing.md)) і скілах (`backend-feature`, `scheduled-job`).

### Реальний стан щільності папок у `packages/backend/src/`

Джерелом дискомфорту є не сам co-location, а кілька перевантажених директорій, де змішані десятки файлів логіки та різні типи тестів (`spec`, `pg`, `redis`):

| Директорія в `packages/backend/src/` | Усього | Код | Тести (`spec` / `pg` / `redis`) |
| ------------------------------------ | -----: | --: | ------------------------------- |
| `app/services/auth`                  | **74** |  27 | **47** (29 / 17 / 1)            |
| `config`                             | **52** |  31 | **21** (21 / 0 / 0)             |
| `app/services/auth/mfa`              | **40** |  18 | **22** (9 / 12 / 1)             |
| `vendor/utils/network`               | **39** |  14 | **25** (25 / 0 / 0)             |
| `vendor/start`                       | **33** |   4 | **29** (29 / 0 / 0)             |
| `scripts`                            | **33** |  21 | **12** (10 / 1 / 1)             |
| `vendor/utils/session`               | **31** |  18 | **13** (10 / 0 / 3)             |
| `database`                           | **29** |  13 | **16** (7 / 7 / 2)              |

### Порівняння підходів

| Критерій                       | Поруч (`foo.spec.ts`) — зараз                               | Локальна `__tests__/` у тій же папці                                                   |
| ------------------------------ | ----------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| **Зв’язок «код ↔ тест»**       | Видно одразу в алфавітному списку                           | Потрібно відкривати `__tests__/`                                                       |
| **Чистота дерева файлів**      | Шумно в папках на 30–74 файли                               | Значно чистіше для `auth/`, `vendor/start/`, `mfa/`                                    |
| **Консистентність у монорепо** | Відрізняється від `frontend` / `landing` / `api-playground` | Єдиний стиль у всіх пакетах                                                            |
| **Ціна переходу зараз**        | 0                                                           | Висока: 369 файлів, масові зміни імпортів, шум у `git blame`, оновлення доків і скілів |

### Рекомендація щодо структури

1. **Залишити backend-тести поруч із кодом.** Масове перенесення 369 файлів у `__tests__/` не дасть пропорційного виграшу в якості тестів.
2. **Почати з групування файлів в IDE** — цього достатньо для щільних директорій: File Nesting у WebStorm/IntelliJ або VS Code `explorer.fileNesting.patterns` (`.ts` → `.spec.ts`, `.pg.test.ts`, `.redis.test.ts`).
3. Якщо директорія залишається перевантаженою за кількістю **коду**, розбивати її за піддоменами (наприклад, `app/services/auth/` з 27 файлами коду — за зразком уже виділеного `auth/mfa/`).
4. **Альтернативи (не рекомендовано зараз):**
    - **Гібрид** (`*.pg.test.ts` і `*.redis.test.ts` у локальній `__tests__/`) ламає просте правило «тест лежить поруч із кодом» і вимагає оновити скіли `backend-feature` і `scheduled-job` без відчутного виграшу.
    - **Повна уніфікація з фронтендом** — лише як свідома окрема задача одним PR через `git mv` із синхронним оновленням документації (UA/EN) та агентських скілів.

---

## 5. Рекомендована послідовність впровадження

1. **Хвиля 1 — P1, дефекти, що приховують помилки:**
    - Виправити хибнопозитивний тест `api-doc` (3.1).
    - Зробити всі три live E2E прогони діагностованими (3.2); спочатку зафіксувати поточну поведінку після збою підготовки й після падіння тесту.
    - Додати перевірку Drizzle-схеми зі знімками міграцій (3.3); включення в `make check` — після пробного прогону на чистому checkout.
2. **Хвиля 2 — P2, посилення `make check` і вимірювання:**
    - Заборона `.only`: `--allowOnly=false` у скриптах `test`, `no-focused-tests` для PG/Redis-тестів і e2e-тек; узгоджена політика `skip`; пілот guard для неочікуваного `console.error` в `api-playground` (3.5); видалення `src/openapi/`.
    - Переміряти coverage, опублікувати бази по пакетах, вирішити, де діють пороги (3.4).
    - Перенесення підтверджено чистих спеків фронтенду в `node` з виміром медіани (3.6).
3. **Хвиля 3 — після P1 і P2:**
    - Малий cross-browser smoke і axe на сторінці входу, модалці, авторизованому екрані та лендінгу (3.8).
    - Визначити гарантії `prod-smoke.sh` і додати його на релізний PR; нічний прогін `dev` — лише за наявності регресій, що доходять до релізу (3.7).
    - Тести за відсутніми сценаріями (3.9).
4. **Оцінити окремо:** Linux-еталони для скріншотів, `waitForTimeout`, property/mutation testing (P3).

### Оформлення в реєстрі

За AGENTS.md кожна одиниця роботи — окремий запис `feat-XXX` у `feature_list.json` через PR у `dev`. Запропонований поділ:

| Запис                    | Зміст                                                                                                                                 | Критерій готовності                                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Тест `api-doc`           | Мок `setPathPrefix`, перевірка виклику і `error === null`                                                                             | Без методу в моку тест падає                                                |
| Live E2E діагностика     | Незалежні кроки, окрема збірка `live-prefix`, окремі звіти й артефакти                                                                | Падіння першого набору не зупиняє інші, три звіти, job червоний             |
| Дрейф Drizzle            | Перевірка «схема ↔ знімки міграцій» на тимчасовій копії в `make check`                                                                | Чистий checkout проходить, схема без міграції падає, тека міграцій без змін |
| Лінт тестів              | `--allowOnly=false` у `test`, `no-focused-tests` для PG/Redis/e2e, політика `skip`, пілот `console.error` guard, видалення `openapi/` | Забутий `.only` у unit-, PG-, Redis- чи e2e-файлі валить `make check`       |
| Coverage                 | `include`/`exclude`, бази по пакетах, рішення про місце порогів, `testing.md`                                                         | Нові бази опубліковані; зафіксовано команду, що застосовує пороги           |
| Frontend Vitest projects | Перенесення чистих спеків у `node`                                                                                                    | Медіана кількох прогонів до/після, кількість тестів не змінилася            |
| Далі                     | cross-browser smoke, axe, `prod-smoke` на релізі, тести за сценаріями                                                                 | Окремо для кожного                                                          |

---

## 6. Перевірка тверджень документа

Ключові твердження перевірено в коді на `dev` @ `2b6ab582`:

| Твердження                                                 | Результат                                                                                                                                       |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Немає блоку `coverage` у `vitest.config.ts`                | Підтверджено (є лише CLI-скрипти `test:coverage`)                                                                                               |
| Вимір покриття через `--coverage.all=true`                 | **Неточно:** у Vitest 5 опції немає; цифри фронтенду переміряти з `coverage.include`                                                            |
| Coverage у `make check`                                    | Ні: лише `make coverage` і CI; backend-прогін з coverage виключає `*.pg.test.ts` і `*.redis.test.ts`                                            |
| Артефакти `live-passkey` / `live-prefix` губляться         | Підтверджено; додатково ланцюжок `&&` у `test:e2e:live` і спільний `playwright-report/`; `live-prefix` потребує окремої збірки                  |
| Кореневий `eslint.config.ts` без `@vitest/eslint-plugin`   | Підтверджено; backend використовує `describe.skipIf` у 99 файлах                                                                                |
| Мок `api-doc.spec.ts` без `setPathPrefix`                  | Підтверджено; списки заповнюються до виклику, помилка йде в `error.value`, який тест не перевіряє                                               |
| Немає перевірки дрейфу Drizzle                             | Підтверджено (лише `db:generate`, `out` — робоча тека міграцій); ручні тригери в `audit_events`                                                 |
| `prod-smoke.sh` перевіряє `upgrade-insecure-requests` і S3 | **Неточно:** асертів на CSP і запису/читання S3 немає; є лендінг, `/ready`, cookie `__Host-` + `Secure`, реєстрація, Mailpit, вхід, `main/init` |
| `utils/` і `stores/` фронтенду не взаємодіють з DOM        | **Неточно:** 11 тест-файлів звертаються до `document`, `window` або Web Storage                                                                 |
| `src/openapi/` — порожні заглушки                          | Підтверджено: 1 закоментований рядок + порожній файл, імпортів немає                                                                            |
| 12 викликів `waitForTimeout` в E2E                         | Підтверджено                                                                                                                                    |
| `stores/user.ts` без власного спеку                        | Підтверджено                                                                                                                                    |
| Workflow за розкладом                                      | `audit.yml` — щотижневий (понеділок), `e2e-extra.yml` — нічний; cron виконується на гілці за замовчуванням                                      |
| Тригери `ci.yml`                                           | PR до `main`, push до `main`, `workflow_dispatch`; PR до `dev` — без GitHub Actions                                                             |
| Межі `steps.<build>.outcome` для live E2E                  | Бачить лише збірку; БД (create/migrate/seed) і сервер стартують у Playwright `webServer`                                                        |
| PG-тести не перевіряють індекси й дефолти                  | **Звужено:** є точкові асерти (індекс `support_chat_history`, дефолти лічильників токенів); бракує систематичного порівняння                    |
| `.only` локально                                           | Vitest `allowOnly` і Playwright `forbidOnly` діють лише з `CI`; PG/Redis/e2e не запускаються в `make check`                                     |
| Cross-browser лише 3 тести                                 | **Неточно:** PWA-спеки в `mock` додають 6 тестів WebKit (з клавіатурою й фокусом) і 1 Firefox                                                   |

Кількість тестів і файлів у розділі 1 та заміри часу у 3.6 не перераховувались.
