# Відповідність документації коду і зрозумілість для початківців

**Статус:** виконано 2026-12-20: feat-494…500 (PR #1344–#1350), реєстр плану порожній. Аудит — 2026-12-20, `dev` @ `970ca4fc`. Номери рядків —
на момент аудиту, шукати за змістом.

| Крок                                         | Фіча     | Залежності   |
| -------------------------------------------- | -------- | ------------ |
| WebSocket-адреса за `isProductionLike` (код) | feat-494 | —            |
| Маршрут «Перший день» і вступні сторінки     | feat-495 | —            |
| Авторизація, сесії, WebSocket, безпека       | feat-496 | —            |
| Ядро бекенду                                 | feat-497 | feat-496     |
| Конфігурація, інфраструктура, шаблони env    | feat-498 | feat-494     |
| Довідник, фронтенд, shared, лендинг          | feat-499 | feat-495     |
| Автоматична перевірка змісту документації    | feat-500 | feat-495…499 |

## Навіщо

Аудит усіх 66 сторінок `documentation/` (UK і `en/`) проти коду:

- **Структура в порядку.** `pnpm docs:build && pnpm docs:verify` зелені, двійники є в усіх сторінок, усі
  GitHub-посилання ведуть на наявні файли (тег `history-2026-12` є на origin), UK і EN збігаються по суті
  (єдиний виняток — `en/reference/scripts.md:44`).
- **Зміст відстав від коду.** ~25 тверджень вводять в оману (неіснуючі методи, старі сигнатури, приклади, що не
  компілюються, неправильні ключі Redis, механізм продовження WS-токена, якого вже немає), ще ~45 — неповні
  переліки й застарілі деталі.
- **Найбільше болить початківцям.** Помилки зосереджені саме в прикладах коду і в маршруті «Перший день»
  (`http-request`, `http-response`, `index`, `getting-started`, `project-structure`, `guide/architecture`).
  Досвідчений розробник звіряється з кодом, початківець копіює приклад і отримує помилку компіляції.
- **Причина повторюється.** Документація описує код копіями: фрагменти коду, переліки методів, таблиці подій,
  версії. Код змінюється у фічі, копія — ні; `docs:verify` перевіряє структуру, а не зміст.

## Принципи

### Правда — за кодом

1. Кожне конкретне твердження (шлях, ідентифікатор, сигнатура, значення за замовчуванням, маршрут, команда)
   перевіряється в коді в момент правки і має GitHub-посилання на джерело.
2. **Фрагменти коду не копіюються руками.** Приклад, що показує реальний код, підключається через
   `<!--@include: …#region-->` з регіоном у джерелі (джерело — у `paths` у `.github/workflows/docs.yml`).
   Навчальний код, якого немає в репозиторії (`hello/*` у `first-endpoint`), лишається текстом, але кожен імпорт і
   виклик у ньому існує.
3. **Довгі переліки не дублюються.** Замість таблиці «усі методи репозиторію», «усі дії аудиту», «усі типи
   push-подій» — кілька прикладів із поясненням і посилання на файл-каталог (`audit-actions.ts`,
   `notifications/catalog.ts`). Повна таблиця лишається лише там, де її перевіряє тест (як таблиця кодів
   помилок у `error-reasons-doc.spec.ts`).
4. Версії й числа, що часто змінюються, пишуться один раз (`reference/toolchain.md`), решта сторінок посилається
   туди.
5. Публічні сторінки не говорять про CI «на кожен PR»: CI запускається лише на PR у `main` (AGENTS.md, «Branches
   and CI»).

### Зрозуміло початківцю

Правила для сторінок маршруту **«Перший день»** (`group: first-day`) і вступних абзаців решти сторінок:

1. **Термін пояснюється при першій появі** одним реченням і посиланням на [глосарій](/reference/glossary):
   «throttling (обмеження кількості спроб)», «CSRF», «presence», «PWA», «step-up», «модуль», «профіль».
2. **Спочатку навіщо, потім як.** Сторінка починається з 2–3 речень: яку задачу вона розв'язує і коли вона
   знадобиться. Внутрішні деталі (ключі Redis, порядок middleware) — нижче, під окремим заголовком.
3. **Кожен крок перевіряється.** Після команди — що має з'явитися (рядок логу, відповідь `curl`, сторінка), і
   рядок у таблиці «якщо не так» для типової помилки.
4. **Приклади компілюються як є** (принцип 2 вище) і показують увесь потрібний контекст: імпорти, тип `context`,
   де лежить файл.
5. **Модульність видно одразу.** Те, чого немає в `PROFILE=base`, позначено блоком `::: info Модуль` (як уже
   зроблено в `oauth.md`, `web-push-notification.md`), а вступні сторінки не обіцяють модульних можливостей як
   базових.
6. **Без історії розробки.** Номери фіч, «раніше було», «виправлення ще не у вашій версії» не потрапляють у
   публічні сторінки.
7. **Короткі абзаци й прямі речення.** Один абзац — одна думка; списки замість довгих переліків через кому.

Ці правила додаються в скіл `docs-page` (`.claude/skills/docs-page/SKILL.md`) і в
`documentation/guide/workflow.md` (обидві локалі) у feat-495, щоб наступні сторінки писалися так само.

## Фічі

Порядок виконання: **feat-494 → 495 → 496 → 497 → 498 → 499 → 500**. feat-494 — зміна коду, вона йде першою, бо
сторінки конфігурації описують уже виправлену поведінку. Кожна фіча змінює обидві локалі разом і закінчується
`make check` + `pnpm docs:build && pnpm docs:verify`; ручна перевірка — переглянути змінені сторінки в
`pnpm docs:dev`.

### feat-494. WebSocket-адреса за `isProductionLike` (код)

- **Проблема.** `wsUrlOf` (`packages/backend/src/config/ws-url.ts:16`) вибирає `wss` лише за сирим
  `APP_ENV === 'production' | 'prod'`. При `APP_ENV=staging` + `APP_IS_PRODUCTION=true` клієнт отримує `ws://`, а
  CSP (`config/csp.ts:44`) уже вважає режим продакшн-подібним. `configuration.md:54` обіцяє, що сирий `APP_ENV`
  ніхто не читає.
- **Зробити.** `WsUrlConfig` бере `isProductionLike` замість `env`; спека на `staging` + `APP_IS_PRODUCTION=true`.
  Оновити `configuration.md:54,62–64` і `deployment.md:148` (що саме читає cookie `secure`, CSP і WS-адреса).
- **Готово:** нова спека червона до правки і зелена після; `make check`.

### feat-495. Маршрут «Перший день» і вступні сторінки

Сторінки: `index.md`, `guide/introduction`, `getting-started`, `project-structure`, `guide/architecture`,
`http-request`, `http-response`, `pnpm`, `workflow` + скіл `docs-page`.

- **Помилки:**
    - `http-request.md:217–237` — приклад `updateSubscription` застарів (зараз `(context, userId)`, без
      `requireUserId`); підключити через `@include` з `push-subscription-controller.ts`. Рядок 32: маршрути push
      приходять через модуль `push`, позначити блоком «Модуль».
    - `http-response.md:116–126` — приклад трансформера в такому вигляді віддав би `p256dhKey`/`authKey`;
      підключити справжній `serialize` з `push-subscription-transformer.ts`.
    - `index.md:203` — `getChatHistory(userId, { cursor, limit })`; `:157–162` — справжня
      `AdminUserListItemSchema` і справжній текст помилки typecheck; `:128` — CI лише на PR у `main`.
    - `project-structure.md:23,51` — каталогу `shared/src/features/` немає в дереві (його створює
      `gen:resource`), пояснити саме так; `:40,45` — додати `app/queue`, `vendor/queue`, `vendor/constants`;
      `:55` — `init.sh` = `make init` (install, build-shared, `make check`, build).
    - `guide/architecture.md:49` — маніфест модуля лежить у `modules/<name>/module.json`.
    - `getting-started.md:137` — `GET /ping` оголошено в `app/features/health/routes.ts`; `:283` — прибрати
      рядок про «виправлення ще немає».
    - `pnpm.md:32` — `env-init.mjs` ще й дописує відсутні ключі черги в наявний `.env`.
    - `workflow.md:31,78` — додати `check-i18n` і перевірку скілів; `:113` — беклог не посилається на архівний
      файл.
- **Для початківця:**
    - `introduction.md` — пояснити терміни (throttling, presence, CSP, PWA); перелік «готових флоу» розділити на
      базовий профіль і модулі (`oauth`, `push`, `ai`, `support`), бо `make new-project` з `PROFILE=base` їх не
      має.
    - `getting-started` — після кожної команди очікуваний результат; таблиця «якщо не так» перевірена на чистому
      клоні.
    - `http-request` / `http-response` — на початку схема «запит → middleware → контролер → сервіс → відповідь»
      з посиланням на `how-backend-works`, детальні таблиці нижче.
    - Скіл `docs-page` і `workflow.md` — розділ «Зрозуміло початківцю» з цього плану.
- **Готово:** усі приклади коду на цих сторінках або `@include`, або навчальні з наявними імпортами; ручний прохід
  маршруту «Перший день» від `introduction` до `first-endpoint` на чистому клоні, результат кроків записано в
  `progress.md`.

### feat-496. Авторизація, сесії, WebSocket, безпека

Сторінки: `backend/auth`, `account`, `oauth`, `mfa`, `security`, `audit-log`, `web-push-notification`,
`websocket`, `reference/roles-capabilities`, `guide/csrf`, а також `backend/controllers.md:179–191` (той самий
`auth.login`).

- **Помилки:**
    - `auth.md:31` — ключ сесії `session:<userToken>:<sessionId>`; `:52,81` і `controllers.md:179–191` — справжня
      сигнатура `login(userId, userToken, origin, auth?) → SessionDevice | null`, і пояснення, що вхід робить
      сервіс, а не контролер; `:294` — додати `'passkey'`; `:329` — прив'язка email/телефону вимагає step-up, а
      не пароль; `:95–99` — logout приймає `LogoutInputSchema`.
    - `websocket.md:96,218,220,312` — прибрати продовження WS-токена (токен споживається `GETDEL` під час
      upgrade); `:384` — перевірка сесій бачить logout з іншого інстансу (`sessionsExist`); `:250` — текст
      посилання; `:353` — `session_auth_changed`.
    - `security.md:30` — WS-ліміт рахується за user + route; `:57,98` — `changePasswordUser` витрачає step-up;
      додати `mfaVerifyUser`.
    - `oauth.md:211–225` — «як додати провайдера» через `OAUTH_ENV_SPEC`, `Provider`, `readOAuthConfig`;
      `:192,206` — частково заповнений провайдер зупиняє старт, 404 лише для повністю порожнього; `:205` — лог
      `oauth link mail enqueued`; `:66` — редирект на `OAUTH_FRONTEND_MFA_URL`.
    - `mfa.md:97` — чотири маршрути passkey дозволені в recovery-сесії.
    - `account.md:153` — метод входу `passkey`.
    - `roles-capabilities.md:47` — група `GET /auth/methods` теж без `session_web`/`csrf_guard`;
      `csrf.md:10` — назва сторінки «Безпека».
- **Переліки (принцип 3):** `audit-log.md` — замість неповної таблиці з 14 дій: таблиця груп дій із прикладами,
  повний перелік proof-ів і посилання на `audit-actions.ts`; `web-push-notification.md` — те саме для типів
  подій із посиланням на `notifications/catalog.ts`; `:80` — маршрути push підключає модуль.
- **Для початківця:** на початку `auth.md` — абзац «як влаштований вхід» (cookie сесії → Redis → `auth_guard`)
  без внутрішніх ключів; на початку `websocket.md` — як клієнт отримує токен і підключається, з одним робочим
  прикладом.
- **Готово:** кожне виправлене твердження має посилання на рядок коду; приклад «додати провайдера» перевірено
  локально на фіктивному провайдері (без коміту).

### feat-497. Ядро бекенду

Сторінки: `backend/index`, `architecture`, `routing`, `middlewares`, `request-lifecycle`, `controllers` (крім
`auth.login`), `services`, `repositories`, `validation`, `errors`.

- **Помилки:**
    - `repositories.md:155,161` — методів `incrementAttemptCount` і `findChatHistory` немає; `:89` — join і upsert
      є (`user-preferences-repository.ts:71,82`, `notification-preference-repository.ts:33`,
      `queue-repository.ts:195`); `:56` — `DbExecutor` приймають 14 репозиторіїв.
    - `controllers.md:285` — `reportControllerError`; `:206` — broadcast іде через `app/realtime/broadcast-service.ts`;
      `:292` — додати `ServiceUnavailable` 503, `UpstreamError` 502, `UpstreamTimeout` 504.
    - `routing.md:246–254` — приклад групи admin з `app/features/admin/routes.ts` (`authenticatedGroup`,
      `permissions`); таблиця полів — `allowInRecovery`, `sessionBootstrap`, `signedInBeforeBody`.
    - `validation.md:146` — `email: EmailInputSchema`; `errors.md:19` — `already_verified` немає.
    - `middlewares.md` — `can:` під `MFA_REQUIRED_FOR_STAFF` повертає 403 `mfa_required`; `csrf_guard` спершу
      перевіряє `Sec-Fetch-Site`.
    - `services.md:66` — `reauthRequired`, `completionPending`, `logoutRetry`; `request-lifecycle.md` — у таблиці
      `classifyError` `BodyBudgetExceededError` і `SignInRequiredBeforeBodyError`; `architecture.md:122` —
      `guards`, `access`, `audit`, `notifications`; `index.md` — дерево `src` доповнити або скоротити до верхніх
      рівнів із посиланням на GitHub.
- **Переліки (принцип 3):** зведена таблиця `repositories.md:147–163` — замінити на перелік репозиторіїв за
  доменами з посиланнями на файли, без методів (методи видно в IDE і на GitHub); таблиця членів `Session` у
  `controllers.md:157–162` — найчастіші члени і посилання на `types.d.ts`.
- **Для початківця:** `backend/index` і `architecture` починаються зі схеми шарів (route → controller → service →
  repository) і прикладу одного запиту наскрізь з посиланнями на справжні файли однієї фічі.
- **Готово:** приклади коду на цих сторінках підключені через `@include` або перевірені на існування кожного
  ідентифікатора.

### feat-498. Конфігурація, інфраструктура, шаблони env

Сторінки: `backend/configuration`, `database`, `deployment`, `observability`, `storage`, `testing`, `ai`;
код: `packages/backend/.env.optional.example`, `config/env-semantics.spec.ts`.

- **Помилки:**
    - `configuration.md:477` — `CSRF_ALLOW_INSECURE` і `OAUTH_FRONTEND_MFA_URL` додати в `.env.optional.example`;
      `:13` — перелік скриптів з `dotenv/config` (або «кожен скрипт у `src/scripts/`»).
    - Файл шаблону: `deployment.md:26` (`SERVE_STATIC`), `storage.md:113` (S3), `database.md:42–49` (`PGSQL_SSL`) —
      ці змінні в `.env.optional.example`.
    - `deployment.md:237–240` — 9 workflow-ів (додати `postgres-image.yml`), CI лише на PR у `main`;
      `frontend/index.md:247` — те саме для `e2e-extra`.
    - `observability.md:16` — JSON-логи за `isProductionLike`; `testing.md:9` —
      `pnpm -r test && pnpm test:scripts`; `ai.md:34` — група `prompts` у `app/features/prompts/routes.ts`
      через модуль `ai`.
- **Захист від повтору:** `env-semantics.spec.ts` перевіряє обидва напрями — кожна змінна з `declareEnv` (і
  `PGSQL_*`) є в одному з шаблонів, крім явного списку тестових (`PG_TEST_URL`, `REDIS_TEST_URL`, …).
- **Для початківця:** на початку `configuration.md` — «мінімум, щоб запустити локально» (які 5–7 змінних
  справді треба, решта має значення за замовчуванням) і пояснення двох шаблонів: `.env.example` — обов'язкове,
  `.env.optional.example` — інтеграції.
- **Готово:** розширена спека червона без нових рядків у шаблоні й зелена з ними; `make check`.

### feat-499. Довідник, фронтенд, shared, лендинг

Сторінки: `reference/toolchain`, `scripts`, `make`, `glossary`, `frontend/index`, `shared/index`,
`landing/index`.

- **Помилки:**
    - Vite `^8.4.4`: `toolchain.md:24`, `frontend/index.md:38`; `toolchain.md:37–39` — security overrides із
      посиланням на `//pnpm.overrides`; `:47` — `reader.bool('CSRF_ENFORCE', true)`.
    - `scripts.md:161` — лендинг на `:5175`; `en/reference/scripts.md:44` — `app:build` будує і образ лендингу;
      `:45` — `app:up` піднімає й лендинг; `make.md:33` — `gen-screen` приймає `ARGS`.
    - `frontend/index.md:84,230` — service worker стартує через слот `app-start` → `startPwa` →
      `startServiceWorker`; `:86–89` — переліки `views/`, `stores/`, `components/`, `composables/` (додати
      `usePagedList`, `useApiForm`, `useApiQuery`, `stores/notifications.ts`) або скоротити до папок з описом.
    - `shared/index.md:45` — домени `account`, `admin`, `mfa`, `notifications`, `passkeys`; розділ `product`;
      `:100` — список сьютів.
    - `landing/index.md:109` — CSP `script-src 'self'` (сторінка без JS), додати `Cross-Origin-Opener-Policy`.
    - `glossary.md` — синхронізувати з `GLOSSARY.md` (8 відсутніх термінів) і визначити одне джерело: публічна
      сторінка будується з `GLOSSARY.md` через `@include` або явно посилається на нього.
- **Для початківця:** глосарій отримує терміни, які пояснюють сторінки feat-495 (throttling, presence, CSRF,
  PWA, step-up, профіль, модуль, слот), щоб посилання «глосарій» з маршруту «Перший день» вели на визначення.
- **Готово:** `make check`; кожен термін із посилань feat-495 є в глосарії обох локалей.

### feat-500. Автоматична перевірка змісту документації

Щоб наступна розбіжність падала в `make check`, а не знаходилась аудитом.

- Скрипт у `documentation/scripts/` (виклик із `docs:verify`), який для обох локалей перевіряє:
    - кожен `make <target>` і `pnpm <script>` у тексті існує (той самий підхід, що `make verify-skills`);
    - кожен шлях у бектиках виду `*.ts|*.mjs|*.json|*.yml|*.sh` з каталогом існує в репозиторії;
    - кожен `<!--@include-->` має регіон, що існує в джерелі.
- Тест-фікстури на кожну перевірку: неіснуюча ціль, неіснуючий шлях, зламаний регіон.
- Описати перевірку в `documentation/guide/workflow.md` і в скілі `docs-page`.
- **Готово:** зламана сторінка в фікстурі ламає `docs:verify` з повідомленням «файл:рядок — що не так»;
  на `dev` перевірка зелена.

## Поза планом

- Сигнатури методів, переліки полів і подій у прозі тест не перевіряє: їх обмежує принцип 3 (не копіювати
  довгі переліки) і рев'ю. Перевірка ідентифікаторів TypeScript у тексті (через `tsc` чи AST) — можливий
  наступний крок, якщо feat-500 не зменшить кількість розбіжностей.
- Переклад англійських сторінок — без змін стилю; англійська версія лише йде за українською.
