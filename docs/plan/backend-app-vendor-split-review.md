# Аналіз плану `backend-app-vendor-split` і рекомендації

**Дата:** 2026-12-12  
**Об'єкт аналізу:** [`backend-app-vendor-split.md`](./backend-app-vendor-split.md),
[`backend-app-vendor-split-tasks.md`](./backend-app-vendor-split-tasks.md) і фактичний стан
кодової бази на момент завершення плану (`feat-429`…`feat-438`, доопрацювання
`feat-439`…`feat-444`, реліз `#1272` у `main`).

## 1. Що в плані спрацювало дуже добре

- **Boundary-first підхід (крок 0 першим):** жорстка перевірка межі `vendor/ ↛ app/` у
  `packages/backend/src/architecture/layering.spec.ts` (включно з `import type`, реекспортами,
  транзитивними шляхами через `config/` і `database/`, `vi.mock`, негативними контролями на
  фікстурах та забороною застарілих винятків) зробила рефакторинг безпечним. У результаті
  `VENDOR_TO_APP_BASELINE` порожній, а з 29 спек із винятками лишилося лише 3.
- **Чіткий критерій «механізм vs політика»:** `AppError`, `authenticatedGroup`, `csrf-guard`,
  `defineRoute` залишилися в `app/`, а мапи middleware передаються в `initServer` параметром (і в
  `feat-442` прибрано процес-глобальний синглтон виконавця).
- **Атомарність супровідних артефактів:** вимога в кожному PR оновлювати маніфести модулів
  (`files`, `slots`, `inBase`), ESLint-правила, генератор, skills, обидві локалі документації та
  перевіряти згенеровані профілі `PROFILE=base`/`full` із коміту, плюс автоматичний тест
  GitHub-посилань на код.

## 2. Що виявлено при звірці з кодом

### A. Формально `vendor/ ↛ app/` чиста, але семантично ядро досі залежить від домену

1. **Протікання домену через `shared/*` і `vendor/types/types.d.ts`:**
    - `packages/backend/src/vendor/types/types.d.ts` напряму імпортує `Role` (`shared/access`) і
      `SessionAuthState` (`shared/mfa`), а `UserConnection` та `Auth` містять доменні поля й методи
      (`isAdminChannelSubscribed`, `adminChannelPaused`, `staffAccessDeadline`, `mfaStale`,
      `getMfaTicketCookie`, `getMfaBindCookie`, `setMfaTicketCookie`, `planLogin`, `prepareLogin`,
      `activateLogin`).
    - Доменні пакети `shared/*` використовуються і в **runtime-коді `vendor/`**:
        - `shared/mfa` імпортують `vendor/utils/middlewares/ws/session-web.ts`,
          `vendor/utils/session/{redis-session-storage,request-session,session-record,session-auth-events}.ts`
          і `vendor/utils/network/ws-handlers.ts`;
        - `shared/guards` (`isWsChannel`, `WsChannel`) імпортує `vendor/start/server.ts` для
          `broadcastToChannel`.
    - Якщо мета `vendor/` — перевикористовуване ядро шаблону, не прив'язане до бізнес-моделі
      MFA/ролей/каналів, ці зв'язки зараз є головним архітектурним боргом.

2. **Невідповідність Принципу 3 (глобальні `register*()` і зайва реєстрація всередині ядра):**
    - Принцип 3 декларує передачу залежностей через вхідні виклики (`initServer`), але в
      `packages/backend/src/app/start/index.ts` лишилося 5 глобальних `register*()`-викликів
      (`registerWsMessageValidator`, `registerWsAppHooks`, `registerSessionTokenChecker`,
      `registerSignInCompletionHook`, `registerSessionDeletionLock`), плюс 2 підписки в
      `packages/backend/src/index.ts` (`onSessionListChanged`, `onSessionAuthRaised`).
    - Показовий артефакт після кроку A: `app/start/index.ts` реєструє
      `vendor/validation/ws-message-validator.ts` у `vendor/utils/network/ws-handlers.ts`, хоча
      обидва модулі вже лежать у `vendor/`. Через це навіть тести (зокрема
      `app/http/kernel-server.spec.ts`) змушені вручну викликати `registerWsMessageValidator`.

3. **Розмита межа `vendor/utils/middlewares/` vs `app/http/`:**
    - `vendor/utils/middlewares/ws/session-web.ts` і `vendor/utils/middlewares/core/auth-guard.ts`
      лишилися у `vendor/`, тоді як `csrf-guard.ts`, `permission-guard.ts` і
      `ws-permission-guard.ts` переїхали в `app/http/`.
    - При цьому `session-web.ts` містить бізнес-політику recovery-режиму
      (`MFA_REASONS.recoverySession`, повідомлення `'Finish recovering your account first'`), вшиває
      `csrfToken` у JSON-відповідь і досі лежить у підпапці **`ws/`**, хоча є HTTP-middleware для
      `HttpContext`.

### B. Технічні хвости в `layering.spec.ts` та структурі `app/`

4. **Реальний транзитивний витік у спеці `vendor/`:**
    - `specAppDeps()` у `layering.spec.ts` перевіряє лише прямі імпорти спек.
    - Уже існує живий непрямий шлях: `vendor/utils/logger.spec.ts` → `test-support/ids.ts` →
      `app/shared/domain/ids.ts`.
5. **13 файлів без суфікса в `SHARED_UNSUFFIXED_SERVICES`:** у `layering.spec.ts` лишається список
   винятків для файлів `app/shared/`, що діють як сервіси без суфікса `-service.ts`.
6. **Колізія назв `audit-actor.ts`:** одночасно існують `app/shared/audit/audit-actor.ts` (доменні
   типи + `systemActor`) і `app/shared/http/audit-actor.ts` (HTTP-екстрактор `auditActorFrom` +
   `WeakMap` ролей + реекспорт `systemActor`). Однакова назва у сусідніх папках провокує помилкові
   автоімпорти.
7. **Дрібні розсинхрони в документах плану:**
    - Рядок статусу `backend-app-vendor-split.md` не згадує `feat-439`…`feat-444` і реліз `#1272`, а
      в `backend-app-vendor-split-tasks.md` реліз `dev → main` ще описаний як майбутня дія (хоча
      `#1272` вже у `main`).
    - У `backend-app-vendor-split.md` (останній рядок) посилання «крок C п. 4» замість «крок C п. 6».

## 3. Рекомендації (у порядку пріоритету)

### 1. Швидкі й дешеві перемоги

- **Обнулити `VENDOR_SPECS_APP_DEPS`** (Відкрите питання №1 — лишилося лише 3 спеки):
    - `vendor/start/upload-limits.transport.spec.ts`: не імпортувати `app/shared/http/upload-limits.ts`
      — у ядровому транспортному тесті достатньо власних числових лімітів (ліміти застосунку й так
      перевіряє `app/http/upload-limits.spec.ts`).
    - `vendor/utils/session/logout-all.redis.test.ts` і
      `vendor/utils/session/session-store.redis.test.ts`: перенести в `app/features/auth/` або
      `app/shared/auth/`, оскільки вони тестують інтеграційний flow через `sign-in-controller` і
      `auth-service`.
    - Після цього правило `vendor/ specs ↛ app/` стане безумовним (без словника винятків).
- **Додати транзитивну перевірку для спек `vendor/`** через `test-support/`, `config/`, `database/`
  (аналогічно `coreToAppPaths`) і прибрати імпорт `uid` із `vendor/utils/logger.spec.ts` (або
  винести нейтральний генератор ID без `UserId`).
- **Прибрати зайвий `registerWsMessageValidator` з `app/start/index.ts`:** `ws-handlers.ts` може
  використовувати `vendor/validation/ws-message-validator.ts` напряму як дефолт (з override лише
  для юніт-тестів).
- **Почистити дрібні хвости в `app/shared/`:**
    - перейменувати `app/shared/http/audit-actor.ts` (наприклад, на `http-audit-actor.ts` або
      `request-audit-actor.ts`), щоб уникнути колізії з `app/shared/audit/audit-actor.ts`;
    - поступово скоротити `SHARED_UNSUFFIXED_SERVICES` до нуля (перейменування у `*-service.ts` або
      виділення чистих хелперів).

### 2. Відкрите питання №2: `app/ports/` → `app/modules/`

**Рекомендація: не переносити `app/ports/` усередину `app/modules/`.**

- Зараз у репозиторії працює чисте інваріантне правило: усе в `app/modules/<name>/` — це
  **опційні модулі**, які профіль `base` може вилучити.
- Натомість `app/ports/` — це **постійні контракти бази**, які існують і в `base` без жодного
  модуля.
- Якщо хочеться зменшити кількість папок у корені `app/` без розмивання межі «база vs опційний
  модуль», краще або залишити `app/ports/` окремо, або рознести її за вже наявними ролями:
  `types.ts` → `app/shared/ports/`, а точку складання `index.ts` зі слотом `ports` →
  `app/start/module-ports.ts` (аналогічно `app/start/error-reporters.ts`).

### 3. Середньострокові кроки («Phase 2: чистий `vendor/`»)

- **Зафіксувати межу `vendor/ → shared/*` у `layering.spec.ts`:** визначити, які підпакети
  `packages/shared` є ядровими контрактами (`shared/brand`, `shared/contracts`, `shared/errors`,
  `shared/ws-client`, `shared/utils`), і заборонити `vendor/` імпортувати доменні пакети
  (`shared/mfa`, `shared/access`, `shared/guards`).
- **Очистити `vendor/types/types.d.ts` і `vendor/utils/middlewares/`:**
    - доменні поля `UserConnection` (адмін-канал, `staffAccessDeadline`, `mfaStale`, `role`) винести
      в `app/realtime/` (через розширюваний слот/generic або `WeakMap`/реєстр, подібно до
      `guardedRoles` в `app/shared/http/audit-actor.ts`);
    - `session-web.ts` перенести з `vendor/utils/middlewares/ws/` в `app/http/` (або розділити на
      ядровий `sessionHandler` у `vendor/` та app-middleware `session_web` із `recoveryGate` і
      `attachCsrfToken` в `app/http/`); так само перенести `auth-guard.ts` в `app/http/`, залишивши у
      `vendor/utils/middlewares/` лише механізм виконання (`execute-httpMiddlewares.ts`);
    - `broadcastToChannel` у `vendor/start/server.ts` — приймати предикат валідації каналу через
      `initServer`, а не імпортувати `isWsChannel` із `shared/guards`.
- **Консолідувати `register*()` у вхідних точках (`initServer` / `initCore`):** замість
  side-effect імпортів у `app/start/index.ts` передавати хуки WS і сесії явно при старті, як це вже
  зроблено для `middlewares` у `feat-442`.

### 4. Актуалізація документів плану

Оскільки план уже виконаний і вийшов у `main` (`#1272`), його варто залишити як історичний
документ (синхронізувавши рядок статусу в `backend-app-vendor-split.md` з `feat-439`…`feat-444` і
`#1272` та оновивши пункт про release PR у `backend-app-vendor-split-tasks.md`), а обрані
рекомендації вище заводити окремими рядками в `feature_list.json` або наступним міні-планом.
